
"use strict";
/* ================= CAMPAGNA, STRUMENTI, MOSTRI, GIOCATORI =================
   Modulo aggiunto sopra il nucleo esistente: non tocca il motore dei
   dadi né la sensazione del lancio. Contratto desktop (Tauri):
   save_campaign_file / open_campaign_file / save_campaign_path /
   autosave_campaign (backup) /
   list_recent_campaigns / load_campaign_path + evento
   'braciere://open-campaign'. Fuori da Tauri: fallback browser. */
var toolMode = "muovi";
var selectedTokenRef = null; /* {kind:'char'|'creature', id} */
var selectedTemplateId = null;
var ruler = { points: [], preview: null, done: false };
var fogCache = { canvas: null, key: "" };
var campaignDirty = false;
var lastSavedJSON = null;
var lastAutosaveContents = null;
var autosaveTimer = null;
var campaignPath = null;
var campaignFileSaved = false;
var autosaveBaselineJSON = null; /* stato a inizio sessione/caricamento */
var autosaveAllowFile = false;   /* salvataggio esplicito o file aperto */
var autosaveRevision = 0;
var autosaveWrittenRevision = 0;
var campaignWriteChain = Promise.resolve();
function enqueueCampaignWrite(job){
  var run = campaignWriteChain.then(job, job);
  campaignWriteChain = run.catch(function(){});
  return run;
}
function markAutosaveBaseline(json){
  autosaveBaselineJSON = json != null ? json : JSON.stringify(state);
}
var CAMPAIGN_PATH_KEY = "braciere-campagna-path-v1";
function setCampaignPath(path){
  campaignPath = path || null;
  try{
    if(campaignPath) window.localStorage.setItem(CAMPAIGN_PATH_KEY, campaignPath);
    else window.localStorage.removeItem(CAMPAIGN_PATH_KEY);
  }catch(e){}
}
try{ campaignPath = window.localStorage.getItem(CAMPAIGN_PATH_KEY) || null; }catch(e){}
var playerChannel = null;
try{
  if(typeof BroadcastChannel !== "undefined")
    playerChannel = new BroadcastChannel("braciere-giocatori");
}catch(e){ playerChannel = null; }
var PLAYER_SNAPSHOT_KEY = "braciere-vista-giocatori-v1";
var PLAYER_REQUEST_KEY = "braciere-vista-giocatori-richiesta-v1";
var RECENTS_KEY = "braciere-campagne-recenti-v1";
/* #player / #/player / ?player=1: la vista giocatori deve partire da sola,
   anche in una finestra nativa senza opener (Tauri). Il flag è impostato
   dallo script in <head>; qui lo rileggiamo per coprire anche un cambio
   di hash a pagina già aperta. */
function isPlayerMode(){
  if(window.__BRACIERE_PLAYER_MODE__) return true;
  try{
    var h = (window.location.hash || "").toLowerCase();
    var q = (window.location.search || "").toLowerCase();
    return /(^|[#\/&?])player(=1|=true)?($|[&\/])/.test(h) ||
           /[?&](player(=1|=true)?|view=player|mode=player)(&|$)/.test(q);
  }catch(e){ return false; }
}
/* Sessione giocatori collegati: #giocatori o #join=CODICE. Ritorna il
   codice normalizzato ("" se va inserito a mano) oppure null. */
function joinCodeFromUrl(){
  if(window.__BRACIERE_JOIN_CODE__ != null)
    return window.__BRACIERE_JOIN_CODE__;
  try{
    var hash = window.location.hash || "";
    var jm = hash.match(/join[=\/]([A-Za-z0-9-]+)/);
    if(jm) return jm[1].toUpperCase().replace(/[^A-Z0-9]/g, "");
    if(/(^|[#\/&?])giocatori($|[&\/])/.test(hash.toLowerCase())) return "";
  }catch(e){}
  return null;
}

function isTauri(){
  return !!(window.__TAURI__ && window.__TAURI__.core &&
            typeof window.__TAURI__.core.invoke === "function");
}
function tauriInvoke(cmd, args){
  return window.__TAURI__.core.invoke(cmd, args || {});
}
function deepClone(o){ return JSON.parse(JSON.stringify(o)); }

/* ---------- entità sul tavolo: personaggi e creature ---------- */
function findEntity(kind, id){
  var list = kind === "creature" ? state.creatures : state.characters;
  if(!Array.isArray(list)) return null;
  return list.filter(function(x){ return x && x.id === id; })[0] || null;
}
function allEntities(){
  var chars = Array.isArray(state.characters) ? state.characters : [];
  var creatures = Array.isArray(state.creatures) ? state.creatures : [];
  return chars.map(function(c){ return { kind:"char", obj:c }; })
    .concat(creatures.map(function(c){ return { kind:"creature", obj:c }; }));
}
function selectedEntity(){
  if(selectedTokenRef){
    var e = findEntity(selectedTokenRef.kind, selectedTokenRef.id);
    if(e) return { kind:selectedTokenRef.kind, obj:e };
  }
  var c = selected();
  return c ? { kind:"char", obj:c } : null;
}
function applyHp(kind, obj, delta){
  if(!isFinite(delta)) return;
  var hpBefore = numField(obj.hp, 0);
  obj.hp = clamp(hpBefore + delta, 0, obj.hpMax);
  var dealt = hpBefore - obj.hp;
  if(dealt > 0 && obj.conc){
    /* cockpit: TS concentrazione CD max(10, metà danno) */
    var dc = Math.max(10, Math.floor(dealt / 2));
    window.__bracierePendingConc = { kind:kind, id:obj.id, dc:dc };
    showGlobalToast(obj.name + " subisce " + dealt + " danni mentre si " +
      "concentra su «" + obj.conc + "»: TS su COS CD " + dc +
      " o perde la concentrazione. Pulsante nella barra pedina per tirare.");
  }
  if(obj.hp <= 0 && obj.conc){
    obj.conc = "";
    if(window.__bracierePendingConc &&
       window.__bracierePendingConc.id === obj.id)
      window.__bracierePendingConc = null;
  }
  if(kind === "creature"){
    state.initiative.entries.forEach(function(en){
      if(en.creatureId === obj.id){ en.hp = obj.hp; en.hpMax = obj.hpMax; }
    });
  }
  save(); renderTokens(); renderInitiative();
  if(kind === "char"){
    renderCharChips();
    if(obj.id === state.selectedId) updateDerived();
  }
  renderTokenQuick();
}
function lastDamageRoll(){
  var found = (state.history || []).filter(function(h){
    return h && h.kind !== "iniziativa" &&
      !/^iniziativa\b/i.test(String(h.label || ""));
  })[0];
  return found || null;
}
function lastRollTotal(){
  var h = lastDamageRoll();
  return h ? h.total : null;
}

/* ---------- libreria mappe: sincronizzazione voce attiva ---------- */
function currentMapEntry(){
  return state.maps.filter(function(m){ return m.id === state.currentMapId; })[0] ||
         state.maps[0] || null;
}
function ensureCampaignShape(){
  if(!state.maps || !state.maps.length){
    var entry = { id:uid(), name:state.map.name, map:state.map,
                  drawing:state.drawing, fog:state.fog,
                  templates:state.templates, dmPins:state.dmPins };
    state.maps = [entry];
    state.currentMapId = entry.id;
  }
  if(!state.selectedMonsterId && Array.isArray(state.monsters) && state.monsters.length)
    state.selectedMonsterId = state.monsters[0].id;
}
function syncLibraryEntry(){
  var entry = currentMapEntry();
  if(!entry) return;
  state.currentMapId = entry.id;
  entry.name = state.map.name || entry.name;
  /* La voce attiva punta agli stessi oggetti di lavoro: niente cloni
     JSON di disegno/nebbia a ogni salvataggio. La copia vera avviene
     quando si conserva una mappa precedente o se ne apre un'altra
     (loadMapEntry clona in entrata). */
  entry.map = state.map;
  entry.drawing = state.drawing;
  entry.fog = state.fog;
  entry.templates = state.templates;
  entry.dmPins = state.dmPins;
  /* 4.2: ricorda dove stanno le pedine su questo piano/mappa, così
     tornando indietro (es. scale su/giù) ognuna riappare dov'era. */
  var tp = {};
  (state.characters || []).forEach(function(c){
    if(c && c.id && c.token && isFinite(c.token.x) && isFinite(c.token.y))
      tp[String(c.id)] = { x: c.token.x, y: c.token.y };
  });
  (state.creatures || []).forEach(function(c){
    if(c && c.id && c.token && isFinite(c.token.x) && isFinite(c.token.y))
      tp[String(c.id)] = { x: c.token.x, y: c.token.y };
  });
  entry.tokenPositions = tp;
}
function preserveCurrentMapInLibrary(){
  ensureCampaignShape();
  syncLibraryEntry();
  if(!Array.isArray(state.maps) || state.maps.length >= 40) return null;
  var current = currentMapEntry();
  if(!current) return null;
  var copy = deepClone(current);
  copy.id = uid();
  copy.name = ((current.name || state.map.name || "Mappa") + " (precedente)").slice(0,80);
  copy.map.name = copy.name;
  state.maps.push(copy);
  return copy.name;
}
function loadMapEntry(entry, done){
  state.currentMapId = entry.id;
  state.map = Object.assign({}, entry.map);
  state.drawing = deepClone(entry.drawing || { objects: [] });
  state.fog = deepClone(entry.fog || { mode:"none", ops: [] });
  state.templates = deepClone(entry.templates || []);
  state.dmPins = deepClone(entry.dmPins || []);
  /* 4.2: ripristina le posizioni ricordate per questo piano/mappa. */
  var tp = entry.tokenPositions;
  if(tp && typeof tp === "object"){
    var applyPos = function(list){
      (list || []).forEach(function(c){
        var p = c && c.id && tp[String(c.id)];
        if(p && isFinite(p.x) && isFinite(p.y) && c.token){
          c.token.x = clamp(p.x, 24, Math.max(24, (entry.map.w || WORLD.w) - 24));
          c.token.y = clamp(p.y, 24, Math.max(24, (entry.map.h || WORLD.h) - 24));
        }
      });
    };
    applyPos(state.characters);
    applyPos(state.creatures);
  }
  state.baseBackup = null;
  selectedTemplateId = null;
  ruler = { points: [], preview: null, done: false };
  fogCache.key = "";
  resetEditorState();
  loadMapImage(function(){
    refreshAll();
    fitView();
    if(typeof done === "function") done();
  });
}
/* 4.2: scala collegata a un altro piano/mappa (mappe a piani).
   Cambia piano, conserva le posizioni per mappa e sposta lì la
   pedina selezionata (se c'è). */
window.__braciereUseStairs = function(stairsObj){
  if(!stairsObj || !stairsObj.link) return false;
  var link = stairsObj.link;
  var target = (state.maps || []).filter(function(m){
    return m && m.id === link.mapId;
  })[0];
  if(!target){
    showGlobalToast("Questa scala punta a un piano che non è più nella " +
      "libreria mappe.", true);
    return false;
  }
  var label = link.label || target.name || "altro piano";
  var doGo = function(){
    var ref = selectedTokenRef && selectedTokenRef.id
      ? { kind: selectedTokenRef.kind || "char", id: selectedTokenRef.id }
      : { kind: "char", id: state.selectedId };
    syncLibraryEntry();
    loadMapEntry(target, function(){
      var list = ref.kind === "creature" ? state.creatures : state.characters;
      var ent = (list || []).filter(function(x){ return x && x.id === ref.id; })[0];
      var moved = false;
      if(ent && ent.token){
        var ws = worldSize();
        ent.token.x = clamp(link.x, 24, Math.max(24, ws.w - 24));
        ent.token.y = clamp(link.y, 24, Math.max(24, ws.h - 24));
        moved = true;
      }
      syncLibraryEntry();
      save();
      renderTokens();
      if(typeof positionTokens === "function") positionTokens();
      if(typeof renderLibrary === "function") renderLibrary();
      if(typeof publishPlayerSnapshot === "function"){
        try { publishPlayerSnapshot(true); } catch (e) {}
      }
      showGlobalToast("Sei passato a «" + (target.name || "Piano") + "»" +
        (moved && ent ? " con " + ent.name : "") +
        (label ? " · " + label : "") + ".");
    });
    return true;
  };
  if(typeof confirmDialog === "function"){
    confirmDialog("Usare la scala?",
      "Passare a «" + (target.name || "Piano") + "»" +
      (label ? " (" + label + ")" : "") +
      "? Le pedine restano dove sono su questo piano e tornano lì " +
      "quando risali.", "Usa la scala").then(function(ok){
        if(ok) doGo();
      });
  }else{
    doGo();
  }
  return true;
};

/* ---------- campagna: file .braciere ---------- */
function campaignContents(){
  syncLibraryEntry();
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
  return '{"app":"braciere","formatVersion":1,"name":' +
    JSON.stringify(state.campaignName || "Campagna senza nome") +
    ',"savedAt":' + JSON.stringify(new Date().toISOString()) +
    ',"state":' + stateJSON + "}";
}
function parseCampaignText(text){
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

/* ---------- nebbia di guerra ---------- */
function pointInShape(p, shape){
  if(shape.type === "cells"){
    var cell = shape.cell || 25;
    var row = Math.floor(p.y / cell), col = Math.floor(p.x / cell);
    return (shape.runs || []).some(function(r){
      return r[0] === row && col >= r[1] && col <= r[2];
    });
  }
  if(shape.type === "rect")
    return p.x >= shape.x && p.x <= shape.x + shape.w &&
           p.y >= shape.y && p.y <= shape.y + shape.h;
  return Math.hypot(p.x - shape.x, p.y - shape.y) <= shape.r;
}
function pointFogged(p, fog){
  fog = fog || state.fog;
  if(!fog || fog.mode !== "fog") return false;
  var fogged = true;
  (Array.isArray(fog.ops) ? fog.ops : []).forEach(function(op){
    if(op && op.shape && pointInShape(p, op.shape)) fogged = op.op === "hide";
  });
  return fogged;
}
var fogIds = typeof WeakMap !== "undefined" ? new WeakMap() : null;
var fogIdSeq = 0;
function fogCanvasFor(fog, ws){
  /* chiave per identità dell'oggetto nebbia + numero di operazioni:
     due nebbie diverse con stesse dimensioni/ultime ops non si
     scambiano il canvas; addFogOp invalida fogCache.key a ogni tratto */
  var fid = 0;
  if(fogIds){
    fid = fogIds.get(fog) || 0;
    if(!fid){ fid = ++fogIdSeq; fogIds.set(fog, fid); }
  }
  var key = ws.w + "x" + ws.h + "|" + fid + "|" + (fog.ops || []).length + "|" +
    JSON.stringify((fog.ops || []).slice(-3));
  if(fogCache.canvas && fogCache.key === key) return fogCache.canvas;
  var scale = Math.min(1, 1600 / Math.max(ws.w, ws.h));
  var c = document.createElement("canvas");
  c.width = Math.max(2, Math.round(ws.w * scale));
  c.height = Math.max(2, Math.round(ws.h * scale));
  var ctx = c.getContext("2d");
  ctx.scale(scale, scale);
  ctx.fillStyle = "#120d08";
  ctx.fillRect(0, 0, ws.w, ws.h);
  (fog.ops || []).forEach(function(op){
    var s = op.shape;
    ctx.globalCompositeOperation = op.op === "reveal" ? "destination-out" : "source-over";
    ctx.fillStyle = "#120d08";
    ctx.beginPath();
    if(s.type === "rect") ctx.rect(s.x, s.y, s.w, s.h);
    else if(s.type === "cells"){
      var cell = s.cell || 25;
      (s.runs || []).forEach(function(r){
        ctx.rect(r[1] * cell, r[0] * cell, (r[2] - r[1] + 1) * cell, cell);
      });
    }
    else ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
    ctx.fill();
  });
  ctx.globalCompositeOperation = "source-over";
  fogCache = { canvas:c, key:key };
  return c;
}
function drawFog(ctx, fog, ws, player){
  if(!fog || fog.mode !== "fog") return;
  ctx.save();
  ctx.globalAlpha = player ? 1 : .58;
  ctx.drawImage(fogCanvasFor(fog, ws), 0, 0, ws.w, ws.h);
  ctx.restore();
  if(!player){
    /* bordo della nebbia per il DM */
    ctx.save();
    ctx.strokeStyle = "rgba(217,108,44,.5)";
    ctx.lineWidth = 2.4 / Math.max(view.scale, .2);
    ctx.setLineDash([10 / Math.max(view.scale, .2), 8 / Math.max(view.scale, .2)]);
    ctx.strokeRect(4, 4, ws.w - 8, ws.h - 8);
    ctx.restore();
  }
}
var fogLimitWarnedAt = 0;
function addFogOp(op, shape){
  if(state.fog.mode !== "fog"){ state.fog = { mode:"fog", ops: [] }; }
  if(state.fog.ops.length >= 1500){
    if(Date.now() - fogLimitWarnedAt > 5000){
      fogLimitWarnedAt = Date.now();
      showGlobalToast("Limite della nebbia raggiunto (1500 pennellate): usa «Copri tutto» o «Rivela tutto» per ripartire pulito.", true);
    }
    return false;
  }
  state.fog.ops.push({ op:op, shape:shape });
  fogCache.key = "";
  return true;
}

/* ---------- 2.1.0: rivela/nascondi stanza intera ---------- */
var roomHover = null; /* {shape,label} anteprima sotto il puntatore */
function knownRooms(){
  var rooms = [];
  var objs = (state.drawing && state.drawing.objects) || [];
  var labels = objs.filter(function(o){ return o.type === "etichetta"; });
  objs.filter(function(o){ return o.type === "stanza"; }).forEach(function(o, i){
    var lab = labels.filter(function(l){
      return l.x >= o.x && l.x <= o.x + o.w && l.y >= o.y && l.y <= o.y + o.h;
    })[0];
    rooms.push({ x:o.x, y:o.y, w:o.w, h:o.h,
                 label: lab ? lab.text : "Stanza " + (i + 1), source:"editor" });
  });
  if(state.map && state.map.type === "sketch" &&
     typeof layoutFor === "function"){
    layoutFor(state.map.seed).rooms.forEach(function(r){
      rooms.push({ x:r.x, y:r.y, w:r.w, h:r.h, label:r.label,
                   source:"schizzo" });
    });
  }
  return rooms;
}
function roomAt(p){
  var rooms = knownRooms();
  for(var i = rooms.length - 1; i >= 0; i--){
    var r = rooms[i];
    if(p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h)
      return r;
  }
  return null;
}
/* Area chiusa da muri/porte su mappa senza stanze note: flood fill su
   griglia. Barriere: muri disegnati, perimetri delle stanze, porte
   chiuse. Porte aperte = passaggio. Se l'area tocca il bordo o è
   enorme non è una stanza: si torna null e si suggerisce il rettangolo. */
function floodRoomShape(p){
  var ws = worldSize();
  var cell = clamp(Math.round((state.grid.size || 50) / 2), 10, 40);
  while(ws.w / cell > 200 || ws.h / cell > 200) cell += 5;
  var cols = Math.ceil(ws.w / cell), rows = Math.ceil(ws.h / cell);
  var barrier = new Uint8Array(cols * rows);
  function markSegment(a, b, thick){
    var minx = Math.min(a[0], b[0]) - thick, maxx = Math.max(a[0], b[0]) + thick;
    var miny = Math.min(a[1], b[1]) - thick, maxy = Math.max(a[1], b[1]) + thick;
    var c0 = Math.max(0, Math.floor(minx / cell)), c1 = Math.min(cols - 1, Math.floor(maxx / cell));
    var r0 = Math.max(0, Math.floor(miny / cell)), r1 = Math.min(rows - 1, Math.floor(maxy / cell));
    for(var r = r0; r <= r1; r++) for(var c = c0; c <= c1; c++){
      var ctr = { x:(c + .5) * cell, y:(r + .5) * cell };
      if(distToSegment(ctr, a, b) <= thick) barrier[r * cols + c] = 1;
    }
  }
  var objs = (state.drawing && state.drawing.objects) || [];
  var hasBarrier = false;
  objs.forEach(function(o){
    if(o.type === "muro" && o.points && o.points.length > 1){
      hasBarrier = true;
      for(var i = 0; i < o.points.length - 1; i++)
        markSegment(o.points[i], o.points[i + 1], (o.width || 12) / 2 + cell * .45);
    }else if(o.type === "stanza"){
      hasBarrier = true;
      var t = cell * .55;
      markSegment([o.x, o.y], [o.x + o.w, o.y], t);
      markSegment([o.x + o.w, o.y], [o.x + o.w, o.y + o.h], t);
      markSegment([o.x + o.w, o.y + o.h], [o.x, o.y + o.h], t);
      markSegment([o.x, o.y + o.h], [o.x, o.y], t);
    }
  });
  objs.filter(function(o){ return o.type === "porta"; }).forEach(function(o){
    var half = (o.size || 50) / 2;
    if(o.open){
      /* porta aperta: libera il passaggio nelle barriere */
      var c0 = Math.max(0, Math.floor((o.x - half) / cell));
      var c1 = Math.min(cols - 1, Math.floor((o.x + half) / cell));
      var r0 = Math.max(0, Math.floor((o.y - half) / cell));
      var r1 = Math.min(rows - 1, Math.floor((o.y + half) / cell));
      for(var r = r0; r <= r1; r++) for(var c = c0; c <= c1; c++)
        if(Math.hypot((c + .5) * cell - o.x, (r + .5) * cell - o.y) <= half)
          barrier[r * cols + c] = 0;
    }else{
      hasBarrier = true;
      if(o.dir === "v") markSegment([o.x, o.y - half], [o.x, o.y + half], cell * .55);
      else markSegment([o.x - half, o.y], [o.x + half, o.y], cell * .55);
    }
  });
  if(!hasBarrier) return null;
  var sc = clamp(Math.floor(p.x / cell), 0, cols - 1);
  var sr = clamp(Math.floor(p.y / cell), 0, rows - 1);
  if(barrier[sr * cols + sc]){
    var found = null;
    for(var rad = 1; rad <= 3 && !found; rad++)
      for(var dr = -rad; dr <= rad && !found; dr++)
        for(var dc = -rad; dc <= rad; dc++){
          var rr2 = sr + dr, cc2 = sc + dc;
          if(rr2 >= 0 && cc2 >= 0 && rr2 < rows && cc2 < cols &&
             !barrier[rr2 * cols + cc2]){ found = [rr2, cc2]; break; }
        }
    if(!found) return null;
    sr = found[0]; sc = found[1];
  }
  var seen = new Uint8Array(cols * rows);
  var queue = [[sr, sc]]; seen[sr * cols + sc] = 1;
  var count = 0, touchesBorder = false;
  while(queue.length){
    var cur = queue.pop(), r = cur[0], c = cur[1];
    count++;
    if(r === 0 || c === 0 || r === rows - 1 || c === cols - 1)
      touchesBorder = true;
    [[1,0],[-1,0],[0,1],[0,-1]].forEach(function(d){
      var nr = r + d[0], nc = c + d[1];
      if(nr < 0 || nc < 0 || nr >= rows || nc >= cols) return;
      var idx = nr * cols + nc;
      if(seen[idx] || barrier[idx]) return;
      seen[idx] = 1; queue.push([nr, nc]);
    });
  }
  if(touchesBorder || count > cols * rows * .55 || count < 4) return null;
  var runs = [];
  for(var r2 = 0; r2 < rows; r2++){
    var start = -1;
    for(var c2 = 0; c2 <= cols; c2++){
      var on = c2 < cols && seen[r2 * cols + c2];
      if(on && start < 0) start = c2;
      if(!on && start >= 0){ runs.push([r2, start, c2 - 1]); start = -1; }
    }
  }
  return { type:"cells", cell:cell, runs:runs };
}
function roomShapeAt(p){
  var room = roomAt(p);
  if(room) return { label: room.label,
                    shape: { type:"rect", x:room.x, y:room.y, w:room.w, h:room.h },
                    room: room };
  var shape = floodRoomShape(p);
  if(shape) return { label: "Area chiusa", shape: shape, room: null };
  return null;
}
function applyRoomFog(op, found){
  if(state.fog.mode !== "fog") state.fog = { mode:"fog", ops: [] };
  if(!addFogOp(op, found.shape)){
    showGlobalToast("Nebbia al limite (1500 pennellate): «" + found.label +
      "» non è stata " + (op === "reveal" ? "rivelata" : "nascosta") +
      ". Usa «Copri tutto» o «Rivela tutto» per ripartire pulito.", true);
    return;
  }
  /* porte sul perimetro: coerenti con la stanza (mai oltre una
     porta chiusa: si rivela solo il varco della porta stessa) */
  if(found.room){
    var r = found.room;
    ((state.drawing && state.drawing.objects) || [])
      .filter(function(o){ return o.type === "porta"; })
      .forEach(function(o){
        var onBorder =
          o.x >= r.x - 30 && o.x <= r.x + r.w + 30 &&
          o.y >= r.y - 30 && o.y <= r.y + r.h + 30 &&
          (Math.abs(o.x - r.x) <= 30 || Math.abs(o.x - (r.x + r.w)) <= 30 ||
           Math.abs(o.y - r.y) <= 30 || Math.abs(o.y - (r.y + r.h)) <= 30);
        if(onBorder){
          var half = (o.size || 50) / 2;
          addFogOp(op, { type:"rect", x:o.x - half, y:o.y - half,
                         w:o.size || 50, h:o.size || 50 });
        }
      });
  }
  fogCache.key = "";
  save(); drawMap(); renderTokens();
  if(typeof publishPlayerSnapshot === "function") publishPlayerSnapshot(true);
  renderRoomList();
  showGlobalToast(op === "reveal"
    ? "«" + found.label + "» rivelata ai giocatori."
    : "«" + found.label + "» nascosta ai giocatori.");
}
function roomFogState(r){
  var pts = [
    { x:r.x + r.w / 2, y:r.y + r.h / 2 },
    { x:r.x + 20, y:r.y + 20 }, { x:r.x + r.w - 20, y:r.y + 20 },
    { x:r.x + 20, y:r.y + r.h - 20 }, { x:r.x + r.w - 20, y:r.y + r.h - 20 }
  ];
  var fogged = pts.filter(function(p){ return pointFogged(p); }).length;
  if(state.fog.mode !== "fog" || fogged === 0) return "rivelata";
  if(fogged === pts.length) return "nascosta";
  return "parziale";
}
function renderRoomList(){
  var list = $("#roomList");
  if(!list) return;
  var rooms = knownRooms();
  if(!rooms.length){
    list.innerHTML = '<p class="dice-hint" style="margin:0">Nessuna stanza nota su questa mappa. Disegna stanze con l\'editor, oppure usa «Rivela stanza» su un\'area chiusa da muri e porte; in alternativa rettangolo o pennello.</p>';
    return;
  }
  list.innerHTML = rooms.map(function(r, i){
    return '<div class="room-item"><span class="nm">' + esc(r.label) +
      '</span><span class="st">' + roomFogState(r) + '</span>' +
      '<button type="button" class="btn small" data-room-reveal="' + i + '">Rivela</button>' +
      '<button type="button" class="btn small" data-room-hide="' + i + '">Nascondi</button></div>';
  }).join("");
}
window.__braciereRoomHover = function(e){
  if(typeof toolMode === "undefined" ||
     (toolMode !== "nebbia-stanza-rivela" && toolMode !== "nebbia-stanza-nascondi")){
    if(roomHover){ roomHover = null; drawMap(); }
    return;
  }
  var p = clampWorld(screenToWorld(e));
  var key = Math.round(p.x / 25) + ":" + Math.round(p.y / 25) + ":" +
    state.drawing.objects.length + ":" + (state.map.seed || "");
  if(roomHover && roomHover.key === key) return;
  var found = roomShapeAt(p);
  roomHover = found ? { key:key, shape:found.shape, label:found.label } : null;
  var vp = $("#mapViewport");
  if(vp) vp.style.cursor = found ? "pointer" : "crosshair";
  drawMap();
};

/* ---------- sagome area ---------- */
var TEMPLATE_LABELS = { cerchio:"Cerchio", cono:"Cono", linea:"Linea", quadrato:"Quadrato" };
function drawTemplateShape(ctx, t, gridSize){
  var s = t.size * gridSize;
  ctx.save();
  ctx.translate(t.x, t.y);
  ctx.rotate((t.angle || 0) * Math.PI / 180);
  ctx.fillStyle = "rgba(217,108,44,.30)";
  ctx.strokeStyle = "rgba(180,77,24,.95)";
  ctx.lineWidth = 3;
  ctx.beginPath();
  if(t.kind === "cerchio") ctx.arc(0, 0, s, 0, Math.PI * 2);
  else if(t.kind === "quadrato") ctx.rect(-s/2, -s/2, s, s);
  else if(t.kind === "cono"){
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, s, -Math.PI/6, Math.PI/6);
    ctx.closePath();
  }else{ /* linea: larga un quadretto, lunga size quadretti */
    ctx.rect(0, -gridSize/2, s, gridSize);
  }
  ctx.fill(); ctx.stroke();
  ctx.fillStyle = "rgba(180,77,24,.95)";
  ctx.beginPath(); ctx.arc(0, 0, 6, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}
function drawTemplates(ctx, templates, gridSize){
  (templates || []).forEach(function(t){ drawTemplateShape(ctx, t, gridSize); });
  var sel = (templates || []).filter(function(t){ return t.id === selectedTemplateId; })[0];
  if(sel && templates === state.templates){
    ctx.save();
    ctx.strokeStyle = "#fff7ea";
    ctx.lineWidth = 2.4 / Math.max(view.scale, .2);
    ctx.setLineDash([8 / Math.max(view.scale, .2), 6 / Math.max(view.scale, .2)]);
    ctx.beginPath();
    ctx.arc(sel.x, sel.y, sel.size * gridSize + 10, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}
function templateHit(p){
  var g = state.grid.size;
  for(var i = state.templates.length - 1; i >= 0; i--){
    var t = state.templates[i], s = t.size * g;
    var a = (t.angle || 0) * Math.PI / 180;
    var dx = p.x - t.x, dy = p.y - t.y;
    /* coordinate locali ruotate: test geometrico per forma */
    var lx = dx * Math.cos(a) + dy * Math.sin(a);
    var ly = -dx * Math.sin(a) + dy * Math.cos(a);
    var tol = g * .35;
    if(t.kind === "cerchio"){
      if(Math.hypot(dx, dy) <= Math.max(s, tol)) return t;
    }else if(t.kind === "quadrato"){
      if(Math.abs(lx) <= s/2 + tol && Math.abs(ly) <= s/2 + tol) return t;
    }else if(t.kind === "cono"){
      var dist = Math.hypot(dx, dy);
      if(dist <= tol) return t;
      if(lx > 0 && dist <= s + tol &&
         Math.abs(Math.atan2(ly, lx)) <= Math.PI/6 + tol/Math.max(dist,1))
        return t;
    }else{ /* linea */
      if(lx >= -tol && lx <= s + tol && Math.abs(ly) <= g/2 + tol) return t;
    }
  }
  return null;
}
function placeTemplate(kind){
  if(capReached(state.templates, CAPS.templates, "sagome")) return;
  var ctr = viewCenterWorld(), ws = worldSize();
  var t = { id:uid(), kind:kind,
            x:clamp(ctr.x, 40, ws.w - 40), y:clamp(ctr.y, 40, ws.h - 40),
            size: kind === "linea" ? 6 : 3, angle:0 };
  state.templates.push(t);
  selectedTemplateId = t.id;
  save(); drawMap(); updateTemplateRow();
}
function selectedTemplate(){
  return state.templates.filter(function(t){ return t.id === selectedTemplateId; })[0] || null;
}
function updateTemplateRow(){
  var row = $("#templateRow"), t = selectedTemplate();
  if(!row) return;
  row.hidden = !t;
  if(t){
    $("#templateLbl").textContent = TEMPLATE_LABELS[t.kind] + " · " + t.size +
      " quadretti · " + Math.round(t.angle || 0) + "°";
    var inp = $("#templateSize");
    if(document.activeElement !== inp) inp.value = t.size;
  }
}

/* ---------- spilli DM e righello ---------- */
function drawDmPins(ctx){
  state.dmPins.forEach(function(pin){
    ctx.save();
    ctx.translate(pin.x, pin.y);
    ctx.fillStyle = "#b3352b";
    ctx.strokeStyle = "#fff7ea"; ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(-13, -20, -11, -30);
    ctx.arc(0, -30, 11, Math.PI, 0);
    ctx.quadraticCurveTo(13, -20, 0, 0);
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = "#fff7ea";
    ctx.beginPath(); ctx.arc(0, -30, 4.4, 0, Math.PI * 2); ctx.fill();
    if(pin.text){
      ctx.font = "700 19px Public Sans, sans-serif";
      var w = Math.min(340, ctx.measureText(pin.text).width + 22);
      ctx.fillStyle = "rgba(36,26,16,.9)";
      rr(ctx, 14, -46, w, 34, 9); ctx.fill();
      ctx.strokeStyle = "rgba(216,196,156,.7)"; ctx.lineWidth = 1.8;
      rr(ctx, 14, -46, w, 34, 9); ctx.stroke();
      ctx.fillStyle = "#f6e8cb"; ctx.textAlign = "left"; ctx.textBaseline = "middle";
      ctx.fillText(pin.text, 25, -28, w - 20);
    }
    ctx.restore();
  });
}
function fmtDist(squares){
  var m = squares * 1.5, ft = squares * 5;
  var main = state.unit === "ft"
    ? (Math.round(ft * 10) / 10).toLocaleString("it-IT") + " ft"
    : (Math.round(m * 10) / 10).toLocaleString("it-IT") + " m";
  var other = state.unit === "ft"
    ? (Math.round(m * 10) / 10).toLocaleString("it-IT") + " m"
    : (Math.round(ft * 10) / 10).toLocaleString("it-IT") + " ft";
  return main + " (" + other + ")";
}
function rulerTotalSquares(){
  var pts = ruler.points.slice();
  if(ruler.preview && !ruler.done) pts.push(ruler.preview);
  var total = 0;
  for(var i = 1; i < pts.length; i++)
    total += Math.hypot(pts[i].x - pts[i-1].x, pts[i].y - pts[i-1].y) / state.grid.size;
  return total;
}
function updateRulerReadout(){
  var el = $("#rulerReadout");
  if(!el) return;
  if(!ruler.points.length){ el.hidden = true; return; }
  var sq = rulerTotalSquares();
  el.hidden = false;
  el.innerHTML = fmtDist(sq) + " · " +
    (Math.round(sq * 10) / 10).toLocaleString("it-IT") + " quadretti" +
    "<small>" + (ruler.done
      ? "Misura finita: tocca la mappa per ricominciare, Esc per cancellare."
      : "Tocca per aggiungere un punto, doppio tocco per finire, Esc per cancellare.") + "</small>";
}
function drawRuler(ctx){
  var pts = ruler.points.slice();
  if(ruler.preview && !ruler.done && pts.length) pts.push(ruler.preview);
  if(!pts.length) return;
  ctx.save();
  ctx.strokeStyle = "#d96c2c";
  ctx.fillStyle = "#d96c2c";
  ctx.lineWidth = 3.4 / Math.max(view.scale, .25);
  ctx.setLineDash([11 / Math.max(view.scale, .25), 7 / Math.max(view.scale, .25)]);
  ctx.beginPath();
  pts.forEach(function(p, i){ if(i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y); });
  ctx.stroke();
  ctx.setLineDash([]);
  pts.forEach(function(p){
    ctx.beginPath(); ctx.arc(p.x, p.y, 7 / Math.max(view.scale, .25), 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#fff7ea"; ctx.lineWidth = 2 / Math.max(view.scale, .25); ctx.stroke();
    ctx.strokeStyle = "#d96c2c";
  });
  ctx.font = "800 " + Math.round(17 / Math.max(view.scale, .3)) + "px Public Sans, sans-serif";
  ctx.textAlign = "center";
  for(var i = 1; i < pts.length; i++){
    var sq = Math.hypot(pts[i].x - pts[i-1].x, pts[i].y - pts[i-1].y) / state.grid.size;
    var mx = (pts[i].x + pts[i-1].x) / 2, my = (pts[i].y + pts[i-1].y) / 2 - 12;
    var txt = fmtDist(sq);
    var w = ctx.measureText(txt).width + 16;
    ctx.fillStyle = "rgba(36,26,16,.88)";
    rr(ctx, mx - w/2, my - 15, w, 30, 8); ctx.fill();
    ctx.fillStyle = "#f6e8cb"; ctx.textBaseline = "middle";
    ctx.fillText(txt, mx, my + 1);
  }
  ctx.restore();
}

/* ---------- livelli extra sulla mappa del DM ---------- */
var fogRectPreview = null;
function drawCombatLayers(ctx, player){
  var ws = worldSize();
  drawFog(ctx, state.fog, ws, player);
  if(!player && roomHover && typeof toolMode !== "undefined" &&
     toolMode.indexOf("nebbia-stanza") === 0){
    ctx.save();
    ctx.fillStyle = toolMode === "nebbia-stanza-rivela"
      ? "rgba(255,217,168,.30)" : "rgba(20,12,6,.42)";
    ctx.strokeStyle = "#ffd9a8";
    ctx.lineWidth = 3 / Math.max(view.scale, .2);
    var hs = roomHover.shape;
    ctx.beginPath();
    if(hs.type === "rect") ctx.rect(hs.x, hs.y, hs.w, hs.h);
    else if(hs.type === "cells"){
      (hs.runs || []).forEach(function(r){
        ctx.rect(r[1] * hs.cell, r[0] * hs.cell,
                 (r[2] - r[1] + 1) * hs.cell, hs.cell);
      });
    }
    ctx.fill(); ctx.stroke();
    ctx.restore();
  }
  drawTemplates(ctx, state.templates, state.grid.size);
  if(!player){
    drawDmPins(ctx);
    drawRuler(ctx);
    if(fogRectPreview){
      ctx.save();
      ctx.fillStyle = "rgba(217,108,44,.28)";
      ctx.strokeStyle = "#d96c2c"; ctx.lineWidth = 2.6 / Math.max(view.scale, .2);
      ctx.fillRect(fogRectPreview.x, fogRectPreview.y, fogRectPreview.w, fogRectPreview.h);
      ctx.strokeRect(fogRectPreview.x, fogRectPreview.y, fogRectPreview.w, fogRectPreview.h);
      ctx.restore();
    }
  }
}

/* ---------- strumenti mappa: modalità e puntatore ---------- */
var TOOL_LABELS = {
  muovi:"Muovi", righello:"Righello", "nebbia-rivela":"Nebbia: rivela",
  "nebbia-nascondi":"Nebbia: nascondi", "nebbia-rettangolo":"Nebbia: rettangolo",
  "nebbia-stanza-rivela":"Nebbia: rivela stanza (un clic)",
  "nebbia-stanza-nascondi":"Nebbia: nascondi stanza (un clic)",
  spillo:"Spillo DM", sagoma:"Sagome"
, ping:"Ping ai giocatori" };
function setToolMode(mode){
  toolMode = mode;
  if(mode.indexOf("nebbia") === 0 && state.fog.mode !== "fog"){
    state.fog = { mode:"fog", ops: [] };
    fogCache.key = "";
    save(); drawMap(); renderTokens();
  }
  $$("[data-map-tool]").forEach(function(b){
    b.setAttribute("aria-pressed",
      b.getAttribute("data-map-tool") === mode ? "true" : "false");
  });
  var vp = $("#mapViewport");
  if(vp) vp.style.cursor = mode === "muovi" ? "" : "crosshair";
  var hint = $(".map-hint");
  if(hint && !editor.on){
    hint.textContent = mode === "muovi"
      ? "Trascina per spostarti · Ctrl+rotella o pinch per lo zoom · rotella per scorrere · trascina le pedine · tocca una porta per aprirla"
      : "Strumento: " + TOOL_LABELS[mode] + " · Esc per tornare a Muovi";
  }
}
var toolDrag = null;
var pendingDoorTap = null;
var pendingStairsTap = null;
var pinEdit = null; /* {id|null, x, y} */
function openPinRow(pin, point){
  pinEdit = pin ? { id:pin.id, x:pin.x, y:pin.y }
                : { id:null, x:point.x, y:point.y };
  $("#pinRow").hidden = false;
  $("#pinInput").value = pin ? pin.text : "";
  $("#pinDeleteBtn").hidden = !pin;
  $("#pinInput").focus();
}
function closePinRow(){ pinEdit = null; $("#pinRow").hidden = true; }
function mapToolPointerDown(e){
  if(editor.on) return false;
  if(typeof v22DmPingPointerDown === "function" && v22DmPingPointerDown(e)){
    toolDrag = { kind:"none" }; return true;
  }
  var p = clampWorld(screenToWorld(e));
  if(toolMode === "righello"){
    if(ruler.done){ ruler = { points: [], preview: null, done: false }; }
    ruler.points.push(p);
    ruler.preview = p;
    drawMap(); updateRulerReadout();
    toolDrag = { kind:"righello" };
    return true;
  }
  if(toolMode === "nebbia-rivela" || toolMode === "nebbia-nascondi"){
    var op = toolMode === "nebbia-rivela" ? "reveal" : "hide";
    toolDrag = { kind:"fog-brush", op:op, last:p };
    addFogOp(op, { type:"circle", x:p.x, y:p.y, r:state.grid.size * .85 });
    drawMap(); positionTokens();
    return true;
  }
  if(toolMode === "nebbia-stanza-rivela" ||
     toolMode === "nebbia-stanza-nascondi"){
    var op2 = toolMode === "nebbia-stanza-rivela" ? "reveal" : "hide";
    var found = roomShapeAt(p);
    if(found) applyRoomFog(op2, found);
    else showGlobalToast(
      "Qui non trovo una stanza né un'area chiusa da muri e porte: " +
      "usa il rettangolo o il pennello, oppure disegna la stanza con l'editor.", true);
    toolDrag = { kind:"none" };
    return true;
  }
  if(toolMode === "nebbia-rettangolo"){
    toolDrag = { kind:"fog-rect", start:p };
    fogRectPreview = { x:p.x, y:p.y, w:0, h:0 };
    drawMap();
    return true;
  }
  if(toolMode === "spillo"){
    var near = state.dmPins.filter(function(pin){
      return Math.hypot(pin.x - p.x, pin.y - p.y) < 42 / Math.max(view.scale, .3);
    })[0];
    openPinRow(near || null, p);
    toolDrag = { kind:"none" };
    return true;
  }
  if(toolMode === "sagoma" || toolMode === "muovi"){
    /* In modalità Muovi le sagome non bloccano il pan: si spostano
       solo con lo strumento Sagome. */
    var t = toolMode === "sagoma" ? templateHit(p) : null;
    if(t){
      selectedTemplateId = t.id;
      toolDrag = { kind:"template", t:t, dx:t.x - p.x, dy:t.y - p.y, moved:false };
      drawMap(); updateTemplateRow();
      return true;
    }
    if(toolMode === "muovi"){
      /* porta: un tocco (senza trascinare) la apre o la chiude;
         se invece trascini, la mappa si sposta come sempre */
      var door = state.drawing.objects.filter(function(o){
        return o.type === "porta";
      }).map(function(o){ return { o:o, d:doorHitDistance(o,p) }; })
        .filter(function(x){
          return x.d <= Math.max(18,(x.o.size||50)*.34);
        }).sort(function(a,b){ return a.d-b.d; })
        .map(function(x){ return x.o; })[0];
      if(door && !e.target.closest(".token")) pendingDoorTap = door;
      /* 4.2: scala — un tocco (senza trascinare) passa al piano collegato */
      var stairs = state.drawing.objects.filter(function(o){
        return o.type === "oggetto" && o.kind === "scala" && o.link;
      }).filter(function(o){
        return Math.hypot(o.x - p.x, o.y - p.y) <=
          Math.max(30, (o.size || 50) * 0.55);
      }).sort(function(a, b){
        return Math.hypot(a.x - p.x, a.y - p.y) -
               Math.hypot(b.x - p.x, b.y - p.y);
      })[0];
      if(stairs && !e.target.closest(".token")) pendingStairsTap = stairs;
    }
    if(toolMode === "sagoma"){
      selectedTemplateId = null;
      drawMap(); updateTemplateRow();
      toolDrag = { kind:"none" };
      return true;
    }
  }
  return false;
}
function mapToolPointerMove(e){
  if(!toolDrag) return false;
  var p = clampWorld(screenToWorld(e));
  if(toolDrag.kind === "righello"){
    ruler.preview = p;
    drawMap(); updateRulerReadout();
  }else if(toolDrag.kind === "fog-brush"){
    var spacing = state.grid.size * .42;
    if(Math.hypot(p.x - toolDrag.last.x, p.y - toolDrag.last.y) >= spacing){
      toolDrag.last = p;
      addFogOp(toolDrag.op, { type:"circle", x:p.x, y:p.y, r:state.grid.size * .85 });
      drawMap(); positionTokens();
    }
  }else if(toolDrag.kind === "fog-rect"){
    var s = toolDrag.start;
    fogRectPreview = { x:Math.min(s.x, p.x), y:Math.min(s.y, p.y),
                       w:Math.abs(p.x - s.x), h:Math.abs(p.y - s.y) };
    drawMap();
  }else if(toolDrag.kind === "template"){
    var ws = worldSize();
    toolDrag.t.x = clamp(p.x + toolDrag.dx, 0, ws.w);
    toolDrag.t.y = clamp(p.y + toolDrag.dy, 0, ws.h);
    toolDrag.moved = true;
    drawMap();
  }
  return true;
}
function mapToolPointerUp(e){
  if(!toolDrag) return false;
  var d = toolDrag; toolDrag = null;
  if(d.kind === "fog-brush"){ save(); renderTokens(); }
  else if(d.kind === "fog-rect"){
    if(fogRectPreview && fogRectPreview.w > 8 && fogRectPreview.h > 8){
      addFogOp("reveal", { type:"rect", x:fogRectPreview.x, y:fogRectPreview.y,
                           w:fogRectPreview.w, h:fogRectPreview.h });
    }
    fogRectPreview = null;
    save(); drawMap(); renderTokens();
  }
  else if(d.kind === "template" && d.moved) save();
  return true;
}

/* ---------- pannello rapido pedina selezionata ---------- */
function renderTokenQuick(){
  if(!isShown($("#mapPanel"))) return;
  var box = $("#tokenQuick");
  if(!box) return;
  var sel = selectedEntity();
  if(!sel){ box.hidden = true; return; }
  var o = sel.obj;
  box.hidden = false;
  $("#tokenQuickName").textContent = o.name;
  $("#tokenQuickHp").textContent = o.hp + "/" + o.hpMax + " PV · CA " + o.ac +
    (o.hp <= 0 ? (sel.kind === "char" ? " · a terra" : " · sconfitto") : "") +
    (o.visible === false ? " · nascosta ai giocatori" : "");
  $("#tokenQuickVis").textContent = o.visible === false ? "Mostra ai giocatori" : "Nascondi ai giocatori";
  var concBtn = $("#tokenQuickConc");
  if(concBtn){
    concBtn.setAttribute("aria-pressed", o.conc ? "true" : "false");
    concBtn.textContent = o.conc ? "Concentrazione: " + o.conc : "Concentrazione";
  }
  var concRoll = $("#tokenQuickConcRoll");
  if(concRoll){
    var pending = window.__bracierePendingConc;
    concRoll.hidden = !(pending && pending.id === o.id);
    if(pending && pending.id === o.id)
      concRoll.textContent = "Tira TS concentrazione (CD " + pending.dc + ")";
  }
  $("#tokenQuickRemove").hidden = sel.kind !== "creature";
  var last = lastRollTotal();
  var btn = $("#tokenQuickLast");
  btn.disabled = last == null;
  btn.textContent = last == null ? "Applica ultimo tiro" : "Applica ultimo tiro (" + last + ")";
}

/* Barra pedina selezionata (danno/cura/visibilità/condizioni):
   cablata a parte e in modo idempotente, così funziona in finestra
   principale e in ogni pannello staccato anche se un altro blocco
   di eventi dovesse fallire. */
function bindTokenQuickEvents(){
  var showHidden = $("#showHiddenBtn");
  if(showHidden && !showHidden.dataset.bound){
    showHidden.dataset.bound = "1";
    showHidden.addEventListener("click", function(){
      var n = 0;
      (state.creatures || []).forEach(function(cr){
        if(cr.visible === false){ cr.visible = true; n++; }
      });
      if(n){
        save(); renderTokens(); renderInitiative();
        publishPlayerSnapshot(true);
        showGlobalToast(n === 1
          ? "Pedina mostro mostrata ai giocatori."
          : n + " pedine mostro mostrate ai giocatori.");
      }
    });
  }
  var dmg = $("#tokenQuickDamage");
  if(!dmg || dmg.dataset.bound) return;
  dmg.dataset.bound = "1";
  var condSel = $("#tokenQuickCond");
  if(condSel && !condSel.options.length){
    condSel.innerHTML = CONDITIONS.map(function(c){
      return '<option value="' + esc(c) + '">' + esc(c) + "</option>";
    }).join("");
  }
  var condBtn = $("#tokenQuickCondBtn");
  if(condBtn) condBtn.addEventListener("click", function(){
    var sel = selectedEntity(); if(!sel || !condSel) return;
    var cond = condSel.value;
    if(!Array.isArray(sel.obj.conditions)) sel.obj.conditions = [];
    var at = sel.obj.conditions.indexOf(cond);
    if(at >= 0) sel.obj.conditions.splice(at, 1);
    else sel.obj.conditions.push(cond);
    showGlobalToast(cond + (at >= 0 ? " tolta a " : " applicata a ") + sel.obj.name + ".");
    save(); renderTokens(); renderInitiative(); renderTokenQuick();
    if(sel.kind === "char" && sel.obj.id === state.selectedId)
      renderConditions();
  });
  var concBtn2 = $("#tokenQuickConc");
  if(concBtn2) concBtn2.addEventListener("click", function(){
    var sel = selectedEntity(); if(!sel) return;
    if(sel.obj.conc){
      showGlobalToast(sel.obj.name + " smette di concentrarsi su «" +
        sel.obj.conc + "».");
      sel.obj.conc = "";
      if(window.__bracierePendingConc &&
         window.__bracierePendingConc.id === sel.obj.id)
        window.__bracierePendingConc = null;
    }else{
      sel.obj.conc = "incantesimo";
      showGlobalToast(sel.obj.name + " ora mantiene la concentrazione: " +
        "se subisce danni, Braciere ricorda il TS (CD max(10, metà danno)).");
    }
    save(); renderTokens(); renderTokenQuick();
  });
  var concRoll2 = $("#tokenQuickConcRoll");
  if(concRoll2) concRoll2.addEventListener("click", function(){
    var sel = selectedEntity();
    var pending = window.__bracierePendingConc;
    if(!sel || !pending || pending.id !== sel.obj.id) return;
    var bonus = 0;
    if(sel.kind === "char" && typeof saveTotal === "function")
      bonus = saveTotal(sel.obj, "COS");
    var name = sel.obj.name.split(" ")[0] + " — concentrazione (CD " +
      pending.dc + ")";
    window.__bracierePendingConc = null;
    doRoll("1d20" + (bonus ? fmtMod(bonus) : ""), name, { name:name },
      function(entry){
        if(entry.total >= pending.dc)
          showGlobalToast(sel.obj.name + " mantiene la concentrazione (" +
            entry.total + " contro CD " + pending.dc + ").");
        else{
          sel.obj.conc = "";
          save(); renderTokens(); renderTokenQuick();
          showGlobalToast(sel.obj.name + " perde la concentrazione (" +
            entry.total + " contro CD " + pending.dc + ").", true);
        }
      });
    renderTokenQuick();
  });
/* pedina selezionata: danno/cura rapidi */
function quickAmount(){
  return Math.max(0, intOr($("#tokenQuickAmount").value, 0));
}
$("#tokenQuickDamage").addEventListener("click", function(){
  var sel = selectedEntity(); if(!sel) return;
  if(!quickAmount()){
    showGlobalToast("Quantità 0: nessun danno applicato a " + sel.obj.name + ".", true);
    return;
  }
  applyHp(sel.kind, sel.obj, -quickAmount());
});
$("#tokenQuickHeal").addEventListener("click", function(){
  var sel = selectedEntity(); if(!sel) return;
  if(!quickAmount()){
    showGlobalToast("Quantità 0: nessuna cura applicata a " + sel.obj.name + ".", true);
    return;
  }
  applyHp(sel.kind, sel.obj, quickAmount());
});
$("#tokenQuickLast").addEventListener("click", function(){
  var sel = selectedEntity(), last = lastRollTotal();
  if(!sel) return;
  if(last == null){
    showGlobalToast("Nessun tiro danni da applicare: i tiri di iniziativa non contano come danno.", true);
    return;
  }
  applyHp(sel.kind, sel.obj, -Math.max(0, last));
});
$("#tokenQuickVis").addEventListener("click", function(){
  var sel = selectedEntity(); if(!sel) return;
  sel.obj.visible = sel.obj.visible === false ? true : false;
  save(); renderTokens(); renderInitiative(); renderTokenQuick();
});
$("#tokenQuickRemove").addEventListener("click", function(){
  var sel = selectedEntity();
  if(!sel || sel.kind !== "creature") return;
  confirmDialog("Togliere " + sel.obj.name + " dalla mappa?",
    "La pedina e il suo ingresso in iniziativa verranno rimossi. La scheda mostro resta.",
    "Togli pedina").then(function(ok){
      if(!ok) return;
      removeInitiativeEntries(function(en){ return en.creatureId === sel.obj.id; });
      state.creatures = state.creatures.filter(function(c){ return c.id !== sel.obj.id; });
      selectedTokenRef = { kind:"char", id:state.selectedId };
      save(); renderTokens(); renderInitiative(); renderMonsterChips(); renderTokenQuick();
    });
});
var sheetLast = $("#applyLastRollBtn");
if(sheetLast) sheetLast.addEventListener("click", function(){
  var last = lastRollTotal();
  if(last == null){
    showGlobalToast("Nessun tiro danni da applicare: i tiri di iniziativa non contano come danno.", true);
    return;
  }
  var c = selected();
  applyHp("char", c, -Math.max(0, last));
  renderCharChips();
});
}

/* ---------- mostri ---------- */
var CR_XP = [
  [0,10],[0.125,25],[0.25,50],[0.5,100],[1,200],[2,450],[3,700],[4,1100],
  [5,1800],[6,2300],[7,2900],[8,3900],[9,5000],[10,5900],[11,7200],[12,8400],
  [13,10000],[14,11500],[15,13000],[16,15000],[17,18000],[18,20000],[19,22000],
  [20,25000],[21,33000],[22,41000],[23,50000],[24,62000],[25,75000],[26,90000],
  [27,105000],[28,120000],[29,135000],[30,155000]
];
function crValue(cr){
  var s = String(cr == null ? "1" : cr).trim();
  var m = s.match(/^(\d+)\s*\/\s*(\d+)$/);
  if(m) return +m[2] > 0 ? clamp((+m[1]) / (+m[2]), 0, 30) : 1;
  if(!/^\d+([.,]\d+)?$/.test(s)) return 1;
  var v = parseFloat(s.replace(",", "."));
  return isFinite(v) ? clamp(v, 0, 30) : 1;
}
function crXp(cr){
  var v = crValue(cr), best = CR_XP[0];
  CR_XP.forEach(function(row){ if(Math.abs(row[0] - v) < Math.abs(best[0] - v)) best = row; });
  return best[1];
}
function selectedMonster(){
  return state.monsters.filter(function(m){ return m.id === state.selectedMonsterId; })[0] ||
         state.monsters[0] || null;
}
function setMonsterStatus(msg, isErr){
  var el = $("#monsterStatus");
  if(el){ el.textContent = msg || ""; el.classList.toggle("err", !!isErr); }
  if(msg && (isErr || $("#tab-mostri").hidden)) showGlobalToast(msg, isErr);
}
function renderMonsterChips(){
  if(!isShown($("#tab-mostri"))) return;
  var box = $("#monsterChips");
  if(!box) return;
  if(!state.monsters.length){
    box.innerHTML = '<span class="recent-empty">Nessun mostro: creane uno con «Nuovo mostro».</span>';
    return;
  }
  box.innerHTML = state.monsters.map(function(m){
    var onTable = state.creatures.filter(function(c){ return c.monsterId === m.id; }).length;
    return '<button type="button" class="tchip' +
      (m.id === state.selectedMonsterId ? " selected" : "") +
      '" data-monster="' + esc(m.id) + '" style="--tc:' + esc(m.color) + ';padding-right:12px">' +
      '<span class="avatar">' + esc((m.name || "?").trim().charAt(0).toUpperCase()) + "</span>" +
      esc(m.name) + ' <span style="color:var(--muted);font-size:12px">GS ' + esc(m.cr) +
      (onTable ? " · " + onTable + " in mappa" : "") + "</span></button>";
  }).join("");
}
function buildMonsterRows(){
  $("#mStats").innerHTML = STATS.map(function(s){
    return '<div class="stat"><div class="sn">' + s.k + " · " + s.name + "</div>" +
      '<button type="button" class="mod" data-mroll-stat="' + s.k +
      '" title="Prova di ' + s.name + '">+0</button>' +
      '<input type="number" min="1" max="30" step="1" data-mstat="' + s.k +
      '" aria-label="Punteggio di ' + s.name + ' del mostro"></div>';
  }).join("");
  $("#mSaves").innerHTML = STATS.map(function(s){
    return '<div class="roll-row">' +
      '<button type="button" class="prof-dot" data-msave-prof="' + s.k +
      '" aria-pressed="false" aria-label="Competenza del mostro nel tiro salvezza su ' +
      s.name + '"><i></i></button>' +
      '<button type="button" class="rname" data-mroll-save="' + s.k + '"><span>' +
      s.name + "</span></button>" +
      '<span class="rtot" data-msave-total="' + s.k + '">+0</span></div>';
  }).join("");
}
function monsterSaveTotal(m, k){
  return statMod(m.stats[k]) + (m.saveProf[k] ? (m.profBonus || 2) : 0);
}
function renderMonsterAttacks(m){
  $("#mAttacks").innerHTML = m.attacks.map(function(a, i){
    return '<div class="atk-row">' +
      '<div class="field"><label>Attacco</label><input type="text" maxlength="50" data-atk-name="' + i +
      '" value="' + esc(a.name) + '" autocomplete="off" aria-label="Nome attacco ' + (i+1) + '"></div>' +
      '<div class="field"><label>Bonus</label><input type="number" step="1" data-atk-bonus="' + i +
      '" value="' + a.bonus + '" aria-label="Bonus attacco ' + esc(a.name) + '"></div>' +
      '<div class="field"><label>Danni</label><input type="text" maxlength="30" data-atk-damage="' + i +
      '" value="' + esc(a.damage) + '" autocomplete="off" placeholder="1d8+3" aria-label="Danni attacco ' + esc(a.name) + '"></div>' +
      '<button type="button" class="btn primary" data-atk-hit="' + i +
      '" title="Tira per colpire con ' + esc(a.name) + '" aria-label="Tira per colpire con ' + esc(a.name) + '"><svg class="ic"><use href="#i-sword"/></svg></button>' +
      '<button type="button" class="btn" data-atk-dmg="' + i +
      '" title="Tira i danni di ' + esc(a.name) + '" aria-label="Tira i danni di ' + esc(a.name) + '"><svg class="ic"><use href="#i-dice"/></svg></button>' +
      '<button type="button" class="btn danger" data-atk-remove="' + i +
      '" title="Togli attacco" aria-label="Togli attacco ' + esc(a.name) + '">×</button>' +
      '<div class="field" style="flex:1 1 100%"><label>Note attacco (gittata, effetti, CD…)</label>' +
      '<input type="text" maxlength="300" data-atk-note="' + i +
      '" value="' + esc(a.note || "") + '" autocomplete="off" ' +
      'placeholder="Es. Gittata 9/36 m; TS su FOR CD 13 o prono" ' +
      'aria-label="Note attacco ' + esc(a.name) + '"></div>' +
      "</div>";
  }).join("") || '<p class="dice-hint">Nessun attacco: aggiungine uno qui sotto.</p>';
}
function renderMonsterEditor(){
  if(!isShown($("#tab-mostri"))) return;
  if(!$("#mStats").children.length) buildMonsterRows();
  var m = selectedMonster();
  var editor = $("#monsterEditor");
  if(!editor) return;
  editor.hidden = !m;
  renderMonsterChips();
  if(!m) return;
  state.selectedMonsterId = m.id;
  if(document.activeElement !== $("#mName")) $("#mName").value = m.name;
  if(document.activeElement !== $("#mType")) $("#mType").value = m.type;
  if(document.activeElement !== $("#mCr")) $("#mCr").value = m.cr;
  if(document.activeElement !== $("#mAc")) $("#mAc").value = m.ac;
  if(document.activeElement !== $("#mHp")) $("#mHp").value = m.hpMax;
  if(document.activeElement !== $("#mSpeed")) $("#mSpeed").value = m.speed;
  if(document.activeElement !== $("#mTraits")) $("#mTraits").value = m.traits;
  [["#mProf", m.profBonus], ["#mColor", m.color],
   ["#mSkills", m.skills || ""], ["#mSenses", m.senses || ""],
   ["#mLanguages", m.languages || ""],
   ["#mResistances", m.resistances || ""],
   ["#mImmunities", m.immunities || ""],
   ["#mVulnerabilities", m.vulnerabilities || ""]
  ].forEach(function(pair){
    var el = $(pair[0]);
    if(el && document.activeElement !== el) el.value = pair[1];
  });
  $("#mXpLbl").value = crXp(m.cr).toLocaleString("it-IT") + " PE";
  $$("[data-mstat]").forEach(function(inp){
    if(document.activeElement !== inp) inp.value = m.stats[inp.getAttribute("data-mstat")];
  });
  STATS.forEach(function(s){
    var btn = $('[data-mroll-stat="' + s.k + '"]');
    if(btn) btn.textContent = fmtMod(statMod(m.stats[s.k]));
    var tot = $('[data-msave-total="' + s.k + '"]');
    if(tot) tot.textContent = fmtMod(monsterSaveTotal(m, s.k));
    var dot = $('[data-msave-prof="' + s.k + '"]');
    if(dot) dot.setAttribute("aria-pressed", m.saveProf[s.k] ? "true" : "false");
  });
  if(!$("#mAttacks").contains(document.activeElement)) renderMonsterAttacks(m);
}
function spawnMonsters(monster, count, opts){
  opts = opts || {};
  count = Math.floor(+count);
  if(!isFinite(count) || count < 1) return [];
  count = clamp(count, 1, 30);
  count = Math.min(count, Math.max(0, 120 - state.creatures.length));
  if(!count){
    setMonsterStatus("Troppe pedine in mappa (120): togliene qualcuna prima di aggiungerne altre.", true);
    return [];
  }
  var existingList = state.creatures.filter(function(c){ return c.monsterId === monster.id; });
  var existing = existingList.length;
  var usedNums = {};
  existingList.forEach(function(c){
    var m = String(c.name || "").match(/(\d+)\s*$/);
    if(m) usedNums[+m[1]] = true;
    /* una pedina senza numero occupa il «1»: niente Goblin + Goblin 1 */
    if(String(c.name || "") === monster.name) usedNums[1] = true;
  });
  var nextNum = 1;
  var allocNum = function(){
    while(usedNums[nextNum]) nextNum++;
    usedNums[nextNum] = true;
    return nextNum++;
  };
  var ctr = viewCenterWorld(), ws = worldSize();
  var spawned = [];
  for(var i = 0; i < count; i++){
    var suffix = (count > 1 || existing > 0) ? " " + allocNum() : "";
    var name = sliceText(monster.name, 60 - suffix.length) + suffix;
    var col = i % 5, row = Math.floor(i / 5);
    var creature = {
      id: uid(), monsterId: monster.id, name: name,
      hp: monster.hpMax, hpMax: monster.hpMax, ac: monster.ac,
      color: monster.color, conditions: [],
      /* 2.1.0: pedine mostro nascoste ai giocatori finché il DM non le rivela */
      visible: opts.visible === true,
      initMod: statMod(monster.stats.DES),
      token: { x: clamp(ctr.x + (col - Math.min(count, 5) / 2 + .5) * state.grid.size * 1.15, 30, ws.w - 30),
               y: clamp(ctr.y + row * state.grid.size * 1.15, 30, ws.h - 30) }
    };
    state.creatures.push(creature);
    spawned.push(creature);
  }
  selectedTokenRef = { kind:"creature", id:spawned[0].id };
  save(); renderTokens(); renderMonsterChips();
  return spawned;
}
function upsertCreatureInitiative(creature, total){
  var e = state.initiative.entries.filter(function(x){ return x.creatureId === creature.id; })[0];
  if(e){ e.init = total; e.name = creature.name; e.hp = creature.hp; e.hpMax = creature.hpMax; e.ac = creature.ac; }
  else if(capReached(state.initiative.entries, CAPS.initiative, "ingressi in iniziativa")){
    return null;
  }else{
    e = { id:uid(), charId:null, creatureId:creature.id, name:creature.name,
          init:total, hp:creature.hp, hpMax:creature.hpMax, ac:creature.ac, visible:true };
    state.initiative.entries.push(e);
  }
  if(!state.initiative.activeId) state.initiative.activeId = e.id;
  return e;
}

/* ---------- costruttore di incontri ---------- */
var XP_THRESHOLDS = [
  [25,50,75,100],[50,100,150,200],[75,150,225,400],[125,250,375,500],
  [250,500,750,1100],[300,600,900,1400],[350,750,1100,1700],[450,900,1400,2100],
  [550,1100,1600,2400],[600,1200,1900,2800],[800,1600,2400,3600],[1000,2000,3000,4500],
  [1100,2200,3400,5100],[1250,2500,3800,5700],[1400,2800,4300,6400],[1600,3200,4800,7200],
  [2000,3900,5900,8800],[2100,4200,6300,9500],[2400,4900,7300,10900],[2800,5700,8500,12700]
];
function encounterMultiplier(count, partySize){
  var steps = [0.5, 1, 1.5, 2, 2.5, 3, 4, 5];
  var idx = count <= 1 ? 1 : count === 2 ? 2 : count <= 6 ? 3 :
            count <= 10 ? 4 : count <= 14 ? 5 : 6;
  if(partySize < 3) idx++;
  else if(partySize > 5) idx--;
  return steps[clamp(idx, 0, steps.length - 1)];
}
function encounterCalc(){
  var qty = state.encounter.qty || {};
  var totalXp = 0, count = 0;
  state.monsters.forEach(function(m){
    var q = clamp(parseInt(qty[m.id], 10) || 0, 0, 30);
    totalXp += q * crXp(m.cr);
    count += q;
  });
  var partyCount = clamp(state.encounter.partyCount || 4, 1, 12);
  var partyLevel = clamp(state.encounter.partyLevel || 3, 1, 20);
  var mult = encounterMultiplier(count, partyCount);
  var adjusted = Math.round(totalXp * mult);
  var th = XP_THRESHOLDS[partyLevel - 1].map(function(v){ return v * partyCount; });
  var difficulty = count === 0 ? "—" :
    adjusted >= th[3] ? "Mortale" : adjusted >= th[2] ? "Difficile" :
    adjusted >= th[1] ? "Media" : "Facile";
  return { totalXp:totalXp, count:count, mult:mult, adjusted:adjusted,
           thresholds:th, difficulty:difficulty,
           partyCount:partyCount, partyLevel:partyLevel };
}
/* Budget incontro 2024 (basso/moderato/alto per personaggio): si
   confronta coi PE totali senza moltiplicatore. Valori indicativi. */
var BUDGET_2024 = [
  [50,75,100],[100,150,200],[150,225,400],[250,375,500],[500,750,1100],
  [600,900,1400],[750,1100,1700],[1000,1500,2100],[1300,2000,2600],
  [1600,2300,3100],[1900,2900,4100],[2200,3700,4700],[2600,4200,5400],
  [2900,4900,6200],[3300,5400,7800],[3800,6100,9800],[4500,7200,11700],
  [5000,8700,14200],[5500,10700,17200],[6400,13200,22000]
];
function budget2024Text(calc){
  var b = BUDGET_2024[calc.partyLevel - 1].map(function(v){
    return v * calc.partyCount; });
  var label = !calc.count ? "—" :
    calc.totalXp >= b[2] ? "alto o oltre" :
    calc.totalXp >= b[1] ? "moderato-alto" :
    calc.totalXp >= b[0] ? "basso-moderato" : "sotto il basso";
  return "Budget 2024 (PE totali, senza moltiplicatore): basso " +
    b[0].toLocaleString("it-IT") + " · moderato " +
    b[1].toLocaleString("it-IT") + " · alto " +
    b[2].toLocaleString("it-IT") + " → questo incontro è " + label + ".";
}
function renderEncounter(){
  if(!isShown($("#tab-mostri"))) return;
  var rows = $("#encRows");
  if(!rows) return;
  if(document.activeElement !== $("#partyCount"))
    $("#partyCount").value = state.encounter.partyCount;
  if(document.activeElement !== $("#partyLevel"))
    $("#partyLevel").value = state.encounter.partyLevel;
  if(!rows.contains(document.activeElement)){
    rows.innerHTML = state.monsters.map(function(m){
      var q = clamp(parseInt((state.encounter.qty || {})[m.id], 10) || 0, 0, 30);
      return '<div class="enc-row"><span class="nm">' + esc(m.name) +
        "<small>GS " + esc(m.cr) + " · " + crXp(m.cr).toLocaleString("it-IT") +
        " PE · CA " + m.ac + " · " + m.hpMax + " PV</small></span>" +
        '<label class="sr-only" for="enc-qty-' + esc(m.id) + '">Quantità di ' + esc(m.name) + "</label>" +
        '<input id="enc-qty-' + esc(m.id) + '" type="number" min="0" max="30" step="1" value="' + q +
        '" data-enc-qty="' + esc(m.id) + '"></div>';
    }).join("") || '<p class="dice-hint">Nessun mostro disponibile.</p>';
  }
  var calc = encounterCalc();
  var cls = calc.difficulty.toLowerCase();
  $("#encResult").innerHTML =
    '<div class="diff ' + cls + '">' +
    (calc.count ? "Difficoltà stimata: " + calc.difficulty : "Scegli i mostri dell'incontro") +
    "</div><p>" + calc.count + " mostri · " + calc.totalXp.toLocaleString("it-IT") +
    " PE totali · PE corretti ×" + String(calc.mult).replace(".", ",") + " = <b>" +
    calc.adjusted.toLocaleString("it-IT") + " PE</b> per " + calc.partyCount +
    " personaggi di livello " + calc.partyLevel + ".<br>Soglie del gruppo: facile " +
    calc.thresholds[0].toLocaleString("it-IT") + " · media " +
    calc.thresholds[1].toLocaleString("it-IT") + " · difficile " +
    calc.thresholds[2].toLocaleString("it-IT") + " · mortale " +
    calc.thresholds[3].toLocaleString("it-IT") + " PE corretti.<br>" +
    budget2024Text(calc) + "</p>";
}
function startEncounter(){
  var qty = state.encounter.qty || {};
  var picks = state.monsters.filter(function(m){ return (parseInt(qty[m.id], 10) || 0) > 0; });
  if(!picks.length){
    setMonsterStatus("Scegli almeno un mostro con quantità maggiore di zero.", true);
    return;
  }
  var calc = encounterCalc();
  var placeable = Math.min(calc.count, Math.max(0, 120 - state.creatures.length));
  confirmDialog("Avviare l'incontro?",
    placeable + " mostri" +
    (placeable < calc.count
      ? " (su " + calc.count + " scelti: limite di 120 pedine in mappa)"
      : "") + " (" + calc.difficulty.toLowerCase() + ", " +
    calc.adjusted.toLocaleString("it-IT") + " PE corretti) verranno piazzati sulla mappa " +
    "e l'iniziativa ripartirà da zero per personaggi e mostri. Le pedine già in mappa restano.",
    "Avvia incontro").then(function(ok){
      if(!ok) return;
      var spawned = [];
      picks.forEach(function(m){
        spawned = spawned.concat(spawnMonsters(m, parseInt(qty[m.id], 10) || 0));
      });
      state.initiative = { entries: [], activeId: null, round: 1 };
      save(); renderInitiative();
      if(window.innerWidth < 1024) setView("mappa");
      var participants = state.characters.map(function(c){
        return { kind:"char", obj:c, mod:statMod(c.stats.DES) };
      }).concat(spawned.map(function(c){
        return { kind:"creature", obj:c, mod:c.initMod || 0 };
      }));
      rollGroupInitiative(null, participants, "Iniziativa dell'incontro");
      setMonsterStatus("Incontro avviato: " + spawned.length + " pedine nascoste in mappa (mostrale ai giocatori quando vuoi), iniziativa tirata.");
    });
}

/* ---------- libreria mappe ---------- */
var thumbCache = {};
function mapThumb(entry){
  var dj = JSON.stringify(entry.drawing) + JSON.stringify(entry.fog.ops || []);
  var hash = 0;
  for(var hi = 0; hi < dj.length; hi++)
    hash = ((hash << 5) - hash + dj.charCodeAt(hi)) | 0;
  var sig = entry.id + "|" + entry.map.type + "|" + entry.map.seed + "|" +
    (entry.map.image ? entry.map.image.length + entry.map.image.slice(-16) : 0) + "|" +
    dj.length + "|" + hash + "|" + entry.fog.mode;
  if(thumbCache[sig]) return thumbCache[sig];
  var url;
  if(entry.map.type === "image" && entry.map.image){
    url = entry.map.image;
  }else{
    var c = document.createElement("canvas");
    c.width = 320; c.height = 220;
    var ctx = c.getContext("2d");
    ctx.scale(320 / WORLD.w, 220 / WORLD.h);
    if(entry.map.type === "blank") drawBlank(ctx, WORLD);
    else drawSketch(ctx, entry.map.seed);
    (entry.drawing.objects || []).forEach(function(o){ drawDrawObject(ctx, o, "all"); });
    if(entry.fog && entry.fog.mode === "fog"){
      ctx.fillStyle = "rgba(18,13,8,.45)";
      ctx.fillRect(0, 0, WORLD.w, WORLD.h);
    }
    url = c.toDataURL("image/jpeg", .82);
  }
  if(Object.keys(thumbCache).length > 24) thumbCache = {};
  thumbCache[sig] = url;
  return url;
}
function renderLibrary(){
  if(!isShown($("#tab-archivio"))) return;
  var grid = $("#libraryGrid");
  if(!grid) return;
  syncLibraryEntry();
  grid.innerHTML = state.maps.map(function(entry){
    var active = entry.id === state.currentMapId;
    return '<div class="map-card' + (active ? " active" : "") + '">' +
      '<img class="thumb" src="' + esc(mapThumb(entry)) + '" alt="Anteprima di ' + esc(entry.name) + '">' +
      '<div class="body">' +
      '<label class="sr-only" for="map-name-' + esc(entry.id) + '">Nome della mappa</label>' +
      '<input id="map-name-' + esc(entry.id) + '" type="text" maxlength="80" value="' +
      esc(entry.name) + '" data-map-rename="' + esc(entry.id) + '">' +
      '<div class="row">' +
      '<button type="button" class="btn small' + (active ? "" : " primary") + '" data-map-open="' +
      esc(entry.id) + '"' + (active ? " disabled" : "") + ">" +
      (active ? "In uso" : "Apri") + "</button>" +
      '<button type="button" class="btn small danger" data-map-delete="' + esc(entry.id) +
      '">Elimina</button></div></div></div>';
  }).join("");
}

/* ---------- vista giocatori: snapshot senza segreti ----------
   Costruzione difensiva: uno stato parziale o di una versione precedente
   non deve mai far fallire la pubblicazione (in nativo la finestra
   giocatori resterebbe in attesa senza alcun segnale). Ciò che manca
   diventa vuoto; ciò che è segreto (pedine nascoste, spilli, note,
   schede, diario di campagna) non entra mai nello snapshot:
   lo snapshot è costruito per elenco esplicito di campi e il
   diario (state.diary) non è tra questi. */
function buildPlayerSnapshot(){
  var map = state.map || {};
  var grid = state.grid || {};
  var initiativeState = state.initiative || {};
  var drawingObjects = (state.drawing && Array.isArray(state.drawing.objects))
    ? state.drawing.objects : [];
  var tokens = allEntities().filter(function(e){
    var tok = (e.obj && e.obj.token) || {};
    return e.obj && e.obj.visible !== false &&
      !pointFogged({ x:tok.x, y:tok.y }, state.fog);
  }).map(function(e){
    var o = e.obj, tok = o.token || {};
    return {
      /* 3.2: id anche delle creature VISIBILI (nascoste/sotto nebbia
         sono già escluse sopra): serve a indicare il bersaglio.
         È un id opaco, nessun dato segreto. */
      id: String(o.id || ""),
      name: String(o.name || ""), color: o.color,
      x: isFinite(tok.x) ? tok.x : 0, y: isFinite(tok.y) ? tok.y : 0,
      portrait: e.kind === "char" && o.portrait && DATA_IMG_RE.test(o.portrait) ? o.portrait : "",
      hpPct: e.kind === "char" && o.hpMax ? Math.round(clamp(o.hp / o.hpMax * 100, 0, 100)) : null,
      hpBand: e.kind === "char" ? null :
        (o.hp <= 0 ? "sconfitto" : o.hp / Math.max(1, o.hpMax) <= .3 ? "grave" :
         o.hp / Math.max(1, o.hpMax) <= .6 ? "ferito" : "sano"),
      conditions: Array.isArray(o.conditions) ? o.conditions.slice() : [],
      defeated: o.hp <= 0,
      /* aspetto 3D scelto dal DM (modello/arma/colori): solo pedine
         già visibili, campi sanificati, nessun segreto */
      look3d: sanitizeLook3d(o.look3d),
      rot: ((tok.rot || 0) % 360 + 360) % 360,
      scalePct: clamp(tok.scalePct || 100, 40, 300),
      isChar: e.kind === "char"
    };
  });
  var entityHiddenForPlayers = function(ent){
    if(!ent || ent.visible === false) return true;
    var tok = ent.token || {};
    return pointFogged({ x:tok.x, y:tok.y }, state.fog);
  };
  var initiative = sortedInitiative().filter(function(en){
    /* nascosta se QUALSIASI entità collegata è nascosta */
    if(en.charId && entityHiddenForPlayers(findEntity("char", en.charId)))
      return false;
    if(en.creatureId &&
       entityHiddenForPlayers(findEntity("creature", en.creatureId)))
      return false;
    if(en.charId || en.creatureId) return true;
    return en.visible !== false;
  }).map(function(en){
    var name = en.name;
    if(en.charId){ var c = findEntity("char", en.charId); if(c) name = c.name; }
    if(en.creatureId){ var cr = findEntity("creature", en.creatureId); if(cr) name = cr.name; }
    return { name:String(name || ""), init:en.init,
             active:en.id === initiativeState.activeId };
  });
  return {
    campaignName: state.campaignName || "Campagna",
    map: { type:map.type || "blank", seed:map.seed, name:map.name || "Mappa",
           image:map.image || "", w:map.w, h:map.h },
    drawing: { objects: drawingObjects.filter(function(o){
      if(!o || (o.type === "oggetto" && o.kind === "trappola") ||
         (o.type === "etichetta" && o.secret)) return false;
      if(!state.fog || state.fog.mode !== "fog") return true;
      /* sotto nebbia non viaggia: punti (etichette/oggetti/porte)
         col centro coperto; stanze solo se interamente coperte;
         muri/corridoi solo se tutti i punti sono coperti */
      if(o.type === "stanza")
        return ![[o.x,o.y],[o.x+o.w,o.y],[o.x,o.y+o.h],
                 [o.x+o.w,o.y+o.h],[o.x+o.w/2,o.y+o.h/2]]
          .every(function(p){ return pointFogged({x:p[0],y:p[1]}, state.fog); });
      if((o.type === "muro" || o.type === "corridoio") &&
         Array.isArray(o.points) && o.points.length)
        return !o.points.every(function(p){
          return pointFogged({ x:p[0], y:p[1] }, state.fog); });
      if(o.type === "porta"){
        /* porta sul confine: visibile se un lato è rivelato */
        var ang=(o.rot ? o.rot : (o.dir==="v"?90:0))*Math.PI/180;
        var nx=-Math.sin(ang), ny=Math.cos(ang), off=(o.size||50)*.38;
        return [[o.x,o.y],[o.x+nx*off,o.y+ny*off],
                [o.x-nx*off,o.y-ny*off]]
          .some(function(pt){
            return !pointFogged({x:pt[0],y:pt[1]}, state.fog);
          });
      }
      return !pointFogged({ x:o.x, y:o.y }, state.fog);
    }) },
    fog: deepClone(state.fog || { mode:"none", ops: [] }),
    templates: deepClone((Array.isArray(state.templates) ? state.templates : [])
      .filter(function(t){ return t && !pointFogged({ x:t.x, y:t.y }, state.fog); })),
    grid: { on:!!grid.on, size:grid.size || 50 },
    tokens: tokens,
    handouts: (Array.isArray(state.handouts) ? state.handouts : [])
      .filter(function(h){ return h.shared; })
      .map(function(h){ return { id:h.id, title:h.title, text:h.text,
                                 image:h.image || "" }; }),
    initiative: initiative,
    factions: (Array.isArray(state.factions) ? state.factions : [])
      .filter(function(f){ return f.shared; })
      .map(function(f){ return { name:f.name, goal:f.goal,
                                 clock:f.clock, max:f.max }; }),
    round: initiativeState.round || 1,
    history: (function(){
      /* nomi di creature nascoste o sotto nebbia: mai ai giocatori,
         nemmeno dentro etichetta/dettaglio di un tiro */
      var hiddenNames = [], visibleNames = {};
      (Array.isArray(state.creatures) ? state.creatures : []).forEach(function(cr){
        var tpl = (state.monsters || []).filter(function(m){
          return m.id === cr.monsterId;
        })[0];
        if(entityHiddenForPlayers(cr)){
          if(cr.name) hiddenNames.push(String(cr.name));
          /* nome del template solo se nessuna creatura VISIBILE lo porta:
             un Goblin in vista non diventa «Creatura nascosta» */
          if(tpl && tpl.name) hiddenNames.push("\u0001tpl:" + String(tpl.name));
        }else{
          if(cr.name) visibleNames[String(cr.name).toLowerCase()] = true;
          if(tpl && tpl.name) visibleNames[String(tpl.name).toLowerCase()] = true;
        }
      });
      (Array.isArray(state.characters) ? state.characters : []).forEach(function(c){
        if(entityHiddenForPlayers(c)){ if(c.name) hiddenNames.push(String(c.name)); }
        else if(c.name) visibleNames[String(c.name).toLowerCase()] = true;
      });
      /* NPC e schede mostro senza pedina visibile: un tiro dalla
         loro scheda non deve rivelarne il nome ai giocatori */
      (Array.isArray(state.npcs) ? state.npcs : []).forEach(function(n){
        var onMap = (state.creatures || []).some(function(cr){
          return cr.npcId === n.id && !entityHiddenForPlayers(cr); });
        if(!onMap && n.name) hiddenNames.push(String(n.name));
      });
      (Array.isArray(state.monsters) ? state.monsters : []).forEach(function(m){
        if(m.name && !visibleNames[String(m.name).toLowerCase()])
          hiddenNames.push(String(m.name));
      });
      var seenHidden = {};
      hiddenNames = hiddenNames.map(function(n){
        return n.indexOf("\u0001tpl:") === 0 ? n.slice(5) : n;
      }).filter(function(n){
        var k = n.toLowerCase();
        if(!n.trim() || seenHidden[k] || visibleNames[k]) return false;
        seenHidden[k] = true;
        return true;
      }).sort(function(a,b){ return b.length - a.length; });
      var escRe = function(t){
        return t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      };
      var anonymize = function(text){
        var out = String(text || "");
        hiddenNames.forEach(function(name){
          /* nome intero, senza distinzione di maiuscole */
          out = out.replace(new RegExp(
            "(^|[^A-Za-zÀ-ÿ0-9])" + escRe(name) +
            "(?=[^A-Za-zÀ-ÿ0-9]|$)", "gi"), "$1Creatura nascosta");
          var first = name.split(" ")[0];
          if(first && first !== name)
            out = out.replace(new RegExp(
              "(^|[^A-Za-zÀ-ÿ0-9])" + escRe(first) +
              "(?=[^A-Za-zÀ-ÿ0-9]|$)", "gi"), "$1Creatura nascosta");
        });
        return out;
      };
      return (Array.isArray(state.history) ? state.history : [])
        .slice(0, 6).map(function(h){
          h = h || {};
          return { total:h.total, label:anonymize(h.label),
                   name:anonymize(h.name || ""), important:!!h.important,
                   formula:h.formula, detail:anonymize(h.detail) };
        });
    })(),
    updatedAt: Date.now()
  };
}
var previewScreen = null;
var lastPublishedFingerprint = null;
var lastPublishedAt = 0;
/* Impronta leggera dello snapshot: le immagini (mappa, ritratti) pesano
   solo per lunghezza e coda, così il controllo periodico non deve
   serializzare megabyte di data URL a ogni giro. */
function snapshotFingerprint(snap){
  try{
    var light = {
      campaignName: snap.campaignName, round: snap.round,
      map: { type:snap.map.type, seed:snap.map.seed, name:snap.map.name,
             w:snap.map.w, h:snap.map.h,
             image: snap.map.image
               ? snap.map.image.length + ":" + snap.map.image.slice(-24) : "" },
      drawing: snap.drawing, fog: snap.fog, templates: snap.templates,
      grid: snap.grid, initiative: snap.initiative, history: snap.history,
      factions: snap.factions || [],
      handouts: (snap.handouts || []).map(function(h){
        return { id:h.id, title:h.title, text:h.text,
                 image: h.image ? h.image.length + ":" + h.image.slice(-24) : "" };
      }),
      tokens: snap.tokens.map(function(t){
        return { id:t.id || "", name:t.name, color:t.color, x:t.x, y:t.y, hpPct:t.hpPct, hpBand:t.hpBand,
                 conditions:t.conditions, defeated:t.defeated, isChar:t.isChar, rot:t.rot||0, scalePct:t.scalePct||100,
                 look3d:t.look3d || null,
                 portrait: t.portrait
                   ? t.portrait.length + ":" + t.portrait.slice(-24) : "" };
      })
    };
    return JSON.stringify(light);
  }catch(e){ return null; }
}
/* Pubblicazione incondizionata lato DM: all'avvio, a ogni salvataggio e
   con controllo periodico, indipendentemente da window.open, anteprima
   aperta o finestre giocatori note (in Tauri la finestra la crea il
   guscio Rust e window.open può ritornare null). Scrive sempre su
   entrambi i canali: chiave localStorage dedicata e BroadcastChannel,
   che il guscio relay-a tra le finestre native. */
var snapshotErrorWarnedAt = 0;
function snapshotErrorToast(msg){
  if(Date.now() - snapshotErrorWarnedAt < 15000) return;
  snapshotErrorWarnedAt = Date.now();
  if(typeof showGlobalToast === "function") showGlobalToast(msg, true);
}
function publishPlayerSnapshot(force){
  if(window.__BRACIERE_PLAYER_MODE__) return; /* sola lettura */
  /* Stato più nuovo in attesa di merge: non ripubblicare questa copia
     vecchia sopra quella buona già arrivata ai giocatori. */
  if(!force && window.__braciereSyncPending) return;
  /* Durante un drag lungo lo snapshot completo (con eventuale mappa
     fotografica) si aggiorna al massimo ogni 2,5s; a pedina
     rilasciata il salvataggio pubblica subito la posizione finale. */
  /* 4.0.1: niente strozzatura 2,5s — il canale rt-map porta i delta
     a ~30fps e lo snapshot resta rete di sicurezza rapida. Solo un
     tetto anti-raffica di 120ms durante i drag. */
  if(!force && window.__braciereMapDragActive &&
     Date.now() - lastPublishedAt < 120) return;
  var snap;
  try{ snap = buildPlayerSnapshot(); }
  catch(e){
    snapshotErrorToast("Vista giocatori non aggiornata: errore nella preparazione dello snapshot.");
    /* Mai un fallimento silenzioso: anche nel caso peggiore la finestra
       giocatori riceve uno snapshot sanificato e aggiornato. */
    snap = {
      campaignName: (state && state.campaignName) || "Campagna",
      map: { type:"blank", seed:0, name:"In attesa del tavolo del DM…",
             image:"", w:WORLD.w, h:WORLD.h },
      drawing: { objects: [] }, fog: { mode:"none", ops: [] },
      templates: [], grid: { on:false, size:50 }, tokens: [],
      initiative: [], round:1, history: [], updatedAt: Date.now()
    };
  }
  var fp = snapshotFingerprint(snap);
  /* dedupe, ma con battito periodico: se la finestra giocatori ha
     perso una scrittura (relay nativo, apertura in ritardo), entro
     pochi secondi riceve comunque uno snapshot fresco e completo,
     pedine incluse */
  if(!force && fp !== null && fp === lastPublishedFingerprint &&
     Date.now() - lastPublishedAt < 12000) return;
  lastPublishedFingerprint = fp;
  lastPublishedAt = Date.now();
  try{
    window.localStorage.setItem(PLAYER_SNAPSHOT_KEY, JSON.stringify(snap));
  }catch(e){
    /* Memoria piena (mappa fotografica enorme): pubblica almeno una
       versione leggera, così pedine, nebbia e iniziativa si aggiornano
       comunque anche dove BroadcastChannel non attraversa le finestre. */
    try{
      var slim = deepClone(snap);
      slim.map.image = "";
      slim.map.imageOmitted = true;
      slim.tokens.forEach(function(t){ t.portrait = ""; });
      window.localStorage.setItem(PLAYER_SNAPSHOT_KEY, JSON.stringify(slim));
    }catch(e2){
      snapshotErrorToast("Vista giocatori non sincronizzata: memoria del dispositivo piena o non disponibile.");
    }
  }
  if(playerChannel){
    try{ playerChannel.postMessage({ type:"snapshot", snapshot:snap }); }
    catch(e){
      snapshotErrorToast("Vista giocatori non sincronizzata: canale di comunicazione non disponibile.");
    }
  }
  if(previewScreen && !previewScreen.root.hidden){
    try{ renderPlayerScreen(previewScreen, snap); }
    catch(e){
      snapshotErrorToast("Anteprima giocatori non aggiornata: errore di disegno.");
    }
  }
  /* Sessione giocatori collegati: stesso snapshot sanificato, mai altro. */
  if(typeof sessionBroadcastSnapshot === "function"){
    try{ sessionBroadcastSnapshot(snap, fp); }
    catch(e){
      snapshotErrorToast("Sessione giocatori non aggiornata: errore di invio ai collegati.");
    }
  }
  /* 3.0.0 L: vetrine scelta personaggio riallineate (dedupe interna) */
  if(typeof v22CharPickDmBroadcastLists === "function")
    v22CharPickDmBroadcastLists();
}
/* Lato DM: oltre a pubblicare a ogni save(), ricontrolla periodicamente
   (copre trascinamenti e pennellate non ancora salvati; il dedupe evita
   scritture inutili) e risponde subito quando una finestra giocatori
   chiede lo snapshot. La richiesta si rileva su tre canali: messaggio
   BroadcastChannel, evento storage e — decisivo in Tauri, dove il guscio
   relay-a la scrittura eseguendola in questa finestra e l'evento
   storage non scatta nella finestra che scrive — lettura periodica
   della chiave di richiesta, confrontata con l'ultima vista. */
var playerSyncStarted = false;
var lastSeenPlayerRequest = null;
function readPlayerRequest(){
  try{ return window.localStorage.getItem(PLAYER_REQUEST_KEY); }
  catch(e){ return null; }
}
function startPlayerSyncPublisher(){
  if(playerSyncStarted || window.__BRACIERE_PLAYER_MODE__) return;
  playerSyncStarted = true;
  lastSeenPlayerRequest = readPlayerRequest();
  if(playerChannel){
    playerChannel.onmessage = function(e){
      if(e.data && e.data.type === "request-snapshot")
        publishPlayerSnapshot(true);
    };
  }
  window.addEventListener("storage", function(e){
    if(e.key === PLAYER_REQUEST_KEY && e.newValue){
      lastSeenPlayerRequest = e.newValue;
      publishPlayerSnapshot(true);
    }
  });
  setInterval(function(){
    var req = readPlayerRequest();
    if(req && req !== lastSeenPlayerRequest){
      lastSeenPlayerRequest = req;
      publishPlayerSnapshot(true);
    }else{
      publishPlayerSnapshot(false);
    }
  }, 250);
}

/* ---------- schermo giocatori (anteprima e finestra #player) ---------- */
function buildPlayerScreen(root, opts){
  root.innerHTML =
    '<div class="player-head"><span class="ttl"></span><span class="sub"></span>' +
    (opts.join
      ? '<span class="conn-pill" data-conn-pill><span class="dot"></span><span data-conn-txt>Connessione…</span></span>'
      : "") +
    '<span class="sp"></span>' +
    (opts.join ? "" :
      '<span class="player-zoom" role="group" aria-label="Zoom mappa">' +
      '<button type="button" class="btn small" data-player-zoom-out aria-label="Riduci zoom">−</button>' +
      '<span class="player-zoom-label" data-player-zoom-label>100%</span>' +
      '<button type="button" class="btn small" data-player-zoom-in aria-label="Aumenta zoom">+</button>' +
      '</span>') +
    '<button type="button" class="btn small" data-player-fit>Adatta mappa</button>' +
    (opts.join
      ? '<button type="button" class="btn small" data-join-leave>Esci</button>'
      : "") +
    (opts.closable
      ? '<button type="button" class="btn small" data-player-close>Chiudi anteprima (Esc)</button>'
      : "") +
    "</div>" +
    '<div class="player-body"><div class="player-map"><canvas></canvas>' +
    '<div class="player-tokens"></div></div>' +
    '<aside class="player-side">' +
    (opts.join
      ? '<h3>I tuoi dadi</h3><div class="player-rollbar">' +
        '<button type="button" class="btn small" data-join-roll="1d20">d20</button>' +
        '<button type="button" class="btn small" data-join-roll="1d12">d12</button>' +
        '<button type="button" class="btn small" data-join-roll="1d10">d10</button>' +
        '<button type="button" class="btn small" data-join-roll="1d8">d8</button>' +
        '<button type="button" class="btn small" data-join-roll="1d6">d6</button>' +
        '<button type="button" class="btn small" data-join-roll="1d4">d4</button>' +
        '<input type="text" data-join-formula maxlength="40" placeholder="Formula: 2d6+3" aria-label="Formula del tiro">' +
        '<button type="button" class="btn small" data-join-roll-custom>Tira</button></div>' +
        '<div class="player-roll-names">' +
        '<input type="text" data-join-roll-name maxlength="80" ' +
        'placeholder="Nome del tiro (facoltativo)" aria-label="Nome del tiro">' +
        ["Attacco","Danni","Salvezza","Prova","Iniziativa"].map(function(n){
          return '<button type="button" class="btn small" data-join-roll-chip="' +
            n + '">' + n + "</button>";
        }).join("") +
        "</div>" +
        '<p class="player-roll-note">Il tiro lo estrae il tavolo del DM e compare a tutti negli «Ultimi tiri».</p>'
      : "") +
    (opts.join ? '<div class="player-sheet" data-player-sheet hidden></div>' : "") +
    '<h3>Iniziativa</h3><ol class="player-init"></ol>' +
    '<div data-player-handouts></div>' +
    '<h3>Ultimi tiri</h3><ul class="player-rolls"></ul></aside></div>';
  var screen = {
    opts: opts,
    root: root,
    mapEl: $(".player-map", root),
    canvas: $("canvas", root),
    tokensEl: $(".player-tokens", root),
    view: { scale:.5, ox:0, oy:0, fitted:false, userMoved:false },
    snapshot: null,
    img: null, imgSrc: ""
  };
  if(typeof v22PingRegisterSurface === "function")
    v22PingRegisterSurface(opts.join ? "join" : "preview", screen.mapEl,
      function(){ return screen.view; });
  $("[data-player-fit]", root).addEventListener("click", function(){
    screen.view.fitted = false;
    screen.view.userMoved = false;
    drawPlayerMap(screen);
  });
  function playerZoomBy(factor){
    var rect = screen.mapEl.getBoundingClientRect();
    var cx = rect.width / 2, cy = rect.height / 2;
    var ns = clamp(screen.view.scale * factor, .06, 4);
    var k = ns / screen.view.scale;
    screen.view.ox = cx - (cx - screen.view.ox) * k;
    screen.view.oy = cy - (cy - screen.view.oy) * k;
    screen.view.scale = ns;
    screen.view.userMoved = true;
    positionPlayerTokens(screen);
    drawPlayerMap(screen);
  }
  var playerZoomOut = $("[data-player-zoom-out]", root);
  if(playerZoomOut) playerZoomOut.addEventListener("click", function(){
    playerZoomBy(0.8);
  });
  var playerZoomIn = $("[data-player-zoom-in]", root);
  if(playerZoomIn) playerZoomIn.addEventListener("click", function(){
    playerZoomBy(1.25);
  });
  var closeBtn = $("[data-player-close]", root);
  if(closeBtn) closeBtn.addEventListener("click", closePlayerPreview);
  var leaveBtn = $("[data-join-leave]", root);
  if(leaveBtn && typeof opts.onLeave === "function")
    leaveBtn.addEventListener("click", opts.onLeave);
  /* pan e zoom in sola lettura, personali: trascina, pinch a due dita,
     Ctrl+rotella. Non toccano mai la vista del DM. */
  var drag = null;
  var pointers = {};
  var pinch = null;
  function pointerList(){
    return Object.keys(pointers).map(function(k){ return pointers[k]; });
  }
  var ownDrag = null;
  function ownToken(){
    if(!screen.snapshot || !screen.snapshot.you) return null;
    return (screen.snapshot.tokens || []).filter(function(t){
      return t.id && t.id === screen.snapshot.you.charId;
    })[0] || null;
  }
  function ownWorld(e){
    var rect = screen.mapEl.getBoundingClientRect();
    return {
      x: (e.clientX - rect.left - screen.view.ox) / screen.view.scale,
      y: (e.clientY - rect.top - screen.view.oy) / screen.view.scale
    };
  }
  function ownClamp(x, y){
    var ws = { w: (screen.snapshot && screen.snapshot.map.w) || WORLD.w,
               h: (screen.snapshot && screen.snapshot.map.h) || WORLD.h };
    return { x: clamp(x, 24, Math.max(24, ws.w - 24)),
             y: clamp(y, 24, Math.max(24, ws.h - 24)) };
  }
  function finishOwnDrag(e){
    if(!ownDrag) return;
    var p = ownWorld(e);
    var pos = ownClamp(p.x + ownDrag.dx, p.y + ownDrag.dy);
    var tok = ownToken();
    if(tok){ tok.x = pos.x; tok.y = pos.y; positionPlayerTokens(screen); }
    /* l'eco dello snapshot non deve far saltare indietro la pedina */
    screen.ownOverride = { x: pos.x, y: pos.y, until: Date.now() + 2500 };
    ownDrag = null;
    if(typeof opts.onMove === "function") opts.onMove(pos.x, pos.y, true);
  }
  screen.mapEl.addEventListener("pointerdown", function(e){
    /* secondo dito mentre muovi la pedina: chiudi il movimento e
       passa al pinch, senza pedina appesa */
    if(ownDrag && e.pointerId !== ownDrag.id){
      finishOwnDrag(e);
      pointers[e.pointerId] = { x:e.clientX, y:e.clientY };
      try{ screen.mapEl.setPointerCapture(e.pointerId); }catch(err){}
      var pts0 = pointerList();
      if(pts0.length === 2){
        var rect0 = screen.mapEl.getBoundingClientRect();
        pinch = {
          d: Math.hypot(pts0[0].x - pts0[1].x, pts0[0].y - pts0[1].y) || 1,
          cx: (pts0[0].x + pts0[1].x) / 2 - rect0.left,
          cy: (pts0[0].y + pts0[1].y) / 2 - rect0.top,
          scale: screen.view.scale, ox: screen.view.ox, oy: screen.view.oy
        };
        drag = null;
      }
      e.preventDefault();
      return;
    }
    /* 2.0: trascina la propria pedina se assegnata e sbloccata.
       2.1.0: con offset di presa (niente salto al centro del dito). */
    var ownEl = e.target.closest ? e.target.closest(".token.own") : null;
    if(ownEl && screen.snapshot && screen.snapshot.you &&
       screen.snapshot.you.canMove && typeof opts.onMove === "function"){
      var tok0 = ownToken(), p0 = ownWorld(e);
      ownDrag = { id: e.pointerId, lastSent: 0,
                  dx: tok0 ? tok0.x - p0.x : 0,
                  dy: tok0 ? tok0.y - p0.y : 0 };
      pointers[e.pointerId] = { x:e.clientX, y:e.clientY };
      try{ screen.mapEl.setPointerCapture(e.pointerId); }catch(err){}
      e.preventDefault();
      return;
    }
    pointers[e.pointerId] = { x:e.clientX, y:e.clientY };
    try{ screen.mapEl.setPointerCapture(e.pointerId); }catch(err){}
    var pts = pointerList();
    if(pts.length === 2){
      var rect = screen.mapEl.getBoundingClientRect();
      pinch = {
        d: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1,
        cx: (pts[0].x + pts[1].x) / 2 - rect.left,
        cy: (pts[0].y + pts[1].y) / 2 - rect.top,
        scale: screen.view.scale, ox: screen.view.ox, oy: screen.view.oy
      };
      drag = null;
    }else{
      drag = { x:e.clientX, y:e.clientY, ox:screen.view.ox, oy:screen.view.oy };
    }
  });
  screen.mapEl.addEventListener("pointermove", function(e){
    if(ownDrag && e.pointerId === ownDrag.id){
      pointers[e.pointerId] = { x:e.clientX, y:e.clientY };
      var p1 = ownWorld(e);
      var pos1 = ownClamp(p1.x + ownDrag.dx, p1.y + ownDrag.dy);
      var tok = ownToken();
      if(tok){ tok.x = pos1.x; tok.y = pos1.y; positionPlayerTokens(screen); }
      screen.ownOverride = { x: pos1.x, y: pos1.y, until: Date.now() + 2500 };
      var now0 = Date.now();
      if(now0 - ownDrag.lastSent > 120){
        ownDrag.lastSent = now0;
        opts.onMove(pos1.x, pos1.y, false);
      }
      return;
    }
    if(pointers[e.pointerId]) pointers[e.pointerId] = { x:e.clientX, y:e.clientY };
    var pts = pointerList();
    if(pinch && pts.length >= 2){
      var rect = screen.mapEl.getBoundingClientRect();
      var d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1;
      var cx = (pts[0].x + pts[1].x) / 2 - rect.left;
      var cy = (pts[0].y + pts[1].y) / 2 - rect.top;
      var ns = clamp(pinch.scale * d / pinch.d, .06, 4);
      var k = ns / pinch.scale;
      screen.view.ox = cx - (pinch.cx - pinch.ox) * k;
      screen.view.oy = cy - (pinch.cy - pinch.oy) * k;
      screen.view.scale = ns;
      screen.view.userMoved = true;
      positionPlayerTokens(screen);
      drawPlayerMap(screen);
      return;
    }
    if(!drag) return;
    screen.view.ox = drag.ox + (e.clientX - drag.x);
    screen.view.oy = drag.oy + (e.clientY - drag.y);
    screen.view.userMoved = true;
    positionPlayerTokens(screen);
    drawPlayerMap(screen);
  });
  function endPointer(e){
    if(ownDrag && e.pointerId === ownDrag.id){
      finishOwnDrag(e);
      delete pointers[e.pointerId];
      return;
    }
    delete pointers[e.pointerId];
    if(pinch && pointerList().length === 1){
      /* fine pinch con un dito rimasto: continua come pan, senza
         dover sollevare e ritoccare (2.1.0) */
      var rest = pointerList()[0];
      pinch = null;
      drag = { x: rest.x, y: rest.y, ox: screen.view.ox, oy: screen.view.oy };
    }
    if(pointerList().length < 2) pinch = null;
    if(!pointerList().length) drag = null;
  }
  screen.mapEl.addEventListener("pointerup", endPointer);
  screen.mapEl.addEventListener("pointercancel", endPointer);
  if(opts.join && typeof opts.onRoll === "function"){
    var rollNameInp = $("[data-join-roll-name]", root);
    $$("[data-join-roll-chip]", root).forEach(function(b){
      b.addEventListener("click", function(){
        if(rollNameInp) rollNameInp.value = b.getAttribute("data-join-roll-chip");
      });
    });
    $$("[data-join-roll]", root).forEach(function(b){
      b.addEventListener("click", function(){
        opts.onRoll(b.getAttribute("data-join-roll"),
                    rollNameInp ? rollNameInp.value : "");
      });
    });
    var customBtn = $("[data-join-roll-custom]", root);
    var formulaInp = $("[data-join-formula]", root);
    var sendCustom = function(){
      var f = (formulaInp.value || "").trim();
      if(f) opts.onRoll(f, rollNameInp ? rollNameInp.value : "");
    };
    if(customBtn) customBtn.addEventListener("click", sendCustom);
    if(formulaInp) formulaInp.addEventListener("keydown", function(e){
      if(e.key === "Enter"){ e.preventDefault(); sendCustom(); }
    });
  }
  screen.mapEl.addEventListener("wheel", function(e){
    e.preventDefault();
    var rect = screen.mapEl.getBoundingClientRect();
    var cx = e.clientX - rect.left, cy = e.clientY - rect.top;
    var delta = e.deltaY;
    if(e.deltaMode === 1) delta *= 16;
    else if(e.deltaMode === 2) delta *= 400;
    var factor = e.ctrlKey
      ? Math.exp(clamp(delta, -60, 60) * .01)
      : Math.exp(clamp(delta, -240, 240) * .0012);
    var ns = clamp(screen.view.scale * factor, .06, 4);
    var k = ns / screen.view.scale;
    screen.view.ox = cx - (cx - screen.view.ox) * k;
    screen.view.oy = cy - (cy - screen.view.oy) * k;
    screen.view.scale = ns;
    screen.view.userMoved = true;
    positionPlayerTokens(screen);
    drawPlayerMap(screen);
  }, { passive:false });
  return screen;
}
function fitPlayerView(screen, cw, ch, ws){
  screen.view.scale = clamp(Math.min(cw / ws.w, ch / ws.h) * .985, .06, 4);
  screen.view.ox = (cw - ws.w * screen.view.scale) / 2;
  screen.view.oy = (ch - ws.h * screen.view.scale) / 2;
  screen.view.fitted = true;
}
/* Pedine giocatori ancorate alle coordinate mappa: posizionate prima
   (e indipendentemente) dal disegno del canvas, così seguono sempre
   pan, zoom e ridimensionamento. Solo pedine visibili nello snapshot:
   nascoste, spilli e HP esatti dei mostri non arrivano mai qui. */
function positionPlayerTokens(screen){
  var snap = screen.snapshot;
  if(!snap || !Array.isArray(snap.tokens)) return;
  var ws = { w: (snap.map && snap.map.w) || WORLD.w,
             h: (snap.map && snap.map.h) || WORLD.h };
  var size = clamp(52 * screen.view.scale, 26, 66);
  var sizeOf = function(t){ return Math.max(14, Math.round(size * clamp(t.scalePct||100,40,300)/100)); };
  var showNames = screen.view.scale >= .34;
  screen.tokensEl.innerHTML = snap.tokens.map(function(t){
    var tx = clamp(isFinite(t.x) ? t.x : ws.w/2, 24, Math.max(24, ws.w-24));
    var ty = clamp(isFinite(t.y) ? t.y : ws.h/2, 24, Math.max(24, ws.h-24));
    var sx = tx * screen.view.scale + screen.view.ox;
    var sy = ty * screen.view.scale + screen.view.oy;
    var color = /^#[0-9a-f]{6}$/i.test(t.color || "") ? t.color : "#888888";
    var inner = (t.portrait && DATA_IMG_RE.test(t.portrait)) ? '<img src="' + esc(t.portrait) + '" alt="">'
      : esc((t.name || "?").trim().charAt(0).toUpperCase());
    var isOwn = !!(snap.you && t.id && t.id === snap.you.charId);
    return '<span class="token' + (t.defeated ? " defeated" : "") +
      (isOwn ? " own" : "") +
      '" style="--tc:' + color + ";width:" + sizeOf(t) + "px;transform:translate(" +
      sx + "px," + sy + "px) translate(-50%," + (-sizeOf(t)/2) + 'px)' +
      (isOwn && snap.you.canMove ? "" : ";pointer-events:none") + '">' +
      '<span class="disc" style="width:' + sizeOf(t) + "px;height:" + sizeOf(t) +
      "px;font-size:" + Math.round(sizeOf(t) * .42) + "px;transform:rotate(" + (((t.rot||0)%360+360)%360) + 'deg)">' + inner + "</span>" +
      (showNames ? '<span class="tname">' + esc(String(t.name || "").split(" ")[0]) + "</span>" : "") +
      (t.hpPct != null
        ? '<span class="hpbar" style="width:' + size + 'px"><i class="' + (t.hpPct <= 30 ? "low" : t.hpPct <= 60 ? "mid" : "") +
          '" style="width:' + clamp(t.hpPct,0,100) + '%"></i></span>'
        : t.hpBand
          ? '<span class="hpbar" style="width:' + size + 'px" title="Salute: ' + esc(t.hpBand) + '"><i class="' +
            (t.hpBand === "grave" || t.hpBand === "sconfitto" ? "low" :
             t.hpBand === "ferito" ? "mid" : "") + '" style="width:' +
            (t.hpBand === "sano" ? 100 : t.hpBand === "ferito" ? 55 :
             t.hpBand === "grave" ? 25 : 0) + '%"></i></span>' : "") +
      (showNames && t.defeated ? '<span class="tbadge">' + (t.isChar ? "a terra" : "sconfitto") + "</span>" : "") +
      (showNames && t.conditions && t.conditions.length
        ? '<span class="tconds" title="' + esc(t.conditions.join(", ")) + '">' +
          t.conditions.map(function(x){
            return '<span title="' + esc(x) + '">' + (CONDITION_ICONS[x] || "•") + "</span>";
          }).join("") + "</span>" : "") +
      "</span>";
  }).join("");
}
function drawPlayerMap(screen){
  var snap = screen.snapshot;
  if(!snap) return;
  var cw = screen.mapEl.clientWidth, ch = screen.mapEl.clientHeight;
  if(!cw || !ch) return;
  var ws = { w: snap.map.w || WORLD.w, h: snap.map.h || WORLD.h };
  if(!screen.view.fitted) fitPlayerView(screen, cw, ch, ws);
  var zl = screen.root.querySelector("[data-player-zoom-label]");
  if(zl) zl.textContent = Math.round(screen.view.scale * 100) + "%";
  positionPlayerTokens(screen);
  var dpr = Math.min(window.devicePixelRatio || 1, 2);
  var canvas = screen.canvas;
  if(canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)){
    canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr);
  }
  var ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = "#171008"; ctx.fillRect(0, 0, cw, ch);
  ctx.translate(screen.view.ox, screen.view.oy);
  ctx.scale(screen.view.scale, screen.view.scale);
  if(snap.map.type === "image" && snap.map.image && DATA_IMG_RE.test(snap.map.image)){
    if(screen.imgSrc !== snap.map.image){
      screen.imgSrc = snap.map.image;
      var img = new Image();
      img.onload = function(){ if(screen.imgSrc !== snap.map.image) return; screen.img = img; drawPlayerMap(screen); };
      img.src = snap.map.image;
      screen.img = null;
    }
    if(screen.img) ctx.drawImage(screen.img, 0, 0, ws.w, ws.h);
    else { ctx.fillStyle = "#2e2a24"; ctx.fillRect(0, 0, ws.w, ws.h); }
  }else if(snap.map.imageOmitted){
    drawBlank(ctx, ws);
    ctx.fillStyle = "rgba(246,232,203,.85)";
    ctx.font = "700 " + Math.round(30 / Math.max(screen.view.scale, .35)) +
      "px 'Public Sans',sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("Immagine della mappa non sincronizzata",
      ws.w / 2, ws.h / 2);
    ctx.textAlign = "left";
  }else{
    drawCachedMapBase(ctx, snap.map.type, snap.map.seed, ws);
  }
  drawDrawingObjects(ctx, snap.drawing.objects, "floor", true);
  if(snap.grid.on){
    var gs = snap.grid.size;
    ctx.strokeStyle = "rgba(60,44,24,.34)";
    ctx.lineWidth = 1.4 / screen.view.scale;
    ctx.beginPath();
    for(var x = gs; x < ws.w; x += gs){ ctx.moveTo(x, 0); ctx.lineTo(x, ws.h); }
    for(var y = gs; y < ws.h; y += gs){ ctx.moveTo(0, y); ctx.lineTo(ws.w, y); }
    ctx.stroke();
  }
  drawDrawingObjects(ctx, snap.drawing.objects, "top", true);
  /* sagome SOTTO la nebbia lato giocatori: la parte in zona coperta
     non deve trapelare sopra il velo */
  drawTemplates(ctx, snap.templates, snap.grid.size);
  drawFog(ctx, snap.fog, ws, true);
  ctx.strokeStyle = "rgba(40,28,16,.8)";
  ctx.lineWidth = 3 / screen.view.scale;
  ctx.strokeRect(0, 0, ws.w, ws.h);
}
function renderPlayerScreen(screen, snap){
  snap = snap || {};
  snap.map = snap.map || { type:"blank", name:"Mappa", w:WORLD.w, h:WORLD.h };
  snap.drawing = snap.drawing && Array.isArray(snap.drawing.objects)
    ? snap.drawing : { objects: [] };
  snap.grid = snap.grid || { on:false, size:50 };
  snap.fog = snap.fog || { mode:"none", ops: [] };
  snap.templates = Array.isArray(snap.templates) ? snap.templates : [];
  snap.tokens = Array.isArray(snap.tokens) ? snap.tokens : [];
  snap.initiative = Array.isArray(snap.initiative) ? snap.initiative : [];
  snap.history = Array.isArray(snap.history) ? snap.history : [];
  snap.handouts = Array.isArray(snap.handouts) ? snap.handouts : [];
  snap.factions = Array.isArray(snap.factions) ? snap.factions : [];
  var handEl = $("[data-player-handouts]", screen.root);
  if(handEl){
    var factionHtml = snap.factions.length
      ? "<h3>Minacce in corso</h3><div class=\"player-handouts\">" +
        snap.factions.map(function(f){
          var pips = "";
          for(var i = 0; i < f.max; i++)
            pips += i < f.clock ? "●" : "○";
          return "<article><b>" + esc(f.name) + "</b> " + pips +
            " " + f.clock + "/" + f.max +
            (f.goal ? "<p>" + esc(f.goal) + "</p>" : "") + "</article>";
        }).join("") + "</div>"
      : "";
    handEl.innerHTML = factionHtml + (snap.handouts.length
      ? "<h3>Documenti</h3><div class=\"player-handouts\">" +
        snap.handouts.map(function(h){
          return "<article><b>" + esc(h.title || "Documento") + "</b>" +
            (h.text ? "<p>" + esc(h.text) + "</p>" : "") +
            (h.image && DATA_IMG_RE.test(h.image)
              ? '<img src="' + esc(h.image) + '" alt="">' : "") +
            "</article>";
        }).join("") + "</div>"
      : "");
  }
  /* pedina propria appena mossa: lo snapshot in arrivo (eco) non la
     riporta indietro finché il DM non conferma la stessa posizione */
  if(screen.ownOverride && snap.you && snap.you.charId &&
     Date.now() < screen.ownOverride.until){
    var ownTok = snap.tokens.filter(function(t){
      return t.id === snap.you.charId; })[0];
    if(ownTok){
      if(Math.hypot(ownTok.x - screen.ownOverride.x,
                    ownTok.y - screen.ownOverride.y) < 3)
        screen.ownOverride = null;
      else { ownTok.x = screen.ownOverride.x; ownTok.y = screen.ownOverride.y; }
    }
  }
  screen.snapshot = snap;
  $(".ttl", screen.root).textContent = snap.campaignName || "Braciere";
  $(".sub", screen.root).textContent = (snap.map.name || "Mappa") +
    " · Round " + (snap.round || 1) + " · vista giocatori";
  $(".player-init", screen.root).innerHTML = snap.initiative.length
    ? snap.initiative.map(function(en){
        return '<li class="' + (en.active ? "active" : "") + '"><span class="sc">' +
          esc(en.init) + "</span><span>" + esc(en.name) +
          (en.active ? " · turno" : "") + "</span></li>";
      }).join("")
    : '<li class="player-empty">Nessuno in iniziativa per ora.</li>';
  $(".player-rolls", screen.root).innerHTML = snap.history.length
    ? snap.history.map(function(h){
        var title = h.name || h.label;
        return '<li><span class="n">' + esc(h.total) + '</span><span class="l">' +
          (h.important ? "★ " : "") + esc(title) + "<small>" +
          (h.name && h.name !== h.label ? esc(h.label) + " · " : "") +
          esc(h.formula) + " · " + esc(h.detail) +
          "</small></span></li>";
      }).join("")
    : '<li class="player-empty">Nessun tiro ancora.</li>';
  var sheetEl = $("[data-player-sheet]", screen.root);
  if(sheetEl){
    if(snap.you && snap.you.sheet){
      var sh = snap.you.sheet;
      var st = sh.stats || {};
      sheetEl.hidden = false;
      sheetEl.innerHTML = "<h3>" + esc(sh.name) + "</h3>" +
        '<div class="meta">' + esc(sh.cls || "Personaggio") +
        " · livello " + esc(sh.level) + "<br>PV " + esc(sh.hp) + "/" +
        esc(sh.hpMax) + " · CA " + esc(sh.ac) + " · velocità " +
        esc(sh.speed) + " m<br>" +
        ["FOR","DES","COS","INT","SAG","CAR"].map(function(k){
          return k + " " + esc(st[k] == null ? "—" : st[k]);
        }).join(" · ") +
        (sh.attackName ? "<br>Attacco: " + esc(sh.attackName) + " " +
          esc(sh.attackBonus >= 0 ? "+" + sh.attackBonus : sh.attackBonus) +
          " · " + esc(sh.attackDamage) : "") +
        (sh.subclass ? "<br>Sottoclasse: " + esc(sh.subclass) : "") +
        (sh.background ? "<br>Background: " + esc(sh.background) : "") +
        (sh.feat ? "<br>Talento: " + esc(sh.feat) : "") +
        (sh.conditions && sh.conditions.length
          ? "<br>Condizioni: " + esc(sh.conditions.join(", ")) : "") +
        (sh.conc ? "<br>Concentrazione: " + esc(sh.conc) : "") +
        (sh.spells && sh.spells.length
          ? "<br><b>Magie preparate:</b> " + sh.spells.map(function(sp){
              return esc(sp.name) + (sp.level === "Trucchetto"
                ? " (trucchetto)" : " (liv. " + esc(sp.level) + ")") +
                (sp.formula ? " " + esc(sp.formula) : "");
            }).join(" · ") : "") +
        (sh.spellSlots && sh.spellSlots.some(function(sl){ return sl.max; })
          ? "<br><b>Slot:</b> " + sh.spellSlots.map(function(sl, i){
              return sl.max ? "liv." + (i + 1) + " " +
                (sl.max - sl.used) + "/" + sl.max : "";
            }).filter(Boolean).join(" · ") : "") +
        "<br><b>Monete d'oro:</b> " + esc(sh.gold || 0) +
        (sh.inventory && sh.inventory.length
          ? "<br><b>Inventario:</b> " + sh.inventory.map(function(it){
              return esc(it.name) + (it.qty > 1 ? " ×" + it.qty : "");
            }).join(" · ") : "") +
        "<br><b>" + (snap.you.canMove
          ? "Trascina la tua pedina sulla mappa per muoverla."
          : "Movimento pedina bloccato dal DM.") + "</b></div>";
    }else{
      sheetEl.hidden = false;
      sheetEl.innerHTML = "<h3>La tua scheda</h3>" +
        '<div class="meta">Il DM non ti ha ancora assegnato un ' +
        "personaggio: appena lo fa, qui vedi la tua scheda e puoi " +
        "muovere la tua pedina.</div>";
    }
  }
  drawPlayerMap(screen);
}
var playerPreviewReturnFocus = null;
function openPlayerPreview(){
  if(!previewScreen) previewScreen = buildPlayerScreen($("#playerPreview"), { closable:true });
  playerPreviewReturnFocus = document.activeElement;
  $("#playerPreview").hidden = false;
  var cb = $("[data-player-close]", $("#playerPreview"));
  if(cb) cb.focus();
  previewScreen.view.fitted = false;
  previewScreen.view.userMoved = false;
  renderPlayerScreen(previewScreen, buildPlayerSnapshot());
  publishPlayerSnapshot();
}
function closePlayerPreview(){
  if($("#playerPreview").hidden) return;
  $("#playerPreview").hidden = true;
  if(playerPreviewReturnFocus && document.contains(playerPreviewReturnFocus) &&
     typeof playerPreviewReturnFocus.focus === "function")
    playerPreviewReturnFocus.focus();
  playerPreviewReturnFocus = null;
}
/* Chiusura garantita dell'anteprima giocatori: pulsante ed Esc funzionano
   sempre, anche se un render dovesse fallire. */
document.addEventListener("click", function(e){
  if(e.target.closest && e.target.closest("[data-player-close]"))
    closePlayerPreview();
}, true);
document.addEventListener("keydown", function(e){
  if(e.key === "Escape" && !$("#playerPreview").hidden){
    e.preventDefault(); e.stopPropagation(); closePlayerPreview();
  }
}, true);
function openPlayerWindow(){
  /* Snapshot fresco prima e di pari passo con il tentativo di apertura,
     qualunque cosa ritorni window.open: in Tauri ritorna null perché la
     vera finestra la crea il guscio Rust, e la player si allinea dallo
     snapshot pubblicato qui (localStorage + BroadcastChannel relay-ati). */
  publishPlayerSnapshot(true);
  var url = "#player"; /* stessa pagina, vista giocatori */
  var win = null;
  try{ win = window.open(url, "braciere-giocatori", "width=1280,height=820"); }catch(e){}
  setTimeout(function(){ publishPlayerSnapshot(true); }, 700);
  setTimeout(function(){ publishPlayerSnapshot(true); }, 1800);
  if(!win && isTauri()){
    /* Niente anteprima a schermo intero sopra il tavolo del DM: la
       finestra giocatori nativa si sta aprendo e si allinea da sola. */
    setArchStatus("Finestra giocatori aperta: si allinea da sola a mappa, pedine e iniziativa.");
  }else if(!win){
    setArchStatus("La seconda finestra è stata bloccata: uso l'anteprima giocatori a schermo intero.", true);
    openPlayerPreview();
  }
}
var playerWindowScreen = null;
var playerModeStarted = false;
function readStoredSnapshotRaw(){
  try{ return window.localStorage.getItem(PLAYER_SNAPSHOT_KEY); }
  catch(e){ return null; }
}
function renderPlayerWaiting(screen){
  screen.snapshot = null;
  $(".ttl", screen.root).textContent = "Braciere — vista giocatori";
  $(".sub", screen.root).textContent = "Sola lettura";
  $(".player-init", screen.root).innerHTML =
    '<li class="player-empty">In attesa del tavolo del DM…</li>';
  $(".player-rolls", screen.root).innerHTML =
    '<li class="player-empty">Appena il DM apre Braciere, qui compaiono ' +
    "mappa rivelata, pedine visibili, iniziativa e ultimi tiri.</li>";
  screen.tokensEl.innerHTML = "";
  var cw = screen.mapEl.clientWidth, ch = screen.mapEl.clientHeight;
  if(cw && ch){
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    screen.canvas.width = Math.round(cw * dpr);
    screen.canvas.height = Math.round(ch * dpr);
    var ctx = screen.canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#171008"; ctx.fillRect(0, 0, cw, ch);
    ctx.fillStyle = "#ffd9a8";
    ctx.font = "700 22px Cinzel,Georgia,serif";
    ctx.textAlign = "center";
    ctx.fillText("In attesa del tavolo del DM…", cw / 2, ch / 2);
    ctx.textAlign = "left";
  }
}
/* Vista giocatori autonoma: parte da #player / ?player=1 senza opener.
   Mostra subito l'ultimo snapshot salvato (o l'attesa pulita) e resta
   allineata con tutti i canali: BroadcastChannel, eventi storage e
   polling leggero — così funziona anche tra finestre native Tauri dove
   BroadcastChannel potrebbe non attraversare le webview. */
function initPlayerMode(){
  if(playerModeStarted) return;
  playerModeStarted = true;
  window.__BRACIERE_PLAYER_MODE__ = true;
  document.documentElement.classList.add("player-mode-boot");
  document.body.classList.add("player-mode");
  document.title = "Braciere — vista giocatori";
  var root = $("#playerWindow");
  root.hidden = false;
  if(!playerWindowScreen)
    playerWindowScreen = buildPlayerScreen(root, { closable:false });

  var lastRaw = null;       /* ultimo JSON applicato da localStorage */
  var lastUpdatedAt = 0;    /* ultimo updatedAt applicato da qualsiasi canale */
  var hasSnapshot = false;
  function applySnapshot(snap, raw){
    if(!snap || typeof snap !== "object" || !snap.map) return;
    if(raw != null && raw === lastRaw) return;
    /* updatedAt vale su ogni canale, anche localStorage/polling */
    if(hasSnapshot && snap.updatedAt && snap.updatedAt < lastUpdatedAt)
      return;
    if(raw != null) lastRaw = raw;
    hasSnapshot = true;
    if(snap.updatedAt) lastUpdatedAt = snap.updatedAt;
    try{ renderPlayerScreen(playerWindowScreen, snap); }
    catch(e){ /* snapshot malformato: resta l'ultimo buono, si riprova */ }
  }
  function applyStored(){
    var raw = readStoredSnapshotRaw();
    if(!raw || raw === lastRaw) return;
    try{ applySnapshot(JSON.parse(raw), raw); }catch(e){}
  }
  function requestSnapshot(){
    if(playerChannel){
      try{ playerChannel.postMessage({ type:"request-snapshot" }); }
      catch(e){}
    }
    try{
      window.localStorage.setItem(PLAYER_REQUEST_KEY,
        String(Date.now()) + ":" + Math.random().toString(36).slice(2));
    }catch(e){}
  }

  /* 1) subito: ultimo snapshot salvato, oppure attesa pulita */
  applyStored();
  if(!hasSnapshot) renderPlayerWaiting(playerWindowScreen);
  /* 2) chiedi al DM di ripubblicare: subito all'avvio, poi ogni 2,5 s
     finché non arriva uno snapshot fresco, e di nuovo se quello in mano
     invecchia oltre 15 s (DM riaperto, relay perso, finestra rimasta
     aperta tra una sessione e l'altra). La richiesta viaggia su chiave
     localStorage dedicata e BroadcastChannel; il DM la rileva anche
     leggendo la chiave, senza dipendere dall'evento storage. */
  requestSnapshot();
  setInterval(function(){
    if(!hasSnapshot || Date.now() - lastUpdatedAt > 15000)
      requestSnapshot();
  }, 2500);
  /* 3) aggiornamenti in tempo reale, tutti i canali */
  if(playerChannel){
    playerChannel.onmessage = function(e){
      if(e.data && e.data.type === "snapshot" && e.data.snapshot)
        applySnapshot(e.data.snapshot, null);
    };
  }
  window.addEventListener("storage", function(e){
    if(e.key === PLAYER_SNAPSHOT_KEY && e.newValue){
      try{ applySnapshot(JSON.parse(e.newValue), e.newValue); }
      catch(err){}
    }
  });
  setInterval(applyStored, 700);
  window.addEventListener("resize", function(){
    if(hasSnapshot){
      if(!playerWindowScreen.view.userMoved)
        playerWindowScreen.view.fitted = false;
      drawPlayerMap(playerWindowScreen);
    }else renderPlayerWaiting(playerWindowScreen);
  });
}

/* ================= 1.4.0: sessione giocatori collegati =================
   Niente server né account di Braciere: il DM avvia la sessione e
   riceve un codice; i giocatori aprono lo stesso Braciere con
   #join=CODICE (o #giocatori e codice a mano) e si collegano diretti
   al DM via WebRTC (PeerJS incorporato; il broker pubblico
   0.peerjs.com serve solo a far incontrare i dispositivi, i dati
   viaggiano peer-to-peer. ICE esplicito e identico su entrambi i
   lati (2.1.0): STUN Google+Cloudflare, relay TURN PeerJS UDP+TCP
   come fallback, eventuale TURN dedicato da endpoint credenziali
   opzionale; i retry del giocatore cambiano strategia:
   normale -> relay forzato -> configurazione predefinita PeerJS).

   Protocollo v1 (JSON sul canale dati, validazione stretta):
     giocatore -> DM : hello {name, code, clientId} · ping · roll {formula} ·
                       move {x,y,final} · map-ping · char-pick {charId,req} ·
                       char-pick-cancel {req}
     DM -> giocatore : welcome · snapshot {seq, snap} · pong ·
                       roll-ack · move-ack · map-ping-ack · reject {reason} ·
                       kicked · closed · char-list {mode,rev,chars,yours,pending} ·
                       char-pick-ack {req,ok,state,msg,charId}
   Il giocatore non muta mai lo stato: l'unica azione è chiedere un
   tiro, che il DM valida (formula, limiti, frequenza) ed estrae lui,
   così il risultato compare a tutti negli «Ultimi tiri». Ai collegati
   arriva SOLO buildPlayerSnapshot(): gli stessi segreti filtrati della
   vista giocatori locale (nascosti/sotto nebbia, HP esatti mostri,
   note/spilli/schede non lasciano mai il tavolo del DM).

   Il codice (10 caratteri non ambigui, ~8·10^14 combinazioni) non è
   l'id pubblico: l'id PeerJS del DM è derivato con SHA-256, così il
   codice non circola sul broker e indovinarlo richiede di conoscere
   il codice. L'hello ripete il codice e il DM lo ricontrolla. */
var SESSION_PROTO = BraciereSessionCore.PROTO;
var SESSION_CODE_ALPHABET = BraciereSessionCore.CODE_ALPHABET;
var SESSION_MAX_PLAYERS = 12;
var SESSION_NAME_KEY = "braciere-giocatore-nome-v1";
var SESSION_CLIENT_KEY = "braciere-giocatore-id-v1";

function sessionRandomCode(){
  var out = "";
  var buf = new Uint32Array(10);
  if(window.crypto && crypto.getRandomValues) crypto.getRandomValues(buf);
  else for(var i = 0; i < 10; i++) buf[i] = Math.floor(Math.random() * 4294967296);
  for(var j = 0; j < 10; j++)
    out += SESSION_CODE_ALPHABET[buf[j] % SESSION_CODE_ALPHABET.length];
  return out;
}
function sessionFormatCode(code){
  return BraciereSessionCore.formatCode(code);
}
function sessionNormalizeCode(text){
  return BraciereSessionCore.normalizeCode(text);
}
function sessionCodeValid(code){
  return BraciereSessionCore.codeValid(code);
}
/* Id PeerJS del DM derivato dal codice (mai il codice in chiaro).
   2.1.0: STESSO algoritmo deterministico su ogni dispositivo e
   contesto (niente crypto.subtle: su desktop WKWebView o contesti
   non sicuri non c'è, e il fallback produceva un id DIVERSO da
   quello del telefono HTTPS -> DM e giocatore si cercavano con id
   diversi e non si incontravano mai). Quattro hash cyrb53
   indipendenti, prefisso nuovo braciere2-: serve la stessa
   versione di Braciere su DM e telefoni. */
function sessionPeerId(code){
  return BraciereSessionCore.peerId(code);
}
/* Niente link d'invito costruito dall'indirizzo di questa pagina:
   in alcuni contesti (app desktop, iframe) quell'indirizzo è interno
   e dai telefoni non si apre. L'invito è il codice: i giocatori
   aprono Braciere dal web con #giocatori, o #join=CODICE. */
function sessionPeerAvailable(){
  return typeof window.Peer === "function" &&
    typeof window.RTCPeerConnection === "function";
}
function sessionNoWebRtcMessage(){
  if(typeof isTauri === "function" && isTauri())
    return "L'app desktop su questo sistema non espone WebRTC, " +
      "quindi la sessione giocatori collegati non può partire da " +
      "qui: apri Braciere dal web in un browser aggiornato e avvia " +
      "la sessione da lì (campagna e dati restano gli stessi).";
  return "Questo browser non supporta WebRTC: la sessione giocatori " +
    "collegati non può partire. Prova con un browser aggiornato " +
    "(Chrome, Edge, Firefox o Safari recente).";
}


/* ---------- 2.1.0: ICE esplicito, relay opzionale, diagnostica ----------
   Prima: nessuna configurazione ICE propria, si usava il default
   PeerJS (STUN Google + TURN pubblico condiviso solo UDP/3478):
   con NAT domestico + CGNAT mobile spesso non basta. Ora entrambi
   i lati usano la stessa lista: STUN Google+Cloudflare, TURN
   PeerJS su UDP e TCP. Un TURN dedicato affidabile (es. Cloudflare)
   richiede credenziali temporanee da un endpoint HTTPS proprio
   (mai chiavi/token nell'app): se l'endpoint è impostato in
   Diagnostica, Braciere lo interroga e aggiunge quei server.
   Nota desktop: l'endpoint deve essere consentito dalla CSP
   connect-src dell'app Tauri e rispondere con CORS. */
var SESSION_TURN_ENDPOINT_KEY = BraciereSessionCore.TURN_ENDPOINT_KEY;
var SESSION_TURN_CONFIG_KEY = BraciereSessionCore.TURN_CONFIG_KEY;
var SESSION_ICE_MODES = ["normale", "relay forzato", "predefinita PeerJS"];
var sessionTurnCache = { at: 0, servers: null };
function sessionBaseIceServers(){
  return BraciereSessionCore.baseIceServers();
}
function sessionTurnEndpoint(){
  try{
    return String(BraciereSessionCore.turnEndpoint(window.localStorage) || "").trim();
  }catch(e){ return ""; }
}
function sessionSanitizeIceServers(list){
  return BraciereSessionCore.sanitizeIceServers(list);
}
/* ICE/TURN condivisi con la pagina Sessione (src/shared/session-core.js).
   Il wrapper passa cache e diagnostica della finestra corrente. */
function sessionTurnOpts(side){
  return {
    storage: window.localStorage,
    fetchFn: function(url, opts){ return window.fetch(url, opts); },
    cache: sessionTurnCache,
    onDiag: function(msg){
      if(typeof sessionDiagLog === "function") sessionDiagLog(side, msg);
    }
  };
}
function sessionFetchTurnServers(side){
  return BraciereSessionCore.fetchTurnServers(sessionTurnOpts(side));
}
function sessionPeerOptions(mode, side){
  return BraciereSessionCore.peerOptions(mode, sessionTurnOpts(side));
}

/* Diagnostica passo-passo: fasi, stati ICE, tipi di candidato
   (host/srflx/relay, mai indirizzi IP), coppia scelta da getStats.
   Il log è copiabile e resta solo su questo dispositivo. */
var sessionDiag = { lines: [], t0: 0, side: "" };
function sessionDiagReset(side){
  sessionDiag.lines = [];
  sessionDiag.t0 = Date.now();
  sessionDiag.side = side || "";
  sessionDiagRender();
}
function sessionDiagLog(side, msg){
  if(!sessionDiag.t0) sessionDiag.t0 = Date.now();
  var secs = ((Date.now() - sessionDiag.t0) / 1000).toFixed(1);
  sessionDiag.lines.push("[" + secs + "s] " + msg);
  if(sessionDiag.lines.length > 160)
    sessionDiag.lines.splice(0, sessionDiag.lines.length - 160);
  sessionDiagRender();
}
function sessionDiagText(){
  var head = "Braciere 4.2.0 · diagnostica sessione " +
    (sessionDiag.side || "") + " · " +
    new Date().toLocaleString("it-IT") + "\n" +
    "Browser: " + String(navigator.userAgent || "").slice(0, 160) + "\n";
  return head + (sessionDiag.lines.length
    ? sessionDiag.lines.join("\n") : "Nessun tentativo ancora.");
}
function sessionDiagRender(){
  if(typeof v22DiagPaint==="function") setTimeout(v22DiagPaint,0);
  var text = sessionDiag.lines.length
    ? sessionDiag.lines.join("\n") : "Nessun tentativo ancora in questa finestra.";
  ["#sessionDiagLog", "#joinDiagLog"].forEach(function(sel){
    var el = $(sel);
    if(el){ el.textContent = text; el.scrollTop = el.scrollHeight; }
  });
}
function sessionDiagCopy(){
  var text = sessionDiagText();
  var done = function(){
    if(typeof showGlobalToast === "function")
      showGlobalToast("Diagnostica copiata: incollala dove vuoi (senza IP o codice sessione).");
  };
  var failed = function(){
    if(typeof showGlobalToast === "function")
      showGlobalToast("Copia non riuscita: seleziona il log e copialo manualmente.", true);
  };
  if(navigator.clipboard && navigator.clipboard.writeText){
    navigator.clipboard.writeText(text).then(done, function(){
      if(sessionDiagCopyFallback(text)) done(); else failed();
    });
  }else if(sessionDiagCopyFallback(text)) done(); else failed();
}
function sessionDiagCopyFallback(text){
  try{
    var ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    var copied = !!(document.execCommand && document.execCommand("copy"));
    ta.remove();
    return copied;
  }catch(e){ return false; }
}
/* Osserva la RTCPeerConnection di una connessione PeerJS: stati,
   conteggio candidati per tipo, errori ICE (codice + host del
   server, senza IP), coppia selezionata a collegamento riuscito. */
function sessionWatchIce(conn, side, label, onIceFail){
  var tries = 0;
  var attach = function(){
    var pc = conn && conn.peerConnection;
    if(!pc){
      if(++tries < 40) setTimeout(attach, 250);
      return;
    }
    if(pc.__braciereWatched) return;
    pc.__braciereWatched = true;
    var counts = {};
    var lastIce = "", lastConn = "";
    var seenErr = {}, failFired = false, discTimer = null;
    var fireFail = function(why){
      if(failFired || !onIceFail) return;
      failFired = true;
      try{ onIceFail(why); }catch(e){}
    };
    pc.addEventListener("icecandidate", function(ev){
      if(!ev.candidate){
        sessionDiagLog(side, label + ": raccolta candidati finita (" +
          sessionCandidateSummary(counts) + ").");
        return;
      }
      var m = / typ (\w+)/.exec(ev.candidate.candidate || "");
      var typ = m ? m[1] : "?";
      counts[typ] = (counts[typ] || 0) + 1;
    });
    pc.addEventListener("icecandidateerror", function(ev){
      var host = "";
      try{ host = String(ev.url || "").replace(/^(stun|turn|turns):/, "")
        .split(/[?:]/)[0]; }catch(e){}
      var key = (ev.errorCode || "?") + "|" + host + "|" +
        String(ev.errorText || "").slice(0, 40);
      if(seenErr[key]) return; /* niente righe doppie nel log */
      seenErr[key] = true;
      sessionDiagLog(side, label + ": errore candidato ICE " +
        (ev.errorCode || "?") + (host ? " da " + host : "") +
        (ev.errorText ? " (" + String(ev.errorText).slice(0, 80) + ")" : "") + ".");
    });
    pc.addEventListener("iceconnectionstatechange", function(){
      var st = pc.iceConnectionState;
      if(st === lastIce) return;
      lastIce = st;
      sessionDiagLog(side, label + ": stato ICE «" + st + "» (" +
        sessionCandidateSummary(counts) + ").");
      if(st === "connected" || st === "completed"){
        if(discTimer){ clearTimeout(discTimer); discTimer = null; }
        sessionDiagSelectedPair(pc, side, label);
      }
      if(st === "failed"){
        sessionDiagLog(side, label + ": ICE fallito: nessuna strada " +
          "di rete tra i due dispositivi con questa strategia " +
          "(NAT/CGNAT o relay irraggiungibile).");
        fireFail("ice-failed");
      }
      if(st === "disconnected" && !discTimer){
        /* può riprendersi da solo: 6s di grazia, poi si cambia
           strategia invece di aspettare tutto il timeout */
        discTimer = setTimeout(function(){
          discTimer = null;
          if(pc.iceConnectionState === "disconnected" ||
             pc.iceConnectionState === "failed")
            fireFail("ice-disconnected");
        }, 6000);
      }
    });
    pc.addEventListener("connectionstatechange", function(){
      var st = pc.connectionState;
      if(st === lastConn) return;
      lastConn = st;
      sessionDiagLog(side, label + ": stato connessione «" + st + "».");
    });
    pc.addEventListener("icegatheringstatechange", function(){
      sessionDiagLog(side, label + ": raccolta ICE «" +
        pc.iceGatheringState + "».");
    });
  };
  attach();
}
function sessionCandidateSummary(counts){
  var parts = Object.keys(counts).map(function(k){
    return k + "×" + counts[k];
  });
  return parts.length ? "candidati " + parts.join(", ") : "nessun candidato ancora";
}
function sessionDiagSelectedPair(pc, side, label){
  if(!pc.getStats) return;
  pc.getStats().then(function(stats){
    var pair = null, byId = {};
    stats.forEach(function(r){ byId[r.id] = r; });
    stats.forEach(function(r){
      if(r.type === "candidate-pair" &&
         (r.selected || r.state === "succeeded") &&
         r.localCandidateId) pair = r;
    });
    if(!pair){
      stats.forEach(function(r){
        if(r.type === "transport" && r.selectedCandidatePairId)
          pair = byId[r.selectedCandidatePairId];
      });
    }
    if(pair){
      var loc = byId[pair.localCandidateId] || {};
      var rem = byId[pair.remoteCandidateId] || {};
      sessionDiagLog(side, label + ": strada scelta " +
        (loc.candidateType || "?") + " ↔ " + (rem.candidateType || "?") +
        " via " + String(loc.protocol || "?").toUpperCase() +
        ((loc.candidateType === "relay" || rem.candidateType === "relay")
          ? " (relay TURN)" : " (diretta)") + ".");
    }
  }).catch(function(){});
}
/* UI endpoint TURN condivisa DM/giocatore (stessa chiave locale). */
function sessionBindTurnUI(inputSel, saveSel, noteSel){
  var inp = $(inputSel), btn = $(saveSel), note = $(noteSel);
  if(!inp || !btn) return;
  inp.value = sessionTurnEndpoint();
  var showNote = function(){
    if(note) note.textContent = sessionTurnEndpoint()
      ? "Relay dedicato impostato su questo dispositivo: verrà usato dal prossimo collegamento."
      : "Nessun relay dedicato: si usano STUN pubblici + relay gratuito PeerJS.";
  };
  showNote();
  btn.addEventListener("click", function(){
    var v = String(inp.value || "").trim();
    if(v && !/^https:\/\//i.test(v)){
      if(note) note.textContent =
        "Serve un indirizzo HTTPS completo (https://…). Non salvato.";
      return;
    }
    try{
      if(v) window.localStorage.setItem(SESSION_TURN_ENDPOINT_KEY, v);
      else window.localStorage.removeItem(SESSION_TURN_ENDPOINT_KEY);
    }catch(e){}
    sessionTurnCache = { at: 0, servers: null };
    showNote();
    if(typeof showGlobalToast === "function")
      showGlobalToast(v ? "Relay TURN dedicato salvato su questo dispositivo."
                        : "Relay TURN dedicato rimosso.");
  });
}

/* ===== 3.0.0 A collegamento+ping ===== */
/* =====================================================================
   Braciere 3.0.0 — Modulo A: affidabilità collegamento giocatori
   + ping mappa. STAGING: da incollare in index.html secondo
   integrazione.md. Nessuna dipendenza nuova, nessuna modifica a
   stato campagna / snapshot / fisica dadi.

   Principi:
   - Errori mai silenziosi: ogni fallimento produce un messaggio
     italiano azionabile (pannello passi + verdetto + log copiabile).
   - Diagnostica senza segreti: mai indirizzi IP, mai codice sessione,
     mai credenziali TURN, mai URL dell'endpoint relay nel testo copiato.
   - Ping mappa effimero: vive solo in memoria (max ~3 s), mai in
     `state`, mai in save(), mai nello snapshot giocatori. Viaggia come
     messaggio di sessione separato e validato dal DM.
   - Le funzioni pure (validazione, backoff, verdetto) sono testabili
     in Node: vedi test.js. Le funzioni DOM richiedono il browser e
     vanno chiamate dagli hook elencati in integrazione.md.
   ===================================================================== */
"use strict";

/* ---------- costanti ---------- */
var V22_VERSION = "4.2.0";
var V22_ICE_MODE_NAMES = ["normale", "relay forzato", "predefinita PeerJS"];
/* Sequenza strategie per tentativo (indice 0 = primo tentativo).
   Il secondo tentativo è SEMPRE relay forzato: è la strada che
   aggira NAT/CGNAT mobile quando la diretta fallisce. Poi si alterna
   predefinita PeerJS / relay, mai due "normale" di fila. */
var V22_MODE_SEQUENCE = [0, 1, 2, 1, 2, 1, 2, 1, 2];
var V22_MAX_ATTEMPTS = { DM: 6, giocatore: 9 };
var V22_PING_RATE_MS = 2000;      /* giocatore: max 1 ping ogni 2 s */
var V22_PING_DM_RATE_MS = 700;    /* DM: anti-doppio-clic, non un freno */
var V22_PING_TTL_MS = 3000;       /* anello visibile ~3 s */
var V22_PING_MAX_ACTIVE = 12;     /* anelli contemporanei al massimo */
var V22_PING_MAX_MAP = 30000;     /* coordinate mondo plausibili */
var V22_DIAG_STEPS = {
  DM: [
    { id: "broker",  label: "Servizio di incontro (broker) raggiunto" },
    { id: "id",      label: "Codice registrato: sessione in attesa" },
    { id: "canale",  label: "Canale dati con un giocatore aperto" },
    { id: "ice",     label: "Strada di rete (ICE: locale / STUN / relay)" },
    { id: "hello",   label: "Giocatore ammesso (hello + snapshot inviato)" }
  ],
  giocatore: [
    { id: "broker",  label: "Servizio di incontro (broker) raggiunto" },
    { id: "id",      label: "DM cercato con il codice" },
    { id: "canale",  label: "Canale dati con il DM aperto" },
    { id: "ice",     label: "Strada di rete (ICE: locale / STUN / relay)" },
    { id: "hello",   label: "Benvenuto del DM ricevuto: sei dentro" }
  ]
};
var V22_STEP_ICONS = { attesa: "○", "in-corso": "◐", ok: "●",
                       errore: "✕", saltato: "–" };

function v22Esc(s) {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
function v22Now(opts) {
  return (opts && typeof opts.now === "number") ? opts.now : Date.now();
}

/* =====================================================================
   1) DIAGNOSTICA PASSO-PASSO
   Stato leggero, solo in memoria. Un pannello per lato (DM/giocatore):
   cinque passi con stato attesa/in-corso/ok/errore/saltato, conteggio
   candidati ICE per tipo e coppia scelta. Il log testuale esistente
   (sessionDiag) resta: qui si aggiunge la vista strutturata.
   ===================================================================== */
function v22DiagNew(side, now) {
  side = (side === "DM") ? "DM" : "giocatore";
  var steps = {};
  V22_DIAG_STEPS[side].forEach(function (s) {
    steps[s.id] = { status: "attesa", detail: "", at: 0 };
  });
  return {
    side: side, startedAt: (typeof now === "number" ? now : Date.now()),
    attempt: 0, mode: 0, steps: steps,
    candidates: { host: 0, srflx: 0, prflx: 0, relay: 0, altro: 0 },
    candidateErrors: [],          /* solo codici/host server, mai IP */
    selectedPair: null,           /* {local, remote, protocol} tipi soli */
    lastError: null               /* {phase, type, detail} */
  };
}
/* Nuovo tentativo: passi e candidati ripartono, resta il conteggio. */
function v22DiagResetAttempt(diag, attempt, mode, now) {
  if (!diag) return diag;
  diag.attempt = attempt || 1;
  diag.mode = (typeof mode === "number") ? mode : 0;
  diag.startedAt = (typeof now === "number" ? now : Date.now());
  diag.candidates = { host: 0, srflx: 0, prflx: 0, relay: 0, altro: 0 };
  diag.candidateErrors = [];
  diag.selectedPair = null;
  diag.lastError = null;
  Object.keys(diag.steps).forEach(function (id) {
    diag.steps[id] = { status: "attesa", detail: "", at: 0 };
  });
  v22DiagMark(diag, "broker", "in-corso",
    "Tentativo " + diag.attempt + ", strategia «" +
    V22_ICE_MODE_NAMES[diag.mode] + "»…", now);
  return diag;
}
function v22DiagMark(diag, stepId, status, detail, now) {
  if (!diag || !diag.steps[stepId]) return diag;
  if (!V22_STEP_ICONS[status]) status = "attesa";
  diag.steps[stepId].status = status;
  if (detail != null) diag.steps[stepId].detail = String(detail).slice(0, 220);
  diag.steps[stepId].at = (typeof now === "number" ? now : Date.now());
  return diag;
}
/* Registra un candidato ICE tenendo SOLO tipo e protocollo.
   Accetta la stringa candidate grezza oppure il tipo già estratto;
   l'indirizzo non viene mai letto né conservato. */
function v22DiagCandidate(diag, candidateOrType) {
  if (!diag) return null;
  var type = "";
  var s = String(candidateOrType || "");
  var m = /\btyp\s+(host|srflx|prflx|relay)\b/.exec(s);
  if (m) type = m[1];
  else if (/^(host|srflx|prflx|relay)$/.test(s.trim())) type = s.trim();
  else type = "altro";
  diag.candidates[type] = (diag.candidates[type] || 0) + 1;
  return type;
}
function v22DiagCandidateError(diag, errorCode, serverHost) {
  if (!diag) return;
  var host = String(serverHost || "").replace(/^(stun|turn|turns):/, "")
    .split(/[?:/]/)[0].slice(0, 80);
  /* un host che è un IP non entra: solo nomi di server STUN/TURN */
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.indexOf(":") >= 0)
    host = "";
  var entry = { code: String(errorCode || "?").slice(0, 12), host: host };
  var dup = diag.candidateErrors.some(function (e) {
    return e.code === entry.code && e.host === entry.host;
  });
  if (!dup && diag.candidateErrors.length < 8)
    diag.candidateErrors.push(entry);
}
function v22DiagSelectedPair(diag, localType, remoteType, protocol) {
  if (!diag) return;
  var clean = function (t) {
    return /^(host|srflx|prflx|relay)$/.test(String(t || "")) ? t : "?";
  };
  diag.selectedPair = {
    local: clean(localType), remote: clean(remoteType),
    protocol: /^(udp|tcp)$/i.test(String(protocol || ""))
      ? String(protocol).toUpperCase() : "?"
  };
  var viaRelay = diag.selectedPair.local === "relay" ||
                 diag.selectedPair.remote === "relay";
  v22DiagMark(diag, "ice", "ok",
    "Strada scelta: " + diag.selectedPair.local + " ↔ " +
    diag.selectedPair.remote + " via " + diag.selectedPair.protocol +
    (viaRelay ? " (relay TURN)" : " (diretta)") + ".");
}
function v22DiagCandidateSummary(diag) {
  if (!diag) return "nessun candidato ancora";
  var c = diag.candidates;
  var parts = [];
  if (c.host)  parts.push("rete locale (host) ×" + c.host);
  if (c.srflx) parts.push("via STUN (srflx) ×" + c.srflx);
  if (c.prflx) parts.push("riflessivo (prflx) ×" + c.prflx);
  if (c.relay) parts.push("relay TURN ×" + c.relay);
  if (c.altro) parts.push("altro ×" + c.altro);
  return parts.length ? parts.join(", ") : "nessun candidato ancora";
}
function v22DiagFail(diag, phase, errorType, detail, now) {
  if (!diag) return diag;
  diag.lastError = { phase: String(phase || ""), type: String(errorType || ""),
                     detail: String(detail || "").slice(0, 220) };
  var stepByPhase = { broker: "broker", id: "id", "peer-unavailable": "id",
                      canale: "canale", ice: "ice", hello: "hello",
                      benvenuto: "hello" };
  var step = stepByPhase[phase] || stepByPhase[errorType];
  if (step) v22DiagMark(diag, step, "errore", detail, now);
  return diag;
}
/* Verdetto in italiano semplice: dove si è bloccato e cosa fare.
   È la riga che conta per chi copia la diagnostica e la manda al DM. */
function v22DiagVerdict(diag) {
  if (!diag) return { level: "attesa", title: "Nessun tentativo ancora.",
    advice: "Avvia la sessione (DM) o entra con il codice (giocatore)." };
  var st = diag.steps, err = diag.lastError || {};
  var c = diag.candidates;
  if (st.hello.status === "ok")
    return { level: "ok",
      title: diag.side === "DM"
        ? "Collegamento riuscito: almeno un giocatore è dentro."
        : "Collegamento riuscito: sei dentro la sessione.",
      advice: diag.selectedPair &&
        (diag.selectedPair.local === "relay" ||
         diag.selectedPair.remote === "relay")
        ? "La strada passa dal relay TURN: normale con reti mobili/CGNAT."
        : "La strada è diretta tra i dispositivi." };
  if (err.type === "codice" || err.type === "pieno" || err.type === "kicked")
    return { level: "errore",
      title: err.type === "codice" ? "Il DM ha rifiutato il codice."
        : err.type === "pieno" ? "La sessione è piena."
        : "Sei stato espulso dal DM.",
      advice: err.type === "codice"
        ? "Controlla il codice carattere per carattere; se il DM l'ha rigenerato serve quello nuovo. Non è un problema di rete."
        : "Chiedi al DM: non è un problema di rete, riprovare da solo non serve." };
  if (err.type === "peer-unavailable")
    return { level: "errore",
      title: "Sessione non trovata sul servizio di incontro.",
      advice: "Codice sbagliato, DM non ancora in sessione (o già chiusa), " +
        "oppure versioni di Braciere diverse tra DM e telefono: " +
        "aggiornate entrambi e riprovate." };
  if (err.type === "unavailable-id")
    return { level: "errore",
      title: "Il codice risulta ancora registrato da una sessione precedente.",
      advice: "Aspetta qualche secondo e riprova; se persiste, rigenera il codice." };
  if (st.broker.status === "errore")
    return { level: "errore",
      title: "Il servizio di incontro (broker) non risponde.",
      advice: "Controlla la connessione internet di questo dispositivo " +
        "(dati mobili/Wi-Fi, VPN o firewall che bloccano). " +
        "Senza broker i dispositivi non possono trovarsi." };
  if (st.ice.status === "errore" || err.phase === "ice") {
    if (!c.relay && diag.mode !== 1)
      return { level: "errore",
        title: "Le due reti non si raggiungono in diretta (NAT/CGNAT) e non è arrivato nessun candidato relay.",
        advice: "Il prossimo tentativo forza il relay TURN. Se fallisce " +
          "anche quello, serve un relay TURN dedicato (vedi «Relay TURN» " +
          "in Diagnostica) oppure cambiare rete (es. Wi-Fi invece dei dati mobili)." };
    if (!c.relay && diag.mode === 1)
      return { level: "errore",
        title: "Relay forzato ma nessun candidato relay ricevuto: il relay gratuito non è raggiungibile da questa rete.",
        advice: "Prova un'altra rete, oppure imposta un relay TURN " +
          "dedicato (stesso indirizzo su DM e telefoni)." };
    return { level: "errore",
      title: "Strada di rete non trovata (ICE fallito) pur avendo candidati " +
        v22DiagCandidateSummary(diag) + ".",
      advice: "Riprovo con un'altra strategia; se si ripete, copia la " +
        "diagnostica e mandala al DM. Un relay TURN dedicato risolve " +
        "quasi sempre i casi CGNAT." };
  }
  if (st.canale.status === "ok" && st.hello.status === "errore")
    return { level: "errore",
      title: "Canale aperto ma il saluto (hello/benvenuto) non è andato a buon fine.",
      advice: "Probabile versione di Braciere diversa tra DM e telefono: " +
        "aggiornate entrambi alla stessa versione e riprovate." };
  if (st.broker.status === "ok" && st.canale.status !== "ok")
    return { level: "in-corso",
      title: diag.side === "DM"
        ? "Sessione registrata: in attesa che un giocatore si colleghi."
        : "Broker raggiunto: sto cercando il DM e negoziando la rete…",
      advice: diag.side === "DM"
        ? "Manda il codice al gruppo e tieni aperta questa finestra."
        : "Se resta così oltre ~25 secondi, cambio strategia da solo (relay forzato)." };
  return { level: "in-corso", title: "Collegamento in corso…",
    advice: "Attendi qualche secondo: i passi qui sopra dicono dove siamo." };
}
/* Pulisce un testo prima di copiarlo: via IP, codice sessione,
   credenziali e URL (l'endpoint TURN può contenere token). */
function v22DiagSanitize(text) {
  var s = String(text == null ? "" : text);
  s = s.replace(/https?:\/\/[^\s"'<>]+/gi, "[indirizzo rimosso]");
  s = s.replace(/\b\d{1,3}(\.\d{1,3}){3}(:\d{1,5})?\b/g, "[IP rimosso]");
  s = s.replace(/\b[0-9a-f]{0,4}(:[0-9a-f]{0,4}){3,7}\b/gi, "[IP rimosso]");
  s = s.replace(/\b[A-Z0-9]{5}-[A-Z0-9]{5}\b/g, "XXXXX-XXXXX");
  s = s.replace(/(credential|username|password|token)\s*[:=]\s*[^\s,;]+/gi,
                "$1=[rimosso]");
  return s;
}
/* Testo copiabile completo: verdetto in testa, passi, candidati,
   poi il log dettagliato esistente (già ripulito). */
function v22DiagText(diag, opts) {
  opts = opts || {};
  var verdict = v22DiagVerdict(diag);
  var lines = [];
  lines.push("Braciere " + (opts.version || V22_VERSION) +
    " · diagnostica collegamento " + (diag ? diag.side : "") +
    " · " + new Date(v22Now(opts)).toLocaleString("it-IT"));
  if (opts.userAgent)
    lines.push("Browser: " + String(opts.userAgent).slice(0, 160));
  lines.push("Esito: " + verdict.title);
  lines.push("Cosa fare: " + verdict.advice);
  if (diag) {
    lines.push("Tentativo: " + (diag.attempt || 0) +
      " · strategia ICE: " + V22_ICE_MODE_NAMES[diag.mode || 0]);
    lines.push("Passi:");
    V22_DIAG_STEPS[diag.side].forEach(function (def) {
      var s = diag.steps[def.id];
      lines.push("  " + V22_STEP_ICONS[s.status] + " " + def.label +
        " — " + s.status + (s.detail ? " (" + s.detail + ")" : ""));
    });
    lines.push("Candidati ICE: " + v22DiagCandidateSummary(diag) + ".");
    if (diag.candidateErrors.length)
      lines.push("Errori candidato: " + diag.candidateErrors.map(function (e) {
        return e.code + (e.host ? " da " + e.host : "");
      }).join("; ") + ".");
    if (diag.selectedPair)
      lines.push("Strada scelta: " + diag.selectedPair.local + " ↔ " +
        diag.selectedPair.remote + " via " + diag.selectedPair.protocol + ".");
  }
  if (opts.logLines && opts.logLines.length) {
    lines.push("Log dettagliato:");
    lines.push(opts.logLines.join("\n"));
  }
  return v22DiagSanitize(lines.join("\n"));
}
/* Disegna il pannello passi dentro un contenitore esistente.
   Nessun innerHTML con dati non ripuliti: tutto passa da v22Esc. */
function v22DiagRender(diag, el) {
  if (!diag || !el || typeof document === "undefined") return;
  var verdict = v22DiagVerdict(diag);
  var html = '<ol class="v22-diag-steps">' +
    V22_DIAG_STEPS[diag.side].map(function (def) {
      var s = diag.steps[def.id];
      return '<li class="v22-diag-step is-' + s.status + '">' +
        '<span class="v22-diag-ico" aria-hidden="true">' +
        V22_STEP_ICONS[s.status] + "</span>" +
        '<span class="v22-diag-body"><b>' + v22Esc(def.label) + "</b>" +
        (s.detail ? "<small>" + v22Esc(s.detail) + "</small>" : "") +
        "</span></li>";
    }).join("") + "</ol>" +
    '<p class="v22-diag-cands">Candidati ICE: ' +
    v22Esc(v22DiagCandidateSummary(diag)) + ".</p>" +
    '<p class="v22-diag-verdict is-' + verdict.level + '" role="status"><b>' +
    v22Esc(verdict.title) + "</b> " + v22Esc(verdict.advice) + "</p>";
  el.innerHTML = html;
}
/* Copia con ripiego textarea; mai silenziosa: ritorna Promise<bool>
   e chiama onDone(ok) così l'UI può dire com'è andata. */
function v22DiagCopy(diag, opts) {
  opts = opts || {};
  var text = v22DiagText(diag, opts);
  var done = function (ok) {
    if (typeof opts.onDone === "function") opts.onDone(ok, text);
    else if (typeof showGlobalToast === "function")
      showGlobalToast(ok
        ? "Diagnostica copiata: incollala dove vuoi (niente IP, niente codice)."
        : "Copia automatica non riuscita: apri la diagnostica e copia il testo a mano.",
        !ok);
    return ok;
  };
  var fallback = function () {
    try {
      var ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.focus(); ta.select();
      var ok = document.execCommand("copy");
      ta.remove();
      return !!ok;
    } catch (e) { return false; }
  };
  if (typeof navigator !== "undefined" && navigator.clipboard &&
      navigator.clipboard.writeText)
    return navigator.clipboard.writeText(text)
      .then(function () { return done(true); },
            function () { return done(fallback()); });
  return Promise.resolve(done(fallback()));
}

/* =====================================================================
   2) FALLBACK AUTOMATICO ROBUSTO (backoff + max tentativi)
   Sostituisce i ritardi fissi attuali (DM 1,5 s; giocatore già
   esponenziale ma senza tetto iniziale né messaggi per strategia).
   Puro e testabile: il chiamante esegue delay/mode/messaggio.
   ===================================================================== */
/* Ritardo prima del tentativo numero `retryNumber` (1 = primo retry):
   1,5 s → 3 → 6 → 12 → 24 → tetto 30 s, più jitter fino a +25%
   (max 1 s) per non far ripartire tutti i telefoni in sincrono. */
function v22BackoffMs(retryNumber, rand) {
  var n = Math.max(1, Math.floor(retryNumber) || 1);
  var base = Math.min(30000, 1500 * Math.pow(2, n - 1));
  var r = (typeof rand === "function") ? rand() : Math.random();
  r = Math.min(1, Math.max(0, +r || 0));
  return Math.round(base + r * Math.min(1000, base * 0.25));
}
function v22ModeForAttempt(attempt) {
  var i = Math.max(1, Math.floor(attempt) || 1) - 1;
  return V22_MODE_SEQUENCE[Math.min(i, V22_MODE_SEQUENCE.length - 1)];
}
var V22_FATAL_ERRORS = { codice: 1, pieno: 1, kicked: 1,
                         "browser-incompatible": 1, "codice-non-valido": 1 };
/* Piano di retry dopo un tentativo fallito.
   opts: { side, failedAttempt, errorType, phase, welcomedOnce, rand }
   - welcomedOnce=true (riconnessione dopo essere stati dentro):
     si riprova sempre, con backoff a tetto: la sessione era viva.
   - Primo ingresso/avvio: tetto V22_MAX_ATTEMPTS, poi stop con
     messaggio chiaro e rimando alla diagnostica copiabile.
   - unavailable-id (DM): stessa strategia, attesa più lunga (la
     registrazione precedente deve scadere sul broker), max 4.
   - ICE fallito al primo tentativo: relay forzato quasi subito
     (0,8 s), aspettare non aiuta contro il CGNAT. */
function v22RetryPlan(opts) {
  opts = opts || {};
  var side = (opts.side === "DM") ? "DM" : "giocatore";
  var failed = Math.max(1, Math.floor(opts.failedAttempt) || 1);
  var type = String(opts.errorType || "");
  var max = V22_MAX_ATTEMPTS[side];
  if (V22_FATAL_ERRORS[type])
    return { shouldRetry: false, exhausted: false, fatal: true,
      nextAttempt: failed, mode: v22ModeForAttempt(failed), delayMs: 0,
      message: type === "codice"
        ? "Codice rifiutato dal DM: controllalo e riprova a mano."
        : type === "pieno" ? "Sessione piena: chiedi al DM."
        : type === "kicked" ? "Sei stato espulso dal DM."
        : "Collegamento non possibile su questo dispositivo/browser." };
  if (type === "unavailable-id" && side === "DM") {
    if (failed >= 4)
      return { shouldRetry: false, exhausted: true, fatal: false,
        nextAttempt: failed, mode: v22ModeForAttempt(failed), delayMs: 0,
        message: "Questo codice è ancora occupato da una sessione " +
          "precedente: rigenera il codice e riprova." };
    var waitId = Math.min(12000, 4000 * failed);
    return { shouldRetry: true, exhausted: false, fatal: false,
      nextAttempt: failed + 1, mode: v22ModeForAttempt(failed),
      delayMs: waitId,
      message: "Codice ancora occupato: riprovo tra " +
        Math.round(waitId / 1000) + " secondi (tentativo " +
        (failed + 1) + " di 4)…" };
  }
  if (!opts.welcomedOnce && failed >= max)
    return { shouldRetry: false, exhausted: true, fatal: false,
      nextAttempt: failed, mode: v22ModeForAttempt(failed), delayMs: 0,
      message: (side === "DM"
        ? "Sessione non avviata dopo " + max + " tentativi: serve internet " +
          "e il servizio di incontro deve rispondere. "
        : "Collegamento non riuscito dopo " + max + " tentativi " +
          "(diretta, relay forzato e predefinita PeerJS). ") +
        "Controlla connessione e codice, poi riprova. Se persiste, " +
        "apri «Diagnostica collegamento», premi «Copia diagnostica» " +
        "e manda il testo a chi ti aiuta." };
  var nextAttempt = failed + 1;
  var mode = v22ModeForAttempt(nextAttempt);
  var delay = (opts.phase === "ice" && failed === 1 && !opts.welcomedOnce)
    ? 800 : v22BackoffMs(failed, opts.rand);
  var secs = Math.max(1, Math.round(delay / 1000));
  return { shouldRetry: true, exhausted: false, fatal: false,
    nextAttempt: nextAttempt, mode: mode, delayMs: delay,
    message: "Riprovo tra " + secs + (secs === 1 ? " secondo" : " secondi") +
      " con strategia «" + V22_ICE_MODE_NAMES[mode] + "»" +
      (opts.welcomedOnce ? " (riconnessione)."
        : " (tentativo " + nextAttempt + " di " + max + ").") };
}

/* =====================================================================
   3) PING MAPPA
   Protocollo (SESSION_PROTO invariato, nuovi tipi):
     giocatore → DM : { v, t:"map-ping", x, y }     (coordinate mondo)
     DM → giocatori : { v, t:"map-ping", id, x, y, from, role }
   Il nome `from` lo mette il DM da player.name (mai dal messaggio),
   il colore lo sceglie il DM. "ping" resta il battito di heartbeat.
   ===================================================================== */
function v22PingCleanName(name) {
  return String(name == null ? "" : name)
    .replace(/[\u0000-\u001f\u007f<>]/g, " ")
    .replace(/\s+/g, " ").trim().slice(0, 40) || "Giocatore";
}
function v22PingCleanColor(color, fallback) {
  return /^#[0-9a-f]{6}$/i.test(String(color || ""))
    ? String(color).toLowerCase() : (fallback || "#b44d18");
}
/* Validazione lato DM di un map-ping in arrivo. ctx:
   { mapW, mapH, now, lastPingAt, hello, fogged }
   Rifiuta (con motivo italiano, mai in silenzio verso il mittente):
   prima dell'hello, coordinate non numeriche/finite, fuori mappa,
   più di 1 ping ogni 2 s. Sotto nebbia: il DM lo vede, ma NON si
   ritrasmette agli altri (rivelerebbe un punto segreto). */
function v22PingValidate(msg, ctx) {
  ctx = ctx || {};
  var now = v22Now(ctx);
  var reject = function (code, text) {
    return { ok: false, code: code, message: text };
  };
  if (!msg || typeof msg !== "object" || msg.t !== "map-ping")
    return reject("tipo", "Segnale non valido.");
  if (!ctx.hello)
    return reject("non-ammesso",
      "Non sei ancora dentro la sessione: segnale non inviato.");
  if (typeof msg.x !== "number" || typeof msg.y !== "number" ||
      !isFinite(msg.x) || !isFinite(msg.y))
    return reject("coordinate", "Punto non valido sulla mappa.");
  var w = +ctx.mapW, h = +ctx.mapH;
  if (!isFinite(w) || !isFinite(h) || w <= 0 || h <= 0 ||
      w > V22_PING_MAX_MAP || h > V22_PING_MAX_MAP)
    return reject("mappa", "Mappa non pronta: segnale non inviato.");
  if (msg.x < 0 || msg.y < 0 || msg.x > w || msg.y > h)
    return reject("fuori-mappa", "Quel punto è fuori dalla mappa.");
  var last = +ctx.lastPingAt || 0;
  if (last && now - last < V22_PING_RATE_MS)
    return reject("troppo-frequente",
      "Un segnale ogni due secondi: aspetta un attimo.");
  return { ok: true, code: "ok", x: Math.round(msg.x), y: Math.round(msg.y),
           fogged: !!ctx.fogged, broadcast: !ctx.fogged, at: now,
           message: ctx.fogged
             ? "Segnale visto solo dal DM: quel punto è sotto la nebbia."
             : "Segnale mostrato a tutti sulla mappa." };
}
/* Validazione lato ricevente (giocatore): il DM è fidato ma un
   messaggio malformato non deve rompere la vista. */
function v22PingValidateIncoming(msg, ctx) {
  ctx = ctx || {};
  if (!msg || typeof msg !== "object" || msg.t !== "map-ping")
    return { ok: false, code: "tipo" };
  if (typeof msg.x !== "number" || typeof msg.y !== "number" ||
      !isFinite(msg.x) || !isFinite(msg.y))
    return { ok: false, code: "coordinate" };
  var w = +ctx.mapW, h = +ctx.mapH;
  if (isFinite(w) && w > 0 && (msg.x < 0 || msg.x > w))
    return { ok: false, code: "fuori-mappa" };
  if (isFinite(h) && h > 0 && (msg.y < 0 || msg.y > h))
    return { ok: false, code: "fuori-mappa" };
  return { ok: true, code: "ok",
    ping: { id: String(msg.id || "").slice(0, 40),
            x: Math.round(msg.x), y: Math.round(msg.y),
            from: v22PingCleanName(msg.from),
            role: msg.role === "dm" ? "dm" : "giocatore",
            color: v22PingCleanColor(msg.color,
                     msg.role === "dm" ? "#b44d18" : "#4d7c3a"),
            at: v22Now(ctx) } };
}
/* Archivio effimero degli anelli attivi: tetto, dedupe per id,
   scadenza. Niente qui tocca `state` o lo snapshot. */
function v22PingStoreNew() { return { items: [] }; }
function v22PingStoreAdd(store, ping, now) {
  if (!store || !ping) return null;
  now = (typeof now === "number" ? now : Date.now());
  var item = { id: String(ping.id || ("p" + now + "-" +
                 Math.random().toString(36).slice(2, 8))).slice(0, 40),
               x: +ping.x, y: +ping.y,
               from: v22PingCleanName(ping.from),
               role: ping.role === "dm" ? "dm" : "giocatore",
               color: v22PingCleanColor(ping.color,
                        ping.role === "dm" ? "#b44d18" : "#4d7c3a"),
               at: now, until: now + V22_PING_TTL_MS };
  if (!isFinite(item.x) || !isFinite(item.y)) return null;
  store.items = store.items.filter(function (p) {
    return p.id !== item.id && p.until > now;
  });
  store.items.push(item);
  while (store.items.length > V22_PING_MAX_ACTIVE) store.items.shift();
  return item;
}
function v22PingStorePrune(store, now) {
  if (!store) return [];
  now = (typeof now === "number" ? now : Date.now());
  store.items = store.items.filter(function (p) { return p.until > now; });
  return store.items.slice();
}
/* Throttle locale (client): evita di mandare ping che il DM
   rifiuterebbe comunque; il limite vero resta quello lato DM. */
function v22PingThrottleNew(rateMs) {
  return { rateMs: rateMs || V22_PING_RATE_MS, lastAt: 0 };
}
function v22PingThrottleTry(throttle, now) {
  now = (typeof now === "number" ? now : Date.now());
  if (throttle.lastAt && now - throttle.lastAt < throttle.rateMs)
    return { ok: false, waitMs: throttle.rateMs - (now - throttle.lastAt) };
  throttle.lastAt = now;
  return { ok: true, waitMs: 0 };
}

/* ---------- rendering anelli (browser) ----------
   Superfici registrate: mappa DM (#mapViewport, vista `view`) e
   schermi giocatori (.player-map, screen.view). Gli anelli sono DOM
   sopra canvas/pedine, pointer-events:none, riposizionati a ogni
   pan/zoom dagli hook in integrazione.md. */
var v22PingStore = v22PingStoreNew();
var v22PingSurfaces = {};   /* id -> {container, layer, getView} */
var v22PingTimer = null;
function v22PingRegisterSurface(id, container, getView) {
  if (typeof document === "undefined" || !container) return null;
  var layer = container.querySelector(":scope > .v22-ping-layer");
  if (!layer) {
    layer = document.createElement("div");
    layer.className = "v22-ping-layer";
    layer.setAttribute("aria-hidden", "true");
    container.appendChild(layer);
  }
  v22PingSurfaces[id] = { container: container, layer: layer,
                          getView: getView };
  v22PingReposition();
  return layer;
}
function v22PingUnregisterSurface(id) { delete v22PingSurfaces[id]; }
function v22PingShow(ping) {
  var item = v22PingStoreAdd(v22PingStore, ping);
  if (!item) return null;
  Object.keys(v22PingSurfaces).forEach(function (id) {
    var surface = v22PingSurfaces[id];
    if (!surface.layer.isConnected) { delete v22PingSurfaces[id]; return; }
    var el = document.createElement("span");
    el.className = "v22-ping is-" + item.role;
    el.dataset.pingId = item.id;
    el.style.setProperty("--v22-ping-color", item.color);
    var ring = document.createElement("i");
    ring.className = "v22-ping-ring";
    var dot = document.createElement("i");
    dot.className = "v22-ping-dot";
    var label = document.createElement("b");
    label.className = "v22-ping-label";
    label.textContent = item.role === "dm" ? "DM" : item.from;
    el.appendChild(ring); el.appendChild(dot); el.appendChild(label);
    surface.layer.appendChild(el);
  });
  v22PingReposition();
  if (v22PingTimer) clearTimeout(v22PingTimer);
  v22PingTimer = setTimeout(v22PingCleanup, V22_PING_TTL_MS + 60);
  return item;
}
function v22PingCleanup() {
  var alive = {};
  v22PingStorePrune(v22PingStore).forEach(function (p) { alive[p.id] = 1; });
  Object.keys(v22PingSurfaces).forEach(function (id) {
    var layer = v22PingSurfaces[id].layer;
    Array.prototype.slice.call(layer.children).forEach(function (el) {
      if (!alive[el.dataset.pingId]) el.remove();
    });
  });
  if (v22PingStore.items.length) {
    if (v22PingTimer) clearTimeout(v22PingTimer);
    v22PingTimer = setTimeout(v22PingCleanup, 400);
  }
}
/* Da chiamare dopo ogni pan/zoom/resize (positionTokens DM,
   positionPlayerTokens/drawPlayerMap giocatori). */
function v22PingReposition() {
  if (typeof document === "undefined") return;
  var items = v22PingStorePrune(v22PingStore);
  var byId = {};
  items.forEach(function (p) { byId[p.id] = p; });
  Object.keys(v22PingSurfaces).forEach(function (id) {
    var surface = v22PingSurfaces[id];
    var view = null;
    try { view = surface.getView && surface.getView(); } catch (e) {}
    var is3d = (id === "dm" && typeof window.BraciereMap3D === "object" &&
      window.BraciereMap3D &&
      typeof window.BraciereMap3D.projectWorld === "function");
    Array.prototype.slice.call(surface.layer.children).forEach(function (el) {
      var p = byId[el.dataset.pingId];
      if (!p) { el.remove(); return; }
      var sx = null, sy = null;
      if (is3d) {
        var q = null;
        try { q = window.BraciereMap3D.projectWorld("dm", p.x, p.y); }
        catch (e) { q = null; }
        if (q && isFinite(q.x) && isFinite(q.y)) { sx = q.x; sy = q.y; }
      }
      if (sx === null) {
        if (!view || !isFinite(view.scale)) {
          el.style.display = "none"; return;
        }
        el.style.display = "";
        sx = p.x * view.scale + view.ox;
        sy = p.y * view.scale + view.oy;
      } else {
        el.style.display = "";
      }
      el.style.transform = "translate(" + sx + "px," + sy + "px)";
    });
  });
}

/* ---------- azioni ping DM / giocatore (browser) ----------
   Usano le globali esistenti se presenti (state, worldSize,
   screenToWorld, pointFogged, dmSession, sessionSend, joinState,
   showGlobalToast, playerChannel); in loro assenza dicono perché
   non possono partire, mai in silenzio. */
var v22DmPingThrottle = v22PingThrottleNew(V22_PING_DM_RATE_MS);
var v22JoinPingThrottle = v22PingThrottleNew(V22_PING_RATE_MS);
function v22PingToast(msg, isErr) {
  if (typeof showGlobalToast === "function") showGlobalToast(msg, !!isErr);
}
function v22PingId() {
  return "p" + Date.now().toString(36) + "-" +
    Math.random().toString(36).slice(2, 8);
}
/* DM segnala un punto (coordinate mondo): anello locale subito,
   broadcast ai collegati, eco alla vista giocatori locale
   (anteprima/finestra #player via BroadcastChannel esistente).
   Sotto nebbia NON si trasmette: rivelerebbe il punto segreto. */
function v22DmPingAt(point) {
  if (!point || !isFinite(point.x) || !isFinite(point.y)) {
    v22PingToast("Punto non valido sulla mappa.", true);
    return { ok: false, code: "coordinate" };
  }
  var gate = v22PingThrottleTry(v22DmPingThrottle);
  if (!gate.ok) return { ok: false, code: "troppo-frequente" };
  var ws = (typeof worldSize === "function") ? worldSize()
    : { w: 1600, h: 1100 };
  var x = Math.round(Math.min(Math.max(point.x, 0), ws.w));
  var y = Math.round(Math.min(Math.max(point.y, 0), ws.h));
  var fogged = (typeof pointFogged === "function")
    ? pointFogged({ x: x, y: y }) : false;
  var ping = { id: v22PingId(), x: x, y: y, from: "DM", role: "dm",
               color: "#b44d18" };
  v22PingShow(ping);
  if (fogged) {
    v22PingToast("Punto sotto la nebbia: anello solo per te, " +
      "non trasmesso ai giocatori (rivelerebbe la zona segreta).", true);
    return { ok: true, code: "nebbia", broadcast: false, ping: ping };
  }
  var sent = 0;
  if (typeof dmSession !== "undefined" && dmSession.active &&
      typeof sessionPlayerList === "function" &&
      typeof sessionSend === "function") {
    sessionPlayerList().forEach(function (player) {
      sessionSend(player, { v: SESSION_PROTO, t: "map-ping",
        id: ping.id, x: x, y: y, from: "DM", role: "dm",
        color: ping.color });
      sent++;
    });
  }
  if (typeof playerChannel !== "undefined" && playerChannel) {
    try { playerChannel.postMessage({ type: "map-ping", ping: ping }); }
    catch (e) { /* vista locale assente: l'anello DM resta visibile */ }
  }
  v22PingToast(sent
    ? "Punto segnalato ai giocatori collegati."
    : "Punto segnalato sulla tua mappa (nessun giocatore collegato).");
  return { ok: true, code: "ok", broadcast: true, sent: sent, ping: ping };
}
/* Strumento DM "ping" o Alt+clic: da agganciare in mapToolPointerDown
   / bindMapPointer (vedi integrazione.md). Ritorna true se consumato. */
function v22DmPingPointerDown(e) {
  if (!e || (e.pointerType === "mouse" && e.button !== 0)) return false;
  var isTool = (typeof toolMode !== "undefined" && toolMode === "ping");
  if (!isTool && !e.altKey) return false;
  if (typeof editor !== "undefined" && editor.on) return false;
  if (typeof screenToWorld !== "function") return false;
  v22DmPingAt(screenToWorld(e));
  return true;
}
/* Lato DM: messaggio map-ping da un giocatore già ammesso.
   Nome e colore li decide il DM; il mittente riceve sempre un ack
   (map-ping-ack) così sa se il segnale è arrivato o perché no. */
function v22DmHandleMapPing(player, data) {
  var ws = (typeof worldSize === "function") ? worldSize()
    : { w: 1600, h: 1100 };
  var fogged = false;
  if (data && isFinite(data.x) && isFinite(data.y) &&
      typeof pointFogged === "function")
    fogged = pointFogged({ x: data.x, y: data.y });
  var verdict = v22PingValidate(data, {
    mapW: ws.w, mapH: ws.h, hello: !!(player && player.hello),
    lastPingAt: player ? (player.lastMapPingAt || 0) : 0, fogged: fogged
  });
  var ack = function (ok, msg) {
    if (typeof sessionSend === "function")
      sessionSend(player, { v: SESSION_PROTO, t: "map-ping-ack",
                            ok: ok, msg: msg });
  };
  if (!verdict.ok) { ack(false, verdict.message); return verdict; }
  player.lastMapPingAt = verdict.at;
  var ping = { id: v22PingId(), x: verdict.x, y: verdict.y,
               from: v22PingCleanName(player.name), role: "giocatore",
               color: v22PingCleanColor(player.pingColor, "#4d7c3a") };
  v22PingShow(ping);
  v22PingToast(ping.from + " segnala un punto sulla mappa.");
  if (verdict.broadcast && typeof sessionPlayerList === "function" &&
      typeof sessionSend === "function") {
    sessionPlayerList().forEach(function (other) {
      sessionSend(other, { v: SESSION_PROTO, t: "map-ping",
        id: ping.id, x: ping.x, y: ping.y, from: ping.from,
        role: "giocatore", color: ping.color });
    });
    if (typeof playerChannel !== "undefined" && playerChannel) {
      try { playerChannel.postMessage({ type: "map-ping", ping: ping }); }
      catch (e) {}
    }
  }
  ack(true, verdict.message);
  return verdict;
}
/* Giocatore collegato segnala un punto della propria vista.
   Anello locale immediato (feedback), invio al DM che valida e
   ritrasmette: l'eco con lo stesso contenuto sostituisce l'anello. */
function v22JoinSendMapPing(point) {
  if (typeof joinState === "undefined" || !joinState.conn ||
      !joinState.conn.open || !joinState.welcomed) {
    if (typeof joinPill === "function")
      joinPill("Non collegato: segnale non inviato", "off");
    return { ok: false, code: "non-collegato" };
  }
  var gate = v22PingThrottleTry(v22JoinPingThrottle);
  if (!gate.ok) {
    if (typeof joinPill === "function")
      joinPill("Un segnale ogni due secondi: aspetta un attimo.", "off");
    return { ok: false, code: "troppo-frequente", waitMs: gate.waitMs };
  }
  if (!point || !isFinite(point.x) || !isFinite(point.y))
    return { ok: false, code: "coordinate" };
  var x = Math.round(point.x), y = Math.round(point.y);
  try {
    joinState.conn.send({ v: SESSION_PROTO, t: "map-ping", x: x, y: y });
  } catch (e) {
    if (typeof joinPill === "function")
      joinPill("Segnale non inviato: connessione assente", "off");
    return { ok: false, code: "invio" };
  }
  v22PingShow({ id: v22PingId(), x: x, y: y,
                from: joinState.name || "Tu", role: "giocatore",
                color: "#4d7c3a" });
  return { ok: true, code: "ok" };
}
/* Ricezione lato giocatore / vista locale: valida e mostra. */
function v22PingReceive(msg, mapSize) {
  var verdict = v22PingValidateIncoming(msg, {
    mapW: mapSize && mapSize.w, mapH: mapSize && mapSize.h
  });
  if (!verdict.ok) return verdict;
  v22PingShow(verdict.ping);
  return verdict;
}

/* Export per i test Node; nel browser resta tutto globale come il
   resto di Braciere (nessun modulo, nessuna build). */
if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    V22_VERSION: V22_VERSION, V22_ICE_MODE_NAMES: V22_ICE_MODE_NAMES,
    V22_MODE_SEQUENCE: V22_MODE_SEQUENCE, V22_MAX_ATTEMPTS: V22_MAX_ATTEMPTS,
    V22_PING_RATE_MS: V22_PING_RATE_MS, V22_PING_TTL_MS: V22_PING_TTL_MS,
    v22DiagNew: v22DiagNew, v22DiagResetAttempt: v22DiagResetAttempt,
    v22DiagMark: v22DiagMark, v22DiagCandidate: v22DiagCandidate,
    v22DiagCandidateError: v22DiagCandidateError,
    v22DiagSelectedPair: v22DiagSelectedPair,
    v22DiagCandidateSummary: v22DiagCandidateSummary,
    v22DiagFail: v22DiagFail, v22DiagVerdict: v22DiagVerdict,
    v22DiagSanitize: v22DiagSanitize, v22DiagText: v22DiagText,
    v22BackoffMs: v22BackoffMs, v22ModeForAttempt: v22ModeForAttempt,
    v22RetryPlan: v22RetryPlan,
    v22PingCleanName: v22PingCleanName, v22PingCleanColor: v22PingCleanColor,
    v22PingValidate: v22PingValidate,
    v22PingValidateIncoming: v22PingValidateIncoming,
    v22PingStoreNew: v22PingStoreNew, v22PingStoreAdd: v22PingStoreAdd,
    v22PingStorePrune: v22PingStorePrune,
    v22PingThrottleNew: v22PingThrottleNew,
    v22PingThrottleTry: v22PingThrottleTry
  };
}


/* ===== 3.0.0 modulo A glue ===== */
var v22DiagDm = (typeof v22DiagNew==="function") ? v22DiagNew("DM") : null;
var v22DiagJoin = (typeof v22DiagNew==="function") ? v22DiagNew("giocatore") : null;
try{ document.addEventListener("DOMContentLoaded", function(){
  var vp=document.querySelector("#mapViewport");
  if(vp && typeof v22PingRegisterSurface==="function")
    v22PingRegisterSurface("dm", vp, function(){ return (typeof view!=="undefined")?view:null; });
}); }catch(e){}
function v22DiagPaint(){
  try{
    if(v22DiagDm && typeof v22DiagRender==="function") v22DiagRender(v22DiagDm, document.querySelector("#sessionDiagSteps"));
    if(v22DiagJoin && typeof v22DiagRender==="function") v22DiagRender(v22DiagJoin, document.querySelector("#joinDiagSteps"));
  }catch(e){}
}

/* ===== 3.0.0 L scelta personaggio ===== */
/* =====================================================================
   Braciere 3.0.0 — Modulo L: il giocatore sceglie il personaggio
   all'ingresso. STAGING: da incollare in index.html secondo
   integrazione.md. Prefisso v22CharPick* / V22_CHARPICK_* (nessuna
   collisione con v22PickWeighted del modulo tabelle).

   Flusso:
   - Impostazione di sessione del DM, tre modalità:
       "dm"      assegnazione DM (comportamento attuale, nessuna vetrina)
       "approva" il giocatore sceglie, il DM conferma o rifiuta
       "libera"  il giocatore sceglie e l'assegnazione è immediata
     Default "approva" (richiesta di Mauro: scelta all'ingresso, ma il
     DM resta padrone del tavolo). Cambiabile in qualsiasi momento,
     vale subito per chi è collegato senza personaggio.
   - Il giocatore senza personaggio riceve SOLO la vetrina dei
     personaggi liberi: nome, classe, livello, colore, iniziale,
     ritratto (se piccolo). Mai schede altrui: niente PV, statistiche,
     note, inventario, incantesimi, oro, posizione pedina. I personaggi
     nascosti ai giocatori (visible === false) non compaiono affatto:
     nemmeno il nome lascia il tavolo del DM.
   - Uno per giocatore e un giocatore per personaggio, sempre: la
     decisione è ricalcolata sul DM al momento della richiesta, quindi
     un elenco vecchio sul telefono non può rubare un personaggio già
     preso: arriva un messaggio chiaro e l'elenco aggiornato.
   - Dopo l'assegnazione valgono le regole esistenti: scheda propria
     in sola lettura e pedina muovibile arrivano con lo snapshot
     personalizzato (sessionPersonalize), qui non si tocca nulla.

   Protocollo v1, messaggi NUOVI e additivi (chi ha una versione
   vecchia li ignora: entrambi i gestori esistenti scartano i tipi
   sconosciuti, quindi DM nuovo + telefono vecchio = assegnazione DM
   come oggi; DM vecchio + telefono nuovo = nessuna vetrina, il
   pannello resta nascosto):
     DM -> giocatore : char-list {mode, rev, chars[], yours, pending}
                       char-pick-ack {req, ok, state, msg, charId}
     giocatore -> DM : char-pick {charId, req}
                       char-pick-cancel {req}
   Validazione stretta su entrambi i lati + rate limit sulle richieste
   (oltre al limite globale messaggi già in sessionHandlePlayerData).

   Le funzioni pure (vetrina, decisione, validazione, rate limit) sono
   testabili in Node: vedi test.js. Le funzioni DOM/glue richiedono il
   browser e gli hook elencati in integrazione.md; leggono i globali
   esistenti (dmSession, state, sessionSend, joinState...) solo a
   runtime e con guardie, non eseguono nulla al caricamento.
   ===================================================================== */
"use strict";

/* ---------- costanti ---------- */
var V22_CHARPICK_MODES = ["dm", "approva", "libera"];
var V22_CHARPICK_DEFAULT_MODE = "approva";
var V22_CHARPICK_MODE_KEY = "braciere-sessione-scelta-v1";
var V22_CHARPICK_MAX_CHARS = 24;        /* = CAPS.characters */
var V22_CHARPICK_MAX_PORTRAIT = 150000; /* caratteri data URL per ritratto */
var V22_CHARPICK_MAX_PORTRAITS_TOTAL = 450000; /* budget vetrina intera */
var V22_CHARPICK_RATE_MAX = 6;          /* richieste per finestra */
var V22_CHARPICK_RATE_WINDOW_MS = 60000;
var V22_CHARPICK_RATE_MIN_MS = 800;     /* intervallo minimo tra richieste */
var V22_CHARPICK_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
var V22_CHARPICK_REQ_RE = /^[A-Za-z0-9_-]{1,32}$/;
var V22_CHARPICK_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
var V22_CHARPICK_IMG_RE =
  /^data:image\/(png|jpeg|jpg|gif|webp);base64,[A-Za-z0-9+/=]+$/;
var V22_CHARPICK_ACK_STATES = ["assegnato", "in-attesa", "rifiutato",
  "preso", "richiesto", "non-disponibile", "gia-assegnato",
  "modalita-dm", "troppo-veloce", "annullato", "non-valida"];

/* ---------- utilità pure ---------- */
function v22CharPickModeNorm(mode) {
  return V22_CHARPICK_MODES.indexOf(mode) >= 0
    ? mode : V22_CHARPICK_DEFAULT_MODE;
}
function v22CharPickSlice(v, n) {
  var t = String(v == null ? "" : v);
  if (t.length <= n) return t;
  t = t.slice(0, n);
  var c = t.charCodeAt(t.length - 1);
  if (c >= 0xD800 && c <= 0xDBFF) t = t.slice(0, -1);
  return t;
}
function v22CharPickInitial(name) {
  var t = String(name || "").trim();
  if (!t) return "?";
  var parts = t.split(/\s+/);
  var first = v22CharPickSlice(parts[0], 1).toUpperCase();
  if (parts.length > 1 && parts[1])
    return first + v22CharPickSlice(parts[1], 1).toUpperCase();
  return first;
}
function v22CharPickLevel(v) {
  var n = (typeof v === "number" && isFinite(v)) ? Math.round(v) : 1;
  return Math.max(1, Math.min(20, n));
}

/* ---------- vetrina: SOLO dati da mostrare prima della scelta ----------
   Costruzione per elenco esplicito di campi, come buildPlayerSnapshot:
   qualsiasi altro campo della scheda (hp, stats, notes, inventory,
   spells, gold, token...) non entra mai nell'oggetto vetrina. */
function v22CharPickVetrinaItem(c) {
  if (!c || typeof c !== "object") return null;
  if (typeof c.id !== "string" || !V22_CHARPICK_ID_RE.test(c.id))
    return null;
  var name = v22CharPickSlice(String(c.name || "").trim(), 60);
  if (!name) return null;
  var portrait = (typeof c.portrait === "string" &&
    c.portrait.length <= V22_CHARPICK_MAX_PORTRAIT &&
    V22_CHARPICK_IMG_RE.test(c.portrait)) ? c.portrait : "";
  return {
    id: c.id,
    name: name,
    cls: v22CharPickSlice(String(c.cls || "").trim(), 60),
    level: v22CharPickLevel(c.level),
    color: (typeof c.color === "string" &&
      V22_CHARPICK_COLOR_RE.test(c.color)) ? c.color : "",
    initial: v22CharPickInitial(name),
    portrait: portrait,
    status: "libero"
  };
}

/* Personaggi assegnati / richiesti, da tutti i giocatori collegati.
   players: array di oggetti player del DM (hello, charId,
   charPickPending). Chi non ha fatto hello non conta. */
function v22CharPickTaken(players) {
  var assigned = {}, pending = {};
  (Array.isArray(players) ? players : []).forEach(function (p) {
    if (!p || !p.hello) return;
    if (p.charId) assigned[p.charId] = p.connId || true;
    var pend = p.charPickPending;
    if (pend && pend.charId) pending[pend.charId] = p.connId || true;
  });
  return { assigned: assigned, pending: pending };
}

/* Elenco vetrina per UN giocatore: esclude nascosti, assegnati a
   chiunque (anche a sé: se ha già un personaggio il pannello è chiuso)
   e marca "richiesto" chi ha una richiesta in attesa di un altro.
   La propria richiesta in attesa resta "libero" per sé (pending è
   comunicato a parte nel char-list) così può annullarla/cambiarla. */
function v22CharPickAvailable(characters, players, selfConnId) {
  var taken = v22CharPickTaken(players);
  var out = [], portraitBudget = V22_CHARPICK_MAX_PORTRAITS_TOTAL;
  var list = Array.isArray(characters) ? characters : [];
  for (var i = 0; i < list.length && out.length < V22_CHARPICK_MAX_CHARS; i++) {
    var c = list[i];
    if (!c || c.visible === false) continue; /* nascosto: non esiste */
    if (c.id && taken.assigned[c.id]) continue;
    var item = v22CharPickVetrinaItem(c);
    if (!item) continue;
    if (item.portrait) {
      if (item.portrait.length > portraitBudget) item.portrait = "";
      else portraitBudget -= item.portrait.length;
    }
    var pendBy = taken.pending[item.id];
    if (pendBy && pendBy !== selfConnId) item.status = "richiesto";
    out.push(item);
  }
  return out;
}

/* Impronta leggera del char-list per non rispedirlo identico:
   i ritratti pesano solo per lunghezza e coda, come snapshotFingerprint. */
function v22CharPickListKey(mode, chars, yours, pending) {
  var parts = [mode, yours || "", pending || ""];
  (chars || []).forEach(function (c) {
    parts.push([c.id, c.name, c.cls, c.level, c.color, c.status,
      c.portrait ? c.portrait.length + ":" + c.portrait.slice(-24) : ""
    ].join("|"));
  });
  return parts.join("§");
}

/* ---------- validazione stretta messaggi in arrivo ---------- */
/* char-pick / char-pick-cancel dal giocatore. Chiavi ammesse solo
   {v,t,charId,req}: un campo in più = messaggio non valido, non
   "ignorato in silenzio" (niente canali nascosti nel protocollo). */
function v22CharPickValidateMsg(data, expectedV) {
  if (!data || typeof data !== "object" || Array.isArray(data))
    return { ok: false, reason: "non-valida" };
  var keys = Object.keys(data);
  for (var i = 0; i < keys.length; i++)
    if (["v", "t", "charId", "req"].indexOf(keys[i]) < 0)
      return { ok: false, reason: "non-valida" };
  if (data.v !== (typeof expectedV === "number" ? expectedV : 1))
    return { ok: false, reason: "non-valida" };
  if (data.t !== "char-pick" && data.t !== "char-pick-cancel")
    return { ok: false, reason: "non-valida" };
  if (typeof data.req !== "string" || !V22_CHARPICK_REQ_RE.test(data.req))
    return { ok: false, reason: "non-valida" };
  if (data.t === "char-pick-cancel")
    return { ok: true, cancel: true, req: data.req, charId: "" };
  if (typeof data.charId !== "string" ||
      !V22_CHARPICK_ID_RE.test(data.charId))
    return { ok: false, reason: "non-valida" };
  return { ok: true, cancel: false, req: data.req, charId: data.charId };
}

/* Rate limit richieste: finestra scorrevole + intervallo minimo.
   times: array di timestamp delle richieste accettate finora. */
function v22CharPickRateOk(times, now) {
  var recent = (Array.isArray(times) ? times : []).filter(function (t) {
    return typeof t === "number" && now - t < V22_CHARPICK_RATE_WINDOW_MS;
  });
  if (recent.length >= V22_CHARPICK_RATE_MAX) return false;
  if (recent.length &&
      now - Math.max.apply(null, recent) < V22_CHARPICK_RATE_MIN_MS)
    return false;
  return true;
}

/* ---------- decisione DM (pura) ----------
   ctx: {mode, characters, players, player, charId, now}
   player è l'oggetto del richiedente (già dentro players).
   Ritorna {action:"assign"|"pending"|"reject", state, msg, charId}.
   "pending" in modalità approva: la richiesta sostituisce l'eventuale
   precedente dello stesso giocatore (una sola in attesa a testa).
   Messaggi in italiano pronti per il telefono. */
function v22CharPickDecide(ctx) {
  ctx = ctx || {};
  var mode = v22CharPickModeNorm(ctx.mode);
  var player = ctx.player || {};
  var charId = ctx.charId || "";
  var reject = function (state, msg) {
    return { action: "reject", state: state, msg: msg, charId: charId };
  };
  if (mode === "dm")
    return reject("modalita-dm",
      "In questa sessione è il DM ad assegnare i personaggi: " +
      "aspetta che ti assegni il tuo.");
  if (player.charId)
    return reject("gia-assegnato",
      "Hai già un personaggio assegnato. Per cambiarlo chiedi al DM.");
  var chars = Array.isArray(ctx.characters) ? ctx.characters : [];
  var c = null;
  for (var i = 0; i < chars.length; i++)
    if (chars[i] && chars[i].id === charId) { c = chars[i]; break; }
  /* Inesistente o nascosto: stessa risposta generica, così un id
     indovinato non rivela che un personaggio nascosto esiste. */
  if (!c || c.visible === false)
    return reject("non-disponibile",
      "Quel personaggio non è più disponibile: scegli dall'elenco " +
      "aggiornato qui sotto.");
  var taken = v22CharPickTaken(ctx.players);
  if (taken.assigned[charId])
    return reject("preso",
      c.name + " è appena stato preso da un altro giocatore: " +
      "scegli un altro personaggio dall'elenco aggiornato.");
  var pendBy = taken.pending[charId];
  if (pendBy && pendBy !== player.connId)
    return reject("richiesto",
      c.name + " è già stato richiesto da un altro giocatore e " +
      "aspetta la conferma del DM: prova con un altro personaggio.");
  var name = v22CharPickSlice(String(c.name || "").trim(), 60);
  if (mode === "libera")
    return { action: "assign", state: "assegnato", charId: charId,
      msg: "Perfetto: ora giochi " + name +
        ". La sua scheda e la sua pedina sono tue." };
  /* approva: stessa richiesta ripetuta = idempotente, nessun doppione */
  return { action: "pending", state: "in-attesa", charId: charId,
    msg: "Richiesta inviata: aspetta che il DM confermi " + name + "." };
}

/* Decisione sull'approvazione DM (pura): la richiesta può essere
   vecchia — personaggio preso/nascosto/eliminato nel frattempo,
   giocatore già assegnato o scollegato. ctx come sopra + connId. */
function v22CharPickApproveDecide(ctx) {
  ctx = ctx || {};
  var players = Array.isArray(ctx.players) ? ctx.players : [];
  var player = null;
  players.forEach(function (p) {
    if (p && p.connId === ctx.connId) player = p;
  });
  var reject = function (state, msg) {
    return { action: "reject", state: state, msg: msg,
      charId: (player && player.charPickPending)
        ? player.charPickPending.charId : "" };
  };
  if (!player || !player.hello)
    return reject("non-disponibile", "Giocatore non più collegato.");
  if (!player.charPickPending || !player.charPickPending.charId)
    return reject("non-disponibile", "Nessuna richiesta in attesa.");
  if (player.charId)
    return reject("gia-assegnato",
      "Il giocatore ha già un personaggio assegnato.");
  var charId = player.charPickPending.charId;
  var chars = Array.isArray(ctx.characters) ? ctx.characters : [];
  var c = null;
  chars.forEach(function (x) { if (x && x.id === charId) c = x; });
  if (!c || c.visible === false)
    return reject("non-disponibile",
      "Il personaggio richiesto non è più disponibile.");
  var taken = v22CharPickTaken(players);
  if (taken.assigned[charId])
    return reject("preso",
      "Il personaggio è già stato assegnato a un altro giocatore.");
  return { action: "assign", state: "assegnato", charId: charId,
    msg: "Il DM ha confermato: ora giochi " +
      v22CharPickSlice(String(c.name || "").trim(), 60) +
      ". La sua scheda e la sua pedina sono tue." };
}

/* Effetti collaterali di un'assegnazione (manuale DM, libera o
   approvata): le richieste in attesa per quel personaggio cadono e i
   richiedenti vanno avvisati; la richiesta del nuovo assegnatario
   cade senza avviso. Pura: ritorna [{connId, notify, msg}] e NON
   muta i player (lo fa la glue, così è testabile). */
function v22CharPickAssignEffects(players, charId, winnerConnId, charName) {
  var out = [];
  (Array.isArray(players) ? players : []).forEach(function (p) {
    if (!p || !p.charPickPending ||
        p.charPickPending.charId !== charId) return;
    out.push({
      connId: p.connId,
      notify: p.connId !== winnerConnId,
      msg: (charName || "Quel personaggio") +
        " è stato assegnato a un altro giocatore: " +
        "scegli un altro personaggio dall'elenco aggiornato."
    });
  });
  return out;
}

/* Riconnessione dello stesso dispositivo (stesso clientId): il nuovo
   oggetto player eredita personaggio e richiesta in attesa dal
   vecchio, invece di ripartire senza scheda a metà sessione.
   Pura rispetto agli argomenti: muta solo newPlayer. */
function v22CharPickCarryOver(oldPlayer, newPlayer) {
  if (!oldPlayer || !newPlayer) return newPlayer;
  if (oldPlayer.charId) newPlayer.charId = oldPlayer.charId;
  if (oldPlayer.locked) newPlayer.locked = true;
  if (oldPlayer.charPickPending && !newPlayer.charId)
    newPlayer.charPickPending = {
      charId: oldPlayer.charPickPending.charId,
      at: oldPlayer.charPickPending.at || 0
    };
  return newPlayer;
}

/* ---------- validazione lato giocatore (char-list / ack) ----------
   Difesa in profondità: anche se il DM è fidato, un messaggio
   corrotto o di versione diversa non deve rompere il telefono né
   iniettare HTML/URL strani nel pannello. Ritorna oggetto pulito
   o null. */
function v22CharPickValidateList(data, expectedV) {
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  if (data.v !== (typeof expectedV === "number" ? expectedV : 1)) return null;
  if (data.t !== "char-list") return null;
  if (V22_CHARPICK_MODES.indexOf(data.mode) < 0) return null;
  if (!Array.isArray(data.chars) ||
      data.chars.length > V22_CHARPICK_MAX_CHARS) return null;
  var chars = [], seen = {};
  for (var i = 0; i < data.chars.length; i++) {
    var raw = data.chars[i];
    if (!raw || typeof raw !== "object") return null;
    var item = v22CharPickVetrinaItem({
      id: raw.id, name: raw.name, cls: raw.cls, level: raw.level,
      color: raw.color, portrait: raw.portrait
    });
    if (!item || seen[item.id]) return null;
    seen[item.id] = true;
    item.status = raw.status === "richiesto" ? "richiesto" : "libero";
    chars.push(item);
  }
  var idOrEmpty = function (v) {
    return (typeof v === "string" && V22_CHARPICK_ID_RE.test(v)) ? v : "";
  };
  return {
    mode: data.mode,
    rev: (typeof data.rev === "number" && isFinite(data.rev))
      ? Math.max(0, Math.floor(data.rev)) : 0,
    chars: chars,
    yours: idOrEmpty(data.yours),
    pending: idOrEmpty(data.pending)
  };
}
function v22CharPickValidateAck(data, expectedV) {
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  if (data.v !== (typeof expectedV === "number" ? expectedV : 1)) return null;
  if (data.t !== "char-pick-ack") return null;
  if (V22_CHARPICK_ACK_STATES.indexOf(data.state) < 0) return null;
  return {
    ok: data.ok === true,
    state: data.state,
    req: (typeof data.req === "string" &&
      V22_CHARPICK_REQ_RE.test(data.req)) ? data.req : "",
    charId: (typeof data.charId === "string" &&
      V22_CHARPICK_ID_RE.test(data.charId)) ? data.charId : "",
    msg: v22CharPickSlice(String(data.msg || ""), 240)
  };
}

/* =====================================================================
   Glue DM (browser). Usa i globali esistenti con guardie:
   dmSession, state, sessionSend, sessionPlayerList, SESSION_PROTO,
   publishPlayerSnapshot, renderDmSession, showGlobalToast.
   Stato aggiuntivo (solo memoria di sessione, mai in save()):
     dmSession.charPickMode, dmSession.charPickRev
     player.charPickPending {charId, at} | null
     player.charPickTimes [timestamp], player._charListKey
   ===================================================================== */
function v22CharPickDmMode() {
  if (typeof dmSession !== "undefined" && dmSession.charPickMode)
    return v22CharPickModeNorm(dmSession.charPickMode);
  try {
    var saved = window.localStorage.getItem(V22_CHARPICK_MODE_KEY);
    if (saved) return v22CharPickModeNorm(saved);
  } catch (e) {}
  return V22_CHARPICK_DEFAULT_MODE;
}
function v22CharPickDmPlayers() {
  return (typeof sessionPlayerList === "function")
    ? sessionPlayerList() : [];
}
function v22CharPickDmSendList(player, force) {
  if (typeof sessionSend !== "function" ||
      typeof dmSession === "undefined" || !player || !player.hello)
    return;
  var mode = v22CharPickDmMode();
  var chars = (mode === "dm" || player.charId) ? [] :
    v22CharPickAvailable(
      (typeof state !== "undefined" && state.characters) || [],
      v22CharPickDmPlayers(), player.connId);
  var pending = (player.charPickPending && !player.charId)
    ? player.charPickPending.charId : "";
  var key = v22CharPickListKey(mode, chars, player.charId || "", pending);
  if (!force && player._charListKey === key) return; /* niente doppioni */
  player._charListKey = key;
  dmSession.charPickRev = (dmSession.charPickRev || 0) + 1;
  sessionSend(player, {
    v: (typeof SESSION_PROTO !== "undefined") ? SESSION_PROTO : 1,
    t: "char-list", mode: mode, rev: dmSession.charPickRev,
    chars: chars, yours: player.charId || "", pending: pending
  });
}
function v22CharPickDmBroadcastLists(force) {
  v22CharPickDmPlayers().forEach(function (p) {
    v22CharPickDmSendList(p, force);
  });
}
function v22CharPickDmAck(player, req, decision) {
  if (typeof sessionSend !== "function") return;
  sessionSend(player, {
    v: (typeof SESSION_PROTO !== "undefined") ? SESSION_PROTO : 1,
    t: "char-pick-ack", req: req || "",
    ok: decision.action !== "reject",
    state: decision.state, msg: decision.msg,
    charId: decision.charId || ""
  });
}
/* Assegna davvero (unico punto): pulisce le richieste cadute, avvisa
   chi ha perso, snapshot personalizzato subito + vetrine aggiornate.
   L'ordine ack -> snapshot -> char-list tiene il telefono coerente:
   prima sa l'esito, poi riceve scheda/pedina, poi l'elenco nuovo. */
function v22CharPickDmAssign(player, charId, req, decision) {
  var chars = (typeof state !== "undefined" && state.characters) || [];
  var c = null;
  chars.forEach(function (x) { if (x && x.id === charId) c = x; });
  var effects = v22CharPickAssignEffects(
    v22CharPickDmPlayers(), charId, player.connId, c && c.name);
  player.charId = charId;
  player.charPickPending = null;
  player.moveAnchor = null;
  effects.forEach(function (ef) {
    var other = (typeof dmSession !== "undefined")
      ? dmSession.players[ef.connId] : null;
    if (!other) return;
    other.charPickPending = null;
    if (ef.notify)
      v22CharPickDmAck(other, "", { action: "reject", state: "preso",
        msg: ef.msg, charId: charId });
  });
  if (req !== null && decision) v22CharPickDmAck(player, req, decision);
  if (typeof dmSession !== "undefined") dmSession.lastFp = null;
  if (typeof publishPlayerSnapshot === "function")
    publishPlayerSnapshot(true);
  if (typeof sessionSendSnapshotTo === "function")
    sessionSendSnapshotTo(player);
  v22CharPickDmBroadcastLists();
  if (typeof renderDmSession === "function") renderDmSession();
}
/* Gestisce char-pick / char-pick-cancel. Ritorna true se il messaggio
   era suo (anche se rifiutato), così sessionHandlePlayerData può
   fare return. Chiamare SOLO dopo hello (il gestore esistente già
   garantisce che prima dell'hello passi solo "hello"). */
function v22CharPickDmHandle(player, data) {
  if (!data || (data.t !== "char-pick" && data.t !== "char-pick-cancel"))
    return false;
  var now = Date.now();
  var v = v22CharPickValidateMsg(data,
    (typeof SESSION_PROTO !== "undefined") ? SESSION_PROTO : 1);
  if (!v.ok) {
    v22CharPickDmAck(player, "", { action: "reject",
      state: "non-valida", charId: "",
      msg: "Richiesta non valida: aggiorna Braciere e riprova." });
    return true;
  }
  if (v.cancel) {
    if (player.charPickPending) {
      player.charPickPending = null;
      v22CharPickDmAck(player, v.req, { action: "pending",
        state: "annullato", charId: "",
        msg: "Richiesta annullata: puoi scegliere un altro personaggio." });
      v22CharPickDmBroadcastLists();
      if (typeof renderDmSession === "function") renderDmSession();
    } else {
      v22CharPickDmAck(player, v.req, { action: "reject",
        state: "non-disponibile", charId: "",
        msg: "Nessuna richiesta da annullare." });
    }
    return true;
  }
  player.charPickTimes = (player.charPickTimes || []).filter(
    function (t) { return now - t < V22_CHARPICK_RATE_WINDOW_MS; });
  if (!v22CharPickRateOk(player.charPickTimes, now)) {
    v22CharPickDmAck(player, v.req, { action: "reject",
      state: "troppo-veloce", charId: v.charId,
      msg: "Un attimo: troppe richieste di fila, riprova tra qualche " +
        "secondo." });
    v22CharPickDmSendList(player, true);
    return true;
  }
  player.charPickTimes.push(now);
  var decision = v22CharPickDecide({
    mode: v22CharPickDmMode(),
    characters: (typeof state !== "undefined" && state.characters) || [],
    players: v22CharPickDmPlayers(),
    player: player, charId: v.charId, now: now
  });
  if (decision.action === "assign") {
    v22CharPickDmAssign(player, v.charId, v.req, decision);
    if (typeof showGlobalToast === "function")
      showGlobalToast(player.name + " ha scelto il suo personaggio.");
  } else if (decision.action === "pending") {
    player.charPickPending = { charId: v.charId, at: now };
    v22CharPickDmAck(player, v.req, decision);
    v22CharPickDmBroadcastLists();
    if (typeof renderDmSession === "function") renderDmSession();
    if (typeof showGlobalToast === "function") {
      var chars = (typeof state !== "undefined" && state.characters) || [];
      var c = null;
      chars.forEach(function (x) { if (x && x.id === v.charId) c = x; });
      showGlobalToast(player.name + " vuole giocare " +
        (c ? c.name : "un personaggio") +
        ": conferma dalla card Sessione giocatori.");
    }
  } else {
    v22CharPickDmAck(player, v.req, decision);
    /* elenco fresco: il telefono si riallinea subito dopo un conflitto */
    v22CharPickDmSendList(player, true);
  }
  return true;
}
/* Pulsanti DM: conferma / rifiuta una richiesta in attesa. */
function v22CharPickDmApprove(connId) {
  if (typeof dmSession === "undefined") return;
  var player = dmSession.players[connId];
  if (!player) return;
  var decision = v22CharPickApproveDecide({
    characters: (typeof state !== "undefined" && state.characters) || [],
    players: v22CharPickDmPlayers(), connId: connId
  });
  if (decision.action === "assign") {
    v22CharPickDmAssign(player, decision.charId, "", decision);
    if (typeof showGlobalToast === "function")
      showGlobalToast(player.name + " ora muove il suo personaggio " +
        "e ne vede la scheda.");
  } else {
    player.charPickPending = null;
    v22CharPickDmAck(player, "", decision);
    v22CharPickDmBroadcastLists();
    if (typeof renderDmSession === "function") renderDmSession();
    if (typeof showGlobalToast === "function")
      showGlobalToast(decision.msg, true);
  }
}
function v22CharPickDmDeny(connId) {
  if (typeof dmSession === "undefined") return;
  var player = dmSession.players[connId];
  if (!player || !player.charPickPending) return;
  var charId = player.charPickPending.charId;
  player.charPickPending = null;
  v22CharPickDmAck(player, "", { action: "reject", state: "rifiutato",
    charId: charId,
    msg: "Il DM non ha confermato quel personaggio: " +
      "scegline un altro dall'elenco." });
  v22CharPickDmBroadcastLists();
  if (typeof renderDmSession === "function") renderDmSession();
}
/* Cambio modalità dal pannello DM: vale subito. Passando a "dm" le
   richieste in attesa cadono con avviso; passando a "libera" NON si
   approvano da sole (il DM conferma o i giocatori riscelgono):
   niente assegnazioni a sorpresa. */
function v22CharPickDmSetMode(mode) {
  mode = v22CharPickModeNorm(mode);
  if (typeof dmSession !== "undefined") dmSession.charPickMode = mode;
  try { window.localStorage.setItem(V22_CHARPICK_MODE_KEY, mode); }
  catch (e) {}
  if (mode === "dm") {
    v22CharPickDmPlayers().forEach(function (p) {
      if (p.charPickPending) {
        p.charPickPending = null;
        v22CharPickDmAck(p, "", { action: "reject",
          state: "modalita-dm", charId: "",
          msg: "Il DM ha cambiato modalità: sarà lui ad assegnarti " +
            "il personaggio." });
      }
    });
  }
  v22CharPickDmBroadcastLists(true);
  if (typeof renderDmSession === "function") renderDmSession();
}
/* Hook dopo l'assegnazione manuale esistente (select data-assign):
   chi perde il personaggio o lo riceve dal DM non deve restare con
   richieste fantasma; le vetrine si riallineano per tutti. */
function v22CharPickDmAfterManualAssign(player) {
  if (!player) return;
  if (player.charId) {
    var chars = (typeof state !== "undefined" && state.characters) || [];
    var c = null;
    chars.forEach(function (x) { if (x && x.id === player.charId) c = x; });
    var effects = v22CharPickAssignEffects(
      v22CharPickDmPlayers(), player.charId, player.connId, c && c.name);
    effects.forEach(function (ef) {
      var other = (typeof dmSession !== "undefined")
        ? dmSession.players[ef.connId] : null;
      if (!other) return;
      other.charPickPending = null;
      if (ef.notify)
        v22CharPickDmAck(other, "", { action: "reject", state: "preso",
          msg: ef.msg, charId: player.charId });
    });
    player.charPickPending = null;
  }
  v22CharPickDmBroadcastLists();
}
/* Hook a giocatore uscito/espulso: il suo personaggio torna libero
   (o la sua richiesta cade) e le vetrine si aggiornano. Chiamare
   DOPO la rimozione da dmSession.players. */
function v22CharPickDmAfterDrop() {
  v22CharPickDmBroadcastLists();
  if (typeof renderDmSession === "function") renderDmSession();
}

/* =====================================================================
   UI DM (browser): controllo modalità + richieste in attesa.
   Costruzione DOM con textContent: nomi giocatore/personaggio sono
   testo, mai HTML.
   ===================================================================== */
var V22_CHARPICK_MODE_LABELS = {
  dm: ["Assegnazione DM",
    "Come oggi: assegni tu il personaggio a ogni giocatore."],
  approva: ["Scelta con approvazione",
    "Il giocatore sceglie all'ingresso, tu confermi o rifiuti."],
  libera: ["Scelta libera",
    "Il giocatore sceglie all'ingresso e parte subito, senza conferma."]
};
function v22CharPickRenderModeControl(container, mode, onChange) {
  if (!container || typeof document === "undefined") return;
  container.textContent = "";
  var wrap = document.createElement("div");
  wrap.className = "v22-charpick-modes";
  wrap.setAttribute("role", "radiogroup");
  wrap.setAttribute("aria-label",
    "Come i giocatori ottengono il personaggio");
  V22_CHARPICK_MODES.forEach(function (m) {
    var label = document.createElement("label");
    label.className = "v22-charpick-mode" +
      (m === mode ? " is-on" : "");
    var input = document.createElement("input");
    input.type = "radio";
    input.name = "v22CharPickMode";
    input.value = m;
    input.checked = m === mode;
    input.addEventListener("change", function () {
      if (input.checked && typeof onChange === "function") onChange(m);
    });
    var txt = document.createElement("span");
    var strong = document.createElement("strong");
    strong.textContent = V22_CHARPICK_MODE_LABELS[m][0];
    var small = document.createElement("small");
    small.textContent = V22_CHARPICK_MODE_LABELS[m][1];
    txt.appendChild(strong);
    txt.appendChild(small);
    label.appendChild(input);
    label.appendChild(txt);
    wrap.appendChild(label);
  });
  container.appendChild(wrap);
}
/* Richieste in attesa per il pannello DM. requests:
   [{connId, playerName, charName, charCls, at}] già risolte dalla
   glue di integrazione (o v22CharPickDmRequests()). */
function v22CharPickDmRequests() {
  var chars = (typeof state !== "undefined" && state.characters) || [];
  var out = [];
  v22CharPickDmPlayers().forEach(function (p) {
    if (!p.charPickPending || p.charId) return;
    var c = null;
    chars.forEach(function (x) {
      if (x && x.id === p.charPickPending.charId) c = x;
    });
    out.push({
      connId: p.connId, playerName: p.name || "Giocatore",
      charName: c ? c.name : "(personaggio non più presente)",
      charCls: c ? (c.cls || "") : "",
      at: p.charPickPending.at || 0
    });
  });
  return out.sort(function (a, b) { return a.at - b.at; });
}
function v22CharPickRenderDmRequests(container, requests, opts) {
  if (!container || typeof document === "undefined") return;
  opts = opts || {};
  container.textContent = "";
  if (!requests || !requests.length) { container.hidden = true; return; }
  container.hidden = false;
  var title = document.createElement("b");
  title.className = "v22-charpick-req-title";
  title.textContent = requests.length === 1
    ? "Richiesta personaggio da confermare"
    : "Richieste personaggio da confermare (" + requests.length + ")";
  container.appendChild(title);
  requests.forEach(function (r) {
    var row = document.createElement("div");
    row.className = "v22-charpick-req";
    var who = document.createElement("span");
    who.className = "v22-charpick-req-who";
    who.textContent = r.playerName + " vuole giocare " + r.charName +
      (r.charCls ? " (" + r.charCls + ")" : "");
    var ok = document.createElement("button");
    ok.type = "button";
    ok.className = "btn small primary";
    ok.textContent = "Conferma";
    ok.setAttribute("aria-label",
      "Conferma " + r.charName + " per " + r.playerName);
    ok.addEventListener("click", function () {
      if (typeof opts.onApprove === "function") opts.onApprove(r.connId);
    });
    var no = document.createElement("button");
    no.type = "button";
    no.className = "btn small";
    no.textContent = "Rifiuta";
    no.setAttribute("aria-label",
      "Rifiuta la richiesta di " + r.playerName);
    no.addEventListener("click", function () {
      if (typeof opts.onDeny === "function") opts.onDeny(r.connId);
    });
    row.appendChild(who);
    row.appendChild(ok);
    row.appendChild(no);
    container.appendChild(row);
  });
}

/* =====================================================================
   Lato giocatore (browser). Stato in memoria, pannello sopra la
   vista giocatori finché non c'è un personaggio assegnato.
   ===================================================================== */
var v22CharPickJoin = {
  mode: null, chars: [], yours: "", pending: "", rev: 0,
  msg: "", msgKind: "", busyCharId: "", lastReq: ""
};
function v22CharPickJoinReset() {
  v22CharPickJoin.mode = null;
  v22CharPickJoin.chars = [];
  v22CharPickJoin.yours = "";
  v22CharPickJoin.pending = "";
  v22CharPickJoin.msg = "";
  v22CharPickJoin.msgKind = "";
  v22CharPickJoin.busyCharId = "";
  v22CharPickJoinPaint();
}
function v22CharPickJoinSend(charId) {
  if (typeof joinState === "undefined" || !joinState.conn ||
      !joinState.conn.open || !joinState.welcomed) return false;
  var req = "r" + Date.now().toString(36) +
    Math.random().toString(36).slice(2, 8);
  v22CharPickJoin.lastReq = req;
  v22CharPickJoin.busyCharId = charId;
  v22CharPickJoin.msg = "Richiesta inviata…";
  v22CharPickJoin.msgKind = "";
  try {
    joinState.conn.send({
      v: (typeof SESSION_PROTO !== "undefined") ? SESSION_PROTO : 1,
      t: "char-pick", charId: charId, req: req
    });
  } catch (e) {
    v22CharPickJoin.busyCharId = "";
    v22CharPickJoin.msg = "Collegamento non pronto: riprova tra un attimo.";
    v22CharPickJoin.msgKind = "err";
  }
  v22CharPickJoinPaint();
  return true;
}
function v22CharPickJoinCancel() {
  if (typeof joinState === "undefined" || !joinState.conn ||
      !joinState.conn.open || !joinState.welcomed) return;
  var req = "r" + Date.now().toString(36) +
    Math.random().toString(36).slice(2, 8);
  v22CharPickJoin.lastReq = req;
  try {
    joinState.conn.send({
      v: (typeof SESSION_PROTO !== "undefined") ? SESSION_PROTO : 1,
      t: "char-pick-cancel", req: req
    });
  } catch (e) {}
}
/* Gestisce char-list / char-pick-ack. Ritorna true se era suo. */
function v22CharPickJoinHandle(data) {
  if (!data || (data.t !== "char-list" && data.t !== "char-pick-ack"))
    return false;
  var expectedV =
    (typeof SESSION_PROTO !== "undefined") ? SESSION_PROTO : 1;
  if (data.t === "char-list") {
    var list = v22CharPickValidateList(data, expectedV);
    if (!list) return true; /* corrotto: tieni l'ultimo buono */
    if (list.rev && v22CharPickJoin.rev && list.rev < v22CharPickJoin.rev)
      return true; /* elenco vecchio arrivato tardi */
    v22CharPickJoin.mode = list.mode;
    v22CharPickJoin.chars = list.chars;
    v22CharPickJoin.yours = list.yours;
    v22CharPickJoin.pending = list.pending;
    v22CharPickJoin.rev = list.rev;
    if (list.yours) {
      v22CharPickJoin.pending = "";
      v22CharPickJoin.busyCharId = "";
    }
    v22CharPickJoinPaint();
    return true;
  }
  var ack = v22CharPickValidateAck(data, expectedV);
  if (!ack) return true;
  v22CharPickJoin.busyCharId = "";
  v22CharPickJoin.msg = ack.msg;
  v22CharPickJoin.msgKind = ack.ok ? "ok" : "err";
  if (ack.state === "assegnato") {
    v22CharPickJoin.yours = ack.charId;
    v22CharPickJoin.pending = "";
    v22CharPickJoin.chars = [];
  } else if (ack.state === "in-attesa") {
    v22CharPickJoin.pending = ack.charId;
  } else if (ack.state === "annullato" ||
             ack.state === "rifiutato" ||
             ack.state === "modalita-dm") {
    v22CharPickJoin.pending = "";
  }
  v22CharPickJoinPaint();
  return true;
}
/* Coerenza con lo snapshot: se snapshot.you dice che hai un
   personaggio, il pannello si chiude anche se un char-list è andato
   perso; se you sparisce (DM ha tolto l'assegnazione) il pannello
   torna con l'ultimo elenco noto e il DM ne manda uno fresco. */
function v22CharPickJoinSyncSnapshot(snap) {
  var you = snap && snap.you;
  if (you && you.charId) {
    if (v22CharPickJoin.yours !== you.charId) {
      v22CharPickJoin.yours = you.charId;
      v22CharPickJoin.pending = "";
      v22CharPickJoin.busyCharId = "";
      v22CharPickJoinPaint();
    }
  } else if (v22CharPickJoin.yours) {
    v22CharPickJoin.yours = "";
    v22CharPickJoin.msg =
      "Il DM ha tolto la tua assegnazione: scegli un personaggio " +
      "dall'elenco, se la scelta è aperta.";
    v22CharPickJoin.msgKind = "";
    v22CharPickJoinPaint();
  }
}
/* Pannello giocatore dentro #v22CharPickPanel (creato dalla patch
   HTML in integrazione.md). Nascosto se: modalità DM, già assegnato,
   o nessun char-list mai arrivato (DM con versione vecchia). */
function v22CharPickJoinPaint() {
  if (typeof document === "undefined") return;
  var panel = document.querySelector("#v22CharPickPanel");
  if (!panel) return;
  var st = v22CharPickJoin;
  var show = st.mode && st.mode !== "dm" && !st.yours;
  panel.hidden = !show;
  if (!show) { panel.textContent = ""; return; }
  panel.textContent = "";
  var card = document.createElement("div");
  card.className = "v22-charpick-card";
  var h = document.createElement("h3");
  h.textContent = "Scegli il tuo personaggio";
  card.appendChild(h);
  var sub = document.createElement("p");
  sub.className = "v22-charpick-sub";
  sub.textContent = st.mode === "libera"
    ? "Tocca un personaggio libero: sarà subito tuo, con la sua " +
      "scheda e la sua pedina."
    : "Tocca un personaggio libero: il DM conferma e poi scheda e " +
      "pedina sono tue.";
  card.appendChild(sub);
  if (st.msg) {
    var msg = document.createElement("p");
    msg.className = "v22-charpick-msg" +
      (st.msgKind ? " is-" + st.msgKind : "");
    msg.setAttribute("role", "status");
    msg.textContent = st.msg;
    card.appendChild(msg);
  }
  if (!st.chars.length) {
    var empty = document.createElement("p");
    empty.className = "v22-charpick-empty";
    empty.textContent = st.pending
      ? "Richiesta in attesa di conferma dal DM…"
      : "Nessun personaggio libero in questo momento: aspetta che " +
        "il DM ne liberi uno o te ne assegni uno lui.";
    card.appendChild(empty);
  }
  var grid = document.createElement("div");
  grid.className = "v22-charpick-grid";
  st.chars.forEach(function (c) {
    var isPending = st.pending === c.id;
    var requested = c.status === "richiesto" && !isPending;
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "v22-charpick-char" +
      (isPending ? " is-pending" : "") +
      (requested ? " is-requested" : "");
    btn.disabled = requested || !!st.busyCharId;
    btn.setAttribute("aria-label",
      (isPending ? "Richiesta in attesa per " : "Scegli ") + c.name +
      (c.cls ? ", " + c.cls : "") + ", livello " + c.level +
      (requested ? ", già richiesto da un altro giocatore" : ""));
    var face = document.createElement("span");
    face.className = "v22-charpick-face";
    if (c.color) face.style.borderColor = c.color;
    if (c.portrait) {
      var img = document.createElement("img");
      img.src = c.portrait; /* già validato data:image in ValidateList */
      img.alt = "";
      face.appendChild(img);
    } else {
      face.textContent = c.initial;
      if (c.color) face.style.background = c.color;
    }
    var name = document.createElement("strong");
    name.textContent = c.name;
    var meta = document.createElement("small");
    meta.textContent = (c.cls ? c.cls + " · " : "") +
      "Livello " + c.level;
    var badge = document.createElement("span");
    badge.className = "v22-charpick-badge";
    badge.textContent = isPending ? "In attesa del DM"
      : requested ? "Già richiesto"
      : st.busyCharId === c.id ? "Invio…"
      : st.mode === "libera" ? "Scegli" : "Richiedi";
    btn.appendChild(face);
    btn.appendChild(name);
    btn.appendChild(meta);
    btn.appendChild(badge);
    if (!isPending)
      btn.addEventListener("click", function () {
        v22CharPickJoinSend(c.id);
      });
    grid.appendChild(btn);
  });
  card.appendChild(grid);
  if (st.pending) {
    var cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "btn v22-charpick-cancel";
    cancel.textContent = "Annulla richiesta e scegli un altro";
    cancel.addEventListener("click", v22CharPickJoinCancel);
    card.appendChild(cancel);
  }
  var wait = document.createElement("p");
  wait.className = "v22-charpick-wait";
  wait.textContent = "Intanto puoi guardare la mappa: la scelta non " +
    "blocca la sessione.";
  card.appendChild(wait);
  panel.appendChild(card);
}

/* Export per i test Node (in browser è inerte). */
if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    V22_CHARPICK_MODES: V22_CHARPICK_MODES,
    V22_CHARPICK_DEFAULT_MODE: V22_CHARPICK_DEFAULT_MODE,
    v22CharPickModeNorm: v22CharPickModeNorm,
    v22CharPickInitial: v22CharPickInitial,
    v22CharPickVetrinaItem: v22CharPickVetrinaItem,
    v22CharPickTaken: v22CharPickTaken,
    v22CharPickAvailable: v22CharPickAvailable,
    v22CharPickListKey: v22CharPickListKey,
    v22CharPickValidateMsg: v22CharPickValidateMsg,
    v22CharPickRateOk: v22CharPickRateOk,
    v22CharPickDecide: v22CharPickDecide,
    v22CharPickApproveDecide: v22CharPickApproveDecide,
    v22CharPickAssignEffects: v22CharPickAssignEffects,
    v22CharPickCarryOver: v22CharPickCarryOver,
    v22CharPickValidateList: v22CharPickValidateList,
    v22CharPickValidateAck: v22CharPickValidateAck
  };
}

/* ---------- lato DM ---------- */
var dmSession = {
  active: false, starting: false, code: "", peer: null,
  players: {},      /* connId -> {conn, name, clientId, since, lastSeen,
                                   msgTimes, lastRollAt, lastImageKey} */
  blocked: {},      /* clientId espulsi: non rientrano in questa sessione */
  seq: 0, lastFp: null, lastSnap: null,
  moveLock: false, moveLimit: 0, /* 2.0: pedine dei giocatori */
  charPickMode: null, charPickRev: 0, /* 3.0.0 modulo L: scelta personaggio */
  broadcastTimer: null, heartbeatTimer: null, startRetries: 0,
  gen: 0 /* generazione: invalida avvii superati */
};
function sessionStatus(msg, kind){
  var el = $("#sessionStatus");
  if(el){
    el.textContent = msg || "";
    el.className = "session-status" + (kind ? " " + kind : "");
  }
  if(msg && kind === "err" && typeof showGlobalToast === "function")
    showGlobalToast(msg, true);
}
function sessionPlayerList(){
  return Object.keys(dmSession.players).map(function(k){
    return dmSession.players[k];
  }).filter(function(p){ return p.hello; });
}
/* 2.1.0: la sessione vive in UNA finestra; le altre (mappa staccata
   inclusa) vedono contatore e codice e non ne avviano una seconda.
   Stato leggero in localStorage con battito della finestra proprietaria. */
var SESSION_STATUS_KEY = "braciere-sessione-stato-v1";
var sessionWindowId = "s" + Math.random().toString(36).slice(2) +
  Date.now().toString(36);
var sessionOwnedHere = false;
var sessionRemoteSig = "";
function publishSessionStatus(){
  try{
    if(dmSession.active || dmSession.starting){
      sessionOwnedHere = true;
      window.localStorage.setItem(SESSION_STATUS_KEY, JSON.stringify({
        owner: sessionWindowId, active: !!dmSession.active,
        code: dmSession.code || "",
        count: sessionPlayerList().length, ts: Date.now()
      }));
    }else if(sessionOwnedHere){
      sessionOwnedHere = false;
      var cur = null;
      try{ cur = JSON.parse(window.localStorage.getItem(SESSION_STATUS_KEY) || "null"); }catch(e){}
      if(cur && cur.owner === sessionWindowId)
        window.localStorage.removeItem(SESSION_STATUS_KEY);
    }
  }catch(e){}
}
function remoteSessionStatus(){
  try{
    var st = JSON.parse(window.localStorage.getItem(SESSION_STATUS_KEY) || "null");
    if(!st || st.owner === sessionWindowId || !st.active) return null;
    if(Date.now() - (st.ts || 0) > 180000) return null; /* finestra chiusa o timer in background */
    return st;
  }catch(e){ return null; }
}
function renderDmSession(){
  var off = $("#sessionOff"), on = $("#sessionOn");
  if(!off || !on) return;
  off.hidden = dmSession.active || dmSession.starting;
  on.hidden = !dmSession.active;
  if(dmSession.active){
    $("#sessionCode").textContent = sessionFormatCode(dmSession.code);
    var hint = $("#sessionHint");
    if(hint) hint.textContent =
      "I giocatori aprono la pagina Sessione (braciere/sessione/) e " +
      "inseriscono il codice, oppure aprono il link #join=" +
      sessionFormatCode(dmSession.code) + " per trovarlo già inserito.";
  }
  var list = sessionPlayerList();
  publishSessionStatus();
  var remote = dmSession.active ? null : remoteSessionStatus();
  var shownCount = dmSession.active ? list.length
    : remote ? (remote.count || 0) : 0;
  var jumpCount = $("#sessionJumpCount");
  if(jumpCount){
    jumpCount.hidden = !(dmSession.active || remote);
    jumpCount.textContent = (dmSession.active || remote)
      ? " · " + shownCount + (shownCount === 1 ? " collegato" : " collegati")
      : "";
  }
  var remoteNote = $("#sessionRemoteNote");
  if(remoteNote){
    remoteNote.hidden = !remote;
    if(remote) remoteNote.textContent =
      "Sessione già attiva in un'altra finestra di Braciere" +
      (remote.code ? " (codice " + sessionFormatCode(remote.code) + ")" : "") +
      ": " + shownCount + (shownCount === 1 ? " giocatore collegato" : " giocatori collegati") +
      ". Gestiscila da quella finestra; qui non ne parte una seconda.";
  }
  var startBtn = $("#sessionStartBtn");
  if(startBtn) startBtn.disabled = !!remote;
  $("#sessionCount").textContent = String(shownCount);
  $("#sessionNone").hidden = list.length > 0;
  $("#sessionPlayers").innerHTML = list.map(function(p){
    var since = new Date(p.since).toLocaleTimeString("it-IT",
      { hour: "2-digit", minute: "2-digit" });
    var opts = '<option value="">Nessun personaggio</option>' +
      (state.characters || []).map(function(c){
        return '<option value="' + esc(c.id) + '"' +
          (p.charId === c.id ? " selected" : "") + '>' + esc(c.name) + '</option>';
      }).join("");
    return '<li><span class="who">' + esc(p.name) +
      ' <small>dal ' + since + '</small>' +
      (p.charPickPending && !p.charId
        ? ' <small>· vuole un personaggio (vedi richieste)</small>' : '') +
      '</span>' +
      '<span class="session-assign">' +
      '<select data-assign="' + esc(p.connId) + '" aria-label="Personaggio di ' +
      esc(p.name) + '">' + opts + '</select>' +
      '<button type="button" class="btn small" data-lock="' + esc(p.connId) +
      '" aria-pressed="' + (p.locked ? "true" : "false") + '">' +
      (p.locked ? "Sblocca pedina" : "Blocca pedina") + '</button>' +
      '<button type="button" class="btn small danger" data-kick="' +
      esc(p.connId) + '">Espelli</button></span></li>';
  }).join("");
  /* 3.0.0 L: modalità scelta personaggio + richieste da confermare */
  if(typeof v22CharPickRenderModeControl === "function"){
    v22CharPickRenderModeControl($("#v22CharPickMode"),
      v22CharPickDmMode(), function(mode){
        v22CharPickDmSetMode(mode);
        showGlobalToast(mode === "dm"
          ? "Personaggi assegnati dal DM: i giocatori aspettano te."
          : mode === "libera"
            ? "Scelta libera attiva: chi entra sceglie e parte subito."
            : "Scelta con approvazione attiva: confermi tu le richieste.");
      });
    v22CharPickRenderDmRequests($("#v22CharPickRequests"),
      v22CharPickDmRequests(), {
        onApprove: v22CharPickDmApprove,
        onDeny: v22CharPickDmDeny
      });
  }
}
function sessionBufferedAmount(player){
  try{
    var dc = player.conn && player.conn.dataChannel;
    return dc && typeof dc.bufferedAmount === "number"
      ? dc.bufferedAmount : 0;
  }catch(e){ return 0; }
}
function sessionSend(player, msg){
  try{
    if(!player.conn || !player.conn.open) return;
    /* 2.1.0 backpressure: su rete mobile lenta uno snapshot pesante
       in coda blocca tutto il resto (tiri, ping, movimenti). Se il
       canale è già carico, lo snapshot si salta e si rimanda
       l'ultimo stato quando il canale si svuota. */
    if(msg && msg.t === "snapshot" &&
       sessionBufferedAmount(player) > 512 * 1024){
      player.snapPending = true;
      sessionSchedulePendingFlush();
      return;
    }
    player.conn.send(msg);
    if(msg && msg.t === "snapshot" && player._pendingImageKey != null){
      player.lastImageKey = player._pendingImageKey;
      player._pendingImageKey = null;
    }
  }catch(e){ /* la chiusura verrà rilevata da heartbeat/close */ }
}
var sessionPendingTimer = null;
function sessionSchedulePendingFlush(){
  if(sessionPendingTimer) return;
  sessionPendingTimer = setTimeout(function(){
    sessionPendingTimer = null;
    sessionFlushPendingSnapshots();
  }, 800);
}
function sessionFlushPendingSnapshots(){
  if(!dmSession.active || !dmSession.lastSnap) return;
  var stillPending = false;
  sessionPlayerList().forEach(function(p){
    if(!p.snapPending) return;
    if(sessionBufferedAmount(p) > 256 * 1024){
      stillPending = true;
      return;
    }
    p.snapPending = false;
    sessionSendSnapshotTo(p);
  });
  if(stillPending) sessionSchedulePendingFlush();
}
/* Snapshot di rete per un giocatore: immagine mappa solo quando cambia
   (il giocatore riusa l'ultima ricevuta), ritratti tagliati se il
   pacchetto è enorme. Il contenuto resta quello sanificato. */
function sessionNetSnapshot(player, snap){
  var net = snap;
  var image = snap.map && snap.map.image ? snap.map.image : "";
  var imageKey = image ? image.length + ":" + image.slice(-32) : "";
  var omitImage = image && player.lastImageKey === imageKey;
  var approx = 0;
  try{ approx = JSON.stringify(snap).length; }catch(e){ approx = 0; }
  if(omitImage || approx > 600000){
    net = deepClone(snap);
    if(omitImage){
      net.map.image = "";
      net.map.imageOmittedNet = true;
    }
    /* rete mobile: ritratti e immagini handout sono la prima cosa
       a saltare quando il pacchetto pesa, il gioco resta uguale */
    if(approx > 600000)
      net.tokens.forEach(function(t){ t.portrait = ""; });
    if(approx > 1500000 && Array.isArray(net.handouts))
      net.handouts.forEach(function(h){ h.image = ""; });
  }
  /* la chiave si registra solo a invio riuscito (sessionSend):
     se lo snapshot viene scartato per backpressure, al flush
     l'immagine nuova deve viaggiare, non risultare già ricevuta */
  player._pendingImageKey = image ? imageKey : "";
  return net;
}
/* 2.0: pacchetto personale del giocatore: personaggio assegnato,
   permesso di movimento e scheda propria in sola lettura. Mai schede
   altrui, note, spilli o HP esatti dei mostri. */
function sessionPersonalize(player, snap){
  var out = snap;
  var c = player.charId ? (state.characters || []).filter(function(x){
    return x.id === player.charId; })[0] : null;
  var you = c ? {
    charId: c.id, name: c.name,
    canMove: !dmSession.moveLock && !player.locked,
    sheet: {
      name: c.name, cls: c.cls || "", level: c.level || 1,
      subclass: c.subclass || "", background: c.background || "",
      feat: c.feat || "",
      hp: c.hp, hpMax: c.hpMax, ac: c.ac, speed: c.speed,
      stats: c.stats || {}, conditions: (c.conditions || []).slice(),
      conc: c.conc || "",
      attackName: (c.attack || {}).name || "",
      attackBonus: (c.attack || {}).bonus,
      attackDamage: (c.attack || {}).damage || "",
      gold: c.gold || 0,
      inventory: (c.inventory || []).slice(0, 40),
      spells: (c.spells || []).filter(function(sp){ return sp.prepared; })
        .slice(0, 40).map(function(sp){
          return { name: sp.name, level: sp.level, formula: sp.formula };
        }),
      spellSlots: (c.spellSlots || []).map(function(sl){
        return { max: sl.max, used: sl.used };
      })
    }
  } : null;
  out = deepClone(snap);
  out.you = you;
  return out;
}
function sessionBroadcastSnapshot(snap, fp){
  if(!dmSession.active) return;
  if(fp !== null && fp === dmSession.lastFp && dmSession.lastSnap) return;
  dmSession.lastFp = fp;
  dmSession.lastSnap = snap;
  /* coalescing: raffiche di modifiche (drag, pennellate) = un invio */
  if(dmSession.broadcastTimer) return;
  dmSession.broadcastTimer = setTimeout(function(){
    dmSession.broadcastTimer = null;
    if(!dmSession.active || !dmSession.lastSnap) return;
    dmSession.seq++;
    sessionPlayerList().forEach(function(p){
      sessionSend(p, { v: SESSION_PROTO, t: "snapshot",
        seq: dmSession.seq,
        snap: sessionNetSnapshot(p, sessionPersonalize(p, dmSession.lastSnap)) });
    });
  }, 50);
}
function sessionSendSnapshotTo(player){
  var snap = dmSession.lastSnap;
  if(!snap){
    try{ snap = buildPlayerSnapshot(); }catch(e){ return; }
    dmSession.lastSnap = snap;
    dmSession.lastFp = snapshotFingerprint(snap);
  }
  dmSession.seq++;
  sessionSend(player, { v: SESSION_PROTO, t: "snapshot",
    seq: dmSession.seq, snap: sessionNetSnapshot(player, sessionPersonalize(player, snap)) });
}
/* Tiro chiesto da un giocatore: validato ed estratto dal DM. */
function sessionHandleRoll(player, msg){
  var now = Date.now();
  var reject = function(text){
    sessionSend(player, { v: SESSION_PROTO, t: "roll-ack",
      ok: false, msg: text });
  };
  if(now - player.lastRollAt < 2000){
    reject("Un attimo: un tiro ogni due secondi.");
    return;
  }
  var formula = typeof msg.formula === "string"
    ? msg.formula.trim().slice(0, 40) : "";
  /* nome del tiro del giocatore: validato dal DM (pulito, max 80,
     niente caratteri di controllo o markup) */
  var rollName = cleanRollName(msg.name);
  var terms = parseFormula(formula);
  if(!terms){
    reject("Formula non valida. Esempi: 1d20+5, 2d6+3, 4d6kh3.");
    return;
  }
  var dice = 0, bad = false;
  terms.forEach(function(t){
    if(t.sides){
      dice += t.n;
      if(t.sides > 100) bad = true;
    }else if(Math.abs(t.flat) > 999) bad = true;
  });
  if(bad || dice < 1 || dice > 20){
    reject("Tiro troppo grande: al massimo 20 dadi, fino a d100.");
    return;
  }
  player.lastRollAt = now;
  /* vantaggio/svantaggio del DM non si applica ai tiri dei giocatori */
  var savedAdv = state.adv;
  var built = null;
  try{
    state.adv = "normale";
    var plan = planRoll(formula,
      player.name + " — " + (rollName || formula));
    if(plan){
      var values = plan.logical.map(function(d){ return rollDie(d.sides); });
      built = entryFromValues(plan, values);
    }
  }catch(e){ built = null; }
  state.adv = savedAdv;
  if(!built){ reject("Formula non valida."); return; }
  built.entry.name = rollName;
  built.entry.important = false;
  state.history.unshift(built.entry);
  state.history = state.history.slice(0, 60);
  save();
  if(typeof renderHistory === "function") renderHistory();
  var lr = $("#lastRoll");
  if(lr){
    lr.hidden = false;
    $("#lastRollN").textContent = built.entry.total;
    $("#lastRollL").textContent = rollName || built.entry.label;
  }
  showGlobalToast("Tiro di " + player.name +
    (rollName ? " «" + rollName + "»" : "") + ": " + built.entry.total +
    " (" + built.entry.formula + " · " + built.entry.detail + ")");
  sessionSend(player, { v: SESSION_PROTO, t: "roll-ack", ok: true,
    total: built.entry.total, formula: built.entry.formula,
    name: rollName });
  /* save() pubblica lo snapshot: il tiro compare a tutti */
  dmSession.lastFp = null;
  publishPlayerSnapshot(true);
}
/* 2.0: il giocatore muove SOLO la pedina assegnata dal DM.
   Validazione: assegnazione, blocchi, limiti mappa, frequenza,
   distanza massima per mossa se il DM l'ha impostata. */
function sessionHandleMove(player, data){
  var now = Date.now();
  /* il rilascio finale non si perde mai per il rate limit */
  if(!data.final && now - (player.lastMoveAt || 0) < 70) return;
  player.lastMoveAt = now;
  var reject = function(text){
    sessionSend(player, { v: SESSION_PROTO, t: "move-ack",
      ok: false, msg: text });
  };
  if(dmSession.moveLock || player.locked){
    reject("Il DM ha bloccato il movimento delle pedine.");
    return;
  }
  var c = player.charId ? (state.characters || []).filter(function(x){
    return x.id === player.charId; })[0] : null;
  if(!c || !c.token){
    reject("Nessun personaggio assegnato: chiedi al DM di assegnartelo.");
    return;
  }
  var x = +data.x, y = +data.y;
  if(!isFinite(x) || !isFinite(y)) return;
  var map = state.map || {};
  var w = map.w || WORLD.w, h = map.h || WORLD.h;
  x = clamp(x, 24, Math.max(24, w - 24));
  y = clamp(y, 24, Math.max(24, h - 24));
  /* 2.1.0: ancora all'inizio della mossa. Prima il limite si
     misurava dalla posizione già aggiornata dalle mosse intermedie
     (distanza ~0): aggirabile a piccoli passi. */
  if(!player.moveAnchor || player.moveAnchor.charId !== c.id ||
     now - player.moveAnchor.at > 15000)
    player.moveAnchor = { charId: c.id, x: c.token.x, y: c.token.y, at: now };
  if(dmSession.moveLimit > 0){
    var gs = (state.grid && state.grid.size) || 50;
    var maxDist = dmSession.moveLimit * gs;
    var dist = Math.hypot(x - player.moveAnchor.x, y - player.moveAnchor.y);
    if(dist > maxDist + .01){
      if(data.final){
        c.token.x = player.moveAnchor.x; c.token.y = player.moveAnchor.y;
        player.moveAnchor = null;
        reject("Troppo lontano: al massimo " + dmSession.moveLimit +
          " quadretti per mossa. Pedina riportata al punto di partenza.");
        if(typeof positionTokens === "function") positionTokens();
        dmSession.lastFp = null;
        publishPlayerSnapshot(true);
        return;
      }
      /* intermedio oltre il limite: fermala sul cerchio massimo */
      var k = maxDist / dist;
      x = player.moveAnchor.x + (x - player.moveAnchor.x) * k;
      y = player.moveAnchor.y + (y - player.moveAnchor.y) * k;
    }
  }
  c.token.x = x; c.token.y = y;
  /* il DM vede la pedina muoversi anche prima del rilascio */
  if(typeof positionTokens === "function") positionTokens();
  if(data.final){
    player.moveAnchor = null;
    save();
    if(typeof renderTokens === "function") renderTokens();
    sessionSend(player, { v: SESSION_PROTO, t: "move-ack", ok: true });
  }
  dmSession.lastFp = null;
  publishPlayerSnapshot(!!data.final);
}
function sessionHandlePlayerData(player, data){
  var now = Date.now();
  /* limiti dimensione/frequenza: un giocatore ostile o guasto non deve
     poter sommergere il tavolo del DM */
  var size = 0;
  try{ size = JSON.stringify(data).length; }catch(e){ return; }
  if(!data || typeof data !== "object" || size > 4096) return;
  player.msgTimes = player.msgTimes.filter(function(t){ return now - t < 10000; });
  if(player.msgTimes.length >= 40){
    sessionSend(player, { v: SESSION_PROTO, t: "reject",
      reason: "troppi-messaggi" });
    try{ player.conn.close(); }catch(e){}
    return;
  }
  player.msgTimes.push(now);
  player.lastSeen = now;
  if(data.v !== SESSION_PROTO || typeof data.t !== "string") return;
  if(!player.hello){
    if(data.t !== "hello") return;
    var code = sessionNormalizeCode(data.code);
    var clientId = typeof data.clientId === "string"
      ? data.clientId.slice(0, 64) : "";
    if(code !== dmSession.code || !clientId){
      sessionSend(player, { v: SESSION_PROTO, t: "reject",
        reason: "codice" });
      setTimeout(function(){ try{ player.conn.close(); }catch(e){} }, 300);
      return;
    }
    if(dmSession.blocked[clientId]){
      sessionSend(player, { v: SESSION_PROTO, t: "kicked" });
      setTimeout(function(){ try{ player.conn.close(); }catch(e){} }, 300);
      return;
    }
    /* riconnessione dello stesso dispositivo: sostituisce la vecchia */
    Object.keys(dmSession.players).forEach(function(k){
      var other = dmSession.players[k];
      if(other !== player && other.clientId === clientId){
        if(typeof v22CharPickCarryOver === "function")
          v22CharPickCarryOver(other, player);
        try{ other.conn.close(); }catch(e){}
        delete dmSession.players[k];
      }
    });
    if(sessionPlayerList().length >= SESSION_MAX_PLAYERS){
      sessionSend(player, { v: SESSION_PROTO, t: "reject",
        reason: "pieno" });
      setTimeout(function(){ try{ player.conn.close(); }catch(e){} }, 300);
      return;
    }
    player.hello = true;
    if(player.helloTimer){ clearTimeout(player.helloTimer); player.helloTimer = null; }
    sessionDiagLog("DM", "Hello ricevuto: giocatore «" +
      (sliceText(String(data.name || "").trim(), 40) || "Giocatore") +
      "» ammesso, invio benvenuto + snapshot.");
    player.clientId = clientId;
    player.name = sliceText(String(data.name || "").trim(), 40) || "Giocatore";
    player.since = now;
    sessionSend(player, { v: SESSION_PROTO, t: "welcome",
      campaign: state.campaignName || "Campagna" });
    sessionSendSnapshotTo(player);
    if(typeof v22CharPickDmSendList === "function")
      v22CharPickDmSendList(player, true);
    /* un personaggio si è liberato/occupato: riallinea le vetrine */
    if(typeof v22CharPickDmBroadcastLists === "function")
      v22CharPickDmBroadcastLists();
    renderDmSession();
    showGlobalToast(player.name + " si è collegato alla sessione giocatori.");
    return;
  }
  if(data.t === "ping"){
    sessionSend(player, { v: SESSION_PROTO, t: "pong", ts: data.ts });
  }else if(data.t === "roll"){
    sessionHandleRoll(player, data);
  }else if(data.t === "move"){
    sessionHandleMove(player, data);
  }else if(data.t === "map-ping" && typeof v22DmHandleMapPing === "function"){
    v22DmHandleMapPing(player, data);
  }else if((data.t === "char-pick" || data.t === "char-pick-cancel") &&
           typeof v22CharPickDmHandle === "function"){
    v22CharPickDmHandle(player, data);
  }
  /* qualsiasi altro messaggio viene ignorato: sola lettura */
}
function sessionDropPlayer(connId, silent){
  var player = dmSession.players[connId];
  if(!player) return;
  delete dmSession.players[connId];
  sessionDiagLog("DM", player.hello
    ? "Giocatore «" + player.name + "» scollegato."
    : "Tentativo giocatore chiuso prima dell'hello (canale mai aperto o hello mai arrivato).");
  if(player.hello && !silent)
    showGlobalToast(player.name + " si è scollegato dalla sessione giocatori.");
  if(typeof v22CharPickDmAfterDrop === "function")
    v22CharPickDmAfterDrop();
  renderDmSession();
}
function startDmSession(code, mode){
  if(dmSession.active || dmSession.starting) return;
  if(remoteSessionStatus()){
    sessionStatus("Sessione già attiva in un'altra finestra di Braciere: " +
      "gestiscila da lì, qui non ne parte una seconda.", "err");
    renderDmSession();
    return;
  }
  if(!sessionPeerAvailable()){
    sessionStatus(sessionNoWebRtcMessage(), "err");
    return;
  }
  mode = (typeof mode === "number") ? mode : 0;
  dmSession.mode = mode;
  dmSession.starting = true;
  if(!code){ dmSession.startRetries = 0; sessionDiagReset("DM"); }
  dmSession.code = code || sessionRandomCode();
  dmSession.blocked = {};
  dmSession.lastFp = null;
  dmSession.lastSnap = null;
  var gen = ++dmSession.gen;
  renderDmSession();
  sessionStatus("Avvio sessione (strategia " + SESSION_ICE_MODES[mode] +
    "): contatto il servizio di collegamento…");
  sessionDiagLog("DM", "Avvio sessione, strategia ICE «" +
    SESSION_ICE_MODES[mode] + "».");
  Promise.all([sessionPeerId(dmSession.code),
               sessionPeerOptions(mode, "DM")])
  .then(function(res){
    if(!dmSession.starting || gen !== dmSession.gen) return;
    var peerId = res[0], options = res[1];
    sessionDiagLog("DM", "Id di incontro " + peerId.slice(0, 18) +
      "… (derivato dal codice, uguale su ogni dispositivo).");
    var peer;
    try{ peer = new window.Peer(peerId, options); }
    catch(e){
      dmSession.starting = false;
      sessionDiagLog("DM", "Creazione Peer fallita: " + e.message);
      sessionStatus("Sessione non avviata: " + e.message, "err");
      renderDmSession();
      return;
    }
    dmSession.peer = peer;
    var opened = false;
    /* fase broker: 10 secondi, poi si cambia strategia */
    var brokerTimer = setTimeout(function(){
      if(opened || gen !== dmSession.gen || !dmSession.starting) return;
      sessionDiagLog("DM", "Timeout broker (10s): il servizio di " +
        "incontro non ha confermato la registrazione.");
      try{ peer.destroy(); }catch(e){}
      if(dmSession.peer === peer) dmSession.peer = null;
      dmSession.starting = false;
      sessionDmRetryOrFail(gen, mode,
        "il servizio di collegamento non risponde");
    }, 10000);
    peer.on("open", function(){
      opened = true;
      clearTimeout(brokerTimer);
      if(gen !== dmSession.gen) return;
      dmSession.starting = false;
      dmSession.active = true;
      dmSession.startRetries = 0;
      renderDmSession();
      sessionDiagLog("DM", "Registrato sul broker: in attesa dei " +
        "giocatori (strategia «" + SESSION_ICE_MODES[mode] + "»).");
      sessionStatus("Sessione attiva: manda il codice al gruppo. " +
        "Tieni aperta questa finestra finché giocate.", "ok");
      try{ publishPlayerSnapshot(true); }catch(e){}
    });
    peer.on("connection", function(conn){
      var player = {
        conn: conn, connId: conn.connectionId || uid(),
        hello: false, name: "", clientId: "", since: Date.now(),
        lastSeen: Date.now(), msgTimes: [], lastRollAt: 0,
        lastImageKey: "", charId: "", locked: false, lastMoveAt: 0,
        helloTimer: null, snapPending: false
      };
      dmSession.players[player.connId] = player;
      sessionDiagLog("DM", "Tentativo di un giocatore ricevuto dal " +
        "broker: negozio la strada di rete (ICE)…");
      sessionWatchIce(conn, "DM", "Giocatore");
      /* 2.1.0: l'hello si aspetta 30s da quando il CANALE è aperto,
         non dall'offerta: con NAT lento/CGNAT la negoziazione ICE
         può prendere parecchi secondi e prima chiudevamo noi. */
      conn.on("open", function(){
        sessionDiagLog("DM", "Canale dati aperto col giocatore: " +
          "aspetto l'hello (max 30s).");
        player.helloTimer = setTimeout(function(){
          if(dmSession.players[player.connId] === player && !player.hello){
            sessionDiagLog("DM", "Hello mai arrivato entro 30s dal " +
              "canale aperto: chiudo questo tentativo.");
            try{ conn.close(); }catch(e){}
            sessionDropPlayer(player.connId, true);
          }
        }, 30000);
      });
      /* canale mai aperto entro 45s: tentativo morto, libera posto */
      setTimeout(function(){
        if(dmSession.players[player.connId] === player &&
           !player.hello && !conn.open){
          sessionDiagLog("DM", "Canale mai aperto entro 45s " +
            "(ICE non è riuscito): chiudo il tentativo.");
          try{ conn.close(); }catch(e){}
          sessionDropPlayer(player.connId, true);
        }
      }, 45000);
      conn.on("data", function(data){
        try{ sessionHandlePlayerData(player, data); }
        catch(e){ /* messaggio malformato: ignorato, mai un crash del DM */ }
      });
      conn.on("close", function(){ sessionDropPlayer(player.connId); });
      conn.on("error", function(err){
        sessionDiagLog("DM", "Errore canale giocatore: " +
          (err && err.type ? err.type : "rete") + ".");
        sessionDropPlayer(player.connId, true);
      });
    });
    peer.on("disconnected", function(){
      if(!dmSession.active) return;
      sessionDiagLog("DM", "Broker scollegato: riconnetto (i " +
        "giocatori già dentro restano collegati).");
      sessionStatus("Collegamento al servizio di incontro perso: " +
        "riprovo da solo. I giocatori già collegati restano connessi.", "err");
      try{ peer.reconnect(); }catch(e){}
    });
    peer.on("error", function(err){
      var type = err && err.type ? err.type : "";
      sessionDiagLog("DM", "Errore Peer: " + (type || "sconosciuto") +
        (err && err.message ? " — " + String(err.message).slice(0, 120) : "") + ".");
      if(type === "unavailable-id" && dmSession.starting){
        /* codice ancora registrato (sessione precedente non scaduta):
           riprova qualche volta, poi chiedi un nuovo codice */
        clearTimeout(brokerTimer);
        if(dmSession.startRetries < 3){
          dmSession.startRetries++;
          try{ peer.destroy(); }catch(e){}
          dmSession.peer = null;
          dmSession.starting = false;
          var retryCode = dmSession.code;
          setTimeout(function(){
            if(gen === dmSession.gen) startDmSession(retryCode, mode);
          }, 2500);
          sessionStatus("Il codice risulta ancora occupato: riprovo…");
          return;
        }
        dmSession.starting = false;
        dmSession.active = false;
        sessionStatus("Questo codice è ancora occupato da una sessione " +
          "precedente: rigenera il codice e riprova.", "err");
        renderDmSession();
        return;
      }
      if(type === "peer-unavailable") return; /* un giocatore è sparito */
      if(dmSession.starting){
        clearTimeout(brokerTimer);
        try{ peer.destroy(); }catch(e){}
        if(dmSession.peer === peer) dmSession.peer = null;
        dmSession.starting = false;
        sessionDmRetryOrFail(gen, mode,
          "non riesco a raggiungere il servizio di collegamento");
      }else if(dmSession.active){
        sessionStatus("Problema di collegamento della sessione (" +
          (type || "rete") + "): i giocatori potrebbero dover " +
          "riconnettersi. Se persiste, chiudi e riavvia la sessione.", "err");
      }
    });
    if(!dmSession.heartbeatTimer){
      dmSession.heartbeatTimer = setInterval(function(){
        if(!dmSession.active) return;
        var now = Date.now();
        Object.keys(dmSession.players).forEach(function(k){
          var p = dmSession.players[k];
          if(p.hello && now - p.lastSeen > 45000){
            try{ p.conn.close(); }catch(e){}
            sessionDropPlayer(k);
          }
        });
        sessionFlushPendingSnapshots();
      }, 10000);
    }
  });
}
/* Avvio DM fallito: riprova cambiando strategia ICE, poi errore
   preciso con rimando alla diagnostica copiabile. */
function sessionDmRetryOrFail(gen, mode, why){
  if(gen !== dmSession.gen) return;
  if(mode < 2){
    var next = mode + 1;
    sessionDiagLog("DM", "Riprovo con strategia «" +
      SESSION_ICE_MODES[next] + "»…");
    sessionStatus("Avvio non riuscito (" + why + "): riprovo con " +
      "strategia «" + SESSION_ICE_MODES[next] + "»…");
    var code = dmSession.code;
    setTimeout(function(){
      if(gen === dmSession.gen) startDmSession(code, next);
    }, 1500);
    return;
  }
  sessionDiagLog("DM", "Avvio fallito con tutte le strategie: " + why + ".");
  sessionStatus("Sessione non avviata: " + why + " (serve internet). " +
    "Controlla la connessione, apri «Diagnostica collegamento» qui " +
    "sotto e copia il log se ti serve aiuto.", "err");
  renderDmSession();
}
function stopDmSession(reason, keepCode){
  var wasActive = dmSession.active || dmSession.starting;
  dmSession.gen++; /* invalida avvii/retry in volo */
  if(dmSession.broadcastTimer){
    clearTimeout(dmSession.broadcastTimer);
    dmSession.broadcastTimer = null;
  }
  sessionPlayerList().forEach(function(p){
    sessionSend(p, { v: SESSION_PROTO, t: "closed", reason: reason || "" });
  });
  Object.keys(dmSession.players).forEach(function(k){
    try{ dmSession.players[k].conn.close(); }catch(e){}
  });
  dmSession.players = {};
  if(dmSession.peer){
    try{ dmSession.peer.destroy(); }catch(e){}
    dmSession.peer = null;
  }
  dmSession.active = false;
  dmSession.starting = false;
  dmSession.lastFp = null;
  dmSession.lastSnap = null;
  if(!keepCode) dmSession.code = "";
  renderDmSession();
  if(wasActive && !keepCode)
    sessionStatus("Sessione chiusa: i giocatori sono stati scollegati.");
}
function kickPlayer(connId){
  var player = dmSession.players[connId];
  if(!player) return;
  if(player.clientId) dmSession.blocked[player.clientId] = true;
  sessionSend(player, { v: SESSION_PROTO, t: "kicked" });
  var name = player.name;
  setTimeout(function(){ try{ player.conn.close(); }catch(e){} }, 300);
  sessionDropPlayer(connId, true);
  showGlobalToast(name + " è stato espulso dalla sessione giocatori.");
}
function initDmSessionUI(){
  var startBtn = $("#sessionStartBtn");
  if(!startBtn) return;
  var diagCopy = $("#sessionDiagCopy");
  if(diagCopy) diagCopy.addEventListener("click", sessionDiagCopy);
  sessionBindTurnUI("#turnEndpointInput", "#turnEndpointSave",
                    "#turnEndpointNote");
  sessionDiagRender();
  startBtn.addEventListener("click", function(){ startDmSession(); });
  $("#sessionStopBtn").addEventListener("click", function(){
    confirmDialog("Chiudere la sessione giocatori?",
      "Tutti i giocatori collegati verranno scollegati e il codice " +
      "smetterà di funzionare.",
      "Chiudi sessione").then(function(ok){ if(ok) stopDmSession(); });
  });
  $("#sessionRegenBtn").addEventListener("click", function(){
    confirmDialog("Rigenerare il codice?",
      "I giocatori collegati verranno scollegati e dovranno rientrare " +
      "con il nuovo codice. Quello vecchio smette subito di " +
      "funzionare.",
      "Rigenera codice").then(function(ok){
        if(!ok) return;
        stopDmSession("codice-cambiato", true);
        setTimeout(function(){ startDmSession(); }, 600);
      });
  });
  $("#sessionCopyBtn").addEventListener("click", function(){
    var text = sessionFormatCode(dmSession.code);
    var done = function(){
      showGlobalToast("Codice sessione copiato: mandalo al gruppo, " +
        "lo inseriscono nella pagina Sessione di Braciere (braciere/sessione/).");
    };
    var fail = function(){
      showGlobalToast("Copia automatica non riuscita: copia a mano " +
        "il codice " + text + ".", true);
    };
    if(navigator.clipboard && navigator.clipboard.writeText){
      navigator.clipboard.writeText(text).then(done, fail);
    }else{
      try{
        var ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed"; ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.focus(); ta.select();
        var ok = document.execCommand("copy");
        document.body.removeChild(ta);
        if(ok) done(); else fail();
      }catch(e){ fail(); }
    }
  });
  $("#sessionPlayers").addEventListener("click", function(e){
    var btn = e.target.closest ? e.target.closest("[data-kick]") : null;
    if(btn){ kickPlayer(btn.getAttribute("data-kick")); return; }
    var lock = e.target.closest ? e.target.closest("[data-lock]") : null;
    if(lock){
      var p = dmSession.players[lock.getAttribute("data-lock")];
      if(p){
        p.locked = !p.locked;
        renderDmSession();
        dmSession.lastFp = null;
        publishPlayerSnapshot(true);
        showGlobalToast(p.locked
          ? "Pedina di " + p.name + " bloccata."
          : "Pedina di " + p.name + " sbloccata.");
      }
    }
  });
  $("#sessionPlayers").addEventListener("change", function(e){
    var sel = e.target.closest ? e.target.closest("[data-assign]") : null;
    if(!sel) return;
    var p = dmSession.players[sel.getAttribute("data-assign")];
    if(!p) return;
    p.charId = sel.value || "";
    /* un personaggio a un solo giocatore */
    if(p.charId) Object.keys(dmSession.players).forEach(function(k){
      var o = dmSession.players[k];
      if(o !== p && o.charId === p.charId) o.charId = "";
    });
    if(typeof v22CharPickDmAfterManualAssign === "function")
      v22CharPickDmAfterManualAssign(p);
    renderDmSession();
    dmSession.lastFp = null;
    publishPlayerSnapshot(true);
    var c = (state.characters || []).filter(function(x){
      return x.id === p.charId; })[0];
    showGlobalToast(c
      ? p.name + " ora muove " + c.name + " e ne vede la scheda."
      : p.name + " non ha più un personaggio assegnato.");
  });
  var moveLockEl = $("#sessionMoveLock");
  if(moveLockEl) moveLockEl.addEventListener("change", function(){
    dmSession.moveLock = !!moveLockEl.checked;
    dmSession.lastFp = null;
    publishPlayerSnapshot(true);
    showGlobalToast(dmSession.moveLock
      ? "Movimento pedine bloccato per tutti i giocatori."
      : "Movimento pedine sbloccato.");
  });
  var moveLimitEl = $("#sessionMoveLimit");
  if(moveLimitEl) moveLimitEl.addEventListener("change", function(){
    dmSession.moveLimit = parseInt(moveLimitEl.value, 10) || 0;
  });
  /* 2.1.0 fix: da Mappa il pulsante deve rispondere sempre.
     Prima, su desktop, cambiava solo la scheda nel pannello laterale:
     con pannello collassato non si vedeva nulla, e nella finestra
     Mappa staccata setTab/setView sono bloccati per design (pulsante
     morto). Ora: finestra principale -> sezione Archivio intera con
     la card in vista; finestra staccata -> card in overlay sopra la
     mappa (stesso nodo, torna al suo posto alla chiusura). */
  var sessionCardHome = null;
  function closeSessionOverlay(){
    var overlay = $("#sessionOverlay"), card = $("#sessionCard");
    if(!overlay || overlay.hidden) return;
    overlay.hidden = true;
    if(card && sessionCardHome && sessionCardHome.parent)
      sessionCardHome.parent.insertBefore(card, sessionCardHome.next);
    sessionCardHome = null;
    var jumpBtn = $("#sessionJumpBtn");
    if(jumpBtn) jumpBtn.focus();
  }
  function openSessionCard(){
    renderDmSession();
    if(window.__BRACIERE_PANEL_MODE__){
      var overlay = $("#sessionOverlay"), card = $("#sessionCard"),
          slot = $("#sessionOverlaySlot");
      if(overlay && card && slot){
        if(!sessionCardHome)
          sessionCardHome = { parent: card.parentNode, next: card.nextSibling };
        slot.appendChild(card);
        overlay.hidden = false;
        overlay.scrollTop = 0;
        var closeBtn = $("#sessionOverlayClose");
        if(closeBtn) closeBtn.focus();
        return;
      }
    }
    setView("archivio");
    setTimeout(function(){
      var card2 = $("#sessionCard");
      if(card2) card2.scrollIntoView({ block: "start" });
    }, 120);
  }
  window.__braciereOpenSessionCard = openSessionCard;
  var jump = $("#sessionJumpBtn");
  if(jump) jump.addEventListener("click", openSessionCard);
  var overlayClose = $("#sessionOverlayClose");
  if(overlayClose) overlayClose.addEventListener("click", closeSessionOverlay);
  var sessionOverlay = $("#sessionOverlay");
  if(sessionOverlay) sessionOverlay.addEventListener("click", function(e){
    if(e.target === sessionOverlay) closeSessionOverlay();
  });
  document.addEventListener("keydown", function(e){
    if(e.key === "Escape" && sessionOverlay && !sessionOverlay.hidden){
      e.preventDefault(); e.stopPropagation(); closeSessionOverlay();
    }
  }, true);
  /* contatore aggiornato anche nelle finestre che non ospitano la
     sessione: battito del proprietario + ascolto storage */
  window.addEventListener("storage", function(e){
    if(e.key === SESSION_STATUS_KEY) renderDmSession();
  });
  setInterval(function(){
    if(dmSession.active || dmSession.starting){ publishSessionStatus(); return; }
    var remote = remoteSessionStatus();
    var sig = remote ? remote.owner + ":" + remote.count + ":" + remote.code : "";
    if(sig !== sessionRemoteSig){ sessionRemoteSig = sig; renderDmSession(); }
  }, 4000);
  function refreshSessionHeartbeat(){
    if(dmSession.active || dmSession.starting) publishSessionStatus();
  }
  window.addEventListener("focus", refreshSessionHeartbeat);
  document.addEventListener("visibilitychange", function(){
    if(document.visibilityState === "visible") refreshSessionHeartbeat();
  });
  window.addEventListener("beforeunload", function(){
    if(dmSession.active) stopDmSession("dm-chiuso");
  });
  renderDmSession();
}

/* ---------- lato giocatore collegato ---------- */
var joinState = {
  started: false, peer: null, conn: null, code: "", name: "",
  clientId: "", screen: null, welcomed: false, stopped: false,
  attempts: 0, reconnectTimer: null, pingTimer: null,
  lastMsgAt: 0, lastSnap: null, lastSeq: 0, connecting: false,
  offline: false,
  gen: 0 /* generazione: gli eventi di tentativi vecchi si ignorano */
};
function joinStatus(msg, kind){
  var el = $("#joinStatus");
  if(el){
    el.textContent = msg || "";
    el.className = "join-status" + (kind ? " " + kind : "");
  }
}
function joinPill(text, kind){
  var pill = $("[data-conn-pill]");
  if(!pill) return;
  pill.className = "conn-pill" + (kind ? " " + kind : "");
  $("[data-conn-txt]", pill).textContent = text;
}
function joinClientId(){
  try{
    var id = window.localStorage.getItem(SESSION_CLIENT_KEY);
    if(!id){
      id = "g" + Date.now().toString(36) +
        Math.random().toString(36).slice(2, 12);
      window.localStorage.setItem(SESSION_CLIENT_KEY, id);
    }
    return id;
  }catch(e){
    return "g" + Math.random().toString(36).slice(2, 14);
  }
}
function joinShowScreen(){
  $("#joinScreen").hidden = true;
  var root = $("#playerWindow");
  root.hidden = false;
  if(!joinState.screen){
    joinState.screen = buildPlayerScreen(root, {
      closable: false, join: true,
      onRoll: function(formula, name){ joinSendRoll(formula, name); },
      onMove: function(x, y, final){ joinSendMove(x, y, final); },
      onLeave: function(){
        joinStop("Sei uscito dalla sessione. Puoi rientrare con " +
          "nome e codice qui sotto.", false);
      }
    });
    renderPlayerWaiting(joinState.screen);
  }
}
function joinSendRoll(formula, name){
  if(!joinState.conn || !joinState.conn.open || !joinState.welcomed){
    joinPill("Non collegato: tiro non inviato", "off");
    return;
  }
  try{
    joinState.conn.send({ v: SESSION_PROTO, t: "roll",
      formula: String(formula || "").slice(0, 40),
      name: cleanRollName(name) });
    joinPill("Tiro inviato…", "");
  }catch(e){
    joinPill("Tiro non inviato: connessione assente", "off");
  }
}
function joinSendMove(x, y, final){
  if(!joinState.conn || !joinState.conn.open || !joinState.welcomed) return;
  try{
    joinState.conn.send({ v: SESSION_PROTO, t: "move",
      x: Math.round(x), y: Math.round(y), final: !!final });
  }catch(e){}
}
function joinApplySnapshot(msg){
  var snap = msg.snap;
  if(!snap || typeof snap !== "object" || !snap.map) return;
  if(msg.seq && msg.seq < joinState.lastSeq) return;
  if(msg.seq) joinState.lastSeq = msg.seq;
  /* immagine mappa non ritrasmessa: riusa l'ultima ricevuta */
  if(snap.map.imageOmittedNet && joinState.lastSnap &&
     joinState.lastSnap.map && joinState.lastSnap.map.image){
    snap.map.image = joinState.lastSnap.map.image;
    delete snap.map.imageOmittedNet;
  }
  joinState.lastSnap = snap;
  joinShowScreen();
  try{ renderPlayerScreen(joinState.screen, snap); }
  catch(e){ /* resta l'ultimo snapshot buono */ }
  if(typeof v22CharPickJoinSyncSnapshot === "function")
    v22CharPickJoinSyncSnapshot(snap);
}
function joinStop(message, isErr){
  joinState.gen++;
  joinState.stopped = true;
  joinState.welcomed = false;
  clearTimeout(joinState.reconnectTimer);
  clearInterval(joinState.pingTimer);
  if(joinState.conn){ try{ joinState.conn.close(); }catch(e){} }
  if(joinState.peer){ try{ joinState.peer.destroy(); }catch(e){} }
  joinState.conn = null;
  joinState.peer = null;
  joinState.connecting = false;
  if(typeof v22CharPickJoinReset === "function") v22CharPickJoinReset();
  $("#playerWindow").hidden = true;
  $("#joinScreen").hidden = false;
  var btn = $("#joinBtn");
  if(btn) btn.disabled = false;
  joinStatus(message, isErr ? "err" : "");
}
function joinScheduleReconnect(reason){
  if(joinState.stopped) return;
  joinState.welcomed = false;
  joinState.connecting = false;
  clearInterval(joinState.pingTimer);
  if(joinState.offline || navigator.onLine === false){
    joinState.offline = true;
    if(joinState.screen && !$("#playerWindow").hidden)
      joinPill("Offline: in attesa della rete", "off");
    else joinStatus("Sei offline. Riprovo appena torna la connessione " +
      "internet.", "err");
    return;
  }
  joinState.attempts++;
  var delay = Math.min(30000,
    1000 * Math.pow(2, Math.min(joinState.attempts - 1, 5))) +
    Math.floor(Math.random() * 700);
  var secs = Math.max(1, Math.round(delay / 1000));
  var nextMode = SESSION_ICE_MODES[joinState.attempts % 3];
  if(joinState.screen && !$("#playerWindow").hidden){
    joinPill("Collegamento perso: riprovo tra " + secs + " s", "off");
  }else{
    joinStatus(reason + " Riprovo tra " + secs + " secondi " +
      "(strategia «" + nextMode + "»). Dettagli in «Diagnostica " +
      "collegamento» qui sotto.", "err");
  }
  clearTimeout(joinState.reconnectTimer);
  joinState.reconnectTimer = setTimeout(joinConnect, delay);
}
function joinConnect(){
  if(joinState.stopped || joinState.connecting) return;
  if(joinState.offline || navigator.onLine === false){
    joinState.offline = true;
    joinState.connecting = false;
    if(joinState.screen && !$("#playerWindow").hidden)
      joinPill("Offline: in attesa della rete", "off");
    else joinStatus("Connessione internet assente. Riprovo appena torna " +
      "la rete.", "err");
    return;
  }
  if(!sessionPeerAvailable()){
    joinStop(sessionNoWebRtcMessage(), true);
    return;
  }
  joinState.connecting = true;
  var gen = ++joinState.gen;
  /* strategia che cambia a ogni tentativo: normale -> relay
     forzato (CGNAT mobile) -> predefinita PeerJS -> di nuovo… */
  var mode = joinState.attempts % 3;
  joinState.mode = mode;
  /* chiudi il tentativo precedente: niente peer/connessioni zombie
     i cui eventi tardivi disturbino quello nuovo */
  if(joinState.conn){ try{ joinState.conn.close(); }catch(e){} }
  if(joinState.peer){ try{ joinState.peer.destroy(); }catch(e){} }
  joinState.conn = null;
  joinState.peer = null;
  if(joinState.attempts === 0) sessionDiagReset("giocatore");
  sessionDiagLog("giocatore", "Tentativo " + (joinState.attempts + 1) +
    ", strategia ICE «" + SESSION_ICE_MODES[mode] + "».");
  if(!joinState.welcomed)
    joinStatus("Fase 1/4: contatto il servizio di incontro…");
  else joinPill("Riconnessione…", "");
  Promise.all([sessionPeerId(joinState.code),
               sessionPeerOptions(mode, "giocatore")])
  .then(function(res){
    if(joinState.stopped || gen !== joinState.gen) return;
    var dmPeerId = res[0], options = res[1];
    sessionDiagLog("giocatore", "Cerco il DM con id " +
      dmPeerId.slice(0, 18) + "… (derivato dal codice).");
    var peer;
    try{
      peer = new window.Peer(
        "braciere-p-" + Math.random().toString(36).slice(2, 14),
        options);
    }catch(e){
      joinState.connecting = false;
      sessionDiagLog("giocatore", "Creazione Peer fallita: " + e.message);
      joinScheduleReconnect("Collegamento non riuscito.");
      return;
    }
    joinState.peer = peer;
    var settled = false;
    var phase = "broker";
    var timers = [];
    var later = function(fn, ms){
      var t = setTimeout(fn, ms);
      timers.push(t);
      return t;
    };
    var clearTimers = function(){
      timers.forEach(clearTimeout);
      timers = [];
    };
    var fail = function(reason, diagMsg){
      if(settled || gen !== joinState.gen) return;
      settled = true;
      clearTimers();
      sessionDiagLog("giocatore", diagMsg || reason);
      try{ peer.destroy(); }catch(e){}
      if(joinState.peer === peer) joinState.peer = null;
      joinState.conn = null;
      joinState.connecting = false;
      joinScheduleReconnect(reason);
    };
    /* fase 1: registrazione sul broker entro 10s */
    later(function(){
      fail("Il servizio di incontro non risponde: controlla la " +
        "connessione internet (dati mobili o Wi-Fi) e riprova.",
        "Timeout fase broker (10s): nessuna conferma dal servizio " +
        "di incontro.");
    }, 10000);
    peer.on("open", function(){
      if(gen !== joinState.gen || settled) return;
      clearTimers();
      phase = "ice";
      sessionDiagLog("giocatore", "Broker raggiunto: chiamo il DM, " +
        "negozio la strada di rete (ICE, strategia «" +
        SESSION_ICE_MODES[mode] + "»)…");
      if(!joinState.welcomed)
        joinStatus("Fase 2/4: DM cercato, negozio la connessione " +
          "con la sua rete" +
          (mode === 1 ? " tramite relay" : "") + "…");
      var conn = peer.connect(dmPeerId, { reliable: true });
      joinState.conn = conn;
      sessionWatchIce(conn, "giocatore", "DM", function(why){
        if(settled || joinState.welcomed) return;
        fail("Le due reti non si raggiungono con questa strategia " +
          "(NAT/CGNAT): riprovo subito con un'altra" +
          (mode === 0 ? " (relay forzato)" : "") + ".",
          "ICE " + why + ": cambio strategia senza aspettare il timeout.");
      });
      /* fase 2/3: canale dati aperto entro 25s (ICE/NAT) */
      later(function(){
        fail("Il DM è stato trovato ma la connessione diretta non " +
          "si è aperta: le due reti (NAT/CGNAT) si bloccano a " +
          "vicenda. Riprovo con un'altra strategia" +
          (mode === 0 ? " (relay forzato)" : "") + ".",
          "Timeout fase ICE (25s): canale dati mai aperto con " +
          "strategia «" + SESSION_ICE_MODES[mode] + "».");
      }, 25000);
      conn.on("open", function(){
        if(gen !== joinState.gen || settled) return;
        clearTimers();
        phase = "welcome";
        sessionDiagLog("giocatore", "Canale dati aperto: invio " +
          "hello, aspetto il benvenuto del DM (max 10s).");
        if(!joinState.welcomed)
          joinStatus("Fase 3/4: canale aperto, aspetto il benvenuto del DM…");
        try{
          conn.send({ v: SESSION_PROTO, t: "hello",
            name: joinState.name, code: joinState.code,
            clientId: joinState.clientId });
        }catch(e){}
        /* fase 4: welcome entro 10s dall'hello */
        later(function(){
          fail("Canale aperto ma il DM non ha risposto al saluto: " +
            "potrebbe avere una versione diversa di Braciere. " +
            "Chiedigli di aggiornare e riprova.",
            "Timeout fase benvenuto (10s): hello inviato, nessuna " +
            "risposta (versione DM diversa o sessione bloccata).");
        }, 10000);
      });
      conn.on("data", function(data){
        if(gen !== joinState.gen) return;
        if(!data || typeof data !== "object") return;
        joinState.lastMsgAt = Date.now();
        if(data.v !== SESSION_PROTO) return;
        if(data.t === "welcome"){
          settled = true;
          clearTimers();
          joinState.welcomed = true;
          joinState.connecting = false;
          joinState.attempts = 0;
          sessionDiagLog("giocatore", "Benvenuto del DM ricevuto: " +
            "sei dentro (strategia «" + SESSION_ICE_MODES[mode] + "»).");
          joinShowScreen();
          joinPill("Collegato al DM", "on");
          clearInterval(joinState.pingTimer);
          joinState.pingTimer = setInterval(function(){
            if(gen !== joinState.gen) return;
            if(joinState.conn && joinState.conn.open){
              try{
                joinState.conn.send({ v: SESSION_PROTO, t: "ping",
                  ts: Date.now() });
              }catch(e){}
            }
            if(Date.now() - joinState.lastMsgAt > 35000 &&
               joinState.welcomed){
              /* DM sparito senza chiudere: forza la riconnessione */
              sessionDiagLog("giocatore", "Nessun messaggio dal DM " +
                "da 35s: forzo la riconnessione.");
              if(joinState.conn){ try{ joinState.conn.close(); }catch(e){} }
              if(joinState.peer){ try{ joinState.peer.destroy(); }catch(e){} }
              joinState.conn = null;
              joinState.peer = null;
              joinScheduleReconnect("Il DM non risponde più.");
            }
          }, 10000);
        }else if(data.t === "snapshot"){
          joinApplySnapshot(data);
          /* non coprire subito l'esito dell'ultimo tiro nella pill */
          if(Date.now() > (joinState.pillHoldUntil || 0))
            joinPill("Collegato al DM", "on");
        }else if(data.t === "map-ping" && typeof v22PingReceive === "function"){
          v22PingReceive(data, joinState.lastSnap && joinState.lastSnap.map);
        }else if(data.t === "map-ping-ack"){
          joinState.pillHoldUntil = Date.now() + 4000;
          joinPill(data.msg || (data.ok ? "Punto segnalato." : "Ping rifiutato."), data.ok ? "on" : "off");
        }else if((data.t === "char-list" || data.t === "char-pick-ack") &&
                 typeof v22CharPickJoinHandle === "function"){
          v22CharPickJoinHandle(data);
        }else if(data.t === "pong"){
          /* battito ok */
        }else if(data.t === "move-ack"){
          if(!data.ok){
            joinState.pillHoldUntil = Date.now() + 6000;
            joinPill(data.msg || "Movimento rifiutato dal DM.", "off");
          }
        }else if(data.t === "roll-ack"){
          joinState.pillHoldUntil = Date.now() + 6000;
          if(data.ok)
            joinPill("Tiro" + (data.name ? " «" + data.name + "»" : "") +
              ": " + data.total + " (" + data.formula + ")", "on");
          else joinPill(data.msg || "Tiro rifiutato dal DM.", "off");
        }else if(data.t === "reject"){
          settled = true;
          clearTimers();
          sessionDiagLog("giocatore", "Il DM ha rifiutato: " +
            (data.reason || "motivo non detto") + ".");
          if(data.reason === "codice")
            joinStop("Codice sessione sbagliato: controllalo e riprova. " +
              "Se il DM ha rigenerato il codice, serve quello nuovo.", true);
          else if(data.reason === "pieno")
            joinStop("La sessione è piena (massimo " +
              SESSION_MAX_PLAYERS + " giocatori). Chiedi al DM.", true);
          else
            joinStop("Il DM ha rifiutato il collegamento.", true);
        }else if(data.t === "kicked"){
          settled = true;
          clearTimers();
          sessionDiagLog("giocatore", "Espulso dal DM.");
          joinStop("Sei stato espulso dalla sessione dal DM.", true);
        }else if(data.t === "closed"){
          settled = true;
          clearTimers();
          sessionDiagLog("giocatore", "Sessione chiusa dal DM.");
          joinStop(data.reason === "codice-cambiato"
            ? "Il DM ha rigenerato il codice: chiedigli il nuovo " +
              "codice per rientrare."
            : "La sessione è stata chiusa dal DM. Grazie per aver giocato!",
            false);
        }
      });
      conn.on("close", function(){
        if(joinState.stopped || gen !== joinState.gen) return;
        if(!settled){
          fail("Collegamento interrotto prima dell'ingresso in " +
            "sessione (fase " + phase + "). Riprovo con un'altra strategia.",
            "Canale chiuso in fase «" + phase + "» prima del benvenuto.");
          return;
        }
        if(joinState.welcomed){
          sessionDiagLog("giocatore", "Collegamento col DM perso: riconnetto.");
          try{ peer.destroy(); }catch(e){}
          if(joinState.peer === peer) joinState.peer = null;
          joinState.conn = null;
          joinScheduleReconnect("Collegamento con il DM perso.");
        }
      });
      conn.on("error", function(err){
        if(joinState.stopped || settled || gen !== joinState.gen) return;
        fail("Errore di collegamento con il DM (fase " + phase + ").",
          "Errore canale in fase «" + phase + "»: " +
          (err && err.type ? err.type : "rete") + ".");
      });
    });
    peer.on("error", function(err){
      var type = err && err.type ? err.type : "";
      if(joinState.stopped || gen !== joinState.gen) return;
      sessionDiagLog("giocatore", "Errore Peer: " +
        (type || "sconosciuto") +
        (err && err.message ? " — " + String(err.message).slice(0, 120) : "") + ".");
      if(type === "peer-unavailable"){
        if(settled) return;
        settled = true;
        clearTimers();
        try{ peer.destroy(); }catch(e){}
        if(joinState.peer === peer) joinState.peer = null;
        joinState.connecting = false;
        if(joinState.attempts >= 8 && !joinState.lastSnap){
          joinStop("Sessione non trovata: codice sbagliato, oppure il " +
            "DM non ha ancora avviato la sessione (o l'ha chiusa). " +
            "Controlla il codice e riprova. Se il codice è giusto, " +
            "il DM potrebbe avere una versione diversa di Braciere: " +
            "apri «Diagnostica collegamento» e copia il log.", true);
        }else{
          joinScheduleReconnect("Sessione non trovata: codice " +
            "sbagliato, DM offline o versione diversa.");
        }
        return;
      }
      if(type === "network" || type === "server-error" ||
         type === "socket-error" || type === "socket-closed" ||
         type === "disconnected"){
        if(settled && joinState.welcomed) return;
        if(!settled)
          fail("Non riesco a raggiungere il servizio di collegamento: " +
            "controlla la connessione internet.",
            "Broker irraggiungibile (" + type + ") in fase «" + phase + "».");
      }
    });
    peer.on("disconnected", function(){
      /* il canale dati col DM può restare vivo: non distruggere nulla */
      sessionDiagLog("giocatore", "Broker scollegato: riconnetto " +
        "(il canale col DM può restare vivo).");
      try{ peer.reconnect(); }catch(e){}
    });
  });
}
function initJoinMode(){
  if(joinState.started) return;
  joinState.started = true;
  window.__BRACIERE_PLAYER_MODE__ = true;
  document.documentElement.classList.add("player-mode-boot");
  document.body.classList.add("player-mode");
  document.title = "Braciere — giocatori collegati";
  joinState.clientId = joinClientId();
  window.addEventListener("offline", function(){
    if(joinState.stopped) return;
    joinState.offline = true;
    joinState.gen++;
    joinState.connecting = false;
    joinState.welcomed = false;
    clearTimeout(joinState.reconnectTimer);
    clearInterval(joinState.pingTimer);
    if(joinState.conn){ try{ joinState.conn.close(); }catch(e){} }
    if(joinState.peer){ try{ joinState.peer.destroy(); }catch(e){} }
    joinState.conn = null;
    joinState.peer = null;
    sessionDiagLog("giocatore", "Dispositivo offline: tentativi sospesi " +
      "finché la connessione internet non torna.");
    if(joinState.screen && !$("#playerWindow").hidden)
      joinPill("Offline: in attesa della rete", "off");
    else joinStatus("Sei offline. Riprovo appena torna la connessione " +
      "internet.", "err");
  });
  window.addEventListener("online", function(){
    if(joinState.stopped) return;
    joinState.offline = false;
    if(!joinState.code){
      joinStatus("");
      return;
    }
    joinState.attempts = 0;
    clearTimeout(joinState.reconnectTimer);
    sessionDiagLog("giocatore", "Connessione internet ripristinata: " +
      "avvio subito un nuovo tentativo.");
    joinConnect();
  });
  var nameInp = $("#joinNameInput");
  var codeInp = $("#joinCodeInput");
  try{
    nameInp.value = window.localStorage.getItem(SESSION_NAME_KEY) || "";
  }catch(e){}
  var urlCode = joinCodeFromUrl();
  if(urlCode) codeInp.value = sessionFormatCode(urlCode);
  $("#playerWindow").hidden = true;
  $("#joinScreen").hidden = false;
  codeInp.addEventListener("input", function(){
    var clean = sessionNormalizeCode(codeInp.value).slice(0, 10);
    codeInp.value = clean.length > 5
      ? clean.slice(0, 5) + "-" + clean.slice(5) : clean;
  });
  var submit = function(){
    var name = sliceText(nameInp.value.trim(), 40);
    var code = sessionNormalizeCode(codeInp.value);
    if(!name){
      joinStatus("Scrivi il tuo nome: il DM lo vedrà nell'elenco " +
        "dei collegati e accanto ai tuoi tiri.", "err");
      nameInp.focus();
      return;
    }
    if(!sessionCodeValid(code)){
      joinStatus("Codice non valido: servono le 10 lettere/numeri " +
        "che ti ha dato il DM (es. ABCDE-FGHJK).", "err");
      codeInp.focus();
      return;
    }
    if(navigator.onLine === false){
      joinState.offline = true;
      joinStatus("Sei offline. Collegati a internet e poi riprova.", "err");
      return;
    }
    joinState.offline = false;
    try{ window.localStorage.setItem(SESSION_NAME_KEY, name); }catch(e){}
    joinState.name = name;
    joinState.code = code;
    joinState.stopped = false;
    joinState.attempts = 0;
    joinState.lastSeq = 0;
    $("#joinBtn").disabled = true;
    joinConnect();
  };
  $("#joinBtn").addEventListener("click", submit);
  var joinDiagCopy = $("#joinDiagCopy");
  if(joinDiagCopy) joinDiagCopy.addEventListener("click", sessionDiagCopy);
  sessionBindTurnUI("#joinTurnEndpointInput", "#joinTurnEndpointSave",
                    "#joinTurnEndpointNote");
  sessionDiagRender();
  [nameInp, codeInp].forEach(function(inp){
    inp.addEventListener("keydown", function(e){
      if(e.key === "Enter"){ e.preventDefault(); submit(); }
    });
  });
  window.addEventListener("resize", function(){
    if(joinState.screen && joinState.lastSnap &&
       !$("#playerWindow").hidden){
      if(!joinState.screen.view.userMoved)
        joinState.screen.view.fitted = false;
      drawPlayerMap(joinState.screen);
    }
  });
  if(urlCode && nameInp.value.trim()) submit();
  else if(urlCode) nameInp.focus();
  else nameInp.focus();
}

/* ---------- collegamenti UI delle nuove funzioni ---------- */
function bindExtensionEvents(){
  /* campagna */
  $("#campaignChip").addEventListener("click", function(){
    setView("archivio");
    setTimeout(function(){
      var el = $("#campaignNameInput");
      var card = el && el.closest ? el.closest(".arch-card") : null;
      if(!card) card = $("#tab-archivio");
      if(card && card.scrollIntoView) card.scrollIntoView({ block:"start" });
    }, 80);
  });
  $("#campaignNameInput").addEventListener("input", function(){
    state.campaignName = this.value.slice(0, 80);
    save(); updateCampaignUI();
  });
  $("#newCampaignBtn").addEventListener("click", newCampaign);
  $("#openCampaignBtn").addEventListener("click", openCampaign);
  $("#saveCampaignBtn").addEventListener("click", saveCampaignSmart);
  $("#saveCampaignAsBtn").addEventListener("click", saveCampaignFile);
  $("#campaignFile").addEventListener("change", function(){
    var file = this.files[0]; this.value = "";
    if(!file) return;
    file.text().then(function(text){
      var parsed;
      try{ parsed = parseCampaignText(text); }
      catch(e){ setArchStatus(e.message, true); return; }
      handleOpenedParsed(parsed, null, file.name);
    }).catch(function(){
      setArchStatus("Non riesco a leggere il file scelto.", true);
    });
  });

  /* strumenti mappa */
  $$("[data-map-tool]").forEach(function(b){
    b.addEventListener("click", function(){ setToolMode(b.getAttribute("data-map-tool")); });
  });
  $$("[data-template-kind]").forEach(function(b){
    b.addEventListener("click", function(){
      placeTemplate(b.getAttribute("data-template-kind"));
      setToolMode("sagoma");
    });
  });
  var roomListBtn = $("#roomListBtn");
  if(roomListBtn) roomListBtn.addEventListener("click", function(){
    var row = $("#roomRow");
    if(!row) return;
    row.hidden = !row.hidden;
    roomListBtn.setAttribute("aria-expanded", row.hidden ? "false" : "true");
    if(!row.hidden) renderRoomList();
  });
  var roomRowClose = $("#roomRowClose");
  if(roomRowClose) roomRowClose.addEventListener("click", function(){
    $("#roomRow").hidden = true;
    if(roomListBtn) roomListBtn.setAttribute("aria-expanded", "false");
  });
  var roomListEl = $("#roomList");
  if(roomListEl) roomListEl.addEventListener("click", function(e){
    var rev = e.target.closest && e.target.closest("[data-room-reveal]");
    var hid = e.target.closest && e.target.closest("[data-room-hide]");
    var btn = rev || hid;
    if(!btn) return;
    var room = knownRooms()[+btn.getAttribute(rev ? "data-room-reveal" : "data-room-hide")];
    if(room) applyRoomFog(rev ? "reveal" : "hide", {
      label: room.label, room: room,
      shape: { type:"rect", x:room.x, y:room.y, w:room.w, h:room.h }
    });
  });
  $("#fogCoverBtn").addEventListener("click", function(){
    var doCover = function(){
      state.fog = { mode:"fog", ops: [] };
      fogCache.key = "";
      save(); drawMap(); renderTokens();
    };
    if(state.fog.mode === "fog" && state.fog.ops.length){
      confirmDialog("Coprire tutta la mappa?",
        "Le zone già rivelate torneranno sotto la nebbia. Potrai rivelarle di nuovo con il pennello.",
        "Copri tutto").then(function(ok){ if(ok) doCover(); });
    }else doCover();
  });
  $("#fogRevealAllBtn").addEventListener("click", function(){
    if(state.fog.mode !== "fog"){
      showGlobalToast("Nessuna nebbia da rivelare: la mappa è già tutta visibile ai giocatori.");
      return;
    }
    confirmDialog("Rivelare tutta la mappa?",
      "La nebbia verrà tolta del tutto e i giocatori vedranno l'intera mappa.",
      "Rivela tutto").then(function(ok){
        if(!ok) return;
        state.fog = { mode:"none", ops: [] };
        fogCache.key = "";
        save(); drawMap(); renderTokens();
      });
  });
  $("#unitBtn").addEventListener("click", function(){
    state.unit = state.unit === "ft" ? "m" : "ft";
    this.textContent = state.unit === "ft" ? "Unità: piedi" : "Unità: metri";
    save(); drawMap(); updateRulerReadout(); refreshAll();
  });
  $("#playerPreviewBtn").addEventListener("click", openPlayerPreview);
  $("#playerWindowBtn").addEventListener("click", openPlayerWindow);
  $("#playerPreviewBtn2").addEventListener("click", openPlayerPreview);
  $("#playerWindowBtn2").addEventListener("click", openPlayerWindow);
  $("#libraryBtn").addEventListener("click", function(){
    setView("archivio");
    renderLibrary();
    setTimeout(function(){
      var lib = $("#libraryGrid");
      if(lib && lib.scrollIntoView) lib.scrollIntoView({ block:"start" });
    }, 80);
  });
  $("#mapViewport").addEventListener("dblclick", function(){
    if(toolMode === "righello" && ruler.points.length){
      ruler.done = true; ruler.preview = null;
      drawMap(); updateRulerReadout();
    }
  });

  /* spilli DM */
  $("#pinOkBtn").addEventListener("click", function(){
    if(!pinEdit) return;
    var text = $("#pinInput").value.trim().slice(0, 120);
    if(!text){
      showGlobalToast("Scrivi il testo dello spillo DM, oppure annulla.", true);
      $("#pinInput").focus();
      return;
    }
    if(pinEdit.id){
      var pin = state.dmPins.filter(function(p){ return p.id === pinEdit.id; })[0];
      if(pin) pin.text = text;
    }else{
      if(capReached(state.dmPins, CAPS.dmPins, "spilli DM")) return;
      state.dmPins.push({ id:uid(), x:pinEdit.x, y:pinEdit.y, text:text });
    }
    closePinRow(); save(); drawMap();
  });
  $("#pinCancelBtn").addEventListener("click", closePinRow);
  $("#pinDeleteBtn").addEventListener("click", function(){
    if(pinEdit && pinEdit.id){
      state.dmPins = state.dmPins.filter(function(p){ return p.id !== pinEdit.id; });
      save(); drawMap();
    }
    closePinRow();
  });
  $("#pinInput").addEventListener("keydown", function(e){
    if(e.key === "Enter"){ e.preventDefault(); $("#pinOkBtn").click(); }
    if(e.key === "Escape"){ e.preventDefault(); closePinRow(); }
  });

  /* sagome selezionate */
  function rotateTemplate(deg){
    var t = selectedTemplate(); if(!t) return;
    t.angle = ((t.angle || 0) + deg) % 360;
    save(); drawMap(); updateTemplateRow();
  }
  $("#templateRotL").addEventListener("click", function(){ rotateTemplate(-15); });
  $("#templateRotR").addEventListener("click", function(){ rotateTemplate(15); });
  $("#templateSize").addEventListener("input", function(){
    var t = selectedTemplate(); if(!t) return;
    if(this.value.trim() !== "")
      t.size = clamp(numOr(this.value, t.size), .5, 30);
    save(); drawMap(); updateTemplateRow();
  });
  $("#templateSize").addEventListener("change", function(){
    var t = selectedTemplate(); if(!t) return;
    t.size = clamp(numOr(this.value, t.size), .5, 30);
    this.value = t.size;
    save(); drawMap(); updateTemplateRow();
  });
  $("#templateDeleteBtn").addEventListener("click", function(){
    state.templates = state.templates.filter(function(t){ return t.id !== selectedTemplateId; });
    selectedTemplateId = null;
    save(); drawMap(); updateTemplateRow();
  });

  bindTokenQuickEvents();

  /* mostri */
  $("#monsterChips").addEventListener("click", function(e){
    var btn = e.target.closest("[data-monster]");
    if(!btn) return;
    state.selectedMonsterId = btn.getAttribute("data-monster");
    save(); renderMonsterEditor();
  });
  function onMonsterField(id, fn){
    $(id).addEventListener("input", function(){
      var m = selectedMonster(); if(!m) return;
      fn(m, this); save(); renderMonsterChips(); renderEncounter();
      $("#mXpLbl").value = crXp(m.cr).toLocaleString("it-IT") + " PE";
    });
    $(id).addEventListener("change", function(){
      var m = selectedMonster(); if(!m) return;
      fn(m, this);
      var values = { "#mName":m.name, "#mType":m.type, "#mCr":m.cr,
        "#mAc":m.ac, "#mHp":m.hpMax, "#mSpeed":m.speed, "#mTraits":m.traits };
      if(id in values) this.value = values[id];
      save(); renderMonsterEditor(); renderEncounter();
    });
  }
  onMonsterField("#mName", function(m, el){
    var v = el.value.slice(0, 60);
    if(v.trim()) m.name = v;
    else if(!m.name || !m.name.trim()) m.name = "Mostro";
  });
  onMonsterField("#mType", function(m, el){ m.type = el.value.slice(0, 60); });
  onMonsterField("#mCr", function(m, el){ m.cr = el.value.slice(0, 12); });
  onMonsterField("#mAc", function(m, el){ m.ac = clamp(intOr(el.value, m.ac), 0, 40); });
  onMonsterField("#mHp", function(m, el){ m.hpMax = clamp(intOr(el.value, m.hpMax), 1, 9999); });
  onMonsterField("#mSpeed", function(m, el){ m.speed = clamp(numOr(el.value, m.speed), 0, 60); });
  onMonsterField("#mTraits", function(m, el){ m.traits = el.value.slice(0, 6000); });
  onMonsterField("#mProf", function(m, el){
    m.profBonus = clamp(intOr(el.value, m.profBonus), 2, 9); });
  onMonsterField("#mColor", function(m, el){
    if(/^#[0-9a-f]{6}$/i.test(el.value)) m.color = el.value; });
  onMonsterField("#mSkills", function(m, el){ m.skills = el.value.slice(0, 600); });
  onMonsterField("#mSenses", function(m, el){ m.senses = el.value.slice(0, 300); });
  onMonsterField("#mLanguages", function(m, el){ m.languages = el.value.slice(0, 300); });
  onMonsterField("#mResistances", function(m, el){ m.resistances = el.value.slice(0, 600); });
  onMonsterField("#mImmunities", function(m, el){ m.immunities = el.value.slice(0, 600); });
  onMonsterField("#mVulnerabilities", function(m, el){ m.vulnerabilities = el.value.slice(0, 600); });
  document.addEventListener("input", function(e){
    var inp = e.target.closest ? e.target.closest("[data-mstat]") : null;
    if(inp){
      var m = selectedMonster(); if(!m) return;
      var mStatKey = inp.getAttribute("data-mstat");
      if(inp.value.trim() !== "")
        m.stats[mStatKey] = clamp(intOr(inp.value, m.stats[mStatKey]), 1, 30);
      save(); renderMonsterEditor();
      return;
    }
    var atkNote = e.target.closest ? e.target.closest("[data-atk-note]") : null;
    if(atkNote){
      var mNote = selectedMonster(); if(!mNote) return;
      var aNote = mNote.attacks[+atkNote.getAttribute("data-atk-note")];
      if(aNote){ aNote.note = atkNote.value.slice(0, 300); save(); }
      return;
    }
    var atkName = e.target.closest ? e.target.closest("[data-atk-name]") : null;
    var atkBonus = e.target.closest ? e.target.closest("[data-atk-bonus]") : null;
    var atkDamage = e.target.closest ? e.target.closest("[data-atk-damage]") : null;
    var mm = selectedMonster(); if(!mm) return;
    var atkIdx = atkName ? +atkName.getAttribute("data-atk-name")
      : atkBonus ? +atkBonus.getAttribute("data-atk-bonus")
      : atkDamage ? +atkDamage.getAttribute("data-atk-damage") : -1;
    var atkObj = mm.attacks[atkIdx];
    if(!atkObj) return;
    if(atkName) atkObj.name = atkName.value.slice(0, 50);
    else if(atkBonus) atkObj.bonus = clamp(intOr(atkBonus.value, atkObj.bonus), -20, 20);
    else if(atkDamage) atkObj.damage = atkDamage.value.slice(0, 30);
    else return;
    save();
  });
  document.addEventListener("click", function(e){
    var m = selectedMonster(); if(!m) return;
    var el;
    if((el = e.target.closest("[data-mroll-stat]"))){
      var k = el.getAttribute("data-mroll-stat");
      var sName = STATS.filter(function(s){ return s.k === k; })[0].name;
      doRoll("1d20" + (statMod(m.stats[k]) ? fmtMod(statMod(m.stats[k])) : ""),
             m.name + " — prova di " + sName,
             { name: m.name + " — prova di " + sName });
    }else if((el = e.target.closest("[data-mroll-save]"))){
      var k2 = el.getAttribute("data-mroll-save");
      var sName2 = STATS.filter(function(s){ return s.k === k2; })[0].name;
      doRoll("1d20" + (monsterSaveTotal(m, k2) ? fmtMod(monsterSaveTotal(m, k2)) : ""),
             m.name + " — tiro salvezza su " + sName2,
             { name: m.name + " — salvezza su " + sName2 });
    }else if((el = e.target.closest("[data-msave-prof]"))){
      var k3 = el.getAttribute("data-msave-prof");
      m.saveProf[k3] = !m.saveProf[k3];
      save(); renderMonsterEditor();
    }else if((el = e.target.closest("[data-atk-hit]"))){
      var a = m.attacks[+el.getAttribute("data-atk-hit")];
      if(!a) return;
      doRoll("1d20" + (a.bonus ? fmtMod(a.bonus) : ""),
             m.name + " — colpire con " + (a.name || "attacco"),
             { name: "Attacco di " + m.name + (a.name ? " (" + a.name + ")" : "") });
    }else if((el = e.target.closest("[data-atk-dmg]"))){
      var a2 = m.attacks[+el.getAttribute("data-atk-dmg")];
      if(!a2) return;
      if(!parseFormula(a2.damage)){
        confirmDialog("Formula danni non valida",
          "«" + a2.damage + "» non è una formula valida. Usa ad esempio 1d8+3 oppure 2d6+1d4.",
          "Correggo");
        return;
      }
      doRoll(a2.damage, m.name + " — danni " + (a2.name || ""),
             { name: "Danni di " + m.name + (a2.name ? " (" + a2.name + ")" : "") });
    }else if((el = e.target.closest("[data-atk-remove]"))){
      var atkIdxRemove = +el.getAttribute("data-atk-remove");
      var atkRemove = m.attacks[atkIdxRemove];
      if(!atkRemove) return;
      confirmDialog("Eliminare l'attacco «" + atkRemove.name + "»?",
        "L'attacco verrà tolto dalla scheda di " + m.name + ".",
        "Elimina attacco").then(function(ok){
          if(!ok) return;
          m.attacks.splice(atkIdxRemove, 1);
          save(); renderMonsterAttacks(m);
          showGlobalToast("Attacco «" + atkRemove.name + "» eliminato.");
        });
    }
  });
  $("#addAttackBtn").addEventListener("click", function(){
    var m = selectedMonster(); if(!m) return;
    if(capReached(m.attacks, CAPS.attacks, "attacchi per mostro")) return;
    m.attacks.push({ name:"Nuovo attacco", bonus:3, damage:"1d6+1" });
    save(); renderMonsterAttacks(m);
  });
  $("#newMonsterBtn").addEventListener("click", function(){
    if(capReached(state.monsters, CAPS.monsters, "schede mostro")) return;
    var m = sanitizeMonster({
      name:"Nuovo mostro", type:"", cr:"1", ac:12, hpMax:15, speed:9,
      color:PALETTE[state.monsters.length % PALETTE.length],
      stats:{FOR:12,DES:12,COS:12,INT:8,SAG:10,CAR:8},
      attacks:[{ name:"Artigli", bonus:4, damage:"1d6+2" }], traits:""
    }, state.monsters.length);
    state.monsters.push(m);
    state.selectedMonsterId = m.id;
    save(); renderMonsterEditor(); renderEncounter();
    $("#mName").focus(); $("#mName").select();
  });
  $("#dupMonsterBtn").addEventListener("click", function(){
    var m = selectedMonster(); if(!m) return;
    if(capReached(state.monsters, CAPS.monsters, "schede mostro")) return;
    var copy = deepClone(m);
    copy.id = uid();
    copy.name = (copy.name + " (copia)").slice(0, 60);
    state.monsters.push(sanitizeMonster(copy, state.monsters.length));
    state.selectedMonsterId = copy.id;
    save(); renderMonsterEditor(); renderEncounter();
  });
  $("#deleteMonsterBtn").addEventListener("click", function(){
    var m = selectedMonster(); if(!m) return;
    confirmDialog("Eliminare la scheda di " + m.name + "?",
      "La scheda mostro verrà rimossa. Le pedine già in mappa restano finché non le togli.",
      "Elimina scheda").then(function(ok){
        if(!ok) return;
        var removedMon = JSON.parse(JSON.stringify(m));
        var removedMonIdx = state.monsters.indexOf(m);
        state.monsters = state.monsters.filter(function(x){ return x.id !== m.id; });
        if(window.__braciereUndo) window.__braciereUndo(
          "Scheda di " + removedMon.name + " eliminata.", function(){
            state.monsters.splice(Math.min(removedMonIdx, state.monsters.length), 0, removedMon);
            state.selectedMonsterId = removedMon.id;
            save(); renderMonsterEditor(); renderEncounter();
            showGlobalToast("Scheda di " + removedMon.name + " ripristinata.");
          });
        delete state.encounter.qty[m.id];
        state.selectedMonsterId = state.monsters.length ? state.monsters[0].id : null;
        save(); renderMonsterEditor(); renderEncounter();
      });
  });
  document.addEventListener("change", function(e){
    var m = selectedMonster(); if(!m) return;
    var statInp = e.target.closest ? e.target.closest("[data-mstat]") : null;
    if(statInp){
      var k = statInp.getAttribute("data-mstat");
      m.stats[k] = clamp(intOr(statInp.value, m.stats[k]), 1, 30);
      statInp.value = m.stats[k];
      save(); renderMonsterEditor();
      return;
    }
    var bonusInp = e.target.closest ? e.target.closest("[data-atk-bonus]") : null;
    if(bonusInp){
      var a = m.attacks[+bonusInp.getAttribute("data-atk-bonus")];
      if(a){
        a.bonus = clamp(intOr(bonusInp.value, a.bonus), -20, 20);
        bonusInp.value = a.bonus;
        save();
      }
    }
  });
  $("#spawnMonsterBtn").addEventListener("click", function(){
    var m = selectedMonster(); if(!m) return;
    var qty = clamp(intOr($("#monsterQty").value, 1), 1, 30);
    $("#monsterQty").value = qty;
    var spawned = spawnMonsters(m, qty);
    if(!spawned.length) return;
    if(window.innerWidth < 1024) setView("mappa");
    rollGroupInitiative(null, spawned.map(function(c){
      return { kind:"creature", obj:c, mod:c.initMod || 0 };
    }), "Iniziativa di " + m.name);
    setMonsterStatus(spawned.length + (spawned.length === 1 ? " pedina nascosta" : " pedine nascoste") +
      " di " + m.name + " in mappa (i giocatori non le vedono finché non le mostri), iniziativa tirata.");
  });

  /* incontro */
  $("#encRows").addEventListener("input", function(e){
    var inp = e.target.closest("[data-enc-qty]");
    if(!inp) return;
    state.encounter.qty[inp.getAttribute("data-enc-qty")] =
      clamp(intOr(inp.value, 0), 0, 30);
    save(); renderEncounter();
  });
  $("#partyCount").addEventListener("input", function(){
    if(this.value.trim() !== "")
      state.encounter.partyCount = clamp(intOr(this.value, state.encounter.partyCount), 1, 12);
    save(); renderEncounter();
  });
  $("#partyCount").addEventListener("change", function(){
    state.encounter.partyCount = clamp(intOr(this.value, state.encounter.partyCount), 1, 12);
    this.value = state.encounter.partyCount;
    save(); renderEncounter();
  });
  $("#partyLevel").addEventListener("input", function(){
    if(this.value.trim() !== "")
      state.encounter.partyLevel = clamp(intOr(this.value, state.encounter.partyLevel), 1, 20);
    save(); renderEncounter();
  });
  $("#partyLevel").addEventListener("change", function(){
    state.encounter.partyLevel = clamp(intOr(this.value, state.encounter.partyLevel), 1, 20);
    this.value = state.encounter.partyLevel;
    save(); renderEncounter();
  });
  $("#encRows").addEventListener("change", function(e){
    var inp = e.target.closest("[data-enc-qty]");
    if(!inp) return;
    var q = clamp(intOr(inp.value, 0), 0, 30);
    state.encounter.qty[inp.getAttribute("data-enc-qty")] = q;
    inp.value = q;
    save(); renderEncounter();
  });
  $("#startEncounterBtn").addEventListener("click", startEncounter);
  $("#clearEncounterBtn").addEventListener("click", function(){
    state.encounter.qty = {};
    save(); renderEncounter();
  });

  /* libreria mappe */
  $("#saveMapAsBtn").addEventListener("click", function(){
    if(capReached(state.maps, CAPS.maps, "mappe in libreria")) return;
    syncLibraryEntry();
    var entry = deepClone(currentMapEntry());
    entry.id = uid();
    entry.name = (entry.name + " (copia)").slice(0, 80);
    entry.map.name = entry.name;
    state.maps.push(entry);
    loadMapEntry(entry);
    save(); renderLibrary();
    setArchStatus("Mappa salvata in libreria come «" + entry.name + "»: rinominala qui sotto.");
  });
  $("#libraryGrid").addEventListener("click", function(e){
    var openBtn = e.target.closest("[data-map-open]");
    var delBtn = e.target.closest("[data-map-delete]");
    if(openBtn){
      var entry = state.maps.filter(function(m){
        return m.id === openBtn.getAttribute("data-map-open");
      })[0];
      if(entry && entry.id !== state.currentMapId){
        syncLibraryEntry();
        loadMapEntry(entry);
        save(); renderLibrary();
        setArchStatus("Mappa «" + entry.name + "» aperta.");
      }
    }else if(delBtn){
      var target = state.maps.filter(function(m){
        return m.id === delBtn.getAttribute("data-map-delete");
      })[0];
      if(!target) return;
      if(state.maps.length <= 1){
        setArchStatus("Serve almeno una mappa in libreria.", true);
        return;
      }
      confirmDialog("Eliminare la mappa «" + target.name + "»?",
        "La mappa e il suo disegno verranno rimossi dalla campagna.",
        "Elimina mappa").then(function(ok){
          if(!ok) return;
          var wasActive = target.id === state.currentMapId;
          state.maps = state.maps.filter(function(m){ return m.id !== target.id; });
          if(wasActive) loadMapEntry(state.maps[0]);
          save(); renderLibrary();
        });
    }
  });
  $("#libraryGrid").addEventListener("change", function(e){
    var inp = e.target.closest("[data-map-rename]");
    if(!inp) return;
    var entry = state.maps.filter(function(m){
      return m.id === inp.getAttribute("data-map-rename");
    })[0];
    if(!entry) return;
    entry.name = inp.value.trim().slice(0, 80) || entry.name;
    entry.map.name = entry.name;
    if(entry.id === state.currentMapId){
      state.map.name = entry.name;
      $("#mapName").textContent = entry.name;
    }
    save(); renderLibrary();
  });

  /* scorciatoie nuove */
  document.addEventListener("keydown", function(e){
    var tag = (e.target && e.target.tagName) || "";
    var editable = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" ||
      (e.target && e.target.isContentEditable);
    if((e.ctrlKey || e.metaKey) && !e.altKey){
      var key = e.key.toLowerCase();
      if(key !== "s" && key !== "o") return;
      /* mai sopra modale, anteprima giocatori o campo editabile */
      if(editable || !$("#modalBack").hidden || !$("#playerPreview").hidden) return;
      e.preventDefault();
      if(key === "s") saveCampaignSmart();
      else openCampaign();
      return;
    }
    if(e.altKey) return;
    if(editable) return;
    if(!$("#modalBack").hidden) return;
    if(!$("#playerPreview").hidden && e.key !== "Escape" &&
       e.key.toLowerCase() !== "p") return;
    if(e.key === "Escape"){
      if(previewScreen && !$("#playerPreview").hidden){ closePlayerPreview(); return; }
      if(ruler.points.length){
        ruler = { points: [], preview: null, done: false };
        drawMap(); updateRulerReadout(); return;
      }
      if(toolMode !== "muovi" && !editor.on){ setToolMode("muovi"); return; }
      if(selectedTemplateId){ selectedTemplateId = null; drawMap(); updateTemplateRow(); }
      return;
    }
    if(editor.on) return;
    var k = e.key.toLowerCase();
    if(k === "p"){
      if(previewScreen && !$("#playerPreview").hidden) closePlayerPreview();
      else openPlayerPreview();
    }
    else if(k === "r") setToolMode("righello");
    else if(k === "n") setToolMode("nebbia-rivela");
    else if(k === "v") setToolMode("muovi");
    else if(k === "g") setToolMode("sagoma");
    else if(e.key === "," || e.key === "."){
      var t = selectedTemplate();
      if(t){
        t.angle = ((t.angle || 0) + (e.key === "," ? -15 : 15)) % 360;
        save(); drawMap(); updateTemplateRow();
      }
    }
  });
  window.addEventListener("resize", function(){
    if(previewScreen && !$("#playerPreview").hidden){
      if(!previewScreen.view.userMoved) previewScreen.view.fitted = false;
      drawPlayerMap(previewScreen);
    }
  });
}

/* ---------- avvio estensioni ---------- */
(function initExtensions(){
  if(joinCodeFromUrl() !== null){
    initJoinMode();
    return;
  }
  if(isPlayerMode()){
    initPlayerMode();
    return;
  }
  try{ ensureCampaignShape(); }
  catch(e){
    if(typeof showGlobalToast === "function")
      showGlobalToast("Libreria mappe non inizializzata correttamente: salva la campagna come file dall'Archivio.", true);
  }
  /* Snapshot giocatori pubblicato subito e publisher avviato prima di
     qualsiasi render: se un pannello dovesse fallire in una webview
     nativa, la sincronizzazione con la finestra giocatori resta viva. */
  publishPlayerSnapshot(true);
  startPlayerSyncPublisher();
  window.addEventListener("hashchange", function(){
    if(joinCodeFromUrl() !== null) initJoinMode();
    else if(isPlayerMode()) initPlayerMode();
  });
  selectedTokenRef = { kind:"char", id:state.selectedId };
  lastSavedJSON = JSON.stringify(state);
  campaignDirty = false;
  if(isShown($("#tab-mostri"))) buildMonsterRows();
  bindTokenQuickEvents();
  bindExtensionEvents();
  initDmSessionUI();
  bindTauriOpenEvent();
  $("#unitBtn").textContent = state.unit === "ft" ? "Unità: piedi" : "Unità: metri";
  var toolsWrap = $("#mapToolsWrap");
  if(toolsWrap) toolsWrap.open = false; /* chiusi: la mappa resta protagonista */
  setToolMode("muovi");
  updateCampaignUI();
  refreshRecents();
  renderMonsterEditor();
  renderEncounter();
  renderLibrary();
  renderTokenQuick();
  updateTemplateRow();
  markAutosaveBaseline();
})();
