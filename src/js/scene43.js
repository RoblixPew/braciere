"use strict";
/* =====================================================================
   Braciere 4.3.0 — SCENA A PIANI / PRESET / GENERATORI (modello puro)
   ---------------------------------------------------------------------
   Unico modello di scena per mappa, preset ed editor:

     entry.scene = { v:2, kind, seed, name, w, h,
                     base:{type,terrain,seed}, entrance:{floorId,x,y},
                     floors:[], structures:[], elements:[] }
     floor     = { id, name, level, structureId, x, y, w, h,
                   fog:{mode,ops}, hidden }
                   Coordinate proprie: un interno vive in 0..w / 0..h;
                   x,y è l'offset dell'impronta nella scena (esterno 0,0).
     structure = { id, type, name, seed, x, y, w, h, rot,
                   roof:{style,color,overhang}, wallColor, material,
                   floorIds:[], inhabitants:[], shopType,
                   lazy:{seed,floors,materialized} }
                   type: casa|taverna|tempio|torre|bottega|rovina|fortezza
     element   = { id, floorId, structureId, kind, objKind, x, y, w, h,
                   points, width, dir, size, open, rot, lvl, col, mat,
                   text, label, secret, hidden, room:{name,purpose},
                   portal:{kind,toMapId,toFloorId,x,y,open,locked,
                           secret,label} }
                   kind: stanza|corridoio|strada|acqua|muro|porta|portale|
                         finestra|struttura|oggetto|etichetta
                   portal.kind: porta|scala|cancello|segreta (unificati)
     token.loc = { mapId, floorId, x, y, rot, scalePct }
                   (token.x/y/rot/scalePct restano specchi per il legacy)

   Interni pigri: una struttura non materializzata conserva solo
   seme+tipo+impronta; materializeStructure() genera piani/stanze/
   arredi in modo deterministico alla prima entrata. Una città da
   30 case pesa quindi poco finché non si entra nelle case.

   Tutto qui è puro e deterministico dal seme (niente Date/Math.random
   nei builder): stesso seme = stessa scena, byte per byte. In Node:
   module.exports; nel browser: window.Scene43 (+ globali di comodo
   sanitizeScene/migrateEntryScene/... usati da persistenza e tavolo).
   Il rendering (2D/3D, fade del tetto) è di altri moduli: qui stanno
   dati e funzioni di visibilità.
   ===================================================================== */
(function (global) {

  /* ---------------- utilità pure ---------------- */
  function clamp(v, lo, hi) {
    v = +v; if (!isFinite(v)) v = lo;
    return Math.min(hi, Math.max(lo, v));
  }
  function num(v, d) { return isFinite(+v) && v !== null && v !== "" && typeof v !== "boolean" ? +v : d; }
  function int(v, d) { return Math.round(num(v, d)); }
  function str(v, n) { return String(v == null ? "" : v).slice(0, n || 80); }
  function clone(o) { return o == null ? o : JSON.parse(JSON.stringify(o)); }
  function hashSeed(s) {
    var h = 2166136261 >>> 0, t = String(s == null ? "" : s);
    for (var i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function rngFrom(seedText) { return mulberry32(hashSeed(seedText)); }
  function pick(rng, arr) { return arr[Math.floor(rng() * arr.length) % arr.length]; }
  function ri(rng, lo, hi) { return lo + Math.floor(rng() * (hi - lo + 1)); }
  function shuffle(rng, arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(rng() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  var ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
  var COL_RE = /^#[0-9a-f]{6}$/i;
  function okId(v) { return typeof v === "string" && ID_RE.test(v) ? v : null; }
  function okCol(v) { return COL_RE.test(v || "") ? String(v).toLowerCase() : null; }

  /* Tetti dichiarati: il sanitize non deve mai far sparire al reload
     ciò che preset/editor hanno creato. Città 30 case materializzate:
     ~30×(2 piani×~70 elementi)+esterno ≈ 4.500 elementi totali. */
  var CAPS = {
    floors: 96, structures: 160,
    elementsPerFloor: 4000, elementsTotal: 24000,
    inhabitantsPerStructure: 24, fogOpsPerFloor: 1500,
    pointsPerElement: 400, roomsPerFloor: 64
  };

  var STRUCTURE_TYPES = ["casa", "taverna", "tempio", "torre", "bottega",
    "rovina", "fortezza"];
  var ELEMENT_KINDS = ["stanza", "corridoio", "strada", "acqua", "muro",
    "porta", "portale", "finestra", "struttura", "oggetto", "etichetta"];
  var PORTAL_KINDS = ["porta", "scala", "cancello", "segreta"];
  var ROOF_STYLES = ["due-falde", "quattro-falde", "piatto", "cupola", "nessuno"];
  var MATERIALS = ["pietra", "legno", "marmo", "terracotta", "ferro", "oro",
    "acciaio-neon", "vetro-arcano"];
  var OBJECT_KINDS = ["torcia", "tavolo", "cassa", "scala", "trappola",
    "altare", "baule", "barile", "sedia", "albero", "roccia", "colonna",
    "tetto", "muro", "finestra", "cancello", "ponte", "tenda", "camino",
    "pozzo", "fontana", "trono", "letto", "libreria", "tappeto", "sacco",
    "pentolone", "gabbia", "carro", "barca", "braciere", "lampione",
    "statua", "sarcofago", "lapide", "stele", "cristallo", "incudine",
    "rastrelliera", "bersaglio", "pino", "palma", "albero-morto",
    "cespuglio", "fungo", "fuoco"];
  var PRESET_KINDS = ["citta", "villaggio", "porto", "isola", "dungeon",
    "casa", "taverna", "tempio", "torre", "bottega", "rovina", "fortezza",
    "natura", "accampamento"];
  var EXTERIOR_ID = "esterno";

  /* ---------------- sanitize (idempotente, mai bloccante) ---------------- */
  function sanitizeFog(raw) {
    var out = { mode: "none", ops: [] };
    if (!raw || raw.mode !== "fog" || !Array.isArray(raw.ops)) return out;
    out.mode = "fog";
    raw.ops.slice(0, CAPS.fogOpsPerFloor).forEach(function (op) {
      if (!op || (op.op !== "reveal" && op.op !== "hide") || !op.shape) return;
      var s = op.shape;
      var n = function (v) { return clamp(num(v, 0), -4000, 12000); };
      if (s.type === "rect") {
        out.ops.push({ op: op.op, shape: { type: "rect", x: n(s.x), y: n(s.y),
          w: clamp(num(s.w, 0), 0, 12000), h: clamp(num(s.h, 0), 0, 12000) } });
      } else if (s.type === "cells" && Array.isArray(s.runs)) {
        var runs = s.runs.slice(0, 4000).filter(function (r) {
          return Array.isArray(r) && r.length >= 3 &&
            isFinite(r[0]) && isFinite(r[1]) && isFinite(r[2]);
        }).map(function (r) {
          return [clamp(Math.round(r[0]), 0, 400),
                  clamp(Math.round(r[1]), 0, 400),
                  clamp(Math.round(r[2]), 0, 400)];
        }).filter(function (r) { return r[2] >= r[1]; });
        if (runs.length) out.ops.push({ op: op.op, shape: { type: "cells",
          cell: clamp(num(s.cell, 25), 4, 200), runs: runs } });
      } else {
        out.ops.push({ op: op.op, shape: { type: "circle", x: n(s.x), y: n(s.y),
          r: clamp(num(s.r, 50), 2, 4000) } });
      }
    });
    return out;
  }

  function sanitizePortal(raw) {
    if (!raw || typeof raw !== "object") return null;
    var kind = PORTAL_KINDS.indexOf(raw.kind) >= 0 ? raw.kind : "porta";
    var p = { kind: kind };
    var tm = okId(raw.toMapId), tf = okId(raw.toFloorId);
    if (tm) p.toMapId = tm;
    if (tf) p.toFloorId = tf;
    p.x = clamp(num(raw.x, 0), -4000, 12000);
    p.y = clamp(num(raw.y, 0), -4000, 12000);
    p.open = raw.open === true;
    if (raw.locked === true) p.locked = true;
    if (raw.secret === true || kind === "segreta") p.secret = true;
    if (raw.label) p.label = str(raw.label, 60);
    return p;
  }

  function sanitizeElement(raw, floorIds, structureIds) {
    if (!raw || typeof raw !== "object") return null;
    var kind = ELEMENT_KINDS.indexOf(raw.kind) >= 0 ? raw.kind : null;
    if (!kind) return null;
    var floorId = okId(raw.floorId);
    if (!floorId || (floorIds && !floorIds[floorId])) return null;
    var el = { id: okId(raw.id) || null, floorId: floorId, kind: kind };
    if (!el.id) return null;
    var sid = okId(raw.structureId);
    if (sid && (!structureIds || structureIds[sid])) el.structureId = sid;
    var n = function (v, d) { return clamp(num(v, d), -4000, 12000); };
    if (kind === "muro" || kind === "corridoio" || kind === "strada" || kind === "acqua") {
      if (!Array.isArray(raw.points) || raw.points.length < 2) return null;
      el.points = raw.points.slice(0, CAPS.pointsPerElement).map(function (p) {
        return [n(p && p[0], 0), n(p && p[1], 0)];
      });
      el.width = clamp(num(raw.width, kind === "muro" ? 12 : 50), 4, 400);
    } else {
      el.x = n(raw.x, 0); el.y = n(raw.y, 0);
      if (kind === "stanza" || kind === "struttura") {
        el.w = clamp(num(raw.w, 50), 10, 8000);
        el.h = clamp(num(raw.h, 50), 10, 8000);
      }
      if (kind === "porta" || kind === "portale" || kind === "finestra") {
        el.dir = raw.dir === "v" ? "v" : "h";
        el.size = clamp(num(raw.size, 50), 16, 300);
        el.open = raw.open === true;
      }
      if (kind === "oggetto") {
        el.objKind = OBJECT_KINDS.indexOf(raw.objKind) >= 0 ? raw.objKind
          : (OBJECT_KINDS.indexOf(raw.kind2) >= 0 ? raw.kind2 : "cassa");
        el.size = clamp(num(raw.size, 50), 16, 300);
      }
      if (kind === "etichetta") {
        el.text = str(raw.text, 48);
        if (!el.text.trim()) return null;
      }
    }
    if (raw.label) el.label = str(raw.label, 60);
    if (isFinite(raw.rot)) el.rot = ((Math.round(+raw.rot) % 360) + 360) % 360;
    if (isFinite(raw.lvl)) el.lvl = clamp(Math.round(+raw.lvl * 2) / 2, -3, 8);
    var col = okCol(raw.col); if (col) el.col = col;
    if (MATERIALS.indexOf(raw.mat) >= 0) el.mat = raw.mat;
    if (raw.secret === true) el.secret = true;
    if (raw.hidden === true) el.hidden = true;
    if (raw.room && typeof raw.room === "object") {
      el.room = { name: str(raw.room.name || "Stanza", 60),
                  purpose: str(raw.room.purpose || "", 40) };
    }
    var portal = sanitizePortal(raw.portal);
    if (portal) el.portal = portal;
    else if (kind === "portale") return null; /* portale senza destinazione: inutile */
    return el;
  }

  function sanitizeStructure(raw) {
    if (!raw || typeof raw !== "object") return null;
    var id = okId(raw.id); if (!id) return null;
    var type = STRUCTURE_TYPES.indexOf(raw.type) >= 0 ? raw.type : "casa";
    var roof = (raw.roof && typeof raw.roof === "object") ? raw.roof : {};
    var st = {
      id: id, type: type,
      name: str(raw.name || type, 80),
      seed: str(raw.seed == null ? id : raw.seed, 80),
      x: clamp(num(raw.x, 0), -4000, 12000),
      y: clamp(num(raw.y, 0), -4000, 12000),
      w: clamp(num(raw.w, 200), 60, 4000),
      h: clamp(num(raw.h, 160), 60, 4000),
      rot: ((int(raw.rot, 0) % 360) + 360) % 360,
      roof: {
        style: ROOF_STYLES.indexOf(roof.style) >= 0 ? roof.style
          : (type === "rovina" ? "nessuno" : "due-falde"),
        color: okCol(roof.color) || "#8a4a2b",
        overhang: clamp(num(roof.overhang, 14), 0, 80)
      },
      wallColor: okCol(raw.wallColor) || "#cbb693",
      material: MATERIALS.indexOf(raw.material) >= 0 ? raw.material : "pietra",
      floorIds: Array.isArray(raw.floorIds)
        ? raw.floorIds.filter(function (f) { return !!okId(f); }).slice(0, 12) : [],
      inhabitants: []
    };
    if (raw.shopType) st.shopType = str(raw.shopType, 40);
    if (Array.isArray(raw.inhabitants)) {
      st.inhabitants = raw.inhabitants.slice(0, CAPS.inhabitantsPerStructure)
        .filter(function (p) { return p && typeof p === "object" && p.name; })
        .map(function (p) {
          var o = { name: str(p.name, 60), role: str(p.role || "", 60),
            attitude: ["amichevole", "neutrale", "ostile"].indexOf(p.attitude) >= 0
              ? p.attitude : "neutrale" };
          if (p.secret) o.secret = str(p.secret, 300);
          if (p.npcId && okId(p.npcId)) o.npcId = p.npcId;
          return o;
        });
    }
    if (raw.lazy && typeof raw.lazy === "object") {
      st.lazy = { seed: str(raw.lazy.seed == null ? st.seed : raw.lazy.seed, 80),
        floors: clamp(int(raw.lazy.floors, 1), 1, 8),
        materialized: raw.lazy.materialized === true };
    }
    return st;
  }

  function sanitizeFloor(raw) {
    if (!raw || typeof raw !== "object") return null;
    var id = okId(raw.id); if (!id) return null;
    var f = {
      id: id, name: str(raw.name || "Piano", 80),
      level: clamp(int(raw.level, 0), -6, 12),
      x: clamp(num(raw.x, 0), -4000, 12000),
      y: clamp(num(raw.y, 0), -4000, 12000),
      w: clamp(num(raw.w, 1600), 100, 8000),
      h: clamp(num(raw.h, 1100), 100, 8000),
      fog: sanitizeFog(raw.fog)
    };
    var sid = okId(raw.structureId);
    if (sid) f.structureId = sid;
    if (raw.hidden === true) f.hidden = true;
    return f;
  }

  function sanitizeScene(raw) {
    if (!raw || typeof raw !== "object" || raw.v !== 2) return null;
    var scene = {
      v: 2,
      kind: PRESET_KINDS.indexOf(raw.kind) >= 0 ? raw.kind : "natura",
      seed: str(raw.seed == null ? "" : raw.seed, 80),
      name: str(raw.name || "Scena", 80),
      w: clamp(num(raw.w, 1600), 100, 8000),
      h: clamp(num(raw.h, 1100), 100, 8000),
      base: { type: ["blank", "image", "sketch", "preset"].indexOf(
                raw.base && raw.base.type) >= 0 ? raw.base.type : "blank",
              terrain: str((raw.base && raw.base.terrain) || "terra", 30),
              seed: int(raw.base && raw.base.seed, 0) },
      floors: [], structures: [], elements: []
    };
    var seen = {};
    (Array.isArray(raw.structures) ? raw.structures : [])
      .slice(0, CAPS.structures).forEach(function (s) {
        var st = sanitizeStructure(s);
        if (st && !seen["s:" + st.id]) { seen["s:" + st.id] = 1; scene.structures.push(st); }
      });
    (Array.isArray(raw.floors) ? raw.floors : [])
      .slice(0, CAPS.floors).forEach(function (f) {
        var fl = sanitizeFloor(f);
        if (fl && !seen["f:" + fl.id]) { seen["f:" + fl.id] = 1; scene.floors.push(fl); }
      });
    if (!scene.floors.length)
      scene.floors.push(sanitizeFloor({ id: EXTERIOR_ID, name: "Esterno",
        level: 0, w: scene.w, h: scene.h }));
    var floorIds = {}, structureIds = {};
    scene.floors.forEach(function (f) { floorIds[f.id] = 1; });
    scene.structures.forEach(function (s) { structureIds[s.id] = 1; });
    /* floorIds di struttura possono puntare a piani pigri non ancora
       materializzati: restano, sono il contratto del portale d'ingresso */
    var perFloor = {}, total = 0;
    (Array.isArray(raw.elements) ? raw.elements : []).forEach(function (e) {
      if (total >= CAPS.elementsTotal) return;
      var el = sanitizeElement(e, floorIds, structureIds);
      if (!el || seen["e:" + el.id]) return;
      perFloor[el.floorId] = (perFloor[el.floorId] || 0) + 1;
      if (perFloor[el.floorId] > CAPS.elementsPerFloor) return;
      seen["e:" + el.id] = 1; total++;
      scene.elements.push(el);
    });
    var ent = raw.entrance && typeof raw.entrance === "object" ? raw.entrance : null;
    scene.entrance = {
      floorId: ent && floorIds[ent.floorId] ? ent.floorId : scene.floors[0].id,
      x: clamp(num(ent && ent.x, scene.w / 2), -4000, 12000),
      y: clamp(num(ent && ent.y, scene.h / 2), -4000, 12000)
    };
    return scene;
  }

  /* token.loc: posizione canonica 4.3. token.x/y restano specchi. */
  function sanitizeTokenLoc(raw, fallback) {
    var f = fallback || {};
    var loc = {
      mapId: okId(raw && raw.mapId) || okId(f.mapId) || null,
      floorId: okId(raw && raw.floorId) || okId(f.floorId) || EXTERIOR_ID,
      x: clamp(num(raw && raw.x, num(f.x, 0)), -4000, 12000),
      y: clamp(num(raw && raw.y, num(f.y, 0)), -4000, 12000),
      rot: ((num(raw && raw.rot, num(f.rot, 0)) % 360) + 360) % 360,
      scalePct: clamp(num(raw && raw.scalePct, num(f.scalePct, 100)), 40, 300)
    };
    return loc;
  }
  function migrateTokenLoc(token, currentMapId) {
    token = token || {};
    if (token.loc && typeof token.loc === "object")
      return sanitizeTokenLoc(token.loc, { mapId: currentMapId,
        x: token.x, y: token.y, rot: token.rot, scalePct: token.scalePct });
    return sanitizeTokenLoc(null, { mapId: currentMapId, floorId: EXTERIOR_ID,
      x: token.x, y: token.y, rot: token.rot, scalePct: token.scalePct });
  }
  /* Applica loc al token mantenendo gli specchi legacy allineati. */
  function applyTokenLoc(token, loc) {
    token.loc = sanitizeTokenLoc(loc, token.loc || {});
    token.x = token.loc.x; token.y = token.loc.y;
    token.rot = token.loc.rot; token.scalePct = token.loc.scalePct;
    return token;
  }
  /* Scrive una posizione canvas aggiornando ANCHE token.loc.
     Bug dal vivo 4.3.0: il DM trascinava la pedina di un giocatore
     (in 3D si vedono tutte, anche chi è su un altro piano/mappa)
     scrivendo solo token.x/y; al save, syncTokenLocs ripristinava
     x/y da loc vecchio e la pedina tornava indietro.
     ctx: {mapId, floorId, offsetX, offsetY, adopt}
       adopt=true  (drag DM sulla mappa/piano attivi): la pedina
                   appartiene ora a quel piano, loc.x = x-offset.
       adopt=false (mossa del giocatore sul SUO piano): loc resta
                   sul suo piano, coordinate locali x-offset. */
  function setTokenPos(token, x, y, ctx) {
    ctx = ctx || {};
    token.x = x; token.y = y;
    var loc = sanitizeTokenLoc(token.loc, { x: x, y: y,
      rot: token.rot, scalePct: token.scalePct });
    if (ctx.adopt || !loc.mapId ||
        (loc.mapId === ctx.mapId && loc.floorId === ctx.floorId)) {
      if (ctx.mapId) loc.mapId = ctx.mapId;
      if (ctx.floorId) loc.floorId = ctx.floorId;
      loc.x = x - (ctx.offsetX || 0);
      loc.y = y - (ctx.offsetY || 0);
    } else if (ctx.preserveFloor) {
      loc.x = x - (ctx.offsetX || 0);
      loc.y = y - (ctx.offsetY || 0);
    }
    loc.rot = token.rot; loc.scalePct = token.scalePct;
    token.loc = sanitizeTokenLoc(loc, loc);
    return token;
  }

  /* ---------------- migrazione 4.2.1 -> scena v2 ----------------
     drawing.objects -> elements del piano esterno, 1:1 (rot/lvl/col/
     mat conservati); scala con link.mapId -> portale scala verso altra
     mappa; porta -> portale porta; mappa immagine/raster resta sfondo
     identico in entry.map (qui base.type="image", niente copia dati). */
  function elementFromDrawing(o, floorId) {
    if (!o || typeof o !== "object") return null;
    var el = { id: okId(o.id) || null, floorId: floorId || EXTERIOR_ID };
    if (!el.id) return null;
    if (o.type === "stanza") {
      el.kind = "stanza"; el.x = o.x; el.y = o.y; el.w = o.w; el.h = o.h;
    } else if (o.type === "corridoio" || o.type === "muro") {
      el.kind = o.type; el.points = o.points; el.width = o.width;
    } else if (o.type === "porta") {
      el.kind = "porta"; el.x = o.x; el.y = o.y;
      el.dir = o.dir; el.size = o.size; el.open = o.open === true;
      el.portal = { kind: o.secret === true ? "segreta" : "porta",
        toFloorId: el.floorId, x: o.x, y: o.y, open: el.open };
      if (o.secret === true) el.secret = true;
    } else if (o.type === "oggetto") {
      el.kind = "oggetto";
      el.objKind = OBJECT_KINDS.indexOf(o.kind) >= 0 ? o.kind : "cassa";
      el.x = o.x; el.y = o.y; el.size = o.size;
      if (el.objKind === "scala" && o.link && okId(o.link.mapId)) {
        el.kind = "portale"; el.dir = "h";
        el.portal = { kind: "scala", toMapId: o.link.mapId,
          x: o.link.x, y: o.link.y, open: true, label: o.link.label || "" };
      } else if (el.objKind === "cancello") {
        el.kind = "portale"; el.dir = "h";
        el.portal = { kind: "cancello", toFloorId: el.floorId,
          x: o.x, y: o.y, open: o.open === true };
      } else if (el.objKind === "finestra") {
        el.kind = "finestra"; el.dir = o.dir === "v" ? "v" : "h";
        el.open = o.open === true;
      }
    } else if (o.type === "etichetta") {
      el.kind = "etichetta"; el.x = o.x; el.y = o.y;
      el.text = o.text; if (o.secret === true) el.secret = true;
    } else return null;
    if (isFinite(o.rot)) el.rot = o.rot;
    if (isFinite(o.lvl)) el.lvl = o.lvl;
    if (o.col) el.col = o.col;
    if (o.mat) el.mat = o.mat;
    if (o.label) el.label = o.label;
    if (o.hidden === true) el.hidden = true;
    /* campi scena già presenti (proiezione runtime rientrata) */
    if (okId(o.structureId)) el.structureId = o.structureId;
    if (o.portal && typeof o.portal === "object") el.portal = o.portal;
    if (o.room && typeof o.room === "object") el.room = o.room;
    if (ELEMENT_KINDS.indexOf(o.sceneKind) >= 0) el.kind = o.sceneKind;
    return el;
  }

  function migrateEntryScene(entry) {
    entry = entry || {};
    var existing = sanitizeScene(entry.scene) ||
      sanitizeScene(entry.map && entry.map.scene);
    if (existing) return existing;
    var map = entry.map || {};
    var w = clamp(num(map.w, 1600), 100, 8000);
    var h = clamp(num(map.h, 1100), 100, 8000);
    var objects = (entry.drawing && Array.isArray(entry.drawing.objects))
      ? entry.drawing.objects : [];
    var scene = {
      v: 2, kind: "natura", seed: "migrata-" + (entry.id || "mappa"),
      name: str(entry.name || map.name || "Mappa", 80), w: w, h: h,
      base: { type: map.type === "image" ? "image"
              : map.type === "sketch" ? "sketch" : "blank",
              terrain: "terra", seed: int(map.seed, 0) },
      entrance: { floorId: EXTERIOR_ID, x: Math.round(w / 2), y: Math.round(h / 2) },
      floors: [{ id: EXTERIOR_ID, name: "Esterno", level: 0, x: 0, y: 0,
                 w: w, h: h, fog: sanitizeFog(entry.fog) }],
      structures: [],
      elements: objects.map(function (o) {
        return elementFromDrawing(o, EXTERIOR_ID);
      }).filter(Boolean)
    };
    return sanitizeScene(scene);
  }

  /* ---------------- proiezione verso il disegno legacy ----------------
     state.drawing resta la vista del piano attivo per editor/render
     2D esistenti; la scena è la fonte canonica. La proiezione porta
     con sé floorId/structureId/portal/sceneKind (runtime) così il
     rientro (mergeDrawingIntoScene) non perde i campi scena. */
  function drawingObjectFromElement(el) {
    var o = { id: el.id, sceneKind: el.kind, floorId: el.floorId };
    if (el.structureId) o.structureId = el.structureId;
    if (el.portal) o.portal = clone(el.portal);
    if (el.room) o.room = clone(el.room);
    if (el.label) o.label = el.label;
    if (el.secret) o.secret = true;
    if (el.hidden) o.hidden = true;
    if (el.kind === "stanza" || el.kind === "struttura") {
      o.type = "stanza"; o.x = el.x; o.y = el.y; o.w = el.w; o.h = el.h;
    } else if (el.kind === "muro" || el.kind === "corridoio" ||
               el.kind === "strada" || el.kind === "acqua") {
      o.type = el.kind === "muro" ? "muro" : "corridoio";
      o.points = clone(el.points); o.width = el.width;
    } else if (el.kind === "porta" || el.kind === "portale") {
      var pk = el.portal && el.portal.kind;
      if (pk === "scala") {
        o.type = "oggetto"; o.kind = "scala";
        o.x = el.x; o.y = el.y; o.size = el.size || 62;
        if (el.portal.toMapId) o.link = { mapId: el.portal.toMapId,
          x: el.portal.x, y: el.portal.y, label: el.portal.label || "" };
      } else if (pk === "cancello") {
        o.type = "oggetto"; o.kind = "cancello";
        o.x = el.x; o.y = el.y; o.size = el.size || 62;
      } else {
        o.type = "porta"; o.x = el.x; o.y = el.y;
        o.dir = el.dir || "h"; o.size = el.size || 50;
        o.open = el.open === true;
      }
    } else if (el.kind === "finestra") {
      o.type = "oggetto"; o.kind = "finestra";
      o.x = el.x; o.y = el.y; o.size = el.size || 50; o.dir = el.dir || "h";
    } else if (el.kind === "oggetto") {
      o.type = "oggetto"; o.kind = el.objKind || "cassa";
      o.x = el.x; o.y = el.y; o.size = el.size || 50;
    } else if (el.kind === "etichetta") {
      o.type = "etichetta"; o.x = el.x; o.y = el.y; o.text = el.text;
    } else return null;
    if (isFinite(el.rot)) o.rot = el.rot;
    if (isFinite(el.lvl)) o.lvl = el.lvl;
    if (el.col) o.col = el.col;
    if (el.mat) o.mat = el.mat;
    return o;
  }
  function elementsToDrawing(scene, floorId) {
    return { objects: (scene.elements || [])
      .filter(function (e) { return e.floorId === floorId; })
      .map(drawingObjectFromElement).filter(Boolean) };
  }
  /* Rientro modifiche editor: gli elementi del piano attivo vengono
     sostituiti dal disegno, ma i campi solo-scena (portal, struttura,
     stanza) sopravvivono per id. Gli altri piani non si toccano. */
  function mergeDrawingIntoScene(scene, floorId, drawing) {
    var next = clone(scene);
    var byId = {};
    next.elements.forEach(function (e) { byId[e.id] = e; });
    var objects = (drawing && Array.isArray(drawing.objects)) ? drawing.objects : [];
    var merged = objects.map(function (o) {
      var el = elementFromDrawing(o, floorId);
      if (!el) return null;
      if (el.portal && typeof el.open === "boolean") el.portal.open = el.open;
      var old = byId[el.id];
      if (old && old.floorId === floorId) {
        if (!el.portal && old.portal) el.portal = old.portal;
        if (!el.structureId && old.structureId) el.structureId = old.structureId;
        if (!el.room && old.room) el.room = old.room;
        if (old.kind === "struttura" && el.kind === "stanza") el.kind = "struttura";
        if (old.secret && el.kind !== "etichetta") el.secret = true;
      }
      return el;
    }).filter(Boolean);
    next.elements = next.elements.filter(function (e) {
      return e.floorId !== floorId;
    }).concat(merged);
    return sanitizeScene(next) || next;
  }

  /* ---------------- accessori / geometria ---------------- */
  function floorById(scene, id) {
    return (scene.floors || []).filter(function (f) { return f.id === id; })[0] || null;
  }
  function structureById(scene, id) {
    return (scene.structures || []).filter(function (s) { return s.id === id; })[0] || null;
  }
  function elementById(scene, id) {
    return (scene.elements || []).filter(function (e) { return e.id === id; })[0] || null;
  }
  function elementsOfFloor(scene, floorId) {
    return (scene.elements || []).filter(function (e) { return e.floorId === floorId; });
  }
  function roomsOfFloor(scene, floorId) {
    return elementsOfFloor(scene, floorId).filter(function (e) {
      return e.kind === "stanza" && e.room;
    });
  }
  /* Posizione in coordinate scena di un loc (interno: + offset impronta) */
  function worldPos(scene, loc) {
    var f = floorById(scene, loc && loc.floorId);
    if (!f) return { x: num(loc && loc.x, 0), y: num(loc && loc.y, 0) };
    return { x: f.x + num(loc.x, 0), y: f.y + num(loc.y, 0) };
  }
  function distToSegment(p, a, b) {
    var dx = b[0] - a[0], dy = b[1] - a[1];
    var len2 = dx * dx + dy * dy;
    var t = len2 ? ((p.x - a[0]) * dx + (p.y - a[1]) * dy) / len2 : 0;
    t = clamp(t, 0, 1);
    return Math.hypot(p.x - (a[0] + t * dx), p.y - (a[1] + t * dy));
  }
  function pointInRect(p, r, pad) {
    pad = pad || 0;
    return p.x >= r.x - pad && p.x <= r.x + r.w + pad &&
           p.y >= r.y - pad && p.y <= r.y + r.h + pad;
  }

  /* Tetto generato da impronta+stile. Il fade entrando è dato+funzione:
     dentro la struttura il tetto sparisce, fuori è pieno; il rendering
     (map3d/2D) anima opacity verso targetOpacity. */
  function roofFor(structure) {
    if (!structure) return null;
    var ov = structure.roof ? structure.roof.overhang : 14;
    return {
      structureId: structure.id,
      style: structure.roof ? structure.roof.style : "due-falde",
      color: structure.roof ? structure.roof.color : "#8a4a2b",
      x: structure.x - ov, y: structure.y - ov,
      w: structure.w + ov * 2, h: structure.h + ov * 2,
      rot: structure.rot || 0,
      ridge: structure.w >= structure.h ? "orizzontale" : "verticale",
      height: Math.round(Math.min(structure.w, structure.h) * 0.32)
    };
  }
  function roofVisibility(scene, structureId, viewerFloorId) {
    var st = structureById(scene, structureId);
    if (!st || (st.roof && st.roof.style === "nessuno"))
      return { visible: false, opacity: 0, targetOpacity: 0, fade: false };
    var vf = floorById(scene, viewerFloorId);
    var inside = !!(vf && vf.structureId === structureId);
    var above = !!(vf && vf.structureId === structureId &&
      vf.level >= (st.floorIds.length - 1));
    return { visible: !inside, opacity: inside ? 0 : 1,
             targetOpacity: inside ? 0 : 1, fade: true, inside: inside,
             topFloor: above };
  }
  /* Finestre generate sui muri esterni di un piano di struttura:
     posizioni deterministiche lungo il perimetro, mai sulla porta. */
  function windowsFor(structure, floor, rng) {
    var out = [];
    var w = floor ? floor.w : structure.w, h = floor ? floor.h : structure.h;
    var per = function (len) { return Math.max(1, Math.floor(len / 150)); };
    var i, n;
    n = per(w);
    for (i = 0; i < n; i++) {
      var x = Math.round(w * (i + 1) / (n + 1));
      out.push({ x: x, y: 0, dir: "h" });
      if (rng() < 0.85) out.push({ x: x, y: h, dir: "h" });
    }
    n = per(h);
    for (i = 0; i < n; i++) {
      var y = Math.round(h * (i + 1) / (n + 1));
      out.push({ x: 0, y: y, dir: "v" });
      if (rng() < 0.85) out.push({ x: w, y: y, dir: "v" });
    }
    return out;
  }

  /* ---------------- nebbia per piano (pura) ---------------- */
  function pointInShape(p, shape) {
    if (!shape) return false;
    if (shape.type === "cells") {
      var cell = shape.cell || 25;
      var row = Math.floor(p.y / cell), col = Math.floor(p.x / cell);
      return (shape.runs || []).some(function (r) {
        return r[0] === row && col >= r[1] && col <= r[2];
      });
    }
    if (shape.type === "rect")
      return p.x >= shape.x && p.x <= shape.x + shape.w &&
             p.y >= shape.y && p.y <= shape.y + shape.h;
    return Math.hypot(p.x - shape.x, p.y - shape.y) <= shape.r;
  }
  function pointFogged(p, fog) {
    if (!fog || fog.mode !== "fog") return false;
    var fogged = true;
    (fog.ops || []).forEach(function (op) {
      if (op && op.shape && pointInShape(p, op.shape)) fogged = op.op === "hide";
    });
    return fogged;
  }
  function elementAnchor(el) {
    if (el.points && el.points.length) {
      var sx = 0, sy = 0;
      el.points.forEach(function (p) { sx += p[0]; sy += p[1]; });
      return { x: sx / el.points.length, y: sy / el.points.length };
    }
    return { x: (el.x || 0) + (el.w || 0) / 2, y: (el.y || 0) + (el.h || 0) / 2 };
  }

  /* ---------------- snapshot giocatore (puro, anti-leak) ----------------
     Regole: mai segreti (etichette/portali/abitanti), mai semi (dal
     seme si rigenererebbe l'interno segreto), mai altri piani, mai
     elementi nascosti o sotto nebbia. Il DM passa isDM:true e riceve
     tutto il piano (ma sempre senza semi: non servono a renderizzare). */
  function publicStructure(st, isDM) {
    var o = { id: st.id, type: st.type, name: st.name,
      x: st.x, y: st.y, w: st.w, h: st.h, rot: st.rot,
      roof: clone(st.roof), wallColor: st.wallColor, material: st.material,
      floorIds: st.floorIds.slice(),
      inhabitants: (st.inhabitants || []).map(function (p) {
        var q = { name: p.name, role: p.role, attitude: p.attitude };
        if (isDM && p.secret) q.secret = p.secret;
        if (p.npcId) q.npcId = p.npcId;
        return q;
      }) };
    if (st.shopType) o.shopType = st.shopType;
    return o;
  }
  function publicElement(el, isDM) {
    var o = clone(el);
    if (!isDM) {
      delete o.secret;
      if (o.portal) { delete o.portal.secret; delete o.portal.locked; }
    }
    return o;
  }
  function visibleElementsFor(scene, opts) {
    opts = opts || {};
    var floorId = opts.floorId || EXTERIOR_ID;
    var floor = floorById(scene, floorId);
    var fog = opts.fog || (floor && floor.fog) || { mode: "none", ops: [] };
    var isDM = opts.isDM === true;
    return elementsOfFloor(scene, floorId).filter(function (el) {
      if (isDM) return true;
      if (el.hidden || el.secret) return false;
      if (el.portal && el.portal.secret) return false;
      if (fog.mode === "fog") {
        var a = elementAnchor(el);
        if (el.points && el.points.length) {
          var allFogged = el.points.every(function (p) {
            return pointFogged({ x: p[0], y: p[1] }, fog);
          });
          if (allFogged) return false;
        } else if (pointFogged(a, fog)) return false;
      }
      return true;
    }).map(function (el) { return publicElement(el, isDM); });
  }
  function snapshotFloorFor(scene, floorId, opts) {
    opts = opts || {};
    var isDM = opts.isDM === true;
    var floor = floorById(scene, floorId) || scene.floors[0];
    if (!floor) return null;
    var structures = (scene.structures || []).filter(function (st) {
      /* dall'esterno si vedono le strutture; da dentro, solo la propria
         (più quelle visibili dall'esterno se il piano è l'esterno) */
      return floor.id === EXTERIOR_ID || st.id === floor.structureId;
    }).map(function (st) {
      var pub = publicStructure(st, isDM);
      pub.roofVisibility = roofVisibility(scene, st.id, floor.id);
      pub.roofGeometry = roofFor(st);
      return pub;
    });
    return {
      v: 2, kind: scene.kind, name: scene.name,
      w: scene.w, h: scene.h,
      base: { type: scene.base.type, terrain: scene.base.terrain },
      floor: { id: floor.id, name: floor.name, level: floor.level,
               structureId: floor.structureId || null,
               x: floor.x, y: floor.y, w: floor.w, h: floor.h,
               fog: clone(floor.fog) },
      structures: structures,
      elements: visibleElementsFor(scene, { floorId: floor.id, isDM: isDM })
    };
  }
  /* Snapshot per un giocatore in un loc: solo il suo piano. */
  function snapshotSceneForPlayer(scene, loc, opts) {
    opts = opts || {};
    var floorId = (loc && loc.floorId) || scene.entrance.floorId;
    if (!floorById(scene, floorId)) floorId = scene.entrance.floorId;
    return snapshotFloorFor(scene, floorId, opts);
  }

  /* ---------------- portali ---------------- */
  function traversePortal(scene, elementId, loc) {
    var el = elementById(scene, elementId);
    if (!el || !el.portal) return null;
    var p = el.portal;
    if (p.locked) return { locked: true, elementId: elementId };
    var toFloor = p.toFloorId || el.floorId;
    var needsMaterialize = null;
    if (!floorById(scene, toFloor)) {
      var owner = (scene.structures || []).filter(function (s) {
        return s.floorIds.indexOf(toFloor) >= 0;
      })[0];
      if (owner) needsMaterialize = owner.id;
      else if (!p.toMapId) return null;
    }
    return {
      loc: sanitizeTokenLoc({ mapId: p.toMapId || (loc && loc.mapId),
        floorId: toFloor, x: p.x, y: p.y,
        rot: loc && loc.rot, scalePct: loc && loc.scalePct }),
      toMapId: p.toMapId || null, toFloorId: toFloor,
      needsMaterialize: needsMaterialize, label: p.label || ""
    };
  }
  function portalsOf(scene, floorId) {
    return (scene.elements || []).filter(function (e) {
      return e.portal && (!floorId || e.floorId === floorId);
    });
  }

  /* ---------------- controlli guidati (puri) ----------------
     Ritorna [{code, elementId?, floorId?, message}] in italiano,
     pronti da mostrare nell'editor. Nessun falso positivo sui preset:
     i test lo verificano su città/dungeon generati. */
  function validateScene(scene) {
    var issues = [];
    if (!scene || scene.v !== 2)
      return [{ code: "scena-invalida", message: "Scena mancante o versione non supportata." }];
    var floorIds = {}, structureIds = {};
    scene.floors.forEach(function (f) { floorIds[f.id] = f; });
    scene.structures.forEach(function (s) { structureIds[s.id] = s; });
    var lazyFloorOwner = {};
    scene.structures.forEach(function (s) {
      s.floorIds.forEach(function (fid) { lazyFloorOwner[fid] = s.id; });
    });
    scene.floors.forEach(function (f) {
      if (f.structureId && !structureIds[f.structureId])
        issues.push({ code: "piano-orfano", floorId: f.id,
          message: "Il piano «" + f.name + "» appartiene a una struttura inesistente." });
    });
    /* muri per piano, per il controllo porta-su-muro */
    var wallsByFloor = {};
    scene.elements.forEach(function (el) {
      if (el.kind !== "muro" && el.kind !== "stanza" && el.kind !== "struttura") return;
      var segs = [];
      if (el.kind === "muro" && el.points) {
        for (var i = 0; i < el.points.length - 1; i++)
          segs.push([el.points[i], el.points[i + 1]]);
      } else if (el.w) {
        segs.push([[el.x, el.y], [el.x + el.w, el.y]]);
        segs.push([[el.x + el.w, el.y], [el.x + el.w, el.y + el.h]]);
        segs.push([[el.x + el.w, el.y + el.h], [el.x, el.y + el.h]]);
        segs.push([[el.x, el.y + el.h], [el.x, el.y]]);
      }
      wallsByFloor[el.floorId] = (wallsByFloor[el.floorId] || []).concat(segs);
    });
    scene.elements.forEach(function (el) {
      if (!el.portal) return;
      var p = el.portal;
      if (p.kind === "scala" && !p.toMapId && !floorIds[p.toFloorId] &&
          !lazyFloorOwner[p.toFloorId])
        issues.push({ code: "scala-senza-arrivo", elementId: el.id, floorId: el.floorId,
          message: "Una scala non arriva a nessun piano: collegala a un piano esistente." });
      if ((p.kind === "porta" || p.kind === "segreta" || p.kind === "cancello") &&
          p.toFloorId && !floorIds[p.toFloorId] && !lazyFloorOwner[p.toFloorId] && !p.toMapId)
        issues.push({ code: "portale-senza-destinazione", elementId: el.id, floorId: el.floorId,
          message: "Una porta punta a un piano inesistente." });
      if ((el.kind === "porta" || (el.kind === "portale" && p.kind !== "scala")) &&
          wallsByFloor[el.floorId] && wallsByFloor[el.floorId].length) {
        var pt = { x: el.x, y: el.y };
        var near = wallsByFloor[el.floorId].some(function (s) {
          return distToSegment(pt, s[0], s[1]) <= 26;
        });
        if (!near)
          issues.push({ code: "porta-non-su-muro", elementId: el.id, floorId: el.floorId,
            message: "Una porta non è su nessun muro: spostala sul perimetro di una stanza o su un muro." });
      }
    });
    /* stanze irraggiungibili: grafo stanze del piano collegate da porte
       sul loro perimetro; seme = stanza con portale verso altro piano
       o con ingresso; se nessun seme, tutte raggiungibili (mappa aperta) */
    scene.floors.forEach(function (floor) {
      var rooms = roomsOfFloor(scene, floor.id);
      if (rooms.length < 2) return;
      var doors = elementsOfFloor(scene, floor.id).filter(function (e) {
        return !!e.portal;
      });
      var adj = {}, seeds = {};
      rooms.forEach(function (r) { adj[r.id] = {}; });
      doors.forEach(function (d) {
        var pt = { x: d.x, y: d.y };
        var touching = rooms.filter(function (r) { return pointInRect(pt, r, 30); });
        touching.forEach(function (a) {
          touching.forEach(function (b) { if (a.id !== b.id) adj[a.id][b.id] = 1; });
        });
        if (d.portal && d.portal.toFloorId && d.portal.toFloorId !== floor.id &&
            (floorIds[d.portal.toFloorId] || lazyFloorOwner[d.portal.toFloorId] ||
             d.portal.toMapId))
          touching.forEach(function (r) { seeds[r.id] = 1; });
      });
      elementsOfFloor(scene, floor.id).filter(function (e) {
        return e.kind === "corridoio" && e.points && e.points.length >= 2;
      }).forEach(function (cor) {
        var ends = [cor.points[0], cor.points[cor.points.length - 1]];
        var touching = rooms.filter(function (r) {
          return ends.some(function (pt) {
            return pointInRect({ x: pt[0], y: pt[1] }, r, 4);
          });
        });
        touching.forEach(function (a) {
          touching.forEach(function (b) { if (a.id !== b.id) adj[a.id][b.id] = 1; });
        });
      });
      var seedIds = Object.keys(seeds);
      if (!seedIds.length) return;
      var seenR = {}, queue = seedIds.slice();
      queue.forEach(function (id) { seenR[id] = 1; });
      while (queue.length) {
        var cur = queue.shift();
        Object.keys(adj[cur] || {}).forEach(function (nx) {
          if (!seenR[nx]) { seenR[nx] = 1; queue.push(nx); }
        });
      }
      rooms.forEach(function (r) {
        if (!seenR[r.id])
          issues.push({ code: "stanza-irraggiungibile", elementId: r.id, floorId: floor.id,
            message: "La stanza «" + (r.room.name || r.id) + "» non è raggiungibile: manca una porta." });
      });
    });
    return issues;
  }

  /* ---------------- strutture: nomi, piani, interni ---------------- */
  var STRUCTURE_NAMES = {
    casa: ["Casa del forno", "Casa delle persiane verdi", "Casa del pozzo",
      "Casa dei gatti", "Casa del mugnaio", "Casa dell'orto", "Casa del fabbro",
      "Casa delle rose", "Casa del pescatore", "Casa del sarto"],
    taverna: ["Taverna del Braciere", "Locanda del Cinghiale", "Taverna del Porto",
      "Osteria della Luna", "Locanda del Viandante", "Taverna delle Tre Botti"],
    tempio: ["Tempio dell'Alba", "Santuario della Brace", "Tempio del Fiume",
      "Cappella dei Viandanti", "Tempio della Luna Calante"],
    torre: ["Torre del Faro", "Torre dell'Orologio", "Torre del Mago",
      "Torre di Guardia", "Torre delle Rondini"],
    bottega: ["Bottega del Fabbro", "Emporio di Mira", "Alchimista del Vicolo",
      "Bottega delle Mappe", "Armeria del Ponte", "Erboristeria del Mercato"],
    rovina: ["Rovine del Vecchio Mulino", "Rovine della Villa", "Tempio in Rovina",
      "Rovine della Torre Nera", "Cripta Dimenticata"],
    fortezza: ["Fortezza del Passo", "Castello di Vela", "Forte delle Braci",
      "Rocca del Fiume"]
  };
  var SHOP_TYPES = ["fabbro", "alchimista", "emporio", "armi", "armature",
    "libri", "erborista", "gioielliere"];
  var ROOM_PLANS = {
    casa: { ground: ["soggiorno", "cucina", "ingresso"],
            upper: ["camera", "camera", "studio"], cellar: ["cantina"] },
    taverna: { ground: ["sala comune", "cucina", "dispensa"],
               upper: ["camera", "camera", "camera"], cellar: ["cantina"] },
    tempio: { ground: ["navata", "altare", "sagrestia"],
              upper: ["biblioteca", "cella"], cellar: ["cripta"] },
    torre: { ground: ["ingresso"], upper: ["studio", "biblioteca"],
             top: ["osservatorio"], cellar: ["magazzino"] },
    bottega: { ground: ["negozio", "retrobottega"],
               upper: ["abitazione", "magazzino"], cellar: ["magazzino"] },
    rovina: { ground: ["sala crollata", "cella"],
              upper: ["torretta rotta"], cellar: ["tesoro"] },
    fortezza: { ground: ["cortile", "sala delle guardie", "armeria"],
                upper: ["sala del trono", "camera"], cellar: ["prigioni"] }
  };
  var FURNITURE = {
    "soggiorno": ["tavolo", "sedia", "camino", "tappeto"],
    "cucina": ["pentolone", "tavolo", "barile", "sacco"],
    "ingresso": ["tappeto", "lampione"],
    "camera": ["letto", "cassa", "sedia"],
    "studio": ["libreria", "tavolo", "sedia", "lampione"],
    "cantina": ["barile", "barile", "cassa", "sacco"],
    "sala comune": ["tavolo", "tavolo", "sedia", "braciere", "barile"],
    "dispensa": ["sacco", "barile", "cassa"],
    "navata": ["colonna", "colonna", "braciere", "tappeto"],
    "altare": ["altare", "braciere", "statua"],
    "sagrestia": ["cassa", "libreria", "sedia"],
    "biblioteca": ["libreria", "libreria", "tavolo"],
    "cella": ["letto", "sedia"],
    "cripta": ["sarcofago", "sarcofago", "torcia", "lapide"],
    "osservatorio": ["tavolo", "cristallo", "libreria"],
    "magazzino": ["cassa", "barile", "sacco", "cassa"],
    "negozio": ["tavolo", "rastrelliera", "cassa", "lampione"],
    "retrobottega": ["incudine", "cassa", "barile"],
    "abitazione": ["letto", "tavolo", "camino"],
    "sala crollata": ["roccia", "colonna", "cespuglio"],
    "torretta rotta": ["roccia", "bersaglio"],
    "tesoro": ["baule", "cassa", "cristallo"],
    "cortile": ["pozzo", "bersaglio", "carro"],
    "sala delle guardie": ["tavolo", "rastrelliera", "letto"],
    "armeria": ["rastrelliera", "rastrelliera", "incudine", "cassa"],
    "sala del trono": ["trono", "tappeto", "braciere", "colonna"],
    "prigioni": ["gabbia", "gabbia", "torcia"]
  };
  function planLevels(type, floors, seed) {
    var rng = rngFrom("piani|" + type + "|" + seed);
    var levels = [];
    var hasCellar = type === "taverna" || type === "tempio" ||
      type === "fortezza" || type === "rovina" ||
      ((type === "casa" || type === "bottega" || type === "torre") && rng() < 0.5);
    if (hasCellar) levels.push(-1);
    for (var i = 0; i < clamp(int(floors, 1), 1, 8); i++) levels.push(i);
    return levels;
  }
  function floorIdFor(structureId, level) {
    return structureId + "-f" + (level < 0 ? "m" + (-level) : level);
  }
  function floorNameFor(type, level, total) {
    if (level < 0) return type === "tempio" ? "Cripta"
      : type === "fortezza" ? "Prigioni" : "Cantina";
    if (level === 0) return "Piano terra";
    if (type === "torre" && level === total - 1) return "Cima della torre";
    return "Piano " + level;
  }

  /* Crea struttura pigra + elementi esterni (impronta, porta d'ingresso
     come portale, finestre di facciata). L'interno nasce a richiesta. */
  function buildStructure(type, opts) {
    opts = opts || {};
    if (STRUCTURE_TYPES.indexOf(type) < 0) type = "casa";
    var seed = str(opts.seed == null ? type : opts.seed, 80);
    var rng = rngFrom("struttura|" + type + "|" + seed);
    var id = okId(opts.id) || ("st-" + hashSeed(type + "|" + seed).toString(36));
    var w = clamp(int(opts.w, type === "fortezza" ? 520 : type === "torre" ? 220 : 300), 120, 2000);
    var h = clamp(int(opts.h, type === "fortezza" ? 420 : type === "torre" ? 220 : 240), 120, 2000);
    var floors = clamp(int(opts.floors, type === "torre" ? 4
      : type === "taverna" || type === "casa" ? 2 : 1), 1, 8);
    var levels = planLevels(type, floors, seed);
    var roofStyles = { casa: ["due-falde", "quattro-falde"], taverna: ["due-falde"],
      tempio: ["due-falde", "cupola"], torre: ["quattro-falde", "cupola"],
      bottega: ["due-falde", "piatto"], rovina: ["nessuno"],
      fortezza: ["piatto", "quattro-falde"] };
    var st = {
      id: id, type: type,
      name: str(opts.name || pick(rng, STRUCTURE_NAMES[type]), 80),
      seed: seed,
      x: int(opts.x, 0), y: int(opts.y, 0), w: w, h: h,
      rot: ((int(opts.rot, 0) % 360) + 360) % 360,
      roof: { style: ROOF_STYLES.indexOf(opts.roofStyle) >= 0 ? opts.roofStyle
                : pick(rng, roofStyles[type]),
              color: okCol(opts.roofColor) || pick(rng,
                ["#8a4a2b", "#6e3b22", "#9c5a33", "#5d4a63", "#7a3b2e", "#4d5d6e"]),
              overhang: 14 },
      wallColor: okCol(opts.wallColor) || pick(rng,
        ["#cbb693", "#d8c9a8", "#b8a888", "#e3d3ab", "#a89880"]),
      material: MATERIALS.indexOf(opts.material) >= 0 ? opts.material
        : (type === "casa" || type === "taverna" ? "legno" : "pietra"),
      floorIds: levels.map(function (lv) { return floorIdFor(id, lv); }),
      inhabitants: opts.inhabitants === false ? []
        : generateInhabitants(type, seed + "|" + id, opts.inhabitantCount),
      lazy: { seed: seed, floors: floors, materialized: false }
    };
    if (type === "bottega")
      st.shopType = SHOP_TYPES.indexOf(opts.shopType) >= 0 ? opts.shopType
        : pick(rng, SHOP_TYPES);
    var groundId = floorIdFor(id, 0);
    var doorX = st.x + Math.round(w / 2), doorY = st.y + h;
    var exterior = [{
      id: id + "-impronta", floorId: EXTERIOR_ID, structureId: id,
      kind: "struttura", x: st.x, y: st.y, w: w, h: h,
      label: st.name, col: st.wallColor, mat: st.material,
      room: { name: st.name, purpose: type }
    }, {
      id: id + "-ingresso", floorId: EXTERIOR_ID, structureId: id,
      kind: "portale", x: doorX, y: doorY, dir: "h", size: 56, open: false,
      label: "Entra: " + st.name,
      portal: { kind: "porta", toFloorId: groundId,
        x: Math.round(w / 2), y: h - 46, open: false, label: st.name }
    }];
    /* finestre di facciata (esterno): mai sulla porta */
    var fakeFloor = { w: w, h: h };
    windowsFor(st, fakeFloor, rng).slice(0, 6).forEach(function (win, i) {
      var wx = st.x + win.x, wy = st.y + win.y;
      if (Math.abs(wx - doorX) < 60 && Math.abs(wy - doorY) < 60) return;
      exterior.push({ id: id + "-fin" + i, floorId: EXTERIOR_ID, structureId: id,
        kind: "finestra", x: wx, y: wy, dir: win.dir, size: 44, open: false });
    });
    return { structure: st, exteriorElements: exterior, levels: levels };
  }

  /* Interno deterministico: stanze per scopo, muri, porte tra stanze,
     finestre sui muri esterni, arredi, scale bidirezionali tra piani,
     uscita verso l'esterno. Coordinate locali 0..w / 0..h. */
  function buildStructureInterior(structure) {
    var st = structure;
    var rng = rngFrom("interno|" + st.type + "|" + st.lazy.seed + "|" + st.w + "x" + st.h);
    var levels = planLevels(st.type, st.lazy.floors, st.lazy.seed);
    var plan = ROOM_PLANS[st.type];
    var floors = [], elements = [], counter = 0;
    var nid = function (tag) { return st.id + "-" + tag + (counter++); };
    levels.forEach(function (level) {
      var fid = floorIdFor(st.id, level);
      floors.push({ id: fid, name: st.name + " · " +
          floorNameFor(st.type, level, levels.length),
        level: level, structureId: st.id, x: st.x, y: st.y,
        w: st.w, h: st.h, fog: { mode: "none", ops: [] } });
      var purposes = level < 0 ? plan.cellar
        : level === 0 ? plan.ground
        : (st.type === "torre" && level === levels[levels.length - 1] && plan.top)
          ? plan.top : plan.upper;
      /* suddivisione a ghigliottina dell'impronta in stanze */
      var rects = [{ x: 0, y: 0, w: st.w, h: st.h }];
      var splits = []; /* {vertical, at, from, to} muri interni */
      while (rects.length < purposes.length) {
        var idx = 0;
        rects.forEach(function (r, i) {
          if (r.w * r.h > rects[idx].w * rects[idx].h) idx = i;
        });
        var r = rects[idx];
        if (r.w < 130 && r.h < 130) break;
        var vertical = r.w >= r.h;
        var ratio = 0.38 + rng() * 0.24;
        var a, b;
        if (vertical) {
          var cut = Math.round(r.w * ratio);
          a = { x: r.x, y: r.y, w: cut, h: r.h };
          b = { x: r.x + cut, y: r.y, w: r.w - cut, h: r.h };
          splits.push({ vertical: true, at: r.x + cut, from: r.y, to: r.y + r.h });
        } else {
          var cutY = Math.round(r.h * ratio);
          a = { x: r.x, y: r.y, w: r.w, h: cutY };
          b = { x: r.x, y: r.y + cutY, w: r.w, h: r.h - cutY };
          splits.push({ vertical: false, at: r.y + cutY, from: r.x, to: r.x + r.w });
        }
        rects.splice(idx, 1, a, b);
      }
      rects.forEach(function (r, i) {
        var purpose = purposes[Math.min(i, purposes.length - 1)];
        elements.push({ id: nid("stanza"), floorId: fid, structureId: st.id,
          kind: "stanza", x: r.x, y: r.y, w: r.w, h: r.h,
          col: st.wallColor, mat: st.material,
          room: { name: purpose.charAt(0).toUpperCase() + purpose.slice(1),
                  purpose: purpose } });
        (FURNITURE[purpose] || ["tavolo"]).forEach(function (kind, fi) {
          elements.push({ id: nid("arredo"), floorId: fid, structureId: st.id,
            kind: "oggetto", objKind: kind,
            x: Math.round(r.x + r.w * (0.22 + 0.56 * ((fi * 0.37 + rng() * 0.2) % 1))),
            y: Math.round(r.y + r.h * (0.25 + 0.5 * ((fi * 0.53 + rng() * 0.2) % 1))),
            size: 46, rot: pick(rng, [0, 0, 90, 180, 270]) });
        });
        if (purpose === "tesoro" || purpose === "cripta")
          elements.push({ id: nid("segreto"), floorId: fid, structureId: st.id,
            kind: "etichetta", x: Math.round(r.x + r.w / 2),
            y: Math.round(r.y + r.h / 2), secret: true,
            text: purpose === "tesoro" ? "Tesoro nascosto" : "Tomba del fondatore" });
      });
      /* perimetro + muri interni con porta su ogni divisione */
      elements.push({ id: nid("perimetro"), floorId: fid, structureId: st.id,
        kind: "muro", width: 14, mat: st.material, col: st.wallColor,
        points: [[0, 0], [st.w, 0], [st.w, st.h], [0, st.h], [0, 0]] });
      splits.forEach(function (s) {
        elements.push({ id: nid("muro"), floorId: fid, structureId: st.id,
          kind: "muro", width: 10, mat: st.material,
          points: s.vertical ? [[s.at, s.from], [s.at, s.to]]
                             : [[s.from, s.at], [s.to, s.at]] });
        var t = 0.3 + rng() * 0.4;
        var dx = s.vertical ? s.at : Math.round(s.from + (s.to - s.from) * t);
        var dy = s.vertical ? Math.round(s.from + (s.to - s.from) * t) : s.at;
        elements.push({ id: nid("porta"), floorId: fid, structureId: st.id,
          kind: "porta", x: dx, y: dy, dir: s.vertical ? "v" : "h",
          size: 50, open: rng() < 0.4,
          portal: { kind: "porta", toFloorId: fid, x: dx, y: dy, open: false } });
      });
      /* finestre sui muri esterni (rovina: poche e rotte) */
      if (level >= 0) {
        windowsFor(st, { w: st.w, h: st.h }, rng).forEach(function (win, i) {
          if (st.type === "rovina" && rng() < 0.6) return;
          if (level === 0 && win.y === st.h &&
              Math.abs(win.x - st.w / 2) < 60) return; /* porta d'ingresso */
          elements.push({ id: nid("fin"), floorId: fid, structureId: st.id,
            kind: "finestra", x: win.x, y: win.y, dir: win.dir,
            size: 44, open: false });
        });
      }
      /* uscita al piano terra, verso l'esterno davanti alla porta */
      if (level === 0) {
        elements.push({ id: st.id + "-uscita", floorId: fid, structureId: st.id,
          kind: "portale", x: Math.round(st.w / 2), y: st.h, dir: "h",
          size: 56, open: false, label: "Esci da " + st.name,
          portal: { kind: "porta", toFloorId: EXTERIOR_ID,
            x: st.x + Math.round(st.w / 2), y: st.y + st.h + 46,
            open: false, label: "Esterno" } });
      }
    });
    /* scale bidirezionali tra piani consecutivi */
    for (var li = 0; li < levels.length - 1; li++) {
      var from = levels[li], to = levels[li + 1];
      var sx = 52, sy = 52;
      elements.push({ id: st.id + "-scala-" + from + "-" + to,
        floorId: floorIdFor(st.id, from), structureId: st.id,
        kind: "portale", x: sx, y: sy, dir: "h", size: 58, open: true,
        label: to > from ? "Scala in su" : "Scala in giù",
        portal: { kind: "scala", toFloorId: floorIdFor(st.id, to),
          x: sx, y: sy + 64, open: true,
          label: floorNameFor(st.type, to, levels.length) } });
      elements.push({ id: st.id + "-scala-" + to + "-" + from,
        floorId: floorIdFor(st.id, to), structureId: st.id,
        kind: "portale", x: sx, y: sy + 64, dir: "h", size: 58, open: true,
        label: "Scala in giù",
        portal: { kind: "scala", toFloorId: floorIdFor(st.id, from),
          x: sx, y: sy, open: true,
          label: floorNameFor(st.type, from, levels.length) } });
      elements.push({ id: nid("scala-obj"), floorId: floorIdFor(st.id, from),
        structureId: st.id, kind: "oggetto", objKind: "scala",
        x: sx, y: sy, size: 58 });
    }
    return { floors: floors, elements: elements };
  }

  /* Materializza (puro: ritorna una nuova scena) l'interno pigro. */
  function materializeStructure(scene, structureId) {
    var next = clone(scene);
    var st = structureById(next, structureId);
    if (!st) return next;
    var have = {};
    next.floors.forEach(function (f) { have[f.id] = 1; });
    var missing = st.floorIds.filter(function (fid) { return !have[fid]; });
    if (!missing.length) {
      if (st.lazy) st.lazy.materialized = true;
      return sanitizeScene(next) || next;
    }
    var interior = buildStructureInterior(st);
    interior.floors.forEach(function (f) {
      if (!have[f.id]) next.floors.push(f);
    });
    var haveEl = {};
    next.elements.forEach(function (e) { haveEl[e.id] = 1; });
    interior.elements.forEach(function (e) {
      if (!haveEl[e.id]) next.elements.push(e);
    });
    if (st.lazy) st.lazy.materialized = true;
    return sanitizeScene(next) || next;
  }
  function materializeAll(scene) {
    var next = scene;
    (scene.structures || []).forEach(function (st) {
      next = materializeStructure(next, st.id);
    });
    return next;
  }

  /* ---------------- preset strutturati (mai raster) ---------------- */
  var PRESET_NAMES = {
    citta: ["Città murata di Vela", "Borgo del Ponte", "Città delle Lanterne"],
    villaggio: ["Villaggio della Fiera", "Borgo del Pozzo", "Villaggio del Guado"],
    porto: ["Porto delle Lanterne", "Approdo del Sale", "Porto Vecchio"],
    isola: ["Isola del Faro", "Isola delle Spezie", "Isola dei Gabbiani"],
    dungeon: ["Cripta delle Braci", "Catacombe del Sigillo", "Miniera Abbandonata"],
    natura: ["Radura del Cervo Bianco", "Bosco delle Rovine", "Guado del Fiume Lento"],
    accampamento: ["Accampamento del Guado", "Campo dei Viandanti", "Accampamento del Ponte"]
  };
  var PRESET_SIZES = { piccola: [1200, 825], media: [1600, 1100], grande: [2000, 1375] };

  function emptyScene(kind, seed, name, w, h, terrain) {
    return { v: 2, kind: kind, seed: seed, name: name, w: w, h: h,
      base: { type: "preset", terrain: terrain || "terra",
              seed: hashSeed(kind + "|" + seed) % 100000 },
      entrance: { floorId: EXTERIOR_ID, x: Math.round(w / 2), y: Math.round(h / 2) },
      floors: [{ id: EXTERIOR_ID, name: "Esterno", level: 0, x: 0, y: 0,
                 w: w, h: h, fog: { mode: "none", ops: [] } }],
      structures: [], elements: [] };
  }
  function addStructureTo(scene, type, opts) {
    var built = buildStructure(type, opts);
    scene.structures.push(built.structure);
    built.exteriorElements.forEach(function (e) { scene.elements.push(e); });
    return built.structure;
  }
  function scatterNature(scene, rng, count, opts) {
    opts = opts || {};
    var placed = 0, tries = 0;
    while (placed < count && tries < count * 8) {
      tries++;
      var x = Math.round(40 + rng() * (scene.w - 80));
      var y = Math.round(40 + rng() * (scene.h - 80));
      if (opts.avoid && opts.avoid.some(function (r) {
        return pointInRect({ x: x, y: y }, r, 26);
      })) continue;
      if (opts.inside && !pointInRect({ x: x, y: y }, opts.inside, -30)) continue;
      var roll = rng();
      var kind = opts.palms && roll < 0.4 ? "palma"
        : roll < 0.72 ? pick(rng, ["albero", "pino", "cespuglio"])
        : roll < 0.9 ? "roccia" : pick(rng, ["fungo", "albero-morto", "stele"]);
      scene.elements.push({ id: "nat-" + scene.elements.length,
        floorId: EXTERIOR_ID, kind: "oggetto", objKind: kind,
        x: x, y: y, size: ri(rng, 40, 74), rot: ri(rng, 0, 359) });
      placed++;
    }
  }
  function streetGrid(scene, rng, cols, rows) {
    var i, j;
    for (i = 0; i <= cols; i++) {
      var x = Math.round(scene.w / cols * i + (rng() * 30 - 15));
      scene.elements.push({ id: "strada-v" + i, floorId: EXTERIOR_ID,
        kind: "strada", width: 56, col: "#9a8461",
        points: [[x, 0], [x + Math.round(rng() * 40 - 20), scene.h]] });
    }
    for (j = 0; j <= rows; j++) {
      var y = Math.round(scene.h / rows * j + (rng() * 30 - 15));
      scene.elements.push({ id: "strada-h" + j, floorId: EXTERIOR_ID,
        kind: "strada", width: 56, col: "#9a8461",
        points: [[0, y], [scene.w, y + Math.round(rng() * 40 - 20)]] });
    }
  }
  /* Insediamento: lotti su griglia stradale, edifici nominati e
     entranti (interni pigri), piazza con fontana/pozzo. */
  function buildSettlement(kind, seed, sizeKey, opts) {
    var wh = PRESET_SIZES[sizeKey] || PRESET_SIZES.media;
    var rng = rngFrom("preset|" + kind + "|" + seed + "|" + sizeKey);
    var scene = emptyScene(kind, seed, pick(rng, PRESET_NAMES[kind]),
      wh[0], wh[1], kind === "porto" ? "costa" : "terra");
    var target = opts.count || (kind === "citta"
      ? { piccola: 16, media: 24, grande: 30 }[sizeKey] || 24
      : kind === "porto" ? ({ piccola: 10, media: 14, grande: 18 }[sizeKey] || 14)
      : ({ piccola: 8, media: 10, grande: 14 }[sizeKey] || 10));
    var lotsWanted = Math.ceil(target * 1.7);
    var cols = Math.max(3, Math.round(Math.sqrt(lotsWanted * scene.w / scene.h)));
    var rows = Math.ceil(lotsWanted / cols);
    streetGrid(scene, rng, cols, rows);
    var plaza = { x: Math.round(scene.w * (0.4 + rng() * 0.2)),
                  y: Math.round(scene.h * (0.4 + rng() * 0.2)) };
    scene.elements.push({ id: "piazza", floorId: EXTERIOR_ID, kind: "stanza",
      x: plaza.x - 130, y: plaza.y - 100, w: 260, h: 200, col: "#c9b48a",
      room: { name: "Piazza", purpose: "piazza" } });
    scene.elements.push({ id: "fontana", floorId: EXTERIOR_ID, kind: "oggetto",
      objKind: kind === "villaggio" ? "pozzo" : "fontana",
      x: plaza.x, y: plaza.y, size: 64 });
    scene.entrance = { floorId: EXTERIOR_ID, x: plaza.x, y: plaza.y + 90 };
    var specials = kind === "porto"
      ? ["taverna", "bottega", "bottega", "torre", "tempio"]
      : ["taverna", "tempio", "bottega", "bottega", "bottega"];
    var lots = [];
    for (var i = 0; i < cols; i++) for (var j = 0; j < rows; j++)
      lots.push({ i: i, j: j });
    lots = shuffle(rng, lots);
    var placedRects = [{ x: plaza.x - 150, y: plaza.y - 120, w: 300, h: 240 }];
    var made = 0, usedNames = {};
    lots.forEach(function (lot) {
      if (made >= target) return;
      var cellW = scene.w / cols, cellH = scene.h / rows;
      var bw = Math.round(cellW * (0.52 + rng() * 0.2));
      var bh = Math.round(cellH * (0.5 + rng() * 0.2));
      var bx = Math.round(cellW * lot.i + (cellW - bw) / 2 + (rng() * 24 - 12));
      var by = Math.round(cellH * lot.j + (cellH - bh) / 2 + (rng() * 24 - 12));
      if (kind === "porto" && by + bh > scene.h * 0.78) return; /* banchina libera */
      var rect = { x: bx, y: by, w: bw, h: bh };
      if (placedRects.some(function (r) {
        return rect.x < r.x + r.w + 18 && rect.x + rect.w + 18 > r.x &&
               rect.y < r.y + r.h + 18 && rect.y + rect.h + 18 > r.y;
      })) return;
      placedRects.push(rect);
      var type = specials[made] || "casa";
      var stMade = addStructureTo(scene, type, {
        id: "ed" + made, seed: seed + "-" + kind + "-" + made,
        x: bx, y: by, w: Math.max(150, bw), h: Math.max(130, bh),
        floors: type === "torre" ? 4 : rng() < 0.6 ? 2 : 1,
        name: type === "torre" && kind === "porto" ? "Faro del Porto" : undefined
      });
      if (usedNames[stMade.name]) {
        var suffix = 2;
        while (usedNames[stMade.name + " " + suffix]) suffix++;
        stMade.name = stMade.name + " " + suffix;
        scene.elements.forEach(function (e) {
          if (e.structureId === stMade.id && e.kind === "struttura") {
            e.label = stMade.name; e.room.name = stMade.name;
          }
        });
      }
      usedNames[stMade.name] = 1;
      made++;
    });
    if (kind === "porto") {
      var waterY = Math.round(scene.h * 0.8);
      scene.elements.push({ id: "mare", floorId: EXTERIOR_ID, kind: "acqua",
        width: Math.round(scene.h * 0.24), col: "#2e5d7c",
        points: [[0, waterY + 60], [scene.w, waterY + 30]] });
      scene.elements.push({ id: "molo", floorId: EXTERIOR_ID, kind: "strada",
        width: 64, col: "#8a6a4a",
        points: [[plaza.x, waterY - 40], [plaza.x, scene.h - 30]] });
      for (var b = 0; b < 4; b++)
        scene.elements.push({ id: "barca" + b, floorId: EXTERIOR_ID,
          kind: "oggetto", objKind: "barca",
          x: Math.round(scene.w * (0.15 + b * 0.22) + rng() * 60),
          y: Math.round(waterY + 90 + rng() * 60), size: 84,
          rot: pick(rng, [0, 90, 180, 270]) });
      for (var c = 0; c < 8; c++)
        scene.elements.push({ id: "cassa-porto" + c, floorId: EXTERIOR_ID,
          kind: "oggetto", objKind: pick(rng, ["cassa", "barile", "sacco"]),
          x: Math.round(rng() * scene.w), y: Math.round(waterY - 60 + rng() * 40),
          size: 46 });
    }
    scatterNature(scene, rng, kind === "citta" ? 26 : 44,
      { avoid: placedRects });
    return scene;
  }

  function buildIsland(seed, sizeKey, opts) {
    var wh = PRESET_SIZES[sizeKey] || PRESET_SIZES.media;
    var rng = rngFrom("preset|isola|" + seed + "|" + sizeKey);
    var scene = emptyScene("isola", seed, pick(rng, PRESET_NAMES.isola),
      wh[0], wh[1], "isola");
    var island = { x: Math.round(scene.w * 0.14), y: Math.round(scene.h * 0.14),
      w: Math.round(scene.w * 0.72), h: Math.round(scene.h * 0.72) };
    scene.elements.push({ id: "mare", floorId: EXTERIOR_ID, kind: "acqua",
      width: Math.round(scene.h * 0.3), col: "#2e5d7c",
      points: [[0, Math.round(scene.h * 0.92)], [scene.w, Math.round(scene.h * 0.88)]] });
    scene.elements.push({ id: "spiaggia", floorId: EXTERIOR_ID, kind: "stanza",
      x: island.x, y: island.y, w: island.w, h: island.h, col: "#e0cf9e",
      room: { name: "Isola", purpose: "isola" } });
    var cx = Math.round(scene.w / 2), cy = Math.round(scene.h / 2);
    scene.entrance = { floorId: EXTERIOR_ID, x: cx, y: island.y + island.h - 40 };
    scene.elements.push({ id: "sentiero", floorId: EXTERIOR_ID, kind: "strada",
      width: 40, col: "#b89a6a",
      points: [[cx, island.y + island.h], [cx - 60, cy + 80], [cx, cy]] });
    var rects = [];
    var types = ["taverna", "casa", "casa", "casa", "bottega", "casa", "rovina"];
    types.forEach(function (type, i) {
      var bw = type === "rovina" ? 300 : 210, bh = type === "rovina" ? 220 : 170;
      var bx = Math.round(cx + Math.cos(i / types.length * 6.28) * scene.w * 0.24 - bw / 2);
      var by = Math.round(cy + Math.sin(i / types.length * 6.28) * scene.h * 0.24 - bh / 2);
      bx = clamp(bx, island.x + 20, island.x + island.w - bw - 20);
      by = clamp(by, island.y + 20, island.y + island.h - bh - 20);
      rects.push({ x: bx, y: by, w: bw, h: bh });
      addStructureTo(scene, type, { id: "ed" + i, seed: seed + "-isola-" + i,
        x: bx, y: by, w: bw, h: bh, floors: type === "taverna" ? 2 : 1 });
    });
    scene.elements.push({ id: "barca-approdo", floorId: EXTERIOR_ID,
      kind: "oggetto", objKind: "barca", x: cx + 90,
      y: island.y + island.h + 30, size: 84, rot: 90 });
    scatterNature(scene, rng, 90, { avoid: rects, inside: island, palms: true });
    return scene;
  }

  function buildNature(kind, seed, sizeKey, opts) {
    var wh = PRESET_SIZES[sizeKey] || PRESET_SIZES.media;
    var rng = rngFrom("preset|" + kind + "|" + seed + "|" + sizeKey);
    var scene = emptyScene(kind, seed, pick(rng, PRESET_NAMES[kind]),
      wh[0], wh[1], kind === "accampamento" ? "radura" : "bosco");
    var riverPts = [], pathPts = [], i;
    var ry = scene.h * (0.3 + rng() * 0.4);
    for (i = 0; i <= 6; i++)
      riverPts.push([Math.round(scene.w / 6 * i),
        Math.round(clamp(ry + Math.sin(i * 1.2) * 90 + rng() * 50 - 25, 60, scene.h - 60))]);
    scene.elements.push({ id: "fiume", floorId: EXTERIOR_ID, kind: "acqua",
      width: 74, col: "#3a6d8c", points: riverPts });
    var py = scene.h * (0.25 + rng() * 0.5);
    for (i = 0; i <= 5; i++)
      pathPts.push([Math.round(scene.w / 5 * i),
        Math.round(clamp(py + rng() * 120 - 60, 50, scene.h - 50))]);
    scene.elements.push({ id: "sentiero", floorId: EXTERIOR_ID, kind: "strada",
      width: 42, col: "#b89a6a", points: pathPts });
    var cx = Math.round(scene.w / 2), cy = Math.round(scene.h / 2);
    scene.entrance = { floorId: EXTERIOR_ID, x: pathPts[0][0] + 60, y: pathPts[0][1] };
    var rects = [];
    if (kind === "accampamento") {
      var camp = { x: cx - 300, y: cy - 220, w: 600, h: 440 };
      scene.elements.push({ id: "palizzata", floorId: EXTERIOR_ID, kind: "muro",
        width: 14, mat: "legno", col: "#8a6a4a",
        points: [[camp.x, camp.y], [camp.x + camp.w, camp.y],
                 [camp.x + camp.w, camp.y + camp.h], [camp.x, camp.y + camp.h],
                 [camp.x, camp.y]] });
      scene.elements.push({ id: "cancello-campo", floorId: EXTERIOR_ID,
        kind: "portale", x: cx, y: camp.y + camp.h, dir: "h", size: 70,
        open: false, label: "Cancello del campo",
        portal: { kind: "cancello", toFloorId: EXTERIOR_ID,
          x: cx, y: camp.y + camp.h - 50, open: false } });
      for (i = 0; i < 6; i++)
        scene.elements.push({ id: "tenda" + i, floorId: EXTERIOR_ID,
          kind: "oggetto", objKind: "tenda",
          x: camp.x + 90 + (i % 3) * 200, y: camp.y + 90 + Math.floor(i / 3) * 240,
          size: 84, rot: pick(rng, [0, 90, 180, 270]) });
      scene.elements.push({ id: "fuoco-campo", floorId: EXTERIOR_ID,
        kind: "oggetto", objKind: "fuoco", x: cx, y: cy, size: 64 });
      scene.elements.push({ id: "carro-campo", floorId: EXTERIOR_ID,
        kind: "oggetto", objKind: "carro", x: camp.x + camp.w - 90,
        y: camp.y + camp.h - 80, size: 84, rot: 90 });
      rects.push(camp);
      scene.entrance = { floorId: EXTERIOR_ID, x: cx, y: camp.y + camp.h + 70 };
    } else {
      var ruin = addStructureTo(scene, "rovina", { id: "rovina0",
        seed: seed + "-natura-rovina", x: cx - 170, y: cy - 130,
        w: 340, h: 260, floors: 1 });
      rects.push({ x: ruin.x, y: ruin.y, w: ruin.w, h: ruin.h });
    }
    scatterNature(scene, rng, 130, { avoid: rects });
    return scene;
  }

  /* Dungeon a piani: stesso modello (una entry, più floors), stanze e
     corridoi strutturati, porte, segreta, trappole, scale bidirezionali,
     nebbia attiva su ogni piano sotterraneo. */
  function buildDungeon(seed, sizeKey, opts) {
    var wh = PRESET_SIZES[sizeKey] || PRESET_SIZES.media;
    var rng = rngFrom("preset|dungeon|" + seed + "|" + sizeKey);
    var scene = emptyScene("dungeon", seed, pick(rng, PRESET_NAMES.dungeon),
      wh[0], wh[1], "sotterraneo");
    var floorsN = clamp(int(opts.floors, 3), 1, 6);
    /* ingresso in superficie */
    var ruin = addStructureTo(scene, "rovina", { id: "ingresso",
      seed: seed + "-ingresso", x: Math.round(scene.w / 2 - 160),
      y: Math.round(scene.h / 2 - 120), w: 320, h: 240, floors: 1,
      name: "Ingresso: " + scene.name, inhabitants: false });
    scatterNature(scene, rng, 50, { avoid: [{ x: ruin.x, y: ruin.y, w: ruin.w, h: ruin.h }] });
    scene.entrance = { floorId: EXTERIOR_ID,
      x: Math.round(scene.w / 2), y: ruin.y + ruin.h + 70 };
    var purposes = ["sala d'ingresso", "cripta", "armeria", "biblioteca",
      "prigioni", "sala del rito", "magazzino", "cella", "sala delle statue",
      "tesoro", "laboratorio", "sala del trono"];
    var stairPos = [];
    for (var fi = 0; fi < floorsN; fi++) {
      var fid = "dungeon-f" + (fi + 1);
      var frng = rngFrom("dungeon-piano|" + seed + "|" + fi + "|" + sizeKey);
      scene.floors.push({ id: fid, name: scene.name + " · Piano " + (fi + 1),
        level: -(fi + 1), x: 0, y: 0, w: scene.w, h: scene.h,
        fog: { mode: "fog", ops: [] } });
      var cols = 4, rows = 3, rooms = [];
      var cellW = scene.w / cols, cellH = scene.h / rows;
      var cells = shuffle(frng, [0,1,2,3,4,5,6,7,8,9,10,11])
        .slice(0, ri(frng, 8, 10)).sort(function (a, b) { return a - b; });
      cells.forEach(function (cell, ri2) {
        var gx = cell % cols, gy = Math.floor(cell / cols);
        var rw = Math.round(cellW * (0.58 + frng() * 0.26));
        var rh = Math.round(cellH * (0.58 + frng() * 0.26));
        var rx = Math.round(cellW * gx + (cellW - rw) / 2);
        var ry2 = Math.round(cellH * gy + (cellH - rh) / 2);
        var purpose = purposes[(ri2 + fi * 3) % purposes.length];
        var room = { id: fid + "-stanza" + ri2, floorId: fid, kind: "stanza",
          x: rx, y: ry2, w: rw, h: rh, mat: "pietra", col: "#8a7a63",
          room: { name: purpose.charAt(0).toUpperCase() + purpose.slice(1),
                  purpose: purpose } };
        rooms.push(room); scene.elements.push(room);
        (FURNITURE[purpose] || ["cassa", "torcia"]).slice(0, 3)
          .forEach(function (kind, k) {
            scene.elements.push({ id: fid + "-arredo" + ri2 + "-" + k,
              floorId: fid, kind: "oggetto", objKind: kind,
              x: Math.round(rx + rw * (0.25 + 0.25 * k)),
              y: Math.round(ry2 + rh * (0.3 + 0.2 * ((k + ri2) % 3))), size: 46 });
          });
        if (frng() < 0.3)
          scene.elements.push({ id: fid + "-trappola" + ri2, floorId: fid,
            kind: "oggetto", objKind: "trappola", secret: true,
            x: Math.round(rx + rw / 2), y: Math.round(ry2 + rh / 2), size: 50 });
      });
      /* corridoi a catena + porte sui perimetri delle stanze collegate */
      var doorAt = function (room, other, tag) {
        var cxr = room.x + room.w / 2, cyr = room.y + room.h / 2;
        var dx = (other.x + other.w / 2) - cxr, dy = (other.y + other.h / 2) - cyr;
        var px, py, dir;
        if (Math.abs(dx) / room.w > Math.abs(dy) / room.h) {
          px = dx > 0 ? room.x + room.w : room.x;
          py = clamp(cyr + dy * 0.25, room.y + 30, room.y + room.h - 30);
          dir = "v";
        } else {
          px = clamp(cxr + dx * 0.25, room.x + 30, room.x + room.w - 30);
          py = dy > 0 ? room.y + room.h : room.y;
          dir = "h";
        }
        var secret = frng() < 0.1;
        scene.elements.push({ id: fid + "-porta" + tag, floorId: fid,
          kind: "porta", x: Math.round(px), y: Math.round(py), dir: dir,
          size: 50, open: false, secret: secret || undefined,
          portal: { kind: secret ? "segreta" : "porta", toFloorId: fid,
            x: Math.round(px), y: Math.round(py), open: false,
            secret: secret || undefined } });
      };
      for (var r2 = 1; r2 < rooms.length; r2++) {
        var a = rooms[r2 - 1], b = rooms[r2];
        scene.elements.push({ id: fid + "-corridoio" + r2, floorId: fid,
          kind: "corridoio", width: 48, mat: "pietra", col: "#6e5f4c",
          points: [[Math.round(a.x + a.w / 2), Math.round(a.y + a.h / 2)],
                   [Math.round(b.x + b.w / 2), Math.round(a.y + a.h / 2)],
                   [Math.round(b.x + b.w / 2), Math.round(b.y + b.h / 2)]] });
        doorAt(a, b, r2 + "a"); doorAt(b, a, r2 + "b");
      }
      var first = rooms[0], last = rooms[rooms.length - 1];
      stairPos.push({ up: { x: Math.round(first.x + 56), y: Math.round(first.y + 56) },
                      down: { x: Math.round(last.x + last.w - 56),
                              y: Math.round(last.y + last.h - 56) } });
      scene.elements.push({ id: fid + "-etichetta", floorId: fid,
        kind: "etichetta", x: Math.round(last.x + last.w / 2),
        y: Math.round(last.y + 34), secret: true,
        text: fi === floorsN - 1 ? "Tesoro del dungeon" : "Scala in giù" });
    }
    /* scale: superficie -> piano 1 -> ... bidirezionali */
    var addStairs = function (fromFloor, fromPos, toFloor, toPos, tag, label) {
      scene.elements.push({ id: "scala-" + tag, floorId: fromFloor,
        kind: "portale", x: fromPos.x, y: fromPos.y, dir: "h", size: 60,
        open: true, label: label,
        portal: { kind: "scala", toFloorId: toFloor, x: toPos.x, y: toPos.y,
          open: true, label: label } });
      scene.elements.push({ id: "scala-obj-" + tag, floorId: fromFloor,
        kind: "oggetto", objKind: "scala", x: fromPos.x, y: fromPos.y, size: 60 });
    };
    addStairs(EXTERIOR_ID, { x: Math.round(scene.w / 2), y: Math.round(scene.h / 2) },
      "dungeon-f1", stairPos[0].up, "ingresso-giu", "Scendi nel dungeon");
    addStairs("dungeon-f1", stairPos[0].up, EXTERIOR_ID,
      { x: Math.round(scene.w / 2), y: ruin.y + ruin.h + 70 },
      "ingresso-su", "Risali in superficie");
    for (var si = 0; si < floorsN - 1; si++) {
      addStairs("dungeon-f" + (si + 1), stairPos[si].down,
        "dungeon-f" + (si + 2), stairPos[si + 1].up,
        "giu-" + (si + 1), "Scendi al Piano " + (si + 2));
      addStairs("dungeon-f" + (si + 2), stairPos[si + 1].up,
        "dungeon-f" + (si + 1), stairPos[si].down,
        "su-" + (si + 2), "Sali al Piano " + (si + 1));
    }
    return scene;
  }

  function buildSingleStructure(kind, seed, sizeKey, opts) {
    var wh = PRESET_SIZES[sizeKey] || PRESET_SIZES.media;
    var rng = rngFrom("preset|" + kind + "|" + seed + "|" + sizeKey);
    var scene = emptyScene(kind, seed, "", wh[0], wh[1], "terra");
    var dims = { casa: [420, 340], taverna: [560, 420], tempio: [560, 440],
      torre: [300, 300], bottega: [460, 360], rovina: [520, 400],
      fortezza: [760, 560] }[kind];
    var st = addStructureTo(scene, kind, { id: "ed0",
      seed: seed + "-" + kind, x: Math.round((wh[0] - dims[0]) / 2),
      y: Math.round((wh[1] - dims[1]) / 2 - 30), w: dims[0], h: dims[1],
      floors: opts.floors || (kind === "torre" ? 4 : kind === "fortezza" ? 2 : 2) });
    scene.name = st.name;
    scene.entrance = { floorId: EXTERIOR_ID,
      x: Math.round(wh[0] / 2), y: st.y + st.h + 80 };
    scene.elements.push({ id: "sentiero", floorId: EXTERIOR_ID, kind: "strada",
      width: 48, col: "#b89a6a",
      points: [[Math.round(wh[0] / 2), wh[1]], [Math.round(wh[0] / 2), st.y + st.h]] });
    scatterNature(scene, rng, 40,
      { avoid: [{ x: st.x, y: st.y, w: st.w, h: st.h }] });
    /* singolo edificio: interno subito materializzato, pronto da giocare */
    return materializeStructure(scene, st.id);
  }

  /* buildPreset(kind, {seed, size, floors, count}) ->
     {name, scene, entrance, summary:{structures,floors,elements}} */
  function buildPreset(kind, opts) {
    opts = opts || {};
    if (PRESET_KINDS.indexOf(kind) < 0) kind = "dungeon";
    var seed = str(opts.seed == null ? kind : opts.seed, 80);
    var sizeKey = PRESET_SIZES[opts.size] ? opts.size : "media";
    var scene;
    if (kind === "citta" || kind === "villaggio" || kind === "porto")
      scene = buildSettlement(kind, seed, sizeKey, opts);
    else if (kind === "isola") scene = buildIsland(seed, sizeKey, opts);
    else if (kind === "natura" || kind === "accampamento")
      scene = buildNature(kind, seed, sizeKey, opts);
    else if (kind === "dungeon") scene = buildDungeon(seed, sizeKey, opts);
    else scene = buildSingleStructure(kind, seed, sizeKey, opts);
    scene = sanitizeScene(scene) || scene;
    return { name: scene.name, scene: scene, entrance: clone(scene.entrance),
      summary: { structures: scene.structures.length,
                 floors: scene.floors.length,
                 elements: scene.elements.length,
                 lazyStructures: scene.structures.filter(function (s) {
                   return s.lazy && !s.lazy.materialized; }).length } };
  }

  /* ---------------- generatori: PNG abitanti ---------------- */
  var FIRST_NAMES = ["Aldo", "Berta", "Ciro", "Dora", "Elio", "Frida",
    "Gino", "Hana", "Ivo", "Lina", "Marco", "Nora", "Orazio", "Pina",
    "Reno", "Sara", "Tomaso", "Ugo", "Vera", "Zeno", "Alma", "Bruno",
    "Celia", "Dante", "Elena", "Fabio", "Greta", "Irene", "Luca", "Marta"];
  var LAST_NAMES = ["del Ponte", "Braci", "Ventolesto", "del Pozzo",
    "Martello", "delle Rose", "Fiumelento", "del Mercato", "Sassolungo",
    "della Torre", "Campoverde", "del Faro", "Nottechiara", "del Forno"];
  var NPC_ROLES = {
    casa: ["proprietario", "coniuge", "figlio adolescente", "nonna", "ospite"],
    taverna: ["oste", "cameriera", "cuoco", "musicista", "avventore abituale",
              "stalliere"],
    tempio: ["sacerdote", "accolito", "custode", "pellegrino", "guaritore"],
    torre: ["mago residente", "apprendista", "guardiano", "corvo parlante"],
    bottega: ["bottegaio", "apprendista", "cliente abituale", "garzone"],
    rovina: ["eremita", "tombarolo", "spirito inquieto"],
    fortezza: ["comandante", "guardia", "cuoco di guarnigione", "scudiero",
               "prigioniero"]
  };
  var NPC_SECRETS = ["nasconde un debito con la gilda",
    "ha visto qualcosa la notte dell'incendio e non lo racconta",
    "custodisce una chiave senza sapere cosa apre",
    "è in fuga da un matrimonio combinato",
    "vende informazioni a entrambe le fazioni",
    "ha un gemello che nessuno deve incontrare",
    "conosce un passaggio segreto e lo usa di nascosto",
    "sta risparmiando per lasciare il paese per sempre"];
  function randomName(rng) {
    return pick(rng, FIRST_NAMES) + " " + pick(rng, LAST_NAMES);
  }
  function generateInhabitants(type, seed, count) {
    var rng = rngFrom("abitanti|" + type + "|" + seed);
    var roles = NPC_ROLES[type] || NPC_ROLES.casa;
    var n = count == null ? ri(rng, 1, Math.min(4, roles.length))
      : clamp(int(count, 0), 0, CAPS.inhabitantsPerStructure);
    var used = {}, out = [];
    for (var i = 0; i < n; i++) {
      var name = randomName(rng), guard = 0;
      while (used[name] && guard++ < 8) name = randomName(rng);
      used[name] = 1;
      var npc = { name: name, role: roles[i % roles.length],
        attitude: pick(rng, ["amichevole", "amichevole", "neutrale", "neutrale", "ostile"]) };
      if (rng() < 0.45) npc.secret = pick(rng, NPC_SECRETS);
      out.push(npc);
    }
    return out;
  }
  /* PNG completi (forma sanitizeNpc) legati a una struttura */
  function generateNpcsForStructure(structure, seed) {
    var rng = rngFrom("png|" + structure.id + "|" + (seed || structure.seed));
    return (structure.inhabitants || []).map(function (p, i) {
      return { id: structure.id + "-npc" + i, name: p.name,
        role: p.role + " · " + structure.name, attitude: p.attitude,
        look: pick(rng, ["sguardo sveglio e mani sempre occupate",
          "cicatrice sottile sulla guancia", "ride prima di rispondere",
          "profuma di erbe e fumo di legna", "osserva le uscite, sempre"]),
        want: pick(rng, ["tenere al sicuro chi ama", "farsi un nome in paese",
          "pagare un vecchio debito", "vedere il mare almeno una volta",
          "che le cose tornino com'erano"]),
        tell: pick(rng, ["si tocca l'orecchio quando mente",
          "tamburella le dita sul tavolo", "evita lo sguardo sui soldi"]),
        leva: pick(rng, ["una promessa mantenuta", "notizie di un parente lontano",
          "un favore senza domande"]),
        secret: p.secret || "", phrases: "", notes: "Abitante di " + structure.name + ".",
        color: pick(rng, ["#38618c", "#4d7c3a", "#a03a5c", "#c14e12", "#7a4a8c"]),
        ac: null, hpMax: null, initMod: 0,
        attack: { name: "", bonus: 0, damage: "" },
        structureId: structure.id };
    });
  }

  /* ---------------- generatori: personaggio e party ----------------
     Tabelle classe/specie/background: stesse liste SRD di
     srd-identity.js; equipaggiamento iniziale: hero-wizard.js. */
  var CLASS_DATA = {
    barbaro: { name: "Barbaro", hit: 12, saves: ["FOR", "COS"], role: "tank",
      primary: ["FOR", "COS", "DES", "SAG", "CAR", "INT"], gold: 15,
      gear: ["Ascia bipenne", "Due asce da lancio", "Zaino da esploratore", "Giavellotti ×4"],
      attack: { name: "Ascia bipenne", damage: "1d12" } },
    bardo: { name: "Bardo", hit: 8, saves: ["DES", "CAR"], role: "supporto",
      primary: ["CAR", "DES", "COS", "SAG", "INT", "FOR"], gold: 15,
      gear: ["Stocco", "Liuto", "Armatura di cuoio", "Pugnale"],
      attack: { name: "Stocco", damage: "1d8" } },
    chierico: { name: "Chierico", hit: 8, saves: ["SAG", "CAR"], role: "guaritore",
      primary: ["SAG", "COS", "FOR", "CAR", "DES", "INT"], gold: 15,
      gear: ["Mazza", "Scudo", "Cotta di maglia", "Simbolo sacro"],
      attack: { name: "Mazza", damage: "1d6" } },
    druido: { name: "Druido", hit: 8, saves: ["INT", "SAG"], role: "controllo",
      primary: ["SAG", "COS", "DES", "INT", "CAR", "FOR"], gold: 15,
      gear: ["Scimitarra", "Armatura di cuoio", "Focus druidico", "Zaino da esploratore"],
      attack: { name: "Scimitarra", damage: "1d6" } },
    guerriero: { name: "Guerriero", hit: 10, saves: ["FOR", "COS"], role: "tank",
      primary: ["FOR", "COS", "DES", "SAG", "CAR", "INT"], gold: 15,
      gear: ["Spada lunga", "Scudo", "Cotta di maglia", "Balestra leggera"],
      attack: { name: "Spada lunga", damage: "1d8" } },
    ladro: { name: "Ladro", hit: 8, saves: ["DES", "INT"], role: "danni",
      primary: ["DES", "INT", "COS", "CAR", "SAG", "FOR"], gold: 15,
      gear: ["Stocco", "Arco corto", "Armatura di cuoio", "Arnesi da scasso"],
      attack: { name: "Stocco", damage: "1d8" } },
    mago: { name: "Mago", hit: 6, saves: ["INT", "SAG"], role: "controllo",
      primary: ["INT", "COS", "DES", "SAG", "CAR", "FOR"], gold: 15,
      gear: ["Bastone", "Libro degli incantesimi", "Focus arcano", "Zaino da studioso"],
      attack: { name: "Bastone", damage: "1d6" } },
    monaco: { name: "Monaco", hit: 8, saves: ["FOR", "DES"], role: "danni",
      primary: ["DES", "SAG", "COS", "FOR", "CAR", "INT"], gold: 15,
      gear: ["Spada corta", "Dardi ×10", "Zaino da esploratore"],
      attack: { name: "Colpo senz'armi", damage: "1d6" } },
    paladino: { name: "Paladino", hit: 10, saves: ["SAG", "CAR"], role: "tank",
      primary: ["FOR", "CAR", "COS", "SAG", "DES", "INT"], gold: 15,
      gear: ["Spada lunga", "Scudo", "Cotta di maglia", "Simbolo sacro"],
      attack: { name: "Spada lunga", damage: "1d8" } },
    ranger: { name: "Ranger", hit: 10, saves: ["FOR", "DES"], role: "danni",
      primary: ["DES", "SAG", "COS", "FOR", "CAR", "INT"], gold: 15,
      gear: ["Arco lungo", "Due spade corte", "Armatura di cuoio borchiato", "Zaino da esploratore"],
      attack: { name: "Arco lungo", damage: "1d8" } },
    stregone: { name: "Stregone", hit: 6, saves: ["COS", "CAR"], role: "danni",
      primary: ["CAR", "COS", "DES", "SAG", "INT", "FOR"], gold: 15,
      gear: ["Balestra leggera", "Focus arcano", "Zaino da esploratore", "Pugnale"],
      attack: { name: "Pugnale", damage: "1d4" } },
    warlock: { name: "Warlock", hit: 8, saves: ["SAG", "CAR"], role: "controllo",
      primary: ["CAR", "COS", "DES", "SAG", "INT", "FOR"], gold: 15,
      gear: ["Balestra leggera", "Focus arcano", "Armatura di cuoio", "Pugnale"],
      attack: { name: "Pugnale", damage: "1d4" } }
  };
  var SPECIES = [["aasimar", "Aasimar", 9], ["dragonide", "Dragonide", 9],
    ["elfo", "Elfo", 9], ["gnomo", "Gnomo", 7.5], ["goliath", "Goliath", 10.5],
    ["halfling", "Halfling", 7.5], ["nano", "Nano", 7.5], ["orco", "Orco", 9],
    ["tiefling", "Tiefling", 9], ["umano", "Umano", 9]];
  var BACKGROUNDS = ["Accolito", "Artigiano", "Ciarlatano", "Contadino",
    "Criminale", "Eremita", "Guida", "Intrattenitore", "Marinaio", "Mercante",
    "Nobile", "Saggio", "Scriba", "Soldato", "Viandante"];
  var APPEARANCES = ["capelli raccolti in una treccia con un filo rosso",
    "occhi di due colori diversi", "una cicatrice a forma di falce sul mento",
    "sempre un fiore secco all'occhiello", "mani callose e unghie curatissime",
    "un tatuaggio di costellazioni sull'avambraccio",
    "ride con gli occhi prima che con la bocca",
    "porta gli stivali sempre lucidissimi, anche nel fango"];
  var TRAITS = ["colleziona tappi di bottiglia di ogni taverna",
    "parla agli animali come fossero colleghi",
    "non lascia mai un pasto a metà, per principio",
    "annota tutto su un taccuino impermeabile",
    "sfida chiunque a braccio di ferro, poi offre da bere",
    "canticchia quando è nervoso", "dorme con la schiena al muro",
    "regala sempre la prima moneta guadagnata in un posto nuovo"];
  var HERO_SECRETS = ["è l'erede scomparso di una casa minore",
    "ha disertato e qualcuno lo cerca", "deve una fortuna alla gilda dei ladri",
    "ha giurato di non uccidere più, e lo nasconde al gruppo",
    "porta addosso una lettera mai consegnata",
    "il suo mentore è diventato ciò che combatteva"];
  var HERO_FIRST = ["Lyra", "Kael", "Mira", "Dain", "Sylas", "Bryn", "Orin",
    "Tessa", "Rurik", "Elowen", "Finn", "Isolde", "Corin", "Nym", "Alder",
    "Vesna", "Haldor", "Perrin", "Sable", "Torin"];
  var HERO_EPITHET = ["Ventolesto", "Braciere", "del Guado", "Martellofino",
    "Occhiluna", "delle Nebbie", "Sassovivo", "del Faro", "Nottechiara",
    "Campolungo"];

  function statMod(v) { return Math.floor((v - 10) / 2); }
  function profBonus(level) { return 2 + Math.floor((clamp(level, 1, 20) - 1) / 4); }

  /* Personaggio casuale con lucchetti per campo. locks: {name, speciesId,
     classId, background, level, stats:{FOR..} (parziale ok), equipment:[nomi],
     appearance, trait, secret}. Rigenera = nuovo seme, lucchetti fermi.
     Ritorna {character (forma sanitizeCharacter), extras:{appearance,
     trait, secret, role}, seed}. Il segreto NON finisce nella scheda:
     sta in extras, il DM decide dove annotarlo. */
  function randomCharacter(opts) {
    opts = opts || {};
    var locks = opts.locks || {};
    var seed = str(opts.seed == null ? "eroe" : opts.seed, 80);
    var rng = rngFrom("personaggio|" + seed);
    var classIds = Object.keys(CLASS_DATA);
    var classId = CLASS_DATA[locks.classId] ? locks.classId : pick(rng, classIds);
    var cl = CLASS_DATA[classId];
    var speciesRow = SPECIES.filter(function (s) { return s[0] === locks.speciesId; })[0]
      || pick(rng, SPECIES);
    var level = clamp(int(locks.level != null ? locks.level : opts.level, 1), 1, 20);
    var name = locks.name ? str(locks.name, 60)
      : pick(rng, HERO_FIRST) + " " + pick(rng, HERO_EPITHET);
    var background = BACKGROUNDS.indexOf(locks.background) >= 0
      ? locks.background : pick(rng, BACKGROUNDS);
    var scores;
    if (opts.method === "roll") {
      scores = [0, 0, 0, 0, 0, 0].map(function () {
        var d = [0, 0, 0, 0].map(function () { return ri(rng, 1, 6); })
          .sort(function (a, b) { return b - a; });
        return d[0] + d[1] + d[2];
      }).sort(function (a, b) { return b - a; });
    } else scores = [15, 14, 13, 12, 10, 8];
    var stats = {};
    cl.primary.forEach(function (k, i) { stats[k] = scores[i]; });
    if (locks.stats && typeof locks.stats === "object")
      ["FOR", "DES", "COS", "INT", "SAG", "CAR"].forEach(function (k) {
        if (isFinite(locks.stats[k])) stats[k] = clamp(int(locks.stats[k], 10), 1, 30);
      });
    var conMod = statMod(stats.COS);
    var hpMax = Math.max(1, cl.hit + conMod +
      (level - 1) * Math.max(1, Math.floor(cl.hit / 2) + 1 + conMod));
    var equipment = Array.isArray(locks.equipment) && locks.equipment.length
      ? locks.equipment.map(function (g) { return str(g, 80); }).slice(0, 100)
      : cl.gear.slice();
    var appearance = locks.appearance ? str(locks.appearance, 200) : pick(rng, APPEARANCES);
    var trait = locks.trait ? str(locks.trait, 200) : pick(rng, TRAITS);
    var secret = locks.secret ? str(locks.secret, 300) : pick(rng, HERO_SECRETS);
    var character = {
      id: "pg-" + hashSeed(seed + "|" + name).toString(36),
      name: name,
      cls: cl.name + " " + speciesRow[1].toLowerCase(),
      classId: classId, speciesId: speciesRow[0], subclass: "",
      background: background, feat: "",
      spellAbility: { bardo: "CAR", chierico: "SAG", druido: "SAG",
        mago: "INT", paladino: "CAR", ranger: "SAG", stregone: "CAR",
        warlock: "CAR" }[classId] || "",
      gold: cl.gold,
      inventory: equipment.map(function (g) {
        return { name: g, qty: 1, note: "Equipaggiamento iniziale" };
      }),
      spells: [], spellSlots: [0,0,0,0,0,0,0,0,0].map(function () {
        return { max: 0, used: 0 };
      }),
      level: level, color: pick(rng, ["#38618c", "#4d7c3a", "#a03a5c",
        "#c14e12", "#7a4a8c", "#2f7d74", "#b3352b"]),
      portrait: "", hp: hpMax, hpMax: hpMax, xp: 0,
      ac: 10 + statMod(stats.DES), speed: speciesRow[2],
      stats: stats,
      saveProf: { FOR: cl.saves.indexOf("FOR") >= 0,
        DES: cl.saves.indexOf("DES") >= 0, COS: cl.saves.indexOf("COS") >= 0,
        INT: cl.saves.indexOf("INT") >= 0, SAG: cl.saves.indexOf("SAG") >= 0,
        CAR: cl.saves.indexOf("CAR") >= 0 },
      skillProf: {},
      attack: { name: cl.attack.name,
        bonus: profBonus(level) + statMod(stats[cl.primary[0]]),
        damage: cl.attack.damage },
      notes: "Aspetto: " + appearance + ".\nTratto: " + trait + ".",
      conditions: [], visible: true, conc: "",
      token: { x: 800, y: 560, rot: 0, scalePct: 100,
        loc: { mapId: null, floorId: EXTERIOR_ID, x: 800, y: 560,
               rot: 0, scalePct: 100 } }
    };
    return { character: character, seed: seed,
      extras: { appearance: appearance, trait: trait, secret: secret,
                role: cl.role } };
  }

  /* Party bilanciato: ruoli coperti in ordine tank/guaritore/danni/
     controllo/supporto, nomi e specie distinti dove possibile. */
  function randomParty(opts) {
    opts = opts || {};
    var seed = str(opts.seed == null ? "party" : opts.seed, 80);
    var size = clamp(int(opts.size, 4), 1, 8);
    var level = clamp(int(opts.level, 1), 1, 20);
    var rng = rngFrom("party|" + seed);
    var roleOrder = ["tank", "guaritore", "danni", "controllo", "supporto",
                     "danni", "tank", "controllo"];
    var byRole = {};
    Object.keys(CLASS_DATA).forEach(function (id) {
      var r = CLASS_DATA[id].role;
      (byRole[r] = byRole[r] || []).push(id);
    });
    var usedNames = {}, usedSpecies = {}, members = [];
    for (var i = 0; i < size; i++) {
      var role = roleOrder[i];
      var classId = pick(rng, byRole[role]);
      var member = randomCharacter({ seed: seed + "-m" + i, level: level,
        method: opts.method, locks: { classId: classId } });
      var guard = 0;
      while ((usedNames[member.character.name] ||
              usedSpecies[member.character.speciesId]) && guard++ < 6) {
        member = randomCharacter({ seed: seed + "-m" + i + "r" + guard,
          level: level, method: opts.method, locks: { classId: classId } });
      }
      usedNames[member.character.name] = 1;
      usedSpecies[member.character.speciesId] = 1;
      members.push(member);
    }
    return { seed: seed, level: level, members: members,
      roles: members.map(function (m) { return m.extras.role; }) };
  }

  /* ---------------- generatori: negozio / incontro / bottino ---------------- */
  var SHOP_CATALOG = {
    fabbro: [["Chiodi da scalata (10)", 1], ["Catena (3 m)", 5],
      ["Piede di porco", 2], ["Ferri di cavallo", 1], ["Grimaldelli di scorta", 8],
      ["Martello da guerra", 15], ["Scudo di ferro", 10]],
    alchimista: [["Pozione di guarigione", 50], ["Antitossina", 50],
      ["Fuoco dell'alchimista", 50], ["Acido (fiala)", 25],
      ["Erbe essiccate rare", 12], ["Inchiostro simpatico", 20]],
    emporio: [["Razioni (1 giorno)", 1], ["Torce (5)", 1], ["Corda (15 m)", 1],
      ["Zaino", 2], ["Borraccia", 1], ["Coperta pesante", 2],
      ["Lanterna schermata", 5], ["Olio per lanterna", 1]],
    armi: [["Spada lunga", 15], ["Arco lungo", 50], ["Balestra leggera", 25],
      ["Pugnale", 2], ["Ascia da battaglia", 10], ["Frecce (20)", 1],
      ["Stocco", 25]],
    armature: [["Armatura di cuoio", 10], ["Cuoio borchiato", 45],
      ["Cotta di maglia", 75], ["Scudo", 10], ["Elmo di ferro", 8],
      ["Guanti rinforzati", 4]],
    libri: [["Mappa della regione", 15], ["Diario rilegato", 5],
      ["Trattato di erboristeria", 30], ["Atlante delle stelle", 40],
      ["Pergamena bianca (5)", 5], ["Calamaio e penne", 3]],
    erborista: [["Erbe curative", 8], ["Cataplasma", 5], ["Tisana del sonno", 3],
      ["Radice amara", 2], ["Olio di lavanda", 4], ["Semi rari", 10]],
    gioielliere: [["Anello d'argento", 25], ["Collana di perle", 100],
      ["Gemma grezza", 50], ["Spilla smaltata", 18], ["Orecchini d'oro", 40]]
  };
  /* Catalogo oggetti 5.0 (179) in forma lootList, se caricato
     (src/js/contenuti-50.js). Senza catalogo (test puri, moduli
     isolati) restano i preset SHOP_CATALOG 4.3: stessa forma items. */
  function oggettiCatalogo() {
    var c = global && global.__braciereContenuti50;
    return (c && Array.isArray(c.oggetti)) ? c.oggetti : [];
  }
  var SHOP_POOLS = {
    fabbro: function (o) {
      return o.categoria === "Armi" || o.categoria === "Armature"; },
    alchimista: function (o) {
      return /pozione|antitossina|acido|fuoco|olio|fiala|elisir/i
        .test(o.name + " " + o.proprieta); },
    emporio: function (o) { return o.categoria === "Equipaggiamento"; },
    armi: function (o) { return o.categoria === "Armi"; },
    armature: function (o) { return o.categoria === "Armature"; },
    libri: function (o) {
      return /libro|pergamena|mappa|inchiostro|tomo|atlante|diario/i
        .test(o.name + " " + o.descrizione); },
    erborista: function (o) {
      return /erbe|pozione|antitossina|unguento|radice|tisana/i
        .test(o.name + " " + o.descrizione); },
    gioielliere: function (o) {
      return o.categoria === "Oggetti magici" &&
        (o.rarita === "comune" || o.rarita === "non comune"); },
    tecnologia: function (o) { return o.categoria === "Tecnologia"; }
  };
  /* Pool di bottega dal catalogo: filtro per tipo e, se richiesto,
     per tema (fantasy/cyberpunk); default tutto il catalogo del tipo. */
  function shopPool(type, tema) {
    var pred = SHOP_POOLS[type] || SHOP_POOLS.emporio;
    return oggettiCatalogo().filter(function (o) {
      return pred(o) && (!tema || o.tema === tema);
    });
  }
  function generateShop(opts) {
    opts = opts || {};
    var type = (SHOP_CATALOG[opts.type] || opts.type === "tecnologia")
      ? opts.type : "emporio";
    var tema = (opts.tema === "fantasy" || opts.tema === "cyberpunk")
      ? opts.tema : "";
    var seed = str(opts.seed == null ? type : opts.seed, 80);
    var rng = rngFrom("negozio|" + type + "|" + tema + "|" + seed);
    var markup = 0.85 + rng() * 0.5;
    var pool = shopPool(type, tema);
    var rows = pool.length >= 4
      ? pool.map(function (o) {
          return [o.name, o.price, o.note,
                  o.categoria === "Oggetti magici" ||
                  o.categoria === "Tecnologia" || o.rarita !== "comune"];
        })
      : (SHOP_CATALOG[type] || SHOP_CATALOG.emporio)
          .map(function (row) { return [row[0], row[1], type, false]; });
    var items = shuffle(rng, rows)
      .slice(0, clamp(int(opts.count, 6), 1, 20))
      .map(function (row) {
        return { name: row[0],
          price: Math.max(1, Math.round(row[1] * markup)),
          qty: row[3] ? 1 : ri(rng, 1, 6), note: row[2] };
      });
    return { type: type, tema: tema || "tutti", seed: seed,
             markup: Math.round(markup * 100) / 100, items: items };
  }

  var ENCOUNTER_MONSTERS = [
    ["Cultista", "1/8", 25], ["Bandito", "1/8", 25], ["Goblin", "1/4", 50],
    ["Scheletro", "1/4", 50], ["Zombie", "1/4", 50], ["Lupo", "1/4", 50],
    ["Orco", "1/2", 100], ["Ragno gigante", "1", 200],
    ["Cavaliere", "3", 700], ["Strega", "3", 700], ["Capo orco", "4", 1100],
    ["Giovane drago", "6", 2300]
  ];
  function generateEncounter(opts) {
    opts = opts || {};
    var seed = str(opts.seed == null ? "incontro" : opts.seed, 80);
    var partyLevel = clamp(int(opts.partyLevel, 3), 1, 20);
    var partySize = clamp(int(opts.partySize, 4), 1, 8);
    var difficulty = ["facile", "medio", "difficile", "mortale"]
      .indexOf(opts.difficulty) >= 0 ? opts.difficulty : "medio";
    var mult = { facile: 0.5, medio: 1, difficile: 1.6, mortale: 2.4 }[difficulty];
    var budget = Math.round(partySize * 60 * Math.pow(partyLevel, 1.45) * mult);
    var rng = rngFrom("incontro|" + seed + "|" + partyLevel + "|" + difficulty);
    var pool = ENCOUNTER_MONSTERS.filter(function (m) {
      return m[2] <= budget * 0.9;
    });
    if (!pool.length) pool = [ENCOUNTER_MONSTERS[0]];
    var groups = {}, total = 0, guard = 0;
    while (total < budget * 0.75 && guard++ < 24) {
      var m = pick(rng, pool);
      if (total + m[2] > budget * 1.15 && total > 0) continue;
      groups[m[0]] = groups[m[0]] || { name: m[0], cr: m[1], xpEach: m[2], count: 0 };
      groups[m[0]].count++;
      total += m[2];
    }
    return { seed: seed, environment: str(opts.environment || "dungeon", 40),
      partyLevel: partyLevel, partySize: partySize, difficulty: difficulty,
      budgetXp: budget, totalXp: total,
      monsters: Object.keys(groups).map(function (k) { return groups[k]; }) };
  }
  /* Pool bottino dal catalogo per fascia: rarita' crescente col tier,
     tema opzionale. Vuoto senza catalogo: resta il bottino 4.3. */
  function lootPool(tier, tema) {
    var rarita = [[], ["comune"], ["comune", "non comune"],
                  ["non comune", "raro"],
                  ["raro", "molto raro", "leggendario"]]
      [clamp(int(tier, 1), 1, 4)];
    var pool = oggettiCatalogo().filter(function (o) {
      return rarita.indexOf(o.rarita) >= 0 && (!tema || o.tema === tema);
    });
    /* tema senza oggetti in fascia (es. cyberpunk raro+): allarga la
       rarita' restando nel tema, invece di bottino senza catalogo */
    if (!pool.length && tema)
      pool = oggettiCatalogo().filter(function (o) {
        return o.tema === tema; });
    return pool;
  }
  function generateLoot(opts) {
    opts = opts || {};
    var tier = clamp(int(opts.tier, 1), 1, 4);
    var tema = (opts.tema === "fantasy" || opts.tema === "cyberpunk")
      ? opts.tema : "";
    var seed = str(opts.seed == null ? "bottino" : opts.seed, 80);
    var rng = rngFrom("bottino|" + tier + "|" + tema + "|" + seed);
    var coinBase = [0, 40, 300, 1500, 6000][tier];
    var gems = ["quarzo fumé", "ametista", "perla", "rubino grezzo",
      "smeraldo", "zaffiro", "opale nero"];
    var curios = ["chiave di bronzo senza serratura nota",
      "mappa parziale su pelle", "anello con sigillo sconosciuto",
      "fiala che brilla al buio", "moneta di un regno caduto",
      "lettera sigillata mai aperta"];
    var items = [];
    var nGems = ri(rng, 0, tier + 1);
    for (var i = 0; i < nGems; i++)
      items.push({ name: "Gemma: " + pick(rng, gems),
        price: [0, 10, 50, 250, 1000][tier], qty: 1, note: "bottino" });
    if (rng() < 0.7)
      items.push({ name: pick(rng, curios), price: 0, qty: 1, note: "curiosità" });
    if (rng() < 0.35 + tier * 0.12)
      items.push({ name: "Pozione di guarigione", price: 50, qty: ri(rng, 1, 3),
        note: "bottino" });
    /* 1-2 oggetti veri dal catalogo 5.0, fascia di rarita' del tier */
    var pool = lootPool(tier, tema);
    if (pool.length) {
      var picked = shuffle(rng, pool).slice(0, tier >= 3 ? 2 : 1);
      picked.forEach(function (o) {
        items.push({ name: o.name, price: o.price, qty: 1,
          note: "bottino · " + o.note });
      });
    }
    return { seed: seed, tier: tier, tema: tema || "tutti",
      gold: Math.round(coinBase * (0.5 + rng())),
      items: items };
  }
  /* Seme successivo per «rigenera» mantenendo i lucchetti */
  function rerollSeed(seed) {
    var m = String(seed == null ? "" : seed).match(/^(.*?)(\d+)$/);
    return m ? m[1] + (parseInt(m[2], 10) + 1)
             : String(seed || "seme") + "-2";
  }

  /* ---------------- editor facile: timbri e ispettore (puri) ----------------
     Un timbro = una transazione: applyStamp ritorna la nuova scena e
     l'inversa (scena precedente) per un annulla in un solo gesto. */
  var STAMP_TYPES = STRUCTURE_TYPES.concat(["stanza", "accampamento"]);
  function applyStamp(scene, stamp, opts) {
    opts = opts || {};
    var before = clone(scene);
    var next = clone(scene);
    var x = int(opts.x, Math.round(scene.w / 2 - 150));
    var y = int(opts.y, Math.round(scene.h / 2 - 110));
    var w = clamp(int(opts.w, 300), 80, 2000);
    var h = clamp(int(opts.h, 240), 80, 2000);
    var seed = str(opts.seed == null
      ? stamp + "-" + x + "-" + y + "-" + next.structures.length : opts.seed, 80);
    var result = { scene: null, structureId: null, elementIds: [],
      transaction: { label: "Timbro " + stamp, undoScene: before } };
    if (STRUCTURE_TYPES.indexOf(stamp) >= 0) {
      var id = okId(opts.id) || ("st-" + hashSeed(seed + "|" + stamp).toString(36) +
        "-" + next.structures.length);
      var st = addStructureTo(next, stamp, { id: id, seed: seed,
        x: x, y: y, w: w, h: h, floors: opts.floors, name: opts.name,
        inhabitants: opts.inhabitants });
      result.structureId = st.id;
      result.elementIds = next.elements.filter(function (e) {
        return e.structureId === st.id;
      }).map(function (e) { return e.id; });
      if (opts.materialize) next = materializeStructure(next, st.id);
    } else if (stamp === "stanza") {
      var fid = floorById(next, opts.floorId) ? opts.floorId : EXTERIOR_ID;
      var rid = "stanza-" + hashSeed(seed).toString(36) + "-" + next.elements.length;
      next.elements.push({ id: rid, floorId: fid, kind: "stanza",
        x: x, y: y, w: w, h: h, mat: "pietra",
        room: { name: str(opts.name || "Nuova stanza", 60), purpose: "stanza" } });
      next.elements.push({ id: rid + "-muro", floorId: fid, kind: "muro",
        width: 12, mat: "pietra",
        points: [[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]] });
      next.elements.push({ id: rid + "-porta", floorId: fid, kind: "porta",
        x: x + Math.round(w / 2), y: y + h, dir: "h", size: 50, open: false,
        portal: { kind: "porta", toFloorId: fid,
          x: x + Math.round(w / 2), y: y + h, open: false } });
      result.elementIds = [rid, rid + "-muro", rid + "-porta"];
    } else if (stamp === "accampamento") {
      var cid = "campo-" + hashSeed(seed).toString(36) + "-" + next.elements.length;
      next.elements.push({ id: cid + "-palizzata", floorId: EXTERIOR_ID,
        kind: "muro", width: 14, mat: "legno",
        points: [[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]] });
      next.elements.push({ id: cid + "-cancello", floorId: EXTERIOR_ID,
        kind: "portale", x: x + Math.round(w / 2), y: y + h, dir: "h",
        size: 70, open: false, label: "Cancello",
        portal: { kind: "cancello", toFloorId: EXTERIOR_ID,
          x: x + Math.round(w / 2), y: y + h - 50, open: false } });
      next.elements.push({ id: cid + "-fuoco", floorId: EXTERIOR_ID,
        kind: "oggetto", objKind: "fuoco",
        x: x + Math.round(w / 2), y: y + Math.round(h / 2), size: 64 });
      result.elementIds = [cid + "-palizzata", cid + "-cancello", cid + "-fuoco"];
    } else {
      return { scene: before, structureId: null, elementIds: [],
        transaction: { label: "Timbro sconosciuto", undoScene: before },
        error: "Timbro sconosciuto: " + stamp };
    }
    result.scene = sanitizeScene(next) || next;
    return result;
  }
  function inspectElement(scene, elementId) {
    var el = elementById(scene, elementId);
    if (!el) return null;
    var floor = floorById(scene, el.floorId);
    var st = el.structureId ? structureById(scene, el.structureId) : null;
    return { element: clone(el),
      floorName: floor ? floor.name : el.floorId,
      structureName: st ? st.name : null,
      isPortal: !!el.portal,
      portalTarget: el.portal ? (el.portal.toFloorId || el.portal.toMapId || null) : null,
      issues: validateScene(scene).filter(function (i) {
        return i.elementId === elementId;
      }) };
  }
  function inspectStructure(scene, structureId) {
    var st = structureById(scene, structureId);
    if (!st) return null;
    return { structure: clone(st), roof: roofFor(st),
      materialized: !(st.lazy && !st.lazy.materialized),
      floors: st.floorIds.map(function (fid) {
        var f = floorById(scene, fid);
        return f ? { id: f.id, name: f.name, level: f.level,
          rooms: roomsOfFloor(scene, fid).map(function (r) { return r.room.name; }) }
          : { id: fid, name: "(interno da generare)", level: null, rooms: [] };
      }),
      inhabitants: clone(st.inhabitants || []),
      shop: st.shopType ? generateShop({ type: st.shopType, seed: st.seed }) : null };
  }
  /* Modifica validata di un elemento (ispettore): puro, ritorna scena */
  function updateElement(scene, elementId, patch) {
    var next = clone(scene);
    var el = elementById(next, elementId);
    if (!el || !patch || typeof patch !== "object") return scene;
    ["x", "y", "w", "h", "size", "rot", "lvl"].forEach(function (k) {
      if (isFinite(patch[k])) el[k] = +patch[k];
    });
    if (patch.label != null) el.label = str(patch.label, 60);
    if (patch.text != null && el.kind === "etichetta") el.text = str(patch.text, 48);
    if (patch.col && okCol(patch.col)) el.col = okCol(patch.col);
    if (MATERIALS.indexOf(patch.mat) >= 0) el.mat = patch.mat;
    if (typeof patch.open === "boolean") {
      el.open = patch.open;
      if (el.portal) el.portal.open = patch.open;
    }
    if (typeof patch.secret === "boolean") el.secret = patch.secret || undefined;
    if (typeof patch.hidden === "boolean") el.hidden = patch.hidden || undefined;
    if (patch.portal && el.portal) {
      if (okId(patch.portal.toFloorId)) el.portal.toFloorId = patch.portal.toFloorId;
      if (typeof patch.portal.locked === "boolean")
        el.portal.locked = patch.portal.locked || undefined;
    }
    return sanitizeScene(next) || next;
  }

  /* ---------------- API ---------------- */
  var api = {
    CAPS: CAPS, STRUCTURE_TYPES: STRUCTURE_TYPES,
    ELEMENT_KINDS: ELEMENT_KINDS, PORTAL_KINDS: PORTAL_KINDS,
    ROOF_STYLES: ROOF_STYLES, PRESET_KINDS: PRESET_KINDS,
    SHOP_TYPES: SHOP_TYPES, STAMP_TYPES: STAMP_TYPES,
    EXTERIOR_ID: EXTERIOR_ID,
    hashSeed: hashSeed, mulberry32: mulberry32, rngFrom: rngFrom,
    sanitizeScene: sanitizeScene, sanitizeElement: sanitizeElement,
    sanitizeStructure: sanitizeStructure, sanitizeFloor: sanitizeFloor,
    sanitizeFog: sanitizeFog, sanitizePortal: sanitizePortal,
    sanitizeTokenLoc: sanitizeTokenLoc, migrateTokenLoc: migrateTokenLoc,
    applyTokenLoc: applyTokenLoc, setTokenPos: setTokenPos,
    migrateEntryScene: migrateEntryScene,
    elementFromDrawing: elementFromDrawing,
    drawingObjectFromElement: drawingObjectFromElement,
    elementsToDrawing: elementsToDrawing,
    mergeDrawingIntoScene: mergeDrawingIntoScene,
    floorById: floorById, structureById: structureById,
    elementById: elementById, elementsOfFloor: elementsOfFloor,
    roomsOfFloor: roomsOfFloor, worldPos: worldPos,
    roofFor: roofFor, roofVisibility: roofVisibility, windowsFor: windowsFor,
    pointFogged: pointFogged, pointInShape: pointInShape,
    visibleElementsFor: visibleElementsFor,
    snapshotFloorFor: snapshotFloorFor,
    snapshotSceneForPlayer: snapshotSceneForPlayer,
    traversePortal: traversePortal, portalsOf: portalsOf,
    validateScene: validateScene,
    buildStructure: buildStructure,
    buildStructureInterior: buildStructureInterior,
    materializeStructure: materializeStructure,
    materializeAll: materializeAll,
    buildPreset: buildPreset,
    generateInhabitants: generateInhabitants,
    generateNpcsForStructure: generateNpcsForStructure,
    randomCharacter: randomCharacter, randomParty: randomParty,
    generateShop: generateShop, shopPool: shopPool, lootPool: lootPool,
    generateEncounter: generateEncounter,
    generateLoot: generateLoot, rerollSeed: rerollSeed,
    applyStamp: applyStamp, inspectElement: inspectElement,
    inspectStructure: inspectStructure, updateElement: updateElement,
    CLASS_DATA: CLASS_DATA, SPECIES: SPECIES, BACKGROUNDS: BACKGROUNDS
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (global && typeof global === "object") {
    global.Scene43 = api;
    /* globali di comodo per i moduli esistenti (persistenza/tavolo) */
    global.sanitizeScene43 = sanitizeScene;
    global.migrateEntryScene43 = migrateEntryScene;
  }
})(typeof window !== "undefined" ? window : globalThis);
