/* Shared UI localization. Source content and product/legal details stay in Japanese until reviewed translations exist. */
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
  // Preserve the original Japanese DOM, including all FAQ answers and feature matrices.
  // Translate only explicitly mapped short labels rather than approximating long product terms.
  if(locale!=="ja"){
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
    // Translate isolated text nodes only. Preserve SVG icons, links, attributes and handlers.
    const roots=document.querySelectorAll(".header-container,.altos-site-footer,.corp-breadcrumb,main,.altos-loading-screen,.altos-error");
    for(const root of roots){
      const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
      const nodes=[];let node;
      while((node=walker.nextNode())){
        if(node.parentElement?.closest("script,style,textarea,input,select,option,#altos-text,#altos-status,#welcome-box"))continue;
        const key=words[node.nodeValue.trim()];
        if(typeof key==="string"&&dict[key])nodes.push([node,key]);
      }
      for(const [node,key] of nodes){
        const span=document.createElement("span");
        span.lang=locale;span.dir="auto";span.textContent=dict[key];
        node.parentNode.replaceChild(span,node);
      }
    }
    const page=document.body.dataset.altosPage;
    const headings={download:"download",editions:"editions",enterprise:"enterprise",functions:"features",faq:"faq","whats-new":"news"};
    const h=document.querySelector("main h1");
    if(h&&headings[page]&&page!=="faq"&&page!=="functions"){
      // Keep the source headline in a separate line so original meaning is not lost.
      const heading=document.createElement("span");heading.className="altos-localized-heading";
      heading.lang=locale;heading.dir="auto";heading.textContent=dict[headings[page]];
      h.before(heading);
    }
    if(page==="home"){
      const overview=document.querySelector("#scroll-product-title");
      if(overview){
        const intro=document.createElement("p");intro.className="altos-localized-heading";
        intro.lang=locale;intro.dir="auto";intro.textContent=dict.original;
        overview.before(intro);
      }
    }
    if(notice){notice.hidden=false;notice.lang="en";notice.textContent="Partial translation · Detailed product information remains in Japanese (日本語).";}
    const loader=document.getElementById("altos-loading-screen");
    if(loader){loader.lang=locale;loader.setAttribute("aria-label",dict.loading);}
    // Document remains Japanese because detailed source content has not been translated.
    // The selected labels are individually marked with their actual language and direction.
    if(headings[page])document.title=dict[headings[page]]+" | ALTOS";
    else if(page==="home")document.title="ALTOS — "+dict.home;
    if(rtl)bar?.setAttribute("dir","rtl");
  }
  // Keep the locale on internal page navigation even when storage is disabled.
  const script=document.currentScript;
  const base=script?new URL("../",script.src):null;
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
