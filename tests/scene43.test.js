/* Braciere 4.3.0 — scena a piani / preset / generatori (modello puro).
   Migrazione 4.2.1, portali bidirezionali, determinismo da seme,
   preset città entrante, generatori, caps, snapshot anti-leak. */
"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const S = require("../src/js/scene43.js");

const clone = (o) => JSON.parse(JSON.stringify(o));

test("migrazione 4.2.1: drawing.objects -> elements esterno 1:1, scala -> portale", () => {
  const entry = {
    id: "m1", name: "Vecchia mappa",
    map: { type: "image", seed: 7, name: "Vecchia mappa",
           image: "data:image/png;base64,AAAA", w: 1600, h: 1100 },
    drawing: { objects: [
      { id: "st1", type: "stanza", x: 100, y: 100, w: 300, h: 200 },
      { id: "mu1", type: "muro", points: [[100, 100], [400, 100]], width: 12,
        rot: 0, lvl: 1.5, col: "#AABBCC", mat: "pietra" },
      { id: "po1", type: "porta", x: 250, y: 300, dir: "h", size: 50, open: true },
      { id: "sc1", type: "oggetto", kind: "scala", x: 350, y: 150, size: 62,
        rot: 90, col: "#cbb693", mat: "pietra",
        link: { mapId: "m2", x: 333, y: 444, label: "Scendi al Piano 2" } },
      { id: "et1", type: "etichetta", x: 200, y: 180, text: "Trappola", secret: true },
      { id: "og1", type: "oggetto", kind: "baule", x: 150, y: 150, size: 50, lvl: 2 }
    ] },
    fog: { mode: "fog", ops: [{ op: "reveal",
      shape: { type: "circle", x: 250, y: 200, r: 120 } }] }
  };
  const scene = S.migrateEntryScene(entry);
  assert.equal(scene.v, 2);
  assert.equal(scene.base.type, "image"); /* raster resta sfondo identico */
  assert.equal(scene.floors.length, 1);
  assert.equal(scene.floors[0].id, "esterno");
  assert.equal(scene.floors[0].fog.mode, "fog"); /* nebbia sul piano esterno */
  assert.equal(scene.elements.length, 6);
  const byId = Object.fromEntries(scene.elements.map((e) => [e.id, e]));
  assert.equal(byId.st1.kind, "stanza");
  assert.equal(byId.mu1.lvl, 1.5);
  assert.equal(byId.mu1.col, "#aabbcc");
  assert.equal(byId.mu1.mat, "pietra");
  assert.equal(byId.po1.portal.kind, "porta");
  assert.equal(byId.sc1.kind, "portale");
  assert.equal(byId.sc1.portal.kind, "scala");
  assert.equal(byId.sc1.portal.toMapId, "m2");
  assert.equal(byId.sc1.portal.x, 333);
  assert.equal(byId.sc1.rot, 90);
  assert.equal(byId.et1.secret, true);
  assert.equal(byId.og1.objKind, "baule");
  assert.equal(byId.og1.lvl, 2);
  /* proiezione legacy: la scala torna oggetto con link (compat 4.2) */
  const drawing = S.elementsToDrawing(scene, "esterno");
  const stairs = drawing.objects.find((o) => o.id === "sc1");
  assert.equal(stairs.type, "oggetto");
  assert.equal(stairs.kind, "scala");
  assert.deepEqual(stairs.link, { mapId: "m2", x: 333, y: 444, label: "Scendi al Piano 2" });
});

test("round-trip 4.2.1 -> salva -> riapri senza perdita (scena + token.loc)", () => {
  const preset = S.buildPreset("citta", { seed: "roundtrip", size: "grande" });
  const materialized = S.materializeAll(preset.scene);
  const saved = JSON.stringify({ scene: materialized });
  const reopened = S.migrateEntryScene(JSON.parse(saved));
  assert.deepEqual(reopened, materialized);
  assert.deepEqual(S.sanitizeScene(clone(materialized)), materialized,
    "sanitize idempotente");
  /* token legacy x/y + currentMapId -> loc; loc esistente conservato */
  const loc = S.migrateTokenLoc({ x: 123, y: 456, rot: 90, scalePct: 150 }, "m9");
  assert.deepEqual(loc, { mapId: "m9", floorId: "esterno", x: 123, y: 456,
    rot: 90, scalePct: 150 });
  const token = { x: 1, y: 2 };
  S.applyTokenLoc(token, { mapId: "m9", floorId: "ed0-f1", x: 50, y: 60, rot: 0, scalePct: 100 });
  assert.equal(token.x, 50);
  assert.equal(token.loc.floorId, "ed0-f1");
  assert.deepEqual(S.migrateTokenLoc(token, "altro"), token.loc);
});

test("preset deterministici da seme, tutti i tipi validi senza problemi", () => {
  for (const kind of S.PRESET_KINDS) {
    const a = S.buildPreset(kind, { seed: "seme-42", size: "media", floors: 3 });
    const b = S.buildPreset(kind, { seed: "seme-42", size: "media", floors: 3 });
    assert.deepEqual(a.scene, b.scene, kind + ": stesso seme = stessa scena");
    const c = S.buildPreset(kind, { seed: "altro-seme", size: "media", floors: 3 });
    assert.notDeepEqual(a.scene.elements, c.scene.elements, kind + ": seme diverso");
    assert.deepEqual(S.validateScene(a.scene), [], kind + " valido");
    const mat = S.materializeAll(a.scene);
    assert.deepEqual(S.validateScene(mat), [], kind + " materializzato valido");
    assert.deepEqual(S.sanitizeScene(clone(mat)), mat, kind + " round-trip");
  }
});

test("città grande: 30 edifici nominati entranti, interni pigri poi materializzati", () => {
  const { scene, summary } = S.buildPreset("citta", { seed: "vela", size: "grande" });
  assert.equal(summary.structures, 30);
  assert.equal(summary.lazyStructures, 30);
  assert.equal(scene.floors.length, 1, "interni pigri: solo esterno");
  const names = scene.structures.map((s) => s.name);
  assert.equal(new Set(names).size, 30, "nomi unici");
  assert.ok(scene.structures.some((s) => s.type === "taverna"));
  assert.ok(scene.structures.some((s) => s.type === "tempio"));
  assert.ok(scene.structures.filter((s) => s.type === "bottega").length >= 3);
  for (const st of scene.structures) {
    const door = scene.elements.find((e) =>
      e.structureId === st.id && e.portal && e.portal.kind === "porta");
    assert.ok(door, st.name + " ha una porta d'ingresso");
    assert.ok(st.floorIds.includes(door.portal.toFloorId));
    assert.ok(st.roof.style !== "nessuno", st.name + " ha un tetto");
    assert.ok(scene.elements.some((e) =>
      e.structureId === st.id && e.kind === "finestra"), st.name + " ha finestre");
  }
  /* entra nella taverna: materializzazione deterministica e idempotente */
  const tavern = scene.structures.find((s) => s.type === "taverna");
  const entered = S.materializeStructure(scene, tavern.id);
  const again = S.materializeStructure(entered, tavern.id);
  assert.deepEqual(entered, again, "materializza idempotente");
  const ground = S.floorById(entered, tavern.id + "-f0");
  assert.ok(ground, "piano terra creato");
  const purposes = S.roomsOfFloor(entered, ground.id).map((r) => r.room.purpose);
  assert.ok(purposes.includes("sala comune"), "taverna: sala comune");
  assert.ok(purposes.includes("cucina"), "taverna: cucina");
  const cellar = entered.floors.find((f) => f.structureId === tavern.id && f.level < 0);
  assert.ok(cellar, "taverna: cantina");
  assert.ok(S.roomsOfFloor(entered, cellar.id)
    .some((r) => r.room.purpose === "cantina"));
  const upper = entered.floors.find((f) => f.structureId === tavern.id && f.level === 1);
  if (upper) assert.ok(S.roomsOfFloor(entered, upper.id)
    .some((r) => r.room.purpose === "camera"), "taverna: camere sopra");
  assert.ok(S.elementsOfFloor(entered, ground.id)
    .some((e) => e.kind === "finestra"), "finestre sui muri esterni interni");
  /* tetto: fuori pieno, dentro sparisce (fade) */
  assert.equal(S.roofVisibility(entered, tavern.id, "esterno").opacity, 1);
  const inside = S.roofVisibility(entered, tavern.id, ground.id);
  assert.equal(inside.opacity, 0);
  assert.equal(inside.fade, true);
  assert.ok(S.roofFor(tavern).w > tavern.w, "tetto da impronta + sporgenza");
});

test("portali bidirezionali: ingresso/uscita e scale tra piani", () => {
  const { scene } = S.buildPreset("taverna", { seed: "locanda" });
  const st = scene.structures[0];
  const door = scene.elements.find((e) => e.id === st.id + "-ingresso");
  const inRes = S.traversePortal(scene, door.id,
    { mapId: "m1", floorId: "esterno", x: door.x, y: door.y });
  assert.equal(inRes.toFloorId, st.id + "-f0");
  const exit = scene.elements.find((e) => e.id === st.id + "-uscita");
  const outRes = S.traversePortal(scene, exit.id, inRes.loc);
  assert.equal(outRes.toFloorId, "esterno");
  assert.ok(Math.abs(outRes.loc.x - door.x) < 2);
  /* ogni scala ha la gemella di ritorno */
  const stairs = scene.elements.filter((e) => e.portal && e.portal.kind === "scala");
  assert.ok(stairs.length >= 2 && stairs.length % 2 === 0);
  for (const s of stairs) {
    const back = stairs.find((o) => o.floorId === s.portal.toFloorId &&
      o.portal.toFloorId === s.floorId);
    assert.ok(back, "scala " + s.id + " ha ritorno");
    const res = S.traversePortal(scene, s.id, { floorId: s.floorId, x: s.x, y: s.y });
    assert.equal(res.loc.floorId, s.portal.toFloorId);
  }
  /* dungeon: superficie -> piano 1 -> piano 2 e ritorno */
  const dung = S.buildPreset("dungeon", { seed: "cripta", floors: 3 }).scene;
  const down = dung.elements.find((e) => e.id === "scala-ingresso-giu");
  assert.equal(S.traversePortal(dung, down.id, { floorId: "esterno" }).toFloorId,
    "dungeon-f1");
  assert.ok(dung.floors.filter((f) => f.level < 0).length === 3);
  assert.ok(dung.floors.every((f) => f.level >= 0 || f.fog.mode === "fog"),
    "nebbia per piano sotterraneo");
  assert.ok(dung.elements.some((e) => e.portal && e.portal.kind === "segreta"),
    "porte segrete nel dungeon");
});

test("caps: città 30 case materializzata non perde dati al reload", () => {
  const city = S.materializeAll(
    S.buildPreset("citta", { seed: "caps", size: "grande" }).scene);
  assert.ok(city.elements.length < S.CAPS.elementsTotal);
  assert.ok(city.floors.length <= S.CAPS.floors);
  const perFloor = {};
  city.elements.forEach((e) => { perFloor[e.floorId] = (perFloor[e.floorId] || 0) + 1; });
  assert.ok(Math.max(...Object.values(perFloor)) <= S.CAPS.elementsPerFloor);
  assert.deepEqual(S.sanitizeScene(clone(city)), city,
    "nessun elemento tagliato dal sanitize");
  /* input ostile: caps applicati, niente crash */
  const hostile = S.sanitizeScene({ v: 2, kind: "citta", seed: "x", w: 1e9, h: -5,
    floors: Array.from({ length: 500 }, (_, i) => ({ id: "f" + i, w: 100, h: 100 })),
    structures: Array.from({ length: 500 }, (_, i) => ({ id: "s" + i, type: "casa" })),
    elements: Array.from({ length: 30000 }, (_, i) =>
      ({ id: "e" + i, floorId: "f0", kind: "oggetto", objKind: "cassa", x: i, y: i })) });
  assert.ok(hostile.floors.length <= S.CAPS.floors);
  assert.ok(hostile.structures.length <= S.CAPS.structures);
  assert.ok(hostile.elements.length <= S.CAPS.elementsPerFloor);
  assert.equal(S.sanitizeScene({ v: 1 }), null);
  assert.equal(S.sanitizeScene(null), null);
});

test("snapshot giocatore puro: niente segreti, semi, altri piani o nebbia", () => {
  const { scene } = S.buildPreset("dungeon", { seed: "segreti", floors: 2 });
  const snap = S.snapshotSceneForPlayer(scene,
    { floorId: "dungeon-f1", x: 100, y: 100 });
  const json = JSON.stringify(snap);
  assert.equal(snap.floor.id, "dungeon-f1");
  assert.ok(!json.includes("segreti"), "seme mai nello snapshot");
  assert.ok(!json.includes("Tesoro"), "etichette segrete mai");
  assert.ok(!json.includes('"secret"'), "nessun campo secret");
  assert.ok(snap.elements.every((e) => e.floorId === "dungeon-f1"),
    "solo il piano del giocatore");
  assert.ok(snap.elements.every((e) => !(e.portal && e.portal.secret)));
  /* nebbia: piano tutto coperto -> quasi niente visibile */
  assert.equal(snap.elements.length, 0, "nebbia totale nasconde gli elementi");
  /* rivelando un'area, compaiono solo gli elementi lì dentro */
  const revealed = clone(scene);
  const f1 = revealed.floors.find((f) => f.id === "dungeon-f1");
  f1.fog = { mode: "fog", ops: [{ op: "reveal",
    shape: { type: "rect", x: 0, y: 0, w: revealed.w, h: revealed.h } }] };
  const snap2 = S.snapshotFloorFor(revealed, "dungeon-f1");
  assert.ok(snap2.elements.length > 0);
  assert.ok(snap2.elements.every((e) => !e.secret));
  /* abitanti: segreto solo per il DM */
  const city = S.buildPreset("citta", { seed: "abitanti", size: "media" }).scene;
  const withSecret = city.structures.find((s) =>
    s.inhabitants.some((p) => p.secret));
  assert.ok(withSecret, "qualche abitante ha un segreto (DM)");
  const playerSnap = JSON.stringify(S.snapshotFloorFor(city, "esterno"));
  assert.ok(!playerSnap.includes(withSecret.inhabitants.find((p) => p.secret).secret));
  const dmSnap = JSON.stringify(S.snapshotFloorFor(city, "esterno", { isDM: true }));
  assert.ok(dmSnap.includes(withSecret.inhabitants.find((p) => p.secret).secret));
  assert.ok(!dmSnap.includes(city.seed) || city.seed === "",
    "nemmeno il DM riceve il seme nello snapshot di rendering");
});

test("controlli guidati: stanza irraggiungibile, scala senza arrivo, porta non su muro", () => {
  const base = S.buildPreset("casa", { seed: "controlli" }).scene;
  const broken = clone(base);
  const ground = broken.floors.find((f) => f.level === 0 && f.structureId);
  broken.elements = broken.elements.filter((e) =>
    !(e.floorId === ground.id && (e.kind === "porta" ||
      (e.portal && e.portal.kind === "scala"))));
  broken.elements.push({ id: "scala-rotta", floorId: ground.id, kind: "portale",
    x: 60, y: 60, dir: "h", size: 56,
    portal: { kind: "scala", toFloorId: "piano-che-non-esiste", x: 0, y: 0 } });
  broken.elements.push({ id: "porta-volante", floorId: ground.id, kind: "porta",
    x: 108, y: 74, dir: "h", size: 50,
    portal: { kind: "porta", toFloorId: ground.id, x: 0, y: 0 } });
  const codes = S.validateScene(S.sanitizeScene(broken)).map((i) => i.code);
  assert.ok(codes.includes("stanza-irraggiungibile"), codes.join(","));
  assert.ok(codes.includes("scala-senza-arrivo"), codes.join(","));
  assert.ok(codes.includes("porta-non-su-muro"), codes.join(","));
});

test("timbro Casa: una transazione annullabile, ispettore dati", () => {
  const { scene } = S.buildPreset("natura", { seed: "timbro" });
  const before = clone(scene);
  const res = S.applyStamp(scene, "casa", { x: 200, y: 200, w: 300, h: 240 });
  assert.ok(res.structureId);
  assert.equal(res.scene.structures.length, before.structures.length + 1);
  assert.deepEqual(res.transaction.undoScene, before, "inversa per annulla");
  assert.deepEqual(scene, before, "scena originale intatta (puro)");
  const info = S.inspectStructure(res.scene, res.structureId);
  assert.equal(info.materialized, false);
  assert.ok(info.roof.style);
  assert.ok(info.inhabitants.length >= 1);
  const entered = S.materializeStructure(res.scene, res.structureId);
  assert.deepEqual(S.validateScene(entered), []);
  const elInfo = S.inspectElement(entered, res.structureId + "-ingresso");
  assert.equal(elInfo.isPortal, true);
  const edited = S.updateElement(entered, res.structureId + "-ingresso",
    { label: "Porta blu", col: "#2244AA", open: true });
  const el = S.elementById(edited, res.structureId + "-ingresso");
  assert.equal(el.label, "Porta blu");
  assert.equal(el.col, "#2244aa");
  assert.equal(el.portal.open, true);
});

test("generatore personaggio: lucchetti fermi alla rigenerazione", () => {
  const locks = { name: "Lyra Fissa", classId: "mago", speciesId: "elfo",
    background: "Saggio", stats: { INT: 18 }, equipment: ["Bastone di quercia"],
    trait: "tratto fisso" };
  const a = S.randomCharacter({ seed: "eroe-1", level: 3, locks });
  const b = S.randomCharacter({ seed: "eroe-2", level: 3, locks });
  for (const m of [a, b]) {
    assert.equal(m.character.name, "Lyra Fissa");
    assert.equal(m.character.classId, "mago");
    assert.equal(m.character.speciesId, "elfo");
    assert.equal(m.character.background, "Saggio");
    assert.equal(m.character.stats.INT, 18);
    assert.equal(m.character.inventory[0].name, "Bastone di quercia");
    assert.equal(m.extras.trait, "tratto fisso");
    assert.ok(m.extras.secret, "segreto generato (fuori scheda)");
    assert.ok(!JSON.stringify(m.character).includes(m.extras.secret));
    assert.equal(m.character.level, 3);
    assert.ok(m.character.hpMax >= 6);
    assert.equal(m.character.token.loc.floorId, "esterno");
  }
  const free1 = S.randomCharacter({ seed: "libero-1" });
  const free2 = S.randomCharacter({ seed: "libero-1" });
  assert.deepEqual(free1, free2, "deterministico da seme");
  assert.equal(S.rerollSeed("eroe-1"), "eroe-2");
  assert.equal(S.rerollSeed("eroe"), "eroe-2");
});

test("party bilanciato, negozio per tipo, incontro e bottino strutturati", () => {
  const party = S.randomParty({ seed: "gruppo", size: 5, level: 4 });
  assert.equal(party.members.length, 5);
  assert.ok(party.roles.includes("tank"));
  assert.ok(party.roles.includes("guaritore"));
  assert.ok(party.roles.includes("danni"));
  assert.ok(party.roles.includes("controllo"));
  assert.equal(new Set(party.members.map((m) => m.character.name)).size, 5);
  assert.deepEqual(S.randomParty({ seed: "gruppo", size: 5, level: 4 }), party);
  const shop = S.generateShop({ type: "alchimista", seed: "bottega-1" });
  assert.ok(shop.items.length >= 4);
  assert.ok(shop.items.every((i) => i.price >= 1 && i.qty >= 1));
  assert.deepEqual(S.generateShop({ type: "alchimista", seed: "bottega-1" }), shop);
  const enc = S.generateEncounter({ seed: "imboscata", partyLevel: 3,
    partySize: 4, difficulty: "difficile", environment: "bosco" });
  assert.ok(enc.monsters.length >= 1);
  assert.ok(enc.totalXp > 0 && enc.totalXp <= enc.budgetXp * 1.2);
  assert.equal(enc.environment, "bosco");
  const loot = S.generateLoot({ seed: "forziere", tier: 3 });
  assert.ok(loot.gold > 0);
  assert.deepEqual(S.generateLoot({ seed: "forziere", tier: 3 }), loot);
  /* PNG legati a struttura */
  const { scene } = S.buildPreset("taverna", { seed: "oste" });
  const npcs = S.generateNpcsForStructure(scene.structures[0]);
  assert.ok(npcs.length >= 1);
  assert.equal(npcs[0].structureId, scene.structures[0].id);
  assert.ok(npcs[0].role.includes(scene.structures[0].name));
});

test("merge editor: modifiche al disegno rientrano senza perdere portali", () => {
  const { scene } = S.buildPreset("villaggio", { seed: "editor" });
  const drawing = S.elementsToDrawing(scene, "esterno");
  const doorObj = drawing.objects.find((o) => o.portal && o.portal.kind === "porta");
  doorObj.x += 10; /* DM sposta la porta nell'editor legacy */
  drawing.objects.push({ id: "nuovo1", type: "oggetto", kind: "torcia",
    x: 100, y: 100, size: 50 });
  const merged = S.mergeDrawingIntoScene(scene, "esterno", drawing);
  const door = S.elementById(merged, doorObj.id);
  assert.equal(door.x, doorObj.x);
  assert.equal(door.portal.kind, "porta");
  assert.ok(door.structureId, "struttura conservata nel rientro");
  assert.ok(S.elementById(merged, "nuovo1"));
  assert.deepEqual(S.validateScene(merged).filter((i) =>
    i.code === "portale-senza-destinazione"), []);
});
