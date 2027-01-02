#!/usr/bin/env node
/* Braciere 4.1 — estrattore automatico dei moduli puri.
 *
 * Sorgente di verità: dist/braciere.html (NON modificato).
 * Ogni modulo in ../modules/ è generato copiando VERBATIM le dichiarazioni
 * elencate nel MANIFEST qui sotto (funzioni e `var` di primo livello),
 * precedute da un header scritto a mano (dipendenze iniettabili) e seguite
 * dagli export. Nessuna logica viene riscritta: se il sorgente cambia,
 * rigenerare con `node tools/extract.js` e i test dicono se qualcosa si rompe.
 *
 * Modi:
 *   node tools/extract.js           rigenera modules/*.js
 *   node tools/extract.js --check   verifica equivalenza: (1) ogni blocco
 *                                   estratto è sottostringa verbatim di
 *                                   index.html; (2) i file su disco sono
 *                                   identici a una rigenerazione fresca.
 *                                   Exit 1 se divergono (drift).
 *   node tools/extract.js --bundle  scrive dist/braciere-modules.bundle.js:
 *                                   i moduli reinseriti in un unico file
 *                                   con shim CommonJS minimo (prova che
 *                                   possono rientrare in un singolo HTML).
 */
"use strict";
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const ROOT = path.join(__dirname, "..");
const candidates = [
  process.env.BRACIERE_SRC,
  path.join(ROOT, "dist", "braciere.html"),
  path.join(ROOT, "dist", "index.html"),
  path.join(ROOT, "docs", "index.html"),
  path.join(ROOT, "index.html")
].filter(Boolean);
const SRC = candidates.find((candidate) => fs.existsSync(candidate));
if (!SRC) {
  throw new Error("sorgente Braciere non trovata. Cercate: " +
    candidates.join(", "));
}
const src = fs.readFileSync(SRC, "utf8");
const srcLines = src.split("\n");

/* ---------- scanner: fine di una dichiarazione di primo livello ----------
   Conta le parentesi graffe/quadre/tonde ignorando stringhe, template,
   commenti e letterali regex (euristica: `/` è regex se il token precedente
   non può chiudere un'espressione). */
function scanEnd(start, kind) {
  let i = start, depth = 0, sawBrace = false, prev = "";
  const n = src.length;
  while (i < n) {
    const c = src[i], d = src[i + 1] || "";
    if (c === "/" && d === "/") { while (i < n && src[i] !== "\n") i++; continue; }
    if (c === "/" && d === "*") { i += 2; while (i < n && !(src[i] === "*" && src[i + 1] === "/")) i++; i += 2; continue; }
    if (c === '"' || c === "'" || c === "`") {
      const q = c; i++;
      while (i < n) {
        if (src[i] === "\\") { i += 2; continue; }
        if (src[i] === q) { i++; break; }
        if (q !== "`" && src[i] === "\n") break;
        i++;
      }
      prev = "x"; continue;
    }
    if (c === "/" && !/[A-Za-z0-9_$)\]}]/.test(prev)) {
      /* letterale regex */
      i++; let inClass = false;
      while (i < n) {
        if (src[i] === "\\") { i += 2; continue; }
        if (src[i] === "[") inClass = true;
        else if (src[i] === "]") inClass = false;
        else if (src[i] === "/" && !inClass) { i++; break; }
        else if (src[i] === "\n") break;
        i++;
      }
      while (i < n && /[a-z]/.test(src[i])) i++; /* flag */
      prev = "x"; continue;
    }
    if (c === "{" || c === "[" || c === "(") { depth++; if (c === "{") sawBrace = true; }
    else if (c === "}" || c === "]" || c === ")") {
      depth--;
      if (kind === "function" && sawBrace && depth === 0) return i + 1;
    } else if (c === ";" && kind === "var" && depth === 0) return i + 1;
    if (!/\s/.test(c)) prev = c;
    i++;
  }
  throw new Error("fine dichiarazione non trovata da offset " + start);
}

/* item: "nome" | {fn:"nome", after:linea} | {var:"NOME", after:linea}
   Cerca la dichiarazione a inizio riga (primo livello nel sorgente). */
function extract(item) {
  const isVar = typeof item === "object" && !!item.var;
  const name = typeof item === "string" ? item : (item.fn || item.var);
  const after = (typeof item === "object" && item.after) || 0;
  const re = isVar
    ? new RegExp("^var " + name + "\\b")
    : new RegExp("^function " + name + "\\s*\\(");
  let offset = 0;
  for (let ln = 0; ln < srcLines.length; ln++) {
    const line = srcLines[ln];
    if (ln + 1 > after && re.test(line)) {
      const start = offset;
      const end = scanEnd(start, isVar ? "var" : "function");
      return { name, line: ln + 1, text: src.slice(start, end) };
    }
    offset += line.length + 1;
  }
  throw new Error("dichiarazione non trovata: " + name +
    (after ? " dopo la riga " + after : ""));
}

/* ---------- manifest dei moduli ---------- */
const GEN = "/* GENERATO da tools/extract.js — non modificare a mano.\n" +
  "   I blocchi marcati [verbatim] sono copiati carattere per carattere da\n" +
  "   dist/braciere.html; header/footer sono il confine del modulo. */\n";

const MANIFEST = {
  "core.js": {
    header: GEN + `"use strict";
/* core: costanti e helper puri condivisi (nessuna dipendenza). */
`,
    items: [
      { var: "clamp" }, { var: "numOr" }, { var: "intOr" }, { var: "uid" },
      { var: "fmtMod" }, { var: "esc" }, { var: "STATS" }, { var: "SKILLS" },
      { var: "XP_TABLE" }, { var: "PALETTE" }, { var: "CONDITION_ICONS" },
      { var: "CONDITIONS" }, { var: "DICE_SETS" }, { var: "WORLD" },
      { var: "DATA_IMG_RE" }, { var: "STORE_KEY" }, { var: "CAPS" },
      { var: "DRAW_TYPES" }, { var: "OBJECT_KINDS" },
      { var: "STANDARD_DICE" }, "deepClone"
    ],
    exports: ["clamp", "numOr", "intOr", "uid", "fmtMod", "esc", "STATS",
      "SKILLS", "XP_TABLE", "PALETTE", "CONDITION_ICONS", "CONDITIONS",
      "DICE_SETS", "WORLD", "DATA_IMG_RE", "STORE_KEY", "CAPS", "DRAW_TYPES",
      "OBJECT_KINDS", "STANDARD_DICE", "deepClone"]
  },

  "dice.js": {
    header: GEN + `"use strict";
/* dice: formule, piano di tiro, lettura fisica -> valori logici, totale.
   Dipendenze iniettabili via configure(): state (solo state.adv), uid,
   DiceEngine.getShape (solo per le etichette delle facce). Il fallback di
   getShape genera facce 1..N: nel browser il motore vero può ordinare le
   facce diversamente, ma le etichette restano una permutazione di 1..N. */
const _core = require("./core.js");
var uid = _core.uid;
var STANDARD_DICE = _core.STANDARD_DICE;
var state = { adv: "normale" };
var DiceEngine = {
  getShape: function (sides) {
    var faces = [];
    for (var v = 1; v <= sides; v++) faces.push({ value: v });
    return { faces: faces };
  }
};
function configure(deps) {
  if (!deps) return;
  if (deps.state) state = deps.state;
  if (deps.uid) uid = deps.uid;
  if (deps.DiceEngine) DiceEngine = deps.DiceEngine;
}
`,
    items: ["rollDie", "parseFormula", "isSingleD20", "planRoll",
      "physicalSpecsFor", "combineReadings", "entryFromValues",
      "specStatesFor", "cleanRollName", "rollTitle"],
    exports: ["configure", "rollDie", "parseFormula", "isSingleD20",
      "planRoll", "physicalSpecsFor", "combineReadings", "entryFromValues",
      "specStatesFor", "cleanRollName", "rollTitle"]
  },

  "state.js": {
    header: GEN + `"use strict";
/* state: stato di default + sanitize/migrazione di ogni campo.
   sanitizeState È la migrazione storica di Braciere: stati vecchi o
   importati vengono completati/clampati campo per campo (vedi
   migrations.js). Dipendenza iniettabile: showGlobalToast (solo avvisi
   di capReached). v22SanitizePrep resta opzionale come nel sorgente:
   se assente, sanitizeState conserva prep grezzo/null. */
const _core = require("./core.js");
var clamp = _core.clamp, numOr = _core.numOr, intOr = _core.intOr;
var uid = _core.uid, PALETTE = _core.PALETTE, CONDITIONS = _core.CONDITIONS;
var DICE_SETS = _core.DICE_SETS, WORLD = _core.WORLD;
var DATA_IMG_RE = _core.DATA_IMG_RE, CAPS = _core.CAPS;
var DRAW_TYPES = _core.DRAW_TYPES, OBJECT_KINDS = _core.OBJECT_KINDS;
var STATS = _core.STATS, SKILLS = _core.SKILLS;
var showGlobalToast = function () {};
function configure(deps) {
  if (deps && deps.showGlobalToast) showGlobalToast = deps.showGlobalToast;
}
`,
    items: [
      { var: "V22_LIGHT_PRESETS" }, { var: "V22_LIGHT_KINDS" },
      { var: "V22_ELEV_MIN" },
      { fn: "v22Clamp", after: 27900 }, "v22SanitizeLight", "v22SanitizeElev",
      "profBonus", "statMod", "defaultCharacters", "defaultState",
      "numField", "sliceText", "capReached", "sanitizeTokenLoc43",
      "ensureEntryScene43", "sanitizeLook3d",
      "sanitizeCharacter", "sanitizeDrawing", "sanitizeMap",
      "sanitizeInitiative", "presetMonsters",
      { fn: "v22ProvenanceFields", after: 4000 },
      "sanitizeMonster", "sanitizeCreature", "sanitizeNpc", "sanitizeFog",
      "sanitizeTemplates", "sanitizePins", "sanitizeMapEntry",
      "sanitizeDiceCustom", "sanitizeDiary", "sanitizeState",
      "parseCampaignText"
    ],
    exports: ["configure", "profBonus", "statMod", "defaultCharacters",
      "defaultState", "numField", "sliceText", "capReached",
      "sanitizeLook3d", "sanitizeCharacter", "sanitizeDrawing",
      "sanitizeMap", "sanitizeInitiative", "presetMonsters",
      "sanitizeMonster", "sanitizeCreature", "sanitizeNpc", "sanitizeFog",
      "sanitizeTemplates", "sanitizePins", "sanitizeMapEntry",
      "sanitizeDiceCustom", "sanitizeDiary", "sanitizeState",
      "parseCampaignText", "v22SanitizeLight", "v22SanitizeElev"]
  },

  "combat.js": {
    header: GEN + `"use strict";
/* combat: iniziativa/turni, HP, totali di abilità/TS.
   Lo stato è iniettato con configure({state}); gli effetti UI del
   sorgente (save/render/toast/selezione) sono stub sostituibili via
   configure({hooks:{...}}): di default non fanno nulla, così la logica
   di combattimento è testabile senza DOM. window è un oggetto locale. */
const _core = require("./core.js");
const _state = require("./state.js");
var clamp = _core.clamp, uid = _core.uid, CAPS = _core.CAPS;
var SKILLS = _core.SKILLS;
var statMod = _state.statMod, profBonus = _state.profBonus;
var numField = _state.numField, capReached = _state.capReached;
var state = null;
var window = {};
var selectedTokenRef = null;
var _hooks = {};
function _hook(name) {
  return function () {
    if (_hooks[name]) return _hooks[name].apply(null, arguments);
  };
}
var save = _hook("save"), renderTokens = _hook("renderTokens");
var renderInitiative = _hook("renderInitiative");
var renderCharChips = _hook("renderCharChips");
var renderTokenQuick = _hook("renderTokenQuick");
var updateDerived = _hook("updateDerived");
var showGlobalToast = _hook("showGlobalToast");
var selectCharacter = _hook("selectCharacter");
var centerOnToken = _hook("centerOnToken");
function configure(deps) {
  if (!deps) return;
  if (deps.state) state = deps.state;
  if (deps.hooks) _hooks = deps.hooks;
  if ("selectedTokenRef" in deps) selectedTokenRef = deps.selectedTokenRef;
}
`,
    items: ["sortedInitiative", "removeInitiativeEntries",
      "upsertInitiative", "nextTurn", "applyHp", "lastDamageRoll",
      "lastRollTotal", "skillTotal", "saveTotal"],
    exports: ["configure", "sortedInitiative", "removeInitiativeEntries",
      "upsertInitiative", "nextTurn", "applyHp", "lastDamageRoll",
      "lastRollTotal", "skillTotal", "saveTotal"]
  },

  "snapshot.js": {
    header: GEN + `"use strict";
/* snapshot: costruzione dello snapshot giocatori lato DM (buildPlayer-
   Snapshot: cosa NON deve trapelare) e sanitize lato giocatore
   (sanitizeSnapshot: cosa un client accetta da un DM ostile/guasto).
   Stato iniettato con configure({state}). */
const _core = require("./core.js");
const _state = require("./state.js");
const _combat = require("./combat.js");
var clamp = _core.clamp, DATA_IMG_RE = _core.DATA_IMG_RE;
var deepClone = _core.deepClone;
var sanitizeLook3d = _state.sanitizeLook3d;
var sortedInitiative = _combat.sortedInitiative;
var Scene43 = require("../src/js/scene43.js");
var state = null;
function configure(deps) { if (deps && deps.state) state = deps.state; }
`,
    items: ["findEntity", "allEntities", "pointInShape", "pointFogged",
      { var: "pendingPlayerSnapshotOpts43" },
      { var: "sceneSnapCache43" },
      "tokenLoc43", "scene43OfEntry", "cachedSceneSnap43",
      "resolvePlayerView43", "publicDrawingObject43",
      "drawingVisibleInFog43", "offsetFog43", "drawingForView43",
      "buildPlayerSnapshot", "buildPlayerSnapshotForPlayer43",
      "installSessionPersonalizeFloor43", "playerViewsFingerprint43",
      "snapshotFingerprint",
      { var: "CODE_RE" }, "parseInvite", "formatCode", "permissionsOf",
      "formulaFromPrep", "phaseOf", "num", "str", "dataImg", "cleanPoints",
      "cleanDrawingObject", "cleanFog", "cleanLook3d", "sanitizeSnapshot"],
    exports: ["configure", "findEntity", "allEntities", "pointInShape",
      "pointFogged", "buildPlayerSnapshot", "snapshotFingerprint",
      "parseInvite", "formatCode", "permissionsOf", "formulaFromPrep",
      "phaseOf", "cleanDrawingObject", "cleanFog", "cleanLook3d",
      "sanitizeSnapshot"]
  },

  "sync.js": {
    header: GEN + `"use strict";
/* sync: protocollo sessione giocatori (SESSION_PROTO=1): codici,
   personalizzazione/riduzione snapshot per la rete, handler DM dei
   messaggi giocatore (hello/ping/roll/move) con validazioni e rate
   limit. Trasporto iniettato: configure({state, dmSession, hooks}) dove
   hooks.sessionSend(player,msg) è il canale; gli altri hook UI sono
   opzionali. I moduli v22 opzionali (char-pick, map-ping) restano
   guardati da typeof come nel sorgente: assenti = feature spenta. */
const _core = require("./core.js");
const BraciereSessionCore = require("../src/shared/session-core.js");
const _dice = require("./dice.js");
const _state = require("./state.js");
const _snapshot = require("./snapshot.js");
var clamp = _core.clamp, deepClone = _core.deepClone, WORLD = _core.WORLD;
var parseFormula = _dice.parseFormula, planRoll = _dice.planRoll;
var entryFromValues = _dice.entryFromValues, rollDie = _dice.rollDie;
var cleanRollName = _dice.cleanRollName;
var sliceText = _state.sliceText;
var buildPlayerSnapshot = _snapshot.buildPlayerSnapshot;
var snapshotFingerprint = _snapshot.snapshotFingerprint;
var state = null;
var dmSession = { active: false, players: {}, blocked: {}, seq: 0,
  code: "", moveLock: false, moveLimit: 0, lastSnap: null, lastFp: null };
var _hooks = {};
function _hook(name) {
  return function () {
    if (_hooks[name]) return _hooks[name].apply(null, arguments);
  };
}
var sessionSend = _hook("sessionSend");
var save = _hook("save"), renderHistory = _hook("renderHistory");
var renderTokens = _hook("renderTokens");
var positionTokens = _hook("positionTokens");
var renderDmSession = _hook("renderDmSession");
var showGlobalToast = _hook("showGlobalToast");
var publishPlayerSnapshot = _hook("publishPlayerSnapshot");
var sessionDiagLog = _hook("sessionDiagLog");
var $ = function () { return null; };
function sessionPlayerList() {
  if (_hooks.sessionPlayerList) return _hooks.sessionPlayerList();
  return Object.keys(dmSession.players).map(function (k) {
    return dmSession.players[k];
  });
}
function configure(deps) {
  if (!deps) return;
  if (deps.state) { state = deps.state; _dice.configure({ state: state }); }
  if (deps.dmSession) dmSession = deps.dmSession;
  if (deps.hooks) _hooks = deps.hooks;
}
`,
    items: [
      { var: "SESSION_PROTO" }, { var: "SESSION_CODE_ALPHABET" },
      { var: "SESSION_MAX_PLAYERS" },
      "sessionFormatCode", "sessionNormalizeCode", "sessionCodeValid",
      "sessionPeerId", "sessionNetSnapshot", "sessionPersonalize",
      "sessionSendSnapshotTo", "sessionHandleRoll", "sessionHandleMove",
      "sessionHandlePlayerData",
      { var: "V22_ICE_MODE_NAMES" }, { var: "V22_MODE_SEQUENCE" },
      { var: "V22_MAX_ATTEMPTS" }, { var: "V22_PING_RATE_MS" },
      { var: "V22_PING_TTL_MS" }, { var: "V22_PING_MAX_ACTIVE" },
      { var: "V22_PING_MAX_MAP" }, { var: "V22_FATAL_ERRORS" },
      { fn: "v22Now", after: 14000 },
      "v22BackoffMs", "v22ModeForAttempt", "v22RetryPlan",
      "v22PingCleanName", "v22PingCleanColor", "v22PingValidate",
      "v22PingValidateIncoming", "v22PingStoreNew", "v22PingStoreAdd",
      "v22PingStorePrune", "v22PingThrottleNew", "v22PingThrottleTry"
    ],
    exports: ["configure", "SESSION_PROTO", "SESSION_CODE_ALPHABET",
      "SESSION_MAX_PLAYERS", "sessionFormatCode", "sessionNormalizeCode",
      "sessionCodeValid", "sessionPeerId", "sessionNetSnapshot",
      "sessionPersonalize", "sessionSendSnapshotTo", "sessionHandleRoll",
      "sessionHandleMove", "sessionHandlePlayerData", "v22BackoffMs",
      "v22ModeForAttempt", "v22RetryPlan", "v22PingCleanName",
      "v22PingCleanColor",
      "v22PingValidate", "v22PingValidateIncoming", "v22PingStoreNew",
      "v22PingStoreAdd", "v22PingStorePrune", "v22PingThrottleNew",
      "v22PingThrottleTry"]
  }
};

function renderModule(file, spec) {
  const blocks = spec.items.map(extract);
  const body = blocks.map(b =>
    "/* [verbatim] " + b.name + " — index.html:" + b.line + " */\n" + b.text
  ).join("\n\n");
  const footer = "\n\nmodule.exports = { " +
    spec.exports.map(e => e + ": " + e).join(", ") + " };\n";
  return { text: spec.header + "\n" + body + footer, blocks };
}

function main() {
  const mode = process.argv[2] || "write";
  const rendered = {};
  let totalBlocks = 0, totalBytes = 0;
  for (const [file, spec] of Object.entries(MANIFEST)) {
    rendered[file] = renderModule(file, spec);
    totalBlocks += rendered[file].blocks.length;
    totalBytes += rendered[file].text.length;
  }
  const sha = crypto.createHash("sha256").update(src).digest("hex").slice(0, 12);

  if (mode === "--check") {
    let bad = 0;
    for (const [file, r] of Object.entries(rendered)) {
      for (const b of r.blocks) {
        if (!src.includes(b.text)) {
          console.error("NON verbatim: " + file + " " + b.name);
          bad++;
        }
      }
      const onDisk = fs.existsSync(path.join(ROOT, "modules", file))
        ? fs.readFileSync(path.join(ROOT, "modules", file), "utf8") : null;
      if (onDisk !== r.text) {
        console.error("DRIFT: modules/" + file +
          " differisce dalla rigenerazione (sorgente cambiata? " +
          "rigenerare con node tools/extract.js)");
        bad++;
      }
    }
    console.log("check: " + totalBlocks + " blocchi verbatim, " +
      Object.keys(rendered).length + " moduli, sorgente sha256:" + sha +
      (bad ? " — " + bad + " problemi" : " — equivalenza OK"));
    process.exit(bad ? 1 : 0);
  }

  if (mode === "--bundle") {
    fs.mkdirSync(path.join(ROOT, "dist"), { recursive: true });
    const names = Object.keys(rendered);
    let out = "/* Braciere 4.0 — moduli reinseriti in un unico file.\n" +
      "   Shim CommonJS minimo: ogni modulo gira nella sua closure,\n" +
      "   require('./x.js') risolve nel registro. Sorgente sha256:" +
      sha + " */\n(function (global) {\n\"use strict\";\nvar _reg = {};\n" +
      "function _require(p) { var k = String(p).replace(/^.*\\//, \"\"); return _reg[k].exports; }\n";
    for (const [regName, rel] of [
      ["session-core.js", path.join("src", "shared", "session-core.js")],
      ["scene43.js", path.join("src", "js", "scene43.js")]
    ]) {
      const sharedSrc = path.join(ROOT, rel);
      if (fs.existsSync(sharedSrc)) {
        const sharedText = fs.readFileSync(sharedSrc, "utf8")
          .replace(/^"use strict";\n/m, "");
        out += "_reg[" + JSON.stringify(regName) + "] = { exports: {} };\n" +
          "(function (module, exports, require) {\n" +
          sharedText +
          "\n})(_reg[" + JSON.stringify(regName) + "], _reg[" +
          JSON.stringify(regName) + "].exports, _require);\n";
      }
    }
    for (const file of names) {
      out += "_reg[" + JSON.stringify(file) + "] = { exports: {} };\n" +
        "(function (module, exports, require) {\n" +
        rendered[file].text.replace(/^"use strict";\n/m, "") +
        "\n})(_reg[" + JSON.stringify(file) + "], _reg[" +
        JSON.stringify(file) + "].exports, _require);\n";
    }
    out += "global.BraciereModules = { " +
      names.map(f => JSON.stringify(f.replace(/\.js$/, "")) +
        ": _reg[" + JSON.stringify(f) + "].exports").join(", ") +
      " };\nif (typeof module !== \"undefined\" && module.exports) " +
      "module.exports = global.BraciereModules;\n" +
      "})(typeof window !== \"undefined\" ? window : globalThis);\n";
    const dest = path.join(ROOT, "dist", "braciere-modules.bundle.js");
    fs.writeFileSync(dest, out);
    console.log("bundle: " + dest + " (" + out.length + " byte, " +
      names.length + " moduli)");
    return;
  }

  fs.mkdirSync(path.join(ROOT, "modules"), { recursive: true });
  for (const [file, r] of Object.entries(rendered)) {
    fs.writeFileSync(path.join(ROOT, "modules", file), r.text);
    console.log("modules/" + file + ": " + r.blocks.length +
      " blocchi, " + r.text.length + " byte");
  }
  console.log("totale: " + totalBlocks + " blocchi verbatim, " +
    totalBytes + " byte, sorgente sha256:" + sha);
}

main();
