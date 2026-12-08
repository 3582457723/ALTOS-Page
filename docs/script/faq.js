(() => {
"use strict";
const tools=document.getElementById("faq-search-tools"),input=document.getElementById("faq-search"),clear=document.getElementById("faq-clear"),count=document.getElementById("faq-result-count"),empty=document.getElementById("faq-empty");
const groups=Array.from(document.querySelectorAll(".faq-category"));
if(!tools||!input||!clear||!count||!empty)return;
const normalize=s=>s.normalize("NFKC").toLocaleLowerCase("ja").trim();
const entries=groups.map(group=>({group,items:Array.from(group.querySelectorAll(".altos-faq-item")).map(el=>({el,text:normalize(el.textContent)}))}));
function filter(){
 const terms=normalize(input.value).split(/\s+/).filter(Boolean);let n=0;
 entries.forEach(({group,items})=>{let visible=0;items.forEach(({el,text})=>{const live=normalize(el.textContent);const match=terms.every(term=>text.includes(term)||live.includes(term));el.hidden=!match;if(match){n++;visible++;}});group.hidden=visible===0;});
 const pattern=window.ALTOS_TRANSLATE?.("{n}件の質問")||"{n}件の質問";count.textContent=pattern.replace("{n}",String(n));empty.hidden=n!==0;
}
function revealHash(){let id;try{id=decodeURIComponent(location.hash.slice(1));}catch{return;}const target=document.getElementById(id);if(!target||!target.closest(".faq-category"))return;input.value="";filter();if(target.matches(".altos-faq-item"))target.open=true;requestAnimationFrame(()=>target.scrollIntoView({block:"start"}));}
input.addEventListener("input",filter);clear.addEventListener("click",()=>{input.value="";filter();input.focus();});window.addEventListener("hashchange",revealHash);document.addEventListener("altos:language-ready",filter);tools.hidden=false;filter();revealHash();
})();