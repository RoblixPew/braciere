/* Regressioni 4.3: UX dadi/pedine/mappa, contenuti extra,
   verifica collegamento sessione e permesso rete locale macOS. */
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
const html = read("dist/braciere.html");

test("dadi: il click mostra il dado pronto senza lanciarlo", () => {
  const f = read("src/js/slice-f-misc.js");
  assert.ok(f.includes("function previewPrepared()"));
  assert.ok(f.includes("holdStart(specs, { x: 0, z: 0 })"));
  assert.ok(f.includes("var DICE_MODES = [\"prepara\", \"solo-lancia\"]"));
  assert.ok(!f.includes('value=\\"immediato\\"'));
  assert.ok(f.includes("Metti nel vassoio, poi agita o Lancia"));
  assert.ok(html.includes("function previewPrepared()"));
  const sheets = readDir("src/js/sheets");
  assert.ok(sheets.includes("window.__braciereLaunchPrepared(tapThrow)"));
  assert.ok(sheets.includes("window.__braciereLaunchPrepared(flickThrow)"));
});

test("dadi: la card formula non copre più il vassoio al ridimensionamento", () => {
  const css = read("src/styles/ux43.css");
  assert.ok(css.includes("#tab-dadi #diceFormulaCard{position:static!important"));
  assert.ok(html.includes("#tab-dadi #diceFormulaCard{position:static!important"));
});

test("mappa: comandi chiari, guida rapida e filtro pedine", () => {
  const tpl = read("src/index.template.html");
  for (const s of [
    "Altri strumenti mappa", "Sposta", "Misura", "Nota segreta",
    "Scopri stanza", "Copri stanza", "Mappe pronte",
    "Come si usa la mappa", "Cerca pedina"
  ]) assert.ok(tpl.includes(s), "template: manca " + s);
  assert.ok(html.includes("Come si usa la mappa"));
  assert.ok(html.includes('id="tokenFilter"'));
  const map = readDir("src/js/map");
  assert.ok(map.includes("filter.addEventListener(\"input\""));
  assert.ok(map.includes("Nessuna pedina trovata"));
  const css = read("src/styles/ux43.css");
  assert.ok(css.includes("#tokenChips{display:flex!important;flex-wrap:wrap!important"));
  assert.ok(css.includes("max-height:132px;overflow-y:auto"));
});

test("bestiario: signori oscuri extra e filtro boss", () => {
  const g = read("src/js/guide-bestiary.js") +
    read("src/js/contenuti-50.js");
  for (const s of [
    "Signore dei Segreti", "Grande Antico", "Divoratore di Menti",
    "Cervello Anziano", "Signora dei Ragni", "Tiranno Cornuto"
  ]) assert.ok(g.includes(s), "bestiario: manca " + s);
  assert.ok(g.includes("var bestiaryBossOnly = false"));
  assert.ok(g.includes("crNum(m.cr) < 15"));
  assert.ok(g.includes("v22-badge-homebrew"));
  const tpl = read("src/index.template.html");
  assert.ok(tpl.includes('id="bestiaryBossBtn"'));
  assert.ok(html.includes('id="bestiaryBossBtn"'));
});

test("magie homebrew extra originali nel compendio", () => {
  const p = read("src/js/app-ui-panels.js") +
    read("src/js/contenuti-50.js");
  for (const s of [
    "Lancia di Ghiaccio", "Scudo di Cenere", "Passo d'Ombra",
    "Maledizione del Verme", "Tempesta di Saette", "Bocciolo di Vita"
  ]) assert.ok(p.includes(s), "magie: manca " + s);
  assert.ok(p.includes("var ALL_SPELLS = SPELLS.concat(EXTRA_SPELLS)"));
  assert.ok(p.includes("(x[12] ?"));
  assert.ok(html.includes("magieHomebrew43"));
});

test("sessione: autoverifica collegamento e permesso rete locale macOS", () => {
  const s = readDir("src/js/session");
  assert.ok(s.includes("function sessionSelfTest()"));
  assert.ok(s.includes("sessionSelfTestBtn"));
  assert.ok(s.includes("Contatto broker PeerJS"));
  assert.ok(html.includes("sessionSelfTestBtn"));
  const plist = read("src-tauri/Info.plist");
  assert.ok(plist.includes("NSLocalNetworkUsageDescription"));
  assert.ok(plist.includes("NSMicrophoneUsageDescription"));
});
