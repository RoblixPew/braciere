
"use strict";
/* ================= 2.1.0: Impostazioni, fazioni, negozio ============
   Sezione Impostazioni dedicata: raggruppa le scelte sparse senza
   duplicare le logiche (tema/testo/densità usano la stessa chiave
   di Archivio; autosave/dadi/sessioni comandano gli stessi stati).
   UI personalizzabile ricordata e sincronizzata tra finestre. */
(function(){
  if(window.__BRACIERE_PLAYER_MODE__) return;
  var $ = function(sel){ return document.querySelector(sel); };
  var $$ = function(sel){
    return Array.prototype.slice.call(document.querySelectorAll(sel));
  };
  var PREF_KEY = "braciere-impostazioni-v1";
  var THEME_KEY = "braciere-tema-v1";
  /* 4.3: «Sessione e iniziativa» è una sezione sola; la vecchia
     voce «Iniziativa» separata non esiste più (alias migrato sotto). */
  var SECTIONS = [
    ["mappa","Mappa"],["schede","Schede"],["mostri","Mostri"],
    ["dadi","Dadi"],["sessione","Sessione e iniziativa"],
    ["incantesimi","Magie"],["archivio","Archivio"],["diario","Diario"],
    ["guida","Guida DM"],["impostazioni","Impostazioni"]];
  var SECTION_ALIASES = { iniziativa: "sessione" };
  var DEFAULTS = {
    accent: "", bg: "", contrast: false, motion: false,
    texture: "nessuna", textureIntensity: 50,
    tokenScale: 100, tokenName: 11, side: "destra", sideW: 452,
    hiddenSections: [], sectionOrder: SECTIONS.map(function(s){ return s[0]; })
  };
  function readPrefs(){
    try{
      var p = JSON.parse(window.localStorage.getItem(PREF_KEY) || "{}");
      var out = {};
      Object.keys(DEFAULTS).forEach(function(k){
        out[k] = p[k] != null ? p[k] : DEFAULTS[k];
      });
      var known = SECTIONS.map(function(s){ return s[0]; });
      /* Migrazione alias (4.3: iniziativa -> sessione) senza perdere
         le preferenze salvate: l'alias prende la posizione della
         voce vecchia, i duplicati cadono, le sezioni nuove o
         mancanti si aggiungono in coda nell'ordine predefinito. */
      var migrateSections = function(list){
        var seen = {}, migrated = [];
        (Array.isArray(list) ? list : []).forEach(function(x){
          var name = SECTION_ALIASES[x] || x;
          if(known.indexOf(name) < 0 || seen[name]) return;
          seen[name] = true; migrated.push(name);
        });
        return migrated;
      };
      out.hiddenSections = migrateSections(out.hiddenSections);
      out.sectionOrder = migrateSections(out.sectionOrder);
      DEFAULTS.sectionOrder.forEach(function(name){
        if(out.sectionOrder.indexOf(name) < 0) out.sectionOrder.push(name);
      });
      ["tokenScale","tokenName","sideW"].forEach(function(k){
        out[k] = isFinite(+out[k]) ? +out[k] : DEFAULTS[k]; });
      if(out.side !== "sinistra" && out.side !== "destra")
        out.side = DEFAULTS.side;
      return out;
    }catch(e){ return JSON.parse(JSON.stringify(DEFAULTS)); }
  }
  function writePrefs(p){
    try{ window.localStorage.setItem(PREF_KEY, JSON.stringify(p)); }catch(e){}
  }
  function readTheme(){
    try{ return JSON.parse(window.localStorage.getItem(THEME_KEY) || "{}"); }
    catch(e){ return {}; }
  }
  function applyTheme(t){
    var root = document.documentElement;
    root.setAttribute("data-theme", t.tema || "braciere");
    root.setAttribute("data-text", t.testo || "normale");
    root.setAttribute("data-density", t.densita || "comoda");
    try{ window.localStorage.setItem(THEME_KEY, JSON.stringify(t)); }catch(e){}
    [["#themeSelect", t.tema], ["#textSelect", t.testo],
     ["#densitySelect", t.densita], ["#setTema", t.tema],
     ["#setTesto", t.testo], ["#setDensita", t.densita]
    ].forEach(function(pair){
      var el = $(pair[0]);
      if(el && pair[1]) el.value = pair[1];
    });
  }
  function applyPrefs(p){
    var root = document.documentElement;
    root.setAttribute("data-contrast", p.contrast ? "alto" : "normale");
    root.setAttribute("data-motion", p.motion ? "ridotto" : "normale");
    root.setAttribute("data-texture",
      ["pergamena","pietra-neon"].indexOf(p.texture) >= 0
        ? p.texture : "nessuna");
    root.style.setProperty("--texture-intensita", String(
      Math.max(0, Math.min(100,
        isFinite(+p.textureIntensity) ? +p.textureIntensity : 50)) / 100));
    root.setAttribute("data-side", p.side || "destra");
    root.style.setProperty("--side-panel-w",
      Math.max(320, Math.min(640, p.sideW || 452)) + "px");
    root.style.setProperty("--token-name-size",
      Math.max(9, Math.min(16, p.tokenName || 11)) + "px");
    window.__braciereTokenScale =
      Math.max(70, Math.min(150, p.tokenScale || 100)) / 100;
    if(p.accent && /^#[0-9a-f]{6}$/i.test(p.accent)){
      root.style.setProperty("--ember", p.accent);
      root.style.setProperty("--ember2", p.accent);
    }else{
      root.style.removeProperty("--ember");
      root.style.removeProperty("--ember2");
    }
    /* 3.0.0 K: sfondo personalizzato/OLED (dopo l'accento) */
    if(typeof v22BgApplica === "function")
      v22BgApplica(p.bg || "", {
        contrastoAlto: !!p.contrast,
        accentoPersonalizzato: !!(p.accent &&
          /^#[0-9a-f]{6}$/i.test(p.accent))
      });
    /* sezioni visibili/ordine nello switch dall'alto */
    $$("[data-view-btn]").forEach(function(b){
      var name = b.getAttribute("data-view-btn");
      var idx = p.sectionOrder.indexOf(name);
      b.style.order = idx >= 0 ? String(idx) : "99";
      var always = name === "mappa" || name === "impostazioni";
      b.hidden = !always && p.hiddenSections.indexOf(name) >= 0;
    });
    var nav = $(".view-nav");
    if(nav) nav.style.display = "flex";
    if(typeof positionTokens === "function") positionTokens();
  }
  function syncControls(p){
    var t = readTheme();
    applyTheme({ tema: t.tema || "braciere",
                 testo: t.testo || "normale",
                 densita: t.densita || "comoda" });
    var set = function(sel, v){
      var el = $(sel); if(el) el.value = v;
    };
    var check = function(sel, v){
      var el = $(sel); if(el) el.checked = !!v;
    };
    set("#setAccent", p.accent || "#b44d18");
    if(typeof v22BgSyncUi === "function")
      v22BgSyncUi(p.bg || "", !!p.contrast);
    check("#setContrast", p.contrast);
    check("#setMotion", p.motion);
    set("#setTexture", ["pergamena","pietra-neon"].indexOf(p.texture) >= 0
      ? p.texture : "nessuna");
    set("#setTextureIntensity", p.textureIntensity);
    lbl("#setTextureIntensityVal", p.textureIntensity + "%");
    set("#setTokenScale", p.tokenScale);
    set("#setTokenName", p.tokenName);
    set("#setSide", p.side);
    set("#setSideW", p.sideW);
    var lbl = function(sel, txt){ var el = $(sel); if(el) el.textContent = txt; };
    lbl("#setTokenScaleVal", p.tokenScale + "%");
    lbl("#setTokenNameVal", p.tokenName + "px");
    lbl("#setSideWVal", p.sideW + "px");
    if(typeof state !== "undefined"){
      check("#setDiceSound", state.diceSound !== false);
      check("#setDiceShake", !!state.diceShake);
      check("#setAutosave", state.autosaveOn !== false);
    }
    renderSectionOrder(p);
  }
  function renderSectionOrder(p){
    var box = $("#setSections");
    if(!box) return;
    box.innerHTML = p.sectionOrder.map(function(name, i){
      var label = (SECTIONS.filter(function(s){ return s[0] === name; })[0] || [])[1] || name;
      var always = name === "mappa" || name === "impostazioni";
      return '<div class="section-order-row">' +
        '<span class="nm">' + esc(label) + "</span>" +
        '<label style="font-weight:700"><input type="checkbox" data-section-visible="' +
        esc(name) + '"' + (p.hiddenSections.indexOf(name) < 0 ? " checked" : "") +
        (always ? " disabled" : "") + "> visibile</label>" +
        '<button type="button" class="btn small" data-section-up="' + esc(name) +
        '" aria-label="Sposta ' + esc(label) + ' prima"' +
        (i === 0 ? " disabled" : "") + ">↑</button>" +
        '<button type="button" class="btn small" data-section-down="' + esc(name) +
        '" aria-label="Sposta ' + esc(label) + ' dopo"' +
        (i === p.sectionOrder.length - 1 ? " disabled" : "") + ">↓</button>" +
        "</div>";
    }).join("");
  }
  var PROFILES = {
    combattimento: {
      order: ["mappa","sessione","dadi","mostri","schede",
              "incantesimi","diario","guida","archivio","impostazioni"],
      hidden: [], sideW: 520, side: "destra"
    },
    esplorazione: {
      order: ["mappa","diario","guida","schede","sessione","dadi",
              "mostri","incantesimi","archivio","impostazioni"],
      hidden: [], sideW: 400, side: "destra"
    },
    preparazione: {
      order: ["schede","mostri","incantesimi","archivio","diario",
              "guida","mappa","sessione","dadi","impostazioni"],
      hidden: [], sideW: 560, side: "destra"
    }
  };
  /* ===== 3.0.0 K sfondo/OLED ===== */
/* =====================================================================
   Braciere 3.0.0 — Modulo K: sfondo personalizzabile + OLED nero vero.
   STAGING: da incollare in index.html secondo integrazione.md.
   Nessuna dipendenza nuova, nessuna modifica a stato campagna /
   snapshot / fisica dadi. index.html NON modificato da questo modulo.

   Come funziona
   - La scelta vive in prefs.bg ("" = sfondo del tema, "#rrggbb" =
     personalizzato) dentro la chiave esistente
     "braciere-impostazioni-v1", accanto ad accent: stessa
     persistenza, stessa sincronizzazione tra finestre (evento
     storage), stesso ripristino (DEFAULTS) delle altre impostazioni.
   - Applicazione: data-v22-bg="scuro|chiaro|oled" su <html> +
     --v22-bg inline. modulo.css deriva --bg/--bg2/--panel/--panel2/
     --line/--line2 con color-mix; questo file calcola --ink/--muted
     (e --ember se non c'è un accento personalizzato) adattandoli
     alla luminanza dello sfondo finché il contrasto WCAG sulle
     superfici derivate raggiunge 7:1 (testo) e 4,6:1 (secondario),
     o il massimo possibile per le tonalità intermedie: in quel caso
     l'interfaccia avvisa con il rapporto reale, senza bloccare.
   - "#000000" è il preset OLED: sfondo e --bg2 nero puro piatto
     (niente gradienti/glow che accendono pixel), pannelli appena
     sollevati (#121212/#1c1c1c) con bordi visibili, così mappa,
     dadi e card restano distinguibili.
   - Temi esistenti preservati: con bg="" ogni variabile inline e
     attributo viene rimosso e tornano tema braciere/scuro/chiaro,
     accento e contrasto alto esattamente come prima.
   - Le funzioni pure (normalizzazione, luminanza, contrasto,
     palette) sono testabili in Node: vedi test.js. Le percentuali
     di miscela qui sotto DEVONO restare identiche a modulo.css
     (test.js lo verifica leggendo il CSS).
   ===================================================================== */
"use strict";

/* ---------- costanti ---------- */
var V22_BG_PREF_KEY = "braciere-impostazioni-v1"; /* chiave esistente */
var V22_BG_PRESETS = [
  { id: "tema",    label: "Tema",            hex: "" },
  { id: "oled",    label: "OLED nero",       hex: "#000000" },
  { id: "notte",   label: "Braciere notte",  hex: "#16110d" },
  { id: "profondo",label: "Scuro profondo",  hex: "#0d0a08" },
  { id: "pergamena",label: "Pergamena",      hex: "#efe4cd" },
  { id: "chiaro",  label: "Chiaro",          hex: "#faf6ec" }
];
/* Miscele superfici: % di bianco (modo scuro) o di bianco/nero
   (modo chiaro) mescolata allo sfondo. Specchio di modulo.css. */
var V22_BG_MIX = {
  scuro:  { bg2: 4,  panel: 6,  panel2: 10, line: 45, line2: 58 },
  chiaro: { bg2: -4, panel: 50, panel2: 24, line: -32, line2: -48 }
  /* negativo = % di nero invece che di bianco */
};
var V22_BG_OLED = {
  bg: "#000000", bg2: "#000000", panel: "#121212", panel2: "#1c1c1c",
  ink: "#f4e9d2", muted: "#b8a482", line: "#2e2e2e", line2: "#454545",
  ember: "#e07a34", emberInk: "#fff6e8"
};
var V22_BG_TARGET = { ink: 7, muted: 4.6, ember: 4.5 };
var V22_BG_TARGET_ALTO = { ink: 10, muted: 7, ember: 4.5 };

/* ---------- funzioni pure: colore ---------- */
/* Accetta "#rrggbb", "rrggbb", "#rgb", "rgb", maiuscole/spazi.
   Ritorna "#rrggbb" minuscolo, "" per vuoto/null, null se invalido. */
function v22BgNormalizza(v) {
  if (v == null) return "";
  var s = String(v).trim().toLowerCase();
  if (!s) return "";
  if (s.charAt(0) === "#") s = s.slice(1);
  if (/^[0-9a-f]{3}$/.test(s))
    s = s.charAt(0) + s.charAt(0) + s.charAt(1) + s.charAt(1) +
        s.charAt(2) + s.charAt(2);
  return /^[0-9a-f]{6}$/.test(s) ? "#" + s : null;
}
function v22BgRgb(hex) {
  var h = v22BgNormalizza(hex);
  if (!h) return null;
  return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16),
          parseInt(h.slice(5, 7), 16)];
}
function v22BgHex(rgb) {
  return "#" + rgb.map(function (c) {
    c = Math.max(0, Math.min(255, Math.round(c)));
    return (c < 16 ? "0" : "") + c.toString(16);
  }).join("");
}
/* Miscela sRGB come color-mix(in srgb, A p%, B): p% di a, resto di b. */
function v22BgMescola(a, b, p) {
  return a.map(function (v, i) {
    return Math.round(v * p / 100 + b[i] * (100 - p) / 100);
  });
}
/* Luminanza relativa WCAG 2.x (0 nero … 1 bianco). */
function v22BgLuminanza(rgb) {
  function lin(c) {
    c = c / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }
  return 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) +
         0.0722 * lin(rgb[2]);
}
/* Rapporto di contrasto WCAG tra due colori [r,g,b]: 1 … 21. */
function v22BgContrasto(a, b) {
  var x = v22BgLuminanza(a), y = v22BgLuminanza(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
function v22BgContrastoHex(a, b) {
  return v22BgContrasto(v22BgRgb(a), v22BgRgb(b));
}

/* ---------- palette derivata ---------- */
function v22BgSuperfici(bgRgb, modo) {
  var m = V22_BG_MIX[modo], W = [255, 255, 255], K = [0, 0, 0];
  function mix(p) {
    return p >= 0 ? v22BgMescola(W, bgRgb, p) : v22BgMescola(K, bgRgb, -p);
  }
  return { bg: bgRgb, bg2: mix(m.bg2), panel: mix(m.panel),
           panel2: mix(m.panel2), line: mix(m.line), line2: mix(m.line2) };
}
/* Colore di testo: tinta dello sfondo spinta verso l'estremo
   (bianco in modo scuro, nero in modo chiaro) il minimo necessario
   a raggiungere il contrasto obiettivo su TUTTE le superfici.
   Se nemmeno l'estremo basta (tonalità intermedia), ritorna
   l'estremo: è il massimo contrasto fisicamente possibile. */
function v22BgTesto(bgRgb, superfici, modo, partenza, obiettivo) {
  var estremo = modo === "scuro" ? [255, 255, 255] : [0, 0, 0];
  var surf = [superfici.bg, superfici.bg2, superfici.panel,
              superfici.panel2];
  function minCon(c) {
    return Math.min.apply(null, surf.map(function (s) {
      return v22BgContrasto(c, s);
    }));
  }
  for (var t = partenza; t <= 100; t++) {
    var c = v22BgMescola(estremo, bgRgb, t);
    if (minCon(c) >= obiettivo) return { rgb: c, t: t, contrasto: minCon(c) };
  }
  var max = estremo.slice();
  return { rgb: max, t: 100, contrasto: minCon(max) };
}
function v22BgPaletteModo(bgRgb, modo, contrastoAlto) {
  var target = contrastoAlto ? V22_BG_TARGET_ALTO : V22_BG_TARGET;
  var sup = v22BgSuperfici(bgRgb, modo);
  var ink = v22BgTesto(bgRgb, sup, modo, modo === "scuro" ? 88 : 84,
                       target.ink);
  var muted = v22BgTesto(bgRgb, sup, modo, 56, target.muted);
  /* Accento di base del modo (valori dei temi scuro/chiaro esistenti),
     spinto verso l'estremo finché è leggibile come testo sulle
     superfici; usato solo senza accento personalizzato. */
  var emberBase = v22BgRgb(modo === "scuro" ? "#e07a34" : "#a8430f");
  var estremo = modo === "scuro" ? [255, 255, 255] : [0, 0, 0];
  var surf = [sup.bg, sup.bg2, sup.panel, sup.panel2];
  var ember = emberBase, emberCon = 0;
  for (var t = 0; t <= 100; t += 2) {
    ember = v22BgMescola(estremo, emberBase, t);
    emberCon = Math.min.apply(null, surf.map(function (s) {
      return v22BgContrasto(ember, s);
    }));
    if (emberCon >= target.ember) break;
  }
  var emberInk = v22BgContrasto([255, 247, 234], ember) >=
                 v22BgContrasto([36, 26, 14], ember)
    ? "#fff7ea" : "#241a0e";
  return {
    modo: modo,
    bg: v22BgHex(sup.bg), bg2: v22BgHex(sup.bg2),
    panel: v22BgHex(sup.panel), panel2: v22BgHex(sup.panel2),
    line: v22BgHex(sup.line), line2: v22BgHex(sup.line2),
    ink: v22BgHex(ink.rgb), muted: v22BgHex(muted.rgb),
    ember: v22BgHex(ember), emberInk: emberInk,
    contrastoInk: ink.contrasto, contrastoMuted: muted.contrasto,
    contrastoEmber: emberCon
  };
}
/* Palette completa per un hex: sceglie scuro/chiaro in base a quale
   modo dà il contrasto minimo migliore (a parità, testo più forte);
   "#000000" è sempre OLED. Ritorna null per ""/invalido. */
function v22BgPalette(hex, contrastoAlto) {
  var h = v22BgNormalizza(hex);
  if (!h) return null;
  if (h === "#000000") {
    var o = V22_BG_OLED, surf = [o.bg, o.bg2, o.panel, o.panel2];
    function minHex(c) {
      return Math.min.apply(null, surf.map(function (s) {
        return v22BgContrastoHex(c, s);
      }));
    }
    return {
      modo: "oled", bg: o.bg, bg2: o.bg2, panel: o.panel,
      panel2: o.panel2, line: o.line, line2: o.line2, ink: o.ink,
      muted: o.muted, ember: o.ember, emberInk: o.emberInk,
      contrastoInk: minHex(o.ink), contrastoMuted: minHex(o.muted),
      contrastoEmber: minHex(o.ember)
    };
  }
  var bg = v22BgRgb(h);
  var scuro = v22BgPaletteModo(bg, "scuro", contrastoAlto);
  var chiaro = v22BgPaletteModo(bg, "chiaro", contrastoAlto);
  function punteggio(p) {
    return Math.min(p.contrastoInk, p.contrastoMuted) +
           p.contrastoInk / 100;
  }
  return punteggio(scuro) >= punteggio(chiaro) ? scuro : chiaro;
}
/* Valutazione per l'interfaccia: leggibile = testo e secondario
   entrambi ≥ 4,5:1 (WCAG AA testo normale) sulle superfici derivate. */
function v22BgValuta(hex, contrastoAlto) {
  var h = v22BgNormalizza(hex);
  if (h === null) return { valido: false };
  if (h === "") return { valido: true, personalizzato: false };
  var p = v22BgPalette(h, contrastoAlto);
  var leggibile = p.contrastoInk >= 4.5 && p.contrastoMuted >= 4.5;
  return {
    valido: true, personalizzato: true, hex: h, modo: p.modo,
    luminanza: v22BgLuminanza(v22BgRgb(h)),
    contrastoInk: p.contrastoInk, contrastoMuted: p.contrastoMuted,
    leggibile: leggibile, palette: p
  };
}
function v22BgFormatoRapporto(n) {
  return n.toFixed(1).replace(".", ",") + ":1";
}
function v22BgMessaggio(hex, contrastoAlto) {
  var v = v22BgValuta(hex, contrastoAlto);
  if (!v.valido) return "Colore non valido: usa un esadecimale come #16110d.";
  if (!v.personalizzato)
    return "Sfondo del tema attivo: cambia con Braciere / Scuro profondo / Chiaro.";
  var base = (v.modo === "oled" ? "OLED nero vero " : "Sfondo ") + v.hex +
    " · testo " + v22BgFormatoRapporto(v.contrastoInk) +
    " · secondario " + v22BgFormatoRapporto(v.contrastoMuted) + ".";
  if (!v.leggibile)
    base += " ⚠ Tonalità intermedia: è il contrasto massimo possibile" +
      " con questo sfondo, sotto il 4,5:1 consigliato. Schiariscilo" +
      " o scuriscilo per leggere meglio.";
  return base;
}

/* ---------- applicazione DOM ---------- */
/* Applica (o rimuove con "") lo sfondo personalizzato.
   opts: { contrastoAlto: bool, accentoPersonalizzato: bool,
           root: elemento (default documentElement) }
   Con accento personalizzato non tocca --ember/--ember2/--ember-ink
   (li governa applyPrefs esistente); senza, li adatta allo sfondo e
   li rimuove al ripristino. Idempotente: sicuro da richiamare a
   ogni applyPrefs / evento storage. */
function v22BgApplica(hex, opts) {
  opts = opts || {};
  var root = opts.root ||
    (typeof document !== "undefined" ? document.documentElement : null);
  if (!root) return null;
  var h = v22BgNormalizza(hex);
  if (!h) { /* "" o invalido: torna al tema, niente residui */
    root.removeAttribute("data-v22-bg");
    ["--v22-bg", "--ink", "--muted"].forEach(function (v) {
      root.style.removeProperty(v);
    });
    if (!opts.accentoPersonalizzato) {
      root.style.removeProperty("--ember");
      root.style.removeProperty("--ember2");
      root.style.removeProperty("--ember-ink");
    }
    return null;
  }
  var p = v22BgPalette(h, opts.contrastoAlto);
  root.setAttribute("data-v22-bg", p.modo);
  root.style.setProperty("--v22-bg", h);
  root.style.setProperty("--ink", p.ink);
  root.style.setProperty("--muted", p.muted);
  if (!opts.accentoPersonalizzato) {
    root.style.setProperty("--ember", p.ember);
    root.style.setProperty("--ember2", p.ember);
    root.style.setProperty("--ember-ink", p.emberInk);
  }
  return p;
}

/* ---------- persistenza (chiave esistente) ---------- */
function v22BgLeggiPrefs() {
  try {
    var p = JSON.parse(window.localStorage.getItem(V22_BG_PREF_KEY) || "{}");
    return v22BgNormalizza(p.bg) || "";
  } catch (e) { return ""; }
}
/* Scrittura di riserva se l'integrazione non passa `scrivi`:
   fonde bg nel JSON esistente senza toccare le altre chiavi.
   ATTENZIONE: senza la patch a DEFAULTS in integrazione.md, il
   prossimo update() dell'app riscriverebbe le prefs senza bg. */
function v22BgScriviPrefs(hex) {
  try {
    var p = JSON.parse(window.localStorage.getItem(V22_BG_PREF_KEY) || "{}");
    p.bg = v22BgNormalizza(hex) || "";
    window.localStorage.setItem(V22_BG_PREF_KEY, JSON.stringify(p));
  } catch (e) {}
}

/* ---------- interfaccia Impostazioni ---------- */
var v22BgUi = null; /* {picker, hex, info, presetBtns, leggi} */
function v22BgSyncUi(hex, contrastoAlto) {
  if (!v22BgUi) return;
  var h = v22BgNormalizza(hex) || "";
  if (h) v22BgUi.picker.value = h;
  if (document.activeElement !== v22BgUi.hex)
    v22BgUi.hex.value = h;
  v22BgUi.hex.removeAttribute("aria-invalid");
  v22BgUi.presetBtns.forEach(function (b) {
    b.setAttribute("aria-pressed",
      (b.getAttribute("data-v22-bg-preset") || "") === h ? "true" : "false");
  });
  v22BgUi.info.textContent = v22BgMessaggio(h, contrastoAlto);
  v22BgUi.info.classList.toggle("v22-bg-warn",
    !!h && !v22BgValuta(h, contrastoAlto).leggibile);
}
/* Inietta i controlli nella card Aspetto, subito dopo la riga
   dell'accento (#setAccent), e li collega.
   opts: { leggi: () => hex, scrivi: (hex) => void,
           contrastoAlto: () => bool }
   Senza opts usa lettura/scrittura diretta sulla chiave esistente.
   Ritorna true se iniettato (o già presente), false senza ancora. */
function v22BgInit(opts) {
  opts = opts || {};
  if (typeof document === "undefined") return false;
  if (document.querySelector("#v22BgRow")) return true;
  var accent = document.querySelector("#setAccent");
  var anchorRow = accent && accent.closest(".setting-row");
  var card = anchorRow && anchorRow.closest(".section-card");
  if (!anchorRow || !card) return false;
  /* ricerca impostazioni: "sfondo/oled" deve trovare la card */
  var kw = card.getAttribute("data-setting") || "";
  if (kw.indexOf("sfondo") < 0)
    card.setAttribute("data-setting", kw + " sfondo oled nero background");

  var leggi = opts.leggi || v22BgLeggiPrefs;
  var scrivi = opts.scrivi || function (hex) {
    v22BgScriviPrefs(hex);
    v22BgApplica(hex, { contrastoAlto: contrastoAlto() });
    v22BgSyncUi(hex, contrastoAlto());
  };
  var contrastoAlto = opts.contrastoAlto || function () {
    return document.documentElement.getAttribute("data-contrast") === "alto";
  };

  var row = document.createElement("div");
  row.className = "setting-row v22-bg-row";
  row.id = "v22BgRow";
  row.innerHTML =
    '<label for="v22BgPicker">Sfondo personalizzato</label>' +
    '<input type="color" id="v22BgPicker" value="#16110d" ' +
      'aria-label="Scegli il colore di sfondo">' +
    '<input type="text" id="v22BgHex" class="v22-bg-hex" ' +
      'placeholder="#16110d" maxlength="7" spellcheck="false" ' +
      'autocomplete="off" aria-label="Colore di sfondo in esadecimale">' +
    '<div class="v22-bg-presets" role="group" ' +
      'aria-label="Preset di sfondo">' +
    V22_BG_PRESETS.map(function (p) {
      var sw = p.hex
        ? '<span class="v22-bg-swatch" style="background:' + p.hex +
          '"></span>'
        : '<span class="v22-bg-swatch v22-bg-swatch-tema"></span>';
      return '<button type="button" class="btn small v22-bg-preset" ' +
        'data-v22-bg-preset="' + p.hex + '" aria-pressed="false">' +
        sw + p.label + "</button>";
    }).join("") +
    "</div>" +
    '<p class="dice-hint v22-bg-info" id="v22BgInfo" ' +
      'aria-live="polite"></p>';
  anchorRow.parentNode.insertBefore(row, anchorRow.nextSibling);

  v22BgUi = {
    picker: row.querySelector("#v22BgPicker"),
    hex: row.querySelector("#v22BgHex"),
    info: row.querySelector("#v22BgInfo"),
    presetBtns: Array.prototype.slice.call(
      row.querySelectorAll("[data-v22-bg-preset]"))
  };

  v22BgUi.picker.addEventListener("input", function () {
    scrivi(v22BgUi.picker.value);
  });
  function hexCommit() {
    var h = v22BgNormalizza(v22BgUi.hex.value);
    if (h === null) {
      v22BgUi.hex.setAttribute("aria-invalid", "true");
      v22BgUi.info.textContent = v22BgMessaggio("invalido");
      v22BgUi.info.classList.add("v22-bg-warn");
      return;
    }
    scrivi(h); /* "" = torna allo sfondo del tema */
  }
  v22BgUi.hex.addEventListener("change", hexCommit);
  v22BgUi.hex.addEventListener("keydown", function (e) {
    if (e.key === "Enter") { e.preventDefault(); hexCommit(); }
  });
  v22BgUi.presetBtns.forEach(function (b) {
    b.addEventListener("click", function () {
      scrivi(b.getAttribute("data-v22-bg-preset") || "");
    });
  });
  /* altre finestre: l'app riapplica via applyPrefs, qui si
     riallineano solo i controlli (idempotente anche da soli) */
  window.addEventListener("storage", function (e) {
    if (e.key !== V22_BG_PREF_KEY) return;
    v22BgSyncUi(leggi(), contrastoAlto());
  });

  v22BgSyncUi(leggi(), contrastoAlto());
  return true;
}

/* ---------- export Node per i test ---------- */
if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    V22_BG_PREF_KEY: V22_BG_PREF_KEY,
    V22_BG_PRESETS: V22_BG_PRESETS,
    V22_BG_MIX: V22_BG_MIX,
    V22_BG_OLED: V22_BG_OLED,
    v22BgNormalizza: v22BgNormalizza,
    v22BgRgb: v22BgRgb,
    v22BgHex: v22BgHex,
    v22BgMescola: v22BgMescola,
    v22BgLuminanza: v22BgLuminanza,
    v22BgContrasto: v22BgContrasto,
    v22BgContrastoHex: v22BgContrastoHex,
    v22BgSuperfici: v22BgSuperfici,
    v22BgPalette: v22BgPalette,
    v22BgValuta: v22BgValuta,
    v22BgMessaggio: v22BgMessaggio,
    v22BgApplica: v22BgApplica
  };
}
/* esposta per la sync aspetto tra finestre (script in fondo) */
try{ window.__braciereBgApplica = v22BgApplica; }catch(e){}
  function bindSettings(){
    var search = $("#settingsSearch");
    if(!search || search.dataset.bound) return;
    search.dataset.bound = "1";
    var prefs = readPrefs();
    applyPrefs(prefs);
    syncControls(prefs);
    var update = function(mut){
      prefs = readPrefs();
      mut(prefs);
      writePrefs(prefs);
      applyPrefs(prefs);
      syncControls(prefs);
    };
    /* 3.0.0 K: controlli sfondo/OLED nella card Aspetto */
    if(typeof v22BgInit === "function")
      v22BgInit({
        leggi: function(){ return readPrefs().bg || ""; },
        scrivi: function(hex){
          update(function(p){ p.bg = hex; });
        },
        contrastoAlto: function(){ return !!readPrefs().contrast; }
      });
    search.addEventListener("input", function(){
      var q = search.value.trim().toLowerCase();
      var any = false;
      $$("#tab-impostazioni [data-setting]").forEach(function(card){
        var hay = (card.getAttribute("data-setting") + " " +
                   card.textContent).toLowerCase();
        var show = !q || hay.indexOf(q) >= 0;
        card.hidden = !show;
        if(show) any = true;
      });
      $("#settingsEmpty").hidden = any;
    });
    [["#setTema","tema"],["#setTesto","testo"],["#setDensita","densita"]]
    .forEach(function(pair){
      var el = $(pair[0]); if(!el) return;
      el.addEventListener("change", function(){
        var t = readTheme();
        t[pair[1]] = el.value;
        applyTheme(t);
      });
    });
    $("#setAccent").addEventListener("input", function(){
      update(function(p){ p.accent = $("#setAccent").value; });
    });
    $("#setAccentReset").addEventListener("click", function(){
      update(function(p){ p.accent = ""; });
    });
    $("#setContrast").addEventListener("change", function(){
      update(function(p){ p.contrast = $("#setContrast").checked; });
    });
    $("#setMotion").addEventListener("change", function(){
      update(function(p){ p.motion = $("#setMotion").checked; });
    });
    $("#setTexture").addEventListener("change", function(){
      update(function(p){ p.texture = $("#setTexture").value; });
    });
    $("#setTextureIntensity").addEventListener("input", function(){
      update(function(p){
        p.textureIntensity = +$("#setTextureIntensity").value; });
    });
    $("#setTokenScale").addEventListener("input", function(){
      update(function(p){ p.tokenScale = +$("#setTokenScale").value; });
    });
    $("#setTokenName").addEventListener("input", function(){
      update(function(p){ p.tokenName = +$("#setTokenName").value; });
    });
    $("#setSide").addEventListener("change", function(){
      update(function(p){ p.side = $("#setSide").value; });
    });
    $("#setSideW").addEventListener("input", function(){
      update(function(p){ p.sideW = +$("#setSideW").value; });
    });
    $("#setSections").addEventListener("click", function(e){
      var up = e.target.closest("[data-section-up]");
      var down = e.target.closest("[data-section-down]");
      if(!up && !down) return;
      var name = (up || down).getAttribute(
        up ? "data-section-up" : "data-section-down");
      update(function(p){
        var i = p.sectionOrder.indexOf(name);
        var j = up ? i - 1 : i + 1;
        if(i < 0 || j < 0 || j >= p.sectionOrder.length) return;
        var tmp = p.sectionOrder[i];
        p.sectionOrder[i] = p.sectionOrder[j];
        p.sectionOrder[j] = tmp;
      });
    });
    $("#setSections").addEventListener("change", function(e){
      var cb = e.target.closest("[data-section-visible]");
      if(!cb) return;
      var name = cb.getAttribute("data-section-visible");
      update(function(p){
        p.hiddenSections = p.hiddenSections.filter(function(x){
          return x !== name;
        });
        if(!cb.checked) p.hiddenSections.push(name);
      });
    });
    /* profili di disposizione */
    var profRow = document.createElement("div");
    profRow.className = "setting-row";
    profRow.innerHTML = "<label>Profilo di disposizione</label>" +
      ["combattimento","esplorazione","preparazione"].map(function(k){
        return '<button type="button" class="btn small" data-layout-profile="' +
          k + '">' + k.charAt(0).toUpperCase() + k.slice(1) + "</button>";
      }).join("");
    var sectionsBox = $("#setSections");
    if(sectionsBox && sectionsBox.parentNode)
      sectionsBox.parentNode.insertBefore(profRow, sectionsBox);
    profRow.addEventListener("click", function(e){
      var b = e.target.closest("[data-layout-profile]");
      if(!b) return;
      var prof = PROFILES[b.getAttribute("data-layout-profile")];
      update(function(p){
        p.sectionOrder = prof.order.slice();
        p.hiddenSections = prof.hidden.slice();
        p.sideW = prof.sideW;
        p.side = prof.side;
      });
      if(typeof showGlobalToast === "function")
        showGlobalToast("Profilo «" + b.textContent +
          "» applicato: ordine sezioni e pannello aggiornati.");
    });
    $("#setDiceSound").addEventListener("change", function(){
      state.diceSound = $("#setDiceSound").checked;
      save();
      var btn = $("#diceSoundBtn");
      if(btn) btn.setAttribute("aria-pressed",
        state.diceSound ? "true" : "false");
      var lbl = $("#diceSoundLbl");
      if(lbl) lbl.textContent = state.diceSound
        ? "Suono attivo" : "Suono spento";
    });
    $("#setDiceShake").addEventListener("change", function(){
      /* 4.2: usa lo stesso percorso del pulsante nella sezione Dadi:
         attiva/disattiva davvero il listener devicemotion e aggiorna
         pulsante e checkbox. */
      var want = $("#setDiceShake").checked;
      if(typeof setShake === "function") setShake(want, true);
      else { state.diceShake = want; save(); }
    });
    $("#setAutosave").addEventListener("change", function(){
      state.autosaveOn = $("#setAutosave").checked;
      var t = $("#autosaveToggle");
      if(t) t.checked = state.autosaveOn;
      save();
    });
    $("#setOpenDice").addEventListener("click", function(){
      setView("dadi");
    });
    $("#setDetachDice").addEventListener("click", function(){
      if(typeof detach === "function") detach("dadi");
    });
    $("#setOpenArchive").addEventListener("click", function(){
      setView("archivio");
    });
    $("#setOpenSession").addEventListener("click", function(){
      if(window.__braciereOpenSessionCard)
        window.__braciereOpenSessionCard();
      else setView("archivio");
    });
    $("#setCheckUpdate").addEventListener("click", function(){
      setView("archivio");
      var btn = $("#updateCheckBtn");
      if(btn){
        btn.scrollIntoView({ behavior: "smooth", block: "center" });
        btn.click();
      }
    });
    $("#setOpenLicenses").addEventListener("click", function(){
      setView("archivio");
      setTimeout(function(){
        var card = $("#licenseCard");
        if(card) card.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 80);
    });
    $("#setReset").addEventListener("click", function(){
      var doReset = function(){
        writePrefs(JSON.parse(JSON.stringify(DEFAULTS)));
        applyTheme({ tema: "braciere", testo: "normale",
                     densita: "comoda" });
        prefs = readPrefs();
        applyPrefs(prefs);
        syncControls(prefs);
        if(typeof showGlobalToast === "function")
          showGlobalToast("Impostazioni predefinite ripristinate. " +
            "Dati di gioco intatti.");
      };
      if(typeof confirmDialog === "function")
        confirmDialog("Ripristinare le impostazioni?",
          "Aspetto e interfaccia tornano ai valori predefiniti su " +
          "questo dispositivo. Campagne e schede non vengono toccate.",
          "Ripristina").then(function(ok){ if(ok) doReset(); });
      else doReset();
    });
    document.addEventListener("keydown", function(e){
      if((e.ctrlKey || e.metaKey) && e.key === ","){
        e.preventDefault();
        setView("impostazioni");
      }
    });
    window.addEventListener("storage", function(e){
      if(e.key === PREF_KEY){
        prefs = readPrefs();
        applyPrefs(prefs);
        syncControls(prefs);
      }
      if(e.key === THEME_KEY){
        var t = readTheme();
        applyTheme({ tema: t.tema || "braciere",
                     testo: t.testo || "normale",
                     densita: t.densita || "comoda" });
      }
    });
  }

  /* ---------- fazioni e orologi di minaccia ---------- */
  function renderFactions(){
    var box = $("#factionList");
    if(!box) return;
    var list = state.factions || [];
    box.innerHTML = list.length ? list.map(function(f){
      var pips = "";
      for(var i = 0; i < f.max; i++)
        pips += '<button type="button" class="pip' +
          (i < f.clock ? " full" : "") + '" data-faction-pip="' +
          esc(f.id) + '" data-pip="' + i + '" aria-label="Orologio ' +
          esc(f.name) + ": " + f.clock + " su " + f.max + '"></button>';
      return '<div class="faction-item"><span class="nm">' + esc(f.name) +
        "<small>" + esc(f.goal || "Obiettivo non detto") +
        (f.clock >= f.max ? " · ⚠ ORLOGIO PIENO" : "") + "</small></span>" +
        '<span class="clock-pips">' + pips + "</span>" +
        "<b>" + f.clock + "/" + f.max + "</b>" +
        '<button type="button" class="btn small" data-faction-adv="' +
        esc(f.id) + '">Avanza</button>' +
        '<button type="button" class="btn small" data-faction-share="' +
        esc(f.id) + '" aria-pressed="' + (f.shared ? "true" : "false") +
        '">' + (f.shared ? "Visibile ai giocatori" : "Solo DM") + "</button>" +
        '<button type="button" class="btn small danger" data-faction-del="' +
        esc(f.id) + '">Elimina</button></div>';
    }).join("")
      : '<p class="dice-hint">Nessuna fazione: aggiungine una con il ' +
        'suo obiettivo. Ogni spunta avvicina la minaccia; a orologio ' +
        'pieno, succede qualcosa.</p>';
  }
  window.__braciereRenderFactions = renderFactions;
  function bindFactions(){
    var add = $("#factionAddBtn");
    if(!add || add.dataset.bound) return;
    add.dataset.bound = "1";
    add.addEventListener("click", function(){
      var name = $("#factionName").value.trim();
      if(!name){ $("#factionName").focus(); return; }
      if(!Array.isArray(state.factions)) state.factions = [];
      if(state.factions.length >= 40){
        showGlobalToast("Al massimo 40 fazioni.", true); return;
      }
      state.factions.push({
        id: uid(), name: name.slice(0, 80),
        goal: $("#factionGoal").value.trim().slice(0, 300),
        notes: "", clock: 0, max: 6, shared: false
      });
      $("#factionName").value = ""; $("#factionGoal").value = "";
      save(); renderFactions();
    });
    $("#factionList").addEventListener("click", function(e){
      var pip = e.target.closest("[data-faction-pip]");
      var adv = e.target.closest("[data-faction-adv]");
      var share = e.target.closest("[data-faction-share]");
      var del = e.target.closest("[data-faction-del]");
      var btn = pip || adv || share || del;
      if(!btn) return;
      var id = btn.getAttribute("data-faction-pip") ||
               btn.getAttribute("data-faction-adv") ||
               btn.getAttribute("data-faction-share") ||
               btn.getAttribute("data-faction-del");
      var f = (state.factions || []).filter(function(x){
        return x.id === id; })[0];
      if(!f) return;
      if(pip) f.clock = +pip.getAttribute("data-pip") < f.clock
        ? +pip.getAttribute("data-pip")
        : +pip.getAttribute("data-pip") + 1;
      else if(adv){
        f.clock = Math.min(f.max, f.clock + 1);
        if(f.clock >= f.max && typeof showGlobalToast === "function")
          showGlobalToast("⚠ Orologio pieno: " + f.name + " — " +
            (f.goal || "la minaccia si compie!"), true);
      }
      else if(share) f.shared = !f.shared;
      else if(del){
        var idx = state.factions.indexOf(f);
        state.factions.splice(idx, 1);
        save(); renderFactions();
        if(window.__braciereUndo) window.__braciereUndo(
          "Fazione «" + f.name + "» eliminata.", function(){
            state.factions.splice(Math.min(idx, state.factions.length), 0, f);
            save(); renderFactions();
          });
        return;
      }
      save(); renderFactions();
      if(typeof publishPlayerSnapshot === "function")
        publishPlayerSnapshot(true);
    });
  }

  /* ---------- negozio e bottino ---------- */
  function lootChar(){
    var sel = $("#lootChar");
    var id = sel ? sel.value : "";
    return (state.characters || []).filter(function(c){
      return c.id === id; })[0] || (state.characters || [])[0] || null;
  }
  function renderLoot(){
    var box = $("#lootList"), sel = $("#lootChar");
    if(!box || !sel) return;
    var current = sel.value;
    sel.innerHTML = (state.characters || []).map(function(c){
      return '<option value="' + esc(c.id) + '">' + esc(c.name) +
        " (" + (c.gold || 0) + " mo)</option>";
    }).join("");
    if(current) sel.value = current;
    var c = lootChar();
    var goldLine = $("#lootGoldLine");
    if(goldLine) goldLine.textContent = c
      ? c.name + " ha " + (c.gold || 0) + " monete d'oro."
      : "Nessun personaggio.";
    var list = state.loot || [];
    box.innerHTML = list.length ? list.map(function(it){
      return '<div class="loot-item"><span class="nm">' + esc(it.name) +
        "<small>" + it.price + " mo · quantità " + it.qty +
        (it.note ? " · " + esc(it.note) : "") + "</small></span>" +
        '<button type="button" class="btn small primary" data-loot-buy="' +
        esc(it.id) + '"' + (it.qty <= 0 ? " disabled" : "") +
        ">Compra</button>" +
        '<button type="button" class="btn small" data-loot-give="' +
        esc(it.id) + '"' + (it.qty <= 0 ? " disabled" : "") +
        ">Assegna gratis</button>" +
        '<button type="button" class="btn small danger" data-loot-del="' +
        esc(it.id) + '">Togli</button></div>';
    }).join("")
      : '<p class="dice-hint">Negozio vuoto: metti in vendita o nel ' +
        'bottino pozioni, armi, oggetti magici…</p>';
  }
  window.__braciereRenderLoot = renderLoot;
  /* Catalogo oggetti 5.0 (179) dietro lo stesso campo nome:
     suggerimenti nativi (datalist) con categoria/prezzo/tema; nome
     esatto dal catalogo riempie prezzo e nota, inserimento manuale
     invariato. Nessun controllo nuovo, nessuna classe nuova. */
  function lootCatalog(){
    var c = window.__braciereContenuti50;
    return (c && Array.isArray(c.oggetti)) ? c.oggetti : [];
  }
  function lootCatalogFind(name){
    var q = String(name || "").trim().toLowerCase();
    return lootCatalog().filter(function(o){
      return o.name.toLowerCase() === q; })[0] || null;
  }
  window.__braciereOggettiCatalogo = lootCatalog;
  function bindLoot(){
    var add = $("#lootAddBtn");
    if(!add || add.dataset.bound) return;
    add.dataset.bound = "1";
    var nameInp = $("#lootName");
    if(nameInp && lootCatalog().length && !$("#lootCatalogList")){
      var dl = document.createElement("datalist");
      dl.id = "lootCatalogList";
      dl.innerHTML = lootCatalog().map(function(o){
        return '<option value="' + esc(o.name) + '" label="' +
          esc(o.categoria + " · " + o.price + " mo · " + o.rarita +
              (o.tema === "cyberpunk" ? " · cyberpunk" : "")) +
          '"></option>';
      }).join("");
      nameInp.parentNode.appendChild(dl);
      nameInp.setAttribute("list", "lootCatalogList");
      nameInp.addEventListener("input", function(){
        var hit = lootCatalogFind(nameInp.value);
        if(hit) $("#lootPrice").value = hit.price;
      });
    }
    add.addEventListener("click", function(){
      var name = $("#lootName").value.trim();
      if(!name){ $("#lootName").focus(); return; }
      if(!Array.isArray(state.loot)) state.loot = [];
      if(state.loot.length >= 100){
        showGlobalToast("Al massimo 100 oggetti in negozio/bottino.", true);
        return;
      }
      state.loot.push({
        id: uid(), name: name.slice(0, 80),
        price: Math.max(0, Math.min(9999999,
          Math.round(+$("#lootPrice").value || 0))),
        qty: Math.max(1, Math.min(999,
          Math.floor(+$("#lootQty").value || 1))),
        note: (lootCatalogFind(name) || {}).note || ""
      });
      $("#lootName").value = "";
      save(); renderLoot();
    });
    $("#lootChar").addEventListener("change", renderLoot);
    $("#lootList").addEventListener("click", function(e){
      var buy = e.target.closest("[data-loot-buy]");
      var give = e.target.closest("[data-loot-give]");
      var del = e.target.closest("[data-loot-del]");
      var btn = buy || give || del;
      if(!btn) return;
      var id = btn.getAttribute("data-loot-buy") ||
               btn.getAttribute("data-loot-give") ||
               btn.getAttribute("data-loot-del");
      var it = (state.loot || []).filter(function(x){
        return x.id === id; })[0];
      if(!it) return;
      if(del){
        var idx = state.loot.indexOf(it);
        state.loot.splice(idx, 1);
        save(); renderLoot();
        if(window.__braciereUndo) window.__braciereUndo(
          "«" + it.name + "» tolto dal negozio.", function(){
            state.loot.splice(Math.min(idx, state.loot.length), 0, it);
            save(); renderLoot();
          });
        return;
      }
      var c = lootChar();
      if(!c || it.qty <= 0) return;
      if(buy && (c.gold || 0) < it.price){
        showGlobalToast(c.name + " ha " + (c.gold || 0) +
          " mo, ma «" + it.name + "» costa " + it.price + " mo.", true);
        return;
      }
      if(!Array.isArray(c.inventory)) c.inventory = [];
      var owned = c.inventory.filter(function(x){
        return x.name.toLowerCase() === it.name.toLowerCase(); })[0];
      if(!owned && c.inventory.length >= 100){
        showGlobalToast("Inventario di " + c.name +
          " pieno (100 voci): libera spazio prima.", true);
        return;
      }
      if(buy) c.gold = (c.gold || 0) - it.price;
      it.qty--;
      if(owned) owned.qty = Math.min(999, (owned.qty || 1) + 1);
      else c.inventory.push({ name: it.name, qty: 1, note: "" });
      save(); renderLoot();
      if(typeof publishPlayerSnapshot === "function")
        publishPlayerSnapshot(true);
      showGlobalToast("«" + it.name + "» " +
        (buy ? "comprato da " : "assegnato a ") + c.name +
        (buy ? " per " + it.price + " mo" : "") + ".");
    });
  }

  /* condizioni a scadenza dall'iniziativa */
  function bindCondTimer(){
    var list = $("#initList");
    if(!list || list.dataset.condBound) return;
    list.dataset.condBound = "1";
    list.addEventListener("click", function(e){
      if(!e.altKey) return;
      var row = e.target.closest(".init-row");
      if(!row) return;
      /* capture + stopImmediate: niente Leg./Res./selezione insieme */
      e.preventDefault(); e.stopImmediatePropagation();
      var nameEl = row.querySelector("[data-init-select], .rname, button");
      var entries = (typeof sortedInitiative === "function")
        ? sortedInitiative() : [];
      var idx = Array.prototype.indexOf.call(list.children, row);
      var entry = entries[idx];
      if(!entry) return;
      var ent = entry.charId
        ? state.characters.filter(function(x){ return x.id === entry.charId; })[0]
        : entry.creatureId
          ? state.creatures.filter(function(x){ return x.id === entry.creatureId; })[0]
          : null;
      if(!ent || !ent.conditions || !ent.conditions.length){
        showGlobalToast("Nessuna condizione attiva su " +
          (ent ? ent.name : entry.name) +
          ": applicala dalla scheda/pedina, poi Alt+clic qui per la scadenza.", true);
        return;
      }
      var cond = ent.conditions[0];
      if(!entry.condRounds) entry.condRounds = {};
      var cur = entry.condRounds[cond] || 0;
      var next = cur === 0 ? 1 : cur === 1 ? 3 : cur === 3 ? 10 : 0;
      if(next) entry.condRounds[cond] = next;
      else delete entry.condRounds[cond];
      save();
      if(typeof renderInitiative === "function") renderInitiative();
      showGlobalToast(next
        ? "«" + cond + "» su " + ent.name + " scade tra " + next +
          " round (Alt+clic per cambiare)."
        : "«" + cond + "» su " + ent.name + " senza scadenza.");
    }, true);
  }

  function init(){
    bindSettings();
    bindFactions();
    bindLoot();
    bindCondTimer();
    renderFactions();
    renderLoot();
  }
  if(document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", init);
  else init();
})();
