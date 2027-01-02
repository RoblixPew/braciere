
/* Braciere 3.0 slice-a.js */
/* =====================================================================
   Braciere 3.0 — Slice A: tempo reale + chat + contrassegni +
   spettatore + vocale. LAYER ADDITIVO: incollare come ultimo
   <script> prima di 


</body> in index.html (2.2.0). Non modifica il
   sorgente: avvolge hook globali esistenti (sessionHandlePlayerData,
   sessionSend, sessionPersonalize, addFogOp, joinApplySnapshot,
   window.__braciereTokenMoved, Dice3D.throwSpecs) e si aggancia alle
   connessioni esistenti (dmSession.players[].conn, joinState.conn,
   dmSession.peer / joinState.peer per le chiamate PeerJS).
   Protocollo: stessi messaggi {v:SESSION_PROTO, t:...} sul canale
   dati esistente; tipi nuovi rt-token/rt-token-hide/rt-move/rt-fog/
   rt-dice/chat/chat-ack/chat-history/mark/mark-ack/mark-clear/
   voice/voice-roster/rt-welcome/rt-config. Client vecchi li ignorano
   (entrambi i gestori scartano i tipi sconosciuti).
   Sicurezza: ai giocatori/spettatori arriva solo ciò che è già nello
   snapshot sanificato (buildPlayerSnapshot) o meno: pedine visibili
   e fuori nebbia, ops nebbia, forme dei dadi senza etichette/nomi,
   chat validata lato DM (nome deciso dal DM). Nessun segreto, nessun
   dato di stato DM (note, spilli, HP esatti, schede altrui).
   ===================================================================== */
(function () {
  "use strict";
  var G = typeof window !== "undefined" ? window : globalThis;
  if (G.__braciere30A) return;

  /* ---------- costanti ---------- */
  var RT_MS = 33;                 /* ~30 fps streaming */
  var CHAT_MAX = 500, CHAT_KEEP = 100, CHAT_HISTORY = 50;
  var MARK_TTL = 20000, MARK_MAX = 24, MARK_POINTS = 64;
  var VOICE_MAX = 8;
  var PALETTE = ["#4d7c3a", "#38618c", "#7a4a8c", "#a03a5c",
                 "#2f7d74", "#8a6a24", "#c14e12", "#5b6abf"];

  /* ---------- utilità pure (testabili) ---------- */
  function isNum(v) { return typeof v === "number" && isFinite(v); }
  function clampN(v, a, b) { return Math.min(b, Math.max(a, v)); }
  function uid(p) {
    return (p || "a") + Date.now().toString(36) + "-" +
      Math.random().toString(36).slice(2, 9);
  }
  function cleanChatText(raw) {
    if (typeof raw !== "string") return "";
    var t = raw.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
      .replace(/\s+/g, " ").trim();
    return t.length > CHAT_MAX ? t.slice(0, CHAT_MAX) : t;
  }
  function cleanName(raw, fallback) {
    var t = cleanChatText(String(raw == null ? "" : raw)).slice(0, 40);
    return t || fallback || "Giocatore";
  }
  /* bucket: max eventi per finestra scorrevole */
  function rateOk(store, key, max, windowMs, now) {
    now = now || Date.now();
    var arr = (store[key] || []).filter(function (t) {
      return now - t < windowMs;
    });
    if (arr.length >= max) { store[key] = arr; return false; }
    arr.push(now); store[key] = arr; return true;
  }
  /* punti contrassegno: valida forma/conteggio/limiti mappa.
     Ritorna array pulito [{x,y}...] o null. Il controllo nebbia è
     separato (richiede pointFogged lato DM). */
  function validateMarkPoints(kind, points, mapW, mapH) {
    if (!Array.isArray(points)) return null;
    var need = kind === "ping" ? 1 : kind === "freccia" ? 2 : 0;
    if (kind !== "ping" && kind !== "freccia" && kind !== "disegno")
      return null;
    if (need && points.length !== need) return null;
    if (kind === "disegno" &&
        (points.length < 2 || points.length > MARK_POINTS)) return null;
    if (!isNum(mapW) || !isNum(mapH) || mapW <= 0 || mapH <= 0 ||
        mapW > 20000 || mapH > 20000) return null;
    var out = [], len = 0;
    for (var i = 0; i < points.length; i++) {
      var p = points[i];
      if (!p || !isNum(p.x) || !isNum(p.y)) return null;
      if (p.x < 0 || p.y < 0 || p.x > mapW || p.y > mapH) return null;
      var q = { x: Math.round(p.x), y: Math.round(p.y) };
      if (out.length) {
        var d = Math.hypot(q.x - out[out.length - 1].x,
                           q.y - out[out.length - 1].y);
        if (kind === "disegno" && d < 4) continue;
        len += d;
      }
      out.push(q);
    }
    if (kind === "disegno" && out.length < 2) return null;
    if (len > 4 * Math.hypot(mapW, mapH)) return null;
    return out;
  }
  function validFogShape(s) {
    if (!s || typeof s !== "object") return null;
    if (s.type === "circle" && isNum(s.x) && isNum(s.y) && isNum(s.r))
      return { type: "circle", x: s.x, y: s.y, r: clampN(s.r, 1, 2000) };
    if (s.type === "rect" && isNum(s.x) && isNum(s.y) &&
        isNum(s.w) && isNum(s.h))
      return { type: "rect", x: s.x, y: s.y,
               w: clampN(s.w, 0, 20000), h: clampN(s.h, 0, 20000) };
    if (s.type === "cells" && Array.isArray(s.runs) &&
        s.runs.length <= 400) {
      var runs = [];
      for (var i = 0; i < s.runs.length; i++) {
        var r = s.runs[i];
        if (!Array.isArray(r) || r.length !== 3 ||
            !r.every(isNum)) return null;
        runs.push([r[0] | 0, r[1] | 0, r[2] | 0]);
      }
      return { type: "cells", cell: isNum(s.cell) ? s.cell : 25,
               runs: runs };
    }
    return null;
  }

  var api = { version: "3.0.0-slice-a", cleanChatText: cleanChatText,
    validateMarkPoints: validateMarkPoints, rateOk: rateOk,
    validFogShape: validFogShape };
  G.__braciere30A = api;
  if (typeof module !== "undefined" && module.exports)
    module.exports = api;
  if (typeof document === "undefined") return;

  /* ---------- ruolo spettatore da URL ----------
     #join=CODICE&ruolo=spettatore è già modalità giocatori; il solo
     #spettatore non è riconosciuto dal boot 2.2.0: si ricarica come
     #giocatori ricordando il ruolo (integrazione ideale: aggiungere
     "spettatore" alla regex di boot, vedi note). */
  var hash = G.location.hash || "";
  var wantSpectator = /spettatore/i.test(hash);
  try {
    if (wantSpectator) sessionStorage.setItem("b30-ruolo", "spettatore");
  } catch (e) {}
  if (wantSpectator && !G.__BRACIERE_PLAYER_MODE__) {
    /* Conserva codice e ruolo nel ricaricamento. Eventuali
       &relay=… di inviti 4.x vengono ignorati, mai propagati. */
    var keep = "#giocatori";
    try {
      var core = G.BraciereSessionCore;
      var inv = core && core.parseInvite
        ? core.parseInvite(G.location.href || "") : null;
      if (inv && inv.code) keep = "#join=" + core.formatCode(inv.code);
      keep += "&ruolo=spettatore";
    } catch (e) {}
    G.location.replace(G.location.pathname + G.location.search + keep);
    return;
  }

  var isPlayer = !!G.__BRACIERE_PLAYER_MODE__;
  var isJoin = G.__BRACIERE_JOIN_CODE__ != null;
  var isPanel = !!G.__BRACIERE_PANEL_MODE__;
  var mode = isJoin ? "join" : isPlayer ? "player" : "dm";

  var A = {
    role: "giocatore",            /* lato join: giocatore|spettatore */
    connId: "",                   /* assegnato dal DM (rt-welcome) */
    spectatorChat: false,         /* config DM */
    voiceEnabled: true,           /* config DM */
    chat: [], chatSeen: {}, unread: 0, panelOpen: false,
    marks: [], markTool: null, markDraft: null, myMarkCids: {},
    rates: {},                    /* rate limit lato client */
    rtFogOps: [], rtFogSeq: -1,   /* anti-regressione snapshot */
    tokenLast: {}, tokenQueue: {}, tokenTimer: null,
    fogQueue: [], fogTimer: null, fogStreamedN: -1, fogMapKey: "",
    diceTimer: null,
    voice: { on: false, muted: true, listenOnly: false, stream: null,
             calls: {}, audios: {}, roster: [], rosterEnabled: true,
             speaking: {} },
    dmVoiceOn: false, dmMuted: true, dmStream: null,
    attachedConn: null, attachedPeer: null, ownDrag: null
  };
  api.state = A;
  try {
    if (sessionStorage.getItem("b30-ruolo") === "spettatore" ||
        localStorage.getItem("b30-ruolo") === "spettatore")
      A.role = "spettatore";
  } catch (e) {}

  function fn(name) {
    return typeof G[name] === "function" ? G[name] : null;
  }
  function proto() {
    return typeof G.SESSION_PROTO === "number" ? G.SESSION_PROTO : 1;
  }
  function toast(msg, err) {
    var f = fn("showGlobalToast");
    if (f) f(msg, !!err);
    else if (mode === "join" && fn("joinPill")) G.joinPill(msg, err ? "off" : "on");
  }
  function mapSizeDM() {
    var f = fn("worldSize");
    if (f) { try { return f(); } catch (e) {} }
    var m = (G.state && G.state.map) || {};
    return { w: m.w || 1600, h: m.h || 1100 };
  }
  function foggedDM(x, y) {
    var f = fn("pointFogged");
    if (!f) return false;
    try { return !!f({ x: x, y: y }); } catch (e) { return true; }
  }
  /* un contrassegno è trasmissibile solo se NESSUN punto (e nessun
     campione lungo i segmenti) è sotto nebbia */
  function markFogged(points) {
    for (var i = 0; i < points.length; i++) {
      if (foggedDM(points[i].x, points[i].y)) return true;
      if (i > 0) {
        var a = points[i - 1], b = points[i];
        var steps = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 25);
        for (var s = 1; s < steps; s++)
          if (foggedDM(a.x + (b.x - a.x) * s / steps,
                       a.y + (b.y - a.y) * s / steps)) return true;
      }
    }
    return false;
  }

  /* ---------- trasporto ---------- */
  function dmPlayers() {
    var f = fn("sessionPlayerList");
    if (f) { try { return f(); } catch (e) {} }
    return [];
  }
  function dmActive() {
    return !!(G.dmSession && G.dmSession.active);
  }
  function dmSend(player, msg, droppable) {
    if (!player) return;
    if (droppable && fn("sessionBufferedAmount")) {
      try {
        if (G.sessionBufferedAmount(player) > 256 * 1024) return;
      } catch (e) {}
    }
    msg.v = proto();
    if (fn("sessionSend")) G.sessionSend(player, msg);
    else if (player.conn && player.conn.open) {
      try { player.conn.send(msg); } catch (e) {}
    }
  }
  function dmBroadcast(msg, opts) {
    opts = opts || {};
    dmPlayers().forEach(function (p) {
      if (opts.except && p === opts.except) return;
      if (opts.only && p !== opts.only) return;
      dmSend(p, Object.assign({}, msg), opts.droppable);
    });
    /* vista giocatori locale (#player / anteprima): stesso messaggio
       sul BroadcastChannel esistente "braciere-giocatori" */
    if (opts.local !== false && G.playerChannel) {
      try {
        G.playerChannel.postMessage(
          { type: "b30", msg: Object.assign({ v: proto() }, msg) });
      } catch (e) {}
    }
  }
  function joinSend(msg) {
    var js = G.joinState;
    if (!js || !js.conn || !js.conn.open || !js.welcomed) return false;
    msg.v = proto();
    try { js.conn.send(msg); return true; } catch (e) { return false; }
  }
  function playerScreen() {
    if (mode === "join" && G.joinState && G.joinState.screen)
      return G.joinState.screen;
    return G.playerWindowScreen || null;
  }
  function playerSnap() {
    var sc = playerScreen();
    if (sc && sc.snapshot) return sc.snapshot;
    return (G.joinState && G.joinState.lastSnap) || null;
  }

  /* =================================================================
     UI: pannello flottante chat + vocale, toolbar contrassegni,
     overlay dadi. Italiano, textContent ovunque (niente innerHTML
     con dati remoti).
     ================================================================= */
  var ui = {};
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function injectCss() {
    if (document.getElementById("b30-css")) return;
    var st = el("style"); st.id = "b30-css";
    st.textContent =
      ".b30-fab{position:fixed;right:14px;bottom:calc(14px + var(--bottom-pad,0px));z-index:1200;" +
      "background:var(--ember,#b44d18);color:var(--ember-ink,#fff7ea);border:0;border-radius:999px;" +
      "padding:11px 16px;font:700 14px system-ui;box-shadow:var(--shadow,0 8px 24px rgba(0,0,0,.3));cursor:pointer}" +
      ".b30-fab .b30-badge{background:#fff;color:#b44d18;border-radius:999px;padding:0 7px;margin-left:6px}" +
      ".b30-panel{position:fixed;right:14px;bottom:calc(66px + var(--bottom-pad,0px));z-index:1200;width:min(360px,calc(100vw - 28px));" +
      "max-height:min(70vh,560px);display:flex;flex-direction:column;background:var(--panel,#fffaf0);color:var(--ink,#2c2115);" +
      "border:1px solid var(--line,#d8c49c);border-radius:16px;box-shadow:var(--shadow,0 12px 32px rgba(0,0,0,.35));overflow:hidden}" +
      ".b30-panel[hidden]{display:none}" +
      ".b30-head{display:flex;align-items:center;gap:8px;padding:10px 12px;border-bottom:1px solid var(--line,#d8c49c);font-weight:800}" +
      ".b30-head .sp{flex:1}.b30-x{border:0;background:none;font-size:18px;cursor:pointer;color:inherit}" +
      ".b30-log{flex:1;overflow-y:auto;padding:10px 12px;display:flex;flex-direction:column;gap:7px;min-height:120px}" +
      ".b30-msg{font-size:14px;line-height:1.35;word-break:break-word}" +
      ".b30-msg b{color:var(--ember,#b44d18)}" +
      ".b30-msg.whisper{background:var(--panel2,#f7ecd4);border-radius:10px;padding:6px 8px}" +
      ".b30-msg .tag{font-size:11px;font-weight:800;text-transform:uppercase;opacity:.75}" +
      ".b30-msg.sys{opacity:.75;font-style:italic}" +
      ".b30-form{display:flex;gap:6px;padding:10px;border-top:1px solid var(--line,#d8c49c)}" +
      ".b30-form select{max-width:118px}.b30-form input{flex:1;min-width:0}" +
      ".b30-form input,.b30-form select{padding:9px;border:1px solid var(--line,#d8c49c);border-radius:10px;" +
      "background:var(--panel2,#f7ecd4);color:inherit;font:inherit}" +
      ".b30-btn{border:1px solid var(--line,#d8c49c);background:var(--panel2,#f7ecd4);color:inherit;" +
      "border-radius:10px;padding:8px 11px;font:700 13px system-ui;cursor:pointer}" +
      ".b30-btn[aria-pressed=true]{background:var(--ember,#b44d18);color:var(--ember-ink,#fff7ea)}" +
      ".b30-btn:disabled{opacity:.5;cursor:not-allowed}" +
      ".b30-voice{padding:8px 12px;border-top:1px solid var(--line,#d8c49c);font-size:13px}" +
      ".b30-voice .row{display:flex;gap:6px;flex-wrap:wrap;align-items:center}" +
      ".b30-voice ul{list-style:none;margin:6px 0 0;padding:0}" +
      ".b30-voice li{padding:2px 0}.b30-dot{display:inline-block;width:9px;height:9px;border-radius:50%;" +
      "background:#999;margin-right:6px}.b30-dot.on{background:var(--good,#4d7c3a)}" +
      ".b30-tools{position:fixed;left:14px;bottom:calc(14px + var(--bottom-pad,0px));z-index:1190;display:flex;gap:6px;flex-wrap:wrap;max-width:60vw}" +
      ".b30-tools .b30-btn{box-shadow:var(--shadow,0 6px 18px rgba(0,0,0,.25))}" +
      ".b30-mark-layer{position:absolute;inset:0;overflow:hidden;pointer-events:none;z-index:7}" +
      ".b30-mark-layer svg{position:absolute;inset:0;width:100%;height:100%}" +
      ".b30-dice{position:fixed;left:50%;bottom:calc(84px + var(--bottom-pad,0px));transform:translateX(-50%);z-index:1180;" +
      "background:rgba(24,17,10,.88);border-radius:16px;padding:12px 16px;color:#f6e8cb;text-align:center;min-width:200px}" +
      ".b30-dice[hidden]{display:none}.b30-tray{position:relative;height:74px;min-width:220px}" +
      ".b30-die{position:absolute;width:40px;height:40px;margin:-20px 0 0 -20px;border-radius:9px;" +
      "background:var(--ember,#b44d18);color:#fff;display:flex;align-items:center;justify-content:center;" +
      "font:800 13px system-ui;transition:left .05s linear,top .05s linear}" +
      ".b30-die.settled{background:var(--good,#4d7c3a)}" +
      "@media (prefers-reduced-motion:reduce){.b30-die{transition:none}}";
    document.head.appendChild(st);
  }
  function buildUi() {
    if (isPanel || ui.fab) return;
    injectCss();
    ui.fab = el("button", "b30-fab", "Chat");
    ui.fab.type = "button";
    ui.badge = el("span", "b30-badge", ""); ui.badge.hidden = true;
    ui.fab.appendChild(ui.badge);
    ui.fab.setAttribute("aria-expanded", "false");
    ui.panel = el("section", "b30-panel");
    ui.panel.hidden = true;
    ui.panel.setAttribute("aria-label", "Chat di sessione e vocale");
    var head = el("div", "b30-head");
    ui.title = el("span", "", mode === "dm" ? "Chat del tavolo" : "Chat");
    var sp = el("span", "sp");
    var x = el("button", "b30-x", "×"); x.type = "button";
    x.setAttribute("aria-label", "Chiudi chat");
    head.append(ui.title, sp, x);
    ui.log = el("div", "b30-log");
    ui.log.setAttribute("role", "log");
    ui.log.setAttribute("aria-live", "polite");
    ui.voiceBox = el("div", "b30-voice");
    var form = el("div", "b30-form");
    ui.scope = el("select");
    ui.scope.setAttribute("aria-label", "Destinatario del messaggio");
    ui.input = el("input");
    ui.input.type = "text"; ui.input.maxLength = CHAT_MAX;
    ui.input.placeholder = "Scrivi al gruppo…";
    ui.input.setAttribute("aria-label", "Messaggio di chat");
    ui.sendBtn = el("button", "b30-btn", "Invia"); ui.sendBtn.type = "button";
    form.append(ui.scope, ui.input, ui.sendBtn);
    ui.panel.append(head, ui.log, ui.voiceBox, form);
    document.body.append(ui.fab, ui.panel);

    ui.tools = el("div", "b30-tools");
    ui.tools.setAttribute("aria-label", "Contrassegni sulla mappa");
    [["ping", "Segnala"], ["freccia", "Freccia"],
     ["disegno", "Disegna"]].forEach(function (pair) {
      var b = el("button", "b30-btn", pair[1]); b.type = "button";
      b.dataset.b30Tool = pair[0];
      b.setAttribute("aria-pressed", "false");
      b.title = pair[0] === "ping"
        ? "Tocca la mappa per segnalare un punto a tutti"
        : pair[0] === "freccia"
          ? "Trascina sulla mappa per disegnare una freccia temporanea"
          : "Trascina sulla mappa per un disegno temporaneo";
      b.addEventListener("click", function () {
        setMarkTool(A.markTool === pair[0] ? null : pair[0]);
      });
      ui.tools.appendChild(b);
    });
    var clear = el("button", "b30-btn",
      mode === "dm" ? "Pulisci segni" : "Cancella i miei segni");
    clear.type = "button";
    clear.addEventListener("click", clearMarks);
    ui.tools.appendChild(clear);
    document.body.appendChild(ui.tools);

    ui.dice = el("div", "b30-dice"); ui.dice.hidden = true;
    ui.diceTray = el("div", "b30-tray");
    ui.diceTxt = el("div", "", "Rotolano i dadi del DM…");
    ui.dice.append(ui.diceTray, ui.diceTxt);
    document.body.appendChild(ui.dice);

    function toggle(open) {
      A.panelOpen = open == null ? !A.panelOpen : open;
      ui.panel.hidden = !A.panelOpen;
      ui.fab.setAttribute("aria-expanded", String(A.panelOpen));
      if (A.panelOpen) {
        A.unread = 0; renderBadge(); scrollLog();
        refreshScope(); renderVoice();
      }
    }
    ui.toggle = toggle;
    ui.fab.addEventListener("click", function () { toggle(); });
    x.addEventListener("click", function () { toggle(false); });
    ui.sendBtn.addEventListener("click", sendChatFromUi);
    ui.input.addEventListener("keydown", function (e) {
      if (e.key === "Enter") { e.preventDefault(); sendChatFromUi(); }
      e.stopPropagation();
    });
    refreshScope(); renderVoice(); refreshVisibility();
  }
  function renderBadge() {
    if (!ui.badge) return;
    ui.badge.hidden = !A.unread;
    ui.badge.textContent = A.unread > 9 ? "9+" : String(A.unread);
  }
  function scrollLog() {
    if (ui.log) ui.log.scrollTop = ui.log.scrollHeight;
  }
  function refreshVisibility() {
    if (!ui.fab) return;
    var show = mode === "dm" ||
      (mode === "join" && G.joinState && G.joinState.welcomed);
    ui.fab.hidden = !show;
    ui.tools.hidden = !show || (mode === "join" && A.role === "spettatore");
    if (!show) { ui.panel.hidden = true; A.panelOpen = false; }
    var ro = mode === "join" && A.role === "spettatore" &&
      !A.spectatorChat;
    ui.input.disabled = !!ro;
    ui.sendBtn.disabled = !!ro;
    ui.scope.disabled = !!ro;
    ui.input.placeholder = ro
      ? "Spettatore: sola vista, chat in lettura"
      : "Scrivi al gruppo…";
    ui.title.textContent = mode === "dm" ? "Chat del tavolo"
      : A.role === "spettatore" ? "Chat (spettatore)" : "Chat";
  }
  function refreshScope() {
    if (!ui.scope) return;
    var prev = ui.scope.value;
    ui.scope.innerHTML = "";
    function opt(v, t) {
      var o = el("option", "", t); o.value = v; ui.scope.appendChild(o);
    }
    if (mode === "dm") {
      opt("", "Tutti");
      dmPlayers().forEach(function (p) {
        opt(p.connId, "Sussurro: " + cleanName(p.name) +
          (p.__aRole === "spettatore" ? " (spettatore)" : ""));
      });
    } else {
      opt("gruppo", "Gruppo");
      opt("dm", "Sussurro al DM");
    }
    if ([].some.call(ui.scope.options, function (o) {
      return o.value === prev;
    })) ui.scope.value = prev;
  }

  /* ---------- chat ---------- */
  function appendChat(item) {
    if (!item || A.chatSeen[item.id]) return;
    A.chatSeen[item.id] = 1;
    A.chat.push(item);
    if (A.chat.length > CHAT_KEEP) {
      var old = A.chat.splice(0, A.chat.length - CHAT_KEEP);
      old.forEach(function (o) { delete A.chatSeen[o.id]; });
    }
    if (ui.log) {
      var row = el("div", "b30-msg" +
        (item.scope === "sussurro" ? " whisper" : "") +
        (item.sys ? " sys" : ""));
      if (item.scope === "sussurro")
        row.appendChild(el("span", "tag", "Sussurro · "));
      if (!item.sys) row.appendChild(el("b", "", item.from + ": "));
      row.appendChild(document.createTextNode(item.text));
      ui.log.appendChild(row);
      while (ui.log.children.length > CHAT_KEEP)
        ui.log.firstChild.remove();
      scrollLog();
    }
    if (!A.panelOpen && !item.mine) { A.unread++; renderBadge(); }
  }
  function sysChat(text) {
    appendChat({ id: uid("sys"), sys: true, from: "", text: text });
  }
  function sendChatFromUi() {
    var text = cleanChatText(ui.input.value);
    if (!text) return;
    if (!rateOk(A.rates, "chat-ui", 6, 10000)) {
      toast("Un attimo: troppi messaggi di fila.", true); return;
    }
    if (mode === "dm") {
      if (!dmActive()) {
        toast("Avvia prima la sessione giocatori per usare la chat.", true);
        return;
      }
      var toId = ui.scope.value || "";
      var item = { id: uid("c"), scope: toId ? "sussurro" : "gruppo",
        from: "DM", role: "dm", ts: Date.now(), text: text, mine: true };
      appendChat(item);
      if (toId) {
        var target = dmPlayers().filter(function (p) {
          return p.connId === toId;
        })[0];
        if (!target) { sysChat("Giocatore non più collegato: sussurro non consegnato."); return; }
        dmSend(target, { t: "chat", id: item.id, scope: "sussurro",
          from: "DM", role: "dm", ts: item.ts, text: text });
      } else {
        rememberGroupChat(item);
        dmBroadcast({ t: "chat", id: item.id, scope: "gruppo",
          from: "DM", role: "dm", ts: item.ts, text: text });
      }
    } else if (mode === "join") {
      if (!joinSend({ t: "chat", scope: ui.scope.value, text: text })) {
        toast("Non collegato: messaggio non inviato.", true); return;
      }
      /* eco autorevole dal DM: niente doppione locale */
    }
    ui.input.value = "";
  }
  var dmGroupHistory = [];
  function rememberGroupChat(item) {
    dmGroupHistory.push({ id: item.id, scope: "gruppo", from: item.from,
      role: item.role, ts: item.ts, text: item.text });
    if (dmGroupHistory.length > CHAT_HISTORY)
      dmGroupHistory.splice(0, dmGroupHistory.length - CHAT_HISTORY);
  }
  /* DM: chat da giocatore/spettatore. Nome e ruolo li decide il DM. */
  function dmHandleChat(player, data) {
    var ack = function (ok, msg) {
      dmSend(player, { t: "chat-ack", ok: ok, msg: msg });
    };
    if (player.__aRole === "spettatore" && !A.spectatorChat)
      return ack(false, "Sei spettatore: la chat è in sola lettura.");
    var text = cleanChatText(data.text);
    if (!text) return ack(false, "Messaggio vuoto.");
    player.__aRates = player.__aRates || {};
    if (!rateOk(player.__aRates, "chat", 8, 10000) ||
        !rateOk(player.__aRates, "chat-min", 30, 60000))
      return ack(false, "Un attimo: troppi messaggi di fila.");
    var scope = data.scope === "dm" ? "sussurro" : "gruppo";
    var item = { id: uid("c"), scope: scope,
      from: cleanName(player.name), role: player.__aRole || "giocatore",
      ts: Date.now(), text: text };
    appendChat(item);
    if (scope === "gruppo") {
      rememberGroupChat(item);
      dmBroadcast({ t: "chat", id: item.id, scope: scope,
        from: item.from, role: item.role, ts: item.ts, text: text });
    } else {
      dmSend(player, { t: "chat", id: item.id, scope: scope,
        from: item.from, role: item.role, ts: item.ts, text: text });
    }
  }

  /* =================================================================
     Contrassegni: ping / freccia / disegno temporaneo
     ================================================================= */
  function setMarkTool(tool) {
    A.markTool = tool; A.markDraft = null;
    if (ui.tools) [].forEach.call(
      ui.tools.querySelectorAll("[data-b30-tool]"), function (b) {
        b.setAttribute("aria-pressed",
          String(b.dataset.b30Tool === tool));
      });
    if (tool) toast(tool === "ping"
      ? "Tocca la mappa per segnalare il punto."
      : "Trascina sulla mappa; rilascia per inviare il segno.");
  }
  function markColorFor(player) {
    if (!player) return "#b44d18";
    if (!player.__aColor) {
      var h = 0, s = String(player.connId || player.name || "");
      for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
      player.__aColor = PALETTE[h % PALETTE.length];
    }
    return player.__aColor;
  }
  function showMark(mark) {
    A.marks = A.marks.filter(function (m) {
      return m.id !== mark.id && m.until > Date.now();
    });
    mark.until = Date.now() + MARK_TTL;
    A.marks.push(mark);
    while (A.marks.length > MARK_MAX) A.marks.shift();
    drawMarks();
  }
  function clearMarks() {
    if (mode === "dm") {
      A.marks = []; drawMarks();
      dmBroadcast({ t: "mark-clear", scope: "all" });
    } else if (mode === "join") {
      A.marks = A.marks.filter(function (m) { return !m.mine; });
      drawMarks();
      joinSend({ t: "mark-clear", scope: "mine" });
    }
  }
  function submitMark(kind, points) {
    var cid = uid("m");
    if (mode === "dm") {
      var ws = mapSizeDM();
      var pts = validateMarkPoints(kind, points, ws.w, ws.h);
      if (!pts) { toast("Segno non valido.", true); return; }
      var mark = { id: cid, kind: kind, points: pts, from: "DM",
        role: "dm", color: "#b44d18", mine: true };
      showMark(mark);
      if (markFogged(pts)) {
        toast("Segno sotto la nebbia: visibile solo a te, non trasmesso.", true);
        return;
      }
      dmBroadcast({ t: "mark", id: mark.id, kind: kind, points: pts,
        from: "DM", role: "dm", color: mark.color });
    } else if (mode === "join") {
      if (A.role === "spettatore") {
        toast("Spettatore: sola vista, niente segni.", true); return;
      }
      var snap = playerSnap();
      var mw = snap && snap.map ? snap.map.w : 1600;
      var mh = snap && snap.map ? snap.map.h : 1100;
      var p2 = validateMarkPoints(kind, points, mw, mh);
      if (!p2) { toast("Segno non valido.", true); return; }
      /* anteprima locale; l'eco del DM la sostituisce (stesso cid) */
      A.myMarkCids[cid] = 1;
      showMark({ id: cid, kind: kind, points: p2, from: "Tu",
        role: "giocatore", color: "#4d7c3a", mine: true });
      if (!joinSend({ t: "mark", cid: cid, kind: kind, points: p2 }))
        toast("Non collegato: segno non inviato.", true);
    }
  }
  function dmHandleMark(player, data) {
    var ack = function (ok, msg) {
      dmSend(player, { t: "mark-ack", ok: ok, msg: msg,
        cid: typeof data.cid === "string" ? data.cid.slice(0, 40) : "" });
    };
    if (player.__aRole === "spettatore")
      return ack(false, "Sei spettatore: sola vista, niente segni.");
    player.__aRates = player.__aRates || {};
    if (!rateOk(player.__aRates, "mark", 4, 10000))
      return ack(false, "Un attimo: troppi segni di fila.");
    var ws = mapSizeDM();
    var pts = validateMarkPoints(data.kind, data.points, ws.w, ws.h);
    if (!pts) return ack(false, "Segno non valido.");
    if (markFogged(pts))
      return ack(false, "Quel punto è sotto la nebbia: segno non mostrato.");
    var mark = { id: uid("m"), kind: data.kind, points: pts,
      owner: player.connId,
      from: cleanName(player.name), role: "giocatore",
      color: markColorFor(player) };
    showMark(mark);
    dmBroadcast({ t: "mark", id: mark.id, cid: data.cid || "",
      kind: mark.kind, points: pts, from: mark.from,
      role: "giocatore", color: mark.color });
    ack(true, "Segno mostrato a tutti sulla mappa.");
  }
  /* superfici mappa: DM #mapViewport (vista `view`), schermi
     giocatori .player-map (screen.view). SVG sopra tutto,
     pointer-events:none, ridisegnato a ogni tick finché ci sono segni. */
  function markSurfaces() {
    var out = [];
    var vp = document.querySelector("#mapViewport");
    if (vp && mode === "dm" && G.view)
      out.push({ container: vp, view: G.view });
    [G.joinState && G.joinState.screen, G.playerWindowScreen,
     G.previewScreen].forEach(function (sc) {
      if (sc && sc.mapEl && sc.view &&
          !out.some(function (o) { return o.container === sc.mapEl; }))
        out.push({ container: sc.mapEl, view: sc.view });
    });
    return out;
  }
  function drawMarks() {
    var now = Date.now();
    A.marks = A.marks.filter(function (m) { return m.until > now; });
    markSurfaces().forEach(function (surface) {
      var layer = surface.container.querySelector(":scope > .b30-mark-layer");
      if (!layer) {
        layer = el("div", "b30-mark-layer");
        layer.setAttribute("aria-hidden", "true");
        layer.appendChild(document.createElementNS(
          "http://www.w3.org/2000/svg", "svg"));
        surface.container.appendChild(layer);
      }
      var svg = layer.firstChild;
      var v = surface.view;
      if (!v || !isNum(v.scale)) { svg.innerHTML = ""; return; }
      var NS = "http://www.w3.org/2000/svg";
      var g = document.createElementNS(NS, "g");
      g.setAttribute("transform", "translate(" + v.ox + "," + v.oy +
        ") scale(" + v.scale + ")");
      A.marks.forEach(function (m) {
        var fade = clampN((m.until - now) / 3000, 0, 1);
        var wdt = 5 / Math.max(v.scale, .2);
        function shape(tag, attrs) {
          var n = document.createElementNS(NS, tag);
          Object.keys(attrs).forEach(function (k) {
            n.setAttribute(k, attrs[k]);
          });
          n.setAttribute("opacity", String(fade));
          g.appendChild(n); return n;
        }
        if (m.kind === "ping") {
          var p = m.points[0];
          shape("circle", { cx: p.x, cy: p.y, r: 34 / Math.max(v.scale, .35),
            fill: "none", stroke: m.color, "stroke-width": wdt });
          shape("circle", { cx: p.x, cy: p.y, r: 7 / Math.max(v.scale, .35),
            fill: m.color, stroke: "#f6e8cb", "stroke-width": wdt / 2 });
        } else {
          var d = m.points.map(function (p, i) {
            return (i ? "L" : "M") + p.x + "," + p.y;
          }).join(" ");
          shape("path", { d: d, fill: "none", stroke: m.color,
            "stroke-width": wdt, "stroke-linecap": "round",
            "stroke-linejoin": "round" });
          if (m.kind === "freccia" && m.points.length === 2) {
            var a = m.points[0], b = m.points[1];
            var ang = Math.atan2(b.y - a.y, b.x - a.x);
            var hl = 34 / Math.max(v.scale, .35);
            [2.65, -2.65].forEach(function (off) {
              shape("path", { d: "M" + b.x + "," + b.y + " L" +
                (b.x + hl * Math.cos(ang + off)) + "," +
                (b.y + hl * Math.sin(ang + off)),
                fill: "none", stroke: m.color, "stroke-width": wdt,
                "stroke-linecap": "round" });
            });
          }
        }
        var lp = m.points[m.points.length - 1];
        var label = shape("text", { x: lp.x, y: lp.y - 14 / Math.max(v.scale, .35),
          "text-anchor": "middle", fill: "#f6e8cb", stroke: "rgba(24,17,10,.8)",
          "stroke-width": 3 / Math.max(v.scale, .35), "paint-order": "stroke",
          "font-size": 15 / Math.max(v.scale, .35), "font-weight": "800" });
        label.textContent = m.from;
      });
      svg.innerHTML = "";
      svg.appendChild(g);
    });
  }
  /* cattura puntatore per i segni: solo quando uno strumento è
     armato; altrimenti il gesto resta alla mappa esistente. */
  var markPointerBound = false;
  function bindMarkPointer() {
    if (markPointerBound) return;
    markPointerBound = true;
    function surfaceFor(e) {
      var surfaces = markSurfaces();
      for (var i = 0; i < surfaces.length; i++)
        if (surfaces[i].container.contains(e.target)) return surfaces[i];
      return null;
    }
    function world(surface, e) {
      var rect = surface.container.getBoundingClientRect();
      var v = surface.view;
      if (!v || !v.scale) return null;
      return { x: (e.clientX - rect.left - v.ox) / v.scale,
               y: (e.clientY - rect.top - v.oy) / v.scale };
    }
    document.addEventListener("pointerdown", function (e) {
      if (!A.markTool || e.button > 0) return;
      var surface = surfaceFor(e); if (!surface) return;
      var p = world(surface, e); if (!p) return;
      e.preventDefault(); e.stopPropagation();
      A.markDraft = { kind: A.markTool, points: [p], id: e.pointerId,
        surface: surface };
    }, true);
    document.addEventListener("pointermove", function (e) {
      var d = A.markDraft;
      if (!d || d.id !== e.pointerId) return;
      e.preventDefault(); e.stopPropagation();
      var p = world(d.surface, e); if (!p) return;
      if (d.kind === "freccia") d.points = [d.points[0], p];
      else if (d.kind === "disegno") {
        var last = d.points[d.points.length - 1];
        if (Math.hypot(p.x - last.x, p.y - last.y) >= 10 &&
            d.points.length < MARK_POINTS) d.points.push(p);
      }
      A.marks = A.marks.filter(function (m) { return m.id !== "__draft"; });
      if (d.kind !== "ping")
        showMark({ id: "__draft", kind: d.kind, points: d.points.slice(),
          from: mode === "dm" ? "DM" : "Tu", role: mode,
          color: mode === "dm" ? "#b44d18" : "#4d7c3a" });
    }, true);
    document.addEventListener("pointerup", function (e) {
      var d = A.markDraft;
      if (!d || d.id !== e.pointerId) return;
      e.preventDefault(); e.stopPropagation();
      A.markDraft = null;
      A.marks = A.marks.filter(function (m) { return m.id !== "__draft"; });
      drawMarks();
      submitMark(d.kind, d.points);
      setMarkTool(null);
    }, true);
    document.addEventListener("pointercancel", function (e) {
      if (A.markDraft && A.markDraft.id === e.pointerId) {
        A.markDraft = null;
        A.marks = A.marks.filter(function (m) { return m.id !== "__draft"; });
        drawMarks();
      }
    }, true);
  }

  /* =================================================================
     Streaming tempo reale (~30 fps, messaggi leggeri, droppable)
     ================================================================= */
  /* --- pedine DM -> giocatori --- */
  function dmEntity(kind, id) {
    var list = kind === "creature"
      ? (G.state && G.state.creatures) : (G.state && G.state.characters);
    return (list || []).filter(function (x) { return x.id === id; })[0] || null;
  }
  function streamToken(kind, id, x, y, final) {
    if (mode !== "dm" || !dmActive()) return;
    var ent = dmEntity(kind, id);
    if (!ent) return;
    var key = kind + ":" + id;
    var visible = ent.visible !== false && !foggedDM(x, y);
    var last = A.tokenLast[key] || {};
    if (!visible) {
      if (last.visible) {
        A.tokenLast[key] = { visible: false };
        dmBroadcast({ t: "rt-token-hide", kind: kind,
          id: String(id),
          name: String(ent.name || ""), px: last.x, py: last.y },
          { droppable: true });
      }
      return;
    }
    A.tokenQueue[key] = { kind: kind, id: String(id),
      name: String(ent.name || ""), x: Math.round(x), y: Math.round(y),
      rot: Math.round(((ent.token && ent.token.rot) || 0) % 360),
      scalePct: clampN((ent.token && ent.token.scalePct) || 100, 40, 300),
      px: isNum(last.x) ? last.x : Math.round(x),
      py: isNum(last.y) ? last.y : Math.round(y), final: !!final };
    A.tokenLast[key] = { visible: true, x: Math.round(x), y: Math.round(y) };
    if (final) flushTokens();
    else if (!A.tokenTimer)
      A.tokenTimer = setTimeout(flushTokens, RT_MS);
  }
  function flushTokens() {
    if (A.tokenTimer) { clearTimeout(A.tokenTimer); A.tokenTimer = null; }
    Object.keys(A.tokenQueue).forEach(function (key) {
      var q = A.tokenQueue[key];
      dmBroadcast(Object.assign({ t: "rt-token" }, q),
        { droppable: !q.final });
    });
    A.tokenQueue = {};
  }
  /* giocatore: applica rt-token allo snapshot in mano e sposta solo
     il transform dell'elemento pedina (niente rebuild DOM a 30 fps;
     positionPlayerTokens resta l'autorità a ogni snapshot). */
  function applyRtToken(msg, hide) {
    var sc = playerScreen(), snap = playerSnap();
    if (!sc || !snap || !Array.isArray(snap.tokens)) return;
    var idx = -1;
    if (msg.id) idx = snap.tokens.findIndex(function (t) {
      return t.id && t.id === msg.id;
    });
    if (idx < 0 && msg.name) {
      var best = 1e18;
      snap.tokens.forEach(function (t, i) {
        if (t.name !== msg.name) return;
        var d = Math.hypot(t.x - (msg.px || 0), t.y - (msg.py || 0));
        if (d < best) { best = d; idx = i; }
      });
      if (best > 400) idx = -1;
    }
    if (idx < 0) return;
    var tok = snap.tokens[idx];
    var child = sc.tokensEl && sc.tokensEl.children[idx];
    if (hide) {
      if (child) child.style.display = "none";
      return;
    }
    if (isNum(msg.rot)) tok.rot = ((msg.rot % 360) + 360) % 360;
    if (isNum(msg.scalePct)) tok.scalePct = clampN(msg.scalePct, 40, 300);
    /* interpolazione ~90ms: il flusso a 30fps diventa movimento
       fluido anche con jitter di rete, senza ritardo percepito */
    var fromX = tok.x, fromY = tok.y, toX = msg.x, toY = msg.y;
    var animKey = (msg.kind || "") + ":" + (msg.id || msg.name || idx);
    A.tokenAnim = A.tokenAnim || {};
    if (A.tokenAnim[animKey]) cancelAnimationFrame(A.tokenAnim[animKey]);
    var t0 = performance.now();
    var stepAnim = function (now) {
      var k = Math.min(1, (now - t0) / 90);
      var e = 1 - Math.pow(1 - k, 2);
      tok.x = fromX + (toX - fromX) * e;
      tok.y = fromY + (toY - fromY) * e;
      if (child && sc.view) {
        var size = Math.max(14, Math.round(clampN(52 * sc.view.scale, 26, 66) *
          clampN(tok.scalePct || 100, 40, 300) / 100));
        child.style.display = "";
        child.style.width = size + "px";
        child.style.transform = "translate(" +
          (tok.x * sc.view.scale + sc.view.ox) + "px," +
          (tok.y * sc.view.scale + sc.view.oy) + "px) translate(-50%," +
          (-size / 2) + "px)";
        var disc = child.querySelector(".disc");
        if (disc) { disc.style.width = size + "px"; disc.style.height = size + "px";
          disc.style.transform = "rotate(" + (tok.rot || 0) + "deg)"; }
      }
      if (k < 1) A.tokenAnim[animKey] = requestAnimationFrame(stepAnim);
      else delete A.tokenAnim[animKey];
    };
    A.tokenAnim[animKey] = requestAnimationFrame(stepAnim);
  }
  /* --- pedina propria giocatore -> DM (rt-move) ---
     Il drag esistente invia "move" ogni 120 ms; qui si aggiunge un
     flusso a ~30 fps. Validazione DM identica a sessionHandleMove
     (assegnazione, blocchi, ancora+limite) ma senza snapshot/save a
     ogni frame: il "move" finale esistente resta l'autorità. */
  function dmHandleRtMove(player, data) {
    if (player.__aRole === "spettatore") return;
    player.__aRates = player.__aRates || {};
    if (!rateOk(player.__aRates, "rt-move", 35, 1000)) return;
    if (!G.dmSession || G.dmSession.moveLock || player.locked) return;
    var c = player.charId ? dmEntity("char", player.charId) : null;
    if (!c || !c.token) return;
    if (!isNum(data.x) || !isNum(data.y)) return;
    var ws = mapSizeDM();
    var x = clampN(data.x, 24, Math.max(24, ws.w - 24));
    var y = clampN(data.y, 24, Math.max(24, ws.h - 24));
    var now = Date.now();
    if (!player.moveAnchor || player.moveAnchor.charId !== c.id ||
        now - player.moveAnchor.at > 15000)
      player.moveAnchor = { charId: c.id, x: c.token.x, y: c.token.y, at: now };
    if (G.dmSession.moveLimit > 0) {
      var gs = (G.state.grid && G.state.grid.size) || 50;
      var maxDist = G.dmSession.moveLimit * gs;
      var dist = Math.hypot(x - player.moveAnchor.x,
                            y - player.moveAnchor.y);
      if (dist > maxDist + .01) {
        if (!dist) return;
        var k = maxDist / dist;
        x = player.moveAnchor.x + (x - player.moveAnchor.x) * k;
        y = player.moveAnchor.y + (y - player.moveAnchor.y) * k;
      }
    }
    var px = c.token.x, py = c.token.y;
    if (typeof G.__braciereSetTokenPos === "function")
      G.__braciereSetTokenPos(c, x, y, false);
    else { c.token.x = x; c.token.y = y; }
    if (fn("positionTokens")) G.positionTokens();
    if (!foggedDM(x, y) && c.visible !== false)
      dmBroadcast({ t: "rt-token", kind: "char", id: String(c.id),
        name: String(c.name || ""), x: Math.round(x), y: Math.round(y),
        px: Math.round(px), py: Math.round(py), final: false },
        { droppable: true, except: player });
  }
  function bindOwnDragStream() {
    if (mode !== "join") return;
    var sc = playerScreen();
    if (!sc || !sc.mapEl || sc.mapEl.__b30OwnBound) return;
    sc.mapEl.__b30OwnBound = true;
    function world(e) {
      var rect = sc.mapEl.getBoundingClientRect();
      return { x: (e.clientX - rect.left - sc.view.ox) / sc.view.scale,
               y: (e.clientY - rect.top - sc.view.oy) / sc.view.scale };
    }
    sc.mapEl.addEventListener("pointerdown", function (e) {
      var own = e.target.closest && e.target.closest(".token.own");
      var snap = playerSnap();
      if (!own || !snap || !snap.you || !snap.you.canMove ||
          A.role === "spettatore" || A.markTool) return;
      var tok = (snap.tokens || []).filter(function (t) {
        return t.id === snap.you.charId;
      })[0];
      var p = world(e);
      A.ownDrag = { id: e.pointerId, last: 0,
        dx: tok ? tok.x - p.x : 0, dy: tok ? tok.y - p.y : 0 };
    }, true);
    sc.mapEl.addEventListener("pointermove", function (e) {
      var d = A.ownDrag;
      if (!d || d.id !== e.pointerId) return;
      var now = Date.now();
      if (now - d.last < RT_MS) return;
      d.last = now;
      var p = world(e);
      joinSend({ t: "rt-move", x: Math.round(p.x + d.dx),
        y: Math.round(p.y + d.dy) });
    }, true);
    ["pointerup", "pointercancel"].forEach(function (ev) {
      sc.mapEl.addEventListener(ev, function (e) {
        if (A.ownDrag && A.ownDrag.id === e.pointerId) A.ownDrag = null;
      }, true);
    });
  }
  /* --- nebbia DM -> giocatori --- */
  function queueFogOp(op, shape) {
    if (mode !== "dm") return;
    var clean = validFogShape(shape);
    if (!clean || (op !== "reveal" && op !== "hide")) return;
    var n = (G.state && G.state.fog && G.state.fog.ops)
      ? G.state.fog.ops.length : 0;
    A.fogQueue.push({ i: n - 1, op: op, shape: clean });
    A.fogStreamedN = Math.max(A.fogStreamedN, n);
    if (!A.fogTimer) A.fogTimer = setTimeout(flushFog, RT_MS);
  }
  function flushFog() {
    if (A.fogTimer) { clearTimeout(A.fogTimer); A.fogTimer = null; }
    if (!A.fogQueue.length || !dmActive()) { A.fogQueue = []; return; }
    var ops = A.fogQueue.splice(0, 40);
    dmBroadcast({ t: "rt-fog", seq: G.dmSession.seq, ops: ops },
      { droppable: true });
    if (A.fogQueue.length) A.fogTimer = setTimeout(flushFog, RT_MS);
  }
  /* fallback: ops nebbia arrivate da una finestra staccata (sync
     pannelli) o da percorsi che non passano da addFogOp */
  function pollFogDiff() {
    if (mode !== "dm" || !G.state || !G.state.fog) return;
    var key = [G.state.map && G.state.map.name, G.state.map && G.state.map.w,
      G.state.map && G.state.map.h, G.state.map && G.state.map.seed].join("|");
    var ops = G.state.fog.ops || [];
    if (key !== A.fogMapKey || ops.length < A.fogStreamedN) {
      A.fogMapKey = key; A.fogStreamedN = ops.length; return;
    }
    if (dmActive() && ops.length > A.fogStreamedN) {
      for (var i = A.fogStreamedN; i < ops.length; i++)
        if (ops[i]) A.fogQueue.push({ i: i, op: ops[i].op,
          shape: validFogShape(ops[i].shape) });
      A.fogQueue = A.fogQueue.filter(function (o) { return o.shape; });
      A.fogStreamedN = ops.length;
      if (!A.fogTimer) A.fogTimer = setTimeout(flushFog, RT_MS);
    }
  }
  function applyRtFog(msg) {
    var sc = playerScreen(), snap = playerSnap();
    if (!sc || !snap || !Array.isArray(msg.ops)) return;
    if (!snap.fog || snap.fog.mode !== "fog")
      snap.fog = { mode: "fog", ops: [] };
    msg.ops.slice(0, 40).forEach(function (entry) {
      if (!entry || (entry.op !== "reveal" && entry.op !== "hide")) return;
      var shape = validFogShape(entry.shape);
      if (!shape) return;
      if (isNum(entry.i) && entry.i < snap.fog.ops.length) return;
      snap.fog.ops.push({ op: entry.op, shape: shape });
      A.rtFogOps.push({ i: snap.fog.ops.length - 1,
        op: entry.op, shape: shape });
    });
    if (isNum(msg.seq)) A.rtFogSeq = Math.max(A.rtFogSeq, msg.seq);
    if (A.rtFogOps.length > 300)
      A.rtFogOps.splice(0, A.rtFogOps.length - 300);
    if (fn("drawPlayerMap")) G.drawPlayerMap(sc);
  }
  /* --- mappa DM -> giocatori: delta oggetti/porte/disegni ---
     Poll leggero 50ms sullo snapshot SANIFICATO (stessa whitelist:
     trappole, etichette segrete e sotto-nebbia già esclusi): se
     disegno/sagome/griglia cambiano viaggia subito un rt-map
     leggero, senza aspettare snapshot completo (1,2s+250ms prima).
     Pedine: diff posizioni/rotazione/dimensione da ogni percorso
     (editor, tastiera, trascinamento stanza) -> rt-token 30fps. */
  function pollMapDiff() {
    if (mode !== "dm" || !G.state) return;
    /* pedine da qualsiasi percorso */
    [["char", G.state.characters], ["creature", G.state.creatures]]
      .forEach(function (pair) {
        (pair[1] || []).forEach(function (ent) {
          if (!ent || !ent.token) return;
          var key = pair[0] + ":" + ent.id;
          var cur = [Math.round(ent.token.x), Math.round(ent.token.y),
            Math.round(ent.token.rot || 0),
            Math.round(ent.token.scalePct || 100),
            ent.visible !== false].join("|");
          if (A.mapTokSeen && A.mapTokSeen[key] !== cur) {
            if (A.mapTokSeen[key] !== undefined)
              streamToken(pair[0], ent.id, ent.token.x, ent.token.y, false);
          }
          (A.mapTokSeen = A.mapTokSeen || {})[key] = cur;
        });
      });
    if (!dmActive() && !G.playerChannel) return;
    var snap;
    try { snap = G.buildPlayerSnapshot(); } catch (e) { return; }
    if (!snap) return;
    var payload = { drawing: snap.drawing, templates: snap.templates,
                    grid: snap.grid };
    var json;
    try { json = JSON.stringify(payload); } catch (e) { return; }
    if (json === A.mapDrawSeen) return;
    var first = A.mapDrawSeen === undefined;
    A.mapDrawSeen = json;
    if (first) return; /* baseline: lo snapshot iniziale copre */
    if (json.length > 60000) {
      /* disegno enorme: snapshot completo immediato, niente delta */
      if (fn("publishPlayerSnapshot")) G.publishPlayerSnapshot(true);
      return;
    }
    dmBroadcast({ t: "rt-map", drawing: payload.drawing,
      templates: payload.templates, grid: payload.grid },
      { droppable: false });
  }
  function applyRtMap(msg) {
    var sc = playerScreen(), snap = playerSnap();
    if (!sc || !snap) return;
    if (msg.drawing && Array.isArray(msg.drawing.objects))
      snap.drawing = { objects: msg.drawing.objects.slice(0, 600) };
    if (Array.isArray(msg.templates)) snap.templates = msg.templates.slice(0, 60);
    if (msg.grid) snap.grid = msg.grid;
    if (fn("drawPlayerMap")) G.drawPlayerMap(sc);
  }
  /* --- dadi DM -> giocatori: forme e posizioni, mai etichette --- */
  function streamDiceStart(specs) {
    if (mode !== "dm" || !dmActive()) return;
    var shapes = (specs || []).slice(0, 24).map(function (s) {
      return isNum(s.shape) ? s.shape : 6;
    });
    dmBroadcast({ t: "rt-dice", phase: "start", shapes: shapes },
      { droppable: true });
    if (A.diceTimer) clearInterval(A.diceTimer);
    A.diceTimer = setInterval(function () {
      var dice = G.__braciereDice;
      if (!dice || !dice.rolling || !dice.rolling()) {
        clearInterval(A.diceTimer); A.diceTimer = null; return;
      }
      var items = [];
      try {
        items = (dice.debugState().items || []).slice(0, 24).map(
          function (it) {
            return { s: it.shape,
              x: Math.round(it.pos[0] * 100) / 100,
              z: Math.round(it.pos[2] * 100) / 100,
              settled: !!it.settled };
          });
      } catch (e) {}
      if (items.length)
        dmBroadcast({ t: "rt-dice", phase: "frame", dice: items },
          { droppable: true });
    }, RT_MS);
  }
  function streamDiceDone(readings) {
    if (A.diceTimer) { clearInterval(A.diceTimer); A.diceTimer = null; }
    if (mode !== "dm" || !dmActive()) return;
    dmBroadcast({ t: "rt-dice", phase: "done",
      readings: (readings || []).slice(0, 72).map(function (r) {
        return isNum(r) ? r : null;
      }) }, { droppable: false });
  }
  var diceHideTimer = null;
  function applyRtDice(msg) {
    if (!ui.dice) return;
    if (msg.phase === "start") {
      ui.dice.hidden = false;
      ui.diceTxt.textContent = "Rotolano i dadi del DM…";
      ui.diceTray.innerHTML = "";
      (msg.shapes || []).slice(0, 24).forEach(function (s, i) {
        var d = el("span", "b30-die", "d" + s);
        d.style.left = (12 + (i % 6) * 16) + "%";
        d.style.top = (30 + Math.floor(i / 6) * 26) + "%";
        ui.diceTray.appendChild(d);
      });
      clearTimeout(diceHideTimer);
      diceHideTimer = setTimeout(function () { ui.dice.hidden = true; }, 15000);
    } else if (msg.phase === "frame") {
      ui.dice.hidden = false;
      (msg.dice || []).forEach(function (it, i) {
        var d = ui.diceTray.children[i];
        if (!d || !isNum(it.x) || !isNum(it.z)) return;
        d.style.left = clampN(50 + it.x * 9, 8, 92) + "%";
        d.style.top = clampN(50 + it.z * 16, 22, 82) + "%";
        d.classList.toggle("settled", !!it.settled);
      });
    } else if (msg.phase === "done") {
      var vals = (msg.readings || []).filter(isNum);
      ui.diceTxt.textContent = vals.length
        ? "Dadi fermi: " + vals.join(" · ") +
          " (totale negli Ultimi tiri)"
        : "Dadi fermi: totale negli Ultimi tiri.";
      [].forEach.call(ui.diceTray.children, function (d) {
        d.classList.add("settled");
      });
      clearTimeout(diceHideTimer);
      diceHideTimer = setTimeout(function () { ui.dice.hidden = true; }, 5000);
    }
  }

  /* =================================================================
     Vocale WebRTC (PeerJS, mesh coordinata dal DM, muto di default)
     - Il microfono si chiede SOLO al clic esplicito "Attiva vocale".
     - Appena ottenuto, la traccia è DISATTIVATA (muto) finché
       l'utente non preme "Smuta microfono".
     - Spettatore: ascolto senza microfono (nessun permesso chiesto).
     - Il DM può chiudere la stanza vocale per tutti.
     ================================================================= */
  function myPeer() {
    return mode === "dm" ? (G.dmSession && G.dmSession.peer)
      : (G.joinState && G.joinState.peer);
  }
  function myVoiceKey() {
    return mode === "dm" ? "dm" : A.connId;
  }
  function voiceRosterDM() {
    var roster = [];
    if (A.dmVoiceOn && G.dmSession && G.dmSession.peer)
      roster.push({ key: "dm", name: "DM", role: "dm",
        peerId: G.dmSession.peer.id, muted: A.dmMuted });
    dmPlayers().forEach(function (p) {
      if (p.__aVoice && p.conn && p.conn.peer)
        roster.push({ key: p.connId, name: cleanName(p.name),
          role: p.__aRole || "giocatore", peerId: p.conn.peer,
          muted: p.__aVoice.muted !== false });
    });
    return roster;
  }
  function broadcastVoiceRoster() {
    var roster = voiceRosterDM();
    dmPlayers().forEach(function (p) {
      dmSend(p, { t: "voice-roster", enabled: A.voiceEnabled,
        you: p.connId, peers: roster });
    });
    A.voice.roster = roster;
    syncVoiceCalls();
    renderVoice();
  }
  function dmHandleVoice(player, data) {
    if (!A.voiceEnabled && data.action === "join") {
      dmSend(player, { t: "voice-roster", enabled: false,
        you: player.connId, peers: [] });
      return;
    }
    player.__aRates = player.__aRates || {};
    if (!rateOk(player.__aRates, "voice", 10, 10000)) return;
    if (data.action === "join") {
      var count = voiceRosterDM().length;
      if (!player.__aVoice && count >= VOICE_MAX) {
        dmSend(player, { t: "chat-ack", ok: false,
          msg: "Stanza vocale piena (massimo " + VOICE_MAX + ")." });
        return;
      }
      player.__aVoice = { muted: true };
    } else if (data.action === "leave") {
      player.__aVoice = null;
    } else if (data.action === "state" && player.__aVoice) {
      /* spettatore: mai smutato, qualunque cosa dichiari */
      player.__aVoice.muted = player.__aRole === "spettatore"
        ? true : data.muted !== false;
    } else return;
    broadcastVoiceRoster();
  }
  function localVoiceStream() {
    if (mode === "dm") return A.dmStream;
    return A.voice.stream;
  }
  function emptyStream() {
    try { return new MediaStream(); } catch (e) { return null; }
  }
  function attachRemoteAudio(key, stream) {
    var audio = A.voice.audios[key];
    if (!audio) {
      audio = document.createElement("audio");
      audio.autoplay = true; audio.playsInline = true;
      audio.style.display = "none";
      document.body.appendChild(audio);
      A.voice.audios[key] = audio;
    }
    audio.srcObject = stream;
    var p = audio.play && audio.play();
    if (p && p.catch) p.catch(function () {});
    /* indicatore "sta parlando" leggero */
    try {
      var Ctx = G.AudioContext || G.webkitAudioContext;
      if (!Ctx || !stream.getAudioTracks().length) return;
      var ctx = new Ctx();
      var src = ctx.createMediaStreamSource(stream);
      var an = ctx.createAnalyser(); an.fftSize = 256;
      src.connect(an);
      var buf = new Uint8Array(an.frequencyBinCount);
      var tick = function () {
        if (!A.voice.audios[key]) { ctx.close(); return; }
        an.getByteFrequencyData(buf);
        var sum = 0;
        for (var i = 0; i < buf.length; i++) sum += buf[i];
        var speaking = sum / buf.length > 18;
        if (!!A.voice.speaking[key] !== speaking) {
          A.voice.speaking[key] = speaking; renderVoice();
        }
        setTimeout(tick, 300);
      };
      tick();
    } catch (e) {}
  }
  function hangupVoice(key) {
    var call = A.voice.calls[key];
    if (call) { try { call.close(); } catch (e) {} delete A.voice.calls[key]; }
    var audio = A.voice.audios[key];
    if (audio) { audio.srcObject = null; audio.remove();
      delete A.voice.audios[key]; }
    delete A.voice.speaking[key];
  }
  function wireCall(key, call) {
    A.voice.calls[key] = call;
    call.on("stream", function (stream) { attachRemoteAudio(key, stream); });
    call.on("close", function () { hangupVoice(key); renderVoice(); });
    call.on("error", function () { hangupVoice(key); renderVoice(); });
  }
  /* mesh: chiama chi ha chiave maggiore della mia (niente glare) */
  function syncVoiceCalls() {
    var on = mode === "dm" ? A.dmVoiceOn : A.voice.on;
    var peer = myPeer(), me = myVoiceKey();
    if (!on || !peer || !me) {
      Object.keys(A.voice.calls).forEach(hangupVoice);
      return;
    }
    var wanted = {};
    A.voice.roster.forEach(function (r) {
      if (r.key !== me && r.peerId) wanted[r.key] = r;
    });
    Object.keys(A.voice.calls).forEach(function (key) {
      if (!wanted[key]) hangupVoice(key);
    });
    Object.keys(wanted).forEach(function (key) {
      if (A.voice.calls[key]) return;
      if (String(me) < String(key)) {
        try {
          var call = peer.call(wanted[key].peerId,
            localVoiceStream() || emptyStream(),
            { metadata: { key: me } });
          if (call) wireCall(key, call);
        } catch (e) {}
      }
    });
  }
  function attachPeerCallHandler() {
    var peer = myPeer();
    if (!peer || A.attachedPeer === peer) return;
    A.attachedPeer = peer;
    peer.on("call", function (call) {
      var on = mode === "dm" ? A.dmVoiceOn : A.voice.on;
      var meta = call.metadata || {};
      var entry = A.voice.roster.filter(function (r) {
        return r.key === meta.key && r.peerId === call.peer;
      })[0];
      /* rispondo solo se ho attivato la vocale e il chiamante è
         nella stanza coordinata dal DM */
      if (!on || !entry) { try { call.close(); } catch (e) {} return; }
      try {
        call.answer(localVoiceStream() || emptyStream());
        wireCall(entry.key, call);
      } catch (e) {}
    });
  }
  function setMicMuted(muted) {
    var stream = localVoiceStream();
    if (stream) stream.getAudioTracks().forEach(function (t) {
      t.enabled = !muted;
    });
    if (mode === "dm") { A.dmMuted = muted; broadcastVoiceRoster(); }
    else {
      A.voice.muted = muted;
      joinSend({ t: "voice", action: "state", muted: muted });
    }
    renderVoice();
  }
  function voiceToggle() {
    var on = mode === "dm" ? A.dmVoiceOn : A.voice.on;
    if (on) { /* esci dalla vocale: rilascia il microfono */
      var stream = localVoiceStream();
      if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
      if (mode === "dm") {
        A.dmVoiceOn = false; A.dmStream = null; A.dmMuted = true;
        Object.keys(A.voice.calls).forEach(hangupVoice);
        broadcastVoiceRoster();
      } else {
        A.voice.on = false; A.voice.stream = null; A.voice.muted = true;
        Object.keys(A.voice.calls).forEach(hangupVoice);
        joinSend({ t: "voice", action: "leave" });
      }
      renderVoice();
      return;
    }
    if (!A.voiceEnabled && mode !== "dm") {
      toast("Il DM ha chiuso la stanza vocale.", true); return;
    }
    var listenOnly = mode === "join" && A.role === "spettatore";
    function enter(stream) {
      if (stream) stream.getAudioTracks().forEach(function (t) {
        t.enabled = false; /* MUTO di default, sempre */
      });
      if (mode === "dm") {
        A.dmVoiceOn = true; A.dmStream = stream; A.dmMuted = true;
        broadcastVoiceRoster();
      } else {
        A.voice.on = true; A.voice.stream = stream;
        A.voice.muted = true; A.voice.listenOnly = listenOnly;
        joinSend({ t: "voice", action: "join" });
      }
      attachPeerCallHandler();
      renderVoice();
      toast(listenOnly
        ? "Vocale in ascolto (spettatore: niente microfono)."
        : "Vocale attiva, microfono spento. Smutati quando vuoi parlare.");
    }
    if (listenOnly) { enter(null); return; }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      toast("Microfono non disponibile in questo browser/contesto.", true);
      return;
    }
    /* permesso esplicito: solo ora, solo audio */
    navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true },
      video: false
    }).then(enter).catch(function () {
      toast("Permesso microfono negato: vocale non attivata. " +
        "Controlla i permessi microfono del browser/app (su macOS: " +
        "Privacy e sicurezza → Microfono).", true);
    });
  }
  function renderVoice() {
    if (!ui.voiceBox) return;
    var on = mode === "dm" ? A.dmVoiceOn : A.voice.on;
    var muted = mode === "dm" ? A.dmMuted : A.voice.muted;
    ui.voiceBox.innerHTML = "";
    var row = el("div", "row");
    var btn = el("button", "b30-btn", on ? "Esci dalla vocale"
      : (mode === "join" && A.role === "spettatore"
        ? "Ascolta vocale" : "Attiva vocale (microfono spento)"));
    btn.type = "button";
    btn.disabled = !on && mode !== "dm" && !A.voiceEnabled;
    btn.addEventListener("click", voiceToggle);
    row.appendChild(btn);
    if (on && !(mode === "join" && A.role === "spettatore")) {
      var muteBtn = el("button", "b30-btn",
        muted ? "Smuta microfono" : "Silenzia microfono");
      muteBtn.type = "button";
      muteBtn.setAttribute("aria-pressed", String(!muted));
      muteBtn.addEventListener("click", function () {
        setMicMuted(!muted);
      });
      row.appendChild(muteBtn);
    }
    if (mode === "dm") {
      var lab = el("label", "");
      var cb = document.createElement("input");
      cb.type = "checkbox"; cb.checked = A.voiceEnabled;
      cb.addEventListener("change", function () {
        A.voiceEnabled = cb.checked;
        if (!A.voiceEnabled) dmPlayers().forEach(function (p) {
          p.__aVoice = null;
        });
        broadcastVoiceRoster();
        dmBroadcast({ t: "rt-config", voiceEnabled: A.voiceEnabled,
          spectatorChat: A.spectatorChat }, { local: false });
      });
      lab.append(cb, document.createTextNode(" stanza vocale aperta"));
      var lab2 = el("label", "");
      var cb2 = document.createElement("input");
      cb2.type = "checkbox"; cb2.checked = A.spectatorChat;
      cb2.addEventListener("change", function () {
        A.spectatorChat = cb2.checked;
        dmBroadcast({ t: "rt-config", voiceEnabled: A.voiceEnabled,
          spectatorChat: A.spectatorChat }, { local: false });
      });
      lab2.append(cb2,
        document.createTextNode(" spettatori possono scrivere"));
      row.append(lab, lab2);
    }
    ui.voiceBox.appendChild(row);
    if (!A.voiceEnabled && mode !== "dm")
      ui.voiceBox.appendChild(el("div", "",
        "Il DM ha chiuso la stanza vocale."));
    var roster = mode === "dm" ? voiceRosterDM() : A.voice.roster;
    if (roster.length) {
      var ul = el("ul");
      roster.forEach(function (r) {
        var li = el("li");
        var dot = el("span", "b30-dot" +
          (A.voice.speaking[r.key] ? " on" : ""));
        li.append(dot, document.createTextNode(
          r.name + (r.role === "spettatore" ? " (spettatore)" : "") +
          (r.muted ? " · muto" : " · microfono aperto")));
        ul.appendChild(li);
      });
      ui.voiceBox.appendChild(ul);
    }
  }

  /* =================================================================
     Spettatore: scelta in schermata join + badge lato DM
     ================================================================= */
  function buildJoinRoleSelect() {
    if (mode !== "join") return;
    var card = document.querySelector("#joinScreen .join-card");
    var joinBtn = document.querySelector("#joinBtn");
    if (!card || !joinBtn || document.getElementById("b30-role")) return;
    var lab = el("label", "", "Entri come");
    lab.htmlFor = "b30-role";
    var sel = el("select"); sel.id = "b30-role";
    [["giocatore", "Giocatore"],
     ["spettatore", "Spettatore (sola vista)"]].forEach(function (pair) {
      var o = el("option", "", pair[1]); o.value = pair[0];
      sel.appendChild(o);
    });
    sel.value = A.role;
    sel.style.cssText = "width:100%;padding:10px;border-radius:10px;margin:4px 0 10px";
    var note = el("p", "dice-hint",
      "Lo spettatore vede mappa rivelata, iniziativa e tiri, legge la " +
      "chat e può ascoltare la vocale: niente pedina, tiri, segni o microfono.");
    sel.addEventListener("change", function () {
      A.role = sel.value;
      try {
        localStorage.setItem("b30-ruolo", A.role);
        sessionStorage.setItem("b30-ruolo", A.role);
      } catch (e) {}
      refreshVisibility();
    });
    card.insertBefore(lab, joinBtn);
    card.insertBefore(sel, joinBtn);
    card.insertBefore(note, joinBtn);
  }
  function refreshDmSpectatorBadges() {
    if (mode !== "dm") return;
    var list = document.querySelector("#sessionPlayers");
    if (!list) return;
    var players = dmPlayers();
    [].forEach.call(list.children, function (li, i) {
      var p = players[i];
      if (!p) return;
      var isSpec = p.__aRole === "spettatore";
      var badge = li.querySelector(".b30-spec-badge");
      if (isSpec && !badge) {
        badge = el("small", "b30-spec-badge", " · spettatore (sola vista)");
        var who = li.querySelector(".who");
        if (who) who.appendChild(badge);
      } else if (!isSpec && badge) badge.remove();
      var sel = li.querySelector("select[data-assign]");
      if (sel) {
        sel.disabled = isSpec;
        sel.title = isSpec
          ? "Spettatore: nessun personaggio assegnabile" : "";
      }
    });
  }

  /* =================================================================
     Gestione messaggi in arrivo
     ================================================================= */
  var OUR_TYPES = { "chat": 1, "mark": 1, "mark-clear": 1,
    "rt-move": 1, "voice": 1 };
  function dmInbound(player, data) {
    /* ritorna true se consumato (non passa al gestore originale,
       così lo streaming non incappa nel limite globale 40 msg/10s;
       qui valgono limiti per tipo, più stretti dove serve) */
    if (!data || typeof data !== "object" || data.v !== proto())
      return false;
    if (data.t === "hello") {
      player.__aRole = data.role === "spettatore"
        ? "spettatore" : "giocatore";
      return false; /* hello lo gestisce l'originale */
    }
    if (!player.hello) return false;
    var size = 0;
    try { size = JSON.stringify(data).length; } catch (e) { return true; }
    if (OUR_TYPES[data.t]) {
      if (size > 4096) return true;
      if (data.t === "chat") dmHandleChat(player, data);
      else if (data.t === "mark") dmHandleMark(player, data);
      else if (data.t === "mark-clear") {
        if (data.scope === "mine") {
          A.marks = A.marks.filter(function (m) {
            return m.from !== cleanName(player.name);
          });
          drawMarks();
          dmBroadcast({ t: "mark-clear", scope: "from",
            from: cleanName(player.name) });
        }
      } else if (data.t === "rt-move") {
        if (size <= 256) dmHandleRtMove(player, data);
      } else if (data.t === "voice") dmHandleVoice(player, data);
      return true;
    }
    /* spettatore sola vista: blocca le azioni esistenti */
    if (player.__aRole === "spettatore") {
      if (data.t === "roll") {
        dmSend(player, { t: "roll-ack", ok: false,
          msg: "Sei spettatore: sola vista, niente tiri." });
        return true;
      }
      if (data.t === "move") {
        dmSend(player, { t: "move-ack", ok: false,
          msg: "Sei spettatore: sola vista, niente pedina." });
        return true;
      }
      if (data.t === "char-pick" || data.t === "char-pick-cancel") {
        dmSend(player, { t: "char-pick-ack", req: data.req || "",
          ok: false, state: "non-disponibile", charId: "",
          msg: "Sei spettatore: nessun personaggio." });
        return true;
      }
      if (data.t === "map-ping") {
        dmSend(player, { t: "map-ping-ack", ok: false,
          msg: "Sei spettatore: sola vista, niente segnali." });
        return true;
      }
    }
    /* "move" intermedio a 30 fps: pre-throttle e fuori dal conteggio
       globale (il finale passa sempre e resta autorevole) */
    if (data.t === "move" && !data.final) {
      player.__aRates = player.__aRates || {};
      if (!rateOk(player.__aRates, "move", 35, 1000)) return true;
      player.__b30MoveBypass = true;
    }
    return false;
  }
  function joinInbound(data) {
    if (!data || typeof data !== "object" || data.v !== proto()) return;
    switch (data.t) {
      case "rt-welcome":
        A.connId = String(data.connId || "");
        A.role = data.role === "spettatore" ? "spettatore" : "giocatore";
        A.spectatorChat = !!data.spectatorChat;
        A.voiceEnabled = data.voiceEnabled !== false;
        refreshVisibility(); renderVoice();
        if (A.role === "spettatore")
          sysChat("Sei entrato come spettatore: sola vista.");
        break;
      case "rt-config":
        A.voiceEnabled = data.voiceEnabled !== false;
        A.spectatorChat = !!data.spectatorChat;
        if (!A.voiceEnabled && A.voice.on) voiceToggle();
        refreshVisibility(); renderVoice();
        break;
      case "chat":
        appendChat({ id: String(data.id || uid("c")),
          scope: data.scope === "sussurro" ? "sussurro" : "gruppo",
          from: cleanName(data.from, "DM"), role: data.role,
          text: cleanChatText(data.text) });
        break;
      case "chat-history":
        (Array.isArray(data.items) ? data.items : [])
          .slice(-CHAT_HISTORY).forEach(function (it) {
            appendChat({ id: String(it.id || uid("c")), scope: "gruppo",
              from: cleanName(it.from, "DM"), role: it.role,
              text: cleanChatText(it.text) });
          });
        break;
      case "chat-ack":
        if (!data.ok) toast(String(data.msg || "Messaggio rifiutato."), true);
        break;
      case "mark": {
        var snap = playerSnap();
        var pts = validateMarkPoints(data.kind, data.points,
          snap && snap.map ? snap.map.w : 20000,
          snap && snap.map ? snap.map.h : 20000);
        if (!pts) break;
        if (data.cid)
          A.marks = A.marks.filter(function (m) { return m.id !== data.cid; });
        showMark({ id: String(data.id || uid("m")), kind: data.kind,
          points: pts, from: cleanName(data.from, "DM"),
          role: data.role,
          color: /^#[0-9a-f]{6}$/i.test(data.color || "")
            ? data.color : "#4d7c3a",
          mine: !!(data.cid && A.myMarkCids[data.cid]) });
        break;
      }
      case "mark-ack":
        if (!data.ok) {
          if (data.cid) {
            A.marks = A.marks.filter(function (m) {
              return m.id !== data.cid;
            });
            drawMarks();
          }
          toast(String(data.msg || "Segno rifiutato."), true);
        }
        break;
      case "mark-clear":
        if (data.scope === "all") A.marks = [];
        else if (data.scope === "ids" && Array.isArray(data.ids))
          A.marks = A.marks.filter(function (m) {
            return data.ids.indexOf(m.id) < 0;
          });
        drawMarks();
        break;
      case "rt-token": applyRtToken(data, false); break;
      case "rt-token-hide": applyRtToken(data, true); break;
      case "rt-fog": applyRtFog(data); break;
      case "rt-map": applyRtMap(data); break;
      case "rt-dice": applyRtDice(data); break;
      case "voice-roster":
        A.voiceEnabled = data.enabled !== false;
        if (data.you) A.connId = String(data.you);
        A.voice.roster = (Array.isArray(data.peers) ? data.peers : [])
          .slice(0, VOICE_MAX).filter(function (r) {
            return r && typeof r.key === "string" &&
              typeof r.peerId === "string";
          }).map(function (r) {
            return { key: r.key, name: cleanName(r.name), role: r.role,
              peerId: r.peerId, muted: r.muted !== false };
          });
        if (!A.voiceEnabled && A.voice.on) voiceToggle();
        attachPeerCallHandler();
        syncVoiceCalls(); renderVoice();
        break;
    }
  }

  /* =================================================================
     Wrapper sugli hook esistenti
     ================================================================= */
  var wrappedNames = {};
  function wrap(name, factory) {
    if (wrappedNames[name]) return false;
    var orig = G[name];
    if (typeof orig !== "function" || orig.__b30Wrapped) return false;
    wrappedNames[name] = true;
    var wrapped = factory(orig);
    wrapped.__b30Wrapped = true;
    wrapped.__b30Orig = orig;
    G[name] = wrapped;
    return true;
  }
  function installWrappers() {
    if (mode === "dm") {
      wrap("sessionHandlePlayerData", function (orig) {
        return function (player, data) {
          var consumed = false;
          try { consumed = dmInbound(player, data); } catch (e) {}
          if (consumed) return;
          var wasHello = player && player.hello;
          orig(player, data);
          if (player && player.__b30MoveBypass) {
            player.__b30MoveBypass = false;
            /* il move intermedio non consuma il budget globale */
            if (Array.isArray(player.msgTimes) && player.msgTimes.length)
              player.msgTimes.pop();
          }
          if (data && data.t === "hello" && player && player.hello &&
              !wasHello) {
            dmSend(player, { t: "rt-welcome", connId: player.connId,
              role: player.__aRole || "giocatore",
              spectatorChat: A.spectatorChat,
              voiceEnabled: A.voiceEnabled });
            if (dmGroupHistory.length)
              dmSend(player, { t: "chat-history",
                items: dmGroupHistory.slice() });
            sysChat(cleanName(player.name) + " è entrato" +
              (player.__aRole === "spettatore" ? " come spettatore." : "."));
            refreshScope(); refreshDmSpectatorBadges();
            if (A.voiceEnabled) broadcastVoiceRoster();
          }
        };
      });
      /* spettatore: niente vetrina personaggi, niente scheda propria */
      wrap("sessionSend", function (orig) {
        return function (player, msg) {
          if (player && player.__aRole === "spettatore" && msg &&
              msg.t === "char-list") return;
          return orig(player, msg);
        };
      });
      wrap("sessionPersonalize", function (orig) {
        return function (player, snap) {
          var out = orig(player, snap);
          if (player && player.__aRole === "spettatore" && out)
            out.you = null;
          return out;
        };
      });
      wrap("addFogOp", function (orig) {
        return function (op, shape) {
          var ok = orig(op, shape);
          if (ok) queueFogOp(op, shape);
          return ok;
        };
      });
      wrap("sessionDropPlayer", function (orig) {
        return function (connId, silent) {
          var p = G.dmSession && G.dmSession.players[connId];
          var name = p && p.hello ? cleanName(p.name) : null;
          var hadVoice = !!(p && p.__aVoice);
          orig(connId, silent);
          if (name) sysChat(name + " è uscito.");
          refreshScope();
          if (hadVoice) broadcastVoiceRoster();
          else syncVoiceCalls();
        };
      });
      if (typeof G.__braciereTokenMoved === "function" &&
          !G.__braciereTokenMoved.__b30Wrapped) {
        var origMoved = G.__braciereTokenMoved;
        var wrappedMoved = function (kind, id, x, y, final) {
          origMoved(kind, id, x, y, final);
          try { streamToken(kind, id, x, y, final); } catch (e) {}
        };
        wrappedMoved.__b30Wrapped = true;
        G.__braciereTokenMoved = wrappedMoved;
      }
      var dice = G.__braciereDice;
      if (dice && typeof dice.throwSpecs === "function" &&
          !dice.throwSpecs.__b30Wrapped) {
        var origThrow = dice.throwSpecs;
        var wrappedThrow = function (specs, opts, cb) {
          var started = false;
          var wrappedCb = {
            onProgress: function (a, b) {
              if (cb && cb.onProgress) cb.onProgress(a, b);
            },
            onDone: function (readings) {
              try { streamDiceDone(readings); } catch (e) {}
              if (cb && cb.onDone) cb.onDone(readings);
            }
          };
          var thrown = origThrow(specs, opts, wrappedCb);
          if (thrown && !started) {
            started = true;
            try { streamDiceStart(specs); } catch (e) {}
          }
          return thrown;
        };
        wrappedThrow.__b30Wrapped = true;
        dice.throwSpecs = wrappedThrow;
        if (G.Dice3D && G.Dice3D !== dice) G.Dice3D.throwSpecs = wrappedThrow;
      }
      /* drag pedina da finestra staccata: il canale pannelli esistente
         porta {type:"token-drag"} alla finestra principale, che
         ristrimma ai giocatori (validazione fog/visibilità inclusa) */
      try {
        var panelChannel = new BroadcastChannel("braciere-pannelli");
        panelChannel.addEventListener("message", function (e) {
          var d = e.data || {};
          if (d.type === "token-drag" && dmActive())
            streamToken(d.kind, d.id, d.x, d.y, false);
        });
      } catch (e) {}
    }
    if (mode === "join") {
      /* aggancio immediato della conn appena creata: il wrap di
         conn.send deve esserci prima che parta l'hello col ruolo */
      wrap("joinConnect", function (orig) {
        return function () {
          var r = orig.apply(this, arguments);
          var tries = 0;
          var iv = setInterval(function () {
            attachJoinConn(); attachPeerCallHandler();
            if ((G.joinState && G.joinState.conn &&
                 A.attachedConn === G.joinState.conn) || ++tries > 300)
              clearInterval(iv);
          }, 10);
          return r;
        };
      });
      /* snapshot più vecchio degli rt-fog già applicati: non far
         regredire la nebbia (le ops rt si riappendono in coda) */
      wrap("joinApplySnapshot", function (orig) {
        return function (msg) {
          try {
            var snap = msg && msg.snap;
            if (snap && A.rtFogOps.length && isNum(msg.seq) &&
                msg.seq <= A.rtFogSeq && snap.fog &&
                Array.isArray(snap.fog.ops)) {
              var base = snap.fog.ops.length;
              A.rtFogOps.forEach(function (entry) {
                if (entry.i >= base)
                  snap.fog.ops.push({ op: entry.op, shape: entry.shape });
              });
              snap.fog.mode = "fog";
            } else if (snap && snap.fog && Array.isArray(snap.fog.ops) &&
                       snap.fog.ops.length >=
                         (A.rtFogOps.length
                           ? A.rtFogOps[A.rtFogOps.length - 1].i + 1 : 0)) {
              A.rtFogOps = []; A.rtFogSeq = -1;
            }
          } catch (e) {}
          return orig(msg);
        };
      });
    }
  }
  /* aggancio connessioni join: listener dati aggiuntivo + ruolo
     nell'hello in uscita (PeerJS DataConnection è un EventEmitter:
     il listener originale in joinConnect resta intatto) */
  function attachJoinConn() {
    if (mode !== "join" || !G.joinState) return;
    var conn = G.joinState.conn;
    if (!conn || A.attachedConn === conn) return;
    A.attachedConn = conn;
    if (typeof conn.on === "function")
      conn.on("data", function (data) {
        try { joinInbound(data); } catch (e) {}
      });
    if (typeof conn.send === "function" && !conn.__b30SendWrapped) {
      var origSend = conn.send.bind(conn);
      conn.__b30SendWrapped = true;
      conn.send = function (msg) {
        if (msg && msg.t === "hello") msg.role = A.role;
        return origSend(msg);
      };
    }
  }
  /* vista giocatori locale: stessi messaggi via BroadcastChannel */
  function attachLocalChannel() {
    if (mode !== "player" || !G.playerChannel ||
        G.playerChannel.__b30Bound) return;
    G.playerChannel.__b30Bound = true;
    G.playerChannel.addEventListener("message", function (e) {
      var d = e.data || {};
      if (d.type === "b30" && d.msg) {
        try { joinInbound(d.msg); } catch (err) {}
      }
    });
  }

  /* ---------- avvio + tick di manutenzione ---------- */
  function boot() {
    buildUi();
    buildJoinRoleSelect();
    installWrappers();
    attachJoinConn();
    attachLocalChannel();
    attachPeerCallHandler();
    bindOwnDragStream();
    bindMarkPointer();
    refreshVisibility();
  }
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", boot);
  else boot();
  /* connessioni/schermi nascono dopo (sessione avviata, join, anteprima):
     tick leggero di aggancio e ridisegno segni (pan/zoom inclusi) */
  setInterval(function () {
    try {
      if (!ui.fab && !isPanel) buildUi();
      buildJoinRoleSelect();
      installWrappers();
      attachJoinConn();
      attachLocalChannel();
      attachPeerCallHandler();
      bindOwnDragStream();
      markSurfaces().forEach(function (s) {
        bindMarkPointer(s.container, (function (surface) {
          return function () { return surface.view; };
        })(s));
      });
      if (A.marks.length) drawMarks();
      pollFogDiff();
      refreshVisibility();
      if (mode === "dm") {
        refreshDmSpectatorBadges();
        if (A.panelOpen && ui.scope &&
            ui.scope.options.length !== dmPlayers().length + 1)
          refreshScope();
        /* vocale: chi è uscito sparisce dalla stanza */
        var rosterKeys = voiceRosterDM().map(function (r) { return r.key; });
        var knownKeys = A.voice.roster.map(function (r) { return r.key; });
        if (rosterKeys.join() !== knownKeys.join())
          broadcastVoiceRoster();
      }
    } catch (e) {}
  }, 700);

  setInterval(function () {
    try { pollMapDiff(); pollFogDiff(); } catch (e) {}
  }, 50);
  api.pollMapDiff = pollMapDiff;
  api.sendChat = sendChatFromUi;
  api.clearMarks = clearMarks;
  api.setMarkTool = setMarkTool;
  api.voiceToggle = voiceToggle;
  api.setMicMuted = setMicMuted;
})();

