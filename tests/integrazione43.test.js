/* Braciere 4.3.0 — integrazione finale scena/snapshot:
   sanitizeMapEntry con scena singola, token.loc delle creature,
   snapshot giocatori per piano (party diviso senza leak, finestra
   locale sul focus DM, personalizzazione esistente), filtro
   renderTokens DM, settings senza voce Iniziativa, CSS ui43.
   Carica i sorgenti src/ in una vm: dist resta al coordinatore. */
"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const S = require("../src/js/scene43.js");
const clone = (o) => JSON.parse(JSON.stringify(o));

function loadApp() {
  const sandbox = {
    console, setTimeout, clearTimeout,
    localStorage: {
      getItem: () => null, setItem: () => {}, removeItem: () => {}
    },
    document: {
      addEventListener: () => {},
      querySelector: () => null,
      querySelectorAll: () => []
    },
    playerChannel: null,
    PLAYER_SNAPSHOT_KEY: "snap-test",
    PLAYER_REQUEST_KEY: "req-test",
    activeFloorId: "esterno",
    deepClone: clone,
    pointFogged: (p, fog) => S.pointFogged(p, fog),
    allEntities: () =>
      (sandbox.state.characters || []).map((c) => ({ kind: "char", obj: c }))
        .concat((sandbox.state.creatures || [])
          .map((c) => ({ kind: "creature", obj: c }))),
    findEntity: (kind, id) => {
      const list = kind === "creature"
        ? sandbox.state.creatures : sandbox.state.characters;
      return (list || []).filter((c) => c.id === id)[0] || null;
    },
    sortedInitiative: () =>
      (sandbox.state.initiative.entries || []).slice()
        .sort((a, b) => b.init - a.init),
    /* personalizzazione esistente (09-dm): aggiunge solo you */
    sessionPersonalize: (player, snap) => {
      const out = clone(snap);
      out.you = player.charId ? { charId: player.charId } : null;
      return out;
    }
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  for (const f of [
    "src/js/core/01-base.js",
    "src/js/scene43.js",
    "src/js/core/02-persistenza.js",
    "src/js/core/03-dati-tavolo.js",
    "src/js/map/02-vista-pedine.js",
    "src/js/session/05-vista-giocatori.js"
  ]) vm.runInContext(read(f), sandbox, { filename: f });
  return sandbox;
}

test("sanitizeMapEntry: scena singola in entry.scene, specchio letto e tolto", () => {
  const app = loadApp();
  const preset = S.buildPreset("casa", { seed: "scena-singola" });
  const scene = S.materializeAll(preset.scene);

  /* entry.scene + specchio map.scene: vince entry.scene, una copia sola */
  const stale = clone(scene); stale.name = "Specchio stantio";
  const entry = app.sanitizeMapEntry({
    id: "m1", name: "Casa",
    map: { type: "blank", seed: 5, name: "Casa", image: "",
           w: scene.w, h: scene.h, scene: stale },
    scene: clone(scene),
    drawing: { objects: [] }, fog: { mode: "none", ops: [] }
  });
  assert.ok(entry.scene, "entry.scene presente");
  assert.equal(entry.scene.name, scene.name);
  assert.ok(!("scene" in entry.map), "niente duplicazione map.scene");
  assert.equal(JSON.stringify(entry).split('"scene":').length - 1, 1,
    "una sola chiave scene in tutta la voce");

  /* solo specchio (campagne delle ondate precedenti): letto e promosso */
  const mirrorOnly = app.sanitizeMapEntry({
    id: "m2", name: "Casa",
    map: { type: "blank", seed: 5, name: "Casa", image: "",
           w: scene.w, h: scene.h, scene: clone(scene) },
    drawing: { objects: [] }, fog: { mode: "none", ops: [] }
  });
  assert.deepEqual(clone(mirrorOnly.scene), clone(scene));
  assert.ok(!("scene" in mirrorOnly.map));

  /* legacy 4.2.1 senza scena: costruita dal drawing sanificato */
  const legacy = app.sanitizeMapEntry({
    id: "m3", name: "Vecchia",
    map: { type: "sketch", seed: 7, name: "Vecchia", image: "",
           w: 1600, h: 1100 },
    drawing: { objects: [
      { id: "st1", type: "stanza", x: 100, y: 100, w: 300, h: 200 }] },
    fog: { mode: "none", ops: [] }
  });
  assert.equal(legacy.scene.floors[0].id, "esterno");
  assert.equal(legacy.scene.elements.length, 1);

  /* round-trip: risanificare non duplica né perde la scena */
  const again = app.sanitizeMapEntry(clone(entry));
  assert.deepEqual(clone(again.scene), clone(entry.scene));
  assert.ok(!("scene" in again.map));

  /* sanitizeState senza libreria: voce con scena, mappa di lavoro pulita */
  const st = app.sanitizeState(clone(app.defaultState()));
  assert.ok(st.maps[0].scene, "scena nella voce creata da sanitizeState");
  assert.ok(!("scene" in st.map), "niente scena duplicata in state.map");
  assert.ok(!("scene" in st.maps[0].map));
});

test("creature: token.loc round-trip come i personaggi, legacy -> esterno", () => {
  const app = loadApp();
  const loc = { mapId: "m1", floorId: "casa-f0", x: 120, y: 80,
                rot: 90, scalePct: 150 };
  const cr = app.sanitizeCreature({
    id: "cr1", name: "Guardiano", hp: 10, hpMax: 10,
    token: { x: 500, y: 400, rot: 90, scalePct: 150, loc: clone(loc) }
  }, 0);
  assert.deepEqual(clone(cr.token.loc), loc);

  const legacy = app.sanitizeCreature({
    id: "cr2", name: "Vecchia", hp: 5, hpMax: 5, token: { x: 10, y: 20 }
  }, 1);
  assert.equal(legacy.token.loc.floorId, "esterno");
  assert.equal(legacy.token.loc.mapId, null);
  assert.equal(legacy.token.loc.x, 10);

  /* loc ostile sanificato, mai oggetti liberi */
  const hostile = app.sanitizeCreature({
    id: "cr3", name: "Ost", hp: 5, hpMax: 5,
    token: { x: 0, y: 0, loc: { mapId: "<script>", floorId: "x".repeat(200),
             x: "no", y: 1e9, evil: { a: 1 } } }
  }, 2);
  assert.equal(hostile.token.loc.mapId, null);
  assert.ok(!("evil" in hostile.token.loc));

  /* round-trip completo in campagna */
  const raw = clone(app.defaultState());
  raw.creatures = [{ id: "cr1", name: "Guardiano", hp: 10, hpMax: 10,
    token: { x: 500, y: 400, loc: clone(loc) } }];
  const st = app.sanitizeState(raw);
  assert.deepEqual(clone(st.creatures[0].token.loc), loc);
  const st2 = app.sanitizeState(clone(st));
  assert.deepEqual(clone(st2.creatures[0].token.loc), loc);
});

test("renderTokens DM: filtro puro mappa+piano attivi, loc assente = esterno", () => {
  const app = loadApp();
  const on = app.tokenOnFloor43;
  assert.equal(on({ token: { x: 1, y: 1 } }, "m1", "esterno"), true);
  assert.equal(on({ token: { x: 1, y: 1 } }, "m1", "casa-f0"), false);
  assert.equal(on({ token: { loc: { mapId: "m1", floorId: "casa-f0" } } },
                  "m1", "casa-f0"), true);
  assert.equal(on({ token: { loc: { mapId: "m1", floorId: "casa-f0" } } },
                  "m1", "esterno"), false);
  assert.equal(on({ token: { loc: { mapId: "altra", floorId: "esterno" } } },
                  "m1", "esterno"), false);
  assert.equal(on({ token: { loc: { mapId: null, floorId: "esterno" } } },
                  "m1", "esterno"), true);
  const list = [
    { id: "a", token: {} },
    { id: "b", token: { loc: { mapId: "m1", floorId: "casa-f0" } } },
    { id: "c", token: { loc: { mapId: "m1", floorId: "esterno" } } }
  ];
  assert.deepEqual(
    app.tokensOnFloor43(list, "m1", "esterno").map((c) => c.id), ["a", "c"]);
  assert.deepEqual(
    app.tokensOnFloor43(list, "m1", "casa-f0").map((c) => c.id), ["b"]);
  /* renderTokens usa il filtro per personaggi E creature */
  const src = read("src/js/map/02-vista-pedine.js");
  assert.ok(src.includes("tokensOnFloor43(state.characters"));
  assert.ok(src.includes("tokensOnFloor43(state.creatures"));
});

function splitPartyApp() {
  const app = loadApp();
  const preset = S.buildPreset("casa", { seed: "seme-segretissimo" });
  const scene = S.materializeAll(preset.scene);
  const interior = scene.floors.find((f) => f.structureId && f.level === 0);
  assert.ok(interior, "piano interno materializzato");
  scene.floors.forEach((f) => { f.fog = { mode: "none", ops: [] }; });
  scene.elements.push(
    { id: "segreto-dentro", floorId: interior.id, kind: "etichetta",
      x: 60, y: 60, text: "Tesoro nascosto dentro", secret: true },
    { id: "segreto-fuori", floorId: "esterno", kind: "etichetta",
      x: 60, y: 60, text: "Trappola segreta fuori", secret: true });
  const entry = {
    id: "mappa1", name: "Casa",
    map: { type: "blank", seed: 999, name: "Casa", image: "",
           w: scene.w, h: scene.h },
    drawing: S.elementsToDrawing(scene, "esterno"),
    fog: { mode: "none", ops: [] }, templates: [], dmPins: [],
    scene
  };
  const tok = (loc) => ({
    x: loc.x + (loc.floorId === interior.id ? interior.x : 0),
    y: loc.y + (loc.floorId === interior.id ? interior.y : 0),
    rot: 0, scalePct: 100, loc
  });
  app.state = {
    campaignName: "Campagna test",
    map: entry.map, grid: { on: true, size: 50 },
    drawing: entry.drawing, fog: { mode: "none", ops: [] },
    templates: [{ id: "tpl1", kind: "cerchio", x: 200, y: 200,
                  size: 3, angle: 0 }],
    characters: [
      { id: "pg-fuori", name: "Alda Fuori", color: "#38618c", hp: 20,
        hpMax: 20, conditions: [], visible: true, portrait: "",
        token: tok({ mapId: "mappa1", floorId: "esterno",
                     x: 120, y: 120, rot: 0, scalePct: 100 }) },
      { id: "pg-dentro", name: "Bruno Dentro", color: "#4d7c3a", hp: 18,
        hpMax: 18, conditions: [], visible: true, portrait: "",
        token: tok({ mapId: "mappa1", floorId: interior.id,
                     x: 80, y: 80, rot: 0, scalePct: 100 }) }
    ],
    creatures: [
      { id: "cr-fuori", name: "Bandito Esterno", color: "#c14e12", hp: 8,
        hpMax: 8, conditions: [], visible: true,
        token: tok({ mapId: "mappa1", floorId: "esterno",
                     x: 300, y: 200, rot: 0, scalePct: 100 }) },
      { id: "cr-dentro", name: "Guardiano Interno", color: "#7a4a8c",
        hp: 15, hpMax: 15, conditions: [], visible: true,
        token: tok({ mapId: "mappa1", floorId: interior.id,
                     x: 140, y: 100, rot: 0, scalePct: 100 }) },
      { id: "cr-nascosta", name: "Ombra Nascosta", color: "#222222",
        hp: 15, hpMax: 15, conditions: [], visible: false,
        token: tok({ mapId: "mappa1", floorId: interior.id,
                     x: 160, y: 100, rot: 0, scalePct: 100 }) }
    ],
    monsters: [], npcs: [], handouts: [], factions: [],
    initiative: { round: 2, activeId: "in1", entries: [
      { id: "in1", charId: null, creatureId: "cr-fuori",
        name: "Bandito Esterno", init: 15, visible: true },
      { id: "in2", charId: null, creatureId: "cr-dentro",
        name: "Guardiano Interno", init: 12, visible: true }
    ] },
    history: [{ total: 17, label: "Guardiano Interno attacca",
                name: "", formula: "1d20+5",
                detail: "Guardiano Interno 1d20 [12]" }],
    maps: [entry], currentMapId: "mappa1", clock: { day: 1, minutes: 480 }
  };
  app.activeFloorId = "esterno"; /* DM guarda fuori */
  return { app, scene, interior, entry };
}

test("snapshot per piano: party diviso, piani diversi, nessun leak", () => {
  const { app, scene, interior } = splitPartyApp();
  const fuori = app.buildPlayerSnapshotForPlayer43({ charId: "pg-fuori" });
  const dentro = app.buildPlayerSnapshotForPlayer43({ charId: "pg-dentro" });
  const locale = app.buildPlayerSnapshot();

  /* finestra locale = focus DM (esterno) */
  assert.equal(locale.floor.id, "esterno");
  assert.equal(fuori.floor.id, "esterno");
  assert.equal(dentro.floor.id, interior.id);
  assert.notEqual(fuori.floor.id, dentro.floor.id);

  const names = (snap) => snap.tokens.map((t) => t.name);
  assert.ok(names(fuori).includes("Alda Fuori"));
  assert.ok(names(fuori).includes("Bandito Esterno"));
  assert.ok(!names(fuori).includes("Bruno Dentro"));
  assert.ok(!names(fuori).includes("Guardiano Interno"));
  assert.ok(names(dentro).includes("Bruno Dentro"));
  assert.ok(names(dentro).includes("Guardiano Interno"));
  assert.ok(!names(dentro).includes("Alda Fuori"));
  assert.ok(!names(dentro).includes("Bandito Esterno"));
  assert.ok(!names(dentro).includes("Ombra Nascosta"), "nascosta mai");

  /* disegno: solo elementi del proprio piano */
  const insideIds = new Set(scene.elements
    .filter((e) => e.floorId === interior.id).map((e) => e.id));
  const outsideIds = new Set(scene.elements
    .filter((e) => e.floorId === "esterno").map((e) => e.id));
  for (const o of dentro.drawing.objects)
    assert.ok(insideIds.has(o.id), "elemento estraneo dentro: " + o.id);
  for (const o of fuori.drawing.objects)
    assert.ok(!insideIds.has(o.id) || outsideIds.has(o.id),
      "elemento interno trapelato fuori: " + o.id);
  assert.ok(dentro.drawing.objects.length > 0);

  /* niente seme, segreti, strutture grezze, destinazioni portali */
  for (const snap of [fuori, dentro, locale]) {
    const json = JSON.stringify(snap);
    assert.ok(!json.includes("seme-segretissimo"), "seme scena mai");
    assert.ok(!json.includes("Tesoro nascosto"), "segreto interno mai");
    assert.ok(!json.includes("Trappola segreta"), "segreto esterno mai");
    assert.ok(!json.includes("Ombra Nascosta"), "creatura nascosta mai");
    assert.ok(!json.includes('"floorIds"'), "strutture non grezze");
    assert.ok(!json.includes('"toFloorId"'), "destinazioni portali mai");
    assert.ok(!json.includes('"secret"'), "nessun campo secret");
    assert.equal(snap.map.seed, 0, "seed mappa azzerato sui preset");
  }
  /* il giocatore dentro non vede nomi/iniziativa di fuori e viceversa */
  assert.deepEqual(fuori.initiative.map((e) => e.name), ["Bandito Esterno"]);
  assert.deepEqual(dentro.initiative.map((e) => e.name),
                   ["Guardiano Interno"]);
  assert.ok(!JSON.stringify(fuori.history).includes("Guardiano Interno"),
    "cronologia anonimizzata per chi è fuori");
  assert.ok(JSON.stringify(dentro.history).includes("Guardiano Interno"));
  /* sagome DM solo sul piano del DM */
  assert.equal(fuori.templates.length, 1);
  assert.equal(dentro.templates.length, 0);
  /* strutture pubbliche del piano: dentro solo la propria casa */
  assert.ok(dentro.scene.structures.every(
    (st) => st.id === interior.structureId));
  assert.ok(fuori.scene.structures.length >= 1);
});

test("personalizzazione esistente: ogni giocatore riceve il suo piano", () => {
  const { app, interior } = splitPartyApp();
  const base = app.buildPlayerSnapshot(); /* focus DM, installa il wrap */
  assert.equal(base.floor.id, "esterno");
  const perDentro = app.sessionPersonalize({ charId: "pg-dentro" }, base);
  assert.equal(perDentro.floor.id, interior.id);
  assert.equal(perDentro.you.charId, "pg-dentro");
  assert.ok(perDentro.tokens.some((t) => t.name === "Bruno Dentro"));
  const perFuori = app.sessionPersonalize({ charId: "pg-fuori" }, base);
  assert.equal(perFuori.floor.id, "esterno");
  const spettatore = app.sessionPersonalize({ charId: "" }, base);
  assert.equal(spettatore.floor.id, "esterno", "spettatore segue il DM");
  assert.equal(spettatore.you, null);
  /* wrap installato una volta sola */
  const wrapped = app.sessionPersonalize;
  app.buildPlayerSnapshot();
  assert.equal(app.sessionPersonalize, wrapped);
});

test("DM dentro, giocatore fuori: focus e piano personale si invertono", () => {
  const { app, interior } = splitPartyApp();
  app.activeFloorId = interior.id;
  /* proiezione DM sul piano interno, come projectActiveFloor */
  const scene = app.state.maps[0].scene;
  app.state.drawing = S.elementsToDrawing(scene, interior.id);
  const locale = app.buildPlayerSnapshot();
  assert.equal(locale.floor.id, interior.id, "locale segue il DM dentro");
  const fuori = app.buildPlayerSnapshotForPlayer43({ charId: "pg-fuori" });
  assert.equal(fuori.floor.id, "esterno");
  assert.ok(fuori.tokens.some((t) => t.name === "Bandito Esterno"));
  assert.ok(!fuori.tokens.some((t) => t.name === "Guardiano Interno"));
});

test("settings: niente voce Iniziativa, alias migrato, profili puliti", () => {
  const src = read("src/js/settings-factions.js");
  assert.ok(!src.includes('["iniziativa","Iniziativa"]'));
  assert.ok(src.includes('["sessione","Sessione e iniziativa"]'));
  assert.ok(src.includes('SECTION_ALIASES = { iniziativa: "sessione" }'));
  assert.ok(src.includes("migrateSections(out.sectionOrder)"));
  assert.ok(src.includes("migrateSections(out.hiddenSections)"));
  for (const line of src.split("\n"))
    if (line.includes("order: [") || line.trim().startsWith('"'))
      assert.ok(!line.includes('"iniziativa"'),
        "iniziativa residua nei profili: " + line);
});

test("ui43.css: classi rnd-* e scroll griglia preset", () => {
  const css = read("src/styles/ui43.css");
  for (const sel of [".rnd-row{", ".rnd-preview{", ".rnd-lock{",
                     ".map-preset-pop .map-preset-grid{"])
    assert.ok(css.includes(sel), "selettore mancante: " + sel);
  const grid = css.slice(css.indexOf(".map-preset-pop .map-preset-grid{"));
  assert.ok(grid.includes("overflow-y:auto"));
  assert.ok(grid.includes("max-height:"));
  assert.ok(css.includes(
    '.rnd-row input[type="checkbox"]:checked + .rnd-lock'));
});
