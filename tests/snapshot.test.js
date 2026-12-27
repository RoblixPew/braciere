"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const snap = require("../modules/snapshot.js");
const combat = require("../modules/combat.js");
const stateMod = require("../modules/state.js");

function freshState() {
  const st = stateMod.sanitizeState(
    JSON.parse(JSON.stringify(stateMod.defaultState())));
  combat.configure({ state: st, hooks: {} });
  snap.configure({ state: st });
  return st;
}

test("buildPlayerSnapshot: niente segreti DM", () => {
  const st = freshState();
  st.creatures = [
    { id: "cr-vis", name: "Goblin visibile", hp: 2, hpMax: 10,
      conditions: [], token: { x: 100, y: 100 }, visible: true },
    { id: "cr-hid", name: "Drago Segreto", hp: 200, hpMax: 200,
      conditions: [], token: { x: 200, y: 200 }, visible: false }];
  st.drawing.objects = [
    { type: "etichetta", x: 10, y: 10, text: "Trappola qui", secret: true },
    { type: "oggetto", kind: "trappola", x: 20, y: 20 },
    { type: "oggetto", kind: "torcia", x: 30, y: 30 }];
  st.handouts = [{ id: "h1", title: "Lettera", text: "x", image: "",
                   shared: false },
                 { id: "h2", title: "Mappa", text: "y", image: "",
                   shared: true }];
  st.factions = [{ name: "Culto", goal: "g", clock: 2, max: 6,
                   shared: false }];
  st.history = [{ total: 15, label: "Drago Segreto attacca",
                  detail: "Drago Segreto 1d20 [15]", formula: "1d20" }];
  const out = snap.buildPlayerSnapshot();
  const names = out.tokens.map(t => t.name);
  assert.ok(!names.includes("Drago Segreto"));
  assert.equal(out.drawing.objects.length, 1);
  assert.equal(out.drawing.objects[0].kind, "torcia");
  assert.deepEqual(out.handouts.map(h => h.id), ["h2"]);
  assert.equal(out.factions.length, 0);
  assert.ok(!JSON.stringify(out.history).includes("Drago Segreto"));
  assert.match(out.history[0].label, /Creatura nascosta/);
  /* HP creature: solo banda, mai numeri */
  const gob = out.tokens.find(t => t.name === "Goblin visibile");
  assert.equal(gob.hpBand, "grave");           /* 2/10 <= .3 */
  assert.equal(gob.hpPct, null);
  const kael = out.tokens.find(t => t.isChar);
  assert.equal(typeof kael.hpPct, "number");
  assert.equal(kael.hpBand, null);
});

test("buildPlayerSnapshot: nebbia nasconde pedine e oggetti coperti", () => {
  const st = freshState();
  /* semantica nebbia: in mode "fog" tutto parte coperto, le ops
     reveal scoprono (l'ultima op che contiene il punto vince) */
  st.fog = { mode: "fog", ops: [
    { op: "reveal", shape: { type: "rect", x: 800, y: 550, w: 800, h: 550 } }] };
  st.characters[0].token = { x: 100, y: 100 };       /* sotto nebbia */
  st.characters[1].token = { x: 1200, y: 900 };      /* rivelata */
  st.drawing.objects = [{ type: "oggetto", kind: "cassa", x: 50, y: 50 },
                        { type: "oggetto", kind: "cassa", x: 1200, y: 900 }];
  const out = snap.buildPlayerSnapshot();
  assert.ok(!out.tokens.some(t => t.name === st.characters[0].name));
  assert.ok(out.tokens.some(t => t.name === st.characters[1].name));
  assert.equal(out.drawing.objects.length, 1);
  assert.equal(snap.pointFogged({ x: 100, y: 100 }, st.fog), true);
  assert.equal(snap.pointFogged({ x: 1200, y: 900 }, st.fog), false);
  assert.equal(snap.pointFogged({ x: 100, y: 100 },
    { mode: "none", ops: [] }), false);
});

test("snapshotFingerprint: stabile, cambia col contenuto", () => {
  const st = freshState();
  const a = snap.buildPlayerSnapshot();
  const b = snap.buildPlayerSnapshot();
  assert.equal(snap.snapshotFingerprint(a), snap.snapshotFingerprint(b));
  st.characters[0].token.x += 50;
  const c = snap.buildPlayerSnapshot();
  assert.notEqual(snap.snapshotFingerprint(a), snap.snapshotFingerprint(c));
  assert.equal(snap.snapshotFingerprint(null), null);
});

test("sanitizeSnapshot: DM ostile/guasto non passa", () => {
  assert.equal(snap.sanitizeSnapshot(null), null);
  assert.equal(snap.sanitizeSnapshot({}), null);
  assert.equal(snap.sanitizeSnapshot({ map: "x" }), null);
  const out = snap.sanitizeSnapshot({
    campaignName: "C", round: 0,
    map: { type: "evil", image: "javascript:alert(1)", w: 1, h: "x" },
    drawing: { objects: [
      { type: "etichetta", secret: true, text: "s" },
      { type: "oggetto", kind: "trappola" },
      { type: "script", x: 1 },
      { type: "stanza", x: 1, y: 2, w: 3, h: 4 }] },
    tokens: [
      { id: "t1", name: "Visibile", color: "red", x: "9", hpPct: 250,
        hpBand: "quasi", portrait: "https://evil.example/x.png" },
      { id: "t2", name: "Nascosta", visible: false }],
    you: { charId: "c1", canMove: true,
           permissions: { move: false, dice: true },
           sheet: { name: "Kael", stats: { FOR: 12, XXX: 99 },
                    inventory: [{ name: "Corda", qty: 2 }] } }
  });
  assert.equal(out.map.type, "blank");
  assert.equal(out.map.image, "");
  assert.equal(out.map.w, 100);                /* minimo */
  assert.equal(out.round, 1);
  assert.equal(out.drawing.objects.length, 1);
  assert.equal(out.tokens.length, 1);
  assert.equal(out.tokens[0].color, "#888888");
  assert.equal(out.tokens[0].hpPct, 100);      /* clamp */
  assert.equal(out.tokens[0].hpBand, null);
  assert.equal(out.tokens[0].portrait, "");
  assert.equal(out.you.canMove, false);        /* permesso move assente */
  assert.deepEqual(out.you.permissions,
    { move: false, dice: true, target: false });
  assert.deepEqual(out.you.sheet.stats, { FOR: 12 });
});

test("round-trip DM -> giocatore", () => {
  const st = freshState();
  const wire = JSON.parse(JSON.stringify(snap.buildPlayerSnapshot()));
  const out = snap.sanitizeSnapshot(wire);
  assert.equal(out.tokens.length, wire.tokens.length);
  assert.equal(out.campaignName, wire.campaignName);
});

test("parseInvite / formatCode / permissionsOf / formulaFromPrep / phaseOf", () => {
  assert.equal(snap.parseInvite("ABCDEFGHJK"), "ABCDEFGHJK");
  assert.equal(snap.parseInvite("abcd-efgh-jk"), "ABCDEFGHJK");
  assert.equal(snap.parseInvite("https://x.example/#join=ABCDEFGHJK"),
    "ABCDEFGHJK");
  assert.equal(snap.parseInvite("codice: ABCDEFGHJK grazie"), "ABCDEFGHJK");
  assert.equal(snap.parseInvite(""), "");
  assert.equal(snap.parseInvite("IO01"), "");  /* lettere escluse alfabeto */
  assert.equal(snap.formatCode("ABCDEFGHJK"), "ABCDE-FGHJK");
  assert.deepEqual(snap.permissionsOf(null),
    { move: false, dice: false, target: false });
  assert.equal(snap.formulaFromPrep({ 20: 1, 6: 2 }, 5), "1d20+2d6+5");
  assert.equal(snap.formulaFromPrep({ 20: 99 }, -3), "20d20-3");
  assert.equal(snap.formulaFromPrep({}, 5), "");
  assert.equal(snap.phaseOf("Fase 3/4 — incontro", false, true), 3);
  assert.equal(snap.phaseOf("", true, false), 4);
  assert.equal(snap.phaseOf("", false, false), 0);
});
