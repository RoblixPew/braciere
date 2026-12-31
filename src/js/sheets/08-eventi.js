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

