/* Coerenza di release: versione unica, frontend desktop ≡ GitHub Pages,
   asset PWA/service worker presenti, workflow con versione dinamica. */
"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const exists = (p) => fs.existsSync(path.join(ROOT, p));
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const version = JSON.parse(read("src-tauri/tauri.conf.json")).version;

test("versione unica e coerente in tutto il progetto", () => {
  const v = esc(version);
  assert.match(version, /^\d+\.\d+\.\d+$/);

  assert.match(read("src-tauri/Cargo.toml"),
    new RegExp(`^version = "${v}"$`, "m"), "Cargo.toml");
  assert.match(read("src-tauri/Cargo.lock"),
    new RegExp(`name = "braciere"\\nversion = "${v}"`), "Cargo.lock");
  assert.match(read("docs/sw.js"),
    new RegExp(`var VERSION = "${v}";`), "sw.js");

  const html = read("dist/braciere.html");
  assert.ok(html.includes(`<title>Braciere ${version} `), "titolo frontend");
  assert.ok(html.includes(`var APP_VERSION = "${version}";`), "APP_VERSION");
  assert.ok(html.includes(`var V22_VERSION = "${version}";`), "V22_VERSION");
  assert.ok(html.includes(`versione ${version}`), "topbar versione");
  assert.ok(html.includes(`Braciere ${version} · diagnostica`), "diagnostica");

  assert.match(read("README.md"),
    new RegExp(`Versione ${v}`), "README versione");
  assert.ok(read("README.md").includes(`Novità della ${version}`),
    "README novità");
  assert.ok(read("docs/apk-android-it.md")
    .includes(`Braciere_${version}_android-arm64.apk`), "doc APK");
});

test("frontend desktop e GitHub Pages identici", () => {
  assert.equal(read("docs/index.html"), read("dist/braciere.html"));
});

test("manifest, icone e service worker PWA coerenti", () => {
  const manifest = JSON.parse(read("docs/manifest.webmanifest"));
  assert.ok(manifest.icons.length > 0);
  for (const icon of manifest.icons) {
    assert.ok(exists(path.join("docs", icon.src)),
      "icona mancante: " + icon.src);
  }
  const sw = read("docs/sw.js");
  const shellMatch = sw.match(/var SHELL\s*=\s*\[([\s\S]*?)\];/);
  assert.ok(shellMatch, "SHELL non trovata in sw.js");
  const entries = [...shellMatch[1].matchAll(/"\.\/([^"]*)"/g)]
    .map((m) => m[1]).filter(Boolean);
  assert.ok(entries.includes("index.html"));
  for (const entry of entries) {
    assert.ok(exists(path.join("docs", entry)),
      "file della shell SW mancante in docs/: " + entry);
  }
  assert.ok(exists("dist/index.html"), "guscio iframe desktop mancante");
});

test("workflow: test JS/verify in CI e versione dinamica per Android", () => {
  const build = read(".github/workflows/build.yml");
  assert.ok(build.includes("node tools/extract.js --check"));
  assert.match(build, /node --test\b.*tests\/\*\.test\.js/);
  assert.ok(build.includes("cmp dist/braciere.html docs/index.html"));

  const android = read(".github/workflows/android.yml");
  assert.ok(android.includes("src-tauri/tauri.conf.json"));
  assert.ok(android.includes("APP_VERSION"));
  assert.ok(!/Braciere_4\.\d+\.\d+_android/.test(android),
    "nome APK hardcoded nel workflow Android");
  assert.ok(!/release v4\.\d+\.\d+/.test(android),
    "release hardcoded nel workflow Android");
});
