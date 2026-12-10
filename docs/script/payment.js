(() => {
  "use strict";
  const $=id=>document.getElementById(id);
  const btn=$("purchase-pay"),msg=$("purchase-pay-status"),result=$("payment-result");
  if(!btn&&!result)return;
  const en=()=>document.documentElement.lang.toLowerCase().startsWith("en");
  const t=(ja,english)=>en()?english:ja;
  const currentKey="altos-payment-current-v1";
  const slot=(edition,support)=>"altos-payment-order-v1:"+edition+":"+Number(support);
  let api;
  try{const u=new URL(window.ALTOS_PAYMENT_API);if(u.protocol==="https:"&&!u.username&&!u.password&&u.pathname==="/"&&!u.search&&!u.hash)api=u.origin;}catch{}
  function note(ja,english){if(msg)msg.textContent=t(ja,english);}
  async function request(path,body){
    const res=await fetch(api+path,{method:body?"POST":"GET",headers:body?{"Content-Type":"application/json"}:{},body:body?JSON.stringify(body):undefined,cache:"no-store",credentials:"omit",referrerPolicy:"no-referrer",signal:AbortSignal.timeout(18000)});
    const data=await res.json();
    if(!res.ok)throw new Error(data.error||"request_failed");
    return data;
  }
  if(btn){
    const statusLink=$("purchase-status-link");
    function restoreLink(){try{statusLink.hidden=!sessionStorage.getItem(currentKey);}catch{}}
    restoreLink();
    if(!api)return;
    let ready=false,busy=false;
    async function configure(){
      btn.disabled=true;
      try{const config=await request("/config");ready=config.enabled===true&&config.mode==="test";btn.disabled=!ready||busy;if(ready){btn.textContent=t("テスト決済へ進む","Continue to test checkout");note("テスト専用です。実際の請求・商品提供はありません。","Test mode only. No real charge or product delivery.");}}
      catch{note("決済サービスに接続できません。","Payment service unavailable.");}
    }
    btn.addEventListener("click",async()=>{
      if(!ready||busy)return;
      busy=true;btn.disabled=true;let navigating=false;
      try{
        const edition=document.querySelector('input[name="edition"]:checked')?.value;
        const support=$("purchase-support").checked;
        if(!["standard","pro","screator"].includes(edition))throw new Error("invalid_selection");
        const key=slot(edition,support);
        let order=sessionStorage.getItem(key);
        if(!order){order=crypto.randomUUID();sessionStorage.setItem(key,order);}
        sessionStorage.setItem(currentKey,order);restoreLink();
        note("Stripeのテスト決済画面を準備しています。","Preparing Stripe test checkout.");
        const data=await request("/checkout",{edition,support,order});
        const url=new URL(data.url);
        if(data.order!==order||url.origin!=="https://checkout.stripe.com"||url.username||url.password)throw new Error("invalid_checkout");
        location.assign(url.href);navigating=true;
      }catch(e){
        if(["order_closed","order_expired"].includes(e.message))note("注文の状態を確認してください。下の注文確認リンクから確認できます。","Check your order using the status link below.");
        else note("決済を開始できませんでした。同じ選択で再試行してください。","Could not start checkout. Retry with the same selection.");
      }finally{if(!navigating){busy=false;btn.disabled=!ready;}}
    });
    window.addEventListener("pageshow",()=>{busy=false;restoreLink();configure();});
    configure();
  }
  if(result){
    const title=$("payment-result-title"),details=$("payment-details"),refresh=$("payment-refresh");
    const show=(ja,english,detailJa="",detailEn="")=>{title.textContent=t(ja,english);details.textContent=t(detailJa,detailEn);};
    let order;try{const returned=location.hash.slice(1);order=returned||sessionStorage.getItem(currentKey);if(returned&&!Array.from({length:sessionStorage.length},(_,i)=>sessionStorage.key(i)).some(k=>k&&(k===currentKey||k.startsWith("altos-payment-order-v1:"))&&sessionStorage.getItem(k)===returned))order=null;}catch{}
    if(!api||!order){show("注文情報を確認できません","Order information unavailable","決済を開始したブラウザのタブで確認してください。","Use the original checkout tab.");return;}
    try{sessionStorage.setItem(currentKey,order);}catch{}
    let running=false,attempts=0;
    async function check(){
      if(running)return;running=true;refresh.disabled=true;
      try{
        const data=await request("/status",{order});
        if(data.mode!=="test"||data.currency!=="JPY"||!["standard","pro","screator"].includes(data.edition)||!Number.isInteger(data.amount))throw new Error("invalid_response");
        const product={standard:"ALTOS Standard",pro:"ALTOS Pro",screator:"ALTOS SCreator"}[data.edition];
        $("payment-summary").textContent=product+" / ¥"+data.amount.toLocaleString("en-US")+" JPY / "+(data.support?30:25)+t("年"," years");
        $("payment-order").textContent=order;
        const back=new URL("../",location.href);back.searchParams.set("edition",data.edition);if(data.support)back.searchParams.set("support","1");$("payment-back").href=back.href;
        if(data.status==="paid"||data.status==="expired"){
          const key=slot(data.edition,data.support);
          if(sessionStorage.getItem(key)===order)sessionStorage.removeItem(key);
          if(data.status==="paid")show("テスト決済を確認しました","Test payment confirmed","実際の請求・ライセンス発行はありません。","No real charge or license issued.");
          else show("決済期限が切れました","Checkout expired","購入ページから新しい注文を作成できます。","Return to the purchase page to create a new order.");
        }else if(data.status==="pending"){
          const cancel=new URL(location.href).searchParams.get("return")==="cancel";
          show(cancel?"決済画面から戻りました":"決済確認中",cancel?"Returned from checkout":"Verifying payment","まだ支払いは確認されていません。同じ注文を再開するには購入ページに戻ってください。","Payment is not confirmed. Return to the purchase page to resume the same order.");
          if(!cancel&&++attempts<15)setTimeout(check,3000);
        }else throw new Error("invalid_response");
      }catch{show("注文状態を確認できません","Unable to verify order","再確認してください。決済が成功したとは限りません。","Try again. Payment has not been confirmed.");}
      finally{running=false;refresh.disabled=false;}
    }
    refresh.disabled=false;refresh.addEventListener("click",()=>{attempts=0;check();});check();
  }
})();
