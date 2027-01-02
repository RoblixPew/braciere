
"use strict";
/* ================= 2.1.0: creazione guidata e salita di livello ====
   Creazione: classe/specie SRD 5.2.1, caratteristiche (array
   standard assegnato per classe o 4d6 scarta il più basso),
   equipaggiamento iniziale in inventario + monete. Salita:
   proposta PV/slot/competenza da confermare, niente automatismi
   silenziosi; le magie nuove si aggiungono dalla sezione Magie. */
(function(){
  if(window.__BRACIERE_PLAYER_MODE__) return;
  var $ = function(sel){ return document.querySelector(sel); };
  var CLASS_DATA = {
    barbaro:{hit:12,saves:["FOR","COS"],primary:["FOR","COS","DES","SAG","CAR","INT"],
      gear:["Ascia bipenne","Due asce da lancio","Zaino da esploratore","Giavellotti ×4"],gold:15,
      attack:{name:"Ascia bipenne",damage:"1d12"}},
    bardo:{hit:8,saves:["DES","CAR"],primary:["CAR","DES","COS","SAG","INT","FOR"],
      gear:["Stocco","Liuto","Armatura di cuoio","Pugnale"],gold:15,
      attack:{name:"Stocco",damage:"1d8"}},
    chierico:{hit:8,saves:["SAG","CAR"],primary:["SAG","COS","FOR","CAR","DES","INT"],
      gear:["Mazza","Scudo","Cotta di maglia","Simbolo sacro"],gold:15,
      attack:{name:"Mazza",damage:"1d6"}},
    druido:{hit:8,saves:["INT","SAG"],primary:["SAG","COS","DES","INT","CAR","FOR"],
      gear:["Scimitarra","Armatura di cuoio","Focus druidico","Zaino da esploratore"],gold:15,
      attack:{name:"Scimitarra",damage:"1d6"}},
    guerriero:{hit:10,saves:["FOR","COS"],primary:["FOR","COS","DES","SAG","CAR","INT"],
      gear:["Spada lunga","Scudo","Cotta di maglia","Balestra leggera"],gold:15,
      attack:{name:"Spada lunga",damage:"1d8"}},
    ladro:{hit:8,saves:["DES","INT"],primary:["DES","INT","COS","CAR","SAG","FOR"],
      gear:["Stocco","Arco corto","Armatura di cuoio","Arnesi da scasso"],gold:15,
      attack:{name:"Stocco",damage:"1d8"}},
    mago:{hit:6,saves:["INT","SAG"],primary:["INT","COS","DES","SAG","CAR","FOR"],
      gear:["Bastone","Libro degli incantesimi","Focus arcano","Zaino da studioso"],gold:15,
      attack:{name:"Bastone",damage:"1d6"}},
    monaco:{hit:8,saves:["FOR","DES"],primary:["DES","SAG","COS","FOR","CAR","INT"],
      gear:["Spada corta","Dardi ×10","Zaino da esploratore"],gold:15,
      attack:{name:"Colpo senz'armi",damage:"1d6"}},
    paladino:{hit:10,saves:["SAG","CAR"],primary:["FOR","CAR","COS","SAG","DES","INT"],
      gear:["Spada lunga","Scudo","Cotta di maglia","Simbolo sacro"],gold:15,
      attack:{name:"Spada lunga",damage:"1d8"}},
    ranger:{hit:10,saves:["FOR","DES"],primary:["DES","SAG","COS","FOR","CAR","INT"],
      gear:["Arco lungo","Due spade corte","Armatura di cuoio borchiato","Zaino da esploratore"],gold:15,
      attack:{name:"Arco lungo",damage:"1d8"}},
    stregone:{hit:6,saves:["COS","CAR"],primary:["CAR","COS","DES","SAG","INT","FOR"],
      gear:["Balestra leggera","Focus arcano","Zaino da esploratore","Pugnale"],gold:15,
      attack:{name:"Pugnale",damage:"1d4"}},
    warlock:{hit:8,saves:["SAG","CAR"],primary:["CAR","COS","DES","SAG","INT","FOR"],
      gear:["Balestra leggera","Focus arcano","Armatura di cuoio","Pugnale"],gold:15,
      attack:{name:"Pugnale",damage:"1d4"}}
  };
  var SPECIES_SPEED = { aasimar:9, dragonide:9, elfo:9, gnomo:7.5,
    goliath:10.5, halfling:7.5, nano:7.5, orco:9, tiefling:9, umano:9 };
  var STANDARD = [15,14,13,12,10,8];

  function roll4d6kh3(){
    var dice = [0,0,0,0].map(function(){
      return 1 + Math.floor(Math.random() * 6);
    }).sort(function(a,b){ return b - a; });
    return dice[0] + dice[1] + dice[2];
  }
  function buildForm(){
    var pane = $("#charPane");
    if(!pane || $("#guidedCreateCard")) return;
    var card = document.createElement("div");
    card.className = "section-card";
    card.id = "guidedCreateCard";
    card.hidden = true;
    card.setAttribute("aria-label", "Creazione personaggio guidata");
    card.innerHTML =
      '<h3 class="section-title" style="margin-top:0">Creazione guidata ' +
      '<span class="hint">classe e specie SRD 5.2.1, caratteristiche, equipaggiamento</span></h3>' +
      '<div class="id-grid2">' +
      '<div class="field"><label for="gcName">Nome</label>' +
      '<input id="gcName" type="text" maxlength="60" autocomplete="off" placeholder="Es. Lyra Ventolesto"></div>' +
      '<div class="field"><label for="gcLevel">Livello</label>' +
      '<input id="gcLevel" type="number" min="1" max="20" step="1" value="1"></div>' +
      '<div class="field"><label for="gcClass">Classe</label><select id="gcClass"></select></div>' +
      '<div class="field"><label for="gcSpecies">Specie</label><select id="gcSpecies"></select></div>' +
      '<div class="field"><label for="gcBackground">Background</label><select id="gcBackground"></select></div>' +
      '<div class="field"><label for="gcMethod">Caratteristiche</label>' +
      '<select id="gcMethod"><option value="standard">Array standard (15,14,13,12,10,8)</option>' +
      '<option value="roll">Tira 4d6 scarta il più basso</option></select></div>' +
      "</div>" +
      '<p class="dice-hint" id="gcPreview"></p>' +
      '<div class="attack-actions">' +
      '<button type="button" class="btn primary" id="gcCreateBtn">Crea personaggio</button>' +
      '<button type="button" class="btn" id="gcCancelBtn">Annulla</button>' +
      "</div>";
    pane.insertBefore(card, pane.children[1] || null);
    /* riusa le liste SRD della scheda identità */
    [["#fClassSel","#gcClass"],["#fSpeciesSel","#gcSpecies"],
     ["#fBackgroundSel","#gcBackground"]].forEach(function(pair){
      var src = $(pair[0]), dst = $(pair[1]);
      if(!src || !dst) return;
      Array.prototype.forEach.call(src.options, function(o){
        if(!o.value) return;
        var opt = document.createElement("option");
        opt.value = o.value; opt.textContent = o.textContent;
        dst.appendChild(opt);
      });
    });
    var preview = function(){
      var cl = CLASS_DATA[$("#gcClass").value];
      var lv = Math.max(1, Math.min(20, +$("#gcLevel").value || 1));
      var el = $("#gcPreview");
      if(!cl || !el) return;
      el.textContent = "Dado vita d" + cl.hit + " · TS competenti " +
        cl.saves.join("/") + " · equipaggiamento: " + cl.gear.join(", ") +
        " · " + cl.gold + " mo. Livello " + lv +
        ": PV calcolati con media del dado vita + COS. " +
        "Tutto modificabile dopo, in scheda.";
    };
    ["#gcClass","#gcSpecies","#gcLevel","#gcMethod"].forEach(function(sel){
      $(sel).addEventListener("change", preview);
    });
    preview();
    $("#gcCancelBtn").addEventListener("click", function(){
      card.hidden = true;
    });
    $("#gcCreateBtn").addEventListener("click", function(){
      var name = $("#gcName").value.trim();
      if(!name){ $("#gcName").focus(); return; }
      if(state.characters.length >= 24){
        showGlobalToast("Al massimo 24 personaggi.", true); return;
      }
      var classId = $("#gcClass").value;
      var speciesId = $("#gcSpecies").value;
      var cl = CLASS_DATA[classId];
      if(!cl) return;
      var level = Math.max(1, Math.min(20, +$("#gcLevel").value || 1));
      var scores = $("#gcMethod").value === "roll"
        ? [0,0,0,0,0,0].map(roll4d6kh3).sort(function(a,b){ return b-a; })
        : STANDARD.slice();
      var stats = {};
      cl.primary.forEach(function(k, i){ stats[k] = scores[i]; });
      var conMod = statMod(stats.COS);
      var hpMax = Math.max(1, cl.hit + conMod +
        (level - 1) * Math.max(1, Math.floor(cl.hit / 2) + 1 + conMod));
      var className = $("#gcClass").selectedOptions[0].textContent;
      var speciesName = $("#gcSpecies").selectedOptions[0].textContent;
      var primaryMod = statMod(stats[cl.primary[0]]);
      var c = sanitizeCharacter({
        id: uid(), name: name.slice(0, 60),
        cls: className + " " + speciesName.toLowerCase(),
        classId: classId, speciesId: speciesId,
        background: $("#gcBackground").value,
        level: level, hp: hpMax, hpMax: hpMax, xp: 0,
        ac: 10 + statMod(stats.DES),
        speed: SPECIES_SPEED[speciesId] || 9,
        stats: stats,
        saveProf: {
          FOR: cl.saves.indexOf("FOR") >= 0,
          DES: cl.saves.indexOf("DES") >= 0,
          COS: cl.saves.indexOf("COS") >= 0,
          INT: cl.saves.indexOf("INT") >= 0,
          SAG: cl.saves.indexOf("SAG") >= 0,
          CAR: cl.saves.indexOf("CAR") >= 0
        },
        skillProf: {},
        attack: { name: cl.attack.name,
                  bonus: profBonus(level) + primaryMod,
                  damage: cl.attack.damage },
        gold: cl.gold,
        inventory: cl.gear.map(function(g){
          return { name: g, qty: 1, note: "Equipaggiamento iniziale" };
        }),
        notes: "Creato con la creazione guidata (" + className + " " +
          speciesName + ", livello " + level + ").",
        conditions: [], visible: true,
        token: { x: 800, y: 560 }
      }, state.characters.length);
      state.characters.push(c);
      state.selectedId = c.id;
      card.hidden = true;
      save();
      if(typeof renderSheet === "function") renderSheet();
      if(typeof renderTokens === "function") renderTokens();
      showGlobalToast("«" + c.name + "» creato: " + c.cls +
        " livello " + level + ", " + hpMax + " PV. " +
        "Rifinisci abilità, magie e note in scheda.");
    });
  }
  function bindButtons(){
    var head = $(".char-head");
    if(head && !$("#guidedCreateBtn")){
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn small";
      btn.id = "guidedCreateBtn";
      btn.textContent = "Creazione guidata";
      head.appendChild(btn);
      btn.addEventListener("click", function(){
        buildForm();
        var card = $("#guidedCreateCard");
        if(card){
          card.hidden = !card.hidden;
          if(!card.hidden){
            card.scrollIntoView({ behavior: "smooth", block: "start" });
            var n = $("#gcName"); if(n) n.focus();
          }
        }
      });
    }
    var foot = $(".sheet-foot");
    if(foot && !$("#levelUpBtn")){
      var up = document.createElement("button");
      up.type = "button";
      up.className = "btn small primary";
      up.id = "levelUpBtn";
      up.textContent = "Salita di livello";
      foot.insertBefore(up, foot.firstChild);
      up.addEventListener("click", levelUp);
    }
  }
  function levelUp(){
    var c = (typeof selected === "function") ? selected() : null;
    if(!c) return;
    if(c.level >= 20){
      showGlobalToast(c.name + " è già al livello 20.", true);
      return;
    }
    var cl = CLASS_DATA[c.classId];
    var hit = cl ? cl.hit : 8;
    var conMod = statMod(c.stats.COS);
    var hpGain = Math.max(1, Math.floor(hit / 2) + 1 + conMod);
    var newLevel = c.level + 1;
    var profBefore = profBonus(c.level), profAfter = profBonus(newLevel);
    var text = c.name + " sale al livello " + newLevel + ".\n" +
      "• PV massimi +" + hpGain + " (media d" + hit + " + COS " +
      (conMod >= 0 ? "+" : "") + conMod + "), PV attuali +" + hpGain + ".\n" +
      (profAfter > profBefore
        ? "• Bonus di competenza +" + profBefore + " → +" + profAfter + ".\n"
        : "") +
      "• Slot incantesimo: proposta dalla classe applicata solo se confermi.\n" +
      "• Magie nuove e talenti: aggiungili tu dalla sezione Magie/scheda, " +
      "così scegli consapevolmente.";
    var apply = function(){
      c.level = newLevel;
      c.hpMax += hpGain;
      c.hp = Math.min(c.hpMax, c.hp + hpGain);
      var suggest = $("#spellSlotsSuggestBtn");
      save();
      if(typeof renderSheet === "function") renderSheet();
      if(suggest && cl && ["bardo","chierico","druido","mago","paladino",
          "ranger","stregone","warlock"].indexOf(c.classId) >= 0){
        /* nuovi massimi dalla classe, ma gli usati restano usati:
           salire di livello non è un riposo lungo */
        var usedBefore = (c.spellSlots || []).map(function(s){ return s.used || 0; });
        suggest.click();
        (c.spellSlots || []).forEach(function(s, i){
          s.used = Math.min(s.max, usedBefore[i] || 0); });
        save();
        if(typeof renderSheet === "function") renderSheet();
      }
      showGlobalToast(c.name + " è salito al livello " + newLevel +
        " (+" + hpGain + " PV). Controlla magie e talenti in scheda.");
      var search = $("#charSpellSearch");
      if(search) search.scrollIntoView({ behavior: "smooth", block: "center" });
    };
    if(typeof confirmDialog === "function")
      confirmDialog("Salita di livello assistita", text,
        "Conferma salita").then(function(ok){ if(ok) apply(); });
    else apply();
  }

  /* ================= 4.3: personaggio casuale e party =================
     Generatori puri Scene43 (lucchetti per campo, anteprima, rigenera
     con seme successivo). Il segreto resta fuori dalla scheda finché
     il DM non sceglie di annotarlo nelle note. */
  var randomState = { seed: "eroe-1", current: null, party: null };
  var LOCK_FIELDS = [
    ["name", "Nome"], ["speciesId", "Specie"], ["classId", "Classe"],
    ["background", "Background"], ["stats", "Caratteristiche"],
    ["equipment", "Equipaggiamento"], ["appearance", "Aspetto"],
    ["trait", "Tratto"], ["secret", "Segreto (solo DM)"]
  ];
  function escHtml(s){
    return String(s == null ? "" : s).replace(/[&<>"]/g, function(c){
      return { "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;" }[c];
    });
  }
  function locksFromUi(){
    var locks = {};
    var cur = randomState.current;
    if(!cur) return locks;
    LOCK_FIELDS.forEach(function(pair){
      var box = $("#rndLock-" + pair[0]);
      if(!box || !box.checked) return;
      var k = pair[0], c = cur.character;
      if(k === "name") locks.name = c.name;
      else if(k === "speciesId") locks.speciesId = c.speciesId;
      else if(k === "classId") locks.classId = c.classId;
      else if(k === "background") locks.background = c.background;
      else if(k === "stats") locks.stats = Object.assign({}, c.stats);
      else if(k === "equipment")
        locks.equipment = c.inventory.map(function(i){ return i.name; });
      else locks[k] = cur.extras[k];
    });
    return locks;
  }
  function renderRandomPreview(){
    var el = $("#rndPreview");
    if(!el || !randomState.current) return;
    var m = randomState.current, c = m.character;
    var stats = ["FOR","DES","COS","INT","SAG","CAR"].map(function(k){
      return k + " " + c.stats[k];
    }).join(" · ");
    var values = {
      name: c.name,
      speciesId: c.speciesId, classId: c.classId,
      background: c.background, stats: stats,
      equipment: c.inventory.map(function(i){ return i.name; }).join(", "),
      appearance: m.extras.appearance, trait: m.extras.trait,
      secret: m.extras.secret
    };
    el.innerHTML = LOCK_FIELDS.map(function(pair){
      var k = pair[0];
      var box = $("#rndLock-" + k);
      var checked = box && box.checked ? " checked" : "";
      return '<label class="rnd-row"><input type="checkbox" id="rndLock-' + k + '"' +
        checked + '> <span class="rnd-lock" title="Lucchetto: rigenerando, questo campo resta">🔒</span> ' +
        "<b>" + pair[1] + ":</b> " + escHtml(values[k]) + "</label>";
    }).join("") +
    '<p class="dice-hint">Livello ' + c.level + " · " + c.hpMax +
    " PV · CA " + c.ac + " · ruolo party: " + escHtml(m.extras.role) +
    " · seme «" + escHtml(m.seed) + "». Spunta il lucchetto per tenere " +
    "un campo e rigenera il resto.</p>";
  }
  function rollRandomHero(reroll){
    if(typeof Scene43 === "undefined"){
      showGlobalToast("Generatore 4.3 non caricato.", true); return;
    }
    var locks = reroll ? locksFromUi() : {};
    if(reroll) randomState.seed = Scene43.rerollSeed(randomState.seed);
    var level = Math.max(1, Math.min(20, +($("#rndLevel") || {}).value || 1));
    randomState.current = Scene43.randomCharacter(
      { seed: randomState.seed, level: level, locks: locks });
    renderRandomPreview();
  }
  function createFromGenerated(member, includeSecret){
    var raw = JSON.parse(JSON.stringify(member.character));
    raw.id = uid();
    if(includeSecret)
      raw.notes = (raw.notes ? raw.notes + "\n" : "") +
        "Segreto (DM): " + member.extras.secret + ".";
    var c = sanitizeCharacter(raw, state.characters.length);
    state.characters.push(c);
    return c;
  }
  function buildRandomCard(){
    var pane = $("#charPane");
    if(!pane || $("#randomHeroCard")) return;
    var card = document.createElement("div");
    card.className = "section-card";
    card.id = "randomHeroCard";
    card.hidden = true;
    card.setAttribute("aria-label", "Personaggio casuale e party");
    card.innerHTML =
      '<h3 class="section-title" style="margin-top:0">Personaggio casuale ' +
      '<span class="hint">lucchetti per campo, anteprima e rigenera</span></h3>' +
      '<div class="field"><label for="rndLevel">Livello</label>' +
      '<input id="rndLevel" type="number" min="1" max="20" step="1" value="1"></div>' +
      '<div id="rndPreview" class="rnd-preview"></div>' +
      '<label class="rnd-row"><input type="checkbox" id="rndSecretNotes"> ' +
      'Annota il segreto nelle note della scheda (visibile a chi la apre)</label>' +
      '<div class="attack-actions">' +
      '<button type="button" class="btn" id="rndRerollBtn">🎲 Rigenera</button>' +
      '<button type="button" class="btn primary" id="rndCreateBtn">Crea personaggio</button>' +
      '<button type="button" class="btn" id="rndCancelBtn">Annulla</button></div>' +
      '<h4 class="section-title">Party bilanciato</h4>' +
      '<div class="field"><label for="rndPartySize">Quanti eroi</label>' +
      '<select id="rndPartySize"><option>3</option><option selected>4</option>' +
      '<option>5</option><option>6</option></select></div>' +
      '<div id="rndPartyPreview" class="rnd-preview"></div>' +
      '<div class="attack-actions">' +
      '<button type="button" class="btn" id="rndPartyRollBtn">🎲 Genera party</button>' +
      '<button type="button" class="btn primary" id="rndPartyCreateBtn" disabled>Crea tutto il party</button></div>';
    pane.insertBefore(card, pane.children[1] || null);
    $("#rndRerollBtn").addEventListener("click", function(){ rollRandomHero(true); });
    $("#rndLevel").addEventListener("change", function(){ rollRandomHero(false); });
    $("#rndCancelBtn").addEventListener("click", function(){ card.hidden = true; });
    $("#rndCreateBtn").addEventListener("click", function(){
      if(!randomState.current) rollRandomHero(false);
      if(state.characters.length >= 24){
        showGlobalToast("Al massimo 24 personaggi.", true); return;
      }
      var c = createFromGenerated(randomState.current,
        $("#rndSecretNotes").checked);
      state.selectedId = c.id;
      card.hidden = true;
      save();
      if(typeof renderSheet === "function") renderSheet();
      if(typeof renderTokens === "function") renderTokens();
      showGlobalToast("«" + c.name + "» creato dal generatore: " + c.cls +
        " livello " + c.level + ".");
    });
    $("#rndPartyRollBtn").addEventListener("click", function(){
      if(typeof Scene43 === "undefined"){
        showGlobalToast("Generatore 4.3 non caricato.", true); return;
      }
      randomState.seed = Scene43.rerollSeed(randomState.seed);
      var level = Math.max(1, Math.min(20, +($("#rndLevel") || {}).value || 1));
      randomState.party = Scene43.randomParty({
        seed: randomState.seed, size: +$("#rndPartySize").value || 4,
        level: level });
      $("#rndPartyPreview").innerHTML = randomState.party.members.map(function(m){
        var c = m.character;
        return '<p class="rnd-row"><b>' + escHtml(c.name) + "</b> · " +
          escHtml(c.cls) + " · " + escHtml(m.extras.role) + " · " +
          c.hpMax + " PV<br><span class=\"hint\">" +
          escHtml(m.extras.trait) + "</span></p>";
      }).join("");
      $("#rndPartyCreateBtn").disabled = false;
    });
    $("#rndPartyCreateBtn").addEventListener("click", function(){
      var party = randomState.party;
      if(!party) return;
      if(state.characters.length + party.members.length > 24){
        showGlobalToast("Non c'è posto per tutto il party (massimo 24 personaggi).", true);
        return;
      }
      var created = party.members.map(function(m){
        return createFromGenerated(m, $("#rndSecretNotes").checked);
      });
      state.selectedId = created[0].id;
      card.hidden = true;
      save();
      if(typeof renderSheet === "function") renderSheet();
      if(typeof renderTokens === "function") renderTokens();
      showGlobalToast("Party creato: " + created.map(function(c){
        return c.name; }).join(", ") + ".");
    });
    rollRandomHero(false);
  }
  function bindRandomButton(){
    var head = $(".char-head");
    if(head && !$("#randomHeroBtn")){
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn small";
      btn.id = "randomHeroBtn";
      btn.textContent = "🎲 Casuale / Party";
      head.appendChild(btn);
      btn.addEventListener("click", function(){
        buildRandomCard();
        var card = $("#randomHeroCard");
        if(card){
          card.hidden = !card.hidden;
          if(!card.hidden) card.scrollIntoView({ behavior:"smooth", block:"start" });
        }
      });
    }
  }
  window.__braciereRandomHero = function(){
    buildRandomCard();
    var card = $("#randomHeroCard");
    if(card) card.hidden = false;
    return randomState.current;
  };

  window.__braciereLevelUp = levelUp;
  function init(){ buildForm(); bindButtons(); bindRandomButton(); }
  if(document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", init);
  else init();
})();
