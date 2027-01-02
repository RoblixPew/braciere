/* GENERATO da tools/extract.js — non modificare a mano.
   I blocchi marcati [verbatim] sono copiati carattere per carattere da
   dist/braciere.html; header/footer sono il confine del modulo. */
"use strict";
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

/* [verbatim] SESSION_PROTO — index.html:24910 */
var SESSION_PROTO = BraciereSessionCore.PROTO;

/* [verbatim] SESSION_CODE_ALPHABET — index.html:24911 */
var SESSION_CODE_ALPHABET = BraciereSessionCore.CODE_ALPHABET;

/* [verbatim] SESSION_MAX_PLAYERS — index.html:24912 */
var SESSION_MAX_PLAYERS = 12;

/* [verbatim] sessionFormatCode — index.html:24925 */
function sessionFormatCode(code){
  return BraciereSessionCore.formatCode(code);
}

/* [verbatim] sessionNormalizeCode — index.html:24928 */
function sessionNormalizeCode(text){
  return BraciereSessionCore.normalizeCode(text);
}

/* [verbatim] sessionCodeValid — index.html:24931 */
function sessionCodeValid(code){
  return BraciereSessionCore.codeValid(code);
}

/* [verbatim] sessionPeerId — index.html:24942 */
function sessionPeerId(code){
  return BraciereSessionCore.peerId(code);
}

/* [verbatim] sessionNetSnapshot — index.html:27565 */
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

/* [verbatim] sessionPersonalize — index.html:27594 */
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
  /* Condizioni con effetto vero sulla vista (accecato, pietrificato,
     svenuto: specchio core Rust vede=false): lo snapshot di QUESTO
     giocatore si oscura alla fonte — niente disegno, sagome, altre
     pedine o immagine mappa sul filo; resta la sua pedina (sa dove
     è), la scheda e l'iniziativa (sente il tavolo). Gli altri
     giocatori non sono toccati. */
  var coreVista = typeof BraciereSessionCore !== "undefined"
    ? BraciereSessionCore : null;
  if(c && coreVista && coreVista.vistaOscurataGiocatori &&
     coreVista.vistaOscurataGiocatori(out)){
    out.fog = { mode:"fog", ops:[] };
    out.drawing = { objects:[] };
    out.templates = [];
    out.tokens = (out.tokens || []).filter(function(t){
      return t.id === c.id;
    });
    if(out.map) out.map.image = "";
    delete out.scene;
  }
  return out;
}

/* [verbatim] sessionSendSnapshotTo — index.html:27663 */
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

/* [verbatim] sessionHandleRoll — index.html:27675 */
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

/* [verbatim] sessionHandleMove — index.html:27746 */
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
        if(typeof setTokenPos43 === "function")
          setTokenPos43(c, player.moveAnchor.x, player.moveAnchor.y, false);
        else { c.token.x = player.moveAnchor.x; c.token.y = player.moveAnchor.y; }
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
  if(typeof setTokenPos43 === "function") setTokenPos43(c, x, y, false);
  else { c.token.x = x; c.token.y = y; }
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

/* [verbatim] sessionHandlePlayerData — index.html:27813 */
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
  if(data.v !== SESSION_PROTO || typeof data.t !== "string"){
    /* Blocco net (flag netV5, spento di default): un messaggio v5
     * ({tipo:…}) va al motore Rust sincrono; tutto il resto resta
     * percorso legacy 4.3 invariato. UI identica. */
    if(typeof window !== "undefined" && window.BraciereBridge &&
       BraciereBridge.net)
      BraciereBridge.net.gestisciDm(
        dmSession, player, data, sessionSend, state);
    return;
  }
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
    sessionDiagLog("DM",
      "Hello ricevuto: giocatore ammesso, invio benvenuto + snapshot.");
    if(typeof sessionDiagMark === "function")
      sessionDiagMark("DM", "hello", "ok",
        "Giocatore ammesso: benvenuto + snapshot inviati.");
    dmSession.iceFailures = 0;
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

/* [verbatim] V22_ICE_MODE_NAMES — index.html:25266 */
var V22_ICE_MODE_NAMES = (typeof BraciereSessionCore!=="undefined" && BraciereSessionCore.ICE_MODE_NAMES) || ["diretta", "diretta (nuova raccolta)", "diretta (STUN singolo)"];

/* [verbatim] V22_MODE_SEQUENCE — index.html:25270 */
var V22_MODE_SEQUENCE = [0, 1, 2, 1, 0, 1, 2, 1, 0];

/* [verbatim] V22_MAX_ATTEMPTS — index.html:25271 */
var V22_MAX_ATTEMPTS = { DM: 6, giocatore: 9 };

/* [verbatim] V22_PING_RATE_MS — index.html:25272 */
var V22_PING_RATE_MS = 2000;

/* [verbatim] V22_PING_TTL_MS — index.html:25274 */
var V22_PING_TTL_MS = 3000;

/* [verbatim] V22_PING_MAX_ACTIVE — index.html:25275 */
var V22_PING_MAX_ACTIVE = 12;

/* [verbatim] V22_PING_MAX_MAP — index.html:25276 */
var V22_PING_MAX_MAP = 30000;

/* [verbatim] V22_FATAL_ERRORS — index.html:25623 */
var V22_FATAL_ERRORS = { codice: 1, pieno: 1, kicked: 1,
                         "browser-incompatible": 1, "codice-non-valido": 1 };

/* [verbatim] v22Now — index.html:25301 */
function v22Now(opts) {
  return (opts && typeof opts.now === "number") ? opts.now : Date.now();
}

/* [verbatim] v22BackoffMs — index.html:25612 */
function v22BackoffMs(retryNumber, rand) {
  var n = Math.max(1, Math.floor(retryNumber) || 1);
  var base = Math.min(30000, 1500 * Math.pow(2, n - 1));
  var r = (typeof rand === "function") ? rand() : Math.random();
  r = Math.min(1, Math.max(0, +r || 0));
  return Math.round(base + r * Math.min(1000, base * 0.25));
}

/* [verbatim] v22ModeForAttempt — index.html:25619 */
function v22ModeForAttempt(attempt) {
  var i = Math.max(1, Math.floor(attempt) || 1) - 1;
  return V22_MODE_SEQUENCE[Math.min(i, V22_MODE_SEQUENCE.length - 1)];
}

/* [verbatim] v22RetryPlan — index.html:25635 */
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
      nextAttempt: failed + 1, mode: 0,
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
        : "Collegamento diretto non riuscito dopo " + max +
          " tentativi. ") +
        "Alternative senza configurazioni: stessa rete Wi-Fi del " +
        "DM, hotspot del telefono, poi riprova. Se persiste, " +
        "apri «Diagnostica collegamento», premi «Copia diagnostica» " +
        "e manda il testo a chi ti aiuta." };
  var nextAttempt = failed + 1;
  /* DM: sempre modalità 0 (lista completa); un fallimento broker non
     deve mai restringere l'ICE del lato che aspetta. */
  var mode = side === "DM" ? 0 : v22ModeForAttempt(nextAttempt);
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

/* [verbatim] v22PingCleanName — index.html:25698 */
function v22PingCleanName(name) {
  return String(name == null ? "" : name)
    .replace(/[\u0000-\u001f\u007f<>]/g, " ")
    .replace(/\s+/g, " ").trim().slice(0, 40) || "Giocatore";
}

/* [verbatim] v22PingCleanColor — index.html:25703 */
function v22PingCleanColor(color, fallback) {
  return /^#[0-9a-f]{6}$/i.test(String(color || ""))
    ? String(color).toLowerCase() : (fallback || "#b44d18");
}

/* [verbatim] v22PingValidate — index.html:25713 */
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

/* [verbatim] v22PingValidateIncoming — index.html:25745 */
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

/* [verbatim] v22PingStoreNew — index.html:25768 */
function v22PingStoreNew() { return { items: [] }; }

/* [verbatim] v22PingStoreAdd — index.html:25769 */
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

/* [verbatim] v22PingStorePrune — index.html:25788 */
function v22PingStorePrune(store, now) {
  if (!store) return [];
  now = (typeof now === "number" ? now : Date.now());
  store.items = store.items.filter(function (p) { return p.until > now; });
  return store.items.slice();
}

/* [verbatim] v22PingThrottleNew — index.html:25796 */
function v22PingThrottleNew(rateMs) {
  return { rateMs: rateMs || V22_PING_RATE_MS, lastAt: 0 };
}

/* [verbatim] v22PingThrottleTry — index.html:25799 */
function v22PingThrottleTry(throttle, now) {
  now = (typeof now === "number" ? now : Date.now());
  if (throttle.lastAt && now - throttle.lastAt < throttle.rateMs)
    return { ok: false, waitMs: throttle.rateMs - (now - throttle.lastAt) };
  throttle.lastAt = now;
  return { ok: true, waitMs: 0 };
}

module.exports = { configure: configure, SESSION_PROTO: SESSION_PROTO, SESSION_CODE_ALPHABET: SESSION_CODE_ALPHABET, SESSION_MAX_PLAYERS: SESSION_MAX_PLAYERS, sessionFormatCode: sessionFormatCode, sessionNormalizeCode: sessionNormalizeCode, sessionCodeValid: sessionCodeValid, sessionPeerId: sessionPeerId, sessionNetSnapshot: sessionNetSnapshot, sessionPersonalize: sessionPersonalize, sessionSendSnapshotTo: sessionSendSnapshotTo, sessionHandleRoll: sessionHandleRoll, sessionHandleMove: sessionHandleMove, sessionHandlePlayerData: sessionHandlePlayerData, v22BackoffMs: v22BackoffMs, v22ModeForAttempt: v22ModeForAttempt, v22RetryPlan: v22RetryPlan, v22PingCleanName: v22PingCleanName, v22PingCleanColor: v22PingCleanColor, v22PingValidate: v22PingValidate, v22PingValidateIncoming: v22PingValidateIncoming, v22PingStoreNew: v22PingStoreNew, v22PingStoreAdd: v22PingStoreAdd, v22PingStorePrune: v22PingStorePrune, v22PingThrottleNew: v22PingThrottleNew, v22PingThrottleTry: v22PingThrottleTry };
