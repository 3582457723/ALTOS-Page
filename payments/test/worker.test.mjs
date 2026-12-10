import test from "node:test";
import assert from "node:assert/strict";
import worker,{selection,checkoutForm,validSignature} from "../src/worker.mjs";
const order="4d2ca4e1-8385-4fb7-83e1-ec1302343210";
const base=new URL("https://example.com/ALTOS-Page/");
const input={order,edition:"standard",support:false};
test("all six server-side prices and support selections",()=>{
 for(const [edition,price] of Object.entries({standard:1000,pro:1500,screator:1650}))for(const support of [false,true]){
  const s=selection({order,edition,support});assert.equal(s.total,price+(support?500:0));
  const form=checkoutForm(s,base);assert.equal(form.get("line_items[0][price_data][unit_amount]"),String(price));assert.equal(form.get("line_items[0][price_data][currency]"),"jpy");
  assert.equal(form.get("line_items[1][price_data][unit_amount]"),support?"500":null);
  assert.equal(form.get("mode"),"payment");assert.equal(form.get("adaptive_pricing[enabled]"),"false");
  assert.equal(new URL(form.get("success_url")).hash,"#"+order);
 }
});
test("reject malformed or tampered selections",()=>{
 for(const body of [null,[],{...input,amount:1},{...input,support:"false"},{...input,edition:"__proto__"},{...input,edition:"enterprise"},{...input,order:"123"}])assert.throws(()=>selection(body));
});
const secret="whsec_unit_test",enc=new TextEncoder();
async function sign(raw,ts=Math.floor(Date.now()/1000)){
 const key=await crypto.subtle.importKey("raw",enc.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
 const sig=await crypto.subtle.sign("HMAC",key,enc.encode(ts+"."+raw));
 return "t="+ts+",v1="+Buffer.from(sig).toString("hex");
}
test("raw-body signature, replay window and secret verification",async()=>{
 const raw='{"example":true}',header=await sign(raw);
 assert.equal(await validSignature(enc.encode(raw),header,secret),true);
 assert.equal(await validSignature(enc.encode(raw+" "),header,secret),false);
 assert.equal(await validSignature(enc.encode(raw),header,"other"),false);
 assert.equal(await validSignature(enc.encode(raw),await sign(raw,Math.floor(Date.now()/1000)-301),secret),false);
 assert.equal(await validSignature(enc.encode(raw),"t=invalid,v1=00",secret),false);
});
const env={SITE_BASE:base.href,CHECKOUT_ENABLED:"true",STRIPE_SECRET_KEY:"sk_test_unit",STRIPE_WEBHOOK_SECRET:secret,
 CHECKOUT_LIMIT:{limit:async()=>({success:true})},STATUS_LIMIT:{limit:async()=>({success:true})}};
const req=(path,method="GET",data,origin=base.origin)=>new Request("https://worker.example"+path,{method,headers:{"origin":origin,"content-type":"application/json"},body:data===undefined?undefined:JSON.stringify(data)});
test("disabled/live modes fail closed and foreign origins rejected",async()=>{
 for(const e of [{...env,CHECKOUT_ENABLED:"false"},{...env,STRIPE_SECRET_KEY:"sk_live_unit"},{...env,STRIPE_WEBHOOK_SECRET:""}]){
  assert.equal((await (await worker.fetch(req("/config"),e)).json()).enabled,false);
  assert.equal((await worker.fetch(req("/checkout","POST",input),e)).status,503);
 }
 assert.equal((await worker.fetch(req("/config","GET",undefined,"https://evil.example"),env)).status,403);
 assert.equal((await worker.fetch(req("/checkout","POST",{...input,total:1}),env)).status,400);
 assert.equal((await worker.fetch(req("/checkout","POST",input),{...env,CHECKOUT_LIMIT:{limit:async()=>({success:false})}})).status,429);
});
test("unsigned webhook cannot access DB",async()=>{
 const res=await worker.fetch(req("/webhook","POST",{type:"checkout.session.completed"}),env);assert.equal(res.status,400);
});
test("verified paid webhook is idempotent; wrong amounts and expiry cannot overwrite paid",async()=>{
 let row={id:order,edition:"standard",support:0,amount:1000,status:"pending",session_id:null,paid_at:null};let changes=0;
 const DB={prepare(sql){return {bind(...args){return {first:async()=>({...row}),run:async()=>{
  if(sql.includes("status='paid'")){if(!row.session_id||row.session_id===args[0]){row.status="paid";row.session_id=args[0];row.paid_at??=args[1];changes++;}}
  else if(sql.includes("status='expired'")&&row.status==="pending"){row.status="expired";row.session_id=args[0];}
  return {success:true};
 }};}};}};
 const session={object:"checkout.session",livemode:false,mode:"payment",client_reference_id:order,metadata:{order_id:order,edition:"standard",extended_support:"0"},currency:"jpy",amount_total:1000,id:"cs_test_unit",status:"complete",payment_status:"paid"};
 async function event(s,type="checkout.session.completed"){
  const body=JSON.stringify({type,livemode:false,data:{object:s}});
  return worker.fetch(new Request("https://worker.example/webhook",{method:"POST",headers:{"stripe-signature":await sign(body)},body}),{...env,DB});
 }
 assert.equal((await event({...session,amount_total:1})).status,409);assert.equal(changes,0);
 assert.equal((await event({...session,payment_status:"unpaid"})).status,200);assert.equal(row.status,"pending");
 assert.equal((await event(session)).status,200);const paidAt=row.paid_at;assert.equal(row.status,"paid");
 assert.equal((await event(session)).status,200);assert.equal(row.paid_at,paidAt);
 assert.equal((await event({...session,status:"expired",payment_status:"unpaid"},"checkout.session.expired")).status,200);assert.equal(row.status,"paid");
 const status=await worker.fetch(req("/status","POST",{order}),{...env,DB});
 assert.deepEqual(await status.json(),{status:"paid",edition:"standard",support:false,amount:1000,currency:"JPY",mode:"test"});
});
