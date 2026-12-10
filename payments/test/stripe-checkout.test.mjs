import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import worker,{stripePrices,stripeSelection} from "../src/worker.mjs";
const token="4d2ca4e1-8385-4fb7-83e1-ec1302343210",other="5d2ca4e1-8385-4fb7-83e1-ec1302343210";
const origin="https://example.com",limiter={limit:async()=>({success:true})};
function fixture(){
 const db=new DatabaseSync(":memory:");db.exec(readFileSync(new URL("../migrations/0002_stripe_checkouts.sql",import.meta.url),"utf8"));
 db.exec(readFileSync(new URL("../migrations/0003_stripe_support.sql",import.meta.url),"utf8"));
 const DB={prepare(sql){return {bind(...args){return {first:async()=>db.prepare(sql).get(...args),run:async()=>db.prepare(sql).run(...args)};}};}};
 return {db,env:{DB,SITE_BASE:origin+"/ALTOS-Page/",DOMAIN:origin+"/ALTOS-Page/",TERMS_URL:origin+"/terms/",STRIPE_SECRET_KEY:"sk_live_mock_not_real",STRIPE_CHECKOUT_ENABLED:"true",STRIPE_LIVE_APPROVED:"true",ORDER_LIMIT:limiter,STATUS_LIMIT:limiter}};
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
