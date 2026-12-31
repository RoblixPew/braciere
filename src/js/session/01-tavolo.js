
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

