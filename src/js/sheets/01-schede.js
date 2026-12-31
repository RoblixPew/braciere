
"use strict";
/* ================= SCHEDE ================= */
function renderCharChips(){
  if(!isShown($("#tab-schede"))) return;
  $("#charChips").innerHTML = state.characters.map(function(c){
    var inner = (c.portrait && DATA_IMG_RE.test(c.portrait)) ? '<img src="' + esc(c.portrait) + '" alt="">'
      : esc((c.name||"?").trim().charAt(0).toUpperCase());
    return '<button type="button" class="tchip' + (c.id===state.selectedId ? " selected" : "") +
      '" data-char="' + esc(c.id) + '" style="--tc:' + esc(c.color) + ';padding-right:12px">' +
      '<span class="avatar">' + inner + "</span>" + esc(c.name.split(" ")[0]) +
      ' <span style="color:var(--muted);font-size:12px">' + c.hp + "/" + c.hpMax + " PV</span></button>";
  }).join("");
}
function buildSheetRows(){
  $("#statsGrid").innerHTML = STATS.map(function(s){
    return '<div class="stat"><div class="sn">' + s.k + " · " + s.name + "</div>" +
      '<button type="button" class="mod" data-roll-stat="' + s.k + '" title="Prova di ' + s.name + '">+0</button>' +
      '<input type="number" min="1" max="30" step="1" data-stat-score="' + s.k + '" aria-label="Punteggio di ' + s.name + '"></div>';
  }).join("");
  $("#savesList").innerHTML = STATS.map(function(s){
    return '<div class="roll-row">' +
      '<button type="button" class="prof-dot" data-save-prof="' + s.k + '" aria-pressed="false" aria-label="Competenza nel tiro salvezza su ' + s.name + '"><i></i></button>' +
      '<button type="button" class="rname" data-roll-save="' + s.k + '"><span>' + s.name + '</span></button>' +
      '<span class="rtot" data-save-total="' + s.k + '">+0</span></div>';
  }).join("");
  $("#skillsList").innerHTML = SKILLS.map(function(sk){
    return '<div class="roll-row">' +
      '<button type="button" class="prof-dot" data-skill-prof="' + esc(sk[0]) + '" aria-pressed="false" aria-label="Competenza in ' + esc(sk[0]) + '"><i></i></button>' +
      '<button type="button" class="rname" data-roll-skill="' + esc(sk[0]) + '"><span>' + esc(sk[0]) +
      ' <small>' + sk[1] + '</small></span></button>' +
      '<span class="rtot" data-skill-total="' + esc(sk[0]) + '">+0</span></div>';
  }).join("");
}
function skillTotal(c, name){
  var sk = SKILLS.filter(function(s){ return s[0] === name; })[0];
  return statMod(c.stats[sk[1]]) + (c.skillProf[name] ? profBonus(c.level) : 0);
}
function saveTotal(c, k){
  return statMod(c.stats[k]) + (c.saveProf[k] ? profBonus(c.level) : 0);
}
function renderPortrait(c){
  c = c || selected();
  var box = $("#portraitBox");
  box.innerHTML = (c.portrait && DATA_IMG_RE.test(c.portrait))
    ? '<img src="' + esc(c.portrait) + '" alt="Ritratto di ' + esc(c.name) + '">'
    : '<span class="initial">' + esc((c.name||"?").trim().charAt(0).toUpperCase()) + "</span>";
  var nm = $("#portraitName");
  if(nm) nm.textContent = c.name || "";
  $("#portraitClear").hidden = !c.portrait;
}
function renderSheet(){
  if(!isShown($("#tab-schede"))) return;
  if(!$("#statsGrid").children.length) buildSheetRows();
  var c = selected();
  document.documentElement.style.setProperty("--tc", c.color);
  $("#sheet").style.setProperty("--tc", c.color);
  renderPortrait(c);
  /* non sovrascrivere mai il campo in cui si sta scrivendo (sync da
     un'altra finestra, refresh concorrenti) */
  var setF = function(id, v){
    var el = $(id);
    if(el && document.activeElement !== el) el.value = v;
  };
  setF("#fName", c.name);
  setF("#fClass", c.cls);
  setF("#fLevel", c.level);
  setF("#fHp", c.hp); setF("#fHpMax", c.hpMax);
  setF("#fXp", c.xp);
  setF("#fAc", c.ac); setF("#fSpeed", c.speed);
  setF("#fAtkName", c.attack.name);
  setF("#fAtkBonus", c.attack.bonus);
  setF("#fAtkDamage", c.attack.damage);
  setF("#fNotes", c.notes);
  $$("[data-stat-score]").forEach(function(inp){
    if(document.activeElement !== inp)
      inp.value = c.stats[inp.getAttribute("data-stat-score")];
  });
  updateDerived();
  renderCharChips();
  renderConditions();
  if(window.__braciereRenderIdentity) window.__braciereRenderIdentity();
  if(window.__braciereRenderCharSpells &&
     !$("#charSpellList").contains(document.activeElement))
    window.__braciereRenderCharSpells();
}
function updateDerived(){
  if(!isShown($("#tab-schede"))) return;
  var c = selected();
  var pct = c.hpMax ? clamp(c.hp/c.hpMax*100,0,100) : 0;
  $("#hpNow").textContent = c.hp;
  $("#hpMaxLbl").textContent = c.hpMax;
  var fill = $("#hpFill");
  fill.style.width = pct + "%";
  fill.classList.toggle("low", pct <= 30);
  $("#hpState").textContent = c.hp <= 0 ? "A terra!" : pct <= 30 ? "Ferito grave" : "";
  if(document.activeElement !== $("#fHp")) $("#fHp").value = c.hp;
  if(document.activeElement !== $("#fHpMax")) $("#fHpMax").value = c.hpMax;
  if(document.activeElement !== $("#fXp")) $("#fXp").value = c.xp;
  /* PE */
  var lvl = clamp(c.level,1,20);
  var cur = XP_TABLE[lvl-1], next = lvl < 20 ? XP_TABLE[lvl] : null;
  $("#xpNow").textContent = c.xp.toLocaleString("it-IT") + " PE";
  if(next){
    $("#xpFill").style.width = clamp((c.xp-cur)/(next-cur)*100,0,100) + "%";
    $("#xpSub").textContent = c.xp >= next
      ? "PE sufficienti per il livello " + (lvl+1) + "!"
      : (next-c.xp).toLocaleString("it-IT") + " PE al livello " + (lvl+1);
  }else{
    $("#xpFill").style.width = "100%";
    $("#xpSub").textContent = "Livello massimo raggiunto.";
  }
  $("#initRoll").textContent = fmtMod(statMod(c.stats.DES));
  $("#profLbl").textContent = fmtMod(profBonus(c.level));
  STATS.forEach(function(s){
    var modBtn = $('[data-roll-stat="' + s.k + '"]');
    if(modBtn) modBtn.textContent = fmtMod(statMod(c.stats[s.k]));
    var st = $('[data-save-total="' + s.k + '"]');
    if(st) st.textContent = fmtMod(saveTotal(c,s.k));
    var pd = $('[data-save-prof="' + s.k + '"]');
    if(pd) pd.setAttribute("aria-pressed", c.saveProf[s.k] ? "true" : "false");
  });
  SKILLS.forEach(function(sk){
    var el = $('[data-skill-total="' + CSS.escape(sk[0]) + '"]');
    if(el) el.textContent = fmtMod(skillTotal(c, sk[0]));
    var pd = $('[data-skill-prof="' + CSS.escape(sk[0]) + '"]');
    if(pd) pd.setAttribute("aria-pressed", c.skillProf[sk[0]] ? "true" : "false");
  });
  $("#attackHitBtn").innerHTML = '<svg class="ic"><use href="#i-sword"/></svg>Colpire (' + fmtMod(c.attack.bonus) + ")";
  $("#attackDmgBtn").innerHTML = '<svg class="ic"><use href="#i-dice"/></svg>Danni ' + esc(c.attack.damage);
}
function selectCharacter(id, openSheet){
  if(!state.characters.some(function(c){ return c.id === id; })) return;
  if(state.selectedId === id && !openSheet){
    /* già selezionato (es. inizio drag): niente save/eco sync né
       re-render della scheda a ogni presa della pedina */
    if(typeof selectedTokenRef !== "undefined")
      selectedTokenRef = { kind:"char", id:id };
    renderTokens();
    return;
  }
  state.selectedId = id; save();
  if(typeof selectedTokenRef !== "undefined")
    selectedTokenRef = { kind:"char", id:id };
  renderSheet(); renderTokens();
  if(openSheet && window.innerWidth < 1024) setView("schede");
  else if(openSheet) setTab("schede");
}
function refreshAll(){
  $("#mapName").textContent = state.map.name;
  $("#mapSub").textContent = (state.map.type === "image"
    ? "Mappa caricata"
    : state.map.type === "blank" ? "Foglio disegnato" : "Schizzo generato") +
    (state.drawing.objects.length && state.map.type !== "blank" ? " · con disegno" : "") +
    (state.unit === "ft" ? " · 1 quadretto = 5 ft" : " · 1 quadretto = 1,5 m") +
    (state.fog && state.fog.mode === "fog" ? " · nebbia attiva" : "");
  if(isShown($("#mapPanel")) && typeof updateEditUI === "function")
    updateEditUI();
  $("#gridToggle").setAttribute("aria-pressed", state.grid.on ? "true" : "false");
  $("#gridSize").value = state.grid.size;
  $("#gridSizeVal").textContent = state.grid.size;
  setAdv(state.adv);
  syncDicePrefs();
  var notesEl = $("#sessionNotes");
  if(notesEl && isShown($("#tab-sessione")) &&
     document.activeElement !== notesEl)
    notesEl.value = state.sessionNotes || "";
  /* Ogni render si auto-limita alla sezione visibile: una finestra
     staccata Schede non ridisegna mappa, mostri, libreria e dadi a
     ogni sincronizzazione. Al cambio sezione si aggiorna quella. */
  renderSheet(); renderTokens(); renderHistory(); renderInitiative(); drawMap();
  if(typeof renderMonsterEditor === "function") renderMonsterEditor();
  if(typeof renderEncounter === "function") renderEncounter();
  if(typeof renderLibrary === "function") renderLibrary();
  if(window.__braciereRenderDiario) window.__braciereRenderDiario(); if(window.__braciereV22B) window.__braciereV22B.render(); if(window.__braciereRenderHomebrew) window.__braciereRenderHomebrew();
  if(typeof updateCampaignUI === "function") updateCampaignUI();
  if(isShown($("#mapPanel")) && typeof updateTemplateRow === "function")
    updateTemplateRow();
  if(Dice3D.available() &&
     (isShown($("#tab-dadi")) || isShown($("#diceOverlay")))){
    if(state.history.length && state.history[0].dice && state.history[0].dice.length)
      Dice3D.showStatic(state.history[0].dice);
    else Dice3D.idle();
  }
}

