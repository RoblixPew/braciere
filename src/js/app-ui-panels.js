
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
  var ui = { sideW: 400, collapsed: false };
  try{ var rawUi = JSON.parse(window.localStorage.getItem(UI_KEY) || "null");
       if(rawUi){ ui.sideW = Math.min(640, Math.max(300, +rawUi.sideW || 400));
                  ui.collapsed = !!rawUi.collapsed; } }catch(e){}
  function applyUi(){
    document.documentElement.style.setProperty("--side-w", ui.sideW + "px");
    var sp = document.querySelector("#sideSplitter");
    if(sp) sp.setAttribute("aria-valuenow", String(Math.round(ui.sideW)));
    document.body.classList.toggle("side-collapsed", ui.collapsed && !panelMode);
    var t = document.querySelector("#sideToggleBtn");
    if(t) t.setAttribute("aria-pressed", ui.collapsed ? "false" : "true");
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
          pc.token.x = preserve.x; pc.token.y = preserve.y;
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
    ent.token.x = Math.min(Math.max(24, w - 24), Math.max(24, +d.x || 0));
    ent.token.y = Math.min(Math.max(24, h - 24), Math.max(24, +d.y || 0));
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
           ui.collapsed = !!u.collapsed; applyUi();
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

  /* --- compendio incantesimi SRD (riassunti originali) ---
     [nome, livello, scuola, classi, tempo, gittata, durata, componenti,
      formula, descrizione, flag C/R, scaling] */
  var SPELLS = [["Amicizia","Trucchetto","Ammaliamento","Bardo, Mago, Stregone, Warlock","1 azione","Personale","Conc. 1 min","S, M","","Vantaggio alle prove di Carisma verso una creatura non ostile, che poi si accorge dell'incanto.","C",""],["Dardo di fuoco","Trucchetto","Evocazione","Mago, Stregone","1 azione","36 m","Istantanea","V, S","1d10","Un dardo di fiamma colpisce un bersaglio: danni da fuoco.","","+1d10 ai livelli 5, 11 e 17."],["Derisione crudele","Trucchetto","Ammaliamento","Bardo","1 azione","18 m","Istantanea","V","1d4","Insulti magici: danni psichici e svantaggio al prossimo attacco; TS su Sag.","","+1d4 ai livelli 5, 11 e 17."],["Druidismo","Trucchetto","Trasmutazione","Druido","1 azione","9 m","Istantanea","V, S","","Piccoli effetti naturali: prevedere il tempo, far sbocciare un fiore, una scintilla.","",""],["Fiamma sacra","Trucchetto","Evocazione","Chierico","1 azione","18 m","Istantanea","V, S","1d8","Fiamma radiante su un bersaglio visibile: TS su Des per evitarla, niente copertura.","","+1d8 ai livelli 5, 11 e 17."],["Guardia di lama","Trucchetto","Abiurazione","Bardo, Mago, Stregone, Warlock","1 azione","Personale","1 round","V, S","","Resistenza ai danni contundenti, perforanti e taglienti da armi fino al prossimo turno.","",""],["Guida","Trucchetto","Divinazione","Chierico, Druido","1 azione","Contatto","Conc. 1 min","V, S","1d4","Un alleato aggiunge 1d4 a una prova di caratteristica.","C",""],["Illusione minore","Trucchetto","Illusione","Bardo, Mago, Stregone, Warlock","1 azione","9 m","1 minuto","S, M","","Crei un suono o un'immagine di un oggetto entro un cubo di 1,5 m.","",""],["Luce","Trucchetto","Evocazione","Bardo, Chierico, Mago, Stregone","1 azione","Contatto","1 ora","V, M","","Un oggetto emana luce intensa per 6 m e fioca per altri 6 m.","",""],["Luci danzanti","Trucchetto","Evocazione","Bardo, Mago, Stregone","1 azione","36 m","Conc. 1 min","V, S, M","","Fino a quattro luci fluttuanti che sposti con un'azione bonus.","C",""],["Mano magica","Trucchetto","Trasmutazione","Bardo, Mago, Stregone, Warlock","1 azione","9 m","1 minuto","V, S","","Una mano spettrale manipola oggetti leggeri a distanza.","",""],["Messaggio","Trucchetto","Trasmutazione","Bardo, Mago, Stregone","1 azione","36 m","1 round","V, S, M","","Sussurri un messaggio a una creatura che può risponderti in segreto.","",""],["Prestidigitazione","Trucchetto","Trasmutazione","Bardo, Mago, Stregone, Warlock","1 azione","3 m","Fino a 1 ora","V, S","","Piccoli trucchi magici: scintille, sapori, pulizia, un simbolo temporaneo.","",""],["Produrre fiamma","Trucchetto","Evocazione","Druido","1 azione","Personale","10 minuti","V, S","1d8","Una fiamma in mano illumina e può essere lanciata per danni da fuoco.","","+1d8 ai livelli 5, 11 e 17."],["Raggio di gelo","Trucchetto","Evocazione","Mago, Stregone","1 azione","18 m","Istantanea","V, S","1d8","Un raggio gelido: danni da freddo e velocità del bersaglio -3 m per 1 round.","","+1d8 ai livelli 5, 11 e 17."],["Randello magico","Trucchetto","Trasmutazione","Druido","1 azione bonus","Contatto","1 minuto","V, S, M","1d8","Un randello o bastone diventa magico e usa la Saggezza per colpire, danni 1d8.","",""],["Resistenza","Trucchetto","Abiurazione","Chierico, Druido","1 azione","Contatto","Conc. 1 min","V, S, M","1d4","Un alleato aggiunge 1d4 a un tiro salvezza.","C",""],["Riparare","Trucchetto","Trasmutazione","Bardo, Chierico, Druido, Mago, Stregone","1 azione","Contatto","Istantanea","V, S, M","","Ripari una singola rottura o strappo in un oggetto.","",""],["Risparmiare i morenti","Trucchetto","Necromanzia","Chierico","1 azione","Contatto","Istantanea","V, S","","Stabilizzi una creatura a 0 PV senza prove di medicina.","",""],["Scarica occulta","Trucchetto","Evocazione","Warlock","1 azione","36 m","Istantanea","V, S","1d10","Un raggio di energia crepitante: danni da forza.","","Più raggi ai livelli 5, 11 e 17."],["Spruzzo acido","Trucchetto","Evocazione","Mago, Stregone","1 azione","18 m","Istantanea","V, S","1d6","Una bolla d'acido su una o due creature vicine: TS su Des per evitare.","","+1d6 ai livelli 5, 11 e 17."],["Spruzzo velenoso","Trucchetto","Evocazione","Druido, Mago, Stregone, Warlock","1 azione","3 m","Istantanea","V, S","1d12","Gas velenoso su una creatura vicina: TS su Cos per evitare i danni da veleno.","","+1d12 ai livelli 5, 11 e 17."],["Stretta folgorante","Trucchetto","Evocazione","Mago, Stregone","1 azione","Contatto","Istantanea","V, S","1d8","Scarica elettrica a contatto: danni da fulmine e niente reazioni per 1 round.","","+1d8 ai livelli 5, 11 e 17."],["Taumaturgia","Trucchetto","Trasmutazione","Chierico","1 azione","9 m","Fino a 1 minuto","V","","Segni e prodigi minori: voce tonante, fiamme che tremano, porte che sbattono.","",""],["Tocco gelido","Trucchetto","Necromanzia","Mago, Stregone, Warlock","1 azione","36 m","1 round","V, S","1d8","Una mano scheletrica: danni necrotici e il bersaglio non recupera PV fino al tuo prossimo turno.","","+1d8 ai livelli 5, 11 e 17."],["Vero colpo","Trucchetto","Divinazione","Bardo, Mago, Stregone, Warlock","1 azione","9 m","Conc. 1 round","V, S","","La magia guida il tuo prossimo attacco contro il bersaglio: vantaggio.","C",""],["Allarme","1","Abiurazione","Mago, Ranger","1 minuto","9 m","8 ore","V, S, M","","Un allarme magico avvisa se una creatura entra nell'area protetta.","R",""],["Amicizia con gli animali","1","Ammaliamento","Bardo, Druido, Ranger","1 azione","9 m","24 ore","V, S, M","","Convincere una bestia a non attaccarti: TS su Sag.","","+1 bestia per slot superiore."],["Armatura di Agathys","1","Abiurazione","Warlock","1 azione","Personale","1 ora","V, S, M","5","Gelo protettivo: PV temporanei e chi ti colpisce in mischia subisce danni da freddo.","","+5 PV e danni per slot superiore."],["Armatura magica","1","Abiurazione","Mago, Stregone","1 azione","Contatto","8 ore","V, S, M","","La CA base del bersaglio senza armatura diventa 13 + Des.","",""],["Bacche benefiche","1","Trasmutazione","Druido, Ranger","1 azione","Contatto","24 ore","V, S, M","","Dieci bacche: ognuna cura 1 PV e nutre per un giorno.","",""],["Benedizione","1","Ammaliamento","Chierico, Paladino","1 azione","9 m","Conc. 1 min","V, S, M","1d4","Fino a tre alleati aggiungono 1d4 ad attacchi e tiri salvezza.","C","+1 alleato per slot superiore."],["Braccia di Hadar","1","Evocazione","Warlock","1 azione","Personale","Istantanea","V, S","2d6","Tentacoli oscuri colpiscono intorno a te: danni necrotici e niente reazioni, TS su For.","","+1d6 per slot superiore."],["Caduta morbida","1","Trasmutazione","Bardo, Mago, Stregone","1 reazione","18 m","1 minuto","V, M","","Fino a cinque creature cadono lentamente e non subiscono danni da caduta.","",""],["Camuffare sé stesso","1","Illusione","Bardo, Mago, Stregone","1 azione","Personale","1 ora","V, S","","Cambi aspetto, abiti e tratti entro limiti ragionevoli.","",""],["Charme su persone","1","Ammaliamento","Bardo, Druido, Mago, Stregone, Warlock","1 azione","9 m","1 ora","V, S","","Un umanoide ti considera un amico se fallisce il TS su Saggezza.","","+1 bersaglio per slot superiore."],["Colpo bruciante","1","Evocazione","Paladino","1 azione bonus","Personale","Conc. 1 min","V, S","1d6","Il prossimo colpo con arma incendia il bersaglio: danni da fuoco continui.","C",""],["Colpo intrappolante","1","Evocazione","Ranger","1 azione bonus","Personale","Conc. 1 min","V, S","1d6","Il prossimo colpo con arma intrappola in viticci: TS su For o trattenuto con danni perforanti.","C",""],["Colpo iroso","1","Evocazione","Paladino","1 azione bonus","Personale","Conc. 1 min","V, S","1d6","Il prossimo colpo con arma infligge danni psichici e spaventa: TS su Sag.","C",""],["Colpo tonante","1","Evocazione","Paladino","1 azione bonus","Personale","Conc. 1 min","V, S","2d6","Il prossimo colpo con arma esplode in tuono: danni e spinta, TS su For.","C",""],["Comando","1","Ammaliamento","Chierico, Paladino","1 azione","18 m","1 round","V","","Una parola d'ordine: avvicinati, fuggi, cadi, lascia, fermati; TS su Sag.","","+1 bersaglio per slot superiore."],["Comprensione dei linguaggi","1","Divinazione","Bardo, Mago, Stregone, Warlock","1 azione","Personale","1 ora","V, S, M","","Capisci lingue parlate e scritte (i glifi segreti restano illeggibili).","R",""],["Creare o distruggere acqua","1","Trasmutazione","Chierico, Druido","1 azione","9 m","Istantanea","V, S","","Crei o distruggi fino a 40 litri d'acqua, o fai piovere in un'area.","","Più acqua per slot superiore."],["Cura ferite","1","Evocazione","Bardo, Chierico, Druido, Paladino, Ranger","1 azione","Contatto","Istantanea","V, S","1d8","Ripristina punti vita pari a 1d8 + modificatore di incantatore.","","+1d8 per slot superiore."],["Dardo incantato","1","Evocazione","Mago, Stregone","1 azione","36 m","Istantanea","V, S","3d4+3","Tre dardi di forza colpiscono automaticamente, distribuibili tra i bersagli.","","+1 dardo per slot superiore (pulsante +1 slot)."],["Dardo tracciante","1","Evocazione","Chierico","1 azione","36 m","1 round","V, S","4d6","Un lampo radiante: se colpisce, danni radianti e il prossimo attacco contro il bersaglio ha vantaggio.","","+1d6 per slot superiore."],["Disco fluttuante","1","Evocazione","Mago","1 azione","9 m","1 ora","V, S, M","","Un disco di forza porta fino a 250 kg e ti segue.","R",""],["Duello obbligato","1","Ammaliamento","Paladino","1 azione bonus","9 m","Conc. 1 min","V, S","","Una creatura ha svantaggio ad attaccare chiunque non sia te: TS su Sag.","C",""],["Eroismo","1","Ammaliamento","Bardo, Paladino","1 azione","Contatto","Conc. 1 min","V, S","","Immunità alla paura e PV temporanei a ogni turno pari al modificatore.","C","+1 bersaglio per slot superiore."],["Falsa vita","1","Necromanzia","Mago, Stregone","1 azione","Personale","1 ora","V, S, M","1d4+4","Guadagni PV temporanei.","","+5 PV temporanei per slot superiore."],["Favore divino","1","Evocazione","Paladino","1 azione bonus","Personale","Conc. 1 min","V, S","","I tuoi attacchi con arma infliggono +1d4 danni radianti.","C",""],["Fuoco fatuo","1","Evocazione","Bardo, Druido, Stregone","1 azione","36 m","Conc. 1 min","V, S","","Luci che delineano creature e oggetti: vantaggio ad attaccarli, niente benefici dell'invisibilità.","C",""],["Identificare","1","Divinazione","Bardo, Mago","1 minuto","Contatto","Istantanea","V, S, M","","Scopri proprietà e uso di un oggetto magico o di un incantesimo attivo.","R",""],["Immagine silenziosa","1","Illusione","Bardo, Mago, Stregone","1 azione","18 m","Conc. 10 min","V, S","","Crei l'immagine illusoria di un oggetto o creatura entro un cubo di 4,5 m.","C",""],["Individuare bene e male","1","Divinazione","Chierico, Paladino","1 azione","Personale","Conc. 10 min","V, S","","Percepisci aberrazioni, celestiali, elementali, fatati, immondi e non morti entro 9 m.","C",""],["Individuare magie","1","Divinazione","Bardo, Chierico, Druido, Mago, Paladino, Ranger, Stregone","1 azione","Personale","Conc. 10 min","V, S","","Percepisci la presenza e la scuola della magia entro 9 m.","CR",""],["Individuare veleni e malattie","1","Divinazione","Chierico, Druido, Paladino, Ranger","1 azione","Personale","Conc. 10 min","V, S","","Percepisci veleni, creature velenose e malattie entro 9 m e ne identifichi il tipo.","CR",""],["Infliggi ferite","1","Necromanzia","Chierico","1 azione","Contatto","Istantanea","V, S","3d10","Energia necrotica a contatto: danni ingenti se l'attacco colpisce.","","+1d10 per slot superiore."],["Intralciare","1","Evocazione","Druido","1 azione","27 m","Conc. 1 min","V, S","","Piante afferrano in un quadrato di 6 m: terreno difficile, TS su For o trattenuti.","C",""],["Maledizione occulta","1","Ammaliamento","Warlock","1 azione bonus","27 m","Conc. 1 ora","V, S, M","1d6","Maledici una creatura: +1d6 danni necrotici ai tuoi colpi e svantaggio a una caratteristica.","C","Durata maggiore con slot superiori."],["Mani brucianti","1","Evocazione","Mago, Stregone","1 azione","Cono 4,5 m","Istantanea","V, S","3d6","Fiamme a cono: danni da fuoco, TS su Des dimezza.","","+1d6 per slot superiore."],["Marchio del cacciatore","1","Divinazione","Ranger","1 azione bonus","27 m","Conc. 1 ora","V, S","1d6","Segni una preda: +1d6 danni a ogni colpo e vantaggio a seguirla.","C",""],["Nebbia oscurante","1","Evocazione","Druido, Mago, Ranger, Stregone","1 azione","36 m","Conc. 1 ora","V, S","","Una sfera di nebbia di 6 m oscura la vista.","C","Raggio +6 m per slot superiore."],["Onda tonante","1","Evocazione","Bardo, Druido, Mago, Stregone","1 azione","Cubo 4,5 m","Istantanea","V, S","2d8","Un'onda di tuono: danni e spinta di 3 m, TS su Cos dimezza.","","+1d8 per slot superiore."],["Parlare con gli animali","1","Divinazione","Bardo, Druido, Ranger","1 azione","Personale","10 minuti","V, S","","Comunichi con le bestie, che riferiscono ciò che hanno visto.","R",""],["Parola guaritrice","1","Evocazione","Bardo, Chierico, Druido","1 azione bonus","18 m","Istantanea","V","1d4","Una creatura visibile recupera 1d4 + modificatore di incantatore PV.","","+1d4 per slot superiore."],["Passolungo","1","Trasmutazione","Bardo, Druido, Mago, Ranger, Stregone","1 azione","Contatto","1 ora","V, S, M","","La velocità del bersaglio aumenta di 3 m.","",""],["Perdizione","1","Ammaliamento","Bardo, Chierico, Warlock","1 azione","9 m","Conc. 1 min","V, S, M","1d4","Fino a tre nemici sottraggono 1d4 ad attacchi e TS: TS su Car per evitare.","C","+1 bersaglio per slot superiore."],["Protezione dal bene e dal male","1","Abiurazione","Chierico, Mago, Paladino, Warlock","1 azione","Contatto","Conc. 10 min","V, S, M","","Protezione da aberrazioni, celestiali, elementali, fatati, immondi e non morti: svantaggio ai loro attacchi, niente fascino/paura/possessione.","C",""],["Purificare cibo e bevande","1","Trasmutazione","Chierico, Druido, Paladino","1 azione","3 m","Istantanea","V, S","","Rendi puri e sicuri cibo e bevande entro una sfera di 1,5 m.","R",""],["Raggio di infermità","1","Necromanzia","Mago, Stregone","1 azione","18 m","Istantanea","V, S","2d8","Un raggio malaticcio: danni da veleno e svantaggio agli attacchi del bersaglio fino al tuo prossimo turno.","","+1d8 per slot superiore."],["Risata incontenibile","1","Ammaliamento","Bardo, Mago","1 azione","9 m","Conc. 1 min","V, S, M","","Il bersaglio cade prono ridendo e resta incapacitato: TS su Sag.","C",""],["Ritirata rapida","1","Trasmutazione","Mago, Stregone, Warlock","1 azione bonus","Personale","Conc. 10 min","V","","Puoi scattare come azione bonus ogni turno.","C",""],["Saetta stregonesca","1","Evocazione","Mago, Stregone, Warlock","1 azione","9 m","Conc. 1 min","V, S","1d12","Un arco di fulmine continuo: danni a ogni turno finché mantieni il legame.","C","+1d12 iniziale per slot superiore."],["Salto","1","Trasmutazione","Druido, Mago, Ranger, Stregone","1 azione","Contatto","1 minuto","V, S, M","","La distanza di salto del bersaglio triplica.","",""],["Salva di spine","1","Trasmutazione","Ranger","1 azione bonus","Personale","Conc. 1 min","V, S","1d10","Lanci una salva di munizioni spinose: danni extra ad area.","C",""],["Santuario","1","Abiurazione","Chierico","1 azione bonus","9 m","1 minuto","V, S, M","","Chi attacca il protetto deve superare un TS su Sag o scegliere altro bersaglio.","",""],["Scrittura illusoria","1","Illusione","Bardo, Mago, Stregone, Warlock","1 minuto","Contatto","10 giorni","S, M (10 mo)","","Scrivi un testo che solo i designati leggono correttamente.","R",""],["Scudo","1","Abiurazione","Mago, Stregone","1 reazione","Personale","1 round","V, S","","Reazione: +5 alla CA fino all'inizio del prossimo turno, blocca dardo incantato.","",""],["Scudo della fede","1","Abiurazione","Chierico, Paladino","1 azione bonus","18 m","Conc. 10 min","V, S, M","","+2 alla CA di una creatura finché dura la concentrazione.","C",""],["Servo invisibile","1","Evocazione","Bardo, Mago, Warlock","1 azione","18 m","1 ora","V, S","","Una forza invisibile svolge compiti semplici per te.","R",""],["Sonno","1","Ammaliamento","Bardo, Mago, Stregone","1 azione","27 m","1 minuto","V, S, M","5d8","Creature in un'area cadono addormentate fino a esaurire i PV del tiro.","","+2d8 per slot superiore."],["Spruzzo di colore","1","Illusione","Mago, Stregone","1 azione","Cono 4,5 m","1 round","V, S, M","6d10","Luci abbaglianti accecano creature fino a esaurire i PV del tiro.","","+2d10 per slot superiore."],["Trova famiglio","1","Evocazione","Mago","1 ora","3 m","Istantanea","V, S, M (10 mo)","","Evocato uno spirito in forma animale che ti aiuta e condivide i sensi.","R",""],["Unto","1","Evocazione","Mago, Stregone","1 azione","18 m","1 minuto","V, S, M","","Grasso scivoloso su pavimento o oggetto: TS su Des o caduta/prono e sgusciare dalle prese.","",""],["Vendetta infernale","1","Evocazione","Warlock","1 reazione","18 m","Istantanea","V, S","2d10","Reazione: fiamme infernali sul tuo aggressore, TS su Des dimezza.","","+1d10 per slot superiore."],["Affascinare la folla","2","Ammaliamento","Bardo, Warlock","1 azione","18 m","1 minuto","V, S","","Distrai creature con le tue parole: svantaggio a Percezione verso altri; TS su Sag.","",""],["Aiuto","2","Abiurazione","Chierico, Paladino","1 azione","9 m","8 ore","V, S, M","","Tre alleati aumentano PV attuali e massimi di 5.","","+5 PV per slot superiore."],["Alterare sé stesso","2","Trasmutazione","Mago, Stregone","1 azione","Personale","Conc. 1 ora","V, S","","Assumi sembianze acquatiche, cambi aspetto o ti fai crescere armi naturali.","C",""],["Arma magica","2","Trasmutazione","Mago, Paladino, Stregone, Warlock","1 azione","Contatto","Conc. 1 ora","V, S","","Un'arma non magica diventa magica con bonus +1 ad attacco e danni.","C","Bonus maggiore con slot superiori."],["Arma spirituale","2","Evocazione","Chierico","1 azione bonus","18 m","1 minuto","V, S","1d8","Un'arma spettrale attacca i nemici che indichi con azione bonus.","","+1d8 per due slot superiori."],["Arrampicata da ragno","2","Trasmutazione","Mago, Stregone, Warlock","1 azione","Contatto","Conc. 1 ora","V, S, M","","Il bersaglio si arrampica su pareti e soffitti a mani libere.","C",""],["Augurio","2","Divinazione","Chierico","1 minuto","Personale","Istantanea","V, S, M","","Ricevi un presagio su un'azione pianificata entro 30 minuti: bene, male, entrambi o nulla.","R",""],["Aura magica dell'arcanista","2","Illusione","Mago","1 azione","Contatto","24 ore","V, S, M","","Mascheri l'aura magica di un oggetto o creatura, o la fai sembrare un'altra.","",""],["Blocca persone","2","Ammaliamento","Bardo, Chierico, Mago, Stregone, Warlock","1 azione","18 m","Conc. 1 min","V, S, M","","Un umanoide resta paralizzato se fallisce il TS su Saggezza.","C","+1 bersaglio per slot superiore."],["Bocca magica","2","Illusione","Bardo, Mago","1 minuto","9 m","Permanente","V, S, M (10 mo)","","Un messaggio registrato si ripete quando scatta la condizione scelta.","R",""],["Bussare","2","Trasmutazione","Bardo, Mago, Stregone","1 azione","18 m","Istantanea","V","","Apri una serratura, chiavistello o oggetto incollato, con un forte rumore.","",""],["Calmare emozioni","2","Ammaliamento","Bardo, Chierico","1 azione","18 m","Conc. 1 min","V, S","","Sopprimi fascino/paura o rendi indifferenti creature ostili: TS su Car.","C",""],["Cecità/sordità","2","Necromanzia","Bardo, Chierico, Mago, Stregone","1 azione","9 m","1 minuto","V, S","","Accechi o assordi una creatura: TS su Cos, ripete ogni turno.","","+1 bersaglio per slot superiore."],["Crescita di spine","2","Trasmutazione","Druido, Ranger","1 azione","45 m","Conc. 10 min","V, S","2d4","Il terreno diventa spinoso e difficile: danni perforanti a ogni passo.","C",""],["Fiamma perenne","2","Evocazione","Chierico","1 azione","Contatto","Permanente","V, S, M (50 mo)","","Una fiamma che non brucia e non si spegne illumina come una torcia.","",""],["Forza fantasmatica","2","Illusione","Bardo, Mago, Stregone, Warlock","1 azione","18 m","Conc. 1 min","V, S, M","1d6","Un'illusione nella mente del bersaglio che può anche danneggiarlo: TS su Int.","C",""],["Frantumare","2","Evocazione","Bardo, Mago, Stregone, Warlock","1 azione","18 m","Istantanea","V, S, M","3d8","Un boato in una sfera di 3 m: danni da tuono, TS su Cos dimezza.","","+1d8 per slot superiore."],["Freccia acida","2","Evocazione","Mago","1 azione","27 m","Istantanea","V, S, M","4d4","Una freccia di acido: danni immediati e altri a fine turno se colpisce.","","+1d4 per slot superiore."],["Immagine speculare","2","Illusione","Mago, Stregone, Warlock","1 azione","Personale","1 minuto","V, S","","Tre duplicati illusori assorbono gli attacchi al posto tuo.","",""],["Individuare pensieri","2","Divinazione","Bardo, Mago, Stregone","1 azione","Personale","Conc. 1 min","V, S, M","","Leggi i pensieri superficiali, e puoi sondare più a fondo con TS su Sag.","C",""],["Ingrandire/ridurre","2","Trasmutazione","Mago, Stregone","1 azione","9 m","Conc. 1 min","V, S, M","","Una creatura raddoppia o dimezza taglia, con vantaggi/svantaggi di Forza e danni d'arma modificati.","C",""],["Invisibilità","2","Illusione","Bardo, Mago, Stregone, Warlock","1 azione","Contatto","Conc. 1 ora","V, S, M","","Il bersaglio è invisibile finché non attacca o lancia incantesimi.","C","+1 bersaglio per slot superiore."],["Lama di fiamme","2","Evocazione","Druido","1 azione","Personale","Conc. 10 min","V, S","3d6","Una lama di fuoco in mano: attacchi in mischia con danni da fuoco.","C","+1d6 per due slot superiori."],["Legame di protezione","2","Abiurazione","Chierico","1 azione","Contatto","1 ora","V, S, M","","Condividi i danni subiti da un alleato, che guadagna +1 a CA e TS.","",""],["Levitazione","2","Trasmutazione","Mago, Stregone","1 azione","18 m","Conc. 10 min","V, S, M","","Una creatura o oggetto sale e fluttua fino a 6 m d'altezza.","C",""],["Localizzare animali o piante","2","Divinazione","Bardo, Druido, Ranger","1 azione","Personale","Istantanea","V, S, M","","Scopri direzione e distanza del tipo di bestia o pianta nominato entro 1,5 km.","R",""],["Localizzare oggetto","2","Divinazione","Bardo, Chierico, Druido, Mago, Paladino, Ranger, Stregone","1 azione","Personale","Conc. 10 min","V, S, M","","Percepisci direzione verso un oggetto conosciuto entro 300 m.","C",""],["Marchio incandescente","2","Trasmutazione","Paladino","1 azione bonus","Personale","Conc. 1 min","V, S","2d6","Il prossimo colpo con arma infligge +2d6 radianti e illumina il bersaglio invisibile.","C",""],["Messaggero animale","2","Ammaliamento","Bardo, Druido, Ranger","1 azione","9 m","24 ore","V, S, M","","Una bestia minuscola porta un messaggio a un destinatario descritto.","R","Durata +48 ore per slot superiore."],["Metallo rovente","2","Trasmutazione","Bardo, Druido","1 azione","18 m","Conc. 1 min","V, S","2d8","Un oggetto metallico brucia chi lo tiene: danni da fuoco e TS su Cos o lo lascia cadere.","C","+1d8 per slot superiore."],["Nube di pugnali","2","Evocazione","Bardo, Mago, Stregone, Warlock","1 azione","18 m","Conc. 1 min","V, S, M","4d4","Pugnali vorticosi in un cubo di 1,5 m: danni taglienti a chi vi sta dentro.","C","+2d4 per slot superiore."],["Oscurità","2","Evocazione","Mago, Stregone, Warlock","1 azione","18 m","Conc. 10 min","V, M","","Oscurità magica in una sfera di 4,5 m: la scurovisione non la penetra.","C",""],["Passaggio senza tracce","2","Abiurazione","Druido, Ranger","1 azione","Personale","Conc. 1 ora","V, S, M","","Tu e gli alleati vicini +10 a Furtività e non lasciate tracce.","C",""],["Passo velato","2","Evocazione","Mago, Stregone, Warlock","1 azione bonus","Personale","Istantanea","V, S","","Ti teletrasporti fino a 9 m in uno spazio visibile libero.","",""],["Pelle di corteccia","2","Trasmutazione","Druido, Ranger","1 azione","Contatto","Conc. 1 ora","V, S","","La CA del bersaglio non può essere inferiore a 16.","C",""],["Potenziare caratteristica","2","Trasmutazione","Bardo, Chierico, Druido, Mago, Stregone","1 azione","Contatto","Conc. 1 ora","V, S","","Vantaggio alle prove di una caratteristica e bonus extra a seconda della scelta.","C","+1 bersaglio per slot superiore."],["Preghiera di guarigione","2","Evocazione","Chierico","10 minuti","9 m","Istantanea","V, S","2d8","Fino a sei creature recuperano 2d8 + modificatore PV.","","+1d8 per slot superiore."],["Protezione dal veleno","2","Abiurazione","Chierico, Druido, Paladino, Ranger","1 azione","Contatto","1 ora","V, S","","Neutralizzi un veleno, e il bersaglio ha vantaggio ai TS e resistenza ai danni da veleno.","",""],["Raffica di vento","2","Evocazione","Druido, Mago, Stregone","1 azione","Linea 18 m","Conc. 1 min","V, S, M","","Vento forte spinge le creature, disperde gas e spegne fiamme: TS su For.","C",""],["Raggio di indebolimento","2","Necromanzia","Mago, Stregone, Warlock","1 azione","18 m","Conc. 1 min","V, S","","Un raggio nero dimezza i danni d'arma basati su Forza: TS su Cos.","C",""],["Raggio di luna","2","Evocazione","Druido","1 azione","36 m","Conc. 1 min","V, S, M","2d10","Un cilindro di luce lunare: danni radianti a chi vi entra, TS su Cos dimezza.","C","+1d10 per slot superiore."],["Raggio rovente","2","Evocazione","Mago, Stregone","1 azione","36 m","Istantanea","V, S","2d6","Tre raggi di fuoco, ognuno con il suo tiro per colpire.","","+1 raggio per slot superiore."],["Ragnatela","2","Evocazione","Mago, Stregone","1 azione","18 m","Conc. 1 ora","V, S, M","","Ragnatele appiccicose in un cubo di 6 m: terreno difficile, TS su Des o trattenuti.","C",""],["Riposo gentile","2","Necromanzia","Chierico, Mago, Warlock","1 azione","Contatto","10 giorni","V, S, M","","Proteggi un cadavere da decomposizione e non-morte, allungando i tempi di resurrezione.","R",""],["Ristorare minore","2","Abiurazione","Bardo, Chierico, Druido, Paladino, Ranger","1 azione","Contatto","Istantanea","V, S","","Termina una malattia o una condizione tra accecato, assordato, paralizzato, avvelenato.","",""],["Scurovisione","2","Trasmutazione","Druido, Mago, Ranger, Stregone","1 azione","Contatto","8 ore","V, S, M","","Il bersaglio vede al buio fino a 18 m.","",""],["Serratura arcana","2","Abiurazione","Mago","1 azione","Contatto","Permanente","V, S, M (25 mo)","","Chiudi magicamente una porta o contenitore: CD +10 a scassinare, parola d'ordine lo apre.","",""],["Sfera fiammeggiante","2","Evocazione","Druido, Mago, Stregone","1 azione","18 m","Conc. 1 min","V, S, M","2d6","Una sfera di fuoco rotolante brucia chi le sta vicino: TS su Des dimezza.","C","+1d6 per slot superiore."],["Sfocatura","2","Illusione","Mago, Stregone","1 azione","Personale","Conc. 1 min","V, S","","Il tuo corpo è sfocato: gli attacchi contro di te hanno svantaggio.","C",""],["Silenzio","2","Illusione","Bardo, Chierico, Ranger","1 azione","36 m","Conc. 10 min","V, S","","Sfera di 6 m senza suono: niente incantesimi con componente verbale.","CR",""],["Suggestione","2","Ammaliamento","Bardo, Mago, Stregone, Warlock","1 azione","9 m","Conc. 8 ore","V, M","","Suggerisci un corso d'azione ragionevole: TS su Sag per resistere.","C",""],["Trova cavalcatura","2","Evocazione","Paladino","10 minuti","9 m","Istantanea","V, S","","Evocato uno spirito in forma di cavalcatura fedele e intelligente.","",""],["Trova trappole","2","Divinazione","Chierico, Druido, Ranger","1 azione","36 m","Istantanea","V, S","","Percepisci la presenza di trappole entro gittata e in linea di vista.","",""],["Trucco della corda","2","Trasmutazione","Mago","1 azione","Contatto","1 ora","V, S, M","","Una corda sale in uno spazio extradimensionale nascosto dove rifugiarsi.","",""],["Vedere invisibilità","2","Divinazione","Bardo, Mago, Stregone, Warlock","1 azione","Personale","1 ora","V, S, M","","Vedi creature e oggetti invisibili e nel Piano Etereo entro 18 m.","",""],["Zona di verità","2","Ammaliamento","Bardo, Chierico, Paladino","1 azione","18 m","10 minuti","V, S","","In una sfera di 4,5 m non si può mentire deliberatamente: TS su Carisma.","",""],["Animare morti","3","Necromanzia","Chierico, Mago, Warlock","1 minuto","3 m","Istantanea","V, S","","Crei uno scheletro o zombie da resti umanoidi, sotto il tuo controllo per 24 ore.","","Più non morti per slot superiore."],["Arma elementale","3","Trasmutazione","Druido, Mago, Paladino, Stregone, Warlock","1 azione","Contatto","Conc. 1 ora","V, S","1d4","Un'arma diventa magica +1 e infligge +1d4 danni elementali a scelta.","C","Bonus e danni maggiori con slot superiori."],["Camminare sull'acqua","3","Trasmutazione","Chierico, Druido, Ranger, Stregone","1 azione","9 m","1 ora","V, S","","Fino a dieci creature camminano su liquidi come su terra solida.","R",""],["Capanna minuscola","3","Evocazione","Bardo, Mago, Warlock","1 minuto","Personale, cupola 3 m","8 ore","V, S, M","","Una cupola di forza opaca protegge il gruppo, asciutta e confortevole.","R",""],["Cavalcatura fantasmatica","3","Illusione","Mago","1 minuto","9 m","1 ora","V, S","","Una cavalcatura quasi reale, velocissima, per un'ora.","R",""],["Cerchio magico","3","Abiurazione","Chierico, Mago, Paladino, Warlock","1 minuto","3 m","1 ora","V, S, M","","Un cerchio di 3 m tiene fuori (o dentro) tipi di creature scelti.","","Durata +1 ora per slot superiore."],["Chiamare fulmine","3","Evocazione","Druido","1 azione","36 m","Conc. 10 min","V, S","3d10","Una nube temporalesca: richiami fulmini su punti a terra, TS su Des dimezza.","C","+1d10 per slot superiore."],["Chiaroveggenza","3","Divinazione","Bardo, Chierico, Mago, Stregone","10 minuti","1,5 km","Conc. 10 min","V, S, M","","Un sensore invisibile ti fa vedere o sentire un luogo lontano.","C",""],["Controincantesimo","3","Abiurazione","Mago, Stregone, Warlock","1 reazione","18 m","Istantanea","S","","Interrompi un incantesimo in lancio; per quelli più forti serve una prova.","","Slot più alto = interrompe incantesimi più forti."],["Creare cibo e acqua","3","Evocazione","Chierico, Paladino","1 azione","9 m","Istantanea","V, S","","Crei cibo e acqua sufficienti per quindici persone per un giorno.","",""],["Crescita vegetale","3","Trasmutazione","Bardo, Druido, Ranger","1 azione o 8 ore","45 m","Istantanea","V, S","","Le piante crescono fitte e difficili, oppure i raccolti raddoppiano.","",""],["Dissolvi magie","3","Abiurazione","Bardo, Chierico, Mago, Stregone, Warlock","1 azione","36 m","Istantanea","V, S","","Termina effetti magici sul bersaglio, con prova per i più forti.","","Slot più alto = termina effetti più forti."],["Evocare animali","3","Evocazione","Druido, Ranger","1 azione","18 m","Conc. 1 ora","V, S, M","","Evocati spiriti bestiali che combattono per te: tante bestie piccole o una grande.","C","Più bestie con slot superiori."],["Faro di speranza","3","Abiurazione","Chierico","1 azione","9 m","Conc. 1 min","V, S","","Alleati scelti: vantaggio ai TS su Sag e morte, e cure massimizzate.","C",""],["Finta morte","3","Necromanzia","Bardo, Chierico, Druido, Mago","1 azione","Contatto","1 ora","V, S, M","","Il bersaglio sembra morto: cieco, incapacitato, resistente a tutti i danni tranne psichici.","R",""],["Fondersi nella pietra","3","Trasmutazione","Chierico, Druido","1 azione","Contatto","8 ore","V, S","","Entri in una parete di pietra e vi resti nascosto, percependo l'esterno.","R",""],["Forma gassosa","3","Trasmutazione","Mago, Stregone, Warlock","1 azione","Contatto","Conc. 1 ora","V, S, M","","Il bersaglio diventa nebbia: vola lentamente e passa dalle fessure.","C",""],["Fulmine","3","Evocazione","Mago, Stregone","1 azione","Linea 30 m","Istantanea","V, S, M","8d6","Linea di fulmini: danni da fulmine, TS su Des dimezza.","","+1d6 per slot superiore."],["Glifo di interdizione","3","Abiurazione","Bardo, Chierico, Mago","1 ora","Contatto","Fino a innesco","V, S, M (200 mo)","5d8","Un glifo trappola esplode o rilascia un incantesimo su chi lo attiva.","","+1d8 per slot superiore."],["Immagine maggiore","3","Illusione","Bardo, Mago, Stregone, Warlock","1 azione","36 m","Conc. 10 min","V, S, M","","Un'illusione completa di suoni e odori, grande fino a un cubo di 6 m.","C",""],["Inviare","3","Evocazione","Bardo, Chierico, Mago","1 azione","Illimitata","1 round","V, S","","Un messaggio breve raggiunge una creatura conosciuta ovunque, con risposta.","",""],["Lentezza","3","Trasmutazione","Mago, Stregone","1 azione","36 m","Conc. 1 min","V, S, M","","Fino a sei creature rallentate: metà velocità, -2 CA/TS Des, un'azione sola: TS su Sag.","C",""],["Linguaggi","3","Divinazione","Bardo, Chierico, Mago, Stregone, Warlock","1 azione","Contatto","1 ora","V, M","","Il bersaglio capisce e parla qualsiasi lingua.","",""],["Luce diurna","3","Evocazione","Chierico, Druido, Paladino, Ranger, Stregone","1 azione","18 m","1 ora","V, S","","Luce solare intensa in una sfera di 18 m, dissipa oscurità magica inferiore.","",""],["Maledizione","3","Necromanzia","Bardo, Chierico, Mago, Warlock","1 azione","Contatto","Conc. 1 min","V, S","","Maledici una creatura: svantaggi, danni extra o azioni perse; TS su Sag.","C","Durata maggiore con slot superiori."],["Manto del crociato","3","Evocazione","Paladino","1 azione","Personale","Conc. 1 min","V, S","1d4","Alleati entro 9 m infliggono +1d4 danni radianti con le armi.","C",""],["Motivo ipnotico","3","Illusione","Bardo, Mago, Stregone, Warlock","1 azione","36 m","Conc. 1 min","S, M","","Colori vorticosi in un cubo di 9 m: affascinati e incapacitati, TS su Sag.","C",""],["Muro di vento","3","Evocazione","Druido, Mago, Ranger","1 azione","36 m","Conc. 1 min","V, S, M","","Un muro d'aria devia frecce, gas e creature piccole volanti.","C",""],["Non individuazione","3","Abiurazione","Bardo, Mago, Ranger","1 azione","Contatto","8 ore","V, S, M (25 mo)","","Il bersaglio è nascosto a divinazioni e scrutamenti magici.","",""],["Nube puzzolente","3","Evocazione","Bardo, Mago, Stregone","1 azione","27 m","Conc. 1 min","V, S, M","","Gas nauseante in sfera di 6 m: TS su Cos o si perde l'azione.","C",""],["Palla di fuoco","3","Evocazione","Mago, Stregone","1 azione","45 m","Istantanea","V, S, M","8d6","Esplosione in sfera di 6 m: danni da fuoco, TS su Des dimezza.","","+1d6 per slot superiore."],["Parlare con i morti","3","Necromanzia","Bardo, Chierico","1 azione","3 m","10 minuti","V, S, M","","Poni fino a cinque domande a un cadavere, che risponde con ciò che sapeva in vita.","",""],["Parlare con le piante","3","Trasmutazione","Bardo, Druido, Ranger","1 azione","Personale, 9 m","10 minuti","V, S","","Le piante rispondono e possono rendere il terreno facile o difficile per te.","",""],["Parola guaritrice di massa","3","Evocazione","Bardo, Chierico","1 azione bonus","18 m","Istantanea","V","1d4","Fino a sei creature recuperano 1d4 + modificatore di incantatore PV.","","+1d4 per slot superiore."],["Paura","3","Illusione","Bardo, Mago, Stregone, Warlock","1 azione","Cono 9 m","Conc. 1 min","V, S, M","","Creature nel cono lasciano cadere gli oggetti e fuggono spaventate: TS su Sag.","C",""],["Protezione dall'energia","3","Abiurazione","Chierico, Druido, Mago, Ranger, Stregone","1 azione","Contatto","Conc. 1 ora","V, S","","Resistenza a un tipo di danno tra acido, freddo, fuoco, fulmine, tuono.","C",""],["Respirare sott'acqua","3","Trasmutazione","Druido, Mago, Ranger, Stregone","1 azione","9 m","24 ore","V, S, M","","Fino a dieci creature respirano sott'acqua.","R",""],["Rianimare morti","3","Necromanzia","Chierico, Paladino","1 azione","Contatto","Istantanea","V, S, M (300 mo)","","Riporta in vita una creatura morta da non più di 1 minuto, con 1 PV.","",""],["Rimuovi maledizione","3","Abiurazione","Chierico, Mago, Paladino, Warlock","1 azione","Contatto","Istantanea","V, S","","Termina tutte le maledizioni su una creatura o oggetto.","",""],["Spiriti guardiani","3","Evocazione","Chierico","1 azione","Personale, raggio 4,5 m","Conc. 10 min","V, S, M","3d8","Spiriti protettivi rallentano i nemici vicini: danni radianti o necrotici, TS su Sag dimezza.","C","+1d8 per slot superiore."],["Svanire e riapparire","3","Trasmutazione","Mago, Stregone","1 azione","Personale","1 minuto","V, S","","A fine turno puoi svanire nel Piano Etereo e riapparire vicino.","",""],["Tempesta di nevischio","3","Evocazione","Druido, Mago, Stregone","1 azione","45 m","Conc. 1 min","V, S, M","","Nevischio in un cilindro: vista oscurata, terreno difficile, concentrazione a rischio.","C",""],["Tocco vampirico","3","Necromanzia","Mago, Warlock","1 azione","Personale","Conc. 1 min","V, S","3d6","Attacco necrotico a contatto che ti cura per metà dei danni.","C","+1d6 per slot superiore."],["Velocità","3","Trasmutazione","Mago, Stregone","1 azione","9 m","Conc. 1 min","V, S, M","","Un alleato: velocità doppia, +2 CA, vantaggio ai TS su Des e un'azione extra limitata.","C",""],["Volare","3","Trasmutazione","Mago, Stregone, Warlock","1 azione","Contatto","Conc. 10 min","V, S, M","","Il bersaglio ottiene velocità di volo di 18 m.","C","+1 bersaglio per slot superiore."],["Assassino fantasmatico","4","Illusione","Mago, Stregone, Warlock","1 azione","36 m","Conc. 1 min","V, S","4d10","La paura peggiore del bersaglio lo attacca nella mente: danni psichici, TS su Sag/Int.","C",""],["Bandire","4","Abiurazione","Chierico, Mago, Paladino, Stregone, Warlock","1 azione","18 m","Conc. 1 min","V, S, M","","Una creatura è bandita in un semipiano o nel suo piano d'origine: TS su Car.","C","+1 bersaglio per slot superiore."],["Confusione","4","Ammaliamento","Bardo, Druido, Mago, Stregone","1 azione","27 m","Conc. 1 min","V, S, M","","Creature in sfera di 3 m agiscono a caso: TS su Sag.","C","Raggio +1,5 m per slot superiore."],["Controllare acqua","4","Trasmutazione","Chierico, Druido, Mago","1 azione","90 m","Conc. 10 min","V, S, M","","Alzi, abbassi, dividi o rendi vorticosa una massa d'acqua.","C",""],["Costrizione al movimento","4","Ammaliamento","Bardo","1 azione","9 m","Conc. 1 min","V, S","","Creature vicine si muovono nella direzione che indichi: TS su Sag.","C",""],["Divinazione","4","Divinazione","Chierico","1 azione","Personale","Istantanea","V, S, M (25 mo)","","Un'entità risponde con verità a una domanda su un evento entro 7 giorni.","R",""],["Dominare bestia","4","Ammaliamento","Druido, Mago, Stregone","1 azione","18 m","Conc. 1 min","V, S","","Controlli telepaticamente una bestia: TS su Sag.","C","Durata maggiore con slot superiori."],["Evocare elementali minori","4","Evocazione","Druido, Mago, Stregone, Warlock","1 minuto","27 m","Conc. 1 ora","V, S, M","","Evocati elementali minori che combattono per te.","C","Più elementali con slot superiori."],["Evocare esseri silvani","4","Evocazione","Druido, Ranger","1 minuto","27 m","Conc. 1 ora","V, S, M","","Evocati fatati che combattono per te.","C","Più fatati con slot superiori."],["Fabbricare","4","Trasmutazione","Mago","10 minuti","9 m","Istantanea","V, S","","Trasformi materie prime in un prodotto finito, se sai come si fa.","",""],["Forziere segreto","4","Evocazione","Mago","1 azione","Contatto","60 giorni","V, S, M (5050 mo)","","Nascondi un forziere nel Piano Etereo e richiamalo a volontà.","",""],["Guardiano della fede","4","Evocazione","Chierico","1 azione","9 m","8 ore","V","20","Un guardiano spettrale colpisce i nemici che gli passano vicino con danni radianti.","",""],["Insetto gigante","4","Trasmutazione","Druido","1 azione","9 m","Conc. 10 min","V, S","","Trasformi insetti in versioni giganti sotto il tuo controllo.","C","Più insetti con slot superiori."],["Invisibilità superiore","4","Illusione","Bardo, Mago, Stregone","1 azione","Contatto","Conc. 1 min","V, S","","Invisibile anche attaccando e lanciando incantesimi.","C",""],["Libertà di movimento","4","Abiurazione","Bardo, Chierico, Druido, Ranger","1 azione","Contatto","1 ora","V, S","","Il bersaglio si muove liberamente: niente paralisi, trattenute o rallentamenti magici.","",""],["Localizzare creatura","4","Divinazione","Bardo, Chierico, Druido, Mago, Paladino, Ranger, Stregone","1 azione","Personale","Conc. 1 ora","V, S, M","","Percepisci direzione verso una creatura conosciuta entro 300 m.","C",""],["Modificare pietra","4","Trasmutazione","Chierico, Druido, Mago","1 azione","Contatto","Istantanea","V, S","","Dai forma a un blocco di pietra in una forma a scelta.","",""],["Muro di fuoco","4","Evocazione","Druido, Mago, Stregone","1 azione","36 m","Conc. 1 min","V, S, M","5d8","Un muro di fiamme danneggia chi lo attraversa o vi resta vicino: TS su Des dimezza.","C","+1d8 per slot superiore."],["Occhio arcano","4","Divinazione","Mago","1 azione","9 m","Conc. 1 ora","V, S","","Un occhio invisibile esplora per te, vedendo anche al buio.","C",""],["Pelle di pietra","4","Abiurazione","Druido, Mago, Ranger, Stregone","1 azione","Contatto","Conc. 1 ora","V, S, M (100 mo)","","Resistenza ai danni fisici non magici.","C",""],["Polimorfismo","4","Trasmutazione","Bardo, Druido, Mago, Stregone","1 azione","18 m","Conc. 1 ora","V, S, M","","Trasforma una creatura in una bestia a scelta: TS su Sag per i non consenzienti.","C",""],["Porta dimensionale","4","Evocazione","Bardo, Mago, Stregone, Warlock","1 azione","150 m","Istantanea","V","","Ti teletrasporti con un compagno consenziente fino a 150 m.","",""],["Prosciugamento vegetale","4","Necromanzia","Druido, Mago, Stregone, Warlock","1 azione","9 m","Istantanea","V, S","8d8","Energia necrotica prosciuga una creatura: danni, TS su Cos dimezza; piante svantaggiate.","","+1d8 per slot superiore."],["Protezione dalla morte","4","Abiurazione","Chierico, Paladino","1 azione","Contatto","8 ore","V, S","","La prima volta che il bersaglio scenderebbe a 0 PV, resta a 1 PV.","",""],["Scudo di fuoco","4","Evocazione","Mago, Stregone","1 azione","Personale","10 minuti","V, S","2d8","Fiamme ti proteggono: resistenza a freddo o fuoco e danni a chi ti colpisce in mischia.","",""],["Segugio fedele","4","Evocazione","Mago","1 azione","9 m","8 ore","V, S","4d8","Un cane spettrale invisibile sorveglia e attacca gli intrusi.","R",""],["Sfera elastica","4","Abiurazione","Mago, Stregone","1 azione","18 m","Conc. 1 min","V, S, M","","Una sfera di forza intrappola una creatura media o più piccola: TS su Des.","C",""],["Tempesta di ghiaccio","4","Evocazione","Druido, Mago, Stregone","1 azione","90 m","Istantanea","V, S, M","2d8+4d6","Grandine in cilindro di 6 m: danni contundenti e da freddo, terreno difficile.","","+1d8 contundenti per slot superiore."],["Tentacoli neri","4","Evocazione","Mago, Stregone, Warlock","1 azione","27 m","Conc. 1 min","V, S, M","3d6","Tentacoli in un quadrato di 6 m afferrano e schiacciano: TS su Des.","C",""],["Terreno allucinatorio","4","Illusione","Bardo, Mago, Warlock","1 azione","90 m","24 ore","V, S, M","","Il paesaggio sembra diverso: paludi, rovine, foreste illusorie.","",""],["Vite afferrante","4","Evocazione","Druido, Ranger","1 azione bonus","9 m","Conc. 1 min","V, S","4d8","Una vite spettrale afferra e trascina una creatura: TS su Des.","C",""],["Animare oggetti","5","Trasmutazione","Bardo, Mago, Stregone","1 azione","36 m","Conc. 1 min","V, S","","Fino a dieci oggetti si animano e attaccano per te.","C","+2 oggetti per slot superiore."],["Blocca mostri","5","Ammaliamento","Bardo, Mago, Stregone, Warlock","1 azione","27 m","Conc. 1 min","V, S","","Una creatura resta paralizzata se fallisce il TS su Saggezza.","C","+1 bersaglio per slot superiore."],["Cerchio di teletrasporto","5","Evocazione","Bardo, Mago, Stregone, Warlock","1 minuto","3 m","1 round","V, M","","Apri un portale verso un cerchio di teletrasporto permanente conosciuto.","",""],["Colonna di fiamme","5","Evocazione","Chierico","1 azione","18 m","Istantanea","V, S","4d6+4d6","Fiamme divine in cilindro di 3 m: danni fuoco e radianti, TS su Des dimezza.","","+1d6 per slot superiore."],["Comunione","5","Divinazione","Chierico","1 minuto","Personale","1 minuto","V, S","","Tre domande a cui un'entità divina risponde sì o no.","R",""],["Comunione con la natura","5","Divinazione","Druido, Ranger","1 minuto","Personale","Istantanea","V, S","","Apprendi tre fatti sul territorio entro 1,5 km (o 9 km sottoterra).","R",""],["Cono di freddo","5","Evocazione","Mago, Stregone","1 azione","Cono 18 m","Istantanea","V, S, M","8d8","Freddo glaciale a cono: danni da freddo, TS su Cos dimezza.","","+1d8 per slot superiore."],["Conoscenza delle leggende","5","Divinazione","Bardo, Chierico, Mago","10 minuti","Personale","Istantanea","V, S, M (250 mo)","","Apprendi leggende su una persona, luogo o oggetto nominato.","",""],["Contagio","5","Necromanzia","Chierico, Druido","1 azione","Contatto","7 giorni","V, S","","Infetti una creatura con una malattia a scelta tra sei effetti debilitanti.","",""],["Contattare altri piani","5","Divinazione","Mago, Warlock","1 minuto","Personale","1 minuto","V, S","","Poni cinque domande a un'entità extraplanare, rischiando la follia.","R",""],["Creazione","5","Illusione","Mago, Stregone","1 minuto","9 m","Varia","V, S, M","","Crei materia non vivente: vegetale dura a lungo, minerale e metallo poco.","",""],["Cura ferite di massa","5","Evocazione","Bardo, Chierico, Druido","1 azione","18 m","Istantanea","V, S","3d8","Fino a sei creature recuperano 3d8 + modificatore PV.","","+1d8 per slot superiore."],["Depistaggio","5","Illusione","Bardo, Mago, Stregone","1 azione","Personale","Conc. 1 ora","V, S","","Diventi invisibile e crei un tuo duplicato illusorio che si muove e parla.","C",""],["Dissolvi bene e male","5","Abiurazione","Chierico, Paladino","1 azione","Personale","Conc. 1 min","V, S","","Termini fascino/paura/possessione o bandisci una creatura extraplanare toccata.","C",""],["Dominare persona","5","Ammaliamento","Bardo, Mago, Stregone","1 azione","18 m","Conc. 1 min","V, S","","Controlli telepaticamente un umanoide: TS su Sag.","C","Durata maggiore con slot superiori."],["Evocare elementale","5","Evocazione","Druido, Mago, Stregone, Warlock","1 minuto","27 m","Conc. 1 ora","V, S, M","","Evocato un elementale che combatte per te; se perdi la concentrazione può ribellarsi.","C","Elementale più forte con slot superiori."],["Geas","5","Ammaliamento","Bardo, Chierico, Druido, Mago, Paladino","1 minuto","18 m","30 giorni","V","5d10","Imponi un compito: disobbedire infligge danni psichici ogni giorno; TS su Sag.","",""],["Guscio anti-vita","5","Abiurazione","Druido","1 azione","Personale, raggio 3 m","Conc. 1 ora","V, S","","Una barriera impedisce alle creature viventi di avvicinarsi a te.","C",""],["Legame planare","5","Abiurazione","Bardo, Chierico, Mago, Warlock","1 ora","18 m","24 ore","V, S, M (1000 mo)","","Vincoli un celestiale, elementale, fatato o immondo al tuo servizio: TS su Car.","","Durata maggiore con slot superiori."],["Legame telepatico","5","Divinazione","Mago, Warlock","1 azione","9 m","1 ora","V, S, M","","Fino a otto creature comunicano telepaticamente a qualsiasi distanza sullo stesso piano.","R",""],["Mano arcana","5","Evocazione","Mago, Stregone","1 azione","36 m","Conc. 1 min","V, S, M","4d8","Una mano di forza enorme afferra, spinge, para o colpisce.","C",""],["Modificare memoria","5","Ammaliamento","Bardo, Mago","1 azione","9 m","Conc. 1 min","V, S","","Alteri i ricordi recenti di una creatura: TS su Sag.","C","Ricordi più vecchi con slot superiori."],["Muro di forza","5","Evocazione","Mago","1 azione","36 m","Conc. 10 min","V, S, M","","Un muro invisibile e indistruttibile blocca passaggio e incantesimi.","C",""],["Muro di pietra","5","Evocazione","Druido, Mago, Stregone","1 azione","36 m","Conc. 10 min","V, S","","Un muro di pietra modellabile; se mantieni la concentrazione diventa permanente.","C",""],["Nube mortale","5","Evocazione","Mago, Stregone","1 azione","36 m","Conc. 10 min","V, S","5d8","Gas velenoso in sfera di 6 m che si sposta: danni da veleno, TS su Cos dimezza.","C","+1d8 per slot superiore."],["Passapareti","5","Trasmutazione","Mago, Stregone, Warlock","1 azione","9 m","1 ora","V, S, M","","Apri un passaggio attraverso legno, gesso o pietra.","",""],["Passo tra alberi","5","Evocazione","Druido, Ranger","1 azione","Contatto","Conc. 1 min","V, S","","Entri in un albero ed esci da un altro entro 150 m, più volte.","C",""],["Piaga degli insetti","5","Evocazione","Chierico, Druido, Stregone","1 azione","90 m","Conc. 10 min","V, S","4d10","Sciami di locuste in sfera di 6 m: danni perforanti e vista oscurata, TS su Cos dimezza.","C","+1d10 per slot superiore."],["Reincarnazione","5","Trasmutazione","Druido","1 ora","Contatto","Istantanea","V, S, M (1000 mo)","","Un'anima torna in un nuovo corpo adulto di razza casuale.","",""],["Rialzare i morti","5","Necromanzia","Bardo, Chierico, Paladino","1 ora","Contatto","Istantanea","V, S, M (500 mo)","","Riporti in vita una creatura morta da non più di 10 giorni, indebolita per giorni.","",""],["Ristorare superiore","5","Abiurazione","Bardo, Chierico, Druido","1 azione","Contatto","Istantanea","V, S, M (100 mo)","","Termini fascino, pietrificazione, maledizione, riduzione di caratteristica o PF massimi.","",""],["Risveglio","5","Trasmutazione","Bardo, Druido","8 ore","Contatto","Istantanea","V, S, M (1000 mo)","","Una bestia o pianta guadagna intelligenza, parola e legame con te.","",""],["Santificare","5","Evocazione","Chierico","24 ore","Contatto","Permanente","V, S, M (1000 mo)","","Consacri un'area: non morti, immondi e celestiali non vi entrano, più un effetto extra a scelta.","",""],["Scrutare","5","Divinazione","Bardo, Chierico, Druido, Mago, Stregone, Warlock","10 minuti","Illimitata","Conc. 10 min","V, S, M (1000 mo)","","Osservi e ascolti una creatura lontana: TS su Sag per resistere.","C",""],["Sembianze","5","Illusione","Bardo, Mago, Stregone","1 azione","9 m","8 ore","V, S","","Cambi l'aspetto di fino a dieci creature consenzienti.","",""],["Sogno","5","Illusione","Bardo, Mago, Warlock","1 minuto","Speciale","8 ore","V, S","","Entri nei sogni di una creatura per comunicare o tormentarla.","",""],["Telecinesi","5","Trasmutazione","Mago, Stregone","1 azione","18 m","Conc. 10 min","V, S","","Sposti creature e oggetti con la mente, con prove contrapposte.","C",""],["Alleato planare","6","Evocazione","Chierico","10 minuti","18 m","Istantanea","V, S","","Chiedi aiuto a un'entità extraplanare, negoziando il pagamento.","",""],["Banchetto degli eroi","6","Evocazione","Chierico, Druido","10 minuti","9 m","Istantanea","V, S, M (1000 mo)","","Un banchetto per dodici: cure, immunità a veleno/paura e PV massimi aumentati per 24 ore.","",""],["Barriera di lame","6","Evocazione","Chierico","1 azione","27 m","Conc. 10 min","V, S","6d10","Lame vorticose in un muro: danni taglienti a chi lo attraversa, TS su Des dimezza.","C",""],["Camminare nel vento","6","Trasmutazione","Druido","1 minuto","9 m","8 ore","V, S, M","","Tu e fino a dieci alleati diventate nebbia veloce come il vento.","",""],["Carne in pietra","6","Trasmutazione","Mago, Stregone, Warlock","1 azione","18 m","Conc. 1 min","V, S, M","","Una creatura si pietrifica gradualmente: TS su Cos ripetuti.","C",""],["Catena di fulmini","6","Evocazione","Mago, Stregone","1 azione","45 m","Istantanea","V, S, M","10d8","Un fulmine colpisce un bersaglio e salta a tre altri vicini: TS su Des dimezza.","","+1 bersaglio per slot superiore."],["Cerchio della morte","6","Necromanzia","Mago, Stregone, Warlock","1 azione","45 m","Istantanea","V, S, M (500 mo)","8d6","Energia negativa in sfera di 18 m: danni necrotici, TS su Cos dimezza.","","+2d6 per slot superiore."],["Contingenza","6","Evocazione","Mago","10 minuti","Personale","10 giorni","V, S, M (1500 mo)","","Prepari un incantesimo che scatta automaticamente a una condizione scelta.","",""],["Creare non morti","6","Necromanzia","Chierico, Mago, Warlock","1 minuto","3 m","Istantanea","V, S, M","","Crei ghoul (o non morti più potenti con slot superiori) sotto il tuo controllo.","","Non morti più forti con slot superiori."],["Devastazione","6","Necromanzia","Chierico","1 azione","18 m","Istantanea","V, S","14d6","Una malattia magica devastante: danni necrotici e PF massimi ridotti, TS su Cos dimezza.","",""],["Disintegrazione","6","Trasmutazione","Mago, Stregone","1 azione","18 m","Istantanea","V, S, M","10d6+40","Un raggio disintegra materia e creature: danni da forza, TS su Des per evitarli.","","+3d6 per slot superiore."],["Evocare fatato","6","Evocazione","Druido, Warlock","1 minuto","27 m","Conc. 1 ora","V, S","","Evocato un fatato che combatte per te.","C","Fatato più forte con slot superiori."],["Evocazione istantanea","6","Evocazione","Mago","1 minuto","Personale","Permanente","V, S, M (1000 mo)","","Contrassegni un oggetto: pronunciando la parola lo richiami da ovunque.","R",""],["Globo di invulnerabilità","6","Abiurazione","Mago, Stregone","1 azione","Personale, raggio 3 m","Conc. 1 min","V, S","","Una barriera blocca gli incantesimi di 5° livello o inferiore lanciati da fuori.","C","Blocca livelli più alti con slot superiori."],["Guardie e interdizioni","6","Abiurazione","Bardo, Mago","10 minuti","Contatto","24 ore","V, S, M","","Proteggi una dimora con nebbia, ragnatele, porte false e un effetto extra.","",""],["Guarigione","6","Evocazione","Chierico, Druido","1 azione","18 m","Istantanea","V, S","","Una creatura recupera 70 PV e guarisce da cecità, sordità e malattie.","","+10 PV per slot superiore."],["Illusione programmata","6","Illusione","Bardo, Mago","1 azione","36 m","Permanente","V, S, M (25 mo)","","Un'illusione completa si attiva a una condizione scelta.","",""],["Interdizione","6","Abiurazione","Chierico","10 minuti","Contatto","1 giorno","V, S, M (1000 mo)","","Proteggi un'area da teletrasporti e viaggi planari, con parola d'ordine.","R",""],["Muovere terra","6","Trasmutazione","Druido, Mago, Stregone","1 azione","36 m","Conc. 2 ore","V, S, M","","Modelli lentamente terra e roccia sciolta in un'area enorme.","C",""],["Muro di ghiaccio","6","Evocazione","Mago, Stregone","1 azione","36 m","Conc. 10 min","V, S, M","10d6","Un muro di ghiaccio danneggia chi lo attraversa e blocca il passaggio.","C","+2d6 per slot superiore."],["Muro di spine","6","Evocazione","Druido","1 azione","36 m","Conc. 10 min","V, S","7d8","Un muro di rovi spinosi: attraversarlo infligge danni perforanti.","C","+1d8 per slot superiore."],["Occhio malvagio","6","Necromanzia","Bardo, Mago, Stregone, Warlock","1 azione","18 m","Conc. 1 min","V, S","","Ogni turno il tuo sguardo addormenta, spaventa o fa star male una creatura: TS su Sag.","C",""],["Parola di richiamo","6","Evocazione","Chierico","1 azione","1,5 m","Istantanea","V","","Ti teletrasporti con gli alleati vicini in un santuario designato.","",""],["Portale arcano","6","Evocazione","Mago, Stregone, Warlock","1 azione","150 m","Conc. 10 min","V, S","","Due portali collegati permettono di passare da un punto all'altro.","C",""],["Raggio di sole","6","Evocazione","Chierico, Druido, Mago, Stregone","1 azione","18 m","Conc. 1 min","V, S, M","6d8","Un raggio di luce solare acceca e brucia: danni radianti, TS su Cos dimezza.","C",""],["Suggestione di massa","6","Ammaliamento","Bardo, Mago, Stregone, Warlock","1 azione","18 m","24 ore","V, M","","Suggerisci un corso d'azione a fino a dodici creature: TS su Sag.","","Durata maggiore con slot superiori."],["Trasporto tramite piante","6","Evocazione","Druido","1 azione","3 m","1 round","V, S","","Entri in una pianta ed esci da un'altra dello stesso tipo a qualsiasi distanza.","",""],["Trovare la via","6","Divinazione","Bardo, Chierico, Druido","1 minuto","Personale","Conc. 1 giorno","V, S, M","","Conosci la via più breve verso una destinazione nominata sullo stesso piano.","C",""],["Visione del vero","6","Divinazione","Bardo, Chierico, Mago, Stregone, Warlock","1 azione","Contatto","1 ora","V, S, M (25 mo)","","Vedi attraverso illusioni, invisibilità, oscurità magica e nel Piano Etereo entro 36 m.","",""],["Dito della morte","7","Necromanzia","Mago, Stregone, Warlock","1 azione","18 m","Istantanea","V, S","7d8+30","Energia negativa devastante: danni necrotici, TS su Cos dimezza; chi muore diventa zombie.","",""],["Etereità","7","Trasmutazione","Bardo, Chierico, Mago, Stregone, Warlock","1 azione","Personale","8 ore","V, S","","Entri nel Piano Etereo e ti muovi attraverso la materia.","",""],["Evocare celestiale","7","Evocazione","Chierico, Paladino","1 minuto","27 m","Conc. 1 ora","V, S","","Evocato un celestiale che combatte per te.","C","Celestiale più forte con slot superiori."],["Gabbia di forza","7","Evocazione","Bardo, Mago, Warlock","1 azione","30 m","1 ora","V, S, M (1500 mo)","","Una prigione di forza invisibile e indistruttibile intrappola le creature dentro.","",""],["Inversione di gravità","7","Trasmutazione","Druido, Mago, Stregone","1 azione","30 m","Conc. 1 min","V, S, M","","La gravità si inverte in un cilindro di 15 m: tutto cade verso l'alto.","C",""],["Miraggio arcano","7","Illusione","Bardo, Druido, Mago","10 minuti","Personale, 1,5 km","10 giorni","V, S","","Trasformi illusoriamente il paesaggio con elementi tangibili.","",""],["Palla di fuoco ritardata","7","Evocazione","Mago, Stregone","1 azione","45 m","Conc. 1 min","V, S","12d6","Una perlina luminosa esplode quando vuoi, crescendo di potenza ogni round.","C","+1d6 per round e per slot superiore."],["Parola divina","7","Evocazione","Chierico","1 azione bonus","9 m","Istantanea","V, S","","Una parola sacra stordisce, acceca, assorda o uccide a seconda dei PV: TS su Car.","",""],["Proiettare immagine","7","Illusione","Bardo, Mago","1 azione","800 km","Conc. 1 giorno","V, S","","Un tuo duplicato illusorio lontano vede, sente e parla per te.","C",""],["Resurrezione","7","Necromanzia","Bardo, Chierico","1 ora","Contatto","Istantanea","V, S, M (1000 mo)","","Riporti in vita una creatura morta da non più di 100 anni, anche senza corpo intero.","",""],["Rigenerazione","7","Trasmutazione","Bardo, Chierico, Druido","1 minuto","Contatto","1 ora","V, S, M","4d8+15","Cura 4d8+15 PV e rigenera parti del corpo recise in 2 minuti.","",""],["Sequestro","7","Trasmutazione","Mago","1 azione","Contatto","Fino a innesco","V, S, M","","Nascondi una creatura consenziente in animazione sospesa, invisibile a divinazioni.","",""],["Simbolo","7","Abiurazione","Bardo, Chierico, Mago, Warlock","1 minuto","Contatto","Fino a innesco","V, S, M (1000 mo)","10d10","Un glifo nascosto scatta con morte, discordia, paura, sonno, stordimento o altro.","",""],["Simulacro","7","Illusione","Mago","12 ore","Contatto","Istantanea","V, S, M (1500 mo)","","Crei un duplicato di neve e ghiaccio di una creatura, con metà dei PV.","",""],["Spada arcana","7","Evocazione","Bardo, Mago","1 azione bonus","18 m","Conc. 1 min","V, S","3d10","Una spada di forza fluttuante attacca i nemici che indichi.","C",""],["Spostamento planare","7","Evocazione","Chierico, Druido, Mago, Stregone, Warlock","1 azione","Contatto","Istantanea","V, S, M","","Viaggi con il gruppo in un altro piano, o bandisci una creatura toccata (TS su Car).","",""],["Spruzzo prismatico","7","Evocazione","Mago, Stregone","1 azione","Cono 18 m","Istantanea","V, S","","Sette raggi colorati con effetti diversi: danni elementali, pietrificazione, bandimento.","",""],["Teletrasporto","7","Evocazione","Bardo, Mago, Stregone","1 azione","Illimitata","Istantanea","V","","Trasporti il gruppo in un luogo conosciuto, con rischi se è poco familiare.","",""],["Tempesta di fuoco","7","Evocazione","Chierico, Druido, Mago, Stregone","1 azione","45 m","Istantanea","V, S","7d10","Fiamme in dieci cubi di 3 m: danni da fuoco, TS su Des dimezza.","",""],["Antipatia/simpatia","8","Ammaliamento","Druido, Mago","1 ora","18 m","10 giorni","V, S, M","","Attiri o respingi un tipo di creature da un luogo o oggetto: TS su Sag.","",""],["Aura sacra","8","Abiurazione","Chierico","1 azione","Personale, raggio 9 m","Conc. 1 min","V, S","","Luce divina: vantaggio ai TS degli alleati e svantaggio agli attacchi di immondi e non morti.","C",""],["Campo anti-magia","8","Abiurazione","Chierico, Mago","1 azione","Personale, raggio 3 m","Conc. 1 ora","V, S","","Intorno a te la magia cessa di funzionare: incantesimi soppressi, creature evocate svaniscono.","C",""],["Clone","8","Necromanzia","Mago","1 ora","Contatto","Istantanea","V, S, M (3000 mo)","","Crei un corpo di riserva: alla tua morte l'anima vi si trasferisce.","",""],["Controllare tempo atmosferico","8","Trasmutazione","Chierico, Druido, Mago","10 minuti","Personale, 7,5 km","Conc. 8 ore","V, S, M","","Modifichi gradualmente precipitazioni, temperatura e vento della regione.","C",""],["Dominare mostro","8","Ammaliamento","Bardo, Mago, Stregone, Warlock","1 azione","18 m","Conc. 1 ora","V, S","","Controlli telepaticamente qualsiasi creatura: TS su Sag.","C","Durata maggiore con slot superiori."],["Esplosione solare","8","Evocazione","Chierico, Druido, Mago, Stregone","1 azione","45 m","Istantanea","V, S, M","12d6","Luce solare in sfera di 18 m: danni radianti e cecità, TS su Cos dimezza.","",""],["Facondia","8","Trasmutazione","Bardo, Warlock","1 azione","Personale","1 ora","V, S","","Le tue prove di Carisma valgono almeno 15 e la magia non rileva le tue bugie.","",""],["Forme animali","8","Trasmutazione","Druido","1 azione","9 m","Conc. 24 ore","V, S","","Trasformi alleati consenzienti in bestie grandi o più piccole.","C",""],["Indebolire intelletto","8","Ammaliamento","Bardo, Druido, Mago, Stregone, Warlock","1 azione","45 m","Istantanea","V, S, M","4d6","Danni psichici e Intelligenza/Carisma a 1: TS su Int per evitare.","",""],["Labirinto","8","Evocazione","Mago, Stregone","1 azione","18 m","Conc. 10 min","V, S","","Bandisci una creatura in un labirinto extraplanare da cui uscire con Intelligenza.","C",""],["Nube incendiaria","8","Evocazione","Mago, Stregone","1 azione","45 m","Conc. 1 min","V, S","10d8","Fumo e braci in sfera di 6 m: danni da fuoco, TS su Des dimezza.","C",""],["Parola di potere: stordire","8","Ammaliamento","Bardo, Mago, Stregone, Warlock","1 azione","18 m","Istantanea","V","","Una creatura con 150 PV o meno resta stordita finché supera un TS su Cos.","",""],["Schermo mentale","8","Abiurazione","Bardo, Mago, Stregone, Warlock","1 azione","Contatto","24 ore","V, S","","Protezione da lettura del pensiero, divinazioni e danni psichici.","",""],["Semiplane","8","Evocazione","Mago, Warlock","1 azione","18 m","1 ora","V, S","","Crei una porta verso un semipiano personale arredato come vuoi.","",""],["Terremoto","8","Evocazione","Chierico, Druido, Mago, Stregone","1 azione","150 m","Conc. 1 min","V, S","","La terra trema: creature a terra prone, crepe, edifici che crollano.","C",""],["Tsunami","8","Evocazione","Druido","1 minuto","Personale, 90 m","Conc. 6 round","V, S","6d10","Un muro d'acqua enorme travolge tutto sul suo cammino.","C",""],["Desiderio","9","Evocazione","Mago, Stregone","1 azione","Personale","Istantanea","V","","Duplica un incantesimo fino all'8° livello o piega la realtà, a caro prezzo.","",""],["Ferma tempo","9","Trasmutazione","Mago, Stregone","1 azione","Personale","Istantanea","V, S","1d4+1","Il tempo si ferma per tutti tranne te per 1d4+1 turni.","",""],["Guarigione di massa","9","Evocazione","Chierico","1 azione","18 m","Istantanea","V, S","700","Distribuisci 700 PV di guarigione tra le creature visibili e curi malattie/cecità/sordità.","",""],["Imprigionamento","9","Abiurazione","Mago, Warlock","1 minuto","9 m","Fino a liberazione","V, S, M","","Intrappoli una creatura in una prigione magica a scelta: TS su Sag.","",""],["Muro prismatico","9","Abiurazione","Mago","1 azione","18 m","10 minuti","V, S","","Sette strati colorati con effetti diversi bloccano passaggio e incantesimi.","",""],["Mutare forma","9","Trasmutazione","Druido, Mago","1 azione","Personale","Conc. 1 ora","V, S, M (1500 mo)","","Assumi la forma di qualsiasi creatura con GS pari o inferiore al tuo livello.","C",""],["Parola di potere: guarire","9","Evocazione","Bardo, Chierico","1 azione","Contatto","Istantanea","V","","Una creatura recupera tutti i PV e guarisce da fascino, paura, paralisi e stordimento.","",""],["Parola di potere: uccidere","9","Ammaliamento","Bardo, Mago, Stregone, Warlock","1 azione","18 m","Istantanea","V","","Una creatura con 100 PV o meno muore all'istante.","",""],["Polimorfismo vero","9","Trasmutazione","Bardo, Mago, Stregone, Warlock","1 azione","9 m","Conc. 1 ora","V, S, M","","Trasformi una creatura o oggetto in un'altra forma, permanente se mantieni la concentrazione.","C",""],["Portale","9","Evocazione","Chierico, Mago, Stregone","1 azione","18 m","Conc. 1 min","V, S, M (5000 mo)","","Apri un portale verso un altro piano o richiami una creatura nominata.","C",""],["Preveggenza","9","Divinazione","Bardo, Druido, Mago, Stregone, Warlock","1 minuto","Contatto","8 ore","V, S, M","","Il bersaglio non può essere sorpreso e ha vantaggio ad attacchi, prove e TS.","",""],["Proiezione astrale","9","Necromanzia","Chierico, Mago, Warlock","1 ora","3 m","Speciale","V, S, M","","Proietti le anime del gruppo nel Piano Astrale con corpi astrali.","",""],["Resurrezione vera","9","Necromanzia","Chierico, Druido","1 ora","Contatto","Istantanea","V, S, M (25000 mo)","","Riporti in vita una creatura morta da non più di 200 anni, anche senza corpo.","",""],["Sciame di meteore","9","Evocazione","Mago, Stregone","1 azione","1,5 km","Istantanea","V, S","20d6+20d6","Quattro meteore esplodono: danni fuoco e contundenti enormi, TS su Des dimezza.","",""],["Terrore illusorio","9","Illusione","Mago, Warlock","1 azione","36 m","Conc. 1 min","V, S","4d10","Illusioni mortali tormentano creature in sfera di 9 m: danni psichici, TS su Sag.","C",""]];
  /* Magie homebrew originali di Braciere: stesso formato di SPELLS,
     con il tredicesimo campo "Homebrew" per mostrarle col badge.
     Sono testi e statistiche originali, non copiati da manuali. */
  var EXTRA_SPELLS = [
    ["Lancia di Ghiaccio","1","Evocazione","Druido, Mago, Stregone","1 azione","18 m","Istantanea","V, S","3d6","Un dardo di ghiaccio perfora un bersaglio: 3d6 danni da freddo e la sua velocità scende di 1,5 m fino al tuo prossimo turno.","","+1d6 per ogni slot oltre il 1°","Homebrew"],
    ["Scudo di Cenere","2","Abiurazione","Chierico, Mago, Paladino","1 reazione","Personale","1 turno","V, S","","Una corazza di cenere incandescente ti avvolge: ottieni +2 alla Classe Armatura e resistenza ai danni da fuoco fino all'inizio del tuo prossimo turno.","","","Homebrew"],
    ["Passo d'Ombra","2","Trasmutazione","Ranger, Stregone, Warlock","1 azione bonus","9 m","Istantanea","V","","Ti dissolvi in un'ombra e riemergi in uno spazio libero che vedi entro 9 m. Non provoca attacchi di opportunità e puoi farlo anche se sei afferrato.","","","Homebrew"],
    ["Maledizione del Verme","3","Necromanzia","Chierico, Mago, Warlock","1 azione","18 m","Conc. 1 min","V, S, M","3d8","Il bersaglio è avvolto da vermi spettrali: TS su Costituzione CD del tuo incantesimo, 3d8 danni necrotici e svantaggio ai tiri per colpire finché mantieni la concentrazione.","C","+1d8 per ogni slot oltre il 3°","Homebrew"],
    ["Tempesta di Saette","5","Evocazione","Druido, Mago, Stregone","1 azione","36 m","Istantanea","V, S","8d6","Una raffica di fulmini si abbatte su un'area di 6 m di raggio: TS su Destrezza CD del tuo incantesimo, 8d6 danni da fulmine (metà con successo).","","+1d6 per ogni slot oltre il 5°","Homebrew"],
    ["Bocciolo di Vita","1","Divinazione","Chierico, Druido","1 azione","Contatto","Istantanea","V, S","1d8+3","Un germoglio luminoso guarisce 1d8+3 punti vita di una creatura consenziente; se era a 0 PV si stabilizza e si risveglia con 1 PV.","","","Homebrew"]
  ];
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
    fill("#spellClass", ["Bardo","Chierico","Druido","Mago","Paladino","Ranger","Stregone","Warlock"]);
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
          ((x[10] || "").indexOf("R") >= 0 ? " rituale" : ""));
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
