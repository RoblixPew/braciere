/* ---------- vista giocatori: snapshot senza segreti ----------
   Costruzione difensiva: uno stato parziale o di una versione precedente
   non deve mai far fallire la pubblicazione (in nativo la finestra
   giocatori resterebbe in attesa senza alcun segnale). Ciò che manca
   diventa vuoto; ciò che è segreto (pedine nascoste, spilli, note,
   schede, diario di campagna) non entra mai nello snapshot:
   lo snapshot è costruito per elenco esplicito di campi e il
   diario (state.diary) non è tra questi. */
/* ---------- 4.3: snapshot per piano ----------
   Ogni giocatore riceve SOLO il piano del suo personaggio
   (token.loc): party diviso interno/esterno = snapshot diversi.
   La finestra giocatori locale e gli spettatori senza personaggio
   seguono il focus del DM (mappa+piano attivi). La scena si legge
   con Scene43.snapshotSceneForPlayer/snapshotFloorFor: mai seme
   della scena, mai strutture grezze, mai segreti, mai altri piani.
   Il disegno viaggia nella proiezione legacy (drawing.objects in
   coordinate canvas, interno traslato sull'impronta) così il
   protocollo giocatori esistente lo rende senza modifiche. */
var pendingPlayerSnapshotOpts43 = null;
var sceneSnapCache43 = { scene:null, mapId:"", floorId:"", key:"", snap:null };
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
/* Oggetto disegno pubblico: solo campi legacy noti. Via portali,
   strutture, stanze, segreti e nascosti anche dal percorso DM. */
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
function offsetFog43(fog, dx, dy){
  var out = deepClone(fog || { mode:"none", ops:[] });
  if((!dx && !dy) || out.mode !== "fog") return out;
  (out.ops || []).forEach(function(op){
    var sh = op && op.shape; if(!sh) return;
    if(sh.type === "rect" || sh.type === "circle"){ sh.x += dx; sh.y += dy; }
  });
  return out;
}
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
/* Snapshot personale di un giocatore collegato (o di un charId):
   il piano del suo personaggio. Passa dal buildPlayerSnapshot
   globale così i wrapper esistenti (orologio/visioni, luce)
   restano applicati; pendingPlayerSnapshotOpts43 copre il wrapper
   che non inoltra gli argomenti. */
function buildPlayerSnapshotForPlayer43(player){
  var charId = typeof player === "string" ? player
    : (player && player.charId) || "";
  var prev = pendingPlayerSnapshotOpts43;
  pendingPlayerSnapshotOpts43 = charId ? { charId:charId } : null;
  try{ return buildPlayerSnapshot(pendingPlayerSnapshotOpts43); }
  finally{ pendingPlayerSnapshotOpts43 = prev; }
}
/* La personalizzazione esistente (sessionPersonalize in 09-dm)
   riceveva lo snapshot unico del focus DM: la avvolgiamo una volta
   sola perché ogni giocatore riceva prima il SUO piano, poi la
   sua scheda/permessi come sempre. Senza personaggio assegnato
   (spettatore/in attesa) resta il focus del DM. */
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
/* Impronta delle viste sugli altri piani/mappe: se si muove una
   pedina dentro un edificio mentre il DM guarda fuori, lo snapshot
   del focus non cambia ma quello del giocatore dentro sì, e la
   pubblicazione non deve essere dedupata via. */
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
  /* 4.3: l'impronta copre anche le viste sugli altri piani, così un
     movimento dentro un edificio ripubblica ai giocatori dentro
     anche se il focus del DM (snapshot locale) non è cambiato */
  if(fp !== null) fp += "|" + playerViewsFingerprint43();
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
  /* Sessione giocatori collegati: base = focus DM, poi la
     personalizzazione per piano di ciascun giocatore (wrap sopra).
     La finestra locale qui sopra resta sul focus del DM. */
  installSessionPersonalizeFloor43();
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
  /* Guardia difensiva 4.3: eventi nati sull'overlay 3D non
     muovono la mappa 2D giocatori sottostante. */
  var fromMap3d = function(e){
    return !!(e && e.target && e.target.closest &&
      e.target.closest(".b3d-wrap,.b3d-bar,.b3d-panel," +
                       ".b3d-build,.b3d-help,.b3d-resize-handle"));
  };
  screen.mapEl.addEventListener("pointerdown", function(e){
    if(fromMap3d(e)) return;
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
    if(fromMap3d(e)) return;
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
    if(fromMap3d(e)) return;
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
    if(fromMap3d(e)) return;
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

