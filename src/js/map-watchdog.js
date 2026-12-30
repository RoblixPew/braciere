
/* Watchdog mappa staccata: se il fit iniziale non è avvenuto (layout non
   pronto o stato arrivato dopo), adatta la vista appena possibile. */
(function(){
  if(window.__BRACIERE_PANEL_MODE__ !== "mappa") return;
  var tries = 0, lastW = 0, lastH = 0;
  var iv = setInterval(function(){
    tries++;
    try{
      var vp = document.querySelector("#mapViewport");
      var w = vp ? vp.clientWidth : 0, h = vp ? vp.clientHeight : 0;
      if(typeof view !== "undefined" && typeof fitView === "function" &&
         !view.userMoved && w && h &&
         (!view.fitted || w !== lastW || h !== lastH)){
        fitView();
        lastW = w; lastH = h;
      }
    }catch(e){}
    if(tries >= 12) clearInterval(iv);
  }, 400);
})();
