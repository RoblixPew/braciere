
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

/* ================= ARCHIVIO / file ================= */
var globalToastTimer = null;
function hideGlobalToast(){
  var el = $("#globalToast");
  if(!el) return;
  el.classList.remove("show");
  clearTimeout(globalToastTimer);
  globalToastTimer = setTimeout(function(){
    if(!el.classList.contains("show")) el.hidden = true;
  }, 240);
}
function showGlobalToast(msg, isErr){
  var el = $("#globalToast");
  if(!el || !msg) return;
  $("#globalToastText").textContent = msg;
  el.classList.toggle("err", !!isErr);
  el.hidden = false;
  requestAnimationFrame(function(){ el.classList.add("show"); });
  clearTimeout(globalToastTimer);
  globalToastTimer = setTimeout(hideGlobalToast, isErr ? 9000 : 5500);
}
(function(){
  var btn = $("#globalToastClose");
  if(btn) btn.addEventListener("click", hideGlobalToast);
})();
function setArchStatus(msg, isErr){
  var el = $("#archStatus");
  el.textContent = msg || "";
  el.classList.toggle("err", !!isErr);
  /* mai un errore (o una conferma importante) solo in una scheda nascosta */
  if(msg && (isErr || $("#tab-archivio").hidden)) showGlobalToast(msg, isErr);
}
function downloadBlob(blob, filename){
  var a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a); a.click();
  setTimeout(function(){ URL.revokeObjectURL(a.href); a.remove(); }, 400);
}
function slugName(s){
  return String(s||"braciere").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"")
    .replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"") || "braciere";
}
function exportJSON(obj, filename){
  downloadBlob(new Blob([JSON.stringify(obj,null,2)],{type:"application/json"}), filename);
}
function readImageFile(file, maxDim, square, done){
  var url = URL.createObjectURL(file);
  var img = new Image();
  img.onload = function(){
    URL.revokeObjectURL(url);
    var w = img.naturalWidth, h = img.naturalHeight;
    var canvas = document.createElement("canvas");
    if(square){
      var side = Math.min(w,h), out = Math.min(512, side);
      canvas.width = out; canvas.height = out;
      canvas.getContext("2d").drawImage(img,(w-side)/2,(h-side)/2,side,side,0,0,out,out);
      done(canvas.toDataURL("image/jpeg",.88), out, out);
    }else{
      var k = Math.min(1, maxDim/Math.max(w,h));
      canvas.width = Math.round(w*k); canvas.height = Math.round(h*k);
      canvas.getContext("2d").drawImage(img,0,0,canvas.width,canvas.height);
      done(canvas.toDataURL("image/jpeg",.9), canvas.width, canvas.height);
    }
  };
  img.onerror = function(){ URL.revokeObjectURL(url); done(null); };
  img.src = url;
}
function exportMapPNG(){
  confirmDialog("Scaricare il PNG DM con segreti?",
    "Questa immagine è la mappa del DM: include pedine nascoste, spilli segreti, etichette segrete e la nebbia vista dal DM. Non condividerla con i giocatori: per loro usa la Vista giocatori.",
    "Scarica PNG DM").then(function(ok){
      if(ok) loadMapImage(doExportMapPNG, true);
    });
}
function doExportMapPNG(){
  var ws = worldSize();
  var canvas = document.createElement("canvas");
  canvas.width = ws.w; canvas.height = ws.h;
  var ctx = canvas.getContext("2d");
  if(state.map.type === "image" && mapImg) ctx.drawImage(mapImg,0,0,ws.w,ws.h);
  else if(state.map.type === "blank") drawBlank(ctx, ws);
  else drawSketch(ctx, state.map.seed);
  drawDrawing(ctx, "floor", false);
  if(state.grid.on){
    ctx.strokeStyle = "rgba(60,44,24,.34)"; ctx.lineWidth = 1.6;
    ctx.beginPath();
    for(var x=state.grid.size;x<ws.w;x+=state.grid.size){ ctx.moveTo(x,0); ctx.lineTo(x,ws.h); }
    for(var y=state.grid.size;y<ws.h;y+=state.grid.size){ ctx.moveTo(0,y); ctx.lineTo(ws.w,y); }
    ctx.stroke();
  }
  drawDrawing(ctx, "top", false);
  if(typeof drawTemplates === "function") drawTemplates(ctx, state.templates, state.grid.size);
  if(typeof drawFog === "function") drawFog(ctx, state.fog, ws, false);
  if(typeof drawDmPins === "function") drawDmPins(ctx);
  state.characters.concat(state.creatures).forEach(function(c){
    ctx.save();
    ctx.fillStyle = "#fffaf0"; ctx.strokeStyle = c.color; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.arc(c.token.x,c.token.y,27,0,Math.PI*2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = "#2c2115"; ctx.font = "700 27px Cinzel, Georgia, serif";
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText((c.name||"?").trim().charAt(0).toUpperCase(), c.token.x, c.token.y+1);
    ctx.restore();
  });
  canvas.toBlob(function(blob){
    if(blob){
      downloadBlob(blob, slugName(state.map.name) + "-dm-con-segreti.png");
      showGlobalToast("PNG DM con segreti scaricato: non condividerlo con i giocatori.");
    }else{
      showGlobalToast("Esportazione PNG non riuscita: riprova.", true);
    }
  }, "image/png");
}

/* ================= navigazione viste =================
   Switch dall'alto (barra sempre visibile): Mappa = mappa + pannello
   laterale; Schede/Mostri/Dadi/Iniziativa/Sessione/Magie/Archivio =
   sezione a tutta finestra. Pan/zoom mappa e scroll di ogni sezione
   sono preservati. Le schede laterali restano: in vista Mappa cambiano
   il pannello, in una sezione a tutta finestra cambiano sezione. */
var tabScrollPos = {};
var currentTabName = "schede";
var viewSwitching = false;
/* Aggiorna solo la sezione appena diventata visibile (i render delle
   sezioni nascoste sono saltati per ottimizzazione). */
function refreshVisibleSection(tab){
  tab = tab || currentTabName;
  if(tab === "schede"){
    renderSheet();
  }else if(tab === "mostri"){
    if(window.__braciereRenderBestiary) window.__braciereRenderBestiary();
    if(typeof renderMonsterEditor === "function") renderMonsterEditor();
    if(typeof renderEncounter === "function") renderEncounter();
    if(window.__braciereRenderNpcs) window.__braciereRenderNpcs();
  }else if(tab === "dadi"){
    buildDiceIfStale();
    renderHistory();
    if(window.__braciereRenderDiceCustom)
      window.__braciereRenderDiceCustom();
    if(Dice3D.ensure) Dice3D.ensure();
    if(Dice3D.available() && !Dice3D.rolling()){
      if(state.history.length && state.history[0].dice &&
         state.history[0].dice.length)
        Dice3D.showStatic(state.history[0].dice);
      else Dice3D.idle();
    }
    requestAnimationFrame(function(){ Dice3D.resize(); });
  }else if(tab === "sessione"){
    renderInitiative();
    if(window.__braciereRenderHandouts) window.__braciereRenderHandouts();
    if(window.__braciereRenderClock) window.__braciereRenderClock();
    if(window.__braciereRenderFactions) window.__braciereRenderFactions();
    if(window.__braciereRenderLoot) window.__braciereRenderLoot();
    if(window.__braciereRenderEffects) window.__braciereRenderEffects();
    var notesEl = $("#sessionNotes");
    if(notesEl && document.activeElement !== notesEl)
      notesEl.value = state.sessionNotes || "";
  }else if(tab === "incantesimi"){
    if(window.__braciereRenderSpells) window.__braciereRenderSpells();
  }else if(tab === "diario"){
    if(window.__braciereRenderDiario) window.__braciereRenderDiario(); if(window.__braciereV22B) window.__braciereV22B.render(); if(window.__braciereRenderHomebrew) window.__braciereRenderHomebrew();
  }else if(tab === "guida"){
    if(window.__braciereRenderGuida) window.__braciereRenderGuida();
  }else if(tab === "archivio"){
    if(typeof renderLibrary === "function") renderLibrary();
    if(typeof refreshRecents === "function") refreshRecents();
    if(typeof updateCampaignUI === "function") updateCampaignUI();
  }
}
function updateDetachTitle(){
  var detachBtn = $("#detachSideBtn");
  if(!detachBtn) return;
  var dv = document.body.getAttribute("data-view");
  var noDetach = currentTabName === "archivio" && dv !== "iniziativa";
  detachBtn.disabled = noDetach;
  detachBtn.title = noDetach
    ? "L'Archivio non si stacca: resta nella finestra principale"
    : dv === "iniziativa"
      ? "Stacca l'iniziativa in una finestra separata"
      : "Stacca questo pannello in una finestra separata";
  detachBtn.setAttribute("aria-label", detachBtn.title);
}
function setTab(tab){
  /* Finestra staccata: il contenuto è fisso sul suo pannello; click su
     overlay/toast dadi o scorciatoie interne non devono sostituirlo. */
  if(window.__BRACIERE_PANEL_MODE__){
    var panelTab = ["iniziativa","invito","orologio"].indexOf(
        window.__BRACIERE_PANEL_MODE__) >= 0
      ? "sessione" : window.__BRACIERE_PANEL_MODE__;
    if(tab !== panelTab) return;
  }
  var scroller = document.querySelector(".tab-scroll");
  if(scroller && currentTabName !== tab)
    tabScrollPos[currentTabName] = scroller.scrollTop;
  var sameTab = currentTabName === tab;
  currentTabName = tab;
  $$("[data-tab-btn]").forEach(function(b){
    var on = b.getAttribute("data-tab-btn") === tab;
    b.setAttribute("aria-pressed", on ? "true" : "false");
    b.setAttribute("aria-selected", on ? "true" : "false");
  });
  ["schede","mostri","dadi","sessione","incantesimi","archivio","diario","guida","impostazioni"].forEach(function(t){
    $("#tab-" + t).hidden = t !== tab;
  });
  /* stessa scheda (ritorno dalla Mappa): lo scroll è già dov'era,
     non azzerarlo con una posizione vecchia o assente */
  if(scroller && !sameTab) scroller.scrollTop = tabScrollPos[tab] || 0;
  if(tab === "dadi") closeDiceOverlay(true);
  refreshVisibleSection(tab);
  updateDetachTitle();
  /* Coerenza con la barra dall'alto: fuori dalla vista Mappa, cambiare
     scheda laterale cambia anche la sezione attiva in alto. */
  if(!viewSwitching && !window.__BRACIERE_PANEL_MODE__){
    var dv = document.body.getAttribute("data-view");
    if(dv && dv !== "mappa"){
      var mapped = dv === "iniziativa" ? "sessione" : dv;
      if(mapped !== tab) setView(tab);
      else if(dv === "iniziativa" && tab === "sessione")
        setView("sessione");
    }
  }
}
function setView(name){
  if(window.__BRACIERE_PANEL_MODE__) return; /* finestra staccata: fissa */
  /* salva lo scroll della sezione che si lascia (anche verso Mappa) */
  var sc0 = document.querySelector(".tab-scroll");
  var prevView = document.body.getAttribute("data-view");
  if(sc0 && prevView && prevView !== "mappa" && prevView !== name)
    tabScrollPos[prevView === "iniziativa" ? "sessione" : prevView] = sc0.scrollTop;
  viewSwitching = true;
  try{
    document.body.setAttribute("data-view", name);
    document.body.classList.toggle("initiative-focus", name === "iniziativa");
    $$("[data-view-btn]").forEach(function(b){
      b.setAttribute("aria-pressed", b.getAttribute("data-view-btn") === name ? "true" : "false");
    });
    if(name === "mappa"){
      /* Pan/zoom preservati: ridisegna senza riadattare, salvo primo avvio */
      requestAnimationFrame(function(){
        renderTokens();
        if(typeof updateEditUI === "function") updateEditUI();
        loadMapImage(function(){
          if(!view.fitted) fitView();
          else { clampView(); positionTokens(); drawMap(); }
        });
        if(!view.fitted) fitView();
        else { clampView(); positionTokens(); drawMap(); }
      });
    }else{
      /* Il collasso del pannello laterale resta com'era: la sezione a
         tutta finestra si mostra comunque, tornando alla Mappa il
         pannello è come l'avevi lasciato. */
      setTab(name === "iniziativa" ? "sessione" : name);
      var scroller = document.querySelector(".tab-scroll");
      if(name === "iniziativa"){
        if(scroller) scroller.scrollTop = 0;
      }else if(name === "sessione" && prevView === "iniziativa" && scroller){
        scroller.scrollTop = tabScrollPos["sessione"] || 0;
      }
    }
    updateDetachTitle();
  }finally{ viewSwitching = false; }
}

/* ================= conferma in pagina =================
   Coda di dialoghi: una seconda richiesta non ruba la prima. Focus
   intrappolato nel dialogo e ripristinato alla chiusura; Esc annulla. */
var modalResolve = null;
var modalQueue = [];
var modalOpen = false;
var modalReturnFocus = null;
function pumpModalQueue(){
  if(modalOpen || !modalQueue.length) return;
  var item = modalQueue.shift();
  modalOpen = true;
  modalResolve = item.resolve;
  modalReturnFocus = document.activeElement;
  $("#modalTitle").textContent = item.title;
  $("#modalText").textContent = item.text;
  $("#modalOk").textContent = item.okLabel || "Conferma";
  var alt = $("#modalAlt");
  alt.textContent = item.altLabel || "";
  alt.hidden = !item.altLabel;
  $("#modalBack").hidden = false;
  (item.focusOk ? $("#modalOk") : $("#modalCancel")).focus();
}
function queueModal(title, text, okLabel, altLabel, focusOk){
  return new Promise(function(res){
    modalQueue.push({ title:title, text:text, okLabel:okLabel,
                      altLabel:altLabel, focusOk:focusOk, resolve:res });
    pumpModalQueue();
  });
}
function confirmDialog(title, text, okLabel){
  return queueModal(title, text, okLabel, "", false);
}
function choiceDialog(title, text, okLabel, altLabel){
  return queueModal(title, text, okLabel, altLabel, true);
}
function closeModal(val){
  if(!modalOpen) return;
  $("#modalBack").hidden = true;
  modalOpen = false;
  var res = modalResolve; modalResolve = null;
  if(modalReturnFocus && document.contains(modalReturnFocus) &&
     typeof modalReturnFocus.focus === "function") modalReturnFocus.focus();
  modalReturnFocus = null;
  if(res) res(val);
  pumpModalQueue();
}
document.addEventListener("keydown", function(e){
  if($("#modalBack").hidden) return;
  if(e.key === "Escape"){
    e.preventDefault(); e.stopPropagation();
    closeModal($("#modalAlt").hidden ? false : "cancel");
  }else if(e.key === "Tab"){
    var btns = [$("#modalCancel"), $("#modalAlt"), $("#modalOk")]
      .filter(function(b){ return b && !b.hidden && !b.disabled; });
    if(!btns.length) return;
    var first = btns[0], last = btns[btns.length - 1];
    if(e.shiftKey && document.activeElement === first){
      e.preventDefault(); last.focus();
    }else if(!e.shiftKey && document.activeElement === last){
      e.preventDefault(); first.focus();
    }else if(btns.indexOf(document.activeElement) < 0){
      e.preventDefault(); first.focus();
    }
  }
}, true);


/* ================= EDITOR DI MAPPE ================= */
var TOOL_HINTS = {
  mano: "<b>Mano:</b> trascina per spostare la vista. Ctrl+rotella o pinch per lo zoom; rotella normale per scorrere.",
  seleziona: "<b>Seleziona:</b> tocca un elemento e trascinalo. Le porte si agganciano ai muri; con una porta scelta puoi aprirla, ruotarla o eliminarla dai pulsanti qui sopra.",
  stanza: "<b>Stanza:</b> trascina per disegnare il rettangolo della stanza. Un semplice tocco piazza una stanza pronta.",
  corridoio: "<b>Corridoio:</b> trascina lungo il percorso: il corridoio segue la griglia, largo un quadretto.",
  muro: "<b>Muro:</b> trascina per tracciare un muro o una parete divisoria.",
  porta: "<b>Porta:</b> avvicinati a un muro: la porta si aggancia da sola e si orienta col muro (cerchio verde). Clicca per piazzarla; trascina per farla scorrere lungo il muro. Senza muro vicino resta libera (cerchio arancione).",
  oggetto: "<b>Oggetto:</b> scegli il tipo qui sopra, poi tocca la mappa per piazzarlo.",
  etichetta: "<b>Etichetta:</b> tocca la mappa e scrivi il nome della stanza o un avviso. Con «Solo DM» l'etichetta resta segreta e i giocatori non la vedono.",
  gomma: "<b>Gomma:</b> tocca o trascina sugli elementi da cancellare. Annulla ripristina tutto."
};
var editorDrag = null;
function drawingSnapshot(){ return JSON.stringify(state.drawing.objects); }
function pushUndoSnapshot(snap){
  editor.undo.push(snap);
  if(editor.undo.length > 60) editor.undo.shift();
  editor.redo = [];
  updateEditUI();
}
function pushUndo(){ pushUndoSnapshot(drawingSnapshot()); }
function restoreDrawing(snap){
  state.drawing = sanitizeDrawing({ objects: JSON.parse(snap) });
  editor.selectedId = null; editor.preview = null;
  save(); drawMap(); updateEditUI();
}
function undoDrawing(){
  if(!editor.undo.length) return;
  editor.redo.push(drawingSnapshot());
  restoreDrawing(editor.undo.pop());
}
function redoDrawing(){
  if(!editor.redo.length) return;
  editor.undo.push(drawingSnapshot());
  restoreDrawing(editor.redo.pop());
}
function setTool(tool){
  editor.tool = tool;
  if(tool !== "porta" && editor.preview && editor.preview.type === "porta")
    editor.preview = null;
  if(tool !== "etichetta") hideLabelRow();
  updateEditUI();
}
function updateEditUI(){
  var bar = $("#editBar");
  if(!bar) return;
  bar.hidden = !editor.on;
  document.body.classList.toggle("editing", editor.on);
  $("#editMapBtn").setAttribute("aria-pressed", editor.on ? "true" : "false");
  $$("[data-tool]").forEach(function(b){
    b.setAttribute("aria-pressed", b.getAttribute("data-tool") === editor.tool ? "true" : "false");
  });
  $$("[data-object-kind]").forEach(function(b){
    b.setAttribute("aria-pressed", b.getAttribute("data-object-kind") === editor.objectKind ? "true" : "false");
  });
  $("#objectKinds").hidden = !(editor.on && editor.tool === "oggetto");
  var secUndo = window.__braciereSectionUndoState
    ? window.__braciereSectionUndoState("mappa") : null;
  $("#undoBtn").disabled = secUndo ? !secUndo.undo : !editor.undo.length;
  $("#redoBtn").disabled = secUndo ? !secUndo.redo : !editor.redo.length;
  $("#deleteSelBtn").disabled = !editor.selectedId;
  var selDoor = state.drawing.objects.filter(function(o){
    return o.id === editor.selectedId && o.type === "porta";
  })[0];
  var doorRow = $("#doorActions");
  if(doorRow) doorRow.hidden = !(editor.on && selDoor);
  var toggleDoorBtn = $("#toggleDoorBtn");
  if(toggleDoorBtn && selDoor)
    toggleDoorBtn.textContent = selDoor.open ? "Chiudi porta" : "Apri porta";
  $("#snapBtn").setAttribute("aria-pressed", editor.snap ? "true" : "false");
  $("#blankBtn").textContent = state.map.type === "blank"
    ? (state.baseBackup ? "Ripristina base precedente" : "Foglio vuoto ✓")
    : "Foglio vuoto";
  $("#clearDrawingBtn").disabled = !state.drawing.objects.length;
  var nameInput = $("#mapNameInput");
  if(document.activeElement !== nameInput) nameInput.value = state.map.name;
  var n = state.drawing.objects.length;
  $("#editHint").innerHTML = (TOOL_HINTS[editor.tool] || "") +
    ' <span style="white-space:nowrap">· ' + n + (n === 1 ? " elemento disegnato" : " elementi disegnati") +
    " · le pedine sono ferme finché modifichi</span>";
  $(".map-hint").textContent = editor.on
    ? "Modalità modifica · due dita per spostarti e zoomare"
    : "Trascina per spostarti · Ctrl+rotella o pinch per lo zoom · rotella per scorrere · trascina le pedine";
}
function enterEdit(){
  if(editor.on){ exitEdit(); return; }
  var start = function(){
    editor.on = true;
    updateEditUI();
    requestAnimationFrame(function(){
      if(!view.fitted || !view.userMoved) fitView(); else drawMap();
    });
  };
  if(!state.drawing.objects.length && state.map.type !== "blank"){
    choiceDialog("Disegnare la mappa",
      "Vuoi partire da un foglio vuoto di pergamena, oppure disegnare sopra la mappa attuale (stanze, porte, trappole, etichette)? La base attuale non viene persa in nessuno dei due casi.",
      "Foglio vuoto", "Disegna sopra").then(function(choice){
        if(choice === "cancel") return;
        if(choice === "ok") useBlankBase();
        start();
      });
  }else{
    start();
  }
}
function exitEdit(){
  editor.on = false;
  editor.preview = null; editor.selectedId = null; editorDrag = null;
  hideLabelRow();
  updateEditUI();
  requestAnimationFrame(function(){
    if(!view.fitted || !view.userMoved) fitView(); else drawMap();
  });
}
function useBlankBase(){
  if(state.map.type === "blank") return;
  state.baseBackup = JSON.parse(JSON.stringify(state.map));
  state.map = { type:"blank", seed:state.map.seed, name:"Mappa disegnata",
                image:"", w:WORLD.w, h:WORLD.h };
  mapImg = null;
  save(); refreshAll(); fitView();
}
function restoreBase(){
  if(!state.baseBackup) return;
  state.map = state.baseBackup;
  state.baseBackup = null;
  save();
  loadMapImage(function(){ refreshAll(); fitView(); });
}
function resetEditorState(){
  editor.undo = []; editor.redo = []; editor.selectedId = null;
  editor.preview = null; editorDrag = null;
  if(editor.on) exitEdit(); else updateEditUI();
}
/* --- geometria e aggancio --- */
function screenToWorld(e){
  var rect = $("#mapViewport").getBoundingClientRect();
  return { x:(e.clientX-rect.left-view.ox)/view.scale,
           y:(e.clientY-rect.top-view.oy)/view.scale };
}
function clampWorld(p){
  var ws = worldSize();
  return { x:clamp(p.x,0,ws.w), y:clamp(p.y,0,ws.h) };
}
function snapLine(v){ return editor.snap ? Math.round(v/state.grid.size)*state.grid.size : v; }
function snapCenter(v){
  var g = state.grid.size;
  return editor.snap ? (Math.floor(v/g)+.5)*g : v;
}
function distToSegment(p, a, b){
  var dx = b[0]-a[0], dy = b[1]-a[1];
  var len2 = dx*dx+dy*dy;
  var t = len2 ? clamp(((p.x-a[0])*dx+(p.y-a[1])*dy)/len2, 0, 1) : 0;
  var x = a[0]+t*dx, y = a[1]+t*dy;
  return Math.hypot(p.x-x, p.y-y);
}
/* Porte: aggancio magnetico ai muri. Una porta appartiene a un muro:
   centro sul segmento, orientamento del segmento, posizione agganciata
   alla griglia lungo il muro. Senza muro vicino resta libera al centro
   del quadretto. Questo evita porte sfalsate di mezzo quadretto. */
function doorWallSegments(objects){
  var segs = [];
  (objects || []).forEach(function(o){
    if(o.type === "stanza"){
      segs.push([[o.x,o.y],[o.x+o.w,o.y]], [[o.x+o.w,o.y],[o.x+o.w,o.y+o.h]],
                [[o.x+o.w,o.y+o.h],[o.x,o.y+o.h]], [[o.x,o.y+o.h],[o.x,o.y]]);
    }else if(o.type === "muro" && Array.isArray(o.points)){
      for(var i=0;i+1<o.points.length;i++) segs.push([o.points[i],o.points[i+1]]);
    }else if(o.type === "corridoio" && Array.isArray(o.points)){
      var half = (o.width || state.grid.size) / 2;
      for(var j=0;j+1<o.points.length;j++){
        var a=o.points[j], b=o.points[j+1];
        var dx=b[0]-a[0], dy=b[1]-a[1], len=Math.hypot(dx,dy)||1;
        var nx=-dy/len*half, ny=dx/len*half;
        segs.push([[a[0]+nx,a[1]+ny],[b[0]+nx,b[1]+ny]],
                  [[a[0]-nx,a[1]-ny],[b[0]-nx,b[1]-ny]]);
      }
    }else if(o.type === "oggetto" && o.kind === "muro"){
      var ang = (o.rot || 0) * Math.PI / 180;
      var hx = Math.cos(ang) * (o.size || state.grid.size) * .52;
      var hy = Math.sin(ang) * (o.size || state.grid.size) * .52;
      segs.push([[o.x-hx,o.y-hy],[o.x+hx,o.y+hy]]);
    }
  });
  return segs;
}
function snapDoorPlacement(p, preferredDir, objects){
  var g = state.grid.size;
  var dir = preferredDir === "v" ? "v" : "h";
  if(!editor.snap)
    return { x:p.x, y:p.y, dir:dir, rot:dir === "v" ? 90 : 0, onWall:false };
  var best = null;
  doorWallSegments(objects || state.drawing.objects).forEach(function(seg){
    var a=seg[0], b=seg[1], dx=b[0]-a[0], dy=b[1]-a[1];
    var len2=dx*dx+dy*dy; if(!len2) return;
    var len=Math.sqrt(len2);
    var t=clamp(((p.x-a[0])*dx+(p.y-a[1])*dy)/len2,0,1);
    var qx=a[0]+dx*t, qy=a[1]+dy*t;
    var dist=Math.hypot(p.x-qx,p.y-qy);
    if(!best || dist < best.dist)
      best={a:a,b:b,dx:dx,dy:dy,len:len,t:t,x:qx,y:qy,dist:dist};
  });
  if(best && best.dist <= g*.95){
    /* scorri lungo il muro a passi di quadretto; estremi inclusi solo
       se il muro è corto, altrimenti la porta resta tutta nel muro */
    var along = best.t * best.len;
    var snappedAlong = (Math.floor(along/g)+.5)*g;
    if(best.len > g) snappedAlong=clamp(snappedAlong,g/2,best.len-g/2);
    else snappedAlong=best.len/2;
    var tt=snappedAlong/best.len;
    var x=best.a[0]+best.dx*tt, y=best.a[1]+best.dy*tt;
    var rot=((Math.round(Math.atan2(best.dy,best.dx)*180/Math.PI)%180)+180)%180;
    return { x:x, y:y, dir:Math.abs(Math.cos(rot*Math.PI/180))>=.5?"h":"v",
             rot:rot, onWall:true };
  }
  return { x:snapCenter(p.x), y:snapCenter(p.y), dir:dir,
           rot:dir === "v" ? 90 : 0, onWall:false };
}
function doorHitDistance(o,p){
  var s=o.size||state.grid.size;
  var ang=(o.rot ? o.rot : (o.dir==="v"?90:0))*Math.PI/180;
  var dx=Math.cos(ang), dy=Math.sin(ang);
  var relx=p.x-o.x, rely=p.y-o.y;
  var along=relx*dx+rely*dy, across=Math.abs(-relx*dy+rely*dx);
  if(Math.abs(along)>s*.66) return Infinity;
  return across;
}
function selectedDoor(){
  return state.drawing.objects.filter(function(o){
    return o.id===editor.selectedId && o.type==="porta";
  })[0] || null;
}
function toggleSelectedDoor(){
  var door=selectedDoor(); if(!door) return;
  pushUndo(); door.open=!door.open;
  save(); drawMap(); updateEditUI();
}
function rotateSelectedDoor(){
  var door=selectedDoor(); if(!door) return;
  pushUndo();
  door.dir=door.dir==="v"?"h":"v";
  door.rot=door.dir==="v"?90:0;
  save(); drawMap(); updateEditUI();
}
function hitObject(p){
  var tol = 15/Math.max(view.scale,.25), g = state.grid.size;
  var objs = state.drawing.objects;
  var ordered = objs.filter(function(o){ return o.type!=="stanza" && o.type!=="corridoio"; }).reverse()
    .concat(objs.filter(function(o){ return o.type==="stanza" || o.type==="corridoio"; }).reverse());
  for(var i=0;i<ordered.length;i++){
    var o = ordered[i];
    if(o.type === "porta"){
      if(doorHitDistance(o,p) <= Math.max(15,(o.size||g)*.3)+tol) return o;
      continue;
    }
    if(o.type === "stanza"){
      if(p.x>=o.x-tol && p.x<=o.x+o.w+tol && p.y>=o.y-tol && p.y<=o.y+o.h+tol) return o;
    }else if(o.type === "corridoio" || o.type === "muro"){
      var lim = (o.type==="corridoio" ? o.width/2 : Math.max(o.width/2,11)) + tol;
      for(var j=0;j<o.points.length-1;j++){
        if(distToSegment(p,o.points[j],o.points[j+1]) <= lim) return o;
      }
    }else{
      var b = objectBounds(o);
      if(p.x>=b.x-tol && p.x<=b.x+b.w+tol && p.y>=b.y-tol && p.y<=b.y+b.h+tol) return o;
    }
  }
  return null;
}
function addDrawObject(obj){
  if(capReached(state.drawing.objects, CAPS.drawing, "oggetti disegnati")) return null;
  pushUndo();
  state.drawing.objects.push(obj);
  editor.selectedId = obj.id;
  save(); drawMap(); updateEditUI();
  return obj;
}
function deleteSelected(){
  if(!editor.selectedId) return;
  pushUndo();
  state.drawing.objects = state.drawing.objects.filter(function(o){
    return o.id !== editor.selectedId;
  });
  editor.selectedId = null;
  save(); drawMap(); updateEditUI();
}
function hideLabelRow(){
  var row = $("#labelRow");
  if(row) row.hidden = true;
  editor.labelPoint = null; editor.labelEditId = null;
}
function openLabelRow(point, existing){
  editor.labelPoint = point;
  editor.labelEditId = existing ? existing.id : null;
  $("#labelRow").hidden = false;
  var input = $("#labelInput");
  input.value = existing ? existing.text : "";
  var secretBox = $("#labelSecret");
  if(secretBox) secretBox.checked = !!(existing && existing.secret);
  input.focus(); input.select();
}
function confirmLabel(){
  var text = $("#labelInput").value.trim().slice(0,48);
  if(!text){
    showGlobalToast("Scrivi il testo dell'etichetta, oppure annulla.", true);
    $("#labelInput").focus();
    return;
  }
  if(editor.labelEditId){
    var o = state.drawing.objects.filter(function(x){ return x.id === editor.labelEditId; })[0];
    if(o){ pushUndo(); o.text = text;
      o.secret = !!($("#labelSecret") && $("#labelSecret").checked);
      editor.selectedId = o.id; save(); drawMap(); updateEditUI(); }
  }else if(editor.labelPoint){
    addDrawObject({ id:uid(), type:"etichetta",
                    x:editor.labelPoint.x, y:editor.labelPoint.y, text:text,
                    secret: !!($("#labelSecret") && $("#labelSecret").checked) });
  }
  hideLabelRow();
}
function eraseAt(p, drag){
  var hit = hitObject(p);
  if(!hit) return;
  if(!drag.snapshotTaken){ pushUndoSnapshot(drag.before); drag.snapshotTaken = true; }
  state.drawing.objects = state.drawing.objects.filter(function(o){ return o.id !== hit.id; });
  if(editor.selectedId === hit.id) editor.selectedId = null;
  save(); drawMap(); updateEditUI();
}
function moveObjectTo(obj, orig, dx, dy){
  if(obj.type === "stanza" || obj.type === "porta" || obj.type === "oggetto" || obj.type === "etichetta"){
    obj.x = orig.x + dx; obj.y = orig.y + dy;
  }else{
    obj.points = orig.points.map(function(pt){ return [pt[0]+dx, pt[1]+dy]; });
  }
}
function simplifyPoints(points){
  if(points.length < 3) return points;
  var out = [points[0]];
  for(var i=1;i<points.length-1;i++){
    var a = out[out.length-1], b = points[i], c = points[i+1];
    var cross = (b[0]-a[0])*(c[1]-b[1]) - (b[1]-a[1])*(c[0]-b[0]);
    if(Math.abs(cross) > 1) out.push(b);
  }
  out.push(points[points.length-1]);
  return out;
}
/* --- puntatore nell'editor: true = gesto gestito qui --- */
function editorPointerDown(e){
  if(!editor.on || editor.tool === "mano") return false;
  var p = clampWorld(screenToWorld(e));
  var g = state.grid.size;
  if(editor.tool === "seleziona"){
    var sel = state.drawing.objects.filter(function(o){ return o.id === editor.selectedId; })[0];
    if(sel && sel.type === "stanza"){
      var tol = 22/Math.max(view.scale,.25);
      if(Math.abs(p.x-(sel.x+sel.w)) < tol && Math.abs(p.y-(sel.y+sel.h)) < tol){
        editorDrag = { kind:"resize", obj:sel, orig:JSON.parse(JSON.stringify(sel)),
                       before:drawingSnapshot(), changed:false };
        return true;
      }
    }
    var hit = hitObject(p);
    if(!hit){ editor.selectedId = null; drawMap(); updateEditUI(); return false; }
    editor.selectedId = hit.id;
    editorDrag = { kind:"move", obj:hit, orig:JSON.parse(JSON.stringify(hit)),
                   start:p, before:drawingSnapshot(), changed:false };
    drawMap(); updateEditUI();
    return true;
  }
  if(editor.tool === "stanza"){
    var s = { x:snapLine(p.x), y:snapLine(p.y) };
    editorDrag = { kind:"stanza", start:s };
    editor.preview = { id:"preview", type:"stanza", x:s.x, y:s.y, w:0, h:0 };
    drawMap();
    return true;
  }
  if(editor.tool === "corridoio" || editor.tool === "muro"){
    var pt = editor.tool === "corridoio"
      ? [snapCenter(p.x), snapCenter(p.y)] : [snapLine(p.x), snapLine(p.y)];
    editorDrag = { kind:"path", tool:editor.tool, points:[pt] };
    editor.preview = { id:"preview", type:editor.tool, points:[pt,pt],
                       width: editor.tool === "corridoio" ? g : 12 };
    drawMap();
    return true;
  }
  if(editor.tool === "porta"){
    var placed = snapDoorPlacement(p, "h");
    var existingDoor = state.drawing.objects.filter(function(o){
      return o.type === "porta" &&
        Math.hypot(o.x-placed.x,o.y-placed.y) < g*.4;
    })[0];
    if(existingDoor){
      editor.selectedId = existingDoor.id; editor.preview = null;
      drawMap(); updateEditUI();
      return true;
    }
    editorDrag = { kind:"porta", start:p, placement:placed };
    editor.preview = { id:"preview", type:"porta", preview:true,
      x:placed.x, y:placed.y, dir:placed.dir, rot:placed.rot,
      onWall:placed.onWall, open:false, size:g };
    drawMap();
    return true;
  }
  if(editor.tool === "oggetto"){
    addDrawObject({ id:uid(), type:"oggetto", kind:editor.objectKind,
                    x:snapCenter(p.x), y:snapCenter(p.y), size:g });
    return true;
  }
  if(editor.tool === "etichetta"){
    openLabelRow({ x:snapCenter(p.x), y:snapCenter(p.y) }, null);
    return true;
  }
  if(editor.tool === "gomma"){
    editorDrag = { kind:"gomma", before:drawingSnapshot(), snapshotTaken:false };
    eraseAt(p, editorDrag);
    return true;
  }
  return false;
}
function editorPointerMove(e){
  if(!editor.on || !editorDrag) return false;
  var p = clampWorld(screenToWorld(e));
  var g = state.grid.size, d = editorDrag;
  if(d.kind === "stanza"){
    var x = snapLine(p.x), y = snapLine(p.y);
    editor.preview = { id:"preview", type:"stanza",
      x:Math.min(d.start.x,x), y:Math.min(d.start.y,y),
      w:Math.abs(x-d.start.x), h:Math.abs(y-d.start.y) };
    drawMap();
  }else if(d.kind === "path"){
    var pt = d.tool === "corridoio"
      ? [snapCenter(p.x), snapCenter(p.y)] : [snapLine(p.x), snapLine(p.y)];
    var last = d.points[d.points.length-1];
    if(Math.hypot(pt[0]-last[0], pt[1]-last[1]) >= g*.45){
      d.points.push(pt);
      editor.preview.points = d.points.slice();
      drawMap();
    }
  }else if(d.kind === "porta"){
    var dx = p.x-d.start.x, dy = p.y-d.start.y;
    var preferred = Math.hypot(dx,dy) > 12
      ? (Math.abs(dx) >= Math.abs(dy) ? "h" : "v")
      : (editor.preview ? editor.preview.dir : "h");
    /* trascinando si scorre lungo il muro vicino; lontano dai muri
       la direzione del gesto orienta la porta libera */
    var placedMove = snapDoorPlacement(p, preferred);
    d.placement = placedMove;
    editor.preview = { id:"preview", type:"porta", preview:true,
      x:placedMove.x, y:placedMove.y, dir:placedMove.dir,
      rot:placedMove.rot, onWall:placedMove.onWall, open:false, size:g };
    drawMap();
  }else if(d.kind === "gomma"){
    eraseAt(p, d);
  }else if(d.kind === "move" && d.obj.type === "porta"){
    var candidate = { x:d.orig.x + (p.x-d.start.x),
                      y:d.orig.y + (p.y-d.start.y) };
    var placedDrag = snapDoorPlacement(candidate, d.orig.dir,
      state.drawing.objects.filter(function(o){ return o.id !== d.obj.id; }));
    if(placedDrag.x !== d.orig.x || placedDrag.y !== d.orig.y ||
       placedDrag.rot !== (d.orig.rot || 0)) d.changed = true;
    d.obj.x=placedDrag.x; d.obj.y=placedDrag.y;
    d.obj.dir=placedDrag.dir; d.obj.rot=placedDrag.rot;
    drawMap();
  }else if(d.kind === "move"){
    var mdx = p.x-d.start.x, mdy = p.y-d.start.y;
    if(editor.snap){
      mdx = Math.round(mdx/g)*g; mdy = Math.round(mdy/g)*g;
    }
    if(mdx || mdy) d.changed = true;
    moveObjectTo(d.obj, d.orig, mdx, mdy);
    /* spostando una stanza, le pedine che sono dentro la seguono */
    if(d.obj.type === "stanza"){
      var ddx = mdx - (d.appliedDx || 0), ddy = mdy - (d.appliedDy || 0);
      if(ddx || ddy){
        if(!d.carried){
          d.carried = state.characters.concat(state.creatures).filter(function(c){
            return c.token.x >= d.orig.x && c.token.x <= d.orig.x + d.orig.w &&
                   c.token.y >= d.orig.y && c.token.y <= d.orig.y + d.orig.h;
          });
        }
        d.carried.forEach(function(c){ c.token.x += ddx; c.token.y += ddy; });
        d.appliedDx = mdx; d.appliedDy = mdy;
        positionTokens();
      }
    }
    drawMap();
  }else if(d.kind === "resize"){
    var nw = Math.max(g*.8, snapLine(p.x)-d.obj.x);
    var nh = Math.max(g*.8, snapLine(p.y)-d.obj.y);
    if(nw !== d.orig.w || nh !== d.orig.h) d.changed = true;
    d.obj.w = nw; d.obj.h = nh;
    drawMap();
  }
  return true;
}
function editorPointerUp(e){
  if(!editor.on || !editorDrag) return false;
  var d = editorDrag, g = state.grid.size;
  editorDrag = null;
  if(d.kind === "stanza"){
    var pv = editor.preview; editor.preview = null;
    if(pv && pv.w >= g*.8 && pv.h >= g*.8){
      addDrawObject({ id:uid(), type:"stanza", x:pv.x, y:pv.y, w:pv.w, h:pv.h });
    }else if(pv){
      /* tocco semplice: stanza pronta 4x3 quadretti */
      addDrawObject({ id:uid(), type:"stanza",
        x:clamp(pv.x-g*2,0,worldSize().w-g*4), y:clamp(pv.y-g*1.5,0,worldSize().h-g*3),
        w:g*4, h:g*3 });
    }
  }else if(d.kind === "path"){
    editor.preview = null;
    var points = simplifyPoints(d.points);
    if(points.length >= 2){
      addDrawObject({ id:uid(), type:d.tool, points:points,
                      width: d.tool === "corridoio" ? g : 12 });
    }else{
      drawMap();
    }
  }else if(d.kind === "porta"){
    var placedUp = d.placement || snapDoorPlacement(d.start, "h");
    editor.preview = null;
    addDrawObject({ id:uid(), type:"porta", x:placedUp.x, y:placedUp.y,
                    dir:placedUp.dir, rot:placedUp.rot, open:false, size:g });
  }else if(d.kind === "move" || d.kind === "resize"){
    if(d.changed){ pushUndoSnapshot(d.before); save(); positionTokens(); }
    drawMap(); updateEditUI();
  }else if(d.kind === "gomma"){
    drawMap(); updateEditUI();
  }
  return true;
}
function editorCancelDrag(){
  if(editorDrag && (editorDrag.kind === "move" || editorDrag.kind === "resize")){
    var obj = editorDrag.obj, orig = editorDrag.orig;
    Object.keys(obj).forEach(function(k){
      if(!(k in orig)) delete obj[k];
    });
    Object.keys(orig).forEach(function(k){ obj[k] = orig[k]; });
    if(editorDrag.carried){
      var adx = editorDrag.appliedDx || 0, ady = editorDrag.appliedDy || 0;
      editorDrag.carried.forEach(function(c){ c.token.x -= adx; c.token.y -= ady; });
      positionTokens();
    }
  }
  editorDrag = null; editor.preview = null;
  if(editor.on) drawMap();
}
function bindEditorEvents(){
  $("#editMapBtn").addEventListener("click", enterEdit);
  $("#doneEditBtn").addEventListener("click", exitEdit);
  $$("[data-tool]").forEach(function(b){
    b.addEventListener("click", function(){ setTool(b.getAttribute("data-tool")); });
  });
  $$("[data-object-kind]").forEach(function(b){
    b.addEventListener("click", function(){
      editor.objectKind = b.getAttribute("data-object-kind");
      updateEditUI();
    });
  });
  $("#undoBtn").addEventListener("click", undoDrawing);
  $("#redoBtn").addEventListener("click", redoDrawing);
  $("#deleteSelBtn").addEventListener("click", deleteSelected);
  var toggleDoorBtn = $("#toggleDoorBtn");
  if(toggleDoorBtn) toggleDoorBtn.addEventListener("click", toggleSelectedDoor);
  var rotateDoorBtn = $("#rotateDoorBtn");
  if(rotateDoorBtn) rotateDoorBtn.addEventListener("click", rotateSelectedDoor);
  var mapVp = $("#mapViewport");
  if(mapVp){
    mapVp.addEventListener("pointermove", function(e){
      if(!editor.on || editor.tool !== "porta" || editorDrag ||
         e.pointerType !== "mouse" || e.buttons) return;
      var hp = clampWorld(screenToWorld(e));
      var placedHover = snapDoorPlacement(hp, "h");
      editor.preview = { id:"preview", type:"porta", preview:true,
        x:placedHover.x, y:placedHover.y, dir:placedHover.dir,
        rot:placedHover.rot, onWall:placedHover.onWall,
        open:false, size:state.grid.size };
      drawMap();
    });
    mapVp.addEventListener("pointerleave", function(){
      if(editor.preview && editor.preview.type === "porta" && !editorDrag){
        editor.preview = null; drawMap();
      }
    });
  }
  $("#snapBtn").addEventListener("click", function(){
    editor.snap = !editor.snap; updateEditUI();
  });
  $("#blankBtn").addEventListener("click", function(){
    if(state.map.type === "blank") restoreBase(); else useBlankBase();
    updateEditUI();
  });
  $("#clearDrawingBtn").addEventListener("click", function(){
    if(!state.drawing.objects.length) return;
    confirmDialog("Cancellare tutto il disegno?",
      "Stanze, corridoi, muri, porte, oggetti ed etichette disegnati verranno rimossi. Potrai comunque annullare con Annulla subito dopo.",
      "Cancella disegno").then(function(ok){
        if(!ok) return;
        pushUndo();
        state.drawing.objects = [];
        editor.selectedId = null;
        save(); drawMap(); updateEditUI();
      });
  });
  $("#mapNameInput").addEventListener("input", function(){
    state.map.name = this.value.slice(0,80);
    $("#mapName").textContent = state.map.name || "Mappa";
    save();
  });
  $("#labelOkBtn").addEventListener("click", confirmLabel);
  $("#labelCancelBtn").addEventListener("click", hideLabelRow);
  $("#labelInput").addEventListener("keydown", function(e){
    if(e.key === "Enter"){ e.preventDefault(); confirmLabel(); }
    if(e.key === "Escape"){ e.preventDefault(); hideLabelRow(); }
  });
  document.addEventListener("keydown", function(e){
    if(!editor.on) return;
    if(!$("#modalBack").hidden) return;
    if(!$("#playerPreview").hidden) return;
    var tag = (e.target && e.target.tagName) || "";
    if(tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z"){
      e.preventDefault();
      if(e.shiftKey) redoDrawing(); else undoDrawing();
    }else if((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y"){
      e.preventDefault(); redoDrawing();
    }else if((e.key === "r" || e.key === "R") && selectedDoor()){
      e.preventDefault(); rotateSelectedDoor();
    }else if((e.key === "o" || e.key === "O") && selectedDoor()){
      e.preventDefault(); toggleSelectedDoor();
    }else if(e.key === "Delete" || e.key === "Backspace"){
      if(editor.selectedId){ e.preventDefault(); deleteSelected(); }
    }else if(e.key === "Escape"){
      if(editorDrag) editorCancelDrag(); else exitEdit();
    }
  });
}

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
/* Entra in shake solo con pressione vera: tempo >= HOLD_MS senza
   essersi gia' allontanati come un flick. Un flick immediato resta
   flick (comportamento storico intatto); chi tiene premuto e poi
   trascina agita. */
function shouldEnterHold(opts){
  if(!opts || !opts.enabled || opts.rolling || opts.holding) return false;
  if(opts.flickCandidate) return false;
  return (opts.now - opts.t0) >= HOLD_MS &&
         opts.maxDistPx <= HOLD_MAX_DIST_PX;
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
  makeSpawnThrow:makeSpawnThrow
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
  function enterHold(){
    if(!gesture || gesture.holding) return;
    if(!BraciereDiceGesture.shouldEnterHold({
      enabled: gesture.enabled, rolling: Dice3D.rolling(), holding: false,
      flickCandidate: gesture.flickCandidate, t0: gesture.t0,
      now: performance.now(), maxDistPx: gesture.tracker.maxDistPx
    })) return;
    gesture.holding = true;
    wrap.classList.add("dice-holding");
    Dice3D.holdStart(holdSpecs(), gesture.lastPoint);
    if(navigator.vibrate) navigator.vibrate(8);
  }
  /* la pressione lunga non deve aprire menu/callout sul vassoio */
  wrap.addEventListener("contextmenu", function(e){ e.preventDefault(); });
  wrap.addEventListener("pointerdown", function(e){
    if(gesture || (e.button != null && e.button > 0)) return;
    var now = performance.now();
    var enabled = diceGestureEnabled();
    var point = enabled ? trayPointAt(e) : null;
    gesture = { id:e.pointerId, x0:e.clientX, y0:e.clientY, t0:now,
      enabled:enabled, holding:false, flickCandidate:false, cancelled:false,
      lastPoint:point, holdTimer:null,
      tracker: enabled ? BraciereDiceGesture.createTracker(
        e.clientX, e.clientY, point, now) : null,
      points:[{ x:e.clientX, y:e.clientY, t:now }] };
    try{ wrap.setPointerCapture(e.pointerId); }catch(err){}
    if(enabled)
      gesture.holdTimer = setTimeout(enterHold,
        BraciereDiceGesture.HOLD_MS);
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
      gesture.flickCandidate = true;
    if(gesture.holding)
      Dice3D.holdMove(point,
        BraciereDiceGesture.trackerEnergyAt(gesture.tracker, now));
    else enterHold();
  });
  function endGesture(e, cancelled){
    if(!gesture || e.pointerId !== gesture.id) return;
    var g = gesture; gesture = null;
    if(g.holdTimer) clearTimeout(g.holdTimer);
    wrap.classList.remove("dice-holding");
    if(cancelled || g.cancelled){
      if(g.holding)
        Dice3D.holdCancel(state.history[0] ? state.history[0].dice : null);
      return;
    }
    var now = performance.now();
    var dx = e.clientX - g.x0, dy = e.clientY - g.y0;
    var dist = Math.sqrt(dx*dx + dy*dy);
    var inOverlay = !$("#diceOverlay").hidden;
    if(g.holding){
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
        rerollLast(BraciereDiceGesture.releaseThrow({
          mode:"click", point:trayPointAt(e), bounds:DiceEngine.BOUNDS,
          reduced:reducedMotion() }));
      }else{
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
    rerollLast({
      dirX: vx/speedPx, dirZ: vy/speedPx,
      speed: clamp(speedPx/230, 2.5, 8.6)
    });
  }
  wrap.addEventListener("pointerup", function(e){ endGesture(e, false); });
  wrap.addEventListener("pointercancel", function(e){ endGesture(e, true); });
  document.addEventListener("keydown", function(e){
    if(e.key === "Escape" && gesture && gesture.holding){
      gesture.cancelled = true;
      wrap.classList.remove("dice-holding");
      Dice3D.holdCancel(state.history[0] ? state.history[0].dice : null);
    }
  });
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
  if(mag > SHAKE_THRESHOLD && now - lastShakeAt > SHAKE_COOLDOWN_MS &&
     !rollInFlight){
    lastShakeAt = now;
    var speed = clamp(4 + mag / 4, 4, 8.2);
    var launched = false;
    if(typeof window.__braciereLaunchPrepared === "function")
      launched = !!window.__braciereLaunchPrepared({ speed: speed });
    if(!launched) rerollLast({ speed: speed });
    if(navigator.vibrate) vibrate(14);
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

/* ================= eventi ================= */
function bindEvents(){
  $$("[data-view-btn]").forEach(function(b){
    b.addEventListener("click", function(){ setView(b.getAttribute("data-view-btn")); });
  });
  $$("[data-tab-btn]").forEach(function(b){
    b.addEventListener("click", function(){ setTab(b.getAttribute("data-tab-btn")); });
  });
  $("#lastRoll").addEventListener("click", function(){
    if(window.innerWidth < 1024) setView("dadi"); else setTab("dadi");
  });
  $("#toastClose").addEventListener("click", hideToast);
  $("#diceOverlayClose").addEventListener("click", function(e){
    e.stopPropagation(); closeDiceOverlay(false);
  });
  $("#diceOverlay").addEventListener("click", function(e){
    if(e.button != null && e.button !== 0) return;
    if(e.target.id === "diceOverlayClose") return;
    if(performance.now() < suppressOverlayClickUntil) return;
    if(window.innerWidth < 1024) setView("dadi"); else setTab("dadi");
  });
  bindEditorEvents();
  $("#rollToast").addEventListener("click", function(e){
    if(e.target.id === "toastClose") return;
    hideToast();
    if(window.innerWidth < 1024) setView("dadi"); else setTab("dadi");
  });
  $("#modalOk").addEventListener("click", function(){
    closeModal($("#modalAlt").hidden ? true : "ok");
  });
  $("#modalAlt").addEventListener("click", function(){ closeModal("alt"); });
  $("#modalCancel").addEventListener("click", function(){
    closeModal($("#modalAlt").hidden ? false : "cancel");
  });
  $("#modalBack").addEventListener("click", function(e){ if(e.target === this) closeModal($("#modalAlt").hidden ? false : "cancel"); });
  /* --- mappa --- */
  $("#uploadMapBtn").addEventListener("click", function(){ $("#mapFile").click(); });
  $("#mapFile").addEventListener("change", function(){
    var file = this.files[0]; this.value = "";
    if(!file) return;
    readImageFile(file, 2400, false, function(dataUrl, w, h){
      if(!dataUrl){ setArchStatus("Immagine non leggibile: prova con un PNG o JPG.", true); return; }
      var applyMap = function(){
      state.map = { type:"image", seed:state.map.seed,
        name: file.name.replace(/\.[^.]+$/,"").slice(0,80) || "Mappa caricata",
        image:dataUrl, w:w, h:h };
      state.fog = { mode:"none", ops: [] };
      state.characters.forEach(function(c,i){
        c.token.x = w/2 + (i-(state.characters.length-1)/2)*90;
        c.token.y = h/2;
      });
      state.creatures.forEach(function(c,i){
        c.token.x = clamp(w/2 + (i%5-2)*state.grid.size*1.15, 30, Math.max(30,w-30));
        c.token.y = clamp(h/2 + state.grid.size*1.6 +
          Math.floor(i/5)*state.grid.size*1.15, 30, Math.max(30,h-30));
      });
      state.templates.forEach(function(t){
        t.x = clamp(t.x, 0, w); t.y = clamp(t.y, 0, h);
      });
      state.dmPins.forEach(function(pin){
        pin.x = clamp(pin.x, 0, w); pin.y = clamp(pin.y, 0, h);
      });
      save();
      loadMapImage(function(){ refreshAll(); fitView(); });
      };
      var kept = typeof preserveCurrentMapInLibrary === "function"
        ? preserveCurrentMapInLibrary() : null;
      if(kept){
        applyMap();
        showGlobalToast("Mappa caricata. La precedente è conservata in libreria come «" + kept + "».");
      }else{
        confirmDialog("Sostituire la mappa attuale?",
          "La libreria è piena e la mappa attuale non può essere conservata: caricando la nuova immagine, mappa, disegno e nebbia attuali andranno persi.",
          "Sostituisci mappa").then(function(ok){ if(ok) applyMap(); });
      }
    });
  });
  $("#genMapBtn").addEventListener("click", function(){
    var applySketch = function(){
    var seed = Math.floor(Math.random()*1e9);
    var prevWs = worldSize();
    var newW = clamp(prevWs.w || WORLD.w, 100, 8000);
    var newH = clamp(prevWs.h || WORLD.h, 100, 8000);
    state.map = { type:"sketch", seed:seed, name:"Cripta del braciere", image:"", w:newW, h:newH };
    state.fog = { mode:"none", ops: [] };
    var ent = layoutFor(seed).entrance;
    var ex = ent.cx * (newW / WORLD.w), ey = ent.cy * (newH / WORLD.h);
    state.characters.forEach(function(c,i){
      c.token.x = clamp(ex + (i-(state.characters.length-1)/2)*76, 30, Math.max(30, newW-30));
      c.token.y = clamp(ey + 26, 30, Math.max(30, newH-30));
    });
    state.creatures.forEach(function(c,i){
      c.token.x = clamp(ex + (i%5-2)*state.grid.size*1.15, 30, Math.max(30, newW-30));
      c.token.y = clamp(ey - 70 - Math.floor(i/5)*state.grid.size*1.15, 30, Math.max(30, newH-30));
    });
    mapImg = null; save(); refreshAll(); fitView();
    };
    var keptSketch = typeof preserveCurrentMapInLibrary === "function"
      ? preserveCurrentMapInLibrary() : null;
    if(keptSketch){
      applySketch();
      showGlobalToast("Nuovo schizzo pronto. La mappa precedente è conservata in libreria come «" + keptSketch + "».");
    }else{
      confirmDialog("Generare un nuovo schizzo?",
        "La libreria è piena e la mappa attuale non può essere conservata: mappa, disegno e nebbia attuali andranno persi.",
        "Nuovo schizzo").then(function(ok){ if(ok) applySketch(); });
    }
  });
  $("#gridToggle").addEventListener("click", function(){
    state.grid.on = !state.grid.on; save();
    this.setAttribute("aria-pressed", state.grid.on ? "true" : "false");
    drawMap();
  });
  $("#gridSize").addEventListener("input", function(){
    state.grid.size = +this.value;
    $("#gridSizeVal").textContent = this.value;
    save(); drawMap();
  });
  $("#zoomIn").addEventListener("click", function(){
    var vp = $("#mapViewport"); zoomAt(vp.clientWidth/2, vp.clientHeight/2, 1.3);
  });
  $("#zoomOut").addEventListener("click", function(){
    var vp = $("#mapViewport"); zoomAt(vp.clientWidth/2, vp.clientHeight/2, 1/1.3);
  });
  $("#fitBtn").addEventListener("click", fitView);
  $("#centerAllBtn").addEventListener("click", function(){
    var all = state.characters.concat(state.creatures);
    if(!all.length){ showGlobalToast("Nessuna pedina da centrare.", true); return; }
    confirmDialog("Spostare tutte le pedine al centro?",
      all.length + " pedine verranno raccolte al centro della vista, perdendo le posizioni attuali.",
      "Tutte al centro").then(function(ok){
        if(!ok) return;
        all.forEach(function(c,i){
          placeAtCenter(c, (i-(all.length-1)/2)*84, 0);
        });
        save(); positionTokens();
      });
  });
  $("#tokenChips").addEventListener("click", function(e){
    var chipName = e.target.closest("[data-chip-select]");
    if(chipName){
      var chipKind = chipName.getAttribute("data-chip-kind") || "char";
      var chipList = chipKind === "creature" ? state.creatures : state.characters;
      var chipEnt = chipList.filter(function(x){
        return x.id === chipName.getAttribute("data-chip-select");
      })[0];
      if(chipEnt){
        if(chipKind === "char") selectCharacter(chipEnt.id, false);
        else if(typeof selectedTokenRef !== "undefined"){
          selectedTokenRef = { kind:"creature", id:chipEnt.id };
          renderTokens();
        }
        if(typeof renderTokenQuick === "function") renderTokenQuick();
      }
      return;
    }
    var eye = e.target.closest("[data-vis-id]");
    if(eye){
      var eKind = eye.getAttribute("data-vis-kind") || "char";
      var eList = eKind === "creature" ? state.creatures : state.characters;
      var ent = eList.filter(function(x){ return x.id === eye.getAttribute("data-vis-id"); })[0];
      if(ent){
        ent.visible = ent.visible === false ? true : false;
        save(); renderTokens(); renderInitiative();
      }
      return;
    }
    var btn = e.target.closest("[data-center]");
    if(!btn) return;
    var kind = btn.getAttribute("data-center-kind") || "char";
    var list = kind === "creature" ? state.creatures : state.characters;
    var c = list.filter(function(x){ return x.id === btn.getAttribute("data-center"); })[0];
    if(c){
      placeAtCenter(c,0,0);
      if(kind === "char") selectCharacter(c.id,false);
      else if(typeof selectedTokenRef !== "undefined"){
        selectedTokenRef = { kind:"creature", id:c.id };
        renderTokens();
      }
      save(); positionTokens();
    }
  });
  $("#tokenLayer").addEventListener("dblclick", function(e){
    var t = e.target.closest(".token");
    if(!t) return;
    if((t.getAttribute("data-kind") || "char") === "char")
      selectCharacter(t.getAttribute("data-id"), true);
    else if(window.innerWidth < 1024) setView("mostri");
    else setTab("mostri");
  });

  /* --- schede: campi --- */
  function onField(id, fn){
    $(id).addEventListener("input", function(){ fn(selected(), this); save(); updateDerived(); });
    /* a fine modifica il campo viene riscritto col valore davvero
       salvato (clampato), così ciò che si legge è ciò che resta */
    $(id).addEventListener("change", function(){
      var c = selected(); fn(c, this);
      var values = { "#fName":c.name, "#fClass":c.cls, "#fLevel":c.level,
        "#fHp":c.hp, "#fHpMax":c.hpMax, "#fXp":c.xp, "#fAc":c.ac,
        "#fSpeed":c.speed, "#fAtkName":c.attack.name,
        "#fAtkBonus":c.attack.bonus, "#fAtkDamage":c.attack.damage,
        "#fNotes":c.notes };
      if(id in values) this.value = values[id];
      save(); updateDerived(); renderCharChips(); renderTokens(); renderInitiative();
    });
  }
  onField("#fName", function(c,el){
    var v = el.value.slice(0,60);
    c.name = v.trim() ? v : (c.name && c.name.trim() ? c.name : "Senza nome");
    if(el.value.trim()) c.name = v;
    renderPortrait(c); renderCharChips(); renderTokens(); renderInitiative();
  });
  onField("#fClass", function(c,el){ c.cls = el.value.slice(0,60); });
  onField("#fLevel", function(c,el){ c.level = clamp(intOr(el.value, c.level),1,20); });
  onField("#fHp", function(c,el){ c.hp = clamp(intOr(el.value, c.hp),0,c.hpMax); renderCharChips(); renderTokens(); });
  onField("#fHpMax", function(c,el){ c.hpMax = clamp(intOr(el.value, c.hpMax),1,9999); c.hp = clamp(c.hp,0,c.hpMax); renderCharChips(); renderTokens(); });
  onField("#fXp", function(c,el){ c.xp = clamp(intOr(el.value, c.xp),0,9999999); });
  onField("#fAc", function(c,el){ c.ac = clamp(intOr(el.value, c.ac),0,40); });
  onField("#fSpeed", function(c,el){ c.speed = clamp(numOr(el.value, c.speed),0,60); });
  onField("#fAtkName", function(c,el){ c.attack.name = el.value.slice(0,50); });
  onField("#fAtkBonus", function(c,el){ c.attack.bonus = clamp(intOr(el.value, c.attack.bonus),-20,20); });
  onField("#fAtkDamage", function(c,el){ c.attack.damage = el.value.slice(0,30); });
  onField("#fNotes", function(c,el){ c.notes = el.value.slice(0,4000); });

  $("#damageBtn").addEventListener("click", function(){
    var c = selected(), amt = Math.max(0, intOr($("#hpAmount").value, 0));
    if(!amt){ showGlobalToast("Quantità 0: nessun danno applicato. Scrivi quanti PV togliere.", true); return; }
    c.hp = clamp(c.hp - amt, 0, c.hpMax); save(); updateDerived(); renderCharChips(); renderTokens(); renderInitiative();
  });
  $("#healBtn").addEventListener("click", function(){
    var c = selected(), amt = Math.max(0, intOr($("#hpAmount").value, 0));
    if(!amt){ showGlobalToast("Quantità 0: nessuna cura applicata. Scrivi quanti PV ripristinare.", true); return; }
    c.hp = clamp(c.hp + amt, 0, c.hpMax); save(); updateDerived(); renderCharChips(); renderTokens(); renderInitiative();
  });
  $("#xpAddBtn").addEventListener("click", function(){
    var c = selected(), amt = Math.max(0, intOr($("#xpAmount").value, 0));
    if(!amt){ showGlobalToast("Quantità 0: nessun PE aggiunto.", true); return; }
    c.xp += amt; save(); updateDerived();
  });
  $("#portraitBtn").addEventListener("click", function(){ $("#portraitFile").click(); });
  $("#portraitFile").addEventListener("change", function(){
    var file = this.files[0]; this.value = "";
    if(!file) return;
    readImageFile(file, 512, true, function(dataUrl){
      if(!dataUrl){
        showGlobalToast("Ritratto non leggibile: prova con un PNG o JPG.", true);
        return;
      }
      selected().portrait = dataUrl; save(); renderSheet(); renderTokens();
    });
  });
  $("#portraitClear").addEventListener("click", function(){
    selected().portrait = ""; save(); renderSheet(); renderTokens();
  });
  $("#charChips").addEventListener("click", function(e){
    var btn = e.target.closest("[data-char]");
    if(btn) selectCharacter(btn.getAttribute("data-char"), false);
  });
  $("#addCharBtn").addEventListener("click", function(){
    if(capReached(state.characters, CAPS.characters, "personaggi")) return;
    var c = sanitizeCharacter({
      name:"Nuovo eroe", cls:"", level:1, hp:10, hpMax:10, xp:0, ac:12, speed:9,
      color: PALETTE[state.characters.length % PALETTE.length],
      stats:{FOR:10,DES:10,COS:10,INT:10,SAG:10,CAR:10},
      attack:{name:"Spada corta", bonus:2, damage:"1d6"}
    }, state.characters.length);
    placeAtCenter(c, 0, 0);
    state.characters.push(c);
    selectCharacter(c.id, false); save();
  });
  $("#dupCharBtn").addEventListener("click", function(){
    if(capReached(state.characters, CAPS.characters, "personaggi")) return;
    var copy = JSON.parse(JSON.stringify(selected()));
    copy.id = uid(); copy.name = (copy.name + " (copia)").slice(0,60);
    copy.token.x += 70; copy.token.y += 40;
    state.characters.push(sanitizeCharacter(copy, state.characters.length));
    selectCharacter(copy.id, false); save();
  });
  $("#deleteCharBtn").addEventListener("click", function(){
    var c = selected();
    if(state.characters.length <= 1){
      confirmDialog("Ultimo personaggio", "Serve almeno un personaggio al tavolo: aggiungine un altro prima di eliminare " + c.name + ".", "Ho capito");
      return;
    }
    confirmDialog("Eliminare " + c.name + "?",
      "La scheda e la sua pedina verranno rimosse da questo dispositivo. Se vuoi conservarla, esportala prima.",
      "Elimina").then(function(ok){
        if(!ok) return;
        var removedChar = JSON.parse(JSON.stringify(c));
        var removedIdx = state.characters.indexOf(c);
        removeInitiativeEntries(function(e){ return e.charId === c.id; });
        state.characters = state.characters.filter(function(x){ return x.id !== c.id; });
        if(window.__braciereUndo) window.__braciereUndo(
          removedChar.name + " eliminato.", function(){
            state.characters.splice(Math.min(removedIdx, state.characters.length), 0, removedChar);
            state.selectedId = removedChar.id;
            save(); renderSheet(); renderTokens(); renderInitiative();
            showGlobalToast(removedChar.name + " ripristinato.");
          });
        state.selectedId = state.characters[0].id;
        if(typeof selectedTokenRef !== "undefined")
          selectedTokenRef = { kind:"char", id:state.selectedId };
        save(); renderSheet(); renderTokens(); renderInitiative();
      });
  });
  $("#exportCharBtn").addEventListener("click", function(){
    var c = selected();
    exportJSON({ app:"braciere", kind:"personaggio", character:c },
      "braciere-" + slugName(c.name) + ".json");
    setArchStatus("Scheda di " + c.name + " esportata.");
  });

  /* --- tiri dalla scheda --- */
  document.addEventListener("click", function(e){
    var c = selected();
    var el;
    if((el = e.target.closest("[data-roll-stat]"))){
      var k = el.getAttribute("data-roll-stat");
      var sName = STATS.filter(function(s){ return s.k === k; })[0].name;
      doRoll("1d20" + (statMod(c.stats[k]) ? fmtMod(statMod(c.stats[k])) : ""),
             c.name.split(" ")[0] + " — prova di " + sName,
             { name: c.name.split(" ")[0] + " — prova di " + sName });
    }else if((el = e.target.closest("[data-roll-save]"))){
      var k2 = el.getAttribute("data-roll-save");
      var sName2 = STATS.filter(function(s){ return s.k === k2; })[0].name;
      doRoll("1d20" + (saveTotal(c,k2) ? fmtMod(saveTotal(c,k2)) : ""),
             c.name.split(" ")[0] + " — tiro salvezza su " + sName2,
             { name: c.name.split(" ")[0] + " — salvezza su " + sName2 });
    }else if((el = e.target.closest("[data-roll-skill]"))){
      var name = el.getAttribute("data-roll-skill");
      doRoll("1d20" + (skillTotal(c,name) ? fmtMod(skillTotal(c,name)) : ""),
             c.name.split(" ")[0] + " — " + name,
             { name: c.name.split(" ")[0] + " — " + name });
    }else if((el = e.target.closest("[data-save-prof]"))){
      var k3 = el.getAttribute("data-save-prof");
      c.saveProf[k3] = !c.saveProf[k3]; save(); updateDerived();
    }else if((el = e.target.closest("[data-skill-prof]"))){
      var n3 = el.getAttribute("data-skill-prof");
      c.skillProf[n3] = !c.skillProf[n3]; save(); updateDerived();
    }else if((el = e.target.closest("[data-adv]"))){
      setAdv(el.getAttribute("data-adv"));
    }else if((el = e.target.closest("[data-condition]"))){
      var cond = el.getAttribute("data-condition");
      var at = c.conditions.indexOf(cond);
      if(at >= 0) c.conditions.splice(at,1); else c.conditions.push(cond);
      save(); renderConditions(); renderTokens(); renderInitiative();
    }
  });
  document.addEventListener("input", function(e){
    var inp = e.target.closest ? e.target.closest("[data-stat-score]") : null;
    if(!inp) return;
    var c = selected();
    var statKey = inp.getAttribute("data-stat-score");
    if(inp.value.trim() !== "")
      c.stats[statKey] = clamp(intOr(inp.value, c.stats[statKey]),1,30);
    save(); updateDerived();
  });
  document.addEventListener("change", function(e){
    var inp = e.target.closest ? e.target.closest("[data-stat-score]") : null;
    if(!inp) return;
    var c = selected(), k = inp.getAttribute("data-stat-score");
    c.stats[k] = clamp(intOr(inp.value, c.stats[k]),1,30);
    inp.value = c.stats[k];
    save(); updateDerived();
  });
  $("#profLbl").addEventListener("click", function(){
    var c = selected(), bonus = profBonus(c.level);
    doRoll("1d20" + fmtMod(bonus),
           c.name.split(" ")[0] + " — competenza (" + fmtMod(bonus) + ")",
           { name: c.name.split(" ")[0] + " — competenza" });
  });
  $("#initRoll").addEventListener("click", function(){
    var c = selected(), m = statMod(c.stats.DES);
    doRoll("1d20" + (m ? fmtMod(m) : ""), c.name.split(" ")[0] + " — iniziativa",
      { kind:"iniziativa", name: c.name.split(" ")[0] + " — iniziativa" },
      function(entry){ upsertInitiative(c, entry.total); renderInitiative(); save(); });
  });
  $("#attackHitBtn").addEventListener("click", function(){
    var c = selected();
    doRoll("1d20" + (c.attack.bonus ? fmtMod(c.attack.bonus) : ""),
           c.name.split(" ")[0] + " — colpire con " + (c.attack.name || "attacco"),
           { name: "Attacco di " + c.name.split(" ")[0] +
                   (c.attack.name ? " (" + c.attack.name + ")" : "") });
  });
  $("#attackDmgBtn").addEventListener("click", function(){
    var c = selected();
    if(!parseFormula(c.attack.damage)){
      confirmDialog("Formula danni non valida",
        "«" + c.attack.damage + "» non è una formula valida. Usa ad esempio 1d8+3 oppure 2d6+1d4.", "Correggo");
      return;
    }
    doRoll(c.attack.damage, c.name.split(" ")[0] + " — danni " + (c.attack.name || ""),
           { name: "Danni di " + c.name.split(" ")[0] +
                   (c.attack.name ? " (" + c.attack.name + ")" : "") });
  });

  /* --- dadi --- */
  $("#diceGrid").addEventListener("click", function(e){
    var btn = e.target.closest("[data-die]");
    if(!btn) return;
    var d = btn.getAttribute("data-die");
    if(d === "formula"){ $("#formulaInput").focus(); $("#formulaInput").select(); return; }
    doRoll("1d" + d, "d" + d);
  });
  $("#formulaForm").addEventListener("submit", function(e){
    e.preventDefault();
    var f = $("#formulaInput").value.trim();
    doRoll(f, f.replace(/\s+/g,""));
  });
  $("#formulaPresets").addEventListener("click", function(e){
    var btn = e.target.closest("[data-preset]");
    if(!btn) return;
    $("#formulaInput").value = btn.getAttribute("data-preset");
    doRoll(btn.getAttribute("data-preset"), btn.getAttribute("data-preset"));
  });
  $("#clearHistoryBtn").addEventListener("click", function(){
    if(!state.history.length){
      showGlobalToast("La cronologia è già vuota.");
      return;
    }
    confirmDialog("Svuotare la cronologia dei tiri?",
      state.history.length + " tiri verranno rimossi dalla cronologia e dalla vista giocatori.",
      "Svuota cronologia").then(function(ok){
        if(!ok) return;
        state.history = []; save(); renderHistory();
        showGlobalToast("Cronologia dei tiri svuotata.");
      });
  });
  $$("[data-roll-name]").forEach(function(b){
    b.addEventListener("click", function(){
      setRollNameField(b.getAttribute("data-roll-name"));
      var inp = $("#rollNameInput"); if(inp) inp.focus();
    });
  });
  var rollNameInp = $("#rollNameInput");
  if(rollNameInp) rollNameInp.addEventListener("input", function(){
    $$("[data-roll-name]").forEach(function(b){
      b.setAttribute("aria-pressed",
        b.getAttribute("data-roll-name") === rollNameInp.value.trim() &&
        rollNameInp.value.trim() !== "" ? "true" : "false");
    });
  });
  var diceSettingsToggle = $("#diceSettingsToggle");
  if(diceSettingsToggle && !diceSettingsToggle.dataset.bound){
    diceSettingsToggle.dataset.bound = "1";
    diceSettingsToggle.addEventListener("click", function(){
      toggleDiceUi("settings");
    });
  }
  var diceHistoryToggle = $("#diceHistoryToggle");
  if(diceHistoryToggle && !diceHistoryToggle.dataset.bound){
    diceHistoryToggle.dataset.bound = "1";
    diceHistoryToggle.addEventListener("click", function(){
      toggleDiceUi("history");
    });
  }
  $$("[data-history-filter]").forEach(function(b){
    b.addEventListener("click", function(){
      historyFilter = b.getAttribute("data-history-filter");
      try{ window.localStorage.setItem(diceUiKey() + "-filter", historyFilter); }catch(e){}
      renderHistory();
    });
  });
  $("#historyList").addEventListener("click", function(e){
    var star = e.target.closest("[data-history-star]");
    if(star){
      var hs = state.history[+star.getAttribute("data-history-star")];
      if(hs){ hs.important = !hs.important; save(); renderHistory(); }
      return;
    }
    var ren = e.target.closest("[data-history-rename]");
    if(ren){
      var hr = state.history[+ren.getAttribute("data-history-rename")];
      editingHistoryId = hr ? hr.id : null;
      renderHistory();
      return;
    }
    var renSave = e.target.closest("[data-rename-save]");
    if(renSave){
      var inp2 = $("[data-rename-input]");
      var he = state.history.filter(function(x){
        return x.id === renSave.getAttribute("data-rename-save"); })[0];
      if(he){
        he.name = cleanRollName(inp2 ? inp2.value : "");
        editingHistoryId = null;
        save(); renderHistory();
        if(state.history[0] === he){
          $("#lastRollL").textContent = rollTitle(he);
          $("#rollLabel").innerHTML = esc(rollTitle(he)) + " — <b>" + he.total + "</b>";
          setRollNameField(he.name);
        }
        showGlobalToast(he.name
          ? "Tiro rinominato: «" + he.name + "»."
          : "Nome del tiro rimosso.");
      }
      return;
    }
    if(e.target.closest("[data-rename-cancel]")){
      editingHistoryId = null; renderHistory(); return;
    }
    var btn = e.target.closest("[data-reroll]");
    if(!btn) return;
    var h = state.history[+btn.getAttribute("data-reroll")];
    if(h && parseFormula(h.formula))
      doRoll(h.formula, h.label,
        { name: h.name || "", kind: h.kind === "iniziativa" ? "iniziativa" : "" });
  });
  $("#historyList").addEventListener("keydown", function(e){
    if(e.key === "Enter" && e.target.closest &&
       e.target.closest("[data-rename-input]")){
      e.preventDefault();
      var saveBtn = $("[data-rename-save]");
      if(saveBtn) saveBtn.click();
    }else if(e.key === "Escape" && editingHistoryId){
      editingHistoryId = null; renderHistory();
    }
  });
  $("#diceSets").addEventListener("click", function(e){
    var btn = e.target.closest("[data-dice-set]");
    if(!btn) return;
    state.diceSet = btn.getAttribute("data-dice-set");
    save(); syncDicePrefs();
  });
  $("#diceSoundBtn").addEventListener("click", function(){
    state.diceSound = !state.diceSound;
    save(); syncDicePrefs();
  });
  bindDiceGesture();
  syncDiceGestureBtn();
  $("#diceGestureBtn").addEventListener("click", function(){
    BraciereDiceGesture.writePref(window.localStorage, !diceGestureEnabled());
    syncDiceGestureBtn();
  });
  $("#diceShakeBtn").addEventListener("click", function(){ setShake(!shakeOn, true); });
  if(state.diceShake && !(typeof DeviceMotionEvent !== "undefined" &&
     typeof DeviceMotionEvent.requestPermission === "function")) setShake(true, false);

  /* --- sessione --- */
  $("#rollGroupInitBtn").addEventListener("click", rollGroupInitiative);
  $("#nextTurnBtn").addEventListener("click", nextTurn);
  $("#clearInitBtn").addEventListener("click", function(){
    if(!state.initiative.entries.length) return;
    confirmDialog("Svuotare l'iniziativa?",
      "Ordine dei turni e round verranno azzerati. Schede e pedine restano al loro posto.",
      "Svuota").then(function(ok){
        if(!ok) return;
        state.initiative = { entries: [], activeId: null, round: 1 };
        save(); renderInitiative();
      });
  });
  $("#npcForm").addEventListener("submit", function(e){
    e.preventDefault();
    var rawName = $("#npcName").value.trim().slice(0,48);
    var name = rawName || "Avversario";
    if(!rawName) showGlobalToast("Nome vuoto: l'avversario si chiamerà «Avversario».");
    var hp = clamp(intOr($("#npcHp").value, 10), 1, 9999);
    var npcInitVal = clamp(intOr($("#npcInit").value, 10), -20, 60);
    var npcAcVal = clamp(intOr($("#npcAc").value, 10), 0, 40);
    $("#npcHp").value = hp;
    $("#npcInit").value = npcInitVal;
    $("#npcAc").value = npcAcVal;
    if(capReached(state.initiative.entries, CAPS.initiative, "ingressi in iniziativa")) return;
    state.initiative.entries.push({
      id: uid(), charId: null, name: name,
      init: npcInitVal,
      hp: hp, hpMax: hp, creatureId: null, visible: true,
      ac: npcAcVal
    });
    if(!state.initiative.activeId)
      state.initiative.activeId = sortedInitiative()[0].id;
    $("#npcName").value = "";
    save(); renderInitiative();
  });
  $("#initList").addEventListener("click", function(e){
    var btn;
    var counterBtn = e.target.closest &&
      e.target.closest("[data-init-react],[data-init-leg],[data-init-res]");
    if(counterBtn){
      var cid = counterBtn.getAttribute("data-init-react") ||
        counterBtn.getAttribute("data-init-leg") ||
        counterBtn.getAttribute("data-init-res");
      var entry2 = state.initiative.entries.filter(function(x){
        return x.id === cid; })[0];
      if(entry2){
        if(counterBtn.hasAttribute("data-init-react"))
          entry2.react = !entry2.react;
        else if(counterBtn.hasAttribute("data-init-leg")){
          if(e.altKey){
            entry2.legMax = ((entry2.legMax || 0) + 1) % 6;
            entry2.leg = entry2.legMax;
            showGlobalToast(entry2.name + ": azioni leggendarie " +
              entry2.legMax + " per round.");
          }else if(entry2.leg > 0) entry2.leg--;
          else if(!entry2.legMax){
            entry2.legMax = 3; entry2.leg = 2;
            showGlobalToast(entry2.name + ": azioni leggendarie 3 per " +
              "round, ne usa una (Alt+clic per cambiare il massimo).");
          }else showGlobalToast(entry2.name +
            " non ha azioni leggendarie rimaste in questo round.", true);
        }else{
          if(e.altKey){
            entry2.res = ((entry2.res || 0) + 1) % 6;
            showGlobalToast(entry2.name + ": resistenze leggendarie " +
              entry2.res + ".");
          }else if(entry2.res > 0){
            entry2.res--;
            showGlobalToast(entry2.name + " usa una resistenza " +
              "leggendaria: restano " + entry2.res + ".");
          }else{
            entry2.res = 3;
            showGlobalToast(entry2.name + ": resistenze leggendarie " +
              "impostate a 3 (Alt+clic per cambiarle, clic per usarne una).");
          }
        }
        save(); renderInitiative();
      }
      return;
    }
    if((btn = e.target.closest("[data-init-remove]"))){
      var id = btn.getAttribute("data-init-remove");
      removeInitiativeEntries(function(x){ return x.id === id; });
      save(); renderInitiative();
    }else if((btn = e.target.closest("[data-init-hp]"))){
      var entry = state.initiative.entries.filter(function(x){
        return x.id === btn.getAttribute("data-id");
      })[0];
      if(entry){
        var delta = +btn.getAttribute("data-init-hp");
        var cr = entry.creatureId
          ? state.creatures.filter(function(x){ return x.id === entry.creatureId; })[0]
          : null;
        /* via applyHp: TS concentrazione, conc a 0 PV, pedina aggiornata */
        if(cr) applyHp("creature", cr, delta);
        else{
          entry.hp = clamp(entry.hp + delta, 0, entry.hpMax);
          save(); renderInitiative();
        }
      }
    }else if((btn = e.target.closest("[data-init-select]"))){
      var sel = state.initiative.entries.filter(function(x){
        return x.id === btn.getAttribute("data-init-select");
      })[0];
      /* selezionare/centrare non cambia il turno attivo */
      if(sel && sel.charId){
        var c = state.characters.filter(function(x){ return x.id === sel.charId; })[0];
        if(c){ selectCharacter(c.id, false); centerOnToken(c); }
      }else if(sel && sel.creatureId){
        var cr2 = state.creatures.filter(function(x){ return x.id === sel.creatureId; })[0];
        if(cr2){
          if(typeof selectedTokenRef !== "undefined")
            selectedTokenRef = { kind:"creature", id:cr2.id };
          renderTokens(); centerOnToken(cr2);
        }
      }
      save(); renderInitiative();
    }
  });
  $("#sessionNotes").addEventListener("input", function(){
    state.sessionNotes = this.value.slice(0,6000);
    save();
  });

  /* --- scorciatoie: politica unica ---
     Lettere/numeri valgono fuori da campi editabili, dialoghi e
     anteprima giocatori; Spazio su pulsante/link/summary resta loro. */
  document.addEventListener("keydown", function(e){
    if(e.ctrlKey || e.metaKey || e.altKey) return;
    var tag = (e.target && e.target.tagName) || "";
    if(tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if(e.target && e.target.isContentEditable) return;
    if(!$("#modalBack").hidden) return;
    if(!$("#playerPreview").hidden) return;
    var diceHere = (typeof diceStageVisible === "function") &&
      diceStageVisible();
    if(e.key === " " && diceHere){
      if(tag === "BUTTON" || tag === "A" || tag === "SUMMARY") return;
      e.preventDefault(); rerollLast();
    }else if((e.key === "d" || e.key === "D") && diceHere){
      e.preventDefault(); doRoll("1d20", "d20");
    }else if(["0","1","2","3","4","5","6","7","8","9"].indexOf(e.key) >= 0){
      /* 1 Mappa · 2 Schede · 3 Mostri · 4 Dadi · 5 Iniziativa ·
         6 Sessione · 7 Magie · 8 Archivio · 9 Diario (come la barra
         dall'alto; 1-8 invariati rispetto alla 1.4.0) */
      setView(e.key === "0" ? "guida" : ["mappa","schede","mostri","dadi","iniziativa","sessione","incantesimi","archivio","diario"][+e.key-1]);
    }
  });

  /* --- archivio --- */
  $("#exportAllBtn").addEventListener("click", function(){
    exportJSON({ app:"braciere", kind:"tavolo", exportedAt:new Date().toISOString(), state:state },
      "braciere-tavolo.json");
    setArchStatus("Copia JSON esportata (vecchio formato): per il file campagna usa «Salva campagna».");
  });
  $("#exportMapBtn").addEventListener("click", exportMapPNG);
  $("#resetBtn").addEventListener("click", function(){
    confirmDialog("Ripristinare cripta e personaggi?",
      "Modifiche alle schede, mappa caricata, disegno, diario di campagna e cronologia su questo dispositivo andranno persi.",
      "Ripristina").then(function(ok){
        if(!ok) return;
        state = defaultState();
        state.selectedId = state.characters[0].id;
        if(typeof ensureCampaignShape === "function") ensureCampaignShape();
        if(typeof selectedTokenRef !== "undefined")
          selectedTokenRef = { kind:"char", id:state.selectedId };
        mapImg = null; resetEditorState();
        if(typeof setCampaignPath === "function") setCampaignPath(null);
        if(typeof autosaveAllowFile !== "undefined") autosaveAllowFile = false;
        if(typeof lastAutosaveContents !== "undefined") lastAutosaveContents = null;
        save(); refreshAll(); fitView();
        if(typeof noteCampaignSaved === "function") noteCampaignSaved(false);
        setArchStatus("Cripta e personaggi ripristinati.");
      });
  });

  var resizeRefreshTimer = null;
  window.addEventListener("resize", function(){
    if(isShown($("#mapPanel"))){
      if(!view.fitted || !view.userMoved) fitView();
      else { clampView(); scheduleDrawMap(); }
    }
    /* Cambio larghezza (mobile↔desktop, rotazione): la sezione che
       diventa visibile si aggiorna una volta, a resize finito. */
    clearTimeout(resizeRefreshTimer);
    resizeRefreshTimer = setTimeout(function(){
      if(isShown($("#mapPanel"))) renderTokens();
      refreshVisibleSection(currentTabName);
    }, 140);
  });
}

/* ================= avvio ================= */
/* Con #player / ?player=1 l'interfaccia DM non viene proprio inizializzata:
   restano disponibili solo le funzioni di disegno per la vista giocatori. */
if(!window.__BRACIERE_PLAYER_MODE__){
/* Finestra staccata: mostra subito il suo pannello (mai le Schede di
   default in una finestra Mostri/Dadi/…), prima di ogni render. */
if(window.__BRACIERE_PANEL_MODE__){
  document.body.setAttribute("data-view",
    ["invito","orologio"].indexOf(window.__BRACIERE_PANEL_MODE__) >= 0
      ? "sessione" : window.__BRACIERE_PANEL_MODE__);
  if(window.__BRACIERE_PANEL_MODE__ === "iniziativa")
    document.body.classList.add("initiative-focus");
  if(window.__BRACIERE_PANEL_MODE__ !== "mappa")
    setTab(["iniziativa","invito","orologio"].indexOf(
        window.__BRACIERE_PANEL_MODE__) >= 0
      ? "sessione" : window.__BRACIERE_PANEL_MODE__);
}
bindEvents();
applyDiceUi();
bindMapPointer();
loadMapImage(function(){
  refreshAll();
  requestAnimationFrame(fitView);
  if(state.history.length){
    var h = state.history[0];
    $("#lastRoll").hidden = false;
    $("#lastRollN").textContent = h.total;
    $("#lastRollL").textContent = h.name || h.label;
    $("#dieFace").textContent = h.total;
    $("#rollLabel").innerHTML = esc(h.name || h.label) + " — <b>" + h.total + "</b>";
    $("#rollDetail").textContent = h.formula + "  ·  " + h.detail;
    if(isShown($("#tab-dadi"))){
      if(h.dice && h.dice.length) Dice3D.showStatic(h.dice);
      else Dice3D.idle();
    }
  }
  if(!storageOK){
    setArchStatus("Il salvataggio su questo dispositivo non è disponibile: salva la campagna come file dall'Archivio per conservare il lavoro.", true);
  }
});
if(document.fonts && document.fonts.ready){
  document.fonts.ready.then(function(){
    mapBaseCache.key = ""; /* etichette stanza col font vero */
    drawMap();
  });
}
} /* fine avvio DM (saltato in modalità giocatori) */
