(() => {
"use strict";
const box=document.getElementById("legacy-orders"),refresh=document.getElementById("legacy-refresh");
if(!box||!refresh)return;
async function load(){
 refresh.disabled=true;box.replaceChildren();
 const line=x=>{const p=document.createElement("p");p.textContent=x;box.append(p);};
 try{
  const api=new URL(window.ALTOS_PAYMENT_API);
  if(api.protocol!=="https:"||api.username||api.password||api.pathname!=="/"||api.search||api.hash)throw Error();
  const tokens=new Set();
  for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);if(k?.startsWith("altos-pay-v1:")){const v=localStorage.getItem(k);if(v)tokens.add(v);}}
  if(!tokens.size)line("このブラウザに旧注文の照会情報はありません。");
  for(const token of tokens){
   try{const res=await fetch(api.origin+"/status",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({token}),credentials:"omit",cache:"no-store",referrerPolicy:"no-referrer",signal:AbortSignal.timeout(10000)});if(!res.ok)throw Error();const d=await res.json();const labels={pending:"未確認（新規振込停止）",paid:"入金確認済み",cancelled:"取消済み",expired:"期限切れ"};line(d.reference+" / "+d.edition+" / ¥"+d.amount+" / "+(labels[d.status]||"不明"));}catch{line("一部の注文を照会できません。販売者にお問い合わせください。");}
  }
 }catch{line("決済APIに接続できません。");}finally{refresh.disabled=false;}
}
refresh.addEventListener("click",load);load();
})();
