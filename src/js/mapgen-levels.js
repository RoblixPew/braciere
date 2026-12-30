
/* Braciere 3.0 slice-b.js */
/* =====================================================================
   Braciere 3.0 — Slice B: mappe / livelli / luci-visione / animazioni
   pedine / effetti magie / temi-skin / accessibilità.
   Layer ADDITIVO: incollare in un <script> subito prima di </body>,
   dopo tutti i moduli 2.2.0. Non modifica index.html né lo stato di
   gioco: le sue preferenze vivono in localStorage separato
   ("braciere-30-slice-b-v1"). L'unica scrittura sullo stato esistente
   è "Applica mappa generata" (stesso percorso di #genMapBtn/#mapFile:
   state.map image + save() + loadMapImage/refreshAll/fitView).
   In modalità giocatori non si attiva (contiene strumenti del DM).
   API: window.__braciere30B
   ===================================================================== */
(function (global) {
  "use strict";

  var LS_KEY = "braciere-30-slice-b-v1";
  var SKINS = ["nessuno", "braciere", "ghiaccio", "arcano", "pergamena", "oled"];
  var MAP_KINDS = ["dungeon", "citta", "natura", "isola"];
  var FX_KINDS = ["fuoco", "fulmine", "gelo"];
  var FX_SHAPES = ["cerchio", "cono", "linea"];
  var VISION_MODES = ["spento", "torce", "scurovisione", "notte"];

  /* ---------------- utilità pure (testabili in Node) ---------------- */
  function clamp(v, lo, hi) { v = +v; if (!isFinite(v)) v = lo; return Math.min(hi, Math.max(lo, v)); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function hashSeed(str) {
    var h = 2166136261 >>> 0, s = String(str == null ? "" : str);
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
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
  function pick(rng, arr) { return arr[Math.floor(rng() * arr.length) % arr.length]; }

  var MAP_NAMES = {
    dungeon: ["Cripta delle braci", "Catacombe del sigillo", "Miniera abbandonata",
      "Tempio sommerso", "Prigione di pietra nera", "Labirinto del custode"],
    citta: ["Borgo del ponte", "Quartiere dei mercati", "Città murata di Vela",
      "Porto delle lanterne", "Villaggio della fiera"],
    natura: ["Radura del cervo bianco", "Bosco delle rovine", "Guado del fiume lento",
      "Colline dei menhir", "Palude delle lucciole"],
    isola: ["Isola del faro", "Scogliere dei gabbiani", "Isola delle spezie",
      "Approdo del naufrago", "Isola del tempio sommerso"]
  };

  /* Modello mappa puro e deterministico dal seme: stanze/edifici/elementi
     naturali, corridoi/strade/sentieri e porte. Il rendering canvas (sotto)
     lo trasforma in dataURL; in Node si testa il modello. */
  function buildMapModel(kind, seedText, sizeKey) {
    if (MAP_KINDS.indexOf(kind) < 0) kind = "dungeon";
    var sizes = { piccola: [1200, 825], media: [1600, 1100], grande: [2000, 1375] };
    var wh = sizes[sizeKey] || sizes.media;
    var W = wh[0], H = wh[1];
    var seed = hashSeed(kind + "|" + seedText + "|" + W + "x" + H);
    var rng = mulberry32(seed);
    var model = { kind: kind, seed: seed, seedText: String(seedText == null ? "" : seedText),
      w: W, h: H, name: pick(rng, MAP_NAMES[kind]),
      rooms: [], corridors: [], doors: [], buildings: [], roads: [],
      trees: [], rocks: [], river: [], path: [], plaza: null, entrance: null };
    var i, j, tries;

    if (kind === "dungeon") {
      var target = Math.round(W / 130); /* ~9-15 stanze */
      for (i = 0; i < target; i++) {
        for (tries = 0; tries < 60; tries++) {
          var rw = 150 + rng() * 260, rh = 120 + rng() * 210;
          var rx = 50 + rng() * (W - rw - 100), ry = 50 + rng() * (H - rh - 100);
          var overlap = model.rooms.some(function (r) {
            return rx < r.x + r.w + 46 && rx + rw + 46 > r.x &&
                   ry < r.y + r.h + 46 && ry + rh + 46 > r.y;
          });
          if (!overlap) {
            model.rooms.push({ x: rx, y: ry, w: rw, h: rh,
              cx: rx + rw / 2, cy: ry + rh / 2, round: rng() < 0.16 });
            break;
          }
        }
      }
      model.rooms.sort(function (a, b) { return a.cx - b.cx; });
      /* corridoi: catena + qualche anello extra */
      var link = function (a, b) {
        var horizFirst = rng() < 0.5;
        var mid = horizFirst ? { x: b.cx, y: a.cy } : { x: a.cx, y: b.cy };
        model.corridors.push({ pts: [{ x: a.cx, y: a.cy }, mid, { x: b.cx, y: b.cy }],
          w: 44 + rng() * 22 });
        /* porta sul bordo di ciascuna stanza verso il corridoio */
        [a, b].forEach(function (r) {
          var other = r === a ? b : a;
          var dx = other.cx - r.cx, dy = other.cy - r.cy;
          var door;
          if (Math.abs(dx) / r.w > Math.abs(dy) / r.h)
            door = { x: dx > 0 ? r.x + r.w : r.x, y: clamp(r.cy + dy * 0.25, r.y + 26, r.y + r.h - 26),
                     horiz: false, secret: rng() < 0.12 };
          else
            door = { x: clamp(r.cx + dx * 0.25, r.x + 26, r.x + r.w - 26),
                     y: dy > 0 ? r.y + r.h : r.y, horiz: true, secret: rng() < 0.12 };
          model.doors.push(door);
        });
      };
      for (i = 1; i < model.rooms.length; i++) link(model.rooms[i - 1], model.rooms[i]);
      for (i = 0; i < Math.floor(model.rooms.length / 3); i++) {
        var a2 = pick(rng, model.rooms), b2 = pick(rng, model.rooms);
        if (a2 !== b2) link(a2, b2);
      }
      model.entrance = model.rooms.length
        ? { x: model.rooms[0].cx, y: model.rooms[0].cy } : { x: W / 2, y: H / 2 };
    } else if (kind === "citta") {
      var cols = Math.round(W / 210), rows = Math.round(H / 210);
      model.plaza = { x: W * (0.38 + rng() * 0.24), y: H * (0.38 + rng() * 0.24),
        r: 95 + rng() * 55 };
      for (i = 0; i <= cols; i++)
        model.roads.push({ pts: [{ x: (W / cols) * i + (rng() * 40 - 20), y: 0 },
                                 { x: (W / cols) * i + (rng() * 40 - 20), y: H }], w: 52 });
      for (j = 0; j <= rows; j++)
        model.roads.push({ pts: [{ x: 0, y: (H / rows) * j + (rng() * 40 - 20) },
                                 { x: W, y: (H / rows) * j + (rng() * 40 - 20) }], w: 52 });
      for (i = 0; i < cols; i++) for (j = 0; j < rows; j++) {
        var bx = (W / cols) * i + 34, by = (H / rows) * j + 34;
        var bw = W / cols - 68, bh = H / rows - 68;
        var n = rng() < 0.45 ? 2 : 1;
        for (var k = 0; k < n; k++) {
          var w2 = bw * (0.42 + rng() * 0.5), h2 = bh * (0.42 + rng() * 0.5);
          var x2 = bx + rng() * Math.max(1, bw - w2), y2 = by + rng() * Math.max(1, bh - h2);
          var cx2 = x2 + w2 / 2, cy2 = y2 + h2 / 2;
          if (Math.hypot(cx2 - model.plaza.x, cy2 - model.plaza.y) < model.plaza.r + 60) continue;
          model.buildings.push({ x: x2, y: y2, w: w2, h: h2, cx: cx2, cy: cy2,
            roof: pick(rng, ["#8a4a2b", "#6e3b22", "#9c5a33", "#5d4a63", "#7a3b2e"]),
            doorSide: pick(rng, ["n", "s", "e", "o"]) });
          model.doors.push({ x: cx2, y: y2 + h2, horiz: true, secret: false });
        }
      }
      for (i = 0; i < 46; i++)
        model.trees.push({ x: rng() * W, y: rng() * H, r: 13 + rng() * 17 });
      model.entrance = { x: model.plaza.x, y: model.plaza.y };
    } else if (kind === "isola") {
      var icx = W * (0.48 + rng() * 0.08), icy = H * (0.48 + rng() * 0.08);
      var irx = W * (0.34 + rng() * 0.08), iry = H * (0.32 + rng() * 0.08);
      model.island = { cx: icx, cy: icy, rx: irx, ry: iry,
        beach: 0.13 + rng() * 0.05 };
      model.plaza = { x: icx + (rng() * 0.16 - 0.08) * W,
        y: icy + (rng() * 0.14 - 0.07) * H, r: 72 + rng() * 38 };
      /* sentieri dal centro verso le spiagge */
      for (i = 0; i < 5; i++) {
        var ang = rng() * 6.28;
        var px = model.plaza.x, py = model.plaza.y;
        var pts = [{ x: px, y: py }];
        for (j = 1; j <= 3; j++) {
          var t = j / 3;
          pts.push({
            x: clamp(model.plaza.x + Math.cos(ang) * irx * 0.8 * t + (rng() * 90 - 45), 40, W - 40),
            y: clamp(model.plaza.y + Math.sin(ang) * iry * 0.8 * t + (rng() * 90 - 45), 40, H - 40)
          });
        }
        model.path.push(pts);
      }
      /* bosco tropicale, rocce, qualche capanna e rovine */
      for (i = 0; i < 115; i++) {
        var ta = rng() * 6.28, tr = Math.sqrt(rng()) * 0.82;
        var ttx = icx + Math.cos(ta) * irx * tr;
        var tty = icy + Math.sin(ta) * iry * tr;
        if (Math.hypot(ttx - model.plaza.x, tty - model.plaza.y) < model.plaza.r + 30) continue;
        model.trees.push({ x: ttx, y: tty, r: 14 + rng() * 24, palm: rng() < 0.38 });
      }
      for (i = 0; i < 22; i++) {
        var ra = rng() * 6.28, rr = Math.sqrt(rng()) * 0.82;
        var rtx = icx + Math.cos(ra) * irx * rr;
        var rty = icy + Math.sin(ra) * iry * rr;
        if (Math.hypot(rtx - model.plaza.x, rty - model.plaza.y) < model.plaza.r + 20) continue;
        model.rocks.push({ x: rtx, y: rty, r: 8 + rng() * 20, rot: rng() * 6.28 });
      }
      for (i = 0; i < 5; i++) {
        var ba = rng() * 6.28, br = 0.32 + rng() * 0.28;
        var bx2 = icx + Math.cos(ba) * irx * br;
        var by2 = icy + Math.sin(ba) * iry * br;
        var bw2 = 62 + rng() * 44, bh2 = 48 + rng() * 34;
        if (Math.hypot(bx2 - model.plaza.x, by2 - model.plaza.y) < model.plaza.r + 36) continue;
        model.buildings.push({ x: bx2 - bw2 / 2, y: by2 - bh2 / 2, w: bw2, h: bh2,
          cx: bx2, cy: by2, roof: pick(rng, ["#9c7a3a", "#8a5a2b", "#7a6a3a", "#a06a32"]),
          doorSide: "s" });
        model.doors.push({ x: bx2, y: by2 + bh2 / 2, horiz: true, secret: false });
      }
      for (i = 0; i < 2; i++) {
        var rxx = model.plaza.x + (rng() * 240 - 120);
        var ryy = model.plaza.y + (rng() * 180 - 90);
        var rww2 = 86 + rng() * 90, rhh2 = 64 + rng() * 70;
        model.rooms.push({ x: rxx, y: ryy, w: rww2, h: rhh2,
          cx: rxx + rww2 / 2, cy: ryy + rhh2 / 2, ruin: true });
      }
      model.entrance = { x: model.plaza.x, y: model.plaza.y };
    } else { /* natura */
      var ry0 = H * (0.25 + rng() * 0.5);
      for (i = 0; i <= 8; i++)
        model.river.push({ x: (W / 8) * i, y: clamp(ry0 + Math.sin(i * 1.3 + seed % 7) * H * 0.16 +
          (rng() * 60 - 30), 60, H - 60) });
      var py0 = H * (0.2 + rng() * 0.6);
      for (i = 0; i <= 6; i++)
        model.path.push({ x: (W / 6) * i, y: clamp(py0 + (rng() * 160 - 80), 50, H - 50) });
      model.plaza = { x: W * (0.3 + rng() * 0.4), y: H * (0.3 + rng() * 0.4), r: 90 + rng() * 60 };
      for (i = 0; i < 150; i++) {
        var tx = rng() * W, ty = rng() * H;
        if (Math.hypot(tx - model.plaza.x, ty - model.plaza.y) < model.plaza.r) continue;
        model.trees.push({ x: tx, y: ty, r: 16 + rng() * 26 });
      }
      for (i = 0; i < 26; i++)
        model.rocks.push({ x: rng() * W, y: rng() * H, r: 9 + rng() * 24, rot: rng() * 6.28 });
      /* rovine: stanze senza tetto nella radura */
      for (i = 0; i < 3; i++) {
        var rwx = model.plaza.x + (rng() * 260 - 130), rwy = model.plaza.y + (rng() * 200 - 100);
        var rww = 90 + rng() * 110, rwh = 70 + rng() * 90;
        model.rooms.push({ x: rwx, y: rwy, w: rww, h: rwh, cx: rwx + rww / 2, cy: rwy + rwh / 2, ruin: true });
        model.doors.push({ x: rwx + rww / 2, y: rwy + rwh, horiz: true, secret: false });
      }
      model.entrance = { x: model.plaza.x, y: model.plaza.y };
    }
    return model;
  }

  function sanitizeState(raw) {
    raw = (raw && typeof raw === "object") ? raw : {};
    var s = {
      skin: SKINS.indexOf(raw.skin) >= 0 ? raw.skin : "nessuno",
      vision: VISION_MODES.indexOf(raw.vision) >= 0 ? raw.vision : "spento",
      visionIntensity: clamp(raw.visionIntensity == null ? 72 : raw.visionIntensity, 25, 92),
      levels: {}, visionByToken: {},
      levelFilter: raw.levelFilter === "solo" || raw.levelFilter === "evidenzia"
        ? raw.levelFilter : "tutti",
      levelFilterValue: Math.round(clamp(raw.levelFilterValue || 0, -3, 5)),
      autoAnim: raw.autoAnim !== false,
      effects: [],
      a11y: { focus: !raw.a11y || raw.a11y.focus !== false,
              contrast: !!(raw.a11y && raw.a11y.contrast),
              reduceMotion: !!(raw.a11y && raw.a11y.reduceMotion) },
      gen: { kind: MAP_KINDS.indexOf(raw.gen && raw.gen.kind) >= 0 ? raw.gen.kind : "dungeon",
             size: ["piccola", "media", "grande"].indexOf(raw.gen && raw.gen.size) >= 0
               ? raw.gen.size : "media",
             seed: String((raw.gen && raw.gen.seed) || "").slice(0, 40) }
    };
    if (raw.levels && typeof raw.levels === "object")
      Object.keys(raw.levels).slice(0, 300).forEach(function (k) {
        var v = Math.round(clamp(raw.levels[k], -3, 5));
        if (v !== 0) s.levels[String(k).slice(0, 80)] = v;
      });
    if (raw.visionByToken && typeof raw.visionByToken === "object")
      Object.keys(raw.visionByToken).slice(0, 300).forEach(function (k) {
        var v = raw.visionByToken[k];
        if (["torcia", "scurovisione", "nessuna"].indexOf(v) >= 0)
          s.visionByToken[String(k).slice(0, 80)] = v;
      });
    if (Array.isArray(raw.effects))
      s.effects = raw.effects.slice(0, 40).map(function (e) {
        if (!e || FX_KINDS.indexOf(e.kind) < 0) return null;
        return { id: String(e.id || Math.random().toString(36).slice(2, 9)),
          kind: e.kind, shape: FX_SHAPES.indexOf(e.shape) >= 0 ? e.shape : "cerchio",
          x: clamp(e.x, -500, 4000), y: clamp(e.y, -500, 4000),
          r: clamp(e.r || 3, 0.5, 12), dir: clamp(e.dir || 0, 0, 360),
          until: isFinite(e.until) ? +e.until : null };
      }).filter(Boolean);
    return s;
  }

  var pureApi = { buildMapModel: buildMapModel, sanitizeState: sanitizeState,
    hashSeed: hashSeed, mulberry32: mulberry32, LS_KEY: LS_KEY,
    SKINS: SKINS, MAP_KINDS: MAP_KINDS, FX_KINDS: FX_KINDS };
  if (typeof module !== "undefined" && module.exports) module.exports = pureApi;
  if (typeof document === "undefined") return;
  if (global.__BRACIERE_PLAYER_MODE__) return; /* strumenti del DM */
  if (global.__braciere30B) return;            /* idempotente */

  /* ---------------- stato separato ---------------- */
  var S = sanitizeState((function () {
    try { return JSON.parse(global.localStorage.getItem(LS_KEY) || "{}"); }
    catch (e) { return {}; }
  })());
  S.effects = S.effects.filter(function (e) { return !e.until || e.until > Date.now(); });
  function persist() {
    try { global.localStorage.setItem(LS_KEY, JSON.stringify(S)); } catch (e) { /* quota: si continua in memoria */ }
  }

  /* ---------------- CSS (skin, pannello, badge, effetti, a11y) ---------------- */
  var CSS = [
    /* 19 · skin: solo variabili esistenti, iniettate per ultime */
    'html[data-b30-skin="braciere"]{color-scheme:dark;--bg:#17100a;--bg2:#241407;--panel:#2a1c10;--panel2:#38250f;--ink:#f6e7c8;--muted:#cdb086;--line:#5a3d1e;--line2:#7d5626;--ember:#b84a12;--ember-ink:#fff6e8;--brass:#e0b45c;--good:#a5cf7d;--bad:#f0937c;--shadow:0 14px 38px rgba(0,0,0,.62)}',
    'html[data-b30-skin="ghiaccio"]{color-scheme:dark;--bg:#0a1620;--bg2:#0f2233;--panel:#132b3f;--panel2:#1a3850;--ink:#e8f6ff;--muted:#a9c9de;--line:#2c4f6b;--line2:#40708f;--ember:#38b6d9;--ember-ink:#04222e;--brass:#9fd8ef;--good:#8fe0b8;--bad:#ff9d9d;--shadow:0 14px 38px rgba(0,10,20,.65)}',
    'html[data-b30-skin="arcano"]{color-scheme:dark;--bg:#140e24;--bg2:#1e1436;--panel:#251a45;--panel2:#2f2156;--ink:#efe8ff;--muted:#bfb0e6;--line:#463573;--line2:#5d4996;--ember:#9a6bff;--ember-ink:#170b33;--brass:#d3b8ff;--good:#93e0c0;--bad:#ff9db4;--shadow:0 14px 38px rgba(5,0,20,.68)}',
    'html[data-b30-skin="pergamena"]{color-scheme:light;--bg:#f3e6c8;--bg2:#e9d5a8;--panel:#fdf6df;--panel2:#f6ead0;--ink:#33240f;--muted:#6b532e;--line:#cbb27f;--line2:#ab9055;--ember:#a34d12;--ember-ink:#fff8ea;--brass:#7d5c14;--good:#42692c;--bad:#9c2b1d;--shadow:0 12px 32px rgba(90,64,24,.24)}',
    'html[data-b30-skin="oled"]{color-scheme:dark;--bg:#000;--bg2:#000;--panel:#101010;--panel2:#1a1a1a;--ink:#f4e9d2;--muted:#b8a482;--line:#2c2c2c;--line2:#454545;--ember:#e07a34;--ember-ink:#fff6e8;--brass:#d9b264;--good:#9ccb7d;--bad:#ec8a76;--shadow:0 12px 34px rgba(0,0,0,.9)}',
    'html[data-b30-skin="oled"] body{background:#000}',
    'html[data-b30-skin="ghiaccio"] #mapViewport{background:#0a1a28}',
    'html[data-b30-skin="arcano"] #mapViewport{background:#160f2c}',
    /* 20 · accessibilità */
    'html.b30-focus :focus-visible{outline:3px solid var(--ember)!important;outline-offset:2px!important;border-radius:6px}',
    'html.b30-contrast{--muted:var(--ink);--line:var(--line2)}',
    'html.b30-contrast a{text-decoration:underline;text-underline-offset:2px}',
    'html.b30-reduce-motion *,html.b30-reduce-motion *::before,html.b30-reduce-motion *::after{animation:none!important;transition:none!important;scroll-behavior:auto!important}',
    '.b30-sr{position:absolute!important;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}',
    /* pannello 3.0 */
    '#b30Panel{position:fixed;inset:auto 12px 12px auto;z-index:150 /* sotto modali/palette core (200), sopra sessione (90) */;width:min(430px,calc(100vw - 24px));max-height:min(86dvh,860px);overflow:auto;background:var(--panel);color:var(--ink);border:1px solid var(--line2);border-radius:16px;box-shadow:var(--shadow);padding:14px}',
    '#b30Panel[hidden]{display:none}',
    '#b30Panel h2{margin:0;font-size:18px}',
    '#b30Panel fieldset{border:1px solid var(--line);border-radius:12px;margin:12px 0 0;padding:10px}',
    '#b30Panel legend{font-weight:800;padding:0 6px}',
    '#b30Panel label{display:flex;align-items:center;gap:7px;font-weight:700;font-size:13.5px;margin:6px 0}',
    '#b30Panel select,#b30Panel input[type="text"],#b30Panel input[type="number"]{background:var(--panel2);color:var(--ink);border:1px solid var(--line2);border-radius:9px;padding:8px;min-height:40px;font:inherit}',
    '#b30Panel .b30-row{display:flex;flex-wrap:wrap;gap:7px;align-items:center;margin:7px 0}',
    '#b30Panel .b30-hint{color:var(--muted);font-size:12.5px;line-height:1.45;margin:6px 0}',
    '#b30Panel button{min-height:40px}',
    '#b30Preview{width:100%;border-radius:10px;border:1px solid var(--line);display:none}',
    '#b30Panel kbd{background:var(--panel2);border:1px solid var(--line2);border-bottom-width:2px;border-radius:6px;padding:1px 6px;font:700 12px inherit}',
    '#b30Panel ul{margin:6px 0;padding-left:20px;line-height:1.65;font-size:13.5px}',
    '.b30-swatch{display:inline-block;width:15px;height:15px;border-radius:5px;border:1px solid var(--line2);vertical-align:-2px;margin-right:5px}',
    /* 10 · badge livello + filtro */
    '.token .b30-level-badge{font-size:11px;font-weight:900;line-height:1.15;padding:3px 8px;border-radius:999px;background:rgba(38,26,12,.94);color:#ffd98a;border:1px solid #a97c2f;width:max-content}',
    '.token.b30-level-pos .disc{box-shadow:0 10px 18px rgba(0,0,0,.55),0 0 0 2px rgba(255,205,110,.65)}',
    '.token.b30-level-neg .disc{filter:brightness(.82) saturate(.8)}',
    '.token.b30-dim-level{opacity:.28;filter:grayscale(.6)}',
    '.token.b30-hide-level{display:none!important}',
    /* 11/13 · overlay mappa */
    '#b30VisionCanvas{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:0}',
    '#b30FxLayer{position:absolute;inset:0;overflow:hidden;pointer-events:none;z-index:8}',
    '.b30-fx{position:absolute;left:0;top:0;border-radius:50%;transform-origin:center;will-change:transform,opacity}',
    '.b30-fx.cono{border-radius:0;clip-path:polygon(0 50%,100% 8%,100% 92%)}',
    '.b30-fx.linea{border-radius:999px}',
    '.b30-fx.fuoco{background:radial-gradient(circle,rgba(255,240,180,.9) 0,rgba(255,150,40,.75) 34%,rgba(220,60,10,.45) 62%,rgba(160,20,0,0) 78%);animation:b30Flicker .55s ease-in-out infinite alternate}',
    '.b30-fx.gelo{background:radial-gradient(circle,rgba(240,255,255,.92) 0,rgba(150,225,255,.72) 36%,rgba(70,150,230,.42) 64%,rgba(40,90,200,0) 80%);animation:b30Pulse 1.6s ease-in-out infinite}',
    '.b30-fx.fulmine{background:radial-gradient(circle,rgba(255,255,230,.95) 0,rgba(255,235,130,.8) 26%,rgba(140,170,255,.45) 58%,rgba(90,110,255,0) 78%);animation:b30Flash .38s steps(2,end) infinite}',
    '.b30-fx svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible}',
    '.b30-fx .b30-p{position:absolute;width:7px;height:7px;border-radius:50%;background:currentColor;animation:b30Rise 1.15s ease-out infinite}',
    '.b30-fx.fuoco{color:#ffb03a}.b30-fx.gelo{color:#dff6ff}.b30-fx.fulmine{color:#fff3a0}',
    '@keyframes b30Flicker{from{opacity:.78;filter:brightness(.94)}to{opacity:1;filter:brightness(1.14)}}',
    '@keyframes b30Pulse{0%,100%{opacity:.8}50%{opacity:1}}',
    '@keyframes b30Flash{0%,100%{opacity:.65}50%{opacity:1}}',
    '@keyframes b30Rise{from{transform:translateY(8px) scale(1);opacity:.95}to{transform:translateY(-34px) scale(.35);opacity:0}}',
    /* 12 · animazioni pedine (sul disco: il transform della pedina è del core) */
    '.token .disc{transition:filter .2s ease}',
    '.token.b30-anim-move .disc{animation:b30Hop .46s ease-in-out 2}',
    '.token.b30-anim-attack .disc{animation:b30Lunge .42s ease-in-out 2}',
    '.token.b30-anim-hit .disc{animation:b30Shake .4s ease-in-out 2}',
    '.token.b30-anim-fall .disc{animation:b30Fall .7s ease-in forwards}',
    '.token.b30-anim-rise .disc{animation:b30RiseToken .6s ease-out}',
    '@keyframes b30Hop{0%,100%{transform:translateY(0)}45%{transform:translateY(-13px) scale(1.06)}}',
    '@keyframes b30Lunge{0%,100%{transform:translate(0,0) rotate(0)}40%{transform:translate(12px,-7px) rotate(9deg) scale(1.12)}}',
    '@keyframes b30Shake{0%,100%{transform:translateX(0)}25%{transform:translateX(-6px)}65%{transform:translateX(6px)}}',
    '@keyframes b30Fall{to{transform:rotate(82deg) translateY(9px) scale(.92);filter:grayscale(.9) brightness(.75)}}',
    '@keyframes b30RiseToken{from{transform:rotate(70deg) translateY(8px);filter:grayscale(.8)}to{transform:none;filter:none}}',
    '@media (prefers-reduced-motion:reduce){.b30-fx,.b30-fx .b30-p,.token.b30-anim-move .disc,.token.b30-anim-attack .disc,.token.b30-anim-hit .disc,.token.b30-anim-rise .disc{animation:none!important}.token.b30-anim-fall .disc{animation:none!important;transform:rotate(82deg)}}',
    '@media (max-width:640px){#b30Panel{inset:auto 8px 8px 8px;width:auto}}',
    /* 4.2: popover preset mappe nella barra della mappa */
    '.map-preset-pop{position:fixed;z-index:210;width:min(360px,calc(100vw - 16px));' +
      'background:var(--panel,#241c15);color:var(--ink,#f1e5cd);border:1px solid var(--line2,#5c4a30);' +
      'border-radius:14px;box-shadow:var(--shadow,0 12px 34px rgba(0,0,0,.45));padding:12px;' +
      'font-family:inherit}',
    '.map-preset-pop[hidden]{display:none!important}',
    '.map-preset-head{display:flex;align-items:center;justify-content:space-between;gap:8px}' +
      '.map-preset-head b{font-size:15px}',
    '.map-preset-pop .map-preset-close{min-width:34px;min-height:34px;border-radius:9px;' +
      'border:1px solid var(--line,#443626);background:var(--panel2,#2c2219);color:inherit;font-weight:900;cursor:pointer}',
    '.map-preset-hint{color:var(--muted,#b8a482);font-size:12.5px;line-height:1.45;margin:5px 0 10px}',
    '.map-preset-grid{display:grid;grid-template-columns:1fr 1fr;gap:7px}',
    '.map-preset-grid button{display:flex;flex-direction:column;align-items:flex-start;gap:2px;' +
      'text-align:left;padding:9px 10px;border-radius:11px;border:1px solid var(--line,#443626);' +
      'background:var(--panel2,#2c2219);color:inherit;cursor:pointer;font-weight:800;min-height:54px}',
    '.map-preset-grid button small{font-weight:600;color:var(--muted,#b8a482);font-size:11.5px}',
    '.map-preset-grid button:hover{border-color:var(--ember,#b44d18)}',
    '.map-preset-row{display:flex;gap:7px;align-items:end;flex-wrap:wrap;margin-top:10px}',
    '.map-preset-row label{display:flex;flex-direction:column;gap:3px;font-size:12px;font-weight:800;' +
      'color:var(--muted,#b8a482);flex:1 1 110px}',
    '.map-preset-row select{min-height:38px;border-radius:9px;border:1px solid var(--line2,#5c4a30);' +
      'background:var(--panel2,#2c2219);color:inherit;font-weight:800;padding:6px 8px}',
    '.map-preset-row .btn{flex:1 1 auto;min-height:40px;justify-content:center}',
    '.map-preset-pop .map-preset-status{font-size:12px;color:var(--muted,#b8a482);margin:8px 0 0;min-height:1.2em}'
  ].join("\n");

  var styleEl = document.createElement("style");
  styleEl.id = "b30Style"; styleEl.textContent = CSS;
  document.head.appendChild(styleEl);

  /* ---------------- riferimenti al core (hook reali 2.2.0) ---------------- */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function gameState() { return global.state || null; }
  function entities() {
    var st = gameState(); if (!st) return [];
    return (st.characters || []).map(function (c) { return { kind: "char", obj: c }; })
      .concat((st.creatures || []).map(function (c) { return { kind: "creature", obj: c }; }));
  }
  function keyOf(kind, id) { return kind + ":" + id; }
  function selected() {
    var st = gameState(); if (!st) return null;
    var ref = global.selectedTokenRef;
    var list = entities();
    if (ref && ref.id) {
      var hit = list.filter(function (e) { return e.kind === ref.kind && e.obj.id === ref.id; })[0];
      if (hit) return hit;
    }
    return list.filter(function (e) { return e.kind === "char" && e.obj.id === st.selectedId; })[0] || list[0] || null;
  }
  function tokenEl(kind, id) {
    return $('.token[data-kind="' + kind + '"][data-id="' +
      String(id).replace(/"/g, '\\"') + '"]');
  }
  function toast(msg, isErr) {
    if (typeof global.showGlobalToast === "function") global.showGlobalToast(msg, !!isErr);
    announce(msg, !!isErr);
  }

  /* 20 · regioni live */
  var livePolite = document.createElement("div");
  livePolite.className = "b30-sr"; livePolite.setAttribute("aria-live", "polite");
  livePolite.setAttribute("role", "status"); livePolite.id = "b30LivePolite";
  var liveAssertive = document.createElement("div");
  liveAssertive.className = "b30-sr"; liveAssertive.setAttribute("aria-live", "assertive");
  liveAssertive.setAttribute("role", "alert"); liveAssertive.id = "b30LiveAssertive";
  document.body.appendChild(livePolite); document.body.appendChild(liveAssertive);
  function announce(msg, urgent) {
    var el = urgent ? liveAssertive : livePolite;
    el.textContent = ""; /* forza la rilettura anche se il testo è uguale */
    setTimeout(function () { el.textContent = String(msg); }, 30);
  }

  /* 19/20 · applica skin e preferenze a11y */
  function applySkin(skin, quiet) {
    S.skin = SKINS.indexOf(skin) >= 0 ? skin : "nessuno";
    var root = document.documentElement;
    if (S.skin === "nessuno") root.removeAttribute("data-b30-skin");
    else root.setAttribute("data-b30-skin", S.skin);
    persist();
    var sel = $("#b30Skin"); if (sel) sel.value = S.skin;
    if (!quiet) announce("Tema " + (S.skin === "nessuno" ? "originale" : S.skin) + " applicato.");
  }
  function applyA11y() {
    var root = document.documentElement;
    root.classList.toggle("b30-focus", !!S.a11y.focus);
    root.classList.toggle("b30-contrast", !!S.a11y.contrast);
    root.classList.toggle("b30-reduce-motion", !!S.a11y.reduceMotion);
    persist();
  }
  function motionReduced() {
    return S.a11y.reduceMotion ||
      document.documentElement.getAttribute("data-motion") === "ridotto" ||
      (global.matchMedia && global.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }

  /* ---------------- 9 · generatore mappe avanzato ---------------- */
  function renderMapCanvas(model) {
    var c = document.createElement("canvas");
    c.width = model.w; c.height = model.h;
    var x = c.getContext("2d");
    var rng = mulberry32(model.seed ^ 0x9e3779b9);
    var W = model.w, H = model.h, i;
    function noise(n, colors, rMax) {
      for (var k = 0; k < n; k++) {
        x.fillStyle = pick(rng, colors);
        x.beginPath();
        x.arc(rng() * W, rng() * H, 2 + rng() * rMax, 0, 6.29); x.fill();
      }
    }
    function polyline(pts, width, style, cap) {
      x.strokeStyle = style; x.lineWidth = width;
      x.lineJoin = "round"; x.lineCap = cap || "round";
      x.beginPath(); x.moveTo(pts[0].x, pts[0].y);
      pts.slice(1).forEach(function (p) { x.lineTo(p.x, p.y); }); x.stroke();
    }
    function door(d, wall) {
      x.save(); x.translate(d.x, d.y); if (!d.horiz) x.rotate(Math.PI / 2);
      x.fillStyle = wall; x.fillRect(-19, -7, 38, 14);          /* varco nel muro */
      x.strokeStyle = "#3a2812"; x.lineWidth = 4;
      x.beginPath(); x.moveTo(-17, 0); x.lineTo(15, -17); x.stroke(); /* anta */
      x.beginPath(); x.arc(-17, 0, 32, -0.9, 0); x.stroke();        /* arco */
      if (d.secret) { x.fillStyle = "#7a1f16"; x.font = "bold 20px Georgia,serif";
        x.fillText("S", -6, 24); }
      x.restore();
    }
    function tree(t, dark, light) {
      x.fillStyle = "rgba(0,0,0,.22)";
      x.beginPath(); x.ellipse(t.x + 5, t.y + t.r * .55, t.r, t.r * .42, 0, 0, 6.29); x.fill();
      x.fillStyle = dark; x.beginPath(); x.arc(t.x, t.y, t.r, 0, 6.29); x.fill();
      x.fillStyle = light; x.beginPath();
      x.arc(t.x - t.r * .3, t.y - t.r * .3, t.r * .62, 0, 6.29); x.fill();
    }

    if (model.kind === "dungeon") {
      x.fillStyle = "#191410"; x.fillRect(0, 0, W, H);
      noise(900, ["rgba(255,230,190,.045)", "rgba(0,0,0,.25)"], 26);
      model.corridors.forEach(function (cor) {
        polyline(cor.pts, cor.w + 14, "#0d0a07");
        polyline(cor.pts, cor.w, "#8d7a5c");
      });
      model.rooms.forEach(function (r, idx) {
        x.save();
        x.shadowColor = "rgba(0,0,0,.6)"; x.shadowBlur = 22; x.shadowOffsetY = 8;
        x.fillStyle = "#a8916b";
        if (r.round) { x.beginPath(); x.ellipse(r.cx, r.cy, r.w / 2, r.h / 2, 0, 0, 6.29); x.fill(); }
        else x.fillRect(r.x, r.y, r.w, r.h);
        x.restore();
        /* lastre del pavimento */
        x.strokeStyle = "rgba(70,52,30,.35)"; x.lineWidth = 2;
        x.save(); x.beginPath();
        if (r.round) x.ellipse(r.cx, r.cy, r.w / 2, r.h / 2, 0, 0, 6.29);
        else x.rect(r.x, r.y, r.w, r.h);
        x.clip();
        for (var gx = r.x; gx < r.x + r.w; gx += 50) {
          x.beginPath(); x.moveTo(gx, r.y); x.lineTo(gx, r.y + r.h); x.stroke();
        }
        for (var gy = r.y; gy < r.y + r.h; gy += 50) {
          x.beginPath(); x.moveTo(r.x, gy); x.lineTo(r.x + r.w, gy); x.stroke();
        }
        if (rng() < 0.7) { /* pilastri / detriti */
          x.fillStyle = "rgba(60,44,26,.55)";
          x.beginPath(); x.arc(r.cx + (rng() * 90 - 45), r.cy + (rng() * 70 - 35),
            13 + rng() * 12, 0, 6.29); x.fill();
        }
        x.restore();
        x.strokeStyle = "#241a10"; x.lineWidth = 9;
        if (r.round) { x.beginPath(); x.ellipse(r.cx, r.cy, r.w / 2, r.h / 2, 0, 0, 6.29); x.stroke(); }
        else x.strokeRect(r.x, r.y, r.w, r.h);
        x.fillStyle = "rgba(48,34,18,.85)"; x.font = "bold 24px Georgia,serif";
        x.fillText(String(idx + 1), r.x + 16, r.y + 34);
      });
      model.doors.forEach(function (d) { door(d, "#a8916b"); });
      /* scala d'ingresso */
      var e = model.entrance;
      x.strokeStyle = "#3a2812"; x.lineWidth = 5;
      for (i = 0; i < 5; i++) {
        x.beginPath(); x.moveTo(e.x - 34 + i * 4, e.y + 42 - i * 13);
        x.lineTo(e.x + 34 - i * 4, e.y + 42 - i * 13); x.stroke();
      }
    } else if (model.kind === "citta") {
      var g = x.createLinearGradient(0, 0, W, H);
      g.addColorStop(0, "#c9b586"); g.addColorStop(1, "#b39c68");
      x.fillStyle = g; x.fillRect(0, 0, W, H);
      noise(700, ["rgba(90,70,35,.10)", "rgba(255,246,220,.12)"], 20);
      model.roads.forEach(function (r) { polyline(r.pts, r.w, "#9a8461", "butt"); });
      model.roads.forEach(function (r) {
        x.setLineDash([16, 14]); polyline(r.pts, 3, "rgba(70,52,30,.5)"); x.setLineDash([]);
      });
      if (model.plaza) {
        x.fillStyle = "#bfa878"; x.beginPath();
        x.arc(model.plaza.x, model.plaza.y, model.plaza.r, 0, 6.29); x.fill();
        x.strokeStyle = "#7d6540"; x.lineWidth = 6; x.stroke();
        x.fillStyle = "#5f93a8"; x.beginPath();
        x.arc(model.plaza.x, model.plaza.y, 30, 0, 6.29); x.fill(); /* fontana */
        x.strokeStyle = "#46616e"; x.stroke();
      }
      model.buildings.forEach(function (b) {
        x.save(); x.shadowColor = "rgba(40,26,10,.45)"; x.shadowBlur = 14;
        x.shadowOffsetX = 7; x.shadowOffsetY = 9;
        x.fillStyle = "#e3d3ab"; x.fillRect(b.x, b.y, b.w, b.h); x.restore();
        x.fillStyle = b.roof;
        x.beginPath(); /* tetto a falde */
        x.moveTo(b.x + 5, b.y + b.h - 5); x.lineTo(b.cx, b.y + 6);
        x.lineTo(b.x + b.w - 5, b.y + b.h - 5); x.closePath(); x.fill();
        x.strokeStyle = "rgba(40,24,10,.65)"; x.lineWidth = 4;
        x.strokeRect(b.x, b.y, b.w, b.h);
        x.beginPath(); x.moveTo(b.x + 5, b.cy); x.lineTo(b.x + b.w - 5, b.cy); x.stroke();
      });
      model.doors.forEach(function (d) { door(d, "#e3d3ab"); });
      model.trees.forEach(function (t) { tree(t, "#4d7038", "#6d9a4c"); });
      x.strokeStyle = "#6b5636"; x.lineWidth = 16; x.strokeRect(8, 8, W - 16, H - 16);
    } else if (model.kind === "isola") {
      var sea = x.createLinearGradient(0, 0, W, H);
      sea.addColorStop(0, "#235b78"); sea.addColorStop(0.55, "#2f7f9c");
      sea.addColorStop(1, "#19465f");
      x.fillStyle = sea; x.fillRect(0, 0, W, H);
      /* onde e riflessi */
      x.strokeStyle = "rgba(235,250,255,.22)"; x.lineWidth = 3;
      for (i = 0; i < 42; i++) {
        var wx = rng() * W, wy = rng() * H, wl = 24 + rng() * 56;
        x.beginPath(); x.moveTo(wx, wy);
        x.quadraticCurveTo(wx + wl / 2, wy - 7, wx + wl, wy);
        x.stroke();
      }
      var isl = model.island || { cx: W / 2, cy: H / 2, rx: W * 0.36, ry: H * 0.34, beach: 0.15 };
      /* spiaggia */
      x.save();
      x.shadowColor = "rgba(0,20,30,.55)"; x.shadowBlur = 38; x.shadowOffsetY = 16;
      x.fillStyle = "#e2cf98";
      x.beginPath(); x.ellipse(isl.cx, isl.cy, isl.rx, isl.ry, 0, 0, 6.29); x.fill();
      x.restore();
      /* fascia di battigia */
      x.strokeStyle = "rgba(255,250,230,.75)"; x.lineWidth = 12;
      x.beginPath(); x.ellipse(isl.cx, isl.cy, isl.rx + 12, isl.ry + 12, 0, 0, 6.29); x.stroke();
      /* entroterra verde */
      var bl = 1 - (isl.beach || 0.14);
      x.fillStyle = "#5d8a45";
      x.beginPath(); x.ellipse(isl.cx, isl.cy, isl.rx * bl, isl.ry * bl, 0, 0, 6.29); x.fill();
      x.fillStyle = "rgba(125,170,84,.55)";
      x.beginPath(); x.ellipse(isl.cx - isl.rx * 0.1, isl.cy - isl.ry * 0.12,
        isl.rx * bl * 0.55, isl.ry * bl * 0.5, 0, 0, 6.29); x.fill();
      noise(500, ["rgba(30,60,22,.14)", "rgba(190,225,140,.12)", "rgba(110,85,40,.11)"], 24);
      /* sentieri */
      (Array.isArray(model.path) ? model.path : []).forEach(function (pp) {
        var pts = Array.isArray(pp) && pp.length && Array.isArray(pp[0]) ? pp : [pp];
        if (pts.length < 2) return;
        polyline(pts, 26, "rgba(176,146,94,.85)");
        polyline(pts, 15, "#d0b27b");
      });
      if (model.plaza) {
        x.fillStyle = "#c2a875"; x.beginPath();
        x.arc(model.plaza.x, model.plaza.y, model.plaza.r, 0, 6.29); x.fill();
        x.strokeStyle = "#7d6540"; x.lineWidth = 5; x.stroke();
      }
      model.buildings.forEach(function (b) {
        x.save(); x.shadowColor = "rgba(20,30,20,.45)"; x.shadowBlur = 12;
        x.shadowOffsetX = 5; x.shadowOffsetY = 7;
        x.fillStyle = "#ead9af"; x.fillRect(b.x, b.y, b.w, b.h); x.restore();
        x.fillStyle = b.roof;
        x.beginPath(); x.moveTo(b.x + 4, b.y + b.h - 4);
        x.lineTo(b.cx, b.y + 5); x.lineTo(b.x + b.w - 4, b.y + b.h - 4);
        x.closePath(); x.fill();
        x.strokeStyle = "rgba(50,34,14,.6)"; x.lineWidth = 3;
        x.strokeRect(b.x, b.y, b.w, b.h);
      });
      model.doors.forEach(function (d) { door(d, "#ead9af"); });
      model.rooms.forEach(function (r) {
        x.fillStyle = "#b7a888"; x.fillRect(r.x, r.y, r.w, r.h);
        x.strokeStyle = "#5d4f38"; x.lineWidth = 7; x.strokeRect(r.x, r.y, r.w, r.h);
      });
      model.rocks.forEach(function (r) {
        x.save(); x.translate(r.x, r.y); x.rotate(r.rot);
        x.fillStyle = "#8b8d84"; x.beginPath();
        x.ellipse(0, 0, r.r, r.r * .72, 0, 0, 6.29); x.fill();
        x.restore();
      });
      model.trees.forEach(function (t) {
        if (t.palm) {
          x.fillStyle = "rgba(0,0,0,.2)"; x.beginPath();
          x.ellipse(t.x + 4, t.y + t.r * .5, t.r, t.r * .35, 0, 0, 6.29); x.fill();
          x.strokeStyle = "#7a5b32"; x.lineWidth = 7; x.beginPath();
          x.moveTo(t.x, t.y + t.r * .5); x.lineTo(t.x, t.y - t.r * .25); x.stroke();
          x.fillStyle = "#3d7a3d";
          for (var q = 0; q < 6; q++) {
            var aq = q * Math.PI / 3;
            x.beginPath(); x.moveTo(t.x, t.y - t.r * .25);
            x.quadraticCurveTo(t.x + Math.cos(aq) * t.r, t.y - Math.sin(aq) * t.r * .8,
              t.x + Math.cos(aq) * t.r * 1.35, t.y - Math.sin(aq) * t.r * .55);
            x.lineWidth = 8; x.strokeStyle = "#3d7a3d"; x.stroke();
          }
        } else tree(t, "#2f6a2e", "#4e8f40");
      });
      /* molo accanto al centro */
      x.strokeStyle = "#8a6a3f"; x.lineWidth = 16;
      x.beginPath(); x.moveTo(isl.cx + isl.rx * 0.62, isl.cy + 20);
      x.lineTo(Math.min(W - 20, isl.cx + isl.rx + 120), isl.cy + 26); x.stroke();
      x.strokeStyle = "#d9c08a"; x.lineWidth = 6;
      x.beginPath(); x.moveTo(isl.cx + isl.rx * 0.62, isl.cy + 20);
      x.lineTo(Math.min(W - 20, isl.cx + isl.rx + 120), isl.cy + 26); x.stroke();
    } else {
      var gg = x.createLinearGradient(0, 0, W, H);
      gg.addColorStop(0, "#6f9450"); gg.addColorStop(1, "#476b34");
      x.fillStyle = gg; x.fillRect(0, 0, W, H);
      noise(1100, ["rgba(30,60,22,.16)", "rgba(190,225,140,.13)", "rgba(90,70,35,.10)"], 30);
      if (model.plaza) {
        x.fillStyle = "#93ad62"; x.beginPath();
        x.ellipse(model.plaza.x, model.plaza.y, model.plaza.r * 1.25, model.plaza.r, 0, 0, 6.29);
        x.fill();
      }
      polyline(model.path, 34, "rgba(166,134,84,.9)");
      polyline(model.path, 22, "#bfa06e");
      polyline(model.river, 74, "#3d6f8a");
      polyline(model.river, 56, "#5d97b5");
      x.strokeStyle = "rgba(240,252,255,.55)"; x.lineWidth = 4; x.setLineDash([26, 30]);
      x.beginPath(); x.moveTo(model.river[0].x, model.river[0].y);
      model.river.slice(1).forEach(function (p) { x.lineTo(p.x, p.y); }); x.stroke();
      x.setLineDash([]);
      model.rooms.forEach(function (r) { /* rovine */
        x.fillStyle = "#b7a888"; x.fillRect(r.x, r.y, r.w, r.h);
        x.strokeStyle = "#5d4f38"; x.lineWidth = 8; x.strokeRect(r.x, r.y, r.w, r.h);
        x.fillStyle = "rgba(70,58,40,.5)";
        x.fillRect(r.x + r.w * .2, r.y + r.h * .3, r.w * .25, 12);
        x.fillRect(r.x + r.w * .6, r.y + r.h * .65, r.w * .3, 12);
      });
      model.rocks.forEach(function (r) {
        x.save(); x.translate(r.x, r.y); x.rotate(r.rot);
        x.fillStyle = "#8b8d84"; x.beginPath();
        x.ellipse(0, 0, r.r, r.r * .72, 0, 0, 6.29); x.fill();
        x.fillStyle = "#a9aba0"; x.beginPath();
        x.ellipse(-r.r * .25, -r.r * .25, r.r * .55, r.r * .4, 0, 0, 6.29); x.fill();
        x.restore();
      });
      model.trees.forEach(function (t) { tree(t, "#2f5c2a", "#4d8540"); });
    }
    /* cornice + rosa dei venti discreta */
    x.strokeStyle = "rgba(40,28,16,.85)"; x.lineWidth = 5; x.strokeRect(3, 3, W - 6, H - 6);
    x.fillStyle = "rgba(40,28,16,.8)"; x.font = "bold 26px Georgia,serif";
    x.fillText("N ↑", W - 74, 44);
    return c;
  }

  var lastGenerated = null; /* {model, dataUrl} */
  function generateMap(kind, seedText, sizeKey) {
    var model = buildMapModel(kind, seedText, sizeKey);
    var canvas = renderMapCanvas(model);
    /* JPEG: le mappe 2000px in PNG sforano la quota localStorage di save() */
    var dataUrl = canvas.toDataURL("image/jpeg", 0.88);
    lastGenerated = { model: model, dataUrl: dataUrl };
    return lastGenerated;
  }
  function applyGeneratedMap(gen) {
    gen = gen || lastGenerated;
    var st = gameState();
    if (!gen || !st) { toast("Genera prima una mappa 3.0.", true); return false; }
    var doApply = function () {
      st.map = { type: "image", seed: gen.model.seed,
        name: gen.model.name + " (3.0)", image: gen.dataUrl,
        w: gen.model.w, h: gen.model.h };
      st.fog = { mode: "none", ops: [] };
      var ent = gen.model.entrance || { x: gen.model.w / 2, y: gen.model.h / 2 };
      (st.characters || []).forEach(function (ch, idx) {
        ch.token = ch.token || {};
        ch.token.x = clamp(ent.x + (idx - ((st.characters.length - 1) / 2)) * 76, 30, gen.model.w - 30);
        ch.token.y = clamp(ent.y + 30, 30, gen.model.h - 30);
      });
      (st.creatures || []).forEach(function (cr, idx) {
        cr.token = cr.token || {};
        cr.token.x = clamp(ent.x + (idx % 5 - 2) * 58, 30, gen.model.w - 30);
        cr.token.y = clamp(ent.y - 80 - Math.floor(idx / 5) * 58, 30, gen.model.h - 30);
      });
      global.mapImg = null;
      if (typeof global.save === "function") global.save();
      var done = function () {
        if (typeof global.refreshAll === "function") global.refreshAll();
        if (typeof global.fitView === "function") global.fitView();
        refreshOverlays(true);
      };
      if (typeof global.loadMapImage === "function") global.loadMapImage(done);
      else done();
      toast("Mappa «" + gen.model.name + "» applicata: " +
        (gen.model.rooms.length || gen.model.buildings.length) +
        (gen.model.kind === "citta" ? " edifici" : " stanze") + ", " +
        gen.model.doors.length + " porte. Seme «" + gen.model.seedText + "».");
    };
    var kept = typeof global.preserveCurrentMapInLibrary === "function"
      ? global.preserveCurrentMapInLibrary() : null;
    if (kept) { doApply(); return true; }
    if (typeof global.confirmDialog === "function") {
      global.confirmDialog("Sostituire la mappa attuale?",
        "La libreria è piena e la mappa attuale non può essere conservata: applicando la mappa generata, mappa, disegno e nebbia attuali andranno persi.",
        "Applica mappa").then(function (ok) { if (ok) doApply(); });
      return true;
    }
    doApply(); return true;
  }

  /* ---------------- 4.2: preset rapidi, scala e piani collegati ---------------- */
  function makeMapId() {
    return "m" + Date.now().toString(36) + "-" +
      Math.random().toString(36).slice(2, 9);
  }
  function dataUrlFromModel(model) {
    var c = renderMapCanvas(model);
    return c.toDataURL("image/jpeg", 0.86);
  }
  function nearEntrancePositions(ent, mapW, mapH) {
    var st = gameState();
    var out = {};
    if (!st) return out;
    (st.characters || []).forEach(function (ch, idx) {
      if (!ch || !ch.id) return;
      out[String(ch.id)] = {
        x: clamp(ent.x + (idx - ((st.characters.length - 1) / 2)) * 74, 30, mapW - 30),
        y: clamp(ent.y + 42, 30, mapH - 30)
      };
    });
    (st.creatures || []).forEach(function (cr, idx) {
      if (!cr || !cr.id) return;
      out[String(cr.id)] = {
        x: clamp(ent.x + (idx % 5 - 2) * 58, 30, mapW - 30),
        y: clamp(ent.y - 70 - Math.floor(idx / 5) * 58, 30, mapH - 30)
      };
    });
    return out;
  }
  /* Genera una singola mappa e la AGGIUNGE alla libreria (la mappa
     attuale non viene persa: la sua voce resta in libreria). */
  function addPresetToLibrary(kind, sizeKey, seedText) {
    var st = gameState();
    if (!st) return null;
    var kindOk = MAP_KINDS.indexOf(kind) >= 0 ? kind : "dungeon";
    var seed = String(seedText || ("preset-" + Math.floor(Math.random() * 1e6))).trim();
    if (typeof global.syncLibraryEntry === "function") global.syncLibraryEntry();
    var cap = (global.CAPS && global.CAPS.maps) || 40;
    if (Array.isArray(st.maps) && st.maps.length >= cap) {
      toast("Libreria mappe piena (massimo " + cap + "): eliminane una prima.", true);
      return null;
    }
    var model = buildMapModel(kindOk, seed, sizeKey || "media");
    var dataUrl = dataUrlFromModel(model);
    var id = makeMapId();
    var name = model.name + " · " + { dungeon: "Dungeon", citta: "Città",
      natura: "Natura", isola: "Isola" }[kindOk];
    var ent = model.entrance || { x: model.w / 2, y: model.h / 2 };
    var entry = {
      id: id, name: name.slice(0, 80),
      map: { type: "image", seed: model.seed, name: name.slice(0, 80),
        image: dataUrl, w: model.w, h: model.h },
      drawing: { objects: [] },
      fog: { mode: "none", ops: [] },
      templates: [], dmPins: [],
      tokenPositions: nearEntrancePositions(ent, model.w, model.h)
    };
    if (!Array.isArray(st.maps)) st.maps = [];
    st.maps.push(entry);
    if (typeof global.loadMapEntry === "function") {
      global.loadMapEntry(entry, function () {
        if (typeof global.save === "function") global.save();
        if (typeof global.renderLibrary === "function") global.renderLibrary();
        if (typeof global.publishPlayerSnapshot === "function")
          try { global.publishPlayerSnapshot(true); } catch (e) {}
      });
    }
    toast("Preset «" + name + "» aggiunto alla libreria e aperto. " +
      "Seme «" + seed + "»: stesso seme = stessa mappa.");
    return entry;
  }
  /* Dungeon a piani: N mappe in libreria, collegate da oggetti scala
     (clic sulla scala in 2D o 3D per salire/scendere). Le posizioni
     delle pedine sono ricordate per piano. */
  function addFloorsToLibrary(sizeKey, floors, seedText) {
    var st = gameState();
    if (!st) return null;
    floors = clamp(Math.round(floors || 3), 2, 4);
    var seed = String(seedText || ("piani-" + Math.floor(Math.random() * 1e6))).trim();
    if (typeof global.syncLibraryEntry === "function") global.syncLibraryEntry();
    var cap = (global.CAPS && global.CAPS.maps) || 40;
    if (!Array.isArray(st.maps)) st.maps = [];
    if (st.maps.length + floors > cap) {
      toast("Libreria mappe piena: servono " + floors + " posti liberi (max " +
        cap + "). Elimina qualche mappa e riprova.", true);
      return null;
    }
    var models = [], entries = [], i;
    var baseName = null;
    for (i = 0; i < floors; i++) {
      var model = buildMapModel("dungeon", seed + "-piano-" + (i + 1), sizeKey || "media");
      if (!baseName) baseName = model.name;
      models.push(model);
      var ent = model.entrance || { x: model.w / 2, y: model.h / 2 };
      var lastRoom = model.rooms.length ? model.rooms[model.rooms.length - 1] : null;
      var downPos = lastRoom ? { x: lastRoom.cx, y: lastRoom.cy } :
        { x: ent.x + 140, y: ent.y + 140 };
      var upPos = { x: ent.x, y: clamp(ent.y + 72, 40, model.h - 40) };
      var entryId = makeMapId();
      entries.push({
        id: entryId,
        name: (baseName + " · Piano " + (i + 1)).slice(0, 80),
        map: {
          type: "image", seed: model.seed,
          name: (baseName + " · Piano " + (i + 1)).slice(0, 80),
          image: dataUrlFromModel(model), w: model.w, h: model.h
        },
        drawing: { objects: [] },
        fog: { mode: "none", ops: [] },
        templates: [], dmPins: [],
        tokenPositions: nearEntrancePositions(ent, model.w, model.h),
        _upPos: i > 0 ? upPos : null,
        _downPos: i < floors - 1 ? downPos : null
      });
    }
    /* collega le scale dopo che tutti gli id esistono */
    for (i = 0; i < entries.length; i++) {
      var e = entries[i], objs = [];
      if (e._upPos && i > 0) {
        objs.push({
          id: "scala-up-" + i, type: "oggetto", kind: "scala",
          x: Math.round(e._upPos.x), y: Math.round(e._upPos.y),
          size: 62, col: "#cbb693", mat: "pietra",
          link: { mapId: entries[i - 1].id, x: entries[i - 1]._downPos ?
            Math.round(entries[i - 1]._downPos.x) : Math.round(e.map.w / 2),
            y: entries[i - 1]._downPos ?
            Math.round(entries[i - 1]._downPos.y) : Math.round(e.map.h / 2),
            label: "Sali al Piano " + i }
        });
      }
      if (e._downPos && i < entries.length - 1) {
        objs.push({
          id: "scala-down-" + i, type: "oggetto", kind: "scala",
          x: Math.round(e._downPos.x), y: Math.round(e._downPos.y),
          size: 62, col: "#cbb693", mat: "pietra",
          link: { mapId: entries[i + 1].id,
            x: Math.round(entries[i + 1]._upPos ? entries[i + 1]._upPos.x : e.map.w / 2),
            y: Math.round(entries[i + 1]._upPos ? entries[i + 1]._upPos.y : e.map.h / 2),
            label: "Scendi al Piano " + (i + 2) }
        });
      }
      e.drawing = { objects: objs };
      delete e._upPos; delete e._downPos;
      st.maps.push(e);
    }
    if (typeof global.loadMapEntry === "function") {
      global.loadMapEntry(entries[0], function () {
        if (typeof global.save === "function") global.save();
        if (typeof global.renderLibrary === "function") global.renderLibrary();
        if (typeof global.publishPlayerSnapshot === "function")
          try { global.publishPlayerSnapshot(true); } catch (err) {}
      });
    }
    toast("Dungeon a piani creato: " + floors + " piani collegati da scale. " +
      "Clicca una scala sulla mappa per salire o scendere. Seme «" + seed + "».");
    return entries;
  }

  /* ---------------- 10 · livelli / elevazione a piani ----------------
     Diverso dall'elevazione in metri 2.2 (entity.elev): qui il "piano"
     discreto −3…+5 (balcone, tetto, fossa), stato separato per pedina. */
  function getLevel(kind, id) { return S.levels[keyOf(kind, id)] || 0; }
  function setLevel(kind, id, level, quiet) {
    level = Math.round(clamp(level, -3, 5));
    if (level === 0) delete S.levels[keyOf(kind, id)];
    else S.levels[keyOf(kind, id)] = level;
    persist(); decorateTokens(); syncPanelSelection();
    if (!quiet) {
      var e = entities().filter(function (x) { return x.kind === kind && x.obj.id === id; })[0];
      announce((e ? e.obj.name : "Pedina") + ": livello " +
        (level > 0 ? "+" + level : level) + (level === 0 ? " (piano terra)" : "") + ".");
    }
    return level;
  }
  var decorating = false;
  function decorateTokens() {
    if (decorating) return; decorating = true;
    try {
      document.querySelectorAll("#tokenLayer .token").forEach(function (el) {
        var kind = el.getAttribute("data-kind") || "char";
        var id = el.getAttribute("data-id");
        var lvl = getLevel(kind, id);
        var badge = el.querySelector(".b30-level-badge");
        if (lvl !== 0) {
          if (!badge) {
            badge = document.createElement("span");
            badge.className = "tbadge b30-level-badge";
            el.appendChild(badge);
          }
          var txt = "Liv " + (lvl > 0 ? "+" + lvl : "−" + Math.abs(lvl));
          if (badge.textContent !== txt) badge.textContent = txt;
        } else if (badge) badge.remove();
        el.classList.toggle("b30-level-pos", lvl > 0);
        el.classList.toggle("b30-level-neg", lvl < 0);
        var sel = selected();
        var isSel = sel && sel.kind === kind && sel.obj.id === id;
        var offFilter = S.levelFilter !== "tutti" && lvl !== S.levelFilterValue && !isSel;
        el.classList.toggle("b30-dim-level", offFilter && S.levelFilter === "evidenzia");
        el.classList.toggle("b30-hide-level", offFilter && S.levelFilter === "solo");
        if (el.dataset.b30Level !== String(lvl)) {
          el.dataset.b30Level = String(lvl);
          var base = (el.getAttribute("aria-label") || "").replace(/, livello [^,]*$/, "");
          el.setAttribute("aria-label", base +
            (lvl !== 0 ? ", livello " + (lvl > 0 ? "+" + lvl : lvl) : ""));
        }
      });
    } finally { decorating = false; }
  }

  /* ---------------- 12 · animazioni pedine ---------------- */
  var ANIM_MS = { move: 950, attack: 880, hit: 850, fall: 750, rise: 650 };
  function playTokenAnimation(kind, id, anim) {
    var el = tokenEl(kind, id);
    if (!el || !ANIM_MS[anim]) return false;
    if (motionReduced() && anim !== "fall") return false;
    Object.keys(ANIM_MS).forEach(function (a) { el.classList.remove("b30-anim-" + a); });
    void el.offsetWidth; /* riavvia l'animazione CSS */
    el.classList.add("b30-anim-" + anim);
    if (anim !== "fall")
      setTimeout(function () { el.classList.remove("b30-anim-" + anim); }, ANIM_MS[anim] + 60);
    return true;
  }
  var lastSeen = {}; /* key -> {x,y,hp,at} per animazioni automatiche */
  function watchTokenChanges(now) {
    entities().forEach(function (e) {
      var k = keyOf(e.kind, e.obj.id), t = e.obj.token || {};
      var prev = lastSeen[k];
      lastSeen[k] = { x: t.x, y: t.y, hp: e.obj.hp };
      if (!prev || !S.autoAnim || motionReduced()) return;
      if (isFinite(prev.hp) && e.obj.hp !== prev.hp) {
        if (e.obj.hp <= 0 && prev.hp > 0) {
          playTokenAnimation(e.kind, e.obj.id, "fall");
          announce(e.obj.name + " cade a terra.");
        } else if (e.obj.hp < prev.hp) playTokenAnimation(e.kind, e.obj.id, "hit");
        else if (prev.hp <= 0 && e.obj.hp > 0) playTokenAnimation(e.kind, e.obj.id, "rise");
        return;
      }
      var el = tokenEl(e.kind, e.obj.id);
      if (el && !el.classList.contains("dragging") &&
          Math.hypot((t.x || 0) - (prev.x || 0), (t.y || 0) - (prev.y || 0)) > 26 &&
          now - (prev.at || 0) > 500) {
        lastSeen[k].at = now;
        playTokenAnimation(e.kind, e.obj.id, "move");
      }
    });
  }

  /* ---------------- 11 · luci e visione (overlay) ----------------
     Complementare all'alone 2.2 (entity.light): qui il buio copre la
     mappa e le fonti "bucano" l'overlay. Scurovisione: raggio ampio,
     tinta fredda. Sorgenti: override per pedina, altrimenti
     entity.light 2.2, altrimenti torcia ai personaggi. */
  var visionCanvas = null, fxLayer = null;
  function ensureOverlays() {
    var vp = $("#mapViewport"); if (!vp) return false;
    if (!visionCanvas || !vp.contains(visionCanvas)) {
      visionCanvas = document.createElement("canvas");
      visionCanvas.id = "b30VisionCanvas";
      visionCanvas.setAttribute("aria-hidden", "true");
      var layer = $("#tokenLayer", vp);
      vp.insertBefore(visionCanvas, layer || null); /* sotto le pedine */
    }
    if (!fxLayer || !vp.contains(fxLayer)) {
      fxLayer = document.createElement("div");
      fxLayer.id = "b30FxLayer"; fxLayer.setAttribute("aria-hidden", "true");
      vp.appendChild(fxLayer);
      renderEffects();
    }
    return true;
  }
  function screenPos(e) {
    var v = global.view, t = e.obj.token || {};
    if (v && isFinite(v.scale) && isFinite(t.x))
      return { x: t.x * v.scale + v.ox, y: t.y * v.scale + v.oy, scale: v.scale };
    var el = tokenEl(e.kind, e.obj.id), vp = $("#mapViewport");
    if (el && vp) {
      var r = el.getBoundingClientRect(), vr = vp.getBoundingClientRect();
      return { x: r.left + r.width / 2 - vr.left, y: r.top + r.height / 2 - vr.top, scale: 0.5 };
    }
    return null;
  }
  function visionSources() {
    var st = gameState();
    var grid = (st && st.grid && st.grid.size) || 50;
    var out = [];
    entities().forEach(function (e) {
      if (e.obj.visible === false && e.kind === "creature") return;
      var override = S.visionByToken[keyOf(e.kind, e.obj.id)];
      var light = e.obj.light;
      var squares = 0, tint = "255,190,96";
      if (S.vision === "scurovisione") {
        if (override === "nessuna") return;
        squares = override === "torcia" ? 8 : 12; tint = "150,190,255";
      } else if (override === "scurovisione") { squares = 12; tint = "150,190,255"; }
      else if (override === "torcia") squares = 8;
      else if (override === "nessuna") return;
      else if (light && light.kind && light.kind !== "none" && light.kind !== "buio")
        squares = (light.radius || 4) * 2; /* piena + penombra 2.2 */
      else if (e.kind === "char") squares = 8; /* torcia di ripiego */
      if (!squares) return;
      var p = screenPos(e); if (!p) return;
      out.push({ x: p.x, y: p.y, r: squares * grid * p.scale, tint: tint });
    });
    return out;
  }
  function drawVision() {
    if (!ensureOverlays()) return;
    var vp = $("#mapViewport");
    var w = vp.clientWidth, h = vp.clientHeight;
    if (!w || !h) return;
    if (S.vision === "spento") {
      if (visionCanvas.width) { visionCanvas.width = 0; visionCanvas.height = 0; }
      return;
    }
    var dpr = Math.min(global.devicePixelRatio || 1, 1.5);
    if (visionCanvas.width !== Math.round(w * dpr)) {
      visionCanvas.width = Math.round(w * dpr);
      visionCanvas.height = Math.round(h * dpr);
    }
    var ctx = visionCanvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalCompositeOperation = "source-over";
    ctx.clearRect(0, 0, w, h);
    var alpha = S.visionIntensity / 100;
    ctx.fillStyle = S.vision === "scurovisione"
      ? "rgba(8,14,38," + alpha + ")"
      : S.vision === "notte" ? "rgba(4,6,20," + alpha + ")"
      : "rgba(6,4,2," + alpha + ")";
    ctx.fillRect(0, 0, w, h);
    var sources = visionSources();
    ctx.globalCompositeOperation = "destination-out";
    sources.forEach(function (s) {
      var g = ctx.createRadialGradient(s.x, s.y, s.r * 0.25, s.x, s.y, s.r);
      g.addColorStop(0, "rgba(0,0,0,1)");
      g.addColorStop(0.55, "rgba(0,0,0,.92)");
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, 6.29); ctx.fill();
    });
    ctx.globalCompositeOperation = "source-over";
    sources.forEach(function (s) { /* alone caldo/freddo + anello raggio */
      var g = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, s.r);
      g.addColorStop(0, "rgba(" + s.tint + ",.20)");
      g.addColorStop(1, "rgba(" + s.tint + ",0)");
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, 6.29); ctx.fill();
      ctx.strokeStyle = "rgba(" + s.tint + ",.4)"; ctx.lineWidth = 1.6;
      ctx.setLineDash([7, 6]);
      ctx.beginPath(); ctx.arc(s.x, s.y, s.r * 0.55, 0, 6.29); ctx.stroke();
      ctx.setLineDash([]);
    });
  }

  /* ---------------- 13 · effetti magie sulla mappa ---------------- */
  function addEffect(fx) {
    fx = fx || {};
    var st = gameState();
    var center = fx.x == null
      ? (selected() && selected().obj.token) ||
        { x: ((st && st.map && st.map.w) || 1600) / 2, y: ((st && st.map && st.map.h) || 1100) / 2 }
      : fx;
    var minutes = fx.minutes == null ? 10 : +fx.minutes;
    var eff = { id: Math.random().toString(36).slice(2, 10),
      kind: FX_KINDS.indexOf(fx.kind) >= 0 ? fx.kind : "fuoco",
      shape: FX_SHAPES.indexOf(fx.shape) >= 0 ? fx.shape : "cerchio",
      x: +center.x, y: +center.y, r: clamp(fx.r || 3, 0.5, 12),
      dir: clamp(fx.dir || 0, 0, 360),
      until: minutes > 0 ? Date.now() + minutes * 60000 : null };
    S.effects.push(eff); persist(); renderEffects(); syncFxList();
    announce("Effetto " + eff.kind + " (" + eff.shape + ", raggio " +
      String(eff.r).replace(".", ",") + " quadretti) posato sulla mappa.");
    return eff;
  }
  function removeEffect(id) {
    S.effects = S.effects.filter(function (e) { return e.id !== id; });
    persist(); renderEffects(); syncFxList();
  }
  function clearEffects() {
    S.effects = []; persist(); renderEffects(); syncFxList();
    announce("Tutti gli effetti magia rimossi dalla mappa.");
  }
  function fxInnerHTML(eff) {
    var html = "", i;
    if (eff.kind === "fulmine") {
      var pts = [], rng = mulberry32(hashSeed(eff.id));
      for (i = 0; i <= 7; i++)
        pts.push((8 + i * 12) + "," + (50 + (rng() * 46 - 23)));
      html += '<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">' +
        '<polyline points="' + pts.join(" ") + '" fill="none" stroke="#fff7c0" ' +
        'stroke-width="3.2" stroke-linejoin="round"/></svg>';
    }
    for (i = 0; i < 9; i++) {
      var left = 12 + ((i * 37) % 76), delay = (i % 5) * 0.22;
      html += '<span class="b30-p" style="left:' + left + '%;bottom:' +
        (10 + (i * 13) % 40) + '%;animation-delay:' + delay + 's"></span>';
    }
    return html;
  }
  function renderEffects() {
    if (!ensureOverlays() || !fxLayer) return;
    fxLayer.innerHTML = S.effects.map(function (e) {
      return '<div class="b30-fx ' + e.kind + " " + e.shape +
        '" data-b30-fx="' + esc(e.id) + '">' + fxInnerHTML(e) + "</div>";
    }).join("");
    positionEffects();
  }
  function positionEffects() {
    if (!fxLayer) return;
    var st = gameState();
    var grid = (st && st.grid && st.grid.size) || 50;
    var v = global.view || { scale: 0.5, ox: 0, oy: 0 };
    S.effects.forEach(function (e) {
      var el = fxLayer.querySelector('[data-b30-fx="' + e.id + '"]');
      if (!el) return;
      var d = e.r * 2 * grid * v.scale;
      var sx = e.x * v.scale + v.ox, sy = e.y * v.scale + v.oy;
      if (e.shape === "linea") {
        el.style.width = d + "px"; el.style.height = Math.max(14, grid * v.scale) + "px";
        el.style.transform = "translate(" + sx + "px," + sy + "px) rotate(" + e.dir +
          "deg) translateY(-50%)";
      } else if (e.shape === "cono") {
        el.style.width = (d / 2) + "px"; el.style.height = d + "px";
        el.style.transform = "translate(" + sx + "px," + sy + "px) rotate(" + e.dir +
          "deg) translateY(-50%)";
      } else {
        el.style.width = d + "px"; el.style.height = d + "px";
        el.style.transform = "translate(" + (sx - d / 2) + "px," + (sy - d / 2) + "px)";
      }
    });
  }
  var placingFx = null; /* {kind,shape,r,dir,minutes} in attesa di clic */
  function armPlaceEffect(opts) {
    var vp = $("#mapViewport");
    if (!vp) { toast("Mappa non visibile: apri la sezione Mappa.", true); return; }
    placingFx = opts;
    vp.style.cursor = "crosshair";
    announce("Clicca sulla mappa dove posare l'effetto " + opts.kind +
      ". Esc per annullare.");
    var onDown = function (ev) {
      if (!placingFx) return;
      ev.preventDefault(); ev.stopPropagation();
      var r = vp.getBoundingClientRect();
      var v = global.view || { scale: 0.5, ox: 0, oy: 0 };
      var wx = (ev.clientX - r.left - v.ox) / v.scale;
      var wy = (ev.clientY - r.top - v.oy) / v.scale;
      var o = placingFx; placingFx = null; vp.style.cursor = "";
      vp.removeEventListener("pointerdown", onDown, true);
      addEffect({ kind: o.kind, shape: o.shape, r: o.r, dir: o.dir,
        minutes: o.minutes, x: wx, y: wy });
    };
    vp.addEventListener("pointerdown", onDown, true);
    setTimeout(function () {
      if (placingFx === opts) {
        placingFx = null; vp.style.cursor = "";
        vp.removeEventListener("pointerdown", onDown, true);
      }
    }, 30000);
  }

  /* ciclo overlay: solo quando serve (visione/effetti/animazioni auto) */
  var rafId = null, lastSig = "", lastAutoCheck = 0;
  function refreshOverlays(force) {
    decorateTokens(); drawVision(); positionEffects();
    if (force) lastSig = "";
  }
  function overlayLoop(now) {
    rafId = null;
    var need = S.vision !== "spento" || S.effects.length > 0 || S.autoAnim;
    if (!need) return;
    /* solo animazioni automatiche: controllo a ~5 fps, niente rAF a vuoto */
    if (S.vision === "spento" && !S.effects.length &&
        (now || 0) - lastAutoCheck < 200) {
      rafId = global.requestAnimationFrame(overlayLoop); return;
    }
    lastAutoCheck = now || 0;
    var v = global.view || {};
    var sig = [v.scale, v.ox, v.oy, S.vision, S.effects.length,
      entities().map(function (e) {
        var t = e.obj.token || {}; return t.x + "," + t.y + "," + e.obj.hp;
      }).join(";")].join("|");
    if (sig !== lastSig) {
      lastSig = sig;
      drawVision(); positionEffects(); watchTokenChanges(now || Date.now());
    }
    /* scadenza effetti */
    var before = S.effects.length;
    S.effects = S.effects.filter(function (e) { return !e.until || e.until > Date.now(); });
    if (S.effects.length !== before) { persist(); renderEffects(); syncFxList(); }
    rafId = global.requestAnimationFrame(overlayLoop);
  }
  function kickLoop() {
    if (rafId == null && typeof global.requestAnimationFrame === "function")
      rafId = global.requestAnimationFrame(overlayLoop);
  }

  /* ---------------- pannello «3.0» ---------------- */
  var panel = null, panelBtn = null, lastFocus = null;
  function fxOptions() {
    return { kind: $("#b30FxKind").value, shape: $("#b30FxShape").value,
      r: +$("#b30FxR").value, dir: +$("#b30FxDir").value,
      minutes: +$("#b30FxMin").value };
  }
  function syncFxList() {
    var list = $("#b30FxList"); if (!list) return;
    list.innerHTML = S.effects.length
      ? S.effects.map(function (e) {
          return "<li>" + esc(e.kind) + " · " + esc(e.shape) + " · raggio " +
            String(e.r).replace(".", ",") +
            (e.until ? " · scade alle " +
              new Date(e.until).toLocaleTimeString("it-IT",
                { hour: "2-digit", minute: "2-digit" }) : "") +
            ' <button type="button" class="btn small" data-b30-fx-del="' +
            esc(e.id) + '" aria-label="Rimuovi effetto ' + esc(e.kind) +
            '">Rimuovi</button></li>';
        }).join("")
      : '<li class="b30-hint">Nessun effetto attivo.</li>';
  }
  function syncPanelSelection() {
    var nameEl = $("#b30SelName"); if (!nameEl) return;
    var sel = selected();
    nameEl.textContent = sel ? sel.obj.name : "—";
    var lvl = sel ? getLevel(sel.kind, sel.obj.id) : 0;
    var out = $("#b30LevelVal");
    if (out) out.textContent = lvl > 0 ? "+" + lvl : String(lvl).replace("-", "−");
    var vis = $("#b30TokenVision");
    if (vis && sel) vis.value = S.visionByToken[keyOf(sel.kind, sel.obj.id)] || "auto";
  }
  function buildPanel() {
    panelBtn = document.createElement("button");
    panelBtn.type = "button"; panelBtn.className = "btn"; panelBtn.id = "b30OpenBtn";
    panelBtn.textContent = "Effetti e luci";
    panelBtn.title = "Effetti e luci: mappe, livelli, luci, effetti, temi, accessibilità (Alt+3)";
    panelBtn.setAttribute("aria-haspopup", "dialog");
    panelBtn.setAttribute("aria-expanded", "false");
    panelBtn.setAttribute("aria-controls", "b30Panel");
    var toolbar = $(".map-toolbar") || $(".topbar") || document.body;
    toolbar.appendChild(panelBtn);

    panel = document.createElement("section");
    panel.id = "b30Panel"; panel.hidden = true;
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-modal", "false");
    panel.setAttribute("aria-labelledby", "b30Title");
    panel.innerHTML =
      '<div class="b30-row" style="justify-content:space-between;margin-top:0">' +
        '<h2 id="b30Title">Effetti e luci</h2>' +
        '<button type="button" class="btn small" id="b30Close">Chiudi (Esc)</button></div>' +
      '<p class="b30-hint">Mappe generate, livelli delle pedine, luci e visione, ' +
        'animazioni, effetti magia, temi e accessibilità. Le preferenze restano ' +
        'su questo dispositivo, separate dalla campagna.</p>' +

      '<fieldset><legend>9 · Generatore mappe avanzato</legend>' +
        '<div class="b30-row"><label>Tipo <select id="b30GenKind">' +
          '<option value="dungeon">Dungeon (stanze e porte)</option>' +
          '<option value="citta">Città (edifici e piazza)</option>' +
          '<option value="natura">Natura (fiume e rovine)</option>' +
          '<option value="isola">Isola (mare, spiaggia e palme)</option></select></label>' +
        '<label>Dimensione <select id="b30GenSize">' +
          '<option value="piccola">Piccola</option><option value="media">Media</option>' +
          '<option value="grande">Grande</option></select></label></div>' +
        '<div class="b30-row"><label>Seme <input type="text" id="b30GenSeed" ' +
          'maxlength="40" placeholder="es. cripta-7 (vuoto = casuale)"></label></div>' +
        '<div class="b30-row"><button type="button" class="btn primary" id="b30GenBtn">Genera anteprima</button>' +
        '<button type="button" class="btn" id="b30GenApply" disabled>Applica come mappa</button>' +
        '<button type="button" class="btn" id="b30GenDownload" disabled>Scarica PNG</button></div>' +
        '<img id="b30Preview" alt="Anteprima della mappa generata">' +
        '<p class="b30-hint" id="b30GenInfo" role="status"></p></fieldset>' +

      '<fieldset><legend>10 · Livello pedina selezionata: <span id="b30SelName">—</span></legend>' +
        '<div class="b30-row" role="group" aria-label="Cambia livello della pedina selezionata">' +
        '<button type="button" class="btn" id="b30LevelDown" aria-label="Abbassa di un livello">− Livello</button>' +
        '<output id="b30LevelVal" aria-live="polite" style="font-weight:900;min-width:34px;text-align:center">0</output>' +
        '<button type="button" class="btn" id="b30LevelUp" aria-label="Alza di un livello">+ Livello</button>' +
        '<span class="b30-hint">−3 fossa · 0 terra · +5 tetto/torre</span></div>' +
        '<div class="b30-row"><label>Filtro livello <select id="b30LevelFilter">' +
          '<option value="tutti">Mostra tutte</option>' +
          '<option value="evidenzia">Evidenzia un livello</option>' +
          '<option value="solo">Solo un livello</option></select></label>' +
        '<label>Livello <input type="number" id="b30LevelFilterValue" min="-3" max="5" step="1" style="width:72px"></label></div>' +
        '<p class="b30-hint">Il badge «Liv» compare sulla pedina. È il piano discreto: ' +
        'l\'elevazione in metri resta quella della barra pedina.</p></fieldset>' +

      '<fieldset><legend>11 · Luci e visione</legend>' +
        '<div class="b30-row"><label>Overlay <select id="b30VisionMode">' +
          '<option value="spento">Spento</option><option value="torce">Torce e lanterne</option>' +
          '<option value="scurovisione">Scurovisione</option>' +
          '<option value="notte">Notte profonda</option></select></label>' +
        '<label>Buio <input type="range" id="b30VisionIntensity" min="25" max="92" step="1" ' +
          'aria-label="Intensità del buio"></label></div>' +
        '<div class="b30-row"><label>Visione pedina selezionata <select id="b30TokenVision">' +
          '<option value="auto">Automatica (luce 2.2 / torcia PG)</option>' +
          '<option value="torcia">Torcia</option><option value="scurovisione">Scurovisione</option>' +
          '<option value="nessuna">Nessuna</option></select></label></div>' +
        '<p class="b30-hint">Il buio copre la mappa del DM; le fonti aprono varchi ' +
        'luminosi che seguono pan, zoom e pedine. Non cambia la vista giocatori.</p></fieldset>' +

      '<fieldset><legend>12 · Animazioni pedine</legend>' +
        '<div class="b30-row">' +
        '<button type="button" class="btn" data-b30-anim="move">Movimento</button>' +
        '<button type="button" class="btn" data-b30-anim="attack">Attacco</button>' +
        '<button type="button" class="btn" data-b30-anim="hit">Colpita</button>' +
        '<button type="button" class="btn" data-b30-anim="fall">Caduta</button>' +
        '<button type="button" class="btn" data-b30-anim="rise">Si rialza</button></div>' +
        '<label><input type="checkbox" id="b30AutoAnim"> Automatiche (spostamenti, danni, cadute)</label>' +
        '<p class="b30-hint">Agiscono sulla pedina selezionata; con movimento ridotto restano ferme.</p></fieldset>' +

      '<fieldset><legend>13 · Effetti magie sulla mappa</legend>' +
        '<div class="b30-row"><label>Effetto <select id="b30FxKind">' +
          '<option value="fuoco">Fuoco</option><option value="fulmine">Fulmine</option>' +
          '<option value="gelo">Gelo</option></select></label>' +
        '<label>Area <select id="b30FxShape"><option value="cerchio">Cerchio</option>' +
          '<option value="cono">Cono</option><option value="linea">Linea</option></select></label></div>' +
        '<div class="b30-row"><label>Raggio (quadretti) <input type="number" id="b30FxR" ' +
          'min="0.5" max="12" step="0.5" value="3" style="width:76px"></label>' +
        '<label>Direzione <select id="b30FxDir">' +
          [0, 45, 90, 135, 180, 225, 270, 315].map(function (d) {
            return '<option value="' + d + '">' + d + '°</option>'; }).join("") +
          '</select></label>' +
        '<label>Durata (min, 0 = finché lo togli) <input type="number" id="b30FxMin" ' +
          'min="0" max="1440" step="1" value="10" style="width:76px"></label></div>' +
        '<div class="b30-row"><button type="button" class="btn primary" id="b30FxAtToken">Posa sulla pedina selezionata</button>' +
        '<button type="button" class="btn" id="b30FxPlace">Posa con un clic…</button>' +
        '<button type="button" class="btn" id="b30FxClear">Togli tutti</button></div>' +
        '<ul id="b30FxList" aria-label="Effetti attivi"></ul></fieldset>' +

      '<fieldset><legend>19 · Tema / skin</legend><div class="b30-row">' +
        '<label>Tema <select id="b30Skin">' +
          '<option value="nessuno">Originale (Impostazioni)</option>' +
          '<option value="braciere">Braciere</option><option value="ghiaccio">Ghiaccio</option>' +
          '<option value="arcano">Arcano</option><option value="pergamena">Pergamena</option>' +
          '<option value="oled">OLED nero</option></select></label></div>' +
        '<p class="b30-hint"><span class="b30-swatch" style="background:#e8712a"></span>Braciere · ' +
        '<span class="b30-swatch" style="background:#38b6d9"></span>Ghiaccio · ' +
        '<span class="b30-swatch" style="background:#9a6bff"></span>Arcano · ' +
        '<span class="b30-swatch" style="background:#f3e6c8"></span>Pergamena · ' +
        '<span class="b30-swatch" style="background:#000"></span>OLED. ' +
        '«Originale» rimette il tema scelto in Impostazioni.</p></fieldset>' +

      '<fieldset><legend>20 · Accessibilità</legend>' +
        '<label><input type="checkbox" id="b30A11yFocus"> Focus tastiera ben visibile</label>' +
        '<label><input type="checkbox" id="b30A11yContrast"> Contrasto rafforzato</label>' +
        '<label><input type="checkbox" id="b30A11yMotion"> Riduci movimento e animazioni</label>' +
        '<p class="b30-hint">Gli annunci per screen reader (aria-live) sono sempre attivi ' +
        'per mappe, livelli, effetti e cadute.</p>' +
        '<h3 style="margin:10px 0 4px;font-size:14px">Scorciatoie</h3><ul>' +
        '<li><kbd>Alt</kbd>+<kbd>3</kbd> apri/chiudi questo pannello · <kbd>Esc</kbd> chiudi</li>' +
        '<li><kbd>Alt</kbd>+<kbd>L</kbd> livello +1 · <kbd>Alt</kbd>+<kbd>Maiusc</kbd>+<kbd>L</kbd> livello −1</li>' +
        '<li><kbd>Alt</kbd>+<kbd>V</kbd> cambia overlay visione · <kbd>Alt</kbd>+<kbd>E</kbd> effetto fuoco sulla pedina</li>' +
        '<li><kbd>Alt</kbd>+<kbd>T</kbd> cambia tema a rotazione</li>' +
        '<li><kbd>1</kbd>–<kbd>9</kbd>, <kbd>0</kbd> sezioni · <kbd>Ctrl/Cmd</kbd>+<kbd>K</kbd> ricerca globale · <kbd>?</kbd> aiuto scorciatoie</li>' +
        '<li><kbd>D</kbd> tira 1d20 e <kbd>Spazio</kbd> ripeti tiro (solo nella sezione Dadi) · <kbd>V</kbd> muovi · <kbd>R</kbd> righello · <kbd>N</kbd> nebbia · <kbd>G</kbd> sagome</li>' +
        '</ul></fieldset>';
    document.body.appendChild(panel);
    wirePanel();
    syncPanelFromState();
  }
  function syncPanelFromState() {
    $("#b30GenKind").value = S.gen.kind;
    $("#b30GenSize").value = S.gen.size;
    $("#b30GenSeed").value = S.gen.seed;
    $("#b30LevelFilter").value = S.levelFilter;
    $("#b30LevelFilterValue").value = S.levelFilterValue;
    $("#b30VisionMode").value = S.vision;
    $("#b30VisionIntensity").value = S.visionIntensity;
    $("#b30AutoAnim").checked = S.autoAnim;
    $("#b30Skin").value = S.skin;
    $("#b30A11yFocus").checked = S.a11y.focus;
    $("#b30A11yContrast").checked = S.a11y.contrast;
    $("#b30A11yMotion").checked = S.a11y.reduceMotion;
    syncPanelSelection(); syncFxList();
  }
  function openPanel() {
    if (!panel) buildPanel();
    lastFocus = document.activeElement;
    panel.hidden = false;
    panelBtn.setAttribute("aria-expanded", "true");
    syncPanelFromState();
    $("#b30Close").focus();
    announce("Pannello Braciere 3.0 aperto.");
  }
  function closePanel() {
    if (!panel || panel.hidden) return;
    panel.hidden = true;
    panelBtn.setAttribute("aria-expanded", "false");
    if (lastFocus && lastFocus.focus) lastFocus.focus();
    else panelBtn.focus();
  }
  function wirePanel() {
    panelBtn.addEventListener("click", function () {
      if (panel.hidden) openPanel(); else closePanel();
    });
    $("#b30Close").addEventListener("click", closePanel);
    $("#b30GenBtn").addEventListener("click", function () {
      var seed = $("#b30GenSeed").value.trim();
      if (!seed) {
        seed = "seme-" + Math.floor(Math.random() * 1e6);
        $("#b30GenSeed").value = seed;
      }
      S.gen = { kind: $("#b30GenKind").value, size: $("#b30GenSize").value, seed: seed };
      persist();
      var gen = generateMap(S.gen.kind, seed, S.gen.size);
      var img = $("#b30Preview");
      img.src = gen.dataUrl; img.style.display = "block";
      $("#b30GenApply").disabled = false;
      $("#b30GenDownload").disabled = false;
      var m = gen.model;
      $("#b30GenInfo").textContent = "«" + m.name + "» · " + m.w + "×" + m.h + " · " +
        (m.rooms.length ? m.rooms.length + " stanze · " : "") +
        (m.buildings.length ? m.buildings.length + " edifici · " : "") +
        m.doors.length + " porte · seme «" + seed + "» (stesso seme = stessa mappa).";
      announce("Anteprima mappa generata: " + m.name + ".");
    });
    $("#b30GenApply").addEventListener("click", function () { applyGeneratedMap(); });
    $("#b30GenDownload").addEventListener("click", function () {
      if (!lastGenerated) return;
      var a = document.createElement("a");
      a.href = lastGenerated.dataUrl;
      a.download = "braciere-mappa-" + lastGenerated.model.kind + "-" +
        lastGenerated.model.seedText + ".jpg";
      document.body.appendChild(a); a.click(); a.remove();
    });
    var stepLevel = function (d) {
      var sel = selected(); if (!sel) return;
      setLevel(sel.kind, sel.obj.id, getLevel(sel.kind, sel.obj.id) + d);
    };
    $("#b30LevelUp").addEventListener("click", function () { stepLevel(1); });
    $("#b30LevelDown").addEventListener("click", function () { stepLevel(-1); });
    $("#b30LevelFilter").addEventListener("change", function () {
      S.levelFilter = this.value; persist(); decorateTokens();
      announce("Filtro livello: " + this.options[this.selectedIndex].text + ".");
    });
    $("#b30LevelFilterValue").addEventListener("change", function () {
      S.levelFilterValue = Math.round(clamp(this.value, -3, 5));
      this.value = S.levelFilterValue; persist(); decorateTokens();
    });
    $("#b30VisionMode").addEventListener("change", function () {
      S.vision = this.value; persist(); drawVision(); kickLoop();
      announce("Overlay visione: " + this.options[this.selectedIndex].text + ".");
    });
    $("#b30VisionIntensity").addEventListener("input", function () {
      S.visionIntensity = clamp(this.value, 25, 92); persist(); drawVision();
    });
    $("#b30TokenVision").addEventListener("change", function () {
      var sel = selected(); if (!sel) return;
      if (this.value === "auto") delete S.visionByToken[keyOf(sel.kind, sel.obj.id)];
      else S.visionByToken[keyOf(sel.kind, sel.obj.id)] = this.value;
      persist(); drawVision();
      announce("Visione di " + sel.obj.name + ": " +
        this.options[this.selectedIndex].text + ".");
    });
    panel.querySelectorAll("[data-b30-anim]").forEach(function (b) {
      b.addEventListener("click", function () {
        var sel = selected(); if (!sel) return;
        if (motionReduced()) { announce("Movimento ridotto attivo: animazione non riprodotta."); return; }
        playTokenAnimation(sel.kind, sel.obj.id, b.getAttribute("data-b30-anim"));
      });
    });
    $("#b30AutoAnim").addEventListener("change", function () {
      S.autoAnim = this.checked; persist(); kickLoop();
    });
    $("#b30FxAtToken").addEventListener("click", function () { addEffect(fxOptions()); kickLoop(); });
    $("#b30FxPlace").addEventListener("click", function () {
      armPlaceEffect(fxOptions()); closePanel();
    });
    $("#b30FxClear").addEventListener("click", clearEffects);
    $("#b30FxList").addEventListener("click", function (ev) {
      var b = ev.target.closest && ev.target.closest("[data-b30-fx-del]");
      if (b) removeEffect(b.getAttribute("data-b30-fx-del"));
    });
    $("#b30Skin").addEventListener("change", function () { applySkin(this.value); });
    $("#b30A11yFocus").addEventListener("change", function () {
      S.a11y.focus = this.checked; applyA11y();
    });
    $("#b30A11yContrast").addEventListener("change", function () {
      S.a11y.contrast = this.checked; applyA11y();
      announce("Contrasto rafforzato " + (this.checked ? "attivo" : "spento") + ".");
    });
    $("#b30A11yMotion").addEventListener("change", function () {
      S.a11y.reduceMotion = this.checked; applyA11y();
      announce("Riduzione movimento " + (this.checked ? "attiva" : "spenta") + ".");
    });
  }

  /* scorciatoie Alt+… (le lettere semplici sono già del core) */
  document.addEventListener("keydown", function (ev) {
    if (ev.key === "Escape") {
      if (placingFx) { placingFx = null; var vp = $("#mapViewport"); if (vp) vp.style.cursor = ""; }
      if (panel && !panel.hidden) closePanel();
      return;
    }
    if (!ev.altKey || ev.ctrlKey || ev.metaKey) return;
    var tag = (ev.target && ev.target.tagName) || "";
    if (/INPUT|TEXTAREA|SELECT/.test(tag) || (ev.target && ev.target.isContentEditable)) return;
    var k = String(ev.key || "").toLowerCase();
    if (k === "3") { ev.preventDefault(); if (!panel || panel.hidden) openPanel(); else closePanel(); }
    else if (k === "l") {
      ev.preventDefault();
      var sel = selected(); if (!sel) return;
      setLevel(sel.kind, sel.obj.id,
        getLevel(sel.kind, sel.obj.id) + (ev.shiftKey ? -1 : 1));
    } else if (k === "v") {
      ev.preventDefault();
      var idx = VISION_MODES.indexOf(S.vision);
      S.vision = VISION_MODES[(idx + 1) % VISION_MODES.length];
      persist(); drawVision(); kickLoop();
      var selV = $("#b30VisionMode"); if (selV) selV.value = S.vision;
      announce("Overlay visione: " + S.vision + ".");
    } else if (k === "e") {
      ev.preventDefault(); addEffect({ kind: "fuoco", shape: "cerchio", r: 3, minutes: 10 }); kickLoop();
    } else if (k === "t") {
      ev.preventDefault();
      var si = SKINS.indexOf(S.skin);
      applySkin(SKINS[(si + 1) % SKINS.length]);
    }
  });

  /* le pedine vengono ricreate a ogni renderTokens: osserva e ridecora */
  var tokenObserver = null;
  function watchTokenLayer() {
    var layer = $("#tokenLayer");
    if (!layer || tokenObserver) return;
    tokenObserver = new MutationObserver(function () {
      if (!decorating) { decorateTokens(); syncPanelSelection(); kickLoop(); }
    });
    tokenObserver.observe(layer, { childList: true });
  }

  /* ---------------- 4.2: preset rapidi nella barra mappa ---------------- */
  var presetBtn = null, presetPop = null;
  function presetPosition() {
    if (!presetBtn || !presetPop) return;
    var r = presetBtn.getBoundingClientRect();
    var w = Math.min(360, window.innerWidth - 16);
    presetPop.style.left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8)) + "px";
    presetPop.style.top = Math.min(window.innerHeight - 80, r.bottom + 6) + "px";
  }
  function closePresetPop() {
    if (!presetPop) return;
    presetPop.hidden = true;
    if (presetBtn) presetBtn.setAttribute("aria-expanded", "false");
  }
  function openPresetPop() {
    if (!presetPop || !presetBtn) return;
    presetPop.hidden = false;
    presetBtn.setAttribute("aria-expanded", "true");
    presetPosition();
  }
  function buildPresetUi() {
    if (global.__BRACIERE_PLAYER_MODE__) return;
    var toolbar = $(".map-toolbar");
    if (!toolbar || $("#mapPresetBtn")) return;
    presetBtn = document.createElement("button");
    presetBtn.type = "button";
    presetBtn.id = "mapPresetBtn";
    presetBtn.className = "btn";
    presetBtn.textContent = "Preset mappe";
    presetBtn.title = "Genera una mappa pronta: dungeon, dungeon a piani con scale, isola, città, natura";
    presetBtn.setAttribute("aria-haspopup", "dialog");
    presetBtn.setAttribute("aria-expanded", "false");
    presetBtn.addEventListener("click", function (ev) {
      ev.stopPropagation();
      if (presetPop && !presetPop.hidden) closePresetPop(); else openPresetPop();
    });
    var anchor = $("#quickMapSelect");
    var anchorWrap = anchor && anchor.closest(".quick-map-ctl");
    toolbar.insertBefore(presetBtn, anchorWrap || $("#gridToggle") || null);
    presetPop = document.createElement("section");
    presetPop.id = "mapPresetPop";
    presetPop.className = "map-preset-pop";
    presetPop.hidden = true;
    presetPop.setAttribute("role", "dialog");
    presetPop.setAttribute("aria-label", "Preset mappe");
    presetPop.innerHTML =
      '<div class="map-preset-head"><b>Preset mappe</b>' +
        '<button type="button" class="map-preset-close" id="mapPresetClose" ' +
        'aria-label="Chiudi preset mappe">×</button></div>' +
      '<p class="map-preset-hint">Una mappa pronta viene aggiunta alla libreria ' +
        'e aperta: la mappa attuale resta al sicuro nella libreria.</p>' +
      '<div class="map-preset-row"><label>Dimensione' +
        '<select id="mapPresetSize"><option value="piccola">Piccola</option>' +
        '<option value="media" selected>Media</option>' +
        '<option value="grande">Grande</option></select></label></div>' +
      '<div class="map-preset-grid">' +
        '<button type="button" data-map-preset="dungeon"><b>Dungeon</b>' +
          '<small>Stanze, corridoi e porte</small></button>' +
        '<button type="button" data-map-preset="isola"><b>Isola</b>' +
          '<small>Mare, spiaggia, palme e capanne</small></button>' +
        '<button type="button" data-map-preset="citta"><b>Città</b>' +
          '<small>Strade, edifici e piazza</small></button>' +
        '<button type="button" data-map-preset="natura"><b>Natura</b>' +
          '<small>Fiume, sentieri e rovine</small></button>' +
      '</div>' +
      '<div class="map-preset-row">' +
        '<label>Piani collegati da scale' +
          '<select id="mapPresetFloors"><option value="2">2 piani</option>' +
          '<option value="3" selected>3 piani</option>' +
          '<option value="4">4 piani</option></select></label>' +
        '<button type="button" class="btn primary" data-map-preset="piani">' +
          'Dungeon a piani</button></div>' +
      '<p class="map-preset-status" id="mapPresetStatus" role="status"></p>';
    document.body.appendChild(presetPop);
    presetPop.addEventListener("click", function (ev) { ev.stopPropagation(); });
    $("#mapPresetClose", presetPop).addEventListener("click", closePresetPop);
    presetPop.addEventListener("click", function (ev) {
      var b = ev.target.closest && ev.target.closest("[data-map-preset]");
      if (!b) return;
      var kind = b.getAttribute("data-map-preset");
      var sizeSel = $("#mapPresetSize", presetPop);
      var size = sizeSel ? sizeSel.value : "media";
      var status = $("#mapPresetStatus", presetPop);
      b.disabled = true;
      try {
        if (kind === "piani") {
          var fl = +($("#mapPresetFloors", presetPop).value || 3);
          var res = addFloorsToLibrary(size, fl);
          if (status) status.textContent = res
            ? "Creati " + res.length + " piani collegati con scale."
            : "Creazione non riuscita.";
        } else {
          var res2 = addPresetToLibrary(kind, size);
          if (status) status.textContent = res2
            ? "«" + res2.name + "» aggiunta alla libreria."
            : "Creazione non riuscita.";
        }
      } catch (err) {
        if (status) status.textContent = "Errore: " + (err && err.message || err);
      }
      b.disabled = false;
      closePresetPop();
    });
    document.addEventListener("click", function (ev) {
      if (presetPop && !presetPop.hidden &&
          !presetPop.contains(ev.target) && ev.target !== presetBtn)
        closePresetPop();
    });
    document.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape" && presetPop && !presetPop.hidden) closePresetPop();
    });
    window.addEventListener("resize", function () {
      if (presetPop && !presetPop.hidden) presetPosition();
    });
  }

  /* ---------------- avvio ---------------- */
  function init() {
    applySkin(S.skin, true);
    applyA11y();
    buildPanel();
    buildPresetUi();
    ensureOverlays();
    watchTokenLayer();
    decorateTokens();
    renderEffects();
    drawVision();
    kickLoop();
    global.addEventListener("resize", function () { refreshOverlays(); });
    /* il core può finire di avviarsi dopo di noi: riprova una volta */
    setTimeout(function () {
      ensureOverlays(); watchTokenLayer(); decorateTokens(); refreshOverlays(true);
    }, 600);
  }
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", init);
  else init();

  global.__braciere30B = {
    version: "3.0-slice-b", LS_KEY: LS_KEY,
    buildMapModel: buildMapModel, generateMap: generateMap,
    applyGeneratedMap: applyGeneratedMap,
    addPresetToLibrary: addPresetToLibrary,
    addFloorsToLibrary: addFloorsToLibrary,
    generateFloors: function (seedText, sizeKey, floors) {
      var base = String(seedText || "piani").trim();
      floors = clamp(Math.round(floors || 3), 2, 4);
      var out = [];
      for (var i = 0; i < floors; i++)
        out.push(buildMapModel("dungeon", base + "-piano-" + (i + 1), sizeKey || "media"));
      return out;
    },
    getLevel: getLevel, setLevel: setLevel,
    setVision: function (mode) {
      S.vision = VISION_MODES.indexOf(mode) >= 0 ? mode : "spento";
      persist(); drawVision(); kickLoop(); return S.vision;
    },
    playTokenAnimation: playTokenAnimation,
    addEffect: function (fx) { var e = addEffect(fx); kickLoop(); return e; },
    removeEffect: removeEffect, clearEffects: clearEffects,
    setSkin: applySkin, announce: announce,
    openPanel: openPanel, closePanel: closePanel,
    refresh: function () { refreshOverlays(true); kickLoop(); },
    state: function () { return JSON.parse(JSON.stringify(S)); }
  };
})(typeof window !== "undefined" ? window : globalThis);

