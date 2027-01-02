/* Pivot 5.0 blocco data+eccezioni UI: campagna .braciere via ponte
 * Rust (flag+fallback, salvataggio 4.x, sconosciuti preservati),
 * barre mappa richiudibili, richieste ingresso in Partita.
 * Report: docs/pivot/blocco-data-ui.md */
"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const FIXTURE = read("tests/fixtures/campagna-4.3.braciere");
const plain = (v) => JSON.parse(JSON.stringify(v));

async function loadGlue({ withWasm = true, flags = null } = {}) {
  const window = {};
  if (flags) window.__BRACIERE_BRIDGE_FLAGS = flags;
  const sandbox = {
    window, console, TextEncoder, TextDecoder, WebAssembly,
    atob: (s) => Buffer.from(s, "base64").toString("binary"),
    crypto: globalThis.crypto
  };
  vm.createContext(sandbox);
  if (withWasm) vm.runInContext(read("src/js/rust-bridge-wasm.js"), sandbox);
  vm.runInContext(read("src/js/rust-bridge-glue.js"), sandbox);
  const api = window.BraciereBridge;
  assert.ok(api, "BraciereBridge esposto");
  await api.ready;
  return api;
}

test("campagna golden fixture 4.3: ponte, flag spento e fallback uguali", async () => {
  const api = await loadGlue();
  const noWasm = await loadGlue({ withWasm: false });
  const letto = plain(api.campagnaLeggi(FIXTURE));
  assert.equal(letto.kind, "campagna");
  assert.equal(letto.formato, "4.3");
  assert.equal(letto.nome, "La cripta del braciere");
  assert.equal(letto.name, letto.nome, "alias 4.3");
  assert.deepEqual(letto.state, letto.stato, "alias 4.3");
  assert.equal(letto.extraStato.altroCampoFuturo, "preservami");
  assert.equal(letto.extraStato.campoFuturoSconosciuto.testo,
    "da preservare");
  assert.equal(letto.extraEnvelope.campoEnvelopeFuturo.da, "preservare");
  assert.ok(!("scene" in letto.extraStato), "specchio runtime escluso");
  assert.ok(!("activeFloorId" in letto.extraStato));

  for (const altro of [noWasm]) {
    const fb = plain(altro.campagnaLeggi(FIXTURE));
    assert.equal(fb.formato, letto.formato);
    assert.deepEqual(fb.stato, letto.stato);
    assert.deepEqual(fb.extraStato, letto.extraStato);
    assert.deepEqual(fb.extraEnvelope, letto.extraEnvelope);
  }
  api.setFlag("campagnaData", false);
  const flagOff = plain(api.campagnaLeggi(FIXTURE));
  assert.deepEqual(flagOff.stato, letto.stato, "flag spento = fallback");
  assert.deepEqual(flagOff.extraStato, letto.extraStato);
  api.setFlag("campagnaData", true);
});

test("salvataggio ancora 4.x e round-trip con sconosciuti", async () => {
  const api = await loadGlue();
  const noWasm = await loadGlue({ withWasm: false });
  const letto = plain(api.campagnaLeggi(FIXTURE));
  // Stato come lo tiene la UI dopo sanitize: senza sconosciuti inline,
  // col contenitore da sciogliere in scrittura.
  const statoUi = plain(letto.stato);
  delete statoUi.campoFuturoSconosciuto;
  delete statoUi.altroCampoFuturo;
  statoUi.campiSconosciuti50 = { stato: letto.extraStato,
    envelope: letto.extraEnvelope };
  for (const a of [api, noWasm]) {
    const contenuti = a.campagnaScrivi4x({
      nome: letto.nome, salvatoIl: "2027-01-02T12:00:00.000Z",
      stato: statoUi, extraStato: letto.extraStato,
      extraEnvelope: letto.extraEnvelope, indentato: true });
    assert.equal(typeof contenuti, "string");
    const envelope = JSON.parse(contenuti);
    assert.equal(envelope.app, "braciere");
    assert.equal(envelope.formatVersion, 1);
    assert.ok(!("format" in envelope), "mai envelope 5.0 nel salvataggio");
    assert.equal(envelope.campoEnvelopeFuturo.da, "preservare");
    assert.equal(envelope.state.altroCampoFuturo, "preservami");
    assert.ok(!("campiSconosciuti50" in envelope.state),
      "contenitore sciolto, non nel file");
    assert.ok(!("scene" in envelope.state), "specchio runtime fuori");
    const riletta = plain(a.campagnaLeggi(contenuti));
    assert.equal(riletta.formato, "4.3");
    assert.deepEqual(riletta.extraStato, letto.extraStato);
    assert.deepEqual(riletta.extraEnvelope, letto.extraEnvelope);
    assert.equal(riletta.stato.characters.length, 3);
    assert.equal(riletta.stato.diary.length, 1);
  }
});

test("formati tollerati ed errori con messaggi 4.3 identici", async () => {
  const api = await loadGlue();
  const noWasm = await loadGlue({ withWasm: false });
  const casi = [
    ['{"characters":[],"campaignName":"Nuda"}', "legacy"],
    ['{"name":"Vecchia","state":{"characters":[]}}', "legacy"],
    ['{"format":"braciere","version":1,"state":{"characters":[],' +
      '"campaignName":"Env","futuro":1}}', "envelope-5.0"],
    ["\ufeff" + FIXTURE, "4.3"]
  ];
  for (const [testo, formato] of casi) {
    assert.equal(api.campagnaLeggi(testo).formato, formato, testo);
    assert.equal(noWasm.campagnaLeggi(testo).formato, formato,
      "fallback " + testo);
  }
  assert.equal(api.campagnaLeggi(
    '{"kind":"personaggio","character":{"name":"A"}}').kind,
    "personaggio");
  const errori = [
    ["non json", "Il file non è un JSON leggibile: non sembra una " +
      "campagna di Braciere."],
    ["", "Il file è vuoto o non contiene una campagna di Braciere."],
    ['{"app":"braciere","formatVersion":2,"state":{"characters":[]}}',
      "Questa campagna usa un formato più recente (versione 2): " +
      "aggiorna Braciere per aprirla."],
    ['{"app":"braciere","formatVersion":"uno","state":{"characters":[]}}',
      "File .braciere danneggiato: versione del formato illeggibile."],
    ['{"app":"braciere","formatVersion":1,"state":{}}',
      "File .braciere danneggiato: manca lo stato della campagna."],
    ["{}", "File non riconosciuto: serve un file .braciere o un " +
      "vecchio export di Braciere."]
  ];
  for (const [testo, messaggio] of errori) {
    assert.equal(api.campagnaLeggi(testo).messaggio, messaggio, testo);
    assert.equal(noWasm.campagnaLeggi(testo).messaggio, messaggio,
      "fallback " + testo);
  }
});

test("liste campi glue == formato.rs (parita' contratto data)", async () => {
  const api = await loadGlue({ withWasm: false });
  const rs = read("crates/braciere-data/src/formato.rs");
  const listaRs = (nome) => {
    const m = rs.match(new RegExp(
      "pub const " + nome + ": &\\[&str\\] = &\\[([\\s\\S]*?)\\];"));
    assert.ok(m, nome + " in formato.rs");
    return [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
  };
  assert.deepEqual(plain(api.campiCampagna.noti), listaRs("CAMPI_NOTI"));
  assert.deepEqual(plain(api.campiCampagna.runtime),
    listaRs("CAMPI_RUNTIME"));
  assert.deepEqual(plain(api.campiCampagna.envelopeNoti),
    listaRs("CAMPI_ENVELOPE_NOTI"));
  /* Contratto operazioni dal sorgente del ponte; ponte.info dal vivo
   * solo se il WASM incorporato si istanzia (blocco net parallelo:
   * import getrandom in attesa della glue, vedi report). */
  const lib = read("crates/braciere-bridge/src/lib.rs");
  assert.match(lib, /"campagna\.leggi"/);
  assert.match(lib, /"campagna\.scrivi_4x"/);
  const apiWasm = await loadGlue();
  if (apiWasm.usingWasm) {
    const info = apiWasm.call("ponte.info", {});
    assert.ok(info.operazioni.includes("campagna.leggi"));
    assert.ok(info.operazioni.includes("campagna.scrivi_4x"));
    const letto = apiWasm.campagnaLeggi(FIXTURE);
    assert.equal(letto.conteggi.personaggi, 3,
      "conteggi dal percorso Rust");
  }
});

test("consumatori campagna: ponte con fallback, extra custoditi", () => {
  const campagna = read("src/js/session/02-campagna.js");
  assert.match(campagna, /BraciereBridge\.campagnaLeggi\(text\)/);
  assert.match(campagna, /BraciereBridge\.campagnaScrivi4x\(/);
  assert.match(campagna, /throw new Error\(letto\.messaggio\)/);
  assert.match(campagna,
    /state\.campiSconosciuti50 = \{ stato: exStato, envelope: exEnv \}/);
  /* fallback 4.3 inline resta se la glue manca del tutto */
  assert.match(campagna, /formatVersion > 1/);
  assert.match(campagna, /app: "braciere", formatVersion: 1/);
  /* sanitizeState preserva il contenitore, scarta il resto sporco */
  const stateMod = require("../modules/state.js");
  const st = stateMod.sanitizeState({
    characters: [{ name: "A" }],
    campiSconosciuti50: { stato: { futuro: 1 }, envelope: { x: 2 } },
    campoIgnoto: "cade nella sanificazione, vive nel contenitore"
  });
  assert.deepEqual(st.campiSconosciuti50,
    { stato: { futuro: 1 }, envelope: { x: 2 } });
  assert.ok(!("campoIgnoto" in st));
  const sporco = stateMod.sanitizeState({
    characters: [{ name: "A" }], campiSconosciuti50: "no" });
  assert.ok(!("campiSconosciuti50" in sporco));
  /* snapshot giocatori: whitelist, contenitore mai nominato */
  const snap = read("src/js/session/05-vista-giocatori.js");
  assert.ok(!snap.includes("campiSconosciuti50"));
});

test("barre mappa richiudibili: toggle coerenti, default aperte", () => {
  const tpl = read("src/index.template.html");
  for (const k of ["strumenti", "pedine", "pedina"]) {
    assert.match(tpl, new RegExp(
      'data-map-bar-toggle="' + k + '" aria-expanded="true"'), k);
  }
  const css = read("src/styles/ui43.css");
  assert.match(css, /\.map-toolbar\.barra-chiusa>\*:not\(\.map-bar-toggle\)/);
  assert.match(css, /\.token-bar\.barra-chiusa>\*:not\(\.lbl\)/);
  assert.match(css, /\.token-quick\.barra-chiusa>\*:not\(\.who\)/);
  const panels = read("src/js/app-ui-panels.js");
  assert.match(panels,
    /mapBars: \{ strumenti:false, pedine:false, pedina:false \}/,
    "default aperte = familiare");
  assert.match(panels, /data-map-bar-toggle/);
  assert.match(panels, /ui\.mapBars = readMapBars\(u\.mapBars\)/,
    "sync tra finestre");
  /* dadi intoccati da questa eccezione */
  for (const f of ["src/js/core/04-dadi.js", "src/js/core/05-dadi-3d.js",
                   "src/js/dice-engine.js"]) {
    assert.ok(!read(f).includes("barra-chiusa"), f);
  }
});

test("richieste ingresso in Partita (Sessione), non in Archivio", () => {
  const tpl = read("src/index.template.html");
  const archivio = tpl.slice(tpl.indexOf('id="tab-archivio"'),
    tpl.indexOf('id="tab-diario"') > 0
      ? tpl.indexOf('id="tab-diario"') : undefined);
  assert.ok(!archivio.includes('id="v22CharPickRequests"'),
    "richieste fuori da Archivio");
  assert.ok(!archivio.includes('id="v22CharPickMode"'),
    "modalita' fuori da Archivio");
  assert.match(archivio, /scheda <b>Partita<\/b>/, "puntatore in Archivio");
  const slice = read("src/js/slice-g-invite.js");
  assert.match(slice, /data-g30-ingresso/);
  assert.match(slice, /id="v22CharPickMode"/);
  assert.match(slice, /id="v22CharPickRequests" hidden/);
  assert.match(slice, /Ingresso giocatori/);
  assert.ok(!slice.includes("Archivio › Sessione"));
  /* render esistente invariato: stessi id, stessi handler DM */
  const dm = read("src/js/session/09-dm.js");
  assert.match(dm, /v22CharPickRenderDmRequests\(\$\("#v22CharPickRequests"\)/);
  assert.match(dm, /onApprove: v22CharPickDmApprove/);
});
