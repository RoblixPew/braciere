#!/usr/bin/env node
/* Assembla il frontend dell'APK giocatori in apps/android-player/dist
 * (fuori da docs/: la pagina web sessione resta un prodotto separato).
 *
 * Sorgenti, stessa fonte della sessione web:
 *   src/session/**            -> dist/**
 *   src/shared/session-core.js -> dist/js/session-core.js
 *   docs/icon-{192,512}.png, docs/icon.svg -> dist/ (copia binaria)
 *
 * Uso: node apps/android-player/build-frontend.js [cartella-output]
 * L'argomento serve ai test (build in temporanea). Nessuna dipendenza.
 */
"use strict";
const fs = require("fs");
const path = require("path");

const APP_DIR = __dirname;
const ROOT = path.join(APP_DIR, "..", "..");

function copyFileBinary(from, to) {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to); // byte esatti: mai testo UTF-8 (icone PNG)
}

function copyDir(src, dst) {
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

function buildFrontend(outDir) {
  const dst = outDir || path.join(APP_DIR, "dist");
  const sessionSrc = path.join(ROOT, "src", "session");
  if (!fs.existsSync(path.join(sessionSrc, "index.html"))) {
    throw new Error("Frontend sessione mancante: src/session/index.html");
  }
  fs.rmSync(dst, { recursive: true, force: true });
  const n = copyDir(sessionSrc, dst);
  copyFileBinary(path.join(ROOT, "src", "shared", "session-core.js"),
    path.join(dst, "js", "session-core.js"));
  for (const icon of ["icon-192.png", "icon-512.png", "icon.svg"]) {
    copyFileBinary(path.join(ROOT, "docs", icon), path.join(dst, icon));
  }
  // Guardie: nell'APK giocatori non deve finire il frontend DM.
  for (const forbidden of ["braciere.html", "index.template.html"]) {
    if (fs.existsSync(path.join(dst, forbidden))) {
      throw new Error("File DM nel frontend giocatori: " + forbidden);
    }
  }
  const index = fs.readFileSync(path.join(dst, "index.html"), "utf8");
  if (!index.includes("Braciere") || !index.includes("joinCode")) {
    throw new Error("dist/index.html non sembra la pagina sessione");
  }
  console.log("build-frontend: " + dst + " (" + n + " file sessione)");
  return dst;
}

if (require.main === module) buildFrontend(process.argv[2]);
module.exports = { buildFrontend };
