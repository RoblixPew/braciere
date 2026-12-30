
"use strict";
/* ================= 2.1.0: identità SRD, magie in scheda, raccolta ====
   Classe/specie/sottoclasse/background/talento selezionabili da
   liste SRD 5.2.1 (nomi e dati base; descrizioni nostre), con
   opzione personalizzata e testo libero sempre modificabile.
   Cambiare classe/specie aggiorna SOLO i dati base collegati
   (competenze nei TS, velocità, caratteristica da incantatore,
   testo classe/stirpe): caratteristiche, PV, note, magie e ogni
   altra modifica restano. L'undo di sezione copre anche questo. */
(function(){
  if(window.__BRACIERE_PLAYER_MODE__) return;
  var $ = function(sel){ return document.querySelector(sel); };
  var $$ = function(sel){
    return Array.prototype.slice.call(document.querySelectorAll(sel));
  };

  /* [id, nome, dado vita, TS competenti, caratteristica incantatore,
      sottoclasse SRD, tipo slot: pieno|mezzo|patto|nessuno] */
  var CLASSES = [
    ["barbaro","Barbaro",12,["FOR","COS"],"","Cammino del Berserker","nessuno"],
    ["bardo","Bardo",8,["DES","CAR"],"CAR","Collegio della Sapienza","pieno"],
    ["chierico","Chierico",8,["SAG","CAR"],"SAG","Dominio della Vita","pieno"],
    ["druido","Druido",8,["INT","SAG"],"SAG","Circolo della Terra","pieno"],
    ["guerriero","Guerriero",10,["FOR","COS"],"","Campione","nessuno"],
    ["ladro","Ladro",8,["DES","INT"],"","Furfante","nessuno"],
    ["mago","Mago",6,["INT","SAG"],"INT","Scuola di Evocazione","pieno"],
    ["monaco","Monaco",8,["FOR","DES"],"","Guerriero della Mano Aperta","nessuno"],
    ["paladino","Paladino",10,["SAG","CAR"],"CAR","Giuramento di Devozione","mezzo"],
    ["ranger","Ranger",10,["FOR","DES"],"SAG","Cacciatore","mezzo"],
    ["stregone","Stregone",6,["COS","CAR"],"CAR","Stregoneria Draconica","pieno"],
    ["warlock","Warlock",8,["SAG","CAR"],"CAR","Patrono Immondo","patto"]
  ];
  /* [id, nome, velocità m, taglia] — specie SRD 5.2.1 */
  var SPECIES = [
    ["aasimar","Aasimar",9,"Media"],["dragonide","Dragonide",9,"Media"],
    ["elfo","Elfo",9,"Media"],["gnomo","Gnomo",7.5,"Piccola"],
    ["goliath","Goliath",10.5,"Media"],["halfling","Halfling",7.5,"Piccola"],
    ["nano","Nano",7.5,"Media"],["orco","Orco",9,"Media"],
    ["tiefling","Tiefling",9,"Media"],["umano","Umano",9,"Media"]
  ];
  var BACKGROUNDS = ["Accolito","Artigiano","Ciarlatano","Contadino",
    "Criminale","Eremita","Guida","Intrattenitore","Marinaio","Mercante",
    "Nobile","Saggio","Scriba","Soldato","Viandante"];
  var FEATS = ["Abile","Allerta","Artigiano","Attaccante selvaggio",
    "Fortunato","Guaritore","Iniziato alla magia","Musicista",
    "Rissaiolo","Robusto"];
  /* slot da incantatore pieno per livello personaggio (1..20) */
  var SLOTS_FULL = [
    [2],[3],[4,2],[4,3],[4,3,2],[4,3,3],[4,3,3,1],[4,3,3,2],
    [4,3,3,3,1],[4,3,3,3,2],[4,3,3,3,2,1],[4,3,3,3,2,1],
    [4,3,3,3,2,1,1],[4,3,3,3,2,1,1],[4,3,3,3,2,1,1,1],
    [4,3,3,3,2,1,1,1],[4,3,3,3,2,1,1,1,1],[4,3,3,3,3,1,1,1,1],
    [4,3,3,3,3,2,1,1,1],[4,3,3,3,3,2,2,1,1]];
  var SLOTS_HALF = [
    [],[2],[3],[3],[4,2],[4,2],[4,3],[4,3],[4,3,2],[4,3,2],
    [4,3,3],[4,3,3],[4,3,3,1],[4,3,3,1],[4,3,3,2],[4,3,3,2],
    [4,3,3,3,1],[4,3,3,3,1],[4,3,3,3,2],[4,3,3,3,2]];
  /* warlock: [numero slot, livello slot] */
  var SLOTS_PACT = [
    [1,1],[2,1],[2,2],[2,2],[2,3],[2,3],[2,4],[2,4],[2,5],[2,5],
    [3,5],[3,5],[3,5],[3,5],[3,5],[3,5],[4,5],[4,5],[4,5],[4,5]];

  function classById(id){
    return CLASSES.filter(function(c){ return c[0] === id; })[0] || null;
  }
  function speciesById(id){
    return SPECIES.filter(function(s){ return s[0] === id; })[0] || null;
  }
  function fillSelect(sel, items, customLabel){
    var el = $(sel); if(!el || el.options.length) return;
    var o = document.createElement("option");
    o.value = ""; o.textContent = customLabel; el.appendChild(o);
    items.forEach(function(it){
      var opt = document.createElement("option");
      opt.value = it[0]; opt.textContent = it[1];
      el.appendChild(opt);
    });
  }
  function fillPlain(sel, names, customLabel){
    var el = $(sel); if(!el || el.options.length) return;
    var o = document.createElement("option");
    o.value = ""; o.textContent = customLabel; el.appendChild(o);
    names.forEach(function(n){
      var opt = document.createElement("option");
      opt.value = n; opt.textContent = n; el.appendChild(opt);
    });
  }
  function ensureOption(sel, value){
    var el = $(sel); if(!el || !value) return;
    var found = Array.prototype.some.call(el.options, function(o){
      return o.value === value;
    });
    if(!found){
      var opt = document.createElement("option");
      opt.value = value; opt.textContent = value + " (personalizzata)";
      el.appendChild(opt);
    }
  }
  function autoClsText(c){
    var cl = classById(c.classId), sp = speciesById(c.speciesId);
    return ((cl ? cl[1] : "") + (sp ? " " + sp[1].toLowerCase() : ""))
      .trim().slice(0, 60);
  }
  function refreshClsText(c, prevAuto){
    /* aggiorna solo se il testo era quello automatico (o vuoto):
       il testo libero personalizzato resta dell'utente */
    if(!c.cls || c.cls === prevAuto) c.cls = autoClsText(c);
  }
  function renderIdentity(){
    var c = (typeof selected === "function") ? selected() : null;
    if(!c) return;
    fillSelect("#fClassSel", CLASSES, "Personalizzata / non impostata");
    fillSelect("#fSpeciesSel", SPECIES, "Personalizzata / non impostata");
    fillPlain("#fBackgroundSel", BACKGROUNDS, "Personalizzato / nessuno");
    fillPlain("#fFeatSel", FEATS, "Personalizzato / nessuno");
    var cl = classById(c.classId);
    var sub = $("#fSubclassSel");
    if(sub){
      var wanted = cl ? ["", cl[5]] : [""];
      if(c.subclass && wanted.indexOf(c.subclass) < 0)
        wanted.push(c.subclass);
      var current = Array.prototype.map.call(sub.options,
        function(o){ return o.value; }).join("|");
      if(current !== wanted.join("|")){
        sub.innerHTML = "";
        wanted.forEach(function(v){
          var opt = document.createElement("option");
          opt.value = v;
          opt.textContent = v || (cl
            ? "Nessuna / personalizzata (SRD: " + cl[5] + ")"
            : "Scegli prima la classe");
          sub.appendChild(opt);
        });
      }
      if(document.activeElement !== sub) sub.value = c.subclass || "";
    }
    [["#fClassSel", c.classId], ["#fSpeciesSel", c.speciesId],
     ["#fBackgroundSel", c.background], ["#fFeatSel", c.feat]
    ].forEach(function(pair){
      ensureOption(pair[0], pair[1]);
      var el = $(pair[0]);
      if(el && document.activeElement !== el) el.value = pair[1] || "";
    });
    var hint = $("#identityHint");
    if(hint){
      var sp = speciesById(c.speciesId);
      hint.textContent = cl
        ? cl[1] + ": dado vita d" + cl[2] + ", TS competenti " +
          cl[3].join(" e ") +
          (cl[4] ? ", incantatore su " + cl[4] : "") +
          (sp ? " · " + sp[1] + ": taglia " + sp[3].toLowerCase() +
                ", velocità " + sp[2] + " m" : "") +
          ". Cambiare classe/specie aggiorna solo questi dati base."
        : "Scegli classe e specie SRD per compilare dati base, " +
          "competenze nei tiri salvezza e velocità. Il testo libero " +
          "qui sopra resta sempre tuo.";
    }
  }
  function bindIdentity(){
    var classSel = $("#fClassSel"), speciesSel = $("#fSpeciesSel");
    if(!classSel || classSel.dataset.bound) return;
    classSel.dataset.bound = "1";
    classSel.addEventListener("change", function(){
      var c = selected(); if(!c) return;
      var prevAuto = autoClsText(c);
      c.classId = classSel.value;
      var cl = classById(c.classId);
      if(cl){
        ["FOR","DES","COS","INT","SAG","CAR"].forEach(function(k){
          c.saveProf[k] = cl[3].indexOf(k) >= 0;
        });
        if(cl[4]) c.spellAbility = cl[4];
        if(c.subclass && c.subclass !== cl[5] &&
           CLASSES.some(function(x){ return x[5] === c.subclass; }))
          c.subclass = "";
      }
      refreshClsText(c, prevAuto);
      save(); renderSheet();
      if(cl && typeof showGlobalToast === "function")
        showGlobalToast("Classe " + cl[1] + ": TS competenti " +
          cl[3].join("/") + " aggiornati. Caratteristiche, PV, note " +
          "e magie non sono stati toccati.");
    });
    speciesSel.addEventListener("change", function(){
      var c = selected(); if(!c) return;
      var prevAuto = autoClsText(c);
      c.speciesId = speciesSel.value;
      var sp = speciesById(c.speciesId);
      if(sp) c.speed = sp[2];
      refreshClsText(c, prevAuto);
      save(); renderSheet();
      if(sp && typeof showGlobalToast === "function")
        showGlobalToast("Specie " + sp[1] + ": velocità " + sp[2] +
          " m. Il resto della scheda non è stato toccato.");
    });
    [["#fSubclassSel","subclass"],["#fBackgroundSel","background"],
     ["#fFeatSel","feat"]].forEach(function(pair){
      var el = $(pair[0]); if(!el) return;
      el.addEventListener("change", function(){
        var c = selected(); if(!c) return;
        c[pair[1]] = el.value.slice(0, 80);
        save(); renderIdentity();
      });
    });
  }

  /* ---------- magie in scheda ---------- */
  function spellAbilityOf(c){
    var cl = classById(c.classId);
    return c.spellAbility || (cl && cl[4]) || "INT";
  }
  function findSpell(name){
    var list = window.__braciereSpells || [];
    var q = String(name || "").trim().toLowerCase();
    return list.filter(function(x){
      return String(x[0]).toLowerCase() === q;
    })[0] || list.filter(function(x){
      return String(x[0]).toLowerCase().indexOf(q) === 0;
    })[0] || null;
  }
  function addSpellToChar(c, name){
    var sp = findSpell(name);
    var entry = sp
      ? { name: sp[0], level: sp[1], prepared: true,
          formula: sp[8] || "", note: "" }
      : { name: String(name || "").trim().slice(0, 80),
          level: "Trucchetto", prepared: true, formula: "", note: "" };
    if(!entry.name) return null;
    if(!Array.isArray(c.spells)) c.spells = [];
    var existing = c.spells.filter(function(x){
      return x.name.toLowerCase() === entry.name.toLowerCase();
    })[0];
    if(existing) return { entry: existing, already: true };
    if(c.spells.length >= 80){
      if(typeof showGlobalToast === "function")
        showGlobalToast("Scheda piena: al massimo 80 magie annotate.", true);
      return null;
    }
    c.spells.push(entry);
    return { entry: entry, already: false };
  }
  window.__braciereAddSpellToChar = addSpellToChar;
  function renderCharSpells(){
    var c = (typeof selected === "function") ? selected() : null;
    var box = $("#charSpellList"), slotsBox = $("#spellSlots");
    if(!c || !box || !slotsBox) return;
    var opts = $("#charSpellOptions");
    if(opts && !opts.children.length && window.__braciereSpells){
      window.__braciereSpells.forEach(function(x){
        var o = document.createElement("option");
        o.value = x[0];
        o.label = x[1] === "Trucchetto" ? "Trucchetto" : "Livello " + x[1];
        opts.appendChild(o);
      });
    }
    var ab = spellAbilityOf(c);
    var mod = statMod(c.stats[ab]);
    var prof = profBonus(c.level);
    var dc = $("#spellDcLine");
    if(dc) dc.innerHTML = "Caratteristica da incantatore <b>" + ab +
      "</b> · CD incantesimi <b>" + (8 + prof + mod) +
      "</b> · attacco con incantesimo <b>" +
      (prof + mod >= 0 ? "+" : "") + (prof + mod) + "</b>" +
      (classById(c.classId) ? "" :
        " (imposta la classe per la caratteristica giusta)");
    var spells = (c.spells || []).slice().sort(function(a, b){
      var la = a.level === "Trucchetto" ? 0 : parseInt(a.level, 10) || 0;
      var lb = b.level === "Trucchetto" ? 0 : parseInt(b.level, 10) || 0;
      return la - lb || a.name.localeCompare(b.name);
    });
    box.innerHTML = spells.length ? spells.map(function(sp){
      var idx = c.spells.indexOf(sp);
      return '<div class="char-spell">' +
        '<span class="nm">' + esc(sp.name) + "<small>" +
        (sp.level === "Trucchetto" ? "Trucchetto" : "Livello " + esc(sp.level)) +
        (sp.formula ? " · " + esc(sp.formula) : "") + "</small></span>" +
        '<button type="button" class="btn small" data-char-spell-prep="' + idx +
        '" aria-pressed="' + (sp.prepared ? "true" : "false") + '">' +
        (sp.prepared ? "✓ Preparata" : "Conosciuta") + "</button>" +
        (sp.formula
          ? '<button type="button" class="btn small primary" data-char-spell-roll="' +
            idx + '">🎲 Tira ' + esc(sp.formula) + "</button>" : "") +
        '<input type="text" data-char-spell-note="' + idx +
        '" value="' + esc(sp.note || "") + '" maxlength="300" ' +
        'placeholder="Nota: componenti, bersagli, promemoria…" ' +
        'aria-label="Nota su ' + esc(sp.name) + '">' +
        '<button type="button" class="btn small danger" data-char-spell-del="' +
        idx + '" aria-label="Togli ' + esc(sp.name) + ' dalla scheda">×</button>' +
        "</div>";
    }).join("")
      : '<p class="dice-hint">Nessuna magia annotata: cercala qui sopra ' +
        'nel compendio e aggiungila, oppure annotala dal compendio ' +
        'con «Alla scheda».</p>';
    slotsBox.innerHTML = (c.spellSlots || []).map(function(slot, i){
      var pips = "";
      for(var p = 0; p < slot.max; p++)
        pips += '<button type="button" class="pip' +
          (p < slot.used ? " used" : "") + '" data-slot-pip="' + i +
          '" data-pip="' + p + '" aria-label="Slot di livello ' + (i + 1) +
          (p < slot.used ? " usato, tocca per recuperarlo"
                         : " libero, tocca per usarlo") + '"></button>';
      return '<div class="slot-box"><b>Livello ' + (i + 1) + "</b> " +
        '<span style="color:var(--muted)">' + (slot.max - slot.used) +
        "/" + slot.max + " liberi</span>" +
        '<div class="pips">' + (pips ||
          '<span style="color:var(--muted);font-size:12.5px">nessuno slot</span>') +
        "</div>" +
        '<label style="font-size:12.5px;color:var(--muted)">Massimo ' +
        '<input type="number" min="0" max="9" step="1" data-slot-max="' + i +
        '" value="' + slot.max + '" aria-label="Slot massimi di livello ' +
        (i + 1) + '"></label></div>';
    }).join("");
  }
  function suggestedSlots(c){
    var cl = classById(c.classId);
    var out = [];
    for(var i = 0; i < 9; i++) out.push({ max: 0, used: 0 });
    if(!cl) return out;
    var lv = Math.min(20, Math.max(1, c.level || 1));
    if(cl[6] === "pieno" || cl[6] === "mezzo"){
      var table = cl[6] === "pieno" ? SLOTS_FULL[lv - 1] : SLOTS_HALF[lv - 1];
      (table || []).forEach(function(n, i){ out[i].max = n; });
    }else if(cl[6] === "patto"){
      var pact = SLOTS_PACT[lv - 1];
      out[pact[1] - 1].max = pact[0];
    }
    return out;
  }
  function bindCharSpells(){
    var addBtn = $("#charSpellAddBtn");
    if(!addBtn || addBtn.dataset.bound) return;
    addBtn.dataset.bound = "1";
    var doAdd = function(){
      var c = selected(); if(!c) return;
      var inp = $("#charSpellSearch");
      var name = String(inp.value || "").trim();
      if(!name){ inp.focus(); return; }
      var res = addSpellToChar(c, name);
      if(!res) return;
      inp.value = "";
      save(); renderCharSpells();
      if(typeof showGlobalToast === "function")
        showGlobalToast(res.already
          ? "«" + res.entry.name + "» è già nella scheda di " + c.name + "."
          : "«" + res.entry.name + "» aggiunta alle magie di " + c.name + ".");
    };
    addBtn.addEventListener("click", doAdd);
    $("#charSpellSearch").addEventListener("keydown", function(e){
      if(e.key === "Enter"){ e.preventDefault(); doAdd(); }
    });
    $("#charSpellList").addEventListener("click", function(e){
      var c = selected(); if(!c) return;
      var prep = e.target.closest("[data-char-spell-prep]");
      var roll = e.target.closest("[data-char-spell-roll]");
      var del = e.target.closest("[data-char-spell-del]");
      if(prep){
        var sp1 = c.spells[+prep.getAttribute("data-char-spell-prep")];
        if(sp1){ sp1.prepared = !sp1.prepared; save(); renderCharSpells(); }
      }else if(roll){
        var sp2 = c.spells[+roll.getAttribute("data-char-spell-roll")];
        if(sp2 && sp2.formula && typeof doRoll === "function")
          doRoll(sp2.formula, c.name + " — " + sp2.name,
                 { name: sp2.name });
      }else if(del){
        var idx = +del.getAttribute("data-char-spell-del");
        var removed = c.spells[idx];
        if(removed){
          c.spells.splice(idx, 1);
          save(); renderCharSpells();
          if(window.__braciereUndo) window.__braciereUndo(
            "«" + removed.name + "» tolta dalle magie di " + c.name + ".",
            function(){
              c.spells.splice(Math.min(idx, c.spells.length), 0, removed);
              save(); renderCharSpells();
            });
        }
      }
    });
    $("#charSpellList").addEventListener("input", function(e){
      var note = e.target.closest("[data-char-spell-note]");
      if(!note) return;
      var c = selected(); if(!c) return;
      var sp = c.spells[+note.getAttribute("data-char-spell-note")];
      if(sp){ sp.note = note.value.slice(0, 300); save(); }
    });
    $("#spellSlots").addEventListener("click", function(e){
      var pip = e.target.closest("[data-slot-pip]");
      if(!pip) return;
      var c = selected(); if(!c) return;
      var slot = c.spellSlots[+pip.getAttribute("data-slot-pip")];
      var p = +pip.getAttribute("data-pip");
      slot.used = p < slot.used ? p : p + 1;
      save(); renderCharSpells();
    });
    $("#spellSlots").addEventListener("change", function(e){
      var inp = e.target.closest("[data-slot-max]");
      if(!inp) return;
      var c = selected(); if(!c) return;
      var slot = c.spellSlots[+inp.getAttribute("data-slot-max")];
      slot.max = Math.max(0, Math.min(9, parseInt(inp.value, 10) || 0));
      slot.used = Math.min(slot.used, slot.max);
      save(); renderCharSpells();
    });
    $("#spellSlotsSuggestBtn").addEventListener("click", function(){
      var c = selected(); if(!c) return;
      var cl = classById(c.classId);
      if(!cl || cl[6] === "nessuno"){
        if(typeof showGlobalToast === "function")
          showGlobalToast(cl
            ? cl[1] + " non ha slot incantesimo di classe: impostali a mano se servono."
            : "Imposta prima la classe: gli slot suggeriti dipendono da classe e livello.", true);
        return;
      }
      var before = JSON.stringify(c.spellSlots);
      c.spellSlots = suggestedSlots(c);
      save(); renderCharSpells();
      if(typeof showGlobalToast === "function")
        showGlobalToast("Slot di " + c.name + " impostati per " + cl[1] +
          " livello " + c.level + " (usati azzerati).");
      if(window.__braciereUndo && before !== JSON.stringify(c.spellSlots))
        window.__braciereUndo("Slot suggeriti applicati a " + c.name + ".",
          function(){
            c.spellSlots = JSON.parse(before);
            save(); renderCharSpells();
          });
    });
    $("#spellSlotsRestBtn").addEventListener("click", function(){
      var c = selected(); if(!c) return;
      c.spellSlots.forEach(function(slot){ slot.used = 0; });
      save(); renderCharSpells();
      if(typeof showGlobalToast === "function")
        showGlobalToast("Riposo lungo: slot di " + c.name + " recuperati.");
    });
  }

  /* ---------- I miei mostri e NPC (sezione Mostri) ---------- */
  function norm(t){
    return String(t || "").toLowerCase().normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
  }
  function renderMyCollection(){
    var box = $("#myCollectionList");
    if(!box) return;
    var q = norm(($("#myCollectionSearch") || {}).value || "");
    var items = [];
    (state.monsters || []).forEach(function(m){
      items.push({ kind: "mostro", id: m.id, name: m.name,
        meta: (m.type || "Mostro") + " · GS " + m.cr + " · CA " + m.ac +
          " · PV " + m.hpMax,
        onMap: (state.creatures || []).filter(function(c){
          return c.monsterId === m.id; }).length });
    });
    (state.npcs || []).forEach(function(n){
      items.push({ kind: "NPC", id: n.id, name: n.name,
        meta: (n.role || "NPC") + " · " + n.attitude +
          (n.ac != null ? " · CA " + n.ac : "") +
          (n.hpMax != null ? " · PV " + n.hpMax : ""),
        onMap: (state.creatures || []).filter(function(c){
          return c.npcId === n.id; }).length });
    });
    items = items.filter(function(it){
      return !q || norm(it.name + " " + it.meta + " " + it.kind)
        .indexOf(q) >= 0;
    }).sort(function(a, b){
      return a.kind.localeCompare(b.kind) ||
             a.name.localeCompare(b.name);
    });
    box.innerHTML = items.length ? items.map(function(it){
      var key = it.kind + ":" + it.id;
      return '<div class="my-collection-item">' +
        '<span class="kind-badge">' + it.kind + "</span>" +
        '<span class="nm">' + esc(it.name) + "<small>" + esc(it.meta) +
        (it.onMap ? " · " + it.onMap + " in mappa" : "") + "</small></span>" +
        '<button type="button" class="btn small" data-my-edit="' + esc(key) + '">Modifica</button>' +
        '<button type="button" class="btn small primary" data-my-map="' + esc(key) + '">In mappa</button>' +
        '<button type="button" class="btn small" data-my-init="' + esc(key) + '">Iniziativa</button>' +
        '<button type="button" class="btn small" data-my-dup="' + esc(key) + '">Duplica</button>' +
        '<button type="button" class="btn small danger" data-my-del="' + esc(key) + '">Elimina</button>' +
        "</div>";
    }).join("")
      : '<p class="dice-hint">Raccolta vuota' + (q ? " per questa ricerca" : "") +
        ': copia un mostro dal bestiario con «Usa», creane uno in ' +
        'Mostri, o aggiungi un NPC.</p>';
  }
  window.__braciereRenderMyCollection = renderMyCollection;
  function myItem(key){
    var parts = String(key || "").split(":");
    var kind = parts[0], id = parts.slice(1).join(":");
    var list = kind === "NPC" ? (state.npcs || []) : (state.monsters || []);
    return { kind: kind, list: list,
             obj: list.filter(function(x){ return x.id === id; })[0] || null };
  }
  function showSheetPane(which){
    $$("[data-sheet-pane]").forEach(function(b){
      b.setAttribute("aria-pressed",
        b.getAttribute("data-sheet-pane") === which ? "true" : "false");
    });
    /* 3.0.0: raccolta in sezione Mostri, fuori da Schede */
    if(which === "raccolta" && typeof setTab === "function") setTab("mostri");
    if(which === "raccolta"){
      renderMyCollection();
      if(typeof window.__braciereShowMonsterPane === "function")
        window.__braciereShowMonsterPane("raccolta");
    }
    else if(typeof renderSheet === "function") renderSheet();
  }
  function bindMyCollection(){
    var list = $("#myCollectionList");
    if(!list || list.dataset.bound) return;
    list.dataset.bound = "1";
    $$("[data-sheet-pane]").forEach(function(b){
      b.addEventListener("click", function(){
        showSheetPane(b.getAttribute("data-sheet-pane"));
      });
    });
    $("#myCollectionSearch").addEventListener("input", renderMyCollection);
    list.addEventListener("click", function(e){
      var btn = e.target.closest(
        "[data-my-edit],[data-my-map],[data-my-init],[data-my-dup],[data-my-del]");
      if(!btn) return;
      var key = btn.getAttribute("data-my-edit") ||
                btn.getAttribute("data-my-map") ||
                btn.getAttribute("data-my-init") ||
                btn.getAttribute("data-my-dup") ||
                btn.getAttribute("data-my-del");
      var it = myItem(key);
      if(!it.obj) return;
      if(btn.hasAttribute("data-my-edit")){
        if(it.kind === "NPC"){
          state.selectedNpcId = it.obj.id;
          save();
          if(typeof setView === "function") setView("mostri");
          if(window.__braciereShowNpcPane) window.__braciereShowNpcPane();
          if(window.__braciereRenderNpcs) window.__braciereRenderNpcs();
        }else{
          state.selectedMonsterId = it.obj.id;
          save();
          if(typeof setView === "function") setView("mostri");
          if(typeof renderMonsterEditor === "function")
            renderMonsterEditor();
          var ed = $("#monsterEditor");
          if(ed) ed.scrollIntoView({ behavior: "smooth", block: "start" });
        }
      }else if(btn.hasAttribute("data-my-map") ||
               btn.hasAttribute("data-my-init")){
        var withInit = btn.hasAttribute("data-my-init");
        if(it.kind === "NPC"){
          state.selectedNpcId = it.obj.id;
          save();
          var npcBtn = $(withInit ? "#npcToInitBtn" : "#npcToMapBtn");
          if(npcBtn) npcBtn.click();
        }else{
          var spawned = (typeof spawnMonsters === "function")
            ? spawnMonsters(it.obj, 1) : [];
          if(spawned && spawned.length){
            if(withInit && typeof rollGroupInitiative === "function")
              rollGroupInitiative(null, spawned.map(function(cr){
                return { kind: "creature", obj: cr, mod: cr.initMod || 0 };
              }), "Iniziativa di " + it.obj.name);
            if(typeof showGlobalToast === "function")
              showGlobalToast(it.obj.name + " in mappa, nascosto ai " +
                "giocatori: mostralo dalla pedina quando vuoi.");
            if(window.innerWidth < 1024 && typeof setView === "function")
              setView("mappa");
          }
        }
        renderMyCollection();
      }else if(btn.hasAttribute("data-my-dup")){
        var copy = JSON.parse(JSON.stringify(it.obj));
        copy.id = uid();
        copy.name = (copy.name + " (copia)").slice(0, 60);
        var clean = it.kind === "NPC"
          ? sanitizeNpc(copy, it.list.length)
          : sanitizeMonster(copy, it.list.length);
        if(it.list.length >= 200){
          if(typeof showGlobalToast === "function")
            showGlobalToast("Raccolta piena (200): elimina qualcosa prima.", true);
          return;
        }
        it.list.push(clean);
        save(); renderMyCollection();
        if(typeof renderMonsterEditor === "function") renderMonsterEditor();
        if(window.__braciereRenderNpcs) window.__braciereRenderNpcs();
      }else if(btn.hasAttribute("data-my-del")){
        var name = it.obj.name, idx = it.list.indexOf(it.obj);
        var removed = it.obj;
        var doDelete = function(){
          it.list.splice(idx, 1);
          if(it.kind === "NPC" && state.selectedNpcId === removed.id)
            state.selectedNpcId = it.list.length ? it.list[0].id : null;
          if(it.kind !== "NPC"){
            if(state.selectedMonsterId === removed.id)
              state.selectedMonsterId = it.list.length ? it.list[0].id : null;
            if(state.encounter && state.encounter.qty)
              delete state.encounter.qty[removed.id];
          }
          save(); renderMyCollection();
          if(typeof renderMonsterEditor === "function")
            renderMonsterEditor();
          if(window.__braciereRenderNpcs) window.__braciereRenderNpcs();
          if(window.__braciereUndo) window.__braciereUndo(
            "«" + name + "» eliminato dalla raccolta.", function(){
              it.list.splice(Math.min(idx, it.list.length), 0, removed);
              save(); renderMyCollection();
              if(typeof renderMonsterEditor === "function")
                renderMonsterEditor();
              if(window.__braciereRenderNpcs)
                window.__braciereRenderNpcs();
            });
        };
        if(typeof confirmDialog === "function")
          confirmDialog("Eliminare «" + name + "»?",
            "La scheda verrà rimossa dalla tua raccolta. Le pedine " +
            "già in mappa restano finché non le togli.",
            "Elimina").then(function(ok){ if(ok) doDelete(); });
        else doDelete();
      }
    });
  }

  window.__braciereRenderIdentity = renderIdentity;
  window.__braciereRenderCharSpells = renderCharSpells;
  function init(){
    bindIdentity();
    bindCharSpells();
    bindMyCollection();
    renderIdentity();
    renderCharSpells();
  }
  if(document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", init);
  else init();
})();
