#!/usr/bin/env node
/* Braciere — compila il crate ponte Rust (crates/braciere-bridge, che
 * incorpora core 5.0, data e net a strati senza trasporto) in WASM e
 * lo incorpora come base64 in src/js/rust-bridge-wasm.js (il frontend
 * e' un file unico: niente fetch esterni, funziona
 * offline/desktop/telefono). Gli import getrandom/wasm_js li
 * fornisce la glue (shim crypto.getRandomValues, blocco net).
 * Richiede: rustup target add wasm32-unknown-unknown
 */
"use strict";
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const ROOT = path.join(__dirname, "..");
const CRATE = path.join(ROOT, "crates", "braciere-bridge");
const WASM = path.join(
  CRATE, "target", "wasm32-unknown-unknown", "release", "braciere_bridge.wasm");
const OUT = path.join(ROOT, "src", "js", "rust-bridge-wasm.js");

function main() {
  const cargo = process.env.CARGO ||
    (fs.existsSync(path.join(process.env.HOME || "", ".cargo", "bin", "cargo"))
      ? path.join(process.env.HOME, ".cargo", "bin", "cargo")
      : "cargo");
  execFileSync(cargo, ["build", "--release", "--target", "wasm32-unknown-unknown"],
    { cwd: CRATE, stdio: "inherit" });
  const bytes = fs.readFileSync(WASM);
  const b64 = bytes.toString("base64");
  const js =
    "/* Generato da tools/build-wasm.js: crate ponte Rust\n" +
    " * (crates/braciere-bridge + core/data/net 5.0) compilato WASM, " +
    bytes.length + " byte. Non modificare a mano. */\n" +
    "window.__BRACIERE_BRIDGE_WASM_B64 = \"" + b64 + "\";\n";
  fs.writeFileSync(OUT, js);
  /* Budget bundle (audit pivot §10): misurato a ogni blocco. */
  const gz = zlib.gzipSync(bytes, { level: 9 }).length;
  console.log("wasm: " + bytes.length + " byte (gzip " + gz +
    ") -> src/js/rust-bridge-wasm.js (" + js.length + " byte)");
}

if (require.main === module) main();
module.exports = { main };
