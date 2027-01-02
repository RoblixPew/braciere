
/* Braciere 3.0 slice-g.js */
/* =====================================================================
   Braciere 3.0 — Slice G: gruppi Magie/Mostri, QR invito, Partita.
   LAYER ADDITIVO: incollare come ultimo <script> prima di </body>
   in index.html (2.2.0), DOPO le altre slice 3.0 (in particolare la
   A, chat/vocale/spettatore: questo layer si mette comunque come
   wrapper più esterno su sessionHandlePlayerData e si ri-aggancia
   da solo se un'altra slice lo ricopre). Non modifica il sorgente.
   Prefisso CSS/DOM g30-, guardia window.__braciere30G, moduli in
   try/catch isolati, UI in italiano.

     1) Fix «Raggruppa per / Apri tutto / Chiudi tutto» di Magie e
        Mostri (modulo v22 già nel sorgente): Apri/Chiudi NON restano
        più disabilitati con ricerca/filtri attivi (prima sembravano
        rotti); chiudere un gruppo durante un filtro resta chiuso
        anche mentre si continua a scrivere (prima si riapriva a
        ogni tasto) senza sovrascrivere l'apertura ricordata;
        «Apri tutto» riempie davvero tutti i gruppi oltre il tetto
        di render (150/120) tramite i «Mostra altre» esistenti;
        pulsante «Azzera filtri», conteggio gruppi aperti, dedupe
        barre, riavvio di v22InitGroups() se la barra manca.
        Categorie invariate: Magie livello/scuola/classe, Mostri
        tipo/GS/tipo+GS.
     2) QR sessione GRANDE: nessuna libreria QR è incorporata nel
        sorgente (verificato: niente qrcode/QRCode in index.html e
        in assets/), quindi qui c'è un encoder QR proprio, offline,
        byte-mode EC-M versioni 1-9 (il link invito col relay
        pubblico supera la versione 6). Link
        https://roblixpew.github.io/braciere/sessione/
        #join=CODICE&relay=<url-encoded> (relay solo se pubblico:
        mai chiavi/token nel QR), copia link/codice, condivisione, stampa,
        scarica SVG, rigenera (delegata al pulsante esistente:
        il QR si aggiorna da solo), avviso di sicurezza.
        Finestra staccabile dedicata #panel=invito: QR enorme,
        codice e conteggio collegati aggiornati (stato sessione
        locale + BroadcastChannel), nessun altro dato mostrato.
     3) Scheda «Partita — gestione giocatori» in Sessione: elenco
        collegati da dmSession (fallback: lettura della lista
        esistente), ruoli giocatore/spettatore/assistente locale,
        assegna personaggio e blocco pedina delegando i controlli
        esistenti, espelli (può rientrare) / banna (blocco locale
        persistente per dispositivo) / sblocca, permessi locali
        pedina/chat/vocale/muto forzato, handout rapido delegando
        i controlli documenti esistenti, stato connessione,
        cronologia ingressi locale. Limiti di enforcement dichiarati
        in UI e nelle note: niente poteri inventati.
   Preferenze/cronologia/ban locali: localStorage
   "braciere-slice-g-v1" (separato: lo sanitize 2.2.0 scarterebbe
   campi nuovi in state). Nessun campo nuovo nello snapshot.
   ===================================================================== */
(function () {
  "use strict";
  var G = typeof window !== "undefined" ? window : globalThis;
  if (G.__braciere30G) return;
  G.__braciere30G = true;

  var PREF_KEY = "braciere-slice-g-v1";
  var SESSION_STATUS_KEY = "braciere-sessione-stato-v1"; /* esistente */
  var INVITE_BASE = "https://roblixpew.github.io/braciere/sessione/#join=";
  var HISTORY_MAX = 100;

  /* ================= utilità pure (testabili) ================= */
  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;")
      .replace(/>/g, "&gt;").replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }
  function clamp(v, a, b) {
    v = +v; if (!isFinite(v)) v = a;
    return v < a ? a : (v > b ? b : v);
  }
  function normalizeCode(text) {
    return String(text || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  }
  function formatCode(code) {
    code = normalizeCode(code);
    return code.length === 10 ? code.slice(0, 5) + "-" + code.slice(5) : code;
  }
  function codeValid(code) {
    code = normalizeCode(code);
    return /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{10}$/.test(code);
  }
  function inviteRelayEndpoint() {
    try {
      var core = G.BraciereSessionCore;
      if (core && core.turnEndpoint && typeof localStorage !== "undefined")
        return core.turnEndpoint(localStorage) || "";
    } catch (e) {}
    return "";
  }
  function inviteLink(code, relay) {
    var c = formatCode(code);
    if (!c) return "";
    if (relay === undefined) relay = inviteRelayEndpoint();
    var core = G.BraciereSessionCore;
    if (core && core.buildInviteLink)
      return core.buildInviteLink(INVITE_BASE, c, relay);
    var link = INVITE_BASE + c;
    if (relay && /^https:\/\/[^\s"'<>]+$/i.test(relay) &&
        !/[?&#](api[-_]?key|token|secret|password|credential|auth)=/i
          .test(relay))
      link += "&relay=" + encodeURIComponent(relay);
    return link;
  }
  function utf8Bytes(str) {
    var out = [], s = String(str == null ? "" : str);
    for (var i = 0; i < s.length; i++) {
      var c = s.codePointAt(i);
      if (c > 0xffff) i++;
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
      else if (c < 0x10000)
        out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f),
                 0x80 | (c & 0x3f));
      else
        out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 0x3f),
                 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    }
    return out;
  }

  /* ---------- encoder QR (byte mode, EC M, versioni 1-6) ----------
     Implementazione propria da specifica QR (ISO/IEC 18004):
     Reed-Solomon su GF(256) primitivo 0x11D, interleave blocchi,
     maschera scelta per penalità, format bits BCH. Capacità byte
     EC-M: v1=14, v2=26, v3=42, v4=62, v5=84, v6=106, v7=122,
     v8=152, v9=180. Il link invito col relay pubblico usa le
     versioni 7-9. Oltre 180 byte ritorna null: mai un QR sbagliato
     in silenzio (resta il link copiabile). */
  var QR_TABLE_M = { /* versione: [codeword totali, EC/blocco, blocchi] */
    1: [26, 10, 1], 2: [44, 16, 1], 3: [70, 26, 1],
    4: [100, 18, 2], 5: [134, 24, 2], 6: [172, 16, 4],
    7: [196, 18, 4], 8: [242, 22, 4], 9: [292, 22, 5]
  };
  var QR_ALIGN = { 1: [], 2: [6, 18], 3: [6, 22], 4: [6, 26],
                   5: [6, 30], 6: [6, 34], 7: [6, 22, 38],
                   8: [6, 24, 42], 9: [6, 26, 46] };
  var QR_REMAINDER = { 1: 0, 2: 7, 3: 7, 4: 7, 5: 7, 6: 7,
                       7: 0, 8: 0, 9: 0 };
  var GF_EXP = [], GF_LOG = [];
  (function () {
    var x = 1;
    for (var i = 0; i < 255; i++) {
      GF_EXP[i] = x; GF_LOG[x] = i;
      x <<= 1; if (x & 0x100) x ^= 0x11d;
    }
    for (var j = 255; j < 512; j++) GF_EXP[j] = GF_EXP[j - 255];
  })();
  function gfMul(a, b) {
    return (a && b) ? GF_EXP[GF_LOG[a] + GF_LOG[b]] : 0;
  }
  function rsDivisor(degree) {
    var result = [], i, j;
    for (i = 0; i < degree - 1; i++) result.push(0);
    result.push(1);
    var root = 1;
    for (i = 0; i < degree; i++) {
      for (j = 0; j < result.length; j++) {
        result[j] = gfMul(result[j], root);
        if (j + 1 < result.length) result[j] ^= result[j + 1];
      }
      root = gfMul(root, 0x02);
    }
    return result;
  }
  function rsRemainder(data, divisor) {
    var result = divisor.map(function () { return 0; });
    data.forEach(function (b) {
      var factor = b ^ result.shift();
      result.push(0);
      divisor.forEach(function (coef, i) {
        result[i] ^= gfMul(coef, factor);
      });
    });
    return result;
  }
  function qrDataCodewords(bytes, version) {
    var t = QR_TABLE_M[version];
    var dataCw = t[0] - t[1] * t[2];
    var bits = [];
    function push(val, len) {
      for (var i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
    }
    push(0x4, 4);                 /* byte mode */
    push(bytes.length, 8);        /* lunghezza: versioni 1-9 = 8 bit */
    bytes.forEach(function (b) { push(b, 8); });
    var capBits = dataCw * 8;
    if (bits.length > capBits) return null;
    push(0, Math.min(4, capBits - bits.length));      /* terminatore */
    while (bits.length % 8) bits.push(0);             /* allinea byte */
    for (var pad = 0xec; bits.length < capBits; pad ^= 0xec ^ 0x11)
      push(pad, 8);
    var out = [];
    for (var i = 0; i < bits.length; i += 8) {
      var byte = 0;
      for (var j = 0; j < 8; j++) byte = (byte << 1) | bits[i + j];
      out.push(byte);
    }
    return out;
  }
  function qrFinalCodewords(bytes, version) {
    var t = QR_TABLE_M[version], ecPerBlock = t[1], numBlocks = t[2];
    var data = qrDataCodewords(bytes, version);
    if (!data) return null;
    var shortLen = Math.floor(data.length / numBlocks);
    var longCount = data.length % numBlocks;
    var divisor = rsDivisor(ecPerBlock);
    var blocks = [], k = 0, i, j;
    for (i = 0; i < numBlocks; i++) {
      var len = shortLen + (i >= numBlocks - longCount ? 1 : 0);
      var block = data.slice(k, k + len); k += len;
      blocks.push({ data: block, ec: rsRemainder(block, divisor) });
    }
    var out = [];
    var maxData = Math.max.apply(null, blocks.map(function (b) {
      return b.data.length;
    }));
    for (i = 0; i < maxData; i++)
      blocks.forEach(function (b) {
        if (i < b.data.length) out.push(b.data[i]);
      });
    for (j = 0; j < ecPerBlock; j++)
      blocks.forEach(function (b) { out.push(b.ec[j]); });
    return out;
  }
  function qrFormatBits(mask) {
    /* EC level M = 00; data 5 bit, BCH(15,5) gen 0x537, xor 0x5412 */
    var data = mask; /* (00 << 3) | mask */
    var rem = data;
    for (var i = 0; i < 10; i++)
      rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    return ((data << 10) | rem) ^ 0x5412;
  }
  function qrMaskBit(mask, x, y) {
    switch (mask) {
      case 0: return (x + y) % 2 === 0;
      case 1: return y % 2 === 0;
      case 2: return x % 3 === 0;
      case 3: return (x + y) % 3 === 0;
      case 4: return (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0;
      case 5: { var p = x * y; return p % 2 + p % 3 === 0; }
      case 6: { var q = x * y; return (q % 2 + q % 3) % 2 === 0; }
      case 7: return ((x + y) % 2 + (x * y) % 3) % 2 === 0;
    }
    return false;
  }
  function qrPenalty(m, size) {
    var score = 0, x, y, i;
    function runPenalty(line) {
      var s = 0, runColor = line[0], runLen = 1;
      for (var i2 = 1; i2 < line.length; i2++) {
        if (line[i2] === runColor) runLen++;
        else {
          if (runLen >= 5) s += 3 + (runLen - 5);
          runColor = line[i2]; runLen = 1;
        }
      }
      if (runLen >= 5) s += 3 + (runLen - 5);
      /* pattern tipo finder con quiet zone da un lato */
      var str = line.map(function (c) { return c ? "1" : "0"; }).join("");
      ["10111010000", "00001011101"].forEach(function (pat) {
        var idx = 0;
        while ((idx = str.indexOf(pat, idx)) >= 0) { s += 40; idx++; }
      });
      return s;
    }
    for (y = 0; y < size; y++) score += runPenalty(m[y]);
    for (x = 0; x < size; x++) {
      var col = [];
      for (y = 0; y < size; y++) col.push(m[y][x]);
      score += runPenalty(col);
    }
    for (y = 0; y < size - 1; y++)
      for (x = 0; x < size - 1; x++)
        if (m[y][x] === m[y][x + 1] && m[y][x] === m[y + 1][x] &&
            m[y][x] === m[y + 1][x + 1]) score += 3;
    var black = 0;
    m.forEach(function (row) {
      row.forEach(function (c) { if (c) black++; });
    });
    var total = size * size;
    var k = Math.ceil(Math.abs(black * 20 - total * 10) / total) - 1;
    if (k > 0) score += k * 10;
    return score;
  }
  /* Ritorna {version, size, mask, modules:[[0/1]]} o null. */
  function qrMatrix(text) {
    var bytes = utf8Bytes(text);
    var version = 0, v;
    for (v = 1; v <= 9; v++) {
      var t = QR_TABLE_M[v];
      if (4 + 8 + bytes.length * 8 <= (t[0] - t[1] * t[2]) * 8) {
        version = v; break;
      }
    }
    if (!version) return null;
    var codewords = qrFinalCodewords(bytes, version);
    if (!codewords) return null;
    var bits = [];
    codewords.forEach(function (b) {
      for (var i = 7; i >= 0; i--) bits.push((b >>> i) & 1);
    });
    for (var r = 0; r < QR_REMAINDER[version]; r++) bits.push(0);

    var size = version * 4 + 17;
    var best = null;
    for (var mask = 0; mask < 8; mask++) {
      var modules = [], isFunc = [], x, y;
      for (y = 0; y < size; y++) {
        modules.push(new Array(size).fill(0));
        isFunc.push(new Array(size).fill(false));
      }
      function setFunc(fx, fy, val) {
        if (fx >= 0 && fx < size && fy >= 0 && fy < size) {
          modules[fy][fx] = val ? 1 : 0;
          isFunc[fy][fx] = true;
        }
      }
      /* timing */
      for (var i = 0; i < size; i++) {
        setFunc(6, i, i % 2 === 0);
        setFunc(i, 6, i % 2 === 0);
      }
      /* finder + separatori */
      [[3, 3], [size - 4, 3], [3, size - 4]].forEach(function (c) {
        for (var dy = -4; dy <= 4; dy++)
          for (var dx = -4; dx <= 4; dx++) {
            var dist = Math.max(Math.abs(dx), Math.abs(dy));
            setFunc(c[0] + dx, c[1] + dy, dist !== 2 && dist !== 4);
          }
      });
      /* allineamento */
      var centers = QR_ALIGN[version];
      centers.forEach(function (cy, iy) {
        centers.forEach(function (cx, ix) {
          var corner = (ix === 0 && iy === 0) ||
            (ix === 0 && iy === centers.length - 1) ||
            (ix === centers.length - 1 && iy === 0);
          if (corner) return;
          for (var dy = -2; dy <= 2; dy++)
            for (var dx = -2; dx <= 2; dx++)
              setFunc(cx + dx, cy + dy,
                      Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
        });
      });
      /* riserva format bits (valori veri sotto) */
      var fmt = qrFormatBits(mask);
      function fmtBit(i2) { return ((fmt >>> i2) & 1) === 1; }
      for (i = 0; i <= 5; i++) setFunc(8, i, fmtBit(i));
      setFunc(8, 7, fmtBit(6));
      setFunc(8, 8, fmtBit(7));
      setFunc(7, 8, fmtBit(8));
      for (i = 9; i < 15; i++) setFunc(14 - i, 8, fmtBit(i));
      for (i = 0; i < 8; i++) setFunc(size - 1 - i, 8, fmtBit(i));
      for (i = 8; i < 15; i++) setFunc(8, size - 15 + i, fmtBit(i));
      setFunc(8, size - 8, true); /* dark module */
      /* version information (versioni >= 7): blocchi 6x3 in basso a
         sinistra e in alto a destra, BCH(18,6) gen 0x1f25 */
      if (version >= 7) {
        var vrem = version;
        for (var vi = 0; vi < 12; vi++)
          vrem = (vrem << 1) ^ ((vrem >>> 11) * 0x1f25);
        var vbits = (version << 12) | vrem;
        for (var vb = 0; vb < 18; vb++) {
          var vbit = ((vbits >>> vb) & 1) === 1;
          setFunc(Math.floor(vb / 3), (vb % 3) + size - 11, vbit);
          setFunc((vb % 3) + size - 11, Math.floor(vb / 3), vbit);
        }
      }
      /* dati a zigzag, saltando la colonna timing 6 */
      var bitIdx = 0;
      for (var right = size - 1; right >= 1; right -= 2) {
        if (right === 6) right = 5;
        for (var vert = 0; vert < size; vert++) {
          for (var j = 0; j < 2; j++) {
            x = right - j;
            var upward = ((right + 1) & 2) === 0;
            y = upward ? size - 1 - vert : vert;
            if (!isFunc[y][x]) {
              var bit = bitIdx < bits.length ? bits[bitIdx++] : 0;
              modules[y][x] = bit ^ (qrMaskBit(mask, x, y) ? 1 : 0);
            }
          }
        }
      }
      var penalty = qrPenalty(modules, size);
      if (!best || penalty < best.penalty)
        best = { version: version, size: size, mask: mask,
                 modules: modules, penalty: penalty };
    }
    return best;
  }
  function qrSvg(text, label) {
    var qr = qrMatrix(text);
    if (!qr) return "";
    var quiet = 4, dim = qr.size + quiet * 2, d = "";
    qr.modules.forEach(function (row, y) {
      row.forEach(function (c, x) {
        if (c) d += "M" + (x + quiet) + " " + (y + quiet) + "h1v1h-1z";
      });
    });
    return '<svg class="g30-qr-svg" viewBox="0 0 ' + dim + " " + dim +
      '" role="img" aria-label="' + esc(label || ("QR: " + text)) +
      '" xmlns="http://www.w3.org/2000/svg">' +
      '<rect width="' + dim + '" height="' + dim + '" fill="#ffffff"/>' +
      '<path d="' + d + '" fill="#111111"/></svg>';
  }

  /* ---------- preferenze locali / cronologia / ban ---------- */
  var ROLES = ["giocatore", "spettatore", "assistente"];
  function sanitizePlayerPref(raw) {
    raw = (raw && typeof raw === "object") ? raw : {};
    return {
      chatOff: !!raw.chatOff,
      voiceOff: !!raw.voiceOff,
      muteForce: !!raw.muteForce,
      role: ROLES.indexOf(raw.role) >= 0 ? raw.role : ""
    };
  }
  function sanitizePrefs(raw) {
    raw = (raw && typeof raw === "object") ? raw : {};
    var players = {}, bans = {}, history = [];
    if (raw.players && typeof raw.players === "object")
      Object.keys(raw.players).slice(0, 60).forEach(function (k) {
        if (typeof k === "string" && k.length <= 80)
          players[k] = sanitizePlayerPref(raw.players[k]);
      });
    if (raw.bans && typeof raw.bans === "object")
      Object.keys(raw.bans).slice(0, 60).forEach(function (k) {
        var b = raw.bans[k] || {};
        if (typeof k === "string" && k.length <= 80)
          bans[k] = { name: String(b.name || "Giocatore").slice(0, 60),
                      ts: +b.ts || 0 };
      });
    if (Array.isArray(raw.history))
      history = raw.history.slice(-HISTORY_MAX).map(function (h) {
        h = h || {};
        return { ts: +h.ts || 0,
                 event: String(h.event || "").slice(0, 30),
                 name: String(h.name || "").slice(0, 60),
                 detail: String(h.detail || "").slice(0, 160) };
      }).filter(function (h) { return h.event; });
    return { players: players, bans: bans, history: history };
  }
  /* Decisione permessi su un messaggio in arrivo (pura).
     pref: sanitizePlayerPref; data: messaggio giocatore.
     Ritorna {action:"pass"|"drop"|"mute", reason}. */
  function permissionDecision(pref, data) {
    pref = sanitizePlayerPref(pref);
    var t = data && data.t;
    if (t === "chat" && pref.chatOff)
      return { action: "drop", reason: "chat-off" };
    if (t === "voice" && pref.voiceOff && data.action !== "leave")
      return { action: "drop", reason: "voice-off" };
    if (t === "voice" && data.action === "state" &&
        pref.muteForce && data.muted === false)
      return { action: "mute", reason: "mute-force" };
    return { action: "pass", reason: "" };
  }
  /* Diff roster per cronologia ingressi (pura):
     prev/curr: [{connId,name,hello}] -> [{event,name,connId}] */
  function rosterDiff(prev, curr) {
    var out = [], prevBy = {}, currBy = {};
    (prev || []).forEach(function (p) { prevBy[p.connId] = p; });
    (curr || []).forEach(function (p) { currBy[p.connId] = p; });
    (curr || []).forEach(function (p) {
      var before = prevBy[p.connId];
      if (p.hello && (!before || !before.hello))
        out.push({ event: "entrato", name: p.name || "Giocatore",
                   connId: p.connId });
    });
    (prev || []).forEach(function (p) {
      if (p.hello && !currBy[p.connId])
        out.push({ event: "uscito", name: p.name || "Giocatore",
                   connId: p.connId });
    });
    return out;
  }
  function connectionState(player, now) {
    if (!player) return { id: "assente", label: "Non collegato" };
    if (!player.hello)
      return { id: "attesa", label: "In collegamento (hello in attesa)" };
    var open = !player.conn || player.conn.open !== false;
    if (!open) return { id: "chiuso", label: "Canale chiuso" };
    var age = now - (+player.lastSeen || now);
    if (age > 30000)
      return { id: "instabile",
               label: "Instabile (silenzio da " +
                 Math.round(age / 1000) + " s)" };
    return { id: "collegato", label: "Collegato" };
  }
  /* Firma filtri gruppi: cosa conta come «filtraggio attivo». */
  function groupFiltering(values) {
    return (values || []).some(function (v) {
      return String(v == null ? "" : v).trim() !== "";
    });
  }

  var api = {
    version: "3.0.0-slice-g",
    normalizeCode: normalizeCode, formatCode: formatCode,
    codeValid: codeValid, inviteLink: inviteLink,
    utf8Bytes: utf8Bytes, qrMatrix: qrMatrix, qrSvg: qrSvg,
    qrFormatBits: qrFormatBits, qrFinalCodewords: qrFinalCodewords,
    sanitizePrefs: sanitizePrefs,
    sanitizePlayerPref: sanitizePlayerPref,
    permissionDecision: permissionDecision,
    rosterDiff: rosterDiff, connectionState: connectionState,
    groupFiltering: groupFiltering
  };
  G.__braciere30GApi = api;
  if (typeof module !== "undefined" && module.exports)
    module.exports = api;
  if (typeof document === "undefined") return;
  if (G.__BRACIERE_PLAYER_MODE__) return; /* mai lato giocatore */

  /* ================= parte DOM ================= */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) {
    return Array.prototype.slice.call(
      (root || document).querySelectorAll(sel));
  }
  function toast(msg, isErr) {
    if (typeof G.showGlobalToast === "function")
      G.showGlobalToast(msg, !!isErr);
  }
  function confirmAction(title, msg, btnLabel) {
    if (typeof G.confirmDialog === "function") {
      try { return Promise.resolve(G.confirmDialog(title, msg, btnLabel)); }
      catch (e) { /* sotto */ }
    }
    return Promise.resolve(window.confirm(title + "\n\n" + msg));
  }
  var isInvitePanel = /panel[=\/]invito\b/.test(
    (window.location.hash || "") + " " + (window.location.search || ""));

  var prefs = sanitizePrefs(null);
  try {
    prefs = sanitizePrefs(JSON.parse(
      window.localStorage.getItem(PREF_KEY) || "null"));
  } catch (e) {}
  function savePrefs() {
    try {
      window.localStorage.setItem(PREF_KEY, JSON.stringify(prefs));
    } catch (e) {}
  }
  function prefFor(key) {
    if (!prefs.players[key]) prefs.players[key] = sanitizePlayerPref(null);
    return prefs.players[key];
  }
  function addHistory(event, name, detail) {
    prefs.history.push({ ts: Date.now(), event: event,
                         name: name || "", detail: detail || "" });
    if (prefs.history.length > HISTORY_MAX)
      prefs.history = prefs.history.slice(-HISTORY_MAX);
    savePrefs();
    renderHistory();
  }

  /* ---------- CSS ---------- */
  var css = [
    ".g30-card{border:1px solid var(--line);border-radius:14px;" +
      "background:var(--panel2);padding:14px;margin:12px 0;color:var(--ink)}",
    ".g30-card h3{margin:0 0 8px}",
    ".g30-note{font-size:12.5px;color:var(--muted);line-height:1.45}",
    ".g30-warn{border:1px solid var(--bad);border-radius:10px;" +
      "padding:9px 11px;font-size:13px;line-height:1.45;margin:10px 0}",
    ".g30-qr-wrap{display:flex;gap:16px;flex-wrap:wrap;align-items:center}",
    ".g30-qr-box{background:#fff;border-radius:14px;padding:10px;" +
      "line-height:0;flex:none;box-shadow:0 2px 14px rgba(0,0,0,.25)}",
    ".g30-qr-box .g30-qr-svg{width:min(72vw,320px);height:auto;display:block}",
    ".g30-qr-box.g30-qr-big .g30-qr-svg{width:min(80vmin,560px)}",
    ".g30-qr-side{flex:1 1 260px;min-width:0}",
    ".g30-code-big{font-size:clamp(30px,6vw,52px);font-weight:900;" +
      "letter-spacing:.08em;margin:4px 0;overflow-wrap:anywhere}",
    ".g30-link{font-size:14px;overflow-wrap:anywhere;user-select:all}",
    ".g30-actions{display:flex;gap:7px;flex-wrap:wrap;margin-top:10px}",
    ".g30-actions .btn{min-height:42px}",
    ".g30-status{font-weight:800}",
    ".g30-roster{display:grid;grid-template-columns:" +
      "repeat(auto-fit,minmax(min(320px,100%),1fr));gap:10px;margin-top:10px}",
    ".g30-player{border:1px solid var(--line);border-radius:12px;" +
      "background:var(--panel);padding:11px}",
    ".g30-player h4{margin:0 0 4px;font-size:16px;overflow-wrap:anywhere}",
    ".g30-badges{display:flex;gap:6px;flex-wrap:wrap;margin:5px 0}",
    ".g30-badge{border:1px solid var(--line2);border-radius:999px;" +
      "padding:1px 9px;font-size:12px;font-weight:800;color:var(--muted)}",
    ".g30-badge.g30-ok{color:var(--good);border-color:var(--good)}",
    ".g30-badge.g30-bad{color:var(--bad);border-color:var(--bad)}",
    ".g30-grid2{display:grid;grid-template-columns:" +
      "repeat(auto-fit,minmax(min(150px,100%),1fr));gap:8px;margin:8px 0}",
    ".g30-grid2 label{font-size:12.5px;font-weight:800;color:var(--muted);" +
      "display:flex;flex-direction:column;gap:4px}",
    ".g30-grid2 select{min-height:42px;border:1px solid var(--line);" +
      "border-radius:10px;background:var(--panel2);color:var(--ink);padding:7px}",
    ".g30-toggles{display:flex;gap:6px;flex-wrap:wrap;margin:8px 0}",
    ".g30-toggles .btn[aria-pressed=\"true\"]{background:var(--ember);" +
      "color:var(--ember-ink)}",
    ".g30-history{margin:6px 0 0;padding-left:18px;font-size:13px;" +
      "max-height:220px;overflow:auto}",
    ".g30-history li{margin:3px 0}",
    ".g30-handout-form{display:flex;gap:7px;flex-wrap:wrap;margin-top:8px}",
    ".g30-handout-form input,.g30-handout-form textarea{flex:1 1 200px;" +
      "min-height:42px;border:1px solid var(--line);border-radius:10px;" +
      "background:var(--panel);color:var(--ink);padding:8px}",
    ".g30-handout-row{display:flex;gap:8px;align-items:center;" +
      "flex-wrap:wrap;padding:6px 0;border-top:1px solid var(--line)}",
    ".g30-handout-row .g30-hn{flex:1 1 160px;font-weight:700}",
    "body.g30-invito{margin:0;background:var(--bg);color:var(--ink)}",
    ".g30-invite-root{min-height:100dvh;display:flex;flex-direction:column;" +
      "align-items:center;justify-content:center;gap:14px;padding:22px;" +
      "text-align:center;box-sizing:border-box}",
    ".g30-invite-root h1{margin:0;font-size:clamp(26px,5vw,44px)}",
    ".g30-invite-root .g30-actions{justify-content:center}",
    ".g30-clear-filters{margin-left:2px}",
    "[data-g30-invite=\"partita\"] .g30-qr-box .g30-qr-svg{" +
      "width:min(60vw,240px)}",
    "[data-g30-invite=\"partita\"]{margin-top:10px}",
    "@media print{body>*{display:none!important}" +
      "body>.g30-print-root{display:block!important;color:#000;" +
      "background:#fff;text-align:center;padding:24px}" +
      ".g30-print-root .g30-qr-svg{width:78vmin;height:auto}" +
      ".g30-print-root .g30-actions{display:none!important}}"
  ].join("\n");
  try {
    var styleEl = document.createElement("style");
    styleEl.id = "g30-style";
    styleEl.textContent = css;
    document.head.appendChild(styleEl);
  } catch (e) {}

  /* =================================================================
     1) Fix gruppi Magie/Mostri (modulo v22 esistente)
     ================================================================= */
  var GROUP_KINDS = {
    spells: { list: "#spellList", bar: "spells",
              filters: ["#spellSearch", "#spellLevel", "#spellSchool",
                        "#spellClass", "#spellFlag"],
              render: "v22RenderGroupedSpells", label: "Magie" },
    monsters: { list: "#bestiaryList", bar: "monsters",
                filters: ["#bestiarySearch", "#bestiaryCr",
                          "#bestiaryType"],
                render: "v22RenderGroupedMonsters", label: "Mostri" }
  };
  /* Gruppi chiusi a mano durante un filtro: restano chiusi finché
     il filtro non viene azzerato o non cambia il raggruppamento.
     NON tocca l'apertura ricordata da v22 (braciere-gruppi-v1). */
  var manualClosed = { spells: {}, monsters: {} };
  var groupInitTries = 0;

  function kindFiltering(kind) {
    return groupFiltering(GROUP_KINDS[kind].filters.map(function (sel) {
      var el = $(sel);
      return el ? el.value : "";
    }));
  }
  function groupDetails(kind) {
    var list = $(GROUP_KINDS[kind].list);
    return list ? $$("details[data-v22-group]", list) : [];
  }
  function syncGroupBar(kind) {
    var bars = $$('[data-v22-bar="' + GROUP_KINDS[kind].bar + '"]');
    /* dedupe: una sola barra per tipo (la prima ha i listener v22) */
    bars.slice(1).forEach(function (b) { b.remove(); });
    var bar = bars[0];
    if (!bar) return;
    var filtering = kindFiltering(kind);
    $$("[data-v22-open-all],[data-v22-close-all]", bar).forEach(function (b) {
      /* IL FIX: mai disabilitati. Con filtri attivi aprono/chiudono
         i gruppi dei risultati senza toccare lo stato ricordato. */
      if (b.disabled) b.disabled = false;
      b.title = filtering
        ? "Vale per i gruppi dei risultati; l'apertura ricordata " +
          "senza filtri non cambia"
        : "";
    });
    if (!bar.querySelector(".g30-clear-filters")) {
      var clear = document.createElement("button");
      clear.type = "button";
      clear.className = "btn small g30-clear-filters";
      clear.textContent = "Azzera filtri";
      clear.setAttribute("data-g30-clear", kind);
      var status = bar.querySelector(".v22-groups-status");
      bar.insertBefore(clear, status || null);
    }
    var clearBtn = bar.querySelector(".g30-clear-filters");
    if (clearBtn) clearBtn.disabled = !filtering;
    var details = groupDetails(kind);
    var statusEl = bar.querySelector(".v22-groups-status");
    if (statusEl && details.length) {
      var open = details.filter(function (d) { return d.open; }).length;
      var base = statusEl.textContent.replace(
        /\s*·\s*\d+\/\d+ gruppi aperti.*$/, "");
      var next = base + " · " + open + "/" + details.length +
        " gruppi aperti" +
        (filtering ? " (filtro attivo: chiudi pure, resta chiuso)" : "");
      if (statusEl.textContent !== next) statusEl.textContent = next;
    }
  }
  function ensureGroups() {
    if (isInvitePanel) return;
    var missing = Object.keys(GROUP_KINDS).some(function (kind) {
      return !document.querySelector(
        '[data-v22-bar="' + GROUP_KINDS[kind].bar + '"]');
    });
    if (missing && typeof G.v22InitGroups === "function" &&
        groupInitTries < 60) {
      groupInitTries++;
      try { G.v22InitGroups(); } catch (e) {}
    }
    Object.keys(GROUP_KINDS).forEach(function (kind) {
      try { syncGroupBar(kind); } catch (e) {}
    });
  }
  /* «Apri tutto» vero: oltre il tetto di render i gruppi aperti
     mostrano «Mostra altre»; li riempiamo a blocchi via i pulsanti
     esistenti, senza congelare la pagina. */
  function fillAllGroups(kind, rounds) {
    rounds = rounds || 0;
    if (rounds > 60) return;
    var list = $(GROUP_KINDS[kind].list);
    if (!list) return;
    var more = $$("details[data-v22-group][open] [data-v22-more]", list);
    if (!more.length) { syncGroupBar(kind); return; }
    more.slice(0, 4).forEach(function (b) { b.click(); });
    var next = function () { fillAllGroups(kind, rounds + 1); };
    if (typeof requestAnimationFrame === "function")
      requestAnimationFrame(next);
    else setTimeout(next, 16);
  }
  function applyManualClosed(kind) {
    if (!kindFiltering(kind)) {
      manualClosed[kind] = {};
      return;
    }
    groupDetails(kind).forEach(function (d) {
      var key = d.getAttribute("data-v22-group");
      if (manualClosed[kind][key] && d.open) d.open = false;
      var summary = d.querySelector("summary");
      if (summary)
        summary.setAttribute("aria-expanded", d.open ? "true" : "false");
    });
  }
  function initGroupsFix() {
    if (isInvitePanel) return;
    /* intercetta in capture PRIMA dei listener v22 sulla barra */
    document.addEventListener("click", function (e) {
      var clear = e.target.closest &&
        e.target.closest("[data-g30-clear]");
      if (clear) {
        var kind0 = clear.getAttribute("data-g30-clear");
        manualClosed[kind0] = {};
        GROUP_KINDS[kind0].filters.forEach(function (sel) {
          var el = $(sel);
          if (!el || !el.value) return;
          el.value = "";
          el.dispatchEvent(new Event("input", { bubbles: true }));
          el.dispatchEvent(new Event("change", { bubbles: true }));
        });
        setTimeout(function () { syncGroupBar(kind0); }, 60);
        return;
      }
      var bar = e.target.closest && e.target.closest("[data-v22-bar]");
      if (!bar) return;
      var kind = bar.getAttribute("data-v22-bar") === "spells"
        ? "spells" : "monsters";
      var modeBtn = e.target.closest("[data-v22-mode]");
      if (modeBtn) {
        manualClosed[kind] = {};
        /* v22 gestisce modo/render; noi riallineiamo aria-pressed
           anche quando la sezione Magie è nascosta (la render v22
           salta e la barra restava con la selezione vecchia). */
        setTimeout(function () {
          $$("[data-v22-mode]", bar).forEach(function (b) {
            b.setAttribute("aria-pressed",
              b === modeBtn ? "true" : "false");
          });
          syncGroupBar(kind);
        }, 30);
        return;
      }
      var openAll = e.target.closest("[data-v22-open-all]");
      var closeAll = e.target.closest("[data-v22-close-all]");
      if (!openAll && !closeAll) return;
      if (kindFiltering(kind)) {
        /* v22 li disabilitava: qui valgono sui risultati, senza
           sovrascrivere l'apertura ricordata senza filtri. */
        e.preventDefault();
        e.stopPropagation();
        manualClosed[kind] = {};
        groupDetails(kind).forEach(function (d) {
          if (closeAll)
            manualClosed[kind][d.getAttribute("data-v22-group")] = true;
          d.open = !!openAll; /* toggle -> v22 riempie il corpo */
        });
        if (openAll) setTimeout(function () { fillAllGroups(kind); }, 30);
        setTimeout(function () { syncGroupBar(kind); }, 60);
      } else if (openAll) {
        /* lascia fare a v22 (stato ricordato), poi riempi oltre tetto */
        setTimeout(function () { fillAllGroups(kind); }, 60);
      } else {
        setTimeout(function () { syncGroupBar(kind); }, 60);
      }
    }, true);
    /* toggle singolo durante un filtro: ricordalo per questa
       sessione di filtro, così scrivere ancora non lo riapre. */
    document.addEventListener("toggle", function (e) {
      var d = e.target;
      if (!d || !d.hasAttribute ||
          !d.hasAttribute("data-v22-group")) return;
      var list = d.closest("#spellList, #bestiaryList");
      if (!list) return;
      var kind = list.id === "spellList" ? "spells" : "monsters";
      if (!kindFiltering(kind)) return;
      var key = d.getAttribute("data-v22-group");
      if (d.open) delete manualClosed[kind][key];
      else manualClosed[kind][key] = true;
      setTimeout(function () { syncGroupBar(kind); }, 0);
    }, true);
    /* ricerca/filtri: dopo la render v22 riapplica i chiusi a mano */
    ["input", "change"].forEach(function (type) {
      document.addEventListener(type, function (e) {
        Object.keys(GROUP_KINDS).forEach(function (kind) {
          if (GROUP_KINDS[kind].filters.some(function (sel) {
            return e.target && e.target.id === sel.slice(1);
          })) {
            setTimeout(function () {
              applyManualClosed(kind);
              syncGroupBar(kind);
            }, 80);
          }
        });
      }, true);
    });
    /* render piatte interne (preferito/palette) o ri-render v22:
       se resta contenuto senza gruppi, richiama la render raggruppata */
    Object.keys(GROUP_KINDS).forEach(function (kind) {
      var list = $(GROUP_KINDS[kind].list);
      if (!list || typeof MutationObserver === "undefined") return;
      var scheduled = false;
      new MutationObserver(function () {
        if (scheduled) return;
        scheduled = true;
        setTimeout(function () {
          scheduled = false;
          if (list.children.length &&
              !list.querySelector("[data-v22-groups]") &&
              typeof G[GROUP_KINDS[kind].render] === "function") {
            try { G[GROUP_KINDS[kind].render](); } catch (e) {}
          }
          applyManualClosed(kind);
          syncGroupBar(kind);
        }, 120);
      }).observe(list, { childList: true });
    });
    ensureGroups();
  }

  /* =================================================================
     Stato sessione (lettura): dmSession qui, oppure stato locale
     pubblicato dalla finestra proprietaria (braciere-sessione-stato-v1)
     ================================================================= */
  /* 4.2: finestra staccata Sessione/Invito.
     Il battito localStorage può essere strozzato dal browser quando la
     finestra del DM è in background (timer rallentati a ~1 minuto): per
     non dire più «Sessione forse chiusa» si aggiunge un ping/pong via
     BroadcastChannel (i messaggi arrivano subito anche in background) e
     la soglia di sicurezza locale sale a 3 minuti. */
  var STATUS_STALE_MS = 180000;
  var STATUS_LIVE_MS = 15000;
  var lastChannelStatus = null;
  var lastStatusRequestAt = 0;
  function sessionInfo() {
    var dm = G.dmSession;
    if (dm && (dm.active || dm.starting)) {
      var players = dm.players ? Object.keys(dm.players)
        .map(function (k) { return dm.players[k]; })
        .filter(function (p) { return p && p.hello; }) : [];
      return { state: dm.active ? "attiva" : "avvio",
               code: normalizeCode(dm.code || ""),
               count: players.length, here: true, remote: false };
    }
    if (lastChannelStatus &&
        Date.now() - lastChannelStatus.ts < STATUS_LIVE_MS &&
        (lastChannelStatus.state === "attiva" ||
         lastChannelStatus.state === "avvio"))
      return { state: lastChannelStatus.state,
               code: normalizeCode(lastChannelStatus.code || ""),
               count: lastChannelStatus.count || 0,
               here: false, remote: true, live: true };
    try {
      var st = JSON.parse(window.localStorage.getItem(
        SESSION_STATUS_KEY) || "null");
      if (st && st.active && Date.now() - (+st.ts || 0) < STATUS_STALE_MS)
        return { state: "attiva", code: normalizeCode(st.code || ""),
                 count: +st.count || 0, here: false, remote: true };
      if (st && st.active)
        return { state: "incerta", code: normalizeCode(st.code || ""),
                 count: +st.count || 0, here: false, remote: true,
                 stale: true };
    } catch (e) {}
    return { state: "chiusa", code: "", count: 0,
             here: false, remote: false };
  }
  function requestSessionStatus(force) {
    if (!inviteChannel) return;
    var dm = G.dmSession;
    if (dm && (dm.active || dm.starting)) return; /* è qui il proprietario */
    var now = Date.now();
    if (!force && now - lastStatusRequestAt < 2000) return;
    lastStatusRequestAt = now;
    try { inviteChannel.postMessage({ type: "g30-stato-richiesta" }); }
    catch (e) {}
  }
  function copyText(text, okMsg) {
    function done() { toast(okMsg || "Copiato."); }
    function fail() {
      toast("Copia automatica non riuscita: copia a mano: " + text, true);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, fail);
      return;
    }
    try {
      var ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.focus(); ta.select();
      var ok = document.execCommand("copy");
      ta.remove();
      if (ok) done(); else fail();
    } catch (e) { fail(); }
  }

  /* =================================================================
     2) QR invito + finestra #panel=invito
     ================================================================= */
  var inviteChannel = null;
  try {
    if (typeof BroadcastChannel !== "undefined")
      inviteChannel = new BroadcastChannel("braciere-slice-g-invito");
  } catch (e) {}
  var lastBroadcastSig = "";
  function broadcastInvite() {
    if (!inviteChannel || isInvitePanel) return;
    var info = sessionInfo();
    var sig = info.state + ":" + info.code + ":" + info.count +
      ":" + inviteRelayEndpoint();
    if (sig === lastBroadcastSig) return;
    lastBroadcastSig = sig;
    try {
      inviteChannel.postMessage({ type: "g30-invito", state: info.state,
        code: info.code, count: info.count,
        relay: inviteRelayEndpoint(), ts: Date.now() });
    } catch (e) {}
  }
  var inviteFromChannel = null;
  if (inviteChannel) {
    inviteChannel.addEventListener("message", function (e) {
      var d = e.data || {};
      if (d.type === "g30-invito" && isInvitePanel) {
        inviteFromChannel = { state: d.state, code: normalizeCode(d.code),
                              count: +d.count || 0,
                              relay: typeof d.relay === "string" ? d.relay : "",
                              ts: +d.ts || Date.now() };
        renderInviteSlots(true);
      } else if (d.type === "g30-rigenera" && !isInvitePanel) {
        var btn = $("#sessionRegenBtn");
        if (btn && sessionInfo().here) {
          toast("Rigenerazione codice richiesta dalla finestra invito: " +
                "conferma qui.");
          btn.click(); /* conferma esistente, in questa finestra */
        }
      } else if (d.type === "g30-invito-richiesta" && !isInvitePanel) {
        lastBroadcastSig = "";
        broadcastInvite();
      } else if (d.type === "g30-stato-richiesta") {
        /* risponde solo la finestra che ospita davvero la sessione */
        var dm2 = G.dmSession;
        if (dm2 && (dm2.active || dm2.starting) && inviteChannel) {
          var pl = dm2.players ? Object.keys(dm2.players)
            .map(function (k) { return dm2.players[k]; })
            .filter(function (p) { return p && p.hello; }) : [];
          try {
            inviteChannel.postMessage({
              type: "g30-stato",
              state: dm2.active ? "attiva" : "avvio",
              code: normalizeCode(dm2.code || ""),
              count: pl.length, ts: Date.now()
            });
          } catch (e) {}
        }
      } else if (d.type === "g30-stato") {
        lastChannelStatus = {
          state: d.state === "avvio" ? "avvio" : "attiva",
          code: normalizeCode(d.code || ""),
          count: +d.count || 0,
          ts: +d.ts || Date.now()
        };
        if (isInvitePanel)
          inviteFromChannel = { state: lastChannelStatus.state,
            code: lastChannelStatus.code,
            count: lastChannelStatus.count, ts: lastChannelStatus.ts };
        try { renderInviteSlots(true); } catch (e1) {}
        try { renderPartita(true); } catch (e2) {}
      }
    });
  }

  function inviteCardHTML(big, inPanel) {
    return '<div class="g30-qr-wrap">' +
      '<div class="g30-qr-box' + (big ? " g30-qr-big" : "") +
        '" data-g30-qr></div>' +
      '<div class="g30-qr-side">' +
        '<div class="g30-status" data-g30-invite-status role="status"></div>' +
        '<div class="g30-code-big" data-g30-invite-code></div>' +
        '<div class="g30-link" data-g30-invite-link></div>' +
        '<p class="g30-note">I giocatori inquadrano il QR col telefono ' +
          '(o aprono il link): Braciere si apre già col codice inserito, ' +
          'scelgono nome e personaggio e sono dentro.</p>' +
        '<div class="g30-actions">' +
          '<button type="button" class="btn primary" data-g30-act="copy-link">Copia link invito</button>' +
          '<button type="button" class="btn" data-g30-act="copy-code">Copia codice</button>' +
          '<button type="button" class="btn" data-g30-act="share">Condividi…</button>' +
          '<button type="button" class="btn" data-g30-act="print">Stampa QR</button>' +
          '<button type="button" class="btn" data-g30-act="download">Scarica SVG</button>' +
          (inPanel
            ? '<button type="button" class="btn" data-g30-act="regen-request">Rigenera codice…</button>'
            : '<button type="button" class="btn" data-g30-act="detach">Stacca finestra invito</button>' +
              '<button type="button" class="btn" data-g30-act="regen">Rigenera codice</button>' +
              '<button type="button" class="btn primary" data-g30-act="start" hidden>Avvia sessione giocatori</button>') +
        '</div>' +
        '<div class="g30-warn"><b>Attenzione:</b> chi ha questo link o ' +
          'codice può entrare come giocatore finché la sessione è ' +
          'aperta. Mandalo solo al gruppo, non pubblicarlo. Se è ' +
          'trapelato, <b>rigenera il codice</b>: quello vecchio smette ' +
          'subito di funzionare (i collegati dovranno rientrare). ' +
          'Il QR contiene solo il link col codice (e l\'indirizzo ' +
          'pubblico del relay, se impostato: nessuna chiave): nessun ' +
          'dato della campagna, nessuna nota del DM.</div>' +
      '</div></div>';
  }
  var lastInviteSig = "";
  function renderInviteSlots(force) {
    var info = sessionInfo();
    if (isInvitePanel && inviteFromChannel &&
        Date.now() - inviteFromChannel.ts < 15000 &&
        inviteFromChannel.code) {
      info = { state: inviteFromChannel.state,
               code: inviteFromChannel.code,
               count: inviteFromChannel.count,
               relay: inviteFromChannel.relay,
               here: false, remote: true };
    }
    var sig = info.state + ":" + info.code + ":" + info.count +
      ":" + (info.here ? "qui" : "altrove") + ":" +
      (info.relay || inviteRelayEndpoint());
    if (!force && sig === lastInviteSig) return;
    var prevCode = lastInviteSig.split(":")[1] || "";
    lastInviteSig = sig;
    var link = info.code ? inviteLink(info.code, info.relay) : "";
    $$("[data-g30-invite]").forEach(function (slot) {
      var qrBox = slot.querySelector("[data-g30-qr]");
      var status = slot.querySelector("[data-g30-invite-status]");
      var codeEl = slot.querySelector("[data-g30-invite-code]");
      var linkEl = slot.querySelector("[data-g30-invite-link]");
      if (qrBox) {
        qrBox.innerHTML = link
          ? (qrSvg(link, "QR invito sessione Braciere: " + link) ||
             '<div style="padding:28px 18px;color:#333;max-width:320px;' +
             'line-height:1.45;text-align:center">Link troppo lungo ' +
             'per un QR: copia il link invito qui sotto e mandalo ' +
             'al gruppo.</div>')
          : '<div style="padding:28px 18px;color:#333;max-width:320px;' +
            'line-height:1.45;text-align:center">Nessuna sessione ' +
            'attiva: avvia la sessione giocatori e qui compare il QR ' +
            'da far inquadrare.</div>';
      }
      if (status) {
        status.textContent =
          info.state === "attiva"
            ? "Sessione attiva · " + info.count +
              (info.count === 1 ? " giocatore collegato"
                                : " giocatori collegati") +
              (info.remote && !isInvitePanel
                ? " (gestita da un'altra finestra)" : "")
            : info.state === "avvio" ? "Sessione in avvio…"
            : info.state === "incerta"
              ? "Sessione forse chiusa (la finestra del DM non " +
                "risponde): il codice potrebbe non funzionare più."
              : "Sessione non attiva.";
      }
      if (codeEl) codeEl.textContent = info.code ? formatCode(info.code) : "";
      if (linkEl) linkEl.textContent = link;
      $$("[data-g30-act]", slot).forEach(function (b) {
        var act = b.getAttribute("data-g30-act");
        if (act === "start") b.hidden = info.state !== "chiusa";
        else if (act === "regen") b.disabled = !info.here ||
          info.state === "chiusa";
        else if (act !== "detach")
          b.disabled = !link;
      });
    });
    if (prevCode && info.code && prevCode !== info.code && !isInvitePanel)
      toast("Nuovo codice sessione: QR e link invito aggiornati.");
    broadcastInvite();
  }
  function printInvite() {
    var info = sessionInfo();
    if (isInvitePanel && inviteFromChannel && inviteFromChannel.code)
      info = { code: inviteFromChannel.code, count: inviteFromChannel.count,
               relay: inviteFromChannel.relay,
               state: inviteFromChannel.state };
    if (!info.code) { toast("Nessuna sessione attiva da stampare.", true); return; }
    var link = inviteLink(info.code, info.relay);
    var root = document.createElement("div");
    root.className = "g30-print-root";
    root.innerHTML = "<h1>Entra nella partita di Braciere</h1>" +
      '<div class="g30-qr-box g30-qr-big" style="display:inline-block">' +
      qrSvg(link, "QR invito sessione Braciere") + "</div>" +
      '<div class="g30-code-big">' + esc(formatCode(info.code)) + "</div>" +
      '<div class="g30-link">' + esc(link) + "</div>" +
      "<p>Inquadra il QR col telefono, scegli nome e personaggio. " +
      "Il codice vale solo finché il DM tiene aperta la sessione.</p>";
    document.body.appendChild(root);
    function cleanup() { root.remove(); }
    window.addEventListener("afterprint", cleanup, { once: true });
    setTimeout(cleanup, 60000);
    window.print();
  }
  function inviteAction(act) {
    var info = sessionInfo();
    if (isInvitePanel && inviteFromChannel && inviteFromChannel.code)
      info = { code: inviteFromChannel.code, count: inviteFromChannel.count,
               relay: inviteFromChannel.relay,
               state: inviteFromChannel.state, here: false };
    var link = info.code ? inviteLink(info.code, info.relay) : "";
    if (act === "copy-link" && link)
      copyText(link, "Link invito copiato: mandalo al gruppo.");
    else if (act === "copy-code" && info.code)
      copyText(formatCode(info.code), "Codice sessione copiato.");
    else if (act === "share" && link) {
      if (navigator.share) {
        navigator.share({ title: "Entra nella partita di Braciere",
          text: "Entra nella nostra partita: codice " +
            formatCode(info.code),
          url: link }).catch(function () {});
      } else copyText(link, "Condivisione non disponibile: link copiato.");
    } else if (act === "print") printInvite();
    else if (act === "download" && link) {
      try {
        var svg = qrSvg(link).replace("<svg ",
          '<svg width="1024" height="1024" ');
        var blob = new Blob([svg], { type: "image/svg+xml" });
        var a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = "braciere-invito-" + formatCode(info.code) + ".svg";
        document.body.appendChild(a);
        a.click();
        setTimeout(function () {
          URL.revokeObjectURL(a.href); a.remove();
        }, 500);
      } catch (e) { toast("Download SVG non riuscito.", true); }
    } else if (act === "detach") {
      if (typeof window.__braciereDetach === "function") {
        window.__braciereDetach("invito"); return;
      }
      var url = window.location.href.split("#")[0] + "#panel=invito";
      var win = null;
      try {
        win = window.open(url, "braciere-panel-invito",
                          "width=760,height=940");
      } catch (e) {}
      if (win && win.focus) try { win.focus(); } catch (e) {}
      if (!win)
        toast("Finestra invito bloccata dal browser: consenti le " +
              "popup per Braciere.", true);
    } else if (act === "regen") {
      var btn = $("#sessionRegenBtn");
      if (btn) btn.click(); /* conferma + rigenerazione esistenti */
    } else if (act === "regen-request") {
      if (inviteChannel) {
        inviteChannel.postMessage({ type: "g30-rigenera" });
        toast("Richiesta inviata: il DM conferma nella finestra " +
              "principale, poi qui compare il nuovo QR.");
      }
    } else if (act === "start") {
      var start = $("#sessionStartBtn");
      if (start) start.click();
      else toast("Pulsante di avvio sessione non trovato.", true);
    }
  }
  function initInviteCard() {
    if (isInvitePanel) return;
    var card = $("#sessionCard");
    if (card && !card.querySelector("[data-g30-invite]")) {
      var slot = document.createElement("div");
      slot.className = "g30-card";
      slot.setAttribute("data-g30-invite", "sessione");
      slot.innerHTML = "<h3>Invito con QR (grande)</h3>" +
        inviteCardHTML(false, false);
      var anchor = card.querySelector(".session-flex") ||
        card.querySelector("#sessionOn");
      if (anchor && anchor.parentNode === card)
        card.insertBefore(slot, anchor);
      else card.appendChild(slot);
    }
    renderInviteSlots(true);
  }
  function hideInviteSiblings() {
    /* nascondi e rendi inerte il resto dell'app in questa finestra:
       è la schermata da mostrare/condividere ai giocatori. Chiamata
       anche dal poll: altre slice possono aggiungere UI dopo. */
    var root = document.querySelector(".g30-invite-root");
    if (!root) return;
    Array.prototype.slice.call(document.body.children).forEach(function (el) {
      if (el === root || el.classList.contains("g30-print-root")) return;
      if (el.style.display !== "none") {
        el.setAttribute("aria-hidden", "true");
        try { el.inert = true; } catch (e) {}
        el.style.display = "none";
      }
    });
  }
  function initInvitePanel() {
    if (!isInvitePanel) return;
    document.title = "Braciere — Invito partita";
    document.body.classList.add("g30-invito");
    var root = document.createElement("main");
    root.className = "g30-invite-root";
    root.setAttribute("data-g30-invite", "pannello");
    root.innerHTML = "<h1>Entra nella partita</h1>" +
      inviteCardHTML(true, true) +
      '<p class="g30-note">Finestra invito: mostra solo QR, codice e ' +
      'quanti sono collegati. Si aggiorna da sola se il DM rigenera ' +
      'il codice. Gestione giocatori e note restano nella finestra ' +
      'principale del DM.</p>';
    document.body.appendChild(root);
    hideInviteSiblings();
    if (inviteChannel) {
      try {
        inviteChannel.postMessage({ type: "g30-invito-richiesta" });
      } catch (e) {}
      requestSessionStatus(true);
    }
    renderInviteSlots(true);
  }
  document.addEventListener("click", function (e) {
    if (e.button != null && e.button !== 0) return;
    var b = e.target.closest && e.target.closest("[data-g30-act]");
    if (b && !b.disabled) inviteAction(b.getAttribute("data-g30-act"));
  });

  /* =================================================================
     3) Scheda Partita — gestione giocatori
     ================================================================= */
  var prevRoster = null;
  var suppressLeave = {}; /* connId espulsi/bannati da noi */
  var lastRosterSig = "";
  var lastHandoutSig = "";

  function roster() {
    var dm = G.dmSession;
    if (dm && dm.players && typeof dm.players === "object") {
      return Object.keys(dm.players).map(function (k) {
        var p = dm.players[k] || {};
        return { connId: p.connId || k, clientId: p.clientId || "",
                 name: p.name || "", hello: !!p.hello,
                 charId: p.charId || "", locked: !!p.locked,
                 role: p.__aRole || "", since: +p.since || 0,
                 lastSeen: +p.lastSeen || 0, conn: p.conn || null,
                 pending: !!(p.charPickPending && !p.charId),
                 voice: !!p.__aVoice,
                 voiceMuted: !!(p.__aVoice && p.__aVoice.muted !== false),
                 raw: p, source: "dm" };
      }).sort(function (a, b) { return a.since - b.since; });
    }
    /* fallback: dmSession non accessibile -> leggi la lista esistente */
    return $$("#sessionPlayers > li").map(function (li) {
      var sel = li.querySelector("select[data-assign]");
      var lock = li.querySelector("[data-lock]");
      var who = li.querySelector(".who");
      return { connId: sel ? sel.getAttribute("data-assign") : "",
               clientId: "", hello: true,
               name: who ? who.textContent.replace(/\s+dal\s+.*$/, "").trim()
                         : "Giocatore",
               charId: sel ? sel.value : "",
               locked: !!(lock && lock.getAttribute("aria-pressed") === "true"),
               role: "", since: 0, lastSeen: Date.now(), conn: null,
               pending: /vuole un personaggio/.test(li.textContent),
               voice: false, voiceMuted: true, raw: null, source: "dom" };
    }).filter(function (p) { return p.connId; });
  }
  function characters() {
    if (G.state && Array.isArray(G.state.characters))
      return G.state.characters.map(function (c) {
        return { id: c.id, name: c.name || "Personaggio" };
      });
    var sel = $("#sessionPlayers select[data-assign]");
    if (sel) return $$("option", sel).filter(function (o) { return o.value; })
      .map(function (o) { return { id: o.value, name: o.textContent }; });
    return [];
  }
  function playerKey(p) { return p.clientId || p.connId; }
  function roleOf(p) {
    var pref = prefs.players[playerKey(p)];
    if (pref && pref.role) return pref.role;
    return p.role === "spettatore" ? "spettatore" : "giocatore";
  }
  function fmtTime(ts) {
    if (!ts) return "";
    try {
      return new Date(ts).toLocaleTimeString("it-IT",
        { hour: "2-digit", minute: "2-digit" });
    } catch (e) { return ""; }
  }
  function fmtDateTime(ts) {
    if (!ts) return "";
    try {
      return new Date(ts).toLocaleString("it-IT",
        { day: "2-digit", month: "2-digit",
          hour: "2-digit", minute: "2-digit" });
    } catch (e) { return ""; }
  }

  function partitaHTML() {
    return '<h3 class="section-title" style="margin-top:0">Partita — ' +
      'gestione giocatori</h3>' +
      '<div class="g30-status" data-g30-partita-status role="status"></div>' +
      '<div class="g30-actions">' +
        '<button type="button" class="btn primary" data-g30-act="start">Avvia sessione</button>' +
        '<button type="button" class="btn" data-g30-act="copy-link">Copia link invito</button>' +
        '<button type="button" class="btn" data-g30-act="detach">Stacca finestra invito (QR grande)</button>' +
        '<button type="button" class="btn" data-g30-act="regen">Rigenera codice</button>' +
        '<button type="button" class="btn danger" data-g30-pact="stop">Chiudi sessione</button>' +
      '</div>' +
      '<div data-g30-invite="partita">' + inviteCardHTML(false, false) +
      '</div>' +
      '<div data-g30-roster></div>' +
      '<div data-g30-bans></div>' +
      '<h4 style="margin:16px 0 4px">Handout rapido</h4>' +
      '<p class="g30-note">Crea un documento e mostralo subito a ' +
        '<b>tutti</b> i collegati, usando i controlli «Documenti per ' +
        'i giocatori» esistenti qui sotto. Un handout per singolo ' +
        'giocatore non è supportato dallo snapshot attuale: per un ' +
        'segreto a uno solo usa il sussurro in chat.</p>' +
      '<div class="g30-handout-form">' +
        '<input type="text" data-g30-ho-title maxlength="100" ' +
          'placeholder="Titolo (es. Lettera del sindaco)" ' +
          'aria-label="Titolo handout rapido">' +
        '<textarea data-g30-ho-text maxlength="4000" rows="2" ' +
          'placeholder="Testo da mostrare ai giocatori…" ' +
          'aria-label="Testo handout rapido"></textarea>' +
        '<button type="button" class="btn primary" data-g30-pact="handout-send">Crea e mostra a tutti</button>' +
      '</div>' +
      '<div data-g30-handouts></div>' +
      '<h4 style="margin:16px 0 4px">Cronologia ingressi (locale)</h4>' +
      '<ul class="g30-history" data-g30-history></ul>' +
      '<div class="g30-actions">' +
        '<button type="button" class="btn small" data-g30-pact="history-clear">Svuota cronologia</button>' +
      '</div>' +
      '<div class="g30-warn"><b>Limiti veri, senza finzioni:</b> ' +
        'assegnazione personaggio e blocco pedina sono quelli veri ' +
        'dell\'app (delegati ai controlli esistenti). Chat/vocale/' +
        'muto/ban sono regole <b>locali di questo dispositivo</b>, ' +
        'applicate ai messaggi in arrivo: chat disattivata = messaggi ' +
        'scartati qui; vocale disattivata = il client viene fatto ' +
        'uscire dalla stanza; muto forzato = non può smutarsi nel ' +
        'roster, ma non spegne il suo microfono né l\'audio già in ' +
        'corso tra telefoni (per il silenzio vero: vocale off o ' +
        'espelli). Il ban riconosce il <b>dispositivo</b> (id locale ' +
        'del browser): cancellando i dati del sito o cambiando ' +
        'telefono si aggira; la difesa vera resta rigenerare il ' +
        'codice. «Assistente» è solo un\'etichetta locale: nessun ' +
        'potere DM viene delegato. «Spettatore» blocca pedina/tiri/' +
        'scheda solo con la slice A attiva.</div>';
  }
  function initPartita() {
    if (isInvitePanel) return;
    var tab = $("#tab-sessione");
    if (!tab || tab.querySelector("[data-g30-partita]")) return;
    var card = document.createElement("div");
    card.className = "section-card";
    card.setAttribute("data-g30-partita", "1");
    card.setAttribute("aria-label", "Partita: gestione giocatori");
    card.innerHTML = partitaHTML();
    tab.insertBefore(card, tab.firstChild);
    card.addEventListener("click", partitaClick);
    card.addEventListener("change", partitaChange);
    renderPartita(true);
    renderInviteSlots(true);
    renderHistory();
  }
  function renderHistory() {
    var ul = $("[data-g30-history]");
    if (!ul) return;
    var items = prefs.history.slice(-30).reverse();
    ul.innerHTML = items.length ? items.map(function (h) {
      return "<li><b>" + esc(fmtDateTime(h.ts)) + "</b> · " +
        esc(h.name || "—") + " · " + esc(h.event) +
        (h.detail ? ' <span class="g30-note">' + esc(h.detail) +
          "</span>" : "") + "</li>";
    }).join("") : '<li class="g30-note">Nessun ingresso registrato ' +
      'su questo dispositivo.</li>';
  }
  function renderPartita(force) {
    var card = $("[data-g30-partita]");
    if (!card) return;
    var info = sessionInfo();
    var list = roster();
    /* cronologia ingressi/uscite dal diff del roster */
    if (prevRoster) {
      rosterDiff(prevRoster, list).forEach(function (ev) {
        if (ev.event === "uscito" && suppressLeave[ev.connId]) {
          delete suppressLeave[ev.connId];
          return;
        }
        addHistory(ev.event, ev.name, "");
      });
    }
    prevRoster = list.map(function (p) {
      return { connId: p.connId, name: p.name, hello: p.hello };
    });
    var active = document.activeElement;
    var editing = active && card.contains(active) &&
      /SELECT|INPUT|TEXTAREA/.test(active.tagName);
    var sig = JSON.stringify([info.state, info.code, info.count,
      list.map(function (p) {
        var pref = prefs.players[playerKey(p)] || {};
        return [p.connId, p.name, p.hello, p.charId, p.locked,
                roleOf(p), p.pending, p.voice, p.voiceMuted,
                pref.chatOff, pref.voiceOff, pref.muteForce,
                connectionState(p, Date.now()).id];
      }),
      Object.keys(prefs.bans).sort(),
      characters().map(function (c) { return c.id + ":" + c.name; })]);
    if (!force && (sig === lastRosterSig || editing)) {
      renderHandoutsQuick();
      return;
    }
    lastRosterSig = sig;
    $$("[data-g30-act]", card).forEach(function (b) {
      if (b.closest("[data-g30-invite]")) return; /* gestiti dal QR */
      var act = b.getAttribute("data-g30-act");
      if (act === "start") b.disabled = info.state !== "chiusa";
      else if (act === "regen")
        b.disabled = !info.here || info.state === "chiusa";
      else if (act === "copy-link") b.disabled = !info.code;
    });
    var stopBtn = card.querySelector('[data-g30-pact="stop"]');
    if (stopBtn) stopBtn.disabled = !info.here ||
      info.state === "chiusa";
    var status = card.querySelector("[data-g30-partita-status]");
    if (status) {
      status.textContent =
        info.state === "attiva"
          ? "Sessione attiva" + (info.code
              ? " · codice " + formatCode(info.code) : "") +
            " · " + list.filter(function (p) { return p.hello; }).length +
            " collegati" +
            (info.remote ? " · gestita da un'altra finestra: " +
              "l'elenco qui può non aggiornarsi, gestiscila da lì" : "")
          : info.state === "avvio" ? "Sessione in avvio…"
          : info.state === "incerta"
            ? "Sessione forse chiusa (finestra del DM non risponde)."
            : "Sessione non attiva: avviala per far entrare il gruppo " +
              "col QR o col codice.";
    }
    var chars = characters();
    var rosterEl = card.querySelector("[data-g30-roster]");
    if (rosterEl) {
      var dmCard = '<article class="g30-player"><h4>Tu · DM</h4>' +
        '<div class="g30-badges"><span class="g30-badge g30-ok">' +
        (info.state === "attiva" ? "Sessione aperta" : "Sessione chiusa") +
        '</span><span class="g30-badge">ruolo: DM</span></div>' +
        '<p class="g30-note">Tieni aperta questa finestra finché ' +
        'giocate: se la chiudi, la sessione finisce per tutti.</p></article>';
      var cards = list.map(function (p) {
        var pref = sanitizePlayerPref(prefs.players[playerKey(p)]);
        var role = roleOf(p);
        var conn = connectionState(p, Date.now());
        var charOpts = '<option value="">Nessun personaggio</option>' +
          chars.map(function (c) {
            return '<option value="' + esc(c.id) + '"' +
              (p.charId === c.id ? " selected" : "") + ">" +
              esc(c.name) + "</option>";
          }).join("");
        function toggle(act, pressed, label, title) {
          return '<button type="button" class="btn small" data-g30-pact="' +
            act + '" data-conn="' + esc(p.connId) +
            '" aria-pressed="' + (pressed ? "true" : "false") +
            '" title="' + esc(title) + '">' + label + "</button>";
        }
        return '<article class="g30-player">' +
          "<h4>" + esc(p.name || "(in collegamento…)") + "</h4>" +
          '<div class="g30-badges">' +
            '<span class="g30-badge' +
              (conn.id === "collegato" ? " g30-ok"
               : conn.id === "instabile" || conn.id === "chiuso"
                 ? " g30-bad" : "") + '">' + esc(conn.label) + "</span>" +
            '<span class="g30-badge">ruolo: ' + esc(role) + "</span>" +
            (p.since ? '<span class="g30-badge">dalle ' +
              esc(fmtTime(p.since)) + "</span>" : "") +
            (p.pending ? '<span class="g30-badge">vuole un ' +
              "personaggio: vedi richieste in Archivio › Sessione</span>"
              : "") +
            (p.voice ? '<span class="g30-badge">vocale: ' +
              (p.voiceMuted ? "muto" : "microfono aperto") + "</span>"
              : '<span class="g30-badge">vocale: fuori</span>') +
          "</div>" +
          '<div class="g30-grid2">' +
            '<label>Ruolo<select data-g30-role data-conn="' +
              esc(p.connId) + '" aria-label="Ruolo di ' +
              esc(p.name || "giocatore") + '">' +
              ROLES.map(function (r) {
                return '<option value="' + r + '"' +
                  (role === r ? " selected" : "") + ">" +
                  (r === "giocatore" ? "Giocatore"
                   : r === "spettatore" ? "Spettatore (sola vista)"
                   : "Assistente (etichetta locale)") + "</option>";
              }).join("") + "</select></label>" +
            '<label>Personaggio<select data-g30-assign data-conn="' +
              esc(p.connId) + '"' +
              (role === "spettatore" ? " disabled" : "") +
              ' aria-label="Personaggio di ' +
              esc(p.name || "giocatore") + '">' + charOpts +
              "</select></label>" +
          "</div>" +
          '<div class="g30-toggles" role="group" aria-label="Permessi">' +
            toggle("perm-pedina", !p.locked, "Pedina",
              "Può muovere la sua pedina (blocco vero dell'app)") +
            toggle("perm-chat", !pref.chatOff, "Chat",
              "Può scrivere in chat (messaggi scartati qui se off)") +
            toggle("perm-vocale", !pref.voiceOff, "Vocale",
              "Può stare nella stanza vocale") +
            toggle("perm-muto", pref.muteForce, "Muto forzato",
              "Non può smutarsi nel roster (vedi limiti sotto)") +
          "</div>" +
          '<div class="g30-actions">' +
            '<button type="button" class="btn small" data-g30-pact="espelli" data-conn="' +
              esc(p.connId) + '">Espelli (può rientrare)</button>' +
            '<button type="button" class="btn small danger" data-g30-pact="banna" data-conn="' +
              esc(p.connId) + '">Banna dispositivo</button>' +
          "</div></article>";
      }).join("");
      rosterEl.innerHTML = '<div class="g30-roster">' + dmCard + cards +
        "</div>" + (list.length ? "" :
          '<p class="g30-note" style="margin-top:8px">Nessun ' +
          "giocatore collegato: mostra il QR o manda il link invito.</p>");
    }
    var bansEl = card.querySelector("[data-g30-bans]");
    if (bansEl) {
      var banIds = Object.keys(prefs.bans);
      bansEl.innerHTML = banIds.length
        ? '<h4 style="margin:16px 0 4px">Dispositivi bannati (locali)</h4>' +
          banIds.map(function (id) {
            var b = prefs.bans[id];
            return '<div class="g30-handout-row"><span class="g30-hn">' +
              esc(b.name) + '</span><span class="g30-note">dal ' +
              esc(fmtDateTime(b.ts)) + "</span>" +
              '<button type="button" class="btn small" ' +
              'data-g30-pact="sblocca" data-client="' + esc(id) +
              '">Sblocca</button></div>';
          }).join("")
        : "";
    }
    renderHandoutsQuick();
  }
  function renderHandoutsQuick() {
    var box = $("[data-g30-handouts]");
    if (!box) return;
    var rows = (G.state && Array.isArray(G.state.handouts))
      ? G.state.handouts : null;
    if (!rows) {
      /* fallback DOM: bottoni esistenti */
      rows = $$("#handoutList [data-handout-share]").map(function (b) {
        var item = b.closest(".handout-item");
        return { id: b.getAttribute("data-handout-share"),
                 title: item ? item.textContent.replace(
                   /(Mostra|Nascondi) ai giocatori|Elimina|·.*$/g, "").trim()
                   : "Documento",
                 shared: b.getAttribute("aria-pressed") === "true" };
      });
    }
    var sig = JSON.stringify(rows.map(function (h) {
      return [h.id, h.title, !!h.shared];
    }));
    if (sig === lastHandoutSig) return;
    lastHandoutSig = sig;
    box.innerHTML = rows.length ? rows.map(function (h) {
      return '<div class="g30-handout-row"><span class="g30-hn">' +
        esc(h.title || "Documento") + '</span>' +
        '<span class="g30-badge' + (h.shared ? " g30-ok" : "") + '">' +
        (h.shared ? "visibile ai giocatori" : "solo DM") + "</span>" +
        '<button type="button" class="btn small" data-g30-pact="handout-toggle" data-id="' +
        esc(h.id) + '">' + (h.shared ? "Nascondi" : "Mostra a tutti") +
        "</button></div>";
    }).join("") : '<p class="g30-note">Nessun documento ancora.</p>';
  }
  function findPlayer(connId) {
    return roster().filter(function (p) {
      return p.connId === connId;
    })[0] || null;
  }
  function sendToPlayer(p, msg) {
    if (!p || !p.raw || typeof G.sessionSend !== "function") return false;
    try {
      msg.v = (typeof G.SESSION_PROTO !== "undefined")
        ? G.SESSION_PROTO : 1;
      G.sessionSend(p.raw, msg);
      return true;
    } catch (e) { return false; }
  }
  function applyPrefToPlayer(p) {
    if (!p || !p.raw) return;
    var pref = sanitizePlayerPref(prefs.players[playerKey(p)]);
    p.raw.__gChatOff = pref.chatOff;
    p.raw.__gVoiceOff = pref.voiceOff;
    p.raw.__gMuteForce = pref.muteForce;
    if (pref.muteForce && p.raw.__aVoice) p.raw.__aVoice.muted = true;
    if (pref.voiceOff && p.raw.__aVoice) {
      p.raw.__aVoice = null;
      sendToPlayer(p, { t: "voice-roster", enabled: false,
                        you: p.connId, peers: [] });
    }
  }
  function partitaClick(e) {
    var b = e.target.closest && e.target.closest("[data-g30-pact]");
    if (!b) return;
    var act = b.getAttribute("data-g30-pact");
    var connId = b.getAttribute("data-conn") || "";
    var p = connId ? findPlayer(connId) : null;
    if (act === "stop") {
      var stop = $("#sessionStopBtn");
      if (stop) stop.click(); /* conferma esistente */
      return;
    }
    if (act === "history-clear") {
      prefs.history = [];
      savePrefs(); renderHistory();
      return;
    }
    if (act === "sblocca") {
      var clientId = b.getAttribute("data-client") || "";
      var ban = prefs.bans[clientId];
      delete prefs.bans[clientId];
      if (G.dmSession && G.dmSession.blocked)
        delete G.dmSession.blocked[clientId];
      savePrefs();
      addHistory("sbloccato", ban ? ban.name : "Giocatore", "");
      toast("Dispositivo sbloccato: può rientrare col codice.");
      renderPartita(true);
      return;
    }
    if (act === "handout-toggle") {
      var id = b.getAttribute("data-id");
      var existing = document.querySelector(
        '#handoutList [data-handout-share="' +
        String(id).replace(/"/g, "") + '"]');
      if (existing) existing.click(); /* controllo esistente */
      else toast("Documento non trovato nella lista esistente.", true);
      setTimeout(function () { lastHandoutSig = ""; renderPartita(true); }, 80);
      return;
    }
    if (act === "handout-send") {
      var card = $("[data-g30-partita]");
      var titleEl = card && card.querySelector("[data-g30-ho-title]");
      var textEl = card && card.querySelector("[data-g30-ho-text]");
      var title = titleEl ? titleEl.value.trim() : "";
      var text = textEl ? textEl.value.trim() : "";
      if (!title && !text) {
        toast("Dai un titolo o un testo all'handout.", true);
        return;
      }
      var exTitle = $("#handoutTitle"), exText = $("#handoutText"),
          exAdd = $("#handoutAddBtn");
      if (!exTitle || !exText || !exAdd) {
        toast("Controlli documenti esistenti non trovati.", true);
        return;
      }
      var before = (G.state && Array.isArray(G.state.handouts))
        ? G.state.handouts.length : -1;
      var draftTitle = exTitle.value, draftText = exText.value;
      exTitle.value = title;
      exText.value = text;
      exAdd.click(); /* crea (solo DM) con la logica esistente */
      /* non distruggere una bozza già scritta nei campi esistenti */
      if (draftTitle || draftText) {
        exTitle.value = draftTitle;
        exText.value = draftText;
      }
      if (titleEl) titleEl.value = "";
      if (textEl) textEl.value = "";
      setTimeout(function () {
        var rows = (G.state && Array.isArray(G.state.handouts))
          ? G.state.handouts : [];
        var created = rows.length > before ? rows[rows.length - 1] : null;
        if (created && !created.shared) {
          var shareBtn = document.querySelector(
            '#handoutList [data-handout-share="' +
            String(created.id).replace(/"/g, "") + '"]');
          if (shareBtn) shareBtn.click(); /* mostra a tutti */
        }
        lastHandoutSig = "";
        renderPartita(true);
      }, 80);
      return;
    }
    if (!p) return;
    var key = playerKey(p);
    var pref = prefFor(key);
    if (act === "perm-pedina") {
      var lockBtn = document.querySelector(
        '#sessionPlayers [data-lock="' +
        String(connId).replace(/"/g, "") + '"]');
      if (lockBtn) lockBtn.click(); /* blocco vero esistente */
      else if (p.raw) {
        p.raw.locked = !p.raw.locked;
        if (typeof G.renderDmSession === "function") G.renderDmSession();
        if (typeof G.publishPlayerSnapshot === "function")
          G.publishPlayerSnapshot(true);
        toast(p.raw.locked ? "Pedina bloccata." : "Pedina sbloccata.");
      }
      setTimeout(function () { renderPartita(true); }, 80);
    } else if (act === "perm-chat") {
      pref.chatOff = !pref.chatOff;
      savePrefs(); applyPrefToPlayer(p);
      sendToPlayer(p, { t: "chat", scope: "sussurro",
        id: "g30-" + Date.now(), from: "DM", role: "dm",
        ts: Date.now(),
        text: pref.chatOff
          ? "Il DM ha disattivato la tua chat per ora."
          : "Il DM ha riattivato la tua chat." });
      toast(pref.chatOff ? "Chat disattivata per " + p.name + "."
                         : "Chat riattivata per " + p.name + ".");
      renderPartita(true);
    } else if (act === "perm-vocale") {
      pref.voiceOff = !pref.voiceOff;
      savePrefs(); applyPrefToPlayer(p);
      toast(pref.voiceOff
        ? "Vocale disattivata per " + p.name + ": fatto uscire dalla stanza."
        : "Vocale riattivata per " + p.name +
          ": potrebbe doverla riattivare dal suo telefono.");
      renderPartita(true);
    } else if (act === "perm-muto") {
      pref.muteForce = !pref.muteForce;
      savePrefs(); applyPrefToPlayer(p);
      toast(pref.muteForce
        ? "Muto forzato per " + p.name + " (roster; vedi limiti)."
        : "Muto forzato tolto per " + p.name + ".");
      renderPartita(true);
    } else if (act === "espelli") {
      confirmAction("Espellere " + (p.name || "il giocatore") + "?",
        "Verrà scollegato subito, ma potrà rientrare col codice. " +
        "Per impedirgli di rientrare usa «Banna dispositivo».",
        "Espelli").then(function (ok) {
        if (!ok) return;
        if (!p.raw) {
          toast("Senza dmSession l'espulsione morbida non è " +
                "possibile: usa la lista in Archivio › Sessione.", true);
          return;
        }
        suppressLeave[connId] = true;
        addHistory("espulso", p.name, "può rientrare");
        if (p.raw) {
          sendToPlayer(p, { t: "kicked" });
          setTimeout(function () {
            try { p.raw.conn.close(); } catch (e) {}
          }, 300);
          if (typeof G.sessionDropPlayer === "function")
            G.sessionDropPlayer(connId, true);
        }
        renderPartita(true);
      });
    } else if (act === "banna") {
      confirmAction("Bannare il dispositivo di " +
          (p.name || "questo giocatore") + "?",
        "Verrà espulso e questo dispositivo non potrà rientrare " +
        "(ban locale, anche nelle prossime sessioni, finché non lo " +
        "sblocchi qui sotto). Cancellando i dati del sito può " +
        "aggirarlo: se serve, rigenera anche il codice.",
        "Banna").then(function (ok) {
        if (!ok) return;
        suppressLeave[connId] = true;
        if (p.clientId) {
          prefs.bans[p.clientId] = { name: p.name || "Giocatore",
                                     ts: Date.now() };
          savePrefs();
        }
        addHistory("bannato", p.name, "dispositivo bloccato in locale");
        var kickBtn = document.querySelector(
          '#sessionPlayers [data-kick="' +
          String(connId).replace(/"/g, "") + '"]');
        if (kickBtn) kickBtn.click(); /* espulsione+blocco esistenti */
        else if (typeof G.kickPlayer === "function") G.kickPlayer(connId);
        else if (p.raw) {
          if (p.clientId && G.dmSession)
            G.dmSession.blocked[p.clientId] = true;
          sendToPlayer(p, { t: "kicked" });
          setTimeout(function () {
            try { p.raw.conn.close(); } catch (e) {}
          }, 300);
          if (typeof G.sessionDropPlayer === "function")
            G.sessionDropPlayer(connId, true);
        }
        renderPartita(true);
      });
    }
  }
  function partitaChange(e) {
    var roleSel = e.target.closest && e.target.closest("[data-g30-role]");
    var assignSel = e.target.closest &&
      e.target.closest("[data-g30-assign]");
    if (roleSel) {
      var p = findPlayer(roleSel.getAttribute("data-conn"));
      if (!p) return;
      var role = roleSel.value;
      var pref = prefFor(playerKey(p));
      pref.role = role;
      savePrefs();
      if (p.raw) {
        p.raw.__aRole = role === "spettatore" ? "spettatore" : "giocatore";
        if (typeof G.renderDmSession === "function") G.renderDmSession();
        if (G.dmSession) G.dmSession.lastFp = null;
        if (typeof G.publishPlayerSnapshot === "function")
          G.publishPlayerSnapshot(true);
      }
      addHistory("ruolo", p.name, role);
      toast(role === "spettatore"
        ? p.name + " è spettatore: sola vista (con slice A attiva)."
        : role === "assistente"
          ? p.name + " segnato come assistente (etichetta locale, " +
            "nessun potere DM)."
          : p.name + " è giocatore.");
      renderPartita(true);
      return;
    }
    if (assignSel) {
      var connId = assignSel.getAttribute("data-conn");
      var existing = document.querySelector(
        '#sessionPlayers select[data-assign="' +
        String(connId).replace(/"/g, "") + '"]');
      if (existing) {
        existing.value = assignSel.value;
        existing.dispatchEvent(new Event("change", { bubbles: true }));
      } else {
        toast("Controllo di assegnazione esistente non trovato: " +
              "assegna da Archivio › Sessione.", true);
      }
      setTimeout(function () { renderPartita(true); }, 80);
    }
  }

  /* ---------- enforcement locale sui messaggi in arrivo ----------
     Wrapper più esterno su sessionHandlePlayerData: se un'altra
     slice lo ricopre dopo, il poll lo ri-aggancia sopra. */
  var ourInbound = null;
  function installInboundWrapper() {
    if (isInvitePanel || ourInbound) return;
    var current = G.sessionHandlePlayerData;
    if (typeof current !== "function" || current === ourInbound) return;
    var orig = current;
    ourInbound = function (player, data) {
      try {
        if (player && data && data.t === "hello") {
          var cid = typeof data.clientId === "string"
            ? data.clientId.slice(0, 64) : "";
          if (cid && prefs.bans[cid] && G.dmSession)
            G.dmSession.blocked[cid] = true; /* l'originale rifiuta */
        }
        if (player && data && player.hello) {
          var key = player.clientId || player.connId;
          var decision = permissionDecision(prefs.players[key], data);
          if (decision.action === "drop") {
            if (decision.reason === "chat-off" &&
                typeof G.sessionSend === "function")
              G.sessionSend(player, {
                v: (typeof G.SESSION_PROTO !== "undefined")
                  ? G.SESSION_PROTO : 1,
                t: "chat-ack", ok: false,
                msg: "Il DM ha disattivato la tua chat per ora." });
            if (decision.reason === "voice-off" &&
                typeof G.sessionSend === "function")
              G.sessionSend(player, {
                v: (typeof G.SESSION_PROTO !== "undefined")
                  ? G.SESSION_PROTO : 1,
                t: "voice-roster", enabled: false,
                you: player.connId, peers: [] });
            return; /* scartato qui, non arriva alla slice A */
          }
          if (decision.action === "mute") data.muted = true;
        }
      } catch (e) {}
      var wasHello = player && player.hello;
      var result = orig(player, data);
      try {
        if (player && data && data.t === "hello" && player.hello &&
            !wasHello) {
          var p2 = findPlayer(player.connId);
          if (p2) {
            applyPrefToPlayer(p2);
            var pref = prefs.players[playerKey(p2)];
            if (pref && pref.role === "spettatore") {
              player.__aRole = "spettatore";
              if (G.dmSession) G.dmSession.lastFp = null;
              if (typeof G.publishPlayerSnapshot === "function")
                G.publishPlayerSnapshot(true);
            }
          }
          renderPartita(true);
        }
      } catch (e) {}
      return result;
    };
    ourInbound.__g30Wrapped = true;
    G.sessionHandlePlayerData = ourInbound;
  }
  function applyBansToSession() {
    if (G.dmSession && G.dmSession.blocked) {
      Object.keys(prefs.bans).forEach(function (id) {
        G.dmSession.blocked[id] = true;
      });
    }
  }

  /* ================= avvio / poll ================= */
  function boot() {
    try { initInvitePanel(); } catch (e) {}
    try { initGroupsFix(); } catch (e) {}
    try { initInviteCard(); } catch (e) {}
    try { initPartita(); } catch (e) {}
    try { installInboundWrapper(); applyBansToSession(); } catch (e) {}
    renderInviteSlots(true);
    setInterval(function () {
      try { if (isInvitePanel) hideInviteSiblings(); } catch (e) {}
      try { ensureGroups(); } catch (e) {}
      try { initInviteCard(); initPartita(); } catch (e) {}
      try { installInboundWrapper(); applyBansToSession(); } catch (e) {}
      try { requestSessionStatus(false); } catch (e) {}
      try { renderInviteSlots(false); } catch (e) {}
      try { renderPartita(false); } catch (e) {}
    }, 1000);
    try { requestSessionStatus(true); } catch (e) {}
    window.addEventListener("storage", function (e) {
      if (e.key === SESSION_STATUS_KEY) {
        renderInviteSlots(true); renderPartita(true);
      }
      if (e.key === PREF_KEY) {
        try {
          prefs = sanitizePrefs(JSON.parse(e.newValue || "null"));
          renderHistory();
          renderPartita(true);
        } catch (err) {}
      }
    });
  }
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();

