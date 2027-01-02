/* Regressioni 4.1.1: dimensioni mappa personalizzate, fix di interfaccia,
   allowlist Rust per la sincronizzazione tra finestre. */
"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const html = read("dist/braciere.html");
const state = require("../modules/state.js");

test("sanitizeMap conserva le dimensioni personalizzate anche per schizzi e mappe vuote", () => {
  const sketch = state.sanitizeMap(
    { type: "sketch", seed: 7, name: "Schizzo largo", w: 3000, h: 1500 }, null);
  assert.equal(sketch.w, 3000);
  assert.equal(sketch.h, 1500);
  const blank = state.sanitizeMap(
    { type: "blank", name: "Vuota", w: 800, h: 1200 }, null);
  assert.equal(blank.w, 800);
  assert.equal(blank.h, 1200);
  const clamped = state.sanitizeMap(
    { type: "sketch", seed: 1, w: 10, h: 99999 }, null);
  assert.equal(clamped.w, 100);
  assert.equal(clamped.h, 8000);
});

test("frontend 4.1.1: fix interfaccia, 3D, player, mappa", () => {
  const needles = [
    'id="mapSizeBtn"', 'id="mapSizeApplyBtn"', 'id="quickMapSelect"',
    'projectWorld: projectWorld', 'data-player-zoom-in',
    'data-player-zoom-out', 'body[data-view="mappa"] #v22CampaignBar',
    '#mapViewport > .v22-ping-layer{z-index:9}', 'braciere-411-fixes',
    'function refreshSessionHeartbeat',
    /* 5.0: scadenza host non più confronto inline sul timestamp,
       ma stato unico derivato da ack/età (30/90/180 s nel nucleo) */
    'BraciereSessionCore.HOST_SCADENZA_MS',
    'BraciereSessionCore.derivaStatoHost', 'sessionHostInfo',
  ];
  for (const n of needles) assert.ok(html.includes(n), "manca: " + n);
  assert.ok(!html.includes(
    'if(window.innerWidth < 1024) setView("archivio"); else setTab("archivio")'),
    "tasto Campagna/Libreria non deve più usare setTab sul desktop");
  // Scorciatoie dadi protette dalla visibilità del palco dadi.
  assert.ok(html.includes("diceHere") && html.includes("diceStageVisible()"));
});

test("allowlist Rust: canale invito e stato sessione tra finestre", () => {
  const rs = read("src-tauri/src/lib.rs");
  assert.ok(rs.includes('"braciere-slice-g-invito"'));
  assert.ok(rs.includes('"braciere-sessione-stato-v1"'));
  // Lo stato sessione e il canale invito restano riservati al DM.
  assert.match(rs, /channel == "braciere-pannelli" \|\| channel == "braciere-slice-g-invito"/);
  const playerVisible = rs.match(
    /const PLAYER_VISIBLE_KEYS: \[&str; \d+\] = \[([\s\S]*?)\];/);
  assert.ok(playerVisible, "PLAYER_VISIBLE_KEYS non trovata");
  assert.ok(!playerVisible[1].includes("braciere-sessione-stato-v1"));
});
