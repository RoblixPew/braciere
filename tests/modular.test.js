/* Struttura modulare: i vecchi file monolitici sono stati divisi in
   moduli piccoli, inclusi dal template e ricomposti dal build. */
"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const exists = (p) => fs.existsSync(path.join(ROOT, p));
const tpl = read("src/index.template.html");
const html = read("dist/braciere.html");

test("moduli: i monoliti sono stati divisi in file dedicati", () => {
  for (const old of [
    "src/js/app-core.js", "src/js/app-map.js",
    "src/js/app-sheets.js", "src/js/app-session.js",
    "src/js/prep-recap.js"
  ]) assert.ok(!exists(old), "monolite ancora presente: " + old);
  const groups = {
    "src/js/core": ["01-base.js", "02-persistenza.js", "03-dati-tavolo.js",
      "04-dadi.js", "05-dadi-3d.js"],
    "src/js/map": ["01-schizzo.js", "02-vista-pedine.js", "03-editor.js"],
    "src/js/sheets": ["01-schede.js", "02-archivio.js", "03-navigazione.js",
      "04-dialoghi.js", "05-editor-mappa.js", "06-sessione.js",
      "07-dadi-gesto.js", "08-eventi.js", "09-avvio.js"],
    "src/js/session": ["01-tavolo.js", "02-campagna.js", "03-mappa-dm.js",
      "04-pedine-mostri.js", "05-vista-giocatori.js", "06-rete-base.js",
      "07-diagnostica.js", "08-scelta-personaggio.js", "09-dm.js",
      "10-giocatore.js", "11-ui.js"],
    "src/js/prep": ["01-puro.js", "02-ui.js"]
  };
  for (const [dir, files] of Object.entries(groups)) {
    for (const f of files) {
      const rel = dir + "/" + f;
      assert.ok(exists(rel), "modulo mancante: " + rel);
      assert.ok(read(rel).trim().length > 0, "modulo vuoto: " + rel);
      assert.ok(tpl.includes("js/" + dir.replace("src/js/", "") + "/" + f),
        "include mancante nel template: " + rel);
    }
  }
});

test("moduli: il build ricompone tutto nel frontend e nel bundle", () => {
  assert.ok(html.includes("/* ================= CAMPAGNA, STRUMENTI, MOSTRI, GIOCATORI ================="));
  assert.ok(html.includes("/* ================= DADI 3D"));
  assert.ok(html.includes("/* ---------- lato DM ---------- */"));
  assert.ok(html.includes("/* ==================== PARTE UI"));
  assert.ok(read("tools/build.js").includes("A-Za-z0-9._/-"));
  assert.equal(read("docs/index.html"), html);
});
