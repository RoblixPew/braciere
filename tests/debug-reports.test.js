/* Report di debug riusabili: frontmatter, finding con ID stabili,
   staleness per scope_hash e indice generato. */
"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const debug = require(path.join(ROOT, "tools", "debug-status.js"));

test("report reali: frontmatter completo e ID finding unici", () => {
  const reports = debug.loadReports(ROOT);
  assert.ok(reports.length >= 4, "attese almeno 4 aree");
  const allIds = [];
  for (const r of reports) {
    assert.deepEqual(r.problems, [], r.file + ": " + r.problems.join("; "));
    assert.match(r.data.scope_hash, /^sha256:[0-9a-f]{64}$/, r.file);
    assert.ok(r.findings.length > 0, r.file + " senza finding");
    allIds.push(...r.findings.map((f) => f.id));
  }
  assert.equal(new Set(allIds).size, allIds.length, "ID duplicati tra aree");
  const areas = reports.map((r) => r.data.area).sort();
  for (const area of ["apk-android", "build-release",
                      "sessione-rete", "sicurezza"]) {
    assert.ok(areas.includes(area), "area mancante: " + area);
  }
});

test("indice docs/debug elenca tutte le aree", () => {
  const index = fs.readFileSync(
    path.join(ROOT, "docs", "debug", "README.md"), "utf8");
  for (const r of debug.loadReports(ROOT)) {
    assert.ok(index.includes("aree/" + path.basename(r.file)),
      "indice senza " + r.file);
  }
});

test("staleness: scope cambiato rende il report stale", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "braciere-debug-"));
  try {
    fs.mkdirSync(path.join(root, "docs", "debug", "aree"),
      { recursive: true });
    fs.mkdirSync(path.join(root, "src"), { recursive: true });
    fs.writeFileSync(path.join(root, "src", "a.js"), "v1\n");
    const hash = debug.scopeHash(root, ["src/**"]);
    const report = [
      "---",
      "area: prova",
      "titolo: Area di prova",
      "versione: 4.2.1",
      "commit: abc123",
      "data: 2027-01-01",
      "stato: aperto",
      "scope:",
      "  - src/**",
      "verifiche:",
      "  - node --test",
      "scope_hash: " + hash,
      "---",
      "",
      "- **PRV-01** [aperto] finding di prova",
      "",
    ].join("\n");
    fs.writeFileSync(path.join(root, "docs", "debug", "aree", "prova.md"),
      report);

    let [r] = debug.loadReports(root);
    assert.equal(r.stale, false);
    assert.deepEqual(r.problems, []);
    assert.equal(r.findings[0].id, "PRV-01");

    fs.writeFileSync(path.join(root, "src", "a.js"), "v2 cambiato\n");
    [r] = debug.loadReports(root);
    assert.equal(r.stale, true, "scope cambiato deve risultare stale");

    const index = debug.renderIndex(debug.loadReports(root));
    assert.ok(index.includes("Area di prova"));
    assert.ok(index.includes("**stale**"));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("frontmatter: liste e valori scalari", () => {
  const parsed = debug.parseFrontmatter(
    "---\narea: x\nscope:\n  - a/**\n  - b.js\nstato: aperto\n---\ncorpo\n");
  assert.equal(parsed.data.area, "x");
  assert.deepEqual(parsed.data.scope, ["a/**", "b.js"]);
  assert.equal(parsed.body, "corpo\n");
  assert.equal(debug.parseFrontmatter("niente frontmatter"), null);
});
