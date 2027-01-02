/* Braciere 3.0.0 — modulo G: dadi click-to-spawn + shake tenendo premuto.
   Staging: NON modifica index.html ne' assets/dice-engine.js.
   Da incollare in index.html subito PRIMA di bindDiceGesture()
   (vedi integrazione.md). Espone window.BraciereDiceGesture; in Node
   module.exports, cosi' test.js esercita esattamente questo codice.

   Principio fisico (invariato): nessun risultato pre-deciso. Lo spawn
   cambia solo DOVE e con che velocita' i dadi entrano in scena:
   orientamento iniziale uniforme (DiceEngine.randomQuat, Shoemake),
   rotazione casuale, lettura della faccia solo a dado fermo, dado
   viziato/fuori vassoio rilanciato dal percorso esistente.
   L'anteprima durante la pressione e' solo visiva: alla release i
   corpi vengono ricostruiti da throwSpecs e ri-orientati a caso,
   quindi la posa tenuta in mano non puo' guidare il risultato. */
(function(global){
"use strict";

/* ---------- costanti del gesto (tarate in test.js) ---------- */
var HOLD_MS = 200;          /* pressione minima per entrare in shake */
var HOLD_MAX_DIST_PX = 72;  /* oltre, prima di HOLD_MS, e' un flick */
var TAP_MAX_DIST_PX = 10;   /* identiche alle soglie storiche del tocco */
var TAP_MAX_MS = 400;
var VEL_WINDOW_MS = 110;    /* finestra per la velocita' di rilascio */
var SPEED_MIN = 3.0;        /* pavimento energetico: anche un rilascio
                               gentile rotola e rimbalza davvero */
var SPEED_MAX = 8.6;        /* stesso tetto del flick esistente */
var CLICK_SPEED = 3.4;      /* tocco: piccolo lancio verso il centro */
var SPAWN_MARGIN = 0.62;    /* il centro del dado resta nel vassoio */
var SPAWN_HEIGHT = 1.55;
var PREF_KEY = "braciere-dice-gesture";

function clamp(v, a, b){
  v = +v;
  if(!isFinite(v)) v = a;
  return v < a ? a : (v > b ? b : v);
}
function isFiniteNum(v){ return typeof v === "number" && isFinite(v); }

/* ---------- preferenza attiva/disattiva (localStorage) ---------- */
/* Default: attiva (e' la funzione richiesta); "0" la spegne e il
   vassoio torna esattamente al comportamento precedente. Storage
   iniettabile per i test; errori (privacy mode) = default. */
function readPref(storage){
  try{
    if(!storage) return true;
    return storage.getItem(PREF_KEY) !== "0";
  }catch(e){ return true; }
}
function writePref(storage, on){
  try{ if(storage) storage.setItem(PREF_KEY, on ? "1" : "0"); }catch(e){}
  return !!on;
}

/* ---------- punto di spawn nel vassoio ---------- */
/* bounds = {x,z} semilarghezze fisiche (DiceEngine.BOUNDS, che la
   finestra piccola/grande riscalano gia'). margin tiene il centro
   del dado lontano dalle pareti; input sporco -> centro vassoio. */
function clampSpawnPoint(point, bounds, margin){
  var bx = bounds && isFiniteNum(bounds.x) ? Math.abs(bounds.x) : 3.62;
  var bz = bounds && isFiniteNum(bounds.z) ? Math.abs(bounds.z) : 2.07;
  var m = isFiniteNum(margin) ? Math.max(0, margin) : SPAWN_MARGIN;
  var x = point && isFiniteNum(point.x) ? point.x : 0;
  var z = point && isFiniteNum(point.z) ? point.z : 0;
  return {
    x: clamp(x, -Math.max(0, bx - m), Math.max(0, bx - m)),
    z: clamp(z, -Math.max(0, bz - m), Math.max(0, bz - m)),
    inside: Math.abs(x) <= bx && Math.abs(z) <= bz
  };
}
/* Fallback senza camera 3D (WebGL assente): mappa lineare dal
   rettangolo del palco. Solo per non perdere il gesto: senza WebGL
   doRoll usa comunque l'estrazione classica. */
function fallbackPointFromRect(clientX, clientY, rect, bounds){
  if(!rect || !(rect.width > 0) || !(rect.height > 0))
    return clampSpawnPoint({ x:0, z:0 }, bounds);
  var u = (clientX - rect.left) / rect.width;
  var v = (clientY - rect.top) / rect.height;
  var bx = bounds && isFiniteNum(bounds.x) ? bounds.x : 3.62;
  var bz = bounds && isFiniteNum(bounds.z) ? bounds.z : 2.07;
  return clampSpawnPoint({ x:(u*2 - 1) * bx, z:(v*2 - 1) * bz }, bounds);
}

/* ---------- grappolo multi-dado attorno al punto ---------- */
/* Griglia centrata, come dadi tenuti in una mano: vicini ma mai
   compenetrati (spacing >= 2*raggio*0,92 lo decide il chiamante). */
function clusterOffsets(n, spacing){
  n = Math.max(1, Math.floor(n) || 1);
  spacing = isFiniteNum(spacing) && spacing > 0 ? spacing : 1.1;
  var cols = Math.ceil(Math.sqrt(n * 1.5));
  cols = Math.min(cols, n);
  var rows = Math.ceil(n / cols);
  var out = [];
  for(var i = 0; i < n; i++){
    var col = i % cols, row = Math.floor(i / cols);
    var rowCount = Math.min(cols, n - row * cols);
    out.push({
      x: (col - (rowCount - 1) / 2) * spacing,
      z: (row - (rows - 1) / 2) * spacing
    });
  }
  return out;
}

/* ---------- tracker del gesto (pixel + unita' vassoio) ---------- */
/* points: {x,y px, tx,tz vassoio, t ms}. La velocita' di rilascio si
   misura in unita' vassoio/s sugli ultimi VEL_WINDOW_MS: cosi' la
   stessa mano produce la stessa energia in finestra piccola e grande
   (in pixel, la finestra piccola lancerebbe piu' piano). */
function createTracker(x, y, trayPoint, t){
  var p = { x:x, y:y, tx:trayPoint ? trayPoint.x : 0,
            tz:trayPoint ? trayPoint.z : 0, t:t };
  return { x0:x, y0:y, t0:t, maxDistPx:0, points:[p],
           lastVel:{ x:0, z:0 }, energy:0 };
}
function trackerPush(tr, x, y, trayPoint, t){
  if(!tr) return tr;
  var dx = x - tr.x0, dy = y - tr.y0;
  var dist = Math.sqrt(dx*dx + dy*dy);
  if(dist > tr.maxDistPx) tr.maxDistPx = dist;
  var prev = tr.points[tr.points.length - 1];
  var p = { x:x, y:y, tx:trayPoint ? trayPoint.x : prev.tx,
            tz:trayPoint ? trayPoint.z : prev.tz, t:t };
  tr.points.push(p);
  if(tr.points.length > 40) tr.points.shift();
  /* energia di agitazione: variazioni di velocita' (inversioni di
     direzione incluse), con decadimento. Serve a far "sentire" lo
     shake anche se la mano si ferma un attimo prima di rilasciare. */
  var dt = Math.max(8, t - prev.t) / 1000;
  var vel = { x:(p.tx - prev.tx) / dt, z:(p.tz - prev.tz) / dt };
  var dvx = vel.x - tr.lastVel.x, dvz = vel.z - tr.lastVel.z;
  var dv = Math.sqrt(dvx*dvx + dvz*dvz);
  tr.energy = clamp(tr.energy * Math.exp(-dt * 1.6) + dv * 0.16, 0, 3);
  tr.lastVel = vel;
  return tr;
}
function trackerVelocity(tr, now){
  if(!tr || tr.points.length < 2) return { x:0, z:0, speed:0 };
  var last = tr.points[tr.points.length - 1];
  var ref = tr.points[0];
  for(var i = tr.points.length - 1; i >= 0; i--){
    if(now - tr.points[i].t >= VEL_WINDOW_MS){ ref = tr.points[i]; break; }
    ref = tr.points[i];
  }
  var dt = Math.max(16, now - ref.t) / 1000;
  var vx = (last.tx - ref.tx) / dt, vz = (last.tz - ref.tz) / dt;
  return { x:vx, z:vz, speed:Math.sqrt(vx*vx + vz*vz) };
}

/* Energia al momento del rilascio: se la mano si ferma e aspetta,
   l'agitazione si spegne (niente boost fantasma dopo una pausa). */
function trackerEnergyAt(tr, now){
  if(!tr || !tr.points.length) return 0;
  var last = tr.points[tr.points.length - 1];
  var dt = Math.max(0, now - last.t) / 1000;
  return clamp(tr.energy * Math.exp(-dt * 1.6), 0, 3);
}

/* ---------- macchina a stati del gesto ---------- */
/* 4.3.0: niente latch. Entra in shake con pressione vera
   (tempo >= HOLD_MS) anche se la mano si e' gia' mossa molto e
   anche durante un lancio precedente: in quel caso afferrare e'
   un'interruzione esplicita del tiro in volo (nessun risultato),
   gestita da chi chiama holdStart/cancelRoll. Un flick resta
   flick solo se rilasciato prima di HOLD_MS: se il dito e'
   ancora giu' dopo HOLD_MS stai tenendo i dadi in mano, non
   lanciando a flick. maxDistPx/flickCandidate restano accettati
   per compatibilita' ma non bloccano piu' l'ingresso. */
function shouldEnterHold(opts){
  if(!opts || !opts.enabled || opts.holding) return false;
  return (opts.now - opts.t0) >= HOLD_MS;
}

/* ---------- macchina a stati del flusso dadi (4.3.0, pura) ----------
   Decisioni senza DOM/WebGL, testabili in Node: chi possiede
   l'anteprima in mano (preview/button/tray), selezione in coda
   durante il volo, interruzione esplicita, ciclo del preparato,
   shake durante il lancio, context-lost senza risultato.
   Il wiring (04-dadi, 05-dadi-3d, slice-f, gesto) esegue le
   azioni ritornate; la fisica resta quella vera: nessun valore
   viene deciso qui, si decide solo CHI puo' tenere/lanciare. */
function createDiceFlow(){
  var rolling = false;
  var pendingPreview = "";   /* formula selezionata durante il volo */
  var holdOwner = null;      /* "preview" | "button" | "tray" | null */
  var prepared = "";         /* formula preparata nella barra */
  var lastCancelReason = "";
  function snapshot(){
    return { rolling:rolling, pendingPreview:pendingPreview,
             holdOwner:holdOwner, prepared:prepared,
             lastCancelReason:lastCancelReason };
  }
  return {
    snapshot: snapshot,
    /* la barra preparato sincronizza qui la sua formula */
    setPrepared: function(formula){
      prepared = String(formula || "");
      if(!prepared) pendingPreview = "";
      return snapshot();
    },
    preparedFormula: function(){ return prepared; },
    /* selezione di un dado: se i dadi volano va in coda e
       l'anteprima compare a dadi fermi (rollFinish), mai persa */
    select: function(formula){
      formula = String(formula || "");
      prepared = formula;
      if(!formula){ pendingPreview = ""; return { action:"clear" }; }
      if(rolling){
        pendingPreview = formula;
        return { action:"queue", formula:formula };
      }
      pendingPreview = "";
      return { action:"preview", formula:formula };
    },
    /* inizio tiro: un tiro esplicito non da preparato azzera la
       barra; il tiro del giocatore non la tocca mai. Se un tiro
       era in volo viene interrotto (nessun risultato parziale). */
    rollStart: function(opts){
      opts = opts || {};
      var interruptedPrevious = rolling;
      rolling = true;
      if(!opts.fromPlayer) pendingPreview = "";
      holdOwner = null;
      var clearPrepared = !opts.fromPrepared && !opts.fromPlayer &&
        !!prepared;
      if(clearPrepared || opts.fromPrepared) prepared = "";
      return { clearPrepared:clearPrepared,
               interruptedPrevious:interruptedPrevious };
    },
    /* fine naturale a dadi fermi: mostra l'anteprima in coda,
       salvo che una mano (button/tray) la stia gia' tenendo */
    rollFinish: function(){
      rolling = false;
      if(pendingPreview && holdOwner !== "button" &&
         holdOwner !== "tray"){
        var f = pendingPreview;
        pendingPreview = "";
        holdOwner = "preview";
        return { action:"showPreview", formula:f };
      }
      return { action:"none", formula:pendingPreview || "" };
    },
    /* afferrare (tasto o vassoio): durante il volo interrompe il
       tiro esplicito e prende subito i dadi in mano */
    grab: function(owner){
      var interrupt = rolling;
      if(interrupt){
        rolling = false;
        lastCancelReason = "afferra";
      }
      holdOwner = owner || "tray";
      return { interrupt:interrupt, owner:holdOwner };
    },
    /* anteprima preparato mostrata senza mano (proprietario
       preview): non interrompe mai un volo, va in coda */
    previewShown: function(formula){
      if(rolling){
        pendingPreview = String(formula || prepared || "");
        return { action:"queue", formula:pendingPreview };
      }
      holdOwner = "preview";
      pendingPreview = "";
      return { action:"preview", formula:String(formula || "") };
    },
    /* fine presa: solo il proprietario puo' chiuderla. Annullo
       (Escape/blur/pointercancel) ripristina l'anteprima del
       preparato; rilascio con lancio la consuma. */
    holdEnd: function(owner, opts){
      opts = opts || {};
      if(holdOwner && owner && holdOwner !== owner)
        return { action:"ignored", owner:holdOwner };
      holdOwner = null;
      if(opts.cancelled && (prepared || pendingPreview)){
        var f = prepared || pendingPreview;
        pendingPreview = "";
        holdOwner = "preview";
        return { action:"restorePreview", formula:f };
      }
      if(!opts.cancelled) pendingPreview = "";
      return { action:"none", formula:"" };
    },
    /* scuoti il telefono: con un preparato interrompe e lancia
       quello; senza preparato durante il volo solo feedback,
       mai un secondo tiro sopra quello in corso */
    shake: function(){
      if(holdOwner === "button" || holdOwner === "tray")
        return { action:"feedback" };
      if(!rolling) return { action:"launch" };
      if(prepared) return { action:"interrupt-launch" };
      return { action:"feedback" };
    },
    /* interruzione esplicita generica (sostituzione, annullo) */
    cancel: function(reason){
      var was = rolling;
      rolling = false;
      if(was) lastCancelReason = String(reason || "annullato");
      return { cancelled:was, reason:lastCancelReason };
    },
    /* WebGL perso a meta' volo: tiro annullato, MAI letto dai
       dadi in aria; l'anteprima in coda cade con la scena */
    contextLost: function(){
      var was = rolling;
      rolling = false;
      pendingPreview = "";
      holdOwner = null;
      if(was) lastCancelReason = "webgl";
      return { cancelled:was, action:"none" };
    }
  };
}
function isTap(distPx, elapsedMs){
  return distPx < TAP_MAX_DIST_PX && elapsedMs < TAP_MAX_MS;
}

/* ---------- dal gesto all'ordine di lancio ---------- */
/* Ritorna {spawn:{x,z,dirX,dirZ,speed,vy,height}} da passare come
   opts.throw a rerollLast/doRoll. mode "click": lancio gentile verso
   il centro (il dado appare dove hai toccato e rotola dentro).
   mode "shake": direzione e velocita' della mano, con pavimento
   energetico SPEED_MIN e contributo dell'agitazione accumulata;
   tetto SPEED_MAX come il flick. Direzione quasi nulla -> verso il
   centro, mai un drop verticale piatto. */
function releaseThrow(opts){
  opts = opts || {};
  var bounds = opts.bounds || { x:3.62, z:2.07 };
  var point = clampSpawnPoint(opts.point, bounds);
  var reduced = !!opts.reduced;
  var vel = opts.velocity || { x:0, z:0, speed:0 };
  var speed, dirX, dirZ;
  if(opts.mode === "click"){
    speed = reduced ? 2.9 : CLICK_SPEED;
    dirX = -point.x; dirZ = -point.z;
  }else{
    var energyBoost = clamp(isFiniteNum(opts.energy) ? opts.energy : 0, 0, 3) * 0.75;
    speed = clamp(Math.max(isFiniteNum(vel.speed) ? vel.speed : 0,
                           SPEED_MIN + energyBoost),
                  SPEED_MIN, reduced ? 5.2 : SPEED_MAX);
    dirX = isFiniteNum(vel.x) ? vel.x : 0;
    dirZ = isFiniteNum(vel.z) ? vel.z : 0;
    if(Math.sqrt(dirX*dirX + dirZ*dirZ) < 0.35){
      dirX = -point.x; dirZ = -point.z;
    }
  }
  var dl = Math.sqrt(dirX*dirX + dirZ*dirZ);
  if(dl < 0.2){ dirX = 0; dirZ = -1; dl = 1; } /* centro esatto: verso il fondo */
  dirX /= dl; dirZ /= dl;
  return { spawn: {
    x: point.x, z: point.z,
    dirX: dirX, dirZ: dirZ,
    speed: speed,
    vy: reduced ? 0.25 : clamp(0.55 + speed * 0.13, 0.55, 1.7),
    height: reduced ? 1.15 : SPAWN_HEIGHT +
      clamp((isFiniteNum(opts.energy) ? opts.energy : 0) * 0.12, 0, 0.4)
  } };
}

/* ---------- anteprima tenuta in mano (solo visiva) ---------- */
/* Posizione del dado i-esimo mentre tieni premuto: segue il punto
   (lo smoothing lo fa Dice3D), trema in proporzione all'agitazione.
   Deterministica in (t, energy, index): testabile, e comunque la
   posa viene buttata alla release. */
function holdPose(point, offset, tSec, energy, index, reduced){
  var e = clamp(energy || 0, 0, 3);
  var amp = clamp(0.018 + e * 0.062, 0.018, 0.2);
  if(reduced) amp *= 0.3;
  var ph = index * 2.39996; /* angolo aureo: fasi ben separate */
  var f = 13 + (index % 5) * 2.1 + e * 1.8;
  return {
    x: point.x + offset.x + Math.sin(tSec * f + ph) * amp,
    y: 1.32 + Math.sin(tSec * (f * 0.83) + ph * 1.7) * amp * 0.8 +
       clamp(energy || 0, 0, 3) * 0.05,
    z: point.z + offset.z + Math.cos(tSec * (f * 0.91) + ph) * amp,
    jitterAmp: amp
  };
}

/* ---------- lancio fisico dallo spawn ---------- */
/* Equivalente di DiceEngine.makeThrow ma con origine nel vassoio.
   Usa solo l'API pubblica del motore (BOUNDS, randomQuat,
   updateWorldVerts) e i campi pubblici dei corpi: nessuna patch a
   dice-engine.js. opts: {x,z,dirX,dirZ,speed,vy,height,reduced,
   energyScale}. energyScale (finestra piccola) ammorbidisce come
   nel lancio dal bordo, senza scendere sotto il pavimento. */
function randomDir(rng){
  var z = rng()*2 - 1, t = rng()*Math.PI*2;
  var r = Math.sqrt(Math.max(0, 1 - z*z));
  return { x:r*Math.cos(t), y:z, z:r*Math.sin(t) };
}
function makeSpawnThrow(engine, bodies, opts, rng){
  opts = opts || {}; rng = rng || Math.random;
  var bounds = engine.BOUNDS;
  var center = clampSpawnPoint({ x:opts.x, z:opts.z }, bounds);
  var dl = Math.sqrt((opts.dirX||0)*(opts.dirX||0) +
                     (opts.dirZ||0)*(opts.dirZ||0)) || 1;
  var dirX = (opts.dirX || 0) / dl, dirZ = (opts.dirZ || 0) / dl;
  if(!opts.dirX && !opts.dirZ){ dirX = 0; dirZ = -1; }
  /* jitter di direzione +-0,35 rad: il tocco al centro non lancia
     sempre dritto uguale; non tocca l'orientamento (uniforme). */
  var ja = (rng() - 0.5) * 0.7;
  var cos = Math.cos(ja), sin = Math.sin(ja);
  var jx = dirX*cos - dirZ*sin, jz = dirX*sin + dirZ*cos;
  dirX = jx; dirZ = jz;
  var perpX = -dirZ, perpZ = dirX;
  var speed = clamp(isFiniteNum(opts.speed) ? opts.speed : CLICK_SPEED,
                    SPEED_MIN, SPEED_MAX);
  if(opts.energyScale != null)
    speed = Math.max(2.7, speed * clamp(opts.energyScale, 0.8, 1));
  var maxRadius = 0;
  bodies.forEach(function(b){ maxRadius = Math.max(maxRadius, b.radius); });
  var offsets = clusterOffsets(bodies.length, maxRadius * 2 * 0.94);
  bodies.forEach(function(body, idx){
    var off = offsets[idx];
    var pos = clampSpawnPoint(
      { x:center.x + off.x + (rng() - 0.5) * 0.1,
        z:center.z + off.z + (rng() - 0.5) * 0.1 },
      bounds, Math.max(0.3, body.radius * 0.72));
    body.p.x = pos.x; body.p.z = pos.z;
    body.p.y = (isFiniteNum(opts.height) ? opts.height : SPAWN_HEIGHT) +
               rng() * 0.35 + (idx % 3) * 0.14;
    body.q = engine.randomQuat(rng);
    var sp = speed * (bodies.length > 4 ? 0.82 + rng()*0.36
                                        : 0.90 + rng()*0.20);
    body.v.x = dirX*sp + perpX*(rng() - 0.5)*(bodies.length > 4 ? 2.2 : 1.1);
    body.v.z = dirZ*sp + perpZ*(rng() - 0.5)*(bodies.length > 4 ? 2.2 : 1.1);
    body.v.y = (isFiniteNum(opts.vy) ? opts.vy : 0.8) + rng() * 0.5;
    var axis = randomDir(rng);
    var spin = (opts.reduced ? 5 : 7) + rng()*10 + speed*0.7;
    body.w.x = axis.x*spin; body.w.y = axis.y*spin; body.w.z = axis.z*spin;
    var rollAmt = (sp / Math.max(body.radius, 0.3)) * (rng()*1.05 - 0.30);
    body.w.x += -dirZ*rollAmt;
    body.w.z += dirX*rollAmt;
    body.delay = rng() * 0.04;
    body.active = body.delay <= 0;
    body.asleep = false; body.cocked = false; body.out = false;
    body.settled = false; body.grounded = false;
    body.sleepT = 0; body.slowT = 0; body.age = 0; body.entered = true;
    body.gravityScale = opts.reduced ? 1.3 : 1;
    body.dampScale = opts.reduced ? 2.3 : 1;
    body.prevP.x = body.p.x; body.prevP.y = body.p.y; body.prevP.z = body.p.z;
    body.prevQ.x = body.q.x; body.prevQ.y = body.q.y;
    body.prevQ.z = body.q.z; body.prevQ.w = body.q.w;
    engine.updateWorldVerts(body);
  });
  return { dirX:dirX, dirZ:dirZ, speed:speed, x:center.x, z:center.z };
}

var api = {
  HOLD_MS:HOLD_MS, HOLD_MAX_DIST_PX:HOLD_MAX_DIST_PX,
  TAP_MAX_DIST_PX:TAP_MAX_DIST_PX, TAP_MAX_MS:TAP_MAX_MS,
  SPEED_MIN:SPEED_MIN, SPEED_MAX:SPEED_MAX, CLICK_SPEED:CLICK_SPEED,
  PREF_KEY:PREF_KEY,
  readPref:readPref, writePref:writePref,
  clampSpawnPoint:clampSpawnPoint,
  fallbackPointFromRect:fallbackPointFromRect,
  clusterOffsets:clusterOffsets,
  createTracker:createTracker, trackerPush:trackerPush,
  trackerVelocity:trackerVelocity,
  trackerEnergyAt:trackerEnergyAt,
  shouldEnterHold:shouldEnterHold, isTap:isTap,
  releaseThrow:releaseThrow, holdPose:holdPose,
  makeSpawnThrow:makeSpawnThrow,
  createDiceFlow:createDiceFlow,
  /* istanza condivisa dal wiring (04/05/slice-f/gesto) */
  flow:createDiceFlow()
};
global.BraciereDiceGesture = api;
if(typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);

var suppressOverlayClickUntil = 0; /* conservata: vedi nota P13 */
/* 3.0.0 modulo G: click-to-spawn + shake tenendo premuto.
   Preferenza in localStorage (default attiva); spenta = gesto
   storico esatto. Flick immediato, tocco in overlay e Spazio
   restano quelli di sempre in ogni caso. */
function diceGestureEnabled(){
  return typeof BraciereDiceGesture !== "undefined" &&
    BraciereDiceGesture.readPref(window.localStorage);
}
function syncDiceGestureBtn(){
  var btn = $("#diceGestureBtn");
  if(!btn) return;
  var on = diceGestureEnabled();
  btn.setAttribute("aria-pressed", on ? "true" : "false");
  $("#diceGestureLbl").textContent =
    on ? "Click e shake: attivo" : "Click e shake: spento";
}
function lastRollSpecs(){
  var h = state.history[0];
  var plan = h ? planRoll(h.formula, h.label) : planRoll("1d20", "d20");
  if(!plan) plan = planRoll("1d20", "d20");
  return physicalSpecsFor(plan.logical).slice(0, 18);
}
function bindDiceGesture(){
  var wrap = $("#diceCanvasWrap");
  var gesture = null;
  function holdSpecs(){
    var pf = typeof window.__bracierePreparedFormula === "function"
      ? window.__bracierePreparedFormula() : "";
    if(pf){
      try{
        var plan = planRoll(pf, pf);
        if(plan) return physicalSpecsFor(plan.logical).slice(0, 18);
      }catch(e){}
    }
    return lastRollSpecs();
  }
  function trayPointAt(e){
    var p = Dice3D.trayPoint ? Dice3D.trayPoint(e.clientX, e.clientY) : null;
    if(p) return p;
    return BraciereDiceGesture.fallbackPointFromRect(e.clientX, e.clientY,
      wrap.getBoundingClientRect(), DiceEngine.BOUNDS);
  }
  function tryShowTrayHold(){
    if(!gesture || !gesture.holding || gesture.shown) return;
    /* holdStart durante il volo interrompe il tiro in corso
       (cancelRoll in 04-dadi): dadi subito in mano agitabili */
    gesture.shown = !!Dice3D.holdStart(holdSpecs(), gesture.lastPoint,
                                       "tray");
    if(gesture.shown && Dice3D.holdMove)
      Dice3D.holdMove(gesture.lastPoint,
        BraciereDiceGesture.trackerEnergyAt(gesture.tracker,
                                            performance.now()),
        "tray");
  }
  function enterHold(force){
    if(!gesture || gesture.holding) return;
    if(!force && !BraciereDiceGesture.shouldEnterHold({
      enabled: gesture.enabled, rolling: Dice3D.rolling(), holding: false,
      flickCandidate: gesture.flickCandidate, t0: gesture.t0,
      now: performance.now(), maxDistPx: gesture.tracker.maxDistPx
    })) return;
    gesture.holding = true;
    gesture.shown = false;
    wrap.classList.add("dice-holding");
    if(BraciereDiceGesture.flow) BraciereDiceGesture.flow.grab("tray");
    tryShowTrayHold();
    if(navigator.vibrate) navigator.vibrate(8);
  }
  function cancelTrayHold(){
    /* annullo presa: prima si chiude la presa tray, poi torna
       l'anteprima del preparato se c'e', altrimenti l'ultimo
       tiro in posa come prima */
    var hadPrepared = !!(window.__bracierePreparedFormula &&
                         window.__bracierePreparedFormula());
    Dice3D.holdCancel(hadPrepared ? null
      : (state.history[0] ? state.history[0].dice : null), "tray");
    if(BraciereDiceGesture.flow)
      BraciereDiceGesture.flow.holdEnd("tray", { cancelled:true });
    if(hadPrepared && window.__braciereRestorePreparedPreview){
      try{ window.__braciereRestorePreparedPreview(); }catch(e){}
    }
  }
  /* la pressione lunga non deve aprire menu/callout sul vassoio;
     touch-action none: il gesto non fa scorrere la pagina */
  wrap.addEventListener("contextmenu", function(e){ e.preventDefault(); });
  if(wrap.style) wrap.style.touchAction = "none";
  wrap.addEventListener("pointerdown", function(e){
    if(gesture || (e.button != null && e.button > 0)) return;
    var now = performance.now();
    var enabled = diceGestureEnabled();
    var point = enabled ? trayPointAt(e) : null;
    gesture = { id:e.pointerId, x0:e.clientX, y0:e.clientY, t0:now,
      enabled:enabled, holding:false, shown:false,
      flickCandidate:false, cancelled:false,
      lastPoint:point, holdTimer:null,
      tracker: enabled ? BraciereDiceGesture.createTracker(
        e.clientX, e.clientY, point, now) : null,
      points:[{ x:e.clientX, y:e.clientY, t:now }] };
    try{ wrap.setPointerCapture(e.pointerId); }catch(err){}
    if(enabled){
      e.preventDefault();
      /* 4.3: mano nel vassoio durante il volo = afferrare:
         interruzione esplicita e hold immediato agitabile,
         senza aspettare HOLD_MS ne' che i dadi si fermino */
      if(Dice3D.rolling && Dice3D.rolling()) enterHold(true);
      else gesture.holdTimer = setTimeout(enterHold,
        BraciereDiceGesture.HOLD_MS);
    }
  });
  wrap.addEventListener("pointermove", function(e){
    if(!gesture || e.pointerId !== gesture.id) return;
    var now = performance.now();
    gesture.points.push({ x:e.clientX, y:e.clientY, t:now });
    if(gesture.points.length > 24) gesture.points.shift();
    if(!gesture.enabled) return;
    var point = trayPointAt(e);
    gesture.lastPoint = point;
    BraciereDiceGesture.trackerPush(gesture.tracker,
      e.clientX, e.clientY, point, now);
    if(!gesture.holding &&
       gesture.tracker.maxDistPx > BraciereDiceGesture.HOLD_MAX_DIST_PX)
      gesture.flickCandidate = true; /* informativo: non latcha piu' */
    e.preventDefault();
    if(gesture.holding){
      if(!gesture.shown) tryShowTrayHold(); /* riprova, niente latch */
      if(gesture.shown)
        Dice3D.holdMove(point,
          BraciereDiceGesture.trackerEnergyAt(gesture.tracker, now),
          "tray");
    }else enterHold();
  });
  function endGesture(e, cancelled){
    if(!gesture || e.pointerId !== gesture.id) return;
    var g = gesture; gesture = null;
    if(g.holdTimer) clearTimeout(g.holdTimer);
    wrap.classList.remove("dice-holding");
    if(cancelled || g.cancelled){
      if(g.holding) cancelTrayHold();
      return;
    }
    var now = performance.now();
    var dx = e.clientX - g.x0, dy = e.clientY - g.y0;
    var dist = Math.sqrt(dx*dx + dy*dy);
    var inOverlay = !$("#diceOverlay").hidden;
    if(g.holding){
      /* presa rubata dall'altra mano (tasto): niente doppio lancio */
      if(g.shown && Dice3D.holdOwner && Dice3D.holdOwner() !== "tray")
        return;
      /* rilascio: i dadi partono da dove sono, con la velocita'
         della mano (clampata, con pavimento energetico) */
      var point = trayPointAt(e);
      BraciereDiceGesture.trackerPush(g.tracker,
        e.clientX, e.clientY, point, now);
      suppressOverlayClickUntil = now + 350;
      var throwOpts = BraciereDiceGesture.releaseThrow({
        mode:"shake", point:point, bounds:DiceEngine.BOUNDS,
        velocity:BraciereDiceGesture.trackerVelocity(g.tracker, now),
        energy:BraciereDiceGesture.trackerEnergyAt(g.tracker, now),
        reduced:reducedMotion() });
      if(BraciereDiceGesture.flow)
        BraciereDiceGesture.flow.holdEnd("tray", { cancelled:false });
      /* Se c'è un dado preparato, la mano nel vassoio lancia quello,
         non l'ultimo tiro della cronologia. */
      if(!(window.__braciereLaunchPrepared &&
           window.__braciereLaunchPrepared(throwOpts)))
        rerollLast(throwOpts);
      return;
    }
    if(dist < 10 && now - g.t0 < 400){
      /* tocco: ripete l'ultimo tiro (o apre i dadi dall'overlay);
         con click-to-spawn i dadi appaiono dove hai toccato */
      if(inOverlay){
        suppressOverlayClickUntil = now + 350;
        if(window.innerWidth < 1024) setView("dadi"); else setTab("dadi");
      }else if(g.enabled){
        var tapThrow = BraciereDiceGesture.releaseThrow({
          mode:"click", point:trayPointAt(e), bounds:DiceEngine.BOUNDS,
          reduced:reducedMotion() });
        if(!(window.__braciereLaunchPrepared &&
             window.__braciereLaunchPrepared(tapThrow)))
          rerollLast(tapThrow);
      }else{
        if(!(window.__braciereLaunchPrepared &&
             window.__braciereLaunchPrepared(null)))
          rerollLast();
      }
      return;
    }
    /* flick: direzione e velocità del gesto diventano il lancio.
       Su schermo in alto = lontano da chi guarda (fondo del vassoio). */
    var ref = g.points[0];
    for(var i=g.points.length-1;i>=0;i--){
      if(now - g.points[i].t >= 90){ ref = g.points[i]; break; }
    }
    var dt = Math.max(16, now - ref.t)/1000;
    var vx = (e.clientX - ref.x)/dt, vy = (e.clientY - ref.y)/dt;
    var speedPx = Math.sqrt(vx*vx + vy*vy);
    if(speedPx < 60){ vx = dx; vy = dy; speedPx = Math.sqrt(vx*vx+vy*vy) || 1; }
    suppressOverlayClickUntil = now + 350;
    var flickThrow = {
      dirX: vx/speedPx, dirZ: vy/speedPx,
      speed: clamp(speedPx/230, 2.5, 8.6)
    };
    if(!(window.__braciereLaunchPrepared &&
         window.__braciereLaunchPrepared(flickThrow)))
      rerollLast(flickThrow);
  }
  wrap.addEventListener("pointerup", function(e){ endGesture(e, false); });
  wrap.addEventListener("pointercancel", function(e){ endGesture(e, true); });
  function abortGesture(){
    if(!gesture) return;
    var g = gesture; gesture = null;
    if(g.holdTimer) clearTimeout(g.holdTimer);
    wrap.classList.remove("dice-holding");
    if(g.holding) cancelTrayHold();
  }
  document.addEventListener("keydown", function(e){
    if(e.key === "Escape") abortGesture();
  });
  window.addEventListener("blur", abortGesture);
}

/* ---------- scuoti il telefono per lanciare (con interruttore) ---------- */
var shakeOn = false, lastShakeAt = 0, prevAccel = null, shakeGravity = null;
var SHAKE_THRESHOLD = 10.5; /* m/s^2 di accelerazione lineare (senza gravita') */
var SHAKE_COOLDOWN_MS = 1200;
function syncShakeBtn(){
  var btn = $("#diceShakeBtn");
  var lbl = $("#diceShakeLbl");
  if(btn){
    btn.setAttribute("aria-pressed", shakeOn ? "true" : "false");
    btn.title = shakeOn
      ? "Scuoti il telefono per lanciare (attivo)"
      : "Scuoti il telefono per lanciare (spento)";
  }
  if(lbl) lbl.textContent = shakeOn ? "Scuoti: attivo" : "Scuoti: spento";
  var chk = $("#setDiceShake");
  if(chk && chk.checked !== !!shakeOn) chk.checked = !!shakeOn;
}
function onDeviceMotion(e){
  var lin = e.acceleration && e.acceleration.x != null ? e.acceleration : null;
  var inc = e.accelerationIncludingGravity;
  var now = performance.now();
  var mag = 0;
  if(lin){
    mag = Math.sqrt(lin.x*lin.x + lin.y*lin.y + lin.z*lin.z);
  }else if(inc && inc.x != null){
    /* Senza sensore di accelerazione lineare: stima la gravita' con un
       passa-basso e misura solo l'accelerazione del movimento, cosi'
       inclinare il telefono non fa partire tiri a caso. */
    if(!shakeGravity) shakeGravity = { x: inc.x, y: inc.y, z: inc.z, init: true };
    var a = shakeGravity.init ? 1 : 0.14;
    shakeGravity.x += (inc.x - shakeGravity.x) * a;
    shakeGravity.y += (inc.y - shakeGravity.y) * a;
    shakeGravity.z += (inc.z - shakeGravity.z) * a;
    shakeGravity.init = false;
    var lx = inc.x - shakeGravity.x;
    var ly = inc.y - shakeGravity.y;
    var lz = inc.z - shakeGravity.z;
    mag = Math.sqrt(lx*lx + ly*ly + lz*lz);
  }else{
    return;
  }
  if(mag > SHAKE_THRESHOLD && now - lastShakeAt > SHAKE_COOLDOWN_MS){
    /* 4.3: shake durante il volo non e' piu' ignorato in
       silenzio. Con un preparato interrompe il tiro in corso
       e lancia quello (doRoll sostituisce con broadcast
       cancelled); senza preparato solo feedback, mai un
       secondo tiro sopra quello in volo. */
    var flow = BraciereDiceGesture.flow;
    if(flow && window.__bracierePreparedFormula)
      flow.setPrepared(window.__bracierePreparedFormula() || "");
    var decision = flow ? flow.shake()
      : { action: rollInFlight ? "feedback" : "launch" };
    if(rollInFlight && decision.action === "launch")
      decision = { action: (window.__bracierePreparedFormula &&
        window.__bracierePreparedFormula())
        ? "interrupt-launch" : "feedback" };
    lastShakeAt = now;
    if(decision.action === "feedback"){
      if(typeof showGlobalToast === "function")
        showGlobalToast(rollInFlight
          ? "Dadi ancora in volo: prepara un dado e scuoti per interrompere e rilanciare."
          : "Dadi in mano: rilascia per lanciare.", true);
      if(navigator.vibrate) vibrate(20);
    }else{
      var speed = clamp(4 + mag / 4, 4, 8.2);
      var launched = false;
      if(typeof window.__braciereLaunchPrepared === "function")
        launched = !!window.__braciereLaunchPrepared({ speed: speed });
      if(!launched && decision.action === "launch")
        rerollLast({ speed: speed });
      if(navigator.vibrate) vibrate(14);
    }
  }
  prevAccel = { x: inc ? inc.x : 0, y: inc ? inc.y : 0, z: inc ? inc.z : 0 };
}
function enableMotionListener(on){
  window.removeEventListener("devicemotion", onDeviceMotion);
  if(on) window.addEventListener("devicemotion", onDeviceMotion, { passive: true });
}
function setShake(on, fromUser){
  on = !!on;
  if(on && typeof DeviceMotionEvent !== "undefined" &&
     typeof DeviceMotionEvent.requestPermission === "function"){
    DeviceMotionEvent.requestPermission().then(function(res){
      if(res === "granted"){
        shakeOn = true;
        if(typeof state !== "undefined" && state) state.diceShake = true;
        if(fromUser && typeof save === "function") save();
        prevAccel = null; shakeGravity = null; lastShakeAt = 0;
        enableMotionListener(true);
      }else{
        shakeOn = false;
        if(typeof state !== "undefined" && state) state.diceShake = false;
        if(fromUser && typeof save === "function") save();
        enableMotionListener(false);
        var l = $("#diceShakeLbl");
        if(l) l.textContent = "Scuoti: non consentito";
        setTimeout(syncShakeBtn, 2200);
      }
      syncShakeBtn();
    }).catch(function(){
      shakeOn = false; enableMotionListener(false); syncShakeBtn();
    });
    return;
  }
  shakeOn = on;
  if(typeof state !== "undefined" && state) state.diceShake = shakeOn;
  if(fromUser && typeof save === "function") save();
  prevAccel = null; shakeGravity = null; lastShakeAt = 0;
  enableMotionListener(shakeOn);
  syncShakeBtn();
}

