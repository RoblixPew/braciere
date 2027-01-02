/* Braciere 4.0 — moduli reinseriti in un unico file.
   Shim CommonJS minimo: ogni modulo gira nella sua closure,
   require('./x.js') risolve nel registro. Sorgente sha256:530bb121e311 */
(function (global) {
"use strict";
var _reg = {};
function _require(p) { var k = String(p).replace(/^.*\//, ""); return _reg[k].exports; }
_reg["session-core.js"] = { exports: {} };
(function (module, exports, require) {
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

})(_reg["session-core.js"], _reg["session-core.js"].exports, _require);
_reg["scene43.js"] = { exports: {} };
(function (module, exports, require) {
/* =====================================================================
   Braciere 4.3.0 — SCENA A PIANI / PRESET / GENERATORI (modello puro)
   ---------------------------------------------------------------------
   Unico modello di scena per mappa, preset ed editor:

     entry.scene = { v:2, kind, seed, name, w, h,
                     base:{type,terrain,seed}, entrance:{floorId,x,y},
                     floors:[], structures:[], elements:[] }
     floor     = { id, name, level, structureId, x, y, w, h,
                   fog:{mode,ops}, hidden }
                   Coordinate proprie: un interno vive in 0..w / 0..h;
                   x,y è l'offset dell'impronta nella scena (esterno 0,0).
     structure = { id, type, name, seed, x, y, w, h, rot,
                   roof:{style,color,overhang}, wallColor, material,
                   floorIds:[], inhabitants:[], shopType,
                   lazy:{seed,floors,materialized} }
                   type: casa|taverna|tempio|torre|bottega|rovina|fortezza
     element   = { id, floorId, structureId, kind, objKind, x, y, w, h,
                   points, width, dir, size, open, rot, lvl, col, mat,
                   text, label, secret, hidden, room:{name,purpose},
                   portal:{kind,toMapId,toFloorId,x,y,open,locked,
                           secret,label} }
                   kind: stanza|corridoio|strada|acqua|muro|porta|portale|
                         finestra|struttura|oggetto|etichetta
                   portal.kind: porta|scala|cancello|segreta (unificati)
     token.loc = { mapId, floorId, x, y, rot, scalePct }
                   (token.x/y/rot/scalePct restano specchi per il legacy)

   Interni pigri: una struttura non materializzata conserva solo
   seme+tipo+impronta; materializeStructure() genera piani/stanze/
   arredi in modo deterministico alla prima entrata. Una città da
   30 case pesa quindi poco finché non si entra nelle case.

   Tutto qui è puro e deterministico dal seme (niente Date/Math.random
   nei builder): stesso seme = stessa scena, byte per byte. In Node:
   module.exports; nel browser: window.Scene43 (+ globali di comodo
   sanitizeScene/migrateEntryScene/... usati da persistenza e tavolo).
   Il rendering (2D/3D, fade del tetto) è di altri moduli: qui stanno
   dati e funzioni di visibilità.
   ===================================================================== */
(function (global) {

  /* ---------------- utilità pure ---------------- */
  function clamp(v, lo, hi) {
    v = +v; if (!isFinite(v)) v = lo;
    return Math.min(hi, Math.max(lo, v));
  }
  function num(v, d) { return isFinite(+v) && v !== null && v !== "" && typeof v !== "boolean" ? +v : d; }
  function int(v, d) { return Math.round(num(v, d)); }
  function str(v, n) { return String(v == null ? "" : v).slice(0, n || 80); }
  function clone(o) { return o == null ? o : JSON.parse(JSON.stringify(o)); }
  function hashSeed(s) {
    var h = 2166136261 >>> 0, t = String(s == null ? "" : s);
    for (var i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function rngFrom(seedText) { return mulberry32(hashSeed(seedText)); }
  function pick(rng, arr) { return arr[Math.floor(rng() * arr.length) % arr.length]; }
  function ri(rng, lo, hi) { return lo + Math.floor(rng() * (hi - lo + 1)); }
  function shuffle(rng, arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(rng() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  var ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
  var COL_RE = /^#[0-9a-f]{6}$/i;
  function okId(v) { return typeof v === "string" && ID_RE.test(v) ? v : null; }
  function okCol(v) { return COL_RE.test(v || "") ? String(v).toLowerCase() : null; }

  /* Tetti dichiarati: il sanitize non deve mai far sparire al reload
     ciò che preset/editor hanno creato. Città 30 case materializzate:
     ~30×(2 piani×~70 elementi)+esterno ≈ 4.500 elementi totali. */
  var CAPS = {
    floors: 96, structures: 160,
    elementsPerFloor: 4000, elementsTotal: 24000,
    inhabitantsPerStructure: 24, fogOpsPerFloor: 1500,
    pointsPerElement: 400, roomsPerFloor: 64
  };

  var STRUCTURE_TYPES = ["casa", "taverna", "tempio", "torre", "bottega",
    "rovina", "fortezza"];
  var ELEMENT_KINDS = ["stanza", "corridoio", "strada", "acqua", "muro",
    "porta", "portale", "finestra", "struttura", "oggetto", "etichetta"];
  var PORTAL_KINDS = ["porta", "scala", "cancello", "segreta"];
  var ROOF_STYLES = ["due-falde", "quattro-falde", "piatto", "cupola", "nessuno"];
  var MATERIALS = ["pietra", "legno", "marmo", "terracotta", "ferro", "oro"];
  var OBJECT_KINDS = ["torcia", "tavolo", "cassa", "scala", "trappola",
    "altare", "baule", "barile", "sedia", "albero", "roccia", "colonna",
    "tetto", "muro", "finestra", "cancello", "ponte", "tenda", "camino",
    "pozzo", "fontana", "trono", "letto", "libreria", "tappeto", "sacco",
    "pentolone", "gabbia", "carro", "barca", "braciere", "lampione",
    "statua", "sarcofago", "lapide", "stele", "cristallo", "incudine",
    "rastrelliera", "bersaglio", "pino", "palma", "albero-morto",
    "cespuglio", "fungo", "fuoco"];
  var PRESET_KINDS = ["citta", "villaggio", "porto", "isola", "dungeon",
    "casa", "taverna", "tempio", "torre", "bottega", "rovina", "fortezza",
    "natura", "accampamento"];
  var EXTERIOR_ID = "esterno";

  /* ---------------- sanitize (idempotente, mai bloccante) ---------------- */
  function sanitizeFog(raw) {
    var out = { mode: "none", ops: [] };
    if (!raw || raw.mode !== "fog" || !Array.isArray(raw.ops)) return out;
    out.mode = "fog";
    raw.ops.slice(0, CAPS.fogOpsPerFloor).forEach(function (op) {
      if (!op || (op.op !== "reveal" && op.op !== "hide") || !op.shape) return;
      var s = op.shape;
      var n = function (v) { return clamp(num(v, 0), -4000, 12000); };
      if (s.type === "rect") {
        out.ops.push({ op: op.op, shape: { type: "rect", x: n(s.x), y: n(s.y),
          w: clamp(num(s.w, 0), 0, 12000), h: clamp(num(s.h, 0), 0, 12000) } });
      } else if (s.type === "cells" && Array.isArray(s.runs)) {
        var runs = s.runs.slice(0, 4000).filter(function (r) {
          return Array.isArray(r) && r.length >= 3 &&
            isFinite(r[0]) && isFinite(r[1]) && isFinite(r[2]);
        }).map(function (r) {
          return [clamp(Math.round(r[0]), 0, 400),
                  clamp(Math.round(r[1]), 0, 400),
                  clamp(Math.round(r[2]), 0, 400)];
        }).filter(function (r) { return r[2] >= r[1]; });
        if (runs.length) out.ops.push({ op: op.op, shape: { type: "cells",
          cell: clamp(num(s.cell, 25), 4, 200), runs: runs } });
      } else {
        out.ops.push({ op: op.op, shape: { type: "circle", x: n(s.x), y: n(s.y),
          r: clamp(num(s.r, 50), 2, 4000) } });
      }
    });
    return out;
  }

  function sanitizePortal(raw) {
    if (!raw || typeof raw !== "object") return null;
    var kind = PORTAL_KINDS.indexOf(raw.kind) >= 0 ? raw.kind : "porta";
    var p = { kind: kind };
    var tm = okId(raw.toMapId), tf = okId(raw.toFloorId);
    if (tm) p.toMapId = tm;
    if (tf) p.toFloorId = tf;
    p.x = clamp(num(raw.x, 0), -4000, 12000);
    p.y = clamp(num(raw.y, 0), -4000, 12000);
    p.open = raw.open === true;
    if (raw.locked === true) p.locked = true;
    if (raw.secret === true || kind === "segreta") p.secret = true;
    if (raw.label) p.label = str(raw.label, 60);
    return p;
  }

  function sanitizeElement(raw, floorIds, structureIds) {
    if (!raw || typeof raw !== "object") return null;
    var kind = ELEMENT_KINDS.indexOf(raw.kind) >= 0 ? raw.kind : null;
    if (!kind) return null;
    var floorId = okId(raw.floorId);
    if (!floorId || (floorIds && !floorIds[floorId])) return null;
    var el = { id: okId(raw.id) || null, floorId: floorId, kind: kind };
    if (!el.id) return null;
    var sid = okId(raw.structureId);
    if (sid && (!structureIds || structureIds[sid])) el.structureId = sid;
    var n = function (v, d) { return clamp(num(v, d), -4000, 12000); };
    if (kind === "muro" || kind === "corridoio" || kind === "strada" || kind === "acqua") {
      if (!Array.isArray(raw.points) || raw.points.length < 2) return null;
      el.points = raw.points.slice(0, CAPS.pointsPerElement).map(function (p) {
        return [n(p && p[0], 0), n(p && p[1], 0)];
      });
      el.width = clamp(num(raw.width, kind === "muro" ? 12 : 50), 4, 400);
    } else {
      el.x = n(raw.x, 0); el.y = n(raw.y, 0);
      if (kind === "stanza" || kind === "struttura") {
        el.w = clamp(num(raw.w, 50), 10, 8000);
        el.h = clamp(num(raw.h, 50), 10, 8000);
      }
      if (kind === "porta" || kind === "portale" || kind === "finestra") {
        el.dir = raw.dir === "v" ? "v" : "h";
        el.size = clamp(num(raw.size, 50), 16, 300);
        el.open = raw.open === true;
      }
      if (kind === "oggetto") {
        el.objKind = OBJECT_KINDS.indexOf(raw.objKind) >= 0 ? raw.objKind
          : (OBJECT_KINDS.indexOf(raw.kind2) >= 0 ? raw.kind2 : "cassa");
        el.size = clamp(num(raw.size, 50), 16, 300);
      }
      if (kind === "etichetta") {
        el.text = str(raw.text, 48);
        if (!el.text.trim()) return null;
      }
    }
    if (raw.label) el.label = str(raw.label, 60);
    if (isFinite(raw.rot)) el.rot = ((Math.round(+raw.rot) % 360) + 360) % 360;
    if (isFinite(raw.lvl)) el.lvl = clamp(Math.round(+raw.lvl * 2) / 2, -3, 8);
    var col = okCol(raw.col); if (col) el.col = col;
    if (MATERIALS.indexOf(raw.mat) >= 0) el.mat = raw.mat;
    if (raw.secret === true) el.secret = true;
    if (raw.hidden === true) el.hidden = true;
    if (raw.room && typeof raw.room === "object") {
      el.room = { name: str(raw.room.name || "Stanza", 60),
                  purpose: str(raw.room.purpose || "", 40) };
    }
    var portal = sanitizePortal(raw.portal);
    if (portal) el.portal = portal;
    else if (kind === "portale") return null; /* portale senza destinazione: inutile */
    return el;
  }

  function sanitizeStructure(raw) {
    if (!raw || typeof raw !== "object") return null;
    var id = okId(raw.id); if (!id) return null;
    var type = STRUCTURE_TYPES.indexOf(raw.type) >= 0 ? raw.type : "casa";
    var roof = (raw.roof && typeof raw.roof === "object") ? raw.roof : {};
    var st = {
      id: id, type: type,
      name: str(raw.name || type, 80),
      seed: str(raw.seed == null ? id : raw.seed, 80),
      x: clamp(num(raw.x, 0), -4000, 12000),
      y: clamp(num(raw.y, 0), -4000, 12000),
      w: clamp(num(raw.w, 200), 60, 4000),
      h: clamp(num(raw.h, 160), 60, 4000),
      rot: ((int(raw.rot, 0) % 360) + 360) % 360,
      roof: {
        style: ROOF_STYLES.indexOf(roof.style) >= 0 ? roof.style
          : (type === "rovina" ? "nessuno" : "due-falde"),
        color: okCol(roof.color) || "#8a4a2b",
        overhang: clamp(num(roof.overhang, 14), 0, 80)
      },
      wallColor: okCol(raw.wallColor) || "#cbb693",
      material: MATERIALS.indexOf(raw.material) >= 0 ? raw.material : "pietra",
      floorIds: Array.isArray(raw.floorIds)
        ? raw.floorIds.filter(function (f) { return !!okId(f); }).slice(0, 12) : [],
      inhabitants: []
    };
    if (raw.shopType) st.shopType = str(raw.shopType, 40);
    if (Array.isArray(raw.inhabitants)) {
      st.inhabitants = raw.inhabitants.slice(0, CAPS.inhabitantsPerStructure)
        .filter(function (p) { return p && typeof p === "object" && p.name; })
        .map(function (p) {
          var o = { name: str(p.name, 60), role: str(p.role || "", 60),
            attitude: ["amichevole", "neutrale", "ostile"].indexOf(p.attitude) >= 0
              ? p.attitude : "neutrale" };
          if (p.secret) o.secret = str(p.secret, 300);
          if (p.npcId && okId(p.npcId)) o.npcId = p.npcId;
          return o;
        });
    }
    if (raw.lazy && typeof raw.lazy === "object") {
      st.lazy = { seed: str(raw.lazy.seed == null ? st.seed : raw.lazy.seed, 80),
        floors: clamp(int(raw.lazy.floors, 1), 1, 8),
        materialized: raw.lazy.materialized === true };
    }
    return st;
  }

  function sanitizeFloor(raw) {
    if (!raw || typeof raw !== "object") return null;
    var id = okId(raw.id); if (!id) return null;
    var f = {
      id: id, name: str(raw.name || "Piano", 80),
      level: clamp(int(raw.level, 0), -6, 12),
      x: clamp(num(raw.x, 0), -4000, 12000),
      y: clamp(num(raw.y, 0), -4000, 12000),
      w: clamp(num(raw.w, 1600), 100, 8000),
      h: clamp(num(raw.h, 1100), 100, 8000),
      fog: sanitizeFog(raw.fog)
    };
    var sid = okId(raw.structureId);
    if (sid) f.structureId = sid;
    if (raw.hidden === true) f.hidden = true;
    return f;
  }

  function sanitizeScene(raw) {
    if (!raw || typeof raw !== "object" || raw.v !== 2) return null;
    var scene = {
      v: 2,
      kind: PRESET_KINDS.indexOf(raw.kind) >= 0 ? raw.kind : "natura",
      seed: str(raw.seed == null ? "" : raw.seed, 80),
      name: str(raw.name || "Scena", 80),
      w: clamp(num(raw.w, 1600), 100, 8000),
      h: clamp(num(raw.h, 1100), 100, 8000),
      base: { type: ["blank", "image", "sketch", "preset"].indexOf(
                raw.base && raw.base.type) >= 0 ? raw.base.type : "blank",
              terrain: str((raw.base && raw.base.terrain) || "terra", 30),
              seed: int(raw.base && raw.base.seed, 0) },
      floors: [], structures: [], elements: []
    };
    var seen = {};
    (Array.isArray(raw.structures) ? raw.structures : [])
      .slice(0, CAPS.structures).forEach(function (s) {
        var st = sanitizeStructure(s);
        if (st && !seen["s:" + st.id]) { seen["s:" + st.id] = 1; scene.structures.push(st); }
      });
    (Array.isArray(raw.floors) ? raw.floors : [])
      .slice(0, CAPS.floors).forEach(function (f) {
        var fl = sanitizeFloor(f);
        if (fl && !seen["f:" + fl.id]) { seen["f:" + fl.id] = 1; scene.floors.push(fl); }
      });
    if (!scene.floors.length)
      scene.floors.push(sanitizeFloor({ id: EXTERIOR_ID, name: "Esterno",
        level: 0, w: scene.w, h: scene.h }));
    var floorIds = {}, structureIds = {};
    scene.floors.forEach(function (f) { floorIds[f.id] = 1; });
    scene.structures.forEach(function (s) { structureIds[s.id] = 1; });
    /* floorIds di struttura possono puntare a piani pigri non ancora
       materializzati: restano, sono il contratto del portale d'ingresso */
    var perFloor = {}, total = 0;
    (Array.isArray(raw.elements) ? raw.elements : []).forEach(function (e) {
      if (total >= CAPS.elementsTotal) return;
      var el = sanitizeElement(e, floorIds, structureIds);
      if (!el || seen["e:" + el.id]) return;
      perFloor[el.floorId] = (perFloor[el.floorId] || 0) + 1;
      if (perFloor[el.floorId] > CAPS.elementsPerFloor) return;
      seen["e:" + el.id] = 1; total++;
      scene.elements.push(el);
    });
    var ent = raw.entrance && typeof raw.entrance === "object" ? raw.entrance : null;
    scene.entrance = {
      floorId: ent && floorIds[ent.floorId] ? ent.floorId : scene.floors[0].id,
      x: clamp(num(ent && ent.x, scene.w / 2), -4000, 12000),
      y: clamp(num(ent && ent.y, scene.h / 2), -4000, 12000)
    };
    return scene;
  }

  /* token.loc: posizione canonica 4.3. token.x/y restano specchi. */
  function sanitizeTokenLoc(raw, fallback) {
    var f = fallback || {};
    var loc = {
      mapId: okId(raw && raw.mapId) || okId(f.mapId) || null,
      floorId: okId(raw && raw.floorId) || okId(f.floorId) || EXTERIOR_ID,
      x: clamp(num(raw && raw.x, num(f.x, 0)), -4000, 12000),
      y: clamp(num(raw && raw.y, num(f.y, 0)), -4000, 12000),
      rot: ((num(raw && raw.rot, num(f.rot, 0)) % 360) + 360) % 360,
      scalePct: clamp(num(raw && raw.scalePct, num(f.scalePct, 100)), 40, 300)
    };
    return loc;
  }
  function migrateTokenLoc(token, currentMapId) {
    token = token || {};
    if (token.loc && typeof token.loc === "object")
      return sanitizeTokenLoc(token.loc, { mapId: currentMapId,
        x: token.x, y: token.y, rot: token.rot, scalePct: token.scalePct });
    return sanitizeTokenLoc(null, { mapId: currentMapId, floorId: EXTERIOR_ID,
      x: token.x, y: token.y, rot: token.rot, scalePct: token.scalePct });
  }
  /* Applica loc al token mantenendo gli specchi legacy allineati. */
  function applyTokenLoc(token, loc) {
    token.loc = sanitizeTokenLoc(loc, token.loc || {});
    token.x = token.loc.x; token.y = token.loc.y;
    token.rot = token.loc.rot; token.scalePct = token.loc.scalePct;
    return token;
  }

  /* ---------------- migrazione 4.2.1 -> scena v2 ----------------
     drawing.objects -> elements del piano esterno, 1:1 (rot/lvl/col/
     mat conservati); scala con link.mapId -> portale scala verso altra
     mappa; porta -> portale porta; mappa immagine/raster resta sfondo
     identico in entry.map (qui base.type="image", niente copia dati). */
  function elementFromDrawing(o, floorId) {
    if (!o || typeof o !== "object") return null;
    var el = { id: okId(o.id) || null, floorId: floorId || EXTERIOR_ID };
    if (!el.id) return null;
    if (o.type === "stanza") {
      el.kind = "stanza"; el.x = o.x; el.y = o.y; el.w = o.w; el.h = o.h;
    } else if (o.type === "corridoio" || o.type === "muro") {
      el.kind = o.type; el.points = o.points; el.width = o.width;
    } else if (o.type === "porta") {
      el.kind = "porta"; el.x = o.x; el.y = o.y;
      el.dir = o.dir; el.size = o.size; el.open = o.open === true;
      el.portal = { kind: o.secret === true ? "segreta" : "porta",
        toFloorId: el.floorId, x: o.x, y: o.y, open: el.open };
      if (o.secret === true) el.secret = true;
    } else if (o.type === "oggetto") {
      el.kind = "oggetto";
      el.objKind = OBJECT_KINDS.indexOf(o.kind) >= 0 ? o.kind : "cassa";
      el.x = o.x; el.y = o.y; el.size = o.size;
      if (el.objKind === "scala" && o.link && okId(o.link.mapId)) {
        el.kind = "portale"; el.dir = "h";
        el.portal = { kind: "scala", toMapId: o.link.mapId,
          x: o.link.x, y: o.link.y, open: true, label: o.link.label || "" };
      } else if (el.objKind === "cancello") {
        el.kind = "portale"; el.dir = "h";
        el.portal = { kind: "cancello", toFloorId: el.floorId,
          x: o.x, y: o.y, open: o.open === true };
      } else if (el.objKind === "finestra") {
        el.kind = "finestra"; el.dir = o.dir === "v" ? "v" : "h";
        el.open = o.open === true;
      }
    } else if (o.type === "etichetta") {
      el.kind = "etichetta"; el.x = o.x; el.y = o.y;
      el.text = o.text; if (o.secret === true) el.secret = true;
    } else return null;
    if (isFinite(o.rot)) el.rot = o.rot;
    if (isFinite(o.lvl)) el.lvl = o.lvl;
    if (o.col) el.col = o.col;
    if (o.mat) el.mat = o.mat;
    if (o.label) el.label = o.label;
    if (o.hidden === true) el.hidden = true;
    /* campi scena già presenti (proiezione runtime rientrata) */
    if (okId(o.structureId)) el.structureId = o.structureId;
    if (o.portal && typeof o.portal === "object") el.portal = o.portal;
    if (o.room && typeof o.room === "object") el.room = o.room;
    if (ELEMENT_KINDS.indexOf(o.sceneKind) >= 0) el.kind = o.sceneKind;
    return el;
  }

  function migrateEntryScene(entry) {
    entry = entry || {};
    var existing = sanitizeScene(entry.scene) ||
      sanitizeScene(entry.map && entry.map.scene);
    if (existing) return existing;
    var map = entry.map || {};
    var w = clamp(num(map.w, 1600), 100, 8000);
    var h = clamp(num(map.h, 1100), 100, 8000);
    var objects = (entry.drawing && Array.isArray(entry.drawing.objects))
      ? entry.drawing.objects : [];
    var scene = {
      v: 2, kind: "natura", seed: "migrata-" + (entry.id || "mappa"),
      name: str(entry.name || map.name || "Mappa", 80), w: w, h: h,
      base: { type: map.type === "image" ? "image"
              : map.type === "sketch" ? "sketch" : "blank",
              terrain: "terra", seed: int(map.seed, 0) },
      entrance: { floorId: EXTERIOR_ID, x: Math.round(w / 2), y: Math.round(h / 2) },
      floors: [{ id: EXTERIOR_ID, name: "Esterno", level: 0, x: 0, y: 0,
                 w: w, h: h, fog: sanitizeFog(entry.fog) }],
      structures: [],
      elements: objects.map(function (o) {
        return elementFromDrawing(o, EXTERIOR_ID);
      }).filter(Boolean)
    };
    return sanitizeScene(scene);
  }

  /* ---------------- proiezione verso il disegno legacy ----------------
     state.drawing resta la vista del piano attivo per editor/render
     2D esistenti; la scena è la fonte canonica. La proiezione porta
     con sé floorId/structureId/portal/sceneKind (runtime) così il
     rientro (mergeDrawingIntoScene) non perde i campi scena. */
  function drawingObjectFromElement(el) {
    var o = { id: el.id, sceneKind: el.kind, floorId: el.floorId };
    if (el.structureId) o.structureId = el.structureId;
    if (el.portal) o.portal = clone(el.portal);
    if (el.room) o.room = clone(el.room);
    if (el.label) o.label = el.label;
    if (el.secret) o.secret = true;
    if (el.hidden) o.hidden = true;
    if (el.kind === "stanza" || el.kind === "struttura") {
      o.type = "stanza"; o.x = el.x; o.y = el.y; o.w = el.w; o.h = el.h;
    } else if (el.kind === "muro" || el.kind === "corridoio" ||
               el.kind === "strada" || el.kind === "acqua") {
      o.type = el.kind === "muro" ? "muro" : "corridoio";
      o.points = clone(el.points); o.width = el.width;
    } else if (el.kind === "porta" || el.kind === "portale") {
      var pk = el.portal && el.portal.kind;
      if (pk === "scala") {
        o.type = "oggetto"; o.kind = "scala";
        o.x = el.x; o.y = el.y; o.size = el.size || 62;
        if (el.portal.toMapId) o.link = { mapId: el.portal.toMapId,
          x: el.portal.x, y: el.portal.y, label: el.portal.label || "" };
      } else if (pk === "cancello") {
        o.type = "oggetto"; o.kind = "cancello";
        o.x = el.x; o.y = el.y; o.size = el.size || 62;
      } else {
        o.type = "porta"; o.x = el.x; o.y = el.y;
        o.dir = el.dir || "h"; o.size = el.size || 50;
        o.open = el.open === true;
      }
    } else if (el.kind === "finestra") {
      o.type = "oggetto"; o.kind = "finestra";
      o.x = el.x; o.y = el.y; o.size = el.size || 50; o.dir = el.dir || "h";
    } else if (el.kind === "oggetto") {
      o.type = "oggetto"; o.kind = el.objKind || "cassa";
      o.x = el.x; o.y = el.y; o.size = el.size || 50;
    } else if (el.kind === "etichetta") {
      o.type = "etichetta"; o.x = el.x; o.y = el.y; o.text = el.text;
    } else return null;
    if (isFinite(el.rot)) o.rot = el.rot;
    if (isFinite(el.lvl)) o.lvl = el.lvl;
    if (el.col) o.col = el.col;
    if (el.mat) o.mat = el.mat;
    return o;
  }
  function elementsToDrawing(scene, floorId) {
    return { objects: (scene.elements || [])
      .filter(function (e) { return e.floorId === floorId; })
      .map(drawingObjectFromElement).filter(Boolean) };
  }
  /* Rientro modifiche editor: gli elementi del piano attivo vengono
     sostituiti dal disegno, ma i campi solo-scena (portal, struttura,
     stanza) sopravvivono per id. Gli altri piani non si toccano. */
  function mergeDrawingIntoScene(scene, floorId, drawing) {
    var next = clone(scene);
    var byId = {};
    next.elements.forEach(function (e) { byId[e.id] = e; });
    var objects = (drawing && Array.isArray(drawing.objects)) ? drawing.objects : [];
    var merged = objects.map(function (o) {
      var el = elementFromDrawing(o, floorId);
      if (!el) return null;
      if (el.portal && typeof el.open === "boolean") el.portal.open = el.open;
      var old = byId[el.id];
      if (old && old.floorId === floorId) {
        if (!el.portal && old.portal) el.portal = old.portal;
        if (!el.structureId && old.structureId) el.structureId = old.structureId;
        if (!el.room && old.room) el.room = old.room;
        if (old.kind === "struttura" && el.kind === "stanza") el.kind = "struttura";
        if (old.secret && el.kind !== "etichetta") el.secret = true;
      }
      return el;
    }).filter(Boolean);
    next.elements = next.elements.filter(function (e) {
      return e.floorId !== floorId;
    }).concat(merged);
    return sanitizeScene(next) || next;
  }

  /* ---------------- accessori / geometria ---------------- */
  function floorById(scene, id) {
    return (scene.floors || []).filter(function (f) { return f.id === id; })[0] || null;
  }
  function structureById(scene, id) {
    return (scene.structures || []).filter(function (s) { return s.id === id; })[0] || null;
  }
  function elementById(scene, id) {
    return (scene.elements || []).filter(function (e) { return e.id === id; })[0] || null;
  }
  function elementsOfFloor(scene, floorId) {
    return (scene.elements || []).filter(function (e) { return e.floorId === floorId; });
  }
  function roomsOfFloor(scene, floorId) {
    return elementsOfFloor(scene, floorId).filter(function (e) {
      return e.kind === "stanza" && e.room;
    });
  }
  /* Posizione in coordinate scena di un loc (interno: + offset impronta) */
  function worldPos(scene, loc) {
    var f = floorById(scene, loc && loc.floorId);
    if (!f) return { x: num(loc && loc.x, 0), y: num(loc && loc.y, 0) };
    return { x: f.x + num(loc.x, 0), y: f.y + num(loc.y, 0) };
  }
  function distToSegment(p, a, b) {
    var dx = b[0] - a[0], dy = b[1] - a[1];
    var len2 = dx * dx + dy * dy;
    var t = len2 ? ((p.x - a[0]) * dx + (p.y - a[1]) * dy) / len2 : 0;
    t = clamp(t, 0, 1);
    return Math.hypot(p.x - (a[0] + t * dx), p.y - (a[1] + t * dy));
  }
  function pointInRect(p, r, pad) {
    pad = pad || 0;
    return p.x >= r.x - pad && p.x <= r.x + r.w + pad &&
           p.y >= r.y - pad && p.y <= r.y + r.h + pad;
  }

  /* Tetto generato da impronta+stile. Il fade entrando è dato+funzione:
     dentro la struttura il tetto sparisce, fuori è pieno; il rendering
     (map3d/2D) anima opacity verso targetOpacity. */
  function roofFor(structure) {
    if (!structure) return null;
    var ov = structure.roof ? structure.roof.overhang : 14;
    return {
      structureId: structure.id,
      style: structure.roof ? structure.roof.style : "due-falde",
      color: structure.roof ? structure.roof.color : "#8a4a2b",
      x: structure.x - ov, y: structure.y - ov,
      w: structure.w + ov * 2, h: structure.h + ov * 2,
      rot: structure.rot || 0,
      ridge: structure.w >= structure.h ? "orizzontale" : "verticale",
      height: Math.round(Math.min(structure.w, structure.h) * 0.32)
    };
  }
  function roofVisibility(scene, structureId, viewerFloorId) {
    var st = structureById(scene, structureId);
    if (!st || (st.roof && st.roof.style === "nessuno"))
      return { visible: false, opacity: 0, targetOpacity: 0, fade: false };
    var vf = floorById(scene, viewerFloorId);
    var inside = !!(vf && vf.structureId === structureId);
    var above = !!(vf && vf.structureId === structureId &&
      vf.level >= (st.floorIds.length - 1));
    return { visible: !inside, opacity: inside ? 0 : 1,
             targetOpacity: inside ? 0 : 1, fade: true, inside: inside,
             topFloor: above };
  }
  /* Finestre generate sui muri esterni di un piano di struttura:
     posizioni deterministiche lungo il perimetro, mai sulla porta. */
  function windowsFor(structure, floor, rng) {
    var out = [];
    var w = floor ? floor.w : structure.w, h = floor ? floor.h : structure.h;
    var per = function (len) { return Math.max(1, Math.floor(len / 150)); };
    var i, n;
    n = per(w);
    for (i = 0; i < n; i++) {
      var x = Math.round(w * (i + 1) / (n + 1));
      out.push({ x: x, y: 0, dir: "h" });
      if (rng() < 0.85) out.push({ x: x, y: h, dir: "h" });
    }
    n = per(h);
    for (i = 0; i < n; i++) {
      var y = Math.round(h * (i + 1) / (n + 1));
      out.push({ x: 0, y: y, dir: "v" });
      if (rng() < 0.85) out.push({ x: w, y: y, dir: "v" });
    }
    return out;
  }

  /* ---------------- nebbia per piano (pura) ---------------- */
  function pointInShape(p, shape) {
    if (!shape) return false;
    if (shape.type === "cells") {
      var cell = shape.cell || 25;
      var row = Math.floor(p.y / cell), col = Math.floor(p.x / cell);
      return (shape.runs || []).some(function (r) {
        return r[0] === row && col >= r[1] && col <= r[2];
      });
    }
    if (shape.type === "rect")
      return p.x >= shape.x && p.x <= shape.x + shape.w &&
             p.y >= shape.y && p.y <= shape.y + shape.h;
    return Math.hypot(p.x - shape.x, p.y - shape.y) <= shape.r;
  }
  function pointFogged(p, fog) {
    if (!fog || fog.mode !== "fog") return false;
    var fogged = true;
    (fog.ops || []).forEach(function (op) {
      if (op && op.shape && pointInShape(p, op.shape)) fogged = op.op === "hide";
    });
    return fogged;
  }
  function elementAnchor(el) {
    if (el.points && el.points.length) {
      var sx = 0, sy = 0;
      el.points.forEach(function (p) { sx += p[0]; sy += p[1]; });
      return { x: sx / el.points.length, y: sy / el.points.length };
    }
    return { x: (el.x || 0) + (el.w || 0) / 2, y: (el.y || 0) + (el.h || 0) / 2 };
  }

  /* ---------------- snapshot giocatore (puro, anti-leak) ----------------
     Regole: mai segreti (etichette/portali/abitanti), mai semi (dal
     seme si rigenererebbe l'interno segreto), mai altri piani, mai
     elementi nascosti o sotto nebbia. Il DM passa isDM:true e riceve
     tutto il piano (ma sempre senza semi: non servono a renderizzare). */
  function publicStructure(st, isDM) {
    var o = { id: st.id, type: st.type, name: st.name,
      x: st.x, y: st.y, w: st.w, h: st.h, rot: st.rot,
      roof: clone(st.roof), wallColor: st.wallColor, material: st.material,
      floorIds: st.floorIds.slice(),
      inhabitants: (st.inhabitants || []).map(function (p) {
        var q = { name: p.name, role: p.role, attitude: p.attitude };
        if (isDM && p.secret) q.secret = p.secret;
        if (p.npcId) q.npcId = p.npcId;
        return q;
      }) };
    if (st.shopType) o.shopType = st.shopType;
    return o;
  }
  function publicElement(el, isDM) {
    var o = clone(el);
    if (!isDM) {
      delete o.secret;
      if (o.portal) { delete o.portal.secret; delete o.portal.locked; }
    }
    return o;
  }
  function visibleElementsFor(scene, opts) {
    opts = opts || {};
    var floorId = opts.floorId || EXTERIOR_ID;
    var floor = floorById(scene, floorId);
    var fog = opts.fog || (floor && floor.fog) || { mode: "none", ops: [] };
    var isDM = opts.isDM === true;
    return elementsOfFloor(scene, floorId).filter(function (el) {
      if (isDM) return true;
      if (el.hidden || el.secret) return false;
      if (el.portal && el.portal.secret) return false;
      if (fog.mode === "fog") {
        var a = elementAnchor(el);
        if (el.points && el.points.length) {
          var allFogged = el.points.every(function (p) {
            return pointFogged({ x: p[0], y: p[1] }, fog);
          });
          if (allFogged) return false;
        } else if (pointFogged(a, fog)) return false;
      }
      return true;
    }).map(function (el) { return publicElement(el, isDM); });
  }
  function snapshotFloorFor(scene, floorId, opts) {
    opts = opts || {};
    var isDM = opts.isDM === true;
    var floor = floorById(scene, floorId) || scene.floors[0];
    if (!floor) return null;
    var structures = (scene.structures || []).filter(function (st) {
      /* dall'esterno si vedono le strutture; da dentro, solo la propria
         (più quelle visibili dall'esterno se il piano è l'esterno) */
      return floor.id === EXTERIOR_ID || st.id === floor.structureId;
    }).map(function (st) {
      var pub = publicStructure(st, isDM);
      pub.roofVisibility = roofVisibility(scene, st.id, floor.id);
      pub.roofGeometry = roofFor(st);
      return pub;
    });
    return {
      v: 2, kind: scene.kind, name: scene.name,
      w: scene.w, h: scene.h,
      base: { type: scene.base.type, terrain: scene.base.terrain },
      floor: { id: floor.id, name: floor.name, level: floor.level,
               structureId: floor.structureId || null,
               x: floor.x, y: floor.y, w: floor.w, h: floor.h,
               fog: clone(floor.fog) },
      structures: structures,
      elements: visibleElementsFor(scene, { floorId: floor.id, isDM: isDM })
    };
  }
  /* Snapshot per un giocatore in un loc: solo il suo piano. */
  function snapshotSceneForPlayer(scene, loc, opts) {
    opts = opts || {};
    var floorId = (loc && loc.floorId) || scene.entrance.floorId;
    if (!floorById(scene, floorId)) floorId = scene.entrance.floorId;
    return snapshotFloorFor(scene, floorId, opts);
  }

  /* ---------------- portali ---------------- */
  function traversePortal(scene, elementId, loc) {
    var el = elementById(scene, elementId);
    if (!el || !el.portal) return null;
    var p = el.portal;
    if (p.locked) return { locked: true, elementId: elementId };
    var toFloor = p.toFloorId || el.floorId;
    var needsMaterialize = null;
    if (!floorById(scene, toFloor)) {
      var owner = (scene.structures || []).filter(function (s) {
        return s.floorIds.indexOf(toFloor) >= 0;
      })[0];
      if (owner) needsMaterialize = owner.id;
      else if (!p.toMapId) return null;
    }
    return {
      loc: sanitizeTokenLoc({ mapId: p.toMapId || (loc && loc.mapId),
        floorId: toFloor, x: p.x, y: p.y,
        rot: loc && loc.rot, scalePct: loc && loc.scalePct }),
      toMapId: p.toMapId || null, toFloorId: toFloor,
      needsMaterialize: needsMaterialize, label: p.label || ""
    };
  }
  function portalsOf(scene, floorId) {
    return (scene.elements || []).filter(function (e) {
      return e.portal && (!floorId || e.floorId === floorId);
    });
  }

  /* ---------------- controlli guidati (puri) ----------------
     Ritorna [{code, elementId?, floorId?, message}] in italiano,
     pronti da mostrare nell'editor. Nessun falso positivo sui preset:
     i test lo verificano su città/dungeon generati. */
  function validateScene(scene) {
    var issues = [];
    if (!scene || scene.v !== 2)
      return [{ code: "scena-invalida", message: "Scena mancante o versione non supportata." }];
    var floorIds = {}, structureIds = {};
    scene.floors.forEach(function (f) { floorIds[f.id] = f; });
    scene.structures.forEach(function (s) { structureIds[s.id] = s; });
    var lazyFloorOwner = {};
    scene.structures.forEach(function (s) {
      s.floorIds.forEach(function (fid) { lazyFloorOwner[fid] = s.id; });
    });
    scene.floors.forEach(function (f) {
      if (f.structureId && !structureIds[f.structureId])
        issues.push({ code: "piano-orfano", floorId: f.id,
          message: "Il piano «" + f.name + "» appartiene a una struttura inesistente." });
    });
    /* muri per piano, per il controllo porta-su-muro */
    var wallsByFloor = {};
    scene.elements.forEach(function (el) {
      if (el.kind !== "muro" && el.kind !== "stanza" && el.kind !== "struttura") return;
      var segs = [];
      if (el.kind === "muro" && el.points) {
        for (var i = 0; i < el.points.length - 1; i++)
          segs.push([el.points[i], el.points[i + 1]]);
      } else if (el.w) {
        segs.push([[el.x, el.y], [el.x + el.w, el.y]]);
        segs.push([[el.x + el.w, el.y], [el.x + el.w, el.y + el.h]]);
        segs.push([[el.x + el.w, el.y + el.h], [el.x, el.y + el.h]]);
        segs.push([[el.x, el.y + el.h], [el.x, el.y]]);
      }
      wallsByFloor[el.floorId] = (wallsByFloor[el.floorId] || []).concat(segs);
    });
    scene.elements.forEach(function (el) {
      if (!el.portal) return;
      var p = el.portal;
      if (p.kind === "scala" && !p.toMapId && !floorIds[p.toFloorId] &&
          !lazyFloorOwner[p.toFloorId])
        issues.push({ code: "scala-senza-arrivo", elementId: el.id, floorId: el.floorId,
          message: "Una scala non arriva a nessun piano: collegala a un piano esistente." });
      if ((p.kind === "porta" || p.kind === "segreta" || p.kind === "cancello") &&
          p.toFloorId && !floorIds[p.toFloorId] && !lazyFloorOwner[p.toFloorId] && !p.toMapId)
        issues.push({ code: "portale-senza-destinazione", elementId: el.id, floorId: el.floorId,
          message: "Una porta punta a un piano inesistente." });
      if ((el.kind === "porta" || (el.kind === "portale" && p.kind !== "scala")) &&
          wallsByFloor[el.floorId] && wallsByFloor[el.floorId].length) {
        var pt = { x: el.x, y: el.y };
        var near = wallsByFloor[el.floorId].some(function (s) {
          return distToSegment(pt, s[0], s[1]) <= 26;
        });
        if (!near)
          issues.push({ code: "porta-non-su-muro", elementId: el.id, floorId: el.floorId,
            message: "Una porta non è su nessun muro: spostala sul perimetro di una stanza o su un muro." });
      }
    });
    /* stanze irraggiungibili: grafo stanze del piano collegate da porte
       sul loro perimetro; seme = stanza con portale verso altro piano
       o con ingresso; se nessun seme, tutte raggiungibili (mappa aperta) */
    scene.floors.forEach(function (floor) {
      var rooms = roomsOfFloor(scene, floor.id);
      if (rooms.length < 2) return;
      var doors = elementsOfFloor(scene, floor.id).filter(function (e) {
        return !!e.portal;
      });
      var adj = {}, seeds = {};
      rooms.forEach(function (r) { adj[r.id] = {}; });
      doors.forEach(function (d) {
        var pt = { x: d.x, y: d.y };
        var touching = rooms.filter(function (r) { return pointInRect(pt, r, 30); });
        touching.forEach(function (a) {
          touching.forEach(function (b) { if (a.id !== b.id) adj[a.id][b.id] = 1; });
        });
        if (d.portal && d.portal.toFloorId && d.portal.toFloorId !== floor.id &&
            (floorIds[d.portal.toFloorId] || lazyFloorOwner[d.portal.toFloorId] ||
             d.portal.toMapId))
          touching.forEach(function (r) { seeds[r.id] = 1; });
      });
      elementsOfFloor(scene, floor.id).filter(function (e) {
        return e.kind === "corridoio" && e.points && e.points.length >= 2;
      }).forEach(function (cor) {
        var ends = [cor.points[0], cor.points[cor.points.length - 1]];
        var touching = rooms.filter(function (r) {
          return ends.some(function (pt) {
            return pointInRect({ x: pt[0], y: pt[1] }, r, 4);
          });
        });
        touching.forEach(function (a) {
          touching.forEach(function (b) { if (a.id !== b.id) adj[a.id][b.id] = 1; });
        });
      });
      var seedIds = Object.keys(seeds);
      if (!seedIds.length) return;
      var seenR = {}, queue = seedIds.slice();
      queue.forEach(function (id) { seenR[id] = 1; });
      while (queue.length) {
        var cur = queue.shift();
        Object.keys(adj[cur] || {}).forEach(function (nx) {
          if (!seenR[nx]) { seenR[nx] = 1; queue.push(nx); }
        });
      }
      rooms.forEach(function (r) {
        if (!seenR[r.id])
          issues.push({ code: "stanza-irraggiungibile", elementId: r.id, floorId: floor.id,
            message: "La stanza «" + (r.room.name || r.id) + "» non è raggiungibile: manca una porta." });
      });
    });
    return issues;
  }

  /* ---------------- strutture: nomi, piani, interni ---------------- */
  var STRUCTURE_NAMES = {
    casa: ["Casa del forno", "Casa delle persiane verdi", "Casa del pozzo",
      "Casa dei gatti", "Casa del mugnaio", "Casa dell'orto", "Casa del fabbro",
      "Casa delle rose", "Casa del pescatore", "Casa del sarto"],
    taverna: ["Taverna del Braciere", "Locanda del Cinghiale", "Taverna del Porto",
      "Osteria della Luna", "Locanda del Viandante", "Taverna delle Tre Botti"],
    tempio: ["Tempio dell'Alba", "Santuario della Brace", "Tempio del Fiume",
      "Cappella dei Viandanti", "Tempio della Luna Calante"],
    torre: ["Torre del Faro", "Torre dell'Orologio", "Torre del Mago",
      "Torre di Guardia", "Torre delle Rondini"],
    bottega: ["Bottega del Fabbro", "Emporio di Mira", "Alchimista del Vicolo",
      "Bottega delle Mappe", "Armeria del Ponte", "Erboristeria del Mercato"],
    rovina: ["Rovine del Vecchio Mulino", "Rovine della Villa", "Tempio in Rovina",
      "Rovine della Torre Nera", "Cripta Dimenticata"],
    fortezza: ["Fortezza del Passo", "Castello di Vela", "Forte delle Braci",
      "Rocca del Fiume"]
  };
  var SHOP_TYPES = ["fabbro", "alchimista", "emporio", "armi", "armature",
    "libri", "erborista", "gioielliere"];
  var ROOM_PLANS = {
    casa: { ground: ["soggiorno", "cucina", "ingresso"],
            upper: ["camera", "camera", "studio"], cellar: ["cantina"] },
    taverna: { ground: ["sala comune", "cucina", "dispensa"],
               upper: ["camera", "camera", "camera"], cellar: ["cantina"] },
    tempio: { ground: ["navata", "altare", "sagrestia"],
              upper: ["biblioteca", "cella"], cellar: ["cripta"] },
    torre: { ground: ["ingresso"], upper: ["studio", "biblioteca"],
             top: ["osservatorio"], cellar: ["magazzino"] },
    bottega: { ground: ["negozio", "retrobottega"],
               upper: ["abitazione", "magazzino"], cellar: ["magazzino"] },
    rovina: { ground: ["sala crollata", "cella"],
              upper: ["torretta rotta"], cellar: ["tesoro"] },
    fortezza: { ground: ["cortile", "sala delle guardie", "armeria"],
                upper: ["sala del trono", "camera"], cellar: ["prigioni"] }
  };
  var FURNITURE = {
    "soggiorno": ["tavolo", "sedia", "camino", "tappeto"],
    "cucina": ["pentolone", "tavolo", "barile", "sacco"],
    "ingresso": ["tappeto", "lampione"],
    "camera": ["letto", "cassa", "sedia"],
    "studio": ["libreria", "tavolo", "sedia", "lampione"],
    "cantina": ["barile", "barile", "cassa", "sacco"],
    "sala comune": ["tavolo", "tavolo", "sedia", "braciere", "barile"],
    "dispensa": ["sacco", "barile", "cassa"],
    "navata": ["colonna", "colonna", "braciere", "tappeto"],
    "altare": ["altare", "braciere", "statua"],
    "sagrestia": ["cassa", "libreria", "sedia"],
    "biblioteca": ["libreria", "libreria", "tavolo"],
    "cella": ["letto", "sedia"],
    "cripta": ["sarcofago", "sarcofago", "torcia", "lapide"],
    "osservatorio": ["tavolo", "cristallo", "libreria"],
    "magazzino": ["cassa", "barile", "sacco", "cassa"],
    "negozio": ["tavolo", "rastrelliera", "cassa", "lampione"],
    "retrobottega": ["incudine", "cassa", "barile"],
    "abitazione": ["letto", "tavolo", "camino"],
    "sala crollata": ["roccia", "colonna", "cespuglio"],
    "torretta rotta": ["roccia", "bersaglio"],
    "tesoro": ["baule", "cassa", "cristallo"],
    "cortile": ["pozzo", "bersaglio", "carro"],
    "sala delle guardie": ["tavolo", "rastrelliera", "letto"],
    "armeria": ["rastrelliera", "rastrelliera", "incudine", "cassa"],
    "sala del trono": ["trono", "tappeto", "braciere", "colonna"],
    "prigioni": ["gabbia", "gabbia", "torcia"]
  };
  function planLevels(type, floors, seed) {
    var rng = rngFrom("piani|" + type + "|" + seed);
    var levels = [];
    var hasCellar = type === "taverna" || type === "tempio" ||
      type === "fortezza" || type === "rovina" ||
      ((type === "casa" || type === "bottega" || type === "torre") && rng() < 0.5);
    if (hasCellar) levels.push(-1);
    for (var i = 0; i < clamp(int(floors, 1), 1, 8); i++) levels.push(i);
    return levels;
  }
  function floorIdFor(structureId, level) {
    return structureId + "-f" + (level < 0 ? "m" + (-level) : level);
  }
  function floorNameFor(type, level, total) {
    if (level < 0) return type === "tempio" ? "Cripta"
      : type === "fortezza" ? "Prigioni" : "Cantina";
    if (level === 0) return "Piano terra";
    if (type === "torre" && level === total - 1) return "Cima della torre";
    return "Piano " + level;
  }

  /* Crea struttura pigra + elementi esterni (impronta, porta d'ingresso
     come portale, finestre di facciata). L'interno nasce a richiesta. */
  function buildStructure(type, opts) {
    opts = opts || {};
    if (STRUCTURE_TYPES.indexOf(type) < 0) type = "casa";
    var seed = str(opts.seed == null ? type : opts.seed, 80);
    var rng = rngFrom("struttura|" + type + "|" + seed);
    var id = okId(opts.id) || ("st-" + hashSeed(type + "|" + seed).toString(36));
    var w = clamp(int(opts.w, type === "fortezza" ? 520 : type === "torre" ? 220 : 300), 120, 2000);
    var h = clamp(int(opts.h, type === "fortezza" ? 420 : type === "torre" ? 220 : 240), 120, 2000);
    var floors = clamp(int(opts.floors, type === "torre" ? 4
      : type === "taverna" || type === "casa" ? 2 : 1), 1, 8);
    var levels = planLevels(type, floors, seed);
    var roofStyles = { casa: ["due-falde", "quattro-falde"], taverna: ["due-falde"],
      tempio: ["due-falde", "cupola"], torre: ["quattro-falde", "cupola"],
      bottega: ["due-falde", "piatto"], rovina: ["nessuno"],
      fortezza: ["piatto", "quattro-falde"] };
    var st = {
      id: id, type: type,
      name: str(opts.name || pick(rng, STRUCTURE_NAMES[type]), 80),
      seed: seed,
      x: int(opts.x, 0), y: int(opts.y, 0), w: w, h: h,
      rot: ((int(opts.rot, 0) % 360) + 360) % 360,
      roof: { style: ROOF_STYLES.indexOf(opts.roofStyle) >= 0 ? opts.roofStyle
                : pick(rng, roofStyles[type]),
              color: okCol(opts.roofColor) || pick(rng,
                ["#8a4a2b", "#6e3b22", "#9c5a33", "#5d4a63", "#7a3b2e", "#4d5d6e"]),
              overhang: 14 },
      wallColor: okCol(opts.wallColor) || pick(rng,
        ["#cbb693", "#d8c9a8", "#b8a888", "#e3d3ab", "#a89880"]),
      material: MATERIALS.indexOf(opts.material) >= 0 ? opts.material
        : (type === "casa" || type === "taverna" ? "legno" : "pietra"),
      floorIds: levels.map(function (lv) { return floorIdFor(id, lv); }),
      inhabitants: opts.inhabitants === false ? []
        : generateInhabitants(type, seed + "|" + id, opts.inhabitantCount),
      lazy: { seed: seed, floors: floors, materialized: false }
    };
    if (type === "bottega")
      st.shopType = SHOP_TYPES.indexOf(opts.shopType) >= 0 ? opts.shopType
        : pick(rng, SHOP_TYPES);
    var groundId = floorIdFor(id, 0);
    var doorX = st.x + Math.round(w / 2), doorY = st.y + h;
    var exterior = [{
      id: id + "-impronta", floorId: EXTERIOR_ID, structureId: id,
      kind: "struttura", x: st.x, y: st.y, w: w, h: h,
      label: st.name, col: st.wallColor, mat: st.material,
      room: { name: st.name, purpose: type }
    }, {
      id: id + "-ingresso", floorId: EXTERIOR_ID, structureId: id,
      kind: "portale", x: doorX, y: doorY, dir: "h", size: 56, open: false,
      label: "Entra: " + st.name,
      portal: { kind: "porta", toFloorId: groundId,
        x: Math.round(w / 2), y: h - 46, open: false, label: st.name }
    }];
    /* finestre di facciata (esterno): mai sulla porta */
    var fakeFloor = { w: w, h: h };
    windowsFor(st, fakeFloor, rng).slice(0, 6).forEach(function (win, i) {
      var wx = st.x + win.x, wy = st.y + win.y;
      if (Math.abs(wx - doorX) < 60 && Math.abs(wy - doorY) < 60) return;
      exterior.push({ id: id + "-fin" + i, floorId: EXTERIOR_ID, structureId: id,
        kind: "finestra", x: wx, y: wy, dir: win.dir, size: 44, open: false });
    });
    return { structure: st, exteriorElements: exterior, levels: levels };
  }

  /* Interno deterministico: stanze per scopo, muri, porte tra stanze,
     finestre sui muri esterni, arredi, scale bidirezionali tra piani,
     uscita verso l'esterno. Coordinate locali 0..w / 0..h. */
  function buildStructureInterior(structure) {
    var st = structure;
    var rng = rngFrom("interno|" + st.type + "|" + st.lazy.seed + "|" + st.w + "x" + st.h);
    var levels = planLevels(st.type, st.lazy.floors, st.lazy.seed);
    var plan = ROOM_PLANS[st.type];
    var floors = [], elements = [], counter = 0;
    var nid = function (tag) { return st.id + "-" + tag + (counter++); };
    levels.forEach(function (level) {
      var fid = floorIdFor(st.id, level);
      floors.push({ id: fid, name: st.name + " · " +
          floorNameFor(st.type, level, levels.length),
        level: level, structureId: st.id, x: st.x, y: st.y,
        w: st.w, h: st.h, fog: { mode: "none", ops: [] } });
      var purposes = level < 0 ? plan.cellar
        : level === 0 ? plan.ground
        : (st.type === "torre" && level === levels[levels.length - 1] && plan.top)
          ? plan.top : plan.upper;
      /* suddivisione a ghigliottina dell'impronta in stanze */
      var rects = [{ x: 0, y: 0, w: st.w, h: st.h }];
      var splits = []; /* {vertical, at, from, to} muri interni */
      while (rects.length < purposes.length) {
        var idx = 0;
        rects.forEach(function (r, i) {
          if (r.w * r.h > rects[idx].w * rects[idx].h) idx = i;
        });
        var r = rects[idx];
        if (r.w < 130 && r.h < 130) break;
        var vertical = r.w >= r.h;
        var ratio = 0.38 + rng() * 0.24;
        var a, b;
        if (vertical) {
          var cut = Math.round(r.w * ratio);
          a = { x: r.x, y: r.y, w: cut, h: r.h };
          b = { x: r.x + cut, y: r.y, w: r.w - cut, h: r.h };
          splits.push({ vertical: true, at: r.x + cut, from: r.y, to: r.y + r.h });
        } else {
          var cutY = Math.round(r.h * ratio);
          a = { x: r.x, y: r.y, w: r.w, h: cutY };
          b = { x: r.x, y: r.y + cutY, w: r.w, h: r.h - cutY };
          splits.push({ vertical: false, at: r.y + cutY, from: r.x, to: r.x + r.w });
        }
        rects.splice(idx, 1, a, b);
      }
      rects.forEach(function (r, i) {
        var purpose = purposes[Math.min(i, purposes.length - 1)];
        elements.push({ id: nid("stanza"), floorId: fid, structureId: st.id,
          kind: "stanza", x: r.x, y: r.y, w: r.w, h: r.h,
          col: st.wallColor, mat: st.material,
          room: { name: purpose.charAt(0).toUpperCase() + purpose.slice(1),
                  purpose: purpose } });
        (FURNITURE[purpose] || ["tavolo"]).forEach(function (kind, fi) {
          elements.push({ id: nid("arredo"), floorId: fid, structureId: st.id,
            kind: "oggetto", objKind: kind,
            x: Math.round(r.x + r.w * (0.22 + 0.56 * ((fi * 0.37 + rng() * 0.2) % 1))),
            y: Math.round(r.y + r.h * (0.25 + 0.5 * ((fi * 0.53 + rng() * 0.2) % 1))),
            size: 46, rot: pick(rng, [0, 0, 90, 180, 270]) });
        });
        if (purpose === "tesoro" || purpose === "cripta")
          elements.push({ id: nid("segreto"), floorId: fid, structureId: st.id,
            kind: "etichetta", x: Math.round(r.x + r.w / 2),
            y: Math.round(r.y + r.h / 2), secret: true,
            text: purpose === "tesoro" ? "Tesoro nascosto" : "Tomba del fondatore" });
      });
      /* perimetro + muri interni con porta su ogni divisione */
      elements.push({ id: nid("perimetro"), floorId: fid, structureId: st.id,
        kind: "muro", width: 14, mat: st.material, col: st.wallColor,
        points: [[0, 0], [st.w, 0], [st.w, st.h], [0, st.h], [0, 0]] });
      splits.forEach(function (s) {
        elements.push({ id: nid("muro"), floorId: fid, structureId: st.id,
          kind: "muro", width: 10, mat: st.material,
          points: s.vertical ? [[s.at, s.from], [s.at, s.to]]
                             : [[s.from, s.at], [s.to, s.at]] });
        var t = 0.3 + rng() * 0.4;
        var dx = s.vertical ? s.at : Math.round(s.from + (s.to - s.from) * t);
        var dy = s.vertical ? Math.round(s.from + (s.to - s.from) * t) : s.at;
        elements.push({ id: nid("porta"), floorId: fid, structureId: st.id,
          kind: "porta", x: dx, y: dy, dir: s.vertical ? "v" : "h",
          size: 50, open: rng() < 0.4,
          portal: { kind: "porta", toFloorId: fid, x: dx, y: dy, open: false } });
      });
      /* finestre sui muri esterni (rovina: poche e rotte) */
      if (level >= 0) {
        windowsFor(st, { w: st.w, h: st.h }, rng).forEach(function (win, i) {
          if (st.type === "rovina" && rng() < 0.6) return;
          if (level === 0 && win.y === st.h &&
              Math.abs(win.x - st.w / 2) < 60) return; /* porta d'ingresso */
          elements.push({ id: nid("fin"), floorId: fid, structureId: st.id,
            kind: "finestra", x: win.x, y: win.y, dir: win.dir,
            size: 44, open: false });
        });
      }
      /* uscita al piano terra, verso l'esterno davanti alla porta */
      if (level === 0) {
        elements.push({ id: st.id + "-uscita", floorId: fid, structureId: st.id,
          kind: "portale", x: Math.round(st.w / 2), y: st.h, dir: "h",
          size: 56, open: false, label: "Esci da " + st.name,
          portal: { kind: "porta", toFloorId: EXTERIOR_ID,
            x: st.x + Math.round(st.w / 2), y: st.y + st.h + 46,
            open: false, label: "Esterno" } });
      }
    });
    /* scale bidirezionali tra piani consecutivi */
    for (var li = 0; li < levels.length - 1; li++) {
      var from = levels[li], to = levels[li + 1];
      var sx = 52, sy = 52;
      elements.push({ id: st.id + "-scala-" + from + "-" + to,
        floorId: floorIdFor(st.id, from), structureId: st.id,
        kind: "portale", x: sx, y: sy, dir: "h", size: 58, open: true,
        label: to > from ? "Scala in su" : "Scala in giù",
        portal: { kind: "scala", toFloorId: floorIdFor(st.id, to),
          x: sx, y: sy + 64, open: true,
          label: floorNameFor(st.type, to, levels.length) } });
      elements.push({ id: st.id + "-scala-" + to + "-" + from,
        floorId: floorIdFor(st.id, to), structureId: st.id,
        kind: "portale", x: sx, y: sy + 64, dir: "h", size: 58, open: true,
        label: "Scala in giù",
        portal: { kind: "scala", toFloorId: floorIdFor(st.id, from),
          x: sx, y: sy, open: true,
          label: floorNameFor(st.type, from, levels.length) } });
      elements.push({ id: nid("scala-obj"), floorId: floorIdFor(st.id, from),
        structureId: st.id, kind: "oggetto", objKind: "scala",
        x: sx, y: sy, size: 58 });
    }
    return { floors: floors, elements: elements };
  }

  /* Materializza (puro: ritorna una nuova scena) l'interno pigro. */
  function materializeStructure(scene, structureId) {
    var next = clone(scene);
    var st = structureById(next, structureId);
    if (!st) return next;
    var have = {};
    next.floors.forEach(function (f) { have[f.id] = 1; });
    var missing = st.floorIds.filter(function (fid) { return !have[fid]; });
    if (!missing.length) {
      if (st.lazy) st.lazy.materialized = true;
      return sanitizeScene(next) || next;
    }
    var interior = buildStructureInterior(st);
    interior.floors.forEach(function (f) {
      if (!have[f.id]) next.floors.push(f);
    });
    var haveEl = {};
    next.elements.forEach(function (e) { haveEl[e.id] = 1; });
    interior.elements.forEach(function (e) {
      if (!haveEl[e.id]) next.elements.push(e);
    });
    if (st.lazy) st.lazy.materialized = true;
    return sanitizeScene(next) || next;
  }
  function materializeAll(scene) {
    var next = scene;
    (scene.structures || []).forEach(function (st) {
      next = materializeStructure(next, st.id);
    });
    return next;
  }

  /* ---------------- preset strutturati (mai raster) ---------------- */
  var PRESET_NAMES = {
    citta: ["Città murata di Vela", "Borgo del Ponte", "Città delle Lanterne"],
    villaggio: ["Villaggio della Fiera", "Borgo del Pozzo", "Villaggio del Guado"],
    porto: ["Porto delle Lanterne", "Approdo del Sale", "Porto Vecchio"],
    isola: ["Isola del Faro", "Isola delle Spezie", "Isola dei Gabbiani"],
    dungeon: ["Cripta delle Braci", "Catacombe del Sigillo", "Miniera Abbandonata"],
    natura: ["Radura del Cervo Bianco", "Bosco delle Rovine", "Guado del Fiume Lento"],
    accampamento: ["Accampamento del Guado", "Campo dei Viandanti", "Accampamento del Ponte"]
  };
  var PRESET_SIZES = { piccola: [1200, 825], media: [1600, 1100], grande: [2000, 1375] };

  function emptyScene(kind, seed, name, w, h, terrain) {
    return { v: 2, kind: kind, seed: seed, name: name, w: w, h: h,
      base: { type: "preset", terrain: terrain || "terra",
              seed: hashSeed(kind + "|" + seed) % 100000 },
      entrance: { floorId: EXTERIOR_ID, x: Math.round(w / 2), y: Math.round(h / 2) },
      floors: [{ id: EXTERIOR_ID, name: "Esterno", level: 0, x: 0, y: 0,
                 w: w, h: h, fog: { mode: "none", ops: [] } }],
      structures: [], elements: [] };
  }
  function addStructureTo(scene, type, opts) {
    var built = buildStructure(type, opts);
    scene.structures.push(built.structure);
    built.exteriorElements.forEach(function (e) { scene.elements.push(e); });
    return built.structure;
  }
  function scatterNature(scene, rng, count, opts) {
    opts = opts || {};
    var placed = 0, tries = 0;
    while (placed < count && tries < count * 8) {
      tries++;
      var x = Math.round(40 + rng() * (scene.w - 80));
      var y = Math.round(40 + rng() * (scene.h - 80));
      if (opts.avoid && opts.avoid.some(function (r) {
        return pointInRect({ x: x, y: y }, r, 26);
      })) continue;
      if (opts.inside && !pointInRect({ x: x, y: y }, opts.inside, -30)) continue;
      var roll = rng();
      var kind = opts.palms && roll < 0.4 ? "palma"
        : roll < 0.72 ? pick(rng, ["albero", "pino", "cespuglio"])
        : roll < 0.9 ? "roccia" : pick(rng, ["fungo", "albero-morto", "stele"]);
      scene.elements.push({ id: "nat-" + scene.elements.length,
        floorId: EXTERIOR_ID, kind: "oggetto", objKind: kind,
        x: x, y: y, size: ri(rng, 40, 74), rot: ri(rng, 0, 359) });
      placed++;
    }
  }
  function streetGrid(scene, rng, cols, rows) {
    var i, j;
    for (i = 0; i <= cols; i++) {
      var x = Math.round(scene.w / cols * i + (rng() * 30 - 15));
      scene.elements.push({ id: "strada-v" + i, floorId: EXTERIOR_ID,
        kind: "strada", width: 56, col: "#9a8461",
        points: [[x, 0], [x + Math.round(rng() * 40 - 20), scene.h]] });
    }
    for (j = 0; j <= rows; j++) {
      var y = Math.round(scene.h / rows * j + (rng() * 30 - 15));
      scene.elements.push({ id: "strada-h" + j, floorId: EXTERIOR_ID,
        kind: "strada", width: 56, col: "#9a8461",
        points: [[0, y], [scene.w, y + Math.round(rng() * 40 - 20)]] });
    }
  }
  /* Insediamento: lotti su griglia stradale, edifici nominati e
     entranti (interni pigri), piazza con fontana/pozzo. */
  function buildSettlement(kind, seed, sizeKey, opts) {
    var wh = PRESET_SIZES[sizeKey] || PRESET_SIZES.media;
    var rng = rngFrom("preset|" + kind + "|" + seed + "|" + sizeKey);
    var scene = emptyScene(kind, seed, pick(rng, PRESET_NAMES[kind]),
      wh[0], wh[1], kind === "porto" ? "costa" : "terra");
    var target = opts.count || (kind === "citta"
      ? { piccola: 16, media: 24, grande: 30 }[sizeKey] || 24
      : kind === "porto" ? ({ piccola: 10, media: 14, grande: 18 }[sizeKey] || 14)
      : ({ piccola: 8, media: 10, grande: 14 }[sizeKey] || 10));
    var lotsWanted = Math.ceil(target * 1.7);
    var cols = Math.max(3, Math.round(Math.sqrt(lotsWanted * scene.w / scene.h)));
    var rows = Math.ceil(lotsWanted / cols);
    streetGrid(scene, rng, cols, rows);
    var plaza = { x: Math.round(scene.w * (0.4 + rng() * 0.2)),
                  y: Math.round(scene.h * (0.4 + rng() * 0.2)) };
    scene.elements.push({ id: "piazza", floorId: EXTERIOR_ID, kind: "stanza",
      x: plaza.x - 130, y: plaza.y - 100, w: 260, h: 200, col: "#c9b48a",
      room: { name: "Piazza", purpose: "piazza" } });
    scene.elements.push({ id: "fontana", floorId: EXTERIOR_ID, kind: "oggetto",
      objKind: kind === "villaggio" ? "pozzo" : "fontana",
      x: plaza.x, y: plaza.y, size: 64 });
    scene.entrance = { floorId: EXTERIOR_ID, x: plaza.x, y: plaza.y + 90 };
    var specials = kind === "porto"
      ? ["taverna", "bottega", "bottega", "torre", "tempio"]
      : ["taverna", "tempio", "bottega", "bottega", "bottega"];
    var lots = [];
    for (var i = 0; i < cols; i++) for (var j = 0; j < rows; j++)
      lots.push({ i: i, j: j });
    lots = shuffle(rng, lots);
    var placedRects = [{ x: plaza.x - 150, y: plaza.y - 120, w: 300, h: 240 }];
    var made = 0, usedNames = {};
    lots.forEach(function (lot) {
      if (made >= target) return;
      var cellW = scene.w / cols, cellH = scene.h / rows;
      var bw = Math.round(cellW * (0.52 + rng() * 0.2));
      var bh = Math.round(cellH * (0.5 + rng() * 0.2));
      var bx = Math.round(cellW * lot.i + (cellW - bw) / 2 + (rng() * 24 - 12));
      var by = Math.round(cellH * lot.j + (cellH - bh) / 2 + (rng() * 24 - 12));
      if (kind === "porto" && by + bh > scene.h * 0.78) return; /* banchina libera */
      var rect = { x: bx, y: by, w: bw, h: bh };
      if (placedRects.some(function (r) {
        return rect.x < r.x + r.w + 18 && rect.x + rect.w + 18 > r.x &&
               rect.y < r.y + r.h + 18 && rect.y + rect.h + 18 > r.y;
      })) return;
      placedRects.push(rect);
      var type = specials[made] || "casa";
      var stMade = addStructureTo(scene, type, {
        id: "ed" + made, seed: seed + "-" + kind + "-" + made,
        x: bx, y: by, w: Math.max(150, bw), h: Math.max(130, bh),
        floors: type === "torre" ? 4 : rng() < 0.6 ? 2 : 1,
        name: type === "torre" && kind === "porto" ? "Faro del Porto" : undefined
      });
      if (usedNames[stMade.name]) {
        var suffix = 2;
        while (usedNames[stMade.name + " " + suffix]) suffix++;
        stMade.name = stMade.name + " " + suffix;
        scene.elements.forEach(function (e) {
          if (e.structureId === stMade.id && e.kind === "struttura") {
            e.label = stMade.name; e.room.name = stMade.name;
          }
        });
      }
      usedNames[stMade.name] = 1;
      made++;
    });
    if (kind === "porto") {
      var waterY = Math.round(scene.h * 0.8);
      scene.elements.push({ id: "mare", floorId: EXTERIOR_ID, kind: "acqua",
        width: Math.round(scene.h * 0.24), col: "#2e5d7c",
        points: [[0, waterY + 60], [scene.w, waterY + 30]] });
      scene.elements.push({ id: "molo", floorId: EXTERIOR_ID, kind: "strada",
        width: 64, col: "#8a6a4a",
        points: [[plaza.x, waterY - 40], [plaza.x, scene.h - 30]] });
      for (var b = 0; b < 4; b++)
        scene.elements.push({ id: "barca" + b, floorId: EXTERIOR_ID,
          kind: "oggetto", objKind: "barca",
          x: Math.round(scene.w * (0.15 + b * 0.22) + rng() * 60),
          y: Math.round(waterY + 90 + rng() * 60), size: 84,
          rot: pick(rng, [0, 90, 180, 270]) });
      for (var c = 0; c < 8; c++)
        scene.elements.push({ id: "cassa-porto" + c, floorId: EXTERIOR_ID,
          kind: "oggetto", objKind: pick(rng, ["cassa", "barile", "sacco"]),
          x: Math.round(rng() * scene.w), y: Math.round(waterY - 60 + rng() * 40),
          size: 46 });
    }
    scatterNature(scene, rng, kind === "citta" ? 26 : 44,
      { avoid: placedRects });
    return scene;
  }

  function buildIsland(seed, sizeKey, opts) {
    var wh = PRESET_SIZES[sizeKey] || PRESET_SIZES.media;
    var rng = rngFrom("preset|isola|" + seed + "|" + sizeKey);
    var scene = emptyScene("isola", seed, pick(rng, PRESET_NAMES.isola),
      wh[0], wh[1], "isola");
    var island = { x: Math.round(scene.w * 0.14), y: Math.round(scene.h * 0.14),
      w: Math.round(scene.w * 0.72), h: Math.round(scene.h * 0.72) };
    scene.elements.push({ id: "mare", floorId: EXTERIOR_ID, kind: "acqua",
      width: Math.round(scene.h * 0.3), col: "#2e5d7c",
      points: [[0, Math.round(scene.h * 0.92)], [scene.w, Math.round(scene.h * 0.88)]] });
    scene.elements.push({ id: "spiaggia", floorId: EXTERIOR_ID, kind: "stanza",
      x: island.x, y: island.y, w: island.w, h: island.h, col: "#e0cf9e",
      room: { name: "Isola", purpose: "isola" } });
    var cx = Math.round(scene.w / 2), cy = Math.round(scene.h / 2);
    scene.entrance = { floorId: EXTERIOR_ID, x: cx, y: island.y + island.h - 40 };
    scene.elements.push({ id: "sentiero", floorId: EXTERIOR_ID, kind: "strada",
      width: 40, col: "#b89a6a",
      points: [[cx, island.y + island.h], [cx - 60, cy + 80], [cx, cy]] });
    var rects = [];
    var types = ["taverna", "casa", "casa", "casa", "bottega", "casa", "rovina"];
    types.forEach(function (type, i) {
      var bw = type === "rovina" ? 300 : 210, bh = type === "rovina" ? 220 : 170;
      var bx = Math.round(cx + Math.cos(i / types.length * 6.28) * scene.w * 0.24 - bw / 2);
      var by = Math.round(cy + Math.sin(i / types.length * 6.28) * scene.h * 0.24 - bh / 2);
      bx = clamp(bx, island.x + 20, island.x + island.w - bw - 20);
      by = clamp(by, island.y + 20, island.y + island.h - bh - 20);
      rects.push({ x: bx, y: by, w: bw, h: bh });
      addStructureTo(scene, type, { id: "ed" + i, seed: seed + "-isola-" + i,
        x: bx, y: by, w: bw, h: bh, floors: type === "taverna" ? 2 : 1 });
    });
    scene.elements.push({ id: "barca-approdo", floorId: EXTERIOR_ID,
      kind: "oggetto", objKind: "barca", x: cx + 90,
      y: island.y + island.h + 30, size: 84, rot: 90 });
    scatterNature(scene, rng, 90, { avoid: rects, inside: island, palms: true });
    return scene;
  }

  function buildNature(kind, seed, sizeKey, opts) {
    var wh = PRESET_SIZES[sizeKey] || PRESET_SIZES.media;
    var rng = rngFrom("preset|" + kind + "|" + seed + "|" + sizeKey);
    var scene = emptyScene(kind, seed, pick(rng, PRESET_NAMES[kind]),
      wh[0], wh[1], kind === "accampamento" ? "radura" : "bosco");
    var riverPts = [], pathPts = [], i;
    var ry = scene.h * (0.3 + rng() * 0.4);
    for (i = 0; i <= 6; i++)
      riverPts.push([Math.round(scene.w / 6 * i),
        Math.round(clamp(ry + Math.sin(i * 1.2) * 90 + rng() * 50 - 25, 60, scene.h - 60))]);
    scene.elements.push({ id: "fiume", floorId: EXTERIOR_ID, kind: "acqua",
      width: 74, col: "#3a6d8c", points: riverPts });
    var py = scene.h * (0.25 + rng() * 0.5);
    for (i = 0; i <= 5; i++)
      pathPts.push([Math.round(scene.w / 5 * i),
        Math.round(clamp(py + rng() * 120 - 60, 50, scene.h - 50))]);
    scene.elements.push({ id: "sentiero", floorId: EXTERIOR_ID, kind: "strada",
      width: 42, col: "#b89a6a", points: pathPts });
    var cx = Math.round(scene.w / 2), cy = Math.round(scene.h / 2);
    scene.entrance = { floorId: EXTERIOR_ID, x: pathPts[0][0] + 60, y: pathPts[0][1] };
    var rects = [];
    if (kind === "accampamento") {
      var camp = { x: cx - 300, y: cy - 220, w: 600, h: 440 };
      scene.elements.push({ id: "palizzata", floorId: EXTERIOR_ID, kind: "muro",
        width: 14, mat: "legno", col: "#8a6a4a",
        points: [[camp.x, camp.y], [camp.x + camp.w, camp.y],
                 [camp.x + camp.w, camp.y + camp.h], [camp.x, camp.y + camp.h],
                 [camp.x, camp.y]] });
      scene.elements.push({ id: "cancello-campo", floorId: EXTERIOR_ID,
        kind: "portale", x: cx, y: camp.y + camp.h, dir: "h", size: 70,
        open: false, label: "Cancello del campo",
        portal: { kind: "cancello", toFloorId: EXTERIOR_ID,
          x: cx, y: camp.y + camp.h - 50, open: false } });
      for (i = 0; i < 6; i++)
        scene.elements.push({ id: "tenda" + i, floorId: EXTERIOR_ID,
          kind: "oggetto", objKind: "tenda",
          x: camp.x + 90 + (i % 3) * 200, y: camp.y + 90 + Math.floor(i / 3) * 240,
          size: 84, rot: pick(rng, [0, 90, 180, 270]) });
      scene.elements.push({ id: "fuoco-campo", floorId: EXTERIOR_ID,
        kind: "oggetto", objKind: "fuoco", x: cx, y: cy, size: 64 });
      scene.elements.push({ id: "carro-campo", floorId: EXTERIOR_ID,
        kind: "oggetto", objKind: "carro", x: camp.x + camp.w - 90,
        y: camp.y + camp.h - 80, size: 84, rot: 90 });
      rects.push(camp);
      scene.entrance = { floorId: EXTERIOR_ID, x: cx, y: camp.y + camp.h + 70 };
    } else {
      var ruin = addStructureTo(scene, "rovina", { id: "rovina0",
        seed: seed + "-natura-rovina", x: cx - 170, y: cy - 130,
        w: 340, h: 260, floors: 1 });
      rects.push({ x: ruin.x, y: ruin.y, w: ruin.w, h: ruin.h });
    }
    scatterNature(scene, rng, 130, { avoid: rects });
    return scene;
  }

  /* Dungeon a piani: stesso modello (una entry, più floors), stanze e
     corridoi strutturati, porte, segreta, trappole, scale bidirezionali,
     nebbia attiva su ogni piano sotterraneo. */
  function buildDungeon(seed, sizeKey, opts) {
    var wh = PRESET_SIZES[sizeKey] || PRESET_SIZES.media;
    var rng = rngFrom("preset|dungeon|" + seed + "|" + sizeKey);
    var scene = emptyScene("dungeon", seed, pick(rng, PRESET_NAMES.dungeon),
      wh[0], wh[1], "sotterraneo");
    var floorsN = clamp(int(opts.floors, 3), 1, 6);
    /* ingresso in superficie */
    var ruin = addStructureTo(scene, "rovina", { id: "ingresso",
      seed: seed + "-ingresso", x: Math.round(scene.w / 2 - 160),
      y: Math.round(scene.h / 2 - 120), w: 320, h: 240, floors: 1,
      name: "Ingresso: " + scene.name, inhabitants: false });
    scatterNature(scene, rng, 50, { avoid: [{ x: ruin.x, y: ruin.y, w: ruin.w, h: ruin.h }] });
    scene.entrance = { floorId: EXTERIOR_ID,
      x: Math.round(scene.w / 2), y: ruin.y + ruin.h + 70 };
    var purposes = ["sala d'ingresso", "cripta", "armeria", "biblioteca",
      "prigioni", "sala del rito", "magazzino", "cella", "sala delle statue",
      "tesoro", "laboratorio", "sala del trono"];
    var stairPos = [];
    for (var fi = 0; fi < floorsN; fi++) {
      var fid = "dungeon-f" + (fi + 1);
      var frng = rngFrom("dungeon-piano|" + seed + "|" + fi + "|" + sizeKey);
      scene.floors.push({ id: fid, name: scene.name + " · Piano " + (fi + 1),
        level: -(fi + 1), x: 0, y: 0, w: scene.w, h: scene.h,
        fog: { mode: "fog", ops: [] } });
      var cols = 4, rows = 3, rooms = [];
      var cellW = scene.w / cols, cellH = scene.h / rows;
      var cells = shuffle(frng, [0,1,2,3,4,5,6,7,8,9,10,11])
        .slice(0, ri(frng, 8, 10)).sort(function (a, b) { return a - b; });
      cells.forEach(function (cell, ri2) {
        var gx = cell % cols, gy = Math.floor(cell / cols);
        var rw = Math.round(cellW * (0.58 + frng() * 0.26));
        var rh = Math.round(cellH * (0.58 + frng() * 0.26));
        var rx = Math.round(cellW * gx + (cellW - rw) / 2);
        var ry2 = Math.round(cellH * gy + (cellH - rh) / 2);
        var purpose = purposes[(ri2 + fi * 3) % purposes.length];
        var room = { id: fid + "-stanza" + ri2, floorId: fid, kind: "stanza",
          x: rx, y: ry2, w: rw, h: rh, mat: "pietra", col: "#8a7a63",
          room: { name: purpose.charAt(0).toUpperCase() + purpose.slice(1),
                  purpose: purpose } };
        rooms.push(room); scene.elements.push(room);
        (FURNITURE[purpose] || ["cassa", "torcia"]).slice(0, 3)
          .forEach(function (kind, k) {
            scene.elements.push({ id: fid + "-arredo" + ri2 + "-" + k,
              floorId: fid, kind: "oggetto", objKind: kind,
              x: Math.round(rx + rw * (0.25 + 0.25 * k)),
              y: Math.round(ry2 + rh * (0.3 + 0.2 * ((k + ri2) % 3))), size: 46 });
          });
        if (frng() < 0.3)
          scene.elements.push({ id: fid + "-trappola" + ri2, floorId: fid,
            kind: "oggetto", objKind: "trappola", secret: true,
            x: Math.round(rx + rw / 2), y: Math.round(ry2 + rh / 2), size: 50 });
      });
      /* corridoi a catena + porte sui perimetri delle stanze collegate */
      var doorAt = function (room, other, tag) {
        var cxr = room.x + room.w / 2, cyr = room.y + room.h / 2;
        var dx = (other.x + other.w / 2) - cxr, dy = (other.y + other.h / 2) - cyr;
        var px, py, dir;
        if (Math.abs(dx) / room.w > Math.abs(dy) / room.h) {
          px = dx > 0 ? room.x + room.w : room.x;
          py = clamp(cyr + dy * 0.25, room.y + 30, room.y + room.h - 30);
          dir = "v";
        } else {
          px = clamp(cxr + dx * 0.25, room.x + 30, room.x + room.w - 30);
          py = dy > 0 ? room.y + room.h : room.y;
          dir = "h";
        }
        var secret = frng() < 0.1;
        scene.elements.push({ id: fid + "-porta" + tag, floorId: fid,
          kind: "porta", x: Math.round(px), y: Math.round(py), dir: dir,
          size: 50, open: false, secret: secret || undefined,
          portal: { kind: secret ? "segreta" : "porta", toFloorId: fid,
            x: Math.round(px), y: Math.round(py), open: false,
            secret: secret || undefined } });
      };
      for (var r2 = 1; r2 < rooms.length; r2++) {
        var a = rooms[r2 - 1], b = rooms[r2];
        scene.elements.push({ id: fid + "-corridoio" + r2, floorId: fid,
          kind: "corridoio", width: 48, mat: "pietra", col: "#6e5f4c",
          points: [[Math.round(a.x + a.w / 2), Math.round(a.y + a.h / 2)],
                   [Math.round(b.x + b.w / 2), Math.round(a.y + a.h / 2)],
                   [Math.round(b.x + b.w / 2), Math.round(b.y + b.h / 2)]] });
        doorAt(a, b, r2 + "a"); doorAt(b, a, r2 + "b");
      }
      var first = rooms[0], last = rooms[rooms.length - 1];
      stairPos.push({ up: { x: Math.round(first.x + 56), y: Math.round(first.y + 56) },
                      down: { x: Math.round(last.x + last.w - 56),
                              y: Math.round(last.y + last.h - 56) } });
      scene.elements.push({ id: fid + "-etichetta", floorId: fid,
        kind: "etichetta", x: Math.round(last.x + last.w / 2),
        y: Math.round(last.y + 34), secret: true,
        text: fi === floorsN - 1 ? "Tesoro del dungeon" : "Scala in giù" });
    }
    /* scale: superficie -> piano 1 -> ... bidirezionali */
    var addStairs = function (fromFloor, fromPos, toFloor, toPos, tag, label) {
      scene.elements.push({ id: "scala-" + tag, floorId: fromFloor,
        kind: "portale", x: fromPos.x, y: fromPos.y, dir: "h", size: 60,
        open: true, label: label,
        portal: { kind: "scala", toFloorId: toFloor, x: toPos.x, y: toPos.y,
          open: true, label: label } });
      scene.elements.push({ id: "scala-obj-" + tag, floorId: fromFloor,
        kind: "oggetto", objKind: "scala", x: fromPos.x, y: fromPos.y, size: 60 });
    };
    addStairs(EXTERIOR_ID, { x: Math.round(scene.w / 2), y: Math.round(scene.h / 2) },
      "dungeon-f1", stairPos[0].up, "ingresso-giu", "Scendi nel dungeon");
    addStairs("dungeon-f1", stairPos[0].up, EXTERIOR_ID,
      { x: Math.round(scene.w / 2), y: ruin.y + ruin.h + 70 },
      "ingresso-su", "Risali in superficie");
    for (var si = 0; si < floorsN - 1; si++) {
      addStairs("dungeon-f" + (si + 1), stairPos[si].down,
        "dungeon-f" + (si + 2), stairPos[si + 1].up,
        "giu-" + (si + 1), "Scendi al Piano " + (si + 2));
      addStairs("dungeon-f" + (si + 2), stairPos[si + 1].up,
        "dungeon-f" + (si + 1), stairPos[si].down,
        "su-" + (si + 2), "Sali al Piano " + (si + 1));
    }
    return scene;
  }

  function buildSingleStructure(kind, seed, sizeKey, opts) {
    var wh = PRESET_SIZES[sizeKey] || PRESET_SIZES.media;
    var rng = rngFrom("preset|" + kind + "|" + seed + "|" + sizeKey);
    var scene = emptyScene(kind, seed, "", wh[0], wh[1], "terra");
    var dims = { casa: [420, 340], taverna: [560, 420], tempio: [560, 440],
      torre: [300, 300], bottega: [460, 360], rovina: [520, 400],
      fortezza: [760, 560] }[kind];
    var st = addStructureTo(scene, kind, { id: "ed0",
      seed: seed + "-" + kind, x: Math.round((wh[0] - dims[0]) / 2),
      y: Math.round((wh[1] - dims[1]) / 2 - 30), w: dims[0], h: dims[1],
      floors: opts.floors || (kind === "torre" ? 4 : kind === "fortezza" ? 2 : 2) });
    scene.name = st.name;
    scene.entrance = { floorId: EXTERIOR_ID,
      x: Math.round(wh[0] / 2), y: st.y + st.h + 80 };
    scene.elements.push({ id: "sentiero", floorId: EXTERIOR_ID, kind: "strada",
      width: 48, col: "#b89a6a",
      points: [[Math.round(wh[0] / 2), wh[1]], [Math.round(wh[0] / 2), st.y + st.h]] });
    scatterNature(scene, rng, 40,
      { avoid: [{ x: st.x, y: st.y, w: st.w, h: st.h }] });
    /* singolo edificio: interno subito materializzato, pronto da giocare */
    return materializeStructure(scene, st.id);
  }

  /* buildPreset(kind, {seed, size, floors, count}) ->
     {name, scene, entrance, summary:{structures,floors,elements}} */
  function buildPreset(kind, opts) {
    opts = opts || {};
    if (PRESET_KINDS.indexOf(kind) < 0) kind = "dungeon";
    var seed = str(opts.seed == null ? kind : opts.seed, 80);
    var sizeKey = PRESET_SIZES[opts.size] ? opts.size : "media";
    var scene;
    if (kind === "citta" || kind === "villaggio" || kind === "porto")
      scene = buildSettlement(kind, seed, sizeKey, opts);
    else if (kind === "isola") scene = buildIsland(seed, sizeKey, opts);
    else if (kind === "natura" || kind === "accampamento")
      scene = buildNature(kind, seed, sizeKey, opts);
    else if (kind === "dungeon") scene = buildDungeon(seed, sizeKey, opts);
    else scene = buildSingleStructure(kind, seed, sizeKey, opts);
    scene = sanitizeScene(scene) || scene;
    return { name: scene.name, scene: scene, entrance: clone(scene.entrance),
      summary: { structures: scene.structures.length,
                 floors: scene.floors.length,
                 elements: scene.elements.length,
                 lazyStructures: scene.structures.filter(function (s) {
                   return s.lazy && !s.lazy.materialized; }).length } };
  }

  /* ---------------- generatori: PNG abitanti ---------------- */
  var FIRST_NAMES = ["Aldo", "Berta", "Ciro", "Dora", "Elio", "Frida",
    "Gino", "Hana", "Ivo", "Lina", "Marco", "Nora", "Orazio", "Pina",
    "Reno", "Sara", "Tomaso", "Ugo", "Vera", "Zeno", "Alma", "Bruno",
    "Celia", "Dante", "Elena", "Fabio", "Greta", "Irene", "Luca", "Marta"];
  var LAST_NAMES = ["del Ponte", "Braci", "Ventolesto", "del Pozzo",
    "Martello", "delle Rose", "Fiumelento", "del Mercato", "Sassolungo",
    "della Torre", "Campoverde", "del Faro", "Nottechiara", "del Forno"];
  var NPC_ROLES = {
    casa: ["proprietario", "coniuge", "figlio adolescente", "nonna", "ospite"],
    taverna: ["oste", "cameriera", "cuoco", "musicista", "avventore abituale",
              "stalliere"],
    tempio: ["sacerdote", "accolito", "custode", "pellegrino", "guaritore"],
    torre: ["mago residente", "apprendista", "guardiano", "corvo parlante"],
    bottega: ["bottegaio", "apprendista", "cliente abituale", "garzone"],
    rovina: ["eremita", "tombarolo", "spirito inquieto"],
    fortezza: ["comandante", "guardia", "cuoco di guarnigione", "scudiero",
               "prigioniero"]
  };
  var NPC_SECRETS = ["nasconde un debito con la gilda",
    "ha visto qualcosa la notte dell'incendio e non lo racconta",
    "custodisce una chiave senza sapere cosa apre",
    "è in fuga da un matrimonio combinato",
    "vende informazioni a entrambe le fazioni",
    "ha un gemello che nessuno deve incontrare",
    "conosce un passaggio segreto e lo usa di nascosto",
    "sta risparmiando per lasciare il paese per sempre"];
  function randomName(rng) {
    return pick(rng, FIRST_NAMES) + " " + pick(rng, LAST_NAMES);
  }
  function generateInhabitants(type, seed, count) {
    var rng = rngFrom("abitanti|" + type + "|" + seed);
    var roles = NPC_ROLES[type] || NPC_ROLES.casa;
    var n = count == null ? ri(rng, 1, Math.min(4, roles.length))
      : clamp(int(count, 0), 0, CAPS.inhabitantsPerStructure);
    var used = {}, out = [];
    for (var i = 0; i < n; i++) {
      var name = randomName(rng), guard = 0;
      while (used[name] && guard++ < 8) name = randomName(rng);
      used[name] = 1;
      var npc = { name: name, role: roles[i % roles.length],
        attitude: pick(rng, ["amichevole", "amichevole", "neutrale", "neutrale", "ostile"]) };
      if (rng() < 0.45) npc.secret = pick(rng, NPC_SECRETS);
      out.push(npc);
    }
    return out;
  }
  /* PNG completi (forma sanitizeNpc) legati a una struttura */
  function generateNpcsForStructure(structure, seed) {
    var rng = rngFrom("png|" + structure.id + "|" + (seed || structure.seed));
    return (structure.inhabitants || []).map(function (p, i) {
      return { id: structure.id + "-npc" + i, name: p.name,
        role: p.role + " · " + structure.name, attitude: p.attitude,
        look: pick(rng, ["sguardo sveglio e mani sempre occupate",
          "cicatrice sottile sulla guancia", "ride prima di rispondere",
          "profuma di erbe e fumo di legna", "osserva le uscite, sempre"]),
        want: pick(rng, ["tenere al sicuro chi ama", "farsi un nome in paese",
          "pagare un vecchio debito", "vedere il mare almeno una volta",
          "che le cose tornino com'erano"]),
        tell: pick(rng, ["si tocca l'orecchio quando mente",
          "tamburella le dita sul tavolo", "evita lo sguardo sui soldi"]),
        leva: pick(rng, ["una promessa mantenuta", "notizie di un parente lontano",
          "un favore senza domande"]),
        secret: p.secret || "", phrases: "", notes: "Abitante di " + structure.name + ".",
        color: pick(rng, ["#38618c", "#4d7c3a", "#a03a5c", "#c14e12", "#7a4a8c"]),
        ac: null, hpMax: null, initMod: 0,
        attack: { name: "", bonus: 0, damage: "" },
        structureId: structure.id };
    });
  }

  /* ---------------- generatori: personaggio e party ----------------
     Tabelle classe/specie/background: stesse liste SRD di
     srd-identity.js; equipaggiamento iniziale: hero-wizard.js. */
  var CLASS_DATA = {
    barbaro: { name: "Barbaro", hit: 12, saves: ["FOR", "COS"], role: "tank",
      primary: ["FOR", "COS", "DES", "SAG", "CAR", "INT"], gold: 15,
      gear: ["Ascia bipenne", "Due asce da lancio", "Zaino da esploratore", "Giavellotti ×4"],
      attack: { name: "Ascia bipenne", damage: "1d12" } },
    bardo: { name: "Bardo", hit: 8, saves: ["DES", "CAR"], role: "supporto",
      primary: ["CAR", "DES", "COS", "SAG", "INT", "FOR"], gold: 15,
      gear: ["Stocco", "Liuto", "Armatura di cuoio", "Pugnale"],
      attack: { name: "Stocco", damage: "1d8" } },
    chierico: { name: "Chierico", hit: 8, saves: ["SAG", "CAR"], role: "guaritore",
      primary: ["SAG", "COS", "FOR", "CAR", "DES", "INT"], gold: 15,
      gear: ["Mazza", "Scudo", "Cotta di maglia", "Simbolo sacro"],
      attack: { name: "Mazza", damage: "1d6" } },
    druido: { name: "Druido", hit: 8, saves: ["INT", "SAG"], role: "controllo",
      primary: ["SAG", "COS", "DES", "INT", "CAR", "FOR"], gold: 15,
      gear: ["Scimitarra", "Armatura di cuoio", "Focus druidico", "Zaino da esploratore"],
      attack: { name: "Scimitarra", damage: "1d6" } },
    guerriero: { name: "Guerriero", hit: 10, saves: ["FOR", "COS"], role: "tank",
      primary: ["FOR", "COS", "DES", "SAG", "CAR", "INT"], gold: 15,
      gear: ["Spada lunga", "Scudo", "Cotta di maglia", "Balestra leggera"],
      attack: { name: "Spada lunga", damage: "1d8" } },
    ladro: { name: "Ladro", hit: 8, saves: ["DES", "INT"], role: "danni",
      primary: ["DES", "INT", "COS", "CAR", "SAG", "FOR"], gold: 15,
      gear: ["Stocco", "Arco corto", "Armatura di cuoio", "Arnesi da scasso"],
      attack: { name: "Stocco", damage: "1d8" } },
    mago: { name: "Mago", hit: 6, saves: ["INT", "SAG"], role: "controllo",
      primary: ["INT", "COS", "DES", "SAG", "CAR", "FOR"], gold: 15,
      gear: ["Bastone", "Libro degli incantesimi", "Focus arcano", "Zaino da studioso"],
      attack: { name: "Bastone", damage: "1d6" } },
    monaco: { name: "Monaco", hit: 8, saves: ["FOR", "DES"], role: "danni",
      primary: ["DES", "SAG", "COS", "FOR", "CAR", "INT"], gold: 15,
      gear: ["Spada corta", "Dardi ×10", "Zaino da esploratore"],
      attack: { name: "Colpo senz'armi", damage: "1d6" } },
    paladino: { name: "Paladino", hit: 10, saves: ["SAG", "CAR"], role: "tank",
      primary: ["FOR", "CAR", "COS", "SAG", "DES", "INT"], gold: 15,
      gear: ["Spada lunga", "Scudo", "Cotta di maglia", "Simbolo sacro"],
      attack: { name: "Spada lunga", damage: "1d8" } },
    ranger: { name: "Ranger", hit: 10, saves: ["FOR", "DES"], role: "danni",
      primary: ["DES", "SAG", "COS", "FOR", "CAR", "INT"], gold: 15,
      gear: ["Arco lungo", "Due spade corte", "Armatura di cuoio borchiato", "Zaino da esploratore"],
      attack: { name: "Arco lungo", damage: "1d8" } },
    stregone: { name: "Stregone", hit: 6, saves: ["COS", "CAR"], role: "danni",
      primary: ["CAR", "COS", "DES", "SAG", "INT", "FOR"], gold: 15,
      gear: ["Balestra leggera", "Focus arcano", "Zaino da esploratore", "Pugnale"],
      attack: { name: "Pugnale", damage: "1d4" } },
    warlock: { name: "Warlock", hit: 8, saves: ["SAG", "CAR"], role: "controllo",
      primary: ["CAR", "COS", "DES", "SAG", "INT", "FOR"], gold: 15,
      gear: ["Balestra leggera", "Focus arcano", "Armatura di cuoio", "Pugnale"],
      attack: { name: "Pugnale", damage: "1d4" } }
  };
  var SPECIES = [["aasimar", "Aasimar", 9], ["dragonide", "Dragonide", 9],
    ["elfo", "Elfo", 9], ["gnomo", "Gnomo", 7.5], ["goliath", "Goliath", 10.5],
    ["halfling", "Halfling", 7.5], ["nano", "Nano", 7.5], ["orco", "Orco", 9],
    ["tiefling", "Tiefling", 9], ["umano", "Umano", 9]];
  var BACKGROUNDS = ["Accolito", "Artigiano", "Ciarlatano", "Contadino",
    "Criminale", "Eremita", "Guida", "Intrattenitore", "Marinaio", "Mercante",
    "Nobile", "Saggio", "Scriba", "Soldato", "Viandante"];
  var APPEARANCES = ["capelli raccolti in una treccia con un filo rosso",
    "occhi di due colori diversi", "una cicatrice a forma di falce sul mento",
    "sempre un fiore secco all'occhiello", "mani callose e unghie curatissime",
    "un tatuaggio di costellazioni sull'avambraccio",
    "ride con gli occhi prima che con la bocca",
    "porta gli stivali sempre lucidissimi, anche nel fango"];
  var TRAITS = ["colleziona tappi di bottiglia di ogni taverna",
    "parla agli animali come fossero colleghi",
    "non lascia mai un pasto a metà, per principio",
    "annota tutto su un taccuino impermeabile",
    "sfida chiunque a braccio di ferro, poi offre da bere",
    "canticchia quando è nervoso", "dorme con la schiena al muro",
    "regala sempre la prima moneta guadagnata in un posto nuovo"];
  var HERO_SECRETS = ["è l'erede scomparso di una casa minore",
    "ha disertato e qualcuno lo cerca", "deve una fortuna alla gilda dei ladri",
    "ha giurato di non uccidere più, e lo nasconde al gruppo",
    "porta addosso una lettera mai consegnata",
    "il suo mentore è diventato ciò che combatteva"];
  var HERO_FIRST = ["Lyra", "Kael", "Mira", "Dain", "Sylas", "Bryn", "Orin",
    "Tessa", "Rurik", "Elowen", "Finn", "Isolde", "Corin", "Nym", "Alder",
    "Vesna", "Haldor", "Perrin", "Sable", "Torin"];
  var HERO_EPITHET = ["Ventolesto", "Braciere", "del Guado", "Martellofino",
    "Occhiluna", "delle Nebbie", "Sassovivo", "del Faro", "Nottechiara",
    "Campolungo"];

  function statMod(v) { return Math.floor((v - 10) / 2); }
  function profBonus(level) { return 2 + Math.floor((clamp(level, 1, 20) - 1) / 4); }

  /* Personaggio casuale con lucchetti per campo. locks: {name, speciesId,
     classId, background, level, stats:{FOR..} (parziale ok), equipment:[nomi],
     appearance, trait, secret}. Rigenera = nuovo seme, lucchetti fermi.
     Ritorna {character (forma sanitizeCharacter), extras:{appearance,
     trait, secret, role}, seed}. Il segreto NON finisce nella scheda:
     sta in extras, il DM decide dove annotarlo. */
  function randomCharacter(opts) {
    opts = opts || {};
    var locks = opts.locks || {};
    var seed = str(opts.seed == null ? "eroe" : opts.seed, 80);
    var rng = rngFrom("personaggio|" + seed);
    var classIds = Object.keys(CLASS_DATA);
    var classId = CLASS_DATA[locks.classId] ? locks.classId : pick(rng, classIds);
    var cl = CLASS_DATA[classId];
    var speciesRow = SPECIES.filter(function (s) { return s[0] === locks.speciesId; })[0]
      || pick(rng, SPECIES);
    var level = clamp(int(locks.level != null ? locks.level : opts.level, 1), 1, 20);
    var name = locks.name ? str(locks.name, 60)
      : pick(rng, HERO_FIRST) + " " + pick(rng, HERO_EPITHET);
    var background = BACKGROUNDS.indexOf(locks.background) >= 0
      ? locks.background : pick(rng, BACKGROUNDS);
    var scores;
    if (opts.method === "roll") {
      scores = [0, 0, 0, 0, 0, 0].map(function () {
        var d = [0, 0, 0, 0].map(function () { return ri(rng, 1, 6); })
          .sort(function (a, b) { return b - a; });
        return d[0] + d[1] + d[2];
      }).sort(function (a, b) { return b - a; });
    } else scores = [15, 14, 13, 12, 10, 8];
    var stats = {};
    cl.primary.forEach(function (k, i) { stats[k] = scores[i]; });
    if (locks.stats && typeof locks.stats === "object")
      ["FOR", "DES", "COS", "INT", "SAG", "CAR"].forEach(function (k) {
        if (isFinite(locks.stats[k])) stats[k] = clamp(int(locks.stats[k], 10), 1, 30);
      });
    var conMod = statMod(stats.COS);
    var hpMax = Math.max(1, cl.hit + conMod +
      (level - 1) * Math.max(1, Math.floor(cl.hit / 2) + 1 + conMod));
    var equipment = Array.isArray(locks.equipment) && locks.equipment.length
      ? locks.equipment.map(function (g) { return str(g, 80); }).slice(0, 100)
      : cl.gear.slice();
    var appearance = locks.appearance ? str(locks.appearance, 200) : pick(rng, APPEARANCES);
    var trait = locks.trait ? str(locks.trait, 200) : pick(rng, TRAITS);
    var secret = locks.secret ? str(locks.secret, 300) : pick(rng, HERO_SECRETS);
    var character = {
      id: "pg-" + hashSeed(seed + "|" + name).toString(36),
      name: name,
      cls: cl.name + " " + speciesRow[1].toLowerCase(),
      classId: classId, speciesId: speciesRow[0], subclass: "",
      background: background, feat: "",
      spellAbility: { bardo: "CAR", chierico: "SAG", druido: "SAG",
        mago: "INT", paladino: "CAR", ranger: "SAG", stregone: "CAR",
        warlock: "CAR" }[classId] || "",
      gold: cl.gold,
      inventory: equipment.map(function (g) {
        return { name: g, qty: 1, note: "Equipaggiamento iniziale" };
      }),
      spells: [], spellSlots: [0,0,0,0,0,0,0,0,0].map(function () {
        return { max: 0, used: 0 };
      }),
      level: level, color: pick(rng, ["#38618c", "#4d7c3a", "#a03a5c",
        "#c14e12", "#7a4a8c", "#2f7d74", "#b3352b"]),
      portrait: "", hp: hpMax, hpMax: hpMax, xp: 0,
      ac: 10 + statMod(stats.DES), speed: speciesRow[2],
      stats: stats,
      saveProf: { FOR: cl.saves.indexOf("FOR") >= 0,
        DES: cl.saves.indexOf("DES") >= 0, COS: cl.saves.indexOf("COS") >= 0,
        INT: cl.saves.indexOf("INT") >= 0, SAG: cl.saves.indexOf("SAG") >= 0,
        CAR: cl.saves.indexOf("CAR") >= 0 },
      skillProf: {},
      attack: { name: cl.attack.name,
        bonus: profBonus(level) + statMod(stats[cl.primary[0]]),
        damage: cl.attack.damage },
      notes: "Aspetto: " + appearance + ".\nTratto: " + trait + ".",
      conditions: [], visible: true, conc: "",
      token: { x: 800, y: 560, rot: 0, scalePct: 100,
        loc: { mapId: null, floorId: EXTERIOR_ID, x: 800, y: 560,
               rot: 0, scalePct: 100 } }
    };
    return { character: character, seed: seed,
      extras: { appearance: appearance, trait: trait, secret: secret,
                role: cl.role } };
  }

  /* Party bilanciato: ruoli coperti in ordine tank/guaritore/danni/
     controllo/supporto, nomi e specie distinti dove possibile. */
  function randomParty(opts) {
    opts = opts || {};
    var seed = str(opts.seed == null ? "party" : opts.seed, 80);
    var size = clamp(int(opts.size, 4), 1, 8);
    var level = clamp(int(opts.level, 1), 1, 20);
    var rng = rngFrom("party|" + seed);
    var roleOrder = ["tank", "guaritore", "danni", "controllo", "supporto",
                     "danni", "tank", "controllo"];
    var byRole = {};
    Object.keys(CLASS_DATA).forEach(function (id) {
      var r = CLASS_DATA[id].role;
      (byRole[r] = byRole[r] || []).push(id);
    });
    var usedNames = {}, usedSpecies = {}, members = [];
    for (var i = 0; i < size; i++) {
      var role = roleOrder[i];
      var classId = pick(rng, byRole[role]);
      var member = randomCharacter({ seed: seed + "-m" + i, level: level,
        method: opts.method, locks: { classId: classId } });
      var guard = 0;
      while ((usedNames[member.character.name] ||
              usedSpecies[member.character.speciesId]) && guard++ < 6) {
        member = randomCharacter({ seed: seed + "-m" + i + "r" + guard,
          level: level, method: opts.method, locks: { classId: classId } });
      }
      usedNames[member.character.name] = 1;
      usedSpecies[member.character.speciesId] = 1;
      members.push(member);
    }
    return { seed: seed, level: level, members: members,
      roles: members.map(function (m) { return m.extras.role; }) };
  }

  /* ---------------- generatori: negozio / incontro / bottino ---------------- */
  var SHOP_CATALOG = {
    fabbro: [["Chiodi da scalata (10)", 1], ["Catena (3 m)", 5],
      ["Piede di porco", 2], ["Ferri di cavallo", 1], ["Grimaldelli di scorta", 8],
      ["Martello da guerra", 15], ["Scudo di ferro", 10]],
    alchimista: [["Pozione di guarigione", 50], ["Antitossina", 50],
      ["Fuoco dell'alchimista", 50], ["Acido (fiala)", 25],
      ["Erbe essiccate rare", 12], ["Inchiostro simpatico", 20]],
    emporio: [["Razioni (1 giorno)", 1], ["Torce (5)", 1], ["Corda (15 m)", 1],
      ["Zaino", 2], ["Borraccia", 1], ["Coperta pesante", 2],
      ["Lanterna schermata", 5], ["Olio per lanterna", 1]],
    armi: [["Spada lunga", 15], ["Arco lungo", 50], ["Balestra leggera", 25],
      ["Pugnale", 2], ["Ascia da battaglia", 10], ["Frecce (20)", 1],
      ["Stocco", 25]],
    armature: [["Armatura di cuoio", 10], ["Cuoio borchiato", 45],
      ["Cotta di maglia", 75], ["Scudo", 10], ["Elmo di ferro", 8],
      ["Guanti rinforzati", 4]],
    libri: [["Mappa della regione", 15], ["Diario rilegato", 5],
      ["Trattato di erboristeria", 30], ["Atlante delle stelle", 40],
      ["Pergamena bianca (5)", 5], ["Calamaio e penne", 3]],
    erborista: [["Erbe curative", 8], ["Cataplasma", 5], ["Tisana del sonno", 3],
      ["Radice amara", 2], ["Olio di lavanda", 4], ["Semi rari", 10]],
    gioielliere: [["Anello d'argento", 25], ["Collana di perle", 100],
      ["Gemma grezza", 50], ["Spilla smaltata", 18], ["Orecchini d'oro", 40]]
  };
  function generateShop(opts) {
    opts = opts || {};
    var type = SHOP_CATALOG[opts.type] ? opts.type : "emporio";
    var seed = str(opts.seed == null ? type : opts.seed, 80);
    var rng = rngFrom("negozio|" + type + "|" + seed);
    var markup = 0.85 + rng() * 0.5;
    var items = shuffle(rng, SHOP_CATALOG[type])
      .slice(0, clamp(int(opts.count, 6), 1, 20))
      .map(function (row) {
        return { name: row[0],
          price: Math.max(1, Math.round(row[1] * markup)),
          qty: ri(rng, 1, 6), note: type };
      });
    return { type: type, seed: seed, markup: Math.round(markup * 100) / 100,
             items: items };
  }

  var ENCOUNTER_MONSTERS = [
    ["Cultista", "1/8", 25], ["Bandito", "1/8", 25], ["Goblin", "1/4", 50],
    ["Scheletro", "1/4", 50], ["Zombie", "1/4", 50], ["Lupo", "1/4", 50],
    ["Orco", "1/2", 100], ["Ragno gigante", "1", 200],
    ["Cavaliere", "3", 700], ["Strega", "3", 700], ["Capo orco", "4", 1100],
    ["Giovane drago", "6", 2300]
  ];
  function generateEncounter(opts) {
    opts = opts || {};
    var seed = str(opts.seed == null ? "incontro" : opts.seed, 80);
    var partyLevel = clamp(int(opts.partyLevel, 3), 1, 20);
    var partySize = clamp(int(opts.partySize, 4), 1, 8);
    var difficulty = ["facile", "medio", "difficile", "mortale"]
      .indexOf(opts.difficulty) >= 0 ? opts.difficulty : "medio";
    var mult = { facile: 0.5, medio: 1, difficile: 1.6, mortale: 2.4 }[difficulty];
    var budget = Math.round(partySize * 60 * Math.pow(partyLevel, 1.45) * mult);
    var rng = rngFrom("incontro|" + seed + "|" + partyLevel + "|" + difficulty);
    var pool = ENCOUNTER_MONSTERS.filter(function (m) {
      return m[2] <= budget * 0.9;
    });
    if (!pool.length) pool = [ENCOUNTER_MONSTERS[0]];
    var groups = {}, total = 0, guard = 0;
    while (total < budget * 0.75 && guard++ < 24) {
      var m = pick(rng, pool);
      if (total + m[2] > budget * 1.15 && total > 0) continue;
      groups[m[0]] = groups[m[0]] || { name: m[0], cr: m[1], xpEach: m[2], count: 0 };
      groups[m[0]].count++;
      total += m[2];
    }
    return { seed: seed, environment: str(opts.environment || "dungeon", 40),
      partyLevel: partyLevel, partySize: partySize, difficulty: difficulty,
      budgetXp: budget, totalXp: total,
      monsters: Object.keys(groups).map(function (k) { return groups[k]; }) };
  }
  function generateLoot(opts) {
    opts = opts || {};
    var tier = clamp(int(opts.tier, 1), 1, 4);
    var seed = str(opts.seed == null ? "bottino" : opts.seed, 80);
    var rng = rngFrom("bottino|" + tier + "|" + seed);
    var coinBase = [0, 40, 300, 1500, 6000][tier];
    var gems = ["quarzo fumé", "ametista", "perla", "rubino grezzo",
      "smeraldo", "zaffiro", "opale nero"];
    var curios = ["chiave di bronzo senza serratura nota",
      "mappa parziale su pelle", "anello con sigillo sconosciuto",
      "fiala che brilla al buio", "moneta di un regno caduto",
      "lettera sigillata mai aperta"];
    var items = [];
    var nGems = ri(rng, 0, tier + 1);
    for (var i = 0; i < nGems; i++)
      items.push({ name: "Gemma: " + pick(rng, gems),
        price: [0, 10, 50, 250, 1000][tier], qty: 1, note: "bottino" });
    if (rng() < 0.7)
      items.push({ name: pick(rng, curios), price: 0, qty: 1, note: "curiosità" });
    if (rng() < 0.35 + tier * 0.12)
      items.push({ name: "Pozione di guarigione", price: 50, qty: ri(rng, 1, 3),
        note: "bottino" });
    return { seed: seed, tier: tier,
      gold: Math.round(coinBase * (0.5 + rng())),
      items: items };
  }
  /* Seme successivo per «rigenera» mantenendo i lucchetti */
  function rerollSeed(seed) {
    var m = String(seed == null ? "" : seed).match(/^(.*?)(\d+)$/);
    return m ? m[1] + (parseInt(m[2], 10) + 1)
             : String(seed || "seme") + "-2";
  }

  /* ---------------- editor facile: timbri e ispettore (puri) ----------------
     Un timbro = una transazione: applyStamp ritorna la nuova scena e
     l'inversa (scena precedente) per un annulla in un solo gesto. */
  var STAMP_TYPES = STRUCTURE_TYPES.concat(["stanza", "accampamento"]);
  function applyStamp(scene, stamp, opts) {
    opts = opts || {};
    var before = clone(scene);
    var next = clone(scene);
    var x = int(opts.x, Math.round(scene.w / 2 - 150));
    var y = int(opts.y, Math.round(scene.h / 2 - 110));
    var w = clamp(int(opts.w, 300), 80, 2000);
    var h = clamp(int(opts.h, 240), 80, 2000);
    var seed = str(opts.seed == null
      ? stamp + "-" + x + "-" + y + "-" + next.structures.length : opts.seed, 80);
    var result = { scene: null, structureId: null, elementIds: [],
      transaction: { label: "Timbro " + stamp, undoScene: before } };
    if (STRUCTURE_TYPES.indexOf(stamp) >= 0) {
      var id = okId(opts.id) || ("st-" + hashSeed(seed + "|" + stamp).toString(36) +
        "-" + next.structures.length);
      var st = addStructureTo(next, stamp, { id: id, seed: seed,
        x: x, y: y, w: w, h: h, floors: opts.floors, name: opts.name,
        inhabitants: opts.inhabitants });
      result.structureId = st.id;
      result.elementIds = next.elements.filter(function (e) {
        return e.structureId === st.id;
      }).map(function (e) { return e.id; });
      if (opts.materialize) next = materializeStructure(next, st.id);
    } else if (stamp === "stanza") {
      var fid = floorById(next, opts.floorId) ? opts.floorId : EXTERIOR_ID;
      var rid = "stanza-" + hashSeed(seed).toString(36) + "-" + next.elements.length;
      next.elements.push({ id: rid, floorId: fid, kind: "stanza",
        x: x, y: y, w: w, h: h, mat: "pietra",
        room: { name: str(opts.name || "Nuova stanza", 60), purpose: "stanza" } });
      next.elements.push({ id: rid + "-muro", floorId: fid, kind: "muro",
        width: 12, mat: "pietra",
        points: [[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]] });
      next.elements.push({ id: rid + "-porta", floorId: fid, kind: "porta",
        x: x + Math.round(w / 2), y: y + h, dir: "h", size: 50, open: false,
        portal: { kind: "porta", toFloorId: fid,
          x: x + Math.round(w / 2), y: y + h, open: false } });
      result.elementIds = [rid, rid + "-muro", rid + "-porta"];
    } else if (stamp === "accampamento") {
      var cid = "campo-" + hashSeed(seed).toString(36) + "-" + next.elements.length;
      next.elements.push({ id: cid + "-palizzata", floorId: EXTERIOR_ID,
        kind: "muro", width: 14, mat: "legno",
        points: [[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]] });
      next.elements.push({ id: cid + "-cancello", floorId: EXTERIOR_ID,
        kind: "portale", x: x + Math.round(w / 2), y: y + h, dir: "h",
        size: 70, open: false, label: "Cancello",
        portal: { kind: "cancello", toFloorId: EXTERIOR_ID,
          x: x + Math.round(w / 2), y: y + h - 50, open: false } });
      next.elements.push({ id: cid + "-fuoco", floorId: EXTERIOR_ID,
        kind: "oggetto", objKind: "fuoco",
        x: x + Math.round(w / 2), y: y + Math.round(h / 2), size: 64 });
      result.elementIds = [cid + "-palizzata", cid + "-cancello", cid + "-fuoco"];
    } else {
      return { scene: before, structureId: null, elementIds: [],
        transaction: { label: "Timbro sconosciuto", undoScene: before },
        error: "Timbro sconosciuto: " + stamp };
    }
    result.scene = sanitizeScene(next) || next;
    return result;
  }
  function inspectElement(scene, elementId) {
    var el = elementById(scene, elementId);
    if (!el) return null;
    var floor = floorById(scene, el.floorId);
    var st = el.structureId ? structureById(scene, el.structureId) : null;
    return { element: clone(el),
      floorName: floor ? floor.name : el.floorId,
      structureName: st ? st.name : null,
      isPortal: !!el.portal,
      portalTarget: el.portal ? (el.portal.toFloorId || el.portal.toMapId || null) : null,
      issues: validateScene(scene).filter(function (i) {
        return i.elementId === elementId;
      }) };
  }
  function inspectStructure(scene, structureId) {
    var st = structureById(scene, structureId);
    if (!st) return null;
    return { structure: clone(st), roof: roofFor(st),
      materialized: !(st.lazy && !st.lazy.materialized),
      floors: st.floorIds.map(function (fid) {
        var f = floorById(scene, fid);
        return f ? { id: f.id, name: f.name, level: f.level,
          rooms: roomsOfFloor(scene, fid).map(function (r) { return r.room.name; }) }
          : { id: fid, name: "(interno da generare)", level: null, rooms: [] };
      }),
      inhabitants: clone(st.inhabitants || []),
      shop: st.shopType ? generateShop({ type: st.shopType, seed: st.seed }) : null };
  }
  /* Modifica validata di un elemento (ispettore): puro, ritorna scena */
  function updateElement(scene, elementId, patch) {
    var next = clone(scene);
    var el = elementById(next, elementId);
    if (!el || !patch || typeof patch !== "object") return scene;
    ["x", "y", "w", "h", "size", "rot", "lvl"].forEach(function (k) {
      if (isFinite(patch[k])) el[k] = +patch[k];
    });
    if (patch.label != null) el.label = str(patch.label, 60);
    if (patch.text != null && el.kind === "etichetta") el.text = str(patch.text, 48);
    if (patch.col && okCol(patch.col)) el.col = okCol(patch.col);
    if (MATERIALS.indexOf(patch.mat) >= 0) el.mat = patch.mat;
    if (typeof patch.open === "boolean") {
      el.open = patch.open;
      if (el.portal) el.portal.open = patch.open;
    }
    if (typeof patch.secret === "boolean") el.secret = patch.secret || undefined;
    if (typeof patch.hidden === "boolean") el.hidden = patch.hidden || undefined;
    if (patch.portal && el.portal) {
      if (okId(patch.portal.toFloorId)) el.portal.toFloorId = patch.portal.toFloorId;
      if (typeof patch.portal.locked === "boolean")
        el.portal.locked = patch.portal.locked || undefined;
    }
    return sanitizeScene(next) || next;
  }

  /* ---------------- API ---------------- */
  var api = {
    CAPS: CAPS, STRUCTURE_TYPES: STRUCTURE_TYPES,
    ELEMENT_KINDS: ELEMENT_KINDS, PORTAL_KINDS: PORTAL_KINDS,
    ROOF_STYLES: ROOF_STYLES, PRESET_KINDS: PRESET_KINDS,
    SHOP_TYPES: SHOP_TYPES, STAMP_TYPES: STAMP_TYPES,
    EXTERIOR_ID: EXTERIOR_ID,
    hashSeed: hashSeed, mulberry32: mulberry32, rngFrom: rngFrom,
    sanitizeScene: sanitizeScene, sanitizeElement: sanitizeElement,
    sanitizeStructure: sanitizeStructure, sanitizeFloor: sanitizeFloor,
    sanitizeFog: sanitizeFog, sanitizePortal: sanitizePortal,
    sanitizeTokenLoc: sanitizeTokenLoc, migrateTokenLoc: migrateTokenLoc,
    applyTokenLoc: applyTokenLoc,
    migrateEntryScene: migrateEntryScene,
    elementFromDrawing: elementFromDrawing,
    drawingObjectFromElement: drawingObjectFromElement,
    elementsToDrawing: elementsToDrawing,
    mergeDrawingIntoScene: mergeDrawingIntoScene,
    floorById: floorById, structureById: structureById,
    elementById: elementById, elementsOfFloor: elementsOfFloor,
    roomsOfFloor: roomsOfFloor, worldPos: worldPos,
    roofFor: roofFor, roofVisibility: roofVisibility, windowsFor: windowsFor,
    pointFogged: pointFogged, pointInShape: pointInShape,
    visibleElementsFor: visibleElementsFor,
    snapshotFloorFor: snapshotFloorFor,
    snapshotSceneForPlayer: snapshotSceneForPlayer,
    traversePortal: traversePortal, portalsOf: portalsOf,
    validateScene: validateScene,
    buildStructure: buildStructure,
    buildStructureInterior: buildStructureInterior,
    materializeStructure: materializeStructure,
    materializeAll: materializeAll,
    buildPreset: buildPreset,
    generateInhabitants: generateInhabitants,
    generateNpcsForStructure: generateNpcsForStructure,
    randomCharacter: randomCharacter, randomParty: randomParty,
    generateShop: generateShop, generateEncounter: generateEncounter,
    generateLoot: generateLoot, rerollSeed: rerollSeed,
    applyStamp: applyStamp, inspectElement: inspectElement,
    inspectStructure: inspectStructure, updateElement: updateElement,
    CLASS_DATA: CLASS_DATA, SPECIES: SPECIES, BACKGROUNDS: BACKGROUNDS
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (global && typeof global === "object") {
    global.Scene43 = api;
    /* globali di comodo per i moduli esistenti (persistenza/tavolo) */
    global.sanitizeScene43 = sanitizeScene;
    global.migrateEntryScene43 = migrateEntryScene;
  }
})(typeof window !== "undefined" ? window : globalThis);

})(_reg["scene43.js"], _reg["scene43.js"].exports, _require);
_reg["core.js"] = { exports: {} };
(function (module, exports, require) {
/* GENERATO da tools/extract.js — non modificare a mano.
   I blocchi marcati [verbatim] sono copiati carattere per carattere da
   dist/braciere.html; header/footer sono il confine del modulo. */
/* core: costanti e helper puri condivisi (nessuna dipendenza). */

/* [verbatim] clamp — index.html:11957 */
var clamp = function(v,a,b){ return Math.max(a, Math.min(b, v)); };

/* [verbatim] numOr — index.html:11960 */
var numOr = function(v, d){ var n = parseFloat(String(v).replace(",", ".")); return isFinite(n) ? n : d; };

/* [verbatim] intOr — index.html:11961 */
var intOr = function(v, d){ var n = parseInt(v, 10); return isFinite(n) ? n : d; };

/* [verbatim] uid — index.html:11962 */
var uid = function(){ return "id" + Date.now().toString(36) + Math.random().toString(36).slice(2,8); };

/* [verbatim] fmtMod — index.html:11963 */
var fmtMod = function(n){ return (n>=0?"+":"") + n; };

/* [verbatim] esc — index.html:11964 */
var esc = function(s){ return String(s==null?"":s).replace(/[&<>"']/g, function(c){ return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]; }); };

/* [verbatim] STATS — index.html:11966 */
var STATS = [
  {k:"FOR", name:"Forza"}, {k:"DES", name:"Destrezza"}, {k:"COS", name:"Costituzione"},
  {k:"INT", name:"Intelligenza"}, {k:"SAG", name:"Saggezza"}, {k:"CAR", name:"Carisma"}
];

/* [verbatim] SKILLS — index.html:11970 */
var SKILLS = [
  ["Acrobazia","DES"],["Addestrare Animali","SAG"],["Arcano","INT"],["Atletica","FOR"],
  ["Furtività","DES"],["Indagare","INT"],["Inganno","CAR"],["Intimidire","CAR"],
  ["Intrattenere","CAR"],["Intuizione","SAG"],["Medicina","SAG"],["Natura","INT"],
  ["Percezione","SAG"],["Persuasione","CAR"],["Rapidità di Mano","DES"],["Religione","INT"],
  ["Sopravvivenza","SAG"],["Storia","INT"]
];

/* [verbatim] XP_TABLE — index.html:11977 */
var XP_TABLE = [0,300,900,2700,6500,14000,23000,34000,48000,64000,85000,100000,120000,140000,165000,195000,225000,265000,305000,355000];

/* [verbatim] PALETTE — index.html:11978 */
var PALETTE = ["#c14e12","#4d7c3a","#38618c","#7a4a8c","#a03a5c","#2f7d74","#8a6a24","#5c5c8a"];

/* [verbatim] CONDITION_ICONS — index.html:11979 */
var CONDITION_ICONS = { "Accecato":"🕶", "Affascinato":"💗", "Afferrato":"✊",
  "Assordato":"🔇", "Avvelenato":"☠", "Esausto":"🥱", "Incapacitato":"💫",
  "Incosciente":"💤", "Invisibile":"👻", "Paralizzato":"⚡", "Pietrificato":"🗿",
  "Prono":"⬇", "Spaventato":"😱", "Stordito":"✦", "Trattenuto":"⛓" };

/* [verbatim] CONDITIONS — index.html:11983 */
var CONDITIONS = ["Accecato","Affascinato","Afferrato","Assordato","Avvelenato","Esausto",
  "Incapacitato","Incosciente","Invisibile","Paralizzato","Pietrificato","Prono",
  "Spaventato","Stordito","Trattenuto"];

/* [verbatim] DICE_SETS — index.html:11986 */
var DICE_SETS = [
  { id:"ossidiana", label:"Ossidiana e oro", css:"radial-gradient(circle at 32% 28%,#57497d,#171126 62%,#070510)" },
  { id:"smeraldo", label:"Smeraldo", css:"radial-gradient(circle at 32% 28%,#35b585,#0e6244 62%,#03241a)" },
  { id:"rubino", label:"Rubino", css:"radial-gradient(circle at 32% 28%,#e5506c,#93142a 62%,#3d0410)" },
  { id:"galassia", label:"Galassia", css:"radial-gradient(circle at 32% 28%,#7d4fe3,#2c1a63 62%,#0c0530)" },
  { id:"brace", label:"Brace", css:"radial-gradient(circle at 32% 28%,#ffa04a,#b44d18 62%,#521d05)" },
  { id:"avorio", label:"Avorio", css:"radial-gradient(circle at 32% 28%,#fffaf0,#efe2c4 62%,#c9ae7d)" }
];

/* [verbatim] WORLD — index.html:11994 */
var WORLD = { w:1600, h:1100 };

/* [verbatim] DATA_IMG_RE — index.html:11995 */
var DATA_IMG_RE = /^data:image\/(png|jpeg|jpg|gif|webp);base64,[A-Za-z0-9+/=]+$/;

/* [verbatim] STORE_KEY — index.html:12072 */
var STORE_KEY = "braciere-tavolo-v1";

/* [verbatim] CAPS — index.html:12091 */
var CAPS = { characters:24, monsters:200, npcs:200, maps:40, templates:60, dmPins:200,
             /* 4.3: drawing = proiezione del piano attivo; tetto per piano
                allineato a Scene43.CAPS.elementsPerFloor (città 30 case
                materializzata non deve perdere elementi al reload) */
             drawing:4000, diceCustom:40, initiative:144, attacks:12, diary:500, handouts:60 , tables:60, homebrewSpells:200,
             sceneFloors:96, sceneStructures:160, sceneElementsPerFloor:4000,
             sceneElementsTotal:24000 };

/* [verbatim] DRAW_TYPES — index.html:12256 */
var DRAW_TYPES = ["stanza","corridoio","muro","porta","oggetto","etichetta"];

/* [verbatim] OBJECT_KINDS — index.html:12257 */
var OBJECT_KINDS = ["torcia","tavolo","cassa","scala","trappola","altare",
  /* 3.2: oggetti costruzione 3D (vecchie versioni li leggono come "cassa") */
  "baule","barile","sedia","albero","roccia","colonna","tetto","muro",
  /* 3.2 libreria espansa: vecchie versioni li leggono come "cassa" */
  "finestra","cancello","ponte","tenda","camino","pozzo","fontana","trono","letto","libreria","tappeto","sacco","pentolone","gabbia","carro","barca","braciere","lampione","statua","sarcofago","lapide","stele","cristallo","incudine","rastrelliera","bersaglio","pino","palma","albero-morto","cespuglio","fungo","fuoco"];

/* [verbatim] STANDARD_DICE — index.html:13112 */
var STANDARD_DICE = [4,6,8,10,12,20];

/* [verbatim] deepClone — index.html:20302 */
function deepClone(o){ return JSON.parse(JSON.stringify(o)); }

module.exports = { clamp: clamp, numOr: numOr, intOr: intOr, uid: uid, fmtMod: fmtMod, esc: esc, STATS: STATS, SKILLS: SKILLS, XP_TABLE: XP_TABLE, PALETTE: PALETTE, CONDITION_ICONS: CONDITION_ICONS, CONDITIONS: CONDITIONS, DICE_SETS: DICE_SETS, WORLD: WORLD, DATA_IMG_RE: DATA_IMG_RE, STORE_KEY: STORE_KEY, CAPS: CAPS, DRAW_TYPES: DRAW_TYPES, OBJECT_KINDS: OBJECT_KINDS, STANDARD_DICE: STANDARD_DICE, deepClone: deepClone };

})(_reg["core.js"], _reg["core.js"].exports, _require);
_reg["dice.js"] = { exports: {} };
(function (module, exports, require) {
/* GENERATO da tools/extract.js — non modificare a mano.
   I blocchi marcati [verbatim] sono copiati carattere per carattere da
   dist/braciere.html; header/footer sono il confine del modulo. */
/* dice: formule, piano di tiro, lettura fisica -> valori logici, totale.
   Dipendenze iniettabili via configure(): state (solo state.adv), uid,
   DiceEngine.getShape (solo per le etichette delle facce). Il fallback di
   getShape genera facce 1..N: nel browser il motore vero può ordinare le
   facce diversamente, ma le etichette restano una permutazione di 1..N. */
const _core = require("./core.js");
var uid = _core.uid;
var STANDARD_DICE = _core.STANDARD_DICE;
var state = { adv: "normale" };
var DiceEngine = {
  getShape: function (sides) {
    var faces = [];
    for (var v = 1; v <= sides; v++) faces.push({ value: v });
    return { faces: faces };
  }
};
function configure(deps) {
  if (!deps) return;
  if (deps.state) state = deps.state;
  if (deps.uid) uid = deps.uid;
  if (deps.DiceEngine) DiceEngine = deps.DiceEngine;
}

/* [verbatim] rollDie — index.html:13000 */
function rollDie(sides){ return 1 + Math.floor(Math.random()*sides); }

/* [verbatim] parseFormula — index.html:13001 */
function parseFormula(str){
  var s = String(str||"").toLowerCase().replace(/\s+/g,"").replace(/d%/g,"d100");
  if(!s) return null;
  if(!/^[+-]?(\d*d\d+(kh|kl)?\d*|\d+)([+-](\d*d\d+(kh|kl)?\d*|\d+))*$/.test(s)) return null;
  var terms = s.match(/[+-]?[^+-]+/g) || [];
  if(terms.length > 24) return null;
  var out = [], totalDice = 0;
  for(var i=0;i<terms.length;i++){
    var t = terms[i], sign = 1;
    if(t[0] === "+") t = t.slice(1);
    else if(t[0] === "-"){ sign = -1; t = t.slice(1); }
    var m = t.match(/^(\d*)d(\d+)(?:(kh|kl)(\d*))?$/);
    if(m){
      var n = m[1] === "" ? 1 : parseInt(m[1],10);
      var sides = parseInt(m[2],10);
      if(n < 1 || n > 100 || sides < 2 || sides > 1000) return null;
      totalDice += n;
      if(totalDice > 200) return null;
      var term = {sign:sign, n:n, sides:sides};
      if(m[3]){
        var keep = m[4] === "" ? Math.max(1, n-1) : parseInt(m[4],10);
        if(keep < 1 || keep > n) return null;
        term.keepMode = m[3]; term.keep = keep;
      }
      out.push(term);
    }else{
      var flat = parseInt(t,10);
      if(!isFinite(flat) || Math.abs(flat) > 999999) return null;
      out.push({sign:sign, flat:flat});
    }
  }
  return out;
}

/* [verbatim] isSingleD20 — index.html:13034 */
function isSingleD20(terms){
  var dice = terms.filter(function(t){ return t.sides; });
  return dice.length === 1 && dice[0].n === 1 && dice[0].sides === 20 &&
         dice[0].sign === 1 && !dice[0].keepMode;
}

/* [verbatim] planRoll — index.html:13115 */
function planRoll(formula, label){
  var terms = parseFormula(formula);
  if(!terms) return null;
  var useAdv = state.adv !== "normale" && isSingleD20(terms);
  var logical = [];
  terms.forEach(function(t, ti){
    if(!t.sides) return;
    if(useAdv){
      logical.push({ sides:20, sign:1, term:ti, adv:true });
      logical.push({ sides:20, sign:1, term:ti, adv:true });
    }else{
      for(var i=0;i<t.n;i++) logical.push({ sides:t.sides, sign:t.sign, term:ti });
    }
  });
  return { terms:terms, useAdv:useAdv, logical:logical,
           formula:String(formula).replace(/\s+/g,""), label:label || formula };
}

/* [verbatim] physicalSpecsFor — index.html:13135 */
function physicalSpecsFor(logical){
  var specs = [];
  logical.forEach(function(d, li){
    var variant = d.sign < 0 ? "negativo" : "set";
    var shape10 = DiceEngine.getShape(10);
    var unitsLabels = shape10.faces.map(function(f){ return String(f.value-1); });
    if(d.sides === 100){
      specs.push({ shape:10, logical:li, role:"tens",
        variant:d.sign<0 ? variant : "decine",
        labels:shape10.faces.map(function(f){ var t=(f.value-1)*10; return (t<10?"0":"")+t; }) });
      specs.push({ shape:10, logical:li, role:"units", variant:variant, labels:unitsLabels });
    }else if(STANDARD_DICE.indexOf(d.sides) >= 0){
      var sh = DiceEngine.getShape(d.sides);
      specs.push({ shape:d.sides, logical:li, role:"single", variant:variant,
        labels: d.sides === 10 ? unitsLabels
          : sh.faces.map(function(f){ return String(f.value); }) });
    }else if(d.sides < 20){
      var shape = STANDARD_DICE.filter(function(s){ return s >= d.sides; })[0];
      var sh2 = DiceEngine.getShape(shape);
      specs.push({ shape:shape, logical:li, role:"raw", variant:variant,
        labels:sh2.faces.map(function(f){ return String(f.value); }) });
    }else if(d.sides < 100){
      specs.push({ shape:10, logical:li, role:"tensRaw",
        variant:d.sign<0 ? variant : "decine",
        labels:shape10.faces.map(function(f){ var t=(f.value-1)*10; return (t<10?"0":"")+t; }) });
      specs.push({ shape:10, logical:li, role:"unitsRaw", variant:variant, labels:unitsLabels });
    }else{
      specs.push({ shape:10, logical:li, role:"hundredsRaw",
        variant:d.sign<0 ? variant : "decine",
        labels:shape10.faces.map(function(f){ return String((f.value-1)*100); }) });
      specs.push({ shape:10, logical:li, role:"tensRaw",
        variant:d.sign<0 ? variant : "decine",
        labels:shape10.faces.map(function(f){ var t=(f.value-1)*10; return (t<10?"0":"")+t; }) });
      specs.push({ shape:10, logical:li, role:"unitsRaw", variant:variant, labels:unitsLabels });
    }
  });
  return specs;
}

/* [verbatim] combineReadings — index.html:13176 */
function combineReadings(plan, specs, readings){
  var values = plan.logical.map(function(){ return null; });
  var reject = [];
  plan.logical.forEach(function(d, li){
    var mine = [];
    specs.forEach(function(sp, si){ if(sp.logical === li) mine.push(si); });
    if(mine.some(function(si){ return readings[si] == null; })) return;
    var byRole = {};
    mine.forEach(function(si){ byRole[specs[si].role] = readings[si]; });
    if(byRole.single != null){
      /* d10: la faccia 0 vale 10 */
      values[li] = d.sides === 10 && byRole.single === 1 ? 10 : byRole.single;
      if(d.sides === 10 && byRole.single > 1) values[li] = byRole.single-1;
    }else if(byRole.raw != null){
      if(byRole.raw > d.sides) reject.push(mine[0]);
      else values[li] = byRole.raw;
    }else if(byRole.hundredsRaw != null){
      var raw3 = (byRole.hundredsRaw-1)*100 + (byRole.tensRaw-1)*10 + (byRole.unitsRaw-1);
      if(raw3+1 > d.sides) mine.forEach(function(si){ reject.push(si); });
      else values[li] = raw3+1;
    }else if(byRole.tens != null){
      var pct = (byRole.tens-1)*10 + (byRole.units-1);
      values[li] = pct === 0 ? 100 : pct;
    }else if(byRole.tensRaw != null){
      var raw2 = (byRole.tensRaw-1)*10 + (byRole.unitsRaw-1);
      if(raw2 === 0 || raw2 > d.sides) mine.forEach(function(si){ reject.push(si); });
      else values[li] = raw2;
    }
  });
  return { values:values, reject:reject };
}

/* [verbatim] entryFromValues — index.html:13207 */
function entryFromValues(plan, values){
  var total = 0, parts = [], nat = null, visual = [];
  var logicalState = plan.logical.map(function(){ return ""; });
  plan.terms.forEach(function(t, ti){
    if(t.sides){
      var idxs = [];
      plan.logical.forEach(function(d, li){ if(d.term === ti) idxs.push(li); });
      if(plan.useAdv){
        var a = values[idxs[0]], b = values[idxs[1]];
        var kept = state.adv === "vantaggio" ? Math.max(a,b) : Math.min(a,b);
        nat = kept; total += kept;
        var keptIdx = a === kept ? idxs[0] : idxs[1];
        logicalState[keptIdx] = "tenuto";
        logicalState[keptIdx === idxs[0] ? idxs[1] : idxs[0]] = "scartato";
        parts.push((state.adv === "vantaggio" ? "vantaggio" : "svantaggio") +
          " [" + a + ", " + b + "] → " + kept);
      }else{
        var rolls = idxs.map(function(li){ return values[li]; });
        var keptSet = null;
        if(t.keepMode && t.keep < t.n){
          var order = rolls.map(function(v, i){ return i; }).sort(function(x,y){
            return t.keepMode === "kh" ? rolls[y]-rolls[x] : rolls[x]-rolls[y];
          });
          keptSet = {};
          order.slice(0, t.keep).forEach(function(i){ keptSet[i] = true; });
          idxs.forEach(function(li, i){
            logicalState[li] = keptSet[i] ? "tenuto" : "scartato";
          });
        }
        var sum = rolls.reduce(function(x,v,i){
          return x + (!keptSet || keptSet[i] ? v : 0);
        },0);
        total += t.sign * sum;
        if(t.n === 1 && t.sides === 20 && t.sign === 1 && !t.keepMode &&
           plan.logical.filter(function(d){ return d.sides === 20; }).length === 1)
          nat = rolls[0];
        parts.push((t.sign<0?"−":"") + t.n + "d" + t.sides +
          (t.keepMode ? t.keepMode + t.keep : "") +
          " [" + rolls.join(", ") + "]" + (keptSet ? " → " + sum : ""));
      }
    }else{
      total += t.sign * t.flat;
      parts.push((t.sign<0?"− ":"") + Math.abs(t.flat));
    }
  });
  plan.logical.forEach(function(d, li){
    visual.push({ sides:d.sides, value:values[li], sign:d.sign, state:logicalState[li] });
  });
  var entry = {
    id: uid(), time: Date.now(), label: plan.label, formula: plan.formula,
    detail: parts.join(" + ").replace(/\+ −/g,"− "),
    total: total, nat: nat, dice: visual.slice(0,200)
  };
  return { entry:entry, logicalState:logicalState };
}

/* [verbatim] specStatesFor — index.html:13262 */
function specStatesFor(plan, specs, values, logicalState){
  return specs.map(function(sp){
    var d = plan.logical[sp.logical];
    var st = logicalState[sp.logical] || "";
    return {
      state: st,
      crit: d.sides === 20 && values[sp.logical] === 20 && st !== "scartato",
      fumble: d.sides === 20 && values[sp.logical] === 1 && st !== "scartato"
    };
  });
}

/* [verbatim] cleanRollName — index.html:13278 */
function cleanRollName(v){
  return String(v == null ? "" : v)
    .replace(/<[^>]*>/g, " ")
    .replace(/[\u0000-\u001f\u007f<>]/g, " ")
    .replace(/\s+/g, " ").trim().slice(0, 80);
}

/* [verbatim] rollTitle — index.html:13284 */
function rollTitle(entry){
  return (entry && entry.name) ? entry.name : (entry ? entry.label : "");
}

module.exports = { configure: configure, rollDie: rollDie, parseFormula: parseFormula, isSingleD20: isSingleD20, planRoll: planRoll, physicalSpecsFor: physicalSpecsFor, combineReadings: combineReadings, entryFromValues: entryFromValues, specStatesFor: specStatesFor, cleanRollName: cleanRollName, rollTitle: rollTitle };

})(_reg["dice.js"], _reg["dice.js"].exports, _require);
_reg["state.js"] = { exports: {} };
(function (module, exports, require) {
/* GENERATO da tools/extract.js — non modificare a mano.
   I blocchi marcati [verbatim] sono copiati carattere per carattere da
   dist/braciere.html; header/footer sono il confine del modulo. */
/* state: stato di default + sanitize/migrazione di ogni campo.
   sanitizeState È la migrazione storica di Braciere: stati vecchi o
   importati vengono completati/clampati campo per campo (vedi
   migrations.js). Dipendenza iniettabile: showGlobalToast (solo avvisi
   di capReached). v22SanitizePrep resta opzionale come nel sorgente:
   se assente, sanitizeState conserva prep grezzo/null. */
const _core = require("./core.js");
var clamp = _core.clamp, numOr = _core.numOr, intOr = _core.intOr;
var uid = _core.uid, PALETTE = _core.PALETTE, CONDITIONS = _core.CONDITIONS;
var DICE_SETS = _core.DICE_SETS, WORLD = _core.WORLD;
var DATA_IMG_RE = _core.DATA_IMG_RE, CAPS = _core.CAPS;
var DRAW_TYPES = _core.DRAW_TYPES, OBJECT_KINDS = _core.OBJECT_KINDS;
var STATS = _core.STATS, SKILLS = _core.SKILLS;
var showGlobalToast = function () {};
function configure(deps) {
  if (deps && deps.showGlobalToast) showGlobalToast = deps.showGlobalToast;
}

/* [verbatim] V22_LIGHT_PRESETS — index.html:38825 */
var V22_LIGHT_PRESETS = {
  none:       { label:"Nessuna luce", radius:0, minutes:null },
  torcia:     { label:"Torcia",       radius:4, minutes:60 },
  lanterna:   { label:"Lanterna",     radius:6, minutes:360 },
  incantesimo:{ label:"Incantesimo",  radius:4, minutes:60 },
  buio:       { label:"Buio magico",  radius:3, minutes:10 }
};

/* [verbatim] V22_LIGHT_KINDS — index.html:38832 */
var V22_LIGHT_KINDS = Object.keys(V22_LIGHT_PRESETS);

/* [verbatim] V22_ELEV_MIN — index.html:38834 */
var V22_ELEV_MIN = -30, V22_ELEV_MAX = 60;

/* [verbatim] v22Clamp — index.html:31847 */
function v22Clamp(v, a, b) {
  if (typeof clamp === "function") return clamp(v, a, b);
  return Math.max(a, Math.min(b, v));
}

/* [verbatim] v22SanitizeLight — index.html:38843 */
function v22SanitizeLight(raw){
  raw = (raw && typeof raw === "object") ? raw : {};
  var kind = V22_LIGHT_KINDS.indexOf(raw.kind) >= 0 ? raw.kind : "none";
  var preset = V22_LIGHT_PRESETS[kind];
  var radius = isFinite(raw.radius) ? +raw.radius : preset.radius;
  radius = Math.round(v22Clamp(radius, 0, 20) * 2) / 2; /* passi 0,5 */
  if(kind === "none") radius = 0;
  else if(radius <= 0) radius = preset.radius;
  var until = (raw.until === null || raw.until === undefined ||
               !isFinite(raw.until))
    ? null : Math.round(v22Clamp(+raw.until, 0, 99999 * 1440));
  return {
    kind: kind,
    radius: radius,
    until: kind === "none" ? null : until,
    warned: raw.warned === true,
    expiredNotified: raw.expiredNotified === true
  };
}

/* [verbatim] v22SanitizeElev — index.html:38862 */
function v22SanitizeElev(raw){
  if(!isFinite(raw)) return 0;
  return Math.round(v22Clamp(+raw, V22_ELEV_MIN, V22_ELEV_MAX) * 2) / 2;
}

/* [verbatim] profBonus — index.html:11997 */
function profBonus(level){ return 2 + Math.floor((clamp(level,1,20)-1)/4); }

/* [verbatim] statMod — index.html:11998 */
function statMod(score){ return Math.floor((score-10)/2); }

/* [verbatim] defaultCharacters — index.html:12000 */
function defaultCharacters(){
  return [
    { id:uid(), name:"Kael Brumafosca", cls:"Ranger mezzelfo", level:3, color:PALETTE[2],
      portrait:"", conditions:[], hp:24, hpMax:28, xp:1250, ac:15, speed:9,
      stats:{FOR:12,DES:17,COS:14,INT:11,SAG:15,CAR:10},
      saveProf:{FOR:false,DES:true,COS:false,INT:false,SAG:true,CAR:false},
      skillProf:{"Furtività":true,"Percezione":true,"Sopravvivenza":true,"Natura":true},
      attack:{name:"Arco lungo", bonus:6, damage:"1d8+3"},
      notes:"Faretra con 18 frecce. Nemico prescelto: non morti. Segue le tracce fino alla cripta.",
      token:{x:668,y:892} },
    { id:uid(), name:"Bruna Pietraforgia", cls:"Chierica nana", level:3, color:PALETTE[0],
      portrait:"", conditions:[], hp:21, hpMax:24, xp:1250, ac:17, speed:7.5,
      stats:{FOR:15,DES:10,COS:16,INT:12,SAG:16,CAR:13},
      saveProf:{FOR:false,DES:false,COS:false,INT:false,SAG:true,CAR:true},
      skillProf:{"Medicina":true,"Religione":true,"Intuizione":true,"Storia":true},
      attack:{name:"Martello da guerra", bonus:4, damage:"1d8+2"},
      notes:"Incantesimi: cura ferite, luce, scacciare non morti. Simbolo sacro di Moradin.",
      token:{x:800,y:952} },
    { id:uid(), name:"Milo Scintilla", cls:"Ladro halfling", level:3, color:PALETTE[1],
      portrait:"", conditions:[], hp:13, hpMax:18, xp:1250, ac:14, speed:7.5,
      stats:{FOR:9,DES:18,COS:12,INT:14,SAG:12,CAR:15},
      saveProf:{FOR:false,DES:true,COS:false,INT:true,SAG:false,CAR:false},
      skillProf:{"Furtività":true,"Rapidità di Mano":true,"Acrobazia":true,"Indagare":true,"Percezione":true},
      attack:{name:"Pugnale", bonus:6, damage:"1d4+4"},
      notes:"Attacco furtivo 2d6. Arnesi da scasso, 3 torce, corda di seta (15 m).",
      token:{x:932,y:892} }
  ];
}

/* [verbatim] defaultState — index.html:12028 */
function defaultState(){
  return {
    v:1,
    characters: defaultCharacters(),
    selectedId: null,
    map: { type:"sketch", seed: 20261225, name:"Cripta del braciere", image:"", w:WORLD.w, h:WORLD.h },
    baseBackup: null,
    drawing: { objects: [] },
    grid: { on:true, size:50 },
    adv: "normale",
    history: [],
    diceSet: "ossidiana",
    diceCustom: [],
    spellFavs: [],
    autosaveOn: true,
    diceSound: true,
    diceShake: false,
    initiative: { entries: [], activeId: null, round: 1 },
    sessionNotes: "",
    diary: [],
    prep: null, /* 3.0.0: preparazione Lazy DM */
    homebrewSpells: [], /* 3.0.0 magie homebrew */
    tables: null, /* 3.0.0 tabelle pesate: null=semina preimpostate */
    effects: [], /* 2.0: timer effetti */
    campaignName: "La cripta del braciere",
    monsters: presetMonsters(),
    selectedMonsterId: null,
    npcs: [], /* 2.1.0: personaggi non giocanti */
    selectedNpcId: null,
    handouts: [], /* 2.1.0: documenti da mostrare ai giocatori */
    factions: [], /* 2.1.0: fazioni e orologi di minaccia */
    loot: [], /* 2.1.0: negozio e bottino assegnabile */
    clock: { day:1, minutes:480, timers:[] }, /* orologio di mondo */
    creatures: [],
    fog: { mode:"none", ops: [] },
    templates: [],
    dmPins: [],
    maps: [],
    currentMapId: null,
    unit: "m",
    encounter: { qty:{}, partyCount:4, partyLevel:3 }
  };
}

/* [verbatim] numField — index.html:12076 */
function numField(v, d){
  if(typeof v === "number" && isFinite(v)) return v;
  if(typeof v === "string" && v.trim() !== "" && isFinite(+v)) return +v;
  return d;
}

/* [verbatim] sliceText — index.html:12082 */
function sliceText(v, n){
  var t = String(v == null ? "" : v);
  if(t.length <= n) return t;
  t = t.slice(0, n);
  var c = t.charCodeAt(t.length - 1);
  if(c >= 0xD800 && c <= 0xDBFF) t = t.slice(0, -1);
  return t;
}

/* [verbatim] capReached — index.html:12126 */
function capReached(list, cap, what){
  if(list.length < cap) return false;
  if(typeof showGlobalToast === "function")
    showGlobalToast("Limite raggiunto: al massimo " + cap + " " + what +
      ". Togline qualcuno prima di aggiungerne altri, così niente va perso al ricarico.", true);
  return true;
}

/* [verbatim] sanitizeTokenLoc43 — index.html:12100 */
function sanitizeTokenLoc43(raw, fallback){
  if(typeof Scene43 !== "undefined" && Scene43.sanitizeTokenLoc)
    return Scene43.sanitizeTokenLoc(raw, fallback);
  var f = fallback || {};
  var id = function(v){
    return typeof v === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(v) ? v : null;
  };
  return {
    mapId: id(raw && raw.mapId) || id(f.mapId) || null,
    floorId: id(raw && raw.floorId) || id(f.floorId) || "esterno",
    x: clamp(numField(raw && raw.x, numField(f.x, 0)), -4000, 12000),
    y: clamp(numField(raw && raw.y, numField(f.y, 0)), -4000, 12000),
    rot: ((numField(raw && raw.rot, numField(f.rot, 0)) % 360) + 360) % 360,
    scalePct: clamp(numField(raw && raw.scalePct, numField(f.scalePct, 100)), 40, 300)
  };
}

/* [verbatim] ensureEntryScene43 — index.html:12119 */
function ensureEntryScene43(entry){
  if(!entry || typeof entry !== "object") return null;
  if(typeof Scene43 === "undefined" || !Scene43.migrateEntryScene) return null;
  entry.scene = Scene43.migrateEntryScene(entry);
  if(entry.map && typeof entry.map === "object") entry.map.scene = entry.scene;
  return entry.scene;
}

/* [verbatim] sanitizeLook3d — index.html:12136 */
function sanitizeLook3d(raw){
  if(!raw || typeof raw !== "object") return undefined;
  var id = function(v){
    return typeof v === "string" && /^[a-z0-9-]{1,40}$/.test(v) ? v : "";
  };
  var col = function(v){
    return /^#[0-9a-f]{6}$/i.test(v || "") ? String(v).toLowerCase() : "";
  };
  var out = {};
  ["model","item","weapon","offhand"].forEach(function(k){
    var v = id(raw[k]); if(v) out[k] = v;
  });
  ["color","color2"].forEach(function(k){
    var v = col(raw[k]); if(v) out[k] = v;
  });
  if(raw.colors && typeof raw.colors === "object"){
    var cols = {};
    ["corpo","vesti","armatura","capelli","arma"].forEach(function(k){
      var v = col(raw.colors[k]); if(v) cols[k] = v;
    });
    if(Object.keys(cols).length) out.colors = cols;
  }
  if(raw.aura && typeof raw.aura === "object" &&
     ["anello","fiamme","freddo","veleno","sacro","ombra","arcano"]
       .indexOf(raw.aura.kind) >= 0){
    var inten = parseFloat(raw.aura.intensity);
    out.aura = { kind: raw.aura.kind,
      color: col(raw.aura.color) || "#ffb042",
      intensity: isFinite(inten)
        ? clamp(inten > 1 ? inten / 100 : inten, 0, 1) : .7 };
  }
  return Object.keys(out).length ? out : undefined;
}

/* [verbatim] sanitizeCharacter — index.html:12169 */
function sanitizeCharacter(c, i){
  var d = defaultCharacters()[0];
  c = (c && typeof c === "object") ? c : {};
  var out = {
    id: typeof c.id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(c.id) ? c.id : uid(),
    name: sliceText(String(c.name || "").trim() || "Senza nome", 60),
    cls: String(c.cls || "").slice(0,60),
    /* 2.1.0: identità SRD selezionabile, testo libero resta in cls */
    classId: String(c.classId || "").slice(0,40),
    speciesId: String(c.speciesId || "").slice(0,40),
    subclass: String(c.subclass || "").slice(0,80),
    background: String(c.background || "").slice(0,80),
    feat: String(c.feat || "").slice(0,80),
    spellAbility: ["INT","SAG","CAR"].indexOf(c.spellAbility) >= 0
      ? c.spellAbility : "",
    gold: clamp(numField(c.gold, 0), 0, 9999999),
    inventory: Array.isArray(c.inventory)
      ? c.inventory.slice(0, 100).map(function(it){
          it = (it && typeof it === "object") ? it : {};
          return { name: sliceText(String(it.name || "Oggetto"), 80),
                   qty: clamp(parseInt(it.qty, 10) || 1, 1, 999),
                   note: String(it.note || "").slice(0, 200) };
        }) : [],
    spells: Array.isArray(c.spells) ? c.spells.slice(0, 80).map(function(sp){
      sp = (sp && typeof sp === "object") ? sp : {};
      return {
        name: sliceText(String(sp.name || "").trim() || "Incantesimo", 80),
        level: String(sp.level == null ? "Trucchetto" : sp.level).slice(0, 12),
        prepared: sp.prepared !== false,
        formula: String(sp.formula || "").slice(0, 30),
        note: String(sp.note || "").slice(0, 300)
      };
    }) : [],
    spellSlots: (function(){
      var raw = Array.isArray(c.spellSlots) ? c.spellSlots : [];
      var out = [];
      for(var i = 0; i < 9; i++){
        var r = (raw[i] && typeof raw[i] === "object") ? raw[i] : {};
        var max = clamp(parseInt(r.max, 10) || 0, 0, 9);
        out.push({ max: max,
                   used: clamp(parseInt(r.used, 10) || 0, 0, max) });
      }
      return out;
    })(),
    level: clamp(parseInt(c.level,10) || 1, 1, 20),
    color: /^#[0-9a-f]{6}$/i.test(c.color||"") ? c.color : PALETTE[(i||0) % PALETTE.length],
    portrait: typeof c.portrait === "string" && c.portrait.length <= 1500000 &&
      DATA_IMG_RE.test(c.portrait) ? c.portrait : "",
    hp: numField(c.hp, 10),
    hpMax: clamp(numField(c.hpMax, 10), 1, 9999),
    xp: clamp(numField(c.xp, 0), 0, 9999999),
    ac: clamp(numField(c.ac, 10), 0, 40),
    speed: clamp(numField(c.speed, 9), 0, 60),
    stats:{}, saveProf:{}, skillProf:{},
    attack:{ name:String((c.attack||{}).name || "Attacco").slice(0,50),
             bonus:clamp(numField((c.attack||{}).bonus, 0), -20, 20),
             damage:String((c.attack||{}).damage || "1d6").slice(0,30) },
    notes: String(c.notes || "").slice(0,4000),
    conditions: Array.isArray(c.conditions)
      ? c.conditions.filter(function(x, i){
          return CONDITIONS.indexOf(x) >= 0 && c.conditions.indexOf(x) === i;
        }) : [],
    visible: c.visible !== false,
    conc: String(c.conc || "").slice(0, 80), /* concentrazione attiva */
    look3d: sanitizeLook3d(c.look3d),
    token:(function(){
      var t = (c.token && typeof c.token === "object") ? c.token : {};
      var tok = { x:isFinite(t.x) ? clamp(+t.x,-200,8200) : WORLD.w/2,
            y:isFinite(t.y) ? clamp(+t.y,-200,8200) : WORLD.h/2,
            rot:((numField(t.rot,0)%360)+360)%360,
            scalePct:clamp(numField(t.scalePct,100),40,300) };
      /* 4.3: posizione canonica token.loc {mapId,floorId,x,y,rot,scalePct};
         x/y sopra restano specchi canvas per il rendering legacy.
         Campagne 4.2.1 senza loc: migrazione a piano esterno, la mappa
         la assegna il tavolo (currentMapId) alla prima sincronizzazione. */
      tok.loc = sanitizeTokenLoc43(t.loc, tok);
      return tok;
    })()
  };
  STATS.forEach(function(s){
    out.stats[s.k] = clamp(intOr((c.stats||{})[s.k], 10), 1, 30);
    out.saveProf[s.k] = !!((c.saveProf||{})[s.k]);
  });
  SKILLS.forEach(function(sk){ out.skillProf[sk[0]] = !!((c.skillProf||{})[sk[0]]); });
  out.hp = clamp(out.hp, 0, out.hpMax);
  return out;
}

/* [verbatim] sanitizeDrawing — index.html:12262 */
function sanitizeDrawing(raw){
  var out = { objects: [] };
  if(!raw || !Array.isArray(raw.objects)) return out;
  raw.objects.slice(0,CAPS.drawing).forEach(function(o){
    if(!o || DRAW_TYPES.indexOf(o.type) < 0) return;
    var num = function(v, d){ return isFinite(v) ? clamp(+v, -4000, 12000) : d; };
    var obj = { id: typeof o.id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(o.id) ? o.id : uid(),
                type: o.type };
    if(o.type === "stanza"){
      obj.x = num(o.x,0); obj.y = num(o.y,0);
      obj.w = clamp(isFinite(o.w)?+o.w:50, 10, 8000);
      obj.h = clamp(isFinite(o.h)?+o.h:50, 10, 8000);
    }else if(o.type === "corridoio" || o.type === "muro"){
      if(!Array.isArray(o.points) || o.points.length < 2) return;
      obj.points = o.points.slice(0,400).map(function(p){
        return [num(p && p[0],0), num(p && p[1],0)];
      });
      obj.width = clamp(isFinite(o.width)?+o.width:(o.type==="corridoio"?50:12), 4, 400);
    }else{
      obj.x = num(o.x,0); obj.y = num(o.y,0);
      if(o.type === "porta"){ obj.dir = o.dir === "v" ? "v" : "h";
        obj.size = clamp(isFinite(o.size)?+o.size:50, 16, 300);
        obj.open = o.open === true; }
      if(o.type === "oggetto"){
        obj.kind = OBJECT_KINDS.indexOf(o.kind) >= 0 ? o.kind : "cassa";
        obj.size = clamp(isFinite(o.size)?+o.size:50, 16, 300);
        /* 4.2: scala collegata a un altro piano/mappa (mappe a piani) */
        if(obj.kind === "scala" && o.link && typeof o.link === "object" &&
           typeof o.link.mapId === "string" &&
           /^[A-Za-z0-9_-]{1,64}$/.test(o.link.mapId)){
          obj.link = {
            mapId: o.link.mapId,
            x: clamp(isFinite(o.link.x) ? +o.link.x : 0, 0, 8000),
            y: clamp(isFinite(o.link.y) ? +o.link.y : 0, 0, 8000),
            label: String(o.link.label || "").slice(0, 60)
          };
        }
      }
      if(o.type === "etichetta"){
        obj.secret = o.secret === true;
        obj.text = String(o.text || "").slice(0,48);
        if(!obj.text.trim()) return;
      }
    }
    /* 4.3: campi scena nella proiezione del piano (portale/piano/
       struttura/stanza): sopravvivono a undo editor e reload. */
    if(o.portal && typeof o.portal === "object" &&
       ["porta","scala","cancello","segreta"].indexOf(o.portal.kind) >= 0){
      var por = { kind:o.portal.kind,
        x:clamp(isFinite(o.portal.x) ? +o.portal.x : 0, -4000, 12000),
        y:clamp(isFinite(o.portal.y) ? +o.portal.y : 0, -4000, 12000),
        open:o.portal.open === true };
      if(typeof o.portal.toMapId === "string" &&
         /^[A-Za-z0-9_-]{1,64}$/.test(o.portal.toMapId)) por.toMapId = o.portal.toMapId;
      if(typeof o.portal.toFloorId === "string" &&
         /^[A-Za-z0-9_-]{1,64}$/.test(o.portal.toFloorId)) por.toFloorId = o.portal.toFloorId;
      if(o.portal.locked === true) por.locked = true;
      if(o.portal.secret === true) por.secret = true;
      if(o.portal.label) por.label = String(o.portal.label).slice(0,60);
      obj.portal = por;
    }
    ["floorId","structureId"].forEach(function(k){
      if(typeof o[k] === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(o[k])) obj[k] = o[k];
    });
    if(["stanza","corridoio","strada","acqua","muro","porta","portale",
        "finestra","struttura","oggetto","etichetta"].indexOf(o.sceneKind) >= 0)
      obj.sceneKind = o.sceneKind;
    if(o.room && typeof o.room === "object")
      obj.room = { name:String(o.room.name || "Stanza").slice(0,60),
                   purpose:String(o.room.purpose || "").slice(0,40) };
    if(o.label) obj.label = String(o.label).slice(0,60);
    if(o.secret === true && o.type !== "etichetta") obj.secret = true;
    if(o.hidden === true) obj.hidden = true;
    /* 3.2: campi costruzione 3D opzionali. Assenti nei vecchi file
       (restano identici); valori fuori range scartati, mai bloccanti. */
    if(o.type === "oggetto" || o.type === "porta" || o.type === "muro" || o.type === "stanza"){
      if(isFinite(o.rot)) obj.rot = ((Math.round(+o.rot) % 360) + 360) % 360;
      if(isFinite(o.lvl)) obj.lvl = clamp(Math.round(+o.lvl * 2) / 2, -1, 8);
      if(typeof o.col === "string" && /^#[0-9a-f]{6}$/i.test(o.col))
        obj.col = o.col.toLowerCase();
      if(["pietra","legno","marmo","terracotta","ferro","oro"].indexOf(o.mat) >= 0)
        obj.mat = o.mat;
    }
    out.objects.push(obj);
  });
  return out;
}

/* [verbatim] sanitizeMap — index.html:12349 */
function sanitizeMap(raw, fallback){
  if(!raw || typeof raw !== "object") return fallback;
  var type = raw.type === "image" && typeof raw.image === "string" &&
    raw.image.length <= 8000000 && DATA_IMG_RE.test(raw.image)
    ? "image" : (raw.type === "blank" ? "blank" : "sketch");
  var m = {
    type: type,
    seed: intOr(raw.seed, 1),
    name: String(raw.name || "Mappa").slice(0,80),
    image: typeof raw.image === "string" && raw.image.length <= 8000000 &&
      DATA_IMG_RE.test(raw.image) ? raw.image : "",
    w: clamp(+raw.w || WORLD.w, 100, 8000),
    h: clamp(+raw.h || WORLD.h, 100, 8000)
  };
  if(m.type !== "image"){ m.image = ""; }
  /* 4.3: specchio della scena v2 (fonte canonica entry.scene; questo
     mirror fa sopravvivere la scena a sanitizeMapEntry, che ancora
     non copia entry.scene: integrazione segnalata al coordinatore).
     Validata da Scene43: mai oggetti liberi in campagna. */
  if(raw.scene && typeof Scene43 !== "undefined" && Scene43.sanitizeScene){
    var sc = Scene43.sanitizeScene(raw.scene);
    if(sc) m.scene = sc;
  }
  return m;
}

/* [verbatim] sanitizeInitiative — index.html:12374 */
function sanitizeInitiative(raw, characters, creatures){
  var out = { entries: [], activeId: null, round: 1 };
  if(!raw || typeof raw !== "object") return out;
  if(Array.isArray(raw.entries)){
    var seenEnt = {};
    out.entries = raw.entries.slice(0,CAPS.initiative).filter(function(e){
      if(!e || typeof e !== "object") return false;
      /* un solo collegamento: con entrambi, lo snapshot filtrava sul
         personaggio ma mostrava il nome della creatura nascosta */
      if(e.charId && e.creatureId) e = Object.assign({}, e, { creatureId:null });
      if(e.charId && !characters.some(function(c){ return c.id === e.charId; })) return false;
      if(e.creatureId && !(creatures || []).some(function(c){ return c.id === e.creatureId; })) return false;
      var key = e.charId ? "c:" + e.charId : e.creatureId ? "m:" + e.creatureId : null;
      if(key){ if(seenEnt[key]) return false; seenEnt[key] = true; }
      return true;
    }).map(function(e){
      var hpMax = clamp(numField(e.hpMax, 10), 1, 9999);
      return {
        id: typeof e.id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(e.id) ? e.id : uid(),
        charId: e.charId || null,
        creatureId: (e.charId ? null : e.creatureId) || null,
        visible: e.visible !== false,
        name: sliceText(e.name || "Avversario", 48),
        init: clamp(numField(e.init, 10), -20, 60),
        hp: clamp(numField(e.hp, 10), 0, hpMax),
        hpMax: hpMax,
        ac: clamp(numField(e.ac, 10), 0, 40),
        react: e.react === true, /* reazione già usata */
        condRounds: (function(){
          var out = {};
          if(e.condRounds && typeof e.condRounds === "object")
            Object.keys(e.condRounds).slice(0, 20).forEach(function(k){
              if(CONDITIONS.indexOf(k) >= 0)
                out[k] = clamp(parseInt(e.condRounds[k], 10) || 0, 0, 999);
            });
          return out;
        })(),
        leg: clamp(parseInt(e.leg, 10) || 0, 0, 9),
        legMax: clamp(parseInt(e.legMax, 10) || 0, 0, 9),
        res: clamp(parseInt(e.res, 10) || 0, 0, 9)
      };
    });
    var seenId = {};
    out.entries.forEach(function(e){
      if(seenId[e.id]) e.id = uid();
      seenId[e.id] = true;
    });
  }
  out.round = clamp(parseInt(raw.round,10) || 1, 1, 9999);
  if(out.entries.some(function(e){ return e.id === raw.activeId; })) out.activeId = raw.activeId;
  return out;
}

/* [verbatim] presetMonsters — index.html:12427 */
function presetMonsters(){
  function mon(name, type, cr, ac, hp, speed, color, stats, saves, attacks, traits, prof){
    var saveProf = {};
    STATS.forEach(function(s){ saveProf[s.k] = saves.indexOf(s.k) >= 0; });
    return { id:uid(), name:name, type:type, cr:cr, ac:ac, hpMax:hp, speed:speed,
             color:color, stats:stats, saveProf:saveProf, profBonus:prof || 2,
             attacks:attacks, traits:traits };
  }
  return [
    mon("Goblin","Umanoide piccolo","1/4",15,7,9,"#4d7c3a",
      {FOR:8,DES:14,COS:10,INT:10,SAG:8,CAR:8},[],
      [{name:"Scimitarra",bonus:4,damage:"1d6+2"},{name:"Arco corto",bonus:4,damage:"1d6+2"}],
      "Fugge e si nasconde appena può; in branco diventa coraggioso."),
    mon("Orco","Umanoide medio","1/2",13,15,9,"#38618c",
      {FOR:16,DES:12,COS:16,INT:7,SAG:11,CAR:10},[],
      [{name:"Ascia bipenne",bonus:5,damage:"1d12+3"},{name:"Giavellotto",bonus:5,damage:"1d6+3"}],
      "Carica il nemico più vicino gridando."),
    mon("Scheletro","Non morto medio","1/4",13,13,9,"#8a6a24",
      {FOR:10,DES:14,COS:15,INT:6,SAG:8,CAR:5},[],
      [{name:"Spada corta",bonus:4,damage:"1d6+2"},{name:"Arco corto",bonus:4,damage:"1d6+2"}],
      "Vulnerabile ai danni contundenti; immune al veleno."),
    mon("Zombie","Non morto medio","1/4",8,22,6,"#5c5c8a",
      {FOR:13,DES:6,COS:16,INT:3,SAG:6,CAR:5},["SAG"],
      [{name:"Schianto",bonus:3,damage:"1d6+1"}],
      "Lento ma ostinato: a volte resta in piedi anche a 0 PV (tiro salvezza su COS)."),
    mon("Lupo","Bestia media","1/4",13,11,12,"#7a4a8c",
      {FOR:12,DES:15,COS:12,INT:3,SAG:12,CAR:6},[],
      [{name:"Morso",bonus:4,damage:"2d4+2"}],
      "Vantaggio agli attacchi se un alleato è vicino alla preda; il morso può atterrare."),
    mon("Ragno gigante","Bestia grande","1",14,26,9,"#2f7d74",
      {FOR:14,DES:16,COS:12,INT:2,SAG:11,CAR:4},[],
      [{name:"Morso velenoso",bonus:5,damage:"1d8+3"},{name:"Ragnatela",bonus:5,damage:"1d4"}],
      "Si arrampica ovunque; la ragnatela trattiene (TS su FOR per liberarsi)."),
    mon("Cultista","Umanoide medio","1/8",12,9,9,"#a03a5c",
      {FOR:11,DES:12,COS:10,INT:10,SAG:11,CAR:10},[],
      [{name:"Scimitarra",bonus:3,damage:"1d6+1"}],
      "Fanatico: non si arrende e protegge il rito a costo della vita."),
    mon("Bandito","Umanoide medio","1/8",12,11,9,"#c14e12",
      {FOR:11,DES:12,COS:12,INT:10,SAG:10,CAR:10},[],
      [{name:"Scimitarra",bonus:3,damage:"1d6+1"},{name:"Balestra leggera",bonus:3,damage:"1d8+1"}],
      "Preferisce l'imboscata; se le cose girano male, tratta o fugge."),
    mon("Cavaliere","Umanoide medio","3",18,52,9,"#38618c",
      {FOR:16,DES:11,COS:14,INT:11,SAG:11,CAR:15},["COS","SAG"],
      [{name:"Spadone",bonus:5,damage:"2d6+3"},{name:"Balestra pesante",bonus:2,damage:"1d10"}],
      "Due attacchi con lo spadone; comanda i soldati vicini.",3),
    mon("Capo orco","Umanoide medio","4",16,93,9,"#b44d18",
      {FOR:18,DES:12,COS:18,INT:11,SAG:11,CAR:16},["FOR","COS"],
      [{name:"Ascia bipenne",bonus:6,damage:"1d12+4"},{name:"Giavellotto",bonus:6,damage:"1d6+4"}],
      "Due attacchi; urla ordini che fanno attaccare subito un alleato vicino.",3),
    mon("Strega","Umanoide medio","3",13,45,9,"#7a4a8c",
      {FOR:8,DES:14,COS:13,INT:15,SAG:14,CAR:16},["INT","SAG"],
      [{name:"Dardo di brace",bonus:5,damage:"2d6+3"},{name:"Artigli",bonus:4,damage:"1d6+2"}],
      "Incantesimi a volontà: luce, mano magica. Sa volare a cavallo di una scopa.",3),
    mon("Giovane drago","Drago grande","6",18,136,12,"#b3352b",
      {FOR:19,DES:10,COS:17,INT:12,SAG:11,CAR:15},["DES","COS","SAG","CAR"],
      [{name:"Morso",bonus:7,damage:"2d10+4"},{name:"Artigli",bonus:7,damage:"2d6+4"},
       {name:"Soffio infuocato (cono)",bonus:0,damage:"10d6"}],
      "Soffio: cono di fuoco, TS su DES dimezza. Vola; orgoglioso e territoriale.",4)
  ];
}

/* [verbatim] v22ProvenanceFields — index.html:12487 */
function v22ProvenanceFields(raw){
  if(!raw || raw.homebrew !== true) return {};
  return { homebrew:true,
    provenance:String(raw.provenance || "Provenienza non dichiarata").slice(0,120),
    license:String(raw.license || "Licenza non dichiarata").slice(0,120) };
}

/* [verbatim] sanitizeMonster — index.html:12493 */
function sanitizeMonster(m, i){
  m = (m && typeof m === "object") ? m : {};
  var out = {
    id: typeof m.id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(m.id) ? m.id : uid(),
    name: sliceText(String(m.name || "").trim() || "Mostro", 60),
    type: String(m.type || "").slice(0,60),
    cr: String(m.cr == null ? "1" : m.cr).slice(0,12),
    ac: clamp(numField(m.ac, 12), 0, 40),
    hpMax: clamp(numField(m.hpMax, 10), 1, 9999),
    speed: clamp(numField(m.speed, 9), 0, 60),
    color: /^#[0-9a-f]{6}$/i.test(m.color||"") ? m.color : PALETTE[(i||0) % PALETTE.length],
    stats:{}, saveProf:{},
    profBonus: clamp(parseInt(m.profBonus,10) || 2, 2, 9),
    attacks: Array.isArray(m.attacks) ? m.attacks.slice(0,12).map(function(a){
      a = a || {};
      return { name:String(a.name || "Attacco").slice(0,50),
               bonus:clamp(numField(a.bonus, 0), -20, 20),
               damage:String(a.damage || "1d6").slice(0,30),
               note:String(a.note || "").slice(0,300) };
    }) : [],
    /* 2.1.0: scheda mostro modificabile in tutto */
    skills: String(m.skills || "").slice(0,600),
    senses: String(m.senses || "").slice(0,300),
    languages: String(m.languages || "").slice(0,300),
    resistances: String(m.resistances || "").slice(0,600),
    immunities: String(m.immunities || "").slice(0,600),
    vulnerabilities: String(m.vulnerabilities || "").slice(0,600),
    traits: String(m.traits || "").slice(0,6000)
  };
  STATS.forEach(function(s){
    out.stats[s.k] = clamp(intOr((m.stats||{})[s.k], 10), 1, 30);
    out.saveProf[s.k] = !!((m.saveProf||{})[s.k]);
  });
  Object.assign(out, v22ProvenanceFields(m));
  return out;
}

/* [verbatim] sanitizeCreature — index.html:12529 */
function sanitizeCreature(c, i){
  c = (c && typeof c === "object") ? c : {};
  var out = {
    id: typeof c.id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(c.id) ? c.id : uid(),
    monsterId: typeof c.monsterId === "string" ? c.monsterId : null,
    npcId: typeof c.npcId === "string" ? c.npcId : null,
    name: sliceText(c.name || "Creatura", 60),
    hp: numField(c.hp, 10),
    hpMax: clamp(numField(c.hpMax, 10), 1, 9999),
    ac: clamp(numField(c.ac, 12), 0, 40),
    color: /^#[0-9a-f]{6}$/i.test(c.color||"") ? c.color : PALETTE[(i||0) % PALETTE.length],
    conditions: Array.isArray(c.conditions)
      ? c.conditions.filter(function(x, i){
          return CONDITIONS.indexOf(x) >= 0 && c.conditions.indexOf(x) === i;
        }) : [],
    visible: c.visible !== false,
    conc: String(c.conc || "").slice(0, 80), /* concentrazione attiva */
    look3d: sanitizeLook3d(c.look3d),
    initMod: clamp(numField(c.initMod, 0), -10, 15),
    token:(function(){
      var t = (c.token && typeof c.token === "object") ? c.token : {};
      var tok = { x:isFinite(t.x) ? clamp(+t.x,-200,8200) : WORLD.w/2,
            y:isFinite(t.y) ? clamp(+t.y,-200,8200) : WORLD.h/2,
            rot:((numField(t.rot,0)%360)+360)%360,
            scalePct:clamp(numField(t.scalePct,100),40,300) };
      /* 4.3: posizione canonica token.loc {mapId,floorId,x,y,rot,
         scalePct}, come i personaggi: una creatura dentro un
         edificio resta dentro al reload e negli snapshot per piano.
         x/y sopra restano specchi canvas. Campagne 4.2.1 senza loc:
         migrazione a piano esterno (la mappa la assegna il tavolo). */
      if(typeof sanitizeTokenLoc43 === "function")
        tok.loc = sanitizeTokenLoc43(t.loc, tok);
      return tok;
    })()
  };
  out.hp = clamp(out.hp, 0, out.hpMax);
  if(typeof v22SanitizeLight==="function"){ out.light=v22SanitizeLight(c.light); out.elev=v22SanitizeElev(c.elev); }
  return out;
}

/* [verbatim] sanitizeNpc — index.html:12568 */
function sanitizeNpc(n, i){
  n = (n && typeof n === "object") ? n : {};
  var numOpt = function(v, lo, hi){
    if(v === null || v === undefined || v === "") return null;
    var x = numField(v, NaN);
    return isFinite(x) ? clamp(x, lo, hi) : null;
  };
  return {
    id: typeof n.id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(n.id) ? n.id : uid(),
    name: sliceText(String(n.name || "").trim() || "NPC", 60),
    role: String(n.role || "").slice(0, 80),
    attitude: ["amichevole","neutrale","ostile"].indexOf(n.attitude) >= 0
      ? n.attitude : "neutrale",
    look: String(n.look || "").slice(0, 600),
    want: String(n.want || "").slice(0, 200),
    tell: String(n.tell || "").slice(0, 200),
    leva: String(n.leva || "").slice(0, 300),
    secret: String(n.secret || "").slice(0, 2000),
    phrases: String(n.phrases || "").slice(0, 1000),
    notes: String(n.notes || "").slice(0, 2000),
    color: /^#[0-9a-f]{6}$/i.test(n.color || "")
      ? n.color : PALETTE[(i || 0) % PALETTE.length],
    ac: numOpt(n.ac, 0, 40),
    hpMax: numOpt(n.hpMax, 1, 9999),
    initMod: clamp(numField(n.initMod, 0), -10, 15),
    attack: {
      name: String((n.attack || {}).name || "").slice(0, 50),
      bonus: clamp(numField((n.attack || {}).bonus, 0), -20, 20),
      damage: String((n.attack || {}).damage || "").slice(0, 30)
    }
  };
}

/* [verbatim] sanitizeFog — index.html:12600 */
function sanitizeFog(raw){
  var out = { mode:"none", ops:[] };
  if(!raw || raw.mode !== "fog" || !Array.isArray(raw.ops)) return out;
  out.mode = "fog";
  raw.ops.slice(0,1500).forEach(function(op){
    if(!op || (op.op !== "reveal" && op.op !== "hide") || !op.shape) return;
    var s = op.shape, num = function(v){ return isFinite(v) ? clamp(+v,-4000,12000) : 0; };
    if(s.type === "rect"){
      out.ops.push({ op:op.op, shape:{ type:"rect", x:num(s.x), y:num(s.y),
        w:clamp(isFinite(s.w)?+s.w:0,0,12000), h:clamp(isFinite(s.h)?+s.h:0,0,12000) } });
    }else if(s.type === "cells" && Array.isArray(s.runs)){
      /* area chiusa rilevata (stanza da muri/porte): righe di celle */
      var runs = s.runs.slice(0, 4000).filter(function(r){
        return Array.isArray(r) && r.length >= 3 &&
          isFinite(r[0]) && isFinite(r[1]) && isFinite(r[2]);
      }).map(function(r){
        return [clamp(Math.round(r[0]), 0, 400),
                clamp(Math.round(r[1]), 0, 400),
                clamp(Math.round(r[2]), 0, 400)];
      }).filter(function(r){ return r[2] >= r[1]; });
      if(runs.length)
        out.ops.push({ op:op.op, shape:{ type:"cells",
          cell:clamp(numField(s.cell, 25), 4, 200), runs:runs } });
    }else{
      out.ops.push({ op:op.op, shape:{ type:"circle", x:num(s.x), y:num(s.y),
        r:clamp(isFinite(s.r)?+s.r:50,2,4000) } });
    }
  });
  return out;
}

/* [verbatim] sanitizeTemplates — index.html:12630 */
function sanitizeTemplates(raw){
  if(!Array.isArray(raw)) return [];
  return raw.slice(0,60).filter(function(t){
    return t && ["cerchio","cono","linea","quadrato"].indexOf(t.kind) >= 0;
  }).map(function(t){
    return { id: typeof t.id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(t.id) ? t.id : uid(),
             kind:t.kind,
             x:clamp(numField(t.x, WORLD.w/2), -4000, 12000),
             y:clamp(numField(t.y, WORLD.h/2), -4000, 12000),
             size:clamp(numField(t.size, 3), .5, 30),
             angle:((numField(t.angle, 0) % 360) + 360) % 360 };
  });
}

/* [verbatim] sanitizePins — index.html:12643 */
function sanitizePins(raw){
  if(!Array.isArray(raw)) return [];
  return raw.slice(0,200).filter(function(p){ return p && String(p.text||"").trim(); })
    .map(function(p){
      return { id: typeof p.id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(p.id) ? p.id : uid(),
               x:clamp(numField(p.x, WORLD.w/2), -4000, 12000),
               y:clamp(numField(p.y, WORLD.h/2), -4000, 12000),
               text:String(p.text).slice(0,120) };
    });
}

/* [verbatim] sanitizeMapEntry — index.html:12653 */
function sanitizeMapEntry(raw, i){
  raw = (raw && typeof raw === "object") ? raw : {};
  var map = sanitizeMap(raw.map, { type:"sketch", seed:20261225,
    name:"Mappa", image:"", w:WORLD.w, h:WORLD.h });
  var entry = {
    id: typeof raw.id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(raw.id) ? raw.id : uid(),
    name: String(raw.name || map.name || "Mappa").slice(0,80),
    map: map,
    drawing: sanitizeDrawing(raw.drawing),
    fog: sanitizeFog(raw.fog),
    templates: sanitizeTemplates(raw.templates),
    dmPins: sanitizePins(raw.dmPins)
  };
  /* 4.3: scena a piani in UN solo posto, entry.scene (fonte
     canonica). migrateEntryScene legge raw.scene e, in compatibilità
     con le campagne salvate dalle ondate precedenti, lo specchio
     raw.map.scene (già validato da sanitizeMap in map.scene); se
     mancano entrambi la costruisce da drawing/fog sanificati.
     Lo specchio viene poi tolto da map: niente entry.scene +
     entry.map.scene duplicati in campagna. */
  if(typeof Scene43 !== "undefined" && Scene43.migrateEntryScene){
    entry.scene = Scene43.migrateEntryScene({
      id: entry.id, name: entry.name, map: map, scene: raw.scene,
      drawing: entry.drawing, fog: entry.fog });
  }
  if(map && typeof map === "object") delete map.scene;
  /* 4.2: posizioni delle pedine ricordate per piano/mappa (opzionale,
     usato dalle mappe a piani con scale). */
  if(raw.tokenPositions && typeof raw.tokenPositions === "object" &&
     !Array.isArray(raw.tokenPositions)){
    var tp = {}, tpN = 0;
    Object.keys(raw.tokenPositions).slice(0, 300).forEach(function(k){
      if(tpN >= 300) return;
      var p = raw.tokenPositions[k];
      if(!p || typeof p !== "object" || !isFinite(+p.x) || !isFinite(+p.y)) return;
      tp[String(k).slice(0,80)] = {
        x: clamp(+p.x, -4000, 12000), y: clamp(+p.y, -4000, 12000)
      };
      tpN++;
    });
    if(tpN) entry.tokenPositions = tp;
  }
  return entry;
}

/* [verbatim] sanitizeDiceCustom — index.html:12698 */
function sanitizeDiceCustom(raw){
  if(!Array.isArray(raw)) return [];
  var hex = function(v, d){ return /^#[0-9a-f]{6}$/i.test(v || "") ? v : d; };
  return raw.slice(0, 40).map(function(d){
    d = (d && typeof d === "object") ? d : {};
    return {
      id: typeof d.id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(d.id) ? d.id : uid(),
      name: sliceText(String(d.name || "").trim() || "Finitura mia", 40),
      base: hex(d.base, "#3b2a8f"), ink: hex(d.ink, "#ffe9a8"),
      edge: hex(d.edge, "#c9a227"),
      opacity: clamp(isFinite(d.opacity) ? +d.opacity : 1, .35, 1),
      effect: ["glitter","marble","stars","ember","plain"].indexOf(d.effect) >= 0
        ? d.effect : "glitter",
      intensity: clamp(isFinite(d.intensity) ? +d.intensity : .6, 0, 1)
    };
  });
}

/* [verbatim] sanitizeDiary — index.html:12719 */
function sanitizeDiary(raw){
  if(!Array.isArray(raw)) return [];
  return raw.filter(function(e){
    return e && typeof e === "object" &&
      String(e.text || "").trim() !== "";
  }).slice(0,CAPS.diary).map(function(e){
    var at = isFinite(e.at) && +e.at > 0 ? +e.at : Date.now();
    return {
      id: typeof e.id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(e.id) ? e.id : uid(),
      at: at,
      session: sliceText(String(e.session || "").trim() || "Sessione senza titolo", 80),
      text: String(e.text || "").slice(0,4000),
      tags: String(e.tags || "").slice(0,200),
      people: String(e.people || "").slice(0,200),
      places: String(e.places || "").slice(0,200),
      createdAt: isFinite(e.createdAt) && +e.createdAt > 0 ? +e.createdAt : at,
      updatedAt: isFinite(e.updatedAt) && +e.updatedAt > 0 ? +e.updatedAt : at
    };
  });
}

/* [verbatim] sanitizeState — index.html:12739 */
function sanitizeState(raw){
  var s = defaultState();
  if(!raw || typeof raw !== "object") return s;
  if(Array.isArray(raw.characters) && raw.characters.length){
    s.characters = raw.characters.slice(0,24).map(sanitizeCharacter);
  }
  s.selectedId = raw.selectedId;
  if(!s.characters.some(function(c){ return c.id === s.selectedId; })) s.selectedId = s.characters[0].id;
  s.map = sanitizeMap(raw.map, s.map);
  s.baseBackup = raw.baseBackup ? sanitizeMap(raw.baseBackup, null) : null;
  s.drawing = sanitizeDrawing(raw.drawing);
  if(raw.grid) s.grid = { on: raw.grid.on !== false, size: clamp(numOr(raw.grid.size, 50), 25, 100) };
  if(["normale","vantaggio","svantaggio"].indexOf(raw.adv) >= 0) s.adv = raw.adv;
  s.diceCustom = sanitizeDiceCustom(raw.diceCustom);
  if(DICE_SETS.some(function(d){ return d.id === raw.diceSet; }) ||
     s.diceCustom.some(function(d){ return "custom:" + d.id === raw.diceSet; }))
    s.diceSet = raw.diceSet;
  s.autosaveOn = raw.autosaveOn !== false;
  s.spellFavs = Array.isArray(raw.spellFavs)
    ? raw.spellFavs.filter(function(x){ return typeof x === "string"; }).slice(0,80) : [];
  s.factions = Array.isArray(raw.factions)
    ? raw.factions.slice(0, 40).map(function(f){
        f = (f && typeof f === "object") ? f : {};
        var max = clamp(parseInt(f.max, 10) || 6, 2, 12);
        return {
          id: typeof f.id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(f.id) ? f.id : uid(),
          name: sliceText(String(f.name || "").trim() || "Fazione", 80),
          goal: String(f.goal || "").slice(0, 300),
          notes: String(f.notes || "").slice(0, 1000),
          clock: clamp(parseInt(f.clock, 10) || 0, 0, max),
          max: max,
          shared: f.shared === true
        };
      }) : [];
  s.loot = Array.isArray(raw.loot)
    ? raw.loot.slice(0, 100).map(function(it){
        it = (it && typeof it === "object") ? it : {};
        return {
          id: typeof it.id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(it.id) ? it.id : uid(),
          name: sliceText(String(it.name || "").trim() || "Oggetto", 80),
          price: clamp(numField(it.price, 0), 0, 9999999),
          qty: clamp(parseInt(it.qty, 10) || 1, 0, 999),
          note: String(it.note || "").slice(0, 300)
        };
      }) : [];
  s.diceSound = raw.diceSound !== false;
  s.diceShake = raw.diceShake === true;
  s.campaignName = String(raw.campaignName || "La cripta del braciere").slice(0,80);
  s.monsters = Array.isArray(raw.monsters)
    ? raw.monsters.slice(0,200).map(sanitizeMonster) : presetMonsters();
  s.selectedMonsterId = s.monsters.some(function(m){ return m.id === raw.selectedMonsterId; })
    ? raw.selectedMonsterId : (s.monsters.length ? s.monsters[0].id : null);
  s.creatures = Array.isArray(raw.creatures)
    ? raw.creatures.slice(0,120).map(sanitizeCreature) : [];
  s.npcs = Array.isArray(raw.npcs)
    ? raw.npcs.slice(0,200).map(sanitizeNpc) : [];
  s.selectedNpcId = s.npcs.some(function(n){ return n.id === raw.selectedNpcId; })
    ? raw.selectedNpcId : (s.npcs.length ? s.npcs[0].id : null);
  s.fog = sanitizeFog(raw.fog);
  s.templates = sanitizeTemplates(raw.templates);
  s.dmPins = sanitizePins(raw.dmPins);
  s.unit = raw.unit === "ft" ? "ft" : "m";
  s.encounter = {
    qty: (function(){
      var out = {}, q = raw.encounter && raw.encounter.qty;
      if(q && typeof q === "object" && !Array.isArray(q)){
        Object.keys(q).slice(0,200).forEach(function(k){
          if(/^[A-Za-z0-9_-]{1,64}$/.test(k))
            out[k] = clamp(parseInt(q[k],10) || 0, 0, 30);
        });
      }
      return out;
    })(),
    partyCount: clamp(intOr((raw.encounter||{}).partyCount, 4), 1, 12),
    partyLevel: clamp(intOr((raw.encounter||{}).partyLevel, 3), 1, 20)
  };
  if(Array.isArray(raw.maps) && raw.maps.length){
    s.maps = raw.maps.slice(0,40).map(sanitizeMapEntry);
    var active = s.maps.filter(function(m){ return m.id === raw.currentMapId; })[0];
    if(!active && raw.map){
      /* id attivo invalido ma mappa di lavoro presente: nuova voce per
         lei, senza sovrascrivere la prima della libreria al salvataggio.
         Passa da sanitizeMapEntry: scena canonica in entry.scene,
         niente specchio map.scene (4.3). */
      active = sanitizeMapEntry({ id:uid(), name:s.map.name, map:s.map,
                 drawing:s.drawing, fog:s.fog, templates:s.templates,
                 dmPins:s.dmPins });
      s.map = active.map; s.drawing = active.drawing; s.fog = active.fog;
      s.templates = active.templates; s.dmPins = active.dmPins;
      if(s.maps.length >= 40) s.maps = s.maps.slice(0, 39);
      s.maps.push(active);
    }
    if(!active) active = s.maps[0];
    s.currentMapId = active.id;
    if(!raw.map){
      /* livelli top-level presenti ma voce attiva vuota: non scartarli */
      var topHas = (s.drawing.objects.length || s.fog.ops.length ||
                    s.templates.length || s.dmPins.length);
      var actHas = ((active.drawing.objects || []).length ||
                    (active.fog.ops || []).length ||
                    (active.templates || []).length ||
                    (active.dmPins || []).length);
      if(topHas && !actHas){
        s.map = active.map;
        active.drawing = s.drawing; active.fog = s.fog;
        active.templates = s.templates; active.dmPins = s.dmPins;
      }else{
        s.map = active.map; s.drawing = active.drawing;
        s.fog = active.fog; s.templates = active.templates; s.dmPins = active.dmPins;
      }
    }
  }else{
    /* campagna senza libreria: la voce nasce da sanitizeMapEntry,
       così ha subito entry.scene e nessuno specchio map.scene */
    var entry = sanitizeMapEntry({ id:uid(), name:s.map.name, map:s.map,
                  drawing:s.drawing, fog:s.fog, templates:s.templates,
                  dmPins:s.dmPins });
    s.map = entry.map; s.drawing = entry.drawing; s.fog = entry.fog;
    s.templates = entry.templates; s.dmPins = entry.dmPins;
    s.maps = [entry];
    s.currentMapId = entry.id;
  }
  /* 4.3: la scena vive solo in entry.scene; la mappa di lavoro e il
     backup di base non ne portano una seconda copia */
  if(s.map && typeof s.map === "object") delete s.map.scene;
  if(s.baseBackup && typeof s.baseBackup === "object")
    delete s.baseBackup.scene;
  s.handouts = Array.isArray(raw.handouts) ? raw.handouts.slice(0,60)
    .filter(function(h){ return h && (String(h.title || "").trim() ||
      String(h.text || "").trim() || h.image); })
    .map(function(h){
      return { id: typeof h.id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(h.id) ? h.id : uid(),
               title: String(h.title || "Documento").slice(0, 100),
               text: String(h.text || "").slice(0, 4000),
               image: typeof h.image === "string" && h.image.length <= 1500000 &&
                 DATA_IMG_RE.test(h.image) ? h.image : "",
               shared: h.shared === true };
    }) : [];
  s.clock = (function(){
    var c = (raw.clock && typeof raw.clock === "object") ? raw.clock : {};
    return {
      day: clamp(parseInt(c.day, 10) || 1, 1, 99999),
      minutes: clamp(parseInt(c.minutes, 10) || 480, 0, 1439),
      timers: Array.isArray(c.timers) ? c.timers.slice(0,30)
        .filter(function(t){ return t && String(t.name || "").trim(); })
        .map(function(t){
          return { id: typeof t.id === "string" ? t.id.slice(0,64) : uid(),
                   name: String(t.name).slice(0, 80),
                   left: clamp(parseInt(t.left, 10) || 0, 0, 100000) };
        }) : []
    };
  })();
  s.diary = sanitizeDiary(raw.diary);
  s.prep = (typeof v22SanitizePrep === "function") ? v22SanitizePrep(raw.prep)
    : (raw.prep && typeof raw.prep === "object" ? raw.prep : null);
  s.homebrewSpells = Array.isArray(raw.homebrewSpells) ? raw.homebrewSpells.slice(0, 200) : [];
  s.tables = Array.isArray(raw.tables) ? raw.tables.slice(0, 60) : null;
  s.effects = Array.isArray(raw.effects) ? raw.effects.slice(0,40)
    .filter(function(e){ return e && String(e.name || "").trim(); })
    .map(function(e){
      return { id: typeof e.id === "string" ? e.id.slice(0,64) : uid(),
               name: String(e.name).slice(0,80),
               turns: clamp(parseInt(e.turns, 10) || 1, 1, 999) };
    }) : [];
  /* ID duplicati (file importati o copie vecchie) rigenerati: due
     pedine con lo stesso ID si muoverebbero come una sola */
  [s.characters, s.creatures, s.monsters, s.npcs, s.maps, s.templates, s.dmPins, s.diceCustom, s.diary, s.handouts,
   s.factions, s.loot, s.effects, (s.clock && s.clock.timers) || [],
   s.drawing.objects].forEach(function(list){
    var seen = {};
    (list || []).forEach(function(o){
      if(!o || typeof o !== "object") return;
      if(!o.id || seen[o.id]) o.id = uid();
      seen[o.id] = true;
    });
  });
  if(!s.characters.some(function(c){ return c.id === s.selectedId; }))
    s.selectedId = s.characters[0].id;
  s.initiative = sanitizeInitiative(raw.initiative, s.characters, s.creatures);
  s.sessionNotes = String(raw.sessionNotes || "").slice(0,6000);
  if(Array.isArray(raw.history)){
    s.history = raw.history.slice(0,60).filter(function(h){ return h && isFinite(h.total); }).map(function(h){
      var dice = Array.isArray(h.dice) ? h.dice.slice(0,200).filter(function(d){
        return d && isFinite(d.sides) && isFinite(d.value);
      }).map(function(d){
        return { sides:+d.sides, value:+d.value, sign:d.sign<0?-1:1,
                 state:["tenuto","scartato"].indexOf(d.state)>=0 ? d.state : "" };
      }) : [];
      return { id: typeof h.id==="string"?h.id:uid(), time:+h.time||Date.now(),
               label:String(h.label||"").slice(0,120),
               name:String(h.name||"").slice(0,80),
               important: h.important === true,
               formula:String(h.formula||"").slice(0,60),
               detail:String(h.detail||"").slice(0,4000), total:+h.total,
               kind: h.kind === "iniziativa" ? "iniziativa" : "",
               nat: isFinite(h.nat)?+h.nat:null, dice:dice };
    });
  }
  return s;
}

/* [verbatim] parseCampaignText — index.html:20806 */
function parseCampaignText(text){
  var data;
  try{ data = JSON.parse(text); }
  catch(e){ throw new Error("Il file non è un JSON leggibile: non sembra una campagna di Braciere."); }
  if(!data || typeof data !== "object")
    throw new Error("Il file è vuoto o non contiene una campagna di Braciere.");
  if(data.kind === "personaggio" && data.character)
    return { kind:"personaggio", character:data.character };
  if(data.app === "braciere" && "formatVersion" in data){
    if(typeof data.formatVersion !== "number" || !isFinite(data.formatVersion))
      throw new Error("File .braciere danneggiato: versione del formato illeggibile.");
    if(data.formatVersion > 1)
      throw new Error("Questa campagna usa un formato più recente (versione " +
        data.formatVersion + "): aggiorna Braciere per aprirla.");
    if(!data.state || !Array.isArray(data.state.characters))
      throw new Error("File .braciere danneggiato: manca lo stato della campagna.");
    return { kind:"campagna", name:String(data.name || "Campagna"), state:data.state };
  }
  /* vecchio export del tavolo o stato grezzo */
  var raw = data.state && Array.isArray(data.state.characters) ? data.state
          : (Array.isArray(data.characters) ? data : null);
  if(raw) return { kind:"campagna",
                     name:String(raw.campaignName || "Campagna importata"), state:raw };
  throw new Error("File non riconosciuto: serve un file .braciere o un vecchio export di Braciere.");
}

module.exports = { configure: configure, profBonus: profBonus, statMod: statMod, defaultCharacters: defaultCharacters, defaultState: defaultState, numField: numField, sliceText: sliceText, capReached: capReached, sanitizeLook3d: sanitizeLook3d, sanitizeCharacter: sanitizeCharacter, sanitizeDrawing: sanitizeDrawing, sanitizeMap: sanitizeMap, sanitizeInitiative: sanitizeInitiative, presetMonsters: presetMonsters, sanitizeMonster: sanitizeMonster, sanitizeCreature: sanitizeCreature, sanitizeNpc: sanitizeNpc, sanitizeFog: sanitizeFog, sanitizeTemplates: sanitizeTemplates, sanitizePins: sanitizePins, sanitizeMapEntry: sanitizeMapEntry, sanitizeDiceCustom: sanitizeDiceCustom, sanitizeDiary: sanitizeDiary, sanitizeState: sanitizeState, parseCampaignText: parseCampaignText, v22SanitizeLight: v22SanitizeLight, v22SanitizeElev: v22SanitizeElev };

})(_reg["state.js"], _reg["state.js"].exports, _require);
_reg["combat.js"] = { exports: {} };
(function (module, exports, require) {
/* GENERATO da tools/extract.js — non modificare a mano.
   I blocchi marcati [verbatim] sono copiati carattere per carattere da
   dist/braciere.html; header/footer sono il confine del modulo. */
/* combat: iniziativa/turni, HP, totali di abilità/TS.
   Lo stato è iniettato con configure({state}); gli effetti UI del
   sorgente (save/render/toast/selezione) sono stub sostituibili via
   configure({hooks:{...}}): di default non fanno nulla, così la logica
   di combattimento è testabile senza DOM. window è un oggetto locale. */
const _core = require("./core.js");
const _state = require("./state.js");
var clamp = _core.clamp, uid = _core.uid, CAPS = _core.CAPS;
var SKILLS = _core.SKILLS;
var statMod = _state.statMod, profBonus = _state.profBonus;
var numField = _state.numField, capReached = _state.capReached;
var state = null;
var window = {};
var selectedTokenRef = null;
var _hooks = {};
function _hook(name) {
  return function () {
    if (_hooks[name]) return _hooks[name].apply(null, arguments);
  };
}
var save = _hook("save"), renderTokens = _hook("renderTokens");
var renderInitiative = _hook("renderInitiative");
var renderCharChips = _hook("renderCharChips");
var renderTokenQuick = _hook("renderTokenQuick");
var updateDerived = _hook("updateDerived");
var showGlobalToast = _hook("showGlobalToast");
var selectCharacter = _hook("selectCharacter");
var centerOnToken = _hook("centerOnToken");
function configure(deps) {
  if (!deps) return;
  if (deps.state) state = deps.state;
  if (deps.hooks) _hooks = deps.hooks;
  if ("selectedTokenRef" in deps) selectedTokenRef = deps.selectedTokenRef;
}

/* [verbatim] sortedInitiative — index.html:17634 */
function sortedInitiative(){
  var entries = (state.initiative && Array.isArray(state.initiative.entries))
    ? state.initiative.entries : [];
  return entries.slice().sort(function(a,b){
    return b.init - a.init ||
      String(a.name || "").localeCompare(String(b.name || ""), "it");
  });
}

/* [verbatim] removeInitiativeEntries — index.html:17645 */
function removeInitiativeEntries(pred){
  var order = sortedInitiative();
  var activeIdx = order.map(function(e){ return e.id; })
    .indexOf(state.initiative.activeId);
  var removedActive = activeIdx >= 0 && pred(order[activeIdx]);
  var successor = null, wrapped = false;
  if(removedActive){
    for(var i = activeIdx + 1; i < order.length; i++)
      if(!pred(order[i])){ successor = order[i]; break; }
    if(!successor)
      for(var j = 0; j < activeIdx; j++)
        if(!pred(order[j])){ successor = order[j]; wrapped = true; break; }
  }
  state.initiative.entries = state.initiative.entries.filter(function(e){
    return !pred(e);
  });
  if(removedActive){
    state.initiative.activeId = successor ? successor.id : null;
    if(successor && wrapped)
      state.initiative.round = Math.min(9999, (state.initiative.round || 1) + 1);
  }else if(!state.initiative.entries.some(function(e){
             return e.id === state.initiative.activeId; })){
    var rest = sortedInitiative();
    state.initiative.activeId = rest.length ? rest[0].id : null;
  }
}

/* [verbatim] upsertInitiative — index.html:17671 */
function upsertInitiative(c, total){
  var e = state.initiative.entries.filter(function(x){ return x.charId === c.id; })[0];
  if(e){ e.init = total; e.name = c.name; }
  else if(capReached(state.initiative.entries, CAPS.initiative, "ingressi in iniziativa")){
    return null;
  }else{
    e = { id:uid(), charId:c.id, name:c.name, init:total,
          hp:c.hp, hpMax:c.hpMax, ac:c.ac };
    state.initiative.entries.push(e);
  }
  if(!state.initiative.activeId) state.initiative.activeId = e.id;
  return e;
}

/* [verbatim] nextTurn — index.html:17830 */
function nextTurn(){
  var order = sortedInitiative();
  if(!order.length){
    showGlobalToast("Nessuno in iniziativa: tira per il gruppo o aggiungi un avversario prima di passare il turno.", true);
    return;
  }
  var idx = order.map(function(e){ return e.id; }).indexOf(state.initiative.activeId);
  var hadActive = idx >= 0;
  idx++;
  if(idx >= order.length){ idx = 0; state.initiative.round = Math.min(9999, (state.initiative.round || 1) + 1); }
  /* condizioni a scadenza: scalano a fine turno di chi le subisce
     (solo se un turno era davvero attivo) */
  var prev = hadActive ? order[(idx - 1 + order.length) % order.length] : null;
  if(prev && prev.condRounds){
    var prevEnt = prev.charId
      ? state.characters.filter(function(x){ return x.id === prev.charId; })[0]
      : prev.creatureId
        ? state.creatures.filter(function(x){ return x.id === prev.creatureId; })[0]
        : null;
    var expiredConds = [];
    Object.keys(prev.condRounds).forEach(function(cn){
      if(prev.condRounds[cn] > 0){
        prev.condRounds[cn]--;
        if(prev.condRounds[cn] <= 0){
          expiredConds.push(cn);
          delete prev.condRounds[cn];
          if(prevEnt && prevEnt.conditions)
            prevEnt.conditions = prevEnt.conditions.filter(function(x){
              return x !== cn;
            });
        }
      }
    });
    if(expiredConds.length){
      showGlobalToast("Condizione scaduta per " +
        (prevEnt ? prevEnt.name : prev.name) + ": " +
        expiredConds.join(", ") + ".");
      renderTokens();
    }
  }
  var e = order[idx];
  state.initiative.activeId = e.id;
  e.react = false; /* reazione ricaricata */
  if(e.legMax) e.leg = e.legMax; /* azioni leggendarie ricaricate */
  if(Array.isArray(state.effects) && state.effects.length){
    var expired = [];
    state.effects.forEach(function(ef){ ef.turns--; if(ef.turns <= 0) expired.push(ef.name); });
    state.effects = state.effects.filter(function(ef){ return ef.turns > 0; });
    if(expired.length)
      showGlobalToast("Effetto scaduto: " + expired.join(", ") + ".");
    if(typeof window.__braciereRenderEffects === "function")
      window.__braciereRenderEffects();
  }
  save(); renderInitiative();
  if(e.charId){
    var c = state.characters.filter(function(x){ return x.id === e.charId; })[0];
    if(c){ selectCharacter(c.id, false); centerOnToken(c); }
  }else if(e.creatureId){
    var cr = state.creatures.filter(function(x){ return x.id === e.creatureId; })[0];
    if(cr){
      if(typeof selectedTokenRef !== "undefined")
        selectedTokenRef = { kind:"creature", id:cr.id };
      renderTokens(); centerOnToken(cr);
    }
  }
}

/* [verbatim] applyHp — index.html:20324 */
function applyHp(kind, obj, delta){
  if(!isFinite(delta)) return;
  var hpBefore = numField(obj.hp, 0);
  obj.hp = clamp(hpBefore + delta, 0, obj.hpMax);
  var dealt = hpBefore - obj.hp;
  if(dealt > 0 && obj.conc){
    /* cockpit: TS concentrazione CD max(10, metà danno) */
    var dc = Math.max(10, Math.floor(dealt / 2));
    window.__bracierePendingConc = { kind:kind, id:obj.id, dc:dc };
    showGlobalToast(obj.name + " subisce " + dealt + " danni mentre si " +
      "concentra su «" + obj.conc + "»: TS su COS CD " + dc +
      " o perde la concentrazione. Pulsante nella barra pedina per tirare.");
  }
  if(obj.hp <= 0 && obj.conc){
    obj.conc = "";
    if(window.__bracierePendingConc &&
       window.__bracierePendingConc.id === obj.id)
      window.__bracierePendingConc = null;
  }
  if(kind === "creature"){
    state.initiative.entries.forEach(function(en){
      if(en.creatureId === obj.id){ en.hp = obj.hp; en.hpMax = obj.hpMax; }
    });
  }
  save(); renderTokens(); renderInitiative();
  if(kind === "char"){
    renderCharChips();
    if(obj.id === state.selectedId) updateDerived();
  }
  renderTokenQuick();
}

/* [verbatim] lastDamageRoll — index.html:20355 */
function lastDamageRoll(){
  var found = (state.history || []).filter(function(h){
    return h && h.kind !== "iniziativa" &&
      !/^iniziativa\b/i.test(String(h.label || ""));
  })[0];
  return found || null;
}

/* [verbatim] lastRollTotal — index.html:20362 */
function lastRollTotal(){
  var h = lastDamageRoll();
  return h ? h.total : null;
}

/* [verbatim] skillTotal — index.html:16367 */
function skillTotal(c, name){
  var sk = SKILLS.filter(function(s){ return s[0] === name; })[0];
  return statMod(c.stats[sk[1]]) + (c.skillProf[name] ? profBonus(c.level) : 0);
}

/* [verbatim] saveTotal — index.html:16371 */
function saveTotal(c, k){
  return statMod(c.stats[k]) + (c.saveProf[k] ? profBonus(c.level) : 0);
}

module.exports = { configure: configure, sortedInitiative: sortedInitiative, removeInitiativeEntries: removeInitiativeEntries, upsertInitiative: upsertInitiative, nextTurn: nextTurn, applyHp: applyHp, lastDamageRoll: lastDamageRoll, lastRollTotal: lastRollTotal, skillTotal: skillTotal, saveTotal: saveTotal };

})(_reg["combat.js"], _reg["combat.js"].exports, _require);
_reg["snapshot.js"] = { exports: {} };
(function (module, exports, require) {
/* GENERATO da tools/extract.js — non modificare a mano.
   I blocchi marcati [verbatim] sono copiati carattere per carattere da
   dist/braciere.html; header/footer sono il confine del modulo. */
/* snapshot: costruzione dello snapshot giocatori lato DM (buildPlayer-
   Snapshot: cosa NON deve trapelare) e sanitize lato giocatore
   (sanitizeSnapshot: cosa un client accetta da un DM ostile/guasto).
   Stato iniettato con configure({state}). */
const _core = require("./core.js");
const _state = require("./state.js");
const _combat = require("./combat.js");
var clamp = _core.clamp, DATA_IMG_RE = _core.DATA_IMG_RE;
var deepClone = _core.deepClone;
var sanitizeLook3d = _state.sanitizeLook3d;
var sortedInitiative = _combat.sortedInitiative;
var Scene43 = require("../src/js/scene43.js");
var state = null;
function configure(deps) { if (deps && deps.state) state = deps.state; }

/* [verbatim] findEntity — index.html:20305 */
function findEntity(kind, id){
  var list = kind === "creature" ? state.creatures : state.characters;
  if(!Array.isArray(list)) return null;
  return list.filter(function(x){ return x && x.id === id; })[0] || null;
}

/* [verbatim] allEntities — index.html:20310 */
function allEntities(){
  var chars = Array.isArray(state.characters) ? state.characters : [];
  var creatures = Array.isArray(state.creatures) ? state.creatures : [];
  return chars.map(function(c){ return { kind:"char", obj:c }; })
    .concat(creatures.map(function(c){ return { kind:"creature", obj:c }; }));
}

/* [verbatim] pointInShape — index.html:21240 */
function pointInShape(p, shape){
  if(shape.type === "cells"){
    var cell = shape.cell || 25;
    var row = Math.floor(p.y / cell), col = Math.floor(p.x / cell);
    return (shape.runs || []).some(function(r){
      return r[0] === row && col >= r[1] && col <= r[2];
    });
  }
  if(shape.type === "rect")
    return p.x >= shape.x && p.x <= shape.x + shape.w &&
           p.y >= shape.y && p.y <= shape.y + shape.h;
  return Math.hypot(p.x - shape.x, p.y - shape.y) <= shape.r;
}

/* [verbatim] pointFogged — index.html:21253 */
function pointFogged(p, fog){
  fog = fog || state.fog;
  if(!fog || fog.mode !== "fog") return false;
  var fogged = true;
  (Array.isArray(fog.ops) ? fog.ops : []).forEach(function(op){
    if(op && op.shape && pointInShape(p, op.shape)) fogged = op.op === "hide";
  });
  return fogged;
}

/* [verbatim] pendingPlayerSnapshotOpts43 — index.html:22539 */
var pendingPlayerSnapshotOpts43 = null;

/* [verbatim] sceneSnapCache43 — index.html:22540 */
var sceneSnapCache43 = { scene:null, mapId:"", floorId:"", key:"", snap:null };

/* [verbatim] tokenLoc43 — index.html:22541 */
function tokenLoc43(obj, fallbackMapId){
  var tok = (obj && obj.token) || {};
  var loc = tok.loc && typeof tok.loc === "object" ? tok.loc : null;
  return {
    mapId: (loc && loc.mapId) || fallbackMapId || null,
    floorId: (loc && loc.floorId) || "esterno",
    x: loc && isFinite(loc.x) ? +loc.x : (isFinite(tok.x) ? tok.x : 0),
    y: loc && isFinite(loc.y) ? +loc.y : (isFinite(tok.y) ? tok.y : 0)
  };
}

/* [verbatim] scene43OfEntry — index.html:22551 */
function scene43OfEntry(entry){
  if(!entry || typeof Scene43 === "undefined") return null;
  if(entry.scene) return entry.scene;
  if(entry.map && entry.map.scene) return entry.map.scene;
  if(Scene43.migrateEntryScene){
    entry.scene = Scene43.migrateEntryScene(entry);
    return entry.scene;
  }
  return null;
}

/* [verbatim] cachedSceneSnap43 — index.html:22561 */
function cachedSceneSnap43(scene, mapId, floorId){
  var floor = Scene43.floorById(scene, floorId);
  var key = [scene.elements ? scene.elements.length : 0,
             scene.structures ? scene.structures.length : 0,
             scene.floors ? scene.floors.length : 0,
             floor && floor.fog && floor.fog.ops ? floor.fog.ops.length : 0
            ].join(":");
  var c = sceneSnapCache43;
  if(c.scene === scene && c.mapId === mapId && c.floorId === floorId &&
     c.key === key && c.snap) return c.snap;
  var snap = Scene43.snapshotSceneForPlayer(scene, { floorId:floorId });
  if(snap){
    /* strutture pubbliche, non grezze: via l'elenco degli altri
       piani della struttura; elementi: via le destinazioni dei
       portali (il giocatore vede la porta, non dove porta) */
    (snap.structures || []).forEach(function(st){ delete st.floorIds; });
    (snap.elements || []).forEach(function(el){
      if(el.portal){ delete el.portal.toFloorId; delete el.portal.toMapId; }
    });
  }
  sceneSnapCache43 = { scene:scene, mapId:mapId, floorId:floorId,
                       key:key, snap:snap };
  return snap;
}

/* [verbatim] resolvePlayerView43 — index.html:22585 */
function resolvePlayerView43(opts){
  var dmMapId = state.currentMapId || null;
  var dmFloorId = typeof activeFloorId !== "undefined" && activeFloorId
    ? activeFloorId : "esterno";
  var targetMapId = dmMapId, targetFloorId = dmFloorId;
  if(opts && opts.charId){
    var ch = (state.characters || []).filter(function(c){
      return c && c.id === opts.charId; })[0];
    if(ch){
      var loc = tokenLoc43(ch, dmMapId);
      targetMapId = loc.mapId; targetFloorId = loc.floorId;
    }
  }else if(opts && opts.loc){
    targetMapId = opts.loc.mapId || dmMapId;
    targetFloorId = opts.loc.floorId || "esterno";
  }else if(opts && (opts.floorId || opts.mapId)){
    targetMapId = opts.mapId || dmMapId;
    targetFloorId = opts.floorId || "esterno";
  }
  var maps = Array.isArray(state.maps) ? state.maps : [];
  var entry = maps.filter(function(m){ return m && m.id === targetMapId; })[0] ||
              maps.filter(function(m){ return m && m.id === dmMapId; })[0] ||
              maps[0] || null;
  var view = { entry:entry, mapId:entry ? entry.id : dmMapId,
               floorId:targetFloorId, dmMapId:dmMapId,
               dmFloorId:dmFloorId, scene:null, sceneSnap:null,
               floor:null, offset:{ x:0, y:0 }, legacy:true,
               isDmFocus:false };
  if(!entry || typeof Scene43 === "undefined") return view;
  if(entry.id !== targetMapId){
    /* mappa del giocatore non più in libreria: focus DM */
    targetFloorId = dmFloorId; view.floorId = targetFloorId;
  }
  var scene = scene43OfEntry(entry);
  if(!scene) return view;
  if(!Scene43.floorById(scene, targetFloorId) &&
     Scene43.materializeStructure){
    /* piano pigro non ancora materializzato: crealo ora, altrimenti
       il giocatore dentro riceverebbe l'esterno */
    var owner = (scene.structures || []).filter(function(st){
      return (st.floorIds || []).indexOf(targetFloorId) >= 0; })[0];
    if(owner){
      scene = Scene43.materializeStructure(scene, owner.id);
      entry.scene = scene;
    }
  }
  if(!Scene43.floorById(scene, targetFloorId)){
    if(entry.id === dmMapId && Scene43.floorById(scene, dmFloorId)){
      targetFloorId = dmFloorId; view.floorId = targetFloorId;
    }else return view;
  }
  view.scene = scene;
  view.sceneSnap = cachedSceneSnap43(scene, entry.id, targetFloorId);
  if(!view.sceneSnap) return view;
  view.floor = view.sceneSnap.floor;
  view.floorId = view.floor.id;
  view.offset = { x:view.floor.x || 0, y:view.floor.y || 0 };
  view.legacy = false;
  view.isDmFocus = entry.id === dmMapId && view.floorId === dmFloorId;
  return view;
}

/* [verbatim] publicDrawingObject43 — index.html:22648 */
function publicDrawingObject43(o){
  if(!o || o.hidden === true || o.secret === true) return null;
  if(o.type === "oggetto" && o.kind === "trappola") return null;
  if(o.type === "etichetta" && o.secret) return null;
  var out = { id:o.id, type:o.type };
  ["x","y","w","h","width","dir","size","open","kind","text",
   "rot","lvl","col","mat","label"].forEach(function(k){
    if(o[k] !== undefined) out[k] = o[k];
  });
  if(Array.isArray(o.points))
    out.points = o.points.map(function(p){ return [p[0], p[1]]; });
  return out;
}

/* [verbatim] drawingVisibleInFog43 — index.html:22661 */
function drawingVisibleInFog43(o, fog){
  if(!fog || fog.mode !== "fog") return true;
  if(o.type === "stanza")
    return ![[o.x,o.y],[o.x+o.w,o.y],[o.x,o.y+o.h],
             [o.x+o.w,o.y+o.h],[o.x+o.w/2,o.y+o.h/2]]
      .every(function(p){ return pointFogged({x:p[0],y:p[1]}, fog); });
  if((o.type === "muro" || o.type === "corridoio") &&
     Array.isArray(o.points) && o.points.length)
    return !o.points.every(function(p){
      return pointFogged({ x:p[0], y:p[1] }, fog); });
  if(o.type === "porta"){
    var ang=(o.rot ? o.rot : (o.dir==="v"?90:0))*Math.PI/180;
    var nx=-Math.sin(ang), ny=Math.cos(ang), off=(o.size||50)*.38;
    return [[o.x,o.y],[o.x+nx*off,o.y+ny*off],
            [o.x-nx*off,o.y-ny*off]]
      .some(function(pt){
        return !pointFogged({x:pt[0],y:pt[1]}, fog);
      });
  }
  return !pointFogged({ x:o.x, y:o.y }, fog);
}

/* [verbatim] offsetFog43 — index.html:20405 */
function offsetFog43(fog, dx, dy){
  var out = deepClone(fog || { mode:"none", ops:[] });
  if((!dx && !dy) || out.mode !== "fog") return out;
  (out.ops || []).forEach(function(op){
    var sh = op && op.shape; if(!sh) return;
    if(sh.type === "rect" || sh.type === "circle"){ sh.x += dx; sh.y += dy; }
    /* shape "cells": griglia locale del piano, non traslabile in
       generale; resta com'è (documentato nel report 4.3) */
  });
  return out;
}

/* [verbatim] drawingForView43 — index.html:22691 */
function drawingForView43(view){
  if(view.legacy || view.isDmFocus){
    /* piano del DM: disegno vivo dell'editor, filtrato come sempre */
    var objs = (state.drawing && Array.isArray(state.drawing.objects))
      ? state.drawing.objects : [];
    return objs.filter(function(o){
      return o && drawingVisibleInFog43(o, state.fog);
    }).map(publicDrawingObject43).filter(Boolean);
  }
  /* altro piano: elementi già filtrati da snapshotSceneForPlayer
     (segreti, nascosti e nebbia del piano), proiettati in legacy
     e traslati sull'impronta come nella vista DM */
  var drawing = Scene43.elementsToDrawing(
    { elements:view.sceneSnap.elements }, view.floorId);
  return drawing.objects.map(function(o){
    var c = Object.assign({}, o);
    if(isFinite(c.x)) c.x += view.offset.x;
    if(isFinite(c.y)) c.y += view.offset.y;
    if(Array.isArray(c.points))
      c.points = c.points.map(function(p){
        return [p[0] + view.offset.x, p[1] + view.offset.y]; });
    return publicDrawingObject43(c);
  }).filter(Boolean);
}

/* [verbatim] buildPlayerSnapshot — index.html:22715 */
function buildPlayerSnapshot(opts){
  installSessionPersonalizeFloor43();
  var view = resolvePlayerView43(opts || pendingPlayerSnapshotOpts43);
  var entryMap = (view.entry && view.entry.map) || state.map || {};
  var map = view.legacy ? (state.map || {}) : entryMap;
  var grid = state.grid || {};
  var initiativeState = state.initiative || {};
  var fogLocal = view.legacy ? state.fog
    : (view.floor && view.floor.fog) || { mode:"none", ops:[] };
  var entityOnView = function(ent){
    if(!ent) return false;
    if(view.legacy) return true;
    var loc = tokenLoc43(ent, view.dmMapId);
    return loc.mapId === view.mapId && loc.floorId === view.floorId;
  };
  var entityFogged = function(ent){
    var tok = (ent && ent.token) || {};
    if(view.legacy || view.isDmFocus)
      return pointFogged({ x:tok.x, y:tok.y }, state.fog);
    var loc = tokenLoc43(ent, view.dmMapId);
    return pointFogged({ x:loc.x, y:loc.y }, fogLocal);
  };
  var tokens = allEntities().filter(function(e){
    return e.obj && e.obj.visible !== false &&
      entityOnView(e.obj) && !entityFogged(e.obj);
  }).map(function(e){
    var o = e.obj, tok = o.token || {};
    var loc = tokenLoc43(o, view.dmMapId);
    var pos = (view.legacy || view.isDmFocus)
      ? { x:isFinite(tok.x) ? tok.x : 0, y:isFinite(tok.y) ? tok.y : 0 }
      : { x:loc.x + view.offset.x, y:loc.y + view.offset.y };
    var lf = typeof v22SnapshotTokenFields === "function"
      ? v22SnapshotTokenFields(o, state.clock) : null;
    return {
      /* 3.2: id anche delle creature VISIBILI (nascoste/sotto nebbia
         sono già escluse sopra): serve a indicare il bersaglio.
         È un id opaco, nessun dato segreto. */
      id: String(o.id || ""),
      name: String(o.name || ""), color: o.color,
      x: pos.x, y: pos.y,
      /* luce/elevazione della pedina visibile (come il wrapper
         light-mobile, ma per id e anche sugli altri piani) */
      elev: lf ? lf.elev : undefined,
      light: lf ? lf.light : undefined,
      portrait: e.kind === "char" && o.portrait && DATA_IMG_RE.test(o.portrait) ? o.portrait : "",
      hpPct: e.kind === "char" && o.hpMax ? Math.round(clamp(o.hp / o.hpMax * 100, 0, 100)) : null,
      hpBand: e.kind === "char" ? null :
        (o.hp <= 0 ? "sconfitto" : o.hp / Math.max(1, o.hpMax) <= .3 ? "grave" :
         o.hp / Math.max(1, o.hpMax) <= .6 ? "ferito" : "sano"),
      conditions: Array.isArray(o.conditions) ? o.conditions.slice() : [],
      defeated: o.hp <= 0,
      /* aspetto 3D scelto dal DM (modello/arma/colori): solo pedine
         già visibili, campi sanificati, nessun segreto */
      look3d: (function(){
        var look = sanitizeLook3d(o.look3d) || {};
        var aura = o.look3d && o.look3d.aura;
        if(aura && ["anello","fiamme","freddo","veleno","sacro",
                    "ombra","arcano"].indexOf(aura.kind) >= 0){
          var inten = parseFloat(aura.intensity);
          look.aura = { kind:aura.kind,
            color:/^#[0-9a-f]{6}$/i.test(aura.color || "")
              ? String(aura.color).toLowerCase() : "#ffb042",
            intensity:isFinite(inten)
              ? clamp(inten > 1 ? inten/100 : inten, 0, 1) : .7 };
        }
        return Object.keys(look).length ? look : undefined;
      })(),
      rot: ((tok.rot || 0) % 360 + 360) % 360,
      scalePct: clamp(tok.scalePct || 100, 40, 300),
      isChar: e.kind === "char"
    };
  });
  var entityHiddenForPlayers = function(ent){
    /* nascosta, su un'altra mappa/piano, o sotto la nebbia di
       QUESTO piano: iniziativa e cronologia non la nominano */
    if(!ent || ent.visible === false) return true;
    if(!entityOnView(ent)) return true;
    return entityFogged(ent);
  };
  var initiative = sortedInitiative().filter(function(en){
    /* nascosta se QUALSIASI entità collegata è nascosta */
    if(en.charId && entityHiddenForPlayers(findEntity("char", en.charId)))
      return false;
    if(en.creatureId &&
       entityHiddenForPlayers(findEntity("creature", en.creatureId)))
      return false;
    if(en.charId || en.creatureId) return true;
    return en.visible !== false;
  }).map(function(en){
    var name = en.name;
    if(en.charId){ var c = findEntity("char", en.charId); if(c) name = c.name; }
    if(en.creatureId){ var cr = findEntity("creature", en.creatureId); if(cr) name = cr.name; }
    return { name:String(name || ""), init:en.init,
             active:en.id === initiativeState.activeId };
  });
  var exterior = view.legacy || view.floorId === "esterno";
  var floorName = view.floor && view.floorId !== "esterno"
    ? view.floor.name : "";
  return {
    campaignName: state.campaignName || "Campagna",
    /* Fondale: immagine/schizzo solo all'esterno; dentro un piano
       il fondale è neutro (l'esterno non trapela). Il seme della
       scena non viaggia mai; map.seed resta solo per lo schizzo
       legacy/migrato, dove genera solo i tratti del fondale. */
    map: { type: exterior ? (map.type || "blank") : "blank",
           seed: exterior && (view.legacy ||
                   (view.sceneSnap && view.sceneSnap.kind === "natura"))
             ? map.seed : 0,
           name: (map.name || (view.sceneSnap && view.sceneSnap.name) ||
                  "Mappa") + (floorName ? " \u00b7 " + floorName : ""),
           image: exterior ? (map.image || "") : "",
           w: view.sceneSnap ? view.sceneSnap.w : map.w,
           h: view.sceneSnap ? view.sceneSnap.h : map.h },
    floor: view.floor ? { id:view.floor.id, name:view.floor.name,
                          level:view.floor.level } : null,
    scene: view.sceneSnap ? {
      v: view.sceneSnap.v, kind: view.sceneSnap.kind,
      name: view.sceneSnap.name, w: view.sceneSnap.w,
      h: view.sceneSnap.h, base: view.sceneSnap.base,
      floor: deepClone(view.sceneSnap.floor),
      structures: deepClone(view.sceneSnap.structures || [])
    } : null,
    drawing: { objects: drawingForView43(view) },
    fog: (view.legacy || view.isDmFocus)
      ? deepClone(state.fog || { mode:"none", ops: [] })
      : offsetFog43(fogLocal, view.offset.x, view.offset.y),
    /* sagome del DM: solo sul piano che sta guardando */
    templates: (view.legacy || view.isDmFocus)
      ? deepClone((Array.isArray(state.templates) ? state.templates : [])
          .filter(function(t){
            return t && !pointFogged({ x:t.x, y:t.y }, state.fog); }))
      : [],
    grid: { on:!!grid.on, size:grid.size || 50 },
    tokens: tokens,
    handouts: (Array.isArray(state.handouts) ? state.handouts : [])
      .filter(function(h){ return h.shared; })
      .map(function(h){ return { id:h.id, title:h.title, text:h.text,
                                 image:h.image || "" }; }),
    initiative: initiative,
    factions: (Array.isArray(state.factions) ? state.factions : [])
      .filter(function(f){ return f.shared; })
      .map(function(f){ return { name:f.name, goal:f.goal,
                                 clock:f.clock, max:f.max }; }),
    round: initiativeState.round || 1,
    history: (function(){
      /* nomi di creature nascoste o sotto nebbia: mai ai giocatori,
         nemmeno dentro etichetta/dettaglio di un tiro */
      var hiddenNames = [], visibleNames = {};
      (Array.isArray(state.creatures) ? state.creatures : []).forEach(function(cr){
        var tpl = (state.monsters || []).filter(function(m){
          return m.id === cr.monsterId;
        })[0];
        if(entityHiddenForPlayers(cr)){
          if(cr.name) hiddenNames.push(String(cr.name));
          /* nome del template solo se nessuna creatura VISIBILE lo porta:
             un Goblin in vista non diventa «Creatura nascosta» */
          if(tpl && tpl.name) hiddenNames.push("\u0001tpl:" + String(tpl.name));
        }else{
          if(cr.name) visibleNames[String(cr.name).toLowerCase()] = true;
          if(tpl && tpl.name) visibleNames[String(tpl.name).toLowerCase()] = true;
        }
      });
      (Array.isArray(state.characters) ? state.characters : []).forEach(function(c){
        if(entityHiddenForPlayers(c)){ if(c.name) hiddenNames.push(String(c.name)); }
        else if(c.name) visibleNames[String(c.name).toLowerCase()] = true;
      });
      /* NPC e schede mostro senza pedina visibile: un tiro dalla
         loro scheda non deve rivelarne il nome ai giocatori */
      (Array.isArray(state.npcs) ? state.npcs : []).forEach(function(n){
        var onMap = (state.creatures || []).some(function(cr){
          return cr.npcId === n.id && !entityHiddenForPlayers(cr); });
        if(!onMap && n.name) hiddenNames.push(String(n.name));
      });
      (Array.isArray(state.monsters) ? state.monsters : []).forEach(function(m){
        if(m.name && !visibleNames[String(m.name).toLowerCase()])
          hiddenNames.push(String(m.name));
      });
      var seenHidden = {};
      hiddenNames = hiddenNames.map(function(n){
        return n.indexOf("\u0001tpl:") === 0 ? n.slice(5) : n;
      }).filter(function(n){
        var k = n.toLowerCase();
        if(!n.trim() || seenHidden[k] || visibleNames[k]) return false;
        seenHidden[k] = true;
        return true;
      }).sort(function(a,b){ return b.length - a.length; });
      var escRe = function(t){
        return t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      };
      var anonymize = function(text){
        var out = String(text || "");
        hiddenNames.forEach(function(name){
          /* nome intero, senza distinzione di maiuscole */
          out = out.replace(new RegExp(
            "(^|[^A-Za-zÀ-ÿ0-9])" + escRe(name) +
            "(?=[^A-Za-zÀ-ÿ0-9]|$)", "gi"), "$1Creatura nascosta");
          var first = name.split(" ")[0];
          if(first && first !== name)
            out = out.replace(new RegExp(
              "(^|[^A-Za-zÀ-ÿ0-9])" + escRe(first) +
              "(?=[^A-Za-zÀ-ÿ0-9]|$)", "gi"), "$1Creatura nascosta");
        });
        return out;
      };
      return (Array.isArray(state.history) ? state.history : [])
        .slice(0, 6).map(function(h){
          h = h || {};
          return { total:h.total, label:anonymize(h.label),
                   name:anonymize(h.name || ""), important:!!h.important,
                   formula:h.formula, detail:anonymize(h.detail) };
        });
    })(),
    updatedAt: Date.now()
  };
}

/* [verbatim] buildPlayerSnapshotForPlayer43 — index.html:22935 */
function buildPlayerSnapshotForPlayer43(player){
  var charId = typeof player === "string" ? player
    : (player && player.charId) || "";
  var prev = pendingPlayerSnapshotOpts43;
  pendingPlayerSnapshotOpts43 = charId ? { charId:charId } : null;
  try{ return buildPlayerSnapshot(pendingPlayerSnapshotOpts43); }
  finally{ pendingPlayerSnapshotOpts43 = prev; }
}

/* [verbatim] installSessionPersonalizeFloor43 — index.html:22948 */
function installSessionPersonalizeFloor43(){
  if(typeof sessionPersonalize !== "function" ||
     sessionPersonalize.__floor43Wrapped) return;
  var orig = sessionPersonalize;
  var wrapped = function(player, snap){
    var mine = snap;
    try{ mine = buildPlayerSnapshotForPlayer43(player); }
    catch(e){ mine = snap; }
    return orig(player, mine);
  };
  wrapped.__floor43Wrapped = true;
  sessionPersonalize = wrapped;
}

/* [verbatim] playerViewsFingerprint43 — index.html:22965 */
function playerViewsFingerprint43(){
  try{
    var parts = [state.currentMapId || "",
      typeof activeFloorId !== "undefined" ? activeFloorId : ""];
    (Array.isArray(state.maps) ? state.maps : []).forEach(function(m){
      if(!m) return;
      var sc = m.scene || (m.map && m.map.scene);
      parts.push(m.id + ":" + (sc
        ? (sc.floors || []).map(function(f){
            return f.id + "/" + (f.fog && f.fog.ops ? f.fog.ops.length : 0);
          }).join(",") + ":" + (sc.elements || []).length
        : "-"));
    });
    allEntities().forEach(function(e){
      var o = e.obj || {}, loc = tokenLoc43(o, state.currentMapId);
      parts.push([o.id, loc.mapId, loc.floorId, Math.round(loc.x),
        Math.round(loc.y), o.visible === false ? 0 : 1, o.hp,
        (o.conditions || []).join("+")].join(":"));
    });
    return parts.join("|");
  }catch(e){ return ""; }
}

/* [verbatim] snapshotFingerprint — index.html:22993 */
function snapshotFingerprint(snap){
  try{
    var light = {
      campaignName: snap.campaignName, round: snap.round,
      map: { type:snap.map.type, seed:snap.map.seed, name:snap.map.name,
             w:snap.map.w, h:snap.map.h,
             image: snap.map.image
               ? snap.map.image.length + ":" + snap.map.image.slice(-24) : "" },
      floor: snap.floor || null,
      structures: snap.scene && snap.scene.structures
        ? snap.scene.structures.map(function(st){
            return st.id + ":" + (st.roofVisibility
              ? st.roofVisibility.opacity : ""); })
        : [],
      drawing: snap.drawing, fog: snap.fog, templates: snap.templates,
      grid: snap.grid, initiative: snap.initiative, history: snap.history,
      factions: snap.factions || [],
      handouts: (snap.handouts || []).map(function(h){
        return { id:h.id, title:h.title, text:h.text,
                 image: h.image ? h.image.length + ":" + h.image.slice(-24) : "" };
      }),
      tokens: snap.tokens.map(function(t){
        return { id:t.id || "", name:t.name, color:t.color, x:t.x, y:t.y, hpPct:t.hpPct, hpBand:t.hpBand,
                 conditions:t.conditions, defeated:t.defeated, isChar:t.isChar, rot:t.rot||0, scalePct:t.scalePct||100,
                 look3d:t.look3d || null,
                 portrait: t.portrait
                   ? t.portrait.length + ":" + t.portrait.slice(-24) : "" };
      })
    };
    return JSON.stringify(light);
  }catch(e){ return null; }
}

/* [verbatim] CODE_RE — index.html:62286 */
var CODE_RE = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{10}$/;

/* [verbatim] parseInvite — index.html:62287 */
function parseInvite(text){
  var raw = String(text == null ? "" : text).trim();
  if(!raw) return "";
  var m = raw.match(/join[=\/]([A-Za-z0-9-]{5,})/i);
  var cand = m ? m[1] : raw;
  cand = cand.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if(CODE_RE.test(cand)) return cand;
  /* link/codice incollato con altro testo attorno: cerca la sequenza */
  var all = raw.toUpperCase().replace(/[^A-Z0-9]/g, " ").split(/\s+/);
  for(var i = 0; i < all.length; i++)
    if(CODE_RE.test(all[i])) return all[i];
  var joined = raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
  for(var j = 0; j + 10 <= joined.length; j++){
    var slice = joined.slice(j, j + 10);
    if(CODE_RE.test(slice) && /join/i.test(raw)) return slice;
  }
  return "";
}

/* [verbatim] formatCode — index.html:62305 */
function formatCode(code){
  code = String(code || "");
  return code.length > 5 ? code.slice(0,5) + "-" + code.slice(5) : code;
}

/* [verbatim] permissionsOf — index.html:62309 */
function permissionsOf(snap){
  var p = (snap && ((snap.you && snap.you.permissions) ||
                    snap.permissions)) || {};
  return { move: p.move === true, dice: p.dice === true,
           target: p.target === true };
}

/* [verbatim] formulaFromPrep — index.html:62315 */
function formulaFromPrep(prep, mod){
  var parts = [], total = 0;
  [100,20,12,10,8,6,4].forEach(function(s){
    var n = Math.max(0, Math.min(20, (prep && prep[s]) | 0));
    if(n){ parts.push(n + "d" + s); total += n; }
  });
  if(!total) return "";
  var f = parts.join("+");
  mod = Math.max(-99, Math.min(99, mod | 0));
  if(mod > 0) f += "+" + mod; else if(mod < 0) f += String(mod);
  return f;
}

/* [verbatim] phaseOf — index.html:62327 */
function phaseOf(statusText, welcomed, connecting){
  if(welcomed) return 4;
  var m = /Fase\s*(\d)\s*\/\s*4/i.exec(String(statusText || ""));
  if(m) return Math.max(1, Math.min(4, +m[1]));
  return connecting ? 1 : 0;
}

/* [verbatim] num — index.html:62333 */
function num(v, d){ v = +v; return isFinite(v) ? v : (d || 0); }

/* [verbatim] str — index.html:62334 */
function str(v, n){ return String(v == null ? "" : v).slice(0, n || 200); }

/* [verbatim] dataImg — index.html:62335 */
function dataImg(v){
  return (typeof v === "string" &&
    /^data:image\/(png|jpe?g|gif|webp);base64,/i.test(v)) ? v : "";
}

/* [verbatim] cleanPoints — index.html:62339 */
function cleanPoints(points){
  if(!Array.isArray(points)) return [];
  return points.slice(0, 400).map(function(p){
    return [num(p && p[0]), num(p && p[1])];
  });
}

/* [verbatim] cleanDrawingObject — index.html:62345 */
function cleanDrawingObject(o){
  if(!o || typeof o !== "object") return null;
  if(o.secret) return null;
  if(o.type === "oggetto" && o.kind === "trappola") return null;
  var types = { stanza:1, corridoio:1, muro:1, porta:1, oggetto:1,
                etichetta:1 };
  if(!types[o.type]) return null;
  return { type:o.type, x:num(o.x), y:num(o.y), w:num(o.w), h:num(o.h),
    points:cleanPoints(o.points), dir:str(o.dir, 4), size:num(o.size),
    kind:str(o.kind, 40), text:str(o.text, 200), label:str(o.label, 200),
    name:str(o.name, 120),
    color:/^#[0-9a-f]{6}$/i.test(o.color || "") ? o.color : "",
    width:num(o.width), seed:num(o.seed) };
}

/* [verbatim] cleanFog — index.html:62359 */
function cleanFog(fog){
  if(!fog || fog.mode !== "fog" || !Array.isArray(fog.ops))
    return { mode:"none", ops:[] };
  return { mode:"fog", ops:fog.ops.slice(0, 600).map(function(op){
    var s = (op && op.shape) || {};
    var shape = { type:str(s.type, 20), x:num(s.x), y:num(s.y),
      w:num(s.w), h:num(s.h), r:num(s.r), cell:num(s.cell),
      runs:Array.isArray(s.runs) ? s.runs.slice(0, 400).map(function(r){
        return Array.isArray(r) ? r.slice(0, 4).map(function(v){
          return num(v); }) : [];
      }) : [] };
    return { op: op && op.op === "hide" ? "hide" : "reveal", shape:shape };
  }) };
}

/* [verbatim] cleanLook3d — index.html:62373 */
function cleanLook3d(raw){
  if(!raw || typeof raw !== "object") return undefined;
  var id=function(v){ return typeof v==="string" && /^[a-z0-9-]{1,40}$/.test(v) ? v : ""; };
  var col=function(v){ return /^#[0-9a-f]{6}$/i.test(v||"") ? String(v).toLowerCase() : ""; };
  var out={};
  ["model","item","weapon","offhand"].forEach(function(k){ var v=id(raw[k]); if(v) out[k]=v; });
  ["color","color2"].forEach(function(k){ var v=col(raw[k]); if(v) out[k]=v; });
  if(raw.colors && typeof raw.colors==="object"){
    var cols={};
    ["corpo","vesti","armatura","capelli","arma"].forEach(function(k){
      var v=col(raw.colors[k]); if(v) cols[k]=v;
    });
    if(Object.keys(cols).length) out.colors=cols;
  }
  /* aura 4.3: kind noto, colore hex, intensità 0..1 */
  if(raw.aura && typeof raw.aura==="object" &&
     ["anello","fiamme","freddo","veleno","sacro","ombra","arcano"]
       .indexOf(raw.aura.kind) >= 0){
    var inten=parseFloat(raw.aura.intensity);
    out.aura={ kind:raw.aura.kind,
      color:col(raw.aura.color) || "#ffb042",
      intensity:isFinite(inten)
        ? Math.max(0, Math.min(1, inten > 1 ? inten/100 : inten))
        : .7 };
  }
  return Object.keys(out).length ? out : undefined;
}

/* [verbatim] sanitizeSnapshot — index.html:62400 */
function sanitizeSnapshot(snap){
  if(!snap || typeof snap !== "object" || !snap.map ||
     typeof snap.map !== "object") return null;
  var map = snap.map;
  var you = null;
  if(snap.you && typeof snap.you === "object" && snap.you.charId){
    var sh = (snap.you.sheet && typeof snap.you.sheet === "object")
      ? snap.you.sheet : {};
    var stats = {};
    ["FOR","DES","COS","INT","SAG","CAR"].forEach(function(k){
      if(sh.stats && isFinite(+sh.stats[k])) stats[k] = +sh.stats[k];
    });
    you = { charId:str(snap.you.charId, 80), name:str(snap.you.name, 80),
      canMove: snap.you.canMove === true &&
               permissionsOf(snap).move,
      permissions: permissionsOf(snap),
      sheet:{ name:str(sh.name, 80), cls:str(sh.cls, 80),
        level:num(sh.level, 1), subclass:str(sh.subclass, 80),
        background:str(sh.background, 120), feat:str(sh.feat, 120),
        hp:num(sh.hp), hpMax:num(sh.hpMax), ac:num(sh.ac),
        speed:num(sh.speed), stats:stats,
        conditions:Array.isArray(sh.conditions)
          ? sh.conditions.slice(0, 20).map(function(c){ return str(c, 60); })
          : [],
        conc:str(sh.conc, 120), attackName:str(sh.attackName, 80),
        attackBonus:isFinite(+sh.attackBonus) ? +sh.attackBonus : 0,
        attackDamage:str(sh.attackDamage, 40), gold:num(sh.gold),
        inventory:Array.isArray(sh.inventory)
          ? sh.inventory.slice(0, 40).map(function(it){
              return { name:str(it && it.name, 80),
                       qty:num(it && it.qty, 1) }; }) : [],
        spells:Array.isArray(sh.spells)
          ? sh.spells.slice(0, 40).map(function(sp){
              return { name:str(sp && sp.name, 80),
                       level:sp && sp.level, formula:str(sp && sp.formula, 40) };
            }) : [],
        spellSlots:Array.isArray(sh.spellSlots)
          ? sh.spellSlots.slice(0, 12).map(function(sl){
              return { max:num(sl && sl.max), used:num(sl && sl.used) };
            }) : [] } };
  }
  return {
    campaignName:str(snap.campaignName, 120) || "Campagna",
    map:{ type:["image","sketch","blank"].indexOf(map.type) >= 0
            ? map.type : "blank",
      seed:num(map.seed), name:str(map.name, 120) || "Mappa",
      image:dataImg(map.image),
      imageOmittedNet: map.imageOmittedNet === true,
      imageOmitted: map.imageOmitted === true,
      w:Math.max(100, num(map.w, 1600)), h:Math.max(100, num(map.h, 1100)) },
    drawing:{ objects:(snap.drawing && Array.isArray(snap.drawing.objects)
        ? snap.drawing.objects : []).slice(0, 800)
        .map(cleanDrawingObject).filter(Boolean) },
    fog:cleanFog(snap.fog),
    templates:(Array.isArray(snap.templates) ? snap.templates : [])
      .slice(0, 60).map(function(t){
        return { type:str(t && t.type, 30), kind:str(t && t.kind, 30),
          x:num(t && t.x), y:num(t && t.y), r:num(t && t.r),
          w:num(t && t.w), h:num(t && t.h), angle:num(t && t.angle),
          dir:num(t && t.dir),
          color:/^#[0-9a-f]{6}$/i.test((t && t.color) || "")
            ? t.color : "" };
      }),
    grid:{ on:!!(snap.grid && snap.grid.on),
           size:Math.max(10, num(snap.grid && snap.grid.size, 50)) },
    tokens:(Array.isArray(snap.tokens) ? snap.tokens : [])
      .filter(function(t){ return t && t.visible !== false; })
      .slice(0, 200).map(function(t){
        return { id:str(t.id, 80), name:str(t.name, 80),
          color:/^#[0-9a-f]{6}$/i.test(t.color || "") ? t.color : "#888888",
          x:num(t.x), y:num(t.y), portrait:dataImg(t.portrait),
          hpPct:isFinite(+t.hpPct) && t.hpPct != null
            ? Math.max(0, Math.min(100, +t.hpPct)) : null,
          hpBand:["sano","ferito","grave","sconfitto"].indexOf(t.hpBand) >= 0
            ? t.hpBand : null,
          conditions:Array.isArray(t.conditions)
            ? t.conditions.slice(0, 20).map(function(c){
                return str(c, 60); }) : [],
          defeated:!!t.defeated, look3d:cleanLook3d(t.look3d),
          isChar:!!t.isChar };
      }),
    handouts:(Array.isArray(snap.handouts) ? snap.handouts : [])
      .slice(0, 40).map(function(h){
        return { id:str(h && h.id, 80), title:str(h && h.title, 160),
          text:str(h && h.text, 4000), image:dataImg(h && h.image) };
      }),
    initiative:(Array.isArray(snap.initiative) ? snap.initiative : [])
      .slice(0, 60).map(function(en){
        return { name:str(en && en.name, 80), init:num(en && en.init),
                 active:!!(en && en.active) };
      }),
    factions:(Array.isArray(snap.factions) ? snap.factions : [])
      .slice(0, 20).map(function(f){
        return { name:str(f && f.name, 120), goal:str(f && f.goal, 300),
          clock:num(f && f.clock), max:num(f && f.max) };
      }),
    round:Math.max(1, num(snap.round, 1)),
    history:(Array.isArray(snap.history) ? snap.history : [])
      .slice(0, 12).map(function(h){
        return { total:num(h && h.total), label:str(h && h.label, 160),
          name:str(h && h.name, 120), important:!!(h && h.important),
          formula:str(h && h.formula, 40), detail:str(h && h.detail, 300) };
      }),
    updatedAt:num(snap.updatedAt),
    permissions:permissionsOf(snap),
    you:you
  };
}

module.exports = { configure: configure, findEntity: findEntity, allEntities: allEntities, pointInShape: pointInShape, pointFogged: pointFogged, buildPlayerSnapshot: buildPlayerSnapshot, snapshotFingerprint: snapshotFingerprint, parseInvite: parseInvite, formatCode: formatCode, permissionsOf: permissionsOf, formulaFromPrep: formulaFromPrep, phaseOf: phaseOf, cleanDrawingObject: cleanDrawingObject, cleanFog: cleanFog, cleanLook3d: cleanLook3d, sanitizeSnapshot: sanitizeSnapshot };

})(_reg["snapshot.js"], _reg["snapshot.js"].exports, _require);
_reg["sync.js"] = { exports: {} };
(function (module, exports, require) {
/* GENERATO da tools/extract.js — non modificare a mano.
   I blocchi marcati [verbatim] sono copiati carattere per carattere da
   dist/braciere.html; header/footer sono il confine del modulo. */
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

/* [verbatim] SESSION_PROTO — index.html:23893 */
var SESSION_PROTO = BraciereSessionCore.PROTO;

/* [verbatim] SESSION_CODE_ALPHABET — index.html:23894 */
var SESSION_CODE_ALPHABET = BraciereSessionCore.CODE_ALPHABET;

/* [verbatim] SESSION_MAX_PLAYERS — index.html:23895 */
var SESSION_MAX_PLAYERS = 12;

/* [verbatim] sessionFormatCode — index.html:23908 */
function sessionFormatCode(code){
  return BraciereSessionCore.formatCode(code);
}

/* [verbatim] sessionNormalizeCode — index.html:23911 */
function sessionNormalizeCode(text){
  return BraciereSessionCore.normalizeCode(text);
}

/* [verbatim] sessionCodeValid — index.html:23914 */
function sessionCodeValid(code){
  return BraciereSessionCore.codeValid(code);
}

/* [verbatim] sessionPeerId — index.html:23925 */
function sessionPeerId(code){
  return BraciereSessionCore.peerId(code);
}

/* [verbatim] sessionNetSnapshot — index.html:26360 */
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

/* [verbatim] sessionPersonalize — index.html:26389 */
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
  return out;
}

/* [verbatim] sessionSendSnapshotTo — index.html:26439 */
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

/* [verbatim] sessionHandleRoll — index.html:26451 */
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

/* [verbatim] sessionHandleMove — index.html:26522 */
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
        c.token.x = player.moveAnchor.x; c.token.y = player.moveAnchor.y;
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
  c.token.x = x; c.token.y = y;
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

/* [verbatim] sessionHandlePlayerData — index.html:26586 */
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
  if(data.v !== SESSION_PROTO || typeof data.t !== "string") return;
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

/* [verbatim] V22_ICE_MODE_NAMES — index.html:24324 */
var V22_ICE_MODE_NAMES = (typeof BraciereSessionCore!=="undefined" && BraciereSessionCore.ICE_MODE_NAMES) || ["normale", "relay forzato", "ultimo tentativo"];

/* [verbatim] V22_MODE_SEQUENCE — index.html:24329 */
var V22_MODE_SEQUENCE = [0, 1, 2, 1, 0, 1, 2, 1, 0];

/* [verbatim] V22_MAX_ATTEMPTS — index.html:24330 */
var V22_MAX_ATTEMPTS = { DM: 6, giocatore: 9 };

/* [verbatim] V22_PING_RATE_MS — index.html:24331 */
var V22_PING_RATE_MS = 2000;

/* [verbatim] V22_PING_TTL_MS — index.html:24333 */
var V22_PING_TTL_MS = 3000;

/* [verbatim] V22_PING_MAX_ACTIVE — index.html:24334 */
var V22_PING_MAX_ACTIVE = 12;

/* [verbatim] V22_PING_MAX_MAP — index.html:24335 */
var V22_PING_MAX_MAP = 30000;

/* [verbatim] V22_FATAL_ERRORS — index.html:24689 */
var V22_FATAL_ERRORS = { codice: 1, pieno: 1, kicked: 1,
                         "browser-incompatible": 1, "codice-non-valido": 1 };

/* [verbatim] v22Now — index.html:24360 */
function v22Now(opts) {
  return (opts && typeof opts.now === "number") ? opts.now : Date.now();
}

/* [verbatim] v22BackoffMs — index.html:24678 */
function v22BackoffMs(retryNumber, rand) {
  var n = Math.max(1, Math.floor(retryNumber) || 1);
  var base = Math.min(30000, 1500 * Math.pow(2, n - 1));
  var r = (typeof rand === "function") ? rand() : Math.random();
  r = Math.min(1, Math.max(0, +r || 0));
  return Math.round(base + r * Math.min(1000, base * 0.25));
}

/* [verbatim] v22ModeForAttempt — index.html:24685 */
function v22ModeForAttempt(attempt) {
  var i = Math.max(1, Math.floor(attempt) || 1) - 1;
  return V22_MODE_SEQUENCE[Math.min(i, V22_MODE_SEQUENCE.length - 1)];
}

/* [verbatim] v22RetryPlan — index.html:24701 */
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

/* [verbatim] v22PingCleanName — index.html:24763 */
function v22PingCleanName(name) {
  return String(name == null ? "" : name)
    .replace(/[\u0000-\u001f\u007f<>]/g, " ")
    .replace(/\s+/g, " ").trim().slice(0, 40) || "Giocatore";
}

/* [verbatim] v22PingCleanColor — index.html:24768 */
function v22PingCleanColor(color, fallback) {
  return /^#[0-9a-f]{6}$/i.test(String(color || ""))
    ? String(color).toLowerCase() : (fallback || "#b44d18");
}

/* [verbatim] v22PingValidate — index.html:24778 */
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

/* [verbatim] v22PingValidateIncoming — index.html:24810 */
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

/* [verbatim] v22PingStoreNew — index.html:24833 */
function v22PingStoreNew() { return { items: [] }; }

/* [verbatim] v22PingStoreAdd — index.html:24834 */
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

/* [verbatim] v22PingStorePrune — index.html:24853 */
function v22PingStorePrune(store, now) {
  if (!store) return [];
  now = (typeof now === "number" ? now : Date.now());
  store.items = store.items.filter(function (p) { return p.until > now; });
  return store.items.slice();
}

/* [verbatim] v22PingThrottleNew — index.html:24861 */
function v22PingThrottleNew(rateMs) {
  return { rateMs: rateMs || V22_PING_RATE_MS, lastAt: 0 };
}

/* [verbatim] v22PingThrottleTry — index.html:24864 */
function v22PingThrottleTry(throttle, now) {
  now = (typeof now === "number" ? now : Date.now());
  if (throttle.lastAt && now - throttle.lastAt < throttle.rateMs)
    return { ok: false, waitMs: throttle.rateMs - (now - throttle.lastAt) };
  throttle.lastAt = now;
  return { ok: true, waitMs: 0 };
}

module.exports = { configure: configure, SESSION_PROTO: SESSION_PROTO, SESSION_CODE_ALPHABET: SESSION_CODE_ALPHABET, SESSION_MAX_PLAYERS: SESSION_MAX_PLAYERS, sessionFormatCode: sessionFormatCode, sessionNormalizeCode: sessionNormalizeCode, sessionCodeValid: sessionCodeValid, sessionPeerId: sessionPeerId, sessionNetSnapshot: sessionNetSnapshot, sessionPersonalize: sessionPersonalize, sessionSendSnapshotTo: sessionSendSnapshotTo, sessionHandleRoll: sessionHandleRoll, sessionHandleMove: sessionHandleMove, sessionHandlePlayerData: sessionHandlePlayerData, v22BackoffMs: v22BackoffMs, v22ModeForAttempt: v22ModeForAttempt, v22RetryPlan: v22RetryPlan, v22PingCleanName: v22PingCleanName, v22PingCleanColor: v22PingCleanColor, v22PingValidate: v22PingValidate, v22PingValidateIncoming: v22PingValidateIncoming, v22PingStoreNew: v22PingStoreNew, v22PingStoreAdd: v22PingStoreAdd, v22PingStorePrune: v22PingStorePrune, v22PingThrottleNew: v22PingThrottleNew, v22PingThrottleTry: v22PingThrottleTry };

})(_reg["sync.js"], _reg["sync.js"].exports, _require);
global.BraciereModules = { "core": _reg["core.js"].exports, "dice": _reg["dice.js"].exports, "state": _reg["state.js"].exports, "combat": _reg["combat.js"].exports, "snapshot": _reg["snapshot.js"].exports, "sync": _reg["sync.js"].exports };
if (typeof module !== "undefined" && module.exports) module.exports = global.BraciereModules;
})(typeof window !== "undefined" ? window : globalThis);
