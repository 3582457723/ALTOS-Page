/* Install before page styles/scripts. Release on the real window load event. */
(() => {
  "use strict";
  const root=document.documentElement;
  if(!root||document.readyState==="complete")return;
  const motion=window.matchMedia("(prefers-reduced-motion: reduce)");
  let finished=false, watchdog=0, cleanupTimer=0;
  function overlay(){return document.getElementById("altos-loading-screen");}
  function cleanup(){
    clearTimeout(cleanupTimer);
    root.classList.remove("altos-loading","altos-loading-exit");
    const el=overlay();
    if(el)el.hidden=true;
  }
  function finish(immediate=false){
    if(finished){if(immediate)cleanup();return;}
    finished=true;
    clearTimeout(watchdog);
    if(immediate||motion.matches||!overlay()){cleanup();return;}
    // Fade only after loading. No minimum wait or fabricated percentages.
    root.classList.add("altos-loading-exit");
    root.classList.remove("altos-loading");
    cleanupTimer=setTimeout(cleanup,340);
  }
  // A failed/slow asset must never leave the page blocked indefinitely.
  watchdog=setTimeout(()=>finish(),8000);
  window.addEventListener("load",()=>finish(),{once:true});
  window.addEventListener("pageshow",e=>{if(e.persisted)finish(true);});
  window.addEventListener("pagehide",()=>finish(true));
  document.addEventListener("DOMContentLoaded",()=>{
    const el=overlay();
    if(el&&!finished)el.hidden=false;
  },{once:true});
  root.classList.add("altos-loading");
  if(document.readyState==="complete")finish(true);
})();
