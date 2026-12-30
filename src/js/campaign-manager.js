
/* ===== 3.0.0 H gestore campagne ===== */
"use strict";
/* ================= Braciere 3.0.0 — modulo H =================
   Gestore campagne evidentissimo + esempi pulibili.
   STAGING: da incollare in index.html come ultimo <script> (vedi
   integrazione.md). NON modifica index.html da solo.

   Perché esiste: le campagne .braciere (Nuova/Apri/Salva/Salva con
   nome/Recenti) c'erano già, ma nascoste nella scheda Archivio; e
   «I miei mostri e NPC» nasce piena dei 12 mostri di presetMonsters()
   + 3 personaggi di defaultCharacters(), indistinguibili dai propri
   e dal catalogo SRD (window.__braciereBestiary, ~325 voci, che NON
   sta nella campagna e NON si elimina). Risultato: «perché tanti
   NPC/mostri di default? voglio una campagna nuova, salvarla e
   aprirla» — non li trovava.

   Cosa inietta:
   1. Barra Campagna sempre visibile sotto la topbar: nome (modifi-
      cabile), stato salvato/modifiche, Nuova / Apri / Salva / Salva
      con nome / Recenti (con data). Agganciata alle funzioni REALI
      esistenti: newCampaign (sostituita dal flusso con scelta, vedi
      sotto), openCampaign(), saveCampaignSmart(), saveCampaignFile(),
      confirmDiscardIfDirty(), refreshRecents()/RECENTS_KEY,
      tauriInvoke("list_recent_campaigns"/"load_campaign_path"),
      parseCampaignText(), loadCampaignParsed(), updateCampaignUI(),
      noteCampaignSaved(), setCampaignPath(), setArchStatus().
      Stato letto da campaignDirty / campaignFileSaved / campaignPath.
   2. Nuova campagna con scelta esplicita: «Vuota, senza esempi»
      oppure «Con gli esempi» (choiceDialog esistente). Prima, se
      campaignDirty, confirmDiscardIfDirty(); in più una copia della
      campagna precedente va in localStorage (recuperabile) prima di
      sostituirla: mai perdere dati in silenzio.
   3. Distinzione catalogo vs «I miei» con conteggi, badge «esempio»
      sulle schede di preset non modificate, pulsante «Elimina
      esempi» in blocco con conferma che elenca i nomi, undo
      esistente (window.__braciereUndo) + snapshot persistente in
      localStorage per ripristinarli anche dopo.
   4. Conferma modifiche non salvate PRIMA di Nuova e di Apri
      (anche dai pulsanti esistenti in Archivio, via intercettazione
      in capture; il confirm interno di handleOpenedParsed viene
      saltato una sola volta per non chiedere due volte).

   Riconoscimento esempi: le schede di preset non hanno un marcatore
   (sanitizeMonster/sanitizeCharacter lo scarterebbero), quindi si
   usa un'impronta esatta (nome, tipo, GS, CA, PV max, velocità,
   attacchi, tratti) calcolata a runtime da presetMonsters() /
   defaultCharacters() se presenti, con copia incorporata di riserva.
   Conservativo di proposito: una scheda rinominata o ritoccata NON
   è più «esempio» e non viene mai eliminata in blocco. */
(function(){
  var G = typeof globalThis !== "undefined" ? globalThis : this;

  /* ---------- costanti ---------- */
  var V22_RECENTS_KEY = "braciere-campagne-recenti-v1"; /* = RECENTS_KEY */
  var V22_EXAMPLES_BACKUP_KEY = "braciere-v22-esempi-rimossi-v1";
  var V22_PREV_CAMPAIGN_KEY = "braciere-v22-campagna-precedente-v1";

  /* Copia di riserva delle impronte (identiche a presetMonsters() e
     defaultCharacters() in index.html 3.0.0); a runtime, se le
     funzioni esistono, le impronte si ricalcolano da loro. */
  var V22_PRESET_MONSTERS = [
    { name:"Goblin", type:"Umanoide piccolo", cr:"1/4", ac:15, hpMax:7, speed:9,
      attacks:[["Scimitarra",4,"1d6+2"],["Arco corto",4,"1d6+2"]],
      traits:"Fugge e si nasconde appena può; in branco diventa coraggioso." },
    { name:"Orco", type:"Umanoide medio", cr:"1/2", ac:13, hpMax:15, speed:9,
      attacks:[["Ascia bipenne",5,"1d12+3"],["Giavellotto",5,"1d6+3"]],
      traits:"Carica il nemico più vicino gridando." },
    { name:"Scheletro", type:"Non morto medio", cr:"1/4", ac:13, hpMax:13, speed:9,
      attacks:[["Spada corta",4,"1d6+2"],["Arco corto",4,"1d6+2"]],
      traits:"Vulnerabile ai danni contundenti; immune al veleno." },
    { name:"Zombie", type:"Non morto medio", cr:"1/4", ac:8, hpMax:22, speed:6,
      attacks:[["Schianto",3,"1d6+1"]],
      traits:"Lento ma ostinato: a volte resta in piedi anche a 0 PV (tiro salvezza su COS)." },
    { name:"Lupo", type:"Bestia media", cr:"1/4", ac:13, hpMax:11, speed:12,
      attacks:[["Morso",4,"2d4+2"]],
      traits:"Vantaggio agli attacchi se un alleato è vicino alla preda; il morso può atterrare." },
    { name:"Ragno gigante", type:"Bestia grande", cr:"1", ac:14, hpMax:26, speed:9,
      attacks:[["Morso velenoso",5,"1d8+3"],["Ragnatela",5,"1d4"]],
      traits:"Si arrampica ovunque; la ragnatela trattiene (TS su FOR per liberarsi)." },
    { name:"Cultista", type:"Umanoide medio", cr:"1/8", ac:12, hpMax:9, speed:9,
      attacks:[["Scimitarra",3,"1d6+1"]],
      traits:"Fanatico: non si arrende e protegge il rito a costo della vita." },
    { name:"Bandito", type:"Umanoide medio", cr:"1/8", ac:12, hpMax:11, speed:9,
      attacks:[["Scimitarra",3,"1d6+1"],["Balestra leggera",3,"1d8+1"]],
      traits:"Preferisce l'imboscata; se le cose girano male, tratta o fugge." },
    { name:"Cavaliere", type:"Umanoide medio", cr:"3", ac:18, hpMax:52, speed:9,
      attacks:[["Spadone",5,"2d6+3"],["Balestra pesante",2,"1d10"]],
      traits:"Due attacchi con lo spadone; comanda i soldati vicini." },
    { name:"Capo orco", type:"Umanoide medio", cr:"4", ac:16, hpMax:93, speed:9,
      attacks:[["Ascia bipenne",6,"1d12+4"],["Giavellotto",6,"1d6+4"]],
      traits:"Due attacchi; urla ordini che fanno attaccare subito un alleato vicino." },
    { name:"Strega", type:"Umanoide medio", cr:"3", ac:13, hpMax:45, speed:9,
      attacks:[["Dardo di brace",5,"2d6+3"],["Artigli",4,"1d6+2"]],
      traits:"Incantesimi a volontà: luce, mano magica. Sa volare a cavallo di una scopa." },
    { name:"Giovane drago", type:"Drago grande", cr:"6", ac:18, hpMax:136, speed:12,
      attacks:[["Morso",7,"2d10+4"],["Artigli",7,"2d6+4"],
               ["Soffio infuocato (cono)",0,"10d6"]],
      traits:"Soffio: cono di fuoco, TS su DES dimezza. Vola; orgoglioso e territoriale." }
  ];
  var V22_PRESET_CHARACTERS = [
    { name:"Kael Brumafosca", cls:"Ranger mezzelfo", level:3, hpMax:28, ac:15 },
    { name:"Bruna Pietraforgia", cls:"Chierica nana", level:3, hpMax:24, ac:17 },
    { name:"Milo Scintilla", cls:"Ladro halfling", level:3, hpMax:18, ac:14 }
  ];

  /* ---------- utilità pure ---------- */
  function v22Arr(x){ return Array.isArray(x) ? x : []; }
  function v22Clone(x){ return JSON.parse(JSON.stringify(x)); }
  function v22Esc(s){
    if(typeof G.esc === "function") return G.esc(s);
    return String(s == null ? "" : s)
      .replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;")
      .replace(/"/g,"&quot;").replace(/'/g,"&#39;");
  }

  function v22MonsterFingerprint(m){
    if(!m || typeof m !== "object") return "";
    var atk = v22Arr(m.attacks).map(function(a){
      a = a || {};
      /* accetta sia {name,bonus,damage} sia [name,bonus,damage] */
      return Array.isArray(a) ? a.join("|")
        : [a.name, a.bonus, a.damage].join("|");
    }).join(";");
    return [m.name, m.type, m.cr, m.ac, m.hpMax, m.speed, atk,
            m.traits].join("§");
  }
  function v22CharacterFingerprint(c){
    if(!c || typeof c !== "object") return "";
    return [c.name, c.cls, c.level, c.hpMax, c.ac].join("§");
  }

  var v22PresetMonsterPrints = null;
  var v22PresetCharacterPrints = null;
  function v22MonsterPrints(){
    if(v22PresetMonsterPrints) return v22PresetMonsterPrints;
    var src = null;
    try{
      if(typeof G.presetMonsters === "function") src = G.presetMonsters();
    }catch(e){ src = null; }
    if(!Array.isArray(src) || !src.length) src = V22_PRESET_MONSTERS;
    v22PresetMonsterPrints = {};
    src.forEach(function(m){
      v22PresetMonsterPrints[v22MonsterFingerprint(m)] = true;
    });
    return v22PresetMonsterPrints;
  }
  function v22CharacterPrints(){
    if(v22PresetCharacterPrints) return v22PresetCharacterPrints;
    var src = null;
    try{
      if(typeof G.defaultCharacters === "function")
        src = G.defaultCharacters();
    }catch(e){ src = null; }
    if(!Array.isArray(src) || !src.length) src = V22_PRESET_CHARACTERS;
    v22PresetCharacterPrints = {};
    src.forEach(function(c){
      v22PresetCharacterPrints[v22CharacterFingerprint(c)] = true;
    });
    return v22PresetCharacterPrints;
  }
  /* Per i test: azzera la cache delle impronte. */
  function v22ResetPrints(){
    v22PresetMonsterPrints = null;
    v22PresetCharacterPrints = null;
  }

  function v22IsExampleMonster(m){
    return !!v22MonsterPrints()[v22MonsterFingerprint(m)];
  }
  function v22IsExampleCharacter(c){
    return !!v22CharacterPrints()[v22CharacterFingerprint(c)];
  }

  /* Conteggi per distinguere catalogo / miei / esempi. catalogCount
     arriva da fuori (window.__braciereBestiary.length) perché il
     catalogo SRD non vive nello stato della campagna. */
  function v22CountExamples(stateLike, catalogCount){
    var s = stateLike || {};
    var monsters = v22Arr(s.monsters);
    var characters = v22Arr(s.characters);
    var exMonsters = monsters.filter(v22IsExampleMonster);
    var exCharacters = characters.filter(v22IsExampleCharacter);
    return {
      catalog: typeof catalogCount === "number" && catalogCount > 0
        ? catalogCount : 0,
      myMonsters: monsters.length,
      myNpcs: v22Arr(s.npcs).length,
      myCharacters: characters.length,
      exampleMonsters: exMonsters.length,
      exampleCharacters: exCharacters.length,
      examples: exMonsters.length + exCharacters.length,
      exampleMonsterNames: exMonsters.map(function(m){ return m.name; }),
      exampleCharacterNames: exCharacters.map(function(c){ return c.name; })
    };
  }

  /* Rimuove SOLO gli esempi non modificati. Puro: non muta l'input,
     restituisce le liste ripulite e ciò che è stato rimosso (per
     undo/snapshot). I personaggi non scendono mai a zero qui: se
     erano tutti esempi, keptCharacters è vuoto e chi chiama mette
     una scheda bianca (sanitizeState resusciterebbe i 3 di default
     se characters fosse vuoto al ricarico). */
  function v22StripExamples(stateLike){
    var s = stateLike || {};
    var monsters = v22Arr(s.monsters);
    var characters = v22Arr(s.characters);
    var removedMonsters = monsters.filter(v22IsExampleMonster);
    var removedCharacters = characters.filter(v22IsExampleCharacter);
    return {
      monsters: monsters.filter(function(m){
        return !v22IsExampleMonster(m); }),
      characters: characters.filter(function(c){
        return !v22IsExampleCharacter(c); }),
      removedMonsters: removedMonsters,
      removedCharacters: removedCharacters,
      removed: removedMonsters.length + removedCharacters.length
    };
  }

  /* Scheda bianca per la campagna vuota: sanitizeState esige almeno
     un personaggio, quindi «vuota» = 1 scheda da compilare, 0 mostri
     propri, 0 NPC, mappa foglio vuoto. */
  function v22BlankCharacterRaw(){
    return { name:"Nuovo personaggio", cls:"", level:1, hp:10, hpMax:10,
             ac:10, speed:9, xp:0, notes:"",
             stats:{ FOR:10, DES:10, COS:10, INT:10, SAG:10, CAR:10 },
             attack:{ name:"Attacco", bonus:0, damage:"1d6" } };
  }

  /* Trasforma uno stato di default (defaultState()) in campagna
     vuota senza esempi. Puro rispetto all'input (clona). Mantiene le
     preferenze non-contenuto (dadi, autosave, unità, griglia). */
  function v22MakeEmptyState(defaultLike, blankCharacter){
    var s = v22Clone(defaultLike || {});
    var blank = blankCharacter || v22BlankCharacterRaw();
    s.campaignName = "Nuova campagna";
    s.characters = [blank];
    s.selectedId = blank.id || null;
    s.monsters = [];
    s.selectedMonsterId = null;
    s.npcs = [];
    s.selectedNpcId = null;
    s.creatures = [];
    s.initiative = { entries:[], activeId:null, round:1 };
    s.diary = [];
    s.sessionNotes = "";
    s.history = [];
    s.handouts = [];
    s.factions = [];
    s.loot = [];
    s.effects = [];
    s.maps = [];
    s.currentMapId = null;
    s.templates = [];
    s.dmPins = [];
    s.fog = { mode:"none", ops:[] };
    s.drawing = { objects:[] };
    s.baseBackup = null;
    var w = (s.map && s.map.w) || 1600, h = (s.map && s.map.h) || 1000;
    s.map = { type:"blank", seed:0, name:"Mappa vuota", image:"",
              w:w, h:h };
    s.encounter = { qty:{},
      partyCount:(s.encounter && s.encounter.partyCount) || 4,
      partyLevel:(s.encounter && s.encounter.partyLevel) || 3 };
    return s;
  }

  /* Stato con esempi: è il defaultState() così com'è, solo rinominato
     (come faceva newCampaign()). */
  function v22MakeExampleState(defaultLike){
    var s = v22Clone(defaultLike || {});
    s.campaignName = "Nuova campagna";
    if(v22Arr(s.characters).length)
      s.selectedId = s.characters[0].id || s.selectedId || null;
    return s;
  }

  function v22CampaignStatusLabel(dirty, fileSaved, path){
    if(dirty) return "● Modifiche non salvate su file";
    if(fileSaved)
      return "✓ Salvata su file" + (path ? " · " + path : "");
    return "Copia sul dispositivo — non ancora salvata come file .braciere";
  }

  /* Recenti browser: [{name, modified}] da localStorage; ripulisce
     voci malformate, ordina dalla più recente, tetto 8 (come
     rememberRecentBrowser). */
  function v22ParseRecents(raw){
    var list = raw;
    if(typeof raw === "string"){
      try{ list = JSON.parse(raw || "[]"); }catch(e){ list = []; }
    }
    if(!Array.isArray(list)) return [];
    return list.filter(function(r){
      return r && typeof r === "object" &&
        String(r.name || "").trim() !== "";
    }).map(function(r){
      return { name:String(r.name).slice(0,80),
               modified:r.modified || null,
               path:typeof r.path === "string" ? r.path : null };
    }).sort(function(a, b){
      return String(b.modified || "").localeCompare(
        String(a.modified || ""));
    }).slice(0, 8);
  }

  function v22FormatRecentDate(iso){
    if(!iso) return "";
    var d = new Date(iso);
    if(isNaN(d.getTime())) return "";
    return d.toLocaleDateString("it-IT",
      { day:"numeric", month:"short", year:"numeric",
        hour:"2-digit", minute:"2-digit" });
  }

  /* Testo di conferma per «Elimina esempi»: elenca i nomi, così
     nessuno elimina alla cieca un personaggio che sta usando. */
  function v22DeleteExamplesText(counts){
    var parts = [];
    if(counts.exampleMonsters)
      parts.push(counts.exampleMonsters + " mostri esempio (" +
        counts.exampleMonsterNames.join(", ") + ")");
    if(counts.exampleCharacters)
      parts.push(counts.exampleCharacters + " personaggi esempio (" +
        counts.exampleCharacterNames.join(", ") + ")");
    return "Verranno rimossi dalla tua raccolta: " + parts.join(" e ") +
      ". Le schede che hai creato o modificato non vengono toccate, " +
      "il catalogo SRD resta dov'è e le pedine già in mappa restano " +
      "finché non le togli. Potrai annullare subito o ripristinarli " +
      "in seguito dal pulsante di ripristino.";
  }

  var api = {
    V22_PRESET_MONSTERS: V22_PRESET_MONSTERS,
    V22_PRESET_CHARACTERS: V22_PRESET_CHARACTERS,
    V22_RECENTS_KEY: V22_RECENTS_KEY,
    V22_EXAMPLES_BACKUP_KEY: V22_EXAMPLES_BACKUP_KEY,
    V22_PREV_CAMPAIGN_KEY: V22_PREV_CAMPAIGN_KEY,
    v22MonsterFingerprint: v22MonsterFingerprint,
    v22CharacterFingerprint: v22CharacterFingerprint,
    v22IsExampleMonster: v22IsExampleMonster,
    v22IsExampleCharacter: v22IsExampleCharacter,
    v22CountExamples: v22CountExamples,
    v22StripExamples: v22StripExamples,
    v22BlankCharacterRaw: v22BlankCharacterRaw,
    v22MakeEmptyState: v22MakeEmptyState,
    v22MakeExampleState: v22MakeExampleState,
    v22CampaignStatusLabel: v22CampaignStatusLabel,
    v22ParseRecents: v22ParseRecents,
    v22FormatRecentDate: v22FormatRecentDate,
    v22DeleteExamplesText: v22DeleteExamplesText,
    v22ResetPrints: v22ResetPrints
  };
  G.__braciereV22H = api;
  if(typeof module !== "undefined" && module.exports)
    module.exports = api;

  /* ---------- da qui in giù solo browser ---------- */
  if(typeof document === "undefined") return;
  if(G.__BRACIERE_PLAYER_MODE__) return;
  if(/panel=/.test((G.location && G.location.hash) || "")) return;

  function $(sel, root){ return (root || document).querySelector(sel); }
  function toast(msg, isErr){
    if(typeof G.showGlobalToast === "function")
      G.showGlobalToast(msg, !!isErr);
  }
  function archStatus(msg, isErr){
    if(typeof G.setArchStatus === "function")
      G.setArchStatus(msg, !!isErr);
    else toast(msg, isErr);
  }
  function catalogCount(){
    return Array.isArray(G.__braciereBestiary)
      ? G.__braciereBestiary.length : 0;
  }
  function countsNow(){
    return v22CountExamples(G.state || {}, catalogCount());
  }

  /* Salta una sola volta il confirm interno di handleOpenedParsed
     dopo che abbiamo già chiesto noi PRIMA di aprire il selettore:
     niente doppia domanda, niente perdita dati. */
  var v22SkipNextOpenConfirm = false;
  if(typeof G.confirmDiscardIfDirty === "function" &&
     !G.confirmDiscardIfDirty.__v22Wrapped){
    var origConfirm = G.confirmDiscardIfDirty;
    var wrapped = function(label){
      if(v22SkipNextOpenConfirm && /^Aprire/.test(String(label || ""))){
        v22SkipNextOpenConfirm = false;
        return Promise.resolve(true);
      }
      return origConfirm(label);
    };
    wrapped.__v22Wrapped = true;
    try{ G.confirmDiscardIfDirty = wrapped; }catch(e){}
  }
  function guardDirty(actionLabel){
    if(typeof G.confirmDiscardIfDirty === "function")
      return G.confirmDiscardIfDirty(actionLabel);
    if(!G.campaignDirty) return Promise.resolve(true);
    if(typeof G.confirmDialog === "function")
      return G.confirmDialog("Modifiche non salvate",
        "La campagna ha modifiche non salvate su file. " +
        actionLabel + " le farà perdere.", "Continua senza salvare");
    return Promise.resolve(false);
  }

  /* Copia di sicurezza della campagna corrente prima di Nuova/Apri/
     Recente: se localStorage è pieno (mappa immagine grande) si
     avvisa ma non si blocca — la conferma sulle modifiche non
     salvate è già stata data dall'utente. */
  function snapshotPreviousCampaign(){
    try{
      var snap = {
        at:new Date().toISOString(),
        name:(G.state && G.state.campaignName) || "Campagna",
        state:G.state
      };
      G.localStorage.setItem(V22_PREV_CAMPAIGN_KEY,
        JSON.stringify(snap));
      v22PrevCache = snap;
      return true;
    }catch(e){ return false; }
  }
  /* Cache: lo snapshot può pesare MB (mappa immagine), non va
     riparsato a ogni poll. Si invalida alle nostre scritture. */
  var v22PrevCache; /* undefined = da leggere */
  function previousCampaign(){
    if(v22PrevCache !== undefined) return v22PrevCache;
    try{
      var raw = G.localStorage.getItem(V22_PREV_CAMPAIGN_KEY);
      if(!raw){ v22PrevCache = null; return null; }
      var data = JSON.parse(raw);
      v22PrevCache = data && data.state ? data : null;
    }catch(e){ v22PrevCache = null; }
    return v22PrevCache;
  }

  /* ---------- barra campagna ---------- */
  var bar = null, recentsPanel = null, lastBarSig = "", lastCountsSig = "";

  function buildBar(){
    if(bar || $("#v22CampaignBar")) { bar = $("#v22CampaignBar"); return; }
    bar = document.createElement("div");
    bar.id = "v22CampaignBar";
    bar.className = "v22-campaign-bar";
    bar.setAttribute("role", "region");
    bar.setAttribute("aria-label", "Campagna: nuova, apri, salva, recenti");
    bar.innerHTML =
      '<span class="v22-campaign-title">Campagna</span>' +
      '<input id="v22CampaignName" class="v22-campaign-name" type="text" ' +
        'maxlength="80" autocomplete="off" ' +
        'aria-label="Nome della campagna" placeholder="Nome della campagna">' +
      '<span id="v22CampaignState" class="v22-campaign-state" ' +
        'role="status"></span>' +
      '<span class="v22-campaign-actions">' +
        '<button type="button" class="btn small" id="v22NewBtn" ' +
          'title="Crea una nuova campagna (vuota o con esempi)">＋ Nuova</button>' +
        '<button type="button" class="btn small" id="v22OpenBtn" ' +
          'title="Apri un file campagna .braciere">Apri…</button>' +
        '<button type="button" class="btn small primary" id="v22SaveBtn" ' +
          'title="Salva la campagna (Ctrl/Cmd+S)">Salva</button>' +
        '<button type="button" class="btn small" id="v22SaveAsBtn" ' +
          'title="Salva la campagna con un altro nome">Salva con nome…</button>' +
        '<button type="button" class="btn small" id="v22RecentsBtn" ' +
          'aria-expanded="false" aria-haspopup="true" ' +
          'title="Campagne recenti su questo dispositivo">Recenti ▾</button>' +
      '</span>';
    recentsPanel = document.createElement("div");
    recentsPanel.id = "v22RecentsPanel";
    recentsPanel.className = "v22-recents-panel";
    recentsPanel.hidden = true;
    recentsPanel.setAttribute("role", "menu");
    recentsPanel.setAttribute("aria-label", "Campagne recenti");

    var header = $("header.topbar");
    if(header && header.parentNode){
      header.parentNode.insertBefore(recentsPanel, header.nextSibling);
      header.parentNode.insertBefore(bar, header.nextSibling);
    }else{
      document.body.insertBefore(recentsPanel, document.body.firstChild);
      document.body.insertBefore(bar, document.body.firstChild);
    }

    $("#v22NewBtn", bar).addEventListener("click", v22NewCampaignFlow);
    $("#v22OpenBtn", bar).addEventListener("click", v22OpenFlow);
    $("#v22SaveBtn", bar).addEventListener("click", function(){
      if(typeof G.saveCampaignSmart === "function") G.saveCampaignSmart();
      else { var b = $("#saveCampaignBtn"); if(b) b.click(); }
      setTimeout(syncBar, 400);
    });
    $("#v22SaveAsBtn", bar).addEventListener("click", function(){
      if(typeof G.saveCampaignFile === "function") G.saveCampaignFile();
      else { var b = $("#saveCampaignAsBtn"); if(b) b.click(); }
      setTimeout(syncBar, 400);
    });
    $("#v22RecentsBtn", bar).addEventListener("click", toggleRecents);
    var nameInput = $("#v22CampaignName", bar);
    nameInput.addEventListener("input", function(){
      if(!G.state) return;
      G.state.campaignName = nameInput.value.slice(0, 80);
      if(typeof G.save === "function") G.save();
      if(typeof G.updateCampaignUI === "function") G.updateCampaignUI();
      syncBar(true);
    });
    document.addEventListener("click", function(e){
      if(recentsPanel && !recentsPanel.hidden &&
         !recentsPanel.contains(e.target) &&
         e.target.id !== "v22RecentsBtn")
        closeRecents();
    });
    document.addEventListener("keydown", function(e){
      if(e.key === "Escape") closeRecents();
    });
    syncBar();
  }

  function syncBar(keepNameFocus){
    if(!bar) return;
    var st = G.state || {};
    var name = st.campaignName || "Campagna senza nome";
    var label = v22CampaignStatusLabel(!!G.campaignDirty,
      !!G.campaignFileSaved, G.campaignPath || null);
    var sig = name + "|" + label;
    if(sig === lastBarSig && !keepNameFocus) return;
    lastBarSig = sig;
    var input = $("#v22CampaignName", bar);
    if(input && document.activeElement !== input) input.value = name;
    var stateEl = $("#v22CampaignState", bar);
    if(stateEl){
      stateEl.textContent = label;
      stateEl.classList.toggle("v22-dirty", !!G.campaignDirty);
    }
    bar.classList.toggle("v22-dirty", !!G.campaignDirty);
  }

  /* ---------- recenti ---------- */
  function closeRecents(){
    if(recentsPanel) recentsPanel.hidden = true;
    var btn = bar && $("#v22RecentsBtn", bar);
    if(btn) btn.setAttribute("aria-expanded", "false");
  }
  function toggleRecents(){
    if(!recentsPanel) return;
    if(!recentsPanel.hidden){ closeRecents(); return; }
    recentsPanel.hidden = false;
    var btn = $("#v22RecentsBtn", bar);
    if(btn) btn.setAttribute("aria-expanded", "true");
    recentsPanel.innerHTML =
      '<p class="v22-recents-empty">Carico le campagne recenti…</p>';
    loadRecents().then(renderRecentsPanel).catch(function(){
      renderRecentsPanel([]);
    });
  }
  function loadRecents(){
    if(typeof G.isTauri === "function" && G.isTauri() &&
       typeof G.tauriInvoke === "function"){
      return G.tauriInvoke("list_recent_campaigns", {})
        .then(function(list){ return v22ParseRecents(list); });
    }
    var raw = null;
    try{ raw = G.localStorage.getItem(V22_RECENTS_KEY); }catch(e){}
    return Promise.resolve(v22ParseRecents(raw));
  }
  function renderRecentsPanel(list){
    if(!recentsPanel) return;
    if(!list.length){
      recentsPanel.innerHTML = '<p class="v22-recents-empty">' +
        'Nessuna campagna recente su questo dispositivo. ' +
        'Salva la campagna attuale con «Salva» o aprine una con ' +
        '«Apri…»: la ritroverai qui.</p>';
      return;
    }
    recentsPanel.innerHTML =
      '<p class="v22-recents-head">Campagne recenti</p>' +
      list.map(function(r, i){
        var when = v22FormatRecentDate(r.modified);
        return '<button type="button" class="v22-recent-item" ' +
          'role="menuitem" data-v22-recent="' + i + '">' +
          '<span class="v22-recent-name">' + v22Esc(r.name) + '</span>' +
          (when ? '<small>' + v22Esc(when) + '</small>' : '') +
          '</button>';
      }).join("");
    Array.prototype.forEach.call(
      recentsPanel.querySelectorAll("[data-v22-recent]"),
      function(btn){
        btn.addEventListener("click", function(){
          openRecent(list[+btn.getAttribute("data-v22-recent")]);
        });
      });
  }
  function openRecent(r){
    if(!r) return;
    closeRecents();
    guardDirty("Aprire «" + r.name + "»").then(function(ok){
      if(!ok) return;
      snapshotPreviousCampaign();
      if(r.path && typeof G.isTauri === "function" && G.isTauri() &&
         typeof G.tauriInvoke === "function"){
        G.tauriInvoke("load_campaign_path", { path:r.path })
          .then(function(res){
            var parsed;
            try{ parsed = G.parseCampaignText(res.contents); }
            catch(e){ archStatus(e.message, true); return; }
            if(typeof G.loadCampaignParsed === "function")
              G.loadCampaignParsed(parsed, r.path);
            syncBar(); syncCounts(true);
          })
          .catch(function(err){
            archStatus("Apertura non riuscita: " +
              (err && err.message ? err.message : err), true);
          });
      }else{
        /* Nel browser le recenti sono un promemoria: il file va
           scelto dal selettore (come in refreshRecents esistente). */
        archStatus("Scegli il file .braciere di «" + r.name +
          "» per riaprirla.");
        v22SkipNextOpenConfirm = true;
        if(typeof G.openCampaign === "function") G.openCampaign();
      }
    });
  }

  /* ---------- nuova / apri ---------- */
  function blankCharacter(){
    var raw = v22BlankCharacterRaw();
    if(typeof G.sanitizeCharacter === "function"){
      try{ return G.sanitizeCharacter(raw, 0); }catch(e){}
    }
    raw.id = "pg-nuovo";
    return raw;
  }

  /* Replica i passi di newCampaign() esistente (reset editor, path,
     autosave, UI) ma con lo stato scelto dall'utente. */
  function installNewState(newState, statusMsg){
    snapshotPreviousCampaign();
    G.state = newState;
    if(typeof G.ensureCampaignShape === "function")
      G.ensureCampaignShape();
    if(G.state.characters && G.state.characters.length &&
       !G.state.selectedId)
      G.state.selectedId = G.state.characters[0].id;
    if(typeof G.setCampaignPath === "function") G.setCampaignPath(null);
    G.selectedTokenRef = { kind:"char", id:G.state.selectedId };
    G.selectedTemplateId = null;
    G.ruler = { points:[], preview:null, done:false };
    if(G.fogCache) G.fogCache.key = "";
    G.mapImg = null;
    if(typeof G.resetEditorState === "function") G.resetEditorState();
    if(typeof G.setToolMode === "function") G.setToolMode("muovi");
    if(typeof G.save === "function") G.save();
    if(typeof G.refreshAll === "function") G.refreshAll();
    if(typeof G.fitView === "function") G.fitView();
    G.autosaveAllowFile = false;
    G.lastAutosaveContents = null;
    if(typeof G.noteCampaignSaved === "function")
      G.noteCampaignSaved(false);
    if(typeof G.refreshRecents === "function") G.refreshRecents();
    archStatus(statusMsg);
    toast(statusMsg);
    lastBarSig = ""; syncBar(); syncCounts(true);
    var inp = $("#v22CampaignName", bar);
    if(inp){ inp.focus(); inp.select(); }
  }

  function v22NewCampaignFlow(){
    closeRecents();
    guardDirty("Creare una nuova campagna").then(function(ok){
      if(!ok) return;
      var create = function(withExamples){
        if(typeof G.defaultState !== "function"){
          archStatus("Non riesco a creare la campagna: ricarica " +
            "la pagina e riprova.", true);
          return;
        }
        var fresh = G.defaultState();
        if(withExamples){
          installNewState(v22MakeExampleState(fresh),
            "Nuova campagna con esempi pronta: rinominala nella " +
            "barra Campagna e salvala con «Salva».");
        }else{
          installNewState(
            v22MakeEmptyState(fresh, blankCharacter()),
            "Nuova campagna vuota pronta: nessun mostro né NPC di " +
            "esempio. Rinominala e salvala con «Salva».");
        }
      };
      if(typeof G.choiceDialog === "function"){
        G.choiceDialog("Nuova campagna",
          "Come vuoi partire? «Vuota» non contiene mostri, NPC né " +
          "personaggi di esempio (solo una scheda bianca e una " +
          "mappa vuota): il catalogo SRD resta comunque disponibile " +
          "in Mostri. «Con esempi» include i 12 mostri e i 3 " +
          "personaggi di prova, eliminabili in blocco in seguito. " +
          "La campagna attuale resta recuperabile da Archivio " +
          "finché non ne crei un'altra.",
          "Vuota, senza esempi", "Con gli esempi")
          .then(function(choice){
            if(choice === "cancel") return;
            create(choice !== "ok");
          });
      }else{
        create(false);
      }
    });
  }

  function v22OpenFlow(){
    closeRecents();
    guardDirty("Aprire un'altra campagna").then(function(ok){
      if(!ok) return;
      snapshotPreviousCampaign();
      v22SkipNextOpenConfirm = true;
      if(typeof G.openCampaign === "function") G.openCampaign();
      else {
        var b = $("#openCampaignBtn");
        if(b) b.click();
      }
      setTimeout(function(){ syncBar(); syncCounts(true); }, 600);
    });
  }

  /* ---------- conteggi, badge, elimina esempi ---------- */
  function countsHtml(counts){
    var ex = counts.examples
      ? ' · <b>' + counts.examples + ' di esempio</b> (' +
        counts.exampleMonsters + ' mostri, ' +
        counts.exampleCharacters + ' personaggi)'
      : ' · nessun esempio';
    return '<p class="v22-counts-text">' +
      '<b>Catalogo SRD:</b> ' + counts.catalog + ' mostri pronti ' +
      'da usare — non stanno nella tua campagna e non si eliminano. ' +
      '<b>I miei:</b> ' + counts.myMonsters + ' mostri, ' +
      counts.myNpcs + ' NPC, ' + counts.myCharacters +
      ' personaggi' + ex + '.</p>';
  }
  function countsButtonsHtml(counts){
    var prev = previousCampaign();
    return '<span class="v22-counts-actions">' +
      (counts.examples
        ? '<button type="button" class="btn small danger" ' +
          'data-v22-delete-examples>Elimina esempi (' +
          counts.examples + ')</button>'
        : '') +
      (examplesBackup()
        ? '<button type="button" class="btn small" ' +
          'data-v22-restore-examples>Ripristina esempi eliminati</button>'
        : '') +
      (prev
        ? '<button type="button" class="btn small" ' +
          'data-v22-restore-prev>Recupera campagna precedente («' +
          v22Esc(prev.name) + '»)</button>'
        : '') +
      '</span>';
  }

  function ensureCountsBoxes(){
    var list = $("#myCollectionList");
    if(list && !$("#v22CountsMy")){
      var box = document.createElement("div");
      box.id = "v22CountsMy";
      box.className = "v22-counts";
      list.parentNode.insertBefore(box, list);
    }
    var archCard = $("#tab-archivio .arch-card");
    if(archCard && !$("#v22CountsArch")){
      var box2 = document.createElement("div");
      box2.id = "v22CountsArch";
      box2.className = "v22-counts";
      var h = archCard.querySelector("h3");
      if(h && h.nextSibling)
        archCard.insertBefore(box2, h.nextSibling);
      else archCard.appendChild(box2);
    }
  }

  function syncCounts(force){
    ensureCountsBoxes();
    var counts = countsNow();
    var prev = previousCampaign();
    var sig = [counts.catalog, counts.myMonsters, counts.myNpcs,
      counts.myCharacters, counts.examples,
      examplesBackup() ? 1 : 0,
      prev ? prev.name + prev.at : ""].join("|");
    if(!force && sig === lastCountsSig) return;
    lastCountsSig = sig;
    var html = countsHtml(counts) + countsButtonsHtml(counts);
    ["#v22CountsMy", "#v22CountsArch"].forEach(function(sel){
      var el = $(sel);
      if(el) el.innerHTML = html;
    });
    badgeExamples();
  }

  /* Badge «esempio» sulle righe di renderMyCollection: le righe
     portano data-my-del="mostro:<id>" / "NPC:<id>". */
  var badging = false;
  function badgeExamples(){
    var list = $("#myCollectionList");
    if(!list || badging || !G.state) return;
    badging = true;
    try{
      var exampleIds = {};
      v22Arr(G.state.monsters).forEach(function(m){
        if(v22IsExampleMonster(m)) exampleIds[m.id] = true;
      });
      Array.prototype.forEach.call(
        list.querySelectorAll(".my-collection-item"),
        function(row){
          var del = row.querySelector("[data-my-del]");
          var key = del ? del.getAttribute("data-my-del") : "";
          var id = key.split(":").slice(1).join(":");
          var has = !!row.querySelector(".v22-example-badge");
          if(exampleIds[id] && !has){
            var badge = document.createElement("span");
            badge.className = "v22-example-badge";
            badge.textContent = "esempio";
            badge.title = "Scheda di esempio di Braciere: " +
              "eliminala in blocco con «Elimina esempi» o " +
              "modificala per farla tua.";
            var nm = row.querySelector(".nm");
            if(nm) nm.appendChild(badge);
            else row.insertBefore(badge, row.firstChild);
          }else if(!exampleIds[id] && has){
            row.querySelector(".v22-example-badge").remove();
          }
        });
    }finally{ badging = false; }
  }

  var v22BackupCache; /* undefined = da leggere */
  function examplesBackup(){
    if(v22BackupCache !== undefined) return v22BackupCache;
    try{
      var raw = G.localStorage.getItem(V22_EXAMPLES_BACKUP_KEY);
      if(!raw){ v22BackupCache = null; return null; }
      var data = JSON.parse(raw);
      v22BackupCache = data && (v22Arr(data.monsters).length ||
        v22Arr(data.characters).length) ? data : null;
    }catch(e){ v22BackupCache = null; }
    return v22BackupCache;
  }

  function refreshAfterCollectionChange(){
    if(typeof G.save === "function") G.save();
    if(typeof G.__braciereRenderMyCollection === "function")
      G.__braciereRenderMyCollection();
    if(typeof G.renderMonsterEditor === "function")
      G.renderMonsterEditor();
    if(typeof G.__braciereRenderNpcs === "function")
      G.__braciereRenderNpcs();
    if(typeof G.renderSheet === "function") G.renderSheet();
    if(typeof G.renderTokens === "function") G.renderTokens();
    if(typeof G.updateCampaignUI === "function") G.updateCampaignUI();
    lastBarSig = ""; syncBar(); syncCounts(true);
  }

  function deleteExamplesFlow(){
    var counts = countsNow();
    if(!counts.examples){
      toast("Nessun esempio da eliminare: la raccolta è già tua.");
      return;
    }
    var doDelete = function(){
      var stripped = v22StripExamples(G.state);
      /* snapshot persistente PRIMA di toccare lo stato */
      try{
        var backup = {
          at:new Date().toISOString(),
          monsters:stripped.removedMonsters,
          characters:stripped.removedCharacters
        };
        G.localStorage.setItem(V22_EXAMPLES_BACKUP_KEY,
          JSON.stringify(backup));
        v22BackupCache = backup;
      }catch(e){
        toast("Non riesco a salvare la copia di sicurezza degli " +
          "esempi su questo dispositivo: annullo per non perdere " +
          "dati.", true);
        return;
      }
      var beforeMonsters = G.state.monsters;
      var beforeCharacters = G.state.characters;
      var beforeSelected = G.state.selectedId;
      var beforeSelectedMonster = G.state.selectedMonsterId;
      G.state.monsters = stripped.monsters;
      G.state.characters = stripped.characters.length
        ? stripped.characters : [blankCharacter()];
      if(!G.state.characters.some(function(c){
           return c.id === G.state.selectedId; }))
        G.state.selectedId = G.state.characters[0].id;
      if(!G.state.monsters.some(function(m){
           return m.id === G.state.selectedMonsterId; }))
        G.state.selectedMonsterId = G.state.monsters.length
          ? G.state.monsters[0].id : null;
      if(G.state.encounter && G.state.encounter.qty){
        stripped.removedMonsters.forEach(function(m){
          delete G.state.encounter.qty[m.id];
        });
      }
      refreshAfterCollectionChange();
      var msg = stripped.removed + " esempi eliminati dalla " +
        "raccolta. Il catalogo SRD è intatto.";
      toast(msg);
      archStatus(msg);
      if(typeof G.__braciereUndo === "function"){
        G.__braciereUndo(msg, function(){
          G.state.monsters = beforeMonsters;
          G.state.characters = beforeCharacters;
          G.state.selectedId = beforeSelected;
          G.state.selectedMonsterId = beforeSelectedMonster;
          refreshAfterCollectionChange();
          toast("Esempi ripristinati.");
        });
      }
    };
    if(typeof G.confirmDialog === "function"){
      G.confirmDialog("Eliminare gli esempi?",
        v22DeleteExamplesText(counts), "Elimina esempi")
        .then(function(ok){ if(ok) doDelete(); });
    }else doDelete();
  }

  function restoreExamplesFlow(){
    var backup = examplesBackup();
    if(!backup){
      toast("Nessun esempio eliminato da ripristinare.");
      return;
    }
    var monsterIds = {}, characterIds = {};
    v22Arr(G.state.monsters).forEach(function(m){
      monsterIds[m.id] = true; });
    v22Arr(G.state.characters).forEach(function(c){
      characterIds[c.id] = true; });
    var added = 0;
    v22Arr(backup.monsters).forEach(function(m){
      if(!monsterIds[m.id] && G.state.monsters.length < 200){
        G.state.monsters.push(m); added++;
      }
    });
    v22Arr(backup.characters).forEach(function(c){
      if(!characterIds[c.id] && G.state.characters.length < 24){
        G.state.characters.push(c); added++;
      }
    });
    refreshAfterCollectionChange();
    toast(added ? added + " esempi ripristinati nella raccolta."
                : "Gli esempi erano già nella raccolta.");
  }

  function restorePreviousFlow(){
    var prev = previousCampaign();
    if(!prev){
      toast("Nessuna campagna precedente da recuperare.");
      return;
    }
    guardDirty("Recuperare «" + prev.name + "»").then(function(ok){
      if(!ok) return;
      var current = { at:new Date().toISOString(),
        name:(G.state && G.state.campaignName) || "Campagna",
        state:G.state };
      var restored = prev.state;
      if(typeof G.sanitizeState === "function"){
        try{ restored = G.sanitizeState(v22Clone(prev.state)); }
        catch(e){}
      }
      G.state = restored;
      if(typeof G.ensureCampaignShape === "function")
        G.ensureCampaignShape();
      if(typeof G.setCampaignPath === "function")
        G.setCampaignPath(null);
      G.selectedTokenRef = { kind:"char", id:G.state.selectedId };
      G.selectedTemplateId = null;
      G.ruler = { points:[], preview:null, done:false };
      if(G.fogCache) G.fogCache.key = "";
      G.mapImg = null;
      if(typeof G.resetEditorState === "function")
        G.resetEditorState();
      if(typeof G.setToolMode === "function") G.setToolMode("muovi");
      if(typeof G.save === "function") G.save();
      if(typeof G.refreshAll === "function") G.refreshAll();
      if(typeof G.fitView === "function") G.fitView();
      G.autosaveAllowFile = false;
      G.lastAutosaveContents = null;
      if(typeof G.noteCampaignSaved === "function")
        G.noteCampaignSaved(false);
      /* scambio: la campagna sostituita diventa la "precedente" */
      try{
        G.localStorage.setItem(V22_PREV_CAMPAIGN_KEY,
          JSON.stringify(current));
        v22PrevCache = current;
      }catch(e){ v22PrevCache = undefined; }
      var msg = "Campagna «" + prev.name + "» recuperata. " +
        "Salvala con «Salva» per tenerla come file .braciere.";
      archStatus(msg); toast(msg);
      lastBarSig = ""; syncBar(); syncCounts(true);
    });
  }

  /* ---------- agganci globali ---------- */
  function init(){
    buildBar();
    ensureCountsBoxes();
    syncCounts(true);

    /* I pulsanti esistenti in Archivio passano dagli stessi flussi:
       conferma PRIMA di Nuova/Apri e scelta vuota/esempi anche da lì.
       Capture + stopPropagation: il listener originale
       (newCampaign/openCampaign in bindExtensionEvents) non parte. */
    document.addEventListener("click", function(e){
      var t = e.target;
      if(!t || !t.closest) return;
      if(t.closest("#newCampaignBtn")){
        e.preventDefault(); e.stopPropagation();
        v22NewCampaignFlow();
      }else if(t.closest("#openCampaignBtn")){
        e.preventDefault(); e.stopPropagation();
        v22OpenFlow();
      }else if(t.closest("[data-v22-delete-examples]")){
        deleteExamplesFlow();
      }else if(t.closest("[data-v22-restore-examples]")){
        restoreExamplesFlow();
      }else if(t.closest("[data-v22-restore-prev]")){
        restorePreviousFlow();
      }
    }, true);

    /* La lista «I miei» viene ridisegnata da renderMyCollection()
       interna: osserviamo e rimettiamo badge/conteggi. */
    var list = $("#myCollectionList");
    if(list && typeof MutationObserver !== "undefined"){
      new MutationObserver(function(){
        if(!badging){ badgeExamples(); syncCounts(false); }
      }).observe(list, { childList:true });
    }
    /* Stato campagna: chip esistente + poll leggero di sicurezza
       (campaignDirty cambia in molti punti del codice). */
    var chip = $("#campaignChip");
    if(chip && typeof MutationObserver !== "undefined"){
      new MutationObserver(function(){ syncBar(); })
        .observe(chip, { childList:true, subtree:true,
                         characterData:true, attributes:true });
    }
    setInterval(function(){ syncBar(); syncCounts(false); }, 1200);
  }

  if(document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", init);
  else init();

  api.v22NewCampaignFlow = v22NewCampaignFlow;
  api.v22OpenFlow = v22OpenFlow;
  api.v22DeleteExamplesFlow = deleteExamplesFlow;
})();
