
"use strict";
/* ================= UI + finestre staccabili (1.3.1: anti-eco) =================
   Ogni pannello può vivere in una finestra separata (#panel=mappa|schede|
   dadi|iniziativa|mostri|sessione): nativa in Tauri (guscio Rust),
   popup nel browser. Le finestre condividono lo stesso stato: ogni
   salvataggio viene trasmesso alle altre (BroadcastChannel + evento
   storage, relay-ati dal guscio tra le webview native) e applicato
   senza eco. La vista giocatori resta sola lettura e separata. */
(function(){
  if(window.__BRACIERE_PLAYER_MODE__) return;
  var PANELS = { mappa:"Mappa", schede:"Schede personaggio", dadi:"Dadi",
                 iniziativa:"Iniziativa", mostri:"Mostri e incontri",
                 sessione:"Sessione e iniziativa", incantesimi:"Compendio incantesimi",
                 diario:"Diario e generatori", guida:"Guida del DM",
                 invito:"Invito partita", orologio:"Orologio di mondo" };
  var panelMode = window.__BRACIERE_PANEL_MODE__ || null;
  var originId = "w" + Math.random().toString(36).slice(2) + Date.now().toString(36);
  var UI_KEY = "braciere-ui-v1";

  /* --- preferenze UI locali (larghezza/collasso pannello) --- */
  /* mapBars: barre mappa richiudibili (strumenti/pedine/pedina),
     default aperte = aspetto familiare 4.3. */
  var ui = { sideW: 400, collapsed: false,
             mapBars: { strumenti:false, pedine:false, pedina:false } };
  function readMapBars(raw){
    var bars = { strumenti:false, pedine:false, pedina:false };
    if(raw && typeof raw === "object")
      Object.keys(bars).forEach(function(k){ bars[k] = raw[k] === true; });
    return bars;
  }
  try{ var rawUi = JSON.parse(window.localStorage.getItem(UI_KEY) || "null");
       if(rawUi){ ui.sideW = Math.min(640, Math.max(300, +rawUi.sideW || 400));
                  ui.collapsed = !!rawUi.collapsed;
                  ui.mapBars = readMapBars(rawUi.mapBars); } }catch(e){}
  function applyUi(){
    document.documentElement.style.setProperty("--side-w", ui.sideW + "px");
    var sp = document.querySelector("#sideSplitter");
    if(sp) sp.setAttribute("aria-valuenow", String(Math.round(ui.sideW)));
    document.body.classList.toggle("side-collapsed", ui.collapsed && !panelMode);
    var t = document.querySelector("#sideToggleBtn");
    if(t) t.setAttribute("aria-pressed", ui.collapsed ? "false" : "true");
    applyMapBars();
  }
  /* Barre mappa richiudibili: stessa logica toggle del pannello
     laterale (▾/▸ come orologio/campagna), aria-expanded, mappa
     ridisegnata a spazio cambiato. */
  var MAP_BARS = { strumenti:".map-toolbar", pedine:".token-bar",
                   pedina:".token-quick" };
  var MAP_BAR_LABELS = { strumenti:"la barra strumenti della mappa",
    pedine:"la barra Pedine", pedina:"la barra Pedina selezionata" };
  function applyMapBars(){
    Object.keys(MAP_BARS).forEach(function(k){
      var bar = document.querySelector(MAP_BARS[k]);
      var btn = document.querySelector(
        '[data-map-bar-toggle="' + k + '"]');
      var chiusa = !!(ui.mapBars && ui.mapBars[k]);
      if(bar) bar.classList.toggle("barra-chiusa", chiusa);
      if(btn){
        btn.textContent = chiusa ? "▸" : "▾";
        btn.setAttribute("aria-expanded", chiusa ? "false" : "true");
        btn.setAttribute("aria-label",
          (chiusa ? "Riapri " : "Richiudi ") + MAP_BAR_LABELS[k]);
        btn.title = chiusa
          ? "Riapri " + MAP_BAR_LABELS[k]
          : "Richiudi la barra per dare più spazio alla mappa";
      }
    });
  }
  function saveUi(){ try{ window.localStorage.setItem(UI_KEY, JSON.stringify(ui)); }catch(e){} }
  applyUi();
  function afterSideToggle(){
    requestAnimationFrame(function(){
      if(typeof refreshVisibleSection === "function")
        refreshVisibleSection(currentTabName);
      if(typeof view !== "undefined" && view.fitted && view.userMoved){
        if(typeof clampView === "function") clampView();
        if(typeof scheduleDrawMap === "function") scheduleDrawMap();
      }else if(typeof fitView === "function") fitView();
    });
  }
  var toggle = document.querySelector("#sideToggleBtn");
  if(toggle) toggle.addEventListener("click", function(){
    ui.collapsed = !ui.collapsed; applyUi(); saveUi();
    afterSideToggle();
  });
  var collapse = document.querySelector("#sideCollapseBtn");
  if(collapse) collapse.addEventListener("click", function(){
    ui.collapsed = true; applyUi(); saveUi();
    afterSideToggle();
  });
  document.querySelectorAll("[data-map-bar-toggle]").forEach(function(btn){
    btn.addEventListener("click", function(){
      var k = btn.getAttribute("data-map-bar-toggle");
      if(!ui.mapBars) ui.mapBars = readMapBars(null);
      ui.mapBars[k] = !ui.mapBars[k];
      applyUi(); saveUi();
      afterSideToggle(); /* viewport cambiato: ridisegna/clampa */
    });
  });

  /* --- splitter ridimensionabile --- */
  var splitter = document.querySelector("#sideSplitter");
  if(splitter){
    splitter.addEventListener("pointerdown", function(e){
      e.preventDefault();
      splitter.classList.add("dragging");
      try{ splitter.setPointerCapture(e.pointerId); }catch(err){}
      var startX = e.clientX, startW = ui.sideW;
      function move(ev){
        ui.sideW = Math.min(640, Math.max(300, startW - (ev.clientX - startX)));
        applyUi();
        if(typeof scheduleDrawMap === "function") scheduleDrawMap();
      }
      function up(){
        splitter.classList.remove("dragging");
        splitter.removeEventListener("pointermove", move);
        splitter.removeEventListener("pointerup", up);
        splitter.removeEventListener("pointercancel", up);
        saveUi();
        if(typeof scheduleDrawMap === "function") scheduleDrawMap();
      }
      splitter.addEventListener("pointermove", move);
      splitter.addEventListener("pointerup", up);
      splitter.addEventListener("pointercancel", up);
    });
    splitter.addEventListener("dblclick", function(){
      ui.sideW = 400; applyUi(); saveUi();
      if(typeof scheduleDrawMap === "function") scheduleDrawMap();
    });
    splitter.addEventListener("keydown", function(e){
      var step = e.shiftKey ? 50 : 16, next = null;
      if(e.key === "ArrowLeft") next = ui.sideW + step;
      else if(e.key === "ArrowRight") next = ui.sideW - step;
      else if(e.key === "PageUp") next = ui.sideW + 50;
      else if(e.key === "PageDown") next = ui.sideW - 50;
      else if(e.key === "Home") next = 300;
      else if(e.key === "End") next = 640;
      if(next == null) return;
      e.preventDefault();
      ui.sideW = Math.min(640, Math.max(300, next));
      applyUi(); saveUi();
      if(typeof scheduleDrawMap === "function") scheduleDrawMap();
    });
  }

  /* --- apertura finestre staccate --- */
  function currentTab(){
    var b = document.querySelector("[data-tab-btn][aria-selected='true']") ||
      document.querySelector("[data-tab-btn][aria-pressed='true']");
    return b ? b.getAttribute("data-tab-btn") : "schede";
  }
  var lastDetach = {};
  function detach(panel){
    if(!PANELS[panel]){
      if(typeof showGlobalToast === "function")
        showGlobalToast(panel === "archivio"
          ? "L'Archivio non si stacca: resta nella finestra principale."
          : "Questo pannello non può essere staccato.", true);
      return;
    }
    var now = Date.now();
    if(lastDetach[panel] && now - lastDetach[panel] < 1000){
      /* Doppio stacco ravvicinato: la finestra esiste già e viene
         riportata in primo piano dal window.open con lo stesso nome. */
      if(typeof showGlobalToast === "function")
        showGlobalToast("La finestra «" + PANELS[panel] + "» è già aperta: la riporto in primo piano.");
    }
    lastDetach[panel] = now;
    if(typeof save === "function") save(); /* stato fresco per la nuova finestra */
    var url = "#panel=" + panel; /* stessa pagina, pannello staccato */
    /* 1.5.1: Dadi compatta di default (editor colori chiuso);
       ingrandibile a mano, e aprendolo cresce da sola */
    var sizes = { mappa:"width=1280,height=820", schede:"width=560,height=860",
                  dadi:"width=520,height=780", iniziativa:"width=560,height=760",
                  mostri:"width=620,height=860", sessione:"width=620,height=860",
                  incantesimi:"width=620,height=860", diario:"width=620,height=860",
                  guida:"width=620,height=860", invito:"width=760,height=940",
                  orologio:"width=520,height=420" };
    /* 3.0.0: desktop usa il comando nativo diretto (una finestra per
       pannello, le altre restano aperte); window.open su WebView2
       poteva sostituire/chiudere finestre esistenti. */
    if(window.__TAURI__ && window.__TAURI__.core &&
       typeof tauriInvoke === "function"){
      tauriInvoke("open_panel_window", { panel: panel }).catch(function(e){
        if(typeof showGlobalToast === "function")
          showGlobalToast("Impossibile aprire la finestra «" +
            PANELS[panel] + "»: " + (e && e.message ? e.message : e), true);
      });
      return true;
    }
    var win = null;
    try{ win = window.open(url, "braciere-panel-" + panel, sizes[panel] || "width=900,height=800"); }catch(e){}
    if(win && win.focus) try{ win.focus(); }catch(e){}
    if(!win && !(window.__TAURI__ && window.__TAURI__.core)){
      if(typeof showGlobalToast === "function")
        showGlobalToast("La finestra staccata è stata bloccata dal browser: consenti le popup per Braciere.", true);
      else if(typeof setArchStatus === "function")
        setArchStatus("La finestra staccata è stata bloccata dal browser: consenti le popup per Braciere.", true);
    }
    return !!win;
  }
  window.__braciereDetach = detach;
  document.addEventListener("click", function(e){
    /* Tasto destro/centrale: mai staccare finestre (alcune webview
       emettono click anche per pulsanti non primari). */
    if(e.button != null && e.button !== 0) return;
    var b = e.target.closest && e.target.closest("[data-detach]");
    if(b){ detach(b.getAttribute("data-detach")); return; }
    if(e.target.closest && e.target.closest("#detachSideBtn"))
      detach(document.body.getAttribute("data-view") === "iniziativa"
        ? "iniziativa" : currentTab());
  });

  /* --- modalità pannello staccato --- */
  if(panelMode){
    document.title = "Braciere — " + PANELS[panelMode];
    var head = document.querySelector("#panelHeadTitle");
    if(head) head.textContent = "Braciere — " + PANELS[panelMode];
    if(panelMode !== "mappa"){
      var tab = ["iniziativa","invito","orologio"].indexOf(panelMode) >= 0
        ? "sessione" : panelMode;
      /* data-view coerente col pannello: con il default "mappa" il
         layout mobile (finestra stretta) nascondeva il pannello
         laterale e la finestra staccata restava vuota. */
      document.body.setAttribute("data-view", tab);
      if(panelMode === "iniziativa")
        document.body.classList.add("initiative-focus");
      if(typeof setTab === "function" && currentTab() !== tab) setTab(tab);
    }else{
      document.body.setAttribute("data-view", "mappa");
      requestAnimationFrame(function(){
        if(typeof fitView === "function") fitView();
      });
    }
  }

  /* --- sincronizzazione bidirezionale dello stato --- */
  var channel = null;
  try{ if(typeof BroadcastChannel !== "undefined")
         channel = new BroadcastChannel("braciere-pannelli"); }catch(e){ channel = null; }
  var lastSent = null, lastApplied = null, pendingRemote = null, applying = false;
  var syncErrorWarnedAt = 0;
  function syncErrorToast(msg){
    if(Date.now() - syncErrorWarnedAt < 15000) return;
    syncErrorWarnedAt = Date.now();
    if(typeof showGlobalToast === "function") showGlobalToast(msg, true);
  }
  var revision = 0;
  var lastRevByOrigin = {};

  function stateJSON(){ try{ return JSON.stringify(state); }catch(e){ return null; } }
  var stateDirty = true;      /* modifiche locali da trasmettere */
  var savePending = false;    /* save() in debounce, non ancora su disco */
  var localSaveCounter = 0;   /* salvataggi locali (invalidano i pending) */
  var broadcastTicks = 0;
  var lastBroadcastAt = 0;
  var pendingBroadcastForce = false;
  var remoteTokenAt = 0;
  function setSyncPendingFlag(){
    window.__braciereSyncPending = !!pendingRemote;
  }
  function broadcast(force){
    /* Ottimizzazione: niente JSON.stringify dell'intero stato ogni
       secondo a vuoto. Si trasmette se c'è una modifica segnalata da
       save(), o come controllo di sicurezza ogni ~15s (mutazioni
       senza save). Durante il drag di una pedina viaggia solo la sua
       posizione (messaggio leggero); lo stato completo parte al
       rilascio. Pan/pinch non cambiano lo stato: niente trasmissioni.
       Nebbia/editor trasmettono al massimo ogni 2,5s. */
    broadcastTicks++;
    var dragKind = window.__braciereMapDragKind;
    if(dragKind === "token" || dragKind === "pan" || dragKind === "pinch"){
      if(force) pendingBroadcastForce = true;
      return;
    }
    if(dragKind && !force && Date.now() - lastBroadcastAt < 2500) return;
    if(dragKind && force){
      pendingBroadcastForce = true;
      return;
    }
    var safetyOnly = !force && !stateDirty;
    if(safetyOnly && (pendingRemote ||
        Date.now() - remoteTokenAt < 3000)) return;
    if(safetyOnly && broadcastTicks % 15 !== 0) return;
    var json = stateJSON();
    if(!json) return;
    stateDirty = false;
    lastBroadcastAt = Date.now();
    if(json === lastSent) return;
    revision++;
    if(channel){ try{ channel.postMessage(
      { type:"state", origin:originId, json:json, rev:revision,
        at:Date.now() }); }
      catch(e){
        /* non segnare come inviato: il prossimo giro riprova */
        stateDirty = true;
        syncErrorToast("Sincronizzazione tra finestre non riuscita: le finestre staccate potrebbero non essere aggiornate.");
        return;
      } }
    lastSent = json; lastApplied = json;
  }
  /* ogni save() trasmette alle altre finestre (dopo il debounce interno) */
  if(typeof save === "function"){
    var originalSave = save;
    var savePendingTimer = null;
    save = function(){
      stateDirty = true; localSaveCounter++; savePending = true;
      clearTimeout(savePendingTimer);
      savePendingTimer = setTimeout(function(){ savePending = false; }, 300);
      originalSave();
      setTimeout(function(){ broadcast(); }, 240);
      if(window.__braciereAutosaveUi && state.autosaveOn !== false) window.__braciereAutosaveUi("saving");
    };
  }
  /* copre mutazioni non ancora salvate (pennellate, editor) */
  setInterval(function(){ broadcast(); }, 1000);

  function editableFocused(){
    var a = document.activeElement;
    return a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) &&
           a.type !== "checkbox";
  }
  var pendingPreserve = null, pendingRetryTimer = null;
  var pendingSaveCounter = null;
  var pendingOrigin = null, pendingRev = null;
  /* Uno stato accodato (drag/tiro/campo in modifica) è più vecchio di
     qualsiasi salvataggio locale successivo: applicarlo dopo
     revertirebbe il lavoro locale (es. iniziativa appena tirata nella
     finestra staccata azzerata dalla risposta pre-tiro). In quel caso
     si scarta, si trasmette lo stato locale e si richiede un resync:
     vince l'ultimo che ha scritto, come nel resto della sync. */
  function pendingIsStale(){
    return pendingSaveCounter !== null &&
           localSaveCounter !== pendingSaveCounter;
  }
  function dropStalePending(){
    pendingRemote = null; pendingPreserve = null; pendingSaveCounter = null;
    pendingOrigin = null; pendingRev = null;
    setSyncPendingFlag();
    broadcast(true);
    if(channel) setTimeout(function(){
      try{ channel.postMessage({ type:"request-state", origin:originId }); }catch(e){}
    }, 700);
  }
  function remoteMustWait(){
    /* Mai sostituire lo stato a metà gesto: drag su mappa (pedina,
       pan, nebbia, editor), tiro di dadi in corso o campo in
       modifica. L'aggiornamento si accoda e si applica dopo. */
    if(window.__braciereMapDragActive) return true;
    if(typeof Dice3D !== "undefined" && Dice3D.rolling && Dice3D.rolling())
      return true;
    var modal = document.querySelector("#modalBack");
    if(modal && !modal.hidden) return true;
    return editableFocused();
  }
  function takePending(){
    var taken = { json:pendingRemote, preserve:pendingPreserve,
                  origin:pendingOrigin, rev:pendingRev };
    pendingRemote = null; pendingPreserve = null; pendingSaveCounter = null;
    pendingOrigin = null; pendingRev = null;
    setSyncPendingFlag();
    return taken;
  }
  /* pending superato da uno stato più nuovo della stessa origine */
  function pendingSuperseded(){
    return pendingOrigin && pendingRev != null &&
      lastRevByOrigin[pendingOrigin] != null &&
      pendingRev < lastRevByOrigin[pendingOrigin];
  }
  function queuePendingRetry(){
    if(pendingRetryTimer) return;
    pendingRetryTimer = setTimeout(function(){
      pendingRetryTimer = null;
      if(pendingRemote && (pendingIsStale() || pendingSuperseded()))
        dropStalePending();
      else if(pendingRemote && !remoteMustWait()){
        var taken = takePending();
        applyRemote(taken.json, taken.origin, taken.rev, taken.preserve);
      }else if(pendingRemote) queuePendingRetry();
    }, 600);
  }
  /* A drag finito: applica l'eventuale stato accodato preservando la
     posizione finale della pedina appena rilasciata, poi trasmette
     lo stato unito. Senza pending, trasmette ciò che il drag aveva
     rimandato (stato completo finale / richiesta di resync). */
  window.__braciereFlushPendingRemote = function(preserve){
    if(preserve) pendingPreserve = preserve;
    if(pendingRemote){
      if(pendingIsStale() || pendingSuperseded()){ dropStalePending(); return; }
      if(remoteMustWait()){ queuePendingRetry(); return; }
      var taken = takePending();
      pendingBroadcastForce = false;
      setTimeout(function(){
        applyRemote(taken.json, taken.origin, taken.rev, taken.preserve);
        broadcast(true);
      }, 30);
      return;
    }
    if(pendingBroadcastForce || stateDirty){
      pendingBroadcastForce = false;
      broadcast(true);
    }
  };
  function applyRemote(json, origin, rev, preserve, forceApply){
    if(!json || applying) return;
    if(origin && rev != null){
      /* < e non <=: la revisione del pending è già registrata alla
         ricezione; riapplicarla deve passare (il dedupe semantico
         sotto scarta i veri duplicati) */
      if(lastRevByOrigin[origin] != null && rev < lastRevByOrigin[origin]) return;
      lastRevByOrigin[origin] = rev;
    }
    if(!forceApply && remoteMustWait()){
      /* conserva origine/revisione: all'applicazione si ricontrolla
         che non sia stato superato da uno stato più nuovo */
      if(pendingOrigin && origin === pendingOrigin &&
         pendingRev != null && rev != null && rev < pendingRev) return;
      pendingRemote = json; pendingSaveCounter = localSaveCounter;
      pendingOrigin = origin || null; pendingRev = rev != null ? rev : null;
      if(preserve) pendingPreserve = preserve;
      setSyncPendingFlag();
      queuePendingRetry(); return;
    }
    /* applicazione diretta di uno stato più nuovo: il pending vecchio
       della stessa origine non deve più essere applicato dopo */
    if(pendingRemote && origin && origin === pendingOrigin &&
       rev != null && pendingRev != null && rev > pendingRev){
      pendingRemote = null; pendingPreserve = null;
      pendingSaveCounter = null; pendingOrigin = null; pendingRev = null;
      setSyncPendingFlag();
    }
    applying = true;
    try{
      var parsed = JSON.parse(json);
      /* mai sostituire la campagna con un default: serve un oggetto
         con personaggi, come per i file campagna */
      if(!parsed || typeof parsed !== "object" || Array.isArray(parsed) ||
         !Array.isArray(parsed.characters) || !parsed.characters.length){
        syncErrorToast("Aggiornamento da un'altra finestra ignorato: stato non valido, la campagna resta com'è.");
        return;
      }
      delete parsed.__origin; delete parsed.__rev;
      var next = sanitizeState(parsed);
      var mergedDiffers = false;
      if(preserve && preserve.id){
        var plist = preserve.kind === "creature" ? next.creatures : next.characters;
        var pc = (plist || []).filter(function(x){ return x.id === preserve.id; })[0];
        if(pc && pc.token){
          mergedDiffers = pc.token.x !== preserve.x || pc.token.y !== preserve.y;
          if(typeof window.__braciereSetTokenPos === "function")
            window.__braciereSetTokenPos(pc, preserve.x, preserve.y, true);
          else { pc.token.x = preserve.x; pc.token.y = preserve.y; }
        }
      }
      var nextJSON = JSON.stringify(next);
      /* Dedupe semantico: stato identico a quello locale (eco, meta
         __origin/__rev diversi, sanificazione) = niente render,
         niente save, niente eco di ritorno. */
      if(nextJSON === stateJSON()){
        lastApplied = json; lastSent = nextJSON;
        stateDirty = mergedDiffers;
        if(!mergedDiffers && typeof lastLocalWrittenJSON !== "undefined")
          lastLocalWrittenJSON = nextJSON;
        if(mergedDiffers && typeof save === "function") save();
        return;
      }
      state = next;
      stateDirty = mergedDiffers;
      lastApplied = json;
      /* Se il merge ha cambiato la pedina rispetto allo stato remoto,
         la copia su disco è ancora quella vecchia: non segnare lo
         stato unito come già scritto, o al ricarico la pedina
         tornerebbe indietro. */
      if(!mergedDiffers && typeof lastLocalWrittenJSON !== "undefined")
        lastLocalWrittenJSON = nextJSON;
      /* lastSent = stato sanificato locale: così l'intervallo di
         broadcast non rimanda indietro un eco dello stato appena
         ricevuto (eco che poteva revertire una modifica concorrente,
         es. un Danno appena applicato nel pannello staccato) */
      lastSent = stateJSON();
      if(typeof selectedTokenRef !== "undefined"){
        var keepList = selectedTokenRef.kind === "creature"
          ? state.creatures : state.characters;
        if(!(keepList || []).some(function(x){
             return x.id === selectedTokenRef.id; }))
          selectedTokenRef = { kind:"char", id:state.selectedId };
      }
      if(typeof fogCache !== "undefined") fogCache.key = "";
      if(typeof campaignDirty !== "undefined" &&
         typeof lastSavedJSON !== "undefined" && lastSavedJSON !== null)
        campaignDirty = nextJSON !== lastSavedJSON;
      var done = function(){
        if(typeof buildDiceIfStale === "function" &&
           typeof isShown === "function" && isShown(document.querySelector("#tab-dadi")))
          buildDiceIfStale();
        if(typeof refreshAll === "function") refreshAll();
        if(typeof renderTokenQuick === "function") renderTokenQuick();
        if(panelMode === "mappa" && typeof fitView === "function"){
          if(typeof view !== "undefined" && view.userMoved && typeof drawMap === "function") drawMap();
          else fitView();
        }
        /* ultimo tiro arrivato da un'altra finestra */
        var h = state.history && state.history[0];
        if(h){
          var lr = document.querySelector("#lastRoll");
          if(lr){ lr.hidden = false;
            document.querySelector("#lastRollN").textContent = h.total;
            document.querySelector("#lastRollL").textContent = h.name || h.label; }
          var rl = document.querySelector("#rollLabel");
          if(rl) rl.innerHTML = esc(h.label) + " — <b>" + h.total + "</b>";
          var rd = document.querySelector("#rollDetail");
          if(rd) rd.textContent = h.formula + "  ·  " + h.detail;
        }
        var at = document.querySelector("#autosaveToggle");
        if(at) at.checked = state.autosaveOn !== false;
        dcRenderList();
        if(window.__braciereRenderSpells) window.__braciereRenderSpells();
        if(window.__braciereRenderNpcs) window.__braciereRenderNpcs();
        if(window.__braciereRenderHandouts) window.__braciereRenderHandouts();
        if(window.__braciereRenderClock) window.__braciereRenderClock();
        if(window.__braciereRenderFactions) window.__braciereRenderFactions();
        if(window.__braciereRenderLoot) window.__braciereRenderLoot();
        if(window.__braciereRenderEffects) window.__braciereRenderEffects();
        /* undo per sezione: lo stato remoto diventa la nuova base,
           niente eco e redo invalidato (l'undo altrui arriva già
           riflesso nello stato applicato) */
        if(window.__braciereUndoBaseline) window.__braciereUndoBaseline();
      };
      if(typeof loadMapImage === "function") loadMapImage(done); else done();
      if(typeof publishPlayerSnapshot === "function") publishPlayerSnapshot();
      if(mergedDiffers && typeof save === "function") save();
    }catch(e){
      syncErrorToast("Aggiornamento da un'altra finestra non applicato: ricarico la vista dallo stato locale.");
      try{ if(typeof refreshAll === "function") refreshAll(); }catch(e2){}
    }finally{ applying = false; }
  }
  document.addEventListener("focusout", function(){
    if(pendingRemote && (pendingIsStale() || pendingSuperseded()))
      dropStalePending();
    else if(pendingRemote && !remoteMustWait()){
      var taken = takePending();
      setTimeout(function(){
        applyRemote(taken.json, taken.origin, taken.rev, taken.preserve);
      }, 60);
    }else if(pendingRemote) queuePendingRetry();
  });
  /* --- sync leggera della pedina trascinata ---
     Durante un drag lungo viaggia solo {kind,id,x,y} (throttle 50ms),
     mai lo stato completo con mappa fotografica: le altre finestre
     vedono la pedina muoversi senza jank né eco che la riporti
     indietro. Lo stato completo parte una volta sola al rilascio. */
  var tokenSendTimer = null, tokenSendLatest = null, tokenSendAt = 0;
  window.__braciereTokenMoved = function(kind, id, x, y, final){
    if(!channel) return;
    tokenSendLatest = { type:"token-drag", origin:originId, kind:kind,
                        id:id, x:x, y:y, selectedId:state.selectedId };
    function send(){
      tokenSendTimer = null; tokenSendAt = Date.now();
      if(!tokenSendLatest) return;
      try{ channel.postMessage(tokenSendLatest); }catch(e){}
      tokenSendLatest = null;
    }
    if(final){
      clearTimeout(tokenSendTimer);
      send();
    }else if(!tokenSendTimer){
      var wait = 50 - (Date.now() - tokenSendAt);
      if(wait <= 0) send();
      else tokenSendTimer = setTimeout(send, wait);
    }
  };
  function applyRemoteToken(d){
    /* 2.1.0: se sto trascinando IO questa pedina, la posizione
       remota (altra finestra sullo stesso token) non la strappa:
       vince il gesto locale, al rilascio lo stato completo allinea
       tutti. Niente jitter avanti/indietro. */
    var localDrag = window.__braciereTokenDrag;
    if(localDrag && localDrag.kind === d.kind && localDrag.id === d.id) return;
    var list = d.kind === "creature" ? state.creatures : state.characters;
    var ent = (list || []).filter(function(x){ return x.id === d.id; })[0];
    if(!ent || !ent.token) return;
    var w = state.map && state.map.w ? state.map.w : 1600;
    var h = state.map && state.map.h ? state.map.h : 1120;
    var rx = Math.min(Math.max(24, w - 24), Math.max(24, +d.x || 0));
    var ry = Math.min(Math.max(24, h - 24), Math.max(24, +d.y || 0));
    if(typeof window.__braciereSetTokenPos === "function")
      window.__braciereSetTokenPos(ent, rx, ry, true);
    else { ent.token.x = rx; ent.token.y = ry; }
    remoteTokenAt = Date.now();
    window.__braciereRemoteTokenAt = remoteTokenAt;
    if(pendingRemote)
      pendingPreserve = { kind:d.kind, id:d.id,
                          x:ent.token.x, y:ent.token.y };
    var selectionChanged = false;
    /* durante un drag locale la selezione non cambia sotto le dita */
    if(!localDrag && d.kind === "char" && d.selectedId &&
       state.selectedId !== d.selectedId && !editableFocused()){
      state.selectedId = d.selectedId;
      selectionChanged = true;
    }
    if(!localDrag && typeof selectedTokenRef !== "undefined")
      selectedTokenRef = { kind:d.kind, id:d.id };
    if(selectionChanged){
      if(typeof renderSheet === "function") renderSheet();
      if(typeof renderTokens === "function") renderTokens();
    }else{
      if(typeof positionTokens === "function") positionTokens();
    }
    if(typeof renderTokenQuick === "function") renderTokenQuick();
  }
  if(channel) channel.onmessage = function(e){
    var d = e.data || {};
    if(d.origin === originId) return;
    if(d.type === "state") applyRemote(d.json, d.origin, d.rev);
    else if(d.type === "token-drag") applyRemoteToken(d);
    else if(d.type === "request-state"){
      lastSent = null; broadcast(true);
    }
  };
  if(panelMode && channel) [350, 1600].forEach(function(ms){
    setTimeout(function(){
      try{ channel.postMessage({ type:"request-state", origin:originId }); }catch(e){}
    }, ms);
  });
  if(panelMode === "mappa"){
    [300,900,1800].forEach(function(ms){ setTimeout(function(){
      if(typeof view !== "undefined" && !view.userMoved && typeof fitView === "function") fitView();
    }, ms); });
  }
  /* Ogni scrittura locale dello stato porta origine e revisione: il
     polling di sicurezza (per i gusci dove BroadcastChannel ed eventi
     storage non attraversano le webview) applica solo gli stati scritti
     da ALTRE finestre, mai i propri — altrimenti un tiro appena finito
     verrebbe sovrascritto dallo stato salvato un istante prima. */
  try{
    /* rimuove la chiave spazzatura «setItem» creata dalle versioni
       precedenti assegnando direttamente a localStorage */
    try{ if(window.localStorage.getItem("setItem") !== null &&
            String(window.localStorage.getItem("setItem")).indexOf("function") === 0)
           window.localStorage.removeItem("setItem"); }catch(e){}
    var origSetItem = window.localStorage.setItem.bind(window.localStorage);
    var wrappedSetItem = function(key, value){
      if(key === STORE_KEY){
        try{
          var obj = JSON.parse(value);
          obj.__origin = originId; obj.__rev = ++revision;
          value = JSON.stringify(obj);
        }catch(e){}
      }
      return origSetItem(key, value);
    };
    /* defineProperty: assegnare a localStorage.setItem crea una chiave
       omonima invece di sostituire il metodo */
    Object.defineProperty(window.localStorage, "setItem",
      { value:wrappedSetItem, configurable:true, writable:true });
  }catch(e){}
  try{ lastApplied = window.localStorage.getItem(STORE_KEY) || ""; }catch(e){}
  setInterval(function(){
    try{
      var raw = window.localStorage.getItem(STORE_KEY);
      if(!raw || raw === lastApplied) return;
      var obj = JSON.parse(raw);
      if(obj && obj.__origin === originId){ lastApplied = raw; return; }
      applyRemote(raw, obj && obj.__origin, obj && obj.__rev);
    }catch(e){
      syncErrorToast("Sincronizzazione tra finestre non riuscita: stato condiviso illeggibile.");
    }
  }, (window.__TAURI__ && window.__TAURI__.core) ? 1500 : 5000);
  window.addEventListener("storage", function(e){
    if(e.key === STORE_KEY && e.newValue){
      var meta = null;
      try{ meta = JSON.parse(e.newValue); }catch(err){}
      if(meta && meta.__origin === originId) return;
      applyRemote(e.newValue, meta && meta.__origin, meta && meta.__rev);
    }
    if(e.key === UI_KEY && e.newValue && !panelMode){
      try{ var u = JSON.parse(e.newValue);
           ui.sideW = Math.min(640, Math.max(300, +u.sideW || 400));
           ui.collapsed = !!u.collapsed;
           ui.mapBars = readMapBars(u.mapBars); applyUi();
           if(typeof refreshVisibleSection === "function")
             refreshVisibleSection(currentTabName);
           if(typeof scheduleDrawMap === "function") scheduleDrawMap();
      }catch(err){}
    }
  });

  /* --- autosave: fiamma indicatore + toggle + flush chiusura ---
     La fiamma ha dimensione fissa: cambia solo stato/tooltip, mai
     larghezza o layout della topbar. */
  var autosaveLbl = document.querySelector("#autosaveLbl");
  function autosaveUi(status){
    if(!autosaveLbl) return;
    var sr = autosaveLbl.querySelector(".save-sr");
    var label;
    autosaveLbl.classList.remove("saving", "saved", "error", "off");
    if(state.autosaveOn === false || status === "off"){
      autosaveLbl.classList.add("off");
      label = "Salvataggio automatico spento";
    }else if(status === "saving"){
      autosaveLbl.classList.add("saving");
      label = "Salvataggio in corso…";
    }else if(status === "error"){
      autosaveLbl.classList.add("error");
      label = "Salvataggio automatico non riuscito";
    }else if(status === "saved"){
      var now = new Date();
      autosaveLbl.dataset.lastSaved =
        String(now.getHours()).padStart(2,"0") + ":" +
        String(now.getMinutes()).padStart(2,"0") + ":" +
        String(now.getSeconds()).padStart(2,"0");
      autosaveLbl.classList.add("saved");
      label = "Ultimo salvataggio: " + autosaveLbl.dataset.lastSaved;
    }else{
      label = autosaveLbl.dataset.lastSaved
        ? "Ultimo salvataggio: " + autosaveLbl.dataset.lastSaved
        : "Salvataggio automatico attivo";
      if(autosaveLbl.dataset.lastSaved)
        autosaveLbl.classList.add("saved");
    }
    if(sr) sr.textContent = label;
    autosaveLbl.setAttribute("aria-label", label +
      ". Apri Campagne e backup");
    autosaveLbl.title = label +
      (autosaveLbl.dataset.backupDetail
        ? " · " + autosaveLbl.dataset.backupDetail : "") +
      " · clicca per Campagne e backup";
  }
  window.__braciereAutosaveUi = autosaveUi;
  var autosaveToggle = document.querySelector("#autosaveToggle");
  if(autosaveToggle){
    autosaveToggle.checked = state.autosaveOn !== false;
    autosaveToggle.addEventListener("change", function(){
      state.autosaveOn = autosaveToggle.checked;
      save(); autosaveUi(state.autosaveOn ? "ready" : "off");
      if(state.autosaveOn && typeof scheduleTauriAutosave === "function")
        scheduleTauriAutosave();
    });
  }
  autosaveUi("ready");
  setInterval(function(){
    if(state.autosaveOn !== false &&
       typeof scheduleTauriAutosave === "function") scheduleTauriAutosave();
  }, 30000);
  window.addEventListener("beforeunload", function(){
    /* Prima il merge di uno stato accodato (con pedina preservata),
       poi scrivi solo modifiche locali non ancora trasmesse: chiudere
       una finestra staccata con stato vecchio non deve sovrascrivere
       il lavoro più recente delle altre finestre. */
    try{
      if(pendingRemote){
        if(pendingIsStale()){
          pendingRemote = null; pendingPreserve = null;
          pendingSaveCounter = null; setSyncPendingFlag();
        }else{
          var taken = takePending();
          applyRemote(taken.json, taken.origin, taken.rev, taken.preserve, true);
        }
      }
      if(stateDirty || savePending){
        var json = stateJSON();
        if(json) window.localStorage.setItem(STORE_KEY, json);
      }
    }catch(e){}
  });

  /* --- editor finiture dadi personalizzate --- */
  var dcEditingId = null;
  function dcDraft(){
    return {
      id: dcEditingId || "draft",
      name: (document.querySelector("#dcName").value.trim() || "Finitura mia").slice(0,40),
      base: document.querySelector("#dcBase").value,
      ink: document.querySelector("#dcInk").value,
      edge: document.querySelector("#dcEdge").value,
      effect: document.querySelector("#dcEffect").value,
      opacity: (+document.querySelector("#dcOpacity").value) / 100,
      intensity: (+document.querySelector("#dcIntensity").value) / 100
    };
  }
  function dcLuminance(hex){
    var n = parseInt(hex.slice(1), 16);
    var rgb = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(function(v){
      v = v / 255;
      return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4);
    });
    return .2126 * rgb[0] + .7152 * rgb[1] + .0722 * rgb[2];
  }
  function dcPreview(){
    document.querySelector("#dcOpacityVal").textContent =
      document.querySelector("#dcOpacity").value + "%";
    document.querySelector("#dcIntensityVal").textContent =
      document.querySelector("#dcIntensity").value + "%";
    [["#dcBase","#dcBaseHex"],["#dcInk","#dcInkHex"],["#dcEdge","#dcEdgeHex"]]
      .forEach(function(pair){
        var hexEl = document.querySelector(pair[1]);
        if(hexEl && document.activeElement !== hexEl)
          hexEl.value = document.querySelector(pair[0]).value.toUpperCase();
      });
    var d = dcDraft();
    var l1 = dcLuminance(d.base), l2 = dcLuminance(d.ink);
    var ratio = (Math.max(l1, l2) + .05) / (Math.min(l1, l2) + .05);
    var warn = document.querySelector("#dcWarn");
    if(warn) warn.classList.toggle("show", ratio < 3);
    if(typeof Dice3D !== "undefined"){
      if(Dice3D.ensure) Dice3D.ensure();
      Dice3D.setCustomFinish(d);
      if(!Dice3D.rolling()){
        Dice3D.idle();
        if(Dice3D.setPreviewSpin) Dice3D.setPreviewSpin(true);
      }
    }
  }
  function dcRenderList(){
    if(typeof isShown === "function" &&
       !isShown(document.querySelector("#tab-dadi"))) return;
    var list = document.querySelector("#dcList");
    if(!list) return;
    var customs = state.diceCustom || [];
    list.innerHTML = customs.length ? customs.map(function(d){
      return '<div class="custom-row"><span class="sw" style="background:' +
        esc(d.base) + '"></span><span class="nm">' + esc(d.name) + '</span>' +
        '<button type="button" class="btn small" data-dc-apply="' + esc(d.id) + '">Usa</button>' +
        '<button type="button" class="btn small" data-dc-edit="' + esc(d.id) + '">Modifica</button>' +
        '<button type="button" class="btn small danger" data-dc-del="' + esc(d.id) + '">Elimina</button></div>';
    }).join("") : '<p class="dice-hint" style="margin:0">Nessuna finitura personalizzata salvata.</p>';
  }
  window.__braciereRenderDiceCustom = dcRenderList;
  /* 1.5.1: editor chiuso di default (la finestra Dadi resta compatta
     e il palco grande); stato ricordato per finestra nel pannello
     staccato; aprendolo la finestra cresce per dargli spazio vero e
     chiudendolo torna com'era, se Mauro non l'ha ridimensionata lui. */
  var dcGrowState = null;      /* {w,h,manual} prima della crescita */
  var dcProgrammaticUntil = 0; /* resize nostri: non ricordare/marcare */
  function dcPanelMode(){
    return window.__BRACIERE_PANEL_MODE__ === "dadi";
  }
  function dcSyncBtn(open){
    var b = document.querySelector("#diceCustomBtn");
    if(!b) return;
    b.setAttribute("aria-expanded", open ? "true" : "false");
    b.textContent = open ? "✦ Chiudi personalizzazione"
                         : "✦ Personalizza finitura";
    if(dcPanelMode()){
      try{ window.sessionStorage.setItem(
        "braciere-dice-editor-open", open ? "1" : "0"); }catch(e){}
    }
  }
  function dcResizeWindow(w, h){
    dcProgrammaticUntil = Date.now() + 800;
    if(typeof isTauri === "function" && isTauri()){
      tauriInvoke("resize_panel_window",
        { panel:"dadi", width:Math.round(w), height:Math.round(h) })
        .catch(function(){
          if(typeof showGlobalToast === "function")
            showGlobalToast("Non sono riuscito a ridimensionare la " +
              "finestra Dadi: puoi trascinarne il bordo a mano.", true);
        });
    }else{
      /* nel browser funziona solo per finestre aperte da Braciere */
      try{ window.resizeTo(Math.round(w), Math.round(h)); }catch(e){}
    }
  }
  function dcGrowWindow(){
    if(!dcPanelMode() || dcGrowState) return;
    var w = window.innerWidth, h = window.innerHeight;
    var availW = (window.screen && window.screen.availWidth) || 560;
    var availH = (window.screen && window.screen.availHeight) || 900;
    var tw = Math.max(w, Math.min(560, availW));
    var th = Math.max(h, Math.min(900, availH));
    if(tw - w < 8 && th - h < 8) return;
    dcGrowState = { w:w, h:h, manual:false };
    dcResizeWindow(tw, th);
  }
  function dcShrinkWindow(){
    if(!dcGrowState) return;
    var g = dcGrowState; dcGrowState = null;
    if(!g.manual) dcResizeWindow(g.w, g.h);
  }
  function dcClose(){
    document.querySelector("#diceEditor").hidden = true;
    dcSyncBtn(false);
    dcShrinkWindow();
    if(typeof Dice3D !== "undefined" && Dice3D.setPreviewSpin)
      Dice3D.setPreviewSpin(false);
    if(typeof syncDicePrefs === "function") syncDicePrefs();
    if(typeof Dice3D !== "undefined" && !Dice3D.rolling()) Dice3D.idle();
  }
  function dcOpen(custom){
    var ed = document.querySelector("#diceEditor");
    var wasHidden = ed.hidden;
    ed.hidden = false;
    dcSyncBtn(true);
    if(wasHidden) dcGrowWindow();
    dcEditingId = custom ? custom.id : null;
    var d = custom || { name:"", base:"#3b2a8f", ink:"#ffe9a8", edge:"#c9a227",
                        effect:"glitter", opacity:1, intensity:.6 };
    document.querySelector("#dcName").value = d.name || "";
    document.querySelector("#dcBase").value = d.base;
    document.querySelector("#dcInk").value = d.ink;
    document.querySelector("#dcEdge").value = d.edge;
    document.querySelector("#dcEffect").value = d.effect;
    document.querySelector("#dcOpacity").value = Math.round(d.opacity * 100);
    document.querySelector("#dcIntensity").value = Math.round(d.intensity * 100);
    dcRenderList(); dcPreview();
  }
  var dcBtn = document.querySelector("#diceCustomBtn");
  if(dcBtn) dcBtn.addEventListener("click", function(){
    var ed = document.querySelector("#diceEditor");
    if(ed.hidden) dcOpen(null);
    else dcClose();
  });
  /* dimensioni finestra pannello ricordate (desktop): il guscio le
     riusa alla prossima apertura; i resize automatici per l'editor
     non sovrascrivono la misura scelta da Mauro. */
  (function rememberPanelSize(){
    var panel = window.__BRACIERE_PANEL_MODE__;
    if(!panel || typeof isTauri !== "function" || !isTauri()) return;
    var timer = null;
    window.addEventListener("resize", function(){
      if(Date.now() < dcProgrammaticUntil) return;
      if(dcGrowState) dcGrowState.manual = true;
      clearTimeout(timer);
      timer = setTimeout(function(){
        tauriInvoke("remember_panel_size", { panel:panel,
          width:Math.round(window.innerWidth),
          height:Math.round(window.innerHeight) }).catch(function(){});
      }, 450);
    });
  })();
  /* riapri l'editor com'era in questa finestra pannello */
  if(dcPanelMode()){
    var dcWasOpen = false;
    try{ dcWasOpen = window.sessionStorage.getItem(
      "braciere-dice-editor-open") === "1"; }catch(e){}
    if(dcWasOpen) dcOpen(null);
  }
  ["#dcName","#dcBase","#dcInk","#dcEdge","#dcEffect","#dcOpacity","#dcIntensity"]
    .forEach(function(sel){
      var el = document.querySelector(sel);
      if(el){ el.addEventListener("input", dcPreview);
              el.addEventListener("change", dcPreview); }
    });
  var dcSave = document.querySelector("#dcSaveBtn");
  if(dcSave) dcSave.addEventListener("click", function(){
    var d = dcDraft();
    if(!state.diceCustom) state.diceCustom = [];
    var editingExisting = dcEditingId && state.diceCustom.some(function(x){
      return x.id === dcEditingId; });
    if(!editingExisting &&
       capReached(state.diceCustom, CAPS.diceCustom, "finiture personalizzate")) return;
    if(dcEditingId){
      var i = state.diceCustom.findIndex(function(x){ return x.id === dcEditingId; });
      if(i >= 0) state.diceCustom[i] = d; else state.diceCustom.push(d);
    }else{
      d.id = uid(); state.diceCustom.push(d);
    }
    state.diceSet = "custom:" + d.id;
    dcEditingId = d.id;
    save();
    if(typeof buildDice === "function") buildDice();
    if(typeof syncDicePrefs === "function") syncDicePrefs();
    dcRenderList();
    if(typeof showGlobalToast === "function")
      showGlobalToast("Finitura «" + d.name + "» salvata e applicata ai dadi.");
  });
  [["#dcBaseHex","#dcBase"],["#dcInkHex","#dcInk"],["#dcEdgeHex","#dcEdge"]]
    .forEach(function(pair){
      var hexEl = document.querySelector(pair[0]);
      if(!hexEl) return;
      hexEl.addEventListener("input", function(){
        var v = hexEl.value.trim();
        if(/^#[0-9a-f]{6}$/i.test(v)){
          document.querySelector(pair[1]).value = v.toLowerCase();
          dcPreview();
        }
      });
      hexEl.addEventListener("blur", function(){
        var v = hexEl.value.trim();
        if(v && !/^#[0-9a-f]{6}$/i.test(v) &&
           typeof showGlobalToast === "function")
          showGlobalToast("Codice colore «" + v + "» non valido: serve il formato #RRGGBB, ad esempio #3B2A8F.", true);
        hexEl.value = document.querySelector(pair[1]).value.toUpperCase();
      });
    });
  var dcCancel = document.querySelector("#dcCancelBtn");
  if(dcCancel) dcCancel.addEventListener("click", function(){
    dcEditingId = null;
    dcClose();
  });
  document.addEventListener("click", function(e){
    var t = e.target;
    if(!t.closest) return;
    var apply = t.closest("[data-dc-apply]"), edit = t.closest("[data-dc-edit]"),
        del = t.closest("[data-dc-del]");
    if(apply){
      state.diceSet = "custom:" + apply.getAttribute("data-dc-apply");
      save(); if(typeof syncDicePrefs === "function") syncDicePrefs();
      if(typeof Dice3D !== "undefined" && !Dice3D.rolling()) Dice3D.idle();
    }else if(edit){
      var c = (state.diceCustom || []).filter(function(x){
        return x.id === edit.getAttribute("data-dc-edit"); })[0];
      if(c) dcOpen(c);
    }else if(del){
      var id = del.getAttribute("data-dc-del");
      var finish = (state.diceCustom || []).filter(function(x){
        return x.id === id;
      })[0];
      var doDeleteFinish = function(){
        if(dcEditingId === id) dcEditingId = null;
        state.diceCustom = (state.diceCustom || []).filter(function(x){ return x.id !== id; });
        if(state.diceSet === "custom:" + id) state.diceSet = "ossidiana";
        save();
        if(typeof buildDice === "function") buildDice();
        if(typeof syncDicePrefs === "function") syncDicePrefs();
        dcRenderList();
        if(typeof showGlobalToast === "function")
          showGlobalToast("Finitura «" + (finish ? finish.name : "") + "» eliminata.");
      };
      if(typeof confirmDialog === "function"){
        confirmDialog("Eliminare la finitura «" + (finish ? finish.name : "") + "»?",
          "La finitura personalizzata verrà rimossa dai set di dadi.",
          "Elimina finitura").then(function(ok){ if(ok) doDeleteFinish(); });
      }else doDeleteFinish();
    }
  });

  /* --- generatore incontri casuali --- */
  var genResult = null;
  (function initGenerator(){
    var tab = document.querySelector("#tab-mostri");
    if(!tab) return;
    var box = document.createElement("div");
    box.className = "gen-box section-card";
    box.innerHTML =
      '<h3 class="section-title" style="margin-top:0">Generatore casuale</h3>' +
      '<div class="grid">' +
      '<div><label for="genEnv">Ambiente</label><select id="genEnv">' +
      '<option value="qualsiasi">Qualsiasi</option>' +
      '<option value="dungeon">Dungeon</option>' +
      '<option value="foresta">Foresta</option>' +
      '<option value="citta">Città / strada</option>' +
      '<option value="cripta">Cimitero / cripta</option>' +
      '<option value="montagna">Montagna</option>' +
      '<option value="palude">Palude</option>' +
      '<option value="costa">Mare / costa</option>' +
      '<option value="inferi">Inferi</option>' +
      '</select></div>' +
      '<div><label for="genDiff">Difficoltà</label><select id="genDiff">' +
      '<option value="facile">Facile</option><option value="media" selected>Media</option>' +
      '<option value="difficile">Difficile</option><option value="mortale">Mortale</option>' +
      '</select></div></div>' +
      '<div class="row" style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap">' +
      '<button type="button" class="btn primary" id="genBtn" style="flex:1;justify-content:center">🎲 Genera incontro</button>' +
      '<button type="button" class="btn" id="genPlaceBtn" style="flex:1;justify-content:center" disabled>Piazza pedine + iniziativa</button></div>' +
      '<div class="gen-result" id="genResult">Pesca dai mostri disponibili (preset e tuoi), calibrato su numero e livello del gruppo qui sotto. Le quantità generate si possono modificare prima di piazzare le pedine.</div>';
    var title = null;
    tab.querySelectorAll(".section-title").forEach(function(h){
      if(h.textContent.indexOf("Costruttore") >= 0) title = h;
    });
    var builderCard = title && title.closest
      ? title.closest(".section-card") : null;
    if(builderCard && builderCard.parentNode)
      builderCard.parentNode.insertBefore(box, builderCard);
    else if(title && title.parentNode) title.parentNode.insertBefore(box, title);
    else tab.appendChild(box);

    var ENV = {
      dungeon:["goblin","scheletro","ragno","cultista","orco","melma","costrutto","aberrazione","mimic","gargoyle"],
      foresta:["lupo","ragno","bandito","orco","goblin","bestia","orso","cinghiale","fatato"],
      citta:["bandito","cultista","cavaliere","goblin","umanoide","guardia","nobile"],
      cripta:["scheletro","zombie","cultista","ragno","strega","morto","spettro","fantasma","mummia","vampiro"],
      montagna:["orco","capo","drago","strega","cavaliere","gigante","grifone","manticora"],
      palude:["zombie","ragno","lupo","strega","goblin","melma","pianta","rospo"],
      costa:["bandito","ragno","cavaliere","lupo","cultista","squalo","granchio","elementale"],
      inferi:["cultista","strega","drago","scheletro","capo","immondo","diavolo","demone"]
    };
    var genFallbackNote = "";
    function findGenMonster(id){
      var m = (state.monsters || []).filter(function(x){ return x.id === id; })[0];
      if(m) return m;
      if(String(id).indexOf("best-") === 0 && window.__braciereBestiary)
        return window.__braciereBestiary.filter(function(x){
          return "best-" + x.id === id; })[0] || null;
      return null;
    }
    function pool(env){
      var catalog = (window.__braciereBestiary || []).map(function(m){
        var c = {}; for(var k in m) c[k] = m[k];
        c.id = "best-" + m.id; return c;
      });
      var mine = (state.monsters || []).filter(function(m){
        return !catalog.some(function(c){
          return c.name.toLowerCase() === m.name.toLowerCase(); });
      });
      var all = mine.concat(catalog);
      if(env === "qualsiasi") return all;
      var keys = ENV[env] || [];
      var picked = all.filter(function(m){
        /* parole intere: «Caporale» non è un «capo» */
        var words = (m.name + " " + m.type).toLowerCase()
          .split(/[^a-zà-ÿ]+/).filter(Boolean);
        return keys.some(function(k){ return words.indexOf(k) >= 0; });
      });
      if(picked.length) return picked;
      genFallbackNote = "Nessun mostro disponibile per l'ambiente scelto: " +
        "ho usato l'intero elenco dei mostri.";
      return all;
    }
    function genSummary(){
      if(!genResult) return;
      var partyCount = clamp(state.encounter.partyCount || 4, 1, 12);
      var partyLevel = clamp(state.encounter.partyLevel || 3, 1, 20);
      var th = XP_THRESHOLDS[partyLevel - 1].map(function(v){ return v * partyCount; });
      var count = 0, xp = 0;
      Object.keys(genResult.qty).forEach(function(id){
        var m = findGenMonster(id);
        var q = clamp(parseInt(genResult.qty[id], 10) || 0, 0, 30);
        if(m){ count += q; xp += q * crXp(m.cr); }
      });
      genResult.count = count; genResult.xp = xp;
      genResult.adjusted = Math.round(xp * encounterMultiplier(count, partyCount));
      var label = count === 0 ? "—" :
        genResult.adjusted >= th[3] ? "Mortale" :
        genResult.adjusted >= th[2] ? "Difficile" :
        genResult.adjusted >= th[1] ? "Media" : "Facile";
      var el = document.querySelector("#genSummary");
      var reqLabel = { facile:"Facile", media:"Media",
                       difficile:"Difficile", mortale:"Mortale" }[genResult.requested];
      var mismatch = reqLabel && count > 0 && label !== reqLabel
        ? '<div style="color:var(--ember);font-weight:700;margin-top:5px">' +
          "Con i mostri disponibili non arrivo a «" + reqLabel +
          "» per questo gruppo: il risultato è " + label.toLowerCase() +
          ". Modifica le quantità o aggiungi mostri più " +
          (label === "Facile" || (reqLabel === "Mortale" && label !== "Mortale")
            ? "forti" : "deboli") + ".</div>"
        : "";
      if(el) el.innerHTML = "Difficoltà stimata: <b>" + label + "</b> · " + count +
        " mostri · " + xp.toLocaleString("it-IT") + " PE (" +
        genResult.adjusted.toLocaleString("it-IT") + " corretti) per " + partyCount +
        " personaggi di livello " + partyLevel + "." + mismatch;
      document.querySelector("#genPlaceBtn").disabled = count === 0;
    }
    function genRender(){
      var rows = Object.keys(genResult.qty).map(function(id){
        var m = findGenMonster(id);
        if(!m) return "";
        return '<div class="gen-row"><span class="nm">' + esc(m.name) +
          "<small>GS " + esc(m.cr) + " · " + crXp(m.cr).toLocaleString("it-IT") +
          ' PE ciascuno</small></span>' +
          '<label class="sr-only" for="gen-qty-' + esc(id) + '">Quantità di ' +
          esc(m.name) + '</label>' +
          '<input id="gen-qty-' + esc(id) + '" type="number" min="0" max="30" step="1" value="' +
          genResult.qty[id] + '" data-gen-qty="' + esc(id) + '"></div>';
      }).join("");
      document.querySelector("#genResult").innerHTML = rows +
        (genResult.fallbackNote
          ? '<div style="color:var(--ember);font-weight:700;font-size:12.5px;margin-top:7px">' +
            esc(genResult.fallbackNote) + "</div>" : "") +
        '<div id="genSummary" style="margin-top:9px"></div>' +
        '<div style="color:var(--muted);font-size:12.5px;margin-top:4px">' +
        'Modifica le quantità o premi di nuovo «Genera incontro» per rigenerare.</div>';
      genSummary();
    }
    function generate(){
      genFallbackNote = "";
      var env = document.querySelector("#genEnv").value;
      var diff = document.querySelector("#genDiff").value;
      var partyCount = clamp(state.encounter.partyCount || 4, 1, 12);
      var partyLevel = clamp(state.encounter.partyLevel || 3, 1, 20);
      var th = XP_THRESHOLDS[partyLevel - 1].map(function(v){ return v * partyCount; });
      var target = diff === "facile" ? th[0] : diff === "media" ? th[1] :
                   diff === "difficile" ? th[2] : th[3];
      var candidates = pool(env).filter(function(m){
        return crValue(m.cr) <= partyLevel + 2;
      });
      if(!candidates.length){
        candidates = pool(env);
        genFallbackNote = (genFallbackNote ? genFallbackNote + " " : "") +
          "Nessun mostro entro il grado sfida consigliato per il gruppo: elenco allargato a tutti i mostri.";
      }
      if(!candidates.length){
        document.querySelector("#genResult").innerHTML =
          "Nessun mostro disponibile: creane uno nella scheda Mostri, poi rigenera.";
        return;
      }
      var best = null;
      for(var attempt = 0; attempt < 300; attempt++){
        var qty = {}, count = 0, xp = 0;
        var groups = 1 + Math.floor(Math.random() * 3);
        for(var g = 0; g < groups; g++){
          var m = candidates[Math.floor(Math.random() * candidates.length)];
          var n = 1 + Math.floor(Math.random() * (crValue(m.cr) >= 3 ? 2 : 5));
          qty[m.id] = (qty[m.id] || 0) + n;
          count += n; xp += n * crXp(m.cr);
        }
        if(count > 12) continue;
        var adjusted = Math.round(xp * encounterMultiplier(count, partyCount));
        var score = Math.abs(adjusted - target) +
          (adjusted > th[3] * 1.25 ? (adjusted - th[3]) * 2 : 0);
        if(!best || score < best.score)
          best = { qty:qty, count:count, xp:xp, adjusted:adjusted, score:score };
      }
      genResult = best;
      if(genResult){
        genResult.requested = diff;
        genResult.fallbackNote = genFallbackNote;
      }
      genRender();
    }
    document.querySelector("#genBtn").addEventListener("click", generate);
    document.querySelector("#genResult").addEventListener("input", function(e){
      var inp = e.target.closest && e.target.closest("[data-gen-qty]");
      if(!inp || !genResult) return;
      genResult.qty[inp.getAttribute("data-gen-qty")] =
        clamp(intOr(inp.value, 0), 0, 30);
      genSummary();
    });
    document.querySelector("#genResult").addEventListener("change", function(e){
      var inp = e.target.closest && e.target.closest("[data-gen-qty]");
      if(!inp || !genResult) return;
      var q = clamp(intOr(inp.value, 0), 0, 30);
      genResult.qty[inp.getAttribute("data-gen-qty")] = q;
      inp.value = q;
      genSummary();
    });
    document.querySelector("#genPlaceBtn").addEventListener("click", function(){
      if(!genResult) return;
      var place = function(){
      var spawned = [];
      Object.keys(genResult.qty).forEach(function(id){
        var m = findGenMonster(id);
        var q = clamp(parseInt(genResult.qty[id], 10) || 0, 0, 30);
        if(m && q > 0){
          if(String(id).indexOf("best-") === 0){
            var existing = (state.monsters || []).filter(function(x){
              return x.name.toLowerCase() === m.name.toLowerCase(); })[0];
            if(existing) m = existing;
            else if(state.monsters.length < 200){
              var copy = JSON.parse(JSON.stringify(m)); copy.id = uid();
              m = sanitizeMonster(copy, state.monsters.length);
              state.monsters.push(m);
            }
          }
          spawned = spawned.concat(spawnMonsters(m, q));
        }
      });
      if(!spawned.length) return;
      state.initiative = { entries: [], activeId: null, round: 1 };
      save(); renderInitiative();
      var participants = state.characters.map(function(c){
        return { kind:"char", obj:c, mod:statMod(c.stats.DES) };
      }).concat(spawned.map(function(c){
        return { kind:"creature", obj:c, mod:c.initMod || 0 };
      }));
      if(window.innerWidth < 1024) setView("mappa");
      rollGroupInitiative(null, participants, "Iniziativa dell'incontro casuale");
      if(typeof setMonsterStatus === "function")
        setMonsterStatus("Incontro casuale in mappa: " + spawned.length + " pedine nascoste ai giocatori, iniziativa tirata.");
      };
      if(state.initiative.entries.length && typeof confirmDialog === "function"){
        confirmDialog("Piazzare l'incontro casuale?",
          "Le pedine generate verranno messe in mappa e l'iniziativa ripartirà da zero per personaggi e mostri. Le pedine già in mappa restano.",
          "Piazza e tira iniziativa").then(function(ok){ if(ok) place(); });
      }else place();
    });
  })();

  /* --- compendio incantesimi: contenuti 5.0 in tuple SPELLS ---
     [nome, livello, scuola, classi, tempo, gittata, durata, componenti,
      formula, descrizione, flag C/R, scaling, marcatore Homebrew se
      originale, id, tema, provenienza, licenza]
     359 dal catalogo 5.0 (335 SRD + 24 originali, 6 tecnomanzia
     cyberpunk) + 6 EXTRA_SPELLS 4.3 reimportate = 365. Generato da
     tools/genera-contenuti-50.js in src/js/contenuti-50.js. */
  var SPELLS = (window.__braciereContenuti50 || {}).magieCatalogo || [];
  var EXTRA_SPELLS =
    (window.__braciereContenuti50 || {}).magieHomebrew43 || [];
  var ALL_SPELLS = SPELLS.concat(EXTRA_SPELLS);
  window.__braciereSpells = ALL_SPELLS;
  (function initSpells(){
    var list = document.querySelector("#spellList");
    if(!list) return;
    function fill(sel, values){
      var el = document.querySelector(sel);
      values.forEach(function(v){
        var o = document.createElement("option"); o.value = v; o.textContent = v;
        el.appendChild(o);
      });
    }
    fill("#spellLevel", ["Trucchetto","1","2","3","4","5","6","7","8","9"]);
    fill("#spellSchool", Array.from(new Set(ALL_SPELLS.map(function(x){ return x[2]; }))).sort());
    var classOrder = ["Bardo","Chierico","Druido","Mago","Paladino","Ranger","Stregone","Warlock"];
    var classesInData = [];
    ALL_SPELLS.forEach(function(x){
      x[3].split(",").forEach(function(c){
        c = c.trim();
        if(c && classesInData.indexOf(c) < 0) classesInData.push(c);
      });
    });
    fill("#spellClass", classOrder.filter(function(c){
      return classesInData.indexOf(c) >= 0;
    }).concat(classesInData.filter(function(c){
      return classOrder.indexOf(c) < 0;
    }).sort()));
    function upcastFormula(spell){
      var formula = spell[8], scaling = spell[11] || "";
      var m = /^(\d+)d(\d+)(.*)$/.exec(formula || "");
      if(!m) return null;
      var add = /\+(\d+)d(\d+)/.exec(scaling);
      if(add){
        if(add[2] !== m[2]) return null;
        return (parseInt(m[1], 10) + parseInt(add[1], 10)) + "d" + m[2] + m[3];
      }
      if(/\+1 dardo/.test(scaling)){
        /* ogni dardo fa 1d4+1: 3d4+3 con +1 slot diventa 4d4+4 */
        var flatM = /^\+(\d+)$/.exec(m[3] || "");
        var flat = flatM ? parseInt(flatM[1], 10) + 1 : null;
        return (parseInt(m[1], 10) + 1) + "d" + m[2] +
          (flat != null ? "+" + flat : m[3]);
      }
      return null;
    }
    function normTxt(t){
      return String(t || "").toLowerCase().normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "");
    }
    function render(){
      if(typeof isShown === "function" &&
         !isShown(document.querySelector("#tab-incantesimi"))) return;
      var q = normTxt(document.querySelector("#spellSearch").value || "");
      var lv = document.querySelector("#spellLevel").value;
      var sc = document.querySelector("#spellSchool").value;
      var cl = document.querySelector("#spellClass").value;
      var fl = document.querySelector("#spellFlag").value;
      var favs = state.spellFavs || [];
      var qTokens = q.split(/\s+/).filter(Boolean);
      var found = ALL_SPELLS.filter(function(x){
        var hay = normTxt(x[0] + " " + x[2] + " " + x[3] + " " + x[4] + " " +
          x[5] + " " + x[6] + " " + x[9] + " " + (x[11] || "") +
          ((x[10] || "").indexOf("C") >= 0 ? " concentrazione" : "") +
          ((x[10] || "").indexOf("R") >= 0 ? " rituale" : "") +
          " " + (x[14] || "") + " " + (x[15] || ""));
        return qTokens.every(function(t){ return hay.indexOf(t) >= 0; }) &&
               (!lv || x[1] === lv) && (!sc || x[2] === sc) &&
               (!cl || x[3].indexOf(cl) >= 0) &&
               (!fl || (fl === "fav" ? favs.indexOf(x[0]) >= 0
                                     : (x[10] || "").indexOf(fl) >= 0));
      });
      list.innerHTML = found.length ? found.slice(0,150).map(function(x){
        var fav = favs.indexOf(x[0]) >= 0;
        var up = (x[1] !== "Trucchetto" && x[11]) ? upcastFormula(x) : null;
        return '<article class="spell-card"><h4>' + esc(x[0]) +
          ' <small>' + (x[1] === "Trucchetto" ? "Trucchetto" : "Livello " + x[1]) +
          " · " + esc(x[2]) + "</small>" +
          (x[12] ? ' <span class="v22-badge v22-badge-homebrew">Homebrew</span>' : "") +
          '<button type="button" class="fav" data-spell-fav="' + esc(x[0]) +
          '" aria-pressed="' + (fav ? "true" : "false") +
          '" title="Preferito" aria-label="Segna ' + esc(x[0]) + ' come preferito">' +
          (fav ? "★" : "☆") + "</button></h4>" +
          '<div class="spell-meta">' + esc(x[3]) + "<br>Tempo: " + esc(x[4]) +
          " · Gittata: " + esc(x[5]) + " · Durata: " + esc(x[6]) +
          " · Componenti: " + esc(x[7]) +
          ((x[10] || "").indexOf("C") >= 0
            ? ' · <span class="spell-flag">Concentrazione</span>' : "") +
          ((x[10] || "").indexOf("R") >= 0
            ? ' · <span class="spell-flag">Rituale</span>' : "") +
          "</div>" +
          '<p class="spell-desc">' + esc(x[9]) +
          (x[11] ? ' <span style="color:var(--muted)">' + esc(x[11]) + "</span>" : "") +
          "</p>" +
          '<div class="row">' +
          (x[8] ? '<button type="button" class="btn small primary" data-spell-roll="' +
            esc(x[8]) + '" data-spell-name="' + esc(x[0]) + '">🎲 Tira ' + esc(x[8]) + "</button>" : "") +
          (up ? '<button type="button" class="btn small" data-spell-roll="' + esc(up) +
            '" data-spell-name="' + esc(x[0]) + ' (+1 slot)">🎲 +1 slot: ' + esc(up) + "</button>" : "") +
          '<button type="button" class="btn small" data-spell-assign="' + esc(x[0]) +
          '" data-spell-level="' + esc(x[1]) + '">Alla scheda</button></div></article>';
      }).join("") + (found.length > 150
        ? '<p class="dice-hint">' + found.length + ' incantesimi trovati: mostro i primi 150, affina la ricerca.</p>' : "")
        : '<p class="dice-hint">Nessun incantesimo trovato con questi filtri.</p>';
    }
    window.__braciereRenderSpells = render;
    ["#spellSearch","#spellLevel","#spellSchool","#spellClass","#spellFlag"]
      .forEach(function(sel){
        var el = document.querySelector(sel);
        el.addEventListener("input", render); el.addEventListener("change", render);
      });
    list.addEventListener("click", function(e){
      var roll = e.target.closest && e.target.closest("[data-spell-roll]");
      var assign = e.target.closest && e.target.closest("[data-spell-assign]");
      var favBtn = e.target.closest && e.target.closest("[data-spell-fav]");
      if(favBtn){
        var name = favBtn.getAttribute("data-spell-fav");
        if(!Array.isArray(state.spellFavs)) state.spellFavs = [];
        var i = state.spellFavs.indexOf(name);
        if(i >= 0) state.spellFavs.splice(i, 1);
        else if(state.spellFavs.length >= 80){
          showGlobalToast("Al massimo 80 magie preferite.", true); return;
        }
        else state.spellFavs.push(name);
        save(); render();
        return;
      }
      if(roll && typeof doRoll === "function")
        doRoll(roll.getAttribute("data-spell-roll"),
               roll.getAttribute("data-spell-name"),
               { name: roll.getAttribute("data-spell-name") });
      if(assign){
        var c = selected();
        var spellName = assign.getAttribute("data-spell-assign");
        var res = window.__braciereAddSpellToChar
          ? window.__braciereAddSpellToChar(c, spellName) : null;
        if(res){
          save();
          if(window.__braciereRenderCharSpells)
            window.__braciereRenderCharSpells();
          assign.textContent = res.already
            ? "Già in scheda di " + c.name.split(" ")[0]
            : "✓ In scheda di " + c.name.split(" ")[0];
          showGlobalToast(res.already
            ? "«" + spellName + "» è già tra le magie di " + c.name + "."
            : "«" + spellName + "» aggiunta alle magie di " + c.name +
              " (sezione Magie della scheda).");
        }
      }
    });
    render();
  })();
  lastSent = stateJSON(); lastApplied = lastSent;
})();
