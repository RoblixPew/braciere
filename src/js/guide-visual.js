
/* ===== 3.0.0 J guida visiva ===== */
/* Braciere 3.0.0 — modulo J: Guida del DM visiva (icone/emoji).
   Staging: NON modifica index.html (vedi integrazione.md).
   Prefisso v22. UI in italiano. Solo emoji di sistema: nessuna
   immagine da internet, nessun asset nuovo, nessuna dipendenza.
   Perché patch precisa e non wrapper DOM: GUIDA/renderGuida vivono
   in una IIFE (script "2.0: guida, bestiario, temi, palette") e
   fuori è esposto solo window.__braciereRenderGuida; un wrapper
   dovrebbe ri-parsare l'HTML già reso (fragile, id recuperati dai
   pulsanti). Qui invece helper puri + 2 patch puntuali nel render:
   filtro/ricerca, copia e diario restano byte-identici.
   Struttura voce reale: {id, categoria, titolo, corpo,
   tag:[...], tabella?:[{voce, valore}]} — 105 voci (100 + 5
   aggiunte con GUIDA.push: Combattimento x2, Pericoli, Regole,
   +1 Soldi e prezzi), 9 categorie effettive. */
(function(global){
"use strict";

/* ---------- normalizzazione / escape (autonomi) ---------- */
/* Stessa normalizzazione di norm() nella IIFE guida (riga ~19740):
   minuscole, accenti rimossi. NON toglie la punteggiatura: la
   ricerca originale la conserva, e v22GuidaMatches la replica. */
function v22GuidaNorm(t){
  return String(t == null ? "" : t).toLowerCase()
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}
/* Escape proprio: esc2() della IIFE, se esc manca, NON escapa.
   Qui escapiano sempre, anche gli attributi. */
function v22GuidaEsc(t){
  return String(t == null ? "" : t).replace(/[&<>"']/g, function(c){
    return { "&":"&amp;", "<":"&lt;", ">":"&gt;",
             '"':"&quot;", "'":"&#39;" }[c];
  });
}
/* Per il matching icone: solo [a-z0-9] separati da spazio singolo,
   così "Prezzi: armi" -> " prezzi armi " e i confini di parola
   sono semplici spazi. */
function v22GuidaWords(t){
  return " " + v22GuidaNorm(t).replace(/[^a-z0-9]+/g, " ").trim() + " ";
}
function v22GuidaSlug(t){
  return v22GuidaNorm(t).replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "altre";
}

/* ---------- icone di categoria ---------- */
/* Le 6 categorie "storiche" + le 3 arrivate col push 2.1/2.2.
   Categoria sconosciuta futura -> 📖 (mai vuota). */
var V22_GUIDA_CAT_ICONS = {
  "Soldi e prezzi": "💰",
  "Regole rapide":  "📜",
  "Condizioni":     "🤕",
  "Mondo":          "🌍",
  "Al tavolo":      "🎭",
  "Tabelle rapide": "🎲",
  "Combattimento":  "⚔️",
  "Pericoli":       "⚠️",
  "Regole":         "📚",
  /* categorie guida 5.0 */
  "Oggetti":        "🎒",
  "Esplorazione":   "🗺️",
  "Preparazione":   "📋",
  "Mondo · Governi":      "👑",
  "Mondo · Divinità":     "⛪",
  "Mondo · Allineamenti": "🧭",
  "Mondo · Lingue":       "🗣️",
  "Insediamenti":   "🏘️",
  "Generatori":     "🎲"
};
var V22_GUIDA_FALLBACK_ICON = "📖";
function v22GuidaCatIcon(categoria){
  return V22_GUIDA_CAT_ICONS[String(categoria || "")] ||
    V22_GUIDA_FALLBACK_ICON;
}

/* ---------- icone di voce: mappa deterministica ----------
   Regole ordinate dalla più specifica alla più generica.
   Parola chiave: frase esatta a confini di parola, oppure prefisso
   se finisce con * (es. "mercenar*" -> mercenari/mercenario).
   Due fasi: prima titolo+id (curati, pochi falsi positivi), poi
   tag; infine fallback = icona di categoria. Il corpo NON è usato:
   è prosa, genererebbe match casuali. Stessa voce -> stessa icona,
   sempre (nessun caso, nessun hash). */
var V22_GUIDA_ICON_RULES = [
  /* --- frasi che disambiguano titoli simili --- */
  ["🏆", ["salita di livello"]],
  ["🎁", ["tipiche per livello", "bottino"]],
  ["🏙️", ["casuali citta"]],
  ["🏔️", ["mare e montagna"]],
  ["🏷️", ["per png", "nomi rapidi"]],
  ["🎣", ["ganci"]],
  ["🗞️", ["dicerie"]],
  ["🌦️", ["stagioni"]],
  ["🌤️", ["meteo"]],
  ["🗺️", ["ritmi e distanze", "distanze"]],
  ["🍖", ["menu"]],
  ["🍺", ["taverne", "taverna"]],
  ["🛏️", ["alloggio"]],
  ["👛", ["tasca"]],
  ["🚪", ["stanza"]],
  /* --- condizioni (titolo = nome condizione) --- */
  ["🙈", ["accecato"]],
  ["💘", ["affascinato"]],
  ["🔇", ["assordato"]],
  ["🤢", ["avvelenato"]],
  ["✊", ["afferrato"]],
  ["😱", ["impaurito"]],
  ["👻", ["invisibile"]],
  ["🧊", ["paralizzato"]],
  ["🗿", ["pietrificato"]],
  ["💫", ["stordito"]],
  ["🕸️", ["trattenuto"]],
  ["💤", ["incosciente"]],
  ["🥱", ["esausto"]],
  ["🤕", ["prono"]],
  ["🚫", ["incapacitato"]],
  /* --- combattimento / regole specifiche --- */
  ["🐉", ["leggendari*"]],
  ["🧘", ["concentrazione"]],
  ["🪤", ["trappol*"]],
  ["🔮", ["sintonia", "sintonizz*", "oggetti magici"]],
  ["💀", ["contro morte", "salvezza morte"]],
  ["🍀", ["vantaggio e svantaggio"]],
  ["🧱", ["copertura"]],
  ["👣", ["movimento"]],
  ["🦘", ["saltare", "salto"]],
  ["🏊", ["nuoto", "arrampicata"]],
  ["🪂", ["caduta"]],
  ["🫁", ["soffocamento"]],
  ["🕯️", ["luce visione", "scurovisione"]],
  ["😴", ["riposo"]],
  ["⚡", ["opportunita", "reazioni", "reazione"]],
  ["🗡️", ["due armi"]],
  ["💥", ["critico"]],
  ["🛡️", ["resistenza vulnerabilita", "vulnerabilita"]],
  ["👹", ["gradi sfida", "grado sfida"]],
  ["📊", ["soglie"]],
  ["⏱️", ["iniziativa"]],
  ["👁️", ["passive", "passiva"]],
  ["🤼", ["afferrare", "spingere"]],
  ["🏹", ["gittata", "distanza e in mischia"]],
  ["⭐", ["livelli"]],
  ["🤫", ["furtivita", "nascondersi"]],
  ["🏃", ["inseguiment*"]],
  ["🎯", ["cd"]],
  ["⚔️", ["azioni in combattimento", "combattimento"]],
  /* --- soldi e prezzi --- */
  ["🪙", ["monete"]],
  ["🗡️", ["armi e armature", "armature"]],
  ["🎒", ["equipaggiamento"]],
  ["🩹", ["guaritori", "guarigione"]],
  ["✉️", ["messagger*"]],
  ["⛵", ["trasport*"]],
  ["🐴", ["animali"]],
  ["🏠", ["costo della vita", "stile di vita"]],
  ["💎", ["gemme"]],
  ["🎨", ["oggetti d arte", "arte"]],
  ["🤝", ["contrattare", "vendere"]],
  ["🎯", ["taglie", "multe"]],
  ["🏦", ["prestiti", "banche"]],
  ["👥", ["seguaci", "paghe"]],
  ["🧾", ["prezzi", "servizi"]],
  /* --- mondo --- */
  ["👑", ["sovrani", "regine", "imperatori"]],
  ["🛡️", ["casate", "stemma"]],
  ["🤴", ["titoli", "etichetta"]],
  ["🏰", ["gerarchia", "feudi", "nobilta"]],
  ["🌊", ["fiumi", "laghi", "mari"]],
  ["⛰️", ["montagne", "foreste", "paludi"]],
  ["🏘️", ["citta villaggi", "villaggi", "fortezze"]],
  ["📅", ["calendario", "mesi"]],
  ["🎉", ["feste"]],
  ["📐", ["conversioni", "quadretti"]],
  ["🗣️", ["lingue", "scritture"]],
  ["⛪", ["templi", "sacerdoti"]],
  ["🔨", ["gilde", "mestieri"]],
  ["💂", ["leggi e guardie", "guardie", "punizioni"]],
  ["🏛️", ["ere e storia", "storia"]],
  ["🌲", ["foresta"]],
  ["🛤️", ["strada"]],
  ["🕳️", ["dungeon"]],
  /* --- al tavolo --- */
  ["🎬", ["sessione zero"]],
  ["✨", ["regola d oro"]],
  ["🎭", ["improvvisare un png", "improvvisare"]],
  ["🎤", ["voce gesto"]],
  ["🕊️", ["giocatori difficili"]],
  ["🛟", ["sicurezza"]],
  ["📝", ["chiusura", "recap"]],
  ["🔆", ["ritmo della scena", "spotlight"]],
  ["🧭", ["deviano", "piano b"]],
  ["📋", ["preparare una sessione", "preparazione"]],
  /* --- generiche (solo se niente di specifico ha colpito) --- */
  ["🏷️", ["nomi"]],
  ["🎲", ["tabella", "incontri casuali"]],
  ["✨", ["incantesimi", "incantesimo"]],
  ["📚", ["srd", "2024"]],
  ["📜", ["regole"]]
];

function v22GuidaMatchRules(hay){
  for(var i = 0; i < V22_GUIDA_ICON_RULES.length; i++){
    var keys = V22_GUIDA_ICON_RULES[i][1];
    for(var j = 0; j < keys.length; j++){
      var k = keys[j];
      if(k.charAt(k.length - 1) === "*"){
        if(hay.indexOf(" " + k.slice(0, -1)) >= 0)
          return { icon: V22_GUIDA_ICON_RULES[i][0], keyword: k };
      }else if(hay.indexOf(" " + k + " ") >= 0){
        return { icon: V22_GUIDA_ICON_RULES[i][0], keyword: k };
      }
    }
  }
  return null;
}
/* -> {icon, source:"titolo"|"tag"|"categoria", keyword|null} */
function v22GuidaIconInfo(v){
  v = (v && typeof v === "object") ? v : {};
  var m = v22GuidaMatchRules(
    v22GuidaWords((v.titolo || "") + " " + (v.id || "")));
  if(m) return { icon: m.icon, source: "titolo", keyword: m.keyword };
  m = v22GuidaMatchRules(v22GuidaWords((v.tag || []).join(" ")));
  if(m) return { icon: m.icon, source: "tag", keyword: m.keyword };
  return { icon: v22GuidaCatIcon(v.categoria),
           source: "categoria", keyword: null };
}
function v22GuidaIcon(v){ return v22GuidaIconInfo(v).icon; }

/* ---------- testo breve ----------
   Prima frase del corpo, max ~150 caratteri a confine di parola.
   Ritorna anche se il corpo ha "altro" oltre il breve (seconda
   frase/paragrafo o troncamento): decide se serve <details>. */
var V22_GUIDA_SUMMARY_MAX = 150;
function v22GuidaSummary(corpo){
  var full = String(corpo == null ? "" : corpo).trim();
  if(!full) return { breve: "", altro: false };
  var firstPara = full.split(/\n+/)[0].trim();
  var m = /^[\s\S]*?[.!?](?=\s|$)/.exec(firstPara);
  var breve = (m ? m[0] : firstPara).trim();
  var truncated = false;
  if(breve.length > V22_GUIDA_SUMMARY_MAX){
    var cut = breve.slice(0, V22_GUIDA_SUMMARY_MAX);
    var sp = cut.lastIndexOf(" ");
    breve = (sp > 60 ? cut.slice(0, sp) : cut).trim() + "…";
    truncated = true;
  }
  return { breve: breve,
           altro: truncated || breve.length < full.length };
}

/* Anteprima tabella: prime 3 righe "voce: valore" troncate.
   Solo visiva (aria-hidden in card): il testo vero è in <details>. */
function v22GuidaPreview(v, max){
  var tab = (v && Array.isArray(v.tabella)) ? v.tabella : [];
  return tab.slice(0, max || 3).map(function(r){
    var s = String((r && r.voce) || "") + ": " +
            String((r && r.valore) || "");
    return s.length > 44 ? s.slice(0, 43).trim() + "…" : s;
  });
}

/* ---------- ricerca: replica esatta dell'originale ----------
   Trascrizione fedele del filtro in renderGuida (righe ~19790-98):
   stessi campi, stessi token AND, stessa norm. NON è cablata nel
   render (il filtro originale resta intatto: invarianza per
   costruzione); serve a test.js per provare l'equivalenza e come
   riferimento se un domani si vorrà sostituire il filtro. */
function v22GuidaMatches(v, query, categoria){
  if(categoria && v.categoria !== categoria) return false;
  var tokens = v22GuidaNorm(query || "").split(/\s+/).filter(Boolean);
  var hay = v22GuidaNorm(v.titolo + " " + v.categoria + " " +
    (v.corpo || "") + " " + (v.tag || []).join(" ") + " " +
    (v.tabella || []).map(function(r){
      return r.voce + " " + r.valore;
    }).join(" "));
  return tokens.every(function(t){ return hay.indexOf(t) >= 0; });
}

/* ---------- HTML card ----------
   opts.open: true durante una ricerca attiva -> <details> aperto e
   niente breve/anteprima, così il termine cercato è visibile.
   Pulsanti: stessi data-guida-copy / data-guida-diary e stesse
   classi dell'originale -> handler delegato copia/diario invariato.
   Emoji sempre aria-hidden, il significato è nel testo accanto. */
function v22GuidaCardHTML(v, opts){
  v = (v && typeof v === "object") ? v : {};
  opts = opts || {};
  var esc = v22GuidaEsc;
  var titolo = String(v.titolo || "");
  var categoria = String(v.categoria || "");
  var corpo = String(v.corpo || "");
  var tab = Array.isArray(v.tabella) ? v.tabella : [];
  var sum = v22GuidaSummary(corpo);
  var needsDetails = tab.length > 0 || sum.altro;
  var open = !!opts.open && needsDetails;

  var dice = /\b(\d+d\d+)\b/.exec(titolo);
  var meta = tab.length
    ? '<span class="v22-guida-meta"><span aria-hidden="true">🎲</span> ' +
      (dice ? esc(dice[1]) + " · " : "") + tab.length + " righe</span>"
    : "";

  var head =
    '<div class="v22-guida-head">' +
      '<span class="v22-guida-ico" aria-hidden="true">' +
        v22GuidaIcon(v) + "</span>" +
      '<div class="v22-guida-titles"><h4>' + esc(titolo) + "</h4>" +
      '<span class="v22-guida-pill"><span aria-hidden="true">' +
        v22GuidaCatIcon(categoria) + "</span> " + esc(categoria) +
      "</span>" + meta + "</div></div>";

  var breve = (!open && sum.breve)
    ? '<p class="v22-guida-sum">' + esc(sum.breve) + "</p>" : "";
  var preview = (!open && tab.length)
    ? '<div class="v22-guida-preview" aria-hidden="true">' +
      v22GuidaPreview(v).map(function(s){
        return "<span>" + esc(s) + "</span>";
      }).join("") + "</div>"
    : "";

  var body = "";
  if(needsDetails){
    var label = tab.length && sum.altro
      ? "Leggi tutto e tabella (" + tab.length + " righe)"
      : tab.length ? "Mostra tabella (" + tab.length + " righe)"
      : "Leggi tutto";
    var table = tab.length
      ? '<table><caption class="v22-sr-only">Tabella: ' +
        esc(titolo) + "</caption>" +
        tab.map(function(r){
          return '<tr><th scope="row">' + esc(r && r.voce) +
            "</th><td>" + esc(r && r.valore) + "</td></tr>";
        }).join("") + "</table>"
      : "";
    body = '<details class="v22-guida-more"' + (open ? " open" : "") +
      "><summary>" + esc(label) + "</summary>" +
      (corpo ? '<p class="v22-guida-full">' + esc(corpo) + "</p>" : "") +
      table + "</details>";
  }else if(corpo){
    body = '<p class="v22-guida-full">' + esc(corpo) + "</p>";
    breve = ""; /* corpo intero già visibile: niente doppione */
  }

  var row =
    '<div class="row">' +
    '<button type="button" class="btn small" data-guida-copy="' +
      esc(v.id) + '" aria-label="Copia «' + esc(titolo) + '»">' +
      '<span aria-hidden="true">📋</span> Copia</button>' +
    '<button type="button" class="btn small" data-guida-diary="' +
      esc(v.id) + '" aria-label="Aggiungi «' + esc(titolo) +
      '» al diario">' +
      '<span aria-hidden="true">📔</span> Aggiungi al diario</button>' +
    "</div>";

  return '<article class="guida-card v22-guida-card" data-v22-cat="' +
    esc(v22GuidaSlug(categoria)) + '">' +
    head + breve + preview + body + row + "</article>";
}

/* Chip categoria: stesso data-guida-cat / aria-pressed dell'originale
   (handler in initGuida invariato), in più icona e conteggio voci.
   categoria "" = chip "Tutto". */
function v22GuidaChipHTML(categoria, count, pressed){
  var esc = v22GuidaEsc;
  var cat = String(categoria || "");
  var icon = cat ? v22GuidaCatIcon(cat) : "🗂️";
  var label = cat || "Tutto";
  var n = (typeof count === "number" && isFinite(count))
    ? ' <small class="v22-guida-chip-n">' + Math.max(0, count) +
      "</small>"
    : "";
  return '<button type="button" class="v22-guida-chip" ' +
    'data-guida-cat="' + esc(cat) + '" aria-pressed="' +
    (pressed ? "true" : "false") + '">' +
    '<span aria-hidden="true">' + icon + "</span> " + esc(label) +
    n + "</button>";
}

var api = {
  V22_GUIDA_CAT_ICONS: V22_GUIDA_CAT_ICONS,
  V22_GUIDA_ICON_RULES: V22_GUIDA_ICON_RULES,
  v22GuidaNorm: v22GuidaNorm,
  v22GuidaEsc: v22GuidaEsc,
  v22GuidaSlug: v22GuidaSlug,
  v22GuidaCatIcon: v22GuidaCatIcon,
  v22GuidaIconInfo: v22GuidaIconInfo,
  v22GuidaIcon: v22GuidaIcon,
  v22GuidaSummary: v22GuidaSummary,
  v22GuidaPreview: v22GuidaPreview,
  v22GuidaMatches: v22GuidaMatches,
  v22GuidaCardHTML: v22GuidaCardHTML,
  v22GuidaChipHTML: v22GuidaChipHTML
};
Object.keys(api).forEach(function(k){ global[k] = api[k]; });
if(typeof module !== "undefined" && module.exports) module.exports = api;
/* Nessuna auto-inizializzazione DOM: il render resta quello
   dell'app, questo modulo fornisce solo HTML/helper (patch in
   integrazione.md). In player-mode non viene nemmeno caricato
   nel percorso guida, e comunque non tocca il DOM da solo. */
})(typeof window !== "undefined" ? window : globalThis);
