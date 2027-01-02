/* Braciere 4.3 — UI etiquette (sottrazione) + sorprese:
   navigazione unica, duplicati rimossi, toolbar per compito,
   barra del turno e Modalità tavolo. Test sui sorgenti: dist viene
   rigenerato dal coordinatore a integrazione finita. */
"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const tpl = read("src/index.template.html");
const nav = read("src/js/sheets/03-navigazione.js");
const css = read("src/styles/ui43.css");

test("ui43: niente voce Iniziativa separata, una Sessione e iniziativa", () => {
  assert.ok(!tpl.includes('data-view-btn="iniziativa"'));
  assert.ok(tpl.includes('data-view-btn="sessione"'));
  assert.ok(tpl.includes(">Sessione e iniziativa</button>"));
  assert.ok(tpl.includes("Glossario label unico"));
  /* alias per scorciatoie (tasto 5) e vecchi rimandi */
  assert.ok(nav.includes('if(name === "iniziativa"'));
  assert.ok(nav.includes('name = "sessione"'));
});

test("ui43: schede laterali contestuali Mappa, solo quattro", () => {
  const tabs = [...tpl.matchAll(/data-tab-btn="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(tabs, ["schede", "mostri", "dadi", "sessione"]);
  /* detach contestuale: data-detach sincronizzato dalla sezione corrente */
  assert.ok(tpl.includes('id="detachSideBtn" data-detach="schede"'));
  assert.ok(tpl.includes("<span>Stacca</span>"));
  assert.ok(nav.includes('detachBtn.setAttribute("data-detach", currentTabName)'));
  assert.ok(nav.includes('currentTabName === "impostazioni"'));
});

test("ui43: duplicati rimossi da Archivio, detach resta contestuale", () => {
  assert.ok(!tpl.includes('id="themeCard"'));
  assert.ok(!tpl.includes('id="themeSelect"'));
  assert.ok(tpl.includes('id="setTema"')); /* Aspetto vive in Impostazioni */
  assert.ok(!tpl.includes("detach-grid"));
  assert.ok(tpl.includes("Ogni pannello si stacca da dove lo stai usando"));
  assert.ok(tpl.includes('data-detach="mappa"')); /* Finestra mappa resta */
});

test("ui43: toolbar mappa raggruppata per compito, handler intatti", () => {
  for (const s of ["Altri strumenti mappa", "<summary>Strumenti</summary>",
    "<summary>Nebbia</summary>", "<summary>Aree</summary>",
    "<summary>Giocatori</summary>", "<summary>Vista e griglia</summary>"])
    assert.ok(tpl.includes(s), "menu mancante: " + s);
  for (const id of ["gridToggle", "gridSize", "unitBtn", "libraryBtn",
    "playerPreviewBtn", "playerWindowBtn", "fogCoverBtn",
    "fogRevealAllBtn", "roomListBtn", "mapSizeBtn", "undoBtn", "redoBtn"])
    assert.ok(tpl.includes('id="' + id + '"'), "id perso: " + id);
  assert.ok(css.includes(".map-menus{"));
  assert.ok(css.includes(".map-menu>summary"));
});

test("ui43: undo una coppia per contesto, label unificate", () => {
  assert.ok(tpl.includes(">↩ Annulla</button>"));
  assert.ok(tpl.includes(">↪ Ripristina</button>"));
  assert.ok(!tpl.includes(">Ripeti</button>"));
  assert.ok(css.includes("body:has(#editBar:not([hidden])) .undo-pair"));
});

test("ui43: label visibili sui segni, safe-area e 44px unificati", () => {
  for (const s of ["Zoom −", "Zoom +", "× Chiudi", "Autosave",
    "<span>Nascondi</span>"])
    assert.ok(tpl.includes(s), "label mancante: " + s);
  for (const s of ["--sat:env(safe-area-inset-top,0px)",
    "--sab:env(safe-area-inset-bottom,0px)",
    "--sal:env(safe-area-inset-left,0px)",
    "--sar:env(safe-area-inset-right,0px)", "--tap:44px",
    ".f30-clock.collapsed", ".f30-clock-btns button"])
    assert.ok(css.includes(s), "css mancante: " + s);
  /* orologio chip di default, scelta utente rispettata */
  assert.ok(nav.includes('"braciere-orologio-ui-v1"'));
  assert.ok(nav.includes("collapsed:true"));
});

test("ui43: sorpresa barra del turno da stato esistente", () => {
  for (const s of ['id="turnBar"', 'id="turnBarName"', 'id="turnBarNext"',
    'id="turnBarAdvance"', "Turno successivo"])
    assert.ok(tpl.includes(s), "barra turno: manca " + s);
  for (const s of ["function renderTurnBar()", "sortedInitiative()",
    "centerOnToken(ent)", "nextTurn()", "setInterval(renderTurnBar, 800)"])
    assert.ok(nav.includes(s), "logica turno: manca " + s);
  assert.ok(css.includes(".turn-bar{"));
});

test("ui43: sorpresa Modalità tavolo con un tasto", () => {
  assert.ok(tpl.includes('id="tableModeBtn"'));
  assert.ok(tpl.includes("Modalità tavolo"));
  for (const s of ["function setTableMode(on)", 'setView("mappa")',
    'setTab("sessione")', '"table-mode"'])
    assert.ok(nav.includes(s), "modalità tavolo: manca " + s);
  assert.ok(css.includes("body.table-mode"));
});

test("ui43: niente include android-player nel DM, ui43 incluso", () => {
  assert.ok(!tpl.includes("@include js/android-player.js"));
  assert.ok(tpl.includes("@include styles/ui43.css"));
});
