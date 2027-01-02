/* ================= DADI ================= */
function rollDie(sides){ return 1 + Math.floor(Math.random()*sides); }
function parseFormula(str){
  var s = String(str||"").toLowerCase().replace(/\s+/g,"").replace(/d%/g,"d100");
  if(!s) return null;
  if(!/^[+-]?(\d*d\d+(kh|kl)?\d*|\d+)([+-](\d*d\d+(kh|kl)?\d*|\d+))*$/.test(s)) return null;
  var terms = s.match(/[+-]?[^+-]+/g) || [];
  if(terms.length > 24) return null;
  var out = [], totalDice = 0;
  for(var i=0;i<terms.length;i++){
    var t = terms[i], sign = 1;
    if(t[0] === "+") t = t.slice(1);
    else if(t[0] === "-"){ sign = -1; t = t.slice(1); }
    var m = t.match(/^(\d*)d(\d+)(?:(kh|kl)(\d*))?$/);
    if(m){
      var n = m[1] === "" ? 1 : parseInt(m[1],10);
      var sides = parseInt(m[2],10);
      if(n < 1 || n > 100 || sides < 2 || sides > 1000) return null;
      totalDice += n;
      if(totalDice > 200) return null;
      var term = {sign:sign, n:n, sides:sides};
      if(m[3]){
        var keep = m[4] === "" ? Math.max(1, n-1) : parseInt(m[4],10);
        if(keep < 1 || keep > n) return null;
        term.keepMode = m[3]; term.keep = keep;
      }
      out.push(term);
    }else{
      var flat = parseInt(t,10);
      if(!isFinite(flat) || Math.abs(flat) > 999999) return null;
      out.push({sign:sign, flat:flat});
    }
  }
  return out;
}
function isSingleD20(terms){
  var dice = terms.filter(function(t){ return t.sides; });
  return dice.length === 1 && dice[0].n === 1 && dice[0].sides === 20 &&
         dice[0].sign === 1 && !dice[0].keepMode;
}
var rollAnimTimer = null;
var rollToken = 0, rollInFlight = false;
/* 4.3.0: ciclo di vita del tiro centralizzato qui.
   - cancelRoll: interruzione esplicita (afferra durante il volo,
     nuovo tiro che sostituisce, WebGL perso). Token invalidato:
     finish/onDone del tiro interrotto non girano mai, quindi
     niente cronologia, niente iniziativa, niente valori parziali.
   - notifyRollEnd: chi ha una selezione in coda (slice-f) mostra
     l'anteprima preparato a dadi fermi.
   - broadcast: hook opzionale per la sessione (canale rt-dice
     phase start/frame/done in realtime-chat): chi lo collega
     riceve {phase:"cancelled", reason, formula, label}. */
var currentRoll = null;
function diceFlow(){
  return (typeof BraciereDiceGesture !== "undefined" &&
          BraciereDiceGesture.flow) || null;
}
function notifyRollEnd(info){
  if(typeof window !== "undefined" &&
     typeof window.__braciereFlushPendingPreview === "function"){
    try{ window.__braciereFlushPendingPreview(info || {}); }catch(e){}
  }
}
function cancelRoll(reason){
  reason = reason || "annullato";
  if(!rollInFlight){
    if(typeof Dice3D !== "undefined" && Dice3D.rolling &&
       Dice3D.rolling() && Dice3D.cancelRoll)
      Dice3D.cancelRoll(reason);
    return false;
  }
  rollToken++;               /* invalida finish/progress/onDone */
  rollInFlight = false;
  var info = currentRoll || {};
  currentRoll = null;
  var flow = diceFlow();
  if(flow) flow.cancel(reason);
  if(typeof Dice3D !== "undefined" && Dice3D.cancelRoll)
    Dice3D.cancelRoll(reason);
  var webgl = reason === "webgl";
  $("#rollLabel").textContent = webgl
    ? "Tiro annullato — grafica 3D interrotta"
    : "Tiro interrotto — nessun risultato";
  $("#rollDetail").textContent = (info.formula ? info.formula + " · " : "") +
    "annullato prima che i dadi si fermassero";
  var overlay = $("#diceOverlay");
  if(overlay && !overlay.hidden){
    $("#diceOverlayLabel").textContent = webgl
      ? "Tiro annullato — grafica 3D interrotta"
      : "Tiro interrotto — nessun risultato";
    $("#diceOverlayDetail").textContent = info.formula || "";
    clearTimeout(openDiceOverlay._t);
    if(reason !== "afferra" && reason !== "sostituito")
      openDiceOverlay._t = setTimeout(function(){
        closeDiceOverlay(false);
      }, 3500);
  }
  if(typeof window !== "undefined"){
    var payload = { phase:"cancelled", reason:reason,
                    formula:info.formula || "", label:info.label || "" };
    try{
      if(typeof window.__braciereOnRollCancelled === "function")
        window.__braciereOnRollCancelled(payload);
    }catch(e){}
    try{
      if(typeof window.__braciereBroadcastDicePhase === "function")
        window.__braciereBroadcastDicePhase("cancelled", payload);
    }catch(e){}
  }
  notifyRollEnd({ cancelled:true, reason:reason });
  return true;
}
if(typeof window !== "undefined") window.__braciereCancelRoll = cancelRoll;
var STANDARD_DICE = [4,6,8,10,12,20];
/* Piano di tiro: i dadi logici della formula. Nessun valore viene
   estratto qui: i valori nascono dalla fisica e si leggono a dadi fermi. */
function planRoll(formula, label){
  var terms = parseFormula(formula);
  if(!terms) return null;
  var useAdv = state.adv !== "normale" && isSingleD20(terms);
  var logical = [];
  terms.forEach(function(t, ti){
    if(!t.sides) return;
    if(useAdv){
      logical.push({ sides:20, sign:1, term:ti, adv:true });
      logical.push({ sides:20, sign:1, term:ti, adv:true });
    }else{
      for(var i=0;i<t.n;i++) logical.push({ sides:t.sides, sign:t.sign, term:ti });
    }
  });
  return { terms:terms, useAdv:useAdv, logical:logical,
           formula:String(formula).replace(/\s+/g,""), label:label || formula };
}
/* Dai dadi logici ai dadi fisici da lanciare. I tipi non standard si
   lanciano con il poliedro più vicino e si rilanciano se il valore
   cade fuori intervallo (rifiuto fisico, mai correzione). */
function physicalSpecsFor(logical){
  var specs = [];
  logical.forEach(function(d, li){
    var variant = d.sign < 0 ? "negativo" : "set";
    var shape10 = DiceEngine.getShape(10);
    var unitsLabels = shape10.faces.map(function(f){ return String(f.value-1); });
    if(d.sides === 100){
      specs.push({ shape:10, logical:li, role:"tens",
        variant:d.sign<0 ? variant : "decine",
        labels:shape10.faces.map(function(f){ var t=(f.value-1)*10; return (t<10?"0":"")+t; }) });
      specs.push({ shape:10, logical:li, role:"units", variant:variant, labels:unitsLabels });
    }else if(STANDARD_DICE.indexOf(d.sides) >= 0){
      var sh = DiceEngine.getShape(d.sides);
      specs.push({ shape:d.sides, logical:li, role:"single", variant:variant,
        labels: d.sides === 10 ? unitsLabels
          : sh.faces.map(function(f){ return String(f.value); }) });
    }else if(d.sides < 20){
      var shape = STANDARD_DICE.filter(function(s){ return s >= d.sides; })[0];
      var sh2 = DiceEngine.getShape(shape);
      specs.push({ shape:shape, logical:li, role:"raw", variant:variant,
        labels:sh2.faces.map(function(f){ return String(f.value); }) });
    }else if(d.sides < 100){
      specs.push({ shape:10, logical:li, role:"tensRaw",
        variant:d.sign<0 ? variant : "decine",
        labels:shape10.faces.map(function(f){ var t=(f.value-1)*10; return (t<10?"0":"")+t; }) });
      specs.push({ shape:10, logical:li, role:"unitsRaw", variant:variant, labels:unitsLabels });
    }else{
      specs.push({ shape:10, logical:li, role:"hundredsRaw",
        variant:d.sign<0 ? variant : "decine",
        labels:shape10.faces.map(function(f){ return String((f.value-1)*100); }) });
      specs.push({ shape:10, logical:li, role:"tensRaw",
        variant:d.sign<0 ? variant : "decine",
        labels:shape10.faces.map(function(f){ var t=(f.value-1)*10; return (t<10?"0":"")+t; }) });
      specs.push({ shape:10, logical:li, role:"unitsRaw", variant:variant, labels:unitsLabels });
    }
  });
  return specs;
}
/* Letture fisiche (valore della faccia in alto) -> valori logici.
   Restituisce anche gli indici dei dadi da rilanciare perché fuori
   intervallo per i tipi non standard. */
function combineReadings(plan, specs, readings){
  var values = plan.logical.map(function(){ return null; });
  var reject = [];
  plan.logical.forEach(function(d, li){
    var mine = [];
    specs.forEach(function(sp, si){ if(sp.logical === li) mine.push(si); });
    if(mine.some(function(si){ return readings[si] == null; })) return;
    var byRole = {};
    mine.forEach(function(si){ byRole[specs[si].role] = readings[si]; });
    if(byRole.single != null){
      /* d10: la faccia 0 vale 10 */
      values[li] = d.sides === 10 && byRole.single === 1 ? 10 : byRole.single;
      if(d.sides === 10 && byRole.single > 1) values[li] = byRole.single-1;
    }else if(byRole.raw != null){
      if(byRole.raw > d.sides) reject.push(mine[0]);
      else values[li] = byRole.raw;
    }else if(byRole.hundredsRaw != null){
      var raw3 = (byRole.hundredsRaw-1)*100 + (byRole.tensRaw-1)*10 + (byRole.unitsRaw-1);
      if(raw3+1 > d.sides) mine.forEach(function(si){ reject.push(si); });
      else values[li] = raw3+1;
    }else if(byRole.tens != null){
      var pct = (byRole.tens-1)*10 + (byRole.units-1);
      values[li] = pct === 0 ? 100 : pct;
    }else if(byRole.tensRaw != null){
      var raw2 = (byRole.tensRaw-1)*10 + (byRole.unitsRaw-1);
      if(raw2 === 0 || raw2 > d.sides) mine.forEach(function(si){ reject.push(si); });
      else values[li] = raw2;
    }
  });
  return { values:values, reject:reject };
}
function entryFromValues(plan, values){
  var total = 0, parts = [], nat = null, visual = [];
  var logicalState = plan.logical.map(function(){ return ""; });
  plan.terms.forEach(function(t, ti){
    if(t.sides){
      var idxs = [];
      plan.logical.forEach(function(d, li){ if(d.term === ti) idxs.push(li); });
      if(plan.useAdv){
        var a = values[idxs[0]], b = values[idxs[1]];
        var kept = state.adv === "vantaggio" ? Math.max(a,b) : Math.min(a,b);
        nat = kept; total += kept;
        var keptIdx = a === kept ? idxs[0] : idxs[1];
        logicalState[keptIdx] = "tenuto";
        logicalState[keptIdx === idxs[0] ? idxs[1] : idxs[0]] = "scartato";
        parts.push((state.adv === "vantaggio" ? "vantaggio" : "svantaggio") +
          " [" + a + ", " + b + "] → " + kept);
      }else{
        var rolls = idxs.map(function(li){ return values[li]; });
        var keptSet = null;
        if(t.keepMode && t.keep < t.n){
          var order = rolls.map(function(v, i){ return i; }).sort(function(x,y){
            return t.keepMode === "kh" ? rolls[y]-rolls[x] : rolls[x]-rolls[y];
          });
          keptSet = {};
          order.slice(0, t.keep).forEach(function(i){ keptSet[i] = true; });
          idxs.forEach(function(li, i){
            logicalState[li] = keptSet[i] ? "tenuto" : "scartato";
          });
        }
        var sum = rolls.reduce(function(x,v,i){
          return x + (!keptSet || keptSet[i] ? v : 0);
        },0);
        total += t.sign * sum;
        if(t.n === 1 && t.sides === 20 && t.sign === 1 && !t.keepMode &&
           plan.logical.filter(function(d){ return d.sides === 20; }).length === 1)
          nat = rolls[0];
        parts.push((t.sign<0?"−":"") + t.n + "d" + t.sides +
          (t.keepMode ? t.keepMode + t.keep : "") +
          " [" + rolls.join(", ") + "]" + (keptSet ? " → " + sum : ""));
      }
    }else{
      total += t.sign * t.flat;
      parts.push((t.sign<0?"− ":"") + Math.abs(t.flat));
    }
  });
  plan.logical.forEach(function(d, li){
    visual.push({ sides:d.sides, value:values[li], sign:d.sign, state:logicalState[li] });
  });
  var entry = {
    id: uid(), time: Date.now(), label: plan.label, formula: plan.formula,
    detail: parts.join(" + ").replace(/\+ −/g,"− "),
    total: total, nat: nat, dice: visual.slice(0,200)
  };
  return { entry:entry, logicalState:logicalState };
}
function specStatesFor(plan, specs, values, logicalState){
  return specs.map(function(sp){
    var d = plan.logical[sp.logical];
    var st = logicalState[sp.logical] || "";
    return {
      state: st,
      crit: d.sides === 20 && values[sp.logical] === 20 && st !== "scartato",
      fumble: d.sides === 20 && values[sp.logical] === 1 && st !== "scartato"
    };
  });
}
function reducedMotion(){
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
/* 2.1.0: nome del tiro (facoltativo, per le cose importanti).
   Pulizia unica per campo DM, rinomina e nomi dei giocatori. */
function cleanRollName(v){
  return String(v == null ? "" : v)
    .replace(/<[^>]*>/g, " ")
    .replace(/[\u0000-\u001f\u007f<>]/g, " ")
    .replace(/\s+/g, " ").trim().slice(0, 80);
}
function rollTitle(entry){
  return (entry && entry.name) ? entry.name : (entry ? entry.label : "");
}
function setRollNameField(name){
  var inp = $("#rollNameInput");
  if(inp) inp.value = cleanRollName(name);
  $$("[data-roll-name]").forEach(function(b){
    b.setAttribute("aria-pressed",
      b.getAttribute("data-roll-name") === cleanRollName(name) &&
      cleanRollName(name) !== "" ? "true" : "false");
  });
}
function doRoll(formula, label, opts, onDone){
  opts = opts || {};
  var plan = planRoll(formula, label);
  if(!plan){
    $("#formulaError").textContent = "Formula non valida. Esempi: 1d20+5, 2d6+3, 4d6kh3, 1d8+1d6.";
    if(typeof showGlobalToast === "function" && $("#tab-dadi").hidden)
      showGlobalToast("Formula non valida: usa ad esempio 1d20+5, 2d6+3 o 4d6kh3.", true);
    return null;
  }
  $("#formulaError").textContent = "";
  /* nome: esplicito (scheda/mostro/magia/iniziativa lo precompilano)
     oppure quello scritto nel campo Nome del tiro */
  var rollName = opts.name != null ? cleanRollName(opts.name)
    : cleanRollName(($("#rollNameInput") || {}).value || "");
  if(opts.name != null) setRollNameField(rollName);
  /* 4.3.0: un nuovo tiro durante il volo sostituisce quello in
     corso come interruzione esplicita (broadcast cancelled,
     niente risultato parziale), non in silenzio. */
  if(rollInFlight) cancelRoll("sostituito");
  /* Ciclo prepared centralizzato: tiro esplicito non da
     preparato (scheda, mostro, magia, iniziativa, reroll...)
     azzera la barra preparato; opts.fromPrepared la consuma
     gia' in slice-f; opts.fromPlayer (tiro giocatore) non la
     tocca mai. Formula non valida: si esce prima, barra intatta. */
  var flow = diceFlow();
  var started = flow ? flow.rollStart(opts) : null;
  if(started && started.clearPrepared &&
     typeof window !== "undefined" &&
     typeof window.__braciereClearPrepared === "function"){
    try{ window.__braciereClearPrepared(); }catch(e){}
  }
  var token = ++rollToken;
  rollInFlight = true;
  currentRoll = { formula:plan.formula, label:rollName || plan.label,
                  token:token };
  var useOverlay = beginRollUI(plan.formula, rollName);
  function finish(values, specs){
    if(token !== rollToken) return;
    rollInFlight = false;
    currentRoll = null;
    var flow2 = diceFlow();
    if(flow2) flow2.rollFinish();
    var built = entryFromValues(plan, values);
    built.entry.kind = opts.kind === "iniziativa" ? "iniziativa" : "";
    built.entry.name = rollName;
    built.entry.important = false;
    state.history.unshift(built.entry);
    state.history = state.history.slice(0,60);
    save();
    if(specs) Dice3D.markResults(specStatesFor(plan, specs, values, built.logicalState));
    revealRoll(built.entry, useOverlay);
    if(onDone) onDone(built.entry);
    /* dadi fermi: l'eventuale selezione in coda compare ora */
    notifyRollEnd({ cancelled:false });
  }
  if(Dice3D.ensure) Dice3D.ensure();
  if(!Dice3D.available() || !plan.logical.length){
    /* senza WebGL: estrazione classica e faccia leggibile */
    var values = plan.logical.map(function(d){ return rollDie(d.sides); });
    var built0 = entryFromValues(plan, values);
    showFallbackFace(built0.entry);
    finish(values, null);
    return null;
  }
  var specs = physicalSpecsFor(plan.logical);
  if(specs.length > 72){
    /* troppi dadi fisici: estrazione classica dichiarata, mai un
       vassoio bloccato per minuti con centinaia di corpi rigidi */
    showGlobalToast("Formula con " + specs.length + " dadi fisici: oltre 72 uso l'estrazione classica per non bloccare il vassoio.");
    var valuesBig = plan.logical.map(function(d){ return rollDie(d.sides); });
    finish(valuesBig, null);
    return null;
  }
  var thrown = Dice3D.throwSpecs(specs, {
    throwOpts: opts.throw || null,
    reduced: reducedMotion(),
    validate: function(readings){
      return combineReadings(plan, specs, readings).reject;
    }
  }, {
    onProgress: function(settled, total){
      if(token !== rollToken) return;
      var txt = total > 1
        ? plan.formula + " · " + settled + " dadi fermi su " + total
        : plan.formula;
      $("#rollDetail").textContent = txt;
      if(useOverlay) $("#diceOverlayDetail").textContent = txt;
    },
    onDone: function(readings){
      var combined = combineReadings(plan, specs, readings);
      finish(combined.values, specs);
    }
  });
  if(!thrown){
    var values2 = plan.logical.map(function(d){ return rollDie(d.sides); });
    finish(values2, null);
  }
  return null;
}
/* 2.1.0: vista essenziale dei dadi. Impostazioni (finitura oltre il
   selettore) e cronologia si nascondono indipendentemente; la scelta
   è ricordata tra riavvii (localStorage, chiavi separate) e non tocca le altre finestre.
   Nel pannello Dadi staccato si parte dall'essenziale. */
function diceUiKey(){
  return "braciere-dice-ui-" + (window.__BRACIERE_PANEL_MODE__ === "dadi" ? "panel" : "main");
}
function diceUiPref(){
  try{
    var raw = window.localStorage.getItem(diceUiKey());
    if(raw){
      var p = JSON.parse(raw);
      if(p && typeof p === "object")
        return { settings: p.settings !== false,
                 history: p.history !== false };
    }
  }catch(e){}
  return window.__BRACIERE_PANEL_MODE__ === "dadi"
    ? { settings:false, history:false }
    : { settings:true, history:true };
}
function applyDiceUi(){
  var pref = diceUiPref();
  var sc = $("#diceSettingsCard"), hc = $("#diceHistoryCard");
  if(sc) sc.hidden = !pref.settings;
  if(hc) hc.hidden = !pref.history;
  var st = $("#diceSettingsToggle"), ht = $("#diceHistoryToggle");
  if(st){
    st.textContent = pref.settings ? "Nascondi impostazioni" : "Mostra impostazioni";
    st.setAttribute("aria-expanded", pref.settings ? "true" : "false");
  }
  if(ht){
    ht.textContent = pref.history ? "Nascondi cronologia" : "Mostra cronologia";
    ht.setAttribute("aria-expanded", pref.history ? "true" : "false");
  }
  document.body.setAttribute("data-dice-essential",
    (!pref.settings && !pref.history) ? "1" : "0");
  try{
    var f = window.localStorage.getItem(diceUiKey() + "-filter");
    if(f === "importanti" || f === "tutte") historyFilter = f;
  }catch(e){}
  if(Dice3D.resize) Dice3D.resize();
  renderHistory();
}
function toggleDiceUi(which){
  var pref = diceUiPref();
  pref[which] = !pref[which];
  try{ window.localStorage.setItem(diceUiKey(), JSON.stringify(pref)); }catch(e){}
  applyDiceUi();
}
function diceStageVisible(){
  var el = $("#diceStage3d");
  if(!el || $("#tab-dadi").hidden) return false;
  var r = el.getBoundingClientRect();
  return r.width > 40 && r.height > 40;
}
function beginRollUI(formula, rollName){
  var inDiceTab = diceStageVisible();
  var useOverlay = !inDiceTab;
  hideToast();
  if(useOverlay) openDiceOverlay(formula, rollName);
  else closeDiceOverlay(true);
  /* durante il volo il totale non esiste ancora: si legge a dadi fermi */
  $("#rollLabel").textContent = rollName
    ? rollName + " — rotolano…" : "Rotolano…";
  $("#rollDetail").textContent = formula;
  return useOverlay;
}
function showFallbackFace(entry){
  var face = $("#dieFace");
  var reduced = reducedMotion();
  clearInterval(rollAnimTimer);
  face.hidden = false;
  face.classList.remove("rolling");
  void face.offsetWidth;
  if(!reduced){
    face.classList.add("rolling");
    var ticks = 0;
    rollAnimTimer = setInterval(function(){
      face.textContent = 1 + Math.floor(Math.random()*20);
      if(++ticks >= 7){ clearInterval(rollAnimTimer); face.textContent = entry.total; }
    }, 55);
  }else{
    face.textContent = entry.total;
  }
}
function revealRoll(entry, useOverlay){
  var tag = entry.nat === 20 ? ' <span class="crit">· 20 naturale!</span>'
          : entry.nat === 1  ? ' <span class="fumble">· 1 naturale</span>' : "";
  $("#rollLabel").innerHTML = esc(rollTitle(entry)) + " — <b>" + entry.total + "</b>" + tag;
  $("#rollDetail").textContent =
    (entry.name && entry.name !== entry.label ? entry.label + "  ·  " : "") +
    entry.formula + "  ·  " + entry.detail;
  $("#lastRoll").hidden = false;
  $("#lastRollN").textContent = entry.total;
  $("#lastRollL").textContent = rollTitle(entry);
  renderHistory();
  if(typeof renderTokenQuick === "function") renderTokenQuick();
  if(useOverlay){
    $("#diceOverlayN").textContent = entry.total;
    $("#diceOverlayLabel").textContent = rollTitle(entry) +
      (entry.nat===20 ? " · 20 naturale!" : entry.nat===1 ? " · 1 naturale" : "");
    $("#diceOverlayDetail").textContent = entry.formula + " · " + entry.detail;
    clearTimeout(openDiceOverlay._t);
    openDiceOverlay._t = setTimeout(function(){ closeDiceOverlay(false); }, 6500);
    return;
  }
  $("#toastN").textContent = entry.total;
  $("#toastLabel").textContent = rollTitle(entry) + (entry.nat===20 ? " · 20 naturale!" : entry.nat===1 ? " · 1 naturale" : "");
  $("#toastDetail").textContent = entry.formula + " · " + entry.detail;
  var toast = $("#rollToast");
  toast.hidden = false;
  requestAnimationFrame(function(){ toast.classList.add("show"); });
  clearTimeout(revealRoll._t);
  revealRoll._t = setTimeout(hideToast, 6500);
}
function openDiceOverlay(formula, rollName){
  if(Dice3D.ensure) Dice3D.ensure();
  var overlay = $("#diceOverlay");
  $("#diceOverlaySlot").appendChild($("#diceCanvasWrap"));
  $("#diceOverlayN").textContent = "…";
  $("#diceOverlayLabel").textContent = rollName
    ? rollName + " — rotolano…" : "Rotolano…";
  $("#diceOverlayDetail").textContent = formula || "";
  overlay.hidden = false;
  clearTimeout(openDiceOverlay._t);
  Dice3D.resize();
}
function closeDiceOverlay(immediate){
  var overlay = $("#diceOverlay");
  if(overlay.hidden && !immediate) return;
  overlay.hidden = true;
  clearTimeout(openDiceOverlay._t);
  var stage = $("#diceStage3d");
  stage.insertBefore($("#diceCanvasWrap"), $("#dieFace"));
  Dice3D.resize();
}
function hideToast(){
  var toast = $("#rollToast");
  toast.classList.remove("show");
  setTimeout(function(){ if(!toast.classList.contains("show")) toast.hidden = true; }, 270);
}

