/* Shared UI and static full-content locale dictionaries. No remote translation request. */
(() => {
  "use strict";
  const locales=window.ALTOS_LOCALES;
  if(!locales)return;
  const has=code=>Object.prototype.hasOwnProperty.call(locales,code);
  function match(code){
    if(typeof code!=="string")return null;
    const normalized=code.replace(/_/g,"-").toLowerCase();
    const exact=Object.keys(locales).find(k=>k.toLowerCase()===normalized);
    if(exact)return exact;
    if(normalized.startsWith("zh"))return /hant|tw|hk|mo/.test(normalized)?"zh-Hant":"zh-Hans";
    const base=normalized.split("-")[0];
    return has(base)?base:null;
  }
  const url=new URL(location.href);
  let saved=null;
  try{saved=localStorage.getItem("altos.locale");}catch{}
  const locale=match(url.searchParams.get("lang"))||match(saved)||
    (navigator.languages||[navigator.language]).map(match).find(Boolean)||"ja";
  const dict=locales[locale];
  window.ALTOS_ACTIVE_LOCALE=locale;
  try{localStorage.setItem("altos.locale",locale);}catch{}
  const rtl=/^(ar|he|fa|ur)$/.test(locale);
  const picker=document.getElementById("altos-language-picker");
  const bar=document.getElementById("altos-language-bar");
  const label=document.getElementById("altos-language-label");
  const notice=document.getElementById("altos-language-notice");
  if(picker&&bar){
    Object.entries(locales).forEach(([code,entry])=>{
      const opt=document.createElement("option");
      opt.value=code;opt.lang=code;opt.dir="auto";opt.textContent=entry.name;
      picker.append(opt);
    });
    picker.value=locale;
    label.textContent=dict.language;label.lang=locale;label.dir="auto";
    picker.setAttribute("aria-label",dict.language);picker.lang=locale;
    picker.addEventListener("change",()=>{
      if(!has(picker.value))return;
      try{localStorage.setItem("altos.locale",picker.value);}catch{}
      const next=new URL(location.href);next.searchParams.set("lang",picker.value);
      location.assign(next.href);
    });
    bar.hidden=false;
  }
  const scriptBase=document.currentScript?new URL("../",document.currentScript.src):null;
  const page=document.body.dataset.altosPage;
  const headings={download:"download",editions:"editions",enterprise:"enterprise",functions:"features",faq:"faq","whats-new":"news"};
    const words={
      "Home":"home","ホーム":"home","Functions":"features","ALTOS Functions":"features",
      "機能一覧・比較":"features","機能紹介・比較":"features","機能・比較":"features",
      "機能と比較":"features","機能を知る":"features","機能の詳細・比較を見る":"features",
      "What's new":"news","新着情報":"news","お知らせ":"news",
      "FAQ":"faq","よくある質問":"faq",
      "Download":"download","ダウンロード":"download","Download — 配布情報":"download",
      "Downloadページへ":"download","提供情報を見る":"download",
      "Editions":"editions","エディション":"editions","エディションを見る":"editions",
      "Editionsを見る":"editions","エディションと価格":"editions","エディション一覧":"editions",
      "Enterprise":"enterprise","Enterpriseを見る":"enterprise","Enterpriseについて":"enterprise",
      "Enterpriseの詳細":"enterprise","Menu":"menu","独自開発":"original",
      "長期サポート":"support","サポートライフサイクル":"support","サポート制度の詳細":"support",
      "システム要件":"requirements","システム要件を確認":"requirements",
      "読み込み中…":"loading","ようこそ、ALTOSへ":"welcome"
    };

  let translations=Object.create(null);
  const sourceNodes=new WeakMap(),sourceAttributes=new WeakMap();
  const skipped="script,style,svg,noscript,textarea,input,#altos-text,#altos-status,#welcome-box,#altos-language-bar,.altos-footer-copyright,.altos-inertial-cursor";
  const jp=/[\u3040-\u30ff\u3400-\u9fff]/;
  const own=(obj,key)=>Object.prototype.hasOwnProperty.call(obj,key);
  function lookup(raw){
    const key=raw.trim();
    if(own(translations,key)&&typeof translations[key]==="string"&&translations[key])return translations[key];
    if(own(words,key)&&dict[words[key]])return dict[words[key]];
    const count=key.match(/^(\d+)件の質問$/);
    if(count&&own(translations,"{n}件の質問"))return translations["{n}件の質問"].replace("{n}",count[1]);
    const caption=key.match(/^(.*?)(と他OSの機能比較|と他OSの比較)$/);
    if(caption&&own(translations,caption[2]))return caption[1]+translations[caption[2]];
    return null;
  }
  window.ALTOS_TRANSLATE=raw=>locale==="ja"?raw:lookup(String(raw))||raw;
  function translateDocument(){
    if(locale==="ja")return;
    let missing=0;
    const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
    const nodes=[];let node;
    while((node=walker.nextNode())){
      const parent=node.parentElement;
      if(!parent||parent.closest(skipped))continue;
      nodes.push(node);
    }
    for(const node of nodes){
      const parent=node.parentElement;
      if(!parent)continue;
      const old=sourceNodes.get(node);
      const raw=old&&node.nodeValue===old.rendered?old.source:node.nodeValue;
      const trimmed=raw.trim();
      if(!trimmed)continue;
      const result=lookup(raw);
      if(result===null){if(jp.test(trimmed))missing++;continue;}
      if(parent.tagName==="OPTION"&&!parent.hasAttribute("value"))parent.value=parent.textContent;
      const rendered=raw.replace(trimmed,()=>result);
      sourceNodes.set(node,{source:raw,rendered});
      if(node.nodeValue!==rendered)node.nodeValue=rendered;
      // Preserve actual text nodes, element identity, events, SVGs and form values.
      parent.lang=locale;parent.dir="auto";
    }
    const attributes=["aria-label","title","placeholder","alt"];
    for(const el of document.querySelectorAll("[aria-label],[title],[placeholder],[alt],meta[name=description]")){
      if(el.closest("#altos-language-bar,.altos-inertial-cursor,svg"))continue;
      let saved=sourceAttributes.get(el);
      if(!saved){saved={};sourceAttributes.set(el,saved);}
      for(const name of el.matches("meta[name=description]")?["content"]:attributes){
        const current=el.getAttribute(name);
        if(!current)continue;
        const prev=saved[name];
        const raw=prev&&current===prev.rendered?prev.source:current;
        const rendered=lookup(raw);
        if(rendered===null){if(jp.test(raw))missing++;continue;}
        saved[name]={source:raw,rendered};
        if(current!==rendered)el.setAttribute(name,rendered);
      }
    }
    const title=lookup(document.title);
    if(title)document.title=title;
    if(notice){
      notice.hidden=false;notice.lang="en";notice.dir="ltr";
      const message=missing?"Translation in progress · "+missing+" untranslated text/label occurrences remain in Japanese.":"Translated content · Machine-generated translations may need review; Japanese source is authoritative.";
      if(notice.textContent!==message)notice.textContent=message;
    }
    // Japanese is retained as the document default while untranslated fragments remain.
    document.documentElement.lang=missing?"ja":locale;
  }
  if(locale!=="ja"){
    if(headings[page])document.title=dict[headings[page]]+" | ALTOS";
    else if(page==="home")document.title="ALTOS — "+dict.home;
    if(rtl)bar?.setAttribute("dir","rtl");
    // Apply core labels immediately; then load all available translated text from this origin.
    translateDocument();
    let queued=false;
    const observer=new MutationObserver(records=>{
      if(!records.some(r=>{
        const el=r.target.nodeType===1?r.target:r.target.parentElement;
        if(!el||el.closest(skipped))return false;
        if(r.type==="characterData"){
          const known=sourceNodes.get(r.target);
          return !known||known.rendered!==r.target.nodeValue;
        }
        return true;
      })||queued)return;
      queued=true;requestAnimationFrame(()=>{queued=false;translateDocument();});
    });
    observer.observe(document.body,{subtree:true,childList:true,characterData:true});
    window.ALTOS_TRANSLATIONS_READY=(async()=>{
      if(scriptBase){
        try{
          const response=await fetch(new URL("i18n/"+encodeURIComponent(locale)+".json",scriptBase));
          if(response.ok){
            const data=await response.json();
            if(data&&typeof data==="object"&&!Array.isArray(data))translations=data;
          }
        }catch{/* Source text remains available if a translation dictionary is unavailable. */}
      }
      translateDocument();
      document.dispatchEvent(new Event("altos:language-ready"));
    })();
  }else window.ALTOS_TRANSLATIONS_READY=Promise.resolve();
  // Keep the locale on internal page navigation even when storage is disabled.
  const base=scriptBase;
  if(base)for(const link of document.querySelectorAll("a[href]")){
    const raw=link.getAttribute("href");
    if(!raw||raw.startsWith("#")||link.hasAttribute("download"))continue;
    try{
      const next=new URL(raw,location.href);
      if(next.origin!==base.origin||!next.pathname.startsWith(base.pathname))continue;
      next.searchParams.set("lang",locale);link.href=next.href;
    }catch{}
  }
})();
