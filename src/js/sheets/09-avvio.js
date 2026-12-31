/* ================= avvio ================= */
/* Con #player / ?player=1 l'interfaccia DM non viene proprio inizializzata:
   restano disponibili solo le funzioni di disegno per la vista giocatori. */
if(!window.__BRACIERE_PLAYER_MODE__){
/* Finestra staccata: mostra subito il suo pannello (mai le Schede di
   default in una finestra Mostri/Dadi/…), prima di ogni render. */
if(window.__BRACIERE_PANEL_MODE__){
  document.body.setAttribute("data-view",
    ["invito","orologio"].indexOf(window.__BRACIERE_PANEL_MODE__) >= 0
      ? "sessione" : window.__BRACIERE_PANEL_MODE__);
  if(window.__BRACIERE_PANEL_MODE__ === "iniziativa")
    document.body.classList.add("initiative-focus");
  if(window.__BRACIERE_PANEL_MODE__ !== "mappa")
    setTab(["iniziativa","invito","orologio"].indexOf(
        window.__BRACIERE_PANEL_MODE__) >= 0
      ? "sessione" : window.__BRACIERE_PANEL_MODE__);
}
bindEvents();
applyDiceUi();
bindMapPointer();
loadMapImage(function(){
  refreshAll();
  requestAnimationFrame(fitView);
  if(state.history.length){
    var h = state.history[0];
    $("#lastRoll").hidden = false;
    $("#lastRollN").textContent = h.total;
    $("#lastRollL").textContent = h.name || h.label;
    $("#dieFace").textContent = h.total;
    $("#rollLabel").innerHTML = esc(h.name || h.label) + " — <b>" + h.total + "</b>";
    $("#rollDetail").textContent = h.formula + "  ·  " + h.detail;
    if(isShown($("#tab-dadi"))){
      if(h.dice && h.dice.length) Dice3D.showStatic(h.dice);
      else Dice3D.idle();
    }
  }
  if(!storageOK){
    setArchStatus("Il salvataggio su questo dispositivo non è disponibile: salva la campagna come file dall'Archivio per conservare il lavoro.", true);
  }
});
if(document.fonts && document.fonts.ready){
  document.fonts.ready.then(function(){
    mapBaseCache.key = ""; /* etichette stanza col font vero */
    drawMap();
  });
}
} /* fine avvio DM (saltato in modalità giocatori) */
