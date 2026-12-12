import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {createHmac,createHash} from "node:crypto";
import worker,{stripePrices} from "../src/worker.mjs";
const token="4d2ca4e1-8385-4fb7-83e1-ec1302343210",digest=createHash("sha256").update(token).digest("hex"),sid="cs_live_mock",whsec="whsec_mock_signature";
function fixture(t){
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 for(const m of ["0002_stripe_checkouts","0003_stripe_support","0004_stripe_webhook"])db.exec(readFileSync(new URL("../migrations/"+m+".sql",import.meta.url),"utf8"));
 db.prepare("INSERT INTO stripe_checkouts(token_hash,edition,price_id,request_params,created_at,session_id) VALUES(?,?,?,?,?,?)").run(digest,"pro",stripePrices.pro,"",0,sid);
 const calls=[],limiter={limit:async()=>({success:true})};
 const env={SITE_BASE:"https://example.com",STRIPE_SECRET_KEY:"sk_live_mock_not_real",STRIPE_WEBHOOK_SECRET:whsec,STRIPE_FULFILLMENT_ENABLED:"true",ALS_PAYMENT_BRIDGE_KEY:"ab".repeat(32),STATUS_LIMIT:limiter,ORDER_LIMIT:limiter,DB:{prepare(sql){return {bind(...p){return {first:async()=>db.prepare(sql).get(...p),run:async()=>db.prepare(sql).run(...p)}}}}},ALS_CORE:{async fetch(r){const body=await r.json();calls.push({path:new URL(r.url).pathname,body});assert.equal(r.headers.get("authorization"),"Bearer "+"ab".repeat(32));return Response.json(new URL(r.url).pathname.endsWith("/claim")?{issued:true,edition:"Pro",license_key:"10108-ABCDE-FGHIJ-KLMNO-ABCDE",activation_secret:"A".repeat(43)}:new URL(r.url).pathname.endsWith("/block")?{blocked:true}:{issued:true})}}};
 const webhook=e=>{const time=Math.floor(Date.now()/1000),raw=JSON.stringify(e),sig=createHmac("sha256",whsec).update(time+"."+raw).digest("hex");return worker.fetch(new Request("https://pay.example/api/stripe-webhook",{method:"POST",headers:{"Stripe-Signature":"t="+time+",v1="+sig},body:raw}),env)};
 const claim=(value=token)=>worker.fetch(new Request("https://pay.example/api/stripe-license",{method:"POST",headers:{origin:"https://example.com","content-type":"application/json"},body:JSON.stringify({token:value})}),env);
 return {db,env,calls,webhook,claim};
}
test("claim requires original token AND reconciled positive payment",async t=>{
 const s=fixture(t);
 assert.equal((await s.claim("5d2ca4e1-8385-4fb7-83e1-ec1302343210")).status,404);
 assert.equal((await s.claim()).status,409);
 for(const state of ["free","refunded","processing","partially_refunded","refund_pending"]){
  s.db.prepare("UPDATE stripe_checkouts SET payment_state=?").run(state);
  assert.equal((await s.claim()).status,409);
 }
 assert.equal(s.calls.length,0);
 s.db.prepare("UPDATE stripe_checkouts SET payment_state='paid'").run();
 const r=await s.claim();assert.equal(r.status,200);assert.equal(r.headers.get("cache-control"),"no-store");assert.equal((await r.json()).edition,"Pro");
 s.db.prepare("UPDATE stripe_checkouts SET support=1").run();assert.equal((await s.claim()).status,409);
 s.env.STRIPE_FULFILLMENT_ENABLED="false";assert.equal((await s.claim()).status,503);
});
test("dispute event places durable private-core review block, failures retry",async t=>{
 const s=fixture(t),event={id:"evt_dispute_mock",livemode:true,type:"charge.dispute.created",data:{object:{payment_intent:"pi_mock"}}};
 assert.equal((await s.webhook(event)).status,200);
 assert.equal(s.calls[0].body.reason,"fraud_review");
 s.env.ALS_CORE.fetch=async()=>new Response(null,{status:503});
 assert.equal((await s.webhook(event)).status,500);
});
