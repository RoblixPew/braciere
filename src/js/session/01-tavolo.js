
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
    /* cockpit: TS concentrazione CD max(10, metà danno). Primo
     * consumatore del ponte Rust (pivot 5.0): stessa formula nel core,
     * fallback JS identico se il ponte non c'è (flag/WASM assente). */
    var dc = (window.BraciereBridge &&
        typeof window.BraciereBridge.concentrationDc === "function")
      ? window.BraciereBridge.concentrationDc(dealt)
      : Math.max(10, Math.floor(dealt / 2));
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


/* ---------- 4.3: scena a piani (modello Scene43) ----------
   entry.scene è la fonte canonica; state.drawing/state.fog restano la
   proiezione canvas del piano attivo (coordinate scena: gli interni
   sono traslati sull'impronta), così editor/render 2D esistenti
   continuano a funzionare. Al salvataggio la proiezione rientra nella
   scena (merge per id: portali/strutture/stanze sopravvivono) e la
   nebbia torna nelle coordinate locali del piano. token.loc è la
   posizione canonica; token.x/y sono specchi canvas. */
var activeFloorId = "esterno";
function scene43api(){
  return (typeof Scene43 !== "undefined" && Scene43) ? Scene43 : null;
}
function currentScene(){
  var entry = currentMapEntry();
  return entry ? ensureEntryScene43(entry) : null;
}
function activeFloor(scene){
  var S = scene43api();
  if(!S || !scene) return null;
  return S.floorById(scene, activeFloorId) || scene.floors[0] || null;
}
function floorOffset(scene, floorId){
  var S = scene43api();
  var f = S && scene ? S.floorById(scene, floorId) : null;
  return f ? { x:f.x || 0, y:f.y || 0 } : { x:0, y:0 };
}
function offsetDrawing43(drawing, dx, dy){
  if(!dx && !dy) return drawing;
  return { objects:(drawing.objects || []).map(function(o){
    var c = Object.assign({}, o);
    if(isFinite(c.x)) c.x += dx;
    if(isFinite(c.y)) c.y += dy;
    if(Array.isArray(c.points))
      c.points = c.points.map(function(pt){ return [pt[0] + dx, pt[1] + dy]; });
    return c;
  }) };
}
function offsetFog43(fog, dx, dy){
  var out = deepClone(fog || { mode:"none", ops:[] });
  if((!dx && !dy) || out.mode !== "fog") return out;
  (out.ops || []).forEach(function(op){
    var sh = op && op.shape; if(!sh) return;
    if(sh.type === "rect" || sh.type === "circle"){ sh.x += dx; sh.y += dy; }
    /* shape "cells": griglia locale del piano, non traslabile in
       generale; resta com'è (documentato nel report 4.3) */
  });
  return out;
}
/* Proietta il piano attivo in state.drawing/state.fog (canvas). */
function projectActiveFloor(entry){
  var S = scene43api();
  if(!S || !entry) return false;
  var scene = ensureEntryScene43(entry);
  if(!scene) return false;
  var floor = S.floorById(scene, activeFloorId);
  if(!floor){ activeFloorId = scene.floors[0].id; floor = scene.floors[0]; }
  state.scene = scene;
  state.activeFloorId = activeFloorId;
  var off = floorOffset(scene, activeFloorId);
  state.drawing = offsetDrawing43(
    S.elementsToDrawing(scene, activeFloorId), off.x, off.y);
  state.fog = offsetFog43(floor.fog, off.x, off.y);
  entry.drawing = state.drawing;
  entry.fog = state.fog;
  return true;
}
/* Rientro: proiezione canvas -> scena (coordinate locali del piano). */
function commitActiveFloor(entry){
  var S = scene43api();
  if(!S || !entry) return null;
  var scene = state.scene && entry.id === state.currentMapId
    ? state.scene : ensureEntryScene43(entry);
  if(!scene) return null;
  var floor = S.floorById(scene, activeFloorId) || scene.floors[0];
  var off = floorOffset(scene, floor.id);
  scene = S.mergeDrawingIntoScene(scene, floor.id,
    offsetDrawing43(state.drawing || { objects:[] }, -off.x, -off.y));
  var f2 = S.floorById(scene, floor.id);
  if(f2) f2.fog = offsetFog43(state.fog, -off.x, -off.y);
  entry.scene = scene;
  if(entry.map) entry.map.scene = scene;
  if(entry.id === state.currentMapId) state.scene = scene;
  return scene;
}
function materializeFloorIfLazy(scene, floorId){
  var S = scene43api();
  if(!S || !scene || S.floorById(scene, floorId)) return scene;
  var owner = (scene.structures || []).filter(function(st){
    return st.floorIds.indexOf(floorId) >= 0;
  })[0];
  return owner ? S.materializeStructure(scene, owner.id) : scene;
}
/* Sincronizza token.loc <-> specchi canvas per la mappa attiva. */
function syncTokenLocs(entry, scene){
  var S = scene43api();
  if(!S || !entry || !scene) return;
  var off = floorOffset(scene, activeFloorId);
  var syncList = function(list){
    (list || []).forEach(function(c){
      if(!c || !c.token) return;
      var loc = S.migrateTokenLoc(c.token, entry.id);
      if(!loc.mapId){
        loc.mapId = entry.id; loc.floorId = "esterno";
        loc.x = c.token.x; loc.y = c.token.y;
      }
      if(loc.mapId === entry.id && loc.floorId === activeFloorId &&
         isFinite(c.token.x) && isFinite(c.token.y)){
        loc.x = c.token.x - off.x; loc.y = c.token.y - off.y;
        loc.rot = c.token.rot; loc.scalePct = c.token.scalePct;
      }
      c.token.loc = loc;
      if(loc.mapId === entry.id && loc.floorId === activeFloorId){
        c.token.x = loc.x + off.x; c.token.y = loc.y + off.y;
      }else{
        c.token.x = loc.x; c.token.y = loc.y;
      }
      c.token.rot = loc.rot; c.token.scalePct = loc.scalePct;
    });
  };
  syncList(state.characters);
  syncList(state.creatures);
}
/* Scrive la posizione di una pedina aggiornando token.loc insieme
   agli specchi x/y. Senza questo, chi è su un altro piano/mappa
   (visibile in 3D, o giocatore dentro un edificio) tornava
   indietro al save: syncTokenLocs ripristinava x/y da loc.
   adopt=true: gesto DM sulla mappa/piano attivi, la pedina ora
   sta qui. adopt=false: mossa del giocatore sul suo piano. */
function setTokenPos43(ent, x, y, adopt){
  if(!ent || !ent.token) return;
  var S = scene43api();
  var entry = currentMapEntry();
  if(!S || !S.setTokenPos || !entry){
    ent.token.x = x; ent.token.y = y; return;
  }
  var scene = currentScene();
  if(adopt){
    var off = floorOffset(scene, activeFloorId);
    S.setTokenPos(ent.token, x, y, { mapId:entry.id,
      floorId:activeFloorId, offsetX:off.x, offsetY:off.y,
      adopt:true });
  }else{
    var loc = S.migrateTokenLoc(ent.token, entry.id);
    var off2 = (scene && loc.mapId === entry.id)
      ? floorOffset(scene, loc.floorId) : { x:0, y:0 };
    S.setTokenPos(ent.token, x, y, { mapId:loc.mapId,
      floorId:loc.floorId, offsetX:off2.x, offsetY:off2.y,
      preserveFloor:true });
  }
}
window.__braciereSetTokenPos = setTokenPos43;
/* Cambia piano nella stessa mappa (entrata in un edificio, scale
   interne, dungeon). opts: {tokenRef:{kind,id}, x, y, toast} */
function setActiveFloor(floorId, opts){
  opts = opts || {};
  var S = scene43api();
  var entry = currentMapEntry();
  if(!S || !entry) return false;
  var scene = commitActiveFloor(entry) || ensureEntryScene43(entry);
  scene = materializeFloorIfLazy(scene, floorId);
  if(!S.floorById(scene, floorId)){
    showGlobalToast("Questo piano non esiste più nella scena.", true);
    return false;
  }
  entry.scene = scene;
  if(entry.map) entry.map.scene = scene;
  state.scene = scene;
  activeFloorId = floorId;
  projectActiveFloor(entry);
  if(opts.tokenRef && isFinite(opts.x) && isFinite(opts.y)){
    var destFloor = S.floorById(scene, floorId);
    if(destFloor){
      opts.x = clamp(opts.x, 24, Math.max(24, destFloor.w - 24));
      opts.y = clamp(opts.y, 24, Math.max(24, destFloor.h - 24));
    }
    var ent = findEntity(opts.tokenRef.kind, opts.tokenRef.id);
    if(ent && ent.token){
      ent.token.loc = S.sanitizeTokenLoc({ mapId:entry.id, floorId:floorId,
        x:opts.x, y:opts.y, rot:ent.token.rot, scalePct:ent.token.scalePct });
      var off = floorOffset(scene, floorId);
      ent.token.x = opts.x + off.x; ent.token.y = opts.y + off.y;
    }
  }
  syncTokenLocs(entry, scene);
  fogCache.key = "";
  selectedTemplateId = null;
  if(typeof resetEditorState === "function") resetEditorState();
  save();
  if(typeof drawMap === "function") drawMap();
  if(typeof renderTokens === "function") renderTokens();
  if(typeof positionTokens === "function") positionTokens();
  if(typeof renderLibrary === "function") renderLibrary();
  if(typeof publishPlayerSnapshot === "function"){
    try { publishPlayerSnapshot(true); } catch(e) {}
  }
  if(opts.toast) showGlobalToast(opts.toast);
  return true;
}
window.__braciereSetActiveFloor = setActiveFloor;
window.__braciereActiveFloor = function(){
  return { floorId:activeFloorId, scene:currentScene(),
           entryId:state.currentMapId };
};
/* Portale unificato 4.3 (porta/scala/cancello/segreta): stessa mappa
   = cambio piano; altra mappa = cambio entry + loc aggiornato. */
function usePortal43(obj){
  var S = scene43api();
  var entry = currentMapEntry();
  if(!S || !entry || !obj || !obj.id) return false;
  var scene = commitActiveFloor(entry) || ensureEntryScene43(entry);
  var ref = selectedTokenRef && selectedTokenRef.id
    ? { kind:selectedTokenRef.kind || "char", id:selectedTokenRef.id }
    : { kind:"char", id:state.selectedId };
  var ent = findEntity(ref.kind, ref.id);
  var loc = ent && ent.token ? S.migrateTokenLoc(ent.token, entry.id) : null;
  var res = S.traversePortal(scene, obj.id, loc);
  if(!res){
    showGlobalToast("Questo passaggio non porta da nessuna parte.", true);
    return false;
  }
  if(res.locked){
    showGlobalToast("È chiuso a chiave.", true);
    return true;
  }
  var go = function(){
    if(res.toMapId && res.toMapId !== entry.id){
      var target = (state.maps || []).filter(function(m){
        return m && m.id === res.toMapId;
      })[0];
      if(!target){
        showGlobalToast("La destinazione non è più nella libreria mappe.", true);
        return;
      }
      syncLibraryEntry();
      loadMapEntry(target, function(){
        var e2 = findEntity(ref.kind, ref.id);
        if(e2 && e2.token){
          e2.token.loc = S.sanitizeTokenLoc({ mapId:target.id,
            floorId:res.toFloorId || "esterno", x:res.loc.x, y:res.loc.y,
            rot:e2.token.rot, scalePct:e2.token.scalePct });
          e2.token.x = res.loc.x; e2.token.y = res.loc.y;
        }
        if(res.toFloorId && res.toFloorId !== "esterno")
          setActiveFloor(res.toFloorId, { tokenRef:ref, x:res.loc.x, y:res.loc.y });
        else { save(); renderTokens(); }
      });
      return;
    }
    var floor = S.floorById(scene, res.toFloorId) ||
      (materializeFloorIfLazy(scene, res.toFloorId),
       S.floorById(materializeFloorIfLazy(scene, res.toFloorId), res.toFloorId));
    setActiveFloor(res.toFloorId, { tokenRef:ref, x:res.loc.x, y:res.loc.y,
      toast:"Sei passato a «" + ((floor && floor.name) || res.label || "altro piano") + "»" +
        (ent ? " con " + ent.name : "") + "." });
  };
  if(obj.portal && obj.portal.kind === "scala" &&
     typeof confirmDialog === "function"){
    confirmDialog("Usare la scala?",
      "Passare a «" + (res.label || "altro piano") + "»? Le pedine " +
      "restano dove sono su questo piano e tornano lì quando risali.",
      "Usa la scala").then(function(ok){ if(ok) go(); });
  }else go();
  return true;
}
window.__braciereUsePortal = usePortal43;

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
    ensureEntryScene43(entry);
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
  /* 4.3: scena canonica + nebbia del piano + token.loc. La proiezione
     canvas (drawing/fog) resta salvata per compatibilità legacy. */
  var scene = commitActiveFloor(entry);
  if(scene) syncTokenLocs(entry, scene);
  /* 4.2: ricorda dove stanno le pedine su questo piano/mappa, così
     tornando indietro (es. scale su/giù) ognuna riappare dov'era.
     4.3: derivato da token.loc (coordinate canvas della mappa). */
  var tp = {};
  var S = scene43api();
  var collect = function(c){
    if(!c || !c.id || !c.token) return;
    if(S && c.token.loc && c.token.loc.mapId === entry.id && scene){
      var wp = S.worldPos(scene, c.token.loc);
      tp[String(c.id)] = { x: wp.x, y: wp.y };
    }else if(isFinite(c.token.x) && isFinite(c.token.y)){
      tp[String(c.id)] = { x: c.token.x, y: c.token.y };
    }
  };
  (state.characters || []).forEach(collect);
  (state.creatures || []).forEach(collect);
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
  /* 4.3: scena della entry, piano dal loc del personaggio selezionato
     (o esterno), proiezione canvas del piano attivo. */
  var S = scene43api();
  if(S){
    var scene = ensureEntryScene43(entry);
    if(scene){
      var sel = (state.characters || []).filter(function(c){
        return c && c.id === state.selectedId;
      })[0];
      var loc = sel && sel.token ? S.migrateTokenLoc(sel.token, entry.id) : null;
      activeFloorId = loc && loc.mapId === entry.id && loc.floorId
        ? loc.floorId : "esterno";
      scene = materializeFloorIfLazy(scene, activeFloorId);
      if(!S.floorById(scene, activeFloorId)) activeFloorId = "esterno";
      entry.scene = scene;
      if(entry.map) entry.map.scene = scene;
      projectActiveFloor(entry);
      syncTokenLocs(entry, scene);
    }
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
  /* 4.3: portale unificato (porta d'ingresso, scala interna, cancello) */
  if(stairsObj && stairsObj.portal) return usePortal43(stairsObj);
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
        if(scene43api())
          ent.token.loc = scene43api().sanitizeTokenLoc({
            mapId:target.id, floorId:"esterno",
            x:ent.token.x, y:ent.token.y,
            rot:ent.token.rot, scalePct:ent.token.scalePct });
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

