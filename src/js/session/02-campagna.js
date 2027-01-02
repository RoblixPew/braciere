/* ---------- campagna: file .braciere ---------- */
/* Pivot 5.0 blocco data: parse/migrazione e salvataggio passano dal
   ponte Rust (braciere-data via WASM, flag campagnaData) con fallback
   JS specchio nella glue e, se la glue manca del tutto, il percorso
   4.3 qui sotto. Salvataggio ancora envelope 4.x; i campi sconosciuti
   del file aperto viaggiano in state.campiSconosciuti50 e vengono
   rimessi al loro posto in scrittura. */
function campagnaExtraCorrenti(){
  var ex = state && state.campiSconosciuti50;
  if(!ex || typeof ex !== "object") return { stato:{}, envelope:{} };
  return { stato: ex.stato || {}, envelope: ex.envelope || {} };
}
function campagnaScriviPonte(indentato){
  if(typeof window === "undefined" || !window.BraciereBridge ||
     typeof window.BraciereBridge.campagnaScrivi4x !== "function")
    return null;
  var ex = campagnaExtraCorrenti();
  try{
    return window.BraciereBridge.campagnaScrivi4x({
      nome: state.campaignName || "Campagna senza nome",
      salvatoIl: new Date().toISOString(),
      stato: state, extraStato: ex.stato, extraEnvelope: ex.envelope,
      indentato: indentato });
  }catch(e){ return null; }
}
function campaignContents(){
  syncLibraryEntry();
  var dalPonte = campagnaScriviPonte(true);
  if(typeof dalPonte === "string") return dalPonte;
  return JSON.stringify({
    app: "braciere", formatVersion: 1,
    name: state.campaignName || "Campagna senza nome",
    savedAt: new Date().toISOString(),
    state: state
  }, null, 2);
}
/* Autosave: stesso formato, ma compatto e senza ri-serializzare lo
   stato una seconda volta con indentazione. */
function campaignContentsCompact(stateJSON){
  var dalPonte = campagnaScriviPonte(false);
  if(typeof dalPonte === "string") return dalPonte;
  return '{"app":"braciere","formatVersion":1,"name":' +
    JSON.stringify(state.campaignName || "Campagna senza nome") +
    ',"savedAt":' + JSON.stringify(new Date().toISOString()) +
    ',"state":' + stateJSON + "}";
}
function parseCampaignText(text){
  if(typeof window !== "undefined" && window.BraciereBridge &&
     typeof window.BraciereBridge.campagnaLeggi === "function"){
    var letto = null;
    try{ letto = window.BraciereBridge.campagnaLeggi(text); }
    catch(e){ letto = null; }
    if(letto && letto.errore) throw new Error(letto.messaggio);
    if(letto && letto.kind) return letto;
  }
  var data;
  try{ data = JSON.parse(text); }
  catch(e){ throw new Error("Il file non è un JSON leggibile: non sembra una campagna di Braciere."); }
  if(!data || typeof data !== "object")
    throw new Error("Il file è vuoto o non contiene una campagna di Braciere.");
  if(data.kind === "personaggio" && data.character)
    return { kind:"personaggio", character:data.character };
  if(data.app === "braciere" && "formatVersion" in data){
    if(typeof data.formatVersion !== "number" || !isFinite(data.formatVersion))
      throw new Error("File .braciere danneggiato: versione del formato illeggibile.");
    if(data.formatVersion > 1)
      throw new Error("Questa campagna usa un formato più recente (versione " +
        data.formatVersion + "): aggiorna Braciere per aprirla.");
    if(!data.state || !Array.isArray(data.state.characters))
      throw new Error("File .braciere danneggiato: manca lo stato della campagna.");
    return { kind:"campagna", name:String(data.name || "Campagna"), state:data.state };
  }
  /* vecchio export del tavolo o stato grezzo */
  var raw = data.state && Array.isArray(data.state.characters) ? data.state
          : (Array.isArray(data.characters) ? data : null);
  if(raw) return { kind:"campagna",
                     name:String(raw.campaignName || "Campagna importata"), state:raw };
  throw new Error("File non riconosciuto: serve un file .braciere o un vecchio export di Braciere.");
}
function updateCampaignUI(){
  var chip = $("#campaignChip");
  if(chip){
    chip.classList.toggle("dirty", campaignDirty);
    $("#campaignChipName").textContent = state.campaignName || "Campagna";
    $("#campaignChipState").textContent = campaignDirty ? "non salvata su file"
      : campaignFileSaved ? "salvata su file" : "copia sul dispositivo";
    chip.title = campaignDirty
      ? "Modifiche non salvate su file — apri l'Archivio per salvare la campagna"
      : campaignFileSaved
        ? "Campagna salvata su file — apri l'Archivio"
        : "Copia di lavoro su questo dispositivo, non ancora salvata come file .braciere — apri l'Archivio";
  }
  var lbl = $("#saveStateLbl");
  if(lbl){
    lbl.textContent = campaignDirty
      ? "● Modifiche non salvate su file"
      : campaignFileSaved
        ? "✓ Salvata su file" + (campaignPath ? " · " + campaignPath : "")
        : "Copia di lavoro su questo dispositivo — non ancora salvata come file .braciere";
    lbl.classList.toggle("dirty", campaignDirty);
  }
  var nameInput = $("#campaignNameInput");
  if(nameInput && document.activeElement !== nameInput)
    nameInput.value = state.campaignName || "";
}
function noteCampaignSaved(fileSaved, writtenJSON){
  if(fileSaved !== undefined) campaignFileSaved = !!fileSaved;
  lastSavedJSON = writtenJSON != null ? writtenJSON : JSON.stringify(state);
  /* dirty solo se lo stato attuale è oltre la revisione scritta */
  campaignDirty = JSON.stringify(state) !== lastSavedJSON;
  markAutosaveBaseline(lastSavedJSON);
  updateCampaignUI();
}
function confirmDiscardIfDirty(actionLabel){
  if(!campaignDirty) return Promise.resolve(true);
  return confirmDialog("Modifiche non salvate",
    "La campagna «" + (state.campaignName || "senza nome") +
    "» ha modifiche non salvate su file. " + actionLabel +
    " le farà perdere (la copia su questo dispositivo verrà sostituita).",
    "Continua senza salvare");
}
function loadCampaignParsed(parsed, path){
  state = sanitizeState(parsed.state);
  /* Blocco data: extra sconosciuti dal ponte/fallback, custoditi
     nello stato locale finche' il salvataggio 4.x li rimette a posto.
     Senza extra nuovi resta l'eventuale contenitore gia' nello stato
     (es. copia locale), preservato da sanitizeState. */
  var exStato = parsed.extraStato || {};
  var exEnv = parsed.extraEnvelope || {};
  if(Object.keys(exStato).length || Object.keys(exEnv).length)
    state.campiSconosciuti50 = { stato: exStato, envelope: exEnv };
  if(parsed.name) state.campaignName = String(parsed.name).slice(0,80);
  setCampaignPath(path || null);
  selectedTokenRef = { kind:"char", id:state.selectedId };
  selectedTemplateId = null;
  ruler = { points: [], preview: null, done: false };
  fogCache.key = "";
  resetEditorState();
  setToolMode("muovi");
  ensureCampaignShape(); syncLibraryEntry();
  save();
  loadMapImage(function(){ refreshAll(); fitView(); });
  autosaveAllowFile = !!path;
  lastAutosaveContents = JSON.stringify(state);
  noteCampaignSaved(true);
  rememberRecentBrowser(state.campaignName);
  refreshRecents();
  setArchStatus("Campagna «" + state.campaignName + "» aperta.");
}
function newCampaign(){
  confirmDiscardIfDirty("Creare una nuova campagna").then(function(ok){
    if(!ok) return;
    state = defaultState();
    ensureCampaignShape();
    state.campaignName = "Nuova campagna";
    state.selectedId = state.characters[0].id;
    setCampaignPath(null);
    selectedTokenRef = { kind:"char", id:state.selectedId };
    selectedTemplateId = null;
    ruler = { points: [], preview: null, done: false };
    fogCache.key = "";
    mapImg = null;
    resetEditorState();
    setToolMode("muovi");
    save(); refreshAll(); fitView();
    autosaveAllowFile = false;
    lastAutosaveContents = null;
    noteCampaignSaved(false);
    setArchStatus("Nuova campagna pronta: rinominala e salvala come file .braciere.");
    var inp = $("#campaignNameInput");
    if(inp){ inp.focus(); inp.select(); }
  });
}
function saveCampaignSmart(){
  /* Salva: sul percorso già noto, senza dialogo; altrimenti Salva con nome */
  if(isTauri() && campaignPath){
    var contents = campaignContents();
    var stateJSON = JSON.stringify(state);
    var revision = ++autosaveRevision;
    if(window.__braciereAutosaveUi) window.__braciereAutosaveUi("saving");
    return enqueueCampaignWrite(function(){
      return tauriInvoke("save_campaign_path",
        { path: campaignPath, contents: contents })
        .then(function(res){
          if(res && res.path) setCampaignPath(res.path);
          autosaveAllowFile = true;
          lastAutosaveContents = stateJSON;
          autosaveWrittenRevision = revision;
          noteCampaignSaved(true, stateJSON);
          if(window.__braciereAutosaveUi)
            window.__braciereAutosaveUi(
              revision === autosaveRevision ? "saved" : "saving");
          refreshRecents();
          setArchStatus("Campagna salvata in " + campaignPath + ".");
        })
        .catch(function(err){
          if(window.__braciereAutosaveUi) window.__braciereAutosaveUi("error");
          campaignDirty = JSON.stringify(state) !== lastSavedJSON;
          updateCampaignUI();
          setArchStatus("Salvataggio non riuscito: " +
            (err && err.message ? err.message : err), true);
        });
    });
  }
  return saveCampaignFile();
}
function saveCampaignFile(){
  /* Salva con nome…: sempre dialogo (desktop) o download (browser) */
  var contents = campaignContents();
  var writtenJSON = JSON.stringify(state);
  var suggested = slugName(state.campaignName || "campagna") + ".braciere";
  if(isTauri()){
    /* stessa coda dell'autosave: un autosave già accodato sul vecchio
       percorso non deve riscrivere dopo e riportare indietro il path */
    return enqueueCampaignWrite(function(){
      return tauriInvoke("save_campaign_file", { suggestedName:suggested, contents:contents })
      .then(function(res){
        if(!res) return; /* annullato */
        setCampaignPath(res.path || null);
        if(res.name) state.campaignName = String(res.name).replace(/\.braciere$/i,"").slice(0,80);
        autosaveAllowFile = true;
        lastAutosaveContents = JSON.stringify(state);
        noteCampaignSaved(true);
        if(window.__braciereAutosaveUi) window.__braciereAutosaveUi("saved");
        refreshRecents();
        setArchStatus("Campagna salvata" + (res.path ? " in " + res.path : "") + ".");
      })
      .catch(function(err){
        setArchStatus("Salvataggio non riuscito: " + (err && err.message ? err.message : err), true);
      });
    });
  }
  downloadBlob(new Blob([contents], { type:"application/json" }), suggested);
  autosaveAllowFile = true;
  lastAutosaveContents = writtenJSON;
  noteCampaignSaved(true, writtenJSON);
  rememberRecentBrowser(state.campaignName);
  refreshRecents();
  setArchStatus("File " + suggested + " scaricato: è la tua campagna, riaprila con «Apri…».");
}
function openCampaign(){
  if(isTauri()){
    tauriInvoke("open_campaign_file", {})
      .then(function(res){
        if(!res) return;
        var parsed;
        try{ parsed = parseCampaignText(res.contents); }
        catch(e){ setArchStatus(e.message, true); return; }
        handleOpenedParsed(parsed, res.path || null, res.name);
      })
      .catch(function(err){
        setArchStatus("Apertura non riuscita: " + (err && err.message ? err.message : err), true);
      });
    return;
  }
  $("#campaignFile").click();
}
function handleOpenedParsed(parsed, path, fileName){
  if(parsed.kind === "personaggio"){
    if(capReached(state.characters, CAPS.characters, "personaggi")) return;
    var c = sanitizeCharacter(parsed.character, state.characters.length);
    c.id = uid(); placeAtCenter(c, 0, 0);
    state.characters.push(c);
    selectCharacter(c.id, false); save();
    setArchStatus("Scheda di " + c.name + " importata e aggiunta al tavolo.");
    return;
  }
  if(fileName && !parsed.name)
    parsed.name = String(fileName).replace(/\.(braciere|json)$/i,"");
  confirmDiscardIfDirty("Aprire «" + parsed.name + "»").then(function(ok){
    if(ok) loadCampaignParsed(parsed, path);
  });
}
function rememberRecentBrowser(name){
  if(isTauri()) return;
  try{
    var list = JSON.parse(window.localStorage.getItem(RECENTS_KEY) || "[]");
    list = list.filter(function(r){ return r.name !== name; });
    list.unshift({ name:name, modified:new Date().toISOString() });
    window.localStorage.setItem(RECENTS_KEY, JSON.stringify(list.slice(0,8)));
  }catch(e){
    showGlobalToast("Non riesco ad aggiornare l'elenco delle campagne recenti su questo dispositivo.", true);
  }
}
function refreshRecents(){
  if(!isShown($("#tab-archivio"))) return;
  var ul = $("#recentList");
  if(!ul) return;
  function render(list, tauri){
    if(!list.length){
      ul.innerHTML = '<li class="recent-empty">Nessuna campagna recente su questo dispositivo.</li>';
      return;
    }
    ul.innerHTML = list.map(function(r, i){
      var when = r.modified ? new Date(r.modified).toLocaleDateString("it-IT",
        { day:"numeric", month:"short", hour:"2-digit", minute:"2-digit" }) : "";
      return '<li><button type="button" data-recent="' + i + '">' +
        '<span>' + esc(r.name || "Campagna") + '</span><small>' + esc(when) + "</small></button></li>";
    }).join("");
    $$("[data-recent]", ul).forEach(function(btn){
      btn.addEventListener("click", function(){
        var r = list[+btn.getAttribute("data-recent")];
        if(tauri && r.path){
          confirmDiscardIfDirty("Aprire «" + r.name + "»").then(function(ok){
            if(!ok) return;
            tauriInvoke("load_campaign_path", { path:r.path })
              .then(function(res){
                var parsed;
                try{ parsed = parseCampaignText(res.contents); }
                catch(e){ setArchStatus(e.message, true); return; }
                loadCampaignParsed(parsed, r.path);
              })
              .catch(function(err){
                setArchStatus("Apertura non riuscita: " +
                  (err && err.message ? err.message : err), true);
              });
          });
        }else{
          setArchStatus("Nel browser le recenti sono solo un promemoria: usa «Apri…» e scegli il file .braciere di «" + r.name + "».");
          $("#campaignFile").click();
        }
      });
    });
  }
  if(isTauri()){
    tauriInvoke("list_recent_campaigns", {})
      .then(function(list){ render(Array.isArray(list) ? list : [], true); })
      .catch(function(err){
        render([], true);
        setArchStatus("Elenco recenti non disponibile: " +
          (err && err.message ? err.message : err), true);
      });
  }else{
    var list = [];
    try{ list = JSON.parse(window.localStorage.getItem(RECENTS_KEY) || "[]"); }
    catch(e){
      list = [];
      showGlobalToast("Elenco delle campagne recenti illeggibile su questo dispositivo.", true);
    }
    render(Array.isArray(list) ? list : [], false);
  }
}
function runTauriAutosave(){
  if(state.autosaveOn === false) return Promise.resolve(false);
  if(/panel=/.test(window.location.hash || "")){
    /* lo fa la finestra principale: qui niente «Salvato» inventato */
    if(window.__braciereAutosaveUi) window.__braciereAutosaveUi("ready");
    return Promise.resolve(false);
  }
  syncLibraryEntry();
  var stateJSON = JSON.stringify(state);
  var contents = isTauri() ? campaignContentsCompact(stateJSON) : null;
  if(stateJSON === lastAutosaveContents){
    if(window.__braciereAutosaveUi)
      window.__braciereAutosaveUi(autosaveWrittenRevision ? "saved" : "ready");
    return Promise.resolve(false);
  }
  /* Niente autosave su file finché in questa sessione non c'è una
     modifica reale rispetto alla baseline (o un salvataggio esplicito /
     apertura da file): la copia locale divergente non sovrascrive il file. */
  var hasRealEdit = autosaveBaselineJSON == null ||
    stateJSON !== autosaveBaselineJSON;
  if(isTauri() && campaignPath && !autosaveAllowFile && !hasRealEdit){
    if(window.__braciereAutosaveUi) window.__braciereAutosaveUi("ready");
    return Promise.resolve(false);
  }
  var revision = ++autosaveRevision;
  if(window.__braciereAutosaveUi) window.__braciereAutosaveUi("saving");
  return enqueueCampaignWrite(function(){
    var markWritten = function(fileSaved){
      lastAutosaveContents = stateJSON;
      autosaveWrittenRevision = revision;
      if(fileSaved) noteCampaignSaved(true, stateJSON);
      else{
        campaignDirty = lastSavedJSON !== null &&
          JSON.stringify(state) !== lastSavedJSON;
        updateCampaignUI();
      }
      /* indicatore «Salvato» solo dopo conferma, e solo se questa è
         ancora l'ultima revisione: una più nuova è già in coda */
      if(window.__braciereAutosaveUi)
        window.__braciereAutosaveUi(
          revision === autosaveRevision ? "saved" : "saving");
    };
    var fail = function(err){
      if(window.__braciereAutosaveUi) window.__braciereAutosaveUi("error");
      campaignDirty = lastSavedJSON !== null &&
        JSON.stringify(state) !== lastSavedJSON;
      updateCampaignUI();
      showGlobalToast("Autosave non riuscito: " +
        (err && err.message ? err.message : err) +
        " — usa «Salva campagna» dall'Archivio.", true);
    };
    var backupOnly = function(fileErr){
      return tauriInvoke("autosave_campaign",
        { name: state.campaignName || "Campagna", contents: contents })
        .then(function(){
          if(fileErr){
            /* backup riuscito NON significa salvato su file */
            lastAutosaveContents = stateJSON;
            autosaveWrittenRevision = revision;
            campaignDirty = true;
            if(window.__braciereAutosaveUi) window.__braciereAutosaveUi("error");
            updateCampaignUI();
            showGlobalToast("Autosave sul file campagna non riuscito (" +
              (fileErr && fileErr.message ? fileErr.message : fileErr) +
              "): salvato solo il backup di sicurezza, la campagna resta non salvata su file.", true);
          }else markWritten(false);
        })
        .catch(fail);
    };
    var pathAtStart = campaignPath; /* letto all'esecuzione, non in coda */
    if(isTauri() && pathAtStart){
      return tauriInvoke("save_campaign_path",
        { path: pathAtStart, contents: contents })
        .then(function(res){
          if(res && res.path) setCampaignPath(res.path);
          autosaveAllowFile = true;
          markWritten(true);
        })
        .catch(backupOnly);
    }
    if(isTauri()) return backupOnly(null);
    markWritten(false); /* browser: copia locale già scritta da save() */
    return Promise.resolve(true);
  });
}
function scheduleTauriAutosave(){
  if(state.autosaveOn === false) return;
  if(/panel=/.test(window.location.hash || "")){
    setTimeout(function(){
      if(window.__braciereAutosaveUi) window.__braciereAutosaveUi("ready");
    }, 350);
    return;
  }
  clearTimeout(autosaveTimer);
  autosaveTimer = setTimeout(runTauriAutosave, 900);
}
function flushAutosave(){
  if(window.__BRACIERE_PLAYER_MODE__) return;
  if(/panel=/.test(window.location.hash || "")) return; /* lo fa la principale */
  /* Stato più nuovo in attesa di merge da un'altra finestra: non
     scrivere questa copia vecchia sopra quella buona. */
  if(window.__braciereSyncPending) return;
  clearTimeout(autosaveTimer);
  try{
    if(typeof syncLibraryEntry === "function") syncLibraryEntry();
    var flushJSON = JSON.stringify(state);
    /* solo modifiche locali non ancora scritte: una finestra stantia
       senza modifiche non sovrascrive lo stato più nuovo */
    if(flushJSON !== lastLocalWrittenJSON){
      window.localStorage.setItem(STORE_KEY, flushJSON);
      lastLocalWrittenJSON = flushJSON;
    }
  }catch(e){
    showGlobalToast("Non riesco a scrivere la copia locale della campagna.", true);
  }
  runTauriAutosave();
}
window.addEventListener("pagehide", flushAutosave);
document.addEventListener("visibilitychange", function(){
  if(document.visibilityState === "hidden") flushAutosave();
});
function bindTauriOpenEvent(){
  if(!isTauri()) return;
  var ev = window.__TAURI__.event;
  if(!ev || typeof ev.listen !== "function") return;
  ev.listen("braciere://open-campaign", function(event){
    var payload = (event && event.payload) || {};
    if(!payload.contents) return;
    var parsed;
    try{ parsed = parseCampaignText(payload.contents); }
    catch(e){ setArchStatus(e.message, true); return; }
    if(payload.name && parsed.kind === "campagna")
      parsed.name = String(payload.name).replace(/\.braciere$/i,"");
    handleOpenedParsed(parsed, payload.path || null, payload.name);
  }).catch(function(err){
    setArchStatus("Apertura campagna da file non agganciata: " +
      (err && err.message ? err.message : err), true);
  });
}

