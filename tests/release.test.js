/* Coerenza di release: versione unica, frontend desktop ≡ GitHub Pages,
   asset PWA/service worker presenti, workflow con versione dinamica,
   APK giocatori dedicato, copia binaria icone, bump di versione. */
"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const exists = (p) => fs.existsSync(path.join(ROOT, p));
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const sha256 = (p) => crypto.createHash("sha256")
  .update(fs.readFileSync(p)).digest("hex");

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
  assert.ok(html.includes("· diagnostica collegamento"), "diagnostica");

  assert.match(read("README.md"),
    new RegExp(`Versione ${v}`), "README versione");
  assert.ok(read("README.md").includes(`Novità della ${version}`),
    "README novità");
  assert.ok(read("docs/apk-android-it.md")
    .includes(`Braciere_Sessioni_${version}_android-arm64.apk`), "doc APK");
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

test("workflow: test JS/verify in CI e APK giocatori unico", () => {
  const build = read(".github/workflows/build.yml");
  assert.ok(build.includes("node tools/extract.js --check"));
  assert.match(build, /node --test\b.*tests\/\*\.test\.js/);
  assert.ok(build.includes("cmp dist/braciere.html docs/index.html"));

  // I vecchi workflow guscio DM e l'override sessioni non esistono più.
  assert.ok(!exists(".github/workflows/android.yml"), "android.yml rimosso");
  assert.ok(!exists(".github/workflows/android-session.yml"),
    "android-session.yml rimosso");
  assert.ok(!exists("src-tauri/tauri.sessions.conf.json"),
    "tauri.sessions.conf.json rimosso");

  const android = read(".github/workflows/android-player.yml");
  assert.ok(android.includes("apps/android-player"));
  assert.ok(android.includes("node tools/version.js check"));
  assert.ok(android.includes("APP_VERSION"));
  assert.ok(!/Braciere(_Sessioni)?_4\.\d+\.\d+_android/.test(android),
    "nome APK hardcoded nel workflow Android");
  assert.ok(!/release v4\.\d+\.\d+/.test(android),
    "release hardcoded nel workflow Android");
  // Niente patch sed sul progetto generato, niente merge JSON in CI.
  assert.ok(!/\bsed\b/.test(android), "sed nel workflow Android");
  assert.ok(!android.includes("tauri.sessions.conf.json"));
  // Firma: tag senza secret = fail; effimero solo dispatch esplicito.
  for (const secret of ["ANDROID_KEYSTORE_BASE64",
      "ANDROID_KEYSTORE_PASSWORD", "ANDROID_KEY_ALIAS",
      "ANDROID_KEY_PASSWORD"]) {
    assert.ok(android.includes(secret), "secret non gestito: " + secret);
  }
  assert.ok(android.includes("ephemeral_signing"));
  assert.ok(android.includes("SIGNING_MODE=unsigned"));
  // Dispatch non effimero = firma stabile dai secret (verifica senza
  // tag); pubblicazione sempre e solo da tag.
  assert.ok(android.includes('"$EPHEMERAL" != "true"'),
    "dispatch ephemeral_signing=false deve usare i secret");
  assert.ok(android.includes("SIGNING_MODE=release"));
  assert.ok(android.includes("if: startsWith(github.ref, 'refs/tags/v')"),
    "job pubblicazione solo su tag");
  // Budget dimensione e verifiche APK.
  assert.ok(android.includes('APK_BUDGET_BYTES: "20000000"'));
  assert.ok(android.includes('APK_TARGET_BYTES: "15000000"'));
  assert.ok(android.includes("io.github.roblixpew.braciere.sessioni"));
  assert.ok(android.includes("arm64-v8a"));
  assert.ok(android.includes("paths:"), "path-filter su push/PR");
});

test("crate APK giocatori: minimo, solo sessione, zero comandi DM", () => {
  const conf = JSON.parse(
    read("apps/android-player/src-tauri/tauri.conf.json"));
  assert.equal(conf.identifier, "io.github.roblixpew.braciere.sessioni");
  assert.equal(conf.productName, "Braciere Sessioni");
  assert.equal(conf.version, version);
  assert.equal(conf.build.frontendDist, "../dist");
  assert.equal(conf.bundle.android.minSdkVersion, 24);
  const versionTool = require(path.join(ROOT, "tools", "version.js"));
  assert.equal(conf.bundle.android.versionCode,
    versionTool.versionCodeFor(version));
  assert.deepEqual(conf.app.windows.map((w) => w.label), ["main"]);
  assert.deepEqual(
    conf.plugins["deep-link"].mobile[0].scheme, ["braciere"]);

  const cargo = read("apps/android-player/src-tauri/Cargo.toml");
  for (const forbidden of ["tauri-plugin-dialog", "tauri-plugin-opener",
      "tauri-plugin-single-instance", "updater", "ureq"]) {
    assert.ok(!new RegExp("^" + forbidden + "\\s*=", "m").test(cargo),
      "dipendenza non ammessa nel crate giocatori: " + forbidden);
  }
  assert.ok(cargo.includes("tauri-plugin-deep-link"));

  const caps = JSON.parse(
    read("apps/android-player/src-tauri/capabilities/default.json"));
  assert.deepEqual(caps.permissions, [], "capabilities devono essere vuote");
  assert.deepEqual(caps.windows, ["main"]);

  const lib = read("apps/android-player/src-tauri/src/lib.rs");
  assert.ok(!lib.includes("invoke_handler"), "nessun comando invocabile");
  assert.ok(lib.includes("braciere://join/"), "deep link join in Rust");

  const manifest = read("apps/android-player/src-tauri/gen/android/" +
    "app/src/main/AndroidManifest.xml");
  assert.ok(manifest.includes("android.permission.INTERNET"));
  assert.ok(manifest.includes('android:scheme="braciere"'));
  assert.ok(manifest.includes('android:host="join"'));
  assert.ok(!manifest.includes("RECORD_AUDIO"));
});

test("build.js: icone sessione copiate in binario (hash identico)", () => {
  const { buildSession } = require(path.join(ROOT, "tools", "build.js"));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "braciere-sessione-"));
  try {
    const dst = path.join(tmp, "sessione");
    buildSession(dst); // in temporanea: non rigenera docs/ nel repo
    for (const icon of ["icon-192.png", "icon-512.png", "icon.svg"]) {
      assert.equal(sha256(path.join(dst, icon)),
        sha256(path.join(ROOT, "docs", icon)),
        "hash diverso per " + icon);
    }
    const png = fs.readFileSync(path.join(dst, "icon-192.png"));
    assert.deepEqual([...png.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47],
      "firma PNG valida");
    assert.ok(fs.existsSync(path.join(dst, "js", "session-core.js")));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("frontend APK: sessione + shared fuori da docs, niente DM", () => {
  const { buildFrontend } = require(
    path.join(ROOT, "apps", "android-player", "build-frontend.js"));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "braciere-apk-fe-"));
  try {
    const dst = path.join(tmp, "dist");
    buildFrontend(dst);
    assert.ok(fs.existsSync(path.join(dst, "index.html")));
    assert.equal(sha256(path.join(dst, "js", "session-core.js")),
      sha256(path.join(ROOT, "src", "shared", "session-core.js")));
    assert.equal(sha256(path.join(dst, "icon-512.png")),
      sha256(path.join(ROOT, "docs", "icon-512.png")));
    assert.ok(!fs.existsSync(path.join(dst, "braciere.html")));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("overlay Android: manifest canonico e gradle con asserzioni", () => {
  const overlay = require(path.join(ROOT, "apps", "android-player",
    "android-overlay.js"));
  const canonical = read("apps/android-player/src-tauri/gen/android/" +
    "app/src/main/AndroidManifest.xml");
  const generated = `<manifest><application android:label="@string/app_name" ` +
    `android:theme="@style/Theme.braciere_sessioni">` +
    `<activity android:name=".MainActivity" ` +
    `android:configChanges="orientation|screenSize" /></application></manifest>`;
  const out = overlay.applyManifest(canonical, generated);
  assert.ok(out.includes("@style/Theme.braciere_sessioni"));
  assert.ok(!out.includes("__TAURI_"));
  // Regressione run #5: "--ci" dentro un commento XML rendeva il
  // manifest non ben formato (ManifestMerger2: Error parsing).
  // Il manifest finale deve parsare come XML vero.
  const { execFileSync } = require("node:child_process");
  execFileSync("python3", ["-c",
    "import sys, xml.etree.ElementTree as ET; " +
    "ET.fromstring(sys.stdin.read())"],
    { input: out, encoding: "utf8" });
  assert.throws(() => overlay.applyManifest(
    canonical.replace("flag ci", "--ci"), generated),
    /commento XML/);
  assert.equal(overlay.escapeXmlAttr('a&"<b>'),
    "a&amp;&quot;&lt;b&gt;");
  assert.throws(() => overlay.applyManifest(canonical, "<manifest/>"),
    /MainActivity/);

  // Fixture del template Tauri attuale: NESSUNA firma
  // preconfigurata (la doc ufficiale chiede di aggiungerla a
  // mano); l'overlay deve iniettarla in forma condizionale.
  const gradle = [
    "plugins {",
    "    id(\"com.android.application\")",
    "}",
    "",
    "android {",
    "    namespace = \"io.github.roblixpew.braciere.sessioni\"",
    "    compileSdk = 34",
    "",
    "    buildTypes {",
    "        getByName(\"release\") {",
    "            isMinifyEnabled = true",
    "            packaging { jniLibs { " +
      "keepDebugSymbols.add(\"**/*.so\") } }",
    "        }",
    "    }",
    "}",
  ].join("\n");
  const res = overlay.transformGradle(gradle);
  assert.equal(res.signingInjected, true);
  assert.ok(res.text.startsWith("import java.io.FileInputStream"));
  assert.ok(res.text.includes("signingConfigs {"));
  assert.ok(res.text.includes(
    'rootProject.file("keystore.properties")'));
  assert.ok(res.text.includes(
    'keystoreProperties["keyPassword"]'));
  assert.ok(res.text.includes(
    'keystoreProperties["storePassword"]'));
  assert.ok(res.text.includes(
    'signingConfig = signingConfigs.getByName("release")'));
  assert.ok(res.text.indexOf("signingConfigs {") <
    res.text.indexOf("buildTypes {"),
    "signingConfigs prima di buildTypes");
  assert.ok(!res.text.includes("keepDebugSymbols"));
  assert.ok(res.text.includes("useLegacyPackaging = true"));
  // Idempotente: secondo passaggio non duplica nulla.
  const again = overlay.transformGradle(res.text);
  assert.equal(again.signingInjected, false);
  assert.equal(again.text, res.text);
  // Template senza ancore riconoscibili: fallisce dicendo dove.
  assert.throws(() => overlay.transformGradle("niente firma"),
    /buildTypes/);
});

test("version.js: bump allinea i punti meccanici (fixture temporanea)", () => {
  const versionTool = require(path.join(ROOT, "tools", "version.js"));
  assert.equal(versionTool.versionCodeFor("4.3.0"), 40300);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "braciere-version-"));
  try {
    // Copia in temporanea tutti i file dei punti noti + la fonte.
    const files = new Set([versionTool.SOURCE,
      ...versionTool.POINTS.map((p) => p.file)]);
    for (const file of files) {
      const from = path.join(ROOT, file);
      if (!fs.existsSync(from)) continue;
      const to = path.join(tmp, file);
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.copyFileSync(from, to);
    }
    const [a, b] = version.split(".").map(Number);
    const next = a + "." + (b + 1) + ".0";
    const res = versionTool.bumpVersion(tmp, next);
    assert.equal(res.from, version);
    assert.equal(versionTool.currentVersion(tmp), next);
    const check = versionTool.checkVersion(tmp);
    const mechanical = check.problems.filter(
      (p) => p.kind !== "manual" && p.kind !== "generated");
    assert.deepEqual(mechanical, [],
      "punti meccanici non allineati: " + JSON.stringify(mechanical));
    const conf = JSON.parse(fs.readFileSync(path.join(tmp,
      "apps/android-player/src-tauri/tauri.conf.json"), "utf8"));
    assert.equal(conf.version, next);
    assert.equal(conf.bundle.android.versionCode,
      versionTool.versionCodeFor(next));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
