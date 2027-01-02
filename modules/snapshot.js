/* GENERATO da tools/extract.js — non modificare a mano.
   I blocchi marcati [verbatim] sono copiati carattere per carattere da
   dist/braciere.html; header/footer sono il confine del modulo. */
"use strict";
/* snapshot: costruzione dello snapshot giocatori lato DM (buildPlayer-
   Snapshot: cosa NON deve trapelare) e sanitize lato giocatore
   (sanitizeSnapshot: cosa un client accetta da un DM ostile/guasto).
   Stato iniettato con configure({state}). */
const _core = require("./core.js");
const _state = require("./state.js");
const _combat = require("./combat.js");
var clamp = _core.clamp, DATA_IMG_RE = _core.DATA_IMG_RE;
var deepClone = _core.deepClone;
var sanitizeLook3d = _state.sanitizeLook3d;
var sortedInitiative = _combat.sortedInitiative;
var Scene43 = require("../src/js/scene43.js");
var state = null;
function configure(deps) { if (deps && deps.state) state = deps.state; }

/* [verbatim] findEntity — index.html:21136 */
function findEntity(kind, id){
  var list = kind === "creature" ? state.creatures : state.characters;
  if(!Array.isArray(list)) return null;
  return list.filter(function(x){ return x && x.id === id; })[0] || null;
}

/* [verbatim] allEntities — index.html:21141 */
function allEntities(){
  var chars = Array.isArray(state.characters) ? state.characters : [];
  var creatures = Array.isArray(state.creatures) ? state.creatures : [];
  return chars.map(function(c){ return { kind:"char", obj:c }; })
    .concat(creatures.map(function(c){ return { kind:"creature", obj:c }; }));
}

/* [verbatim] pointInShape — index.html:22149 */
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

/* [verbatim] pointFogged — index.html:22162 */
function pointFogged(p, fog){
  fog = fog || state.fog;
  if(!fog || fog.mode !== "fog") return false;
  var fogged = true;
  (Array.isArray(fog.ops) ? fog.ops : []).forEach(function(op){
    if(op && op.shape && pointInShape(p, op.shape)) fogged = op.op === "hide";
  });
  return fogged;
}

/* [verbatim] pendingPlayerSnapshotOpts43 — index.html:23464 */
var pendingPlayerSnapshotOpts43 = null;

/* [verbatim] sceneSnapCache43 — index.html:23465 */
var sceneSnapCache43 = { scene:null, mapId:"", floorId:"", key:"", snap:null };

/* [verbatim] tokenLoc43 — index.html:23466 */
function tokenLoc43(obj, fallbackMapId){
  var tok = (obj && obj.token) || {};
  var loc = tok.loc && typeof tok.loc === "object" ? tok.loc : null;
  return {
    mapId: (loc && loc.mapId) || fallbackMapId || null,
    floorId: (loc && loc.floorId) || "esterno",
    x: loc && isFinite(loc.x) ? +loc.x : (isFinite(tok.x) ? tok.x : 0),
    y: loc && isFinite(loc.y) ? +loc.y : (isFinite(tok.y) ? tok.y : 0)
  };
}

/* [verbatim] scene43OfEntry — index.html:23476 */
function scene43OfEntry(entry){
  if(!entry || typeof Scene43 === "undefined") return null;
  if(entry.scene) return entry.scene;
  if(entry.map && entry.map.scene) return entry.map.scene;
  if(Scene43.migrateEntryScene){
    entry.scene = Scene43.migrateEntryScene(entry);
    return entry.scene;
  }
  return null;
}

/* [verbatim] cachedSceneSnap43 — index.html:23486 */
function cachedSceneSnap43(scene, mapId, floorId){
  var floor = Scene43.floorById(scene, floorId);
  var key = [scene.elements ? scene.elements.length : 0,
             scene.structures ? scene.structures.length : 0,
             scene.floors ? scene.floors.length : 0,
             floor && floor.fog && floor.fog.ops ? floor.fog.ops.length : 0
            ].join(":");
  var c = sceneSnapCache43;
  if(c.scene === scene && c.mapId === mapId && c.floorId === floorId &&
     c.key === key && c.snap) return c.snap;
  var snap = Scene43.snapshotSceneForPlayer(scene, { floorId:floorId });
  if(snap){
    /* strutture pubbliche, non grezze: via l'elenco degli altri
       piani della struttura; elementi: via le destinazioni dei
       portali (il giocatore vede la porta, non dove porta) */
    (snap.structures || []).forEach(function(st){ delete st.floorIds; });
    (snap.elements || []).forEach(function(el){
      if(el.portal){ delete el.portal.toFloorId; delete el.portal.toMapId; }
    });
  }
  sceneSnapCache43 = { scene:scene, mapId:mapId, floorId:floorId,
                       key:key, snap:snap };
  return snap;
}

/* [verbatim] resolvePlayerView43 — index.html:23510 */
function resolvePlayerView43(opts){
  var dmMapId = state.currentMapId || null;
  var dmFloorId = typeof activeFloorId !== "undefined" && activeFloorId
    ? activeFloorId : "esterno";
  var targetMapId = dmMapId, targetFloorId = dmFloorId;
  if(opts && opts.charId){
    var ch = (state.characters || []).filter(function(c){
      return c && c.id === opts.charId; })[0];
    if(ch){
      var loc = tokenLoc43(ch, dmMapId);
      targetMapId = loc.mapId; targetFloorId = loc.floorId;
    }
  }else if(opts && opts.loc){
    targetMapId = opts.loc.mapId || dmMapId;
    targetFloorId = opts.loc.floorId || "esterno";
  }else if(opts && (opts.floorId || opts.mapId)){
    targetMapId = opts.mapId || dmMapId;
    targetFloorId = opts.floorId || "esterno";
  }
  var maps = Array.isArray(state.maps) ? state.maps : [];
  var entry = maps.filter(function(m){ return m && m.id === targetMapId; })[0] ||
              maps.filter(function(m){ return m && m.id === dmMapId; })[0] ||
              maps[0] || null;
  var view = { entry:entry, mapId:entry ? entry.id : dmMapId,
               floorId:targetFloorId, dmMapId:dmMapId,
               dmFloorId:dmFloorId, scene:null, sceneSnap:null,
               floor:null, offset:{ x:0, y:0 }, legacy:true,
               isDmFocus:false };
  if(!entry || typeof Scene43 === "undefined") return view;
  if(entry.id !== targetMapId){
    /* mappa del giocatore non più in libreria: focus DM */
    targetFloorId = dmFloorId; view.floorId = targetFloorId;
  }
  var scene = scene43OfEntry(entry);
  if(!scene) return view;
  if(!Scene43.floorById(scene, targetFloorId) &&
     Scene43.materializeStructure){
    /* piano pigro non ancora materializzato: crealo ora, altrimenti
       il giocatore dentro riceverebbe l'esterno */
    var owner = (scene.structures || []).filter(function(st){
      return (st.floorIds || []).indexOf(targetFloorId) >= 0; })[0];
    if(owner){
      scene = Scene43.materializeStructure(scene, owner.id);
      entry.scene = scene;
    }
  }
  if(!Scene43.floorById(scene, targetFloorId)){
    if(entry.id === dmMapId && Scene43.floorById(scene, dmFloorId)){
      targetFloorId = dmFloorId; view.floorId = targetFloorId;
    }else return view;
  }
  view.scene = scene;
  view.sceneSnap = cachedSceneSnap43(scene, entry.id, targetFloorId);
  if(!view.sceneSnap) return view;
  view.floor = view.sceneSnap.floor;
  view.floorId = view.floor.id;
  view.offset = { x:view.floor.x || 0, y:view.floor.y || 0 };
  view.legacy = false;
  view.isDmFocus = entry.id === dmMapId && view.floorId === dmFloorId;
  return view;
}

/* [verbatim] publicDrawingObject43 — index.html:23573 */
function publicDrawingObject43(o){
  if(!o || o.hidden === true || o.secret === true) return null;
  if(o.type === "oggetto" && o.kind === "trappola") return null;
  if(o.type === "etichetta" && o.secret) return null;
  var out = { id:o.id, type:o.type };
  ["x","y","w","h","width","dir","size","open","kind","text",
   "rot","lvl","col","mat","label"].forEach(function(k){
    if(o[k] !== undefined) out[k] = o[k];
  });
  if(Array.isArray(o.points))
    out.points = o.points.map(function(p){ return [p[0], p[1]]; });
  return out;
}

/* [verbatim] drawingVisibleInFog43 — index.html:23586 */
function drawingVisibleInFog43(o, fog){
  if(!fog || fog.mode !== "fog") return true;
  if(o.type === "stanza")
    return ![[o.x,o.y],[o.x+o.w,o.y],[o.x,o.y+o.h],
             [o.x+o.w,o.y+o.h],[o.x+o.w/2,o.y+o.h/2]]
      .every(function(p){ return pointFogged({x:p[0],y:p[1]}, fog); });
  if((o.type === "muro" || o.type === "corridoio") &&
     Array.isArray(o.points) && o.points.length)
    return !o.points.every(function(p){
      return pointFogged({ x:p[0], y:p[1] }, fog); });
  if(o.type === "porta"){
    var ang=(o.rot ? o.rot : (o.dir==="v"?90:0))*Math.PI/180;
    var nx=-Math.sin(ang), ny=Math.cos(ang), off=(o.size||50)*.38;
    return [[o.x,o.y],[o.x+nx*off,o.y+ny*off],
            [o.x-nx*off,o.y-ny*off]]
      .some(function(pt){
        return !pointFogged({x:pt[0],y:pt[1]}, fog);
      });
  }
  return !pointFogged({ x:o.x, y:o.y }, fog);
}

/* [verbatim] offsetFog43 — index.html:21241 */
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

/* [verbatim] drawingForView43 — index.html:23616 */
function drawingForView43(view){
  if(view.legacy || view.isDmFocus){
    /* piano del DM: disegno vivo dell'editor, filtrato come sempre */
    var objs = (state.drawing && Array.isArray(state.drawing.objects))
      ? state.drawing.objects : [];
    return objs.filter(function(o){
      return o && drawingVisibleInFog43(o, state.fog);
    }).map(publicDrawingObject43).filter(Boolean);
  }
  /* altro piano: elementi già filtrati da snapshotSceneForPlayer
     (segreti, nascosti e nebbia del piano), proiettati in legacy
     e traslati sull'impronta come nella vista DM */
  var drawing = Scene43.elementsToDrawing(
    { elements:view.sceneSnap.elements }, view.floorId);
  return drawing.objects.map(function(o){
    var c = Object.assign({}, o);
    if(isFinite(c.x)) c.x += view.offset.x;
    if(isFinite(c.y)) c.y += view.offset.y;
    if(Array.isArray(c.points))
      c.points = c.points.map(function(p){
        return [p[0] + view.offset.x, p[1] + view.offset.y]; });
    return publicDrawingObject43(c);
  }).filter(Boolean);
}

/* [verbatim] buildPlayerSnapshot — index.html:23640 */
function buildPlayerSnapshot(opts){
  installSessionPersonalizeFloor43();
  var view = resolvePlayerView43(opts || pendingPlayerSnapshotOpts43);
  var entryMap = (view.entry && view.entry.map) || state.map || {};
  var map = view.legacy ? (state.map || {}) : entryMap;
  var grid = state.grid || {};
  var initiativeState = state.initiative || {};
  var fogLocal = view.legacy ? state.fog
    : (view.floor && view.floor.fog) || { mode:"none", ops:[] };
  var entityOnView = function(ent){
    if(!ent) return false;
    if(view.legacy) return true;
    var loc = tokenLoc43(ent, view.dmMapId);
    return loc.mapId === view.mapId && loc.floorId === view.floorId;
  };
  var entityFogged = function(ent){
    var tok = (ent && ent.token) || {};
    if(view.legacy || view.isDmFocus)
      return pointFogged({ x:tok.x, y:tok.y }, state.fog);
    var loc = tokenLoc43(ent, view.dmMapId);
    return pointFogged({ x:loc.x, y:loc.y }, fogLocal);
  };
  var tokens = allEntities().filter(function(e){
    return e.obj && e.obj.visible !== false &&
      entityOnView(e.obj) && !entityFogged(e.obj);
  }).map(function(e){
    var o = e.obj, tok = o.token || {};
    var loc = tokenLoc43(o, view.dmMapId);
    var pos = (view.legacy || view.isDmFocus)
      ? { x:isFinite(tok.x) ? tok.x : 0, y:isFinite(tok.y) ? tok.y : 0 }
      : { x:loc.x + view.offset.x, y:loc.y + view.offset.y };
    var lf = typeof v22SnapshotTokenFields === "function"
      ? v22SnapshotTokenFields(o, state.clock) : null;
    return {
      /* 3.2: id anche delle creature VISIBILI (nascoste/sotto nebbia
         sono già escluse sopra): serve a indicare il bersaglio.
         È un id opaco, nessun dato segreto. */
      id: String(o.id || ""),
      name: String(o.name || ""), color: o.color,
      x: pos.x, y: pos.y,
      /* luce/elevazione della pedina visibile (come il wrapper
         light-mobile, ma per id e anche sugli altri piani) */
      elev: lf ? lf.elev : undefined,
      light: lf ? lf.light : undefined,
      portrait: e.kind === "char" && o.portrait && DATA_IMG_RE.test(o.portrait) ? o.portrait : "",
      hpPct: e.kind === "char" && o.hpMax ? Math.round(clamp(o.hp / o.hpMax * 100, 0, 100)) : null,
      hpBand: e.kind === "char" ? null :
        (o.hp <= 0 ? "sconfitto" : o.hp / Math.max(1, o.hpMax) <= .3 ? "grave" :
         o.hp / Math.max(1, o.hpMax) <= .6 ? "ferito" : "sano"),
      conditions: Array.isArray(o.conditions) ? o.conditions.slice() : [],
      defeated: o.hp <= 0,
      /* aspetto 3D scelto dal DM (modello/arma/colori): solo pedine
         già visibili, campi sanificati, nessun segreto */
      look3d: (function(){
        var look = sanitizeLook3d(o.look3d) || {};
        var aura = o.look3d && o.look3d.aura;
        if(aura && ["anello","fiamme","freddo","veleno","sacro",
                    "ombra","arcano"].indexOf(aura.kind) >= 0){
          var inten = parseFloat(aura.intensity);
          look.aura = { kind:aura.kind,
            color:/^#[0-9a-f]{6}$/i.test(aura.color || "")
              ? String(aura.color).toLowerCase() : "#ffb042",
            intensity:isFinite(inten)
              ? clamp(inten > 1 ? inten/100 : inten, 0, 1) : .7 };
        }
        return Object.keys(look).length ? look : undefined;
      })(),
      rot: ((tok.rot || 0) % 360 + 360) % 360,
      scalePct: clamp(tok.scalePct || 100, 40, 300),
      isChar: e.kind === "char"
    };
  });
  var entityHiddenForPlayers = function(ent){
    /* nascosta, su un'altra mappa/piano, o sotto la nebbia di
       QUESTO piano: iniziativa e cronologia non la nominano */
    if(!ent || ent.visible === false) return true;
    if(!entityOnView(ent)) return true;
    return entityFogged(ent);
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
  var exterior = view.legacy || view.floorId === "esterno";
  var floorName = view.floor && view.floorId !== "esterno"
    ? view.floor.name : "";
  return {
    campaignName: state.campaignName || "Campagna",
    /* Fondale: immagine/schizzo solo all'esterno; dentro un piano
       il fondale è neutro (l'esterno non trapela). Il seme della
       scena non viaggia mai; map.seed resta solo per lo schizzo
       legacy/migrato, dove genera solo i tratti del fondale. */
    map: { type: exterior ? (map.type || "blank") : "blank",
           seed: exterior && (view.legacy ||
                   (view.sceneSnap && view.sceneSnap.kind === "natura"))
             ? map.seed : 0,
           name: (map.name || (view.sceneSnap && view.sceneSnap.name) ||
                  "Mappa") + (floorName ? " \u00b7 " + floorName : ""),
           image: exterior ? (map.image || "") : "",
           w: view.sceneSnap ? view.sceneSnap.w : map.w,
           h: view.sceneSnap ? view.sceneSnap.h : map.h },
    floor: view.floor ? { id:view.floor.id, name:view.floor.name,
                          level:view.floor.level } : null,
    scene: view.sceneSnap ? {
      v: view.sceneSnap.v, kind: view.sceneSnap.kind,
      name: view.sceneSnap.name, w: view.sceneSnap.w,
      h: view.sceneSnap.h, base: view.sceneSnap.base,
      floor: deepClone(view.sceneSnap.floor),
      structures: deepClone(view.sceneSnap.structures || [])
    } : null,
    drawing: { objects: drawingForView43(view) },
    fog: (view.legacy || view.isDmFocus)
      ? deepClone(state.fog || { mode:"none", ops: [] })
      : offsetFog43(fogLocal, view.offset.x, view.offset.y),
    /* sagome del DM: solo sul piano che sta guardando */
    templates: (view.legacy || view.isDmFocus)
      ? deepClone((Array.isArray(state.templates) ? state.templates : [])
          .filter(function(t){
            return t && !pointFogged({ x:t.x, y:t.y }, state.fog); }))
      : [],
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

/* [verbatim] buildPlayerSnapshotForPlayer43 — index.html:23860 */
function buildPlayerSnapshotForPlayer43(player){
  var charId = typeof player === "string" ? player
    : (player && player.charId) || "";
  var prev = pendingPlayerSnapshotOpts43;
  pendingPlayerSnapshotOpts43 = charId ? { charId:charId } : null;
  try{ return buildPlayerSnapshot(pendingPlayerSnapshotOpts43); }
  finally{ pendingPlayerSnapshotOpts43 = prev; }
}

/* [verbatim] installSessionPersonalizeFloor43 — index.html:23873 */
function installSessionPersonalizeFloor43(){
  if(typeof sessionPersonalize !== "function" ||
     sessionPersonalize.__floor43Wrapped) return;
  var orig = sessionPersonalize;
  var wrapped = function(player, snap){
    var mine = snap;
    try{ mine = buildPlayerSnapshotForPlayer43(player); }
    catch(e){ mine = snap; }
    return orig(player, mine);
  };
  wrapped.__floor43Wrapped = true;
  sessionPersonalize = wrapped;
}

/* [verbatim] playerViewsFingerprint43 — index.html:23890 */
function playerViewsFingerprint43(){
  try{
    var parts = [state.currentMapId || "",
      typeof activeFloorId !== "undefined" ? activeFloorId : ""];
    (Array.isArray(state.maps) ? state.maps : []).forEach(function(m){
      if(!m) return;
      var sc = m.scene || (m.map && m.map.scene);
      parts.push(m.id + ":" + (sc
        ? (sc.floors || []).map(function(f){
            return f.id + "/" + (f.fog && f.fog.ops ? f.fog.ops.length : 0);
          }).join(",") + ":" + (sc.elements || []).length
        : "-"));
    });
    allEntities().forEach(function(e){
      var o = e.obj || {}, loc = tokenLoc43(o, state.currentMapId);
      parts.push([o.id, loc.mapId, loc.floorId, Math.round(loc.x),
        Math.round(loc.y), o.visible === false ? 0 : 1, o.hp,
        (o.conditions || []).join("+")].join(":"));
    });
    return parts.join("|");
  }catch(e){ return ""; }
}

/* [verbatim] snapshotFingerprint — index.html:23918 */
function snapshotFingerprint(snap){
  try{
    var light = {
      campaignName: snap.campaignName, round: snap.round,
      map: { type:snap.map.type, seed:snap.map.seed, name:snap.map.name,
             w:snap.map.w, h:snap.map.h,
             image: snap.map.image
               ? snap.map.image.length + ":" + snap.map.image.slice(-24) : "" },
      floor: snap.floor || null,
      structures: snap.scene && snap.scene.structures
        ? snap.scene.structures.map(function(st){
            return st.id + ":" + (st.roofVisibility
              ? st.roofVisibility.opacity : ""); })
        : [],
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

/* [verbatim] CODE_RE — index.html:64077 */
var CODE_RE = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{10}$/;

/* [verbatim] parseInvite — index.html:64078 */
function parseInvite(text){
  var raw = String(text == null ? "" : text).trim();
  if(!raw) return "";
  var m = raw.match(/join[=\/]([A-Za-z0-9-]{5,})/i);
  var cand = m ? m[1] : raw;
  cand = cand.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if(CODE_RE.test(cand)) return cand;
  /* link/codice incollato con altro testo attorno: cerca la sequenza */
  var all = raw.toUpperCase().replace(/[^A-Z0-9]/g, " ").split(/\s+/);
  for(var i = 0; i < all.length; i++)
    if(CODE_RE.test(all[i])) return all[i];
  var joined = raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
  for(var j = 0; j + 10 <= joined.length; j++){
    var slice = joined.slice(j, j + 10);
    if(CODE_RE.test(slice) && /join/i.test(raw)) return slice;
  }
  return "";
}

/* [verbatim] formatCode — index.html:64096 */
function formatCode(code){
  code = String(code || "");
  return code.length > 5 ? code.slice(0,5) + "-" + code.slice(5) : code;
}

/* [verbatim] permissionsOf — index.html:64100 */
function permissionsOf(snap){
  var p = (snap && ((snap.you && snap.you.permissions) ||
                    snap.permissions)) || {};
  return { move: p.move === true, dice: p.dice === true,
           target: p.target === true };
}

/* [verbatim] formulaFromPrep — index.html:64106 */
function formulaFromPrep(prep, mod){
  var parts = [], total = 0;
  [100,20,12,10,8,6,4].forEach(function(s){
    var n = Math.max(0, Math.min(20, (prep && prep[s]) | 0));
    if(n){ parts.push(n + "d" + s); total += n; }
  });
  if(!total) return "";
  var f = parts.join("+");
  mod = Math.max(-99, Math.min(99, mod | 0));
  if(mod > 0) f += "+" + mod; else if(mod < 0) f += String(mod);
  return f;
}

/* [verbatim] phaseOf — index.html:64118 */
function phaseOf(statusText, welcomed, connecting){
  if(welcomed) return 4;
  var m = /Fase\s*(\d)\s*\/\s*4/i.exec(String(statusText || ""));
  if(m) return Math.max(1, Math.min(4, +m[1]));
  return connecting ? 1 : 0;
}

/* [verbatim] num — index.html:64124 */
function num(v, d){ v = +v; return isFinite(v) ? v : (d || 0); }

/* [verbatim] str — index.html:64125 */
function str(v, n){ return String(v == null ? "" : v).slice(0, n || 200); }

/* [verbatim] dataImg — index.html:64126 */
function dataImg(v){
  return (typeof v === "string" &&
    /^data:image\/(png|jpe?g|gif|webp);base64,/i.test(v)) ? v : "";
}

/* [verbatim] cleanPoints — index.html:64130 */
function cleanPoints(points){
  if(!Array.isArray(points)) return [];
  return points.slice(0, 400).map(function(p){
    return [num(p && p[0]), num(p && p[1])];
  });
}

/* [verbatim] cleanDrawingObject — index.html:64136 */
function cleanDrawingObject(o){
  if(!o || typeof o !== "object") return null;
  if(o.secret) return null;
  if(o.type === "oggetto" && o.kind === "trappola") return null;
  var types = { stanza:1, corridoio:1, muro:1, porta:1, oggetto:1,
                etichetta:1 };
  if(!types[o.type]) return null;
  return { type:o.type, x:num(o.x), y:num(o.y), w:num(o.w), h:num(o.h),
    points:cleanPoints(o.points), dir:str(o.dir, 4), size:num(o.size),
    kind:str(o.kind, 40), text:str(o.text, 200), label:str(o.label, 200),
    name:str(o.name, 120),
    color:/^#[0-9a-f]{6}$/i.test(o.color || "") ? o.color : "",
    width:num(o.width), seed:num(o.seed) };
}

/* [verbatim] cleanFog — index.html:64150 */
function cleanFog(fog){
  if(!fog || fog.mode !== "fog" || !Array.isArray(fog.ops))
    return { mode:"none", ops:[] };
  return { mode:"fog", ops:fog.ops.slice(0, 600).map(function(op){
    var s = (op && op.shape) || {};
    var shape = { type:str(s.type, 20), x:num(s.x), y:num(s.y),
      w:num(s.w), h:num(s.h), r:num(s.r), cell:num(s.cell),
      runs:Array.isArray(s.runs) ? s.runs.slice(0, 400).map(function(r){
        return Array.isArray(r) ? r.slice(0, 4).map(function(v){
          return num(v); }) : [];
      }) : [] };
    return { op: op && op.op === "hide" ? "hide" : "reveal", shape:shape };
  }) };
}

/* [verbatim] cleanLook3d — index.html:64164 */
function cleanLook3d(raw){
  if(!raw || typeof raw !== "object") return undefined;
  var id=function(v){ return typeof v==="string" && /^[a-z0-9-]{1,40}$/.test(v) ? v : ""; };
  var col=function(v){ return /^#[0-9a-f]{6}$/i.test(v||"") ? String(v).toLowerCase() : ""; };
  var out={};
  ["model","item","weapon","offhand"].forEach(function(k){ var v=id(raw[k]); if(v) out[k]=v; });
  ["color","color2"].forEach(function(k){ var v=col(raw[k]); if(v) out[k]=v; });
  if(raw.colors && typeof raw.colors==="object"){
    var cols={};
    ["corpo","vesti","armatura","capelli","arma"].forEach(function(k){
      var v=col(raw.colors[k]); if(v) cols[k]=v;
    });
    if(Object.keys(cols).length) out.colors=cols;
  }
  /* aura 4.3: kind noto, colore hex, intensità 0..1 */
  if(raw.aura && typeof raw.aura==="object" &&
     ["anello","fiamme","freddo","veleno","sacro","ombra","arcano"]
       .indexOf(raw.aura.kind) >= 0){
    var inten=parseFloat(raw.aura.intensity);
    out.aura={ kind:raw.aura.kind,
      color:col(raw.aura.color) || "#ffb042",
      intensity:isFinite(inten)
        ? Math.max(0, Math.min(1, inten > 1 ? inten/100 : inten))
        : .7 };
  }
  return Object.keys(out).length ? out : undefined;
}

/* [verbatim] sanitizeSnapshot — index.html:64191 */
function sanitizeSnapshot(snap){
  if(!snap || typeof snap !== "object" || !snap.map ||
     typeof snap.map !== "object") return null;
  var map = snap.map;
  var you = null;
  if(snap.you && typeof snap.you === "object" && snap.you.charId){
    var sh = (snap.you.sheet && typeof snap.you.sheet === "object")
      ? snap.you.sheet : {};
    var stats = {};
    ["FOR","DES","COS","INT","SAG","CAR"].forEach(function(k){
      if(sh.stats && isFinite(+sh.stats[k])) stats[k] = +sh.stats[k];
    });
    you = { charId:str(snap.you.charId, 80), name:str(snap.you.name, 80),
      canMove: snap.you.canMove === true &&
               permissionsOf(snap).move,
      permissions: permissionsOf(snap),
      sheet:{ name:str(sh.name, 80), cls:str(sh.cls, 80),
        level:num(sh.level, 1), subclass:str(sh.subclass, 80),
        background:str(sh.background, 120), feat:str(sh.feat, 120),
        hp:num(sh.hp), hpMax:num(sh.hpMax), ac:num(sh.ac),
        speed:num(sh.speed), stats:stats,
        conditions:Array.isArray(sh.conditions)
          ? sh.conditions.slice(0, 20).map(function(c){ return str(c, 60); })
          : [],
        conc:str(sh.conc, 120), attackName:str(sh.attackName, 80),
        attackBonus:isFinite(+sh.attackBonus) ? +sh.attackBonus : 0,
        attackDamage:str(sh.attackDamage, 40), gold:num(sh.gold),
        inventory:Array.isArray(sh.inventory)
          ? sh.inventory.slice(0, 40).map(function(it){
              return { name:str(it && it.name, 80),
                       qty:num(it && it.qty, 1) }; }) : [],
        spells:Array.isArray(sh.spells)
          ? sh.spells.slice(0, 40).map(function(sp){
              return { name:str(sp && sp.name, 80),
                       level:sp && sp.level, formula:str(sp && sp.formula, 40) };
            }) : [],
        spellSlots:Array.isArray(sh.spellSlots)
          ? sh.spellSlots.slice(0, 12).map(function(sl){
              return { max:num(sl && sl.max), used:num(sl && sl.used) };
            }) : [] } };
  }
  return {
    campaignName:str(snap.campaignName, 120) || "Campagna",
    map:{ type:["image","sketch","blank"].indexOf(map.type) >= 0
            ? map.type : "blank",
      seed:num(map.seed), name:str(map.name, 120) || "Mappa",
      image:dataImg(map.image),
      imageOmittedNet: map.imageOmittedNet === true,
      imageOmitted: map.imageOmitted === true,
      w:Math.max(100, num(map.w, 1600)), h:Math.max(100, num(map.h, 1100)) },
    drawing:{ objects:(snap.drawing && Array.isArray(snap.drawing.objects)
        ? snap.drawing.objects : []).slice(0, 800)
        .map(cleanDrawingObject).filter(Boolean) },
    fog:cleanFog(snap.fog),
    templates:(Array.isArray(snap.templates) ? snap.templates : [])
      .slice(0, 60).map(function(t){
        return { type:str(t && t.type, 30), kind:str(t && t.kind, 30),
          x:num(t && t.x), y:num(t && t.y), r:num(t && t.r),
          w:num(t && t.w), h:num(t && t.h), angle:num(t && t.angle),
          dir:num(t && t.dir),
          color:/^#[0-9a-f]{6}$/i.test((t && t.color) || "")
            ? t.color : "" };
      }),
    grid:{ on:!!(snap.grid && snap.grid.on),
           size:Math.max(10, num(snap.grid && snap.grid.size, 50)) },
    tokens:(Array.isArray(snap.tokens) ? snap.tokens : [])
      .filter(function(t){ return t && t.visible !== false; })
      .slice(0, 200).map(function(t){
        return { id:str(t.id, 80), name:str(t.name, 80),
          color:/^#[0-9a-f]{6}$/i.test(t.color || "") ? t.color : "#888888",
          x:num(t.x), y:num(t.y), portrait:dataImg(t.portrait),
          hpPct:isFinite(+t.hpPct) && t.hpPct != null
            ? Math.max(0, Math.min(100, +t.hpPct)) : null,
          hpBand:["sano","ferito","grave","sconfitto"].indexOf(t.hpBand) >= 0
            ? t.hpBand : null,
          conditions:Array.isArray(t.conditions)
            ? t.conditions.slice(0, 20).map(function(c){
                return str(c, 60); }) : [],
          defeated:!!t.defeated, look3d:cleanLook3d(t.look3d),
          isChar:!!t.isChar };
      }),
    handouts:(Array.isArray(snap.handouts) ? snap.handouts : [])
      .slice(0, 40).map(function(h){
        return { id:str(h && h.id, 80), title:str(h && h.title, 160),
          text:str(h && h.text, 4000), image:dataImg(h && h.image) };
      }),
    initiative:(Array.isArray(snap.initiative) ? snap.initiative : [])
      .slice(0, 60).map(function(en){
        return { name:str(en && en.name, 80), init:num(en && en.init),
                 active:!!(en && en.active) };
      }),
    factions:(Array.isArray(snap.factions) ? snap.factions : [])
      .slice(0, 20).map(function(f){
        return { name:str(f && f.name, 120), goal:str(f && f.goal, 300),
          clock:num(f && f.clock), max:num(f && f.max) };
      }),
    round:Math.max(1, num(snap.round, 1)),
    history:(Array.isArray(snap.history) ? snap.history : [])
      .slice(0, 12).map(function(h){
        return { total:num(h && h.total), label:str(h && h.label, 160),
          name:str(h && h.name, 120), important:!!(h && h.important),
          formula:str(h && h.formula, 40), detail:str(h && h.detail, 300) };
      }),
    updatedAt:num(snap.updatedAt),
    permissions:permissionsOf(snap),
    you:you
  };
}

module.exports = { configure: configure, findEntity: findEntity, allEntities: allEntities, pointInShape: pointInShape, pointFogged: pointFogged, buildPlayerSnapshot: buildPlayerSnapshot, snapshotFingerprint: snapshotFingerprint, parseInvite: parseInvite, formatCode: formatCode, permissionsOf: permissionsOf, formulaFromPrep: formulaFromPrep, phaseOf: phaseOf, cleanDrawingObject: cleanDrawingObject, cleanFog: cleanFog, cleanLook3d: cleanLook3d, sanitizeSnapshot: sanitizeSnapshot };
