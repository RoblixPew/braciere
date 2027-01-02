/* ===== 3.0.0 A collegamento+ping ===== */
/* =====================================================================
   Braciere 3.0.0 — Modulo A: affidabilità collegamento giocatori
   + ping mappa. STAGING: da incollare in index.html secondo
   integrazione.md. Nessuna dipendenza nuova, nessuna modifica a
   stato campagna / snapshot / fisica dadi.

   Principi:
   - Errori mai silenziosi: ogni fallimento produce un messaggio
     italiano azionabile (pannello passi + verdetto + log copiabile).
   - Diagnostica senza segreti: mai indirizzi IP, mai codice sessione,
     mai credenziali TURN, mai URL dell'endpoint relay nel testo copiato.
   - Ping mappa effimero: vive solo in memoria (max ~3 s), mai in
     `state`, mai in save(), mai nello snapshot giocatori. Viaggia come
     messaggio di sessione separato e validato dal DM.
   - Le funzioni pure (validazione, backoff, verdetto) sono testabili
     in Node: vedi test.js. Le funzioni DOM richiedono il browser e
     vanno chiamate dagli hook elencati in integrazione.md.
   ===================================================================== */
"use strict";

/* ---------- costanti ---------- */
var V22_VERSION = "4.3.0";
var V22_ICE_MODE_NAMES = (typeof BraciereSessionCore!=="undefined" && BraciereSessionCore.ICE_MODE_NAMES) || ["normale", "relay forzato", "ultimo tentativo"];
/* Sequenza strategie per tentativo (indice 0 = primo tentativo).
   Il secondo tentativo è SEMPRE relay forzato: è la strada che
   aggira NAT/CGNAT mobile quando la diretta fallisce. Poi si alterna
   predefinita PeerJS / relay, mai due "normale" di fila. */
var V22_MODE_SEQUENCE = [0, 1, 2, 1, 0, 1, 2, 1, 0];
var V22_MAX_ATTEMPTS = { DM: 6, giocatore: 9 };
var V22_PING_RATE_MS = 2000;      /* giocatore: max 1 ping ogni 2 s */
var V22_PING_DM_RATE_MS = 700;    /* DM: anti-doppio-clic, non un freno */
var V22_PING_TTL_MS = 3000;       /* anello visibile ~3 s */
var V22_PING_MAX_ACTIVE = 12;     /* anelli contemporanei al massimo */
var V22_PING_MAX_MAP = 30000;     /* coordinate mondo plausibili */
var V22_DIAG_STEPS = {
  DM: [
    { id: "broker",  label: "Servizio di incontro (broker) raggiunto" },
    { id: "id",      label: "Codice registrato: sessione in attesa" },
    { id: "canale",  label: "Canale dati con un giocatore aperto" },
    { id: "ice",     label: "Strada di rete (ICE: locale / STUN / relay)" },
    { id: "hello",   label: "Giocatore ammesso (hello + snapshot inviato)" }
  ],
  giocatore: [
    { id: "broker",  label: "Servizio di incontro (broker) raggiunto" },
    { id: "id",      label: "DM cercato con il codice" },
    { id: "canale",  label: "Canale dati con il DM aperto" },
    { id: "ice",     label: "Strada di rete (ICE: locale / STUN / relay)" },
    { id: "hello",   label: "Benvenuto del DM ricevuto: sei dentro" }
  ]
};
var V22_STEP_ICONS = { attesa: "○", "in-corso": "◐", ok: "●",
                       errore: "✕", saltato: "–" };

function v22Esc(s) {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
function v22Now(opts) {
  return (opts && typeof opts.now === "number") ? opts.now : Date.now();
}

/* =====================================================================
   1) DIAGNOSTICA PASSO-PASSO
   Stato leggero, solo in memoria. Un pannello per lato (DM/giocatore):
   cinque passi con stato attesa/in-corso/ok/errore/saltato, conteggio
   candidati ICE per tipo e coppia scelta. Il log testuale esistente
   (sessionDiag) resta: qui si aggiunge la vista strutturata.
   ===================================================================== */
function v22DiagNew(side, now) {
  side = (side === "DM") ? "DM" : "giocatore";
  var steps = {};
  V22_DIAG_STEPS[side].forEach(function (s) {
    steps[s.id] = { status: "attesa", detail: "", at: 0 };
  });
  return {
    side: side, startedAt: (typeof now === "number" ? now : Date.now()),
    attempt: 0, mode: 0, steps: steps,
    candidates: { host: 0, srflx: 0, prflx: 0, relay: 0, altro: 0 },
    candidateErrors: [],          /* solo codici/host server, mai IP */
    selectedPair: null,           /* {local, remote, protocol} tipi soli */
    lastError: null,              /* {phase, type, detail} */
    dedicatedRelay: false,        /* endpoint relay configurato qui */
    selfTest: []                  /* righe autoverifica sanificate */
  };
}
/* Nuovo tentativo: passi e candidati ripartono, resta il conteggio. */
function v22DiagResetAttempt(diag, attempt, mode, now) {
  if (!diag) return diag;
  diag.attempt = attempt || 1;
  diag.mode = (typeof mode === "number") ? mode : 0;
  diag.startedAt = (typeof now === "number" ? now : Date.now());
  diag.candidates = { host: 0, srflx: 0, prflx: 0, relay: 0, altro: 0 };
  diag.candidateErrors = [];
  diag.selectedPair = null;
  diag.lastError = null;
  Object.keys(diag.steps).forEach(function (id) {
    diag.steps[id] = { status: "attesa", detail: "", at: 0 };
  });
  v22DiagMark(diag, "broker", "in-corso",
    "Tentativo " + diag.attempt + ", strategia «" +
    V22_ICE_MODE_NAMES[diag.mode] + "»…", now);
  return diag;
}
function v22DiagMark(diag, stepId, status, detail, now) {
  if (!diag || !diag.steps[stepId]) return diag;
  if (!V22_STEP_ICONS[status]) status = "attesa";
  diag.steps[stepId].status = status;
  if (detail != null) diag.steps[stepId].detail = String(detail).slice(0, 220);
  diag.steps[stepId].at = (typeof now === "number" ? now : Date.now());
  return diag;
}
/* Registra un candidato ICE tenendo SOLO tipo e protocollo.
   Accetta la stringa candidate grezza oppure il tipo già estratto;
   l'indirizzo non viene mai letto né conservato. */
function v22DiagCandidate(diag, candidateOrType) {
  if (!diag) return null;
  var type = "";
  var s = String(candidateOrType || "");
  var m = /\btyp\s+(host|srflx|prflx|relay)\b/.exec(s);
  if (m) type = m[1];
  else if (/^(host|srflx|prflx|relay)$/.test(s.trim())) type = s.trim();
  else type = "altro";
  diag.candidates[type] = (diag.candidates[type] || 0) + 1;
  return type;
}
function v22DiagCandidateError(diag, errorCode, serverHost) {
  if (!diag) return;
  var host = String(serverHost || "").replace(/^(stun|turn|turns):/, "")
    .split(/[?:/]/)[0].slice(0, 80);
  /* un host che è un IP non entra: solo nomi di server STUN/TURN */
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.indexOf(":") >= 0)
    host = "";
  var entry = { code: String(errorCode || "?").slice(0, 12), host: host };
  var dup = diag.candidateErrors.some(function (e) {
    return e.code === entry.code && e.host === entry.host;
  });
  if (!dup && diag.candidateErrors.length < 8)
    diag.candidateErrors.push(entry);
}
function v22DiagSelectedPair(diag, localType, remoteType, protocol) {
  if (!diag) return;
  var clean = function (t) {
    return /^(host|srflx|prflx|relay)$/.test(String(t || "")) ? t : "?";
  };
  diag.selectedPair = {
    local: clean(localType), remote: clean(remoteType),
    protocol: /^(udp|tcp)$/i.test(String(protocol || ""))
      ? String(protocol).toUpperCase() : "?"
  };
  var viaRelay = diag.selectedPair.local === "relay" ||
                 diag.selectedPair.remote === "relay";
  v22DiagMark(diag, "ice", "ok",
    "Strada scelta: " + diag.selectedPair.local + " ↔ " +
    diag.selectedPair.remote + " via " + diag.selectedPair.protocol +
    (viaRelay ? " (relay TURN)" : " (diretta)") + ".");
}
function v22DiagCandidateSummary(diag) {
  if (!diag) return "nessun candidato ancora";
  var c = diag.candidates;
  var parts = [];
  if (c.host)  parts.push("rete locale (host) ×" + c.host);
  if (c.srflx) parts.push("via STUN (srflx) ×" + c.srflx);
  if (c.prflx) parts.push("riflessivo (prflx) ×" + c.prflx);
  if (c.relay) parts.push("relay TURN ×" + c.relay);
  if (c.altro) parts.push("altro ×" + c.altro);
  return parts.length ? parts.join(", ") : "nessun candidato ancora";
}
function v22DiagFail(diag, phase, errorType, detail, now) {
  if (!diag) return diag;
  diag.lastError = { phase: String(phase || ""), type: String(errorType || ""),
                     detail: String(detail || "").slice(0, 220) };
  var stepByPhase = { broker: "broker", id: "id", "peer-unavailable": "id",
                      canale: "canale", ice: "ice", hello: "hello",
                      benvenuto: "hello" };
  var step = stepByPhase[phase] || stepByPhase[errorType];
  if (step) v22DiagMark(diag, step, "errore", detail, now);
  return diag;
}
/* Verdetto in italiano semplice: dove si è bloccato e cosa fare.
   È la riga che conta per chi copia la diagnostica e la manda al DM. */
function v22DiagVerdict(diag) {
  if (!diag) return { level: "attesa", title: "Nessun tentativo ancora.",
    advice: "Avvia la sessione (DM) o entra con il codice (giocatore)." };
  var st = diag.steps, err = diag.lastError || {};
  var c = diag.candidates;
  if (st.hello.status === "ok")
    return { level: "ok",
      title: diag.side === "DM"
        ? "Collegamento riuscito: almeno un giocatore è dentro."
        : "Collegamento riuscito: sei dentro la sessione.",
      advice: diag.selectedPair &&
        (diag.selectedPair.local === "relay" ||
         diag.selectedPair.remote === "relay")
        ? "La strada passa dal relay TURN: normale con reti mobili/CGNAT."
        : "La strada è diretta tra i dispositivi." };
  if (err.type === "codice" || err.type === "pieno" || err.type === "kicked")
    return { level: "errore",
      title: err.type === "codice" ? "Il DM ha rifiutato il codice."
        : err.type === "pieno" ? "La sessione è piena."
        : "Sei stato espulso dal DM.",
      advice: err.type === "codice"
        ? "Controlla il codice carattere per carattere; se il DM l'ha rigenerato serve quello nuovo. Non è un problema di rete."
        : "Chiedi al DM: non è un problema di rete, riprovare da solo non serve." };
  if (err.type === "peer-unavailable")
    return { level: "errore",
      title: "Sessione non trovata sul servizio di incontro.",
      advice: "Codice sbagliato, DM non ancora in sessione (o già chiusa), " +
        "oppure versioni di Braciere diverse tra DM e telefono: " +
        "aggiornate entrambi e riprovate." };
  if (err.type === "unavailable-id")
    return { level: "errore",
      title: "Il codice risulta ancora registrato da una sessione precedente.",
      advice: "Aspetta qualche secondo e riprova; se persiste, rigenera il codice." };
  if (st.broker.status === "errore")
    return { level: "errore",
      title: "Il servizio di incontro (broker) non risponde.",
      advice: "Controlla la connessione internet di questo dispositivo " +
        "(dati mobili/Wi-Fi, VPN o firewall che bloccano). " +
        "Senza broker i dispositivi non possono trovarsi." };
  if (st.ice.status === "errore" || err.phase === "ice") {
    if (!c.relay && diag.mode !== 1)
      return { level: "errore",
        title: "Le due reti non si raggiungono in diretta (NAT/CGNAT) e non è arrivato nessun candidato relay.",
        advice: "Il prossimo tentativo forza il relay TURN. Se fallisce " +
          "anche quello, serve il relay dedicato (box «Relay per rete mobile») oppure cambiare rete (es. Wi-Fi invece dei dati mobili)." };
    if (!c.relay && diag.mode === 1)
      return { level: "errore",
        title: "Relay forzato ma nessun candidato relay ricevuto: nessun relay raggiungibile da questa rete (i gratuiti sono dichiarati inaffidabili).",
        advice: "Prova un'altra rete, oppure imposta un relay TURN " +
          "dedicato nel box «Relay per rete mobile» (il QR/link del DM lo porta già ai telefoni)." };
    return { level: "errore",
      title: "Strada di rete non trovata (ICE fallito) pur avendo candidati " +
        v22DiagCandidateSummary(diag) + ".",
      advice: "Riprovo con un'altra strategia; se si ripete, copia la " +
        "diagnostica e mandala al DM. Un relay TURN dedicato risolve " +
        "quasi sempre i casi CGNAT." };
  }
  if (st.canale.status === "ok" && st.hello.status === "errore")
    return { level: "errore",
      title: "Canale aperto ma il saluto (hello/benvenuto) non è andato a buon fine.",
      advice: "Probabile versione di Braciere diversa tra DM e telefono: " +
        "aggiornate entrambi alla stessa versione e riprovate." };
  if (st.broker.status === "ok" && st.canale.status !== "ok")
    return { level: "in-corso",
      title: diag.side === "DM"
        ? "Sessione registrata: in attesa che un giocatore si colleghi."
        : "Broker raggiunto: sto cercando il DM e negoziando la rete…",
      advice: diag.side === "DM"
        ? "Manda il codice al gruppo e tieni aperta questa finestra."
        : "Se resta così oltre ~25 secondi, cambio strategia da solo (relay forzato)." };
  return { level: "in-corso", title: "Collegamento in corso…",
    advice: "Attendi qualche secondo: i passi qui sopra dicono dove siamo." };
}
/* Pulisce un testo prima di copiarlo: via IP, codice sessione,
   credenziali e URL (l'endpoint TURN può contenere token). */
function v22DiagSanitize(text, secrets) {
  if (typeof BraciereSessionCore !== "undefined" &&
      BraciereSessionCore.sanitizeDiagText)
    return BraciereSessionCore.sanitizeDiagText(text, secrets);
  var s = String(text == null ? "" : text);
  s = s.replace(/https?:\/\/[^\s"'<>]+/gi, "[indirizzo rimosso]");
  s = s.replace(/\b\d{1,3}(\.\d{1,3}){3}(:\d{1,5})?\b/g, "[IP rimosso]");
  s = s.replace(/\b[A-Z0-9]{5}-[A-Z0-9]{5}\b/g, "XXXXX-XXXXX");
  return s;
}
/* Testo copiabile completo: verdetto in testa, passi, candidati,
   poi il log dettagliato esistente (già ripulito). */
function v22DiagText(diag, opts) {
  opts = opts || {};
  var verdict = v22DiagVerdict(diag);
  if (typeof BraciereSessionCore !== "undefined" &&
      BraciereSessionCore.diagReport) {
    return BraciereSessionCore.diagReport({
      side: diag ? diag.side : "",
      version: opts.version || V22_VERSION,
      surface: opts.surface || "app Braciere",
      userAgent: opts.userAgent ||
        (typeof navigator !== "undefined" ? navigator.userAgent : ""),
      tauri: opts.tauri, webrtc: opts.webrtc,
      attempt: diag ? diag.attempt : 0,
      mode: diag ? diag.mode : 0,
      verdict: verdict,
      dedicatedRelay: !!(diag && diag.dedicatedRelay),
      steps: diag ? V22_DIAG_STEPS[diag.side].map(function (def) {
        var st = diag.steps[def.id];
        return { label: def.label, status: st.status, detail: st.detail };
      }) : [],
      candidates: diag ? diag.candidates : null,
      candidateErrors: diag ? diag.candidateErrors : [],
      selectedPair: diag ? diag.selectedPair : null,
      selfTest: diag ? diag.selfTest : [],
      logLines: opts.logLines || [],
      secrets: opts.secrets || []
    });
  }
  var lines = [];
  lines.push("Braciere " + (opts.version || V22_VERSION) +
    " · diagnostica collegamento " + (diag ? diag.side : ""));
  lines.push("Esito: " + verdict.title);
  lines.push("Cosa fare: " + verdict.advice);
  if (diag) {
    lines.push("Tentativo: " + (diag.attempt || 0) +
      " · strategia ICE: " + V22_ICE_MODE_NAMES[diag.mode || 0]);
    lines.push("Candidati ICE: " + v22DiagCandidateSummary(diag) + ".");
  }
  if (opts.logLines && opts.logLines.length) {
    lines.push("Log dettagliato:");
    lines.push(opts.logLines.join("\n"));
  }
  return v22DiagSanitize(lines.join("\n"), opts.secrets);
}
/* Disegna il pannello passi dentro un contenitore esistente.
   Nessun innerHTML con dati non ripuliti: tutto passa da v22Esc. */
function v22DiagRender(diag, el) {
  if (!diag || !el || typeof document === "undefined") return;
  var verdict = v22DiagVerdict(diag);
  var html = '<ol class="v22-diag-steps">' +
    V22_DIAG_STEPS[diag.side].map(function (def) {
      var s = diag.steps[def.id];
      return '<li class="v22-diag-step is-' + s.status + '">' +
        '<span class="v22-diag-ico" aria-hidden="true">' +
        V22_STEP_ICONS[s.status] + "</span>" +
        '<span class="v22-diag-body"><b>' + v22Esc(def.label) + "</b>" +
        (s.detail ? "<small>" + v22Esc(s.detail) + "</small>" : "") +
        "</span></li>";
    }).join("") + "</ol>" +
    '<p class="v22-diag-cands">Candidati ICE: ' +
    v22Esc(v22DiagCandidateSummary(diag)) + ".</p>" +
    '<p class="v22-diag-verdict is-' + verdict.level + '" role="status"><b>' +
    v22Esc(verdict.title) + "</b> " + v22Esc(verdict.advice) + "</p>";
  el.innerHTML = html;
}
/* Copia con ripiego textarea; mai silenziosa: ritorna Promise<bool>
   e chiama onDone(ok) così l'UI può dire com'è andata. */
function v22DiagCopy(diag, opts) {
  opts = opts || {};
  var text = v22DiagText(diag, opts);
  var done = function (ok) {
    if (typeof opts.onDone === "function") opts.onDone(ok, text);
    else if (typeof showGlobalToast === "function")
      showGlobalToast(ok
        ? "Diagnostica copiata: incollala dove vuoi (niente IP, niente codice)."
        : "Copia automatica non riuscita: apri la diagnostica e copia il testo a mano.",
        !ok);
    return ok;
  };
  var fallback = function () {
    try {
      var ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.focus(); ta.select();
      var ok = document.execCommand("copy");
      ta.remove();
      return !!ok;
    } catch (e) { return false; }
  };
  if (typeof navigator !== "undefined" && navigator.clipboard &&
      navigator.clipboard.writeText)
    return navigator.clipboard.writeText(text)
      .then(function () { return done(true); },
            function () { return done(fallback()); });
  return Promise.resolve(done(fallback()));
}

/* =====================================================================
   2) FALLBACK AUTOMATICO ROBUSTO (backoff + max tentativi)
   Sostituisce i ritardi fissi attuali (DM 1,5 s; giocatore già
   esponenziale ma senza tetto iniziale né messaggi per strategia).
   Puro e testabile: il chiamante esegue delay/mode/messaggio.
   ===================================================================== */
/* Ritardo prima del tentativo numero `retryNumber` (1 = primo retry):
   1,5 s → 3 → 6 → 12 → 24 → tetto 30 s, più jitter fino a +25%
   (max 1 s) per non far ripartire tutti i telefoni in sincrono. */
function v22BackoffMs(retryNumber, rand) {
  var n = Math.max(1, Math.floor(retryNumber) || 1);
  var base = Math.min(30000, 1500 * Math.pow(2, n - 1));
  var r = (typeof rand === "function") ? rand() : Math.random();
  r = Math.min(1, Math.max(0, +r || 0));
  return Math.round(base + r * Math.min(1000, base * 0.25));
}
function v22ModeForAttempt(attempt) {
  var i = Math.max(1, Math.floor(attempt) || 1) - 1;
  return V22_MODE_SEQUENCE[Math.min(i, V22_MODE_SEQUENCE.length - 1)];
}
var V22_FATAL_ERRORS = { codice: 1, pieno: 1, kicked: 1,
                         "browser-incompatible": 1, "codice-non-valido": 1 };
/* Piano di retry dopo un tentativo fallito.
   opts: { side, failedAttempt, errorType, phase, welcomedOnce, rand }
   - welcomedOnce=true (riconnessione dopo essere stati dentro):
     si riprova sempre, con backoff a tetto: la sessione era viva.
   - Primo ingresso/avvio: tetto V22_MAX_ATTEMPTS, poi stop con
     messaggio chiaro e rimando alla diagnostica copiabile.
   - unavailable-id (DM): stessa strategia, attesa più lunga (la
     registrazione precedente deve scadere sul broker), max 4.
   - ICE fallito al primo tentativo: relay forzato quasi subito
     (0,8 s), aspettare non aiuta contro il CGNAT. */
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
        : "Collegamento non riuscito dopo " + max + " tentativi " +
          "(normale, relay forzato e ultimo tentativo). ") +
        "Controlla connessione e codice, poi riprova. Se persiste, " +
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

/* =====================================================================
   3) PING MAPPA
   Protocollo (SESSION_PROTO invariato, nuovi tipi):
     giocatore → DM : { v, t:"map-ping", x, y }     (coordinate mondo)
     DM → giocatori : { v, t:"map-ping", id, x, y, from, role }
   Il nome `from` lo mette il DM da player.name (mai dal messaggio),
   il colore lo sceglie il DM. "ping" resta il battito di heartbeat.
   ===================================================================== */
function v22PingCleanName(name) {
  return String(name == null ? "" : name)
    .replace(/[\u0000-\u001f\u007f<>]/g, " ")
    .replace(/\s+/g, " ").trim().slice(0, 40) || "Giocatore";
}
function v22PingCleanColor(color, fallback) {
  return /^#[0-9a-f]{6}$/i.test(String(color || ""))
    ? String(color).toLowerCase() : (fallback || "#b44d18");
}
/* Validazione lato DM di un map-ping in arrivo. ctx:
   { mapW, mapH, now, lastPingAt, hello, fogged }
   Rifiuta (con motivo italiano, mai in silenzio verso il mittente):
   prima dell'hello, coordinate non numeriche/finite, fuori mappa,
   più di 1 ping ogni 2 s. Sotto nebbia: il DM lo vede, ma NON si
   ritrasmette agli altri (rivelerebbe un punto segreto). */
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
/* Validazione lato ricevente (giocatore): il DM è fidato ma un
   messaggio malformato non deve rompere la vista. */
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
/* Archivio effimero degli anelli attivi: tetto, dedupe per id,
   scadenza. Niente qui tocca `state` o lo snapshot. */
function v22PingStoreNew() { return { items: [] }; }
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
function v22PingStorePrune(store, now) {
  if (!store) return [];
  now = (typeof now === "number" ? now : Date.now());
  store.items = store.items.filter(function (p) { return p.until > now; });
  return store.items.slice();
}
/* Throttle locale (client): evita di mandare ping che il DM
   rifiuterebbe comunque; il limite vero resta quello lato DM. */
function v22PingThrottleNew(rateMs) {
  return { rateMs: rateMs || V22_PING_RATE_MS, lastAt: 0 };
}
function v22PingThrottleTry(throttle, now) {
  now = (typeof now === "number" ? now : Date.now());
  if (throttle.lastAt && now - throttle.lastAt < throttle.rateMs)
    return { ok: false, waitMs: throttle.rateMs - (now - throttle.lastAt) };
  throttle.lastAt = now;
  return { ok: true, waitMs: 0 };
}

/* ---------- rendering anelli (browser) ----------
   Superfici registrate: mappa DM (#mapViewport, vista `view`) e
   schermi giocatori (.player-map, screen.view). Gli anelli sono DOM
   sopra canvas/pedine, pointer-events:none, riposizionati a ogni
   pan/zoom dagli hook in integrazione.md. */
var v22PingStore = v22PingStoreNew();
var v22PingSurfaces = {};   /* id -> {container, layer, getView} */
var v22PingTimer = null;
function v22PingRegisterSurface(id, container, getView) {
  if (typeof document === "undefined" || !container) return null;
  var layer = container.querySelector(":scope > .v22-ping-layer");
  if (!layer) {
    layer = document.createElement("div");
    layer.className = "v22-ping-layer";
    layer.setAttribute("aria-hidden", "true");
    container.appendChild(layer);
  }
  v22PingSurfaces[id] = { container: container, layer: layer,
                          getView: getView };
  v22PingReposition();
  return layer;
}
function v22PingUnregisterSurface(id) { delete v22PingSurfaces[id]; }
function v22PingShow(ping) {
  var item = v22PingStoreAdd(v22PingStore, ping);
  if (!item) return null;
  Object.keys(v22PingSurfaces).forEach(function (id) {
    var surface = v22PingSurfaces[id];
    if (!surface.layer.isConnected) { delete v22PingSurfaces[id]; return; }
    var el = document.createElement("span");
    el.className = "v22-ping is-" + item.role;
    el.dataset.pingId = item.id;
    el.style.setProperty("--v22-ping-color", item.color);
    var ring = document.createElement("i");
    ring.className = "v22-ping-ring";
    var dot = document.createElement("i");
    dot.className = "v22-ping-dot";
    var label = document.createElement("b");
    label.className = "v22-ping-label";
    label.textContent = item.role === "dm" ? "DM" : item.from;
    el.appendChild(ring); el.appendChild(dot); el.appendChild(label);
    surface.layer.appendChild(el);
  });
  v22PingReposition();
  if (v22PingTimer) clearTimeout(v22PingTimer);
  v22PingTimer = setTimeout(v22PingCleanup, V22_PING_TTL_MS + 60);
  return item;
}
function v22PingCleanup() {
  var alive = {};
  v22PingStorePrune(v22PingStore).forEach(function (p) { alive[p.id] = 1; });
  Object.keys(v22PingSurfaces).forEach(function (id) {
    var layer = v22PingSurfaces[id].layer;
    Array.prototype.slice.call(layer.children).forEach(function (el) {
      if (!alive[el.dataset.pingId]) el.remove();
    });
  });
  if (v22PingStore.items.length) {
    if (v22PingTimer) clearTimeout(v22PingTimer);
    v22PingTimer = setTimeout(v22PingCleanup, 400);
  }
}
/* Da chiamare dopo ogni pan/zoom/resize (positionTokens DM,
   positionPlayerTokens/drawPlayerMap giocatori). */
function v22PingReposition() {
  if (typeof document === "undefined") return;
  var items = v22PingStorePrune(v22PingStore);
  var byId = {};
  items.forEach(function (p) { byId[p.id] = p; });
  Object.keys(v22PingSurfaces).forEach(function (id) {
    var surface = v22PingSurfaces[id];
    var view = null;
    try { view = surface.getView && surface.getView(); } catch (e) {}
    var is3d = (id === "dm" && typeof window.BraciereMap3D === "object" &&
      window.BraciereMap3D &&
      typeof window.BraciereMap3D.projectWorld === "function");
    Array.prototype.slice.call(surface.layer.children).forEach(function (el) {
      var p = byId[el.dataset.pingId];
      if (!p) { el.remove(); return; }
      var sx = null, sy = null;
      if (is3d) {
        var q = null;
        try { q = window.BraciereMap3D.projectWorld("dm", p.x, p.y); }
        catch (e) { q = null; }
        if (q && isFinite(q.x) && isFinite(q.y)) { sx = q.x; sy = q.y; }
      }
      if (sx === null) {
        if (!view || !isFinite(view.scale)) {
          el.style.display = "none"; return;
        }
        el.style.display = "";
        sx = p.x * view.scale + view.ox;
        sy = p.y * view.scale + view.oy;
      } else {
        el.style.display = "";
      }
      el.style.transform = "translate(" + sx + "px," + sy + "px)";
    });
  });
}

/* ---------- azioni ping DM / giocatore (browser) ----------
   Usano le globali esistenti se presenti (state, worldSize,
   screenToWorld, pointFogged, dmSession, sessionSend, joinState,
   showGlobalToast, playerChannel); in loro assenza dicono perché
   non possono partire, mai in silenzio. */
var v22DmPingThrottle = v22PingThrottleNew(V22_PING_DM_RATE_MS);
var v22JoinPingThrottle = v22PingThrottleNew(V22_PING_RATE_MS);
function v22PingToast(msg, isErr) {
  if (typeof showGlobalToast === "function") showGlobalToast(msg, !!isErr);
}
function v22PingId() {
  return "p" + Date.now().toString(36) + "-" +
    Math.random().toString(36).slice(2, 8);
}
/* DM segnala un punto (coordinate mondo): anello locale subito,
   broadcast ai collegati, eco alla vista giocatori locale
   (anteprima/finestra #player via BroadcastChannel esistente).
   Sotto nebbia NON si trasmette: rivelerebbe il punto segreto. */
function v22DmPingAt(point) {
  if (!point || !isFinite(point.x) || !isFinite(point.y)) {
    v22PingToast("Punto non valido sulla mappa.", true);
    return { ok: false, code: "coordinate" };
  }
  var gate = v22PingThrottleTry(v22DmPingThrottle);
  if (!gate.ok) return { ok: false, code: "troppo-frequente" };
  var ws = (typeof worldSize === "function") ? worldSize()
    : { w: 1600, h: 1100 };
  var x = Math.round(Math.min(Math.max(point.x, 0), ws.w));
  var y = Math.round(Math.min(Math.max(point.y, 0), ws.h));
  var fogged = (typeof pointFogged === "function")
    ? pointFogged({ x: x, y: y }) : false;
  var ping = { id: v22PingId(), x: x, y: y, from: "DM", role: "dm",
               color: "#b44d18" };
  v22PingShow(ping);
  if (fogged) {
    v22PingToast("Punto sotto la nebbia: anello solo per te, " +
      "non trasmesso ai giocatori (rivelerebbe la zona segreta).", true);
    return { ok: true, code: "nebbia", broadcast: false, ping: ping };
  }
  var sent = 0;
  if (typeof dmSession !== "undefined" && dmSession.active &&
      typeof sessionPlayerList === "function" &&
      typeof sessionSend === "function") {
    sessionPlayerList().forEach(function (player) {
      sessionSend(player, { v: SESSION_PROTO, t: "map-ping",
        id: ping.id, x: x, y: y, from: "DM", role: "dm",
        color: ping.color });
      sent++;
    });
  }
  if (typeof playerChannel !== "undefined" && playerChannel) {
    try { playerChannel.postMessage({ type: "map-ping", ping: ping }); }
    catch (e) { /* vista locale assente: l'anello DM resta visibile */ }
  }
  v22PingToast(sent
    ? "Punto segnalato ai giocatori collegati."
    : "Punto segnalato sulla tua mappa (nessun giocatore collegato).");
  return { ok: true, code: "ok", broadcast: true, sent: sent, ping: ping };
}
/* Strumento DM "ping" o Alt+clic: da agganciare in mapToolPointerDown
   / bindMapPointer (vedi integrazione.md). Ritorna true se consumato. */
function v22DmPingPointerDown(e) {
  if (!e || (e.pointerType === "mouse" && e.button !== 0)) return false;
  var isTool = (typeof toolMode !== "undefined" && toolMode === "ping");
  if (!isTool && !e.altKey) return false;
  if (typeof editor !== "undefined" && editor.on) return false;
  if (typeof screenToWorld !== "function") return false;
  v22DmPingAt(screenToWorld(e));
  return true;
}
/* Lato DM: messaggio map-ping da un giocatore già ammesso.
   Nome e colore li decide il DM; il mittente riceve sempre un ack
   (map-ping-ack) così sa se il segnale è arrivato o perché no. */
function v22DmHandleMapPing(player, data) {
  var ws = (typeof worldSize === "function") ? worldSize()
    : { w: 1600, h: 1100 };
  var fogged = false;
  if (data && isFinite(data.x) && isFinite(data.y) &&
      typeof pointFogged === "function")
    fogged = pointFogged({ x: data.x, y: data.y });
  var verdict = v22PingValidate(data, {
    mapW: ws.w, mapH: ws.h, hello: !!(player && player.hello),
    lastPingAt: player ? (player.lastMapPingAt || 0) : 0, fogged: fogged
  });
  var ack = function (ok, msg) {
    if (typeof sessionSend === "function")
      sessionSend(player, { v: SESSION_PROTO, t: "map-ping-ack",
                            ok: ok, msg: msg });
  };
  if (!verdict.ok) { ack(false, verdict.message); return verdict; }
  player.lastMapPingAt = verdict.at;
  var ping = { id: v22PingId(), x: verdict.x, y: verdict.y,
               from: v22PingCleanName(player.name), role: "giocatore",
               color: v22PingCleanColor(player.pingColor, "#4d7c3a") };
  v22PingShow(ping);
  v22PingToast(ping.from + " segnala un punto sulla mappa.");
  if (verdict.broadcast && typeof sessionPlayerList === "function" &&
      typeof sessionSend === "function") {
    sessionPlayerList().forEach(function (other) {
      sessionSend(other, { v: SESSION_PROTO, t: "map-ping",
        id: ping.id, x: ping.x, y: ping.y, from: ping.from,
        role: "giocatore", color: ping.color });
    });
    if (typeof playerChannel !== "undefined" && playerChannel) {
      try { playerChannel.postMessage({ type: "map-ping", ping: ping }); }
      catch (e) {}
    }
  }
  ack(true, verdict.message);
  return verdict;
}
/* Giocatore collegato segnala un punto della propria vista.
   Anello locale immediato (feedback), invio al DM che valida e
   ritrasmette: l'eco con lo stesso contenuto sostituisce l'anello. */
function v22JoinSendMapPing(point) {
  if (typeof joinState === "undefined" || !joinState.conn ||
      !joinState.conn.open || !joinState.welcomed) {
    if (typeof joinPill === "function")
      joinPill("Non collegato: segnale non inviato", "off");
    return { ok: false, code: "non-collegato" };
  }
  var gate = v22PingThrottleTry(v22JoinPingThrottle);
  if (!gate.ok) {
    if (typeof joinPill === "function")
      joinPill("Un segnale ogni due secondi: aspetta un attimo.", "off");
    return { ok: false, code: "troppo-frequente", waitMs: gate.waitMs };
  }
  if (!point || !isFinite(point.x) || !isFinite(point.y))
    return { ok: false, code: "coordinate" };
  var x = Math.round(point.x), y = Math.round(point.y);
  try {
    joinState.conn.send({ v: SESSION_PROTO, t: "map-ping", x: x, y: y });
  } catch (e) {
    if (typeof joinPill === "function")
      joinPill("Segnale non inviato: connessione assente", "off");
    return { ok: false, code: "invio" };
  }
  v22PingShow({ id: v22PingId(), x: x, y: y,
                from: joinState.name || "Tu", role: "giocatore",
                color: "#4d7c3a" });
  return { ok: true, code: "ok" };
}
/* Ricezione lato giocatore / vista locale: valida e mostra. */
function v22PingReceive(msg, mapSize) {
  var verdict = v22PingValidateIncoming(msg, {
    mapW: mapSize && mapSize.w, mapH: mapSize && mapSize.h
  });
  if (!verdict.ok) return verdict;
  v22PingShow(verdict.ping);
  return verdict;
}

/* Export per i test Node; nel browser resta tutto globale come il
   resto di Braciere (nessun modulo, nessuna build). */
if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    V22_VERSION: V22_VERSION, V22_ICE_MODE_NAMES: V22_ICE_MODE_NAMES,
    V22_MODE_SEQUENCE: V22_MODE_SEQUENCE, V22_MAX_ATTEMPTS: V22_MAX_ATTEMPTS,
    V22_PING_RATE_MS: V22_PING_RATE_MS, V22_PING_TTL_MS: V22_PING_TTL_MS,
    v22DiagNew: v22DiagNew, v22DiagResetAttempt: v22DiagResetAttempt,
    v22DiagMark: v22DiagMark, v22DiagCandidate: v22DiagCandidate,
    v22DiagCandidateError: v22DiagCandidateError,
    v22DiagSelectedPair: v22DiagSelectedPair,
    v22DiagCandidateSummary: v22DiagCandidateSummary,
    v22DiagFail: v22DiagFail, v22DiagVerdict: v22DiagVerdict,
    v22DiagSanitize: v22DiagSanitize, v22DiagText: v22DiagText,
    v22BackoffMs: v22BackoffMs, v22ModeForAttempt: v22ModeForAttempt,
    v22RetryPlan: v22RetryPlan,
    v22PingCleanName: v22PingCleanName, v22PingCleanColor: v22PingCleanColor,
    v22PingValidate: v22PingValidate,
    v22PingValidateIncoming: v22PingValidateIncoming,
    v22PingStoreNew: v22PingStoreNew, v22PingStoreAdd: v22PingStoreAdd,
    v22PingStorePrune: v22PingStorePrune,
    v22PingThrottleNew: v22PingThrottleNew,
    v22PingThrottleTry: v22PingThrottleTry
  };
}

