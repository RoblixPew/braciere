#!/usr/bin/env node
/* Braciere — fonte unica di versione e allineamento di tutti i punti noti.
 *
 * Fonte unica: "version" in src-tauri/tauri.conf.json.
 * Comandi:
 *   node tools/version.js check          verifica tutti i punti (default)
 *   node tools/version.js list           elenca i punti noti
 *   node tools/version.js bump X.Y.Z     aggiorna fonte + punti meccanici
 *   node tools/version.js check --root D usa D come radice (test)
 *
 * Il bump NON inventa contenuti: changelog README ("Novità della X"),
 * guida e test con versione hardcoded sono punti MANUALI: il bump li
 * elenca come TODO e `check` fallisce finché non sono aggiornati.
 * I file generati (dist/, docs/index.html, docs/sessione/) non vengono
 * toccati: dopo il bump va eseguito `node tools/build.js` (+ extract).
 * Nessuna dipendenza npm.
 */
"use strict";
const fs = require("fs");
const path = require("path");

const DEFAULT_ROOT = path.join(__dirname, "..");
const SOURCE = "src-tauri/tauri.conf.json";

/* Punti noti. kind:
 *  - "pattern": regex con segnaposto {v} (versione corrente attesa);
 *    bump sostituisce {v} con la nuova versione nella stessa regex.
 *  - "all": ogni occorrenza esatta della versione nel file.
 *  - "generated": solo verifica; si rigenera con tools/build.js.
 *  - "manual": solo verifica che contenga la versione; contenuto umano.
 */
const POINTS = [
  { file: "src-tauri/Cargo.toml", kind: "pattern",
    pattern: '^version = "{v}"$', flags: "m", label: "crate DM" },
  { file: "src-tauri/Cargo.lock", kind: "pattern",
    pattern: 'name = "braciere"\\nversion = "{v}"', label: "lock DM" },
  // Crates pivot 5.0: stessa versione unica dell'app finche' Mauro
  // non decide il bump; il bump li allinea come gli altri punti.
  { file: "crates/braciere-core/Cargo.toml", kind: "pattern",
    pattern: '^version = "{v}"$', flags: "m", label: "crate braciere-core" },
  { file: "crates/braciere-data/Cargo.toml", kind: "pattern",
    pattern: '^version = "{v}"$', flags: "m", label: "crate braciere-data" },
  { file: "crates/braciere-net/Cargo.toml", kind: "pattern",
    pattern: '^version = "{v}"$', flags: "m", label: "crate braciere-net" },
  { file: "crates/braciere-bridge/Cargo.toml", kind: "pattern",
    pattern: '^version = "{v}"$', flags: "m", label: "crate braciere-bridge" },
  { file: "crates/braciere-bridge/Cargo.lock", kind: "pattern",
    pattern: 'name = "braciere-bridge"\\nversion = "{v}"', label: "lock braciere-bridge/braciere-bridge" },
  { file: "crates/braciere-bridge/Cargo.lock", kind: "pattern",
    pattern: 'name = "braciere-core"\\nversion = "{v}"', label: "lock braciere-bridge/braciere-core" },
  { file: "crates/braciere-bridge/Cargo.lock", kind: "pattern",
    pattern: 'name = "braciere-data"\\nversion = "{v}"', label: "lock braciere-bridge/braciere-data" },
  { file: "crates/braciere-bridge/Cargo.lock", kind: "pattern",
    pattern: 'name = "braciere-net"\\nversion = "{v}"', label: "lock braciere-bridge/braciere-net" },
  { file: "crates/braciere-core/Cargo.lock", kind: "pattern",
    pattern: 'name = "braciere-core"\\nversion = "{v}"', label: "lock braciere-core/braciere-core" },
  { file: "crates/braciere-data/Cargo.lock", kind: "pattern",
    pattern: 'name = "braciere-core"\\nversion = "{v}"', label: "lock braciere-data/braciere-core" },
  { file: "crates/braciere-data/Cargo.lock", kind: "pattern",
    pattern: 'name = "braciere-data"\\nversion = "{v}"', label: "lock braciere-data/braciere-data" },
  { file: "crates/braciere-net/Cargo.lock", kind: "pattern",
    pattern: 'name = "braciere-core"\\nversion = "{v}"', label: "lock braciere-net/braciere-core" },
  { file: "crates/braciere-net/Cargo.lock", kind: "pattern",
    pattern: 'name = "braciere-net"\\nversion = "{v}"', label: "lock braciere-net/braciere-net" },
  { file: "crates/braciere-renderer/Cargo.toml", kind: "pattern",
    pattern: '^version = "{v}"$', flags: "m", label: "crate braciere-renderer" },
  { file: "crates/braciere-renderer/Cargo.lock", kind: "pattern",
    pattern: 'name = "braciere-renderer"\\nversion = "{v}"',
    label: "lock braciere-renderer/braciere-renderer" },
  { file: "apps/android-player/src-tauri/tauri.conf.json", kind: "pattern",
    pattern: '"version": "{v}"', label: "config APK giocatori" },
  { file: "apps/android-player/src-tauri/Cargo.toml", kind: "pattern",
    pattern: '^version = "{v}"$', flags: "m", label: "crate APK giocatori" },
  { file: "apps/android-player/src-tauri/Cargo.lock", kind: "pattern",
    pattern: 'name = "braciere-sessioni"\\nversion = "{v}"',
    label: "lock APK giocatori", optional: true },
  { file: "docs/sw.js", kind: "pattern",
    pattern: 'var VERSION = "{v}";', label: "service worker PWA" },
  { file: "src/session/sw.js", kind: "pattern",
    pattern: 'var VERSION = "{v}";', label: "service worker sessione" },
  { file: "src/index.template.html", kind: "all",
    label: "titolo/topbar/crediti frontend DM" },
  { file: "src/js/app-diary.js", kind: "pattern",
    pattern: 'var APP_VERSION = "{v}";', label: "APP_VERSION" },
  // Nota: l'intestazione diagnostica usa V22_VERSION (punto sotto);
  // il vecchio letterale in 06-rete-base.js è stato rimosso in 4.3.0.
  { file: "src/js/session/07-diagnostica.js", kind: "pattern",
    pattern: 'var V22_VERSION = "{v}";', label: "V22_VERSION" },
  // Intestazione diagnostica pagina Sessione (diagReport default):
  // senza questo punto restava alla versione precedente (4.3.0 in 5.0).
  { file: "src/shared/session-core.js", kind: "pattern",
    pattern: 'var VERSION = "{v}";', label: "nucleo sessione condiviso" },
  { file: "README.md", kind: "pattern",
    pattern: "Versione {v}", label: "README versione corrente" },
  { file: "README.md", kind: "pattern",
    pattern: "SORGENTI modulari del frontend \\({v}\\)",
    label: "README albero sorgenti" },
  { file: "README.md", kind: "pattern",
    pattern: "tag `v{v}`", label: "README esempio tag" },
  { file: "docs/apk-android-it.md", kind: "all",
    label: "doc APK (asset/release)" },
  // Generati: verifica soltanto, rigenerati da tools/build.js.
  { file: "dist/braciere.html", kind: "generated",
    pattern: "<title>Braciere {v} ", label: "frontend desktop generato" },
  { file: "docs/index.html", kind: "generated",
    pattern: "<title>Braciere {v} ", label: "frontend Pages generato" },
  { file: "docs/sessione/sw.js", kind: "generated",
    pattern: 'var VERSION = "{v}";', label: "sessione generata" },
  // Manuali: contenuto umano, il bump li segnala e basta.
  { file: "README.md", kind: "manual",
    pattern: "Novità della {v}", label: "README changelog (scrivere le novità)" },
  { file: "docs/guida/README.md", kind: "manual",
    pattern: "Aggiornamento {v}", label: "guida: nota di aggiornamento" },
  { file: "tests/fixes420.test.js", kind: "manual",
    pattern: '"{v}"', label: "test con versione hardcoded (fixes420)" },
  { file: "tests/realtime401.test.js", kind: "manual",
    pattern: '"{v}"', label: "test con versione hardcoded (realtime401)" },
];

function esc(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
function isSemver(v) { return /^\d+\.\d+\.\d+$/.test(v || ""); }

/* versionCode Android deterministico e monotono (minor/patch < 100):
 * 4.2.1 -> 40201, 4.3.0 -> 40300. Vive in bundle.android.versionCode
 * della config APK giocatori; il bump lo riallinea. */
function versionCodeFor(version) {
  const [a, b, c] = version.split(".").map(Number);
  if (b >= 100 || c >= 100) {
    throw new Error("versionCode non deterministico per " + version +
      " (minor/patch devono restare < 100)");
  }
  return a * 10000 + b * 100 + c;
}

function read(root, file) {
  const p = path.join(root, file);
  return fs.existsSync(p) ? fs.readFileSync(p, "utf8") : null;
}

function currentVersion(root) {
  const raw = read(root || DEFAULT_ROOT, SOURCE);
  if (raw === null) throw new Error("Fonte versione mancante: " + SOURCE);
  const version = JSON.parse(raw).version;
  if (!isSemver(version)) {
    throw new Error("Versione non valida in " + SOURCE + ": " + version);
  }
  return version;
}

function pointRegex(point, version) {
  return new RegExp(point.pattern.split("{v}").join(esc(version)),
    point.flags || "");
}

function checkVersion(root) {
  root = root || DEFAULT_ROOT;
  const version = currentVersion(root);
  const problems = [];
  for (const point of POINTS) {
    const text = read(root, point.file);
    if (text === null) {
      if (!point.optional) {
        problems.push({ ...point, reason: "file mancante" });
      }
      continue;
    }
    const ok = point.kind === "all"
      ? text.includes(version)
      : pointRegex(point, version).test(text);
    if (!ok) {
      problems.push({ ...point,
        reason: "non contiene la versione " + version });
    }
  }
  // versionCode APK giocatori allineato alla versione.
  const playerConf = read(root,
    "apps/android-player/src-tauri/tauri.conf.json");
  if (playerConf !== null) {
    let code = null;
    try {
      code = JSON.parse(playerConf).bundle.android.versionCode;
    } catch (e) { /* segnalato sotto */ }
    if (code !== versionCodeFor(version)) {
      problems.push({
        file: "apps/android-player/src-tauri/tauri.conf.json",
        kind: "pattern", label: "versionCode Android",
        reason: "versionCode " + code + " != " + versionCodeFor(version),
      });
    }
  }
  return { version, problems };
}

function bumpVersion(root, next) {
  root = root || DEFAULT_ROOT;
  if (!isSemver(next)) throw new Error("Versione non valida: " + next);
  const current = currentVersion(root);
  if (next === current) throw new Error("Già alla versione " + next);
  const cmp = next.split(".").map(Number)
    .reduce((acc, n, i) => acc || n - current.split(".").map(Number)[i], 0);
  if (cmp < 0) {
    throw new Error("Bump all'indietro: " + current + " -> " + next);
  }
  const changed = [];
  const writeIf = (file, text, before) => {
    if (text !== before) {
      fs.writeFileSync(path.join(root, file), text);
      if (!changed.includes(file)) changed.push(file);
    }
  };
  // 1) fonte unica
  const srcRaw = read(root, SOURCE);
  writeIf(SOURCE,
    srcRaw.replace('"version": "' + current + '"',
      '"version": "' + next + '"'), srcRaw);
  // 2) punti meccanici
  for (const point of POINTS) {
    if (point.kind === "generated" || point.kind === "manual") continue;
    const text = read(root, point.file);
    if (text === null) {
      if (!point.optional) throw new Error("File mancante: " + point.file);
      continue;
    }
    let out;
    if (point.kind === "all") {
      out = text.split(current).join(next);
    } else {
      // Tollerante: sostituisce qualunque semver in quel punto, così
      // un punto già bumpato a mano non blocca il bump coordinato.
      const re = new RegExp(
        point.pattern.split("{v}").join("\\d+\\.\\d+\\.\\d+"),
        (point.flags || "") + "g");
      out = text.replace(re, (m) => m.replace(/\d+\.\d+\.\d+/, next));
    }
    if (out === text && !text.includes(next)) {
      throw new Error("Punto non allineato (" + point.label + "): " +
        point.file + " non contiene " + current);
    }
    writeIf(point.file, out, text);
  }
  // 3) versionCode Android
  const confFile = "apps/android-player/src-tauri/tauri.conf.json";
  const confRaw = read(root, confFile);
  if (confRaw !== null) {
    const out = confRaw.replace(/"versionCode": \d+/,
      '"versionCode": ' + versionCodeFor(next));
    if (out === confRaw && !confRaw.includes(
        '"versionCode": ' + versionCodeFor(next))) {
      throw new Error("versionCode non trovato in " + confFile);
    }
    writeIf(confFile, out, confRaw);
  }
  return {
    from: current, to: next, changed,
    manual: POINTS.filter((p) => p.kind === "manual"),
    generated: POINTS.filter((p) => p.kind === "generated"),
  };
}

function main(argv) {
  const args = argv.slice(2);
  let root = DEFAULT_ROOT;
  const rootIdx = args.indexOf("--root");
  if (rootIdx >= 0) { root = path.resolve(args[rootIdx + 1]); args.splice(rootIdx, 2); }
  const cmd = args[0] || "check";
  if (cmd === "list") {
    console.log("Fonte unica: " + SOURCE + " (versione " +
      currentVersion(root) + ", versionCode " +
      versionCodeFor(currentVersion(root)) + ")");
    for (const p of POINTS) {
      console.log("  [" + p.kind + "] " + p.file + " — " + p.label);
    }
    return 0;
  }
  if (cmd === "bump") {
    const res = bumpVersion(root, args[1]);
    console.log("Versione " + res.from + " -> " + res.to);
    for (const f of res.changed) console.log("  aggiornato: " + f);
    console.log("Da fare a mano (contenuto umano):");
    for (const p of res.manual) {
      console.log("  - " + p.file + " — " + p.label);
    }
    console.log("Poi rigenerare i file generati:");
    console.log("  node tools/build.js && node tools/extract.js");
    console.log("Infine: node tools/version.js check");
    return 0;
  }
  if (cmd === "check" || cmd === "--check") {
    const { version, problems } = checkVersion(root);
    if (!problems.length) {
      console.log("version: OK — tutti i punti noti sono a " + version +
        " (versionCode " + versionCodeFor(version) + ")");
      return 0;
    }
    console.error("version: " + problems.length +
      " punti non allineati a " + version + ":");
    for (const p of problems) {
      console.error("  [" + p.kind + "] " + p.file + " — " + p.label +
        ": " + p.reason);
    }
    console.error("Punti meccanici: node tools/version.js bump " + version +
      " non basta se la fonte è già avanti; allinearli o bumpare.");
    console.error("Generati: node tools/build.js. Manuali: contenuto umano.");
    return 1;
  }
  console.error("Uso: node tools/version.js [check|list|bump X.Y.Z] [--root DIR]");
  return 2;
}

if (require.main === module) process.exit(main(process.argv));
module.exports = {
  POINTS, SOURCE, currentVersion, checkVersion, bumpVersion, versionCodeFor,
};
