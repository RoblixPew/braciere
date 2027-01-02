/* Crate ponte Rust/WASM (pivot 5.0, blocco 0+1): superficie JSON
 * bc_call sopra l'ABI bc_* 4.3, flag+fallback per operazione, golden
 * JS<->Rust. Il primo consumatore reale e' la CD concentrazione in
 * applyHp (src/js/session/01-tavolo.js). */
"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

function wasmBytes() {
  const m = read("src/js/rust-bridge-wasm.js").match(/"([A-Za-z0-9+/=]+)"/);
  assert.ok(m, "base64 wasm presente");
  return Buffer.from(m[1], "base64");
}

/* Carica wasm+glue in una sandbox con window finto, come in pagina. */
async function loadGlue({ withWasm = true, flags = null } = {}) {
  const window = {};
  if (flags) window.__BRACIERE_BRIDGE_FLAGS = flags;
  const sandbox = {
    window, console, TextEncoder, TextDecoder, WebAssembly,
    atob: (s) => Buffer.from(s, "base64").toString("binary")
  };
  vm.createContext(sandbox);
  if (withWasm) vm.runInContext(read("src/js/rust-bridge-wasm.js"), sandbox);
  vm.runInContext(read("src/js/rust-bridge-glue.js"), sandbox);
  const api = window.BraciereBridge;
  assert.ok(api, "BraciereBridge esposto");
  assert.equal(window.BraciereRustCore, api, "alias 4.3");
  await api.ready;
  return api;
}

const jsConcentrationDc = (dealt) => Math.max(10, Math.floor(dealt / 2));

test("wasm ponte: import solo getrandom/wasm_js, ABI legacy bc_* invariata", async () => {
  const bytes = wasmBytes();
  /* Budget bundle (audit §10, misurato a ogni blocco): core+data+net
   * = 597.334 B grezzi / ~173 KB gzip al blocco net
   * (docs/pivot/blocco-net.md). Il tetto qui e' una guardia anti-
   * regressione, non un obiettivo: superarlo richiede misura e
   * decisione dichiarata nel report del blocco. */
  assert.ok(bytes.length > 10000 && bytes.length < 700000,
    "dimensione wasm entro budget dichiarato: " + bytes.length);
  /* Blocco net: getrandom/wasm_js e' chiamata (chiavi/token), quindi
   * il modulo importa le placeholder wasm-bindgen. Devono essere
   * SOLO quelle (nessun altro import JS) e la glue le fornisce senza
   * CLI wasm-bindgen (shim crypto.getRandomValues). */
  const modulo = new WebAssembly.Module(bytes);
  const imports = WebAssembly.Module.imports(modulo);
  assert.ok(imports.length > 0, "import getrandom presenti");
  for (const imp of imports) {
    assert.ok(
      imp.module === "__wbindgen_placeholder__" ||
      imp.module === "__wbindgen_externref_xform__",
      "import inatteso: " + imp.module + "." + imp.name);
  }
  assert.ok(imports.some((i) => i.name.startsWith("__wbg_getRandomValues")),
    "getRandomValues importata");
  let exportsRef = null;
  const heap = [undefined, null, true, false];
  const placeholder = {}, xform = {};
  for (const imp of imports) {
    const dest = imp.module.includes("externref") ? xform : placeholder;
    if (imp.name.startsWith("__wbg_getRandomValues")) {
      dest[imp.name] = (ptr, len) => {
        try {
          globalThis.crypto.getRandomValues(
            new Uint8Array(exportsRef.memory.buffer, ptr, len));
        } catch (e) {
          exportsRef.__wbindgen_exn_store(heap.push(e) - 1);
        }
      };
    } else if (imp.name === "__wbindgen_object_drop_ref") {
      dest[imp.name] = (i) => { if (i >= 4) heap[i] = undefined; };
    } else {
      dest[imp.name] = () => 0;
    }
  }
  const instance = await WebAssembly.instantiate(modulo, {
    "__wbindgen_placeholder__": placeholder,
    "__wbindgen_externref_xform__": xform
  });
  exportsRef = instance.exports;
  const e = instance.exports;
  assert.equal(e.bc_abi_version(), 1);
  assert.equal(e.bc_bridge_version(), 1);
  assert.equal(e.bc_concentration_dc(50), 25);
  assert.equal(e.bc_concentration_dc(3), 10);
  const call = (fn, s) => {
    const b = new TextEncoder().encode(s);
    new Uint8Array(e.memory.buffer, 1024, b.length).set(b);
    return fn(1024, b.length);
  };
  assert.equal(call(e.bc_formula_mean_x100, "4d6kh3"), 1224);
  assert.equal(call(e.bc_formula_mean_x100, "2d20kh1"), 1383);
  assert.equal(call(e.bc_formula_valid, "2d6+3"), 1);
  assert.equal(call(e.bc_formula_valid, "banana"), 0);
  assert.equal(call(e.bc_session_code_valid, "ABCDE-23456"), 1);
  assert.equal(call(e.bc_session_code_valid, "AB0DE-23456"), 0);
});

test("golden concentrazione: Rust == JS 4.3 per ogni danno, flag e fallback", async () => {
  const api = await loadGlue();
  assert.equal(api.usingWasm, true);
  for (let dealt = 0; dealt <= 300; dealt++) {
    assert.equal(api.concentrationDc(dealt), jsConcentrationDc(dealt),
      "danno " + dealt);
  }
  /* flag spento: fallback JS, stesso risultato */
  api.setFlag("concentrazioneCd", false);
  for (let dealt = 0; dealt <= 300; dealt++) {
    assert.equal(api.concentrationDc(dealt), jsConcentrationDc(dealt));
  }
  api.setFlag("concentrazioneCd", true);
  /* WASM assente: fallback identico, mai eccezioni */
  const noWasm = await loadGlue({ withWasm: false });
  assert.equal(noWasm.usingWasm, false);
  for (let dealt = 0; dealt <= 300; dealt++) {
    assert.equal(noWasm.concentrationDc(dealt), jsConcentrationDc(dealt));
  }
  /* input sporchi normalizzati allo stesso modo nei due percorsi */
  assert.equal(api.concentrationDc(-5), 10);
  assert.equal(api.concentrationDc(NaN), 10);
  assert.equal(noWasm.concentrationDc(-5), 10);
});

test("golden formule/codici/seme: ponte, fallback e legacy coincidono", async () => {
  const api = await loadGlue();
  const noWasm = await loadGlue({ withWasm: false });

  const formule = [
    ["2d6+3", true], ["4d6kh3", true], ["2d20kl1", true], ["d8", true],
    ["1d20-1", true], ["2d6+1d4+2", true], ["banana", false],
    ["", false], ["2d6+", false], ["2d6kh9", false], ["0d6", false],
    ["2d1", false], ["101d6", false]
  ];
  for (const [f, valida] of formule) {
    assert.equal(api.formulaValid(f), valida, "formula " + f);
  }
  assert.equal(api.formulaMean("4d6kh3"), 12.24);
  assert.equal(api.formulaMean("2d20kh1"), 13.83);
  assert.equal(api.formulaMean("2d6+3"), 10);
  assert.equal(api.formulaMean("banana"), null);
  assert.equal(noWasm.formulaMean("2d6+3"), null, "fallback media: null (4.3)");
  api.setFlag("formulaMedia", false);
  assert.equal(api.formulaMean("2d6+3"), null, "flag spento: fallback");
  api.setFlag("formulaMedia", true);

  const codici = ["ABCDE-23456", "abcde-23456", "AB0DE-23456",
    "ABCDE23456", "ABCD-23456", "ABCDE-2345I", "  ABCDE-23456  ", ""];
  for (const c of codici) {
    assert.equal(api.sessionCodeValid(c), noWasm.sessionCodeValid(c),
      "codice " + JSON.stringify(c));
  }
  assert.equal(api.sessionCodeValid("ABCDE-23456"), true);

  for (const seme of ["taverna", "preset-1", "", "città"]) {
    for (const n of [2, 6, 20, 100]) {
      assert.equal(api.seededBelow(seme, n), noWasm.seededBelow(seme, n),
        `seme ${seme} n ${n}`);
      assert.ok(api.seededBelow(seme, n) < n);
    }
  }
});

test("superficie JSON: ponte.info, operazioni ignote = null, mai eccezioni", async () => {
  const api = await loadGlue();
  const info = api.call("ponte.info", {});
  assert.equal(info.versione_ponte, 1);
  assert.equal(info.versione_abi, 1);
  assert.ok(info.operazioni.includes("concentrazione.cd"));
  assert.equal(api.call("operazione.che.non.esiste", {}), null);
  assert.equal(api.call("concentrazione.cd", {}), null);
  /* roundtrip JSON: l'oggetto nasce nel realm vm della glue */
  assert.deepEqual(
    JSON.parse(JSON.stringify(api.call("formula.info", { formula: "2d6+3" }))),
    { testo: "2d6+3", minimo: 5, massimo: 15, media_x100: 1000 });
  const noWasm = await loadGlue({ withWasm: false });
  assert.equal(noWasm.call("ponte.info", {}), null);
});

test("primo consumatore reale: applyHp chiama il ponte con fallback", () => {
  const src = read("src/js/session/01-tavolo.js");
  assert.match(src, /window\.BraciereBridge\.concentrationDc\(dealt\)/);
  assert.match(src, /Math\.max\(10, Math\.floor\(dealt \/ 2\)\)/,
    "fallback JS 4.3 resta nel consumatore");
  /* aggancio script nel template, UI/CSS intatti */
  const tpl = read("src/index.template.html");
  assert.match(tpl, /\/\*@include js\/rust-bridge-wasm\.js \*\//);
  assert.match(tpl, /\/\*@include js\/rust-bridge-glue\.js \*\//);
});

test("crate ponte, core 5.0 e documenti presenti", () => {
  for (const p of [
    "crates/braciere-core/Cargo.toml",
    "crates/braciere-core/src/lib.rs",
    "crates/braciere-bridge/Cargo.toml",
    "crates/braciere-bridge/src/lib.rs",
    "crates/braciere-bridge/src/abi.rs",
    "tools/build-wasm.js",
    "src/js/rust-bridge-glue.js",
    "docs/migrazione-rust.md",
    "docs/piano-5.0-rust.md",
    "docs/pivot/blocco-ponte-core.md"
  ]) assert.ok(fs.existsSync(path.join(ROOT, p)), p);
  const bridgeToml = read("crates/braciere-bridge/Cargo.toml");
  assert.match(bridgeToml, /crate-type = \["cdylib", "rlib"\]/);
  assert.match(bridgeToml, /getrandom.*wasm_js/, "getrandom wasm_js dichiarata");
});
