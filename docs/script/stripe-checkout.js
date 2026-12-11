(() => {
"use strict";
const $=id=>document.getElementById(id),button=$("stripe-pay"),result=$("stripe-result");
if(!button&&!result)return;
let api;try{const u=new URL(window.ALTOS_PAYMENT_API);if(u.protocol==="https:"&&!u.username&&!u.password&&u.pathname==="/"&&!u.search&&!u.hash)api=u.origin;}catch{}
const t=(ja,en)=>document.documentElement.lang.toLowerCase().startsWith("en")?en:ja;
const names={standard:"ALTOS Standard",pro:"ALTOS Pro",screator:"ALTOS SCreator"};
const valid=e=>Object.hasOwn(names,e);
const key=(e,s=false)=>"altos-stripe-live-v1:"+e+(s?"-support":"");
async function request(path,data){
 const res=await fetch(api+path,{method:data?"POST":"GET",headers:data?{"Content-Type":"application/json"}:{},body:data?JSON.stringify(data):undefined,credentials:"omit",cache:"no-store",referrerPolicy:"no-referrer",signal:AbortSignal.timeout(20000)});
 const value=await res.json();if(!res.ok)throw Error(value.error||"request_failed");return value;
}
function navigate(data,edition,support=false){
 if(data.edition!==edition||!!data.support!==support||typeof data.session_id!=="string"||!data.session_id.startsWith("cs_live_"))throw Error("invalid_session");
 if(data.status!=="open")return false;
 const url=new URL(data.url);if(url.origin!=="https://checkout.stripe.com"||url.username||url.password)throw Error("invalid_url");
 location.assign(url.href);return true;
}
if(button){
 const note=$("stripe-note"),agree=$("stripe-agree"),terms=$("stripe-terms"),support=$("purchase-support");
 let enabled=false,busy=false,supportEnabled=false;
 const edition=()=>document.querySelector('input[name="edition"]:checked')?.value;
 function render(){
  button.disabled=!enabled||busy||(support.checked&&!supportEnabled)||!agree.checked||!valid(edition());
  if(support.checked&&!supportEnabled)note.textContent=t("追加サポートは販売準備中です。選択を外してください。","Extended support is not yet available. Deselect it to continue.");
  else if(!busy)note.textContent=enabled?t("税・割引適用後の最終金額はStripeで確認してください。","Check the final amount including taxes and discounts on Stripe."):t("Stripe決済は準備中です。","Stripe checkout is not yet available.");
 }
 support.addEventListener("change",render);agree.addEventListener("change",render);
 document.querySelectorAll('input[name="edition"]').forEach(el=>el.addEventListener("change",render));
 button.addEventListener("click",async()=>{
  const e=edition(),s=support.checked;if(busy||!enabled||!agree.checked||(support.checked&&!supportEnabled)||!valid(e))return;
  busy=true;render();let leaving=false;
  try{
   let token=localStorage.getItem(key(e,s));if(!token){token=crypto.randomUUID();localStorage.setItem(key(e,s),token);}
   const data=await request("/api/create-checkout-session",{token,edition:e,support:s});
   if(navigate(data,e,s)){leaving=true;return;}
   location.assign("stripe-result/#"+e+(s?"-support":""));leaving=true;
  }catch{note.textContent=t("決済を開始できません。同じ注文で再試行してください。","Could not start checkout. Retry the same order.");}
  finally{if(!leaving){busy=false;button.disabled=!enabled||(support.checked&&!supportEnabled)||!agree.checked||!valid(edition());}}
 });
 async function configure(){
  if(!api){render();return;}
  try{const c=await request("/config"),u=new URL(c.stripeTermsUrl);if(c.stripeEnabled===true&&u.origin===location.origin&&u.protocol==="https:"){terms.href=u.href;terms.hidden=false;enabled=true;supportEnabled=c.stripeSupportEnabled===true;agree.disabled=false;}}catch{}
  busy=false;render();
 }
 window.addEventListener("pageshow",e=>{if(e.persisted){enabled=false;configure();}});configure();
}
if(result){
 const title=$("stripe-result-title"),detail=$("stripe-result-detail"),refresh=$("stripe-result-refresh"),resume=$("stripe-result-resume"),newOrder=$("stripe-result-new"),back=$("stripe-result-back");
 const fragment=location.hash.slice(1),support=fragment.endsWith("-support"),edition=support?fragment.slice(0,-8):fragment;
 // The redirect query is not proof of payment. Never authorize by session_id in the URL.
 try{history.replaceState(history.state,"",location.pathname+location.hash);}catch{}
 let token,busy=false,latest=null;
 try{if(valid(edition))token=localStorage.getItem(key(edition,support));}catch{}
 if(valid(edition)){back.href="../?edition="+edition+(support?"&support=1":"");$("stripe-result-product").textContent=names[edition]+(support?" + 5年サポート":"");}
 function show(ja,en,a,b){title.textContent=t(ja,en);detail.textContent=t(a,b);}
 async function check(){
  if(!api||!token||busy)return;
  busy=true;refresh.disabled=true;resume.hidden=true;newOrder.hidden=true;
  try{
   const data=await request("/api/stripe-status",{token});
   if(data.edition!==edition||!!data.support!==support)throw Error("invalid_edition");latest=data;
   const verified=data.verified_state;
   if(verified==="refunded")show("全額返金済み","Refunded","Stripeから取得した返金記録を確認しました。","Verified refund recorded.");
   else if(verified==="partially_refunded")show("一部返金済み","Partially refunded","返金額：¥"+Number(data.amount_refunded).toLocaleString(),"Refund recorded: JPY "+Number(data.amount_refunded).toLocaleString());
   else if(verified==="refund_pending")show("返金処理中","Refund pending","返金はまだ確定していません。","Refund is not confirmed yet.");
   else if(verified==="paid"&&data.status==="complete"&&data.payment_status==="paid")show("支払い確認済み","Payment verified","決済額：¥"+Number(data.amount_total).toLocaleString()+"。ライセンス発行は別途確認が必要です。","Verified total: JPY "+Number(data.amount_total).toLocaleString()+". License issuance is not yet connected.");
   else if(verified==="free"&&data.status==="complete"&&data.payment_status==="no_payment_required")show("注文確認済み（支払い不要）","Order verified (no payment required)","ライセンス発行は別途確認が必要です。","License issuance is not yet connected.");
   else if(verified==="failed"&&data.payment_status==="unpaid")show("決済失敗","Payment failed","販売者にお問い合わせください。","Contact the seller.");
   else if(data.status==="complete")show("決済確認中","Verifying payment","Stripe通知と注文記録の照合完了をお待ちください。再購入しないでください。","Awaiting reconciliation. Do not purchase again.");
   else if(data.status==="expired"){show("決済期限切れ","Checkout expired","この決済は再開できません。","This checkout cannot be resumed.");newOrder.hidden=false;}
   else if(data.status==="open"){show("決済未完了","Checkout incomplete","同じ決済を再開できます。","You can resume the same checkout.");resume.hidden=false;}
   else show("注文確認中","Order not confirmed","購入ページから同じ注文で再試行してください。","Retry the same order from the purchase page.");
  }catch{show("決済状況を確認できません","Unable to verify payment","支払い済みの場合は再購入せず、販売者へお問い合わせください。","If you already paid, do not buy again; contact the seller.");}
  finally{busy=false;refresh.disabled=false;}
 }
 refresh.addEventListener("click",check);
 resume.addEventListener("click",()=>{if(!busy&&latest?.status==="open"){try{navigate(latest,edition,support);}catch{check();}}});
 newOrder.addEventListener("click",()=>{if(latest?.status!=="expired"||busy)return;try{if(localStorage.getItem(key(edition,support))===token)localStorage.removeItem(key(edition,support));location.assign(back.href);}catch{}});
 if(api&&token){refresh.disabled=false;check();}else show("注文照会情報がありません","Order lookup unavailable","決済を開始したブラウザで確認してください。","Use the browser where you started checkout.");
}
})();
