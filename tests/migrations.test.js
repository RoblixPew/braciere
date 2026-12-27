"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const mig = require("../modules/migrations.js");
const stateMod = require("../modules/state.js");

test("sanitizeState(null/garbage) = stato di default giocabile", () => {
  for (const raw of [null, undefined, 42, "x", []]) {
    const st = mig.migrateState(raw);
    assert.equal(st.characters.length, 3);
    /* selectedId resta null da default: lo imposta il chiamante nel
       sorgente (init stato) — comportamento storico, vedi nota sotto */
    assert.equal(st.adv, "normale");
    assert.equal(st.initiative.round, 1);
  }
  /* NOTA (comportamento storico, non un bug introdotto qui): da null la
     libreria mappe resta vuota; la crea ensureCampaignShape nel sorgente
     o il ramo maps di sanitizeState quando raw esiste. */
  assert.equal(mig.migrateState(null).maps.length, 0);
  assert.equal(mig.migrateState({ characters: [{ name: "A" }] }).maps.length, 1);
});

test("stato legacy minimo completato campo per campo", () => {
  const st = mig.migrateState({ characters: [{ name: "Vecchio PG" }] });
  const c = st.characters[0];
  assert.equal(c.name, "Vecchio PG");
  assert.equal(c.level, 1);
  assert.equal(c.stats.FOR, 10);
  assert.equal(c.spellSlots.length, 9);
  assert.ok(Array.isArray(st.monsters) && st.monsters.length > 0);
  assert.deepEqual(st.npcs, []);
  assert.deepEqual(st.handouts, []);
  assert.equal(st.clock.day, 1);
  assert.equal(mig.detectGeneration({ characters: [] }), "1.0");
  assert.equal(mig.detectGeneration({ characters: [], diary: [] }), "1.5+");
  assert.equal(mig.detectGeneration({ characters: [], effects: [] }), "2.0+");
  assert.equal(mig.detectGeneration({ characters: [], npcs: [] }), "2.1+");
  assert.equal(mig.detectGeneration({ characters: [], prep: null }), "3.0+");
  assert.equal(mig.detectGeneration(null), "sconosciuta");
});

test("valori ostili clampati, tipi sbagliati non azzerano in silenzio", () => {
  const st = mig.migrateState({
    characters: [{ name: "X", level: 99, hp: null, hpMax: "abc", ac: 999,
      stats: { FOR: 999, DES: "17" },
      conditions: ["Avvelenato", "Avvelenato", "Inventata"],
      portrait: "javascript:alert(1)", color: "red" }],
    adv: "sempre-vantaggio", grid: { size: 10000 }, unit: "parsec",
    history: [{ total: "x" }, { total: 12, label: "ok" }]
  });
  const c = st.characters[0];
  assert.equal(c.level, 20);
  assert.equal(c.hp, 10);          /* null -> default, non 0 */
  assert.equal(c.hpMax, 10);
  assert.equal(c.ac, 40);
  assert.equal(c.stats.FOR, 30);
  assert.equal(c.stats.DES, 17);
  assert.deepEqual(c.conditions, ["Avvelenato"]);
  assert.equal(c.portrait, "");
  assert.match(c.color, /^#[0-9a-f]{6}$/i);
  assert.equal(st.adv, "normale");
  assert.equal(st.grid.size, 100);
  assert.equal(st.unit, "m");
  assert.equal(st.history.length, 1);
});

test("tetti e id duplicati rigenerati", () => {
  const many = Array.from({ length: 40 }, (_, i) =>
    ({ id: "dup", name: "PG" + i }));
  const st = mig.migrateState({ characters: many });
  assert.equal(st.characters.length, 24);      /* CAPS.characters */
  const ids = new Set(st.characters.map(c => c.id));
  assert.equal(ids.size, 24);
});

test("idempotenza: migrare due volte = migrare una volta", () => {
  const raw = JSON.parse(JSON.stringify(stateMod.defaultState()));
  raw.characters[0].hp = 3;
  const once = mig.migrateState(raw);
  const twice = mig.migrateState(JSON.parse(JSON.stringify(once)));
  const strip = s => JSON.stringify(s, (k, v) =>
    k === "currentMapId" ? undefined : v);
  /* gli id mappa possono rigenerarsi: confronto sul resto */
  assert.equal(strip(twice).replace(/"id":"[^"]+"/g, '"id":""'),
               strip(once).replace(/"id":"[^"]+"/g, '"id":""'));
});

test("file campagna: formati accettati e rifiuti chiari", () => {
  const state = stateMod.defaultState();
  const file = JSON.stringify({ app: "braciere", formatVersion: 1,
    name: "Test", state });
  const parsed = mig.migrateCampaignText(file);
  assert.equal(parsed.kind, "campagna");
  assert.equal(parsed.name, "Test");
  assert.equal(parsed.state.characters.length, 3);
  /* vecchio export / stato grezzo */
  assert.equal(mig.migrateCampaignText(JSON.stringify(state)).kind,
    "campagna");
  assert.equal(mig.migrateCampaignText(JSON.stringify(
    { kind: "personaggio", character: { name: "A" } })).kind,
    "personaggio");
  assert.throws(() => mig.migrateCampaignText("non json"),
    /non è un JSON leggibile/);
  assert.throws(() => mig.migrateCampaignText(JSON.stringify(
    { app: "braciere", formatVersion: 2, state })),
    /formato più recente/);
  assert.throws(() => mig.migrateCampaignText(JSON.stringify(
    { app: "braciere", formatVersion: 1, state: {} })),
    /manca lo stato/);
  assert.throws(() => mig.migrateCampaignText("{}"), /non riconosciuto/);
});

test("numField / sliceText", () => {
  assert.equal(stateMod.numField("12", 0), 12);
  assert.equal(stateMod.numField("", 7), 7);
  assert.equal(stateMod.numField(null, 7), 7);
  assert.equal(stateMod.numField(true, 7), 7);
  assert.equal(stateMod.sliceText("abc", 10), "abc");
  assert.equal(stateMod.sliceText("a🎲b", 2), "a");  /* niente surrogati rotti */
});
