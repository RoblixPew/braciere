"use strict";
/* Equivalenza moduli <-> sorgente: i blocchi estratti sono verbatim e i
   file su disco non sono in drift; il bundle reinserito si carica e si
   comporta come i moduli. */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("child_process");
const path = require("path");

const ROOT = path.join(__dirname, "..");

test("extract --check: verbatim + nessun drift", () => {
  const out = execFileSync(process.execPath,
    [path.join(ROOT, "tools", "extract.js"), "--check"],
    { encoding: "utf8" });
  assert.match(out, /equivalenza OK/);
});

test("bundle reinserito: carica e calcola come i moduli", () => {
  execFileSync(process.execPath,
    [path.join(ROOT, "tools", "extract.js"), "--bundle"],
    { encoding: "utf8" });
  delete require.cache[require.resolve(
    "../dist/braciere-modules.bundle.js")];
  const bundle = require("../dist/braciere-modules.bundle.js");
  const dice = require("../modules/dice.js");
  assert.deepEqual(bundle.dice.parseFormula("4d6kh3+2"),
    dice.parseFormula("4d6kh3+2"));
  const st = bundle.state.sanitizeState({ characters: [{ name: "A" }] });
  assert.equal(st.characters[0].name, "A");
  assert.equal(bundle.sync.SESSION_PROTO, 1);
  assert.equal(typeof bundle.snapshot.sanitizeSnapshot, "function");
  assert.equal(typeof bundle.combat.nextTurn, "function");
});
