
/* ===== 3.0.0 B prep/recap ===== */
/* =====================================================================
   Braciere 3.0.0 — Modulo B: preparazione Lazy DM, schermo DM
   stampabile, statistiche/recap di sessione.
   Prefisso: v22 (funzioni v22Prep*, v22Stats*, id/classi v22-*).

   SOLO DM: tutto vive nella sezione Diario e in state.prep.
   state.prep e le statistiche NON entrano mai nello snapshot
   giocatori (buildPlayerSnapshot è a elenco esplicito di campi e
   non li cita). Il recap statistico è un testo che il DM copia a
   mano: contiene solo dati reali e, dei segreti, solo quelli già
   rivelati.

   Struttura del file:
   - PARTE PURA (sanitize/migrazione, statistiche, recap, foglio
     schermo): nessuna dipendenza dal DOM, testabile in Node
     (test.js la carica con require). Se serve, può essere incollata
     prima di sanitizeState (vedi integrazione.md).
   - PARTE UI: si aggancia da sola a #tab-diario, non richiede
     modifiche all'HTML. In modalità giocatori non si attiva.
   ===================================================================== */
"use strict";

/* ==================== PARTE PURA ==================== */

var V22_PREP_CAPS = { title: 80, stepText: 2000, secrets: 40, secretText: 300 };

/* Gli 8 passi della preparazione "Lazy DM", in ordine. */
var V22_PREP_STEPS = [
  { key: "personaggi", title: "1. Rivedi i personaggi",
    hint: "Cosa vuole ciascun PG, cosa lo lega alla storia, un momento per farlo brillare.",
    placeholder: "Es. Kael cerca il fratello: dagli una traccia. Bruna teme l'acqua alta…" },
  { key: "apertura", title: "2. Apertura forte",
    hint: "La prima scena: già in movimento, con una scelta o un pericolo immediato.",
    placeholder: "Es. La campana suona da sola e il ponte inizia a crollare…" },
  { key: "scene", title: "3. Scene possibili",
    hint: "Scene che potrebbero accadere, una per riga. Non una scaletta obbligata.",
    placeholder: "Es. Trattativa con la gilda\nInseguimento sui tetti\nIl pozzo che sussurra" },
  { key: "segreti", title: "4. Segreti e indizi",
    hint: "Circa dieci segreti/indizi NON legati a un luogo: rivelali dove capita, spuntandoli qui sotto.",
    placeholder: "" },
  { key: "luoghi", title: "5. Luoghi fantastici",
    hint: "Luoghi memorabili con tre dettagli sensoriali ciascuno (vista, suono, odore…).",
    placeholder: "Es. Mercato sommerso: campane sotto l'acqua, odore di sale e ferro, luci verdi…" },
  { key: "png", title: "6. PNG importanti",
    hint: "Chi conta davvero: cosa vuole adesso, un tratto giocabile, una leva per convincerlo.",
    placeholder: "Es. Sindaca Alba: vuole il silenzio sul pozzo; parla per proverbi; cede se protetta la figlia…" },
  { key: "mostri", title: "7. Mostri scelti",
    hint: "Mostri pronti da schierare, con un'idea di come usarli in scena.",
    placeholder: "Es. 4 goblin arcieri sui tetti, 1 ogre come sorpresa se forzano la porta…" },
  { key: "ricompense", title: "8. Ricompense",
    hint: "Non solo oro: oggetti, contatti, favori, segreti, un posto sicuro.",
    placeholder: "Es. Mappa del sottopassaggio, favore della gilda, pozione di guarigione…" }
];

var V22_SCREEN_SECTIONS = [
  { key: "personaggi", label: "Personaggi (PV, CA, percezione passiva)" },
  { key: "iniziativa", label: "Iniziativa attuale" },
  { key: "condizioni", label: "Condizioni" },
  { key: "cd", label: "CD e riferimenti rapidi" },
  { key: "prezzi", label: "Prezzi rapidi" }
];

function v22Uid() {
  if (typeof uid === "function") return uid();
  return "id" + Date.now().toString(36) +
    Math.random().toString(36).slice(2, 8);
}
function v22Esc(s) {
  if (typeof esc === "function") return esc(s);
  return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;",
             '"': "&quot;", "'": "&#39;" }[c];
  });
}
/* Taglio senza spezzare una coppia surrogata (come sliceText in app). */
function v22Slice(v, n) {
  var t = String(v == null ? "" : v);
  if (t.length <= n) return t;
  t = t.slice(0, n);
  var c = t.charCodeAt(t.length - 1);
  if (c >= 0xD800 && c <= 0xDBFF) t = t.slice(0, -1);
  return t;
}
function v22Clamp(v, a, b) {
  if (typeof clamp === "function") return clamp(v, a, b);
  return Math.max(a, Math.min(b, v));
}

function v22DefaultPrep() {
  var steps = {};
  V22_PREP_STEPS.forEach(function (s) {
    steps[s.key] = { done: false, text: "" };
  });
  var screen = {};
  V22_SCREEN_SECTIONS.forEach(function (s) { screen[s.key] = true; });
  return { title: "", updatedAt: 0, steps: steps, secrets: [],
           screen: screen };
}

/* Migrazione + sanitize di state.prep.
   Stati vecchi senza prep (undefined/null) -> preparazione vuota.
   Tetti runtime = tetti sanitize: niente sparisce al ricarico. */
function v22SanitizePrep(raw) {
  var out = v22DefaultPrep();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  out.title = v22Slice(String(raw.title || "").trim(), V22_PREP_CAPS.title);
  out.updatedAt = isFinite(raw.updatedAt) && +raw.updatedAt > 0
    ? +raw.updatedAt : 0;
  var rawSteps = (raw.steps && typeof raw.steps === "object" &&
                  !Array.isArray(raw.steps)) ? raw.steps : {};
  V22_PREP_STEPS.forEach(function (s) {
    var r = (rawSteps[s.key] && typeof rawSteps[s.key] === "object")
      ? rawSteps[s.key] : {};
    out.steps[s.key] = {
      done: r.done === true,
      text: v22Slice(String(r.text || ""), V22_PREP_CAPS.stepText)
    };
  });
  if (Array.isArray(raw.secrets)) {
    var seen = {};
    out.secrets = raw.secrets.filter(function (x) {
      return x && typeof x === "object" &&
        String(x.text || "").trim() !== "";
    }).slice(0, V22_PREP_CAPS.secrets).map(function (x) {
      var id = typeof x.id === "string" &&
        /^[A-Za-z0-9_-]{1,64}$/.test(x.id) ? x.id : v22Uid();
      if (seen[id]) id = v22Uid();
      seen[id] = true;
      return { id: id,
               text: v22Slice(String(x.text).trim(),
                              V22_PREP_CAPS.secretText),
               revealed: x.revealed === true };
    });
  }
  var rawScreen = (raw.screen && typeof raw.screen === "object" &&
                   !Array.isArray(raw.screen)) ? raw.screen : {};
  V22_SCREEN_SECTIONS.forEach(function (s) {
    out.screen[s.key] = rawScreen[s.key] !== false;
  });
  return out;
}

/* Garantisce state.prep valido su uno stato già caricato. */
function v22EnsurePrep(stateObj) {
  if (!stateObj || typeof stateObj !== "object") return v22DefaultPrep();
  stateObj.prep = v22SanitizePrep(stateObj.prep);
  return stateObj.prep;
}

function v22PrepProgress(prep) {
  prep = v22SanitizePrep(prep);
  var done = V22_PREP_STEPS.filter(function (s) {
    return prep.steps[s.key].done;
  }).length;
  var revealed = prep.secrets.filter(function (x) {
    return x.revealed;
  }).length;
  return { done: done, total: V22_PREP_STEPS.length,
           pct: Math.round(done / V22_PREP_STEPS.length * 100),
           secretsRevealed: revealed, secretsTotal: prep.secrets.length };
}

function v22PrepIsEmpty(prep) {
  prep = v22SanitizePrep(prep);
  if (prep.title || prep.secrets.length) return false;
  return V22_PREP_STEPS.every(function (s) {
    return !prep.steps[s.key].done && !prep.steps[s.key].text.trim();
  });
}

/* Solo i segreti già rivelati: gli unici che possono finire in un
   testo da mandare al gruppo. */
function v22RevealedSecrets(prep) {
  return v22SanitizePrep(prep).secrets.filter(function (x) {
    return x.revealed;
  }).map(function (x) { return x.text; });
}

/* Testo di archivio per il diario (solo DM: qui i segreti ci sono
   tutti, marcati rivelato/non rivelato). Le voci di diario hanno un
   tetto di 4000 caratteri: se serve, più voci numerate. */
function v22PrepArchiveEntries(prep) {
  prep = v22SanitizePrep(prep);
  var prog = v22PrepProgress(prep);
  var lines = ["Preparazione sessione" +
    (prep.title ? " — " + prep.title : "") +
    " (" + prog.done + "/" + prog.total + " passi, segreti rivelati " +
    prog.secretsRevealed + "/" + prog.secretsTotal + ")"];
  V22_PREP_STEPS.forEach(function (s) {
    var step = prep.steps[s.key];
    lines.push("", (step.done ? "☑ " : "☐ ") + s.title);
    if (step.text.trim()) lines.push(step.text.trim());
    if (s.key === "segreti") {
      if (!prep.secrets.length) lines.push("(nessun segreto annotato)");
      prep.secrets.forEach(function (x) {
        lines.push((x.revealed ? "- [rivelato] " : "- [non rivelato] ") +
                   x.text);
      });
    }
  });
  /* Spezza in blocchi <= 3900 caratteri rispettando le righe;
     una riga singola più lunga viene tagliata a forza. */
  var chunks = [], cur = "";
  lines.join("\n").split("\n").forEach(function (line) {
    while (line.length > 3900) {
      if (cur) { chunks.push(cur); cur = ""; }
      chunks.push(line.slice(0, 3900));
      line = line.slice(3900);
    }
    if (cur && cur.length + 1 + line.length > 3900) {
      chunks.push(cur); cur = line;
    } else {
      cur = cur ? cur + "\n" + line : line;
    }
  });
  if (cur.trim()) chunks.push(cur);
  return chunks.length ? chunks : [lines[0]];
}

/* ---------- statistiche di sessione (solo dati reali) ---------- */

/* Risultati naturali d20 di un tiro: il campo nat quando c'è (un
   solo d20), altrimenti i d20 tenuti in dice (vantaggio/svantaggio:
   lo scartato non conta). */
function v22NaturalD20(h) {
  if (!h || typeof h !== "object") return [];
  if (isFinite(h.nat) && h.nat !== null && h.nat !== "")
    return [+h.nat];
  if (!Array.isArray(h.dice)) return [];
  return h.dice.filter(function (d) {
    return d && +d.sides === 20 && d.state !== "scartato" &&
      isFinite(d.value);
  }).map(function (d) { return +d.value; });
}

/* Ambito temporale: "tutte" | "oggi" | "ultimo" (ultimo giorno con
   tiri registrati). La cronologia in app tiene al massimo 60 tiri. */
function v22FilterHistoryByScope(history, scope, now) {
  var list = (Array.isArray(history) ? history : []).filter(function (h) {
    return h && isFinite(h.total) && isFinite(h.time);
  });
  if (scope !== "oggi" && scope !== "ultimo") return list.slice();
  var ref = scope === "oggi" ? (isFinite(now) ? now : Date.now())
    : list.reduce(function (m, h) { return Math.max(m, +h.time); }, 0);
  if (!ref) return [];
  var d = new Date(ref);
  return list.filter(function (h) {
    var x = new Date(+h.time);
    return x.getFullYear() === d.getFullYear() &&
      x.getMonth() === d.getMonth() && x.getDate() === d.getDate();
  });
}

/* Statistiche da history + initiative + characters esistenti.
   Nessun dato inventato: round = 0 se nessuno è in iniziativa
   (il round di default 1 a lista vuota non significa nulla). */
function v22SessionStats(history, initiative, characters) {
  var rolls = (Array.isArray(history) ? history : []).filter(function (h) {
    return h && isFinite(h.total);
  });
  var byName = {}, order = [];
  var stats = {
    totalRolls: rolls.length, initiativeRolls: 0, importantRolls: 0,
    nat20: 0, nat1: 0, natD20: 0, unnamedRolls: 0,
    firstAt: null, lastAt: null,
    perName: [], perCharacter: [], otherNames: [],
    important: [],
    round: 0, participants: 0, activeName: ""
  };
  rolls.forEach(function (h) {
    if (h.kind === "iniziativa") stats.initiativeRolls++;
    if (h.important === true) {
      stats.importantRolls++;
      stats.important.push({
        name: String(h.name || "").trim(),
        label: String(h.label || h.formula || "Tiro"),
        total: +h.total,
        time: isFinite(h.time) ? +h.time : null
      });
    }
    v22NaturalD20(h).forEach(function (n) {
      stats.natD20++;
      if (n === 20) stats.nat20++;
      if (n === 1) stats.nat1++;
    });
    if (isFinite(h.time)) {
      if (stats.firstAt === null || +h.time < stats.firstAt)
        stats.firstAt = +h.time;
      if (stats.lastAt === null || +h.time > stats.lastAt)
        stats.lastAt = +h.time;
    }
    var name = String(h.name || "").trim();
    if (!name) { stats.unnamedRolls++; return; }
    var key = name.toLowerCase();
    if (!byName[key]) {
      byName[key] = { name: name, rolls: 0, nat20: 0, nat1: 0,
                      sum: 0, best: null };
      order.push(key);
    }
    var e = byName[key];
    e.rolls++;
    e.sum += +h.total;
    if (e.best === null || +h.total > e.best) e.best = +h.total;
    v22NaturalD20(h).forEach(function (n) {
      if (n === 20) e.nat20++;
      if (n === 1) e.nat1++;
    });
  });
  stats.perName = order.map(function (k) {
    var e = byName[k];
    e.avg = e.rolls ? Math.round(e.sum / e.rolls * 10) / 10 : 0;
    return e;
  }).sort(function (a, b) {
    return b.rolls - a.rolls ||
      a.name.localeCompare(b.name, "it");
  });
  var charKeys = {};
  stats.perCharacter = (Array.isArray(characters) ? characters : [])
    .filter(function (c) { return c && String(c.name || "").trim(); })
    .map(function (c) {
      var key = String(c.name).trim().toLowerCase();
      charKeys[key] = true;
      var e = byName[key];
      return { name: String(c.name).trim(),
               rolls: e ? e.rolls : 0,
               nat20: e ? e.nat20 : 0, nat1: e ? e.nat1 : 0,
               avg: e ? e.avg : 0, best: e ? e.best : null };
    });
  stats.otherNames = stats.perName.filter(function (e) {
    return !charKeys[e.name.toLowerCase()];
  });
  stats.important.sort(function (a, b) {
    return (a.time || 0) - (b.time || 0);
  });
  var init = (initiative && typeof initiative === "object")
    ? initiative : {};
  var entries = Array.isArray(init.entries) ? init.entries : [];
  stats.participants = entries.length;
  if (entries.length) {
    stats.round = v22Clamp(parseInt(init.round, 10) || 1, 1, 9999);
    var active = entries.filter(function (e) {
      return e && e.id === init.activeId;
    })[0];
    if (active) stats.activeName = String(active.name || "");
  }
  return stats;
}

function v22Plural(n, sing, plur) { return n + " " + (n === 1 ? sing : plur); }

function v22FmtDay(ts) {
  if (!isFinite(ts) || ts === null) return "";
  try {
    return new Intl.DateTimeFormat("it-IT",
      { day: "numeric", month: "long", year: "numeric" })
      .format(new Date(ts));
  } catch (e) {
    var d = new Date(ts);
    return d.getDate() + "/" + (d.getMonth() + 1) + "/" + d.getFullYear();
  }
}

/* Recap automatico copiabile: solo numeri e fatti registrati.
   opts: { campaignName, scopeLabel, revealedSecrets: [testi] }.
   I segreti non rivelati non devono mai essere passati qui. */
function v22StatsRecapText(stats, opts) {
  opts = opts || {};
  var lines = [];
  lines.push("# Recap di sessione — " +
    (String(opts.campaignName || "").trim() || "Campagna"));
  if (opts.scopeLabel) lines.push("Ambito: " + opts.scopeLabel);
  if (stats.firstAt !== null) {
    var first = v22FmtDay(stats.firstAt), last = v22FmtDay(stats.lastAt);
    lines.push("Data: " + (first === last ? first : first + " – " + last));
  }
  lines.push("");
  if (!stats.totalRolls && !stats.participants) {
    lines.push("Nessun dato registrato in questo ambito: nessun tiro " +
      "in cronologia e nessuno in iniziativa.");
    return lines.join("\n");
  }
  if (stats.totalRolls) {
    lines.push("Tiri registrati: " + stats.totalRolls +
      (stats.initiativeRolls
        ? " (di cui " + v22Plural(stats.initiativeRolls,
            "tiro di iniziativa", "tiri di iniziativa") + ")"
        : "") + ".");
    if (stats.natD20) {
      lines.push("20 naturali: " + stats.nat20 + " · 1 naturali: " +
        stats.nat1 + " (su " + v22Plural(stats.natD20,
          "risultato naturale d20", "risultati naturali d20") + ").");
    }
    var withRolls = stats.perCharacter.filter(function (c) {
      return c.rolls > 0;
    });
    if (withRolls.length) {
      lines.push("", "Tiri per personaggio:");
      withRolls.forEach(function (c) {
        lines.push("- " + c.name + ": " +
          v22Plural(c.rolls, "tiro", "tiri") +
          (c.nat20 ? ", " + v22Plural(c.nat20, "20 naturale",
             "20 naturali") : "") +
          (c.nat1 ? ", " + v22Plural(c.nat1, "1 naturale",
             "1 naturali") : "") +
          (c.best !== null ? ", totale più alto " + c.best : ""));
      });
    }
    if (stats.otherNames.length) {
      lines.push("", "Altri nomi in cronologia: " +
        stats.otherNames.map(function (e) {
          return e.name + " (" + v22Plural(e.rolls, "tiro", "tiri") + ")";
        }).join(", ") + ".");
    }
    if (stats.unnamedRolls) {
      lines.push("Tiri senza nome registrato: " + stats.unnamedRolls + ".");
    }
    if (stats.important.length) {
      lines.push("", "Tiri segnati come importanti:");
      stats.important.slice(0, 15).forEach(function (h) {
        lines.push("- " + (h.name ? h.name + " — " : "") + h.label +
          ": " + h.total);
      });
      if (stats.important.length > 15)
        lines.push("- …e altri " + (stats.important.length - 15) + ".");
    }
  }
  if (stats.participants) {
    lines.push("", "Combattimento in corso: round " + stats.round +
      ", " + v22Plural(stats.participants, "partecipante",
        "partecipanti") + " in iniziativa" +
      (stats.activeName ? ", turno di " + stats.activeName : "") + ".");
  }
  var revealed = (Array.isArray(opts.revealedSecrets)
    ? opts.revealedSecrets : []).filter(function (t) {
      return String(t || "").trim();
    });
  if (revealed.length) {
    lines.push("", "Segreti rivelati in sessione:");
    revealed.forEach(function (t) { lines.push("- " + String(t).trim()); });
  }
  lines.push("", "— Recap generato con Braciere dai dati registrati " +
    "(cronologia tiri e iniziativa). Controllalo prima di inviarlo.");
  return lines.join("\n");
}

/* ---------- schermo DM: dati e foglio ---------- */

/* Percezione passiva come in panoramica gruppo: 10 + totale
   Percezione (mod. SAG + competenza se presente). */
function v22PassivePerception(c) {
  c = c || {};
  var sag = isFinite((c.stats || {}).SAG) ? +c.stats.SAG : 10;
  var mod = Math.floor((sag - 10) / 2);
  var prof = 2 + Math.floor((v22Clamp(parseInt(c.level, 10) || 1, 1, 20)
    - 1) / 4);
  return 10 + mod + ((c.skillProf && c.skillProf["Percezione"]) ? prof : 0);
}

/* Iniziativa risolta e ordinata (come sortedInitiative in app):
   nome/PV/CA dall'entità collegata quando c'è. Foglio solo DM:
   i nascosti restano, marcati. */
function v22ResolveInitiative(stateLike) {
  stateLike = stateLike || {};
  var init = stateLike.initiative || {};
  var entries = Array.isArray(init.entries) ? init.entries.slice() : [];
  entries.sort(function (a, b) {
    return (b.init || 0) - (a.init || 0) ||
      String(a.name || "").localeCompare(String(b.name || ""), "it");
  });
  return entries.map(function (e) {
    var ent = null;
    if (e.charId)
      ent = (stateLike.characters || []).filter(function (c) {
        return c.id === e.charId;
      })[0] || null;
    if (!ent && e.creatureId)
      ent = (stateLike.creatures || []).filter(function (c) {
        return c.id === e.creatureId;
      })[0] || null;
    return {
      name: ent ? String(ent.name || e.name || "") : String(e.name || ""),
      init: isFinite(e.init) ? +e.init : 0,
      hp: ent ? ent.hp : e.hp, hpMax: ent ? ent.hpMax : e.hpMax,
      ac: ent ? ent.ac : e.ac,
      active: e.id === init.activeId,
      hidden: ent ? ent.visible === false : e.visible === false,
      conditions: ent && Array.isArray(ent.conditions)
        ? ent.conditions.slice() : [],
      conc: ent ? String(ent.conc || "") : ""
    };
  });
}

/* Riassunti condizioni in parole proprie, una riga ciascuna.
   Nomi allineati a CONDITIONS in app (Spaventato). */
var V22_CONDITIONS = [
  ["Accecato", "Non vede: fallisce le prove basate sulla vista; attacchi con svantaggio, contro di lui vantaggio."],
  ["Affascinato", "Non può attaccare chi lo affascina; questi ha vantaggio alle prove sociali contro di lui."],
  ["Afferrato", "Velocità 0; finisce se chi afferra è incapacitato o viene allontanato."],
  ["Assordato", "Non sente: fallisce le prove basate sull'udito."],
  ["Avvelenato", "Svantaggio a tiri per colpire e prove di caratteristica."],
  ["Esausto", "Livelli crescenti: svantaggi, velocità e PV massimi ridotti, fino alla morte al 6°."],
  ["Incapacitato", "Niente azioni né reazioni."],
  ["Incosciente", "Incapacitato, prono, lascia cadere ciò che tiene; colpi in mischia entro 1,5 m sono critici."],
  ["Invisibile", "Non visto senza sensi speciali: attacchi con vantaggio, contro di lui svantaggio."],
  ["Paralizzato", "Incapacitato, non si muove né parla; fallisce TS FOR/DES; critici in mischia entro 1,5 m."],
  ["Pietrificato", "Trasformato in pietra: incapacitato, resistenze ai danni, immune a veleno e malattie."],
  ["Prono", "Si muove strisciando; attacchi con svantaggio; in mischia contro di lui vantaggio, a distanza svantaggio."],
  ["Spaventato", "Svantaggio a prove e attacchi finché vede la fonte; non può avvicinarsi volontariamente."],
  ["Stordito", "Incapacitato, non si muove, parla a fatica; fallisce TS FOR/DES; vantaggio agli attacchi contro di lui."],
  ["Trattenuto", "Velocità 0; attacchi con svantaggio, contro di lui vantaggio; svantaggio ai TS DES."]
];

/* Valori allineati alla Guida del DM già in app. */
var V22_DC_ROWS = [
  ["Molto facile", "CD 5"], ["Facile", "CD 10"], ["Media", "CD 15"],
  ["Difficile", "CD 20"], ["Molto difficile", "CD 25"],
  ["Quasi impossibile", "CD 30"],
  ["Concentrazione (danno subito)", "CD 10 o metà danno, il più alto"],
  ["Stabilizzare un morente", "Medicina CD 10"],
  ["Copertura metà / tre quarti", "+2 / +5 a CA e TS DES"]
];
var V22_PRICE_ROWS = [
  ["Cambio", "1 mo = 10 ma = 100 mr"],
  ["Pozione di guarigione", "50 mo"],
  ["Antidoto / acqua santa", "50 / 25 mo"],
  ["Corda di canapa 15 m", "1 mo"],
  ["Razioni (1 giorno)", "5 ma"],
  ["Kit da guaritore (10 usi)", "5 mo"],
  ["Attrezzi da scasso", "25 mo"],
  ["Locanda modesta", "5 ma a notte, 3 ma a pasto"],
  ["Birra (boccale)", "4 mr"],
  ["Mulo / cavallo da sella", "8 / 75 mo"],
  ["Equipaggiamento usato", "si vende a metà prezzo"]
];

function v22ScreenSheetHTML(data) {
  data = data || {};
  var screen = v22SanitizePrep({ screen: data.screen }).screen;
  var out = ['<h2 class="v22-sheet-title">Schermo del DM — ' +
    v22Esc(String(data.campaignName || "Campagna")) + "</h2>"];
  if (screen.personaggi) {
    var chars = Array.isArray(data.characters) ? data.characters : [];
    out.push('<section class="v22-sheet-sec"><h3>Personaggi</h3>');
    if (chars.length) {
      out.push('<table class="v22-table"><thead><tr><th>Nome</th>' +
        "<th>Classe · liv.</th><th>PV</th><th>CA</th>" +
        "<th>Percezione passiva</th><th>Condizioni</th></tr></thead><tbody>");
      chars.forEach(function (c) {
        var conds = (Array.isArray(c.conditions) ? c.conditions : [])
          .join(", ");
        if (c.conc) conds += (conds ? " · " : "") +
          "concentrazione: " + c.conc;
        out.push("<tr><td>" + v22Esc(c.name) + "</td><td>" +
          v22Esc(c.cls || "") + " · " + v22Esc(c.level || 1) +
          "</td><td>" + v22Esc(c.hp) + "/" + v22Esc(c.hpMax) +
          "</td><td>" + v22Esc(c.ac) + "</td><td>" +
          v22PassivePerception(c) + "</td><td>" +
          v22Esc(conds || "—") + "</td></tr>");
      });
      out.push("</tbody></table>");
    } else {
      out.push("<p>Nessun personaggio in scheda.</p>");
    }
    out.push("</section>");
  }
  if (screen.iniziativa) {
    var rows = Array.isArray(data.initiativeRows)
      ? data.initiativeRows : [];
    out.push('<section class="v22-sheet-sec"><h3>Iniziativa' +
      (rows.length && data.round ? " — round " + v22Esc(data.round) : "") +
      "</h3>");
    if (rows.length) {
      out.push('<table class="v22-table"><thead><tr><th>Init.</th>' +
        "<th>Nome</th><th>PV</th><th>CA</th><th>Note</th></tr></thead><tbody>");
      rows.forEach(function (r) {
        var note = [];
        if (r.active) note.push("turno attuale");
        if (r.hidden) note.push("nascosto ai giocatori");
        if (r.conditions && r.conditions.length)
          note.push(r.conditions.join(", "));
        if (r.conc) note.push("concentrazione: " + r.conc);
        out.push("<tr" + (r.active ? ' class="v22-active"' : "") +
          "><td>" + v22Esc(r.init) + "</td><td>" + v22Esc(r.name) +
          "</td><td>" + v22Esc(r.hp) + "/" + v22Esc(r.hpMax) +
          "</td><td>" + v22Esc(r.ac) + "</td><td>" +
          v22Esc(note.join(" · ") || "—") + "</td></tr>");
      });
      out.push("</tbody></table>");
    } else {
      out.push("<p>Nessuno in iniziativa adesso.</p>");
    }
    out.push("</section>");
  }
  if (screen.condizioni) {
    out.push('<section class="v22-sheet-sec"><h3>Condizioni</h3>' +
      '<table class="v22-table"><tbody>');
    V22_CONDITIONS.forEach(function (row) {
      out.push("<tr><th>" + v22Esc(row[0]) + "</th><td>" +
        v22Esc(row[1]) + "</td></tr>");
    });
    out.push("</tbody></table></section>");
  }
  if (screen.cd) {
    out.push('<section class="v22-sheet-sec"><h3>CD e riferimenti ' +
      'rapidi</h3><table class="v22-table"><tbody>');
    V22_DC_ROWS.forEach(function (row) {
      out.push("<tr><th>" + v22Esc(row[0]) + "</th><td>" +
        v22Esc(row[1]) + "</td></tr>");
    });
    out.push("</tbody></table></section>");
  }
  if (screen.prezzi) {
    out.push('<section class="v22-sheet-sec"><h3>Prezzi rapidi ' +
      '<span class="v22-sheet-note">(riferimenti: il tuo mondo, ' +
      'le tue regole)</span></h3><table class="v22-table"><tbody>');
    V22_PRICE_ROWS.forEach(function (row) {
      out.push("<tr><th>" + v22Esc(row[0]) + "</th><td>" +
        v22Esc(row[1]) + "</td></tr>");
    });
    out.push("</tbody></table></section>");
  }
  if (!V22_SCREEN_SECTIONS.some(function (s) { return screen[s.key]; }))
    out.push("<p>Nessuna sezione selezionata: spunta almeno una voce " +
      "qui sopra.</p>");
  return out.join("");
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    V22_PREP_CAPS: V22_PREP_CAPS, V22_PREP_STEPS: V22_PREP_STEPS,
    V22_SCREEN_SECTIONS: V22_SCREEN_SECTIONS,
    v22DefaultPrep: v22DefaultPrep, v22SanitizePrep: v22SanitizePrep,
    v22EnsurePrep: v22EnsurePrep, v22PrepProgress: v22PrepProgress,
    v22PrepIsEmpty: v22PrepIsEmpty,
    v22RevealedSecrets: v22RevealedSecrets,
    v22PrepArchiveEntries: v22PrepArchiveEntries,
    v22NaturalD20: v22NaturalD20,
    v22FilterHistoryByScope: v22FilterHistoryByScope,
    v22SessionStats: v22SessionStats,
    v22StatsRecapText: v22StatsRecapText,
    v22PassivePerception: v22PassivePerception,
    v22ResolveInitiative: v22ResolveInitiative,
    v22ScreenSheetHTML: v22ScreenSheetHTML
  };
}

/* ==================== PARTE UI (solo DM, sezione Diario) ==================== */

var v22StatsScope = "ultimo";
var v22StatsRecapDirty = false;
var v22UiReady = false;

function v22State() {
  return (typeof state !== "undefined" && state &&
          typeof state === "object") ? state : null;
}
function v22Save() {
  var st = v22State();
  if (st && st.prep) st.prep.updatedAt = Date.now();
  if (typeof save === "function") save();
}
function v22Toast(msg, isErr) {
  if (typeof showGlobalToast === "function") showGlobalToast(msg, isErr);
}
function v22Confirm(title, text, okLabel) {
  if (typeof confirmDialog === "function")
    return confirmDialog(title, text, okLabel);
  return Promise.resolve(
    typeof window !== "undefined" && window.confirm
      ? window.confirm(title + "\n\n" + text) : false);
}
function v22El(id) { return document.getElementById(id); }

function v22BuildCards(tab) {
  if (v22El("v22PrepCard")) return;
  var prepCard = document.createElement("div");
  prepCard.className = "section-card v22-card";
  prepCard.id = "v22PrepCard";
  prepCard.setAttribute("aria-label", "Preparazione sessione");
  prepCard.innerHTML =
    '<h3 class="section-title" style="margin-top:0">Preparazione ' +
    'sessione <span class="hint">8 passi, solo per il DM: mai nella ' +
    'vista giocatori</span></h3>' +
    '<div class="field"><label for="v22PrepTitle">Titolo della ' +
    'prossima sessione</label>' +
    '<input id="v22PrepTitle" type="text" maxlength="' +
    V22_PREP_CAPS.title + '" autocomplete="off" ' +
    'placeholder="Es. La cripta, parte 3"></div>' +
    '<div class="v22-progress-row">' +
    '<div class="v22-progress" role="progressbar" aria-label="Passi ' +
    'di preparazione completati" aria-valuemin="0" aria-valuemax="8" ' +
    'aria-valuenow="0" id="v22PrepProgress"><i></i></div>' +
    '<span class="v22-progress-label" id="v22PrepProgressLabel"></span>' +
    "</div>" +
    '<div class="v22-steps" id="v22PrepSteps"></div>' +
    '<div class="diary-actions">' +
    '<button type="button" class="btn primary" id="v22PrepNewBtn">' +
    "Nuova preparazione</button></div>" +
    '<p class="dice-hint">«Nuova preparazione» archivia questa nel ' +
    "diario (segreti compresi, marcati rivelato/non rivelato) e " +
    "riparte da zero. La preparazione si salva da sola con la " +
    "campagna e non compare mai ai giocatori.</p>";
  tab.insertBefore(prepCard, tab.firstChild);

  var screenCard = document.createElement("div");
  screenCard.className = "section-card v22-card";
  screenCard.id = "v22ScreenCard";
  screenCard.setAttribute("aria-label", "Schermo del DM stampabile");
  screenCard.innerHTML =
    '<h3 class="section-title" style="margin-top:0">Schermo del DM ' +
    '<span class="hint">componi e stampa: solo per te</span></h3>' +
    '<div class="v22-screen-opts" id="v22ScreenOpts" role="group" ' +
    'aria-label="Sezioni dello schermo del DM"></div>' +
    '<div class="v22-sheet" id="v22ScreenSheet"></div>' +
    '<div class="diary-actions">' +
    '<button type="button" class="btn primary" id="v22PrintBtn">' +
    "Stampa schermo DM</button></div>" +
    '<p class="dice-hint">La stampa contiene solo questo foglio, ' +
    "in bianco e nero pulito. Personaggi e iniziativa sono quelli " +
    "di adesso: ricontrolla PV e turno prima di stampare.</p>";

  var statsCard = document.createElement("div");
  statsCard.className = "section-card v22-card";
  statsCard.id = "v22StatsCard";
  statsCard.setAttribute("aria-label", "Statistiche di sessione");
  statsCard.innerHTML =
    '<h3 class="section-title" style="margin-top:0">Statistiche ' +
    'sessione <span class="hint">solo DM, dai dati registrati</span></h3>' +
    '<div class="recap-row">' +
    '<label class="sr-only" for="v22StatsScope">Ambito delle ' +
    'statistiche</label>' +
    '<select id="v22StatsScope">' +
    '<option value="ultimo">Ultimo giorno con tiri registrati</option>' +
    '<option value="oggi">Oggi</option>' +
    '<option value="tutte">Tutta la cronologia (ultimi 60 tiri)</option>' +
    "</select>" +
    '<button type="button" class="btn" id="v22StatsRefreshBtn">' +
    "Aggiorna</button></div>" +
    '<div id="v22StatsBody"></div>' +
    '<label class="sr-only" for="v22StatsRecap">Recap automatico, ' +
    "modificabile prima di copiarlo</label>" +
    '<textarea class="v22-recap" id="v22StatsRecap" ' +
    'placeholder="Qui compare il recap automatico dai dati reali: ' +
    'controllalo e modificalo prima di copiarlo."></textarea>' +
    '<div class="diary-actions">' +
    '<button type="button" class="btn" id="v22StatsRegenBtn">' +
    "Rigenera recap</button>" +
    '<button type="button" class="btn primary" id="v22StatsCopyBtn">' +
    "Copia recap</button></div>" +
    '<p class="dice-hint">Numeri dalla cronologia tiri (che tiene ' +
    "gli ultimi 60) e dall'iniziativa attuale: niente viene " +
    "inventato. Dei segreti entrano solo quelli già rivelati. " +
    "Le statistiche non vanno mai nella vista giocatori.</p>";

  /* Schermo e statistiche dopo il recap esistente, prima dei
     generatori; se l'ancora manca, in fondo alla sezione. */
  var recapBox = tab.querySelector(".recap-box");
  if (recapBox && recapBox.parentNode === tab) {
    tab.insertBefore(statsCard, recapBox.nextSibling);
    tab.insertBefore(screenCard, statsCard);
  } else {
    tab.appendChild(screenCard);
    tab.appendChild(statsCard);
  }
}

function v22PartyReviewHTML(st) {
  var chars = Array.isArray(st.characters) ? st.characters : [];
  if (!chars.length)
    return '<p class="v22-hint">Nessun personaggio in scheda.</p>';
  return '<ul class="v22-party">' + chars.map(function (c) {
    var slots = (Array.isArray(c.spellSlots) ? c.spellSlots : [])
      .map(function (s, i) {
        return s && s.max ? "slot " + (i + 1) + "° " +
          (s.max - s.used) + "/" + s.max : "";
      }).filter(Boolean).join(" · ");
    var note = String(c.notes || "").split("\n")[0].trim();
    return "<li><b>" + v22Esc(c.name) + "</b> · " +
      v22Esc(c.cls || "Personaggio") + " liv. " + v22Esc(c.level || 1) +
      " · PV " + v22Esc(c.hp) + "/" + v22Esc(c.hpMax) +
      " · CA " + v22Esc(c.ac) +
      " · percezione passiva " + v22PassivePerception(c) +
      (c.conditions && c.conditions.length
        ? " · " + v22Esc(c.conditions.join(", ")) : "") +
      (slots ? "<br><span class=\"v22-hint\">" + v22Esc(slots) +
        "</span>" : "") +
      (note ? "<br><span class=\"v22-hint\">" +
        v22Esc(v22Slice(note, 140)) + "</span>" : "") + "</li>";
  }).join("") + "</ul>";
}

function v22SecretsHTML(prep) {
  if (!prep.secrets.length)
    return '<p class="v22-hint">Nessun segreto ancora: aggiungine ' +
      "uno qui sotto. Non legarlo a un luogo: lo rivelerai dove " +
      "capita.</p>";
  return '<ul class="v22-secrets">' + prep.secrets.map(function (x) {
    return '<li class="' + (x.revealed ? "v22-revealed" : "") + '">' +
      '<label class="v22-secret-main">' +
      '<input type="checkbox" data-v22-secret-toggle="' +
      v22Esc(x.id) + '"' + (x.revealed ? " checked" : "") + "> " +
      "<span>" + v22Esc(x.text) + "</span></label>" +
      '<span class="v22-secret-state">' +
      (x.revealed ? "rivelato" : "non rivelato") + "</span>" +
      '<button type="button" class="btn small danger" ' +
      'data-v22-secret-del="' + v22Esc(x.id) +
      '" aria-label="Elimina segreto: ' + v22Esc(x.text) +
      '">×</button></li>';
  }).join("") + "</ul>";
}

function v22RenderSteps(st) {
  var box = v22El("v22PrepSteps");
  if (!box) return;
  var active = document.activeElement;
  var activeKey = active && active.getAttribute
    ? active.getAttribute("data-v22-step-text") : null;
  var secretDraft = active && active.id === "v22SecretInput"
    ? active.value : null;
  var prep = st.prep;
  box.innerHTML = V22_PREP_STEPS.map(function (s) {
    var step = prep.steps[s.key];
    var extra = "";
    if (s.key === "personaggi") extra = v22PartyReviewHTML(st);
    if (s.key === "segreti") {
      extra = '<div id="v22SecretsBox">' + v22SecretsHTML(prep) +
        "</div>" +
        '<div class="v22-secret-add">' +
        '<input type="text" id="v22SecretInput" maxlength="' +
        V22_PREP_CAPS.secretText + '" autocomplete="off" ' +
        'placeholder="Nuovo segreto o indizio (senza luogo)…" ' +
        'aria-label="Nuovo segreto o indizio">' +
        '<button type="button" class="btn" id="v22SecretAddBtn">' +
        "Aggiungi segreto</button></div>";
    }
    return '<fieldset class="v22-step' + (step.done ? " v22-done" : "") +
      '"><legend><label class="v22-step-check">' +
      '<input type="checkbox" data-v22-step-done="' + s.key + '"' +
      (step.done ? " checked" : "") + "> " + v22Esc(s.title) +
      "</label></legend>" +
      '<p class="v22-hint">' + v22Esc(s.hint) + "</p>" + extra +
      (s.key === "segreti" ? "" :
        '<textarea data-v22-step-text="' + s.key + '" maxlength="' +
        V22_PREP_CAPS.stepText + '" rows="3" placeholder="' +
        v22Esc(s.placeholder) + '" aria-label="' + v22Esc(s.title) +
        '">' + v22Esc(step.text) + "</textarea>") +
      "</fieldset>";
  }).join("");
  /* Non rubare il testo che il DM sta scrivendo in un'altra
     finestra/scheda: se il campo attivo è uno step, ripristinalo. */
  if (activeKey) {
    var el = box.querySelector(
      '[data-v22-step-text="' + activeKey + '"]');
    if (el && active.value !== el.value) {
      el.value = active.value;
      el.focus();
    }
  }
  if (secretDraft !== null) {
    var secretEl = v22El("v22SecretInput");
    if (secretEl) { secretEl.value = secretDraft; secretEl.focus(); }
  }
  v22BindStepEvents(st);
}

function v22RenderProgress(st) {
  var prog = v22PrepProgress(st.prep);
  var bar = v22El("v22PrepProgress");
  var label = v22El("v22PrepProgressLabel");
  if (bar) {
    bar.setAttribute("aria-valuenow", String(prog.done));
    var fill = bar.querySelector("i");
    if (fill) fill.style.width = prog.pct + "%";
  }
  if (label) {
    label.textContent = prog.done + "/" + prog.total + " passi (" +
      prog.pct + "%)" + (prog.secretsTotal
        ? " · segreti rivelati " + prog.secretsRevealed + "/" +
          prog.secretsTotal : "");
  }
}

function v22RenderScreen(st) {
  var opts = v22El("v22ScreenOpts");
  var sheet = v22El("v22ScreenSheet");
  if (!opts || !sheet) return;
  opts.innerHTML = V22_SCREEN_SECTIONS.map(function (s) {
    return '<label class="v22-opt"><input type="checkbox" ' +
      'data-v22-screen="' + s.key + '"' +
      (st.prep.screen[s.key] ? " checked" : "") + "> " +
      v22Esc(s.label) + "</label>";
  }).join("");
  Array.prototype.forEach.call(
    opts.querySelectorAll("[data-v22-screen]"), function (cb) {
      cb.addEventListener("change", function () {
        st.prep.screen[cb.getAttribute("data-v22-screen")] = cb.checked;
        v22Save();
        v22RenderSheet(st);
      });
    });
  v22RenderSheet(st);
}

function v22RenderSheet(st) {
  var sheet = v22El("v22ScreenSheet");
  if (!sheet) return;
  sheet.innerHTML = v22ScreenSheetHTML({
    campaignName: st.campaignName,
    characters: st.characters,
    initiativeRows: v22ResolveInitiative(st),
    round: st.initiative ? st.initiative.round : 1,
    screen: st.prep.screen
  });
}

function v22StatsScopeLabel() {
  return v22StatsScope === "oggi" ? "oggi"
    : v22StatsScope === "tutte"
      ? "tutta la cronologia (ultimi 60 tiri)"
      : "ultimo giorno con tiri registrati";
}

function v22RenderStats(st) {
  var body = v22El("v22StatsBody");
  if (!body) return;
  var history = v22FilterHistoryByScope(st.history, v22StatsScope);
  var stats = v22SessionStats(history, st.initiative, st.characters);
  var html = "";
  if (!stats.totalRolls && !stats.participants) {
    html = '<p class="v22-hint">Nessun dato in questo ambito: ' +
      "nessun tiro in cronologia e nessuno in iniziativa.</p>";
  } else {
    html = '<div class="v22-stat-chips">' +
      '<span class="v22-chip">Tiri <b>' + stats.totalRolls + "</b></span>" +
      '<span class="v22-chip">20 naturali <b>' + stats.nat20 +
      "</b></span>" +
      '<span class="v22-chip">1 naturali <b>' + stats.nat1 +
      "</b></span>" +
      '<span class="v22-chip">Importanti ★ <b>' +
      stats.importantRolls + "</b></span>" +
      (stats.participants
        ? '<span class="v22-chip">Round <b>' + stats.round +
          "</b> · " + stats.participants + " in iniziativa</span>"
        : '<span class="v22-chip">Nessuno in iniziativa</span>') +
      "</div>";
    var rows = stats.perCharacter.concat(stats.otherNames.map(
      function (e) {
        return { name: e.name + " (altro nome)", rolls: e.rolls,
                 nat20: e.nat20, nat1: e.nat1, avg: e.avg,
                 best: e.best };
      }));
    if (rows.length && stats.totalRolls) {
      html += '<table class="v22-table"><thead><tr><th>Chi</th>' +
        "<th>Tiri</th><th>20 nat.</th><th>1 nat.</th>" +
        "<th>Totale medio</th><th>Più alto</th></tr></thead><tbody>" +
        rows.map(function (r) {
          return "<tr><td>" + v22Esc(r.name) + "</td><td>" + r.rolls +
            "</td><td>" + r.nat20 + "</td><td>" + r.nat1 + "</td><td>" +
            (r.rolls ? String(r.avg).replace(".", ",") : "—") +
            "</td><td>" + (r.best === null ? "—" : r.best) +
            "</td></tr>";
        }).join("") + "</tbody></table>";
    }
    if (stats.unnamedRolls)
      html += '<p class="v22-hint">Tiri senza nome registrato: ' +
        stats.unnamedRolls + " (non attribuibili a un personaggio).</p>";
    if (stats.important.length) {
      html += '<p class="v22-hint">Tiri importanti: ' +
        stats.important.slice(0, 10).map(function (h) {
          return v22Esc((h.name ? h.name + " — " : "") + h.label +
            ": " + h.total);
        }).join(" · ") + "</p>";
    }
  }
  body.innerHTML = html;
  var recapEl = v22El("v22StatsRecap");
  if (recapEl && !v22StatsRecapDirty &&
      document.activeElement !== recapEl) {
    recapEl.value = v22StatsRecapText(stats, {
      campaignName: st.campaignName,
      scopeLabel: v22StatsScopeLabel(),
      revealedSecrets: v22RevealedSecrets(st.prep)
    });
  }
}

function v22RenderAll() {
  var st = v22State();
  if (!st || !v22UiReady) return;
  v22EnsurePrep(st);
  var title = v22El("v22PrepTitle");
  if (title && document.activeElement !== title)
    title.value = st.prep.title;
  v22RenderSteps(st);
  v22RenderProgress(st);
  v22RenderScreen(st);
  v22RenderStats(st);
}

function v22BindStepEvents(st) {
  var box = v22El("v22PrepSteps");
  if (!box) return;
  Array.prototype.forEach.call(
    box.querySelectorAll("[data-v22-step-done]"), function (cb) {
      cb.addEventListener("change", function () {
        st.prep.steps[cb.getAttribute("data-v22-step-done")].done =
          cb.checked;
        v22Save();
        v22RenderProgress(st);
        var fs = cb.closest ? cb.closest(".v22-step") : null;
        if (fs) fs.classList.toggle("v22-done", cb.checked);
      });
    });
  Array.prototype.forEach.call(
    box.querySelectorAll("[data-v22-step-text]"), function (ta) {
      ta.addEventListener("input", function () {
        st.prep.steps[ta.getAttribute("data-v22-step-text")].text =
          v22Slice(ta.value, V22_PREP_CAPS.stepText);
        v22Save();
      });
    });
  var addBtn = v22El("v22SecretAddBtn");
  var input = v22El("v22SecretInput");
  function addSecret() {
    var text = input ? input.value.trim() : "";
    if (!text) {
      v22Toast("Scrivi prima il segreto o l'indizio.", true);
      if (input) input.focus();
      return;
    }
    if (st.prep.secrets.length >= V22_PREP_CAPS.secrets) {
      v22Toast("Limite raggiunto: al massimo " +
        V22_PREP_CAPS.secrets + " segreti. Togline qualcuno prima " +
        "di aggiungerne altri.", true);
      return;
    }
    st.prep.secrets.push({ id: v22Uid(),
      text: v22Slice(text, V22_PREP_CAPS.secretText),
      revealed: false });
    v22Save();
    v22RenderSteps(st);
    v22RenderProgress(st);
    var next = v22El("v22SecretInput");
    if (next) next.focus();
  }
  if (addBtn) addBtn.addEventListener("click", addSecret);
  if (input) input.addEventListener("keydown", function (e) {
    if (e.key === "Enter") { e.preventDefault(); addSecret(); }
  });
  Array.prototype.forEach.call(
    box.querySelectorAll("[data-v22-secret-toggle]"), function (cb) {
      cb.addEventListener("change", function () {
        var id = cb.getAttribute("data-v22-secret-toggle");
        st.prep.secrets.forEach(function (x) {
          if (x.id === id) x.revealed = cb.checked;
        });
        v22Save();
        v22RenderSteps(st);
        v22RenderProgress(st);
        v22RenderStats(st); /* recap: solo segreti rivelati */
      });
    });
  Array.prototype.forEach.call(
    box.querySelectorAll("[data-v22-secret-del]"), function (btn) {
      btn.addEventListener("click", function () {
        var id = btn.getAttribute("data-v22-secret-del");
        st.prep.secrets = st.prep.secrets.filter(function (x) {
          return x.id !== id;
        });
        v22Save();
        v22RenderSteps(st);
        v22RenderProgress(st);
        v22RenderStats(st);
      });
    });
}

function v22NewPreparation(st) {
  if (v22PrepIsEmpty(st.prep)) {
    v22Toast("La preparazione è già vuota: niente da archiviare.");
    return;
  }
  var entries = v22PrepArchiveEntries(st.prep);
  var diary = Array.isArray(st.diary) ? st.diary : (st.diary = []);
  var cap = (typeof CAPS !== "undefined" && CAPS && CAPS.diary)
    ? CAPS.diary : 500;
  if (diary.length + entries.length > cap) {
    v22Toast("Diario pieno (" + cap + " voci): elimina qualcosa " +
      "prima di archiviare la preparazione. Niente è stato perso.",
      true);
    return;
  }
  v22Confirm("Nuova preparazione?",
    "Questa preparazione viene archiviata nel diario (" +
    entries.length + (entries.length === 1 ? " voce" : " voci") +
    ", segreti compresi marcati rivelato/non rivelato) e la scheda " +
    "riparte vuota. Le sezioni scelte per lo schermo DM restano.",
    "Archivia e ricomincia").then(function (ok) {
    if (!ok) return;
    var now = Date.now();
    var session = st.prep.title ||
      ("Preparazione del " + v22FmtDay(now));
    entries.forEach(function (text, i) {
      diary.push({
        id: v22Uid(), at: now,
        session: v22Slice(session +
          (entries.length > 1 ? " (" + (i + 1) + "/" +
            entries.length + ")" : ""), 80),
        text: text.slice(0, 4000), tags: "preparazione",
        people: "", places: "",
        createdAt: now, updatedAt: now
      });
    });
    var screen = st.prep.screen;
    st.prep = v22DefaultPrep();
    st.prep.screen = screen;
    v22StatsRecapDirty = false;
    v22Save();
    v22RenderAll();
    if (typeof window !== "undefined" &&
        window.__braciereRenderDiario)
      window.__braciereRenderDiario();
    v22Toast("Preparazione archiviata nel diario: si riparte.");
  });
}

function v22PrintScreen(st) {
  var sheet = v22El("v22ScreenSheet");
  if (!sheet) return;
  v22RenderSheet(st);
  /* Il foglio va spostato in <body> per la stampa: dentro la
     sezione Diario, contenitori con overflow lo taglierebbero. */
  var placeholder = document.createComment("v22-sheet-home");
  sheet.parentNode.insertBefore(placeholder, sheet);
  document.body.appendChild(sheet);
  document.body.classList.add("v22-printing");
  var restored = false;
  function restore() {
    if (restored) return;
    restored = true;
    document.body.classList.remove("v22-printing");
    if (placeholder.parentNode)
      placeholder.parentNode.insertBefore(sheet, placeholder);
    if (placeholder.parentNode)
      placeholder.parentNode.removeChild(placeholder);
    window.removeEventListener("afterprint", restore);
  }
  window.addEventListener("afterprint", restore);
  try {
    window.print();
  } catch (e) {
    restore();
    v22Toast("Stampa non disponibile in questa finestra: prova " +
      "dal browser o esporta la campagna.", true);
    return;
  }
  /* Alcune webview non emettono afterprint: ripristina comunque. */
  setTimeout(restore, 1500);
}

function v22CopyText(text, okMsg) {
  function fail() {
    v22Toast("Copia automatica non riuscita: seleziona il testo " +
      "e copialo a mano.", true);
  }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(function () {
      v22Toast(okMsg);
    }, fail);
  } else {
    try {
      var ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      var ok = document.execCommand && document.execCommand("copy");
      ta.remove();
      if (ok) v22Toast(okMsg); else fail();
    } catch (e) { fail(); }
  }
}

function v22InitPrepRecap() {
  if (typeof document === "undefined") return;
  if (typeof window !== "undefined" &&
      window.__BRACIERE_PLAYER_MODE__) return; /* mai ai giocatori */
  var tab = v22El("tab-diario");
  var st = v22State();
  if (!tab || !st) return;
  v22EnsurePrep(st); /* migrazione stati vecchi senza prep */
  v22BuildCards(tab);
  v22UiReady = true;
  var title = v22El("v22PrepTitle");
  if (title) title.addEventListener("input", function () {
    st.prep.title = v22Slice(title.value.trim(), V22_PREP_CAPS.title);
    v22Save();
  });
  var newBtn = v22El("v22PrepNewBtn");
  if (newBtn) newBtn.addEventListener("click", function () {
    v22NewPreparation(st);
  });
  var printBtn = v22El("v22PrintBtn");
  if (printBtn) printBtn.addEventListener("click", function () {
    v22PrintScreen(st);
  });
  var scope = v22El("v22StatsScope");
  if (scope) {
    scope.value = v22StatsScope;
    scope.addEventListener("change", function () {
      v22StatsScope = scope.value;
      v22StatsRecapDirty = false;
      v22RenderStats(st);
    });
  }
  var refresh = v22El("v22StatsRefreshBtn");
  if (refresh) refresh.addEventListener("click", function () {
    v22RenderAll();
    v22Toast("Statistiche e schermo DM aggiornati.");
  });
  var recapEl = v22El("v22StatsRecap");
  if (recapEl) recapEl.addEventListener("input", function () {
    v22StatsRecapDirty = true;
  });
  var regen = v22El("v22StatsRegenBtn");
  if (regen) regen.addEventListener("click", function () {
    v22StatsRecapDirty = false;
    v22RenderStats(st);
    v22Toast("Recap rigenerato dai dati registrati.");
  });
  var copyBtn = v22El("v22StatsCopyBtn");
  if (copyBtn) copyBtn.addEventListener("click", function () {
    var text = recapEl ? recapEl.value.trim() : "";
    if (!text) {
      v22Toast("Nessun recap da copiare: aggiorna le statistiche.",
        true);
      return;
    }
    v22CopyText(recapEl.value,
      "Recap copiato: incollalo dove vuoi mandarlo al gruppo.");
  });
  v22RenderAll();
  if (typeof window !== "undefined") {
    window.__braciereV22B = {
      render: v22RenderAll,
      sanitizePrep: v22SanitizePrep,
      defaultPrep: v22DefaultPrep,
      sessionStats: v22SessionStats,
      statsRecapText: v22StatsRecapText
    };
  }
}

if (typeof document !== "undefined" &&
    typeof window !== "undefined" &&
    !window.__BRACIERE_PLAYER_MODE__) {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", v22InitPrepRecap);
  } else {
    v22InitPrepRecap();
  }
}

