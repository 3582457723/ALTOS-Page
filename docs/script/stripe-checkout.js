(() => {
"use strict";
const $=id=>document.getElementById(id),button=$("stripe-pay"),result=$("stripe-result");
if(!button&&!result)return;
let api;try{const u=new URL(window.ALTOS_PAYMENT_API);if(u.protocol==="https:"&&!u.username&&!u.password&&u.pathname==="/"&&!u.search&&!u.hash)api=u.origin;}catch{}
const t=(ja,en)=>document.documentElement.lang.toLowerCase().startsWith("en")?en:ja;
const names={standard:"ALTOS Standard",pro:"ALTOS Pro",screator:"ALTOS SCreator"};
const valid=e=>Object.hasOwn(names,e);
const key=e=>"altos-stripe-live-v1:"+e;
async function request(path,data){
 const res=await fetch(api+path,{method:data?"POST":"GET",headers:data?{"Content-Type":"application/json"}:{},body:data?JSON.stringify(data):undefined,credentials:"omit",cache:"no-store",referrerPolicy:"no-referrer",signal:AbortSignal.timeout(20000)});
 const value=await res.json();if(!res.ok)throw Error(value.error||"request_failed");return value;
}
function navigate(data,edition){
 if(data.edition!==edition||typeof data.session_id!=="string"||!data.session_id.startsWith("cs_live_"))throw Error("invalid_session");
 if(data.status!=="open")return false;
 const url=new URL(data.url);if(url.origin!=="https://checkout.stripe.com"||url.username||url.password)throw Error("invalid_url");
 location.assign(url.href);return true;
}
if(button){
 const note=$("stripe-note"),agree=$("stripe-agree"),terms=$("stripe-terms"),support=$("purchase-support");
 let enabled=false,busy=false;
 const edition=()=>document.querySelector('input[name="edition"]:checked')?.value;
 function render(){
  button.disabled=!enabled||busy||support.checked||!agree.checked||!valid(edition());
  if(support.checked)note.textContent=t("追加サポートは販売準備中です。選択を外してください。","Extended support is not yet available. Deselect it to continue.");
  else if(!busy)note.textContent=enabled?t("税・割引適用後の最終金額はStripeで確認してください。","Check the final amount including taxes and discounts on Stripe."):t("カード決済は準備中です。","Card checkout is not yet available.");
 }
 support.addEventListener("change",render);agree.addEventListener("change",render);
 document.querySelectorAll('input[name="edition"]').forEach(el=>el.addEventListener("change",render));
 button.addEventListener("click",async()=>{
  const e=edition();if(busy||!enabled||!agree.checked||support.checked||!valid(e))return;
  busy=true;render();let leaving=false;
  try{
   let token=localStorage.getItem(key(e));if(!token){token=crypto.randomUUID();localStorage.setItem(key(e),token);}
   const data=await request("/api/create-checkout-session",{token,edition:e,support:false});
   if(navigate(data,e)){leaving=true;return;}
   location.assign("stripe-result/#"+e);leaving=true;
  }catch{note.textContent=t("決済を開始できません。同じ注文で再試行してください。","Could not start checkout. Retry the same order.");}
  finally{if(!leaving){busy=false;button.disabled=!enabled||support.checked||!agree.checked||!valid(edition());}}
 });
 async function configure(){
  if(!api){render();return;}
  try{const c=await request("/config"),u=new URL(c.stripeTermsUrl);if(c.stripeEnabled===true&&u.origin===location.origin&&u.protocol==="https:"){terms.href=u.href;terms.hidden=false;enabled=true;agree.disabled=false;}}catch{}
  busy=false;render();
 }
 window.addEventListener("pageshow",e=>{if(e.persisted){enabled=false;configure();}});configure();
}
if(result){
 const title=$("stripe-result-title"),detail=$("stripe-result-detail"),refresh=$("stripe-result-refresh"),resume=$("stripe-result-resume"),newOrder=$("stripe-result-new"),back=$("stripe-result-back");
 const edition=location.hash.slice(1),claim=$("stripe-license-claim"),credentials=$("stripe-license-credentials"),claimNote=$("stripe-license-note");
 // The redirect query is not proof of payment. Never authorize by session_id in the URL.
 try{history.replaceState(history.state,"",location.pathname+location.hash);}catch{}
 let token,busy=false,latest=null;
 try{if(valid(edition))token=localStorage.getItem(key(edition));}catch{}
 if(valid(edition)){back.href="../?edition="+edition;$("stripe-result-product").textContent=names[edition];}
 function show(ja,en,a,b){title.textContent=t(ja,en);detail.textContent=t(a,b);}
 async function check(){
  if(!api||!token||busy)return;
  busy=true;refresh.disabled=true;resume.hidden=true;newOrder.hidden=true;claim.hidden=true;credentials.hidden=true;credentials.textContent="";claimNote.textContent="";
  try{
   const data=await request("/api/stripe-status",{token});
   if(data.edition!==edition)throw Error("invalid_edition");latest=data;
   if(data.verified_state==="refunded")show("全額返金済み","Refunded","返金記録を確認しました。","Verified refund recorded.");
   else if(data.verified_state==="partially_refunded"||data.verified_state==="refund_pending")show("返金・確認中","Refund review","販売者にお問い合わせください。","Contact the seller.");
   else if(data.verified_state==="free")show("0円注文確認済み","Zero-total order verified","ライセンス発行は手動確認が必要です。","Manual license review required.");
   else if(data.verified_state==="paid"&&data.status==="complete"&&data.payment_status==="paid"){show("Stripeで支払いを確認","Stripe reports payment received","ライセンスを受け取るボタンから発行状況を確認できます。","Use the claim button to retrieve your license.");claim.hidden=false;}
   else if(data.status==="complete")show("決済処理中","Payment processing","支払いはまだ確定していません。","Payment is not confirmed yet.");
   else if(data.status==="expired"){show("決済期限切れ","Checkout expired","この決済は再開できません。","This checkout cannot be resumed.");newOrder.hidden=false;}
   else if(data.status==="open"){show("決済未完了","Checkout incomplete","同じ決済を再開できます。","You can resume the same checkout.");resume.hidden=false;}
   else show("注文確認中","Order not confirmed","購入ページから同じ注文で再試行してください。","Retry the same order from the purchase page.");
  }catch{show("決済状況を確認できません","Unable to verify payment","支払い済みの場合は再購入せず、販売者へお問い合わせください。","If you already paid, do not buy again; contact the seller.");}
  finally{busy=false;refresh.disabled=false;}
 }
 claim.addEventListener("click",async()=>{
  if(busy||!token||latest?.verified_state!=="paid"||latest?.payment_status!=="paid"||latest?.status!=="complete")return;
  busy=true;claim.disabled=true;refresh.disabled=true;credentials.hidden=true;credentials.textContent="";claimNote.textContent="";
  try{
   const data=await request("/api/stripe-license",{token});
   if(data.issued!==true||data.edition.toLowerCase()!==edition||typeof data.license_key!=="string"||typeof data.activation_secret!=="string")throw Error("invalid_license");
   credentials.textContent="License key: "+data.license_key+"\nActivation secret: "+data.activation_secret;
   credentials.hidden=false;claimNote.textContent=t("2つの情報を安全に保存してください。第三者へ共有しないでください。","Keep both credentials securely. Do not share them.");
  }catch{claimNote.textContent=t("ライセンスを受け取れません。再購入せず、再確認するか販売者にお問い合わせください。","License unavailable. Retry or contact the seller; do not purchase again.");}
  finally{busy=false;claim.disabled=false;refresh.disabled=false;}
 });
 window.addEventListener("pagehide",()=>{credentials.textContent="";credentials.hidden=true;});
 refresh.addEventListener("click",check);
 resume.addEventListener("click",()=>{if(!busy&&latest?.status==="open"){try{navigate(latest,edition);}catch{check();}}});
 newOrder.addEventListener("click",()=>{if(latest?.status!=="expired"||busy)return;try{if(localStorage.getItem(key(edition))===token)localStorage.removeItem(key(edition));location.assign(back.href);}catch{}});
 if(api&&token){refresh.disabled=false;check();}else show("注文照会情報がありません","Order lookup unavailable","決済を開始したブラウザで確認してください。","Use the browser where you started checkout.");
}
})();
