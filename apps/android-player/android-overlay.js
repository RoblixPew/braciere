#!/usr/bin/env node
/* Overlay Android deterministico per Braciere Sessioni.
 *
 * Il progetto gen/android NON è committato (niente toolchain Android
 * in locale): la CI lo genera con `cargo tauri android init --ci`,
 * poi questo script applica le nostre decisioni con asserzioni
 * esplicite — mai sed/regex silenziose. Se il template Tauri cambia
 * forma, lo script FALLISCE dicendo cosa è cambiato, invece di
 * produrre un APK sbagliato in silenzio.
 *
 * Uso (in CI, dopo android init):
 *   node apps/android-player/android-overlay.js <manifest-canonico>
 * dove <manifest-canonico> è la copia messa da parte prima dell'init
 * di src-tauri/gen/android/app/src/main/AndroidManifest.xml.
 *
 * Decisioni applicate:
 *  1. Manifest canonico committato (solo INTERNET, deep link
 *     braciere://join/CODICE, singleTask, niente cleartext/backup),
 *     con tema/label/configChanges presi dal template generato.
 *  2. build.gradle.kts: rimozione keepDebugSymbols (simboli debug
 *     fuori dall'APK), compressione legacy delle .so e firma da
 *     keystore.properties. Il template Tauri attuale NON include
 *     signingConfigs (la doc ufficiale chiede di aggiungerlo a
 *     mano): l'overlay lo inietta se manca, in forma condizionale
 *     così le build non firmate (push/PR, nessun file) compilano
 *     lo stesso. Namespace verificato = nostro identifier.
 * minSdk 24 e versionCode stanno in tauri.conf.json
 * (bundle.android), arm64 è il target di build: entrambi verificati
 * sull'APK prodotto dal workflow, non qui.
 */
"use strict";
const fs = require("fs");
const path = require("path");

const APP_DIR = __dirname;
const GEN = path.join(APP_DIR, "src-tauri", "gen", "android");
const IDENTIFIER = "io.github.roblixpew.braciere.sessioni";

function fail(msg) { throw new Error("android-overlay: " + msg); }

function attr(text, name) {
  const m = text.match(new RegExp('android:' + name + '="([^"]+)"'));
  return m ? m[1] : null;
}

function escapeXmlAttr(value) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function assertXmlCommentsValid(text) {
  // Nei commenti XML la sequenza "--" è vietata: un semplice
  // "--ci" nel commento rende il manifest non ben formato e
  // ManifestMerger2 fallisce con "Error parsing AndroidManifest".
  for (const m of text.matchAll(/<!--([\s\S]*?)-->/g)) {
    if (m[1].includes("--")) {
      fail('commento XML con "--" vietato: ' +
        JSON.stringify(m[1].trim().slice(0, 80)));
    }
  }
}

function applyManifest(canonical, generated) {
  assertXmlCommentsValid(canonical);
  if (!generated.includes("MainActivity")) {
    fail("manifest generato senza MainActivity: template cambiato?");
  }
  const theme = attr(generated, "theme");
  const label = attr(generated, "label");
  const configChanges = attr(generated, "configChanges");
  if (!theme || !label || !configChanges) {
    fail("manifest generato senza theme/label/configChanges " +
      "(theme=" + theme + ", label=" + label + ")");
  }
  const out = canonical
    .split("__TAURI_THEME__").join(escapeXmlAttr(theme))
    .split("__TAURI_LABEL__").join(escapeXmlAttr(label))
    .split("__TAURI_CONFIG_CHANGES__")
    .join(escapeXmlAttr(configChanges));
  assertXmlCommentsValid(out);
  if (out.includes("__TAURI_")) fail("segnaposto non sostituiti nel manifest");
  for (const needle of [
    "android.permission.INTERNET",
    'android:scheme="braciere"',
    'android:host="join"',
    'android:launchMode="singleTask"',
  ]) {
    if (!out.includes(needle)) fail("manifest finale senza " + needle);
  }
  if (/RECORD_AUDIO|WRITE_EXTERNAL_STORAGE|POST_NOTIFICATIONS/.test(out)) {
    fail("manifest finale con permessi non previsti per i giocatori");
  }
  return out;
}

const SIGNING_BLOCK = [
  "    signingConfigs {",
  '        create("release") {',
  "            val keystorePropertiesFile = " +
    'rootProject.file("keystore.properties")',
  "            if (keystorePropertiesFile.exists()) {",
  "                val keystoreProperties = Properties()",
  "                keystoreProperties.load(" +
    "FileInputStream(keystorePropertiesFile))",
  '                keyAlias = keystoreProperties["keyAlias"] as String',
  '                keyPassword = (keystoreProperties["keyPassword"]' +
    ' ?: keystoreProperties["password"]) as String',
  '                storeFile = file(keystoreProperties["storeFile"]' +
    " as String)",
  '                storePassword = (keystoreProperties["storePassword"]' +
    ' ?: keystoreProperties["password"]) as String',
  "            }",
  "        }",
  "    }",
  "",
].join("\n");

function transformGradle(text) {
  const ns = text.match(/namespace\s*=\s*"([^"]+)"/);
  if (ns && ns[1] !== IDENTIFIER) {
    fail("namespace gradle " + ns[1] + " != identifier " + IDENTIFIER);
  }
  let out = text;
  let signingInjected = false;
  if (!out.includes("keystore.properties") ||
      !out.includes("signingConfigs")) {
    // Template Tauri attuale: nessuna firma preconfigurata.
    // Inietta signingConfigs prima di buildTypes e assegnalo al
    // build type release solo se keystore.properties esiste al
    // momento della build (secret CI o effimero); senza file la
    // build resta non firmata e compila (push/PR).
    const bt = "    buildTypes {";
    const btCount = out.split(bt).length - 1;
    if (btCount !== 1) {
      fail('ancora gradle "' + bt + '" trovata ' + btCount +
        " volte (attesa 1): template cambiato");
    }
    if (!out.includes("import java.io.FileInputStream")) {
      out = "import java.io.FileInputStream\n\n" + out;
    }
    out = out.replace(bt, SIGNING_BLOCK + bt);
    signingInjected = true;
  }
  if (!out.includes("signingConfig =")) {
    const anchor = 'getByName("release") {';
    const count = out.split(anchor).length - 1;
    if (count !== 1) {
      fail('ancora gradle "' + anchor + '" trovata ' + count +
        " volte (attesa 1): template cambiato");
    }
    out = out.replace(anchor, anchor +
      "\n            if (rootProject.file(\"keystore.properties\")" +
      ".exists()) {\n" +
      "                signingConfig = " +
      'signingConfigs.getByName("release")\n' +
      "            }");
  }
  // Simboli di debug fuori dalle .so (il template li tiene).
  const before = out;
  out = out.replace(/^[^\n]*keepDebugSymbols[^\n]*(\n|$)/gm, "");
  const stripped = before !== out;
  // Compressione legacy delle librerie native nell'APK release.
  let packaged = false;
  if (!out.includes("useLegacyPackaging")) {
    const anchor = 'getByName("release") {';
    const count = out.split(anchor).length - 1;
    if (count !== 1) {
      fail('ancora gradle "' + anchor + '" trovata ' + count +
        " volte (attesa 1): template cambiato");
    }
    out = out.replace(anchor, anchor +
      "\n            packaging {\n" +
      "                jniLibs {\n" +
      "                    useLegacyPackaging = true\n" +
      "                }\n" +
      "            }");
    packaged = true;
  }
  return { text: out, stripped, packaged, signingInjected };
}

function main(canonicalPath) {
  if (!canonicalPath) {
    fail("uso: node android-overlay.js <manifest-canonico>");
  }
  const manifestPath = path.join(GEN, "app", "src", "main",
    "AndroidManifest.xml");
  const gradlePath = path.join(GEN, "app", "build.gradle.kts");
  for (const p of [canonicalPath, manifestPath, gradlePath]) {
    if (!fs.existsSync(p)) {
      fail("file mancante: " + p +
        " (hai eseguito cargo tauri android init --ci?)");
    }
  }
  const canonical = fs.readFileSync(canonicalPath, "utf8");
  const generated = fs.readFileSync(manifestPath, "utf8");
  fs.writeFileSync(manifestPath, applyManifest(canonical, generated));
  console.log("android-overlay: manifest canonico installato");

  const gradle = transformGradle(fs.readFileSync(gradlePath, "utf8"));
  fs.writeFileSync(gradlePath, gradle.text);
  console.log("android-overlay: gradle ok (keepDebugSymbols rimossi: " +
    gradle.stripped + ", packaging legacy aggiunto: " +
    gradle.packaged + ", firma keystore iniettata: " +
    gradle.signingInjected + ")");
}

if (require.main === module) main(process.argv[2]);
module.exports = { applyManifest, transformGradle, IDENTIFIER,
  assertXmlCommentsValid, escapeXmlAttr };
