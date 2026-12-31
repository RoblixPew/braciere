/* ================= navigazione viste =================
   Switch dall'alto (barra sempre visibile): Mappa = mappa + pannello
   laterale; Schede/Mostri/Dadi/Iniziativa/Sessione/Magie/Archivio =
   sezione a tutta finestra. Pan/zoom mappa e scroll di ogni sezione
   sono preservati. Le schede laterali restano: in vista Mappa cambiano
   il pannello, in una sezione a tutta finestra cambiano sezione. */
var tabScrollPos = {};
var currentTabName = "schede";
var viewSwitching = false;
/* Aggiorna solo la sezione appena diventata visibile (i render delle
   sezioni nascoste sono saltati per ottimizzazione). */
function refreshVisibleSection(tab){
  tab = tab || currentTabName;
  if(tab === "schede"){
    renderSheet();
  }else if(tab === "mostri"){
    if(window.__braciereRenderBestiary) window.__braciereRenderBestiary();
    if(typeof renderMonsterEditor === "function") renderMonsterEditor();
    if(typeof renderEncounter === "function") renderEncounter();
    if(window.__braciereRenderNpcs) window.__braciereRenderNpcs();
  }else if(tab === "dadi"){
    buildDiceIfStale();
    renderHistory();
    if(window.__braciereRenderDiceCustom)
      window.__braciereRenderDiceCustom();
    if(Dice3D.ensure) Dice3D.ensure();
    if(Dice3D.available() && !Dice3D.rolling()){
      if(state.history.length && state.history[0].dice &&
         state.history[0].dice.length)
        Dice3D.showStatic(state.history[0].dice);
      else Dice3D.idle();
    }
    requestAnimationFrame(function(){ Dice3D.resize(); });
  }else if(tab === "sessione"){
    renderInitiative();
    if(window.__braciereRenderHandouts) window.__braciereRenderHandouts();
    if(window.__braciereRenderClock) window.__braciereRenderClock();
    if(window.__braciereRenderFactions) window.__braciereRenderFactions();
    if(window.__braciereRenderLoot) window.__braciereRenderLoot();
    if(window.__braciereRenderEffects) window.__braciereRenderEffects();
    var notesEl = $("#sessionNotes");
    if(notesEl && document.activeElement !== notesEl)
      notesEl.value = state.sessionNotes || "";
  }else if(tab === "incantesimi"){
    if(window.__braciereRenderSpells) window.__braciereRenderSpells();
  }else if(tab === "diario"){
    if(window.__braciereRenderDiario) window.__braciereRenderDiario(); if(window.__braciereV22B) window.__braciereV22B.render(); if(window.__braciereRenderHomebrew) window.__braciereRenderHomebrew();
  }else if(tab === "guida"){
    if(window.__braciereRenderGuida) window.__braciereRenderGuida();
  }else if(tab === "archivio"){
    if(typeof renderLibrary === "function") renderLibrary();
    if(typeof refreshRecents === "function") refreshRecents();
    if(typeof updateCampaignUI === "function") updateCampaignUI();
  }
}
function updateDetachTitle(){
  var detachBtn = $("#detachSideBtn");
  if(!detachBtn) return;
  var dv = document.body.getAttribute("data-view");
  var noDetach = currentTabName === "archivio" && dv !== "iniziativa";
  detachBtn.disabled = noDetach;
  detachBtn.title = noDetach
    ? "L'Archivio non si stacca: resta nella finestra principale"
    : dv === "iniziativa"
      ? "Stacca l'iniziativa in una finestra separata"
      : "Stacca questo pannello in una finestra separata";
  detachBtn.setAttribute("aria-label", detachBtn.title);
}
function setTab(tab){
  /* Finestra staccata: il contenuto è fisso sul suo pannello; click su
     overlay/toast dadi o scorciatoie interne non devono sostituirlo. */
  if(window.__BRACIERE_PANEL_MODE__){
    var panelTab = ["iniziativa","invito","orologio"].indexOf(
        window.__BRACIERE_PANEL_MODE__) >= 0
      ? "sessione" : window.__BRACIERE_PANEL_MODE__;
    if(tab !== panelTab) return;
  }
  var scroller = document.querySelector(".tab-scroll");
  if(scroller && currentTabName !== tab)
    tabScrollPos[currentTabName] = scroller.scrollTop;
  var sameTab = currentTabName === tab;
  currentTabName = tab;
  $$("[data-tab-btn]").forEach(function(b){
    var on = b.getAttribute("data-tab-btn") === tab;
    b.setAttribute("aria-pressed", on ? "true" : "false");
    b.setAttribute("aria-selected", on ? "true" : "false");
  });
  ["schede","mostri","dadi","sessione","incantesimi","archivio","diario","guida","impostazioni"].forEach(function(t){
    $("#tab-" + t).hidden = t !== tab;
  });
  /* stessa scheda (ritorno dalla Mappa): lo scroll è già dov'era,
     non azzerarlo con una posizione vecchia o assente */
  if(scroller && !sameTab) scroller.scrollTop = tabScrollPos[tab] || 0;
  if(tab === "dadi") closeDiceOverlay(true);
  refreshVisibleSection(tab);
  updateDetachTitle();
  /* Coerenza con la barra dall'alto: fuori dalla vista Mappa, cambiare
     scheda laterale cambia anche la sezione attiva in alto. */
  if(!viewSwitching && !window.__BRACIERE_PANEL_MODE__){
    var dv = document.body.getAttribute("data-view");
    if(dv && dv !== "mappa"){
      var mapped = dv === "iniziativa" ? "sessione" : dv;
      if(mapped !== tab) setView(tab);
      else if(dv === "iniziativa" && tab === "sessione")
        setView("sessione");
    }
  }
}
function setView(name){
  if(window.__BRACIERE_PANEL_MODE__) return; /* finestra staccata: fissa */
  /* salva lo scroll della sezione che si lascia (anche verso Mappa) */
  var sc0 = document.querySelector(".tab-scroll");
  var prevView = document.body.getAttribute("data-view");
  if(sc0 && prevView && prevView !== "mappa" && prevView !== name)
    tabScrollPos[prevView === "iniziativa" ? "sessione" : prevView] = sc0.scrollTop;
  viewSwitching = true;
  try{
    document.body.setAttribute("data-view", name);
    document.body.classList.toggle("initiative-focus", name === "iniziativa");
    $$("[data-view-btn]").forEach(function(b){
      b.setAttribute("aria-pressed", b.getAttribute("data-view-btn") === name ? "true" : "false");
    });
    if(name === "mappa"){
      /* Pan/zoom preservati: ridisegna senza riadattare, salvo primo avvio */
      requestAnimationFrame(function(){
        renderTokens();
        if(typeof updateEditUI === "function") updateEditUI();
        loadMapImage(function(){
          if(!view.fitted) fitView();
          else { clampView(); positionTokens(); drawMap(); }
        });
        if(!view.fitted) fitView();
        else { clampView(); positionTokens(); drawMap(); }
      });
    }else{
      /* Il collasso del pannello laterale resta com'era: la sezione a
         tutta finestra si mostra comunque, tornando alla Mappa il
         pannello è come l'avevi lasciato. */
      setTab(name === "iniziativa" ? "sessione" : name);
      var scroller = document.querySelector(".tab-scroll");
      if(name === "iniziativa"){
        if(scroller) scroller.scrollTop = 0;
      }else if(name === "sessione" && prevView === "iniziativa" && scroller){
        scroller.scrollTop = tabScrollPos["sessione"] || 0;
      }
    }
    updateDetachTitle();
  }finally{ viewSwitching = false; }
}

