
/* Braciere 3.0 slice-f.js */
/* =====================================================================
   Braciere 3.0 — Slice F: richieste extra RoblixPew.
   LAYER ADDITIVO: incollare come ultimo <script> prima di </body>
   in index.html (2.2.0). Non modifica il sorgente: aggancia hook
   reali esistenti e aggiunge UI/CSS propri (prefisso f30-).
     1) Dimensione pedina evidente: slider pedina selezionata
        (#tokenQuick) + slider globale in Impostazioni agganciato
        alla preferenza vera (braciere-impostazioni-v1.tokenScale,
        window.__braciereTokenScale, tokenSize()/positionTokens()).
        La scala per-pedina vive in localStorage separato (lo
        sanitize 2.2.0 scarterebbe campi nuovi in `state`).
     2) Fix CSS scheda personaggio: Ritratto/Togli mai sovrapposti
        a Sottoclasse, select leggibili in tema scuro/OLED,
        griglie responsive (auto-fit/minmax).
     3) Condizioni in vista giocatori: accecato oscura la mappa,
        oscurità/penombra con scurovisione e luce per personaggio,
        invisibile quasi trasparente, DM disattiva per personaggio.
        Overlay snapshot-safe: buildPlayerSnapshot viene avvolto
        aggiungendo SOLO sliceF {vision, clock, calendar} (id +
        impostazioni di vista, nessun segreto). È un effetto
        visivo, non una barriera di sicurezza (vedi note).
     4) Dadi: il tasto dado PREPARA senza lanciare (click ripetuti
        aggiungono dadi), tieni premuto e agita -> rilascia e
        lancia con la fisica esistente (doRoll + opts.throw da
        BraciereDiceGesture.releaseThrow: solo spawn/velocità,
        nessun risultato pre-deciso), pulsante «Lancia» esplicito,
        impostazione comportamento (prepara/immediato/solo-lancia).
     5) Sezione Campagne dedicata + autosave configurabile con
        indicatore compatto e backup di versioni locali a
        rotazione; barra campagna grossa collassata di default.
     6) Iniziativa+Sessione unificate in navigazione: voce
        Iniziativa nascosta, ogni rimando (anche tasto 5 e palette)
        va a Sessione. La finestra staccata #panel=iniziativa
        resta funzionante.
     7) Ricerca fuzzy con sinonimi IT/EN e tolleranza ai refusi:
        pannello «Ricerca intelligente» + suggerimenti agganciati
        agli input esistenti Guida/Magie/Mostri e alla palette
        globale Ctrl/Cmd+K.
     8) Orologio di mondo: widget sulla mappa (data/giorno, avanza),
        calendario personalizzabile, finestra staccabile via
        #panel=orologio (hash proprio: il boot 2.2.0 non lo
        riconosce come pannello, lo gestisce questo layer).
   Preferenze: localStorage "braciere-slice-f-v1" (separato);
   backup versioni: "braciere-slice-f-backups-v1".
   ===================================================================== */
(function () {
  "use strict";
  var G = typeof window !== "undefined" ? window : globalThis;
  if (G.__braciere30F) return;
  G.__braciere30F = true;

  var PREF_KEY = "braciere-slice-f-v1";
  var BACKUP_KEY = "braciere-slice-f-backups-v1";
  var SETTINGS_KEY = "braciere-impostazioni-v1"; /* esistente */
  var SNAPSHOT_KEY = "braciere-vista-giocatori-v1"; /* esistente */
  var STORE_KEY = "braciere-tavolo-v1"; /* esistente */
  var BACKUP_MAX_CHARS = 1500000;

  /* ================= utilità pure (testabili) ================= */
  function clamp(v, a, b) {
    v = +v; if (!isFinite(v)) v = a;
    return v < a ? a : (v > b ? b : v);
  }
  function isNum(v) { return typeof v === "number" && isFinite(v); }
  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;")
      .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function normText(t) {
    return String(t == null ? "" : t).toLowerCase()
      .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .replace(/['’]/g, " ").replace(/[^a-z0-9 ]+/g, " ")
      .replace(/\s+/g, " ").trim();
  }
  function hashStr(s) {
    var h = 0x811c9dc5;
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = (h * 0x01000193) >>> 0;
    }
    return h.toString(36) + ":" + s.length;
  }

  /* ---------- 1) scala pedine ---------- */
  function clampTokenScalePct(v) { return Math.round(clamp(v, 40, 300)); }
  function clampGlobalTokenScalePct(v) {
    /* stesso intervallo della preferenza vera 2.2.0 (70–150) */
    return Math.round(clamp(v, 70, 150));
  }
  function tokenDiscSize(basePx, scalePct) {
    return Math.max(12, Math.round(basePx * clampTokenScalePct(scalePct) / 100));
  }

  /* ---------- 3) visione / condizioni ---------- */
  var AMBIENTS = ["luce", "penombra", "oscurita"];
  function sanitizeVision(raw) {
    raw = (raw && typeof raw === "object") ? raw : {};
    return {
      enabled: raw.enabled !== false,
      ambient: AMBIENTS.indexOf(raw.ambient) >= 0 ? raw.ambient : "luce",
      darkvisionM: clamp(raw.darkvisionM, 0, 60),
      lightM: clamp(raw.lightM, 0, 60)
    };
  }
  /* Effetto visivo per un personaggio in vista giocatori.
     conditions: array snapshot (es. ["Accecato","Invisibile"]).
     Ritorna {mode, clearM, dimM, opacity, label}: clearM = raggio
     visto bene, dimM = raggio visto in penombra (scurovisione). */
  function visionEffect(conditions, vision) {
    var v = sanitizeVision(vision);
    var conds = Array.isArray(conditions) ? conditions : [];
    if (!v.enabled)
      return { mode: "none", clearM: 0, dimM: 0, opacity: 0,
               label: "", disabled: true };
    if (conds.indexOf("Accecato") >= 0)
      return { mode: "blinded", clearM: 0, dimM: 3, opacity: 0.96,
               label: "Accecato: non vedi la mappa" };
    if (v.ambient === "oscurita") {
      var clear = Math.max(v.lightM, 0);
      var dim = Math.max(v.darkvisionM, clear);
      if (!clear && !dim)
        return { mode: "dark", clearM: 0, dimM: 0, opacity: 0.94,
                 label: "Oscurità: senza luce né scurovisione non vedi" };
      return { mode: "dark", clearM: clear, dimM: dim, opacity: 0.92,
               label: "Oscurità" +
                 (v.lightM ? " · luce " + v.lightM + " m" : "") +
                 (v.darkvisionM ? " · scurovisione " + v.darkvisionM + " m" : "") };
    }
    if (v.ambient === "penombra") {
      var reach = Math.max(v.lightM, v.darkvisionM);
      return { mode: "dim", clearM: reach, dimM: reach, opacity: 0.55,
               label: "Penombra" +
                 (reach ? " · vedi bene entro " + reach + " m" : "") };
    }
    return { mode: "none", clearM: 0, dimM: 0, opacity: 0, label: "" };
  }
  function isInvisibleToken(token) {
    return !!(token && Array.isArray(token.conditions) &&
      token.conditions.indexOf("Invisibile") >= 0);
  }

  /* ---------- 4) dadi: preparazione ---------- */
  var DICE_MODES = ["prepara", "solo-lancia"];
  function prepareDie(current, sides) {
    sides = Math.round(clamp(sides, 2, 1000));
    if (current && current.sides === sides && !current.formula)
      return { sides: sides, count: Math.min(24, (current.count || 1) + 1),
               formula: "" };
    return { sides: sides, count: 1, formula: "" };
  }
  function prepareFormula(formula) {
    var f = String(formula || "").trim().replace(/\s+/g, "");
    if (!f) return null;
    var m = /^(\d+)d(\d+)$/i.exec(f);
    if (m) return { sides: clamp(+m[2], 2, 1000),
                    count: clamp(+m[1], 1, 24), formula: "" };
    return { sides: 0, count: 0, formula: f };
  }
  function preparedFormula(prep) {
    if (!prep) return "";
    if (prep.formula) return prep.formula;
    return (prep.count || 1) + "d" + prep.sides;
  }
  /* Energia di agitazione da campioni {x,y,t}: somma delle
     variazioni di velocità con decadimento, tetto 3 (come il
     tracker del modulo G, ma in pixel: serve solo a dosare lo
     spawn, mai il risultato). */
  function shakeEnergy(samples, now) {
    if (!Array.isArray(samples) || samples.length < 2) return 0;
    var energy = 0, pvx = 0, pvy = 0;
    for (var i = 1; i < samples.length; i++) {
      var dt = Math.max(8, samples[i].t - samples[i - 1].t) / 1000;
      var vx = (samples[i].x - samples[i - 1].x) / dt;
      var vy = (samples[i].y - samples[i - 1].y) / dt;
      var dv = Math.sqrt((vx - pvx) * (vx - pvx) + (vy - pvy) * (vy - pvy));
      energy = clamp(energy * Math.exp(-dt * 1.6) + dv * 0.0016, 0, 3);
      pvx = vx; pvy = vy;
    }
    var last = samples[samples.length - 1];
    var idle = Math.max(0, (now || last.t) - last.t) / 1000;
    return clamp(energy * Math.exp(-idle * 1.6), 0, 3);
  }

  /* ---------- 5) backup versioni locali ---------- */
  function pruneBackups(list, maxCount, maxChars) {
    var out = (Array.isArray(list) ? list : [])
      .filter(function (b) { return b && typeof b.json === "string"; })
      .slice()
      .sort(function (a, b) { return (b.at || 0) - (a.at || 0); });
    out = out.slice(0, Math.max(1, Math.round(maxCount) || 5));
    var total = 0, kept = [];
    for (var i = 0; i < out.length; i++) {
      total += out[i].json.length;
      if (kept.length && total > maxChars) break;
      kept.push(out[i]);
    }
    return kept;
  }
  function backupDue(lastAt, intervalMin, changed, now) {
    if (!changed) return false;
    if (!(intervalMin > 0)) return false;
    return (now - (lastAt || 0)) >= intervalMin * 60000;
  }

  /* ---------- 6) navigazione unificata ---------- */
  function remapView(name) { return name === "iniziativa" ? "sessione" : name; }

  /* ---------- 7) ricerca fuzzy + sinonimi IT/EN ---------- */
  var SYNONYMS = {
    /* EN -> IT (termini di gioco e nomi comuni) */
    "fireball": ["palla di fuoco"], "fire": ["fuoco"],
    "healing": ["cura", "guarire", "guaritrice"],
    "cure": ["cura ferite"], "heal": ["cura"],
    "shield": ["scudo"], "invisibility": ["invisibilita", "invisibile"],
    "invisible": ["invisibile", "invisibilita"],
    "darkness": ["oscurita"], "darkvision": ["scurovisione"],
    "light": ["luce"], "fly": ["volare", "volo"],
    "sleep": ["sonno"], "charm": ["charme", "affascinato"],
    "lightning": ["fulmine"], "thunder": ["tuono", "tonante"],
    "magic missile": ["dardo incantato"],
    "mage hand": ["mano magica"], "prestidigitation": ["prestidigitazione"],
    "dragon": ["drago"], "goblin": ["goblin"], "undead": ["non morto"],
    "skeleton": ["scheletro"], "zombie": ["zombie"],
    "vampire": ["vampiro"], "werewolf": ["lupo mannaro"],
    "gold": ["oro", "monete"], "money": ["monete", "oro", "prezzi"],
    "price": ["prezzo", "prezzi", "costo"], "shop": ["negozio", "mercante"],
    "rest": ["riposo"], "long rest": ["riposo lungo"],
    "short rest": ["riposo breve"], "condition": ["condizione", "condizioni"],
    "blinded": ["accecato"], "poisoned": ["avvelenato"],
    "stunned": ["stordito"], "paralyzed": ["paralizzato"],
    "prone": ["prono"], "frightened": ["spaventato"],
    "initiative": ["iniziativa"], "turn": ["turno"],
    "spell": ["incantesimo", "magia"], "monster": ["mostro"],
    "trap": ["trappola"], "potion": ["pozione"],
    "king": ["re", "regina", "nobile"], "tavern": ["locanda", "taverna"],
    "inn": ["locanda"], "quest": ["missione", "incarico"],
    "loot": ["bottino", "tesoro"], "treasure": ["tesoro", "bottino"],
    "level up": ["livello", "esperienza"],
    "saving throw": ["tiro salvezza", "salvezza"],
    "armor class": ["classe armatura"],
    /* IT -> IT (varianti e parole vicine) */
    "soldi": ["monete", "oro"], "denaro": ["monete", "oro"],
    "prezzi": ["prezzo", "costo"], "costo": ["prezzo"],
    "guarigione": ["cura", "guaritrice"], "curare": ["cura"],
    "cieco": ["accecato"], "buio": ["oscurita"],
    "vedere al buio": ["scurovisione"], "volo": ["volare"],
    "fulmini": ["fulmine"], "fiamme": ["fuoco"],
    "scheletri": ["scheletro"], "draghi": ["drago"],
    "locanda": ["taverna"], "taverna": ["locanda"],
    "riposare": ["riposo"], "dormire": ["riposo", "sonno"],
    "veleno": ["avvelenato"], "paura": ["spaventato"],
    "caduto": ["prono"], "turni": ["turno", "iniziativa"]
  };
  function expandQuery(query) {
    var q = normText(query);
    var out = q ? [q] : [];
    Object.keys(SYNONYMS).forEach(function (k) {
      var nk = normText(k);
      if (q === nk || q.split(" ").indexOf(nk) >= 0 ||
          (nk.indexOf(" ") > 0 && q.indexOf(nk) >= 0)) {
        SYNONYMS[k].forEach(function (s) {
          var ns = normText(s);
          if (out.indexOf(ns) < 0) out.push(ns);
        });
      }
    });
    /* sinonimi inversi: cercando il termine IT si trova anche l'EN */
    Object.keys(SYNONYMS).forEach(function (k) {
      SYNONYMS[k].forEach(function (s) {
        if (normText(s) === q && out.indexOf(normText(k)) < 0)
          out.push(normText(k));
      });
    });
    return out;
  }
  function levenshtein(a, b, cap) {
    a = String(a); b = String(b);
    if (Math.abs(a.length - b.length) > cap) return cap + 1;
    var prev = [], cur = [], i, j;
    for (j = 0; j <= b.length; j++) prev[j] = j;
    for (i = 1; i <= a.length; i++) {
      cur[0] = i;
      var rowMin = cur[0];
      for (j = 1; j <= b.length; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1,
          prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (cur[j] < rowMin) rowMin = cur[j];
      }
      if (rowMin > cap) return cap + 1;
      var tmp = prev; prev = cur; cur = tmp;
    }
    return prev[b.length];
  }
  /* Punteggio 0..100 di un token query contro un testo normalizzato:
     esatto/sottostringa > prefisso di parola > refuso (Levenshtein
     proporzionale alla lunghezza). */
  function tokenScore(token, hayNorm) {
    if (!token || !hayNorm) return 0;
    if (hayNorm === token) return 100;
    var words = hayNorm.split(" ");
    var best = 0;
    if (hayNorm.indexOf(token) >= 0) best = 78;
    for (var i = 0; i < words.length; i++) {
      var w = words[i];
      if (w === token) return 96;
      if (w.indexOf(token) === 0 && token.length >= 2)
        best = Math.max(best, 86 - Math.min(10, w.length - token.length));
      else if (token.length >= 4) {
        var cap = token.length >= 8 ? 3 : (token.length >= 6 ? 2 : 1);
        var d = levenshtein(token, w, cap);
        if (d <= cap) best = Math.max(best, 72 - d * 9);
        /* refuso anche dentro parole lunghe (prefisso quasi giusto) */
        if (w.length > token.length + 2) {
          var d2 = levenshtein(token, w.slice(0, token.length), cap);
          if (d2 <= cap) best = Math.max(best, 64 - d2 * 9);
        }
      }
    }
    return best;
  }
  /* items: [{title, hint, kind, keywords}] -> [{item, score}] */
  function fuzzySearch(items, query, limit) {
    var expansions = expandQuery(query);
    if (!expansions.length) return [];
    var scored = [];
    (items || []).forEach(function (item) {
      var title = normText(item.title);
      var hay = normText((item.title || "") + " " + (item.hint || "") +
        " " + (item.keywords || ""));
      var best = 0;
      expansions.forEach(function (exp, ei) {
        var tokens = exp.split(" ").filter(Boolean);
        if (!tokens.length) return;
        var sum = 0, ok = true;
        tokens.forEach(function (t) {
          var s = Math.max(tokenScore(t, title),
            Math.round(tokenScore(t, hay) * 0.82));
          if (s < 42) ok = false;
          sum += s;
        });
        if (!ok) return;
        var score = sum / tokens.length - (ei ? 4 : 0);
        if (title.indexOf(exp) === 0) score += 8;
        if (score > best) best = score;
      });
      if (best >= 42) scored.push({ item: item, score: Math.round(best) });
    });
    scored.sort(function (a, b) {
      return b.score - a.score ||
        String(a.item.title).localeCompare(String(b.item.title));
    });
    return scored.slice(0, limit || 14);
  }

  /* ---------- 8) calendario personalizzabile ---------- */
  var DEFAULT_CALENDAR = {
    monthsText: "Gennaio:31, Febbraio:28, Marzo:31, Aprile:30, " +
      "Maggio:31, Giugno:30, Luglio:31, Agosto:31, Settembre:30, " +
      "Ottobre:31, Novembre:30, Dicembre:31",
    weekdaysText: "Lunedì, Martedì, Mercoledì, Giovedì, Venerdì, " +
      "Sabato, Domenica",
    startYear: 1, era: "", weekdayOffset: 0
  };
  function parseCalendar(raw) {
    raw = (raw && typeof raw === "object") ? raw : {};
    var monthsText = typeof raw.monthsText === "string" && raw.monthsText.trim()
      ? raw.monthsText : DEFAULT_CALENDAR.monthsText;
    var months = monthsText.split(",").map(function (part) {
      var m = /^\s*(.+?)\s*[:x×]\s*(\d+)\s*$/.exec(part);
      if (m) return { name: m[1].slice(0, 40),
                      days: Math.round(clamp(+m[2], 1, 366)) };
      var name = part.trim();
      return name ? { name: name.slice(0, 40), days: 30 } : null;
    }).filter(Boolean).slice(0, 24);
    if (!months.length) months = [{ name: "Mese", days: 30 }];
    var weekdaysText = typeof raw.weekdaysText === "string" &&
      raw.weekdaysText.trim() ? raw.weekdaysText
      : DEFAULT_CALENDAR.weekdaysText;
    var weekdays = weekdaysText.split(",")
      .map(function (s) { return s.trim().slice(0, 30); })
      .filter(Boolean).slice(0, 14);
    if (!weekdays.length) weekdays = ["Giorno"];
    return {
      months: months, weekdays: weekdays,
      monthsText: monthsText, weekdaysText: weekdaysText,
      startYear: isNum(+raw.startYear) && raw.startYear !== "" &&
        raw.startYear != null
        ? Math.round(clamp(+raw.startYear, -9999, 99999)) : 1,
      era: String(raw.era || "").slice(0, 24),
      weekdayOffset: Math.round(clamp(raw.weekdayOffset, 0, 13))
    };
  }
  /* day: state.clock.day (1 = primo giorno), minutes 0..1439 */
  function formatCalendarDate(day, minutes, calendar) {
    var cal = parseCalendar(calendar);
    var yearDays = cal.months.reduce(function (a, m) { return a + m.days; }, 0);
    var abs = Math.max(1, Math.round(day) || 1);
    var year = cal.startYear + Math.floor((abs - 1) / yearDays);
    var rest = (abs - 1) % yearDays;
    var mi = 0;
    while (rest >= cal.months[mi].days) { rest -= cal.months[mi].days; mi++; }
    var weekday = cal.weekdays[
      (abs - 1 + cal.weekdayOffset) % cal.weekdays.length];
    var mins = Math.round(clamp(minutes, 0, 1439));
    var hh = Math.floor(mins / 60), mm = mins % 60;
    var time = (hh < 10 ? "0" : "") + hh + ":" + (mm < 10 ? "0" : "") + mm;
    var label = weekday + " " + (rest + 1) + " " + cal.months[mi].name +
      " " + year + (cal.era ? " " + cal.era : "") + " · " + time;
    return { weekday: weekday, dayOfMonth: rest + 1,
             month: cal.months[mi].name, monthIndex: mi, year: year,
             time: time, label: label, absDay: abs };
  }
  function dayPhase(minutes) {
    var m = clamp(minutes, 0, 1439);
    if (m < 300) return "notte fonda";
    if (m < 420) return "alba";
    if (m < 720) return "mattina";
    if (m < 780) return "mezzogiorno";
    if (m < 1080) return "pomeriggio";
    if (m < 1200) return "tramonto";
    if (m < 1320) return "sera";
    return "notte";
  }

  /* ---------- preferenze ---------- */
  function sanitizePrefs(raw) {
    raw = (raw && typeof raw === "object") ? raw : {};
    var tokenScales = {};
    if (raw.tokenScales && typeof raw.tokenScales === "object")
      Object.keys(raw.tokenScales).slice(0, 200).forEach(function (k) {
        var v = clampTokenScalePct(raw.tokenScales[k]);
        if (v !== 100) tokenScales[String(k).slice(0, 80)] = v;
      });
    var vision = {};
    if (raw.vision && typeof raw.vision === "object")
      Object.keys(raw.vision).slice(0, 60).forEach(function (k) {
        vision[String(k).slice(0, 80)] = sanitizeVision(raw.vision[k]);
      });
    return {
      tokenScales: tokenScales,
      vision: vision,
      diceMode: DICE_MODES.indexOf(raw.diceMode) >= 0
        ? raw.diceMode : "prepara",
      campaignBarCollapsed: raw.campaignBarCollapsed !== false,
      autosave: {
        enabled: !raw.autosave || raw.autosave.enabled !== false,
        intervalMin: raw.autosave && isNum(+raw.autosave.intervalMin) &&
          raw.autosave.intervalMin != null
          ? clamp(+raw.autosave.intervalMin, 0, 240) : 1,
        keep: raw.autosave && isNum(+raw.autosave.keep) &&
          raw.autosave.keep != null
          ? Math.round(clamp(+raw.autosave.keep, 1, 20)) : 5,
        lastBackupAt: isNum(raw.autosave && raw.autosave.lastBackupAt)
          ? raw.autosave.lastBackupAt : 0,
        lastBackupHash: String(
          (raw.autosave && raw.autosave.lastBackupHash) || "")
      },
      calendar: parseCalendar(raw.calendar),
      clockWidget: raw.clockWidget !== false
    };
  }

  var api = {
    clampTokenScalePct: clampTokenScalePct,
    clampGlobalTokenScalePct: clampGlobalTokenScalePct,
    tokenDiscSize: tokenDiscSize,
    sanitizeVision: sanitizeVision, visionEffect: visionEffect,
    isInvisibleToken: isInvisibleToken,
    prepareDie: prepareDie, prepareFormula: prepareFormula,
    preparedFormula: preparedFormula, shakeEnergy: shakeEnergy,
    pruneBackups: pruneBackups, backupDue: backupDue,
    remapView: remapView,
    normText: normText, expandQuery: expandQuery,
    levenshtein: levenshtein, tokenScore: tokenScore,
    fuzzySearch: fuzzySearch, SYNONYMS: SYNONYMS,
    parseCalendar: parseCalendar,
    formatCalendarDate: formatCalendarDate, dayPhase: dayPhase,
    sanitizePrefs: sanitizePrefs, DEFAULT_CALENDAR: DEFAULT_CALENDAR
  };
  G.__braciere30FApi = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (typeof document === "undefined") return;

  /* ================= DOM ================= */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) {
    return Array.prototype.slice.call(
      (root || document).querySelectorAll(sel));
  }
  function on(el, ev, fn, opts) {
    if (el) el.addEventListener(ev, fn, opts || false);
  }
  function toast(msg, err) {
    if (typeof G.showGlobalToast === "function") G.showGlobalToast(msg, !!err);
  }
  var playerMode = !!G.__BRACIERE_PLAYER_MODE__;
  var panelMode = G.__BRACIERE_PANEL_MODE__ || null;
  var clockPanelMode = /[#&?]panel[=\/]orologio\b/i
    .test((G.location.hash || "") + " " + (G.location.search || ""));

  var prefs = sanitizePrefs(null);
  try {
    prefs = sanitizePrefs(JSON.parse(
      G.localStorage.getItem(PREF_KEY) || "{}"));
  } catch (e) { /* default */ }
  function savePrefs() {
    try { G.localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); }
    catch (e) { /* memoria piena: le preferenze restano in RAM */ }
  }
  /* 4.2: stato del widget orologio (posizione, compresso, nascosto,
     staccato) separato dalle preferenze della campagna. */
  var CLOCK_UI_KEY = "braciere-orologio-ui-v1";
  var clockUi = { hidden: false, collapsed: false, x: null, y: null, detached: false };
  try {
    var cuRaw = JSON.parse(G.localStorage.getItem(CLOCK_UI_KEY) || "null");
    if (cuRaw && typeof cuRaw === "object") {
      clockUi.hidden = cuRaw.hidden === true;
      clockUi.collapsed = cuRaw.collapsed === true;
      clockUi.detached = cuRaw.detached === true;
      clockUi.x = isNum(cuRaw.x) ? cuRaw.x : null;
      clockUi.y = isNum(cuRaw.y) ? cuRaw.y : null;
    }
  } catch (e) { /* default */ }
  function saveClockUi() {
    try { G.localStorage.setItem(CLOCK_UI_KEY, JSON.stringify(clockUi)); }
    catch (e) { /* ignore */ }
  }
  function loadClockUi(raw) {
    if (!raw || typeof raw !== "object") return false;
    var changed = false;
    var vals = {
      hidden: raw.hidden === true, collapsed: raw.collapsed === true,
      detached: raw.detached === true,
      x: isNum(raw.x) ? raw.x : null, y: isNum(raw.y) ? raw.y : null
    };
    Object.keys(vals).forEach(function (k) {
      if (clockUi[k] !== vals[k]) { clockUi[k] = vals[k]; changed = true; }
    });
    return changed;
  }
  /* 4.2: posizione/compressione condivisa tra finestre staccate.
     In browser arriva l'evento storage; in Tauri il ponte Rust lo
     rilancia tramite relay_storage (chiave in allowlist). */
  try {
    G.addEventListener("storage", function (e) {
      if (!e || e.key !== CLOCK_UI_KEY || !e.newValue) return;
      try {
        if (loadClockUi(JSON.parse(e.newValue))) {
          applyClockWidgetUi();
          syncClockWidgets();
        }
      } catch (err) { /* valore non valido: ignora */ }
    });
  } catch (e) {}
  function stateRef() {
    return (typeof G.state !== "undefined" && G.state) ? G.state : null;
  }

  /* ---------- CSS ---------- */
  var css = [
    /* 2) scheda personaggio: niente sovrapposizioni, griglie fluide */
    ".sheet-top{flex-wrap:wrap;align-items:flex-start}",
    /* 4.2: creazione guidata nuovo eroe allineata alla scheda */
    "#guidedCreateCard{margin:0 0 14px;padding:14px 16px;border:1px solid var(--line2);" +
      "border-radius:16px;background:var(--panel);box-shadow:var(--shadow)}",
    "#guidedCreateCard[hidden]{display:none!important}",
    "#guidedCreateCard .section-title{margin:0 0 11px;line-height:1.3}",
    "#guidedCreateCard .id-grid2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));" +
      "gap:10px 12px;margin-top:0;align-items:end}",
    "#guidedCreateCard .field{min-width:0;display:flex;flex-direction:column}",
    "#guidedCreateCard .field label{min-height:1.25em;margin-bottom:4px}",
    "#guidedCreateCard .field input,#guidedCreateCard .field select{" +
      "width:100%;min-width:0;min-height:44px;box-sizing:border-box}",
    "#guidedCreateCard #gcPreview{margin:11px 0 0;padding:9px 11px;" +
      "background:var(--panel2);border:1px solid var(--line);border-radius:10px;" +
      "color:var(--muted);font-weight:600;line-height:1.5}",
    "#guidedCreateCard .attack-actions{justify-content:flex-end;gap:10px;" +
      "margin-top:13px;flex-wrap:wrap}",
    "#guidedCreateCard .attack-actions .btn{flex:0 1 auto;min-height:44px;" +
      "padding:10px 18px;justify-content:center}",
    "@media(max-width:560px){#guidedCreateCard .id-grid2{grid-template-columns:minmax(0,1fr)}" +
      "#guidedCreateCard .attack-actions{flex-direction:column-reverse}" +
      "#guidedCreateCard .attack-actions .btn{flex:1 1 auto;width:100%}}",
    "#tab-schede .char-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap}",
    "#charChips{display:flex;flex-wrap:wrap;gap:6px;align-items:center;flex:1 1 auto;min-width:0}",
    "#tab-schede .char-head .btn{flex:0 0 auto;min-height:38px}",
    ".portrait-wrap{flex:0 1 104px;min-width:84px;position:static}",
    ".portrait{margin:0 auto;max-width:100%}",
    ".portrait-wrap .row{flex-wrap:wrap;width:100%}",
    ".portrait-wrap .row .btn{flex:1 1 64px;min-width:0;white-space:normal;" +
      "line-height:1.2;text-align:center;justify-content:center}",
    ".portrait-name{overflow-wrap:anywhere}",
    ".sheet-id{flex:1 1 240px;min-width:min(240px,100%)}",
    ".id-grid2{grid-template-columns:repeat(auto-fit," +
      "minmax(min(150px,100%),1fr))!important}",
    ".id-grid{grid-template-columns:repeat(auto-fit," +
      "minmax(min(140px,100%),1fr))!important}",
    ".sheet-id .field,.id-grid2 .field{min-width:0}",
    ".sheet-id select,.sheet-id input{width:100%;min-width:0;" +
      "max-width:100%;text-overflow:ellipsis}",
    ".bars{grid-template-columns:repeat(auto-fit,minmax(min(220px,100%),1fr))}",
    ".vitals{grid-template-columns:repeat(auto-fit,minmax(min(110px,100%),1fr))}",
    ".stats-grid{grid-template-columns:repeat(auto-fit,minmax(min(96px,100%),1fr))}",
    ".attack-grid{grid-template-columns:repeat(auto-fit,minmax(min(130px,100%),1fr))}",
    "@media(max-width:560px){.sheet-top{flex-direction:row}" +
      ".portrait-wrap{flex-basis:92px}.sheet-id{flex-basis:200px}}",
    /* 2) select leggibili in tema scuro / OLED / chiaro */
    "select{color:var(--ink);background-color:var(--panel2)}",
    "select option,select optgroup{color:var(--ink);" +
      "background-color:var(--panel)}",
    "html[data-theme=\"scuro\"] select,html[data-v22-bg=\"scuro\"] select," +
      "html[data-v22-bg=\"oled\"] select{color-scheme:dark}",
    "html[data-theme=\"chiaro\"] select,html[data-v22-bg=\"chiaro\"] select" +
      "{color-scheme:light}",
    "@media(prefers-color-scheme:dark){" +
      "html:not([data-theme=\"chiaro\"]):not([data-v22-bg=\"chiaro\"]) select" +
      "{color-scheme:dark}}",
    /* 6) navigazione unificata */
    "[data-view-btn=\"iniziativa\"]{display:none!important}",
    /* 1) slider pedina evidente */
    ".f30-token-size{display:flex;align-items:center;gap:8px;flex-wrap:wrap;" +
      "background:var(--panel2);border:2px solid var(--ember);" +
      "border-radius:12px;padding:8px 10px;margin:6px 0}",
    ".f30-token-size b{font-size:14px;white-space:nowrap}",
    ".f30-token-size input[type=range]{flex:1 1 160px;min-height:36px;" +
      "accent-color:var(--ember)}",
    ".f30-token-size .val{font-weight:900;min-width:52px;text-align:right}",
    ".f30-big-range{width:100%;min-height:44px;accent-color:var(--ember)}",
    /* 4) dadi preparati */
    ".f30-dice-bar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;" +
      "background:var(--panel2);border:2px dashed var(--ember);" +
      "border-radius:12px;padding:9px 11px;margin:0 0 10px}",
    ".f30-dice-bar .prep{font-weight:900;font-size:17px}",
    ".f30-dice-bar .hint{color:var(--muted);font-weight:700;font-size:12.5px;" +
      "flex:1 1 180px}",
    ".f30-dice-bar .btn.primary{font-size:16px;padding:10px 20px}",
    ".die-btn.f30-prepared{outline:3px solid var(--ember);outline-offset:2px}",
    /* 4.3: il gesto tieni-e-agita non deve far scorrere la pagina */
    "#diceGrid .die-btn,.f30-dice-bar .btn,#diceCanvasWrap{" +
      "touch-action:none}",
    ".die-btn.f30-shaking,.f30-dice-bar .btn.f30-shaking{" +
      "animation:f30shake .12s infinite alternate}",
    "@keyframes f30shake{from{transform:translate(-2px,1px) rotate(-2deg)}" +
      "to{transform:translate(2px,-1px) rotate(2deg)}}",
    "@media(prefers-reduced-motion:reduce){" +
      ".die-btn.f30-shaking,.f30-dice-bar .btn.f30-shaking{animation:none}}",
    /* 3) overlay visione giocatori */
    ".f30-vision{position:absolute;inset:0;pointer-events:none;z-index:6}",
    ".f30-vision .veil{position:absolute;inset:0}",
    ".f30-vision .tag{position:absolute;left:10px;bottom:10px;" +
      "background:rgba(10,6,2,.82);color:#f6e8cb;border:1px solid #8a6a24;" +
      "border-radius:999px;padding:5px 12px;font-weight:800;font-size:13px}",
    ".f30-vision-bar{position:absolute;right:10px;top:10px;z-index:7;" +
      "display:flex;gap:6px;align-items:center;background:rgba(20,13,6,.78);" +
      "color:#f6e8cb;border-radius:999px;padding:4px 8px 4px 12px;" +
      "font-size:12.5px;font-weight:800}",
    ".f30-vision-bar select{min-height:34px;border-radius:999px;" +
      "border:1px solid #8a6a24;background:#241a10;color:#f6e8cb;" +
      "font-weight:800;max-width:46vw}",
    ".player-tokens .token.f30-invisible{opacity:.14!important;" +
      "filter:grayscale(1)}",
    ".player-tokens .token.f30-invisible .tname{display:none!important}",
    ".player-tokens .token.f30-own-invisible .disc{" +
      "outline:3px dashed var(--ember);outline-offset:3px}",
    /* 4.2: barra/chip campagna solo nella scheda Campagne */
    "html:not(.f30-campagne-open) #v22CampaignBar," +
      "html:not(.f30-campagne-open) #v22RecentsPanel," +
      "html:not(.f30-campagne-open) #campaignChip{display:none!important}",
    ".f30-vision-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap;" +
      "background:var(--panel2);border:1px solid var(--line);" +
      "border-radius:12px;padding:9px 11px;margin-top:8px}",
    ".f30-vision-row .nm{flex:1 1 140px;font-weight:900;min-width:0}",
    ".f30-vision-row select,.f30-vision-row input[type=number]{" +
      "min-height:40px;border:1px solid var(--line2);border-radius:9px;" +
      "background:var(--panel);padding:6px 8px;font-weight:700}",
    ".f30-vision-row label{font-weight:700;font-size:13px;" +
      "display:flex;gap:5px;align-items:center}",
    /* 5) campagne / autosave */
    ".f30-autosave-pill{display:none!important}",
    ".v22-campaign-bar.f30-collapsed{padding:3px 12px;gap:8px;" +
      "border-bottom-width:1px}",
    ".v22-campaign-bar.f30-collapsed .v22-campaign-name," +
      ".v22-campaign-bar.f30-collapsed .v22-campaign-actions" +
      "{display:none!important}",
    ".v22-campaign-bar.f30-collapsed .v22-campaign-title{display:block}",
    ".f30-backup-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap;" +
      "background:var(--panel2);border:1px solid var(--line);" +
      "border-radius:12px;padding:9px 11px;margin-top:8px}",
    ".f30-backup-row .nm{flex:1 1 200px;font-weight:800;min-width:0}",
    ".f30-backup-row small{display:block;color:var(--muted);font-weight:600}",
    /* 7) ricerca intelligente */
    ".f30-suggest{display:flex;gap:6px;flex-wrap:wrap;align-items:center;" +
      "margin:6px 0 2px;font-size:13px;font-weight:700;color:var(--muted)}",
    ".f30-suggest button{border:1px solid var(--ember);background:var(--panel);" +
      "color:var(--ink);border-radius:999px;padding:5px 11px;" +
      "font-weight:800;cursor:pointer}",
    ".f30-search-back{position:fixed;inset:0;z-index:260;" +
      "background:rgba(20,12,4,.55);display:flex;justify-content:center;" +
      "align-items:flex-start;padding:6vh 14px 14px}",
    ".f30-search-back[hidden]{display:none!important}",
    ".f30-search{width:min(680px,100%);max-height:86vh;overflow:auto;" +
      "background:var(--panel);color:var(--ink);border:1px solid var(--line2);" +
      "border-radius:16px;box-shadow:var(--shadow);padding:14px}",
    ".f30-search input{width:100%;min-height:50px;font-size:17px;" +
      "border:1px solid var(--line2);border-radius:12px;" +
      "background:var(--panel2);color:var(--ink);padding:10px 13px}",
    ".f30-search .res{display:flex;justify-content:space-between;gap:10px;" +
      "width:100%;text-align:left;border:1px solid var(--line);" +
      "background:var(--panel2);color:var(--ink);border-radius:11px;" +
      "padding:10px 12px;margin-top:7px;font-weight:800;cursor:pointer}",
    ".f30-search .res small{color:var(--muted);white-space:nowrap}",
    /* 8) orologio (4.2: spostabile, comprimibile, chiudibile, staccabile) */
    ".f30-clock{position:absolute;left:12px;top:12px;right:auto;z-index:14;" +
      "background:color-mix(in srgb,var(--panel) 94%,transparent);" +
      "color:var(--ink);border:1px solid var(--line2);border-radius:14px;" +
      "box-shadow:var(--shadow);max-width:min(320px,86vw);" +
      "touch-action:none;user-select:none;-webkit-user-select:none}",
    ".f30-clock-head{display:flex;align-items:center;gap:7px;padding:7px 8px 7px 10px;" +
      "cursor:grab;touch-action:none}",
    ".f30-clock-head:active{cursor:grabbing}",
    ".f30-clock-grip{color:var(--muted);font-size:13px;letter-spacing:-2px;" +
      "line-height:1;flex:0 0 auto}",
    ".f30-clock .when{font-weight:900;font-size:14.5px;line-height:1.25;" +
      "flex:1 1 auto;min-width:0;white-space:nowrap;overflow:hidden;" +
      "text-overflow:ellipsis}",
    ".f30-clock-btns{display:inline-flex;gap:3px;flex:0 0 auto}",
    ".f30-clock-btns button{appearance:none;border:1px solid var(--line);" +
      "background:var(--panel2);color:var(--ink);border-radius:8px;" +
      "min-width:32px;min-height:32px;padding:0 7px;font-weight:900;" +
      "font-size:14px;cursor:pointer;line-height:1}",
    ".f30-clock-btns button:hover{border-color:var(--ember)}",
    ".f30-clock-btns button[aria-pressed='true']{background:var(--ember);" +
      "border-color:var(--ember);color:var(--ember-ink)}",
    ".f30-clock .phase{color:var(--muted);font-weight:700;font-size:12.5px;" +
      "padding:0 11px 7px 10px}",
    ".f30-clock-body{padding:0 10px 10px}",
    ".f30-clock.collapsed .f30-clock-body{display:none}",
    ".f30-clock.collapsed .phase{display:none}",
    ".f30-clock.collapsed .f30-clock-head{padding-bottom:7px}",
    ".f30-clock .row{display:flex;gap:5px;flex-wrap:wrap;margin-top:5px}",
    ".f30-clock .row .btn{padding:5px 9px;font-size:12.5px;min-height:34px}",
    ".f30-clock .f30-clock-pop{max-height:min(46dvh,340px);overflow:auto}",
    ".f30-clock-pop{margin-top:9px;border-top:1px solid var(--line);" +
      "padding-top:9px;display:grid;gap:7px}",
    ".f30-clock-pop label{font-weight:700;font-size:12.5px;display:grid;gap:3px}",
    ".f30-clock-pop input,.f30-clock-pop textarea{border:1px solid var(--line2);" +
      "border-radius:9px;background:var(--panel);color:var(--ink);" +
      "padding:7px 9px;font:inherit}",
    ".f30-clock-full{position:fixed;inset:0;z-index:300;background:var(--bg);" +
      "color:var(--ink);display:grid;place-items:center;padding:20px}",
    ".f30-clock-full .box{text-align:center;max-width:640px;width:100%}",
    ".f30-clock-full .big{font-size:clamp(30px,7vw,58px);font-weight:900;" +
      "line-height:1.15}",
    ".f30-clock-full .row{display:flex;gap:8px;justify-content:center;" +
      "flex-wrap:wrap;margin-top:18px}",
    ".f30-player-clock{position:absolute;left:10px;top:10px;z-index:7;" +
      "background:rgba(20,13,6,.78);color:#f6e8cb;border-radius:999px;" +
      "padding:6px 13px;font-weight:800;font-size:13px;pointer-events:none}"
  ].join("\n");
  var styleEl = document.createElement("style");
  styleEl.id = "f30-style";
  styleEl.textContent = css;
  document.head.appendChild(styleEl);

  /* ---------- 6) navigazione unificata Iniziativa+Sessione ---------- */
  function initNavUnify() {
    if (playerMode) return;
    var sessBtn = $("[data-view-btn=\"sessione\"]");
    if (sessBtn) {
      sessBtn.title = "Sessione e iniziativa (tasti 5 e 6)";
      var lbl = sessBtn.childNodes[sessBtn.childNodes.length - 1];
      if (lbl && lbl.nodeType === 3) lbl.textContent = "Sessione";
    }
    var initBtn = $("[data-view-btn=\"iniziativa\"]");
    if (initBtn) { initBtn.hidden = true; initBtn.setAttribute(
      "aria-hidden", "true"); initBtn.tabIndex = -1; }
    $$("[data-detach=\"iniziativa\"]").forEach(function (b) {
      b.textContent = "Stacca sessione e iniziativa";
      b.title = "Stacca sessione e iniziativa in una finestra separata";
    });
    /* rimandi programmatici: tasto 5, palette, vecchi link interni */
    if (typeof G.setView === "function" && !G.setView.__f30Wrapped) {
      var origSetView = G.setView;
      var wrappedView = function (name) {
        hideCampagne();
        return origSetView.call(this, panelMode ? name : remapView(name));
      };
      wrappedView.__f30Wrapped = true;
      G.setView = wrappedView;
    }
    if (typeof G.setTab === "function" && !G.setTab.__f30Wrapped) {
      var origSetTab = G.setTab;
      var wrappedTab = function (name) {
        if (name !== "campagnef") hideCampagne();
        return origSetTab.call(this, name);
      };
      wrappedTab.__f30Wrapped = true;
      G.setTab = wrappedTab;
    }
  }

  /* ---------- 1) dimensione pedina ---------- */
  function selectedRef() {
    var st = stateRef();
    if (G.selectedTokenRef && G.selectedTokenRef.id)
      return { kind: G.selectedTokenRef.kind || "char",
               id: String(G.selectedTokenRef.id) };
    if (st && st.selectedId)
      return { kind: "char", id: String(st.selectedId) };
    return null;
  }
  function entityName(ref) {
    var st = stateRef();
    if (!st || !ref) return "";
    var list = ref.kind === "creature" ? st.creatures : st.characters;
    var found = (list || []).filter(function (x) {
      return x && String(x.id) === ref.id; })[0];
    return found ? found.name : "";
  }
  function perTokenScale(ref) {
    if (!ref) return 100;
    var st = stateRef();
    var list = st ? (ref.kind === "creature" ? st.creatures : st.characters) : [];
    var ent = (list || []).filter(function(x){ return String(x.id) === ref.id; })[0];
    if (ent && ent.token && ent.token.scalePct)
      return clampTokenScalePct(ent.token.scalePct);
    return clampTokenScalePct(
      prefs.tokenScales[ref.kind + ":" + ref.id] || 100);
  }
  function applyPerTokenScales() {
    var layer = $("#tokenLayer");
    if (!layer) return;
    var base = 52;
    try {
      if (typeof G.tokenSize === "function") base = G.tokenSize();
    } catch (e) { /* base default */ }
    $$(".token", layer).forEach(function (el) {
      var key = (el.getAttribute("data-kind") || "char") + ":" +
        el.getAttribute("data-id");
      var scale = clampTokenScalePct(prefs.tokenScales[key] || 100);
      if (scale === 100 && !el.dataset.f30Scaled) return;
      var disc = $(".disc", el);
      var size = tokenDiscSize(base, scale);
      el.style.width = size + "px";
      if (disc) {
        disc.style.width = size + "px";
        disc.style.height = size + "px";
        disc.style.fontSize = Math.round(size * 0.42) + "px";
      }
      var hp = $(".hpbar", el);
      if (hp) hp.style.width = size + "px";
      /* ricentra il disco sul punto mappa (come positionTokens) */
      el.style.transform = el.style.transform.replace(
        /translate\(-50%,\s*-?[\d.]+px\)/,
        "translate(-50%," + (-size / 2) + "px)");
      el.dataset.f30Scaled = scale === 100 ? "" : "1";
      el.title = scale === 100 ? "" :
        "Pedina al " + scale + "% (slider nella barra pedina)";
    });
  }
  function readGlobalTokenScale() {
    try {
      var p = JSON.parse(G.localStorage.getItem(SETTINGS_KEY) || "{}");
      return clampGlobalTokenScalePct(p.tokenScale || 100);
    } catch (e) { return 100; }
  }
  function writeGlobalTokenScale(pct) {
    pct = clampGlobalTokenScalePct(pct);
    try {
      var p = JSON.parse(G.localStorage.getItem(SETTINGS_KEY) || "{}");
      p.tokenScale = pct;
      G.localStorage.setItem(SETTINGS_KEY, JSON.stringify(p));
    } catch (e) { /* resta il valore in RAM sotto */ }
    G.__braciereTokenScale = pct / 100;
    var orig = $("#setTokenScale");
    if (orig) orig.value = pct;
    var origLbl = $("#setTokenScaleVal");
    if (origLbl) origLbl.textContent = pct + "%";
    $$(".f30-global-token-range").forEach(function (r) {
      if (document.activeElement !== r) r.value = pct;
    });
    $$(".f30-global-token-val").forEach(function (v) {
      v.textContent = pct + "%";
    });
    if (typeof G.positionTokens === "function") G.positionTokens();
    applyPerTokenScales();
    return pct;
  }
  var tokenSizeUi = null;
  function initTokenSize() {
    if (playerMode) return;
    if (typeof G.positionTokens === "function" &&
        !G.positionTokens.__f30Wrapped) {
      var origPos = G.positionTokens;
      var wrappedPos = function () {
        var r = origPos.apply(this, arguments);
        applyPerTokenScales();
        return r;
      };
      wrappedPos.__f30Wrapped = true;
      G.positionTokens = wrappedPos;
    }
    var quick = $("#tokenQuick");
    if (quick && !$("#f30TokenSize")) {
      tokenSizeUi = document.createElement("div");
      tokenSizeUi.id = "f30TokenSize";
      tokenSizeUi.className = "f30-token-size";
      tokenSizeUi.innerHTML =
        "<b>Dimensione pedina</b>" +
        "<span class=\"who\" id=\"f30TokenWho\">—</span>" +
        "<input type=\"range\" id=\"f30TokenRange\" min=\"40\" max=\"300\" " +
        "step=\"5\" value=\"100\" aria-label=\"Dimensione della pedina " +
        "selezionata in percentuale\">" +
        "<span class=\"val\" id=\"f30TokenVal\">100%</span>" +
        "<button type=\"button\" class=\"btn small\" id=\"f30TokenReset\">" +
        "Normale (100%)</button>" +
        "<span style=\"color:var(--muted);font-weight:700;font-size:12.5px\">" +
        "Solo questa pedina · globale in Impostazioni</span>";
      quick.parentNode.insertBefore(tokenSizeUi, quick.nextSibling);
      var range = $("#f30TokenRange", tokenSizeUi);
      on(range, "input", function () {
        var ref = selectedRef();
        if (!ref) return;
        var pct = clampTokenScalePct(+range.value);
        var key = ref.kind + ":" + ref.id;
        if (pct === 100) delete prefs.tokenScales[key];
        else prefs.tokenScales[key] = pct;
        savePrefs();
        /* 4.0.1: la dimensione vive nello stato campagna: si salva
           e si sincronizza ai giocatori (2D e 3D). */
        var stF = stateRef();
        var listF = stF ? (ref.kind === "creature" ? stF.creatures : stF.characters) : [];
        var entF = (listF || []).filter(function(x){ return String(x.id) === ref.id; })[0];
        if (entF) { entF.token = entF.token || {}; entF.token.scalePct = pct;
          if (typeof G.positionTokens === "function") G.positionTokens();
          if (typeof G.__braciereTokenMoved === "function")
            G.__braciereTokenMoved(ref.kind, entF.id, entF.token.x, entF.token.y, true);
          if (typeof G.save === "function") G.save(); }
        $("#f30TokenVal", tokenSizeUi).textContent = pct + "%";
        applyPerTokenScales();
      });
      on($("#f30TokenReset", tokenSizeUi), "click", function () {
        var ref = selectedRef();
        if (ref) delete prefs.tokenScales[ref.kind + ":" + ref.id];
        savePrefs(); syncTokenSizeUi(); applyPerTokenScales();
      });
    }
    /* slider globale evidente in Impostazioni (preferenza vera) */
    var settings = $("#tab-impostazioni");
    if (settings && !$("#f30SettingsCard")) {
      var card = document.createElement("div");
      card.className = "section-card";
      card.id = "f30SettingsCard";
      card.setAttribute("data-setting",
        "pedine dimensione grande slider dadi prepara lancia " +
        "campagne autosave backup orologio calendario ricerca");
      card.innerHTML =
        "<h3 class=\"section-title\" style=\"margin-top:0\">" +
        "Pedine, dadi e orologio</h3>" +
        "<div class=\"setting-row\"><label for=\"f30GlobalTokenRange\">" +
        "<b>Dimensione di tutte le pedine</b></label>" +
        "<b class=\"f30-global-token-val\">100%</b></div>" +
        "<input type=\"range\" id=\"f30GlobalTokenRange\" " +
        "class=\"f30-global-token-range f30-big-range\" min=\"70\" " +
        "max=\"150\" step=\"5\" value=\"100\" " +
        "aria-label=\"Dimensione globale delle pedine in percentuale\">" +
        "<p class=\"dice-hint\">Stessa preferenza del cursore esistente " +
        "«Dimensione pedine» qui sopra. Per ingrandire una sola pedina " +
        "(es. un drago) selezionala sulla mappa e usa lo slider " +
        "«Dimensione pedina» sotto la barra della pedina (40–300%).</p>" +
        "<div class=\"setting-row\"><label for=\"f30DiceMode\">" +
        "Comportamento tasti dado</label>" +
        "<select id=\"f30DiceMode\">" +
        "<option value=\"prepara\">Metti nel vassoio, poi agita o Lancia" +
        "</option>" +
        "<option value=\"solo-lancia\">Metti nel vassoio, lancia solo col " +
        "pulsante Lancia</option></select></div>" +
        "<div class=\"attack-actions\">" +
        "<button type=\"button\" class=\"btn small\" id=\"f30OpenCampagne\">" +
        "Sezione Campagne e backup</button>" +
        "<button type=\"button\" class=\"btn small\" id=\"f30OpenSearch\">" +
        "Ricerca intelligente</button></div>" +
        "<p class=\"dice-hint\">Orologio di mondo e calendario: widget " +
        "sulla mappa (in alto a destra) e card in Sessione. " +
        "Condizioni in vista giocatori: card in Sessione.</p>";
      settings.insertBefore(card, settings.children[2] || null);
      var gr = $("#f30GlobalTokenRange", card);
      gr.value = readGlobalTokenScale();
      $$(".f30-global-token-val", card).forEach(function (v) {
        v.textContent = gr.value + "%";
      });
      on(gr, "input", function () { writeGlobalTokenScale(+gr.value); });
      var dm = $("#f30DiceMode", card);
      dm.value = prefs.diceMode;
      on(dm, "change", function () { setDiceMode(dm.value); });
      on($("#f30OpenCampagne", card), "click", openCampagne);
      on($("#f30OpenSearch", card), "click", openSearchPanel);
    }
    syncTokenSizeUi();
    applyPerTokenScales();
  }
  function syncTokenSizeUi() {
    if (!tokenSizeUi) return;
    var ref = selectedRef();
    var who = $("#f30TokenWho", tokenSizeUi);
    var range = $("#f30TokenRange", tokenSizeUi);
    var val = $("#f30TokenVal", tokenSizeUi);
    var pct = perTokenScale(ref);
    if (who) who.textContent = ref
      ? (entityName(ref) || "pedina selezionata") : "nessuna pedina";
    if (range && document.activeElement !== range) range.value = pct;
    if (val) val.textContent = pct + "%";
    if (range) range.disabled = !ref;
  }

  /* ---------- 4) dadi: prepara / tieni premuto e agita / Lancia ---------- */
  var prepared = null; /* {sides,count,formula} */
  var pendingPreview = null; /* 4.3: selezione durante il volo, in coda */
  var diceBar = null;
  function diceFlowF() {
    return (G.BraciereDiceGesture && G.BraciereDiceGesture.flow) || null;
  }
  function diceRolling() {
    var D = G.Dice3D;
    return !!(D && typeof D.rolling === "function" && D.rolling());
  }
  function setDiceMode(mode) {
    prefs.diceMode = DICE_MODES.indexOf(mode) >= 0 ? mode : "prepara";
    savePrefs();
    var sel = $("#f30DiceMode");
    if (sel) sel.value = prefs.diceMode;
    var sel2 = $("#f30DiceModeBar");
    if (sel2) sel2.value = prefs.diceMode;
    syncDiceBar();
  }
  /* Click su un dado: il dado compare subito nel vassoio, già pronto
     ma NON lanciato. Resta lì finché non lo agiti o premi Lancia:
     niente attesa che parta da solo. */
  function previewPrepared() {
    if (playerMode) return false;
    var formula = preparedFormula(prepared);
    var D = G.Dice3D;
    if (!formula) { pendingPreview = null; return false; }
    /* 4.3: selezione durante il volo = coda, non perdita.
       L'anteprima compare a dadi fermi (flushPendingPreview,
       chiamato da doRoll.finish/cancelRoll in 04-dadi). La
       selezione NON interrompe il tiro: interrompe solo
       afferrare (tasto tenuto / mano nel vassoio). */
    if (diceRolling()) {
      pendingPreview = formula;
      var flowQ = diceFlowF();
      if (flowQ) flowQ.select(formula);
      return false;
    }
    if (!D || typeof D.holdStart !== "function") return false;
    /* una mano button/tray sta gia' tenendo i dadi: non rubarglieli */
    if (typeof D.holdOwner === "function" &&
        (D.holdOwner() === "button" || D.holdOwner() === "tray")) {
      pendingPreview = formula;
      return false;
    }
    try {
      if (typeof D.ensure === "function" && !D.available()) D.ensure();
      if (typeof D.available === "function" && !D.available()) return false;
      if (typeof G.planRoll !== "function" ||
          typeof G.physicalSpecsFor !== "function") return false;
      var plan = G.planRoll(formula, formula);
      if (!plan) return false;
      var specs = G.physicalSpecsFor(plan.logical).slice(0, 18);
      if (!specs.length) return false;
      var shown = D.holdStart(specs, { x: 0, z: 0 });
      if (shown && typeof D.holdMove === "function")
        D.holdMove({ x: 0, z: 0 }, 0.16, "preview");
      if (shown) {
        pendingPreview = null;
        var flowP = diceFlowF();
        if (flowP) flowP.previewShown(formula);
      }
      return !!shown;
    } catch (e) { return false; }
  }
  /* A dadi fermi (o tiro annullato senza mano che afferra):
     mostra la selezione in coda. reason afferra/sostituito:
     la mano o il nuovo tiro hanno gia' preso il vassoio. */
  function flushPendingPreview(info) {
    if (playerMode || !pendingPreview) return false;
    if (info && (info.reason === "afferra" ||
                 info.reason === "sostituito")) return false;
    if (info && info.reason === "webgl") {
      pendingPreview = null;
      return false;
    }
    if (diceRolling()) return false; /* resta in coda */
    if (!preparedFormula(prepared)) { pendingPreview = null; return false; }
    syncDiceBar(); /* aggiorna testo barra e mostra l'anteprima */
    return !pendingPreview;
  }
  function clearPreparedPreview() {
    var D = G.Dice3D;
    /* solo l'anteprima preview: mai la presa di tasto/vassoio */
    if (D && typeof D.holdCancel === "function" && !diceRolling()) {
      try { D.holdCancel(null, "preview"); } catch (e) {}
    }
  }
  function syncDiceBar() {
    if (!diceBar) return;
    var formula = preparedFormula(prepared);
    var prepEl = $(".prep", diceBar);
    var launchBtn = $("#f30LaunchBtn", diceBar);
    var clearBtn = $("#f30ClearPrepBtn", diceBar);
    var flowS = diceFlowF();
    if (flowS) flowS.setPrepared(formula);
    if (!formula) pendingPreview = null;
    if (prepEl) prepEl.textContent = formula
      ? (diceRolling()
          ? "Pronto: " + formula + " (compare a dadi fermi, o afferralo per interrompere)"
          : "Pronto: " + formula + " (non ancora lanciato)")
      : "Nessun dado preparato";
    if (launchBtn) launchBtn.disabled = !formula;
    if (clearBtn) clearBtn.disabled = !formula;
    $$("#diceGrid .die-btn").forEach(function (b) {
      var d = b.getAttribute("data-die");
      b.classList.toggle("f30-prepared",
        !!prepared && !prepared.formula && String(prepared.sides) === d);
      b.title = "Metti d" + d + " nel vassoio senza lanciarlo (clic di nuovo " +
        "per aggiungerne uno) · poi tienilo premuto, agita e rilascia, " +
        "oppure premi Lancia";
    });
    if (formula) previewPrepared();
  }
  function launchPrepared(throwOpts) {
    var formula = preparedFormula(prepared);
    if (!formula) { toast("Prepara prima un dado: tocca un tasto dado.", true); return; }
    if (typeof G.doRoll !== "function") {
      toast("Motore dadi non disponibile in questa finestra.", true);
      return;
    }
    var label = formula;
    prepared = null;
    pendingPreview = null;
    syncDiceBar();
    /* fisica esistente intatta: opts.throw dosa solo spawn/velocità.
       fromPrepared: il ciclo prepared e' gia' consumato qui. */
    var rollOpts = { fromPrepared: true };
    if (throwOpts) rollOpts.throw = throwOpts;
    G.doRoll(formula, label, rollOpts);
  }
  function throwFromShake(energy, vx, vy, point) {
    var gesture = G.BraciereDiceGesture;
    if (gesture && typeof gesture.releaseThrow === "function") {
      /* pixel/s -> unità vassoio/s, dosaggio prudente.
         releaseThrow ritorna {spawn:{...}}: è il formato opts.throw
         atteso da doRoll (modulo G), dosa solo spawn/velocità. */
      return gesture.releaseThrow({
        mode: "shake", point: point || { x: 0, z: 0 },
        velocity: { x: clamp(vx / 320, -6, 6), z: clamp(vy / 320, -6, 6),
                    speed: clamp(Math.sqrt(vx * vx + vy * vy) / 320, 0, 8) },
        energy: energy,
        bounds: (G.Dice3D && typeof G.Dice3D.bounds === "function")
          ? G.Dice3D.bounds() : { x: 3.62, z: 2.07 },
        reduced: !!(G.matchMedia &&
          G.matchMedia("(prefers-reduced-motion: reduce)").matches)
      });
    }
    return null;
  }
  function initDice() {
    if (playerMode) return;
    var grid = $("#diceGrid");
    if (!grid || $("#f30DiceBar")) return;
    diceBar = document.createElement("div");
    diceBar.id = "f30DiceBar";
    diceBar.className = "f30-dice-bar";
    diceBar.innerHTML =
      "<span class=\"prep\">Nessun dado preparato</span>" +
      "<button type=\"button\" class=\"btn primary\" id=\"f30LaunchBtn\" " +
      "disabled>Lancia</button>" +
      "<button type=\"button\" class=\"btn small\" id=\"f30ClearPrepBtn\" " +
      "disabled>Annulla</button>" +
      "<span class=\"hint\">Tocca un dado: compare nel vassoio, già pronto " +
      "ma <b>non lanciato</b>. Agitalo quando vuoi tenendolo premuto e " +
      "muovendo il mouse/dito, poi rilascia; oppure premi <b>Lancia</b>. " +
      "Un clic in più aggiunge un dado uguale.</span>" +
      "<label style=\"font-weight:700;font-size:13px\">Comportamento " +
      "<select id=\"f30DiceModeBar\" aria-label=\"Comportamento tasti dado\">" +
      "<option value=\"prepara\">Metti nel vassoio + agita</option>" +
      "<option value=\"solo-lancia\">Solo pulsante Lancia</option>" +
      "</select></label>";
    grid.parentNode.insertBefore(diceBar, grid);
    var modeSel = $("#f30DiceModeBar", diceBar);
    modeSel.value = prefs.diceMode;
    on(modeSel, "change", function () { setDiceMode(modeSel.value); });
    on($("#f30ClearPrepBtn", diceBar), "click", function () {
      prepared = null; clearPreparedPreview(); syncDiceBar();
    });

    /* intercetta i click rapidi PRIMA del listener esistente
       (capture + stopPropagation): la fisica non viene toccata,
       cambia solo quando parte doRoll. */
    var suppressClickUntil = 0;
    document.addEventListener("click", function (e) {
      if (e.button != null && e.button !== 0) return;
      var dieBtn = e.target.closest && e.target.closest("#diceGrid [data-die]");
      var presetBtn = e.target.closest &&
        e.target.closest("#formulaPresets [data-preset]");
      if (!dieBtn && !presetBtn) return;
      if (Date.now() < suppressClickUntil) {
        e.preventDefault(); e.stopPropagation(); return;
      }
      var d = dieBtn ? dieBtn.getAttribute("data-die") : null;
      if (d === "formula") return; /* ƒx: focus formula, come prima */
      e.preventDefault(); e.stopPropagation();
      if (dieBtn) prepared = prepareDie(prepared, +d);
      else {
        prepared = prepareFormula(presetBtn.getAttribute("data-preset"));
        var fi = $("#formulaInput");
        if (fi) fi.value = preparedFormula(prepared);
      }
      syncDiceBar();
    }, true);

    /* Tieni in mano + agita + rilascia.
       Pressione primaria su tasto dado/Lancia: dopo 180 ms (o appena
       muovi) i dadi preparati APPAIONO nel vassoio, seguono mouse/dito
       con inerzia (smoothing in Dice3D.updateHold), tremano in base
       all'energia del gesto e al rilascio partono con velocità e
       direzione della mano. Un tocco rapido resta solo preparazione:
       il tasto dado non lancia mai subito in modalità prepara. */
    var hold = null;
    function holdTarget(e) {
      if (!e.target.closest) return null;
      return e.target.closest("#diceGrid [data-die]") ||
        e.target.closest("#f30LaunchBtn");
    }
    function handPoint(h, clientX, clientY) {
      var wrap = $("#diceCanvasWrap");
      var rect = wrap ? wrap.getBoundingClientRect() : null;
      /* bounds reali del vassoio (scala finestra inclusa) */
      var b = (G.Dice3D && typeof G.Dice3D.bounds === "function")
        ? G.Dice3D.bounds() : { x: 3.62, z: 2.07 };
      var sx = rect && rect.width > 40 ? (2 * b.x) / rect.width : 0.012;
      var sy = rect && rect.height > 40 ? (2 * b.z) / rect.height : 0.012;
      return {
        x: clamp((clientX - h.x0) * sx, -(b.x - 0.62), b.x - 0.62),
        z: clamp((clientY - h.y0) * sy, -(b.z - 0.62), b.z - 0.62)
      };
    }
    /* Mostra i dadi in mano (owner button). Afferrare durante
       il volo interrompe il tiro in corso via holdStart ->
       cancelRoll: dadi subito agitabili. Ritorna shown. */
    function tryShowHand(h) {
      var formula = preparedFormula(prepared);
      if (!formula) return false;
      try {
        if (G.Dice3D && G.planRoll && G.physicalSpecsFor) {
          if (G.Dice3D.ensure) G.Dice3D.ensure();
          var plan = G.planRoll(formula, formula);
          var specs = plan ? G.physicalSpecsFor(plan.logical).slice(0, 18) : [];
          h.point = handPoint(h, h.lastX, h.lastY);
          var shown = !!(specs.length && G.Dice3D.holdStart &&
            G.Dice3D.holdStart(specs, h.point, "button"));
          if (shown && G.Dice3D.holdMove)
            G.Dice3D.holdMove(h.point, 0.45, "button");
          return shown;
        }
      } catch (err) { return false; }
      return false;
    }
    function enterHand(h) {
      if (!h || hold !== h) return;
      if (h.die && (!prepared || prepared.sides !== +h.die ||
          prepared.formula)) {
        prepared = prepareDie(null, +h.die);
        syncDiceBar();
      }
      var formula = preparedFormula(prepared);
      if (!formula) return;
      if (!h.inHand) {
        h.inHand = true;
        h.btn.classList.add("f30-shaking");
        var wrap = $("#diceCanvasWrap");
        if (wrap) wrap.classList.add("dice-holding");
        var flowG = diceFlowF();
        if (flowG) flowG.grab("button");
        if (navigator.vibrate) navigator.vibrate(8);
      }
      /* 4.3 niente latch: se l'anteprima in mano non e' partita
         (volo in corso, WebGL non pronto) si riprova a ogni
         pointermove e con un timer, finche' il dito e' giu'. */
      if (!h.shown) {
        h.shown = tryShowHand(h);
        if (!h.shown && !h.retryTimer) {
          h.retryTimer = setTimeout(function () {
            h.retryTimer = null;
            if (hold === h && h.inHand && !h.shown) enterHand(h);
          }, 150);
        }
      }
    }
    function cancelHand(h) {
      if (!h) return;
      if (h.timer) clearTimeout(h.timer);
      if (h.retryTimer) clearTimeout(h.retryTimer);
      h.btn.classList.remove("f30-shaking");
      var wrap = $("#diceCanvasWrap");
      if (wrap) wrap.classList.remove("dice-holding");
      if (h.shown && G.Dice3D && G.Dice3D.holdCancel)
        G.Dice3D.holdCancel(null, "button");
      h.shown = false;
      var flowC = diceFlowF();
      if (flowC) flowC.holdEnd("button", { cancelled: true });
      /* annullo (Escape/blur/pointercancel): torna l'anteprima
         del preparato, il dado resta pronto nel vassoio */
      previewPrepared();
    }
    document.addEventListener("pointerdown", function (e) {
      if (prefs.diceMode !== "prepara") return;
      /* Solo pulsante primario/dito: tasto destro e centrale ignorati. */
      if (e.isPrimary === false) return;
      if (e.button != null && e.button !== 0) return;
      if (hold) return;
      var btn = holdTarget(e);
      if (!btn) return;
      var d = btn.getAttribute("data-die");
      if (d === "formula") return;
      if (!d && !preparedFormula(prepared)) return;
      hold = { btn: btn, die: d, id: e.pointerId, t0: Date.now(),
               x0: e.clientX, y0: e.clientY,
               lastX: e.clientX, lastY: e.clientY,
               samples: [{ x: e.clientX, y: e.clientY, t: Date.now() }],
               inHand: false, shown: false, point: { x: 0, z: 0 },
               timer: null };
      try { btn.setPointerCapture(e.pointerId); } catch (err) {}
      var h = hold;
      h.timer = setTimeout(function () { enterHand(h); }, 180);
    }, true);
    document.addEventListener("pointermove", function (e) {
      if (!hold || e.pointerId !== hold.id) return;
      var now = Date.now();
      hold.lastX = e.clientX; hold.lastY = e.clientY;
      hold.samples.push({ x: e.clientX, y: e.clientY, t: now });
      if (hold.samples.length > 48) hold.samples.shift();
      var moved = Math.hypot(e.clientX - hold.x0, e.clientY - hold.y0);
      if (!hold.inHand && (moved > 14 || now - hold.t0 >= 180))
        enterHand(hold);
      else if (hold.inHand && !hold.shown)
        enterHand(hold); /* riprova: niente latch su shown=false */
      if (hold.inHand) {
        hold.point = handPoint(hold, e.clientX, e.clientY);
        if (hold.shown && G.Dice3D && G.Dice3D.holdMove)
          G.Dice3D.holdMove(hold.point,
            Math.max(0.35, shakeEnergy(hold.samples, now)), "button");
        e.preventDefault();
      }
    }, true);
    function endHold(e, cancelled) {
      if (!hold || (e.pointerId != null && e.pointerId !== hold.id)) return;
      var h = hold; hold = null;
      if (h.timer) clearTimeout(h.timer);
      if (h.retryTimer) clearTimeout(h.retryTimer);
      h.btn.classList.remove("f30-shaking");
      var wrap = $("#diceCanvasWrap");
      if (wrap) wrap.classList.remove("dice-holding");
      if (cancelled) { cancelHand(h); return; }
      if (!h.inHand) return; /* tocco rapido: prepara soltanto */
      /* presa rubata dalla mano nel vassoio: niente doppio lancio */
      if (h.shown && G.Dice3D && typeof G.Dice3D.holdOwner === "function" &&
          G.Dice3D.holdOwner() !== "button") return;
      var flowE = diceFlowF();
      if (flowE) flowE.holdEnd("button", { cancelled: false });
      suppressClickUntil = Date.now() + 500;
      e.preventDefault(); e.stopPropagation();
      var now = Date.now();
      h.samples.push({ x: e.clientX, y: e.clientY, t: now });
      var energy = Math.max(0.45, shakeEnergy(h.samples, now));
      var last = h.samples[h.samples.length - 1];
      var ref = h.samples[0];
      for (var i = h.samples.length - 1; i >= 0; i--) {
        if (now - h.samples[i].t >= 110) { ref = h.samples[i]; break; }
        ref = h.samples[i];
      }
      var dt = Math.max(16, now - ref.t) / 1000;
      var vx = (last.x - ref.x) / dt, vy = (last.y - ref.y) / dt;
      var point = handPoint(h, e.clientX, e.clientY);
      launchPrepared(throwFromShake(energy, vx, vy, point));
    }
    document.addEventListener("pointerup", function (e) {
      endHold(e, false);
    }, true);
    document.addEventListener("pointercancel", function (e) {
      endHold(e, true);
    }, true);
    document.addEventListener("contextmenu", function (e) {
      if (hold && holdTarget(e)) { var h = hold; hold = null; cancelHand(h); }
    }, true);
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && hold) {
        var h = hold; hold = null; cancelHand(h);
      }
    }, true);
    window.addEventListener("blur", function () {
      if (hold) { var h = hold; hold = null; cancelHand(h); }
    });
    /* Hook per il vassoio: afferrare nel vassoio lancia i preparati. */
    G.__braciereLaunchPrepared = function (throwOpts) {
      if (!preparedFormula(prepared)) return false;
      launchPrepared(throwOpts);
      return true;
    };
    G.__bracierePreparedFormula = function () {
      return preparedFormula(prepared);
    };
    /* 4.3 hook per 04-dadi/gesto:
       - ClearPrepared: tiro esplicito non da preparato azzera la
         barra (ciclo centralizzato in doRoll);
       - FlushPendingPreview: selezione in coda mostrata a dadi
         fermi (finish/cancelRoll);
       - RestorePreparedPreview: annullo presa nel vassoio
         ripristina l'anteprima del preparato. */
    G.__braciereClearPrepared = function () {
      if (!prepared && !pendingPreview) return;
      prepared = null;
      pendingPreview = null;
      clearPreparedPreview();
      syncDiceBar();
    };
    G.__braciereFlushPendingPreview = function (info) {
      return flushPendingPreview(info);
    };
    G.__braciereRestorePreparedPreview = function () {
      if (!preparedFormula(prepared)) return false;
      return previewPrepared();
    };
    on($("#f30LaunchBtn", diceBar), "click", function (e) {
      if (Date.now() < suppressClickUntil) {
        e.preventDefault(); e.stopPropagation(); return;
      }
      launchPrepared(null);
    });
    syncDiceBar();
  }

  /* ---------- 3) condizioni in vista giocatori ---------- */
  function visionFor(charId) {
    return sanitizeVision(prefs.vision[charId]);
  }
  function publishVision() {
    savePrefs();
    if (typeof G.publishPlayerSnapshot === "function")
      G.publishPlayerSnapshot(true);
    renderVisionControls();
  }
  function wrapSnapshot() {
    if (playerMode) return;
    if (typeof G.buildPlayerSnapshot !== "function" ||
        G.buildPlayerSnapshot.__f30Wrapped) return;
    var orig = G.buildPlayerSnapshot;
    var wrapped = function () {
      var snap = orig.apply(this, arguments);
      try {
        var st = stateRef();
        var vision = {};
        (st && st.characters || []).forEach(function (c) {
          vision[String(c.id)] = visionFor(String(c.id));
        });
        snap.sliceF = {
          vision: vision,
          clock: st && st.clock
            ? { day: st.clock.day || 1, minutes: st.clock.minutes || 0 }
            : { day: 1, minutes: 480 },
          calendar: prefs.calendar
        };
      } catch (e) { /* snapshot originale sempre valido */ }
      return snap;
    };
    wrapped.__f30Wrapped = true;
    G.buildPlayerSnapshot = wrapped;
  }
  var visionControlsEl = null;
  function renderVisionControls() {
    if (!visionControlsEl) return;
    var st = stateRef();
    var chars = (st && st.characters) || [];
    var sig = chars.map(function (c) {
      return c.id + ":" + (c.conditions || []).join(",");
    }).join("|") + JSON.stringify(prefs.vision);
    if (visionControlsEl.dataset.sig === sig) return;
    visionControlsEl.dataset.sig = sig;
    if (!chars.length) {
      visionControlsEl.innerHTML =
        "<p class=\"dice-hint\">Nessun personaggio.</p>";
      return;
    }
    visionControlsEl.innerHTML = chars.map(function (c) {
      var v = visionFor(String(c.id));
      var conds = (c.conditions || []).join(", ") || "nessuna condizione";
      function sel(val, cur, label) {
        return "<option value=\"" + val + "\"" +
          (String(cur) === String(val) ? " selected" : "") + ">" +
          label + "</option>";
      }
      return "<div class=\"f30-vision-row\" data-f30-vision=\"" +
        esc(c.id) + "\">" +
        "<span class=\"nm\">" + esc(c.name) +
        "<small style=\"display:block;color:var(--muted);font-weight:600\">" +
        esc(conds) + "</small></span>" +
        "<label><input type=\"checkbox\" data-v=\"enabled\"" +
        (v.enabled ? " checked" : "") + "> Effetti vista attivi</label>" +
        "<label>Ambiente <select data-v=\"ambient\">" +
        sel("luce", v.ambient, "Luce normale") +
        sel("penombra", v.ambient, "Penombra") +
        sel("oscurita", v.ambient, "Oscurità") + "</select></label>" +
        "<label>Scurovisione <select data-v=\"darkvisionM\">" +
        sel(0, v.darkvisionM, "—") + sel(9, v.darkvisionM, "9 m") +
        sel(18, v.darkvisionM, "18 m") + sel(27, v.darkvisionM, "27 m") +
        sel(36, v.darkvisionM, "36 m") + "</select></label>" +
        "<label>Luce propria (m) <input type=\"number\" data-v=\"lightM\" " +
        "min=\"0\" max=\"60\" step=\"1.5\" value=\"" + v.lightM +
        "\" style=\"width:76px\"></label></div>";
    }).join("");
  }
  function initVisionControls() {
    if (playerMode) return;
    var tab = $("#tab-sessione");
    if (!tab || $("#f30VisionCard")) return;
    var card = document.createElement("div");
    card.className = "section-card";
    card.id = "f30VisionCard";
    card.innerHTML =
      "<h3 class=\"section-title\" style=\"margin-top:0\">" +
      "Vista giocatori: condizioni, oscurità e luce " +
      "<span class=\"hint\">per personaggio</span></h3>" +
      "<p class=\"dice-hint\" style=\"margin-top:0\">Se un personaggio è " +
      "<b>Accecato</b> la sua vista giocatori si oscura; in " +
      "<b>oscurità/penombra</b> vede solo entro luce propria e " +
      "scurovisione; chi è <b>Invisibile</b> appare quasi trasparente " +
      "agli altri. Togli «Effetti vista attivi» per disattivare tutto " +
      "per quel personaggio. Le condizioni si applicano da scheda o " +
      "barra pedina. Nella vista condivisa (TV) si sceglie «Vista di» " +
      "in alto a destra sulla mappa; sul telefono di ciascun giocatore " +
      "vale automaticamente il suo personaggio.</p>" +
      "<div id=\"f30VisionRows\"></div>";
    tab.appendChild(card);
    visionControlsEl = $("#f30VisionRows", card);
    card.addEventListener("change", function (e) {
      var row = e.target.closest && e.target.closest("[data-f30-vision]");
      if (!row) return;
      var id = row.getAttribute("data-f30-vision");
      var v = visionFor(id);
      var field = e.target.getAttribute("data-v");
      if (field === "enabled") v.enabled = e.target.checked;
      else if (field === "ambient") v.ambient = e.target.value;
      else if (field === "darkvisionM") v.darkvisionM = +e.target.value;
      else if (field === "lightM") v.lightM = +e.target.value;
      prefs.vision[id] = sanitizeVision(v);
      publishVision();
    });
    renderVisionControls();
  }

  /* overlay lato giocatori (anteprima, finestra, sessione join) */
  var perspectiveByRoot = {};
  function snapshotForRoot(root) {
    try {
      if (root.id === "playerPreview" && G.previewScreen &&
          G.previewScreen.snapshot) return G.previewScreen.snapshot;
      if (root.id === "playerWindow") {
        if (G.joinState && G.joinState.lastSnap) return G.joinState.lastSnap;
        if (G.playerWindowScreen && G.playerWindowScreen.snapshot)
          return G.playerWindowScreen.snapshot;
      }
    } catch (e) { /* fallback sotto */ }
    try {
      return JSON.parse(G.localStorage.getItem(SNAPSHOT_KEY) || "null");
    } catch (e) { return null; }
  }
  function applyVisionOverlays() {
    ["#playerPreview", "#playerWindow"].forEach(function (sel) {
      var root = $(sel);
      if (!root || root.hidden) return;
      var mapEl = $(".player-map", root);
      if (!mapEl) return;
      if (!mapEl.dataset.f30Observed &&
          typeof MutationObserver !== "undefined") {
        mapEl.dataset.f30Observed = "1";
        var tokensEl0 = $(".player-tokens", mapEl);
        if (tokensEl0) new MutationObserver(function () {
          applyVisionOverlays();
        }).observe(tokensEl0, { childList: true });
      }
      var snap = snapshotForRoot(root);
      if (!snap || !Array.isArray(snap.tokens)) return;
      var sliceF = snap.sliceF || {};
      var visionMap = sliceF.vision || {};
      /* orologio pubblico in vista giocatori */
      var clockChip = $(".f30-player-clock", mapEl);
      if (sliceF.clock) {
        if (!clockChip) {
          clockChip = document.createElement("div");
          clockChip.className = "f30-player-clock";
          mapEl.appendChild(clockChip);
        }
        var when = formatCalendarDate(sliceF.clock.day,
          sliceF.clock.minutes, sliceF.calendar || prefs.calendar);
        if (clockChip.textContent !== when.label)
          clockChip.textContent = when.label;
      } else if (clockChip) clockChip.remove();

      var chars = snap.tokens.filter(function (t) {
        return t.isChar && t.id; });
      var ownId = snap.you && snap.you.charId
        ? String(snap.you.charId) : "";
      var perspective = ownId || perspectiveByRoot[root.id] || "";
      /* selettore prospettiva (solo vista condivisa) */
      var bar = $(".f30-vision-bar", mapEl);
      if (!ownId && chars.length) {
        if (!bar) {
          bar = document.createElement("div");
          bar.className = "f30-vision-bar";
          bar.innerHTML = "<label>Vista di <select " +
            "aria-label=\"Vista di quale personaggio\"></select></label>";
          mapEl.appendChild(bar);
          on($("select", bar), "change", function () {
            perspectiveByRoot[root.id] = this.value;
            applyVisionOverlays();
          });
        }
        var selEl = $("select", bar);
        var sig = chars.map(function (c) {
          return c.id + ":" + c.name; }).join("|");
        if (selEl.dataset.sig !== sig) {
          selEl.dataset.sig = sig;
          selEl.innerHTML = "<option value=\"\">Tutti (condivisa)</option>" +
            chars.map(function (c) {
              return "<option value=\"" + esc(c.id) + "\">" +
                esc(c.name) + "</option>";
            }).join("");
          selEl.value = perspective;
        }
      } else if (bar) bar.remove();

      var perspToken = chars.filter(function (c) {
        return String(c.id) === String(perspective); })[0] || null;
      var perspVision = perspToken
        ? sanitizeVision(visionMap[String(perspToken.id)]) : null;
      var effect = perspToken
        ? visionEffect(perspToken.conditions, perspVision)
        : { mode: "none", opacity: 0, label: "" };

      /* invisibili: trasparenti per gli altri, normali per sé stessi;
         se il DM ha disattivato gli effetti per chi guarda, normali */
      var tokenEls = $$(".player-tokens .token", mapEl);
      snap.tokens.forEach(function (t, i) {
        var el = tokenEls[i];
        if (!el) return;
        var inv = isInvisibleToken(t);
        var isSelf = perspToken && String(t.id || "") ===
          String(perspToken.id) && t.isChar;
        var effectsOff = perspVision && !perspVision.enabled;
        el.classList.toggle("f30-invisible",
          inv && !isSelf && !effectsOff);
        el.classList.toggle("f30-own-invisible", inv && !!isSelf);
      });

      var overlay = $(".f30-vision", mapEl);
      if (effect.mode === "none") {
        if (overlay) overlay.remove();
        return;
      }
      if (!overlay) {
        overlay = document.createElement("div");
        overlay.className = "f30-vision";
        overlay.innerHTML = "<div class=\"veil\"></div>" +
          "<span class=\"tag\" role=\"status\"></span>";
        mapEl.appendChild(overlay);
      }
      var veil = $(".veil", overlay);
      var tag = $(".tag", overlay);
      if (tag.textContent !== effect.label) tag.textContent = effect.label;
      /* centro = pedina del personaggio; scala px/m da griglia */
      var cx = "50%", cy = "50%", pxPerM = 18;
      var perspIdx = snap.tokens.indexOf(perspToken);
      var perspEl = tokenEls[perspIdx];
      var mapRect = mapEl.getBoundingClientRect();
      if (perspEl && mapRect.width) {
        var m = /translate\((-?[\d.]+)px,\s*(-?[\d.]+)px\)/
          .exec(perspEl.style.transform || "");
        if (m) {
          cx = (+m[1]) + "px"; cy = (+m[2]) + "px";
          var disc = $(".disc", perspEl);
          var discW = disc ? parseFloat(disc.style.width) || 44 : 44;
          var gridM = 1.5;
          var gridPxWorld = (snap.grid && snap.grid.size) || 50;
          pxPerM = (discW / 52) * gridPxWorld / gridM;
        }
      }
      var clearPx = Math.round(effect.clearM * pxPerM);
      var dimPx = Math.round(Math.max(effect.dimM, effect.clearM) * pxPerM);
      var dark = "rgba(2,2,6," + effect.opacity + ")";
      var mid = "rgba(2,2,6," + Math.min(0.72, effect.opacity) + ")";
      if (effect.mode === "blinded") {
        veil.style.background = "radial-gradient(circle at " + cx + " " +
          cy + ", rgba(2,2,6,.82) 0 " + Math.round(3 * pxPerM) +
          "px, " + dark + " " + Math.round(6 * pxPerM) + "px)";
      } else if (dimPx > 0) {
        veil.style.background = "radial-gradient(circle at " + cx + " " +
          cy + ", rgba(2,2,6,0) 0 " + clearPx + "px, " + mid + " " +
          Math.max(clearPx + 1, dimPx) + "px, " + dark + " " +
          (dimPx + Math.round(2.5 * pxPerM)) + "px)";
      } else {
        veil.style.background = dark;
      }
    });
  }

  /* ---------- 5) Campagne, autosave, backup, barra collassata ---------- */
  var campagnePanel = null, campagneOpen = false;
  var autosavePill = null, lastStateHash = "", lastChangeAt = 0;
  var backupError = "";
  function loadBackups() {
    try {
      var list = JSON.parse(G.localStorage.getItem(BACKUP_KEY) || "[]");
      return Array.isArray(list) ? list : [];
    } catch (e) { return []; }
  }
  function storeBackups(list) {
    var pruned = pruneBackups(list, prefs.autosave.keep, BACKUP_MAX_CHARS);
    G.localStorage.setItem(BACKUP_KEY, JSON.stringify(pruned));
    return pruned;
  }
  function makeBackup(reason) {
    var st = stateRef();
    if (!st || playerMode) return false;
    var json;
    try { json = JSON.stringify(st); } catch (e) { return false; }
    var hash = hashStr(json);
    var list = loadBackups();
    if (list.length && list[0].hash === hash && reason === "auto")
      return false;
    var entry = {
      at: Date.now(), hash: hash,
      name: st.campaignName || "Campagna",
      reason: reason || "manuale", json: json
    };
    try {
      storeBackups([entry].concat(list));
      backupError = "";
      prefs.autosave.lastBackupAt = entry.at;
      prefs.autosave.lastBackupHash = hash;
      savePrefs();
      renderBackups(); syncAutosavePill();
      return true;
    } catch (e) {
      backupError = "memoria locale piena: backup di versione saltato";
      syncAutosavePill();
      return false;
    }
  }
  function fmtWhen(ts) {
    if (!ts) return "mai";
    var d = new Date(ts);
    return d.toLocaleDateString("it-IT") + " " +
      d.toLocaleTimeString("it-IT",
        { hour: "2-digit", minute: "2-digit" });
  }
  function syncAutosavePill() {
    /* Niente pillola testuale: aggiorna solo tooltip/stato della
       fiamma fissa in topbar, senza spostare nulla. */
    var flame = autosavePill || $("#autosaveLbl");
    if (!flame) return;
    var a = prefs.autosave;
    var dirtyFile = !!G.campaignDirty;
    flame.classList.toggle("warn", !!backupError || dirtyFile);
    var detail = !a.enabled
      ? "versioni di backup spente"
      : backupError
        ? backupError
        : "versione di backup ogni " +
          (a.intervalMin === 0 ? "mai (off)" : a.intervalMin < 1 ? "30 s" : a.intervalMin + " min") +
          ", ultima " +
          (a.lastBackupAt
            ? new Date(a.lastBackupAt).toLocaleTimeString("it-IT",
                { hour: "2-digit", minute: "2-digit" })
            : "—") +
          (dirtyFile ? ", modifiche non ancora su file" : "");
    if (flame.dataset.backupDetail !== detail) {
      flame.dataset.backupDetail = detail;
      if (typeof G.__braciereAutosaveUi === "function" &&
          !flame.classList.contains("saving") &&
          !flame.classList.contains("error"))
        G.__braciereAutosaveUi(
          flame.dataset.lastSaved ? "saved" : "ready");
    }
  }
  function renderBackups() {
    var box = $("#f30BackupList");
    if (!box) return;
    var list = loadBackups();
    var sig = list.map(function (b) { return b.at + b.hash; }).join("|") +
      backupError;
    if (box.dataset.sig === sig) return;
    box.dataset.sig = sig;
    box.innerHTML = (backupError
      ? "<p class=\"dice-hint\" role=\"alert\">⚠ " + esc(backupError) +
        ". Libera spazio o riduci le versioni conservate.</p>" : "") +
      (list.length ? list.map(function (b, i) {
        return "<div class=\"f30-backup-row\">" +
          "<span class=\"nm\">" + esc(b.name) +
          "<small>" + esc(fmtWhen(b.at)) + " · " +
          esc(b.reason === "auto" ? "automatica" : "manuale") + " · " +
          Math.max(1, Math.round(b.json.length / 1024)) + " KB</small></span>" +
          "<button type=\"button\" class=\"btn small\" data-f30-restore=\"" +
          i + "\">Ripristina</button>" +
          "<button type=\"button\" class=\"btn small\" data-f30-download=\"" +
          i + "\">Scarica .braciere</button>" +
          "<button type=\"button\" class=\"btn small danger\" " +
          "data-f30-delbackup=\"" + i + "\">Elimina</button></div>";
      }).join("")
      : "<p class=\"dice-hint\">Nessuna versione locale ancora: la prima " +
        "arriva col prossimo autosave, oppure premi «Crea versione ora».</p>");
  }
  function restoreBackup(index) {
    var list = loadBackups();
    var b = list[index];
    if (!b) return;
    var doRestore = function () {
      try {
        makeBackup("manuale"); /* la corrente non si perde */
        var parsed = JSON.parse(b.json);
        var next = typeof G.sanitizeState === "function"
          ? G.sanitizeState(parsed) : parsed;
        G.state = next;
        if (typeof G.save === "function") G.save();
        if (typeof G.refreshAll === "function") G.refreshAll();
        if (typeof G.updateCampaignUI === "function")
          G.updateCampaignUI();
        if (typeof G.publishPlayerSnapshot === "function")
          G.publishPlayerSnapshot(true);
        renderVisionControls(); renderBackups(); syncAutosavePill();
        toast("Versione del " + fmtWhen(b.at) + " ripristinata. " +
          "La campagna precedente è stata salvata come versione.");
      } catch (e) {
        toast("Ripristino non riuscito: versione illeggibile.", true);
      }
    };
    if (typeof G.confirmDialog === "function") {
      G.confirmDialog("Ripristinare questa versione?",
        "«" + b.name + "» del " + fmtWhen(b.at) +
        " sostituirà la campagna attuale su questo dispositivo. " +
        "Prima creo una versione di sicurezza della campagna corrente.",
        "Ripristina").then(function (ok) { if (ok) doRestore(); });
    } else doRestore();
  }
  function downloadBackup(index) {
    var b = loadBackups()[index];
    if (!b) return;
    var contents = "{\"app\":\"braciere\",\"formatVersion\":1,\"name\":" +
      JSON.stringify(b.name) + ",\"savedAt\":" +
      JSON.stringify(new Date(b.at).toISOString()) +
      ",\"state\":" + b.json + "}";
    var blob = new Blob([contents], { type: "application/json" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = (b.name || "campagna").replace(/[^\w\- ]+/g, "")
      .trim().replace(/\s+/g, "-").toLowerCase() +
      "-versione.braciere";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
  }
  function hideCampagne() {
    if (!campagneOpen) return;
    campagneOpen = false;
    document.documentElement.classList.remove("f30-campagne-open");
    var barH = $("#v22CampaignBar");
    if (barH) barH.style.display = "none";
    var recH = $("#v22RecentsPanel");
    if (recH) { recH.hidden = true; recH.style.display = "none"; }
    if (campagnePanel) campagnePanel.hidden = true;
    var btn = $("#f30CampagneBtn");
    if (btn) btn.setAttribute("aria-pressed", "false");
    var tabBtn = $("#f30CampagneTabBtn");
    if (tabBtn) {
      tabBtn.setAttribute("aria-pressed", "false");
      tabBtn.setAttribute("aria-selected", "false");
    }
  }
  function openCampagne() {
    if (playerMode) return;
    initCampagne();
    if (!campagnePanel) return;
    /* vista Archivio come contenitore (pannello laterale visibile),
       poi mostriamo solo la sezione Campagne */
    if (typeof G.setView === "function" &&
        document.body.getAttribute("data-view") !== "archivio")
      G.setView("archivio");
    else if (typeof G.setTab === "function")
      G.setTab("archivio");
    $$(".tab-panel").forEach(function (p) { p.hidden = true; });
    campagnePanel.hidden = false;
    campagneOpen = true;
    document.documentElement.classList.add("f30-campagne-open");
    try { collapseCampaignBar(); } catch (e) {}
    var btn = $("#f30CampagneBtn");
    if (btn) btn.setAttribute("aria-pressed", "true");
    var tabBtn = $("#f30CampagneTabBtn");
    if (tabBtn) {
      tabBtn.setAttribute("aria-pressed", "true");
      tabBtn.setAttribute("aria-selected", "true");
    }
    renderBackups(); syncAutosavePill(); syncCampagneControls();
    var scroller = $(".tab-scroll");
    if (scroller) scroller.scrollTop = 0;
  }
  function syncCampagneControls() {
    var a = prefs.autosave;
    var en = $("#f30AutosaveEnabled");
    if (en) en.checked = a.enabled &&
      (!stateRef() || stateRef().autosaveOn !== false);
    var iv = $("#f30AutosaveInterval");
    if (iv && document.activeElement !== iv) iv.value = a.intervalMin;
    var keep = $("#f30AutosaveKeep");
    if (keep && document.activeElement !== keep) keep.value = a.keep;
    var name = $("#f30CampagneName");
    var st = stateRef();
    if (name && document.activeElement !== name)
      name.textContent = (st && st.campaignName) || "Campagna";
    var status = $("#f30CampagneStatus");
    if (status) status.textContent = G.campaignDirty
      ? "● Modifiche non salvate su file (copia sul dispositivo aggiornata)"
      : G.campaignFileSaved
        ? "✓ Salvata su file" + (G.campaignPath ? " · " + G.campaignPath : "")
        : "Copia di lavoro su questo dispositivo, non ancora su file";
  }
  function clickExisting(sel) {
    var b = $(sel);
    if (b) { b.click(); return true; }
    toast("Comando non disponibile in questa finestra.", true);
    return false;
  }
  function initCampagne() {
    if (playerMode || campagnePanel) return;
    var scroller = $(".tab-scroll");
    if (!scroller) return;
    campagnePanel = document.createElement("section");
    campagnePanel.className = "tab-panel";
    campagnePanel.id = "tab-campagnef";
    campagnePanel.setAttribute("role", "tabpanel");
    campagnePanel.setAttribute("aria-label", "Campagne e backup");
    campagnePanel.hidden = true;
    campagnePanel.innerHTML =
      "<div class=\"section-card\">" +
      "<h3 class=\"section-title\" style=\"margin-top:0\">Campagne " +
      "<span class=\"hint\">file, autosave e versioni locali</span></h3>" +
      "<p style=\"font-size:18px;font-weight:900;margin:4px 0\" " +
      "id=\"f30CampagneName\">Campagna</p>" +
      "<p class=\"dice-hint\" id=\"f30CampagneStatus\" role=\"status\"></p>" +
      "<div class=\"arch-actions\">" +
      "<button type=\"button\" class=\"btn primary\" id=\"f30CampSave\">" +
      "Salva campagna</button>" +
      "<button type=\"button\" class=\"btn\" id=\"f30CampSaveAs\">" +
      "Salva con nome…</button>" +
      "<button type=\"button\" class=\"btn\" id=\"f30CampOpen\">Apri…</button>" +
      "<button type=\"button\" class=\"btn\" id=\"f30CampNew\">Nuova</button>" +
      "<button type=\"button\" class=\"btn\" id=\"f30CampArchive\">" +
      "Archivio completo (mappe, recenti, finestre)</button></div>" +
      "<p class=\"dice-hint\">Salva/Apri/Nuova usano gli stessi comandi " +
      "dell'Archivio: un solo percorso, niente logiche duplicate.</p></div>" +
      "<div class=\"section-card\">" +
      "<h3 class=\"section-title\" style=\"margin-top:0\">" +
      "Salvataggio automatico e versioni locali</h3>" +
      "<label class=\"autosave-row\"><input type=\"checkbox\" " +
      "id=\"f30AutosaveEnabled\"> Autosave attivo " +
      "<span style=\"color:var(--muted);font-weight:600\">(stesso " +
      "interruttore di Archivio/Impostazioni)</span></label>" +
      "<div class=\"setting-row\"><label for=\"f30AutosaveInterval\">" +
      "Crea una versione locale ogni (se la campagna cambia)" +
      "</label><select id=\"f30AutosaveInterval\">" +
      "<option value=\"0.5\">30 secondi</option>" +
      "<option value=\"1\">1 minuto (consigliato)</option>" +
      "<option value=\"2\">2 minuti</option>" +
      "<option value=\"5\">5 minuti</option>" +
      "<option value=\"10\">10 minuti</option>" +
      "<option value=\"0\">Mai (off)</option></select></div>" +
      "<div class=\"setting-row\"><label for=\"f30AutosaveKeep\">" +
      "Versioni locali da conservare</label>" +
      "<input type=\"number\" id=\"f30AutosaveKeep\" min=\"1\" max=\"20\" " +
      "step=\"1\" style=\"width:96px\"></div>" +
      "<p class=\"dice-hint\"><b>Perché prima vedevi 10 minuti?</b> " +
      "Era solo l'intervallo delle <b>versioni di backup</b>, non del " +
      "salvataggio: le modifiche si salvano sul dispositivo quasi " +
      "subito (debounce sotto 1 secondo) e su file desktop in automatico. " +
      "Ora il default versioni è <b>1 minuto</b>: abbastanza frequente " +
      "da recuperare quasi tutto, senza riempire la memoria. " +
      "L'intervallo qui sopra regola le <b>versioni</b> a rotazione " +
      "qui sotto, utili per tornare indietro. Tetto di sicurezza " +
      "circa 1,5 MB in totale: con mappe fotografiche enormi una " +
      "versione può essere saltata e l'indicatore lo segnala.</p>" +
      "<div class=\"arch-actions\">" +
      "<button type=\"button\" class=\"btn small primary\" " +
      "id=\"f30BackupNow\">Crea versione ora</button></div>" +
      "<div id=\"f30BackupList\"></div></div>";
    scroller.appendChild(campagnePanel);
    on($("#f30CampSave", campagnePanel), "click", function () {
      clickExisting("#saveCampaignBtn"); });
    on($("#f30CampSaveAs", campagnePanel), "click", function () {
      clickExisting("#saveCampaignAsBtn"); });
    on($("#f30CampOpen", campagnePanel), "click", function () {
      clickExisting("#openCampaignBtn"); });
    on($("#f30CampNew", campagnePanel), "click", function () {
      clickExisting("#newCampaignBtn"); });
    on($("#f30CampArchive", campagnePanel), "click", function () {
      hideCampagne();
      if (typeof G.setView === "function") G.setView("archivio");
    });
    on($("#f30BackupNow", campagnePanel), "click", function () {
      if (makeBackup("manuale"))
        toast("Versione locale creata.");
      else toast("Versione non creata: " +
        (backupError || "nessuna modifica da salvare."), true);
      renderBackups();
    });
    on($("#f30AutosaveEnabled", campagnePanel), "change", function () {
      prefs.autosave.enabled = this.checked;
      var st = stateRef();
      if (st) {
        st.autosaveOn = this.checked;
        if (typeof G.save === "function") G.save();
      }
      ["#autosaveToggle", "#setAutosave"].forEach(function (sel) {
        var el = $(sel); if (el) el.checked = prefs.autosave.enabled;
      });
      savePrefs(); syncAutosavePill();
    });
    on($("#f30AutosaveInterval", campagnePanel), "change", function () {
      prefs.autosave.intervalMin = clamp(+this.value, 0, 240);
      this.value = prefs.autosave.intervalMin;
      savePrefs(); syncAutosavePill();
    });
    on($("#f30AutosaveKeep", campagnePanel), "change", function () {
      prefs.autosave.keep = Math.round(clamp(+this.value, 1, 20));
      this.value = prefs.autosave.keep;
      savePrefs();
      try { storeBackups(loadBackups()); } catch (e) { /* segnalato poi */ }
      renderBackups();
    });
    campagnePanel.addEventListener("click", function (e) {
      var r = e.target.closest && e.target.closest("[data-f30-restore]");
      var d = e.target.closest && e.target.closest("[data-f30-download]");
      var x = e.target.closest && e.target.closest("[data-f30-delbackup]");
      if (r) restoreBackup(+r.getAttribute("data-f30-restore"));
      else if (d) downloadBackup(+d.getAttribute("data-f30-download"));
      else if (x) {
        var list = loadBackups();
        list.splice(+x.getAttribute("data-f30-delbackup"), 1);
        try { G.localStorage.setItem(BACKUP_KEY, JSON.stringify(list)); }
        catch (err) { /* ignore */ }
        renderBackups();
      }
    });
    /* voci di navigazione dedicate */
    var nav = $(".view-nav");
    if (nav && !$("#f30CampagneBtn")) {
      var btn = document.createElement("button");
      btn.type = "button"; btn.id = "f30CampagneBtn";
      btn.setAttribute("aria-pressed", "false");
      btn.title = "Campagne: file, autosave, backup di versioni";
      btn.textContent = "Campagne";
      var archBtn = $("[data-view-btn=\"archivio\"]", nav);
      nav.insertBefore(btn, archBtn ? archBtn.nextSibling : null);
      on(btn, "click", openCampagne);
      var searchBtn = document.createElement("button");
      searchBtn.type = "button"; searchBtn.id = "f30SearchBtn";
      searchBtn.title = "Ricerca intelligente con sinonimi e refusi " +
        "(Ctrl+Alt+K)";
      searchBtn.textContent = "Cerca";
      nav.appendChild(searchBtn);
      on(searchBtn, "click", openSearchPanel);
    }
    var sideTabs = $(".side-tabs");
    if (sideTabs && !$("#f30CampagneTabBtn")) {
      var tabBtn = document.createElement("button");
      tabBtn.type = "button"; tabBtn.id = "f30CampagneTabBtn";
      tabBtn.setAttribute("role", "tab");
      tabBtn.setAttribute("aria-pressed", "false");
      tabBtn.setAttribute("aria-selected", "false");
      tabBtn.textContent = "Campagne";
      var tools = $(".side-tools", sideTabs);
      sideTabs.insertBefore(tabBtn, tools || null);
      on(tabBtn, "click", openCampagne);
    }
    /* La fiamma salvataggio in topbar apre Campagne: nessun secondo
       indicatore/pillola accanto. */
    var topbar = $("header.topbar");
    if (topbar && !autosavePill) {
      autosavePill = $("#autosaveLbl", topbar);
      if (autosavePill && !autosavePill.dataset.campagneBound) {
        autosavePill.dataset.campagneBound = "1";
        on(autosavePill, "click", openCampagne);
      }
    }
    syncAutosavePill();
  }
  function collapseCampaignBar() {
    var bar = $("#v22CampaignBar");
    if (!bar || playerMode) return;
    var showCampaign = !!campagneOpen && !panelMode;
    document.documentElement.classList.toggle("f30-campagne-open", showCampaign);
    bar.style.display = showCampaign ? "" : "none";
    var recPanel = $("#v22RecentsPanel");
    if (recPanel && !showCampaign) {
      recPanel.hidden = true;
      recPanel.style.display = "none";
    }
    var chip = $("#campaignChip");
    if (chip) chip.style.display = "none";
    bar.classList.toggle("f30-collapsed", prefs.campaignBarCollapsed);
    if (!$("#f30BarToggle", bar)) {
      var t = document.createElement("button");
      t.type = "button"; t.id = "f30BarToggle";
      t.className = "btn small";
      t.textContent = prefs.campaignBarCollapsed
        ? "Espandi barra campagna" : "Collassa";
      t.setAttribute("aria-expanded",
        prefs.campaignBarCollapsed ? "false" : "true");
      bar.appendChild(t);
      on(t, "click", function () {
        prefs.campaignBarCollapsed = !prefs.campaignBarCollapsed;
        savePrefs();
        bar.classList.toggle("f30-collapsed",
          prefs.campaignBarCollapsed);
        t.textContent = prefs.campaignBarCollapsed
          ? "Espandi barra campagna" : "Collassa";
        t.setAttribute("aria-expanded",
          prefs.campaignBarCollapsed ? "false" : "true");
      });
    }
  }
  function autosaveTick() {
    if (playerMode || panelMode) return;
    var st = stateRef();
    if (!st) return;
    var json;
    try { json = JSON.stringify(st); } catch (e) { return; }
    var hash = hashStr(json);
    var changed = hash !== lastStateHash;
    if (changed) { lastStateHash = hash; lastChangeAt = Date.now(); }
    var a = prefs.autosave;
    if (a.enabled && st.autosaveOn !== false &&
        hash !== a.lastBackupHash &&
        backupDue(a.lastBackupAt, a.intervalMin, true, Date.now()))
      makeBackup("auto");
    syncAutosavePill();
    if (campagneOpen) syncCampagneControls();
  }

  /* ---------- 7) ricerca fuzzy: pannello + hook input esistenti ---------- */
  function guidaItems() {
    var items = [];
    if (Array.isArray(G.__braciereGuida)) {
      return G.__braciereGuida.map(function (v) {
        return { title: v.titolo, hint: "Guida DM · " + v.categoria,
                 kind: "guida", query: v.titolo,
                 keywords: (v.categoria + " " + (v.tag || []).join(" ") +
                   " " + (v.corpo || "")).slice(0, 500) };
      });
    }
    $$("#guidaList .guida-card, #guidaList article").forEach(function (card) {
      var h = $("h4", card);
      if (!h) return;
      var title = h.textContent.replace(/\s+/g, " ").trim();
      items.push({ title: title, hint: "Guida DM", kind: "guida",
                   keywords: (card.textContent || "").slice(0, 400),
                   query: title });
    });
    return items;
  }
  function searchCorpus() {
    var items = [];
    [["mappa", "Mappa"], ["schede", "Schede personaggio"],
     ["mostri", "Mostri e bestiario"], ["dadi", "Dadi"],
     ["sessione", "Sessione e iniziativa"], ["incantesimi", "Magie"],
     ["archivio", "Archivio"], ["campagne", "Campagne e backup"],
     ["diario", "Diario"], ["guida", "Guida DM"],
     ["impostazioni", "Impostazioni"]].forEach(function (x) {
      items.push({ title: x[1], hint: "Sezione", kind: "sezione",
                   view: x[0], keywords: x[0] });
    });
    var st = stateRef();
    ((st && st.characters) || []).forEach(function (c) {
      items.push({ title: c.name, hint: "Personaggio", kind: "personaggio",
                   charId: c.id, keywords: c.cls || "" });
    });
    (G.__braciereBestiary || []).forEach(function (m) {
      items.push({ title: m.name, hint: "Mostro · GS " + m.cr,
                   kind: "mostro", query: m.name,
                   keywords: m.type + " " + (m.tema || "") + " " +
                     (m.categoria || "") + " " +
                     (m.traits || "").slice(0, 160) });
    });
    (G.__braciereSpells || []).forEach(function (sp) {
      items.push({ title: sp[0],
                   hint: "Magia · " + (sp[1] === "Trucchetto"
                     ? "trucchetto" : "livello " + sp[1]),
                   kind: "magia", query: sp[0],
                   keywords: (sp[2] || "") + " " + (sp[3] || "") + " " +
                     (sp[14] || "") + " " +
                     String(sp[8] || "").slice(0, 160) });
    });
    /* catalogo oggetti + archetipi NPC 5.0, stesse righe risultato */
    var contenuti = G.__braciereContenuti50 || {};
    (contenuti.oggetti || []).forEach(function (o) {
      items.push({ title: o.name,
                   hint: "Oggetto · " + o.categoria + " · " + o.price + " mo",
                   kind: "oggetto", query: o.name,
                   keywords: o.categoria + " " + o.sottocategoria + " " +
                     o.rarita + " " + o.tema + " " + o.proprieta });
    });
    (contenuti.npcArchetipi || []).forEach(function (n) {
      items.push({ title: n.name,
                   hint: "NPC archetipo · " + n.role,
                   kind: "npc", query: n.name,
                   keywords: n.role + " " + n.tema + " " +
                     n.abilitaChiave + " " + n.descrizione });
    });
    return items.concat(guidaItems());
  }
  function goToSearchItem(item) {
    closeSearchPanel();
    if (item.kind === "sezione") {
      if (item.view === "campagne") { openCampagne(); return; }
      if (typeof G.setView === "function") G.setView(item.view);
      return;
    }
    if (item.kind === "personaggio") {
      if (typeof G.selectCharacter === "function")
        G.selectCharacter(item.charId, false);
      if (typeof G.setView === "function") G.setView("schede");
      return;
    }
    var map = { mostro: ["mostri", "#bestiarySearch"],
                magia: ["incantesimi", "#spellSearch"],
                guida: ["guida", "#guidaSearch"],
                oggetto: ["sessione", "#lootName"],
                npc: ["mostri", "#npcSearch"] };
    var dest = map[item.kind];
    if (!dest) return;
    if (typeof G.setView === "function") G.setView(dest[0]);
    if (item.kind === "npc" &&
        typeof G.__braciereShowNpcPane === "function")
      G.__braciereShowNpcPane();
    setTimeout(function () {
      var input = $(dest[1]);
      if (input) {
        input.value = item.query || item.title;
        input.dispatchEvent(new Event("input", { bubbles: true }));
      }
    }, 60);
  }
  var searchBack = null;
  function closeSearchPanel() {
    if (searchBack) searchBack.hidden = true;
  }
  function openSearchPanel() {
    if (playerMode) return;
    if (!searchBack) {
      searchBack = document.createElement("div");
      searchBack.className = "f30-search-back";
      searchBack.innerHTML =
        "<div class=\"f30-search\" role=\"dialog\" aria-modal=\"true\" " +
        "aria-label=\"Ricerca intelligente\">" +
        "<input type=\"search\" id=\"f30SearchInput\" autocomplete=\"off\" " +
        "placeholder=\"Cerca anche in inglese o con refusi: fireball, " +
        "dragho, soldi, riposo…\" aria-label=\"Ricerca intelligente\">" +
        "<p class=\"dice-hint\">Sinonimi italiano/inglese e tolleranza " +
        "ai refusi su Guida, Magie, Mostri, personaggi e sezioni. " +
        "Esc chiude.</p><div id=\"f30SearchResults\"></div></div>";
      document.body.appendChild(searchBack);
      on(searchBack, "click", function (e) {
        if (e.target === searchBack) closeSearchPanel();
      });
      var input = $("#f30SearchInput", searchBack);
      var results = $("#f30SearchResults", searchBack);
      on(input, "input", function () {
        var found = fuzzySearch(searchCorpus(), input.value, 16);
        results.innerHTML = !input.value.trim()
          ? ""
          : found.length ? found.map(function (r, i) {
              return "<button type=\"button\" class=\"res\" data-f30-res=\"" +
                i + "\"><span>" + esc(r.item.title) + "</span><small>" +
                esc(r.item.hint) + "</small></button>";
            }).join("")
          : "<p class=\"dice-hint\">Niente trovato: prova un sinonimo " +
            "(«soldi», «buio», «fireball») o togli qualche lettera.</p>";
        $$("[data-f30-res]", results).forEach(function (b) {
          on(b, "click", function () {
            goToSearchItem(found[+b.getAttribute("data-f30-res")].item);
          });
        });
      });
      on(input, "keydown", function (e) {
        if (e.key === "Enter") {
          var first = $("[data-f30-res]", results);
          if (first) first.click();
        }
      });
    }
    searchBack.hidden = false;
    var inp = $("#f30SearchInput", searchBack);
    if (inp) { inp.focus(); inp.select(); }
  }
  function hookSearchInput(input, corpusFn, label) {
    if (!input || input.dataset.f30Hooked) return;
    input.dataset.f30Hooked = "1";
    var box = document.createElement("div");
    box.className = "f30-suggest";
    box.hidden = true;
    input.parentNode.insertBefore(box, input.nextSibling);
    var timer = null;
    on(input, "input", function () {
      clearTimeout(timer);
      timer = setTimeout(function () {
        var q = input.value.trim();
        if (q.length < 3) { box.hidden = true; return; }
        var found = fuzzySearch(corpusFn(), q, 5)
          .filter(function (r) {
            return normText(r.item.title) !== normText(q);
          });
        if (!found.length) { box.hidden = true; return; }
        box.hidden = false;
        box.innerHTML = "<span>Forse cercavi (" + label + "):</span>" +
          found.map(function (r, i) {
            return "<button type=\"button\" data-f30-sug=\"" + i + "\">" +
              esc(r.item.title) + "</button>";
          }).join("");
        $$("[data-f30-sug]", box).forEach(function (b) {
          on(b, "click", function () {
            input.value = found[+b.getAttribute("data-f30-sug")]
              .item.query || found[+b.getAttribute("data-f30-sug")].item.title;
            input.dispatchEvent(new Event("input", { bubbles: true }));
            box.hidden = true;
          });
        });
      }, 220);
    });
  }
  function initSearch() {
    if (playerMode) return;
    hookSearchInput($("#guidaSearch"), function () {
      var items = guidaItems();
      /* termini canonici dei sinonimi: funzionano anche a lista filtrata */
      ["monete e cambi", "riposo lungo", "riposo breve", "condizioni",
       "prezzi", "negozio", "trappole", "bottino", "locanda", "re e nobili"]
        .forEach(function (t) {
          items.push({ title: t, hint: "Guida", kind: "guida",
                       query: t.split(" ")[0], keywords: t });
        });
      return items;
    }, "Guida");
    hookSearchInput($("#spellSearch"), function () {
      return (G.__braciereSpells || []).map(function (sp) {
        return { title: sp[0], hint: "Magia", kind: "magia",
                 query: sp[0], keywords: (sp[2] || "") + " " + (sp[3] || "") +
                   " " + (sp[14] || "") };
      });
    }, "Magie");
    hookSearchInput($("#bestiarySearch"), function () {
      return (G.__braciereBestiary || []).map(function (m) {
        return { title: m.name, hint: "Mostro", kind: "mostro",
                 query: m.name, keywords: (m.type || "") + " " +
                   (m.tema || "") + " " + (m.categoria || "") };
      });
    }, "Mostri");
    /* palette globale Ctrl/Cmd+K: suggerimenti sotto l'input */
    var paletteTimer = setInterval(function () {
      var input = $("#paletteInput");
      if (input && !input.dataset.f30Hooked) {
        hookSearchInput(input, searchCorpus, "globale");
      }
      if (input && input.dataset.f30Hooked)
        clearInterval(paletteTimer);
    }, 900);
    setTimeout(function () { clearInterval(paletteTimer); }, 30000);
    document.addEventListener("keydown", function (e) {
      if ((e.ctrlKey || e.metaKey) && e.altKey &&
          (e.key === "k" || e.key === "K")) {
        e.preventDefault(); openSearchPanel();
      }
      if (e.key === "Escape") closeSearchPanel();
    });
  }

  /* ---------- 8) orologio di mondo + calendario ---------- */
  function clockState() {
    var st = stateRef();
    if (st && st.clock) return st.clock;
    try {
      var raw = JSON.parse(G.localStorage.getItem(STORE_KEY) || "{}");
      if (raw && raw.clock) return raw.clock;
    } catch (e) { /* default */ }
    return { day: 1, minutes: 480 };
  }
  function advanceWorldClock(minutes) {
    if (typeof G.__braciereAdvanceClock === "function" && stateRef()) {
      G.__braciereAdvanceClock(minutes);
    } else {
      var st = stateRef();
      if (!st) return;
      if (!st.clock) st.clock = { day: 1, minutes: 480, timers: [] };
      var total = st.clock.minutes + minutes;
      st.clock.day += Math.floor(total / 1440);
      st.clock.minutes = ((total % 1440) + 1440) % 1440;
      if (typeof G.save === "function") G.save();
      if (typeof G.__braciereRenderClock === "function")
        G.__braciereRenderClock();
    }
    if (typeof G.publishPlayerSnapshot === "function" && !playerMode)
      G.publishPlayerSnapshot(true);
    syncClockWidgets();
  }
  function clockLabel() {
    var c = clockState();
    var d = formatCalendarDate(c.day, c.minutes, prefs.calendar);
    return { date: d, phase: dayPhase(c.minutes),
             text: d.label + " · " + dayPhase(c.minutes) };
  }
  function calendarFormHTML(prefix) {
    var cal = prefs.calendar;
    return "<label>Mesi (Nome:giorni, separati da virgola)" +
      "<textarea id=\"" + prefix + "Months\" rows=\"3\">" +
      esc(cal.monthsText) + "</textarea></label>" +
      "<label>Giorni della settimana (separati da virgola)" +
      "<input id=\"" + prefix + "Weekdays\" value=\"" +
      esc(cal.weekdaysText) + "\"></label>" +
      "<label>Anno di partenza (giorno 1 = 1° del primo mese)" +
      "<input id=\"" + prefix + "Year\" type=\"number\" value=\"" +
      cal.startYear + "\"></label>" +
      "<label>Era (facoltativa, es. d.B.)" +
      "<input id=\"" + prefix + "Era\" value=\"" + esc(cal.era) +
      "\" maxlength=\"24\"></label>" +
      "<button type=\"button\" class=\"btn small primary\" id=\"" +
      prefix + "Save\">Salva calendario</button>" +
      "<button type=\"button\" class=\"btn small\" id=\"" + prefix +
      "Reset\">Calendario gregoriano</button>";
  }
  function wireCalendarForm(root, prefix) {
    on($("#" + prefix + "Save", root), "click", function () {
      prefs.calendar = parseCalendar({
        monthsText: $("#" + prefix + "Months", root).value,
        weekdaysText: $("#" + prefix + "Weekdays", root).value,
        startYear: +$("#" + prefix + "Year", root).value,
        era: $("#" + prefix + "Era", root).value,
        weekdayOffset: prefs.calendar.weekdayOffset
      });
      savePrefs(); syncClockWidgets();
      if (typeof G.publishPlayerSnapshot === "function")
        G.publishPlayerSnapshot(true);
      toast("Calendario aggiornato: " + clockLabel().date.label);
    });
    on($("#" + prefix + "Reset", root), "click", function () {
      prefs.calendar = parseCalendar(DEFAULT_CALENDAR);
      savePrefs(); syncClockWidgets();
      toast("Calendario gregoriano ripristinato.");
    });
  }
  var clockWidget = null;
  var clockAutoOn = false, clockAutoTimer = null;
  function setClockAuto(on) {
    clockAutoOn = !!on;
    if (clockAutoTimer) { clearInterval(clockAutoTimer); clockAutoTimer = null; }
    if (clockAutoOn) {
      clockAutoTimer = setInterval(function () {
        if (document.hidden) return;
        advanceWorldClock(1);
      }, 5000);
    }
    ["#f30ClockAuto", "#f30ClockAutoFull"].forEach(function (sel) {
      var b = $(sel);
      if (!b) return;
      b.setAttribute("aria-pressed", clockAutoOn ? "true" : "false");
      if (sel === "#f30ClockAuto")
        b.textContent = clockAutoOn ? "⏸ Ferma" : "▶ Scorri";
      else
        b.textContent = clockAutoOn ? "⏸ Ferma scorrimento" : "▶ Scorri tempo";
    });
  }
  function clampClockWidget() {
    if (!clockWidget) return;
    var vp = $("#mapViewport");
    if (!vp) return;
    var maxX = Math.max(0, vp.clientWidth - clockWidget.offsetWidth - 4);
    var maxY = Math.max(0, vp.clientHeight - 40);
    if (clockUi.x == null) clockUi.x = 12;
    if (clockUi.y == null) clockUi.y = 12;
    clockUi.x = clamp(clockUi.x, 0, maxX);
    clockUi.y = clamp(clockUi.y, 0, maxY);
    clockWidget.style.left = Math.round(clockUi.x) + "px";
    clockWidget.style.top = Math.round(clockUi.y) + "px";
    clockWidget.style.right = "auto";
  }
  function applyClockWidgetUi() {
    if (!clockWidget) return;
    var visible = !clockUi.hidden && !clockUi.detached;
    clockWidget.style.display = visible ? "" : "none";
    clockWidget.classList.toggle("collapsed", !!clockUi.collapsed);
    clampClockWidget();
    var cb = $("#f30ClockCollapse", clockWidget);
    if (cb) {
      cb.textContent = clockUi.collapsed ? "▸" : "▾";
      cb.setAttribute("aria-expanded", clockUi.collapsed ? "false" : "true");
      cb.title = clockUi.collapsed ? "Espandi orologio" : "Comprimi orologio";
      cb.setAttribute("aria-label", cb.title);
    }
    var showBtn = $("#f30ClockShowBtn");
    if (showBtn) {
      showBtn.setAttribute("aria-pressed", visible ? "true" : "false");
      showBtn.title = visible
        ? "Nascondi l'orologio dalla mappa"
        : "Mostra l'orologio sulla mappa";
    }
  }
  function ensureClockShowButton() {
    if (playerMode || panelMode) return;
    var toolbar = $(".map-toolbar");
    if (!toolbar || $("#f30ClockShowBtn")) return;
    var btn = document.createElement("button");
    btn.type = "button";
    btn.id = "f30ClockShowBtn";
    btn.className = "btn";
    btn.textContent = "Orologio";
    btn.setAttribute("aria-label", "Mostra o nascondi orologio di mondo");
    btn.addEventListener("click", function () {
      if (clockWidget && clockWidget.style.display !== "none" &&
          !clockUi.hidden && !clockUi.detached) {
        clockUi.hidden = true;
      } else {
        clockUi.hidden = false;
        clockUi.detached = false;
        clockUi.collapsed = false;
      }
      saveClockUi();
      applyClockWidgetUi();
    });
    var anchor = $("#mapSizeBtn") || toolbar.querySelector(".quick-map-ctl");
    toolbar.insertBefore(btn, anchor || null);
    applyClockWidgetUi();
  }
  function wireClockDrag() {
    if (!clockWidget) return;
    var head = $(".f30-clock-head", clockWidget);
    if (!head || head.dataset.dragBound) return;
    head.dataset.dragBound = "1";
    var drag = null;
    head.addEventListener("pointerdown", function (e) {
      if (e.button != null && e.button !== 0) return;
      if (e.target.closest && e.target.closest("button")) return;
      var vp = $("#mapViewport");
      if (!vp) return;
      var wr = clockWidget.getBoundingClientRect(), vr = vp.getBoundingClientRect();
      drag = { id: e.pointerId, dx: e.clientX - wr.left, dy: e.clientY - wr.top };
      try { head.setPointerCapture(e.pointerId); } catch (err) {}
      e.preventDefault(); e.stopPropagation();
    });
    head.addEventListener("pointermove", function (e) {
      if (!drag || e.pointerId !== drag.id) return;
      var vp = $("#mapViewport");
      if (!vp) return;
      var vr = vp.getBoundingClientRect();
      clockUi.x = clamp(e.clientX - vr.left - drag.dx, 0,
        Math.max(0, vp.clientWidth - clockWidget.offsetWidth - 4));
      clockUi.y = clamp(e.clientY - vr.top - drag.dy, 0,
        Math.max(0, vp.clientHeight - 40));
      clockWidget.style.left = Math.round(clockUi.x) + "px";
      clockWidget.style.top = Math.round(clockUi.y) + "px";
      clockWidget.style.right = "auto";
      e.preventDefault();
    });
    function endDrag(e) {
      if (!drag || e.pointerId !== drag.id) return;
      drag = null; saveClockUi();
    }
    head.addEventListener("pointerup", endDrag);
    head.addEventListener("pointercancel", endDrag);
  }
  function initClockWidget() {
    if (playerMode) return;
    ensureClockShowButton();
    var vp = $("#mapViewport");
    if (vp && !$("#f30Clock")) {
      clockWidget = document.createElement("div");
      clockWidget.id = "f30Clock";
      clockWidget.className = "f30-clock";
      clockWidget.setAttribute("role", "region");
      clockWidget.setAttribute("aria-label", "Orologio di mondo");
      clockWidget.innerHTML =
        "<div class=\"f30-clock-head\" title=\"Trascina per spostare l'orologio\">" +
        "<span class=\"f30-clock-grip\" aria-hidden=\"true\">⋮⋮</span>" +
        "<span class=\"when\" role=\"status\"></span>" +
        "<span class=\"f30-clock-btns\">" +
        "<button type=\"button\" id=\"f30ClockCollapse\" aria-expanded=\"true\" " +
        "aria-label=\"Comprimi orologio\" title=\"Comprimi orologio\">▾</button>" +
        "<button type=\"button\" id=\"f30ClockDetach\" " +
        "aria-label=\"Stacca finestra orologio\" title=\"Stacca in una finestra e togli dalla mappa\">⧉</button>" +
        "<button type=\"button\" id=\"f30ClockClose\" " +
        "aria-label=\"Nascondi orologio\" title=\"Nascondi dalla mappa (riaprilo da «Orologio»)\">×</button>" +
        "</span></div>" +
        "<div class=\"phase\"></div>" +
        "<div class=\"f30-clock-body\">" +
        "<div class=\"row\" role=\"group\" aria-label=\"Avanza il tempo\">" +
        "<button type=\"button\" class=\"btn\" data-f30-adv=\"10\">+10 min</button>" +
        "<button type=\"button\" class=\"btn\" data-f30-adv=\"60\">+1 ora</button>" +
        "<button type=\"button\" class=\"btn\" data-f30-adv=\"480\">Riposo lungo</button>" +
        "<button type=\"button\" class=\"btn\" data-f30-adv=\"1440\">+1 giorno</button>" +
        "</div><div class=\"row\">" +
        "<button type=\"button\" class=\"btn\" id=\"f30ClockAuto\" " +
        "aria-pressed=\"false\" title=\"Fai scorrere il tempo da solo (1 minuto ogni 5 secondi)\">▶ Scorri</button>" +
        "<button type=\"button\" class=\"btn\" id=\"f30ClockCfgBtn\" " +
        "aria-expanded=\"false\">Calendario</button></div>" +
        "<div class=\"f30-clock-pop\" id=\"f30ClockPop\" hidden>" +
        calendarFormHTML("f30Cal") + "</div></div>";
      vp.appendChild(clockWidget);
      $$("[data-f30-adv]", clockWidget).forEach(function (b) {
        on(b, "click", function () {
          advanceWorldClock(+b.getAttribute("data-f30-adv"));
        });
      });
      on($("#f30ClockDetach", clockWidget), "click", detachClock);
      on($("#f30ClockClose", clockWidget), "click", function () {
        clockUi.hidden = true; saveClockUi(); applyClockWidgetUi();
        toast("Orologio nascosto: riaprilo dal pulsante «Orologio» sulla mappa.");
      });
      on($("#f30ClockCollapse", clockWidget), "click", function () {
        clockUi.collapsed = !clockUi.collapsed; saveClockUi();
        applyClockWidgetUi();
      });
      on($("#f30ClockAuto", clockWidget), "click", function () {
        setClockAuto(!clockAutoOn);
      });
      on($("#f30ClockCfgBtn", clockWidget), "click", function () {
        var pop = $("#f30ClockPop", clockWidget);
        pop.hidden = !pop.hidden;
        this.setAttribute("aria-expanded", pop.hidden ? "false" : "true");
        if (!pop.hidden && clockUi.collapsed) {
          clockUi.collapsed = false; saveClockUi(); applyClockWidgetUi();
        }
      });
      wireCalendarForm(clockWidget, "f30Cal");
      wireClockDrag();
      /* i gesti sul widget non devono muovere la mappa */
      ["pointerdown", "click", "wheel", "dblclick"].forEach(function (ev) {
        clockWidget.addEventListener(ev, function (e) {
          e.stopPropagation();
        });
      });
      applyClockWidgetUi();
    }
    if (clockWidget) { applyClockWidgetUi(); clampClockWidget(); }
    /* controlli calendario anche nella card Sessione esistente */
    var clockNow = $("#clockNow");
    if (clockNow && !$("#f30ClockSession")) {
      var card = clockNow.closest(".section-card");
      if (card) {
        var extra = document.createElement("div");
        extra.id = "f30ClockSession";
        extra.innerHTML =
          "<p class=\"dice-hint\" id=\"f30ClockSessionLabel\" " +
          "role=\"status\"></p>" +
          "<details><summary style=\"font-weight:800;cursor:pointer\">" +
          "Calendario personalizzabile e finestra orologio</summary>" +
          "<div class=\"f30-clock-pop\">" + calendarFormHTML("f30CalS") +
          "<button type=\"button\" class=\"btn small\" " +
          "id=\"f30ClockDetach2\">Stacca finestra orologio</button>" +
          "</div></details>";
        card.appendChild(extra);
        wireCalendarForm(extra, "f30CalS");
        on($("#f30ClockDetach2", extra), "click", detachClock);
      }
    }
    syncClockWidgets();
  }
  function detachClock() {
    if (typeof G.__braciereDetach === "function") {
      var opened = false;
      try { opened = G.__braciereDetach("orologio"); } catch (e) {}
      if (opened) {
        clockUi.detached = true; clockUi.hidden = false;
        saveClockUi(); applyClockWidgetUi();
        toast("Orologio staccato: la finestra si apre a parte e l'orologio " +
          "sparisce dalla mappa. Per riaverlo usa «Orologio» sulla mappa.");
        return;
      }
    }
    var url = G.location.pathname + G.location.search + "#panel=orologio";
    var win = null;
    try {
      win = G.open(url, "braciere-panel-orologio",
        "width=520,height=420");
    } catch (e) { /* popup bloccata */ }
    if (win && win.focus) try { win.focus(); } catch (e) { /* ok */ }
    if (win) {
      clockUi.detached = true; clockUi.hidden = false;
      saveClockUi(); applyClockWidgetUi();
      toast("Orologio staccato in una finestra separata e tolto dalla mappa.");
    } else {
      toast("Finestra orologio bloccata: consenti le popup per " +
        "Braciere. In app desktop potrebbe aprirsi nel browser.", true);
    }
  }
  function syncClockWidgets() {
    var info = clockLabel();
    if (clockWidget) {
      var when = $(".when", clockWidget);
      var phase = $(".phase", clockWidget);
      if (when && when.textContent !== info.date.label)
        when.textContent = info.date.label;
      if (phase) phase.textContent = info.phase +
        " · giorno " + info.date.absDay + " di campagna" +
        (clockAutoOn ? " · tempo scorrevole" : "");
    }
    var sessionLbl = $("#f30ClockSessionLabel");
    if (sessionLbl && sessionLbl.textContent !== info.text)
      sessionLbl.textContent = info.text;
    var full = $("#f30ClockFull .big");
    if (full && full.textContent !== info.date.label)
      full.textContent = info.date.label;
    var fullPhase = $("#f30ClockFull .phase");
    if (fullPhase) fullPhase.textContent = info.phase +
      " · giorno " + info.date.absDay + " di campagna" +
      (clockAutoOn ? " · tempo scorrevole" : "");
  }
  function initClockPanel() {
    if (!clockPanelMode || playerMode) return;
    document.title = "Braciere — Orologio di mondo";
    var full = document.createElement("div");
    full.id = "f30ClockFull";
    full.className = "f30-clock-full";
    full.innerHTML = "<div class=\"box\">" +
      "<div style=\"font-weight:900;letter-spacing:.05em;" +
      "text-transform:uppercase;color:var(--ember)\">" +
      "Orologio di mondo</div>" +
      "<div class=\"big\" role=\"status\"></div>" +
      "<div class=\"phase\" style=\"color:var(--muted);font-weight:700\">" +
      "</div><div class=\"row\">" +
      "<button type=\"button\" class=\"btn\" data-f30-adv=\"10\">+10 min</button>" +
      "<button type=\"button\" class=\"btn\" data-f30-adv=\"60\">+1 ora</button>" +
      "<button type=\"button\" class=\"btn\" data-f30-adv=\"480\">" +
      "Riposo lungo (+8 ore)</button>" +
      "<button type=\"button\" class=\"btn\" data-f30-adv=\"1440\">" +
      "+1 giorno</button>" +
      "<button type=\"button\" class=\"btn\" id=\"f30ClockAutoFull\" " +
      "aria-pressed=\"false\" title=\"Fai scorrere il tempo da solo " +
      "(1 minuto ogni 5 secondi)\">▶ Scorri tempo</button></div>" +
      "<p class=\"dice-hint\">Sincronizzato con la finestra principale " +
      "sullo stesso dispositivo: avanzare qui avanza anche là.</p></div>";
    document.body.appendChild(full);
    $$("[data-f30-adv]", full).forEach(function (b) {
      on(b, "click", function () {
        advanceWorldClock(+b.getAttribute("data-f30-adv"));
      });
    });
    on($("#f30ClockAutoFull", full), "click", function () {
      setClockAuto(!clockAutoOn);
    });
    syncClockWidgets();
  }

  /* ================= avvio ================= */
  function boot() {
    var steps = [initNavUnify, wrapSnapshot, initTokenSize, initDice,
      initVisionControls, initCampagne, initSearch, initClockWidget,
      initClockPanel, collapseCampaignBar];
    steps.forEach(function (fn) {
      try { fn(); } catch (e) {
        if (G.console) console.warn("[slice-f]", fn.name, e);
      }
    });
    if (!playerMode && typeof G.publishPlayerSnapshot === "function") {
      try { G.publishPlayerSnapshot(true); } catch (e) { /* ok */ }
    }
    /* giro leggero: elementi creati tardi dagli altri moduli,
       selezione pedina, overlay giocatori, autosave, orologio */
    var tickCount = 0;
    setInterval(function () {
      tickCount++;
      try { collapseCampaignBar(); } catch (e) { /* ok */ }
      try { syncTokenSizeUi(); } catch (e) { /* ok */ }
      try { applyVisionOverlays(); } catch (e) { /* ok */ }
      try { syncClockWidgets(); } catch (e) { /* ok */ }
      if (tickCount % 2 === 0) {
        try { renderVisionControls(); } catch (e) { /* ok */ }
        try { autosaveTick(); } catch (e) { /* ok */ }
      }
      if (tickCount % 6 === 0 && !playerMode) {
        /* moduli tardivi: riprova gli agganci mancanti (idempotenti) */
        [initNavUnify, wrapSnapshot, initTokenSize, initDice,
         initVisionControls, initCampagne, initClockWidget]
          .forEach(function (fn) {
            try { fn(); } catch (e) { /* ok */ }
          });
      }
    }, 700);
    G.addEventListener("storage", function (e) {
      if (e.key === PREF_KEY) {
        try {
          prefs = sanitizePrefs(JSON.parse(e.newValue || "{}"));
        } catch (err) { /* mantieni */ }
        syncClockWidgets(); renderVisionControls(); syncAutosavePill();
      }
      if (e.key === STORE_KEY) syncClockWidgets();
    });
  }
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();

