#!/usr/bin/env node
/* Braciere — compila il crate renderer wgpu 5.0
 * (crates/braciere-renderer) in WASM, genera la glue con
 * wasm-bindgen-cli 0.2.132 e la impacchetta con il WASM base64 in
 * src/js/renderer50-asset.js.
 *
 * L'asset NON è incluso nel template: tools/build.js lo copia
 * accanto a dist/braciere.html e docs/index.html e la glue
 * (src/js/renderer50.js) lo carica SOLO col flag renderer 5.0
 * acceso. A flag spento la pagina non scarica/esegue un byte di
 * renderer e la vista Three.js 4.3 è invariata.
 *
 * Richiede: rustup target add wasm32-unknown-unknown,
 * wasm-bindgen-cli 0.2.132 nel PATH o in ~/.cargo/bin
 * (cargo install wasm-bindgen-cli --version 0.2.132, oppure il
 * binario precompilato dalle release wasm-bindgen).
 */
"use strict";
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const ROOT = path.join(__dirname, "..");
const CRATE = path.join(ROOT, "crates", "braciere-renderer");
const WASM = path.join(
  CRATE, "target", "wasm32-unknown-unknown", "release",
  "braciere_renderer.wasm");
const OUT_DIR = path.join(CRATE, "target", "wasm-bindgen");
const OUT = path.join(ROOT, "src", "js", "renderer50-asset.js");

function trova(nome) {
  const inCargo = path.join(process.env.HOME || "", ".cargo", "bin", nome);
  return fs.existsSync(inCargo) ? inCargo : nome;
}

function main() {
  const cargo = process.env.CARGO || trova("cargo");
  const bindgen = process.env.WASM_BINDGEN || trova("wasm-bindgen");
  execFileSync(cargo,
    ["build", "--release", "--target", "wasm32-unknown-unknown"],
    { cwd: CRATE, stdio: "inherit" });
  fs.mkdirSync(OUT_DIR, { recursive: true });
  execFileSync(bindgen,
    ["--target", "web", "--no-typescript", "--out-dir", OUT_DIR, WASM],
    { stdio: "inherit" });

  const wasm = fs.readFileSync(path.join(OUT_DIR, "braciere_renderer_bg.wasm"));
  let glue = fs.readFileSync(path.join(OUT_DIR, "braciere_renderer.js"), "utf8");
  /* Glue ESM -> script classico in IIFE: niente export/import.meta,
   * init chiamato dalla glue con i byte WASM (base64 sotto). */
  glue = glue
    .replace(/^export class VistaRenderer50/m, "class VistaRenderer50")
    .replace(/^export \{ initSync, __wbg_init as default \};?$/m, "")
    .replace(
      "module_or_path = new URL('braciere_renderer_bg.wasm', import.meta.url);",
      "throw new Error('renderer50: init richiede i byte WASM');");
  if (/^export |import\.meta/m.test(glue)) {
    throw new Error("glue wasm-bindgen non trasformata del tutto");
  }
  const js =
    "/* Generato da tools/build-renderer-wasm.js: renderer wgpu 5.0\n" +
    " * (crates/braciere-renderer) WASM " + wasm.length + " byte +\n" +
    " * glue wasm-bindgen 0.2.132. Caricato SOLO col flag renderer\n" +
    " * 5.0 acceso (src/js/renderer50.js). Non modificare a mano. */\n" +
    "(function () {\n\"use strict\";\n" +
    "var WASM_B64 = \"" + wasm.toString("base64") + "\";\n" +
    glue + "\n" +
    "window.__BraciereRenderer50Asset = {\n" +
    "  wasmB64: WASM_B64,\n" +
    "  init: __wbg_init,\n" +
    "  VistaRenderer50: VistaRenderer50\n" +
    "};\n})();\n";
  fs.writeFileSync(OUT, js);
  /* Budget bundle (audit pivot §10): misurato a ogni blocco. */
  const gzWasm = zlib.gzipSync(wasm, { level: 9 }).length;
  const gzAsset = zlib.gzipSync(Buffer.from(js), { level: 9 }).length;
  console.log("renderer wasm: " + wasm.length + " byte (gzip " + gzWasm +
    "), glue " + glue.length + " byte -> src/js/renderer50-asset.js (" +
    js.length + " byte, gzip " + gzAsset + ")");
}

if (require.main === module) main();
module.exports = { main };
