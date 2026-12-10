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
// Hosted Checkout Studio — a separate live-only route; bank orders remain unchanged.
async function stripeCheckout(req,env){
  if(env.STRIPE_CHECKOUT_ENABLED!=="true"||env.STRIPE_LIVE_APPROVED!=="true"||!/^sk_live_/.test(env.STRIPE_SECRET_KEY||""))fail(503,"stripe_not_enabled");
  const data=await body(req);
  if(!data||Object.keys(data).join(",")!=="token"||typeof data.token!=="string"||!uuid.test(data.token))fail(400,"invalid_token");

  // SAMPLE_ONLY: replace the price and return destinations before enabling Checkout.
  const mode="payment";
  const domain=(env.DOMAIN||"http://localhost:3000").replace(/\/+$/,"");
  const price=env.STRIPE_PRICE_ID||"price_...";
  const successUrl=domain+"/success?session_id={CHECKOUT_SESSION_ID}";
  const cancelUrl=domain;
  if(!/^price_[A-Za-z0-9]+$/.test(price)||!env.DOMAIN)fail(503,"stripe_setup_required");
  let site;try{site=new URL(domain);if(site.protocol!=="https:"||site.origin!==origin(env)||site.username||site.password||site.search||site.hash)throw Error();}catch{fail(503,"stripe_setup_required");}
  const params=new URLSearchParams({
    ui_mode:"hosted_page",
    mode,
    billing_address_collection:"auto",
    "phone_number_collection[enabled]":"false",
    "automatic_tax[enabled]":"true",
    allow_promotion_codes:"true",
    submit_type:"pay",
    "saved_payment_method_options[payment_method_save]":"enabled",
    integration_identifier:"hosted_web_0001",
    origin_context:"web",
    success_url:successUrl,
    cancel_url:cancelUrl,
    "line_items[0][price]":price,
    "line_items[0][quantity]":"1"
  });
  if(mode==="subscription")params.set("payment_method_collection","always");
  if(mode==="payment")params.set("customer_creation","always");
  // Workers already provides fetch; no SDK or Stripe-Version override is needed.
  let res;
  try{
    res=await fetch("https://api.stripe.com/v1/checkout/sessions",{
      method:"POST",
      headers:{Authorization:"Bearer "+env.STRIPE_SECRET_KEY,"Content-Type":"application/x-www-form-urlencoded","Idempotency-Key":"altos-studio-"+await hash(data.token)},
      body:params,signal:AbortSignal.timeout(15000)
    });
  }catch{fail(502,"stripe_unavailable");}
  if(!res.ok)fail(502,"stripe_checkout_failed");
  const session=await res.json();
  let url;try{url=new URL(session.url);if(session.livemode!==true||session.status!=="open"||typeof session.id!=="string"||!session.id.startsWith("cs_live_")||url.origin!=="https://checkout.stripe.com"||url.username||url.password)throw Error();}catch{fail(502,"stripe_invalid_session");}
  // Cross-origin browser clients navigate to this URL explicitly after the POST.
  return {session_id:session.id,url:url.href};
}
function json(x,status=200,cors){
  const headers={"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Vary":"Origin"};
  if(cors)headers["Access-Control-Allow-Origin"]=cors;
  return new Response(JSON.stringify(x),{status,headers});
}
export default {async fetch(req,env){
  let cors;try{
    const expected=origin(env);if(req.headers.get("origin")!==expected)fail(403,"origin_denied");cors=expected;
    const path=new URL(req.url).pathname;
    if(!["/config","/orders","/status","/api/create-checkout-session"].includes(path))fail(404,"not_found");
    if(req.method==="OPTIONS")return new Response(null,{status:204,headers:{"Access-Control-Allow-Origin":cors,"Access-Control-Allow-Methods":"GET, POST, OPTIONS","Access-Control-Allow-Headers":"Content-Type","Vary":"Origin","Cache-Control":"no-store"}});
    if(req.method==="GET"&&path==="/config"){const {enabled,mode,termsUrl}=config(env);return json({enabled,mode,termsUrl},200,cors);}
    if(req.method!=="POST"||path==="/config")fail(405,"method_not_allowed");
    const limiter=(path==="/orders"||path==="/api/create-checkout-session")?env.ORDER_LIMIT:env.STATUS_LIMIT;
    if(!(await limiter.limit({key:req.headers.get("CF-Connecting-IP")||"unknown"})).success)fail(429,"rate_limited");
    if(path==="/api/create-checkout-session")return json(await stripeCheckout(req,env),200,cors);
    return json(await (path==="/orders"?create(req,env):status(req,env)),200,cors);
  }catch(e){return e instanceof ErrorHTTP?json({error:e.message},e.status,cors):json({error:"internal_error"},500,cors);}
}};
