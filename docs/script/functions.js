(() => {
"use strict";
const tabs=Array.from(document.querySelectorAll(".functions-tab"));
const panels=tabs.map(t=>document.getElementById(t.hash.slice(1)));
const bar=document.querySelector(".functions-tablist");
if(!bar||panels.some(p=>!p))return;
bar.setAttribute("role","tablist");
tabs.forEach((t,i)=>{t.setAttribute("role","tab");t.setAttribute("aria-controls",panels[i].id);panels[i].setAttribute("role","tabpanel");panels[i].tabIndex=0;});
function activate(i,focus=false,update=false){
tabs.forEach((t,n)=>{t.setAttribute("aria-selected",String(n===i));t.tabIndex=n===i?0:-1;panels[n].hidden=n!==i;});
if(focus)tabs[i].focus();
if(update)history.replaceState(null,"",tabs[i].hash);
}
function fromHash(){
const i=tabs.findIndex(t=>t.hash===location.hash);
if(i>=0){activate(i);return;}
let id;try{id=decodeURIComponent(location.hash.slice(1));}catch{activate(0);return;}
const target=document.getElementById(id);
const owner=target?panels.findIndex(p=>p.contains(target)):-1;
activate(owner<0?0:owner);
if(owner>=0)requestAnimationFrame(()=>target.scrollIntoView({block:"start"}));
}
tabs.forEach((t,i)=>{t.addEventListener("click",e=>{e.preventDefault();activate(i,true,true);});t.addEventListener("keydown",e=>{let n;if(e.key==="ArrowRight")n=(i+1)%tabs.length;else if(e.key==="ArrowLeft")n=(i+tabs.length-1)%tabs.length;else if(e.key==="Home")n=0;else if(e.key==="End")n=tabs.length-1;else return;e.preventDefault();activate(n,true,true);});});
window.addEventListener("hashchange",fromHash);fromHash();
const editions=[["Standard","一般向け","買い切り","1,000円"],["Pro","仕事・高度な利用","買い切り","1,500円"],["SCreator","制作・創作","買い切り","1,650円"],["Education","学習環境","買い切り","要相談"],["Pro Education","教育・研究","買い切り","要相談"],["Workspace","業務用PC","買い切り","要相談"],["Pro Workspace","高度な業務環境","買い切り","要相談"],["IoT","組み込み・IoT機器","買い切り","要相談"],["Smart","スマート機器","買い切り","要相談"],["Server","サーバー運用","月払いのみ","要相談"],["Pro Server","高度なサーバー運用","月払いのみ","要相談"],["SCreator Server","制作関連サーバー","月払いのみ","要相談"]];
const specs=[["CPU","1 GHz・1コア","1 GHz・2コア（対応64bit CPU）","対応Macによる","2 GHz・2コア"],["RAM","2 GB","4 GB","対応Macによる","6 GB"],["ストレージ","8 GB","64 GB","機種・構成による","25 GB"],["GPU","専用GPU不要","DirectX 12・WDDM 2.0","対応Macによる","詳細要件参照"],["画面","1280×720","720p・9インチ以上","対応Macによる","詳細要件参照"],["ファームウェア","BIOS・UEFI","UEFI","対応Macによる","機器による"],["TPM","不要","2.0","PC向けTPM要件ではない","構成による"],["Secure Boot","不要","対応必須","Macの起動セキュリティ","構成による"]];
const select=document.getElementById("compare-edition"),result=document.getElementById("edition-os-result");
function render(){
const i=editions.findIndex(e=>e[0]===select.value);if(i<0)return;
const [name,use,pay,price]=editions[i];
const rows=[["予定価格・契約",price,"購入形態による","対応Mac向け","無料配布"],["支払い",pay,"ライセンスによる","Mac向け提供","任意の有償サポート"],["想定用途",use,"デスクトップ","対応Mac","デスクトップ"],...specs.map(([label,alt,...others])=>[label,i<3?alt:"未確定",...others])];
const wrap=document.createElement("div");wrap.className="edition-table-wrap comparison-scroll";wrap.tabIndex=0;wrap.setAttribute("role","region");wrap.setAttribute("aria-label",name+"と他OSの比較");
const table=document.createElement("table");table.className="edition-table comparison-table";const caption=table.createCaption();caption.textContent=name+"と他OSの比較";
const head=table.createTHead().insertRow();["項目","ALTOS "+name+"（目標）","Windows 11","macOS Tahoe 26","Ubuntu Desktop 26.04 LTS"].forEach(v=>{const th=document.createElement("th");th.scope="col";th.textContent=v;head.append(th);});
const body=table.createTBody();rows.forEach(([label,...values])=>{const tr=body.insertRow(),th=document.createElement("th");th.scope="row";th.textContent=label;tr.append(th);values.forEach(v=>tr.insertCell().textContent=v);});
wrap.append(table);result.replaceChildren(wrap);
const original=document.getElementById("os-feature-matrix");
const featureResult=document.getElementById("edition-feature-result");
const clone=original.parentElement.cloneNode(true);
const featureTable=clone.querySelector("table");featureTable.id="selected-edition-feature-matrix";
const title=name+"と他OSの機能比較";clone.setAttribute("aria-label",title);featureTable.caption.textContent=title;
featureTable.tHead.rows[0].cells[1].textContent="ALTOS（全体判定）";
// Do not infer edition-specific availability from the product-level status.
featureResult.replaceChildren(clone);
}
select.addEventListener("change",render);render();
})();