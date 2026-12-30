/* Braciere 4.2 — nucleo condiviso della sessione giocatori.
   Unica fonte per protocollo, codici, peer-id derivato dal codice e
   configurazione ICE/TURN. Incluso nel frontend principale dal build e
   caricato come script dalla pagina Sessione autonoma; in Node è un
   modulo CommonJS usato anche dai moduli puri/test. */
(function (global) {
  "use strict";

  var PROTO = 1;
  var CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  var CODE_RE = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{10}$/;
  var TURN_ENDPOINT_KEY = "braciere-turn-endpoint-v1";
  var TURN_ENDPOINTS_V2_KEY = "braciere-turn-endpoints-v2";
  var TURN_CONFIG_KEY = "braciere-turn-config-v1";
  var TURN_CACHE_TTL_MS = 10 * 60 * 1000;
  var TURN_FETCH_TIMEOUT_MS = 6000;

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
           Math.imul(h2 ^ (h2 >>> 13), 3266489909);
      h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^
           Math.imul(h1 ^ (h1 >>> 13), 3266489909);
      parts.push(("0000000" + (h2 >>> 0).toString(16)).slice(-8) +
                 ("0000000" + (h1 >>> 0).toString(16)).slice(-8));
    }
    return Promise.resolve("braciere2-" + parts.join("").slice(0, 40));
  }
  function baseIceServers() {
    return [
      { urls: ["stun:stun.l.google.com:19302",
               "stun:stun1.l.google.com:19302",
               "stun:stun.cloudflare.com:3478"] },
      /* Relay primario Open Relay (Metered) 80/443 UDP/TCP/TLS:
         credenziali pubbliche documentate del progetto Open Relay.
         PeerJS resta fallback. */
      { urls: ["turn:openrelay.metered.ca:80",
               "turn:openrelay.metered.ca:443",
               "turn:openrelay.metered.ca:80?transport=tcp",
               "turn:openrelay.metered.ca:443?transport=tcp",
               "turns:openrelay.metered.ca:443?transport=tcp"],
        username: "openrelayproject", credential: "openrelayproject" },
      { urls: ["turn:eu-0.turn.peerjs.com:3478",
               "turn:us-0.turn.peerjs.com:3478",
               "turn:eu-0.turn.peerjs.com:3478?transport=tcp",
               "turn:us-0.turn.peerjs.com:3478?transport=tcp"],
        username: "peerjs", credential: "peerjsp" }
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
        if (Array.isArray(manual)) manual.forEach(function (u) {
          if (typeof u === "string") list.push(u);
        });
      } catch (e) {}
    }
    var legacy = storageGet(storage, TURN_ENDPOINT_KEY);
    if (legacy) list.push(legacy);
    return list.filter(function (u, i, a) {
      return /^https:\/\/[^\s"'<>]+$/i.test(u) &&
        a.indexOf(u) === i;
    }).slice(0, opts.max || 3);
  }
  function turnEndpoint(storage) {
    var list = turnEndpoints(storage, { max: 1 });
    return list[0] || "";
  }
  /* Credenziali TURN temporanee: config manuale locale oppure endpoint
     HTTPS. Formati accettati: {iceServers:[...]}, {iceServers:{urls,...}}
     (stile Cloudflare), {urls,username,credential}. Fallimento =
     fallback silenzioso, mai blocco del collegamento. */
  function fetchTurnServers(opts) {
    opts = opts || {};
    var storage = opts.storage || global.localStorage;
    var fetchFn = opts.fetchFn || global.fetch;
    var cache = opts.cache || { at: 0, servers: [] };
    var diag = typeof opts.onDiag === "function" ? opts.onDiag : function () {};
    var manual = storageGet(storage, TURN_CONFIG_KEY);
    if (manual) {
      try {
        var parsed = JSON.parse(manual);
        var localList = sanitizeIceServers(
          Array.isArray(parsed) ? parsed :
          Array.isArray(parsed.iceServers) ? parsed.iceServers :
          parsed.iceServers ? [parsed.iceServers] : [parsed]);
        if (localList.length) {
          diag("Relay TURN dedicato: configurazione locale (" +
            localList.length + " server).");
          return Promise.resolve(localList);
        }
      } catch (e) {}
    }
    var endpoints = turnEndpoints(storage, opts);
    if (!endpoints.length) return Promise.resolve([]);
    if (cache.servers && cache.servers.length &&
        Date.now() - cache.at < (opts.cacheTtlMs || TURN_CACHE_TTL_MS))
      return Promise.resolve(cache.servers);
    if (typeof fetchFn !== "function") return Promise.resolve([]);
    function tryOne(i, lastErr) {
      if (i >= endpoints.length) {
        if (lastErr) diag("Relay TURN dedicato non raggiunto (" +
          (lastErr && lastErr.message ? lastErr.message : "rete") +
          "): continuo con STUN + relay PeerJS.");
        return Promise.resolve([]);
      }
      var ctrl = (typeof global.AbortController !== "undefined")
        ? new AbortController() : null;
      var timer = ctrl ? setTimeout(function () { ctrl.abort(); },
        opts.timeoutMs || TURN_FETCH_TIMEOUT_MS) : null;
      return fetchFn(endpoints[i], {
        method: "GET", cache: "no-store", credentials: "omit",
        signal: ctrl ? ctrl.signal : undefined
      }).then(function (r) {
        if (timer) clearTimeout(timer);
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.json();
      }).then(function (data) {
        var list = sanitizeIceServers(
          Array.isArray(data) ? data :
          Array.isArray(data.iceServers) ? data.iceServers :
          data.iceServers ? [data.iceServers] : [data]);
        if (!list.length) {
          diag("Relay TURN dedicato: risposta senza server validi, " +
            "uso il fallback.");
          return tryOne(i + 1);
        }
        cache.at = Date.now();
        cache.servers = list;
        diag("Relay TURN dedicato: credenziali ricevute (" +
          list.length + " server), le uso in più.");
        return list;
      }).catch(function (err) {
        if (timer) clearTimeout(timer);
        return tryOne(i + 1, err);
      });
    }
    return tryOne(0);
  }
  /* Strategia Peer: 0 normale, 1 relay forzato (solo TURN), 2
     configurazione predefinita PeerJS (ultimo tentativo). */
  function peerOptions(mode, opts) {
    if (mode === 2) return Promise.resolve({ debug: 0 });
    return fetchTurnServers(opts).then(function (extra) {
      var cfg = {
        iceServers: extra.concat(baseIceServers()),
        sdpSemantics: "unified-plan",
        iceCandidatePoolSize: 4
      };
      if (mode === 1) cfg.iceTransportPolicy = "relay";
      return { debug: 0, config: cfg };
    });
  }

  var api = {
    PROTO: PROTO, CODE_ALPHABET: CODE_ALPHABET, CODE_RE: CODE_RE,
    TURN_ENDPOINT_KEY: TURN_ENDPOINT_KEY,
    TURN_ENDPOINTS_V2_KEY: TURN_ENDPOINTS_V2_KEY,
    TURN_CONFIG_KEY: TURN_CONFIG_KEY,
    normalizeCode: normalizeCode, formatCode: formatCode,
    codeValid: codeValid, parseCodeFromText: parseCodeFromText,
    peerId: peerId, baseIceServers: baseIceServers,
    sanitizeIceServers: sanitizeIceServers,
    turnEndpoints: turnEndpoints, turnEndpoint: turnEndpoint,
    fetchTurnServers: fetchTurnServers, peerOptions: peerOptions,
    isNum: isNum, clamp: clamp
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (global) global.BraciereSessionCore = api;
})(typeof window !== "undefined" ? window : globalThis);
