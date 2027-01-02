/* GENERATO da tools/extract.js — non modificare a mano.
   I blocchi marcati [verbatim] sono copiati carattere per carattere da
   dist/braciere.html; header/footer sono il confine del modulo. */
"use strict";
/* combat: iniziativa/turni, HP, totali di abilità/TS.
   Lo stato è iniettato con configure({state}); gli effetti UI del
   sorgente (save/render/toast/selezione) sono stub sostituibili via
   configure({hooks:{...}}): di default non fanno nulla, così la logica
   di combattimento è testabile senza DOM. window è un oggetto locale. */
const _core = require("./core.js");
const _state = require("./state.js");
var clamp = _core.clamp, uid = _core.uid, CAPS = _core.CAPS;
var SKILLS = _core.SKILLS;
var statMod = _state.statMod, profBonus = _state.profBonus;
var numField = _state.numField, capReached = _state.capReached;
var state = null;
var window = {};
var selectedTokenRef = null;
var _hooks = {};
function _hook(name) {
  return function () {
    if (_hooks[name]) return _hooks[name].apply(null, arguments);
  };
}
var save = _hook("save"), renderTokens = _hook("renderTokens");
var renderInitiative = _hook("renderInitiative");
var renderCharChips = _hook("renderCharChips");
var renderTokenQuick = _hook("renderTokenQuick");
var updateDerived = _hook("updateDerived");
var showGlobalToast = _hook("showGlobalToast");
var selectCharacter = _hook("selectCharacter");
var centerOnToken = _hook("centerOnToken");
function configure(deps) {
  if (!deps) return;
  if (deps.state) state = deps.state;
  if (deps.hooks) _hooks = deps.hooks;
  if ("selectedTokenRef" in deps) selectedTokenRef = deps.selectedTokenRef;
}

/* [verbatim] sortedInitiative — index.html:18380 */
function sortedInitiative(){
  var entries = (state.initiative && Array.isArray(state.initiative.entries))
    ? state.initiative.entries : [];
  return entries.slice().sort(function(a,b){
    return b.init - a.init ||
      String(a.name || "").localeCompare(String(b.name || ""), "it");
  });
}

/* [verbatim] removeInitiativeEntries — index.html:18391 */
function removeInitiativeEntries(pred){
  var order = sortedInitiative();
  var activeIdx = order.map(function(e){ return e.id; })
    .indexOf(state.initiative.activeId);
  var removedActive = activeIdx >= 0 && pred(order[activeIdx]);
  var successor = null, wrapped = false;
  if(removedActive){
    for(var i = activeIdx + 1; i < order.length; i++)
      if(!pred(order[i])){ successor = order[i]; break; }
    if(!successor)
      for(var j = 0; j < activeIdx; j++)
        if(!pred(order[j])){ successor = order[j]; wrapped = true; break; }
  }
  state.initiative.entries = state.initiative.entries.filter(function(e){
    return !pred(e);
  });
  if(removedActive){
    state.initiative.activeId = successor ? successor.id : null;
    if(successor && wrapped)
      state.initiative.round = Math.min(9999, (state.initiative.round || 1) + 1);
  }else if(!state.initiative.entries.some(function(e){
             return e.id === state.initiative.activeId; })){
    var rest = sortedInitiative();
    state.initiative.activeId = rest.length ? rest[0].id : null;
  }
}

/* [verbatim] upsertInitiative — index.html:18417 */
function upsertInitiative(c, total){
  var e = state.initiative.entries.filter(function(x){ return x.charId === c.id; })[0];
  if(e){ e.init = total; e.name = c.name; }
  else if(capReached(state.initiative.entries, CAPS.initiative, "ingressi in iniziativa")){
    return null;
  }else{
    e = { id:uid(), charId:c.id, name:c.name, init:total,
          hp:c.hp, hpMax:c.hpMax, ac:c.ac };
    state.initiative.entries.push(e);
  }
  if(!state.initiative.activeId) state.initiative.activeId = e.id;
  return e;
}

/* [verbatim] nextTurn — index.html:18576 */
function nextTurn(){
  var order = sortedInitiative();
  if(!order.length){
    showGlobalToast("Nessuno in iniziativa: tira per il gruppo o aggiungi un avversario prima di passare il turno.", true);
    return;
  }
  var idx = order.map(function(e){ return e.id; }).indexOf(state.initiative.activeId);
  var hadActive = idx >= 0;
  idx++;
  if(idx >= order.length){ idx = 0; state.initiative.round = Math.min(9999, (state.initiative.round || 1) + 1); }
  /* condizioni a scadenza: scalano a fine turno di chi le subisce
     (solo se un turno era davvero attivo) */
  var prev = hadActive ? order[(idx - 1 + order.length) % order.length] : null;
  if(prev && prev.condRounds){
    var prevEnt = prev.charId
      ? state.characters.filter(function(x){ return x.id === prev.charId; })[0]
      : prev.creatureId
        ? state.creatures.filter(function(x){ return x.id === prev.creatureId; })[0]
        : null;
    var expiredConds = [];
    Object.keys(prev.condRounds).forEach(function(cn){
      if(prev.condRounds[cn] > 0){
        prev.condRounds[cn]--;
        if(prev.condRounds[cn] <= 0){
          expiredConds.push(cn);
          delete prev.condRounds[cn];
          if(prevEnt && prevEnt.conditions)
            prevEnt.conditions = prevEnt.conditions.filter(function(x){
              return x !== cn;
            });
        }
      }
    });
    if(expiredConds.length){
      showGlobalToast("Condizione scaduta per " +
        (prevEnt ? prevEnt.name : prev.name) + ": " +
        expiredConds.join(", ") + ".");
      renderTokens();
    }
  }
  var e = order[idx];
  state.initiative.activeId = e.id;
  e.react = false; /* reazione ricaricata */
  if(e.legMax) e.leg = e.legMax; /* azioni leggendarie ricaricate */
  if(Array.isArray(state.effects) && state.effects.length){
    var expired = [];
    state.effects.forEach(function(ef){ ef.turns--; if(ef.turns <= 0) expired.push(ef.name); });
    state.effects = state.effects.filter(function(ef){ return ef.turns > 0; });
    if(expired.length)
      showGlobalToast("Effetto scaduto: " + expired.join(", ") + ".");
    if(typeof window.__braciereRenderEffects === "function")
      window.__braciereRenderEffects();
  }
  save(); renderInitiative();
  if(e.charId){
    var c = state.characters.filter(function(x){ return x.id === e.charId; })[0];
    if(c){ selectCharacter(c.id, false); centerOnToken(c); }
  }else if(e.creatureId){
    var cr = state.creatures.filter(function(x){ return x.id === e.creatureId; })[0];
    if(cr){
      if(typeof selectedTokenRef !== "undefined")
        selectedTokenRef = { kind:"creature", id:cr.id };
      renderTokens(); centerOnToken(cr);
    }
  }
}

/* [verbatim] applyHp — index.html:21155 */
function applyHp(kind, obj, delta){
  if(!isFinite(delta)) return;
  var hpBefore = numField(obj.hp, 0);
  obj.hp = clamp(hpBefore + delta, 0, obj.hpMax);
  var dealt = hpBefore - obj.hp;
  if(dealt > 0 && obj.conc){
    /* cockpit: TS concentrazione CD max(10, metà danno). Primo
     * consumatore del ponte Rust (pivot 5.0): stessa formula nel core,
     * fallback JS identico se il ponte non c'è (flag/WASM assente). */
    var dc = (window.BraciereBridge &&
        typeof window.BraciereBridge.concentrationDc === "function")
      ? window.BraciereBridge.concentrationDc(dealt)
      : Math.max(10, Math.floor(dealt / 2));
    window.__bracierePendingConc = { kind:kind, id:obj.id, dc:dc };
    showGlobalToast(obj.name + " subisce " + dealt + " danni mentre si " +
      "concentra su «" + obj.conc + "»: TS su COS CD " + dc +
      " o perde la concentrazione. Pulsante nella barra pedina per tirare.");
  }
  if(obj.hp <= 0 && obj.conc){
    obj.conc = "";
    if(window.__bracierePendingConc &&
       window.__bracierePendingConc.id === obj.id)
      window.__bracierePendingConc = null;
  }
  if(kind === "creature"){
    state.initiative.entries.forEach(function(en){
      if(en.creatureId === obj.id){ en.hp = obj.hp; en.hpMax = obj.hpMax; }
    });
  }
  save(); renderTokens(); renderInitiative();
  if(kind === "char"){
    renderCharChips();
    if(obj.id === state.selectedId) updateDerived();
  }
  renderTokenQuick();
}

/* [verbatim] lastDamageRoll — index.html:21191 */
function lastDamageRoll(){
  var found = (state.history || []).filter(function(h){
    return h && h.kind !== "iniziativa" &&
      !/^iniziativa\b/i.test(String(h.label || ""));
  })[0];
  return found || null;
}

/* [verbatim] lastRollTotal — index.html:21198 */
function lastRollTotal(){
  var h = lastDamageRoll();
  return h ? h.total : null;
}

/* [verbatim] skillTotal — index.html:17113 */
function skillTotal(c, name){
  var sk = SKILLS.filter(function(s){ return s[0] === name; })[0];
  return statMod(c.stats[sk[1]]) + (c.skillProf[name] ? profBonus(c.level) : 0);
}

/* [verbatim] saveTotal — index.html:17117 */
function saveTotal(c, k){
  return statMod(c.stats[k]) + (c.saveProf[k] ? profBonus(c.level) : 0);
}

module.exports = { configure: configure, sortedInitiative: sortedInitiative, removeInitiativeEntries: removeInitiativeEntries, upsertInitiative: upsertInitiative, nextTurn: nextTurn, applyHp: applyHp, lastDamageRoll: lastDamageRoll, lastRollTotal: lastRollTotal, skillTotal: skillTotal, saveTotal: saveTotal };
