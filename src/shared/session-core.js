/* Braciere — nucleo condiviso della sessione giocatori.
   Unica fonte per protocollo, codici, peer-id derivato dal codice,
   collegamento diretto, stato host e diagnostica sanificata.
   Incluso nel frontend principale dal build e caricato come script
   dalla pagina Sessione autonoma; in Node è un modulo CommonJS usato
   anche dai moduli puri/test.

   Collegamento diretto zero-config (5.0, richiesta Mauro): WebRTC
   peer-to-peer, PeerJS pubblico solo segnalazione (far incontrare i
   dispositivi, nessun account), STUN solo scoperta degli indirizzi.
   Nessun TURN obbligatorio e nessuna impostazione relay per
   l'utente: niente account Cloudflare, chiavi o endpoint da
   incollare. I TURN gratuiti noti risultano morti sulle reti provate
   (errori 701, nessun candidato relay): non sono un fallback
   zero-config vero, quindi non stanno in lista e non vengono
   promessi. Se il diretto non passa (NAT simmetrico/CGNAT), l'errore
   è chiaro con alternative stessa Wi-Fi/hotspot/riprova. Un
   giocatore 4.x che porta un suo candidato relay può comunque
   accoppiarsi con host/srflx di questo lato: compatibilità sul filo
   invariata (protocollo v1, peer-id dal codice, hello). */
(function (global) {
  "use strict";

  var VERSION = "5.0.0";
  var PROTO = 1;
  var CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  var CODE_RE = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{10}$/;
  var TURN_ENDPOINT_KEY = "braciere-turn-endpoint-v1";
  var TURN_ENDPOINTS_V2_KEY = "braciere-turn-endpoints-v2";
  var TURN_CONFIG_KEY = "braciere-turn-config-v1";
  /* Chiavi legacy relay: solo per pulizia, mai lette per collegarsi. */
  /* Etichetta storica del box relay, tenuta solo come alias
     compatibilità: nessuna superficie chiede più di impostare un
     relay, il collegamento è diretto e senza configurazione. */
  var RELAY_LABEL = "Collegamento diretto (nessuna impostazione)";
  /* Strategie giocatore: tutte dirette (host/srflx via STUN), cambia
     solo la raccolta. Mai solo-relay, mai predefinita PeerJS con
     TURN morti dentro. */
  var ICE_MODE_NAMES = ["diretta", "diretta (nuova raccolta)",
                        "diretta (STUN singolo)"];
  /* Host TURN gratuiti dichiarati morti sulle reti provate: restano
     riconosciuti per diagnostica/compatibilità, mai in lista ICE. */
  var DEAD_TURN_HOSTS = ["openrelay.metered.ca", "turn.peerjs.com"];
  /* Stato host unico (specchio Rust braciere-net motore): ack fresco
     = vivo; oltre 30 s Degradata, oltre 90 s Recupero (invito non
     valido, Avvia raggiungibile), oltre 180 s scadenza dura Chiusa
     con pulizia. Mai «forse chiusa» permanente. */
  var HOST_LIVE_MS = 15000;
  var HOST_DEGRADATA_MS = 30000;
  var HOST_RECUPERO_MS = 90000;
  var HOST_SCADENZA_MS = 180000;
  var HOST_STATI = ["chiusa", "avvio", "attiva", "degradata",
                    "chiusura", "recupero"];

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
           Math.imul(h2 ^ (h2 >>> 16), 3266489909);
      h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^
           Math.imul(h1 ^ (h1 >>> 13), 3266489909);
      parts.push(("0000000" + (h2 >>> 0).toString(16)).slice(-8) +
                 ("0000000" + (h1 >>> 0).toString(16)).slice(-8));
    }
    return Promise.resolve("braciere2-" + parts.join("").slice(0, 40));
  }

  /* ---------- relay legacy: neutralizzato, mai configurazione ----
     Le chiavi endpoint delle versioni precedenti possono restare
     nello storage: non vengono lette per collegarsi, non compaiono
     in UI e un invito vecchio con &relay= resta valido per il solo
     codice. Le funzioni sotto tengono le firme storiche per i
     chiamanti 4.x, ma non impostano nulla. */
  function isHttpsUrl(v) {
    if (typeof v !== "string") return false;
    v = v.trim();
    if (v.length < 12 || v.length > 500) return false;
    if (!/^https:\/\/[^\s"'<>]+$/i.test(v)) return false;
    try {
      var u = new URL(v);
      return u.protocol === "https:" && !!u.hostname;
    } catch (e) { return false; }
  }
  function isPublicRelayUrl(v) {
    if (!isHttpsUrl(v)) return false;
    try {
      var u = new URL(String(v).trim());
      if (u.username || u.password) return false;
      var bad = false;
      u.searchParams.forEach(function (_val, key) {
        if (/api[-_]?key|token|secret|password|credential|auth/i.test(key))
          bad = true;
      });
      return !bad;
    } catch (e) { return false; }
  }
  function normalizeEndpoints(list, max) {
    var out = [], seen = {};
    (Array.isArray(list) ? list : []).forEach(function (v) {
      if (typeof v !== "string") return;
      v = v.trim();
      if (!isHttpsUrl(v) || seen[v]) return;
      seen[v] = 1;
      out.push(v);
    });
    return out.slice(0, max || 3);
  }
  function storageGet(storage, key) {
    try { return storage ? (storage.getItem(key) || "") : ""; }
    catch (e) { return ""; }
  }
  /* Nessun endpoint da leggere: il diretto non si configura. */
  function turnEndpoints() { return []; }
  function turnEndpoint() { return ""; }
  /* Salvare un relay non è più un'azione dell'utente: pulisce le
     chiavi legacy e dichiara lista vuota. */
  function saveTurnEndpoints(storage) {
    try {
      if (storage) {
        storage.removeItem(TURN_ENDPOINTS_V2_KEY);
        storage.removeItem(TURN_ENDPOINT_KEY);
        storage.removeItem(TURN_CONFIG_KEY);
      }
    } catch (e) {}
    return [];
  }
  function hasDedicatedRelayConfig() { return false; }
  function pulisciConfigRelayLegacy(storage) {
    return saveTurnEndpoints(storage);
  }

  /* ---------- invito: solo codice, nessun relay nel link/QR ------ */
  function buildInviteLink(base, code) {
    var c = formatCode(code);
    if (!c) return "";
    return String(base || "") + c;
  }
  /* Inviti 4.x con &relay=…: il codice resta valido, il parametro
     relay viene ignorato (mai salvato, mai usato). */
  function parseInvite(text) {
    return { code: parseCodeFromText(String(text || "")), relay: "" };
  }
  function applyInviteRelay() { return ""; }

  /* ---------- ICE diretto: STUN solo scoperta indirizzi ---------- */
  function iceUrlHost(url) {
    var m = /^(?:stun|turn|turns):([^:/?]+)/i.exec(String(url || ""));
    return m ? m[1].toLowerCase() : "";
  }
  function isDeadTurnUrl(url) {
    if (!/^turns?:/i.test(String(url || ""))) return false;
    var host = iceUrlHost(url);
    return DEAD_TURN_HOSTS.some(function (h) {
      return host === h || host.slice(-(h.length + 1)) === "." + h;
    });
  }
  function stunServers(mode) {
    if (mode === 1)
      return [{ urls: ["stun:stun.cloudflare.com:3478",
                       "stun:stun.l.google.com:19302",
                       "stun:stun1.l.google.com:19302"] }];
    if (mode === 2)
      return [{ urls: ["stun:stun.l.google.com:19302"] }];
    return [{ urls: ["stun:stun.l.google.com:19302",
                     "stun:stun1.l.google.com:19302",
                     "stun:stun.cloudflare.com:3478"] }];
  }
  function baseIceServers() { return stunServers(0); }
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
  function serverUrls(srv) {
    return Array.isArray(srv && srv.urls) ? srv.urls : [srv && srv.urls];
  }
  function hasTurnUrl(servers) {
    return (servers || []).some(function (srv) {
      return serverUrls(srv).some(function (u) {
        return /^turns?:/i.test(String(u || ""));
      });
    });
  }
  function hasDedicatedTurn(servers) {
    return (servers || []).some(function (srv) {
      return serverUrls(srv).some(function (u) {
        return /^turns?:/i.test(String(u || "")) && !isDeadTurnUrl(u);
      });
    });
  }
  /* Compone la lista ICE diretta: eventuali extra vengono filtrati
     a soli STUN (un TURN arrivato da configurazione legacy non
     entra), senza extra valgono gli STUN di serie. */
  function composeIceServers(extra) {
    var stunOnly = sanitizeIceServers(extra || []).map(function (srv) {
      var urls = serverUrls(srv).filter(function (u) {
        return /^stun:/i.test(String(u || ""));
      });
      return urls.length ? { urls: urls } : null;
    }).filter(Boolean);
    return stunOnly.length ? stunOnly : baseIceServers();
  }
  function extractIceServers(data) {
    if (!data || typeof data !== "object") return [];
    if (Array.isArray(data)) return sanitizeIceServers(data);
    if (Array.isArray(data.iceServers))
      return sanitizeIceServers(data.iceServers);
    if (data.iceServers) return sanitizeIceServers([data.iceServers]);
    if (data.urls) return sanitizeIceServers([data]);
    return [];
  }
  /* Nessuna credenziale da chiedere: firma storica, esito vuoto. */
  function fetchTurnServers(opts) {
    var diag = opts && typeof opts.onDiag === "function"
      ? opts.onDiag : null;
    if (diag) diag("Collegamento diretto: nessun relay da " +
      "configurare, STUN solo per scoprire gli indirizzi.");
    return Promise.resolve([]);
  }
  /* Opzioni Peer dirette, identiche in spirito su DM e giocatore:
     segnalazione PeerJS zero-account, ICE host/srflx. Le strategie
     1/2 variano raccolta/STUN, mai relay forzato. */
  function peerOptions(mode) {
    var m = mode === 1 || mode === 2 ? mode : 0;
    return Promise.resolve({
      debug: 0,
      config: {
        iceServers: stunServers(m),
        sdpSemantics: "unified-plan",
        iceCandidatePoolSize: m === 0 ? 4 : 0
      }
    });
  }
  /* DM: sempre strategia diretta completa (lato che aspetta). */
  function dmPeerOptions() { return peerOptions(0); }
  /* Decisione retry DM (pura): broker giù non cambia strategia. */
  function dmRetryDecision(opts) {
    opts = opts || {};
    var attempt = Math.max(1, Math.floor(opts.attempt) || 1);
    var max = opts.maxAttempts || 4;
    if (attempt >= max)
      return { shouldRetry: false, mode: 0, delayMs: 0,
               exhausted: true };
    return { shouldRetry: true, mode: 0, exhausted: false,
             delayMs: Math.min(12000, 2000 * attempt) };
  }
  function playerModeForAttempt(modeAttempts) {
    var n = Math.max(0, Math.floor(modeAttempts) || 0);
    return n % 3;
  }
  function modeAdvancesOnPhase(phase) {
    return phase === "ice" || phase === "canale";
  }
  /* Causa probabile del fallimento diretto + alternative, senza
     chiedere configurazioni: testo unico per ogni superficie. */
  function direttoFallitoTesto() {
    return "Le due reti non si raggiungono in diretta " +
      "(NAT simmetrico o CGNAT della rete dati): nessun relay da " +
      "configurare e nessun account serve. Alternative: stessa " +
      "rete Wi-Fi del DM, hotspot del telefono a cui si collega " +
      "anche il DM, oppure riprova (a volte la seconda raccolta " +
      "passa).";
  }

  /* ---------- stato host unico derivato da ack/età ----------------
     Specchio esatto di braciere-net (motore::deriva_stato_host),
     esposto anche dal ponte WASM come net.host.deriva: qui gira il
     fallback JS identico quando il WASM non c'è ancora.
     input: { locale, ackStato, ackEtaMs, sondaInCorso, sondaFallita }
       locale: stato se l'host è QUESTA finestra, altrimenti null.
       ackStato/ackEtaMs: ultimo ack dell'host (battito o pong).
       sondaInCorso: all'avvio si sta verificando se l'host salvato
         è vivo (un record persistito da solo non lo prova: kill del
         processo → riapertura senza codice esposto).
       sondaFallita: la verifica non ha avuto risposta.
     output: { stato, invitoValido, avviaAbilitato, pulizia, etaMs } */
  function normalizzaStatoHost(s) {
    s = String(s || "").toLowerCase();
    return HOST_STATI.indexOf(s) >= 0 ? s : null;
  }
  function derivaStatoHost(input) {
    input = input || {};
    var locale = normalizzaStatoHost(input.locale);
    var eta = (typeof input.ackEtaMs === "number" &&
               isFinite(input.ackEtaMs) && input.ackEtaMs >= 0)
      ? Math.floor(input.ackEtaMs) : null;
    function esito(stato, pulizia) {
      return {
        stato: stato,
        invitoValido: stato === "attiva" || stato === "degradata",
        avviaAbilitato: stato === "chiusa" || stato === "degradata" ||
          stato === "recupero",
        pulizia: !!pulizia,
        etaMs: eta
      };
    }
    if (locale && locale !== "chiusa") {
      var proprio = esito(locale, false);
      proprio.avviaAbilitato = locale === "recupero";
      return proprio;
    }
    var ack = normalizzaStatoHost(input.ackStato);
    if (!ack || eta === null) return esito("chiusa", !!ack);
    if (ack === "chiusa" || ack === "chiusura")
      return esito("chiusa", true);
    if (eta > HOST_SCADENZA_MS) return esito("chiusa", true);
    if (input.sondaFallita) return esito("chiusa", true);
    if (input.sondaInCorso) return esito("recupero", false);
    if (eta > HOST_RECUPERO_MS) return esito("recupero", false);
    if (eta > HOST_DEGRADATA_MS) return esito("degradata", false);
    return esito(ack === "recupero" ? "degradata" : ack, false);
  }
  function statoHostTesto(stato, etaMs) {
    var eta = (typeof etaMs === "number" && isFinite(etaMs))
      ? " (ultimo segnale " + Math.max(0, Math.round(etaMs / 1000)) +
        " s fa)" : "";
    switch (normalizzaStatoHost(stato) || "chiusa") {
      case "avvio": return "Sessione in avvio…";
      case "attiva": return "Sessione attiva" + eta;
      case "degradata":
        return "Sessione degradata: host lento a rispondere" + eta +
          " — il codice può ancora funzionare, verifica prima di " +
          "mandarlo.";
      case "chiusura": return "Sessione in chiusura…";
      case "recupero":
        return "Host non raggiungibile" + eta + ": puoi avviare una " +
          "nuova sessione da qui.";
      default: return "Sessione chiusa.";
    }
  }

  /* ---------- diagnostica sanificata (entrambi i lati) ---------- */
  /* Ripulisce un testo da copiare: MAI codice sessione, peer-id, nomi
     (se passati in secrets), IP, credenziali, URL completi. */
  function sanitizeDiagText(text, secrets) {
    var s = String(text == null ? "" : text);
    (Array.isArray(secrets) ? secrets : []).forEach(function (secret) {
      secret = String(secret || "").trim();
      if (secret.length < 3) return;
      s = s.split(secret).join("[rimosso]");
      var formatted = formatCode(secret);
      if (formatted && formatted !== secret)
        s = s.split(formatted).join("[rimosso]");
    });
    s = s.replace(/\bbraciere2-[0-9a-f]+\b/gi, "[peer-id rimosso]");
    s = s.replace(/\bbraciere-p-[a-z0-9]+\b/gi, "[peer-id rimosso]");
    s = s.replace(/\bbraciere-selftest-[a-z0-9]+\b/gi, "[id rimosso]");
    s = s.replace(/(?:https?|wss?|turns?|stun):\/\/[^\s"'<>]+/gi,
                  "[indirizzo rimosso]");
    s = s.replace(/\b(?:turns?|stun):[^\s"'<>]+/gi, "[server rimosso]");
    s = s.replace(/\b((?:join|relay)=)[^&\s"'<>]+/gi, "$1[rimosso]");
    s = s.replace(/https?%3A%2F%2F[^\s"'<>]+/gi, "[indirizzo rimosso]");
    s = s.replace(/\b\d{1,3}(\.\d{1,3}){3}(:\d{1,5})?\b/g, "[IP rimosso]");
    s = s.replace(/\b[0-9a-f]{0,4}(:[0-9a-f]{0,4}){3,7}\b/gi, "[IP rimosso]");
    s = s.replace(/\b[A-Z0-9]{5}-[A-Z0-9]{5}\b/g, "XXXXX-XXXXX");
    s = s.replace(
      /(credential|username|password|token|api[-_]?key|secret)\s*[:=]\s*[^\s,;]+/gi,
      "$1=[rimosso]");
    return s;
  }
  function platformInfo(userAgent, opts) {
    opts = opts || {};
    var ua = String(userAgent || "");
    var platform = "altro";
    if (/Android/i.test(ua)) platform = "Android";
    else if (/iPhone|iPad|iPod/i.test(ua)) platform = "iOS";
    else if (/Macintosh|Mac OS X/i.test(ua)) platform = "macOS";
    else if (/Windows/i.test(ua)) platform = "Windows";
    else if (/Linux/i.test(ua)) platform = "Linux";
    var browser = "altro";
    if (/Edg\//i.test(ua)) browser = "Edge";
    else if (/OPR\/|Opera/i.test(ua)) browser = "Opera";
    else if (/Firefox\//i.test(ua)) browser = "Firefox";
    else if (/Chrome\/|Chromium\//i.test(ua)) browser = "Chrome";
    else if (/Safari\//i.test(ua)) browser = "Safari";
    return {
      surface: opts.surface || "browser",
      platform: platform,
      browser: browser,
      tauri: !!opts.tauri,
      webrtc: opts.webrtc !== false
    };
  }
  function platformHints(info) {
    info = info || {};
    var hints = [];
    if (info.webrtc === false)
      hints.push(info.platform === "Linux"
        ? "WebRTC non esposto da questo motore (su Linux alcuni " +
          "webview non lo supportano): avvia la sessione da un " +
          "browser aggiornato (Chrome/Edge/Firefox)."
        : "WebRTC non disponibile in questo browser/motore: usa un " +
          "browser aggiornato.");
    if (info.platform === "macOS")
      hints.push("macOS: se la sessione è sulla stessa rete, " +
        "controlla Impostazioni di sistema → Privacy e sicurezza → " +
        "Rete locale: Braciere/il browser deve essere consentito.");
    if (info.platform === "Windows")
      hints.push("Windows: se il firewall chiede, consenti a " +
        "Braciere/il browser l'accesso alla rete (privata e " +
        "pubblica); una VPN attiva può bloccare la strada diretta.");
    if (info.platform === "Android" || info.platform === "iOS")
      hints.push("Telefono su rete dati (CGNAT): la diretta può non " +
        "passare; alternative senza configurazioni: stessa Wi-Fi " +
        "del DM, hotspot del telefono, o riprova.");
    return hints;
  }
  function candidateSummary(counts) {
    counts = counts || {};
    var parts = [];
    if (counts.host) parts.push("rete locale (host) ×" + counts.host);
    if (counts.srflx) parts.push("via STUN (srflx) ×" + counts.srflx);
    if (counts.prflx) parts.push("riflessivo (prflx) ×" + counts.prflx);
    if (counts.relay) parts.push("relay TURN ×" + counts.relay);
    if (counts.altro) parts.push("altro ×" + counts.altro);
    return parts.length ? parts.join(", ") : "nessun candidato ancora";
  }
  /* Report copiabile unico per DM, giocatore e pagina Sessione:
     percorso scelto (host/srflx/relay), tempi, causa del fallimento
     diretto. Mai codici sessione, nomi, IP, credenziali o URL.
     opts: {side, version, surface, userAgent, tauri, webrtc, attempt,
     mode, verdict:{title,advice}, steps:[{label,status,detail,at}],
     startedAt, candidates, candidateErrors:[{code,host}],
     selectedPair, selfTest:[righe], logLines, secrets} */
  function diagReport(opts) {
    opts = opts || {};
    var info = platformInfo(opts.userAgent, opts);
    var lines = [];
    lines.push("Braciere " + (opts.version || VERSION) +
      " · diagnostica collegamento " + (opts.side || "") +
      " · " + new Date(opts.now || Date.now()).toLocaleString("it-IT"));
    lines.push("Superficie: " + info.surface + " · piattaforma: " +
      info.platform + " · browser/motore: " + info.browser +
      (info.tauri ? " (app desktop)" : "") +
      " · WebRTC: " + (info.webrtc ? "disponibile" : "NON disponibile"));
    if (opts.verdict) {
      lines.push("Esito: " + opts.verdict.title);
      if (opts.verdict.advice)
        lines.push("Cosa fare: " + opts.verdict.advice);
    }
    if (opts.attempt || opts.mode != null)
      lines.push("Tentativo: " + (opts.attempt || 0) +
        " · strategia ICE: " +
        (ICE_MODE_NAMES[opts.mode || 0] || opts.mode));
    lines.push("Percorso: diretto WebRTC, segnalazione PeerJS " +
      "zero-account, STUN solo scoperta indirizzi; nessun relay " +
      "da configurare.");
    if (typeof opts.startedAt === "number" && opts.startedAt > 0)
      lines.push("Tempo dal primo tentativo: " +
        Math.max(0, ((opts.now || Date.now()) - opts.startedAt) / 1000)
          .toFixed(1) + " s.");
    if (Array.isArray(opts.steps) && opts.steps.length) {
      lines.push("Passi:");
      opts.steps.forEach(function (s) {
        var quando = (typeof s.at === "number" && s.at > 0 &&
                      typeof opts.startedAt === "number" &&
                      opts.startedAt > 0)
          ? " [+" + Math.max(0, (s.at - opts.startedAt) / 1000)
              .toFixed(1) + " s]" : "";
        lines.push("  " + s.label + " — " + s.status + quando +
          (s.detail ? " (" + s.detail + ")" : ""));
      });
    }
    lines.push("Candidati ICE: " + candidateSummary(opts.candidates) + ".");
    if (Array.isArray(opts.candidateErrors) && opts.candidateErrors.length)
      lines.push("Errori candidato ICE: " +
        opts.candidateErrors.map(function (e) {
          return e.code + (e.host ? " da " + e.host : "");
        }).join("; ") + ".");
    if (opts.selectedPair) {
      var viaRelay = opts.selectedPair.local === "relay" ||
        opts.selectedPair.remote === "relay";
      lines.push("Strada scelta: " + opts.selectedPair.local + " ↔ " +
        opts.selectedPair.remote + " via " +
        opts.selectedPair.protocol + (viaRelay
          ? " (relay portato dal dispositivo 4.x collegato)"
          : " (diretta)") + ".");
    } else if (opts.verdict && /diretta|NAT|CGNAT/i.test(
                 (opts.verdict.title || "") + " " +
                 (opts.verdict.advice || "")))
      lines.push("Causa fallimento diretto: " + direttoFallitoTesto());
    if (Array.isArray(opts.selfTest) && opts.selfTest.length) {
      lines.push("Autoverifica:");
      opts.selfTest.forEach(function (l) { lines.push("  " + l); });
    }
    platformHints(info).forEach(function (h) {
      lines.push("Nota " + info.platform + ": " + h);
    });
    if (Array.isArray(opts.logLines) && opts.logLines.length) {
      lines.push("Log dettagliato:");
      lines.push(opts.logLines.join("\n"));
    }
    return sanitizeDiagText(lines.join("\n"), opts.secrets);
  }

  /* Autoverifica ICE vera: raccoglie candidati con la lista data
     (o relay-only) e conta per tipo + errori. RTCPeerConnection
     iniettabile per i test. Mai indirizzi IP nel risultato. */
  function gatherIceCandidates(opts) {
    opts = opts || {};
    var RTC = opts.RTCPeerConnection || global.RTCPeerConnection;
    var timeoutMs = opts.timeoutMs || 8000;
    var result = { counts: { host: 0, srflx: 0, prflx: 0, relay: 0,
                             altro: 0 },
                   errors: [], gathered: false, webrtc: !!RTC };
    if (typeof RTC !== "function") return Promise.resolve(result);
    return new Promise(function (resolve) {
      var pc = null, done = false, seenErr = {};
      var finish = function () {
        if (done) return;
        done = true;
        clearTimeout(timer);
        try { if (pc) pc.close(); } catch (e) {}
        resolve(result);
      };
      var timer = setTimeout(finish, timeoutMs);
      try {
        var cfg = { iceServers: opts.iceServers || [],
                    iceCandidatePoolSize: 0 };
        if (opts.relayOnly) cfg.iceTransportPolicy = "relay";
        pc = new RTC(cfg);
      } catch (e) { finish(); return; }
      pc.addEventListener("icecandidate", function (ev) {
        if (!ev.candidate) { result.gathered = true; finish(); return; }
        var m = /\btyp\s+(host|srflx|prflx|relay)\b/
          .exec(ev.candidate.candidate || "");
        var typ = m ? m[1] : "altro";
        result.counts[typ] = (result.counts[typ] || 0) + 1;
        if (opts.stopOnRelay && result.counts.relay >= 2) finish();
      });
      pc.addEventListener("icecandidateerror", function (ev) {
        var host = iceUrlHost(ev.url || "");
        if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) host = "";
        var key = (ev.errorCode || "?") + "|" + host;
        if (seenErr[key] || result.errors.length >= 8) return;
        seenErr[key] = 1;
        result.errors.push({ code: String(ev.errorCode || "?"),
                             host: host });
      });
      pc.addEventListener("icegatheringstatechange", function () {
        if (pc.iceGatheringState === "complete") {
          result.gathered = true;
          finish();
        }
      });
      try {
        pc.createDataChannel("braciere-autoverifica");
        pc.createOffer().then(function (offer) {
          return pc.setLocalDescription(offer);
        }).catch(finish);
      } catch (e) { finish(); }
    });
  }

  /* ---------- vista giocatori: inquadratura e leggibilità ----------
     Logica pura condivisa da pagina Sessione (web/Android) e finestra
     giocatori desktop: stessa inquadratura ovunque. Lavora SOLO sullo
     snapshot già sanificato per quel giocatore (pedine visibili, forme
     di nebbia già inviate): inquadrare non rivela nulla di nascosto,
     perché bbox e pedine usate sono già in mano al giocatore. */

  /* Condizioni con effetto vero sulla vista (specchio del core Rust,
     combattimento.rs: vede=false per accecato/pietrificato/svenuto). */
  var CONDIZIONI_OSCURANTI = ["accecato", "pietrificato", "svenuto",
                              "privo di sensi"];
  function vistaOscurataGiocatori(snap) {
    var conds = snap && snap.you && snap.you.sheet &&
      Array.isArray(snap.you.sheet.conditions)
      ? snap.you.sheet.conditions : [];
    return conds.some(function (c) {
      return CONDIZIONI_OSCURANTI.indexOf(
        String(c || "").trim().toLowerCase()) >= 0;
    });
  }
  /* Identità della vista: cambia a cambio mappa E a cambio piano
     (il nome mappa contiene già il piano, floor.id lo rende esplicito
     quando viaggia). A chiave nuova si reinquadra da capo. */
  function chiaveVistaGiocatori(snap) {
    var m = (snap && snap.map) || {};
    var f = (snap && snap.floor) || {};
    return [m.type || "", m.name || "", m.w || 0, m.h || 0,
            m.seed || 0, f.id || "", f.level == null ? "" : f.level
           ].join("|");
  }
  function formaBBox(shape) {
    if (!shape || typeof shape !== "object") return null;
    if (shape.type === "rect" && isNum(shape.x) && isNum(shape.y) &&
        isNum(shape.w) && isNum(shape.h) && shape.w > 0 && shape.h > 0)
      return { x0: shape.x, y0: shape.y,
               x1: shape.x + shape.w, y1: shape.y + shape.h };
    if (shape.type === "circle" && isNum(shape.x) && isNum(shape.y) &&
        isNum(shape.r) && shape.r > 0)
      return { x0: shape.x - shape.r, y0: shape.y - shape.r,
               x1: shape.x + shape.r, y1: shape.y + shape.r };
    if (shape.type === "cells" && Array.isArray(shape.runs)) {
      var cell = clamp(shape.cell || 25, 4, 400), box = null;
      shape.runs.forEach(function (r) {
        if (!Array.isArray(r) || r.length < 3) return;
        var b = { x0: Math.min(r[1], r[2]) * cell, y0: r[0] * cell,
                  x1: (Math.max(r[1], r[2]) + 1) * cell,
                  y1: (r[0] + 1) * cell };
        box = box ? unisciBBox(box, b) : b;
      });
      return box;
    }
    return null;
  }
  function unisciBBox(a, b) {
    return { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0),
             x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) };
  }
  function bboxContiene(a, b) {
    return a.x0 <= b.x0 && a.y0 <= b.y0 && a.x1 >= b.x1 && a.y1 >= b.y1;
  }
  /* Area rivelata dalla nebbia: unione delle forme reveal non
     ricoperte per intero da un hide successivo. Senza nebbia
     ritorna null (= tutta la mappa è in vista, decide il gruppo). */
  function areaRivelataGiocatori(snap) {
    var fog = snap && snap.fog;
    if (!fog || fog.mode !== "fog") return null;
    var reveals = [], hides = [];
    (Array.isArray(fog.ops) ? fog.ops : []).forEach(function (op, i) {
      var b = op && formaBBox(op.shape);
      if (!b) return;
      if (op.op === "reveal") reveals.push({ box: b, i: i });
      else if (op.op === "hide") hides.push({ box: b, i: i });
    });
    var box = null;
    reveals.forEach(function (r) {
      var ricoperta = hides.some(function (h) {
        return h.i > r.i && bboxContiene(h.box, r.box);
      });
      if (!ricoperta) box = box ? unisciBBox(box, r.box) : r.box;
    });
    return box;
  }
  /* Inquadratura protagonista: area rivelata + pedine del gruppo,
     con margine. Ritorna {scale, ox, oy, motivo, bbox} per un
     viewport cw×ch, oppure null se il viewport non è misurabile.
     - gruppo sparso / mappa enorme: se il quadretto scenderebbe
       sotto la leggibilità e c'è una pedina propria, si centra su
       di lei a quadretto leggibile (il resto si raggiunge col pan);
     - vista oscurata: centrata sulla propria pedina, niente altro;
     - niente rivelato e niente pedine: tutta la mappa (motivo
       "vuota"), mai uno zoom inventato su dati che non ci sono. */
  function inquadraturaGiocatori(snap, cw, ch) {
    if (!snap || !snap.map || !isNum(cw) || !isNum(ch) ||
        cw < 40 || ch < 40) return null;
    var ws = { w: Math.max(100, snap.map.w || 1600),
               h: Math.max(100, snap.map.h || 1100) };
    var grid = clamp(snap.grid && snap.grid.size || 50, 10, 400);
    var tokens = (Array.isArray(snap.tokens) ? snap.tokens : [])
      .filter(function (t) {
        return t && isNum(t.x) && isNum(t.y);
      });
    var ownId = snap.you && snap.you.charId;
    var own = ownId ? tokens.filter(function (t) {
      return t.id === ownId;
    })[0] || null : null;
    var gruppo = tokens.filter(function (t) {
      return t.isChar || (ownId && t.id === ownId);
    });
    if (!gruppo.length) gruppo = tokens;

    function centra(box, motivo, scalaMinima) {
      var bw = Math.max(1, box.x1 - box.x0);
      var bh = Math.max(1, box.y1 - box.y0);
      var scale = clamp(Math.min(cw / bw, ch / bh), 0.06, 2.5);
      if (scalaMinima) scale = Math.max(scale, scalaMinima);
      return {
        scale: scale,
        ox: cw / 2 - (box.x0 + box.x1) / 2 * scale,
        oy: ch / 2 - (box.y0 + box.y1) / 2 * scale,
        motivo: motivo, bbox: box
      };
    }
    function intornoA(tok, celle, motivo) {
      var r = grid * celle;
      return centra({ x0: tok.x - r, y0: tok.y - r,
                      x1: tok.x + r, y1: tok.y + r }, motivo,
                    clamp(44 / grid, 0.35, 2.5));
    }

    if (vistaOscurataGiocatori(snap) && own)
      return intornoA(own, 3, "oscurata");

    var box = areaRivelataGiocatori(snap);
    var motivo = box ? "rivelata+gruppo" : "gruppo";
    gruppo.forEach(function (t) {
      var b = { x0: t.x - grid / 2, y0: t.y - grid / 2,
                x1: t.x + grid / 2, y1: t.y + grid / 2 };
      box = box ? unisciBBox(box, b) : b;
    });
    if (!box)
      return centra({ x0: 0, y0: 0, x1: ws.w, y1: ws.h }, "vuota");

    /* margine sensato: almeno un quadretto e mezzo, poi l'8% */
    var padX = Math.max(grid * 1.5, (box.x1 - box.x0) * 0.08);
    var padY = Math.max(grid * 1.5, (box.y1 - box.y0) * 0.08);
    box = {
      x0: Math.max(-grid / 2, box.x0 - padX),
      y0: Math.max(-grid / 2, box.y0 - padY),
      x1: Math.min(ws.w + grid / 2, box.x1 + padX),
      y1: Math.min(ws.h + grid / 2, box.y1 + padY)
    };
    var fit = centra(box, motivo);
    /* leggibilità: quadretto sotto ~24px a schermo = pedine illeggibili */
    if (own && grid * fit.scale < 24)
      return intornoA(own, 5, "propria-gruppo-sparso");
    return fit;
  }

  var api = {
    VERSION: VERSION, PROTO: PROTO, CODE_ALPHABET: CODE_ALPHABET,
    CODE_RE: CODE_RE, RELAY_LABEL: RELAY_LABEL,
    ICE_MODE_NAMES: ICE_MODE_NAMES, DEAD_TURN_HOSTS: DEAD_TURN_HOSTS,
    TURN_ENDPOINT_KEY: TURN_ENDPOINT_KEY,
    TURN_ENDPOINTS_V2_KEY: TURN_ENDPOINTS_V2_KEY,
    TURN_CONFIG_KEY: TURN_CONFIG_KEY,
    normalizeCode: normalizeCode, formatCode: formatCode,
    codeValid: codeValid, parseCodeFromText: parseCodeFromText,
    peerId: peerId, baseIceServers: baseIceServers,
    sanitizeIceServers: sanitizeIceServers,
    isHttpsUrl: isHttpsUrl, isPublicRelayUrl: isPublicRelayUrl,
    normalizeEndpoints: normalizeEndpoints,
    turnEndpoints: turnEndpoints, turnEndpoint: turnEndpoint,
    saveTurnEndpoints: saveTurnEndpoints,
    hasDedicatedRelayConfig: hasDedicatedRelayConfig,
    buildInviteLink: buildInviteLink, parseInvite: parseInvite,
    applyInviteRelay: applyInviteRelay,
    isDeadTurnUrl: isDeadTurnUrl, hasTurnUrl: hasTurnUrl,
    hasDedicatedTurn: hasDedicatedTurn,
    composeIceServers: composeIceServers,
    extractIceServers: extractIceServers,
    fetchTurnServers: fetchTurnServers, peerOptions: peerOptions,
    dmPeerOptions: dmPeerOptions, dmRetryDecision: dmRetryDecision,
    playerModeForAttempt: playerModeForAttempt,
    modeAdvancesOnPhase: modeAdvancesOnPhase,
    direttoFallitoTesto: direttoFallitoTesto,
    pulisciConfigRelayLegacy: pulisciConfigRelayLegacy,
    HOST_LIVE_MS: HOST_LIVE_MS, HOST_DEGRADATA_MS: HOST_DEGRADATA_MS,
    HOST_RECUPERO_MS: HOST_RECUPERO_MS,
    HOST_SCADENZA_MS: HOST_SCADENZA_MS, HOST_STATI: HOST_STATI,
    normalizzaStatoHost: normalizzaStatoHost,
    derivaStatoHost: derivaStatoHost, statoHostTesto: statoHostTesto,
    sanitizeDiagText: sanitizeDiagText, platformInfo: platformInfo,
    platformHints: platformHints, candidateSummary: candidateSummary,
    diagReport: diagReport, gatherIceCandidates: gatherIceCandidates,
    CONDIZIONI_OSCURANTI: CONDIZIONI_OSCURANTI,
    vistaOscurataGiocatori: vistaOscurataGiocatori,
    chiaveVistaGiocatori: chiaveVistaGiocatori,
    areaRivelataGiocatori: areaRivelataGiocatori,
    inquadraturaGiocatori: inquadraturaGiocatori,
    isNum: isNum, clamp: clamp
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (global) global.BraciereSessionCore = api;
})(typeof window !== "undefined" ? window : globalThis);
