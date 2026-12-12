import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {execFileSync} from "node:child_process";
import worker,{selection,config,view} from "../src/worker.mjs";
const token="4d2ca4e1-8385-4fb7-83e1-ec1302343210",other="5d2ca4e1-8385-4fb7-83e1-ec1302343210";
const base="https://example.com",limiter={limit:async()=>({success:true})};
function fixture(){
 const db=new DatabaseSync(":memory:");db.exec(readFileSync(new URL("../migrations/0001_orders.sql",import.meta.url),"utf8"));
 const DB={prepare(sql){return {bind(...args){return {first:async()=>db.prepare(sql).get(...args),run:async()=>db.prepare(sql).run(...args)};}};}};
 return {db,env:{DB,SITE_BASE:base+"/ALTOS-Page/",PAYMENT_ENABLED:"true",PAYMENT_MODE:"test",ORDER_LIMIT:limiter,STATUS_LIMIT:limiter}};
}
const request=(env,path,data,origin=base)=>worker.fetch(new Request("https://pay.example"+path,{method:data===undefined?"GET":"POST",headers:{origin,"content-type":"application/json"},body:data===undefined?undefined:JSON.stringify(data)}),env);
const input={token,edition:"standard",support:false};
test("six server prices and tampering rejected",()=>{
 for(const [edition,amount] of Object.entries({standard:1000,pro:1500,screator:1650}))for(const support of [true,false])assert.equal(selection({token,edition,support}).amount,amount+(support?500:0));
 for(const x of [null,[],{...input,amount:1},{...input,edition:"__proto__"},{...input,support:"true"},{...input,token:"guess"}])assert.throws(()=>selection(x));
});
test("new legacy orders are retired",async()=>{
 const {env,db}=fixture();
 for(const mode of ["test","bank"]){
  const old={...env,PAYMENT_MODE:mode,PAYMENT_ENABLED:"true",LIVE_APPROVED:"true"};
  assert.equal(config(old).enabled,false);
  assert.equal((await request(old,"/orders",input)).status,410);
 }
 assert.equal(db.prepare("SELECT count(*) n FROM orders").get().n,0);
 db.close();
});
test("historical lookup retains record and excludes bank instructions",async()=>{
 const {env,db}=fixture();
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token))),x=>x.toString(16).padStart(2,"0")).join("");
 const now=Date.now(),reference="ALT0123456789AB";
 db.prepare("INSERT INTO orders(token_hash,reference,edition,support,amount,mode,bank_json,created_at,expires_at) VALUES(?,?,?,?,?,?,?,?,?)").run(digest,reference,"standard",0,1000,"bank","{}",now,now+86400000);
 const status=await (await request(env,"/status",{token})).json();
 assert.equal(status.reference,reference);assert.equal(status.status,"pending");assert.equal(status.bank,undefined);
 assert.equal((await request(env,"/status",{token:other})).status,404);
 db.close();
});
