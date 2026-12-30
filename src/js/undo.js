
"use strict";
/* ================= 2.1.0: annulla/ripristina per sezione =================
   Ctrl+Z annulla l'ultima azione della sezione aperta; ogni sezione
   ha la sua pila. Nei campi di testo resta l'undo nativo. Le azioni
   distruttive col toast «Annulla» restano quelle immediate: qui si
   può comunque tornare indietro una seconda volta, senza doppioni
   sullo stesso gesto. Sync: undo in una finestra si riflette nelle
   altre via save/broadcast; chi riceve azzera la base (niente eco). */
(function(){
  if(window.__BRACIERE_PLAYER_MODE__) return;
  var SECTIONS = ["mappa","schede","mostri","dadi","iniziativa",
                  "sessione","incantesimi","archivio","diario"];
  var LABELS = { mappa:"Mappa", schede:"Schede", mostri:"Mostri/NPC",
    dadi:"Dadi", iniziativa:"Iniziativa", sessione:"Sessione",
    incantesimi:"Magie", archivio:"Archivio", diario:"Diario" };
  var stacks = {}, redoStacks = {}, baseline = {}, lastPush = {};
  SECTIONS.forEach(function(sec){ stacks[sec] = []; redoStacks[sec] = []; });
  var context = "mappa";
  var suppress = false;
  function clone(v){ return v == null ? v : JSON.parse(JSON.stringify(v)); }
  function sliceOf(sec){
    var st = state;
    switch(sec){
      case "mappa": return clone({
        map:st.map, drawing:st.drawing, fog:st.fog, templates:st.templates,
        dmPins:st.dmPins, maps:st.maps, currentMapId:st.currentMapId,
        grid:st.grid, baseBackup:st.baseBackup, unit:st.unit,
        creatures:st.creatures,
        charTokens:(st.characters || []).map(function(c){
          return { id:c.id, token:c.token, visible:c.visible,
                   hp:c.hp, conditions:c.conditions, conc:c.conc || "" };
        }) });
      case "schede": return clone({ characters:st.characters,
                                    selectedId:st.selectedId });
      case "mostri": return clone({ monsters:st.monsters,
        creatures:st.creatures, npcs:st.npcs,
        selectedMonsterId:st.selectedMonsterId,
        selectedNpcId:st.selectedNpcId, encounter:st.encounter });
      case "dadi": return clone({ history:st.history, diceSet:st.diceSet,
        diceCustom:st.diceCustom, diceSound:st.diceSound,
        diceShake:st.diceShake, adv:st.adv });
      case "iniziativa": return clone({ initiative:st.initiative,
                                        effects:st.effects });
      case "sessione": return clone({ initiative:st.initiative,
          effects:st.effects, sessionNotes:st.sessionNotes,
          handouts:st.handouts, clock:st.clock,
          factions:st.factions, loot:st.loot });
      case "incantesimi": return clone({ spellFavs:st.spellFavs });
      case "diario": return clone({ diary:st.diary });
      case "archivio": return clone(st);
    }
    return null;
  }
  function sliceJSON(sec){
    try{ return JSON.stringify(sliceOf(sec)); }catch(e){ return null; }
  }
  function resetBaseline(){
    SECTIONS.forEach(function(sec){ baseline[sec] = sliceJSON(sec); });
  }
  function meaningful(sec, beforeJSON, afterJSON){
    if(beforeJSON === afterJSON) return false;
    try{
      var a = JSON.parse(beforeJSON), b = JSON.parse(afterJSON);
      ["selectedId","selectedMonsterId","selectedNpcId","adv"].forEach(function(k){
        delete a[k]; delete b[k];
      });
      return JSON.stringify(a) !== JSON.stringify(b);
    }catch(e){ return true; }
  }
  function labelFor(sec, beforeJSON, afterJSON){
    try{
      var a = JSON.parse(beforeJSON), b = JSON.parse(afterJSON);
      var changed = Object.keys(b).filter(function(k){
        return JSON.stringify(a[k]) !== JSON.stringify(b[k]); });
      var first = changed[0] || "";
      var names = {
        fog:"nebbia di guerra", drawing:"disegno della mappa",
        map:"mappa", templates:"sagome", dmPins:"spilli DM",
        creatures:"pedine", charTokens:"pedine", characters:"scheda personaggio",
        monsters:"scheda mostro", npcs:"scheda NPC", encounter:"incontro",
        history:"tiro di dadi", diceSet:"finitura dadi",
        diceCustom:"dado personalizzato", initiative:"iniziativa",
        effects:"timer effetti", sessionNotes:"note di sessione",
        handouts:"documento per i giocatori", clock:"orologio di mondo",
        spellFavs:"preferiti magie", diary:"voce di diario",
        grid:"griglia", maps:"libreria mappe", unit:"unità di misura"
      };
      if(sec === "dadi" && first === "history" && b.history && b.history[0])
        return "tiro «" + (b.history[0].name || b.history[0].label || "dadi") + "»";
      return names[first] || ("modifica in " + LABELS[sec]);
    }catch(e){ return "modifica in " + LABELS[sec]; }
  }
  function totalBytes(){
    var n = 0;
    SECTIONS.forEach(function(sec){
      stacks[sec].concat(redoStacks[sec]).forEach(function(e){
        n += e.json.length; });
    });
    return n;
  }
  function trimStacks(){
    SECTIONS.forEach(function(sec){
      while(stacks[sec].length > 40) stacks[sec].shift();
      while(redoStacks[sec].length > 40) redoStacks[sec].shift();
    });
    var guard = 0;
    while(totalBytes() > 6000000 && guard++ < 200){
      var oldest = null, oldestSec = null, oldestRedo = false;
      SECTIONS.forEach(function(sec){
        if(stacks[sec].length &&
           (!oldest || stacks[sec][0].at < oldest.at)){
          oldest = stacks[sec][0]; oldestSec = sec; oldestRedo = false;
        }
        if(redoStacks[sec].length &&
           (!oldest || redoStacks[sec][0].at < oldest.at)){
          oldest = redoStacks[sec][0]; oldestSec = sec; oldestRedo = true;
        }
      });
      if(!oldest) break;
      (oldestRedo ? redoStacks : stacks)[oldestSec].shift();
    }
  }
  function capture(){
    if(suppress) { resetBaseline(); return; }
    var changed = SECTIONS.filter(function(sec){
      var now = sliceJSON(sec);
      return baseline[sec] != null && meaningful(sec, baseline[sec], now);
    });
    if(changed.length){
      /* azioni cross-sezione (negozio: Sessione+Schede; NPC in
         iniziativa: Mostri+Iniziativa): registra OGNI sezione
         cambiata, o l'undo ne ripristina metà e duplica dati.
         Archivio contiene tutto: solo se è l'unica cambiata. */
      var secs = changed.length > 1
        ? changed.filter(function(x){ return x !== "archivio"; })
        : changed;
      var ae = document.activeElement;
      var typing = ae && (ae.tagName === "TEXTAREA" ||
        (ae.tagName === "INPUT" &&
         /^(text|search|number|)$/.test(ae.type || "text")));
      var now = Date.now();
      secs.forEach(function(sec){
        var label = labelFor(sec, baseline[sec], sliceJSON(sec));
        var last = lastPush[sec];
        var coalesce = typing && last && last.label === label &&
          now - last.at < 1400 && stacks[sec].length;
        if(!coalesce && baseline[sec].length < 2500000){
          stacks[sec].push({ json:baseline[sec], label:label, at:now });
          redoStacks[sec] = [];
        }
        lastPush[sec] = { label:label, at:now };
      });
      trimStacks();
    }
    resetBaseline();
    updateButtons();
  }
  function applySlice(sec, json){
    var data = JSON.parse(json);
    if(sec === "archivio"){
      state = sanitizeState(data);
    }else if(sec === "mappa"){
      var charTokens = data.charTokens || [];
      delete data.charTokens;
      Object.keys(data).forEach(function(k){ state[k] = data[k]; });
      charTokens.forEach(function(ct){
        var c = (state.characters || []).filter(function(x){
          return x.id === ct.id; })[0];
        if(c){ c.token = ct.token; c.visible = ct.visible; c.hp = ct.hp;
               c.conditions = ct.conditions; c.conc = ct.conc || ""; }
      });
      state = sanitizeState(state);
    }else if(sec === "schede"){
      var keep = {};
      (state.characters || []).forEach(function(c){
        keep[c.id] = { token:c.token, visible:c.visible }; });
      state.characters = data.characters;
      state.selectedId = data.selectedId;
      state.characters.forEach(function(c){
        if(keep[c.id]){ c.token = keep[c.id].token;
                         c.visible = keep[c.id].visible; } });
      state = sanitizeState(state);
    }else if(sec === "mostri"){
      var keepTok = {};
      (state.creatures || []).forEach(function(c){
        keepTok[c.id] = c.token; });
      Object.keys(data).forEach(function(k){ state[k] = data[k]; });
      (state.creatures || []).forEach(function(c){
        if(keepTok[c.id]) c.token = keepTok[c.id]; });
      state = sanitizeState(state);
    }else{
      Object.keys(data).forEach(function(k){ state[k] = data[k]; });
      state = sanitizeState(state);
    }
  }
  function refreshAfter(sec){
    if(typeof fogCache !== "undefined") fogCache.key = "";
    if(typeof loadMapImage === "function")
      loadMapImage(function(){ if(typeof refreshAll === "function") refreshAll(); });
    else if(typeof refreshAll === "function") refreshAll();
    if(window.__braciereRenderNpcs) window.__braciereRenderNpcs();
    if(window.__braciereRenderHandouts) window.__braciereRenderHandouts();
    if(window.__braciereRenderClock) window.__braciereRenderClock();
    if(typeof renderTokenQuick === "function") renderTokenQuick();
    if(typeof publishPlayerSnapshot === "function") publishPlayerSnapshot(true);
  }
  function doUndo(sec, isRedo){
    sec = sec || currentSection();
    var from = isRedo ? redoStacks[sec] : stacks[sec];
    var to = isRedo ? stacks[sec] : redoStacks[sec];
    if(!from || !from.length){
      showGlobalToast(isRedo
        ? "Niente da ripristinare in " + LABELS[sec] + "."
        : "Niente da annullare in " + LABELS[sec] + ".");
      return false;
    }
    var entry = from.pop();
    to.push({ json:sliceJSON(sec), label:entry.label, at:Date.now() });
    suppress = true;
    try{
      applySlice(sec, entry.json);
      save();
    }finally{ suppress = false; }
    resetBaseline();
    refreshAfter(sec);
    updateButtons();
    showGlobalToast((isRedo ? "Ripristinato: " : "Annullato: ") +
      entry.label + " (" + LABELS[sec] + ").");
    return true;
  }
  function currentSection(){
    var panel = window.__BRACIERE_PANEL_MODE__;
    if(panel) return SECTIONS.indexOf(panel) >= 0 ? panel : "mappa";
    var view = document.body.getAttribute("data-view") || "mappa";
    if(view !== "mappa")
      return SECTIONS.indexOf(view) >= 0 ? view : context;
    return context;
  }
  function updateButtons(){
    var sec = currentSection();
    $$("[data-section-undo]").forEach(function(b){
      var top = stacks[sec][stacks[sec].length - 1];
      b.disabled = !top;
      b.title = top
        ? "Annulla: " + top.label + " (" + LABELS[sec] + ", Ctrl+Z)"
        : "Annulla ultima azione della sezione corrente (Ctrl+Z)";
      b.textContent = "↩ Annulla";
    });
    $$("[data-section-redo]").forEach(function(b){
      var top = redoStacks[sec][redoStacks[sec].length - 1];
      b.disabled = !top;
      b.title = top
        ? "Ripristina: " + top.label + " (" + LABELS[sec] + ", Ctrl+Shift+Z)"
        : "Ripristina (Ctrl+Shift+Z)";
      b.textContent = "↪ Ripristina";
    });
    if(typeof updateEditUI === "function" &&
       typeof editor !== "undefined" && editor.on) updateEditUI();
  }
  function $$(sel){ return Array.prototype.slice.call(document.querySelectorAll(sel)); }
  window.__braciereSectionUndoState = function(sec){
    return { undo:stacks[sec].length, redo:redoStacks[sec].length,
             section:currentSection() };
  };
  window.__braciereUndoSection = function(sec, isRedo){
    return doUndo(sec, !!isRedo);
  };
  window.__braciereUndoBaseline = function(){
    SECTIONS.forEach(function(sec){ redoStacks[sec] = []; });
    resetBaseline();
    updateButtons();
  };
  /* contesto: ultima sezione toccata (mappa o scheda laterale) */
  function noteContext(e){
    var t = e.target;
    if(!t || !t.closest) return;
    if(t.closest("[data-section-undo],[data-section-redo]")) return;
    var viewBtn = t.closest("[data-view-btn]");
    if(viewBtn){
      var v = viewBtn.getAttribute("data-view-btn");
      if(SECTIONS.indexOf(v) >= 0) context = v;
      updateButtons();
      return;
    }
    if(t.closest("#mapPanel")){ context = "mappa"; updateButtons(); return; }
    var tab = t.closest(".tab-panel");
    if(tab && tab.id){
      var name = tab.id.replace("tab-", "");
      if(SECTIONS.indexOf(name) >= 0){ context = name; updateButtons(); }
    }
  }
  document.addEventListener("pointerdown", noteContext, true);
  document.addEventListener("focusin", noteContext, true);
  document.addEventListener("click", function(e){
    var undoBtn = e.target.closest && e.target.closest("[data-section-undo]");
    var redoBtn = e.target.closest && e.target.closest("[data-section-redo]");
    if(undoBtn){ doUndo(currentSection(), false); return; }
    if(redoBtn){ doUndo(currentSection(), true); return; }
    /* bottoni editor: stesso undo di sezione mappa (pedine incluse) */
    if(e.target.closest && e.target.closest("#undoBtn")){
      e.preventDefault(); e.stopPropagation();
      doUndo("mappa", false);
    }else if(e.target.closest && e.target.closest("#redoBtn")){
      e.preventDefault(); e.stopPropagation();
      doUndo("mappa", true);
    }
  }, true);
  document.addEventListener("keydown", function(e){
    if(!(e.ctrlKey || e.metaKey) || e.altKey) return;
    var key = (e.key || "").toLowerCase();
    if(key !== "z" && key !== "y") return;
    var t = e.target;
    var tag = (t && t.tagName) || "";
    /* nei campi di testo l'undo resta quello nativo */
    if(tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" ||
       (t && t.isContentEditable)) return;
    var modal = document.querySelector("#modalBack");
    if(modal && !modal.hidden) return;
    e.preventDefault();
    e.stopPropagation();
    if(key === "y" || e.shiftKey) doUndo(currentSection(), true);
    else doUndo(currentSection(), false);
  }, true);
  /* intercetta save() più esterno: ogni salvataggio è un'azione */
  if(typeof save === "function"){
    var innerSave = save;
    save = function(){
      try{ capture(); }catch(e){}
      return innerSave.apply(this, arguments);
    };
  }
  resetBaseline();
  updateButtons();
  setInterval(updateButtons, 2500);
})();
