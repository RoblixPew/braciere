/* ---------- lato giocatore collegato ---------- */
var joinState = {
  started: false, peer: null, conn: null, code: "", name: "",
  clientId: "", screen: null, welcomed: false, stopped: false,
  attempts: 0, modeAttempts: 0, reconnectTimer: null, pingTimer: null,
  lastMsgAt: 0, lastSnap: null, lastSeq: 0, connecting: false,
  offline: false,
  gen: 0 /* generazione: gli eventi di tentativi vecchi si ignorano */
};
function joinStatus(msg, kind){
  var el = $("#joinStatus");
  if(el){
    el.textContent = msg || "";
    el.className = "join-status" + (kind ? " " + kind : "");
  }
}
function joinPill(text, kind){
  var pill = $("[data-conn-pill]");
  if(!pill) return;
  pill.className = "conn-pill" + (kind ? " " + kind : "");
  $("[data-conn-txt]", pill).textContent = text;
}
function joinClientId(){
  try{
    var id = window.localStorage.getItem(SESSION_CLIENT_KEY);
    if(!id){
      id = "g" + Date.now().toString(36) +
        Math.random().toString(36).slice(2, 12);
      window.localStorage.setItem(SESSION_CLIENT_KEY, id);
    }
    return id;
  }catch(e){
    return "g" + Math.random().toString(36).slice(2, 14);
  }
}
function joinShowScreen(){
  $("#joinScreen").hidden = true;
  var root = $("#playerWindow");
  root.hidden = false;
  if(!joinState.screen){
    joinState.screen = buildPlayerScreen(root, {
      closable: false, join: true,
      onRoll: function(formula, name){ joinSendRoll(formula, name); },
      onMove: function(x, y, final){ joinSendMove(x, y, final); },
      onLeave: function(){
        joinStop("Sei uscito dalla sessione. Puoi rientrare con " +
          "nome e codice qui sotto.", false);
      }
    });
    renderPlayerWaiting(joinState.screen);
  }
}
function joinSendRoll(formula, name){
  if(!joinState.conn || !joinState.conn.open || !joinState.welcomed){
    joinPill("Non collegato: tiro non inviato", "off");
    return;
  }
  try{
    joinState.conn.send({ v: SESSION_PROTO, t: "roll",
      formula: String(formula || "").slice(0, 40),
      name: cleanRollName(name) });
    joinPill("Tiro inviato…", "");
  }catch(e){
    joinPill("Tiro non inviato: connessione assente", "off");
  }
}
function joinSendMove(x, y, final){
  if(!joinState.conn || !joinState.conn.open || !joinState.welcomed) return;
  try{
    joinState.conn.send({ v: SESSION_PROTO, t: "move",
      x: Math.round(x), y: Math.round(y), final: !!final });
  }catch(e){}
}
function joinApplySnapshot(msg){
  var snap = msg.snap;
  if(!snap || typeof snap !== "object" || !snap.map) return;
  if(msg.seq && msg.seq < joinState.lastSeq) return;
  if(msg.seq) joinState.lastSeq = msg.seq;
  /* immagine mappa non ritrasmessa: riusa l'ultima ricevuta */
  if(snap.map.imageOmittedNet && joinState.lastSnap &&
     joinState.lastSnap.map && joinState.lastSnap.map.image){
    snap.map.image = joinState.lastSnap.map.image;
    delete snap.map.imageOmittedNet;
  }
  joinState.lastSnap = snap;
  joinShowScreen();
  try{ renderPlayerScreen(joinState.screen, snap); }
  catch(e){ /* resta l'ultimo snapshot buono */ }
  if(typeof v22CharPickJoinSyncSnapshot === "function")
    v22CharPickJoinSyncSnapshot(snap);
}
function joinStop(message, isErr){
  joinState.gen++;
  joinState.stopped = true;
  joinState.welcomed = false;
  clearTimeout(joinState.reconnectTimer);
  clearInterval(joinState.pingTimer);
  if(joinState.conn){ try{ joinState.conn.close(); }catch(e){} }
  if(joinState.peer){ try{ joinState.peer.destroy(); }catch(e){} }
  joinState.conn = null;
  joinState.peer = null;
  joinState.connecting = false;
  if(typeof v22CharPickJoinReset === "function") v22CharPickJoinReset();
  $("#playerWindow").hidden = true;
  $("#joinScreen").hidden = false;
  var btn = $("#joinBtn");
  if(btn) btn.disabled = false;
  joinStatus(message, isErr ? "err" : "");
}
function joinScheduleReconnect(reason, phase){
  /* La strategia ICE avanza solo su evidenza ICE/canale: un timeout
     broker o un DM non trovato non devono bruciare il tentativo
     relay forzato. */
  if(BraciereSessionCore.modeAdvancesOnPhase(phase))
    joinState.modeAttempts++;
  if(joinState.stopped) return;
  joinState.welcomed = false;
  joinState.connecting = false;
  clearInterval(joinState.pingTimer);
  if(joinState.offline || navigator.onLine === false){
    joinState.offline = true;
    if(joinState.screen && !$("#playerWindow").hidden)
      joinPill("Offline: in attesa della rete", "off");
    else joinStatus("Sei offline. Riprovo appena torna la connessione " +
      "internet.", "err");
    return;
  }
  joinState.attempts++;
  var delay = Math.min(30000,
    1000 * Math.pow(2, Math.min(joinState.attempts - 1, 5))) +
    Math.floor(Math.random() * 700);
  var secs = Math.max(1, Math.round(delay / 1000));
  var nextMode = SESSION_ICE_MODES[
    BraciereSessionCore.playerModeForAttempt(joinState.modeAttempts)];
  if(joinState.screen && !$("#playerWindow").hidden){
    joinPill("Collegamento perso: riprovo tra " + secs + " s", "off");
  }else{
    joinStatus(reason + " Riprovo tra " + secs + " secondi " +
      "(strategia «" + nextMode + "»). Dettagli in «Diagnostica " +
      "collegamento» qui sotto.", "err");
  }
  clearTimeout(joinState.reconnectTimer);
  joinState.reconnectTimer = setTimeout(joinConnect, delay);
}
function joinConnect(){
  if(joinState.stopped || joinState.connecting) return;
  if(joinState.offline || navigator.onLine === false){
    joinState.offline = true;
    joinState.connecting = false;
    if(joinState.screen && !$("#playerWindow").hidden)
      joinPill("Offline: in attesa della rete", "off");
    else joinStatus("Connessione internet assente. Riprovo appena torna " +
      "la rete.", "err");
    return;
  }
  if(!sessionPeerAvailable()){
    joinStop(sessionNoWebRtcMessage(), true);
    return;
  }
  joinState.connecting = true;
  var gen = ++joinState.gen;
  /* strategia: normale -> relay forzato (CGNAT mobile) -> ultimo
     tentativo; avanza solo quando l'ICE fallisce davvero */
  var mode = BraciereSessionCore.playerModeForAttempt(
    joinState.modeAttempts);
  joinState.mode = mode;
  /* chiudi il tentativo precedente: niente peer/connessioni zombie
     i cui eventi tardivi disturbino quello nuovo */
  if(joinState.conn){ try{ joinState.conn.close(); }catch(e){} }
  if(joinState.peer){ try{ joinState.peer.destroy(); }catch(e){} }
  joinState.conn = null;
  joinState.peer = null;
  if(joinState.attempts === 0) sessionDiagReset("giocatore");
  sessionDiagAttempt("giocatore", joinState.attempts + 1, mode);
  sessionDiagLog("giocatore", "Tentativo " + (joinState.attempts + 1) +
    ", strategia ICE «" + SESSION_ICE_MODES[mode] + "».");
  if(!joinState.welcomed)
    joinStatus("Fase 1/4: contatto il servizio di incontro…");
  else joinPill("Riconnessione…", "");
  Promise.all([sessionPeerId(joinState.code),
               sessionPeerOptions(mode, "giocatore")])
  .then(function(res){
    if(joinState.stopped || gen !== joinState.gen) return;
    var dmPeerId = res[0], options = res[1];
    sessionDiagLog("giocatore",
      "Cerco il DM con id derivato dal codice.");
    var peer;
    try{
      peer = new window.Peer(
        "braciere-p-" + Math.random().toString(36).slice(2, 14),
        options);
    }catch(e){
      joinState.connecting = false;
      sessionDiagLog("giocatore", "Creazione Peer fallita: " + e.message);
      joinScheduleReconnect("Collegamento non riuscito.");
      return;
    }
    joinState.peer = peer;
    var settled = false;
    var phase = "broker";
    var timers = [];
    var later = function(fn, ms){
      var t = setTimeout(fn, ms);
      timers.push(t);
      return t;
    };
    var clearTimers = function(){
      timers.forEach(clearTimeout);
      timers = [];
    };
    var fail = function(reason, diagMsg, failPhase){
      if(settled || gen !== joinState.gen) return;
      settled = true;
      clearTimers();
      var ph = failPhase || phase;
      sessionDiagFail("giocatore",
        ph === "welcome" ? "hello" : ph,
        ph === "broker" ? "broker-timeout" : ph,
        diagMsg || reason);
      sessionDiagLog("giocatore", diagMsg || reason);
      try{ peer.destroy(); }catch(e){}
      if(joinState.peer === peer) joinState.peer = null;
      joinState.conn = null;
      joinState.connecting = false;
      joinScheduleReconnect(reason, ph);
    };
    /* fase 1: registrazione sul broker entro 10s */
    later(function(){
      fail("Il servizio di incontro non risponde: controlla la " +
        "connessione internet (dati mobili o Wi-Fi) e riprova.",
        "Timeout fase broker (10s): nessuna conferma dal servizio " +
        "di incontro.");
    }, 10000);
    peer.on("open", function(){
      if(gen !== joinState.gen || settled) return;
      clearTimers();
      phase = "ice";
      sessionDiagMark("giocatore", "broker", "ok",
        "Servizio di incontro raggiunto.");
      sessionDiagMark("giocatore", "id", "in-corso",
        "DM cercato con il codice…");
      sessionDiagLog("giocatore", "Broker raggiunto: chiamo il DM, " +
        "negozio la strada di rete (ICE, strategia «" +
        SESSION_ICE_MODES[mode] + "»)…");
      if(!joinState.welcomed)
        joinStatus("Fase 2/4: DM cercato, negozio la connessione " +
          "con la sua rete" +
          (mode === 1 ? " tramite relay" : "") + "…");
      var conn = peer.connect(dmPeerId, { reliable: true });
      joinState.conn = conn;
      sessionWatchIce(conn, "giocatore", "DM", function(why){
        if(settled || joinState.welcomed) return;
        fail("Le due reti non si raggiungono con questa strategia " +
          "(NAT/CGNAT): riprovo subito con un'altra" +
          (mode === 0 ? " (relay forzato)" : "") + ".",
          "ICE " + why + ": cambio strategia senza aspettare il timeout.",
          "ice");
      });
      /* fase 2/3: canale dati aperto entro 25s (ICE/NAT) */
      later(function(){
        fail("Il DM è stato trovato ma la connessione diretta non " +
          "si è aperta: le due reti (NAT/CGNAT) si bloccano a " +
          "vicenda. Riprovo con un'altra strategia" +
          (mode === 0 ? " (relay forzato)" : "") + ".",
          "Timeout fase ICE (25s): canale dati mai aperto con " +
          "strategia «" + SESSION_ICE_MODES[mode] + "».");
      }, 25000);
      conn.on("open", function(){
        if(gen !== joinState.gen || settled) return;
        clearTimers();
        phase = "welcome";
        sessionDiagMark("giocatore", "id", "ok", "DM trovato.");
        sessionDiagMark("giocatore", "canale", "ok",
          "Canale dati aperto.");
        sessionDiagMark("giocatore", "ice", "ok",
          "Strada di rete trovata (canale aperto).");
        sessionDiagLog("giocatore", "Canale dati aperto: invio " +
          "hello, aspetto il benvenuto del DM (max 10s).");
        if(!joinState.welcomed)
          joinStatus("Fase 3/4: canale aperto, aspetto il benvenuto del DM…");
        try{
          conn.send({ v: SESSION_PROTO, t: "hello",
            name: joinState.name, code: joinState.code,
            clientId: joinState.clientId });
        }catch(e){}
        /* fase 4: welcome entro 10s dall'hello */
        later(function(){
          fail("Canale aperto ma il DM non ha risposto al saluto: " +
            "potrebbe avere una versione diversa di Braciere. " +
            "Chiedigli di aggiornare e riprova.",
            "Timeout fase benvenuto (10s): hello inviato, nessuna " +
            "risposta (versione DM diversa o sessione bloccata).");
        }, 10000);
      });
      conn.on("data", function(data){
        if(gen !== joinState.gen) return;
        if(!data || typeof data !== "object") return;
        joinState.lastMsgAt = Date.now();
        if(data.v !== SESSION_PROTO) return;
        if(data.t === "welcome"){
          settled = true;
          clearTimers();
          joinState.welcomed = true;
          joinState.connecting = false;
          joinState.attempts = 0;
          sessionDiagMark("giocatore", "hello", "ok",
            "Benvenuto del DM ricevuto: sei dentro.");
          sessionDiagLog("giocatore", "Benvenuto del DM ricevuto: " +
            "sei dentro (strategia «" + SESSION_ICE_MODES[mode] + "»).");
          joinShowScreen();
          joinPill("Collegato al DM", "on");
          clearInterval(joinState.pingTimer);
          joinState.pingTimer = setInterval(function(){
            if(gen !== joinState.gen) return;
            if(joinState.conn && joinState.conn.open){
              try{
                joinState.conn.send({ v: SESSION_PROTO, t: "ping",
                  ts: Date.now() });
              }catch(e){}
            }
            if(Date.now() - joinState.lastMsgAt > 35000 &&
               joinState.welcomed){
              /* DM sparito senza chiudere: forza la riconnessione */
              sessionDiagLog("giocatore", "Nessun messaggio dal DM " +
                "da 35s: forzo la riconnessione.");
              if(joinState.conn){ try{ joinState.conn.close(); }catch(e){} }
              if(joinState.peer){ try{ joinState.peer.destroy(); }catch(e){} }
              joinState.conn = null;
              joinState.peer = null;
              joinScheduleReconnect("Il DM non risponde più.");
            }
          }, 10000);
        }else if(data.t === "snapshot"){
          joinApplySnapshot(data);
          /* non coprire subito l'esito dell'ultimo tiro nella pill */
          if(Date.now() > (joinState.pillHoldUntil || 0))
            joinPill("Collegato al DM", "on");
        }else if(data.t === "map-ping" && typeof v22PingReceive === "function"){
          v22PingReceive(data, joinState.lastSnap && joinState.lastSnap.map);
        }else if(data.t === "map-ping-ack"){
          joinState.pillHoldUntil = Date.now() + 4000;
          joinPill(data.msg || (data.ok ? "Punto segnalato." : "Ping rifiutato."), data.ok ? "on" : "off");
        }else if((data.t === "char-list" || data.t === "char-pick-ack") &&
                 typeof v22CharPickJoinHandle === "function"){
          v22CharPickJoinHandle(data);
        }else if(data.t === "pong"){
          /* battito ok */
        }else if(data.t === "move-ack"){
          if(!data.ok){
            joinState.pillHoldUntil = Date.now() + 6000;
            joinPill(data.msg || "Movimento rifiutato dal DM.", "off");
          }
        }else if(data.t === "roll-ack"){
          joinState.pillHoldUntil = Date.now() + 6000;
          if(data.ok)
            joinPill("Tiro" + (data.name ? " «" + data.name + "»" : "") +
              ": " + data.total + " (" + data.formula + ")", "on");
          else joinPill(data.msg || "Tiro rifiutato dal DM.", "off");
        }else if(data.t === "reject"){
          settled = true;
          clearTimers();
          sessionDiagFail("giocatore", "hello",
            data.reason === "pieno" ? "pieno" : "codice",
            "Il DM ha rifiutato: " +
            (data.reason || "motivo non detto") + ".");
          sessionDiagLog("giocatore", "Il DM ha rifiutato: " +
            (data.reason || "motivo non detto") + ".");
          if(data.reason === "codice")
            joinStop("Codice sessione sbagliato: controllalo e riprova. " +
              "Se il DM ha rigenerato il codice, serve quello nuovo.", true);
          else if(data.reason === "pieno")
            joinStop("La sessione è piena (massimo " +
              SESSION_MAX_PLAYERS + " giocatori). Chiedi al DM.", true);
          else
            joinStop("Il DM ha rifiutato il collegamento.", true);
        }else if(data.t === "kicked"){
          settled = true;
          clearTimers();
          sessionDiagFail("giocatore", "hello", "kicked",
            "Espulso dal DM.");
          sessionDiagLog("giocatore", "Espulso dal DM.");
          joinStop("Sei stato espulso dalla sessione dal DM.", true);
        }else if(data.t === "closed"){
          settled = true;
          clearTimers();
          sessionDiagLog("giocatore", "Sessione chiusa dal DM.");
          joinStop(data.reason === "codice-cambiato"
            ? "Il DM ha rigenerato il codice: chiedigli il nuovo " +
              "codice per rientrare."
            : "La sessione è stata chiusa dal DM. Grazie per aver giocato!",
            false);
        }
      });
      conn.on("close", function(){
        if(joinState.stopped || gen !== joinState.gen) return;
        if(!settled){
          fail("Collegamento interrotto prima dell'ingresso in " +
            "sessione (fase " + phase + "). Riprovo con un'altra strategia.",
            "Canale chiuso in fase «" + phase + "» prima del benvenuto.");
          return;
        }
        if(joinState.welcomed){
          sessionDiagLog("giocatore", "Collegamento col DM perso: riconnetto.");
          try{ peer.destroy(); }catch(e){}
          if(joinState.peer === peer) joinState.peer = null;
          joinState.conn = null;
          joinScheduleReconnect("Collegamento con il DM perso.");
        }
      });
      conn.on("error", function(err){
        if(joinState.stopped || settled || gen !== joinState.gen) return;
        fail("Errore di collegamento con il DM (fase " + phase + ").",
          "Errore canale in fase «" + phase + "»: " +
          (err && err.type ? err.type : "rete") + ".");
      });
    });
    peer.on("error", function(err){
      var type = err && err.type ? err.type : "";
      if(joinState.stopped || gen !== joinState.gen) return;
      sessionDiagLog("giocatore", "Errore Peer: " +
        (type || "sconosciuto") +
        (err && err.message ? " — " + String(err.message).slice(0, 120) : "") + ".");
      if(type === "peer-unavailable"){
        if(settled) return;
        settled = true;
        clearTimers();
        try{ peer.destroy(); }catch(e){}
        if(joinState.peer === peer) joinState.peer = null;
        joinState.connecting = false;
        sessionDiagFail("giocatore", "id", "peer-unavailable",
          "Sessione non trovata sul servizio di incontro.");
        if(joinState.attempts >= 8 && !joinState.lastSnap){
          joinStop("Sessione non trovata: codice sbagliato, oppure il " +
            "DM non ha ancora avviato la sessione (o l'ha chiusa). " +
            "Controlla il codice e riprova. Se il codice è giusto, " +
            "il DM potrebbe avere una versione diversa di Braciere: " +
            "apri «Diagnostica collegamento» e copia il log.", true);
        }else{
          joinScheduleReconnect("Sessione non trovata: codice " +
            "sbagliato, DM offline o versione diversa.", "broker");
        }
        return;
      }
      if(type === "network" || type === "server-error" ||
         type === "socket-error" || type === "socket-closed" ||
         type === "disconnected"){
        if(settled && joinState.welcomed) return;
        if(!settled)
          fail("Non riesco a raggiungere il servizio di collegamento: " +
            "controlla la connessione internet.",
            "Broker irraggiungibile (" + type + ") in fase «" + phase + "».");
      }
    });
    peer.on("disconnected", function(){
      /* il canale dati col DM può restare vivo: non distruggere nulla */
      sessionDiagLog("giocatore", "Broker scollegato: riconnetto " +
        "(il canale col DM può restare vivo).");
      try{ peer.reconnect(); }catch(e){}
    });
  });
}
function initJoinMode(){
  if(joinState.started) return;
  joinState.started = true;
  window.__BRACIERE_PLAYER_MODE__ = true;
  document.documentElement.classList.add("player-mode-boot");
  document.body.classList.add("player-mode");
  document.title = "Braciere — giocatori collegati";
  joinState.clientId = joinClientId();
  window.addEventListener("offline", function(){
    if(joinState.stopped) return;
    joinState.offline = true;
    joinState.gen++;
    joinState.connecting = false;
    joinState.welcomed = false;
    clearTimeout(joinState.reconnectTimer);
    clearInterval(joinState.pingTimer);
    if(joinState.conn){ try{ joinState.conn.close(); }catch(e){} }
    if(joinState.peer){ try{ joinState.peer.destroy(); }catch(e){} }
    joinState.conn = null;
    joinState.peer = null;
    sessionDiagLog("giocatore", "Dispositivo offline: tentativi sospesi " +
      "finché la connessione internet non torna.");
    if(joinState.screen && !$("#playerWindow").hidden)
      joinPill("Offline: in attesa della rete", "off");
    else joinStatus("Sei offline. Riprovo appena torna la connessione " +
      "internet.", "err");
  });
  window.addEventListener("online", function(){
    if(joinState.stopped) return;
    joinState.offline = false;
    if(!joinState.code){
      joinStatus("");
      return;
    }
    joinState.attempts = 0;
    joinState.modeAttempts = 0;
    clearTimeout(joinState.reconnectTimer);
    sessionDiagLog("giocatore", "Connessione internet ripristinata: " +
      "avvio subito un nuovo tentativo.");
    joinConnect();
  });
  var nameInp = $("#joinNameInput");
  var codeInp = $("#joinCodeInput");
  try{
    nameInp.value = window.localStorage.getItem(SESSION_NAME_KEY) || "";
  }catch(e){}
  var urlCode = joinCodeFromUrl();
  if(urlCode) codeInp.value = sessionFormatCode(urlCode);
  /* Relay portato dal QR/link invito (#join=CODICE&relay=…): si
     salva da solo, il giocatore non deve incollare nulla. */
  try{
    var invite = BraciereSessionCore.parseInvite(
      window.location.href || "");
    if(invite.relay &&
       BraciereSessionCore.applyInviteRelay(
         window.localStorage, invite.relay)){
      sessionTurnCache = { at: 0, servers: null };
      sessionDiagLog("giocatore",
        "Relay per rete mobile ricevuto dal link invito e salvato.");
      if(window.Braciere30H && window.Braciere30H.refresh)
        window.Braciere30H.refresh();
    }
  }catch(e){}
  $("#playerWindow").hidden = true;
  $("#joinScreen").hidden = false;
  codeInp.addEventListener("input", function(){
    var clean = sessionNormalizeCode(codeInp.value).slice(0, 10);
    codeInp.value = clean.length > 5
      ? clean.slice(0, 5) + "-" + clean.slice(5) : clean;
  });
  var submit = function(){
    var name = sliceText(nameInp.value.trim(), 40);
    var code = sessionNormalizeCode(codeInp.value);
    if(!name){
      joinStatus("Scrivi il tuo nome: il DM lo vedrà nell'elenco " +
        "dei collegati e accanto ai tuoi tiri.", "err");
      nameInp.focus();
      return;
    }
    if(!sessionCodeValid(code)){
      joinStatus("Codice non valido: servono le 10 lettere/numeri " +
        "che ti ha dato il DM (es. ABCDE-FGHJK).", "err");
      codeInp.focus();
      return;
    }
    if(navigator.onLine === false){
      joinState.offline = true;
      joinStatus("Sei offline. Collegati a internet e poi riprova.", "err");
      return;
    }
    joinState.offline = false;
    try{ window.localStorage.setItem(SESSION_NAME_KEY, name); }catch(e){}
    joinState.name = name;
    joinState.code = code;
    joinState.stopped = false;
    joinState.attempts = 0;
    joinState.modeAttempts = 0;
    joinState.lastSeq = 0;
    $("#joinBtn").disabled = true;
    joinConnect();
  };
  $("#joinBtn").addEventListener("click", submit);
  var joinDiagCopy = $("#joinDiagCopy");
  if(joinDiagCopy) joinDiagCopy.addEventListener("click", sessionDiagCopy);
  sessionBindTurnUI("#joinTurnEndpointInput", "#joinTurnEndpointSave",
                    "#joinTurnEndpointNote");
  sessionDiagRender();
  [nameInp, codeInp].forEach(function(inp){
    inp.addEventListener("keydown", function(e){
      if(e.key === "Enter"){ e.preventDefault(); submit(); }
    });
  });
  window.addEventListener("resize", function(){
    if(joinState.screen && joinState.lastSnap &&
       !$("#playerWindow").hidden){
      if(!joinState.screen.view.userMoved)
        joinState.screen.view.fitted = false;
      drawPlayerMap(joinState.screen);
    }
  });
  if(urlCode && nameInp.value.trim()) submit();
  else if(urlCode) nameInp.focus();
  else nameInp.focus();
}

