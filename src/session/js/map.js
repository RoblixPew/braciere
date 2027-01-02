/* Braciere Sessioni — mappa del giocatore: canvas, pedine, nebbia,
   pan/zoom/pinch, trascinamento della propria pedina e segnali. */
(function (global) {
  "use strict";
  var BS = global.BraciereSession = global.BraciereSession || {};
  var P = BS.protocol;

  function createMapView(opts) {
    var canvas = opts.canvas;
    var wrap = opts.wrap;
    var tokensEl = opts.tokensEl;
    var zoomLabel = opts.zoomLabel;
    var hintEl = opts.hintEl;
    var onMove = opts.onMove || function () {};
    var onMark = opts.onMark || function () {};
    var ctx = canvas.getContext("2d");
    var view = { scale: 0.5, ox: 0, oy: 0, fitted: false, userMoved: false };
    var snapshot = null;
    var img = null, imgKey = "";
    var mapKey = "";
    var pointers = new Map();
    var panDrag = null, pinch = null, ownDrag = null;
    var ownOverride = null;
    var markTool = "";
    var markDraft = null;
    var marks = [];
    var markTimer = null;
    var fogCanvas = document.createElement("canvas");
    var ro = null;

    function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
    function esc(s) { return P.escHtml(s); }
    function worldSize() {
      var m = snapshot && snapshot.map || {};
      return { w: Math.max(100, m.w || 1600), h: Math.max(100, m.h || 1100) };
    }
    function screenToWorld(cx, cy) {
      var r = wrap.getBoundingClientRect();
      return {
        x: (cx - r.left - view.ox) / view.scale,
        y: (cy - r.top - view.oy) / view.scale
      };
    }
    function worldToScreen(x, y) {
      return { x: x * view.scale + view.ox, y: y * view.scale + view.oy };
    }
    function clampWorld(x, y) {
      var ws = worldSize();
      return { x: clamp(x, 0, ws.w), y: clamp(y, 0, ws.h) };
    }
    /* Inquadratura protagonista: area rivelata + pedine del gruppo
       (logica pura condivisa nel core), non tutta la mappa piccola
       in un mare nero. Zoom/pan personali restano finché il
       giocatore non preme Adatta o non cambia mappa/piano. */
    function fit() {
      var ws = worldSize();
      var cw = wrap.clientWidth, ch = wrap.clientHeight;
      if (!cw || !ch) { view.fitted = false; return; }
      var q = P.inquadraturaGiocatori
        ? P.inquadraturaGiocatori(snapshot, cw, ch) : null;
      if (q) {
        view.scale = q.scale; view.ox = q.ox; view.oy = q.oy;
        view.motivo = q.motivo;
      } else {
        view.scale = clamp(Math.min(cw / ws.w, ch / ws.h) * 0.985, 0.06, 4);
        view.ox = (cw - ws.w * view.scale) / 2;
        view.oy = (ch - ws.h * view.scale) / 2;
        view.motivo = "mappa";
      }
      view.fitted = true;
      view.userMoved = false;
      render();
    }
    /* Ricentra sulla propria pedina a zoom leggibile («Su di me»). */
    function centerOwn() {
      var tok = ownToken();
      var cw = wrap.clientWidth, ch = wrap.clientHeight;
      if (!tok || !cw || !ch) { fit(); return; }
      var grid = clamp(snapshot.grid && snapshot.grid.size || 50, 10, 400);
      view.scale = clamp(Math.max(view.scale, 48 / grid), 0.35, 2.5);
      view.ox = cw / 2 - tok.x * view.scale;
      view.oy = ch / 2 - tok.y * view.scale;
      view.fitted = true;
      view.userMoved = false;
      render();
    }
    function vistaOscurata() {
      return !!(P.vistaOscurataGiocatori && snapshot &&
        P.vistaOscurataGiocatori(snapshot));
    }
    function zoomAtCss(cx, cy, factor) {
      var r = wrap.getBoundingClientRect();
      var px = cx - r.left, py = cy - r.top;
      var ns = clamp(view.scale * factor, 0.06, 4);
      var k = ns / view.scale;
      view.ox = px - (px - view.ox) * k;
      view.oy = py - (py - view.oy) * k;
      view.scale = ns;
      view.userMoved = true;
      render();
    }
    function zoomBy(factor) {
      var r = wrap.getBoundingClientRect();
      zoomAtCss(r.left + r.width / 2, r.top + r.height / 2, factor);
    }
    var lastCharId = "";
    function setSnapshot(snap) {
      if (!snap || !snap.map) return;
      snapshot = snap;
      renderTokensDom();
      /* cambio mappa o piano: reinquadra anche se il giocatore
         aveva spostato la vista (la vecchia inquadratura non ha
         più senso sul nuovo piano) */
      var mk = P.chiaveVistaGiocatori
        ? P.chiaveVistaGiocatori(snap)
        : [snap.map.type, snap.map.name, snap.map.w, snap.map.h,
           snap.map.seed].join("|");
      if (mk !== mapKey) { mapKey = mk; view.fitted = false; }
      /* ingresso vero: personaggio appena assegnato (o cambiato)
         -> inquadratura sul gruppo, anche se prima si era in attesa */
      var charId = (snap.you && snap.you.charId) || "";
      if (charId && charId !== lastCharId) view.fitted = false;
      lastCharId = charId;
      /* accecato che inizia/finisce a metà sessione: reinquadra */
      var oscurata = vistaOscurata();
      if (oscurata !== view.oscurata) view.fitted = false;
      view.oscurata = oscurata;
      wrap.classList.toggle("vista-oscurata", oscurata);
      var key = snap.map.image ? snap.map.image.length + ":" + snap.map.image.slice(-40) : "";
      if (key !== imgKey) {
        imgKey = key;
        img = null;
        if (snap.map.image && P.DATA_IMG_RE.test(snap.map.image)) {
          var im = new Image();
          im.onload = function () {
            if (imgKey !== key) return;
            img = im;
            render();
          };
          im.onerror = function () { if (imgKey === key) img = null; };
          im.src = snap.map.image;
        }
      }
      if (ownOverride && Date.now() < ownOverride.until) {
        var ownTok = snap.tokens.filter(function (t) {
          return snap.you && t.id === snap.you.charId;
        })[0];
        if (ownTok) {
          if (Math.hypot(ownTok.x - ownOverride.x, ownTok.y - ownOverride.y) < 4)
            ownOverride = null;
          else { ownTok.x = ownOverride.x; ownTok.y = ownOverride.y; }
        }
      }
      if (!view.fitted) fit();
      else render();
    }
    function renderTokensDom() {
      if (!snapshot) { tokensEl.innerHTML = ""; return; }
      var tokens = snapshot.tokens || [];
      tokensEl.innerHTML = tokens.map(function (t) {
        var isOwn = !!(snapshot.you && t.id && t.id === snapshot.you.charId);
        var color = /^#[0-9a-f]{6}$/i.test(t.color || "") ? t.color : "#888888";
        var inner = (t.portrait && P.DATA_IMG_RE.test(t.portrait))
          ? '<img src="' + esc(t.portrait) + '" alt="">'
          : esc((t.name || "?").trim().charAt(0).toUpperCase() || "?");
        var pc = parseInt(color.slice(1), 16);
        var c0 = ((pc >> 16) & 255), c1 = ((pc >> 8) & 255), c2 = pc & 255;
        var ink = (0.299 * c0 + 0.587 * c1 + 0.114 * c2) > 150 ? "#1b130d" : "#fff7ea";
        var hpBar = "";
        if (t.hpPct != null) {
          hpBar = '<span class="hpbar"><i class="' + (t.hpPct <= 30 ? "low" : t.hpPct <= 60 ? "mid" : "") +
            '" style="width:' + clamp(t.hpPct, 0, 100) + '%"></i></span>';
        } else if (t.hpBand) {
          var w = t.hpBand === "sano" ? 100 : t.hpBand === "ferito" ? 55 : t.hpBand === "grave" ? 25 : 0;
          hpBar = '<span class="hpbar"><i class="' + (t.hpBand === "grave" || t.hpBand === "sconfitto" ? "low" : t.hpBand === "ferito" ? "mid" : "") +
            '" style="width:' + w + '%"></i></span>';
        }
        var conds = (t.conditions || []).map(function (c) {
          return '<span class="tbadge" title="' + esc(c) + '">' + esc(P.CONDITION_ICONS[c] || c.slice(0, 2)) + "</span>";
        }).join("");
        return '<span class="token' + (t.defeated ? " defeated" : "") +
          (isOwn ? " own" : "") + '" data-tid="' + esc(t.id) +
          '" style="--tc:' + color + ';--ink:' + ink + '">' +
          (isOwn ? '<span class="tyou">Tu</span>' : "") +
          '<span class="disc">' + inner + "</span>" +
          '<span class="tname">' + esc(String(t.name || "").split(" ")[0]) + "</span>" +
          hpBar + (conds ? '<span class="tbadges">' + conds + "</span>" : "") +
          "</span>";
      }).join("");
      positionTokens();
    }
    function positionTokens() {
      if (!snapshot) return;
      var ws = worldSize();
      /* pedine leggibili a distanza di gioco: mai sotto 34px,
         nomi sempre (la pillola scura li stacca dal fondale) */
      var base = clamp(56 * view.scale, 34, 74);
      var oscurata = vistaOscurata();
      var tokens = snapshot.tokens || [];
      var kids = tokensEl.children;
      for (var i = 0; i < tokens.length && i < kids.length; i++) {
        var t = tokens[i];
        var el = kids[i];
        var isOwn = !!(snapshot.you && t.id && t.id === snapshot.you.charId);
        /* accecato: resta solo la propria pedina (sai dove sei,
           non vedi gli altri); il DM comunque non manda il resto */
        el.style.display = (oscurata && !isOwn) ? "none" : "";
        var size = Math.max(20, Math.round(base * clamp(t.scalePct || 100, 40, 300) / 100));
        var tx = clamp(isFinite(t.x) ? t.x : ws.w / 2, 0, ws.w);
        var ty = clamp(isFinite(t.y) ? t.y : ws.h / 2, 0, ws.h);
        var sx = tx * view.scale + view.ox;
        var sy = ty * view.scale + view.oy;
        el.style.width = size + "px";
        el.style.transform = "translate(" + sx + "px," + sy + "px) translate(-50%," + (-size / 2) + "px)";
        var disc = el.querySelector(".disc");
        if (disc) {
          disc.style.width = size + "px";
          disc.style.height = size + "px";
          disc.style.fontSize = Math.round(size * 0.42) + "px";
          disc.style.transform = "rotate(" + (((t.rot || 0) % 360 + 360) % 360) + "deg)";
        }
        var nm = el.querySelector(".tname");
        if (nm) nm.style.display = "";
        var hb = el.querySelector(".hpbar");
        if (hb) hb.style.width = size + "px";
        el.style.pointerEvents = (snapshot.you && t.id === snapshot.you.charId &&
          snapshot.you.canMove && !markTool) ? "auto" : "none";
      }
    }

    /* ---------- disegno mappa ---------- */
    function pathShape(c, s) {
      c.beginPath();
      if (s.type === "rect") c.rect(s.x, s.y, s.w, s.h);
      else if (s.type === "circle") c.arc(s.x, s.y, s.r, 0, 6.29);
      else if (s.type === "cells") {
        (s.runs || []).forEach(function (r) {
          c.rect(r[1] * (s.cell || 25), r[0] * (s.cell || 25),
            (r[2] - r[1] + 1) * (s.cell || 25), s.cell || 25);
        });
      }
    }
    function drawFog(c, ws, dpr) {
      var fog = snapshot.fog;
      if (!fog || fog.mode !== "fog") return;
      var cw = wrap.clientWidth, ch = wrap.clientHeight;
      if (!cw || !ch) return;
      var pw = Math.round(cw * dpr), ph = Math.round(ch * dpr);
      if (fogCanvas.width !== pw || fogCanvas.height !== ph) {
        fogCanvas.width = pw; fogCanvas.height = ph;
      }
      var fc = fogCanvas.getContext("2d");
      fc.setTransform(1, 0, 0, 1, 0, 0);
      fc.clearRect(0, 0, pw, ph);
      fc.setTransform(dpr, 0, 0, dpr, 0, 0);
      fc.translate(view.ox, view.oy);
      fc.scale(view.scale, view.scale);
      /* nebbia bluastra e tratteggiata: si distingue a colpo
         d'occhio dal vuoto caldo fuori mappa */
      fc.fillStyle = "rgba(18, 16, 34, .93)";
      fc.fillRect(0, 0, ws.w, ws.h);
      (fog.ops || []).forEach(function (op) {
        var shape = op && op.shape;
        if (!shape) return;
        if (op.op === "reveal") {
          fc.globalCompositeOperation = "destination-out";
          fc.fillStyle = "rgba(0,0,0,1)";
        } else {
          fc.globalCompositeOperation = "source-over";
          fc.fillStyle = "rgba(18, 16, 34, .93)";
        }
        pathShape(fc, shape);
        fc.fill();
      });
      /* tratteggio solo dove la nebbia resta (source-atop) */
      fc.globalCompositeOperation = "source-atop";
      fc.strokeStyle = "rgba(150, 165, 225, .16)";
      fc.lineWidth = 1.4 / Math.max(.25, view.scale);
      var step = 34 / Math.max(.25, view.scale);
      fc.beginPath();
      for (var hx = -ws.h; hx < ws.w; hx += step) {
        fc.moveTo(hx, 0); fc.lineTo(hx + ws.h, ws.h);
      }
      fc.stroke();
      fc.globalCompositeOperation = "source-over";
      c.save();
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.drawImage(fogCanvas, 0, 0);
      c.restore();
    }
    function drawObjects(c, objects) {
      var lw = 2 / Math.max(0.12, view.scale);
      (objects || []).forEach(function (o) {
        if (!o) return;
        if (o.type === "stanza") {
          c.fillStyle = "rgba(233, 214, 172, .20)";
          c.fillRect(o.x, o.y, o.w, o.h);
          c.strokeStyle = "rgba(246, 226, 185, .75)";
          c.lineWidth = lw * 1.6;
          c.strokeRect(o.x, o.y, o.w, o.h);
        } else if (o.type === "corridoio" || o.type === "muro") {
          /* muro chiaro con bordo scuro: si legge sul fondale scuro */
          c.lineJoin = "round"; c.lineCap = "round";
          c.beginPath();
          (o.points || []).forEach(function (p, i) {
            if (i === 0) c.moveTo(p[0], p[1]); else c.lineTo(p[0], p[1]);
          });
          if (o.type === "muro") {
            c.strokeStyle = "rgba(16, 10, 5, .9)";
            c.lineWidth = Math.max(lw * 1.8, (o.width || 12) + lw * 1.6);
            c.stroke();
            c.strokeStyle = "rgba(238, 214, 175, .92)";
            c.lineWidth = Math.max(lw, o.width || 12);
            c.stroke();
          } else {
            c.strokeStyle = "rgba(205, 180, 140, .38)";
            c.lineWidth = Math.max(lw, o.width || 50);
            c.stroke();
          }
        } else if (o.type === "porta") {
          var ang = (o.rot != null ? o.rot : (o.dir === "v" ? 90 : 0)) * Math.PI / 180;
          var sz = o.size || 50;
          c.save();
          c.translate(o.x, o.y);
          c.rotate(ang);
          c.strokeStyle = "rgba(16,10,5,.9)"; c.lineWidth = lw * 3.4;
          c.beginPath(); c.moveTo(-sz / 2, 0); c.lineTo(sz / 2, 0); c.stroke();
          c.strokeStyle = "#ffb26b"; c.lineWidth = lw * 2.2;
          c.beginPath(); c.moveTo(-sz / 2, 0); c.lineTo(sz / 2, 0); c.stroke();
          c.fillStyle = "#ffd9a8";
          [-sz / 2, sz / 2].forEach(function (px) {
            c.beginPath(); c.arc(px, 0, lw * 1.5, 0, 6.29); c.fill();
          });
          if (o.open) {
            c.strokeStyle = "rgba(255,178,107,.85)"; c.lineWidth = lw * 1.6;
            c.beginPath(); c.moveTo(-sz / 2, 0); c.lineTo(-sz / 2 + sz * 0.5, -sz * 0.5); c.stroke();
          }
          c.restore();
        } else if (o.type === "oggetto") {
          var sz2 = o.size || 50;
          var col = /^#[0-9a-f]{6}$/i.test(o.col || "") ? o.col : "#b08a5a";
          c.save();
          c.translate(o.x, o.y);
          if (o.rot) c.rotate(o.rot * Math.PI / 180);
          c.fillStyle = "rgba(20,14,8,.55)";
          c.beginPath(); c.ellipse(3, 5, sz2 * 0.42, sz2 * 0.3, 0, 0, 6.29); c.fill();
          c.fillStyle = col;
          c.strokeStyle = "rgba(30,20,10,.75)";
          c.lineWidth = lw;
          if (o.kind === "scala") {
            c.fillRect(-sz2 * 0.42, -sz2 * 0.42, sz2 * 0.84, sz2 * 0.84);
            c.strokeRect(-sz2 * 0.42, -sz2 * 0.42, sz2 * 0.84, sz2 * 0.84);
            c.strokeStyle = "rgba(40,28,14,.8)"; c.lineWidth = lw * 0.9;
            for (var s = -2; s <= 2; s++) {
              c.beginPath(); c.moveTo(-sz2 * 0.34, s * sz2 * 0.14);
              c.lineTo(sz2 * 0.34, s * sz2 * 0.14); c.stroke();
            }
          } else {
            c.beginPath();
            c.roundRect ? c.roundRect(-sz2 * 0.38, -sz2 * 0.38, sz2 * 0.76, sz2 * 0.76, sz2 * 0.14)
              : c.rect(-sz2 * 0.38, -sz2 * 0.38, sz2 * 0.76, sz2 * 0.76);
            c.fill(); c.stroke();
          }
          c.restore();
        } else if (o.type === "etichetta" && o.text) {
          c.fillStyle = "rgba(246, 232, 203, .92)";
          c.strokeStyle = "rgba(20, 13, 6, .85)";
          c.lineWidth = lw * 2;
          c.font = "700 " + Math.max(12, Math.min(30, 15 / Math.max(.3, view.scale))) + "px system-ui, sans-serif";
          c.textAlign = "center";
          c.strokeText(o.text, o.x, o.y);
          c.fillText(o.text, o.x, o.y);
          c.textAlign = "left";
        }
      });
    }
    function drawTemplates(c, templates) {
      if (!Array.isArray(templates)) return;
      var gs = (snapshot.grid && snapshot.grid.size) || 50;
      var lw = 3 / Math.max(0.2, view.scale);
      templates.forEach(function (t) {
        if (!t) return;
        var s = Math.max(10, (t.size || 3) * gs);
        c.save();
        c.translate(t.x, t.y);
        c.rotate((t.angle || 0) * Math.PI / 180);
        c.fillStyle = "rgba(217,108,44,.30)";
        c.strokeStyle = "rgba(255, 170, 86, .88)";
        c.lineWidth = lw;
        c.beginPath();
        if (t.kind === "cerchio") c.arc(0, 0, s, 0, Math.PI * 2);
        else if (t.kind === "quadrato") c.rect(-s / 2, -s / 2, s, s);
        else if (t.kind === "cono") {
          c.moveTo(0, 0);
          c.arc(0, 0, s, -Math.PI / 6, Math.PI / 6);
          c.closePath();
        } else {
          c.rect(0, -gs / 2, s, gs);
        }
        c.fill(); c.stroke();
        c.fillStyle = "rgba(255, 170, 86, .95)";
        c.beginPath(); c.arc(0, 0, 6, 0, Math.PI * 2); c.fill();
        c.restore();
      });
    }
    function drawMarks(c) {
      var now = Date.now();
      marks = marks.filter(function (m) { return m.until > now; });
      var all = marks.slice();
      if (markDraft) {
        all.push({ id: "__draft", kind: markDraft.kind, points: markDraft.points,
          from: "Tu", color: "#8fc46a", until: now + 9999, draft: true });
      }
      var lw = 5 / Math.max(0.3, view.scale);
      all.forEach(function (m) {
        var fade = m.draft ? 1 : clamp((m.until - now) / 3000, 0, 1);
        var col = /^#[0-9a-f]{6}$/i.test(m.color || "") ? m.color : "#ffb26b";
        c.globalAlpha = fade;
        if (m.kind === "ping") {
          var p = m.points[0];
          if (!p) return;
          c.strokeStyle = col; c.lineWidth = lw;
          c.beginPath(); c.arc(p.x, p.y, 34 / Math.max(.35, view.scale), 0, 6.29); c.stroke();
          c.fillStyle = col;
          c.beginPath(); c.arc(p.x, p.y, 7 / Math.max(.35, view.scale), 0, 6.29); c.fill();
        } else {
          c.strokeStyle = col; c.lineWidth = lw; c.lineCap = "round"; c.lineJoin = "round";
          c.beginPath();
          m.points.forEach(function (p, i) {
            if (i === 0) c.moveTo(p.x, p.y); else c.lineTo(p.x, p.y);
          });
          c.stroke();
          if (m.kind === "freccia" && m.points.length === 2) {
            var a = m.points[0], b = m.points[1];
            var ang = Math.atan2(b.y - a.y, b.x - a.x);
            var hl = 34 / Math.max(.35, view.scale);
            [2.65, -2.65].forEach(function (off) {
              c.beginPath(); c.moveTo(b.x, b.y);
              c.lineTo(b.x + hl * Math.cos(ang + off), b.y + hl * Math.sin(ang + off));
              c.stroke();
            });
          }
        }
        var lp = m.points[m.points.length - 1];
        if (lp && m.from) {
          c.fillStyle = "#fff7ea";
          c.strokeStyle = "rgba(20,13,6,.8)";
          c.lineWidth = 3 / Math.max(.35, view.scale);
          c.font = "800 " + (15 / Math.max(.35, view.scale)) + "px system-ui, sans-serif";
          c.textAlign = "center";
          c.strokeText(m.from, lp.x, lp.y - 14 / Math.max(.35, view.scale));
          c.fillText(m.from, lp.x, lp.y - 14 / Math.max(.35, view.scale));
          c.textAlign = "left";
        }
        c.globalAlpha = 1;
      });
    }
    function render() {
      if (!snapshot) return;
      var ws = worldSize();
      var cw = wrap.clientWidth, ch = wrap.clientHeight;
      if (!cw || !ch) return;
      var dpr = Math.min(global.devicePixelRatio || 1, 2);
      var pw = Math.round(cw * dpr), ph = Math.round(ch * dpr);
      if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw; canvas.height = ph;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      /* vuoto fuori mappa: quasi nero caldo, diverso dalla nebbia */
      ctx.fillStyle = "#090503";
      ctx.fillRect(0, 0, cw, ch);
      ctx.translate(view.ox, view.oy);
      ctx.scale(view.scale, view.scale);
      if (snapshot.map.image && img) {
        ctx.drawImage(img, 0, 0, ws.w, ws.h);
      } else {
        var grad = ctx.createLinearGradient(0, 0, ws.w, ws.h);
        grad.addColorStop(0, "#3d2f1e"); grad.addColorStop(1, "#2a2013");
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, ws.w, ws.h);
        if (snapshot.map.imageOmittedNet || snapshot.map.imageOmitted) {
          ctx.fillStyle = "rgba(246,232,203,.75)";
          ctx.font = "700 " + Math.round(26 / Math.max(view.scale, .3)) + "px system-ui, sans-serif";
          ctx.textAlign = "center";
          ctx.fillText("Immagine della mappa non sincronizzata", ws.w / 2, ws.h / 2);
          ctx.textAlign = "left";
        }
      }
      drawObjects(ctx, snapshot.drawing && snapshot.drawing.objects);
      if (snapshot.grid && snapshot.grid.on) {
        /* griglia chiara a spessore schermo costante, linea
           maggiore ogni 5 quadretti: leggibile sul tema scuro */
        var gs = snapshot.grid.size || 50;
        var lwG = 1.1 / Math.max(.25, view.scale);
        ctx.lineWidth = lwG;
        ctx.strokeStyle = "rgba(246, 222, 175, .30)";
        ctx.beginPath();
        for (var x = gs; x < ws.w; x += gs) { ctx.moveTo(x, 0); ctx.lineTo(x, ws.h); }
        for (var y = gs; y < ws.h; y += gs) { ctx.moveTo(0, y); ctx.lineTo(ws.w, y); }
        ctx.stroke();
        ctx.lineWidth = lwG * 1.8;
        ctx.strokeStyle = "rgba(246, 222, 175, .48)";
        ctx.beginPath();
        for (var x5 = gs * 5; x5 < ws.w; x5 += gs * 5) { ctx.moveTo(x5, 0); ctx.lineTo(x5, ws.h); }
        for (var y5 = gs * 5; y5 < ws.h; y5 += gs * 5) { ctx.moveTo(0, y5); ctx.lineTo(ws.w, y5); }
        ctx.stroke();
      }
      drawTemplates(ctx, snapshot.templates);
      /* bordo mappa evidente: dentro è mappa, fuori è vuoto */
      ctx.strokeStyle = "rgba(255, 178, 107, .85)";
      ctx.lineWidth = 2.4 / Math.max(.25, view.scale);
      ctx.strokeRect(0, 0, ws.w, ws.h);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      drawFog(ctx, ws, dpr);
      if (vistaOscurata()) {
        /* accecato/pietrificato/svenuto: velo quasi totale sulla
           mappa (la propria pedina resta sopra, in DOM) */
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.fillStyle = "rgba(4, 3, 6, .94)";
        ctx.fillRect(0, 0, cw, ch);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.translate(view.ox, view.oy);
      ctx.scale(view.scale, view.scale);
      drawMarks(ctx);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (zoomLabel) zoomLabel.textContent = Math.round(view.scale * 100) + "%";
      positionTokens();
    }

    /* ---------- input ---------- */
    function pointerList() { return Array.from(pointers.values()); }
    function updatePointer(e) { pointers.set(e.pointerId, { x: e.clientX, y: e.clientY }); }
    function finishOwnDrag(e) {
      if (!ownDrag) return;
      var p = screenToWorld(e.clientX, e.clientY);
      var pos = clampWorld(p.x + ownDrag.dx, p.y + ownDrag.dy);
      var tok = ownToken();
      if (tok) { tok.x = pos.x; tok.y = pos.y; }
      ownOverride = { x: pos.x, y: pos.y, until: Date.now() + 2500 };
      ownDrag = null;
      render();
      onMove(pos.x, pos.y, true);
    }
    function ownToken() {
      if (!snapshot || !snapshot.you) return null;
      return (snapshot.tokens || []).filter(function (t) {
        return t.id && t.id === snapshot.you.charId;
      })[0] || null;
    }
    wrap.addEventListener("pointerdown", function (e) {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      if (pointers.size >= 2 && !pointers.has(e.pointerId)) return;
      try { wrap.setPointerCapture(e.pointerId); } catch (err) {}
      updatePointer(e);
      /* strumenti segno: catturano il gesto sulla mappa */
      if (markTool && e.button === 0) {
        var wp = clampWorld(screenToWorld(e.clientX, e.clientY).x,
          screenToWorld(e.clientX, e.clientY).y);
        markDraft = { id: e.pointerId, kind: markTool, points: [wp] };
        render();
        e.preventDefault();
        return;
      }
      if (pointers.size === 2) {
        if (ownDrag) finishOwnDrag(e);
        var pts = pointerList();
        pinch = {
          d: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1,
          cx: (pts[0].x + pts[1].x) / 2, cy: (pts[0].y + pts[1].y) / 2,
          scale: view.scale, ox: view.ox, oy: view.oy
        };
        panDrag = null;
        return;
      }
      var ownEl = e.target.closest ? e.target.closest(".token.own") : null;
      if (ownEl && snapshot && snapshot.you && snapshot.you.canMove && !markTool) {
        var tok0 = ownToken();
        var p0 = screenToWorld(e.clientX, e.clientY);
        ownDrag = { id: e.pointerId, lastSent: 0,
          dx: tok0 ? tok0.x - p0.x : 0, dy: tok0 ? tok0.y - p0.y : 0 };
        wrap.classList.add("dragging");
        e.preventDefault();
        return;
      }
      panDrag = { x: e.clientX, y: e.clientY, ox: view.ox, oy: view.oy, moved: false };
      wrap.classList.add("dragging");
    });
    wrap.addEventListener("pointermove", function (e) {
      if (!pointers.has(e.pointerId)) {
        if (markDraft && e.pointerId === markDraft.id) {
          var wpm = clampWorld(screenToWorld(e.clientX, e.clientY).x,
            screenToWorld(e.clientX, e.clientY).y);
          if (markDraft.kind === "freccia") markDraft.points = [markDraft.points[0], wpm];
          else if (markDraft.kind === "disegno") {
            var last = markDraft.points[markDraft.points.length - 1];
            if (Math.hypot(wpm.x - last.x, wpm.y - last.y) >= 10 &&
                markDraft.points.length < 64) markDraft.points.push(wpm);
          }
          render();
        }
        return;
      }
      updatePointer(e);
      if (markDraft && e.pointerId === markDraft.id) {
        var wpm2 = clampWorld(screenToWorld(e.clientX, e.clientY).x,
          screenToWorld(e.clientX, e.clientY).y);
        if (markDraft.kind === "freccia") markDraft.points = [markDraft.points[0], wpm2];
        else if (markDraft.kind === "disegno") {
          var last2 = markDraft.points[markDraft.points.length - 1];
          if (Math.hypot(wpm2.x - last2.x, wpm2.y - last2.y) >= 10 &&
              markDraft.points.length < 64) markDraft.points.push(wpm2);
        }
        render();
        return;
      }
      if (ownDrag && e.pointerId === ownDrag.id) {
        var p1 = screenToWorld(e.clientX, e.clientY);
        var pos = clampWorld(p1.x + ownDrag.dx, p1.y + ownDrag.dy);
        var tok = ownToken();
        if (tok) { tok.x = pos.x; tok.y = pos.y; positionTokens(); }
        ownOverride = { x: pos.x, y: pos.y, until: Date.now() + 2500 };
        var now = Date.now();
        if (now - ownDrag.lastSent > 35) {
          ownDrag.lastSent = now;
          onMove(pos.x, pos.y, false);
        }
        return;
      }
      var pts = pointerList();
      if (pinch && pts.length >= 2) {
        var rect = wrap.getBoundingClientRect();
        var d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1;
        var cx = (pts[0].x + pts[1].x) / 2 - rect.left;
        var cy = (pts[0].y + pts[1].y) / 2 - rect.top;
        var ns = clamp(pinch.scale * d / pinch.d, 0.06, 4);
        var k = ns / pinch.scale;
        view.ox = cx - ((pinch.cx - rect.left) - pinch.ox) * k;
        view.oy = cy - ((pinch.cy - rect.top) - pinch.oy) * k;
        view.scale = ns;
        view.userMoved = true;
        render();
        return;
      }
      if (!panDrag) return;
      var dx = e.clientX - panDrag.x, dy = e.clientY - panDrag.y;
      if (Math.abs(dx) + Math.abs(dy) > 3) panDrag.moved = true;
      view.ox = panDrag.ox + dx;
      view.oy = panDrag.oy + dy;
      view.userMoved = true;
      render();
    });
    function endPointer(e) {
      if (!pointers.has(e.pointerId) && !(markDraft && e.pointerId === markDraft.id)) return;
      if (markDraft && e.pointerId === markDraft.id) {
        var draft = markDraft;
        markDraft = null;
        var ws = worldSize();
        var pts = e.type === "pointerup" ? P.validateMark(draft.kind, draft.points, ws.w, ws.h) : null;
        if (pts) onMark(draft.kind, pts);
        render();
      }
      if (ownDrag && e.pointerId === ownDrag.id) {
        finishOwnDrag(e);
        wrap.classList.remove("dragging");
      }
      pointers.delete(e.pointerId);
      if (pinch && pointerList().length < 2) {
        pinch = null;
        if (pointerList().length === 1) {
          var rest = pointerList()[0];
          panDrag = { x: rest.x, y: rest.y, ox: view.ox, oy: view.oy, moved: true };
          return;
        }
      }
      if (pointerList().length === 0) {
        panDrag = null;
        wrap.classList.remove("dragging");
      }
    }
    wrap.addEventListener("pointerup", endPointer);
    wrap.addEventListener("pointercancel", endPointer);
    wrap.addEventListener("wheel", function (e) {
      e.preventDefault();
      var delta = e.deltaY;
      if (e.deltaMode === 1) delta *= 16;
      else if (e.deltaMode === 2) delta *= 400;
      var factor = e.ctrlKey
        ? Math.exp(clamp(delta, -60, 60) * 0.01)
        : Math.exp(clamp(delta, -240, 240) * 0.0012);
      zoomAtCss(e.clientX, e.clientY, factor);
    }, { passive: false });
    wrap.addEventListener("contextmenu", function (e) { e.preventDefault(); });

    function setMarkTool(kind) {
      markTool = kind || "";
      wrap.classList.toggle("arming-ping", !!markTool);
      if (!markTool) { markDraft = null; render(); }
    }
    function addMark(mark) {
      if (!mark || !Array.isArray(mark.points) || !mark.points.length) return;
      if (mark.cid) marks = marks.filter(function (m) { return m.id !== mark.cid; });
      marks = marks.filter(function (m) { return m.id !== mark.id; });
      marks.push({
        id: mark.id || P.uid("m"), kind: mark.kind, points: mark.points,
        from: P.cleanName(mark.from, "DM"), color: mark.color || "#ffb26b",
        mine: !!mark.mine, until: Date.now() + 20000
      });
      while (marks.length > 24) marks.shift();
      render();
      if (!markTimer) {
        markTimer = setInterval(function () {
          if (!marks.length) { clearInterval(markTimer); markTimer = null; render(); return; }
          render();
        }, 400);
      }
    }
    function clearMarks(scope, ids, from) {
      if (scope === "all") marks = [];
      else if (scope === "mine") marks = marks.filter(function (m) { return !m.mine; });
      else if (scope === "from" && from)
        marks = marks.filter(function (m) { return m.from !== from; });
      else if (scope === "ids" && Array.isArray(ids))
        marks = marks.filter(function (m) { return ids.indexOf(m.id) < 0; });
      render();
    }
    function applyRtToken(msg, hide) {
      if (!snapshot || !Array.isArray(snapshot.tokens)) return;
      var idx = -1;
      if (msg.id) idx = snapshot.tokens.findIndex(function (t) { return t.id && t.id === msg.id; });
      if (idx < 0 && msg.name) {
        var best = 1e18;
        snapshot.tokens.forEach(function (t, i) {
          if (t.name !== msg.name) return;
          var d = Math.hypot(t.x - (msg.px || 0), t.y - (msg.py || 0));
          if (d < best) { best = d; idx = i; }
        });
        if (best > 400) idx = -1;
      }
      if (idx < 0) return;
      var tok = snapshot.tokens[idx];
      var child = tokensEl.children[idx];
      /* hide realtime: segna la pedina, non solo il DOM — la scena
         3D legge lo stesso snapshot e non deve crearla finché uno
         snapshot pieno non la rimette in vista */
      if (hide) {
        tok.__hiddenRt = true;
        if (child) child.style.display = "none";
        return;
      }
      delete tok.__hiddenRt;
      if (P.isNum(msg.x)) tok.x = msg.x;
      if (P.isNum(msg.y)) tok.y = msg.y;
      if (P.isNum(msg.rot)) tok.rot = ((msg.rot % 360) + 360) % 360;
      if (P.isNum(msg.scalePct)) tok.scalePct = clamp(msg.scalePct, 40, 300);
      if (child) child.style.display = "";
      positionTokens();
    }
    function applyRtMap(data) {
      if (!snapshot) return;
      /* delta disegno ripulito come lo snapshot pieno: segreti,
         trappole e campi liberi non entrano né in 2D né in 3D */
      if (data.drawing && Array.isArray(data.drawing.objects))
        snapshot.drawing = { objects: data.drawing.objects.slice(0, 800)
          .map(function (o) {
            return P.cleanDrawingObject ? P.cleanDrawingObject(o) : null;
          }).filter(Boolean) };
      if (Array.isArray(data.templates)) snapshot.templates = data.templates;
      if (data.grid) snapshot.grid = { on: !!data.grid.on, size: clamp(data.grid.size || 50, 10, 400) };
      render();
    }
    function applyRtFog(data) {
      if (!snapshot) return;
      if (!snapshot.fog) snapshot.fog = { mode: "fog", ops: [] };
      snapshot.fog.mode = "fog";
      var clean = P.cleanFog({ mode: "fog", ops: data && data.ops }).ops;
      clean.forEach(function (entry) {
        if (P.isNum(entry.i) && entry.i < snapshot.fog.ops.length) return;
        snapshot.fog.ops.push({ i: snapshot.fog.ops.length, op: entry.op, shape: entry.shape });
      });
      if (snapshot.fog.ops.length > 800) snapshot.fog.ops = snapshot.fog.ops.slice(-800);
      render();
    }
    function resize() {
      if (!snapshot) return;
      /* pannello aperto/chiuso, rotazione, finestra ridimensionata:
         se il giocatore non ha spostato la vista, l'inquadratura
         segue la nuova area; il suo pan/zoom personale resta */
      if (!view.fitted || !view.userMoved) fit(); else render();
    }
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(function () { resize(); });
      ro.observe(wrap);
    }
    global.addEventListener("resize", resize);

    return {
      setSnapshot: setSnapshot,
      render: render,
      fit: fit,
      centerOwn: centerOwn,
      zoomBy: zoomBy,
      resize: resize,
      setMarkTool: setMarkTool,
      addMark: addMark,
      clearMarks: clearMarks,
      applyRtToken: applyRtToken,
      applyRtMap: applyRtMap,
      applyRtFog: applyRtFog,
      getSnapshot: function () { return snapshot; },
      /* drag 3D della propria pedina: stessa protezione anti-eco
         del drag 2D finché lo snapshot del DM non conferma */
      setOwnOverride: function (x, y) {
        ownOverride = { x: x, y: y, until: Date.now() + 2500 };
        var tok = ownToken();
        if (tok) { tok.x = x; tok.y = y; positionTokens(); }
      },
      getView: function () { return view; },
      destroy: function () { if (ro) ro.disconnect(); }
    };
  }
  BS.createMapView = createMapView;
})(typeof window !== "undefined" ? window : globalThis);
