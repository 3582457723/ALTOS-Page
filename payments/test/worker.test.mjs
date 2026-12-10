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
test("test mode, bank mode fails closed without explicit prerequisites",()=>{
 const {env}=fixture();
 assert.equal(config({...env,PAYMENT_ENABLED:"false"}).enabled,false);
 assert.equal(config({...env,PAYMENT_MODE:"bank"}).enabled,false);
 const bank={bank:"Example",branch:"Example",type:"ordinary",number:"1234567",holder:"EXAMPLE"};
 const live={...env,PAYMENT_MODE:"bank",LIVE_APPROVED:"true",BANK_DETAILS_JSON:JSON.stringify(bank),TERMS_URL:base+"/terms/"};
 assert.equal(config(live).enabled,true);
 assert.equal(config({...live,TERMS_URL:"https://other.example/"}).enabled,false);
 assert.equal(config({...live,BANK_DETAILS_JSON:"{}"}).enabled,false);
});
test("order creation, retry, lookup, SQL confirmation, audit and duplicate receipt",async()=>{
 const {db,env}=fixture();
 const a=await request(env,"/orders",input);assert.equal(a.status,200);const first=await a.json();
 assert.equal(first.status,"pending");assert.equal(first.amount,1000);assert.equal(first.bank,undefined);
 assert.equal((await (await request(env,"/orders",input)).json()).reference,first.reference);
 assert.equal((await request(env,"/orders",{...input,support:true})).status,409);
 assert.equal((await request(env,"/status",{token:other})).status,404);
 assert.equal((await request(env,"/status",{token,status:"paid"})).status,400);
 assert.equal((await request(env,"/orders",input,"https://bad.example")).status,403);
 assert.equal((await request({...env,ORDER_LIMIT:{limit:async()=>({success:false})}},"/orders",input)).status,429);
 const row=db.prepare("SELECT * FROM orders").get();assert.notEqual(row.token_hash,token);
 assert.equal(view(row,row.expires_at).status,"expired");
 const script=new URL("../admin/order-sql.mjs",import.meta.url);
 const run=(...args)=>execFileSync(process.execPath,[decodeURIComponent(script.pathname),...args],{encoding:"utf8"});
 db.exec(run("confirm","test",first.reference,"1500","TESTREF001"));
 assert.equal((await (await request(env,"/status",{token})).json()).status,"pending");
 db.exec(run("confirm","test",first.reference,"1000","TESTREF001"));
 assert.equal((await (await request(env,"/status",{token})).json()).status,"paid");
 db.exec(run("confirm","test",first.reference,"1000","TESTREF001"));
 assert.equal(db.prepare("SELECT count(*) AS n FROM order_audit").get().n,2);
 const second=await (await request(env,"/orders",{...input,token:other})).json();
 assert.throws(()=>db.exec(run("confirm","test",second.reference,"1000","TESTREF001")));
 assert.equal((await (await request(env,"/status",{token:other})).json()).status,"pending");
 db.exec(run("cancel","test",second.reference,"1000"));
 assert.equal((await (await request(env,"/status",{token:other})).json()).status,"cancelled");
 assert.throws(()=>db.exec("UPDATE orders SET amount=1500 WHERE reference='"+first.reference+"'"));
});
test("bank snapshot and order token isolation",async()=>{
 const {env}=fixture(),bank={bank:"Test fixture",branch:"Branch",type:"ordinary",number:"1234567",holder:"EXAMPLE"};
 const live={...env,PAYMENT_MODE:"bank",LIVE_APPROVED:"true",BANK_DETAILS_JSON:JSON.stringify(bank),TERMS_URL:base+"/terms/"};
 const cfg=await (await request(live,"/config")).json();assert.equal(cfg.bank,undefined);
 const a=await (await request(live,"/orders",input)).json();assert.deepEqual(a.bank,bank);
 const changed={...live,BANK_DETAILS_JSON:JSON.stringify({...bank,number:"7654321"})};
 const b=await (await request(changed,"/status",{token})).json();assert.equal(b.bank.number,"1234567");
 assert.equal((await request(changed,"/status",{token:other})).status,404);
});
