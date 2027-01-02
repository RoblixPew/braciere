/* Blocco net pivot 5.0 (docs/pivot/blocco-net.md): motore sessione
 * sincrono/protocollo v5/crypto E2E/vista sanificata di braciere-net
 * nel WASM del ponte, dietro flag netV5 SPENTO di default (fallback
 * sessione PeerJS 4.3 esistente, UI identica). Relay v5 non deployato
 * (account del proprietario): qui due peer in-process via canale E2E;
 * il test socket localhost vero e' in
 * crates/braciere-net/tests/integrazione.rs. */
"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const plain = (v) => JSON.parse(JSON.stringify(v));

async function loadGlue({ withWasm = true, flags = null, crypto = true } = {}) {
  const window = {};
  if (flags) window.__BRACIERE_BRIDGE_FLAGS = flags;
  if (crypto) window.crypto = globalThis.crypto;
  const sandbox = {
    window, console, TextEncoder, TextDecoder, WebAssembly,
    atob: (s) => Buffer.from(s, "base64").toString("binary")
  };
  if (crypto) sandbox.crypto = globalThis.crypto;
  vm.createContext(sandbox);
  if (withWasm) vm.runInContext(read("src/js/rust-bridge-wasm.js"), sandbox);
  vm.runInContext(read("src/js/rust-bridge-glue.js"), sandbox);
  const api = window.BraciereBridge;
  assert.ok(api && api.net, "BraciereBridge.net esposto");
  await api.ready;
  return api;
}

function statoApp() {
  return {
    campaignName: "La brace spenta",
    currentMapId: "taverna",
    grid: { size: 50 },
    diary: [{ text: "SEGRETO-DIARIO" }],
    characters: [
      { id: "eroe-1", name: "Aria", hp: 14, hpMax: 20, conditions: [],
        token: { x: 50, y: 50, rot: 0, scalePct: 100 } },
      { id: "eroe-2", name: "Bruno", hp: 18, hpMax: 20, conditions: [],
        token: { x: 100, y: 50 } }
    ],
    creatures: [
      { id: "mostro-1", name: "Viandante", hp: 30, hpMax: 30,
        visible: false, conditions: [], token: { x: 150, y: 50 } }
    ],
    drawing: { objects: [
      { id: "porta-1", type: "porta", x: 200, y: 50, open: false },
      { id: "porta-segreta", type: "porta", x: 250, y: 50,
        open: false, secret: true }
    ] },
    initiative: { round: 1, activeId: "init-1",
      entries: [{ id: "init-1", charId: "eroe-1" }] }
  };
}

const hello = () => ({
  tipo: "hello", protocollo: 5, protocollo_min: 5,
  capacita: ["snapshot_delta", "chat", "ping", "dadi"],
  app: "4.3.0", ruolo: "giocatore"
});

test("flag netV5 spento di default: net null, fallback PeerJS 4.3 intatto", async () => {
  const api = await loadGlue();
  assert.equal(api.usingWasm, true, "WASM si istanzia con shim getrandom");
  assert.equal(api.flags.netV5, false);
  assert.equal(api.net.attivo(), false);
  /* Operazioni con stato: null a flag spento (il chiamante resta 4.3) */
  assert.equal(api.net.dmNuova(api.net.statoDaApp(statoApp())), null);
  assert.equal(api.net.invitoNuova("https://esempio.invalid/"), null);
  assert.equal(api.net.canaleNuovo("ABCDE-23456", null), null);
  assert.equal(api.net.vistaNuova(), null);
  /* Negoziazione/diagnostica: risponde anche a flag spento */
  const info = api.net.info();
  assert.equal(info.protocollo, 5);
  assert.equal(info.protocollo_legacy_43, 1);
  assert.match(info.relay, /non deployato/);
  assert.equal(api.net.classificaHello(
    { v: 1, t: "hello", name: "Giulia" }).esito, "legacy_43");
  assert.equal(api.net.classificaHello(hello()).esito, "v5");
  /* Core/data non toccati dal blocco net */
  assert.equal(api.concentrationDc(50), 25);
  assert.equal(api.formulaValid("2d6+3"), true);
});

test("due peer via WASM: invito, canale E2E, permessi negati, scheda Partita", async () => {
  const api = await loadGlue({ flags: { netV5: true } });
  assert.equal(api.net.attivo(), true);

  const invito = api.net.invitoNuova("https://esempio.invalid/gioca");
  assert.ok(invito && invito.codice && invito.chiave_fragment,
    "entropia WebCrypto via shim getrandom");
  assert.match(invito.link, /#codice=/);
  const canaleG = api.net.canaleNuovo(invito.codice, invito.chiave_fragment);
  const canaleDm = api.net.canaleNuovo(invito.codice, invito.chiave_fragment);
  assert.equal(canaleG.debole, false);
  /* Codice manuale senza fragment: debole dichiarato */
  assert.equal(api.net.canaleNuovo(invito.codice, null).debole, true);

  const dm = api.net.dmNuova(api.net.statoDaApp(statoApp()),
    { trasportoConnesso: true });
  const sessione = dm.sessione;
  assert.equal(dm.diagnostica.invito_valido, true);

  /* Hello sigillato dal giocatore, aperto dal DM, deciso dal motore */
  const frame = api.net.canaleSigilla(canaleG.canale, hello()).frame;
  assert.ok(!frame.includes("hello"), "frame opaco per il trasporto");
  const aperto = api.net.canaleApri(canaleDm.canale, frame);
  let risposta = api.net.dmGestisci(sessione, 7, aperto.messaggio);
  assert.deepEqual(plain(risposta.uscite.map((u) => u.messaggio.tipo)),
    ["benvenuto", "personaggi_disponibili"]);

  risposta = api.net.dmGestisci(sessione, 7,
    { tipo: "join", nome: "Giulia", personaggio_id: "eroe-1", token: null });
  assert.deepEqual(plain(risposta.uscite.map((u) => u.messaggio.tipo)),
    ["in_attesa"]);
  const partecipante = risposta.partecipanti[0];
  assert.equal(partecipante.ruolo, "in_attesa");
  assert.equal(partecipante.permessi.muovi_pedina, false,
    "permessi negati di default");
  assert.equal(partecipante.permessi.chat, false);
  assert.equal(partecipante.permessi.tira_dadi, false);

  /* Scheda Partita: approva -> snapshot sanificato, anti-leak */
  risposta = api.net.dmControllo(sessione, 7, "approva");
  assert.deepEqual(plain(risposta.uscite.map((u) => u.messaggio.tipo)),
    ["approvato", "snapshot"]);
  const snapshotMsg = risposta.uscite[1].messaggio;
  const testo = JSON.stringify(snapshotMsg);
  for (const segreto of ["SEGRETO", "Viandante", "mostro-1", "porta-segreta"])
    assert.ok(!testo.includes(segreto), "trapelato " + segreto);
  const pedine = snapshotMsg.snapshot.pedine;
  assert.deepEqual(plain(pedine.find((p) => p.id === "eroe-1").pv_esatti),
    [14, 20]);
  assert.equal(pedine.find((p) => p.id === "eroe-2").pv_esatti, null);

  /* Vista giocatore dal frame E2E di ritorno; replay rifiutato */
  const vista = api.net.vistaNuova().vista;
  const frameSnap = api.net.canaleSigilla(canaleDm.canale, snapshotMsg).frame;
  const ricevuto = api.net.canaleApri(canaleG.canale, frameSnap);
  const applicata = api.net.vistaApplica(vista, ricevuto.messaggio);
  assert.equal(applicata.esito, "applicato");
  assert.equal(applicata.snapshot.pedine.length, 2);
  assert.equal(api.net.canaleApri(canaleG.canale, frameSnap), null,
    "replay rifiutato");

  /* Movimento negato finche' il DM non concede; poi solo pedina propria */
  risposta = api.net.dmGestisci(sessione, 7,
    { tipo: "azione_movimento", pedina_id: "eroe-1", x: 2, y: 1 });
  assert.equal(risposta.uscite[0].messaggio.ok, false);
  api.net.dmPermessi(sessione, 7, { muovi_pedina: true,
    scegli_bersaglio: false, tira_dadi: false, chat: true,
    vocale: false, ping: false });
  risposta = api.net.dmGestisci(sessione, 7,
    { tipo: "azione_movimento", pedina_id: "eroe-1", x: 2, y: 1 });
  assert.equal(risposta.uscite[0].messaggio.ok, true);
  risposta = api.net.dmGestisci(sessione, 7,
    { tipo: "azione_movimento", pedina_id: "eroe-2", x: 2, y: 2 });
  assert.equal(risposta.uscite[0].messaggio.ok, false);

  /* Spettatore: snapshot si', permessi sempre negati. Poi banna. */
  api.net.dmGestisci(sessione, 8, hello());
  api.net.dmGestisci(sessione, 8,
    { tipo: "join", nome: "Marco", personaggio_id: "eroe-2", token: null });
  risposta = api.net.dmControllo(sessione, 8, "spettatore");
  assert.equal(risposta.uscite[0].messaggio.ruolo, "spettatore");
  risposta = api.net.dmPermessi(sessione, 8, { muovi_pedina: true,
    scegli_bersaglio: true, tira_dadi: true, chat: true,
    vocale: true, ping: true });
  assert.equal(risposta.uscite[0].messaggio.permessi.muovi_pedina, false);
  risposta = api.net.dmControllo(sessione, 8, "banna");
  assert.equal(risposta.uscite[0].messaggio.tipo, "bannato");
  assert.equal(risposta.uscite[0].chiudi, true);
  const partita = api.net.dmPartita(sessione);
  assert.deepEqual(plain(partita.partecipanti.map((p) => p.ruolo)),
    ["giocatore", "bannato"]);
});

test("ponte legacy 4.3: hello resta PeerJS, azioni tradotte e decise", async () => {
  const api = await loadGlue({ flags: { netV5: true } });
  const dm = api.net.dmNuova(api.net.statoDaApp(statoApp()),
    { trasportoConnesso: true });
  const contesto = { nome: "Giulia", personaggio_id: "eroe-1",
    quadretto_px: 50 };
  let risposta = api.net.dmGestisciLegacy(dm.sessione, 7,
    { v: 1, t: "hello", name: "Giulia", code: "ABCDE-23456" }, contesto);
  assert.equal(risposta.esito, "legacy_43");
  assert.equal(risposta.percorso, "peerjs_43");
  risposta = api.net.dmGestisciLegacy(dm.sessione, 7,
    { v: 1, t: "char-pick", charId: "eroe-1" }, contesto);
  assert.equal(risposta.esito, "tradotto_v5");
  assert.equal(risposta.uscite[0].messaggio.tipo, "in_attesa");
  assert.equal(risposta.uscite_legacy[0].legacy.t, "char-pick-ack");
  api.net.dmControllo(dm.sessione, 7, "approva");
  risposta = api.net.dmGestisciLegacy(dm.sessione, 7,
    { v: 1, t: "move", x: 100, y: 50 }, contesto);
  assert.equal(risposta.uscite[0].messaggio.ok, false,
    "move legacy: permesso negato di default");
  assert.equal(risposta.uscite_legacy[0].legacy.t, "move-ack");
});

test("adattatore statoDaApp: quadretti, porte segrete, segreti mai copiati", async () => {
  const api = await loadGlue();
  const dto = plain(api.net.statoDaApp(statoApp()));
  assert.equal(dto.nome_campagna, "La brace spenta");
  assert.equal(dto.turno_di, "eroe-1");
  const aria = dto.pedine.find((p) => p.id === "eroe-1");
  assert.deepEqual([aria.x, aria.y], [1, 1], "pixel -> quadretti");
  assert.equal(aria.tipo, "personaggio");
  assert.equal(aria.proprietario, "eroe-1");
  const mostro = dto.pedine.find((p) => p.id === "mostro-1");
  assert.equal(mostro.nascosta, true, "mostro nascosto di default");
  assert.equal(dto.porte.find((p) => p.id === "porta-segreta").segreta, true);
  assert.ok(!JSON.stringify(dto).includes("SEGRETO"),
    "diario/segreti non entrano nel DTO");
});

test("gancio DM: gestisciDm instrada v5 sul trasporto, legacy intatto", async () => {
  const api = await loadGlue({ flags: { netV5: true } });
  const dmSession = { players: {} };
  const inviati = [];
  const send = (player, msg) => inviati.push({ player, msg: plain(msg) });
  const player = { conn: { close() { this.chiusa = true; } } };
  /* Messaggio legacy: non gestito dal gancio (percorso 4.3) */
  assert.equal(api.net.gestisciDm(dmSession, player,
    { v: 1, t: "hello" }, send, statoApp()), false);
  assert.equal(dmSession._netV5, undefined,
    "nessun motore creato per peer legacy");
  /* Messaggio v5: motore creato, benvenuto instradato al peer */
  assert.equal(api.net.gestisciDm(dmSession, player, hello(),
    send, statoApp()), true);
  assert.deepEqual(inviati.map((i) => i.msg.tipo),
    ["benvenuto", "personaggi_disponibili"]);
  assert.equal(api.net.gestisciDm(dmSession, player,
    { tipo: "join", nome: "Giulia", personaggio_id: "eroe-1",
      token: null }, send, statoApp()), true);
  /* Scheda Partita esistente: approva via controlloPartita */
  assert.equal(api.net.controlloPartita(
    dmSession, player, "approva", send), true);
  assert.ok(inviati.some((i) => i.msg.tipo === "snapshot"));
  assert.equal(api.net.chiudiSessione(dmSession), true);
  assert.equal(dmSession._netV5, null);
  /* Flag spento: gancio inerte */
  const apiOff = await loadGlue();
  assert.equal(apiOff.net.gestisciDm({}, player, hello(),
    send, statoApp()), false);
});

test("senza WebCrypto: WASM attivo, entropia net null, fallback dichiarato", async () => {
  const api = await loadGlue({ flags: { netV5: true }, crypto: false });
  assert.equal(api.usingWasm, true);
  assert.equal(api.concentrationDc(50), 25, "core resta attivo");
  assert.equal(api.net.invitoNuova("https://esempio.invalid/"), null,
    "niente entropia: errore-valore, fallback PeerJS");
});

test("cablaggio sorgenti: ganci guardati, feature motore != trasporto", () => {
  const dm = read("src/js/session/09-dm.js");
  assert.match(dm, /BraciereBridge\.net\.gestisciDm\(/);
  assert.match(dm, /controlloPartita\(\s*dmSession, player, "banna"/);
  assert.match(dm, /BraciereBridge\.net\.chiudiSessione\(dmSession\)/);
  const scelta = read("src/js/session/08-scelta-personaggio.js");
  assert.match(scelta, /controlloPartita\(\s*dmSession, player, "approva"/);
  const glue = read("src/js/rust-bridge-glue.js");
  assert.match(glue, /netV5: false/, "flag spento di default");
  assert.match(glue, /__wbg_getRandomValues/, "shim getrandom in glue");
  const netToml = read("crates/braciere-net/Cargo.toml");
  assert.match(netToml, /^motore = \[\]$/m, "feature motore senza trasporto");
  assert.match(netToml, /^trasporto = \["dep:tokio"/m);
  assert.match(netToml, /^relay = \["trasporto"\]$/m);
  assert.match(netToml, /getrandom = \{ version = "=0\.4\.4", features = \["wasm_js"\] \}/,
    "getrandom wasm_js dichiarata nel crate net");
  const bridgeToml = read("crates/braciere-bridge/Cargo.toml");
  assert.match(bridgeToml,
    /braciere-net = \{ path = "\.\.\/braciere-net", default-features = false, features = \["motore"\] \}/,
    "ponte: solo motore, niente trasporto/relay/qr nel WASM");
  const lib = read("crates/braciere-net/src/lib.rs");
  assert.match(lib, /#\[cfg\(feature = "motore"\)\]\s*\npub mod motore;/);
  assert.match(lib, /#\[cfg\(feature = "trasporto"\)\]\s*\npub mod client;/);
  assert.match(lib, /#\[cfg\(feature = "relay"\)\]\s*\npub mod relay;/);
  assert.match(lib, /Non deployato/, "relay dichiarato non deployato");
});
