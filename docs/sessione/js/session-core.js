/* Braciere 4.3 — nucleo condiviso della sessione giocatori.
   Unica fonte per protocollo, codici, peer-id derivato dal codice,
   configurazione ICE/TURN, invito con relay e diagnostica sanificata.
   Incluso nel frontend principale dal build e caricato come script
   dalla pagina Sessione autonoma; in Node è un modulo CommonJS usato
   anche dai moduli puri/test.

   Verità di rete (audit 4.3): su reti diverse con CGNAT serve un
   relay TURN vero. I TURN gratuiti noti (OpenRelay/Metered e PeerJS)
   risultano morti sulle reti provate: restano in lista SOLO come
   ultimo ripiego dichiarato inaffidabile, mai come promessa. Il relay
   affidabile è quello dedicato (endpoint HTTPS che fornisce
   credenziali temporanee, es. Worker Cloudflare): se è configurato
   non viene MAI scartato da nessuna strategia, nemmeno dalla
   «predefinita PeerJS». */
(function (global) {
  "use strict";

  var VERSION = "4.3.0";
  var PROTO = 1;
  var CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  var CODE_RE = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{10}$/;
  var TURN_ENDPOINT_KEY = "braciere-turn-endpoint-v1";
  var TURN_ENDPOINTS_V2_KEY = "braciere-turn-endpoints-v2";
  var TURN_CONFIG_KEY = "braciere-turn-config-v1";
  var TURN_CACHE_TTL_MS = 10 * 60 * 1000;
  /* Fetch endpoint in parallelo con timeout breve: un endpoint lento
     non deve ritardare l'avvio sessione di parecchi secondi. */
  var TURN_FETCH_TIMEOUT_MS = 3500;
  /* Etichetta UNICA del box relay su ogni superficie (DM, giocatore
     app principale, pagina Sessione): stesso nome ovunque, così le
     istruzioni a voce combaciano con ciò che si vede. */
  var RELAY_LABEL =
    "Relay per rete mobile (consigliato per giocare da telefono)";
  var ICE_MODE_NAMES = ["normale", "relay forzato",
                        "ultimo tentativo"];
  /* Host TURN gratuiti dichiarati inaffidabili (audit 4.3: nessun
     candidato relay sulle reti provate, errori 701). Con un relay
     dedicato attivo escono dalla lista; senza, restano ultimi. */
  var DEAD_TURN_HOSTS = ["openrelay.metered.ca", "turn.peerjs.com"];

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

  /* ---------- endpoint relay: validazione e storage ---------- */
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
  /* Un endpoint è «pubblico» (propagabile in QR/link invito) solo se
     non porta segreti: niente userinfo, niente chiavi/token in query.
     L'URL del Worker è pubblico per design; una chiave API no. */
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
  function turnEndpoints(storage, opts) {
    opts = opts || {};
    var list = [];
    var raw = storageGet(storage, TURN_ENDPOINTS_V2_KEY);
    if (raw) {
      try {
        var manual = JSON.parse(raw);
        if (Array.isArray(manual)) list = normalizeEndpoints(manual, 3);
      } catch (e) {}
    }
    if (!list.length) {
      var legacy = storageGet(storage, TURN_ENDPOINT_KEY);
      if (legacy) list = normalizeEndpoints([legacy], 3);
    }
    return list.slice(0, opts.max || 3);
  }
  function turnEndpoint(storage) {
    var list = turnEndpoints(storage, { max: 1 });
    return list[0] || "";
  }
  /* Salva la lista endpoint su entrambe le chiavi (v2 + legacy col
     primario): ogni superficie legge lo stesso valore. */
  function saveTurnEndpoints(storage, list) {
    var clean = normalizeEndpoints(list, 3);
    try {
      if (storage) {
        if (clean.length) {
          storage.setItem(TURN_ENDPOINTS_V2_KEY, JSON.stringify(clean));
          storage.setItem(TURN_ENDPOINT_KEY, clean[0]);
        } else {
          storage.removeItem(TURN_ENDPOINTS_V2_KEY);
          storage.removeItem(TURN_ENDPOINT_KEY);
        }
      }
    } catch (e) {}
    return clean;
  }
  function hasDedicatedRelayConfig(storage) {
    return turnEndpoints(storage).length > 0 ||
      !!storageGet(storage, TURN_CONFIG_KEY);
  }

  /* ---------- invito: codice + relay pubblico nel link/QR ---------- */
  /* Formato: #join=CODICE&relay=<url-encoded>. Il relay viaggia solo
     se pubblico (vedi isPublicRelayUrl): chi inquadra il QR si ritrova
     il relay già impostato, senza copiarlo a mano. */
  function buildInviteLink(base, code, relay) {
    var c = formatCode(code);
    if (!c) return "";
    var link = String(base || "") + c;
    if (relay && isPublicRelayUrl(relay))
      link += "&relay=" + encodeURIComponent(String(relay).trim());
    return link;
  }
  function parseInvite(text) {
    var raw = String(text || "");
    var out = { code: parseCodeFromText(raw), relay: "" };
    var m = raw.match(/[?&#]relay=([^&\s"'<>]+)/i);
    if (m) {
      var decoded = "";
      try { decoded = decodeURIComponent(m[1]); }
      catch (e) { decoded = m[1]; }
      if (isPublicRelayUrl(decoded)) out.relay = decoded.trim();
    }
    return out;
  }
  /* Applica il relay di un invito allo storage (se pubblico e diverso
     dal primario attuale lo mette in testa, conservando le riserve).
     Ritorna l'endpoint applicato o "". */
  function applyInviteRelay(storage, relay) {
    if (!relay || !isPublicRelayUrl(relay)) return "";
    var current = turnEndpoints(storage);
    if (current[0] === relay) return relay;
    saveTurnEndpoints(storage, [relay].concat(current));
    return relay;
  }

  /* ---------- ICE: lista base, morti ultimi, dedicato mai scartato -- */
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
  function baseIceServers() {
    return [
      { urls: ["stun:stun.l.google.com:19302",
               "stun:stun1.l.google.com:19302",
               "stun:stun.cloudflare.com:3478"] },
      /* Relay gratuiti dichiarati INAFFIDABILI (audit 4.3): restano
         ultimi come ripiego estremo quando non c'è un relay dedicato.
         Con il dedicato attivo vengono rimossi (composeIceServers). */
      { urls: ["turn:eu-0.turn.peerjs.com:3478",
               "turn:us-0.turn.peerjs.com:3478",
               "turn:eu-0.turn.peerjs.com:3478?transport=tcp",
               "turn:us-0.turn.peerjs.com:3478?transport=tcp"],
        username: "peerjs", credential: "peerjsp" },
      { urls: ["turn:openrelay.metered.ca:80",
               "turn:openrelay.metered.ca:443",
               "turn:openrelay.metered.ca:80?transport=tcp",
               "turn:openrelay.metered.ca:443?transport=tcp",
               "turns:openrelay.metered.ca:443?transport=tcp"],
        username: "openrelayproject", credential: "openrelayproject" }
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
  /* Compone la lista ICE di un tentativo:
     - relay dedicato presente: dedicato + STUN, morti rimossi;
     - nessun dedicato: eventuali extra + base (morti ultimi). */
  function composeIceServers(extra) {
    extra = sanitizeIceServers(extra || []);
    var base = baseIceServers();
    if (!hasDedicatedTurn(extra)) return extra.concat(base);
    var stunOnly = base.map(function (srv) {
      var urls = serverUrls(srv).filter(function (u) {
        return !isDeadTurnUrl(u);
      });
      if (!urls.length) return null;
      var copy = { urls: urls };
      if (srv.username) copy.username = srv.username;
      if (srv.credential) copy.credential = srv.credential;
      return copy;
    }).filter(Boolean);
    return extra.concat(stunOnly);
  }

  /* Credenziali TURN temporanee: config manuale locale oppure endpoint
     HTTPS (tutti in parallelo, timeout breve, merge dedup). Formati:
     {iceServers:[...]}, {iceServers:{urls,...}} (stile Cloudflare),
     {urls,username,credential}. Fallimento = fallback dichiarato in
     diagnostica, mai blocco del collegamento. */
  function extractIceServers(data) {
    if (!data || typeof data !== "object") return [];
    if (Array.isArray(data)) return sanitizeIceServers(data);
    if (Array.isArray(data.iceServers))
      return sanitizeIceServers(data.iceServers);
    if (data.iceServers) return sanitizeIceServers([data.iceServers]);
    if (data.urls) return sanitizeIceServers([data]);
    return [];
  }
  function fetchTurnServers(opts) {
    opts = opts || {};
    var storage = opts.storage || global.localStorage;
    var fetchFn = opts.fetchFn || global.fetch;
    var cache = opts.cache || { at: 0, servers: [] };
    var diag = typeof opts.onDiag === "function" ? opts.onDiag : function () {};
    var manual = storageGet(storage, TURN_CONFIG_KEY);
    if (manual) {
      try {
        var localList = extractIceServers(JSON.parse(manual));
        if (localList.length) {
          diag("Relay dedicato: configurazione locale (" +
            localList.length + " server).");
          return Promise.resolve(localList);
        }
      } catch (e) {}
    }
    var endpoints = turnEndpoints(storage, opts);
    if (!endpoints.length) return Promise.resolve([]);
    var cacheKey = endpoints.join("|");
    if (cache.servers && cache.servers.length && cache.key === cacheKey &&
        Date.now() - cache.at < (opts.cacheTtlMs || TURN_CACHE_TTL_MS) &&
        (!cache.expiresAt || Date.now() < cache.expiresAt - 60000))
      return Promise.resolve(cache.servers);
    if (typeof fetchFn !== "function") return Promise.resolve([]);
    var timeoutMs = opts.timeoutMs || TURN_FETCH_TIMEOUT_MS;
    function tryOne(endpoint) {
      var ctrl = (typeof global.AbortController !== "undefined")
        ? new AbortController() : null;
      var timer = ctrl ? setTimeout(function () { ctrl.abort(); },
        timeoutMs) : null;
      var promise;
      try {
        promise = fetchFn(endpoint, {
          method: "GET", cache: "no-store", credentials: "omit",
          signal: ctrl ? ctrl.signal : undefined
        });
      } catch (e) { promise = Promise.reject(e); }
      return Promise.resolve(promise).then(function (r) {
        if (timer) clearTimeout(timer);
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.json();
      }).then(function (data) {
        var list = extractIceServers(data);
        if (!hasTurnUrl(list))
          throw new Error("risposta senza server TURN validi");
        var exp = 0;
        if (data && typeof data.expiresAt === "number") exp = data.expiresAt;
        else if (data && typeof data.ttl === "number")
          exp = Date.now() + data.ttl * 1000;
        return { servers: list, expiresAt: exp };
      }).catch(function (err) {
        if (timer) clearTimeout(timer);
        throw err;
      });
    }
    /* Parallelo: il tempo totale è quello dell'endpoint più lento
       entro il timeout, non la somma. */
    var settled = endpoints.map(function (ep) {
      return tryOne(ep).then(
        function (ok) { return { ok: true, value: ok }; },
        function (err) { return { ok: false, error: err }; });
    });
    return Promise.all(settled).then(function (results) {
      var servers = [], seen = {}, expiresAt = 0, okCount = 0;
      results.forEach(function (r, i) {
        if (r.ok) {
          okCount++;
          diag("Relay dedicato " + (i + 1) + "/" + endpoints.length +
            ": credenziali ricevute (" + r.value.servers.length +
            " server).");
          if (r.value.expiresAt &&
              (!expiresAt || r.value.expiresAt < expiresAt))
            expiresAt = r.value.expiresAt;
          r.value.servers.forEach(function (srv) {
            var key = serverUrls(srv).join("|") + "|" +
              (srv.username || "");
            if (seen[key]) return;
            seen[key] = 1;
            servers.push(srv);
          });
        } else {
          diag("Relay dedicato " + (i + 1) + "/" + endpoints.length +
            " non utilizzabile (" +
            (r.error && r.error.message ? r.error.message : "rete") +
            ").");
        }
      });
      if (!okCount) {
        diag("Nessun relay dedicato utilizzabile: continuo con STUN + " +
          "relay gratuiti dichiarati inaffidabili (su rete dati " +
          "possono non bastare).");
        return [];
      }
      cache.at = Date.now();
      cache.key = cacheKey;
      cache.servers = servers;
      cache.expiresAt = expiresAt;
      return servers;
    });
  }

  /* Strategia Peer giocatore: 0 normale (lista completa), 1 relay
     forzato (solo TURN della lista completa), 2 ultimo tentativo.
     PROTEZIONE (audit 4.3): la modalità 2 NON scarta mai un relay
     dedicato: se le credenziali dedicate arrivano, diventa relay
     forzato con la lista dedicata; se l'endpoint è configurato ma
     non risponde, resta lista completa normale (riproverà a chiedere
     credenziali). Solo senza nessuna configurazione dedicata la
     modalità 2 è la predefinita PeerJS. */
  function peerOptions(mode, opts) {
    opts = opts || {};
    var storage = opts.storage || global.localStorage;
    var diag = typeof opts.onDiag === "function" ? opts.onDiag : function () {};
    return fetchTurnServers(opts).then(function (extra) {
      var dedicated = hasDedicatedTurn(extra);
      var configured = dedicated || hasDedicatedRelayConfig(storage);
      if (mode === 2 && !configured) return { debug: 0 };
      var effective = mode;
      if (mode === 2 && dedicated) {
        effective = 1;
        diag("Ultimo tentativo: relay dedicato presente, lo forzo " +
          "invece della predefinita PeerJS (non va scartato).");
      } else if (mode === 2 && configured) {
        effective = 0;
        diag("Ultimo tentativo: relay dedicato configurato ma non " +
          "raggiunto, resto sulla lista completa (niente predefinita " +
          "PeerJS che lo scarterebbe).");
      }
      if (dedicated)
        diag("Relay dedicato attivo: relay gratuiti inaffidabili " +
          "rimossi dalla lista ICE.");
      var cfg = {
        iceServers: composeIceServers(extra),
        sdpSemantics: "unified-plan",
        iceCandidatePoolSize: 4
      };
      if (effective === 1) cfg.iceTransportPolicy = "relay";
      return { debug: 0, config: cfg };
    });
  }
  /* DM: SEMPRE modalità 0 con lista completa. Il DM è il lato che
     aspetta: restringere la sua lista (solo-relay coi TURN morti)
     rende la sessione attiva ma irraggiungibile. L'escalation del DM
     è solo su evidenza ICE (re-registrazione pulita), mai sul broker. */
  function dmPeerOptions(opts) {
    return peerOptions(0, opts);
  }
  /* Decisione retry DM (pura, testabile): un fallimento broker NON
     cambia mai strategia; riprova in modalità 0 con attesa crescente,
     poi si ferma con errore chiaro. */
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
  /* Decisione strategia giocatore (pura): la modalità avanza solo su
     evidenza ICE/canale, non su timeout broker o DM non trovato
     (lì cambiare ICE non aiuta e brucia il tentativo relay). */
  function playerModeForAttempt(modeAttempts) {
    var n = Math.max(0, Math.floor(modeAttempts) || 0);
    return n % 3;
  }
  function modeAdvancesOnPhase(phase) {
    return phase === "ice" || phase === "canale";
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
      hints.push("Telefono su rete dati (CGNAT): senza relay " +
        "dedicato la diretta spesso non passa; il QR/link del DM " +
        "porta già il relay se è impostato.");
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
  /* Report copiabile unico per DM, giocatore e pagina Sessione.
     opts: {side, version, surface, userAgent, tauri, webrtc, attempt,
     mode, verdict:{title,advice}, steps:[{label,status,detail}],
     candidates, candidateErrors:[{code,host}], selectedPair,
     dedicatedRelay:bool, selfTest:[righe], logLines, secrets} */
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
    lines.push("Relay dedicato: " + (opts.dedicatedRelay
      ? "configurato su questo dispositivo"
      : "NON configurato (relay gratuiti dichiarati inaffidabili: " +
        "su reti diverse/CGNAT può non bastare)"));
    if (Array.isArray(opts.steps) && opts.steps.length) {
      lines.push("Passi:");
      opts.steps.forEach(function (s) {
        lines.push("  " + s.label + " — " + s.status +
          (s.detail ? " (" + s.detail + ")" : ""));
      });
    }
    lines.push("Candidati ICE: " + candidateSummary(opts.candidates) + ".");
    if (Array.isArray(opts.candidateErrors) && opts.candidateErrors.length)
      lines.push("Errori candidato ICE: " +
        opts.candidateErrors.map(function (e) {
          return e.code + (e.host ? " da " + e.host : "");
        }).join("; ") + ".");
    if (opts.selectedPair)
      lines.push("Strada scelta: " + opts.selectedPair.local + " ↔ " +
        opts.selectedPair.remote + " via " +
        opts.selectedPair.protocol + ".");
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
    sanitizeDiagText: sanitizeDiagText, platformInfo: platformInfo,
    platformHints: platformHints, candidateSummary: candidateSummary,
    diagReport: diagReport, gatherIceCandidates: gatherIceCandidates,
    isNum: isNum, clamp: clamp
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (global) global.BraciereSessionCore = api;
})(typeof window !== "undefined" ? window : globalThis);
