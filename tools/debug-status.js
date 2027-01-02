#!/usr/bin/env node
/* Braciere — report di debug riusabili (docs/debug/).
 *
 * Ogni area ha un report docs/debug/aree/<area>.md con frontmatter:
 *   area, titolo, versione, commit, data, stato,
 *   scope (percorsi o dir/**), verifiche, scope_hash
 * e finding con ID stabili nel corpo:  - **APK-01** [aperto] testo
 * (stati finding: aperto, parziale, chiuso, chiuso-codice).
 *
 * scope_hash è lo sha256 dei contenuti dei file in scope: se lo scope
 * cambia dopo la revisione, il report è "stale" e va ri-verificato
 * (solo quell'area, non tutto da capo). Comandi:
 *   node tools/debug-status.js                 tabella di stato
 *   node tools/debug-status.js --check         exit 1 se stale/invalidi
 *   node tools/debug-status.js --write-index   rigenera docs/debug/README.md
 *   node tools/debug-status.js --update-hashes riallinea gli scope_hash
 *                                              (dopo una ri-verifica vera)
 *   --root DIR                                 radice alternativa (test)
 * Nessuna dipendenza npm.
 */
"use strict";
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const DEFAULT_ROOT = path.join(__dirname, "..");
const REQUIRED = ["area", "versione", "commit", "data", "stato",
  "scope", "verifiche", "scope_hash"];
const FINDING_RE = /^[-*]\s+\*\*([A-Z]+-\d+)\*\*\s+\[([a-z-]+)\]/gm;

function parseFrontmatter(text) {
  const m = text.match(/^---\n([\s\S]*?)\n---\n?/);
  if (!m) return null;
  const data = {};
  let listKey = null;
  for (const line of m[1].split("\n")) {
    const item = line.match(/^\s+-\s+(.*)$/);
    if (item && listKey) { data[listKey].push(item[1].trim()); continue; }
    const kv = line.match(/^([a-z_]+):\s*(.*)$/);
    if (!kv) continue;
    if (kv[2] === "") { data[kv[1]] = []; listKey = kv[1]; }
    else { data[kv[1]] = kv[2].trim(); listKey = null; }
  }
  return { data, body: text.slice(m[0].length) };
}

/* File generati/locali esclusi dall'hash: non sono nel repo e
 * renderebbero lo scope_hash diverso tra locale e CI. */
const SKIP_DIRS = new Set(["dist", "target", "node_modules", ".git"]);
function isGenerated(rel) {
  const parts = rel.split(path.sep);
  if (parts.some((p) => SKIP_DIRS.has(p))) return true;
  if (/\.(apk|jks|keystore)$/.test(rel)) return true;
  if (/icons\/[^/]+\.(png|icns|ico)$/.test(rel.split(path.sep).join("/"))) {
    return true;
  }
  return false;
}

function expandScope(root, scope) {
  const files = [];
  for (const entry of scope || []) {
    if (entry.endsWith("/**")) {
      const dir = path.join(root, entry.slice(0, -3));
      const walk = (d) => {
        if (!fs.existsSync(d)) return;
        for (const ent of fs.readdirSync(d, { withFileTypes: true })
          .sort((a, b) => a.name.localeCompare(b.name))) {
          const p = path.join(d, ent.name);
          if (ent.isDirectory()) {
            if (!SKIP_DIRS.has(ent.name)) walk(p);
          } else {
            const rel = path.relative(root, p);
            if (!isGenerated(rel)) files.push(rel);
          }
        }
      };
      walk(dir);
      if (!fs.existsSync(dir)) files.push("MISSING:" + entry);
    } else if (fs.existsSync(path.join(root, entry))) {
      files.push(entry);
    } else {
      files.push("MISSING:" + entry);
    }
  }
  return [...new Set(files)].sort();
}

function scopeHash(root, scope) {
  const hash = crypto.createHash("sha256");
  for (const file of expandScope(root, scope)) {
    hash.update(file + "\0");
    if (!file.startsWith("MISSING:")) {
      hash.update(fs.readFileSync(path.join(root, file)));
    }
    hash.update("\0");
  }
  return "sha256:" + hash.digest("hex");
}

function loadReports(root) {
  const dir = path.join(root, "docs", "debug", "aree");
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => f.endsWith(".md")).sort()
    .map((file) => {
      const full = path.join(dir, file);
      const text = fs.readFileSync(full, "utf8");
      const parsed = parseFrontmatter(text);
      const report = { file: "docs/debug/aree/" + file, text, parsed,
        problems: [], findings: [] };
      if (!parsed) {
        report.problems.push("frontmatter mancante");
        return report;
      }
      const d = parsed.data;
      for (const key of REQUIRED) {
        if (d[key] === undefined || d[key] === "" ||
            (Array.isArray(d[key]) && !d[key].length)) {
          report.problems.push("frontmatter: campo " + key + " mancante");
        }
      }
      if ((d.scope || []).some((s) => s.startsWith("docs/debug"))) {
        report.problems.push("scope include docs/debug (auto-riferimento)");
      }
      report.data = d;
      report.computedHash = scopeHash(root, d.scope || []);
      report.stale = d.scope_hash !== report.computedHash;
      for (const m of parsed.body.matchAll(FINDING_RE)) {
        report.findings.push({ id: m[1], stato: m[2] });
      }
      if (!report.findings.length) {
        report.problems.push("nessun finding con ID stabile nel corpo");
      }
      const ids = report.findings.map((f) => f.id);
      if (new Set(ids).size !== ids.length) {
        report.problems.push("ID finding duplicati");
      }
      return report;
    });
}

function openCount(report) {
  return report.findings.filter((f) => f.stato.startsWith("aperto") ||
    f.stato === "parziale").length;
}

function renderIndex(reports) {
  const lines = [
    "# Report di debug — Braciere",
    "",
    "Indice generato da `node tools/debug-status.js --write-index`:",
    "non modificarlo a mano. I report per area stanno in `aree/`;",
    "ognuno dichiara scope, verifiche e finding con ID stabili.",
    "Se i file in scope cambiano, `scope_hash` non combacia più e il",
    "report risulta **stale**: va ri-verificata solo quell'area, poi",
    "`node tools/debug-status.js --update-hashes` riallinea l'hash.",
    "`node tools/debug-status.js --check` fallisce se un report è",
    "stale o malformato (gate di release).",
    "",
    "| Area | Stato | Versione | Data | Finding aperti/parziali | Scope |",
    "| --- | --- | --- | --- | --- | --- |",
  ];
  for (const r of reports) {
    const d = r.data || {};
    lines.push("| [" + (d.titolo || d.area || r.file) + "](aree/" +
      path.basename(r.file) + ") | " + (d.stato || "?") + " | " +
      (d.versione || "?") + " | " + (d.data || "?") + " | " +
      openCount(r) + "/" + r.findings.length + " | " +
      (r.stale ? "**stale**" : "aggiornato") + " |");
  }
  lines.push("");
  return lines.join("\n");
}

function main(argv) {
  const args = argv.slice(2);
  let root = DEFAULT_ROOT;
  const rootIdx = args.indexOf("--root");
  if (rootIdx >= 0) { root = path.resolve(args[rootIdx + 1]); args.splice(rootIdx, 2); }
  const reports = loadReports(root);
  if (!reports.length) {
    console.error("debug: nessun report in docs/debug/aree/");
    return 1;
  }
  if (args.includes("--update-hashes")) {
    for (const r of reports) {
      if (!r.data) continue;
      const out = r.text.replace(/^scope_hash:.*$/m,
        "scope_hash: " + r.computedHash);
      fs.writeFileSync(path.join(root, r.file), out);
      console.log("hash aggiornato: " + r.file);
    }
    return 0;
  }
  if (args.includes("--write-index")) {
    const indexPath = path.join(root, "docs", "debug", "README.md");
    fs.mkdirSync(path.dirname(indexPath), { recursive: true });
    fs.writeFileSync(indexPath, renderIndex(reports));
    console.log("indice rigenerato: docs/debug/README.md (" +
      reports.length + " aree)");
    return 0;
  }
  let bad = 0;
  for (const r of reports) {
    const d = r.data || {};
    const flags = [
      r.stale ? "STALE" : "ok",
      ...r.problems,
    ].join(", ");
    console.log((d.area || r.file) + " [" + (d.stato || "?") + "] v" +
      (d.versione || "?") + " " + (d.data || "?") + " finding aperti " +
      openCount(r) + "/" + r.findings.length + " — " + flags);
    if (r.stale || r.problems.length) bad++;
  }
  if (args.includes("--check") && bad) {
    console.error("debug: " + bad + " report stale o invalidi: " +
      "ri-verificare le aree e poi --update-hashes");
    return 1;
  }
  return 0;
}

if (require.main === module) process.exit(main(process.argv));
module.exports = {
  parseFrontmatter, expandScope, scopeHash, loadReports, renderIndex,
};
