
/* ===== 3.0.0 C homebrew/tabelle ===== */
"use strict";
/* ================= Braciere 3.0.0 — modulo C =================
   Homebrew import/export con provenienza + tabelle casuali pesate.
   STAGING: da incollare in index.html come ultimo <script> (vedi
   integrazione.md). Non modifica da solo sanitizeState/defaultState:
   finché l'integrazione non è applicata, state.tables e
   state.homebrewSpells vivono in memoria e al ricarico vengono
   scartati dal sanitizeState 2.1.0. Le funzioni pure (validazione,
   piano import, pesi, sanitize) non toccano il DOM e sono testate
   da test.js in Node.

   Principio contenuti: i cataloghi dell'app restano SRD/originali.
   L'homebrew dell'utente vive in contenitori separati e marcati:
   - magie personalizzate: state.homebrewSpells (MAI nell'array
     SPELLS del compendio SRD, renderizzate in una sezione distinta
     sotto il compendio, con badge «Homebrew»);
   - mostri/NPC importati: state.monsters / state.npcs (la raccolta
     personale, già distinta dal bestiario SRD) con campi
     homebrew/provenance/license sulla voce;
   - tabelle: state.tables, preimpostate marcate preset:true.
   Ogni voce esportata/importata porta provenienza e licenza
   dichiarate: Braciere le mostra, non le verifica. */
(function(){
  var G = typeof globalThis !== "undefined" ? globalThis : this;

  /* ---------- costanti ---------- */
  var V22_FORMAT_APP = "braciere-homebrew";
  var V22_FORMAT_VERSION = 1;
  var V22_KINDS = ["mostro", "npc", "magia", "tabella"];
  var V22_KIND_LABEL = { mostro:"Mostri", npc:"NPC", magia:"Magie homebrew",
                         tabella:"Tabelle" };
  var V22_CAPS = {
    monsters: 200,        /* = CAPS.monsters esistente */
    npcs: 200,            /* = CAPS.npcs esistente */
    spells: 200,          /* state.homebrewSpells */
    tables: 60,           /* state.tables */
    tableEntries: 100,    /* voci per tabella */
    tableHistory: 10,     /* ultimi tiri ricordati per tabella */
    weightMax: 1000,      /* peso massimo di una voce */
    importItems: 500,     /* voci massime in un file importato */
    importBytes: 2000000  /* ~2 MB: oltre, il file viene rifiutato */
  };
  var V22_SPELL_LEVELS = ["Trucchetto","1","2","3","4","5","6","7","8","9"];
  var V22_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
  var V22_HEX_RE = /^#[0-9a-f]{6}$/i;
  /* formula dadi semplice per le magie homebrew (stessa famiglia di
     parseFormula: termini NdM con kh/kl e costanti) */
  var V22_FORMULA_RE =
    /^[+-]?(\d*d\d+(kh|kl)?\d*|\d+)([+-](\d*d\d+(kh|kl)?\d*|\d+))*$/i;

  /* ---------- utilità (globali dell'app se presenti) ---------- */
  var v22UidCounter = 0;
  function v22Uid(){
    if(typeof G.uid === "function") return G.uid();
    v22UidCounter += 1;
    return "id" + Date.now().toString(36) + v22UidCounter.toString(36) +
      Math.random().toString(36).slice(2, 8);
  }
  function v22Esc(s){
    if(typeof G.esc === "function") return G.esc(s);
    return String(s == null ? "" : s).replace(/[&<>"']/g, function(c){
      return { "&":"&amp;", "<":"&lt;", ">":"&gt;",
               '"':"&quot;", "'":"&#39;" }[c];
    });
  }
  function v22Clamp(v, a, b){
    if(typeof G.clamp === "function") return G.clamp(v, a, b);
    return Math.max(a, Math.min(b, v));
  }
  function v22State(){ return G.state || null; }
  function v22Save(){ if(typeof G.save === "function") G.save(); }
  function v22Toast(msg, isErr){
    if(typeof G.showGlobalToast === "function") G.showGlobalToast(msg, isErr);
  }
  function v22IsObj(v){
    return !!v && typeof v === "object" && !Array.isArray(v);
  }
  function v22Str(v, max){
    return String(v == null ? "" : v).slice(0, max);
  }
  function v22SliceText(v, n){
    var t = String(v == null ? "" : v);
    if(t.length <= n) return t;
    t = t.slice(0, n);
    var c = t.charCodeAt(t.length - 1);
    if(c >= 0xD800 && c <= 0xDBFF) t = t.slice(0, -1);
    return t;
  }
  function v22Num(v, d){
    if(typeof v === "number" && isFinite(v)) return v;
    if(typeof v === "string" && v.trim() !== "" && isFinite(+v)) return +v;
    return d;
  }
  function v22NormName(s){
    return String(s || "").toLowerCase().normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim();
  }
  function v22Clone(v){ return JSON.parse(JSON.stringify(v)); }

  /* Campi di provenienza da fondere in una voce (mostro/NPC/magia/
     tabella). Usata da sanitizeMonster/sanitizeNpc in integrazione
     e da tutti i sanitize di questo modulo: una voce senza flag
     homebrew non guadagna campi nuovi (le schede esistenti restano
     identiche), una voce homebrew conserva sempre tag e fonte. */
  function v22ProvenanceFields(raw){
    raw = v22IsObj(raw) ? raw : {};
    if(raw.homebrew !== true) return {};
    return {
      homebrew: true,
      provenance: v22Str(raw.provenance || "Provenienza non dichiarata", 120),
      license: v22Str(raw.license || "Licenza non dichiarata", 120)
    };
  }
  function v22BadgeHtml(item){
    if(!item) return "";
    if(item.preset === true)
      return '<span class="v22-badge v22-badge-preset">' +
        "Preimpostata Braciere</span>";
    if(item.homebrew === true)
      return '<span class="v22-badge v22-badge-homebrew">Homebrew</span>' +
        '<span class="v22-prov">Provenienza: ' +
        v22Esc(item.provenance || "non dichiarata") + " · Licenza: " +
        v22Esc(item.license || "non dichiarata") + "</span>";
    return "";
  }

  /* ---------- sanitize: magia homebrew ---------- */
  function v22SanitizeSpell(raw, i){
    raw = v22IsObj(raw) ? raw : {};
    var level = String(raw.level == null ? "Trucchetto" : raw.level);
    var out = {
      id: typeof raw.id === "string" && V22_ID_RE.test(raw.id)
        ? raw.id : v22Uid(),
      name: v22SliceText(String(raw.name || "").trim() || "Magia senza nome", 80),
      level: V22_SPELL_LEVELS.indexOf(level) >= 0 ? level : "Trucchetto",
      school: v22Str(raw.school, 40),
      classes: v22Str(raw.classes, 120),
      time: v22Str(raw.time, 40),
      range: v22Str(raw.range, 40),
      duration: v22Str(raw.duration, 60),
      components: v22Str(raw.components, 40),
      formula: V22_FORMULA_RE.test(String(raw.formula || "").replace(/\s+/g, ""))
        ? v22Str(String(raw.formula).replace(/\s+/g, ""), 30) : "",
      desc: v22Str(raw.desc, 2000),
      conc: raw.conc === true,
      ritual: raw.ritual === true,
      scaling: v22Str(raw.scaling, 300)
    };
    /* una magia nel contenitore homebrew è homebrew per definizione */
    out.homebrew = true;
    out.provenance = v22Str(raw.provenance || "Creazione mia", 120);
    out.license = v22Str(raw.license || "Uso personale", 120);
    return out;
  }
  function v22SanitizeHomebrewSpells(raw){
    if(!Array.isArray(raw)) return [];
    var seen = {};
    return raw.slice(0, V22_CAPS.spells)
      .filter(function(s){ return v22IsObj(s) &&
        String(s.name || "").trim() !== ""; })
      .map(v22SanitizeSpell)
      .map(function(s){
        if(seen[s.id]) s.id = v22Uid();
        seen[s.id] = true;
        return s;
      });
  }

  /* ---------- sanitize: tabella pesata ---------- */
  function v22SanitizeTableEntry(raw){
    raw = v22IsObj(raw) ? raw : {};
    var text = v22Str(String(raw.text || "").trim(), 300);
    if(!text) return null;
    var w = Math.round(v22Num(raw.weight, 1));
    return {
      id: typeof raw.id === "string" && V22_ID_RE.test(raw.id)
        ? raw.id : v22Uid(),
      text: text,
      weight: v22Clamp(isFinite(w) ? w : 1, 1, V22_CAPS.weightMax)
    };
  }
  function v22SanitizeTable(raw, i){
    raw = v22IsObj(raw) ? raw : {};
    var entries = (Array.isArray(raw.entries) ? raw.entries : [])
      .slice(0, V22_CAPS.tableEntries)
      .map(v22SanitizeTableEntry)
      .filter(Boolean);
    var seenE = {};
    entries.forEach(function(e){
      if(seenE[e.id]) e.id = v22Uid();
      seenE[e.id] = true;
    });
    var history = (Array.isArray(raw.history) ? raw.history : [])
      .slice(0, V22_CAPS.tableHistory)
      .filter(function(h){ return v22IsObj(h) &&
        String(h.text || "").trim() !== ""; })
      .map(function(h){
        return {
          text: v22Str(h.text, 300),
          roll: v22Clamp(Math.round(v22Num(h.roll, 1)), 1, 100000),
          total: v22Clamp(Math.round(v22Num(h.total, 1)), 1, 100000),
          at: isFinite(h.at) && +h.at > 0 ? +h.at : Date.now()
        };
      });
    var out = {
      id: typeof raw.id === "string" && V22_ID_RE.test(raw.id)
        ? raw.id : v22Uid(),
      name: v22SliceText(String(raw.name || "").trim() ||
        "Tabella senza nome", 80),
      note: v22Str(raw.note, 300),
      entries: entries,
      history: history,
      preset: raw.preset === true
    };
    if(out.preset){
      out.provenance = "Braciere (contenuto originale)";
      out.license = "MIT";
    }else{
      var pf = v22ProvenanceFields(raw);
      if(pf.homebrew){
        out.homebrew = true;
        out.provenance = pf.provenance;
        out.license = pf.license;
      }else{
        out.provenance = v22Str(raw.provenance || "Creazione mia", 120);
        out.license = v22Str(raw.license || "Uso personale", 120);
      }
    }
    return out;
  }
  function v22SanitizeTables(raw){
    if(!Array.isArray(raw)) return v22PresetTables();
    var seen = {};
    return raw.slice(0, V22_CAPS.tables)
      .filter(function(t){ return v22IsObj(t); })
      .map(v22SanitizeTable)
      .map(function(t){
        if(seen[t.id]) t.id = v22Uid();
        seen[t.id] = true;
        return t;
      });
  }

  /* ---------- tabelle preimpostate (contenuto originale) ---------- */
  function v22PresetTables(){
    function tab(name, note, rows){
      return v22SanitizeTable({
        id: v22Uid(), name: name, note: note, preset: true,
        entries: rows.map(function(r){ return { text: r[0], weight: r[1] }; })
      });
    }
    return [
      tab("Voci in taverna", "Cosa si sente al tavolo accanto.", [
        ["Un avventore giura di aver visto luci muoversi tra le rovine fuori città.", 3],
        ["La locandiera abbassa la voce quando nomina il vecchio mulino.", 3],
        ["Due carrettieri litigano su chi debba pagare il prossimo giro.", 4],
        ["Un menestrello accorda il liuto e chiede una storia in cambio di una canzone.", 3],
        ["Al tavolo in fondo, una mappa viene arrotolata in fretta appena entrate.", 2],
        ["Il cuoco annuncia che lo stufato di oggi è «quasi» pronto.", 4],
        ["Un cacciatore mostra una zampa enorme e chiede chi voglia seguirne le tracce.", 2],
        ["La guardia fuori servizio si lamenta dei turni di notte al ponte.", 3],
        ["Qualcuno ha inciso un simbolo nuovo sul tavolo vicino al camino.", 1],
        ["Un mercante cerca scorta per la strada del passo: metà paga in anticipo.", 2]
      ]),
      tab("Complicazioni di viaggio", "Un intoppo lungo la strada.", [
        ["Un ponte di legno scricchiola: si attraversa uno alla volta, o si cerca un guado.", 3],
        ["Pioggia fitta: le tracce si cancellano e il terreno diventa fango.", 4],
        ["Una ruota si incastra tra le pietre e va liberata a forza di braccia.", 3],
        ["Nebbia bassa: si sente un campanaccio, ma non si vede nessun gregge.", 3],
        ["Il sentiero si biforca e il segnale di legno è caduto a terra.", 3],
        ["Un albero caduto blocca la strada; intorno, impronte fresche.", 2],
        ["Vento contrario: le voci portano lontano, meglio non fare rumore.", 2],
        ["Un viandante chiede un passaggio e offre notizie in cambio.", 3],
        ["L'acqua delle borracce sa di ferro: la sorgente vicina è da controllare.", 1],
        ["Corvi in cerchio sopra una radura poco più avanti.", 2]
      ]),
      tab("Tesori minori", "Piccole cose trovate in tasche, cassetti e sacche.", [
        ["Una borsa di cuoio con qualche moneta d'argento e un bottone d'ottone.", 4],
        ["Una fiala di inchiostro blu e una penna d'oca ben tenuta.", 3],
        ["Un anello di rame inciso con un motto ormai illeggibile.", 3],
        ["Tre candele profumate avvolte in carta cerata.", 4],
        ["Una chiave piccola e arrugginita, senza serratura nota.", 2],
        ["Un sacchetto di spezie dal profumo pungente: vale qualche moneta.", 3],
        ["Una mappa parziale disegnata su pelle, con un angolo mancante.", 1],
        ["Un dado d'osso truccato: pesa sempre verso il sei.", 2],
        ["Una gemma grezza grande come un'unghia.", 2],
        ["Una lettera sigillata, indirizzata a un nome che nessuno conosce.", 1]
      ])
    ];
  }

  /* ---------- sanitize: mostro/NPC (riusa quelli dell'app) ---------- */
  var V22_PALETTE = ["#c14e12","#4d7c3a","#38618c","#7a4a8c",
                     "#a03a5c","#2f7d74","#8a6a24","#5c5c8a"];
  var V22_STAT_KEYS = ["FOR","DES","COS","INT","SAG","CAR"];
  function v22CleanMonster(raw, i){
    var out;
    if(typeof G.sanitizeMonster === "function"){
      out = G.sanitizeMonster(raw, i);
    }else{
      /* specchio di sanitizeMonster (index.html ~3301) per Node/test */
      raw = v22IsObj(raw) ? raw : {};
      out = {
        id: typeof raw.id === "string" && V22_ID_RE.test(raw.id)
          ? raw.id : v22Uid(),
        name: v22SliceText(String(raw.name || "").trim() || "Mostro", 60),
        type: v22Str(raw.type, 60),
        cr: v22Str(raw.cr == null ? "1" : raw.cr, 12),
        ac: v22Clamp(v22Num(raw.ac, 12), 0, 40),
        hpMax: v22Clamp(v22Num(raw.hpMax, 10), 1, 9999),
        speed: v22Clamp(v22Num(raw.speed, 9), 0, 60),
        color: V22_HEX_RE.test(raw.color || "")
          ? raw.color : V22_PALETTE[(i || 0) % V22_PALETTE.length],
        stats: {}, saveProf: {},
        profBonus: v22Clamp(parseInt(raw.profBonus, 10) || 2, 2, 9),
        attacks: Array.isArray(raw.attacks)
          ? raw.attacks.slice(0, 12).map(function(a){
              a = v22IsObj(a) ? a : {};
              return { name: v22Str(a.name || "Attacco", 50),
                       bonus: v22Clamp(v22Num(a.bonus, 0), -20, 20),
                       damage: v22Str(a.damage || "1d6", 30),
                       note: v22Str(a.note, 300) };
            }) : [],
        skills: v22Str(raw.skills, 600),
        senses: v22Str(raw.senses, 300),
        languages: v22Str(raw.languages, 300),
        resistances: v22Str(raw.resistances, 600),
        immunities: v22Str(raw.immunities, 600),
        vulnerabilities: v22Str(raw.vulnerabilities, 600),
        traits: v22Str(raw.traits, 6000)
      };
      V22_STAT_KEYS.forEach(function(k){
        var v = parseInt((raw.stats || {})[k], 10);
        out.stats[k] = v22Clamp(isFinite(v) ? v : 10, 1, 30);
        out.saveProf[k] = !!((raw.saveProf || {})[k]);
      });
    }
    var pf = v22ProvenanceFields(raw);
    if(pf.homebrew){
      out.homebrew = true;
      out.provenance = pf.provenance;
      out.license = pf.license;
    }
    return out;
  }
  function v22CleanNpc(raw, i){
    var out;
    if(typeof G.sanitizeNpc === "function"){
      out = G.sanitizeNpc(raw, i);
    }else{
      /* specchio di sanitizeNpc (index.html ~3359) per Node/test */
      raw = v22IsObj(raw) ? raw : {};
      var numOpt = function(v, lo, hi){
        if(v === null || v === undefined || v === "") return null;
        var x = v22Num(v, NaN);
        return isFinite(x) ? v22Clamp(x, lo, hi) : null;
      };
      out = {
        id: typeof raw.id === "string" && V22_ID_RE.test(raw.id)
          ? raw.id : v22Uid(),
        name: v22SliceText(String(raw.name || "").trim() || "NPC", 60),
        role: v22Str(raw.role, 80),
        attitude: ["amichevole","neutrale","ostile"].indexOf(raw.attitude) >= 0
          ? raw.attitude : "neutrale",
        look: v22Str(raw.look, 600),
        want: v22Str(raw.want, 200),
        tell: v22Str(raw.tell, 200),
        leva: v22Str(raw.leva, 300),
        secret: v22Str(raw.secret, 600),
        phrases: v22Str(raw.phrases, 1000),
        notes: v22Str(raw.notes, 2000),
        color: V22_HEX_RE.test(raw.color || "")
          ? raw.color : V22_PALETTE[(i || 0) % V22_PALETTE.length],
        ac: numOpt(raw.ac, 0, 40),
        hpMax: numOpt(raw.hpMax, 1, 9999),
        initMod: v22Clamp(v22Num(raw.initMod, 0), -10, 15),
        attack: {
          name: v22Str((raw.attack || {}).name, 50),
          bonus: v22Clamp(v22Num((raw.attack || {}).bonus, 0), -20, 20),
          damage: v22Str((raw.attack || {}).damage, 30)
        }
      };
    }
    var pf = v22ProvenanceFields(raw);
    if(pf.homebrew){
      out.homebrew = true;
      out.provenance = pf.provenance;
      out.license = pf.license;
    }
    return out;
  }
  function v22CleanByKind(kind, data, i){
    if(kind === "mostro") return v22CleanMonster(data, i);
    if(kind === "npc") return v22CleanNpc(data, i);
    if(kind === "magia") return v22SanitizeSpell(data, i);
    return v22SanitizeTable(data, i);
  }

  /* ---------- export ---------- */
  function v22ListForKind(stateLike, kind){
    if(!stateLike) return [];
    if(kind === "mostro") return stateLike.monsters || [];
    if(kind === "npc") return stateLike.npcs || [];
    if(kind === "magia") return stateLike.homebrewSpells || [];
    return stateLike.tables || [];
  }
  function v22CapForKind(kind){
    if(kind === "mostro") return V22_CAPS.monsters;
    if(kind === "npc") return V22_CAPS.npcs;
    if(kind === "magia") return V22_CAPS.spells;
    return V22_CAPS.tables;
  }
  /* Dati esportabili di una voce: via id (all'import ne nasce uno
     nuovo), via campi di provenienza (stanno nell'involucro della
     voce), via cronologia tiri e flag preset. */
  function v22ExportData(kind, item){
    var data = v22Clone(item);
    delete data.id;
    delete data.homebrew;
    delete data.provenance;
    delete data.license;
    delete data.preset;
    if(kind === "tabella"){
      delete data.history;
      (data.entries || []).forEach(function(e){ delete e.id; });
    }
    return data;
  }
  function v22BuildExport(stateLike, opts){
    opts = opts || {};
    var kinds = Array.isArray(opts.kinds) && opts.kinds.length
      ? opts.kinds.filter(function(k){ return V22_KINDS.indexOf(k) >= 0; })
      : V22_KINDS.slice();
    var defProv = v22Str(String(opts.provenance || "").trim() ||
      "Creazione mia", 120);
    var defLic = v22Str(String(opts.license || "").trim() ||
      "Uso personale", 120);
    var items = [];
    kinds.forEach(function(kind){
      v22ListForKind(stateLike, kind).forEach(function(item){
        if(!item) return;
        /* le preimpostate sono contenuto dell'app, non homebrew:
           fuori dall'export salvo richiesta esplicita */
        if(kind === "tabella" && item.preset === true &&
           opts.includePresets !== true) return;
        items.push({
          kind: kind,
          provenance: v22Str(item.provenance || defProv, 120),
          license: v22Str(item.license || defLic, 120),
          data: v22ExportData(kind, item)
        });
      });
    });
    return {
      app: V22_FORMAT_APP,
      formatVersion: V22_FORMAT_VERSION,
      exportedAt: new Date().toISOString(),
      items: items
    };
  }
  function v22ExportCounts(stateLike){
    var out = {};
    V22_KINDS.forEach(function(kind){
      out[kind] = v22ListForKind(stateLike, kind).filter(function(it){
        return it && !(kind === "tabella" && it.preset === true);
      }).length;
    });
    return out;
  }

  /* ---------- validazione import (stretta) ---------- */
  /* Errori strutturali = voce rifiutata (elencata in anteprima);
     valori numerici fuori intervallo = clampati come fa già il
     sanitize dell'app; campi sconosciuti in data = rimossi con
     avviso. L'involucro sbagliato = intero file rifiutato. */
  var V22_KNOWN_DATA_KEYS = {
    mostro: ["id","name","type","cr","ac","hpMax","speed","color","stats",
      "saveProf","profBonus","attacks","skills","senses","languages",
      "resistances","immunities","vulnerabilities","traits"],
    npc: ["id","name","role","attitude","look","want","tell","leva",
      "secret","phrases","notes","color","ac","hpMax","initMod","attack"],
    magia: ["id","name","level","school","classes","time","range",
      "duration","components","formula","desc","conc","ritual","scaling"],
    tabella: ["id","name","note","entries"]
  };
  function v22CheckString(errors, data, key, label, max, required){
    var v = data[key];
    if(v === undefined || v === null){
      if(required) errors.push(label + " mancante.");
      return;
    }
    if(typeof v !== "string"){
      errors.push(label + " deve essere un testo.");
      return;
    }
    if(required && v.trim() === "")
      errors.push(label + " è vuoto.");
    if(v.length > max)
      errors.push(label + " è troppo lungo (massimo " + max +
        " caratteri).");
  }
  function v22CheckNumber(errors, data, key, label, nullable){
    var v = data[key];
    if(v === undefined || (nullable && v === null)) return;
    if(typeof v !== "number" || !isFinite(v))
      errors.push(label + " deve essere un numero.");
  }
  function v22ValidateItemData(kind, data){
    var errors = [], warnings = [];
    var known = V22_KNOWN_DATA_KEYS[kind];
    Object.keys(data).forEach(function(k){
      if(known.indexOf(k) < 0)
        warnings.push("campo sconosciuto «" + k + "» rimosso");
    });
    var nameMax = kind === "mostro" || kind === "npc" ? 60 : 80;
    v22CheckString(errors, data, "name", "Il nome", nameMax, true);
    if(kind === "mostro"){
      ["type","cr","skills","senses","languages","resistances",
       "immunities","vulnerabilities","traits"].forEach(function(k){
        v22CheckString(errors, data, k, "Il campo «" + k + "»", 6000);
      });
      ["ac","hpMax","speed","profBonus"].forEach(function(k){
        v22CheckNumber(errors, data, k, "Il campo «" + k + "»");
      });
      if(data.color !== undefined && !V22_HEX_RE.test(data.color || ""))
        errors.push("Il colore deve essere un esadecimale #rrggbb.");
      if(data.stats !== undefined){
        if(!v22IsObj(data.stats))
          errors.push("Le caratteristiche (stats) devono essere un oggetto.");
        else V22_STAT_KEYS.forEach(function(k){
          if(data.stats[k] !== undefined &&
             (typeof data.stats[k] !== "number" ||
              !isFinite(data.stats[k])))
            errors.push("La caratteristica " + k + " deve essere un numero.");
        });
      }
      if(data.attacks !== undefined){
        if(!Array.isArray(data.attacks))
          errors.push("Gli attacchi devono essere una lista.");
        else{
          if(data.attacks.length > 12)
            errors.push("Troppi attacchi (massimo 12).");
          data.attacks.forEach(function(a, i){
            if(!v22IsObj(a)){
              errors.push("L'attacco n. " + (i + 1) + " non è un oggetto.");
              return;
            }
            v22CheckString(errors, a, "name",
              "Il nome dell'attacco n. " + (i + 1), 50, true);
            v22CheckNumber(errors, a, "bonus",
              "Il bonus dell'attacco n. " + (i + 1));
            v22CheckString(errors, a, "damage",
              "I danni dell'attacco n. " + (i + 1), 30);
          });
        }
      }
    }else if(kind === "npc"){
      ["role","look","want","tell","leva","secret","phrases","notes"]
        .forEach(function(k){
          v22CheckString(errors, data, k, "Il campo «" + k + "»", 2000);
        });
      if(data.attitude !== undefined &&
         ["amichevole","neutrale","ostile"].indexOf(data.attitude) < 0)
        errors.push("L'atteggiamento deve essere amichevole, neutrale " +
          "oppure ostile.");
      v22CheckNumber(errors, data, "ac", "La CA", true);
      v22CheckNumber(errors, data, "hpMax", "I PV massimi", true);
      v22CheckNumber(errors, data, "initMod", "Il modificatore iniziativa");
      if(data.color !== undefined && !V22_HEX_RE.test(data.color || ""))
        errors.push("Il colore deve essere un esadecimale #rrggbb.");
      if(data.attack !== undefined && !v22IsObj(data.attack))
        errors.push("L'attacco deve essere un oggetto.");
    }else if(kind === "magia"){
      if(data.level !== undefined &&
         V22_SPELL_LEVELS.indexOf(String(data.level)) < 0)
        errors.push("Il livello deve essere «Trucchetto» oppure da 1 a 9.");
      ["school","classes","time","range","duration","components",
       "desc","scaling"].forEach(function(k){
        v22CheckString(errors, data, k, "Il campo «" + k + "»", 2000);
      });
      if(data.formula !== undefined && data.formula !== "" &&
         (typeof data.formula !== "string" ||
          !V22_FORMULA_RE.test(data.formula.replace(/\s+/g, ""))))
        errors.push("La formula deve essere una formula di dadi " +
          "valida (es. 2d6+3).");
      ["conc","ritual"].forEach(function(k){
        if(data[k] !== undefined && typeof data[k] !== "boolean")
          errors.push("Il campo «" + k + "» deve essere vero o falso.");
      });
    }else if(kind === "tabella"){
      v22CheckString(errors, data, "note", "La nota", 300);
      if(!Array.isArray(data.entries) || data.entries.length === 0)
        errors.push("La tabella deve avere almeno una voce (entries).");
      else{
        if(data.entries.length > V22_CAPS.tableEntries)
          errors.push("Troppe voci (massimo " +
            V22_CAPS.tableEntries + ").");
        data.entries.forEach(function(e, i){
          if(!v22IsObj(e)){
            errors.push("La voce n. " + (i + 1) + " non è un oggetto.");
            return;
          }
          v22CheckString(errors, e, "text",
            "Il testo della voce n. " + (i + 1), 300, true);
          if(e.weight !== undefined &&
             (typeof e.weight !== "number" || !isFinite(e.weight) ||
              Math.round(e.weight) !== e.weight ||
              e.weight < 1 || e.weight > V22_CAPS.weightMax))
            errors.push("Il peso della voce n. " + (i + 1) +
              " deve essere un intero da 1 a " + V22_CAPS.weightMax + ".");
        });
      }
    }
    return { errors: errors, warnings: warnings };
  }
  function v22ValidateImport(parsed){
    var out = { ok: false, errors: [], warnings: [], items: [],
                invalid: [] };
    if(!v22IsObj(parsed)){
      out.errors.push("Il file è vuoto o non contiene un oggetto JSON.");
      return out;
    }
    if(parsed.app !== V22_FORMAT_APP){
      out.errors.push("Non è un file homebrew di Braciere: manca " +
        "«app: \"" + V22_FORMAT_APP + "\"». Per una campagna usa " +
        "«Apri…» in Archivio.");
      return out;
    }
    if(typeof parsed.formatVersion !== "number" ||
       !isFinite(parsed.formatVersion)){
      out.errors.push("File homebrew danneggiato: versione del " +
        "formato illeggibile.");
      return out;
    }
    if(parsed.formatVersion > V22_FORMAT_VERSION){
      out.errors.push("Questo file homebrew usa un formato più " +
        "recente (versione " + parsed.formatVersion + "): aggiorna " +
        "Braciere per importarlo.");
      return out;
    }
    if(parsed.formatVersion < 1){
      out.errors.push("File homebrew danneggiato: versione del " +
        "formato non valida.");
      return out;
    }
    if(!Array.isArray(parsed.items)){
      out.errors.push("File homebrew danneggiato: manca la lista " +
        "delle voci (items).");
      return out;
    }
    if(parsed.items.length === 0){
      out.errors.push("Il file homebrew non contiene nessuna voce.");
      return out;
    }
    if(parsed.items.length > V22_CAPS.importItems){
      out.errors.push("Troppe voci nel file: " + parsed.items.length +
        " (massimo " + V22_CAPS.importItems + "). Dividilo in più file.");
      return out;
    }
    Object.keys(parsed).forEach(function(k){
      if(["app","formatVersion","exportedAt","items"].indexOf(k) < 0)
        out.warnings.push("Campo sconosciuto «" + k +
          "» nell'involucro: ignorato.");
    });
    parsed.items.forEach(function(raw, idx){
      var label = "Voce n. " + (idx + 1);
      var errors = [];
      if(!v22IsObj(raw)){
        out.invalid.push({ index: idx, kind: "", name: "",
          errors: [label + ": non è un oggetto."] });
        return;
      }
      Object.keys(raw).forEach(function(k){
        if(["kind","provenance","license","data"].indexOf(k) < 0)
          errors.push(label + ": campo sconosciuto «" + k + "».");
      });
      var kind = raw.kind;
      if(V22_KINDS.indexOf(kind) < 0)
        errors.push(label + ": tipo «" + String(kind) +
          "» sconosciuto (ammessi: " + V22_KINDS.join(", ") + ").");
      if(typeof raw.provenance !== "string" ||
         raw.provenance.trim() === "")
        errors.push(label + ": provenienza mancante: ogni voce " +
          "homebrew deve dichiarare da dove viene.");
      else if(raw.provenance.length > 120)
        errors.push(label + ": provenienza troppo lunga " +
          "(massimo 120 caratteri).");
      if(typeof raw.license !== "string" || raw.license.trim() === "")
        errors.push(label + ": licenza mancante: ogni voce homebrew " +
          "deve dichiarare con che licenza viene condivisa.");
      else if(raw.license.length > 120)
        errors.push(label + ": licenza troppo lunga " +
          "(massimo 120 caratteri).");
      if(!v22IsObj(raw.data))
        errors.push(label + ": mancano i dati (data).");
      var name = v22IsObj(raw.data) ? String(raw.data.name || "") : "";
      if(!errors.length){
        var check = v22ValidateItemData(kind, raw.data);
        check.errors.forEach(function(e){
          errors.push(label + (name ? " «" + name + "»" : "") + ": " + e);
        });
        check.warnings.forEach(function(w){
          out.warnings.push(label + (name ? " «" + name + "»" : "") +
            ": " + w + ".");
        });
      }
      if(errors.length){
        out.invalid.push({ index: idx, kind: String(kind || ""),
                           name: name, errors: errors });
        return;
      }
      /* dati ripuliti in whitelist: niente campi extra, niente id
         importati (ne nasce uno nuovo), niente __proto__ */
      var clean = v22CleanByKind(kind,
        Object.assign({}, raw.data, { id: undefined,
          homebrew: true, provenance: raw.provenance.trim(),
          license: raw.license.trim(), preset: false }), idx);
      delete clean.id;
      if(kind === "tabella"){
        delete clean.history;
        clean.entries.forEach(function(e){ delete e.id; });
      }
      out.items.push({ kind: kind,
        provenance: raw.provenance.trim(),
        license: raw.license.trim(), data: clean });
    });
    out.ok = true;
    return out;
  }
  function v22ParseImportText(text){
    if(typeof text !== "string" || text.trim() === "")
      return { ok: false, items: [], invalid: [], warnings: [],
        errors: ["Il file è vuoto."] };
    if(text.length > V22_CAPS.importBytes)
      return { ok: false, items: [], invalid: [], warnings: [],
        errors: ["Il file è troppo grande (oltre ~2 MB): un file " +
          "homebrew contiene solo testi, controlla di aver scelto " +
          "il file giusto."] };
    var parsed;
    try{ parsed = JSON.parse(text); }
    catch(e){
      return { ok: false, items: [], invalid: [], warnings: [],
        errors: ["Il file non è un JSON leggibile: non sembra un " +
          "file homebrew di Braciere."] };
    }
    return v22ValidateImport(parsed);
  }

  /* ---------- piano import: duplicati e tetti, senza mutare ---------- */
  /* strategy: "salta" (default) | "copia" | "sostituisci".
     Duplicato = stesso tipo + nome normalizzato (minuscole, accenti
     e spazi ignorati), contro l'esistente e dentro il file stesso. */
  function v22PlanImport(items, stateLike, strategy){
    if(["salta","copia","sostituisci"].indexOf(strategy) < 0)
      strategy = "salta";
    var registry = {};   /* kind -> normName -> {source, id, action} */
    var counts = {};     /* kind -> voci presenti + aggiunte pianificate */
    V22_KINDS.forEach(function(kind){
      registry[kind] = {};
      var list = v22ListForKind(stateLike, kind);
      counts[kind] = list.length;
      list.forEach(function(it){
        if(it) registry[kind][v22NormName(it.name)] =
          { source: "existing", id: it.id };
      });
    });
    var actions = [];
    var summary = { add: 0, copy: 0, replace: 0, skipDuplicate: 0,
                    skipCap: 0, byKind: {} };
    V22_KINDS.forEach(function(k){
      summary.byKind[k] = { add: 0, copy: 0, replace: 0,
                            skipDuplicate: 0, skipCap: 0 };
    });
    (items || []).forEach(function(item){
      var kind = item.kind;
      var norm = v22NormName(item.data.name);
      var dup = registry[kind][norm];
      var act = { item: item, kind: kind, name: item.data.name,
                  finalName: item.data.name, targetId: null };
      if(dup && strategy === "salta"){
        act.action = "skip-duplicate";
        summary.skipDuplicate += 1;
        summary.byKind[kind].skipDuplicate += 1;
      }else if(dup && strategy === "sostituisci"){
        act.action = "replace";
        act.targetId = dup.source === "existing" ? dup.id : null;
        act.plannedAction = dup.source === "planned" ? dup.action : null;
        summary.replace += 1;
        summary.byKind[kind].replace += 1;
      }else{
        if(dup && strategy === "copia"){
          var base = item.data.name, n = 1, candidate;
          do{
            n += 1;
            candidate = (base + (n === 2 ? " (copia)"
              : " (copia " + (n - 1) + ")")).slice(0, 80);
          }while(registry[kind][v22NormName(candidate)]);
          act.finalName = candidate;
          act.action = "copy";
        }else{
          act.action = "add";
        }
        if(counts[kind] >= v22CapForKind(kind)){
          act.action = "skip-cap";
          summary.skipCap += 1;
          summary.byKind[kind].skipCap += 1;
        }else{
          counts[kind] += 1;
          if(act.action === "copy"){
            summary.copy += 1;
            summary.byKind[kind].copy += 1;
          }else{
            summary.add += 1;
            summary.byKind[kind].add += 1;
          }
          registry[kind][v22NormName(act.finalName)] =
            { source: "planned", action: act };
        }
      }
      actions.push(act);
    });
    return { strategy: strategy, actions: actions, summary: summary };
  }
  function v22ApplyImport(plan, stateLike, uidFn){
    var newId = typeof uidFn === "function" ? uidFn : v22Uid;
    var report = { added: 0, copied: 0, replaced: 0,
                   skippedDuplicate: 0, skippedCap: 0, names: [] };
    /* prima passata: i «sostituisci» su voci pianificate nello
       stesso file aggiornano l'azione di aggiunta prima che venga
       eseguita (vince l'ultima versione nel file) */
    plan.actions.forEach(function(act){
      if(act.action === "replace" && act.plannedAction){
        act.plannedAction.item = act.item;
        act.plannedAction.name = act.name;
        act.done = true;
        report.replaced += 1;
      }
    });
    plan.actions.forEach(function(act){
      if(act.done) return;
      var list = v22ListForKind(stateLike, act.kind);
      if(act.action === "skip-duplicate"){
        report.skippedDuplicate += 1;
        return;
      }
      if(act.action === "skip-cap"){
        report.skippedCap += 1;
        return;
      }
      var data = v22Clone(act.item.data);
      data.name = act.finalName;
      data.homebrew = true;
      data.provenance = act.item.provenance;
      data.license = act.item.license;
      var clean = v22CleanByKind(act.kind, data, list.length);
      if(act.action === "replace" && act.targetId){
        var idx = -1;
        list.forEach(function(it, i){ if(it.id === act.targetId) idx = i; });
        if(idx >= 0){
          clean.id = act.targetId; /* id stabile: pedine e incontri
                                      collegati restano collegati */
          list[idx] = clean;
          report.replaced += 1;
          report.names.push(clean.name);
          return;
        }
        /* bersaglio sparito tra anteprima e conferma: diventa aggiunta */
      }
      if(list.length >= v22CapForKind(act.kind)){
        report.skippedCap += 1;
        return;
      }
      clean.id = newId();
      list.push(clean);
      if(act.action === "copy") report.copied += 1;
      else report.added += 1;
      report.names.push(clean.name);
    });
    return report;
  }

  /* ---------- tiro pesato ---------- */
  /* Intero uniforme in [0, n) da crypto.getRandomValues con
     rejection sampling: nessun bias da modulo. */
  function v22CryptoRandInt(n){
    n = Math.floor(n);
    if(!(n > 0)) throw new Error("Intervallo di estrazione non valido.");
    var cryptoObj = G.crypto ||
      (typeof require === "function" ? require("crypto").webcrypto : null);
    if(!cryptoObj || typeof cryptoObj.getRandomValues !== "function")
      throw new Error("Generatore casuale sicuro non disponibile " +
        "su questo dispositivo.");
    var limit = Math.floor(4294967296 / n) * n;
    var buf = new Uint32Array(1);
    var x;
    do{
      cryptoObj.getRandomValues(buf);
      x = buf[0];
    }while(x >= limit);
    return x % n;
  }
  function v22TableTotal(entries){
    return (entries || []).reduce(function(sum, e){
      return sum + v22Clamp(Math.round(v22Num(e && e.weight, 1)),
        1, V22_CAPS.weightMax);
    }, 0);
  }
  /* roll: intero 1..totale. Ritorna {entry, index} o null. */
  function v22PickWeighted(entries, roll){
    var list = (entries || []).filter(function(e){
      return e && String(e.text || "").trim() !== "";
    });
    var total = v22TableTotal(list);
    if(!list.length || !(roll >= 1) || roll > total) return null;
    var acc = 0;
    for(var i = 0; i < list.length; i++){
      acc += v22Clamp(Math.round(v22Num(list[i].weight, 1)),
        1, V22_CAPS.weightMax);
      if(roll <= acc) return { entry: list[i], index: i, total: total };
    }
    return null;
  }
  /* Tira sulla tabella, registra in history (ultimi 10) e ritorna
     il risultato. randInt iniettabile per i test. */
  function v22RollTable(table, randInt){
    if(!table || !Array.isArray(table.entries) || !table.entries.length)
      throw new Error("La tabella è vuota: aggiungi almeno una voce.");
    var total = v22TableTotal(table.entries);
    var pick = typeof randInt === "function" ? randInt : v22CryptoRandInt;
    var roll = pick(total) + 1;
    var found = v22PickWeighted(table.entries, roll);
    if(!found) throw new Error("Tiro non riuscito: riprova.");
    var result = { text: found.entry.text, weight: found.entry.weight,
                   roll: roll, total: total, at: Date.now() };
    if(!Array.isArray(table.history)) table.history = [];
    table.history.unshift(result);
    table.history = table.history.slice(0, V22_CAPS.tableHistory);
    return result;
  }

  /* ================= UI (solo browser, mai vista giocatori) ====== */
  function v22EnsureState(){
    var st = v22State();
    if(!st) return null;
    /* sanitizeState (core) gira prima di questo modulo e si limita
       a far passare tables/homebrewSpells con un tetto: la pulizia
       vera avviene qui, a ogni render (idempotente, id e cronologia
       conservati). tables non-array = campagna pre-2.2 o nuova:
       si seminano le preimpostate; tables=[] = l'utente le ha
       cancellate tutte e non vanno riseminate. */
    st.tables = Array.isArray(st.tables)
      ? v22SanitizeTables(st.tables) : v22PresetTables();
    st.homebrewSpells = v22SanitizeHomebrewSpells(st.homebrewSpells);
    if(!Array.isArray(st.monsters)) st.monsters = [];
    if(!Array.isArray(st.npcs)) st.npcs = [];
    return st;
  }
  function v22El(sel){ return document.querySelector(sel); }
  function v22Confirm(title, text, okLabel){
    if(typeof G.confirmDialog === "function")
      return G.confirmDialog(title, text, okLabel);
    return Promise.resolve(true);
  }
  function v22RefreshApp(){
    if(typeof G.renderMonsterEditor === "function") G.renderMonsterEditor();
    if(typeof G.__braciereRenderMyCollection === "function")
      G.__braciereRenderMyCollection();
    if(typeof G.__braciereRenderNpcs === "function")
      G.__braciereRenderNpcs();
    if(typeof G.__braciereRenderCharSpells === "function")
      G.__braciereRenderCharSpells();
  }

  var v22PendingImport = null; /* {fileName, result} dopo l'anteprima */
  var v22EditingTableId = null;

  function v22InjectCards(){
    if(!v22El("#v22HomebrewCard")){
      var srd = v22El("#srdCard");
      if(srd){
        var card = document.createElement("div");
        card.className = "arch-card v22-card";
        card.id = "v22HomebrewCard";
        card.innerHTML =
          "<h3>Homebrew: importa ed esporta</h3>" +
          "<p>Mostri, NPC, magie personalizzate e tabelle tue in un " +
          "file JSON separato dalla campagna, con <b>provenienza e " +
          "licenza dichiarate per ogni voce</b>. Le voci importate " +
          "sono marcate <b>Homebrew</b> e restano distinte dai " +
          "cataloghi SRD: le magie homebrew vivono in una sezione " +
          "propria sotto il compendio, mai mescolate alle magie SRD. " +
          "Braciere mostra provenienza e licenza, non le verifica: " +
          "condividi solo materiale che hai il diritto di condividere.</p>" +
          '<div class="v22-grid">' +
            '<label class="v22-field">Provenienza (per le voci senza una propria)' +
              '<input type="text" id="v22ExportProv" maxlength="120" ' +
              'value="Creazione mia" autocomplete="off"></label>' +
            '<label class="v22-field">Licenza' +
              '<input type="text" id="v22ExportLic" maxlength="120" ' +
              'value="Uso personale" autocomplete="off"></label>' +
          "</div>" +
          '<div class="v22-kinds" role="group" aria-label="Cosa esportare">' +
            V22_KINDS.map(function(k){
              return '<label><input type="checkbox" data-v22-export-kind="' +
                k + '" checked> ' + V22_KIND_LABEL[k] +
                ' (<span data-v22-count="' + k + '">0</span>)</label>';
            }).join("") +
          "</div>" +
          '<p class="dice-hint">L\'export dei mostri include tutta la ' +
          "raccolta personale: se contiene ancora i mostri iniziali di " +
          "Braciere o copie dal bestiario SRD, la loro provenienza " +
          "resta quella dell'app/SRD (CC-BY), non la tua. " +
          "Gli NPC esportati includono anche segreti e note del DM: " +
          "controlla prima di mandare il file a qualcuno. Le tabelle " +
          "preimpostate di Braciere non vengono esportate.</p>" +
          '<div class="arch-actions">' +
            '<button type="button" class="btn primary" id="v22ExportBtn">' +
            "Esporta homebrew (.json)</button>" +
            '<button type="button" class="btn" id="v22ImportBtn">' +
            "Importa homebrew…</button>" +
            '<input type="file" id="v22ImportFile" ' +
            'accept=".json,application/json" hidden ' +
            'aria-label="Scegli un file homebrew JSON">' +
          "</div>" +
          '<label class="v22-field v22-strategy">Se una voce esiste già ' +
            "(stesso tipo e nome)" +
            '<select id="v22DupStrategy">' +
              '<option value="salta">Salta i duplicati</option>' +
              '<option value="copia">Importa come copia rinominata</option>' +
              '<option value="sostituisci">Sostituisci la voce esistente</option>' +
            "</select></label>" +
          '<div class="v22-preview" id="v22ImportPreview" hidden ' +
            'aria-live="polite"></div>' +
          '<div class="arch-actions">' +
            '<button type="button" class="btn primary" ' +
            'id="v22ImportConfirm" hidden>Importa le voci in anteprima</button>' +
            '<button type="button" class="btn" id="v22ImportCancel" ' +
            "hidden>Annulla import</button>" +
          "</div>" +
          '<details class="v22-spell-form"><summary>Crea una magia ' +
          "homebrew</summary>" +
            '<div class="v22-grid">' +
              '<label class="v22-field">Nome*' +
                '<input type="text" id="v22SpellName" maxlength="80" ' +
                'autocomplete="off" placeholder="Es. Dardo di brace viva"></label>' +
              '<label class="v22-field">Livello' +
                '<select id="v22SpellLevel">' +
                V22_SPELL_LEVELS.map(function(l){
                  return '<option value="' + l + '">' +
                    (l === "Trucchetto" ? "Trucchetto" : "Livello " + l) +
                    "</option>";
                }).join("") + "</select></label>" +
              '<label class="v22-field">Scuola' +
                '<input type="text" id="v22SpellSchool" maxlength="40" ' +
                'autocomplete="off" placeholder="Es. Evocazione"></label>' +
              '<label class="v22-field">Formula (facoltativa)' +
                '<input type="text" id="v22SpellFormula" maxlength="30" ' +
                'autocomplete="off" placeholder="Es. 2d6+3"></label>' +
            "</div>" +
            '<label class="v22-field">Descrizione' +
              '<textarea id="v22SpellDesc" maxlength="2000" rows="3" ' +
              'placeholder="Effetto scritto da te, con parole tue."></textarea></label>' +
            '<div class="arch-actions">' +
              '<button type="button" class="btn primary" ' +
              'id="v22SpellAddBtn">Aggiungi magia homebrew</button>' +
            "</div>" +
          "</details>" +
          "<h4 class=\"v22-sub\">La tua raccolta homebrew</h4>" +
          '<div id="v22HomebrewList"></div>';
        srd.parentNode.insertBefore(card, srd);
        v22BindHomebrewCard();
      }
    }
    if(!v22El("#v22TablesCard")){
      var genBtn = v22El("#genGoBtn");
      var genCard = genBtn && genBtn.closest
        ? genBtn.closest(".section-card") : null;
      if(genCard && genCard.parentNode){
        var tcard = document.createElement("div");
        tcard.className = "section-card v22-card";
        tcard.id = "v22TablesCard";
        tcard.setAttribute("aria-label", "Tabelle casuali pesate");
        tcard.innerHTML =
          '<h3 class="section-title" style="margin-top:0">Tabelle ' +
          'casuali pesate <span class="hint">solo per il DM: mai nella ' +
          "vista giocatori</span></h3>" +
          '<p class="dice-hint">Ogni voce ha un peso: peso 3 esce ' +
          "tre volte più spesso di peso 1. Il tiro usa il generatore " +
          "casuale sicuro del dispositivo. Le tabelle viaggiano con " +
          "la campagna e si esportano con l'homebrew in Archivio.</p>" +
          '<div class="arch-actions">' +
            '<button type="button" class="btn primary" id="v22TableNewBtn">' +
            "Nuova tabella</button>" +
            '<button type="button" class="btn" id="v22PresetRestoreBtn">' +
            "Ripristina preimpostate</button>" +
          "</div>" +
          '<div class="v22-editor" id="v22TableEditor" hidden>' +
            '<label class="v22-field">Nome tabella*' +
              '<input type="text" id="v22TableName" maxlength="80" ' +
              'autocomplete="off" placeholder="Es. Incontri nella palude"></label>' +
            '<label class="v22-field">Nota (facoltativa)' +
              '<input type="text" id="v22TableNote" maxlength="300" ' +
              'autocomplete="off"></label>' +
            '<div id="v22TableRows"></div>' +
            '<div class="arch-actions">' +
              '<button type="button" class="btn small" id="v22RowAddBtn">' +
              "Aggiungi voce</button>" +
              '<button type="button" class="btn primary" id="v22TableSaveBtn">' +
              "Salva tabella</button>" +
              '<button type="button" class="btn" id="v22TableCancelBtn">' +
              "Annulla</button>" +
            "</div>" +
          "</div>" +
          '<div class="v22-roll-result" id="v22RollResult" ' +
            'aria-live="polite" hidden></div>' +
          '<div id="v22TableList"></div>';
        genCard.parentNode.insertBefore(tcard, genCard.nextSibling);
        v22BindTablesCard();
      }
    }
    if(!v22El("#v22SpellSection")){
      var spellList = v22El("#spellList");
      if(spellList && spellList.parentNode){
        var sec = document.createElement("div");
        sec.id = "v22SpellSection";
        sec.className = "v22-card";
        sec.innerHTML =
          '<h3 class="section-title">Magie homebrew ' +
          '<span class="hint">create o importate da te: non fanno ' +
          "parte del compendio SRD qui sopra</span></h3>" +
          '<div id="v22SpellList"></div>';
        spellList.parentNode.insertBefore(sec, spellList.nextSibling);
        sec.addEventListener("click", v22SpellListClick);
      }
    }
  }

  function v22RenderHomebrewCard(){
    var st = v22EnsureState();
    if(!st || !v22El("#v22HomebrewCard")) return;
    var counts = v22ExportCounts(st);
    V22_KINDS.forEach(function(k){
      var el = v22El('[data-v22-count="' + k + '"]');
      if(el) el.textContent = counts[k];
    });
    var rows = [];
    (st.monsters || []).filter(function(m){ return m.homebrew; })
      .forEach(function(m){
        rows.push({ kind: "Mostro", item: m });
      });
    (st.npcs || []).filter(function(n){ return n.homebrew; })
      .forEach(function(n){ rows.push({ kind: "NPC", item: n }); });
    (st.homebrewSpells || []).forEach(function(s){
      rows.push({ kind: "Magia", item: s, deletable: true });
    });
    (st.tables || []).filter(function(t){ return t.homebrew; })
      .forEach(function(t){ rows.push({ kind: "Tabella", item: t }); });
    var box = v22El("#v22HomebrewList");
    box.innerHTML = rows.length ? rows.map(function(r){
      return '<div class="v22-item">' +
        '<span class="kind-badge">' + r.kind + "</span>" +
        '<span class="v22-item-name">' + v22Esc(r.item.name) + "</span>" +
        v22BadgeHtml(r.item) +
        (r.deletable
          ? '<button type="button" class="btn small danger" ' +
            'data-v22-spell-del="' + v22Esc(r.item.id) +
            '">Elimina</button>' : "") +
        "</div>";
    }).join("")
      : '<p class="dice-hint">Nessuna voce homebrew marcata: crea una ' +
        "magia qui sopra, importa un file, o esporta la tua raccolta " +
        "per condividerla.</p>";
  }

  function v22RenderHomebrewSpells(){
    var st = v22EnsureState();
    var box = v22El("#v22SpellList");
    if(!st || !box) return;
    var spells = st.homebrewSpells || [];
    box.innerHTML = spells.length ? spells.map(function(s){
      var meta = [s.classes, s.time && "Tempo: " + s.time,
        s.range && "Gittata: " + s.range,
        s.duration && "Durata: " + s.duration,
        s.components && "Componenti: " + s.components]
        .filter(Boolean).join(" · ");
      return '<article class="spell-card v22-spell-card"><h4>' +
        v22Esc(s.name) + " <small>" +
        (s.level === "Trucchetto" ? "Trucchetto" : "Livello " + s.level) +
        (s.school ? " · " + v22Esc(s.school) : "") + "</small></h4>" +
        '<div class="v22-badges">' + v22BadgeHtml(s) + "</div>" +
        (meta ? '<div class="spell-meta">' + v22Esc(meta) + "</div>" : "") +
        (s.desc ? '<p class="spell-desc">' + v22Esc(s.desc) + "</p>" : "") +
        '<div class="row">' +
        (s.formula
          ? '<button type="button" class="btn small primary" ' +
            'data-v22-spell-roll="' + v22Esc(s.id) + '">Tira ' +
            v22Esc(s.formula) + "</button>" : "") +
        '<button type="button" class="btn small" ' +
          'data-v22-spell-assign="' + v22Esc(s.id) +
          '">Alla scheda</button>' +
        '<button type="button" class="btn small danger" ' +
          'data-v22-spell-del="' + v22Esc(s.id) + '">Elimina</button>' +
        "</div></article>";
    }).join("")
      : '<p class="dice-hint">Nessuna magia homebrew: creala o ' +
        "importala dalla card Homebrew in Archivio.</p>";
  }
  function v22SpellListClick(e){
    var st = v22EnsureState();
    if(!st) return;
    var btn = e.target.closest &&
      e.target.closest("[data-v22-spell-roll],[data-v22-spell-assign]," +
        "[data-v22-spell-del]");
    if(!btn) return;
    var id = btn.getAttribute("data-v22-spell-roll") ||
      btn.getAttribute("data-v22-spell-assign") ||
      btn.getAttribute("data-v22-spell-del");
    var spell = (st.homebrewSpells || []).filter(function(s){
      return s.id === id;
    })[0];
    if(!spell) return;
    if(btn.hasAttribute("data-v22-spell-roll")){
      if(typeof G.doRoll === "function")
        G.doRoll(spell.formula, spell.name, { name: spell.name });
    }else if(btn.hasAttribute("data-v22-spell-assign")){
      var c = typeof G.selected === "function" ? G.selected() : null;
      if(!c){ v22Toast("Nessun personaggio selezionato.", true); return; }
      if(!Array.isArray(c.spells)) c.spells = [];
      var already = c.spells.some(function(sp){
        return v22NormName(sp.name) === v22NormName(spell.name);
      });
      if(already){
        v22Toast("«" + spell.name + "» è già tra le magie di " +
          c.name + ".");
        return;
      }
      if(c.spells.length >= 80){
        v22Toast("La scheda di " + c.name + " ha già 80 magie: " +
          "togline qualcuna prima.", true);
        return;
      }
      c.spells.push({ name: spell.name, level: spell.level,
        prepared: true, formula: spell.formula || "",
        note: "Homebrew — " + (spell.provenance || "") });
      v22Save(); v22RefreshApp();
      v22Toast("«" + spell.name + "» aggiunta alle magie di " +
        c.name + ".");
    }else{
      v22DeleteSpell(spell);
    }
  }
  function v22DeleteSpell(spell){
    v22Confirm("Eliminare «" + spell.name + "»?",
      "La magia homebrew verrà rimossa. Le copie già aggiunte alle " +
      "schede personaggio restano.", "Elimina").then(function(ok){
      if(!ok) return;
      var st = v22EnsureState();
      st.homebrewSpells = st.homebrewSpells.filter(function(s){
        return s.id !== spell.id;
      });
      v22Save(); v22RenderAll();
      v22Toast("«" + spell.name + "» eliminata.");
    });
  }

  function v22RenderTables(){
    var st = v22EnsureState();
    var box = v22El("#v22TableList");
    if(!st || !box) return;
    var tables = st.tables || [];
    box.innerHTML = tables.length ? tables.map(function(t){
      var total = v22TableTotal(t.entries);
      var last = (t.history || [])[0];
      var badge = t.preset
        ? v22BadgeHtml(t)
        : (t.homebrew ? v22BadgeHtml(t)
          : '<span class="v22-badge v22-badge-mine">Mia</span>');
      return '<article class="v22-table" data-v22-table="' +
        v22Esc(t.id) + '">' +
        '<div class="v22-table-head"><b>' + v22Esc(t.name) + "</b>" +
        badge +
        '<span class="v22-table-meta">' + t.entries.length +
        " voci · peso totale " + total + "</span></div>" +
        (t.note ? '<p class="dice-hint">' + v22Esc(t.note) + "</p>" : "") +
        (last
          ? '<p class="v22-last-roll">Ultimo tiro: <b>' +
            v22Esc(last.text) + "</b> <small>(" + last.roll + "/" +
            last.total + ")</small></p>" : "") +
        '<div class="arch-actions">' +
          '<button type="button" class="btn small primary" ' +
            'data-v22-roll="' + v22Esc(t.id) + '">Tira</button>' +
          '<button type="button" class="btn small" data-v22-edit="' +
            v22Esc(t.id) + '">Modifica</button>' +
          '<button type="button" class="btn small" data-v22-dup="' +
            v22Esc(t.id) + '">Duplica</button>' +
          '<button type="button" class="btn small danger" ' +
            'data-v22-del="' + v22Esc(t.id) + '">Elimina</button>' +
        "</div>" +
        "<details><summary>Voci e pesi</summary><ul class=\"v22-entries\">" +
        t.entries.map(function(e){
          var pct = total
            ? (e.weight / total * 100).toFixed(1).replace(".", ",")
            : "0";
          return "<li><span>" + v22Esc(e.text) + "</span><small>peso " +
            e.weight + " · " + pct + "%</small></li>";
        }).join("") + "</ul>" +
        ((t.history || []).length > 1
          ? '<p class="dice-hint">Tiri recenti: ' +
            t.history.slice(1).map(function(h){
              return v22Esc(h.text);
            }).join(" · ") + "</p>" : "") +
        "</details></article>";
    }).join("")
      : '<p class="dice-hint">Nessuna tabella: creane una o ' +
        "ripristina le preimpostate.</p>";
  }
  function v22RenderAll(){
    v22RenderHomebrewCard();
    v22RenderHomebrewSpells();
    v22RenderTables();
  }

  /* ---------- binding: card homebrew ---------- */
  function v22BindHomebrewCard(){
    var card = v22El("#v22HomebrewCard");
    if(!card || card.dataset.v22Bound) return;
    card.dataset.v22Bound = "1";
    v22El("#v22ExportBtn").addEventListener("click", function(){
      var st = v22EnsureState();
      var prov = v22El("#v22ExportProv").value.trim();
      var lic = v22El("#v22ExportLic").value.trim();
      if(!prov || !lic){
        v22Toast("Dichiara provenienza e licenza prima di " +
          "esportare: viaggiano con ogni voce.", true);
        return;
      }
      var kinds = Array.prototype.slice
        .call(card.querySelectorAll("[data-v22-export-kind]:checked"))
        .map(function(el){ return el.getAttribute("data-v22-export-kind"); });
      if(!kinds.length){
        v22Toast("Scegli almeno un tipo da esportare.", true);
        return;
      }
      var out = v22BuildExport(st,
        { kinds: kinds, provenance: prov, license: lic });
      if(!out.items.length){
        v22Toast("Niente da esportare con questa scelta.", true);
        return;
      }
      if(typeof G.exportJSON === "function"){
        G.exportJSON(out, "braciere-homebrew.json");
      }else{
        var blob = new Blob([JSON.stringify(out, null, 2)],
          { type: "application/json" });
        var a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = "braciere-homebrew.json";
        document.body.appendChild(a); a.click();
        setTimeout(function(){
          URL.revokeObjectURL(a.href); a.remove();
        }, 400);
      }
      v22Toast("Homebrew esportato: " + out.items.length +
        (out.items.length === 1 ? " voce." : " voci."));
    });
    var fileInput = v22El("#v22ImportFile");
    v22El("#v22ImportBtn").addEventListener("click", function(){
      fileInput.click();
    });
    fileInput.addEventListener("change", function(){
      var file = fileInput.files && fileInput.files[0];
      fileInput.value = "";
      if(!file) return;
      if(file.size > V22_CAPS.importBytes){
        v22ShowImportError("Il file è troppo grande (oltre ~2 MB): " +
          "un file homebrew contiene solo testi, controlla di aver " +
          "scelto il file giusto.");
        return;
      }
      var done = function(text){
        var result = v22ParseImportText(text);
        if(!result.ok){
          v22ShowImportError(result.errors.join(" "));
          return;
        }
        v22PendingImport = { fileName: file.name, result: result };
        v22RenderImportPreview();
      };
      if(typeof file.text === "function"){
        file.text().then(done).catch(function(){
          v22ShowImportError("Non riesco a leggere il file: riprova.");
        });
      }else{
        var reader = new FileReader();
        reader.onload = function(){ done(String(reader.result || "")); };
        reader.onerror = function(){
          v22ShowImportError("Non riesco a leggere il file: riprova.");
        };
        reader.readAsText(file);
      }
    });
    v22El("#v22DupStrategy").addEventListener("change", function(){
      if(v22PendingImport) v22RenderImportPreview();
    });
    v22El("#v22ImportCancel").addEventListener("click", function(){
      v22PendingImport = null;
      v22El("#v22ImportPreview").hidden = true;
      v22El("#v22ImportConfirm").hidden = true;
      v22El("#v22ImportCancel").hidden = true;
    });
    v22El("#v22ImportConfirm").addEventListener("click", function(){
      if(!v22PendingImport) return;
      var st = v22EnsureState();
      var strategy = v22El("#v22DupStrategy").value;
      var plan = v22PlanImport(v22PendingImport.result.items, st, strategy);
      var report = v22ApplyImport(plan, st);
      v22PendingImport = null;
      v22El("#v22ImportPreview").hidden = true;
      v22El("#v22ImportConfirm").hidden = true;
      v22El("#v22ImportCancel").hidden = true;
      v22Save(); v22RenderAll(); v22RefreshApp();
      var parts = [];
      if(report.added) parts.push(report.added + " aggiunte");
      if(report.copied) parts.push(report.copied + " come copie");
      if(report.replaced) parts.push(report.replaced + " sostituite");
      if(report.skippedDuplicate)
        parts.push(report.skippedDuplicate + " duplicati saltati");
      if(report.skippedCap)
        parts.push(report.skippedCap + " oltre il limite, saltate");
      var msg = "Import homebrew completato: " +
        (parts.length ? parts.join(", ") : "nessuna voce importata") + ".";
      v22Toast(msg);
      if(typeof G.setArchStatus === "function") G.setArchStatus(msg);
    });
    v22El("#v22SpellAddBtn").addEventListener("click", function(){
      var st = v22EnsureState();
      var name = v22El("#v22SpellName").value.trim();
      var formula = v22El("#v22SpellFormula").value.trim();
      if(!name){
        v22Toast("Dai un nome alla magia homebrew.", true);
        return;
      }
      if(formula && !V22_FORMULA_RE.test(formula.replace(/\s+/g, ""))){
        v22Toast("Formula non valida: usa ad esempio 2d6+3, " +
          "oppure lasciala vuota.", true);
        return;
      }
      if(typeof G.capReached === "function" &&
         G.capReached(st.homebrewSpells, V22_CAPS.spells,
           "magie homebrew")) return;
      if(st.homebrewSpells.length >= V22_CAPS.spells){
        v22Toast("Limite raggiunto: al massimo " + V22_CAPS.spells +
          " magie homebrew.", true);
        return;
      }
      var spell = v22SanitizeSpell({
        name: name,
        level: v22El("#v22SpellLevel").value,
        school: v22El("#v22SpellSchool").value.trim(),
        formula: formula,
        desc: v22El("#v22SpellDesc").value.trim(),
        provenance: v22El("#v22ExportProv").value.trim() ||
          "Creazione mia",
        license: v22El("#v22ExportLic").value.trim() || "Uso personale"
      });
      st.homebrewSpells.push(spell);
      v22El("#v22SpellName").value = "";
      v22El("#v22SpellFormula").value = "";
      v22El("#v22SpellDesc").value = "";
      v22Save(); v22RenderAll();
      v22Toast("Magia homebrew «" + spell.name + "» aggiunta: la " +
        "trovi sotto il compendio, nella sezione Magie homebrew.");
    });
    card.addEventListener("click", function(e){
      var del = e.target.closest &&
        e.target.closest("[data-v22-spell-del]");
      if(!del) return;
      var st = v22EnsureState();
      var spell = (st.homebrewSpells || []).filter(function(s){
        return s.id === del.getAttribute("data-v22-spell-del");
      })[0];
      if(spell) v22DeleteSpell(spell);
    });
  }
  function v22ShowImportError(msg){
    v22PendingImport = null;
    var box = v22El("#v22ImportPreview");
    box.hidden = false;
    box.innerHTML = '<p class="v22-preview-err">' + v22Esc(msg) + "</p>";
    v22El("#v22ImportConfirm").hidden = true;
    v22El("#v22ImportCancel").hidden = false;
    v22Toast(msg, true);
  }
  function v22RenderImportPreview(){
    var st = v22EnsureState();
    var box = v22El("#v22ImportPreview");
    var result = v22PendingImport.result;
    var strategy = v22El("#v22DupStrategy").value;
    var plan = v22PlanImport(result.items, st, strategy);
    var s = plan.summary;
    var byKind = V22_KINDS.filter(function(k){
      var b = s.byKind[k];
      return b.add + b.copy + b.replace + b.skipDuplicate +
        b.skipCap > 0;
    }).map(function(k){
      var b = s.byKind[k];
      var bits = [];
      if(b.add) bits.push(b.add + " nuove");
      if(b.copy) bits.push(b.copy + " come copie");
      if(b.replace) bits.push(b.replace + " sostituiscono");
      if(b.skipDuplicate) bits.push(b.skipDuplicate + " duplicati saltati");
      if(b.skipCap) bits.push(b.skipCap + " oltre il limite");
      return "<li><b>" + V22_KIND_LABEL[k] + ":</b> " +
        bits.join(", ") + "</li>";
    }).join("");
    var importable = s.add + s.copy + s.replace;
    box.hidden = false;
    box.innerHTML =
      "<p><b>Anteprima import</b> da «" +
      v22Esc(v22PendingImport.fileName) + "»: " + result.items.length +
      " voci valide" +
      (result.invalid.length
        ? ", " + result.invalid.length + " rifiutate" : "") +
      ". Niente è stato ancora importato.</p>" +
      (byKind ? "<ul>" + byKind + "</ul>" : "") +
      (result.invalid.length
        ? '<p class="v22-preview-err">Voci rifiutate:</p><ul>' +
          result.invalid.slice(0, 20).map(function(inv){
            return "<li>" + v22Esc(inv.errors.join(" ")) + "</li>";
          }).join("") +
          (result.invalid.length > 20
            ? "<li>…e altre " + (result.invalid.length - 20) + ".</li>"
            : "") + "</ul>" : "") +
      (result.warnings.length
        ? '<p class="dice-hint">Avvisi: ' +
          v22Esc(result.warnings.slice(0, 10).join(" ")) + "</p>" : "") +
      (importable === 0
        ? '<p class="v22-preview-err">Con questa scelta non verrebbe ' +
          "importata nessuna voce: prova un'altra gestione dei " +
          "duplicati.</p>" : "");
    v22El("#v22ImportConfirm").hidden = importable === 0;
    v22El("#v22ImportCancel").hidden = false;
  }

  /* ---------- binding: card tabelle ---------- */
  function v22TableRowHtml(text, weight){
    return '<div class="v22-row">' +
      '<input type="text" class="v22-row-text" maxlength="300" ' +
        'autocomplete="off" placeholder="Testo della voce" value="' +
        v22Esc(text || "") + '" aria-label="Testo della voce">' +
      '<label class="v22-row-weight">peso ' +
        '<input type="number" class="v22-row-weight-input" min="1" ' +
        'max="' + V22_CAPS.weightMax + '" step="1" value="' +
        (weight || 1) + '" aria-label="Peso della voce"></label>' +
      '<button type="button" class="btn small danger" ' +
        'data-v22-row-del aria-label="Togli questa voce">Togli</button>' +
      "</div>";
  }
  function v22OpenTableEditor(table){
    v22EditingTableId = table ? table.id : null;
    v22El("#v22TableName").value = table ? table.name : "";
    v22El("#v22TableNote").value = table ? (table.note || "") : "";
    var rows = table && table.entries.length
      ? table.entries.map(function(e){
          return v22TableRowHtml(e.text, e.weight);
        }).join("")
      : v22TableRowHtml("", 1) + v22TableRowHtml("", 1) +
        v22TableRowHtml("", 1);
    v22El("#v22TableRows").innerHTML = rows;
    v22El("#v22TableEditor").hidden = false;
    v22El("#v22TableName").focus();
  }
  function v22BindTablesCard(){
    var card = v22El("#v22TablesCard");
    if(!card || card.dataset.v22Bound) return;
    card.dataset.v22Bound = "1";
    v22El("#v22TableNewBtn").addEventListener("click", function(){
      var st = v22EnsureState();
      if(typeof G.capReached === "function" &&
         G.capReached(st.tables, V22_CAPS.tables, "tabelle")) return;
      if(st.tables.length >= V22_CAPS.tables){
        v22Toast("Limite raggiunto: al massimo " + V22_CAPS.tables +
          " tabelle.", true);
        return;
      }
      v22OpenTableEditor(null);
    });
    v22El("#v22PresetRestoreBtn").addEventListener("click", function(){
      var st = v22EnsureState();
      var existing = {};
      st.tables.forEach(function(t){ existing[v22NormName(t.name)] = true; });
      var added = 0;
      v22PresetTables().forEach(function(p){
        if(existing[v22NormName(p.name)]) return;
        if(st.tables.length >= V22_CAPS.tables) return;
        st.tables.push(p);
        added += 1;
      });
      v22Save(); v22RenderTables();
      v22Toast(added
        ? "Tabelle preimpostate ripristinate: " + added + "."
        : "Le tabelle preimpostate ci sono già tutte.");
    });
    v22El("#v22RowAddBtn").addEventListener("click", function(){
      var rows = v22El("#v22TableRows");
      if(rows.children.length >= V22_CAPS.tableEntries){
        v22Toast("Massimo " + V22_CAPS.tableEntries +
          " voci per tabella.", true);
        return;
      }
      rows.insertAdjacentHTML("beforeend", v22TableRowHtml("", 1));
      var inputs = rows.querySelectorAll(".v22-row-text");
      inputs[inputs.length - 1].focus();
    });
    v22El("#v22TableRows").addEventListener("click", function(e){
      var del = e.target.closest && e.target.closest("[data-v22-row-del]");
      if(!del) return;
      var row = del.closest(".v22-row");
      if(row) row.remove();
    });
    v22El("#v22TableCancelBtn").addEventListener("click", function(){
      v22EditingTableId = null;
      v22El("#v22TableEditor").hidden = true;
    });
    v22El("#v22TableSaveBtn").addEventListener("click", function(){
      var st = v22EnsureState();
      var name = v22El("#v22TableName").value.trim();
      if(!name){
        v22Toast("Dai un nome alla tabella.", true);
        return;
      }
      var entries = [];
      var badWeight = false;
      Array.prototype.forEach.call(
        v22El("#v22TableRows").querySelectorAll(".v22-row"),
        function(row){
          var text = row.querySelector(".v22-row-text").value.trim();
          var wRaw = row.querySelector(".v22-row-weight-input").value;
          var w = parseInt(wRaw, 10);
          if(!text) return;
          if(!isFinite(w) || w < 1 || w > V22_CAPS.weightMax)
            badWeight = true;
          entries.push({ text: text, weight: w });
        });
      if(badWeight){
        v22Toast("Ogni peso deve essere un intero da 1 a " +
          V22_CAPS.weightMax + ".", true);
        return;
      }
      if(!entries.length){
        v22Toast("La tabella deve avere almeno una voce con testo.",
          true);
        return;
      }
      var existing = v22EditingTableId
        ? st.tables.filter(function(t){
            return t.id === v22EditingTableId;
          })[0] : null;
      var clean = v22SanitizeTable({
        id: existing ? existing.id : v22Uid(),
        name: name,
        note: v22El("#v22TableNote").value.trim(),
        entries: entries,
        history: existing ? existing.history : [],
        preset: false,
        homebrew: existing ? existing.homebrew === true : false,
        provenance: existing && existing.preset
          ? "Modificata da una tabella preimpostata di Braciere"
          : (existing ? existing.provenance : "Creazione mia"),
        license: existing ? existing.license : "Uso personale"
      });
      if(existing){
        st.tables[st.tables.indexOf(existing)] = clean;
      }else{
        if(st.tables.length >= V22_CAPS.tables){
          v22Toast("Limite raggiunto: al massimo " + V22_CAPS.tables +
            " tabelle.", true);
          return;
        }
        st.tables.push(clean);
      }
      v22EditingTableId = null;
      v22El("#v22TableEditor").hidden = true;
      v22Save(); v22RenderAll();
      v22Toast("Tabella «" + clean.name + "» salvata.");
    });
    v22El("#v22TableList").addEventListener("click", function(e){
      var btn = e.target.closest &&
        e.target.closest("[data-v22-roll],[data-v22-edit]," +
          "[data-v22-dup],[data-v22-del]");
      if(!btn) return;
      var st = v22EnsureState();
      var id = btn.getAttribute("data-v22-roll") ||
        btn.getAttribute("data-v22-edit") ||
        btn.getAttribute("data-v22-dup") ||
        btn.getAttribute("data-v22-del");
      var table = st.tables.filter(function(t){ return t.id === id; })[0];
      if(!table) return;
      if(btn.hasAttribute("data-v22-roll")){
        try{
          var res = v22RollTable(table);
          var box = v22El("#v22RollResult");
          box.hidden = false;
          box.innerHTML = "<b>" + v22Esc(table.name) + ":</b> " +
            v22Esc(res.text) + " <small>(" + res.roll + "/" +
            res.total + ")</small>";
          v22Save(); v22RenderTables();
        }catch(err){
          v22Toast(err.message, true);
        }
      }else if(btn.hasAttribute("data-v22-edit")){
        v22OpenTableEditor(table);
        v22El("#v22TableEditor").scrollIntoView(
          { behavior: "smooth", block: "start" });
      }else if(btn.hasAttribute("data-v22-dup")){
        if(typeof G.capReached === "function" &&
           G.capReached(st.tables, V22_CAPS.tables, "tabelle")) return;
        if(st.tables.length >= V22_CAPS.tables){
          v22Toast("Limite raggiunto: al massimo " + V22_CAPS.tables +
            " tabelle.", true);
          return;
        }
        var copy = v22SanitizeTable(Object.assign(v22Clone(table), {
          id: v22Uid(),
          name: (table.name + " (copia)").slice(0, 80),
          preset: false, history: [],
          provenance: table.preset
            ? "Copiata da una tabella preimpostata di Braciere"
            : table.provenance
        }));
        st.tables.push(copy);
        v22Save(); v22RenderAll();
        v22Toast("Tabella «" + copy.name + "» creata.");
      }else{
        v22Confirm("Eliminare la tabella «" + table.name + "»?",
          table.preset
            ? "È una preimpostata: potrai ripristinarla con " +
              "«Ripristina preimpostate»."
            : "Voci, pesi e cronologia dei tiri andranno persi.",
          "Elimina").then(function(ok){
          if(!ok) return;
          st.tables = st.tables.filter(function(t){
            return t.id !== table.id;
          });
          v22Save(); v22RenderAll();
          v22Toast("Tabella «" + table.name + "» eliminata.");
        });
      }
    });
  }

  function v22Init(){
    if(typeof document === "undefined") return;
    if(G.__BRACIERE_PLAYER_MODE__) return; /* mai ai giocatori */
    var st = v22State();
    var seeded = !!st && !Array.isArray(st.tables);
    v22EnsureState();
    if(seeded) v22Save(); /* preimpostate persistite subito */
    v22InjectCards();
    v22RenderAll();
  }
  if(typeof document !== "undefined"){
    if(document.readyState === "loading")
      document.addEventListener("DOMContentLoaded", v22Init);
    else v22Init();
  }

  /* ---------- API pubblica ---------- */
  var api = {
    v22Caps: V22_CAPS,
    v22Kinds: V22_KINDS,
    v22NormName: v22NormName,
    v22ProvenanceFields: v22ProvenanceFields,
    v22BadgeHtml: v22BadgeHtml,
    v22SanitizeSpell: v22SanitizeSpell,
    v22SanitizeHomebrewSpells: v22SanitizeHomebrewSpells,
    v22SanitizeTable: v22SanitizeTable,
    v22SanitizeTables: v22SanitizeTables,
    v22PresetTables: v22PresetTables,
    v22CleanMonster: v22CleanMonster,
    v22CleanNpc: v22CleanNpc,
    v22BuildExport: v22BuildExport,
    v22ExportCounts: v22ExportCounts,
    v22ValidateImport: v22ValidateImport,
    v22ParseImportText: v22ParseImportText,
    v22PlanImport: v22PlanImport,
    v22ApplyImport: v22ApplyImport,
    v22CryptoRandInt: v22CryptoRandInt,
    v22TableTotal: v22TableTotal,
    v22PickWeighted: v22PickWeighted,
    v22RollTable: v22RollTable,
    v22EnsureState: v22EnsureState,
    v22RenderAll: v22RenderAll
  };
  G.V22Homebrew = api;
  G.__braciereRenderHomebrew = v22RenderAll;
  if(typeof module !== "undefined" && module.exports)
    module.exports = api;
})();

