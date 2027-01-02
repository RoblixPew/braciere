/* Braciere 5.0 pivot — blocco contenuti: catalogo 5.0 nelle forme
 * dati UI 4.3 (tools/genera-contenuti-50.js -> src/js/contenuti-50.js).
 * Conteggi, duplicati, provenienza/licenza, temi fantasy/cyberpunk,
 * ricerca, mappatura CHAPTERS, negozio/bottino, archetipi NPC. */
"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const C = require("../src/js/contenuti-50.js");
const spells = C.magieCatalogo.concat(C.magieHomebrew43);

function norm(t) {
  return String(t || "").toLowerCase().normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}
function dup(values) {
  const seen = new Set(), out = [];
  values.forEach((v) => { if (seen.has(v)) out.push(v); seen.add(v); });
  return out;
}

test("contenuti 5.0: conteggi 379/365/230/179/56", () => {
  assert.equal(C.mostri.length, 379);
  assert.equal(C.magieCatalogo.length, 359);
  assert.equal(C.magieHomebrew43.length, 6);
  assert.equal(spells.length, 365);
  /* 225 voci guida 5.0 + 5 voci 4.3 preservate (GUIDA.push) */
  assert.equal(C.guida.length, 230);
  assert.equal(C.oggetti.length, 179);
  assert.equal(C.npcArchetipi.length, 56);
  assert.deepEqual(C.meta.conteggi, {
    mostri: 379, magie: 365, magieCatalogo: 359, magieHomebrew43: 6,
    guida: 230, oggetti: 179, npcArchetipi: 56
  });
});

test("contenuti 5.0: niente id/nomi duplicati", () => {
  assert.deepEqual(dup(C.mostri.map((m) => m.id)), []);
  assert.deepEqual(dup(C.mostri.map((m) => m.name.toLowerCase())), []);
  assert.deepEqual(dup(spells.map((s) => s[13])), []);
  assert.deepEqual(dup(spells.map((s) => s[0].toLowerCase())), []);
  assert.deepEqual(dup(C.guida.map((v) => v.id)), []);
  assert.deepEqual(dup(C.oggetti.map((o) => o.id)), []);
  assert.deepEqual(dup(C.oggetti.map((o) => o.name.toLowerCase())), []);
  assert.deepEqual(dup(C.npcArchetipi.map((n) => n.archetipoId)), []);
  assert.deepEqual(dup(C.npcArchetipi.map((n) => n.name.toLowerCase())), []);
});

test("contenuti 5.0: provenienza SRD/originali e licenza per voce", () => {
  const srdMostri = C.mostri.filter((m) => /^SRD/.test(m.provenienza));
  assert.equal(srdMostri.length, 325);
  assert.equal(C.mostri.filter((m) => m.homebrew).length, 54);
  assert.equal(spells.filter((s) => /^SRD/.test(s[15])).length, 335);
  assert.equal(spells.filter((s) => s[12] === "Homebrew").length, 30);
  assert.equal(C.oggetti.filter((o) => /^SRD/.test(o.provenienza)).length,
               111);
  for (const rows of [C.mostri, C.guida, C.oggetti, C.npcArchetipi])
    rows.forEach((r) => {
      assert.ok(r.provenienza && r.licenza, r.id || r.name);
    });
  spells.forEach((s) => assert.ok(s[15] && s[16], s[0]));
  /* le 6 EXTRA_SPELLS 4.3 reimportate, non perse */
  assert.deepEqual(C.magieHomebrew43.map((s) => s[0]), [
    "Lancia di Ghiaccio", "Scudo di Cenere", "Passo d'Ombra",
    "Maledizione del Verme", "Tempesta di Saette", "Bocciolo di Vita"
  ]);
});

test("contenuti 5.0: temi fantasy/cyberpunk come opzione aggiuntiva", () => {
  const byTema = (rows, key) => ({
    fantasy: rows.filter((r) => key(r) === "fantasy").length,
    cyberpunk: rows.filter((r) => key(r) === "cyberpunk").length
  });
  assert.deepEqual(byTema(C.mostri, (m) => m.tema),
                   { fantasy: 363, cyberpunk: 16 });
  assert.deepEqual(byTema(spells, (s) => s[14]),
                   { fantasy: 359, cyberpunk: 6 });
  assert.deepEqual(byTema(C.oggetti, (o) => o.tema),
                   { fantasy: 159, cyberpunk: 20 });
  assert.deepEqual(byTema(C.npcArchetipi, (n) => n.tema),
                   { fantasy: 48, cyberpunk: 8 });
  /* raggruppamento Tema nei controlli esistenti */
  const g = require("../src/js/collapsed-sections.js");
  assert.ok(g.V22_SPELL_MODES.some((m) => m.id === "tema"));
  assert.ok(g.V22_MONSTER_MODES.some((m) => m.id === "tema"));
  const sg = g.v22GroupSpells(spells, "tema", spells);
  assert.deepEqual(sg.map((x) => [x.label, x.items.length]),
                   [["Fantasy", 359], ["Cyberpunk", 6]]);
  const mg = g.v22GroupMonsters(
    C.mostri.map((m, idx) => ({ m, idx })), "tema", C.mostri);
  assert.deepEqual(mg.map((x) => [x.label, x.items.length]),
                   [["Fantasy", 363], ["Cyberpunk", 16]]);
});

test("contenuti 5.0: forme dati 4.3 rispettate", () => {
  C.mostri.forEach((m) => {
    for (const k of ["id", "name", "type", "cr", "ac", "hpMax", "speed",
                     "color", "stats", "saveProf", "profBonus",
                     "attacks", "traits"])
      assert.ok(k in m, m.id + " manca " + k);
    assert.match(m.color, /^#[0-9a-f]{6}$/i, m.id);
    assert.deepEqual(Object.keys(m.stats).sort(),
                     ["CAR", "COS", "DES", "FOR", "INT", "SAG"]);
  });
  spells.forEach((s) => {
    assert.equal(s.length, 17, s[0]);
    assert.ok(s[1] === "Trucchetto" || /^[1-9]$/.test(s[1]), s[0]);
  });
  /* classe Ladro presente nei dati: il filtro Classe la deve offrire */
  const classi = new Set();
  spells.forEach((s) => s[3].split(",").forEach((c) => classi.add(c.trim())));
  assert.ok(classi.has("Ladro"));
  const g = require("../src/js/collapsed-sections.js");
  const cg = g.v22GroupSpells(spells, "classe", spells);
  assert.equal(cg[cg.length - 1].label, "Ladro");
  C.guida.forEach((v) => {
    for (const k of ["id", "categoria", "titolo", "corpo", "tag"])
      assert.ok(k in v, v.id + " manca " + k);
  });
  /* tabelle guida 4.3 ripristinate: 54 voci, 353 righe */
  const conTabella = C.guida.filter((v) => v.tabella && v.tabella.length);
  assert.equal(conTabella.length, 54);
  assert.equal(conTabella.reduce((n, v) => n + v.tabella.length, 0), 353);
  C.oggetti.forEach((o) => {
    for (const k of ["id", "name", "price", "qty", "note"])
      assert.ok(k in o, o.id + " manca " + k);
    assert.ok(o.price >= 0, o.id);
  });
  C.npcArchetipi.forEach((n) => {
    for (const k of ["name", "role", "attitude", "look", "want", "tell",
                     "leva", "secret", "phrases", "notes", "color",
                     "ac", "hpMax", "initMod", "attack"])
      assert.ok(k in n, n.archetipoId + " manca " + k);
    assert.equal(n.secret, "");
  });
});

test("contenuti 5.0: ricerca trova cyberpunk, sinonimi, oggetti, NPC", () => {
  const g = require("../src/js/collapsed-sections.js");
  assert.equal(g.v22FilterMonsters(C.mostri, { q: "cyberpunk" }).length, 16);
  assert.equal(g.v22FilterSpells(spells, { q: "cyberpunk" }).length, 6);
  assert.ok(g.v22FilterMonsters(C.mostri, { q: "drone" }).length >= 1);
  assert.ok(g.v22FilterSpells(spells, { q: "lancia ghiaccio" }).length >= 1);
  const guidaSearch = (q) => C.guida.filter((v) =>
    norm(v.titolo + " " + v.categoria + " " + v.corpo + " " +
         v.tag.join(" ") + " " +
         (v.tabella || []).map((r) => r.voce + " " + r.valore).join(" "))
      .indexOf(norm(q)) >= 0);
  assert.ok(guidaSearch("governi").length >= 1);
  assert.ok(guidaSearch("monete").length >= 1);
  assert.ok(C.oggetti.some((o) => norm(o.name) === "pistola smart"));
  assert.ok(C.npcArchetipi.some((n) => norm(n.name).indexOf("fixer") >= 0));
});

test("guida 5.0: ogni categoria mappata in un capitolo CHAPTERS", () => {
  const src = read("src/js/guide-book.js");
  const cats = [];
  for (const m of src.matchAll(/cats:\[([^\]]+)\]/g))
    for (const c of m[1].matchAll(/"([^"]+)"/g)) cats.push(c[1]);
  assert.equal((src.match(/\{id:"(soldi|regole|condizioni|mondo|tavolo|tabelle)"/g) || []).length, 6);
  assert.deepEqual(dup(cats), []);
  const categorie = [...new Set(C.guida.map((v) => v.categoria))];
  categorie.forEach((c) => assert.ok(cats.includes(c),
                                     "categoria non mappata: " + c));
  /* le 5 voci preservate 4.3 ci sono, nei capitoli storici */
  for (const id of ["concentrazione-ts", "leggendarie-reazioni",
                    "trappole-danni", "sintonia-oggetti", "srd-2024-termini"])
    assert.ok(C.guida.some((v) => v.id === id), id);
});

test("oggetti 5.0: negozio e bottino pescano dal catalogo", () => {
  const S = require("../src/js/scene43.js");
  for (const type of ["fabbro", "alchimista", "emporio", "armi",
                      "armature", "libri", "erborista", "gioielliere",
                      "tecnologia"])
    assert.ok(S.shopPool(type).length >= 4, type);
  assert.equal(S.shopPool("tecnologia", "cyberpunk").length, 20);
  const shop = S.generateShop({ type: "tecnologia", tema: "cyberpunk",
                                seed: "neon" });
  assert.ok(shop.items.length >= 1);
  shop.items.forEach((it) => {
    assert.ok(it.name && it.price >= 1 && it.qty >= 1 && it.note);
    assert.ok(C.oggetti.some((o) => o.name === it.name), it.name);
  });
  assert.deepEqual(S.generateShop({ type: "armi", seed: "s" }),
                   S.generateShop({ type: "armi", seed: "s" }));
  const loot = S.generateLoot({ seed: "a", tier: 4, tema: "cyberpunk" });
  assert.ok(loot.items.some((it) =>
    C.oggetti.some((o) => o.name === it.name && o.tema === "cyberpunk")));
  /* datalist catalogo nella card Negozio/bottino, stesso campo nome */
  const sf = read("src/js/settings-factions.js");
  assert.ok(sf.includes("lootCatalogList"));
  assert.ok(sf.includes("__braciereOggettiCatalogo"));
});

test("NPC 5.0: archetipi nella lista NPC, copia modificabile", () => {
  const npc = read("src/js/npc-docs-clock.js");
  assert.ok(npc.includes("data-npc-archetype"));
  assert.ok(npc.includes("__braciereNpcArchetipi"));
  assert.ok(npc.includes("Archetipi pronti"));
});

test("contenuti 5.0: aggancio nel bundle prima dei consumatori", () => {
  const tpl = read("src/index.template.html");
  const at = (s) => tpl.indexOf(s);
  assert.ok(at("js/contenuti-50.js") > 0);
  assert.ok(at("js/contenuti-50.js") < at("js/scene43.js"));
  assert.ok(at("js/contenuti-50.js") < at("js/app-ui-panels.js"));
  assert.ok(at("js/contenuti-50.js") < at("js/guide-bestiary.js"));
  const html = read("dist/braciere.html");
  assert.ok(html.includes("__braciereContenuti50"));
  assert.ok(html.includes("Drone Sentinella K-9"));
  assert.ok(html.includes("365 in tutto"));
});

const sorgente = path.join(ROOT, "..", "braciere-5.0", "crates",
                           "braciere-content", "dati");
test("generatore contenuti: output aggiornato rispetto alla sorgente 5.0",
     { skip: !fs.existsSync(path.join(sorgente, "mostri.json")) &&
             "sorgente braciere-content non presente" }, () => {
  const gen = require("../tools/genera-contenuti-50.js");
  assert.equal(gen.render(gen.build(sorgente)),
               read("src/js/contenuti-50.js"));
});
