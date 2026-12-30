
/* Registrazione service worker PWA: solo http/https (mai file:// o
   webview desktop), errori ignorati: l'app funziona uguale senza. */
(function(){
  try{
    if(!("serviceWorker" in navigator)) return;
    if(location.protocol !== "https:" && location.protocol !== "http:")
      return;
    if(window.__TAURI__ || window.__TAURI_INTERNALS__) return;
    window.addEventListener("load", function(){
      navigator.serviceWorker.register("sw.js").catch(function(){});
    });
  }catch(e){}
})();
