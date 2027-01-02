/* Braciere 5.0 pivot — renderer wgpu dietro flag nella Mappa 4.3:
 * flag spento = nessun effetto (Three.js/dadi invariati), asset
 * WASM lazy fuori dal template, conversioni mappa->scena e
 * pedine, guardie giocatori (snapshot/nebbia/trappole). */
"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const sorgente = read("src/js/renderer50.js");

function carica(flag) {
  const store = {};
  const sandbox = {
    console,
    setInterval: () => 0,
    setTimeout,
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
    performance: { now: () => 0 },
    document: {
      readyState: "complete",
      querySelectorAll: () => [],
      createElement: () => ({ style: {}, setAttribute() {}, appendChild() {} }),
      head: { appendChild() {} },
      addEventListener() {}
    }
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.location = { search: "" };
  sandbox.localStorage = {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; }
  };
  if (flag != null) sandbox.__BRACIERE_RENDERER50__ = flag;
  vm.createContext(sandbox);
  vm.runInContext(sorgente, sandbox);
  return sandbox;
}

test("flag spento: solo API flag, nessun asset, nessuna vista", () => {
  const g = carica(false);
  assert.equal(g.BraciereRenderer50.attivo(), false);
  assert.equal(g.BraciereRenderer50._interni, undefined);
  assert.equal(g.__BraciereRenderer50Asset, undefined);
  assert.equal(g.BraciereRenderer50.stato().viste.length, 0);
});

test("flag acceso: conversioni pure disponibili", () => {
  const g = carica(true);
  assert.equal(g.BraciereRenderer50.attivo(), true);
  assert.ok(g.BraciereRenderer50._interni);
});

test("scenaJson mappa vera: stanze/muri/oggetti/pedine in quadretti", () => {
  const { scenaJson } = carica(true).BraciereRenderer50._interni;
  const data = {
    audience: "dm",
    map: { w: 1600, h: 1100 }, grid: { size: 50 },
    rooms: [{ x: 600, y: 400, w: 400, h: 300 }],
    drawing: { objects: [
      { type: "porta", x: 800, y: 400, size: 50 },
      { type: "oggetto", kind: "torcia", x: 700, y: 500, size: 50, col: "#e86e28", mat: "ferro" },
      { type: "oggetto", kind: "trappola", x: 900, y: 500, size: 50 }
    ] },
    tokens: [
      { id: "a", kind: "char", name: "Aria", x: 800, y: 550, rot: 90,
        scalePct: 100, color: "#d96c2c", visible: true, hp: 9, hpMax: 12,
        look3d: { model: "mago", weapon: "bastone" }, conditions: ["prono"] },
      { id: "b", kind: "creature", name: "Drago delle braci", x: 900, y: 550,
        scalePct: 200, color: "#a03a2a", visible: false, hp: 50, hpMax: 80 }
    ]
  };
  const scena = scenaJson(data);
  assert.equal(scena.preset, null);
  assert.equal(scena.stanze.length, 1);
  assert.deepEqual([scena.stanze[0].w, scena.stanze[0].h], [8, 6]);
  assert.ok(scena.muri.length >= 4, "perimetro stanza estruso");
  assert.equal(scena.oggetti.length, 3, "DM vede anche la trappola");
  assert.equal(scena.pedine.length, 2);
  assert.equal(scena.pedine[0].tipo, "eroe");
  assert.equal(scena.pedine[0].variante, 1, "mago");
  assert.equal(scena.pedine[0].arma, "bastone");
  assert.deepEqual(scena.pedine[0].condizioni, ["prono"]);
  assert.equal(scena.pedine[1].tipo, "drago");
  assert.equal(scena.pedine[1].nascosta, true, "nascosta = fantasma per il DM");
  assert.equal(scena.pedine[1].scala, 2);

  /* Giocatori: trappola esclusa, nascosta mai marcata (filtrata prima). */
  const scenaG = scenaJson({ ...data, audience: "giocatori" });
  assert.equal(scenaG.oggetti.length, 2);
  assert.equal(scenaG.pedine[1].nascosta, false);
});

test("modelloPedina: mostri/non-morti/animali/armi dal nome", () => {
  const { modelloPedina } = carica(true).BraciereRenderer50._interni;
  const casi = [
    [{ kind: "creature", name: "Goblin" }, "mostro", 0],
    [{ kind: "creature", name: "Ogre" }, "mostro", 2],
    [{ kind: "creature", name: "Scheletro" }, "nonmorto", 0],
    [{ kind: "creature", name: "Vampiro" }, "nonmorto", 3],
    [{ kind: "creature", name: "Lupo" }, "animale", 0],
    [{ kind: "creature", name: "Golem di pietra" }, "costrutto", 0],
    [{ kind: "char", name: "Borin", look3d: { model: "ladro", weapon: "arco-lungo" } }, "eroe", 2]
  ];
  for (const [t, tipo, variante] of casi) {
    const m = modelloPedina(t);
    assert.equal(m.tipo, tipo, t.name);
    assert.equal(m.variante, variante, t.name);
  }
  assert.equal(modelloPedina(casi[6][0]).arma, "arco");
});

test("pointFogged: stessa semantica nebbia di map3d", () => {
  const { pointFogged } = carica(true).BraciereRenderer50._interni;
  const fog = { mode: "fog", ops: [
    { op: "reveal", shape: { type: "rect", x: 0, y: 0, w: 100, h: 100 } },
    { op: "hide", shape: { type: "circle", x: 50, y: 50, r: 10 } }
  ] };
  assert.equal(pointFogged({ x: 20, y: 20 }, fog), false);
  assert.equal(pointFogged({ x: 50, y: 50 }, fog), true);
  assert.equal(pointFogged({ x: 500, y: 500 }, fog), true);
  assert.equal(pointFogged({ x: 50, y: 50 }, null), false);
});

test("asset WASM: fuori dal template, glue inclusa dopo map3d", () => {
  const template = read("src/index.template.html");
  assert.ok(template.includes("/*@include js/renderer50.js */"));
  assert.ok(!template.includes("renderer50-asset"),
    "asset lazy: mai incluso nella pagina");
  assert.ok(template.indexOf("js/map3d.js") < template.indexOf("js/renderer50.js"),
    "glue dopo map3d (barre 3D esistenti)");
  const asset = read("src/js/renderer50-asset.js");
  assert.ok(asset.includes("__BraciereRenderer50Asset"));
  assert.ok(asset.length > 1_000_000, "WASM base64 presente");
  const build = read("tools/build.js");
  assert.ok(build.includes("renderer50-asset.js"),
    "build copia l'asset accanto alla pagina");
});

test("crate renderer: niente egui, niente dadi, moduli estratti", () => {
  const manifest = read("crates/braciere-renderer/Cargo.toml");
  assert.ok(!/^\s*(egui|eframe)\s*=/m.test(manifest), "nessuna dipendenza egui");
  assert.ok(/wgpu = \{ version = "24", features = \["webgl"\] \}/.test(manifest));
  for (const modulo of ["renderer", "scena", "edifici", "editor",
                        "materiali", "pedine3d", "modello", "mappa", "web"]) {
    assert.ok(fs.existsSync(path.join(ROOT, "crates/braciere-renderer/src", modulo + ".rs")),
      modulo);
  }
  const scena = read("crates/braciere-renderer/src/scena.rs");
  assert.ok(!scena.includes("dadi3d"), "variante Dadi rimossa in estrazione");
});
