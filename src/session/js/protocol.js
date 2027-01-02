/* Braciere Sessioni — protocollo, validazione e utility pure.
   Conversazione con il DM: protocollo v1 (stessi messaggi di Braciere). */
(function (global) {
  "use strict";
  var BS = global.BraciereSession = global.BraciereSession || {};

  var Core = global.BraciereSessionCore;
  if (!Core && typeof require === "function") {
    try { Core = require("../../shared/session-core.js"); } catch (e) {}
  }
  if (!Core) throw new Error("BraciereSessionCore non caricato: manca js/session-core.js");
  var PROTO = Core.PROTO;
  var CODE_ALPHABET = Core.CODE_ALPHABET;
  var CODE_RE = Core.CODE_RE;
  var ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
  var DATA_IMG_RE = /^data:image\/(png|jpeg|jpg|gif|webp);base64,[A-Za-z0-9+/=]+$/;
  var STATS = ["FOR", "DES", "COS", "INT", "SAG", "CAR"];
  var CONDITION_ICONS = {
    "Accecato": "👁", "Assordato": "🔇", "Avvelenato": "☠", "Affascinato": "💫",
    "Afferrato": "✊", "Incapacitato": "💤", "Intimidito": "😨", "Paralizzato": "🧊",
    "Pietrificato": "🗿", "Prono": "🔻", "Spaventato": "😱", "Stordito": "💥",
    "Trattenuto": "⛓", "Privo di sensi": "😵", "Invisibile": "👻",
    "Concentrato": "🎯", "Benedetto": "✨", "Maledetto": "🌑"
  };
  var CHAT_MAX = 500;
  var MARK_MAX = 24;
  var MARK_POINTS = 64;

  function isNum(v) { return typeof v === "number" && isFinite(v); }
  function clamp(v, a, b) { v = +v; if (!isFinite(v)) v = a; return v < a ? a : v > b ? b : v; }
  function str(v, n) {
    var s = String(v == null ? "" : v)
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "");
    return s.length > n ? s.slice(0, n) : s;
  }
  function cleanText(v, n) { return str(v, n || CHAT_MAX).replace(/\s+/g, " ").trim(); }
  function cleanName(v, fallback) {
    var t = cleanText(v, 40);
    return t || fallback || "Giocatore";
  }
  function uid(p) {
    return (p || "g") + Date.now().toString(36) + "-" +
      Math.random().toString(36).slice(2, 9);
  }
  function escHtml(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;")
      .replace(/>/g, "&gt;").replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }
  /* Codici, peer-id e ICE diretto vivono in src/shared/session-core.js:
     stessa fonte del frontend principale, niente drift. */
  function normalizeCode(text) { return Core.normalizeCode(text); }
  function formatCode(code) { return Core.formatCode(code); }
  function codeValid(code) { return Core.codeValid(code); }
  function parseCodeFromText(text) { return Core.parseCodeFromText(text); }
  function peerId(code) { return Core.peerId(code); }
  function baseIceServers() { return Core.baseIceServers(); }
  function sanitizeIceServers(list) { return Core.sanitizeIceServers(list); }
  /* Collegamento diretto zero-config: peerOptions solo STUN,
     nessun endpoint relay letto/salvato/provato. Inviti 4.x con
     &relay=…: codice valido, parametro ignorato. */
  function peerOptions(mode) {
    try { return Core.peerOptions(mode); }
    catch (e) {
      /* Mai la predefinita PeerJS (TURN morti): diretta STUN. */
      return Promise.resolve({ debug: 0, config: {
        iceServers: Core.baseIceServers(),
        iceCandidatePoolSize: 4, sdpSemantics: "unified-plan" } });
    }
  }
  function hasDedicatedRelay() { return false; }
  function parseInvite(text) { return Core.parseInvite(text); }
  function pulisciConfigRelayLegacy() {
    try { Core.pulisciConfigRelayLegacy(global.localStorage); } catch (e) {}
  }

  /* ---------- sanitizzazione snapshot (difesa in profondità) ---------- */
  function dataImg(v) {
    return typeof v === "string" && v.length <= 8000000 && DATA_IMG_RE.test(v) ? v : "";
  }
  /* Aspetto 3D scelto dal DM: stessa whitelist dello snapshot DM
     (sanitizeLook3d) e del renderer (sanitizeLook). Prima qui
     passavano solo model/weapon/color: colori per parte, seconda
     mano e aura si perdevano sulla pagina Sessione/Android e la
     scena del giocatore non era quella del DM. */
  function cleanLook3d(raw) {
    if (!raw || typeof raw !== "object") return null;
    var id = function (v) {
      return typeof v === "string" && /^[a-z0-9-]{1,40}$/.test(v) ? v : "";
    };
    var col = function (v) {
      return /^#[0-9a-f]{6}$/i.test(v || "") ? String(v).toLowerCase() : "";
    };
    var out = {};
    ["model", "item", "weapon", "offhand"].forEach(function (k) {
      var v = id(raw[k]); if (v) out[k] = v;
    });
    ["color", "color2"].forEach(function (k) {
      var v = col(raw[k]); if (v) out[k] = v;
    });
    if (raw.colors && typeof raw.colors === "object") {
      var cols = {};
      ["corpo", "vesti", "armatura", "capelli", "arma"].forEach(function (k) {
        var v = col(raw.colors[k]); if (v) cols[k] = v;
      });
      if (Object.keys(cols).length) out.colors = cols;
    }
    if (raw.aura && typeof raw.aura === "object" &&
        ["anello", "fiamme", "freddo", "veleno", "sacro",
         "ombra", "arcano"].indexOf(raw.aura.kind) >= 0) {
      var inten = parseFloat(raw.aura.intensity);
      out.aura = { kind: raw.aura.kind,
        color: col(raw.aura.color) || "#ffb042",
        intensity: isFinite(inten)
          ? clamp(inten > 1 ? inten / 100 : inten, 0, 1) : .7 };
    }
    return Object.keys(out).length ? out : null;
  }
  function cleanShape(s) {
    if (!s || typeof s !== "object") return null;
    if (s.type === "cells" && Array.isArray(s.runs)) {
      return { type: "cells", cell: clamp(s.cell || 25, 4, 400),
        runs: s.runs.slice(0, 400).filter(function (r) {
          return Array.isArray(r) && r.length === 3;
        }).map(function (r) { return [+r[0] | 0, +r[1] | 0, +r[2] | 0]; }) };
    }
    if (s.type === "rect") return { type: "rect", x: clamp(s.x, -4000, 12000), y: clamp(s.y, -4000, 12000),
      w: clamp(s.w, 0, 20000), h: clamp(s.h, 0, 20000) };
    if (s.type === "circle") return { type: "circle", x: clamp(s.x, -4000, 12000), y: clamp(s.y, -4000, 12000),
      r: clamp(s.r, 1, 4000) };
    return null;
  }
  function cleanFog(raw) {
    raw = (raw && typeof raw === "object") ? raw : {};
    var out = { mode: raw.mode === "fog" ? "fog" : "none", ops: [] };
    if (Array.isArray(raw.ops)) {
      out.ops = raw.ops.slice(0, 800).map(function (op) {
        if (!op || (op.op !== "reveal" && op.op !== "hide")) return null;
        var shape = cleanShape(op.shape);
        if (!shape) return null;
        return { i: isNum(op.i) ? op.i : 0, op: op.op, shape: shape };
      }).filter(Boolean);
    }
    return out;
  }
  function cleanDrawingObject(o) {
    if (!o || typeof o !== "object") return null;
    var types = ["stanza", "corridoio", "muro", "porta", "oggetto", "etichetta"];
    if (types.indexOf(o.type) < 0) return null;
    /* segreti/nascosti di qualunque tipo (porta segreta inclusa):
       assenti dal payload ripulito, non solo invisibili in scena */
    if (o.secret === true || o.hidden === true) return null;
    if (o.type === "oggetto" && o.kind === "trappola") return null;
    var out = { id: str(o.id, 64), type: o.type };
    if (o.type === "stanza") {
      out.x = clamp(o.x, -4000, 12000); out.y = clamp(o.y, -4000, 12000);
      out.w = clamp(o.w, 10, 8000); out.h = clamp(o.h, 10, 8000);
    } else if (o.type === "corridoio" || o.type === "muro") {
      if (!Array.isArray(o.points) || o.points.length < 2) return null;
      out.points = o.points.slice(0, 300).filter(function (p) {
        return Array.isArray(p) && p.length >= 2;
      }).map(function (p) { return [clamp(p[0], -4000, 12000), clamp(p[1], -4000, 12000)]; });
      if (out.points.length < 2) return null;
      out.width = clamp(o.width || (o.type === "corridoio" ? 50 : 12), 4, 400);
    } else {
      out.x = clamp(o.x, -4000, 12000); out.y = clamp(o.y, -4000, 12000);
      if (o.type === "porta") {
        out.dir = o.dir === "v" ? "v" : "h";
        out.size = clamp(o.size || 50, 16, 300);
        out.open = o.open === true;
        out.rot = isNum(o.rot) ? o.rot : null;
        out.lvl = clamp(isNum(o.lvl) ? o.lvl : 0, -1, 8);
        if (/^#[0-9a-f]{6}$/i.test(o.col || "")) out.col = o.col;
        if (typeof o.mat === "string" && /^[a-z0-9-]{1,40}$/.test(o.mat))
          out.mat = o.mat;
      } else if (o.type === "oggetto") {
        out.kind = str(o.kind || "cassa", 40);
        out.size = clamp(o.size || 50, 16, 300);
        out.rot = isNum(o.rot) ? o.rot : null;
        /* livello/materiale costruzione 3D: senza, oggetti su
           tetti/piani e finiture del DM si appiattivano in Sessione */
        out.lvl = clamp(isNum(o.lvl) ? o.lvl : 0, -1, 8);
        if (/^#[0-9a-f]{6}$/i.test(o.col || "")) out.col = o.col;
        if (typeof o.mat === "string" && /^[a-z0-9-]{1,40}$/.test(o.mat))
          out.mat = o.mat;
      } else if (o.type === "etichetta") {
        out.text = str(o.text, 48);
        if (!out.text.trim()) return null;
      }
    }
    return out;
  }
  function cleanSnapshotYou(you) {
    if (!you || typeof you !== "object" || !you.charId) return null;
    var sh = (you.sheet && typeof you.sheet === "object") ? you.sheet : {};
    var stats = {};
    STATS.forEach(function (k) {
      if (sh.stats && isNum(+sh.stats[k])) stats[k] = +sh.stats[k];
    });
    var perm = you.permissions && typeof you.permissions === "object" ? you.permissions : {};
    return {
      charId: str(you.charId, 80), name: str(you.name, 80),
      /* permessi negati di default: concesso solo un true esplicito
         del DM (anche i dadi: campo assente = negato, non concesso).
         canMove è già la concessione esplicita del DM sul movimento:
         vale solo se i permessi, quando presenti, non la negano. */
      canMove: you.canMove === true &&
        (!you.permissions || perm.move === true),
      permissions: { move: perm.move === true, dice: perm.dice === true,
        target: perm.target === true },
      sheet: {
        name: str(sh.name, 80), cls: str(sh.cls, 80),
        level: clamp(sh.level || 1, 1, 20),
        subclass: str(sh.subclass, 80), background: str(sh.background, 120),
        feat: str(sh.feat, 120),
        hp: clamp(sh.hp || 0, -999, 99999), hpMax: clamp(sh.hpMax || 0, 0, 99999),
        ac: clamp(sh.ac || 0, 0, 99), speed: clamp(sh.speed || 0, 0, 999),
        stats: stats,
        conditions: Array.isArray(sh.conditions)
          ? sh.conditions.slice(0, 20).map(function (c) { return str(c, 60); }) : [],
        conc: str(sh.conc, 120),
        attackName: str(sh.attackName, 80),
        attackBonus: isNum(+sh.attackBonus) ? +sh.attackBonus : 0,
        attackDamage: str(sh.attackDamage, 40),
        gold: clamp(sh.gold || 0, 0, 999999999),
        inventory: Array.isArray(sh.inventory) ? sh.inventory.slice(0, 40).map(function (it) {
          return { name: str(it && it.name, 80), qty: clamp(it && it.qty || 1, 0, 9999) };
        }) : [],
        spells: Array.isArray(sh.spells) ? sh.spells.slice(0, 40).map(function (sp) {
          return { name: str(sp && sp.name, 80), level: sp && sp.level,
            formula: str(sp && sp.formula, 40) };
        }) : [],
        spellSlots: Array.isArray(sh.spellSlots) ? sh.spellSlots.slice(0, 12).map(function (sl) {
          return { max: clamp(sl && sl.max || 0, 0, 99), used: clamp(sl && sl.used || 0, 0, 99) };
        }) : []
      }
    };
  }
  function sanitizeSnapshot(snap) {
    if (!snap || typeof snap !== "object" || !snap.map || typeof snap.map !== "object") return null;
    var map = snap.map;
    var you = cleanSnapshotYou(snap.you);
    /* sliceF: orologio/calendario visuale (nessun segreto) */
    var sliceF = null;
    if (snap.sliceF && typeof snap.sliceF === "object") {
      var clock = snap.sliceF.clock || {};
      sliceF = {
        clock: { day: clamp(clock.day || 1, 1, 999999), minutes: clamp(clock.minutes || 480, 0, 1439) },
        calendar: null
      };
      if (snap.sliceF.calendar && Array.isArray(snap.sliceF.calendar.months)) {
        sliceF.calendar = {
          months: snap.sliceF.calendar.months.slice(0, 24).map(function (m) {
            return { name: str(m && m.name, 40), days: clamp(m && m.days || 30, 1, 366) };
          }),
          weekdays: Array.isArray(snap.sliceF.calendar.weekdays)
            ? snap.sliceF.calendar.weekdays.slice(0, 14).map(function (w) { return str(w, 30); }) : [],
          startYear: isNum(+snap.sliceF.calendar.startYear) ? +snap.sliceF.calendar.startYear : 1,
          era: str(snap.sliceF.calendar.era, 24),
          weekdayOffset: clamp(snap.sliceF.calendar.weekdayOffset || 0, 0, 13)
        };
      }
    }
    var tokens = (Array.isArray(snap.tokens) ? snap.tokens : [])
      .filter(function (t) { return t && t.visible !== false; })
      .slice(0, 200).map(function (t) {
        return {
          id: str(t.id, 80), name: str(t.name, 80),
          color: /^#[0-9a-f]{6}$/i.test(t.color || "") ? t.color : "#888888",
          x: clamp(t.x, 0, 20000), y: clamp(t.y, 0, 20000),
          portrait: dataImg(t.portrait),
          hpPct: isNum(+t.hpPct) && t.hpPct != null ? clamp(t.hpPct, 0, 100) : null,
          hpBand: ["sano", "ferito", "grave", "sconfitto"].indexOf(t.hpBand) >= 0 ? t.hpBand : null,
          conditions: Array.isArray(t.conditions) ? t.conditions.slice(0, 20).map(function (c) { return str(c, 60); }) : [],
          defeated: t.defeated === true,
          isChar: t.isChar === true,
          rot: isNum(t.rot) ? ((Math.round(t.rot) % 360) + 360) % 360 : 0,
          scalePct: clamp(t.scalePct || 100, 40, 300),
          look3d: cleanLook3d(t.look3d)
        };
      });
    return {
      campaignName: str(snap.campaignName, 120) || "Campagna",
      map: {
        type: ["image", "sketch", "blank"].indexOf(map.type) >= 0 ? map.type : "blank",
        seed: isNum(map.seed) ? map.seed : 0,
        name: str(map.name, 120) || "Mappa",
        image: dataImg(map.image),
        imageOmittedNet: map.imageOmittedNet === true,
        imageOmitted: map.imageOmitted === true,
        w: Math.max(100, clamp(map.w || 1600, 100, 20000)),
        h: Math.max(100, clamp(map.h || 1100, 100, 20000))
      },
      /* piano corrente (solo id/nome/livello, già nel nome mappa):
         serve a reinquadrare a cambio piano, nessun dato degli
         altri piani viaggia qui */
      floor: (snap.floor && typeof snap.floor === "object") ? {
        id: str(snap.floor.id, 64), name: str(snap.floor.name, 80),
        level: isNum(+snap.floor.level) ? clamp(snap.floor.level, -20, 20) : null
      } : null,
      drawing: { objects: (snap.drawing && Array.isArray(snap.drawing.objects)
        ? snap.drawing.objects : []).slice(0, 800).map(cleanDrawingObject).filter(Boolean) },
      fog: cleanFog(snap.fog),
      templates: (Array.isArray(snap.templates) ? snap.templates : [])
        .filter(function (t) {
          return t && ["cerchio", "cono", "linea", "quadrato"].indexOf(t.kind) >= 0;
        }).slice(0, 60).map(function (t) {
          var ang = clamp(t.angle || 0, -360, 360);
          return {
            id: str(t.id, 64), kind: t.kind,
            x: clamp(t.x || 0, -4000, 12000), y: clamp(t.y || 0, -4000, 12000),
            size: clamp(t.size || 3, .5, 30), angle: ((ang % 360) + 360) % 360
          };
        }),
      grid: { on: !!(snap.grid && snap.grid.on), size: clamp(snap.grid && snap.grid.size || 50, 10, 400) },
      tokens: tokens,
      handouts: (Array.isArray(snap.handouts) ? snap.handouts : []).slice(0, 40).map(function (h) {
        return { id: str(h && h.id, 80), title: str(h && h.title, 160),
          text: str(h && h.text, 4000), image: dataImg(h && h.image) };
      }),
      initiative: (Array.isArray(snap.initiative) ? snap.initiative : []).slice(0, 60).map(function (en) {
        return { name: str(en && en.name, 80), init: clamp(en && en.init || 0, -50, 99),
          active: !!(en && en.active) };
      }),
      factions: (Array.isArray(snap.factions) ? snap.factions : []).slice(0, 20).map(function (f) {
        return { name: str(f && f.name, 120), goal: str(f && f.goal, 300),
          clock: clamp(f && f.clock || 0, 0, 99), max: clamp(f && f.max || 0, 0, 99) };
      }),
      round: Math.max(1, clamp(snap.round || 1, 1, 9999)),
      history: (Array.isArray(snap.history) ? snap.history : []).slice(0, 12).map(function (h) {
        return { total: clamp(h && h.total || 0, -9999, 99999),
          label: str(h && h.label, 160), name: str(h && h.name, 120),
          important: !!(h && h.important), formula: str(h && h.formula, 40),
          detail: str(h && h.detail, 300) };
      }),
      updatedAt: isNum(snap.updatedAt) ? snap.updatedAt : Date.now(),
      permissions: you ? you.permissions : {
        move: !!(snap.permissions && snap.permissions.move === true),
        dice: !!(snap.permissions && snap.permissions.dice === true),
        target: !!(snap.permissions && snap.permissions.target === true)
      },
      you: you,
      sliceF: sliceF
    };
  }

  /* ---------- chat, segni, tempi ---------- */
  function cleanChat(raw) {
    return String(raw == null ? "" : raw)
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
      .replace(/\s+/g, " ").trim().slice(0, CHAT_MAX);
  }
  function validateMark(kind, points, mapW, mapH) {
    if (!Array.isArray(points)) return null;
    if (["ping", "freccia", "disegno"].indexOf(kind) < 0) return null;
    var need = kind === "ping" ? 1 : kind === "freccia" ? 2 : 0;
    if (need && points.length !== need) return null;
    if (kind === "disegno" && (points.length < 2 || points.length > MARK_POINTS)) return null;
    if (!isNum(mapW) || !isNum(mapH) || mapW <= 0 || mapH <= 0) return null;
    var out = [];
    for (var i = 0; i < points.length; i++) {
      var p = points[i];
      if (!p || !isNum(p.x) || !isNum(p.y)) return null;
      if (p.x < 0 || p.y < 0 || p.x > mapW || p.y > mapH) return null;
      var q = { x: Math.round(p.x), y: Math.round(p.y) };
      if (out.length && kind === "disegno" &&
          Math.hypot(q.x - out[out.length - 1].x, q.y - out[out.length - 1].y) < 4) continue;
      out.push(q);
    }
    if (kind === "disegno" && out.length < 2) return null;
    return out;
  }
  function dayPhase(minutes) {
    var m = clamp(minutes, 0, 1439);
    if (m < 300) return "notte fonda";
    if (m < 420) return "alba";
    if (m < 720) return "mattina";
    if (m < 780) return "mezzogiorno";
    if (m < 1080) return "pomeriggio";
    if (m < 1200) return "tramonto";
    if (m < 1320) return "sera";
    return "notte";
  }
  function formatClock(clock, calendar) {
    if (!clock) return "";
    var mins = clamp(clock.minutes || 0, 0, 1439);
    var hh = Math.floor(mins / 60), mm = mins % 60;
    var time = (hh < 10 ? "0" : "") + hh + ":" + (mm < 10 ? "0" : "") + mm;
    var day = Math.max(1, Math.round(clock.day || 1));
    if (calendar && calendar.months && calendar.months.length) {
      var yearDays = calendar.months.reduce(function (a, m) { return a + m.days; }, 0);
      var year = (calendar.startYear || 1) + Math.floor((day - 1) / yearDays);
      var rest = (day - 1) % yearDays, mi = 0;
      while (rest >= calendar.months[mi].days && mi < calendar.months.length - 1) {
        rest -= calendar.months[mi].days; mi++;
      }
      return (rest + 1) + " " + calendar.months[mi].name + " " + year +
        (calendar.era ? " " + calendar.era : "") + " · " + time + " · " + dayPhase(mins);
    }
    return "Giorno " + day + " · " + time + " · " + dayPhase(mins);
  }

  BS.protocol = {
    PROTO: PROTO, CODE_ALPHABET: CODE_ALPHABET, DATA_IMG_RE: DATA_IMG_RE,
    CONDITION_ICONS: CONDITION_ICONS,
    normalizeCode: normalizeCode, formatCode: formatCode, codeValid: codeValid,
    parseCodeFromText: parseCodeFromText, peerId: peerId,
    baseIceServers: baseIceServers, peerOptions: peerOptions,
    sanitizeIceServers: sanitizeIceServers,
    parseInvite: parseInvite,
    pulisciConfigRelayLegacy: pulisciConfigRelayLegacy,
    hasDedicatedRelay: hasDedicatedRelay,
    RELAY_LABEL: Core.RELAY_LABEL,
    direttoFallitoTesto: Core.direttoFallitoTesto,
    ICE_MODE_NAMES: Core.ICE_MODE_NAMES,
    isHttpsUrl: Core.isHttpsUrl, diagReport: Core.diagReport,
    sanitizeDiagText: Core.sanitizeDiagText,
    candidateSummary: Core.candidateSummary,
    gatherIceCandidates: Core.gatherIceCandidates,
    composeIceServers: Core.composeIceServers,
    sanitizeSnapshot: sanitizeSnapshot, cleanChat: cleanChat, cleanText: cleanText,
    cleanName: cleanName, uid: uid, escHtml: escHtml, clamp: clamp, isNum: isNum,
    validateMark: validateMark, formatClock: formatClock, cleanFog: cleanFog,
    cleanDrawingObject: cleanDrawingObject, cleanLook3d: cleanLook3d,
    /* inquadratura/leggibilità: stessa logica pura del core condiviso */
    vistaOscurataGiocatori: Core.vistaOscurataGiocatori,
    chiaveVistaGiocatori: Core.chiaveVistaGiocatori,
    areaRivelataGiocatori: Core.areaRivelataGiocatori,
    inquadraturaGiocatori: Core.inquadraturaGiocatori
  };
  if (typeof module !== "undefined" && module.exports) module.exports = BS.protocol;
})(typeof window !== "undefined" ? window : globalThis);
