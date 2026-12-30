/* Braciere Sessioni — collegamento PeerJS al DM, con riconnessione e
   strategie ICE come l'app principale (normale -> relay forzato ->
   predefinita PeerJS). Nessun dato di stato: solo trasporto e protocol. */
(function (global) {
  "use strict";
  var BS = global.BraciereSession = global.BraciereSession || {};
  var P = BS.protocol;

  var state = {
    peer: null, conn: null, code: "", name: "", clientId: "",
    welcomed: false, connecting: false, stopped: true, attempts: 0,
    gen: 0, lastMsgAt: 0, pingTimer: null, reconnectTimer: null,
    mode: 0, everConnected: false, attemptsSinceConnect: 0
  };
  var listeners = {};
  function on(ev, fn) {
    if (typeof fn !== "function") return;
    (listeners[ev] = listeners[ev] || []).push(fn);
  }
  function emit(ev, data) {
    (listeners[ev] || []).slice().forEach(function (fn) {
      try { fn(data); } catch (e) { /* un listener rotto non ferma la rete */ }
    });
  }
  function diag(msg) {
    emit("diag", msg);
  }
  function status(msg, kind) {
    emit("status", { msg: msg || "", kind: kind || "" });
  }
  function clientId() {
    try {
      var key = "braciere-giocatore-id-v1";
      var id = global.localStorage.getItem(key);
      if (!id) {
        id = "g" + Date.now().toString(36) +
          Math.random().toString(36).slice(2, 12);
        global.localStorage.setItem(key, id);
      }
      return id;
    } catch (e) {
      return "g" + Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
    }
  }
  function sendRaw(msg) {
    if (!state.conn || !state.conn.open) return false;
    try { state.conn.send(msg); return true; } catch (e) { return false; }
  }
  function send(msg) {
    if (!state.welcomed || !state.conn || !state.conn.open) return false;
    msg = Object.assign({}, msg);
    msg.v = P.PROTO;
    try { state.conn.send(msg); return true; } catch (e) { return false; }
  }
  function isWelcomed() { return state.welcomed; }
  function isOpen() { return !!(state.conn && state.conn.open); }
  function code() { return state.code; }
  function name() { return state.name; }

  function clearTimers() {
    if (state.pingTimer) { clearInterval(state.pingTimer); state.pingTimer = null; }
    if (state.reconnectTimer) { clearTimeout(state.reconnectTimer); state.reconnectTimer = null; }
  }
  function destroyPeer() {
    if (state.conn) { try { state.conn.close(); } catch (e) {} }
    if (state.peer) { try { state.peer.destroy(); } catch (e) {} }
    state.conn = null; state.peer = null;
  }
  function stop(resetCode) {
    state.gen++;
    state.stopped = true;
    state.welcomed = false;
    state.connecting = false;
    clearTimers();
    destroyPeer();
    if (resetCode) state.code = "";
  }
  function scheduleReconnect(reason) {
    if (state.stopped) return;
    state.welcomed = false;
    state.connecting = false;
    if (state.pingTimer) { clearInterval(state.pingTimer); state.pingTimer = null; }
    if (navigator.onLine === false) {
      status("Offline: in attesa della rete…", "err");
      diag("Rete assente: riconnessione sospesa.");
      return;
    }
    state.attempts++;
    state.attemptsSinceConnect++;
    var delay = Math.min(30000, 1000 * Math.pow(2, Math.min(state.attempts - 1, 5))) +
      Math.floor(Math.random() * 700);
    var secs = Math.max(1, Math.round(delay / 1000));
    var nextMode = ["normale", "relay forzato", "predefinita PeerJS"][state.attempts % 3];
    emit("reconnecting", { reason: reason, delay: delay, mode: nextMode });
    if (state.everConnected) {
      status("Collegamento perso: riprovo tra " + secs + " s…", "err");
    } else {
      status(reason + " Riprovo tra " + secs + " s (strategia «" +
        nextMode + "»).", "err");
    }
    diag("Riconnessione tra " + secs + " s (tentativo " + (state.attempts + 1) +
      ", strategia " + nextMode + "): " + reason);
    clearTimeout(state.reconnectTimer);
    state.reconnectTimer = setTimeout(function () {
      state.reconnectTimer = null;
      attempt();
    }, delay);
  }
  function startPing() {
    if (state.pingTimer) clearInterval(state.pingTimer);
    state.pingTimer = setInterval(function () {
      if (!state.welcomed) return;
      send({ t: "ping", ts: Date.now() });
      if (Date.now() - state.lastMsgAt > 35000) {
        diag("Nessun messaggio dal DM da 35 s: forzo la riconnessione.");
        destroyPeer();
        state.welcomed = false;
        state.connecting = false;
        scheduleReconnect("Il DM non risponde più.");
      }
    }, 10000);
  }
  function attempt() {
    if (state.stopped || state.connecting) return;
    if (navigator.onLine === false) {
      status("Connessione internet assente. Riprovo appena torna la rete…", "err");
      diag("Tentativo sospeso: offline.");
      return;
    }
    if (typeof global.Peer !== "function" || typeof global.RTCPeerConnection !== "function") {
      emit("fatal", "Questo browser non supporta WebRTC: la sessione non può collegarsi.");
      return;
    }
    state.connecting = true;
    var gen = ++state.gen;
    var mode = state.attempts % 3;
    state.mode = mode;
    destroyPeer();
    diag("Tentativo " + (state.attempts + 1) + ", strategia ICE " +
      ["normale", "relay forzato", "predefinita PeerJS"][mode] + ".");
    if (!state.welcomed)
      status("Fase 1/4: contatto il servizio di incontro…");
    Promise.all([P.peerId(state.code), P.peerOptions(mode)]).then(function (res) {
      if (state.stopped || gen !== state.gen) return;
      var dmPeerId = res[0], options = res[1];
      diag("Cerco il DM con id derivato dal codice…");
      var peer;
      try {
        peer = new global.Peer("braciere-p-" + Math.random().toString(36).slice(2, 14), options);
      } catch (e) {
        state.connecting = false;
        diag("Creazione Peer fallita: " + (e && e.message));
        scheduleReconnect("Collegamento non riuscito.");
        return;
      }
      state.peer = peer;
      var settled = false;
      var phase = "broker";
      var timers = [];
      function later(fn, ms) {
        var t = setTimeout(fn, ms);
        timers.push(t);
        return t;
      }
      function clearAll() { timers.forEach(clearTimeout); timers = []; }
      function fail(reason, detail) {
        if (settled || gen !== state.gen) return;
        settled = true;
        clearAll();
        diag(detail || reason);
        try { peer.destroy(); } catch (e) {}
        if (state.peer === peer) state.peer = null;
        state.conn = null;
        state.connecting = false;
        scheduleReconnect(reason);
      }
      later(function () {
        fail("Il servizio di incontro non risponde: controlla la connessione internet e riprova.",
          "Timeout fase broker (10 s).");
      }, 10000);
      peer.on("open", function () {
        if (gen !== state.gen || settled) return;
        clearAll();
        phase = "ice";
        diag("Broker raggiunto: chiamo il DM e negozio ICE (" +
          ["normale", "relay forzato", "predefinita PeerJS"][mode] + ")…");
        if (!state.welcomed)
          status("Fase 2/4: DM cercato, negozio la connessione" +
            (mode === 1 ? " tramite relay" : "") + "…");
        var conn = peer.connect(dmPeerId, { reliable: true });
        state.conn = conn;
        later(function () {
          fail("Il DM è stato trovato ma la connessione non si è aperta: riprovo con un'altra strategia.",
            "Timeout fase ICE (25 s).");
        }, 25000);
        conn.on("open", function () {
          if (gen !== state.gen || settled) return;
          clearAll();
          phase = "welcome";
          diag("Canale dati aperto: invio hello, aspetto il benvenuto del DM.");
          if (!state.welcomed)
            status("Fase 3/4: canale aperto, aspetto il benvenuto del DM…");
          sendRaw({ v: P.PROTO, t: "hello", name: state.name, code: state.code,
            clientId: state.clientId });
          later(function () {
            fail("Canale aperto ma il DM non ha risposto al saluto: potrebbe avere una versione diversa di Braciere.",
              "Timeout fase benvenuto (10 s).");
          }, 10000);
        });
        conn.on("data", function (data) {
          if (gen !== state.gen) return;
          if (!data || typeof data !== "object") return;
          state.lastMsgAt = Date.now();
          if (data.v !== P.PROTO) return;
          if (data.t === "welcome") {
            settled = true;
            clearAll();
            state.welcomed = true;
            state.connecting = false;
            state.attempts = 0;
            state.attemptsSinceConnect = 0;
            state.everConnected = true;
            diag("Benvenuto del DM ricevuto: sei dentro.");
            status("Collegato al DM", "ok");
            startPing();
            emit("welcome", data);
            return;
          }
          if (data.t === "pong") { emit("pong", data); return; }
          if (data.t === "reject") {
            settled = true; clearAll();
            state.stopped = true; state.welcomed = false;
            clearTimers(); destroyPeer();
            diag("Il DM ha rifiutato: " + (data.reason || "motivo non detto"));
            emit("reject", data);
            return;
          }
          if (data.t === "kicked") {
            settled = true; clearAll();
            state.stopped = true; state.welcomed = false;
            clearTimers(); destroyPeer();
            diag("Espulso dal DM.");
            emit("kicked", data);
            return;
          }
          if (data.t === "closed") {
            settled = true; clearAll();
            state.stopped = true; state.welcomed = false;
            clearTimers(); destroyPeer();
            diag("Sessione chiusa dal DM.");
            emit("closed", data);
            return;
          }
          emit(data.t || "message", data);
        });
        conn.on("close", function () {
          if (gen !== state.gen) return;
          if (!settled) {
            fail("Collegamento interrotto prima dell'ingresso (fase " + phase + ").",
              "Canale chiuso in fase " + phase + " prima del benvenuto.");
            return;
          }
          if (state.welcomed) {
            diag("Collegamento col DM perso: riconnetto.");
            state.welcomed = false;
            state.connecting = false;
            if (state.pingTimer) { clearInterval(state.pingTimer); state.pingTimer = null; }
            try { peer.destroy(); } catch (e) {}
            if (state.peer === peer) state.peer = null;
            state.conn = null;
            scheduleReconnect("Collegamento con il DM perso.");
          }
        });
        conn.on("error", function (err) {
          if (gen !== state.gen || settled) return;
          fail("Errore di collegamento con il DM (fase " + phase + ").",
            "Errore canale in fase " + phase + ": " +
            (err && err.type ? err.type : "rete"));
        });
      });
      peer.on("error", function (err) {
        var type = err && err.type ? err.type : "";
        if (state.stopped || gen !== state.gen) return;
        diag("Errore Peer: " + (type || "sconosciuto") +
          (err && err.message ? " — " + String(err.message).slice(0, 120) : ""));
        if (type === "peer-unavailable") {
          if (settled) return;
          settled = true; clearAll();
          try { peer.destroy(); } catch (e) {}
          if (state.peer === peer) state.peer = null;
          state.connecting = false;
          if (state.attemptsSinceConnect >= 8) {
            state.stopped = true;
            emit("fail", "Sessione non trovata: codice sbagliato, oppure il DM non ha ancora avviato la sessione (o l'ha chiusa). Controlla il codice e riprova.");
          } else {
            scheduleReconnect("Sessione non trovata: codice sbagliato, DM offline o versione diversa.");
          }
          return;
        }
        if (type === "network" || type === "server-error" ||
            type === "socket-error" || type === "socket-closed" ||
            type === "disconnected") {
          if (settled && state.welcomed) return;
          if (!settled)
            fail("Non riesco a raggiungere il servizio di collegamento: controlla la connessione internet.",
              "Broker irraggiungibile (" + type + ") in fase " + phase + ".");
        }
      });
    }).catch(function (err) {
      if (state.stopped || gen !== state.gen) return;
      state.connecting = false;
      diag("Preparazione tentativo fallita: " + (err && err.message || err));
      scheduleReconnect("Collegamento non riuscito.");
    });
  }
  function connect(codeStr, nameStr) {
    stop(false);
    state.code = P.normalizeCode(codeStr);
    state.name = P.cleanName(nameStr);
    state.clientId = clientId();
    state.stopped = false;
    state.welcomed = false;
    state.connecting = false;
    state.attempts = 0;
    state.attemptsSinceConnect = 0;
    state.everConnected = false;
    state.lastMsgAt = 0;
    state.gen++;
    clearTimers();
    attempt();
  }
  function forceReconnect() {
    if (state.stopped) return;
    state.welcomed = false;
    state.connecting = false;
    destroyPeer();
    clearTimeout(state.reconnectTimer);
    state.reconnectTimer = null;
    attempt();
  }
  global.addEventListener("online", function () {
    emit("online");
    if (!state.stopped && !state.welcomed && !state.connecting) {
      clearTimeout(state.reconnectTimer);
      state.reconnectTimer = null;
      attempt();
    }
  });
  global.addEventListener("offline", function () {
    emit("offline");
    status("Sei offline: riprovo appena torna la connessione.", "err");
  });
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState !== "visible" || state.stopped) return;
    if (!state.welcomed && !state.connecting) {
      clearTimeout(state.reconnectTimer);
      state.reconnectTimer = null;
      attempt();
    } else if (state.welcomed && state.conn && state.conn.open) {
      send({ t: "ping", ts: Date.now() });
    }
  });

  BS.net = {
    on: on, connect: connect, stop: stop, send: send,
    isWelcomed: isWelcomed, isOpen: isOpen, forceReconnect: forceReconnect,
    code: code, name: name,
    state: function () {
      return { welcomed: state.welcomed, connecting: state.connecting,
        stopped: state.stopped, attempts: state.attempts, mode: state.mode };
    }
  };
})(typeof window !== "undefined" ? window : globalThis);
