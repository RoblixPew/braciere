/* ---------- collegamenti UI delle nuove funzioni ---------- */
function bindExtensionEvents(){
  /* campagna */
  $("#campaignChip").addEventListener("click", function(){
    setView("archivio");
    setTimeout(function(){
      var el = $("#campaignNameInput");
      var card = el && el.closest ? el.closest(".arch-card") : null;
      if(!card) card = $("#tab-archivio");
      if(card && card.scrollIntoView) card.scrollIntoView({ block:"start" });
    }, 80);
  });
  $("#campaignNameInput").addEventListener("input", function(){
    state.campaignName = this.value.slice(0, 80);
    save(); updateCampaignUI();
  });
  $("#newCampaignBtn").addEventListener("click", newCampaign);
  $("#openCampaignBtn").addEventListener("click", openCampaign);
  $("#saveCampaignBtn").addEventListener("click", saveCampaignSmart);
  $("#saveCampaignAsBtn").addEventListener("click", saveCampaignFile);
  $("#campaignFile").addEventListener("change", function(){
    var file = this.files[0]; this.value = "";
    if(!file) return;
    file.text().then(function(text){
      var parsed;
      try{ parsed = parseCampaignText(text); }
      catch(e){ setArchStatus(e.message, true); return; }
      handleOpenedParsed(parsed, null, file.name);
    }).catch(function(){
      setArchStatus("Non riesco a leggere il file scelto.", true);
    });
  });

  /* strumenti mappa */
  $$("[data-map-tool]").forEach(function(b){
    b.addEventListener("click", function(){ setToolMode(b.getAttribute("data-map-tool")); });
  });
  $$("[data-template-kind]").forEach(function(b){
    b.addEventListener("click", function(){
      placeTemplate(b.getAttribute("data-template-kind"));
      setToolMode("sagoma");
    });
  });
  var roomListBtn = $("#roomListBtn");
  if(roomListBtn) roomListBtn.addEventListener("click", function(){
    var row = $("#roomRow");
    if(!row) return;
    row.hidden = !row.hidden;
    roomListBtn.setAttribute("aria-expanded", row.hidden ? "false" : "true");
    if(!row.hidden) renderRoomList();
  });
  var roomRowClose = $("#roomRowClose");
  if(roomRowClose) roomRowClose.addEventListener("click", function(){
    $("#roomRow").hidden = true;
    if(roomListBtn) roomListBtn.setAttribute("aria-expanded", "false");
  });
  var roomListEl = $("#roomList");
  if(roomListEl) roomListEl.addEventListener("click", function(e){
    var rev = e.target.closest && e.target.closest("[data-room-reveal]");
    var hid = e.target.closest && e.target.closest("[data-room-hide]");
    var btn = rev || hid;
    if(!btn) return;
    var room = knownRooms()[+btn.getAttribute(rev ? "data-room-reveal" : "data-room-hide")];
    if(room) applyRoomFog(rev ? "reveal" : "hide", {
      label: room.label, room: room,
      shape: { type:"rect", x:room.x, y:room.y, w:room.w, h:room.h }
    });
  });
  $("#fogCoverBtn").addEventListener("click", function(){
    var doCover = function(){
      state.fog = { mode:"fog", ops: [] };
      fogCache.key = "";
      save(); drawMap(); renderTokens();
    };
    if(state.fog.mode === "fog" && state.fog.ops.length){
      confirmDialog("Coprire tutta la mappa?",
        "Le zone già rivelate torneranno sotto la nebbia. Potrai rivelarle di nuovo con il pennello.",
        "Copri tutto").then(function(ok){ if(ok) doCover(); });
    }else doCover();
  });
  $("#fogRevealAllBtn").addEventListener("click", function(){
    if(state.fog.mode !== "fog"){
      showGlobalToast("Nessuna nebbia da rivelare: la mappa è già tutta visibile ai giocatori.");
      return;
    }
    confirmDialog("Rivelare tutta la mappa?",
      "La nebbia verrà tolta del tutto e i giocatori vedranno l'intera mappa.",
      "Rivela tutto").then(function(ok){
        if(!ok) return;
        state.fog = { mode:"none", ops: [] };
        fogCache.key = "";
        save(); drawMap(); renderTokens();
      });
  });
  $("#unitBtn").addEventListener("click", function(){
    state.unit = state.unit === "ft" ? "m" : "ft";
    this.textContent = state.unit === "ft" ? "Unità: piedi" : "Unità: metri";
    save(); drawMap(); updateRulerReadout(); refreshAll();
  });
  $("#playerPreviewBtn").addEventListener("click", openPlayerPreview);
  $("#playerWindowBtn").addEventListener("click", openPlayerWindow);
  $("#playerPreviewBtn2").addEventListener("click", openPlayerPreview);
  $("#playerWindowBtn2").addEventListener("click", openPlayerWindow);
  $("#libraryBtn").addEventListener("click", function(){
    setView("archivio");
    renderLibrary();
    setTimeout(function(){
      var lib = $("#libraryGrid");
      if(lib && lib.scrollIntoView) lib.scrollIntoView({ block:"start" });
    }, 80);
  });
  $("#mapViewport").addEventListener("dblclick", function(e){
    /* guardia 4.3: doppio clic nato in 3D non chiude il righello 2D */
    if(e && e.target && e.target.closest &&
       e.target.closest(".b3d-wrap,.b3d-bar,.b3d-panel," +
                        ".b3d-build,.b3d-help,.b3d-resize-handle"))
      return;
    if(toolMode === "righello" && ruler.points.length){
      ruler.done = true; ruler.preview = null;
      drawMap(); updateRulerReadout();
    }
  });

  /* spilli DM */
  $("#pinOkBtn").addEventListener("click", function(){
    if(!pinEdit) return;
    var text = $("#pinInput").value.trim().slice(0, 120);
    if(!text){
      showGlobalToast("Scrivi il testo dello spillo DM, oppure annulla.", true);
      $("#pinInput").focus();
      return;
    }
    if(pinEdit.id){
      var pin = state.dmPins.filter(function(p){ return p.id === pinEdit.id; })[0];
      if(pin) pin.text = text;
    }else{
      if(capReached(state.dmPins, CAPS.dmPins, "spilli DM")) return;
      state.dmPins.push({ id:uid(), x:pinEdit.x, y:pinEdit.y, text:text });
    }
    closePinRow(); save(); drawMap();
  });
  $("#pinCancelBtn").addEventListener("click", closePinRow);
  $("#pinDeleteBtn").addEventListener("click", function(){
    if(pinEdit && pinEdit.id){
      state.dmPins = state.dmPins.filter(function(p){ return p.id !== pinEdit.id; });
      save(); drawMap();
    }
    closePinRow();
  });
  $("#pinInput").addEventListener("keydown", function(e){
    if(e.key === "Enter"){ e.preventDefault(); $("#pinOkBtn").click(); }
    if(e.key === "Escape"){ e.preventDefault(); closePinRow(); }
  });

  /* sagome selezionate */
  function rotateTemplate(deg){
    var t = selectedTemplate(); if(!t) return;
    t.angle = ((t.angle || 0) + deg) % 360;
    save(); drawMap(); updateTemplateRow();
  }
  $("#templateRotL").addEventListener("click", function(){ rotateTemplate(-15); });
  $("#templateRotR").addEventListener("click", function(){ rotateTemplate(15); });
  $("#templateSize").addEventListener("input", function(){
    var t = selectedTemplate(); if(!t) return;
    if(this.value.trim() !== "")
      t.size = clamp(numOr(this.value, t.size), .5, 30);
    save(); drawMap(); updateTemplateRow();
  });
  $("#templateSize").addEventListener("change", function(){
    var t = selectedTemplate(); if(!t) return;
    t.size = clamp(numOr(this.value, t.size), .5, 30);
    this.value = t.size;
    save(); drawMap(); updateTemplateRow();
  });
  $("#templateDeleteBtn").addEventListener("click", function(){
    state.templates = state.templates.filter(function(t){ return t.id !== selectedTemplateId; });
    selectedTemplateId = null;
    save(); drawMap(); updateTemplateRow();
  });

  bindTokenQuickEvents();

  /* mostri */
  $("#monsterChips").addEventListener("click", function(e){
    var btn = e.target.closest("[data-monster]");
    if(!btn) return;
    state.selectedMonsterId = btn.getAttribute("data-monster");
    save(); renderMonsterEditor();
  });
  function onMonsterField(id, fn){
    $(id).addEventListener("input", function(){
      var m = selectedMonster(); if(!m) return;
      fn(m, this); save(); renderMonsterChips(); renderEncounter();
      $("#mXpLbl").value = crXp(m.cr).toLocaleString("it-IT") + " PE";
    });
    $(id).addEventListener("change", function(){
      var m = selectedMonster(); if(!m) return;
      fn(m, this);
      var values = { "#mName":m.name, "#mType":m.type, "#mCr":m.cr,
        "#mAc":m.ac, "#mHp":m.hpMax, "#mSpeed":m.speed, "#mTraits":m.traits };
      if(id in values) this.value = values[id];
      save(); renderMonsterEditor(); renderEncounter();
    });
  }
  onMonsterField("#mName", function(m, el){
    var v = el.value.slice(0, 60);
    if(v.trim()) m.name = v;
    else if(!m.name || !m.name.trim()) m.name = "Mostro";
  });
  onMonsterField("#mType", function(m, el){ m.type = el.value.slice(0, 60); });
  onMonsterField("#mCr", function(m, el){ m.cr = el.value.slice(0, 12); });
  onMonsterField("#mAc", function(m, el){ m.ac = clamp(intOr(el.value, m.ac), 0, 40); });
  onMonsterField("#mHp", function(m, el){ m.hpMax = clamp(intOr(el.value, m.hpMax), 1, 9999); });
  onMonsterField("#mSpeed", function(m, el){ m.speed = clamp(numOr(el.value, m.speed), 0, 60); });
  onMonsterField("#mTraits", function(m, el){ m.traits = el.value.slice(0, 6000); });
  onMonsterField("#mProf", function(m, el){
    m.profBonus = clamp(intOr(el.value, m.profBonus), 2, 9); });
  onMonsterField("#mColor", function(m, el){
    if(/^#[0-9a-f]{6}$/i.test(el.value)) m.color = el.value; });
  onMonsterField("#mSkills", function(m, el){ m.skills = el.value.slice(0, 600); });
  onMonsterField("#mSenses", function(m, el){ m.senses = el.value.slice(0, 300); });
  onMonsterField("#mLanguages", function(m, el){ m.languages = el.value.slice(0, 300); });
  onMonsterField("#mResistances", function(m, el){ m.resistances = el.value.slice(0, 600); });
  onMonsterField("#mImmunities", function(m, el){ m.immunities = el.value.slice(0, 600); });
  onMonsterField("#mVulnerabilities", function(m, el){ m.vulnerabilities = el.value.slice(0, 600); });
  document.addEventListener("input", function(e){
    var inp = e.target.closest ? e.target.closest("[data-mstat]") : null;
    if(inp){
      var m = selectedMonster(); if(!m) return;
      var mStatKey = inp.getAttribute("data-mstat");
      if(inp.value.trim() !== "")
        m.stats[mStatKey] = clamp(intOr(inp.value, m.stats[mStatKey]), 1, 30);
      save(); renderMonsterEditor();
      return;
    }
    var atkNote = e.target.closest ? e.target.closest("[data-atk-note]") : null;
    if(atkNote){
      var mNote = selectedMonster(); if(!mNote) return;
      var aNote = mNote.attacks[+atkNote.getAttribute("data-atk-note")];
      if(aNote){ aNote.note = atkNote.value.slice(0, 300); save(); }
      return;
    }
    var atkName = e.target.closest ? e.target.closest("[data-atk-name]") : null;
    var atkBonus = e.target.closest ? e.target.closest("[data-atk-bonus]") : null;
    var atkDamage = e.target.closest ? e.target.closest("[data-atk-damage]") : null;
    var mm = selectedMonster(); if(!mm) return;
    var atkIdx = atkName ? +atkName.getAttribute("data-atk-name")
      : atkBonus ? +atkBonus.getAttribute("data-atk-bonus")
      : atkDamage ? +atkDamage.getAttribute("data-atk-damage") : -1;
    var atkObj = mm.attacks[atkIdx];
    if(!atkObj) return;
    if(atkName) atkObj.name = atkName.value.slice(0, 50);
    else if(atkBonus) atkObj.bonus = clamp(intOr(atkBonus.value, atkObj.bonus), -20, 20);
    else if(atkDamage) atkObj.damage = atkDamage.value.slice(0, 30);
    else return;
    save();
  });
  document.addEventListener("click", function(e){
    var m = selectedMonster(); if(!m) return;
    var el;
    if((el = e.target.closest("[data-mroll-stat]"))){
      var k = el.getAttribute("data-mroll-stat");
      var sName = STATS.filter(function(s){ return s.k === k; })[0].name;
      doRoll("1d20" + (statMod(m.stats[k]) ? fmtMod(statMod(m.stats[k])) : ""),
             m.name + " — prova di " + sName,
             { name: m.name + " — prova di " + sName });
    }else if((el = e.target.closest("[data-mroll-save]"))){
      var k2 = el.getAttribute("data-mroll-save");
      var sName2 = STATS.filter(function(s){ return s.k === k2; })[0].name;
      doRoll("1d20" + (monsterSaveTotal(m, k2) ? fmtMod(monsterSaveTotal(m, k2)) : ""),
             m.name + " — tiro salvezza su " + sName2,
             { name: m.name + " — salvezza su " + sName2 });
    }else if((el = e.target.closest("[data-msave-prof]"))){
      var k3 = el.getAttribute("data-msave-prof");
      m.saveProf[k3] = !m.saveProf[k3];
      save(); renderMonsterEditor();
    }else if((el = e.target.closest("[data-atk-hit]"))){
      var a = m.attacks[+el.getAttribute("data-atk-hit")];
      if(!a) return;
      doRoll("1d20" + (a.bonus ? fmtMod(a.bonus) : ""),
             m.name + " — colpire con " + (a.name || "attacco"),
             { name: "Attacco di " + m.name + (a.name ? " (" + a.name + ")" : "") });
    }else if((el = e.target.closest("[data-atk-dmg]"))){
      var a2 = m.attacks[+el.getAttribute("data-atk-dmg")];
      if(!a2) return;
      if(!parseFormula(a2.damage)){
        confirmDialog("Formula danni non valida",
          "«" + a2.damage + "» non è una formula valida. Usa ad esempio 1d8+3 oppure 2d6+1d4.",
          "Correggo");
        return;
      }
      doRoll(a2.damage, m.name + " — danni " + (a2.name || ""),
             { name: "Danni di " + m.name + (a2.name ? " (" + a2.name + ")" : "") });
    }else if((el = e.target.closest("[data-atk-remove]"))){
      var atkIdxRemove = +el.getAttribute("data-atk-remove");
      var atkRemove = m.attacks[atkIdxRemove];
      if(!atkRemove) return;
      confirmDialog("Eliminare l'attacco «" + atkRemove.name + "»?",
        "L'attacco verrà tolto dalla scheda di " + m.name + ".",
        "Elimina attacco").then(function(ok){
          if(!ok) return;
          m.attacks.splice(atkIdxRemove, 1);
          save(); renderMonsterAttacks(m);
          showGlobalToast("Attacco «" + atkRemove.name + "» eliminato.");
        });
    }
  });
  $("#addAttackBtn").addEventListener("click", function(){
    var m = selectedMonster(); if(!m) return;
    if(capReached(m.attacks, CAPS.attacks, "attacchi per mostro")) return;
    m.attacks.push({ name:"Nuovo attacco", bonus:3, damage:"1d6+1" });
    save(); renderMonsterAttacks(m);
  });
  $("#newMonsterBtn").addEventListener("click", function(){
    if(capReached(state.monsters, CAPS.monsters, "schede mostro")) return;
    var m = sanitizeMonster({
      name:"Nuovo mostro", type:"", cr:"1", ac:12, hpMax:15, speed:9,
      color:PALETTE[state.monsters.length % PALETTE.length],
      stats:{FOR:12,DES:12,COS:12,INT:8,SAG:10,CAR:8},
      attacks:[{ name:"Artigli", bonus:4, damage:"1d6+2" }], traits:""
    }, state.monsters.length);
    state.monsters.push(m);
    state.selectedMonsterId = m.id;
    save(); renderMonsterEditor(); renderEncounter();
    $("#mName").focus(); $("#mName").select();
  });
  $("#dupMonsterBtn").addEventListener("click", function(){
    var m = selectedMonster(); if(!m) return;
    if(capReached(state.monsters, CAPS.monsters, "schede mostro")) return;
    var copy = deepClone(m);
    copy.id = uid();
    copy.name = (copy.name + " (copia)").slice(0, 60);
    state.monsters.push(sanitizeMonster(copy, state.monsters.length));
    state.selectedMonsterId = copy.id;
    save(); renderMonsterEditor(); renderEncounter();
  });
  $("#deleteMonsterBtn").addEventListener("click", function(){
    var m = selectedMonster(); if(!m) return;
    confirmDialog("Eliminare la scheda di " + m.name + "?",
      "La scheda mostro verrà rimossa. Le pedine già in mappa restano finché non le togli.",
      "Elimina scheda").then(function(ok){
        if(!ok) return;
        var removedMon = JSON.parse(JSON.stringify(m));
        var removedMonIdx = state.monsters.indexOf(m);
        state.monsters = state.monsters.filter(function(x){ return x.id !== m.id; });
        if(window.__braciereUndo) window.__braciereUndo(
          "Scheda di " + removedMon.name + " eliminata.", function(){
            state.monsters.splice(Math.min(removedMonIdx, state.monsters.length), 0, removedMon);
            state.selectedMonsterId = removedMon.id;
            save(); renderMonsterEditor(); renderEncounter();
            showGlobalToast("Scheda di " + removedMon.name + " ripristinata.");
          });
        delete state.encounter.qty[m.id];
        state.selectedMonsterId = state.monsters.length ? state.monsters[0].id : null;
        save(); renderMonsterEditor(); renderEncounter();
      });
  });
  document.addEventListener("change", function(e){
    var m = selectedMonster(); if(!m) return;
    var statInp = e.target.closest ? e.target.closest("[data-mstat]") : null;
    if(statInp){
      var k = statInp.getAttribute("data-mstat");
      m.stats[k] = clamp(intOr(statInp.value, m.stats[k]), 1, 30);
      statInp.value = m.stats[k];
      save(); renderMonsterEditor();
      return;
    }
    var bonusInp = e.target.closest ? e.target.closest("[data-atk-bonus]") : null;
    if(bonusInp){
      var a = m.attacks[+bonusInp.getAttribute("data-atk-bonus")];
      if(a){
        a.bonus = clamp(intOr(bonusInp.value, a.bonus), -20, 20);
        bonusInp.value = a.bonus;
        save();
      }
    }
  });
  $("#spawnMonsterBtn").addEventListener("click", function(){
    var m = selectedMonster(); if(!m) return;
    var qty = clamp(intOr($("#monsterQty").value, 1), 1, 30);
    $("#monsterQty").value = qty;
    var spawned = spawnMonsters(m, qty);
    if(!spawned.length) return;
    if(window.innerWidth < 1024) setView("mappa");
    rollGroupInitiative(null, spawned.map(function(c){
      return { kind:"creature", obj:c, mod:c.initMod || 0 };
    }), "Iniziativa di " + m.name);
    setMonsterStatus(spawned.length + (spawned.length === 1 ? " pedina nascosta" : " pedine nascoste") +
      " di " + m.name + " in mappa (i giocatori non le vedono finché non le mostri), iniziativa tirata.");
  });

  /* incontro */
  $("#encRows").addEventListener("input", function(e){
    var inp = e.target.closest("[data-enc-qty]");
    if(!inp) return;
    state.encounter.qty[inp.getAttribute("data-enc-qty")] =
      clamp(intOr(inp.value, 0), 0, 30);
    save(); renderEncounter();
  });
  $("#partyCount").addEventListener("input", function(){
    if(this.value.trim() !== "")
      state.encounter.partyCount = clamp(intOr(this.value, state.encounter.partyCount), 1, 12);
    save(); renderEncounter();
  });
  $("#partyCount").addEventListener("change", function(){
    state.encounter.partyCount = clamp(intOr(this.value, state.encounter.partyCount), 1, 12);
    this.value = state.encounter.partyCount;
    save(); renderEncounter();
  });
  $("#partyLevel").addEventListener("input", function(){
    if(this.value.trim() !== "")
      state.encounter.partyLevel = clamp(intOr(this.value, state.encounter.partyLevel), 1, 20);
    save(); renderEncounter();
  });
  $("#partyLevel").addEventListener("change", function(){
    state.encounter.partyLevel = clamp(intOr(this.value, state.encounter.partyLevel), 1, 20);
    this.value = state.encounter.partyLevel;
    save(); renderEncounter();
  });
  $("#encRows").addEventListener("change", function(e){
    var inp = e.target.closest("[data-enc-qty]");
    if(!inp) return;
    var q = clamp(intOr(inp.value, 0), 0, 30);
    state.encounter.qty[inp.getAttribute("data-enc-qty")] = q;
    inp.value = q;
    save(); renderEncounter();
  });
  $("#startEncounterBtn").addEventListener("click", startEncounter);
  $("#clearEncounterBtn").addEventListener("click", function(){
    state.encounter.qty = {};
    save(); renderEncounter();
  });

  /* libreria mappe */
  $("#saveMapAsBtn").addEventListener("click", function(){
    if(capReached(state.maps, CAPS.maps, "mappe in libreria")) return;
    syncLibraryEntry();
    var entry = deepClone(currentMapEntry());
    entry.id = uid();
    entry.name = (entry.name + " (copia)").slice(0, 80);
    entry.map.name = entry.name;
    state.maps.push(entry);
    loadMapEntry(entry);
    save(); renderLibrary();
    setArchStatus("Mappa salvata in libreria come «" + entry.name + "»: rinominala qui sotto.");
  });
  $("#libraryGrid").addEventListener("click", function(e){
    var openBtn = e.target.closest("[data-map-open]");
    var delBtn = e.target.closest("[data-map-delete]");
    if(openBtn){
      var entry = state.maps.filter(function(m){
        return m.id === openBtn.getAttribute("data-map-open");
      })[0];
      if(entry && entry.id !== state.currentMapId){
        syncLibraryEntry();
        loadMapEntry(entry);
        save(); renderLibrary();
        setArchStatus("Mappa «" + entry.name + "» aperta.");
      }
    }else if(delBtn){
      var target = state.maps.filter(function(m){
        return m.id === delBtn.getAttribute("data-map-delete");
      })[0];
      if(!target) return;
      if(state.maps.length <= 1){
        setArchStatus("Serve almeno una mappa in libreria.", true);
        return;
      }
      confirmDialog("Eliminare la mappa «" + target.name + "»?",
        "La mappa e il suo disegno verranno rimossi dalla campagna.",
        "Elimina mappa").then(function(ok){
          if(!ok) return;
          var wasActive = target.id === state.currentMapId;
          state.maps = state.maps.filter(function(m){ return m.id !== target.id; });
          if(wasActive) loadMapEntry(state.maps[0]);
          save(); renderLibrary();
        });
    }
  });
  $("#libraryGrid").addEventListener("change", function(e){
    var inp = e.target.closest("[data-map-rename]");
    if(!inp) return;
    var entry = state.maps.filter(function(m){
      return m.id === inp.getAttribute("data-map-rename");
    })[0];
    if(!entry) return;
    entry.name = inp.value.trim().slice(0, 80) || entry.name;
    entry.map.name = entry.name;
    if(entry.id === state.currentMapId){
      state.map.name = entry.name;
      $("#mapName").textContent = entry.name;
    }
    save(); renderLibrary();
  });

  /* scorciatoie nuove */
  document.addEventListener("keydown", function(e){
    var tag = (e.target && e.target.tagName) || "";
    var editable = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" ||
      (e.target && e.target.isContentEditable);
    if((e.ctrlKey || e.metaKey) && !e.altKey){
      var key = e.key.toLowerCase();
      if(key !== "s" && key !== "o") return;
      /* mai sopra modale, anteprima giocatori o campo editabile */
      if(editable || !$("#modalBack").hidden || !$("#playerPreview").hidden) return;
      e.preventDefault();
      if(key === "s") saveCampaignSmart();
      else openCampaign();
      return;
    }
    if(e.altKey) return;
    if(editable) return;
    if(!$("#modalBack").hidden) return;
    if(!$("#playerPreview").hidden && e.key !== "Escape" &&
       e.key.toLowerCase() !== "p") return;
    if(e.key === "Escape"){
      if(previewScreen && !$("#playerPreview").hidden){ closePlayerPreview(); return; }
      if(ruler.points.length){
        ruler = { points: [], preview: null, done: false };
        drawMap(); updateRulerReadout(); return;
      }
      if(toolMode !== "muovi" && !editor.on){ setToolMode("muovi"); return; }
      if(selectedTemplateId){ selectedTemplateId = null; drawMap(); updateTemplateRow(); }
      return;
    }
    if(editor.on) return;
    var k = e.key.toLowerCase();
    if(k === "p"){
      if(previewScreen && !$("#playerPreview").hidden) closePlayerPreview();
      else openPlayerPreview();
    }
    else if(k === "r") setToolMode("righello");
    else if(k === "n") setToolMode("nebbia-rivela");
    else if(k === "v") setToolMode("muovi");
    else if(k === "g") setToolMode("sagoma");
    else if(e.key === "," || e.key === "."){
      var t = selectedTemplate();
      if(t){
        t.angle = ((t.angle || 0) + (e.key === "," ? -15 : 15)) % 360;
        save(); drawMap(); updateTemplateRow();
      }
    }
  });
  window.addEventListener("resize", function(){
    if(previewScreen && !$("#playerPreview").hidden){
      if(!previewScreen.view.userMoved) previewScreen.view.fitted = false;
      drawPlayerMap(previewScreen);
    }
  });
}

/* ---------- avvio estensioni ---------- */
(function initExtensions(){
  if(joinCodeFromUrl() !== null){
    initJoinMode();
    return;
  }
  if(isPlayerMode()){
    initPlayerMode();
    return;
  }
  try{ ensureCampaignShape(); }
  catch(e){
    if(typeof showGlobalToast === "function")
      showGlobalToast("Libreria mappe non inizializzata correttamente: salva la campagna come file dall'Archivio.", true);
  }
  /* Snapshot giocatori pubblicato subito e publisher avviato prima di
     qualsiasi render: se un pannello dovesse fallire in una webview
     nativa, la sincronizzazione con la finestra giocatori resta viva. */
  publishPlayerSnapshot(true);
  startPlayerSyncPublisher();
  window.addEventListener("hashchange", function(){
    if(joinCodeFromUrl() !== null) initJoinMode();
    else if(isPlayerMode()) initPlayerMode();
  });
  selectedTokenRef = { kind:"char", id:state.selectedId };
  lastSavedJSON = JSON.stringify(state);
  campaignDirty = false;
  if(isShown($("#tab-mostri"))) buildMonsterRows();
  bindTokenQuickEvents();
  bindExtensionEvents();
  initDmSessionUI();
  bindTauriOpenEvent();
  $("#unitBtn").textContent = state.unit === "ft" ? "Unità: piedi" : "Unità: metri";
  var toolsWrap = $("#mapToolsWrap");
  if(toolsWrap) toolsWrap.open = false; /* chiusi: la mappa resta protagonista */
  setToolMode("muovi");
  updateCampaignUI();
  refreshRecents();
  renderMonsterEditor();
  renderEncounter();
  renderLibrary();
  renderTokenQuick();
  updateTemplateRow();
  markAutosaveBaseline();
})();
