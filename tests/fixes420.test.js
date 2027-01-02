/* Regressioni 4.2.0: sorgenti modulari, orologio, barra campagna,
   dadi/agitazione, controlli 3D, preset mappa, pagina Sessione e APK
   Sessioni. */
"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const readDir = (d) => fs.readdirSync(path.join(ROOT, d))
  .filter((f) => f.endsWith(".js")).sort()
  .map((f) => read(path.join(d, f))).join("\n");
const exists = (p) => fs.existsSync(path.join(ROOT, p));
const state = require("../modules/state.js");
const sync = require("../modules/sync.js");
const mapgen = require("../src/js/mapgen-levels.js");
const SP = require("../src/session/js/protocol.js");
const html = read("dist/braciere.html");
const version = JSON.parse(read("src-tauri/tauri.conf.json")).version;

test("4.2.0: sorgenti modulari ricomposti e pagina Sessione pubblicata", () => {
  assert.equal(version, "5.0.0");
  assert.ok(exists("tools/build.js"));
  assert.ok(exists("src/index.template.html"));
  assert.ok(exists("src/session/index.html"));
  assert.ok(exists("docs/sessione/index.html"));
  assert.equal(read("docs/sessione/js/protocol.js"), read("src/session/js/protocol.js"));
  assert.equal(read("docs/sessione/js/app.js"), read("src/session/js/app.js"));
  assert.equal(read("docs/sessione/js/map.js"), read("src/session/js/map.js"));
  assert.equal(read("docs/sessione/js/net.js"), read("src/session/js/net.js"));
  assert.equal(read("docs/sessione/peerjs.min.js"), read("src/session/peerjs.min.js"));
  assert.equal(read("docs/sessione/js/session-core.js"), read("src/shared/session-core.js"));
  assert.ok(read("docs/sessione/index.html").includes('src="js/session-core.js"'));
  assert.match(read("src/session/sw.js"), /var VERSION = "5.0.0";/);
  assert.match(read("docs/sessione/sw.js"), /var VERSION = "5.0.0";/);
  assert.ok(read("docs/sessione/index.html").includes('src="js/app.js"'));
  assert.ok(read("docs/sessione/index.html").includes('href="styles.css"'));
  assert.ok(!read("docs/sessione/index.html").includes("braciere.html"));
});

test("nucleo sessione condiviso: nessuna duplicazione di peer-id/ICE", () => {
  const core = require("../src/shared/session-core.js");
  const sp = require("../src/session/js/protocol.js");
  const main = readDir("src/js/session");
  const sessionProto = read("src/session/js/protocol.js");
  const shared = read("src/shared/session-core.js");
  assert.ok(shared.includes("0xdeadbeef"));
  assert.ok(!main.includes("0xdeadbeef"), "peer-id duplicato in app-session");
  assert.ok(!sessionProto.includes("0xdeadbeef"), "peer-id duplicato in protocol");
  assert.ok(main.includes("BraciereSessionCore.PROTO"));
  assert.ok(main.includes("BraciereSessionCore.peerOptions"));
  assert.equal(core.formatCode("ABCDEFGHJK"), "ABCDE-FGHJK");
  assert.equal(core.codeValid("ABCDEFGHJK"), true);
  assert.equal(core.parseCodeFromText("https://x/sessione/#join=ABCDE-FGHJK"), "ABCDEFGHJK");
  /* 5.0 diretto zero-config: una voce con 3 URL STUN (solo
     scoperta indirizzi), nessun TURN/relay in lista. */
  const baseIce = core.baseIceServers();
  const baseUrls = baseIce.flatMap((s) =>
    Array.isArray(s.urls) ? s.urls : [s.urls]);
  assert.ok(Array.isArray(baseIce) && baseUrls.length >= 3);
  assert.ok(baseUrls.every((u) => u.startsWith("stun:")),
    "base ICE solo STUN: " + baseUrls.join(","));
  assert.equal(core.hasTurnUrl(baseIce), false);
  return Promise.all([core.peerId("ABCDEFGHJK"), sp.peerId("ABCDEFGHJK")]).then(([a, b]) => {
    assert.equal(a, b);
  });
});

test("orologio 4.2: spostabile, comprimibile, richiudibile, staccabile, scorrevole", () => {
  const f = read("src/js/slice-f-misc.js");
  for (const n of [
    "braciere-orologio-ui-v1", "wireClockDrag", "clampClockWidget",
    "applyClockWidgetUi", "f30ClockCollapse", "f30ClockDetach",
    "f30ClockClose", "f30ClockAuto", "f30ClockShowBtn",
    "setClockAuto", "advanceWorldClock(1)", "f30-clock-head"
  ]) assert.ok(f.includes(n), "slice-f: manca " + n);
  for (const n of ["f30ClockDetach", "f30ClockAuto", "f30ClockShowBtn",
    "wireClockDrag", "braciere-orologio-ui-v1"]) assert.ok(html.includes(n), "dist: manca " + n);
  // posizione/compressione sincronizzata tra finestre (storage + relay Tauri)
  assert.ok(f.includes('G.addEventListener("storage", function (e)'));
  const rs = read("src-tauri/src/lib.rs");
  assert.ok(rs.includes('"braciere-orologio-ui-v1"'));
  assert.ok(rs.includes("const RELAY_STORAGE_KEYS: [&str; 11]"));
  assert.ok(html.includes('G.addEventListener("storage", function (e)'));
});

test("barra campagna visibile solo nella scheda Campagne", () => {
  const f = read("src/js/slice-f-misc.js");
  assert.ok(f.includes("html:not(.f30-campagne-open) #v22CampaignBar"));
  assert.ok(f.includes("html:not(.f30-campagne-open) #v22RecentsPanel"));
  assert.ok(f.includes("html:not(.f30-campagne-open) #campaignChip"));
  assert.ok(f.includes("f30-campagne-open"));
  assert.ok(html.includes("html:not(.f30-campagne-open) #v22CampaignBar"));
});

test("personalizzazione nuovo eroe: griglia e azioni allineate", () => {
  const f = read("src/js/slice-f-misc.js");
  assert.ok(f.includes("#guidedCreateCard .id-grid2"));
  assert.ok(f.includes("#guidedCreateCard .attack-actions{justify-content:flex-end"));
  assert.ok(f.includes("@media(max-width:560px){#guidedCreateCard .id-grid2"));
  assert.ok(html.includes("#guidedCreateCard .id-grid2"));
});

test("dadi: agitazione robusta, sincronizzata con impostazioni e dado preparato", () => {
  const sheets = readDir("src/js/sheets");
  assert.ok(sheets.includes("SHAKE_THRESHOLD = 10.5"));
  assert.ok(sheets.includes("SHAKE_COOLDOWN_MS = 1200"));
  assert.ok(sheets.includes("window.removeEventListener(\"devicemotion\", onDeviceMotion)"));
  assert.ok(sheets.includes("window.addEventListener(\"devicemotion\", onDeviceMotion"));
  assert.ok(sheets.includes("function syncShakeBtn"));
  assert.ok(sheets.includes("__bracierePreparedFormula"));
  assert.ok(sheets.includes("__braciereLaunchPrepared"));
  const settings = read("src/js/settings-factions.js");
  assert.ok(settings.includes("setShake(want, true)"));
  assert.ok(html.includes("SHAKE_THRESHOLD = 10.5"));
});

test("mappa 3D: orbita/pan/zoom/click pedina/scala e aiuto aggiornato", () => {
  const m = read("src/js/map3d.js");
  for (const n of [
    "function zoomCamera", "function startOrbit(e, pan)",
    "pointerIntent", "pendingStairs",
    "__braciereUseStairs", "clampTokenPos",
    "Sinistro: seleziona e trascina pedine", "Destro trascinato: ruota"
  ]) assert.ok(m.includes(n), "map3d: manca " + n);
  assert.ok(!m.includes('if (s.audience === "surf") s.dirty = true;'));
  assert.ok(m.includes("Mappa 3D interattiva. Sinistro: seleziona"));
  assert.ok(html.includes("Mappa 3D interattiva. Sinistro: seleziona"));
});

test("preset mappa: isola, dungeon a piani e scale collegate", () => {
  const mi = mapgen.buildMapModel("isola", "seme-test", "media");
  assert.equal(mi.kind, "isola");
  assert.ok(mi.island && mi.island.rx > 0 && mi.island.ry > 0);
  assert.ok(Array.isArray(mi.path) && mi.path.length > 0);
  assert.ok(Array.isArray(mi.path[0]) && mi.path[0].length >= 2);
  assert.ok(mi.trees.length > 0 && mi.entrance);
  const again = mapgen.buildMapModel("isola", "seme-test", "media");
  assert.deepEqual(mi, again, "stesso seme = stessa mappa");
  const dg = mapgen.buildMapModel("dungeon", "piano-1", "media");
  assert.ok(dg.rooms.length > 0 && dg.doors.length > 0);
  const src = read("src/js/mapgen-levels.js");
  for (const n of ["addPresetToLibrary", "addFloorsToLibrary", "data-map-preset",
    "mapPresetBtn", "mapPresetPop", "buildPreset", "entryFromPreset"])
    assert.ok(src.includes(n), "mapgen: manca " + n);
  assert.ok(html.includes("mapPresetBtn") && html.includes("Dungeon a piani"));
});

test("scale e tokenPositions sopravvivono a sanificazione e mappe", () => {
  const d = state.sanitizeDrawing({ objects: [
    { id: "s1", type: "oggetto", kind: "scala", x: 100, y: 200,
      link: { mapId: "m2", x: 333, y: 444, label: "Scendi al Piano 2" } },
    { id: "s2", type: "oggetto", kind: "scala", x: 1, y: 2,
      link: { mapId: "<script>", x: 1, y: 2 } }
  ] });
  assert.equal(d.objects[0].kind, "scala");
  assert.deepEqual(d.objects[0].link,
    { mapId: "m2", x: 333, y: 444, label: "Scendi al Piano 2" });
  assert.equal(d.objects[1].link, undefined);
  const e = state.sanitizeMapEntry({
    id: "m1", name: "Piano 1",
    map: { type: "blank", w: 800, h: 600 },
    tokenPositions: { c1: { x: 10, y: 20 }, bad: { x: "no", y: 1 } }
  });
  assert.deepEqual(e.tokenPositions, { c1: { x: 10, y: 20 } });
  const ses = readDir("src/js/session");
  assert.ok(ses.includes("window.__braciereUseStairs"));
  assert.ok(ses.includes("entry.tokenPositions"));
});

test("Sessione: protocollo, peer id, snapshot e link", () => {
  const code = "ABCDEFGHJK";
  return Promise.all([SP.peerId(code), sync.sessionPeerId(code)]).then(([a, b]) => {
    assert.equal(a, b);
    assert.match(a, /^braciere2-[0-9a-f]{40}$/);
  });
});

test("Sessione: snapshots sanificato, template, nebbia, segni e orologio", () => {
  const raw = {
    campaignName: "Test <b>",
    map: { type: "image", name: "Mappa", w: 1200, h: 900, image: "javascript:alert(1)" },
    tokens: [
      { id: "c1", name: "Eroe", x: 100, y: 120, hpPct: 50, rot: -30 },
      { id: "c2", name: "Nascosto", visible: false, x: 1, y: 1 }
    ],
    drawing: { objects: [
      { id: "o1", type: "oggetto", kind: "scala", x: 50, y: 60, size: 62 },
      { id: "o2", type: "oggetto", kind: "trappola", x: 10, y: 10 }
    ] },
    fog: { mode: "fog", ops: [{ i: 0, op: "reveal", shape: { type: "rect", x: 1, y: 2, w: 30, h: 40 } }] },
    templates: [{ id: "t1", kind: "cono", x: 100, y: 100, size: 6, angle: -30 }],
    grid: { on: true, size: 50 },
    history: [{ total: 15, label: "Attacco", formula: "1d20+5", name: "Eroe" }],
    you: { charId: "c1", name: "Eroe", canMove: true, sheet: {
      name: "Eroe", hp: 12, hpMax: 20, stats: { FOR: 16, DES: 12 },
      conditions: ["Prono"], gold: 5,
      inventory: [{ name: "Spada", qty: 1 }],
      spells: [{ name: "Dardo", level: 0, formula: "1d10" }],
      spellSlots: [{ max: 2, used: 1 }]
    } },
    sliceF: { clock: { day: 3, minutes: 545 },
      calendar: { months: [{ name: "Gennaio", days: 30 }], startYear: 100,
        era: "d.R.", weekdays: ["Lun"], weekdayOffset: 0 } }
  };
  const s = SP.sanitizeSnapshot(raw);
  assert.ok(s);
  assert.equal(s.tokens.length, 1);
  assert.equal(s.tokens[0].rot, 330);
  assert.equal(s.map.image, "");
  assert.equal(s.drawing.objects.length, 1);
  assert.equal(s.drawing.objects[0].kind, "scala");
  assert.equal(s.fog.ops.length, 1);
  assert.equal(s.templates[0].size, 6);
  assert.equal(s.templates[0].angle, 330);
  assert.equal(s.you.sheet.stats.FOR, 16);
  assert.equal(s.you.canMove, true);
  assert.equal(s.you.sheet.spellSlots[0].max, 2);
  assert.equal(SP.formatClock(s.sliceF.clock, s.sliceF.calendar),
    "3 Gennaio 100 d.R. · 09:05 · mattina");
  assert.equal(SP.parseCodeFromText("https://x/sessione/#join=ABCDE-FGHJK"), "ABCDEFGHJK");
  assert.equal(SP.parseCodeFromText("ABCDE-FGHJK"), "ABCDEFGHJK");
  assert.deepEqual(SP.validateMark("ping", [{ x: 10.4, y: 20.6 }], 1200, 900),
    [{ x: 10, y: 21 }]);
  assert.equal(SP.validateMark("ping", [{ x: 9999, y: 1 }], 1200, 900), null);
  const fog = SP.cleanFog({ mode: "fog", ops: [
    { i: 0, op: "reveal", shape: { type: "rect", x: 1, y: 2, w: 3, h: 4 } },
    { i: 1, op: "nope", shape: { type: "circle", x: 1, y: 1, r: 5 } }
  ] });
  assert.equal(fog.ops.length, 1);
});

test("link invito e documentazione puntano alla pagina Sessione", () => {
  const g = read("src/js/slice-g-invite.js");
  assert.ok(g.includes('var INVITE_BASE = "https://roblixpew.github.io/braciere/sessione/#join=";'));
  assert.ok(html.includes("https://roblixpew.github.io/braciere/sessione/#join="));
  assert.ok(read("README.md").includes("https://roblixpew.github.io/braciere/sessione/"));
  assert.ok(read("docs/guida/guida-rapida-it.md").includes("braciere/sessione/"));
});

test("APK Sessioni: app dedicata solo giocatori e workflow unico", () => {
  const cfg = JSON.parse(read("apps/android-player/src-tauri/tauri.conf.json"));
  const base = JSON.parse(read("src-tauri/tauri.conf.json"));
  assert.equal(cfg.productName, "Braciere Sessioni");
  assert.equal(cfg.identifier, "io.github.roblixpew.braciere.sessioni");
  assert.notEqual(cfg.identifier, base.identifier);
  assert.equal(cfg.version, version);
  const wf = read(".github/workflows/android-player.yml");
  assert.ok(wf.includes("apps/android-player"));
  assert.ok(wf.includes("Braciere_Sessioni_${APP_VERSION}_android-arm64"));
  assert.ok(!/Braciere_Sessioni_4\.\d+\.\d+_android/.test(wf));
  assert.ok(read(".github/workflows/build.yml").includes("node tools/build.js"));
  assert.ok(read("docs/apk-android-it.md").includes(`Braciere_Sessioni_${version}_android-arm64.apk`));
});

test("service worker: main non intercetta né sovrascrive /sessione/", () => {
  const sw = read("docs/sw.js");
  assert.ok(sw.includes('url.pathname.indexOf(scopePath + "sessione/") === 0'));
  assert.ok(sw.includes('url.pathname === scopePath || url.pathname === scopePath + "index.html"'));
  const ssw = read("docs/sessione/sw.js");
  const shell = ssw.match(/var SHELL\s*=\s*\[([\s\S]*?)\];/);
  assert.ok(shell, "SHELL sessione mancante");
  for (const m of shell[1].matchAll(/"\.\/([^"]*)"/g)) {
    const rel = m[1] === "" ? "index.html" : m[1];
    assert.ok(exists(path.join("docs/sessione", rel)), "asset sessione mancante: " + rel);
  }
});

test("Sessione: pannello dadi animato del DM", () => {
  const idx = read("src/session/index.html");
  const a = read("src/session/js/app.js");
  const css = read("src/session/styles.css");
  assert.ok(idx.includes('id="dmDiceTray"') && idx.includes('id="dmDiceStage"'));
  assert.ok(a.includes("function showDmDice"));
  assert.ok(a.includes('data.phase === "start"'));
  assert.ok(a.includes('data.phase === "frame"'));
  assert.ok(a.includes('data.phase === "done"'));
  assert.ok(a.includes("showDmDice(data)"));
  assert.ok(css.includes(".dm-dice-tray") && css.includes(".dm-die"));
});

test("screenshot reali e manifest PWA coerenti", () => {
  const manifest = JSON.parse(read("docs/manifest.webmanifest"));
  assert.ok(Array.isArray(manifest.screenshots) && manifest.screenshots.length >= 3);
  for (const sc of manifest.screenshots)
    assert.ok(exists(path.join("docs", sc.src)), "screenshot mancante: " + sc.src);
  for (const p of ["01-mappa-dm.png", "02-dadi-3d.png", "03-scheda-personaggio.png",
    "04-sessione-qr.png", "05-giocatore-telefono.png", "06-mostri-magie.png",
    "08-editor-mappa.png", "09-guida-dm.png"]) {
    assert.ok(exists(path.join("docs/screenshot", p)), "file screenshot mancante: " + p);
  }
  assert.ok(read("README.md").includes("docs/screenshot/01-mappa-dm.png"));
  assert.ok(!read("README.md").includes("Nessuno screenshot dell'app"));
});

test("Sessione: gestori realtime senza doppioni e fog sanificata", () => {
  const a = read("src/session/js/app.js");
  const m = read("src/session/js/map.js");
  assert.ok(a.includes('case "rt-map":\n        mapView.applyRtMap(data);'));
  assert.ok(a.includes('case "rt-fog":\n        mapView.applyRtFog(data);'));
  assert.ok(!a.includes("state.snapshot.fog.ops.push"));
  assert.ok(m.includes("P.cleanFog({ mode: \"fog\", ops: data && data.ops })"));
  assert.ok(m.includes("c.beginPath();\n      if (s.type === \"rect\")"));
  assert.ok(m.includes("snapshot = snap;\n      renderTokensDom();"));
  assert.ok(m.includes('scope === "from"'));
  assert.ok(a.includes('scope: "mine"'));
  assert.ok(a.includes('name: P.cleanText(name, 80)'));
  assert.ok(a.includes('$$("[data-mark-tool]").forEach'));
  assert.ok(a.includes('#clearMarksBtn'));
});
