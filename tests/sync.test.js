"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const sync = require("../modules/sync.js");
const snap = require("../modules/snapshot.js");
const combat = require("../modules/combat.js");
const stateMod = require("../modules/state.js");

function setup() {
  const st = stateMod.sanitizeState(
    JSON.parse(JSON.stringify(stateMod.defaultState())));
  combat.configure({ state: st, hooks: {} });
  snap.configure({ state: st });
  const sent = [];
  const dm = { active: true, code: "ABCDEFGHJK", players: {}, blocked: {},
    seq: 0, moveLock: false, moveLimit: 0, lastSnap: null, lastFp: null };
  sync.configure({ state: st, dmSession: dm, hooks: {
    sessionSend: (p, msg) => sent.push({ p, msg }) } });
  return { st, dm, sent };
}
function player(extra) {
  return Object.assign({ connId: "c1", name: "Giocatore", hello: false,
    msgTimes: [], lastRollAt: 0, lastMoveAt: 0, charId: null,
    locked: false, conn: { close() {} } }, extra || {});
}
function hello(ctx, p, name) {
  sync.sessionHandlePlayerData(p,
    { v: 1, t: "hello", code: "ABCDE-FGHJK", clientId: "dev1",
      name: name || "Mauro" });
  return p;
}

test("codici: formato, validazione, peer id deterministico", async () => {
  assert.equal(sync.sessionFormatCode("ABCDEFGHJK"), "ABCDE-FGHJK");
  assert.equal(sync.sessionNormalizeCode("abcde-fghjk"), "ABCDEFGHJK");
  assert.equal(sync.sessionCodeValid("ABCDEFGHJK"), true);
  assert.equal(sync.sessionCodeValid("ABCDEFGHJI"), false); /* I esclusa */
  assert.equal(sync.sessionCodeValid("ABC"), false);
  const a = await sync.sessionPeerId("ABCDEFGHJK");
  const b = await sync.sessionPeerId("ABCDEFGHJK");
  assert.equal(a, b);
  assert.match(a, /^braciere2-[0-9a-f]{40}$/);
  assert.notEqual(a, await sync.sessionPeerId("ABCDEFGHJ2"));
});

test("hello: benvenuto+snapshot, codice sbagliato rifiutato", () => {
  const ctx = setup();
  const p = hello(ctx, player());
  assert.equal(p.hello, true);
  assert.equal(p.name, "Mauro");
  assert.deepEqual(ctx.sent.map(s => s.msg.t), ["welcome", "snapshot"]);
  assert.equal(ctx.sent[1].msg.v, sync.SESSION_PROTO);
  assert.ok(ctx.sent[1].msg.snap.tokens.length > 0);

  const ctx2 = setup();
  const bad = player();
  sync.sessionHandlePlayerData(bad,
    { v: 1, t: "hello", code: "ZZZZZZZZZZ", clientId: "dev9" });
  assert.equal(bad.hello, false);
  assert.deepEqual(ctx2.sent.map(s => s.msg.t), ["reject"]);
  assert.equal(ctx2.sent[0].msg.reason, "codice");
});

test("prima dell'hello e protocollo sbagliato: ignorati", () => {
  const ctx = setup();
  const p = player();
  sync.sessionHandlePlayerData(p, { v: 1, t: "roll", formula: "1d20" });
  sync.sessionHandlePlayerData(p, { v: 99, t: "hello",
    code: "ABCDEFGHJK", clientId: "d" });
  sync.sessionHandlePlayerData(p, { t: "hello" });
  assert.equal(ctx.sent.length, 0);
  assert.equal(p.hello, false);
});

test("ping/pong e messaggi ignoti ignorati (sola lettura)", () => {
  const ctx = setup();
  const p = hello(ctx, player());
  ctx.sent.length = 0;
  sync.sessionHandlePlayerData(p, { v: 1, t: "ping", ts: 123 });
  sync.sessionHandlePlayerData(p, { v: 1, t: "dammi-tutto" });
  assert.deepEqual(ctx.sent.map(s => s.msg.t), ["pong"]);
  assert.equal(ctx.sent[0].msg.ts, 123);
});

test("roll giocatore: validato, in history, rate limit 2s", () => {
  const ctx = setup();
  const p = hello(ctx, player());
  ctx.sent.length = 0;
  sync.sessionHandlePlayerData(p,
    { v: 1, t: "roll", formula: "2d6+3", name: "<b>Danni</b>" });
  const ack = ctx.sent.find(s => s.msg.t === "roll-ack").msg;
  assert.equal(ack.ok, true);
  assert.ok(ack.total >= 5 && ack.total <= 15);
  assert.equal(ack.name, "Danni");
  assert.equal(ctx.st.history[0].name, "Danni");
  /* subito dopo: rate limit */
  ctx.sent.length = 0;
  sync.sessionHandlePlayerData(p, { v: 1, t: "roll", formula: "1d20" });
  assert.equal(ctx.sent[0].msg.ok, false);
  assert.match(ctx.sent[0].msg.msg, /due secondi/);
  /* formule fuori scala rifiutate (dopo aver azzerato il rate limit) */
  for (const f of ["1d1000", "21d6", "1d20+1000", "xyz", "0d6"]) {
    p.lastRollAt = 0; ctx.sent.length = 0;
    sync.sessionHandlePlayerData(p, { v: 1, t: "roll", formula: f });
    assert.equal(ctx.sent[0].msg.ok, false, f);
  }
});

test("move: solo la propria pedina, clamp mappa, lock, limite distanza", () => {
  const ctx = setup();
  const p = hello(ctx, player());
  const c = ctx.st.characters[0];
  p.charId = c.id;
  c.token = { x: 400, y: 400 };
  ctx.sent.length = 0;
  sync.sessionHandlePlayerData(p,
    { v: 1, t: "move", x: 99999, y: -50, final: true });
  assert.equal(c.token.x, ctx.st.map.w - 24);
  assert.equal(c.token.y, 24);
  assert.equal(ctx.sent.find(s => s.msg.t === "move-ack").msg.ok, true);
  /* lock DM */
  ctx.dm.moveLock = true; p.lastMoveAt = 0; ctx.sent.length = 0;
  sync.sessionHandlePlayerData(p, { v: 1, t: "move", x: 100, y: 100,
    final: true });
  assert.equal(ctx.sent[0].msg.ok, false);
  ctx.dm.moveLock = false;
  /* senza assegnazione */
  const p2 = hello(ctx, player({ connId: "c2" }), "Altro");
  p2.clientId = "dev2";
  ctx.sent.length = 0;
  sync.sessionHandlePlayerData(p2, { v: 1, t: "move", x: 1, y: 1,
    final: true });
  assert.match(ctx.sent[0].msg.msg, /Nessun personaggio/);
  /* limite 2 quadretti: rilascio oltre -> torna all'ancora */
  ctx.dm.moveLimit = 2;
  c.token = { x: 400, y: 400 };
  p.moveAnchor = null; p.lastMoveAt = 0; ctx.sent.length = 0;
  sync.sessionHandlePlayerData(p, { v: 1, t: "move", x: 900, y: 400,
    final: true });
  assert.deepEqual(c.token, { x: 400, y: 400 });
  assert.match(ctx.sent[0].msg.msg, /Troppo lontano/);
});

test("flood: oltre 40 messaggi/10s reject e chiusura", () => {
  const ctx = setup();
  const p = hello(ctx, player());
  let closed = false;
  p.conn = { close() { closed = true; } };
  ctx.sent.length = 0;
  for (let i = 0; i < 45; i++)
    sync.sessionHandlePlayerData(p, { v: 1, t: "ping", ts: i });
  assert.ok(ctx.sent.some(s => s.msg.t === "reject" &&
    s.msg.reason === "troppi-messaggi"));
  assert.equal(closed, true);
});

test("sessionPersonalize: solo la propria scheda, magie preparate", () => {
  const ctx = setup();
  const c = ctx.st.characters[0];
  c.spells = [{ name: "Preparata", level: 1, formula: "1d8", prepared: true },
              { name: "Segreta", level: 2, formula: "2d6", prepared: false }];
  const base = snap.buildPlayerSnapshot();
  const out = sync.sessionPersonalize({ charId: c.id, locked: false }, base);
  assert.equal(out.you.charId, c.id);
  assert.equal(out.you.sheet.hp, c.hp);
  assert.deepEqual(out.you.sheet.spells.map(s => s.name), ["Preparata"]);
  assert.equal(base.you, undefined);           /* snapshot base intatto */
  const anon = sync.sessionPersonalize({ charId: null }, base);
  assert.equal(anon.you, null);
});

test("sessionNetSnapshot: immagine mappa omessa se già ricevuta", () => {
  setup();
  const img = "data:image/png;base64," + "A".repeat(1000);
  const base = { map: { image: img }, tokens: [], handouts: [] };
  const p = { lastImageKey: "" };
  const first = sync.sessionNetSnapshot(p, base);
  assert.equal(first.map.image, img);
  p.lastImageKey = p._pendingImageKey;         /* come fa sessionSend */
  const second = sync.sessionNetSnapshot(p, base);
  assert.equal(second.map.image, "");
  assert.equal(second.map.imageOmittedNet, true);
  assert.equal(base.map.image, img);           /* originale intatto */
});

test("backoff e piano retry", () => {
  assert.equal(sync.v22BackoffMs(1, () => 0), 1500);
  assert.ok(sync.v22BackoffMs(3, () => 0.5) > sync.v22BackoffMs(1, () => 0.5));
  assert.ok(sync.v22BackoffMs(99, () => 1) <= 31000);
  assert.equal(sync.v22ModeForAttempt(1), 0);
  assert.equal(sync.v22ModeForAttempt(2), 1);
  const fatal = sync.v22RetryPlan({ side: "giocatore", failedAttempt: 1,
    errorType: "codice" });
  assert.equal(fatal.shouldRetry, false);
  assert.equal(fatal.fatal, true);
  const exhausted = sync.v22RetryPlan({ side: "DM", failedAttempt: 6 });
  assert.equal(exhausted.exhausted, true);
  const again = sync.v22RetryPlan({ side: "giocatore", failedAttempt: 9,
    welcomedOnce: true, rand: () => 0 });
  assert.equal(again.shouldRetry, true);       /* riconnessione: sempre */
  const ice = sync.v22RetryPlan({ side: "giocatore", failedAttempt: 1,
    phase: "ice" });
  assert.equal(ice.delayMs, 800);
});

test("map-ping: validazione DM, nebbia non ritrasmessa, store, throttle", () => {
  const ctx = { mapW: 1600, mapH: 1100, now: 100000, hello: true };
  const ok = sync.v22PingValidate({ t: "map-ping", x: 10.6, y: 20 }, ctx);
  assert.equal(ok.ok, true);
  assert.equal(ok.x, 11);
  assert.equal(ok.broadcast, true);
  const fogged = sync.v22PingValidate({ t: "map-ping", x: 10, y: 20 },
    Object.assign({}, ctx, { fogged: true }));
  assert.equal(fogged.broadcast, false);
  assert.equal(sync.v22PingValidate({ t: "map-ping", x: 10, y: 20 },
    Object.assign({}, ctx, { hello: false })).code, "non-ammesso");
  assert.equal(sync.v22PingValidate({ t: "map-ping", x: 9999, y: 20 },
    ctx).code, "fuori-mappa");
  assert.equal(sync.v22PingValidate({ t: "map-ping", x: 10, y: 20 },
    Object.assign({}, ctx, { lastPingAt: 99000 })).code, "troppo-frequente");
  const inc = sync.v22PingValidateIncoming(
    { t: "map-ping", x: 5, y: 6, from: "<i>A</i>", role: "dm",
      color: "red" }, ctx);
  assert.equal(inc.ok, true);
  /* v22PingCleanName toglie i caratteri <> ma non i tag interi
     (a differenza di cleanRollName): il nome resta testo inerte */
  assert.equal(inc.ping.from, "i A /i");
  assert.equal(inc.ping.color, "#b44d18");
  const store = sync.v22PingStoreNew();
  for (let i = 0; i < 15; i++)
    sync.v22PingStoreAdd(store, { id: "p" + i, x: i, y: i }, 1000 + i);
  assert.equal(store.items.length, 12);        /* tetto attivi */
  assert.equal(sync.v22PingStorePrune(store, 100000).length, 0);
  const th = sync.v22PingThrottleNew(2000);
  assert.equal(sync.v22PingThrottleTry(th, 1000).ok, true);
  assert.equal(sync.v22PingThrottleTry(th, 1500).ok, false);
  assert.equal(sync.v22PingThrottleTry(th, 3000).ok, true);
});
