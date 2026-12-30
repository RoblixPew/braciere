
/* Braciere 3.2 — filone 3D (evoluzione slice-e 3.0) */
/* =====================================================================
   Braciere 4.0.1 — mappa 3D (Three.js): sinistro pedine/oggetti,
   destro ruota camera, centrale sposta, rotella zoom sul cursore,
   WASD e Spazio reset; touch un dito ruota, due dita pan/pizzico.
   inerzia, zoom verso il cursore, preset vista, modelli procedurali
   leggeri (personaggi/mostri/oggetti), editor di costruzione in 3D
   che scrive in state.drawing.objects (campi rot/lvl/col/mat
   opzionali, vedi sanitizeDrawing) e qualità adattiva pensata per
   GPU modeste su monitor 5K (tetto pixel di rendering, instancing
   dei muri, ombre e FPS limitati per livello).
   Base 3.0 — Slice E: mappa 3D (Three.js).
   LAYER ADDITIVO: incollare come ultimo <script> prima di </body>
   in index.html (2.2.0), DOPO assets/three.min.js (Three r186,
   globale window.THREE, già caricato per i dadi 3D) e dopo gli
   script principali. Non modifica il sorgente: legge lo stato
   globale esistente e aggiunge un overlay 3D sopra le superfici
   mappa già presenti:
     - DM:        #mapViewport            (dati: window.state)
     - anteprima: #playerPreview .player-map (dati: snapshot sanificato)
     - finestra:  #playerWindow  .player-map (dati: snapshot sanificato)
     - sessione:  joinState.screen.mapEl     (dati: joinState.lastSnap)
   SICUREZZA VISTA GIOCATORI: le superfici giocatori leggono SOLO lo
   snapshot sanificato (buildPlayerSnapshot / localStorage
   "braciere-vista-giocatori-v1" / joinState.lastSnap), mai `state`;
   in più le pedine vengono ri-filtrate qui (visible !== false e
   fuori nebbia con la stessa semantica di pointFogged), così una
   pedina nascosta o sotto nebbia non viene proprio creata in scena.
   Sincronizzazione: polling leggero (300 ms) con firma dei dati
   rilevanti; il drag 3D scrive token.x/y e chiama gli hook già
   esistenti (save(), window.__braciereTokenMoved, joinSendMove).
   Preferenze locali (toggle 2D/3D, camera): localStorage
   "braciere-mappa3d-v1". Aspetto pedina scelto dal DM: salvato
   anche in entity.look3d nella campagna e nello snapshot
   giocatori sanificato; le vecchie prefs locali vengono migrate.
   Modelli: primitivi Three originali (eroe/mostro/NPC/drago),
   nessuna risorsa esterna. Fallback: senza WebGL/Three resta il 2D.
   ===================================================================== */
(function () {
  "use strict";
  var G = typeof window !== "undefined" ? window : globalThis;
  if (G.__braciere30E) return;
  G.__braciere30E = true;

  /* ================= costanti ================= */
  var PREF_KEY = "braciere-mappa3d-v1";
  var geoCache = {}, matCache = {};
  var SNAPSHOT_KEY = "braciere-vista-giocatori-v1";
  var MAX_TOKENS_3D = 80;        /* cap prestazione pedine renderizzate */
  var MAX_WALL_SEGMENTS = 900;   /* cap segmenti muro estrusi */
  var MAX_OBJECTS_3D = 250;      /* cap oggetti editor / etichette */
  var WALL_H = 1.12;             /* altezza muri in quadretti */
  var FOG_Y = 1.62;              /* piano nebbia sopra muri e pedine */
  /* Catalogo modelli pedina (originali, primitivi leggeri).
     Categorie per il menu: classi, specie, mestieri, mostri, animali. */
  var MODEL_GROUPS = [
    { label: "Classi", models: [
      ["eroe","Eroe"],["cavaliere","Cavaliere"],["paladino","Paladino"],
      ["arciere","Arciere"],["ranger","Ranger"],["mago","Mago"],
      ["stregone","Stregone"],["warlock","Warlock"],
      ["chierico","Chierico"],["druido","Druido"],["barbaro","Barbaro"],
      ["ladro","Ladro"],["monaco","Monaco"],["bardo","Bardo"],
      ["inventore","Inventore"]] },
    { label: "Specie", models: [
      ["umano","Umano"],["elfo","Elfo"],["nano","Nano"],
      ["halfling","Halfling"],["gnomo","Gnomo"],["mezzelfo","Mezzelfo"],
      ["mezzorco","Mezzorco"],["dragonide","Dragonide"],
      ["tiefling","Tiefling"]] },
    { label: "Mestieri e PNG", models: [
      ["npc","PNG"],["mercante","Mercante"],["fabbro","Fabbro"],
      ["guardia","Guardia"],["nobile","Nobile"],
      ["contadino","Contadino"],["locandiere","Locandiere"],
      ["cultista","Cultista"],["bandito","Bandito"],["pirata","Pirata"]] },
    { label: "Mostri", models: [
      ["goblin","Goblin"],["coboldo","Coboldo"],["orco","Orco"],
      ["hobgoblin","Hobgoblin"],["bugbear","Bugbear"],["ogre","Ogre"],
      ["troll","Troll"],["gigante","Gigante"],["ciclope","Ciclope"],
      ["minotauro","Minotauro"],["centauro","Centauro"],
      ["arpia","Arpia"],["medusa","Medusa"],["scheletro","Scheletro"],
      ["zombie","Zombie"],["ghoul","Ghoul"],["mummia","Mummia"],
      ["vampiro","Vampiro"],["fantasma","Fantasma"],["slime","Slime"],
      ["mimic","Mimic"],["golem","Golem"],["demone","Demone"],
      ["diavolo","Diavolo"],["angelo","Angelo"],
      ["elementale-fuoco","Elementale del fuoco"],
      ["elementale-acqua","Elementale dell'acqua"],
      ["elementale-terra","Elementale della terra"],
      ["elementale-aria","Elementale dell'aria"],
      ["pianta","Pianta carnivora"],["fungo","Fungo ambulante"],
      ["lich","Lich"],["occhio","Occhio fluttuante"],
      ["elementale","Elementale"],
      ["mostro","Mostro"],["viverna","Viverna"],["grifone","Grifone"],
      ["unicorno","Unicorno"],["idra","Idra"],["drago","Drago"]] },
    { label: "Animali", models: [
      ["lupo","Lupo"],["cane","Cane"],["gatto","Gatto"],["orso","Orso"],
      ["cavallo","Cavallo"],["cinghiale","Cinghiale"],["cervo","Cervo"],
      ["coniglio","Coniglio"],["volpe","Volpe"],["gufo","Gufo"],
      ["corvo","Corvo"],["falco","Falco"],["pipistrello","Pipistrello"],
      ["serpente","Serpente"],["rana","Rana"],["ragno","Ragno"],
      ["scorpione","Scorpione"],["granchio","Granchio"],
      ["squalo","Squalo"],["tartaruga","Tartaruga"]] }
  ];
  var MODELS = [], MODEL_LABELS = {};
  MODEL_GROUPS.forEach(function (g) {
    g.models.forEach(function (m) {
      MODELS.push(m[0]); MODEL_LABELS[m[0]] = m[1];
    });
  });
  /* Armi in mano (mano principale) ed equipaggiamento secondario.
     "predefinita" = arma propria del modello; "nessuna" = mani vuote. */
  var WEAPONS = [
    ["predefinita","Arma del modello"],["nessuna","Nessuna"],
    ["spada","Spada"],["spadone","Spadone"],["ascia","Ascia"],
    ["ascia-doppia","Ascia doppia"],["arco","Arco"],
    ["balestra","Balestra"],["bastone","Bastone"],["scettro","Scettro"],
    ["lancia","Lancia"],["alabarda","Alabarda"],["daga","Daga"],
    ["mazza","Mazza"],["martello","Martello"],["falce","Falce"],
    ["frusta","Frusta"],["fionda","Fionda"]];
  var OFFHANDS = [
    ["predefinita","Seconda mano del modello"],["nessuna","Nessuna"],
    ["scudo","Scudo"],["scudo-torre","Scudo torre"],["daga","Daga"],
    ["torcia","Torcia"],["libro","Libro"],["orbe","Orbe"],
    ["lanterna","Lanterna"],["pozione","Pozione"],["liuto","Liuto"]];
  var WEAPON_IDS = WEAPONS.map(function (w) { return w[0]; });
  var OFFHAND_IDS = OFFHANDS.map(function (w) { return w[0]; });
  /* Parti colorabili singolarmente (vuoto = colore automatico). */
  var COLOR_PARTS = [
    ["corpo","Corpo"],["vesti","Vesti"],["armatura","Armatura"],
    ["capelli","Capelli"],["arma","Arma"]];
  /* Oggetto tenuto in mano, scelto per pedina (override). */
  var HELD_ITEMS = ["", "spada", "scudo", "arco", "balestra",
    "bastone", "ascia", "pugnale", "lancia", "mazza", "libro",
    "pozione", "torcia", "liuto", "sfera"];
  var HELD_LABELS = { "": "Automatico / nessuno", spada: "Spada",
    scudo: "Scudo", arco: "Arco", balestra: "Balestra",
    bastone: "Bastone", ascia: "Ascia", pugnale: "Pugnale",
    lancia: "Lancia", mazza: "Mazza", libro: "Libro",
    pozione: "Pozione", torcia: "Torcia", liuto: "Liuto",
    sfera: "Sfera magica" };
  /* Limiti camera: mai sotto il pavimento, mai lontanissimi. */
  var CAM = { polMin: 0.12, polMax: 1.45, distMin: 3.5,
              distMax: 160, target: 90 };
  /* Palette costruzione: ogni voce diventa un oggetto in
     state.drawing.objects (porta = type "porta", resto "oggetto"). */
  var BUILD_TOOLS = [
    { id: "seleziona", label: "Seleziona / sposta", cat: "" },
    { id: "porta",   label: "Porta",   type: "porta",   col: "#6e4a22", mat: "legno", cat: "Strutture" },
    { id: "muro",    label: "Muro",    type: "oggetto", kind: "muro",    col: "#8a7150", mat: "pietra", cat: "Strutture" },
    { id: "tetto",   label: "Tetto",   type: "oggetto", kind: "tetto",   col: "#a03a2a", mat: "terracotta", cat: "Strutture" },
    { id: "colonna", label: "Colonna", type: "oggetto", kind: "colonna", col: "#cbb693", mat: "marmo", cat: "Strutture" },
    { id: "finestra",label: "Finestra",type: "oggetto", kind: "finestra",col: "#7fb3c8", mat: "legno", cat: "Strutture" },
    { id: "cancello",label: "Cancello",type: "oggetto", kind: "cancello",col: "#4a4a52", mat: "ferro", cat: "Strutture" },
    { id: "ponte",   label: "Ponte",   type: "oggetto", kind: "ponte",   col: "#9a6f3e", mat: "legno", cat: "Strutture" },
    { id: "scala",   label: "Scala",   type: "oggetto", kind: "scala",   col: "#cbb693", mat: "pietra", cat: "Strutture" },
    { id: "tenda",   label: "Tenda",   type: "oggetto", kind: "tenda",   col: "#b08954", mat: "legno", cat: "Strutture" },
    { id: "camino",  label: "Camino",  type: "oggetto", kind: "camino",  col: "#8a7150", mat: "pietra", cat: "Strutture" },
    { id: "pozzo",   label: "Pozzo",   type: "oggetto", kind: "pozzo",   col: "#8a7150", mat: "pietra", cat: "Strutture" },
    { id: "fontana", label: "Fontana", type: "oggetto", kind: "fontana", col: "#cbb693", mat: "marmo", cat: "Strutture" },
    { id: "tavolo",  label: "Tavolo",  type: "oggetto", kind: "tavolo",  col: "#9a6f3e", mat: "legno", cat: "Arredi" },
    { id: "sedia",   label: "Sedia",   type: "oggetto", kind: "sedia",   col: "#a87c46", mat: "legno", cat: "Arredi" },
    { id: "trono",   label: "Trono",   type: "oggetto", kind: "trono",   col: "#7a2a3a", mat: "legno", cat: "Arredi" },
    { id: "letto",   label: "Letto",   type: "oggetto", kind: "letto",   col: "#8a4a5a", mat: "legno", cat: "Arredi" },
    { id: "libreria",label: "Libreria",type: "oggetto", kind: "libreria",col: "#6e4a22", mat: "legno", cat: "Arredi" },
    { id: "tappeto", label: "Tappeto", type: "oggetto", kind: "tappeto", col: "#a03a2a", mat: "legno", cat: "Arredi" },
    { id: "baule",   label: "Baule",   type: "oggetto", kind: "baule",   col: "#8a5a2b", mat: "legno", cat: "Contenitori" },
    { id: "cassa",   label: "Cassa",   type: "oggetto", kind: "cassa",   col: "#a87c46", mat: "legno", cat: "Contenitori" },
    { id: "barile",  label: "Barile",  type: "oggetto", kind: "barile",  col: "#9a6f3e", mat: "legno", cat: "Contenitori" },
    { id: "sacco",   label: "Sacco",   type: "oggetto", kind: "sacco",   col: "#b08954", mat: "legno", cat: "Contenitori" },
    { id: "pentolone",label: "Pentolone",type: "oggetto", kind: "pentolone",col: "#3a3a40", mat: "ferro", cat: "Contenitori" },
    { id: "gabbia",  label: "Gabbia",  type: "oggetto", kind: "gabbia",  col: "#5a5a62", mat: "ferro", cat: "Contenitori" },
    { id: "carro",   label: "Carro",   type: "oggetto", kind: "carro",   col: "#9a6f3e", mat: "legno", cat: "Contenitori" },
    { id: "barca",   label: "Barca",   type: "oggetto", kind: "barca",   col: "#8a5a2b", mat: "legno", cat: "Contenitori" },
    { id: "torcia",  label: "Torcia",  type: "oggetto", kind: "torcia",  col: "#e86e28", mat: "ferro", cat: "Luci e fuoco" },
    { id: "braciere",label: "Braciere",type: "oggetto", kind: "braciere",col: "#e86e28", mat: "ferro", cat: "Luci e fuoco" },
    { id: "lampione",label: "Lampione",type: "oggetto", kind: "lampione",col: "#ffd97a", mat: "ferro", cat: "Luci e fuoco" },
    { id: "altare",  label: "Altare",  type: "oggetto", kind: "altare",  col: "#cbb693", mat: "marmo", cat: "Luoghi speciali" },
    { id: "statua",  label: "Statua",  type: "oggetto", kind: "statua",  col: "#b8b0a0", mat: "marmo", cat: "Luoghi speciali" },
    { id: "sarcofago",label: "Sarcofago",type: "oggetto", kind: "sarcofago",col: "#c9a227", mat: "oro", cat: "Luoghi speciali" },
    { id: "lapide",  label: "Lapide",  type: "oggetto", kind: "lapide",  col: "#9a948a", mat: "pietra", cat: "Luoghi speciali" },
    { id: "stele",   label: "Stele runica",type: "oggetto", kind: "stele",col: "#8a7150", mat: "pietra", cat: "Luoghi speciali" },
    { id: "cristallo",label: "Cristallo",type: "oggetto", kind: "cristallo",col: "#7fd4ff", mat: "marmo", cat: "Luoghi speciali" },
    { id: "incudine",label: "Incudine",type: "oggetto", kind: "incudine",col: "#4a4a52", mat: "ferro", cat: "Luoghi speciali" },
    { id: "rastrelliera",label: "Rastrelliera armi",type: "oggetto", kind: "rastrelliera",col: "#6e4a22", mat: "legno", cat: "Luoghi speciali" },
    { id: "bersaglio",label: "Bersaglio",type: "oggetto", kind: "bersaglio",col: "#e8e0cc", mat: "legno", cat: "Luoghi speciali" },
    { id: "trappola",label: "Trappola",type: "oggetto", kind: "trappola",col: "#a03a2a", mat: "ferro", cat: "Luoghi speciali" },
    { id: "fuoco",   label: "Fuoco da campo",type: "oggetto", kind: "fuoco",col: "#e86e28", mat: "pietra", cat: "Luci e fuoco" },
    { id: "albero",  label: "Albero",  type: "oggetto", kind: "albero",  col: "#3f6b2f", mat: "legno", cat: "Natura" },
    { id: "pino",    label: "Pino",    type: "oggetto", kind: "pino",    col: "#2f5a3a", mat: "legno", cat: "Natura" },
    { id: "palma",   label: "Palma",   type: "oggetto", kind: "palma",   col: "#4a8a3a", mat: "legno", cat: "Natura" },
    { id: "albero-morto",label: "Albero morto",type: "oggetto", kind: "albero-morto",col: "#6a5a4a", mat: "legno", cat: "Natura" },
    { id: "cespuglio",label: "Cespuglio",type: "oggetto", kind: "cespuglio",col: "#4a7a34", mat: "legno", cat: "Natura" },
    { id: "fungo",   label: "Fungo gigante",type: "oggetto", kind: "fungo",col: "#c85a4a", mat: "legno", cat: "Natura" },
    { id: "roccia",  label: "Roccia",  type: "oggetto", kind: "roccia",  col: "#7d7468", mat: "pietra", cat: "Natura" }
  ];
  /* Finiture: ruvidità/metallicità del materiale scelto. */
  var MATERIALS = {
    pietra:     { label: "Pietra",     rough: 0.95, metal: 0,    flat: true },
    legno:      { label: "Legno",      rough: 0.85, metal: 0,    flat: false },
    marmo:      { label: "Marmo",      rough: 0.32, metal: 0,    flat: false },
    terracotta: { label: "Terracotta", rough: 0.9,  metal: 0,    flat: true },
    ferro:      { label: "Ferro",      rough: 0.42, metal: 0.8,  flat: false },
    oro:        { label: "Oro",        rough: 0.3,  metal: 0.9,  flat: false }
  };
  var QUALITIES = ["auto", "bassa", "media", "alta"];

  /* ================= utilità pure (testabili) ================= */
  function isNum(v) { return typeof v === "number" && isFinite(v); }
  function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }
  function numOr(v, d) { var n = parseFloat(v); return isFinite(n) ? n : d; }
  function cleanColor(c, fallback) {
    return /^#[0-9a-f]{6}$/i.test(c || "") ? String(c).toLowerCase()
      : (fallback || "#8a6a24");
  }
  function hashStr(s) { /* FNV-1a, firma leggera per il polling */
    var h = 0x811c9dc5;
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = (h * 0x01000193) >>> 0;
    }
    return h.toString(36) + ":" + s.length;
  }
  /* Coordinate: mondo 2D in pixel (origine alto-sinistra, y giù) ->
     scena 3D in quadretti (origine centro mappa, x est, z sud, y su).
     1 unità scena = 1 quadretto (state.grid.size pixel). */
  function cellOf(grid) {
    var s = grid && isNum(grid.size) ? grid.size : 50;
    return clamp(s, 10, 400);
  }
  function worldToScene(wx, wy, map, grid) {
    var cell = cellOf(grid);
    var w = numOr(map && map.w, 1600), h = numOr(map && map.h, 1100);
    return { x: (numOr(wx, w / 2) - w / 2) / cell,
             z: (numOr(wy, h / 2) - h / 2) / cell };
  }
  function sceneToWorld(sx, sz, map, grid) {
    var cell = cellOf(grid);
    var w = numOr(map && map.w, 1600), h = numOr(map && map.h, 1100);
    return { x: sx * cell + w / 2, y: sz * cell + h / 2 };
  }
  function clampTokenPos(x, y, map) {
    var w = numOr(map && map.w, 1600), h = numOr(map && map.h, 1100);
    return { x: clamp(numOr(x, w / 2), 24, Math.max(24, w - 24)),
             y: clamp(numOr(y, h / 2), 24, Math.max(24, h - 24)) };
  }
  function snapToCell(x, y, grid) {
    var cell = cellOf(grid);
    return { x: (Math.floor(x / cell) + 0.5) * cell,
             y: (Math.floor(y / cell) + 0.5) * cell };
  }
  /* Nebbia: stessa semantica di pointInShape/pointFogged del 2.2.0
     (ops in ordine, l'ultima che copre il punto decide). */
  function pointInShape(p, shape) {
    if (!shape) return false;
    if (shape.type === "cells") {
      var cell = shape.cell || 25;
      var row = Math.floor(p.y / cell), col = Math.floor(p.x / cell);
      return (shape.runs || []).some(function (r) {
        return r[0] === row && col >= r[1] && col <= r[2];
      });
    }
    if (shape.type === "rect")
      return p.x >= shape.x && p.x <= shape.x + shape.w &&
             p.y >= shape.y && p.y <= shape.y + shape.h;
    return Math.hypot(p.x - shape.x, p.y - shape.y) <= shape.r;
  }
  function pointFogged(p, fog) {
    if (!fog || fog.mode !== "fog") return false;
    var fogged = true;
    (Array.isArray(fog.ops) ? fog.ops : []).forEach(function (op) {
      if (op && op.shape && pointInShape(p, op.shape))
        fogged = op.op === "hide";
    });
    return fogged;
  }
  /* Classificazione modello dai dati esistenti. `kind` è "char" o
     "creature" lato DM; nello snapshot giocatori c'è solo isChar e
     il nome (niente npcId/monsterId: NPC e mostri sono entrambi
     "mostro" finché l'utente non sceglie un modello a mano). */
  function classifyToken(t) {
    t = t || {};
    if (t.kind === "char" || t.isChar) return "eroe";
    if (t.npcId) return "npc";
    var hay = ((t.name || "") + " " + (t.monsterName || "") + " " +
               (t.monsterType || "")).toLowerCase();
    if (/idra|hydra/.test(hay)) return "idra";
    if (/viverna|wyvern/.test(hay)) return "viverna";
    if (/drago|dragon|dragone/.test(hay)) return "drago";
    if (/grifone|griffon/.test(hay)) return "grifone";
    if (/unicorno/.test(hay)) return "unicorno";
    if (/elementale.*fuoco|fuoco.*elementale/.test(hay)) return "elementale-fuoco";
    if (/elementale.*acqua|acqua.*elementale/.test(hay)) return "elementale-acqua";
    if (/elementale.*terra|terra.*elementale/.test(hay)) return "elementale-terra";
    if (/elementale.*aria|aria.*elementale/.test(hay)) return "elementale-aria";
    if (/golem/.test(hay)) return "golem";
    if (/mimic/.test(hay)) return "mimic";
    if (/demone|demon/.test(hay)) return "demone";
    if (/diavolo|devil/.test(hay)) return "diavolo";
    if (/angelo|celestiale|deva/.test(hay)) return "angelo";
    if (/medusa/.test(hay)) return "medusa";
    if (/arpia|harpy/.test(hay)) return "arpia";
    if (/centauro/.test(hay)) return "centauro";
    if (/minotauro/.test(hay)) return "minotauro";
    if (/ciclope/.test(hay)) return "ciclope";
    if (/ragno|spider/.test(hay)) return "ragno";
    if (/gigante|giant/.test(hay)) return "gigante";
    if (/troll/.test(hay)) return "troll";
    if (/ogre/.test(hay)) return "ogre";
    if (/bugbear/.test(hay)) return "bugbear";
    if (/hobgoblin/.test(hay)) return "hobgoblin";
    if (/coboldo|kobold/.test(hay)) return "coboldo";
    if (/goblin/.test(hay)) return "goblin";
    if (/orco|orc\b/.test(hay)) return "orco";
    if (/scheletro|skeleton/.test(hay)) return "scheletro";
    if (/zombie/.test(hay)) return "zombie";
    if (/ghoul/.test(hay)) return "ghoul";
    if (/mummia/.test(hay)) return "mummia";
    if (/vampiro/.test(hay)) return "vampiro";
    if (/fantasma|spettro|wight|ombra|banshee/.test(hay)) return "fantasma";
    if (/slime|melma|gelatinoso|gelatina|ooze/.test(hay)) return "slime";
    if (/pianta|arbusto|vigna/.test(hay)) return "pianta";
    if (/fungo|miconide/.test(hay)) return "fungo";
    if (/ragno|spider/.test(hay)) return "ragno";
    if (/scorpione/.test(hay)) return "scorpione";
    if (/serpente|snake|vipera/.test(hay)) return "serpente";
    if (/squalo|shark/.test(hay)) return "squalo";
    if (/granchio|crab/.test(hay)) return "granchio";
    if (/tartaruga/.test(hay)) return "tartaruga";
    if (/pipistrello|bat\b/.test(hay)) return "pipistrello";
    if (/gufo|owl/.test(hay)) return "gufo";
    if (/corvo|raven/.test(hay)) return "corvo";
    if (/falco|aquila|hawk/.test(hay)) return "falco";
    if (/lupo|wolf|worg/.test(hay)) return "lupo";
    if (/orso|bear/.test(hay)) return "orso";
    if (/cavallo|horse|pony|mulo/.test(hay)) return "cavallo";
    if (/cinghiale|boar/.test(hay)) return "cinghiale";
    if (/cervo|alce|deer/.test(hay)) return "cervo";
    if (/volpe|fox/.test(hay)) return "volpe";
    if (/coniglio|lepre/.test(hay)) return "coniglio";
    if (/cane|dog|mastino/.test(hay)) return "cane";
    if (/gatto|cat\b|pantera|leone|tigre/.test(hay)) return "gatto";
    if (/rana|rospo|frog/.test(hay)) return "rana";
    if (/cultista/.test(hay)) return "cultista";
    if (/bandito|brigante/.test(hay)) return "bandito";
    if (/pirata|marinaio/.test(hay)) return "pirata";
    if (/mercante|commerciante/.test(hay)) return "mercante";
    if (/fabbro/.test(hay)) return "fabbro";
    if (/nobile|re\b|regina|principe|signore/.test(hay)) return "nobile";
    if (/contadino|villico/.test(hay)) return "contadino";
    if (/locandiere|oste/.test(hay)) return "locandiere";
    if (/paladino/.test(hay)) return "paladino";
    if (/ranger/.test(hay)) return "ranger";
    if (/stregone|sorcerer/.test(hay)) return "stregone";
    if (/warlock/.test(hay)) return "warlock";
    if (/druido/.test(hay)) return "druido";
    if (/monaco|monk/.test(hay)) return "monaco";
    if (/bardo|bard/.test(hay)) return "bardo";
    if (/mago|incantatore|wizard/.test(hay)) return "mago";
    if (/arciere|cacciatore/.test(hay)) return "arciere";
    if (/chierico|sacerdote/.test(hay)) return "chierico";
    if (/barbaro|berserker/.test(hay)) return "barbaro";
    if (/ladro|rogue|assassino|furtivo/.test(hay)) return "ladro";
    if (/cavaliere|guerriero|fighter/.test(hay)) return "cavaliere";
    if (/guardia|soldato|sentinella/.test(hay)) return "guardia";
    if (/elfo|elf\b/.test(hay)) return "elfo";
    if (/nano|dwarf/.test(hay)) return "nano";
    if (/halfling/.test(hay)) return "halfling";
    if (/gnomo|gnome/.test(hay)) return "gnomo";
    if (/tiefling/.test(hay)) return "tiefling";
    if (/dragonide/.test(hay)) return "dragonide";
    return "mostro";
  }
  function sanitizePrefs(raw) {
    var out = { mode: "2d", overrides: {}, cameras: {},
                quality: "auto", snap: true };
    if (!raw || typeof raw !== "object") return out;
    if (raw.mode === "3d") out.mode = "3d";
    if (QUALITIES.indexOf(raw.quality) >= 0) out.quality = raw.quality;
    if (raw.snap === false) out.snap = false;
    if (raw.overrides && typeof raw.overrides === "object") {
      Object.keys(raw.overrides).slice(0, 300).forEach(function (k) {
        var o = raw.overrides[k];
        if (!o || typeof o !== "object") return;
        var e = {};
        if (MODELS.indexOf(o.model) >= 0) e.model = o.model;
        if (/^#[0-9a-f]{6}$/i.test(o.color || "")) e.color = o.color;
        if (/^#[0-9a-f]{6}$/i.test(o.color2 || "")) e.color2 = o.color2;
        if (HELD_ITEMS.indexOf(o.item) > 0) e.item = o.item;
        if (WEAPON_IDS.indexOf(o.weapon) >= 0 &&
            o.weapon !== "predefinita") e.weapon = o.weapon;
        if (OFFHAND_IDS.indexOf(o.offhand) >= 0 &&
            o.offhand !== "predefinita") e.offhand = o.offhand;
        if (o.colors && typeof o.colors === "object") {
          var cols = {};
          COLOR_PARTS.forEach(function (cp) {
            if (/^#[0-9a-f]{6}$/i.test(o.colors[cp[0]] || ""))
              cols[cp[0]] = o.colors[cp[0]].toLowerCase();
          });
          if (Object.keys(cols).length) e.colors = cols;
        }
        if (e.model || e.color || e.color2 || e.item || e.weapon ||
            e.offhand || e.colors)
          out.overrides[String(k).slice(0, 120)] = e;
      });
    }
    if (raw.cameras && typeof raw.cameras === "object") {
      Object.keys(raw.cameras).slice(0, 8).forEach(function (k) {
        var c = raw.cameras[k];
        if (!c || typeof c !== "object") return;
        out.cameras[k] = {
          az: clamp(numOr(c.az, 0.6), -Math.PI * 4, Math.PI * 4),
          pol: clamp(numOr(c.pol, 0.92), CAM.polMin, CAM.polMax),
          dist: clamp(numOr(c.dist, 26), CAM.distMin, CAM.distMax),
          tx: clamp(numOr(c.tx, 0), -CAM.target, CAM.target),
          tz: clamp(numOr(c.tz, 0), -CAM.target, CAM.target)
        };
      });
    }
    return out;
  }
  /* Aspetto 3D da campagna/snapshot/prefs: whitelist completa.
     Legacy item (vecchio menu oggetto in mano) viene tradotto in
     weapon/offhand anche se weapon vale "predefinita". */
  function sanitizeLook(raw) {
    var out = { weapon: "predefinita", offhand: "predefinita",
                colors: {} };
    if (!raw || typeof raw !== "object") return out;
    if (MODELS.indexOf(raw.model) >= 0) out.model = raw.model;
    if (/^#[0-9a-f]{6}$/i.test(raw.color || ""))
      out.color = String(raw.color).toLowerCase();
    if (/^#[0-9a-f]{6}$/i.test(raw.color2 || ""))
      out.color2 = String(raw.color2).toLowerCase();
    if (HELD_ITEMS.indexOf(raw.item) > 0) out.item = raw.item;
    if (WEAPON_IDS.indexOf(raw.weapon) >= 0) out.weapon = raw.weapon;
    if (OFFHAND_IDS.indexOf(raw.offhand) >= 0)
      out.offhand = raw.offhand;
    if (raw.colors && typeof raw.colors === "object")
      COLOR_PARTS.forEach(function (cp) {
        var v = raw.colors[cp[0]];
        if (/^#[0-9a-f]{6}$/i.test(v || ""))
          out.colors[cp[0]] = String(v).toLowerCase();
      });
    if (out.item) {
      var legacyW = { spada:"spada", ascia:"ascia", arco:"arco",
        balestra:"balestra", bastone:"bastone", lancia:"lancia",
        mazza:"mazza", pugnale:"daga" };
      var legacyO = { scudo:"scudo", libro:"libro", torcia:"torcia",
        sfera:"orbe", pozione:"pozione", liuto:"liuto" };
      if (out.weapon === "predefinita" && legacyW[out.item])
        out.weapon = legacyW[out.item];
      if (out.offhand === "predefinita" && legacyO[out.item])
        out.offhand = legacyO[out.item];
    }
    return out;
  }
  function lookOverride(raw) {
    var look = sanitizeLook(raw), out = {};
    if (look.model) out.model = look.model;
    if (look.color) out.color = look.color;
    if (look.color2) out.color2 = look.color2;
    if (look.item) out.item = look.item;
    if (look.weapon !== "predefinita") out.weapon = look.weapon;
    if (look.offhand !== "predefinita") out.offhand = look.offhand;
    if (Object.keys(look.colors).length) out.colors = look.colors;
    return out;
  }
  /* Normalizza le pedine DM da `state` (personaggi + creature). */
  function tokensFromState(state) {
    if (!state) return [];
    var monsters = {};
    (state.monsters || []).forEach(function (m) {
      if (m && m.id) monsters[m.id] = m;
    });
    var sel = null;
    try { sel = G.selectedTokenRef || null; } catch (e) {}
    function one(kind, c) {
      var tpl = c.monsterId ? monsters[c.monsterId] : null;
      var t = {
        key: kind + ":" + c.id, kind: kind, id: c.id,
        name: String(c.name || "Pedina"),
        x: c.token && isNum(c.token.x) ? c.token.x : 0,
        y: c.token && isNum(c.token.y) ? c.token.y : 0,
        rot: c.token && isNum(c.token.rot) ? ((c.token.rot%360)+360)%360 : 0,
        scalePct: clamp(c.token && isNum(c.token.scalePct) ? c.token.scalePct : 100, 40, 300),
        color: cleanColor(c.color),
        visible: c.visible !== false,
        hp: isNum(c.hp) ? c.hp : null,
        hpMax: isNum(c.hpMax) ? c.hpMax : null,
        npcId: c.npcId || null,
        look3d: c.look3d || null,
        monsterName: tpl ? tpl.name : "",
        monsterType: tpl ? tpl.type : "",
        selected: sel ? (sel.kind === kind && sel.id === c.id)
                      : (kind === "char" && c.id === state.selectedId)
      };
      t.model = classifyToken(t);
      return t;
    }
    return (state.characters || []).map(function (c) {
        return one("char", c);
      }).concat((state.creatures || []).map(function (c) {
        return one("creature", c);
      }));
  }
  /* Normalizza le pedine giocatori dallo snapshot sanificato e le
     ri-filtra: nascoste o sotto nebbia NON entrano in scena. */
  function tokensFromSnapshot(snap) {
    if (!snap || !Array.isArray(snap.tokens)) return [];
    var you = snap.you || null;
    return snap.tokens.filter(function (t) {
      return t && t.visible !== false &&
        !pointFogged({ x: numOr(t.x, 0), y: numOr(t.y, 0) }, snap.fog);
    }).map(function (t, i) {
      var own = !!(you && you.charId && t.id && t.id === you.charId);
      var out = {
        /* le creature nello snapshot non hanno id: chiave debole
           nome+indice (l'override modello/colore può slittare se
           l'ordine cambia; vedi note) */
        key: t.id ? (t.isChar ? "char:" : "creature:") + t.id
                  : "snap:" + i + ":" + (t.name || ""),
        kind: t.isChar ? "char" : "creature",
        id: t.id || "", name: String(t.name || "Pedina"),
        x: numOr(t.x, 0), y: numOr(t.y, 0),
        rot: isNum(t.rot) ? ((t.rot%360)+360)%360 : 0,
        scalePct: clamp(isNum(t.scalePct) ? t.scalePct : 100, 40, 300),
        color: cleanColor(t.color), visible: true,
        hp: null, hpMax: null,
        hpPct: isNum(t.hpPct) ? t.hpPct : null,
        hpBand: t.hpBand || null, defeated: !!t.defeated,
        isChar: !!t.isChar, own: own,
        look3d: t.look3d || null,
        canMove: own && !!(you && you.canMove),
        selected: own
      };
      out.model = classifyToken(out);
      return out;
    });
  }
  /* Cap prestazione: personaggi, selezionata e pedina propria
     restano sempre; il resto in ordine. Ritorna anche gli esclusi. */
  function capTokens(tokens, max) {
    max = max || MAX_TOKENS_3D;
    if (tokens.length <= max) return { kept: tokens.slice(), omitted: 0 };
    var prio = function (t) {
      return (t.selected || t.own ? 0 : t.kind === "char" ? 1 : 2);
    };
    var sorted = tokens.map(function (t, i) { return { t: t, i: i }; })
      .sort(function (a, b) {
        return prio(a.t) - prio(b.t) || a.i - b.i;
      });
    var kept = sorted.slice(0, max)
      .sort(function (a, b) { return a.i - b.i; })
      .map(function (e) { return e.t; });
    return { kept: kept, omitted: tokens.length - kept.length };
  }
  /* Segmenti muro da una stanza rettangolare, con varchi alle porte
     (centro porta vicino al segmento -> buco largo door.size). */
  function splitSegment(a, b, gaps) {
    /* a,b: [x,y] mondo; gaps: [{at:0..1, half:0..1}] ordinati */
    var out = [], start = 0;
    gaps.slice().sort(function (p, q) { return p.at - q.at; })
      .forEach(function (g) {
        var g0 = clamp(g.at - g.half, 0, 1), g1 = clamp(g.at + g.half, 0, 1);
        if (g0 > start + 0.004) out.push([start, g0]);
        start = Math.max(start, g1);
      });
    if (start < 0.996) out.push([start, 1]);
    return out.map(function (s) {
      return { x1: a[0] + (b[0] - a[0]) * s[0],
               y1: a[1] + (b[1] - a[1]) * s[0],
               x2: a[0] + (b[0] - a[0]) * s[1],
               y2: a[1] + (b[1] - a[1]) * s[1] };
    }).filter(function (s) {
      return Math.hypot(s.x2 - s.x1, s.y2 - s.y1) > 4;
    });
  }
  function doorAngle(o) {
    var rot = isNum(o && o.rot) ? o.rot
      : ((o && o.dir) === "v" ? 90 : 0);
    return ((Math.round(rot) % 180) + 180) % 180;
  }
  function segmentDoorGaps(a, b, doors, cell) {
    var vx = b[0] - a[0], vy = b[1] - a[1];
    var len = Math.hypot(vx, vy) || 1;
    var segAng = ((Math.round(Math.atan2(vy, vx) * 180 / Math.PI) % 180) + 180) % 180;
    var gaps = [];
    (doors || []).forEach(function (d) {
      var diff = Math.abs(doorAngle(d) - segAng);
      diff = Math.min(diff, 180 - diff);
      if (diff > 35) return; /* porta trasversale: non buca questo muro */
      var t = ((d.x - a[0]) * vx + (d.y - a[1]) * vy) / (len * len);
      if (t < 0 || t > 1) return;
      var px = a[0] + vx * t, py = a[1] + vy * t;
      if (Math.hypot(d.x - px, d.y - py) > cell * 0.75) return;
      gaps.push({ at: t, half: ((d.size || cell) / 2) / len });
    });
    return gaps;
  }
  function wallSegmentsForDoors(data) {
    var cell = cellOf(data && data.grid), segs = [];
    var objs = (data && data.drawing && data.drawing.objects) || [];
    ((data && data.rooms) || []).forEach(function (r) {
      segs.push([[r.x,r.y],[r.x+r.w,r.y]],
                [[r.x+r.w,r.y],[r.x+r.w,r.y+r.h]],
                [[r.x+r.w,r.y+r.h],[r.x,r.y+r.h]],
                [[r.x,r.y+r.h],[r.x,r.y]]);
    });
    objs.forEach(function (o) {
      if (o.type === "muro" && Array.isArray(o.points)) {
        for (var i=0;i+1<o.points.length;i++)
          segs.push([o.points[i], o.points[i+1]]);
      } else if (o.type === "corridoio" && Array.isArray(o.points)) {
        var half = (o.width || cell) / 2;
        for (var j=0;j+1<o.points.length;j++) {
          var a=o.points[j], b=o.points[j+1];
          var dx=b[0]-a[0], dy=b[1]-a[1], len=Math.hypot(dx,dy)||1;
          var nx=-dy/len*half, ny=dx/len*half;
          segs.push([[a[0]+nx,a[1]+ny],[b[0]+nx,b[1]+ny]],
                    [[a[0]-nx,a[1]-ny],[b[0]-nx,b[1]-ny]]);
        }
      } else if (o.type === "oggetto" && o.kind === "muro") {
        var ang=(o.rot||0)*Math.PI/180;
        var hx=Math.cos(ang)*(o.size||cell)*.52;
        var hy=Math.sin(ang)*(o.size||cell)*.52;
        segs.push([[o.x-hx,o.y-hy],[o.x+hx,o.y+hy]]);
      }
    });
    return segs;
  }
  /* Stessa regola dell'editor 2D: vicino a un muro la porta si
     aggancia al segmento e ne prende l'orientamento; lontano resta
     libera al centro del quadretto con la rotazione scelta. */
  function snapDoorPlacement(x, y, data, snapOn, preferredRot, ignoreId) {
    var cell = cellOf(data && data.grid);
    var rot = ((Math.round(numOr(preferredRot,0)) % 180)+180)%180;
    if (snapOn === false)
      return { x:x, y:y, rot:rot, dir:rot===90?"v":"h", onWall:false };
    var objs = ((data && data.drawing && data.drawing.objects) || [])
      .filter(function(o){ return o.id !== ignoreId; });
    var scoped = { grid:data && data.grid, rooms:data && data.rooms,
                   drawing:{ objects:objs } };
    var best = null;
    wallSegmentsForDoors(scoped).forEach(function(seg){
      var a=seg[0], b=seg[1], dx=b[0]-a[0], dy=b[1]-a[1];
      var len2=dx*dx+dy*dy; if(!len2) return;
      var len=Math.sqrt(len2);
      var t=clamp(((x-a[0])*dx+(y-a[1])*dy)/len2,0,1);
      var qx=a[0]+dx*t, qy=a[1]+dy*t;
      var dist=Math.hypot(x-qx,y-qy);
      if(!best || dist<best.dist)
        best={a:a,dx:dx,dy:dy,len:len,t:t,dist:dist};
    });
    if (best && best.dist <= cell*.95) {
      var along=best.t*best.len;
      var snapped=(Math.floor(along/cell)+.5)*cell;
      snapped = best.len>cell ? clamp(snapped,cell/2,best.len-cell/2)
                              : best.len/2;
      var tt=snapped/best.len;
      var wallRot=((Math.round(Math.atan2(best.dy,best.dx)*180/Math.PI)%180)+180)%180;
      return { x:best.a[0]+best.dx*tt, y:best.a[1]+best.dy*tt,
               rot:wallRot,
               dir:Math.abs(Math.cos(wallRot*Math.PI/180))>=.5?"h":"v",
               onWall:true };
    }
    var c=snapToCell(x,y,data && data.grid);
    return { x:c.x, y:c.y, rot:rot, dir:rot===90?"v":"h", onWall:false };
  }
  function roomWallSegments(room, doors, cell) {
    var x = room.x, y = room.y, w = room.w, h = room.h;
    var sides = [
      [[x, y], [x + w, y]], [[x + w, y], [x + w, y + h]],
      [[x + w, y + h], [x, y + h]], [[x, y + h], [x, y]]
    ];
    var out = [];
    sides.forEach(function (side) {
      splitSegment(side[0], side[1],
        segmentDoorGaps(side[0], side[1], doors, cell))
        .forEach(function (s) { out.push(s); });
    });
    return out;
  }
  /* Tutti i segmenti da estrudere dai dati editor/schizzo:
     stanze (perimetro), muri (polilinee), corridoi (bordi bassi).
     Ritorna {walls:[{x1,y1,x2,y2,h,th}], floors:[...], capped:n} */
  function extrudePlan(data) {
    var cell = cellOf(data.grid);
    var objs = (data.drawing && data.drawing.objects) || [];
    var doors = objs.filter(function (o) { return o.type === "porta"; });
    var walls = [], floors = [];
    (data.rooms || []).forEach(function (r) {
      floors.push({ x: r.x, y: r.y, w: r.w, h: r.h, kind: "stanza" });
      roomWallSegments(r, doors, cell).forEach(function (s) {
        walls.push({ x1: s.x1, y1: s.y1, x2: s.x2, y2: s.y2,
                     h: WALL_H, th: 0.16 });
      });
    });
    objs.forEach(function (o) {
      if (o.type === "muro" && Array.isArray(o.points)) {
        for (var i = 0; i + 1 < o.points.length; i++) {
          splitSegment(o.points[i], o.points[i + 1],
            segmentDoorGaps(o.points[i], o.points[i + 1], doors, cell))
          .forEach(function (sg) {
            walls.push({ x1: sg.x1, y1: sg.y1, x2: sg.x2, y2: sg.y2,
                         h: WALL_H, lvl: numOr(o.lvl, 0),
                         col: /^#[0-9a-f]{6}$/i.test(o.col || "")
                           ? o.col : null,
                         th: clamp((o.width || 12) / cell, 0.12, 0.6) });
          });
        }
      } else if (o.type === "corridoio" && Array.isArray(o.points)) {
        var half = (o.width || cell) / 2;
        for (var j = 0; j + 1 < o.points.length; j++) {
          var a = o.points[j], b = o.points[j + 1];
          var dx = b[0] - a[0], dy = b[1] - a[1];
          var len = Math.hypot(dx, dy) || 1;
          var nx = -dy / len * half, ny = dx / len * half;
          floors.push({ x1: a[0], y1: a[1], x2: b[0], y2: b[1],
                        w: o.width || cell, kind: "corridoio" });
          [1, -1].forEach(function (s) {
            var ea=[a[0]+nx*s,a[1]+ny*s], eb=[b[0]+nx*s,b[1]+ny*s];
            splitSegment(ea, eb, segmentDoorGaps(ea, eb, doors, cell))
            .forEach(function (sg) {
              walls.push({ x1: sg.x1, y1: sg.y1, x2: sg.x2, y2: sg.y2,
                           h: 0.72, th: 0.14 });
            });
          });
        }
      }
    });
    var capped = 0;
    if (walls.length > MAX_WALL_SEGMENTS) {
      capped = walls.length - MAX_WALL_SEGMENTS;
      walls = walls.slice(0, MAX_WALL_SEGMENTS);
    }
    return { walls: walls, floors: floors, capped: capped,
             decorative: walls.length === 0 && floors.length === 0 };
  }
  /* Blocchi decorativi quando non c'è geometria editor/schizzo
     (es. mappa immagine senza disegno): perimetro basso + pilastri
     agli angoli, mai al centro dove stanno le pedine. */
  function decorativePlan(map, grid) {
    var cell = cellOf(grid);
    var w = numOr(map && map.w, 1600), h = numOr(map && map.h, 1100);
    var m = cell * 0.5, walls = [], pillars = [];
    [[m, m, w - m, m], [w - m, m, w - m, h - m],
     [w - m, h - m, m, h - m], [m, h - m, m, m]].forEach(function (s) {
      walls.push({ x1: s[0], y1: s[1], x2: s[2], y2: s[3],
                   h: 0.5, th: 0.22 });
    });
    [[m, m], [w - m, m], [w - m, h - m], [m, h - m],
     [w / 2, m], [w / 2, h - m]].forEach(function (p) {
      pillars.push({ x: p[0], y: p[1] });
    });
    return { walls: walls, pillars: pillars };
  }
  /* Camera orbitale: azimut/polare/distanza + target sul piano. */
  function orbitPosition(cam) {
    var sp = Math.sin(cam.pol), cp = Math.cos(cam.pol);
    return { x: cam.tx + cam.dist * sp * Math.sin(cam.az),
             y: cam.dist * cp,
             z: cam.tz + cam.dist * sp * Math.cos(cam.az) };
  }
  function clampCam(cam) {
    cam.pol = clamp(cam.pol, CAM.polMin, CAM.polMax);
    cam.dist = clamp(cam.dist, CAM.distMin, CAM.distMax);
    cam.tx = clamp(cam.tx, -CAM.target, CAM.target);
    cam.tz = clamp(cam.tz, -CAM.target, CAM.target);
    return cam;
  }
  function applyOrbit(cam, dAz, dPol) {
    cam.az += dAz;
    cam.pol = clamp(cam.pol + dPol, CAM.polMin, CAM.polMax);
    return cam;
  }
  function applyZoom(cam, factor) {
    if (!isNum(factor) || factor <= 0) return cam;
    cam.dist = clamp(cam.dist * factor, CAM.distMin, CAM.distMax);
    return cam;
  }
  /* Zoom verso un punto del pavimento (sotto il cursore / tra le
     dita): il punto resta fermo sullo schermo mentre ci si avvicina. */
  function zoomAt(cam, factor, fp) {
    var before = cam.dist;
    applyZoom(cam, factor);
    var actual = cam.dist / before;
    if (fp && isNum(fp.x) && isNum(fp.z) && actual !== 1) {
      cam.tx = fp.x - (fp.x - cam.tx) * actual;
      cam.tz = fp.z - (fp.z - cam.tz) * actual;
    }
    return clampCam(cam);
  }
  function applyPan(cam, dxPx, dyPx, viewportH) {
    /* pan nel piano, assi relativi all'azimut; scala ~ distanza.
       "Afferra il mondo": trascinando a destra la mappa segue. */
    var k = cam.dist / Math.max(200, viewportH || 600) * 0.95;
    var sin = Math.sin(cam.az), cos = Math.cos(cam.az);
    cam.tx = clamp(cam.tx - (dxPx * cos - dyPx * sin) * k,
                   -CAM.target, CAM.target);
    cam.tz = clamp(cam.tz + (dxPx * sin + dyPx * cos) * k,
                   -CAM.target, CAM.target);
    return cam;
  }
  /* Preset vista. dist = distanza di inquadratura (fitDistance). */
  function presetCam(name, dist, az) {
    var d = clamp(numOr(dist, 26), CAM.distMin, CAM.distMax);
    var a = isNum(az) ? az : 0.6;
    if (name === "alto")      /* quasi dall'alto, come la 2D */
      return { az: a, pol: 0.18, dist: d, tx: 0, tz: 0 };
    if (name === "isometrica")
      return { az: Math.PI / 4, pol: 0.955, dist: d, tx: 0, tz: 0 };
    if (name === "bassa")     /* rasoterra, per vedere le miniature */
      return { az: a, pol: 1.32, dist: Math.min(d, 22), tx: 0, tz: 0 };
    return { az: 0.6, pol: 0.92, dist: d, tx: 0, tz: 0 }; /* reset */
  }
  /* Qualità di rendering. Il tetto sui pixel totali è la chiave su
     monitor 5K con GPU modesta: si renderizza a risoluzione ridotta
     e si lascia ingrandire al compositor. autoLevel 0..3 per "auto". */
  function qualitySettings(quality, dpr, w, h, autoLevel) {
    var table = {
      bassa: { prCap: 1,    shadows: false, shadowSize: 512,
               fps: 30, maxPixels: 1600000, aniso: 2 },
      media: { prCap: 1.25, shadows: true,  shadowSize: 1024,
               fps: 60, maxPixels: 3700000, aniso: 4 },
      mediaAlta: { prCap: 1.5, shadows: true, shadowSize: 1024,
               fps: 60, maxPixels: 5500000, aniso: 6 },
      alta:  { prCap: 1.75, shadows: true,  shadowSize: 2048,
               fps: 60, maxPixels: 8300000, aniso: 8 }
    };
    var name = quality;
    if (name === "auto")
      name = ["bassa", "media", "mediaAlta", "alta"]
        [clamp(Math.round(numOr(autoLevel, 1)), 0, 3)];
    var q = table[name] || table.media;
    var px = Math.max(1, (w || 1280) * (h || 720));
    var pr = Math.min(numOr(dpr, 1) || 1, q.prCap,
                      Math.sqrt(q.maxPixels / px));
    return { name: name, pixelRatio: clamp(pr, 0.5, 2),
             shadows: q.shadows, shadowSize: q.shadowSize,
             fps: q.fps, maxPixels: q.maxPixels, aniso: q.aniso };
  }
  /* Gradino qualità automatica dai tempi frame medi (con isteresi
     nei tempi: il chiamante applica un raffreddamento). */
  function autoQualityStep(level, emaMs) {
    level = clamp(Math.round(numOr(level, 1)), 0, 3);
    if (emaMs > 24 && level > 0) return level - 1;
    if (emaMs < 17.5 && level < 3) return level + 1;
    return level;
  }
  function normalizeRot(deg) {
    return ((Math.round(numOr(deg, 0)) % 360) + 360) % 360;
  }
  function buildTool(id) {
    for (var i = 0; i < BUILD_TOOLS.length; i++)
      if (BUILD_TOOLS[i].id === id) return BUILD_TOOLS[i];
    return null;
  }
  /* Oggetto drawing da piazzare: compatibile con sanitizeDrawing e
     con le vecchie versioni (kind ignoto -> "cassa", campi extra
     ignorati). opts: {rot,lvl,col,mat,scale}; cell = px quadretto. */
  function buildObject(toolId, x, y, opts, cell, id) {
    var tool = buildTool(toolId);
    if (!tool || !tool.type) return null;
    opts = opts || {};
    var rot = normalizeRot(opts.rot);
    var obj = { id: String(id || "b3d"), type: tool.type,
                x: Math.round(numOr(x, 0)), y: Math.round(numOr(y, 0)) };
    var scale = clamp(numOr(opts.scale, 1), 0.5, 3);
    obj.size = Math.round(clamp(cellOf({ size: cell }) * scale, 16, 300));
    if (tool.type === "oggetto") obj.kind = tool.kind;
    if (tool.type === "porta") {
      obj.dir = Math.abs(Math.sin(rot * Math.PI / 180)) > .7 ? "v" : "h";
      obj.open = false;
    }
    if (rot) obj.rot = rot;
    var lvl = clamp(Math.round(numOr(opts.lvl, 0) * 2) / 2, -1, 8);
    if (lvl) obj.lvl = lvl;
    obj.col = cleanColor(opts.col, tool.col);
    obj.mat = MATERIALS[opts.mat] ? opts.mat : tool.mat;
    return obj;
  }
  /* Aggancio alla griglia rispettando interruttore e inversione
     temporanea con Maiusc. */
  function snapWorld(x, y, grid, snapOn, invert) {
    return (snapOn !== false) !== !!invert
      ? snapToCell(x, y, grid) : { x: x, y: y };
  }
  function fitDistance(map, grid, aspect) {
    var cell = cellOf(grid);
    var w = numOr(map && map.w, 1600) / cell;
    var h = numOr(map && map.h, 1100) / cell;
    var need = Math.max(h, w / Math.max(0.5, aspect || 1.4));
    return clamp(need * 1.15, 8, 120);
  }
  /* Intersezione raggio/piano y=0 (drag pedina): origine e direzione
     in coordinate scena; null se il raggio non colpisce il piano. */
  function rayToFloor(o, d) {
    if (!d || Math.abs(d.y) < 1e-6) return null;
    var t = -o.y / d.y;
    if (t < 0) return null;
    return { x: o.x + d.x * t, z: o.z + d.z * t };
  }

  var pure = {
    clamp: clamp, cleanColor: cleanColor, hashStr: hashStr,
    cellOf: cellOf, worldToScene: worldToScene,
    sceneToWorld: sceneToWorld, clampTokenPos: clampTokenPos,
    snapToCell: snapToCell, pointInShape: pointInShape,
    pointFogged: pointFogged, classifyToken: classifyToken,
    sanitizePrefs: sanitizePrefs, sanitizeLook: sanitizeLook,
    lookOverride: lookOverride, tokensFromState: tokensFromState,
    tokensFromSnapshot: tokensFromSnapshot, capTokens: capTokens,
    splitSegment: splitSegment, roomWallSegments: roomWallSegments,
    extrudePlan: extrudePlan, decorativePlan: decorativePlan,
    orbitPosition: orbitPosition, applyOrbit: applyOrbit,
    applyZoom: applyZoom, zoomAt: zoomAt, applyPan: applyPan,
    clampCam: clampCam, presetCam: presetCam,
    qualitySettings: qualitySettings,
    autoQualityStep: autoQualityStep, normalizeRot: normalizeRot,
    buildTool: buildTool, buildObject: buildObject,
    snapWorld: snapWorld, snapDoorPlacement: snapDoorPlacement,
    buildModel: buildModel,
    segmentDoorGaps: segmentDoorGaps,
    MODELS: MODELS, MODEL_LABELS: MODEL_LABELS,
    MODEL_GROUPS: MODEL_GROUPS, WEAPONS: WEAPONS,
    OFFHANDS: OFFHANDS, COLOR_PARTS: COLOR_PARTS, CAM: CAM,
    BUILD_TOOLS: BUILD_TOOLS, MATERIALS: MATERIALS,
    QUALITIES: QUALITIES, MAX_TOKENS_3D: MAX_TOKENS_3D,
    MAX_WALL_SEGMENTS: MAX_WALL_SEGMENTS
  };
  if (typeof module !== "undefined" && module.exports) {
    module.exports = pure;
  }
  if (typeof document === "undefined") return; /* test puri in Node */

  /* ================= preferenze locali ================= */
  var prefs = sanitizePrefs(null);
  try {
    prefs = sanitizePrefs(JSON.parse(
      window.localStorage.getItem(PREF_KEY) || "null"));
  } catch (e) {}
  var prefsTimer = null;
  function savePrefs() {
    clearTimeout(prefsTimer);
    prefsTimer = setTimeout(function () {
      try {
        window.localStorage.setItem(PREF_KEY, JSON.stringify(prefs));
      } catch (e) {}
    }, 150);
  }

  /* ================= CSS overlay ================= */
  var css = [
    ".b3d-wrap{position:absolute;inset:0;z-index:8;display:none;",
    "background:#171008}",
    ".b3d-wrap.on{display:block}",
    ".b3d-wrap canvas{display:block;width:100%;height:100%;",
    "touch-action:none;cursor:grab;outline:none}",
    ".b3d-wrap canvas:focus-visible{box-shadow:inset 0 0 0 3px #d96c2c}",
    ".b3d-bar{position:absolute;top:10px;right:10px;z-index:9;",
    "display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end;",
    "max-width:min(92%,520px)}",
    ".b3d-bar button,.b3d-panel button,.b3d-panel select{",
    "border:1px solid #6b4d26;background:rgba(36,26,16,.92);",
    "color:#f6e8cb;border-radius:10px;padding:7px 11px;font-weight:800;",
    "font-size:13px;min-height:38px;cursor:pointer}",
    ".b3d-bar button[aria-pressed='true']{background:#d96c2c;",
    "border-color:#d96c2c;color:#fff}",
    ".b3d-bar button:disabled{opacity:.45;cursor:default}",
    ".b3d-panel{position:absolute;left:10px;bottom:10px;z-index:9;",
    "display:none;gap:8px;align-items:center;flex-wrap:wrap;",
    "background:rgba(24,17,10,.88);border:1px solid #6b4d26;",
    "border-radius:12px;padding:8px 10px;color:#f6e8cb;",
    "font-size:13px;font-weight:700;max-width:min(94%,560px)}",
    ".b3d-panel.on{display:flex}",
    ".b3d-panel .who{font-family:Cinzel,Georgia,serif;",
    "max-width:180px;overflow:hidden;text-overflow:ellipsis;",
    "white-space:nowrap}",
    ".b3d-panel{max-height:calc(100% - 86px);overflow:auto}",
    ".b3d-panel select{max-width:168px}",
    ".b3d-look{display:flex;gap:8px;align-items:flex-start;flex-wrap:wrap}",
    ".b3d-preview{width:104px;height:104px;border:1px solid #6b4d26;",
    "border-radius:12px;background:#171008;flex:0 0 auto}",
    ".b3d-lookgrid{display:grid;grid-template-columns:auto auto;",
    "gap:6px 8px;align-items:center}",
    ".b3d-lookgrid label{display:flex;gap:5px;align-items:center}",
    ".b3d-lookgrid .clear{padding:2px 7px;min-height:30px}",
    ".b3d-panel{width:auto;max-width:min(340px,calc(100% - 20px));padding:6px}",
    ".b3d-panel-head{display:flex;align-items:center;gap:8px;width:100%}",
    ".b3d-panel .who{flex:1 1 auto;min-width:0}",
    ".b3d-custom-btn{flex:0 0 auto}",
    ".b3d-panel-body{display:none;width:100%;max-height:min(58dvh,520px);overflow:auto;padding-top:8px}",
    ".b3d-panel.open .b3d-panel-body{display:block}",
    ".b3d-panel.open{width:min(340px,calc(100% - 20px))}",
    ".b3d-look{flex-direction:column;align-items:center;flex-wrap:nowrap}",
    ".b3d-panel canvas.b3d-preview{position:static!important;inset:auto!important;width:112px!important;height:112px!important;aspect-ratio:1;object-fit:contain}",
    ".b3d-lookgrid{width:100%;grid-template-columns:1fr 1fr;gap:7px}",
    ".b3d-lookgrid label{justify-content:space-between;min-width:0}",
    ".b3d-lookgrid label:nth-child(1),.b3d-lookgrid label:nth-child(3),.b3d-lookgrid label:nth-child(4){grid-column:1/-1}",
    ".b3d-lookgrid label select{flex:1 1 auto;min-width:0;max-width:none}",
    ".b3d-panel-status{display:block;margin-top:7px}",
    "@media(max-width:560px){.b3d-panel{left:8px;bottom:8px}.b3d-panel.open{width:min(320px,calc(100% - 16px))}.b3d-preview{width:96px!important;height:96px!important}}",
    ".b3d-search{width:100%;border:1px solid #6b4d26;background:#2c2219;",
    "color:#f6e8cb;border-radius:9px;padding:8px;font-weight:700;",
    "margin-bottom:8px;min-height:38px}",
    ".b3d-palette h4{grid-column:1/-1;margin:6px 0 0;",
    "font-family:Cinzel,Georgia,serif;font-size:12px;color:#ffb042}",
    ".b3d-panel input[type=color]{width:44px;height:38px;padding:2px;",
    "border:1px solid #6b4d26;border-radius:10px;background:#2c2219;",
    "cursor:pointer}",
    ".b3d-hint{position:absolute;right:10px;bottom:10px;z-index:9;",
    "display:none;background:rgba(24,17,10,.72);color:#efe0bd;",
    "border-radius:999px;padding:6px 12px;font-size:12px;",
    "font-weight:600;pointer-events:none;max-width:70%}",
    ".b3d-hint.on{display:block}",
    ".b3d-bar select{border:1px solid #6b4d26;background:rgba(36,26,16,.92);",
    "color:#f6e8cb;border-radius:10px;padding:7px 8px;font-weight:800;",
    "font-size:13px;min-height:38px;cursor:pointer;max-width:128px}",
    ".b3d-bar .sep{width:1px;align-self:stretch;background:#6b4d26;margin:2px 1px}",
    ".b3d-build{position:absolute;left:10px;top:10px;z-index:10;display:none;",
    "width:min(228px,72vw);max-height:calc(100% - 86px);overflow:auto;",
    "background:rgba(24,17,10,.94);border:1px solid #6b4d26;border-radius:14px;",
    "padding:10px;color:#f6e8cb;font-size:13px;font-weight:700;",
    "box-shadow:0 10px 28px rgba(0,0,0,.45)}",
    ".b3d-build.on{display:block}",
    ".b3d-build h3{margin:0 0 4px;font-family:Cinzel,Georgia,serif;font-size:15px}",
    ".b3d-build .sub{font-size:11.5px;color:#d8c49c;font-weight:600;margin-bottom:8px;line-height:1.4}",
    ".b3d-palette{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:10px}",
    ".b3d-palette button,.b3d-build .row button{border:1px solid #6b4d26;",
    "background:rgba(54,40,24,.95);color:#f6e8cb;border-radius:9px;",
    "padding:7px 6px;font-weight:800;font-size:12.5px;min-height:38px;cursor:pointer}",
    ".b3d-palette button[aria-pressed='true']{background:#d96c2c;border-color:#d96c2c;color:#fff}",
    ".b3d-palette button.wide{grid-column:1/-1}",
    ".b3d-build .row{display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin:7px 0}",
    ".b3d-build .row label{flex:1 1 86px}",
    ".b3d-build select{flex:1 1 110px;border:1px solid #6b4d26;background:#2c2219;",
    "color:#f6e8cb;border-radius:9px;padding:7px;font-weight:800;min-height:38px}",
    ".b3d-build input[type=color]{width:46px;height:38px;padding:2px;",
    "border:1px solid #6b4d26;border-radius:9px;background:#2c2219;cursor:pointer}",
    ".b3d-build .val{min-width:44px;text-align:center;background:#2c2219;",
    "border:1px solid #6b4d26;border-radius:9px;padding:8px 4px}",
    ".b3d-build .status{font-size:12px;color:#ffd9a8;min-height:30px;line-height:1.4;margin-top:6px}",
    ".b3d-help{position:absolute;right:10px;bottom:52px;z-index:11;display:none;",
    "width:min(340px,92vw);max-height:calc(100% - 120px);overflow:auto;",
    "background:rgba(24,17,10,.96);border:1px solid #6b4d26;border-radius:14px;",
    "padding:12px 14px;color:#f6e8cb;font-size:13px;line-height:1.55;",
    "box-shadow:0 10px 28px rgba(0,0,0,.5)}",
    ".b3d-help.on{display:block}",
    ".b3d-help h3{margin:0 0 6px;font-family:Cinzel,Georgia,serif;font-size:15px}",
    ".b3d-help b{color:#ffb042}",
    ".b3d-help ul{margin:4px 0;padding-left:18px}",
    "@media (max-width:760px){.b3d-hint{display:none!important}",
    ".b3d-build{top:64px}.b3d-bar{max-width:96%}}",
    "@media (prefers-reduced-motion:reduce){.b3d-wrap canvas{scroll-behavior:auto}}"
  ].join("");
  var styleEl = document.createElement("style");
  styleEl.id = "braciere-map3d-style";
  styleEl.textContent = css;
  document.head.appendChild(styleEl);

  /* ================= materiali / geometrie condivise ================= */
  function geo(name, make) {
    if (!geoCache[name]) geoCache[name] = make();
    return geoCache[name];
  }
  function mat(color, opts) {
    opts = opts || {};
    var key = color + "|" + (opts.rough != null ? opts.rough : 0.75) +
      "|" + (opts.metal || 0) + "|" + (opts.emissive || "") + "|" +
      (opts.opacity != null ? opts.opacity : 1) + "|" +
      (opts.flat ? 1 : 0) + "|" + (opts.double ? 1 : 0);
    if (!matCache[key]) {
      var T = G.THREE;
      matCache[key] = new T.MeshStandardMaterial({
        color: new T.Color(color),
        roughness: opts.rough != null ? opts.rough : 0.75,
        metalness: opts.metal || 0,
        flatShading: !!opts.flat,
        emissive: opts.emissive ? new T.Color(opts.emissive)
                                 : new T.Color(0x000000),
        emissiveIntensity: opts.emissive ? 0.9 : 0,
        transparent: opts.opacity != null && opts.opacity < 1,
        opacity: opts.opacity != null ? opts.opacity : 1,
        side: opts.double ? T.DoubleSide : T.FrontSide
      });
    }
    return matCache[key];
  }
  function shade(hex, f) { /* schiarisce/scurisce un #rrggbb */
    var n = parseInt(hex.slice(1), 16);
    var r = clamp(Math.round(((n >> 16) & 255) * f), 0, 255);
    var g = clamp(Math.round(((n >> 8) & 255) * f), 0, 255);
    var b = clamp(Math.round((n & 255) * f), 0, 255);
    return "#" + ((1 << 24) + (r << 16) + (g << 8) + b)
      .toString(16).slice(1);
  }
  function part(group, geometry, material, x, y, z, sx, sy, sz,
                rx, ry, rz) {
    var T = G.THREE;
    var m = new T.Mesh(geometry, material);
    m.position.set(x || 0, y || 0, z || 0);
    m.scale.set(sx || 1, sy || 1, sz || 1);
    m.rotation.set(rx || 0, ry || 0, rz || 0);
    m.castShadow = true; m.receiveShadow = true;
    group.add(m);
    return m;
  }
  function matFinish(color, matName, opacity, doubleSide) {
    var f = MATERIALS[matName] || MATERIALS.legno;
    return mat(color, { rough: f.rough, metal: f.metal,
                        flat: f.flat, opacity: opacity,
                        double: !!doubleSide });
  }
  /* Prisma a tetto (cresta lungo z), base 1x1, altezza 1. */
  function prismGeo() {
    var T = G.THREE;
    var a = [0, 1, -0.5], b = [0.5, 0, -0.5], c = [0.5, 0, 0.5],
        d = [0, 1, 0.5], e = [-0.5, 0, 0.5], f = [-0.5, 0, -0.5];
    var tris = [a, b, c, a, c, d,          /* falda destra */
                d, e, f, d, f, a,          /* falda sinistra */
                a, f, b,                   /* timpano dietro */
                d, c, e];                  /* timpano davanti */
    var pos = [];
    tris.forEach(function (v) { pos.push(v[0], v[1], v[2]); });
    var g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    return g;
  }
  function unitGeos() {
    /* Segmenti bassi di proposito: miniature stilizzate e leggere
       anche con decine di pedine/oggetti su GPU modesta. */
    var T = G.THREE;
    return {
      box: geo("box", function () { return new T.BoxGeometry(1, 1, 1); }),
      cyl: geo("cyl", function () {
        return new T.CylinderGeometry(0.5, 0.5, 1, 10);
      }),
      cone: geo("cone", function () {
        return new T.ConeGeometry(0.5, 1, 10);
      }),
      sphere: geo("sphere", function () {
        return new T.SphereGeometry(0.5, 12, 9);
      }),
      capsule: geo("capsule", function () {
        return new T.CapsuleGeometry(0.5, 0.6, 3, 9);
      }),
      torus: geo("torus", function () {
        return new T.TorusGeometry(0.5, 0.09, 7, 20);
      }),
      rock: geo("rock", function () {
        return new T.IcosahedronGeometry(0.5, 0);
      }),
      prism: geo("prism", prismGeo)
    };
  }

  /* ================= modelli pedina (primitivi originali) =================
     Altezza ~0.95 quadretti (orco/barbaro ~1.15, drago ~1.25).
     Colore scelto dall'utente = colore principale; dettagli in toni
     derivati. ghost = pedina nascosta vista dal DM (trasparente).
     Ogni modello usa 8-18 parti con geometrie/materiali condivisi. */
  function buildModel(kind, color, ghost, opts) {
    var T = G.THREE, U = unitGeos();
    var g = new T.Group();
    var op = ghost ? 0.42 : 1;
    function M(c, o) { o = o || {}; if (o.opacity == null) o.opacity = op;
                       return mat(c, o); }
    /* look: {weapon, offhand, colors:{corpo,vesti,armatura,capelli,arma}}
       Arma/seconda mano esplicite sostituiscono quelle del modello. */
    var look = sanitizeLook(opts || {});
    var colors = look.colors || {};
    var vesti = cleanColor(colors.vesti, color);
    var suppressMain = !!(look.weapon && look.weapon !== "predefinita");
    var suppressOff = !!(look.offhand && look.offhand !== "predefinita");
    var main = M(vesti), dark = M(shade(vesti, 0.55)),
        light = M(look.color2 && !colors.vesti ? look.color2
                    : shade(vesti, 1.35)),
        skin = M(cleanColor(colors.corpo, "#e8b98d")),
        steel = M("#c8ccd4", { rough: 0.35, metal: 0.75 }),
        armorMat = colors.armatura
          ? M(colors.armatura, { rough: 0.4, metal: 0.65 }) : steel,
        hairMat = M(cleanColor(colors.capelli, "#4a3421"),
                    { rough: 0.9 }),
        weaponMat = colors.arma
          ? M(colors.arma, { rough: 0.3, metal: 0.7 }) : steel,
        gold = M("#c9a227", { rough: 0.4, metal: 0.6 }),
        wood = M("#6e4a22", { rough: 0.85 }),
        bone = M("#e8e0cc", { rough: 0.9 }),
        /* colore "Arma" scelto: tinge la parte principale di ogni
           oggetto in mano (lama, arco, bastone, scudo, libro...);
           senza scelta restano legno/acciaio/colore pedina */
        heldWood = colors.arma ? weaponMat : wood,
        heldMain = colors.arma ? weaponMat : main;
    /* base disco + anello colore */
    part(g, U.cyl, M("#2c2219"), 0, 0.035, 0, 0.72, 0.07, 0.72);
    part(g, U.torus, main, 0, 0.075, 0, 0.68, 0.68, 0.68,
         Math.PI / 2, 0, 0);
    /* umanoide base: gambe, busto, braccia, testa (bulk = stazza) */
    function humanoid(skinMat, torsoMat, legMat, bulk) {
      bulk = bulk || 1;
      part(g, U.cyl, legMat, -0.11 * bulk, 0.24, 0,
           0.17 * bulk, 0.36, 0.17 * bulk);
      part(g, U.cyl, legMat, 0.11 * bulk, 0.24, 0,
           0.17 * bulk, 0.36, 0.17 * bulk);
      part(g, U.capsule, torsoMat, 0, 0.58, 0,
           0.44 * bulk, 0.5, 0.36 * bulk);
      part(g, U.cyl, torsoMat, -0.3 * bulk, 0.6, 0.04,
           0.14 * bulk, 0.42, 0.14 * bulk, 0, 0, 0.55);
      part(g, U.cyl, torsoMat, 0.3 * bulk, 0.6, 0.04,
           0.14 * bulk, 0.42, 0.14 * bulk, 0, 0, -0.55);
      part(g, U.sphere, skinMat, 0, 0.92, 0, 0.3, 0.32, 0.3);
      if (colors.capelli)
        part(g, U.sphere, hairMat, 0, 1.0, -0.04, 0.33, 0.25, 0.33);
    }
    function robe(robeMat) { /* tunica a cono + testa */
      part(g, U.cone, robeMat, 0, 0.42, 0, 0.62, 0.84, 0.62);
      part(g, U.torus, gold, 0, 0.52, 0, 0.42, 0.42, 0.42,
           Math.PI / 2);
      part(g, U.sphere, skin, 0, 0.92, 0.02, 0.29, 0.31, 0.29);
      part(g, U.cyl, robeMat, -0.26, 0.62, 0.08, 0.14, 0.42, 0.14,
           0, 0, 0.55);
      part(g, U.cyl, robeMat, 0.26, 0.62, 0.08, 0.14, 0.42, 0.14,
           0, 0, -0.55);
      if (colors.capelli)
        part(g, U.sphere, hairMat, 0, 1.0, -0.04, 0.32, 0.24, 0.32);
    }
    function sword(x, y, z, rz, len) {
      if (suppressMain) return;
      len = len || 0.55;
      part(g, U.box, weaponMat, x, y, z, 0.11, len, 0.035,
           0, 0, rz || 0);
      part(g, U.cone, weaponMat,
           x - Math.sin(rz || 0) * (len / 2 + 0.06),
           y + Math.cos(rz || 0) * (len / 2 + 0.06), z,
           0.11, 0.14, 0.04, 0, 0, rz || 0);
      part(g, U.box, gold, x + Math.sin(rz || 0) * (len / 2),
           y - Math.cos(rz || 0) * (len / 2), z,
           0.22, 0.05, 0.08, 0, 0, rz || 0);
    }
    function shield(x, y, z, matShield) {
      if (suppressOff) return;
      /* scudo rivolto in avanti (+z), non di taglio */
      part(g, U.box, colors.arma ? weaponMat : matShield,
           x, y, z, 0.42, 0.54, 0.07, 0, -0.18);
      part(g, U.box, main, x + 0.02, y, z + 0.045, 0.3, 0.42, 0.03,
           0, -0.18);
      part(g, U.sphere, gold, x + 0.03, y, z + 0.08,
           0.13, 0.13, 0.09);
    }
    function axe(x, y, z, s) {
      if (suppressMain) return;
      part(g, U.cyl, heldWood, x, y, z, 0.07 * s, 0.72 * s, 0.07 * s,
           0, 0, -0.35);
      part(g, U.box, weaponMat, x + 0.16 * s, y + 0.3 * s, z,
           0.3 * s, 0.34 * s, 0.05, 0, 0, -0.35);
    }
    /* ===== libreria espansa: figure, animali, mostri (originali) =====
       Builder parametrici leggeri: stesse geometrie/materiali
       condivisi, 8-22 parti per modello. look.colors personalizza
       corpo/vesti/armatura/capelli/arma; le armi in mano sono
       aggiunte dopo, uguali per ogni modello. */
    function figure(o) {
      o = o || {};
      var bulk = o.bulk || 1;
      var sk = o.skin || skin;
      if (o.robe) robe(o.torso || main);
      else humanoid(sk, o.torso || main, o.legs || dark, bulk);
      if (o.armor) {
        part(g, U.capsule, armorMat, 0, 0.6, 0.02,
             0.5 * bulk, 0.46, 0.42 * bulk);
        [-1, 1].forEach(function (sd) {
          part(g, U.sphere, armorMat, 0.32 * bulk * sd, 0.76, 0,
               0.26, 0.2, 0.26);
        });
      }
      if (o.cape)
        part(g, U.box, o.cape === true ? main : o.cape, 0, 0.56, -0.25,
             0.44 * bulk, 0.66, 0.05, 0.12);
      if (o.ears) [-1, 1].forEach(function (sd) {
        part(g, U.cone, sk, 0.24 * sd, 0.98, 0, 0.09, 0.34, 0.09,
             0, 0, -1.15 * sd);
      });
      if (o.horns) [-1, 1].forEach(function (sd) {
        part(g, U.cone, o.hornMat || bone, 0.16 * sd, 1.12, -0.02,
             0.1, 0.36, 0.1, -0.35, 0, -0.55 * sd);
      });
      if (o.beard)
        part(g, U.cone, o.beard === true ? hairMat : o.beard,
             0, 0.72, 0.14, 0.3, 0.44, 0.2, Math.PI - 0.25);
      if (o.hair && !o.hat && !o.hood)
        part(g, U.sphere, o.hair === true ? hairMat : o.hair,
             0, 1.0, -0.04, 0.33, 0.26, 0.33);
      if (o.hat === "punta") {
        part(g, U.cyl, dark, 0, 1.05, 0, 0.48, 0.05, 0.48);
        part(g, U.cone, dark, 0.03, 1.28, -0.04, 0.36, 0.52, 0.36, -0.2);
      } else if (o.hat === "tesa") {
        part(g, U.cyl, dark, 0, 1.04, 0, 0.52, 0.05, 0.52);
        part(g, U.cyl, main, 0, 1.13, 0, 0.34, 0.16, 0.34);
      } else if (o.hat === "corona") {
        part(g, U.cyl, gold, 0, 1.1, 0, 0.34, 0.14, 0.34);
        for (var ci = 0; ci < 5; ci++) {
          var ca = ci / 5 * Math.PI * 2;
          part(g, U.cone, gold, Math.sin(ca) * 0.15, 1.24,
               Math.cos(ca) * 0.15, 0.07, 0.16, 0.07);
        }
      } else if (o.hat === "elmo") {
        part(g, U.sphere, armorMat, 0, 0.97, 0, 0.35, 0.36, 0.35);
        part(g, U.box, main, 0, 1.16, -0.04, 0.08, 0.18, 0.4, -0.25);
      } else if (o.hat === "cuoco") {
        part(g, U.cyl, bone, 0, 1.08, 0, 0.36, 0.14, 0.36);
        part(g, U.sphere, bone, 0, 1.2, 0, 0.4, 0.26, 0.4);
      }
      if (o.hood)
        part(g, U.cone, o.hood === true ? dark : o.hood,
             0, 1.0, -0.05, 0.4, 0.44, 0.4, -0.28);
      if (o.snout)
        part(g, U.box, sk, 0, 0.86, 0.2, 0.24, 0.18, 0.26);
      if (o.tusks) [-1, 1].forEach(function (sd) {
        part(g, U.cone, bone, 0.1 * sd, 0.8, 0.18, 0.07, 0.2, 0.07, -0.2);
      });
      if (o.eyes) [-1, 1].forEach(function (sd) {
        part(g, U.sphere, M(o.eyes, { emissive: o.eyes }),
             0.1 * sd, 0.95, 0.16, 0.07, 0.07, 0.05);
      });
      if (o.tail)
        part(g, U.cone, o.tail === true ? sk : o.tail,
             0, 0.34, -0.42, 0.14, 0.72, 0.14, -Math.PI / 2 - 0.5);
      if (o.wings) [-1, 1].forEach(function (sd) {
        part(g, U.box, o.wings === true ? light : o.wings,
             0.52 * sd, 0.86, -0.3, 0.85, 0.04, 0.5,
             0, 0.55 * sd, 0.42 * sd);
        part(g, U.box, o.wings === true ? main : o.wings,
             0.66 * sd, 0.66, -0.48, 0.75, 0.03, 0.42,
             0, 0.8 * sd, 0.15 * sd);
      });
      if (o.scale) g.scale.setScalar(o.scale);
    }
    function quad(o) {
      o = o || {};
      var body = o.body || main, belly = o.belly || light;
      var bulk = o.bulk || 1;
      part(g, U.capsule, body, 0, 0.52, -0.05,
           0.52 * bulk, 0.95, 0.52 * bulk, Math.PI / 2, 0, 0);
      part(g, U.sphere, belly, 0, 0.44, 0.02, 0.42 * bulk, 0.4, 0.8);
      part(g, U.sphere, body, 0, 0.72, 0.52, 0.4 * bulk, 0.38, 0.4);
      if (o.snout !== false)
        part(g, U.box, o.snoutMat || body, 0, 0.64, 0.78,
             0.26, 0.2, 0.34);
      part(g, U.sphere, M("#2c2219"), 0, 0.68, 0.96, 0.1, 0.09, 0.08);
      [-1, 1].forEach(function (sd) {
        part(g, U.sphere, M("#1a120a"), 0.13 * sd, 0.8, 0.68,
             0.07, 0.07, 0.05);
        if (o.ears === "punta")
          part(g, U.cone, body, 0.16 * sd, 0.98, 0.44, 0.12, 0.3, 0.12,
               -0.2, 0, -0.25 * sd);
        else if (o.ears === "lunghe")
          part(g, U.capsule, body, 0.14 * sd, 1.08, 0.42,
               0.11, 0.42, 0.11, -0.15, 0, -0.18 * sd);
        else if (o.ears === "tonde")
          part(g, U.sphere, body, 0.2 * sd, 0.92, 0.44, 0.16, 0.16, 0.08);
        if (o.horns)
          part(g, U.cone, bone, 0.24 * sd, 0.92, 0.44, 0.1, 0.42, 0.1,
               -0.4, 0, -0.8 * sd);
        if (o.antlers) {
          part(g, U.cyl, wood, 0.2 * sd, 1.05, 0.42, 0.05, 0.5, 0.05,
               -0.3, 0, -0.5 * sd);
          part(g, U.cyl, wood, 0.34 * sd, 1.18, 0.36, 0.04, 0.34, 0.04,
               0.3, 0, -1.0 * sd);
        }
        if (o.tusks)
          part(g, U.cone, bone, 0.14 * sd, 0.6, 0.86, 0.07, 0.26, 0.07,
               0.5, 0, -0.3 * sd);
        part(g, U.cyl, o.legMat || body, 0.2 * bulk * sd, 0.22, 0.34,
             0.16, 0.44, 0.16);
        part(g, U.cyl, o.legMat || body, 0.2 * bulk * sd, 0.22, -0.42,
             0.16, 0.44, 0.16);
        if (o.wings) {
          part(g, U.box, light, 0.62 * sd, 0.92, -0.28,
               1.0, 0.04, 0.58, 0, 0.5 * sd, 0.4 * sd);
          part(g, U.box, main, 0.78 * sd, 0.72, -0.5,
               0.9, 0.03, 0.46, 0, 0.78 * sd, 0.16 * sd);
        }
      });
      if (o.mane)
        part(g, U.box, o.mane === true ? dark : o.mane,
             0, 0.78, 0.3, 0.14, 0.5, 0.55, 0.35);
      if (o.shell) {
        part(g, U.sphere, o.shell === true ? dark : o.shell,
             0, 0.58, -0.08, 0.78, 0.52, 1.0);
        part(g, U.torus, light, 0, 0.66, -0.08, 0.62, 0.62, 0.62,
             Math.PI / 2);
      }
      if (o.spikes) for (var si = 0; si < 4; si++)
        part(g, U.cone, bone, 0, 0.82 - si * 0.03, 0.3 - si * 0.28,
             0.11, 0.24, 0.11, -0.3);
      if (o.tail !== false)
        part(g, U.cone, o.tailMat || body, 0, 0.52, -0.72,
             0.16, o.tailLen || 0.6, 0.16, -Math.PI / 2 - 0.45);
      if (o.scale) g.scale.setScalar(o.scale);
    }
    function bird(o) {
      o = o || {};
      var body = o.body || main;
      part(g, U.sphere, body, 0, 0.52, 0, 0.52, 0.6, 0.72);
      part(g, U.sphere, light, 0, 0.46, 0.2, 0.38, 0.46, 0.34);
      part(g, U.sphere, body, 0, 0.86, 0.3, 0.38, 0.36, 0.36);
      part(g, U.cone, gold, 0, 0.82, 0.58, 0.14, 0.3, 0.14,
           Math.PI / 2 + 0.25);
      [-1, 1].forEach(function (sd) {
        part(g, U.sphere, M("#ffffff"), 0.13 * sd, 0.92, 0.46,
             0.11, 0.13, 0.06);
        part(g, U.sphere, M("#1a120a"), 0.13 * sd, 0.92, 0.51,
             0.055, 0.07, 0.04);
        part(g, U.box, dark, 0.44 * sd, 0.58, -0.08,
             0.55, 0.05, 0.72, 0, 0.25 * sd, 0.5 * sd);
        part(g, U.cyl, gold, 0.13 * sd, 0.16, 0.08, 0.06, 0.32, 0.06);
        if (o.tufts)
          part(g, U.cone, body, 0.16 * sd, 1.1, 0.26, 0.09, 0.26, 0.09,
               0, 0, -0.35 * sd);
      });
      part(g, U.box, dark, 0, 0.42, -0.52, 0.36, 0.05, 0.5, 0.5);
      if (o.scale) g.scale.setScalar(o.scale);
    }
    function extraModel(kind) {
      var sk = skin;
      switch (kind) {
      /* classi */
      case "paladino": figure({ armor: true, cape: true, hair: true }); break;
      case "ranger": figure({ hood: true, cape: dark, bulk: 0.94 }); break;
      case "stregone": figure({ robe: true, hair: true, cape: dark }); break;
      case "warlock": figure({ robe: true, hood: true, horns: true,
        eyes: "#b46ae8" }); break;
      case "druido": figure({ robe: true, beard: true, hat: "tesa" }); break;
      case "monaco": figure({ skin: sk, torso: main, legs: dark,
        bulk: 0.92, hair: true }); break;
      case "bardo": figure({ hat: "tesa", cape: true, hair: true }); break;
      case "inventore": figure({ bulk: 0.95, hair: true });
        part(g, U.torus, gold, -0.1, 0.96, 0.17, 0.13, 0.13, 0.13);
        part(g, U.torus, gold, 0.1, 0.96, 0.17, 0.13, 0.13, 0.13);
        part(g, U.box, dark, 0, 0.52, 0.24, 0.34, 0.3, 0.1);
        break;
      /* specie */
      case "umano": figure({ hair: true }); break;
      case "elfo": figure({ ears: true, hair: true, bulk: 0.88,
        skin: M("#f2d3ac") }); break;
      case "nano": figure({ beard: true, bulk: 1.18, scale: 0.82,
        armor: true }); break;
      case "halfling": figure({ hair: true, bulk: 0.9, scale: 0.68 }); break;
      case "gnomo": figure({ beard: true, hat: "punta", bulk: 0.9,
        scale: 0.72 }); break;
      case "mezzelfo": figure({ ears: true, hair: true, bulk: 0.94 }); break;
      case "mezzorco": figure({ skin: M("#7a9a58"), tusks: true,
        bulk: 1.18, hair: true }); break;
      case "dragonide": figure({ skin: main, torso: dark, snout: true,
        horns: true, tail: true, bulk: 1.12, eyes: "#ffd94a" }); break;
      case "tiefling": figure({ skin: M("#b85a4a"), horns: true,
        tail: true, hair: true, eyes: "#ffd94a" }); break;
      /* mestieri */
      case "mercante": figure({ robe: true, hat: "tesa" });
        if (!suppressOff)
          part(g, U.sphere, gold, -0.34, 0.46, 0.18, 0.2, 0.24, 0.2);
        break;
      case "fabbro": figure({ bulk: 1.2, beard: true, torso: dark });
        part(g, U.box, M("#4a3421"), 0, 0.56, 0.2, 0.4, 0.52, 0.06);
        break;
      case "guardia": figure({ armor: true, hat: "elmo" }); break;
      case "nobile": figure({ robe: true, hat: "corona", cape: true }); break;
      case "contadino": figure({ hat: "tesa", bulk: 0.96 }); break;
      case "locandiere": figure({ bulk: 1.14, hair: true });
        part(g, U.box, bone, 0, 0.54, 0.2, 0.38, 0.5, 0.06);
        break;
      case "cultista": figure({ robe: true, hood: true,
        eyes: "#ff5a3c" }); break;
      case "bandito": figure({ hood: true, bulk: 0.94 });
        part(g, U.box, M("#2c2219"), 0, 0.88, 0.15, 0.26, 0.1, 0.06);
        break;
      case "pirata": figure({ hat: "tesa", beard: true, cape: dark }); break;
      /* mostri umanoidi */
      case "coboldo": figure({ skin: M("#a86a3a"), snout: true,
        ears: true, tail: true, bulk: 0.85, scale: 0.74,
        eyes: "#ffd94a" }); break;
      case "hobgoblin": figure({ skin: M("#b85a3a"), ears: true,
        armor: true, bulk: 1.05 }); break;
      case "bugbear": figure({ skin: M("#8a6a42"), ears: true,
        beard: dark, bulk: 1.28, scale: 1.12 }); break;
      case "ogre": figure({ skin: M("#c8a878"), bulk: 1.45,
        scale: 1.3, hair: dark }); break;
      case "troll": figure({ skin: M("#5a8a6a"), bulk: 1.3,
        scale: 1.38, ears: true, tusks: true, eyes: "#ff5a3c" }); break;
      case "gigante": figure({ bulk: 1.5, scale: 1.62, beard: true,
        armor: true }); break;
      case "ciclope": figure({ bulk: 1.45, scale: 1.5, beard: dark });
        part(g, U.sphere, M("#ffffff"), 0, 0.96, 0.17, 0.16, 0.16, 0.08);
        part(g, U.sphere, M("#1a120a"), 0, 0.96, 0.23, 0.08, 0.08, 0.05);
        break;
      case "minotauro": figure({ skin: M("#8a5a3a"), snout: true,
        horns: true, bulk: 1.35, scale: 1.22, eyes: "#ff5a3c" }); break;
      case "centauro":
        quad({ body: M("#9a6a42"), snout: false, tailMat: dark });
        part(g, U.capsule, main, 0, 1.02, 0.42, 0.42, 0.5, 0.36);
        part(g, U.cyl, main, -0.3, 1.04, 0.46, 0.13, 0.42, 0.13, 0, 0, 0.55);
        part(g, U.cyl, main, 0.3, 1.04, 0.46, 0.13, 0.42, 0.13, 0, 0, -0.55);
        part(g, U.sphere, sk, 0, 1.42, 0.42, 0.3, 0.32, 0.3);
        part(g, U.sphere, hairMat, 0, 1.5, 0.38, 0.33, 0.24, 0.33);
        break;
      case "arpia": figure({ skin: M("#d8b898"), wings: dark,
        hair: true, bulk: 0.9, eyes: "#ffd94a" }); break;
      case "medusa": figure({ skin: M("#7a9a58"), robe: true,
        eyes: "#ffd94a" });
        for (var mi = 0; mi < 6; mi++) {
          var ma = (mi - 2.5) * 0.55;
          part(g, U.cyl, M("#4a7a34"), Math.sin(ma) * 0.2, 1.16,
               Math.cos(ma) * 0.12 - 0.04, 0.07, 0.42, 0.07,
               -0.4, 0, -ma * 0.7);
          part(g, U.sphere, M("#6aa84a"), Math.sin(ma) * 0.3, 1.36,
               Math.cos(ma) * 0.16 - 0.1, 0.11, 0.1, 0.13);
        }
        break;
      case "zombie": figure({ skin: M("#8aa878"), bulk: 1.05,
        eyes: "#e8e0cc" });
        part(g, U.cyl, M("#8aa878"), -0.34, 0.66, 0.3, 0.13, 0.5, 0.13,
             Math.PI / 2.4, 0, 0.3);
        part(g, U.cyl, M("#8aa878"), 0.34, 0.66, 0.3, 0.13, 0.5, 0.13,
             Math.PI / 2.4, 0, -0.3);
        break;
      case "ghoul": figure({ skin: M("#b8b898"), bulk: 0.92,
        eyes: "#ff5a3c", ears: true }); break;
      case "mummia": figure({ skin: bone, torso: bone, legs: bone,
        eyes: "#ffd94a" });
        [0.42, 0.6, 0.78].forEach(function (y) {
          part(g, U.torus, M("#cbb693"), 0, y, 0, 0.46, 0.46, 0.4,
               Math.PI / 2);
        });
        break;
      case "vampiro": figure({ skin: M("#e8dcc8"), cape: M("#2c1a2a"),
        hair: M("#1a120a"), eyes: "#ff3c3c" });
        [-1, 1].forEach(function (sd) {
          part(g, U.cone, bone, 0.07 * sd, 0.82, 0.16, 0.05, 0.14, 0.05,
               Math.PI);
        });
        break;
      case "fantasma": {
        var gm = M("#cfe4f2", { opacity: ghost ? op : 0.62,
                                emissive: "#5a7a9a" });
        part(g, U.cone, gm, 0, 0.48, 0, 0.62, 0.96, 0.62);
        part(g, U.sphere, gm, 0, 0.96, 0.02, 0.34, 0.38, 0.34);
        [-1, 1].forEach(function (sd) {
          part(g, U.sphere, M("#1a2a3a", { emissive: "#7fd4ff" }),
               0.1 * sd, 1.0, 0.17, 0.08, 0.12, 0.05);
          part(g, U.cyl, gm, 0.32 * sd, 0.66, 0.1, 0.12, 0.44, 0.12,
               0.5, 0, 0.7 * sd);
        });
        break; }
      case "mimic":
        part(g, U.box, main, 0, 0.3, 0, 0.9, 0.56, 0.66);
        part(g, U.box, dark, 0, 0.68, -0.12, 0.94, 0.24, 0.7, -0.35);
        part(g, U.box, M("#7a1a2a"), 0, 0.56, 0.18, 0.8, 0.14, 0.4);
        for (var ti = -3; ti <= 3; ti++)
          part(g, U.cone, bone, ti * 0.11, 0.62, 0.36, 0.07, 0.18, 0.07,
               Math.PI);
        part(g, U.box, M("#c85a6a"), 0.12, 0.44, 0.48, 0.18, 0.06, 0.4, 0.3);
        [-1, 1].forEach(function (sd) {
          part(g, U.sphere, M("#ffd94a", { emissive: "#c98a00" }),
               0.2 * sd, 0.82, 0.22, 0.09, 0.09, 0.07);
          part(g, U.cyl, dark, 0.34 * sd, 0.1, 0.2, 0.14, 0.2, 0.14);
        });
        part(g, U.box, gold, 0, 0.52, 0.36, 0.16, 0.2, 0.06);
        break;
      case "golem": {
        var gm2 = armorMat;
        part(g, U.box, gm2, -0.16, 0.24, 0, 0.24, 0.48, 0.28);
        part(g, U.box, gm2, 0.16, 0.24, 0, 0.24, 0.48, 0.28);
        part(g, U.box, gm2, 0, 0.72, 0, 0.66, 0.56, 0.44);
        part(g, U.box, dark, -0.46, 0.66, 0, 0.22, 0.62, 0.26, 0, 0, 0.18);
        part(g, U.box, dark, 0.46, 0.66, 0, 0.22, 0.62, 0.26, 0, 0, -0.18);
        part(g, U.box, gm2, 0, 1.14, 0, 0.36, 0.34, 0.36);
        part(g, U.sphere, M("#7fd4ff", { emissive: "#2a7aaa" }),
             0, 0.76, 0.24, 0.16, 0.16, 0.08);
        [-1, 1].forEach(function (sd) {
          part(g, U.sphere, M("#ffd94a", { emissive: "#c98a00" }),
               0.09 * sd, 1.18, 0.19, 0.07, 0.07, 0.05);
        });
        g.scale.setScalar(1.18);
        break; }
      case "demone": figure({ skin: M("#b83a2a"), horns: true,
        wings: M("#5a1a1a"), tail: true, bulk: 1.2, scale: 1.15,
        eyes: "#ffd94a" }); break;
      case "diavolo": figure({ skin: M("#8a2a3a"), horns: true,
        wings: dark, tail: true, robe: true, eyes: "#ffd94a" }); break;
      case "angelo": figure({ robe: true, wings: bone, hair: gold,
        eyes: "#7fd4ff" });
        part(g, U.torus, M("#ffd97a", { emissive: "#c98a00" }),
             0, 1.22, 0, 0.3, 0.3, 0.3, Math.PI / 2.3);
        break;
      case "elementale-fuoco": case "elementale-acqua":
      case "elementale-terra": case "elementale-aria": {
        var ec = { "elementale-fuoco": "#ff7a2a",
                   "elementale-acqua": "#3a9ad8",
                   "elementale-terra": "#9a7a4a",
                   "elementale-aria": "#cfe4f2" }[kind];
        var em = M(colors.corpo || ec, { emissive: ec,
                   opacity: ghost ? op : 0.88, rough: 0.35 });
        part(g, U.cone, em, 0, 0.5, 0, 0.66, 1.0, 0.66);
        part(g, U.sphere, em, 0, 0.94, 0.02, 0.4, 0.42, 0.4);
        [-1, 1].forEach(function (sd) {
          part(g, U.cyl, em, 0.4 * sd, 0.68, 0.06, 0.16, 0.56, 0.16,
               0, 0, 0.7 * sd);
          part(g, U.sphere, M("#ffffff", { emissive: ec }),
               0.11 * sd, 0.98, 0.2, 0.08, 0.08, 0.05);
          part(g, U.rock, em, 0.34 * sd, 1.16, -0.1, 0.2, 0.26, 0.2,
               0.4, sd, 0.2);
        });
        part(g, U.rock, em, 0, 1.28, -0.06, 0.24, 0.3, 0.24, 0.3, 0.6, 0);
        break; }
      case "pianta":
        part(g, U.cyl, M("#4a7a34"), 0, 0.4, 0, 0.22, 0.8, 0.22, 0.12);
        part(g, U.sphere, main, 0, 0.92, 0.08, 0.52, 0.44, 0.52);
        part(g, U.box, M("#7a1a2a"), 0, 0.88, 0.34, 0.4, 0.12, 0.24);
        for (var pi = -2; pi <= 2; pi++)
          part(g, U.cone, bone, pi * 0.09, 0.8, 0.44, 0.06, 0.16, 0.06,
               Math.PI);
        [-1, 1].forEach(function (sd) {
          part(g, U.sphere, dark, 0.42 * sd, 0.62, -0.1, 0.5, 0.1, 0.34,
               0, 0.4 * sd, 0.5 * sd);
          part(g, U.cyl, M("#4a7a34"), 0.2 * sd, 0.12, 0.24,
               0.09, 0.34, 0.09, 0.7, 0, 0.5 * sd);
        });
        break;
      case "fungo":
        part(g, U.capsule, bone, 0, 0.44, 0, 0.46, 0.5, 0.4);
        part(g, U.sphere, main, 0, 0.86, 0, 0.86, 0.42, 0.86);
        [[-0.24, 0.1], [0.2, -0.14], [0.05, 0.26]].forEach(function (p) {
          part(g, U.sphere, bone, p[0], 1.04, p[1], 0.16, 0.08, 0.16);
        });
        [-1, 1].forEach(function (sd) {
          part(g, U.sphere, M("#1a120a"), 0.11 * sd, 0.56, 0.2,
               0.07, 0.09, 0.05);
          part(g, U.cyl, bone, 0.3 * sd, 0.46, 0.04, 0.11, 0.4, 0.11,
               0, 0, 0.6 * sd);
          part(g, U.cyl, bone, 0.12 * sd, 0.14, 0, 0.14, 0.28, 0.14);
        });
        break;
      case "lich": figure({ skin: bone, robe: true, hat: "corona",
        eyes: "#7fd4ff" }); break;
      case "occhio": {
        part(g, U.sphere, main, 0, 0.78, 0, 0.78, 0.74, 0.78);
        part(g, U.sphere, bone, 0, 0.8, 0.3, 0.44, 0.44, 0.3);
        part(g, U.sphere, M("#a03a2a", { emissive: "#6a1420" }),
             0, 0.8, 0.52, 0.2, 0.2, 0.12);
        part(g, U.box, dark, 0, 0.52, 0.34, 0.44, 0.1, 0.2);
        for (var oi = -3; oi <= 3; oi++) {
          if (!oi) continue;
          var oa = oi * 0.42;
          part(g, U.cyl, dark, Math.sin(oa) * 0.34, 1.22,
               Math.cos(oa) * 0.18 - 0.08, 0.06, 0.52, 0.06,
               -0.3, 0, -oa * 0.8);
          part(g, U.sphere, bone, Math.sin(oa) * 0.52, 1.48,
               Math.cos(oa) * 0.22 - 0.14, 0.13, 0.13, 0.13);
          part(g, U.sphere, M("#1a120a"), Math.sin(oa) * 0.52, 1.5,
               Math.cos(oa) * 0.22 - 0.03, 0.06, 0.06, 0.05);
        }
        break; }
      case "elementale": {
        var gm3 = M(colors.corpo || color, { emissive: shade(color, 0.6),
                    opacity: ghost ? op : 0.9, rough: 0.35 });
        part(g, U.cone, gm3, 0, 0.5, 0, 0.66, 1.0, 0.66);
        part(g, U.sphere, gm3, 0, 0.94, 0.02, 0.4, 0.42, 0.4);
        [-1, 1].forEach(function (sd) {
          part(g, U.cyl, gm3, 0.4 * sd, 0.68, 0.06, 0.16, 0.56, 0.16,
               0, 0, 0.7 * sd);
          part(g, U.sphere, M("#ffffff", { emissive: color }),
               0.11 * sd, 0.98, 0.2, 0.08, 0.08, 0.05);
        });
        break; }
      case "viverna": quad({ wings: true, spikes: true, bulk: 1.05,
        ears: "punta", tailLen: 0.95 }); break;
      case "grifone": quad({ body: M("#c8a868"), wings: true,
        ears: "punta", tailMat: dark }); break;
      case "unicorno": quad({ body: bone, belly: bone, mane: main,
        ears: "punta" });
        part(g, U.cone, gold, 0, 0.98, 0.72, 0.09, 0.44, 0.09, 0.7);
        break;
      case "idra":
        quad({ bulk: 1.25, spikes: true, tailLen: 0.9, snout: false });
        [-0.34, 0, 0.34].forEach(function (hx, hi) {
          part(g, U.cyl, main, hx, 0.92, 0.5, 0.2, 0.72, 0.2,
               0.35, 0, -hx * 0.7);
          part(g, U.box, main, hx * 1.5, 1.3 + (hi === 1 ? 0.14 : 0),
               0.66, 0.3, 0.26, 0.46, 0.2);
          part(g, U.cone, dark, hx * 1.5, 1.22 + (hi === 1 ? 0.14 : 0),
               0.94, 0.2, 0.34, 0.2, Math.PI / 2 + 0.2);
          [-1, 1].forEach(function (sd) {
            part(g, U.sphere, M("#ffd94a", { emissive: "#c98a00" }),
                 hx * 1.5 + 0.1 * sd, 1.38 + (hi === 1 ? 0.14 : 0), 0.84,
                 0.07, 0.07, 0.05);
          });
        });
        break;
      /* animali */
      case "lupo": quad({ body: M("#8a8a92"), ears: "punta",
        tailMat: dark }); break;
      case "cane": quad({ body: M("#b08954"), ears: "tonde",
        scale: 0.82 }); break;
      case "gatto": quad({ body: main, ears: "punta", scale: 0.58,
        tailLen: 0.7 }); break;
      case "orso": quad({ body: M("#6a4a2e"), ears: "tonde",
        bulk: 1.3, scale: 1.12, tail: false }); break;
      case "cavallo": quad({ body: M("#8a5a3a"), mane: dark,
        ears: "punta", scale: 1.12, tailMat: dark, tailLen: 0.75 });
        part(g, U.box, main, 0, 0.82, -0.05, 0.56, 0.12, 0.6);
        break;
      case "cinghiale": quad({ body: M("#5a4a3a"), tusks: true,
        ears: "punta", bulk: 1.12, scale: 0.88 }); break;
      case "cervo": quad({ body: M("#a87a4e"), antlers: true,
        ears: "tonde", scale: 1.05, tail: false }); break;
      case "coniglio": quad({ body: bone, ears: "lunghe", scale: 0.5,
        tail: false }); break;
      case "volpe": quad({ body: M("#c86a2a"), ears: "punta",
        scale: 0.72, tailMat: bone, tailLen: 0.8 }); break;
      case "gufo": bird({ body: M("#8a6a42"), tufts: true,
        scale: 0.85 }); break;
      case "corvo": bird({ body: M("#2e2e3a"), scale: 0.72 }); break;
      case "falco": bird({ body: M("#7a5a3a"), scale: 0.8 }); break;
      case "pipistrello": {
        var bm = M("#4a3a5a");
        part(g, U.sphere, bm, 0, 0.62, 0, 0.42, 0.5, 0.44);
        part(g, U.sphere, bm, 0, 0.92, 0.12, 0.34, 0.32, 0.32);
        [-1, 1].forEach(function (sd) {
          part(g, U.cone, bm, 0.14 * sd, 1.12, 0.08, 0.11, 0.3, 0.11,
               0, 0, -0.3 * sd);
          part(g, U.sphere, M("#ff5a3c", { emissive: "#b52a12" }),
               0.09 * sd, 0.95, 0.27, 0.06, 0.06, 0.04);
          part(g, U.box, M("#3a2c4a", { double: true }),
               0.58 * sd, 0.74, -0.12, 0.95, 0.03, 0.55,
               0, 0.4 * sd, 0.35 * sd);
          part(g, U.box, M("#3a2c4a", { double: true }),
               0.72 * sd, 0.5, -0.3, 0.8, 0.03, 0.42,
               0, 0.7 * sd, -0.1 * sd);
        });
        break; }
      case "serpente": {
        var sm = M("#4a8a4a");
        part(g, U.torus, sm, 0, 0.14, 0, 0.72, 0.72, 0.72, Math.PI / 2);
        part(g, U.torus, dark, 0, 0.26, 0.05, 0.52, 0.52, 0.52,
             Math.PI / 2);
        part(g, U.cyl, sm, 0, 0.58, 0.28, 0.2, 0.62, 0.2, 0.35);
        part(g, U.sphere, sm, 0, 0.9, 0.42, 0.34, 0.28, 0.44);
        [-1, 1].forEach(function (sd) {
          part(g, U.sphere, M("#ffd94a", { emissive: "#c98a00" }),
               0.11 * sd, 0.96, 0.58, 0.07, 0.07, 0.05);
        });
        part(g, U.box, M("#c83a4a"), 0, 0.86, 0.72, 0.05, 0.03, 0.26);
        break; }
      case "rana": {
        var fm = M("#5aa84a");
        part(g, U.sphere, fm, 0, 0.32, 0, 0.72, 0.52, 0.72);
        part(g, U.sphere, light, 0, 0.26, 0.16, 0.5, 0.36, 0.44);
        [-1, 1].forEach(function (sd) {
          part(g, U.sphere, fm, 0.2 * sd, 0.58, 0.2, 0.2, 0.2, 0.2);
          part(g, U.sphere, M("#ffffff"), 0.2 * sd, 0.62, 0.3,
               0.13, 0.13, 0.08);
          part(g, U.sphere, M("#1a120a"), 0.2 * sd, 0.62, 0.37,
               0.06, 0.07, 0.04);
          part(g, U.sphere, fm, 0.4 * sd, 0.2, -0.22, 0.34, 0.3, 0.44);
          part(g, U.cyl, fm, 0.26 * sd, 0.16, 0.34, 0.11, 0.32, 0.11);
        });
        g.scale.setScalar(0.85);
        break; }
      case "ragno": {
        var pm = M("#3a2c3a");
        part(g, U.sphere, pm, 0, 0.44, -0.14, 0.66, 0.58, 0.78);
        part(g, U.sphere, main, 0, 0.5, 0.34, 0.42, 0.4, 0.42);
        [-1, 1].forEach(function (sd) {
          part(g, U.sphere, M("#ff5a3c", { emissive: "#b52a12" }),
               0.1 * sd, 0.56, 0.52, 0.07, 0.07, 0.05);
          part(g, U.cone, bone, 0.12 * sd, 0.36, 0.52, 0.07, 0.24, 0.07,
               Math.PI - 0.4, 0, -0.3 * sd);
          for (var li = 0; li < 4; li++) {
            var lz = 0.34 - li * 0.24;
            part(g, U.cyl, pm, 0.52 * sd, 0.52, lz, 0.07, 0.72, 0.07,
                 (li - 1.5) * 0.35, 0, 1.05 * sd);
            part(g, U.cyl, pm, 0.82 * sd, 0.24, lz + (li - 1.5) * 0.12,
                 0.06, 0.6, 0.06, (li - 1.5) * 0.3, 0, 0.35 * sd);
          }
        });
        break; }
      case "scorpione": {
        var qm = M("#8a5a2a");
        part(g, U.sphere, qm, 0, 0.36, -0.05, 0.58, 0.44, 0.95);
        part(g, U.sphere, dark, 0, 0.4, 0.42, 0.44, 0.36, 0.4);
        [-1, 1].forEach(function (sd) {
          part(g, U.sphere, M("#1a120a"), 0.1 * sd, 0.48, 0.58,
               0.06, 0.06, 0.04);
          part(g, U.cyl, qm, 0.42 * sd, 0.36, 0.5, 0.13, 0.52, 0.13,
               0.9, 0, 0.7 * sd);
          part(g, U.sphere, qm, 0.58 * sd, 0.42, 0.78, 0.3, 0.26, 0.4);
          part(g, U.cone, dark, 0.58 * sd, 0.46, 1.02, 0.16, 0.34, 0.16,
               Math.PI / 2);
          for (var qi = 0; qi < 3; qi++)
            part(g, U.cyl, qm, 0.48 * sd, 0.3, 0.2 - qi * 0.3,
                 0.07, 0.62, 0.07, (qi - 1) * 0.4, 0, 1.0 * sd);
        });
        part(g, U.cyl, qm, 0, 0.62, -0.62, 0.16, 0.72, 0.16, -0.7);
        part(g, U.cyl, qm, 0, 0.98, -0.82, 0.13, 0.5, 0.13, 0.5);
        part(g, U.cone, M("#c83a2a"), 0, 1.2, -0.62, 0.14, 0.36, 0.14,
             2.2);
        break; }
      case "granchio": {
        var cm = M("#c85a3a");
        part(g, U.sphere, cm, 0, 0.34, 0, 0.92, 0.44, 0.68);
        [-1, 1].forEach(function (sd) {
          part(g, U.cyl, cm, 0.14 * sd, 0.62, 0.28, 0.06, 0.3, 0.06);
          part(g, U.sphere, M("#1a120a"), 0.14 * sd, 0.8, 0.3,
               0.09, 0.09, 0.09);
          part(g, U.cyl, cm, 0.56 * sd, 0.36, 0.34, 0.14, 0.5, 0.14,
               0.8, 0, 0.8 * sd);
          part(g, U.sphere, cm, 0.74 * sd, 0.44, 0.62, 0.36, 0.3, 0.46);
          part(g, U.cone, dark, 0.74 * sd, 0.5, 0.92, 0.18, 0.36, 0.18,
               Math.PI / 2);
          for (var gi2 = 0; gi2 < 3; gi2++)
            part(g, U.cyl, cm, 0.6 * sd, 0.26, 0.08 - gi2 * 0.26,
                 0.07, 0.62, 0.07, (gi2 - 1) * 0.45, 0, 1.05 * sd);
        });
        break; }
      case "squalo": {
        var hm = M("#7a9ab8");
        part(g, U.capsule, hm, 0, 0.52, -0.05, 0.56, 1.1, 0.56,
             Math.PI / 2, 0, 0);
        part(g, U.sphere, bone, 0, 0.42, 0.12, 0.46, 0.4, 0.95);
        part(g, U.cone, hm, 0, 0.52, 0.72, 0.42, 0.55, 0.42,
             Math.PI / 2);
        part(g, U.cone, hm, 0, 0.92, -0.1, 0.3, 0.5, 0.08, -0.35);
        part(g, U.box, hm, 0, 0.56, -0.88, 0.06, 0.72, 0.42, 0.4);
        [-1, 1].forEach(function (sd) {
          part(g, U.sphere, M("#1a120a"), 0.2 * sd, 0.62, 0.52,
               0.07, 0.07, 0.05);
          part(g, U.box, hm, 0.5 * sd, 0.4, 0.18, 0.62, 0.05, 0.34,
               0, 0.3 * sd, -0.45 * sd);
        });
        for (var hi2 = -3; hi2 <= 3; hi2++)
          part(g, U.cone, bone, hi2 * 0.07, 0.38, 0.78, 0.05, 0.14, 0.05,
               Math.PI);
        break; }
      case "tartaruga": quad({ body: M("#5a8a4a"), shell: M("#4a6a34"),
        ears: false, scale: 0.9, tail: false }); break;
      default: return false;
      }
      return true;
    }
    /* Oggetti in mano: gruppo locale con origine nell'impugnatura,
       ancorato alla mano/zampa del modello. Così posizione,
       rotazione e scala restano coerenti su umanoidi, piccoli,
       giganti, quadrupedi e creature senza mani. */
    function handAnchors() {
      var r = { x: 0.42, y: 0.46, z: 0.14, s: 1 };
      var l = { x: -0.42, y: 0.46, z: 0.14, s: 1 };
      var robeKinds = ["mago","chierico","druido","stregone","warlock",
        "npc","mercante","nobile","cultista","medusa","diavolo",
        "angelo","lich"];
      if (robeKinds.indexOf(kind) >= 0) {
        r.x = 0.38; l.x = -0.38; r.y = l.y = 0.45;
      }
      if (kind === "goblin" || kind === "coboldo") {
        r = { x: 0.36, y: 0.34, z: 0.14, s: 0.82 };
        l = { x: -0.36, y: 0.34, z: 0.14, s: 0.82 };
      } else if (kind === "halfling") {
        r = { x: 0.34, y: 0.32, z: 0.14, s: 0.8 };
        l = { x: -0.34, y: 0.32, z: 0.14, s: 0.8 };
      } else if (kind === "nano") {
        r = { x: 0.46, y: 0.38, z: 0.12, s: 0.94 };
        l = { x: -0.42, y: 0.38, z: 0.12, s: 0.94 };
      } else if (kind === "gnomo") {
        r.s = l.s = 0.85;
      } else if (["orco","golem","demone","bugbear","minotauro",
                  "ogre","troll","gigante","ciclope"].indexOf(kind) >= 0) {
        r.x = 0.54; l.x = -0.54; r.s = l.s = 1.12;
      } else if (kind === "centauro") {
        r = { x: 0.42, y: 0.9, z: 0.52, s: 1 };
        l = { x: -0.42, y: 0.9, z: 0.52, s: 1 };
      } else if (["lupo","cane","gatto","orso","cavallo","cinghiale",
                  "cervo","coniglio","volpe","unicorno","grifone",
                  "viverna","idra","drago","tartaruga"].indexOf(kind) >= 0) {
        /* zampa anteriore destra/sinistra, oggetto ben visibile */
        r = { x: 0.38, y: 0.4, z: 0.38, s: 0.92 };
        l = { x: -0.38, y: 0.4, z: 0.38, s: 0.92 };
        if (kind === "drago" || kind === "idra") { r.y = l.y = 0.48; }
      } else if (["gufo","corvo","falco","pipistrello","arpia"]
                 .indexOf(kind) >= 0) {
        r = { x: 0.4, y: 0.48, z: 0.18, s: 0.88 };
        l = { x: -0.4, y: 0.48, z: 0.18, s: 0.88 };
      } else if (kind === "serpente") {
        r = { x: 0.34, y: 0.52, z: 0.28, s: 0.9 };
        l = { x: -0.34, y: 0.52, z: 0.28, s: 0.9 };
      } else if (kind === "ragno" || kind === "scorpione") {
        r = { x: 0.56, y: 0.36, z: 0.36, s: 0.9 };
        l = { x: -0.56, y: 0.36, z: 0.36, s: 0.9 };
      } else if (kind === "granchio") {
        r = { x: 0.68, y: 0.46, z: 0.56, s: 0.92 };
        l = { x: -0.68, y: 0.46, z: 0.56, s: 0.92 };
      } else if (kind === "squalo") {
        r = { x: 0.5, y: 0.42, z: 0.24, s: 0.92 };
        l = { x: -0.5, y: 0.42, z: 0.24, s: 0.92 };
      } else if (kind === "slime" || kind === "mimic") {
        r = { x: 0.46, y: 0.42, z: 0.24, s: 0.94 };
        l = { x: -0.46, y: 0.42, z: 0.24, s: 0.94 };
      } else if (kind === "occhio") {
        r = { x: 0.46, y: 0.72, z: 0.24, s: 0.94 };
        l = { x: -0.46, y: 0.72, z: 0.24, s: 0.94 };
      } else if (["pianta","fungo","fantasma","elementale",
                  "elementale-fuoco","elementale-acqua",
                  "elementale-terra","elementale-aria"].indexOf(kind) >= 0) {
        r = { x: 0.44, y: 0.5, z: 0.16, s: 0.94 };
        l = { x: -0.44, y: 0.5, z: 0.16, s: 0.94 };
      } else if (kind === "zombie") {
        r = { x: 0.36, y: 0.62, z: 0.52, s: 1 };
        l = { x: -0.36, y: 0.62, z: 0.52, s: 1 };
      }
      return { right: r, left: l };
    }
    function heldGroup(side, id, anchor) {
      var held = new T.Group();
      held.position.set(anchor.x, anchor.y, anchor.z);
      held.scale.setScalar(anchor.s || 1);
      held.userData = { held: side, heldId: id };
      g.add(held);
      /* mano/zampa sull'impugnatura: niente oggetti galleggianti */
      part(held, U.sphere, skin, 0, 0, 0, 0.14, 0.14, 0.14);
      return held;
    }
    function handWeapon(id) {
      var a = handAnchors(), anchor = a.right;
      if (id === "arco") {
        anchor = { x: a.left.x, y: a.left.y + 0.08,
                   z: a.left.z + 0.1, s: a.left.s * 0.96 };
      } else if (id === "balestra") {
        anchor = { x: 0.1, y: a.right.y + 0.14,
                   z: a.right.z + 0.16, s: a.right.s * 0.96 };
      }
      var h = heldGroup("weapon", id, anchor);
      if (id === "spada" || id === "spadone") {
        var len = id === "spadone" ? 0.86 : 0.58;
        h.rotation.z = -0.16;
        part(h, U.box, weaponMat, 0, len / 2 + 0.08, 0,
             0.11, len, 0.035);
        part(h, U.cone, weaponMat, 0, len + 0.15, 0,
             0.11, 0.16, 0.04);
        part(h, U.box, gold, 0, 0.04, 0, 0.24, 0.05, 0.08);
        part(h, U.cyl, heldWood, 0, -0.08, 0, 0.065, 0.2, 0.065);
        part(h, U.sphere, gold, 0, -0.2, 0, 0.09, 0.09, 0.09);
      } else if (id === "ascia" || id === "ascia-doppia") {
        h.rotation.z = -0.2;
        part(h, U.cyl, heldWood, 0, 0.18, 0, 0.07, 0.8, 0.07);
        part(h, U.box, weaponMat, 0.17, 0.48, 0, 0.32, 0.38, 0.05);
        part(h, U.cone, weaponMat, 0.34, 0.48, 0, 0.12, 0.34, 0.05,
             0, 0, -Math.PI / 2);
        if (id === "ascia-doppia") {
          part(h, U.box, weaponMat, -0.17, 0.44, 0, 0.28, 0.34, 0.05);
          part(h, U.cone, weaponMat, -0.32, 0.44, 0, 0.11, 0.3, 0.05,
               0, 0, Math.PI / 2);
        }
      } else if (id === "arco") {
        /* arco nella sinistra, corda e freccia rivolte in avanti */
        part(h, U.torus, heldWood, 0, 0.22, 0, 0.58, 0.86, 0.58,
             0, 0.42, 0);
        part(h, U.box, bone, -0.1, 0.22, 0.1, 0.02, 0.82, 0.02,
             0, 0.42);
        part(h, U.cyl, heldWood, 0.08, 0.22, 0.2, 0.035, 0.66, 0.035,
             Math.PI / 2 - 0.08, 0.25);
        part(h, U.cone, weaponMat, 0.14, 0.25, 0.54,
             0.08, 0.17, 0.08, Math.PI / 2 - 0.08);
        part(h, U.box, main, -0.02, 0.22, -0.12, 0.05, 0.16, 0.12,
             0.4, 0.25);
      } else if (id === "balestra") {
        part(h, U.box, heldWood, 0, 0, 0.16, 0.11, 0.13, 0.74, -0.06);
        part(h, U.torus, heldWood, 0, 0.05, 0.48,
             0.66, 0.3, 0.66, Math.PI / 2, 0, 0);
        part(h, U.box, bone, 0, 0.05, 0.34, 0.62, 0.02, 0.02);
        part(h, U.cyl, weaponMat, 0, 0.1, 0.3, 0.04, 0.56, 0.04,
             Math.PI / 2 - 0.06);
        part(h, U.cone, weaponMat, 0, 0.12, 0.62, 0.08, 0.16, 0.08,
             Math.PI / 2 - 0.06);
        part(h, U.box, dark, 0, -0.1, -0.12, 0.1, 0.2, 0.12, 0.35);
      } else if (id === "bastone" || id === "scettro") {
        var bl = id === "bastone" ? 1.28 : 0.64;
        h.rotation.z = 0.05;
        part(h, U.cyl, heldWood, 0, bl / 2 - 0.32, 0, 0.06, bl, 0.06);
        part(h, U.sphere, M(colors.arma || color,
             { emissive: colors.arma || color }),
             0, bl - 0.2, 0, 0.2, 0.2, 0.2);
        part(h, U.torus, gold, 0, bl - 0.2, 0, 0.25, 0.25, 0.25,
             0.6, 0.4);
        part(h, U.cyl, gold, 0, bl - 0.38, 0, 0.09, 0.08, 0.09);
      } else if (id === "lancia" || id === "alabarda") {
        h.rotation.z = -0.08;
        part(h, U.cyl, heldWood, 0, 0.55, 0, 0.06, 1.58, 0.06);
        part(h, U.cone, weaponMat, 0, 1.48, 0, 0.12, 0.38, 0.12);
        part(h, U.cyl, gold, 0, 1.26, 0, 0.09, 0.08, 0.09);
        if (id === "alabarda") {
          part(h, U.box, weaponMat, 0.18, 1.18, 0, 0.3, 0.36, 0.05);
          part(h, U.cone, weaponMat, 0.34, 1.18, 0, 0.12, 0.32, 0.05,
               0, 0, -Math.PI / 2);
        }
      } else if (id === "daga") {
        h.rotation.set(0.3, 0, -0.42);
        part(h, U.box, weaponMat, 0, 0.22, 0.02, 0.09, 0.36, 0.035);
        part(h, U.cone, weaponMat, 0, 0.46, 0.02, 0.09, 0.14, 0.04);
        part(h, U.box, gold, 0, 0.02, 0, 0.18, 0.04, 0.07);
        part(h, U.cyl, heldWood, 0, -0.08, 0, 0.055, 0.16, 0.055);
      } else if (id === "mazza") {
        h.rotation.z = -0.22;
        part(h, U.cyl, heldWood, 0, 0.18, 0, 0.07, 0.58, 0.07);
        part(h, U.sphere, weaponMat, 0, 0.56, 0, 0.27, 0.29, 0.27);
        for (var wi = 0; wi < 6; wi++) {
          var wa = wi / 6 * Math.PI * 2;
          part(h, U.cone, weaponMat, Math.cos(wa) * 0.15,
               0.56 + Math.sin(wa) * 0.15, 0, 0.06, 0.15, 0.06,
               0, 0, wa - Math.PI / 2);
        }
      } else if (id === "martello") {
        h.rotation.z = -0.18;
        part(h, U.cyl, heldWood, 0, 0.22, 0, 0.07, 0.76, 0.07);
        part(h, U.box, weaponMat, 0, 0.62, 0, 0.44, 0.23, 0.23);
        part(h, U.box, gold, 0, 0.62, 0.13, 0.3, 0.12, 0.04);
      } else if (id === "falce") {
        h.rotation.z = -0.06;
        part(h, U.cyl, heldWood, 0, 0.62, 0, 0.06, 1.55, 0.06);
        part(h, U.torus, weaponMat, 0.3, 1.32, 0,
             0.54, 0.54, 0.2, 0, 0, 2.25);
        part(h, U.cone, weaponMat, 0.72, 1.08, 0, 0.1, 0.3, 0.05,
             0, 0, -2.25);
      } else if (id === "frusta") {
        part(h, U.cyl, heldWood, 0, 0, 0, 0.065, 0.28, 0.065,
             0, 0, -0.35);
        var fx = 0.08, fy = 0.14;
        for (var fi = 0; fi < 5; fi++) {
          var ang = -0.75 + fi * 0.42;
          var nx = fx + Math.sin(-ang) * 0.27;
          var ny = fy + Math.cos(ang) * 0.27;
          part(h, U.cyl, colors.arma ? weaponMat : M("#4a3421"),
               (fx + nx) / 2, (fy + ny) / 2, 0.02,
               0.045 - fi * 0.005, 0.29, 0.045 - fi * 0.005,
               0, 0, ang);
          fx = nx; fy = ny;
        }
        part(h, U.cone, weaponMat, fx, fy, 0.02, 0.07, 0.16, 0.07,
             0, 0, 0.9);
      } else if (id === "fionda") {
        h.rotation.z = -0.12;
        part(h, U.cyl, heldWood, 0, 0.08, 0, 0.06, 0.36, 0.06);
        part(h, U.cyl, heldWood, -0.08, 0.34, 0, 0.05, 0.28, 0.05,
             0, 0, 0.5);
        part(h, U.cyl, heldWood, 0.08, 0.34, 0, 0.05, 0.28, 0.05,
             0, 0, -0.5);
        part(h, U.box, dark, 0, 0.48, 0.02, 0.2, 0.04, 0.08);
        part(h, U.sphere, colors.arma ? weaponMat
             : M("#8a7150", { flat: true }),
             0, 0.54, 0.04, 0.12, 0.12, 0.12);
      }
    }
    function offHand(id) {
      var a = handAnchors(), anchor = a.left;
      /* arco/balestra occupano già il centro-sinistra: sposta
         l'oggetto secondario fuori, senza sovrapporlo */
      if (look.weapon === "arco" || look.weapon === "balestra")
        anchor = { x: a.left.x - 0.14, y: a.left.y - 0.04,
                   z: a.left.z + 0.16, s: a.left.s * 0.94 };
      if (id === "liuto")
        anchor = { x: -0.2, y: a.left.y + 0.02,
                   z: a.left.z + 0.14, s: a.left.s };
      var h = heldGroup("offhand", id, anchor);
      if (id === "scudo" || id === "scudo-torre") {
        var sh = id === "scudo-torre" ? 0.8 : 0.56;
        h.rotation.y = -0.18;
        part(h, U.box, colors.arma ? weaponMat : armorMat,
             0, 0.1, 0.05, 0.44, sh, 0.07);
        part(h, U.box, heldMain, 0, 0.1, 0.095, 0.32, sh * 0.8, 0.03);
        part(h, U.sphere, gold, 0, 0.1, 0.14, 0.14, 0.14, 0.09);
        part(h, U.box, gold, 0, 0.1 + sh / 2 - 0.03, 0.1,
             0.36, 0.05, 0.04);
      } else if (id === "daga") {
        h.rotation.set(0.3, 0, 0.42);
        part(h, U.box, weaponMat, 0, 0.22, 0.02, 0.09, 0.36, 0.035);
        part(h, U.cone, weaponMat, 0, 0.46, 0.02, 0.09, 0.14, 0.04);
        part(h, U.box, gold, 0, 0.02, 0, 0.18, 0.04, 0.07);
        part(h, U.cyl, heldWood, 0, -0.08, 0, 0.055, 0.16, 0.055);
      } else if (id === "torcia") {
        h.rotation.z = 0.16;
        part(h, U.cyl, heldWood, 0, 0.18, 0, 0.07, 0.58, 0.07);
        part(h, U.cyl, dark, 0, 0.46, 0, 0.11, 0.12, 0.11);
        part(h, U.cone, M("#ff9a3c", { emissive: "#e86e28" }),
             -0.04, 0.68, 0, 0.21, 0.38, 0.21);
        part(h, U.sphere, M("#ffd97a", { emissive: "#e86e28" }),
             -0.04, 0.6, 0, 0.12, 0.17, 0.12);
      } else if (id === "libro") {
        h.rotation.set(-0.28, 0.38, 0);
        part(h, U.box, heldMain, 0, 0.1, 0.05, 0.32, 0.42, 0.09);
        part(h, U.box, bone, 0.015, 0.11, 0.1, 0.28, 0.38, 0.04);
        part(h, U.box, gold, 0.02, 0.11, 0.13, 0.11, 0.15, 0.03);
        part(h, U.box, dark, -0.15, 0.1, 0.08, 0.04, 0.42, 0.08);
      } else if (id === "orbe") {
        part(h, U.sphere, M(colors.arma || color,
             { emissive: colors.arma || color, rough: 0.25 }),
             0, 0.2, 0.05, 0.27, 0.27, 0.27);
        part(h, U.torus, gold, 0, 0.2, 0.05, 0.33, 0.33, 0.33,
             0.7, 0.4);
        part(h, U.cyl, gold, 0, 0.02, 0.05, 0.12, 0.08, 0.12);
      } else if (id === "pozione") {
        part(h, U.sphere, colors.arma ? weaponMat
             : M("#c92a3c", { emissive: "#7a1020" }),
             0, 0.14, 0.05, 0.23, 0.28, 0.23);
        part(h, U.cyl, bone, 0, 0.34, 0.05, 0.09, 0.16, 0.09);
        part(h, U.cyl, heldWood, 0, 0.44, 0.05, 0.11, 0.08, 0.11);
        part(h, U.sphere, M("#ffffff", { emissive: "#ffffff" }),
             -0.05, 0.2, 0.16, 0.06, 0.09, 0.04);
      } else if (id === "liuto") {
        h.rotation.z = -0.12;
        part(h, U.sphere, heldWood, 0, 0, 0.05, 0.4, 0.48, 0.19);
        part(h, U.cyl, heldWood, 0.3, 0.3, 0.05, 0.07, 0.58, 0.07,
             0, 0, -0.82);
        part(h, U.box, dark, 0.52, 0.5, 0.05, 0.12, 0.18, 0.08,
             0, 0, -0.82);
        part(h, U.sphere, dark, 0, 0.02, 0.16, 0.17, 0.17, 0.06);
        part(h, U.box, bone, 0.18, 0.18, 0.16, 0.04, 0.42, 0.03,
             0, 0, -0.82);
      } else if (id === "lanterna") {
        part(h, U.box, M("#ffd97a", { emissive: "#c98a2a" }),
             0, 0.08, 0.05, 0.21, 0.29, 0.21);
        part(h, U.box, weaponMat, -0.12, 0.08, 0.05, 0.04, 0.34, 0.24);
        part(h, U.box, weaponMat, 0.12, 0.08, 0.05, 0.04, 0.34, 0.24);
        part(h, U.cone, weaponMat, 0, 0.32, 0.05, 0.34, 0.19, 0.34);
        part(h, U.box, weaponMat, 0, -0.1, 0.05, 0.28, 0.05, 0.28);
        part(h, U.torus, weaponMat, 0, 0.48, 0.05, 0.17, 0.17, 0.17);
      }
    }
    if (kind === "eroe") {
      humanoid(skin, main, dark, 1);
      part(g, U.torus, gold, 0, 0.46, 0, 0.4, 0.4, 0.34, Math.PI / 2);
      part(g, U.cone, steel, 0, 1.06, 0, 0.34, 0.26, 0.34);
      part(g, U.box, main, 0, 0.58, -0.24, 0.42, 0.62, 0.05, 0.1);
      shield(-0.36, 0.55, 0.1, light);
      sword(0.46, 0.9, 0.06, -0.25);
    } else if (kind === "cavaliere") {
      humanoid(skin, armorMat, armorMat, 1.08);
      part(g, U.sphere, armorMat, 0, 0.96, 0, 0.34, 0.36, 0.34);
      part(g, U.box, main, 0, 1.18, -0.04, 0.08, 0.2, 0.42, -0.25);
      part(g, U.box, dark, 0, 0.9, 0.16, 0.2, 0.05, 0.05);
      part(g, U.box, main, 0, 0.56, -0.26, 0.46, 0.68, 0.05, 0.1);
      shield(-0.38, 0.56, 0.1, main);
      sword(0.48, 0.92, 0.06, -0.25, 0.62);
    } else if (kind === "arciere") {
      humanoid(skin, main, dark, 0.92);
      part(g, U.cone, dark, 0, 1.0, -0.04, 0.38, 0.4, 0.38, -0.3);
      part(g, U.cyl, wood, 0.14, 0.66, -0.24, 0.16, 0.44, 0.16,
           0.3, 0, 0.3); /* faretra */
      if (!suppressMain && !suppressOff)
        part(g, U.torus, heldWood, -0.42, 0.66, 0.14, 0.62, 0.86, 0.62,
             0, 0.5, 0); /* arco */
      part(g, U.box, light, 0, 0.58, -0.22, 0.38, 0.6, 0.05, 0.12);
    } else if (kind === "mago") {
      robe(main);
      part(g, U.cyl, dark, 0, 1.04, 0, 0.46, 0.05, 0.46);
      part(g, U.cone, dark, 0.03, 1.26, -0.04, 0.36, 0.5, 0.36, -0.22);
      if (!suppressMain) {
        part(g, U.cyl, heldWood, 0.36, 0.58, 0.1, 0.06, 1.16, 0.06, 0, 0, 0.06);
        part(g, U.sphere, M(colors.arma || color,
             { emissive: colors.arma || color }),
             0.33, 1.2, 0.1, 0.18, 0.18, 0.18);
      }
    } else if (kind === "chierico") {
      robe(light);
      part(g, U.torus, gold, 0, 1.02, 0, 0.3, 0.3, 0.3, Math.PI / 2.4);
      part(g, U.torus, gold, 0, 0.68, 0.22, 0.2, 0.2, 0.2);
      if (!suppressMain) {
        part(g, U.cyl, heldWood, 0.42, 0.72, 0.08, 0.07, 0.5, 0.07, 0, 0, -0.3);
        part(g, U.sphere, weaponMat, 0.5, 0.98, 0.08, 0.2, 0.2, 0.2);
      }
      shield(-0.36, 0.54, 0.1, steel);
    } else if (kind === "barbaro") {
      humanoid(skin, skin, dark, 1.22);
      part(g, U.cone, dark, 0, 0.4, 0, 0.56, 0.4, 0.5); /* gonnellino */
      part(g, U.cone, wood, 0, 0.78, 0.13, 0.24, 0.34, 0.2, Math.PI);
      part(g, U.cone, bone, -0.2, 1.06, 0, 0.1, 0.3, 0.1, 0, 0, 0.7);
      part(g, U.cone, bone, 0.2, 1.06, 0, 0.1, 0.3, 0.1, 0, 0, -0.7);
      axe(0.5, 0.78, 0.08, 1.15);
    } else if (kind === "ladro") {
      humanoid(skin, dark, dark, 0.9);
      part(g, U.sphere, dark, 0, 0.96, -0.03, 0.36, 0.38, 0.36);
      part(g, U.box, M("#2c2219"), 0, 0.9, 0.14, 0.24, 0.1, 0.06);
      part(g, U.box, dark, 0, 0.56, -0.22, 0.4, 0.64, 0.05, 0.14);
      sword(0.42, 0.62, 0.14, -0.9, 0.34); /* pugnale */
      if (!suppressOff)
        part(g, U.sphere, gold, -0.2, 0.44, 0.16, 0.14, 0.16, 0.14);
    } else if (kind === "npc") {
      robe(main);
      part(g, U.sphere, dark, 0, 1.0, -0.03, 0.32, 0.24, 0.32);
      if (!suppressOff)
        part(g, U.box, heldMain, -0.36, 0.5, 0.16, 0.26, 0.34, 0.09, 0, 0.3);
      if (!suppressMain)
        part(g, U.cyl, heldWood, 0.34, 0.5, 0.06, 0.06, 1.0, 0.06, 0, 0, 0.1);
    } else if (kind === "goblin") {
      var gskin = M("#6f9a3e");
      part(g, U.cyl, dark, -0.09, 0.16, 0, 0.14, 0.26, 0.14);
      part(g, U.cyl, dark, 0.09, 0.16, 0, 0.14, 0.26, 0.14);
      part(g, U.capsule, main, 0, 0.42, 0, 0.38, 0.4, 0.32);
      part(g, U.cyl, gskin, -0.26, 0.46, 0.04, 0.11, 0.36, 0.11, 0, 0, 0.6);
      part(g, U.cyl, gskin, 0.26, 0.46, 0.04, 0.11, 0.36, 0.11, 0, 0, -0.6);
      part(g, U.sphere, gskin, 0, 0.72, 0.02, 0.36, 0.34, 0.34);
      part(g, U.cone, gskin, -0.34, 0.78, 0, 0.12, 0.42, 0.12,
           0, 0, 1.35); /* orecchie lunghe */
      part(g, U.cone, gskin, 0.34, 0.78, 0, 0.12, 0.42, 0.12,
           0, 0, -1.35);
      part(g, U.cone, gskin, 0, 0.68, 0.22, 0.1, 0.24, 0.1,
           Math.PI / 2);
      [-1, 1].forEach(function (s) {
        part(g, U.sphere, M("#ffd94a", { emissive: "#c98a00" }),
             0.1 * s, 0.76, 0.17, 0.08, 0.08, 0.08);
      });
      sword(0.38, 0.42, 0.12, -0.8, 0.32);
    } else if (kind === "orco") {
      var oskin = M("#4d6b35");
      humanoid(oskin, dark, dark, 1.3);
      part(g, U.sphere, oskin, 0, 0.94, 0.03, 0.38, 0.36, 0.36);
      part(g, U.cone, bone, -0.11, 0.82, 0.18, 0.08, 0.22, 0.08, -0.2);
      part(g, U.cone, bone, 0.11, 0.82, 0.18, 0.08, 0.22, 0.08, -0.2);
      [-1, 1].forEach(function (s) {
        part(g, U.sphere, M("#ff5a3c", { emissive: "#b52a12" }),
             0.11 * s, 0.98, 0.19, 0.08, 0.08, 0.08);
        part(g, U.sphere, steel, 0.42 * s, 0.78, 0, 0.3, 0.24, 0.3);
      });
      part(g, U.torus, steel, 0, 0.46, 0, 0.52, 0.52, 0.44,
           Math.PI / 2);
      axe(0.56, 0.8, 0.08, 1.35);
    } else if (kind === "scheletro") {
      part(g, U.cyl, bone, -0.1, 0.22, 0, 0.09, 0.38, 0.09);
      part(g, U.cyl, bone, 0.1, 0.22, 0, 0.09, 0.38, 0.09);
      part(g, U.cyl, bone, 0, 0.6, 0, 0.09, 0.44, 0.09);
      [0.52, 0.64, 0.76].forEach(function (y, i) {
        part(g, U.torus, bone, 0, y, 0, 0.42 - i * 0.05,
             0.42 - i * 0.05, 0.34 - i * 0.04, Math.PI / 2);
      });
      part(g, U.cyl, bone, -0.3, 0.62, 0.04, 0.08, 0.42, 0.08, 0, 0, 0.55);
      part(g, U.cyl, bone, 0.3, 0.62, 0.04, 0.08, 0.42, 0.08, 0, 0, -0.55);
      part(g, U.sphere, bone, 0, 0.96, 0.02, 0.32, 0.36, 0.32);
      part(g, U.box, bone, 0, 0.8, 0.08, 0.2, 0.12, 0.18);
      [-1, 1].forEach(function (s) {
        part(g, U.sphere, M("#1a120a", { emissive: "#7a1a08" }),
             0.09 * s, 0.98, 0.17, 0.09, 0.11, 0.06);
      });
      part(g, U.box, main, 0, 0.6, -0.2, 0.4, 0.6, 0.05, 0.12);
      sword(0.44, 0.84, 0.08, -0.3, 0.5);
    } else if (kind === "slime") {
      var gel = M(color, { rough: 0.25, opacity: ghost ? op : 0.78 });
      part(g, U.sphere, gel, 0, 0.34, 0, 0.78, 0.66, 0.78);
      part(g, U.sphere, light, 0, 0.3, 0.05, 0.42, 0.36, 0.42);
      part(g, U.sphere, gel, 0.16, 0.68, -0.08, 0.3, 0.26, 0.3);
      [-1, 1].forEach(function (s) {
        part(g, U.sphere, M("#ffffff"), 0.15 * s, 0.42, 0.34,
             0.13, 0.16, 0.08);
        part(g, U.sphere, M("#1a120a"), 0.15 * s, 0.42, 0.4,
             0.06, 0.08, 0.04);
      });
      part(g, U.torus, dark, 0, 0.28, 0.36, 0.16, 0.12, 0.16, 0.4);
    } else if (kind === "drago") {
      part(g, U.capsule, main, 0, 0.52, -0.08, 0.62, 1.15, 0.62,
           Math.PI / 2, 0, 0);
      part(g, U.sphere, light, 0, 0.42, 0.02, 0.5, 0.44, 0.9);
      part(g, U.cyl, main, 0, 0.82, 0.42, 0.3, 0.62, 0.3, 0.7);
      part(g, U.box, main, 0, 1.06, 0.62, 0.34, 0.3, 0.5, 0.25);
      part(g, U.cone, dark, 0, 0.98, 0.95, 0.26, 0.42, 0.26,
           Math.PI / 2 + 0.2);
      part(g, U.cone, gold, -0.14, 1.28, 0.48, 0.1, 0.34, 0.1,
           -0.5, 0, 0.3);
      part(g, U.cone, gold, 0.14, 1.28, 0.48, 0.1, 0.34, 0.1,
           -0.5, 0, -0.3);
      [-1, 1].forEach(function (s) {
        part(g, U.sphere, M("#ffd94a", { emissive: "#c98a00" }),
             0.13 * s, 1.12, 0.78, 0.09, 0.09, 0.09);
        part(g, U.box, dark, 0.62 * s, 0.92, -0.28, 1.05, 0.04, 0.62,
             0, 0.5 * s, 0.38 * s);
        part(g, U.box, M(shade(color, 0.8),
             { opacity: ghost ? op : 0.92, double: true }),
             0.78 * s, 0.78, -0.52, 0.95, 0.03, 0.5,
             0, 0.75 * s, 0.18 * s);
        part(g, U.cyl, dark, 0.24 * s, 0.2, 0.28, 0.18, 0.4, 0.18);
        part(g, U.cyl, dark, 0.24 * s, 0.2, -0.42, 0.18, 0.4, 0.18);
      });
      part(g, U.cone, main, 0, 0.42, -0.85, 0.34, 0.95, 0.34,
           -Math.PI / 2 - 0.35);
      part(g, U.cone, gold, 0, 0.3, -1.28, 0.2, 0.4, 0.2,
           -Math.PI / 2 - 0.6);
      for (var i = 0; i < 4; i++)
        part(g, U.cone, gold, 0, 0.86 - i * 0.05, 0.18 - i * 0.3,
             0.12, 0.24, 0.12, -0.3);
    } else if (kind === "paladino") {
      humanoid(skin, steel, steel, 1.1);
      part(g, U.sphere, steel, 0, 0.96, 0, 0.34, 0.36, 0.34);
      part(g, U.box, light, 0, 1.2, 0, 0.07, 0.24, 0.4);
      part(g, U.box, main, 0, 0.6, -0.27, 0.48, 0.72, 0.05, 0.1);
      part(g, U.torus, gold, 0, 1.12, 0, 0.3, 0.3, 0.3, Math.PI / 2.4);
      shield(-0.38, 0.56, 0.1, light);
      sword(0.48, 0.95, 0.06, -0.2, 0.66);
    } else if (kind === "druido") {
      robe(main);
      part(g, U.cone, M("#3f6b2f"), 0, 1.08, -0.03, 0.4, 0.36, 0.4, -0.2);
      part(g, U.cone, wood, -0.16, 1.22, 0, 0.07, 0.3, 0.07, 0, 0, 0.5);
      part(g, U.cone, wood, 0.16, 1.22, 0, 0.07, 0.3, 0.07, 0, 0, -0.5);
      if (!suppressMain) {
        part(g, U.cyl, heldWood, 0.36, 0.58, 0.1, 0.06, 1.15, 0.06, 0, 0, 0.08);
        part(g, U.sphere, M(colors.arma || "#7bc950",
             { emissive: colors.arma || "#3f7a1e" }),
             0.32, 1.18, 0.1, 0.17, 0.17, 0.17);
      }
    } else if (kind === "bardo") {
      humanoid(skin, main, light, 0.95);
      part(g, U.cyl, light, 0, 1.06, 0, 0.44, 0.06, 0.44);
      part(g, U.cone, light, 0.1, 1.22, -0.06, 0.1, 0.42, 0.1, -0.4, 0, -0.4);
      if (!suppressMain && !suppressOff) {
        part(g, U.sphere, heldWood, -0.3, 0.55, 0.22, 0.34, 0.42, 0.16);
        part(g, U.cyl, heldWood, -0.08, 0.82, 0.22, 0.07, 0.5, 0.07, 0, 0, -0.8);
      }
      part(g, U.box, light, 0, 0.58, -0.24, 0.4, 0.6, 0.05, 0.12);
    } else if (kind === "monaco") {
      humanoid(skin, main, light, 0.98);
      part(g, U.torus, light, 0, 0.48, 0, 0.42, 0.42, 0.36, Math.PI / 2);
      part(g, U.sphere, skin, -0.42, 0.72, 0.18, 0.15, 0.15, 0.15);
      part(g, U.sphere, skin, 0.42, 0.6, 0.18, 0.15, 0.15, 0.15);
      if (!suppressMain)
        part(g, U.cyl, heldWood, 0.44, 0.62, 0.1, 0.055, 1.25, 0.055, 0, 0, 0.12);
    } else if (kind === "stregone") {
      robe(main);
      part(g, U.cone, dark, 0, 1.1, -0.05, 0.42, 0.44, 0.42, -0.3);
      [-1, 1].forEach(function (sd) {
        if (sd < 0 ? suppressOff : suppressMain) return;
        part(g, U.sphere, M(colors.arma || color,
             { emissive: colors.arma || color }),
             0.38 * sd, 0.78, 0.2, 0.16, 0.16, 0.16);
      });
      part(g, U.torus, gold, 0, 0.7, 0.2, 0.18, 0.18, 0.18);
    } else if (kind === "warlock") {
      robe(dark);
      part(g, U.sphere, dark, 0, 0.98, -0.04, 0.38, 0.4, 0.38);
      part(g, U.cone, main, -0.18, 1.2, 0, 0.1, 0.34, 0.1, 0, 0, 0.45);
      part(g, U.cone, main, 0.18, 1.2, 0, 0.1, 0.34, 0.1, 0, 0, -0.45);
      if (!suppressOff)
        part(g, U.box, heldMain, -0.36, 0.52, 0.18, 0.26, 0.36, 0.1, 0, 0.3);
      if (!suppressMain)
        part(g, U.sphere, M(colors.arma || "#9a4ae8",
             { emissive: colors.arma || "#6a1ec9" }),
             0.4, 0.82, 0.18, 0.17, 0.17, 0.17);
    } else if (kind === "ranger") {
      humanoid(skin, main, dark, 0.96);
      part(g, U.cone, dark, 0, 1.0, -0.04, 0.4, 0.42, 0.4, -0.3);
      if (!suppressMain && !suppressOff)
        part(g, U.torus, heldWood, -0.42, 0.66, 0.14, 0.62, 0.86, 0.62, 0, 0.5, 0);
      part(g, U.cyl, wood, 0.16, 0.68, -0.24, 0.16, 0.46, 0.16, 0.3, 0, 0.3);
      sword(0.44, 0.62, 0.14, -0.8, 0.4);
    } else if (kind === "nano") {
      humanoid(skin, main, dark, 1.18);
      g.children.forEach(function (c) { c.position.y *= 0.82; });
      part(g, U.cone, light, 0, 0.52, 0.14, 0.34, 0.55, 0.26, Math.PI);
      part(g, U.cyl, steel, 0, 0.86, 0, 0.4, 0.16, 0.4);
      axe(0.5, 0.66, 0.08, 1.1);
      shield(-0.38, 0.46, 0.1, dark);
    } else if (kind === "elfo") {
      humanoid(skin, main, light, 0.88);
      part(g, U.cone, skin, -0.24, 0.98, 0, 0.08, 0.3, 0.08, 0, 0, 0.9);
      part(g, U.cone, skin, 0.24, 0.98, 0, 0.08, 0.3, 0.08, 0, 0, -0.9);
      part(g, U.box, light, 0, 0.72, -0.18, 0.34, 0.62, 0.06, 0.08);
      if (!suppressMain && !suppressOff)
        part(g, U.torus, heldWood, -0.4, 0.66, 0.14, 0.56, 0.8, 0.56, 0, 0.5, 0);
      part(g, U.torus, gold, 0, 1.04, 0, 0.28, 0.28, 0.28, Math.PI / 2.3);
    } else if (kind === "halfling") {
      humanoid(skin, main, light, 0.8);
      g.children.forEach(function (c) { c.position.y *= 0.72; });
      part(g, U.sphere, dark, 0, 0.72, -0.02, 0.34, 0.26, 0.34);
      sword(0.36, 0.48, 0.12, -0.8, 0.3);
      if (!suppressOff)
        part(g, U.sphere, gold, -0.24, 0.34, 0.14, 0.13, 0.15, 0.13);
    } else if (kind === "tiefling") {
      var tskin = M("#b0523c");
      humanoid(tskin, dark, dark, 0.98);
      part(g, U.cone, bone, -0.17, 1.14, 0, 0.1, 0.36, 0.1, 0, 0, 0.5);
      part(g, U.cone, bone, 0.17, 1.14, 0, 0.1, 0.36, 0.1, 0, 0, -0.5);
      part(g, U.cyl, tskin, 0.1, 0.3, -0.42, 0.09, 0.75, 0.09, 1.1, 0, 0.2);
      part(g, U.cone, tskin, 0.18, 0.16, -0.72, 0.14, 0.3, 0.14, -1.2);
      sword(0.44, 0.84, 0.08, -0.3, 0.48);
    } else if (kind === "mezzorco") {
      var mskin = M("#5d7d42");
      humanoid(mskin, main, dark, 1.18);
      part(g, U.cone, bone, -0.1, 0.84, 0.17, 0.07, 0.18, 0.07, -0.2);
      part(g, U.cone, bone, 0.1, 0.84, 0.17, 0.07, 0.18, 0.07, -0.2);
      axe(0.52, 0.76, 0.08, 1.2);
    } else if (kind === "mercante") {
      robe(main);
      part(g, U.cyl, light, 0, 1.05, 0, 0.46, 0.07, 0.46);
      if (!suppressOff)
        part(g, U.sphere, gold, -0.3, 0.5, 0.2, 0.18, 0.2, 0.18);
      if (!suppressMain)
        part(g, U.box, heldWood, 0.34, 0.48, 0.14, 0.3, 0.24, 0.24);
      part(g, U.torus, gold, 0, 0.74, 0.2, 0.16, 0.16, 0.16);
    } else if (kind === "guardia") {
      humanoid(skin, steel, main, 1.05);
      part(g, U.cyl, steel, 0, 1.0, 0, 0.38, 0.24, 0.38);
      part(g, U.box, main, 0, 1.16, 0, 0.08, 0.14, 0.4);
      if (!suppressMain) {
        part(g, U.cyl, heldWood, 0.44, 0.66, 0.08, 0.055, 1.45, 0.055);
        part(g, U.cone, weaponMat, 0.44, 1.48, 0.08, 0.12, 0.3, 0.12);
      }
      shield(-0.38, 0.54, 0.1, main);
    } else if (kind === "zombie") {
      var zskin = M("#7d9a6b");
      humanoid(zskin, dark, dark, 1.02);
      part(g, U.cyl, zskin, -0.34, 0.72, 0.3, 0.13, 0.5, 0.13, 1.25, 0, 0.3);
      part(g, U.cyl, zskin, 0.34, 0.66, 0.3, 0.13, 0.5, 0.13, 1.25, 0, -0.3);
      [-1, 1].forEach(function (sd) {
        part(g, U.sphere, M("#e8e0cc", { emissive: "#8a7a3a" }),
             0.1 * sd, 0.96, 0.16, 0.08, 0.08, 0.08);
      });
    } else if (kind === "vampiro") {
      humanoid(M("#e8dcc8"), dark, dark, 0.98);
      part(g, U.box, M("#5d1020"), 0, 0.62, -0.26, 0.52, 0.78, 0.05, 0.12);
      part(g, U.cone, bone, -0.07, 0.84, 0.17, 0.05, 0.16, 0.05, Math.PI);
      part(g, U.cone, bone, 0.07, 0.84, 0.17, 0.05, 0.16, 0.05, Math.PI);
      [-1, 1].forEach(function (sd) {
        part(g, U.sphere, M("#ff2a2a", { emissive: "#b50000" }),
             0.1 * sd, 0.97, 0.16, 0.07, 0.07, 0.07);
      });
    } else if (kind === "lich") {
      robe(dark);
      part(g, U.sphere, bone, 0, 0.97, 0.02, 0.32, 0.36, 0.32);
      part(g, U.cyl, gold, 0, 1.16, 0, 0.36, 0.14, 0.36);
      [-0.14, 0, 0.14].forEach(function (px) {
        part(g, U.cone, gold, px, 1.32, 0, 0.09, 0.22, 0.09);
      });
      [-1, 1].forEach(function (sd) {
        part(g, U.sphere, M("#7ae8ff", { emissive: "#1e9ac9" }),
             0.1 * sd, 0.99, 0.16, 0.08, 0.08, 0.08);
      });
      if (!suppressMain) {
        part(g, U.cyl, heldWood, 0.38, 0.6, 0.1, 0.06, 1.2, 0.06, 0, 0, 0.07);
        part(g, U.sphere, M(colors.arma || "#7ae8ff",
             { emissive: colors.arma || "#1e9ac9" }),
             0.34, 1.24, 0.1, 0.17, 0.17, 0.17);
      }
    } else if (kind === "lupo" || kind === "orso" ||
               kind === "cavallo") {
      var big = kind === "orso" ? 1.25 : kind === "cavallo" ? 1.15 : 0.9;
      part(g, U.capsule, main, 0, 0.5 * big, -0.05, 0.52 * big,
           1.05 * big, 0.52 * big, Math.PI / 2, 0, 0);
      part(g, U.sphere, main, 0, 0.72 * big, 0.48 * big, 0.4 * big,
           0.38 * big, 0.42 * big);
      part(g, U.cone, dark, 0, 0.62 * big, 0.78 * big, 0.24 * big,
           0.42 * big, 0.24 * big, Math.PI / 2);
      [-1, 1].forEach(function (sd) {
        part(g, U.cone, main, 0.14 * big * sd, 0.95 * big, 0.42 * big,
             0.12 * big, 0.26 * big, 0.12 * big, 0, 0, 0.25 * sd);
        part(g, U.sphere, M("#1a120a"), 0.13 * big * sd,
             0.78 * big, 0.66 * big, 0.07, 0.07, 0.07);
        part(g, U.cyl, dark, 0.2 * big * sd, 0.22 * big, 0.34 * big,
             0.16 * big, 0.44 * big, 0.16 * big);
        part(g, U.cyl, dark, 0.2 * big * sd, 0.22 * big, -0.42 * big,
             0.16 * big, 0.44 * big, 0.16 * big);
      });
      part(g, U.cyl, dark, 0, 0.55 * big, -0.68 * big, 0.11 * big,
           0.62 * big, 0.11 * big, 0.9);
      if (kind === "cavallo") {
        part(g, U.box, light, 0, 0.82, -0.05, 0.56, 0.12, 0.6);
        part(g, U.box, dark, 0, 0.92, 0.3, 0.1, 0.5, 0.34, 0.5);
      }
    } else if (kind === "ragno") {
      part(g, U.sphere, main, 0, 0.42, -0.18, 0.66, 0.56, 0.72);
      part(g, U.sphere, dark, 0, 0.4, 0.34, 0.4, 0.36, 0.4);
      [-1, 1].forEach(function (sd) {
        for (var li = 0; li < 4; li++)
          part(g, U.cyl, dark, 0.52 * sd, 0.34, 0.34 - li * 0.24,
               0.07, 0.85, 0.07, 0, 0, 1.05 * sd);
        part(g, U.sphere, M("#ff5a3c", { emissive: "#b52a12" }),
             0.1 * sd, 0.48, 0.54, 0.07, 0.07, 0.07);
      });
    } else if (kind === "serpente") {
      part(g, U.torus, main, 0, 0.16, -0.1, 0.66, 0.66, 0.66, Math.PI / 2);
      part(g, U.torus, light, 0, 0.3, -0.08, 0.48, 0.48, 0.48, Math.PI / 2);
      part(g, U.cyl, main, 0, 0.62, 0.12, 0.2, 0.72, 0.2, 0.25);
      part(g, U.sphere, main, 0, 1.0, 0.24, 0.34, 0.28, 0.42);
      part(g, U.box, M("#c92a3c"), 0, 0.96, 0.52, 0.05, 0.03, 0.24);
      [-1, 1].forEach(function (sd) {
        part(g, U.sphere, M("#ffd94a", { emissive: "#c98a00" }),
             0.12 * sd, 1.06, 0.4, 0.07, 0.07, 0.07);
      });
    } else if (kind === "gufo") {
      part(g, U.capsule, main, 0, 0.52, 0, 0.5, 0.62, 0.44);
      part(g, U.sphere, light, 0, 0.5, 0.16, 0.38, 0.44, 0.24);
      part(g, U.sphere, main, 0, 0.92, 0.02, 0.44, 0.38, 0.4);
      [-1, 1].forEach(function (sd) {
        part(g, U.sphere, M("#ffffff"), 0.13 * sd, 0.96, 0.2,
             0.15, 0.15, 0.08);
        part(g, U.sphere, M("#1a120a"), 0.13 * sd, 0.96, 0.27,
             0.07, 0.07, 0.05);
        part(g, U.box, dark, 0.34 * sd, 0.58, -0.06, 0.08, 0.52, 0.4,
             0, 0, 0.35 * sd);
        part(g, U.cone, main, 0.16 * sd, 1.16, 0, 0.1, 0.24, 0.1,
             0, 0, 0.3 * sd);
      });
      part(g, U.cone, gold, 0, 0.86, 0.26, 0.12, 0.18, 0.12, Math.PI / 2);
    } else if (kind === "elementale") {
      part(g, U.cone, M(color, { emissive: color, opacity: ghost ? op : 0.9 }),
           0, 0.55, 0, 0.72, 1.1, 0.72);
      part(g, U.sphere, M(color, { emissive: color }), 0, 1.05, 0.05,
           0.36, 0.36, 0.36);
      [-1, 1].forEach(function (sd) {
        part(g, U.cyl, M(color, { emissive: color }), 0.42 * sd, 0.66,
             0.06, 0.15, 0.55, 0.15, 0, 0, 0.7 * sd);
        part(g, U.sphere, M("#ffffff", { emissive: "#ffffff" }),
             0.11 * sd, 1.1, 0.2, 0.08, 0.08, 0.08);
      });
    } else if (kind === "golem") {
      var stone = M("#8a7d68", { rough: 0.95, flat: true });
      humanoid(stone, stone, stone, 1.35);
      part(g, U.box, stone, 0, 0.98, 0.02, 0.36, 0.34, 0.36);
      part(g, U.box, light, 0, 0.62, 0.24, 0.2, 0.26, 0.06);
      [-1, 1].forEach(function (sd) {
        part(g, U.sphere, M(color, { emissive: color }),
             0.11 * sd, 1.0, 0.21, 0.08, 0.08, 0.08);
        part(g, U.sphere, stone, 0.52 * sd, 0.42, 0.08, 0.3, 0.34, 0.3);
      });
    } else if (kind === "demone") {
      var dskin = M("#8a2a3c");
      humanoid(dskin, dark, dark, 1.15);
      part(g, U.cone, bone, -0.2, 1.18, 0, 0.13, 0.44, 0.13, 0, 0, 0.55);
      part(g, U.cone, bone, 0.2, 1.18, 0, 0.13, 0.44, 0.13, 0, 0, -0.55);
      [-1, 1].forEach(function (sd) {
        part(g, U.box, dark, 0.58 * sd, 0.86, -0.3, 0.85, 0.04, 0.5,
             0, 0.5 * sd, 0.4 * sd);
        part(g, U.sphere, M("#ffd94a", { emissive: "#c98a00" }),
             0.11 * sd, 0.98, 0.18, 0.08, 0.08, 0.08);
      });
      part(g, U.cyl, dskin, 0.08, 0.3, -0.42, 0.09, 0.8, 0.09, 1.1, 0, 0.2);
    } else if (kind === "angelo") {
      robe(M("#f2ead8"));
      part(g, U.torus, gold, 0, 1.2, 0, 0.3, 0.3, 0.3, Math.PI / 2.4);
      [-1, 1].forEach(function (sd) {
        part(g, U.box, M("#ffffff"), 0.52 * sd, 0.92, -0.28, 0.8, 0.04,
             0.44, 0, 0.45 * sd, 0.5 * sd);
        part(g, U.box, light, 0.62 * sd, 0.72, -0.42, 0.65, 0.04, 0.36,
             0, 0.65 * sd, 0.25 * sd);
      });
      sword(0.44, 0.92, 0.1, -0.25, 0.6);
    } else if (kind === "occhio") {
      part(g, U.sphere, main, 0, 0.78, 0, 0.72, 0.68, 0.68);
      part(g, U.sphere, M("#ffffff"), 0, 0.8, 0.3, 0.4, 0.4, 0.24);
      part(g, U.sphere, M("#3a6ac9", { emissive: "#1e3a8a" }),
           0, 0.8, 0.44, 0.2, 0.2, 0.12);
      part(g, U.sphere, M("#1a120a"), 0, 0.8, 0.52, 0.1, 0.12, 0.06);
      for (var ei = 0; ei < 6; ei++) {
        var ea = ei / 6 * Math.PI * 2;
        part(g, U.cyl, main, Math.cos(ea) * 0.34, 1.12,
             Math.sin(ea) * 0.2 - 0.05, 0.07, 0.42, 0.07,
             Math.sin(ea) * 0.5, 0, -Math.cos(ea) * 0.5);
        part(g, U.sphere, M("#ffffff"), Math.cos(ea) * 0.48, 1.32,
             Math.sin(ea) * 0.3 - 0.05, 0.13, 0.13, 0.13);
      }
      part(g, U.cone, bone, -0.1, 0.52, 0.3, 0.07, 0.2, 0.07, Math.PI);
      part(g, U.cone, bone, 0.1, 0.52, 0.3, 0.07, 0.2, 0.07, Math.PI);

    } else if (extraModel(kind)) {
      /* modello della libreria espansa */
    } else { /* mostro */
      part(g, U.sphere, main, 0, 0.52, 0, 0.66, 0.72, 0.56);
      part(g, U.sphere, light, 0, 0.44, 0.18, 0.44, 0.5, 0.3);
      part(g, U.sphere, dark, 0, 0.94, 0.06, 0.42, 0.38, 0.4);
      part(g, U.cone, gold, -0.2, 1.14, 0, 0.13, 0.36, 0.13, 0, 0, 0.45);
      part(g, U.cone, gold, 0.2, 1.14, 0, 0.13, 0.36, 0.13, 0, 0, -0.45);
      [-1, 1].forEach(function (s) {
        part(g, U.sphere, M("#ff5a3c", { emissive: "#b52a12" }),
             0.11 * s, 0.98, 0.24, 0.09, 0.09, 0.09);
        part(g, U.cyl, main, 0.42 * s, 0.58, 0.05, 0.18, 0.55, 0.18,
             0, 0, 0.65 * s);
        part(g, U.cone, steel, 0.6 * s, 0.34, 0.12, 0.12, 0.3, 0.12,
             0.4, 0, 0.3 * s);
        part(g, U.cyl, dark, 0.16 * s, 0.16, 0, 0.2, 0.32, 0.2);
      });
      part(g, U.cone, steel, -0.07, 0.82, 0.26, 0.07, 0.16, 0.07,
           Math.PI);
      part(g, U.cone, steel, 0.07, 0.82, 0.26, 0.07, 0.16, 0.07,
           Math.PI);
    }

    if (look.color2 && !colors.vesti) {
      part(g, U.box, light, 0, 0.6, -0.3, 0.46, 0.72, 0.05, 0.12);
      part(g, U.torus, light, 0, 0.47, 0, 0.44, 0.44, 0.38, Math.PI / 2);
    }
    /* Oggetti scelti dal DM: prima mancava proprio questa chiamata,
       quindi il menu salvava ma in scena/anteprima non appariva nulla
       (e l'oggetto del modello veniva solo nascosto). */
    if (suppressMain && look.weapon !== "nessuna")
      handWeapon(look.weapon);
    if (suppressOff && look.offhand !== "nessuna")
      offHand(look.offhand);
    if (ghost) g.traverse(function (o) { o.castShadow = false; });
    return g;
  }
  /* Altezza etichetta per modello. */
  function modelLabelY(kind) {
    if (["drago","idra","gigante","ciclope"].indexOf(kind) >= 0)
      return 2.0;
    if (["ogre","troll","minotauro","centauro","grifone","viverna",
         "golem","demone"].indexOf(kind) >= 0) return 1.72;
    if (["orco","barbaro","bugbear","cavallo","orso","cervo",
         "unicorno"].indexOf(kind) >= 0) return 1.5;
    if (["slime","rana","gatto","coniglio","volpe","corvo","cane",
         "tartaruga","granchio"].indexOf(kind) >= 0) return 0.92;
    if (["goblin","coboldo","halfling","gnomo","nano","fungo",
         "serpente","ragno","scorpione"].indexOf(kind) >= 0) return 1.12;
    return 1.36;
  }

  /* ================= oggetti di costruzione (procedurali) =================
     Unità ~1 quadretto di ingombro; il chiamante scala con size/cella,
     ruota con rot e alza con lvl. userData.flames per l'animazione. */
  function buildProp(kind, color, matName, opts) {
    opts = opts || {};
    var T = G.THREE, U = unitGeos();
    var g = new T.Group();
    var op = opts.ghost ? 0.55 : 1;
    var col = cleanColor(color, "#8a7150");
    var main = matFinish(col, matName, op, kind === "tetto");
    var dark = matFinish(shade(col, 0.62), matName, op);
    var light = matFinish(shade(col, 1.28), matName, op);
    function M(c, o) { o = o || {}; if (o.opacity == null) o.opacity = op;
                       return mat(c, o); }
    var wood = M("#6e4a22", { rough: 0.85 }),
        stone = M("#8a7150", { rough: 0.95, flat: true }),
        steel = M("#c8ccd4", { rough: 0.35, metal: 0.75 }),
        gold = M("#c9a227", { rough: 0.4, metal: 0.6 }),
        bone = M("#e8e0cc", { rough: 0.9 });
    var flames = [];
    function flame(x, y, z, s) {
      var f = part(g, U.cone,
        M("#ff9a3c", { emissive: "#e86e28" }), x, y, z, s, s * 1.7, s);
      f.castShadow = false;
      flames.push(f);
      return f;
    }
    if (kind === "porta") {
      part(g, U.box, wood, -0.52, 0.52, 0, 0.16, 1.04, 0.26);
      part(g, U.box, wood, 0.52, 0.52, 0, 0.16, 1.04, 0.26);
      part(g, U.box, wood, 0, 1.06, 0, 1.2, 0.12, 0.26);
      if (opts.open) {
        part(g, U.box, main, -0.48, 0.49, -0.46, 0.08, 0.98, 0.92);
        part(g, U.sphere, gold, -0.48, 0.49, -0.84, 0.11, 0.11, 0.11);
      } else {
        part(g, U.box, main, 0, 0.49, 0, 0.94, 0.98, 0.09);
        [-0.3, 0, 0.3].forEach(function (px) {
          part(g, U.box, dark, px, 0.49, 0.055, 0.05, 0.92, 0.02);
        });
        part(g, U.box, steel, 0, 0.78, 0.06, 0.9, 0.09, 0.03);
        part(g, U.sphere, gold, 0.34, 0.49, 0.1, 0.11, 0.11, 0.11);
      }
    } else if (kind === "muro") {
      part(g, U.box, main, 0, 0.56, 0, 1.04, 1.12, 0.24);
      part(g, U.box, light, 0, 1.16, 0, 1.1, 0.09, 0.34);
      [0.34, 0.72].forEach(function (y) {
        part(g, U.box, dark, 0, y, 0.125, 1.0, 0.035, 0.01);
        part(g, U.box, dark, 0, y, -0.125, 1.0, 0.035, 0.01);
      });
      part(g, U.box, dark, 0, 0.53, 0.125, 0.035, 0.36, 0.01);
    } else if (kind === "tetto") {
      part(g, U.prism, main, 0, 0, 0, 1.18, 0.78, 1.18);
      part(g, U.cyl, dark, 0, 0.8, 0, 0.14, 1.24, 0.14,
           Math.PI / 2, 0, 0); /* colmo */
      part(g, U.box, wood, 0, 0.03, 0, 1.22, 0.07, 1.22);
    } else if (kind === "colonna") {
      part(g, U.box, dark, 0, 0.08, 0, 0.62, 0.16, 0.62);
      part(g, U.cyl, main, 0, 0.78, 0, 0.44, 1.24, 0.44);
      part(g, U.torus, light, 0, 0.3, 0, 0.48, 0.48, 0.48,
           Math.PI / 2);
      part(g, U.box, dark, 0, 1.46, 0, 0.66, 0.16, 0.66);
    } else if (kind === "albero") {
      part(g, U.cyl, wood, 0, 0.42, 0, 0.2, 0.84, 0.2);
      part(g, U.cone, main, 0, 1.12, 0, 0.95, 1.1, 0.95);
      part(g, U.cone, light, 0, 1.52, 0, 0.68, 0.9, 0.68);
      part(g, U.sphere, dark, 0.3, 0.92, 0.18, 0.44, 0.4, 0.44);
    } else if (kind === "roccia") {
      part(g, U.rock, main, 0, 0.34, 0, 1.0, 0.78, 0.88, 0.2, 0.6, 0.1);
      part(g, U.rock, light, 0.34, 0.18, 0.26, 0.5, 0.4, 0.46,
           0.5, 1.2, 0);
      part(g, U.rock, dark, -0.36, 0.14, -0.2, 0.42, 0.32, 0.4,
           0, 0.4, 0.4);
    } else if (kind === "baule") {
      part(g, U.box, main, 0, 0.26, 0, 0.92, 0.52, 0.64);
      part(g, U.box, light, 0, 0.6, 0, 0.96, 0.2, 0.68);
      part(g, U.box, dark, 0, 0.74, 0, 0.8, 0.1, 0.56);
      [-0.3, 0.3].forEach(function (px) {
        part(g, U.box, steel, px, 0.42, 0, 0.09, 0.86, 0.7);
      });
      part(g, U.box, gold, 0, 0.5, 0.36, 0.16, 0.22, 0.06);
    } else if (kind === "cassa") {
      part(g, U.box, main, 0, 0.36, 0, 0.84, 0.72, 0.84);
      part(g, U.box, dark, 0, 0.36, 0, 0.2, 0.76, 0.88);
      part(g, U.box, dark, 0, 0.74, 0, 0.88, 0.07, 0.88);
    } else if (kind === "tavolo") {
      part(g, U.box, main, 0, 0.44, 0, 1.5, 0.1, 0.95);
      part(g, U.box, light, 0, 0.51, 0, 1.36, 0.04, 0.82);
      [[-0.62, -0.36], [0.62, -0.36], [-0.62, 0.36],
       [0.62, 0.36]].forEach(function (p) {
        part(g, U.cyl, dark, p[0], 0.2, p[1], 0.1, 0.4, 0.1);
      });
    } else if (kind === "sedia") {
      part(g, U.box, main, 0, 0.34, 0, 0.52, 0.08, 0.5);
      part(g, U.box, main, 0, 0.66, -0.24, 0.52, 0.62, 0.08);
      part(g, U.box, light, 0, 0.78, -0.23, 0.4, 0.16, 0.09);
      [[-0.2, -0.18], [0.2, -0.18], [-0.2, 0.18],
       [0.2, 0.18]].forEach(function (p) {
        part(g, U.cyl, dark, p[0], 0.16, p[1], 0.08, 0.32, 0.08);
      });
    } else if (kind === "barile") {
      part(g, U.cyl, main, 0, 0.4, 0, 0.72, 0.8, 0.72);
      part(g, U.sphere, main, 0, 0.4, 0, 0.78, 0.72, 0.78);
      [0.16, 0.64].forEach(function (y) {
        part(g, U.torus, steel, 0, y, 0, 0.74, 0.74, 0.74,
             Math.PI / 2);
      });
      part(g, U.cyl, light, 0, 0.81, 0, 0.62, 0.04, 0.62);
    } else if (kind === "torcia") {
      part(g, U.cyl, wood, 0, 0.42, 0, 0.1, 0.84, 0.1, 0, 0, 0.12);
      part(g, U.cone, steel, 0.05, 0.88, 0, 0.3, 0.26, 0.3, Math.PI);
      flame(0.05, 1.12, 0, 0.3);
      part(g, U.sphere, M("#ffd97a", { emissive: "#e86e28",
             opacity: opts.ghost ? op : 0.85 }),
           0.05, 1.08, 0, 0.16, 0.22, 0.16);
    } else if (kind === "altare") {
      part(g, U.box, main, 0, 0.3, 0, 1.35, 0.6, 0.8);
      part(g, U.box, light, 0, 0.64, 0, 1.48, 0.1, 0.92);
      part(g, U.box, dark, 0, 0.12, 0, 1.44, 0.14, 0.88);
      [-0.45, 0.45].forEach(function (px) {
        part(g, U.cyl, M("#f6e8cb"), px, 0.8, 0, 0.09, 0.24, 0.09);
        flame(px, 1.0, 0, 0.13);
      });
      part(g, U.torus, gold, 0, 0.86, 0, 0.3, 0.3, 0.3, 0.5);
    } else if (kind === "scala") {
      for (var i = 0; i < 5; i++)
        part(g, U.box, i % 2 ? light : main,
             0, 0.09 + i * 0.16, -0.55 + i * 0.27,
             0.9, 0.18 + i * 0.16, 0.3);
      part(g, U.box, wood, -0.5, 0.5, 0, 0.07, 0.08, 1.5, -0.55);
      part(g, U.box, wood, 0.5, 0.5, 0, 0.07, 0.08, 1.5, -0.55);
    } else if (kind === "trappola") {
      var plate = part(g, U.box,
        M("#a03a2a", { emissive: "#5a1408" }),
        0, 0.04, 0, 0.84, 0.06, 0.84, 0, Math.PI / 4);
      plate.castShadow = false;
      [[-0.24, -0.24], [0.24, -0.24], [-0.24, 0.24], [0.24, 0.24],
       [0, 0]].forEach(function (p) {
        part(g, U.cone, steel, p[0], 0.18, p[1], 0.13, 0.3, 0.13);
      });

    } else if (kind === "letto") {
      part(g, U.box, wood, 0, 0.22, 0, 0.9, 0.22, 1.5);
      part(g, U.box, main, 0, 0.38, 0.12, 0.82, 0.14, 1.1);
      part(g, U.box, M("#f6e8cb"), 0, 0.42, -0.52, 0.6, 0.14, 0.36);
      part(g, U.box, wood, 0, 0.55, -0.74, 0.9, 0.75, 0.09);
    } else if (kind === "libreria") {
      part(g, U.box, main, 0, 0.75, 0, 1.15, 1.5, 0.34);
      [0.38, 0.78, 1.18].forEach(function (yy) {
        part(g, U.box, dark, 0, yy, 0.18, 1.02, 0.06, 0.04);
        [-0.36, -0.12, 0.14, 0.38].forEach(function (xx, bi) {
          part(g, U.box, M(["#8a2a2a", "#2a5d8a", "#3f6b2f", "#c9a227"][bi]),
               xx, yy + 0.17, 0.18, 0.16, 0.3, 0.06);
        });
      });
    } else if (kind === "pozzo") {
      part(g, U.cyl, main, 0, 0.34, 0, 0.95, 0.68, 0.95);
      part(g, U.cyl, M("#14202c"), 0, 0.66, 0, 0.72, 0.06, 0.72);
      part(g, U.box, wood, -0.48, 0.85, 0, 0.1, 1.05, 0.1);
      part(g, U.box, wood, 0.48, 0.85, 0, 0.1, 1.05, 0.1);
      part(g, U.prism, dark, 0, 1.32, 0, 1.3, 0.42, 1.05);
    } else if (kind === "tenda") {
      part(g, U.prism, main, 0, 0.02, 0, 1.35, 0.95, 1.5);
      part(g, U.box, dark, 0, 0.34, 0.76, 0.44, 0.66, 0.04);
    } else if (kind === "fuoco") {
      for (var fi = 0; fi < 7; fi++) {
        var fa = fi / 7 * Math.PI * 2;
        part(g, U.rock, stone, Math.cos(fa) * 0.42, 0.12,
             Math.sin(fa) * 0.42, 0.26, 0.22, 0.26, 0, fa, 0);
      }
      part(g, U.cyl, wood, 0, 0.14, 0, 0.11, 0.72, 0.11, Math.PI / 2, 0, 0.5);
      part(g, U.cyl, wood, 0, 0.14, 0, 0.11, 0.72, 0.11, Math.PI / 2, 0, -0.6);
      flame(0, 0.48, 0, 0.42); flame(0.14, 0.36, 0.1, 0.26);
    } else if (kind === "statua") {
      part(g, U.box, dark, 0, 0.18, 0, 0.72, 0.36, 0.72);
      part(g, U.capsule, main, 0, 0.82, 0, 0.44, 0.62, 0.38);
      part(g, U.sphere, main, 0, 1.32, 0, 0.32, 0.34, 0.32);
      part(g, U.cyl, main, 0.4, 1.0, 0.1, 0.12, 0.62, 0.12, 0, 0, -0.7);
    } else if (kind === "fontana") {
      part(g, U.cyl, dark, 0, 0.28, 0, 1.15, 0.5, 1.15);
      part(g, U.cyl, M("#3a7ab5", { rough: 0.2 }), 0, 0.52, 0, 0.98, 0.07, 0.98);
      part(g, U.cyl, main, 0, 0.78, 0, 0.24, 0.62, 0.24);
      part(g, U.sphere, M("#7ac9e8", { rough: 0.2 }), 0, 1.2, 0, 0.26, 0.34, 0.26);
    } else if (kind === "carro") {
      part(g, U.box, main, 0, 0.62, 0, 0.95, 0.42, 1.45);
      part(g, U.box, M("#e8dcc0"), 0, 1.02, -0.1, 0.88, 0.5, 1.05);
      [-1, 1].forEach(function (sd) {
        part(g, U.cyl, wood, 0.52 * sd, 0.36, 0.42, 0.1, 0.72, 0.72,
             0, 0, Math.PI / 2);
        part(g, U.cyl, wood, 0.52 * sd, 0.36, -0.48, 0.1, 0.72, 0.72,
             0, 0, Math.PI / 2);
        part(g, U.cyl, wood, 0.3 * sd, 0.5, 1.05, 0.07, 0.85, 0.07,
             Math.PI / 2.4);
      });
    } else if (kind === "gabbia") {
      part(g, U.box, dark, 0, 0.05, 0, 0.95, 0.09, 0.95);
      part(g, U.box, dark, 0, 1.12, 0, 0.95, 0.09, 0.95);
      [-0.44, -0.15, 0.15, 0.44].forEach(function (xx) {
        part(g, U.cyl, main, xx, 0.58, 0.44, 0.045, 1.05, 0.045);
        part(g, U.cyl, main, xx, 0.58, -0.44, 0.045, 1.05, 0.045);
        part(g, U.cyl, main, 0.44, 0.58, xx, 0.045, 1.05, 0.045);
        part(g, U.cyl, main, -0.44, 0.58, xx, 0.045, 1.05, 0.045);
      });
    } else if (kind === "ponte") {
      part(g, U.box, main, 0, 0.34, 0, 1.0, 0.14, 2.1);
      [-1, 1].forEach(function (sd) {
        part(g, U.box, wood, 0.46 * sd, 0.72, 0, 0.08, 0.1, 2.1);
        [-0.9, 0, 0.9].forEach(function (zz) {
          part(g, U.box, wood, 0.46 * sd, 0.52, zz, 0.09, 0.5, 0.09);
        });
      });
    } else if (kind === "finestra") {
      part(g, U.box, wood, -0.46, 0.62, 0, 0.14, 1.24, 0.22);
      part(g, U.box, wood, 0.46, 0.62, 0, 0.14, 1.24, 0.22);
      part(g, U.box, wood, 0, 1.22, 0, 1.06, 0.14, 0.22);
      part(g, U.box, wood, 0, 0.06, 0, 1.06, 0.12, 0.3);
      part(g, U.box, M(col, { opacity: opts.ghost ? op : 0.55,
           emissive: "#2a4a5a" }), 0, 0.64, 0, 0.8, 1.06, 0.04);
      part(g, U.box, wood, 0, 0.64, 0.03, 0.07, 1.06, 0.05);
      part(g, U.box, wood, 0, 0.64, 0.03, 0.8, 0.07, 0.05);
    } else if (kind === "cancello") {
      [-0.52, 0.52].forEach(function (px) {
        part(g, U.box, stone, px, 0.62, 0, 0.22, 1.24, 0.3);
        part(g, U.sphere, stone, px, 1.32, 0, 0.26, 0.22, 0.26);
      });
      for (var gi = -3; gi <= 3; gi++) {
        part(g, U.cyl, main, gi * 0.13, 0.56, 0, 0.055, 1.12, 0.055);
        part(g, U.cone, main, gi * 0.13, 1.2, 0, 0.09, 0.18, 0.09);
      }
      [0.3, 0.86].forEach(function (y) {
        part(g, U.box, dark, 0, y, 0.03, 0.92, 0.07, 0.05);
      });
    } else if (kind === "ponte") {
      part(g, U.box, main, 0, 0.3, 0, 1.7, 0.12, 0.95);
      [-0.6, -0.2, 0.2, 0.6].forEach(function (px) {
        part(g, U.box, dark, px, 0.37, 0, 0.05, 0.03, 0.95);
      });
      [-0.42, 0.42].forEach(function (pz) {
        part(g, U.box, wood, 0, 0.72, pz, 1.7, 0.07, 0.07);
        [-0.75, -0.25, 0.25, 0.75].forEach(function (px) {
          part(g, U.cyl, wood, px, 0.52, pz, 0.08, 0.44, 0.08);
        });
      });
      part(g, U.box, stone, -0.78, 0.12, 0, 0.3, 0.24, 1.0);
      part(g, U.box, stone, 0.78, 0.12, 0, 0.3, 0.24, 1.0);
    } else if (kind === "tenda") {
      part(g, U.prism, main, 0, 0.02, 0, 1.25, 0.95, 1.35);
      part(g, U.box, dark, 0, 0.34, 0.66, 0.44, 0.68, 0.05);
      part(g, U.cyl, wood, 0, 1.02, 0, 0.06, 1.5, 0.06,
           Math.PI / 2, 0, 0);
      [-0.62, 0.62].forEach(function (px) {
        part(g, U.cyl, wood, px, 0.3, 0.62, 0.05, 0.72, 0.05, 0, 0, 0.5);
      });
    } else if (kind === "camino") {
      part(g, U.box, main, 0, 0.75, -0.18, 1.15, 1.5, 0.55);
      part(g, U.box, M("#241812"), 0, 0.42, 0.12, 0.72, 0.72, 0.3);
      part(g, U.box, dark, 0, 0.88, 0.14, 1.3, 0.14, 0.5);
      part(g, U.box, dark, 0, 0.05, 0.2, 1.3, 0.1, 0.8);
      part(g, U.cyl, wood, -0.14, 0.18, 0.22, 0.12, 0.55, 0.12,
           Math.PI / 2, 0, 0.4);
      part(g, U.cyl, wood, 0.14, 0.18, 0.22, 0.12, 0.55, 0.12,
           Math.PI / 2, 0, -0.4);
      flame(0, 0.42, 0.24, 0.34);
      flame(-0.18, 0.34, 0.24, 0.22);
      flame(0.18, 0.34, 0.24, 0.22);
    } else if (kind === "pozzo") {
      part(g, U.cyl, main, 0, 0.34, 0, 1.05, 0.68, 1.05);
      part(g, U.cyl, M("#1a2a3a", { emissive: "#12303f" }),
           0, 0.66, 0, 0.86, 0.06, 0.86);
      part(g, U.torus, light, 0, 0.68, 0, 1.02, 1.02, 1.02, Math.PI / 2);
      [-0.52, 0.52].forEach(function (px) {
        part(g, U.cyl, wood, px, 0.95, 0, 0.1, 1.3, 0.1);
      });
      part(g, U.prism, M("#a03a2a", { flat: true }), 0, 1.58, 0,
           1.35, 0.5, 1.05);
      part(g, U.cyl, wood, 0, 1.5, 0, 0.09, 1.1, 0.09, 0, 0, Math.PI / 2);
      part(g, U.cyl, wood, 0, 1.05, 0, 0.3, 0.36, 0.3);
    } else if (kind === "fontana") {
      part(g, U.cyl, main, 0, 0.3, 0, 1.35, 0.6, 1.35);
      part(g, U.cyl, M("#3a9ad8", { emissive: "#1a5a7a", rough: 0.25 }),
           0, 0.58, 0, 1.16, 0.08, 1.16);
      part(g, U.torus, light, 0, 0.6, 0, 1.32, 1.32, 1.32, Math.PI / 2);
      part(g, U.cyl, main, 0, 0.85, 0, 0.3, 0.7, 0.3);
      part(g, U.cyl, light, 0, 1.22, 0, 0.72, 0.14, 0.72);
      part(g, U.sphere, gold, 0, 1.42, 0, 0.2, 0.24, 0.2);
      [0, 1, 2, 3].forEach(function (i) {
        var a = i * Math.PI / 2 + 0.4;
        part(g, U.cyl, M("#7fd4ff", { opacity: opts.ghost ? op : 0.7,
             emissive: "#2a7aaa" }), Math.cos(a) * 0.42, 0.92,
             Math.sin(a) * 0.42, 0.06, 0.62, 0.06, Math.sin(a) * 0.5, 0,
             -Math.cos(a) * 0.5);
      });
    } else if (kind === "trono") {
      part(g, U.box, dark, 0, 0.42, 0, 0.78, 0.16, 0.72);
      part(g, U.box, main, 0, 0.52, 0.02, 0.66, 0.1, 0.6);
      part(g, U.box, dark, 0, 1.0, -0.34, 0.78, 1.3, 0.14);
      part(g, U.box, main, 0, 1.02, -0.26, 0.6, 1.1, 0.06);
      [-0.42, 0.42].forEach(function (px) {
        part(g, U.box, dark, px, 0.62, 0, 0.14, 0.5, 0.72);
        part(g, U.sphere, gold, px, 0.92, 0.3, 0.16, 0.16, 0.16);
        part(g, U.cone, gold, px, 1.78, -0.34, 0.12, 0.3, 0.12);
      });
      part(g, U.sphere, M("#c83a4a", { emissive: "#7a1428" }),
           0, 1.42, -0.22, 0.2, 0.26, 0.1);
      part(g, U.box, dark, 0, 0.14, 0.1, 0.95, 0.28, 0.95);
    } else if (kind === "letto") {
      part(g, U.box, wood, 0, 0.26, 0, 1.0, 0.34, 1.7);
      part(g, U.box, bone, 0, 0.48, 0.08, 0.9, 0.16, 1.56);
      part(g, U.box, main, 0, 0.54, 0.34, 0.94, 0.14, 1.05);
      part(g, U.box, bone, 0, 0.58, -0.6, 0.66, 0.16, 0.42);
      part(g, U.box, wood, 0, 0.66, -0.86, 1.0, 0.95, 0.12);
      part(g, U.box, wood, 0, 0.42, 0.86, 1.0, 0.55, 0.12);
    } else if (kind === "libreria") {
      part(g, U.box, main, 0, 0.85, -0.16, 1.25, 1.7, 0.14);
      [-0.6, 0.6].forEach(function (px) {
        part(g, U.box, main, px, 0.85, 0, 0.1, 1.7, 0.44);
      });
      var bookCols = ["#a03a2a", "#3a6a8a", "#4a7a34", "#c9a227",
                      "#7a3a6a", "#e8e0cc"];
      [0.18, 0.62, 1.06, 1.5].forEach(function (y, shelf) {
        part(g, U.box, dark, 0, y, 0, 1.24, 0.08, 0.44);
        for (var bi = 0; bi < 7; bi++) {
          if ((bi + shelf) % 6 === 5) continue;
          part(g, U.box,
               M(bookCols[(bi + shelf * 2) % bookCols.length]),
               -0.48 + bi * 0.16, y + 0.22, 0.02, 0.12,
               0.36 + ((bi * 7 + shelf) % 3) * 0.05, 0.3,
               0, 0, (bi === 6 ? -0.18 : 0));
        }
      });
      part(g, U.box, dark, 0, 1.74, 0, 1.34, 0.1, 0.5);
    } else if (kind === "tappeto") {
      var tp = part(g, U.box, main, 0, 0.035, 0, 1.5, 0.05, 1.05);
      tp.castShadow = false;
      part(g, U.box, gold, 0, 0.065, 0, 1.3, 0.02, 0.86).castShadow = false;
      part(g, U.box, dark, 0, 0.08, 0, 1.05, 0.02, 0.62).castShadow = false;
      part(g, U.box, main, 0, 0.095, 0, 0.5, 0.02, 0.5, 0, Math.PI / 4)
        .castShadow = false;
    } else if (kind === "sacco") {
      part(g, U.sphere, main, 0, 0.36, 0, 0.78, 0.72, 0.72);
      part(g, U.cyl, dark, 0, 0.76, 0, 0.34, 0.22, 0.34);
      part(g, U.torus, wood, 0, 0.68, 0, 0.38, 0.38, 0.38, Math.PI / 2);
      part(g, U.sphere, light, 0.3, 0.2, 0.28, 0.42, 0.36, 0.42);
    } else if (kind === "pentolone") {
      part(g, U.sphere, main, 0, 0.48, 0, 0.95, 0.82, 0.95);
      part(g, U.cyl, M("#7ac84a", { emissive: "#3a7a1a", rough: 0.3 }),
           0, 0.82, 0, 0.78, 0.07, 0.78);
      part(g, U.torus, dark, 0, 0.84, 0, 0.86, 0.86, 0.86, Math.PI / 2);
      [-0.3, 0.3].forEach(function (px) {
        part(g, U.cyl, steel, px, 0.12, 0.2, 0.09, 0.3, 0.09, 0.3);
        part(g, U.cyl, steel, px, 0.12, -0.2, 0.09, 0.3, 0.09, -0.3);
      });
      part(g, U.cyl, wood, 0.24, 1.05, 0.1, 0.06, 0.8, 0.06, 0.2, 0, -0.5);
      [[-0.2, 0.1], [0.16, -0.16], [0.05, 0.24]].forEach(function (p) {
        part(g, U.sphere, M("#a8e063", { emissive: "#4a8a1a" }),
             p[0], 0.9, p[1], 0.16, 0.12, 0.16);
      });
      flame(-0.3, 0.22, 0.42, 0.24);
      flame(0.3, 0.22, 0.42, 0.24);
    } else if (kind === "gabbia") {
      part(g, U.box, dark, 0, 0.06, 0, 1.05, 0.12, 1.05);
      part(g, U.box, dark, 0, 1.28, 0, 1.05, 0.12, 1.05);
      for (var ci2 = -2; ci2 <= 2; ci2++) {
        part(g, U.cyl, main, ci2 * 0.24, 0.67, 0.5, 0.05, 1.22, 0.05);
        part(g, U.cyl, main, ci2 * 0.24, 0.67, -0.5, 0.05, 1.22, 0.05);
        part(g, U.cyl, main, 0.5, 0.67, ci2 * 0.24, 0.05, 1.22, 0.05);
        part(g, U.cyl, main, -0.5, 0.67, ci2 * 0.24, 0.05, 1.22, 0.05);
      }
      part(g, U.torus, main, 0, 1.46, 0, 0.24, 0.24, 0.24);
      part(g, U.box, gold, 0.28, 0.67, 0.54, 0.16, 0.22, 0.06);
    } else if (kind === "carro") {
      part(g, U.box, main, 0, 0.62, 0, 1.25, 0.5, 1.8);
      part(g, U.box, light, 0, 0.9, 0, 1.32, 0.1, 1.86);
      part(g, U.box, dark, 0, 0.98, -0.4, 0.8, 0.3, 0.8);
      part(g, U.sphere, M("#b08954"), 0.25, 1.0, 0.45, 0.55, 0.45, 0.55);
      [[-0.68, -0.62], [0.68, -0.62], [-0.68, 0.62], [0.68, 0.62]]
        .forEach(function (p) {
          part(g, U.torus, wood, p[0], 0.42, p[1], 0.78, 0.78, 0.78,
               0, Math.PI / 2);
          part(g, U.cyl, dark, p[0], 0.42, p[1], 0.16, 0.1, 0.16,
               0, 0, Math.PI / 2);
        });
      [-0.3, 0.3].forEach(function (px) {
        part(g, U.cyl, wood, px, 0.55, 1.35, 0.07, 1.1, 0.07,
             Math.PI / 2 - 0.18);
      });
    } else if (kind === "barca") {
      part(g, U.box, main, 0, 0.34, 0, 0.95, 0.5, 1.9);
      part(g, U.cone, main, 0, 0.4, 1.15, 0.9, 0.62, 0.9,
           Math.PI / 2, 0, 0);
      part(g, U.box, dark, 0, 0.62, 0, 1.02, 0.1, 1.95);
      part(g, U.box, light, 0, 0.56, -0.3, 0.8, 0.08, 0.4);
      part(g, U.box, light, 0, 0.56, 0.42, 0.8, 0.08, 0.4);
      part(g, U.cyl, wood, 0, 1.25, 0.1, 0.08, 1.7, 0.08);
      part(g, U.box, bone, 0.3, 1.42, 0.1, 0.62, 0.95, 0.04, 0, 0, 0.06);
      part(g, U.box, M("#a03a2a"), 0.3, 1.42, 0.13, 0.2, 0.95, 0.02);
    } else if (kind === "braciere") {
      part(g, U.cyl, steel, 0, 0.42, 0, 0.24, 0.84, 0.24);
      part(g, U.cyl, dark, 0, 0.06, 0, 0.62, 0.12, 0.62);
      part(g, U.cone, steel, 0, 0.98, 0, 0.95, 0.5, 0.95, Math.PI);
      part(g, U.sphere, M("#3a2412", { emissive: "#a83a08" }),
           0, 1.14, 0, 0.72, 0.3, 0.72);
      flame(0, 1.42, 0, 0.42);
      flame(-0.2, 1.32, 0.12, 0.28);
      flame(0.2, 1.32, -0.1, 0.28);
    } else if (kind === "lampione") {
      part(g, U.cyl, steel, 0, 0.85, 0, 0.11, 1.7, 0.11);
      part(g, U.cyl, dark, 0, 0.07, 0, 0.44, 0.14, 0.44);
      part(g, U.box, M(col, { emissive: "#c98a2a" }), 0, 1.86, 0,
           0.42, 0.52, 0.42);
      part(g, U.cone, steel, 0, 2.24, 0, 0.66, 0.3, 0.66);
      part(g, U.sphere, gold, 0, 2.44, 0, 0.12, 0.14, 0.12);
      [-0.22, 0.22].forEach(function (px) {
        part(g, U.box, steel, px, 1.86, 0.22, 0.06, 0.56, 0.06);
        part(g, U.box, steel, px, 1.86, -0.22, 0.06, 0.56, 0.06);
      });
    } else if (kind === "statua") {
      part(g, U.box, dark, 0, 0.22, 0, 0.85, 0.44, 0.85);
      part(g, U.box, light, 0, 0.5, 0, 0.7, 0.14, 0.7);
      part(g, U.capsule, main, 0, 1.0, 0, 0.5, 0.62, 0.42);
      part(g, U.cyl, main, -0.38, 1.02, 0.06, 0.16, 0.55, 0.16, 0, 0, 0.7);
      part(g, U.cyl, main, 0.4, 1.18, 0.06, 0.16, 0.6, 0.16, 0, 0, -2.4);
      part(g, U.sphere, main, 0, 1.52, 0.02, 0.36, 0.4, 0.36);
      part(g, U.box, main, 0, 1.02, -0.3, 0.52, 0.85, 0.07, 0.1);
      part(g, U.box, steel, 0.58, 1.62, 0.06, 0.06, 0.62, 0.12, 0, 0, -0.15);
    } else if (kind === "sarcofago") {
      part(g, U.box, dark, 0, 0.16, 0, 1.0, 0.32, 1.85);
      part(g, U.box, main, 0, 0.52, 0, 0.88, 0.44, 1.72);
      part(g, U.sphere, main, 0, 0.78, -0.62, 0.62, 0.4, 0.62);
      part(g, U.sphere, M("#e8c898"), 0, 0.84, -0.62, 0.4, 0.34, 0.4);
      [-0.24, 0.24].forEach(function (px) {
        part(g, U.cone, gold, px, 0.98, -0.66, 0.1, 0.3, 0.1, 0, 0,
             px > 0 ? -0.4 : 0.4);
      });
      part(g, U.box, gold, 0, 0.8, 0.25, 0.5, 0.1, 0.9);
      part(g, U.sphere, M("#3a9ad8", { emissive: "#1a5a7a" }),
           0, 0.9, -0.05, 0.18, 0.14, 0.18);
    } else if (kind === "lapide") {
      part(g, U.box, main, 0, 0.52, 0, 0.68, 1.04, 0.16, 0.06);
      part(g, U.cyl, main, 0, 1.04, -0.03, 0.68, 0.16, 0.68,
           Math.PI / 2, 0, 0);
      part(g, U.box, dark, 0, 0.72, 0.1, 0.4, 0.06, 0.03);
      part(g, U.box, dark, 0, 0.56, 0.1, 0.32, 0.05, 0.03);
      part(g, U.box, dark, 0, 0.42, 0.1, 0.36, 0.05, 0.03);
      part(g, U.sphere, M("#4a7a34"), 0.34, 0.14, 0.22, 0.42, 0.26, 0.42);
      part(g, U.box, stone, 0, 0.05, 0, 0.9, 0.1, 0.55);
    } else if (kind === "stele") {
      part(g, U.box, main, 0, 0.8, 0, 0.72, 1.6, 0.24, 0.04);
      part(g, U.cone, main, 0, 1.72, -0.03, 0.66, 0.3, 0.24);
      [[-0.16, 1.3], [0.14, 1.08], [-0.1, 0.84], [0.16, 0.6]]
        .forEach(function (p) {
          part(g, U.box, M("#7fd4ff", { emissive: "#2a7aaa" }),
               p[0], p[1], 0.14, 0.16, 0.05, 0.03, 0, 0, 0.5);
        });
      part(g, U.sphere, M("#7fd4ff", { emissive: "#2a7aaa" }),
           0, 1.48, 0.14, 0.16, 0.16, 0.06);
      part(g, U.box, dark, 0, 0.08, 0, 1.0, 0.16, 0.7);
    } else if (kind === "cristallo") {
      var crm = M(col, { emissive: shade(col, 0.55), rough: 0.2,
                         opacity: opts.ghost ? op : 0.92 });
      part(g, U.rock, stone, 0, 0.18, 0, 0.95, 0.42, 0.9, 0.2, 0.6);
      part(g, U.cone, crm, 0, 0.95, 0, 0.5, 1.5, 0.5, 0.1, 0, 0.08);
      part(g, U.cone, crm, 0.38, 0.62, 0.18, 0.34, 0.95, 0.34,
           0.2, 0, -0.45);
      part(g, U.cone, crm, -0.36, 0.54, -0.12, 0.3, 0.8, 0.3,
           -0.15, 0, 0.5);
      part(g, U.cone, crm, 0.1, 0.42, -0.36, 0.24, 0.62, 0.24,
           -0.5, 0, -0.2);
    } else if (kind === "incudine") {
      part(g, U.cyl, wood, 0, 0.24, 0, 0.72, 0.48, 0.72);
      part(g, U.box, main, 0, 0.58, 0, 0.55, 0.22, 0.5);
      part(g, U.box, light, 0, 0.76, 0, 1.15, 0.2, 0.42);
      part(g, U.cone, light, 0.72, 0.76, 0, 0.34, 0.55, 0.34,
           0, 0, -Math.PI / 2);
      part(g, U.cyl, wood, -0.2, 0.92, 0.3, 0.06, 0.55, 0.06,
           Math.PI / 2, 0, 0.5);
      part(g, U.box, steel, -0.34, 0.94, 0.52, 0.3, 0.16, 0.16);
    } else if (kind === "rastrelliera") {
      part(g, U.box, main, 0, 0.08, 0, 1.3, 0.16, 0.5);
      [-0.58, 0.58].forEach(function (px) {
        part(g, U.box, main, px, 0.72, -0.12, 0.1, 1.35, 0.12, 0.18);
      });
      part(g, U.box, dark, 0, 1.28, -0.24, 1.3, 0.09, 0.09);
      part(g, U.box, dark, 0, 0.55, -0.02, 1.3, 0.09, 0.09);
      [-0.42, -0.14, 0.14, 0.42].forEach(function (px, i) {
        if (i % 2 === 0) {
          part(g, U.box, steel, px, 0.86, 0.06, 0.05, 0.85, 0.1, 0.18);
          part(g, U.box, gold, px, 0.46, 0.12, 0.2, 0.05, 0.12, 0.18);
        } else {
          part(g, U.cyl, wood, px, 0.82, 0.06, 0.06, 1.15, 0.06, 0.18);
          part(g, U.cone, steel, px, 1.48, -0.04, 0.11, 0.3, 0.11, 0.18);
        }
      });
      part(g, U.box, M("#a03a2a"), -0.72, 0.5, 0.18, 0.07, 0.72, 0.5,
           0, 0.35);
    } else if (kind === "bersaglio") {
      part(g, U.cyl, wood, 0, 0.5, -0.18, 0.1, 1.0, 0.1, 0.25);
      part(g, U.box, wood, 0, 0.06, 0, 0.8, 0.12, 0.7);
      part(g, U.cyl, bone, 0, 1.05, 0, 1.05, 0.12, 1.05, Math.PI / 2);
      part(g, U.cyl, M("#a03a2a"), 0, 1.05, 0.05, 0.78, 0.06, 0.78,
           Math.PI / 2);
      part(g, U.cyl, bone, 0, 1.05, 0.09, 0.52, 0.05, 0.52, Math.PI / 2);
      part(g, U.cyl, M("#a03a2a"), 0, 1.05, 0.12, 0.26, 0.05, 0.26,
           Math.PI / 2);
      part(g, U.cyl, wood, 0.18, 1.18, 0.34, 0.04, 0.55, 0.04,
           Math.PI / 2 - 0.2, 0, 0.3);
    } else if (kind === "fuoco") {
      for (var fci = 0; fci < 8; fci++) {
        var fca = fci / 8 * Math.PI * 2;
        part(g, U.rock, stone, Math.cos(fca) * 0.44, 0.14,
             Math.sin(fca) * 0.44, 0.3, 0.26, 0.3, 0.2, fca, 0.1);
      }
      part(g, U.cyl, wood, -0.12, 0.16, 0.08, 0.13, 0.72, 0.13,
           Math.PI / 2, 0, 0.5);
      part(g, U.cyl, wood, 0.12, 0.16, -0.06, 0.13, 0.72, 0.13,
           Math.PI / 2, 0, -0.6);
      part(g, U.sphere, M("#3a2412", { emissive: "#a83a08" }),
           0, 0.2, 0, 0.55, 0.3, 0.55);
      flame(0, 0.52, 0, 0.4);
      flame(-0.18, 0.42, 0.12, 0.26);
      flame(0.18, 0.42, -0.1, 0.26);
    } else if (kind === "pino") {
      part(g, U.cyl, wood, 0, 0.4, 0, 0.18, 0.8, 0.18);
      part(g, U.cone, dark, 0, 1.0, 0, 1.05, 1.15, 1.05);
      part(g, U.cone, main, 0, 1.5, 0, 0.8, 1.05, 0.8);
      part(g, U.cone, light, 0, 1.95, 0, 0.52, 0.9, 0.52);
    } else if (kind === "palma") {
      part(g, U.cyl, wood, 0.12, 0.85, 0, 0.16, 1.7, 0.16, 0, 0, -0.14);
      for (var pli = 0; pli < 6; pli++) {
        var pla = pli / 6 * Math.PI * 2;
        part(g, U.box, main, 0.24 + Math.cos(pla) * 0.52, 1.82,
             Math.sin(pla) * 0.52, 1.05, 0.05, 0.3,
             Math.sin(pla) * 0.45, -pla, -Math.cos(pla) * 0.45);
      }
      part(g, U.sphere, M("#8a5a2b"), 0.18, 1.62, 0.12, 0.18, 0.18, 0.18);
      part(g, U.sphere, M("#8a5a2b"), 0.34, 1.6, -0.08, 0.16, 0.16, 0.16);
    } else if (kind === "albero-morto") {
      part(g, U.cyl, main, 0, 0.75, 0, 0.3, 1.5, 0.3, 0, 0, 0.08);
      part(g, U.cyl, dark, -0.42, 1.35, 0, 0.11, 0.95, 0.11, 0, 0, 0.85);
      part(g, U.cyl, dark, 0.44, 1.5, -0.1, 0.1, 1.05, 0.1, 0.2, 0, -0.95);
      part(g, U.cyl, dark, 0.1, 1.72, 0.24, 0.08, 0.8, 0.08, 0.7, 0, -0.3);
      part(g, U.cyl, dark, -0.72, 1.62, 0.14, 0.06, 0.6, 0.06, 0.4, 0, 1.2);
      part(g, U.sphere, M("#2e2e3a"), 0.62, 1.86, -0.16, 0.22, 0.26, 0.3);
      part(g, U.cone, gold, 0.62, 1.88, 0.04, 0.08, 0.18, 0.08,
           Math.PI / 2);
    } else if (kind === "cespuglio") {
      part(g, U.sphere, main, 0, 0.38, 0, 0.95, 0.68, 0.9);
      part(g, U.sphere, light, -0.3, 0.52, 0.18, 0.55, 0.48, 0.55);
      part(g, U.sphere, dark, 0.34, 0.46, -0.14, 0.6, 0.52, 0.6);
      [[-0.3, 0.62, 0.36], [0.24, 0.7, 0.28], [0.05, 0.56, 0.44],
       [-0.44, 0.42, 0.2]].forEach(function (p) {
        part(g, U.sphere, M("#c83a6a", { emissive: "#6a1430" }),
             p[0], p[1], p[2], 0.11, 0.11, 0.11);
      });
    } else if (kind === "fungo") {
      part(g, U.capsule, bone, 0, 0.42, 0, 0.5, 0.55, 0.5);
      part(g, U.sphere, main, 0, 0.92, 0, 1.15, 0.55, 1.15);
      [[-0.32, 0.14], [0.26, -0.2], [0.08, 0.34], [-0.12, -0.34]]
        .forEach(function (p) {
          part(g, U.sphere, bone, p[0], 1.16, p[1], 0.2, 0.09, 0.2);
        });
      part(g, U.capsule, bone, 0.52, 0.24, 0.34, 0.3, 0.3, 0.3);
      part(g, U.sphere, light, 0.52, 0.52, 0.34, 0.62, 0.34, 0.62);
    } else { /* ripiego: cassa */
      part(g, U.box, main, 0, 0.36, 0, 0.84, 0.72, 0.84);
      part(g, U.box, dark, 0, 0.74, 0, 0.88, 0.07, 0.88);
    }
    if (opts.ghost) g.traverse(function (o) { o.castShadow = false; });
    g.userData.flames = flames;
    return g;
  }
  /* Etichetta nome + barra PV come sprite (canvas 256x64). */
  function labelSprite(token) {
    var T = G.THREE;
    var c = document.createElement("canvas");
    c.width = 256; c.height = 64;
    var ctx = c.getContext("2d");
    var name = token.name + (token.visible === false ? " · nascosta" : "");
    ctx.font = "700 25px Georgia, serif";
    var tw = Math.min(240, ctx.measureText(name).width + 26);
    ctx.fillStyle = "rgba(24,17,10,.85)";
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect((256 - tw) / 2, 4, tw, 36, 10);
    else ctx.rect((256 - tw) / 2, 4, tw, 36);
    ctx.fill();
    ctx.strokeStyle = token.color; ctx.lineWidth = 3; ctx.stroke();
    ctx.fillStyle = "#f6e8cb"; ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(name, 128, 23, 232);
    var pct = null;
    if (token.hp != null && token.hpMax)
      pct = clamp(token.hp / token.hpMax * 100, 0, 100);
    else if (token.hpPct != null) pct = token.hpPct;
    else if (token.hpBand)
      pct = token.defeated ? 0 : token.hpBand === "grave" ? 22 :
            token.hpBand === "ferito" ? 48 : 85;
    if (pct != null) {
      ctx.fillStyle = "rgba(24,17,10,.85)";
      ctx.fillRect(78, 46, 100, 9);
      ctx.fillStyle = pct <= 30 ? "#d9573b" : pct <= 60 ? "#e0a63c"
                                                         : "#7fb35a";
      ctx.fillRect(79, 47, 98 * pct / 100, 7);
    }
    var tex = new T.CanvasTexture(c);
    if (T.SRGBColorSpace) tex.colorSpace = T.SRGBColorSpace;
    var spr = new T.Sprite(new T.SpriteMaterial({
      map: tex, transparent: true, depthWrite: false }));
    spr.scale.set(1.35, 0.34, 1);
    spr.position.y = modelLabelY(token.model);
    return spr;
  }

  /* ================= texture pavimento / nebbia ================= */
  function parchmentTexture(map, grid) {
    var T = G.THREE;
    var c = document.createElement("canvas");
    c.width = 512; c.height = 384;
    var ctx = c.getContext("2d");
    var grad = ctx.createRadialGradient(256, 192, 60, 256, 192, 420);
    grad.addColorStop(0, "#e6cf9f"); grad.addColorStop(1, "#c3a06b");
    ctx.fillStyle = grad; ctx.fillRect(0, 0, 512, 384);
    var seed = (map && map.seed) || 7;
    var rnd = function () {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    ctx.fillStyle = "rgba(120,92,52,.16)";
    for (var i = 0; i < 900; i++)
      ctx.fillRect(rnd() * 512, rnd() * 384, 2.4, 2.4);
    ctx.strokeStyle = "rgba(74,56,38,.25)"; ctx.lineWidth = 2;
    for (var j = 0; j < 26; j++) {
      ctx.beginPath();
      var x = rnd() * 512, y = rnd() * 384;
      ctx.moveTo(x, y);
      ctx.lineTo(x + (rnd() - 0.5) * 70, y + (rnd() - 0.5) * 70);
      ctx.stroke();
    }
    var tex = new T.CanvasTexture(c);
    if (T.SRGBColorSpace) tex.colorSpace = T.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }
  /* Canvas nebbia: stessa logica di fogCanvasFor del 2.2.0. */
  function fogTexture(fog, map) {
    var T = G.THREE;
    var w = numOr(map && map.w, 1600), h = numOr(map && map.h, 1100);
    var scale = Math.min(1, 1024 / Math.max(w, h));
    var c = document.createElement("canvas");
    c.width = Math.max(2, Math.round(w * scale));
    c.height = Math.max(2, Math.round(h * scale));
    var ctx = c.getContext("2d");
    ctx.scale(scale, scale);
    ctx.fillStyle = "#120d08";
    ctx.fillRect(0, 0, w, h);
    (fog.ops || []).forEach(function (op) {
      var s = op.shape;
      ctx.globalCompositeOperation =
        op.op === "reveal" ? "destination-out" : "source-over";
      ctx.fillStyle = "#120d08";
      ctx.beginPath();
      if (s.type === "rect") ctx.rect(s.x, s.y, s.w, s.h);
      else if (s.type === "cells") {
        var cell = s.cell || 25;
        (s.runs || []).forEach(function (r) {
          ctx.rect(r[1] * cell, r[0] * cell,
                   (r[2] - r[1] + 1) * cell, cell);
        });
      } else ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
    });
    var tex = new T.CanvasTexture(c);
    if (T.SRGBColorSpace) tex.colorSpace = T.SRGBColorSpace;
    return tex;
  }

  /* ================= dati per superficie ================= */
  function roomsFromDrawing(drawing) {
    return ((drawing && drawing.objects) || [])
      .filter(function (o) { return o.type === "stanza"; })
      .map(function (o) {
        return { x: o.x, y: o.y, w: o.w, h: o.h, source: "editor" };
      });
  }
  function dmData() {
    var state = G.state;
    if (!state || !state.map) return null;
    var rooms = null;
    if (typeof G.knownRooms === "function") {
      try { rooms = G.knownRooms(); } catch (e) {}
    }
    if (!rooms) rooms = roomsFromDrawing(state.drawing);
    return { audience: "dm", map: state.map, grid: state.grid,
             drawing: state.drawing, fog: state.fog, rooms: rooms,
             tokens: tokensFromState(state) };
  }
  function snapshotData(snap) {
    if (!snap || !snap.map) return null;
    var rooms = roomsFromDrawing(snap.drawing);
    /* schizzo generato: geometria stanze dal seme (come la mappa 2D
       giocatori), ma solo stanze non interamente sotto nebbia e
       senza etichette: nessun segreto nuovo rispetto allo snapshot */
    if (snap.map.type === "sketch" && typeof G.layoutFor === "function") {
      try {
        G.layoutFor(snap.map.seed).rooms.forEach(function (r) {
          var pts = [[r.x, r.y], [r.x + r.w, r.y], [r.x, r.y + r.h],
                     [r.x + r.w, r.y + r.h],
                     [r.x + r.w / 2, r.y + r.h / 2]];
          var allFogged = snap.fog && snap.fog.mode === "fog" &&
            pts.every(function (p) {
              return pointFogged({ x: p[0], y: p[1] }, snap.fog);
            });
          if (!allFogged)
            rooms.push({ x: r.x, y: r.y, w: r.w, h: r.h,
                         source: "schizzo" });
        });
      } catch (e) {}
    }
    return { audience: "giocatori", map: snap.map, grid: snap.grid,
             drawing: snap.drawing, fog: snap.fog, rooms: rooms,
             tokens: tokensFromSnapshot(snap), snap: snap };
  }
  var storedSnapCache = { raw: null, snap: null };
  function storedSnapshot() {
    try {
      var raw = window.localStorage.getItem(SNAPSHOT_KEY);
      if (raw === storedSnapCache.raw) return storedSnapCache.snap;
      storedSnapCache = { raw: raw,
                          snap: raw ? JSON.parse(raw) : null };
      return storedSnapCache.snap;
    } catch (e) { return null; }
  }

  /* ================= superfici ================= */
  var surfaces = []; /* {id,audience,container,...} */
  var webglOK = null;
  function checkWebGL() {
    if (webglOK != null) return webglOK;
    try {
      if (typeof G.THREE === "undefined" || !window.WebGLRenderingContext)
        throw new Error("no-three");
      var c = document.createElement("canvas");
      var gl = c.getContext("webgl2") || c.getContext("webgl");
      webglOK = !!gl;
      if (gl && gl.getExtension) {
        var lose = gl.getExtension("WEBGL_lose_context");
        if (lose) lose.loseContext();
      }
    } catch (e) { webglOK = false; }
    return webglOK;
  }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function mountSurface(id, audience, container, getData) {
    var startCam = prefs.cameras[id] ||
      { az: 0.6, pol: 0.92, dist: 26, tx: 0, tz: 0 };
    var s = {
      id: id, audience: audience, container: container,
      getData: getData, renderer: null, scene: null, camera: null,
      /* cam = camera mostrata, goal = destinazione dei controlli:
         lo smorzamento tra le due dà movimento morbido e inerzia */
      cam: { az: startCam.az, pol: startCam.pol, dist: startCam.dist,
             tx: startCam.tx, tz: startCam.tz },
      goal: { az: startCam.az, pol: startCam.pol, dist: startCam.dist,
              tx: startCam.tx, tz: startCam.tz },
      vel: { az: 0, pol: 0, tx: 0, tz: 0 },
      camFitted: !!prefs.cameras[id],
      staticGroup: null, tokenGroup: null, tokenNodes: {},
      sigStatic: "", sigTokens: "", data: null, omitted: 0,
      selectedKey: null, drag: null, orbit: null, pointers: {}, keys: {},
      pinch: null, propHits: [], dragObj: null,
      build: { on: false, tool: "seleziona", rot: 0, lvl: 0,
               scale: 1, col: null, mat: null, selId: null,
               preview: null, previewPos: null, previewValid: false,
               previewKey: "" },
      autoLevel: 1, frameEma: 16, lastRender: 0,
      lastQualityAt: 0, fpsCap: 60, qualityName: "media",
      aniso: 4, shadowsOn: true,
      reducedMotion: !!(window.matchMedia &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches),
      dirty: true, failed: false, flames: [], ring: null,
      buildRing: null, dragRing: null
    };
    if (getComputedStyle(container).position === "static")
      container.style.position = "relative";
    s.wrap = el("div", "b3d-wrap");
    s.wrap.setAttribute("aria-label",
      "Mappa 3D: trascina per ruotare, rotella o pizzico per zoom " +
      "verso il cursore, tasto destro, centrale o Maiusc per " +
      "spostare la vista, frecce e Q E R F da tastiera");
    container.appendChild(s.wrap);
    function mkBtn(label, title, fn) {
      var b = el("button", "", label);
      b.type = "button"; b.title = title;
      b.addEventListener("click", function () { fn(); b.blur(); });
      return b;
    }
    s.bar = el("div", "b3d-bar");
    s.btn2d = mkBtn("2D", "Vista mappa classica",
      function () { setMode("2d"); });
    s.btn3d = mkBtn("3D", "Vista mappa tridimensionale",
      function () { setMode("3d"); });
    s.bar.appendChild(s.btn2d);
    s.bar.appendChild(s.btn3d);
    s.barExtra = [];
    function barAdd(node) {
      s.bar.appendChild(node); s.barExtra.push(node); return node;
    }
    barAdd(el("span", "sep"));
    s.presetBtns = {};
    [["alto", "Alto", "Vista dall'alto (tasto 1)"],
     ["isometrica", "Iso", "Vista isometrica (tasto 2)"],
     ["bassa", "Bassa", "Vista bassa, rasoterra (tasto 3)"],
     ["reset", "Reset", "Inquadra tutta la mappa (tasto 0)"]
    ].forEach(function (p) {
      s.presetBtns[p[0]] = barAdd(mkBtn(p[1], p[2], function () {
        applyPreset(s, p[0]);
      }));
    });
    barAdd(el("span", "sep"));
    s.btnZoomOut = barAdd(mkBtn("−", "Riduci zoom 3D (tasto −)", function () {
      zoomCamera(s, 1.22);
    }));
    s.btnZoomIn = barAdd(mkBtn("+", "Aumenta zoom 3D (tasto +)", function () {
      zoomCamera(s, 0.82);
    }));
    if (audience === "dm") {
      barAdd(el("span", "sep"));
      s.btnBuild = barAdd(mkBtn("Costruisci",
        "Editor di costruzione 3D: muri, tetti, oggetti (tasto B)",
        function () { toggleBuild(s); }));
      s.btnBuild.setAttribute("aria-pressed", "false");
    }
    s.btnSnap = barAdd(mkBtn("Aggancia",
      "Aggancia pedine e oggetti al quadretto (tasto G; " +
      "Maiusc inverte al volo)",
      function () { toggleSnap(); }));
    s.selQuality = document.createElement("select");
    s.selQuality.setAttribute("aria-label", "Qualità grafica 3D");
    s.selQuality.title = "Qualità grafica: Auto si adatta alla " +
      "potenza del PC (consigliata su monitor 5K)";
    [["auto", "Qualità: Auto"], ["bassa", "Qualità: Bassa"],
     ["media", "Qualità: Media"], ["alta", "Qualità: Alta"]
    ].forEach(function (q) {
      var o = el("option", "", q[1]); o.value = q[0];
      s.selQuality.appendChild(o);
    });
    s.selQuality.value = prefs.quality;
    s.selQuality.addEventListener("change", function () {
      setQuality(s.selQuality.value);
      s.selQuality.blur();
    });
    barAdd(s.selQuality);
    s.btnHelp = barAdd(mkBtn("Aiuto", "Elenco dei controlli (tasto H)",
      function () {
        s.help.classList.toggle("on");
        s.dirty = true;
      }));
    container.appendChild(s.bar);
    /* pannello pedina selezionata */
    s.panel = el("div", "b3d-panel");
    var panelHead = el("div", "b3d-panel-head");
    s.panelWho = el("span", "who", "Nessuna pedina selezionata");
    s.btnCustom = el("button", "b3d-custom-btn", "✦ Personalizza");
    s.btnCustom.type = "button";
    s.btnCustom.setAttribute("aria-expanded", "false");
    s.btnCustom.title = "Apri o chiudi la personalizzazione della pedina";
    s.btnCustom.addEventListener("click", function () {
      var open = s.panel.classList.toggle("open");
      s.btnCustom.setAttribute("aria-expanded", open ? "true" : "false");
      s.btnCustom.textContent = open ? "Chiudi" : "✦ Personalizza";
      s.dirty = true;
    });
    panelHead.appendChild(s.panelWho);
    panelHead.appendChild(s.btnCustom);
    var panelBody = el("div", "b3d-panel-body");
    var lookWrap = el("div", "b3d-look");
    s.previewCanvas = document.createElement("canvas");
    s.previewCanvas.className = "b3d-preview";
    s.previewCanvas.width = 208; s.previewCanvas.height = 208;
    s.previewCanvas.setAttribute("aria-label",
      "Anteprima 3D della pedina selezionata");
    lookWrap.appendChild(s.previewCanvas);
    var lookGrid = el("div", "b3d-lookgrid");
    function lookSelect(label, options, aria) {
      var lab = el("label", "", label + " ");
      var sel = document.createElement("select");
      sel.setAttribute("aria-label", aria);
      options.forEach(function (o) {
        var opt = el("option", "", o[1]); opt.value = o[0];
        sel.appendChild(opt);
      });
      lab.appendChild(sel);
      lookGrid.appendChild(lab);
      return sel;
    }
    var labModel = el("label", "", "Modello ");
    s.selModel = document.createElement("select");
    s.selModel.setAttribute("aria-label", "Modello 3D della pedina");
    var optAuto = el("option", "", "Automatico");
    optAuto.value = "";
    s.selModel.appendChild(optAuto);
    MODEL_GROUPS.forEach(function (grp) {
      var og = document.createElement("optgroup");
      og.label = grp.label;
      grp.models.forEach(function (m) {
        var o = el("option", "", m[1]); o.value = m[0];
        og.appendChild(o);
      });
      s.selModel.appendChild(og);
    });
    labModel.appendChild(s.selModel);
    lookGrid.appendChild(labModel);
    var labColor = el("label", "", "Colore ");
    s.inpColor = document.createElement("input");
    s.inpColor.type = "color";
    s.inpColor.setAttribute("aria-label", "Colore della pedina 3D");
    labColor.appendChild(s.inpColor);
    lookGrid.appendChild(labColor);
    s.selWeapon = lookSelect("Arma in mano", WEAPONS,
      "Arma visibile in mano alla pedina");
    s.selOffhand = lookSelect("Seconda mano", OFFHANDS,
      "Scudo o oggetto nella seconda mano");
    s.partColors = {};
    COLOR_PARTS.forEach(function (cp) {
      var lab = el("label", "", cp[1] + " ");
      var inp = document.createElement("input");
      inp.type = "color";
      inp.setAttribute("aria-label", "Colore " + cp[1].toLowerCase() +
        " della pedina");
      inp.title = "Colore " + cp[1].toLowerCase() +
        " (✕ per tornare automatico)";
      var clr = el("button", "clear", "✕");
      clr.type = "button";
      clr.title = "Colore " + cp[1].toLowerCase() + " automatico";
      clr.setAttribute("aria-label", clr.title);
      lab.appendChild(inp);
      lab.appendChild(clr);
      lookGrid.appendChild(lab);
      s.partColors[cp[0]] = { input: inp, clear: clr };
    });
    lookWrap.appendChild(lookGrid);
    s.btnReset = el("button", "", "Ripristina aspetto");
    s.btnReset.type = "button";
    s.panelStatus = el("span", "b3d-panel-status", "");
    panelBody.appendChild(lookWrap);
    var tfWrap = el("div", "b3d-transform");
    tfWrap.innerHTML = "<label>Rotazione <span class=\"val\">0°</span>" +
      "<input type=\"range\" min=\"0\" max=\"359\" step=\"5\" aria-label=\"Rotazione pedina\"></label>" +
      "<label>Dimensione <span class=\"val\">100%</span>" +
      "<input type=\"range\" min=\"40\" max=\"300\" step=\"5\" aria-label=\"Dimensione pedina\"></label>" +
      "<small>Maniglia ⤢ sulla pedina · Alt+rotella ridimensiona · Alt+trascina ruota · R ruota 15°</small>";
    panelBody.appendChild(tfWrap);
    s.rotRange = tfWrap.querySelectorAll("input")[0];
    s.scaleRange = tfWrap.querySelectorAll("input")[1];
    s.rotVal = tfWrap.querySelectorAll(".val")[0];
    s.scaleVal = tfWrap.querySelectorAll(".val")[1];
    s.rotRange.addEventListener("input", function () {
      var n = s.selectedKey && s.tokenNodes[s.selectedKey];
      if (n) writeTokenTransform(s, n.token, +s.rotRange.value, null, false);
    });
    s.rotRange.addEventListener("change", function () {
      var n = s.selectedKey && s.tokenNodes[s.selectedKey];
      if (n) writeTokenTransform(s, n.token, +s.rotRange.value, null, true);
    });
    s.scaleRange.addEventListener("input", function () {
      var n = s.selectedKey && s.tokenNodes[s.selectedKey];
      if (n) writeTokenTransform(s, n.token, null, +s.scaleRange.value, false);
    });
    s.scaleRange.addEventListener("change", function () {
      var n = s.selectedKey && s.tokenNodes[s.selectedKey];
      if (n) writeTokenTransform(s, n.token, null, +s.scaleRange.value, true);
    });
    panelBody.appendChild(s.btnReset);
    panelBody.appendChild(s.panelStatus);
    s.panel.appendChild(panelHead);
    s.panel.appendChild(panelBody);
    container.appendChild(s.panel);
    /* pannello costruzione (solo DM) */
    s.buildPanel = el("div", "b3d-build");
    if (audience === "dm") {
      s.buildPanel.appendChild(el("h3", "", "Costruisci in 3D"));
      s.buildPanel.appendChild(el("div", "sub",
        "Scegli un oggetto e clicca sulla mappa per piazzarlo. " +
        "Con «Seleziona / sposta» trascini quelli già piazzati. " +
        "Tutto si salva nella mappa, anche in 2D."));
      s.buildSearch = document.createElement("input");
      s.buildSearch.type = "search";
      s.buildSearch.className = "b3d-search";
      s.buildSearch.placeholder = "Cerca oggetto… (es. letto, pino)";
      s.buildSearch.setAttribute("aria-label",
        "Cerca nella palette di costruzione");
      s.buildSearch.addEventListener("input", function () {
        var q = s.buildSearch.value.trim().toLowerCase();
        Object.keys(s.paletteBtns).forEach(function (id) {
          var t = buildTool(id);
          var show = !q || id === "seleziona" ||
            (t && (t.label + " " + (t.cat || "")).toLowerCase()
              .indexOf(q) >= 0);
          s.paletteBtns[id].style.display = show ? "" : "none";
        });
        (s.paletteHeads || []).forEach(function (h) {
          h.style.display = q ? "none" : "";
        });
      });
      s.buildPanel.appendChild(s.buildSearch);
      var palette = el("div", "b3d-palette");
      s.paletteBtns = {};
      s.paletteHeads = [];
      var lastCat = null;
      BUILD_TOOLS.forEach(function (t) {
        if (t.cat && t.cat !== lastCat) {
          lastCat = t.cat;
          var head = el("h4", "", t.cat);
          palette.appendChild(head);
          s.paletteHeads.push(head);
        }
        var b = el("button", t.id === "seleziona" ? "wide" : "",
                   t.label);
        b.type = "button";
        b.setAttribute("aria-pressed",
          t.id === s.build.tool ? "true" : "false");
        b.addEventListener("click", function () {
          setBuildTool(s, t.id); b.blur();
        });
        s.paletteBtns[t.id] = b;
        palette.appendChild(b);
      });
      s.buildPanel.appendChild(palette);
      function buildRow(label) {
        var row = el("div", "row");
        row.appendChild(el("label", "", label));
        s.buildPanel.appendChild(row);
        return row;
      }
      function rowBtn(row, label, title, fn) {
        var b = el("button", "", label);
        b.type = "button"; b.title = title;
        b.addEventListener("click", function () { fn(); b.blur(); });
        row.appendChild(b);
        return b;
      }
      var rowLvl = buildRow("Livello (altezza)");
      rowBtn(rowLvl, "−", "Abbassa di mezzo quadretto",
        function () { stepBuildLevel(s, -0.5); });
      s.buildLvlVal = el("span", "val", "0");
      rowLvl.appendChild(s.buildLvlVal);
      rowBtn(rowLvl, "+", "Alza di mezzo quadretto (es. tetto sopra i muri)",
        function () { stepBuildLevel(s, 0.5); });
      var rowRot = buildRow("Rotazione");
      rowBtn(rowRot, "↺ 45°", "Ruota in senso antiorario (Maiusc+T)",
        function () { rotateBuild(s, -45); });
      s.buildRotVal = el("span", "val", "0°");
      rowRot.appendChild(s.buildRotVal);
      rowBtn(rowRot, "↻ 45°", "Ruota in senso orario (tasto T)",
        function () { rotateBuild(s, 45); });
      var rowScale = buildRow("Dimensione");
      rowBtn(rowScale, "−", "Oggetto più piccolo",
        function () { stepBuildScale(s, -0.25); });
      s.buildScaleVal = el("span", "val", "×1");
      rowScale.appendChild(s.buildScaleVal);
      rowBtn(rowScale, "+", "Oggetto più grande",
        function () { stepBuildScale(s, 0.25); });
      s.buildScaleRange = document.createElement("input");
      s.buildScaleRange.type = "range"; s.buildScaleRange.min = "16";
      s.buildScaleRange.max = "300"; s.buildScaleRange.step = "2";
      s.buildScaleRange.setAttribute("aria-label", "Dimensione oggetto scelto");
      s.buildScaleRange.addEventListener("input", function () {
        var sel2 = selectedBuildObj(s);
        if (sel2) { sel2.size = clamp(+s.buildScaleRange.value, 16, 300);
          s.sigStatic = ""; syncSurface(s, true); updateBuildUI(s); }
      });
      s.buildScaleRange.addEventListener("change", function () {
        var sel2 = selectedBuildObj(s);
        if (sel2) commitBuild(s, buildObjLabel(sel2) + " ridimensionato.");
      });
      s.buildPanel.appendChild(s.buildScaleRange);
      var rowStyle = buildRow("Colore e materiale");
      s.buildColor = document.createElement("input");
      s.buildColor.type = "color";
      s.buildColor.setAttribute("aria-label", "Colore dell'oggetto");
      s.buildColor.addEventListener("input", function () {
        s.build.col = s.buildColor.value;
        applyBuildStyle(s);
        rebuildPreview(s);
      });
      rowStyle.appendChild(s.buildColor);
      s.buildMat = document.createElement("select");
      s.buildMat.setAttribute("aria-label", "Materiale dell'oggetto");
      Object.keys(MATERIALS).forEach(function (k) {
        var o = el("option", "", MATERIALS[k].label);
        o.value = k;
        s.buildMat.appendChild(o);
      });
      s.buildMat.addEventListener("change", function () {
        s.build.mat = s.buildMat.value;
        applyBuildStyle(s);
        rebuildPreview(s);
        s.buildMat.blur();
      });
      rowStyle.appendChild(s.buildMat);
      var rowAct = buildRow("Oggetto scelto");
      s.btnDup = rowBtn(rowAct, "Duplica",
        "Copia l'oggetto scelto (Ctrl+D)",
        function () { duplicateBuild(s); });
      s.btnDel = rowBtn(rowAct, "Elimina",
        "Elimina l'oggetto scelto (Canc)",
        function () { deleteBuild(s); });
      s.btnDoor = rowBtn(rowAct, "Apri porta",
        "Apre o chiude la porta scelta (tasto O)",
        function () { toggleDoorBuild(s); });
      s.btnDoor.disabled = true;
      s.buildStatus = el("div", "status", "");
      s.buildPanel.appendChild(s.buildStatus);
    }
    container.appendChild(s.buildPanel);
    s.hint = el("div", "b3d-hint",
      audience === "dm"
        ? "Sinistro sul vuoto: ruota · pedina/oggetto: seleziona e trascina · pedina selezionata: clic per spostarla · destro/centrale/Maiusc: sposta · rotella: zoom · H: aiuto"
        : "Trascina sul vuoto: ruota · pedina: seleziona e trascina · due dita: sposta/pizzica · rotella: zoom");
    container.appendChild(s.hint);
    s.resizeHandle = el("button", "b3d-resize-handle", "⤢");
    s.resizeHandle.type = "button";
    s.resizeHandle.title = "Trascina per ingrandire/ridurre pedina o oggetto scelto";
    s.resizeHandle.setAttribute("aria-label", s.resizeHandle.title);
    s.resizeHandle.style.cssText = "position:absolute;width:30px;height:30px;border-radius:50%;border:2px solid var(--ember,#c14e12);background:rgba(24,17,10,.85);color:#f6e8cb;cursor:nwse-resize;z-index:6;display:none;touch-action:none";
    container.appendChild(s.resizeHandle);
    s.resizeHandle.addEventListener("pointerdown", function (e) {
      if (s.audience !== "dm") return;
      e.preventDefault(); e.stopPropagation();
      try { s.resizeHandle.setPointerCapture(e.pointerId); } catch (err) {}
      s.handleDrag = { id: e.pointerId, x: e.clientX, y: e.clientY };
    });
    s.resizeHandle.addEventListener("pointermove", function (e) {
      var d = s.handleDrag;
      if (!d || d.id !== e.pointerId) return;
      var delta = (e.clientX - d.x) + (e.clientY - d.y);
      d.x = e.clientX; d.y = e.clientY;
      resizeSelected(s, Math.exp(delta * 0.006), false);
    });
    ["pointerup","pointercancel"].forEach(function (ev) {
      s.resizeHandle.addEventListener(ev, function (e) {
        if (s.handleDrag && s.handleDrag.id === e.pointerId) {
          s.handleDrag = null; resizeSelected(s, 1, true);
        }
      });
    });
    s.help = el("div", "b3d-help");
    s.help.innerHTML =
      "<h3>Controlli mappa 3D</h3><ul>" +
      "<li><b>Trascina sul vuoto</b> (tasto sinistro o un dito): ruota la vista</li>" +
      "<li><b>Pedina / oggetto</b>: clic o tocco per selezionare e trascinare" +
      (audience === "dm" ? "; in Costruisci trascini gli oggetti piazzati" : "") +
      ". Con una pedina selezionata, un <b>clic sinistro</b> sulla mappa la sposta lì (Maiusc inverte l'aggancio)</li>" +
      "<li><b>Tasto destro</b>, <b>tasto centrale</b> o <b>Maiusc + sinistro</b> trascina: sposta la vista</li>" +
      "<li><b>Due dita</b>: sposta la vista e pizzica per lo zoom</li>" +
      "<li><b>Rotella / pizzico</b>: zoom verso il cursore / tra le dita · pulsanti <b>− / +</b> nella barra</li>" +
      "<li><b>Doppio clic</b>: centra la vista lì</li>" +
      (audience === "dm"
        ? "<li><b>Porta</b>: clic/tocco la apre o la chiude; in Costruisci si aggancia ai muri</li>" +
          "<li><b>Scala</b>: clic/tocco passa al piano collegato, se la mappa è a piani</li>" : "") +
      "<li><b>W A S D / frecce</b>: muovi la vista (tieni premuto) · " +
      "<b>Spazio</b>: reset vista</li>" +
      "<li><b>Q / E</b>: ruota vista · <b>F</b>: vista più bassa · <b>R</b>: ruota pedina 15° (Maiusc+R indietro) · <b>Alt+rotella</b>: ridimensiona · <b>Alt+trascina pedina</b>: ruotala</li>" +
      "<li><b>+ / −</b>: zoom · <b>1</b> Alto · <b>2</b> Iso · " +
      "<b>3</b> Bassa · <b>0</b> Reset</li>" +
      "<li><b>G</b>: aggancia al quadretto on/off (Maiusc inverte al volo)</li>" +
      (audience === "dm"
        ? "<li><b>B</b>: costruisci · <b>T</b>: ruota oggetto · " +
          "<b>Ctrl+D</b>: duplica · <b>Canc</b>: elimina · " +
          "<b>Esc</b>: annulla</li>"
        : "") +
      "<li><b>H</b>: questo aiuto</li></ul>" +
      "<p>Se il 3D va a scatti, imposta <b>Qualità: Bassa</b> " +
      "(su monitor 5K l'Auto riduce da sola la risoluzione).</p>";
    container.appendChild(s.help);
    [s.bar, s.panel, s.buildPanel, s.help].forEach(function (n) {
      ["pointerdown", "pointerup", "click", "wheel"].forEach(
        function (ev) {
          n.addEventListener(ev, function (e) {
            e.stopPropagation();
          });
        });
    });
    s.btn2d.addEventListener("click", function () { setMode("2d"); });
    s.btn3d.addEventListener("click", function () { setMode("3d"); });
    s.selModel.addEventListener("change", function () {
      setOverride(s, { model: s.selModel.value || null });
    });
    s.inpColor.addEventListener("input", function () {
      setOverride(s, { color: s.inpColor.value });
    });
    s.selWeapon.addEventListener("change", function () {
      setOverride(s, { weapon: s.selWeapon.value });
    });
    s.selOffhand.addEventListener("change", function () {
      setOverride(s, { offhand: s.selOffhand.value });
    });
    COLOR_PARTS.forEach(function (cp) {
      var pc = s.partColors[cp[0]];
      pc.input.addEventListener("input", function () {
        var patch = { colors: {} };
        patch.colors[cp[0]] = pc.input.value;
        setOverride(s, patch);
      });
      pc.clear.addEventListener("click", function () {
        var patch = { colors: {} };
        patch.colors[cp[0]] = null;
        setOverride(s, patch);
      });
    });
    s.btnReset.addEventListener("click", function () {
      clearOverride(s);
    });
    bindKeys(s);
    if (typeof ResizeObserver !== "undefined") {
      s.ro = new ResizeObserver(function () { resizeSurface(s); });
      s.ro.observe(container);
    }
    surfaces.push(s);
    applyMode(s);
    updateBuildUI(s);
    return s;
  }
  function disposeSurface(s) {
    if (s.ro) s.ro.disconnect();
    if (s.previewRenderer) {
      try { s.previewRenderer.dispose(); } catch (e) {}
      s.previewRenderer = null;
    }
    if (s.renderer) {
      try { s.renderer.dispose(); } catch (e) {}
      if (s.renderer.domElement.parentNode)
        s.renderer.domElement.parentNode.removeChild(
          s.renderer.domElement);
    }
    [s.wrap, s.bar, s.panel, s.hint, s.buildPanel, s.help]
      .forEach(function (n) {
      if (n.parentNode) n.parentNode.removeChild(n);
    });
    surfaces = surfaces.filter(function (x) { return x !== s; });
  }
  function discoverSurfaces() {
    var wanted = [];
    if (!G.__BRACIERE_PLAYER_MODE__) {
      var vp = document.querySelector("#mapViewport");
      if (vp) wanted.push({ id: "dm", audience: "dm", container: vp,
                            getData: dmData });
      var prev = document.querySelector("#playerPreview .player-map");
      if (prev) wanted.push({
        id: "anteprima", audience: "giocatori", container: prev,
        getData: function () {
          var snap = (G.previewScreen && G.previewScreen.snapshot) ||
            (typeof G.buildPlayerSnapshot === "function"
              ? G.buildPlayerSnapshot() : null);
          return snapshotData(snap);
        } });
    }
    var pw = document.querySelector("#playerWindow .player-map");
    if (pw) {
      var joinScreen = G.joinState && G.joinState.screen;
      if (joinScreen && joinScreen.mapEl === pw) {
        wanted.push({ id: "sessione", audience: "giocatori",
          container: pw,
          getData: function () {
            return snapshotData(G.joinState.lastSnap);
          } });
      } else if (G.__BRACIERE_PLAYER_MODE__) {
        wanted.push({ id: "finestra", audience: "giocatori",
          container: pw,
          getData: function () {
            var snap = (G.playerWindowScreen &&
                        G.playerWindowScreen.snapshot) ||
                       storedSnapshot();
            return snapshotData(snap);
          } });
      }
    }
    /* rimuovi superfici sparite o sostituite (buildPlayerScreen
       ricrea .player-map: il vecchio overlay va buttato) */
    surfaces.slice().forEach(function (s) {
      var still = wanted.some(function (w) {
        return w.id === s.id && w.container === s.container;
      });
      if (!still || !document.contains(s.container))
        disposeSurface(s);
    });
    wanted.forEach(function (w) {
      var exists = surfaces.some(function (s) {
        return s.id === w.id && s.container === w.container;
      });
      if (!exists)
        mountSurface(w.id, w.audience, w.container, w.getData);
    });
  }
  function surfaceVisible(s) {
    return !!(s.container.getClientRects &&
              s.container.getClientRects().length &&
              s.container.clientWidth > 40 &&
              s.container.clientHeight > 40);
  }
  function surfaceActive(s) {
    if (prefs.mode !== "3d" || s.failed) return false;
    if (s.id === "dm" && document.body.classList.contains("editing"))
      return false; /* editor mappe: serve il 2D */
    return true;
  }
  function applyMode(s) {
    var active = surfaceActive(s);
    var ok = checkWebGL();
    s.wrap.classList.toggle("on", active && ok);
    /* personalizzazione pedina: decide solo il DM */
    s.panel.classList.toggle("on",
      active && ok && s.audience === "dm" &&
      !G.__BRACIERE_PLAYER_MODE__);
    s.hint.classList.toggle("on", active && ok);
    (s.barExtra || []).forEach(function (n) {
      n.style.display = active && ok ? "" : "none";
    });
    s.buildPanel.classList.toggle("on",
      !!(active && ok && s.build.on && s.audience === "dm"));
    if (!(active && ok)) s.help.classList.remove("on");
    if (s.btnBuild)
      s.btnBuild.setAttribute("aria-pressed",
        s.build.on ? "true" : "false");
    if (s.btnSnap)
      s.btnSnap.setAttribute("aria-pressed",
        prefs.snap ? "true" : "false");
    if (s.selQuality && document.activeElement !== s.selQuality)
      s.selQuality.value = prefs.quality;
    s.btn2d.setAttribute("aria-pressed",
      prefs.mode === "2d" ? "true" : "false");
    s.btn3d.setAttribute("aria-pressed",
      prefs.mode === "3d" ? "true" : "false");
    s.btn3d.disabled = !ok;
    s.btn3d.title = !ok
      ? "3D non disponibile su questo dispositivo: resto in 2D"
      : (s.id === "dm" &&
         document.body.classList.contains("editing"))
        ? "Editor mappa attivo: resto in 2D finché non finisci, " +
          "poi la vista 3D si attiva da sola"
        : "Vista mappa tridimensionale";
    if (prefs.mode === "3d" && !ok)
      s.panelStatus.textContent =
        "3D non disponibile (WebGL assente): vista 2D attiva.";
    if (active && ok) {
      if (ensureRenderer(s)) {
        syncSurface(s, true);
        resizeSurface(s);
      }
    }
    s.dirty = true;
  }
  function setMode(mode) {
    prefs.mode = mode === "3d" && checkWebGL() ? "3d" : "2d";
    savePrefs();
    surfaces.forEach(applyMode);
  }
  function fitSurface(s) { applyPreset(s, "reset", true); }
  /* Preset vista animati (Alto/Iso/Bassa/Reset): la camera mostrata
     insegue la destinazione con smorzamento, niente salti secchi. */
  function applyPreset(s, name, instantIfFirst) {
    var data = s.data || s.getData();
    var aspect = s.container.clientWidth /
      Math.max(1, s.container.clientHeight);
    var dist = data ? fitDistance(data.map, data.grid, aspect) : 26;
    s.goal = presetCam(name, dist, s.goal.az);
    s.vel = { az: 0, pol: 0, tx: 0, tz: 0 };
    if (instantIfFirst && !s.camFitted)
      s.cam = { az: s.goal.az, pol: s.goal.pol, dist: s.goal.dist,
                tx: s.goal.tx, tz: s.goal.tz };
    s.camFitted = true;
    rememberCamera(s);
    s.dirty = true;
  }
  /* 4.2: zoom da pulsanti/tastiera (fattore <1 avvicina). */
  function zoomCamera(s, factor) {
    if (!s || !s.goal) return;
    applyZoom(s.goal, factor);
    s.vel = { az: 0, pol: 0, tx: 0, tz: 0 };
    rememberCamera(s);
    s.dirty = true;
  }
  function rememberCamera(s) {
    prefs.cameras[s.id] = { az: s.goal.az, pol: s.goal.pol,
      dist: s.goal.dist, tx: s.goal.tx, tz: s.goal.tz };
    savePrefs();
  }
  function setQuality(q) {
    if (QUALITIES.indexOf(q) < 0) return;
    prefs.quality = q;
    savePrefs();
    surfaces.forEach(function (x) {
      if (x.selQuality) x.selQuality.value = q;
      applyQuality(x);
      x.dirty = true;
    });
  }
  function toggleSnap() {
    prefs.snap = !prefs.snap;
    savePrefs();
    surfaces.forEach(function (x) {
      if (x.btnSnap)
        x.btnSnap.setAttribute("aria-pressed",
          prefs.snap ? "true" : "false");
      x.dirty = true;
    });
  }
  /* Applica il livello qualità: tetto pixel (cruciale a 5K), ombre,
     FPS massimo, anisotropia texture. L'antialiasing si decide alla
     creazione del renderer (qualità Bassa = spento). */
  function applyQuality(s) {
    if (!s.renderer) return;
    var w = s.container.clientWidth || 1280;
    var h = s.container.clientHeight || 720;
    var q = qualitySettings(prefs.quality,
      window.devicePixelRatio || 1, w, h, s.autoLevel);
    s.qualityName = q.name;
    s.fpsCap = prefs.quality === "auto" ? Math.max(q.fps, 60) : q.fps;
    s.aniso = q.aniso;
    s.shadowsOn = q.shadows;
    s.renderer.setPixelRatio(q.pixelRatio);
    if (s.sun) {
      var heavy = Object.keys(s.tokenNodes).length > 48;
      s.sun.castShadow = q.shadows && !heavy;
      if (s.sun.shadow.mapSize.x !== q.shadowSize) {
        s.sun.shadow.mapSize.set(q.shadowSize, q.shadowSize);
        if (s.sun.shadow.map) {
          s.sun.shadow.map.dispose();
          s.sun.shadow.map = null;
        }
      }
    }
    s.dirty = true;
  }
  var lookPublishTimer = null;
  function entityForKey(key) {
    var st = G.state;
    if (!st || !key) return null;
    var parts = String(key).split(":");
    var id = parts.slice(1).join(":");
    var list = parts[0] === "char" ? (st.characters || [])
             : parts[0] === "creature" ? (st.creatures || []) : null;
    if (!list) return null;
    for (var i = 0; i < list.length; i++)
      if (list[i] && list[i].id === id) return list[i];
    return null;
  }
  function mergedLook(key, rawLook) {
    /* DM: campagna + vecchia personalizzazione locale (migrazione).
       Giocatori: solo aspetto sanificato ricevuto dal DM. */
    var out = lookOverride(rawLook);
    if (!G.__BRACIERE_PLAYER_MODE__) {
      var local = lookOverride((prefs.overrides || {})[key]);
      Object.keys(local).forEach(function (k) {
        if (k === "colors") {
          out.colors = Object.assign({}, out.colors || {}, local.colors);
        } else out[k] = local[k];
      });
    }
    return out;
  }
  function persistLook(s) {
    if (G.__BRACIERE_PLAYER_MODE__ || !s || s.audience !== "dm") return;
    var entity = entityForKey(s.selectedKey);
    if (entity) {
      var look = mergedLook(s.selectedKey, entity.look3d);
      if (Object.keys(look).length) entity.look3d = look;
      else delete entity.look3d;
    }
    if (G.save) G.save();
    clearTimeout(lookPublishTimer);
    lookPublishTimer = setTimeout(function () {
      if (G.publishPlayerSnapshot) G.publishPlayerSnapshot(true);
    }, 220);
  }
  function setOverride(s, patch) {
    if (!s.selectedKey || s.audience !== "dm" || G.__BRACIERE_PLAYER_MODE__)
      return;
    var entity = entityForKey(s.selectedKey);
    var o = mergedLook(s.selectedKey,
                       entity ? entity.look3d : null);
    if ("model" in patch) {
      if (patch.model) o.model = patch.model; else delete o.model;
    }
    if ("color" in patch) o.color = cleanColor(patch.color);
    if ("weapon" in patch) {
      if (patch.weapon && patch.weapon !== "predefinita")
        o.weapon = patch.weapon;
      else delete o.weapon;
    }
    if ("offhand" in patch) {
      if (patch.offhand && patch.offhand !== "predefinita")
        o.offhand = patch.offhand;
      else delete o.offhand;
    }
    if (patch.colors) {
      o.colors = o.colors || {};
      Object.keys(patch.colors).forEach(function (k) {
        if (patch.colors[k]) o.colors[k] = cleanColor(patch.colors[k]);
        else delete o.colors[k];
      });
      if (!Object.keys(o.colors).length) delete o.colors;
    }
    o = lookOverride(o);
    if (Object.keys(o).length) prefs.overrides[s.selectedKey] = o;
    else delete prefs.overrides[s.selectedKey];
    if (entity) {
      if (Object.keys(o).length) entity.look3d = o;
      else delete entity.look3d;
    }
    savePrefs();
    persistLook(s);
    s.sigTokens = ""; syncSurface(s, true);
  }
  function clearOverride(s) {
    if (!s.selectedKey || s.audience !== "dm" || G.__BRACIERE_PLAYER_MODE__)
      return;
    delete prefs.overrides[s.selectedKey];
    var entity = entityForKey(s.selectedKey);
    if (entity) delete entity.look3d;
    savePrefs();
    persistLook(s);
    s.sigTokens = ""; syncSurface(s, true);
  }

  /* ================= renderer / scena ================= */
  function ensureRenderer(s) {
    if (s.renderer) return true;
    if (!checkWebGL()) { s.failed = true; return false; }
    var T = G.THREE;
    try {
      s.renderer = new T.WebGLRenderer({
        /* Bassa: niente MSAA, si guadagna molto su GPU modeste */
        antialias: prefs.quality !== "bassa",
        alpha: false, powerPreference: "high-performance" });
    } catch (e) {
      s.failed = true;
      s.panelStatus.textContent =
        "3D non disponibile (WebGL assente): vista 2D attiva.";
      setMode("2d");
      return false;
    }
    s.renderer.shadowMap.enabled = true;
    s.renderer.shadowMap.type = T.PCFShadowMap; /* più leggero del soft */
    if (T.SRGBColorSpace)
      s.renderer.outputColorSpace = T.SRGBColorSpace;
    s.renderer.toneMapping = T.ACESFilmicToneMapping;
    s.renderer.toneMappingExposure = 1.05;
    var canvas = s.renderer.domElement;
    canvas.tabIndex = 0;
    canvas.setAttribute("role", "application");
    canvas.setAttribute("aria-label",
      "Mappa 3D interattiva. Trascina sul vuoto per ruotare, tasto destro, " +
      "centrale o Maiusc per spostare la vista, rotella o pizzico per lo zoom " +
      "verso il cursore, frecce e Q E R F per la vista, 1 2 3 0 per i preset, " +
      "H per l'aiuto.");
    s.wrap.appendChild(canvas);
    canvas.addEventListener("webglcontextlost", function (e) {
      e.preventDefault();
      s.failed = true;
      setMode("2d");
    });
    bindPointer(s, canvas);
    s.scene = new T.Scene();
    s.scene.background = new T.Color("#171008");
    s.scene.fog = new T.FogExp2(0x171008, 0.0045);
    s.camera = new T.PerspectiveCamera(46, 1.4, 0.1, 400);
    s.scene.add(new T.HemisphereLight(0xfff2dd, 0x3a2412, 0.85));
    s.sun = new T.DirectionalLight(0xffe3ba, 2.2);
    s.sun.position.set(14, 22, 8);
    s.sun.castShadow = true;
    s.sun.shadow.mapSize.set(1024, 1024);
    s.scene.add(s.sun);
    var warm = new T.PointLight(0xff8a3c, 60, 60, 1.8);
    warm.position.set(0, 7, 0);
    s.scene.add(warm);
    s.staticGroup = new T.Group();
    s.tokenGroup = new T.Group();
    s.scene.add(s.staticGroup);
    s.scene.add(s.tokenGroup);
    s.ring = new T.Mesh(unitGeos().torus,
      mat("#ffb042", { emissive: "#a85a00" }));
    s.ring.rotation.x = Math.PI / 2;
    s.ring.scale.set(0.95, 0.95, 0.95);
    s.ring.position.y = 0.09;
    s.ring.visible = false;
    s.scene.add(s.ring);
    /* anello oggetto di costruzione selezionato + aggancio pedina */
    s.buildRing = new T.Mesh(unitGeos().torus,
      mat("#7fd4ff", { emissive: "#1a5a7a" }));
    s.buildRing.rotation.x = Math.PI / 2;
    s.buildRing.position.y = 0.1;
    s.buildRing.visible = false;
    s.scene.add(s.buildRing);
    s.dragRing = new T.Mesh(unitGeos().torus,
      mat("#a8e063", { emissive: "#3a6b12" }));
    s.dragRing.rotation.x = Math.PI / 2;
    s.dragRing.scale.set(0.9, 0.9, 0.9);
    s.dragRing.position.y = 0.1;
    s.dragRing.visible = false;
    s.scene.add(s.dragRing);
    s.previewGroup = new T.Group();
    s.previewGroup.visible = false;
    s.scene.add(s.previewGroup);
    applyQuality(s);
    return true;
  }
  function resizeSurface(s) {
    if (!s.renderer || !surfaceVisible(s)) return;
    var w = s.container.clientWidth, h = s.container.clientHeight;
    applyQuality(s); /* il tetto pixel dipende dalla dimensione */
    s.renderer.setSize(w, h, false);
    s.camera.aspect = w / Math.max(1, h);
    s.camera.updateProjectionMatrix();
    s.dirty = true;
  }
  var _hitMat = null;
  function hitMaterial() {
    if (!_hitMat) {
      var T = G.THREE;
      _hitMat = new T.MeshBasicMaterial({ transparent: true,
        opacity: 0, depthWrite: false, colorWrite: false });
    }
    return _hitMat;
  }
  function disposeGroup(group) {
    if (!group) return;
    group.traverse(function (o) {
      if (o.isInstancedMesh && o.dispose) o.dispose();
      if (o.userData && o.userData.ownedGeo && o.geometry)
        o.geometry.dispose();
      if (o.userData && o.userData.ownedMat && o.material) {
        if (o.material.map) o.material.map.dispose();
        o.material.dispose();
      }
      if (o.isSprite && o.material) {
        if (o.material.map) o.material.map.dispose();
        o.material.dispose();
      }
    });
    while (group.children.length)
      group.remove(group.children[0]);
  }
  function textSprite(text, color) {
    var T = G.THREE;
    var c = document.createElement("canvas");
    c.width = 256; c.height = 56;
    var ctx = c.getContext("2d");
    ctx.font = "700 26px Cinzel, Georgia, serif";
    var tw = Math.min(248, ctx.measureText(text).width + 28);
    ctx.fillStyle = "rgba(36,26,16,.86)";
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect((256 - tw) / 2, 6, tw, 44, 12);
    else ctx.rect((256 - tw) / 2, 6, tw, 44);
    ctx.fill();
    ctx.strokeStyle = color || "rgba(216,196,156,.7)";
    ctx.lineWidth = 2.5; ctx.stroke();
    ctx.fillStyle = "#f6e8cb"; ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, 128, 29, 238);
    var tex = new T.CanvasTexture(c);
    if (T.SRGBColorSpace) tex.colorSpace = T.SRGBColorSpace;
    var spr = new T.Sprite(new T.SpriteMaterial({
      map: tex, transparent: true, depthWrite: false }));
    spr.scale.set(1.9, 0.42, 1);
    return spr;
  }

  /* ================= costruzione statica ================= */
  function buildStatic(s, data) {
    var T = G.THREE, U = unitGeos();
    disposeGroup(s.staticGroup);
    s.flames = [];
    var map = data.map, grid = data.grid, cell = cellOf(grid);
    var W = numOr(map.w, 1600) / cell, H = numOr(map.h, 1100) / cell;
    var g = s.staticGroup;
    /* ombra direzionale dimensionata sulla mappa */
    var ext = Math.max(W, H) * 0.75 + 4;
    s.sun.shadow.camera.left = -ext; s.sun.shadow.camera.right = ext;
    s.sun.shadow.camera.top = ext; s.sun.shadow.camera.bottom = -ext;
    s.sun.shadow.camera.far = 80;
    s.sun.shadow.camera.updateProjectionMatrix();
    /* pavimento: immagine mappa come texture se accessibile,
       altrimenti pergamena procedurale */
    var floorMat = new T.MeshStandardMaterial({
      map: parchmentTexture(map, grid), roughness: 0.92 });
    var floor = new T.Mesh(new T.PlaneGeometry(W, H), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    floor.userData = { ownedGeo: true, ownedMat: true };
    g.add(floor);
    if (map.type === "image" && map.image) {
      new T.TextureLoader().load(map.image, function (tex) {
        if (T.SRGBColorSpace) tex.colorSpace = T.SRGBColorSpace;
        tex.anisotropy = Math.min(s.aniso || 4,
          s.renderer.capabilities.getMaxAnisotropy());
        if (floorMat.map) floorMat.map.dispose();
        floorMat.map = tex;
        floorMat.needsUpdate = true;
        s.dirty = true;
      }, undefined, function () {
        s.panelStatus.textContent =
          "Immagine mappa non caricabile in 3D: pavimento neutro.";
      });
    }
    /* bordo tavola */
    var table = new T.Mesh(U.box, mat("#3a2817", { rough: 0.85 }));
    table.scale.set(W + 1.2, 0.35, H + 1.2);
    table.position.y = -0.2;
    table.receiveShadow = true;
    g.add(table);
    /* griglia quadretti */
    if (!grid || grid.on !== false) {
      var step = 1;
      while (W / step > 140 || H / step > 140) step++;
      var pts = [];
      for (var x = -W / 2; x <= W / 2 + 0.001; x += step)
        pts.push(x, 0.062, -H / 2, x, 0.062, H / 2);
      for (var z = -H / 2; z <= H / 2 + 0.001; z += step)
        pts.push(-W / 2, 0.062, z, W / 2, 0.062, z);
      var lg = new T.BufferGeometry();
      lg.setAttribute("position",
        new T.Float32BufferAttribute(pts, 3));
      var lines = new T.LineSegments(lg, new T.LineBasicMaterial({
        color: 0x3c2c18, transparent: true, opacity: 0.4 }));
      lines.userData = { ownedGeo: true, ownedMat: true };
      g.add(lines);
    }
    /* muri/stanze estruse o blocchi decorativi.
       Muri, cappelli e pavimenti sono InstancedMesh: centinaia di
       segmenti = 3 draw call, fondamentale su GPU modeste. */
    var plan = extrudePlan(data);
    var wallMat = mat("#6b543a", { rough: 0.95, flat: true });
    var wallTop = mat("#8a7150", { rough: 0.9, flat: true });
    var wallInstMat = mat("#ffffff", { rough: 0.95, flat: true });
    var wallTopInstMat = mat("#ffffff", { rough: 0.9, flat: true });
    var dummy = new T.Object3D();
    function instancedBoxes(items, material, castShadow, defaultCol) {
      /* items: {x,y,z,sx,sy,sz,ry,col} */
      if (!items.length) return;
      var im = new T.InstancedMesh(U.box, material, items.length);
      items.forEach(function (it, i) {
        dummy.position.set(it.x, it.y, it.z);
        dummy.rotation.set(0, it.ry || 0, 0);
        dummy.scale.set(it.sx, it.sy, it.sz);
        dummy.updateMatrix();
        im.setMatrixAt(i, dummy.matrix);
        /* colore per istanza: va impostato per TUTTE, altrimenti
           le altre restano nere; il materiale è bianco e moltiplica */
        if (defaultCol && im.setColorAt)
          im.setColorAt(i, new T.Color(it.col || defaultCol));
      });
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      im.castShadow = !!castShadow;
      im.receiveShadow = true;
      g.add(im);
    }
    function wallItems(segs) {
      var walls = [], caps = [];
      segs.forEach(function (seg) {
        var a = worldToScene(seg.x1, seg.y1, map, grid);
        var b = worldToScene(seg.x2, seg.y2, map, grid);
        var len = Math.hypot(b.x - a.x, b.z - a.z);
        if (len < 0.02) return;
        var lvl = numOr(seg.lvl, 0);
        var ry = -Math.atan2(b.z - a.z, b.x - a.x);
        walls.push({ x: (a.x + b.x) / 2, y: lvl + seg.h / 2,
                     z: (a.z + b.z) / 2, sx: len + seg.th,
                     sy: seg.h, sz: seg.th, ry: ry,
                     col: seg.col || null });
        caps.push({ x: (a.x + b.x) / 2, y: lvl + seg.h + 0.035,
                    z: (a.z + b.z) / 2, sx: len + seg.th * 1.3,
                    sy: 0.07, sz: seg.th * 1.35, ry: ry,
                    col: seg.col ? shade(seg.col, 1.25) : null });
      });
      return { walls: walls, caps: caps };
    }
    if (plan.decorative) {
      var deco = decorativePlan(map, grid);
      var dw = wallItems(deco.walls);
      instancedBoxes(dw.walls, wallInstMat, true, "#6b543a");
      instancedBoxes(dw.caps, wallTopInstMat, true, "#8a7150");
      deco.pillars.forEach(function (p) {
        var c = worldToScene(p.x, p.y, map, grid);
        var pil = new T.Group();
        part(pil, U.cyl, wallMat, 0, 0.55, 0, 0.55, 1.1, 0.55);
        part(pil, U.box, wallTop, 0, 1.16, 0, 0.72, 0.14, 0.72);
        part(pil, U.box, wallTop, 0, 0.07, 0, 0.72, 0.14, 0.72);
        pil.position.set(c.x, 0, c.z);
        g.add(pil);
      });
    } else {
      /* pavimenti stanza/corridoio (non sopra un'immagine mappa) */
      if (map.type !== "image") {
        var slabs = [];
        plan.floors.forEach(function (f) {
          if (f.kind === "stanza") {
            var c = worldToScene(f.x + f.w / 2, f.y + f.h / 2,
                                 map, grid);
            slabs.push({ x: c.x, y: 0.025, z: c.z,
                         sx: f.w / cell, sy: 0.05, sz: f.h / cell });
          } else {
            var a = worldToScene(f.x1, f.y1, map, grid);
            var b = worldToScene(f.x2, f.y2, map, grid);
            slabs.push({ x: (a.x + b.x) / 2, y: 0.025,
                         z: (a.z + b.z) / 2,
                         sx: Math.hypot(b.x - a.x, b.z - a.z) +
                             f.w / cell,
                         sy: 0.05, sz: f.w / cell,
                         ry: -Math.atan2(b.z - a.z, b.x - a.x) });
          }
        });
        instancedBoxes(slabs, mat("#e0c491", { rough: 0.95 }), false);
      }
      var pw = wallItems(plan.walls);
      instancedBoxes(pw.walls, wallInstMat, true, "#6b543a");
      instancedBoxes(pw.caps, wallTopInstMat, true, "#8a7150");
    }
    /* porte e oggetti editor/costruzione (già filtrati nello
       snapshot giocatori: niente trappole/etichette segrete;
       doppia guardia qui). rot/lvl/col/mat sono i campi 3.2. */
    s.propHits = [];
    s.propGroups = {};
    var objs = ((data.drawing && data.drawing.objects) || [])
      .slice(0, MAX_OBJECTS_3D);
    objs.forEach(function (o) {
      if (s.audience !== "dm" &&
          ((o.type === "oggetto" && o.kind === "trappola") ||
           (o.type === "etichetta" && o.secret))) return;
      var c = worldToScene(o.x || 0, o.y || 0, map, grid);
      var size = clamp((o.size || cell) / cell, 0.4, 3);
      var lvl = clamp(numOr(o.lvl, 0), -1, 8);
      var grp = null;
      if (o.type === "porta" || o.type === "oggetto") {
        var kind = o.type === "porta" ? "porta" : o.kind;
        var tool = buildTool(kind);
        grp = buildProp(kind, o.col || (tool && tool.col),
                        o.mat || (tool && tool.mat),
                        { open: !!o.open });
        var rot = isNum(o.rot) ? o.rot
          : (o.type === "porta" && o.dir === "v" ? 90 : 0);
        grp.rotation.y = -normalizeRot(rot) * Math.PI / 180;
        grp.scale.set(size, size, size);
        (grp.userData.flames || []).forEach(function (f) {
          s.flames.push(f);
        });
      } else if (o.type === "etichetta" && o.text) {
        grp = new T.Group();
        var spr = textSprite(String(o.text).slice(0, 40));
        spr.position.set(0, 1.05, 0);
        grp.add(spr);
      } else {
        return;
      }
      grp.position.set(c.x, lvl, c.z);
      g.add(grp);
      if (o.id) s.propGroups[o.id] = grp;
      /* bersaglio invisibile per selezionare/spostare in costruzione */
      if (s.audience === "dm" && o.id &&
          (o.type === "porta" || o.type === "oggetto")) {
        var hit = new T.Mesh(U.box, hitMaterial());
        var hs = Math.max(size, 0.85);
        if (o.type === "porta") {
          hit.scale.set(hs * 1.15, 1.35, Math.max(.45, hs * .5));
          hit.rotation.y = grp.rotation.y;
        } else hit.scale.set(hs, 1.7, hs);
        hit.position.set(c.x, lvl + 0.72, c.z);
        hit.userData = { objId: o.id };
        g.add(hit);
        s.propHits.push(hit);
      }
    });
    /* nebbia: piano sopra muri/pedine; giocatori opaca, DM velata.
       Le pedine nascoste giocatori non esistono in scena a prescindere. */
    if (data.fog && data.fog.mode === "fog") {
      var fogMat = new T.MeshBasicMaterial({
        map: fogTexture(data.fog, map), transparent: true,
        opacity: s.audience === "dm" ? 0.52 : 0.98,
        depthWrite: false });
      var fogPlane = new T.Mesh(new T.PlaneGeometry(W, H), fogMat);
      fogPlane.rotation.x = -Math.PI / 2;
      fogPlane.position.y = FOG_Y;
      fogPlane.renderOrder = 6;
      fogPlane.userData = { ownedGeo: true, ownedMat: true };
      g.add(fogPlane);
    }
    if (plan.capped)
      s.panelStatus.textContent = "Muri molto numerosi: mostrati i " +
        "primi " + MAX_WALL_SEGMENTS + " segmenti in 3D.";
    s.dirty = true;
  }

  /* ================= pedine in scena ================= */
  function effectiveToken(t, audience) {
    var o = audience === "dm" || !G.__BRACIERE_PLAYER_MODE__
      ? mergedLook(t.key, t.look3d)
      : lookOverride(t.look3d);
    var out = {};
    Object.keys(t).forEach(function (k) { out[k] = t[k]; });
    if (o.model) out.model = o.model;
    if (o.color) out.color = o.color;
    if (o.color2) out.color2 = o.color2;
    if (o.item) out.item = o.item;
    out.look = o;
    out.lookOverride = o;
    return out;
  }
  function syncTokens(s, data) {
    var T = G.THREE;
    if (s.audience === "dm" && !G.__BRACIERE_PLAYER_MODE__ && !s.lookMigrated) {
      s.lookMigrated = true;
      var migrated = false;
      (data.tokens || []).forEach(function (raw) {
        var entity = entityForKey(raw.key);
        if (!entity) return;
        var look = mergedLook(raw.key, entity.look3d);
        if (JSON.stringify(entity.look3d || null) !==
            JSON.stringify(Object.keys(look).length ? look : null)) {
          if (Object.keys(look).length) entity.look3d = look;
          else delete entity.look3d;
          migrated = true;
        }
      });
      if (migrated) {
        if (G.save) G.save();
        clearTimeout(lookPublishTimer);
        lookPublishTimer = setTimeout(function () {
          if (G.publishPlayerSnapshot) G.publishPlayerSnapshot(true);
        }, 220);
      }
    }
    var capped = capTokens(data.tokens, MAX_TOKENS_3D);
    s.omitted = capped.omitted;
    var seen = {};
    capped.kept.forEach(function (raw) {
      var t = effectiveToken(raw, s.audience);
      seen[t.key] = true;
      var node = s.tokenNodes[t.key];
      var sig = [t.model, t.color, t.color2, t.item, t.visible,
                 t.name, t.hp, t.hpMax, t.hpPct, t.hpBand, t.defeated,
                 JSON.stringify(t.look || {})].join("|");
      if (!node) {
        node = { group: new T.Group(), sig: "", token: t };
        node.hit = new T.Mesh(unitGeos().cyl, hitMaterial());
        node.hit.scale.set(0.95, 1.5, 0.95);
        node.hit.position.y = 0.7;
        node.hit.userData = { tokenKey: t.key };
        node.group.add(node.hit);
        s.tokenGroup.add(node.group);
        s.tokenNodes[t.key] = node;
      }
      if (node.sig !== sig) {
        /* ricostruisci modello+etichetta, conserva gruppo e hit */
        node.group.children.slice().forEach(function (ch) {
          if (ch !== node.hit) {
            disposeGroup(ch.isGroup ? ch : (function () {
              var w = new T.Group(); w.add(ch); return w;
            })());
            node.group.remove(ch);
          }
        });
        var model = buildModel(t.model, t.color,
                               t.visible === false, t.look);
        if (t.defeated || (t.hp != null && t.hp <= 0))
          model.rotation.z = Math.PI / 2.4; /* a terra */
        node.group.add(model);
        node.label = labelSprite(t);
        node.group.add(node.label);
        node.sig = sig;
      }
      node.token = t;
      node.group.rotation.y = -(t.rot || 0) * Math.PI / 180;
      var tsc = clamp(t.scalePct || 100, 40, 300) / 100;
      node.group.scale.set(tsc, tsc, tsc);
      if (!(s.drag && s.drag.key === t.key)) {
        var p = worldToScene(t.x, t.y, data.map, data.grid);
        node.group.position.set(p.x, 0, p.z);
      }
    });
    Object.keys(s.tokenNodes).forEach(function (key) {
      if (!seen[key]) {
        var node = s.tokenNodes[key];
        disposeGroup(node.group);
        s.tokenGroup.remove(node.group);
        delete s.tokenNodes[key];
        if (s.selectedKey === key) s.selectedKey = null;
      }
    });
    /* selezione: quella dell'app (DM) o propria (giocatori) */
    var sel = data.tokens.filter(function (t) { return t.selected; })[0];
    if (sel && s.tokenNodes[sel.key]) s.selectedKey = sel.key;
    if (!s.selectedKey || !s.tokenNodes[s.selectedKey]) {
      var first = capped.kept[0];
      s.selectedKey = first ? first.key : null;
    }
    updatePanel(s, data);
    /* ombre: secondo qualità, spente se la scena è pesante */
    var heavy = capped.kept.length > 48;
    if (s.sun) s.sun.castShadow = !!s.shadowsOn && !heavy;
    s.dirty = true;
  }
  /* Anteprima aspetto: renderer minuscolo (208px, DPR 1) creato
     solo quando serve; il modello ruota lentamente nel frame
     principale, nessun loop extra. */
  function updatePreview(s, t) {
    if (!s.previewCanvas) return;
    var sig = t ? [t.model, t.color, JSON.stringify(t.look || {})]
      .join("|") : "";
    if (sig === s.previewSig) return;
    s.previewSig = sig;
    if (!t || !checkWebGL()) {
      if (s.previewGroup) s.previewGroup.visible = false;
      return;
    }
    var T = G.THREE;
    try {
      if (!s.previewRenderer) {
        s.previewRenderer = new T.WebGLRenderer({
          canvas: s.previewCanvas, antialias: true, alpha: true });
        s.previewRenderer.setPixelRatio(1);
        s.previewRenderer.setSize(208, 208, false);
        if (T.SRGBColorSpace)
          s.previewRenderer.outputColorSpace = T.SRGBColorSpace;
        s.previewScene = new T.Scene();
        s.previewCamera = new T.PerspectiveCamera(38, 1, 0.1, 50);
        s.previewCamera.position.set(2.1, 1.7, 3.1);
        s.previewCamera.lookAt(0, 0.62, 0);
        s.previewScene.add(new T.HemisphereLight(0xfff2dd, 0x3a2412,
                                                 1.1));
        var sun = new T.DirectionalLight(0xffe3ba, 2.4);
        sun.position.set(3, 5, 2);
        s.previewScene.add(sun);
        s.previewGroup = new T.Group();
        s.previewScene.add(s.previewGroup);
      }
      disposeGroup(s.previewGroup);
      var m = buildModel(t.model, t.color, false, t.look);
      var ly = modelLabelY(t.model);
      var look = sanitizeLook(t.look);
      var heldTall = { lancia: 2.15, alabarda: 2.15, falce: 2.0,
        bastone: 1.55, spadone: 1.75, arco: 1.55 };
      if (heldTall[look.weapon])
        ly = Math.max(ly, heldTall[look.weapon]);
      if (look.offhand === "scudo-torre") ly = Math.max(ly, 1.35);
      var sc = 1.55 / Math.max(1.1, ly);
      m.scale.multiplyScalar(sc);
      m.position.y = -0.55 * sc;
      s.previewGroup.add(m);
      if (!s.previewGroup.rotation.y) s.previewGroup.rotation.y = 0.55;
      s.previewGroup.visible = true;
      s.dirty = true;
    } catch (e) { /* anteprima opzionale: mai bloccare la mappa */ }
  }
  function renderPreview(s, now) {
    if (!s.previewRenderer || !s.previewGroup ||
        !s.previewGroup.visible || document.hidden) return;
    if (!s.reducedMotion)
      s.previewGroup.rotation.y = now / 1400;
    s.previewRenderer.render(s.previewScene, s.previewCamera);
  }
  function updatePanel(s, data) {
    var node = s.selectedKey && s.tokenNodes[s.selectedKey];
    var t = node ? node.token : null;
    var lookCtrls = [s.selModel, s.inpColor, s.selWeapon,
                     s.selOffhand];
    COLOR_PARTS.forEach(function (cp) {
      lookCtrls.push(s.partColors[cp[0]].input);
      lookCtrls.push(s.partColors[cp[0]].clear);
    });
    if (s.rotRange) {
      var dis = !t || s.audience !== "dm";
      s.rotRange.disabled = dis; s.scaleRange.disabled = dis;
      if (t) {
        if (document.activeElement !== s.rotRange) s.rotRange.value = t.rot || 0;
        if (document.activeElement !== s.scaleRange) s.scaleRange.value = t.scalePct || 100;
        s.rotVal.textContent = Math.round(t.rot || 0) + "°";
        s.scaleVal.textContent = Math.round(t.scalePct || 100) + "%";
      }
    }
    if (!t) {
      s.panelWho.textContent = "Nessuna pedina in mappa";
      lookCtrls.forEach(function (c) { c.disabled = true; });
      s.btnReset.disabled = true;
      updatePreview(s, null);
    } else {
      s.panelWho.textContent = t.name +
        (t.visible === false ? " (nascosta ai giocatori)" : "");
      s.panelWho.title = t.name;
      lookCtrls.forEach(function (c) { c.disabled = false; });
      s.btnReset.disabled = false;
      var o = t.lookOverride || {};
      if (document.activeElement !== s.selModel)
        s.selModel.value = o.model || "";
      if (document.activeElement !== s.inpColor)
        s.inpColor.value = cleanColor(t.color);
      if (document.activeElement !== s.selWeapon)
        s.selWeapon.value =
          sanitizeLook(o).weapon || "predefinita";
      if (document.activeElement !== s.selOffhand)
        s.selOffhand.value =
          sanitizeLook(o).offhand || "predefinita";
      COLOR_PARTS.forEach(function (cp) {
        var pc = s.partColors[cp[0]];
        var val = o.colors && o.colors[cp[0]];
        if (document.activeElement !== pc.input)
          pc.input.value = cleanColor(val, t.color);
        pc.input.style.opacity = val ? "1" : "0.45";
        pc.clear.disabled = !val;
      });
      updatePreview(s, t);
    }
    if (s.omitted > 0)
      s.panelStatus.textContent = "Prestazioni: mostrate " +
        MAX_TOKENS_3D + " pedine su " +
        (MAX_TOKENS_3D + s.omitted) + " in 3D (in 2D ci sono tutte).";
    else if (!/non disponibile|non caricabile|Muri molto/.test(
               s.panelStatus.textContent))
      s.panelStatus.textContent = "";
  }
  function dataSignature(data) {
    var img = data.map && data.map.image || "";
    var stat = hashStr(JSON.stringify([
      data.map && data.map.type, data.map && data.map.seed,
      data.map && data.map.w, data.map && data.map.h,
      img.length + ":" + img.slice(-48),
      data.grid, data.drawing, data.rooms, data.fog]));
    var toks = hashStr(JSON.stringify(data.tokens) +
      JSON.stringify(prefs.overrides));
    return { stat: stat, toks: toks };
  }
  function syncSurface(s, force) {
    if (!s.renderer || !surfaceActive(s)) return;
    var data = s.getData();
    if (!data) return;
    s.data = data;
    if (!s.camFitted) fitSurface(s);
    var sig = dataSignature(data);
    if ((force || sig.stat !== s.sigStatic) && !s.dragObj) {
      buildStatic(s, data);
      s.sigStatic = sig.stat;
      s.sigTokens = ""; /* posizioni da riallineare alla nuova mappa */
    }
    if (force || sig.toks !== s.sigTokens) {
      syncTokens(s, data);
      s.sigTokens = sig.toks;
    } else {
      /* solo posizioni (drag 2D in corso): aggiorna senza rebuild */
      data.tokens.forEach(function (t) {
        var node = s.tokenNodes[t.key];
        if (node && !(s.drag && s.drag.key === t.key)) {
          var p = worldToScene(t.x, t.y, data.map, data.grid);
          node.group.rotation.y = -(t.rot || 0) * Math.PI / 180;
          var tsc2 = clamp(t.scalePct || 100, 40, 300) / 100;
          node.group.scale.set(tsc2, tsc2, tsc2);
          if (node.group.position.x !== p.x ||
              node.group.position.z !== p.z) {
            node.group.position.set(p.x, 0, p.z);
            s.dirty = true;
          }
        }
      });
    }
  }

  /* ================= editor di costruzione 3D (solo DM) =================
     Scrive in state.drawing.objects: gli oggetti si vedono subito
     anche in 2D e nella vista giocatori (trappole escluse lì),
     si salvano nella campagna e l'annulla dell'editor 2D li copre. */
  function buildObjLabel(o) {
    if (!o) return "";
    var t = buildTool(o.type === "porta" ? "porta" : o.kind);
    return t ? t.label : (o.kind || o.type || "Oggetto");
  }
  function selectedBuildObj(s) {
    if (!s.build.selId || !G.state || !G.state.drawing) return null;
    var list = G.state.drawing.objects || [];
    for (var i = 0; i < list.length; i++)
      if (list[i].id === s.build.selId) return list[i];
    return null;
  }
  function pushBuildUndo() {
    try {
      if (typeof G.pushUndo === "function") G.pushUndo();
    } catch (e) {}
  }
  function commitBuild(s, msg) {
    try { if (typeof G.save === "function") G.save(); } catch (e) {}
    try { if (typeof G.drawMap === "function") G.drawMap(); } catch (e) {}
    s.sigStatic = "";
    syncSurface(s, true);
    updateBuildUI(s, msg);
    s.dirty = true;
  }
  function toggleBuild(s) {
    if (s.audience !== "dm") return;
    s.build.on = !s.build.on;
    if (!s.build.on) hidePreview(s);
    applyMode(s);
    updateBuildUI(s);
    rebuildPreview(s);
    s.dirty = true;
  }
  function setBuildTool(s, toolId) {
    var tool = buildTool(toolId);
    if (!tool) return;
    s.build.tool = toolId;
    s.build._styleUndo = false;
    if (tool.col) s.build.col = tool.col;
    if (tool.mat) s.build.mat = tool.mat;
    if (toolId === "seleziona") hidePreview(s);
    updateBuildUI(s);
    rebuildPreview(s);
    s.dirty = true;
  }
  function updateBuildUI(s, msg) {
    if (s.audience !== "dm" || !s.paletteBtns) return;
    var b = s.build, sel = selectedBuildObj(s);
    Object.keys(s.paletteBtns).forEach(function (id) {
      s.paletteBtns[id].setAttribute("aria-pressed",
        id === b.tool ? "true" : "false");
    });
    var lvl = (b.tool === "seleziona" && sel)
      ? numOr(sel.lvl, 0) : b.lvl;
    s.buildLvlVal.textContent = String(lvl).replace(".", ",");
    var rot = (b.tool === "seleziona" && sel)
      ? normalizeRot(sel.rot || (sel.type === "porta" &&
          sel.dir === "v" ? 90 : 0)) : b.rot;
    s.buildRotVal.textContent = rot + "°";
    s.buildScaleVal.textContent = sel
      ? String(Math.round(numOr(sel.size, cellOf(s.data && s.data.grid))))
      : "×" + String(b.scale).replace(".", ",");
    if (s.buildScaleRange) {
      s.buildScaleRange.disabled = !sel;
      if (sel && document.activeElement !== s.buildScaleRange)
        s.buildScaleRange.value = clamp(numOr(sel.size, 50), 16, 300);
    }
    var tool = buildTool(b.tool);
    var col = (b.tool === "seleziona" && sel && sel.col) || b.col ||
      (tool && tool.col) || "#8a7150";
    if (document.activeElement !== s.buildColor)
      s.buildColor.value = cleanColor(col);
    var mt = (b.tool === "seleziona" && sel && sel.mat) || b.mat ||
      (tool && tool.mat) || "legno";
    if (document.activeElement !== s.buildMat)
      s.buildMat.value = MATERIALS[mt] ? mt : "legno";
    s.btnDup.disabled = !sel;
    s.btnDel.disabled = !sel;
    if (s.btnDoor) {
      var isDoor = !!(sel && sel.type === "porta");
      s.btnDoor.disabled = !isDoor;
      s.btnDoor.textContent = isDoor && sel.open ? "Chiudi porta"
                                                  : "Apri porta";
    }
    if (msg) { s.buildStatus.textContent = msg; return; }
    if (b.tool === "seleziona") {
      s.buildStatus.textContent = sel
        ? "Scelto: " + buildObjLabel(sel) +
          (sel.type === "porta"
            ? " — trascinala lungo un muro, O o «Apri porta» per aprirla/chiuderla, T ruota, Canc elimina."
            : " — trascinalo per spostarlo, T ruota, Ctrl+D duplica, Canc elimina. Livello/colore/materiale agiscono su di lui.")
        : "Clicca un oggetto già piazzato per sceglierlo e " +
          "trascinarlo. Trascina il vuoto per ruotare la vista.";
    } else {
      s.buildStatus.textContent = b.tool === "porta"
        ? "Porta: avvicinati a un muro, si aggancia e si orienta da sola (anello verde). Clicca per piazzarla."
        : "Clicca sulla mappa per piazzare: " +
        (tool ? tool.label : "") + " · livello " +
        String(b.lvl).replace(".", ",") + " · T ruota · " +
        "Maiusc inverte l'aggancio · Esc per smettere.";
    }
  }
  function placeBuildAt(s, world) {
    if (!G.state || !G.state.drawing) return;
    var list = G.state.drawing.objects ||
      (G.state.drawing.objects = []);
    if (list.length >= 600) {
      updateBuildUI(s, "Limite oggetti della mappa raggiunto (600).");
      return;
    }
    var cell = cellOf(s.data && s.data.grid);
    var id = (typeof G.uid === "function") ? G.uid()
      : "b3d" + Date.now().toString(36) +
        Math.random().toString(36).slice(2, 8);
    if (s.build.tool === "porta") {
      var existing = list.filter(function(o){
        return o.type === "porta" &&
          Math.hypot(o.x-world.x,o.y-world.y) < cell*.4;
      })[0];
      if (existing) {
        s.build.selId = existing.id;
        updateBuildUI(s, "Porta già presente: scelta. O la apre/chiude, trascinala lungo il muro, Canc la elimina.");
        s.dirty = true;
        return;
      }
    }
    var obj = buildObject(s.build.tool, world.x, world.y,
      { rot: s.build.rot, lvl: s.build.lvl, col: s.build.col,
        mat: s.build.mat, scale: s.build.scale }, cell, id);
    if (!obj) return;
    pushBuildUndo();
    list.push(obj);
    s.build.selId = obj.id;
    s.build._styleUndo = false;
    commitBuild(s, buildObjLabel(obj) + " piazzato" +
      (obj.lvl ? " al livello " + String(obj.lvl).replace(".", ",")
               : "") + ". Clicca per piazzarne un altro, " +
      "«Seleziona / sposta» per muoverlo.");
  }
  function toggleDoorBuild(s) {
    var sel = selectedBuildObj(s);
    if (!sel || sel.type !== "porta") return;
    pushBuildUndo();
    sel.open = !sel.open;
    commitBuild(s, sel.open ? "Porta aperta." : "Porta chiusa.");
  }
  function deleteBuild(s) {
    var sel = selectedBuildObj(s);
    if (!sel) return;
    pushBuildUndo();
    G.state.drawing.objects =
      G.state.drawing.objects.filter(function (o) {
        return o.id !== sel.id;
      });
    s.build.selId = null;
    commitBuild(s, buildObjLabel(sel) + " eliminato.");
  }
  function duplicateBuild(s) {
    var sel = selectedBuildObj(s);
    if (!sel) return;
    var list = G.state.drawing.objects;
    if (list.length >= 600) {
      updateBuildUI(s, "Limite oggetti della mappa raggiunto (600).");
      return;
    }
    var cell = cellOf(s.data && s.data.grid);
    var copy = JSON.parse(JSON.stringify(sel));
    copy.id = (typeof G.uid === "function") ? G.uid()
      : "b3d" + Date.now().toString(36);
    copy.x = Math.round(numOr(copy.x, 0) + cell);
    copy.y = Math.round(numOr(copy.y, 0) + cell);
    if (s.data) {
      var clamped = clampTokenPos(copy.x, copy.y, s.data.map);
      copy.x = Math.round(clamped.x); copy.y = Math.round(clamped.y);
    }
    pushBuildUndo();
    list.push(copy);
    s.build.selId = copy.id;
    commitBuild(s, buildObjLabel(copy) +
      " duplicato: trascinalo dove vuoi.");
  }
  function rotateBuild(s, deg) {
    var sel = selectedBuildObj(s);
    if (s.build.tool === "seleziona" && sel) {
      pushBuildUndo();
      var cur = normalizeRot(sel.rot || (sel.type === "porta" &&
        sel.dir === "v" ? 90 : 0));
      sel.rot = normalizeRot(cur + deg);
      if (sel.type === "porta")
        sel.dir = (sel.rot % 180 === 90) ? "v" : "h";
      commitBuild(s, buildObjLabel(sel) + " ruotato a " +
        sel.rot + "°.");
    } else {
      s.build.rot = normalizeRot(s.build.rot + deg);
      updateBuildUI(s);
      refreshPreviewTransform(s);
      s.dirty = true;
    }
  }
  function stepBuildLevel(s, delta) {
    var sel = selectedBuildObj(s);
    if (s.build.tool === "seleziona" && sel) {
      pushBuildUndo();
      sel.lvl = clamp(Math.round((numOr(sel.lvl, 0) + delta) * 2) / 2,
                      -1, 8);
      if (!sel.lvl) delete sel.lvl;
      commitBuild(s, buildObjLabel(sel) + " al livello " +
        String(numOr(sel.lvl, 0)).replace(".", ",") + ".");
    } else {
      s.build.lvl = clamp(
        Math.round((s.build.lvl + delta) * 2) / 2, -1, 8);
      updateBuildUI(s);
      refreshPreviewTransform(s);
      s.dirty = true;
    }
  }
  function stepBuildScale(s, delta) {
    var sel = selectedBuildObj(s);
    if (s.build.tool === "seleziona" && sel) {
      pushBuildUndo();
      var cell = cellOf(s.data && s.data.grid);
      sel.size = Math.round(clamp(
        numOr(sel.size, cell) * (delta > 0 ? 1.25 : 0.8), 16, 300));
      commitBuild(s, buildObjLabel(sel) + " ridimensionato.");
    } else {
      s.build.scale = clamp(
        Math.round((s.build.scale + delta) * 4) / 4, 0.5, 3);
      updateBuildUI(s);
      refreshPreviewTransform(s);
      s.dirty = true;
    }
  }
  function applyBuildStyle(s) {
    var sel = selectedBuildObj(s);
    if (s.build.tool !== "seleziona" || !sel) return;
    if (!s.build._styleUndo) {
      pushBuildUndo();
      s.build._styleUndo = true;
    }
    if (s.build.col) sel.col = cleanColor(s.build.col);
    if (s.build.mat && MATERIALS[s.build.mat]) sel.mat = s.build.mat;
    /* il selettore colore spara molti eventi: ricostruisci una
       volta sola quando l'utente si ferma */
    clearTimeout(s.build._styleTimer);
    s.build._styleTimer = setTimeout(function () {
      commitBuild(s, buildObjLabel(sel) + " aggiornato.");
    }, 140);
  }
  /* Anteprima semitrasparente che segue il cursore (verde = si può
     piazzare, rossa = fuori mappa). */
  function rebuildPreview(s) {
    if (!s.previewGroup) return;
    var b = s.build;
    var tool = buildTool(b.tool);
    if (!b.on || !tool || !tool.type) { hidePreview(s); return; }
    var key = [b.tool, b.col || tool.col, b.mat || tool.mat].join("|");
    if (key === b.previewKey && b.preview) {
      refreshPreviewTransform(s);
      return;
    }
    b.previewKey = key;
    disposeGroup(s.previewGroup);
    var kind = tool.type === "porta" ? "porta" : tool.kind;
    b.preview = buildProp(kind, b.col || tool.col,
                          b.mat || tool.mat, { ghost: true });
    s.previewGroup.add(b.preview);
    var T = G.THREE;
    b.previewRing = new T.Mesh(unitGeos().torus,
      mat("#a8e063", { emissive: "#3a6b12" }));
    b.previewRing.rotation.x = Math.PI / 2;
    b.previewRing.position.y = 0.1;
    s.previewGroup.add(b.previewRing);
    refreshPreviewTransform(s);
  }
  function refreshPreviewTransform(s) {
    var b = s.build;
    if (!s.previewGroup || !b.preview) return;
    if (b.previewPos && s.data) {
      var p = worldToScene(b.previewPos.x, b.previewPos.y,
                           s.data.map, s.data.grid);
      s.previewGroup.position.set(p.x, b.lvl, p.z);
      s.previewGroup.rotation.y = -b.rot * Math.PI / 180;
      s.previewGroup.scale.set(b.scale, b.scale, b.scale);
      if (b.previewRing)
        b.previewRing.material = !b.previewValid
          ? mat("#ff6b4a", { emissive: "#7a1a08" })
          : (b.tool === "porta" && !b.previewOnWall
             ? mat("#ffb042", { emissive: "#7a4a08" })
             : mat("#a8e063", { emissive: "#3a6b12" }));
      s.previewGroup.visible = true;
    } else {
      s.previewGroup.visible = false;
    }
    s.dirty = true;
  }
  function hidePreview(s) {
    if (s.previewGroup) s.previewGroup.visible = false;
    s.build.previewPos = null;
    s.dirty = true;
  }
  function updatePreviewAt(s, world, shiftKey) {
    if (!s.build.on || s.build.tool === "seleziona" || !s.data) {
      hidePreview(s);
      return;
    }
    var snapped;
    if (s.build.tool === "porta") {
      var placed = snapDoorPlacement(world.x, world.y, s.data,
        prefs.snap !== !!shiftKey, s.build.rot, null);
      snapped = { x: placed.x, y: placed.y };
      s.build.rot = placed.rot;
      s.build.previewOnWall = placed.onWall;
      if (s.buildRotVal) s.buildRotVal.textContent = placed.rot + "°";
      if (s.buildStatus)
        s.buildStatus.textContent = placed.onWall
          ? "Porta agganciata al muro: clicca per piazzarla."
          : "Nessun muro vicino: avvicinati a un muro, oppure clicca per una porta libera (T ruota).";
    } else {
      snapped = snapWorld(world.x, world.y, s.data.grid,
                          prefs.snap, shiftKey);
      s.build.previewOnWall = false;
    }
    var map = s.data.map;
    s.build.previewPos = snapped;
    s.build.previewValid =
      snapped.x >= 0 && snapped.y >= 0 &&
      snapped.x <= numOr(map.w, 1600) &&
      snapped.y <= numOr(map.h, 1100);
    rebuildPreview(s);
    refreshPreviewTransform(s);
  }

  /* ================= interazione ================= */
  function selectToken(s, key, propagate) {
    if (!s.tokenNodes[key]) return;
    s.selectedKey = key;
    var t = s.tokenNodes[key].token;
    if (propagate && s.audience === "dm") {
      try {
        if (t.kind === "char" &&
            typeof G.selectCharacter === "function")
          G.selectCharacter(t.id, false);
        else {
          G.selectedTokenRef = { kind: "creature", id: t.id };
          if (typeof G.renderTokens === "function") G.renderTokens();
        }
      } catch (e) {}
    }
    if (s.data) updatePanel(s, s.data);
    s.dirty = true;
  }
  function draggable(s, t) {
    if (s.audience === "dm") return true;
    return s.id === "sessione" && t.own && t.canMove;
  }
  function writeTokenPos(s, t, wx, wy, final) {
    var data = s.data;
    var pos = clampTokenPos(wx, wy, data.map);
    var node = s.tokenNodes[t.key];
    if (node) {
      var p = worldToScene(pos.x, pos.y, data.map, data.grid);
      node.group.position.set(p.x, 0, p.z);
    }
    t.x = pos.x; t.y = pos.y;
    if (s.audience === "dm") {
      var list = t.kind === "creature" ? G.state.creatures
                                       : G.state.characters;
      var ent = (list || []).filter(function (x) {
        return x.id === t.id;
      })[0];
      if (ent) {
        ent.token = ent.token || {};
        ent.token.x = pos.x; ent.token.y = pos.y;
      }
      if (typeof G.__braciereTokenMoved === "function") {
        try {
          G.__braciereTokenMoved(t.kind, t.id, pos.x, pos.y, !!final);
        } catch (e) {}
      }
      if (final) {
        if (typeof G.save === "function") G.save();
        if (typeof G.renderTokens === "function") G.renderTokens();
      }
    } else if (s.id === "sessione") {
      var snap = G.joinState && G.joinState.lastSnap;
      if (snap) {
        (snap.tokens || []).forEach(function (st) {
          if (st.id && st.id === t.id) { st.x = pos.x; st.y = pos.y; }
        });
        if (G.joinState.screen) {
          G.joinState.screen.ownOverride =
            { x: pos.x, y: pos.y, until: Date.now() + 2500 };
          if (typeof G.positionPlayerTokens === "function") {
            try { G.positionPlayerTokens(G.joinState.screen); }
            catch (e) {}
          }
        }
      }
      var now = Date.now();
      if ((final || now - (s.lastMoveSent || 0) > 120) &&
          typeof G.joinSendMove === "function") {
        s.lastMoveSent = now;
        try { G.joinSendMove(pos.x, pos.y, !!final); } catch (e) {}
      }
    }
    s.dirty = true;
    return pos;
  }
  function writeTokenTransform(s, t, rot, scalePct, final) {
    if (s.audience !== "dm" || !t) return;
    if (isNum(rot)) t.rot = ((Math.round(rot) % 360) + 360) % 360;
    if (isNum(scalePct)) t.scalePct = clamp(Math.round(scalePct), 40, 300);
    var node = s.tokenNodes[t.key];
    if (node) {
      node.group.rotation.y = -(t.rot || 0) * Math.PI / 180;
      var sc = clamp(t.scalePct || 100, 40, 300) / 100;
      node.group.scale.set(sc, sc, sc);
    }
    var list = t.kind === "creature" ? G.state.creatures : G.state.characters;
    var ent = (list || []).filter(function (x) { return x.id === t.id; })[0];
    if (ent) { ent.token = ent.token || {};
      ent.token.rot = t.rot || 0; ent.token.scalePct = t.scalePct || 100; }
    if (typeof G.__braciereTokenMoved === "function") {
      try { G.__braciereTokenMoved(t.kind, t.id, t.x, t.y, !!final); } catch (e) {}
    }
    if (typeof G.positionTokens === "function") G.positionTokens();
    if (final && typeof G.save === "function") G.save();
    if (s.data) updatePanel(s, s.data);
    s.dirty = true;
  }
  function resizeSelected(s, factor, final) {
    var selObj = s.build.on ? selectedBuildObj(s) : null;
    if (selObj) {
      var cell = cellOf(s.data && s.data.grid);
      selObj.size = Math.round(clamp(numOr(selObj.size, cell) * factor, 16, 300));
      commitBuild(s, buildObjLabel(selObj) + " ridimensionato (" + selObj.size + ").");
      return true;
    }
    var node = s.selectedKey && s.tokenNodes[s.selectedKey];
    if (node) { writeTokenTransform(s, node.token, null,
      (node.token.scalePct || 100) * factor, final); return true; }
    return false;
  }
  function endDrag(s, cancelled) {
    if (!s.drag) return;
    var drag = s.drag;
    s.drag = null;
    var node = s.tokenNodes[drag.key];
    var t = node && node.token;
    if (node) node.group.position.y = 0;
    if (s.dragRing) s.dragRing.visible = false;
    if (t && drag.moved) {
      if (drag.rotate) writeTokenTransform(s, t, t.rot, t.scalePct, true);
      else if (cancelled) writeTokenPos(s, t, drag.origX, drag.origY, true);
      else writeTokenPos(s, t, t.x, t.y, true);
    }
    s.sigTokens = ""; /* riallinea firma dopo lo spostamento */
    s.dirty = true;
  }
  function cancelDragObj(s) {
    if (!s.dragObj) return;
    var sel = selectedBuildObj(s);
    if (sel && s.dragObj.moved) {
      sel.x = s.dragObj.origX; sel.y = s.dragObj.origY;
      if (s.dragObj.origRot == null) delete sel.rot;
      else sel.rot = s.dragObj.origRot;
      if (s.dragObj.origDir) sel.dir = s.dragObj.origDir;
      commitBuild(s, "Spostamento annullato.");
    }
    s.dragObj = null;
    s.dirty = true;
  }
  function bindPointer(s, canvas) {
    var T = G.THREE;
    function ndc(e) {
      var r = canvas.getBoundingClientRect();
      return { x: ((e.clientX - r.left) / r.width) * 2 - 1,
               y: -((e.clientY - r.top) / r.height) * 2 + 1,
               w: r.width, h: r.height };
    }
    function pick(e, objects) {
      if (!objects.length) return null;
      var p = ndc(e);
      var ray = new T.Raycaster();
      ray.setFromCamera(new T.Vector2(p.x, p.y), s.camera);
      var found = ray.intersectObjects(objects, false);
      return found.length ? found[0].object : null;
    }
    function pickToken(e) {
      var hits = Object.keys(s.tokenNodes).map(function (k) {
        return s.tokenNodes[k].hit;
      });
      var hit = pick(e, hits);
      return hit ? hit.userData.tokenKey : null;
    }
    function pickProp(e) {
      var hit = pick(e, s.propHits || []);
      return hit ? hit.userData.objId : null;
    }
    function floorPoint(e) {
      var p = ndc(e);
      var ray = new T.Raycaster();
      ray.setFromCamera(new T.Vector2(p.x, p.y), s.camera);
      return rayToFloor(ray.ray.origin, ray.ray.direction);
    }
    function floorWorld(e) {
      var fp = floorPoint(e);
      if (!fp || !s.data) return null;
      return sceneToWorld(fp.x, fp.z, s.data.map, s.data.grid);
    }
    function startOrbit(e, pan) {
      s.orbit = { id: e.pointerId, x: e.clientX, y: e.clientY,
                  startX: e.clientX, startY: e.clientY,
                  pan: !!pan, moved: 0, lastT: performance.now(),
                  touch: e.pointerType === "touch" };
      s.vel = { az: 0, pol: 0, tx: 0, tz: 0 };
      canvas.style.cursor = "grabbing";
    }
    function snapFloorWorld(e, shiftKey) {
      var w = floorWorld(e);
      if (!w || !s.data || !s.data.map) return null;
      w = snapWorld(w.x, w.y, s.data.grid, prefs.snap, shiftKey);
      return clampTokenPos(w.x, w.y, s.data.map);
    }
    function moveSelectedTo(e, shiftKey) {
      var selNode = s.selectedKey && s.tokenNodes[s.selectedKey];
      var selTok = selNode && selNode.token;
      if (!selTok || !draggable(s, selTok)) return false;
      var w = snapFloorWorld(e, shiftKey);
      if (!w) return false;
      writeTokenPos(s, selTok, w.x, w.y, true);
      s.sigTokens = "";
      s.dirty = true;
      return true;
    }
    canvas.addEventListener("contextmenu", function (e) {
      e.preventDefault();
    });
    canvas.addEventListener("pointerdown", function (e) {
      canvas.focus();
      if (e.button === 1) e.preventDefault(); /* niente autoscroll */
      /* DM: strumento Ping (o Alt+clic sul vuoto) anche in 3D */
      if (s.audience === "dm" && e.button === 0 && !s.build.on &&
          typeof G.v22DmPingAt === "function" &&
          ((typeof toolMode !== "undefined" && toolMode === "ping") ||
           (e.altKey && !pickToken(e)))) {
        var pingWorld = floorWorld(e);
        if (pingWorld) G.v22DmPingAt({ x: pingWorld.x, y: pingWorld.y });
        e.preventDefault();
        return;
      }
      try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
      s.pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
      var pts = Object.keys(s.pointers);
      if (pts.length === 2) {
        var a = s.pointers[pts[0]], b = s.pointers[pts[1]];
        s.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1,
                    cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
        if (s.drag) endDrag(s, true);
        if (s.dragObj) cancelDragObj(s);
        s.orbit = null;
        s.pendingDoor = null;
        s.pendingStairs = null;
        s.pendingTokenMove = null;
        s.pendingPlace = null;
        hidePreview(s);
        return;
      }
      if (pts.length > 2) return;
      /* Mouse: sinistro = pedine/oggetti, destro = ruota camera,
         centrale = sposta vista. Touch: un dito sul vuoto ruota,
         due dita spostano/pizzicano (gestito sopra). */
      var isTouch = e.pointerType === "touch";
      var cameraButton = e.button === 2 || e.button === 1;
      /* --- costruzione: solo tasto sinistro / tocco --- */
      if (s.build.on && s.audience === "dm" && e.button === 0 &&
          !cameraButton) {
        if (s.build.tool !== "seleziona") {
          var w = floorWorld(e);
          if (w) updatePreviewAt(s, w, e.shiftKey);
          if (s.build.previewValid && s.build.previewPos)
            placeBuildAt(s, s.build.previewPos);
          e.preventDefault();
          return;
        }
        var objId = pickProp(e);
        if (objId) {
          s.build.selId = objId;
          s.build._styleUndo = false;
          var sel = selectedBuildObj(s);
          var fp = floorPoint(e);
          var grp = s.propGroups && s.propGroups[objId];
          s.dragObj = { id: e.pointerId, objId: objId, moved: false,
            undoPushed: false,
            origX: sel ? sel.x : 0, origY: sel ? sel.y : 0,
            origRot: sel ? sel.rot : null,
            origDir: sel ? sel.dir : null,
            dx: (fp && grp) ? grp.position.x - fp.x : 0,
            dz: (fp && grp) ? grp.position.z - fp.z : 0 };
          canvas.style.cursor = "grabbing";
          updateBuildUI(s);
          s.dirty = true;
          e.preventDefault();
          return;
        }
        /* Sinistro sul vuoto in costruzione: deseleziona l'oggetto,
           non muove la camera. Touch sul vuoto: ruota la vista. */
        if (isTouch) startOrbit(e, false);
        else if (s.build.selId) {
          s.build.selId = null;
          updateBuildUI(s);
          s.dirty = true;
        }
        e.preventDefault();
        return;
      }
      /* --- porta/staffa DM fuori costruzione: tocco/clic apre o usa --- */
      if (s.audience === "dm" && !s.build.on && e.button === 0) {
        var propId = pickProp(e);
        var propObj = propId && G.state && G.state.drawing
          ? (G.state.drawing.objects || []).filter(function(o){
              return o.id === propId;
            })[0] : null;
        if (propObj && propObj.type === "porta" && !pickToken(e)) {
          s.pendingDoor = { id:e.pointerId, objId:propId,
                            x:e.clientX, y:e.clientY };
          if (isTouch) startOrbit(e, false);
          e.preventDefault();
          return;
        }
        if (propObj && propObj.type === "oggetto" &&
            propObj.kind === "scala" && propObj.link && !pickToken(e)) {
          s.pendingStairs = { id:e.pointerId, objId:propId,
                              x:e.clientX, y:e.clientY };
          if (isTouch) startOrbit(e, false);
          e.preventDefault();
          return;
        }
      }
      /* --- pedine: sinistro/tocco (Maiusc inverte l'aggancio) --- */
      var key = e.button === 0 ? pickToken(e) : null;
      if (key) {
        selectToken(s, key, true);
        var t = s.tokenNodes[key].token;
        if (draggable(s, t)) {
          var fp2 = floorPoint(e);
          var node = s.tokenNodes[key];
          s.drag = { key: key, id: e.pointerId, moved: false, rotate: !!e.altKey, lastX: e.clientX,
                     startX: e.clientX, startY: e.clientY,
                     origX: t.x, origY: t.y,
                     dx: fp2 ? node.group.position.x - fp2.x : 0,
                     dz: fp2 ? node.group.position.z - fp2.z : 0 };
          canvas.style.cursor = "grabbing";
          e.preventDefault();
          return;
        }
        /* Pedina selezionata ma non muovibile: col mouse il sinistro
           resta selezione e non ruota; col dito si può ruotare. */
        if (!isTouch) { e.preventDefault(); return; }
      }
      /* Camera (stile editor 3D/OrbitControls):
         - sinistro sul vuoto: ruota la vista (anche con una pedina
           selezionata, senza spostarla finché non è un clic secco);
         - destro, centrale o Maiusc+sinistro: sposta la vista;
         - tocco sul vuoto: ruota; due dita: sposta/pizzica. */
      if (e.button === 2 || e.button === 1 ||
          (e.button === 0 && e.shiftKey && !isTouch)) {
        startOrbit(e, true);
      } else if (e.button === 0) {
        if (!isTouch && s.selectedKey && !s.build.on) {
          s.pendingTokenMove = { id: e.pointerId, shiftKey: false };
        }
        startOrbit(e, false);
      }
      e.preventDefault();
    });
    canvas.addEventListener("pointermove", function (e) {      e.preventDefault();
    });
    canvas.addEventListener("pointermove", function (e) {
      if (s.pointers[e.pointerId])
        s.pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
      var pts = Object.keys(s.pointers);
      if (s.pinch && pts.length >= 2) {
        var a = s.pointers[pts[0]], b = s.pointers[pts[1]];
        var d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
        var cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
        /* pizzico: zoom tra le dita + spostamento a due dita */
        zoomAt(s.goal, s.pinch.d / d,
               floorPoint({ clientX: cx, clientY: cy }));
        applyPan(s.goal, cx - s.pinch.cx, cy - s.pinch.cy,
                 canvas.clientHeight);
        s.pinch = { d: d, cx: cx, cy: cy };
        s.vel = { az: 0, pol: 0, tx: 0, tz: 0 };
        s.dirty = true;
        return;
      }
      if (s.dragObj && e.pointerId === s.dragObj.id) {
        var fp = floorPoint(e);
        var sel = selectedBuildObj(s);
        if (fp && sel && s.data) {
          var w = sceneToWorld(fp.x + s.dragObj.dx,
                               fp.z + s.dragObj.dz,
                               s.data.map, s.data.grid);
          var doorPlaced = null;
          if (sel.type === "porta") {
            doorPlaced = snapDoorPlacement(w.x, w.y, s.data,
              prefs.snap !== !!e.shiftKey, sel.rot, sel.id);
            w = { x: doorPlaced.x, y: doorPlaced.y };
          } else {
            w = snapWorld(w.x, w.y, s.data.grid, prefs.snap,
                          e.shiftKey);
          }
          w = clampTokenPos(w.x, w.y, s.data.map);
          if (w.x !== sel.x || w.y !== sel.y ||
              (doorPlaced && doorPlaced.rot !== (sel.rot || 0))) {
            if (!s.dragObj.undoPushed) {
              pushBuildUndo();
              s.dragObj.undoPushed = true;
            }
            sel.x = Math.round(w.x); sel.y = Math.round(w.y);
            if (doorPlaced) {
              sel.rot = doorPlaced.rot; sel.dir = doorPlaced.dir;
            }
            s.dragObj.moved = true;
            var grp = s.propGroups && s.propGroups[sel.id];
            var p = worldToScene(sel.x, sel.y, s.data.map,
                                 s.data.grid);
            if (grp) {
              grp.position.set(p.x, numOr(sel.lvl, 0), p.z);
              if (doorPlaced)
                grp.rotation.y = -doorPlaced.rot * Math.PI / 180;
            }
            (s.propHits || []).forEach(function (hit) {
              if (hit.userData.objId === sel.id) {
                hit.position.set(p.x, numOr(sel.lvl, 0) + 0.72, p.z);
                if (doorPlaced)
                  hit.rotation.y = -doorPlaced.rot * Math.PI / 180;
              }
            });
            s.dirty = true;
          }
        }
        return;
      }
      if (s.drag && e.pointerId === s.drag.id) {
        if (s.drag.rotate) {
          var rt = s.tokenNodes[s.drag.key].token;
          writeTokenTransform(s, rt, (rt.rot || 0) + (e.clientX - s.drag.lastX) * 0.6, null, false);
          s.drag.lastX = e.clientX; s.drag.moved = true;
          return;
        }
        if (!s.drag.moved &&
            Math.hypot(e.clientX - s.drag.startX,
                       e.clientY - s.drag.startY) < 4)
          return; /* clic di selezione, non ancora trascinamento */
        var fp3 = floorPoint(e);
        if (fp3 && s.data) {
          var w3 = sceneToWorld(fp3.x + s.drag.dx,
                                fp3.z + s.drag.dz,
                                s.data.map, s.data.grid);
          w3 = snapWorld(w3.x, w3.y, s.data.grid, prefs.snap,
                         e.shiftKey);
          var t = s.tokenNodes[s.drag.key].token;
          writeTokenPos(s, t, w3.x, w3.y, false);
          s.drag.moved = true;
          var node = s.tokenNodes[s.drag.key];
          if (node) node.group.position.y = 0.12; /* pedina sollevata */
          if (s.dragRing && node) {
            s.dragRing.visible = true;
            s.dragRing.position.x = node.group.position.x;
            s.dragRing.position.z = node.group.position.z;
          }
        }
        return;
      }
      if (s.orbit && e.pointerId === s.orbit.id) {
        var dx = e.clientX - s.orbit.x, dy = e.clientY - s.orbit.y;
        s.orbit.x = e.clientX; s.orbit.y = e.clientY;
        s.orbit.moved += Math.abs(dx) + Math.abs(dy);
        if (s.pendingPlace && s.orbit.moved > 7)
          s.pendingPlace = null; /* era un pan, non un piazzamento */
        var now = performance.now();
        var dt = Math.max(8, now - s.orbit.lastT) / 1000;
        s.orbit.lastT = now;
        if (s.orbit.pan) {
          var tx0 = s.goal.tx, tz0 = s.goal.tz;
          applyPan(s.goal, dx, dy, canvas.clientHeight);
          s.vel.tx = s.vel.tx * 0.35 +
            ((s.goal.tx - tx0) / dt) * 0.65;
          s.vel.tz = s.vel.tz * 0.35 +
            ((s.goal.tz - tz0) / dt) * 0.65;
          s.vel.az = 0; s.vel.pol = 0;
        } else {
          var sens = s.orbit.touch ? 0.0062 : 0.0044;
          var sensY = sens * 0.82;
          applyOrbit(s.goal, -dx * sens, -dy * sensY);
          s.vel.az = clamp(s.vel.az * 0.45 +
            (-dx * sens / dt) * 0.55, -2.6, 2.6);
          s.vel.pol = clamp(s.vel.pol * 0.45 +
            (-dy * sensY / dt) * 0.55, -2.0, 2.0);
          s.vel.tx = 0; s.vel.tz = 0;
        }
        s.dirty = true;
        return;
      }
      /* passaggio del mouse senza pulsanti */
      if (!pts.length) {
        if (s.build.on && s.audience === "dm") {
          var w4 = floorWorld(e);
          if (w4) updatePreviewAt(s, w4, e.shiftKey);
          canvas.style.cursor =
            s.build.tool === "seleziona" ? "default" : "crosshair";
        } else {
          var nowH = performance.now();
          if (nowH - (s.lastHover || 0) > 70) {
            s.lastHover = nowH;
            canvas.style.cursor = (pickToken(e) || (s.build.on &&
              s.audience === "dm" && pickProp(e))) ? "pointer" : "grab";
          }
        }
      }
    });
    function endPointer(e) {
      delete s.pointers[e.pointerId];
      var remaining = Object.keys(s.pointers);
      if (s.pinch && remaining.length < 2) {
        s.pinch = null;
        rememberCamera(s);
        if (remaining.length === 1) {
          /* continua con un dito senza salti */
          var p = s.pointers[remaining[0]];
          s.orbit = { id: Number(remaining[0]), x: p.x, y: p.y, pan: false,
                      moved: 99, lastT: performance.now() };
          s.vel = { az: 0, pol: 0, tx: 0, tz: 0 };
        }
      }
      if (s.pendingDoor && e.pointerId === s.pendingDoor.id) {
        var pd = s.pendingDoor; s.pendingDoor = null;
        if (e.type === "pointerup" &&
            Math.hypot(e.clientX-pd.x, e.clientY-pd.y) < 7 &&
            G.state && G.state.drawing) {
          var pdObj = (G.state.drawing.objects || []).filter(function(o){
            return o.id === pd.objId && o.type === "porta";
          })[0];
          if (pdObj) {
            pushBuildUndo();
            pdObj.open = !pdObj.open;
            s.build.selId = pdObj.id;
            commitBuild(s, pdObj.open ? "Porta aperta." : "Porta chiusa.");
          }
        }
      }
      if (s.pendingStairs && e.pointerId === s.pendingStairs.id) {
        var ps = s.pendingStairs; s.pendingStairs = null;
        if (e.type === "pointerup" &&
            Math.hypot(e.clientX-ps.x, e.clientY-ps.y) < 7 &&
            G.state && G.state.drawing) {
          var stObj = (G.state.drawing.objects || []).filter(function(o){
            return o.id === ps.objId && o.type === "oggetto" &&
              o.kind === "scala";
          })[0];
          if (stObj && typeof G.__braciereUseStairs === "function")
            G.__braciereUseStairs(stObj);
        }
      }
      if (s.pendingTokenMove && e.pointerId === s.pendingTokenMove.id) {
        var pm = s.pendingTokenMove; s.pendingTokenMove = null;
        if (e.type === "pointerup" && s.orbit &&
            s.orbit.moved < 6 && !s.orbit.pan) {
          moveSelectedTo(e, pm.shiftKey);
        }
      }
      if (s.dragObj && e.pointerId === s.dragObj.id) {
        var wasMoved = s.dragObj.moved;
        s.dragObj = null;
        if (wasMoved) commitBuild(s, "Oggetto spostato.");
        else updateBuildUI(s);
      }
      if (s.drag && e.pointerId === s.drag.id)
        endDrag(s, e.type === "pointercancel");
      if (s.pendingPlace && e.pointerId === s.pendingPlace.id) {
        s.pendingPlace = null;
        s.vel = { az: 0, pol: 0, tx: 0, tz: 0 };
        if (s.build.previewValid && s.build.previewPos)
          placeBuildAt(s, s.build.previewPos);
      }
      if (s.orbit && e.pointerId === s.orbit.id) {
        var clickEmpty = s.build.on && s.build.tool === "seleziona" &&
          s.orbit.moved < 5 && !s.orbit.pan;
        if (e.type !== "pointerup") s.pendingTokenMove = null;
        /* inerzia solo se il dito/mouse si muoveva ancora */
        if (performance.now() - s.orbit.lastT > 90 ||
            s.reducedMotion)
          s.vel = { az: 0, pol: 0, tx: 0, tz: 0 };
        s.orbit = null;
        rememberCamera(s);
        if (clickEmpty && s.build.selId) {
          s.build.selId = null;
          updateBuildUI(s);
          s.dirty = true;
        }
      }
      canvas.style.cursor = "default";
    }
    canvas.addEventListener("pointerup", endPointer);
    canvas.addEventListener("pointercancel", endPointer);
    canvas.addEventListener("pointerleave", function () {
      hidePreview(s);
    });
    canvas.addEventListener("dblclick", function (e) {
      var fp = floorPoint(e);
      if (!fp) return;
      s.goal.tx = clamp(fp.x, -CAM.target, CAM.target);
      s.goal.tz = clamp(fp.z, -CAM.target, CAM.target);
      s.vel = { az: 0, pol: 0, tx: 0, tz: 0 };
      rememberCamera(s);
      s.dirty = true;
      e.preventDefault();
    });
    canvas.addEventListener("wheel", function (e) {
      if (e.altKey && s.audience === "dm") {
        e.preventDefault(); e.stopPropagation();
        resizeSelected(s, Math.exp(-e.deltaY * 0.0016), true);
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      var delta = e.deltaY;
      if (e.deltaMode === 1) delta *= 16;
      else if (e.deltaMode === 2) delta *= 400;
      /* rotella: zoom verso il cursore; Ctrl+pizzico trackpad
         arriva come wheel con ctrlKey e va più veloce */
      var factor = e.ctrlKey
        ? Math.exp(clamp(delta, -60, 60) * 0.01)
        : Math.exp(clamp(delta, -240, 240) * 0.0012);
      zoomAt(s.goal, factor, floorPoint(e));
      s.vel = { az: 0, pol: 0, tx: 0, tz: 0 };
      s.dirty = true;
      rememberCamera(s);
    }, { passive: false });
  }
  /* Tastiera sul contenitore (funziona anche dopo un clic sui
     pulsanti della barra), mai mentre si scrive in un campo. */
  function bindKeys(s) {
    s.container.addEventListener("keydown", function (e) {
      if (!surfaceActive(s)) return;
      var tag = (e.target && e.target.tagName) || "";
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") {
        if (e.key === "Escape") e.target.blur();
        return;
      }
      var k = e.key, handled = true, H = s.container.clientHeight;
      var moveKey = k.length === 1 ? k.toLowerCase() : k;
      if (["w","a","s","d","q","e","f","ArrowLeft","ArrowRight",
           "ArrowUp","ArrowDown"].indexOf(moveKey) >= 0 &&
          !e.ctrlKey && !e.metaKey && !e.altKey) {
        s.keys[moveKey] = true;
        e.preventDefault(); e.stopPropagation();
        s.vel = { az: 0, pol: 0, tx: 0, tz: 0 };
        s.dirty = true;
        return;
      }
      if ((k === "r" || k === "R") && s.audience === "dm" && !s.build.on) {
        var rn = s.selectedKey && s.tokenNodes[s.selectedKey];
        if (rn) writeTokenTransform(s, rn.token,
          (rn.token.rot || 0) + (e.shiftKey ? -15 : 15), null, true);
      }
      else if (k === " ") applyPreset(s, "reset");
      else if (k === "ArrowLeft")
        e.shiftKey ? applyPan(s.goal, 48, 0, H)
                   : applyOrbit(s.goal, 0.16, 0);
      else if (k === "ArrowRight")
        e.shiftKey ? applyPan(s.goal, -48, 0, H)
                   : applyOrbit(s.goal, -0.16, 0);
      else if (k === "ArrowUp")
        e.shiftKey ? applyPan(s.goal, 0, 48, H)
                   : applyOrbit(s.goal, 0, -0.11);
      else if (k === "ArrowDown")
        e.shiftKey ? applyPan(s.goal, 0, -48, H)
                   : applyOrbit(s.goal, 0, 0.11);
      else if (k === "q" || k === "Q") applyOrbit(s.goal, 0.22, 0);
      else if (k === "e" || k === "E") applyOrbit(s.goal, -0.22, 0);
      else if (k === "r" || k === "R") applyOrbit(s.goal, 0, -0.14);
      else if (k === "f" || k === "F") applyOrbit(s.goal, 0, 0.14);
      else if (k === "w" || k === "W") applyPan(s.goal, 0, 56, H);
      else if (k === "s" || k === "S") applyPan(s.goal, 0, -56, H);
      else if (k === "a" || k === "A") applyPan(s.goal, 56, 0, H);
      else if (k === "d" && (e.ctrlKey || e.metaKey)) {
        if (s.build.on) duplicateBuild(s); else handled = false;
      }
      else if (k === "d" || k === "D") applyPan(s.goal, -56, 0, H);
      else if (k === "+" || k === "=") applyZoom(s.goal, 0.84);
      else if (k === "-" || k === "_") applyZoom(s.goal, 1.19);
      else if (k === "1") applyPreset(s, "alto");
      else if (k === "2") applyPreset(s, "isometrica");
      else if (k === "3") applyPreset(s, "bassa");
      else if (k === "0") applyPreset(s, "reset");
      else if (k === "g" || k === "G") toggleSnap();
      else if (k === "h" || k === "H") s.help.classList.toggle("on");
      else if ((k === "b" || k === "B") && s.audience === "dm")
        toggleBuild(s);
      else if ((k === "t" || k === "T") && s.build.on)
        rotateBuild(s, e.shiftKey ? -45 : 45);
      else if ((k === "o" || k === "O") && s.build.on)
        toggleDoorBuild(s);
      else if ((k === "Delete" || k === "Backspace") && s.build.on)
        deleteBuild(s);
      else if (k === "Escape") {
        if (s.drag) endDrag(s, true);
        else if (s.dragObj) cancelDragObj(s);
        else if (s.help.classList.contains("on"))
          s.help.classList.remove("on");
        else if (s.build.on && s.build.tool !== "seleziona")
          setBuildTool(s, "seleziona");
        else if (s.build.on) toggleBuild(s);
        else handled = false;
      }
      else handled = false;
      if (handled) {
        e.preventDefault();
        e.stopPropagation();
        s.vel = { az: 0, pol: 0, tx: 0, tz: 0 };
        clampCam(s.goal);
        s.dirty = true;
        rememberCamera(s);
      }
    });
    s.container.addEventListener("keyup", function (e) {
      var mk = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (s.keys[mk]) { delete s.keys[mk]; rememberCamera(s); }
    });
    s.container.addEventListener("focusout", function () {
      s.keys = {};
    });
  }
  /* ================= loop di render + polling ================= */
  /* Smorzamento camera + inerzia: i controlli muovono s.goal, la
     camera mostrata lo insegue; al rilascio la velocità residua
     continua e si spegne da sola. Ritorna true se si muove ancora. */
  function stepCamera(s, dt) {
    var keys = s.keys || {};
    if (Object.keys(keys).length && surfaceActive(s)) {
      var H = s.container.clientHeight || 600;
      var px = dt * 560;
      if (keys.w || keys.ArrowUp) applyPan(s.goal, 0, -px, H);
      if (keys.s || keys.ArrowDown) applyPan(s.goal, 0, px, H);
      if (keys.a || keys.ArrowLeft) applyPan(s.goal, px, 0, H);
      if (keys.d || keys.ArrowRight) applyPan(s.goal, -px, 0, H);
      if (keys.q) applyOrbit(s.goal, dt * 1.55, 0);
      if (keys.e) applyOrbit(s.goal, -dt * 1.55, 0);
      if (keys.f) applyOrbit(s.goal, 0, dt * 1.05);
      clampCam(s.goal);
    }
    var v = s.vel;
    var hasVel = Math.abs(v.az) > 0.001 || Math.abs(v.pol) > 0.001 ||
      Math.abs(v.tx) > 0.01 || Math.abs(v.tz) > 0.01;
    if (hasVel && !s.orbit && !s.pinch && !s.reducedMotion) {
      s.goal.az += v.az * dt;
      s.goal.pol += v.pol * dt;
      s.goal.tx += v.tx * dt;
      s.goal.tz += v.tz * dt;
      clampCam(s.goal);
      var decay = Math.exp(-dt * 4.4);
      v.az *= decay; v.pol *= decay; v.tx *= decay; v.tz *= decay;
    } else if (hasVel && s.reducedMotion) {
      s.vel = { az: 0, pol: 0, tx: 0, tz: 0 };
      hasVel = false;
    }
    var k = s.reducedMotion ? 1 : 1 - Math.exp(-dt * 18);
    var moving = hasVel;
    ["az", "pol", "dist", "tx", "tz"].forEach(function (f) {
      var diff = s.goal[f] - s.cam[f];
      if (Math.abs(diff) > (f === "dist" ? 0.005 : 0.0004)) {
        s.cam[f] += diff * k;
        moving = true;
      } else {
        s.cam[f] = s.goal[f];
      }
    });
    return moving;
  }
  function renderSurface(s, now) {
    if (!s.renderer || !surfaceActive(s) || !surfaceVisible(s) ||
        document.hidden) return;
    var dt = clamp((now - (s.lastFrame || now)) / 1000, 0.001, 0.1);
    s.lastFrame = now;
    var camMoving = stepCamera(s, dt);
    var selNode = s.selectedKey && s.tokenNodes[s.selectedKey];
    var animating = camMoving || !!s.drag || !!s.orbit ||
      Object.keys(s.keys || {}).length > 0 ||
      !!s.pinch || !!s.dragObj || !!selNode ||
      (s.flames.length > 0 && s.cam.dist < 70) ||
      !!(s.previewGroup && s.previewGroup.visible);
    if (!s.dirty && !animating) return;
    /* tetto FPS (qualità Bassa = 30): niente frame sprecati */
    if (now - s.lastRender < 1000 / (s.fpsCap || 60) - 2) return;
    /* qualità automatica: misura i tempi frame reali e sale/scende
       di livello con raffreddamento, senza oscillare */
    if (prefs.quality === "auto" && s.lastRender) {
      var interval = now - s.lastRender;
      if (interval > 4 && interval < 120)
        s.frameEma = s.frameEma * 0.92 + interval * 0.08;
      if (now - s.lastQualityAt > 2500) {
        var next = autoQualityStep(s.autoLevel, s.frameEma);
        if (next !== s.autoLevel) {
          s.autoLevel = next;
          s.lastQualityAt = now;
          applyQuality(s);
          resizeSurface(s);
        }
      }
    }
    s.lastRender = now;
    var pos = orbitPosition(s.cam);
    s.camera.position.set(pos.x, pos.y, pos.z);
    s.camera.lookAt(s.cam.tx, 0, s.cam.tz);
    s.camera.updateMatrixWorld();
    if (G.v22PingStore && G.v22PingStore.items &&
        G.v22PingStore.items.length &&
        typeof G.v22PingReposition === "function")
      G.v22PingReposition();
    if (selNode) {
      s.ring.visible = true;
      s.ring.position.x = selNode.group.position.x;
      s.ring.position.z = selNode.group.position.z;
      var pulse = s.reducedMotion ? 0.95
        : 0.92 + Math.sin(now / 280) * 0.07;
      s.ring.scale.set(pulse, pulse, pulse);
    } else s.ring.visible = false;
    if (s.resizeHandle) {
      var hObj = s.build.on ? selectedBuildObj(s) : null;
      var hGrp = hObj && s.propGroups && s.propGroups[hObj.id];
      var hNode = !hGrp && selNode;
      if (s.audience === "dm" && (hGrp || hNode) && s.camera) {
        var hv = new (G.THREE.Vector3)(
          (hGrp || hNode.group).position.x, 0.9,
          (hGrp || hNode.group).position.z).project(s.camera);
        if (hv.z < 1) {
          s.resizeHandle.style.display = "block";
          s.resizeHandle.style.left = ((hv.x * .5 + .5) * s.container.clientWidth + 18) + "px";
          s.resizeHandle.style.top = ((-hv.y * .5 + .5) * s.container.clientHeight + 10) + "px";
        } else s.resizeHandle.style.display = "none";
      } else s.resizeHandle.style.display = "none";
    }
    /* anello oggetto di costruzione scelto */
    if (s.buildRing) {
      var selObj = s.build.on ? selectedBuildObj(s) : null;
      var grp = selObj && s.propGroups && s.propGroups[selObj.id];
      if (grp) {
        var cell = cellOf(s.data && s.data.grid);
        var sc = clamp((selObj.size || cell) / cell, 0.4, 3) * 0.85;
        s.buildRing.visible = true;
        s.buildRing.position.set(grp.position.x,
          numOr(selObj.lvl, 0) + 0.1, grp.position.z);
        s.buildRing.scale.set(sc, sc, sc);
      } else s.buildRing.visible = false;
    }
    /* etichette: nascoste da lontano (leggibilità + prestazioni),
       tranne quella della pedina selezionata */
    Object.keys(s.tokenNodes).forEach(function (key) {
      var node = s.tokenNodes[key];
      if (node.label)
        node.label.visible =
          s.cam.dist < 60 || key === s.selectedKey;
    });
    if (s.cam.dist < 70 && !s.reducedMotion)
      s.flames.forEach(function (f, i) {
        var k2 = 1 + Math.sin(now / 130 + i * 1.7) * 0.13;
        f.scale.y = (f.userData.baseY ||
                     (f.userData.baseY = f.scale.y)) * k2;
      });
    s.renderer.render(s.scene, s.camera);
    renderPreview(s, now);
    s.dirty = false;
  }
  function frame(now) {
    surfaces.forEach(function (s) { renderSurface(s, now); });
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  setInterval(function () {
    discoverSurfaces();
    surfaces.forEach(function (s) {
      var wasActive = s.wrap.classList.contains("on");
      var active = surfaceActive(s) && checkWebGL();
      if (active !== wasActive) applyMode(s);
      else if (active && surfaceVisible(s)) syncSurface(s, false);
    });
  }, 300);
  window.addEventListener("resize", function () {
    surfaces.forEach(resizeSurface);
  });
  window.addEventListener("storage", function (e) {
    if (e.key === PREF_KEY && e.newValue) {
      try {
        prefs = sanitizePrefs(JSON.parse(e.newValue));
        surfaces.forEach(function (s) {
          s.sigTokens = "";
          applyQuality(s);
          applyMode(s);
        });
      } catch (err) {}
    }
  });

  discoverSurfaces();

  /* Proiezione mondo->schermo della superficie 3D attiva (per overlay
     ping e futuri marker DOM): null se il 3D non è attivo. */
  function projectWorld(surfaceId, wx, wy) {
    if (prefs.mode !== "3d") return null;
    var s = null;
    for (var i = 0; i < surfaces.length; i++) {
      if (surfaces[i].id === surfaceId) { s = surfaces[i]; break; }
    }
    if (!s || !surfaceActive(s) || !s.data || !s.camera) return null;
    var T = G.THREE;
    var p = worldToScene(wx, wy, s.data.map, s.data.grid);
    var v = new T.Vector3(p.x, 0.15, p.z);
    v.project(s.camera);
    if (!isFinite(v.x) || !isFinite(v.y) || v.z < -1 || v.z > 1) return null;
    return { x: (v.x * 0.5 + 0.5) * s.container.clientWidth,
             y: (-v.y * 0.5 + 0.5) * s.container.clientHeight };
  }
  /* API pubblica minima (integrazione/debug) */
  G.BraciereMap3D = {
    pure: pure,
    buildModel: buildModel,
    buildProp: buildProp,
    version: "3.2-3d",
    setMode: setMode,
    getMode: function () { return prefs.mode; },
    projectWorld: projectWorld,
    refresh: function () {
      discoverSurfaces();
      surfaces.forEach(function (s) { syncSurface(s, true); });
    },
    applyPreset: function (name) {
      surfaces.forEach(function (s) { applyPreset(s, name); });
    },
    setQuality: setQuality,
    surfaces: function () {
      return surfaces.map(function (s) {
        return { id: s.id, audience: s.audience,
                 active: surfaceActive(s),
                 tokens: Object.keys(s.tokenNodes).length,
                 omitted: s.omitted, failed: s.failed,
                 quality: s.qualityName,
                 building: !!s.build.on };
      });
    }
  };
})();

