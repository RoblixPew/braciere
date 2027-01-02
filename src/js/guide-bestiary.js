
/* ================= 2.0: guida, bestiario, temi, palette ================= */
(function(){
  if(window.__BRACIERE_PLAYER_MODE__) return;
  function esc2(t){ return typeof esc === "function" ? esc(t) : String(t==null?"":t); }
  function norm(t){ return String(t||"").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,""); }
  function $(s,r){ return (r||document).querySelector(s); }
  function $$(s,r){ return Array.prototype.slice.call((r||document).querySelectorAll(s)); }

  /* ---------- temi ---------- */
  var THEME_KEY = "braciere-tema-v1";
  function readTheme(){
    try{ return JSON.parse(window.localStorage.getItem(THEME_KEY) || "{}"); }
    catch(e){ return {}; }
  }
  function applyTheme(t){
    var root = document.documentElement;
    root.setAttribute("data-theme", t.tema || "braciere");
    root.setAttribute("data-text", t.testo || "normale");
    root.setAttribute("data-density", t.densita || "comoda");
    try{ window.localStorage.setItem(THEME_KEY, JSON.stringify(t)); }catch(e){}
  }
  function initTheme(){
    var t = readTheme();
    var sel = $("#themeSelect"), txt = $("#textSelect"), den = $("#densitySelect");
    if(sel) sel.value = t.tema || "braciere";
    if(txt) txt.value = t.testo || "normale";
    if(den) den.value = t.densita || "comoda";
    [sel,txt,den].forEach(function(el){
      if(!el) return;
      el.addEventListener("change", function(){
        applyTheme({ tema: sel ? sel.value : "braciere",
                     testo: txt ? txt.value : "normale",
                     densita: den ? den.value : "comoda" });
        if(typeof showGlobalToast === "function")
          showGlobalToast("Aspetto aggiornato e ricordato su questo dispositivo.");
      });
    });
    /* altre finestre (staccate) seguono la scelta */
    window.addEventListener("storage", function(e){
      if(e.key !== THEME_KEY) return;
      var nt = readTheme();
      var root = document.documentElement;
      root.setAttribute("data-theme", nt.tema || "braciere");
      root.setAttribute("data-text", nt.testo || "normale");
      root.setAttribute("data-density", nt.densita || "comoda");
    });
  }

  /* ---------- guida del DM ---------- */
  /* Contenuti 5.0 nelle forme 4.3 (tools/genera-contenuti-50.js):
     guida 225 voci 5.0 + 5 preservate 4.3, tabelle ripristinate. */
  var guidaCat = "";
  var GUIDA = (window.__braciereContenuti50 || {}).guida || [];
  window.__braciereGuida = GUIDA;
  function renderGuida(){
    if(window.__braciereGuidaLibroRender){ window.__braciereGuidaLibroRender(); return; }
    var list = $("#guidaList"); if(!list) return;
    var q = norm(($("#guidaSearch") || {}).value || "");
    var tokens = q.split(/\s+/).filter(Boolean);
    var found = GUIDA.filter(function(v){
      if(guidaCat && v.categoria !== guidaCat) return false;
      var hay = norm(v.titolo + " " + v.categoria + " " + (v.corpo||"") + " " +
        (v.tag||[]).join(" ") + " " +
        (v.tabella||[]).map(function(r){ return r.voce + " " + r.valore; }).join(" ") +
        " " + (v.provenienza || ""));
      return tokens.every(function(t){ return hay.indexOf(t) >= 0; });
    });
    var count = $("#guidaCount");
    if(count) count.textContent = found.length + " voci";
    list.innerHTML = found.length ? found.map(function(v){
      /* 3.0.0 modulo J: card visiva; fallback = markup originale */
      if(typeof v22GuidaCardHTML === "function")
        return v22GuidaCardHTML(v, { open: !!q });
      var tab = (v.tabella && v.tabella.length)
        ? "<table>" + v.tabella.map(function(r){
            return "<tr><td>" + esc2(r.voce) + "</td><td>" + esc2(r.valore) + "</td></tr>";
          }).join("") + "</table>" : "";
      return '<article class="guida-card"><h4>' + esc2(v.titolo) +
        ' <small>' + esc2(v.categoria) + "</small></h4>" +
        (v.corpo ? "<p>" + esc2(v.corpo) + "</p>" : "") + tab +
        '<div class="row"><button type="button" class="btn small" data-guida-copy="' +
        esc2(v.id) + '">Copia</button>' +
        '<button type="button" class="btn small" data-guida-diary="' +
        esc2(v.id) + '">Aggiungi al diario</button></div></article>';
    }).join("") : '<p class="dice-hint">Nessuna voce trovata: prova «monete», «re», «condizione» o «riposo».</p>';
  }
  function guidaText(v){
    var out = v.titolo + " (" + v.categoria + ")\n" + (v.corpo || "");
    (v.tabella || []).forEach(function(r){ out += "\n- " + r.voce + ": " + r.valore; });
    return out.trim();
  }
  function initGuida(){
    var cats = [];
    GUIDA.forEach(function(v){ if(cats.indexOf(v.categoria) < 0) cats.push(v.categoria); });
    var sel = $("#guidaCat");
    if(sel) cats.forEach(function(c){
      var o = document.createElement("option"); o.value = c; o.textContent = c;
      sel.appendChild(o);
    });
    var chips = $("#guidaCats");
    if(chips){
      chips.innerHTML = (typeof v22GuidaChipHTML === "function"
        ? [v22GuidaChipHTML("", GUIDA.length, true)]
            .concat(cats.map(function(c){
              return v22GuidaChipHTML(c, GUIDA.filter(function(v){
                return v.categoria === c; }).length, false);
            }))
        : ['<button type="button" data-guida-cat="" aria-pressed="true">Tutto</button>']
            .concat(cats.map(function(c){
              return '<button type="button" data-guida-cat="' + esc2(c) +
                '" aria-pressed="false">' + esc2(c) + "</button>";
            }))
      ).join("");
      chips.addEventListener("click", function(e){
        var b = e.target.closest && e.target.closest("[data-guida-cat]");
        if(!b) return;
        guidaCat = b.getAttribute("data-guida-cat") || "";
        $$("[data-guida-cat]", chips).forEach(function(x){
          x.setAttribute("aria-pressed",
            x.getAttribute("data-guida-cat") === guidaCat ? "true" : "false");
        });
        if(sel) sel.value = guidaCat;
        renderGuida();
      });
    }
    var search = $("#guidaSearch");
    if(search) search.addEventListener("input", renderGuida);
    if(sel) sel.addEventListener("change", function(){
      guidaCat = sel.value || "";
      if(chips) $$("[data-guida-cat]", chips).forEach(function(x){
        x.setAttribute("aria-pressed",
          x.getAttribute("data-guida-cat") === guidaCat ? "true" : "false");
      });
      renderGuida();
    });
    var list = $("#guidaList");
    if(list) list.addEventListener("click", function(e){
      var copy = e.target.closest && e.target.closest("[data-guida-copy]");
      var diary = e.target.closest && e.target.closest("[data-guida-diary]");
      var id = copy ? copy.getAttribute("data-guida-copy")
             : diary ? diary.getAttribute("data-guida-diary") : null;
      if(!id) return;
      var v = GUIDA.filter(function(x){ return x.id === id; })[0];
      if(!v) return;
      if(copy){
        var done = function(){ showGlobalToast("«" + v.titolo + "» copiato negli appunti."); };
        if(navigator.clipboard && navigator.clipboard.writeText)
          navigator.clipboard.writeText(guidaText(v)).then(done, function(){
            showGlobalToast("Copia non riuscita in questo browser.", true);
          });
        else showGlobalToast("Copia non disponibile in questo browser.", true);
      }else if(diary){
        if(!Array.isArray(state.diary)) state.diary = [];
        if(state.diary.length >= 500){
          showGlobalToast("Diario pieno (500 voci): elimina qualcosa prima.", true);
          return;
        }
        state.diary.unshift({ id: uid(), ts: Date.now(),
          session: "Guida del DM", title: v.titolo,
          text: guidaText(v).slice(0, 4000), tags: v.categoria });
        save();
        showGlobalToast("«" + v.titolo + "» aggiunto al diario.");
      }
    });
    window.__braciereRenderGuida = renderGuida;
  }

  /* ---------- bestiario SRD ---------- */
  /* Bestiario 5.0 in forma BESTIARY: 325 SRD + 54 originali
     (16 cyberpunk), colori 4.3 preservati per id. */
  var BESTIARY = (window.__braciereContenuti50 || {}).mostri || [];
  function crNum(cr){
    if(cr === "0") return 0;
    var m = /^(\d+)\/(\d+)$/.exec(String(cr));
    if(m) return (+m[1]) / (+m[2]);
    return parseFloat(cr) || 0;
  }
  var bestiaryBossOnly = false;
  function renderBestiary(){
    var list = $("#bestiaryList"); if(!list) return;
    var q = norm(($("#bestiarySearch") || {}).value || "");
    var cr = ($("#bestiaryCr") || {}).value || "";
    var ty = ($("#bestiaryType") || {}).value || "";
    var tokens = q.split(/\s+/).filter(Boolean);
    var found = BESTIARY.filter(function(m){
      if(bestiaryBossOnly && crNum(m.cr) < 15) return false;
      if(cr && String(m.cr) !== cr) return false;
      if(ty && norm(m.type).indexOf(norm(ty)) !== 0) return false;
      var hay = norm(m.name + " " + m.type + " " + (m.traits||"") + " " +
        (m.categoria||"") + " " + (m.ambiente||"") + " " + (m.tema||"") +
        " " + (m.provenienza||"") + " " +
        (m.attacks||[]).map(function(a){ return a.name; }).join(" "));
      return tokens.every(function(t){ return hay.indexOf(t) >= 0; });
    }).sort(function(a,b){
      if(bestiaryBossOnly) return crNum(b.cr) - crNum(a.cr) || a.name.localeCompare(b.name);
      return crNum(a.cr) - crNum(b.cr) || a.name.localeCompare(b.name);
    });
    var count = $("#bestiaryCount");
    if(count){
      var srd = BESTIARY.filter(function(m){ return !m.homebrew; }).length;
      var extra = BESTIARY.length - srd;
      count.textContent = srd + " mostri SRD" +
        (extra ? " + " + extra + " originali Braciere" : "") +
        " · " + found.length + " mostrati";
    }
    list.innerHTML = found.length ? found.slice(0, 120).map(function(m, i){
      var idx = BESTIARY.indexOf(m);
      return '<article class="spell-card bestiary-card"><h4>' + esc2(m.name) +
        ' <small>GS ' + esc2(m.cr) + "</small>" +
        (m.homebrew
          ? ' <span class="v22-badge v22-badge-homebrew">Homebrew</span>' : "") +
        "</h4>" +
        '<div class="spell-meta">' + esc2(m.type) + " · CA " + esc2(m.ac) +
        " · PV " + esc2(m.hpMax) + " · velocità " + esc2(m.speed) + " m" +
        (m.attacks && m.attacks.length
          ? "<br>" + m.attacks.map(function(a){
              return esc2(a.name) + " " + (a.bonus >= 0 ? "+" : "") + a.bonus +
                " · " + esc2(a.damage);
            }).join(" · ") : "") +
        "</div>" +
        '<div class="row">' +
        '<button type="button" class="btn small" data-best-use="' + idx + '">Usa</button>' +
        '<button type="button" class="btn small primary" data-best-map="' + idx + '">In mappa</button>' +
        "</div></article>";
    }).join("") + (found.length > 120
      ? '<p class="dice-hint">Mostro i primi 120: affina la ricerca per vedere gli altri.</p>' : "")
      : '<p class="dice-hint">Nessun mostro trovato con questi filtri.</p>';
  }
  function bestiaryCopy(m){
    var copy = JSON.parse(JSON.stringify(m));
    copy.id = uid();
    return sanitizeMonster(copy, (state.monsters || []).length);
  }
  function initBestiary(){
    var crSel = $("#bestiaryCr"), tySel = $("#bestiaryType");
    var crs = [], types = [];
    BESTIARY.forEach(function(m){
      if(crs.indexOf(String(m.cr)) < 0) crs.push(String(m.cr));
      var t = /^Non morto\b/.test(String(m.type || ""))
        ? "Non morto" : String(m.type || "").split(" ")[0];
      if(t && types.indexOf(t) < 0) types.push(t);
    });
    crs.sort(function(a,b){ return crNum(a) - crNum(b); });
    types.sort();
    if(crSel) crs.forEach(function(c){
      var o = document.createElement("option"); o.value = c; o.textContent = "GS " + c;
      crSel.appendChild(o);
    });
    if(tySel) types.forEach(function(t){
      var o = document.createElement("option"); o.value = t; o.textContent = t;
      tySel.appendChild(o);
    });
    ["#bestiarySearch","#bestiaryCr","#bestiaryType"].forEach(function(sel){
      var el = $(sel);
      if(el){ el.addEventListener("input", renderBestiary);
              el.addEventListener("change", renderBestiary); }
    });
    var bossBtn = $("#bestiaryBossBtn");
    if(bossBtn){
      bossBtn.addEventListener("click", function(){
        bestiaryBossOnly = !bestiaryBossOnly;
        bossBtn.setAttribute("aria-pressed", bestiaryBossOnly ? "true" : "false");
        renderBestiary();
      });
    }
    var list = $("#bestiaryList");
    if(list) list.addEventListener("click", function(e){
      var use = e.target.closest && e.target.closest("[data-best-use]");
      var map = e.target.closest && e.target.closest("[data-best-map]");
      var btn = use || map; if(!btn) return;
      var m = BESTIARY[+(use ? use.getAttribute("data-best-use")
                             : map.getAttribute("data-best-map"))];
      if(!m) return;
      if(!Array.isArray(state.monsters)) state.monsters = [];
      var existing = state.monsters.filter(function(x){
        return norm(x.name) === norm(m.name); })[0];
      var target = null;
      if(use){
        /* «Usa» crea SEMPRE una copia nuova e modificabile in tutto:
           prima, se esisteva una scheda con lo stesso nome, si
           riapriva quella e le modifiche sembravano bloccate/perse */
        if(state.monsters.length >= 200){
          showGlobalToast("Schede mostro piene (200): elimina qualcosa prima.", true);
          return;
        }
        target = bestiaryCopy(m);
        if(existing)
          target.name = (target.name + " (copia)").slice(0, 60);
        state.monsters.push(target);
      }else{
        target = existing;
        if(!target){
          if(state.monsters.length >= 200){
            showGlobalToast("Schede mostro piene (200): elimina qualcosa prima.", true);
            return;
          }
          target = bestiaryCopy(m);
          state.monsters.push(target);
        }
      }
      state.selectedMonsterId = target.id;
      save();
      if(typeof renderMonsterEditor === "function") renderMonsterEditor();
      if(map && typeof spawnMonsters === "function"){
        var spawned = spawnMonsters(target, 1);
        showGlobalToast(spawned && spawned.length
          ? m.name + " in mappa con iniziativa, nascosto ai giocatori: " +
            "mostralo dalla pedina quando vuoi."
          : m.name + ": controlla la mappa, la pedina non è stata piazzata.");
        if(window.innerWidth < 1024) setView("mappa");
      }else{
        showGlobalToast("Copia di «" + m.name + "» creata in «I miei " +
          "mostri e NPC»: modificala in tutto qui sotto (statistiche, " +
          "attacchi, tratti).");
        var ed2 = document.querySelector("#monsterEditor");
        if(ed2) ed2.scrollIntoView({ behavior: "smooth", block: "start" });
        var ed = $("#monsterEditor");
        if(ed) ed.scrollIntoView({ block: "start" });
      }
    });
    window.__braciereRenderBestiary = renderBestiary;
    window.__braciereBestiary = BESTIARY;
    renderBestiary();
  }

  /* ---------- panoramica gruppo + timer effetti ---------- */
  function renderParty(){
    var grid = $("#partyGrid"); if(!grid) return;
    grid.innerHTML = (state.characters || []).map(function(c){
      var pp = 10 + (typeof skillTotal === "function"
        ? skillTotal(c, "Percezione")
        : Math.floor((((c.stats || {}).SAG || 10) - 10) / 2));
      return '<div class="party-cell"><h4>' + esc2(c.name) + "</h4>" +
        '<div class="meta">' + esc2(c.cls || "Personaggio") + " · liv. " +
        esc2(c.level || 1) + "<br>PV " + esc2(c.hp) + "/" + esc2(c.hpMax) +
        " · CA " + esc2(c.ac) + "<br>Percezione passiva " + pp +
        (c.conditions && c.conditions.length
          ? "<br>" + esc2(c.conditions.join(", ")) : "") + "</div></div>";
    }).join("") || '<p class="dice-hint">Nessun personaggio.</p>';
  }
  function renderEffects(){
    var list = $("#effectList"); if(!list) return;
    var effs = Array.isArray(state.effects) ? state.effects : [];
    list.innerHTML = effs.length ? effs.map(function(ef){
      return '<li><span class="n">' + esc2(ef.turns) + '</span><span class="l">' +
        esc2(ef.name) + "<small>" + (ef.turns === 1 ? "ultimo turno" : ef.turns + " turni rimasti") +
        '</small></span><button type="button" class="btn small" data-effect-del="' +
        esc2(ef.id) + '" aria-label="Elimina timer ' + esc2(ef.name) + '">×</button></li>';
    }).join("") : '<li class="player-empty" style="list-style:none;color:var(--muted)">Nessun timer attivo: aggiungi concentrazioni, benedizioni, torce…</li>';
  }
  function initPartyEffects(){
    var add = $("#effectAddBtn");
    if(add) add.addEventListener("click", function(){
      var name = (($("#effectName") || {}).value || "").trim();
      var turns = parseInt(($("#effectTurns") || {}).value, 10) || 0;
      if(!name){ showGlobalToast("Dai un nome all'effetto.", true); return; }
      if(turns < 1){ showGlobalToast("Durata: almeno 1 turno.", true); return; }
      if(!Array.isArray(state.effects)) state.effects = [];
      if(state.effects.length >= 40){
        showGlobalToast("Troppi timer (40): eliminane qualcuno.", true); return;
      }
      state.effects.push({ id: uid(), name: name.slice(0,80),
                           turns: Math.min(999, turns) });
      $("#effectName").value = "";
      save(); renderEffects();
    });
    var list = $("#effectList");
    if(list) list.addEventListener("click", function(e){
      var del = e.target.closest && e.target.closest("[data-effect-del]");
      if(!del) return;
      state.effects = (state.effects || []).filter(function(ef){
        return ef.id !== del.getAttribute("data-effect-del"); });
      save(); renderEffects();
    });
    window.__braciereRenderEffects = renderEffects;
    window.__braciereRenderParty = renderParty;
    renderParty(); renderEffects();
    setInterval(function(){
      if($("#tab-sessione") && !$("#tab-sessione").hidden){
        renderParty(); renderEffects();
      }
    }, 4000);
  }

  /* ---------- ricerca globale Ctrl/Cmd+K + aiuto scorciatoie ---------- */
  var palette = null, paletteItems = [], paletteSel = 0;
  function paletteData(){
    var items = [];
    [["mappa","Vai alla Mappa"],["schede","Vai alle Schede"],
     ["mostri","Vai ai Mostri e bestiario"],["dadi","Vai ai Dadi"],
     ["iniziativa","Vai all'Iniziativa"],["sessione","Vai alla Sessione"],
     ["incantesimi","Vai alle Magie"],["archivio","Vai all'Archivio"],
     ["diario","Vai al Diario e generatori"],["guida","Vai alla Guida del DM"]
    ].forEach(function(x){
      items.push({ label: x[1], hint: "Sezione", run: function(){ setView(x[0]); } });
    });
    (state.characters || []).forEach(function(c){
      items.push({ label: "Scheda di " + c.name, hint: "Personaggio",
        run: function(){ selectCharacter(c.id, false); setView("schede"); } });
    });
    BESTIARY.forEach(function(m, i){
      items.push({ label: m.name + " (GS " + m.cr + ")", hint: "Mostro · " + m.type,
        run: function(){
          setView("mostri");
          var s = $("#bestiarySearch");
          if(s){ s.value = m.name; renderBestiary(); }
        } });
    });
    GUIDA.forEach(function(v){
      items.push({ label: v.titolo, hint: "Guida · " + v.categoria,
        run: function(){
          setView("guida");
          var s = $("#guidaSearch");
          if(s){ s.value = v.titolo; renderGuida(); }
        } });
    });
    if(window.__braciereSpells) window.__braciereSpells.forEach(function(sp){
      items.push({ label: sp[0], hint: "Magia · " +
        (sp[1] === "Trucchetto" ? "trucchetto" : "livello " + sp[1]),
        run: function(){
          setView("incantesimi");
          var s = $("#spellSearch");
          if(s){ s.value = sp[0];
            s.dispatchEvent(new Event("input", { bubbles: true })); }
        } });
    });
    items.push({ label: "Tira 1d20", hint: "Azione",
      run: function(){ if(typeof doRoll === "function") doRoll("1d20", "d20"); } });
    items.push({ label: "Aiuto scorciatoie", hint: "Azione",
      run: function(){ openShortcuts(); } });
    return items;
  }
  function renderPalette(){
    var q = norm(($("#paletteInput") || {}).value || "");
    var tokens = q.split(/\s+/).filter(Boolean);
    paletteItems = paletteData().filter(function(it){
      var hay = norm(it.label + " " + it.hint);
      return tokens.every(function(t){ return hay.indexOf(t) >= 0; });
    }).slice(0, 14);
    if(paletteSel >= paletteItems.length) paletteSel = 0;
    $("#paletteList").innerHTML = paletteItems.length
      ? paletteItems.map(function(it, i){
          return '<button type="button" class="palette-item' +
            (i === paletteSel ? " sel" : "") + '" data-palette="' + i +
            '" role="option" aria-selected="' + (i === paletteSel) + '">' +
            "<span>" + esc2(it.label) + "</span><small>" + esc2(it.hint) +
            "</small></button>";
        }).join("")
      : '<p class="dice-hint" style="padding:10px">Niente trovato.</p>';
  }
  function openPalette(){
    if(!palette){
      palette = document.createElement("div");
      palette.className = "palette-back";
      palette.innerHTML =
        '<div class="palette" role="dialog" aria-modal="true" aria-label="Ricerca globale">' +
        '<input type="search" id="paletteInput" placeholder="Cerca mostri, magie, guida, personaggi, sezioni…" aria-label="Ricerca globale">' +
        '<div id="paletteList" role="listbox"></div>' +
        '<p class="dice-hint" style="margin:8px 2px 0">↑↓ per scegliere · Invio per aprire · Esc per chiudere</p></div>';
      document.body.appendChild(palette);
      palette.addEventListener("click", function(e){
        if(e.target === palette) closePalette();
        var b = e.target.closest && e.target.closest("[data-palette]");
        if(b){ var it = paletteItems[+b.getAttribute("data-palette")];
               closePalette(); if(it) it.run(); }
      });
      $("#paletteInput", palette).addEventListener("input", function(){
        paletteSel = 0; renderPalette();
      });
      $("#paletteInput", palette).addEventListener("keydown", function(e){
        if(e.key === "ArrowDown"){ e.preventDefault();
          paletteSel = Math.min(paletteItems.length - 1, paletteSel + 1);
          renderPalette(); }
        else if(e.key === "ArrowUp"){ e.preventDefault();
          paletteSel = Math.max(0, paletteSel - 1); renderPalette(); }
        else if(e.key === "Enter"){ e.preventDefault();
          var it = paletteItems[paletteSel]; closePalette(); if(it) it.run(); }
        else if(e.key === "Escape"){ closePalette(); }
      });
    }
    palette.hidden = false;
    paletteSel = 0;
    var inp = $("#paletteInput", palette);
    inp.value = ""; renderPalette(); inp.focus();
  }
  function closePalette(){ if(palette) palette.hidden = true; }
  function openShortcuts(){
    if(typeof confirmDialog !== "function") return;
    confirmDialog("Scorciatoie di Braciere",
      "1–9 e 0: sezioni (0 = Guida DM) · Ctrl/Cmd+K: ricerca globale · " +
      "?: questo aiuto · Spazio sul vassoio: ripeti tiro · D: d20 (solo sezione Dadi) · " +
      "V muovi · R righello · N nebbia · G sagome · Ctrl+rotella: zoom mappa · " +
      "Esc: chiudi anteprime e dialoghi. Trascina un file .braciere o " +
      "un'immagine mappa nella finestra per aprirli.",
      "Chiudi");
  }
  function initPalette(){
    document.addEventListener("keydown", function(e){
      var tag = (e.target && e.target.tagName) || "";
      var typing = /INPUT|TEXTAREA|SELECT/.test(tag) ||
        (e.target && e.target.isContentEditable);
      if((e.ctrlKey || e.metaKey) && (e.key === "k" || e.key === "K")){
        e.preventDefault(); openPalette(); return;
      }
      if(e.key === "?" && !typing){ e.preventDefault(); openShortcuts(); }
    });
    /* trascina file .braciere / immagine mappa */
    document.addEventListener("dragover", function(e){ e.preventDefault(); });
    document.addEventListener("drop", function(e){
      e.preventDefault();
      var files = e.dataTransfer && e.dataTransfer.files;
      if(!files || !files.length) return;
      var f = files[0];
      if(/\.braciere$/i.test(f.name) || /\.json$/i.test(f.name)){
        f.text().then(function(text){
          try{
            var parsed = parseCampaignText(text);
            handleOpenedParsed(parsed, null, f.name);
          }catch(err){ showGlobalToast(err.message, true); }
        }).catch(function(){
          showGlobalToast("File campagna non leggibile.", true);
        });
      }else if(/^image\//.test(f.type)){
        var input = $("#mapFile");
        if(input && window.DataTransfer){
          var dt = new DataTransfer(); dt.items.add(f);
          input.files = dt.files;
          input.dispatchEvent(new Event("change", { bubbles: true }));
          setView("mappa");
        }else showGlobalToast("Usa «Carica mappa» per questa immagine.", true);
      }else{
        showGlobalToast("Trascina un file .braciere o un'immagine mappa.", true);
      }
    });
  }

  /* ---------- undo eliminazioni ---------- */
  var undoBar = null, undoTimer = null;
  window.__braciereUndo = function(label, restore){
    if(!undoBar){
      undoBar = document.createElement("div");
      undoBar.className = "palette-back";
      undoBar.style.cssText = "inset:auto 16px 16px auto;padding:0;background:transparent";
      undoBar.innerHTML = '<div class="palette" style="width:auto;display:flex;gap:12px;align-items:center;padding:10px 14px">' +
        '<span data-undo-label></span>' +
        '<button type="button" class="btn small primary" data-undo-btn>Annulla</button></div>';
      document.body.appendChild(undoBar);
    }
    $("[data-undo-label]", undoBar).textContent = label;
    undoBar.hidden = false;
    var btn = $("[data-undo-btn]", undoBar);
    btn.onclick = function(){
      undoBar.hidden = true;
      try{ restore(); }catch(e){}
    };
    clearTimeout(undoTimer);
    undoTimer = setTimeout(function(){ undoBar.hidden = true; }, 9000);
  };

  function init20(){
    initTheme(); initGuida(); initBestiary(); initPartyEffects(); initPalette();
    /* sezione ripristinata all'avvio (desktop e web) */
    try{
      var last = window.localStorage.getItem("braciere-sezione-v1");
      if(last && !window.__BRACIERE_PANEL_MODE__ &&
         ["mappa","schede","mostri","dadi","iniziativa","sessione",
          "incantesimi","archivio","diario","guida"].indexOf(last) >= 0 &&
         last !== "mappa")
        setView(last);
    }catch(e){}
    $$("[data-view-btn]").forEach(function(b){
      b.addEventListener("click", function(){
        try{ window.localStorage.setItem("braciere-sezione-v1",
          b.getAttribute("data-view-btn")); }catch(e){}
      });
    });
  }
  if(document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", init20);
  else init20();
})();

