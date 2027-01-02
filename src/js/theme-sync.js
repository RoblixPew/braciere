
/* ===== 3.0.0 sync aspetto tra finestre (fix colori staccate) =====
   Bug: cambiando tema/accento/sfondo/OLED/densita/testo nella finestra
   principale, le finestre staccate restavano coi colori vecchi.
   Causa: le chiavi aspetto non erano nel relay Tauri (le webview native
   non si scambiano eventi storage/BroadcastChannel in modo affidabile)
   e la skin slice-B non ascoltava affatto gli eventi storage.
   Fix a tre canali, tutti idempotenti e senza eco:
   1) BroadcastChannel "braciere-aspetto" (browser + relay Rust);
   2) evento storage (browser + relay Rust che lo ridispatcha);
   3) polling leggero delle 3 chiavi (riserva se un canale cade).
   Il guscio Rust inoltra ora anche queste chiavi (allowlist in lib.rs);
   alla vista giocatori arrivano solo tema/impostazioni e la skin,
   mai l'intero stato slice-B (livelli/effetti del DM). */
(function(){
  "use strict";
  if(window.__braciereAspettoSync) return;
  window.__braciereAspettoSync = true;
  var KEYS = ["braciere-tema-v1", "braciere-impostazioni-v1",
              "braciere-30-slice-b-v1"];
  var SKINS = ["nessuno","braciere","ghiaccio","arcano","pergamena","oled"];
  var origin = "a" + Math.random().toString(36).slice(2) +
               Date.now().toString(36);
  var lastSeen = {}, applying = false, channel = null;
  function readRaw(key){
    try{ return window.localStorage.getItem(key); }catch(e){ return null; }
  }
  KEYS.forEach(function(k){ lastSeen[k] = readRaw(k); });
  function parse(raw){
    try{ var v = JSON.parse(raw || "null");
         return (v && typeof v === "object") ? v : {}; }
    catch(e){ return {}; }
  }
  function setVal(sel, v){
    var el = document.querySelector(sel);
    if(el && v != null && String(el.value) !== String(v)) el.value = v;
  }
  function setCheck(sel, v){
    var el = document.querySelector(sel);
    if(el) el.checked = !!v;
  }
  function redraw(){
    try{
      if(typeof window.positionTokens === "function")
        window.positionTokens();
      if(typeof window.scheduleDrawMap === "function")
        window.scheduleDrawMap();
      else if(typeof window.drawMap === "function") window.drawMap();
      if(typeof window.drawPlayerMap === "function" &&
         window.playerWindowScreen)
        window.drawPlayerMap(window.playerWindowScreen);
    }catch(e){}
  }
  function applyTema(raw){
    var t = parse(raw), root = document.documentElement;
    var tema = ["braciere","scuro","chiaro","medievale-cyberpunk"].indexOf(t.tema) >= 0
      ? t.tema : "braciere";
    var testo = ["piccolo","normale","grande"].indexOf(t.testo) >= 0
      ? t.testo : "normale";
    var densita = ["compatta","comoda"].indexOf(t.densita) >= 0
      ? t.densita : "comoda";
    root.setAttribute("data-theme", tema);
    root.setAttribute("data-text", testo);
    root.setAttribute("data-density", densita);
    setVal("#themeSelect", tema); setVal("#setTema", tema);
    setVal("#textSelect", testo); setVal("#setTesto", testo);
    setVal("#densitySelect", densita); setVal("#setDensita", densita);
  }
  function bgMode(hex){
    if(hex === "#000000") return "oled";
    var lum = [1,3,5].reduce(function(acc, i, idx){
      var c = parseInt(hex.substr(i,2), 16) / 255;
      c = c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
      return acc + c * [0.2126, 0.7152, 0.0722][idx];
    }, 0);
    return lum < 0.18 ? "scuro" : "chiaro";
  }
  function applyImpostazioni(raw){
    var p = parse(raw), root = document.documentElement;
    root.setAttribute("data-contrast", p.contrast ? "alto" : "normale");
    root.setAttribute("data-motion", p.motion ? "ridotto" : "normale");
    if(p.side === "sinistra" || p.side === "destra")
      root.setAttribute("data-side", p.side);
    if(isFinite(+p.sideW) && +p.sideW > 0)
      root.style.setProperty("--side-panel-w",
        Math.max(320, Math.min(640, +p.sideW)) + "px");
    if(isFinite(+p.tokenName) && +p.tokenName > 0)
      root.style.setProperty("--token-name-size",
        Math.max(9, Math.min(16, +p.tokenName)) + "px");
    if(isFinite(+p.tokenScale) && +p.tokenScale > 0)
      window.__braciereTokenScale =
        Math.max(70, Math.min(150, +p.tokenScale)) / 100;
    var accent = /^#[0-9a-f]{6}$/i.test(p.accent || "") ? p.accent : "";
    if(accent){
      root.style.setProperty("--ember", accent);
      root.style.setProperty("--ember2", accent);
    }
    /* sfondo/OLED: palette precisa del modulo K se esposta, altrimenti
       attributo + variabile (il CSS ha i valori di ripiego) */
    var bg = /^#[0-9a-f]{6}$/i.test(p.bg || "")
      ? String(p.bg).toLowerCase() : "";
    if(typeof window.__braciereBgApplica === "function"){
      window.__braciereBgApplica(bg, {
        contrastoAlto: !!p.contrast,
        accentoPersonalizzato: !!accent });
      if(accent){
        root.style.setProperty("--ember", accent);
        root.style.setProperty("--ember2", accent);
      }
    }else if(bg){
      root.setAttribute("data-v22-bg", bgMode(bg));
      root.style.setProperty("--v22-bg", bg);
    }else{
      root.removeAttribute("data-v22-bg");
      ["--v22-bg","--ink","--muted"].forEach(function(v){
        root.style.removeProperty(v); });
      if(!accent){
        root.style.removeProperty("--ember");
        root.style.removeProperty("--ember2");
        root.style.removeProperty("--ember-ink");
      }
    }
    var texture = ["pergamena","pietra-neon"].indexOf(p.texture) >= 0
      ? p.texture : "nessuna";
    root.setAttribute("data-texture", texture);
    var tint = isFinite(+p.textureIntensity)
      ? Math.max(0, Math.min(100, +p.textureIntensity)) : 50;
    root.style.setProperty("--texture-intensita", String(tint / 100));
    setVal("#setTexture", texture);
    setVal("#setTextureIntensity", tint);
    var tlbl = document.querySelector("#setTextureIntensityVal");
    if(tlbl) tlbl.textContent = tint + "%";
    setVal("#setAccent", accent || "#b44d18");
    setCheck("#setContrast", p.contrast);
    setCheck("#setMotion", p.motion);
    if(p.tokenScale != null) setVal("#setTokenScale", p.tokenScale);
    if(p.tokenName != null) setVal("#setTokenName", p.tokenName);
    if(p.side) setVal("#setSide", p.side);
    if(p.sideW != null) setVal("#setSideW", p.sideW);
    var lbl = function(sel, txt){
      var el = document.querySelector(sel);
      if(el && txt != null) el.textContent = txt;
    };
    if(p.tokenScale != null) lbl("#setTokenScaleVal", p.tokenScale + "%");
    if(p.tokenName != null) lbl("#setTokenNameVal", p.tokenName + "px");
    if(p.sideW != null) lbl("#setSideWVal", p.sideW + "px");
  }
  function applySliceB(raw){
    var s = parse(raw), root = document.documentElement;
    var skin = SKINS.indexOf(s.skin) >= 0 ? s.skin : "nessuno";
    var api = window.__braciere30B;
    if(api && typeof api.setSkin === "function" &&
       !window.__BRACIERE_PLAYER_MODE__){
      /* aggiorna anche lo stato in memoria slice-B: un suo persist()
         successivo non deve riscrivere la skin vecchia */
      applying = true;
      try{ api.setSkin(skin, true); }catch(e){}
      applying = false;
      lastSeen["braciere-30-slice-b-v1"] =
        readRaw("braciere-30-slice-b-v1");
    }else{
      if(skin === "nessuno") root.removeAttribute("data-b30-skin");
      else root.setAttribute("data-b30-skin", skin);
      setVal("#b30Skin", skin);
    }
    var a = (s.a11y && typeof s.a11y === "object") ? s.a11y : {};
    root.classList.toggle("b30-focus", a.focus !== false);
    root.classList.toggle("b30-contrast", !!a.contrast);
    root.classList.toggle("b30-reduce-motion", !!a.reduceMotion);
    /* a11y via checkbox slice-B: il loro handler aggiorna anche lo
       stato in memoria, cosi un persist() successivo non la revertisce */
    [["#b30A11yFocus", a.focus !== false],
     ["#b30A11yContrast", !!a.contrast],
     ["#b30A11yMotion", !!a.reduceMotion]].forEach(function(pair){
      var el = document.querySelector(pair[0]);
      if(!el) return;
      if(el.checked !== pair[1]){
        el.checked = pair[1];
        applying = true;
        try{ el.dispatchEvent(new Event("change")); }catch(e){}
        applying = false;
        lastSeen["braciere-30-slice-b-v1"] =
          readRaw("braciere-30-slice-b-v1");
      }
    });
  }
  function applyKey(key, raw){
    if(key === KEYS[0]) applyTema(raw);
    else if(key === KEYS[1]) applyImpostazioni(raw);
    else if(key === KEYS[2]) applySliceB(raw);
    redraw();
  }
  /* valore nuovo arrivato da un altro canale/finestra */
  function receive(key, raw, subset){
    if(KEYS.indexOf(key) < 0) return;
    if(subset && key === KEYS[2]){
      /* solo skin/a11y: fonde nello slice-B locale senza toccare
         livelli/effetti/vision di questa finestra */
      var inc = parse(raw), cur = parse(readRaw(key));
      cur.skin = inc.skin; cur.a11y = inc.a11y;
      raw = JSON.stringify(cur);
    }
    if(raw === lastSeen[key]) return;
    lastSeen[key] = raw;
    /* allinea anche lo storage locale (in Tauri ogni webview ha il
       suo): senza riecheggiare, il guard applying blocca il broadcast */
    if(readRaw(key) !== raw){
      applying = true;
      try{
        if(raw == null) window.localStorage.removeItem(key);
        else window.localStorage.setItem(key, raw);
      }catch(e){}
      applying = false;
    }
    applyKey(key, raw);
    /* i moduli esistenti (applyPrefs/palette sfondo/controlli) si
       riallineano dal loro listener storage */
    try{
      window.dispatchEvent(new StorageEvent("storage", {
        key: key, newValue: raw, url: window.location.href }));
    }catch(e){}
  }
  function broadcast(key, raw){
    if(!channel) return;
    var msg = { type: "aspetto", origin: origin, key: key,
                value: raw, subset: false };
    if(key === KEYS[2]){
      var s = parse(raw);
      msg.value = JSON.stringify({ skin: s.skin, a11y: s.a11y });
      msg.subset = true;
    }
    try{ channel.postMessage(msg); }catch(e){}
  }
  try{
    if(typeof BroadcastChannel !== "undefined"){
      channel = new BroadcastChannel("braciere-aspetto");
      channel.onmessage = function(e){
        var d = e.data || {};
        if(d.type !== "aspetto" || d.origin === origin) return;
        receive(d.key, d.value, !!d.subset);
      };
    }
  }catch(e){ channel = null; }
  window.addEventListener("storage", function(e){
    if(KEYS.indexOf(e.key) < 0) return;
    if(e.newValue === lastSeen[e.key]) return;
    lastSeen[e.key] = e.newValue;
    applyKey(e.key, e.newValue);
  });
  /* intercetta le scritture locali aspetto (qualunque modulo le faccia:
     Archivio, Impostazioni, skin, ripristino) e le trasmette subito */
  try{
    var ls = window.localStorage;
    var origSet = ls.setItem.bind(ls);
    var origRemove = ls.removeItem.bind(ls);
    var wrappedSet = function(key, value){
      var out = origSet(key, value);
      key = String(key); value = String(value);
      if(!applying && KEYS.indexOf(key) >= 0 &&
         lastSeen[key] !== value){
        lastSeen[key] = value;
        broadcast(key, value);
      }
      return out;
    };
    var wrappedRemove = function(key){
      var out = origRemove(key);
      key = String(key);
      if(!applying && KEYS.indexOf(key) >= 0 && lastSeen[key] !== null){
        lastSeen[key] = null;
        broadcast(key, null);
      }
      return out;
    };
    try{
      Object.defineProperty(ls, "setItem",
        { value: wrappedSet, configurable: true, writable: true });
      Object.defineProperty(ls, "removeItem",
        { value: wrappedRemove, configurable: true, writable: true });
    }catch(e){
      Storage.prototype.setItem = function(k, v){
        var r = origSet(k, v);
        if(this === ls && !applying && KEYS.indexOf(String(k)) >= 0 &&
           lastSeen[String(k)] !== String(v)){
          lastSeen[String(k)] = String(v);
          broadcast(String(k), String(v));
        }
        return r;
      };
    }
  }catch(e){}
  /* riserva: polling leggero (storage condiviso senza evento, relay
     caduto, scritture che bypassano setItem) */
  setInterval(function(){
    KEYS.forEach(function(key){
      var raw = readRaw(key);
      if(raw !== lastSeen[key]) receive(key, raw, false);
    });
  }, 800);
  /* API per test/diagnostica */
  window.__braciereAspettoSyncApi = {
    keys: KEYS.slice(), origin: origin,
    applyKey: applyKey, receive: receive,
    lastSeen: function(){ return Object.assign({}, lastSeen); }
  };
})();
