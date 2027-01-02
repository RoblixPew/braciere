/* ================= navigazione viste =================
   4.3, sottrazione: una sola navigazione principale in alto
   (Mappa/Schede/Mostri/Dadi/Sessione e iniziativa/Magie/Archivio/
   Diario/Guida DM/Impostazioni). Iniziativa non è più una voce
   separata: è la stessa sezione Sessione (alias per scorciatoie e
   vecchi rimandi). Le schede laterali sono contestuali alla vista
   Mappa (Schede/Mostri/Dadi/Sessione e iniziativa); fuori dalla
   Mappa la sezione occupa tutta la finestra e restano solo gli
   strumenti di finestra (Stacca/Nascondi). Pan/zoom e scroll sono
   preservati. */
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
var SECTION_LABELS_43 = {
  schede:"Schede", mostri:"Mostri", dadi:"Dadi",
  sessione:"Sessione e iniziativa", incantesimi:"Magie",
  archivio:"Archivio", diario:"Diario", guida:"Guida DM",
  impostazioni:"Impostazioni"
};
function updateDetachTitle(){
  var detachBtn = $("#detachSideBtn");
  if(!detachBtn) return;
  /* Detach contestuale: il pulsante stacca la sezione corrente.
     data-detach è letto dall'handler generico in app-ui-panels;
     senza schede laterali per Magie/Diario/Guida DM è questo
     attributo a dire cosa staccare. Archivio e Impostazioni
     restano nella finestra principale. */
  var noDetach = currentTabName === "archivio" ||
    currentTabName === "impostazioni";
  detachBtn.disabled = noDetach;
  if(noDetach) detachBtn.removeAttribute("data-detach");
  else detachBtn.setAttribute("data-detach", currentTabName);
  detachBtn.title = noDetach
    ? (SECTION_LABELS_43[currentTabName] || "Questa sezione") +
      " non si stacca: resta nella finestra principale"
    : "Stacca " + (SECTION_LABELS_43[currentTabName] ||
      "questo pannello") + " in una finestra separata";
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
    if(dv && dv !== "mappa" && dv !== tab) setView(tab);
  }
  renderTurnBar();
}
function setView(name){
  /* Alias storico: Iniziativa = Sessione e iniziativa. */
  if(name === "iniziativa" && !window.__BRACIERE_PANEL_MODE__)
    name = "sessione";
  if(window.__BRACIERE_PANEL_MODE__) return; /* finestra staccata: fissa */
  /* salva lo scroll della sezione che si lascia (anche verso Mappa) */
  var sc0 = document.querySelector(".tab-scroll");
  var prevView = document.body.getAttribute("data-view");
  if(sc0 && prevView && prevView !== "mappa" && prevView !== name)
    tabScrollPos[prevView] = sc0.scrollTop;
  viewSwitching = true;
  try{
    document.body.setAttribute("data-view", name);
    if(!window.__BRACIERE_PANEL_MODE__)
      document.body.classList.remove("initiative-focus");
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
      setTab(name);
    }
    updateDetachTitle();
  }finally{ viewSwitching = false; }
}


/* ================= 4.3: barra del turno + Modalità tavolo =================
   Sorprese a sottrazione: niente nuove sezioni. La barra del turno
   riusa lo stato iniziativa esistente (sortedInitiative/centerOnToken/
   nextTurn sono globali di sheets/06-sessione.js) e si vede in ogni
   sezione finché un turno è attivo; a combattimento finito sparisce.
   Modalità tavolo è un preset di disposizione con un tasto: Mappa +
   pannello Sessione e iniziativa + barra del turno. Non apre finestre
   staccate né la vista giocatori (niente popup a sorpresa): quelle
   restano ai loro pulsanti contestuali. */
var turnBarSig = "";
function turnBarEntryName(e){
  if(!e || typeof state === "undefined") return e ? (e.name || "") : "";
  var ent = e.charId
    ? (state.characters || []).filter(function(x){ return x.id === e.charId; })[0]
    : e.creatureId
      ? (state.creatures || []).filter(function(x){ return x.id === e.creatureId; })[0]
      : null;
  return ent ? ent.name : (e.name || "");
}
function renderTurnBar(){
  var bar = $("#turnBar");
  if(!bar) return;
  if(window.__BRACIERE_PANEL_MODE__ || window.__BRACIERE_PLAYER_MODE__){
    bar.hidden = true; return;
  }
  var order = (typeof sortedInitiative === "function")
    ? sortedInitiative() : [];
  var activeId = (typeof state !== "undefined" && state.initiative)
    ? state.initiative.activeId : null;
  var idx = order.map(function(e){ return e.id; }).indexOf(activeId);
  if(!order.length || idx < 0){
    if(turnBarSig !== ""){ turnBarSig = ""; bar.hidden = true; }
    return;
  }
  var round = (state.initiative && state.initiative.round) || 1;
  var nowName = turnBarEntryName(order[idx]);
  var next = order.length > 1 ? order[(idx + 1) % order.length] : null;
  var nextName = next ? turnBarEntryName(next) : "";
  var sig = round + "|" + order[idx].id + "|" + nowName + "|" +
    (next ? next.id + "|" + nextName : "");
  if(sig === turnBarSig && !bar.hidden) return;
  turnBarSig = sig;
  bar.hidden = false;
  $("#turnBarRound").textContent = "Round " + round;
  $("#turnBarName").textContent = nowName;
  $("#turnBarNext").textContent = next
    ? "· poi " + nextName + (idx === order.length - 1 ? " (round " + (round + 1) + ")" : "")
    : "";
  $("#turnBarNow").title = "Centra in mappa " + nowName;
}
function centerActiveTurn(){
  if(typeof sortedInitiative !== "function" ||
     typeof state === "undefined" || !state.initiative) return;
  var order = sortedInitiative();
  var e = order.filter(function(x){
    return x.id === state.initiative.activeId; })[0];
  if(!e) return;
  var ent = e.charId
    ? (state.characters || []).filter(function(x){ return x.id === e.charId; })[0]
    : e.creatureId
      ? (state.creatures || []).filter(function(x){ return x.id === e.creatureId; })[0]
      : null;
  if(!ent || !ent.token) return;
  if(document.body.getAttribute("data-view") !== "mappa") setView("mappa");
  requestAnimationFrame(function(){
    if(typeof centerOnToken === "function") centerOnToken(ent);
  });
}
var tableModePrev = null;
function setTableMode(on){
  var btn = $("#tableModeBtn");
  if(on){
    if(!tableModePrev) tableModePrev = {
      view: document.body.getAttribute("data-view") || "mappa",
      tab: currentTabName
    };
    document.body.classList.add("table-mode");
    setView("mappa");
    setTab("sessione");
    /* pannello laterale aperto: riusa il toggle esistente, che
       persiste la preferenza e ridisegna la mappa */
    if(document.body.classList.contains("side-collapsed")){
      var toggle = $("#sideToggleBtn");
      if(toggle) toggle.click();
    }
    ["#mapToolsWrap", "#mapHelpWrap"].forEach(function(sel){
      var d = $(sel); if(d) d.open = false;
    });
    renderTurnBar();
  }else{
    document.body.classList.remove("table-mode");
    if(tableModePrev){
      var prev = tableModePrev; tableModePrev = null;
      if(prev.view === "mappa"){ setView("mappa"); setTab(prev.tab); }
      else setView(prev.view);
    }
  }
  if(btn) btn.setAttribute("aria-pressed", on ? "true" : "false");
}
(function initUi43(){
  if(window.__BRACIERE_PANEL_MODE__ || window.__BRACIERE_PLAYER_MODE__)
    return;
  /* Orologio: di default chip compatta, non un pannello sopra la
     mappa. Semina la preferenza solo se l'utente non l'ha mai
     toccata; slice-f-misc la legge subito dopo e da lì in poi
     espansione/posizione restano scelte sue, persistite. */
  try{
    if(!window.localStorage.getItem("braciere-orologio-ui-v1"))
      window.localStorage.setItem("braciere-orologio-ui-v1",
        JSON.stringify({ hidden:false, collapsed:true,
          detached:false, x:null, y:null }));
  }catch(e){ /* storage non disponibile: resta il default di slice-f */ }
  var now = $("#turnBarNow"), adv = $("#turnBarAdvance"),
      table = $("#tableModeBtn");
  if(now) now.addEventListener("click", centerActiveTurn);
  if(adv) adv.addEventListener("click", function(){
    if(typeof nextTurn === "function") nextTurn();
    renderTurnBar();
  });
  if(table) table.addEventListener("click", function(){
    setTableMode(!document.body.classList.contains("table-mode"));
  });
  renderTurnBar();
  /* Lo stato turno cambia da molti punti (dadi, spawn, sync tra
     finestre): un controllo leggero con firma evita di agganciare
     ogni render esistente e non tocca il DOM se nulla è cambiato. */
  setInterval(renderTurnBar, 800);
})();
