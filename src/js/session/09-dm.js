/* ---------- lato DM ---------- */
var dmSession = {
  active: false, starting: false, code: "", peer: null,
  players: {},      /* connId -> {conn, name, clientId, since, lastSeen,
                                   msgTimes, lastRollAt, lastImageKey} */
  blocked: {},      /* clientId espulsi: non rientrano in questa sessione */
  seq: 0, lastFp: null, lastSnap: null,
  moveLock: false, moveLimit: 0, /* 2.0: pedine dei giocatori */
  charPickMode: null, charPickRev: 0, /* 3.0.0 modulo L: scelta personaggio */
  broadcastTimer: null, heartbeatTimer: null, startRetries: 0,
  brokerRetries: 0, iceFailures: 0, reregisterTimer: null,
  lastReregisterAt: 0, preserveBlocked: null,
  gen: 0, /* generazione: invalida avvii superati */
  epoch: 0, brokerDown: false, closing: false /* stato host unico */
};
function sessionStatus(msg, kind){
  var el = $("#sessionStatus");
  if(el){
    el.textContent = msg || "";
    el.className = "session-status" + (kind ? " " + kind : "");
  }
  if(msg && kind === "err" && typeof showGlobalToast === "function")
    showGlobalToast(msg, true);
}
function sessionPlayerList(){
  return Object.keys(dmSession.players).map(function(k){
    return dmSession.players[k];
  }).filter(function(p){ return p.hello; });
}
/* Stato sessione unico derivato da host vivo (ack/età), macchina a
   stati Rust via ponte (net.host.deriva) con fallback JS identico in
   session-core: Chiusa/Avvio/Attiva/Degradata/Chiusura/Recupero,
   epoch di generazione, scadenza dura battito stale -> Chiusa con
   pulizia, codice/QR/link solo con host vivo (Attiva/Degradata con
   avviso), «Avvia sessione» sempre raggiungibile da Partita.
   Un record persistito da solo NON prova un host vivo (kill del
   processo con sessione attiva): all'avvio la finestra vista sonda
   l'host via BroadcastChannel (canale già in allowlist Tauri,
   solo DM); senza risposta -> Chiusa, Avvia abilitato, nessun
   codice esposto. Le finestre sono viste, mai proprietarie. */
var SESSION_STATUS_KEY = "braciere-sessione-stato-v1";
var sessionWindowId = "s" + Math.random().toString(36).slice(2) +
  Date.now().toString(36);
var sessionOwnedHere = false;
var sessionRemoteSig = "";
var sessionLastAck = null; /* ack canale verificato questa apertura */
var sessionProbe = { key: "", inCorso: false, fallita: false,
                     startedAt: 0, timer: null, callbacks: [] };
var sessionAckChannel = null;
var sessionLastAckRequestAt = 0;
try{
  if(typeof BroadcastChannel !== "undefined")
    sessionAckChannel = new BroadcastChannel("braciere-slice-g-invito");
}catch(e){}
function sessionLocalHostState(){
  if(dmSession.closing) return "chiusura";
  if(dmSession.starting) return "avvio";
  if(dmSession.active) return dmSession.brokerDown ? "degradata" : "attiva";
  return null;
}
function sessionReadRecord(){
  try{
    var st = JSON.parse(window.localStorage.getItem(SESSION_STATUS_KEY) || "null");
    if(!st || typeof st !== "object" || !st.owner) return null;
    var stato = BraciereSessionCore.normalizzaStatoHost(st.state);
    if(!stato) stato = st.active ? "attiva" : "avvio"; /* record 4.x */
    return {
      owner: String(st.owner), epoch: +st.epoch || 0, state: stato,
      code: sessionNormalizeCode(st.code || ""),
      count: +st.count || 0, ts: +st.ts || 0
    };
  }catch(e){ return null; }
}
function sessionCleanupRecord(owner, epoch, ts){
  try{
    var cur = sessionReadRecord();
    if(cur && cur.owner === owner && cur.epoch === epoch &&
       (ts == null || cur.ts <= ts))
      window.localStorage.removeItem(SESSION_STATUS_KEY);
  }catch(e){}
}
function sessionDerivaHost(input){
  /* Cervello Rust via ponte dove possibile; fallback JS identico. */
  try{
    if(typeof window !== "undefined" && window.BraciereBridge &&
       BraciereBridge.net && BraciereBridge.net.hostDeriva){
      var d = BraciereBridge.net.hostDeriva(input);
      if(d && d.stato) return {
        stato: d.stato, invitoValido: !!d.invito_valido,
        avviaAbilitato: !!d.avvia_abilitato, pulizia: !!d.pulizia,
        etaMs: input.ackEtaMs
      };
    }
  }catch(e){}
  return BraciereSessionCore.derivaStatoHost(input);
}
function sessionAckPayload(){
  var stato = sessionLocalHostState();
  if(!stato) return null;
  var invito = stato === "attiva" || stato === "degradata";
  return {
    owner: sessionWindowId, epoch: dmSession.epoch || 0, state: stato,
    code: invito ? dmSession.code : "",
    count: sessionPlayerList().length, ts: Date.now()
  };
}
function publishSessionStatus(){
  try{
    var payload = sessionAckPayload();
    if(payload){
      sessionOwnedHere = true;
      window.localStorage.setItem(SESSION_STATUS_KEY, JSON.stringify({
        v: 2, owner: payload.owner, epoch: payload.epoch,
        state: payload.state,
        active: payload.state === "attiva" || payload.state === "degradata",
        code: payload.code, count: payload.count, ts: payload.ts
      }));
    }else if(sessionOwnedHere){
      sessionOwnedHere = false;
      var cur = sessionReadRecord();
      if(cur && cur.owner === sessionWindowId)
        window.localStorage.removeItem(SESSION_STATUS_KEY);
    }
  }catch(e){}
}
function sessionRequestAck(){
  if(!sessionAckChannel || sessionLocalHostState()) return false;
  var now = Date.now();
  if(now - sessionLastAckRequestAt < 800) return false;
  sessionLastAckRequestAt = now;
  try{
    sessionAckChannel.postMessage({ type: "braciere-host-ack-richiesta",
      from: sessionWindowId, ts: now });
    return true;
  }catch(e){ return false; }
}
function sessionProbeKey(ack){
  return ack ? ack.owner + ":" + ack.epoch : "";
}
function sessionStartProbe(ack){
  var key = sessionProbeKey(ack);
  if(!key || !sessionAckChannel) return;
  if(sessionProbe.key === key && (sessionProbe.inCorso ||
     sessionProbe.fallita)) return;
  sessionProbe.key = key;
  sessionProbe.inCorso = true;
  sessionProbe.fallita = false;
  sessionProbe.startedAt = Date.now();
  var probeTs = ack.ts;
  sessionRequestAck();
  if(sessionProbe.timer) clearTimeout(sessionProbe.timer);
  sessionProbe.timer = setTimeout(function(){
    sessionProbe.timer = null;
    if(sessionProbe.key !== key || !sessionProbe.inCorso) return;
    sessionProbe.inCorso = false;
    /* Battito avanzato durante la sonda: l'host scrive, è vivo
       anche se il pong BroadcastChannel non è arrivato. */
    var cur = sessionReadRecord();
    if(cur && cur.owner === ack.owner && cur.epoch === ack.epoch &&
       cur.ts > probeTs){
      sessionLastAck = { owner: cur.owner, epoch: cur.epoch,
        state: cur.state, code: cur.code, count: cur.count,
        ts: cur.ts, verified: true };
    }else{
      sessionProbe.fallita = true;
      sessionCleanupRecord(ack.owner, ack.epoch, probeTs);
      if(sessionLastAck && sessionProbeKey(sessionLastAck) === key &&
         !sessionLastAck.verified) sessionLastAck = null;
    }
    var cbs = sessionProbe.callbacks;
    sessionProbe.callbacks = [];
    try{ renderDmSession(); }catch(e){}
    cbs.forEach(function(cb){ try{ cb(sessionHostInfo()); }catch(e){} });
  }, 1500);
}
/* Verifica esplicita prima di avviare sopra un host degradata/
   recupero: pong fresco -> non partire; silenzio -> pulizia e via. */
function sessionProbeHost(callback){
  var info = sessionHostInfo();
  if(!info.remote || info.state === "chiusa" || !sessionAckChannel){
    callback(info);
    return;
  }
  if(sessionProbe.inCorso){
    sessionProbe.callbacks.push(callback);
    return;
  }
  /* Nuova sonda anche se una precedente era fallita per un altro
     record: la chiave corrente decide. */
  sessionProbe.fallita = false;
  sessionProbe.key = "";
  var ack = sessionLastAck && sessionLastAck.verified
    ? sessionLastAck : sessionReadRecord();
  if(!ack){ callback(sessionHostInfo()); return; }
  sessionProbe.callbacks.push(callback);
  sessionStartProbe(ack);
  if(!sessionProbe.inCorso){
    sessionProbe.callbacks = [];
    callback(sessionHostInfo());
  }
}
if(sessionAckChannel){
  sessionAckChannel.addEventListener("message", function(e){
    var d = e.data || {};
    if(d.type === "braciere-host-ack-richiesta" ||
       d.type === "g30-stato-richiesta"){
      var payload = sessionAckPayload();
      if(payload && d.from !== sessionWindowId){
        publishSessionStatus();
        try{
          sessionAckChannel.postMessage({
            type: "braciere-host-ack", owner: payload.owner,
            epoch: payload.epoch, state: payload.state,
            code: payload.code, count: payload.count, ts: payload.ts
          });
        }catch(err){}
      }
      return;
    }
    if(d.type !== "braciere-host-ack" || !d.owner ||
       d.owner === sessionWindowId) return;
    var stato = BraciereSessionCore.normalizzaStatoHost(d.state);
    if(!stato) return;
    var ack = {
      owner: String(d.owner), epoch: +d.epoch || 0, state: stato,
      code: sessionNormalizeCode(d.code || ""),
      count: +d.count || 0, ts: +d.ts || Date.now(), verified: true
    };
    /* Ack di generazione vecchia dello stesso host: ignorato. */
    if(sessionLastAck && sessionLastAck.owner === ack.owner &&
       ack.epoch < sessionLastAck.epoch) return;
    sessionLastAck = ack;
    if(sessionProbe.key === sessionProbeKey(ack)){
      sessionProbe.inCorso = false;
      sessionProbe.fallita = false;
      if(sessionProbe.timer){
        clearTimeout(sessionProbe.timer);
        sessionProbe.timer = null;
      }
      var cbs = sessionProbe.callbacks;
      sessionProbe.callbacks = [];
      try{ renderDmSession(); }catch(err){}
      cbs.forEach(function(cb){
        try{ cb(sessionHostInfo()); }catch(err){}
      });
    }else{
      try{ renderDmSession(); }catch(err){}
    }
  });
}
function sessionHostInfo(now){
  now = (typeof now === "number") ? now : Date.now();
  var locale = sessionLocalHostState();
  if(locale){
    var dLocale = sessionDerivaHost({ locale: locale });
    return {
      state: dLocale.stato,
      code: dLocale.invitoValido ? dmSession.code : "",
      count: sessionPlayerList().length,
      here: true, remote: false, epoch: dmSession.epoch || 0,
      etaMs: 0, invitoValido: dLocale.invitoValido,
      avviaAbilitato: false, owner: sessionWindowId
    };
  }
  var record = sessionReadRecord();
  if(record && record.owner === sessionWindowId){
    /* Residuo di questa finestra (chiusura/re-registrazione):
       non è un host vivo, si pulisce. */
    sessionCleanupRecord(record.owner, record.epoch, record.ts);
    record = null;
  }
  var ack = null;
  [record, sessionLastAck].forEach(function(cand){
    if(cand && (!ack || cand.ts > ack.ts)) ack = cand;
  });
  if(!ack){
    return { state: "chiusa", code: "", count: 0, here: false,
             remote: false, epoch: 0, etaMs: null,
             invitoValido: false, avviaAbilitato: true, owner: "" };
  }
  var verified = !!(sessionLastAck && sessionLastAck.verified &&
    sessionLastAck.owner === ack.owner &&
    sessionLastAck.epoch === ack.epoch);
  var etaMs = Math.max(0, now - ack.ts);
  var key = sessionProbeKey(ack);
  if(!verified && sessionAckChannel &&
     etaMs <= BraciereSessionCore.HOST_SCADENZA_MS &&
     ack.state !== "chiusa" && ack.state !== "chiusura")
    sessionStartProbe(ack);
  else if(verified && etaMs > BraciereSessionCore.HOST_LIVE_MS &&
          now - sessionLastAckRequestAt > 10000)
    sessionRequestAck(); /* refresh ack host in background */
  var d = sessionDerivaHost({
    locale: null, ackStato: ack.state, ackEtaMs: etaMs,
    sondaInCorso: sessionProbe.key === key && sessionProbe.inCorso,
    sondaFallita: sessionProbe.key === key && sessionProbe.fallita
  });
  if(d.pulizia) sessionCleanupRecord(ack.owner, ack.epoch, ack.ts);
  return {
    state: d.stato,
    code: d.invitoValido ? ack.code : "",
    count: (d.stato === "attiva" || d.stato === "degradata")
      ? ack.count : 0,
    here: false, remote: d.stato !== "chiusa",
    epoch: ack.epoch, etaMs: etaMs,
    invitoValido: d.invitoValido,
    avviaAbilitato: d.avviaAbilitato, owner: ack.owner
  };
}
function remoteSessionStatus(){
  var info = sessionHostInfo();
  if(!info.remote || info.state === "recupero") return null;
  return {
    owner: info.owner, epoch: info.epoch, state: info.state,
    active: info.state === "attiva" || info.state === "degradata",
    code: info.code, count: info.count,
    ts: Date.now() - (info.etaMs || 0)
  };
}
function renderDmSession(){
  var off = $("#sessionOff"), on = $("#sessionOn");
  if(!off || !on) return;
  publishSessionStatus();
  var info = sessionHostInfo();
  var list = sessionPlayerList();
  off.hidden = info.here && (dmSession.active || dmSession.starting);
  on.hidden = !dmSession.active;
  if(dmSession.active){
    $("#sessionCode").textContent = info.invitoValido
      ? sessionFormatCode(info.code) : "";
    var hint = $("#sessionHint");
    if(hint) hint.textContent = info.state === "degradata"
      ? "Collegamento al servizio di incontro perso: riprovo da " +
        "solo, i già collegati restano dentro. Codice visibile con " +
        "avviso finché l'host non torna Attiva."
      : "I giocatori inquadrano il QR o aprono il link invito: " +
        "codice già inserito, collegamento diretto senza account " +
        "né impostazioni. Da rete dati può non passare se il NAT " +
        "blocca la diretta: stessa Wi-Fi o hotspot del telefono.";
  }
  var shownCount = info.here ? list.length : info.count;
  var jumpCount = $("#sessionJumpCount");
  if(jumpCount){
    var showCount = info.state === "attiva" || info.state === "degradata";
    jumpCount.hidden = !showCount;
    jumpCount.textContent = showCount
      ? " · " + shownCount + (shownCount === 1 ? " collegato" : " collegati")
      : "";
  }
  var remoteNote = $("#sessionRemoteNote");
  if(remoteNote){
    remoteNote.hidden = !info.remote;
    if(info.remote) remoteNote.textContent =
      BraciereSessionCore.statoHostTesto(info.state, info.etaMs) +
      (info.code ? " Codice " + sessionFormatCode(info.code) + "." : "") +
      (info.state === "attiva" || info.state === "avvio"
        ? " Gestiscila dalla finestra del DM; qui non ne parte una seconda."
        : " «Avvia sessione» resta raggiungibile qui e in Partita: " +
          "prima verifico che l'host non risponda davvero.");
  }
  var startBtn = $("#sessionStartBtn");
  if(startBtn) startBtn.disabled = !info.avviaAbilitato;
  $("#sessionCount").textContent = String(shownCount);
  $("#sessionNone").hidden = list.length > 0;
  $("#sessionPlayers").innerHTML = list.map(function(p){
    var since = new Date(p.since).toLocaleTimeString("it-IT",
      { hour: "2-digit", minute: "2-digit" });
    var opts = '<option value="">Nessun personaggio</option>' +
      (state.characters || []).map(function(c){
        return '<option value="' + esc(c.id) + '"' +
          (p.charId === c.id ? " selected" : "") + '>' + esc(c.name) + '</option>';
      }).join("");
    return '<li><span class="who">' + esc(p.name) +
      ' <small>dal ' + since + '</small>' +
      (p.charPickPending && !p.charId
        ? ' <small>· vuole un personaggio (vedi richieste)</small>' : '') +
      '</span>' +
      '<span class="session-assign">' +
      '<select data-assign="' + esc(p.connId) + '" aria-label="Personaggio di ' +
      esc(p.name) + '">' + opts + '</select>' +
      '<button type="button" class="btn small" data-lock="' + esc(p.connId) +
      '" aria-pressed="' + (p.locked ? "true" : "false") + '">' +
      (p.locked ? "Sblocca pedina" : "Blocca pedina") + '</button>' +
      '<button type="button" class="btn small danger" data-kick="' +
      esc(p.connId) + '">Espelli</button></span></li>';
  }).join("");
  /* 3.0.0 L: modalità scelta personaggio + richieste da confermare */
  if(typeof v22CharPickRenderModeControl === "function"){
    v22CharPickRenderModeControl($("#v22CharPickMode"),
      v22CharPickDmMode(), function(mode){
        v22CharPickDmSetMode(mode);
        showGlobalToast(mode === "dm"
          ? "Personaggi assegnati dal DM: i giocatori aspettano te."
          : mode === "libera"
            ? "Scelta libera attiva: chi entra sceglie e parte subito."
            : "Scelta con approvazione attiva: confermi tu le richieste.");
      });
    v22CharPickRenderDmRequests($("#v22CharPickRequests"),
      v22CharPickDmRequests(), {
        onApprove: v22CharPickDmApprove,
        onDeny: v22CharPickDmDeny
      });
  }
}
function sessionBufferedAmount(player){
  try{
    var dc = player.conn && player.conn.dataChannel;
    return dc && typeof dc.bufferedAmount === "number"
      ? dc.bufferedAmount : 0;
  }catch(e){ return 0; }
}
function sessionSend(player, msg){
  try{
    if(!player.conn || !player.conn.open) return;
    /* 2.1.0 backpressure: su rete mobile lenta uno snapshot pesante
       in coda blocca tutto il resto (tiri, ping, movimenti). Se il
       canale è già carico, lo snapshot si salta e si rimanda
       l'ultimo stato quando il canale si svuota. */
    if(msg && msg.t === "snapshot" &&
       sessionBufferedAmount(player) > 512 * 1024){
      player.snapPending = true;
      sessionSchedulePendingFlush();
      return;
    }
    player.conn.send(msg);
    if(msg && msg.t === "snapshot" && player._pendingImageKey != null){
      player.lastImageKey = player._pendingImageKey;
      player._pendingImageKey = null;
    }
  }catch(e){ /* la chiusura verrà rilevata da heartbeat/close */ }
}
var sessionPendingTimer = null;
function sessionSchedulePendingFlush(){
  if(sessionPendingTimer) return;
  sessionPendingTimer = setTimeout(function(){
    sessionPendingTimer = null;
    sessionFlushPendingSnapshots();
  }, 800);
}
function sessionFlushPendingSnapshots(){
  if(!dmSession.active || !dmSession.lastSnap) return;
  var stillPending = false;
  sessionPlayerList().forEach(function(p){
    if(!p.snapPending) return;
    if(sessionBufferedAmount(p) > 256 * 1024){
      stillPending = true;
      return;
    }
    p.snapPending = false;
    sessionSendSnapshotTo(p);
  });
  if(stillPending) sessionSchedulePendingFlush();
}
/* Snapshot di rete per un giocatore: immagine mappa solo quando cambia
   (il giocatore riusa l'ultima ricevuta), ritratti tagliati se il
   pacchetto è enorme. Il contenuto resta quello sanificato. */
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
/* 2.0: pacchetto personale del giocatore: personaggio assegnato,
   permesso di movimento e scheda propria in sola lettura. Mai schede
   altrui, note, spilli o HP esatti dei mostri. */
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
function sessionBroadcastSnapshot(snap, fp){
  if(!dmSession.active) return;
  if(fp !== null && fp === dmSession.lastFp && dmSession.lastSnap) return;
  dmSession.lastFp = fp;
  dmSession.lastSnap = snap;
  /* coalescing: raffiche di modifiche (drag, pennellate) = un invio */
  if(dmSession.broadcastTimer) return;
  dmSession.broadcastTimer = setTimeout(function(){
    dmSession.broadcastTimer = null;
    if(!dmSession.active || !dmSession.lastSnap) return;
    dmSession.seq++;
    sessionPlayerList().forEach(function(p){
      sessionSend(p, { v: SESSION_PROTO, t: "snapshot",
        seq: dmSession.seq,
        snap: sessionNetSnapshot(p, sessionPersonalize(p, dmSession.lastSnap)) });
    });
  }, 50);
}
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
/* Tiro chiesto da un giocatore: validato ed estratto dal DM. */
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
/* 2.0: il giocatore muove SOLO la pedina assegnata dal DM.
   Validazione: assegnazione, blocchi, limiti mappa, frequenza,
   distanza massima per mossa se il DM l'ha impostata. */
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
function sessionDropPlayer(connId, silent){
  var player = dmSession.players[connId];
  if(!player) return;
  delete dmSession.players[connId];
  sessionDiagLog("DM", player.hello
    ? "Un giocatore si è scollegato."
    : "Tentativo giocatore chiuso prima dell'hello (canale mai aperto o hello mai arrivato).");
  if(player.hello && !silent)
    showGlobalToast(player.name + " si è scollegato dalla sessione giocatori.");
  if(typeof v22CharPickDmAfterDrop === "function")
    v22CharPickDmAfterDrop();
  renderDmSession();
}
function startDmSession(code, mode, internal){
  /* mode ignorato di proposito (compatibilità chiamate vecchie): il
     DM resta SEMPRE strategia diretta completa. Avvia è sempre
     raggiungibile: con host remoto Attiva/Avvio verificato non si
     parte una seconda sessione; Degradata/Recupero si sonda prima
     l'host e, senza risposta, si pulisce e si avvia da qui. */
  mode = 0;
  if(dmSession.active || dmSession.starting) return;
  if(!internal){
    var info = sessionHostInfo();
    if(info.remote && (info.state === "attiva" || info.state === "avvio")){
      sessionStatus("Sessione già attiva in un'altra finestra di " +
        "Braciere: gestiscila da lì, qui non ne parte una seconda.", "err");
      renderDmSession();
      return;
    }
    if(info.remote){
      sessionStatus("Verifico se l'host precedente risponde ancora…");
      sessionProbeHost(function(info2){
        if(info2.remote && (info2.state === "attiva" ||
                            info2.state === "avvio")){
          sessionStatus("L'host precedente è vivo in un'altra " +
            "finestra: gestisci la sessione da lì.", "err");
          renderDmSession();
          return;
        }
        startDmSession(code, 0, true);
      });
      return;
    }
  }
  if(!sessionPeerAvailable()){
    sessionStatus(sessionNoWebRtcMessage(), "err");
    return;
  }
  dmSession.mode = 0;
  dmSession.starting = true;
  dmSession.brokerDown = false;
  dmSession.closing = false;
  if(!code){
    var prevRecord = sessionReadRecord();
    dmSession.epoch = Math.max(dmSession.epoch || 0,
      prevRecord ? prevRecord.epoch || 0 : 0) + 1;
    dmSession.startRetries = 0;
    dmSession.brokerRetries = 0;
    dmSession.iceFailures = 0;
    sessionDiagReset("DM");
  }
  dmSession.code = code || sessionRandomCode();
  dmSession.blocked = dmSession.preserveBlocked || {};
  dmSession.preserveBlocked = null;
  if(dmSession.preserveDiagOnce){
    dmSession.preserveDiagOnce = false;
    sessionDiagMark("DM", "broker", "in-corso",
      "Re-registrazione pulita in corso…");
  }else{
    sessionDiagAttempt("DM", dmSession.brokerRetries + 1, 0);
  }
  dmSession.lastFp = null;
  dmSession.lastSnap = null;
  var gen = ++dmSession.gen;
  renderDmSession();
  sessionStatus("Avvio sessione: contatto il servizio di incontro…");
  publishSessionStatus(); /* Avvio: nessun codice esposto */
  sessionDiagLog("DM", "Avvio sessione diretta zero-config " +
    "(PeerJS solo segnalazione, STUN solo scoperta indirizzi).");
  Promise.all([sessionPeerId(dmSession.code),
               sessionPeerOptions(0, "DM")])
  .then(function(res){
    if(!dmSession.starting || gen !== dmSession.gen) return;
    var peerId = res[0], options = res[1];
    sessionDiagLog("DM",
      "Id di incontro derivato dal codice (uguale su ogni dispositivo).");
    var peer;
    try{ peer = new window.Peer(peerId, options); }
    catch(e){
      dmSession.starting = false;
      sessionDiagLog("DM", "Creazione Peer fallita: " + e.message);
      sessionStatus("Sessione non avviata: " + e.message, "err");
      renderDmSession();
      return;
    }
    dmSession.peer = peer;
    var opened = false;
    /* fase broker: 10 secondi, poi si riprova SENZA cambiare
       strategia (il broker non c'entra con l'ICE) */
    var brokerTimer = setTimeout(function(){
      if(opened || gen !== dmSession.gen || !dmSession.starting) return;
      sessionDiagFail("DM", "broker", "broker-timeout",
        "Il servizio di incontro non ha confermato la registrazione.");
      sessionDiagLog("DM", "Timeout broker (10s): il servizio di " +
        "incontro non ha confermato la registrazione.");
      try{ peer.destroy(); }catch(e){}
      if(dmSession.peer === peer) dmSession.peer = null;
      dmSession.starting = false;
      sessionDmRetryOrFail(gen, mode,
        "il servizio di collegamento non risponde");
    }, 10000);
    peer.on("open", function(){
      opened = true;
      clearTimeout(brokerTimer);
      if(gen !== dmSession.gen) return;
      dmSession.starting = false;
      dmSession.active = true;
      dmSession.brokerDown = false;
      dmSession.startRetries = 0;
      dmSession.brokerRetries = 0;
      renderDmSession();
      sessionDiagMark("DM", "broker", "ok",
        "Servizio di incontro raggiunto.");
      sessionDiagMark("DM", "id", "ok",
        "Codice registrato: sessione in attesa dei giocatori.");
      sessionDiagLog("DM",
        "Registrato sul broker: in attesa dei giocatori.");
      sessionStatus("Sessione attiva: manda il codice al gruppo. " +
        "Tieni aperta questa finestra finché giocate.", "ok");
      try{ publishPlayerSnapshot(true); }catch(e){}
    });
    peer.on("connection", function(conn){
      var player = {
        conn: conn, connId: conn.connectionId || uid(),
        hello: false, name: "", clientId: "", since: Date.now(),
        lastSeen: Date.now(), msgTimes: [], lastRollAt: 0,
        lastImageKey: "", charId: "", locked: false, lastMoveAt: 0,
        helloTimer: null, snapPending: false
      };
      dmSession.players[player.connId] = player;
      sessionDiagLog("DM", "Tentativo di un giocatore ricevuto dal " +
        "broker: negozio la strada di rete (ICE)…");
      sessionDiagMark("DM", "canale", "in-corso",
        "Giocatore trovato dal broker: negozio la strada di rete…");
      sessionWatchIce(conn, "DM", "Giocatore", function(why){
        sessionDmOnIceFail(player, why);
      });
      /* 2.1.0: l'hello si aspetta 30s da quando il CANALE è aperto,
         non dall'offerta: con NAT lento/CGNAT la negoziazione ICE
         può prendere parecchi secondi e prima chiudevamo noi. */
      conn.on("open", function(){
        sessionDiagMark("DM", "canale", "ok", "Canale dati aperto.");
        sessionDiagMark("DM", "ice", "ok",
          "Strada di rete trovata (canale aperto).");
        sessionDiagLog("DM", "Canale dati aperto col giocatore: " +
          "aspetto l'hello (max 30s).");
        player.helloTimer = setTimeout(function(){
          if(dmSession.players[player.connId] === player && !player.hello){
            sessionDiagLog("DM", "Hello mai arrivato entro 30s dal " +
              "canale aperto: chiudo questo tentativo.");
            try{ conn.close(); }catch(e){}
            sessionDropPlayer(player.connId, true);
          }
        }, 30000);
      });
      /* canale mai aperto entro 45s: tentativo morto, libera posto */
      setTimeout(function(){
        if(dmSession.players[player.connId] === player &&
           !player.hello && !conn.open){
          sessionDiagLog("DM", "Canale mai aperto entro 45s " +
            "(ICE non è riuscito): chiudo il tentativo.");
          try{ conn.close(); }catch(e){}
          sessionDropPlayer(player.connId, true);
        }
      }, 45000);
      conn.on("data", function(data){
        try{ sessionHandlePlayerData(player, data); }
        catch(e){ /* messaggio malformato: ignorato, mai un crash del DM */ }
      });
      conn.on("close", function(){ sessionDropPlayer(player.connId); });
      conn.on("error", function(err){
        sessionDiagLog("DM", "Errore canale giocatore: " +
          (err && err.type ? err.type : "rete") + ".");
        sessionDropPlayer(player.connId, true);
      });
    });
    peer.on("disconnected", function(){
      if(!dmSession.active) return;
      dmSession.brokerDown = true; /* Degradata, codice con avviso */
      publishSessionStatus();
      renderDmSession();
      sessionDiagLog("DM", "Broker scollegato: stato Degradata, " +
        "riconnetto (i giocatori già dentro restano collegati).");
      sessionStatus("Collegamento al servizio di incontro perso: " +
        "riprovo da solo. I giocatori già collegati restano connessi.", "err");
      try{ peer.reconnect(); }catch(e){}
    });
    peer.on("error", function(err){
      var type = err && err.type ? err.type : "";
      sessionDiagLog("DM", "Errore Peer: " + (type || "sconosciuto") +
        (err && err.message ? " — " + String(err.message).slice(0, 120) : "") + ".");
      if(type === "unavailable-id" && dmSession.starting){
        /* codice ancora registrato (sessione precedente non scaduta):
           riprova qualche volta, poi chiedi un nuovo codice */
        clearTimeout(brokerTimer);
        if(dmSession.startRetries < 3){
          dmSession.startRetries++;
          try{ peer.destroy(); }catch(e){}
          dmSession.peer = null;
          dmSession.starting = false;
          var retryCode = dmSession.code;
          sessionDiagFail("DM", "id", "unavailable-id",
            "Codice ancora registrato: riprovo tra poco.");
          setTimeout(function(){
            if(gen === dmSession.gen) startDmSession(retryCode, 0, true);
          }, 2500);
          sessionStatus("Il codice risulta ancora occupato: riprovo…");
          return;
        }
        dmSession.starting = false;
        dmSession.active = false;
        sessionStatus("Questo codice è ancora occupato da una sessione " +
          "precedente: rigenera il codice e riprova.", "err");
        renderDmSession();
        return;
      }
      if(type === "peer-unavailable") return; /* un giocatore è sparito */
      if(dmSession.starting){
        clearTimeout(brokerTimer);
        try{ peer.destroy(); }catch(e){}
        if(dmSession.peer === peer) dmSession.peer = null;
        dmSession.starting = false;
        sessionDmRetryOrFail(gen, mode,
          "non riesco a raggiungere il servizio di collegamento");
      }else if(dmSession.active){
        dmSession.brokerDown = true;
        publishSessionStatus();
        renderDmSession();
        sessionStatus("Problema di collegamento della sessione (" +
          (type || "rete") + "): i giocatori potrebbero dover " +
          "riconnettersi. Se persiste, chiudi e riavvia la sessione.", "err");
      }
    });
    if(!dmSession.heartbeatTimer){
      dmSession.heartbeatTimer = setInterval(function(){
        if(!dmSession.active) return;
        var now = Date.now();
        Object.keys(dmSession.players).forEach(function(k){
          var p = dmSession.players[k];
          if(p.hello && now - p.lastSeen > 45000){
            try{ p.conn.close(); }catch(e){}
            sessionDropPlayer(k);
          }
        });
        sessionFlushPendingSnapshots();
      }, 10000);
    }
  });
}
/* Avvio DM fallito lato broker: riprova diretta completa con
   attesa crescente, poi errore preciso con diagnostica copiabile.
   A esaurimento lo stato torna Chiusa: Avvia di nuovo abilitato. */
function sessionDmRetryOrFail(gen, mode, why){
  if(gen !== dmSession.gen) return;
  dmSession.brokerRetries++;
  var decision = BraciereSessionCore.dmRetryDecision({
    attempt: dmSession.brokerRetries, maxAttempts: 4 });
  if(decision.shouldRetry){
    sessionDiagLog("DM", "Riprovo la registrazione tra " +
      Math.round(decision.delayMs / 1000) +
      " s, stessa strategia «diretta» (tentativo " +
      (dmSession.brokerRetries + 1) + " di 4)…");
    sessionStatus("Avvio non riuscito (" + why + "): riprovo tra " +
      Math.round(decision.delayMs / 1000) + " secondi…");
    var code = dmSession.code;
    setTimeout(function(){
      if(gen === dmSession.gen) startDmSession(code, 0, true);
    }, decision.delayMs);
    return;
  }
  sessionDiagLog("DM", "Avvio fallito dopo 4 tentativi: " + why + ".");
  dmSession.starting = false;
  dmSession.active = false;
  dmSession.code = "";
  publishSessionStatus();
  sessionStatus("Sessione non avviata: " + why + " (serve internet). " +
    "Stato Chiusa: puoi riprovare con «Avvia sessione». Apri " +
    "«Diagnostica collegamento» e copia il log se ti serve aiuto.", "err");
  renderDmSession();
}
/* ICE fallito lato DM su un tentativo giocatore (evidenza ICE vera,
   non broker): chiudi quel tentativo; se nessun giocatore è dentro,
   re-registrazione pulita con lo stesso codice e raccolta diretta
   fresca. Con giocatori dentro non si tocca nulla. */
function sessionDmOnIceFail(player, why){
  if(!dmSession.active) return;
  dmSession.iceFailures++;
  sessionDiagLog("DM", "ICE fallito con un giocatore (" + why +
    ", fallimento n. " + dmSession.iceFailures + "): " +
    BraciereSessionCore.direttoFallitoTesto());
  if(player && !player.hello){
    try{ player.conn.close(); }catch(e){}
    sessionDropPlayer(player.connId, true);
  }
  if(sessionPlayerList().length > 0) return;
  if(dmSession.reregisterTimer) return;
  var wait = Math.max(2500,
    20000 - (Date.now() - dmSession.lastReregisterAt));
  sessionStatus("Un giocatore non è riuscito a raggiungere questa " +
    "rete in diretta (NAT/CGNAT): re-registro la sessione pulita " +
    "tra pochi secondi, stesso codice. Se si ripete: stessa Wi-Fi, " +
    "hotspot del telefono, o copia la diagnostica.", "err");
  dmSession.reregisterTimer = setTimeout(function(){
    dmSession.reregisterTimer = null;
    if(!dmSession.active || sessionPlayerList().length > 0) return;
    /* negoziazione fresca in corso: non ucciderla, ricontrolla */
    var negotiating = Object.keys(dmSession.players).some(function(k){
      var p = dmSession.players[k];
      return p && !p.hello && Date.now() - p.since < 10000;
    });
    if(negotiating){
      dmSession.reregisterTimer = setTimeout(function(){
        dmSession.reregisterTimer = null;
        sessionDmOnIceFail(null, "re-registrazione rimandata");
      }, 5000);
      return;
    }
    var code = dmSession.code;
    dmSession.preserveBlocked = dmSession.blocked;
    dmSession.preserveDiagOnce = true;
    dmSession.lastReregisterAt = Date.now();
    sessionDiagLog("DM", "Re-registrazione pulita dopo fallimento " +
      "ICE: stesso codice, raccolta diretta fresca.");
    dmSession.gen++;
    Object.keys(dmSession.players).forEach(function(k){
      try{ dmSession.players[k].conn.close(); }catch(e){}
    });
    dmSession.players = {};
    if(dmSession.peer){
      try{ dmSession.peer.destroy(); }catch(e){}
      dmSession.peer = null;
    }
    dmSession.active = false;
    dmSession.starting = false;
    dmSession.brokerRetries = 0;
    setTimeout(function(){ startDmSession(code, 0, true); }, 800);
  }, wait);
}
function stopDmSession(reason, keepCode){
  var wasActive = dmSession.active || dmSession.starting;
  if(wasActive){
    dmSession.closing = true; /* Chiusura: codice subito non valido */
    publishSessionStatus();
  }
  /* Blocco net: libera il motore v5 legato a questa sessione. */
  if(typeof window !== "undefined" && window.BraciereBridge &&
       BraciereBridge.net)
    BraciereBridge.net.chiudiSessione(dmSession);
  dmSession.gen++; /* invalida avvii/retry in volo */
  if(dmSession.reregisterTimer){
    clearTimeout(dmSession.reregisterTimer);
    dmSession.reregisterTimer = null;
  }
  if(!keepCode){
    dmSession.brokerRetries = 0;
    dmSession.iceFailures = 0;
  }
  if(dmSession.broadcastTimer){
    clearTimeout(dmSession.broadcastTimer);
    dmSession.broadcastTimer = null;
  }
  sessionPlayerList().forEach(function(p){
    sessionSend(p, { v: SESSION_PROTO, t: "closed", reason: reason || "" });
  });
  Object.keys(dmSession.players).forEach(function(k){
    try{ dmSession.players[k].conn.close(); }catch(e){}
  });
  dmSession.players = {};
  if(dmSession.peer){
    try{ dmSession.peer.destroy(); }catch(e){}
    dmSession.peer = null;
  }
  dmSession.active = false;
  dmSession.starting = false;
  dmSession.brokerDown = false;
  dmSession.closing = false;
  dmSession.lastFp = null;
  dmSession.lastSnap = null;
  if(!keepCode) dmSession.code = "";
  publishSessionStatus(); /* rimuove il record: stato Chiusa */
  renderDmSession();
  if(wasActive && !keepCode)
    sessionStatus("Sessione chiusa: i giocatori sono stati scollegati.");
}
function kickPlayer(connId){
  var player = dmSession.players[connId];
  if(!player) return;
  /* Blocco net: «Espelli» della scheda Partita esistente = banna nel
   * motore v5 (solo se un contesto v5 esiste; flag spento = nulla). */
  if(typeof window !== "undefined" && window.BraciereBridge &&
       BraciereBridge.net)
    BraciereBridge.net.controlloPartita(
      dmSession, player, "banna", sessionSend);
  if(player.clientId) dmSession.blocked[player.clientId] = true;
  sessionSend(player, { v: SESSION_PROTO, t: "kicked" });
  var name = player.name;
  setTimeout(function(){ try{ player.conn.close(); }catch(e){} }, 300);
  sessionDropPlayer(connId, true);
  showGlobalToast(name + " è stato espulso dalla sessione giocatori.");
}
/* Verifica locale del collegamento diretto: WebRTC, broker di
   segnalazione e raccolta ICE vera (host/srflx via STUN, errori).
   Nessun relay da configurare o provare. */
function sessionSelfTest(){
  var out = $("#sessionSelfTestResult");
  var lines = [];
  function report(ok, label, detail){
    var line = (ok ? "OK" : "KO") + " · " + label +
      (detail ? ": " + detail : "");
    lines.push(line);
    sessionDiagLog("DM", "Autoverifica: " + line);
    var diag = sessionDiagStruct("DM");
    if(diag) diag.selfTest = lines.slice();
    if(out) out.textContent = lines.join("\n");
  }
  function finish(){
    if(out) out.textContent = lines.join("\n");
    var bad = lines.some(function(x){ return x.indexOf("KO") === 0; });
    if(typeof showGlobalToast === "function")
      showGlobalToast("Verifica collegamento completata: " +
        (bad ? "ci sono problemi (dettagli sotto)." : "tutto pronto."),
        bad);
  }
  var hasPeer = typeof window.Peer === "function";
  report(hasPeer, "Libreria PeerJS caricata");
  var hasRtc = typeof window.RTCPeerConnection === "function";
  report(hasRtc, "WebRTC disponibile nel motore dell'app",
    typeof isTauri === "function" && isTauri() ? "app desktop" : "browser");
  if(typeof navigator !== "undefined")
    report(navigator.onLine !== false, "Rete dichiarata online");
  report(true, "Collegamento diretto zero-config",
    "nessun account, nessun relay da impostare");
  if(!hasPeer || !hasRtc){ finish(); return; }
  var brokerDone = false, iceDone = false;
  var maybeFinish = function(){
    if(brokerDone && iceDone) finish();
  };
  /* broker */
  var ws = null;
  var brokerTimer = setTimeout(function(){
    if(brokerDone) return;
    brokerDone = true;
    report(false, "Contatto broker PeerJS (0.peerjs.com)",
      "nessuna risposta entro 6 secondi");
    try{ ws && ws.close(); }catch(e){}
    maybeFinish();
  }, 6000);
  try{
    var id = "braciere-selftest-" + Date.now().toString(36);
    ws = new WebSocket("wss://0.peerjs.com:443/peerjs?key=peerjs&id=" +
      encodeURIComponent(id) + "&token=" +
      Math.random().toString(36).slice(2, 12) + "&version=1.5.5");
    ws.onopen = function(){
      if(brokerDone) return;
      brokerDone = true;
      clearTimeout(brokerTimer);
      report(true, "Contatto broker PeerJS (0.peerjs.com)");
      try{ ws.close(); }catch(e){}
      maybeFinish();
    };
    ws.onerror = function(){
      if(brokerDone) return;
      brokerDone = true;
      clearTimeout(brokerTimer);
      report(false, "Contatto broker PeerJS (0.peerjs.com)",
        "WebSocket bloccato o rete assente");
      maybeFinish();
    };
  }catch(e){
    brokerDone = true;
    clearTimeout(brokerTimer);
    report(false, "Contatto broker PeerJS (0.peerjs.com)",
      e.message || "errore");
  }
  /* raccolta ICE con la stessa lista del collegamento vero */
  sessionPeerOptions(0, "DM").then(function(options){
    var servers = options && options.config
      ? options.config.iceServers : [];
    return BraciereSessionCore.gatherIceCandidates({
      iceServers: servers, timeoutMs: 9000 });
  }).then(function(r){
    iceDone = true;
    var diag = sessionDiagStruct("DM");
    if(diag && typeof v22DiagCandidate === "function"){
      Object.keys(r.counts).forEach(function(typ){
        for(var i = 0; i < r.counts[typ]; i++)
          v22DiagCandidate(diag, typ);
      });
      r.errors.forEach(function(e){
        if(typeof v22DiagCandidateError === "function")
          v22DiagCandidateError(diag, e.code, e.host);
      });
    }
    report(r.counts.host + r.counts.srflx > 0,
      "Raccolta candidati ICE diretti",
      BraciereSessionCore.candidateSummary(r.counts) +
      (r.gathered ? "" : " (raccolta non completata entro 9 s)"));
    report(r.counts.srflx > 0, "Indirizzo pubblico via STUN (srflx)",
      r.counts.srflx > 0
        ? "srflx ×" + r.counts.srflx + ": la diretta tra reti diverse " +
          "può passare (dipende anche dal NAT del giocatore)"
        : "nessun srflx: da questa rete la diretta tra reti diverse " +
          "può non passare; stessa Wi-Fi o hotspot del telefono");
    if(r.errors.length)
      report(false, "Errori candidato ICE",
        r.errors.map(function(e){
          return e.code + (e.host ? " da " + e.host : "");
        }).join("; "));
    maybeFinish();
  }).catch(function(e){
    iceDone = true;
    report(false, "Raccolta candidati ICE", e.message || "errore");
    maybeFinish();
  });
}
function initDmSessionUI(){
  var startBtn = $("#sessionStartBtn");
  if(!startBtn) return;
  var diagCopy = $("#sessionDiagCopy");
  if(diagCopy) diagCopy.addEventListener("click", sessionDiagCopy);
  var selfTestBtn = $("#sessionSelfTestBtn");
  if(selfTestBtn) selfTestBtn.addEventListener("click", sessionSelfTest);
  /* Pulizia configurazione relay legacy: mai letta, mai chiesta. */
  try{
    BraciereSessionCore.pulisciConfigRelayLegacy(window.localStorage);
  }catch(e){}
  sessionDiagRender();
  startBtn.addEventListener("click", function(){ startDmSession(); });
  $("#sessionStopBtn").addEventListener("click", function(){
    confirmDialog("Chiudere la sessione giocatori?",
      "Tutti i giocatori collegati verranno scollegati e il codice " +
      "smetterà di funzionare.",
      "Chiudi sessione").then(function(ok){ if(ok) stopDmSession(); });
  });
  $("#sessionRegenBtn").addEventListener("click", function(){
    confirmDialog("Rigenerare il codice?",
      "I giocatori collegati verranno scollegati e dovranno rientrare " +
      "con il nuovo codice. Quello vecchio smette subito di " +
      "funzionare.",
      "Rigenera codice").then(function(ok){
        if(!ok) return;
        stopDmSession("codice-cambiato", true);
        setTimeout(function(){ startDmSession(); }, 600);
      });
  });
  $("#sessionCopyBtn").addEventListener("click", function(){
    var text = sessionFormatCode(dmSession.code);
    var done = function(){
      showGlobalToast("Codice sessione copiato: mandalo al gruppo, " +
        "lo inseriscono nella pagina Sessione di Braciere (braciere/sessione/).");
    };
    var fail = function(){
      showGlobalToast("Copia automatica non riuscita: copia a mano " +
        "il codice " + text + ".", true);
    };
    if(navigator.clipboard && navigator.clipboard.writeText){
      navigator.clipboard.writeText(text).then(done, fail);
    }else{
      try{
        var ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed"; ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.focus(); ta.select();
        var ok = document.execCommand("copy");
        document.body.removeChild(ta);
        if(ok) done(); else fail();
      }catch(e){ fail(); }
    }
  });
  $("#sessionPlayers").addEventListener("click", function(e){
    var btn = e.target.closest ? e.target.closest("[data-kick]") : null;
    if(btn){ kickPlayer(btn.getAttribute("data-kick")); return; }
    var lock = e.target.closest ? e.target.closest("[data-lock]") : null;
    if(lock){
      var p = dmSession.players[lock.getAttribute("data-lock")];
      if(p){
        p.locked = !p.locked;
        renderDmSession();
        dmSession.lastFp = null;
        publishPlayerSnapshot(true);
        showGlobalToast(p.locked
          ? "Pedina di " + p.name + " bloccata."
          : "Pedina di " + p.name + " sbloccata.");
      }
    }
  });
  $("#sessionPlayers").addEventListener("change", function(e){
    var sel = e.target.closest ? e.target.closest("[data-assign]") : null;
    if(!sel) return;
    var p = dmSession.players[sel.getAttribute("data-assign")];
    if(!p) return;
    p.charId = sel.value || "";
    /* un personaggio a un solo giocatore */
    if(p.charId) Object.keys(dmSession.players).forEach(function(k){
      var o = dmSession.players[k];
      if(o !== p && o.charId === p.charId) o.charId = "";
    });
    if(typeof v22CharPickDmAfterManualAssign === "function")
      v22CharPickDmAfterManualAssign(p);
    renderDmSession();
    dmSession.lastFp = null;
    publishPlayerSnapshot(true);
    var c = (state.characters || []).filter(function(x){
      return x.id === p.charId; })[0];
    showGlobalToast(c
      ? p.name + " ora muove " + c.name + " e ne vede la scheda."
      : p.name + " non ha più un personaggio assegnato.");
  });
  var moveLockEl = $("#sessionMoveLock");
  if(moveLockEl) moveLockEl.addEventListener("change", function(){
    dmSession.moveLock = !!moveLockEl.checked;
    dmSession.lastFp = null;
    publishPlayerSnapshot(true);
    showGlobalToast(dmSession.moveLock
      ? "Movimento pedine bloccato per tutti i giocatori."
      : "Movimento pedine sbloccato.");
  });
  var moveLimitEl = $("#sessionMoveLimit");
  if(moveLimitEl) moveLimitEl.addEventListener("change", function(){
    dmSession.moveLimit = parseInt(moveLimitEl.value, 10) || 0;
  });
  /* 2.1.0 fix: da Mappa il pulsante deve rispondere sempre.
     Prima, su desktop, cambiava solo la scheda nel pannello laterale:
     con pannello collassato non si vedeva nulla, e nella finestra
     Mappa staccata setTab/setView sono bloccati per design (pulsante
     morto). Ora: finestra principale -> sezione Archivio intera con
     la card in vista; finestra staccata -> card in overlay sopra la
     mappa (stesso nodo, torna al suo posto alla chiusura). */
  var sessionCardHome = null;
  function closeSessionOverlay(){
    var overlay = $("#sessionOverlay"), card = $("#sessionCard");
    if(!overlay || overlay.hidden) return;
    overlay.hidden = true;
    if(card && sessionCardHome && sessionCardHome.parent)
      sessionCardHome.parent.insertBefore(card, sessionCardHome.next);
    sessionCardHome = null;
    var jumpBtn = $("#sessionJumpBtn");
    if(jumpBtn) jumpBtn.focus();
  }
  function openSessionCard(){
    renderDmSession();
    if(window.__BRACIERE_PANEL_MODE__){
      var overlay = $("#sessionOverlay"), card = $("#sessionCard"),
          slot = $("#sessionOverlaySlot");
      if(overlay && card && slot){
        if(!sessionCardHome)
          sessionCardHome = { parent: card.parentNode, next: card.nextSibling };
        slot.appendChild(card);
        overlay.hidden = false;
        overlay.scrollTop = 0;
        var closeBtn = $("#sessionOverlayClose");
        if(closeBtn) closeBtn.focus();
        return;
      }
    }
    setView("archivio");
    setTimeout(function(){
      var card2 = $("#sessionCard");
      if(card2) card2.scrollIntoView({ block: "start" });
    }, 120);
  }
  window.__braciereOpenSessionCard = openSessionCard;
  var jump = $("#sessionJumpBtn");
  if(jump) jump.addEventListener("click", openSessionCard);
  var overlayClose = $("#sessionOverlayClose");
  if(overlayClose) overlayClose.addEventListener("click", closeSessionOverlay);
  var sessionOverlay = $("#sessionOverlay");
  if(sessionOverlay) sessionOverlay.addEventListener("click", function(e){
    if(e.target === sessionOverlay) closeSessionOverlay();
  });
  document.addEventListener("keydown", function(e){
    if(e.key === "Escape" && sessionOverlay && !sessionOverlay.hidden){
      e.preventDefault(); e.stopPropagation(); closeSessionOverlay();
    }
  }, true);
  /* Stato unico aggiornato anche nelle finestre vista: battito
     host, ack canale, età -> degradata/recupero/chiusa da sole. */
  window.addEventListener("storage", function(e){
    if(e.key === SESSION_STATUS_KEY) renderDmSession();
  });
  setInterval(function(){
    if(sessionLocalHostState()){ publishSessionStatus(); return; }
    var info = sessionHostInfo();
    var sig = info.state + ":" + info.owner + ":" + info.epoch + ":" +
      info.count + ":" + info.code;
    if(sig !== sessionRemoteSig){ sessionRemoteSig = sig; renderDmSession(); }
  }, 1000);
  function refreshSessionHeartbeat(){
    if(dmSession.active || dmSession.starting) publishSessionStatus();
  }
  window.addEventListener("focus", refreshSessionHeartbeat);
  document.addEventListener("visibilitychange", function(){
    if(document.visibilityState === "visible") refreshSessionHeartbeat();
  });
  window.addEventListener("beforeunload", function(){
    if(dmSession.active) stopDmSession("dm-chiuso");
  });
  renderDmSession();
}

