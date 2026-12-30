
/* ===== 3.0.0 D luce/mobile ===== */
/* Braciere 3.0.0 — modulo D: luce semplice + elevazione pedine +
   accessibilità/mobile. Staging: NON modifica index.html.
   Prefisso v22. UI in italiano. Nessun dynamic lighting con muri:
   alone radiale (luce piena + penombra) centrato sulla pedina.
   Campi nuovi su personaggi E creature (retrocompatibili):
     light: { kind:"none|torcia|lanterna|incantesimo|buio",
              radius:<quadretti di luce piena, 0..20>,
              until:<minuti assoluti orologio mondo|null=infinita>,
              warned:<bool>, expiredNotified:<bool> }
     elev:  <metri, -30..+60, passi da 0,5; 0 = suolo>
   Dipendenze globali (già nell'app): state, save(), $, $, esc(),
   clamp(), showGlobalToast(), drawMap(), renderTokens(). */
(function(global){
"use strict";

/* ---------- costanti e preset ---------- */
/* Raggi in quadretti (1 quadretto = 1,5 m / 5 ft):
   torcia 6 m pieni + 6 m penombra, 60 min;
   lanterna schermata 9 m + 9 m, 6 ore;
   incantesimo Luce 6 m + 6 m, 60 min;
   buio (Oscurità) 4,5 m di buio magico, 10 min. */
var V22_LIGHT_PRESETS = {
  none:       { label:"Nessuna luce", radius:0, minutes:null },
  torcia:     { label:"Torcia",       radius:4, minutes:60 },
  lanterna:   { label:"Lanterna",     radius:6, minutes:360 },
  incantesimo:{ label:"Incantesimo",  radius:4, minutes:60 },
  buio:       { label:"Buio magico",  radius:3, minutes:10 }
};
var V22_LIGHT_KINDS = Object.keys(V22_LIGHT_PRESETS);
var V22_WARN_MIN = 10;          /* avviso quando restano <= 10 min */
var V22_ELEV_MIN = -30, V22_ELEV_MAX = 60;

function v22Clamp(v, lo, hi){
  v = +v;
  if(!isFinite(v)) v = lo;
  return Math.min(hi, Math.max(lo, v));
}

/* ---------- sanitize (default retrocompatibili) ---------- */
function v22SanitizeLight(raw){
  raw = (raw && typeof raw === "object") ? raw : {};
  var kind = V22_LIGHT_KINDS.indexOf(raw.kind) >= 0 ? raw.kind : "none";
  var preset = V22_LIGHT_PRESETS[kind];
  var radius = isFinite(raw.radius) ? +raw.radius : preset.radius;
  radius = Math.round(v22Clamp(radius, 0, 20) * 2) / 2; /* passi 0,5 */
  if(kind === "none") radius = 0;
  else if(radius <= 0) radius = preset.radius;
  var until = (raw.until === null || raw.until === undefined ||
               !isFinite(raw.until))
    ? null : Math.round(v22Clamp(+raw.until, 0, 99999 * 1440));
  return {
    kind: kind,
    radius: radius,
    until: kind === "none" ? null : until,
    warned: raw.warned === true,
    expiredNotified: raw.expiredNotified === true
  };
}
function v22SanitizeElev(raw){
  if(!isFinite(raw)) return 0;
  return Math.round(v22Clamp(+raw, V22_ELEV_MIN, V22_ELEV_MAX) * 2) / 2;
}
/* Da chiamare in sanitizeCharacter/sanitizeCreature (o a runtime):
   stati vecchi senza campi -> luce spenta, elevazione 0. */
function v22ApplyToEntity(entity){
  if(!entity || typeof entity !== "object") return entity;
  entity.light = v22SanitizeLight(entity.light);
  entity.elev = v22SanitizeElev(entity.elev);
  return entity;
}

/* ---------- orologio mondo e durata ---------- */
/* state.clock = { day, minutes (0..1439), timers[] } (2.1.0). */
function v22ClockTotal(clock){
  clock = (clock && typeof clock === "object") ? clock : {};
  var day = Math.max(1, parseInt(clock.day, 10) || 1);
  var minutes = v22Clamp(parseInt(clock.minutes, 10) || 0, 0, 1439);
  return (day - 1) * 1440 + minutes;
}
/* Minuti restanti: null = senza scadenza, <=0 = scaduta. */
function v22LightRemaining(light, clock){
  light = v22SanitizeLight(light);
  if(light.kind === "none" || light.until === null) return null;
  return light.until - v22ClockTotal(clock);
}
function v22LightState(light, clock){
  light = v22SanitizeLight(light);
  var remaining = v22LightRemaining(light, clock);
  var expired = light.kind !== "none" && remaining !== null && remaining <= 0;
  return {
    kind: light.kind,
    active: light.kind !== "none" && !expired,
    expired: expired,
    expiringSoon: !expired && remaining !== null && remaining <= V22_WARN_MIN,
    remaining: remaining
  };
}
/* Accende/cambia fonte: durata dai preset salvo opts.minutes
   (null = infinita, numero = minuti da adesso secondo l'orologio). */
function v22SetLight(entity, kind, opts, clock){
  opts = opts || {};
  if(V22_LIGHT_KINDS.indexOf(kind) < 0) kind = "none";
  var preset = V22_LIGHT_PRESETS[kind];
  var minutes = ("minutes" in opts) ? opts.minutes : preset.minutes;
  var until = null;
  if(kind !== "none" && minutes !== null && isFinite(minutes))
    until = v22ClockTotal(clock) + Math.max(1, Math.round(+minutes));
  entity.light = v22SanitizeLight({
    kind: kind,
    radius: isFinite(opts.radius) ? +opts.radius : preset.radius,
    until: until, warned: false, expiredNotified: false
  });
  return entity.light;
}
/* Controllo scadenze dopo un avanzamento dell'orologio.
   Ritorna eventi [{name, type:"scadenza"|"scaduta", remaining}]
   e marca warned/expiredNotified per non ripetere l'avviso.
   La luce scaduta resta impostata ma inattiva (alone spento):
   il DM la riaccende dal pannello pedina. */
function v22CheckLightExpiry(entities, clock){
  var events = [];
  (entities || []).forEach(function(e){
    if(!e) return;
    v22ApplyToEntity(e);
    var st = v22LightState(e.light, clock);
    if(st.expired && !e.light.expiredNotified){
      e.light.expiredNotified = true;
      events.push({ name: String(e.name || "Pedina"),
                    type: "scaduta", remaining: st.remaining });
    }else if(st.expiringSoon && !e.light.warned){
      e.light.warned = true;
      events.push({ name: String(e.name || "Pedina"),
                    type: "scadenza", remaining: st.remaining });
    }
  });
  return events;
}
function v22LightLabel(entity, clock){
  var st = v22LightState(entity && entity.light, clock);
  if(st.kind === "none") return "";
  var base = V22_LIGHT_PRESETS[st.kind].label + " " +
    String(v22SanitizeLight(entity.light).radius).replace(".", ",") +
    " quadretti";
  if(st.expired) return base + " (scaduta)";
  if(st.remaining !== null)
    return base + " (restano " + st.remaining + " min)";
  return base;
}

/* ---------- elevazione ---------- */
function v22ElevLabel(elev){
  elev = v22SanitizeElev(elev);
  if(elev === 0) return "";
  var txt = String(Math.abs(elev)).replace(".", ",");
  return (elev > 0 ? "▲ +" : "▼ −") + txt + " m";
}
function v22SetElev(entity, elev){
  entity.elev = v22SanitizeElev(elev);
  return entity.elev;
}
/* Distanza 3D in quadretti: pianta + dislivello (1 quadretto=1,5 m). */
function v22Ruler3dSquares(planSquares, elevA, elevB){
  var dz = (v22SanitizeElev(elevB) - v22SanitizeElev(elevA)) / 1.5;
  var plan = Math.max(0, +planSquares || 0);
  return Math.sqrt(plan * plan + dz * dz);
}
/* Testo extra per il righello: se inizio/fine sono vicino a pedine
   con elevazione diversa, mostra la distanza reale con dislivello. */
function v22RulerExtraText(points, entities, gridSize, fmtDist){
  if(!points || points.length < 2 || !entities) return "";
  var near = function(p){
    var best = null, bestD = gridSize * 0.75;
    entities.forEach(function(e){
      if(!e || !e.token) return;
      var d = Math.hypot(e.token.x - p.x, e.token.y - p.y);
      if(d < bestD){ bestD = d; best = e; }
    });
    return best;
  };
  var a = near(points[0]), b = near(points[points.length - 1]);
  if(!a || !b || a === b) return "";
  var ea = v22SanitizeElev(a.elev), eb = v22SanitizeElev(b.elev);
  if(ea === eb) return "";
  var plan = 0;
  for(var i = 1; i < points.length; i++)
    plan += Math.hypot(points[i].x - points[i-1].x,
                       points[i].y - points[i-1].y) / gridSize;
  var real = v22Ruler3dSquares(plan, ea, eb);
  var fmt = typeof fmtDist === "function"
    ? fmtDist : function(sq){ return (Math.round(sq * 15) / 10) + " m"; };
  return " · con dislivello " +
    String(Math.abs(eb - ea)).replace(".", ",") + " m: " + fmt(real);
}

/* ---------- alone sulla mappa (canvas, coordinate mondo) ---------- */
/* Disegna PRIMA della nebbia: lato giocatori la nebbia copre gli
   aloni nelle zone nascoste; lato DM li attenua soltanto.
   entities: [{x,y,light}] in coordinate mondo; gridSize in px mondo. */
function v22DrawLights(ctx, entities, gridSize, clock){
  if(!ctx || !entities || !gridSize) return;
  entities.forEach(function(e){
    if(!e || !isFinite(e.x) || !isFinite(e.y)) return;
    var light = v22SanitizeLight(e.light);
    if(!v22LightState(light, clock).active) return;
    var rFull = light.radius * gridSize;      /* luce piena */
    var rDim = rFull * 2;                     /* + penombra uguale */
    ctx.save();
    if(light.kind === "buio"){
      var gd = ctx.createRadialGradient(e.x, e.y, rFull * 0.55,
                                        e.x, e.y, rFull);
      gd.addColorStop(0, "rgba(8,6,18,.88)");
      gd.addColorStop(1, "rgba(8,6,18,0)");
      ctx.fillStyle = gd;
      ctx.beginPath(); ctx.arc(e.x, e.y, rFull, 0, Math.PI * 2); ctx.fill();
    }else{
      var warm = light.kind === "incantesimo"
        ? "255,236,190" : "255,190,96";
      var g = ctx.createRadialGradient(e.x, e.y, 0, e.x, e.y, rDim);
      g.addColorStop(0, "rgba(" + warm + ",.42)");
      g.addColorStop(0.5, "rgba(" + warm + ",.30)");  /* bordo luce piena */
      g.addColorStop(1, "rgba(" + warm + ",0)");      /* penombra */
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(e.x, e.y, rDim, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "rgba(" + warm + ",.35)";
      ctx.lineWidth = Math.max(1.5, gridSize * 0.04);
      ctx.setLineDash([gridSize * 0.22, gridSize * 0.16]);
      ctx.beginPath(); ctx.arc(e.x, e.y, rFull, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.restore();
  });
}

/* ---------- snapshot giocatori ---------- */
/* Solo pedine già visibili (il filtro visible+nebbia resta in
   buildPlayerSnapshot): qui si espongono solo i campi sicuri.
   Niente scadenza assoluta: ai giocatori basta sapere se è accesa. */
function v22SnapshotTokenFields(entity, clock){
  v22ApplyToEntity(entity);
  var st = v22LightState(entity.light, clock);
  return {
    elev: entity.elev,
    light: st.active
      ? { kind: entity.light.kind, radius: entity.light.radius }
      : null
  };
}

/* ---------- audit accessibilità/mobile: patch JS sicure ---------- */
/* Problemi reali (evidenza in integrazione.md): controlli senza
   nome accessibile, canvas senza aria-hidden, aria-label pedina
   povero, nav senza aria-current. Patch idempotenti e difensive. */
function v22A11yPatch(doc){
  doc = doc || (typeof document !== "undefined" ? document : null);
  if(!doc) return 0;
  var fixed = 0;
  var label = function(sel, txt){
    var el = doc.querySelector(sel);
    if(el && !el.getAttribute("aria-label") &&
       !(el.id && doc.querySelector('label[for="' + el.id + '"]'))){
      el.setAttribute("aria-label", txt); fixed++;
    }
  };
  label("#templateSize", "Dimensione della sagoma in quadretti");
  label("#mapNameInput", "Nome della mappa");
  label("#clockTimerMin", "Minuti di durata");
  var canvas = doc.querySelector("#mapCanvas");
  if(canvas && !canvas.getAttribute("aria-hidden")){
    /* il contenitore #mapViewport ha già aria-label descrittivo */
    canvas.setAttribute("aria-hidden", "true"); fixed++;
  }
  /* nav sezioni: aria-current oltre ad aria-pressed */
  var syncNav = function(){
    doc.querySelectorAll("[data-view-btn]").forEach(function(b){
      if(b.getAttribute("aria-pressed") === "true")
        b.setAttribute("aria-current", "page");
      else b.removeAttribute("aria-current");
    });
  };
  doc.querySelectorAll("[data-view-btn]").forEach(function(b){
    if(!b.dataset.v22Nav){
      b.dataset.v22Nav = "1";
      b.addEventListener("click", function(){ setTimeout(syncNav, 0); });
    }
  });
  syncNav();
  return fixed;
}

/* ---------- integrazione runtime (solo browser, difensiva) ---------- */
function v22Init(){
  if(typeof document === "undefined" || global.__BRACIERE_PLAYER_MODE__)
    return;
  if(global.__v22Init) return;
  global.__v22Init = true;
  var $ = global.$, state = global.state;
  if(typeof $ !== "function" || !state) return;

  var allEntities = function(){
    return (state.characters || []).concat(state.creatures || []);
  };
  var selectedEntity = function(){
    var ref = global.selectedTokenRef;
    if(ref && ref.id){
      var list = ref.kind === "creature" ? state.creatures : state.characters;
      var found = (list || []).filter(function(e){ return e.id === ref.id; })[0];
      if(found) return found;
    }
    return (state.characters || []).filter(function(e){
      return e.id === state.selectedId; })[0] || null;
  };
  var refresh = function(){
    if(typeof global.save === "function") global.save();
    if(typeof global.renderTokens === "function") global.renderTokens();
    if(typeof global.drawMap === "function") global.drawMap();
    v22SyncControls();
  };

  /* --- controlli in #tokenQuick (barra pedina selezionata) --- */
  var bar = $("#tokenQuick");
  if(bar && !$("#v22LightKind")){
    var wrap = document.createElement("span");
    wrap.className = "v22-controls";
    wrap.innerHTML =
      '<label class="sr-only" for="v22LightKind">Fonte di luce della pedina</label>' +
      '<select id="v22LightKind" title="Fonte di luce">' +
      V22_LIGHT_KINDS.map(function(k){
        return '<option value="' + k + '">' +
          V22_LIGHT_PRESETS[k].label + "</option>";
      }).join("") + "</select>" +
      '<label class="sr-only" for="v22LightRadius">Raggio luce in quadretti</label>' +
      '<input id="v22LightRadius" type="number" min="0" max="20" step="0.5" ' +
      'title="Raggio di luce piena in quadretti (penombra uguale oltre)">' +
      '<span class="v22-elev" role="group" aria-label="Elevazione della pedina in metri">' +
      '<button type="button" class="btn small" id="v22ElevDown" ' +
      'aria-label="Abbassa pedina di 1,5 metri">−</button>' +
      '<output id="v22ElevVal" aria-live="polite">0 m</output>' +
      '<button type="button" class="btn small" id="v22ElevUp" ' +
      'aria-label="Alza pedina di 1,5 metri">+</button></span>';
    bar.appendChild(wrap);
    $("#v22LightKind").addEventListener("change", function(){
      var e = selectedEntity(); if(!e) return;
      v22SetLight(e, this.value, {}, state.clock);
      if(typeof global.showGlobalToast === "function" && this.value !== "none")
        global.showGlobalToast(e.name + ": " +
          v22LightLabel(e, state.clock) + ".");
      refresh();
    });
    $("#v22LightRadius").addEventListener("change", function(){
      var e = selectedEntity(); if(!e) return;
      v22ApplyToEntity(e);
      if(e.light.kind === "none") return;
      e.light.radius = v22SanitizeLight(
        { kind: e.light.kind, radius: +this.value }).radius;
      refresh();
    });
    var stepElev = function(d){
      var e = selectedEntity(); if(!e) return;
      v22SetElev(e, v22SanitizeElev(e.elev) + d);
      refresh();
    };
    $("#v22ElevDown").addEventListener("click", function(){ stepElev(-1.5); });
    $("#v22ElevUp").addEventListener("click", function(){ stepElev(1.5); });
  }
  function v22SyncControls(){
    var e = selectedEntity();
    var kind = $("#v22LightKind"), radius = $("#v22LightRadius"),
        out = $("#v22ElevVal");
    if(!e || !kind) return;
    v22ApplyToEntity(e);
    kind.value = e.light.kind;
    radius.value = e.light.radius;
    radius.disabled = e.light.kind === "none";
    if(out) out.textContent = v22ElevLabel(e.elev) || "0 m";
  }
  global.__v22SyncControls = v22SyncControls;

  /* --- badge elevazione/luce + aria-label ricco sulle pedine --- */
  if(typeof global.tokenHTML === "function" && !global.__v22TokenHTML){
    global.__v22TokenHTML = global.tokenHTML;
    global.tokenHTML = function(kind, c){
      var html = global.__v22TokenHTML(kind, c);
      v22ApplyToEntity(c);
      var badges = "";
      if(c.elev !== 0)
        badges += '<span class="tbadge v22-elev-badge">' +
          global.esc(v22ElevLabel(c.elev)) + "</span>";
      var st = v22LightState(c.light, state.clock);
      if(st.active)
        badges += '<span class="tbadge v22-light-badge" title="' +
          global.esc(v22LightLabel(c, state.clock)) + '">' +
          (c.light.kind === "buio" ? "● buio" : "☀ luce") + "</span>";
      else if(st.expired)
        badges += '<span class="tbadge v22-light-badge expired">luce scaduta</span>';
      if(badges) html = html.replace(/<\/button>$/, badges + "</button>");
      var extra = ", " + c.hp + " su " + c.hpMax + " punti vita" +
        (c.conditions && c.conditions.length
          ? ", condizioni: " + c.conditions.join(", ") : "") +
        (c.elev !== 0 ? ", elevazione " + v22ElevLabel(c.elev) : "") +
        (st.kind !== "none" ? ", " + v22LightLabel(c, state.clock) : "") +
        (c.visible === false ? ", nascosta ai giocatori" : "");
      html = html.replace(/aria-label="Pedina di ([^"]*)"/,
        'aria-label="Pedina di $1' + global.esc(extra) + '"');
      return html;
    };
  }

  /* --- alone DM: prima di drawCombatLayers (quindi sotto la nebbia) --- */
  if(typeof global.drawCombatLayers === "function" && !global.__v22Combat){
    global.__v22Combat = global.drawCombatLayers;
    global.drawCombatLayers = function(ctx, player){
      if(!player){
        v22DrawLights(ctx, allEntities().map(function(e){
          v22ApplyToEntity(e);
          return { x: e.token && e.token.x, y: e.token && e.token.y,
                   light: e.light };
        }), state.grid && state.grid.size, state.clock);
      }
      return global.__v22Combat(ctx, player);
    };
  }

  /* --- snapshot: luce/elevazione solo pedine già visibili ---
     Fallback per matching nome+posizione; la patch esatta in
     buildPlayerSnapshot è in integrazione.md (preferita). */
  if(typeof global.buildPlayerSnapshot === "function" && !global.__v22Snap){
    global.__v22Snap = global.buildPlayerSnapshot;
    global.buildPlayerSnapshot = function(){
      var snap = global.__v22Snap();
      (snap.tokens || []).forEach(function(t){
        var match = allEntities().filter(function(e){
          return e.visible !== false && e.name === t.name &&
            e.token && Math.abs(e.token.x - t.x) < 0.01 &&
            Math.abs(e.token.y - t.y) < 0.01;
        })[0];
        if(match){
          var f = v22SnapshotTokenFields(match, state.clock);
          t.elev = f.elev; t.light = f.light;
        }else{ t.elev = 0; t.light = null; }
      });
      return snap;
    };
  }
  if(typeof global.snapshotFingerprint === "function" && !global.__v22Fp){
    global.__v22Fp = global.snapshotFingerprint;
    global.snapshotFingerprint = function(snap){
      var base = global.__v22Fp(snap);
      var extra = (snap.tokens || []).map(function(t){
        return [t.elev || 0, t.light ? t.light.kind + ":" + t.light.radius : ""];
      });
      return base + "|v22:" + JSON.stringify(extra);
    };
  }

  /* --- righello: distanza con dislivello --- */
  if(typeof global.updateRulerReadout === "function" && !global.__v22Ruler){
    global.__v22Ruler = global.updateRulerReadout;
    global.updateRulerReadout = function(){
      global.__v22Ruler();
      var el = $("#rulerReadout"), ruler = global.ruler;
      if(!el || el.hidden || !ruler) return;
      var pts = ruler.points.slice();
      if(ruler.preview && !ruler.done) pts.push(ruler.preview);
      var extra = v22RulerExtraText(pts, allEntities(),
        state.grid && state.grid.size, global.fmtDist);
      if(extra) el.innerHTML = el.innerHTML.replace("<small>",
        global.esc(extra) + "<small>");
    };
  }

  /* --- scadenze: i pulsanti orologio chiamano advanceClock interna
     (closure), quindi si osserva #clockNow + controllo periodico --- */
  var checkExpiry = function(){
    var events = v22CheckLightExpiry(allEntities(), state.clock);
    if(!events.length) return;
    if(typeof global.showGlobalToast === "function"){
      var expired = events.filter(function(e){ return e.type === "scaduta"; });
      var soon = events.filter(function(e){ return e.type === "scadenza"; });
      var msg = "";
      if(expired.length)
        msg += "Luce scaduta: " +
          expired.map(function(e){ return e.name; }).join(", ") + ". ";
      if(soon.length)
        msg += "Luce in scadenza (" + soon[0].remaining + " min): " +
          soon.map(function(e){ return e.name; }).join(", ") + ".";
      global.showGlobalToast(msg.trim(), expired.length > 0);
    }
    refresh();
  };
  global.__v22CheckLightExpiry = checkExpiry;
  var clockNow = $("#clockNow");
  if(clockNow && typeof MutationObserver !== "undefined")
    new MutationObserver(checkExpiry).observe(clockNow,
      { childList: true, characterData: true, subtree: true });
  setInterval(checkExpiry, 30000);

  v22A11yPatch(document);
  v22SyncControls();
}

/* Vista giocatori: da chiamare in drawPlayerMap PRIMA di drawFog,
   con snap.tokens (già filtrati visibili lato DM). */
function v22DrawPlayerLights(ctx, snap){
  if(!snap || !Array.isArray(snap.tokens)) return;
  v22DrawLights(ctx, snap.tokens, snap.grid && snap.grid.size, null);
}

var api = {
  V22_LIGHT_PRESETS: V22_LIGHT_PRESETS,
  v22SanitizeLight: v22SanitizeLight,
  v22SanitizeElev: v22SanitizeElev,
  v22ApplyToEntity: v22ApplyToEntity,
  v22ClockTotal: v22ClockTotal,
  v22LightRemaining: v22LightRemaining,
  v22LightState: v22LightState,
  v22SetLight: v22SetLight,
  v22CheckLightExpiry: v22CheckLightExpiry,
  v22LightLabel: v22LightLabel,
  v22ElevLabel: v22ElevLabel,
  v22SetElev: v22SetElev,
  v22Ruler3dSquares: v22Ruler3dSquares,
  v22RulerExtraText: v22RulerExtraText,
  v22DrawLights: v22DrawLights,
  v22DrawPlayerLights: v22DrawPlayerLights,
  v22SnapshotTokenFields: v22SnapshotTokenFields,
  v22A11yPatch: v22A11yPatch,
  v22Init: v22Init
};
Object.keys(api).forEach(function(k){ global[k] = api[k]; });
if(typeof module !== "undefined" && module.exports) module.exports = api;
if(typeof document !== "undefined"){
  if(document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", v22Init);
  else v22Init();
}
})(typeof window !== "undefined" ? window : globalThis);

