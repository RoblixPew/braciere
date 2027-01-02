/* ================= 1.4.0: sessione giocatori collegati =================
   Niente server né account di Braciere: il DM avvia la sessione e
   riceve un codice; i giocatori aprono lo stesso Braciere con
   #join=CODICE (o #giocatori e codice a mano) e si collegano diretti
   al DM via WebRTC (PeerJS incorporato; il broker pubblico
   0.peerjs.com serve solo a far incontrare i dispositivi, i dati
   viaggiano peer-to-peer. ICE esplicito e identico su entrambi i
   lati: STUN Google+Cloudflare, relay dedicato da endpoint
   credenziali (mai scartato da nessuna strategia), relay gratuiti
   noti dichiarati inaffidabili e ultimi in lista. DM sempre in
   modalità normale con lista completa; i retry del giocatore
   cambiano strategia solo su evidenza ICE:
   normale -> relay forzato -> ultimo tentativo).

   Protocollo v1 (JSON sul canale dati, validazione stretta):
     giocatore -> DM : hello {name, code, clientId} · ping · roll {formula} ·
                       move {x,y,final} · map-ping · char-pick {charId,req} ·
                       char-pick-cancel {req}
     DM -> giocatore : welcome · snapshot {seq, snap} · pong ·
                       roll-ack · move-ack · map-ping-ack · reject {reason} ·
                       kicked · closed · char-list {mode,rev,chars,yours,pending} ·
                       char-pick-ack {req,ok,state,msg,charId}
   Il giocatore non muta mai lo stato: l'unica azione è chiedere un
   tiro, che il DM valida (formula, limiti, frequenza) ed estrae lui,
   così il risultato compare a tutti negli «Ultimi tiri». Ai collegati
   arriva SOLO buildPlayerSnapshot(): gli stessi segreti filtrati della
   vista giocatori locale (nascosti/sotto nebbia, HP esatti mostri,
   note/spilli/schede non lasciano mai il tavolo del DM).

   Il codice (10 caratteri non ambigui, ~8·10^14 combinazioni) non è
   l'id pubblico: l'id PeerJS del DM è derivato con SHA-256, così il
   codice non circola sul broker e indovinarlo richiede di conoscere
   il codice. L'hello ripete il codice e il DM lo ricontrolla. */
var SESSION_PROTO = BraciereSessionCore.PROTO;
var SESSION_CODE_ALPHABET = BraciereSessionCore.CODE_ALPHABET;
var SESSION_MAX_PLAYERS = 12;
var SESSION_NAME_KEY = "braciere-giocatore-nome-v1";
var SESSION_CLIENT_KEY = "braciere-giocatore-id-v1";

function sessionRandomCode(){
  var out = "";
  var buf = new Uint32Array(10);
  if(window.crypto && crypto.getRandomValues) crypto.getRandomValues(buf);
  else for(var i = 0; i < 10; i++) buf[i] = Math.floor(Math.random() * 4294967296);
  for(var j = 0; j < 10; j++)
    out += SESSION_CODE_ALPHABET[buf[j] % SESSION_CODE_ALPHABET.length];
  return out;
}
function sessionFormatCode(code){
  return BraciereSessionCore.formatCode(code);
}
function sessionNormalizeCode(text){
  return BraciereSessionCore.normalizeCode(text);
}
function sessionCodeValid(code){
  return BraciereSessionCore.codeValid(code);
}
/* Id PeerJS del DM derivato dal codice (mai il codice in chiaro).
   2.1.0: STESSO algoritmo deterministico su ogni dispositivo e
   contesto (niente crypto.subtle: su desktop WKWebView o contesti
   non sicuri non c'è, e il fallback produceva un id DIVERSO da
   quello del telefono HTTPS -> DM e giocatore si cercavano con id
   diversi e non si incontravano mai). Quattro hash cyrb53
   indipendenti, prefisso nuovo braciere2-: serve la stessa
   versione di Braciere su DM e telefoni. */
function sessionPeerId(code){
  return BraciereSessionCore.peerId(code);
}
/* Niente link d'invito costruito dall'indirizzo di questa pagina:
   in alcuni contesti (app desktop, iframe) quell'indirizzo è interno
   e dai telefoni non si apre. L'invito è il codice: i giocatori
   aprono Braciere dal web con #giocatori, o #join=CODICE. */
function sessionPeerAvailable(){
  return typeof window.Peer === "function" &&
    typeof window.RTCPeerConnection === "function";
}
function sessionNoWebRtcMessage(){
  if(typeof isTauri === "function" && isTauri())
    return "L'app desktop su questo sistema non espone WebRTC, " +
      "quindi la sessione giocatori collegati non può partire da " +
      "qui: apri Braciere dal web in un browser aggiornato e avvia " +
      "la sessione da lì (campagna e dati restano gli stessi).";
  return "Questo browser non supporta WebRTC: la sessione giocatori " +
    "collegati non può partire. Prova con un browser aggiornato " +
    "(Chrome, Edge, Firefox o Safari recente).";
}


/* ---------- 2.1.0: ICE esplicito, relay opzionale, diagnostica ----------
   Prima: nessuna configurazione ICE propria, si usava il default
   PeerJS (STUN Google + TURN pubblico condiviso solo UDP/3478):
   con NAT domestico + CGNAT mobile spesso non basta. Ora entrambi
   i lati usano la stessa lista: STUN Google+Cloudflare, TURN
   PeerJS su UDP e TCP. Un TURN dedicato affidabile (es. Cloudflare)
   richiede credenziali temporanee da un endpoint HTTPS proprio
   (mai chiavi/token nell'app): se l'endpoint è impostato in
   Diagnostica, Braciere lo interroga e aggiunge quei server.
   Nota desktop: l'endpoint deve essere consentito dalla CSP
   connect-src dell'app Tauri e rispondere con CORS. */
var SESSION_TURN_ENDPOINT_KEY = BraciereSessionCore.TURN_ENDPOINT_KEY;
var SESSION_TURN_CONFIG_KEY = BraciereSessionCore.TURN_CONFIG_KEY;
var SESSION_ICE_MODES = BraciereSessionCore.ICE_MODE_NAMES;
var sessionTurnCache = { at: 0, servers: null };
function sessionBaseIceServers(){
  return BraciereSessionCore.baseIceServers();
}
function sessionTurnEndpoint(){
  try{
    return String(BraciereSessionCore.turnEndpoint(window.localStorage) || "").trim();
  }catch(e){ return ""; }
}
function sessionSanitizeIceServers(list){
  return BraciereSessionCore.sanitizeIceServers(list);
}
/* ICE/TURN condivisi con la pagina Sessione (src/shared/session-core.js).
   Il wrapper passa cache e diagnostica della finestra corrente. */
function sessionTurnOpts(side){
  return {
    storage: window.localStorage,
    fetchFn: function(url, opts){ return window.fetch(url, opts); },
    cache: sessionTurnCache,
    onDiag: function(msg){
      if(typeof sessionDiagLog === "function") sessionDiagLog(side, msg);
    }
  };
}
function sessionFetchTurnServers(side){
  return BraciereSessionCore.fetchTurnServers(sessionTurnOpts(side));
}
function sessionPeerOptions(mode, side){
  /* DM sempre modalità 0 lista completa: mai solo-relay, mai
     predefinita PeerJS (audit 4.3: sessione attiva ma irraggiungibile). */
  if(side === "DM")
    return BraciereSessionCore.dmPeerOptions(sessionTurnOpts(side));
  return BraciereSessionCore.peerOptions(mode, sessionTurnOpts(side));
}
function sessionHasDedicatedRelay(){
  try{
    return BraciereSessionCore.hasDedicatedRelayConfig(window.localStorage);
  }catch(e){ return false; }
}
function sessionSaveTurnEndpoint(value){
  var saved = BraciereSessionCore.saveTurnEndpoints(
    window.localStorage, value ? [value] : []);
  sessionTurnCache = { at: 0, servers: null };
  return saved;
}

/* Diagnostica passo-passo: fasi, stati ICE, tipi di candidato
   (host/srflx/relay, mai indirizzi IP), coppia scelta da getStats.
   Il log è copiabile e resta solo su questo dispositivo. */
var sessionDiag = { lines: [], t0: 0, side: "" };
/* Oggetto diagnostica strutturata del lato (definito in
   08-scelta-personaggio.js, aggiornato qui e in 09/10: prima restava
   sempre «in attesa» perché nessuno lo alimentava). */
function sessionDiagStruct(side){
  if(side === "DM")
    return (typeof v22DiagDm !== "undefined") ? v22DiagDm : null;
  return (typeof v22DiagJoin !== "undefined") ? v22DiagJoin : null;
}
function sessionDiagSecrets(){
  var secrets = [];
  try{
    if(typeof dmSession !== "undefined" && dmSession.code)
      secrets.push(dmSession.code);
  }catch(e){}
  try{
    if(typeof joinState !== "undefined"){
      if(joinState.code) secrets.push(joinState.code);
      if(joinState.name) secrets.push(joinState.name);
    }
  }catch(e){}
  return secrets;
}
function sessionDiagAttempt(side, attempt, mode){
  var diag = sessionDiagStruct(side);
  if(diag && typeof v22DiagResetAttempt === "function"){
    v22DiagResetAttempt(diag, attempt, mode);
    diag.dedicatedRelay = sessionHasDedicatedRelay();
  }
  sessionDiagRender();
}
function sessionDiagMark(side, step, status, detail){
  var diag = sessionDiagStruct(side);
  if(diag && typeof v22DiagMark === "function")
    v22DiagMark(diag, step, status, detail);
  sessionDiagRender();
}
function sessionDiagFail(side, phase, type, detail){
  var diag = sessionDiagStruct(side);
  if(diag && typeof v22DiagFail === "function")
    v22DiagFail(diag, phase, type, detail);
  sessionDiagRender();
}
function sessionDiagReset(side){
  sessionDiag.lines = [];
  sessionDiag.t0 = Date.now();
  sessionDiag.side = side || "";
  var diag = sessionDiagStruct(side);
  if(diag && typeof v22DiagResetAttempt === "function"){
    v22DiagResetAttempt(diag, 0, 0);
    diag.attempt = 0;
    diag.dedicatedRelay = sessionHasDedicatedRelay();
    diag.selfTest = [];
  }
  sessionDiagRender();
}
function sessionDiagLog(side, msg){
  if(!sessionDiag.t0) sessionDiag.t0 = Date.now();
  if(side) sessionDiag.side = side;
  var secs = ((Date.now() - sessionDiag.t0) / 1000).toFixed(1);
  /* Sanificato alla fonte: il log mostrato e quello copiato non
     contengono mai codice, peer-id, nomi, IP o URL completi. */
  var clean = BraciereSessionCore.sanitizeDiagText(
    String(msg || ""), sessionDiagSecrets());
  sessionDiag.lines.push("[" + secs + "s] " + clean);
  if(sessionDiag.lines.length > 160)
    sessionDiag.lines.splice(0, sessionDiag.lines.length - 160);
  sessionDiagRender();
}
function sessionDiagText(){
  var side = sessionDiag.side || "DM";
  var diag = sessionDiagStruct(side);
  var opts = {
    surface: (typeof isTauri === "function" && isTauri())
      ? "app desktop Braciere" : "app Braciere (browser)",
    userAgent: navigator.userAgent || "",
    tauri: typeof isTauri === "function" && isTauri(),
    webrtc: sessionPeerAvailable(),
    logLines: sessionDiag.lines,
    secrets: sessionDiagSecrets()
  };
  if(diag){
    diag.dedicatedRelay = sessionHasDedicatedRelay();
    if(typeof v22DiagText === "function") return v22DiagText(diag, opts);
  }
  return BraciereSessionCore.diagReport({
    side: side, surface: opts.surface, userAgent: opts.userAgent,
    tauri: opts.tauri, webrtc: opts.webrtc,
    dedicatedRelay: sessionHasDedicatedRelay(),
    logLines: sessionDiag.lines, secrets: opts.secrets
  });
}
function sessionDiagRender(){
  if(typeof v22DiagPaint==="function") setTimeout(v22DiagPaint,0);
  var text = sessionDiag.lines.length
    ? sessionDiag.lines.join("\n") : "Nessun tentativo ancora in questa finestra.";
  ["#sessionDiagLog", "#joinDiagLog"].forEach(function(sel){
    var el = $(sel);
    if(el){ el.textContent = text; el.scrollTop = el.scrollHeight; }
  });
}
function sessionDiagCopy(){
  var text = sessionDiagText();
  var done = function(){
    if(typeof showGlobalToast === "function")
      showGlobalToast("Diagnostica copiata: incollala dove vuoi (senza codice, nomi, IP o indirizzi).");
  };
  var failed = function(){
    if(typeof showGlobalToast === "function")
      showGlobalToast("Copia non riuscita: seleziona il log e copialo manualmente.", true);
  };
  if(navigator.clipboard && navigator.clipboard.writeText){
    navigator.clipboard.writeText(text).then(done, function(){
      if(sessionDiagCopyFallback(text)) done(); else failed();
    });
  }else if(sessionDiagCopyFallback(text)) done(); else failed();
}
function sessionDiagCopyFallback(text){
  try{
    var ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    var copied = !!(document.execCommand && document.execCommand("copy"));
    ta.remove();
    return copied;
  }catch(e){ return false; }
}
/* Osserva la RTCPeerConnection di una connessione PeerJS: stati,
   conteggio candidati per tipo, errori ICE (codice + host del
   server, senza IP), coppia selezionata a collegamento riuscito. */
function sessionWatchIce(conn, side, label, onIceFail){
  var tries = 0;
  var attach = function(){
    var pc = conn && conn.peerConnection;
    if(!pc){
      if(++tries < 40) setTimeout(attach, 250);
      return;
    }
    if(pc.__braciereWatched) return;
    pc.__braciereWatched = true;
    var counts = {};
    var lastIce = "", lastConn = "";
    var seenErr = {}, failFired = false, discTimer = null;
    var fireFail = function(why){
      if(failFired || !onIceFail) return;
      failFired = true;
      try{ onIceFail(why); }catch(e){}
    };
    pc.addEventListener("icecandidate", function(ev){
      if(!ev.candidate){
        sessionDiagLog(side, label + ": raccolta candidati finita (" +
          sessionCandidateSummary(counts) + ").");
        return;
      }
      var m = / typ (\w+)/.exec(ev.candidate.candidate || "");
      var typ = m ? m[1] : "?";
      counts[typ] = (counts[typ] || 0) + 1;
      var diagC = sessionDiagStruct(side);
      if(diagC && typeof v22DiagCandidate === "function"){
        v22DiagCandidate(diagC, typ);
        sessionDiagRender();
      }
    });
    pc.addEventListener("icecandidateerror", function(ev){
      var host = "";
      try{ host = String(ev.url || "").replace(/^(stun|turn|turns):/, "")
        .split(/[?:]/)[0]; }catch(e){}
      var key = (ev.errorCode || "?") + "|" + host + "|" +
        String(ev.errorText || "").slice(0, 40);
      if(seenErr[key]) return; /* niente righe doppie nel log */
      seenErr[key] = true;
      var diagE = sessionDiagStruct(side);
      if(diagE && typeof v22DiagCandidateError === "function")
        v22DiagCandidateError(diagE, ev.errorCode || "?", host);
      sessionDiagLog(side, label + ": errore candidato ICE " +
        (ev.errorCode || "?") + (host ? " da " + host : "") +
        (ev.errorText ? " (" + String(ev.errorText).slice(0, 80) + ")" : "") + ".");
    });
    pc.addEventListener("iceconnectionstatechange", function(){
      var st = pc.iceConnectionState;
      if(st === lastIce) return;
      lastIce = st;
      sessionDiagLog(side, label + ": stato ICE «" + st + "» (" +
        sessionCandidateSummary(counts) + ").");
      if(st === "connected" || st === "completed"){
        if(discTimer){ clearTimeout(discTimer); discTimer = null; }
        sessionDiagSelectedPair(pc, side, label);
      }
      if(st === "failed"){
        sessionDiagFail(side, "ice", "ice-failed",
          "Nessuna strada di rete tra i due dispositivi.");
        sessionDiagLog(side, label + ": ICE fallito: nessuna strada " +
          "di rete tra i due dispositivi con questa strategia " +
          "(NAT/CGNAT o relay irraggiungibile).");
        fireFail("ice-failed");
      }
      if(st === "disconnected" && !discTimer){
        /* può riprendersi da solo: 6s di grazia, poi si cambia
           strategia invece di aspettare tutto il timeout */
        discTimer = setTimeout(function(){
          discTimer = null;
          if(pc.iceConnectionState === "disconnected" ||
             pc.iceConnectionState === "failed")
            fireFail("ice-disconnected");
        }, 6000);
      }
    });
    pc.addEventListener("connectionstatechange", function(){
      var st = pc.connectionState;
      if(st === lastConn) return;
      lastConn = st;
      sessionDiagLog(side, label + ": stato connessione «" + st + "».");
    });
    pc.addEventListener("icegatheringstatechange", function(){
      sessionDiagLog(side, label + ": raccolta ICE «" +
        pc.iceGatheringState + "».");
    });
  };
  attach();
}
function sessionCandidateSummary(counts){
  var parts = Object.keys(counts).map(function(k){
    return k + "×" + counts[k];
  });
  return parts.length ? "candidati " + parts.join(", ") : "nessun candidato ancora";
}
function sessionDiagSelectedPair(pc, side, label){
  if(!pc.getStats) return;
  pc.getStats().then(function(stats){
    var pair = null, byId = {};
    stats.forEach(function(r){ byId[r.id] = r; });
    stats.forEach(function(r){
      if(r.type === "candidate-pair" &&
         (r.selected || r.state === "succeeded") &&
         r.localCandidateId) pair = r;
    });
    if(!pair){
      stats.forEach(function(r){
        if(r.type === "transport" && r.selectedCandidatePairId)
          pair = byId[r.selectedCandidatePairId];
      });
    }
    if(pair){
      var loc = byId[pair.localCandidateId] || {};
      var rem = byId[pair.remoteCandidateId] || {};
      var diagP = sessionDiagStruct(side);
      if(diagP && typeof v22DiagSelectedPair === "function"){
        v22DiagSelectedPair(diagP, loc.candidateType,
          rem.candidateType, loc.protocol);
        sessionDiagRender();
      }
      sessionDiagLog(side, label + ": strada scelta " +
        (loc.candidateType || "?") + " ↔ " + (rem.candidateType || "?") +
        " via " + String(loc.protocol || "?").toUpperCase() +
        ((loc.candidateType === "relay" || rem.candidateType === "relay")
          ? " (relay TURN)" : " (diretta)") + ".");
    }
  }).catch(function(){});
}
/* UI endpoint TURN condivisa DM/giocatore (stessa chiave locale). */
function sessionBindTurnUI(inputSel, saveSel, noteSel){
  var inp = $(inputSel), btn = $(saveSel), note = $(noteSel);
  if(!inp || !btn) return;
  inp.setAttribute("aria-label", BraciereSessionCore.RELAY_LABEL);
  inp.value = sessionTurnEndpoint();
  var showNote = function(){
    if(note) note.textContent = sessionTurnEndpoint()
      ? "Relay dedicato impostato su questo dispositivo: verrà usato " +
        "dal prossimo collegamento e viaggia nel QR/link invito."
      : "Nessun relay dedicato: su reti diverse (dati mobili/CGNAT) " +
        "i relay gratuiti sono dichiarati inaffidabili e la sessione " +
        "può non aprirsi.";
  };
  showNote();
  btn.addEventListener("click", function(){
    var v = String(inp.value || "").trim();
    if(v && !BraciereSessionCore.isHttpsUrl(v)){
      if(note) note.textContent =
        "Serve un indirizzo HTTPS completo (https://…). Non salvato.";
      return;
    }
    sessionSaveTurnEndpoint(v);
    showNote();
    if(typeof showGlobalToast === "function")
      showGlobalToast(v ? "Relay dedicato salvato su questo dispositivo."
                        : "Relay dedicato rimosso.");
  });
}
