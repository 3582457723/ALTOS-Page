import {fulfillmentReady,verifyStripeEvent,handleStripeEvent,bridge} from './stripe-fulfillment.mjs';
// Stripe-only sales; legacy bank order lookup remains read-only.
const catalog=Object.freeze({standard:1000,pro:1500,screator:1650});
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
class ErrorHTTP extends Error{constructor(status,code){super(code);this.status=status;}}
const fail=(s,c)=>{throw new ErrorHTTP(s,c);};
export function selection(x){
  if(!x||typeof x!=="object"||Array.isArray(x)||Object.keys(x).sort().join(",")!=="edition,support,token"||
    typeof x.token!=="string"||!uuid.test(x.token)||typeof x.edition!=="string"||!Object.hasOwn(catalog,x.edition)||typeof x.support!=="boolean")fail(400,"invalid_selection");
  return {token:x.token,edition:x.edition,support:Number(x.support),amount:catalog[x.edition]+(x.support?500:0)};
}
async function body(req){
  if(req.headers.get("content-type")?.split(";")[0].trim()!=="application/json")fail(415,"json_required");
  if(!req.body)fail(400,"invalid_body");
  const reader=req.body.getReader();let size=0;const decoder=new TextDecoder("utf-8",{fatal:true});let raw="";
  try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>2048){await reader.cancel();fail(413,"too_large");}raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();return JSON.parse(raw);}
  catch(e){if(e instanceof ErrorHTTP)throw e;fail(400,"invalid_body");}finally{reader.releaseLock();}
}
function origin(env){try{const u=new URL(env.SITE_BASE);if(u.protocol!=="https:"||u.username||u.password)throw Error();return u.origin;}catch{fail(503,"not_configured");}}
export function config(){return {enabled:false,mode:"stripe"};}
async function hash(token){return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token))),b=>b.toString(16).padStart(2,"0")).join("");}
const find=(env,digest)=>env.DB.prepare("SELECT * FROM orders WHERE token_hash=?").bind(digest).first();
export function view(row,now=Date.now()){
  const status=row.status==="pending"&&now>=row.expires_at?"expired":row.status;
  return {reference:row.reference,edition:row.edition,support:!!row.support,amount:row.amount,currency:"JPY",mode:row.mode,status,expiresAt:row.expires_at,paidAt:row.paid_at??null};
}
async function status(req,env){
  const x=await body(req);
  if(!x||Object.keys(x).join(",")!=="token"||typeof x.token!=="string"||!uuid.test(x.token))fail(400,"invalid_token");
  const row=await find(env,await hash(x.token));if(!row)fail(404,"order_not_found");return view(row);
}
// Hosted Checkout Studio — separate live-only route and ledger.
export const stripePrices=Object.freeze({
  standard:"price_1Ul1bS3mT3MBVeYdx5LJPYlG",
  pro:"price_1Ul1e33mT3MBVeYdJYMhn5y8",
  screator:"price_1Ul1jT3mT3MBVeYdJNSTmV6d"
});
function stripeReady(env){
  if(!fulfillmentReady(env)||env.STRIPE_CHECKOUT_ENABLED!=="true"||env.STRIPE_LIVE_APPROVED!=="true"||!/^sk_live_/.test(env.STRIPE_SECRET_KEY||"")||!/^whsec_/.test(env.STRIPE_WEBHOOK_SECRET||""))return false;
  try{
    const site=new URL(env.DOMAIN),terms=new URL(env.TERMS_URL);
    return site.protocol==="https:"&&site.origin===origin(env)&&!site.username&&!site.password&&!site.search&&!site.hash&&terms.origin===site.origin&&!terms.username&&!terms.password;
  }catch{return false;}
}
// License core currently verifies exactly one product line. Do not sell unsupported entitlements.
function supportConfigured(_env){return false;}
export function stripeSelection(x,env={}){
  const s=selection(x);
  if(s.support&&!supportConfigured(env))fail(400,"stripe_support_unavailable");
  return {...s,price:stripePrices[s.edition]};
}
const stripeFind=(env,digest)=>env.DB.prepare("SELECT * FROM stripe_checkouts WHERE token_hash=?").bind(digest).first();
async function stripeRequest(env,path,params,key){
  const headers={Authorization:"Bearer "+env.STRIPE_SECRET_KEY};
  if(params){headers["Content-Type"]="application/x-www-form-urlencoded";headers["Idempotency-Key"]=key;}
  let res;
  try{res=await fetch("https://api.stripe.com/v1/"+path,{method:params?"POST":"GET",headers,body:params,redirect:"error",signal:AbortSignal.timeout(15000)});}catch{fail(502,"stripe_unavailable");}
  if(!res.ok)fail(502,"stripe_checkout_failed");
  return res.json();
}
function sessionValid(s,row){
  return s?.livemode===true&&typeof s.id==="string"&&s.id.startsWith("cs_live_")&&s.mode==="payment"&&s.client_reference_id===row.token_hash&&s.metadata?.edition===row.edition&&String(s.metadata?.support??"0")===String(row.support??0)&&(!row.session_id||s.id===row.session_id);
}
function sessionResponse(session,row){
  if(!sessionValid(session,row))fail(502,"stripe_invalid_session");
  const result={edition:row.edition,support:!!row.support,status:session.status,payment_status:session.payment_status,session_id:session.id};
  if(session.status==="open"){
    let url;try{url=new URL(session.url);if(url.origin!=="https://checkout.stripe.com"||url.username||url.password)throw Error();}catch{fail(502,"stripe_invalid_session");}
    result.url=url.href;
  }else if(!["complete","expired"].includes(session.status))fail(502,"stripe_invalid_session");
  return result;
}
async function stripeCheckout(req,env){
  if(!stripeReady(env))fail(503,"stripe_not_enabled");
  const raw=await body(req),s=selection(raw),digest=await hash(s.token);
  s.price=stripePrices[s.edition];
  let row=await stripeFind(env,digest);
  if(!row){
    stripeSelection(raw,env);
    if(s.support){
      const price=await stripeRequest(env,"prices/"+encodeURIComponent(env.STRIPE_SUPPORT_PRICE_ID));
      if(price.id!==env.STRIPE_SUPPORT_PRICE_ID||price.livemode!==true||price.active!==true||price.currency!=="jpy"||price.type!=="one_time"||price.unit_amount!==500)fail(503,"stripe_support_invalid");
    }
    const fragment=s.edition+(s.support?"-support":"");
    const domain=new URL(env.DOMAIN);domain.pathname=domain.pathname.replace(/\/?$/,"/");
    const params=new URLSearchParams({
      ui_mode:"hosted_page",mode:"payment",billing_address_collection:"auto",
      "phone_number_collection[enabled]":"false","automatic_tax[enabled]":"true",
      allow_promotion_codes:"true",submit_type:"pay","adaptive_pricing[enabled]":"false",
      "saved_payment_method_options[payment_method_save]":"enabled",
      integration_identifier:"hosted_web_0001",origin_context:"web",customer_creation:"always",
      success_url:new URL("purchase/stripe-result/",domain).href+"?return=success&session_id={CHECKOUT_SESSION_ID}#"+fragment,
      cancel_url:new URL("purchase/stripe-result/",domain).href+"?return=cancel#"+fragment,
      "line_items[0][price]":s.price,"line_items[0][quantity]":"1",
      client_reference_id:digest,"metadata[edition]":s.edition,"metadata[support]":String(s.support)
    });
    if(s.support){params.set("line_items[1][price]",env.STRIPE_SUPPORT_PRICE_ID);params.set("line_items[1][quantity]","1");}
    await env.DB.prepare("INSERT OR IGNORE INTO stripe_checkouts(token_hash,edition,price_id,request_params,created_at,support) VALUES(?,?,?,?,?,?)").bind(digest,s.edition,s.price,params.toString(),Date.now(),s.support).run();
    row=await stripeFind(env,digest);
  }
  if(!row||row.edition!==s.edition||row.price_id!==s.price||Number(row.support)!==s.support)fail(409,"stripe_order_conflict");
  if(!row.session_id&&Date.now()-row.created_at>=23*3600000)fail(409,"stripe_reconciliation_required");
  const session=row.session_id?await stripeRequest(env,"checkout/sessions/"+encodeURIComponent(row.session_id)):
    await stripeRequest(env,"checkout/sessions",row.request_params,"altos-studio-"+digest);
  const result=sessionResponse(session,row);
  await env.DB.prepare("UPDATE stripe_checkouts SET session_id=? WHERE token_hash=? AND (session_id IS NULL OR session_id=?)").bind(session.id,digest,session.id).run();
  return result;
}
async function stripeStatus(req,env){
  if(!/^sk_live_/.test(env.STRIPE_SECRET_KEY||""))fail(503,"stripe_not_enabled");
  const x=await body(req);
  if(!x||Object.keys(x).join(",")!=="token"||typeof x.token!=="string"||!uuid.test(x.token))fail(400,"invalid_token");
  const row=await stripeFind(env,await hash(x.token));
  if(!row)fail(404,"order_not_found");
  if(!row.session_id)return {edition:row.edition,support:!!row.support,status:"unknown",payment_status:"unknown"};
  const result=sessionResponse(await stripeRequest(env,"checkout/sessions/"+encodeURIComponent(row.session_id)),row);
  return {...result,verified_state:row.payment_state,verified_at:row.verified_at,amount_total:row.amount_total,amount_refunded:row.amount_refunded,refund_pending:row.refund_pending,currency:row.currency};
}
// Raw-body signature verification; Cloudflare Web Crypto, no external SDK.
export async function verifyStripeSignature(bytes,header,secret,now=Date.now()){
  if(!header||header.length>4096||!secret)return false;
  const entries=header.split(",").map(x=>x.trim().split("="));
  const stamps=entries.filter(([k])=>k==="t");
  if(stamps.length!==1||!/^\d{1,12}$/.test(stamps[0][1]||"")||Math.abs(now/1000-Number(stamps[0][1]))>300)return false;
  const enc=new TextEncoder(),prefix=enc.encode(stamps[0][1]+".");
  const message=new Uint8Array(prefix.length+bytes.length);message.set(prefix);message.set(bytes,prefix.length);
  const key=await crypto.subtle.importKey("raw",enc.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["verify"]);
  for(const [k,v] of entries)if(k==="v1"&&/^[0-9a-f]{64}$/i.test(v||"")){
    if(await crypto.subtle.verify("HMAC",key,Uint8Array.from(v.match(/../g),x=>parseInt(x,16)),message))return true;
  }
  return false;
}
const checkoutEvents=new Set(["checkout.session.completed","checkout.session.async_payment_succeeded","checkout.session.async_payment_failed","checkout.session.expired"]);
const refundEvents=new Set(["charge.refunded","refund.created","refund.updated","refund.failed"]);
const money=n=>Number.isSafeInteger(n)&&n>=0;
const idOf=x=>typeof x==="string"?x:x?.id;
async function verifyLineItems(env,session,row){
  const items=await stripeRequest(env,"checkout/sessions/"+encodeURIComponent(session.id)+"/line_items?limit=100");
  const expected=[row.price_id];
  if(row.support)expected.push(new URLSearchParams(row.request_params).get("line_items[1][price]"));
  if(expected.some(x=>!x)||items.has_more!==false||!Array.isArray(items.data)||items.data.length!==expected.length)fail(409,"stripe_items_mismatch");
  const actual=items.data.map(x=>x.price?.id);
  if(actual.slice().sort().join(",")!==expected.slice().sort().join(",")||items.data.some(x=>x.quantity!==1||x.currency!=="jpy"||!money(x.amount_total))||items.data.reduce((a,x)=>a+x.amount_total,0)!==session.amount_total)fail(409,"stripe_items_mismatch");
}
async function snapshot(env,session,row){
  if(!sessionValid(session,row)||session.currency!=="jpy"||!money(session.amount_total)||!["open","complete","expired"].includes(session.status)||!["paid","unpaid","no_payment_required"].includes(session.payment_status))fail(409,"stripe_session_mismatch");
  await verifyLineItems(env,session,row);
  const intent=idOf(session.payment_intent)||null;
  let pi=null,refunded=0,pending=0,state="pending";
  if(intent){
    if(!/^pi_[A-Za-z0-9_]+$/.test(intent))fail(409,"stripe_intent_mismatch");
    pi=await stripeRequest(env,"payment_intents/"+encodeURIComponent(intent));
    if(pi.id!==intent||pi.livemode!==true||pi.currency!=="jpy"||pi.amount!==session.amount_total||!money(pi.amount_received))fail(409,"stripe_intent_mismatch");
  }
  if(session.status==="complete"&&session.payment_status==="no_payment_required"){
    if(session.amount_total!==0||intent)fail(409,"stripe_free_mismatch");
    state="free";
  }else if(session.status==="complete"&&session.payment_status==="paid"){
    if(!pi||pi.status!=="succeeded"||pi.amount_received!==session.amount_total||session.amount_total===0)fail(409,"stripe_payment_mismatch");
    state="paid";
    const refunds=await stripeRequest(env,"refunds?payment_intent="+encodeURIComponent(intent)+"&limit=100");
    if(refunds.has_more!==false||!Array.isArray(refunds.data))fail(409,"stripe_refund_review");
    for(const item of refunds.data){
      if(idOf(item.payment_intent)!==intent||item.currency!=="jpy"||!money(item.amount))fail(409,"stripe_refund_mismatch");
      if(item.status==="succeeded")refunded+=item.amount;
      else if(["pending","requires_action"].includes(item.status))pending+=item.amount;
      else if(!["failed","canceled"].includes(item.status))fail(409,"stripe_refund_review");
    }
    if(refunded+pending>session.amount_total)fail(409,"stripe_refund_mismatch");
    state=refunded===session.amount_total?"refunded":pending>0?"refund_pending":refunded>0?"partially_refunded":"paid";
  }else if(session.status==="expired")state="expired";
  else if(session.status==="complete")state=["requires_payment_method","canceled"].includes(pi?.status)?"failed":"processing";
  // Never downgrade a verified paid/free order to an inconsistent unpaid snapshot.
  if(["paid","free","refund_pending","partially_refunded","refunded"].includes(row.payment_state)&&!["paid","free","refund_pending","partially_refunded","refunded"].includes(state))fail(409,"stripe_reconcile_retry");
  return {state,currency:session.currency,total:session.amount_total,refunded,pending,intent};
}
async function stripeWebhook(req,env){
  if(!fulfillmentReady(env)||!/^sk_live_/.test(env.STRIPE_SECRET_KEY||""))fail(503,"stripe_webhook_not_configured");
  let e;try{e=await verifyStripeEvent(req,env.STRIPE_WEBHOOK_SECRET);}catch{fail(400,"invalid_signature_or_event");}
  if(e.type==="charge.dispute.created"){
    // The private core creates a durable review block, including if no license exists yet.
    await handleStripeEvent(e,env,stripePrices,stripeRequest);
    return {received:true};
  }
  if(!checkoutEvents.has(e.type)&&!refundEvents.has(e.type))return {received:true};
  const previous=await env.DB.prepare("SELECT token_hash FROM stripe_webhook_events WHERE event_id=?").bind(e.id).first();
  if(previous){
    // Re-run the idempotent bridge after a failed/ambiguous cross-service call.
    await reconcileLicense(env,previous.token_hash);
    return {received:true,duplicate:true};
  }
  const object=e.data?.object;let sessionId,digest;
  if(checkoutEvents.has(e.type)){
    sessionId=object?.id;digest=object?.client_reference_id;
    // Ignore Checkout Sessions from other applications on the same Stripe account.
    if(typeof digest!=="string"||!(/^[a-f0-9]{64}$/).test(digest))return {received:true,ignored:true};
  }else{
    const intent=idOf(object?.payment_intent);
    if(!intent)return {received:true,ignored:true};
    if(!/^pi_[A-Za-z0-9_]+$/.test(intent))fail(400,"invalid_event");
    const list=await stripeRequest(env,"checkout/sessions?payment_intent="+encodeURIComponent(intent)+"&limit=100");
    if(list.has_more!==false||!Array.isArray(list.data))fail(409,"stripe_refund_review");
    const candidates=list.data.filter(s=>typeof s.client_reference_id==="string"&&/^[a-f0-9]{64}$/.test(s.client_reference_id));
    if(!candidates.length)return {received:true,ignored:true};
    if(candidates.length!==1)fail(409,"stripe_refund_review");
    sessionId=candidates[0].id;digest=candidates[0].client_reference_id;
  }
  if(typeof sessionId!=="string"||!/^cs_live_[A-Za-z0-9_]+$/.test(sessionId))fail(400,"invalid_event");
  // Read the revision before fetching current Stripe state. Conflicting concurrent updates retry.
  const row=await stripeFind(env,digest);if(!row)fail(409,"stripe_order_not_found");
  const current=await stripeRequest(env,"checkout/sessions/"+encodeURIComponent(sessionId));
  if(current.id!==sessionId)fail(409,"stripe_session_mismatch");
  const s=await snapshot(env,current,row);
  if(refundEvents.has(e.type)&&s.intent!==idOf(object.payment_intent))fail(409,"stripe_refund_mismatch");
  try{
    await env.DB.prepare("INSERT INTO stripe_webhook_events(event_id,event_type,token_hash,session_id,expected_revision,payment_state,currency,amount_total,amount_refunded,refund_pending,payment_intent_id,processed_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(event_id) DO NOTHING")
      .bind(e.id,e.type,digest,sessionId,row.revision,s.state,s.currency,s.total,s.refunded,s.pending,s.intent,Date.now()).run();
  }catch{fail(409,"stripe_reconcile_retry");}
  await reconcileLicense(env,digest);
  return {received:true};
}
async function reconcileLicense(env,digest){
  const row=await stripeFind(env,digest);
  if(!row)fail(409,"stripe_order_not_found");
  // Zero-total and add-on orders require manual review until the core supports them.
  try{
    if(row.payment_intent_id&&["refund_pending","partially_refunded","refunded"].includes(row.payment_state)){
      await bridge(env,"block",{payment_intent:row.payment_intent_id,reason:"billing"});
    }else if(row.payment_state==="paid"&&!row.support){
      await bridge(env,"fulfill",{session_id:row.session_id,token_hash:row.token_hash,edition:row.edition});
    }
  }catch{fail(503,"license_reconciliation_required");}
}
async function stripeClaim(req,env){
  if(!fulfillmentReady(env))fail(503,"stripe_fulfillment_unavailable");
  const x=await body(req);
  if(!x||Object.keys(x).join(",")!=="token"||typeof x.token!=="string"||x.token.length!==36||!uuid.test(x.token))fail(400,"invalid_token");
  const row=await stripeFind(env,await hash(x.token));
  if(!row||!row.session_id||row.price_id!==stripePrices[row.edition])fail(404,"order_not_found");
  if(row.payment_state!=="paid"||row.support)fail(409,"license_not_available");
  try{return await bridge(env,"claim",{session_id:row.session_id,token_hash:row.token_hash,edition:row.edition});}catch{fail(409,"license_not_available");}
}
function json(x,status=200,cors){
  const headers={"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Vary":"Origin"};
  if(cors)headers["Access-Control-Allow-Origin"]=cors;
  return new Response(JSON.stringify(x),{status,headers});
}
export default {async fetch(req,env){
  let cors;try{
    const path=new URL(req.url).pathname;
    if(path==="/api/stripe-webhook"){if(req.method!=="POST")fail(405,"method_not_allowed");return json(await stripeWebhook(req,env));}
    const expected=origin(env);if(req.headers.get("origin")!==expected)fail(403,"origin_denied");cors=expected;
    if(!["/config","/orders","/status","/api/create-checkout-session","/api/stripe-status","/api/stripe-license"].includes(path))fail(404,"not_found");
    if(req.method==="OPTIONS")return new Response(null,{status:204,headers:{"Access-Control-Allow-Origin":cors,"Access-Control-Allow-Methods":"GET, POST, OPTIONS","Access-Control-Allow-Headers":"Content-Type","Vary":"Origin","Cache-Control":"no-store"}});
    if(req.method==="GET"&&path==="/config"){const {enabled,mode,termsUrl}=config(env);return json({enabled,mode,termsUrl,stripeEnabled:stripeReady(env),stripeSupportEnabled:supportConfigured(env),stripeTermsUrl:stripeReady(env)?env.TERMS_URL:undefined},200,cors);}
    if(req.method!=="POST"||path==="/config")fail(405,"method_not_allowed");
    if(path==="/orders")fail(410,"legacy_orders_closed");
    const limiter=path==="/api/create-checkout-session"?env.ORDER_LIMIT:env.STATUS_LIMIT;
    if(!(await limiter.limit({key:req.headers.get("CF-Connecting-IP")||"unknown"})).success)fail(429,"rate_limited");
    if(path==="/api/create-checkout-session")return json(await stripeCheckout(req,env),200,cors);
    if(path==="/api/stripe-status")return json(await stripeStatus(req,env),200,cors);
    if(path==="/api/stripe-license")return json(await stripeClaim(req,env),200,cors);
    return json(await status(req,env),200,cors);
  }catch(e){return e instanceof ErrorHTTP?json({error:e.message},e.status,cors):json({error:"internal_error"},500,cors);}
}};
