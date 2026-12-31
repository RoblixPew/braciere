/* ---------- pannello rapido pedina selezionata ---------- */
function renderTokenQuick(){
  if(!isShown($("#mapPanel"))) return;
  var box = $("#tokenQuick");
  if(!box) return;
  var sel = selectedEntity();
  if(!sel){ box.hidden = true; return; }
  var o = sel.obj;
  box.hidden = false;
  $("#tokenQuickName").textContent = o.name;
  $("#tokenQuickHp").textContent = o.hp + "/" + o.hpMax + " PV · CA " + o.ac +
    (o.hp <= 0 ? (sel.kind === "char" ? " · a terra" : " · sconfitto") : "") +
    (o.visible === false ? " · nascosta ai giocatori" : "");
  $("#tokenQuickVis").textContent = o.visible === false ? "Mostra ai giocatori" : "Nascondi ai giocatori";
  var concBtn = $("#tokenQuickConc");
  if(concBtn){
    concBtn.setAttribute("aria-pressed", o.conc ? "true" : "false");
    concBtn.textContent = o.conc ? "Concentrazione: " + o.conc : "Concentrazione";
  }
  var concRoll = $("#tokenQuickConcRoll");
  if(concRoll){
    var pending = window.__bracierePendingConc;
    concRoll.hidden = !(pending && pending.id === o.id);
    if(pending && pending.id === o.id)
      concRoll.textContent = "Tira TS concentrazione (CD " + pending.dc + ")";
  }
  $("#tokenQuickRemove").hidden = sel.kind !== "creature";
  var last = lastRollTotal();
  var btn = $("#tokenQuickLast");
  btn.disabled = last == null;
  btn.textContent = last == null ? "Applica ultimo tiro" : "Applica ultimo tiro (" + last + ")";
}

/* Barra pedina selezionata (danno/cura/visibilità/condizioni):
   cablata a parte e in modo idempotente, così funziona in finestra
   principale e in ogni pannello staccato anche se un altro blocco
   di eventi dovesse fallire. */
function bindTokenQuickEvents(){
  var showHidden = $("#showHiddenBtn");
  if(showHidden && !showHidden.dataset.bound){
    showHidden.dataset.bound = "1";
    showHidden.addEventListener("click", function(){
      var n = 0;
      (state.creatures || []).forEach(function(cr){
        if(cr.visible === false){ cr.visible = true; n++; }
      });
      if(n){
        save(); renderTokens(); renderInitiative();
        publishPlayerSnapshot(true);
        showGlobalToast(n === 1
          ? "Pedina mostro mostrata ai giocatori."
          : n + " pedine mostro mostrate ai giocatori.");
      }
    });
  }
  var dmg = $("#tokenQuickDamage");
  if(!dmg || dmg.dataset.bound) return;
  dmg.dataset.bound = "1";
  var condSel = $("#tokenQuickCond");
  if(condSel && !condSel.options.length){
    condSel.innerHTML = CONDITIONS.map(function(c){
      return '<option value="' + esc(c) + '">' + esc(c) + "</option>";
    }).join("");
  }
  var condBtn = $("#tokenQuickCondBtn");
  if(condBtn) condBtn.addEventListener("click", function(){
    var sel = selectedEntity(); if(!sel || !condSel) return;
    var cond = condSel.value;
    if(!Array.isArray(sel.obj.conditions)) sel.obj.conditions = [];
    var at = sel.obj.conditions.indexOf(cond);
    if(at >= 0) sel.obj.conditions.splice(at, 1);
    else sel.obj.conditions.push(cond);
    showGlobalToast(cond + (at >= 0 ? " tolta a " : " applicata a ") + sel.obj.name + ".");
    save(); renderTokens(); renderInitiative(); renderTokenQuick();
    if(sel.kind === "char" && sel.obj.id === state.selectedId)
      renderConditions();
  });
  var concBtn2 = $("#tokenQuickConc");
  if(concBtn2) concBtn2.addEventListener("click", function(){
    var sel = selectedEntity(); if(!sel) return;
    if(sel.obj.conc){
      showGlobalToast(sel.obj.name + " smette di concentrarsi su «" +
        sel.obj.conc + "».");
      sel.obj.conc = "";
      if(window.__bracierePendingConc &&
         window.__bracierePendingConc.id === sel.obj.id)
        window.__bracierePendingConc = null;
    }else{
      sel.obj.conc = "incantesimo";
      showGlobalToast(sel.obj.name + " ora mantiene la concentrazione: " +
        "se subisce danni, Braciere ricorda il TS (CD max(10, metà danno)).");
    }
    save(); renderTokens(); renderTokenQuick();
  });
  var concRoll2 = $("#tokenQuickConcRoll");
  if(concRoll2) concRoll2.addEventListener("click", function(){
    var sel = selectedEntity();
    var pending = window.__bracierePendingConc;
    if(!sel || !pending || pending.id !== sel.obj.id) return;
    var bonus = 0;
    if(sel.kind === "char" && typeof saveTotal === "function")
      bonus = saveTotal(sel.obj, "COS");
    var name = sel.obj.name.split(" ")[0] + " — concentrazione (CD " +
      pending.dc + ")";
    window.__bracierePendingConc = null;
    doRoll("1d20" + (bonus ? fmtMod(bonus) : ""), name, { name:name },
      function(entry){
        if(entry.total >= pending.dc)
          showGlobalToast(sel.obj.name + " mantiene la concentrazione (" +
            entry.total + " contro CD " + pending.dc + ").");
        else{
          sel.obj.conc = "";
          save(); renderTokens(); renderTokenQuick();
          showGlobalToast(sel.obj.name + " perde la concentrazione (" +
            entry.total + " contro CD " + pending.dc + ").", true);
        }
      });
    renderTokenQuick();
  });
/* pedina selezionata: danno/cura rapidi */
function quickAmount(){
  return Math.max(0, intOr($("#tokenQuickAmount").value, 0));
}
$("#tokenQuickDamage").addEventListener("click", function(){
  var sel = selectedEntity(); if(!sel) return;
  if(!quickAmount()){
    showGlobalToast("Quantità 0: nessun danno applicato a " + sel.obj.name + ".", true);
    return;
  }
  applyHp(sel.kind, sel.obj, -quickAmount());
});
$("#tokenQuickHeal").addEventListener("click", function(){
  var sel = selectedEntity(); if(!sel) return;
  if(!quickAmount()){
    showGlobalToast("Quantità 0: nessuna cura applicata a " + sel.obj.name + ".", true);
    return;
  }
  applyHp(sel.kind, sel.obj, quickAmount());
});
$("#tokenQuickLast").addEventListener("click", function(){
  var sel = selectedEntity(), last = lastRollTotal();
  if(!sel) return;
  if(last == null){
    showGlobalToast("Nessun tiro danni da applicare: i tiri di iniziativa non contano come danno.", true);
    return;
  }
  applyHp(sel.kind, sel.obj, -Math.max(0, last));
});
$("#tokenQuickVis").addEventListener("click", function(){
  var sel = selectedEntity(); if(!sel) return;
  sel.obj.visible = sel.obj.visible === false ? true : false;
  save(); renderTokens(); renderInitiative(); renderTokenQuick();
});
$("#tokenQuickRemove").addEventListener("click", function(){
  var sel = selectedEntity();
  if(!sel || sel.kind !== "creature") return;
  confirmDialog("Togliere " + sel.obj.name + " dalla mappa?",
    "La pedina e il suo ingresso in iniziativa verranno rimossi. La scheda mostro resta.",
    "Togli pedina").then(function(ok){
      if(!ok) return;
      removeInitiativeEntries(function(en){ return en.creatureId === sel.obj.id; });
      state.creatures = state.creatures.filter(function(c){ return c.id !== sel.obj.id; });
      selectedTokenRef = { kind:"char", id:state.selectedId };
      save(); renderTokens(); renderInitiative(); renderMonsterChips(); renderTokenQuick();
    });
});
var sheetLast = $("#applyLastRollBtn");
if(sheetLast) sheetLast.addEventListener("click", function(){
  var last = lastRollTotal();
  if(last == null){
    showGlobalToast("Nessun tiro danni da applicare: i tiri di iniziativa non contano come danno.", true);
    return;
  }
  var c = selected();
  applyHp("char", c, -Math.max(0, last));
  renderCharChips();
});
}

/* ---------- mostri ---------- */
var CR_XP = [
  [0,10],[0.125,25],[0.25,50],[0.5,100],[1,200],[2,450],[3,700],[4,1100],
  [5,1800],[6,2300],[7,2900],[8,3900],[9,5000],[10,5900],[11,7200],[12,8400],
  [13,10000],[14,11500],[15,13000],[16,15000],[17,18000],[18,20000],[19,22000],
  [20,25000],[21,33000],[22,41000],[23,50000],[24,62000],[25,75000],[26,90000],
  [27,105000],[28,120000],[29,135000],[30,155000]
];
function crValue(cr){
  var s = String(cr == null ? "1" : cr).trim();
  var m = s.match(/^(\d+)\s*\/\s*(\d+)$/);
  if(m) return +m[2] > 0 ? clamp((+m[1]) / (+m[2]), 0, 30) : 1;
  if(!/^\d+([.,]\d+)?$/.test(s)) return 1;
  var v = parseFloat(s.replace(",", "."));
  return isFinite(v) ? clamp(v, 0, 30) : 1;
}
function crXp(cr){
  var v = crValue(cr), best = CR_XP[0];
  CR_XP.forEach(function(row){ if(Math.abs(row[0] - v) < Math.abs(best[0] - v)) best = row; });
  return best[1];
}
function selectedMonster(){
  return state.monsters.filter(function(m){ return m.id === state.selectedMonsterId; })[0] ||
         state.monsters[0] || null;
}
function setMonsterStatus(msg, isErr){
  var el = $("#monsterStatus");
  if(el){ el.textContent = msg || ""; el.classList.toggle("err", !!isErr); }
  if(msg && (isErr || $("#tab-mostri").hidden)) showGlobalToast(msg, isErr);
}
function renderMonsterChips(){
  if(!isShown($("#tab-mostri"))) return;
  var box = $("#monsterChips");
  if(!box) return;
  if(!state.monsters.length){
    box.innerHTML = '<span class="recent-empty">Nessun mostro: creane uno con «Nuovo mostro».</span>';
    return;
  }
  box.innerHTML = state.monsters.map(function(m){
    var onTable = state.creatures.filter(function(c){ return c.monsterId === m.id; }).length;
    return '<button type="button" class="tchip' +
      (m.id === state.selectedMonsterId ? " selected" : "") +
      '" data-monster="' + esc(m.id) + '" style="--tc:' + esc(m.color) + ';padding-right:12px">' +
      '<span class="avatar">' + esc((m.name || "?").trim().charAt(0).toUpperCase()) + "</span>" +
      esc(m.name) + ' <span style="color:var(--muted);font-size:12px">GS ' + esc(m.cr) +
      (onTable ? " · " + onTable + " in mappa" : "") + "</span></button>";
  }).join("");
}
function buildMonsterRows(){
  $("#mStats").innerHTML = STATS.map(function(s){
    return '<div class="stat"><div class="sn">' + s.k + " · " + s.name + "</div>" +
      '<button type="button" class="mod" data-mroll-stat="' + s.k +
      '" title="Prova di ' + s.name + '">+0</button>' +
      '<input type="number" min="1" max="30" step="1" data-mstat="' + s.k +
      '" aria-label="Punteggio di ' + s.name + ' del mostro"></div>';
  }).join("");
  $("#mSaves").innerHTML = STATS.map(function(s){
    return '<div class="roll-row">' +
      '<button type="button" class="prof-dot" data-msave-prof="' + s.k +
      '" aria-pressed="false" aria-label="Competenza del mostro nel tiro salvezza su ' +
      s.name + '"><i></i></button>' +
      '<button type="button" class="rname" data-mroll-save="' + s.k + '"><span>' +
      s.name + "</span></button>" +
      '<span class="rtot" data-msave-total="' + s.k + '">+0</span></div>';
  }).join("");
}
function monsterSaveTotal(m, k){
  return statMod(m.stats[k]) + (m.saveProf[k] ? (m.profBonus || 2) : 0);
}
function renderMonsterAttacks(m){
  $("#mAttacks").innerHTML = m.attacks.map(function(a, i){
    return '<div class="atk-row">' +
      '<div class="field"><label>Attacco</label><input type="text" maxlength="50" data-atk-name="' + i +
      '" value="' + esc(a.name) + '" autocomplete="off" aria-label="Nome attacco ' + (i+1) + '"></div>' +
      '<div class="field"><label>Bonus</label><input type="number" step="1" data-atk-bonus="' + i +
      '" value="' + a.bonus + '" aria-label="Bonus attacco ' + esc(a.name) + '"></div>' +
      '<div class="field"><label>Danni</label><input type="text" maxlength="30" data-atk-damage="' + i +
      '" value="' + esc(a.damage) + '" autocomplete="off" placeholder="1d8+3" aria-label="Danni attacco ' + esc(a.name) + '"></div>' +
      '<button type="button" class="btn primary" data-atk-hit="' + i +
      '" title="Tira per colpire con ' + esc(a.name) + '" aria-label="Tira per colpire con ' + esc(a.name) + '"><svg class="ic"><use href="#i-sword"/></svg></button>' +
      '<button type="button" class="btn" data-atk-dmg="' + i +
      '" title="Tira i danni di ' + esc(a.name) + '" aria-label="Tira i danni di ' + esc(a.name) + '"><svg class="ic"><use href="#i-dice"/></svg></button>' +
      '<button type="button" class="btn danger" data-atk-remove="' + i +
      '" title="Togli attacco" aria-label="Togli attacco ' + esc(a.name) + '">×</button>' +
      '<div class="field" style="flex:1 1 100%"><label>Note attacco (gittata, effetti, CD…)</label>' +
      '<input type="text" maxlength="300" data-atk-note="' + i +
      '" value="' + esc(a.note || "") + '" autocomplete="off" ' +
      'placeholder="Es. Gittata 9/36 m; TS su FOR CD 13 o prono" ' +
      'aria-label="Note attacco ' + esc(a.name) + '"></div>' +
      "</div>";
  }).join("") || '<p class="dice-hint">Nessun attacco: aggiungine uno qui sotto.</p>';
}
function renderMonsterEditor(){
  if(!isShown($("#tab-mostri"))) return;
  if(!$("#mStats").children.length) buildMonsterRows();
  var m = selectedMonster();
  var editor = $("#monsterEditor");
  if(!editor) return;
  editor.hidden = !m;
  renderMonsterChips();
  if(!m) return;
  state.selectedMonsterId = m.id;
  if(document.activeElement !== $("#mName")) $("#mName").value = m.name;
  if(document.activeElement !== $("#mType")) $("#mType").value = m.type;
  if(document.activeElement !== $("#mCr")) $("#mCr").value = m.cr;
  if(document.activeElement !== $("#mAc")) $("#mAc").value = m.ac;
  if(document.activeElement !== $("#mHp")) $("#mHp").value = m.hpMax;
  if(document.activeElement !== $("#mSpeed")) $("#mSpeed").value = m.speed;
  if(document.activeElement !== $("#mTraits")) $("#mTraits").value = m.traits;
  [["#mProf", m.profBonus], ["#mColor", m.color],
   ["#mSkills", m.skills || ""], ["#mSenses", m.senses || ""],
   ["#mLanguages", m.languages || ""],
   ["#mResistances", m.resistances || ""],
   ["#mImmunities", m.immunities || ""],
   ["#mVulnerabilities", m.vulnerabilities || ""]
  ].forEach(function(pair){
    var el = $(pair[0]);
    if(el && document.activeElement !== el) el.value = pair[1];
  });
  $("#mXpLbl").value = crXp(m.cr).toLocaleString("it-IT") + " PE";
  $$("[data-mstat]").forEach(function(inp){
    if(document.activeElement !== inp) inp.value = m.stats[inp.getAttribute("data-mstat")];
  });
  STATS.forEach(function(s){
    var btn = $('[data-mroll-stat="' + s.k + '"]');
    if(btn) btn.textContent = fmtMod(statMod(m.stats[s.k]));
    var tot = $('[data-msave-total="' + s.k + '"]');
    if(tot) tot.textContent = fmtMod(monsterSaveTotal(m, s.k));
    var dot = $('[data-msave-prof="' + s.k + '"]');
    if(dot) dot.setAttribute("aria-pressed", m.saveProf[s.k] ? "true" : "false");
  });
  if(!$("#mAttacks").contains(document.activeElement)) renderMonsterAttacks(m);
}
function spawnMonsters(monster, count, opts){
  opts = opts || {};
  count = Math.floor(+count);
  if(!isFinite(count) || count < 1) return [];
  count = clamp(count, 1, 30);
  count = Math.min(count, Math.max(0, 120 - state.creatures.length));
  if(!count){
    setMonsterStatus("Troppe pedine in mappa (120): togliene qualcuna prima di aggiungerne altre.", true);
    return [];
  }
  var existingList = state.creatures.filter(function(c){ return c.monsterId === monster.id; });
  var existing = existingList.length;
  var usedNums = {};
  existingList.forEach(function(c){
    var m = String(c.name || "").match(/(\d+)\s*$/);
    if(m) usedNums[+m[1]] = true;
    /* una pedina senza numero occupa il «1»: niente Goblin + Goblin 1 */
    if(String(c.name || "") === monster.name) usedNums[1] = true;
  });
  var nextNum = 1;
  var allocNum = function(){
    while(usedNums[nextNum]) nextNum++;
    usedNums[nextNum] = true;
    return nextNum++;
  };
  var ctr = viewCenterWorld(), ws = worldSize();
  var spawned = [];
  for(var i = 0; i < count; i++){
    var suffix = (count > 1 || existing > 0) ? " " + allocNum() : "";
    var name = sliceText(monster.name, 60 - suffix.length) + suffix;
    var col = i % 5, row = Math.floor(i / 5);
    var creature = {
      id: uid(), monsterId: monster.id, name: name,
      hp: monster.hpMax, hpMax: monster.hpMax, ac: monster.ac,
      color: monster.color, conditions: [],
      /* 2.1.0: pedine mostro nascoste ai giocatori finché il DM non le rivela */
      visible: opts.visible === true,
      initMod: statMod(monster.stats.DES),
      token: { x: clamp(ctr.x + (col - Math.min(count, 5) / 2 + .5) * state.grid.size * 1.15, 30, ws.w - 30),
               y: clamp(ctr.y + row * state.grid.size * 1.15, 30, ws.h - 30) }
    };
    state.creatures.push(creature);
    spawned.push(creature);
  }
  selectedTokenRef = { kind:"creature", id:spawned[0].id };
  save(); renderTokens(); renderMonsterChips();
  return spawned;
}
function upsertCreatureInitiative(creature, total){
  var e = state.initiative.entries.filter(function(x){ return x.creatureId === creature.id; })[0];
  if(e){ e.init = total; e.name = creature.name; e.hp = creature.hp; e.hpMax = creature.hpMax; e.ac = creature.ac; }
  else if(capReached(state.initiative.entries, CAPS.initiative, "ingressi in iniziativa")){
    return null;
  }else{
    e = { id:uid(), charId:null, creatureId:creature.id, name:creature.name,
          init:total, hp:creature.hp, hpMax:creature.hpMax, ac:creature.ac, visible:true };
    state.initiative.entries.push(e);
  }
  if(!state.initiative.activeId) state.initiative.activeId = e.id;
  return e;
}

/* ---------- costruttore di incontri ---------- */
var XP_THRESHOLDS = [
  [25,50,75,100],[50,100,150,200],[75,150,225,400],[125,250,375,500],
  [250,500,750,1100],[300,600,900,1400],[350,750,1100,1700],[450,900,1400,2100],
  [550,1100,1600,2400],[600,1200,1900,2800],[800,1600,2400,3600],[1000,2000,3000,4500],
  [1100,2200,3400,5100],[1250,2500,3800,5700],[1400,2800,4300,6400],[1600,3200,4800,7200],
  [2000,3900,5900,8800],[2100,4200,6300,9500],[2400,4900,7300,10900],[2800,5700,8500,12700]
];
function encounterMultiplier(count, partySize){
  var steps = [0.5, 1, 1.5, 2, 2.5, 3, 4, 5];
  var idx = count <= 1 ? 1 : count === 2 ? 2 : count <= 6 ? 3 :
            count <= 10 ? 4 : count <= 14 ? 5 : 6;
  if(partySize < 3) idx++;
  else if(partySize > 5) idx--;
  return steps[clamp(idx, 0, steps.length - 1)];
}
function encounterCalc(){
  var qty = state.encounter.qty || {};
  var totalXp = 0, count = 0;
  state.monsters.forEach(function(m){
    var q = clamp(parseInt(qty[m.id], 10) || 0, 0, 30);
    totalXp += q * crXp(m.cr);
    count += q;
  });
  var partyCount = clamp(state.encounter.partyCount || 4, 1, 12);
  var partyLevel = clamp(state.encounter.partyLevel || 3, 1, 20);
  var mult = encounterMultiplier(count, partyCount);
  var adjusted = Math.round(totalXp * mult);
  var th = XP_THRESHOLDS[partyLevel - 1].map(function(v){ return v * partyCount; });
  var difficulty = count === 0 ? "—" :
    adjusted >= th[3] ? "Mortale" : adjusted >= th[2] ? "Difficile" :
    adjusted >= th[1] ? "Media" : "Facile";
  return { totalXp:totalXp, count:count, mult:mult, adjusted:adjusted,
           thresholds:th, difficulty:difficulty,
           partyCount:partyCount, partyLevel:partyLevel };
}
/* Budget incontro 2024 (basso/moderato/alto per personaggio): si
   confronta coi PE totali senza moltiplicatore. Valori indicativi. */
var BUDGET_2024 = [
  [50,75,100],[100,150,200],[150,225,400],[250,375,500],[500,750,1100],
  [600,900,1400],[750,1100,1700],[1000,1500,2100],[1300,2000,2600],
  [1600,2300,3100],[1900,2900,4100],[2200,3700,4700],[2600,4200,5400],
  [2900,4900,6200],[3300,5400,7800],[3800,6100,9800],[4500,7200,11700],
  [5000,8700,14200],[5500,10700,17200],[6400,13200,22000]
];
function budget2024Text(calc){
  var b = BUDGET_2024[calc.partyLevel - 1].map(function(v){
    return v * calc.partyCount; });
  var label = !calc.count ? "—" :
    calc.totalXp >= b[2] ? "alto o oltre" :
    calc.totalXp >= b[1] ? "moderato-alto" :
    calc.totalXp >= b[0] ? "basso-moderato" : "sotto il basso";
  return "Budget 2024 (PE totali, senza moltiplicatore): basso " +
    b[0].toLocaleString("it-IT") + " · moderato " +
    b[1].toLocaleString("it-IT") + " · alto " +
    b[2].toLocaleString("it-IT") + " → questo incontro è " + label + ".";
}
function renderEncounter(){
  if(!isShown($("#tab-mostri"))) return;
  var rows = $("#encRows");
  if(!rows) return;
  if(document.activeElement !== $("#partyCount"))
    $("#partyCount").value = state.encounter.partyCount;
  if(document.activeElement !== $("#partyLevel"))
    $("#partyLevel").value = state.encounter.partyLevel;
  if(!rows.contains(document.activeElement)){
    rows.innerHTML = state.monsters.map(function(m){
      var q = clamp(parseInt((state.encounter.qty || {})[m.id], 10) || 0, 0, 30);
      return '<div class="enc-row"><span class="nm">' + esc(m.name) +
        "<small>GS " + esc(m.cr) + " · " + crXp(m.cr).toLocaleString("it-IT") +
        " PE · CA " + m.ac + " · " + m.hpMax + " PV</small></span>" +
        '<label class="sr-only" for="enc-qty-' + esc(m.id) + '">Quantità di ' + esc(m.name) + "</label>" +
        '<input id="enc-qty-' + esc(m.id) + '" type="number" min="0" max="30" step="1" value="' + q +
        '" data-enc-qty="' + esc(m.id) + '"></div>';
    }).join("") || '<p class="dice-hint">Nessun mostro disponibile.</p>';
  }
  var calc = encounterCalc();
  var cls = calc.difficulty.toLowerCase();
  $("#encResult").innerHTML =
    '<div class="diff ' + cls + '">' +
    (calc.count ? "Difficoltà stimata: " + calc.difficulty : "Scegli i mostri dell'incontro") +
    "</div><p>" + calc.count + " mostri · " + calc.totalXp.toLocaleString("it-IT") +
    " PE totali · PE corretti ×" + String(calc.mult).replace(".", ",") + " = <b>" +
    calc.adjusted.toLocaleString("it-IT") + " PE</b> per " + calc.partyCount +
    " personaggi di livello " + calc.partyLevel + ".<br>Soglie del gruppo: facile " +
    calc.thresholds[0].toLocaleString("it-IT") + " · media " +
    calc.thresholds[1].toLocaleString("it-IT") + " · difficile " +
    calc.thresholds[2].toLocaleString("it-IT") + " · mortale " +
    calc.thresholds[3].toLocaleString("it-IT") + " PE corretti.<br>" +
    budget2024Text(calc) + "</p>";
}
function startEncounter(){
  var qty = state.encounter.qty || {};
  var picks = state.monsters.filter(function(m){ return (parseInt(qty[m.id], 10) || 0) > 0; });
  if(!picks.length){
    setMonsterStatus("Scegli almeno un mostro con quantità maggiore di zero.", true);
    return;
  }
  var calc = encounterCalc();
  var placeable = Math.min(calc.count, Math.max(0, 120 - state.creatures.length));
  confirmDialog("Avviare l'incontro?",
    placeable + " mostri" +
    (placeable < calc.count
      ? " (su " + calc.count + " scelti: limite di 120 pedine in mappa)"
      : "") + " (" + calc.difficulty.toLowerCase() + ", " +
    calc.adjusted.toLocaleString("it-IT") + " PE corretti) verranno piazzati sulla mappa " +
    "e l'iniziativa ripartirà da zero per personaggi e mostri. Le pedine già in mappa restano.",
    "Avvia incontro").then(function(ok){
      if(!ok) return;
      var spawned = [];
      picks.forEach(function(m){
        spawned = spawned.concat(spawnMonsters(m, parseInt(qty[m.id], 10) || 0));
      });
      state.initiative = { entries: [], activeId: null, round: 1 };
      save(); renderInitiative();
      if(window.innerWidth < 1024) setView("mappa");
      var participants = state.characters.map(function(c){
        return { kind:"char", obj:c, mod:statMod(c.stats.DES) };
      }).concat(spawned.map(function(c){
        return { kind:"creature", obj:c, mod:c.initMod || 0 };
      }));
      rollGroupInitiative(null, participants, "Iniziativa dell'incontro");
      setMonsterStatus("Incontro avviato: " + spawned.length + " pedine nascoste in mappa (mostrale ai giocatori quando vuoi), iniziativa tirata.");
    });
}

/* ---------- libreria mappe ---------- */
var thumbCache = {};
function mapThumb(entry){
  var dj = JSON.stringify(entry.drawing) + JSON.stringify(entry.fog.ops || []);
  var hash = 0;
  for(var hi = 0; hi < dj.length; hi++)
    hash = ((hash << 5) - hash + dj.charCodeAt(hi)) | 0;
  var sig = entry.id + "|" + entry.map.type + "|" + entry.map.seed + "|" +
    (entry.map.image ? entry.map.image.length + entry.map.image.slice(-16) : 0) + "|" +
    dj.length + "|" + hash + "|" + entry.fog.mode;
  if(thumbCache[sig]) return thumbCache[sig];
  var url;
  if(entry.map.type === "image" && entry.map.image){
    url = entry.map.image;
  }else{
    var c = document.createElement("canvas");
    c.width = 320; c.height = 220;
    var ctx = c.getContext("2d");
    ctx.scale(320 / WORLD.w, 220 / WORLD.h);
    if(entry.map.type === "blank") drawBlank(ctx, WORLD);
    else drawSketch(ctx, entry.map.seed);
    (entry.drawing.objects || []).forEach(function(o){ drawDrawObject(ctx, o, "all"); });
    if(entry.fog && entry.fog.mode === "fog"){
      ctx.fillStyle = "rgba(18,13,8,.45)";
      ctx.fillRect(0, 0, WORLD.w, WORLD.h);
    }
    url = c.toDataURL("image/jpeg", .82);
  }
  if(Object.keys(thumbCache).length > 24) thumbCache = {};
  thumbCache[sig] = url;
  return url;
}
function renderLibrary(){
  if(!isShown($("#tab-archivio"))) return;
  var grid = $("#libraryGrid");
  if(!grid) return;
  syncLibraryEntry();
  grid.innerHTML = state.maps.map(function(entry){
    var active = entry.id === state.currentMapId;
    return '<div class="map-card' + (active ? " active" : "") + '">' +
      '<img class="thumb" src="' + esc(mapThumb(entry)) + '" alt="Anteprima di ' + esc(entry.name) + '">' +
      '<div class="body">' +
      '<label class="sr-only" for="map-name-' + esc(entry.id) + '">Nome della mappa</label>' +
      '<input id="map-name-' + esc(entry.id) + '" type="text" maxlength="80" value="' +
      esc(entry.name) + '" data-map-rename="' + esc(entry.id) + '">' +
      '<div class="row">' +
      '<button type="button" class="btn small' + (active ? "" : " primary") + '" data-map-open="' +
      esc(entry.id) + '"' + (active ? " disabled" : "") + ">" +
      (active ? "In uso" : "Apri") + "</button>" +
      '<button type="button" class="btn small danger" data-map-delete="' + esc(entry.id) +
      '">Elimina</button></div></div></div>';
  }).join("");
}

