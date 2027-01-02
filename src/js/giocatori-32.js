
/* =====================================================================
   Braciere 3.2 — giocatori rifatti (solo lato giocatore).
   Riusa il protocollo e i render esistenti; sostituisce l'esperienza:
   entra semplice, attesa chiara, schede basse Mappa/Scheda/Dadi/Chat,
   permessi del DM sempre visibili (negati finché il DM non concede),
   dadi in mano, chat/sussurri, riconnessione con riprova.
   Difesa in profondità: lo snapshot in arrivo viene ri-sanificato per
   elenco esplicito di campi prima di essere mostrato: segreti, note,
   spilli, schede altrui e HP esatti dei mostri non entrano mai qui,
   anche se un DM vecchio o guasto li mandasse.
   ===================================================================== */
(function(){
"use strict";
var G = window;
if(G.__braciere32Giocatori) return;

/* ---------- funzioni pure (testabili) ---------- */
var CODE_RE = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{10}$/;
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
function formatCode(code){
  code = String(code || "");
  return code.length > 5 ? code.slice(0,5) + "-" + code.slice(5) : code;
}
function permissionsOf(snap){
  var p = (snap && ((snap.you && snap.you.permissions) ||
                    snap.permissions)) || {};
  return { move: p.move === true, dice: p.dice === true,
           target: p.target === true };
}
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
function phaseOf(statusText, welcomed, connecting){
  if(welcomed) return 4;
  var m = /Fase\s*(\d)\s*\/\s*4/i.exec(String(statusText || ""));
  if(m) return Math.max(1, Math.min(4, +m[1]));
  return connecting ? 1 : 0;
}
function num(v, d){ v = +v; return isFinite(v) ? v : (d || 0); }
function str(v, n){ return String(v == null ? "" : v).slice(0, n || 200); }
function dataImg(v){
  return (typeof v === "string" &&
    /^data:image\/(png|jpe?g|gif|webp);base64,/i.test(v)) ? v : "";
}
function cleanPoints(points){
  if(!Array.isArray(points)) return [];
  return points.slice(0, 400).map(function(p){
    return [num(p && p[0]), num(p && p[1])];
  });
}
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
var api = { parseInvite:parseInvite, formatCode:formatCode,
  permissionsOf:permissionsOf, formulaFromPrep:formulaFromPrep,
  phaseOf:phaseOf, sanitizeSnapshot:sanitizeSnapshot };
G.__braciere32Giocatori = api;
if(typeof module !== "undefined" && module.exports) module.exports = api;
if(typeof document === "undefined") return;

/* ---------- attivo solo in modalità giocatori collegati / APK ---------- */
var joinMode = G.__BRACIERE_JOIN_CODE__ !== null &&
               G.__BRACIERE_JOIN_CODE__ !== undefined;
var apk = document.documentElement.dataset.appGiocatori === "1";
if(!joinMode && !apk) return;
document.documentElement.classList.add("b32-join");
document.title = "Braciere — giocatori";

function $(s, r){ return (r || document).querySelector(s); }
function el(tag, cls, text){
  var n = document.createElement(tag);
  if(cls) n.className = cls;
  if(text != null) n.textContent = text;
  return n;
}
function snap(){ return (G.joinState && G.joinState.lastSnap) || null; }
function welcomed(){ return !!(G.joinState && G.joinState.welcomed); }

/* ---------- schermata entra ---------- */
var joinCard = $(".join-card");
var stepsEl = null, retryJoinBtn = null;
function setSteps(phase, failed){
  if(!stepsEl) return;
  Array.prototype.forEach.call(stepsEl.children, function(li, i){
    li.className = phase > i + 1 || (phase === 4 && !failed) ? "done"
      : phase === i + 1 ? "on" : "";
    if(failed && phase === i + 1) li.className = "on";
  });
}
function applyInvite(text, source){
  var code = parseInvite(text);
  var input = $("#joinCodeInput");
  if(!code){
    if(typeof G.joinStatus === "function")
      G.joinStatus("Non trovo un codice valido in ciò che hai incollato: " +
        "serve il link del DM oppure il codice di 10 lettere/numeri " +
        "(es. ABCDE-FGHJK).", "err");
    if(input) input.focus();
    return false;
  }
  if(input){
    input.value = formatCode(code);
    input.dispatchEvent(new Event("input", { bubbles:true }));
  }
  if(typeof G.joinStatus === "function")
    G.joinStatus("Codice riconosciuto" + (source ? " " + source : "") +
      ": controlla il nome e tocca «Entra nella sessione».", "ok");
  var name = $("#joinNameInput");
  if(name && !name.value.trim()) name.focus();
  return true;
}
function stopQr(){
  var box = $("#b32Qr");
  if(!box) return;
  var video = $("video", box);
  if(video && video.srcObject){
    video.srcObject.getTracks().forEach(function(t){ t.stop(); });
    video.srcObject = null;
  }
  box.hidden = true;
}
function startQr(){
  var box = $("#b32Qr");
  if(!box) return;
  box.hidden = false;
  var video = $("video", box), note = $("p", box);
  note.textContent = "Inquadra il QR del DM…";
  navigator.mediaDevices.getUserMedia({
    video:{ facingMode:"environment" }, audio:false
  }).then(function(stream){
    video.srcObject = stream;
    return video.play();
  }).then(function(){
    var detector = new G.BarcodeDetector({ formats:["qr_code"] });
    var tick = function(){
      if(box.hidden) return;
      detector.detect(video).then(function(codes){
        if(codes && codes.length && codes[0].rawValue){
          stopQr();
          applyInvite(codes[0].rawValue, "dal QR");
          return;
        }
        setTimeout(tick, 350);
      }).catch(function(){ setTimeout(tick, 600); });
    };
    tick();
  }).catch(function(){
    note.textContent = "Fotocamera non disponibile o permesso negato: " +
      "incolla il link oppure scrivi il codice a mano.";
  });
}
function retryNow(){
  var js = G.joinState;
  if(!js || js.welcomed) return;
  if(js.screen && !$("#playerWindow").hidden){
    clearTimeout(js.reconnectTimer);
    clearInterval(js.pingTimer);
    js.stopped = false;
    js.connecting = false;
    js.welcomed = false;
    joinPill("Nuovo tentativo di collegamento…", "");
    joinConnect();
    return;
  }
  if(typeof G.joinStop === "function")
    G.joinStop("Nuovo tentativo in corso…", false);
  setTimeout(function(){
    var btn = $("#joinBtn");
    if(btn && !btn.disabled) btn.click();
  }, 60);
}
if(joinCard && !joinCard.dataset.b32){
  joinCard.dataset.b32 = "1";
  var title = $("h2", joinCard);
  if(title) title.textContent = "Entra nella partita";
  var intro = $("p", joinCard);
  if(intro) intro.textContent =
    "Nome e codice del DM: vedrai solo ciò che il DM mostra ai " +
    "giocatori. Movimento, bersaglio e dadi li abilita il DM.";
  var codeInput = $("#joinCodeInput");
  if(codeInput){
    codeInput.setAttribute("inputmode", "text");
    codeInput.addEventListener("paste", function(e){
      var text = e.clipboardData && e.clipboardData.getData("text");
      if(text && parseInvite(text)){
        e.preventDefault();
        applyInvite(text, "dal link incollato");
      }
    });
  }
  var tools = el("div", "b32-join-tools");
  var pasteBtn = el("button", "", "Incolla link o codice");
  pasteBtn.type = "button";
  pasteBtn.addEventListener("click", function(){
    if(navigator.clipboard && navigator.clipboard.readText){
      navigator.clipboard.readText().then(function(text){
        if(!applyInvite(text, "dagli appunti") && codeInput)
          codeInput.focus();
      }).catch(function(){
        if(typeof G.joinStatus === "function")
          G.joinStatus("Non posso leggere gli appunti: tocca il campo " +
            "codice e incolla lì il link del DM.", "err");
        if(codeInput) codeInput.focus();
      });
    }else{
      if(typeof G.joinStatus === "function")
        G.joinStatus("Tocca il campo codice e incolla lì il link del DM.",
          "err");
      if(codeInput) codeInput.focus();
    }
  });
  tools.appendChild(pasteBtn);
  if("BarcodeDetector" in G && navigator.mediaDevices &&
     navigator.mediaDevices.getUserMedia){
    var qrBtn = el("button", "", "Scansiona QR del DM");
    qrBtn.type = "button";
    qrBtn.addEventListener("click", startQr);
    tools.appendChild(qrBtn);
    var qrBox = el("div", "b32-qr");
    qrBox.id = "b32Qr"; qrBox.hidden = true;
    qrBox.setAttribute("role", "dialog");
    qrBox.setAttribute("aria-label", "Scansione QR del DM");
    var video = document.createElement("video");
    video.setAttribute("playsinline", "");
    video.muted = true;
    var qrNote = el("p", "", "Inquadra il QR del DM…");
    var qrClose = el("button", "", "Annulla scansione");
    qrClose.type = "button";
    qrClose.addEventListener("click", stopQr);
    qrBox.append(video, qrNote, qrClose);
    document.body.appendChild(qrBox);
  }
  var joinBtn = $("#joinBtn");
  if(joinBtn) joinCard.insertBefore(tools, joinBtn);
  stepsEl = el("ol", "b32-steps");
  stepsEl.setAttribute("aria-label", "Fasi del collegamento");
  ["Servizio di incontro", "Cerco il DM", "Canale aperto",
   "Benvenuto del DM"].forEach(function(t){
    stepsEl.appendChild(el("li", "", t));
  });
  var status = $("#joinStatus");
  if(status) joinCard.insertBefore(stepsEl, status);
  retryJoinBtn = el("button", "b32-retry", "Riprova adesso");
  retryJoinBtn.type = "button";
  retryJoinBtn.hidden = true;
  retryJoinBtn.addEventListener("click", retryNow);
  if(status) status.parentNode.insertBefore(retryJoinBtn,
    status.nextSibling);
}

/* stato collegamento -> passi + riprova visibile quando serve */
var origJoinStatus = G.joinStatus;
if(typeof origJoinStatus === "function" && !origJoinStatus.__b32){
  var wrappedStatus = function(msg, kind){
    origJoinStatus(msg, kind);
    var failed = kind === "err";
    setSteps(phaseOf(msg, welcomed(),
      !!(G.joinState && G.joinState.connecting)), failed);
    if(retryJoinBtn)
      retryJoinBtn.hidden = !(failed || /Riprovo tra/i.test(msg || ""));
  };
  wrappedStatus.__b32 = true;
  G.joinStatus = wrappedStatus;
}

/* snapshot: ri-sanitizza prima di qualunque render */
var origApply = G.joinApplySnapshot;
if(typeof origApply === "function" && !origApply.__b32){
  var wrappedApply = function(msg){
    if(msg && msg.snap){
      var clean = sanitizeSnapshot(msg.snap);
      if(!clean) return;
      msg = { v:msg.v, t:msg.t, seq:msg.seq, snap:clean };
    }
    origApply(msg);
    syncShell();
  };
  wrappedApply.__b32 = true;
  G.joinApplySnapshot = wrappedApply;
}
var origShow = G.joinShowScreen;
if(typeof origShow === "function" && !origShow.__b32){
  var wrappedShow = function(){ origShow(); syncShell(); };
  wrappedShow.__b32 = true;
  G.joinShowScreen = wrappedShow;
}

/* ---------- guscio a schede ---------- */
var TABS = [["mappa","Mappa"],["scheda","Scheda"],["dadi","Dadi"],
            ["chat","Chat"]];
var activeTab = "mappa";
var panes = {}, tabBtns = {}, banner = null, bannerMsg = null,
    bannerBtn = null, permsEl = null, chatBadge = null;
var prep = {}, mod = 0, diceMsg = null, formulaEl = null, holdBtn = null,
    dieBtns = {}, nameInput = null, customInput = null, lockedEl = null;

function buildDice(pane){
  var scroll = el("div", "b32-pane-scroll");
  lockedEl = el("div", "b32-locked",
    "Dadi disattivati dal DM. Quando li abilita (Partita › Permessi) " +
    "potrai prepararli e lanciarli da qui.");
  scroll.appendChild(lockedEl);
  var grid = el("div", "b32-dice-grid");
  [20,12,10,8,6,4].forEach(function(s){
    var b = el("button", "b32-die");
    b.type = "button";
    b.innerHTML = "d" + s + '<span class="n">tocca per aggiungere</span>';
    b.setAttribute("aria-label", "Aggiungi un dado da " + s);
    b.addEventListener("click", function(){
      var total = Object.keys(prep).reduce(function(a,k){
        return a + prep[k]; }, 0);
      if(total >= 20){ diceSay("Massimo 20 dadi per tiro.", true); return; }
      prep[s] = (prep[s] || 0) + 1;
      paintDice();
    });
    dieBtns[s] = b;
    grid.appendChild(b);
  });
  scroll.appendChild(grid);
  var row = el("div", "b32-dice-row");
  var minus = el("button", "", "− modificatore");
  var plus = el("button", "", "+ modificatore");
  var clear = el("button", "", "Svuota mano");
  minus.type = plus.type = clear.type = "button";
  minus.addEventListener("click", function(){ mod--; paintDice(); });
  plus.addEventListener("click", function(){ mod++; paintDice(); });
  clear.addEventListener("click", function(){
    prep = {}; mod = 0; if(customInput) customInput.value = "";
    paintDice();
  });
  row.append(minus, plus, clear);
  scroll.appendChild(row);
  var row2 = el("div", "b32-dice-row");
  nameInput = document.createElement("input");
  nameInput.type = "text"; nameInput.maxLength = 80;
  nameInput.placeholder = "Nome del tiro (es. Attacco)";
  nameInput.setAttribute("aria-label", "Nome del tiro");
  customInput = document.createElement("input");
  customInput.type = "text"; customInput.maxLength = 40;
  customInput.placeholder = "Oppure formula: 2d6+3";
  customInput.setAttribute("aria-label", "Formula libera del tiro");
  customInput.addEventListener("input", paintDice);
  row2.append(nameInput, customInput);
  scroll.appendChild(row2);
  formulaEl = el("div", "b32-formula", "Mano vuota");
  scroll.appendChild(formulaEl);
  holdBtn = el("button", "b32-hold");
  holdBtn.type = "button";
  holdBtn.innerHTML = "Tieni premuto e agita" +
    "<small>rilascia per lanciare · il risultato lo estrae il DM</small>";
  scroll.appendChild(holdBtn);
  var launch = el("button", "b32-retry", "Lancia senza agitare");
  launch.type = "button";
  launch.addEventListener("click", function(){ launchDice(); });
  scroll.appendChild(launch);
  diceMsg = el("p", "b32-dice-msg", "");
  diceMsg.setAttribute("role", "status");
  scroll.appendChild(diceMsg);
  pane.appendChild(scroll);

  var hold = null;
  holdBtn.addEventListener("pointerdown", function(e){
    if(holdBtn.disabled) return;
    e.preventDefault();
    try{ holdBtn.setPointerCapture(e.pointerId); }catch(err){}
    hold = { at:Date.now(), x:e.clientX, y:e.clientY, energy:0 };
    holdBtn.classList.add("shaking");
    if(G.DeviceMotionEvent &&
       typeof G.DeviceMotionEvent.requestPermission === "function")
      G.DeviceMotionEvent.requestPermission().catch(function(){});
    if(navigator.vibrate) navigator.vibrate(15);
  });
  holdBtn.addEventListener("pointermove", function(e){
    if(!hold) return;
    hold.energy += Math.abs(e.clientX - hold.x) +
                   Math.abs(e.clientY - hold.y);
    hold.x = e.clientX; hold.y = e.clientY;
  });
  var endHold = function(){
    if(!hold) return;
    var held = Date.now() - hold.at;
    hold = null;
    holdBtn.classList.remove("shaking");
    if(held < 300){
      diceSay("Tieni premuto, agita il dito (o il telefono) e " +
        "rilascia per lanciare.", false);
      return;
    }
    launchDice();
  };
  holdBtn.addEventListener("pointerup", endHold);
  holdBtn.addEventListener("pointercancel", function(){
    hold = null; holdBtn.classList.remove("shaking");
  });
  G.addEventListener("devicemotion", function(e){
    if(!hold || !e.accelerationIncludingGravity) return;
    var a = e.accelerationIncludingGravity;
    hold.energy += Math.abs(a.x || 0) + Math.abs(a.y || 0);
  });
  paintDice();
}
function currentFormula(){
  var custom = customInput && customInput.value.trim();
  return custom || formulaFromPrep(prep, mod);
}
function paintDice(){
  var perm = permissionsOf(snap());
  var f = currentFormula();
  if(lockedEl) lockedEl.hidden = perm.dice;
  Object.keys(dieBtns).forEach(function(s){
    var n = prep[s] || 0;
    dieBtns[s].disabled = !perm.dice;
    dieBtns[s].classList.toggle("has", n > 0);
    dieBtns[s].querySelector(".n").textContent = n
      ? n + " in mano" : "tocca per aggiungere";
  });
  if(formulaEl) formulaEl.textContent = f
    ? "In mano: " + f : "Mano vuota: tocca un dado";
  if(holdBtn) holdBtn.disabled = !perm.dice || !f;
}
function diceSay(msg, isErr){
  if(!diceMsg) return;
  diceMsg.textContent = msg || "";
  diceMsg.className = "b32-dice-msg" + (msg ? (isErr ? " err" : " ok") : "");
}
function launchDice(){
  var perm = permissionsOf(snap());
  if(!perm.dice){
    diceSay("Dadi disattivati dal DM: chiedigli di abilitarli in " +
      "Partita › Permessi.", true);
    return;
  }
  if(!welcomed()){
    diceSay("Non sei collegato al DM: il tiro non è stato inviato. " +
      "Aspetta la riconnessione o tocca «Riprova adesso».", true);
    return;
  }
  var f = currentFormula();
  if(!f){ diceSay("Prepara almeno un dado.", true); return; }
  if(typeof G.joinSendRoll === "function")
    G.joinSendRoll(f, nameInput ? nameInput.value : "");
  diceSay("Tiro inviato al DM: " + f + "…", false);
  prep = {}; mod = 0;
  if(customInput) customInput.value = "";
  paintDice();
}

function setTab(tab){
  activeTab = tab;
  TABS.forEach(function(t){
    if(panes[t[0]]) panes[t[0]].classList.toggle("on", t[0] === tab);
    if(tabBtns[t[0]]){
      tabBtns[t[0]].setAttribute("aria-selected",
        t[0] === tab ? "true" : "false");
      tabBtns[t[0]].tabIndex = t[0] === tab ? 0 : -1;
    }
  });
  var fab = $(".b30-fab");
  if(fab){
    var open = fab.getAttribute("aria-expanded") === "true";
    if(tab === "chat" && !open) fab.click();
    if(tab !== "chat" && open) fab.click();
  }
  if(chatBadge && tab === "chat") chatBadge.hidden = true;
  if(tab === "mappa" && G.joinState && G.joinState.screen &&
     typeof G.drawPlayerMap === "function"){
    var screen = G.joinState.screen;
    if(!screen.view.userMoved) screen.view.fitted = false;
    setTimeout(function(){ G.drawPlayerMap(screen); }, 30);
  }
}

function transformShell(){
  var root = $("#playerWindow");
  if(!root || root.dataset.b32) return;
  var body = $(".player-body", root);
  var mapEl = $(".player-map", root);
  var side = $(".player-side", root);
  if(!body || !mapEl || !side) return;
  root.dataset.b32 = "1";
  var fitBtn = $("[data-player-fit]", root);
  if(fitBtn){
    fitBtn.setAttribute("aria-label", "Adatta mappa allo schermo");
    fitBtn.textContent = "Centra";
  }

  banner = el("div", "b32-banner");
  bannerMsg = el("span", "msg", "");
  permsEl = el("span", "b32-perms");
  bannerBtn = el("button", "", "Riprova adesso");
  bannerBtn.type = "button"; bannerBtn.hidden = true;
  bannerBtn.addEventListener("click", retryNow);
  banner.append(bannerMsg, permsEl, bannerBtn);
  root.insertBefore(banner, body);

  TABS.forEach(function(t){
    var pane = el("section", "b32-pane");
    pane.id = "b32Pane-" + t[0];
    pane.setAttribute("aria-label", t[1]);
    pane.setAttribute("role", "tabpanel");
    panes[t[0]] = pane;
    body.appendChild(pane);
  });

  /* Mappa: mappa + strumenti/bersaglio + iniziativa */
  panes.mappa.appendChild(mapEl);
  var mapTools = el("div", "b32-maptools");
  mapTools.id = "b32MapTools";
  var targetBox = el("div", "b32-target");
  var targetSel = document.createElement("select");
  targetSel.id = "b32TargetSel";
  targetSel.setAttribute("aria-label", "Bersaglio attacco");
  var targetBtn = el("button", "btn", "Indica bersaglio");
  targetBtn.type = "button"; targetBtn.id = "b32TargetBtn";
  targetBtn.addEventListener("click", function(){
    var js = G.joinState;
    if(!targetSel.value || !js || !js.conn || !js.welcomed) return;
    try{
      js.conn.send({ v:G.SESSION_PROTO || 1, t:"target",
                     targetId:targetSel.value });
    }catch(e){}
  });
  targetBox.append(targetSel, targetBtn);
  mapTools.appendChild(targetBox);
  var targetNote = el("p", "b32-target-note", "");
  targetNote.id = "b32TargetNote";
  mapTools.appendChild(targetNote);
  panes.mappa.appendChild(mapTools);
  var initBar = el("div", "b32-initbar");
  var initList = $(".player-init", side);
  var initHead = initList && initList.previousElementSibling;
  if(initHead && initHead.tagName === "H3") initBar.appendChild(initHead);
  if(initList) initBar.appendChild(initList);
  panes.mappa.appendChild(initBar);

  /* Dadi: mano nuova + ultimi tiri; vecchia barra resta nascosta
     (i permessi la disabilitano ancora, nessuna doppia UI) */
  buildDice(panes.dadi);
  var rolls = $(".player-rolls", side);
  var rollsHead = rolls && rolls.previousElementSibling;
  var diceScroll = $(".b32-pane-scroll", panes.dadi);
  if(rollsHead && rollsHead.tagName === "H3")
    diceScroll.appendChild(rollsHead);
  if(rolls) diceScroll.appendChild(rolls);
  [".player-rollbar", ".player-roll-names", ".player-roll-note"]
    .forEach(function(sel){
      var n = $(sel, side);
      if(n){ n.hidden = true; diceScroll.appendChild(n); }
    });
  var diceHead = Array.prototype.filter.call(
    side.querySelectorAll("h3"), function(h){
      return /tuoi dadi/i.test(h.textContent); })[0];
  if(diceHead) diceHead.remove();

  /* Scheda: ciò che resta nella side (scheda, documenti, minacce) */
  panes.scheda.appendChild(side);

  var tabbar = el("nav", "b32-tabbar");
  tabbar.setAttribute("aria-label", "Sezioni giocatore");
  tabbar.setAttribute("role", "tablist");
  var tabIcons = { mappa:"⌖", scheda:"♙", dadi:"⚄", chat:"☰" };
  TABS.forEach(function(t){
    var b = el("button", "");
    b.type = "button";
    b.id = "b32Tab-" + t[0];
    b.setAttribute("role", "tab");
    b.setAttribute("aria-controls", "b32Pane-" + t[0]);
    b.setAttribute("aria-label", t[1]);
    b.appendChild(el("span", "b32-tab-icon", tabIcons[t[0]]));
    b.appendChild(el("span", "b32-tab-label", t[1]));
    b.setAttribute("aria-selected", t[0] === activeTab ? "true" : "false");
    b.tabIndex = t[0] === activeTab ? 0 : -1;
    b.addEventListener("click", function(){ setTab(t[0]); });
    if(t[0] === "chat"){
      chatBadge = el("span", "bdg", "");
      chatBadge.hidden = true;
      b.appendChild(chatBadge);
    }
    tabBtns[t[0]] = b;
    tabbar.appendChild(b);
  });
  tabbar.addEventListener("keydown", function(e){
    var index = TABS.map(function(t){ return t[0]; }).indexOf(activeTab);
    if(e.key === "ArrowRight") index = (index + 1) % TABS.length;
    else if(e.key === "ArrowLeft") index = (index - 1 + TABS.length) % TABS.length;
    else if(e.key === "Home") index = 0;
    else if(e.key === "End") index = TABS.length - 1;
    else return;
    e.preventDefault();
    setTab(TABS[index][0]);
    tabBtns[TABS[index][0]].focus();
  });
  root.appendChild(tabbar);
  setTab(activeTab);
}

var attachedConn = null;
function attachConn(){
  var conn = G.joinState && G.joinState.conn;
  if(!conn || conn === attachedConn || typeof conn.on !== "function")
    return;
  attachedConn = conn;
  conn.on("data", function(data){
    if(!data || typeof data !== "object") return;
    if(data.t === "roll-ack"){
      if(data.ok)
        diceSay("Risultato: " + data.total +
          (data.formula ? " (" + data.formula + ")" : "") +
          (data.name ? " · " + data.name : ""), false);
      else diceSay(data.msg || "Tiro rifiutato dal DM.", true);
    }else if(data.t === "target-ack"){
      var note = $("#b32TargetNote");
      if(note) note.textContent = data.msg ||
        (data.ok ? "Bersaglio indicato al DM."
                 : "Bersaglio rifiutato dal DM.");
    }else if(data.t === "move-ack" && !data.ok){
      var n2 = $("#b32TargetNote");
      if(n2) n2.textContent = data.msg ||
        "Movimento rifiutato dal DM.";
    }
    setTimeout(syncShell, 30);
  });
}

function syncShell(){
  transformShell();
  attachConn();
  /* chat e strumenti segni dentro le schede, non galleggianti */
  var panel = $(".b30-panel");
  if(panel && panes.chat && panel.parentNode !== panes.chat)
    panes.chat.appendChild(panel);
  var tools = $(".b30-tools");
  var mapTools = $("#b32MapTools");
  if(tools && mapTools && tools.parentNode !== mapTools)
    mapTools.insertBefore(tools, mapTools.firstChild);
  /* bersaglio/permessi iniettati dai moduli precedenti nella side:
     rimossi (il modulo li ricrea a ogni giro: duplicati con stato
     vecchio). Qui valgono chip permessi + bersaglio nostro. */
  document.querySelectorAll("#b301TargetBox, #b301PlayerPermNote")
    .forEach(function(n){ n.remove(); });

  var s = snap(), perm = permissionsOf(s);
  if(permsEl){
    permsEl.innerHTML = "";
    [["Movimento", perm.move], ["Dadi", perm.dice],
     ["Bersaglio", perm.target]].forEach(function(x){
      var chip = el("span", "b32-perm " + (x[1] ? "on" : "off"),
        x[0] + ": " + (x[1] ? "sì" : "no"));
      permsEl.appendChild(chip);
    });
  }
  var tSel = $("#b32TargetSel"), tBtn = $("#b32TargetBtn");
  if(tSel && tBtn){
    var toks = ((s && s.tokens) || []).filter(function(t){
      return t.id && !(s.you && t.id === s.you.charId); });
    var sig = toks.map(function(t){ return t.id + ":" + t.name; }).join("|");
    if(tSel.dataset.sig !== sig){
      var prev = tSel.value;
      tSel.dataset.sig = sig;
      tSel.innerHTML = "";
      var ph = el("option", "", "Scegli bersaglio…"); ph.value = "";
      tSel.appendChild(ph);
      toks.forEach(function(t){
        var o = el("option", "", t.name || "Pedina");
        o.value = t.id; tSel.appendChild(o);
      });
      if(toks.some(function(t){ return t.id === prev; }))
        tSel.value = prev;
    }
    tSel.disabled = !perm.target || !welcomed();
    tBtn.disabled = !perm.target || !welcomed();
    tBtn.title = perm.target ? "" : "Scelta bersaglio disattivata dal DM";
  }
  var note = $("#b32TargetNote");
  if(note && !/indicato|rifiutat/i.test(note.textContent)){
    note.textContent = !s
      ? "In attesa della mappa del DM…"
      : perm.target
        ? "Scegli un bersaglio e indicalo al DM." +
          (perm.move ? " Trascina la tua pedina per muoverla."
                     : " La tua pedina la muove il DM.")
        : "Bersaglio disattivato dal DM." +
          (perm.move ? " Puoi trascinare la tua pedina."
                     : " Anche il movimento è disattivato: decide il DM.");
  }
  if(banner){
    var js = G.joinState || {};
    var pick = $("#v22CharPickPanel");
    var pickOpen = pick && !pick.hidden;
    var pending = pickOpen && /attesa del DM/i.test(pick.textContent);
    var msg = "", err = false, retry = false;
    if(!js.welcomed && js.screen){
      msg = "Collegamento con il DM perso o in corso: la mappa " +
        "resta l'ultima ricevuta. Riconnessione automatica attiva.";
      err = true; retry = true;
    }else if(pending){
      msg = "Richiesta inviata: aspetta l'approvazione del DM. " +
        "Intanto puoi guardare mappa e chat.";
    }else if(pickOpen){
      msg = "Sei collegato: scegli il tuo personaggio qui sotto" +
        " (il DM conferma).";
    }else if(s && !s.you){
      msg = "Sei collegato. Il DM non ti ha ancora assegnato un " +
        "personaggio: scheda e pedina arrivano con l'assegnazione.";
    }else if(s && s.you){
      msg = "Personaggio: " + (s.you.name || "") +
        (perm.move ? " · puoi muovere la tua pedina."
                   : " · pedina mossa dal DM.");
    }
    bannerMsg.textContent = msg;
    banner.className = "b32-banner" + (err ? " err" : "");
    banner.hidden = !msg;
    bannerBtn.hidden = !retry;
  }
  paintDice();
  var badge = $(".b30-badge");
  if(chatBadge && badge && activeTab !== "chat"){
    chatBadge.textContent = badge.textContent;
    chatBadge.hidden = badge.hidden || !badge.textContent;
  }
  setSteps(phaseOf($("#joinStatus") &&
    $("#joinStatus").textContent, welcomed(),
    !!(G.joinState && G.joinState.connecting)), false);
}
setInterval(syncShell, 700);
syncShell();
})();
