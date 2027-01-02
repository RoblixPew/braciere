/* =====================================================================
   Braciere — Worker Cloudflare: credenziali TURN temporanee + sync
   ---------------------------------------------------------------------
   Da incollare in Cloudflare Dashboard > Workers & Pages > Create
   Worker (guida completa: setup-cloudflare-it.md). Nessun segreto
   in questo file: tutto arriva da variabili/secret del Worker.

   Variabili / secret da impostare nel Worker:
     TURN_KEY_ID          (variabile)  uid della chiave TURN
                                       Cloudflare Realtime
     TURN_KEY_API_TOKEN   (SECRET)     secret della chiave TURN
     TURN_TTL             (variabile, opzionale) secondi, def. 21600
     ALLOWED_ORIGINS      (variabile, opzionale) origini CORS
                          separate da virgola, es.
                          https://roblixpew.github.io
                          (le origini Tauri sono già incluse)
     METERED_APP          (variabile, opzionale) fallback Metered:
     METERED_API_KEY      (SECRET, opzionale)  nome app + API key
   Binding KV opzionale per il sync cloud:
     SYNC_KV              namespace KV (senza, /sync risponde 501)

   Rotte:
     GET  /                  stato (nessun segreto)
     GET  /health            idem
     GET  /credenziali-turn  {iceServers, expiresAt, provider}
                             (alias: /turn, /ice-servers)
     GET  /sync/<id>         leggi snapshot sync (id = capability)
     PUT  /sync/<id>         scrivi snapshot sync (max 512 KB, 7 gg)
     DELETE /sync/<id>       cancella

   Sicurezza: CORS ristretto alle origini note, rate limit per IP,
   credenziali con TTL breve e cache breve per isolate (meno
   conii, meno abuso), risposte no-store, nessun segreto in output
   o nei log. L'URL del Worker NON è un segreto: può stare in app,
   chat e repo. Il secret TURN non deve mai uscire da Cloudflare.
   ===================================================================== */

const DEFAULT_TTL = 21600;          // 6 ore: copre una sessione
const MIN_TTL = 600, MAX_TTL = 86400;
const CRED_CACHE_MS = 10 * 60 * 1000;
const SYNC_MAX_BYTES = 512 * 1024;
const SYNC_TTL_SECONDS = 7 * 24 * 3600;
const TAURI_ORIGINS = [
  "https://tauri.localhost",
  "http://tauri.localhost",
  "tauri://localhost",
  /* Pagina Sessione pubblica: già consentita, ALLOWED_ORIGINS serve
     solo per origini web aggiuntive. */
  "https://roblixpew.github.io",
];

/* Rate limit in memoria per isolate: frena l'abuso spicciolo.
   Per un limite duro aggiungere una regola Rate Limiting in
   Cloudflare (Security > WAF) su /credenziali-turn. */
const buckets = new Map();
function rateLimited(request, limitPerMinute) {
  const ip = request.headers.get("cf-connecting-ip") || "unknown";
  const now = Date.now();
  const key = ip + "|" + limitPerMinute;
  let b = buckets.get(key);
  if (!b || now - b.start > 60000) {
    b = { start: now, count: 0 };
    buckets.set(key, b);
    if (buckets.size > 5000) buckets.clear();
  }
  b.count++;
  return b.count > limitPerMinute;
}

function allowedOrigins(env) {
  const extra = String(env.ALLOWED_ORIGINS || "")
    .split(",").map((s) => s.trim()).filter(Boolean);
  return new Set([...TAURI_ORIGINS, ...extra]);
}
function corsHeaders(request, env) {
  const origin = request.headers.get("Origin") || "";
  const headers = {
    "Vary": "Origin",
    "Access-Control-Allow-Methods": "GET, PUT, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
  };
  /* Riflette SOLO origini in lista. Senza Origin (curl, app native
     senza CORS) la risposta parte comunque: il rate limit e il TTL
     breve sono la protezione, non il CORS. */
  if (origin && allowedOrigins(env).has(origin))
    headers["Access-Control-Allow-Origin"] = origin;
  return headers;
}
function json(request, env, status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders(request, env),
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    },
  });
}

/* ---------- credenziali TURN ---------- */
let credCache = { at: 0, body: null };

async function cloudflareIceServers(env, ttl) {
  const res = await fetch(
    "https://rtc.live.cloudflare.com/v1/turn/keys/" +
      encodeURIComponent(env.TURN_KEY_ID) +
      "/credentials/generate-ice-servers",
    {
      method: "POST",
      headers: {
        "Authorization": "Bearer " + env.TURN_KEY_API_TOKEN,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ ttl, customIdentifier: "braciere" }),
    });
  if (!res.ok) throw new Error("cloudflare-turn HTTP " + res.status);
  const data = await res.json();
  const list = Array.isArray(data.iceServers)
    ? data.iceServers
    : data.iceServers ? [data.iceServers] : [];
  if (!list.length) throw new Error("cloudflare-turn: risposta vuota");
  return list;
}

/* Fallback Metered (free 500 MB/mese): la chiave resta server-side,
   al client arrivano solo credenziali temporanee come per
   Cloudflare. Verificare formato nella dashboard Metered:
   GET https://<app>.metered.live/api/v1/turn/credentials?apiKey=… */
async function meteredIceServers(env) {
  const url = "https://" + encodeURIComponent(env.METERED_APP) +
    ".metered.live/api/v1/turn/credentials?apiKey=" +
    encodeURIComponent(env.METERED_API_KEY);
  const res = await fetch(url);
  if (!res.ok) throw new Error("metered HTTP " + res.status);
  const data = await res.json();
  const list = Array.isArray(data) ? data
    : Array.isArray(data.iceServers) ? data.iceServers : [];
  if (!list.length) throw new Error("metered: risposta vuota");
  return list;
}

async function handleTurn(request, env) {
  const hasCloudflare = !!(env.TURN_KEY_ID && env.TURN_KEY_API_TOKEN);
  const hasMetered = !!(env.METERED_APP && env.METERED_API_KEY);
  if (!hasCloudflare && !hasMetered) {
    return json(request, env, 503, {
      error: "worker-non-configurato",
      detail: "Imposta TURN_KEY_ID (variabile) e TURN_KEY_API_TOKEN " +
        "(secret) nel Worker: vedi setup-cloudflare-it.md.",
    });
  }
  if (rateLimited(request, 30)) {
    return json(request, env, 429, {
      error: "troppo-frequente",
      detail: "Riprova tra un minuto.",
    });
  }
  const ttl = Math.min(MAX_TTL, Math.max(MIN_TTL,
    parseInt(env.TURN_TTL, 10) || DEFAULT_TTL));
  if (credCache.body && Date.now() - credCache.at < CRED_CACHE_MS)
    return json(request, env, 200, credCache.body);
  try {
    if (!hasCloudflare) throw new Error("cloudflare-turn non configurato");
    const iceServers = await cloudflareIceServers(env, ttl);
    const body = {
      iceServers,
      provider: "cloudflare",
      ttl,
      expiresAt: Date.now() + ttl * 1000,
    };
    credCache = { at: Date.now(), body };
    return json(request, env, 200, body);
  } catch (err) {
    if (hasMetered) {
      try {
        const iceServers = await meteredIceServers(env);
        return json(request, env, 200, {
          iceServers, provider: "metered",
          ttl: 3600, expiresAt: Date.now() + 3600 * 1000,
        });
      } catch (e2) { /* cade nel 502 sotto */ }
    }
    /* Nessun dettaglio interno/segreto nella risposta. */
    return json(request, env, 502, {
      error: "turn-non-disponibile",
      detail: "Il provider TURN non ha risposto: riprova tra poco. " +
        "Se persiste, controlla chiave TURN e quote Cloudflare.",
    });
  }
}

/* ---------- sync cloud (KV, opzionale) ----------
   id = capability opaca generata dal client (hash esadecimale,
   32–128 caratteri): chi conosce l'id legge/scrive quello slot.
   Non mettere dati segreti del DM in chiaro: il client deve
   inviare solo snapshot già sanificati per i giocatori o cifrati.
   Senza binding SYNC_KV la rotta risponde 501 e il resto funziona. */
function validSyncId(id) {
  return /^[A-Za-z0-9_-]{32,128}$/.test(id || "");
}
async function handleSync(request, env, id) {
  if (!env.SYNC_KV) {
    return json(request, env, 501, {
      error: "sync-non-attivo",
      detail: "Collega un namespace KV con binding SYNC_KV al " +
        "Worker per attivare il sync cloud (opzionale).",
    });
  }
  if (!validSyncId(id))
    return json(request, env, 400, { error: "id-non-valido" });
  if (rateLimited(request, 60))
    return json(request, env, 429, { error: "troppo-frequente" });
  const key = "sync:" + id;
  if (request.method === "GET") {
    const value = await env.SYNC_KV.get(key);
    if (value == null)
      return json(request, env, 404, { error: "non-trovato" });
    return new Response(value, {
      status: 200,
      headers: {
        ...corsHeaders(request, env),
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }
  if (request.method === "PUT") {
    const text = await request.text();
    if (text.length > SYNC_MAX_BYTES)
      return json(request, env, 413, { error: "troppo-grande",
        detail: "Massimo 512 KB per slot sync." });
    try { JSON.parse(text); }
    catch (e) {
      return json(request, env, 400, { error: "json-non-valido" });
    }
    await env.SYNC_KV.put(key, text,
      { expirationTtl: SYNC_TTL_SECONDS });
    return json(request, env, 200,
      { ok: true, bytes: text.length, ttlSeconds: SYNC_TTL_SECONDS });
  }
  if (request.method === "DELETE") {
    await env.SYNC_KV.delete(key);
    return json(request, env, 200, { ok: true });
  }
  return json(request, env, 405, { error: "metodo-non-consentito" });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";
    if (request.method === "OPTIONS") {
      return new Response(null,
        { status: 204, headers: corsHeaders(request, env) });
    }
    if (path === "/" || path === "/health") {
      return json(request, env, 200, {
        service: "braciere-relay",
        ok: true,
        turnConfigured: !!(env.TURN_KEY_ID && env.TURN_KEY_API_TOKEN),
        meteredFallback: !!(env.METERED_APP && env.METERED_API_KEY),
        syncConfigured: !!env.SYNC_KV,
        endpoints: ["/credenziali-turn", "/sync/<id>"],
      });
    }
    if (path === "/credenziali-turn" || path === "/turn" ||
        path === "/ice-servers") {
      if (request.method !== "GET")
        return json(request, env, 405,
          { error: "metodo-non-consentito" });
      return handleTurn(request, env);
    }
    const syncMatch = /^\/sync\/([^/]+)$/.exec(path);
    if (syncMatch)
      return handleSync(request, env,
        decodeURIComponent(syncMatch[1]));
    return json(request, env, 404, { error: "rotta-sconosciuta" });
  },
};
