/* Braciere Sessioni — interfaccia del giocatore: ingresso, scelta
   personaggio, scheda, dadi, chat, mappa e segnali. */
(function () {
  "use strict";
  var BS = window.BraciereSession;
  if (!BS || !BS.net || !BS.protocol) return;
  var P = BS.protocol, net = BS.net;
  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) {
    return Array.prototype.slice.call((root || document).querySelectorAll(sel));
  };
  var els = {};
  var state = {
    code: "", name: "", snapshot: null, charList: null, charPick: null,
    charPickBusy: "", role: "giocatore", spectatorChat: false,
    chat: [], chatSeen: {}, unread: 0, activeTab: "sheet",
    lastImage: "", diagLines: [], lastMarkReq: "", lastToastAt: 0
  };
  var mapView = null;
  var toastTimer = null;
  var diceHideTimer = null;

  function text(id, value) {
    var el = document.getElementById(id);
    if (el) el.textContent = value == null ? "" : String(value);
    return el;
  }
  function show(el) { if (el) el.hidden = false; }
  function hide(el) { if (el) el.hidden = true; }
  function toast(msg, isErr) {
    if (!msg) return;
    var el = els.sToast;
    if (!el) return;
    el.textContent = msg;
    el.className = "s-toast" + (isErr ? " err" : "");
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, 4200);
  }
  function pill(msg, kind) {
    if (!els.connPill) return;
    els.connPill.className = "conn-pill" + (kind ? " " + kind : "");
    if (els.connText) els.connText.textContent = msg || "";
  }
  function joinStatus(msg, kind) {
    if (!els.joinStatus) return;
    els.joinStatus.textContent = msg || "";
    els.joinStatus.className = "join-status" + (kind ? " " + kind : "");
  }
  function diag(msg) {
    if (!msg) return;
    var t = new Date();
    var stamp = String(t.getHours()).padStart(2, "0") + ":" +
      String(t.getMinutes()).padStart(2, "0") + ":" +
      String(t.getSeconds()).padStart(2, "0");
    var clean = P.sanitizeDiagText
      ? P.sanitizeDiagText(msg, [state.code, state.name]) : msg;
    state.diagLines.push("[" + stamp + "] " + clean);
    if (state.diagLines.length > 160)
      state.diagLines.splice(0, state.diagLines.length - 160);
    renderDiag();
  }
  function renderDiag() {
    var el = document.getElementById("diagLog");
    if (!el) return;
    el.textContent = state.diagLines.join("\n") || "Nessun tentativo ancora.";
    el.scrollTop = el.scrollHeight;
  }

  /* ================= INGRESSO ================= */
  function inviteFromUrl() {
    try {
      return P.parseInvite(window.location.href || "");
    } catch (e) { return { code: "", relay: "" }; }
  }
  function codeFromUrl() {
    return inviteFromUrl().code || "";
  }
  function loadJoinDefaults() {
    var savedName = "";
    try { savedName = localStorage.getItem("braciere-giocatore-nome-v1") || ""; } catch (e) {}
    if (els.joinName && savedName) els.joinName.value = savedName;
    var invite = inviteFromUrl();
    var code = invite.code;
    if (els.joinCode && code) els.joinCode.value = P.formatCode(code);
    /* Relay portato dal QR/link invito: salvato da solo. */
    var relayFromInvite = invite.relay
      ? P.applyInviteRelay(invite.relay) : "";
    try {
      var ep = (P.turnEndpoints()[0] || "");
      if (els.turnEndpoint) els.turnEndpoint.value = ep;
      if (relayFromInvite) {
        diag("Relay per rete mobile ricevuto dal link invito e salvato.");
        if (els.turnSavedHint) els.turnSavedHint.textContent =
          "Relay ricevuto dal link invito e salvato su questo " +
          "dispositivo: verrà usato per entrare.";
      } else if (ep && els.turnSavedHint) {
        els.turnSavedHint.textContent =
          "Relay dedicato impostato su questo dispositivo.";
      }
    } catch (e) {}
  }
  function doJoin(ev) {
    if (ev) ev.preventDefault();
    var rawCode = els.joinCode ? els.joinCode.value : "";
    var code = P.parseCodeFromText(rawCode) || P.normalizeCode(rawCode);
    var name = P.cleanName(els.joinName ? els.joinName.value : "");
    if (!P.codeValid(code)) {
      joinStatus("Codice sessione non valido: servono 10 caratteri (lettere e numeri, senza O/0/I/1/L).", "err");
      if (els.joinCode) els.joinCode.focus();
      return;
    }
    if (!name || name === "Giocatore") {
      joinStatus("Scrivi il tuo nome prima di entrare.", "err");
      if (els.joinName) els.joinName.focus();
      return;
    }
    state.code = code; state.name = name;
    try { localStorage.setItem("braciere-giocatore-nome-v1", name); } catch (e) {}
    if (els.joinCode) els.joinCode.value = P.formatCode(code);
    if (els.joinBtn) els.joinBtn.disabled = true;
    joinStatus("Collegamento in corso…", "");
    diag("Ingresso nella sessione in corso.");
    net.connect(code, name);
  }
  function showJoin(message, isErr) {
    hide(els.sessionView);
    show(els.joinView);
    if (els.joinBtn) els.joinBtn.disabled = false;
    if (message) joinStatus(message, isErr ? "err" : "");
    setTimeout(function () { if (els.joinName && !els.joinName.value) els.joinName.focus(); }, 50);
  }
  function showSession() {
    hide(els.joinView);
    show(els.sessionView);
    mapView.resize();
  }

  /* ================= SCHEDA ================= */
  function renderSheet() {
    var box = els.sheetContent;
    if (!box) return;
    var snap = state.snapshot;
    if (!snap || !snap.you || !snap.you.sheet) {
      box.innerHTML = state.role === "spettatore"
        ? '<div class="sheet-card"><p class="empty">Stai partecipando come spettatore: puoi vedere mappa, iniziativa e chat, ma non hai un personaggio né pedina.</p></div>'
        : '<div class="sheet-card"><p class="empty">In attesa che il DM ti assegni un personaggio…</p></div>';
      return;
    }
    var sh = snap.you.sheet;
    var pct = sh.hpMax > 0 ? Math.max(0, Math.min(100, sh.hp / sh.hpMax * 100)) : 0;
    var statsHtml = ["FOR", "DES", "COS", "INT", "SAG", "CAR"].map(function (k) {
      var v = sh.stats && sh.stats[k] != null ? sh.stats[k] : "—";
      var mod = P.isNum(+v) ? Math.floor((+v - 10) / 2) : null;
      return '<div class="stat"><small>' + k + "</small><b>" + P.escHtml(v) +
        "</b>" + (mod != null ? '<small style="color:#ffb26b">' + (mod >= 0 ? "+" : "") + mod + "</small>" : "") + "</div>";
    }).join("");
    var conds = (sh.conditions || []).length
      ? '<div class="cond-row">' + sh.conditions.map(function (c) {
          return '<span class="cond">' + P.escHtml((P.CONDITION_ICONS[c] || "") + " " + c) + "</span>";
        }).join("") + "</div>" : "";
    var inv = (sh.inventory || []).length
      ? '<div class="sheet-card"><h3>Inventario <span class="hint">' + P.escHtml(sh.gold) + " mo</span></h3>" +
        '<ul class="list-plain">' + sh.inventory.map(function (it) {
          return "<li><span>" + P.escHtml(it.name) + '</span><span class="qty">×' + P.escHtml(it.qty) + "</span></li>";
        }).join("") + "</ul></div>" : "";
    var spells = (sh.spells || []).length || (sh.spellSlots || []).length
      ? '<div class="sheet-card"><h3>Magie</h3>' +
        ((sh.spellSlots || []).length ? '<div class="slots">' + sh.spellSlots.map(function (sl, i) {
          if (!sl.max) return "";
          return '<span class="slot">Liv ' + (i + 1) + ": " + (sl.max - sl.used) + "/" + sl.max + "</span>";
        }).join("") + "</div>" : "") +
        ((sh.spells || []).length ? '<ul class="spell-list">' + sh.spells.map(function (sp) {
          return "<li>" + P.escHtml(sp.name) +
            (sp.level ? "<small>" + P.escHtml(sp.level) + "</small>" : "") +
            (sp.formula ? "<small>· " + P.escHtml(sp.formula) + "</small>" : "") + "</li>";
        }).join("") + "</ul>" : "") + "</div>" : "";
    box.innerHTML =
      '<div class="sheet-card">' +
        '<div class="sheet-name">' + P.escHtml(sh.name || snap.you.name) + "</div>" +
        '<div class="sheet-cls">' + P.escHtml(sh.cls || "Personaggio") + " · livello " + P.escHtml(sh.level) + "</div>" +
        '<div class="hp-line"><div class="hp-bar' + (pct <= 30 ? " low" : "") + '"><i style="width:' + pct + '%"></i></div>' +
          '<span class="hp-num">' + P.escHtml(sh.hp) + " / " + P.escHtml(sh.hpMax) + " PV</span></div>" +
        '<div class="vitals-grid">' +
          '<div class="vital"><small>CA</small><b>' + P.escHtml(sh.ac) + "</b></div>" +
          '<div class="vital"><small>Velocità</small><b>' + P.escHtml(sh.speed) + " m</b></div>" +
          '<div class="vital"><small>Livello</small><b>' + P.escHtml(sh.level) + "</b></div>" +
        "</div>" +
        '<div class="stats-grid">' + statsHtml + "</div>" +
        conds +
        (sh.conc ? '<p class="hint" style="margin-top:7px"><b>Concentrazione:</b> ' + P.escHtml(sh.conc) + "</p>" : "") +
      "</div>" +
      '<div class="sheet-card"><h3 style="margin-top:0">Attacco</h3>' +
        "<div>" + P.escHtml(sh.attackName || "—") +
          " <b>" + (sh.attackBonus >= 0 ? "+" : "") + P.escHtml(sh.attackBonus) + "</b>" +
          (sh.attackDamage ? " · " + P.escHtml(sh.attackDamage) : "") + "</div>" +
        (sh.subclass ? '<p class="hint"><b>Sottoclasse:</b> ' + P.escHtml(sh.subclass) + "</p>" : "") +
        (sh.background ? '<p class="hint"><b>Background:</b> ' + P.escHtml(sh.background) + "</p>" : "") +
        (sh.feat ? '<p class="hint"><b>Talento:</b> ' + P.escHtml(sh.feat) + "</p>" : "") +
      "</div>" + inv + spells;
  }

  /* ================= DADI / CRONOLOGIA ================= */
  function diceAllowed() {
    var s = state.snapshot;
    if (!s) return false;
    if (s.permissions && s.permissions.dice === false) return false;
    if (state.role === "spettatore") return false;
    return true;
  }
  function syncDiceUi() {
    var allowed = diceAllowed();
    var hint = document.getElementById("dicePermissionHint");
    if (hint) hint.textContent = allowed
      ? "Il tiro viene eseguito dal tavolo del DM e compare a tutti negli ultimi tiri."
      : "Il DM ha disattivato i tiri per il tuo ruolo in questo momento.";
    $$("#diceButtons .dbtn").forEach(function (b) { b.disabled = !allowed; });
    var custom = document.getElementById("rollCustomBtn");
    if (custom) custom.disabled = !allowed;
  }
  function renderHistory() {
    var ul = els.historyList;
    if (!ul) return;
    var snap = state.snapshot;
    var list = snap && snap.history ? snap.history : [];
    ul.innerHTML = list.length ? list.map(function (h) {
      var title = h.name || h.label || "Tiro";
      return '<li><span class="n">' + P.escHtml(h.total) + '</span><span class="l">' +
        (h.important ? "★ " : "") + P.escHtml(title) +
        '<small>' + P.escHtml(h.formula) + (h.detail ? " · " + P.escHtml(h.detail) : "") + "</small></span></li>";
    }).join("") : '<li class="empty">Nessun tiro ancora. Tira un dado per iniziare!</li>';
  }
  function sendRoll(formula, name) {
    if (!diceAllowed()) {
      toast(state.role === "spettatore"
        ? "Sei spettatore: non puoi tirare i dadi." : "Il DM ha disattivato i tiri.", true);
      return;
    }
    formula = String(formula || "").trim().slice(0, 40);
    if (!formula) return;
    if (!net.send({ t: "roll", formula: formula, name: P.cleanText(name, 80) })) {
      toast("Non collegato: tiro non inviato.", true);
      return;
    }
    pill("Tiro inviato…", "");
  }

  /* ================= CHAT ================= */
  function appendChat(item) {
    if (!item || state.chatSeen[item.id]) return;
    state.chatSeen[item.id] = true;
    state.chat.push(item);
    if (state.chat.length > 120) {
      var removed = state.chat.splice(0, state.chat.length - 120);
      removed.forEach(function (m) { delete state.chatSeen[m.id]; });
    }
    renderChat();
    if (state.activeTab !== "chat" && !item.mine && !item.sys) {
      state.unread++;
      syncChatBadge();
    }
  }
  function renderChat() {
    var log = els.chatLog;
    if (!log) return;
    log.innerHTML = state.chat.map(function (m) {
      if (m.sys) return '<div class="chat-msg sys">' + P.escHtml(m.text) + "</div>";
      return '<div class="chat-msg' + (m.scope === "sussurro" ? " whisper" : "") +
        (m.mine ? " mine" : "") + '">' +
        (m.scope === "sussurro" ? '<span class="tag">Sussurro</span>' : "") +
        '<span class="from">' + P.escHtml(m.from || "?") + ":</span>" +
        P.escHtml(m.text) + "</div>";
    }).join("");
    log.scrollTop = log.scrollHeight;
  }
  function syncChatBadge() {
    var b = els.chatBadge;
    if (!b) return;
    b.hidden = !state.unread;
    b.textContent = state.unread > 9 ? "9+" : String(state.unread);
  }
  function sendChat(ev) {
    if (ev) ev.preventDefault();
    var input = els.chatInput;
    if (!input) return;
    var textVal = P.cleanChat(input.value);
    if (!textVal) return;
    if (state.role === "spettatore" && !state.spectatorChat) {
      toast("Sei spettatore: la chat è in sola lettura.", true);
      return;
    }
    var scope = els.chatScope ? els.chatScope.value : "gruppo";
    if (!net.send({ t: "chat", scope: scope === "dm" ? "dm" : "gruppo", text: textVal })) {
      toast("Non collegato: messaggio non inviato.", true);
      return;
    }
    input.value = "";
    input.focus();
  }

  /* ================= TAVOLO ================= */
  function renderTable() {
    var snap = state.snapshot;
    if (!snap) return;
    var init = els.initList;
    if (init) {
      init.innerHTML = snap.initiative.length ? snap.initiative.map(function (en) {
        return '<li class="' + (en.active ? "active" : "") + '"><span class="sc">' +
          P.escHtml(en.init) + "</span><span>" + P.escHtml(en.name) +
          (en.active ? " · turno" : "") + "</span></li>";
      }).join("") : '<li class="empty">Nessuno in iniziativa per ora.</li>';
    }
    var area = els.handoutsArea;
    if (area) {
      var html = "";
      if (snap.factions && snap.factions.length) {
        html += "<h3>Minacce in corso</h3>" + snap.factions.map(function (f) {
          var pips = "";
          for (var i = 0; i < Math.max(0, f.max); i++) pips += i < f.clock ? "●" : "○";
          return '<div class="faction"><b>' + P.escHtml(f.name) + '</b> <span class="pips">' +
            pips + "</span> " + f.clock + "/" + f.max +
            (f.goal ? '<p class="hint">' + P.escHtml(f.goal) + "</p>" : "") + "</div>";
        }).join("");
      }
      if (snap.handouts && snap.handouts.length) {
        html += "<h3>Documenti</h3>" + snap.handouts.map(function (h) {
          return '<div class="handout"><b>' + P.escHtml(h.title || "Documento") + "</b>" +
            (h.text ? "<p>" + P.escHtml(h.text) + "</p>" : "") +
            (h.image && P.DATA_IMG_RE.test(h.image)
              ? '<img src="' + P.escHtml(h.image) + '" alt="">' : "") + "</div>";
        }).join("");
      }
      area.innerHTML = html || '<p class="empty">Nessun documento condiviso per ora.</p>';
    }
  }
  function renderMeta() {
    var snap = state.snapshot;
    if (!snap) return;
    if (els.sCampaign) els.sCampaign.textContent = snap.campaignName || "Campagna";
    if (els.sMapName) els.sMapName.textContent = snap.map.name || "Mappa";
    if (els.sRound) {
      els.sRound.hidden = false;
      els.sRound.textContent = "Round " + (snap.round || 1);
    }
    if (els.sClock) {
      var clockText = snap.sliceF && snap.sliceF.clock
        ? P.formatClock(snap.sliceF.clock, snap.sliceF.calendar) : "";
      els.sClock.hidden = !clockText;
      els.sClock.textContent = clockText;
    }
    if (els.mapCaption) {
      els.mapCaption.textContent = (snap.map.name || "Mappa") + " · Round " + (snap.round || 1) +
        " · " + (snap.grid && snap.grid.on ? "griglia " + snap.grid.size + " px" : "senza griglia");
    }
  }
  function renderAll() {
    renderMeta();
    renderSheet();
    syncDiceUi();
    renderHistory();
    renderTable();
  }

  /* ================= SCELTA PERSONAGGIO ================= */
  function renderPick() {
    var snap = state.snapshot;
    if (snap && snap.you) { hide(els.pickOverlay); return; }
    if (state.role === "spettatore") { hide(els.pickOverlay); return; }
    show(els.pickOverlay);
    var list = state.charList;
    var chars = list && Array.isArray(list.chars) ? list.chars : [];
    var pending = (state.charPick && state.charPick.pending) ||
      (list && list.pending) || "";
    var msg = state.charPick && state.charPick.msg ? state.charPick.msg : "";
    var msgKind = state.charPick && state.charPick.msgKind ? state.charPick.msgKind : "";
    var sub = text("pickSub");
    if (sub) {
      if (list && list.mode === "dm") {
        sub.textContent = "Il DM sta scegliendo il tuo personaggio. Resta qui: appena lo assegna vedrai la scheda e la tua pedina.";
      } else if (list && list.mode === "libera") {
        sub.textContent = "Tocca il personaggio che vuoi interpretare: parte subito.";
      } else if (chars.length) {
        sub.textContent = "Tocca un eroe libero: il DM approverà la richiesta.";
      } else if (list) {
        sub.textContent = "Nessun personaggio disponibile al momento: il DM te ne assegnerà uno.";
      } else {
        sub.textContent = "Carico l'elenco dei personaggi…";
      }
    }
    var grid = $("#pickGrid");
    if (grid) {
      grid.innerHTML = chars.length ? chars.map(function (c) {
        var color = /^#[0-9a-f]{6}$/i.test(c.color || "") ? c.color : "#b44d18";
        var avatar = (c.portrait && P.DATA_IMG_RE.test(c.portrait))
          ? '<img src="' + P.escHtml(c.portrait) + '" alt="">'
          : P.escHtml(c.initial || (c.name || "?").slice(0, 1).toUpperCase());
        var busy = state.charPickBusy === c.id || pending === c.id;
        var status = pending === c.id ? "In attesa di conferma…" :
          c.status === "richiesto" ? "Richiesto da un altro giocatore" : "";
        return '<button type="button" class="pick-item" data-char-id="' + P.escHtml(c.id) + '"' +
          (busy ? " disabled" : "") + ' style="--pc:' + color + '">' +
          '<span class="pick-avatar">' + avatar + "</span><span style=\"min-width:0\">" +
          "<b>" + P.escHtml(c.name) + "</b><small>" + P.escHtml(c.cls || "Personaggio") +
          (c.level ? " · liv. " + P.escHtml(c.level) : "") + "</small>" +
          (status ? "<small>" + P.escHtml(status) + "</small>" : "") + "</span></button>";
      }).join("") : "";
    }
    var pm = document.getElementById("pickMsg");
    if (pm) {
      pm.textContent = msg;
      pm.className = "pick-msg" + (msgKind === "err" ? " err" : msgKind === "ok" ? " ok" : "");
    }
    var cancel = document.getElementById("pickCancelBtn");
    if (cancel) cancel.hidden = !pending;
  }
  function sendCharPick(charId) {
    if (!charId || state.charPickBusy) return;
    var req = "r" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    state.charPickBusy = charId;
    state.charPick = state.charPick || {};
    state.charPick.msg = "Richiesta inviata…";
    state.charPick.msgKind = "";
    state.charPick.lastReq = req;
    if (!net.send({ t: "char-pick", charId: charId, req: req })) {
      state.charPickBusy = "";
      state.charPick.msg = "Collegamento non pronto: riprova tra un attimo.";
      state.charPick.msgKind = "err";
    }
    renderPick();
  }
  function sendCharPickCancel() {
    var req = "r" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    net.send({ t: "char-pick-cancel", req: req });
    state.charPick = state.charPick || {};
    state.charPick.pending = "";
    state.charPick.msg = "Richiesta annullata.";
    state.charPick.msgKind = "";
    renderPick();
  }

  /* ================= DADI DEL DM ================= */
  function showDmDice(data) {
    var tray = $("#dmDiceTray"), title = $("#dmDiceTitle");
    var result = $("#dmDiceResult"), stage = $("#dmDiceStage");
    if (!tray || !stage || !data) return;
    clearTimeout(diceHideTimer);
    if (data.phase === "start") {
      tray.hidden = false;
      if (title) title.textContent = "Rotolano i dadi del DM…";
      if (result) result.textContent = "";
      stage.innerHTML = "";
      (Array.isArray(data.shapes) ? data.shapes : []).slice(0, 24).forEach(function (sh, i) {
        var d = document.createElement("span");
        d.className = "dm-die";
        d.textContent = "d" + P.clamp(sh || 6, 2, 100);
        d.style.left = (12 + (i % 6) * 16) + "%";
        d.style.top = (30 + Math.floor(i / 6) * 26) + "%";
        stage.appendChild(d);
      });
      diceHideTimer = setTimeout(function () { tray.hidden = true; }, 15000);
    } else if (data.phase === "frame") {
      tray.hidden = false;
      (Array.isArray(data.dice) ? data.dice : []).slice(0, 24).forEach(function (it, i) {
        var d = stage.children[i];
        if (!d || !P.isNum(it.x) || !P.isNum(it.z)) return;
        d.style.left = P.clamp(50 + it.x * 9, 8, 92) + "%";
        d.style.top = P.clamp(50 + it.z * 16, 22, 82) + "%";
        d.classList.toggle("settled", !!it.settled);
      });
    } else if (data.phase === "done") {
      var vals = (Array.isArray(data.readings) ? data.readings : []).filter(P.isNum);
      tray.hidden = false;
      if (title) title.textContent = "Dadi fermi";
      if (result) result.textContent = vals.length
        ? vals.join(" · ") + " (totale negli Ultimi tiri)"
        : "Totale negli Ultimi tiri";
      Array.prototype.forEach.call(stage.children, function (d) {
        d.classList.add("settled");
      });
      diceHideTimer = setTimeout(function () { tray.hidden = true; }, 5000);
    }
  }

  /* ================= MESSAGGI DAL DM ================= */
  function handleSnapshot(msg) {
    var snap = P.sanitizeSnapshot(msg && msg.snap);
    if (!snap) return;
    if (snap.map.imageOmittedNet && state.snapshot && state.snapshot.map &&
        state.snapshot.map.image) {
      snap.map.image = state.snapshot.map.image;
      snap.map.imageOmittedNet = false;
    }
    state.snapshot = snap;
    mapView.setSnapshot(snap);
    showSession();
    renderAll();
    renderPick();
  }
  function onMessage(t, data) {
    switch (t) {
      case "snapshot": {
        if (data.seq && state.lastSeq && data.seq < state.lastSeq) return;
        if (data.seq) state.lastSeq = data.seq;
        handleSnapshot(data);
        break;
      }
      case "char-list": {
        if (!data || ["dm", "approva", "libera"].indexOf(data.mode) < 0) return;
        if (data.rev && state.charList && data.rev < state.charList.rev) return;
        var chars = Array.isArray(data.chars) ? data.chars.slice(0, 24).map(function (c) {
          return {
            id: /^[A-Za-z0-9_-]{1,64}$/.test(String(c && c.id || "")) ? String(c.id) : "",
            name: String(c && c.name || "Personaggio").slice(0, 60),
            cls: String(c && c.cls || "").slice(0, 60),
            level: P.clamp(c && c.level || 1, 1, 20),
            color: /^#[0-9a-f]{6}$/i.test(c && c.color || "") ? c.color : "",
            initial: String(c && c.initial || "").slice(0, 2),
            portrait: c && c.portrait && P.DATA_IMG_RE.test(c.portrait) ? c.portrait : "",
            status: c && c.status === "richiesto" ? "richiesto" : "libero"
          };
        }).filter(function (c) { return c.id; }) : [];
        state.charList = { mode: data.mode, rev: data.rev || 0, chars: chars,
          yours: String(data.yours || "").slice(0, 64),
          pending: String(data.pending || "").slice(0, 64) };
        if (state.charList.yours) state.charPickBusy = "";
        if (state.snapshot && state.snapshot.you) hide(els.pickOverlay);
        else renderPick();
        break;
      }
      case "char-pick-ack": {
        state.charPickBusy = "";
        state.charPick = state.charPick || {};
        state.charPick.msg = String(data.msg || "").slice(0, 240);
        state.charPick.msgKind = data.ok ? "ok" : "err";
        if (data.state === "assegnato") {
          state.charPick.pending = "";
          if (state.charList) state.charList.chars = [];
        } else if (data.state === "in-attesa") {
          state.charPick.pending = String(data.charId || "").slice(0, 64);
        } else if (["annullato", "rifiutato", "modalita-dm", "preso",
                    "troppo-veloce", "non-disponibile", "non-valida"].indexOf(data.state) >= 0) {
          state.charPick.pending = "";
        }
        if (state.snapshot && state.snapshot.you) hide(els.pickOverlay);
        else renderPick();
        break;
      }
      case "chat": {
        appendChat({
          id: String(data.id || P.uid("c")),
          scope: data.scope === "sussurro" ? "sussurro" : "gruppo",
          from: P.cleanName(data.from, "DM"), role: data.role,
          text: P.cleanChat(data.text), mine: false
        });
        break;
      }
      case "chat-history": {
        (Array.isArray(data.items) ? data.items : []).slice(-50).forEach(function (it) {
          appendChat({
            id: String(it && it.id || P.uid("c")), scope: "gruppo",
            from: P.cleanName(it && it.from, "DM"), role: it && it.role,
            text: P.cleanChat(it && it.text), mine: false
          });
        });
        break;
      }
      case "chat-ack": {
        if (!data.ok) toast(String(data.msg || "Messaggio rifiutato."), true);
        break;
      }
      case "mark": {
        var snap = state.snapshot;
        var mw = snap && snap.map ? snap.map.w : 20000;
        var mh = snap && snap.map ? snap.map.h : 20000;
        var pts = P.validateMark(data.kind, data.points, mw, mh);
        if (!pts) break;
        mapView.addMark({
          id: String(data.id || P.uid("m")), cid: data.cid || "",
          kind: data.kind, points: pts,
          from: P.cleanName(data.from, "DM"),
          color: /^#[0-9a-f]{6}$/i.test(data.color || "") ? data.color : "#ffb26b",
          mine: !!(data.cid && data.cid === state.lastMarkReq)
        });
        break;
      }
      case "mark-ack": {
        if (!data.ok) {
          if (data.cid) mapView.clearMarks("ids", [data.cid]);
          toast(String(data.msg || "Segno rifiutato."), true);
        }
        break;
      }
      case "mark-clear":
        if (data.scope === "from" && data.from)
          mapView.clearMarks("from", [], P.cleanName(data.from, "DM"));
        else
          mapView.clearMarks(data.scope === "all" ? "all" :
            data.scope === "mine" ? "mine" : "ids", data.ids || []);
        break;
      case "rt-token": mapView.applyRtToken(data, false); break;
      case "rt-token-hide": mapView.applyRtToken(data, true); break;
      case "rt-map":
        mapView.applyRtMap(data);
        break;
      case "rt-fog":
        mapView.applyRtFog(data);
        break;
      case "rt-dice":
        showDmDice(data);
        break;
      case "map-ping": {
        if (P.isNum(data.x) && P.isNum(data.y)) {
          mapView.addMark({ id: P.uid("mp"), kind: "ping",
            points: [{ x: data.x, y: data.y }],
            from: P.cleanName(data.from, "DM"),
            color: /^#[0-9a-f]{6}$/i.test(data.color || "") ? data.color : "#ffb26b" });
        }
        break;
      }
      case "map-ping-ack":
        pill(data.msg || (data.ok ? "Punto segnalato." : "Ping rifiutato."), data.ok ? "on" : "off");
        break;
      case "roll-ack": {
        if (data.ok) pill("Tiro" + (data.name ? " «" + data.name + "»" : "") +
          ": " + data.total + " (" + data.formula + ")", "on");
        else toast(data.msg || "Tiro rifiutato dal DM.", true);
        break;
      }
      case "move-ack":
        if (!data.ok) toast(data.msg || "Movimento rifiutato dal DM.", true);
        break;
      case "rt-welcome":
        state.role = data.role === "spettatore" ? "spettatore" : "giocatore";
        state.spectatorChat = !!data.spectatorChat;
        if (state.role === "spettatore") appendChat({ id: P.uid("sys"), sys: true,
          text: "Sei entrato come spettatore: sola vista." });
        renderSheet(); renderPick(); syncDiceUi();
        break;
      case "rt-config":
        state.spectatorChat = !!data.spectatorChat;
        break;
      default:
        break;
    }
  }

  /* ================= AVVIO E COLLEGAMENTI ================= */
  function switchTab(name) {
    state.activeTab = name;
    $$(".s-tab").forEach(function (b) {
      b.setAttribute("aria-selected", b.getAttribute("data-tab") === name ? "true" : "false");
    });
    $$(".s-panel").forEach(function (p) {
      p.hidden = p.getAttribute("data-panel") !== name;
    });
    if (name === "chat") {
      state.unread = 0; syncChatBadge();
      setTimeout(function () { if (els.chatInput) els.chatInput.focus(); }, 30);
      if (els.chatLog) els.chatLog.scrollTop = els.chatLog.scrollHeight;
    }
  }
  function leaveSession() {
    if (net.isWelcomed() && !window.confirm("Uscire dalla sessione?")) return;
    net.stop(true);
    state.snapshot = null; state.charList = null; state.charPick = null;
    state.chat = []; state.chatSeen = {}; state.unread = 0; state.lastSeq = 0;
    state.role = "giocatore"; state.spectatorChat = false;
    if (mapView) { mapView.clearMarks("all"); }
    if (els.tokensLayer) els.tokensLayer.innerHTML = "";
    if (els.chatLog) els.chatLog.innerHTML = "";
    if (els.pickOverlay) hide(els.pickOverlay);
    syncChatBadge();
    showJoin("Sei uscito dalla sessione. Puoi rientrare con nome e codice.", false);
  }
  function diagVerdict() {
    var d = net.diagState ? net.diagState() : null;
    if (net.isWelcomed())
      return { title: "Collegamento riuscito: sei dentro la sessione.",
        advice: d && d.selectedPair &&
          (d.selectedPair.local === "relay" ||
           d.selectedPair.remote === "relay")
          ? "La strada passa dal relay TURN: normale con reti mobili/CGNAT."
          : "La strada è diretta tra i dispositivi." };
    var err = d && d.lastError;
    if (err && err.type === "peer-unavailable")
      return { title: "Sessione non trovata sul servizio di incontro.",
        advice: "Codice sbagliato, DM non ancora in sessione (o già " +
          "chiusa), oppure versioni diverse: aggiornate entrambi." };
    if (err && (err.type === "codice" || err.type === "pieno" ||
                err.type === "kicked"))
      return { title: "Il DM ha rifiutato l'ingresso.",
        advice: "Non è un problema di rete: controlla codice col DM." };
    if (err && err.phase === "broker")
      return { title: "Il servizio di incontro (broker) non risponde.",
        advice: "Controlla la connessione internet di questo " +
          "dispositivo (dati mobili/Wi-Fi, VPN o firewall)." };
    if (err && err.phase === "ice") {
      var relay = d && d.candidates && d.candidates.relay;
      return { title: relay
          ? "Strada di rete non trovata (ICE fallito) pur avendo " +
            "candidati relay."
          : "Le due reti non si raggiungono e non è arrivato nessun " +
            "candidato relay (NAT/CGNAT).",
        advice: P.hasDedicatedRelay()
          ? "Relay dedicato configurato qui: premi «Prova relay ora» " +
            "con Wi-Fi spento; se fallisce, manda questa diagnostica al DM."
          : "Serve il relay dedicato: apri il QR/link invito del DM " +
            "(lo porta con sé) o incolla l'indirizzo nel box «Relay " +
            "per rete mobile». I relay gratuiti sono inaffidabili." };
    }
    if (err && err.phase === "hello")
      return { title: "Canale aperto ma il benvenuto non è arrivato.",
        advice: "Probabile versione diversa tra DM e telefono: " +
          "aggiornate entrambi e riprovate." };
    return { title: "Collegamento in corso o non ancora tentato.",
      advice: "Entra con il codice; se si blocca, copia di nuovo " +
        "questa diagnostica dopo il tentativo." };
  }
  function diagReportText() {
    var d = net.diagState ? net.diagState() : null;
    var tauri = !!(window.__TAURI__ || window.__TAURI_INTERNALS__);
    return P.diagReport({
      side: "giocatore",
      surface: tauri ? "app Sessioni (telefono)"
                     : "pagina Sessione (browser)",
      userAgent: navigator.userAgent || "",
      tauri: tauri,
      webrtc: typeof window.RTCPeerConnection === "function",
      attempt: d ? d.attempt : 0,
      mode: d ? d.mode : 0,
      verdict: diagVerdict(),
      dedicatedRelay: P.hasDedicatedRelay(),
      steps: d ? d.steps : [],
      candidates: d ? d.candidates : null,
      candidateErrors: d ? d.candidateErrors : [],
      selectedPair: d ? d.selectedPair : null,
      selfTest: d ? d.selfTest : [],
      logLines: state.diagLines,
      secrets: [state.code, state.name]
    });
  }
  /* Prova relay: credenziali dall'endpoint + raccolta candidati
     relay-only su QUESTA rete (decisiva: Wi-Fi spento, dati mobili). */
  function testRelay() {
    var out = els.turnTestResult;
    var v = els.turnEndpoint ? (els.turnEndpoint.value || "").trim() : "";
    if (v && !P.isHttpsUrl(v)) {
      if (out) out.textContent =
        "Indirizzo non valido: serve https://… Non salvato.";
      return;
    }
    if (v) P.saveTurnEndpoints([v]);
    if (els.turnTestBtn) els.turnTestBtn.disabled = true;
    if (out) out.textContent = "Prova relay in corso…";
    var lines = [];
    var report = function (ok, label, detail) {
      var line = (ok ? "OK" : "KO") + " · " + label +
        (detail ? ": " + detail : "");
      lines.push(line);
      diag("Prova relay: " + line);
      if (net.setSelfTest) net.setSelfTest(lines);
    };
    var done = function (verdict) {
      if (els.turnTestBtn) els.turnTestBtn.disabled = false;
      if (out) out.textContent = verdict;
      diag("Prova relay: " + verdict);
    };
    var dedicated = P.hasDedicatedRelay();
    report(dedicated, "Relay dedicato configurato",
      dedicated ? "endpoint presente su questo dispositivo"
        : "assente: apri il QR/link del DM o incolla l'indirizzo qui sopra");
    P.fetchTurnServers(diag).then(function (servers) {
      var iceServers = dedicated && servers.length
        ? servers : P.composeIceServers(servers);
      return P.gatherIceCandidates({
        iceServers: iceServers, relayOnly: true,
        timeoutMs: 12000, stopOnRelay: true
      }).then(function (r) {
        report(r.counts.relay > 0, "Candidati relay su questa rete",
          P.candidateSummary(r.counts) +
          (r.errors.length
            ? "; errori ICE " + r.errors.map(function (e) {
                return e.code + (e.host ? " da " + e.host : "");
              }).join(", ")
            : ""));
        if (r.counts.relay > 0)
          done("✅ Relay FUNZIONA su questa rete (relay ×" +
            r.counts.relay + ").");
        else if (!dedicated)
          done("❌ Nessun relay: senza relay dedicato, da rete dati " +
            "puoi non entrare. Apri il QR/link invito del DM.");
        else if (!servers.length)
          done("❌ Endpoint relay non raggiunto o senza credenziali " +
            "valide: controlla indirizzo e Worker del DM.");
        else
          done("❌ Credenziali ricevute ma nessun candidato relay " +
            "su questa rete: prova con Wi-Fi spento o altra rete, " +
            "poi manda la diagnostica al DM.");
      });
    }).catch(function (e) {
      report(false, "Prova relay", e.message || "errore");
      done("❌ Prova relay fallita: " + (e.message || "errore"));
    });
  }
  function wire() {
    els = {
      joinView: $("#joinView"), sessionView: $("#sessionView"),
      joinForm: $("#joinForm"), joinCode: $("#joinCode"), joinName: $("#joinName"),
      joinBtn: $("#joinBtn"), joinStatus: $("#joinStatus"),
      turnEndpoint: $("#turnEndpoint"), turnSaveBtn: $("#turnSaveBtn"),
      turnSavedHint: $("#turnSavedHint"), diagLog: $("#diagLog"),
      turnTestBtn: $("#turnTestBtn"), turnTestResult: $("#turnTestResult"),
      diagCopyBtn: $("#diagCopyBtn"), diagClearBtn: $("#diagClearBtn"),
      sCampaign: $("#sCampaign"), sMapName: $("#sMapName"), sRound: $("#sRound"),
      sClock: $("#sClock"), connPill: $("#connPill"), connText: $("#connText"),
      leaveBtn: $("#leaveBtn"), sToast: $("#sToast"),
      mapWrap: $("#mapWrap"), mapCanvas: $("#mapCanvas"),
      tokensLayer: $("#tokensLayer"), zoomLabel: $("#zoomLabel"),
      mapHint: $("#mapHint"), mapCaption: $("#mapCaption"),
      sheetContent: $("#sheetContent"), diceButtons: $("#diceButtons"),
      rollName: $("#rollName"), rollChips: $("#rollChips"),
      rollFormula: $("#rollFormula"), rollCustomBtn: $("#rollCustomBtn"),
      historyList: $("#historyList"), chatLog: $("#chatLog"),
      chatForm: $("#chatForm"), chatInput: $("#chatInput"),
      chatScope: $("#chatScope"), chatSendBtn: $("#chatSendBtn"),
      chatBadge: $("#chatBadge"), initList: $("#initList"),
      handoutsArea: $("#handoutsArea"), pickOverlay: $("#pickOverlay"),
      pickGrid: $("#pickGrid"), pickMsg: $("#pickMsg"),
      pickCancelBtn: $("#pickCancelBtn")
    };
    mapView = BS.createMapView({
      canvas: els.mapCanvas, wrap: els.mapWrap, tokensEl: els.tokensLayer,
      zoomLabel: els.zoomLabel, hintEl: els.mapHint,
      onMove: function (x, y, final) {
        if (state.role === "spettatore") return;
        if (final) net.send({ t: "move", x: Math.round(x), y: Math.round(y), final: true });
        else net.send({ t: "rt-move", x: Math.round(x), y: Math.round(y) });
      },
      onMark: function (kind, points) {
        if (state.role === "spettatore") {
          toast("Spettatore: sola vista, niente segni.", true);
          return;
        }
        var snap = state.snapshot;
        var ws = snap && snap.map ? snap.map : { w: 1600, h: 1100 };
        var clean = P.validateMark(kind, points, ws.w, ws.h);
        if (!clean) { toast("Segno non valido.", true); return; }
        var cid = P.uid("m");
        state.lastMarkReq = cid;
        mapView.addMark({ id: cid, cid: cid, kind: kind, points: clean,
          from: "Tu", color: "#8fc46a", mine: true });
        if (!net.send({ t: "mark", cid: cid, kind: kind, points: clean }))
          { mapView.clearMarks("ids", [cid]); toast("Non collegato: segno non inviato.", true); }
      }
    });
    loadJoinDefaults();
    renderDiag();
    try {
      if (window.__TAURI__ || window.__TAURI_INTERNALS__) {
        var foot = document.querySelector(".join-foot");
        if (foot) foot.hidden = true;
      }
    } catch (e) {}

    if (els.joinForm) els.joinForm.addEventListener("submit", doJoin);
    if (els.joinCode) els.joinCode.addEventListener("input", function () {
      var pos = this.selectionStart;
      var raw = P.normalizeCode(this.value).slice(0, 10);
      var fmt = raw.length > 5 ? raw.slice(0, 5) + "-" + raw.slice(5) : raw;
      if (fmt !== this.value) {
        this.value = fmt;
        try { this.setSelectionRange(pos, pos); } catch (e) {}
      }
    });
    if (els.leaveBtn) els.leaveBtn.addEventListener("click", leaveSession);
    if (els.turnSaveBtn) els.turnSaveBtn.addEventListener("click", function () {
      var v = (els.turnEndpoint.value || "").trim();
      if (v && !P.isHttpsUrl(v)) {
        if (els.turnSavedHint) els.turnSavedHint.textContent =
          "Serve un indirizzo HTTPS completo (https://…). Non salvato.";
        return;
      }
      var saved = P.saveTurnEndpoints(v ? [v] : []);
      if (els.turnSavedHint) els.turnSavedHint.textContent =
        saved.length
          ? "Relay salvato: verrà usato al prossimo collegamento. " +
            "Premi «Prova relay ora» per verificarlo su questa rete."
          : "Relay rimosso: da rete dati la sessione può non aprirsi.";
    });
    if (els.turnTestBtn) els.turnTestBtn.addEventListener("click", testRelay);
    if (els.diagCopyBtn) els.diagCopyBtn.addEventListener("click", function () {
      var textDiag = diagReportText();
      var done = function () {
        toast("Diagnostica copiata (senza codice, nomi, IP o indirizzi).");
      };
      var fallback = function () {
        try {
          var ta = document.createElement("textarea");
          ta.value = textDiag;
          ta.style.position = "fixed"; ta.style.opacity = "0";
          document.body.appendChild(ta);
          ta.focus(); ta.select();
          var ok = document.execCommand("copy");
          ta.remove();
          return !!ok;
        } catch (e) { return false; }
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(textDiag).then(done, function () {
          if (fallback()) done();
          else toast("Copia non riuscita: seleziona il testo manualmente.", true);
        });
      } else if (fallback()) done();
      else toast("Copia non riuscita: seleziona il testo manualmente.", true);
    });
    if (els.diagClearBtn) els.diagClearBtn.addEventListener("click", function () {
      state.diagLines = []; renderDiag();
    });

    $$(".s-tab").forEach(function (b) {
      b.addEventListener("click", function () { switchTab(b.getAttribute("data-tab")); });
    });
    $$("#diceButtons .dbtn").forEach(function (b) {
      b.addEventListener("click", function () {
        sendRoll(b.getAttribute("data-roll"),
          els.rollName ? els.rollName.value : "");
      });
    });
    var rollNameInp = els.rollName;
    if (rollNameInp) rollNameInp.addEventListener("keydown", function (e) {
      if (e.key === "Enter") { e.preventDefault(); sendRoll("1d20", rollNameInp.value); }
    });
    $$("[data-roll-chip]", els.rollChips).forEach(function (b) {
      b.addEventListener("click", function () {
        if (rollNameInp) { rollNameInp.value = b.getAttribute("data-roll-chip"); rollNameInp.focus(); }
      });
    });
    if (els.rollCustomBtn) els.rollCustomBtn.addEventListener("click", function () {
      var f = (els.rollFormula && els.rollFormula.value || "").trim();
      if (f) sendRoll(f, els.rollName ? els.rollName.value : "");
    });
    if (els.rollFormula) els.rollFormula.addEventListener("keydown", function (e) {
      if (e.key === "Enter") {
        e.preventDefault();
        var f = (els.rollFormula.value || "").trim();
        if (f) sendRoll(f, els.rollName ? els.rollName.value : "");
      }
    });
    if (els.chatForm) els.chatForm.addEventListener("submit", sendChat);
    if (els.chatInput) els.chatInput.addEventListener("keydown", function (e) {
      if (e.key === "Enter" && !e.shiftKey) sendChat(e);
    });
    if (els.chatScope) els.chatScope.addEventListener("change", function () {
      if (els.chatInput) els.chatInput.placeholder =
        els.chatScope.value === "dm" ? "Sussurra al DM…" : "Scrivi al gruppo…";
    });
    if (els.pickGrid) els.pickGrid.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest("[data-char-id]");
      if (b && !b.disabled) sendCharPick(b.getAttribute("data-char-id"));
    });
    if (els.pickCancelBtn) els.pickCancelBtn.addEventListener("click", sendCharPickCancel);
    var zoomIn = $("#zoomInBtn"), zoomOut = $("#zoomOutBtn"), fitBtn = $("#fitBtn");
    if (zoomIn) zoomIn.addEventListener("click", function () { mapView.zoomBy(1.22); });
    if (zoomOut) zoomOut.addEventListener("click", function () { mapView.zoomBy(0.82); });
    if (fitBtn) fitBtn.addEventListener("click", function () { mapView.fit(); });
    $$("[data-mark-tool]").forEach(function (b) {
      b.addEventListener("click", function () {
        var tool = b.getAttribute("data-mark-tool");
        mapView.setMarkTool(tool);
        $$("[data-mark-tool]").forEach(function (x) {
          x.setAttribute("aria-pressed", x === b ? "true" : "false");
        });
      });
    });
    var clearMarksBtn = $("#clearMarksBtn");
    if (clearMarksBtn) clearMarksBtn.addEventListener("click", function () {
      if (state.role === "spettatore") {
        toast("Spettatore: sola vista, niente segni.", true);
        return;
      }
      mapView.clearMarks("mine");
      net.send({ t: "mark-clear", scope: "mine" });
    });

    net.on("status", function (s) {
      if (!els.sessionView || els.sessionView.hidden) {
        joinStatus(s.msg, s.kind === "err" ? "err" : s.kind === "ok" ? "ok" : "");
      } else {
        pill(s.msg, s.kind === "ok" ? "on" : s.kind === "err" ? "off" : "");
      }
    });
    net.on("reconnecting", function () {
      if (!els.sessionView || els.sessionView.hidden) {
        if (els.joinBtn) els.joinBtn.disabled = false;
      } else {
        pill("Riconnessione al DM…", "off");
      }
    });
    net.on("diag", diag);
    net.on("welcome", function () {
      state.lastSeq = 0;
      if (els.joinBtn) els.joinBtn.disabled = false;
      showSession();
      pill("Collegato al DM", "on");
      if (!state.snapshot) {
        handleSnapshot({ snap: {
          campaignName: "Braciere", map: { type: "blank", name: "In attesa del tavolo del DM…",
            w: 1600, h: 1100, image: "" }, tokens: [], drawing: { objects: [] },
          fog: { mode: "none", ops: [] }, grid: { on: false, size: 50 }
        } });
      }
      renderPick();
    });
    net.on("fail", function (msg) { showJoin(msg, true); });
    net.on("fatal", function (msg) { showJoin(msg, true); });
    net.on("reject", function (data) {
      var reason = data && data.reason;
      showJoin(reason === "codice"
        ? "Codice sessione sbagliato: controllalo e riprova. Se il DM ha rigenerato il codice, serve quello nuovo."
        : reason === "pieno"
          ? "La sessione è piena (massimo 12 giocatori). Chiedi al DM."
          : "Il DM ha rifiutato il collegamento.", true);
    });
    net.on("kicked", function () {
      showJoin("Sei stato espulso dalla sessione dal DM.", true);
    });
    net.on("closed", function (data) {
      showJoin(data && data.reason === "codice-cambiato"
        ? "Il DM ha rigenerato il codice: chiedigli il nuovo codice per rientrare."
        : "La sessione è stata chiusa dal DM. Grazie per aver giocato!", false);
    });
    /* tutti i tipi di messaggio del protocollo */
    ["snapshot", "char-list", "char-pick-ack", "chat", "chat-history", "chat-ack",
     "mark", "mark-ack", "mark-clear", "rt-token", "rt-token-hide", "rt-map",
     "rt-fog", "rt-dice", "map-ping", "map-ping-ack", "roll-ack", "move-ack",
     "rt-welcome", "rt-config"].forEach(function (t) {
      net.on(t, function (data) { onMessage(t, data); });
    });
    window.addEventListener("beforeunload", function () {
      net.stop(false);
    });
    try {
      if ("serviceWorker" in navigator &&
          (location.protocol === "https:" || location.protocol === "http:") &&
          !(window.__TAURI__ || window.__TAURI_INTERNALS__)) {
        window.addEventListener("load", function () {
          navigator.serviceWorker.register("sw.js").catch(function () {});
        });
      }
    } catch (e) {}
  }
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", wire);
  else wire();
})();
