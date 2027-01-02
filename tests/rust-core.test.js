/* Nucleo Rust/WASM: il modulo incorporato deve istanziarsi e rispondere. */
"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");

test("wasm nucleo Rust: abi, concentrazione, formule, codici", async () => {
  const src = fs.readFileSync(path.join(ROOT, "src/js/rust-core-wasm.js"), "utf8");
  const m = src.match(/"([A-Za-z0-9+/=]+)"/);
  assert.ok(m, "base64 wasm presente");
  const bytes = Buffer.from(m[1], "base64");
  assert.ok(bytes.length > 10000 && bytes.length < 200000,
    "dimensione wasm sensata: " + bytes.length);
  const { instance } = await WebAssembly.instantiate(bytes, {});
  const e = instance.exports;
  assert.equal(e.bc_abi_version(), 1);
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

test("crate e documenti migrazione presenti", () => {
  for (const p of [
    "crates/braciere-core/Cargo.toml",
    "crates/braciere-core/src/lib.rs",
    "tools/build-wasm.js",
    "src/js/rust-core-glue.js",
    "docs/migrazione-rust.md",
    "docs/piano-5.0-rust.md"
  ]) assert.ok(fs.existsSync(path.join(ROOT, p)), p);
});
