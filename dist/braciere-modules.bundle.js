/* Braciere 4.0 — moduli reinseriti in un unico file.
   Shim CommonJS minimo: ogni modulo gira nella sua closure,
   require('./x.js') risolve nel registro. Sorgente sha256:84128abee290 */
(function (global) {
"use strict";
var _reg = {};
function _require(p) { var k = String(p).replace(/^.*\//, ""); return _reg[k].exports; }
_reg["session-core.js"] = { exports: {} };
(function (module, exports, require) {
/* Braciere 4.2 — nucleo condiviso della sessione giocatori.
   Unica fonte per protocollo, codici, peer-id derivato dal codice e
   configurazione ICE/TURN. Incluso nel frontend principale dal build e
   caricato come script dalla pagina Sessione autonoma; in Node è un
   modulo CommonJS usato anche dai moduli puri/test. */
(function (global) {
  "use strict";

  var PROTO = 1;
  var CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  var CODE_RE = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{10}$/;
  var TURN_ENDPOINT_KEY = "braciere-turn-endpoint-v1";
  var TURN_ENDPOINTS_V2_KEY = "braciere-turn-endpoints-v2";
  var TURN_CONFIG_KEY = "braciere-turn-config-v1";
  var TURN_CACHE_TTL_MS = 10 * 60 * 1000;
  var TURN_FETCH_TIMEOUT_MS = 6000;

  function isNum(v) { return typeof v === "number" && isFinite(v); }
  function clamp(v, a, b) {
    v = +v; if (!isFinite(v)) v = a;
    return v < a ? a : v > b ? b : v;
  }
  function normalizeCode(text) {
    return String(text || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  }
  function formatCode(code) {
    code = normalizeCode(code);
    return code.length === 10 ? code.slice(0, 5) + "-" + code.slice(5) : code;
  }
  function codeValid(code) {
    return CODE_RE.test(normalizeCode(code));
  }
  function parseCodeFromText(text) {
    var raw = String(text || "").trim();
    if (!raw) return "";
    var m = raw.match(/join[=\/]([A-Za-z0-9-]{5,})/i);
    var cand = normalizeCode(m ? m[1] : raw);
    if (CODE_RE.test(cand)) return cand;
    var joined = normalizeCode(raw);
    for (var j = 0; j + 10 <= joined.length; j++) {
      var slice = joined.slice(j, j + 10);
      if (CODE_RE.test(slice)) return slice;
    }
    return "";
  }
  /* Stesso algoritmo deterministico del DM (cyrb53 x4, prefisso
     braciere2-): l'id PeerJS deriva dal codice, che non circola sul
     broker. Deve restare identico tra app principale e pagina Sessione. */
  function peerId(code) {
    var input = "braciere-session-v2:" + code;
    var parts = [];
    for (var seed = 0; seed < 4; seed++) {
      var h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
      for (var i = 0; i < input.length; i++) {
        var ch = input.charCodeAt(i);
        h1 = Math.imul(h1 ^ ch, 2654435761);
        h2 = Math.imul(h2 ^ ch, 1597334677);
      }
      h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^
           Math.imul(h2 ^ (h2 >>> 13), 3266489909);
      h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^
           Math.imul(h1 ^ (h1 >>> 13), 3266489909);
      parts.push(("0000000" + (h2 >>> 0).toString(16)).slice(-8) +
                 ("0000000" + (h1 >>> 0).toString(16)).slice(-8));
    }
    return Promise.resolve("braciere2-" + parts.join("").slice(0, 40));
  }
  function baseIceServers() {
    return [
      { urls: ["stun:stun.l.google.com:19302",
               "stun:stun1.l.google.com:19302",
               "stun:stun.cloudflare.com:3478"] },
      /* Relay primario Open Relay (Metered) 80/443 UDP/TCP/TLS:
         credenziali pubbliche documentate del progetto Open Relay.
         PeerJS resta fallback. */
      { urls: ["turn:openrelay.metered.ca:80",
               "turn:openrelay.metered.ca:443",
               "turn:openrelay.metered.ca:80?transport=tcp",
               "turn:openrelay.metered.ca:443?transport=tcp",
               "turns:openrelay.metered.ca:443?transport=tcp"],
        username: "openrelayproject", credential: "openrelayproject" },
      { urls: ["turn:eu-0.turn.peerjs.com:3478",
               "turn:us-0.turn.peerjs.com:3478",
               "turn:eu-0.turn.peerjs.com:3478?transport=tcp",
               "turn:us-0.turn.peerjs.com:3478?transport=tcp"],
        username: "peerjs", credential: "peerjsp" }
    ];
  }
  function sanitizeIceServers(list) {
    if (!Array.isArray(list)) return [];
    var out = [];
    list.slice(0, 8).forEach(function (srv) {
      if (!srv || typeof srv !== "object") return;
      var urls = Array.isArray(srv.urls) ? srv.urls : [srv.urls];
      urls = urls.filter(function (u) {
        return typeof u === "string" && u.length <= 300 &&
          /^(stun|turn|turns):/.test(u);
      }).slice(0, 8);
      if (!urls.length) return;
      var clean = { urls: urls };
      if (typeof srv.username === "string")
        clean.username = srv.username.slice(0, 200);
      if (typeof srv.credential === "string")
        clean.credential = srv.credential.slice(0, 400);
      out.push(clean);
    });
    return out;
  }
  function storageGet(storage, key) {
    try { return storage ? (storage.getItem(key) || "") : ""; }
    catch (e) { return ""; }
  }
  function turnEndpoints(storage, opts) {
    opts = opts || {};
    var list = [];
    var raw = storageGet(storage, TURN_ENDPOINTS_V2_KEY);
    if (raw) {
      try {
        var manual = JSON.parse(raw);
        if (Array.isArray(manual)) manual.forEach(function (u) {
          if (typeof u === "string") list.push(u);
        });
      } catch (e) {}
    }
    var legacy = storageGet(storage, TURN_ENDPOINT_KEY);
    if (legacy) list.push(legacy);
    return list.filter(function (u, i, a) {
      return /^https:\/\/[^\s"'<>]+$/i.test(u) &&
        a.indexOf(u) === i;
    }).slice(0, opts.max || 3);
  }
  function turnEndpoint(storage) {
    var list = turnEndpoints(storage, { max: 1 });
    return list[0] || "";
  }
  /* Credenziali TURN temporanee: config manuale locale oppure endpoint
     HTTPS. Formati accettati: {iceServers:[...]}, {iceServers:{urls,...}}
     (stile Cloudflare), {urls,username,credential}. Fallimento =
     fallback silenzioso, mai blocco del collegamento. */
  function fetchTurnServers(opts) {
    opts = opts || {};
    var storage = opts.storage || global.localStorage;
    var fetchFn = opts.fetchFn || global.fetch;
    var cache = opts.cache || { at: 0, servers: [] };
    var diag = typeof opts.onDiag === "function" ? opts.onDiag : function () {};
    var manual = storageGet(storage, TURN_CONFIG_KEY);
    if (manual) {
      try {
        var parsed = JSON.parse(manual);
        var localList = sanitizeIceServers(
          Array.isArray(parsed) ? parsed :
          Array.isArray(parsed.iceServers) ? parsed.iceServers :
          parsed.iceServers ? [parsed.iceServers] : [parsed]);
        if (localList.length) {
          diag("Relay TURN dedicato: configurazione locale (" +
            localList.length + " server).");
          return Promise.resolve(localList);
        }
      } catch (e) {}
    }
    var endpoints = turnEndpoints(storage, opts);
    if (!endpoints.length) return Promise.resolve([]);
    if (cache.servers && cache.servers.length &&
        Date.now() - cache.at < (opts.cacheTtlMs || TURN_CACHE_TTL_MS))
      return Promise.resolve(cache.servers);
    if (typeof fetchFn !== "function") return Promise.resolve([]);
    function tryOne(i, lastErr) {
      if (i >= endpoints.length) {
        if (lastErr) diag("Relay TURN dedicato non raggiunto (" +
          (lastErr && lastErr.message ? lastErr.message : "rete") +
          "): continuo con STUN + relay PeerJS.");
        return Promise.resolve([]);
      }
      var ctrl = (typeof global.AbortController !== "undefined")
        ? new AbortController() : null;
      var timer = ctrl ? setTimeout(function () { ctrl.abort(); },
        opts.timeoutMs || TURN_FETCH_TIMEOUT_MS) : null;
      return fetchFn(endpoints[i], {
        method: "GET", cache: "no-store", credentials: "omit",
        signal: ctrl ? ctrl.signal : undefined
      }).then(function (r) {
        if (timer) clearTimeout(timer);
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.json();
      }).then(function (data) {
        var list = sanitizeIceServers(
          Array.isArray(data) ? data :
          Array.isArray(data.iceServers) ? data.iceServers :
          data.iceServers ? [data.iceServers] : [data]);
        if (!list.length) {
          diag("Relay TURN dedicato: risposta senza server validi, " +
            "uso il fallback.");
          return tryOne(i + 1);
        }
        cache.at = Date.now();
        cache.servers = list;
        diag("Relay TURN dedicato: credenziali ricevute (" +
          list.length + " server), le uso in più.");
        return list;
      }).catch(function (err) {
        if (timer) clearTimeout(timer);
        return tryOne(i + 1, err);
      });
    }
    return tryOne(0);
  }
  /* Strategia Peer: 0 normale, 1 relay forzato (solo TURN), 2
     configurazione predefinita PeerJS (ultimo tentativo). */
  function peerOptions(mode, opts) {
    if (mode === 2) return Promise.resolve({ debug: 0 });
    return fetchTurnServers(opts).then(function (extra) {
      var cfg = {
        iceServers: extra.concat(baseIceServers()),
        sdpSemantics: "unified-plan",
        iceCandidatePoolSize: 4
      };
      if (mode === 1) cfg.iceTransportPolicy = "relay";
      return { debug: 0, config: cfg };
    });
  }

  var api = {
    PROTO: PROTO, CODE_ALPHABET: CODE_ALPHABET, CODE_RE: CODE_RE,
    TURN_ENDPOINT_KEY: TURN_ENDPOINT_KEY,
    TURN_ENDPOINTS_V2_KEY: TURN_ENDPOINTS_V2_KEY,
    TURN_CONFIG_KEY: TURN_CONFIG_KEY,
    normalizeCode: normalizeCode, formatCode: formatCode,
    codeValid: codeValid, parseCodeFromText: parseCodeFromText,
    peerId: peerId, baseIceServers: baseIceServers,
    sanitizeIceServers: sanitizeIceServers,
    turnEndpoints: turnEndpoints, turnEndpoint: turnEndpoint,
    fetchTurnServers: fetchTurnServers, peerOptions: peerOptions,
    isNum: isNum, clamp: clamp
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (global) global.BraciereSessionCore = api;
})(typeof window !== "undefined" ? window : globalThis);

})(_reg["session-core.js"], _reg["session-core.js"].exports, _require);
_reg["core.js"] = { exports: {} };
(function (module, exports, require) {
/* GENERATO da tools/extract.js — non modificare a mano.
   I blocchi marcati [verbatim] sono copiati carattere per carattere da
   dist/braciere.html; header/footer sono il confine del modulo. */
/* core: costanti e helper puri condivisi (nessuna dipendenza). */

/* [verbatim] clamp — index.html:9758 */
var clamp = function(v,a,b){ return Math.max(a, Math.min(b, v)); };

/* [verbatim] numOr — index.html:9761 */
var numOr = function(v, d){ var n = parseFloat(String(v).replace(",", ".")); return isFinite(n) ? n : d; };

/* [verbatim] intOr — index.html:9762 */
var intOr = function(v, d){ var n = parseInt(v, 10); return isFinite(n) ? n : d; };

/* [verbatim] uid — index.html:9763 */
var uid = function(){ return "id" + Date.now().toString(36) + Math.random().toString(36).slice(2,8); };

/* [verbatim] fmtMod — index.html:9764 */
var fmtMod = function(n){ return (n>=0?"+":"") + n; };

/* [verbatim] esc — index.html:9765 */
var esc = function(s){ return String(s==null?"":s).replace(/[&<>"']/g, function(c){ return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]; }); };

/* [verbatim] STATS — index.html:9767 */
var STATS = [
  {k:"FOR", name:"Forza"}, {k:"DES", name:"Destrezza"}, {k:"COS", name:"Costituzione"},
  {k:"INT", name:"Intelligenza"}, {k:"SAG", name:"Saggezza"}, {k:"CAR", name:"Carisma"}
];

/* [verbatim] SKILLS — index.html:9771 */
var SKILLS = [
  ["Acrobazia","DES"],["Addestrare Animali","SAG"],["Arcano","INT"],["Atletica","FOR"],
  ["Furtività","DES"],["Indagare","INT"],["Inganno","CAR"],["Intimidire","CAR"],
  ["Intrattenere","CAR"],["Intuizione","SAG"],["Medicina","SAG"],["Natura","INT"],
  ["Percezione","SAG"],["Persuasione","CAR"],["Rapidità di Mano","DES"],["Religione","INT"],
  ["Sopravvivenza","SAG"],["Storia","INT"]
];

/* [verbatim] XP_TABLE — index.html:9778 */
var XP_TABLE = [0,300,900,2700,6500,14000,23000,34000,48000,64000,85000,100000,120000,140000,165000,195000,225000,265000,305000,355000];

/* [verbatim] PALETTE — index.html:9779 */
var PALETTE = ["#c14e12","#4d7c3a","#38618c","#7a4a8c","#a03a5c","#2f7d74","#8a6a24","#5c5c8a"];

/* [verbatim] CONDITION_ICONS — index.html:9780 */
var CONDITION_ICONS = { "Accecato":"🕶", "Affascinato":"💗", "Afferrato":"✊",
  "Assordato":"🔇", "Avvelenato":"☠", "Esausto":"🥱", "Incapacitato":"💫",
  "Incosciente":"💤", "Invisibile":"👻", "Paralizzato":"⚡", "Pietrificato":"🗿",
  "Prono":"⬇", "Spaventato":"😱", "Stordito":"✦", "Trattenuto":"⛓" };

/* [verbatim] CONDITIONS — index.html:9784 */
var CONDITIONS = ["Accecato","Affascinato","Afferrato","Assordato","Avvelenato","Esausto",
  "Incapacitato","Incosciente","Invisibile","Paralizzato","Pietrificato","Prono",
  "Spaventato","Stordito","Trattenuto"];

/* [verbatim] DICE_SETS — index.html:9787 */
var DICE_SETS = [
  { id:"ossidiana", label:"Ossidiana e oro", css:"radial-gradient(circle at 32% 28%,#57497d,#171126 62%,#070510)" },
  { id:"smeraldo", label:"Smeraldo", css:"radial-gradient(circle at 32% 28%,#35b585,#0e6244 62%,#03241a)" },
  { id:"rubino", label:"Rubino", css:"radial-gradient(circle at 32% 28%,#e5506c,#93142a 62%,#3d0410)" },
  { id:"galassia", label:"Galassia", css:"radial-gradient(circle at 32% 28%,#7d4fe3,#2c1a63 62%,#0c0530)" },
  { id:"brace", label:"Brace", css:"radial-gradient(circle at 32% 28%,#ffa04a,#b44d18 62%,#521d05)" },
  { id:"avorio", label:"Avorio", css:"radial-gradient(circle at 32% 28%,#fffaf0,#efe2c4 62%,#c9ae7d)" }
];

/* [verbatim] WORLD — index.html:9795 */
var WORLD = { w:1600, h:1100 };

/* [verbatim] DATA_IMG_RE — index.html:9796 */
var DATA_IMG_RE = /^data:image\/(png|jpeg|jpg|gif|webp);base64,[A-Za-z0-9+/=]+$/;

/* [verbatim] STORE_KEY — index.html:9873 */
var STORE_KEY = "braciere-tavolo-v1";

/* [verbatim] CAPS — index.html:9892 */
var CAPS = { characters:24, monsters:200, npcs:200, maps:40, templates:60, dmPins:200,
             drawing:600, diceCustom:40, initiative:144, attacks:12, diary:500, handouts:60 , tables:60, homebrewSpells:200 };

/* [verbatim] DRAW_TYPES — index.html:10006 */
var DRAW_TYPES = ["stanza","corridoio","muro","porta","oggetto","etichetta"];

/* [verbatim] OBJECT_KINDS — index.html:10007 */
var OBJECT_KINDS = ["torcia","tavolo","cassa","scala","trappola","altare",
  /* 3.2: oggetti costruzione 3D (vecchie versioni li leggono come "cassa") */
  "baule","barile","sedia","albero","roccia","colonna","tetto","muro",
  /* 3.2 libreria espansa: vecchie versioni li leggono come "cassa" */
  "finestra","cancello","ponte","tenda","camino","pozzo","fontana","trono","letto","libreria","tappeto","sacco","pentolone","gabbia","carro","barca","braciere","lampione","statua","sarcofago","lapide","stele","cristallo","incudine","rastrelliera","bersaglio","pino","palma","albero-morto","cespuglio","fungo","fuoco"];

/* [verbatim] STANDARD_DICE — index.html:10715 */
var STANDARD_DICE = [4,6,8,10,12,20];

/* [verbatim] deepClone — index.html:16950 */
function deepClone(o){ return JSON.parse(JSON.stringify(o)); }

module.exports = { clamp: clamp, numOr: numOr, intOr: intOr, uid: uid, fmtMod: fmtMod, esc: esc, STATS: STATS, SKILLS: SKILLS, XP_TABLE: XP_TABLE, PALETTE: PALETTE, CONDITION_ICONS: CONDITION_ICONS, CONDITIONS: CONDITIONS, DICE_SETS: DICE_SETS, WORLD: WORLD, DATA_IMG_RE: DATA_IMG_RE, STORE_KEY: STORE_KEY, CAPS: CAPS, DRAW_TYPES: DRAW_TYPES, OBJECT_KINDS: OBJECT_KINDS, STANDARD_DICE: STANDARD_DICE, deepClone: deepClone };

})(_reg["core.js"], _reg["core.js"].exports, _require);
_reg["dice.js"] = { exports: {} };
(function (module, exports, require) {
/* GENERATO da tools/extract.js — non modificare a mano.
   I blocchi marcati [verbatim] sono copiati carattere per carattere da
   dist/braciere.html; header/footer sono il confine del modulo. */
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

/* [verbatim] rollDie — index.html:10674 */
function rollDie(sides){ return 1 + Math.floor(Math.random()*sides); }

/* [verbatim] parseFormula — index.html:10675 */
function parseFormula(str){
  var s = String(str||"").toLowerCase().replace(/\s+/g,"").replace(/d%/g,"d100");
  if(!s) return null;
  if(!/^[+-]?(\d*d\d+(kh|kl)?\d*|\d+)([+-](\d*d\d+(kh|kl)?\d*|\d+))*$/.test(s)) return null;
  var terms = s.match(/[+-]?[^+-]+/g) || [];
  if(terms.length > 24) return null;
  var out = [], totalDice = 0;
  for(var i=0;i<terms.length;i++){
    var t = terms[i], sign = 1;
    if(t[0] === "+") t = t.slice(1);
    else if(t[0] === "-"){ sign = -1; t = t.slice(1); }
    var m = t.match(/^(\d*)d(\d+)(?:(kh|kl)(\d*))?$/);
    if(m){
      var n = m[1] === "" ? 1 : parseInt(m[1],10);
      var sides = parseInt(m[2],10);
      if(n < 1 || n > 100 || sides < 2 || sides > 1000) return null;
      totalDice += n;
      if(totalDice > 200) return null;
      var term = {sign:sign, n:n, sides:sides};
      if(m[3]){
        var keep = m[4] === "" ? Math.max(1, n-1) : parseInt(m[4],10);
        if(keep < 1 || keep > n) return null;
        term.keepMode = m[3]; term.keep = keep;
      }
      out.push(term);
    }else{
      var flat = parseInt(t,10);
      if(!isFinite(flat) || Math.abs(flat) > 999999) return null;
      out.push({sign:sign, flat:flat});
    }
  }
  return out;
}

/* [verbatim] isSingleD20 — index.html:10708 */
function isSingleD20(terms){
  var dice = terms.filter(function(t){ return t.sides; });
  return dice.length === 1 && dice[0].n === 1 && dice[0].sides === 20 &&
         dice[0].sign === 1 && !dice[0].keepMode;
}

/* [verbatim] planRoll — index.html:10718 */
function planRoll(formula, label){
  var terms = parseFormula(formula);
  if(!terms) return null;
  var useAdv = state.adv !== "normale" && isSingleD20(terms);
  var logical = [];
  terms.forEach(function(t, ti){
    if(!t.sides) return;
    if(useAdv){
      logical.push({ sides:20, sign:1, term:ti, adv:true });
      logical.push({ sides:20, sign:1, term:ti, adv:true });
    }else{
      for(var i=0;i<t.n;i++) logical.push({ sides:t.sides, sign:t.sign, term:ti });
    }
  });
  return { terms:terms, useAdv:useAdv, logical:logical,
           formula:String(formula).replace(/\s+/g,""), label:label || formula };
}

/* [verbatim] physicalSpecsFor — index.html:10738 */
function physicalSpecsFor(logical){
  var specs = [];
  logical.forEach(function(d, li){
    var variant = d.sign < 0 ? "negativo" : "set";
    var shape10 = DiceEngine.getShape(10);
    var unitsLabels = shape10.faces.map(function(f){ return String(f.value-1); });
    if(d.sides === 100){
      specs.push({ shape:10, logical:li, role:"tens",
        variant:d.sign<0 ? variant : "decine",
        labels:shape10.faces.map(function(f){ var t=(f.value-1)*10; return (t<10?"0":"")+t; }) });
      specs.push({ shape:10, logical:li, role:"units", variant:variant, labels:unitsLabels });
    }else if(STANDARD_DICE.indexOf(d.sides) >= 0){
      var sh = DiceEngine.getShape(d.sides);
      specs.push({ shape:d.sides, logical:li, role:"single", variant:variant,
        labels: d.sides === 10 ? unitsLabels
          : sh.faces.map(function(f){ return String(f.value); }) });
    }else if(d.sides < 20){
      var shape = STANDARD_DICE.filter(function(s){ return s >= d.sides; })[0];
      var sh2 = DiceEngine.getShape(shape);
      specs.push({ shape:shape, logical:li, role:"raw", variant:variant,
        labels:sh2.faces.map(function(f){ return String(f.value); }) });
    }else if(d.sides < 100){
      specs.push({ shape:10, logical:li, role:"tensRaw",
        variant:d.sign<0 ? variant : "decine",
        labels:shape10.faces.map(function(f){ var t=(f.value-1)*10; return (t<10?"0":"")+t; }) });
      specs.push({ shape:10, logical:li, role:"unitsRaw", variant:variant, labels:unitsLabels });
    }else{
      specs.push({ shape:10, logical:li, role:"hundredsRaw",
        variant:d.sign<0 ? variant : "decine",
        labels:shape10.faces.map(function(f){ return String((f.value-1)*100); }) });
      specs.push({ shape:10, logical:li, role:"tensRaw",
        variant:d.sign<0 ? variant : "decine",
        labels:shape10.faces.map(function(f){ var t=(f.value-1)*10; return (t<10?"0":"")+t; }) });
      specs.push({ shape:10, logical:li, role:"unitsRaw", variant:variant, labels:unitsLabels });
    }
  });
  return specs;
}

/* [verbatim] combineReadings — index.html:10779 */
function combineReadings(plan, specs, readings){
  var values = plan.logical.map(function(){ return null; });
  var reject = [];
  plan.logical.forEach(function(d, li){
    var mine = [];
    specs.forEach(function(sp, si){ if(sp.logical === li) mine.push(si); });
    if(mine.some(function(si){ return readings[si] == null; })) return;
    var byRole = {};
    mine.forEach(function(si){ byRole[specs[si].role] = readings[si]; });
    if(byRole.single != null){
      /* d10: la faccia 0 vale 10 */
      values[li] = d.sides === 10 && byRole.single === 1 ? 10 : byRole.single;
      if(d.sides === 10 && byRole.single > 1) values[li] = byRole.single-1;
    }else if(byRole.raw != null){
      if(byRole.raw > d.sides) reject.push(mine[0]);
      else values[li] = byRole.raw;
    }else if(byRole.hundredsRaw != null){
      var raw3 = (byRole.hundredsRaw-1)*100 + (byRole.tensRaw-1)*10 + (byRole.unitsRaw-1);
      if(raw3+1 > d.sides) mine.forEach(function(si){ reject.push(si); });
      else values[li] = raw3+1;
    }else if(byRole.tens != null){
      var pct = (byRole.tens-1)*10 + (byRole.units-1);
      values[li] = pct === 0 ? 100 : pct;
    }else if(byRole.tensRaw != null){
      var raw2 = (byRole.tensRaw-1)*10 + (byRole.unitsRaw-1);
      if(raw2 === 0 || raw2 > d.sides) mine.forEach(function(si){ reject.push(si); });
      else values[li] = raw2;
    }
  });
  return { values:values, reject:reject };
}

/* [verbatim] entryFromValues — index.html:10810 */
function entryFromValues(plan, values){
  var total = 0, parts = [], nat = null, visual = [];
  var logicalState = plan.logical.map(function(){ return ""; });
  plan.terms.forEach(function(t, ti){
    if(t.sides){
      var idxs = [];
      plan.logical.forEach(function(d, li){ if(d.term === ti) idxs.push(li); });
      if(plan.useAdv){
        var a = values[idxs[0]], b = values[idxs[1]];
        var kept = state.adv === "vantaggio" ? Math.max(a,b) : Math.min(a,b);
        nat = kept; total += kept;
        var keptIdx = a === kept ? idxs[0] : idxs[1];
        logicalState[keptIdx] = "tenuto";
        logicalState[keptIdx === idxs[0] ? idxs[1] : idxs[0]] = "scartato";
        parts.push((state.adv === "vantaggio" ? "vantaggio" : "svantaggio") +
          " [" + a + ", " + b + "] → " + kept);
      }else{
        var rolls = idxs.map(function(li){ return values[li]; });
        var keptSet = null;
        if(t.keepMode && t.keep < t.n){
          var order = rolls.map(function(v, i){ return i; }).sort(function(x,y){
            return t.keepMode === "kh" ? rolls[y]-rolls[x] : rolls[x]-rolls[y];
          });
          keptSet = {};
          order.slice(0, t.keep).forEach(function(i){ keptSet[i] = true; });
          idxs.forEach(function(li, i){
            logicalState[li] = keptSet[i] ? "tenuto" : "scartato";
          });
        }
        var sum = rolls.reduce(function(x,v,i){
          return x + (!keptSet || keptSet[i] ? v : 0);
        },0);
        total += t.sign * sum;
        if(t.n === 1 && t.sides === 20 && t.sign === 1 && !t.keepMode &&
           plan.logical.filter(function(d){ return d.sides === 20; }).length === 1)
          nat = rolls[0];
        parts.push((t.sign<0?"−":"") + t.n + "d" + t.sides +
          (t.keepMode ? t.keepMode + t.keep : "") +
          " [" + rolls.join(", ") + "]" + (keptSet ? " → " + sum : ""));
      }
    }else{
      total += t.sign * t.flat;
      parts.push((t.sign<0?"− ":"") + Math.abs(t.flat));
    }
  });
  plan.logical.forEach(function(d, li){
    visual.push({ sides:d.sides, value:values[li], sign:d.sign, state:logicalState[li] });
  });
  var entry = {
    id: uid(), time: Date.now(), label: plan.label, formula: plan.formula,
    detail: parts.join(" + ").replace(/\+ −/g,"− "),
    total: total, nat: nat, dice: visual.slice(0,200)
  };
  return { entry:entry, logicalState:logicalState };
}

/* [verbatim] specStatesFor — index.html:10865 */
function specStatesFor(plan, specs, values, logicalState){
  return specs.map(function(sp){
    var d = plan.logical[sp.logical];
    var st = logicalState[sp.logical] || "";
    return {
      state: st,
      crit: d.sides === 20 && values[sp.logical] === 20 && st !== "scartato",
      fumble: d.sides === 20 && values[sp.logical] === 1 && st !== "scartato"
    };
  });
}

/* [verbatim] cleanRollName — index.html:10881 */
function cleanRollName(v){
  return String(v == null ? "" : v)
    .replace(/<[^>]*>/g, " ")
    .replace(/[\u0000-\u001f\u007f<>]/g, " ")
    .replace(/\s+/g, " ").trim().slice(0, 80);
}

/* [verbatim] rollTitle — index.html:10887 */
function rollTitle(entry){
  return (entry && entry.name) ? entry.name : (entry ? entry.label : "");
}

module.exports = { configure: configure, rollDie: rollDie, parseFormula: parseFormula, isSingleD20: isSingleD20, planRoll: planRoll, physicalSpecsFor: physicalSpecsFor, combineReadings: combineReadings, entryFromValues: entryFromValues, specStatesFor: specStatesFor, cleanRollName: cleanRollName, rollTitle: rollTitle };

})(_reg["dice.js"], _reg["dice.js"].exports, _require);
_reg["state.js"] = { exports: {} };
(function (module, exports, require) {
/* GENERATO da tools/extract.js — non modificare a mano.
   I blocchi marcati [verbatim] sono copiati carattere per carattere da
   dist/braciere.html; header/footer sono il confine del modulo. */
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

/* [verbatim] V22_LIGHT_PRESETS — index.html:34291 */
var V22_LIGHT_PRESETS = {
  none:       { label:"Nessuna luce", radius:0, minutes:null },
  torcia:     { label:"Torcia",       radius:4, minutes:60 },
  lanterna:   { label:"Lanterna",     radius:6, minutes:360 },
  incantesimo:{ label:"Incantesimo",  radius:4, minutes:60 },
  buio:       { label:"Buio magico",  radius:3, minutes:10 }
};

/* [verbatim] V22_LIGHT_KINDS — index.html:34298 */
var V22_LIGHT_KINDS = Object.keys(V22_LIGHT_PRESETS);

/* [verbatim] V22_ELEV_MIN — index.html:34300 */
var V22_ELEV_MIN = -30, V22_ELEV_MAX = 60;

/* [verbatim] v22Clamp — index.html:34302 */
function v22Clamp(v, lo, hi){
  v = +v;
  if(!isFinite(v)) v = lo;
  return Math.min(hi, Math.max(lo, v));
}

/* [verbatim] v22SanitizeLight — index.html:34309 */
function v22SanitizeLight(raw){
  raw = (raw && typeof raw === "object") ? raw : {};
  var kind = V22_LIGHT_KINDS.indexOf(raw.kind) >= 0 ? raw.kind : "none";
  var preset = V22_LIGHT_PRESETS[kind];
  var radius = isFinite(raw.radius) ? +raw.radius : preset.radius;
  radius = Math.round(v22Clamp(radius, 0, 20) * 2) / 2; /* passi 0,5 */
  if(kind === "none") radius = 0;
  else if(radius <= 0) radius = preset.radius;
  var until = (raw.until === null || raw.until === undefined ||
               !isFinite(raw.until))
    ? null : Math.round(v22Clamp(+raw.until, 0, 99999 * 1440));
  return {
    kind: kind,
    radius: radius,
    until: kind === "none" ? null : until,
    warned: raw.warned === true,
    expiredNotified: raw.expiredNotified === true
  };
}

/* [verbatim] v22SanitizeElev — index.html:34328 */
function v22SanitizeElev(raw){
  if(!isFinite(raw)) return 0;
  return Math.round(v22Clamp(+raw, V22_ELEV_MIN, V22_ELEV_MAX) * 2) / 2;
}

/* [verbatim] profBonus — index.html:9798 */
function profBonus(level){ return 2 + Math.floor((clamp(level,1,20)-1)/4); }

/* [verbatim] statMod — index.html:9799 */
function statMod(score){ return Math.floor((score-10)/2); }

/* [verbatim] defaultCharacters — index.html:9801 */
function defaultCharacters(){
  return [
    { id:uid(), name:"Kael Brumafosca", cls:"Ranger mezzelfo", level:3, color:PALETTE[2],
      portrait:"", conditions:[], hp:24, hpMax:28, xp:1250, ac:15, speed:9,
      stats:{FOR:12,DES:17,COS:14,INT:11,SAG:15,CAR:10},
      saveProf:{FOR:false,DES:true,COS:false,INT:false,SAG:true,CAR:false},
      skillProf:{"Furtività":true,"Percezione":true,"Sopravvivenza":true,"Natura":true},
      attack:{name:"Arco lungo", bonus:6, damage:"1d8+3"},
      notes:"Faretra con 18 frecce. Nemico prescelto: non morti. Segue le tracce fino alla cripta.",
      token:{x:668,y:892} },
    { id:uid(), name:"Bruna Pietraforgia", cls:"Chierica nana", level:3, color:PALETTE[0],
      portrait:"", conditions:[], hp:21, hpMax:24, xp:1250, ac:17, speed:7.5,
      stats:{FOR:15,DES:10,COS:16,INT:12,SAG:16,CAR:13},
      saveProf:{FOR:false,DES:false,COS:false,INT:false,SAG:true,CAR:true},
      skillProf:{"Medicina":true,"Religione":true,"Intuizione":true,"Storia":true},
      attack:{name:"Martello da guerra", bonus:4, damage:"1d8+2"},
      notes:"Incantesimi: cura ferite, luce, scacciare non morti. Simbolo sacro di Moradin.",
      token:{x:800,y:952} },
    { id:uid(), name:"Milo Scintilla", cls:"Ladro halfling", level:3, color:PALETTE[1],
      portrait:"", conditions:[], hp:13, hpMax:18, xp:1250, ac:14, speed:7.5,
      stats:{FOR:9,DES:18,COS:12,INT:14,SAG:12,CAR:15},
      saveProf:{FOR:false,DES:true,COS:false,INT:true,SAG:false,CAR:false},
      skillProf:{"Furtività":true,"Rapidità di Mano":true,"Acrobazia":true,"Indagare":true,"Percezione":true},
      attack:{name:"Pugnale", bonus:6, damage:"1d4+4"},
      notes:"Attacco furtivo 2d6. Arnesi da scasso, 3 torce, corda di seta (15 m).",
      token:{x:932,y:892} }
  ];
}

/* [verbatim] defaultState — index.html:9829 */
function defaultState(){
  return {
    v:1,
    characters: defaultCharacters(),
    selectedId: null,
    map: { type:"sketch", seed: 20261225, name:"Cripta del braciere", image:"", w:WORLD.w, h:WORLD.h },
    baseBackup: null,
    drawing: { objects: [] },
    grid: { on:true, size:50 },
    adv: "normale",
    history: [],
    diceSet: "ossidiana",
    diceCustom: [],
    spellFavs: [],
    autosaveOn: true,
    diceSound: true,
    diceShake: false,
    initiative: { entries: [], activeId: null, round: 1 },
    sessionNotes: "",
    diary: [],
    prep: null, /* 3.0.0: preparazione Lazy DM */
    homebrewSpells: [], /* 3.0.0 magie homebrew */
    tables: null, /* 3.0.0 tabelle pesate: null=semina preimpostate */
    effects: [], /* 2.0: timer effetti */
    campaignName: "La cripta del braciere",
    monsters: presetMonsters(),
    selectedMonsterId: null,
    npcs: [], /* 2.1.0: personaggi non giocanti */
    selectedNpcId: null,
    handouts: [], /* 2.1.0: documenti da mostrare ai giocatori */
    factions: [], /* 2.1.0: fazioni e orologi di minaccia */
    loot: [], /* 2.1.0: negozio e bottino assegnabile */
    clock: { day:1, minutes:480, timers:[] }, /* orologio di mondo */
    creatures: [],
    fog: { mode:"none", ops: [] },
    templates: [],
    dmPins: [],
    maps: [],
    currentMapId: null,
    unit: "m",
    encounter: { qty:{}, partyCount:4, partyLevel:3 }
  };
}

/* [verbatim] numField — index.html:9877 */
function numField(v, d){
  if(typeof v === "number" && isFinite(v)) return v;
  if(typeof v === "string" && v.trim() !== "" && isFinite(+v)) return +v;
  return d;
}

/* [verbatim] sliceText — index.html:9883 */
function sliceText(v, n){
  var t = String(v == null ? "" : v);
  if(t.length <= n) return t;
  t = t.slice(0, n);
  var c = t.charCodeAt(t.length - 1);
  if(c >= 0xD800 && c <= 0xDBFF) t = t.slice(0, -1);
  return t;
}

/* [verbatim] capReached — index.html:9894 */
function capReached(list, cap, what){
  if(list.length < cap) return false;
  if(typeof showGlobalToast === "function")
    showGlobalToast("Limite raggiunto: al massimo " + cap + " " + what +
      ". Togline qualcuno prima di aggiungerne altri, così niente va perso al ricarico.", true);
  return true;
}

/* [verbatim] sanitizeLook3d — index.html:9904 */
function sanitizeLook3d(raw){
  if(!raw || typeof raw !== "object") return undefined;
  var id = function(v){
    return typeof v === "string" && /^[a-z0-9-]{1,40}$/.test(v) ? v : "";
  };
  var col = function(v){
    return /^#[0-9a-f]{6}$/i.test(v || "") ? String(v).toLowerCase() : "";
  };
  var out = {};
  ["model","item","weapon","offhand"].forEach(function(k){
    var v = id(raw[k]); if(v) out[k] = v;
  });
  ["color","color2"].forEach(function(k){
    var v = col(raw[k]); if(v) out[k] = v;
  });
  if(raw.colors && typeof raw.colors === "object"){
    var cols = {};
    ["corpo","vesti","armatura","capelli","arma"].forEach(function(k){
      var v = col(raw.colors[k]); if(v) cols[k] = v;
    });
    if(Object.keys(cols).length) out.colors = cols;
  }
  return Object.keys(out).length ? out : undefined;
}

/* [verbatim] sanitizeCharacter — index.html:9928 */
function sanitizeCharacter(c, i){
  var d = defaultCharacters()[0];
  c = (c && typeof c === "object") ? c : {};
  var out = {
    id: typeof c.id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(c.id) ? c.id : uid(),
    name: sliceText(String(c.name || "").trim() || "Senza nome", 60),
    cls: String(c.cls || "").slice(0,60),
    /* 2.1.0: identità SRD selezionabile, testo libero resta in cls */
    classId: String(c.classId || "").slice(0,40),
    speciesId: String(c.speciesId || "").slice(0,40),
    subclass: String(c.subclass || "").slice(0,80),
    background: String(c.background || "").slice(0,80),
    feat: String(c.feat || "").slice(0,80),
    spellAbility: ["INT","SAG","CAR"].indexOf(c.spellAbility) >= 0
      ? c.spellAbility : "",
    gold: clamp(numField(c.gold, 0), 0, 9999999),
    inventory: Array.isArray(c.inventory)
      ? c.inventory.slice(0, 100).map(function(it){
          it = (it && typeof it === "object") ? it : {};
          return { name: sliceText(String(it.name || "Oggetto"), 80),
                   qty: clamp(parseInt(it.qty, 10) || 1, 1, 999),
                   note: String(it.note || "").slice(0, 200) };
        }) : [],
    spells: Array.isArray(c.spells) ? c.spells.slice(0, 80).map(function(sp){
      sp = (sp && typeof sp === "object") ? sp : {};
      return {
        name: sliceText(String(sp.name || "").trim() || "Incantesimo", 80),
        level: String(sp.level == null ? "Trucchetto" : sp.level).slice(0, 12),
        prepared: sp.prepared !== false,
        formula: String(sp.formula || "").slice(0, 30),
        note: String(sp.note || "").slice(0, 300)
      };
    }) : [],
    spellSlots: (function(){
      var raw = Array.isArray(c.spellSlots) ? c.spellSlots : [];
      var out = [];
      for(var i = 0; i < 9; i++){
        var r = (raw[i] && typeof raw[i] === "object") ? raw[i] : {};
        var max = clamp(parseInt(r.max, 10) || 0, 0, 9);
        out.push({ max: max,
                   used: clamp(parseInt(r.used, 10) || 0, 0, max) });
      }
      return out;
    })(),
    level: clamp(parseInt(c.level,10) || 1, 1, 20),
    color: /^#[0-9a-f]{6}$/i.test(c.color||"") ? c.color : PALETTE[(i||0) % PALETTE.length],
    portrait: typeof c.portrait === "string" && c.portrait.length <= 1500000 &&
      DATA_IMG_RE.test(c.portrait) ? c.portrait : "",
    hp: numField(c.hp, 10),
    hpMax: clamp(numField(c.hpMax, 10), 1, 9999),
    xp: clamp(numField(c.xp, 0), 0, 9999999),
    ac: clamp(numField(c.ac, 10), 0, 40),
    speed: clamp(numField(c.speed, 9), 0, 60),
    stats:{}, saveProf:{}, skillProf:{},
    attack:{ name:String((c.attack||{}).name || "Attacco").slice(0,50),
             bonus:clamp(numField((c.attack||{}).bonus, 0), -20, 20),
             damage:String((c.attack||{}).damage || "1d6").slice(0,30) },
    notes: String(c.notes || "").slice(0,4000),
    conditions: Array.isArray(c.conditions)
      ? c.conditions.filter(function(x, i){
          return CONDITIONS.indexOf(x) >= 0 && c.conditions.indexOf(x) === i;
        }) : [],
    visible: c.visible !== false,
    conc: String(c.conc || "").slice(0, 80), /* concentrazione attiva */
    look3d: sanitizeLook3d(c.look3d),
    token:{ x:isFinite((c.token||{}).x) ? clamp(+c.token.x,-200,8200) : WORLD.w/2,
            y:isFinite((c.token||{}).y) ? clamp(+c.token.y,-200,8200) : WORLD.h/2,
            rot:((numField((c.token||{}).rot,0)%360)+360)%360,
            scalePct:clamp(numField((c.token||{}).scalePct,100),40,300) }
  };
  STATS.forEach(function(s){
    out.stats[s.k] = clamp(intOr((c.stats||{})[s.k], 10), 1, 30);
    out.saveProf[s.k] = !!((c.saveProf||{})[s.k]);
  });
  SKILLS.forEach(function(sk){ out.skillProf[sk[0]] = !!((c.skillProf||{})[sk[0]]); });
  out.hp = clamp(out.hp, 0, out.hpMax);
  return out;
}

/* [verbatim] sanitizeDrawing — index.html:10012 */
function sanitizeDrawing(raw){
  var out = { objects: [] };
  if(!raw || !Array.isArray(raw.objects)) return out;
  raw.objects.slice(0,600).forEach(function(o){
    if(!o || DRAW_TYPES.indexOf(o.type) < 0) return;
    var num = function(v, d){ return isFinite(v) ? clamp(+v, -4000, 12000) : d; };
    var obj = { id: typeof o.id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(o.id) ? o.id : uid(),
                type: o.type };
    if(o.type === "stanza"){
      obj.x = num(o.x,0); obj.y = num(o.y,0);
      obj.w = clamp(isFinite(o.w)?+o.w:50, 10, 8000);
      obj.h = clamp(isFinite(o.h)?+o.h:50, 10, 8000);
    }else if(o.type === "corridoio" || o.type === "muro"){
      if(!Array.isArray(o.points) || o.points.length < 2) return;
      obj.points = o.points.slice(0,400).map(function(p){
        return [num(p && p[0],0), num(p && p[1],0)];
      });
      obj.width = clamp(isFinite(o.width)?+o.width:(o.type==="corridoio"?50:12), 4, 400);
    }else{
      obj.x = num(o.x,0); obj.y = num(o.y,0);
      if(o.type === "porta"){ obj.dir = o.dir === "v" ? "v" : "h";
        obj.size = clamp(isFinite(o.size)?+o.size:50, 16, 300);
        obj.open = o.open === true; }
      if(o.type === "oggetto"){
        obj.kind = OBJECT_KINDS.indexOf(o.kind) >= 0 ? o.kind : "cassa";
        obj.size = clamp(isFinite(o.size)?+o.size:50, 16, 300);
        /* 4.2: scala collegata a un altro piano/mappa (mappe a piani) */
        if(obj.kind === "scala" && o.link && typeof o.link === "object" &&
           typeof o.link.mapId === "string" &&
           /^[A-Za-z0-9_-]{1,64}$/.test(o.link.mapId)){
          obj.link = {
            mapId: o.link.mapId,
            x: clamp(isFinite(o.link.x) ? +o.link.x : 0, 0, 8000),
            y: clamp(isFinite(o.link.y) ? +o.link.y : 0, 0, 8000),
            label: String(o.link.label || "").slice(0, 60)
          };
        }
      }
      if(o.type === "etichetta"){
        obj.secret = o.secret === true;
        obj.text = String(o.text || "").slice(0,48);
        if(!obj.text.trim()) return;
      }
    }
    /* 3.2: campi costruzione 3D opzionali. Assenti nei vecchi file
       (restano identici); valori fuori range scartati, mai bloccanti. */
    if(o.type === "oggetto" || o.type === "porta" || o.type === "muro"){
      if(isFinite(o.rot)) obj.rot = ((Math.round(+o.rot) % 360) + 360) % 360;
      if(isFinite(o.lvl)) obj.lvl = clamp(Math.round(+o.lvl * 2) / 2, -1, 8);
      if(typeof o.col === "string" && /^#[0-9a-f]{6}$/i.test(o.col))
        obj.col = o.col.toLowerCase();
      if(["pietra","legno","marmo","terracotta","ferro","oro"].indexOf(o.mat) >= 0)
        obj.mat = o.mat;
    }
    out.objects.push(obj);
  });
  return out;
}

/* [verbatim] sanitizeMap — index.html:10070 */
function sanitizeMap(raw, fallback){
  if(!raw || typeof raw !== "object") return fallback;
  var type = raw.type === "image" && typeof raw.image === "string" &&
    raw.image.length <= 8000000 && DATA_IMG_RE.test(raw.image)
    ? "image" : (raw.type === "blank" ? "blank" : "sketch");
  var m = {
    type: type,
    seed: intOr(raw.seed, 1),
    name: String(raw.name || "Mappa").slice(0,80),
    image: typeof raw.image === "string" && raw.image.length <= 8000000 &&
      DATA_IMG_RE.test(raw.image) ? raw.image : "",
    w: clamp(+raw.w || WORLD.w, 100, 8000),
    h: clamp(+raw.h || WORLD.h, 100, 8000)
  };
  if(m.type !== "image"){ m.image = ""; }
  return m;
}

/* [verbatim] sanitizeInitiative — index.html:10087 */
function sanitizeInitiative(raw, characters, creatures){
  var out = { entries: [], activeId: null, round: 1 };
  if(!raw || typeof raw !== "object") return out;
  if(Array.isArray(raw.entries)){
    var seenEnt = {};
    out.entries = raw.entries.slice(0,CAPS.initiative).filter(function(e){
      if(!e || typeof e !== "object") return false;
      /* un solo collegamento: con entrambi, lo snapshot filtrava sul
         personaggio ma mostrava il nome della creatura nascosta */
      if(e.charId && e.creatureId) e = Object.assign({}, e, { creatureId:null });
      if(e.charId && !characters.some(function(c){ return c.id === e.charId; })) return false;
      if(e.creatureId && !(creatures || []).some(function(c){ return c.id === e.creatureId; })) return false;
      var key = e.charId ? "c:" + e.charId : e.creatureId ? "m:" + e.creatureId : null;
      if(key){ if(seenEnt[key]) return false; seenEnt[key] = true; }
      return true;
    }).map(function(e){
      var hpMax = clamp(numField(e.hpMax, 10), 1, 9999);
      return {
        id: typeof e.id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(e.id) ? e.id : uid(),
        charId: e.charId || null,
        creatureId: (e.charId ? null : e.creatureId) || null,
        visible: e.visible !== false,
        name: sliceText(e.name || "Avversario", 48),
        init: clamp(numField(e.init, 10), -20, 60),
        hp: clamp(numField(e.hp, 10), 0, hpMax),
        hpMax: hpMax,
        ac: clamp(numField(e.ac, 10), 0, 40),
        react: e.react === true, /* reazione già usata */
        condRounds: (function(){
          var out = {};
          if(e.condRounds && typeof e.condRounds === "object")
            Object.keys(e.condRounds).slice(0, 20).forEach(function(k){
              if(CONDITIONS.indexOf(k) >= 0)
                out[k] = clamp(parseInt(e.condRounds[k], 10) || 0, 0, 999);
            });
          return out;
        })(),
        leg: clamp(parseInt(e.leg, 10) || 0, 0, 9),
        legMax: clamp(parseInt(e.legMax, 10) || 0, 0, 9),
        res: clamp(parseInt(e.res, 10) || 0, 0, 9)
      };
    });
    var seenId = {};
    out.entries.forEach(function(e){
      if(seenId[e.id]) e.id = uid();
      seenId[e.id] = true;
    });
  }
  out.round = clamp(parseInt(raw.round,10) || 1, 1, 9999);
  if(out.entries.some(function(e){ return e.id === raw.activeId; })) out.activeId = raw.activeId;
  return out;
}

/* [verbatim] presetMonsters — index.html:10140 */
function presetMonsters(){
  function mon(name, type, cr, ac, hp, speed, color, stats, saves, attacks, traits, prof){
    var saveProf = {};
    STATS.forEach(function(s){ saveProf[s.k] = saves.indexOf(s.k) >= 0; });
    return { id:uid(), name:name, type:type, cr:cr, ac:ac, hpMax:hp, speed:speed,
             color:color, stats:stats, saveProf:saveProf, profBonus:prof || 2,
             attacks:attacks, traits:traits };
  }
  return [
    mon("Goblin","Umanoide piccolo","1/4",15,7,9,"#4d7c3a",
      {FOR:8,DES:14,COS:10,INT:10,SAG:8,CAR:8},[],
      [{name:"Scimitarra",bonus:4,damage:"1d6+2"},{name:"Arco corto",bonus:4,damage:"1d6+2"}],
      "Fugge e si nasconde appena può; in branco diventa coraggioso."),
    mon("Orco","Umanoide medio","1/2",13,15,9,"#38618c",
      {FOR:16,DES:12,COS:16,INT:7,SAG:11,CAR:10},[],
      [{name:"Ascia bipenne",bonus:5,damage:"1d12+3"},{name:"Giavellotto",bonus:5,damage:"1d6+3"}],
      "Carica il nemico più vicino gridando."),
    mon("Scheletro","Non morto medio","1/4",13,13,9,"#8a6a24",
      {FOR:10,DES:14,COS:15,INT:6,SAG:8,CAR:5},[],
      [{name:"Spada corta",bonus:4,damage:"1d6+2"},{name:"Arco corto",bonus:4,damage:"1d6+2"}],
      "Vulnerabile ai danni contundenti; immune al veleno."),
    mon("Zombie","Non morto medio","1/4",8,22,6,"#5c5c8a",
      {FOR:13,DES:6,COS:16,INT:3,SAG:6,CAR:5},["SAG"],
      [{name:"Schianto",bonus:3,damage:"1d6+1"}],
      "Lento ma ostinato: a volte resta in piedi anche a 0 PV (tiro salvezza su COS)."),
    mon("Lupo","Bestia media","1/4",13,11,12,"#7a4a8c",
      {FOR:12,DES:15,COS:12,INT:3,SAG:12,CAR:6},[],
      [{name:"Morso",bonus:4,damage:"2d4+2"}],
      "Vantaggio agli attacchi se un alleato è vicino alla preda; il morso può atterrare."),
    mon("Ragno gigante","Bestia grande","1",14,26,9,"#2f7d74",
      {FOR:14,DES:16,COS:12,INT:2,SAG:11,CAR:4},[],
      [{name:"Morso velenoso",bonus:5,damage:"1d8+3"},{name:"Ragnatela",bonus:5,damage:"1d4"}],
      "Si arrampica ovunque; la ragnatela trattiene (TS su FOR per liberarsi)."),
    mon("Cultista","Umanoide medio","1/8",12,9,9,"#a03a5c",
      {FOR:11,DES:12,COS:10,INT:10,SAG:11,CAR:10},[],
      [{name:"Scimitarra",bonus:3,damage:"1d6+1"}],
      "Fanatico: non si arrende e protegge il rito a costo della vita."),
    mon("Bandito","Umanoide medio","1/8",12,11,9,"#c14e12",
      {FOR:11,DES:12,COS:12,INT:10,SAG:10,CAR:10},[],
      [{name:"Scimitarra",bonus:3,damage:"1d6+1"},{name:"Balestra leggera",bonus:3,damage:"1d8+1"}],
      "Preferisce l'imboscata; se le cose girano male, tratta o fugge."),
    mon("Cavaliere","Umanoide medio","3",18,52,9,"#38618c",
      {FOR:16,DES:11,COS:14,INT:11,SAG:11,CAR:15},["COS","SAG"],
      [{name:"Spadone",bonus:5,damage:"2d6+3"},{name:"Balestra pesante",bonus:2,damage:"1d10"}],
      "Due attacchi con lo spadone; comanda i soldati vicini.",3),
    mon("Capo orco","Umanoide medio","4",16,93,9,"#b44d18",
      {FOR:18,DES:12,COS:18,INT:11,SAG:11,CAR:16},["FOR","COS"],
      [{name:"Ascia bipenne",bonus:6,damage:"1d12+4"},{name:"Giavellotto",bonus:6,damage:"1d6+4"}],
      "Due attacchi; urla ordini che fanno attaccare subito un alleato vicino.",3),
    mon("Strega","Umanoide medio","3",13,45,9,"#7a4a8c",
      {FOR:8,DES:14,COS:13,INT:15,SAG:14,CAR:16},["INT","SAG"],
      [{name:"Dardo di brace",bonus:5,damage:"2d6+3"},{name:"Artigli",bonus:4,damage:"1d6+2"}],
      "Incantesimi a volontà: luce, mano magica. Sa volare a cavallo di una scopa.",3),
    mon("Giovane drago","Drago grande","6",18,136,12,"#b3352b",
      {FOR:19,DES:10,COS:17,INT:12,SAG:11,CAR:15},["DES","COS","SAG","CAR"],
      [{name:"Morso",bonus:7,damage:"2d10+4"},{name:"Artigli",bonus:7,damage:"2d6+4"},
       {name:"Soffio infuocato (cono)",bonus:0,damage:"10d6"}],
      "Soffio: cono di fuoco, TS su DES dimezza. Vola; orgoglioso e territoriale.",4)
  ];
}

/* [verbatim] v22ProvenanceFields — index.html:10200 */
function v22ProvenanceFields(raw){
  if(!raw || raw.homebrew !== true) return {};
  return { homebrew:true,
    provenance:String(raw.provenance || "Provenienza non dichiarata").slice(0,120),
    license:String(raw.license || "Licenza non dichiarata").slice(0,120) };
}

/* [verbatim] sanitizeMonster — index.html:10206 */
function sanitizeMonster(m, i){
  m = (m && typeof m === "object") ? m : {};
  var out = {
    id: typeof m.id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(m.id) ? m.id : uid(),
    name: sliceText(String(m.name || "").trim() || "Mostro", 60),
    type: String(m.type || "").slice(0,60),
    cr: String(m.cr == null ? "1" : m.cr).slice(0,12),
    ac: clamp(numField(m.ac, 12), 0, 40),
    hpMax: clamp(numField(m.hpMax, 10), 1, 9999),
    speed: clamp(numField(m.speed, 9), 0, 60),
    color: /^#[0-9a-f]{6}$/i.test(m.color||"") ? m.color : PALETTE[(i||0) % PALETTE.length],
    stats:{}, saveProf:{},
    profBonus: clamp(parseInt(m.profBonus,10) || 2, 2, 9),
    attacks: Array.isArray(m.attacks) ? m.attacks.slice(0,12).map(function(a){
      a = a || {};
      return { name:String(a.name || "Attacco").slice(0,50),
               bonus:clamp(numField(a.bonus, 0), -20, 20),
               damage:String(a.damage || "1d6").slice(0,30),
               note:String(a.note || "").slice(0,300) };
    }) : [],
    /* 2.1.0: scheda mostro modificabile in tutto */
    skills: String(m.skills || "").slice(0,600),
    senses: String(m.senses || "").slice(0,300),
    languages: String(m.languages || "").slice(0,300),
    resistances: String(m.resistances || "").slice(0,600),
    immunities: String(m.immunities || "").slice(0,600),
    vulnerabilities: String(m.vulnerabilities || "").slice(0,600),
    traits: String(m.traits || "").slice(0,6000)
  };
  STATS.forEach(function(s){
    out.stats[s.k] = clamp(intOr((m.stats||{})[s.k], 10), 1, 30);
    out.saveProf[s.k] = !!((m.saveProf||{})[s.k]);
  });
  Object.assign(out, v22ProvenanceFields(m));
  return out;
}

/* [verbatim] sanitizeCreature — index.html:10242 */
function sanitizeCreature(c, i){
  c = (c && typeof c === "object") ? c : {};
  var out = {
    id: typeof c.id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(c.id) ? c.id : uid(),
    monsterId: typeof c.monsterId === "string" ? c.monsterId : null,
    npcId: typeof c.npcId === "string" ? c.npcId : null,
    name: sliceText(c.name || "Creatura", 60),
    hp: numField(c.hp, 10),
    hpMax: clamp(numField(c.hpMax, 10), 1, 9999),
    ac: clamp(numField(c.ac, 12), 0, 40),
    color: /^#[0-9a-f]{6}$/i.test(c.color||"") ? c.color : PALETTE[(i||0) % PALETTE.length],
    conditions: Array.isArray(c.conditions)
      ? c.conditions.filter(function(x, i){
          return CONDITIONS.indexOf(x) >= 0 && c.conditions.indexOf(x) === i;
        }) : [],
    visible: c.visible !== false,
    conc: String(c.conc || "").slice(0, 80), /* concentrazione attiva */
    look3d: sanitizeLook3d(c.look3d),
    initMod: clamp(numField(c.initMod, 0), -10, 15),
    token:{ x:isFinite((c.token||{}).x) ? clamp(+c.token.x,-200,8200) : WORLD.w/2,
            y:isFinite((c.token||{}).y) ? clamp(+c.token.y,-200,8200) : WORLD.h/2,
            rot:((numField((c.token||{}).rot,0)%360)+360)%360,
            scalePct:clamp(numField((c.token||{}).scalePct,100),40,300) }
  };
  out.hp = clamp(out.hp, 0, out.hpMax);
  if(typeof v22SanitizeLight==="function"){ out.light=v22SanitizeLight(c.light); out.elev=v22SanitizeElev(c.elev); }
  return out;
}

/* [verbatim] sanitizeNpc — index.html:10270 */
function sanitizeNpc(n, i){
  n = (n && typeof n === "object") ? n : {};
  var numOpt = function(v, lo, hi){
    if(v === null || v === undefined || v === "") return null;
    var x = numField(v, NaN);
    return isFinite(x) ? clamp(x, lo, hi) : null;
  };
  return {
    id: typeof n.id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(n.id) ? n.id : uid(),
    name: sliceText(String(n.name || "").trim() || "NPC", 60),
    role: String(n.role || "").slice(0, 80),
    attitude: ["amichevole","neutrale","ostile"].indexOf(n.attitude) >= 0
      ? n.attitude : "neutrale",
    look: String(n.look || "").slice(0, 600),
    want: String(n.want || "").slice(0, 200),
    tell: String(n.tell || "").slice(0, 200),
    leva: String(n.leva || "").slice(0, 300),
    secret: String(n.secret || "").slice(0, 2000),
    phrases: String(n.phrases || "").slice(0, 1000),
    notes: String(n.notes || "").slice(0, 2000),
    color: /^#[0-9a-f]{6}$/i.test(n.color || "")
      ? n.color : PALETTE[(i || 0) % PALETTE.length],
    ac: numOpt(n.ac, 0, 40),
    hpMax: numOpt(n.hpMax, 1, 9999),
    initMod: clamp(numField(n.initMod, 0), -10, 15),
    attack: {
      name: String((n.attack || {}).name || "").slice(0, 50),
      bonus: clamp(numField((n.attack || {}).bonus, 0), -20, 20),
      damage: String((n.attack || {}).damage || "").slice(0, 30)
    }
  };
}

/* [verbatim] sanitizeFog — index.html:10302 */
function sanitizeFog(raw){
  var out = { mode:"none", ops:[] };
  if(!raw || raw.mode !== "fog" || !Array.isArray(raw.ops)) return out;
  out.mode = "fog";
  raw.ops.slice(0,1500).forEach(function(op){
    if(!op || (op.op !== "reveal" && op.op !== "hide") || !op.shape) return;
    var s = op.shape, num = function(v){ return isFinite(v) ? clamp(+v,-4000,12000) : 0; };
    if(s.type === "rect"){
      out.ops.push({ op:op.op, shape:{ type:"rect", x:num(s.x), y:num(s.y),
        w:clamp(isFinite(s.w)?+s.w:0,0,12000), h:clamp(isFinite(s.h)?+s.h:0,0,12000) } });
    }else if(s.type === "cells" && Array.isArray(s.runs)){
      /* area chiusa rilevata (stanza da muri/porte): righe di celle */
      var runs = s.runs.slice(0, 4000).filter(function(r){
        return Array.isArray(r) && r.length >= 3 &&
          isFinite(r[0]) && isFinite(r[1]) && isFinite(r[2]);
      }).map(function(r){
        return [clamp(Math.round(r[0]), 0, 400),
                clamp(Math.round(r[1]), 0, 400),
                clamp(Math.round(r[2]), 0, 400)];
      }).filter(function(r){ return r[2] >= r[1]; });
      if(runs.length)
        out.ops.push({ op:op.op, shape:{ type:"cells",
          cell:clamp(numField(s.cell, 25), 4, 200), runs:runs } });
    }else{
      out.ops.push({ op:op.op, shape:{ type:"circle", x:num(s.x), y:num(s.y),
        r:clamp(isFinite(s.r)?+s.r:50,2,4000) } });
    }
  });
  return out;
}

/* [verbatim] sanitizeTemplates — index.html:10332 */
function sanitizeTemplates(raw){
  if(!Array.isArray(raw)) return [];
  return raw.slice(0,60).filter(function(t){
    return t && ["cerchio","cono","linea","quadrato"].indexOf(t.kind) >= 0;
  }).map(function(t){
    return { id: typeof t.id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(t.id) ? t.id : uid(),
             kind:t.kind,
             x:clamp(numField(t.x, WORLD.w/2), -4000, 12000),
             y:clamp(numField(t.y, WORLD.h/2), -4000, 12000),
             size:clamp(numField(t.size, 3), .5, 30),
             angle:((numField(t.angle, 0) % 360) + 360) % 360 };
  });
}

/* [verbatim] sanitizePins — index.html:10345 */
function sanitizePins(raw){
  if(!Array.isArray(raw)) return [];
  return raw.slice(0,200).filter(function(p){ return p && String(p.text||"").trim(); })
    .map(function(p){
      return { id: typeof p.id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(p.id) ? p.id : uid(),
               x:clamp(numField(p.x, WORLD.w/2), -4000, 12000),
               y:clamp(numField(p.y, WORLD.h/2), -4000, 12000),
               text:String(p.text).slice(0,120) };
    });
}

/* [verbatim] sanitizeMapEntry — index.html:10355 */
function sanitizeMapEntry(raw, i){
  raw = (raw && typeof raw === "object") ? raw : {};
  var map = sanitizeMap(raw.map, { type:"sketch", seed:20261225,
    name:"Mappa", image:"", w:WORLD.w, h:WORLD.h });
  var entry = {
    id: typeof raw.id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(raw.id) ? raw.id : uid(),
    name: String(raw.name || map.name || "Mappa").slice(0,80),
    map: map,
    drawing: sanitizeDrawing(raw.drawing),
    fog: sanitizeFog(raw.fog),
    templates: sanitizeTemplates(raw.templates),
    dmPins: sanitizePins(raw.dmPins)
  };
  /* 4.2: posizioni delle pedine ricordate per piano/mappa (opzionale,
     usato dalle mappe a piani con scale). */
  if(raw.tokenPositions && typeof raw.tokenPositions === "object" &&
     !Array.isArray(raw.tokenPositions)){
    var tp = {}, tpN = 0;
    Object.keys(raw.tokenPositions).slice(0, 300).forEach(function(k){
      if(tpN >= 300) return;
      var p = raw.tokenPositions[k];
      if(!p || typeof p !== "object" || !isFinite(+p.x) || !isFinite(+p.y)) return;
      tp[String(k).slice(0,80)] = {
        x: clamp(+p.x, -4000, 12000), y: clamp(+p.y, -4000, 12000)
      };
      tpN++;
    });
    if(tpN) entry.tokenPositions = tp;
  }
  return entry;
}

/* [verbatim] sanitizeDiceCustom — index.html:10387 */
function sanitizeDiceCustom(raw){
  if(!Array.isArray(raw)) return [];
  var hex = function(v, d){ return /^#[0-9a-f]{6}$/i.test(v || "") ? v : d; };
  return raw.slice(0, 40).map(function(d){
    d = (d && typeof d === "object") ? d : {};
    return {
      id: typeof d.id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(d.id) ? d.id : uid(),
      name: sliceText(String(d.name || "").trim() || "Finitura mia", 40),
      base: hex(d.base, "#3b2a8f"), ink: hex(d.ink, "#ffe9a8"),
      edge: hex(d.edge, "#c9a227"),
      opacity: clamp(isFinite(d.opacity) ? +d.opacity : 1, .35, 1),
      effect: ["glitter","marble","stars","ember","plain"].indexOf(d.effect) >= 0
        ? d.effect : "glitter",
      intensity: clamp(isFinite(d.intensity) ? +d.intensity : .6, 0, 1)
    };
  });
}

/* [verbatim] sanitizeDiary — index.html:10408 */
function sanitizeDiary(raw){
  if(!Array.isArray(raw)) return [];
  return raw.filter(function(e){
    return e && typeof e === "object" &&
      String(e.text || "").trim() !== "";
  }).slice(0,CAPS.diary).map(function(e){
    var at = isFinite(e.at) && +e.at > 0 ? +e.at : Date.now();
    return {
      id: typeof e.id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(e.id) ? e.id : uid(),
      at: at,
      session: sliceText(String(e.session || "").trim() || "Sessione senza titolo", 80),
      text: String(e.text || "").slice(0,4000),
      tags: String(e.tags || "").slice(0,200),
      people: String(e.people || "").slice(0,200),
      places: String(e.places || "").slice(0,200),
      createdAt: isFinite(e.createdAt) && +e.createdAt > 0 ? +e.createdAt : at,
      updatedAt: isFinite(e.updatedAt) && +e.updatedAt > 0 ? +e.updatedAt : at
    };
  });
}

/* [verbatim] sanitizeState — index.html:10428 */
function sanitizeState(raw){
  var s = defaultState();
  if(!raw || typeof raw !== "object") return s;
  if(Array.isArray(raw.characters) && raw.characters.length){
    s.characters = raw.characters.slice(0,24).map(sanitizeCharacter);
  }
  s.selectedId = raw.selectedId;
  if(!s.characters.some(function(c){ return c.id === s.selectedId; })) s.selectedId = s.characters[0].id;
  s.map = sanitizeMap(raw.map, s.map);
  s.baseBackup = raw.baseBackup ? sanitizeMap(raw.baseBackup, null) : null;
  s.drawing = sanitizeDrawing(raw.drawing);
  if(raw.grid) s.grid = { on: raw.grid.on !== false, size: clamp(numOr(raw.grid.size, 50), 25, 100) };
  if(["normale","vantaggio","svantaggio"].indexOf(raw.adv) >= 0) s.adv = raw.adv;
  s.diceCustom = sanitizeDiceCustom(raw.diceCustom);
  if(DICE_SETS.some(function(d){ return d.id === raw.diceSet; }) ||
     s.diceCustom.some(function(d){ return "custom:" + d.id === raw.diceSet; }))
    s.diceSet = raw.diceSet;
  s.autosaveOn = raw.autosaveOn !== false;
  s.spellFavs = Array.isArray(raw.spellFavs)
    ? raw.spellFavs.filter(function(x){ return typeof x === "string"; }).slice(0,80) : [];
  s.factions = Array.isArray(raw.factions)
    ? raw.factions.slice(0, 40).map(function(f){
        f = (f && typeof f === "object") ? f : {};
        var max = clamp(parseInt(f.max, 10) || 6, 2, 12);
        return {
          id: typeof f.id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(f.id) ? f.id : uid(),
          name: sliceText(String(f.name || "").trim() || "Fazione", 80),
          goal: String(f.goal || "").slice(0, 300),
          notes: String(f.notes || "").slice(0, 1000),
          clock: clamp(parseInt(f.clock, 10) || 0, 0, max),
          max: max,
          shared: f.shared === true
        };
      }) : [];
  s.loot = Array.isArray(raw.loot)
    ? raw.loot.slice(0, 100).map(function(it){
        it = (it && typeof it === "object") ? it : {};
        return {
          id: typeof it.id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(it.id) ? it.id : uid(),
          name: sliceText(String(it.name || "").trim() || "Oggetto", 80),
          price: clamp(numField(it.price, 0), 0, 9999999),
          qty: clamp(parseInt(it.qty, 10) || 1, 0, 999),
          note: String(it.note || "").slice(0, 300)
        };
      }) : [];
  s.diceSound = raw.diceSound !== false;
  s.diceShake = raw.diceShake === true;
  s.campaignName = String(raw.campaignName || "La cripta del braciere").slice(0,80);
  s.monsters = Array.isArray(raw.monsters)
    ? raw.monsters.slice(0,200).map(sanitizeMonster) : presetMonsters();
  s.selectedMonsterId = s.monsters.some(function(m){ return m.id === raw.selectedMonsterId; })
    ? raw.selectedMonsterId : (s.monsters.length ? s.monsters[0].id : null);
  s.creatures = Array.isArray(raw.creatures)
    ? raw.creatures.slice(0,120).map(sanitizeCreature) : [];
  s.npcs = Array.isArray(raw.npcs)
    ? raw.npcs.slice(0,200).map(sanitizeNpc) : [];
  s.selectedNpcId = s.npcs.some(function(n){ return n.id === raw.selectedNpcId; })
    ? raw.selectedNpcId : (s.npcs.length ? s.npcs[0].id : null);
  s.fog = sanitizeFog(raw.fog);
  s.templates = sanitizeTemplates(raw.templates);
  s.dmPins = sanitizePins(raw.dmPins);
  s.unit = raw.unit === "ft" ? "ft" : "m";
  s.encounter = {
    qty: (function(){
      var out = {}, q = raw.encounter && raw.encounter.qty;
      if(q && typeof q === "object" && !Array.isArray(q)){
        Object.keys(q).slice(0,200).forEach(function(k){
          if(/^[A-Za-z0-9_-]{1,64}$/.test(k))
            out[k] = clamp(parseInt(q[k],10) || 0, 0, 30);
        });
      }
      return out;
    })(),
    partyCount: clamp(intOr((raw.encounter||{}).partyCount, 4), 1, 12),
    partyLevel: clamp(intOr((raw.encounter||{}).partyLevel, 3), 1, 20)
  };
  if(Array.isArray(raw.maps) && raw.maps.length){
    s.maps = raw.maps.slice(0,40).map(sanitizeMapEntry);
    var active = s.maps.filter(function(m){ return m.id === raw.currentMapId; })[0];
    if(!active && raw.map){
      /* id attivo invalido ma mappa di lavoro presente: nuova voce per
         lei, senza sovrascrivere la prima della libreria al salvataggio */
      active = { id:uid(), name:s.map.name, map:s.map, drawing:s.drawing,
                 fog:s.fog, templates:s.templates, dmPins:s.dmPins };
      if(s.maps.length >= 40) s.maps = s.maps.slice(0, 39);
      s.maps.push(active);
    }
    if(!active) active = s.maps[0];
    s.currentMapId = active.id;
    if(!raw.map){
      /* livelli top-level presenti ma voce attiva vuota: non scartarli */
      var topHas = (s.drawing.objects.length || s.fog.ops.length ||
                    s.templates.length || s.dmPins.length);
      var actHas = ((active.drawing.objects || []).length ||
                    (active.fog.ops || []).length ||
                    (active.templates || []).length ||
                    (active.dmPins || []).length);
      if(topHas && !actHas){
        s.map = active.map;
        active.drawing = s.drawing; active.fog = s.fog;
        active.templates = s.templates; active.dmPins = s.dmPins;
      }else{
        s.map = active.map; s.drawing = active.drawing;
        s.fog = active.fog; s.templates = active.templates; s.dmPins = active.dmPins;
      }
    }
  }else{
    var entry = { id:uid(), name:s.map.name, map:s.map, drawing:s.drawing,
                  fog:s.fog, templates:s.templates, dmPins:s.dmPins };
    s.maps = [entry];
    s.currentMapId = entry.id;
  }
  s.handouts = Array.isArray(raw.handouts) ? raw.handouts.slice(0,60)
    .filter(function(h){ return h && (String(h.title || "").trim() ||
      String(h.text || "").trim() || h.image); })
    .map(function(h){
      return { id: typeof h.id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(h.id) ? h.id : uid(),
               title: String(h.title || "Documento").slice(0, 100),
               text: String(h.text || "").slice(0, 4000),
               image: typeof h.image === "string" && h.image.length <= 1500000 &&
                 DATA_IMG_RE.test(h.image) ? h.image : "",
               shared: h.shared === true };
    }) : [];
  s.clock = (function(){
    var c = (raw.clock && typeof raw.clock === "object") ? raw.clock : {};
    return {
      day: clamp(parseInt(c.day, 10) || 1, 1, 99999),
      minutes: clamp(parseInt(c.minutes, 10) || 480, 0, 1439),
      timers: Array.isArray(c.timers) ? c.timers.slice(0,30)
        .filter(function(t){ return t && String(t.name || "").trim(); })
        .map(function(t){
          return { id: typeof t.id === "string" ? t.id.slice(0,64) : uid(),
                   name: String(t.name).slice(0, 80),
                   left: clamp(parseInt(t.left, 10) || 0, 0, 100000) };
        }) : []
    };
  })();
  s.diary = sanitizeDiary(raw.diary);
  s.prep = (typeof v22SanitizePrep === "function") ? v22SanitizePrep(raw.prep)
    : (raw.prep && typeof raw.prep === "object" ? raw.prep : null);
  s.homebrewSpells = Array.isArray(raw.homebrewSpells) ? raw.homebrewSpells.slice(0, 200) : [];
  s.tables = Array.isArray(raw.tables) ? raw.tables.slice(0, 60) : null;
  s.effects = Array.isArray(raw.effects) ? raw.effects.slice(0,40)
    .filter(function(e){ return e && String(e.name || "").trim(); })
    .map(function(e){
      return { id: typeof e.id === "string" ? e.id.slice(0,64) : uid(),
               name: String(e.name).slice(0,80),
               turns: clamp(parseInt(e.turns, 10) || 1, 1, 999) };
    }) : [];
  /* ID duplicati (file importati o copie vecchie) rigenerati: due
     pedine con lo stesso ID si muoverebbero come una sola */
  [s.characters, s.creatures, s.monsters, s.npcs, s.maps, s.templates, s.dmPins, s.diceCustom, s.diary, s.handouts,
   s.factions, s.loot, s.effects, (s.clock && s.clock.timers) || [],
   s.drawing.objects].forEach(function(list){
    var seen = {};
    (list || []).forEach(function(o){
      if(!o || typeof o !== "object") return;
      if(!o.id || seen[o.id]) o.id = uid();
      seen[o.id] = true;
    });
  });
  if(!s.characters.some(function(c){ return c.id === s.selectedId; }))
    s.selectedId = s.characters[0].id;
  s.initiative = sanitizeInitiative(raw.initiative, s.characters, s.creatures);
  s.sessionNotes = String(raw.sessionNotes || "").slice(0,6000);
  if(Array.isArray(raw.history)){
    s.history = raw.history.slice(0,60).filter(function(h){ return h && isFinite(h.total); }).map(function(h){
      var dice = Array.isArray(h.dice) ? h.dice.slice(0,200).filter(function(d){
        return d && isFinite(d.sides) && isFinite(d.value);
      }).map(function(d){
        return { sides:+d.sides, value:+d.value, sign:d.sign<0?-1:1,
                 state:["tenuto","scartato"].indexOf(d.state)>=0 ? d.state : "" };
      }) : [];
      return { id: typeof h.id==="string"?h.id:uid(), time:+h.time||Date.now(),
               label:String(h.label||"").slice(0,120),
               name:String(h.name||"").slice(0,80),
               important: h.important === true,
               formula:String(h.formula||"").slice(0,60),
               detail:String(h.detail||"").slice(0,4000), total:+h.total,
               kind: h.kind === "iniziativa" ? "iniziativa" : "",
               nat: isFinite(h.nat)?+h.nat:null, dice:dice };
    });
  }
  return s;
}

/* [verbatim] parseCampaignText — index.html:17179 */
function parseCampaignText(text){
  var data;
  try{ data = JSON.parse(text); }
  catch(e){ throw new Error("Il file non è un JSON leggibile: non sembra una campagna di Braciere."); }
  if(!data || typeof data !== "object")
    throw new Error("Il file è vuoto o non contiene una campagna di Braciere.");
  if(data.kind === "personaggio" && data.character)
    return { kind:"personaggio", character:data.character };
  if(data.app === "braciere" && "formatVersion" in data){
    if(typeof data.formatVersion !== "number" || !isFinite(data.formatVersion))
      throw new Error("File .braciere danneggiato: versione del formato illeggibile.");
    if(data.formatVersion > 1)
      throw new Error("Questa campagna usa un formato più recente (versione " +
        data.formatVersion + "): aggiorna Braciere per aprirla.");
    if(!data.state || !Array.isArray(data.state.characters))
      throw new Error("File .braciere danneggiato: manca lo stato della campagna.");
    return { kind:"campagna", name:String(data.name || "Campagna"), state:data.state };
  }
  /* vecchio export del tavolo o stato grezzo */
  var raw = data.state && Array.isArray(data.state.characters) ? data.state
          : (Array.isArray(data.characters) ? data : null);
  if(raw) return { kind:"campagna",
                     name:String(raw.campaignName || "Campagna importata"), state:raw };
  throw new Error("File non riconosciuto: serve un file .braciere o un vecchio export di Braciere.");
}

module.exports = { configure: configure, profBonus: profBonus, statMod: statMod, defaultCharacters: defaultCharacters, defaultState: defaultState, numField: numField, sliceText: sliceText, capReached: capReached, sanitizeLook3d: sanitizeLook3d, sanitizeCharacter: sanitizeCharacter, sanitizeDrawing: sanitizeDrawing, sanitizeMap: sanitizeMap, sanitizeInitiative: sanitizeInitiative, presetMonsters: presetMonsters, sanitizeMonster: sanitizeMonster, sanitizeCreature: sanitizeCreature, sanitizeNpc: sanitizeNpc, sanitizeFog: sanitizeFog, sanitizeTemplates: sanitizeTemplates, sanitizePins: sanitizePins, sanitizeMapEntry: sanitizeMapEntry, sanitizeDiceCustom: sanitizeDiceCustom, sanitizeDiary: sanitizeDiary, sanitizeState: sanitizeState, parseCampaignText: parseCampaignText, v22SanitizeLight: v22SanitizeLight, v22SanitizeElev: v22SanitizeElev };

})(_reg["state.js"], _reg["state.js"].exports, _require);
_reg["combat.js"] = { exports: {} };
(function (module, exports, require) {
/* GENERATO da tools/extract.js — non modificare a mano.
   I blocchi marcati [verbatim] sono copiati carattere per carattere da
   dist/braciere.html; header/footer sono il confine del modulo. */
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

/* [verbatim] sortedInitiative — index.html:14986 */
function sortedInitiative(){
  var entries = (state.initiative && Array.isArray(state.initiative.entries))
    ? state.initiative.entries : [];
  return entries.slice().sort(function(a,b){
    return b.init - a.init ||
      String(a.name || "").localeCompare(String(b.name || ""), "it");
  });
}

/* [verbatim] removeInitiativeEntries — index.html:14997 */
function removeInitiativeEntries(pred){
  var order = sortedInitiative();
  var activeIdx = order.map(function(e){ return e.id; })
    .indexOf(state.initiative.activeId);
  var removedActive = activeIdx >= 0 && pred(order[activeIdx]);
  var successor = null, wrapped = false;
  if(removedActive){
    for(var i = activeIdx + 1; i < order.length; i++)
      if(!pred(order[i])){ successor = order[i]; break; }
    if(!successor)
      for(var j = 0; j < activeIdx; j++)
        if(!pred(order[j])){ successor = order[j]; wrapped = true; break; }
  }
  state.initiative.entries = state.initiative.entries.filter(function(e){
    return !pred(e);
  });
  if(removedActive){
    state.initiative.activeId = successor ? successor.id : null;
    if(successor && wrapped)
      state.initiative.round = Math.min(9999, (state.initiative.round || 1) + 1);
  }else if(!state.initiative.entries.some(function(e){
             return e.id === state.initiative.activeId; })){
    var rest = sortedInitiative();
    state.initiative.activeId = rest.length ? rest[0].id : null;
  }
}

/* [verbatim] upsertInitiative — index.html:15023 */
function upsertInitiative(c, total){
  var e = state.initiative.entries.filter(function(x){ return x.charId === c.id; })[0];
  if(e){ e.init = total; e.name = c.name; }
  else if(capReached(state.initiative.entries, CAPS.initiative, "ingressi in iniziativa")){
    return null;
  }else{
    e = { id:uid(), charId:c.id, name:c.name, init:total,
          hp:c.hp, hpMax:c.hpMax, ac:c.ac };
    state.initiative.entries.push(e);
  }
  if(!state.initiative.activeId) state.initiative.activeId = e.id;
  return e;
}

/* [verbatim] nextTurn — index.html:15182 */
function nextTurn(){
  var order = sortedInitiative();
  if(!order.length){
    showGlobalToast("Nessuno in iniziativa: tira per il gruppo o aggiungi un avversario prima di passare il turno.", true);
    return;
  }
  var idx = order.map(function(e){ return e.id; }).indexOf(state.initiative.activeId);
  var hadActive = idx >= 0;
  idx++;
  if(idx >= order.length){ idx = 0; state.initiative.round = Math.min(9999, (state.initiative.round || 1) + 1); }
  /* condizioni a scadenza: scalano a fine turno di chi le subisce
     (solo se un turno era davvero attivo) */
  var prev = hadActive ? order[(idx - 1 + order.length) % order.length] : null;
  if(prev && prev.condRounds){
    var prevEnt = prev.charId
      ? state.characters.filter(function(x){ return x.id === prev.charId; })[0]
      : prev.creatureId
        ? state.creatures.filter(function(x){ return x.id === prev.creatureId; })[0]
        : null;
    var expiredConds = [];
    Object.keys(prev.condRounds).forEach(function(cn){
      if(prev.condRounds[cn] > 0){
        prev.condRounds[cn]--;
        if(prev.condRounds[cn] <= 0){
          expiredConds.push(cn);
          delete prev.condRounds[cn];
          if(prevEnt && prevEnt.conditions)
            prevEnt.conditions = prevEnt.conditions.filter(function(x){
              return x !== cn;
            });
        }
      }
    });
    if(expiredConds.length){
      showGlobalToast("Condizione scaduta per " +
        (prevEnt ? prevEnt.name : prev.name) + ": " +
        expiredConds.join(", ") + ".");
      renderTokens();
    }
  }
  var e = order[idx];
  state.initiative.activeId = e.id;
  e.react = false; /* reazione ricaricata */
  if(e.legMax) e.leg = e.legMax; /* azioni leggendarie ricaricate */
  if(Array.isArray(state.effects) && state.effects.length){
    var expired = [];
    state.effects.forEach(function(ef){ ef.turns--; if(ef.turns <= 0) expired.push(ef.name); });
    state.effects = state.effects.filter(function(ef){ return ef.turns > 0; });
    if(expired.length)
      showGlobalToast("Effetto scaduto: " + expired.join(", ") + ".");
    if(typeof window.__braciereRenderEffects === "function")
      window.__braciereRenderEffects();
  }
  save(); renderInitiative();
  if(e.charId){
    var c = state.characters.filter(function(x){ return x.id === e.charId; })[0];
    if(c){ selectCharacter(c.id, false); centerOnToken(c); }
  }else if(e.creatureId){
    var cr = state.creatures.filter(function(x){ return x.id === e.creatureId; })[0];
    if(cr){
      if(typeof selectedTokenRef !== "undefined")
        selectedTokenRef = { kind:"creature", id:cr.id };
      renderTokens(); centerOnToken(cr);
    }
  }
}

/* [verbatim] applyHp — index.html:16972 */
function applyHp(kind, obj, delta){
  if(!isFinite(delta)) return;
  var hpBefore = numField(obj.hp, 0);
  obj.hp = clamp(hpBefore + delta, 0, obj.hpMax);
  var dealt = hpBefore - obj.hp;
  if(dealt > 0 && obj.conc){
    /* cockpit: TS concentrazione CD max(10, metà danno) */
    var dc = Math.max(10, Math.floor(dealt / 2));
    window.__bracierePendingConc = { kind:kind, id:obj.id, dc:dc };
    showGlobalToast(obj.name + " subisce " + dealt + " danni mentre si " +
      "concentra su «" + obj.conc + "»: TS su COS CD " + dc +
      " o perde la concentrazione. Pulsante nella barra pedina per tirare.");
  }
  if(obj.hp <= 0 && obj.conc){
    obj.conc = "";
    if(window.__bracierePendingConc &&
       window.__bracierePendingConc.id === obj.id)
      window.__bracierePendingConc = null;
  }
  if(kind === "creature"){
    state.initiative.entries.forEach(function(en){
      if(en.creatureId === obj.id){ en.hp = obj.hp; en.hpMax = obj.hpMax; }
    });
  }
  save(); renderTokens(); renderInitiative();
  if(kind === "char"){
    renderCharChips();
    if(obj.id === state.selectedId) updateDerived();
  }
  renderTokenQuick();
}

/* [verbatim] lastDamageRoll — index.html:17003 */
function lastDamageRoll(){
  var found = (state.history || []).filter(function(h){
    return h && h.kind !== "iniziativa" &&
      !/^iniziativa\b/i.test(String(h.label || ""));
  })[0];
  return found || null;
}

/* [verbatim] lastRollTotal — index.html:17010 */
function lastRollTotal(){
  var h = lastDamageRoll();
  return h ? h.total : null;
}

/* [verbatim] skillTotal — index.html:13860 */
function skillTotal(c, name){
  var sk = SKILLS.filter(function(s){ return s[0] === name; })[0];
  return statMod(c.stats[sk[1]]) + (c.skillProf[name] ? profBonus(c.level) : 0);
}

/* [verbatim] saveTotal — index.html:13864 */
function saveTotal(c, k){
  return statMod(c.stats[k]) + (c.saveProf[k] ? profBonus(c.level) : 0);
}

module.exports = { configure: configure, sortedInitiative: sortedInitiative, removeInitiativeEntries: removeInitiativeEntries, upsertInitiative: upsertInitiative, nextTurn: nextTurn, applyHp: applyHp, lastDamageRoll: lastDamageRoll, lastRollTotal: lastRollTotal, skillTotal: skillTotal, saveTotal: saveTotal };

})(_reg["combat.js"], _reg["combat.js"].exports, _require);
_reg["snapshot.js"] = { exports: {} };
(function (module, exports, require) {
/* GENERATO da tools/extract.js — non modificare a mano.
   I blocchi marcati [verbatim] sono copiati carattere per carattere da
   dist/braciere.html; header/footer sono il confine del modulo. */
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
var state = null;
function configure(deps) { if (deps && deps.state) state = deps.state; }

/* [verbatim] findEntity — index.html:16953 */
function findEntity(kind, id){
  var list = kind === "creature" ? state.creatures : state.characters;
  if(!Array.isArray(list)) return null;
  return list.filter(function(x){ return x && x.id === id; })[0] || null;
}

/* [verbatim] allEntities — index.html:16958 */
function allEntities(){
  var chars = Array.isArray(state.characters) ? state.characters : [];
  var creatures = Array.isArray(state.creatures) ? state.creatures : [];
  return chars.map(function(c){ return { kind:"char", obj:c }; })
    .concat(creatures.map(function(c){ return { kind:"creature", obj:c }; }));
}

/* [verbatim] pointInShape — index.html:17599 */
function pointInShape(p, shape){
  if(shape.type === "cells"){
    var cell = shape.cell || 25;
    var row = Math.floor(p.y / cell), col = Math.floor(p.x / cell);
    return (shape.runs || []).some(function(r){
      return r[0] === row && col >= r[1] && col <= r[2];
    });
  }
  if(shape.type === "rect")
    return p.x >= shape.x && p.x <= shape.x + shape.w &&
           p.y >= shape.y && p.y <= shape.y + shape.h;
  return Math.hypot(p.x - shape.x, p.y - shape.y) <= shape.r;
}

/* [verbatim] pointFogged — index.html:17612 */
function pointFogged(p, fog){
  fog = fog || state.fog;
  if(!fog || fog.mode !== "fog") return false;
  var fogged = true;
  (Array.isArray(fog.ops) ? fog.ops : []).forEach(function(op){
    if(op && op.shape && pointInShape(p, op.shape)) fogged = op.op === "hide";
  });
  return fogged;
}

/* [verbatim] buildPlayerSnapshot — index.html:18860 */
function buildPlayerSnapshot(){
  var map = state.map || {};
  var grid = state.grid || {};
  var initiativeState = state.initiative || {};
  var drawingObjects = (state.drawing && Array.isArray(state.drawing.objects))
    ? state.drawing.objects : [];
  var tokens = allEntities().filter(function(e){
    var tok = (e.obj && e.obj.token) || {};
    return e.obj && e.obj.visible !== false &&
      !pointFogged({ x:tok.x, y:tok.y }, state.fog);
  }).map(function(e){
    var o = e.obj, tok = o.token || {};
    return {
      /* 3.2: id anche delle creature VISIBILI (nascoste/sotto nebbia
         sono già escluse sopra): serve a indicare il bersaglio.
         È un id opaco, nessun dato segreto. */
      id: String(o.id || ""),
      name: String(o.name || ""), color: o.color,
      x: isFinite(tok.x) ? tok.x : 0, y: isFinite(tok.y) ? tok.y : 0,
      portrait: e.kind === "char" && o.portrait && DATA_IMG_RE.test(o.portrait) ? o.portrait : "",
      hpPct: e.kind === "char" && o.hpMax ? Math.round(clamp(o.hp / o.hpMax * 100, 0, 100)) : null,
      hpBand: e.kind === "char" ? null :
        (o.hp <= 0 ? "sconfitto" : o.hp / Math.max(1, o.hpMax) <= .3 ? "grave" :
         o.hp / Math.max(1, o.hpMax) <= .6 ? "ferito" : "sano"),
      conditions: Array.isArray(o.conditions) ? o.conditions.slice() : [],
      defeated: o.hp <= 0,
      /* aspetto 3D scelto dal DM (modello/arma/colori): solo pedine
         già visibili, campi sanificati, nessun segreto */
      look3d: sanitizeLook3d(o.look3d),
      rot: ((tok.rot || 0) % 360 + 360) % 360,
      scalePct: clamp(tok.scalePct || 100, 40, 300),
      isChar: e.kind === "char"
    };
  });
  var entityHiddenForPlayers = function(ent){
    if(!ent || ent.visible === false) return true;
    var tok = ent.token || {};
    return pointFogged({ x:tok.x, y:tok.y }, state.fog);
  };
  var initiative = sortedInitiative().filter(function(en){
    /* nascosta se QUALSIASI entità collegata è nascosta */
    if(en.charId && entityHiddenForPlayers(findEntity("char", en.charId)))
      return false;
    if(en.creatureId &&
       entityHiddenForPlayers(findEntity("creature", en.creatureId)))
      return false;
    if(en.charId || en.creatureId) return true;
    return en.visible !== false;
  }).map(function(en){
    var name = en.name;
    if(en.charId){ var c = findEntity("char", en.charId); if(c) name = c.name; }
    if(en.creatureId){ var cr = findEntity("creature", en.creatureId); if(cr) name = cr.name; }
    return { name:String(name || ""), init:en.init,
             active:en.id === initiativeState.activeId };
  });
  return {
    campaignName: state.campaignName || "Campagna",
    map: { type:map.type || "blank", seed:map.seed, name:map.name || "Mappa",
           image:map.image || "", w:map.w, h:map.h },
    drawing: { objects: drawingObjects.filter(function(o){
      if(!o || (o.type === "oggetto" && o.kind === "trappola") ||
         (o.type === "etichetta" && o.secret)) return false;
      if(!state.fog || state.fog.mode !== "fog") return true;
      /* sotto nebbia non viaggia: punti (etichette/oggetti/porte)
         col centro coperto; stanze solo se interamente coperte;
         muri/corridoi solo se tutti i punti sono coperti */
      if(o.type === "stanza")
        return ![[o.x,o.y],[o.x+o.w,o.y],[o.x,o.y+o.h],
                 [o.x+o.w,o.y+o.h],[o.x+o.w/2,o.y+o.h/2]]
          .every(function(p){ return pointFogged({x:p[0],y:p[1]}, state.fog); });
      if((o.type === "muro" || o.type === "corridoio") &&
         Array.isArray(o.points) && o.points.length)
        return !o.points.every(function(p){
          return pointFogged({ x:p[0], y:p[1] }, state.fog); });
      if(o.type === "porta"){
        /* porta sul confine: visibile se un lato è rivelato */
        var ang=(o.rot ? o.rot : (o.dir==="v"?90:0))*Math.PI/180;
        var nx=-Math.sin(ang), ny=Math.cos(ang), off=(o.size||50)*.38;
        return [[o.x,o.y],[o.x+nx*off,o.y+ny*off],
                [o.x-nx*off,o.y-ny*off]]
          .some(function(pt){
            return !pointFogged({x:pt[0],y:pt[1]}, state.fog);
          });
      }
      return !pointFogged({ x:o.x, y:o.y }, state.fog);
    }) },
    fog: deepClone(state.fog || { mode:"none", ops: [] }),
    templates: deepClone((Array.isArray(state.templates) ? state.templates : [])
      .filter(function(t){ return t && !pointFogged({ x:t.x, y:t.y }, state.fog); })),
    grid: { on:!!grid.on, size:grid.size || 50 },
    tokens: tokens,
    handouts: (Array.isArray(state.handouts) ? state.handouts : [])
      .filter(function(h){ return h.shared; })
      .map(function(h){ return { id:h.id, title:h.title, text:h.text,
                                 image:h.image || "" }; }),
    initiative: initiative,
    factions: (Array.isArray(state.factions) ? state.factions : [])
      .filter(function(f){ return f.shared; })
      .map(function(f){ return { name:f.name, goal:f.goal,
                                 clock:f.clock, max:f.max }; }),
    round: initiativeState.round || 1,
    history: (function(){
      /* nomi di creature nascoste o sotto nebbia: mai ai giocatori,
         nemmeno dentro etichetta/dettaglio di un tiro */
      var hiddenNames = [], visibleNames = {};
      (Array.isArray(state.creatures) ? state.creatures : []).forEach(function(cr){
        var tpl = (state.monsters || []).filter(function(m){
          return m.id === cr.monsterId;
        })[0];
        if(entityHiddenForPlayers(cr)){
          if(cr.name) hiddenNames.push(String(cr.name));
          /* nome del template solo se nessuna creatura VISIBILE lo porta:
             un Goblin in vista non diventa «Creatura nascosta» */
          if(tpl && tpl.name) hiddenNames.push("\u0001tpl:" + String(tpl.name));
        }else{
          if(cr.name) visibleNames[String(cr.name).toLowerCase()] = true;
          if(tpl && tpl.name) visibleNames[String(tpl.name).toLowerCase()] = true;
        }
      });
      (Array.isArray(state.characters) ? state.characters : []).forEach(function(c){
        if(entityHiddenForPlayers(c)){ if(c.name) hiddenNames.push(String(c.name)); }
        else if(c.name) visibleNames[String(c.name).toLowerCase()] = true;
      });
      /* NPC e schede mostro senza pedina visibile: un tiro dalla
         loro scheda non deve rivelarne il nome ai giocatori */
      (Array.isArray(state.npcs) ? state.npcs : []).forEach(function(n){
        var onMap = (state.creatures || []).some(function(cr){
          return cr.npcId === n.id && !entityHiddenForPlayers(cr); });
        if(!onMap && n.name) hiddenNames.push(String(n.name));
      });
      (Array.isArray(state.monsters) ? state.monsters : []).forEach(function(m){
        if(m.name && !visibleNames[String(m.name).toLowerCase()])
          hiddenNames.push(String(m.name));
      });
      var seenHidden = {};
      hiddenNames = hiddenNames.map(function(n){
        return n.indexOf("\u0001tpl:") === 0 ? n.slice(5) : n;
      }).filter(function(n){
        var k = n.toLowerCase();
        if(!n.trim() || seenHidden[k] || visibleNames[k]) return false;
        seenHidden[k] = true;
        return true;
      }).sort(function(a,b){ return b.length - a.length; });
      var escRe = function(t){
        return t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      };
      var anonymize = function(text){
        var out = String(text || "");
        hiddenNames.forEach(function(name){
          /* nome intero, senza distinzione di maiuscole */
          out = out.replace(new RegExp(
            "(^|[^A-Za-zÀ-ÿ0-9])" + escRe(name) +
            "(?=[^A-Za-zÀ-ÿ0-9]|$)", "gi"), "$1Creatura nascosta");
          var first = name.split(" ")[0];
          if(first && first !== name)
            out = out.replace(new RegExp(
              "(^|[^A-Za-zÀ-ÿ0-9])" + escRe(first) +
              "(?=[^A-Za-zÀ-ÿ0-9]|$)", "gi"), "$1Creatura nascosta");
        });
        return out;
      };
      return (Array.isArray(state.history) ? state.history : [])
        .slice(0, 6).map(function(h){
          h = h || {};
          return { total:h.total, label:anonymize(h.label),
                   name:anonymize(h.name || ""), important:!!h.important,
                   formula:h.formula, detail:anonymize(h.detail) };
        });
    })(),
    updatedAt: Date.now()
  };
}

/* [verbatim] snapshotFingerprint — index.html:19038 */
function snapshotFingerprint(snap){
  try{
    var light = {
      campaignName: snap.campaignName, round: snap.round,
      map: { type:snap.map.type, seed:snap.map.seed, name:snap.map.name,
             w:snap.map.w, h:snap.map.h,
             image: snap.map.image
               ? snap.map.image.length + ":" + snap.map.image.slice(-24) : "" },
      drawing: snap.drawing, fog: snap.fog, templates: snap.templates,
      grid: snap.grid, initiative: snap.initiative, history: snap.history,
      factions: snap.factions || [],
      handouts: (snap.handouts || []).map(function(h){
        return { id:h.id, title:h.title, text:h.text,
                 image: h.image ? h.image.length + ":" + h.image.slice(-24) : "" };
      }),
      tokens: snap.tokens.map(function(t){
        return { id:t.id || "", name:t.name, color:t.color, x:t.x, y:t.y, hpPct:t.hpPct, hpBand:t.hpBand,
                 conditions:t.conditions, defeated:t.defeated, isChar:t.isChar, rot:t.rot||0, scalePct:t.scalePct||100,
                 look3d:t.look3d || null,
                 portrait: t.portrait
                   ? t.portrait.length + ":" + t.portrait.slice(-24) : "" };
      })
    };
    return JSON.stringify(light);
  }catch(e){ return null; }
}

/* [verbatim] CODE_RE — index.html:57175 */
var CODE_RE = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{10}$/;

/* [verbatim] parseInvite — index.html:57176 */
function parseInvite(text){
  var raw = String(text == null ? "" : text).trim();
  if(!raw) return "";
  var m = raw.match(/join[=\/]([A-Za-z0-9-]{5,})/i);
  var cand = m ? m[1] : raw;
  cand = cand.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if(CODE_RE.test(cand)) return cand;
  /* link/codice incollato con altro testo attorno: cerca la sequenza */
  var all = raw.toUpperCase().replace(/[^A-Z0-9]/g, " ").split(/\s+/);
  for(var i = 0; i < all.length; i++)
    if(CODE_RE.test(all[i])) return all[i];
  var joined = raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
  for(var j = 0; j + 10 <= joined.length; j++){
    var slice = joined.slice(j, j + 10);
    if(CODE_RE.test(slice) && /join/i.test(raw)) return slice;
  }
  return "";
}

/* [verbatim] formatCode — index.html:57194 */
function formatCode(code){
  code = String(code || "");
  return code.length > 5 ? code.slice(0,5) + "-" + code.slice(5) : code;
}

/* [verbatim] permissionsOf — index.html:57198 */
function permissionsOf(snap){
  var p = (snap && ((snap.you && snap.you.permissions) ||
                    snap.permissions)) || {};
  return { move: p.move === true, dice: p.dice === true,
           target: p.target === true };
}

/* [verbatim] formulaFromPrep — index.html:57204 */
function formulaFromPrep(prep, mod){
  var parts = [], total = 0;
  [100,20,12,10,8,6,4].forEach(function(s){
    var n = Math.max(0, Math.min(20, (prep && prep[s]) | 0));
    if(n){ parts.push(n + "d" + s); total += n; }
  });
  if(!total) return "";
  var f = parts.join("+");
  mod = Math.max(-99, Math.min(99, mod | 0));
  if(mod > 0) f += "+" + mod; else if(mod < 0) f += String(mod);
  return f;
}

/* [verbatim] phaseOf — index.html:57216 */
function phaseOf(statusText, welcomed, connecting){
  if(welcomed) return 4;
  var m = /Fase\s*(\d)\s*\/\s*4/i.exec(String(statusText || ""));
  if(m) return Math.max(1, Math.min(4, +m[1]));
  return connecting ? 1 : 0;
}

/* [verbatim] num — index.html:57222 */
function num(v, d){ v = +v; return isFinite(v) ? v : (d || 0); }

/* [verbatim] str — index.html:57223 */
function str(v, n){ return String(v == null ? "" : v).slice(0, n || 200); }

/* [verbatim] dataImg — index.html:57224 */
function dataImg(v){
  return (typeof v === "string" &&
    /^data:image\/(png|jpe?g|gif|webp);base64,/i.test(v)) ? v : "";
}

/* [verbatim] cleanPoints — index.html:57228 */
function cleanPoints(points){
  if(!Array.isArray(points)) return [];
  return points.slice(0, 400).map(function(p){
    return [num(p && p[0]), num(p && p[1])];
  });
}

/* [verbatim] cleanDrawingObject — index.html:57234 */
function cleanDrawingObject(o){
  if(!o || typeof o !== "object") return null;
  if(o.secret) return null;
  if(o.type === "oggetto" && o.kind === "trappola") return null;
  var types = { stanza:1, corridoio:1, muro:1, porta:1, oggetto:1,
                etichetta:1 };
  if(!types[o.type]) return null;
  return { type:o.type, x:num(o.x), y:num(o.y), w:num(o.w), h:num(o.h),
    points:cleanPoints(o.points), dir:str(o.dir, 4), size:num(o.size),
    kind:str(o.kind, 40), text:str(o.text, 200), label:str(o.label, 200),
    name:str(o.name, 120),
    color:/^#[0-9a-f]{6}$/i.test(o.color || "") ? o.color : "",
    width:num(o.width), seed:num(o.seed) };
}

/* [verbatim] cleanFog — index.html:57248 */
function cleanFog(fog){
  if(!fog || fog.mode !== "fog" || !Array.isArray(fog.ops))
    return { mode:"none", ops:[] };
  return { mode:"fog", ops:fog.ops.slice(0, 600).map(function(op){
    var s = (op && op.shape) || {};
    var shape = { type:str(s.type, 20), x:num(s.x), y:num(s.y),
      w:num(s.w), h:num(s.h), r:num(s.r), cell:num(s.cell),
      runs:Array.isArray(s.runs) ? s.runs.slice(0, 400).map(function(r){
        return Array.isArray(r) ? r.slice(0, 4).map(function(v){
          return num(v); }) : [];
      }) : [] };
    return { op: op && op.op === "hide" ? "hide" : "reveal", shape:shape };
  }) };
}

/* [verbatim] cleanLook3d — index.html:57262 */
function cleanLook3d(raw){
  if(!raw || typeof raw !== "object") return undefined;
  var id=function(v){ return typeof v==="string" && /^[a-z0-9-]{1,40}$/.test(v) ? v : ""; };
  var col=function(v){ return /^#[0-9a-f]{6}$/i.test(v||"") ? String(v).toLowerCase() : ""; };
  var out={};
  ["model","item","weapon","offhand"].forEach(function(k){ var v=id(raw[k]); if(v) out[k]=v; });
  ["color","color2"].forEach(function(k){ var v=col(raw[k]); if(v) out[k]=v; });
  if(raw.colors && typeof raw.colors==="object"){
    var cols={};
    ["corpo","vesti","armatura","capelli","arma"].forEach(function(k){
      var v=col(raw.colors[k]); if(v) cols[k]=v;
    });
    if(Object.keys(cols).length) out.colors=cols;
  }
  return Object.keys(out).length ? out : undefined;
}

/* [verbatim] sanitizeSnapshot — index.html:57278 */
function sanitizeSnapshot(snap){
  if(!snap || typeof snap !== "object" || !snap.map ||
     typeof snap.map !== "object") return null;
  var map = snap.map;
  var you = null;
  if(snap.you && typeof snap.you === "object" && snap.you.charId){
    var sh = (snap.you.sheet && typeof snap.you.sheet === "object")
      ? snap.you.sheet : {};
    var stats = {};
    ["FOR","DES","COS","INT","SAG","CAR"].forEach(function(k){
      if(sh.stats && isFinite(+sh.stats[k])) stats[k] = +sh.stats[k];
    });
    you = { charId:str(snap.you.charId, 80), name:str(snap.you.name, 80),
      canMove: snap.you.canMove === true &&
               permissionsOf(snap).move,
      permissions: permissionsOf(snap),
      sheet:{ name:str(sh.name, 80), cls:str(sh.cls, 80),
        level:num(sh.level, 1), subclass:str(sh.subclass, 80),
        background:str(sh.background, 120), feat:str(sh.feat, 120),
        hp:num(sh.hp), hpMax:num(sh.hpMax), ac:num(sh.ac),
        speed:num(sh.speed), stats:stats,
        conditions:Array.isArray(sh.conditions)
          ? sh.conditions.slice(0, 20).map(function(c){ return str(c, 60); })
          : [],
        conc:str(sh.conc, 120), attackName:str(sh.attackName, 80),
        attackBonus:isFinite(+sh.attackBonus) ? +sh.attackBonus : 0,
        attackDamage:str(sh.attackDamage, 40), gold:num(sh.gold),
        inventory:Array.isArray(sh.inventory)
          ? sh.inventory.slice(0, 40).map(function(it){
              return { name:str(it && it.name, 80),
                       qty:num(it && it.qty, 1) }; }) : [],
        spells:Array.isArray(sh.spells)
          ? sh.spells.slice(0, 40).map(function(sp){
              return { name:str(sp && sp.name, 80),
                       level:sp && sp.level, formula:str(sp && sp.formula, 40) };
            }) : [],
        spellSlots:Array.isArray(sh.spellSlots)
          ? sh.spellSlots.slice(0, 12).map(function(sl){
              return { max:num(sl && sl.max), used:num(sl && sl.used) };
            }) : [] } };
  }
  return {
    campaignName:str(snap.campaignName, 120) || "Campagna",
    map:{ type:["image","sketch","blank"].indexOf(map.type) >= 0
            ? map.type : "blank",
      seed:num(map.seed), name:str(map.name, 120) || "Mappa",
      image:dataImg(map.image),
      imageOmittedNet: map.imageOmittedNet === true,
      imageOmitted: map.imageOmitted === true,
      w:Math.max(100, num(map.w, 1600)), h:Math.max(100, num(map.h, 1100)) },
    drawing:{ objects:(snap.drawing && Array.isArray(snap.drawing.objects)
        ? snap.drawing.objects : []).slice(0, 800)
        .map(cleanDrawingObject).filter(Boolean) },
    fog:cleanFog(snap.fog),
    templates:(Array.isArray(snap.templates) ? snap.templates : [])
      .slice(0, 60).map(function(t){
        return { type:str(t && t.type, 30), kind:str(t && t.kind, 30),
          x:num(t && t.x), y:num(t && t.y), r:num(t && t.r),
          w:num(t && t.w), h:num(t && t.h), angle:num(t && t.angle),
          dir:num(t && t.dir),
          color:/^#[0-9a-f]{6}$/i.test((t && t.color) || "")
            ? t.color : "" };
      }),
    grid:{ on:!!(snap.grid && snap.grid.on),
           size:Math.max(10, num(snap.grid && snap.grid.size, 50)) },
    tokens:(Array.isArray(snap.tokens) ? snap.tokens : [])
      .filter(function(t){ return t && t.visible !== false; })
      .slice(0, 200).map(function(t){
        return { id:str(t.id, 80), name:str(t.name, 80),
          color:/^#[0-9a-f]{6}$/i.test(t.color || "") ? t.color : "#888888",
          x:num(t.x), y:num(t.y), portrait:dataImg(t.portrait),
          hpPct:isFinite(+t.hpPct) && t.hpPct != null
            ? Math.max(0, Math.min(100, +t.hpPct)) : null,
          hpBand:["sano","ferito","grave","sconfitto"].indexOf(t.hpBand) >= 0
            ? t.hpBand : null,
          conditions:Array.isArray(t.conditions)
            ? t.conditions.slice(0, 20).map(function(c){
                return str(c, 60); }) : [],
          defeated:!!t.defeated, look3d:cleanLook3d(t.look3d),
          isChar:!!t.isChar };
      }),
    handouts:(Array.isArray(snap.handouts) ? snap.handouts : [])
      .slice(0, 40).map(function(h){
        return { id:str(h && h.id, 80), title:str(h && h.title, 160),
          text:str(h && h.text, 4000), image:dataImg(h && h.image) };
      }),
    initiative:(Array.isArray(snap.initiative) ? snap.initiative : [])
      .slice(0, 60).map(function(en){
        return { name:str(en && en.name, 80), init:num(en && en.init),
                 active:!!(en && en.active) };
      }),
    factions:(Array.isArray(snap.factions) ? snap.factions : [])
      .slice(0, 20).map(function(f){
        return { name:str(f && f.name, 120), goal:str(f && f.goal, 300),
          clock:num(f && f.clock), max:num(f && f.max) };
      }),
    round:Math.max(1, num(snap.round, 1)),
    history:(Array.isArray(snap.history) ? snap.history : [])
      .slice(0, 12).map(function(h){
        return { total:num(h && h.total), label:str(h && h.label, 160),
          name:str(h && h.name, 120), important:!!(h && h.important),
          formula:str(h && h.formula, 40), detail:str(h && h.detail, 300) };
      }),
    updatedAt:num(snap.updatedAt),
    permissions:permissionsOf(snap),
    you:you
  };
}

module.exports = { configure: configure, findEntity: findEntity, allEntities: allEntities, pointInShape: pointInShape, pointFogged: pointFogged, buildPlayerSnapshot: buildPlayerSnapshot, snapshotFingerprint: snapshotFingerprint, parseInvite: parseInvite, formatCode: formatCode, permissionsOf: permissionsOf, formulaFromPrep: formulaFromPrep, phaseOf: phaseOf, cleanDrawingObject: cleanDrawingObject, cleanFog: cleanFog, cleanLook3d: cleanLook3d, sanitizeSnapshot: sanitizeSnapshot };

})(_reg["snapshot.js"], _reg["snapshot.js"].exports, _require);
_reg["sync.js"] = { exports: {} };
(function (module, exports, require) {
/* GENERATO da tools/extract.js — non modificare a mano.
   I blocchi marcati [verbatim] sono copiati carattere per carattere da
   dist/braciere.html; header/footer sono il confine del modulo. */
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

/* [verbatim] SESSION_PROTO — index.html:19912 */
var SESSION_PROTO = BraciereSessionCore.PROTO;

/* [verbatim] SESSION_CODE_ALPHABET — index.html:19913 */
var SESSION_CODE_ALPHABET = BraciereSessionCore.CODE_ALPHABET;

/* [verbatim] SESSION_MAX_PLAYERS — index.html:19914 */
var SESSION_MAX_PLAYERS = 12;

/* [verbatim] sessionFormatCode — index.html:19927 */
function sessionFormatCode(code){
  return BraciereSessionCore.formatCode(code);
}

/* [verbatim] sessionNormalizeCode — index.html:19930 */
function sessionNormalizeCode(text){
  return BraciereSessionCore.normalizeCode(text);
}

/* [verbatim] sessionCodeValid — index.html:19933 */
function sessionCodeValid(code){
  return BraciereSessionCore.codeValid(code);
}

/* [verbatim] sessionPeerId — index.html:19944 */
function sessionPeerId(code){
  return BraciereSessionCore.peerId(code);
}

/* [verbatim] sessionNetSnapshot — index.html:22263 */
function sessionNetSnapshot(player, snap){
  var net = snap;
  var image = snap.map && snap.map.image ? snap.map.image : "";
  var imageKey = image ? image.length + ":" + image.slice(-32) : "";
  var omitImage = image && player.lastImageKey === imageKey;
  var approx = 0;
  try{ approx = JSON.stringify(snap).length; }catch(e){ approx = 0; }
  if(omitImage || approx > 600000){
    net = deepClone(snap);
    if(omitImage){
      net.map.image = "";
      net.map.imageOmittedNet = true;
    }
    /* rete mobile: ritratti e immagini handout sono la prima cosa
       a saltare quando il pacchetto pesa, il gioco resta uguale */
    if(approx > 600000)
      net.tokens.forEach(function(t){ t.portrait = ""; });
    if(approx > 1500000 && Array.isArray(net.handouts))
      net.handouts.forEach(function(h){ h.image = ""; });
  }
  /* la chiave si registra solo a invio riuscito (sessionSend):
     se lo snapshot viene scartato per backpressure, al flush
     l'immagine nuova deve viaggiare, non risultare già ricevuta */
  player._pendingImageKey = image ? imageKey : "";
  return net;
}

/* [verbatim] sessionPersonalize — index.html:22292 */
function sessionPersonalize(player, snap){
  var out = snap;
  var c = player.charId ? (state.characters || []).filter(function(x){
    return x.id === player.charId; })[0] : null;
  var you = c ? {
    charId: c.id, name: c.name,
    canMove: !dmSession.moveLock && !player.locked,
    sheet: {
      name: c.name, cls: c.cls || "", level: c.level || 1,
      subclass: c.subclass || "", background: c.background || "",
      feat: c.feat || "",
      hp: c.hp, hpMax: c.hpMax, ac: c.ac, speed: c.speed,
      stats: c.stats || {}, conditions: (c.conditions || []).slice(),
      conc: c.conc || "",
      attackName: (c.attack || {}).name || "",
      attackBonus: (c.attack || {}).bonus,
      attackDamage: (c.attack || {}).damage || "",
      gold: c.gold || 0,
      inventory: (c.inventory || []).slice(0, 40),
      spells: (c.spells || []).filter(function(sp){ return sp.prepared; })
        .slice(0, 40).map(function(sp){
          return { name: sp.name, level: sp.level, formula: sp.formula };
        }),
      spellSlots: (c.spellSlots || []).map(function(sl){
        return { max: sl.max, used: sl.used };
      })
    }
  } : null;
  out = deepClone(snap);
  out.you = you;
  return out;
}

/* [verbatim] sessionSendSnapshotTo — index.html:22342 */
function sessionSendSnapshotTo(player){
  var snap = dmSession.lastSnap;
  if(!snap){
    try{ snap = buildPlayerSnapshot(); }catch(e){ return; }
    dmSession.lastSnap = snap;
    dmSession.lastFp = snapshotFingerprint(snap);
  }
  dmSession.seq++;
  sessionSend(player, { v: SESSION_PROTO, t: "snapshot",
    seq: dmSession.seq, snap: sessionNetSnapshot(player, sessionPersonalize(player, snap)) });
}

/* [verbatim] sessionHandleRoll — index.html:22354 */
function sessionHandleRoll(player, msg){
  var now = Date.now();
  var reject = function(text){
    sessionSend(player, { v: SESSION_PROTO, t: "roll-ack",
      ok: false, msg: text });
  };
  if(now - player.lastRollAt < 2000){
    reject("Un attimo: un tiro ogni due secondi.");
    return;
  }
  var formula = typeof msg.formula === "string"
    ? msg.formula.trim().slice(0, 40) : "";
  /* nome del tiro del giocatore: validato dal DM (pulito, max 80,
     niente caratteri di controllo o markup) */
  var rollName = cleanRollName(msg.name);
  var terms = parseFormula(formula);
  if(!terms){
    reject("Formula non valida. Esempi: 1d20+5, 2d6+3, 4d6kh3.");
    return;
  }
  var dice = 0, bad = false;
  terms.forEach(function(t){
    if(t.sides){
      dice += t.n;
      if(t.sides > 100) bad = true;
    }else if(Math.abs(t.flat) > 999) bad = true;
  });
  if(bad || dice < 1 || dice > 20){
    reject("Tiro troppo grande: al massimo 20 dadi, fino a d100.");
    return;
  }
  player.lastRollAt = now;
  /* vantaggio/svantaggio del DM non si applica ai tiri dei giocatori */
  var savedAdv = state.adv;
  var built = null;
  try{
    state.adv = "normale";
    var plan = planRoll(formula,
      player.name + " — " + (rollName || formula));
    if(plan){
      var values = plan.logical.map(function(d){ return rollDie(d.sides); });
      built = entryFromValues(plan, values);
    }
  }catch(e){ built = null; }
  state.adv = savedAdv;
  if(!built){ reject("Formula non valida."); return; }
  built.entry.name = rollName;
  built.entry.important = false;
  state.history.unshift(built.entry);
  state.history = state.history.slice(0, 60);
  save();
  if(typeof renderHistory === "function") renderHistory();
  var lr = $("#lastRoll");
  if(lr){
    lr.hidden = false;
    $("#lastRollN").textContent = built.entry.total;
    $("#lastRollL").textContent = rollName || built.entry.label;
  }
  showGlobalToast("Tiro di " + player.name +
    (rollName ? " «" + rollName + "»" : "") + ": " + built.entry.total +
    " (" + built.entry.formula + " · " + built.entry.detail + ")");
  sessionSend(player, { v: SESSION_PROTO, t: "roll-ack", ok: true,
    total: built.entry.total, formula: built.entry.formula,
    name: rollName });
  /* save() pubblica lo snapshot: il tiro compare a tutti */
  dmSession.lastFp = null;
  publishPlayerSnapshot(true);
}

/* [verbatim] sessionHandleMove — index.html:22425 */
function sessionHandleMove(player, data){
  var now = Date.now();
  /* il rilascio finale non si perde mai per il rate limit */
  if(!data.final && now - (player.lastMoveAt || 0) < 70) return;
  player.lastMoveAt = now;
  var reject = function(text){
    sessionSend(player, { v: SESSION_PROTO, t: "move-ack",
      ok: false, msg: text });
  };
  if(dmSession.moveLock || player.locked){
    reject("Il DM ha bloccato il movimento delle pedine.");
    return;
  }
  var c = player.charId ? (state.characters || []).filter(function(x){
    return x.id === player.charId; })[0] : null;
  if(!c || !c.token){
    reject("Nessun personaggio assegnato: chiedi al DM di assegnartelo.");
    return;
  }
  var x = +data.x, y = +data.y;
  if(!isFinite(x) || !isFinite(y)) return;
  var map = state.map || {};
  var w = map.w || WORLD.w, h = map.h || WORLD.h;
  x = clamp(x, 24, Math.max(24, w - 24));
  y = clamp(y, 24, Math.max(24, h - 24));
  /* 2.1.0: ancora all'inizio della mossa. Prima il limite si
     misurava dalla posizione già aggiornata dalle mosse intermedie
     (distanza ~0): aggirabile a piccoli passi. */
  if(!player.moveAnchor || player.moveAnchor.charId !== c.id ||
     now - player.moveAnchor.at > 15000)
    player.moveAnchor = { charId: c.id, x: c.token.x, y: c.token.y, at: now };
  if(dmSession.moveLimit > 0){
    var gs = (state.grid && state.grid.size) || 50;
    var maxDist = dmSession.moveLimit * gs;
    var dist = Math.hypot(x - player.moveAnchor.x, y - player.moveAnchor.y);
    if(dist > maxDist + .01){
      if(data.final){
        c.token.x = player.moveAnchor.x; c.token.y = player.moveAnchor.y;
        player.moveAnchor = null;
        reject("Troppo lontano: al massimo " + dmSession.moveLimit +
          " quadretti per mossa. Pedina riportata al punto di partenza.");
        if(typeof positionTokens === "function") positionTokens();
        dmSession.lastFp = null;
        publishPlayerSnapshot(true);
        return;
      }
      /* intermedio oltre il limite: fermala sul cerchio massimo */
      var k = maxDist / dist;
      x = player.moveAnchor.x + (x - player.moveAnchor.x) * k;
      y = player.moveAnchor.y + (y - player.moveAnchor.y) * k;
    }
  }
  c.token.x = x; c.token.y = y;
  /* il DM vede la pedina muoversi anche prima del rilascio */
  if(typeof positionTokens === "function") positionTokens();
  if(data.final){
    player.moveAnchor = null;
    save();
    if(typeof renderTokens === "function") renderTokens();
    sessionSend(player, { v: SESSION_PROTO, t: "move-ack", ok: true });
  }
  dmSession.lastFp = null;
  publishPlayerSnapshot(!!data.final);
}

/* [verbatim] sessionHandlePlayerData — index.html:22489 */
function sessionHandlePlayerData(player, data){
  var now = Date.now();
  /* limiti dimensione/frequenza: un giocatore ostile o guasto non deve
     poter sommergere il tavolo del DM */
  var size = 0;
  try{ size = JSON.stringify(data).length; }catch(e){ return; }
  if(!data || typeof data !== "object" || size > 4096) return;
  player.msgTimes = player.msgTimes.filter(function(t){ return now - t < 10000; });
  if(player.msgTimes.length >= 40){
    sessionSend(player, { v: SESSION_PROTO, t: "reject",
      reason: "troppi-messaggi" });
    try{ player.conn.close(); }catch(e){}
    return;
  }
  player.msgTimes.push(now);
  player.lastSeen = now;
  if(data.v !== SESSION_PROTO || typeof data.t !== "string") return;
  if(!player.hello){
    if(data.t !== "hello") return;
    var code = sessionNormalizeCode(data.code);
    var clientId = typeof data.clientId === "string"
      ? data.clientId.slice(0, 64) : "";
    if(code !== dmSession.code || !clientId){
      sessionSend(player, { v: SESSION_PROTO, t: "reject",
        reason: "codice" });
      setTimeout(function(){ try{ player.conn.close(); }catch(e){} }, 300);
      return;
    }
    if(dmSession.blocked[clientId]){
      sessionSend(player, { v: SESSION_PROTO, t: "kicked" });
      setTimeout(function(){ try{ player.conn.close(); }catch(e){} }, 300);
      return;
    }
    /* riconnessione dello stesso dispositivo: sostituisce la vecchia */
    Object.keys(dmSession.players).forEach(function(k){
      var other = dmSession.players[k];
      if(other !== player && other.clientId === clientId){
        if(typeof v22CharPickCarryOver === "function")
          v22CharPickCarryOver(other, player);
        try{ other.conn.close(); }catch(e){}
        delete dmSession.players[k];
      }
    });
    if(sessionPlayerList().length >= SESSION_MAX_PLAYERS){
      sessionSend(player, { v: SESSION_PROTO, t: "reject",
        reason: "pieno" });
      setTimeout(function(){ try{ player.conn.close(); }catch(e){} }, 300);
      return;
    }
    player.hello = true;
    if(player.helloTimer){ clearTimeout(player.helloTimer); player.helloTimer = null; }
    sessionDiagLog("DM", "Hello ricevuto: giocatore «" +
      (sliceText(String(data.name || "").trim(), 40) || "Giocatore") +
      "» ammesso, invio benvenuto + snapshot.");
    player.clientId = clientId;
    player.name = sliceText(String(data.name || "").trim(), 40) || "Giocatore";
    player.since = now;
    sessionSend(player, { v: SESSION_PROTO, t: "welcome",
      campaign: state.campaignName || "Campagna" });
    sessionSendSnapshotTo(player);
    if(typeof v22CharPickDmSendList === "function")
      v22CharPickDmSendList(player, true);
    /* un personaggio si è liberato/occupato: riallinea le vetrine */
    if(typeof v22CharPickDmBroadcastLists === "function")
      v22CharPickDmBroadcastLists();
    renderDmSession();
    showGlobalToast(player.name + " si è collegato alla sessione giocatori.");
    return;
  }
  if(data.t === "ping"){
    sessionSend(player, { v: SESSION_PROTO, t: "pong", ts: data.ts });
  }else if(data.t === "roll"){
    sessionHandleRoll(player, data);
  }else if(data.t === "move"){
    sessionHandleMove(player, data);
  }else if(data.t === "map-ping" && typeof v22DmHandleMapPing === "function"){
    v22DmHandleMapPing(player, data);
  }else if((data.t === "char-pick" || data.t === "char-pick-cancel") &&
           typeof v22CharPickDmHandle === "function"){
    v22CharPickDmHandle(player, data);
  }
  /* qualsiasi altro messaggio viene ignorato: sola lettura */
}

/* [verbatim] V22_ICE_MODE_NAMES — index.html:20243 */
var V22_ICE_MODE_NAMES = ["normale", "relay forzato", "predefinita PeerJS"];

/* [verbatim] V22_MODE_SEQUENCE — index.html:20248 */
var V22_MODE_SEQUENCE = [0, 1, 2, 1, 2, 1, 2, 1, 2];

/* [verbatim] V22_MAX_ATTEMPTS — index.html:20249 */
var V22_MAX_ATTEMPTS = { DM: 6, giocatore: 9 };

/* [verbatim] V22_PING_RATE_MS — index.html:20250 */
var V22_PING_RATE_MS = 2000;

/* [verbatim] V22_PING_TTL_MS — index.html:20252 */
var V22_PING_TTL_MS = 3000;

/* [verbatim] V22_PING_MAX_ACTIVE — index.html:20253 */
var V22_PING_MAX_ACTIVE = 12;

/* [verbatim] V22_PING_MAX_MAP — index.html:20254 */
var V22_PING_MAX_MAP = 30000;

/* [verbatim] V22_FATAL_ERRORS — index.html:20598 */
var V22_FATAL_ERRORS = { codice: 1, pieno: 1, kicked: 1,
                         "browser-incompatible": 1, "codice-non-valido": 1 };

/* [verbatim] v22Now — index.html:20279 */
function v22Now(opts) {
  return (opts && typeof opts.now === "number") ? opts.now : Date.now();
}

/* [verbatim] v22BackoffMs — index.html:20587 */
function v22BackoffMs(retryNumber, rand) {
  var n = Math.max(1, Math.floor(retryNumber) || 1);
  var base = Math.min(30000, 1500 * Math.pow(2, n - 1));
  var r = (typeof rand === "function") ? rand() : Math.random();
  r = Math.min(1, Math.max(0, +r || 0));
  return Math.round(base + r * Math.min(1000, base * 0.25));
}

/* [verbatim] v22ModeForAttempt — index.html:20594 */
function v22ModeForAttempt(attempt) {
  var i = Math.max(1, Math.floor(attempt) || 1) - 1;
  return V22_MODE_SEQUENCE[Math.min(i, V22_MODE_SEQUENCE.length - 1)];
}

/* [verbatim] v22RetryPlan — index.html:20610 */
function v22RetryPlan(opts) {
  opts = opts || {};
  var side = (opts.side === "DM") ? "DM" : "giocatore";
  var failed = Math.max(1, Math.floor(opts.failedAttempt) || 1);
  var type = String(opts.errorType || "");
  var max = V22_MAX_ATTEMPTS[side];
  if (V22_FATAL_ERRORS[type])
    return { shouldRetry: false, exhausted: false, fatal: true,
      nextAttempt: failed, mode: v22ModeForAttempt(failed), delayMs: 0,
      message: type === "codice"
        ? "Codice rifiutato dal DM: controllalo e riprova a mano."
        : type === "pieno" ? "Sessione piena: chiedi al DM."
        : type === "kicked" ? "Sei stato espulso dal DM."
        : "Collegamento non possibile su questo dispositivo/browser." };
  if (type === "unavailable-id" && side === "DM") {
    if (failed >= 4)
      return { shouldRetry: false, exhausted: true, fatal: false,
        nextAttempt: failed, mode: v22ModeForAttempt(failed), delayMs: 0,
        message: "Questo codice è ancora occupato da una sessione " +
          "precedente: rigenera il codice e riprova." };
    var waitId = Math.min(12000, 4000 * failed);
    return { shouldRetry: true, exhausted: false, fatal: false,
      nextAttempt: failed + 1, mode: v22ModeForAttempt(failed),
      delayMs: waitId,
      message: "Codice ancora occupato: riprovo tra " +
        Math.round(waitId / 1000) + " secondi (tentativo " +
        (failed + 1) + " di 4)…" };
  }
  if (!opts.welcomedOnce && failed >= max)
    return { shouldRetry: false, exhausted: true, fatal: false,
      nextAttempt: failed, mode: v22ModeForAttempt(failed), delayMs: 0,
      message: (side === "DM"
        ? "Sessione non avviata dopo " + max + " tentativi: serve internet " +
          "e il servizio di incontro deve rispondere. "
        : "Collegamento non riuscito dopo " + max + " tentativi " +
          "(diretta, relay forzato e predefinita PeerJS). ") +
        "Controlla connessione e codice, poi riprova. Se persiste, " +
        "apri «Diagnostica collegamento», premi «Copia diagnostica» " +
        "e manda il testo a chi ti aiuta." };
  var nextAttempt = failed + 1;
  var mode = v22ModeForAttempt(nextAttempt);
  var delay = (opts.phase === "ice" && failed === 1 && !opts.welcomedOnce)
    ? 800 : v22BackoffMs(failed, opts.rand);
  var secs = Math.max(1, Math.round(delay / 1000));
  return { shouldRetry: true, exhausted: false, fatal: false,
    nextAttempt: nextAttempt, mode: mode, delayMs: delay,
    message: "Riprovo tra " + secs + (secs === 1 ? " secondo" : " secondi") +
      " con strategia «" + V22_ICE_MODE_NAMES[mode] + "»" +
      (opts.welcomedOnce ? " (riconnessione)."
        : " (tentativo " + nextAttempt + " di " + max + ").") };
}

/* [verbatim] v22PingCleanName — index.html:20670 */
function v22PingCleanName(name) {
  return String(name == null ? "" : name)
    .replace(/[\u0000-\u001f\u007f<>]/g, " ")
    .replace(/\s+/g, " ").trim().slice(0, 40) || "Giocatore";
}

/* [verbatim] v22PingCleanColor — index.html:20675 */
function v22PingCleanColor(color, fallback) {
  return /^#[0-9a-f]{6}$/i.test(String(color || ""))
    ? String(color).toLowerCase() : (fallback || "#b44d18");
}

/* [verbatim] v22PingValidate — index.html:20685 */
function v22PingValidate(msg, ctx) {
  ctx = ctx || {};
  var now = v22Now(ctx);
  var reject = function (code, text) {
    return { ok: false, code: code, message: text };
  };
  if (!msg || typeof msg !== "object" || msg.t !== "map-ping")
    return reject("tipo", "Segnale non valido.");
  if (!ctx.hello)
    return reject("non-ammesso",
      "Non sei ancora dentro la sessione: segnale non inviato.");
  if (typeof msg.x !== "number" || typeof msg.y !== "number" ||
      !isFinite(msg.x) || !isFinite(msg.y))
    return reject("coordinate", "Punto non valido sulla mappa.");
  var w = +ctx.mapW, h = +ctx.mapH;
  if (!isFinite(w) || !isFinite(h) || w <= 0 || h <= 0 ||
      w > V22_PING_MAX_MAP || h > V22_PING_MAX_MAP)
    return reject("mappa", "Mappa non pronta: segnale non inviato.");
  if (msg.x < 0 || msg.y < 0 || msg.x > w || msg.y > h)
    return reject("fuori-mappa", "Quel punto è fuori dalla mappa.");
  var last = +ctx.lastPingAt || 0;
  if (last && now - last < V22_PING_RATE_MS)
    return reject("troppo-frequente",
      "Un segnale ogni due secondi: aspetta un attimo.");
  return { ok: true, code: "ok", x: Math.round(msg.x), y: Math.round(msg.y),
           fogged: !!ctx.fogged, broadcast: !ctx.fogged, at: now,
           message: ctx.fogged
             ? "Segnale visto solo dal DM: quel punto è sotto la nebbia."
             : "Segnale mostrato a tutti sulla mappa." };
}

/* [verbatim] v22PingValidateIncoming — index.html:20717 */
function v22PingValidateIncoming(msg, ctx) {
  ctx = ctx || {};
  if (!msg || typeof msg !== "object" || msg.t !== "map-ping")
    return { ok: false, code: "tipo" };
  if (typeof msg.x !== "number" || typeof msg.y !== "number" ||
      !isFinite(msg.x) || !isFinite(msg.y))
    return { ok: false, code: "coordinate" };
  var w = +ctx.mapW, h = +ctx.mapH;
  if (isFinite(w) && w > 0 && (msg.x < 0 || msg.x > w))
    return { ok: false, code: "fuori-mappa" };
  if (isFinite(h) && h > 0 && (msg.y < 0 || msg.y > h))
    return { ok: false, code: "fuori-mappa" };
  return { ok: true, code: "ok",
    ping: { id: String(msg.id || "").slice(0, 40),
            x: Math.round(msg.x), y: Math.round(msg.y),
            from: v22PingCleanName(msg.from),
            role: msg.role === "dm" ? "dm" : "giocatore",
            color: v22PingCleanColor(msg.color,
                     msg.role === "dm" ? "#b44d18" : "#4d7c3a"),
            at: v22Now(ctx) } };
}

/* [verbatim] v22PingStoreNew — index.html:20740 */
function v22PingStoreNew() { return { items: [] }; }

/* [verbatim] v22PingStoreAdd — index.html:20741 */
function v22PingStoreAdd(store, ping, now) {
  if (!store || !ping) return null;
  now = (typeof now === "number" ? now : Date.now());
  var item = { id: String(ping.id || ("p" + now + "-" +
                 Math.random().toString(36).slice(2, 8))).slice(0, 40),
               x: +ping.x, y: +ping.y,
               from: v22PingCleanName(ping.from),
               role: ping.role === "dm" ? "dm" : "giocatore",
               color: v22PingCleanColor(ping.color,
                        ping.role === "dm" ? "#b44d18" : "#4d7c3a"),
               at: now, until: now + V22_PING_TTL_MS };
  if (!isFinite(item.x) || !isFinite(item.y)) return null;
  store.items = store.items.filter(function (p) {
    return p.id !== item.id && p.until > now;
  });
  store.items.push(item);
  while (store.items.length > V22_PING_MAX_ACTIVE) store.items.shift();
  return item;
}

/* [verbatim] v22PingStorePrune — index.html:20760 */
function v22PingStorePrune(store, now) {
  if (!store) return [];
  now = (typeof now === "number" ? now : Date.now());
  store.items = store.items.filter(function (p) { return p.until > now; });
  return store.items.slice();
}

/* [verbatim] v22PingThrottleNew — index.html:20768 */
function v22PingThrottleNew(rateMs) {
  return { rateMs: rateMs || V22_PING_RATE_MS, lastAt: 0 };
}

/* [verbatim] v22PingThrottleTry — index.html:20771 */
function v22PingThrottleTry(throttle, now) {
  now = (typeof now === "number" ? now : Date.now());
  if (throttle.lastAt && now - throttle.lastAt < throttle.rateMs)
    return { ok: false, waitMs: throttle.rateMs - (now - throttle.lastAt) };
  throttle.lastAt = now;
  return { ok: true, waitMs: 0 };
}

module.exports = { configure: configure, SESSION_PROTO: SESSION_PROTO, SESSION_CODE_ALPHABET: SESSION_CODE_ALPHABET, SESSION_MAX_PLAYERS: SESSION_MAX_PLAYERS, sessionFormatCode: sessionFormatCode, sessionNormalizeCode: sessionNormalizeCode, sessionCodeValid: sessionCodeValid, sessionPeerId: sessionPeerId, sessionNetSnapshot: sessionNetSnapshot, sessionPersonalize: sessionPersonalize, sessionSendSnapshotTo: sessionSendSnapshotTo, sessionHandleRoll: sessionHandleRoll, sessionHandleMove: sessionHandleMove, sessionHandlePlayerData: sessionHandlePlayerData, v22BackoffMs: v22BackoffMs, v22ModeForAttempt: v22ModeForAttempt, v22RetryPlan: v22RetryPlan, v22PingCleanName: v22PingCleanName, v22PingCleanColor: v22PingCleanColor, v22PingValidate: v22PingValidate, v22PingValidateIncoming: v22PingValidateIncoming, v22PingStoreNew: v22PingStoreNew, v22PingStoreAdd: v22PingStoreAdd, v22PingStorePrune: v22PingStorePrune, v22PingThrottleNew: v22PingThrottleNew, v22PingThrottleTry: v22PingThrottleTry };

})(_reg["sync.js"], _reg["sync.js"].exports, _require);
global.BraciereModules = { "core": _reg["core.js"].exports, "dice": _reg["dice.js"].exports, "state": _reg["state.js"].exports, "combat": _reg["combat.js"].exports, "snapshot": _reg["snapshot.js"].exports, "sync": _reg["sync.js"].exports };
if (typeof module !== "undefined" && module.exports) module.exports = global.BraciereModules;
})(typeof window !== "undefined" ? window : globalThis);
