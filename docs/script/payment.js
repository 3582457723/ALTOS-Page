(() => {
"use strict";
const $=id=>document.getElementById(id),button=$("purchase-pay"),panel=$("altos-payment-panel");
if(!button||!panel)return;
const notice=$("payment-notice"),create=$("payment-create"),refresh=$("payment-refresh"),close=$("payment-close"),terms=$("payment-agree");
const reference=$("payment-reference"),amount=$("payment-amount"),status=$("payment-state"),bank=$("payment-bank"),deadline=$("payment-deadline");
const lang=()=>document.documentElement.lang.toLowerCase().startsWith("en");
const t=(ja,en)=>lang()?en:ja;
const set=(el,value)=>{el.textContent=value;};
let api,mode,selected,token,busy=false,active=false;
const newOrder=$("payment-new");let terminal=false;
try{const u=new URL(window.ALTOS_PAYMENT_API);if(u.protocol==="https:"&&!u.username&&!u.password&&u.pathname==="/"&&!u.search&&!u.hash)api=u.origin;}catch{}
if(!api)return;
async function request(path,data){
 const response=await fetch(api+path,{method:data?"POST":"GET",headers:data?{"Content-Type":"application/json"}:{},body:data?JSON.stringify(data):undefined,cache:"no-store",credentials:"omit",referrerPolicy:"no-referrer",signal:AbortSignal.timeout(15000)});
 const result=await response.json();if(!response.ok)throw Error(result.error||"request_failed");return result;
}
function choice(){
 const edition=document.querySelector('input[name="edition"]:checked')?.value,support=$("purchase-support").checked;
 if(!["standard","pro","screator"].includes(edition))throw Error("invalid_selection");
 return {edition,support};
}
const slot=s=>"altos-pay-v1:"+mode+":"+s.edition+":"+Number(s.support);
const prices={standard:1000,pro:1500,screator:1650};
const names={standard:"ALTOS Standard",pro:"ALTOS Pro",screator:"ALTOS SCreator"};
function render(data){
 if(data.mode!==mode||data.currency!=="JPY"||data.edition!==selected.edition||data.support!==selected.support||data.amount!==prices[selected.edition]+(selected.support?500:0)||!/^ALT[A-F0-9]{12}$/.test(data.reference))throw Error("invalid_response");
 set(reference,data.reference);set(amount,"¥"+data.amount.toLocaleString("en-US")+" JPY");
 set(deadline,new Date(data.expiresAt).toLocaleString(lang()?"en-US":"ja-JP",{timeZone:"Asia/Tokyo"})+" JST");
 bank.replaceChildren();
 const labels={pending:t("入金待ち","Awaiting payment"),paid:t("入金確認済み","Payment confirmed"),expired:t("振込期限切れ","Expired"),cancelled:t("取消済み","Cancelled")};
 if(!Object.hasOwn(labels,data.status))throw Error("invalid_status");
 set(status,labels[data.status]+(mode==="test"?" / TEST":""));
 if(data.status==="pending"&&mode==="bank"){
  if(!data.bank||!["bank","branch","type","number","holder"].every(k=>typeof data.bank[k]==="string"))throw Error("invalid_bank");
  for(const [key,label] of Object.entries({bank:"銀行",branch:"支店",type:"口座種別",number:"口座番号",holder:"口座名義"})){
   const line=document.createElement("p");line.textContent=label+" / "+key+": "+data.bank[key];bank.append(line);
  }
  const line=document.createElement("p");line.textContent=t("表示金額を振り込み、振込依頼人名に注文番号を付けてください。振込手数料は別途銀行にご確認ください。","Transfer the displayed amount; include the order reference in the payer name. Check bank transfer fees separately.");bank.append(line);
 }else if(mode==="test"){const line=document.createElement("p");line.textContent=t("テスト注文です。実際の振込は禁止です。管理者のテスト入金確認をお待ちください。","Test order. Do not transfer money. An operator must confirm the simulated receipt.");bank.append(line);}
 if(data.status==="paid"&&mode==="bank")set(notice,t("入金を確認しました。ライセンス発行は別途対応です。","Payment confirmed. License issuance is separate."));
 else if(data.status==="expired"&&mode==="bank")set(notice,t("この注文には振り込まないでください。既に振込済みなら販売者へお問い合わせください。","Do not transfer to this expired order. Contact the seller if already transferred."));
 else set(notice,"");
 terminal=["paid","expired","cancelled"].includes(data.status);newOrder.hidden=!terminal;
 create.disabled=true;refresh.disabled=false;
}
async function open(){
 if(active||busy)return;active=true;panel.hidden=false;panel.scrollIntoView({block:"nearest"});
 selected=choice();token=null;terminal=false;newOrder.hidden=true;terms.checked=false;bank.replaceChildren();
 set(reference,"—");set(deadline,"—");set(status,t("注文未作成","Not yet created"));
 set(amount,names[selected.edition]+" / ¥"+(prices[selected.edition]+(selected.support?500:0)).toLocaleString());
 set($("payment-mode"),mode==="test"?"TEST MODE / 振込禁止":"BANK TRANSFER / 銀行振込");
 set($("payment-agreement"),mode==="test"?t("テスト注文であり、実際には振り込まないことを確認しました。","I understand this is a test and will not transfer funds."):t("購入内容・金額・銀行振込による支払いを確認しました。","I confirm the order, amount and bank transfer method."));
 set(notice,"");create.disabled=true;refresh.disabled=true;
 try{token=localStorage.getItem(slot(selected));if(token){busy=true;render(await request("/status",{token}));}}
 catch(e){if(e.message==="order_not_found"){try{localStorage.removeItem(slot(selected));}catch{}token=null;}else set(notice,t("注文を確認できません。再確認してください。","Unable to check order. Retry."));refresh.disabled=!token;}
 finally{busy=false;create.disabled=!!token||!terms.checked;}
}
terms.addEventListener("change",()=>{create.disabled=busy||!!token||!terms.checked;});
create.addEventListener("click",async()=>{
 if(busy||token||!terms.checked)return;busy=true;create.disabled=true;
 try{token=crypto.randomUUID();localStorage.setItem(slot(selected),token);render(await request("/orders",{...selected,token}));}
 catch{set(notice,t("注文作成を確認できません。同じ注文番号で再試行してください。","Order creation could not be verified. Retry using the same order."));refresh.disabled=!token;}
 finally{busy=false;if(!token)create.disabled=!terms.checked;}
});
refresh.addEventListener("click",async()=>{
 if(busy||!token)return;busy=true;refresh.disabled=true;
 try{let data;try{data=await request("/status",{token});}catch(e){if(e.message!=="order_not_found"||!terms.checked)throw e;data=await request("/orders",{...selected,token});}render(data);}
 catch(e){if(e.message==="order_not_found"){try{localStorage.removeItem(slot(selected));}catch{}token=null;create.disabled=!terms.checked;}set(notice,t("注文を確認できません。もう一度お試しください。","Unable to check order. Please retry."));}
 finally{busy=false;refresh.disabled=!token;}
});
newOrder.addEventListener("click",()=>{if(busy||!terminal)return;if(!window.confirm(t("以前の注文のブラウザ照会情報を置き換えます。注文番号を控えてください。","This replaces the previous order lookup in this browser. Save its reference first.")))return;try{localStorage.removeItem(slot(selected));}catch{return;}active=false;open();});
close.addEventListener("click",()=>{if(busy)return;active=false;panel.hidden=true;});
button.addEventListener("click",open);
(async()=>{try{const c=await request("/config");if(c.enabled&&["test","bank"].includes(c.mode)){mode=c.mode;if(mode==="bank"){const u=new URL(c.termsUrl);if(u.origin!==location.origin||u.protocol!=="https:")return;const link=$("payment-terms");link.href=u.href;link.hidden=false;set($("purchase-price-note"),t("表示金額は商品代金です。銀行の振込手数料は別途ご確認ください。","Displayed amount is the product price; check bank transfer fees separately."));set($("purchase-total-label"),t("注文合計金額","Order total"));set($("purchase-availability-title"),t("銀行振込対応","Bank transfer available"));}button.disabled=false;set(button,mode==="test"?t("ALTOS Pay テスト注文","ALTOS Pay test order"):t("ALTOS Pay 銀行振込","ALTOS Pay bank transfer"));}}catch{set(button,t("決済サービスに接続できません","Payment service unavailable"));}})();
})();
