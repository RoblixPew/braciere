/* =====================================================================
   Braciere 5.0 (pivot) — vista mappa 3D alternativa wgpu/Rust,
   DIETRO FLAG, nella sezione Mappa esistente.

   Flag: localStorage "braciere-renderer50-v1"="1", oppure
   window.__BRACIERE_RENDERER50__ === true prima del caricamento,
   oppure ?renderer50=1 nell'URL (?renderer50=0 forza spento).
   Console: BraciereRenderer50.setFlag(true/false).

   A flag spento questo file espone solo l'API flag e ritorna:
   nessun pulsante, nessun canvas, nessun byte di asset caricato,
   vista Three.js 4.3 (map3d.js) e dadi invariati. A flag acceso
   aggiunge un pulsante "5.0" nelle barre 3D esistenti (DM,
   anteprima, finestra giocatori, sessione: stessi controlli
   DM=giocatori) e, al clic, un canvas wgpu nel riquadro mappa
   sopra la vista Three (che resta sotto, intatta, come fallback:
   spegnendo il pulsante o in caso di errore WebGPU/WebGL2 si
   torna a lei senza ricaricare).

   Dati: stesse sorgenti di map3d.js — DM da window.state,
   giocatori SOLO dallo snapshot sanificato (pedine nascoste o
   sotto nebbia filtrate qui come lì, mai create in scena;
   oggetti trappola/etichette segrete esclusi per i giocatori).
   Controlli identici allo schema 4.3: sinistro seleziona/trascina
   pedina (sul vuoto ruota), destro ruota camera, centrale o
   Maiusc+sinistro sposta, rotella/pizzico zoom verso il cursore,
   touch un dito ruota/trascina se consentito, due dita pan/
   pizzico, WASD/frecce, doppio clic inquadra. I giocatori
   muovono solo la propria pedina se il DM lo consente
   (joinSendMove), come in 4.3: nessun permesso nuovo.
   ===================================================================== */
(function () {
  "use strict";
  var G = typeof window !== "undefined" ? window : globalThis;
  if (G.__braciereRenderer50) return;
  G.__braciereRenderer50 = true;

  var FLAG_KEY = "braciere-renderer50-v1";
  var PREF_KEY = "braciere-renderer50-prefs-v1";
  var SNAPSHOT_KEY = "braciere-vista-giocatori-v1";
  var MAX_TOKENS = 80, MAX_WALLS = 900, MAX_OBJECTS = 250;

  function flagDaUrl() {
    try {
      var m = /[?&]renderer50=([01])/.exec(G.location.search || "");
      return m ? m[1] === "1" : null;
    } catch (e) { return null; }
  }
  function flagAcceso() {
    var url = flagDaUrl();
    if (url !== null) return url;
    if (G.__BRACIERE_RENDERER50__ === true) return true;
    if (G.__BRACIERE_RENDERER50__ === false) return false;
    try { return G.localStorage.getItem(FLAG_KEY) === "1"; }
    catch (e) { return false; }
  }

  var viste = []; /* viste attive {container, btn, ...} */
  var assetPromise = null;

  G.BraciereRenderer50 = {
    attivo: flagAcceso,
    setFlag: function (on) {
      try {
        if (on) G.localStorage.setItem(FLAG_KEY, "1");
        else G.localStorage.removeItem(FLAG_KEY);
      } catch (e) {}
      G.__BRACIERE_RENDERER50__ = !!on;
      if (on) avvia();
      else viste.slice().forEach(function (v) { chiudiVista(v); });
      return flagAcceso();
    },
    stato: function () {
      return {
        flag: flagAcceso(),
        assetCaricato: !!G.__BraciereRenderer50Asset,
        viste: viste.map(function (v) {
          return { audience: v.audience, fps: Math.round(v.fps || 0),
                   info: v.info || null, errore: v.errore || null };
        })
      };
    }
  };

  if (!flagAcceso()) return;

  /* ================= utilità ================= */
  function isNum(v) { return typeof v === "number" && isFinite(v); }
  function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }
  function numOr(v, d) { var n = parseFloat(v); return isFinite(n) ? n : d; }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function cellOf(grid) {
    var s = grid && isNum(grid.size) ? grid.size : 50;
    return clamp(s, 10, 400);
  }
  function worldToScene(wx, wy, map, grid) {
    var cell = cellOf(grid);
    var w = numOr(map && map.w, 1600), h = numOr(map && map.h, 1100);
    return { x: (numOr(wx, w / 2) - w / 2) / cell,
             z: (numOr(wy, h / 2) - h / 2) / cell };
  }
  function sceneToWorld(sx, sz, map, grid) {
    var cell = cellOf(grid);
    var w = numOr(map && map.w, 1600), h = numOr(map && map.h, 1100);
    return { x: sx * cell + w / 2, y: sz * cell + h / 2 };
  }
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
    (Array.isArray(fog.ops) ? fog.ops : []).forEach(function (op) {
      if (op && op.shape && pointInShape(p, op.shape))
        fogged = op.op === "hide";
    });
    return fogged;
  }
  function cleanColor(c, fallback) {
    return /^#[0-9a-f]{6}$/i.test(c || "") ? c : (fallback || "#d96c2c");
  }

  /* ================= preferenze pannello ================= */
  var prefs = { scena: "mappa", qualita: "auto", grading: "cinematico",
                muro: "pietra", tetto: "tegole", ora: 10.5, tema: "fantasy" };
  try {
    var rawPrefs = JSON.parse(G.localStorage.getItem(PREF_KEY) || "null");
    if (rawPrefs) Object.keys(prefs).forEach(function (k) {
      if (rawPrefs[k] != null) prefs[k] = rawPrefs[k];
    });
  } catch (e) {}
  function salvaPrefs() {
    try { G.localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); }
    catch (e) {}
  }

  /* ================= asset WASM (lazy, solo flag acceso) ================= */
  function caricaAsset() {
    if (G.__BraciereRenderer50Asset) return Promise.resolve(G.__BraciereRenderer50Asset);
    if (assetPromise) return assetPromise;
    var candidati = [];
    if (G.__BRACIERE_RENDERER50_ASSET__) candidati.push(G.__BRACIERE_RENDERER50_ASSET__);
    candidati.push("renderer50-asset.js", "../renderer50-asset.js");
    assetPromise = candidati.reduce(function (catena, src) {
      return catena.catch(function () {
        return new Promise(function (resolve, reject) {
          var s = document.createElement("script");
          s.src = src;
          s.onload = function () {
            if (G.__BraciereRenderer50Asset) resolve(G.__BraciereRenderer50Asset);
            else reject(new Error("asset senza API"));
          };
          s.onerror = function () { reject(new Error("asset non trovato: " + src)); };
          document.head.appendChild(s);
        });
      });
    }, Promise.reject(new Error("inizio"))).then(function (asset) {
      var bin = atob(asset.wasmB64);
      var bytes = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return asset.init({ module_or_path: bytes }).then(function () { return asset; });
    });
    assetPromise.catch(function () { assetPromise = null; });
    return assetPromise;
  }

  /* ================= dati superficie (come map3d.js) ================= */
  function roomsFromDrawing(drawing) {
    return ((drawing && drawing.objects) || [])
      .filter(function (o) { return o.type === "stanza"; })
      .map(function (o) { return { x: o.x, y: o.y, w: o.w, h: o.h }; });
  }
  function storedSnapshot() {
    try {
      var raw = G.localStorage.getItem(SNAPSHOT_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }
  /* audience/container -> {audience, map, grid, drawing, fog, rooms,
   * tokens:[{id,kind,name,x,y,rot,scalePct,color,visible,hp,hpMax,
   * look3d,own,canMove,conditions}]} oppure null. */
  function datiSuperficie(container) {
    if (container.id === "mapViewport") {
      var state = G.state;
      if (!state || !state.map) return null;
      var rooms = null;
      if (typeof G.knownRooms === "function") {
        try { rooms = G.knownRooms(); } catch (e) {}
      }
      if (!rooms) rooms = roomsFromDrawing(state.drawing);
      var monsters = {};
      (state.monsters || []).forEach(function (m) {
        if (m && m.id) monsters[m.id] = m;
      });
      function one(kind, c) {
        var tpl = c.monsterId ? monsters[c.monsterId] : null;
        return {
          id: c.id, kind: kind, name: String(c.name || "Pedina"),
          monsterName: tpl ? tpl.name : "",
          x: c.token && isNum(c.token.x) ? c.token.x : 0,
          y: c.token && isNum(c.token.y) ? c.token.y : 0,
          rot: c.token && isNum(c.token.rot) ? c.token.rot : 0,
          scalePct: clamp(c.token && isNum(c.token.scalePct) ? c.token.scalePct : 100, 40, 300),
          color: cleanColor(c.color), visible: c.visible !== false,
          hp: isNum(c.hp) ? c.hp : null, hpMax: isNum(c.hpMax) ? c.hpMax : null,
          look3d: c.look3d || null, conditions: c.conditions || [],
          own: false, canMove: true
        };
      }
      return { audience: "dm", map: state.map, grid: state.grid,
               drawing: state.drawing, fog: state.fog, rooms: rooms,
               tokens: (state.characters || []).map(function (c) { return one("char", c); })
                 .concat((state.creatures || []).map(function (c) { return one("creature", c); })) };
    }
    /* Giocatori: SOLO snapshot sanificato, mai state. */
    var snap = null, sessione = false;
    var joinScreen = G.joinState && G.joinState.screen;
    if (joinScreen && joinScreen.mapEl === container) {
      snap = G.joinState.lastSnap; sessione = true;
    } else if (container.closest && container.closest("#playerPreview")) {
      snap = (G.previewScreen && G.previewScreen.snapshot) ||
        (typeof G.buildPlayerSnapshot === "function" ? G.buildPlayerSnapshot() : null);
    } else {
      snap = (G.playerWindowScreen && G.playerWindowScreen.snapshot) || storedSnapshot();
    }
    if (!snap || !snap.map) return null;
    var you = snap.you || null;
    var tokens = (snap.tokens || []).filter(function (t) {
      return t && t.visible !== false &&
        !pointFogged({ x: numOr(t.x, 0), y: numOr(t.y, 0) }, snap.fog);
    }).map(function (t) {
      var own = !!(you && you.charId && t.id && t.id === you.charId);
      return {
        id: t.id || "", kind: t.isChar ? "char" : "creature",
        name: String(t.name || "Pedina"), monsterName: "",
        x: numOr(t.x, 0), y: numOr(t.y, 0),
        rot: isNum(t.rot) ? t.rot : 0,
        scalePct: clamp(isNum(t.scalePct) ? t.scalePct : 100, 40, 300),
        color: cleanColor(t.color), visible: true,
        hp: isNum(t.hpPct) ? Math.round(t.hpPct) : null, hpMax: 100,
        look3d: t.look3d || null, conditions: [],
        own: own, canMove: sessione && own && !!(you && you.canMove)
      };
    });
    return { audience: "giocatori", sessione: sessione, map: snap.map,
             grid: snap.grid, drawing: snap.drawing, fog: snap.fog,
             rooms: roomsFromDrawing(snap.drawing), tokens: tokens };
  }

  /* Muri estrusi come extrudePlan 4.3 (stanze + polilinee muro +
   * lati corridoio, varchi alle porte), in coordinate mondo. */
  function splitSegment(a, b, gaps) {
    var out = [], start = 0;
    gaps.slice().sort(function (p, q) { return p.at - q.at; })
      .forEach(function (g) {
        var g0 = clamp(g.at - g.half, 0, 1), g1 = clamp(g.at + g.half, 0, 1);
        if (g0 > start + 0.004) out.push([start, g0]);
        start = Math.max(start, g1);
      });
    if (start < 0.996) out.push([start, 1]);
    return out.map(function (s) {
      return { x1: a[0] + (b[0] - a[0]) * s[0], y1: a[1] + (b[1] - a[1]) * s[0],
               x2: a[0] + (b[0] - a[0]) * s[1], y2: a[1] + (b[1] - a[1]) * s[1] };
    }).filter(function (s) { return Math.hypot(s.x2 - s.x1, s.y2 - s.y1) > 4; });
  }
  function segmentDoorGaps(a, b, doors, cell) {
    var dx = b[0] - a[0], dy = b[1] - a[1];
    var len2 = dx * dx + dy * dy;
    if (!len2) return [];
    var gaps = [];
    (doors || []).forEach(function (d) {
      var t = ((d.x - a[0]) * dx + (d.y - a[1]) * dy) / len2;
      if (t < -0.05 || t > 1.05) return;
      var px = a[0] + dx * t, py = a[1] + dy * t;
      if (Math.hypot(d.x - px, d.y - py) > cell * 0.75) return;
      var half = clamp((d.size || cell) / 2 / Math.sqrt(len2), 0.01, 0.5);
      gaps.push({ at: clamp(t, 0, 1), half: half });
    });
    return gaps;
  }
  function muriMondo(data) {
    var cell = cellOf(data.grid);
    var objs = (data.drawing && data.drawing.objects) || [];
    var doors = objs.filter(function (o) { return o.type === "porta"; });
    var walls = [];
    (data.rooms || []).forEach(function (r) {
      var corners = [[r.x, r.y], [r.x + r.w, r.y], [r.x + r.w, r.y + r.h], [r.x, r.y + r.h]];
      for (var i = 0; i < 4; i++) {
        var a = corners[i], b = corners[(i + 1) % 4];
        splitSegment(a, b, segmentDoorGaps(a, b, doors, cell))
          .forEach(function (s) {
            walls.push({ x1: s.x1, y1: s.y1, x2: s.x2, y2: s.y2, h: 1.12, th: 0.16 });
          });
      }
    });
    objs.forEach(function (o) {
      if ((o.type === "muro" || o.type === "corridoio") && Array.isArray(o.points)) {
        for (var i = 0; i + 1 < o.points.length; i++) {
          var a = o.points[i], b = o.points[i + 1];
          var segmenti = [ [a, b] ];
          if (o.type === "corridoio") {
            var half = (o.width || cell) / 2;
            var dx = b[0] - a[0], dy = b[1] - a[1];
            var len = Math.hypot(dx, dy) || 1;
            var nx = -dy / len * half, ny = dx / len * half;
            segmenti = [ [[a[0] + nx, a[1] + ny], [b[0] + nx, b[1] + ny]],
                         [[a[0] - nx, a[1] - ny], [b[0] - nx, b[1] - ny]] ];
          }
          segmenti.forEach(function (sg) {
            splitSegment(sg[0], sg[1], segmentDoorGaps(sg[0], sg[1], doors, cell))
              .forEach(function (s) {
                walls.push({ x1: s.x1, y1: s.y1, x2: s.x2, y2: s.y2,
                             h: o.type === "corridoio" ? 0.72 : 1.12,
                             lvl: numOr(o.lvl, 0),
                             col: /^#[0-9a-f]{6}$/i.test(o.col || "") ? o.col : null,
                             th: clamp((o.width || 12) / cell, 0.12, 0.6) });
              });
          });
        }
      }
    });
    return walls.slice(0, MAX_WALLS);
  }

  /* Modello pedina 4.3 (nome/look) -> tipo/variante/arma 5.0. */
  function modelloPedina(t) {
    var look = t.look3d || {};
    var nome = (t.monsterName || t.name || "").toLowerCase();
    var model = String(look.model || "");
    var tipo = t.kind === "char" ? "eroe" : "mostro", variante = 0;
    function has(re) { return re.test(nome) || re.test(model); }
    if (has(/drago|viverna|wyvern/)) { tipo = "drago"; variante = /ghiaccio/.test(nome) ? 1 : 0; }
    else if (has(/scheletro/)) { tipo = "nonmorto"; variante = 0; }
    else if (has(/zombie/)) { tipo = "nonmorto"; variante = 1; }
    else if (has(/fantasma|spettro/)) { tipo = "nonmorto"; variante = 2; }
    else if (has(/vampiro|lich/)) { tipo = "nonmorto"; variante = 3; }
    else if (has(/goblin|coboldo/)) { tipo = "mostro"; variante = 0; }
    else if (has(/orco|hobgoblin|bugbear/)) { tipo = "mostro"; variante = 1; }
    else if (has(/ogre|troll|gigante|ciclope|minotauro/)) { tipo = "mostro"; variante = 2; }
    else if (has(/ragno|scorpione|verme/)) { tipo = "mostro"; variante = 3; }
    else if (has(/lupo|cane/)) { tipo = "animale"; variante = 0; }
    else if (has(/cavallo|unicorno|centauro/)) { tipo = "animale"; variante = 1; }
    else if (has(/orso|cervo|cinghiale/)) { tipo = "animale"; variante = 2; }
    else if (has(/gufo|falco|corvo|pipistrello/)) { tipo = "animale"; variante = 3; }
    else if (has(/golem|armatura-animata|mimic/)) { tipo = "costrutto"; variante = 0; }
    else if (has(/elementale-fuoco|elementale fuoco/)) { tipo = "elementale"; variante = 0; }
    else if (has(/elementale-acqua/)) { tipo = "elementale"; variante = 1; }
    else if (has(/elementale-terra/)) { tipo = "elementale"; variante = 2; }
    else if (has(/elementale/)) { tipo = "elementale"; variante = 3; }
    else if (t.kind !== "char" && has(/npc|mercante|fabbro|guardia|nobile|contadino|locandiere|cultista|bandito/)) {
      tipo = "npc";
      variante = /mercante/.test(nome + model) ? 1 : /guardia/.test(nome + model) ? 2 : 0;
    } else if (t.kind === "char") {
      variante = /mago|stregone|warlock/.test(model) ? 1
        : /ladro/.test(model) ? 2 : /chierico|paladino/.test(model) ? 3 : 0;
    }
    var armi = { spada: "spada", spadone: "spada", "spada-corta": "pugnale",
      stocco: "pugnale", scimitarra: "spada", ascia: "ascia", "ascia-mano": "ascia",
      "ascia-doppia": "ascia", arco: "arco", "arco-corto": "arco", "arco-lungo": "arco",
      balestra: "arco", "balestra-mano": "arco", "balestra-pesante": "arco",
      bastone: "bastone", scettro: "bastone", lancia: "lancia", picca: "lancia",
      "lancia-cavaliere": "lancia", alabarda: "lancia", tridente: "lancia",
      mazza: "martello", martello: "martello", pugnale: "pugnale", daga: "pugnale" };
    var arma = armi[String(look.weapon || look.item || "")] ||
      (tipo === "eroe" ? (variante === 1 ? "bastone" : "spada") : "nessuna");
    var aura = null;
    if (look.aura && /^#[0-9a-f]{6}$/i.test(look.aura.color || "")) {
      var c = look.aura.color;
      aura = [parseInt(c.slice(1, 3), 16) / 255, parseInt(c.slice(3, 5), 16) / 255,
              parseInt(c.slice(5, 7), 16) / 255, 1.2,
              clamp(numOr(look.aura.intensity, 0.7), 0, 1) * 1.2];
    }
    var condizioni = (t.conditions || []).filter(function (c) {
      return ["accecato", "avvelenato", "prono", "invisibile",
              "concentrazione", "bruciato", "congelato", "spaventato"].indexOf(c) >= 0;
    });
    return { tipo: tipo, variante: variante, arma: arma, aura: aura,
             condizioni: condizioni,
             scudo: String(look.offhand || "") === "scudo",
             primario: cleanColor(look.color, t.color),
             accento: cleanColor(look.color2, t.color) };
  }

  function scenaJson(data) {
    var cell = cellOf(data.grid);
    var pedine = data.tokens.slice(0, MAX_TOKENS).map(function (t, i) {
      var p = worldToScene(t.x, t.y, data.map, data.grid);
      var m = modelloPedina(t);
      return { id: i + 1, nome: t.name, x: p.x, z: p.z, rot: t.rot || 0,
               scala: clamp((t.scalePct || 100) / 100, 0.4, 3),
               colore: t.color, tipo: m.tipo, variante: m.variante,
               arma: m.arma, scudo: m.scudo, aura: m.aura,
               condizioni: m.condizioni,
               pv: t.hp != null ? t.hp : 10, pvMax: t.hpMax || 10,
               nascosta: data.audience === "dm" && t.visible === false,
               primario: m.primario, accento: m.accento };
    });
    if (prefs.scena !== "mappa") {
      return { tema: prefs.tema, preset: prefs.scena, seme: 42, pedine: pedine };
    }
    var stanze = (data.rooms || []).slice(0, 200).map(function (r) {
      var c = worldToScene(r.x + r.w / 2, r.y + r.h / 2, data.map, data.grid);
      return { x: c.x, z: c.z, w: r.w / cell, h: r.h / cell };
    });
    var muri = muriMondo(data).map(function (s) {
      var a = worldToScene(s.x1, s.y1, data.map, data.grid);
      var b = worldToScene(s.x2, s.y2, data.map, data.grid);
      return { x1: a.x, z1: a.z, x2: b.x, z2: b.z, altezza: s.h,
               spessore: s.th, lvl: s.lvl || 0, col: s.col || undefined };
    });
    var oggetti = ((data.drawing && data.drawing.objects) || [])
      .filter(function (o) {
        if (o.type !== "porta" && o.type !== "oggetto") return false;
        /* Doppia guardia giocatori, come map3d.js. */
        if (data.audience !== "dm" && o.type === "oggetto" && o.kind === "trappola")
          return false;
        return true;
      })
      .slice(0, MAX_OBJECTS)
      .map(function (o) {
        var p = worldToScene(o.x || 0, o.y || 0, data.map, data.grid);
        return { kind: o.type === "porta" ? "porta" : (o.kind || "cassa"),
                 x: p.x, z: p.z,
                 rot: isNum(o.rot) ? o.rot : (o.type === "porta" && o.dir === "v" ? 90 : 0),
                 size: clamp((o.size || cell) / cell, 0.4, 3),
                 lvl: clamp(numOr(o.lvl, 0), -1, 8),
                 col: o.col || undefined, mat: o.mat || undefined };
      });
    return { tema: prefs.tema, preset: null, seme: 42,
             stanze: stanze, muri: muri, oggetti: oggetti, pedine: pedine };
  }

  /* ================= vista ================= */
  var QUALITA_AUTO = ["bassa", "media", "alta"];
  function opzioniJson(v) {
    return JSON.stringify({
      qualita: prefs.qualita === "auto" ? QUALITA_AUTO[v.qualitaAuto] : prefs.qualita,
      grading: prefs.grading, ora: prefs.ora,
      muro: prefs.muro, tetto: prefs.tetto,
      ombre: true, pbr: true, riflessi: true, bloom: true,
      nebbia: true, gradingOn: true
    });
  }

  function inquadra(v, data) {
    var cell = cellOf(data && data.grid);
    var w = numOr(data && data.map && data.map.w, 1600) / cell;
    var h = numOr(data && data.map && data.map.h, 1100) / cell;
    var dist = prefs.scena === "mappa"
      ? clamp(Math.max(w, h) * 0.95, 10, 60)
      : { citta: 37, isola: 25, dungeon: 30, casa: 20, edificio: 18 }[prefs.scena] || 26;
    v.cam = { yaw: 0.55, pitch: 0.62, dist: dist, tx: 0, ty: 0.8, tz: 0 };
  }

  function creaPannello(v) {
    var panel = el("div", "b3d-panel on");
    panel.style.zIndex = "9";
    panel.style.display = "flex";
    function select(label, valori, chiave) {
      var lab = el("label", "", label + " ");
      var sel = document.createElement("select");
      sel.setAttribute("aria-label", label + " renderer 5.0");
      valori.forEach(function (pair) {
        var o = el("option", "", pair[1]); o.value = pair[0];
        sel.appendChild(o);
      });
      sel.value = prefs[chiave];
      sel.addEventListener("change", function () {
        prefs[chiave] = sel.value; salvaPrefs();
        if (chiave === "scena" || chiave === "tema") { v.sig = ""; v.rifit = true; }
        applicaOpzioni(v);
      });
      lab.appendChild(sel);
      panel.appendChild(lab);
      return sel;
    }
    select("Scena", [["mappa", "Mappa"], ["citta", "Città"], ["isola", "Isola"],
                     ["dungeon", "Dungeon"], ["casa", "Casa"], ["edificio", "Edificio"]], "scena");
    select("Qualità", [["auto", "Auto"], ["bassa", "Bassa"], ["media", "Media"],
                       ["alta", "Alta"], ["ultra", "Ultra"]], "qualita");
    select("Grading", [["neutro", "Neutro"], ["cinematico", "Cinematico"],
                       ["caldo", "Caldo"], ["freddo", "Freddo"], ["notte", "Notte"]], "grading");
    select("Muro", [["pietra", "Pietra"], ["legno", "Legno"], ["mattoni", "Mattoni"]], "muro");
    select("Tetto", [["tegole", "Tegole"], ["ardesia", "Ardesia"], ["paglia", "Paglia"]], "tetto");
    select("Tema", [["fantasy", "Fantasy"], ["cyberpunk", "Cyberpunk"], ["misto", "Misto"]], "tema");
    var labOra = el("label", "", "Ora ");
    var ora = document.createElement("input");
    ora.type = "range"; ora.min = "0"; ora.max = "24"; ora.step = "0.25";
    ora.value = String(prefs.ora);
    ora.setAttribute("aria-label", "Ora del giorno renderer 5.0");
    ora.addEventListener("input", function () {
      prefs.ora = parseFloat(ora.value); salvaPrefs(); applicaOpzioni(v);
    });
    labOra.appendChild(ora);
    panel.appendChild(labOra);
    var labTex = el("label", "", "Texture muro ");
    var file = document.createElement("input");
    file.type = "file"; file.accept = "image/*";
    file.setAttribute("aria-label", "Texture muro personalizzata");
    file.style.maxWidth = "150px";
    file.addEventListener("change", function () {
      var f = file.files && file.files[0];
      if (f) textureDaFile(v, f);
    });
    labTex.appendChild(file);
    panel.appendChild(labTex);
    v.infoEl = el("span", "b3d-panel-status", "Renderer 5.0: avvio…");
    panel.appendChild(v.infoEl);
    return panel;
  }

  function textureDaFile(v, f) {
    var url = URL.createObjectURL(f);
    var img = new Image();
    img.onload = function () {
      try {
        var c = document.createElement("canvas");
        c.width = 256; c.height = 256;
        var ctx = c.getContext("2d");
        ctx.drawImage(img, 0, 0, 256, 256);
        var dati = ctx.getImageData(0, 0, 256, 256).data;
        if (v.renderer) v.renderer.texture_personalizzata(dati, 256, 256);
        v.infoEl.textContent = "Texture personalizzata applicata (set PBR derivato).";
      } catch (e) {
        v.infoEl.textContent = "Texture non applicata: " + e;
      }
      URL.revokeObjectURL(url);
    };
    img.onerror = function () {
      v.infoEl.textContent = "Immagine texture non leggibile.";
      URL.revokeObjectURL(url);
    };
    img.src = url;
  }

  function applicaOpzioni(v) {
    if (v.renderer) {
      try { v.renderer.imposta_opzioni(opzioniJson(v)); } catch (e) {}
    }
  }

  function sincronizzaScena(v, forza) {
    var data = datiSuperficie(v.container);
    if (!data || !v.renderer) return;
    v.data = data;
    v.audience = data.audience;
    var json = JSON.stringify(scenaJson(data));
    if (!forza && json === v.sig) return;
    v.sig = json;
    try {
      var diag = JSON.parse(v.renderer.imposta_scena(json));
      v.diag = diag;
      if (v.rifit) { inquadra(v, data); v.rifit = false; }
    } catch (e) {
      v.errore = String(e);
      v.infoEl.textContent = "Scena 5.0 non valida: " + e;
    }
  }

  /* Raggio sul piano y=0 per selezione/drag/zoom-cursore. */
  function puntoSuolo(v, clientX, clientY) {
    var r = v.canvas.getBoundingClientRect();
    var ndcX = ((clientX - r.left) / r.width) * 2 - 1;
    var ndcY = 1 - ((clientY - r.top) / r.height) * 2;
    var cam = v.cam;
    var eye = [cam.tx + cam.dist * Math.sin(cam.yaw) * Math.cos(cam.pitch),
               cam.ty + cam.dist * Math.sin(cam.pitch),
               cam.tz + cam.dist * Math.cos(cam.yaw) * Math.cos(cam.pitch)];
    var fwd = norm([cam.tx - eye[0], cam.ty - eye[1], cam.tz - eye[2]]);
    var right = norm(cross(fwd, [0, 1, 0]));
    var up = cross(right, fwd);
    var tan = Math.tan(22.5 * Math.PI / 180);
    var aspect = r.width / Math.max(1, r.height);
    var dir = norm([
      fwd[0] + right[0] * ndcX * tan * aspect + up[0] * ndcY * tan,
      fwd[1] + right[1] * ndcX * tan * aspect + up[1] * ndcY * tan,
      fwd[2] + right[2] * ndcX * tan * aspect + up[2] * ndcY * tan
    ]);
    if (Math.abs(dir[1]) < 1e-5) return null;
    var t = -eye[1] / dir[1];
    if (t < 0) return null;
    return { x: eye[0] + dir[0] * t, z: eye[2] + dir[2] * t };
  }
  function cross(a, b) {
    return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2],
            a[0] * b[1] - a[1] * b[0]];
  }
  function norm(a) {
    var l = Math.hypot(a[0], a[1], a[2]) || 1;
    return [a[0] / l, a[1] / l, a[2] / l];
  }

  function scriviPosizione(v, t, wx, wy, finale) {
    var data = v.data;
    var w = numOr(data.map && data.map.w, 1600), h = numOr(data.map && data.map.h, 1100);
    wx = clamp(wx, 24, Math.max(24, w - 24));
    wy = clamp(wy, 24, Math.max(24, h - 24));
    t.x = wx; t.y = wy;
    if (data.audience === "dm") {
      var list = t.kind === "creature" ? G.state.creatures : G.state.characters;
      var ent = (list || []).filter(function (x) { return x.id === t.id; })[0];
      if (ent) {
        ent.token = ent.token || {};
        if (typeof G.__braciereSetTokenPos === "function")
          G.__braciereSetTokenPos(ent, wx, wy, true);
        else { ent.token.x = wx; ent.token.y = wy; }
      }
      if (typeof G.__braciereTokenMoved === "function") {
        try { G.__braciereTokenMoved(t.kind, t.id, wx, wy, !!finale); } catch (e) {}
      }
      if (finale) {
        if (typeof G.save === "function") G.save();
        if (typeof G.renderTokens === "function") G.renderTokens();
      }
    } else if (data.sessione) {
      var snap = G.joinState && G.joinState.lastSnap;
      if (snap) {
        (snap.tokens || []).forEach(function (st) {
          if (st.id && st.id === t.id) { st.x = wx; st.y = wy; }
        });
        if (G.joinState.screen) {
          G.joinState.screen.ownOverride = { x: wx, y: wy, until: Date.now() + 2500 };
        }
      }
      var now = Date.now();
      if ((finale || now - (v.lastMoveSent || 0) > 120) &&
          typeof G.joinSendMove === "function") {
        v.lastMoveSent = now;
        try { G.joinSendMove(wx, wy, !!finale); } catch (e) {}
      }
    }
    var now2 = Date.now();
    if (finale || now2 - (v.lastSync || 0) > 120) {
      v.lastSync = now2;
      sincronizzaScena(v, false);
    }
  }

  function collegaControlli(v) {
    var canvas = v.canvas;
    canvas.tabIndex = 0;
    canvas.setAttribute("aria-label",
      "Mappa 3D renderer 5.0: sinistro seleziona e trascina pedine, " +
      "sul vuoto ruota; destro ruota camera, centrale o Maiusc+sinistro " +
      "sposta, rotella zoom verso il cursore, WASD sposta, doppio clic inquadra");
    canvas.addEventListener("contextmenu", function (e) { e.preventDefault(); });
    var pointers = {};
    canvas.addEventListener("pointerdown", function (e) {
      canvas.focus();
      canvas.setPointerCapture(e.pointerId);
      pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
      if (Object.keys(pointers).length === 2) {
        var pts = Object.values(pointers);
        v.pinch = { dist: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y),
                    cx: (pts[0].x + pts[1].x) / 2, cy: (pts[0].y + pts[1].y) / 2 };
        v.drag = null;
        return;
      }
      var modo = "ruota";
      if (e.button === 1 || e.shiftKey) modo = "pan";
      else if (e.button === 0 && v.data) {
        var suolo = puntoSuolo(v, e.clientX, e.clientY);
        if (suolo) {
          var migliore = null, miglioreDist = 0.75;
          v.data.tokens.forEach(function (t) {
            var p = worldToScene(t.x, t.y, v.data.map, v.data.grid);
            var d = Math.hypot(p.x - suolo.x, p.z - suolo.z);
            if (d < miglioreDist) { miglioreDist = d; migliore = t; }
          });
          if (migliore) {
            v.selezionata = migliore;
            v.infoEl.textContent = "Pedina: " + migliore.name +
              (migliore.canMove || v.data.audience === "dm" ? "" : " (sola lettura)");
            if (v.data.audience === "dm" || migliore.canMove) modo = "pedina";
          }
        }
      }
      v.drag = { modo: modo, x: e.clientX, y: e.clientY,
                 token: modo === "pedina" ? v.selezionata : null };
    });
    canvas.addEventListener("pointermove", function (e) {
      if (!pointers[e.pointerId]) return;
      pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
      if (v.pinch && Object.keys(pointers).length === 2) {
        var pts = Object.values(pointers);
        var dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        var cx = (pts[0].x + pts[1].x) / 2, cy = (pts[0].y + pts[1].y) / 2;
        if (dist > 0) v.cam.dist = clamp(v.cam.dist * (v.pinch.dist / dist), 2, 90);
        panPixel(v, cx - v.pinch.cx, cy - v.pinch.cy);
        v.pinch = { dist: dist, cx: cx, cy: cy };
        return;
      }
      if (!v.drag) return;
      var dx = e.clientX - v.drag.x, dy = e.clientY - v.drag.y;
      v.drag.x = e.clientX; v.drag.y = e.clientY;
      if (v.drag.modo === "ruota") {
        v.cam.yaw -= dx * 0.005;
        v.cam.pitch = clamp(v.cam.pitch + dy * 0.005, 0.05, 1.5);
      } else if (v.drag.modo === "pan") {
        panPixel(v, dx, dy);
      } else if (v.drag.modo === "pedina" && v.drag.token) {
        var suolo = puntoSuolo(v, e.clientX, e.clientY);
        if (suolo) {
          var mondo = sceneToWorld(suolo.x, suolo.z, v.data.map, v.data.grid);
          scriviPosizione(v, v.drag.token, mondo.x, mondo.y, false);
        }
      }
    });
    function finePointer(e) {
      delete pointers[e.pointerId];
      if (Object.keys(pointers).length < 2) v.pinch = null;
      if (v.drag && v.drag.modo === "pedina" && v.drag.token)
        scriviPosizione(v, v.drag.token, v.drag.token.x, v.drag.token.y, true);
      if (!Object.keys(pointers).length) v.drag = null;
    }
    canvas.addEventListener("pointerup", finePointer);
    canvas.addEventListener("pointercancel", finePointer);
    canvas.addEventListener("wheel", function (e) {
      e.preventDefault();
      var suoloPrima = puntoSuolo(v, e.clientX, e.clientY);
      var fattore = Math.exp(clamp(e.deltaY, -240, 240) * 0.0012);
      v.cam.dist = clamp(v.cam.dist * fattore, 2, 90);
      /* Zoom verso il cursore: il punto suolo sotto il cursore
       * resta ancorato spostando il target della differenza. */
      var suoloDopo = puntoSuolo(v, e.clientX, e.clientY);
      if (suoloPrima && suoloDopo) {
        v.cam.tx = clamp(v.cam.tx + (suoloPrima.x - suoloDopo.x), -200, 200);
        v.cam.tz = clamp(v.cam.tz + (suoloPrima.z - suoloDopo.z), -200, 200);
      }
    }, { passive: false });
    canvas.addEventListener("dblclick", function () {
      if (v.data) inquadra(v, v.data);
    });
    canvas.addEventListener("keydown", function (e) {
      var passo = Math.max(0.5, v.cam.dist * 0.04);
      var sin = Math.sin(v.cam.yaw), cos = Math.cos(v.cam.yaw);
      var mosso = true;
      switch (e.key.toLowerCase()) {
        case "w": case "arrowup": v.cam.tx -= sin * passo; v.cam.tz -= cos * passo; break;
        case "s": case "arrowdown": v.cam.tx += sin * passo; v.cam.tz += cos * passo; break;
        case "a": case "arrowleft": v.cam.tx -= cos * passo; v.cam.tz += sin * passo; break;
        case "d": case "arrowright": v.cam.tx += cos * passo; v.cam.tz -= sin * passo; break;
        case "q": v.cam.yaw += 0.12; break;
        case "e": v.cam.yaw -= 0.12; break;
        case "+": case "=": v.cam.dist = clamp(v.cam.dist * 0.88, 2, 90); break;
        case "-": case "_": v.cam.dist = clamp(v.cam.dist * 1.14, 2, 90); break;
        case "0": if (v.data) inquadra(v, v.data); break;
        default: mosso = false;
      }
      if (mosso) e.preventDefault();
    });
  }
  function panPixel(v, dx, dy) {
    var scala = v.cam.dist * 0.0016;
    var sin = Math.sin(v.cam.yaw), cos = Math.cos(v.cam.yaw);
    v.cam.tx = clamp(v.cam.tx - (dx * cos - dy * sin) * scala, -200, 200);
    v.cam.tz = clamp(v.cam.tz - (-dx * sin - dy * cos) * scala, -200, 200);
  }

  function loop(v, t) {
    if (v.chiusa) return;
    v.raf = requestAnimationFrame(function (tt) { loop(v, tt); });
    if (!document.contains(v.container)) { chiudiVista(v); return; }
    var w = v.container.clientWidth, h = v.container.clientHeight;
    if (w < 40 || h < 40) return;
    var dpr = clamp(G.devicePixelRatio || 1, 1, 2);
    var cw = Math.round(w * dpr), ch = Math.round(h * dpr);
    if (v.canvas.width !== cw || v.canvas.height !== ch) {
      v.canvas.width = cw; v.canvas.height = ch;
      if (v.renderer) v.renderer.ridimensiona(cw, ch);
    }
    if (!v.renderer) return;
    var inizio = performance.now();
    v.renderer.imposta_camera(v.cam.yaw, v.cam.pitch, v.cam.dist,
                              v.cam.tx, v.cam.ty, v.cam.tz);
    v.renderer.render(t / 1000);
    var ms = performance.now() - inizio;
    v.frameEma = v.frameEma ? v.frameEma * 0.92 + ms * 0.08 : ms;
    v.frameCount = (v.frameCount || 0) + 1;
    if (!v.lastFpsAt || t - v.lastFpsAt > 1000) {
      v.fps = v.lastFpsAt ? v.frameCount * 1000 / (t - v.lastFpsAt) : 0;
      v.frameCount = 0; v.lastFpsAt = t;
      try { v.info = JSON.parse(v.renderer.info()); } catch (e) {}
      if (v.info && !v.drag) {
        v.infoEl.textContent =
          "5.0 " + v.info.backend + " · " + Math.round(v.fps) + " FPS · render " +
          v.info.renderInterno[0] + "×" + v.info.renderInterno[1] +
          " (qualità " + v.info.qualita + ")" +
          (v.diag ? " · " + v.diag.elementi + " elementi, " + v.diag.pedine + " pedine" : "");
      }
      /* Qualità Auto: scende se il frame CPU+submit è lento,
       * risale con margine (tetto Alta: Ultra solo a mano). */
      if (prefs.qualita === "auto") {
        if (v.frameEma > 30 && v.qualitaAuto > 0) {
          v.qualitaAuto--; applicaOpzioni(v);
        } else if (v.frameEma < 9 && v.qualitaAuto < 2 && v.fps > 55) {
          v.qualitaAuto++; applicaOpzioni(v);
        }
      }
    }
    if (!v.lastPoll || t - v.lastPoll > 400) {
      v.lastPoll = t;
      sincronizzaScena(v, false);
    }
  }

  function apriVista(container, btn) {
    var esistente = viste.filter(function (v) { return v.container === container; })[0];
    if (esistente) { chiudiVista(esistente); return; }
    if (getComputedStyle(container).position === "static")
      container.style.position = "relative";
    var wrap = el("div", "b3d-wrap on");
    wrap.style.zIndex = "8";
    var canvas = document.createElement("canvas");
    canvas.style.touchAction = "none";
    wrap.appendChild(canvas);
    container.appendChild(wrap);
    var v = { container: container, btn: btn, wrap: wrap, canvas: canvas,
              cam: { yaw: 0.55, pitch: 0.62, dist: 26, tx: 0, ty: 0.8, tz: 0 },
              qualitaAuto: 1, sig: "", rifit: true, chiusa: false,
              audience: container.id === "mapViewport" ? "dm" : "giocatori" };
    v.panel = creaPannello(v);
    container.appendChild(v.panel);
    viste.push(v);
    btn.setAttribute("aria-pressed", "true");
    collegaControlli(v);
    v.infoEl.textContent = "Renderer 5.0: carico WASM…";
    caricaAsset().then(function (asset) {
      if (v.chiusa) return null;
      canvas.width = Math.max(16, container.clientWidth);
      canvas.height = Math.max(16, container.clientHeight);
      return asset.VistaRenderer50.crea(canvas);
    }).then(function (renderer) {
      if (!renderer) return;
      if (v.chiusa) { renderer.free(); return; }
      v.renderer = renderer;
      applicaOpzioni(v);
      sincronizzaScena(v, true);
      v.raf = requestAnimationFrame(function (t) { loop(v, t); });
    }).catch(function (e) {
      /* Fallback dichiarato: Three.js 4.3 resta sotto, intatta. */
      v.errore = String(e && e.message || e);
      v.infoEl.textContent =
        "Renderer 5.0 non disponibile (" + v.errore + "): resto sulla vista 3D classica.";
      setTimeout(function () { if (!v.chiusa) chiudiVista(v); }, 3500);
    });
  }

  function chiudiVista(v) {
    v.chiusa = true;
    if (v.raf) cancelAnimationFrame(v.raf);
    if (v.renderer) { try { v.renderer.free(); } catch (e) {} v.renderer = null; }
    if (v.wrap.parentNode) v.wrap.parentNode.removeChild(v.wrap);
    if (v.panel.parentNode) v.panel.parentNode.removeChild(v.panel);
    if (v.btn) v.btn.setAttribute("aria-pressed", "false");
    viste = viste.filter(function (x) { return x !== v; });
  }

  /* Superficie di test (tests/renderer50.test.js): conversioni pure. */
  G.BraciereRenderer50._interni = {
    scenaJson: scenaJson, modelloPedina: modelloPedina,
    pointFogged: pointFogged, muriMondo: muriMondo,
    worldToScene: worldToScene
  };

  /* Pulsante "5.0" in ogni barra 3D esistente (DM=giocatori):
   * le superfici nascono/muoiono con la sessione, polling leggero
   * come map3d.js; a flag spento non parte nemmeno questo. */
  var avviato = false;
  function avvia() {
    if (avviato) return;
    avviato = true;
    function scan() {
      if (!flagAcceso()) return;
      document.querySelectorAll(".b3d-bar").forEach(function (bar) {
        if (bar.querySelector(".b3d-renderer50-btn")) return;
        var container = bar.parentElement;
        if (!container) return;
        var btn = el("button", "b3d-renderer50-btn", "5.0");
        btn.type = "button";
        btn.title = "Vista mappa renderer wgpu 5.0 (sperimentale, dietro flag): " +
          "stessi controlli della vista 3D classica";
        btn.setAttribute("aria-pressed", "false");
        btn.addEventListener("click", function () { apriVista(container, btn); });
        var btn3d = bar.children[1];
        if (btn3d && btn3d.nextSibling) bar.insertBefore(btn, btn3d.nextSibling);
        else bar.appendChild(btn);
      });
    }
    scan();
    setInterval(scan, 600);
  }
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", avvia);
  else avvia();
})();
