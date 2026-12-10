// ALTOS License Server v1. All timestamps in D1 are UTC milliseconds.
const enc=new TextEncoder();
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const secret=/^[0-9a-f]{64}$/;
const license=/^ALS-[0-9A-F]{64}$/;
const day=86400000;
class HTTPError extends Error{constructor(status,code){super(code);this.status=status;}}
function fail(status,code){throw new HTTPError(status,code);}
const hex=b=>Array.from(new Uint8Array(b),n=>n.toString(16).padStart(2,"0")).join("");
const hash=async s=>hex(await crypto.subtle.digest("SHA-256",enc.encode(s)));
const b64=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replace(/=/g,"").replace(/\+/g,"-").replace(/\//g,"_");
const part=x=>b64(enc.encode(JSON.stringify(x)));
function settings(env){
 if(env.ALS_ENABLED!=="true"||!["test","bank"].includes(env.ALS_MODE)||!secret.test(env.ALS_DERIVATION_SECRET??"")||!(/^[a-zA-Z0-9_-]{1,64}$/).test(env.ALS_KEY_ID??""))fail(503,"not_configured");
 if(env.ALS_MODE==="bank"&&env.ALS_LIVE_APPROVED!=="true")fail(503,"not_configured");
 let site;try{const u=new URL(env.SITE_BASE);if(u.protocol!=="https:"||u.username||u.password)throw Error();site=u.origin;}catch{fail(503,"not_configured");}
 return {site,mode:env.ALS_MODE,issuer:"ALTOS License Server:"+env.ALS_MODE};
}
async function body(req,fields){
 if(req.headers.get("content-type")?.split(";")[0].trim()!=="application/json")fail(415,"json_required");
 if(!req.body)fail(400,"invalid_body");
 const reader=req.body.getReader(),decoder=new TextDecoder("utf-8",{fatal:true});
 let size=0,raw="",x;
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>2048){await reader.cancel();fail(413,"too_large");}raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();x=JSON.parse(raw);}
 catch(e){if(e instanceof HTTPError)throw e;fail(400,"invalid_body");}finally{reader.releaseLock();}
 if(!x||typeof x!=="object"||Array.isArray(x)||Object.keys(x).sort().join(",")!==[...fields].sort().join(","))fail(400,"invalid_fields");
 return x;
}
export function supportEnd(paidAt,extra){
 const d=new Date(paidAt),month=d.getUTCMonth();
 d.setUTCFullYear(d.getUTCFullYear()+25+(extra?5:0));
 if(d.getUTCMonth()!==month)d.setUTCDate(0);
 return d.getTime();
}
export async function deriveKey(token,secretHex,mode){
 if(!secret.test(secretHex))throw Error("invalid derivation secret");
 const bytes=Uint8Array.from(secretHex.match(/../g),x=>parseInt(x,16));
 const key=await crypto.subtle.importKey("raw",bytes,{name:"HMAC",hash:"SHA-256"},false,["sign"]);
 return "ALS-"+hex(await crypto.subtle.sign("HMAC",key,enc.encode("ALS-v1:"+mode+":"+token))).toUpperCase();
}
async function signer(env){
 let jwk;try{jwk=JSON.parse(env.ALS_SIGNING_JWK);if(jwk.kty!=="EC"||jwk.crv!=="P-256"||!jwk.d)throw Error();return await crypto.subtle.importKey("jwk",jwk,{name:"ECDSA",namedCurve:"P-256"},false,["sign"]);}catch{fail(503,"signing_not_configured");}
}
export async function certificate(key,kid,payload){
 const input=part({alg:"ES256",typ:"JWT",kid})+"."+part(payload);
 const sig=await crypto.subtle.sign({name:"ECDSA",hash:"SHA-256"},key,enc.encode(input));
 return input+"."+b64(sig);
}
const lookup=(env,digest,mode)=>env.DB.prepare("SELECT * FROM licenses WHERE key_hash=? AND mode=?").bind(digest,mode).first();
function publicLicense(row){return {licenseId:row.id,edition:row.edition,mode:row.mode,perpetual:true,supportUntil:row.support_until};}
async function claim(req,env,c){
 const {token}=await body(req,["token"]);
 if(typeof token!=="string"||!uuid.test(token))fail(400,"invalid_token");
 const digest=await hash(token);
 const order=await env.DB.prepare("SELECT reference,edition,support,paid_at FROM orders WHERE token_hash=? AND mode=? AND status='paid'").bind(digest,c.mode).first();
 if(!order)fail(403,"paid_order_required");
 const key=await deriveKey(token,env.ALS_DERIVATION_SECRET,c.mode),keyHash=await hash(key);
 await env.DB.prepare("INSERT OR IGNORE INTO licenses(id,key_hash,edition,mode,issued_at,support_until) SELECT reference,?,edition,mode,?,? FROM orders WHERE reference=? AND token_hash=? AND mode=? AND status='paid'")
 .bind(keyHash,Date.now(),supportEnd(order.paid_at,order.support),order.reference,digest,c.mode).run();
 const row=await lookup(env,keyHash,c.mode);
 if(!row||row.id!==order.reference)fail(409,"license_key_unavailable");
 if(row.revoked_at!==null)fail(403,"license_revoked");
 return {...publicLicense(row),licenseKey:key};
}
async function deviceOperation(path,req,env,c){
 const {licenseKey,deviceSecret}=await body(req,["licenseKey","deviceSecret"]);
 if(typeof licenseKey!=="string"||!license.test(licenseKey)||typeof deviceSecret!=="string"||!secret.test(deviceSecret))fail(400,"invalid_credentials");
 const kh=await hash(licenseKey),dh=await hash(deviceSecret);
 const row=await lookup(env,kh,c.mode);
 if(!row||row.revoked_at!==null)fail(403,"license_inactive");
 if(path==="/v1/deactivate"){
  await env.DB.prepare("DELETE FROM license_devices WHERE license_id=? AND device_hash=?").bind(row.id,dh).run();
  return {deactivated:true};
 }
 const signingKey=await signer(env);
 if(path==="/v1/activate"){
  // A primary key on license_id makes concurrent activation atomic.
  await env.DB.prepare("INSERT OR IGNORE INTO license_devices(license_id,device_hash,activated_at) SELECT id,?,? FROM licenses WHERE id=? AND mode=? AND revoked_at IS NULL").bind(dh,Date.now(),row.id,c.mode).run();
 }
 const active=await env.DB.prepare("SELECT l.*,d.device_hash FROM licenses l JOIN license_devices d ON d.license_id=l.id WHERE l.id=? AND l.mode=? AND l.revoked_at IS NULL AND d.device_hash=?").bind(row.id,c.mode,dh).first();
 if(!active)fail(409,"device_not_authorized");
 const now=Date.now(),iat=Math.floor(now/1000),exp=iat+30*86400;
 const payload={iss:c.issuer,aud:"ALTOS OS",sub:active.id,edition:active.edition,mode:c.mode,deviceHash:dh,perpetual:true,supportUntil:active.support_until,iat,exp};
 return {...publicLicense(active),certificate:await certificate(signingKey,env.ALS_KEY_ID,payload),expiresAt:exp*1000};
}
function response(x,status=200,cors){
 const headers={"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Vary":"Origin"};
 if(cors)headers["Access-Control-Allow-Origin"]=cors;
 return new Response(JSON.stringify(x),{status,headers});
}
export default {async fetch(req,env){
 let cors;
 try{
  const c=settings(env),origin=req.headers.get("origin"),path=new URL(req.url).pathname;
  if(origin!==null&&origin!==c.site)fail(403,"origin_denied");
  if(origin===c.site)cors=origin;
  if(!["/v1/claim","/v1/activate","/v1/refresh","/v1/deactivate"].includes(path))fail(404,"not_found");
  if(req.method==="OPTIONS"&&cors)return new Response(null,{status:204,headers:{"Access-Control-Allow-Origin":cors,"Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Allow-Headers":"Content-Type","Vary":"Origin","Cache-Control":"no-store"}});
  if(req.method!=="POST")fail(405,"method_not_allowed");
  if(!(await env.ALS_LIMIT.limit({key:req.headers.get("CF-Connecting-IP")||"unknown"})).success)fail(429,"rate_limited");
  return response(await (path==="/v1/claim"?claim(req,env,c):deviceOperation(path,req,env,c)),200,cors);
 }catch(e){return e instanceof HTTPError?response({error:e.message},e.status,cors):response({error:"internal_error"},500,cors);}
}};
