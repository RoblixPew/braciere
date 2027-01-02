/* Pivot 5.0 — blocco temi/packaging: tema medievale-cyberpunk
   aggiuntivo (default 4.3 identico), trama/materiali, packaging
   desktop/Android/web sulla struttura pivot, secret documentati
   senza valori, updater Mac senza trascinamento, versione 4.3.0. */
"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const sha256 = (p) => crypto.createHash("sha256")
  .update(fs.readFileSync(path.join(ROOT, p))).digest("hex");

/* Hash registrati prima del blocco: CSS 4.3 e dadi intoccati. */
const HASH_43 = {
  "src/styles/base.css":
    "e236696534c1e57461c7deb0179695d3e3d8f05be532eeffcd2e1d4a7f71f5d7",
  "src/styles/ui43.css":
    "12c57855ac8456ee2f1b1e434dae017787a38de1379f0cb05e44aae4816cb862",
  "src/styles/ux43.css":
    "9bbcf421b57cef9144f7b3a255cf897e07931b1f5a9ae7a129df577f9ab8e0bc",
  "src/js/core/04-dadi.js":
    "23fae7b01f48d6567f0afab25e1c3b8f3b68cdf9c10825aedf15128e8a9975bf",
  "src/js/core/05-dadi-3d.js":
    "0a23732c444b03447f751ef4b2425e300e7302abd58139bd6233c2e697a83660",
  "src/js/dice-engine.js":
    "476b5e30658081b7e06d8c3167951c5fea8ab67a80fd383ce8df290bf6780d40",
  "src/js/sheets/07-dadi-gesto.js":
    "ca7372bc5d7ba9cb2dafeac6efc6c9d2f4264eab7afb5ecbf451f3bf70cb0b3b",
};

function luminance(hex) {
  const c = [1, 3, 5].map((i) => {
    const v = parseInt(hex.substr(i, 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)]
    .sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

test("CSS 4.3 e dadi intoccati (hash invariati)", () => {
  for (const [file, hash] of Object.entries(HASH_43)) {
    assert.equal(sha256(file), hash, file + " modificato");
  }
});

test("select Aspetto: voci 4.3 identiche + medievale-cyberpunk", () => {
  const tpl = read("src/index.template.html");
  const sel = tpl.match(/<select id="setTema">([\s\S]*?)<\/select>/);
  assert.ok(sel, "#setTema presente");
  const options = [...sel[1].matchAll(/value="([^"]+)">([^<]+)</g)]
    .map((m) => [m[1], m[2]]);
  assert.deepEqual(options, [
    ["braciere", "Braciere (segue il sistema)"],
    ["scuro", "Scuro profondo"],
    ["chiaro", "Chiaro leggibile"],
    ["medievale-cyberpunk", "Medievale-cyberpunk"],
  ], "default medievale fantasy = braciere, prima voce invariata");
  assert.ok(tpl.includes(
    "/*@include styles/tema-medievale-cyberpunk.css */"),
    "CSS nuovo separato incluso");
  assert.ok(read("src/js/theme-sync.js").includes(
    '"braciere","scuro","chiaro","medievale-cyberpunk"'),
    "sync finestre accetta il nuovo tema");
});

test("CSS cyberpunk scoped: default non toccato, solo colori", () => {
  const css = read("src/styles/tema-medievale-cyberpunk.css")
    .replace(/\/\*[\s\S]*?\*\//g, "");
  const rules = css.match(/([^{}]+)\{([^{}]*)\}/g) || [];
  assert.ok(rules.length >= 10, "regole presenti");
  for (const rule of rules) {
    const selector = rule.slice(0, rule.indexOf("{")).trim();
    if (selector.startsWith("@media")) continue;
    for (const part of selector.split(",")) {
      assert.match(part.trim(),
        /^html\[(data-theme="medievale-cyberpunk"|data-texture="(pergamena|pietra-neon)")/,
        "selettore non scoped: " + part.trim());
    }
    assert.doesNotMatch(rule,
      /\b(padding|margin|width|height|font-size|top|left|right|bottom)\s*:/,
      "niente geometria: " + selector);
  }
  assert.ok(!css.includes('data-theme="braciere"'),
    "il tema predefinito non viene ridefinito");
  assert.ok(!css.includes('data-texture="nessuna"'),
    "trama predefinita senza regole");
  const vars = {};
  for (const m of css.matchAll(/--([\w-]+):(#[0-9a-f]{6})/gi)) {
    if (!(m[1] in vars)) vars[m[1]] = m[2];
  }
  assert.ok(contrast(vars.ink, vars.panel) >= 4.5,
    "ink/panel " + contrast(vars.ink, vars.panel).toFixed(2));
  assert.ok(contrast(vars.muted, vars.panel) >= 4.5,
    "muted/panel " + contrast(vars.muted, vars.panel).toFixed(2));
  assert.ok(contrast(vars["ember-ink"], vars.ember) >= 4.5,
    "ember-ink/ember " +
    contrast(vars["ember-ink"], vars.ember).toFixed(2));
});

test("trama superfici: controlli Aspetto, default nessuna/50", () => {
  const tpl = read("src/index.template.html");
  for (const id of ["setTexture", "setTextureIntensity",
      "setTextureIntensityVal"]) {
    assert.ok(tpl.includes('id="' + id + '"'), id);
  }
  assert.match(tpl, /<option value="nessuna">Nessuna \(predefinita\)/);
  const settings = read("src/js/settings-factions.js");
  assert.ok(settings.includes('texture: "nessuna", textureIntensity: 50'),
    "default prefs invariati a vista");
  assert.ok(settings.includes('root.setAttribute("data-texture"'));
  assert.ok(read("src/js/theme-sync.js")
    .includes('root.setAttribute("data-texture", texture)'),
    "trama sincronizzata tra finestre");
});

test("materiali 3D: 6 preset 4.3 identici + 2 cyberpunk", () => {
  const map3d = read("src/js/map3d.js");
  const old = {
    pietra: [0.95, 0], legno: [0.85, 0], marmo: [0.32, 0],
    terracotta: [0.9, 0], ferro: [0.42, 0.8], oro: [0.3, 0.9],
  };
  for (const [name, [rough, metal]] of Object.entries(old)) {
    const re = new RegExp(name + ":\\s+\\{ label: \"[^\"]+\",\\s+rough: " +
      String(rough).replace(".", "\\.") + ",\\s+metal: " +
      String(metal).replace(".", "\\."));
    assert.match(map3d, re, "preset cambiato: " + name);
  }
  for (const name of ["acciaio-neon", "vetro-arcano"]) {
    assert.ok(map3d.includes('"' + name + '":'), name + " in MATERIALS");
    assert.ok(read("src/js/scene43.js").includes('"' + name + '"'),
      name + " whitelist scena");
    assert.ok(read("src/js/core/02-persistenza.js")
      .includes('"' + name + '"'), name + " whitelist persistenza");
  }
  assert.ok(map3d.includes("Object.keys(MATERIALS).forEach"),
    "select materiale esistente popolato dai preset");
  assert.ok(map3d.includes("emissive: f.emissive"),
    "emissive procedurale collegata");
});

test("packaging pivot: versione 5.0.0 ovunque, crates inclusi", () => {
  const versionTool = require(path.join(ROOT, "tools", "version.js"));
  assert.equal(versionTool.currentVersion(ROOT), "5.0.0",
    "nessun bump finche' Mauro non decide");
  const check = versionTool.checkVersion(ROOT);
  assert.deepEqual(check.problems, [],
    "punti non allineati: " + JSON.stringify(check.problems));
  const files = versionTool.POINTS.map((p) => p.file);
  for (const crate of ["braciere-core", "braciere-data",
      "braciere-net", "braciere-bridge", "braciere-renderer"]) {
    assert.ok(files.includes("crates/" + crate + "/Cargo.toml"),
      crate + " nei punti versione");
    assert.ok(files.includes("crates/" + crate + "/Cargo.lock"),
      crate + " lock nei punti versione");
  }
  const desktop = JSON.parse(read("src-tauri/tauri.conf.json"));
  assert.equal(desktop.build.frontendDist, "../dist");
  const player = JSON.parse(
    read("apps/android-player/src-tauri/tauri.conf.json"));
  assert.equal(player.version, "5.0.0");
  assert.equal(player.bundle.android.versionCode, 50000);
});

test("CI predisposta pivot: verify crates/web/APK, niente pubblicazione nuova", () => {
  const build = read(".github/workflows/build.yml");
  assert.ok(build.includes("node tools/version.js check"));
  for (const crate of ["braciere-core", "braciere-data",
      "braciere-net", "braciere-bridge"]) {
    assert.ok(build.includes(
      "cargo test --manifest-path crates/" + crate + "/Cargo.toml"),
      crate + " test in verify");
  }
  assert.ok(build.includes("apps/android-player/build-frontend.js"));
  const android = read(".github/workflows/android-player.yml");
  for (const icon of ["docs/icon-192.png", "docs/icon-512.png",
      "docs/icon.svg"]) {
    assert.ok(android.includes(icon), "path-filter " + icon);
  }
});

test("secret ANDROID_KEYSTORE_*: nomi predisposti, nessun valore", () => {
  const android = read(".github/workflows/android-player.yml");
  const doc = read("docs/apk-android-it.md");
  for (const secret of ["ANDROID_KEYSTORE_BASE64",
      "ANDROID_KEYSTORE_PASSWORD", "ANDROID_KEY_ALIAS",
      "ANDROID_KEY_PASSWORD"]) {
    assert.ok(android.includes("secrets." + secret), secret + " workflow");
    assert.ok(doc.includes("`" + secret + "`"), secret + " documentato");
  }
  assert.ok(doc.includes("senza valori") || doc.includes("solo i **nomi**"));
  assert.ok(!/ANDROID_KEYSTORE_BASE64\s*[:=]\s*[A-Za-z0-9+/=]{40,}/.test(
    android + doc), "nessun valore secret nel repo");
  const ignore = read(".gitignore");
  for (const pat of ["keystore.jks", "keystore.properties",
      "*.keystore", "crates/*/target/"]) {
    assert.ok(ignore.includes(pat), ".gitignore " + pat);
  }
});

test("updater Mac senza trascinamento: helper, DMG, rollback", () => {
  const update = read("src-tauri/src/update.rs");
  for (const needle of ["install_update_and_restart",
      "spawn_update_helper", "macos_install_from_dmg",
      "macos_target_app", '"/Applications/Braciere.app"',
      '"hdiutil"', '"ditto"', "swap_app_bundle",
      "niente da trascinare", "run_update_helper_if_requested"]) {
    assert.ok(update.includes(needle), needle);
  }
  assert.ok(read("src-tauri/src/lib.rs")
    .includes("update::install_update_and_restart"),
    "comando registrato in lib.rs");
  assert.ok(read("src-tauri/src/lib.rs")
    .includes("run_update_helper_if_requested"),
    "helper avviato fuori dal bundle");
});
