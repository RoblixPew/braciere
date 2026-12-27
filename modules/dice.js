/* GENERATO da tools/extract.js — non modificare a mano.
   I blocchi marcati [verbatim] sono copiati carattere per carattere da
   ts-spaces/braciere/index.html; header/footer sono il confine del modulo. */
"use strict";
/* dice: formule, piano di tiro, lettura fisica -> valori logici, totale.
   Dipendenze iniettabili via configure(): state (solo state.adv), uid,
   DiceEngine.getShape (solo per le etichette delle facce). Il fallback di
   getShape genera facce 1..N: nel browser il motore vero può ordinare le
   facce diversamente, ma le etichette restano una permutazione di 1..N. */
const _core = require("./core.js");
var uid = _core.uid;
var STANDARD_DICE = _core.STANDARD_DICE;
var state = { adv: "normale" };
var DiceEngine = {
  getShape: function (sides) {
    var faces = [];
    for (var v = 1; v <= sides; v++) faces.push({ value: v });
    return { faces: faces };
  }
};
function configure(deps) {
  if (!deps) return;
  if (deps.state) state = deps.state;
  if (deps.uid) uid = deps.uid;
  if (deps.DiceEngine) DiceEngine = deps.DiceEngine;
}

/* [verbatim] rollDie — index.html:5003 */
function rollDie(sides){ return 1 + Math.floor(Math.random()*sides); }

/* [verbatim] parseFormula — index.html:5004 */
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

/* [verbatim] isSingleD20 — index.html:5037 */
function isSingleD20(terms){
  var dice = terms.filter(function(t){ return t.sides; });
  return dice.length === 1 && dice[0].n === 1 && dice[0].sides === 20 &&
         dice[0].sign === 1 && !dice[0].keepMode;
}

/* [verbatim] planRoll — index.html:5047 */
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

/* [verbatim] physicalSpecsFor — index.html:5067 */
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

/* [verbatim] combineReadings — index.html:5108 */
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

/* [verbatim] entryFromValues — index.html:5139 */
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

/* [verbatim] specStatesFor — index.html:5194 */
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

/* [verbatim] cleanRollName — index.html:5210 */
function cleanRollName(v){
  return String(v == null ? "" : v)
    .replace(/<[^>]*>/g, " ")
    .replace(/[\u0000-\u001f\u007f<>]/g, " ")
    .replace(/\s+/g, " ").trim().slice(0, 80);
}

/* [verbatim] rollTitle — index.html:5216 */
function rollTitle(entry){
  return (entry && entry.name) ? entry.name : (entry ? entry.label : "");
}

module.exports = { configure: configure, rollDie: rollDie, parseFormula: parseFormula, isSingleD20: isSingleD20, planRoll: planRoll, physicalSpecsFor: physicalSpecsFor, combineReadings: combineReadings, entryFromValues: entryFromValues, specStatesFor: specStatesFor, cleanRollName: cleanRollName, rollTitle: rollTitle };
