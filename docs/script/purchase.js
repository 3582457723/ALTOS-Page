/* Purchase preparation only: no order, payment, or credential collection. */
(() => {
  "use strict";
  const prices=Object.freeze({standard:1000,pro:1500,screator:1650});
  const names=Object.freeze({standard:"ALTOS Standard",pro:"ALTOS Pro",screator:"ALTOS SCreator"});
  const byId=id=>document.getElementById(id);
  const options=Array.from(document.querySelectorAll('input[name="edition"]'));
  const support=byId("purchase-support"),save=byId("purchase-save");
  const product=byId("purchase-product"),base=byId("purchase-base"),extra=byId("purchase-extra"),years=byId("purchase-years"),total=byId("purchase-total");
  if(options.length!==3||![support,save,product,base,extra,years,total].every(Boolean))return;
  const valid=id=>Object.prototype.hasOwnProperty.call(prices,id);
  const query=new URL(location.href).searchParams;
  const initial=valid(query.get("edition"))?query.get("edition"):"standard";
  options.forEach(r=>{r.checked=r.value===initial;});
  support.checked=query.get("support")==="1";
  const money=n=>"¥"+n.toLocaleString("en-US");
  function state(){
    const id=options.find(r=>r.checked&&valid(r.value))?.value||"standard";
    const extended=support.checked,additional=extended?500:0;
    return {id,name:names[id],base:prices[id],additional,total:prices[id]+additional,years:extended?30:25};
  }
  function render(){
    const s=state();
    product.textContent=s.name;base.textContent=money(s.base);extra.textContent=money(s.additional);
    years.textContent=String(s.years);total.textContent=money(s.total);
    try{
      const url=new URL(location.href);
      url.searchParams.set("edition",s.id);
      if(s.additional)url.searchParams.set("support","1");else url.searchParams.delete("support");
      history.replaceState(history.state,"",url.href);
    }catch{}
  }
  options.forEach(r=>r.addEventListener("change",render));
  support.addEventListener("change",render);
  save.addEventListener("click",()=>{
    const s=state(),tr=t=>window.ALTOS_TRANSLATE?.(t)||t;
    const content=["ALTOS — "+tr("購入予定メモ"),s.name,tr("予定価格")+": "+money(s.base)+" JPY",tr("追加購入サポート")+": "+money(s.additional)+" JPY",tr("サポート期間（年）")+": "+s.years,tr("予定合計金額")+": "+money(s.total)+" JPY","",tr("税の取扱いは未確定です。表示価格は予定価格であり、請求額ではありません。"),tr("メモは端末に保存されます。注文は送信されず、料金も発生しません。")].join("\r\n");
    const url=URL.createObjectURL(new Blob(["\uFEFF",content],{type:"text/plain;charset=utf-8"}));
    const a=document.createElement("a");a.href=url;a.download="ALTOS-purchase-"+s.id+".txt";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  });
  render();save.disabled=false;
})();
