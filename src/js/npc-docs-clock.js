
"use strict";
/* ================= 2.1.0: NPC, documenti, orologio =================
   NPC nella sezione Mostri con interruttore interno (switch dall'alto
   invariato). Pedina NPC visibile ai giocatori di default; segreti,
   leva e note mai nello snapshot (lo snapshot non include gli NPC). */
(function(){
  if(window.__BRACIERE_PLAYER_MODE__) return;
  function $(sel){ return document.querySelector(sel); }
  function $$(sel){ return Array.prototype.slice.call(document.querySelectorAll(sel)); }
  function npcs(){ if(!Array.isArray(state.npcs)) state.npcs = []; return state.npcs; }
  function selectedNpc(){
    return npcs().filter(function(n){ return n.id === state.selectedNpcId; })[0] ||
      npcs()[0] || null;
  }
  var ATT = { amichevole:"Amichevole", neutrale:"Neutrale", ostile:"Ostile" };
  function showPane(which){
    $$("[data-monster-pane]").forEach(function(b){
      b.setAttribute("aria-pressed",
        b.getAttribute("data-monster-pane") === which ? "true" : "false");
    });
    var mp = $("#monsterPane"), np = $("#npcPane"),
        cp = $("#myCollectionPane");
    if(mp) mp.hidden = which !== "mostri";
    if(np) np.hidden = which !== "npc";
    if(cp) cp.hidden = which !== "raccolta";
    if(which === "npc") renderNpcs();
    if(which === "raccolta" &&
       typeof window.__braciereRenderMyCollection === "function")
      window.__braciereRenderMyCollection();
  }
  window.__braciereShowNpcPane = function(){ showPane("npc"); };
  window.__braciereShowMonsterPane = showPane;
  /* Archetipi NPC 5.0 (56, 8 cyberpunk) in forma NPC utente:
     punti di partenza nella stessa lista; un tocco crea una copia
     modificabile tra gli NPC del DM (segreti/leva restano da
     compilare, mai nello snapshot giocatori come gli altri NPC). */
  function npcArchetipi(){
    var c = window.__braciereContenuti50;
    return (c && Array.isArray(c.npcArchetipi)) ? c.npcArchetipi : [];
  }
  window.__braciereNpcArchetipi = npcArchetipi;
  function renderNpcList(){
    var list = $("#npcList");
    if(!list) return;
    var q = (($("#npcSearch") || {}).value || "").toLowerCase().trim();
    var rows = npcs().filter(function(n){
      if(!q) return true;
      return (n.name + " " + n.role + " " + n.attitude + " " + n.want)
        .toLowerCase().indexOf(q) >= 0;
    });
    var arch = npcArchetipi().filter(function(n){
      if(!q) return true;
      return (n.name + " " + n.role + " " + n.descrizione + " " +
              n.abilitaChiave + " " + n.tema + " " + n.provenienza)
        .toLowerCase().indexOf(q) >= 0;
    });
    var archHTML = arch.length
      ? '<p class="dice-hint" style="margin:8px 0 4px">Archetipi pronti (' +
        arch.length + '): tocca per crearne una copia modificabile.</p>' +
        arch.map(function(n){
          return '<button type="button" class="npc-row" ' +
            'data-npc-archetype="' + esc(n.archetipoId) + '">' +
            '<span class="who"><span class="nm">' + esc(n.name) + '</span>' +
            '<span class="sub">' + esc(n.role) + " · " + esc(n.tema) +
            " · " + esc(n.abilitaChiave) + "</span></span>" +
            '<span class="att-badge neutrale">Archetipo</span></button>';
        }).join("")
      : "";
    list.innerHTML = (rows.length ? rows.map(function(n){
      var onMap = (state.creatures || []).some(function(c){ return c.npcId === n.id; });
      return '<button type="button" class="npc-row" data-npc-select="' + esc(n.id) +
        '" aria-pressed="' + (n.id === state.selectedNpcId ? "true" : "false") + '">' +
        '<span class="who"><span class="nm">' + esc(n.name) + '</span>' +
        '<span class="sub">' + esc(n.role || "—") +
        (onMap ? " · in mappa" : "") + "</span></span>" +
        '<span class="att-badge ' + esc(n.attitude) + '">' +
        esc(ATT[n.attitude] || n.attitude) + "</span></button>";
    }).join("") : '<p class="dice-hint" style="margin:0">' +
      (npcs().length ? "Nessun NPC trovato con questa ricerca."
        : "Nessun NPC ancora: creane uno, parti da un archetipo qui sotto o salvalo dal generatore PNG (Diario → Generatori).") +
      "</p>") + archHTML;
  }
  var FIELDS = [
    ["#npcEdName","name"],["#npcRole","role"],["#npcAttitude","attitude"],
    ["#npcColor","color"],["#npcLook","look"],["#npcWant","want"],
    ["#npcTell","tell"],["#npcLeva","leva"],["#npcSecret","secret"],
    ["#npcPhrases","phrases"],["#npcNotes","notes"]
  ];
  function renderNpcEditor(){
    var n = selectedNpc();
    var dis = !n;
    FIELDS.concat([["#npcEdAc"],["#npcEdHp"],["#npcInitMod"],
      ["#npcAtkName"],["#npcAtkBonus"],["#npcAtkDamage"]]).forEach(function(f){
      var el = $(f[0]); if(el) el.disabled = dis;
    });
    ["#npcAtkHitBtn","#npcAtkDmgBtn","#npcToMapBtn","#npcToInitBtn",
     "#dupNpcBtn","#deleteNpcBtn"].forEach(function(sel){
      var el = $(sel); if(el) el.disabled = dis;
    });
    if(!n) return;
    FIELDS.forEach(function(f){
      var el = $(f[0]);
      if(el && document.activeElement !== el) el.value = n[f[1]] || "";
    });
    var ac = $("#npcEdAc"), hp = $("#npcEdHp"), im = $("#npcInitMod");
    if(ac && document.activeElement !== ac) ac.value = n.ac == null ? "" : n.ac;
    if(hp && document.activeElement !== hp) hp.value = n.hpMax == null ? "" : n.hpMax;
    if(im && document.activeElement !== im) im.value = n.initMod || 0;
    var an = $("#npcAtkName"), ab = $("#npcAtkBonus"), ad = $("#npcAtkDamage");
    if(an && document.activeElement !== an) an.value = n.attack.name || "";
    if(ab && document.activeElement !== ab) ab.value = n.attack.bonus || 0;
    if(ad && document.activeElement !== ad) ad.value = n.attack.damage || "";
  }
  function renderNpcs(){ renderNpcList(); renderNpcEditor(); }
  window.__braciereRenderNpcs = renderNpcs;
  function addNpc(data){
    if(capReached(npcs(), CAPS.npcs, "NPC")) return null;
    var npc = sanitizeNpc(data || { name:"Nuovo NPC" }, npcs().length);
    npcs().push(npc);
    state.selectedNpcId = npc.id;
    save(); renderNpcs();
    return npc;
  }
  window.__braciereAddNpc = addNpc;
  function ensureNpcToken(npc){
    var existing = (state.creatures || []).filter(function(c){
      return c.npcId === npc.id; })[0];
    if(existing){
      selectedTokenRef = { kind:"creature", id:existing.id };
      renderTokens(); renderTokenQuick();
      return { creature:existing, created:false };
    }
    if(state.creatures.length >= 120){
      showGlobalToast("Troppe pedine in mappa (120): togliene qualcuna prima.", true);
      return null;
    }
    var ctr = viewCenterWorld(), ws = worldSize();
    var hpMax = npc.hpMax || 10;
    var creature = {
      id: uid(), monsterId: null, npcId: npc.id, name: npc.name,
      hp: hpMax, hpMax: hpMax, ac: npc.ac == null ? 10 : npc.ac,
      color: npc.color, conditions: [], conc: "",
      visible: true, /* NPC visibile ai giocatori di default */
      initMod: npc.initMod || 0,
      token: { x: clamp(ctr.x, 30, ws.w - 30), y: clamp(ctr.y, 30, ws.h - 30) }
    };
    state.creatures.push(creature);
    selectedTokenRef = { kind:"creature", id:creature.id };
    save(); renderTokens(); renderMonsterChips(); renderTokenQuick();
    publishPlayerSnapshot(true);
    return { creature:creature, created:true };
  }
  function initNpcs(){
    $$("[data-monster-pane]").forEach(function(b){
      b.addEventListener("click", function(){
        showPane(b.getAttribute("data-monster-pane"));
      });
    });
    var search = $("#npcSearch");
    if(search) search.addEventListener("input", renderNpcList);
    var list = $("#npcList");
    if(list) list.addEventListener("click", function(e){
      var archBtn = e.target.closest &&
        e.target.closest("[data-npc-archetype]");
      if(archBtn){
        var arch = npcArchetipi().filter(function(n){
          return n.archetipoId ===
            archBtn.getAttribute("data-npc-archetype"); })[0];
        if(!arch) return;
        var data = JSON.parse(JSON.stringify(arch));
        delete data.id; /* copia nuova: id utente, non archetipo */
        var created = addNpc(data);
        if(created) showGlobalToast(created.name +
          " creato dagli archetipi: completalo nella scheda qui sotto.");
        return;
      }
      var btn = e.target.closest && e.target.closest("[data-npc-select]");
      if(!btn) return;
      state.selectedNpcId = btn.getAttribute("data-npc-select");
      save(); renderNpcs();
    });
    var newBtn = $("#newNpcBtn");
    if(newBtn) newBtn.addEventListener("click", function(){
      var npc = addNpc({ name:"Nuovo NPC", role:"", attitude:"neutrale" });
      if(npc){
        var nameInp = $("#npcEdName");
        if(nameInp){ nameInp.focus(); nameInp.select(); }
      }
    });
    FIELDS.forEach(function(f){
      var el = $(f[0]);
      if(!el) return;
      el.addEventListener("input", function(){
        var n = selectedNpc(); if(!n) return;
        n[f[1]] = el.value;
        save(); renderNpcList();
        /* nome/colore seguono la pedina in mappa */
        if(f[1] === "name" || f[1] === "color"){
          (state.creatures || []).forEach(function(c){
            if(c.npcId === n.id){ c.name = n.name; c.color = n.color; }
          });
          renderTokens();
        }
      });
    });
    [["#npcEdAc","ac",0,40],["#npcEdHp","hpMax",1,9999]].forEach(function(f){
      var el = $(f[0]);
      if(el) el.addEventListener("input", function(){
        var n = selectedNpc(); if(!n) return;
        n[f[1]] = el.value.trim() === "" ? null
          : clamp(parseInt(el.value, 10) || f[2], f[2], f[3]);
        save();
      });
    });
    var im = $("#npcInitMod");
    if(im) im.addEventListener("input", function(){
      var n = selectedNpc(); if(!n) return;
      n.initMod = clamp(parseInt(im.value, 10) || 0, -10, 15); save();
    });
    [["#npcAtkName","name"],["#npcAtkDamage","damage"]].forEach(function(f){
      var el = $(f[0]);
      if(el) el.addEventListener("input", function(){
        var n = selectedNpc(); if(!n) return;
        n.attack[f[1]] = el.value; save();
      });
    });
    var ab = $("#npcAtkBonus");
    if(ab) ab.addEventListener("input", function(){
      var n = selectedNpc(); if(!n) return;
      n.attack.bonus = clamp(parseInt(ab.value, 10) || 0, -20, 20); save();
    });
    var hit = $("#npcAtkHitBtn");
    if(hit) hit.addEventListener("click", function(){
      var n = selectedNpc(); if(!n) return;
      var label = n.name + " — colpire con " + (n.attack.name || "attacco");
      doRoll("1d20" + (n.attack.bonus ? fmtMod(n.attack.bonus) : ""), label,
        { name: "Attacco di " + n.name +
                (n.attack.name ? " (" + n.attack.name + ")" : "") });
    });
    var dmg = $("#npcAtkDmgBtn");
    if(dmg) dmg.addEventListener("click", function(){
      var n = selectedNpc(); if(!n) return;
      if(!n.attack.damage || !parseFormula(n.attack.damage)){
        showGlobalToast("Formula danni non valida: scrivi ad esempio 1d6+1.", true);
        return;
      }
      doRoll(n.attack.damage, n.name + " — danni " + (n.attack.name || ""),
        { name: "Danni di " + n.name +
                (n.attack.name ? " (" + n.attack.name + ")" : "") });
    });
    var toMap = $("#npcToMapBtn");
    if(toMap) toMap.addEventListener("click", function(){
      var n = selectedNpc(); if(!n) return;
      var res = ensureNpcToken(n);
      if(!res) return;
      showGlobalToast(res.created
        ? n.name + " in mappa, visibile ai giocatori."
        : n.name + " è già in mappa: pedina selezionata.");
      if(window.innerWidth < 1024) setView("mappa");
      renderNpcList();
    });
    var toInit = $("#npcToInitBtn");
    if(toInit) toInit.addEventListener("click", function(){
      var n = selectedNpc(); if(!n) return;
      var res = ensureNpcToken(n);
      if(!res) return;
      rollGroupInitiative(null, [{ kind:"creature", obj:res.creature,
        mod:n.initMod || 0 }], "Iniziativa di " + n.name);
      renderNpcList();
    });
    var dup = $("#dupNpcBtn");
    if(dup) dup.addEventListener("click", function(){
      var n = selectedNpc(); if(!n) return;
      var copy = JSON.parse(JSON.stringify(n));
      copy.id = uid();
      copy.name = (copy.name + " (copia)").slice(0, 60);
      addNpc(copy);
    });
    var del = $("#deleteNpcBtn");
    if(del) del.addEventListener("click", function(){
      var n = selectedNpc(); if(!n) return;
      confirmDialog("Eliminare l'NPC " + n.name + "?",
        "La scheda NPC verrà rimossa. La pedina in mappa, se c'è, resta finché non la togli.",
        "Elimina NPC").then(function(ok){
          if(!ok) return;
          var removed = JSON.parse(JSON.stringify(n));
          var idx = npcs().indexOf(n);
          state.npcs = npcs().filter(function(x){ return x.id !== n.id; });
          state.selectedNpcId = state.npcs.length ? state.npcs[0].id : null;
          if(window.__braciereUndo) window.__braciereUndo(
            "NPC " + removed.name + " eliminato.", function(){
              state.npcs.splice(Math.min(idx, state.npcs.length), 0, removed);
              state.selectedNpcId = removed.id;
              save(); renderNpcs();
              showGlobalToast("NPC " + removed.name + " ripristinato.");
            });
          save(); renderNpcs();
        });
    });
    renderNpcs();
  }

  /* ---------- documenti per i giocatori ---------- */
  var pendingHandoutImage = "";
  function renderHandouts(){
    var list = $("#handoutList");
    if(!list) return;
    var rows = Array.isArray(state.handouts) ? state.handouts : [];
    list.innerHTML = rows.length ? rows.map(function(h){
      return '<div class="handout-item">' +
        (h.image ? '<img src="' + esc(h.image) + '" alt="">' : "") +
        '<span class="nm">' + esc(h.title) +
        (h.shared ? ' <small style="color:var(--good)">· condiviso</small>'
                  : ' <small style="color:var(--muted)">· solo DM</small>') +
        "</span>" +
        '<button type="button" class="btn small" data-handout-share="' + esc(h.id) +
          '" aria-pressed="' + (h.shared ? "true" : "false") + '">' +
          (h.shared ? "Nascondi ai giocatori" : "Mostra ai giocatori") + "</button>" +
        '<button type="button" class="btn small danger" data-handout-del="' +
          esc(h.id) + '">Elimina</button></div>';
    }).join("") : '<p class="dice-hint" style="margin:0">Nessun documento: aggiungi una lettera, una mappa o un ritratto e condividilo quando è il momento.</p>';
  }
  window.__braciereRenderHandouts = renderHandouts;
  function initHandouts(){
    var imgInp = $("#handoutImage");
    if(imgInp) imgInp.addEventListener("change", function(){
      var file = imgInp.files && imgInp.files[0];
      if(!file) return;
      var reader = new FileReader();
      reader.onload = function(){
        var url = String(reader.result || "");
        if(url.length > 1500000){
          showGlobalToast("Immagine troppo grande (oltre ~1 MB): riducila prima.", true);
          return;
        }
        if(!DATA_IMG_RE.test(url)){
          showGlobalToast("Formato immagine non supportato: usa PNG, JPG, GIF o WebP.", true);
          return;
        }
        pendingHandoutImage = url;
        var lbl = $("#handoutImageName");
        if(lbl) lbl.textContent = "Immagine pronta: " + file.name;
      };
      reader.readAsDataURL(file);
    });
    var add = $("#handoutAddBtn");
    if(add) add.addEventListener("click", function(){
      var title = (($("#handoutTitle") || {}).value || "").trim();
      var text = (($("#handoutText") || {}).value || "").trim();
      if(!title && !text && !pendingHandoutImage){
        showGlobalToast("Dai un titolo, un testo o un'immagine al documento.", true);
        return;
      }
      if(!Array.isArray(state.handouts)) state.handouts = [];
      if(capReached(state.handouts, CAPS.handouts, "documenti")) return;
      state.handouts.push({ id:uid(), title:title || "Documento",
        text:text, image:pendingHandoutImage, shared:false });
      pendingHandoutImage = "";
      if($("#handoutTitle")) $("#handoutTitle").value = "";
      if($("#handoutText")) $("#handoutText").value = "";
      if($("#handoutImageName")) $("#handoutImageName").textContent = "";
      if(imgInp) imgInp.value = "";
      save(); renderHandouts();
      showGlobalToast("Documento aggiunto (solo DM finché non lo condividi).");
    });
    var list = $("#handoutList");
    if(list) list.addEventListener("click", function(e){
      var share = e.target.closest && e.target.closest("[data-handout-share]");
      var del = e.target.closest && e.target.closest("[data-handout-del]");
      if(share){
        var h = (state.handouts || []).filter(function(x){
          return x.id === share.getAttribute("data-handout-share"); })[0];
        if(h){
          h.shared = !h.shared;
          save(); renderHandouts(); publishPlayerSnapshot(true);
          showGlobalToast(h.shared
            ? "«" + h.title + "» ora è visibile ai giocatori."
            : "«" + h.title + "» nascosto ai giocatori.");
        }
      }else if(del){
        state.handouts = (state.handouts || []).filter(function(x){
          return x.id !== del.getAttribute("data-handout-del"); });
        save(); renderHandouts(); publishPlayerSnapshot(true);
      }
    });
    renderHandouts();
  }

  /* ---------- orologio di mondo ---------- */
  function clockState(){
    if(!state.clock || typeof state.clock !== "object")
      state.clock = { day:1, minutes:480, timers:[] };
    if(!Array.isArray(state.clock.timers)) state.clock.timers = [];
    return state.clock;
  }
  function fmtClock(){
    var c = clockState();
    var hh = Math.floor(c.minutes / 60), mm = c.minutes % 60;
    return "Giorno " + c.day + " · " +
      (hh < 10 ? "0" : "") + hh + ":" + (mm < 10 ? "0" : "") + mm;
  }
  function renderClock(){
    var now = $("#clockNow");
    if(now) now.textContent = fmtClock();
    var box = $("#clockTimers");
    if(!box) return;
    var timers = clockState().timers;
    box.innerHTML = timers.length ? timers.map(function(t){
      var left = t.left >= 60
        ? Math.floor(t.left / 60) + " h " + (t.left % 60) + " min"
        : t.left + " min";
      return '<div class="clock-timer"><span class="nm">' + esc(t.name) +
        '</span><span>' + (t.left <= 0 ? "scaduta" : "restano " + left) + "</span>" +
        '<button type="button" class="btn small" data-clock-timer-del="' +
        esc(t.id) + '">Togli</button></div>';
    }).join("") : '<p class="dice-hint" style="margin:0">Nessuna durata attiva: torce (60 min), incantesimi lunghi, veleni, viaggio…</p>';
  }
  window.__braciereRenderClock = renderClock;
  function advanceClock(minutes){
    var c = clockState();
    var total = c.minutes + minutes;
    c.day += Math.floor(total / 1440);
    c.minutes = total % 1440;
    var expired = [];
    c.timers.forEach(function(t){
      var before = t.left;
      t.left = Math.max(0, t.left - minutes);
      if(before > 0 && t.left === 0) expired.push(t.name);
    });
    save(); renderClock();
    showGlobalToast(fmtClock() +
      (expired.length ? " · Scadute: " + expired.join(", ") + "." : ""));
  }
  window.__braciereAdvanceClock = advanceClock;
  function initClock(){
    $$("[data-clock-adv]").forEach(function(b){
      b.addEventListener("click", function(){
        advanceClock(parseInt(b.getAttribute("data-clock-adv"), 10) || 0);
      });
    });
    var add = $("#clockTimerAddBtn");
    if(add) add.addEventListener("click", function(){
      var name = (($("#clockTimerName") || {}).value || "").trim();
      var mins = parseInt(($("#clockTimerMin") || {}).value, 10) || 0;
      if(!name){ showGlobalToast("Dai un nome alla durata.", true); return; }
      if(mins < 1){ showGlobalToast("Durata: almeno 1 minuto.", true); return; }
      var c = clockState();
      if(c.timers.length >= 30){
        showGlobalToast("Troppe durate attive (30): togline qualcuna.", true);
        return;
      }
      c.timers.push({ id:uid(), name:name.slice(0, 80),
                      left:clamp(mins, 1, 100000) });
      $("#clockTimerName").value = "";
      save(); renderClock();
    });
    var box = $("#clockTimers");
    if(box) box.addEventListener("click", function(e){
      var del = e.target.closest && e.target.closest("[data-clock-timer-del]");
      if(!del) return;
      var c = clockState();
      c.timers = c.timers.filter(function(t){
        return t.id !== del.getAttribute("data-clock-timer-del"); });
      save(); renderClock();
    });
    renderClock();
  }

  function init21(){
    try{ initNpcs(); }catch(e){}
    try{ initHandouts(); }catch(e){}
    try{ initClock(); }catch(e){}
  }
  if(document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", init21);
  else init21();
})();
