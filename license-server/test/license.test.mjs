import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import worker,{deriveKey,supportEnd} from "../src/worker.mjs";
import {verifyCertificate} from "../src/verify.mjs";
const enc=new TextEncoder(),digest=async s=>Buffer.from(await crypto.subtle.digest("SHA-256",enc.encode(s))).toString("hex");
const token="12345678-1234-4123-8123-123456789abc",deviceSecret="ab".repeat(32),device2="cd".repeat(32);
const now=Date.now();
const ref="ALT0123456789AB";
async function setup(){
 const db=new DatabaseSync(":memory:");
 for(const file of ["0001_orders.sql","0002_licenses.sql"])db.exec(readFileSync(new URL("../../payments/migrations/"+file,import.meta.url),"utf8"));
 db.prepare("INSERT INTO orders(token_hash,reference,edition,support,amount,mode,created_at,expires_at) VALUES(?,?,?,?,?,?,?,?)").run(await digest(token),ref,"pro",1,2000,"test",now,now+86400000);
 const pair=await crypto.subtle.generateKey({name:"ECDSA",namedCurve:"P-256"},true,["sign","verify"]);
 const publicKey=await crypto.subtle.exportKey("jwk",pair.publicKey);
 const env={ALS_ENABLED:"true",ALS_MODE:"test",ALS_KEY_ID:"test-v1",ALS_DERIVATION_SECRET:"01".repeat(32),ALS_SIGNING_JWK:JSON.stringify(await crypto.subtle.exportKey("jwk",pair.privateKey)),SITE_BASE:"https://example.com",ALS_LIMIT:{limit:async()=>({success:true})},DB:{prepare(sql){return {bind(...args){return {first:async()=>db.prepare(sql).get(...args)??null,run:async()=>db.prepare(sql).run(...args)}}}}}};
 const call=async(path,x)=>{const r=await worker.fetch(new Request("https://license.example.com/v1/"+path,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(x)}),env);return {status:r.status,data:await r.json()};};
 return {db,env,call,publicKey};
}
test("paid order, stable issuance, device binding, signature, transfer, revocation",async()=>{
 const {db,env,call,publicKey}=await setup();
 try{
 assert.equal((await call("claim",{token})).status,403);
 db.prepare("UPDATE orders SET status='paid',paid_at=?,receipt_ref='TEST1' WHERE reference=?").run(now,ref);
 const first=await call("claim",{token});
 assert.equal(first.status,200);
 const {licenseKey}=first.data;
 assert.equal(first.data.supportUntil,supportEnd(now,true));
 assert.equal((await call("claim",{token})).data.licenseKey,licenseKey);
 assert.equal(db.prepare("SELECT count(*) AS n FROM licenses").get().n,1);
 assert.equal(db.prepare("SELECT key_hash FROM licenses").get().key_hash,await digest(licenseKey));
 const credentials={licenseKey,deviceSecret};
 assert.equal((await call("refresh",credentials)).status,409);
 const a=await call("activate",credentials);
 assert.equal(a.status,200);
 assert.equal((await call("activate",{licenseKey,deviceSecret:device2})).status,409);
 const opts={trustedKeys:{"test-v1":publicKey},mode:"test",deviceSecret};
 assert.equal((await verifyCertificate(a.data.certificate,opts)).edition,"pro");
 await assert.rejects(verifyCertificate(a.data.certificate,{...opts,deviceSecret:device2}));
 await assert.rejects(verifyCertificate(a.data.certificate,{...opts,mode:"bank"}));
 await assert.rejects(verifyCertificate(a.data.certificate,{...opts,now:a.data.expiresAt}));
 const [h,p,s]=a.data.certificate.split(".");
 await assert.rejects(verifyCertificate(h+"."+p+"."+(s[0]==="A"?"B":"A")+s.slice(1),opts));
 assert.equal((await call("refresh",credentials)).status,200);
 assert.equal((await call("deactivate",credentials)).status,200);
 assert.equal((await call("refresh",credentials)).status,409);
 assert.equal((await call("activate",{licenseKey,deviceSecret:device2})).status,200);
 db.prepare("UPDATE licenses SET revoked_at=? WHERE id=?").run(Date.now(),ref);
 assert.equal((await call("claim",{token})).status,403);
 assert.equal((await call("refresh",{licenseKey,deviceSecret:device2})).status,403);
 assert.equal(db.prepare("SELECT count(*) AS n FROM license_devices").get().n,0);
 assert.deepEqual(db.prepare("SELECT event FROM license_audit ORDER BY id").all().map(x=>x.event),["issued","activated","deactivated","activated","revoked","deactivated"]);
 }finally{db.close();}
});
test("environment isolation, input validation, rate limit",async()=>{
 const {db,env,call}=await setup();
 try{
 db.prepare("UPDATE orders SET status='paid',paid_at=?,receipt_ref='TEST1' WHERE reference=?").run(now,ref);
 env.ALS_MODE="bank";
 assert.equal((await call("claim",{token})).status,503);
 env.ALS_LIVE_APPROVED="true";
 assert.equal((await call("claim",{token})).status,403);
 env.ALS_MODE="test";
 assert.equal((await call("claim",{token,amount:0})).status,400);
 env.ALS_LIMIT.limit=async()=>({success:false});
 assert.equal((await call("claim",{token})).status,429);
 }finally{db.close();}
});
test("derivation and leap-day handling",async()=>{
 const k=await deriveKey(token,"01".repeat(32),"test");
 assert.match(k,/^ALS-[0-9A-F]{64}$/);
 assert.notEqual(k,await deriveKey(token,"01".repeat(32),"bank"));
 assert.equal(new Date(supportEnd(Date.UTC(2024,1,29),false)).toISOString(),"2049-02-28T00:00:00.000Z");
});
