
/* Braciere 3.1: su Android nativo (APK) esperienza esclusivamente giocatori. */
(function(){
 try{
  var ua=navigator.userAgent||"";
  var native=!!(window.__TAURI__||window.__TAURI_INTERNALS__||location.protocol==="tauri:"||location.hostname==="tauri.localhost");
  var android=/Android/i.test(ua);
  if(android&&native&&!location.hash){location.replace(location.pathname+location.search+"#giocatori");}
  if(android&&native){document.documentElement.dataset.appGiocatori="1";}
 }catch(e){}
})();
