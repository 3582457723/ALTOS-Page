import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {createHmac,createHash} from "node:crypto";
import worker,{stripePrices} from "../src/worker.mjs";
const token="4d2ca4e1-8385-4fb7-83e1-ec1302343210",digest=createHash("sha256").update(token).digest("hex"),sid="cs_live_mock",whsec="whsec_mock_signature";
function fixture(t){
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 db.exec(readFileSync(new URL("../migrations/0002_stripe_checkouts.sql",import.meta.url),"utf8"));
 db.prepare("INSERT INTO stripe_checkouts VALUES(?,?,?,?,?,?)").run(digest,"pro",stripePrices.pro,"",0,sid);
 const calls=[],limiter={limit:async()=>({success:true})};
 const env={SITE_BASE:"https://example.com",STRIPE_WEBHOOK_SECRET:whsec,STRIPE_FULFILLMENT_ENABLED:"true",ALS_PAYMENT_BRIDGE_KEY:"ab".repeat(32),STATUS_LIMIT:limiter,ORDER_LIMIT:limiter,DB:{prepare(sql){return {bind(...p){return {first:async()=>db.prepare(sql).get(...p),run:async()=>db.prepare(sql).run(...p)}}}}},ALS_CORE:{async fetch(r){const body=await r.json();calls.push({path:new URL(r.url).pathname,body});assert.equal(r.headers.get("authorization"),"Bearer "+"ab".repeat(32));return Response.json(new URL(r.url).pathname.endsWith("/claim")?{issued:true,edition:"Pro",license_key:"10108-ABCDE-FGHIJ-KLMNO-ABCDE",activation_secret:"A".repeat(43)}:new URL(r.url).pathname.endsWith("/block")?{blocked:true}:{issued:true})}}};
 const event={id:"evt_mock",livemode:true,type:"checkout.session.completed",data:{object:{id:sid,client_reference_id:digest,metadata:{edition:"pro"},payment_status:"paid"}}};
 const webhook=(e=event,{bad=false,age=0,tamper=false}={})=>{const time=Math.floor(Date.now()/1000)-age,raw=JSON.stringify(e),sig=createHmac("sha256",whsec).update(time+"."+raw).digest("hex");return worker.fetch(new Request("https://pay.example/api/stripe-webhook",{method:"POST",headers:{"Stripe-Signature":"t="+time+",v1="+(bad?"0".repeat(64):sig)},body:tamper?raw+" ":raw}),env)};
 const claim=(value=token)=>worker.fetch(new Request("https://pay.example/api/stripe-license",{method:"POST",headers:{origin:"https://example.com","content-type":"application/json"},body:JSON.stringify({token:value})}),env);
 return {db,env,calls,event,webhook,claim};
}
test("raw signed live webhook forwards paid order, rejects fake stale modified and test events",async t=>{
 const s=fixture(t);
 assert.equal((await s.webhook(s.event,{bad:true})).status,400);
 assert.equal((await s.webhook(s.event,{age:301})).status,400);
 assert.equal((await s.webhook(s.event,{tamper:true})).status,400);
 assert.equal((await s.webhook({...s.event,livemode:false})).status,400);assert.equal(s.calls.length,0);
 const r=await s.webhook();assert.equal(r.status,200);assert.deepEqual(await r.json(),{received:true});
 assert.deepEqual(s.calls[0],{path:"/internal/stripe/fulfill",body:{session_id:sid,token_hash:digest,edition:"pro"}});
 assert.equal((await s.webhook()).status,200);
 s.event.data.object.payment_status="unpaid";assert.equal((await s.webhook()).status,200);assert.equal(s.calls.length,2);
});
test("claim requires original token, returns no-store and does not leak on webhook",async t=>{
 const s=fixture(t);
 assert.equal((await s.claim("5d2ca4e1-8385-4fb7-83e1-ec1302343210")).status,404);
 assert.equal(s.calls.length,0);
 const r=await s.claim();assert.equal(r.status,200);assert.equal(r.headers.get("cache-control"),"no-store");assert.equal((await r.json()).edition,"Pro");
 s.env.STRIPE_FULFILLMENT_ENABLED="false";assert.equal((await s.claim()).status,503);
});
test("refund/dispute events block and failures cause Stripe retry",async t=>{
 const s=fixture(t);
 for(const type of ["charge.refunded","charge.dispute.created"]){const r=await s.webhook({...s.event,type,data:{object:{payment_intent:"pi_mock"}}});assert.equal(r.status,200)}
 assert.equal(s.calls[0].body.reason,"billing");assert.equal(s.calls[1].body.reason,"fraud_review");
 s.env.ALS_CORE.fetch=async()=>new Response(null,{status:503});
 assert.equal((await s.webhook()).status,503);
});
