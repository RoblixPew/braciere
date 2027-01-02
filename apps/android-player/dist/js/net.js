/* Braciere Sessioni — collegamento diretto al DM: PeerJS solo
   segnalazione zero-account, STUN solo scoperta indirizzi, nessun
   TURN/relay da configurare. Strategie dirette (raccolta/STUN),
   avanzano solo su evidenza ICE. Diagnostica strutturata sanificata
   (passi con tempi, candidati, errori ICE, percorso scelto, causa
   fallimento diretto) per il report copiabile. */
(function (global) {
  "use strict";
  var BS = global.BraciereSession = global.BraciereSession || {};
  var P = BS.protocol;

  var state = {
    peer: null, conn: null, code: "", name: "", clientId: "",
    welcomed: false, connecting: false, stopped: true, attempts: 0,
    gen: 0, lastMsgAt: 0, pingTimer: null, reconnectTimer: null,
    mode: 0, modeAttempts: 0, everConnected: false,
    attemptsSinceConnect: 0
  };
  var Core = global.BraciereSessionCore || {};
  var MODE_NAMES = P.ICE_MODE_NAMES ||
    ["diretta", "diretta (nuova raccolta)", "diretta (STUN singolo)"];
  /* Diagnostica strutturata: mai codice, nome, peer-id o IP. */
  var diagState = null;
  function diagReset(attempt, mode) {
    diagState = {
      attempt: attempt || 0, mode: mode || 0,
      steps: [
        { id: "broker", label: "Servizio di incontro (broker) raggiunto",
          status: "in-corso", detail: "" },
        { id: "id", label: "DM cercato con il codice",
          status: "attesa", detail: "" },
        { id: "canale", label: "Canale dati con il DM aperto",
          status: "attesa", detail: "" },
        { id: "ice", label: "Strada di rete diretta (ICE: locale / STUN)",
          status: "attesa", detail: "" },
        { id: "hello", label: "Benvenuto del DM ricevuto: sei dentro",
          status: "attesa", detail: "" }
      ],
      candidates: { host: 0, srflx: 0, prflx: 0, relay: 0, altro: 0 },
      candidateErrors: [], selectedPair: null, lastError: null,
      selfTest: [], startedAt: Date.now()
    };
    return diagState;
  }
  diagReset(0, 0);
  function diagMark(id, status, detail) {
    if (!diagState) diagReset(0, 0);
    diagState.steps.forEach(function (st) {
      if (st.id === id) {
        st.status = status;
        st.at = Date.now();
        if (detail != null) st.detail = String(detail).slice(0, 220);
      }
    });
  }
  function diagFail(phase, type, detail) {
    if (!diagState) diagReset(0, 0);
    diagState.lastError = { phase: phase, type: type,
      detail: String(detail || "").slice(0, 220) };
    var step = { broker: "broker", id: "id", canale: "canale",
                 ice: "ice", hello: "hello", welcome: "hello" }[phase];
    if (step) diagMark(step, "errore", detail);
  }
  function watchIce(conn, onIceFail) {
    var tries = 0, failFired = false, discTimer = null, seenErr = {};
    var attach = function () {
      var pc = conn && conn.peerConnection;
      if (!pc) { if (++tries < 40) setTimeout(attach, 250); return; }
      if (pc.__braciereWatched) return;
      pc.__braciereWatched = true;
      var fire = function (why) {
        if (failFired || !onIceFail) return;
        failFired = true;
        try { onIceFail(why); } catch (e) {}
      };
      pc.addEventListener("icecandidate", function (ev) {
        if (!ev.candidate) {
          diag("Raccolta candidati finita (" +
            (P.candidateSummary
              ? P.candidateSummary(diagState.candidates)
              : "candidati raccolti") + ").");
          return;
        }
        var m = /\btyp\s+(host|srflx|prflx|relay)\b/
          .exec(ev.candidate.candidate || "");
        var typ = m ? m[1] : "altro";
        diagState.candidates[typ] =
          (diagState.candidates[typ] || 0) + 1;
      });
      pc.addEventListener("icecandidateerror", function (ev) {
        var host = String(ev.url || "")
          .replace(/^(stun|turn|turns):/, "").split(/[?:/]/)[0];
        if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) host = "";
        var key = (ev.errorCode || "?") + "|" + host;
        if (seenErr[key]) return;
        seenErr[key] = true;
        if (diagState.candidateErrors.length < 8)
          diagState.candidateErrors.push(
            { code: String(ev.errorCode || "?"), host: host });
        diag("Errore candidato ICE " + (ev.errorCode || "?") +
          (host ? " da " + host : "") + ".");
      });
      pc.addEventListener("iceconnectionstatechange", function () {
        var st = pc.iceConnectionState;
        diag("Stato ICE «" + st + "» (" +
          (P.candidateSummary
            ? P.candidateSummary(diagState.candidates) : "") + ").");
        if (st === "connected" || st === "completed") {
          if (discTimer) { clearTimeout(discTimer); discTimer = null; }
          diagMark("ice", "ok", "Strada di rete trovata.");
          if (pc.getStats) pc.getStats().then(function (stats) {
            var pair = null, byId = {};
            stats.forEach(function (r) { byId[r.id] = r; });
            stats.forEach(function (r) {
              if (r.type === "candidate-pair" &&
                  (r.selected || r.state === "succeeded") &&
                  r.localCandidateId) pair = r;
            });
            if (!pair) stats.forEach(function (r) {
              if (r.type === "transport" && r.selectedCandidatePairId)
                pair = byId[r.selectedCandidatePairId];
            });
            if (pair) {
              var loc = byId[pair.localCandidateId] || {};
              var rem = byId[pair.remoteCandidateId] || {};
              var clean = function (t) {
                return /^(host|srflx|prflx|relay)$/.test(t || "")
                  ? t : "?";
              };
              diagState.selectedPair = {
                local: clean(loc.candidateType),
                remote: clean(rem.candidateType),
                protocol: String(loc.protocol || "?").toUpperCase()
              };
              diag("Percorso scelto " + diagState.selectedPair.local +
                " ↔ " + diagState.selectedPair.remote + " via " +
                diagState.selectedPair.protocol +
                (diagState.selectedPair.local === "relay" ||
                 diagState.selectedPair.remote === "relay"
                  ? " (relay portato dal dispositivo 4.x)" : "") + ".");
            }
          }).catch(function () {});
        }
        if (st === "failed") {
          diagFail("ice", "ice-failed",
            "Nessuna strada di rete tra i due dispositivi.");
          fire("ice-failed");
        }
        if (st === "disconnected" && !discTimer) {
          discTimer = setTimeout(function () {
            discTimer = null;
            if (pc.iceConnectionState === "disconnected" ||
                pc.iceConnectionState === "failed")
              fire("ice-disconnected");
          }, 6000);
        }
      });
    };
    attach();
  }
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
  function scheduleReconnect(reason, phase) {
    if (Core.modeAdvancesOnPhase && Core.modeAdvancesOnPhase(phase))
      state.modeAttempts++;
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
    var nextMode = MODE_NAMES[Core.playerModeForAttempt
      ? Core.playerModeForAttempt(state.modeAttempts)
      : state.modeAttempts % 3];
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
    var mode = Core.playerModeForAttempt
      ? Core.playerModeForAttempt(state.modeAttempts)
      : state.modeAttempts % 3;
    state.mode = mode;
    destroyPeer();
    var prevSelfTest = diagState ? diagState.selfTest : [];
    var prevStarted = diagState && state.attempts > 0
      ? diagState.startedAt : null;
    diagReset(state.attempts + 1, mode);
    diagState.selfTest = prevSelfTest;
    if (prevStarted) diagState.startedAt = prevStarted;
    diag("Tentativo " + (state.attempts + 1) + ", strategia ICE " +
      MODE_NAMES[mode] + ".");
    if (!state.welcomed)
      status("Fase 1/4: contatto il servizio di incontro…");
    Promise.all([P.peerId(state.code),
      P.peerOptions(mode)]).then(function (res) {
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
      function fail(reason, detail, failPhase) {
        if (settled || gen !== state.gen) return;
        settled = true;
        clearAll();
        var ph = failPhase || phase;
        diagFail(ph === "welcome" ? "hello" : ph,
          ph === "broker" ? "broker-timeout" : ph, detail || reason);
        diag(detail || reason);
        try { peer.destroy(); } catch (e) {}
        if (state.peer === peer) state.peer = null;
        state.conn = null;
        state.connecting = false;
        scheduleReconnect(reason, ph);
      }
      later(function () {
        fail("Il servizio di incontro non risponde: controlla la connessione internet e riprova.",
          "Timeout fase broker (10 s).");
      }, 10000);
      peer.on("open", function () {
        if (gen !== state.gen || settled) return;
        clearAll();
        phase = "ice";
        diagMark("broker", "ok", "Servizio di incontro raggiunto.");
        diagMark("id", "in-corso", "DM cercato con il codice…");
        diag("Broker raggiunto: chiamo il DM e negozio ICE (" +
          MODE_NAMES[mode] + ")…");
        if (!state.welcomed)
          status("Fase 2/4: DM cercato, negozio la connessione " +
            "diretta con la sua rete…");
        var conn = peer.connect(dmPeerId, { reliable: true });
        state.conn = conn;
        watchIce(conn, function (why) {
          if (settled || state.welcomed) return;
          fail("Le due reti non si raggiungono in diretta " +
            "(NAT/CGNAT): riprovo con una nuova raccolta. " +
            "Alternative: stessa Wi-Fi del DM o hotspot del telefono.",
            "ICE " + why + ": " +
            (P.direttoFallitoTesto ? P.direttoFallitoTesto() : ""),
            "ice");
        });
        later(function () {
          fail("Il DM è stato trovato ma la connessione diretta non " +
            "si è aperta: riprovo con una nuova raccolta; alternative: " +
            "stessa Wi-Fi del DM o hotspot del telefono.",
            "Timeout fase ICE (25 s). " +
            (P.direttoFallitoTesto ? P.direttoFallitoTesto() : ""));
        }, 25000);
        conn.on("open", function () {
          if (gen !== state.gen || settled) return;
          clearAll();
          phase = "welcome";
          diagMark("id", "ok", "DM trovato.");
          diagMark("canale", "ok", "Canale dati aperto.");
          diagMark("ice", "ok", "Strada di rete trovata (canale aperto).");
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
            diagMark("hello", "ok", "Benvenuto del DM ricevuto.");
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
            diagFail("hello",
              data.reason === "pieno" ? "pieno" : "codice",
              "Il DM ha rifiutato: " +
              (data.reason || "motivo non detto"));
            diag("Il DM ha rifiutato: " + (data.reason || "motivo non detto"));
            emit("reject", data);
            return;
          }
          if (data.t === "kicked") {
            settled = true; clearAll();
            state.stopped = true; state.welcomed = false;
            clearTimers(); destroyPeer();
            diagFail("hello", "kicked", "Espulso dal DM.");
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
          diagFail("id", "peer-unavailable",
            "Sessione non trovata sul servizio di incontro.");
          if (state.attemptsSinceConnect >= 8) {
            state.stopped = true;
            emit("fail", "Sessione non trovata: codice sbagliato, oppure il DM non ha ancora avviato la sessione (o l'ha chiusa). Controlla il codice e riprova.");
          } else {
            scheduleReconnect("Sessione non trovata: codice sbagliato, DM offline o versione diversa.", "broker");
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
    state.modeAttempts = 0;
    state.attemptsSinceConnect = 0;
    state.everConnected = false;
    diagReset(0, 0);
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
    },
    diagState: function () { return diagState; },
    setSelfTest: function (lines) {
      if (!diagState) diagReset(0, 0);
      diagState.selfTest = Array.isArray(lines) ? lines.slice() : [];
    }
  };
})(typeof window !== "undefined" ? window : globalThis);
