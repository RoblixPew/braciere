/* ================= SESSIONE: condizioni e iniziativa ================= */
function renderConditions(){
  if(!isShown($("#tab-schede"))) return;
  var c = selected(), box = $("#condChips");
  if(!box) return;
  box.innerHTML = CONDITIONS.map(function(cond){
    var on = c.conditions.indexOf(cond) >= 0;
    return '<button type="button" class="cond-chip" data-condition="' + esc(cond) +
      '" aria-pressed="' + (on ? "true" : "false") + '">' + esc(cond) + "</button>";
  }).join("");
}
function sortedInitiative(){
  var entries = (state.initiative && Array.isArray(state.initiative.entries))
    ? state.initiative.entries : [];
  return entries.slice().sort(function(a,b){
    return b.init - a.init ||
      String(a.name || "").localeCompare(String(b.name || ""), "it");
  });
}
/* Rimozione dall'iniziativa: se esce chi ha il turno, passa al
   successore nell'ordine (con giro di round se era l'ultimo),
   mai di nuovo al primo che ha già giocato. */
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
function renderInitiative(){
  if(!isShown($("#tab-sessione"))) return;
  var list = $("#initList");
  if(!list) return;
  $("#roundBadge").textContent = "Round " + state.initiative.round;
  var entries = sortedInitiative();
  $("#initEmpty").hidden = entries.length > 0;
  list.innerHTML = entries.map(function(e){
    var c = e.charId
      ? state.characters.filter(function(x){ return x.id === e.charId; })[0] : null;
    var cr = e.creatureId
      ? state.creatures.filter(function(x){ return x.id === e.creatureId; })[0] : null;
    var ent = c || cr;
    var name = ent ? ent.name : e.name;
    var hp = ent ? ent.hp : e.hp, hpMax = ent ? ent.hpMax : e.hpMax;
    var ac = ent ? ent.ac : e.ac;
    var conds = ent && ent.conditions && ent.conditions.length
      ? ' · <span class="cond">' + ent.conditions.map(function(cn){
          var r = e.condRounds && e.condRounds[cn];
          return esc(cn) + (r ? " (" + r + " round)" : "");
        }).join(", ") + "</span>" : "";
    var hidden = ent ? ent.visible === false : e.visible === false;
    var concTag = ent && ent.conc
      ? ' · <span class="cond">concentrazione: ' + esc(ent.conc) + "</span>" : "";
    var counters = '<span class="init-counters">' +
      '<button type="button" class="mini" data-init-react="' + esc(e.id) +
        '" aria-pressed="' + (e.react ? "true" : "false") +
        '" title="Reazione ' + (e.react ? "usata" : "disponibile") +
        ' (si ricarica a inizio turno)">Reaz.</button>' +
      (cr
        ? '<button type="button" class="mini" data-init-leg="' + esc(e.id) +
            '" title="Azioni leggendarie rimaste (tocca per usarne una, si ricaricano a inizio turno; tasto destro o Alt+clic per impostare il massimo)">Leg. ' +
            (e.leg || 0) + "/" + (e.legMax || 0) + "</button>" +
          '<button type="button" class="mini" data-init-res="' + esc(e.id) +
            '" title="Resistenze leggendarie rimaste (tocca per usarne una)">Res. ' +
            (e.res || 0) + "</button>"
        : "") + "</span>";
    var active = e.id === state.initiative.activeId;
    return '<li class="init-row' + (active ? " active" : "") +
      (hp <= 0 ? " defeated" : "") + '"' +
      (ent ? ' style="--tc:' + esc(ent.color) + '"' : "") + ">" +
      '<span class="score" title="Iniziativa">' + e.init + "</span>" +
      '<button type="button" class="who" data-init-select="' + esc(e.id) + '">' +
        '<span class="nm">' + esc(name) + (active ? " · turno" : "") +
        (hp <= 0 ? (c ? " · a terra" : " · sconfitto") : "") + "</span>" +
        '<span class="sub">' + hp + "/" + hpMax + " PV · CA " + ac + conds + concTag +
        (hidden ? ' · <span class="hidden-tag">nascosto ai giocatori</span>' : "") +
        "</span>" +
      "</button>" +
      counters +
      (c ? "" :
        '<button type="button" class="mini" data-init-hp="-1" data-id="' + esc(e.id) +
          '" aria-label="Togli 1 punto vita a ' + esc(name) + '">−</button>' +
        '<button type="button" class="mini" data-init-hp="1" data-id="' + esc(e.id) +
          '" aria-label="Aggiungi 1 punto vita a ' + esc(name) + '">+</button>') +
      '<button type="button" class="mini" data-init-remove="' + esc(e.id) +
        '" aria-label="Togli ' + esc(name) + ' dall\'iniziativa">×</button>' +
      "</li>";
  }).join("");
}
function centerOnToken(c){
  var vp = $("#mapViewport");
  if(!vp.clientWidth) return;
  view.ox = vp.clientWidth/2 - c.token.x*view.scale;
  view.oy = vp.clientHeight/2 - c.token.y*view.scale;
  view.userMoved = true;
  clampView(); positionTokens(); drawMap();
}
function rollGroupInitiative(throwOpts, participants, label){
  if(!participants){
    if(!state.characters.length) return;
    participants = state.characters.map(function(c){
      return { kind:"char", obj:c, mod:statMod(c.stats.DES) };
    });
    label = label || "Iniziativa del gruppo";
  }
  if(!participants.length){
    showGlobalToast("Nessun partecipante per l'iniziativa.", true);
    return;
  }
  label = label || "Iniziativa";
  var hadActiveTurn = !!(state.initiative.activeId &&
    state.initiative.entries.length);
  var token = ++rollToken;
  rollInFlight = true;
  setRollNameField(label);
  var useOverlay = beginRollUI("1d20+DES ciascuno", label);
  function finish(raws, specs){
    if(token !== rollToken) return;
    rollInFlight = false;
    var rolls = participants.map(function(p, i){
      var total = raws[i] + p.mod;
      if(p.kind === "creature" && typeof upsertCreatureInitiative === "function")
        upsertCreatureInitiative(p.obj, total);
      else upsertInitiative(p.obj, total);
      return { c:p.obj, raw:raws[i], mod:p.mod, total:total };
    });
    /* Nuovo incontro: round 1 e turno al primo. Aggiunta a metà
       combattimento (spawn): round e turno corrente restano. */
    var order = sortedInitiative();
    if(!hadActiveTurn){
      state.initiative.round = 1;
      state.initiative.activeId = order.length ? order[0].id : null;
    }else if(!order.some(function(e){ return e.id === state.initiative.activeId; })){
      state.initiative.activeId = order.length ? order[0].id : null;
    }
    var entry = {
      id: uid(), time: Date.now(), label: label, name: cleanRollName(label),
      important: false, kind: "iniziativa",
      formula: "1d20+DES ciascuno",
      detail: rolls.map(function(r){
        return r.c.name.split(" ")[0] + " " + r.total + " (" + r.raw + fmtMod(r.mod) + ")";
      }).join(" · "),
      total: Math.max.apply(null, rolls.map(function(r){ return r.total; })),
      nat: null,
      dice: rolls.map(function(r){ return { sides:20, value:r.raw, sign:1, state:"" }; })
    };
    state.history.unshift(entry);
    state.history = state.history.slice(0,60);
    save(); renderInitiative();
    if(specs){
      Dice3D.markResults(specs.map(function(sp){
        return { state:"", crit:raws[sp.logical]===20, fumble:raws[sp.logical]===1 };
      }));
    }
    revealRoll(entry, useOverlay);
  }
  if(!Dice3D.available()){
    finish(participants.map(function(){ return rollDie(20); }), null);
    return;
  }
  var logical = participants.map(function(){ return { sides:20, sign:1 }; });
  var specs = physicalSpecsFor(logical);
  var thrown = Dice3D.throwSpecs(specs, {
    throwOpts: throwOpts || null, reduced: reducedMotion()
  }, {
    onProgress: function(settled, total){
      if(token !== rollToken) return;
      var txt = "1d20+DES ciascuno · " + settled + " dadi fermi su " + total;
      $("#rollDetail").textContent = txt;
      if(useOverlay) $("#diceOverlayDetail").textContent = txt;
    },
    onDone: function(readings){ finish(readings, specs); }
  });
  if(!thrown) finish(participants.map(function(){ return rollDie(20); }), null);
}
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
function rerollLast(throwOpts){
  var h = state.history[0];
  var opts = throwOpts ? { throw:throwOpts } : {};
  if(h && parseFormula(h.formula)){
    opts.name = h.name || "";
    if(h.kind === "iniziativa") opts.kind = "iniziativa";
    doRoll(h.formula, h.label, opts);
  }
  else doRoll("1d20", "d20", opts);
}

