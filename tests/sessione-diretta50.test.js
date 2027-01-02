/* Braciere 5.0 Blocco 1 — sessione diretta zero-config + fine bug
 * «forse chiusa»: equivalenza derivazione stato host JS <-> Rust
 * (WASM, flag netV5 spento), regressione kill processo/riapertura,
 * contratti Partita (Avvia raggiungibile, codice solo host vivo),
 * nessuna UI relay sulle superfici utente, diagnostica copiabile
 * con percorso/tempi/causa e senza segreti. */
"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const core = require("../src/shared/session-core.js");

async function loadGlue() {
  const window = {};
  window.crypto = globalThis.crypto;
  const sandbox = {
    window, console, TextEncoder, TextDecoder, WebAssembly,
    crypto: globalThis.crypto,
    atob: (s) => Buffer.from(s, "base64").toString("binary")
  };
  vm.createContext(sandbox);
  vm.runInContext(read("src/js/rust-bridge-wasm.js"), sandbox);
  vm.runInContext(read("src/js/rust-bridge-glue.js"), sandbox);
  const api = window.BraciereBridge;
  assert.ok(api && api.net && api.net.hostDeriva);
  await api.ready;
  return api;
}

test("stato host: derivazione JS e Rust (WASM) identiche, netV5 spento", async () => {
  const api = await loadGlue();
  assert.equal(api.flags.netV5, false, "motore v5 resta dietro flag");
  assert.equal(api.net.attivo(), false);
  const casi = [];
  for (const locale of [null, "chiusa", "avvio", "attiva", "degradata",
      "chiusura", "recupero"])
    casi.push({ locale });
  for (const ackStato of ["avvio", "attiva", "degradata", "recupero",
      "chiusura", "chiusa"])
    for (const ackEtaMs of [0, 15000, 30000, 30001, 90000, 90001,
        180000, 180001, 3600000])
      casi.push({ ackStato, ackEtaMs });
  casi.push(
    { ackStato: "attiva", ackEtaMs: 1000, sondaInCorso: true },
    { ackStato: "attiva", ackEtaMs: 1000, sondaFallita: true },
    { ackStato: "attiva", ackEtaMs: 200000, sondaInCorso: true },
    { ackStato: "attiva" },
    {},
    { locale: "attiva", ackStato: "attiva", ackEtaMs: 999999 }
  );
  for (const input of casi) {
    const js = core.derivaStatoHost(input);
    const rust = api.net.hostDeriva(input);
    assert.ok(rust, "hostDeriva risponde a flag spento: " +
      JSON.stringify(input));
    assert.deepEqual(
      { stato: rust.stato, invitoValido: rust.invito_valido,
        avviaAbilitato: rust.avvia_abilitato, pulizia: rust.pulizia },
      { stato: js.stato, invitoValido: js.invitoValido,
        avviaAbilitato: js.avviaAbilitato, pulizia: js.pulizia },
      "JS != Rust per " + JSON.stringify(input));
    /* invarianti del blocco, in ogni caso */
    if (js.invitoValido)
      assert.ok(js.stato === "attiva" || js.stato === "degradata",
        "codice solo con host vivo");
    /* Host locale degradata: sessione qui, Avvia non serve (Chiudi
       resta raggiungibile); da finestra vista è sempre abilitato. */
    if (!input.locale && (js.stato === "chiusa" ||
        js.stato === "degradata" || js.stato === "recupero"))
      assert.equal(js.avviaAbilitato, true,
        "Avvia raggiungibile in " + js.stato);
    assert.notEqual(js.stato, "incerta", "mai «forse chiusa»");
  }
  const info = api.net.info();
  assert.equal(info.collegamento, "diretto_zero_config");
  assert.match(String(info.relay), /non richiesto/);
});

test("regressione kill processo: riapertura senza codice, poi Chiusa con Avvia", () => {
  /* Host ucciso con sessione attiva: resta solo il record persistito
     (ack attiva fresco, non verificato in questa apertura). */
  const inVerifica = core.derivaStatoHost(
    { ackStato: "attiva", ackEtaMs: 3000, sondaInCorso: true });
  assert.equal(inVerifica.stato, "recupero");
  assert.equal(inVerifica.invitoValido, false,
    "nessun codice/QR/link esposto dal record");
  assert.equal(inVerifica.avviaAbilitato, true);
  /* Nessuna risposta alla sonda: pulizia e Chiusa, Avvia abilitato. */
  const dopoSonda = core.derivaStatoHost(
    { ackStato: "attiva", ackEtaMs: 4500, sondaFallita: true });
  assert.deepEqual(
    { stato: dopoSonda.stato, invitoValido: dopoSonda.invitoValido,
      avviaAbilitato: dopoSonda.avviaAbilitato,
      pulizia: dopoSonda.pulizia },
    { stato: "chiusa", invitoValido: false, avviaAbilitato: true,
      pulizia: true });
  /* Anche senza sonda: scadenza dura del battito stale. */
  const stale = core.derivaStatoHost(
    { ackStato: "attiva", ackEtaMs: core.HOST_SCADENZA_MS + 1 });
  assert.equal(stale.stato, "chiusa");
  assert.equal(stale.pulizia, true);
  assert.equal(stale.avviaAbilitato, true);
  /* Host vivo che risponde alla sonda: stato reale, codice valido. */
  const vivo = core.derivaStatoHost(
    { ackStato: "attiva", ackEtaMs: 200 });
  assert.equal(vivo.stato, "attiva");
  assert.equal(vivo.invitoValido, true);
  assert.equal(vivo.avviaAbilitato, false,
    "niente seconda sessione sopra un host vivo");
  /* Contratti tracker/Partita: sonda al boot, pulizia record,
     delega allo stato unico, Avvia dalla stessa scheda. */
  const dm = read("src/js/session/09-dm.js");
  assert.ok(dm.includes("sessionStartProbe"));
  assert.ok(dm.includes("sessionCleanupRecord"));
  assert.ok(dm.includes("braciere-host-ack"));
  assert.ok(dm.includes("hostDeriva"), "macchina Rust via ponte");
  const g = read("src/js/slice-g-invite.js");
  assert.ok(g.includes("G.sessionHostInfo()"),
    "Partita delega allo stato unico");
  assert.ok(!g.includes('"incerta"'), "stato incerta eliminato");
  assert.ok(!g.includes("Sessione forse chiusa"),
    "testo «forse chiusa» eliminato");
  assert.ok(g.includes("b.disabled = !info.avviaAbilitato"),
    "Avvia Partita segue lo stato unico");
  assert.ok(g.includes("info.invitoValido && info.code"),
    "QR/link solo con host vivo");
});

test("nessuna UI relay sulle superfici utente (app, Sessione, Android)", () => {
  const superfici = [
    "src/index.template.html", "src/session/index.html",
    "apps/android-player/dist/index.html",
    "src/js/slice-h-turn.js", "src/session/js/app.js",
    "apps/android-player/dist/js/app.js"
  ];
  for (const file of superfici) {
    const src = read(file);
    for (const vietato of ["turnEndpointInput", "joinTurnEndpointInput",
        "turnEndpointSave", "joinTurnEndpointSave", "sessionRelayJump",
        "Configura relay", "Salva relay", "Prova relay",
        "Relay per rete mobile", "relay dedicato",
        "credenziali-turn"])
      assert.ok(!src.includes(vietato), file + " contiene " + vietato);
  }
  /* L'alternativa onesta è scritta dove prima c'era il box relay. */
  for (const file of ["src/index.template.html",
      "src/session/index.html", "src/js/slice-h-turn.js"]) {
    const src = read(file);
    assert.ok(src.replace(/\s+/g, " ").includes("stessa rete Wi-Fi"),
      file + ": alternativa Wi-Fi");
    assert.ok(src.includes("hotspot"), file + ": alternativa hotspot");
  }
  /* Android giocatori = copia sincronizzata della pagina Sessione. */
  for (const f of ["index.html", "js/app.js", "js/net.js",
      "js/protocol.js"])
    assert.equal(read("apps/android-player/dist/" + f),
      read("src/session/" + f), "Android non sincronizzato: " + f);
  assert.equal(read("apps/android-player/dist/js/session-core.js"),
    read("src/shared/session-core.js"), "core Android non sincronizzato");
});

test("diagnostica copiabile: percorso, tempi, causa, nessun segreto", () => {
  const t0 = Date.now() - 6000;
  const report = core.diagReport({
    side: "giocatore", surface: "pagina Sessione (browser)",
    attempt: 3, mode: 2, startedAt: t0,
    verdict: { title: "Collegamento diretto non riuscito (NAT/CGNAT)",
      advice: "Stessa rete Wi-Fi del DM, hotspot del telefono, riprova." },
    steps: [
      { label: "Servizio di incontro raggiunto", status: "ok",
        at: t0 + 900, detail: "" },
      { label: "Strada di rete diretta (ICE)", status: "errore",
        at: t0 + 5100, detail: "ICE failed" }
    ],
    candidates: { host: 2, srflx: 1, relay: 0 },
    candidateErrors: [{ code: "701", host: "turn.peerjs.com" }],
    selectedPair: null,
    logLines: [
      "codice ABCDE-FGHJK nome Lyra ip 192.168.1.20",
      "https://relay.example.workers.dev/credenziali-turn?token=segreto"
    ],
    secrets: ["ABCDEFGHJK", "Lyra"]
  });
  assert.ok(report.includes("Percorso: diretto WebRTC"));
  assert.ok(report.includes("segnalazione PeerJS zero-account"));
  assert.ok(report.includes("STUN solo scoperta indirizzi"));
  assert.ok(report.includes("Tempo dal primo tentativo:"));
  assert.ok(report.includes("[+0.9 s]"), "tempo passo broker");
  assert.ok(report.includes("[+5.1 s]"), "tempo passo ICE");
  assert.ok(report.includes("Causa fallimento diretto:"));
  assert.ok(report.includes("NAT simmetrico o CGNAT"));
  assert.ok(report.includes("stessa rete Wi-Fi del DM"));
  assert.ok(report.includes("hotspot del telefono"));
  assert.ok(report.includes("701 da turn.peerjs.com"),
    "errore candidato riportato senza indirizzi");
  for (const segreto of ["ABCDE-FGHJK", "ABCDEFGHJK", "Lyra",
      "192.168.1.20", "workers.dev", "token=segreto"])
    assert.ok(!report.includes(segreto), "trapelato: " + segreto);
  /* Percorsi scelti: host/srflx diretti, relay solo da 4.x. */
  const diretta = core.diagReport({ side: "DM",
    selectedPair: { local: "host", remote: "srflx", protocol: "udp" } });
  assert.ok(diretta.includes("Strada scelta: host ↔ srflx via udp (diretta)"));
  const relay4x = core.diagReport({ side: "DM",
    selectedPair: { local: "srflx", remote: "relay", protocol: "udp" } });
  assert.ok(relay4x.includes("relay portato dal dispositivo 4.x"));
});
