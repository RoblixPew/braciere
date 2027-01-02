"use strict";
/* 4.3.0 fix dadi: macchina a stati pura (modulo gesto, nessuna
   dipendenza DOM/WebGL) + regressioni di wiring sui sorgenti.
   Bug Mauro: dadi non agitabili se il lancio precedente non era
   finito / dadi non a terra; dado nuovo selezionato non agitabile. */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const gesto = require("../src/js/sheets/07-dadi-gesto.js");
const flow = () => gesto.createDiceFlow();
const src = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8");

/* ---------- niente latch nell'ingresso in hold ---------- */

test("shouldEnterHold: durante il volo si puo' afferrare", () => {
  assert.equal(gesto.shouldEnterHold({
    enabled: true, rolling: true, holding: false,
    flickCandidate: false, t0: 0, now: gesto.HOLD_MS, maxDistPx: 0
  }), true);
});

test("shouldEnterHold: movimento >72px non latcha piu' (regressione flick)", () => {
  assert.equal(gesto.shouldEnterHold({
    enabled: true, rolling: true, holding: false,
    flickCandidate: true, t0: 0, now: gesto.HOLD_MS + 50,
    maxDistPx: 400
  }), true);
  assert.equal(gesto.shouldEnterHold({
    enabled: true, rolling: false, holding: false,
    flickCandidate: true, t0: 0, now: gesto.HOLD_MS + 50,
    maxDistPx: 400
  }), true);
});

test("shouldEnterHold: flick rapido e stati invalidi restano fuori", () => {
  const base = { enabled: true, rolling: false, holding: false,
                 flickCandidate: false, t0: 1000, maxDistPx: 0 };
  assert.equal(gesto.shouldEnterHold(
    { ...base, now: 1000 + gesto.HOLD_MS - 1 }), false);
  assert.equal(gesto.shouldEnterHold(
    { ...base, enabled: false, now: 9999 }), false);
  assert.equal(gesto.shouldEnterHold(
    { ...base, holding: true, now: 9999 }), false);
  assert.equal(gesto.shouldEnterHold(null), false);
});

/* ---------- selezione durante il lancio: coda, non perdita ---------- */

test("select durante il volo va in coda e compare a dadi fermi", () => {
  const f = flow();
  f.rollStart({});
  assert.deepEqual(f.select("1d20"), { action: "queue", formula: "1d20" });
  assert.equal(f.snapshot().pendingPreview, "1d20");
  assert.deepEqual(f.rollFinish(),
    { action: "showPreview", formula: "1d20" });
  assert.equal(f.snapshot().holdOwner, "preview");
  assert.equal(f.snapshot().pendingPreview, "");
});

test("select in coda: vince l'ultima selezione; svuotare cancella la coda", () => {
  const f = flow();
  f.rollStart({});
  f.select("1d6");
  f.select("2d6");
  assert.deepEqual(f.rollFinish(), { action: "showPreview", formula: "2d6" });
  const g = flow();
  g.rollStart({});
  g.select("1d6");
  assert.deepEqual(g.select(""), { action: "clear" });
  assert.deepEqual(g.rollFinish(), { action: "none", formula: "" });
});

test("select a dadi fermi mostra subito l'anteprima", () => {
  const f = flow();
  assert.deepEqual(f.select("1d8"), { action: "preview", formula: "1d8" });
  assert.equal(f.snapshot().prepared, "1d8");
});

test("previewShown durante il volo non interrompe: va in coda", () => {
  const f = flow();
  f.setPrepared("1d12");
  f.rollStart({ fromPlayer: true });
  assert.equal(f.previewShown("1d12").action, "queue");
  assert.equal(f.snapshot().rolling, true);
  assert.equal(f.rollFinish().action, "showPreview");
});

/* ---------- afferrare durante il volo: interruzione esplicita ---------- */

test("grab durante il volo interrompe e prende i dadi in mano", () => {
  for (const owner of ["tray", "button"]) {
    const f = flow();
    f.setPrepared("1d20");
    f.rollStart({ fromPlayer: true });
    assert.deepEqual(f.grab(owner), { interrupt: true, owner });
    const s = f.snapshot();
    assert.equal(s.rolling, false);
    assert.equal(s.holdOwner, owner);
    assert.equal(s.lastCancelReason, "afferra");
  }
});

test("grab a dadi fermi non interrompe nulla", () => {
  const f = flow();
  assert.deepEqual(f.grab("tray"), { interrupt: false, owner: "tray" });
});

test("solo il proprietario chiude la presa (preview/button/tray)", () => {
  const f = flow();
  f.setPrepared("1d20");
  f.grab("tray");
  assert.equal(f.holdEnd("button", { cancelled: true }).action, "ignored");
  assert.equal(f.snapshot().holdOwner, "tray");
  assert.equal(f.holdEnd("preview", { cancelled: true }).action, "ignored");
  assert.equal(f.snapshot().holdOwner, "tray");
});

test("annullo presa (Escape/blur/pointercancel) ripristina l'anteprima", () => {
  const f = flow();
  f.setPrepared("2d6");
  f.grab("button");
  assert.deepEqual(f.holdEnd("button", { cancelled: true }),
    { action: "restorePreview", formula: "2d6" });
  assert.equal(f.snapshot().holdOwner, "preview");
  assert.equal(f.snapshot().prepared, "2d6"); /* resta pronto */
});

test("rilascio con lancio non ripristina l'anteprima", () => {
  const f = flow();
  f.setPrepared("2d6");
  f.grab("tray");
  assert.deepEqual(f.holdEnd("tray", { cancelled: false }),
    { action: "none", formula: "" });
  assert.equal(f.snapshot().holdOwner, null);
});

test("fine lancio con mano nel vassoio: coda tenuta, annullo la ripristina", () => {
  const f = flow();
  f.rollStart({});
  f.select("1d20");
  f.grab("tray"); /* interrompe: rolling false */
  assert.equal(f.rollFinish().action, "none");
  assert.equal(f.snapshot().pendingPreview, "1d20");
  assert.deepEqual(f.holdEnd("tray", { cancelled: true }),
    { action: "restorePreview", formula: "1d20" });
});

/* ---------- ciclo prepared centralizzato ---------- */

test("tiro esplicito non da preparato azzera la barra", () => {
  const f = flow();
  f.setPrepared("1d20");
  const r = f.rollStart({}); /* scheda/mostro/magia/iniziativa/reroll */
  assert.equal(r.clearPrepared, true);
  assert.equal(f.snapshot().prepared, "");
});

test("tiro da preparato lo consuma senza doppio azzeramento", () => {
  const f = flow();
  f.setPrepared("1d20");
  const r = f.rollStart({ fromPrepared: true });
  assert.equal(r.clearPrepared, false);
  assert.equal(f.snapshot().prepared, "");
});

test("tiro giocatore non tocca preparato ne' coda", () => {
  const f = flow();
  f.rollStart({});
  f.select("1d20"); /* in coda durante il volo */
  const r = f.rollStart({ fromPlayer: true });
  assert.equal(r.clearPrepared, false);
  assert.equal(r.interruptedPrevious, true);
  assert.equal(f.snapshot().prepared, "1d20");
  assert.equal(f.snapshot().pendingPreview, "1d20");
  assert.equal(f.rollFinish().action, "showPreview");
});

test("nuovo tiro durante il volo segnala l'interruzione del precedente", () => {
  const f = flow();
  assert.equal(f.rollStart({}).interruptedPrevious, false);
  assert.equal(f.rollStart({}).interruptedPrevious, true);
});

/* ---------- shake telefono ---------- */

test("shake: preparato durante il volo interrompe e lancia", () => {
  const f = flow();
  f.setPrepared("1d20");
  f.rollStart({ fromPlayer: true });
  assert.deepEqual(f.shake(), { action: "interrupt-launch" });
});

test("shake: senza preparato durante il volo solo feedback", () => {
  const f = flow();
  f.rollStart({});
  assert.deepEqual(f.shake(), { action: "feedback" });
  assert.equal(f.snapshot().rolling, true); /* tiro intatto */
});

test("shake: a dadi fermi lancia; in mano solo feedback", () => {
  const f = flow();
  assert.deepEqual(f.shake(), { action: "launch" });
  f.setPrepared("1d20");
  f.grab("button");
  assert.deepEqual(f.shake(), { action: "feedback" });
});

/* ---------- interruzione / context-lost: nessun risultato ---------- */

test("cancel e' idempotente e registra il motivo", () => {
  const f = flow();
  assert.equal(f.cancel("afferra").cancelled, false);
  f.rollStart({});
  assert.deepEqual(f.cancel("sostituito"),
    { cancelled: true, reason: "sostituito" });
  assert.equal(f.cancel("sostituito").cancelled, false);
  assert.equal(f.snapshot().rolling, false);
});

test("contextLost annulla senza risultato e svuota coda/presa", () => {
  const f = flow();
  f.rollStart({});
  f.select("1d20");
  const r = f.contextLost();
  assert.equal(r.cancelled, true);
  const s = f.snapshot();
  assert.equal(s.rolling, false);
  assert.equal(s.pendingPreview, "");
  assert.equal(s.holdOwner, null);
  assert.equal(s.lastCancelReason, "webgl");
  /* nessuna anteprima fantasma dopo la perdita del contesto */
  assert.equal(f.rollFinish().action, "none");
});

test("la macchina non decide mai valori: solo azioni di flusso", () => {
  const f = flow();
  f.setPrepared("4d6kh3");
  const outs = [f.select("4d6kh3"), f.rollStart({ fromPrepared: true }),
                f.rollFinish(), f.grab("tray"), f.shake(),
                f.holdEnd("tray", { cancelled: true }), f.cancel("x")];
  for (const o of outs) {
    assert.ok(!("total" in o) && !("value" in o) && !("values" in o),
      JSON.stringify(o));
  }
});

/* ---------- regressioni di wiring sui sorgenti ---------- */

test("wiring: holdStart durante il volo interrompe via cancelRoll", () => {
  const d3 = src("src/js/core/05-dadi-3d.js");
  assert.ok(d3.includes("window.__braciereCancelRoll(\"afferra\")"));
  assert.ok(d3.includes("owner: owner || \"preview\""));
  assert.ok(d3.includes("Tiro interrotto, nessun risultato"));
  /* proprietario: move/cancel di un altro owner ignorati */
  assert.ok(d3.includes("if(owner && holdPreview.owner !== owner) return;"));
  assert.ok(d3.includes("if(owner && holdPreview.owner !== owner) return false;"));
});

test("wiring: context-lost non legge i dadi in volo", () => {
  const d3 = src("src/js/core/05-dadi-3d.js");
  const i = d3.indexOf("webglcontextlost");
  const handler = d3.slice(i, i + 900);
  assert.ok(!handler.includes("DiceEngine.read"), handler);
  assert.ok(handler.includes("__braciereCancelRoll(\"webgl\")"));
});

test("wiring: cancelRoll invalida il token e notifica cancelled", () => {
  const d = src("src/js/core/04-dadi.js");
  assert.ok(d.includes("function cancelRoll(reason)"));
  assert.ok(d.includes("rollToken++;"));
  assert.ok(d.includes("phase:\"cancelled\""));
  assert.ok(d.includes("window.__braciereOnRollCancelled"));
  assert.ok(d.includes("notifyRollEnd({ cancelled:false })"));
  /* ciclo prepared: esplicito azzera, giocatore no */
  assert.ok(d.includes("__braciereClearPrepared"));
  assert.ok(d.includes("cancelRoll(\"sostituito\")"));
});

test("wiring: selezione in coda e flush a dadi fermi (slice-f)", () => {
  const f = src("src/js/slice-f-misc.js");
  assert.ok(f.includes("pendingPreview = formula;"));
  assert.ok(f.includes("function flushPendingPreview(info)"));
  assert.ok(f.includes("G.__braciereFlushPendingPreview"));
  assert.ok(f.includes("G.__braciereRestorePreparedPreview"));
  assert.ok(f.includes("fromPrepared: true"));
  /* anteprima preparato resta la chiamata storica (owner default) */
  assert.ok(f.includes("holdStart(specs, { x: 0, z: 0 })"));
  /* niente latch shown=false: riprova su pointermove */
  assert.ok(f.includes("else if (hold.inHand && !hold.shown)"));
  assert.ok(f.includes("touch-action:none"));
});

test("wiring: vassoio afferra subito in volo, annullo ripristina", () => {
  const g = src("src/js/sheets/07-dadi-gesto.js");
  assert.ok(g.includes("if(Dice3D.rolling && Dice3D.rolling()) enterHold(true);"));
  assert.ok(g.includes("function cancelTrayHold()"));
  assert.ok(g.includes("window.addEventListener(\"blur\", abortGesture);"));
  assert.ok(g.includes("if(!gesture.shown) tryShowTrayHold();"));
  assert.ok(g.includes("touchAction = \"none\""));
  /* shake non piu' ignorato in silenzio durante il volo */
  assert.ok(!g.includes("!rollInFlight){"));
  assert.ok(g.includes("interrupt-launch"));
});
