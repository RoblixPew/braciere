#!/usr/bin/env node
/* Braciere 5.0 pivot — adattatore contenuti 5.0 -> forme dati UI 4.3.
 *
 * Legge i JSON di crates/braciere-content (repo 5.0) e li riemette nelle
 * forme che la UI 4.3 gia' consuma, senza cambiare UI/CSS:
 *   mostri  -> forma BESTIARY   {id,name,type,cr,ac,hpMax,speed,color,
 *              stats{FOR..CAR},saveProf,profBonus,attacks,traits} + extra
 *              5.0 (categoria,taglia,ambiente,tema,boss,provenienza,licenza)
 *   magie   -> tuple SPELLS [nome,livello,scuola,classi,tempo,gittata,
 *              durata,componenti,formula,descrizione,flag,scaling] +
 *              [12]=marcatore "Homebrew" se originale, [13]=id, [14]=tema,
 *              [15]=provenienza, [16]=licenza (indici oltre il 12 ignorati
 *              dalle render 4.3, usati da ricerca/raggruppamento Tema)
 *   guida   -> forma GUIDA {id,categoria,titolo,corpo,tag,tabella} +
 *              icona/provenienza/licenza; tabella ripristinata dai
 *              preservati 4.3 (in guida.json e' appiattita nel corpo)
 *   oggetti -> forma lootList {id,name,price,qty,note} + categoria,
 *              sottocategoria,rarita,pesoKg,proprieta,descrizione,tema,
 *              provenienza,licenza
 *   npc     -> forma NPC utente {id,name,role,attitude,look,want,tell,
 *              leva,secret,phrases,notes,color,ac,hpMax,initMod,attack}
 *              + archetipo/categoria/descrizione/abilitaChiave/tema/
 *              provenienza/licenza (sanitizeNpc scarta gli extra alla
 *              creazione della copia modificabile)
 *
 * Preservati 4.3 (tools/contenuti-50-preservati-43.json): colori pedina,
 * tabelle guida, 5 voci guida GUIDA.push assenti da guida.json e le 6
 * magie EXTRA_SPELLS assenti da magie.json. Senza, l'import perderebbe
 * contenuti che la UI 4.3 mostra oggi.
 *
 * Uso:
 *   node tools/genera-contenuti-50.js [--sorgente <dir dati>] [--check]
 * Sorgente default: ../../braciere-5.0/crates/braciere-content/dati
 * (override con --sorgente o env BRACIERE_CONTENT_DATI).
 * Output: src/js/contenuti-50.js (generato, non modificare a mano).
 * --check: exit 1 se l'output su disco differisce da una rigenerazione.
 */
"use strict";
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const PALETTE = ["#c14e12", "#4d7c3a", "#38618c", "#7a4a8c",
                 "#a03a5c", "#2f7d74", "#8a6a24", "#5c5c8a"];
/* Capitoli guida noti: devono restare allineati alla mappatura CHAPTERS
 * in src/js/guide-book.js (unico tocco strutturale del blocco). */
const CAPITOLI_GUIDA = [
  "Soldi e prezzi", "Oggetti",
  "Regole rapide", "Combattimento", "Pericoli", "Regole",
  "Esplorazione", "Preparazione",
  "Condizioni",
  "Mondo", "Mondo · Governi", "Mondo · Divinità",
  "Mondo · Allineamenti", "Mondo · Lingue",
  "Al tavolo", "Insediamenti",
  "Tabelle rapide", "Generatori"
];
const TEMI = ["fantasy", "cyberpunk"];

function fail(msg) { throw new Error("genera-contenuti-50: " + msg); }
function isSrd(provenienza) { return /^SRD/.test(String(provenienza || "")); }
function slug(t) {
  return String(t || "").toLowerCase().normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function checkCommon(rows, label, nameKey, allowDupNames) {
  const ids = new Set(), names = new Set();
  rows.forEach((r, i) => {
    if (!r || typeof r !== "object") fail(label + "[" + i + "] non oggetto");
    if (!r.id || typeof r.id !== "string") fail(label + "[" + i + "] senza id");
    if (ids.has(r.id)) fail(label + ": id duplicato " + r.id);
    ids.add(r.id);
    const name = r[nameKey];
    if (!name || typeof name !== "string")
      fail(label + " " + r.id + ": nome mancante");
    const nk = name.toLowerCase();
    if (!allowDupNames && names.has(nk))
      fail(label + ": nome duplicato " + name);
    names.add(nk);
    if (!r.provenienza || !r.licenza)
      fail(label + " " + r.id + ": provenienza/licenza mancante");
    if (r.tema !== undefined && TEMI.indexOf(r.tema) < 0)
      fail(label + " " + r.id + ": tema ignoto " + r.tema);
  });
}

function convertMostri(rows, colori) {
  checkCommon(rows, "mostri", "nome");
  const statMap = [["for", "FOR"], ["des", "DES"], ["cos", "COS"],
                   ["int", "INT"], ["sag", "SAG"], ["car", "CAR"]];
  return rows.map((m, i) => {
    const stats = {}, saveProf = {};
    statMap.forEach(([src, dst]) => {
      const v = (m.caratteristiche || {})[src];
      if (!Number.isFinite(v)) fail("mostri " + m.id + ": stat " + src);
      stats[dst] = v;
      saveProf[dst] = (m.ts_competenti || []).indexOf(src) >= 0;
    });
    const out = {
      id: m.id, name: m.nome, type: m.tipo, cr: String(m.gs),
      ac: m.ca, hpMax: m.pv, speed: m.velocita_m,
      /* colore 4.3 preservato per id; nuovi dalla palette 4.3 per
       * indice (stabile finche' l'ordine del catalogo non cambia) */
      color: colori[m.id] || PALETTE[i % PALETTE.length],
      stats, saveProf, profBonus: m.bonus_competenza,
      attacks: (m.attacchi || []).map((a) => ({
        name: a.nome, bonus: a.bonus, damage: a.danno,
        note: a.nota || ""
      })),
      traits: m.tratti || "",
      categoria: m.categoria, taglia: m.taglia,
      ambiente: m.ambiente || "", tema: m.tema,
      boss: m.boss === true,
      provenienza: m.provenienza, licenza: m.licenza
    };
    if (!isSrd(m.provenienza)) {
      out.homebrew = true;
      /* alias EN: sanitizeMonster/homebrew leggono provenance/license
       * (solo per le voci marcate homebrew) */
      out.provenance = m.provenienza;
      out.license = m.licenza;
    }
    return out;
  });
}

function spellTuple(s) {
  const flag = (s.concentrazione ? "C" : "") + (s.rituale ? "R" : "");
  return [
    s.nome,
    s.livello === 0 ? "Trucchetto" : String(s.livello),
    s.scuola,
    (s.classi || []).join(", "),
    s.tempo_lancio, s.gittata, s.durata, s.componenti,
    s.formula || "", s.descrizione, flag, s.scaling || "",
    isSrd(s.provenienza) ? "" : "Homebrew",
    s.id, s.tema, s.provenienza, s.licenza
  ];
}

function convertMagie(rows, extra43) {
  checkCommon(rows, "magie", "nome");
  rows.forEach((s) => {
    if (!Number.isInteger(s.livello) || s.livello < 0 || s.livello > 9)
      fail("magie " + s.id + ": livello " + s.livello);
    if (!Array.isArray(s.classi) || !s.classi.length)
      fail("magie " + s.id + ": classi vuote");
  });
  const catalogo = rows.map(spellTuple);
  /* Le 6 EXTRA_SPELLS 4.3, reimportate come originali Braciere:
   * stessa tupla 4.3 (12 campi + "Homebrew") + id/tema/provenienza. */
  const nomi = new Set(rows.map((s) => s.nome.toLowerCase()));
  const extra = (extra43 || []).map((t) => {
    if (!Array.isArray(t) || t.length < 13)
      fail("magieExtra43: tupla corta " + JSON.stringify(t && t[0]));
    if (nomi.has(String(t[0]).toLowerCase()))
      fail("magieExtra43: duplicata nel catalogo " + t[0]);
    return t.slice(0, 13).concat([
      slug(t[0]), "fantasy",
      "Braciere — contenuto originale (homebrew 4.3, EXTRA_SPELLS)",
      "CC BY 4.0"
    ]);
  });
  return { catalogo, extra };
}

function convertGuida(rows, preservati) {
  /* titoli guida duplicati ammessi (id distinti): a monte
   * "Vantaggio e svantaggio" esiste in Regole rapide e in Regole */
  checkCommon(rows, "guida", "titolo", true);
  const tabelle = preservati.tabelleGuida || {};
  const convert = (v) => {
    if (CAPITOLI_GUIDA.indexOf(v.categoria) < 0)
      fail("guida " + v.id + ": capitolo non mappato in CHAPTERS: " +
           v.categoria);
    const out = {
      id: v.id, categoria: v.categoria, titolo: v.titolo,
      corpo: v.corpo || "", tag: v.tag || [],
      icona: v.icona || "", provenienza: v.provenienza,
      licenza: v.licenza
    };
    const tab = v.tabella || tabelle[v.id];
    if (tab && tab.length) out.tabella = tab;
    return out;
  };
  const voci = rows.map((v) => convert({
    id: v.id, categoria: v.capitolo, titolo: v.titolo, corpo: v.corpo,
    tag: v.sinonimi || [], icona: v.icona,
    provenienza: v.provenienza, licenza: v.licenza
  }));
  /* 5 voci 4.3 (GUIDA.push) assenti da guida.json: preservate subito
   * dopo il blocco legacy (prime 100 voci 5.0 = guida 4.3 originale),
   * cosi' nell'indice del libro restano nei capitoli storici. */
  const extra = (preservati.guidaExtra43 || []).map((v) => convert({
    id: v.id, categoria: v.categoria, titolo: v.titolo, corpo: v.corpo,
    tag: v.tag || [], tabella: v.tabella, icona: "",
    provenienza: "Braciere — contenuto originale (guida 4.3)",
    licenza: "CC BY 4.0"
  }));
  const ids = new Set(voci.map((v) => v.id));
  extra.forEach((v) => {
    if (ids.has(v.id)) fail("guidaExtra43: id gia' nel catalogo " + v.id);
  });
  const at = Math.min(100, voci.length);
  return voci.slice(0, at).concat(extra, voci.slice(at));
}

function convertOggetti(rows) {
  checkCommon(rows, "oggetti", "nome");
  return rows.map((o) => {
    if (!Number.isFinite(o.prezzo_mo) || o.prezzo_mo < 0)
      fail("oggetti " + o.id + ": prezzo_mo " + o.prezzo_mo);
    return {
      id: o.id, name: o.nome, price: o.prezzo_mo, qty: 1,
      note: o.categoria + " · " + o.rarita +
            (o.tema === "cyberpunk" ? " · cyberpunk" : ""),
      categoria: o.categoria, sottocategoria: o.sottocategoria,
      rarita: o.rarita, pesoKg: o.peso_kg,
      proprieta: o.proprieta || "", descrizione: o.descrizione || "",
      tema: o.tema, provenienza: o.provenienza, licenza: o.licenza
    };
  });
}

function convertNpc(rows) {
  checkCommon(rows, "npc", "nome");
  return rows.map((n, i) => ({
    id: "archetipo-" + n.id, archetipoId: n.id, archetipo: true,
    name: n.nome, role: n.categoria, attitude: "neutrale",
    look: n.descrizione || "", want: "",
    tell: n.abilita_chiave ? "Abilità chiave: " + n.abilita_chiave : "",
    leva: "", secret: "", phrases: "",
    notes: "Archetipo 5.0 · tema " + n.tema + " · " +
           n.provenienza + " · " + n.licenza,
    color: PALETTE[i % PALETTE.length],
    ac: null, hpMax: null, initMod: 0,
    attack: { name: "", bonus: 0, damage: "" },
    categoria: n.categoria, descrizione: n.descrizione || "",
    abilitaChiave: n.abilita_chiave || "", tema: n.tema,
    provenienza: n.provenienza, licenza: n.licenza
  }));
}

function counts(rows, key) {
  const out = {};
  rows.forEach((r) => { const k = key(r); out[k] = (out[k] || 0) + 1; });
  return out;
}

function build(sorgente) {
  const read = (name) =>
    JSON.parse(fs.readFileSync(path.join(sorgente, name), "utf8"));
  const preservati = JSON.parse(fs.readFileSync(
    path.join(__dirname, "contenuti-50-preservati-43.json"), "utf8"));
  const mostri = convertMostri(read("mostri.json"),
                               preservati.coloriMostri || {});
  const magie = convertMagie(read("magie.json"),
                             preservati.magieExtra43 || []);
  const guida = convertGuida(read("guida.json"), preservati);
  const oggetti = convertOggetti(read("oggetti.json"));
  const npc = convertNpc(read("npc.json"));
  const srd = (rows) => rows.filter((r) => isSrd(r.provenienza)).length;
  const meta = {
    fonte: "braciere-content 5.0 (dati/*.json) + preservati UI 4.3",
    generatoDa: "tools/genera-contenuti-50.js",
    conteggi: {
      mostri: mostri.length,
      magie: magie.catalogo.length + magie.extra.length,
      magieCatalogo: magie.catalogo.length,
      magieHomebrew43: magie.extra.length,
      guida: guida.length,
      oggetti: oggetti.length,
      npcArchetipi: npc.length
    },
    srd: {
      mostri: srd(mostri), oggetti: srd(oggetti),
      magieCatalogo: magie.catalogo.filter((t) => isSrd(t[15])).length
    },
    temi: {
      mostri: counts(mostri, (m) => m.tema),
      magie: counts(magie.catalogo, (t) => t[14]),
      oggetti: counts(oggetti, (o) => o.tema),
      npcArchetipi: counts(npc, (n) => n.tema)
    }
  };
  return {
    meta, mostri,
    magieCatalogo: magie.catalogo, magieHomebrew43: magie.extra,
    guida, oggetti, npcArchetipi: npc
  };
}

function render(data) {
  const json = (v) => JSON.stringify(v).replace(/<\/script/gi, "<\\/script");
  return [
    "/* GENERATO da tools/genera-contenuti-50.js — non modificare a mano.",
    "   Contenuti 5.0 (braciere-content) nelle forme dati della UI 4.3:",
    "   mostri BESTIARY, magie tuple SPELLS (+6 EXTRA_SPELLS 4.3), guida",
    "   GUIDA (225 voci 5.0 + 5 preservate 4.3), oggetti forma lootList,",
    "   NPC archetipi forma NPC utente. Provenienza/licenza per voce;",
    "   tema fantasy/cyberpunk per mostri/magie/oggetti/NPC. */",
    "(function(global){",
    "\"use strict\";",
    "var CONTENUTI = {",
    "\"meta\":" + json(data.meta) + ",",
    "\"mostri\":" + json(data.mostri) + ",",
    "\"magieCatalogo\":" + json(data.magieCatalogo) + ",",
    "\"magieHomebrew43\":" + json(data.magieHomebrew43) + ",",
    "\"guida\":" + json(data.guida) + ",",
    "\"oggetti\":" + json(data.oggetti) + ",",
    "\"npcArchetipi\":" + json(data.npcArchetipi),
    "};",
    "global.__braciereContenuti50 = CONTENUTI;",
    "if(typeof module !== \"undefined\" && module.exports)",
    "  module.exports = CONTENUTI;",
    "})(typeof window !== \"undefined\" ? window : globalThis);",
    ""
  ].join("\n");
}

function main(argv) {
  let sorgente = process.env.BRACIERE_CONTENT_DATI ||
    path.join(ROOT, "..", "braciere-5.0", "crates",
              "braciere-content", "dati");
  let check = false;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--sorgente") sorgente = argv[++i];
    else if (argv[i] === "--check") check = true;
    else fail("argomento ignoto: " + argv[i]);
  }
  if (!fs.existsSync(path.join(sorgente, "mostri.json")))
    fail("sorgente contenuti non trovata: " + sorgente +
         " (usa --sorgente <dir dati> o BRACIERE_CONTENT_DATI)");
  const out = render(build(sorgente));
  const dest = path.join(ROOT, "src", "js", "contenuti-50.js");
  if (check) {
    const cur = fs.existsSync(dest) ? fs.readFileSync(dest, "utf8") : "";
    if (cur !== out) {
      console.error("contenuti-50.js non aggiornato: " +
                    "rilancia node tools/genera-contenuti-50.js");
      process.exit(1);
    }
    console.log("contenuti-50.js aggiornato (" + out.length + " byte)");
    return;
  }
  fs.writeFileSync(dest, out);
  const data = build(sorgente);
  console.log("contenuti-50.js: " + out.length + " byte · " +
    JSON.stringify(data.meta.conteggi));
}

if (require.main === module) main(process.argv.slice(2));
module.exports = { build, render, CAPITOLI_GUIDA };
