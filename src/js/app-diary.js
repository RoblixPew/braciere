
"use strict";
/* ================= 1.5.0: diario, generatori, aggiornamenti =================
   Sezione «Diario» (tasto 9; 1-8 invariati): diario di campagna del DM
   + generatori rapidi. Il diario vive in state.diary (copia locale e
   file .braciere) e non entra mai nello snapshot giocatori, che è
   costruito per elenco esplicito di campi. */
(function(){
  if(window.__BRACIERE_PLAYER_MODE__) return;
  var APP_VERSION = "5.0.0";

  /* ---------- utilità ---------- */
  function pad2(n){ return (n < 10 ? "0" : "") + n; }
  function fmtDate(ts){
    try{ return new Intl.DateTimeFormat("it-IT",
      { weekday:"long", day:"numeric", month:"long", year:"numeric" })
      .format(new Date(ts)); }
    catch(e){ var d = new Date(ts);
      return pad2(d.getDate()) + "/" + pad2(d.getMonth()+1) + "/" + d.getFullYear(); }
  }
  function fmtDateShort(ts){
    try{ return new Intl.DateTimeFormat("it-IT",
      { day:"numeric", month:"short", year:"numeric" }).format(new Date(ts)); }
    catch(e){ var d = new Date(ts);
      return pad2(d.getDate()) + "/" + pad2(d.getMonth()+1) + "/" + d.getFullYear(); }
  }
  function fmtTime(ts){ var d = new Date(ts);
    return pad2(d.getHours()) + ":" + pad2(d.getMinutes()); }
  function toLocalInput(ts){ var d = new Date(ts);
    return d.getFullYear() + "-" + pad2(d.getMonth()+1) + "-" + pad2(d.getDate()) +
      "T" + pad2(d.getHours()) + ":" + pad2(d.getMinutes()); }
  function normText(t){
    return String(t || "").toLowerCase().normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
  }
  function copyText(text, okMsg){
    function done(){ showGlobalToast(okMsg); }
    function fail(){
      /* fallback per contesti senza Clipboard API (file locale, webview) */
      try{
        var ta = document.createElement("textarea");
        ta.value = text; ta.setAttribute("readonly", "");
        ta.style.position = "fixed"; ta.style.opacity = "0";
        document.body.appendChild(ta); ta.select();
        var ok = document.execCommand && document.execCommand("copy");
        ta.remove();
        if(ok){ done(); return; }
      }catch(e){}
      showGlobalToast("Copia automatica non riuscita: seleziona il testo e copialo a mano.", true);
    }
    if(navigator.clipboard && navigator.clipboard.writeText)
      navigator.clipboard.writeText(text).then(done, fail);
    else fail();
  }
  /* casualità vera (crypto), con fallback */
  function randInt(min, max){
    var span = max - min + 1, n;
    try{
      var buf = new Uint32Array(1);
      window.crypto.getRandomValues(buf);
      n = buf[0] % span;
    }catch(e){ n = Math.floor(Math.random() * span); }
    return min + n;
  }
  function pick(list){ return list[randInt(0, list.length - 1)]; }
  function chance(pct){ return randInt(1, 100) <= pct; }
  function pickDistinct(list, count){
    var pool = list.slice(), out = [];
    while(pool.length && out.length < count)
      out.push(pool.splice(randInt(0, pool.length - 1), 1)[0]);
    return out;
  }

  /* ================= DIARIO ================= */
  var editingId = null;
  var orderDesc = true;
  var diaryDirty = true;
  function diaryList(){
    if(!Array.isArray(state.diary)) state.diary = [];
    return state.diary;
  }
  function sortedDiary(){
    return diaryList().slice().sort(function(a, b){
      return orderDesc ? (b.at - a.at || b.createdAt - a.createdAt)
                       : (a.at - b.at || a.createdAt - b.createdAt);
    });
  }
  function diaryMatches(e, q){
    if(!q) return true;
    var hay = normText([e.session, e.text, e.tags, e.people, e.places,
      fmtDate(e.at), fmtDateShort(e.at)].join(" \n "));
    return q.split(/\s+/).filter(Boolean).every(function(w){
      return hay.indexOf(w) >= 0;
    });
  }
  function tagChips(e){
    var chips = [];
    function add(label, val){
      String(val || "").split(",").map(function(x){ return x.trim(); })
        .filter(Boolean).forEach(function(x){
          chips.push('<span class="tag">' + label + " " + esc(x) + "</span>");
        });
    }
    add("#", e.tags); add("Chi:", e.people); add("Dove:", e.places);
    return chips.length ? '<div class="tags">' + chips.join("") + "</div>" : "";
  }
  function renderRecapScope(){
    var sel = $("#recapScope");
    if(!sel) return;
    var prev = sel.value;
    var bySession = {};
    diaryList().forEach(function(e){
      if(!bySession[e.session] || e.at > bySession[e.session])
        bySession[e.session] = e.at;
    });
    var sessions = Object.keys(bySession).sort(function(a, b){
      return bySession[b] - bySession[a];
    });
    sel.innerHTML = sessions.map(function(sn){
      return '<option value="' + esc(sn) + '">Sessione: ' + esc(sn) + "</option>";
    }).join("") + '<option value="__all__">Tutte le voci del diario</option>';
    if(prev && (prev === "__all__" || sessions.indexOf(prev) >= 0))
      sel.value = prev;
    else if(sessions.length) sel.value = sessions[0];
    else sel.value = "__all__";
  }
  function renderDiary(){
    var tab = $("#tab-diario");
    if(!tab) return;
    if(tab.hidden){ diaryDirty = true; return; }
    diaryDirty = false;
    var q = normText(($("#diarySearch") || {}).value || "");
    var all = sortedDiary();
    var shown = all.filter(function(e){ return diaryMatches(e, q); });
    var countEl = $("#diaryCount");
    if(countEl) countEl.textContent = q
      ? shown.length + " di " + all.length + " voci"
      : all.length + (all.length === 1 ? " voce" : " voci");
    var listEl = $("#diaryList");
    if(!listEl) return;
    if(!all.length){
      listEl.innerHTML = '<div class="diary-empty">Il diario è ancora vuoto. ' +
        "Scrivi la prima voce qui sopra: cosa è successo, chi avete incontrato, " +
        "quali fili restano aperti. A fine sessione, «Recap sessione» la trasforma " +
        "in un testo da mandare al gruppo.</div>";
    }else if(!shown.length){
      listEl.innerHTML = '<div class="diary-empty">Nessuna voce corrisponde alla ricerca. ' +
        "Prova con una parola diversa o svuota il campo di ricerca.</div>";
    }else{
      listEl.innerHTML = shown.map(function(e){
        return '<article class="diary-entry" data-diary-id="' + esc(e.id) + '">' +
          '<div class="meta"><span class="sess">' + esc(e.session) + "</span>" +
          "<time>" + esc(fmtDateShort(e.at)) + " · " + esc(fmtTime(e.at)) + "</time></div>" +
          '<p class="txt">' + esc(e.text) + "</p>" + tagChips(e) +
          '<div class="row">' +
          '<button type="button" class="btn small" data-diary-edit="' + esc(e.id) + '">Modifica</button>' +
          '<button type="button" class="btn small danger" data-diary-delete="' + esc(e.id) + '">Elimina</button>' +
          "</div></article>";
      }).join("");
    }
    renderRecapScope();
  }
  function setDiaryForm(e){
    $("#diarySession").value = e ? e.session : $("#diarySession").value;
    $("#diaryAt").value = toLocalInput(e ? e.at : Date.now());
    $("#diaryText").value = e ? e.text : "";
    $("#diaryTags").value = e ? e.tags : "";
    $("#diaryPeople").value = e ? e.people : "";
    $("#diaryPlaces").value = e ? e.places : "";
    $("#diaryAddBtn").textContent = e ? "Salva modifiche" : "Aggiungi al diario";
    $("#diaryCancelEditBtn").hidden = !e;
  }
  function cancelDiaryEdit(){
    editingId = null;
    setDiaryForm(null);
  }
  function submitDiary(){
    var text = $("#diaryText").value.trim();
    if(!text){
      showGlobalToast("Scrivi prima il testo della voce di diario.", true);
      $("#diaryText").focus();
      return;
    }
    var atVal = $("#diaryAt").value;
    var at = atVal ? new Date(atVal).getTime() : Date.now();
    if(!isFinite(at)){
      showGlobalToast("Data e ora non valide: controlla il campo data.", true);
      return;
    }
    var session = $("#diarySession").value.trim() ||
      ("Sessione del " + fmtDateShort(at));
    var data = {
      at: at, session: session.slice(0, 80), text: text.slice(0, 4000),
      tags: $("#diaryTags").value.trim().slice(0, 200),
      people: $("#diaryPeople").value.trim().slice(0, 200),
      places: $("#diaryPlaces").value.trim().slice(0, 200)
    };
    if(editingId){
      var entry = diaryList().filter(function(e){ return e.id === editingId; })[0];
      if(!entry){
        showGlobalToast("La voce da modificare non esiste più (forse eliminata da un'altra finestra).", true);
        cancelDiaryEdit(); renderDiary();
        return;
      }
      Object.assign(entry, data, { updatedAt: Date.now() });
      editingId = null;
      save(); renderDiary(); setDiaryForm(null);
      $("#diarySession").value = data.session;
      showGlobalToast("Voce di diario aggiornata.");
    }else{
      if(capReached(diaryList(), CAPS.diary, "voci di diario")) return;
      diaryList().push(Object.assign(
        { id: uid(), createdAt: Date.now(), updatedAt: Date.now() }, data));
      save(); renderDiary(); setDiaryForm(null);
      $("#diarySession").value = data.session;
      showGlobalToast("Voce aggiunta al diario (" + data.session + ").");
    }
  }
  function editDiaryEntry(id){
    var entry = diaryList().filter(function(e){ return e.id === id; })[0];
    if(!entry){
      showGlobalToast("Voce non trovata: aggiorno l'elenco.", true);
      renderDiary(); return;
    }
    editingId = id;
    setDiaryForm(entry);
    $("#diaryText").focus();
    $("#diaryForm").scrollIntoView({ behavior: "smooth", block: "start" });
  }
  function deleteDiaryEntry(id){
    var entry = diaryList().filter(function(e){ return e.id === id; })[0];
    if(!entry){ renderDiary(); return; }
    confirmDialog("Eliminare questa voce di diario?",
      "«" + entry.text.slice(0, 140) + (entry.text.length > 140 ? "…" : "") +
      "» (" + entry.session + ", " + fmtDateShort(entry.at) +
      ") verrà rimossa dal diario e dalla campagna.",
      "Elimina voce").then(function(ok){
        if(!ok) return;
        state.diary = diaryList().filter(function(e){ return e.id !== id; });
        if(editingId === id) cancelDiaryEdit();
        save(); renderDiary();
        showGlobalToast("Voce di diario eliminata.");
      });
  }

  /* ---------- recap ---------- */
  function buildRecapText(scope){
    var entries = diaryList().filter(function(e){
      return scope === "__all__" || e.session === scope;
    }).sort(function(a, b){ return a.at - b.at || a.createdAt - b.createdAt; });
    if(!entries.length) return null;
    var campaign = state.campaignName || "Campagna";
    var lines = [];
    lines.push("# Recap — " + campaign);
    if(scope !== "__all__") lines.push("Sessione: " + scope);
    var firstDay = fmtDate(entries[0].at);
    var lastDay = fmtDate(entries[entries.length - 1].at);
    lines.push("Data: " + (firstDay === lastDay ? firstDay
      : firstDay + " – " + lastDay));
    lines.push("");
    var currentSession = null;
    entries.forEach(function(e){
      if(scope === "__all__" && e.session !== currentSession){
        currentSession = e.session;
        lines.push("## " + currentSession + " (" + fmtDateShort(e.at) + ")");
      }
      var body = e.text.split(/\n+/).map(function(x){ return x.trim(); })
        .filter(Boolean).join("\n  ");
      lines.push("- **" + fmtTime(e.at) + "** " + body);
      var extra = [];
      if(e.people) extra.push("Personaggi: " + e.people);
      if(e.places) extra.push("Luoghi: " + e.places);
      if(e.tags) extra.push("Tag: " + e.tags);
      if(extra.length) lines.push("  " + extra.join(" · "));
    });
    /* Segreti fuori dal recap: è un testo da mandare al gruppo, quindi
       creature/personaggi nascosti o sotto nebbia non devono comparire
       né in iniziativa né dentro le etichette dei tiri (come nella
       vista giocatori). */
    function hiddenForPlayers(ent){
      if(!ent || ent.visible === false) return true;
      var tok = ent.token || {};
      return typeof pointFogged === "function" &&
        pointFogged({ x: tok.x, y: tok.y }, state.fog);
    }
    var hiddenNames = [], visibleNames = {};
    (Array.isArray(state.creatures) ? state.creatures : [])
      .concat(Array.isArray(state.characters) ? state.characters : [])
      .forEach(function(ent){
        if(!ent || !ent.name) return;
        if(hiddenForPlayers(ent)) hiddenNames.push(String(ent.name));
        else visibleNames[String(ent.name).toLowerCase()] = true;
      });
    hiddenNames = hiddenNames.filter(function(n, i){
      return n.trim() && hiddenNames.indexOf(n) === i &&
        !visibleNames[n.toLowerCase()];
    }).sort(function(a, b){ return b.length - a.length; });
    function anonymize(text){
      var out = String(text || "");
      hiddenNames.forEach(function(name){
        [name, name.split(" ")[0]].forEach(function(part){
          if(!part) return;
          var re = new RegExp("(^|[^A-Za-zÀ-ÿ0-9])" +
            part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") +
            "(?=[^A-Za-zÀ-ÿ0-9]|$)", "gi");
          out = out.replace(re, "$1Creatura nascosta");
        });
      });
      return out;
    }
    /* Tiri reali dalla cronologia, solo quelli delle date delle voci */
    var days = {};
    entries.forEach(function(e){
      var d = new Date(e.at);
      days[d.getFullYear() + "-" + d.getMonth() + "-" + d.getDate()] = true;
    });
    var rolls = (Array.isArray(state.history) ? state.history : [])
      .filter(function(h){
        if(!h || !isFinite(h.time)) return false;
        var d = new Date(h.time);
        return days[d.getFullYear() + "-" + d.getMonth() + "-" + d.getDate()];
      }).sort(function(a, b){ return a.time - b.time; });
    if(rolls.length){
      lines.push("", "## Tiri registrati");
      rolls.slice(0, 30).forEach(function(h){
        lines.push("- " + fmtTime(h.time) + " " +
          anonymize(h.label || h.formula || "Tiro") + ": **" + h.total + "**" +
          (h.formula && h.label ? " (" + h.formula + ")" : ""));
      });
      if(rolls.length > 30)
        lines.push("- …e altri " + (rolls.length - 30) + " tiri in cronologia.");
    }
    /* Iniziativa attuale, solo se c'è davvero qualcuno in lista e
       solo chi i giocatori possono vedere (nascosti e sotto nebbia
       restano fuori, come nella vista giocatori) */
    var init = state.initiative || {};
    if(Array.isArray(init.entries) && init.entries.length &&
       typeof sortedInitiative === "function"){
      var order = sortedInitiative().filter(function(en){
        if(en.charId && typeof findEntity === "function" &&
           hiddenForPlayers(findEntity("char", en.charId))) return false;
        if(en.creatureId && typeof findEntity === "function" &&
           hiddenForPlayers(findEntity("creature", en.creatureId)))
          return false;
        if(en.charId || en.creatureId) return true;
        return en.visible !== false;
      });
      if(order.length){
        lines.push("", "## Iniziativa attuale (round " + (init.round || 1) + ")");
        lines.push(order.map(function(en){
          return en.name + " (" + en.init + ")" +
            (en.id === init.activeId ? " ← turno attuale" : "");
        }).join(" · "));
      }
    }
    lines.push("", "— Recap generato con Braciere dal diario di campagna.");
    return lines.join("\n");
  }
  function recapOrToast(){
    var text = $("#recapText").value.trim();
    if(!text){
      showGlobalToast("Prima componi il recap con «Componi recap».", true);
      return null;
    }
    return $("#recapText").value;
  }

  /* ================= GENERATORI RAPIDI =================
     Tabelle originali e generiche in italiano, nessuna tabella di
     manuali: combinazioni libere, offline e istantanee. */
  var GEN = {};
  GEN.pngNames = {
    umano: { label: "Umano",
      first: ["Alba","Bruno","Celia","Dario","Elisa","Fabio","Greta","Ivo","Lina","Marco","Nora","Oreste","Paola","Renzo","Silvia","Tobia","Vera","Aldo","Bianca","Cesare","Dora","Enzo","Flora","Guido","Irene","Lauro","Marta","Nico","Olga","Piero","Rosa","Sandro","Tina","Ugo","Valeria","Zeno"],
      last: ["Alberini","Borghi","Campana","Del Fiume","Erbani","Fontana","Grimaldi","Lombardi","Marini","Neri","Orlandi","Pellegrini","Quercia","Rinaldi","Sartori","Taviani","Valenti","Zanetti","Barbieri","Colombo","De Luca","Ferraro","Galli","Leone","Moretti","Piras","Rossi","Serra"] },
    elfo: { label: "Elfo",
      first: ["Aeliana","Thalor","Sylvaris","Elaria","Fenwick","Lirien","Caelum","Aerin","Naivara","Soveliss","Ithilwen","Galadhor","Meriel","Thessaly","Arannis","Laucian","Qillathe","Rolen","Shanairra","Varis","Adrie","Berrian","Carric","Enna","Heian","Jelenneth","Keyleth","Leshanna"],
      last: ["Fogliargento","Lunachiara","Ventoverde","Albalunga","Stellabruna","Ruscodoro","Ombrafonda","Cieloserene","Boscoantico","Fiumechiaro","Ariafina","Nottefonda","Solealto","Pietraluce","Radiceviva","Cantovento","Lagofermo","Vetralta","Fiorinverno","Erediluna"] },
    nano: { label: "Nano",
      first: ["Dalin","Dagna","Fargrim","Gilda","Harbek","Kathra","Morgran","Runa","Gimbar","Vistra","Adrik","Baern","Diesa","Eberk","Falkrunn","Gardain","Hlin","Kildrak","Mardred","Orsik","Rangrim","Riswynn","Taklinn","Torbera","Traubon","Ulfgar","Veigr","Yurgunn"],
      last: ["Pietraforgia","Martelloforte","Barbabronzo","Scudofiero","Venaferro","Montanera","Fucinaviva","Granitobruno","Incudinealta","Carbonella","Sassofondo","Birrachiara","Gemmasegreta","Rocciafida","Torrebassa","Minieravecchia","Fiammacorta","Ottonero","Cavernabassa","Lingottopuro"] },
    halfling: { label: "Halfling",
      first: ["Alton","Bree","Cade","Daisy","Eldon","Finnan","Goldie","Hilda","Jasper","Kithri","Lyle","Milo","Nedda","Osborn","Perrin","Roscoe","Seraphina","Tansy","Wendel","Bella","Corrin","Euphemia","Nando","Lidda","Merric","Paela"],
      last: ["Sottocolle","Piedelesto","Melaoro","Tortadimiele","Verdprato","Boccabuona","Siepebassa","Ruscello","Fornodoro","Erbafresca","Campofiorito","Tanagemma","Bottondoro","Lunapiena","Pescaole","Fienilealto","Granoalto","Mirtilloblu","Ciliegia","Panfresco"] },
    gnomo: { label: "Gnomo",
      first: ["Alston","Breena","Cog","Donella","Eldon","Fonkin","Gerbo","Hlin","Jebeddo","Kellen","Lilli","Namfoodle","Orla","Pog","Quilla","Roon","Sella","Tana","Umpen","Vivi","Wrenn","Zanna","Boddynock","Caramip"],
      last: ["Ingranaggio","Mollaspirale","Lentepulita","Scintillante","Bulbonero","Tubofino","Cricchetto","Valvolina","Ramevivo","Soffietto","Pignone","Luccichio","Bussolotto","Fiammella","Rotellina","Spillodoro","Campanella","Vitebassa"] },
    mezzelfo: { label: "Mezzelfo", mix: ["umano", "elfo"] },
    mezzorco: { label: "Mezzorco",
      first: ["Ghorza","Murok","Sharga","Thokk","Urzoth","Vola","Dench","Feng","Gell","Henk","Imsh","Keth","Mhurren","Ront","Sutha","Karg","Ugarth","Yevelda","Baggi","Emen","Grumshka","Holga","Krusk","Lug","Mograth"],
      last: ["Zannaspezzata","Pugnoferro","Spaccascudi","Occhiorosso","Dentilunghi","Urlolungo","Sanguecaldo","Cicatrice","Famelica","Terrore","Spezzossa","Mascellaforte","Cuordipietra","Gridaforte","Zannabianca","Pelledura"] },
    tiefling: { label: "Tiefling",
      first: ["Akmenos","Bryseis","Damakos","Ekemon","Iados","Kairon","Leucis","Melech","Mordai","Nemeia","Orianna","Phelaia","Rieta","Skamos","Therai","Valeria","Zephyr","Anakis","Criella","Ezar","Kallista","Lerissa","Morthos","Nissa"],
      last: ["Speranza","Crepuscolo","Desiderio","Eclissi","Fiamma","Gioia","Maledizione","Notte","Oblio","Passione","Redenzione","Segreto","Tempesta","Vendetta","Virtù","Zolfo"] },
    dragonide: { label: "Dragonide",
      first: ["Arjhan","Balasar","Bharash","Donaar","Ghesh","Heskan","Kriv","Medrash","Mehen","Nadarr","Pandjed","Patrin","Rhogar","Shamash","Shedinn","Tarhun","Torinn","Akra","Biri","Daar","Farideh","Harann","Havilar","Jheri"],
      last: ["Scagliadoro","Alabronzo","Faucirosse","Artigliolungo","Crestanera","Soffiofreddo","Codaforte","Occhiambrati","Squamarame","Dentiserrati","Alaveloce","Cornoalto","Pellebronzo","Golaardente","Zannacurva","Spinaalta","Ventreargento","Crestafiamma","Linguaforca","Unghiaferro"] }
  };
  GEN.occupazioni = [
    "gestisce una locanda rumorosa vicino alla porta cittadina",
    "ripara armi e armature in una bottega che profuma di carbone",
    "vende erbe, rimedi e tisane al mercato del mattino",
    "fa la guardia notturna e conosce ogni vicolo del quartiere",
    "traghetta merci e passeggeri sul fiume, pioggia o sole",
    "cuce abiti per nobili e per chi vuole sembrarlo",
    "alleva cavalli e sa calmare qualsiasi animale spaventato",
    "scrive lettere e contratti per chi non sa scrivere",
    "pesca all'alba e vende il pescato prima di mezzogiorno",
    "fa il fabbro ferraio per le fattorie dei dintorni",
    "racconta storie nelle taverne in cambio di cena e alloggio",
    "coltiva un orto fuori le mura e baratta verdure con tutto",
    "lavora come manovale nelle cave e ha mani come pale",
    "tiene i conti di tre botteghe e di un piccolo tempio",
    "guida carovane lungo la strada maestra da vent'anni",
    "fa il becchino e tratta i morti con più rispetto dei vivi",
    "vende mappe, vere e presunte, a viaggiatori sprovveduti",
    "ripara tetti, grondaie e camini in tutto il borgo",
    "alleva api e vende miele, cera e idromele",
    "fa il calzolaio e riconosce le persone dalle suole",
    "sorveglia il magazzino del porto durante la notte",
    "insegna a leggere ai bambini del quartiere povero",
    "caccia selvaggina nei boschi e ne vende le pelli",
    "fa il vinaio e assaggia ogni botte prima di venderla",
    "ripara orologi, serrature e meccanismi delicati",
    "accompagna i pellegrini al santuario sulla collina",
    "tiene una piccola biblioteca di libri usati e proibiti",
    "fa il maniscalco e ferra anche i muli più testardi",
    "vende spezie arrivate da porti lontanissimi",
    "lavora la pietra per tombe, fontane e gradini",
    "fa il messo comunale e sa tutto di tutti",
    "gestisce i bagni pubblici e ascolta ogni pettegolezzo",
    "intaglia legno per mobili, giocattoli e protesi",
    "fa il birraio e difende la sua ricetta come un tesoro",
    "sorveglia le greggi sui pascoli alti con due cani enormi",
    "ripara reti e vele per i pescatori del molo",
    "fa il cerusico di quartiere: denti, tagli e febbri",
    "vende candele, lampade e olio per le lunghe notti",
    "accorda strumenti e suona alle feste di paese",
    "fa il conciatore e nessuno gli sta troppo vicino",
    "gestisce una scuderia di cambio per corrieri e viaggiatori",
    "raccoglie funghi, bacche e radici nei boschi vicini",
    "fa il guardiano del faro, o della torre di segnalazione",
    "dipinge insegne, ritratti e scene sacre su commissione"
  ];
  GEN.tratti = [
    "parla piano e costringe gli altri ad avvicinarsi per ascoltare",
    "ride sempre un attimo prima degli altri, anche senza motivo",
    "non guarda mai negli occhi chi non conosce bene",
    "ricorda i nomi di tutti, anche dopo un solo incontro",
    "tiene le mani sempre occupate: un coltello, una moneta, un nodo",
    "annuisce molto, ma decide tutto da solo",
    "è generoso fino a rimetterci, poi si lamenta per giorni",
    "sospetta di chiunque gli faccia un complimento",
    "cambia idea a metà frase e non se ne accorge",
    "cammina veloce e lascia gli altri indietro senza volerlo",
    "ha un proverbio per ogni situazione, spesso inventato sul momento",
    "non sopporta il silenzio e lo riempie di chiacchiere",
    "osserva le scarpe degli interlocutori prima del volto",
    "promette poco e mantiene tutto, con precisione ostinata",
    "si offende facilmente ma perdona in fretta",
    "parla degli animali come fossero colleghi di lavoro",
    "conta sempre le uscite di ogni stanza in cui entra",
    "ha la battuta pronta anche nei momenti peggiori",
    "è superstizioso: niente scale, specchi rotti o venerdì sfortunati",
    "tratta i nobili con cortesia gelida e i poveri con calore",
    "non beve mai davanti a estranei",
    "scrive tutto su un taccuino consumato che porta al collo",
    "fischietta quando è nervoso, e lo è spesso",
    "crede che ogni problema si risolva con un buon pasto",
    "è puntiglioso sui dettagli e distratto sulle cose importanti",
    "saluta tutti con un soprannome che inventa sul momento",
    "non dimentica un torto, ma nemmeno un favore",
    "parla in terza persona quando è stanco o ubriaco",
    "tiene sempre una via di fuga in mente, per abitudine",
    "è curioso come un bambino e prudente come un vecchio",
    "disprezza le armi ma ne conosce ogni modello",
    "ama le storie di mare pur non essendosi mai imbarcato",
    "si vanta di parenti importanti che nessuno ha mai visto",
    "è leale fino alla testardaggine con chi lo ha aiutato una volta",
    "misura le persone da come trattano i servitori",
    "ha paura del buio e lo nasconde molto male",
    "colleziona bottoni, chiavi o monete straniere",
    "non dice mai «non lo so»: inventa una risposta plausibile",
    "è mattiniero e giudica chi dorme fino a tardi",
    "tiene la parola data anche quando gli costa cara",
    "scherza sulla morte con chiunque, tranne che coi becchini",
    "è geloso delle proprie ricette, mappe o tecniche",
    "ascolta più di quanto parla, e ricorda tutto",
    "si commuove per le canzoni tristi e finge un raffreddore"
  ];
  GEN.dettagli = [
    "una cicatrice sottile attraversa il sopracciglio sinistro",
    "porta un anello di rame al pollice, troppo grande",
    "ha una macchia di inchiostro permanente sull'indice",
    "indossa sempre lo stesso mantello verde rattoppato",
    "gli manca un dente davanti e lo mostra ridendo",
    "porta i capelli raccolti con uno spago di cuoio",
    "ha occhi di due colori diversi",
    "zoppica appena, soprattutto quando è stanco",
    "porta una borsa piena di spaghi, chiodi e cose «utili»",
    "ha le unghie sempre pulite in modo maniacale",
    "profuma di lavanda, fumo o spezie a seconda dei giorni",
    "porta un ciondolo di legno intagliato a forma di pesce",
    "ha una voce sorprendentemente profonda per la sua corporatura",
    "tiene un fazzoletto ricamato sempre in mano",
    "ha tatuaggi sbiaditi sulle nocche delle dita",
    "porta stivali di ottima fattura, lucidati ogni sera",
    "ha una risata che si sente da tre stanze di distanza",
    "si morde il labbro quando riflette",
    "porta occhiali con una lente incrinata",
    "ha mani enormi e gesti delicatissimi",
    "indossa un cappello con una piuma sempre diversa",
    "ha una voglia a forma di stella sul collo",
    "parla con un accento della costa che cerca di nascondere",
    "porta una chiave antica al collo, senza serratura nota",
    "ha i capelli precocemente grigi sulle tempie",
    "tiene un coltellino per pulirsi le unghie mentre parla",
    "ha un orecchino d'argento a forma di luna",
    "indossa guanti anche d'estate, senza spiegare perché",
    "ha una postura militare che tradisce un passato da soldato",
    "porta sempre con sé un piccolo libro di preghiere o poesie",
    "ha le sopracciglia folte che si muovono mentre parla",
    "sorride di lato, come se sapesse qualcosa in più",
    "ha una macchia di vino sulla manica che non va mai via",
    "porta una cintura con troppe tasche, tutte piene",
    "ha calli da musicista sulle dita della mano sinistra",
    "si guarda spesso alle spalle quando cala il sole"
  ];
  GEN.segreti = [
    "deve una somma imbarazzante a un usuraio del porto",
    "ha nascosto una lettera mai spedita sotto il pavimento",
    "ogni tanto lascia cibo fuori dalla porta per qualcuno che non si fa vedere",
    "ha cambiato nome anni fa e spera che nessuno lo riconosca",
    "conosce un passaggio sotto le mura che usa per evitare le guardie",
    "ha promesso di sposare due persone in due città diverse",
    "tiene nascosto un piccolo tesoro per la vecchiaia, non ricorda bene dove",
    "sa chi ha rubato le offerte del tempio, ma non può dirlo",
    "scrive poesie d'amore che non ha mai mostrato a nessuno",
    "ha un fratello o una sorella di cui non parla mai",
    "ogni mese manda denaro a una famiglia lontana, in segreto",
    "ha visto qualcosa nel bosco che non riesce a spiegare",
    "finge di saper leggere meglio di quanto sappia davvero",
    "ha giurato di non tornare mai più in un certo luogo",
    "conserva la mappa di un tesoro probabilmente falso, ma ci spera",
    "sa aprire quasi ogni serratura del quartiere, per «emergenze»",
    "ha un debito d'onore con una persona molto pericolosa",
    "nasconde in cantina merci di contrabbando per un amico",
    "ha assistito a un delitto e ha taciuto per paura",
    "colleziona lettere di sconosciuti comprate al mercato",
    "ha un secondo lavoro notturno di cui nessuno sa nulla",
    "sogna spesso lo stesso luogo che non ha mai visitato",
    "ha rubato una volta sola, da giovane, e ci pensa ancora",
    "sa dove è sepolto qualcosa che molti cercano",
    "ha una relazione segreta con una persona di rango diverso",
    "finge un accento o un'origine per sembrare più importante",
    "tiene un diario cifrato con i pettegolezzi del quartiere",
    "ha promesso a un morente qualcosa che non ha mantenuto",
    "conosce il vero nome di una persona potente in città",
    "ogni anno, lo stesso giorno, sparisce per ventiquattr'ore",
    "ha nascosto un'arma di famiglia che non dovrebbe possedere",
    "sa imitare alla perfezione la voce del capitano delle guardie",
    "ha un figlio o una figlia in un'altra città, mai riconosciuto",
    "ha visto la mappa di un luogo che ufficialmente non esiste",
    "deve la vita a qualcuno che un giorno verrà a riscuotere",
    "tiene in soffitta un baule che non ha mai avuto il coraggio di aprire",
    "ha falsificato una volta un documento, e nessuno se n'è accorto",
    "conosce una parola d'ordine vecchia di anni, forse ancora valida",
    "ha paura che un vecchio amico torni a chiedere conto del passato",
    "nasconde una piccola fortuna in monete cucite nel materasso"
  ];
  GEN.frasi = [
    "«Al tavolo mio, nessuno resta a stomaco vuoto.»",
    "«Fidati, ma conta le monete due volte.»",
    "«Quella storia l'ho già sentita, e finiva male.»",
    "«Se cerchi guai, sei nel posto giusto: qui arrivano da soli.»",
    "«Io non ho visto niente, e intendo continuare così.»",
    "«Le mura ascoltano, amico mio. Le mura ascoltano sempre.»",
    "«Un buon affare lascia tutti un po' scontenti.»",
    "«Torna domani: oggi la fortuna è in ferie.»",
    "«Chi paga in anticipo, dorme tranquillo.»",
    "«Non è la pioggia il problema, è chi la porta.»",
    "«Ho visto cose che voi viaggiatori non immaginate.»",
    "«La strada maestra è sicura, dicono. Dicono tante cose.»",
    "«Se vuoi la verità, chiedila a chi non ha niente da perdere.»",
    "«Ogni porta chiusa nasconde qualcuno che ascolta.»",
    "«Bevi, mangia, e domani ne riparliamo da sobri.»",
    "«Il mio prezzo è questo. Il resto è teatro.»",
    "«Attento a chi ti offre aiuto gratis.»",
    "«Qui le notizie valgono più dell'oro, e durano meno.»",
    "«Non giudicare un borgo dalla sua taverna. O forse sì.»",
    "«Se senti campane a mezzanotte, non uscire.»",
    "«Ho un cugino che sa tutto. Peccato che menta sempre.»",
    "«La fretta è la madre delle trappole.»",
    "«Chi torna dalla cripta non è mai lo stesso.»",
    "«Dammi un nome e ti dirò chi lo cerca.»",
    "«Le promesse sono monete: alcune sono false.»",
    "«Stasera si beve, domani si decide chi aveva ragione.»",
    "«Non tutto ciò che luccica è oro. A volte è peggio.»",
    "«Se il fiume tace, sta preparando qualcosa.»"
  ];
  function genPng(speciesKey){
    var key = speciesKey;
    if(!key || key === "qualsiasi")
      key = pick(Object.keys(GEN.pngNames));
    var sp = GEN.pngNames[key] || GEN.pngNames.umano;
    var firstPool, lastPool, label = sp.label;
    if(sp.mix){
      firstPool = GEN.pngNames[sp.mix[0]].first.concat(GEN.pngNames[sp.mix[1]].first);
      lastPool = GEN.pngNames[sp.mix[0]].last.concat(GEN.pngNames[sp.mix[1]].last);
    }else{ firstPool = sp.first; lastPool = sp.last; }
    var name = pick(firstPool) + " " + pick(lastPool);
    var occ = pick(GEN.occupazioni), tratto = pick(GEN.tratti);
    var dettaglio = pick(GEN.dettagli), segreto = pick(GEN.segreti);
    var frase = pick(GEN.frasi);
    return {
      title: name + " — " + label,
      text: name + " — " + label + "\n" +
        "Occupazione: " + occ + ".\n" +
        "Tratto: " + tratto + ".\n" +
        "Dettaglio: " + dettaglio + ".\n" +
        "Segreto leggero (DM): " + segreto + ".\n" +
        "Frase tipica: " + frase,
      npc: { name:name, role:occ, attitude:"neutrale",
             look:label + ". " + dettaglio + ".",
             tell:tratto, secret:segreto + ".", phrases:frase,
             want:"", leva:"", notes:"Generato dai generatori rapidi." }
    };
  }

  GEN.contenitori = [
    "in una cassa di legno rinforzata con bande di ferro",
    "in un sacco di tela nascosto sotto assi smosse",
    "in un cofanetto laccato con la serratura forzata",
    "in una borsa di cuoio appesa a una cintura",
    "dietro una pietra allentata del muro",
    "in un barile sigillato con cera e spago",
    "in una nicchia coperta da una tenda polverosa",
    "sotto il materasso di paglia di una branda",
    "in un vaso di terracotta sigillato con argilla",
    "in un forziere basso, pesante più del previsto",
    "avvolto in panni oliati dentro una fessura della roccia",
    "in uno zaino abbandonato, ancora chiuso",
    "in una scatola di latta sotto le radici di un albero",
    "in un tubo di cuoio da messaggero, sigillato",
    "in una tasca segreta cucita in un mantello",
    "in un'urna funeraria dall'aspetto innocente"
  ];
  GEN.oggettiComuni = [
    "una corda di canapa da 15 metri, ben arrotolata",
    "tre torce e un acciarino in una custodia di cuoio",
    "una borraccia di cuoio piena d'acqua fresca",
    "razioni da viaggio per due giorni, ancora buone",
    "un rampino di ferro con corda sottile",
    "una coperta di lana pesante, pulita",
    "una lanterna a olio con olio per una notte",
    "dieci chiodi di ferro e un martelletto",
    "un piede di porco corto e robusto",
    "una bussola di ottone che punta quasi sempre a nord",
    "un kit da guaritore con bende e unguenti",
    "una fiala di antidoto comune, etichetta sbiadita",
    "un paio di manette di ferro con chiave",
    "un sacchetto di biglie d'acciaio",
    "una campanella d'argento dal suono limpido",
    "gesso, carbone e un pezzo di ardesia",
    "una rete da pesca leggera, riparata di fresco",
    "un amo, filo e piombi per pescare",
    "un piccolo specchio d'acciaio lucido",
    "una fiasca di vino discreto, tappo sigillato",
    "una forma di formaggio stagionato avvolta in tela",
    "un coltello da caccia di buona fattura",
    "una trappola per animali di taglia media",
    "un flauto di legno intagliato a mano",
    "dadi da gioco d'osso, uno è leggermente truccato",
    "un mazzo di carte consumate con figure dipinte",
    "una pergamena bianca e una boccetta d'inchiostro",
    "un sigillo di cera e un anello con stemma ignoto",
    "una chiave di ferro senza serratura nota",
    "un paio di stivali di ricambio, quasi nuovi",
    "una mantella cerata contro la pioggia",
    "un sacchetto di sale e spezie da cucina",
    "una fune di seta leggera, 10 metri",
    "una scatola di fiammiferi alchemici (dieci)",
    "un rampino pieghevole da scalatore",
    "una tenda leggera per due persone",
    "un libro di ricette regionali, molto annotato",
    "una mappa locale disegnata a mano, abbastanza precisa",
    "un fischietto d'osso che imita il verso di un uccello",
    "una bottiglia di liquore forte, metà piena"
  ];
  GEN.curiosita = [
    "una moneta antica con un volto che nessuno riconosce",
    "un dente enorme, forse di drago, forse di balena",
    "una chiave di cristallo che non apre nulla di noto",
    "un ritratto in miniatura di una persona sconosciuta",
    "una lettera d'amore mai spedita, firma illeggibile",
    "un carillon che suona una ninna nanna stonata",
    "una pietra levigata che resta tiepida al tatto",
    "un occhio di vetro perfettamente realistico",
    "una piuma iridescente lunga quanto un braccio",
    "un dado a venti facce con simboli invece di numeri",
    "una bottiglia con dentro una nave in miniatura",
    "un medaglione con due ritratti che si guardano",
    "una mappa del tesoro palesemente falsa, ma ben disegnata",
    "un guanto sinistro di velluto, ricamato in oro",
    "una campana senza batacchio che vibra da sola a volte",
    "un seme grande come un pugno, duro come pietra",
    "una maschera di legno con un'espressione ambigua",
    "un orologio da tasca fermo sempre alla stessa ora",
    "una fiala di sabbia nera che si muove da sola",
    "un anello di legno con incise parole in una lingua morta",
    "una conchiglia che sussurra frasi incomprensibili",
    "un teschio di corvo con una gemma incastonata",
    "una candela che non si consuma mai del tutto",
    "un libricino di barzellette pessime, molto amato",
    "una statuetta di un dio dimenticato, occhi di vetro",
    "un fazzoletto con iniziali ricamate e macchie di vino",
    "una bussola che punta verso la persona più vicina",
    "un paio di occhiali con lenti di colore diverso",
    "una scatola musicale che suona solo di notte",
    "un frammento di specchio che riflette con un attimo di ritardo",
    "una chiave d'osso intagliata con grande cura",
    "un uovo di pietra con venature dorate",
    "una pergamena con una poesia incompiuta e bellissima",
    "un sigillo di una casata estinta da secoli",
    "una moneta che cade sempre dalla stessa parte",
    "un piccolo arazzo con una scena che cambia nei dettagli"
  ];
  GEN.magiciMinori = [
    "una pozione di guarigione minore, dal sapore di ciliegia",
    "una pozione che rende la voce profonda e solenne per un'ora",
    "una pergamena con un incantesimo minore di luce",
    "un anello che si scalda quando un veleno è vicino",
    "una pietra che brilla debolmente al buio, a comando",
    "un mantello che resta asciutto anche sotto la pioggia battente",
    "stivali che non lasciano impronte sulla neve fresca",
    "una borraccia che mantiene l'acqua sempre fresca",
    "un cucchiaio che rende commestibile quasi ogni zuppa",
    "una candela che arde con fiamma blu e non si spegne al vento",
    "un guanto che riscalda la mano anche nel gelo",
    "una corda che si annoda e si snoda a comando vocale",
    "un amuleto che fa sognare luoghi mai visitati",
    "una fiala di olio che rende una lama luminosa per un'ora",
    "un cappello che cambia colore secondo l'umore di chi lo porta",
    "una chiave che si adatta a una sola serratura, una sola volta",
    "un libro le cui pagine si voltano da sole alla luce della luna",
    "una campanella che suona solo se chi la tocca mente",
    "un paio di lenti che rivelano impronte recenti sul terreno",
    "una pietra focaia che accende anche legna umida",
    "un flauto che calma gli animali domestici vicini",
    "una borsa che conserva il cibo fresco per giorni",
    "un anello che lascia un'impronta luminosa temporanea sulle superfici",
    "una pergamena con un incantesimo minore di riparazione",
    "una pozione che fa crescere barba o capelli per un giorno",
    "un medaglione che indica la direzione dell'acqua più vicina",
    "una spilla che tiene insieme anche i tessuti più strappati",
    "un dado che rotola sempre verso il numero scelto, una volta al giorno",
    "una lanterna la cui luce non attira gli insetti",
    "un paio di guanti che proteggono da spine e schegge",
    "una pietra che ripete l'ultima frase udita, una volta",
    "un ombrello che devia anche frecce leggere, a volte",
    "una fiala di polvere che rivela impronte invisibili",
    "un anello che permette di sussurrare a chi è dall'altra parte della stanza",
    "una sciarpa che profuma sempre di erbe di montagna",
    "un coltellino che taglia corde e nodi come fossero burro"
  ];
  GEN.gemme = [
    "un'agata striata", "un quarzo rosa", "una tormalina verde",
    "un granato rosso scuro", "un'ametista viola", "una perla di fiume",
    "un topazio giallo", "un lapislazzuli blu profondo", "una giada verde pallido",
    "un opale lattiginoso", "uno smeraldo piccolo ma limpido",
    "un rubino tagliato a goccia", "uno zaffiro azzurro", "un diamante grezzo",
    "una corniola aranciata", "un occhio di tigre", "una turchese venata",
    "un berillo dorato", "una malachite a bande", "un cristallo di rocca purissimo"
  ];
  function fmtNum(n){
    return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  }
  function genBottino(fascia){
    var conf = {
      "1-4":   { label: "livelli 1–4",   coins: [["rame", 15, 90], ["argento", 5, 45], ["oro", 2, 28]],
                 gemChance: 20, gemValue: [10, 50], magicChance: 25, magicMax: 1, common: 2 },
      "5-10":  { label: "livelli 5–10",  coins: [["argento", 20, 130], ["oro", 30, 190], ["platino", 1, 9]],
                 gemChance: 45, gemValue: [50, 150], magicChance: 50, magicMax: 1, common: 2 },
      "11-16": { label: "livelli 11–16", coins: [["oro", 180, 950], ["platino", 6, 65]],
                 gemChance: 70, gemValue: [150, 500], magicChance: 75, magicMax: 2, common: 1 },
      "17-20": { label: "livelli 17–20", coins: [["oro", 900, 4200], ["platino", 45, 260]],
                 gemChance: 90, gemValue: [500, 1500], magicChance: 90, magicMax: 2, common: 1 }
    }[fascia] || null;
    if(!conf) conf = { label: "livelli 1–4", coins: [["oro", 2, 28]],
      gemChance: 20, gemValue: [10, 50], magicChance: 25, magicMax: 1, common: 2 };
    var lines = [];
    lines.push("Bottino (" + conf.label + ") — spunto, non tabella ufficiale");
    lines.push("Si trova " + pick(GEN.contenitori) + ".");
    var coinParts = conf.coins.filter(function(){ return chance(85); })
      .map(function(c){ return fmtNum(randInt(c[1], c[2])) + " monete d" +
        (c[0] === "oro" || c[0] === "argento" ? "'" : "i ") + c[0]; });
    if(!coinParts.length)
      coinParts.push(fmtNum(randInt(conf.coins[0][1], conf.coins[0][2])) +
        " monete di " + conf.coins[0][0]);
    lines.push("• Monete: " + coinParts.join(", ") + ".");
    if(chance(conf.gemChance)){
      var gems = pickDistinct(GEN.gemme, randInt(1, 3));
      lines.push("• Gemme: " + gems.join(", ") + " (circa " +
        fmtNum(randInt(conf.gemValue[0], conf.gemValue[1])) + " mo l'una).");
    }
    pickDistinct(GEN.oggettiComuni, conf.common).forEach(function(o){
      lines.push("• " + o.charAt(0).toUpperCase() + o.slice(1) + ".");
    });
    if(chance(55))
      lines.push("• Curiosità: " + pick(GEN.curiosita) + ".");
    if(chance(conf.magicChance)){
      pickDistinct(GEN.magiciMinori,
        conf.magicMax > 1 && chance(45) ? 2 : 1).forEach(function(o){
        lines.push("• Oggetto magico minore: " + o + ".");
      });
    }
    /* un oggetto vero dal catalogo 5.0 (179), rarita' per fascia:
       si mette in Negozio/bottino col suo nome (prezzo dal catalogo) */
    var catalogo = (window.__braciereContenuti50 || {}).oggetti || [];
    var raritaFascia = { "1-4": ["comune"],
      "5-10": ["comune", "non comune"], "11-16": ["non comune", "raro"],
      "17-20": ["raro", "molto raro", "leggendario"] }[fascia] || ["comune"];
    var pool = catalogo.filter(function(o){
      return raritaFascia.indexOf(o.rarita) >= 0; });
    if(pool.length){
      var trovato = pick(pool);
      lines.push("• Dal catalogo: " + trovato.name + " (" +
        trovato.categoria + ", " + trovato.rarita + ", circa " +
        fmtNum(trovato.price) + " mo" +
        (trovato.tema === "cyberpunk" ? ", cyberpunk" : "") + ").");
    }
    return { title: lines[0], text: lines.join("\n") };
  }

  GEN.diceriaNomi = ["il vecchio Tobia","la vedova Serra","un mercante di passaggio","il capitano delle guardie","la figlia del mugnaio","un pellegrino senza nome","il becchino","la locandiera","un ragazzo delle stalle","la guaritrice del quartiere","un ex soldato","la tessitrice cieca","il notaio","un pescatore ubriaco","la sorella del fabbro","un viandante incappucciato"];
  GEN.diceriaLuoghi = ["la vecchia torre","il mulino abbandonato","la cripta sotto il tempio","il ponte di pietra","la foresta a nord","il porto vecchio","la casa con le imposte verdi","il cimitero nuovo","la grotta del fiume","il mercato coperto","la rocca in rovina","il pozzo della piazza","la cantina della locanda","il faro spento","la miniera chiusa","il giardino del governatore"];
  GEN.diceriaOggetti = ["una chiave d'argento","un medaglione con un occhio inciso","una mappa disegnata su pelle","una campana che suona da sola","un anello con una pietra nera","una lettera sigillata con cera rossa","un libro che nessuno riesce ad aprire","una spada arrugginita con l'elsa d'oro","un uovo di pietra","una lanterna sempre accesa","un corno da caccia antico","una moneta che non si può spendere"];
  GEN.diceriaBestie = ["un lupo grande come un cavallo","un corvo che parla con voce umana","un serpente bianco lungo tre metri","un cinghiale con zanne d'avorio","una volpe con nove code","un ragno grande come un cane","un cervo con corna di cristallo","un gatto nero che segue i viandanti","un'ombra che cammina controvento","un pesce con denti da lupo"];
  GEN.dicerie = [
    "Dicono che {nome} abbia trovato {oggetto} vicino a {luogo}, e da allora non dorma più tranquillo.",
    "Si vocifera che di notte, intorno a {luogo}, si aggiri {bestia}. Chi l'ha vista non ne parla volentieri.",
    "Pare che {nome} nasconda qualcosa in {luogo}: ci va sempre a mezzanotte e torna con le mani vuote, ma gli stivali pieni di fango.",
    "In taverna giurano che {oggetto} sia sepolto da qualche parte vicino a {luogo}, e che già tre gruppi lo abbiano cercato.",
    "Dicono che {nome} abbia fatto un patto con qualcuno incontrato a {luogo}. Da allora gli affari gli vanno fin troppo bene.",
    "Si dice che le campane suonino da sole quando qualcuno si avvicina a {luogo} con cattive intenzioni.",
    "Pare che {bestia} protegga un tesoro vicino a {luogo}, o forse protegge noi da quel tesoro.",
    "Voci dal mercato: {nome} sta comprando in segreto tutte le case intorno a {luogo}. Perché, nessuno lo sa.",
    "Dicono che chi dorme una notte a {luogo} sogni la propria morte, in dettaglio.",
    "Si mormora che {oggetto} sia stato rubato la settimana scorsa, e che il ladro si nasconda proprio a {luogo}.",
    "Pare che {nome} non invecchi da anni. Guardalo bene, la prossima volta che lo vedi.",
    "Dicono che sotto {luogo} ci sia una stanza murata, e che da dentro si senta bussare, ogni tanto.",
    "Si vocifera che un gruppo di avventurieri sia entrato a {luogo} il mese scorso. Sono usciti in meno di quanti sono entrati.",
    "Pare che {nome} sappia il vero nome di chi comanda in città, e che questo gli dia un potere enorme.",
    "Dicono che {bestia} appaia solo a chi sta per ricevere una brutta notizia.",
    "In giro si dice che l'acqua di {luogo} guarisca ogni male, ma che il prezzo non sia in monete.",
    "Si mormora che {nome} riceva lettere senza mittente, sempre lo stesso giorno del mese.",
    "Pare che a {luogo} il tempo scorra diversamente: chi ci entra per un'ora, fuori ne trova passate tre.",
    "Dicono che {oggetto} porti fortuna a chi lo tiene e sventura a chi lo perde.",
    "Si dice che il governatore abbia ordinato di sorvegliare {luogo} di notte, ma le guardie si rifiutano di andarci.",
    "Pare che {nome} abbia venduto la stessa casa a tre compratori diversi, e tutti e tre ci abitino senza saperlo.",
    "Voci dal porto: una nave senza equipaggio è stata vista vicino a {luogo}, con le vele spiegate e nessuno al timone.",
    "Dicono che chi pronuncia tre volte un certo nome davanti a {luogo} riceva una risposta. Non sempre gradita.",
    "Si vocifera che {bestia} sia in realtà una persona trasformata, e che cerchi qualcuno che la liberi.",
    "Pare che {nome} tenga un registro di tutti i debiti, i segreti e le promesse della città.",
    "Dicono che a {luogo} sia sepolto un eroe con la sua spada, e che la spada canti quando un pericolo si avvicina.",
    "Si mormora che le luci che si vedono a {luogo} non siano di questo mondo, e che seguirle sia un pessimo affare.",
    "Pare che {oggetto} valga una fortuna per un collezionista della capitale, che lo cerca da anni.",
    "Dicono che {nome} abbia rifiutato un'offerta enorme per vendere la sua attività. Qualcosa non torna.",
    "Si dice che quest'anno il raccolto vicino a {luogo} sia stato abbondante in modo innaturale, e che qualcuno ne pagherà il prezzo."
  ];
  GEN.diceriaCode = [
    "Chi l'ha raccontata giura di averlo visto con i propri occhi.",
    "Naturalmente, nessuno sa chi l'abbia detto per primo.",
    "La versione cambia a ogni taverna, ma il succo resta quello.",
    "Se chiedi in giro, metà della gente ride e metà abbassa la voce.",
    "Potrebbe essere una bugia, ma le bugie così dettagliate di solito nascondono qualcosa.",
    "Un tizio ha offerto monete d'oro per saperne di più, e nessuno ha accettato.",
    "Le guardie dicono di non preoccuparsi, il che preoccupa tutti.",
    "Chi ne sa di più, stranamente, non vuole parlarne.",
    "È la terza volta questa settimana che la sento raccontare.",
    "Forse è solo una storia per spaventare i bambini. Forse."
  ];
  function fillTemplate(tpl, pools){
    return tpl.replace(/\{(\w+)\}/g, function(m, k){
      return pools[k] ? pick(pools[k]) : m;
    });
  }
  function genDiceria(contesto){
    var dove = {
      taverna: "Diceria di taverna", mercato: "Voce di mercato",
      porto: "Voce dal porto", tempio: "Mormorio al tempio",
      strada: "Voce dalla strada"
    }[contesto] || "Diceria";
    var text = fillTemplate(pick(GEN.dicerie), {
      nome: GEN.diceriaNomi, luogo: GEN.diceriaLuoghi,
      oggetto: GEN.diceriaOggetti, bestia: GEN.diceriaBestie
    });
    if(chance(65)) text += " " + pick(GEN.diceriaCode);
    return { title: dove, text: dove + "\n«" + text + "»" };
  }

  GEN.ganciCommittenti = [
    "la locandiera più rispettata del borgo","un mercante in difficoltà",
    "il capitano delle guardie","una vedova determinata","il sacerdote del tempio locale",
    "un giovane nobile in disgrazia","la gilda dei carrettieri","un vecchio avventuriero in pensione",
    "la sindaca del villaggio","un alchimista eccentrico","il capo dei pescatori",
    "una madre preoccupata","un collezionista di antichità","il mugnaio del fiume",
    "una spia in incognito","il guardiano del faro"
  ];
  GEN.ganciLuoghi = [
    "le rovine sulla collina","la miniera abbandonata","il bosco dei lupi",
    "la torre del mago scomparso","le fogne sotto il mercato","il relitto sulla scogliera",
    "la cripta di famiglia","il villaggio vicino, da giorni senza notizie",
    "la grotta dietro la cascata","il passo di montagna bloccato",
    "la casa disabitata in fondo alla via","il tempio sommerso nel lago",
    "la fortezza diroccata","le paludi a sud","il cimitero vecchio","la fattoria isolata"
  ];
  GEN.ganciOggetti = [
    "un medaglione di famiglia","una lettera compromettente","un registro contabile",
    "una chiave antica","un carico di merci preziose","una reliquia minore",
    "una mappa incompleta","un anello con sigillo","un libro proibito",
    "una spada cerimoniale","un uovo raro","una pozione insostituibile"
  ];
  GEN.ganciComplicazioni = [
    "qualcun altro sta cercando la stessa cosa, e ha meno scrupoli",
    "la persona da aiutare non vuole essere aiutata",
    "il committente ha omesso un dettaglio importante",
    "il luogo è sorvegliato, ma non si sa da chi",
    "c'è una scadenza precisa e il tempo stringe",
    "un rivale offre il doppio per far fallire l'impresa",
    "la strada è interrotta e serve un percorso alternativo",
    "chi ha le informazioni chiede un favore in cambio",
    "le autorità locali non devono sapere nulla",
    "qualcosa nel luogo si è svegliato di recente",
    "un membro del gruppo ha un legame personale con la faccenda",
    "la ricompensa è reale, ma pagata in modo inusuale"
  ];
  GEN.ganciRicompense = [
    "una borsa di monete d'oro, metà in anticipo",
    "un favore importante da riscuotere in futuro",
    "vitto, alloggio e informazioni per un mese",
    "un oggetto utile scelto dal magazzino del committente",
    "la gratitudine pubblica e una buona reputazione in città",
    "una mappa di un luogo che vale la pena esplorare",
    "un cavallo sano e ben addestrato per ciascuno",
    "l'accesso a una biblioteca o a un archivio riservato",
    "monete, più tutto ciò che troverete sul posto",
    "un debito cancellato e una porta sempre aperta"
  ];
  GEN.ganciScadenze = [
    "entro tre giorni","prima della prossima luna piena","entro la fine della settimana",
    "prima che arrivi la carovana","entro domani sera","prima della festa del raccolto",
    "entro dieci giorni","prima che il fiume si alzi"
  ];
  GEN.ganci = {
    classico: [
      "{committente} chiede di recuperare {oggetto} da {luogo}, dove nessuno osa più entrare.",
      "Una carovana è scomparsa sulla strada per {luogo}: {committente} offre una ricompensa a chi la ritrova.",
      "{committente} ha bisogno di una scorta affidabile fino a {luogo}, e la strada non è sicura come una volta.",
      "Qualcosa terrorizza chi vive vicino a {luogo}: {committente} chiede di scoprire cosa, e di fermarlo.",
      "{committente} vuole che {oggetto} venga consegnato a {luogo} senza fare domande.",
      "Da {luogo} arrivano segnali di fumo da due giorni: {committente} chiede di andare a vedere.",
      "{committente} cerca chi esplori {luogo} e riferisca cosa c'è dentro, mappa alla mano.",
      "Un gruppo di banditi ha preso {oggetto} e si è rifugiato verso {luogo}: {committente} vuole indietro ciò che è suo."
    ],
    mistero: [
      "{committente} ha ricevuto {oggetto} da uno sconosciuto, con un biglietto: «Non aprirlo prima della luna piena».",
      "A {luogo} le persone dimenticano intere giornate: {committente} vuole capire perché.",
      "{committente} giura di aver visto se stesso entrare a {luogo}, la settimana scorsa.",
      "Ogni notte, a {luogo}, qualcuno lascia {oggetto} sulla soglia e sparisce prima dell'alba.",
      "{committente} ha trovato una stanza nella propria casa che non ricordava esistesse, e dentro c'era {oggetto}.",
      "Le campane di {luogo} suonano a orari impossibili: {committente} chiede di indagare senza dare nell'occhio.",
      "{committente} riceve lettere firmate da una persona morta anni fa, con dettagli che solo lei poteva conoscere.",
      "A {luogo} tutti raccontano la stessa storia, parola per parola, come se l'avessero imparata a memoria."
    ],
    oscuro: [
      "{committente} chiede di sigillare di nuovo {luogo}, prima che ciò che vi dorme si svegli del tutto.",
      "A {luogo} i morti non riposano: {committente} vuole sapere chi li ha disturbati, e perché.",
      "{committente} ha fatto un patto anni fa e ora il conto è arrivato: serve aiuto per non pagarlo in prima persona.",
      "Chi entra a {luogo} torna cambiato: {committente} chiede di scoprire cosa succede là dentro.",
      "{oggetto} è stato rubato da {luogo}, e da allora le notti sono diventate più lunghe.",
      "{committente} sussurra che a {luogo} si celebri un rito che non dovrebbe esistere più.",
      "Un bambino del villaggio disegna sempre {luogo}, pur non esserci mai stato: {committente} è terrorizzato.",
      "{committente} vuole distruggere {oggetto} prima che qualcuno lo usi, ma non osa toccarlo."
    ],
    umoristico: [
      "{committente} ha perso {oggetto} a {luogo} e offre una ricompensa sproporzionata: è una questione d'onore, dice.",
      "A {luogo} un animale domestico molto viziato è scappato: {committente} lo rivuole, vivo e possibilmente umiliato.",
      "{committente} deve vincere una scommessa assurda che coinvolge {luogo} e {oggetto}.",
      "Due famiglie si contendono {oggetto} da generazioni: {committente} chiede una soluzione che non faccia arrabbiare nessuno, o tutti allo stesso modo.",
      "{committente} ha organizzato una festa a {luogo} e ha invitato, per errore, anche i suoi peggiori nemici.",
      "A {luogo} un fantasma molto educato chiede da anni di essere sfrattato con le buone maniere.",
      "{committente} giura che {oggetto} gli parla, ma solo quando è solo e un po' ubriaco.",
      "Il villaggio vicino a {luogo} ha eletto sindaco un caprone: {committente} chiede di gestire la diplomazia."
    ]
  };
  function genGancio(tono){
    var list = GEN.ganci[tono] || GEN.ganci.classico;
    var label = { classico: "Gancio classico", mistero: "Gancio di mistero",
      oscuro: "Gancio oscuro", umoristico: "Gancio umoristico" }[tono] || "Gancio";
    var text = fillTemplate(pick(list), {
      committente: GEN.ganciCommittenti, luogo: GEN.ganciLuoghi,
      oggetto: GEN.ganciOggetti
    });
    text = text.charAt(0).toUpperCase() + text.slice(1);
    return { title: label, text: label + "\n" + text + "\n" +
      "Complicazione: " + pick(GEN.ganciComplicazioni) + ".\n" +
      "Ricompensa: " + pick(GEN.ganciRicompense) + ".\n" +
      "Scadenza: " + pick(GEN.ganciScadenze) + "." };
  }

  GEN.animaliM = ["Cinghiale","Corvo","Lupo","Orso","Cervo","Falco","Tasso","Gufo","Drago","Grifone","Leone","Toro","Cavallo","Pipistrello","Serpente","Gallo","Caprone","Cane","Gatto","Topo"];
  GEN.animaliF = ["Volpe","Civetta","Lupa","Orsa","Cerva","Aquila","Lontra","Rondine","Vipera","Capra","Mucca","Giumenta","Farfalla","Ape","Lepre","Trota","Cornacchia","Talpa","Faina","Marmotta"];
  GEN.oggettiM = ["Calice","Faro","Mulino","Ponte","Scudo","Elmo","Martello","Compasso","Lanternino","Boccale","Tamburo","Violino","Specchio","Chiavistello","Pozzo","Forno","Aratro","Remo","Vessillo","Sigillo"];
  GEN.oggettiF = ["Campana","Chiave","Spada","Lanterna","Botte","Ruota","Ancora","Stella","Luna","Candela","Bussola","Torre","Porta","Scala","Vela","Corona","Piuma","Rosa","Quercia","Fontana"];
  GEN.aggettivi = [["Dorato","Dorata"],["Stanco","Stanca"],["Allegro","Allegra"],["Zoppo","Zoppa"],["Saggio","Saggia"],["Bagnato","Bagnata"],["Fumante","Fumante"],["Dormiente","Dormiente"],["Cantante","Cantante"],["Errante","Errante"],["Spezzato","Spezzata"],["Luminoso","Luminosa"],["Segreto","Segreta"],["Antico","Antica"],["Perduto","Perduta"],["Silenzioso","Silenziosa"],["Ridente","Ridente"],["Viaggiante","Viaggiante"],["Nascosto","Nascosta"],["Argentato","Argentata"],["Bruciato","Bruciata"],["Gentile","Gentile"],["Selvatico","Selvatica"],["Tranquillo","Tranquilla"],["Vagabondo","Vagabonda"],["Affamato","Affamata"],["Sonoro","Sonora"],["Paziente","Paziente"]];
  GEN.figure = [["Vedova","Dalla"],["Mugnaio","Dal"],["Fabbro","Dal"],["Pellegrino","Dal"],["Guardia","Dalla"],["Monaco","Dal"],["Strega","Dalla"],["Capitano","Dal"],["Becchino","Dal"],["Viandante","Dal"],["Pescatore","Dal"],["Contadina","Dalla"],["Soldato","Dal"],["Mercante","Dal"],["Erborista","Dall'"],["Carrettiere","Dal"],["Cantastorie","Dal"],["Guardiano","Dal"],["Ostessa","Dall'"],["Cacciatore","Dal"]];
  GEN.borgoPre = ["Castel","Monte","Ponte","Val","Rocca","Borgo","Torre","San","Santa","Villa"];
  GEN.borgoPost = ["fiorito","alto","basso","nuovo","vecchio","sul fiume","delle querce","dei lupi","del ponte","delle vigne","del mulino","delle nebbie","del sole","della luna","dei pastori","delle acque","del vento","delle pietre","del guado","delle rose"];
  GEN.rovinePre = ["Rovine di","Cripta di","Torre","Sepolcro del","Santuario di","Fortezza di","Tempio di","Caverna del","Palazzo di","Città perduta di"];
  GEN.rovineNomi = ["Aldorath","Vesskar","Miralune","Thandor","Ossavia","Kelmaris","Druvane","Ithilmar","Gorgath","Selvaris","Umbrafonda","Khaldun","Vesperia","Torvane","Ashkar","Lunaris","Morvain","Eldoria","Sarkath","Velmaris"];
  GEN.luogoDettagli = [
    "l'insegna è dipinta a mano e scricchiola al vento",
    "c'è sempre odore di pane caldo, a qualsiasi ora",
    "il proprietario ricorda le ordinazioni di tutti i clienti abituali",
    "un gatto dorme sul bancone e nessuno osa spostarlo",
    "le pareti sono coperte di mappe, ritratti e avvisi ingialliti",
    "si paga anche in notizie, se sono buone",
    "il camino è acceso anche d'estate, per principio",
    "c'è un tavolo d'angolo che nessuno occupa mai, per superstizione",
    "la clientela è mista: mercanti, guardie e gente che non dice il nome",
    "una scala stretta porta a stanze pulite e sorprendentemente silenziose",
    "il pozzo nel cortile ha una leggenda tutta sua",
    "di sera qualcuno suona uno strumento e gli altri cantano piano",
    "le finestre danno sul fiume e la vista vale il prezzo",
    "c'è una bacheca con richieste di lavoro, smarrimenti e scommesse",
    "il pavimento scricchiola in un punto preciso, tutti lo sanno",
    "una vecchia armatura sta in un angolo, lucidata ogni settimana",
    "si vocifera che la cantina abbia una porta che non dovrebbe esserci",
    "i prezzi sono onesti e le porzioni generose",
    "un cane enorme sorveglia l'ingresso e decide chi è simpatico",
    "le travi del soffitto portano incise date e iniziali di secoli",
    "c'è sempre una partita a dadi in corso, con regole locali",
    "il giardino sul retro è curato con amore maniacale",
    "una campanella suona quando entra qualcuno con cattive intenzioni, dicono",
    "la cucina è famosa per uno stufato che nessuno sa replicare",
    "di notte si sente il fiume, o il mare, a seconda del vento",
    "un ritratto sopra il camino sembra seguire gli ospiti con lo sguardo",
    "le stanze hanno nomi invece di numeri, e nessuno li ricorda tutti",
    "c'è un libro degli ospiti pieno di firme curiose e avvertimenti"
  ];
  GEN.luogoVoci = [
    "voce locale: chi ci dorme una notte sogna un luogo mai visto",
    "voce locale: il proprietario sa più di quanto dice, su tutto",
    "voce locale: una stanza è sempre occupata, ma nessuno la vede mai aprire",
    "voce locale: qui si incontrano persone che ufficialmente non si conoscono",
    "voce locale: il vecchio proprietario ha lasciato qualcosa nascosto nei muri",
    "voce locale: di notte si sentono passi nel corridoio vuoto",
    "voce locale: chi vince tre partite a dadi di fila riceve un'offerta strana",
    "voce locale: la cantina è più grande di quanto dovrebbe essere",
    "voce locale: un viandante ha pagato una volta con monete di un regno scomparso",
    "voce locale: qui è passata una persona famosa, in incognito, anni fa",
    "voce locale: il pozzo restituisce gli oggetti caduti, ma non sempre gli stessi",
    "voce locale: qualcuno lascia fiori freschi alla porta ogni settimana",
    "voce locale: le guardie evitano di passarci davanti dopo mezzanotte",
    "voce locale: c'è un passaggio segreto, e almeno tre persone sanno dov'è",
    "voce locale: chi ci lavora da anni non invecchia come gli altri",
    "voce locale: una mappa incisa sotto un tavolo indica un luogo vicino",
    "voce locale: il cane riconosce chi mente, e ringhia di conseguenza",
    "voce locale: ogni tanto arriva una lettera indirizzata a un ospite futuro",
    "voce locale: la ricetta famosa richiede un ingrediente che non si trova al mercato",
    "voce locale: qui si è firmato un patto che ancora vincola qualcuno"
  ];
  function luogoName(tipo){
    var agg = pick(GEN.aggettivi);
    if(tipo === "taverna" || tipo === "locanda"){
      var kind = randInt(1, 5);
      if(kind === 1) return "Il " + pick(GEN.animaliM) + " " + agg[0];
      if(kind === 2) return "La " + pick(GEN.animaliF) + " " + agg[1];
      if(kind === 3) return "Al " + pick(GEN.oggettiM) + " " + agg[0];
      if(kind === 4) return "La " + pick(GEN.oggettiF) + " " + agg[1];
      var fig = pick(GEN.figure);
      return fig[1] + (fig[1].slice(-1) === "'" ? "" : " ") + fig[0] +
        (chance(40) ? " " + (fig[1] === "Dalla" ? agg[1] : agg[0]) : "");
    }
    if(tipo === "bottega"){
      var k2 = randInt(1, 4);
      var nome = pick(GEN.pngNames.umano.first);
      if(k2 === 1) return "Bottega di " + nome;
      if(k2 === 2) return "L'emporio della " + pick(GEN.oggettiF) + " " + agg[1];
      if(k2 === 3) return "Da " + nome + " — merci e meraviglie";
      return "La " + pick(GEN.oggettiF) + " di " + nome;
    }
    if(tipo === "borgo"){
      var pre = pick(GEN.borgoPre);
      if(pre === "San" || pre === "Santa")
        return pre + " " + pick(["Rocco","Aurelia","Tobia","Marta","Elia","Vera","Bruno","Celia"]);
      if(pre === "Val" || pre === "Villa")
        return pre + pick(["chiara","fiorita","ombrosa","serena","alta","bassa"]) +
          (chance(40) ? " " + pick(GEN.borgoPost) : "");
      var suff = { Castel:["verde","nuovo","vecchio","fiorito","secco"],
        Monte:["alto","verde","secco","lungo","nuovo"],
        Ponte:["lungo","nuovo","vecchio","secco","verde"],
        Rocca:["verde","alta","nuova","vecchia","secca"],
        Borgo:["nuovo","vecchio","fiorito","verde","lungo"],
        Torre:["alta","nuova","vecchia","verde","secca"] }[pre] || ["verde"];
      return pre + pick(suff) +
        (chance(55) ? " " + pick(GEN.borgoPost) : "");
    }
    /* rovine */
    var pre2 = pick(GEN.rovinePre);
    if(pre2 === "Torre") return "Torre " + agg[1] + " di " + pick(GEN.rovineNomi);
    if(pre2 === "Sepolcro del" || pre2 === "Caverna del")
      return pre2 + " " + pick(["Re Senza Nome","Drago Addormentato","Gigante Buono",
        "Custode Cieco","Principe Esiliato","Serpente Bianco","Vecchio Mago","Campione Caduto"]);
    return pre2 + " " + pick(GEN.rovineNomi);
  }
  function genLuogo(tipo){
    var label = { taverna: "Taverna", locanda: "Locanda", bottega: "Bottega",
      borgo: "Borgo", rovine: "Rovine / dungeon" }[tipo] || "Luogo";
    var name = luogoName(tipo);
    return { title: name, text: name + " — " + label + "\n" +
      "Dettaglio: " + pick(GEN.luogoDettagli) + ".\n" +
      "Voce locale: " + pick(GEN.luogoVoci).replace(/^voce locale: /, "") + "." };
  }

  var GEN_TYPES = {
    png: { label: "PNG", optLabel: "Specie",
      options: [["qualsiasi","Qualsiasi specie"]].concat(
        Object.keys(GEN.pngNames).map(function(k){
          return [k, GEN.pngNames[k].label];
        })),
      run: genPng },
    bottino: { label: "Bottino", optLabel: "Fascia di livello del gruppo",
      options: [["1-4","Livelli 1–4"],["5-10","Livelli 5–10"],
        ["11-16","Livelli 11–16"],["17-20","Livelli 17–20"]],
      run: genBottino },
    dicerie: { label: "Dicerie", optLabel: "Dove si racconta",
      options: [["taverna","Taverna"],["mercato","Mercato"],["porto","Porto"],
        ["tempio","Tempio"],["strada","Strada / viandanti"]],
      run: genDiceria },
    ganci: { label: "Ganci di missione", optLabel: "Tono",
      options: [["classico","Classico"],["mistero","Mistero"],
        ["oscuro","Oscuro"],["umoristico","Umoristico"]],
      run: genGancio },
    luoghi: { label: "Luoghi", optLabel: "Tipo di luogo",
      options: [["taverna","Taverna"],["locanda","Locanda"],["bottega","Bottega"],
        ["borgo","Borgo"],["rovine","Rovine / dungeon"]],
      run: genLuogo }
  };
  var genType = "png";
  var genCurrent = null; /* {type, label, title, text} */
  function renderGenOptions(){
    var cfg = GEN_TYPES[genType];
    $("#genOptLabel").textContent = cfg.optLabel;
    $("#genOpt").innerHTML = cfg.options.map(function(o){
      return '<option value="' + esc(o[0]) + '">' + esc(o[1]) + "</option>";
    }).join("");
    $$("[data-gen-type]").forEach(function(b){
      b.setAttribute("aria-pressed",
        b.getAttribute("data-gen-type") === genType ? "true" : "false");
    });
  }
  function generate(){
    var cfg = GEN_TYPES[genType];
    var opt = $("#genOpt").value;
    var res = cfg.run(opt);
    var tries = 0;
    while(genCurrent && res.text === genCurrent.text && tries < 8){
      res = cfg.run(opt); tries++;
    }
    genCurrent = { type: genType, label: cfg.label,
                   title: res.title, text: res.text, npc: res.npc || null };
    var out = $("#genOut");
    var nl = res.text.indexOf("\n");
    if(nl > 0){
      out.innerHTML = '<span class="gen-title">' + esc(res.text.slice(0, nl)) +
        "</span>" + esc(res.text.slice(nl));
    }else out.textContent = res.text;
    ["#genAgainBtn","#genCopyBtn","#genToDiaryBtn","#genToNotesBtn"]
      .forEach(function(sel){ $(sel).disabled = false; });
    var toNpc = $("#genToNpcBtn");
    if(toNpc) toNpc.disabled = !(genType === "png" && genCurrent.npc);
  }
  function genToDiary(){
    if(!genCurrent){
      showGlobalToast("Genera prima qualcosa da aggiungere al diario.", true);
      return;
    }
    if(capReached(diaryList(), CAPS.diary, "voci di diario")) return;
    var session = $("#diarySession").value.trim() || "Generatori rapidi";
    diaryList().push({
      id: uid(), at: Date.now(), session: session.slice(0, 80),
      text: genCurrent.text.slice(0, 4000),
      tags: ("generatore, " + genCurrent.label.toLowerCase()).slice(0, 200),
      people: "", places: "",
      createdAt: Date.now(), updatedAt: Date.now()
    });
    save(); renderDiary();
    showGlobalToast(genCurrent.label + " aggiunto al diario (" + session + ").");
  }
  function genToNotes(){
    if(!genCurrent){
      showGlobalToast("Genera prima qualcosa da aggiungere alle note.", true);
      return;
    }
    var addition = "[" + genCurrent.label + "] " + genCurrent.text;
    var current = state.sessionNotes || "";
    var next = current.trim() ? current.replace(/\s+$/, "") + "\n\n" + addition
                              : addition;
    if(next.length > 6000){
      showGlobalToast("Note di sessione piene (6000 caratteri): libera spazio " +
        "prima di aggiungere il risultato, così niente va perso.", true);
      return;
    }
    state.sessionNotes = next;
    var notesEl = $("#sessionNotes");
    if(notesEl) notesEl.value = next;
    save();
    showGlobalToast(genCurrent.label + " aggiunto alle note di sessione.");
  }

  /* ================= AGGIORNAMENTI (contratto guscio desktop) =================
     Contratto finale col guscio Rust (Tauri), camelCase:
       - Avvio: il ponte INIT_SCRIPT (solo finestra principale, ~4 s,
         una volta per sessione) espone window.__braciereUpdateCheck
         (Promise<UpdateInfo>), window.__braciereUpdateCheckResult
         ({ok:true,info} | {ok:false,error}) ed emette l'evento window
         "braciere:update-check" con detail = result. L'interfaccia NON
         rilancia il controllo all'avvio: osserva solo quell'esito
         (gestendo la race se l'evento è già avvenuto o se il ponte
         viene iniettato dopo l'inizializzazione).
       - Manuale: invoke("check_for_updates") ->
         { available, currentVersion, version, name, notes, releaseUrl,
           publishedAt, asset:{name,url,size,kind}|null, platform, arch,
           source, message }.
         asset = null (aggiornato, fallback rate-limit o nessun
         installer per questa piattaforma): si rimanda a releaseUrl
         con invoke("open_external", {url}).
       - Download: invoke("download_update", {version, name, url, size})
         -> {path, name, version, size, reused, message}; progresso via
         evento Tauri "braciere://update-progress"
         {phase, downloaded, total, percent}.
       - Apertura: invoke("open_downloaded_update", {path}) ->
         {path, message}, SOLO su clic esplicito «Apri installer».
     Nel web non c'è nulla da aggiornare: lo dice chiaramente.
     Silenzioso all'avvio se non c'è aggiornamento o se la rete manca;
     mai scaricare/aprire senza un clic esplicito; errori mai silenziosi
     sulle azioni manuali. */
  var updateInfo = null;      /* UpdateInfo normalizzato o null */
  var updateDownloaded = null;/* {path,name,version,size,reused} o null */
  var updateChecking = false;
  var updateInstalling = false;
  var updateOpening = false;
  var updateStartupHandled = false;
  var UPDATE_DISMISSED_KEY = "braciere-update-dismissed-v1";
  function updateStatus(msg, isErr){
    var el = $("#updateStatus");
    if(!el) return;
    el.textContent = msg || "";
    el.classList.toggle("err", !!isErr);
  }
  function updateErrorText(e){
    var raw = "";
    if(typeof e === "string") raw = e;
    else if(e && typeof e.message === "string") raw = e.message;
    else if(e != null) raw = String(e);
    raw = raw.trim();
    return raw ? raw.slice(0, 300)
      : "errore sconosciuto dal guscio desktop";
  }
  function fmtSize(bytes){
    var n = +bytes;
    if(!isFinite(n) || n <= 0) return "";
    if(n < 1024 * 1024) return Math.round(n / 1024) + " KB";
    return (n / (1024 * 1024)).toFixed(1).replace(".", ",") + " MB";
  }
  function normalizeUpdateInfo(res){
    res = (res && typeof res === "object") ? res : {};
    var version = String(res.version || "").trim().slice(0, 40);
    var asset = null;
    if(res.asset && typeof res.asset === "object"){
      var aName = String(res.asset.name || "").trim();
      var aUrl = String(res.asset.url || "").trim();
      if(aName && aUrl) asset = {
        name: aName, url: aUrl,
        size: isFinite(+res.asset.size) ? +res.asset.size : 0,
        kind: String(res.asset.kind || ""),
        sha256: String(res.asset.sha256 || "") || null
      };
    }
    return {
      available: res.available === true && !!version,
      currentVersion: String(res.currentVersion || APP_VERSION),
      version: version,
      name: String(res.name || ""),
      notes: String(res.notes || ""),
      releaseUrl: String(res.releaseUrl || "").trim(),
      publishedAt: res.publishedAt || null,
      asset: asset,
      platform: String(res.platform || ""),
      arch: String(res.arch || ""),
      source: String(res.source || ""),
      message: String(res.message || "").trim()
    };
  }
  function setUpdateProgress(pct, text){
    if(typeof v22UpdateProgress === "function")
      v22UpdateProgress(pct, text);
    var wrap = $("#updateProgress"), bar = $("#updateProgressBar");
    if(!wrap || !bar) return;
    if(pct == null){ wrap.hidden = true; bar.style.width = "0"; return; }
    var v = Math.max(0, Math.min(100, Math.round(+pct || 0)));
    wrap.hidden = false;
    wrap.setAttribute("aria-valuenow", String(v));
    bar.style.width = v + "%";
    if(text) updateStatus(text);
  }
  function showUpdateBanner(info){
    var banner = $("#updateBanner");
    if(!banner) return;
    $("#updateBannerTitle").textContent =
      "È disponibile Braciere " + info.version;
    var notes = $("#updateNotes");
    var noteText = String(info.notes || "").trim();
    if(info.asset && fmtSize(info.asset.size))
      noteText = (noteText ? noteText + "\n\n" : "") +
        "Installer per il tuo sistema: " + info.asset.name +
        " (" + fmtSize(info.asset.size) + ").";
    else if(!info.asset)
      noteText = (noteText ? noteText + "\n\n" : "") +
        "Il download diretto non è disponibile da qui: apri la pagina " +
        "della release e scarica l'installer per il tuo sistema.";
    notes.textContent = noteText;
    notes.hidden = !noteText;
    var installBtn = $("#updateInstallBtn");
    var releaseBtn = $("#updateReleaseBtn");
    var openBtn = $("#updateOpenBtn");
    if(installBtn){
      installBtn.hidden = !info.asset || !!updateDownloaded;
      installBtn.disabled = updateInstalling;
      installBtn.textContent = updateInstalling
        ? "Scarico aggiornamento…" : "Scarica aggiornamento";
    }
    if(releaseBtn) releaseBtn.hidden = !!info.asset || !info.releaseUrl;
    if(openBtn) openBtn.hidden = !updateDownloaded;
    banner.hidden = false;
  }
  function hideUpdateBanner(){
    var banner = $("#updateBanner");
    if(banner) banner.hidden = true;
    setUpdateProgress(null);
  }
  function dismissedVersion(){
    try{ return window.localStorage.getItem(UPDATE_DISMISSED_KEY) || ""; }
    catch(e){ return ""; }
  }
  /* Applica un UpdateInfo (da avvio o da controllo manuale). */
  function applyUpdateInfo(res, manual){
    var info = normalizeUpdateInfo(res);
    if(info.available){
      updateInfo = info;
      if(updateDownloaded && updateDownloaded.version !== info.version)
        updateDownloaded = null;
      if(!manual && dismissedVersion() === info.version){
        /* già rimandata: niente banner né toast all'avvio */
        updateStatus("È disponibile Braciere " + info.version +
          " (rimandato: usa «Controlla aggiornamenti» per rivederlo).");
        hideUpdateBanner();
      }else{
        showUpdateBanner(info);
        /* 3.0.0 F: all'apertura decide la finestra dedicata
           (conto alla rovescia annullabile se auto attivo; solo
           banner se sessione giocatori/anteprima/modale aperta).
           Modulo assente o errore UI (null): comportamento prima. */
        var v22Decision = (!manual &&
            typeof v22UpdateMaybeShow === "function")
          ? v22UpdateMaybeShow(info, {
              manual: manual, isTauri: isTauri(),
              autoOn: autoUpdateOn(),
              dismissedVersion: dismissedVersion(),
              sessionActive: (typeof dmSession !== "undefined" &&
                !!(dmSession.active || dmSession.starting)) ||
                (typeof remoteSessionStatus === "function" &&
                 !!remoteSessionStatus()),
              installing: updateInstalling
            })
          : null;
        if(v22Decision){
          if(v22Decision.action === "banner")
            updateStatus("È disponibile Braciere " + info.version +
              ": lo trovi qui sotto, senza interrompere la sessione.");
          /* dialog: la finestra parla da sola, niente toast */
        }else if(!manual && autoUpdateOn() && info.asset && isTauri()){
          autoInstallUpdate(info);
        }else if(!manual){
          updateStatus("");
          showGlobalToast("È disponibile Braciere " + info.version +
            ": apri Archivio → Aggiornamenti per scaricarlo.");
        }else updateStatus(info.message ||
          ("È disponibile Braciere " + info.version + ": vedi qui sotto."));
      }
    }else{
      updateInfo = null;
      updateDownloaded = null;
      hideUpdateBanner();
      var cur = info.currentVersion || APP_VERSION;
      updateStatus(info.message ||
        ("Braciere è aggiornato (versione " + cur + ")."));
      if(manual) showGlobalToast("Braciere è aggiornato (versione " +
        cur + ").");
    }
    return updateInfo;
  }
  function checkUpdates(manual){
    if(!isTauri()){
      updateStatus("Gli aggiornamenti automatici sono nell'app desktop: " +
        "nel browser Braciere è sempre l'ultima versione pubblicata (" +
        APP_VERSION + ").");
      if(manual)
        showGlobalToast("Nel browser non serve aggiornare: gli aggiornamenti " +
          "automatici sono nell'app desktop.");
      return Promise.resolve(null);
    }
    if(updateChecking || updateInstalling) return Promise.resolve(null);
    updateChecking = true;
    var btn = $("#updateCheckBtn");
    if(btn){ btn.disabled = true; btn.textContent = "Controllo in corso…"; }
    if(manual) updateStatus("Controllo aggiornamenti in corso…");
    return tauriInvoke("check_for_updates", {}).then(function(res){
      return applyUpdateInfo(res, manual);
    }).catch(function(e){
      if(manual){
        var msg = "Controllo aggiornamenti non riuscito: " + updateErrorText(e) +
          ". Controlla la connessione e riprova.";
        updateStatus(msg, true);
        showGlobalToast(msg, true);
      }
      /* all'avvio: silenzio totale (offline è normale) */
      return null;
    }).then(function(v){
      updateChecking = false;
      if(btn){ btn.disabled = false; btn.textContent = "Controlla aggiornamenti"; }
      return v;
    });
  }
  /* Esito del controllo all'avvio dal ponte: mai un secondo invoke. */
  function handleStartupUpdateResult(result){
    if(updateStartupHandled) return;
    if(!result || typeof result.ok !== "boolean") return;
    updateStartupHandled = true;
    if(result.ok) applyUpdateInfo(result.info, false);
    /* ok:false all'avvio (offline, rate-limit, ponte assente): silenzio,
       il controllo manuale resta disponibile e lì l'errore si mostra. */
  }
  function watchStartupUpdateCheck(){
    if(!isTauri() || window.__BRACIERE_PANEL_MODE__) return;
    window.addEventListener("braciere:update-check", function(e){
      handleStartupUpdateResult(e && e.detail);
    });
    var tries = 0;
    (function poll(){
      if(updateStartupHandled) return;
      /* Race: evento già avvenuto prima di questo listener. */
      if(window.__braciereUpdateCheckResult){
        handleStartupUpdateResult(window.__braciereUpdateCheckResult);
        return;
      }
      var p = window.__braciereUpdateCheck;
      if(p && typeof p.then === "function"){
        p.then(function(info){
          handleStartupUpdateResult({ ok: true, info: info });
        }, function(err){
          handleStartupUpdateResult({ ok: false, error: updateErrorText(err) });
        });
        return;
      }
      /* Il ponte può essere iniettato dopo l'init del frontend:
         aspetta la sua comparsa per un po' (controllo a ~4 s). */
      if(++tries <= 40) setTimeout(poll, 500);
    })();
  }
  function bindUpdateProgress(){
    if(!isTauri()) return;
    var ev = window.__TAURI__.event;
    if(!ev || typeof ev.listen !== "function") return;
    ev.listen("braciere://update-progress", function(event){
      var p = (event && event.payload) || {};
      if(!updateInstalling && p.phase !== "download") return;
      var pct = (p.percent == null || !isFinite(+p.percent)) ? null : +p.percent;
      var dl = fmtSize(p.downloaded), tot = fmtSize(p.total);
      var text = "Scarico Braciere " +
        (updateInfo ? updateInfo.version : "") + "…" +
        (pct != null ? " " + Math.round(pct) + "%" : "") +
        (dl && tot ? " (" + dl + " di " + tot + ")" : "") +
        " Non chiudere Braciere.";
      setUpdateProgress(pct == null ? 0 : pct, text);
    }).catch(function(err){
      updateStatus("Progresso download non agganciato: " +
        updateErrorText(err) + ". Il download resta comunque possibile.",
        true);
    });
  }
  var UPDATE_AUTO_KEY = "braciere-auto-update-v1";
  function autoUpdateOn(){
    try{ return window.localStorage.getItem(UPDATE_AUTO_KEY) !== "off"; }
    catch(e){ return true; }
  }
  /* 3.0.0: salva tutto, scarica, installa e riavvia. */
  function autoInstallUpdate(info){
    if(updateInstalling || !info || !info.asset) return;
    updateInstalling = true;
    try{ save(); }catch(e){}
    if(typeof scheduleTauriAutosave === "function")
      try{ scheduleTauriAutosave(); }catch(e){}
    setUpdateProgress(0, "Aggiornamento automatico a Braciere " +
      info.version + ": campagna salvata, scarico… Non chiudere Braciere.");
    showGlobalToast("Aggiornamento automatico a Braciere " + info.version +
      ": salvo la campagna e scarico.");
    setTimeout(function(){
      tauriInvoke("download_update", {
        version: info.version, name: info.asset.name,
        url: info.asset.url, size: info.asset.size,
        sha256: info.asset.sha256 || null
      }).then(function(res){
        res = (res && typeof res === "object") ? res : {};
        if(!res.path) throw new Error("percorso installer mancante");
        updateDownloaded = { path:String(res.path),
          name:String(res.name || info.asset.name),
          version:String(res.version || info.version),
          size:isFinite(+res.size) ? +res.size : info.asset.size,
          reused: res.reused === true };
        setUpdateProgress(100, "Installo Braciere " + info.version +
          " e riavvio…");
        if(typeof v22UpdateRestarting === "function")
          v22UpdateRestarting("Installo Braciere " + info.version +
            " e riavvio…");
        try{ save(); }catch(e){}
        return tauriInvoke("install_update_and_restart",
          { path: updateDownloaded.path });
      }).then(function(res){
        var msg = (res && res.message) ? String(res.message)
          : "Aggiornamento installato: Braciere si riavvia.";
        updateStatus(msg); showGlobalToast(msg);
      }).catch(function(e){
        var msg = "Aggiornamento automatico non riuscito: " +
          updateErrorText(e) + ". La versione attuale resta attiva; " +
          "puoi riprovare da Archivio → Aggiornamenti.";
        updateStatus(msg, true); showGlobalToast(msg, true);
        if(typeof v22UpdateFailed === "function") v22UpdateFailed(msg);
        setUpdateProgress(null);
        if(updateInfo) showUpdateBanner(updateInfo);
      }).then(function(){ updateInstalling = false; });
    }, 600);
  }
  function installUpdate(){
    if(!isTauri()){
      showGlobalToast("Gli aggiornamenti automatici sono nell'app desktop.", true);
      return;
    }
    if(!updateInfo || !updateInfo.asset){
      showGlobalToast("Nessun installer pronto da scaricare: tocca prima " +
        "«Controlla aggiornamenti»" +
        (updateInfo && updateInfo.releaseUrl
          ? ", oppure apri la pagina della release." : "."), true);
      return;
    }
    if(updateInstalling) return;
    var info = updateInfo;
    confirmDialog("Scaricare Braciere " + info.version + "?",
      "Braciere scaricherà " + info.asset.name +
      (fmtSize(info.asset.size) ? " (" + fmtSize(info.asset.size) + ")" : "") +
      ", salverà la campagna, installerà e riavvierà Braciere. " +
      "Fa tutto da solo: si chiude, si installa e si riapre. " +
      "Su Windows può comparire la conferma di sicurezza (build non firmata).",
      "Scarica aggiornamento").then(function(ok){
        if(!ok) return;
        updateInstalling = true;
        var installBtn = $("#updateInstallBtn");
        var laterBtn = $("#updateLaterBtn");
        var checkBtn = $("#updateCheckBtn");
        var openBtn = $("#updateOpenBtn");
        [installBtn, laterBtn, checkBtn, openBtn].forEach(function(b){
          if(b) b.disabled = true;
        });
        if(installBtn) installBtn.textContent = "Scarico aggiornamento…";
        setUpdateProgress(0, "Scarico Braciere " + info.version +
          "… Non chiudere Braciere.");
        tauriInvoke("download_update", {
          version: info.version,
          name: info.asset.name,
          url: info.asset.url,
          size: info.asset.size,
          sha256: info.asset.sha256 || null
        }).then(function(res){
          res = (res && typeof res === "object") ? res : {};
          if(!res.path) throw new Error(
            "il guscio desktop non ha restituito il percorso dell'installer");
          updateDownloaded = {
            path: String(res.path),
            name: String(res.name || info.asset.name),
            version: String(res.version || info.version),
            size: isFinite(+res.size) ? +res.size : info.asset.size,
            reused: res.reused === true
          };
          setUpdateProgress(100);
          var msg = (typeof res.message === "string" && res.message.trim())
            ? res.message.trim()
            : "Installer scaricato" +
              (updateDownloaded.reused ? " (era già presente)" : "") +
              ": tocca «Apri installer» quando vuoi installare Braciere " +
              updateDownloaded.version + ".";
          updateStatus(msg);
          showGlobalToast(msg);
          showUpdateBanner(info);
          try{ save(); }catch(e){}
          return tauriInvoke("install_update_and_restart",
            { path: updateDownloaded.path }).then(function(r2){
              var m2 = (r2 && r2.message) ? String(r2.message) : msg;
              updateStatus(m2); showGlobalToast(m2);
            });
        }).catch(function(e){
          var msg = "Download aggiornamento non riuscito: " +
            updateErrorText(e) +
            ". La versione attuale resta utilizzabile; riprova più tardi.";
          updateStatus(msg, true);
          showGlobalToast(msg, true);
          setUpdateProgress(null);
        }).then(function(){
          updateInstalling = false;
          [installBtn, laterBtn, checkBtn, openBtn].forEach(function(b){
            if(b) b.disabled = false;
          });
          if(updateInfo) showUpdateBanner(updateInfo);
        });
      });
  }
  function openDownloadedUpdate(){
    if(!isTauri()){
      showGlobalToast("Gli aggiornamenti automatici sono nell'app desktop.", true);
      return;
    }
    if(!updateDownloaded || !updateDownloaded.path){
      showGlobalToast("Nessun installer scaricato: scarica prima " +
        "l'aggiornamento.", true);
      return;
    }
    if(updateOpening) return;
    updateOpening = true;
    var openBtn = $("#updateOpenBtn");
    if(openBtn){ openBtn.disabled = true; openBtn.textContent = "Apro installer…"; }
    tauriInvoke("open_downloaded_update", { path: updateDownloaded.path })
      .then(function(res){
        var msg = (res && typeof res.message === "string" && res.message.trim())
          ? res.message.trim()
          : "Installer aperto: segui le istruzioni per completare " +
            "l'aggiornamento. Salva la campagna: Braciere potrebbe " +
            "chiudersi o riavviarsi.";
        updateStatus(msg);
        showGlobalToast(msg);
      }).catch(function(e){
        var msg = "Apertura installer non riuscita: " + updateErrorText(e) +
          ". L'installer scaricato resta nella cartella Download: " +
          "puoi aprirlo da lì.";
        updateStatus(msg, true);
        showGlobalToast(msg, true);
      }).then(function(){
        updateOpening = false;
        if(openBtn){ openBtn.disabled = false; openBtn.textContent = "Apri installer"; }
      });
  }
  function openReleasePage(){
    var url = updateInfo && updateInfo.releaseUrl;
    if(!url){
      showGlobalToast("Pagina della release non disponibile: tocca prima " +
        "«Controlla aggiornamenti».", true);
      return;
    }
    if(!/^https:\/\/github\.com\/RoblixPew\/braciere\/releases\//.test(url)){
      var bad = "Pagina della release non riconosciuta, non la apro: " + url;
      updateStatus(bad, true);
      showGlobalToast(bad, true);
      return;
    }
    if(isTauri()){
      tauriInvoke("open_external", { url: url }).then(function(){
        updateStatus("Pagina della release aperta nel browser: scarica " +
          "l'installer per il tuo sistema e aprilo tu.");
      }).catch(function(e){
        var msg = "Apertura pagina release non riuscita: " +
          updateErrorText(e) + ". Apri tu " + url;
        updateStatus(msg, true);
        showGlobalToast(msg, true);
      });
    }else{
      var win = window.open(url, "_blank", "noopener");
      if(!win){
        var msg2 = "Il browser ha bloccato l'apertura: apri tu " + url;
        updateStatus(msg2, true);
        showGlobalToast(msg2, true);
      }
    }
  }
  function laterUpdate(){
    hideUpdateBanner();
    if(updateInfo){
      try{ window.localStorage.setItem(UPDATE_DISMISSED_KEY, updateInfo.version); }
      catch(e){}
      updateStatus("Aggiornamento a Braciere " + updateInfo.version +
        " rimandato: lo ritrovi qui con «Controlla aggiornamenti».");
    }
  }
  function initUpdates(){
    var intro = $("#updateIntro");
    if(intro){
      intro.textContent = isTauri()
        ? "Versione attuale " + APP_VERSION + ". Braciere controlla da solo " +
          "all'avvio; qui puoi controllare subito. Download e apertura " +
          "dell'installer partono solo se li tocchi tu."
        : "Versione attuale " + APP_VERSION + ". Gli aggiornamenti automatici " +
          "sono nell'app desktop: nel browser Braciere è sempre l'ultima " +
          "versione pubblicata.";
    }
    if(!isTauri())
      updateStatus("Nel browser non serve aggiornare nulla.");
    var checkBtn = $("#updateCheckBtn");
    if(checkBtn) checkBtn.addEventListener("click", function(){
      checkUpdates(true);
    });
    var autoTgl = $("#autoUpdateToggle");
    if(autoTgl){
      autoTgl.checked = autoUpdateOn();
      autoTgl.addEventListener("change", function(){
        try{ window.localStorage.setItem(UPDATE_AUTO_KEY,
          autoTgl.checked ? "on" : "off"); }catch(e){}
        showGlobalToast(autoTgl.checked
          ? "Aggiornamenti automatici attivi: Braciere si aggiornerà e riavvierà da solo."
          : "Aggiornamenti automatici spenti: ti avviso soltanto.");
      });
    }
    var installBtn = $("#updateInstallBtn");
    if(installBtn) installBtn.addEventListener("click", installUpdate);
    var openBtn = $("#updateOpenBtn");
    if(openBtn) openBtn.addEventListener("click", openDownloadedUpdate);
    var releaseBtn = $("#updateReleaseBtn");
    if(releaseBtn) releaseBtn.addEventListener("click", openReleasePage);
    var laterBtn = $("#updateLaterBtn");
    if(laterBtn) laterBtn.addEventListener("click", laterUpdate);
    bindUpdateProgress();
    /* Avvio: osserva l'esito del ponte, nessun secondo controllo. */
    watchStartupUpdateCheck();
  }

  /* ================= collegamenti UI ================= */
  function init(){
    if(!$("#tab-diario")) return;
    /* diario */
    var latest = diaryList().slice().sort(function(a, b){ return b.at - a.at; })[0];
    if(latest) $("#diarySession").value = latest.session;
    $("#diaryAt").value = toLocalInput(Date.now());
    $("#diaryAddBtn").addEventListener("click", submitDiary);
    $("#diaryCancelEditBtn").addEventListener("click", cancelDiaryEdit);
    $("#diaryForm").addEventListener("submit", function(e){
      e.preventDefault(); submitDiary();
    });
    $("#diarySearch").addEventListener("input", renderDiary);
    $("#diaryOrderBtn").addEventListener("click", function(){
      orderDesc = !orderDesc;
      this.textContent = orderDesc ? "Più recenti prima" : "Più vecchie prima";
      renderDiary();
    });
    $("#diaryList").addEventListener("click", function(e){
      var edit = e.target.closest && e.target.closest("[data-diary-edit]");
      var del = e.target.closest && e.target.closest("[data-diary-delete]");
      if(edit) editDiaryEntry(edit.getAttribute("data-diary-edit"));
      else if(del) deleteDiaryEntry(del.getAttribute("data-diary-delete"));
    });
    /* recap */
    $("#recapBuildBtn").addEventListener("click", function(){
      var scope = $("#recapScope").value || "__all__";
      var text = buildRecapText(scope);
      if(!text){
        showGlobalToast(scope === "__all__"
          ? "Il diario è vuoto: scrivi almeno una voce prima del recap."
          : "Nessuna voce per la sessione «" + scope + "».", true);
        return;
      }
      $("#recapText").value = text;
      showGlobalToast("Recap composto: controllalo, poi copialo o scaricalo.");
    });
    $("#recapCopyBtn").addEventListener("click", function(){
      var text = recapOrToast();
      if(text) copyText(text, "Recap copiato: incollalo dove vuoi mandarlo al gruppo.");
    });
    function downloadRecap(ext, mime){
      var text = recapOrToast();
      if(!text) return;
      var scope = $("#recapScope").value || "diario";
      var name = slugName(state.campaignName || "braciere") + "-recap-" +
        slugName(scope === "__all__" ? "diario" : scope) + "." + ext;
      downloadBlob(new Blob([text], { type: mime }), name);
      showGlobalToast("Recap scaricato come " + name + ".");
    }
    $("#recapMdBtn").addEventListener("click", function(){
      downloadRecap("md", "text/markdown;charset=utf-8");
    });
    $("#recapTxtBtn").addEventListener("click", function(){
      downloadRecap("txt", "text/plain;charset=utf-8");
    });
    /* generatori */
    $$("[data-gen-type]").forEach(function(b){
      b.addEventListener("click", function(){
        genType = b.getAttribute("data-gen-type");
        renderGenOptions();
        generate(); /* un clic: tipo scelto e risultato pronto */
      });
    });
    $("#genGoBtn").addEventListener("click", generate);
    $("#genAgainBtn").addEventListener("click", generate);
    $("#genOpt").addEventListener("change", generate);
    $("#genCopyBtn").addEventListener("click", function(){
      if(!genCurrent){
        showGlobalToast("Genera prima qualcosa da copiare.", true);
        return;
      }
      copyText(genCurrent.text, genCurrent.label + " copiato negli appunti.");
    });
    var genToNpcBtn = $("#genToNpcBtn");
    if(genToNpcBtn) genToNpcBtn.addEventListener("click", function(){
      if(!genCurrent || !genCurrent.npc ||
         typeof window.__braciereAddNpc !== "function"){
        showGlobalToast("Genera prima un PNG da salvare come NPC.", true);
        return;
      }
      var npc = window.__braciereAddNpc(genCurrent.npc);
      if(npc){
        showGlobalToast(npc.name + " salvato tra gli NPC (Mostri → NPC).");
        setView("mostri");
        if(window.__braciereShowNpcPane) window.__braciereShowNpcPane();
      }
    });
    $("#genToDiaryBtn").addEventListener("click", genToDiary);
    $("#genToNotesBtn").addEventListener("click", genToNotes);
    renderGenOptions();
    generate();
    renderDiary();
    initUpdates();
  }
  window.__braciereRenderDiario = renderDiary;
  /* 3.0.0 F: azioni per la finestra aggiornamento (modulo F). */
  window.__braciereUpdateHooks = {
    installNow: function(){ if(updateInfo) autoInstallUpdate(updateInfo); },
    later: laterUpdate,
    openRelease: openReleasePage
  };
  window.__braciereDiario = {
    render: renderDiary, generate: generate,
    buildRecapText: buildRecapText, checkUpdates: checkUpdates,
    applyUpdateInfo: applyUpdateInfo, installUpdate: installUpdate,
    openDownloadedUpdate: openDownloadedUpdate, openReleasePage: openReleasePage,
    handleStartupUpdateResult: handleStartupUpdateResult,
    version: APP_VERSION
  };
  init();
})();
