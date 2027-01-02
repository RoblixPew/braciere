
/* ===== 3.0.0 modulo A glue ===== */
var v22DiagDm = (typeof v22DiagNew==="function") ? v22DiagNew("DM") : null;
var v22DiagJoin = (typeof v22DiagNew==="function") ? v22DiagNew("giocatore") : null;
try{ document.addEventListener("DOMContentLoaded", function(){
  var vp=document.querySelector("#mapViewport");
  if(vp && typeof v22PingRegisterSurface==="function")
    v22PingRegisterSurface("dm", vp, function(){ return (typeof view!=="undefined")?view:null; });
}); }catch(e){}
function v22DiagPaint(){
  try{
    if(v22DiagDm && typeof v22DiagRender==="function") v22DiagRender(v22DiagDm, document.querySelector("#sessionDiagSteps"));
    if(v22DiagJoin && typeof v22DiagRender==="function") v22DiagRender(v22DiagJoin, document.querySelector("#joinDiagSteps"));
  }catch(e){}
}

/* ===== 3.0.0 L scelta personaggio ===== */
/* =====================================================================
   Braciere 3.0.0 — Modulo L: il giocatore sceglie il personaggio
   all'ingresso. STAGING: da incollare in index.html secondo
   integrazione.md. Prefisso v22CharPick* / V22_CHARPICK_* (nessuna
   collisione con v22PickWeighted del modulo tabelle).

   Flusso:
   - Impostazione di sessione del DM, tre modalità:
       "dm"      assegnazione DM (comportamento attuale, nessuna vetrina)
       "approva" il giocatore sceglie, il DM conferma o rifiuta
       "libera"  il giocatore sceglie e l'assegnazione è immediata
     Default "approva" (richiesta di Mauro: scelta all'ingresso, ma il
     DM resta padrone del tavolo). Cambiabile in qualsiasi momento,
     vale subito per chi è collegato senza personaggio.
   - Il giocatore senza personaggio riceve SOLO la vetrina dei
     personaggi liberi: nome, classe, livello, colore, iniziale,
     ritratto (se piccolo). Mai schede altrui: niente PV, statistiche,
     note, inventario, incantesimi, oro, posizione pedina. I personaggi
     nascosti ai giocatori (visible === false) non compaiono affatto:
     nemmeno il nome lascia il tavolo del DM.
   - Uno per giocatore e un giocatore per personaggio, sempre: la
     decisione è ricalcolata sul DM al momento della richiesta, quindi
     un elenco vecchio sul telefono non può rubare un personaggio già
     preso: arriva un messaggio chiaro e l'elenco aggiornato.
   - Dopo l'assegnazione valgono le regole esistenti: scheda propria
     in sola lettura e pedina muovibile arrivano con lo snapshot
     personalizzato (sessionPersonalize), qui non si tocca nulla.

   Protocollo v1, messaggi NUOVI e additivi (chi ha una versione
   vecchia li ignora: entrambi i gestori esistenti scartano i tipi
   sconosciuti, quindi DM nuovo + telefono vecchio = assegnazione DM
   come oggi; DM vecchio + telefono nuovo = nessuna vetrina, il
   pannello resta nascosto):
     DM -> giocatore : char-list {mode, rev, chars[], yours, pending}
                       char-pick-ack {req, ok, state, msg, charId}
     giocatore -> DM : char-pick {charId, req}
                       char-pick-cancel {req}
   Validazione stretta su entrambi i lati + rate limit sulle richieste
   (oltre al limite globale messaggi già in sessionHandlePlayerData).

   Le funzioni pure (vetrina, decisione, validazione, rate limit) sono
   testabili in Node: vedi test.js. Le funzioni DOM/glue richiedono il
   browser e gli hook elencati in integrazione.md; leggono i globali
   esistenti (dmSession, state, sessionSend, joinState...) solo a
   runtime e con guardie, non eseguono nulla al caricamento.
   ===================================================================== */
"use strict";

/* ---------- costanti ---------- */
var V22_CHARPICK_MODES = ["dm", "approva", "libera"];
var V22_CHARPICK_DEFAULT_MODE = "approva";
var V22_CHARPICK_MODE_KEY = "braciere-sessione-scelta-v1";
var V22_CHARPICK_MAX_CHARS = 24;        /* = CAPS.characters */
var V22_CHARPICK_MAX_PORTRAIT = 150000; /* caratteri data URL per ritratto */
var V22_CHARPICK_MAX_PORTRAITS_TOTAL = 450000; /* budget vetrina intera */
var V22_CHARPICK_RATE_MAX = 6;          /* richieste per finestra */
var V22_CHARPICK_RATE_WINDOW_MS = 60000;
var V22_CHARPICK_RATE_MIN_MS = 800;     /* intervallo minimo tra richieste */
var V22_CHARPICK_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
var V22_CHARPICK_REQ_RE = /^[A-Za-z0-9_-]{1,32}$/;
var V22_CHARPICK_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
var V22_CHARPICK_IMG_RE =
  /^data:image\/(png|jpeg|jpg|gif|webp);base64,[A-Za-z0-9+/=]+$/;
var V22_CHARPICK_ACK_STATES = ["assegnato", "in-attesa", "rifiutato",
  "preso", "richiesto", "non-disponibile", "gia-assegnato",
  "modalita-dm", "troppo-veloce", "annullato", "non-valida"];

/* ---------- utilità pure ---------- */
function v22CharPickModeNorm(mode) {
  return V22_CHARPICK_MODES.indexOf(mode) >= 0
    ? mode : V22_CHARPICK_DEFAULT_MODE;
}
function v22CharPickSlice(v, n) {
  var t = String(v == null ? "" : v);
  if (t.length <= n) return t;
  t = t.slice(0, n);
  var c = t.charCodeAt(t.length - 1);
  if (c >= 0xD800 && c <= 0xDBFF) t = t.slice(0, -1);
  return t;
}
function v22CharPickInitial(name) {
  var t = String(name || "").trim();
  if (!t) return "?";
  var parts = t.split(/\s+/);
  var first = v22CharPickSlice(parts[0], 1).toUpperCase();
  if (parts.length > 1 && parts[1])
    return first + v22CharPickSlice(parts[1], 1).toUpperCase();
  return first;
}
function v22CharPickLevel(v) {
  var n = (typeof v === "number" && isFinite(v)) ? Math.round(v) : 1;
  return Math.max(1, Math.min(20, n));
}

/* ---------- vetrina: SOLO dati da mostrare prima della scelta ----------
   Costruzione per elenco esplicito di campi, come buildPlayerSnapshot:
   qualsiasi altro campo della scheda (hp, stats, notes, inventory,
   spells, gold, token...) non entra mai nell'oggetto vetrina. */
function v22CharPickVetrinaItem(c) {
  if (!c || typeof c !== "object") return null;
  if (typeof c.id !== "string" || !V22_CHARPICK_ID_RE.test(c.id))
    return null;
  var name = v22CharPickSlice(String(c.name || "").trim(), 60);
  if (!name) return null;
  var portrait = (typeof c.portrait === "string" &&
    c.portrait.length <= V22_CHARPICK_MAX_PORTRAIT &&
    V22_CHARPICK_IMG_RE.test(c.portrait)) ? c.portrait : "";
  return {
    id: c.id,
    name: name,
    cls: v22CharPickSlice(String(c.cls || "").trim(), 60),
    level: v22CharPickLevel(c.level),
    color: (typeof c.color === "string" &&
      V22_CHARPICK_COLOR_RE.test(c.color)) ? c.color : "",
    initial: v22CharPickInitial(name),
    portrait: portrait,
    status: "libero"
  };
}

/* Personaggi assegnati / richiesti, da tutti i giocatori collegati.
   players: array di oggetti player del DM (hello, charId,
   charPickPending). Chi non ha fatto hello non conta. */
function v22CharPickTaken(players) {
  var assigned = {}, pending = {};
  (Array.isArray(players) ? players : []).forEach(function (p) {
    if (!p || !p.hello) return;
    if (p.charId) assigned[p.charId] = p.connId || true;
    var pend = p.charPickPending;
    if (pend && pend.charId) pending[pend.charId] = p.connId || true;
  });
  return { assigned: assigned, pending: pending };
}

/* Elenco vetrina per UN giocatore: esclude nascosti, assegnati a
   chiunque (anche a sé: se ha già un personaggio il pannello è chiuso)
   e marca "richiesto" chi ha una richiesta in attesa di un altro.
   La propria richiesta in attesa resta "libero" per sé (pending è
   comunicato a parte nel char-list) così può annullarla/cambiarla. */
function v22CharPickAvailable(characters, players, selfConnId) {
  var taken = v22CharPickTaken(players);
  var out = [], portraitBudget = V22_CHARPICK_MAX_PORTRAITS_TOTAL;
  var list = Array.isArray(characters) ? characters : [];
  for (var i = 0; i < list.length && out.length < V22_CHARPICK_MAX_CHARS; i++) {
    var c = list[i];
    if (!c || c.visible === false) continue; /* nascosto: non esiste */
    if (c.id && taken.assigned[c.id]) continue;
    var item = v22CharPickVetrinaItem(c);
    if (!item) continue;
    if (item.portrait) {
      if (item.portrait.length > portraitBudget) item.portrait = "";
      else portraitBudget -= item.portrait.length;
    }
    var pendBy = taken.pending[item.id];
    if (pendBy && pendBy !== selfConnId) item.status = "richiesto";
    out.push(item);
  }
  return out;
}

/* Impronta leggera del char-list per non rispedirlo identico:
   i ritratti pesano solo per lunghezza e coda, come snapshotFingerprint. */
function v22CharPickListKey(mode, chars, yours, pending) {
  var parts = [mode, yours || "", pending || ""];
  (chars || []).forEach(function (c) {
    parts.push([c.id, c.name, c.cls, c.level, c.color, c.status,
      c.portrait ? c.portrait.length + ":" + c.portrait.slice(-24) : ""
    ].join("|"));
  });
  return parts.join("§");
}

/* ---------- validazione stretta messaggi in arrivo ---------- */
/* char-pick / char-pick-cancel dal giocatore. Chiavi ammesse solo
   {v,t,charId,req}: un campo in più = messaggio non valido, non
   "ignorato in silenzio" (niente canali nascosti nel protocollo). */
function v22CharPickValidateMsg(data, expectedV) {
  if (!data || typeof data !== "object" || Array.isArray(data))
    return { ok: false, reason: "non-valida" };
  var keys = Object.keys(data);
  for (var i = 0; i < keys.length; i++)
    if (["v", "t", "charId", "req"].indexOf(keys[i]) < 0)
      return { ok: false, reason: "non-valida" };
  if (data.v !== (typeof expectedV === "number" ? expectedV : 1))
    return { ok: false, reason: "non-valida" };
  if (data.t !== "char-pick" && data.t !== "char-pick-cancel")
    return { ok: false, reason: "non-valida" };
  if (typeof data.req !== "string" || !V22_CHARPICK_REQ_RE.test(data.req))
    return { ok: false, reason: "non-valida" };
  if (data.t === "char-pick-cancel")
    return { ok: true, cancel: true, req: data.req, charId: "" };
  if (typeof data.charId !== "string" ||
      !V22_CHARPICK_ID_RE.test(data.charId))
    return { ok: false, reason: "non-valida" };
  return { ok: true, cancel: false, req: data.req, charId: data.charId };
}

/* Rate limit richieste: finestra scorrevole + intervallo minimo.
   times: array di timestamp delle richieste accettate finora. */
function v22CharPickRateOk(times, now) {
  var recent = (Array.isArray(times) ? times : []).filter(function (t) {
    return typeof t === "number" && now - t < V22_CHARPICK_RATE_WINDOW_MS;
  });
  if (recent.length >= V22_CHARPICK_RATE_MAX) return false;
  if (recent.length &&
      now - Math.max.apply(null, recent) < V22_CHARPICK_RATE_MIN_MS)
    return false;
  return true;
}

/* ---------- decisione DM (pura) ----------
   ctx: {mode, characters, players, player, charId, now}
   player è l'oggetto del richiedente (già dentro players).
   Ritorna {action:"assign"|"pending"|"reject", state, msg, charId}.
   "pending" in modalità approva: la richiesta sostituisce l'eventuale
   precedente dello stesso giocatore (una sola in attesa a testa).
   Messaggi in italiano pronti per il telefono. */
function v22CharPickDecide(ctx) {
  ctx = ctx || {};
  var mode = v22CharPickModeNorm(ctx.mode);
  var player = ctx.player || {};
  var charId = ctx.charId || "";
  var reject = function (state, msg) {
    return { action: "reject", state: state, msg: msg, charId: charId };
  };
  if (mode === "dm")
    return reject("modalita-dm",
      "In questa sessione è il DM ad assegnare i personaggi: " +
      "aspetta che ti assegni il tuo.");
  if (player.charId)
    return reject("gia-assegnato",
      "Hai già un personaggio assegnato. Per cambiarlo chiedi al DM.");
  var chars = Array.isArray(ctx.characters) ? ctx.characters : [];
  var c = null;
  for (var i = 0; i < chars.length; i++)
    if (chars[i] && chars[i].id === charId) { c = chars[i]; break; }
  /* Inesistente o nascosto: stessa risposta generica, così un id
     indovinato non rivela che un personaggio nascosto esiste. */
  if (!c || c.visible === false)
    return reject("non-disponibile",
      "Quel personaggio non è più disponibile: scegli dall'elenco " +
      "aggiornato qui sotto.");
  var taken = v22CharPickTaken(ctx.players);
  if (taken.assigned[charId])
    return reject("preso",
      c.name + " è appena stato preso da un altro giocatore: " +
      "scegli un altro personaggio dall'elenco aggiornato.");
  var pendBy = taken.pending[charId];
  if (pendBy && pendBy !== player.connId)
    return reject("richiesto",
      c.name + " è già stato richiesto da un altro giocatore e " +
      "aspetta la conferma del DM: prova con un altro personaggio.");
  var name = v22CharPickSlice(String(c.name || "").trim(), 60);
  if (mode === "libera")
    return { action: "assign", state: "assegnato", charId: charId,
      msg: "Perfetto: ora giochi " + name +
        ". La sua scheda e la sua pedina sono tue." };
  /* approva: stessa richiesta ripetuta = idempotente, nessun doppione */
  return { action: "pending", state: "in-attesa", charId: charId,
    msg: "Richiesta inviata: aspetta che il DM confermi " + name + "." };
}

/* Decisione sull'approvazione DM (pura): la richiesta può essere
   vecchia — personaggio preso/nascosto/eliminato nel frattempo,
   giocatore già assegnato o scollegato. ctx come sopra + connId. */
function v22CharPickApproveDecide(ctx) {
  ctx = ctx || {};
  var players = Array.isArray(ctx.players) ? ctx.players : [];
  var player = null;
  players.forEach(function (p) {
    if (p && p.connId === ctx.connId) player = p;
  });
  var reject = function (state, msg) {
    return { action: "reject", state: state, msg: msg,
      charId: (player && player.charPickPending)
        ? player.charPickPending.charId : "" };
  };
  if (!player || !player.hello)
    return reject("non-disponibile", "Giocatore non più collegato.");
  if (!player.charPickPending || !player.charPickPending.charId)
    return reject("non-disponibile", "Nessuna richiesta in attesa.");
  if (player.charId)
    return reject("gia-assegnato",
      "Il giocatore ha già un personaggio assegnato.");
  var charId = player.charPickPending.charId;
  var chars = Array.isArray(ctx.characters) ? ctx.characters : [];
  var c = null;
  chars.forEach(function (x) { if (x && x.id === charId) c = x; });
  if (!c || c.visible === false)
    return reject("non-disponibile",
      "Il personaggio richiesto non è più disponibile.");
  var taken = v22CharPickTaken(players);
  if (taken.assigned[charId])
    return reject("preso",
      "Il personaggio è già stato assegnato a un altro giocatore.");
  return { action: "assign", state: "assegnato", charId: charId,
    msg: "Il DM ha confermato: ora giochi " +
      v22CharPickSlice(String(c.name || "").trim(), 60) +
      ". La sua scheda e la sua pedina sono tue." };
}

/* Effetti collaterali di un'assegnazione (manuale DM, libera o
   approvata): le richieste in attesa per quel personaggio cadono e i
   richiedenti vanno avvisati; la richiesta del nuovo assegnatario
   cade senza avviso. Pura: ritorna [{connId, notify, msg}] e NON
   muta i player (lo fa la glue, così è testabile). */
function v22CharPickAssignEffects(players, charId, winnerConnId, charName) {
  var out = [];
  (Array.isArray(players) ? players : []).forEach(function (p) {
    if (!p || !p.charPickPending ||
        p.charPickPending.charId !== charId) return;
    out.push({
      connId: p.connId,
      notify: p.connId !== winnerConnId,
      msg: (charName || "Quel personaggio") +
        " è stato assegnato a un altro giocatore: " +
        "scegli un altro personaggio dall'elenco aggiornato."
    });
  });
  return out;
}

/* Riconnessione dello stesso dispositivo (stesso clientId): il nuovo
   oggetto player eredita personaggio e richiesta in attesa dal
   vecchio, invece di ripartire senza scheda a metà sessione.
   Pura rispetto agli argomenti: muta solo newPlayer. */
function v22CharPickCarryOver(oldPlayer, newPlayer) {
  if (!oldPlayer || !newPlayer) return newPlayer;
  if (oldPlayer.charId) newPlayer.charId = oldPlayer.charId;
  if (oldPlayer.locked) newPlayer.locked = true;
  if (oldPlayer.charPickPending && !newPlayer.charId)
    newPlayer.charPickPending = {
      charId: oldPlayer.charPickPending.charId,
      at: oldPlayer.charPickPending.at || 0
    };
  return newPlayer;
}

/* ---------- validazione lato giocatore (char-list / ack) ----------
   Difesa in profondità: anche se il DM è fidato, un messaggio
   corrotto o di versione diversa non deve rompere il telefono né
   iniettare HTML/URL strani nel pannello. Ritorna oggetto pulito
   o null. */
function v22CharPickValidateList(data, expectedV) {
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  if (data.v !== (typeof expectedV === "number" ? expectedV : 1)) return null;
  if (data.t !== "char-list") return null;
  if (V22_CHARPICK_MODES.indexOf(data.mode) < 0) return null;
  if (!Array.isArray(data.chars) ||
      data.chars.length > V22_CHARPICK_MAX_CHARS) return null;
  var chars = [], seen = {};
  for (var i = 0; i < data.chars.length; i++) {
    var raw = data.chars[i];
    if (!raw || typeof raw !== "object") return null;
    var item = v22CharPickVetrinaItem({
      id: raw.id, name: raw.name, cls: raw.cls, level: raw.level,
      color: raw.color, portrait: raw.portrait
    });
    if (!item || seen[item.id]) return null;
    seen[item.id] = true;
    item.status = raw.status === "richiesto" ? "richiesto" : "libero";
    chars.push(item);
  }
  var idOrEmpty = function (v) {
    return (typeof v === "string" && V22_CHARPICK_ID_RE.test(v)) ? v : "";
  };
  return {
    mode: data.mode,
    rev: (typeof data.rev === "number" && isFinite(data.rev))
      ? Math.max(0, Math.floor(data.rev)) : 0,
    chars: chars,
    yours: idOrEmpty(data.yours),
    pending: idOrEmpty(data.pending)
  };
}
function v22CharPickValidateAck(data, expectedV) {
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  if (data.v !== (typeof expectedV === "number" ? expectedV : 1)) return null;
  if (data.t !== "char-pick-ack") return null;
  if (V22_CHARPICK_ACK_STATES.indexOf(data.state) < 0) return null;
  return {
    ok: data.ok === true,
    state: data.state,
    req: (typeof data.req === "string" &&
      V22_CHARPICK_REQ_RE.test(data.req)) ? data.req : "",
    charId: (typeof data.charId === "string" &&
      V22_CHARPICK_ID_RE.test(data.charId)) ? data.charId : "",
    msg: v22CharPickSlice(String(data.msg || ""), 240)
  };
}

/* =====================================================================
   Glue DM (browser). Usa i globali esistenti con guardie:
   dmSession, state, sessionSend, sessionPlayerList, SESSION_PROTO,
   publishPlayerSnapshot, renderDmSession, showGlobalToast.
   Stato aggiuntivo (solo memoria di sessione, mai in save()):
     dmSession.charPickMode, dmSession.charPickRev
     player.charPickPending {charId, at} | null
     player.charPickTimes [timestamp], player._charListKey
   ===================================================================== */
function v22CharPickDmMode() {
  if (typeof dmSession !== "undefined" && dmSession.charPickMode)
    return v22CharPickModeNorm(dmSession.charPickMode);
  try {
    var saved = window.localStorage.getItem(V22_CHARPICK_MODE_KEY);
    if (saved) return v22CharPickModeNorm(saved);
  } catch (e) {}
  return V22_CHARPICK_DEFAULT_MODE;
}
function v22CharPickDmPlayers() {
  return (typeof sessionPlayerList === "function")
    ? sessionPlayerList() : [];
}
function v22CharPickDmSendList(player, force) {
  if (typeof sessionSend !== "function" ||
      typeof dmSession === "undefined" || !player || !player.hello)
    return;
  var mode = v22CharPickDmMode();
  var chars = (mode === "dm" || player.charId) ? [] :
    v22CharPickAvailable(
      (typeof state !== "undefined" && state.characters) || [],
      v22CharPickDmPlayers(), player.connId);
  var pending = (player.charPickPending && !player.charId)
    ? player.charPickPending.charId : "";
  var key = v22CharPickListKey(mode, chars, player.charId || "", pending);
  if (!force && player._charListKey === key) return; /* niente doppioni */
  player._charListKey = key;
  dmSession.charPickRev = (dmSession.charPickRev || 0) + 1;
  sessionSend(player, {
    v: (typeof SESSION_PROTO !== "undefined") ? SESSION_PROTO : 1,
    t: "char-list", mode: mode, rev: dmSession.charPickRev,
    chars: chars, yours: player.charId || "", pending: pending
  });
}
function v22CharPickDmBroadcastLists(force) {
  v22CharPickDmPlayers().forEach(function (p) {
    v22CharPickDmSendList(p, force);
  });
}
function v22CharPickDmAck(player, req, decision) {
  if (typeof sessionSend !== "function") return;
  sessionSend(player, {
    v: (typeof SESSION_PROTO !== "undefined") ? SESSION_PROTO : 1,
    t: "char-pick-ack", req: req || "",
    ok: decision.action !== "reject",
    state: decision.state, msg: decision.msg,
    charId: decision.charId || ""
  });
}
/* Assegna davvero (unico punto): pulisce le richieste cadute, avvisa
   chi ha perso, snapshot personalizzato subito + vetrine aggiornate.
   L'ordine ack -> snapshot -> char-list tiene il telefono coerente:
   prima sa l'esito, poi riceve scheda/pedina, poi l'elenco nuovo. */
function v22CharPickDmAssign(player, charId, req, decision) {
  var chars = (typeof state !== "undefined" && state.characters) || [];
  var c = null;
  chars.forEach(function (x) { if (x && x.id === charId) c = x; });
  var effects = v22CharPickAssignEffects(
    v22CharPickDmPlayers(), charId, player.connId, c && c.name);
  player.charId = charId;
  player.charPickPending = null;
  player.moveAnchor = null;
  effects.forEach(function (ef) {
    var other = (typeof dmSession !== "undefined")
      ? dmSession.players[ef.connId] : null;
    if (!other) return;
    other.charPickPending = null;
    if (ef.notify)
      v22CharPickDmAck(other, "", { action: "reject", state: "preso",
        msg: ef.msg, charId: charId });
  });
  if (req !== null && decision) v22CharPickDmAck(player, req, decision);
  /* Blocco net: assegnazione personaggio = «approva» della scheda
   * Partita nel motore v5 (solo con contesto v5 esistente e flag
   * netV5 acceso; altrimenti percorso 4.3 invariato, UI identica). */
  if (typeof window !== "undefined" && window.BraciereBridge &&
      BraciereBridge.net && typeof dmSession !== "undefined" &&
      typeof sessionSend === "function")
    BraciereBridge.net.controlloPartita(
      dmSession, player, "approva", sessionSend);
  if (typeof dmSession !== "undefined") dmSession.lastFp = null;
  if (typeof publishPlayerSnapshot === "function")
    publishPlayerSnapshot(true);
  if (typeof sessionSendSnapshotTo === "function")
    sessionSendSnapshotTo(player);
  v22CharPickDmBroadcastLists();
  if (typeof renderDmSession === "function") renderDmSession();
}
/* Gestisce char-pick / char-pick-cancel. Ritorna true se il messaggio
   era suo (anche se rifiutato), così sessionHandlePlayerData può
   fare return. Chiamare SOLO dopo hello (il gestore esistente già
   garantisce che prima dell'hello passi solo "hello"). */
function v22CharPickDmHandle(player, data) {
  if (!data || (data.t !== "char-pick" && data.t !== "char-pick-cancel"))
    return false;
  var now = Date.now();
  var v = v22CharPickValidateMsg(data,
    (typeof SESSION_PROTO !== "undefined") ? SESSION_PROTO : 1);
  if (!v.ok) {
    v22CharPickDmAck(player, "", { action: "reject",
      state: "non-valida", charId: "",
      msg: "Richiesta non valida: aggiorna Braciere e riprova." });
    return true;
  }
  if (v.cancel) {
    if (player.charPickPending) {
      player.charPickPending = null;
      v22CharPickDmAck(player, v.req, { action: "pending",
        state: "annullato", charId: "",
        msg: "Richiesta annullata: puoi scegliere un altro personaggio." });
      v22CharPickDmBroadcastLists();
      if (typeof renderDmSession === "function") renderDmSession();
    } else {
      v22CharPickDmAck(player, v.req, { action: "reject",
        state: "non-disponibile", charId: "",
        msg: "Nessuna richiesta da annullare." });
    }
    return true;
  }
  player.charPickTimes = (player.charPickTimes || []).filter(
    function (t) { return now - t < V22_CHARPICK_RATE_WINDOW_MS; });
  if (!v22CharPickRateOk(player.charPickTimes, now)) {
    v22CharPickDmAck(player, v.req, { action: "reject",
      state: "troppo-veloce", charId: v.charId,
      msg: "Un attimo: troppe richieste di fila, riprova tra qualche " +
        "secondo." });
    v22CharPickDmSendList(player, true);
    return true;
  }
  player.charPickTimes.push(now);
  var decision = v22CharPickDecide({
    mode: v22CharPickDmMode(),
    characters: (typeof state !== "undefined" && state.characters) || [],
    players: v22CharPickDmPlayers(),
    player: player, charId: v.charId, now: now
  });
  if (decision.action === "assign") {
    v22CharPickDmAssign(player, v.charId, v.req, decision);
    if (typeof showGlobalToast === "function")
      showGlobalToast(player.name + " ha scelto il suo personaggio.");
  } else if (decision.action === "pending") {
    player.charPickPending = { charId: v.charId, at: now };
    v22CharPickDmAck(player, v.req, decision);
    v22CharPickDmBroadcastLists();
    if (typeof renderDmSession === "function") renderDmSession();
    if (typeof showGlobalToast === "function") {
      var chars = (typeof state !== "undefined" && state.characters) || [];
      var c = null;
      chars.forEach(function (x) { if (x && x.id === v.charId) c = x; });
      showGlobalToast(player.name + " vuole giocare " +
        (c ? c.name : "un personaggio") +
        ": conferma dalla card Sessione giocatori.");
    }
  } else {
    v22CharPickDmAck(player, v.req, decision);
    /* elenco fresco: il telefono si riallinea subito dopo un conflitto */
    v22CharPickDmSendList(player, true);
  }
  return true;
}
/* Pulsanti DM: conferma / rifiuta una richiesta in attesa. */
function v22CharPickDmApprove(connId) {
  if (typeof dmSession === "undefined") return;
  var player = dmSession.players[connId];
  if (!player) return;
  var decision = v22CharPickApproveDecide({
    characters: (typeof state !== "undefined" && state.characters) || [],
    players: v22CharPickDmPlayers(), connId: connId
  });
  if (decision.action === "assign") {
    v22CharPickDmAssign(player, decision.charId, "", decision);
    if (typeof showGlobalToast === "function")
      showGlobalToast(player.name + " ora muove il suo personaggio " +
        "e ne vede la scheda.");
  } else {
    player.charPickPending = null;
    v22CharPickDmAck(player, "", decision);
    v22CharPickDmBroadcastLists();
    if (typeof renderDmSession === "function") renderDmSession();
    if (typeof showGlobalToast === "function")
      showGlobalToast(decision.msg, true);
  }
}
function v22CharPickDmDeny(connId) {
  if (typeof dmSession === "undefined") return;
  var player = dmSession.players[connId];
  if (!player || !player.charPickPending) return;
  var charId = player.charPickPending.charId;
  player.charPickPending = null;
  v22CharPickDmAck(player, "", { action: "reject", state: "rifiutato",
    charId: charId,
    msg: "Il DM non ha confermato quel personaggio: " +
      "scegline un altro dall'elenco." });
  v22CharPickDmBroadcastLists();
  if (typeof renderDmSession === "function") renderDmSession();
}
/* Cambio modalità dal pannello DM: vale subito. Passando a "dm" le
   richieste in attesa cadono con avviso; passando a "libera" NON si
   approvano da sole (il DM conferma o i giocatori riscelgono):
   niente assegnazioni a sorpresa. */
function v22CharPickDmSetMode(mode) {
  mode = v22CharPickModeNorm(mode);
  if (typeof dmSession !== "undefined") dmSession.charPickMode = mode;
  try { window.localStorage.setItem(V22_CHARPICK_MODE_KEY, mode); }
  catch (e) {}
  if (mode === "dm") {
    v22CharPickDmPlayers().forEach(function (p) {
      if (p.charPickPending) {
        p.charPickPending = null;
        v22CharPickDmAck(p, "", { action: "reject",
          state: "modalita-dm", charId: "",
          msg: "Il DM ha cambiato modalità: sarà lui ad assegnarti " +
            "il personaggio." });
      }
    });
  }
  v22CharPickDmBroadcastLists(true);
  if (typeof renderDmSession === "function") renderDmSession();
}
/* Hook dopo l'assegnazione manuale esistente (select data-assign):
   chi perde il personaggio o lo riceve dal DM non deve restare con
   richieste fantasma; le vetrine si riallineano per tutti. */
function v22CharPickDmAfterManualAssign(player) {
  if (!player) return;
  if (player.charId) {
    var chars = (typeof state !== "undefined" && state.characters) || [];
    var c = null;
    chars.forEach(function (x) { if (x && x.id === player.charId) c = x; });
    var effects = v22CharPickAssignEffects(
      v22CharPickDmPlayers(), player.charId, player.connId, c && c.name);
    effects.forEach(function (ef) {
      var other = (typeof dmSession !== "undefined")
        ? dmSession.players[ef.connId] : null;
      if (!other) return;
      other.charPickPending = null;
      if (ef.notify)
        v22CharPickDmAck(other, "", { action: "reject", state: "preso",
          msg: ef.msg, charId: player.charId });
    });
    player.charPickPending = null;
  }
  v22CharPickDmBroadcastLists();
}
/* Hook a giocatore uscito/espulso: il suo personaggio torna libero
   (o la sua richiesta cade) e le vetrine si aggiornano. Chiamare
   DOPO la rimozione da dmSession.players. */
function v22CharPickDmAfterDrop() {
  v22CharPickDmBroadcastLists();
  if (typeof renderDmSession === "function") renderDmSession();
}

/* =====================================================================
   UI DM (browser): controllo modalità + richieste in attesa.
   Costruzione DOM con textContent: nomi giocatore/personaggio sono
   testo, mai HTML.
   ===================================================================== */
var V22_CHARPICK_MODE_LABELS = {
  dm: ["Assegnazione DM",
    "Come oggi: assegni tu il personaggio a ogni giocatore."],
  approva: ["Scelta con approvazione",
    "Il giocatore sceglie all'ingresso, tu confermi o rifiuti."],
  libera: ["Scelta libera",
    "Il giocatore sceglie all'ingresso e parte subito, senza conferma."]
};
function v22CharPickRenderModeControl(container, mode, onChange) {
  if (!container || typeof document === "undefined") return;
  container.textContent = "";
  var wrap = document.createElement("div");
  wrap.className = "v22-charpick-modes";
  wrap.setAttribute("role", "radiogroup");
  wrap.setAttribute("aria-label",
    "Come i giocatori ottengono il personaggio");
  V22_CHARPICK_MODES.forEach(function (m) {
    var label = document.createElement("label");
    label.className = "v22-charpick-mode" +
      (m === mode ? " is-on" : "");
    var input = document.createElement("input");
    input.type = "radio";
    input.name = "v22CharPickMode";
    input.value = m;
    input.checked = m === mode;
    input.addEventListener("change", function () {
      if (input.checked && typeof onChange === "function") onChange(m);
    });
    var txt = document.createElement("span");
    var strong = document.createElement("strong");
    strong.textContent = V22_CHARPICK_MODE_LABELS[m][0];
    var small = document.createElement("small");
    small.textContent = V22_CHARPICK_MODE_LABELS[m][1];
    txt.appendChild(strong);
    txt.appendChild(small);
    label.appendChild(input);
    label.appendChild(txt);
    wrap.appendChild(label);
  });
  container.appendChild(wrap);
}
/* Richieste in attesa per il pannello DM. requests:
   [{connId, playerName, charName, charCls, at}] già risolte dalla
   glue di integrazione (o v22CharPickDmRequests()). */
function v22CharPickDmRequests() {
  var chars = (typeof state !== "undefined" && state.characters) || [];
  var out = [];
  v22CharPickDmPlayers().forEach(function (p) {
    if (!p.charPickPending || p.charId) return;
    var c = null;
    chars.forEach(function (x) {
      if (x && x.id === p.charPickPending.charId) c = x;
    });
    out.push({
      connId: p.connId, playerName: p.name || "Giocatore",
      charName: c ? c.name : "(personaggio non più presente)",
      charCls: c ? (c.cls || "") : "",
      at: p.charPickPending.at || 0
    });
  });
  return out.sort(function (a, b) { return a.at - b.at; });
}
function v22CharPickRenderDmRequests(container, requests, opts) {
  if (!container || typeof document === "undefined") return;
  opts = opts || {};
  container.textContent = "";
  if (!requests || !requests.length) { container.hidden = true; return; }
  container.hidden = false;
  var title = document.createElement("b");
  title.className = "v22-charpick-req-title";
  title.textContent = requests.length === 1
    ? "Richiesta personaggio da confermare"
    : "Richieste personaggio da confermare (" + requests.length + ")";
  container.appendChild(title);
  requests.forEach(function (r) {
    var row = document.createElement("div");
    row.className = "v22-charpick-req";
    var who = document.createElement("span");
    who.className = "v22-charpick-req-who";
    who.textContent = r.playerName + " vuole giocare " + r.charName +
      (r.charCls ? " (" + r.charCls + ")" : "");
    var ok = document.createElement("button");
    ok.type = "button";
    ok.className = "btn small primary";
    ok.textContent = "Conferma";
    ok.setAttribute("aria-label",
      "Conferma " + r.charName + " per " + r.playerName);
    ok.addEventListener("click", function () {
      if (typeof opts.onApprove === "function") opts.onApprove(r.connId);
    });
    var no = document.createElement("button");
    no.type = "button";
    no.className = "btn small";
    no.textContent = "Rifiuta";
    no.setAttribute("aria-label",
      "Rifiuta la richiesta di " + r.playerName);
    no.addEventListener("click", function () {
      if (typeof opts.onDeny === "function") opts.onDeny(r.connId);
    });
    row.appendChild(who);
    row.appendChild(ok);
    row.appendChild(no);
    container.appendChild(row);
  });
}

/* =====================================================================
   Lato giocatore (browser). Stato in memoria, pannello sopra la
   vista giocatori finché non c'è un personaggio assegnato.
   ===================================================================== */
var v22CharPickJoin = {
  mode: null, chars: [], yours: "", pending: "", rev: 0,
  msg: "", msgKind: "", busyCharId: "", lastReq: ""
};
function v22CharPickJoinReset() {
  v22CharPickJoin.mode = null;
  v22CharPickJoin.chars = [];
  v22CharPickJoin.yours = "";
  v22CharPickJoin.pending = "";
  v22CharPickJoin.msg = "";
  v22CharPickJoin.msgKind = "";
  v22CharPickJoin.busyCharId = "";
  v22CharPickJoinPaint();
}
function v22CharPickJoinSend(charId) {
  if (typeof joinState === "undefined" || !joinState.conn ||
      !joinState.conn.open || !joinState.welcomed) return false;
  var req = "r" + Date.now().toString(36) +
    Math.random().toString(36).slice(2, 8);
  v22CharPickJoin.lastReq = req;
  v22CharPickJoin.busyCharId = charId;
  v22CharPickJoin.msg = "Richiesta inviata…";
  v22CharPickJoin.msgKind = "";
  try {
    joinState.conn.send({
      v: (typeof SESSION_PROTO !== "undefined") ? SESSION_PROTO : 1,
      t: "char-pick", charId: charId, req: req
    });
  } catch (e) {
    v22CharPickJoin.busyCharId = "";
    v22CharPickJoin.msg = "Collegamento non pronto: riprova tra un attimo.";
    v22CharPickJoin.msgKind = "err";
  }
  v22CharPickJoinPaint();
  return true;
}
function v22CharPickJoinCancel() {
  if (typeof joinState === "undefined" || !joinState.conn ||
      !joinState.conn.open || !joinState.welcomed) return;
  var req = "r" + Date.now().toString(36) +
    Math.random().toString(36).slice(2, 8);
  v22CharPickJoin.lastReq = req;
  try {
    joinState.conn.send({
      v: (typeof SESSION_PROTO !== "undefined") ? SESSION_PROTO : 1,
      t: "char-pick-cancel", req: req
    });
  } catch (e) {}
}
/* Gestisce char-list / char-pick-ack. Ritorna true se era suo. */
function v22CharPickJoinHandle(data) {
  if (!data || (data.t !== "char-list" && data.t !== "char-pick-ack"))
    return false;
  var expectedV =
    (typeof SESSION_PROTO !== "undefined") ? SESSION_PROTO : 1;
  if (data.t === "char-list") {
    var list = v22CharPickValidateList(data, expectedV);
    if (!list) return true; /* corrotto: tieni l'ultimo buono */
    if (list.rev && v22CharPickJoin.rev && list.rev < v22CharPickJoin.rev)
      return true; /* elenco vecchio arrivato tardi */
    v22CharPickJoin.mode = list.mode;
    v22CharPickJoin.chars = list.chars;
    v22CharPickJoin.yours = list.yours;
    v22CharPickJoin.pending = list.pending;
    v22CharPickJoin.rev = list.rev;
    if (list.yours) {
      v22CharPickJoin.pending = "";
      v22CharPickJoin.busyCharId = "";
    }
    v22CharPickJoinPaint();
    return true;
  }
  var ack = v22CharPickValidateAck(data, expectedV);
  if (!ack) return true;
  v22CharPickJoin.busyCharId = "";
  v22CharPickJoin.msg = ack.msg;
  v22CharPickJoin.msgKind = ack.ok ? "ok" : "err";
  if (ack.state === "assegnato") {
    v22CharPickJoin.yours = ack.charId;
    v22CharPickJoin.pending = "";
    v22CharPickJoin.chars = [];
  } else if (ack.state === "in-attesa") {
    v22CharPickJoin.pending = ack.charId;
  } else if (ack.state === "annullato" ||
             ack.state === "rifiutato" ||
             ack.state === "modalita-dm") {
    v22CharPickJoin.pending = "";
  }
  v22CharPickJoinPaint();
  return true;
}
/* Coerenza con lo snapshot: se snapshot.you dice che hai un
   personaggio, il pannello si chiude anche se un char-list è andato
   perso; se you sparisce (DM ha tolto l'assegnazione) il pannello
   torna con l'ultimo elenco noto e il DM ne manda uno fresco. */
function v22CharPickJoinSyncSnapshot(snap) {
  var you = snap && snap.you;
  if (you && you.charId) {
    if (v22CharPickJoin.yours !== you.charId) {
      v22CharPickJoin.yours = you.charId;
      v22CharPickJoin.pending = "";
      v22CharPickJoin.busyCharId = "";
      v22CharPickJoinPaint();
    }
  } else if (v22CharPickJoin.yours) {
    v22CharPickJoin.yours = "";
    v22CharPickJoin.msg =
      "Il DM ha tolto la tua assegnazione: scegli un personaggio " +
      "dall'elenco, se la scelta è aperta.";
    v22CharPickJoin.msgKind = "";
    v22CharPickJoinPaint();
  }
}
/* Pannello giocatore dentro #v22CharPickPanel (creato dalla patch
   HTML in integrazione.md). Nascosto se: modalità DM, già assegnato,
   o nessun char-list mai arrivato (DM con versione vecchia). */
function v22CharPickJoinPaint() {
  if (typeof document === "undefined") return;
  var panel = document.querySelector("#v22CharPickPanel");
  if (!panel) return;
  var st = v22CharPickJoin;
  var show = st.mode && st.mode !== "dm" && !st.yours;
  panel.hidden = !show;
  if (!show) { panel.textContent = ""; return; }
  panel.textContent = "";
  var card = document.createElement("div");
  card.className = "v22-charpick-card";
  var h = document.createElement("h3");
  h.textContent = "Scegli il tuo personaggio";
  card.appendChild(h);
  var sub = document.createElement("p");
  sub.className = "v22-charpick-sub";
  sub.textContent = st.mode === "libera"
    ? "Tocca un personaggio libero: sarà subito tuo, con la sua " +
      "scheda e la sua pedina."
    : "Tocca un personaggio libero: il DM conferma e poi scheda e " +
      "pedina sono tue.";
  card.appendChild(sub);
  if (st.msg) {
    var msg = document.createElement("p");
    msg.className = "v22-charpick-msg" +
      (st.msgKind ? " is-" + st.msgKind : "");
    msg.setAttribute("role", "status");
    msg.textContent = st.msg;
    card.appendChild(msg);
  }
  if (!st.chars.length) {
    var empty = document.createElement("p");
    empty.className = "v22-charpick-empty";
    empty.textContent = st.pending
      ? "Richiesta in attesa di conferma dal DM…"
      : "Nessun personaggio libero in questo momento: aspetta che " +
        "il DM ne liberi uno o te ne assegni uno lui.";
    card.appendChild(empty);
  }
  var grid = document.createElement("div");
  grid.className = "v22-charpick-grid";
  st.chars.forEach(function (c) {
    var isPending = st.pending === c.id;
    var requested = c.status === "richiesto" && !isPending;
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "v22-charpick-char" +
      (isPending ? " is-pending" : "") +
      (requested ? " is-requested" : "");
    btn.disabled = requested || !!st.busyCharId;
    btn.setAttribute("aria-label",
      (isPending ? "Richiesta in attesa per " : "Scegli ") + c.name +
      (c.cls ? ", " + c.cls : "") + ", livello " + c.level +
      (requested ? ", già richiesto da un altro giocatore" : ""));
    var face = document.createElement("span");
    face.className = "v22-charpick-face";
    if (c.color) face.style.borderColor = c.color;
    if (c.portrait) {
      var img = document.createElement("img");
      img.src = c.portrait; /* già validato data:image in ValidateList */
      img.alt = "";
      face.appendChild(img);
    } else {
      face.textContent = c.initial;
      if (c.color) face.style.background = c.color;
    }
    var name = document.createElement("strong");
    name.textContent = c.name;
    var meta = document.createElement("small");
    meta.textContent = (c.cls ? c.cls + " · " : "") +
      "Livello " + c.level;
    var badge = document.createElement("span");
    badge.className = "v22-charpick-badge";
    badge.textContent = isPending ? "In attesa del DM"
      : requested ? "Già richiesto"
      : st.busyCharId === c.id ? "Invio…"
      : st.mode === "libera" ? "Scegli" : "Richiedi";
    btn.appendChild(face);
    btn.appendChild(name);
    btn.appendChild(meta);
    btn.appendChild(badge);
    if (!isPending)
      btn.addEventListener("click", function () {
        v22CharPickJoinSend(c.id);
      });
    grid.appendChild(btn);
  });
  card.appendChild(grid);
  if (st.pending) {
    var cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "btn v22-charpick-cancel";
    cancel.textContent = "Annulla richiesta e scegli un altro";
    cancel.addEventListener("click", v22CharPickJoinCancel);
    card.appendChild(cancel);
  }
  var wait = document.createElement("p");
  wait.className = "v22-charpick-wait";
  wait.textContent = "Intanto puoi guardare la mappa: la scelta non " +
    "blocca la sessione.";
  card.appendChild(wait);
  panel.appendChild(card);
}

/* Export per i test Node (in browser è inerte). */
if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    V22_CHARPICK_MODES: V22_CHARPICK_MODES,
    V22_CHARPICK_DEFAULT_MODE: V22_CHARPICK_DEFAULT_MODE,
    v22CharPickModeNorm: v22CharPickModeNorm,
    v22CharPickInitial: v22CharPickInitial,
    v22CharPickVetrinaItem: v22CharPickVetrinaItem,
    v22CharPickTaken: v22CharPickTaken,
    v22CharPickAvailable: v22CharPickAvailable,
    v22CharPickListKey: v22CharPickListKey,
    v22CharPickValidateMsg: v22CharPickValidateMsg,
    v22CharPickRateOk: v22CharPickRateOk,
    v22CharPickDecide: v22CharPickDecide,
    v22CharPickApproveDecide: v22CharPickApproveDecide,
    v22CharPickAssignEffects: v22CharPickAssignEffects,
    v22CharPickCarryOver: v22CharPickCarryOver,
    v22CharPickValidateList: v22CharPickValidateList,
    v22CharPickValidateAck: v22CharPickValidateAck
  };
}

