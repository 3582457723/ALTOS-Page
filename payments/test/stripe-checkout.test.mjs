import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import worker,{stripePrices,stripeSelection,verifyStripeSignature} from "../src/worker.mjs";
const token="4d2ca4e1-8385-4fb7-83e1-ec1302343210",other="5d2ca4e1-8385-4fb7-83e1-ec1302343210";
const origin="https://example.com",limiter={limit:async()=>({success:true})};
function fixture(){
 const db=new DatabaseSync(":memory:");db.exec(readFileSync(new URL("../migrations/0002_stripe_checkouts.sql",import.meta.url),"utf8"));
 db.exec(readFileSync(new URL("../migrations/0003_stripe_support.sql",import.meta.url),"utf8"));
 db.exec(readFileSync(new URL("../migrations/0004_stripe_webhook.sql",import.meta.url),"utf8"));
 const DB={prepare(sql){return {bind(...args){return {first:async()=>db.prepare(sql).get(...args),run:async()=>db.prepare(sql).run(...args)};}};}};
 return {db,env:{DB,SITE_BASE:origin+"/ALTOS-Page/",DOMAIN:origin+"/ALTOS-Page/",TERMS_URL:origin+"/terms/",STRIPE_SECRET_KEY:"sk_live_mock_not_real",STRIPE_WEBHOOK_SECRET:"whsec_mock_only",STRIPE_CHECKOUT_ENABLED:"true",STRIPE_LIVE_APPROVED:"true",ORDER_LIMIT:limiter,STATUS_LIMIT:limiter}};
}
const request=(env,path,data)=>worker.fetch(new Request("https://pay.example"+path,{method:data===undefined?"GET":"POST",headers:{origin,"content-type":"application/json"},body:data===undefined?undefined:JSON.stringify(data)}),env);
const input={token,edition:"standard",support:false};
test("server allowlist maps all three live prices; rejects price tampering and unregistered support",()=>{
 for(const edition of ["standard","pro","screator"])assert.equal(stripeSelection({...input,edition}).price,stripePrices[edition]);
 for(const x of [{...input,edition:"__proto__"},{...input,price:"price_fake"},{...input,support:true}])assert.throws(()=>stripeSelection(x));
});
test("production gate and support fail without contacting Stripe",async()=>{
 const {db,env}=fixture();try{
 assert.equal((await request({...env,STRIPE_SECRET_KEY:"sk_test_mock"},"/api/create-checkout-session",input)).status,503);
 assert.equal((await request({...env,STRIPE_LIVE_APPROVED:"false"},"/api/create-checkout-session",input)).status,503);
 assert.equal((await request(env,"/api/create-checkout-session",{...input,support:true})).status,400);
 assert.equal((await (await request(env,"/config")).json()).stripeEnabled,true);
 assert.equal((await (await request({...env,TERMS_URL:""},"/config")).json()).stripeEnabled,false);
 }finally{db.close();}
});
test("mock Stripe session retry and status use the same durable session; no live request",async t=>{
 const {db,env}=fixture();let posts=0,gets=0,session,requestParams;
 t.after(()=>db.close());
 t.mock.method(globalThis,"fetch",async(url,options)=>{
  assert.ok(String(url).startsWith("https://api.stripe.com/v1/checkout/sessions"));
  if(options.method==="POST"){
   posts++;requestParams=new URLSearchParams(options.body);
   assert.equal(requestParams.get("line_items[0][price]"),stripePrices.standard);
   assert.equal(requestParams.get("automatic_tax[enabled]"),"true");
   assert.equal(requestParams.get("success_url"),origin+"/ALTOS-Page/purchase/stripe-result/?return=success&session_id={CHECKOUT_SESSION_ID}#standard");
   assert.equal(options.headers["Idempotency-Key"],"altos-studio-"+requestParams.get("client_reference_id"));
   session={id:"cs_live_mock",livemode:true,mode:"payment",status:"open",payment_status:"unpaid",client_reference_id:requestParams.get("client_reference_id"),metadata:{edition:"standard"},url:"https://checkout.stripe.com/c/pay/mock"};
  }else{gets++;assert.equal(url,"https://api.stripe.com/v1/checkout/sessions/cs_live_mock");}
  return Response.json(session);
 });
 const first=await request(env,"/api/create-checkout-session",input);assert.equal(first.status,200);assert.equal((await first.json()).session_id,"cs_live_mock");
 assert.equal((await request(env,"/api/create-checkout-session",input)).status,200);assert.equal(posts,1);assert.equal(gets,1);
 assert.equal((await request(env,"/api/create-checkout-session",{...input,edition:"pro"})).status,409);
 assert.equal((await request(env,"/api/stripe-status",{token:other})).status,404);
 session={...session,status:"complete",payment_status:"paid",url:null};
 const status=await (await request(env,"/api/stripe-status",{token})).json();assert.equal(status.payment_status,"paid");assert.equal(status.url,undefined);
 assert.equal(posts,1);
});
test("optional support is a verified second Stripe line item; no real API requests",async t=>{
 const {db,env}=fixture();t.after(()=>db.close());const supportId="price_mockSupport500";
 let postCount=0;
 t.mock.method(globalThis,"fetch",async(url,opts)=>{
  if(String(url).endsWith("/prices/"+supportId))return Response.json({id:supportId,livemode:true,active:true,currency:"jpy",type:"one_time",unit_amount:500});
  assert.equal(opts.method,"POST");postCount++;
  const p=new URLSearchParams(opts.body);
  assert.equal(p.get("line_items[0][price]"),stripePrices.standard);
  assert.equal(p.get("line_items[1][price]"),supportId);
  assert.equal(p.get("metadata[support]"),"1");
  assert.ok(p.get("success_url").endsWith("#standard-support"));
  return Response.json({id:"cs_live_mock_support",livemode:true,mode:"payment",status:"open",payment_status:"unpaid",client_reference_id:p.get("client_reference_id"),metadata:{edition:"standard",support:"1"},url:"https://checkout.stripe.com/c/pay/mock"});
 });
 const configured={...env,STRIPE_SUPPORT_PRICE_ID:supportId};
 const res=await request(configured,"/api/create-checkout-session",{...input,support:true});
 assert.equal(res.status,200);assert.equal((await res.json()).support,true);assert.equal(postCount,1);
 assert.equal((await request(configured,"/api/create-checkout-session",input)).status,409);
 assert.equal(db.prepare("SELECT support FROM stripe_checkouts").get().support,1);
});

const webhookSecret="whsec_mock_only",encoder=new TextEncoder();
async function signature(raw,ts=Math.floor(Date.now()/1000)){
 const key=await crypto.subtle.importKey("raw",encoder.encode(webhookSecret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
 const signed=await crypto.subtle.sign("HMAC",key,encoder.encode(ts+"."+raw));
 return "t="+ts+",v1="+Buffer.from(signed).toString("hex");
}
async function webhook(env,event,override){
 const raw=JSON.stringify(event);
 return worker.fetch(new Request("https://pay.example/api/stripe-webhook",{method:"POST",headers:{"stripe-signature":override??await signature(raw)},body:raw}),env);
}
test("webhook raw-byte signature and timestamp validation",async()=>{
 const raw='{"id":"evt_mock"}',sig=await signature(raw);
 assert.equal(await verifyStripeSignature(encoder.encode(raw),sig,webhookSecret),true);
 assert.equal(await verifyStripeSignature(encoder.encode(raw+" "),sig,webhookSecret),false);
 assert.equal(await verifyStripeSignature(encoder.encode(raw),await signature(raw,Math.floor(Date.now()/1000)-301),webhookSecret),false);
 const {env,db}=fixture();try{
  assert.equal((await webhook(env,{id:"evt_invalid",livemode:true},"bad")).status,400);
  assert.equal((await webhook(env,{id:"evt_sandbox",livemode:false})).status,400);
 }finally{db.close();}
});
test("signed webhooks reconcile live state, early delivery, duplicate and old events, refunds and mismatches offline",async t=>{
 const {db,env}=fixture();t.after(()=>db.close());
 const digest=Buffer.from(await crypto.subtle.digest("SHA-256",encoder.encode(token))).toString("hex");
 const sid="cs_live_mock_reconcile",pi="pi_mock_reconcile";
 db.prepare("INSERT INTO stripe_checkouts(token_hash,edition,price_id,request_params,created_at,support) VALUES(?,?,?,?,?,0)").run(digest,"standard",stripePrices.standard,"",Date.now());
 let current={id:sid,livemode:true,mode:"payment",status:"complete",payment_status:"unpaid",currency:"jpy",amount_total:1100,payment_intent:pi,client_reference_id:digest,metadata:{edition:"standard"}};
 let intent={id:pi,livemode:true,currency:"jpy",amount:1100,amount_received:0,status:"processing"};
 let refunds=[],itemPrice=stripePrices.standard,reads=0;
 t.mock.method(globalThis,"fetch",async(url,opts)=>{
  reads++;assert.equal(opts.method,"GET");const path=new URL(url).pathname;
  if(path.endsWith("/line_items"))return Response.json({has_more:false,data:[{price:{id:itemPrice},quantity:1,currency:"jpy",amount_total:1100}]});
  if(path==="/v1/payment_intents/"+pi)return Response.json(intent);
  if(path==="/v1/refunds")return Response.json({has_more:false,data:refunds});
  if(path==="/v1/checkout/sessions")return Response.json({has_more:false,data:[current]});
  assert.equal(path,"/v1/checkout/sessions/"+sid);return Response.json(current);
 });
 const event=(id,type="checkout.session.completed",obj={id:sid,client_reference_id:digest})=>({id,livemode:true,type,data:{object:obj}});
 const row=()=>db.prepare("SELECT * FROM stripe_checkouts").get();
 assert.equal((await webhook(env,event("evt_1"))).status,200);assert.equal(row().payment_state,"processing");assert.equal(row().session_id,sid);
 current={...current,payment_status:"paid"};intent={...intent,status:"succeeded",amount_received:1100};
 assert.equal((await webhook(env,event("evt_2","checkout.session.async_payment_succeeded"))).status,200);assert.equal(row().payment_state,"paid");
 const count=reads;assert.equal((await webhook(env,event("evt_2","checkout.session.async_payment_succeeded"))).status,200);assert.equal(reads,count);
 assert.equal((await webhook(env,event("evt_3","checkout.session.async_payment_failed"))).status,200);assert.equal(row().payment_state,"paid");
 itemPrice="price_wrong";assert.equal((await webhook(env,event("evt_wrong"))).status,409);assert.equal(row().payment_state,"paid");itemPrice=stripePrices.standard;
 refunds=[{payment_intent:pi,currency:"jpy",amount:200,status:"pending"}];
 assert.equal((await webhook(env,event("evt_4","refund.created",{payment_intent:pi}))).status,200);assert.equal(row().payment_state,"refund_pending");
 refunds=[{...refunds[0],status:"succeeded"}];
 assert.equal((await webhook(env,event("evt_5","refund.updated",{payment_intent:pi}))).status,200);assert.equal(row().payment_state,"partially_refunded");assert.equal(row().amount_refunded,200);
 refunds.push({payment_intent:pi,currency:"jpy",amount:900,status:"succeeded"});
 assert.equal((await webhook(env,event("evt_6","charge.refunded",{payment_intent:pi}))).status,200);assert.equal(row().payment_state,"refunded");
 assert.equal(db.prepare("SELECT count(*) n FROM stripe_webhook_events").get().n,6);
 assert.equal(row().revision,6);
});
