/* Braciere 4.3 — fix sessione: DM sempre modalità 0, relay dedicato
   mai scartato, TURN morti declassati/rimossi, fetch endpoint
   parallela, invito QR/link con relay, diagnostica sanificata. */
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

function storageMock(init) {
  const map = new Map(Object.entries(init || {}));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    _map: map
  };
}
const DEDICATED = [{
  urls: ["turn:turn.cloudflare.com:3478",
         "turns:turn.cloudflare.com:443?transport=tcp"],
  username: "temporaneo", credential: "temporanea"
}];
function fetchOk(servers) {
  return () => Promise.resolve({
    ok: true, status: 200,
    json: () => Promise.resolve({ iceServers: servers, ttl: 3600 })
  });
}
function urlsOf(options) {
  return options.config.iceServers.flatMap((s) =>
    Array.isArray(s.urls) ? s.urls : [s.urls]);
}

test("4.3 modalità: senza dedicato, 0/1 lista completa e 2 predefinita", async () => {
  const storage = storageMock();
  const o0 = await core.peerOptions(0, { storage, fetchFn: fetchOk([]) });
  assert.ok(urlsOf(o0).some((u) => u.startsWith("stun:")));
  assert.equal(o0.config.iceTransportPolicy, undefined);
  const o1 = await core.peerOptions(1, { storage, fetchFn: fetchOk([]) });
  assert.equal(o1.config.iceTransportPolicy, "relay");
  const o2 = await core.peerOptions(2, { storage, fetchFn: fetchOk([]) });
  assert.deepEqual(o2, { debug: 0 });
  /* TURN morti ultimi in lista, dichiarati inaffidabili */
  const urls = urlsOf(o0);
  const firstDead = urls.findIndex((u) => core.isDeadTurnUrl(u));
  assert.ok(firstDead > 0);
  assert.ok(urls.slice(firstDead).every((u) => core.isDeadTurnUrl(u)),
    "i TURN morti devono stare in fondo");
});

test("4.3 modalità 2: relay dedicato MAI scartato (pagina Sessione inclusa)", async () => {
  const storage = storageMock({
    [core.TURN_ENDPOINT_KEY]: "https://relay.example.workers.dev/credenziali-turn"
  });
  const o2 = await core.peerOptions(2,
    { storage, fetchFn: fetchOk(DEDICATED), cache: { at: 0, servers: [] } });
  assert.ok(o2.config, "mode 2 con dedicato non deve essere predefinita PeerJS");
  assert.equal(o2.config.iceTransportPolicy, "relay");
  assert.ok(urlsOf(o2).some((u) => u.includes("turn.cloudflare.com")));
  assert.ok(!urlsOf(o2).some((u) => core.isDeadTurnUrl(u)),
    "con dedicato attivo i TURN morti escono dalla lista");
});

test("4.3 modalità 2: endpoint configurato ma irraggiungibile = lista completa", async () => {
  const storage = storageMock({
    [core.TURN_ENDPOINT_KEY]: "https://relay.example.workers.dev/credenziali-turn"
  });
  const fetchFail = () => Promise.reject(new Error("rete"));
  const o2 = await core.peerOptions(2,
    { storage, fetchFn: fetchFail, cache: { at: 0, servers: [] } });
  assert.ok(o2.config, "niente predefinita che scarta il dedicato");
  assert.equal(o2.config.iceTransportPolicy, undefined);
  assert.ok(urlsOf(o2).some((u) => u.startsWith("stun:")));
});

test("4.3 DM: sempre modalità 0, broker non fa escalare la strategia", async () => {
  const storage = storageMock({
    [core.TURN_ENDPOINT_KEY]: "https://relay.example.workers.dev/credenziali-turn"
  });
  const dm = await core.dmPeerOptions(
    { storage, fetchFn: fetchOk(DEDICATED), cache: { at: 0, servers: [] } });
  assert.equal(dm.config.iceTransportPolicy, undefined);
  assert.ok(urlsOf(dm).some((u) => u.startsWith("stun:")));
  assert.ok(urlsOf(dm).some((u) => u.includes("turn.cloudflare.com")));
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
});

test("4.3 giocatore: strategia avanza solo su evidenza ICE/canale", () => {
  assert.equal(core.modeAdvancesOnPhase("broker"), false);
  assert.equal(core.modeAdvancesOnPhase("id"), false);
  assert.equal(core.modeAdvancesOnPhase("welcome"), false);
  assert.equal(core.modeAdvancesOnPhase("ice"), true);
  assert.equal(core.modeAdvancesOnPhase("canale"), true);
  assert.deepEqual([0, 1, 2, 3].map(core.playerModeForAttempt), [0, 1, 2, 0]);
});

test("4.3 fetch endpoint: parallela, merge, timeout breve", async () => {
  const storage = storageMock();
  core.saveTurnEndpoints(storage, [
    "https://lento.example.workers.dev/credenziali-turn",
    "https://veloce.example.workers.dev/credenziali-turn"
  ]);
  const calls = [];
  const fetchFn = (url) => {
    calls.push(url);
    if (url.includes("lento"))
      return new Promise((res) => setTimeout(() => res({
        ok: true, status: 200,
        json: () => Promise.resolve({ iceServers: [{
          urls: ["turn:turn.example.net:3478"],
          username: "u", credential: "c" }] })
      }), 120));
    return Promise.resolve({
      ok: true, status: 200,
      json: () => Promise.resolve({ iceServers: DEDICATED, ttl: 3600 })
    });
  };
  const t0 = Date.now();
  const servers = await core.fetchTurnServers(
    { storage, fetchFn, cache: { at: 0, servers: [] } });
  assert.equal(calls.length, 2, "entrambi gli endpoint interrogati");
  assert.ok(Date.now() - t0 < 400, "parallelo, non sequenziale");
  assert.ok(core.hasDedicatedTurn(servers));
  assert.equal(servers.length, 2, "merge dei due provider");

  /* timeout: endpoint che non risponde non blocca l'avvio */
  const hanging = (url, opts) => new Promise((_, reject) => {
    if (opts && opts.signal)
      opts.signal.addEventListener("abort",
        () => reject(new Error("abort")));
  });
  const t1 = Date.now();
  const none = await core.fetchTurnServers({
    storage, fetchFn: hanging, timeoutMs: 40,
    cache: { at: 0, servers: [] }
  });
  assert.deepEqual(none, []);
  assert.ok(Date.now() - t1 < 1000);
});

test("4.3 invito: QR/link propagano il relay pubblico, mai segreti", () => {
  const base = "https://roblixpew.github.io/braciere/sessione/#join=";
  const relay = "https://braciere-relay.esempio.workers.dev/credenziali-turn";
  const link = core.buildInviteLink(base, "ABCDEFGHJK", relay);
  assert.equal(link, base + "ABCDE-FGHJK&relay=" + encodeURIComponent(relay));
  assert.deepEqual(core.parseInvite(link),
    { code: "ABCDEFGHJK", relay });
  /* endpoint con chiave in query: non propagato */
  const secret = "https://x.example/turn?apiKey=segreto";
  assert.equal(core.isPublicRelayUrl(secret), false);
  assert.equal(core.buildInviteLink(base, "ABCDEFGHJK", secret),
    base + "ABCDE-FGHJK");
  assert.equal(core.parseInvite(
    base + "ABCDE-FGHJK&relay=" + encodeURIComponent(secret)).relay, "");
  /* slice-g usa lo stesso formato */
  assert.equal(invite.inviteLink("ABCDEFGHJK", relay), link);
  /* applicazione lato giocatore: salvato in testa, riserve conservate */
  const storage = storageMock();
  core.saveTurnEndpoints(storage, ["https://riserva.example/turn"]);
  assert.equal(core.applyInviteRelay(storage, relay), relay);
  assert.deepEqual(core.turnEndpoints(storage),
    [relay, "https://riserva.example/turn"]);
  assert.equal(storage.getItem(core.TURN_ENDPOINT_KEY), relay);
});

test("4.3 QR: link invito col relay (versione 8) si decodifica", () => {
  const link = invite.inviteLink("ABCDEFGHJK",
    "https://braciere-relay.roblixpew.workers.dev/credenziali-turn");
  assert.ok(link.length > 106, "oltre la vecchia versione 6");
  const qr = invite.qrMatrix(link);
  assert.ok(qr && qr.version >= 7 && qr.version <= 9);
  /* rilettura zigzag + deinterleave: il payload deve tornare intero */
  const ALIGN = { 7: [6, 22, 38], 8: [6, 24, 42], 9: [6, 26, 46] };
  const TABLE = { 7: [196, 18, 4], 8: [242, 22, 4], 9: [292, 22, 5] };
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
  for (let vb = 0; vb < 18; vb++) {
    setF(Math.floor(vb / 3), (vb % 3) + size - 11);
    setF((vb % 3) + size - 11, Math.floor(vb / 3));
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
  assert.equal(out, link);
});

test("4.3 diagnostica: sanificata, con verdetto/superficie/hint", () => {
  const report = core.diagReport({
    side: "giocatore", surface: "pagina Sessione (browser)",
    userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X) Safari/605",
    attempt: 2, mode: 1,
    verdict: { title: "ICE fallito", advice: "Prova il relay." },
    dedicatedRelay: false,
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
  assert.ok(report.includes("Esito: ICE fallito"));
  assert.ok(report.includes("Superficie: pagina Sessione"));
  assert.ok(report.includes("piattaforma: macOS"));
  assert.ok(report.includes("Rete locale")); /* hint macOS */
  assert.ok(report.includes("strategia ICE: relay forzato"));
  assert.ok(report.includes("701 da turn.peerjs.com"));
  for (const secret of ["ABCDE-FGHJK", "ABCDEFGHJK", "Lyra",
      "192.168.1.20", "workers.dev", "braciere2-", "credential=abc"])
    assert.ok(!report.includes(secret), "trapelato: " + secret);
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

test("4.3 superfici: etichetta relay unica, Prova relay, CSP, iframe", () => {
  assert.ok(read("src/session/index.html").includes(core.RELAY_LABEL));
  assert.ok(read("src/session/index.html").includes('id="turnTestBtn"'));
  assert.ok(read("src/session/js/app.js").includes("function testRelay()"));
  assert.ok(read("src/js/slice-h-turn.js").includes("RELAY_LABEL"));
  /* wrap morti rimossi da slice-h */
  const h = read("src/js/slice-h-turn.js");
  assert.ok(!h.includes("sessionPeerOptions=function"));
  assert.ok(!h.includes("sessionFetchTurnServers=function"));
  const csp = JSON.parse(read("src-tauri/tauri.conf.json"))
    .app.security.csp;
  for (const needle of ["turns://turn.cloudflare.com:5349",
      "turn://turn.cloudflare.com:5349", "https://*.metered.ca",
      "turns://*.metered.ca:443"])
    assert.ok(csp.includes(needle), "CSP manca " + needle);
  assert.ok(read("dist/index.html")
    .includes('frame.allow = "microphone; camera; autoplay"'));
});
