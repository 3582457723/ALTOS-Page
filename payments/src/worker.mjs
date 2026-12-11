import {fulfillmentReady,verifyStripeEvent,handleStripeEvent,bridge} from './stripe-fulfillment.mjs';
// ALTOS Pay: independent order ledger; no external payment gateway.
const catalog=Object.freeze({standard:1000,pro:1500,screator:1650});
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const day=86400000;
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
export function config(env){
  const mode=env.PAYMENT_MODE;
  if(env.PAYMENT_ENABLED!=="true"||!["test","bank"].includes(mode))return {enabled:false,mode:"test"};
  if(mode==="test")return {enabled:true,mode};
  if(env.LIVE_APPROVED!=="true")return {enabled:false,mode};
  let terms;try{terms=new URL(env.TERMS_URL);if(terms.origin!==origin(env)||terms.username||terms.password||terms.protocol!=="https:")throw Error();}catch{return {enabled:false,mode};}
  let bank;try{bank=JSON.parse(env.BANK_DETAILS_JSON);}catch{return {enabled:false,mode};}
  const keys=["bank","branch","type","number","holder"];
  if(!bank||typeof bank!=="object"||!keys.every(k=>typeof bank[k]==="string"&&bank[k].trim()&&bank[k].length<=120)||!/^\d{7}$/.test(bank.number))return {enabled:false,mode};
  return {enabled:true,mode,termsUrl:terms.href,bank:Object.fromEntries(keys.map(k=>[k,bank[k]]))};
}
async function hash(token){return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token))),b=>b.toString(16).padStart(2,"0")).join("");}
function code(){return "ALT"+Array.from(crypto.getRandomValues(new Uint8Array(6)),b=>b.toString(16).padStart(2,"0")).join("").toUpperCase();}
const find=(env,digest)=>env.DB.prepare("SELECT * FROM orders WHERE token_hash=?").bind(digest).first();
export function view(row,now=Date.now()){
  const status=row.status==="pending"&&now>=row.expires_at?"expired":row.status;
  return {reference:row.reference,edition:row.edition,support:!!row.support,amount:row.amount,currency:"JPY",mode:row.mode,status,expiresAt:row.expires_at,paidAt:row.paid_at??null};
}
async function create(req,env){
  const c=config(env);if(!c.enabled)fail(503,"not_enabled");
  const s=selection(await body(req)),digest=await hash(s.token);
  let row=await find(env,digest);
  if(!row){
    const now=Date.now();
    // Bank details are snapshotted for an existing order; never change its destination silently.
    for(let i=0;i<3&&!row;i++){
      await env.DB.prepare("INSERT OR IGNORE INTO orders(token_hash,reference,edition,support,amount,mode,bank_json,created_at,expires_at) VALUES(?,?,?,?,?,?,?,?,?)")
        .bind(digest,code(),s.edition,s.support,s.amount,c.mode,c.bank?JSON.stringify(c.bank):null,now,now+3*day).run();
      row=await find(env,digest);
    }
  }
  if(!row)fail(503,"order_unavailable");
  if(row.edition!==s.edition||row.support!==s.support||row.mode!==c.mode)fail(409,"order_conflict");
  return orderView(row);
}
function orderView(row){const v=view(row);if(v.status==="pending"&&row.mode==="bank")v.bank=JSON.parse(row.bank_json);return v;}
async function status(req,env){
  const x=await body(req);
  if(!x||Object.keys(x).join(",")!=="token"||typeof x.token!=="string"||!uuid.test(x.token))fail(400,"invalid_token");
  const row=await find(env,await hash(x.token));if(!row)fail(404,"order_not_found");return orderView(row);
}
// Hosted Checkout Studio — separate live-only route and ledger.
export const stripePrices=Object.freeze({
  standard:"price_1Ul1bS3mT3MBVeYdx5LJPYlG",
  pro:"price_1Ul1e33mT3MBVeYdJYMhn5y8",
  screator:"price_1Ul1jT3mT3MBVeYdJNSTmV6d"
});
function stripeReady(env){
  if(!fulfillmentReady(env)||env.STRIPE_CHECKOUT_ENABLED!=="true"||env.STRIPE_LIVE_APPROVED!=="true"||!/^sk_live_/.test(env.STRIPE_SECRET_KEY||""))return false;
  try{
    const site=new URL(env.DOMAIN),terms=new URL(env.TERMS_URL);
    return site.protocol==="https:"&&site.origin===origin(env)&&!site.username&&!site.password&&!site.search&&!site.hash&&terms.origin===site.origin&&!terms.username&&!terms.password;
  }catch{return false;}
}
export function stripeSelection(x){
  const s=selection(x);
  if(s.support)fail(400,"stripe_support_unavailable");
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
  return s?.livemode===true&&typeof s.id==="string"&&s.id.startsWith("cs_live_")&&s.mode==="payment"&&s.client_reference_id===row.token_hash&&s.metadata?.edition===row.edition&&(!row.session_id||s.id===row.session_id);
}
function sessionResponse(session,row){
  if(!sessionValid(session,row))fail(502,"stripe_invalid_session");
  const result={edition:row.edition,status:session.status,payment_status:session.payment_status,session_id:session.id};
  if(session.status==="open"){
    let url;try{url=new URL(session.url);if(url.origin!=="https://checkout.stripe.com"||url.username||url.password)throw Error();}catch{fail(502,"stripe_invalid_session");}
    result.url=url.href;
  }else if(!["complete","expired"].includes(session.status))fail(502,"stripe_invalid_session");
  return result;
}
async function stripeCheckout(req,env){
  if(!stripeReady(env))fail(503,"stripe_not_enabled");
  const s=stripeSelection(await body(req)),digest=await hash(s.token);
  let row=await stripeFind(env,digest);
  if(!row){
    const domain=new URL(env.DOMAIN);domain.pathname=domain.pathname.replace(/\/?$/,"/");
    const params=new URLSearchParams({
      ui_mode:"hosted_page",mode:"payment",billing_address_collection:"auto",
      "phone_number_collection[enabled]":"false","automatic_tax[enabled]":"true",
      allow_promotion_codes:"true",submit_type:"pay",
      "saved_payment_method_options[payment_method_save]":"enabled",
      integration_identifier:"hosted_web_0001",origin_context:"web",customer_creation:"always",
      success_url:new URL("purchase/stripe-result/",domain).href+"?return=success&session_id={CHECKOUT_SESSION_ID}#"+s.edition,
      cancel_url:new URL("purchase/stripe-result/",domain).href+"?return=cancel#"+s.edition,
      "line_items[0][price]":s.price,"line_items[0][quantity]":"1",
      client_reference_id:digest,"metadata[edition]":s.edition
    });
    await env.DB.prepare("INSERT OR IGNORE INTO stripe_checkouts(token_hash,edition,price_id,request_params,created_at) VALUES(?,?,?,?,?)").bind(digest,s.edition,s.price,params.toString(),Date.now()).run();
    row=await stripeFind(env,digest);
  }
  if(!row||row.edition!==s.edition||row.price_id!==s.price)fail(409,"stripe_order_conflict");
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
  if(!row.session_id)return {edition:row.edition,status:"unknown",payment_status:"unknown"};
  return sessionResponse(await stripeRequest(env,"checkout/sessions/"+encodeURIComponent(row.session_id)),row);
}
async function stripeClaim(req,env){
  if(!fulfillmentReady(env))fail(503,"stripe_fulfillment_unavailable");
  const x=await body(req);
  if(!x||Object.keys(x).join(",")!=="token"||typeof x.token!=="string"||!uuid.test(x.token)||x.token.length!==36)fail(400,"invalid_token");
  const row=await stripeFind(env,await hash(x.token));
  if(!row||!row.session_id||row.price_id!==stripePrices[row.edition])fail(404,"order_not_found");
  try{return await bridge(env,'claim',{session_id:row.session_id,token_hash:row.token_hash,edition:row.edition})}catch{fail(409,"license_not_available")}
}
async function webhook(req,env){
  if(req.method!=="POST")return json({error:"method_not_allowed"},405);
  if(!fulfillmentReady(env))return json({error:"not_enabled"},503);
  let event;try{event=await verifyStripeEvent(req,env.STRIPE_WEBHOOK_SECRET)}catch{return json({error:"invalid_signature_or_event"},400)}
  try{await handleStripeEvent(event,env,stripePrices,stripeRequest);return json({received:true})}
  catch{return json({error:"fulfillment_retry_required"},503)}
}
function json(x,status=200,cors){
  const headers={"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Vary":"Origin"};
  if(cors)headers["Access-Control-Allow-Origin"]=cors;
  return new Response(JSON.stringify(x),{status,headers});
}
export default {async fetch(req,env){
  let cors;try{
    if(new URL(req.url).pathname==="/api/stripe-webhook"&&!new URL(req.url).search)return await webhook(req,env);
    const expected=origin(env);if(req.headers.get("origin")!==expected)fail(403,"origin_denied");cors=expected;
    const path=new URL(req.url).pathname;
    if(!["/config","/orders","/status","/api/create-checkout-session","/api/stripe-status","/api/stripe-license"].includes(path))fail(404,"not_found");
    if(req.method==="OPTIONS")return new Response(null,{status:204,headers:{"Access-Control-Allow-Origin":cors,"Access-Control-Allow-Methods":"GET, POST, OPTIONS","Access-Control-Allow-Headers":"Content-Type","Vary":"Origin","Cache-Control":"no-store"}});
    if(req.method==="GET"&&path==="/config"){const {enabled,mode,termsUrl}=config(env);return json({enabled,mode,termsUrl,stripeEnabled:stripeReady(env),stripeTermsUrl:stripeReady(env)?env.TERMS_URL:undefined},200,cors);}
    if(req.method!=="POST"||path==="/config")fail(405,"method_not_allowed");
    const limiter=(path==="/orders"||path==="/api/create-checkout-session")?env.ORDER_LIMIT:env.STATUS_LIMIT;
    if(!(await limiter.limit({key:req.headers.get("CF-Connecting-IP")||"unknown"})).success)fail(429,"rate_limited");
    if(path==="/api/create-checkout-session")return json(await stripeCheckout(req,env),200,cors);
    if(path==="/api/stripe-status")return json(await stripeStatus(req,env),200,cors);
    if(path==="/api/stripe-license")return json(await stripeClaim(req,env),200,cors);
    return json(await (path==="/orders"?create(req,env):status(req,env)),200,cors);
  }catch(e){return e instanceof ErrorHTTP?json({error:e.message},e.status,cors):json({error:"internal_error"},500,cors);}
}};
