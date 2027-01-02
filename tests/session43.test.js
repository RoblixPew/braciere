/* Braciere 5.0 — collegamento diretto zero-config (ex fix sessione
   4.3): strategie ICE tutte dirette (STUN solo scoperta indirizzi,
   nessun TURN/relay obbligatorio né configurabile), config relay
   legacy ignorata e ripulita, invito QR/link col solo codice,
   stato host unico da ack/età, diagnostica sanificata. Un giocatore
   4.x con un suo candidato relay può ancora accoppiarsi con
   host/srflx di questo lato: protocollo v1 e peer-id invariati. */
"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const core = require("../src/shared/session-core.js");
global.BraciereSessionCore = core;
const invite = require("../src/js/slice-g-invite.js");
const SP = require("../src/session/js/protocol.js");

function storageMock(init) {
  const map = new Map(Object.entries(init || {}));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    _map: map
  };
}
/* Credenziali TURN come le restituiva un endpoint dedicato 4.x:
   in 5.0 non devono mai entrare nella lista ICE di questo lato. */
const DEDICATED = [{
  urls: ["turn:turn.cloudflare.com:3478",
         "turns:turn.cloudflare.com:443?transport=tcp"],
  username: "temporaneo", credential: "temporanea"
}];
const LEGACY_KEYS = [core.TURN_ENDPOINT_KEY,
  core.TURN_ENDPOINTS_V2_KEY, core.TURN_CONFIG_KEY];
function legacyStorage() {
  return storageMock({
    [core.TURN_ENDPOINT_KEY]:
      "https://relay.example.workers.dev/credenziali-turn",
    [core.TURN_ENDPOINTS_V2_KEY]:
      JSON.stringify(["https://relay.example.workers.dev/credenziali-turn"]),
    [core.TURN_CONFIG_KEY]: JSON.stringify({ iceServers: DEDICATED })
  });
}
function urlsOf(options) {
  return options.config.iceServers.flatMap((s) =>
    Array.isArray(s.urls) ? s.urls : [s.urls]);
}
function assertDirect(options, label) {
  assert.equal(options.debug, 0, label);
  assert.ok(options.config, label + ": mai predefinita PeerJS " +
    "(contiene i TURN morti turn.peerjs.com)");
  assert.equal(options.config.iceTransportPolicy, undefined,
    label + ": mai relay forzato");
  assert.equal(options.config.sdpSemantics, "unified-plan", label);
  const urls = urlsOf(options);
  assert.ok(urls.length >= 1, label);
  assert.ok(urls.every((u) => u.startsWith("stun:")),
    label + ": solo STUN, nessun TURN: " + urls.join(","));
  assert.ok(!urls.some((u) => core.isDeadTurnUrl(u)), label);
  assert.equal(core.hasTurnUrl(options.config.iceServers), false, label);
  for (const srv of options.config.iceServers) {
    assert.equal(srv.username, undefined, label + ": niente credenziali");
    assert.equal(srv.credential, undefined, label + ": niente credenziali");
  }
  return urls;
}

test("5.0 modalità: 0/1/2 tutte dirette, cambia solo raccolta/STUN", async () => {
  const o0 = await core.peerOptions(0);
  assert.deepEqual(assertDirect(o0, "mode 0"), [
    "stun:stun.l.google.com:19302",
    "stun:stun1.l.google.com:19302",
    "stun:stun.cloudflare.com:3478"
  ]);
  assert.equal(o0.config.iceCandidatePoolSize, 4);
  const o1 = await core.peerOptions(1);
  assert.deepEqual(assertDirect(o1, "mode 1"), [
    "stun:stun.cloudflare.com:3478",
    "stun:stun.l.google.com:19302",
    "stun:stun1.l.google.com:19302"
  ], "mode 1: nuova raccolta, STUN riordinati, mai relay forzato");
  assert.equal(o1.config.iceCandidatePoolSize, 0);
  const o2 = await core.peerOptions(2);
  assert.deepEqual(assertDirect(o2, "mode 2"),
    ["stun:stun.l.google.com:19302"],
    "mode 2: STUN singolo, mai predefinita PeerJS");
  assert.equal(o2.config.iceCandidatePoolSize, 0);
  /* modalità ignota: ricade sulla diretta completa, mai altro */
  assert.deepEqual(await core.peerOptions(99), o0);
  assert.deepEqual(await core.peerOptions("relay"), o0);
  assert.deepEqual(core.ICE_MODE_NAMES,
    ["diretta", "diretta (nuova raccolta)", "diretta (STUN singolo)"]);
  /* extra legacy/dedicati composti: TURN e credenziali filtrati via */
  assert.deepEqual(core.composeIceServers(DEDICATED),
    core.baseIceServers());
  assert.deepEqual(core.composeIceServers([{
    urls: ["stun:stun.example.net:3478", "turn:turn.example.net:3478"],
    username: "u", credential: "c"
  }]), [{ urls: ["stun:stun.example.net:3478"] }]);
  assert.deepEqual(core.composeIceServers([]), core.baseIceServers());
  assert.deepEqual(core.composeIceServers(null), core.baseIceServers());
});

test("5.0 config relay legacy: ignorata in ICE e ripulita dallo storage", async () => {
  const storage = legacyStorage();
  let fetchCalls = 0;
  const fetchFn = () => {
    fetchCalls++;
    return Promise.resolve({
      ok: true, status: 200,
      json: () => Promise.resolve({ iceServers: DEDICATED, ttl: 3600 })
    });
  };
  for (const mode of [0, 1, 2]) {
    const o = await core.peerOptions(mode,
      { storage, fetchFn, cache: { at: 0, servers: DEDICATED } });
    assertDirect(o, "mode " + mode + " con legacy in storage");
    assert.ok(!urlsOf(o).some((u) => u.includes("turn.cloudflare.com")));
  }
  assert.equal(fetchCalls, 0, "nessun endpoint contattato");
  assert.deepEqual(core.turnEndpoints(storage), []);
  assert.equal(core.turnEndpoint(storage), "");
  assert.equal(core.hasDedicatedRelayConfig(storage), false);
  /* salvare un relay non è più un'azione: pulisce le chiavi legacy */
  assert.deepEqual(core.saveTurnEndpoints(storage,
    ["https://relay.example.workers.dev/credenziali-turn"]), []);
  for (const k of LEGACY_KEYS)
    assert.equal(storage.getItem(k), null, "chiave legacy rimasta: " + k);
  const storage2 = legacyStorage();
  assert.deepEqual(core.pulisciConfigRelayLegacy(storage2), []);
  for (const k of LEGACY_KEYS)
    assert.equal(storage2.getItem(k), null, "chiave legacy rimasta: " + k);
});

test("5.0 endpoint legacy assente/irraggiungibile: stessa diretta, nessuna attesa", async () => {
  const storage = legacyStorage();
  let fetchCalls = 0;
  const fetchFail = () => {
    fetchCalls++;
    return Promise.reject(new Error("rete"));
  };
  const o2 = await core.peerOptions(2,
    { storage, fetchFn: fetchFail, cache: { at: 0, servers: [] } });
  assertDirect(o2, "mode 2 endpoint irraggiungibile");
  assert.deepEqual(o2, await core.peerOptions(2),
    "con o senza endpoint legacy: identiche opzioni dirette");
  assert.equal(fetchCalls, 0);
});

test("5.0 DM: sempre diretta completa, broker non escala, stato host da ack/età", async () => {
  const storage = legacyStorage();
  let fetchCalls = 0;
  const dm = await core.dmPeerOptions({
    storage,
    fetchFn: () => { fetchCalls++; return Promise.reject(new Error("x")); },
    cache: { at: 0, servers: DEDICATED }
  });
  assertDirect(dm, "DM");
  assert.deepEqual(dm, await core.peerOptions(0),
    "DM = strategia diretta completa, dedicato legacy ignorato");
  assert.equal(fetchCalls, 0);
  for (let attempt = 1; attempt <= 5; attempt++) {
    const d = core.dmRetryDecision({ attempt, maxAttempts: 4 });
    assert.equal(d.mode, 0, "retry broker mai solo-relay/predefinita");
  }
  assert.equal(core.dmRetryDecision({ attempt: 4 }).shouldRetry, false);
  /* regressione sorgente: niente escalation DM su timeout broker */
  const dmSrc = read("src/js/session/09-dm.js");
  assert.ok(dmSrc.includes("mode = 0;"));
  assert.ok(!dmSrc.includes("SESSION_ICE_MODES[next]"));
  assert.ok(dmSrc.includes("sessionDmOnIceFail"));
  assert.ok(dmSrc.includes("sessionWatchIce(conn, \"DM\", \"Giocatore\", function"));
  /* stato host unico: ack fresco vivo, degradata/recupero/chiusa
     per età, invito solo con host vivo, Avvia sempre raggiungibile
     fuori da Attiva/Avvio/Chiusura, pulizia a scadenza dura. */
  assert.equal(core.HOST_LIVE_MS, 15000);
  assert.equal(core.HOST_DEGRADATA_MS, 30000);
  assert.equal(core.HOST_RECUPERO_MS, 90000);
  assert.equal(core.HOST_SCADENZA_MS, 180000);
  const deriva = (ackEtaMs, extra) => core.derivaStatoHost(
    Object.assign({ ackStato: "attiva", ackEtaMs }, extra || {}));
  assert.deepEqual(deriva(0),
    { stato: "attiva", invitoValido: true, avviaAbilitato: false,
      pulizia: false, etaMs: 0 });
  assert.equal(deriva(30000).stato, "attiva");
  assert.deepEqual(deriva(30001),
    { stato: "degradata", invitoValido: true, avviaAbilitato: true,
      pulizia: false, etaMs: 30001 });
  assert.deepEqual(deriva(90001),
    { stato: "recupero", invitoValido: false, avviaAbilitato: true,
      pulizia: false, etaMs: 90001 },
    "recupero: invito non valido, Avvia raggiungibile");
  assert.deepEqual(deriva(180001),
    { stato: "chiusa", invitoValido: false, avviaAbilitato: true,
      pulizia: true, etaMs: 180001 },
    "scadenza dura: chiusa con pulizia, mai «forse chiusa» permanente");
  assert.equal(deriva(1000, { sondaInCorso: true }).stato, "recupero",
    "record persistito in verifica: codice non esposto");
  assert.equal(deriva(1000, { sondaInCorso: true }).invitoValido, false);
  assert.deepEqual(deriva(1000, { sondaFallita: true }).stato, "chiusa");
  assert.equal(deriva(1000, { sondaFallita: true }).pulizia, true);
  assert.equal(core.derivaStatoHost(
    { ackStato: "chiusura", ackEtaMs: 0 }).pulizia, true);
  assert.deepEqual(core.derivaStatoHost({}),
    { stato: "chiusa", invitoValido: false, avviaAbilitato: true,
      pulizia: false, etaMs: null });
  assert.equal(core.derivaStatoHost(
    { ackStato: "attiva", ackEtaMs: null }).pulizia, true);
  assert.equal(core.derivaStatoHost({ locale: "attiva" }).invitoValido,
    true);
  assert.equal(core.derivaStatoHost({ locale: "attiva" }).avviaAbilitato,
    false);
  assert.equal(core.derivaStatoHost({ locale: "avvio" }).invitoValido,
    false);
  assert.equal(core.derivaStatoHost({ locale: "recupero" }).avviaAbilitato,
    true);
  assert.ok(core.statoHostTesto("recupero", 95000)
    .includes("puoi avviare una nuova sessione"));
  assert.ok(core.statoHostTesto("degradata", 40000)
    .includes("verifica prima di mandarlo"));
});

test("4.3 giocatore: strategia avanza solo su evidenza ICE/canale", () => {
  assert.equal(core.modeAdvancesOnPhase("broker"), false);
  assert.equal(core.modeAdvancesOnPhase("id"), false);
  assert.equal(core.modeAdvancesOnPhase("welcome"), false);
  assert.equal(core.modeAdvancesOnPhase("ice"), true);
  assert.equal(core.modeAdvancesOnPhase("canale"), true);
  assert.deepEqual([0, 1, 2, 3].map(core.playerModeForAttempt), [0, 1, 2, 0]);
});

test("5.0 credenziali TURN: nessuna chiamata di rete, esito vuoto immediato", async () => {
  const storage = legacyStorage();
  core.saveTurnEndpoints(storage, [
    "https://lento.example.workers.dev/credenziali-turn",
    "https://veloce.example.workers.dev/credenziali-turn"
  ]);
  let calls = 0;
  const fetchFn = () => {
    calls++;
    return new Promise(() => {}); /* non risponde mai */
  };
  const diagLines = [];
  const t0 = Date.now();
  const servers = await core.fetchTurnServers({
    storage, fetchFn, timeoutMs: 40,
    cache: { at: 0, servers: DEDICATED },
    onDiag: (m) => diagLines.push(m)
  });
  assert.deepEqual(servers, [], "nessuna credenziale da chiedere");
  assert.equal(calls, 0, "endpoint legacy mai contattati");
  assert.ok(Date.now() - t0 < 1000, "non blocca l'avvio");
  assert.ok(diagLines.some((m) =>
    m.includes("Collegamento diretto") && m.includes("nessun relay")),
    "diagnostica dichiara il diretto zero-config");
  assert.deepEqual(await core.fetchTurnServers(), []);
  assert.deepEqual(await core.fetchTurnServers({ fetchFn }), []);
  assert.equal(calls, 0);
});

test("5.0 invito: QR/link col solo codice, relay legacy ignorato e mai salvato", () => {
  const base = "https://roblixpew.github.io/braciere/sessione/#join=";
  const relay = "https://braciere-relay.esempio.workers.dev/credenziali-turn";
  const link = core.buildInviteLink(base, "ABCDEFGHJK", relay);
  assert.equal(link, base + "ABCDE-FGHJK",
    "il relay non viaggia più nel link/QR");
  assert.ok(!link.includes("relay=") && !link.includes("workers.dev"));
  assert.deepEqual(core.parseInvite(link),
    { code: "ABCDEFGHJK", relay: "" });
  /* invito 4.x col relay: codice valido, parametro ignorato */
  assert.deepEqual(core.parseInvite(
    base + "ABCDE-FGHJK&relay=" + encodeURIComponent(relay)),
    { code: "ABCDEFGHJK", relay: "" });
  /* endpoint con chiave in query: mai propagato, mai accettato */
  const secret = "https://x.example/turn?apiKey=segreto";
  assert.equal(core.isPublicRelayUrl(secret), false);
  assert.equal(core.buildInviteLink(base, "ABCDEFGHJK", secret),
    base + "ABCDE-FGHJK");
  assert.equal(core.parseInvite(
    base + "ABCDE-FGHJK&relay=" + encodeURIComponent(secret)).relay, "");
  /* slice-g usa lo stesso formato, con o senza argomento legacy */
  assert.equal(invite.inviteLink("ABCDEFGHJK"), link);
  assert.equal(invite.inviteLink("ABCDEFGHJK", relay), link);
  /* applicazione lato giocatore: no-op, niente salvato né letto */
  const storage = legacyStorage();
  assert.equal(core.applyInviteRelay(storage, relay), "");
  assert.deepEqual(core.turnEndpoints(storage), []);
  assert.equal(core.hasDedicatedRelayConfig(storage), false);
  core.pulisciConfigRelayLegacy(storage);
  for (const k of LEGACY_KEYS)
    assert.equal(storage.getItem(k), null, "chiave legacy rimasta: " + k);
});

/* Rilettura QR (zigzag + deinterleave): il payload deve tornare
   intero. Tabelle EC-M per le versioni usate qui sotto. */
function decodeQrPayload(qr) {
  const ALIGN = { 5: [6, 30], 7: [6, 22, 38], 8: [6, 24, 42],
                  9: [6, 26, 46] };
  const TABLE = { 5: [134, 24, 2], 7: [196, 18, 4], 8: [242, 22, 4],
                  9: [292, 22, 5] };
  const { version, size, mask, modules } = qr;
  const isFunc = Array.from({ length: size },
    () => new Array(size).fill(false));
  const setF = (x, y) => {
    if (x >= 0 && x < size && y >= 0 && y < size) isFunc[y][x] = true;
  };
  for (let i = 0; i < size; i++) { setF(6, i); setF(i, 6); }
  [[3, 3], [size - 4, 3], [3, size - 4]].forEach((c) => {
    for (let dy = -4; dy <= 4; dy++)
      for (let dx = -4; dx <= 4; dx++) setF(c[0] + dx, c[1] + dy);
  });
  const centers = ALIGN[version];
  centers.forEach((cy, iy) => centers.forEach((cx, ix) => {
    const corner = (ix === 0 && iy === 0) ||
      (ix === 0 && iy === centers.length - 1) ||
      (ix === centers.length - 1 && iy === 0);
    if (corner) return;
    for (let dy = -2; dy <= 2; dy++)
      for (let dx = -2; dx <= 2; dx++) setF(cx + dx, cy + dy);
  }));
  for (let i = 0; i <= 5; i++) setF(8, i);
  setF(8, 7); setF(8, 8); setF(7, 8);
  for (let i = 9; i < 15; i++) setF(14 - i, 8);
  for (let i = 0; i < 8; i++) setF(size - 1 - i, 8);
  for (let i = 8; i < 15; i++) setF(8, size - 15 + i);
  setF(8, size - 8);
  if (version >= 7) {
    for (let vb = 0; vb < 18; vb++) {
      setF(Math.floor(vb / 3), (vb % 3) + size - 11);
      setF((vb % 3) + size - 11, Math.floor(vb / 3));
    }
  }
  const maskBit = (x, y) => {
    switch (mask) {
      case 0: return (x + y) % 2 === 0;
      case 1: return y % 2 === 0;
      case 2: return x % 3 === 0;
      case 3: return (x + y) % 3 === 0;
      case 4: return (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0;
      case 5: { const p = x * y; return p % 2 + p % 3 === 0; }
      case 6: { const q = x * y; return (q % 2 + q % 3) % 2 === 0; }
      default: return ((x + y) % 2 + (x * y) % 3) % 2 === 0;
    }
  };
  const bits = [];
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const y = ((right + 1) & 2) === 0 ? size - 1 - vert : vert;
        if (!isFunc[y][x])
          bits.push(modules[y][x] ^ (maskBit(x, y) ? 1 : 0));
      }
    }
  }
  const cw = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
    cw.push(b);
  }
  const [total, ec, nb] = TABLE[version];
  assert.equal(cw.length, total);
  const dataLen = total - ec * nb;
  const shortLen = Math.floor(dataLen / nb);
  const longCount = dataLen % nb;
  const lens = Array.from({ length: nb },
    (_, i) => shortLen + (i >= nb - longCount ? 1 : 0));
  const blocks = lens.map(() => []);
  let idx = 0;
  for (let i = 0; i < Math.max(...lens); i++)
    for (let b = 0; b < nb; b++)
      if (i < lens[b]) blocks[b].push(cw[idx++]);
  const dbits = [];
  blocks.flat().forEach((b) => {
    for (let i = 7; i >= 0; i--) dbits.push((b >>> i) & 1);
  });
  const take = (n) => {
    let v = 0;
    for (let i = 0; i < n; i++) v = (v << 1) | dbits.shift();
    return v;
  };
  assert.equal(take(4), 4);
  const len = take(8);
  let out = "";
  for (let i = 0; i < len; i++) out += String.fromCharCode(take(8));
  return out;
}

test("5.0 QR: link invito col solo codice (versione 5) si decodifica", () => {
  const link = invite.inviteLink("ABCDEFGHJK",
    "https://braciere-relay.roblixpew.workers.dev/credenziali-turn");
  assert.equal(link,
    "https://roblixpew.github.io/braciere/sessione/#join=ABCDE-FGHJK");
  const qr = invite.qrMatrix(link);
  assert.ok(qr && qr.version === 5,
    "senza relay nel QR basta la versione 5 (prima 7-9)");
  assert.equal(decodeQrPayload(qr), link);
  /* l'encoder resta capace delle versioni alte per payload lunghi */
  const lungo = "https://esempio.invalid/" + "a".repeat(120);
  const qr8 = invite.qrMatrix(lungo);
  assert.ok(qr8 && qr8.version >= 7 && qr8.version <= 9);
  assert.equal(decodeQrPayload(qr8), lungo);
});

test("5.0 diagnostica: sanificata, percorso diretto, causa e alternative", () => {
  const version = JSON.parse(read("src-tauri/tauri.conf.json")).version;
  assert.equal(core.VERSION, version,
    "versione del nucleo allineata alla fonte unica");
  const report = core.diagReport({
    side: "giocatore", surface: "pagina Sessione (browser)",
    userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X) Safari/605",
    attempt: 2, mode: 1,
    verdict: { title: "Le due reti non si raggiungono (NAT/CGNAT)",
      advice: "Stessa Wi-Fi del DM, hotspot del telefono o riprova." },
    steps: [{ label: "Broker", status: "ok", detail: "" }],
    candidates: { host: 2, srflx: 1, relay: 0 },
    candidateErrors: [{ code: "701", host: "turn.peerjs.com" }],
    selectedPair: null,
    logLines: [
      "codice ABCDE-FGHJK peer braciere2-abcdef0123456789",
      "nome Lyra ip 192.168.1.20 url https://x.workers.dev/credenziali-turn",
      "join=ABCDE-FGHJK relay=https%3A%2F%2Fx.workers.dev credential=abc"
    ],
    secrets: ["ABCDEFGHJK", "Lyra"]
  });
  assert.ok(report.includes("Braciere " + version));
  assert.ok(report.includes("Esito: Le due reti non si raggiungono"));
  assert.ok(report.includes("Superficie: pagina Sessione"));
  assert.ok(report.includes("piattaforma: macOS"));
  assert.ok(report.includes("Rete locale")); /* hint macOS */
  assert.ok(report.includes("strategia ICE: diretta (nuova raccolta)"));
  assert.ok(report.includes("Percorso: diretto WebRTC"));
  assert.ok(report.includes("nessun relay da configurare"));
  assert.ok(report.includes("Causa fallimento diretto:"));
  assert.ok(report.includes("stessa rete Wi-Fi del DM"));
  assert.ok(report.includes("hotspot del telefono"));
  assert.ok(report.includes("701 da turn.peerjs.com"));
  for (const secret of ["ABCDE-FGHJK", "ABCDEFGHJK", "Lyra",
      "192.168.1.20", "workers.dev", "braciere2-", "credential=abc"])
    assert.ok(!report.includes(secret), "trapelato: " + secret);
  /* coppia con relay portato da un giocatore 4.x: dichiarata tale */
  const conRelay4x = core.diagReport({
    side: "DM",
    selectedPair: { local: "srflx", remote: "relay", protocol: "udp" }
  });
  assert.ok(conRelay4x.includes(
    "relay portato dal dispositivo 4.x collegato"));
  assert.ok(core.direttoFallitoTesto().includes("nessun account serve"));
  assert.ok(core.platformHints(
    core.platformInfo("Mozilla/5.0 (Windows NT 10.0) Chrome/120"))
    .some((h) => h.includes("firewall")));
  assert.ok(core.platformHints(
    core.platformInfo("Mozilla/5.0 (X11; Linux x86_64) Firefox/120",
      { webrtc: false }))
    .some((h) => h.includes("Linux")));
});

test("4.3 autoverifica ICE: raccolta candidati con RTC iniettato", async () => {
  class FakePC {
    constructor(cfg) { this.cfg = cfg; this.listeners = {}; }
    addEventListener(ev, fn) { this.listeners[ev] = fn; }
    createDataChannel() {}
    createOffer() { return Promise.resolve({}); }
    setLocalDescription() {
      const cand = this.listeners.icecandidate;
      cand({ candidate: { candidate: "candidate:1 1 udp 1 10.0.0.1 9 typ host" } });
      cand({ candidate: { candidate: "candidate:2 1 udp 1 1.2.3.4 9 typ relay" } });
      this.listeners.icecandidateerror(
        { errorCode: 701, url: "turn:eu-0.turn.peerjs.com:3478" });
      cand({ candidate: null });
      return Promise.resolve();
    }
    close() {}
  }
  const r = await core.gatherIceCandidates({
    iceServers: DEDICATED, relayOnly: true, RTCPeerConnection: FakePC });
  assert.equal(r.counts.host, 1);
  assert.equal(r.counts.relay, 1);
  assert.equal(r.gathered, true);
  assert.deepEqual(r.errors, [{ code: "701", host: "eu-0.turn.peerjs.com" }]);
  assert.ok(!JSON.stringify(r).includes("10.0.0.1"), "niente IP");
});

test("5.0 superfici: etichetta diretta unica, CSP broker/STUN, iframe", async () => {
  assert.equal(core.RELAY_LABEL,
    "Collegamento diretto (nessuna impostazione)");
  /* pannello DM (ex box relay): stessa etichetta, nessun wrap morto */
  const h = read("src/js/slice-h-turn.js");
  assert.ok(h.includes(core.RELAY_LABEL));
  assert.ok(!h.includes("sessionPeerOptions=function"));
  assert.ok(!h.includes("sessionFetchTurnServers=function"));
  /* pagina Sessione: etichetta e opzioni dal nucleo condiviso,
     mai la predefinita PeerJS coi TURN morti come fallback */
  const proto = read("src/session/js/protocol.js");
  assert.ok(proto.includes("RELAY_LABEL: Core.RELAY_LABEL"));
  assert.ok(!proto.includes("Promise.resolve({ debug: 0 })"),
    "fallback senza config = TURN PeerJS morti di nuovo in lista");
  assertDirect(await SP.peerOptions(1), "pagina Sessione mode 1");
  assertDirect(await SP.peerOptions(2), "pagina Sessione mode 2");
  assert.equal(SP.RELAY_LABEL, core.RELAY_LABEL);
  assert.equal(SP.hasDedicatedRelay(), false);
  assert.deepEqual(SP.ICE_MODE_NAMES, core.ICE_MODE_NAMES);
  /* pagina Sessione: niente box relay da configurare/provare */
  const sessionHtml = read("src/session/index.html");
  assert.ok(sessionHtml.includes("Il collegamento è diretto"));
  assert.ok(!sessionHtml.includes('id="turnEndpoint"'));
  assert.ok(!sessionHtml.includes('id="turnTestBtn"'));
  /* CSP desktop: segnalazione PeerJS e STUN devono passare */
  const csp = JSON.parse(read("src-tauri/tauri.conf.json"))
    .app.security.csp;
  for (const needle of ["wss://0.peerjs.com",
      "stun://stun.l.google.com:19302",
      "stun://stun1.l.google.com:19302",
      "stun://stun.cloudflare.com:3478"])
    assert.ok(csp.includes(needle), "CSP manca " + needle);
  assert.ok(read("dist/index.html")
    .includes('frame.allow = "microphone; camera; autoplay"'));
});
