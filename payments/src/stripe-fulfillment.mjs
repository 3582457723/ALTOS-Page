// Stripe raw-body signature verification and restricted private ALS bridge.
const enc=new TextEncoder();
const exact=(r,s)=>typeof s==='string'&&r.exec(s)?.[0]===s;
const session=/^cs_live_[A-Za-z0-9_]{1,90}$/;
const digest=/^[a-f0-9]{64}$/;
const payment=/^pi_[A-Za-z0-9]{1,90}$/;
const charge=/^ch_[A-Za-z0-9]{1,90}$/;
export function fulfillmentReady(env){
 return env.STRIPE_FULFILLMENT_ENABLED==='true'&&typeof env.ALS_CORE?.fetch==='function'&&exact(/^[a-fA-F0-9]{64}$/,env.ALS_PAYMENT_BRIDGE_KEY)&&typeof env.STRIPE_WEBHOOK_SECRET==='string'&&env.STRIPE_WEBHOOK_SECRET.startsWith('whsec_')&&env.STRIPE_WEBHOOK_SECRET.length>12;
}
async function rawBody(req){
 if(!req.body)throw Error('missing body');
 const reader=req.body.getReader(),parts=[];let size=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>262144){await reader.cancel();throw Error('too large')}parts.push(value)}}
 finally{reader.releaseLock()}
 const b=new Uint8Array(size);let offset=0;for(const p of parts){b.set(p,offset);offset+=p.length}return b;
}
export async function verifyStripeEvent(req,secret,now=Math.floor(Date.now()/1000)){
 const header=req.headers.get('Stripe-Signature')||'';
 if(header.length>4096||typeof secret!=='string'||!secret.startsWith('whsec_'))throw Error('signature');
 const parts=header.split(',').map(s=>s.trim()),ts=parts.filter(s=>s.startsWith('t=')).map(s=>s.slice(2));
 const sigs=parts.filter(s=>s.startsWith('v1=')).map(s=>s.slice(3));
 if(ts.length!==1||!exact(/^[0-9]{1,12}$/,ts[0])||Math.abs(now-Number(ts[0]))>300||!sigs.length||sigs.length>16)throw Error('signature');
 const body=await rawBody(req),prefix=enc.encode(ts[0]+'.'),message=new Uint8Array(prefix.length+body.length);message.set(prefix);message.set(body,prefix.length);
 const key=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['verify']);
 let ok=false;
 for(const sig of sigs){if(exact(/^[a-fA-F0-9]{64}$/,sig)&&await crypto.subtle.verify('HMAC',key,Uint8Array.from(sig.match(/../g),s=>parseInt(s,16)),message))ok=true}
 if(!ok)throw Error('signature');
 const event=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(body));
 if(!event||event.livemode!==true||event.account||!exact(/^evt_[A-Za-z0-9_]{1,120}$/,event.id)||typeof event.type!=='string'||!event.data?.object)throw Error('event');
 return event;
}
export async function bridge(env,op,data){
 if(!fulfillmentReady(env))throw Error('fulfillment unavailable');
 const r=await env.ALS_CORE.fetch(new Request('https://als-core.internal/internal/stripe/'+op,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+env.ALS_PAYMENT_BRIDGE_KEY},body:JSON.stringify(data)}));
 if(r.status!==200)throw Error('fulfillment unavailable');
 const v=await r.json();
 if(op==='block'){if(v?.blocked!==true)throw Error('invalid response');return {blocked:true}}
 if(v?.issued!==true)throw Error('invalid response');
 if(op==='fulfill')return {issued:true};
 if(!['Standard','Pro','SCreator'].includes(v.edition)||!exact(/^(?:10|01)(?:10|01)[02468](?:-[0-9A-Z]{5}){3}-[A-F0-9]{5}$/,v.license_key)||!exact(/^[A-Za-z0-9_-]{43}$/,v.activation_secret))throw Error('invalid response');
 return {issued:true,edition:v.edition,license_key:v.license_key,activation_secret:v.activation_secret};
}
export async function handleStripeEvent(event,env,stripePrices,stripeRequest){
 const o=event.data.object;
 if(['checkout.session.completed','checkout.session.async_payment_succeeded'].includes(event.type)){
  if(!exact(session,o.id)||!exact(digest,o.client_reference_id)||!Object.hasOwn(stripePrices,o.metadata?.edition))return {ignored:true};
  const row=await env.DB.prepare('SELECT * FROM stripe_checkouts WHERE token_hash=?').bind(o.client_reference_id).first();
  if(!row)return {ignored:true};
  if(row.edition!==o.metadata.edition||row.price_id!==stripePrices[row.edition]||(row.session_id&&row.session_id!==o.id))throw Error('order conflict');
  // Recover the saved session if Checkout creation succeeded but persistence was interrupted.
  if(!row.session_id)await env.DB.prepare('UPDATE stripe_checkouts SET session_id=? WHERE token_hash=? AND session_id IS NULL').bind(o.id,row.token_hash).run();
  const current=await env.DB.prepare('SELECT * FROM stripe_checkouts WHERE token_hash=?').bind(row.token_hash).first();
  if(!current||current.session_id!==o.id)throw Error('order conflict');
  if(o.payment_status!=='paid')return {pending:true};
  return bridge(env,'fulfill',{session_id:o.id,token_hash:row.token_hash,edition:row.edition});
 }
 if(event.type==='charge.refunded'||event.type==='charge.dispute.created'){
  let pi=o.payment_intent;
  // Some dispute events only identify the charge.
  if(!exact(payment,pi)&&event.type==='charge.dispute.created'&&exact(charge,o.charge)){
   const ch=await stripeRequest(env,'charges/'+encodeURIComponent(o.charge));
   if(ch?.livemode!==true||ch.id!==o.charge)throw Error('charge mismatch');pi=ch.payment_intent;
  }
  if(!exact(payment,pi))throw Error('missing payment reference');
  return bridge(env,'block',{payment_intent:pi,reason:event.type==='charge.refunded'?'billing':'fraud_review'});
 }
 return {ignored:true};
}
