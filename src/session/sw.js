/* Braciere Sessioni — service worker (cache app-shell offline). */
var VERSION = "5.0.0";
var CACHE = "braciere-sessioni-" + VERSION;
/* Shell 2D leggera: gli asset 3D (vendor-three.js, map3d.js)
   NON sono precaricati — si scaricano pigri alla prima scelta 3D
   e il fetch handler li mette in cache per le volte dopo. */
var SHELL = ["./", "./index.html", "./styles.css", "./peerjs.min.js",
  "./js/session-core.js", "./js/protocol.js", "./js/net.js", "./js/map.js",
  "./js/view3d.js", "./js/app.js",
  "./manifest.webmanifest", "./icon-192.png", "./icon-512.png"];

self.addEventListener("install", function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(SHELL); })
    .then(function () { return self.skipWaiting(); }));
});
self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.map(function (k) {
      return k === CACHE ? null : caches.delete(k);
    }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener("fetch", function (e) {
  var req = e.request;
  if (req.method !== "GET") return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (req.mode === "navigate") {
    e.respondWith(fetch(req).then(function (res) {
      var copy = res.clone();
      caches.open(CACHE).then(function (c) { c.put("./index.html", copy); });
      return res;
    }).catch(function () {
      return caches.match("./index.html", { ignoreSearch: true });
    }));
    return;
  }
  e.respondWith(caches.match(req, { ignoreSearch: true }).then(function (hit) {
    var net = fetch(req).then(function (res) {
      if (res && res.ok) {
        var copy = res.clone();
        caches.open(CACHE).then(function (c) { c.put(req, copy); });
      }
      return res;
    }).catch(function () { return hit; });
    return hit || net;
  }));
});
