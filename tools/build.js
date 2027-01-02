#!/usr/bin/env node
/* Braciere 4.2 — build dei sorgenti modulari.
 *
 * Sorgenti:
 *   src/index.template.html  + src/styles/*.css + src/js/*.js  -> dist/braciere.html
 *   src/index.template.html                                    -> docs/index.html (copia identica)
 *   src/session/**                                             -> docs/sessione/**
 *   src/session/index.html                                     -> docs/sessione/index.html
 *
 * I blocchi di codice restano nei file dedicati: per modificare il
 * frontend si edita src/js/<modulo>.js o src/styles/<foglio>.css, poi
 * `node tools/build.js && node tools/extract.js` rigenera dist/docs e
 * i moduli puri testabili. Nessuna dipendenza npm.
 */
"use strict";
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const SRC = path.join(ROOT, "src");
const INCLUDE_RE = /[ \t]*\/\*@include (styles|js|shared)\/([A-Za-z0-9._/-]+) \*\/[ \t]*/g;

function read(p) { return fs.readFileSync(p, "utf8"); }
function write(p, text) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, text);
}

function buildMain() {
  const template = read(path.join(SRC, "index.template.html"));
  const missing = [];
  const out = template.replace(INCLUDE_RE, (m, kind, name) => {
    const file = path.join(SRC, kind, name);
    if (!fs.existsSync(file)) { missing.push(kind + "/" + name); return m; }
    return read(file).replace(/\s+$/, "");
  });
  if (missing.length) {
    throw new Error("Include mancanti: " + missing.join(", "));
  }
  write(path.join(ROOT, "dist", "braciere.html"), out);
  write(path.join(ROOT, "docs", "index.html"), out);
  /* Asset renderer wgpu 5.0 (dietro flag, caricato solo a flag
   * acceso da renderer50.js): accanto alla pagina, mai incluso. */
  const asset50 = path.join(SRC, "js", "renderer50-asset.js");
  if (fs.existsSync(asset50)) {
    copyFileBinary(asset50, path.join(ROOT, "dist", "renderer50-asset.js"));
    copyFileBinary(asset50, path.join(ROOT, "docs", "renderer50-asset.js"));
  }
  console.log("build: dist/braciere.html + docs/index.html (" + out.length + " byte)");
}

/* Copia binaria: mai leggere/scrivere i file copiati come testo UTF-8.
 * La vecchia copia read(utf8)+write corrompeva le icone PNG della
 * sessione (byte non validi UTF-8 sostituiti, file più grandi e
 * illeggibili). copyFileSync copia i byte esatti per qualunque tipo. */
function copyFileBinary(from, to) {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
}

function copyDir(src, dst) {
  if (!fs.existsSync(src)) return 0;
  let count = 0;
  for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
    if (ent.name === ".DS_Store") continue;
    const s = path.join(src, ent.name);
    const d = path.join(dst, ent.name);
    if (ent.isDirectory()) count += copyDir(s, d);
    else { copyFileBinary(s, d); count++; }
  }
  return count;
}

/* destDir è parametrizzabile per i test (build in cartella temporanea,
 * senza rigenerare docs/sessione nel repo). */
function buildSession(destDir) {
  const src = path.join(SRC, "session");
  if (!fs.existsSync(src)) return;
  const dst = destDir || path.join(ROOT, "docs", "sessione");
  // Ricrea solo i file generati, senza toccare eventuali file manuali.
  fs.rmSync(dst, { recursive: true, force: true });
  const n = copyDir(src, dst);
  // nucleo condiviso della sessione (stessa fonte inclusa nell'app DM)
  const shared = path.join(SRC, "shared", "session-core.js");
  if (fs.existsSync(shared)) {
    copyFileBinary(shared, path.join(dst, "js", "session-core.js"));
  }
  /* Vista 3D giocatori (Blocco 3): stessa scena Three.js del DM,
     asset pigri accanto alla pagina Sessione — caricati solo se
     il giocatore sceglie 3D, mai nella shell 2D. Fonte unica in
     src/js, copie generate mai editate a mano. */
  for (const asset of ["vendor-three.js", "map3d.js"]) {
    const from = path.join(SRC, "js", asset);
    if (fs.existsSync(from))
      copyFileBinary(from, path.join(dst, "js", asset));
  }
  // icone condivise con la pagina principale (PWA / manifest sessione):
  // copia binaria, hash identico alla sorgente (test in release.test.js)
  for (const icon of ["icon-192.png", "icon-512.png", "icon.svg"]) {
    const from = path.join(ROOT, "docs", icon);
    if (fs.existsSync(from)) copyFileBinary(from, path.join(dst, icon));
  }
  console.log("build: " + dst + " (" + n + " file)");
}

function main() {
  buildMain();
  buildSession();
}

if (require.main === module) main();
module.exports = { buildMain, buildSession, copyDir, copyFileBinary };
