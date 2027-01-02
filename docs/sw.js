/* Braciere PWA service worker — da copiare in docs/sw.js.
   Strategia: app-shell (index.html, ~2,3 MB) cache-first con
   aggiornamento in background (stale-while-revalidate): offline
   immediato, nuova versione alla riapertura successiva.
   BUMP a ogni release: cambiare VERSION invalida la cache vecchia. */
var VERSION = "4.3.0";
var CACHE = "braciere-pwa-" + VERSION;
var SHELL = ["./", "./index.html", "./manifest.webmanifest",
             "./icon-192.png", "./icon-512.png"];

self.addEventListener("install", function (e) {
  e.waitUntil(
    caches.open(CACHE)
      .then(function (c) { return c.addAll(SHELL); })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener("activate", function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) {
        return k === CACHE ? null : caches.delete(k);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener("fetch", function (e) {
  var req = e.request;
  if (req.method !== "GET") return;
  var url = new URL(req.url);
  /* Mai intercettare traffico di sessione/cloud/relay: PeerJS,
     TURN credential endpoint, sync campagne devono andare in rete
     (o fallire onestamente), non serviti da cache. */
  if (url.origin !== self.location.origin) return;
  /* La pagina Sessione in /sessione/ ha il suo service worker e la sua
     cache: non va mai sovrascritta nella cache della shell principale. */
  var scopePath = new URL(self.registration.scope).pathname;
  if (url.pathname.indexOf(scopePath + "sessione/") === 0) return;

  if (req.mode === "navigate") {
    /* Navigazione: rete prima (versione fresca se online),
       fallback alla shell in cache (offline / #join=... incluso:
       il fragment non arriva al SW, index.html basta). */
    e.respondWith(
      fetch(req).then(function (res) {
        var copy = res.clone();
        if (url.pathname === scopePath || url.pathname === scopePath + "index.html")
          caches.open(CACHE).then(function (c) { c.put("./index.html", copy); });
        return res;
      }).catch(function () {
        return caches.match("./index.html", { ignoreSearch: true });
      })
    );
    return;
  }

  /* Statici same-origin: cache-first + revalida in background. */
  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then(function (hit) {
      var net = fetch(req).then(function (res) {
        if (res && res.ok) {
          var copy = res.clone();
          caches.open(CACHE).then(function (c) { c.put(req, copy); });
        }
        return res;
      }).catch(function () { return hit; });
      return hit || net;
    })
  );
});
