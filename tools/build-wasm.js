#!/usr/bin/env node
/* Braciere 4.3 — compila il nucleo Rust in WASM e lo incorpora come
 * base64 in src/js/rust-core-wasm.js (il frontend e' un file unico:
 * niente fetch esterni, funziona offline/desktop/telefono).
 * Richiede: rustup target add wasm32-unknown-unknown
 */
"use strict";
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const CRATE = path.join(ROOT, "crates", "braciere-core");
const WASM = path.join(
  CRATE, "target", "wasm32-unknown-unknown", "release", "braciere_core.wasm");
const OUT = path.join(ROOT, "src", "js", "rust-core-wasm.js");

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
    "/* Generato da tools/build-wasm.js: nucleo Rust (crates/braciere-core)\n" +
    " * compilato WASM, " + bytes.length + " byte. Non modificare a mano. */\n" +
    "window.__BRACIERE_CORE_WASM_B64 = \"" + b64 + "\";\n";
  fs.writeFileSync(OUT, js);
  console.log("wasm: " + bytes.length + " byte -> src/js/rust-core-wasm.js (" +
    js.length + " byte)");
}

if (require.main === module) main();
module.exports = { main };
