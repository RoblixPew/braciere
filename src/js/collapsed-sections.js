
/* ===== 3.0.0 I sottocategorie collassate ===== */
/* Braciere 3.0.0 — modulo I: Magie e Mostri a sottocategorie collassate.
   Staging: NON modifica index.html. Prefisso v22. UI in italiano.

   Problema (Mauro): compendio (335 magie) e bestiario (325 mostri SRD)
   si aprivano con tutte le card insieme, confusionari. Ora:
   - gruppi <details> CHIUSI di default, con conteggio in intestazione;
   - Magie raggruppabili per Livello (default) / Scuola / Classe;
   - Mostri per Tipo (default) / Grado sfida / Tipo + GS.
     NB: nei dati reali (window.__braciereBestiary) NON esiste un campo
     ambiente/habitat (chiavi: id,name,type,cr,ac,hpMax,speed,color,
     stats,saveProf,profBonus,attacks,traits): il raggruppamento
     «ambiente» è quindi sostituito da Tipo + GS, senza inventare dati.
   - ricerca o filtri attivi: i gruppi con risultati si aprono da soli
     (stato forzato, NON sovrascrive quello ricordato);
   - apertura ricordata in localStorage (chiave dedicata, per modo);
   - prestazione: le card dei gruppi chiusi NON vengono renderizzate
     (corpo vuoto, riempito alla prima apertura); tetto complessivo
     come prima (150 magie / 120 mostri) con pulsante «Mostra altre».

   Come si aggancia senza patch (wrapper/override):
   - dati da window.__braciereSpells / window.__braciereBestiary;
   - sovrascrive window.__braciereRenderSpells/__braciereRenderBestiary
     (usati da refreshVisibleSection e sync: righe 7414/7442/15774);
   - i listener originali su ricerca/filtri chiamano la render interna
     alla closure: li intercetta in fase di capture su document
     (stopPropagation solo per gli 8 id di ricerca/filtri; i listener
     globali input/change esistenti riguardano [data-stat-score]/
     [data-mstat]/attacchi, non questi campi: verificato);
   - le render interne chiamate da dentro le closure (toggle preferito
     riga 16619, palette mostri riga 20102) sfuggono all'intercettazione:
     un MutationObserver su #spellList/#bestiaryList rileva contenuto
     senza marcatore [data-v22-groups] e ri-renderizza raggruppato.
   - card/righe replicate identiche (classi e data-*): la delega click
     esistente (preferiti, Tira, Alla scheda, Usa, In mappa) resta valida.
   In player-mode il modulo si spegne. */
(function(global){
"use strict";

/* ---------- costanti ---------- */
var V22_GROUP_KEY = "braciere-gruppi-v1";
var V22_SPELL_CAP = 150;    /* stesso tetto della render originale */
var V22_MONSTER_CAP = 120;  /* idem bestiario */
var V22_SPELL_MODES = [
  { id:"livello", label:"Livello" },
  { id:"scuola",  label:"Scuola" },
  { id:"classe",  label:"Classe" },
  { id:"tema",    label:"Tema" }
];
var V22_MONSTER_MODES = [
  { id:"tipo",    label:"Tipo" },
  { id:"gs",      label:"Grado sfida" },
  { id:"tipo-gs", label:"Tipo + GS" },
  { id:"tema",    label:"Tema" }
];
/* Tema contenuti 5.0 (fantasy/cyberpunk): opzione aggiuntiva nello
   stesso controllo di raggruppamento; default invariato, tutto
   visibile. Etichette per i gruppi Tema. */
var V22_TEMA_LABELS = { fantasy:"Fantasy", cyberpunk:"Cyberpunk" };
function v22TemaLabel(tema){
  return V22_TEMA_LABELS[tema] || String(tema || "Fantasy");
}
var V22_LEVEL_ORDER = ["Trucchetto","1","2","3","4","5","6","7","8","9"];
var V22_CLASS_ORDER = ["Bardo","Chierico","Druido","Mago","Paladino",
                       "Ranger","Stregone","Warlock"];

/* ---------- utilità pure ---------- */
function v22GroupNorm(t){
  return String(t == null ? "" : t).toLowerCase().normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}
function v22GroupEsc(s){
  if(typeof global.esc === "function") return global.esc(s);
  return String(s == null ? "" : s).replace(/[&<>"']/g, function(c){
    return { "&":"&amp;", "<":"&lt;", ">":"&gt;",
             '"':"&quot;", "'":"&#39;" }[c];
  });
}
function v22CrNum(cr){
  if(String(cr) === "0") return 0;
  var m = /^(\d+)\/(\d+)$/.exec(String(cr));
  if(m) return (+m[1]) / (+m[2]);
  return parseFloat(cr) || 0;
}
/* Tipo base come nel filtro esistente (initBestiary): «Non morto» è
   un tipo solo, altrimenti prima parola («Bestia grande» -> Bestia). */
function v22MonsterTypeBase(type){
  var t = String(type || "").trim();
  if(/^Non morto\b/.test(t)) return "Non morto";
  return t.split(/\s+/)[0] || "Altro";
}
function v22SpellClasses(spell){
  return String((spell && spell[3]) || "").split(",")
    .map(function(c){ return c.trim(); }).filter(Boolean);
}
function v22LevelNum(level){
  var i = V22_LEVEL_ORDER.indexOf(String(level));
  return i < 0 ? 99 : i;
}

/* ---------- filtri (stessa semantica delle render originali) ---------- */
/* criteri: {q, level, school, cls, flag, favs[]} — magie tuple
   [nome,livello,scuola,classi,tempo,gittata,durata,componenti,
    formula,descrizione,flag C/R,scaling] */
function v22FilterSpells(spells, c){
  c = c || {};
  var tokens = v22GroupNorm(c.q || "").split(/\s+/).filter(Boolean);
  var favs = c.favs || [];
  return (spells || []).filter(function(x){
    var hay = v22GroupNorm(x[0] + " " + x[2] + " " + x[3] + " " + x[4] +
      " " + x[5] + " " + x[6] + " " + x[9] + " " + (x[11] || "") +
      ((x[10] || "").indexOf("C") >= 0 ? " concentrazione" : "") +
      ((x[10] || "").indexOf("R") >= 0 ? " rituale" : "") +
      " " + (x[14] || "") + " " + (x[15] || ""));
    return tokens.every(function(t){ return hay.indexOf(t) >= 0; }) &&
      (!c.level || x[1] === c.level) &&
      (!c.school || x[2] === c.school) &&
      (!c.cls || x[3].indexOf(c.cls) >= 0) &&
      (!c.flag || (c.flag === "fav" ? favs.indexOf(x[0]) >= 0
                                    : (x[10] || "").indexOf(c.flag) >= 0));
  });
}
/* criteri: {q, cr, type}; ritorna [{m, idx}] con idx = indice in
   BESTIARY (serve ai pulsanti data-best-use/data-best-map), ordinati
   GS crescente poi nome, come la render originale. */
function v22FilterMonsters(monsters, c){
  c = c || {};
  var tokens = v22GroupNorm(c.q || "").split(/\s+/).filter(Boolean);
  var out = [];
  (monsters || []).forEach(function(m, idx){
    if(c.cr && String(m.cr) !== String(c.cr)) return;
    if(c.type && v22GroupNorm(m.type).indexOf(v22GroupNorm(c.type)) !== 0)
      return;
    var hay = v22GroupNorm(m.name + " " + m.type + " " + (m.traits || "") +
      " " + (m.categoria || "") + " " + (m.ambiente || "") + " " +
      (m.tema || "") + " " + (m.provenienza || "") + " " +
      (m.attacks || []).map(function(a){ return a.name; }).join(" "));
    if(tokens.every(function(t){ return hay.indexOf(t) >= 0; }))
      out.push({ m:m, idx:idx });
  });
  out.sort(function(a, b){
    return v22CrNum(a.m.cr) - v22CrNum(b.m.cr) ||
      String(a.m.name).localeCompare(String(b.m.name), "it");
  });
  return out;
}
function v22IsFiltering(c){
  c = c || {};
  return Object.keys(c).some(function(k){
    return k !== "favs" && String(c[k] || "").trim() !== "";
  });
}

/* ---------- raggruppamento ---------- */
/* groups: [{key,label,items,total}] — total = quanti nel catalogo
   intero (per «12 di 60» quando si filtra). items magie: tuple;
   items mostri: {m,idx}. Una magia in più classi compare in ogni
   gruppo classe (conteggi sommati > totale: segnalato in UI). */
function v22GroupSpells(found, mode, all){
  if(V22_SPELL_MODES.every(function(x){ return x.id !== mode; }))
    mode = "livello";
  var byKey = {}, order = [];
  function bucket(key, label){
    if(!byKey[key]){
      byKey[key] = { key:key, label:label, items:[], total:0 };
      order.push(byKey[key]);
    }
    return byKey[key];
  }
  function keysOf(x){
    if(mode === "scuola") return [[ "scuola:" + x[2], x[2] ]];
    if(mode === "classe")
      return v22SpellClasses(x).map(function(cl){
        return [ "classe:" + cl, cl ];
      });
    if(mode === "tema")
      return [[ "tema:" + (x[14] || "fantasy"),
                v22TemaLabel(x[14] || "fantasy") ]];
    return [[ "livello:" + x[1],
              x[1] === "Trucchetto" ? "Trucchetti" : "Livello " + x[1] ]];
  }
  (all || found || []).forEach(function(x){
    keysOf(x).forEach(function(k){ bucket(k[0], k[1]).total++; });
  });
  (found || []).forEach(function(x){
    keysOf(x).forEach(function(k){ bucket(k[0], k[1]).items.push(x); });
  });
  var groups = order.filter(function(g){ return g.items.length; });
  groups.forEach(function(g){
    if(mode !== "livello") /* dentro scuola/classe: livello poi nome */
      g.items.sort(function(a, b){
        return v22LevelNum(a[1]) - v22LevelNum(b[1]) ||
          String(a[0]).localeCompare(String(b[0]), "it");
      });
  });
  groups.sort(function(a, b){
    if(mode === "livello")
      return v22LevelNum(a.key.slice(8)) - v22LevelNum(b.key.slice(8));
    if(mode === "classe"){
      var ra = V22_CLASS_ORDER.indexOf(a.label),
          rb = V22_CLASS_ORDER.indexOf(b.label);
      return (ra < 0 ? 99 : ra) - (rb < 0 ? 99 : rb) ||
             a.label.localeCompare(b.label, "it");
    }
    if(mode === "tema")
      return (a.key === "tema:fantasy" ? 0 : 1) -
             (b.key === "tema:fantasy" ? 0 : 1);
    return a.label.localeCompare(b.label, "it");
  });
  return groups;
}
function v22GroupMonsters(found, mode, all){
  if(V22_MONSTER_MODES.every(function(x){ return x.id !== mode; }))
    mode = "tipo";
  var byKey = {}, order = [];
  function bucket(key, label){
    if(!byKey[key]){
      byKey[key] = { key:key, label:label, items:[], total:0 };
      order.push(byKey[key]);
    }
    return byKey[key];
  }
  function keyOf(m){
    var tipo = v22MonsterTypeBase(m.type);
    if(mode === "gs") return [ "gs:" + m.cr, "GS " + m.cr ];
    if(mode === "tipo-gs")
      return [ "tipo-gs:" + tipo + "|" + m.cr, tipo + " · GS " + m.cr ];
    if(mode === "tema")
      return [ "tema:" + (m.tema || "fantasy"),
               v22TemaLabel(m.tema || "fantasy") ];
    return [ "tipo:" + tipo, tipo ];
  }
  (all || []).forEach(function(m){
    var k = keyOf(m); bucket(k[0], k[1]).total++;
  });
  (found || []).forEach(function(it){
    var k = keyOf(it.m), g = bucket(k[0], k[1]);
    if(!all) g.total++;
    g.items.push(it);
  });
  var groups = order.filter(function(g){ return g.items.length; });
  if(mode !== "tipo") /* dentro GS / Tipo+GS: nome (GS già nel gruppo) */
    groups.forEach(function(g){
      g.items.sort(function(a, b){
        return String(a.m.name).localeCompare(String(b.m.name), "it");
      });
    });
  groups.sort(function(a, b){
    if(mode === "gs") return v22CrNum(a.key.slice(3)) - v22CrNum(b.key.slice(3));
    if(mode === "tema")
      return (a.key === "tema:fantasy" ? 0 : 1) -
             (b.key === "tema:fantasy" ? 0 : 1);
    if(mode === "tipo-gs"){
      var pa = a.key.slice(8).split("|"), pb = b.key.slice(8).split("|");
      return pa[0].localeCompare(pb[0], "it") ||
             v22CrNum(pa[1]) - v22CrNum(pb[1]);
    }
    return a.label.localeCompare(b.label, "it");
  });
  return groups;
}

/* ---------- piano di render (prestazione) ---------- */
/* Decide apertura e quante card renderizzare subito: gruppi chiusi
   0 card; aperti fino a esaurire il tetto complessivo, il resto via
   «Mostra altre». Con filtering=true tutti i gruppi con risultati
   sono aperti (forzati) a prescindere dallo stato ricordato. */
function v22PlanGroups(groups, opts){
  opts = opts || {};
  var openKeys = opts.openKeys || [];
  var cap = isFinite(opts.cap) ? opts.cap : V22_SPELL_CAP;
  var rendered = 0;
  return (groups || []).map(function(g){
    var open = !!opts.filtering || openKeys.indexOf(g.key) >= 0;
    var n = 0;
    if(open){
      n = Math.max(0, Math.min(g.items.length, cap - rendered));
      rendered += n;
    }
    return { key:g.key, label:g.label, count:g.items.length,
             total:g.total, open:open, renderCount:n,
             truncated:open && n < g.items.length };
  });
}

/* ---------- preferenze (localStorage) ---------- */
function v22SanitizeGroupPrefs(raw){
  raw = (raw && typeof raw === "object") ? raw : {};
  function side(src, modes, defMode){
    src = (src && typeof src === "object") ? src : {};
    var mode = modes.some(function(x){ return x.id === src.mode; })
      ? src.mode : defMode;
    var open = {};
    modes.forEach(function(x){
      var arr = (src.open && Array.isArray(src.open[x.id]))
        ? src.open[x.id] : [];
      var seen = {};
      open[x.id] = arr.filter(function(k){
        if(typeof k !== "string" || k.length > 80 || seen[k]) return false;
        seen[k] = true; return true;
      }).slice(0, 120);
    });
    return { mode:mode, open:open };
  }
  return {
    spells:   side(raw.spells,   V22_SPELL_MODES,   "livello"),
    monsters: side(raw.monsters, V22_MONSTER_MODES, "tipo")
  };
}
function v22LoadGroupPrefs(storage){
  try{
    var raw = storage && storage.getItem(V22_GROUP_KEY);
    return v22SanitizeGroupPrefs(raw ? JSON.parse(raw) : null);
  }catch(e){ return v22SanitizeGroupPrefs(null); }
}
function v22SaveGroupPrefs(storage, prefs){
  try{
    if(storage) storage.setItem(V22_GROUP_KEY,
      JSON.stringify(v22SanitizeGroupPrefs(prefs)));
    return true;
  }catch(e){ return false; }
}

/* ---------- HTML card/righe (identiche alle originali) ---------- */
function v22UpcastFormula(spell){ /* replica della closure initSpells */
  var formula = spell[8], scaling = spell[11] || "";
  var m = /^(\d+)d(\d+)(.*)$/.exec(formula || "");
  if(!m) return null;
  var add = /\+(\d+)d(\d+)/.exec(scaling);
  if(add){
    if(add[2] !== m[2]) return null;
    return (parseInt(m[1], 10) + parseInt(add[1], 10)) + "d" + m[2] + m[3];
  }
  if(/\+1 dardo/.test(scaling)){
    var flatM = /^\+(\d+)$/.exec(m[3] || "");
    var flat = flatM ? parseInt(flatM[1], 10) + 1 : null;
    return (parseInt(m[1], 10) + 1) + "d" + m[2] +
      (flat != null ? "+" + flat : m[3]);
  }
  return null;
}
function v22SpellCardHTML(x, favs){
  var esc = v22GroupEsc;
  var fav = (favs || []).indexOf(x[0]) >= 0;
  var up = (x[1] !== "Trucchetto" && x[11]) ? v22UpcastFormula(x) : null;
  return '<article class="spell-card"><h4>' + esc(x[0]) +
    ' <small>' + (x[1] === "Trucchetto" ? "Trucchetto" : "Livello " + x[1]) +
    " · " + esc(x[2]) + "</small>" +
    (x[12] ? ' <span class="v22-badge v22-badge-homebrew">Homebrew</span>' : "") +
    '<button type="button" class="fav" data-spell-fav="' + esc(x[0]) +
    '" aria-pressed="' + (fav ? "true" : "false") +
    '" title="Preferito" aria-label="Segna ' + esc(x[0]) +
    ' come preferito">' + (fav ? "★" : "☆") + "</button></h4>" +
    '<div class="spell-meta">' + esc(x[3]) + "<br>Tempo: " + esc(x[4]) +
    " · Gittata: " + esc(x[5]) + " · Durata: " + esc(x[6]) +
    " · Componenti: " + esc(x[7]) +
    ((x[10] || "").indexOf("C") >= 0
      ? ' · <span class="spell-flag">Concentrazione</span>' : "") +
    ((x[10] || "").indexOf("R") >= 0
      ? ' · <span class="spell-flag">Rituale</span>' : "") +
    "</div>" +
    '<p class="spell-desc">' + esc(x[9]) +
    (x[11] ? ' <span style="color:var(--muted)">' + esc(x[11]) + "</span>" : "") +
    "</p>" +
    '<div class="row">' +
    (x[8] ? '<button type="button" class="btn small primary" data-spell-roll="' +
      esc(x[8]) + '" data-spell-name="' + esc(x[0]) + '">🎲 Tira ' +
      esc(x[8]) + "</button>" : "") +
    (up ? '<button type="button" class="btn small" data-spell-roll="' +
      esc(up) + '" data-spell-name="' + esc(x[0]) +
      ' (+1 slot)">🎲 +1 slot: ' + esc(up) + "</button>" : "") +
    '<button type="button" class="btn small" data-spell-assign="' + esc(x[0]) +
    '" data-spell-level="' + esc(x[1]) + '">Alla scheda</button></div></article>';
}
function v22MonsterRowHTML(it){
  var esc = v22GroupEsc, m = it.m;
  return '<article class="spell-card bestiary-card"><h4>' + esc(m.name) +
    ' <small>GS ' + esc(m.cr) + "</small>" +
    (m.homebrew
      ? ' <span class="v22-badge v22-badge-homebrew">Homebrew</span>' : "") +
    "</h4>" +
    '<div class="spell-meta">' + esc(m.type) + " · CA " + esc(m.ac) +
    " · PV " + esc(m.hpMax) + " · velocità " + esc(m.speed) + " m" +
    (m.attacks && m.attacks.length
      ? "<br>" + m.attacks.map(function(a){
          return esc(a.name) + " " + (a.bonus >= 0 ? "+" : "") + a.bonus +
            " · " + esc(a.damage);
        }).join(" · ") : "") +
    "</div>" +
    '<div class="row">' +
    '<button type="button" class="btn small" data-best-use="' + it.idx +
    '">Usa</button>' +
    '<button type="button" class="btn small primary" data-best-map="' +
    it.idx + '">In mappa</button>' +
    "</div></article>";
}
/* HTML dei gruppi: corpo popolato SOLO per i gruppi aperti (fino a
   renderCount), vuoto per i chiusi (riempito all'apertura). */
function v22GroupsHTML(kind, groups, plan, itemHTML, filtering){
  var esc = v22GroupEsc;
  var byKey = {};
  (groups || []).forEach(function(g){ byKey[g.key] = g; });
  return '<div class="v22-groups" data-v22-groups="' + esc(kind) + '">' +
    (plan || []).map(function(p){
      var g = byKey[p.key];
      var count = (filtering && p.total > p.count)
        ? p.count + " di " + p.total : String(p.count);
      var body = "";
      if(p.open && g)
        body = g.items.slice(0, p.renderCount).map(itemHTML).join("") +
          (p.truncated
            ? '<button type="button" class="btn small v22-more" ' +
              'data-v22-more="' + esc(p.key) + '">Mostra altre ' +
              (p.count - p.renderCount) + "</button>" : "");
      return '<details class="v22-group" data-v22-group="' + esc(p.key) +
        '"' + (p.open ? " open" : "") + ">" +
        '<summary class="v22-group-head" aria-expanded="' +
          (p.open ? "true" : "false") + '">' +
          '<span class="v22-group-name">' + esc(p.label) + "</span>" +
          '<span class="v22-group-count" aria-label="' + esc(count) +
            ' elementi">' + esc(count) + "</span>" +
        "</summary>" +
        '<div class="v22-group-body" data-v22-body data-rendered="' +
          (p.open ? p.renderCount : 0) + '">' + body + "</div>" +
        "</details>";
    }).join("") + "</div>";
}

/* ---------- parte DOM ---------- */
var v22GroupState = {
  prefs:null, writing:false,
  current:{ spells:null, monsters:null } /* {groups,plan,filtering,favs} */
};
function v22Storage(){
  try{ return global.localStorage || null; }catch(e){ return null; }
}
function v22El(sel){ return document.querySelector(sel); }
function v22Val(sel){ var el = v22El(sel); return el ? el.value : ""; }

function v22ToolbarHTML(kind, modes, mode, note){
  return '<div class="v22-groups-bar" data-v22-bar="' + kind + '">' +
    '<span class="v22-groups-lbl" id="v22Lbl-' + kind +
      '">Raggruppa per</span>' +
    '<div class="v22-seg" role="group" aria-labelledby="v22Lbl-' + kind + '">' +
    modes.map(function(m){
      return '<button type="button" class="btn small" data-v22-mode="' +
        m.id + '" aria-pressed="' + (m.id === mode ? "true" : "false") +
        '">' + m.label + "</button>";
    }).join("") + "</div>" +
    '<button type="button" class="btn small" data-v22-open-all>Apri tutto</button>' +
    '<button type="button" class="btn small" data-v22-close-all>Chiudi tutto</button>' +
    '<span class="v22-groups-status" role="status" aria-live="polite"></span>' +
    (note ? '<span class="v22-groups-note">' + note + "</span>" : "") +
    "</div>";
}
function v22SyncToolbar(kind){
  var bar = v22El('[data-v22-bar="' + kind + '"]');
  if(!bar) return;
  var pref = v22GroupState.prefs[kind];
  var cur = v22GroupState.current[kind];
  bar.querySelectorAll("[data-v22-mode]").forEach(function(b){
    b.setAttribute("aria-pressed",
      b.getAttribute("data-v22-mode") === pref.mode ? "true" : "false");
  });
  var filtering = !!(cur && cur.filtering);
  bar.querySelectorAll("[data-v22-open-all],[data-v22-close-all]")
    .forEach(function(b){
      b.disabled = filtering;
      b.title = filtering
        ? "Con ricerca o filtri attivi i gruppi con risultati restano aperti"
        : "";
    });
}
function v22SetStatus(kind, text){
  var bar = v22El('[data-v22-bar="' + kind + '"]');
  var el = bar && bar.querySelector(".v22-groups-status");
  if(el) el.textContent = text;
}
function v22WriteList(list, html){
  v22GroupState.writing = true;
  list.innerHTML = html;
  /* l'observer scatta in microtask: rilascia il flag dopo */
  setTimeout(function(){ v22GroupState.writing = false; }, 0);
}

function v22RenderGroupedSpells(){
  var list = v22El("#spellList");
  var spells = global.__braciereSpells;
  if(!list || !Array.isArray(spells)) return;
  var tab = v22El("#tab-incantesimi");
  if(tab && tab.hidden) return; /* come la render originale */
  var favs = (global.state && global.state.spellFavs) || [];
  var criteria = { q:v22Val("#spellSearch"), level:v22Val("#spellLevel"),
    school:v22Val("#spellSchool"), cls:v22Val("#spellClass"),
    flag:v22Val("#spellFlag"), favs:favs };
  var filtering = v22IsFiltering(criteria);
  var pref = v22GroupState.prefs.spells;
  var found = v22FilterSpells(spells, criteria);
  var groups = v22GroupSpells(found, pref.mode, spells);
  var plan = v22PlanGroups(groups, { filtering:filtering,
    openKeys:pref.open[pref.mode], cap:V22_SPELL_CAP });
  v22GroupState.current.spells =
    { groups:groups, plan:plan, filtering:filtering, favs:favs.slice() };
  if(!found.length){
    v22WriteList(list, '<div data-v22-groups="spells">' +
      '<p class="dice-hint">Nessun incantesimo trovato con questi filtri.</p></div>');
  }else{
    v22WriteList(list, v22GroupsHTML("spells", groups, plan,
      function(x){ return v22SpellCardHTML(x, favs); }, filtering));
  }
  v22SetStatus("spells", filtering
    ? found.length + (found.length === 1 ? " risultato" : " risultati") +
      " in " + groups.length + (groups.length === 1 ? " gruppo" : " gruppi")
    : spells.length + " incantesimi · " + groups.length +
      " gruppi chiusi: tocca un gruppo per aprirlo");
  v22SyncToolbar("spells");
}
function v22RenderGroupedMonsters(){
  var list = v22El("#bestiaryList");
  var monsters = global.__braciereBestiary;
  if(!list || !Array.isArray(monsters)) return;
  var criteria = { q:v22Val("#bestiarySearch"), cr:v22Val("#bestiaryCr"),
                   type:v22Val("#bestiaryType") };
  var filtering = v22IsFiltering(criteria);
  var pref = v22GroupState.prefs.monsters;
  var found = v22FilterMonsters(monsters, criteria);
  var groups = v22GroupMonsters(found, pref.mode, monsters);
  var plan = v22PlanGroups(groups, { filtering:filtering,
    openKeys:pref.open[pref.mode], cap:V22_MONSTER_CAP });
  v22GroupState.current.monsters =
    { groups:groups, plan:plan, filtering:filtering, favs:[] };
  var count = v22El("#bestiaryCount");
  if(count){
    var srdN = monsters.filter(function(m){ return !m.homebrew; }).length;
    count.textContent = srdN + " mostri SRD + " +
      (monsters.length - srdN) + " originali Braciere · " +
      found.length + " mostrati";
  }
  if(!found.length){
    v22WriteList(list, '<div data-v22-groups="monsters">' +
      '<p class="dice-hint">Nessun mostro trovato con questi filtri.</p></div>');
  }else{
    v22WriteList(list, v22GroupsHTML("monsters", groups, plan,
      v22MonsterRowHTML, filtering));
  }
  v22SetStatus("monsters", filtering
    ? found.length + (found.length === 1 ? " risultato" : " risultati") +
      " in " + groups.length + (groups.length === 1 ? " gruppo" : " gruppi")
    : monsters.length + " mostri · " + groups.length +
      " gruppi chiusi: tocca un gruppo per aprirlo");
  v22SyncToolbar("monsters");
}
var v22Renderers = { spells:v22RenderGroupedSpells,
                     monsters:v22RenderGroupedMonsters };
var v22Caps = { spells:V22_SPELL_CAP, monsters:V22_MONSTER_CAP };
function v22ItemHTML(kind, cur){
  return kind === "spells"
    ? function(x){ return v22SpellCardHTML(x, cur.favs); }
    : v22MonsterRowHTML;
}
/* Riempie (o estende) il corpo di un gruppo: prima apertura e
   pulsante «Mostra altre», a blocchi del tetto di sezione. */
function v22FillGroupBody(kind, details){
  var cur = v22GroupState.current[kind];
  if(!cur || !details) return;
  var key = details.getAttribute("data-v22-group");
  var group = cur.groups.filter(function(g){ return g.key === key; })[0];
  var body = details.querySelector("[data-v22-body]");
  if(!group || !body) return;
  var done = parseInt(body.getAttribute("data-rendered"), 10) || 0;
  if(done >= group.items.length) return;
  var next = Math.min(group.items.length, done + v22Caps[kind]);
  var more = body.querySelector("[data-v22-more]");
  var html = group.items.slice(done, next)
    .map(v22ItemHTML(kind, cur)).join("");
  if(more){
    more.insertAdjacentHTML("beforebegin", html);
    if(next >= group.items.length) more.remove();
    else more.textContent = "Mostra altre " + (group.items.length - next);
  }else{
    body.innerHTML = html + (next < group.items.length
      ? '<button type="button" class="btn small v22-more" data-v22-more="' +
        v22GroupEsc(key) + '">Mostra altre ' +
        (group.items.length - next) + "</button>" : "");
  }
  body.setAttribute("data-rendered", String(next));
}
function v22PersistOpen(kind){
  var pref = v22GroupState.prefs[kind];
  var cur = v22GroupState.current[kind];
  if(!cur || cur.filtering) return; /* apertura forzata: non ricordare */
  var list = v22El(kind === "spells" ? "#spellList" : "#bestiaryList");
  if(!list) return;
  var open = [];
  list.querySelectorAll("details[data-v22-group][open]").forEach(function(d){
    open.push(d.getAttribute("data-v22-group"));
  });
  pref.open[pref.mode] = open;
  v22SaveGroupPrefs(v22Storage(), v22GroupState.prefs);
}
function v22WireList(kind, list){
  /* toggle non fa bubbling: capture sulla lista */
  list.addEventListener("toggle", function(e){
    var d = e.target;
    if(!d || !d.hasAttribute || !d.hasAttribute("data-v22-group")) return;
    var summary = d.querySelector("summary");
    if(summary) summary.setAttribute("aria-expanded",
      d.open ? "true" : "false");
    if(d.open) v22FillGroupBody(kind, d);
    v22PersistOpen(kind);
  }, true);
  list.addEventListener("click", function(e){
    var more = e.target.closest && e.target.closest("[data-v22-more]");
    if(more) v22FillGroupBody(kind, more.closest("details"));
  });
  if(typeof MutationObserver !== "undefined"){
    new MutationObserver(function(){
      if(v22GroupState.writing) return;
      /* render piatta interna (preferito, palette): ri-raggruppa */
      if(!list.querySelector("[data-v22-groups]")) v22Renderers[kind]();
    }).observe(list, { childList:true });
  }
}
function v22WireToolbar(kind, bar){
  bar.addEventListener("click", function(e){
    var modeBtn = e.target.closest && e.target.closest("[data-v22-mode]");
    var pref = v22GroupState.prefs[kind];
    if(modeBtn){
      pref.mode = modeBtn.getAttribute("data-v22-mode");
      v22SaveGroupPrefs(v22Storage(), v22GroupState.prefs);
      v22Renderers[kind]();
      return;
    }
    if(e.target.closest && e.target.closest("[data-v22-open-all]")){
      var cur = v22GroupState.current[kind];
      pref.open[pref.mode] = cur
        ? cur.groups.map(function(g){ return g.key; }) : [];
      v22SaveGroupPrefs(v22Storage(), v22GroupState.prefs);
      v22Renderers[kind]();
    }else if(e.target.closest && e.target.closest("[data-v22-close-all]")){
      pref.open[pref.mode] = [];
      v22SaveGroupPrefs(v22Storage(), v22GroupState.prefs);
      v22Renderers[kind]();
    }
  });
}
var V22_CONTROL_KIND = {
  spellSearch:"spells", spellLevel:"spells", spellSchool:"spells",
  spellClass:"spells", spellFlag:"spells",
  bestiarySearch:"monsters", bestiaryCr:"monsters", bestiaryType:"monsters"
};
function v22InitGroups(){
  if(global.__BRACIERE_PLAYER_MODE__) return false;
  if(v22GroupState.prefs) return true; /* già inizializzato */
  var spellList = v22El("#spellList"), bestList = v22El("#bestiaryList");
  if(!spellList || !bestList ||
     !Array.isArray(global.__braciereSpells) ||
     !Array.isArray(global.__braciereBestiary)) return false;
  v22GroupState.prefs = v22LoadGroupPrefs(v22Storage());

  spellList.insertAdjacentHTML("beforebegin",
    v22ToolbarHTML("spells", V22_SPELL_MODES,
      v22GroupState.prefs.spells.mode,
      "Per classe una magia può comparire in più gruppi."));
  bestList.insertAdjacentHTML("beforebegin",
    v22ToolbarHTML("monsters", V22_MONSTER_MODES,
      v22GroupState.prefs.monsters.mode,
      "Tema separa fantasy e cyberpunk; tutto visibile di default."));
  v22WireToolbar("spells", v22El('[data-v22-bar="spells"]'));
  v22WireToolbar("monsters", v22El('[data-v22-bar="monsters"]'));
  v22WireList("spells", spellList);
  v22WireList("monsters", bestList);

  /* intercetta ricerca/filtri prima dei listener originali (capture) */
  var scheduled = {};
  ["input", "change"].forEach(function(type){
    document.addEventListener(type, function(e){
      var kind = e.target && V22_CONTROL_KIND[e.target.id];
      if(!kind) return;
      e.stopPropagation();
      if(scheduled[kind]) return;
      scheduled[kind] = true;
      var run = function(){
        scheduled[kind] = false; v22Renderers[kind]();
      };
      if(typeof requestAnimationFrame === "function")
        requestAnimationFrame(run);
      else setTimeout(run, 0);
    }, true);
  });

  /* override dei punti d'ingresso pubblici esistenti */
  global.__v22OrigRenderSpells = global.__braciereRenderSpells;
  global.__v22OrigRenderBestiary = global.__braciereRenderBestiary;
  global.__braciereRenderSpells = v22RenderGroupedSpells;
  global.__braciereRenderBestiary = v22RenderGroupedMonsters;

  v22RenderGroupedMonsters();
  v22RenderGroupedSpells(); /* salta da sola se la sezione è nascosta */
  return true;
}

var api = {
  V22_GROUP_KEY:V22_GROUP_KEY,
  V22_SPELL_CAP:V22_SPELL_CAP, V22_MONSTER_CAP:V22_MONSTER_CAP,
  V22_SPELL_MODES:V22_SPELL_MODES, V22_MONSTER_MODES:V22_MONSTER_MODES,
  v22GroupNorm:v22GroupNorm, v22CrNum:v22CrNum,
  v22MonsterTypeBase:v22MonsterTypeBase,
  v22SpellClasses:v22SpellClasses, v22TemaLabel:v22TemaLabel,
  v22FilterSpells:v22FilterSpells, v22FilterMonsters:v22FilterMonsters,
  v22IsFiltering:v22IsFiltering,
  v22GroupSpells:v22GroupSpells, v22GroupMonsters:v22GroupMonsters,
  v22PlanGroups:v22PlanGroups,
  v22SanitizeGroupPrefs:v22SanitizeGroupPrefs,
  v22LoadGroupPrefs:v22LoadGroupPrefs,
  v22SaveGroupPrefs:v22SaveGroupPrefs,
  v22SpellCardHTML:v22SpellCardHTML, v22MonsterRowHTML:v22MonsterRowHTML,
  v22GroupsHTML:v22GroupsHTML,
  v22RenderGroupedSpells:v22RenderGroupedSpells,
  v22RenderGroupedMonsters:v22RenderGroupedMonsters,
  v22InitGroups:v22InitGroups
};
Object.keys(api).forEach(function(k){ global[k] = api[k]; });
if(typeof module !== "undefined" && module.exports) module.exports = api;
if(typeof document !== "undefined"){
  var v22GroupTries = 0;
  (function v22GroupBoot(){
    if(v22InitGroups()) return;
    if(++v22GroupTries < 40) setTimeout(v22GroupBoot, 250);
  })();
}
})(typeof window !== "undefined" ? window : globalThis);
