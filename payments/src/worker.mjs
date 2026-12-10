// ALTOS Store — test-mode only, no card or customer data stored.
const catalog=Object.freeze({standard:[1000,"ALTOS Standard"],pro:[1500,"ALTOS Pro"],screator:[1650,"ALTOS SCreator"]});
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const enc=new TextEncoder();
class HttpError extends Error{constructor(status,code){super(code);this.status=status;}}
const fail=(status,code)=>{throw new HttpError(status,code);};
export function selection(input){
  if(!input||typeof input!=="object"||Array.isArray(input)||Object.keys(input).sort().join(",")!=="edition,order,support"||
    typeof input.edition!=="string"||!Object.hasOwn(catalog,input.edition)||typeof input.support!=="boolean"||typeof input.order!=="string"||!UUID.test(input.order)) fail(400,"invalid_selection");
  const [base,name]=catalog[input.edition];
  return {id:input.order.toLowerCase(),edition:input.edition,support:Number(input.support),base,name,total:base+(input.support?500:0)};
}
async function readBody(req,max){
  if(Number(req.headers.get("content-length"))>max)fail(413,"too_large");
  if(!req.body)fail(400,"missing_body");
  const reader=req.body.getReader(),chunks=[];let size=0;
  try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>max){await reader.cancel();fail(413,"too_large");}chunks.push(value);}}finally{reader.releaseLock();}
  const bytes=new Uint8Array(size);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length;}return bytes;
}
function parse(bytes){try{return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));}catch{fail(400,"invalid_json");}}
async function jsonBody(req){if(req.headers.get("content-type")?.split(";")[0].trim()!=="application/json")fail(415,"json_required");return parse(await readBody(req,2048));}
function site(env){
  let u;try{u=new URL(env.SITE_BASE);}catch{fail(503,"not_configured");}
  if(u.protocol!=="https:"||u.username||u.password||u.search||u.hash||!u.pathname.endsWith("/"))fail(503,"not_configured");
  return u;
}
function ready(env){return env.CHECKOUT_ENABLED==="true"&&/^sk_test_/.test(env.STRIPE_SECRET_KEY||"")&&/^whsec_/.test(env.STRIPE_WEBHOOK_SECRET||"");}
function response(data,status=200,origin){
  const headers={"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Vary":"Origin"};
  if(origin)headers["Access-Control-Allow-Origin"]=origin;
  return new Response(JSON.stringify(data),{status,headers});
}
async function stripe(env,path,form,key){
  const headers={Authorization:"Bearer "+env.STRIPE_SECRET_KEY,"Stripe-Version":"2026-11-18.endive"};
  if(form){headers["Content-Type"]="application/x-www-form-urlencoded";headers["Idempotency-Key"]=key;}
  let res;try{res=await fetch("https://api.stripe.com/v1/"+path,{method:form?"POST":"GET",headers,body:form,signal:AbortSignal.timeout(12000)});}catch{fail(502,"payment_provider_unavailable");}
  if(!res.ok)fail(502,"payment_provider_unavailable");
  return res.json();
}
export function checkoutForm(s,base){
  const p=new URLSearchParams({mode:"payment",success_url:new URL("purchase/result/?return=success#"+s.id,base).href,cancel_url:new URL("purchase/result/?return=cancel#"+s.id,base).href,client_reference_id:s.id,"metadata[order_id]":s.id,"metadata[edition]":s.edition,"metadata[extended_support]":String(s.support),"allowed_payment_method_types[0]":"card","adaptive_pricing[enabled]":"false","automatic_tax[enabled]":"false"});
  const item=(i,name,amount)=>{p.set("line_items["+i+"][price_data][currency]","jpy");p.set("line_items["+i+"][price_data][unit_amount]",String(amount));p.set("line_items["+i+"][price_data][product_data][name]",name);p.set("line_items["+i+"][quantity]","1");};
  item(0,s.name,s.base);if(s.support)item(1,"ALTOS Extended Support (5 years)",500);return p;
}
const lookup=(env,id)=>env.DB.prepare("SELECT * FROM orders WHERE id = ?").bind(id).first();
function matches(row,s){return s?.object==="checkout.session"&&s.livemode===false&&s.mode==="payment"&&s.client_reference_id===row.id&&s.metadata?.order_id===row.id&&s.metadata?.edition===row.edition&&s.metadata?.extended_support===String(row.support)&&s.currency==="jpy"&&s.amount_total===row.amount&&typeof s.id==="string"&&s.id.startsWith("cs_test_")&&(!row.session_id||row.session_id===s.id);}
async function checkout(req,env,base){
  const s=selection(await jsonBody(req));
  await env.DB.prepare("INSERT OR IGNORE INTO orders(id,edition,support,amount,created_at) VALUES(?,?,?,?,?)").bind(s.id,s.edition,s.support,s.total,Date.now()).run();
  let row=await lookup(env,s.id);
  if(row.edition!==s.edition||row.support!==s.support||row.amount!==s.total)fail(409,"order_conflict");
  if(row.status!=="pending")fail(409,"order_closed");
  // Stripe retains idempotency keys for at least 24h. Never recreate an old ambiguous order.
  if(Date.now()-row.created_at>=23*3600000&&!row.session_id)fail(409,"order_expired");
  const session=row.session_id?await stripe(env,"checkout/sessions/"+encodeURIComponent(row.session_id)):await stripe(env,"checkout/sessions",checkoutForm(s,base),"altos-test-"+s.id);
  if(!matches(row,session))fail(502,"session_mismatch");
  await env.DB.prepare("UPDATE orders SET session_id=? WHERE id=? AND (session_id IS NULL OR session_id=?)").bind(session.id,s.id,session.id).run();
  if(session.status!=="open")fail(409,"order_closed");
  let url;try{url=new URL(session.url);}catch{fail(502,"invalid_checkout_url");}
  if(url.origin!=="https://checkout.stripe.com"||url.username||url.password)fail(502,"invalid_checkout_url");
  return {order:s.id,url:url.href};
}
export async function validSignature(bytes,header,secret,now=Date.now()){
  if(!header||header.length>4096||!secret)return false;
  const fields=header.split(",").map(x=>x.trim().split("="));const ts=fields.filter(x=>x[0]==="t");
  if(ts.length!==1||!/^\d{1,12}$/.test(ts[0][1])||Math.abs(now/1000-Number(ts[0][1]))>300)return false;
  const prefix=enc.encode(ts[0][1]+".");const message=new Uint8Array(prefix.length+bytes.length);message.set(prefix);message.set(bytes,prefix.length);
  const key=await crypto.subtle.importKey("raw",enc.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["verify"]);
  for(const [k,v] of fields){if(k!=="v1"||!/^[0-9a-f]{64}$/i.test(v||""))continue;const sig=Uint8Array.from(v.match(/../g),x=>parseInt(x,16));if(await crypto.subtle.verify("HMAC",key,sig,message))return true;}
  return false;
}
async function webhook(req,env){
  if(!/^whsec_/.test(env.STRIPE_WEBHOOK_SECRET||""))fail(503,"not_configured");
  const bytes=await readBody(req,256*1024);
  if(!await validSignature(bytes,req.headers.get("stripe-signature"),env.STRIPE_WEBHOOK_SECRET))fail(400,"invalid_signature");
  const e=parse(bytes);
  if(e.livemode!==false)fail(400,"wrong_mode");
  if(!["checkout.session.completed","checkout.session.async_payment_succeeded","checkout.session.expired"].includes(e.type))return {received:true};
  const s=e.data?.object,id=s?.metadata?.order_id;
  if(typeof id!=="string"||!UUID.test(id))return {received:true};
  const row=await lookup(env,id);if(!row)fail(409,"unknown_order");
  if(!matches(row,s))fail(409,"session_mismatch");
  if(e.type==="checkout.session.expired"&&s.status==="expired"){
    await env.DB.prepare("UPDATE orders SET status='expired',session_id=? WHERE id=? AND status='pending' AND (session_id IS NULL OR session_id=?)").bind(s.id,id,s.id).run();
  }else if(e.type!=="checkout.session.expired"&&s.payment_status==="paid"&&s.status==="complete"){
    await env.DB.prepare("UPDATE orders SET status='paid',session_id=?,paid_at=COALESCE(paid_at,?) WHERE id=? AND (session_id IS NULL OR session_id=?)").bind(s.id,Date.now(),id,s.id).run();
  }
  return {received:true};
}
async function status(req,env){
  const data=await jsonBody(req);
  if(!data||typeof data.order!=="string"||!UUID.test(data.order))fail(400,"invalid_order");
  const row=await lookup(env,data.order.toLowerCase());if(!row)fail(404,"order_not_found");
  return {status:row.status,edition:row.edition,support:!!row.support,amount:row.amount,currency:"JPY",mode:"test"};
}
export default {async fetch(req,env){
  let origin;
  try{
    const path=new URL(req.url).pathname;
    if(path==="/webhook"&&req.method==="POST")return response(await webhook(req,env));
    const base=site(env);
    if(req.headers.get("origin")!==base.origin)fail(403,"origin_denied");
    origin=base.origin;
    if(req.method==="OPTIONS"&&["/checkout","/status","/config"].includes(path))return new Response(null,{status:204,headers:{"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Methods":"GET, POST, OPTIONS","Access-Control-Allow-Headers":"Content-Type","Cache-Control":"no-store","Vary":"Origin"}});
    if(path==="/config"&&req.method==="GET")return response({enabled:ready(env),mode:"test"},200,origin);
    if(req.method!=="POST"||!["/checkout","/status"].includes(path))fail(404,"not_found");
    const limiter=path==="/checkout"?env.CHECKOUT_LIMIT:env.STATUS_LIMIT;
    if(!(await limiter.limit({key:req.headers.get("CF-Connecting-IP")||"unknown"})).success)fail(429,"rate_limited");
    if(path==="/checkout"&&!ready(env))fail(503,"not_configured");
    return response(await (path==="/checkout"?checkout(req,env,base):status(req,env)),200,origin);
  }catch(e){if(e instanceof HttpError)return response({error:e.message},e.status,origin);return response({error:"internal_error"},500,origin);}
}};
