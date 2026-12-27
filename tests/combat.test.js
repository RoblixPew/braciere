"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const combat = require("../modules/combat.js");
const stateMod = require("../modules/state.js");

function freshState() {
  const st = stateMod.sanitizeState(
    JSON.parse(JSON.stringify(stateMod.defaultState())));
  combat.configure({ state: st, hooks: {} });
  return st;
}
function entry(id, name, init, extra) {
  return Object.assign({ id, name, init }, extra || {});
}

test("profBonus / statMod / skillTotal / saveTotal", () => {
  assert.equal(stateMod.profBonus(1), 2);
  assert.equal(stateMod.profBonus(5), 3);
  assert.equal(stateMod.profBonus(20), 6);
  assert.equal(stateMod.profBonus(99), 6);      /* clamp livello */
  assert.equal(stateMod.statMod(10), 0);
  assert.equal(stateMod.statMod(9), -1);
  assert.equal(stateMod.statMod(18), 4);
  const st = freshState();
  const kael = st.characters[0];               /* DES 17, liv 3, Furtività */
  assert.equal(combat.skillTotal(kael, "Furtività"), 3 + 2);
  assert.equal(combat.skillTotal(kael, "Atletica"), 1);   /* FOR 12, no prof */
  assert.equal(combat.saveTotal(kael, "DES"), 3 + 2);
  assert.equal(combat.saveTotal(kael, "FOR"), 1);
});

test("sortedInitiative: init desc, pari merito alfabetico it", () => {
  const st = freshState();
  st.initiative.entries = [entry("a", "Zoe", 10), entry("b", "Anna", 10),
    entry("c", "Milo", 18), entry("d", "Beppe", 3)];
  assert.deepEqual(combat.sortedInitiative().map(e => e.id),
    ["c", "b", "a", "d"]);
  assert.equal(st.initiative.entries[0].id, "a");  /* non muta l'originale */
});

test("upsertInitiative: inserisce, aggiorna, attiva il primo", () => {
  const st = freshState();
  const c = st.characters[0];
  const e = combat.upsertInitiative(c, 15);
  assert.equal(e.init, 15);
  assert.equal(st.initiative.activeId, e.id);
  const e2 = combat.upsertInitiative(c, 9);
  assert.equal(e2.id, e.id);
  assert.equal(st.initiative.entries.length, 1);
  assert.equal(e2.init, 9);
});

test("removeInitiativeEntries: successore, wrap con round+1", () => {
  const st = freshState();
  st.initiative = { round: 1, activeId: "b", entries:
    [entry("a", "A", 20), entry("b", "B", 15), entry("c", "C", 10)] };
  combat.removeInitiativeEntries(e => e.id === "b");
  assert.equal(st.initiative.activeId, "c");
  assert.equal(st.initiative.round, 1);
  st.initiative.activeId = "c";
  combat.removeInitiativeEntries(e => e.id === "c");
  assert.equal(st.initiative.activeId, "a");   /* wrap */
  assert.equal(st.initiative.round, 2);
  combat.removeInitiativeEntries(() => true);
  assert.equal(st.initiative.activeId, null);
});

test("nextTurn: avanza, round, condizioni/effetti a scadenza, reazione", () => {
  const st = freshState();
  const c = st.characters[0];
  c.conditions = ["Avvelenato"];
  st.initiative = { round: 1, activeId: "a", entries: [
    entry("a", c.name, 20, { charId: c.id, condRounds: { Avvelenato: 1 } }),
    entry("b", "Goblin", 10, { react: true, legMax: 3, leg: 0 })] };
  st.effects = [{ id: "e1", name: "Benedizione", turns: 1 },
                { id: "e2", name: "Luce", turns: 5 }];
  combat.nextTurn();
  assert.equal(st.initiative.activeId, "b");
  assert.deepEqual(c.conditions, []);          /* scaduta a fine turno suo */
  assert.deepEqual(st.effects.map(e => e.name), ["Luce"]);
  assert.equal(st.initiative.entries[1].react, false);
  assert.equal(st.initiative.entries[1].leg, 3);  /* leggendarie ricaricate */
  combat.nextTurn();
  assert.equal(st.initiative.activeId, "a");
  assert.equal(st.initiative.round, 2);
});

test("nextTurn senza iniziativa: nessun crash, toast", () => {
  const st = freshState();
  let toasted = "";
  combat.configure({ state: st,
    hooks: { showGlobalToast: m => { toasted = m; } } });
  st.initiative.entries = [];
  combat.nextTurn();
  assert.match(toasted, /Nessuno in iniziativa/);
});

test("applyHp: clamp, sync iniziativa creature, concentrazione", () => {
  const st = freshState();
  const toasts = [];
  combat.configure({ state: st,
    hooks: { showGlobalToast: m => toasts.push(m) } });
  const c = st.characters[0];
  c.hp = 20; c.hpMax = 28; c.conc = "Pelle di pietra";
  combat.applyHp("char", c, -30);
  assert.equal(c.hp, 0);
  assert.equal(c.conc, "");                    /* a 0 HP perde conc. */
  combat.applyHp("char", c, +999);
  assert.equal(c.hp, 28);
  combat.applyHp("char", c, NaN);
  assert.equal(c.hp, 28);
  c.conc = "Volare";
  combat.applyHp("char", c, -22);              /* CD max(10, 11) = 11 */
  assert.match(toasts.join(" "), /CD 11/);
  const cr = { id: "cr1", name: "Goblin", hp: 7, hpMax: 7 };
  st.creatures = [cr];
  st.initiative.entries = [entry("i1", "Goblin", 12, { creatureId: "cr1" })];
  combat.applyHp("creature", cr, -3);
  assert.equal(st.initiative.entries[0].hp, 4);
});

test("lastDamageRoll ignora iniziativa", () => {
  const st = freshState();
  st.history = [
    { label: "Iniziativa — Kael", kind: "iniziativa", total: 18 },
    { label: "Arco lungo", total: 9 }];
  assert.equal(combat.lastRollTotal(), 9);
  st.history = [];
  assert.equal(combat.lastRollTotal(), null);
});
