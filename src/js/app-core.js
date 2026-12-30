
"use strict";
/* ================= Braciere — tavolo D&D ================= */
var $ = function(s, r){ return (r||document).querySelector(s); };
var $$ = function(s, r){ return Array.prototype.slice.call((r||document).querySelectorAll(s)); };
/* Vero solo se l'elemento è davvero sullo schermo (non in una scheda
   nascosta, in un pannello collassato o in una finestra staccata di
   un altro pannello): i render pesanti si fanno solo per ciò che si
   vede, il resto si aggiorna al cambio di sezione. */
var isShown = function(el){
  return !!(el && el.getClientRects && el.getClientRects().length);
};
var clamp = function(v,a,b){ return Math.max(a, Math.min(b, v)); };
/* Numero da campo: lo zero legittimo resta zero, il default vale solo
   per vuoto/non numerico. */
var numOr = function(v, d){ var n = parseFloat(String(v).replace(",", ".")); return isFinite(n) ? n : d; };
var intOr = function(v, d){ var n = parseInt(v, 10); return isFinite(n) ? n : d; };
var uid = function(){ return "id" + Date.now().toString(36) + Math.random().toString(36).slice(2,8); };
var fmtMod = function(n){ return (n>=0?"+":"") + n; };
var esc = function(s){ return String(s==null?"":s).replace(/[&<>"']/g, function(c){ return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]; }); };

var STATS = [
  {k:"FOR", name:"Forza"}, {k:"DES", name:"Destrezza"}, {k:"COS", name:"Costituzione"},
  {k:"INT", name:"Intelligenza"}, {k:"SAG", name:"Saggezza"}, {k:"CAR", name:"Carisma"}
];
var SKILLS = [
  ["Acrobazia","DES"],["Addestrare Animali","SAG"],["Arcano","INT"],["Atletica","FOR"],
  ["Furtività","DES"],["Indagare","INT"],["Inganno","CAR"],["Intimidire","CAR"],
  ["Intrattenere","CAR"],["Intuizione","SAG"],["Medicina","SAG"],["Natura","INT"],
  ["Percezione","SAG"],["Persuasione","CAR"],["Rapidità di Mano","DES"],["Religione","INT"],
  ["Sopravvivenza","SAG"],["Storia","INT"]
];
var XP_TABLE = [0,300,900,2700,6500,14000,23000,34000,48000,64000,85000,100000,120000,140000,165000,195000,225000,265000,305000,355000];
var PALETTE = ["#c14e12","#4d7c3a","#38618c","#7a4a8c","#a03a5c","#2f7d74","#8a6a24","#5c5c8a"];
var CONDITION_ICONS = { "Accecato":"🕶", "Affascinato":"💗", "Afferrato":"✊",
  "Assordato":"🔇", "Avvelenato":"☠", "Esausto":"🥱", "Incapacitato":"💫",
  "Incosciente":"💤", "Invisibile":"👻", "Paralizzato":"⚡", "Pietrificato":"🗿",
  "Prono":"⬇", "Spaventato":"😱", "Stordito":"✦", "Trattenuto":"⛓" };
var CONDITIONS = ["Accecato","Affascinato","Afferrato","Assordato","Avvelenato","Esausto",
  "Incapacitato","Incosciente","Invisibile","Paralizzato","Pietrificato","Prono",
  "Spaventato","Stordito","Trattenuto"];
var DICE_SETS = [
  { id:"ossidiana", label:"Ossidiana e oro", css:"radial-gradient(circle at 32% 28%,#57497d,#171126 62%,#070510)" },
  { id:"smeraldo", label:"Smeraldo", css:"radial-gradient(circle at 32% 28%,#35b585,#0e6244 62%,#03241a)" },
  { id:"rubino", label:"Rubino", css:"radial-gradient(circle at 32% 28%,#e5506c,#93142a 62%,#3d0410)" },
  { id:"galassia", label:"Galassia", css:"radial-gradient(circle at 32% 28%,#7d4fe3,#2c1a63 62%,#0c0530)" },
  { id:"brace", label:"Brace", css:"radial-gradient(circle at 32% 28%,#ffa04a,#b44d18 62%,#521d05)" },
  { id:"avorio", label:"Avorio", css:"radial-gradient(circle at 32% 28%,#fffaf0,#efe2c4 62%,#c9ae7d)" }
];
var WORLD = { w:1600, h:1100 };
var DATA_IMG_RE = /^data:image\/(png|jpeg|jpg|gif|webp);base64,[A-Za-z0-9+/=]+$/;

function profBonus(level){ return 2 + Math.floor((clamp(level,1,20)-1)/4); }
function statMod(score){ return Math.floor((score-10)/2); }

function defaultCharacters(){
  return [
    { id:uid(), name:"Kael Brumafosca", cls:"Ranger mezzelfo", level:3, color:PALETTE[2],
      portrait:"", conditions:[], hp:24, hpMax:28, xp:1250, ac:15, speed:9,
      stats:{FOR:12,DES:17,COS:14,INT:11,SAG:15,CAR:10},
      saveProf:{FOR:false,DES:true,COS:false,INT:false,SAG:true,CAR:false},
      skillProf:{"Furtività":true,"Percezione":true,"Sopravvivenza":true,"Natura":true},
      attack:{name:"Arco lungo", bonus:6, damage:"1d8+3"},
      notes:"Faretra con 18 frecce. Nemico prescelto: non morti. Segue le tracce fino alla cripta.",
      token:{x:668,y:892} },
    { id:uid(), name:"Bruna Pietraforgia", cls:"Chierica nana", level:3, color:PALETTE[0],
      portrait:"", conditions:[], hp:21, hpMax:24, xp:1250, ac:17, speed:7.5,
      stats:{FOR:15,DES:10,COS:16,INT:12,SAG:16,CAR:13},
      saveProf:{FOR:false,DES:false,COS:false,INT:false,SAG:true,CAR:true},
      skillProf:{"Medicina":true,"Religione":true,"Intuizione":true,"Storia":true},
      attack:{name:"Martello da guerra", bonus:4, damage:"1d8+2"},
      notes:"Incantesimi: cura ferite, luce, scacciare non morti. Simbolo sacro di Moradin.",
      token:{x:800,y:952} },
    { id:uid(), name:"Milo Scintilla", cls:"Ladro halfling", level:3, color:PALETTE[1],
      portrait:"", conditions:[], hp:13, hpMax:18, xp:1250, ac:14, speed:7.5,
      stats:{FOR:9,DES:18,COS:12,INT:14,SAG:12,CAR:15},
      saveProf:{FOR:false,DES:true,COS:false,INT:true,SAG:false,CAR:false},
      skillProf:{"Furtività":true,"Rapidità di Mano":true,"Acrobazia":true,"Indagare":true,"Percezione":true},
      attack:{name:"Pugnale", bonus:6, damage:"1d4+4"},
      notes:"Attacco furtivo 2d6. Arnesi da scasso, 3 torce, corda di seta (15 m).",
      token:{x:932,y:892} }
  ];
}
function defaultState(){
  return {
    v:1,
    characters: defaultCharacters(),
    selectedId: null,
    map: { type:"sketch", seed: 20261225, name:"Cripta del braciere", image:"", w:WORLD.w, h:WORLD.h },
    baseBackup: null,
    drawing: { objects: [] },
    grid: { on:true, size:50 },
    adv: "normale",
    history: [],
    diceSet: "ossidiana",
    diceCustom: [],
    spellFavs: [],
    autosaveOn: true,
    diceSound: true,
    diceShake: false,
    initiative: { entries: [], activeId: null, round: 1 },
    sessionNotes: "",
    diary: [],
    prep: null, /* 3.0.0: preparazione Lazy DM */
    homebrewSpells: [], /* 3.0.0 magie homebrew */
    tables: null, /* 3.0.0 tabelle pesate: null=semina preimpostate */
    effects: [], /* 2.0: timer effetti */
    campaignName: "La cripta del braciere",
    monsters: presetMonsters(),
    selectedMonsterId: null,
    npcs: [], /* 2.1.0: personaggi non giocanti */
    selectedNpcId: null,
    handouts: [], /* 2.1.0: documenti da mostrare ai giocatori */
    factions: [], /* 2.1.0: fazioni e orologi di minaccia */
    loot: [], /* 2.1.0: negozio e bottino assegnabile */
    clock: { day:1, minutes:480, timers:[] }, /* orologio di mondo */
    creatures: [],
    fog: { mode:"none", ops: [] },
    templates: [],
    dmPins: [],
    maps: [],
    currentMapId: null,
    unit: "m",
    encounter: { qty:{}, partyCount:4, partyLevel:3 }
  };
}

/* ---------- persistenza sul dispositivo ---------- */
var STORE_KEY = "braciere-tavolo-v1";
var storageOK = true;
/* Solo numeri veri o stringhe numeriche non vuote: null/""/true non
   devono diventare 0/1 in silenzio (PV, CA, velocità azzerati). */
function numField(v, d){
  if(typeof v === "number" && isFinite(v)) return v;
  if(typeof v === "string" && v.trim() !== "" && isFinite(+v)) return +v;
  return d;
}
/* Taglio senza spezzare una coppia surrogata (emoji a fine nome) */
function sliceText(v, n){
  var t = String(v == null ? "" : v);
  if(t.length <= n) return t;
  t = t.slice(0, n);
  var c = t.charCodeAt(t.length - 1);
  if(c >= 0xD800 && c <= 0xDBFF) t = t.slice(0, -1);
  return t;
}
/* Tetti runtime = tetti sanitize: mai dati che spariscono al reload */
var CAPS = { characters:24, monsters:200, npcs:200, maps:40, templates:60, dmPins:200,
             drawing:600, diceCustom:40, initiative:144, attacks:12, diary:500, handouts:60 , tables:60, homebrewSpells:200 };
function capReached(list, cap, what){
  if(list.length < cap) return false;
  if(typeof showGlobalToast === "function")
    showGlobalToast("Limite raggiunto: al massimo " + cap + " " + what +
      ". Togline qualcuno prima di aggiungerne altri, così niente va perso al ricarico.", true);
  return true;
}
/* Aspetto 3D pedina: solo campi noti e valori limitati. Gli id
   modello/arma vengono poi validati dal catalogo 3D; qui niente
   markup o oggetti liberi possono entrare in campagna/snapshot. */
function sanitizeLook3d(raw){
  if(!raw || typeof raw !== "object") return undefined;
  var id = function(v){
    return typeof v === "string" && /^[a-z0-9-]{1,40}$/.test(v) ? v : "";
  };
  var col = function(v){
    return /^#[0-9a-f]{6}$/i.test(v || "") ? String(v).toLowerCase() : "";
  };
  var out = {};
  ["model","item","weapon","offhand"].forEach(function(k){
    var v = id(raw[k]); if(v) out[k] = v;
  });
  ["color","color2"].forEach(function(k){
    var v = col(raw[k]); if(v) out[k] = v;
  });
  if(raw.colors && typeof raw.colors === "object"){
    var cols = {};
    ["corpo","vesti","armatura","capelli","arma"].forEach(function(k){
      var v = col(raw.colors[k]); if(v) cols[k] = v;
    });
    if(Object.keys(cols).length) out.colors = cols;
  }
  return Object.keys(out).length ? out : undefined;
}
function sanitizeCharacter(c, i){
  var d = defaultCharacters()[0];
  c = (c && typeof c === "object") ? c : {};
  var out = {
    id: typeof c.id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(c.id) ? c.id : uid(),
    name: sliceText(String(c.name || "").trim() || "Senza nome", 60),
    cls: String(c.cls || "").slice(0,60),
    /* 2.1.0: identità SRD selezionabile, testo libero resta in cls */
    classId: String(c.classId || "").slice(0,40),
    speciesId: String(c.speciesId || "").slice(0,40),
    subclass: String(c.subclass || "").slice(0,80),
    background: String(c.background || "").slice(0,80),
    feat: String(c.feat || "").slice(0,80),
    spellAbility: ["INT","SAG","CAR"].indexOf(c.spellAbility) >= 0
      ? c.spellAbility : "",
    gold: clamp(numField(c.gold, 0), 0, 9999999),
    inventory: Array.isArray(c.inventory)
      ? c.inventory.slice(0, 100).map(function(it){
          it = (it && typeof it === "object") ? it : {};
          return { name: sliceText(String(it.name || "Oggetto"), 80),
                   qty: clamp(parseInt(it.qty, 10) || 1, 1, 999),
                   note: String(it.note || "").slice(0, 200) };
        }) : [],
    spells: Array.isArray(c.spells) ? c.spells.slice(0, 80).map(function(sp){
      sp = (sp && typeof sp === "object") ? sp : {};
      return {
        name: sliceText(String(sp.name || "").trim() || "Incantesimo", 80),
        level: String(sp.level == null ? "Trucchetto" : sp.level).slice(0, 12),
        prepared: sp.prepared !== false,
        formula: String(sp.formula || "").slice(0, 30),
        note: String(sp.note || "").slice(0, 300)
      };
    }) : [],
    spellSlots: (function(){
      var raw = Array.isArray(c.spellSlots) ? c.spellSlots : [];
      var out = [];
      for(var i = 0; i < 9; i++){
        var r = (raw[i] && typeof raw[i] === "object") ? raw[i] : {};
        var max = clamp(parseInt(r.max, 10) || 0, 0, 9);
        out.push({ max: max,
                   used: clamp(parseInt(r.used, 10) || 0, 0, max) });
      }
      return out;
    })(),
    level: clamp(parseInt(c.level,10) || 1, 1, 20),
    color: /^#[0-9a-f]{6}$/i.test(c.color||"") ? c.color : PALETTE[(i||0) % PALETTE.length],
    portrait: typeof c.portrait === "string" && c.portrait.length <= 1500000 &&
      DATA_IMG_RE.test(c.portrait) ? c.portrait : "",
    hp: numField(c.hp, 10),
    hpMax: clamp(numField(c.hpMax, 10), 1, 9999),
    xp: clamp(numField(c.xp, 0), 0, 9999999),
    ac: clamp(numField(c.ac, 10), 0, 40),
    speed: clamp(numField(c.speed, 9), 0, 60),
    stats:{}, saveProf:{}, skillProf:{},
    attack:{ name:String((c.attack||{}).name || "Attacco").slice(0,50),
             bonus:clamp(numField((c.attack||{}).bonus, 0), -20, 20),
             damage:String((c.attack||{}).damage || "1d6").slice(0,30) },
    notes: String(c.notes || "").slice(0,4000),
    conditions: Array.isArray(c.conditions)
      ? c.conditions.filter(function(x, i){
          return CONDITIONS.indexOf(x) >= 0 && c.conditions.indexOf(x) === i;
        }) : [],
    visible: c.visible !== false,
    conc: String(c.conc || "").slice(0, 80), /* concentrazione attiva */
    look3d: sanitizeLook3d(c.look3d),
    token:{ x:isFinite((c.token||{}).x) ? clamp(+c.token.x,-200,8200) : WORLD.w/2,
            y:isFinite((c.token||{}).y) ? clamp(+c.token.y,-200,8200) : WORLD.h/2,
            rot:((numField((c.token||{}).rot,0)%360)+360)%360,
            scalePct:clamp(numField((c.token||{}).scalePct,100),40,300) }
  };
  STATS.forEach(function(s){
    out.stats[s.k] = clamp(intOr((c.stats||{})[s.k], 10), 1, 30);
    out.saveProf[s.k] = !!((c.saveProf||{})[s.k]);
  });
  SKILLS.forEach(function(sk){ out.skillProf[sk[0]] = !!((c.skillProf||{})[sk[0]]); });
  out.hp = clamp(out.hp, 0, out.hpMax);
  return out;
}
var DRAW_TYPES = ["stanza","corridoio","muro","porta","oggetto","etichetta"];
var OBJECT_KINDS = ["torcia","tavolo","cassa","scala","trappola","altare",
  /* 3.2: oggetti costruzione 3D (vecchie versioni li leggono come "cassa") */
  "baule","barile","sedia","albero","roccia","colonna","tetto","muro",
  /* 3.2 libreria espansa: vecchie versioni li leggono come "cassa" */
  "finestra","cancello","ponte","tenda","camino","pozzo","fontana","trono","letto","libreria","tappeto","sacco","pentolone","gabbia","carro","barca","braciere","lampione","statua","sarcofago","lapide","stele","cristallo","incudine","rastrelliera","bersaglio","pino","palma","albero-morto","cespuglio","fungo","fuoco"];
function sanitizeDrawing(raw){
  var out = { objects: [] };
  if(!raw || !Array.isArray(raw.objects)) return out;
  raw.objects.slice(0,600).forEach(function(o){
    if(!o || DRAW_TYPES.indexOf(o.type) < 0) return;
    var num = function(v, d){ return isFinite(v) ? clamp(+v, -4000, 12000) : d; };
    var obj = { id: typeof o.id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(o.id) ? o.id : uid(),
                type: o.type };
    if(o.type === "stanza"){
      obj.x = num(o.x,0); obj.y = num(o.y,0);
      obj.w = clamp(isFinite(o.w)?+o.w:50, 10, 8000);
      obj.h = clamp(isFinite(o.h)?+o.h:50, 10, 8000);
    }else if(o.type === "corridoio" || o.type === "muro"){
      if(!Array.isArray(o.points) || o.points.length < 2) return;
      obj.points = o.points.slice(0,400).map(function(p){
        return [num(p && p[0],0), num(p && p[1],0)];
      });
      obj.width = clamp(isFinite(o.width)?+o.width:(o.type==="corridoio"?50:12), 4, 400);
    }else{
      obj.x = num(o.x,0); obj.y = num(o.y,0);
      if(o.type === "porta"){ obj.dir = o.dir === "v" ? "v" : "h";
        obj.size = clamp(isFinite(o.size)?+o.size:50, 16, 300);
        obj.open = o.open === true; }
      if(o.type === "oggetto"){
        obj.kind = OBJECT_KINDS.indexOf(o.kind) >= 0 ? o.kind : "cassa";
        obj.size = clamp(isFinite(o.size)?+o.size:50, 16, 300);
        /* 4.2: scala collegata a un altro piano/mappa (mappe a piani) */
        if(obj.kind === "scala" && o.link && typeof o.link === "object" &&
           typeof o.link.mapId === "string" &&
           /^[A-Za-z0-9_-]{1,64}$/.test(o.link.mapId)){
          obj.link = {
            mapId: o.link.mapId,
            x: clamp(isFinite(o.link.x) ? +o.link.x : 0, 0, 8000),
            y: clamp(isFinite(o.link.y) ? +o.link.y : 0, 0, 8000),
            label: String(o.link.label || "").slice(0, 60)
          };
        }
      }
      if(o.type === "etichetta"){
        obj.secret = o.secret === true;
        obj.text = String(o.text || "").slice(0,48);
        if(!obj.text.trim()) return;
      }
    }
    /* 3.2: campi costruzione 3D opzionali. Assenti nei vecchi file
       (restano identici); valori fuori range scartati, mai bloccanti. */
    if(o.type === "oggetto" || o.type === "porta" || o.type === "muro"){
      if(isFinite(o.rot)) obj.rot = ((Math.round(+o.rot) % 360) + 360) % 360;
      if(isFinite(o.lvl)) obj.lvl = clamp(Math.round(+o.lvl * 2) / 2, -1, 8);
      if(typeof o.col === "string" && /^#[0-9a-f]{6}$/i.test(o.col))
        obj.col = o.col.toLowerCase();
      if(["pietra","legno","marmo","terracotta","ferro","oro"].indexOf(o.mat) >= 0)
        obj.mat = o.mat;
    }
    out.objects.push(obj);
  });
  return out;
}
function sanitizeMap(raw, fallback){
  if(!raw || typeof raw !== "object") return fallback;
  var type = raw.type === "image" && typeof raw.image === "string" &&
    raw.image.length <= 8000000 && DATA_IMG_RE.test(raw.image)
    ? "image" : (raw.type === "blank" ? "blank" : "sketch");
  var m = {
    type: type,
    seed: intOr(raw.seed, 1),
    name: String(raw.name || "Mappa").slice(0,80),
    image: typeof raw.image === "string" && raw.image.length <= 8000000 &&
      DATA_IMG_RE.test(raw.image) ? raw.image : "",
    w: clamp(+raw.w || WORLD.w, 100, 8000),
    h: clamp(+raw.h || WORLD.h, 100, 8000)
  };
  if(m.type !== "image"){ m.image = ""; }
  return m;
}
function sanitizeInitiative(raw, characters, creatures){
  var out = { entries: [], activeId: null, round: 1 };
  if(!raw || typeof raw !== "object") return out;
  if(Array.isArray(raw.entries)){
    var seenEnt = {};
    out.entries = raw.entries.slice(0,CAPS.initiative).filter(function(e){
      if(!e || typeof e !== "object") return false;
      /* un solo collegamento: con entrambi, lo snapshot filtrava sul
         personaggio ma mostrava il nome della creatura nascosta */
      if(e.charId && e.creatureId) e = Object.assign({}, e, { creatureId:null });
      if(e.charId && !characters.some(function(c){ return c.id === e.charId; })) return false;
      if(e.creatureId && !(creatures || []).some(function(c){ return c.id === e.creatureId; })) return false;
      var key = e.charId ? "c:" + e.charId : e.creatureId ? "m:" + e.creatureId : null;
      if(key){ if(seenEnt[key]) return false; seenEnt[key] = true; }
      return true;
    }).map(function(e){
      var hpMax = clamp(numField(e.hpMax, 10), 1, 9999);
      return {
        id: typeof e.id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(e.id) ? e.id : uid(),
        charId: e.charId || null,
        creatureId: (e.charId ? null : e.creatureId) || null,
        visible: e.visible !== false,
        name: sliceText(e.name || "Avversario", 48),
        init: clamp(numField(e.init, 10), -20, 60),
        hp: clamp(numField(e.hp, 10), 0, hpMax),
        hpMax: hpMax,
        ac: clamp(numField(e.ac, 10), 0, 40),
        react: e.react === true, /* reazione già usata */
        condRounds: (function(){
          var out = {};
          if(e.condRounds && typeof e.condRounds === "object")
            Object.keys(e.condRounds).slice(0, 20).forEach(function(k){
              if(CONDITIONS.indexOf(k) >= 0)
                out[k] = clamp(parseInt(e.condRounds[k], 10) || 0, 0, 999);
            });
          return out;
        })(),
        leg: clamp(parseInt(e.leg, 10) || 0, 0, 9),
        legMax: clamp(parseInt(e.legMax, 10) || 0, 0, 9),
        res: clamp(parseInt(e.res, 10) || 0, 0, 9)
      };
    });
    var seenId = {};
    out.entries.forEach(function(e){
      if(seenId[e.id]) e.id = uid();
      seenId[e.id] = true;
    });
  }
  out.round = clamp(parseInt(raw.round,10) || 1, 1, 9999);
  if(out.entries.some(function(e){ return e.id === raw.activeId; })) out.activeId = raw.activeId;
  return out;
}

/* ---------- mostri, creature, nebbia, sagome, libreria ---------- */
function presetMonsters(){
  function mon(name, type, cr, ac, hp, speed, color, stats, saves, attacks, traits, prof){
    var saveProf = {};
    STATS.forEach(function(s){ saveProf[s.k] = saves.indexOf(s.k) >= 0; });
    return { id:uid(), name:name, type:type, cr:cr, ac:ac, hpMax:hp, speed:speed,
             color:color, stats:stats, saveProf:saveProf, profBonus:prof || 2,
             attacks:attacks, traits:traits };
  }
  return [
    mon("Goblin","Umanoide piccolo","1/4",15,7,9,"#4d7c3a",
      {FOR:8,DES:14,COS:10,INT:10,SAG:8,CAR:8},[],
      [{name:"Scimitarra",bonus:4,damage:"1d6+2"},{name:"Arco corto",bonus:4,damage:"1d6+2"}],
      "Fugge e si nasconde appena può; in branco diventa coraggioso."),
    mon("Orco","Umanoide medio","1/2",13,15,9,"#38618c",
      {FOR:16,DES:12,COS:16,INT:7,SAG:11,CAR:10},[],
      [{name:"Ascia bipenne",bonus:5,damage:"1d12+3"},{name:"Giavellotto",bonus:5,damage:"1d6+3"}],
      "Carica il nemico più vicino gridando."),
    mon("Scheletro","Non morto medio","1/4",13,13,9,"#8a6a24",
      {FOR:10,DES:14,COS:15,INT:6,SAG:8,CAR:5},[],
      [{name:"Spada corta",bonus:4,damage:"1d6+2"},{name:"Arco corto",bonus:4,damage:"1d6+2"}],
      "Vulnerabile ai danni contundenti; immune al veleno."),
    mon("Zombie","Non morto medio","1/4",8,22,6,"#5c5c8a",
      {FOR:13,DES:6,COS:16,INT:3,SAG:6,CAR:5},["SAG"],
      [{name:"Schianto",bonus:3,damage:"1d6+1"}],
      "Lento ma ostinato: a volte resta in piedi anche a 0 PV (tiro salvezza su COS)."),
    mon("Lupo","Bestia media","1/4",13,11,12,"#7a4a8c",
      {FOR:12,DES:15,COS:12,INT:3,SAG:12,CAR:6},[],
      [{name:"Morso",bonus:4,damage:"2d4+2"}],
      "Vantaggio agli attacchi se un alleato è vicino alla preda; il morso può atterrare."),
    mon("Ragno gigante","Bestia grande","1",14,26,9,"#2f7d74",
      {FOR:14,DES:16,COS:12,INT:2,SAG:11,CAR:4},[],
      [{name:"Morso velenoso",bonus:5,damage:"1d8+3"},{name:"Ragnatela",bonus:5,damage:"1d4"}],
      "Si arrampica ovunque; la ragnatela trattiene (TS su FOR per liberarsi)."),
    mon("Cultista","Umanoide medio","1/8",12,9,9,"#a03a5c",
      {FOR:11,DES:12,COS:10,INT:10,SAG:11,CAR:10},[],
      [{name:"Scimitarra",bonus:3,damage:"1d6+1"}],
      "Fanatico: non si arrende e protegge il rito a costo della vita."),
    mon("Bandito","Umanoide medio","1/8",12,11,9,"#c14e12",
      {FOR:11,DES:12,COS:12,INT:10,SAG:10,CAR:10},[],
      [{name:"Scimitarra",bonus:3,damage:"1d6+1"},{name:"Balestra leggera",bonus:3,damage:"1d8+1"}],
      "Preferisce l'imboscata; se le cose girano male, tratta o fugge."),
    mon("Cavaliere","Umanoide medio","3",18,52,9,"#38618c",
      {FOR:16,DES:11,COS:14,INT:11,SAG:11,CAR:15},["COS","SAG"],
      [{name:"Spadone",bonus:5,damage:"2d6+3"},{name:"Balestra pesante",bonus:2,damage:"1d10"}],
      "Due attacchi con lo spadone; comanda i soldati vicini.",3),
    mon("Capo orco","Umanoide medio","4",16,93,9,"#b44d18",
      {FOR:18,DES:12,COS:18,INT:11,SAG:11,CAR:16},["FOR","COS"],
      [{name:"Ascia bipenne",bonus:6,damage:"1d12+4"},{name:"Giavellotto",bonus:6,damage:"1d6+4"}],
      "Due attacchi; urla ordini che fanno attaccare subito un alleato vicino.",3),
    mon("Strega","Umanoide medio","3",13,45,9,"#7a4a8c",
      {FOR:8,DES:14,COS:13,INT:15,SAG:14,CAR:16},["INT","SAG"],
      [{name:"Dardo di brace",bonus:5,damage:"2d6+3"},{name:"Artigli",bonus:4,damage:"1d6+2"}],
      "Incantesimi a volontà: luce, mano magica. Sa volare a cavallo di una scopa.",3),
    mon("Giovane drago","Drago grande","6",18,136,12,"#b3352b",
      {FOR:19,DES:10,COS:17,INT:12,SAG:11,CAR:15},["DES","COS","SAG","CAR"],
      [{name:"Morso",bonus:7,damage:"2d10+4"},{name:"Artigli",bonus:7,damage:"2d6+4"},
       {name:"Soffio infuocato (cono)",bonus:0,damage:"10d6"}],
      "Soffio: cono di fuoco, TS su DES dimezza. Vola; orgoglioso e territoriale.",4)
  ];
}
function v22ProvenanceFields(raw){
  if(!raw || raw.homebrew !== true) return {};
  return { homebrew:true,
    provenance:String(raw.provenance || "Provenienza non dichiarata").slice(0,120),
    license:String(raw.license || "Licenza non dichiarata").slice(0,120) };
}
function sanitizeMonster(m, i){
  m = (m && typeof m === "object") ? m : {};
  var out = {
    id: typeof m.id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(m.id) ? m.id : uid(),
    name: sliceText(String(m.name || "").trim() || "Mostro", 60),
    type: String(m.type || "").slice(0,60),
    cr: String(m.cr == null ? "1" : m.cr).slice(0,12),
    ac: clamp(numField(m.ac, 12), 0, 40),
    hpMax: clamp(numField(m.hpMax, 10), 1, 9999),
    speed: clamp(numField(m.speed, 9), 0, 60),
    color: /^#[0-9a-f]{6}$/i.test(m.color||"") ? m.color : PALETTE[(i||0) % PALETTE.length],
    stats:{}, saveProf:{},
    profBonus: clamp(parseInt(m.profBonus,10) || 2, 2, 9),
    attacks: Array.isArray(m.attacks) ? m.attacks.slice(0,12).map(function(a){
      a = a || {};
      return { name:String(a.name || "Attacco").slice(0,50),
               bonus:clamp(numField(a.bonus, 0), -20, 20),
               damage:String(a.damage || "1d6").slice(0,30),
               note:String(a.note || "").slice(0,300) };
    }) : [],
    /* 2.1.0: scheda mostro modificabile in tutto */
    skills: String(m.skills || "").slice(0,600),
    senses: String(m.senses || "").slice(0,300),
    languages: String(m.languages || "").slice(0,300),
    resistances: String(m.resistances || "").slice(0,600),
    immunities: String(m.immunities || "").slice(0,600),
    vulnerabilities: String(m.vulnerabilities || "").slice(0,600),
    traits: String(m.traits || "").slice(0,6000)
  };
  STATS.forEach(function(s){
    out.stats[s.k] = clamp(intOr((m.stats||{})[s.k], 10), 1, 30);
    out.saveProf[s.k] = !!((m.saveProf||{})[s.k]);
  });
  Object.assign(out, v22ProvenanceFields(m));
  return out;
}
function sanitizeCreature(c, i){
  c = (c && typeof c === "object") ? c : {};
  var out = {
    id: typeof c.id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(c.id) ? c.id : uid(),
    monsterId: typeof c.monsterId === "string" ? c.monsterId : null,
    npcId: typeof c.npcId === "string" ? c.npcId : null,
    name: sliceText(c.name || "Creatura", 60),
    hp: numField(c.hp, 10),
    hpMax: clamp(numField(c.hpMax, 10), 1, 9999),
    ac: clamp(numField(c.ac, 12), 0, 40),
    color: /^#[0-9a-f]{6}$/i.test(c.color||"") ? c.color : PALETTE[(i||0) % PALETTE.length],
    conditions: Array.isArray(c.conditions)
      ? c.conditions.filter(function(x, i){
          return CONDITIONS.indexOf(x) >= 0 && c.conditions.indexOf(x) === i;
        }) : [],
    visible: c.visible !== false,
    conc: String(c.conc || "").slice(0, 80), /* concentrazione attiva */
    look3d: sanitizeLook3d(c.look3d),
    initMod: clamp(numField(c.initMod, 0), -10, 15),
    token:{ x:isFinite((c.token||{}).x) ? clamp(+c.token.x,-200,8200) : WORLD.w/2,
            y:isFinite((c.token||{}).y) ? clamp(+c.token.y,-200,8200) : WORLD.h/2,
            rot:((numField((c.token||{}).rot,0)%360)+360)%360,
            scalePct:clamp(numField((c.token||{}).scalePct,100),40,300) }
  };
  out.hp = clamp(out.hp, 0, out.hpMax);
  if(typeof v22SanitizeLight==="function"){ out.light=v22SanitizeLight(c.light); out.elev=v22SanitizeElev(c.elev); }
  return out;
}
function sanitizeNpc(n, i){
  n = (n && typeof n === "object") ? n : {};
  var numOpt = function(v, lo, hi){
    if(v === null || v === undefined || v === "") return null;
    var x = numField(v, NaN);
    return isFinite(x) ? clamp(x, lo, hi) : null;
  };
  return {
    id: typeof n.id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(n.id) ? n.id : uid(),
    name: sliceText(String(n.name || "").trim() || "NPC", 60),
    role: String(n.role || "").slice(0, 80),
    attitude: ["amichevole","neutrale","ostile"].indexOf(n.attitude) >= 0
      ? n.attitude : "neutrale",
    look: String(n.look || "").slice(0, 600),
    want: String(n.want || "").slice(0, 200),
    tell: String(n.tell || "").slice(0, 200),
    leva: String(n.leva || "").slice(0, 300),
    secret: String(n.secret || "").slice(0, 2000),
    phrases: String(n.phrases || "").slice(0, 1000),
    notes: String(n.notes || "").slice(0, 2000),
    color: /^#[0-9a-f]{6}$/i.test(n.color || "")
      ? n.color : PALETTE[(i || 0) % PALETTE.length],
    ac: numOpt(n.ac, 0, 40),
    hpMax: numOpt(n.hpMax, 1, 9999),
    initMod: clamp(numField(n.initMod, 0), -10, 15),
    attack: {
      name: String((n.attack || {}).name || "").slice(0, 50),
      bonus: clamp(numField((n.attack || {}).bonus, 0), -20, 20),
      damage: String((n.attack || {}).damage || "").slice(0, 30)
    }
  };
}
function sanitizeFog(raw){
  var out = { mode:"none", ops:[] };
  if(!raw || raw.mode !== "fog" || !Array.isArray(raw.ops)) return out;
  out.mode = "fog";
  raw.ops.slice(0,1500).forEach(function(op){
    if(!op || (op.op !== "reveal" && op.op !== "hide") || !op.shape) return;
    var s = op.shape, num = function(v){ return isFinite(v) ? clamp(+v,-4000,12000) : 0; };
    if(s.type === "rect"){
      out.ops.push({ op:op.op, shape:{ type:"rect", x:num(s.x), y:num(s.y),
        w:clamp(isFinite(s.w)?+s.w:0,0,12000), h:clamp(isFinite(s.h)?+s.h:0,0,12000) } });
    }else if(s.type === "cells" && Array.isArray(s.runs)){
      /* area chiusa rilevata (stanza da muri/porte): righe di celle */
      var runs = s.runs.slice(0, 4000).filter(function(r){
        return Array.isArray(r) && r.length >= 3 &&
          isFinite(r[0]) && isFinite(r[1]) && isFinite(r[2]);
      }).map(function(r){
        return [clamp(Math.round(r[0]), 0, 400),
                clamp(Math.round(r[1]), 0, 400),
                clamp(Math.round(r[2]), 0, 400)];
      }).filter(function(r){ return r[2] >= r[1]; });
      if(runs.length)
        out.ops.push({ op:op.op, shape:{ type:"cells",
          cell:clamp(numField(s.cell, 25), 4, 200), runs:runs } });
    }else{
      out.ops.push({ op:op.op, shape:{ type:"circle", x:num(s.x), y:num(s.y),
        r:clamp(isFinite(s.r)?+s.r:50,2,4000) } });
    }
  });
  return out;
}
function sanitizeTemplates(raw){
  if(!Array.isArray(raw)) return [];
  return raw.slice(0,60).filter(function(t){
    return t && ["cerchio","cono","linea","quadrato"].indexOf(t.kind) >= 0;
  }).map(function(t){
    return { id: typeof t.id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(t.id) ? t.id : uid(),
             kind:t.kind,
             x:clamp(numField(t.x, WORLD.w/2), -4000, 12000),
             y:clamp(numField(t.y, WORLD.h/2), -4000, 12000),
             size:clamp(numField(t.size, 3), .5, 30),
             angle:((numField(t.angle, 0) % 360) + 360) % 360 };
  });
}
function sanitizePins(raw){
  if(!Array.isArray(raw)) return [];
  return raw.slice(0,200).filter(function(p){ return p && String(p.text||"").trim(); })
    .map(function(p){
      return { id: typeof p.id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(p.id) ? p.id : uid(),
               x:clamp(numField(p.x, WORLD.w/2), -4000, 12000),
               y:clamp(numField(p.y, WORLD.h/2), -4000, 12000),
               text:String(p.text).slice(0,120) };
    });
}
function sanitizeMapEntry(raw, i){
  raw = (raw && typeof raw === "object") ? raw : {};
  var map = sanitizeMap(raw.map, { type:"sketch", seed:20261225,
    name:"Mappa", image:"", w:WORLD.w, h:WORLD.h });
  var entry = {
    id: typeof raw.id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(raw.id) ? raw.id : uid(),
    name: String(raw.name || map.name || "Mappa").slice(0,80),
    map: map,
    drawing: sanitizeDrawing(raw.drawing),
    fog: sanitizeFog(raw.fog),
    templates: sanitizeTemplates(raw.templates),
    dmPins: sanitizePins(raw.dmPins)
  };
  /* 4.2: posizioni delle pedine ricordate per piano/mappa (opzionale,
     usato dalle mappe a piani con scale). */
  if(raw.tokenPositions && typeof raw.tokenPositions === "object" &&
     !Array.isArray(raw.tokenPositions)){
    var tp = {}, tpN = 0;
    Object.keys(raw.tokenPositions).slice(0, 300).forEach(function(k){
      if(tpN >= 300) return;
      var p = raw.tokenPositions[k];
      if(!p || typeof p !== "object" || !isFinite(+p.x) || !isFinite(+p.y)) return;
      tp[String(k).slice(0,80)] = {
        x: clamp(+p.x, -4000, 12000), y: clamp(+p.y, -4000, 12000)
      };
      tpN++;
    });
    if(tpN) entry.tokenPositions = tp;
  }
  return entry;
}

function sanitizeDiceCustom(raw){
  if(!Array.isArray(raw)) return [];
  var hex = function(v, d){ return /^#[0-9a-f]{6}$/i.test(v || "") ? v : d; };
  return raw.slice(0, 40).map(function(d){
    d = (d && typeof d === "object") ? d : {};
    return {
      id: typeof d.id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(d.id) ? d.id : uid(),
      name: sliceText(String(d.name || "").trim() || "Finitura mia", 40),
      base: hex(d.base, "#3b2a8f"), ink: hex(d.ink, "#ffe9a8"),
      edge: hex(d.edge, "#c9a227"),
      opacity: clamp(isFinite(d.opacity) ? +d.opacity : 1, .35, 1),
      effect: ["glitter","marble","stars","ember","plain"].indexOf(d.effect) >= 0
        ? d.effect : "glitter",
      intensity: clamp(isFinite(d.intensity) ? +d.intensity : .6, 0, 1)
    };
  });
}
/* Diario di campagna (1.5.0): voci con data/ora, titolo sessione,
   testo, tag/personaggi/luoghi. Stati vecchi senza diario -> lista
   vuota (migrazione silenziosa e sicura); voci malformate scartate
   o ripulite, mai un errore che blocca l'apertura della campagna. */
function sanitizeDiary(raw){
  if(!Array.isArray(raw)) return [];
  return raw.filter(function(e){
    return e && typeof e === "object" &&
      String(e.text || "").trim() !== "";
  }).slice(0,CAPS.diary).map(function(e){
    var at = isFinite(e.at) && +e.at > 0 ? +e.at : Date.now();
    return {
      id: typeof e.id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(e.id) ? e.id : uid(),
      at: at,
      session: sliceText(String(e.session || "").trim() || "Sessione senza titolo", 80),
      text: String(e.text || "").slice(0,4000),
      tags: String(e.tags || "").slice(0,200),
      people: String(e.people || "").slice(0,200),
      places: String(e.places || "").slice(0,200),
      createdAt: isFinite(e.createdAt) && +e.createdAt > 0 ? +e.createdAt : at,
      updatedAt: isFinite(e.updatedAt) && +e.updatedAt > 0 ? +e.updatedAt : at
    };
  });
}
function sanitizeState(raw){
  var s = defaultState();
  if(!raw || typeof raw !== "object") return s;
  if(Array.isArray(raw.characters) && raw.characters.length){
    s.characters = raw.characters.slice(0,24).map(sanitizeCharacter);
  }
  s.selectedId = raw.selectedId;
  if(!s.characters.some(function(c){ return c.id === s.selectedId; })) s.selectedId = s.characters[0].id;
  s.map = sanitizeMap(raw.map, s.map);
  s.baseBackup = raw.baseBackup ? sanitizeMap(raw.baseBackup, null) : null;
  s.drawing = sanitizeDrawing(raw.drawing);
  if(raw.grid) s.grid = { on: raw.grid.on !== false, size: clamp(numOr(raw.grid.size, 50), 25, 100) };
  if(["normale","vantaggio","svantaggio"].indexOf(raw.adv) >= 0) s.adv = raw.adv;
  s.diceCustom = sanitizeDiceCustom(raw.diceCustom);
  if(DICE_SETS.some(function(d){ return d.id === raw.diceSet; }) ||
     s.diceCustom.some(function(d){ return "custom:" + d.id === raw.diceSet; }))
    s.diceSet = raw.diceSet;
  s.autosaveOn = raw.autosaveOn !== false;
  s.spellFavs = Array.isArray(raw.spellFavs)
    ? raw.spellFavs.filter(function(x){ return typeof x === "string"; }).slice(0,80) : [];
  s.factions = Array.isArray(raw.factions)
    ? raw.factions.slice(0, 40).map(function(f){
        f = (f && typeof f === "object") ? f : {};
        var max = clamp(parseInt(f.max, 10) || 6, 2, 12);
        return {
          id: typeof f.id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(f.id) ? f.id : uid(),
          name: sliceText(String(f.name || "").trim() || "Fazione", 80),
          goal: String(f.goal || "").slice(0, 300),
          notes: String(f.notes || "").slice(0, 1000),
          clock: clamp(parseInt(f.clock, 10) || 0, 0, max),
          max: max,
          shared: f.shared === true
        };
      }) : [];
  s.loot = Array.isArray(raw.loot)
    ? raw.loot.slice(0, 100).map(function(it){
        it = (it && typeof it === "object") ? it : {};
        return {
          id: typeof it.id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(it.id) ? it.id : uid(),
          name: sliceText(String(it.name || "").trim() || "Oggetto", 80),
          price: clamp(numField(it.price, 0), 0, 9999999),
          qty: clamp(parseInt(it.qty, 10) || 1, 0, 999),
          note: String(it.note || "").slice(0, 300)
        };
      }) : [];
  s.diceSound = raw.diceSound !== false;
  s.diceShake = raw.diceShake === true;
  s.campaignName = String(raw.campaignName || "La cripta del braciere").slice(0,80);
  s.monsters = Array.isArray(raw.monsters)
    ? raw.monsters.slice(0,200).map(sanitizeMonster) : presetMonsters();
  s.selectedMonsterId = s.monsters.some(function(m){ return m.id === raw.selectedMonsterId; })
    ? raw.selectedMonsterId : (s.monsters.length ? s.monsters[0].id : null);
  s.creatures = Array.isArray(raw.creatures)
    ? raw.creatures.slice(0,120).map(sanitizeCreature) : [];
  s.npcs = Array.isArray(raw.npcs)
    ? raw.npcs.slice(0,200).map(sanitizeNpc) : [];
  s.selectedNpcId = s.npcs.some(function(n){ return n.id === raw.selectedNpcId; })
    ? raw.selectedNpcId : (s.npcs.length ? s.npcs[0].id : null);
  s.fog = sanitizeFog(raw.fog);
  s.templates = sanitizeTemplates(raw.templates);
  s.dmPins = sanitizePins(raw.dmPins);
  s.unit = raw.unit === "ft" ? "ft" : "m";
  s.encounter = {
    qty: (function(){
      var out = {}, q = raw.encounter && raw.encounter.qty;
      if(q && typeof q === "object" && !Array.isArray(q)){
        Object.keys(q).slice(0,200).forEach(function(k){
          if(/^[A-Za-z0-9_-]{1,64}$/.test(k))
            out[k] = clamp(parseInt(q[k],10) || 0, 0, 30);
        });
      }
      return out;
    })(),
    partyCount: clamp(intOr((raw.encounter||{}).partyCount, 4), 1, 12),
    partyLevel: clamp(intOr((raw.encounter||{}).partyLevel, 3), 1, 20)
  };
  if(Array.isArray(raw.maps) && raw.maps.length){
    s.maps = raw.maps.slice(0,40).map(sanitizeMapEntry);
    var active = s.maps.filter(function(m){ return m.id === raw.currentMapId; })[0];
    if(!active && raw.map){
      /* id attivo invalido ma mappa di lavoro presente: nuova voce per
         lei, senza sovrascrivere la prima della libreria al salvataggio */
      active = { id:uid(), name:s.map.name, map:s.map, drawing:s.drawing,
                 fog:s.fog, templates:s.templates, dmPins:s.dmPins };
      if(s.maps.length >= 40) s.maps = s.maps.slice(0, 39);
      s.maps.push(active);
    }
    if(!active) active = s.maps[0];
    s.currentMapId = active.id;
    if(!raw.map){
      /* livelli top-level presenti ma voce attiva vuota: non scartarli */
      var topHas = (s.drawing.objects.length || s.fog.ops.length ||
                    s.templates.length || s.dmPins.length);
      var actHas = ((active.drawing.objects || []).length ||
                    (active.fog.ops || []).length ||
                    (active.templates || []).length ||
                    (active.dmPins || []).length);
      if(topHas && !actHas){
        s.map = active.map;
        active.drawing = s.drawing; active.fog = s.fog;
        active.templates = s.templates; active.dmPins = s.dmPins;
      }else{
        s.map = active.map; s.drawing = active.drawing;
        s.fog = active.fog; s.templates = active.templates; s.dmPins = active.dmPins;
      }
    }
  }else{
    var entry = { id:uid(), name:s.map.name, map:s.map, drawing:s.drawing,
                  fog:s.fog, templates:s.templates, dmPins:s.dmPins };
    s.maps = [entry];
    s.currentMapId = entry.id;
  }
  s.handouts = Array.isArray(raw.handouts) ? raw.handouts.slice(0,60)
    .filter(function(h){ return h && (String(h.title || "").trim() ||
      String(h.text || "").trim() || h.image); })
    .map(function(h){
      return { id: typeof h.id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(h.id) ? h.id : uid(),
               title: String(h.title || "Documento").slice(0, 100),
               text: String(h.text || "").slice(0, 4000),
               image: typeof h.image === "string" && h.image.length <= 1500000 &&
                 DATA_IMG_RE.test(h.image) ? h.image : "",
               shared: h.shared === true };
    }) : [];
  s.clock = (function(){
    var c = (raw.clock && typeof raw.clock === "object") ? raw.clock : {};
    return {
      day: clamp(parseInt(c.day, 10) || 1, 1, 99999),
      minutes: clamp(parseInt(c.minutes, 10) || 480, 0, 1439),
      timers: Array.isArray(c.timers) ? c.timers.slice(0,30)
        .filter(function(t){ return t && String(t.name || "").trim(); })
        .map(function(t){
          return { id: typeof t.id === "string" ? t.id.slice(0,64) : uid(),
                   name: String(t.name).slice(0, 80),
                   left: clamp(parseInt(t.left, 10) || 0, 0, 100000) };
        }) : []
    };
  })();
  s.diary = sanitizeDiary(raw.diary);
  s.prep = (typeof v22SanitizePrep === "function") ? v22SanitizePrep(raw.prep)
    : (raw.prep && typeof raw.prep === "object" ? raw.prep : null);
  s.homebrewSpells = Array.isArray(raw.homebrewSpells) ? raw.homebrewSpells.slice(0, 200) : [];
  s.tables = Array.isArray(raw.tables) ? raw.tables.slice(0, 60) : null;
  s.effects = Array.isArray(raw.effects) ? raw.effects.slice(0,40)
    .filter(function(e){ return e && String(e.name || "").trim(); })
    .map(function(e){
      return { id: typeof e.id === "string" ? e.id.slice(0,64) : uid(),
               name: String(e.name).slice(0,80),
               turns: clamp(parseInt(e.turns, 10) || 1, 1, 999) };
    }) : [];
  /* ID duplicati (file importati o copie vecchie) rigenerati: due
     pedine con lo stesso ID si muoverebbero come una sola */
  [s.characters, s.creatures, s.monsters, s.npcs, s.maps, s.templates, s.dmPins, s.diceCustom, s.diary, s.handouts,
   s.factions, s.loot, s.effects, (s.clock && s.clock.timers) || [],
   s.drawing.objects].forEach(function(list){
    var seen = {};
    (list || []).forEach(function(o){
      if(!o || typeof o !== "object") return;
      if(!o.id || seen[o.id]) o.id = uid();
      seen[o.id] = true;
    });
  });
  if(!s.characters.some(function(c){ return c.id === s.selectedId; }))
    s.selectedId = s.characters[0].id;
  s.initiative = sanitizeInitiative(raw.initiative, s.characters, s.creatures);
  s.sessionNotes = String(raw.sessionNotes || "").slice(0,6000);
  if(Array.isArray(raw.history)){
    s.history = raw.history.slice(0,60).filter(function(h){ return h && isFinite(h.total); }).map(function(h){
      var dice = Array.isArray(h.dice) ? h.dice.slice(0,200).filter(function(d){
        return d && isFinite(d.sides) && isFinite(d.value);
      }).map(function(d){
        return { sides:+d.sides, value:+d.value, sign:d.sign<0?-1:1,
                 state:["tenuto","scartato"].indexOf(d.state)>=0 ? d.state : "" };
      }) : [];
      return { id: typeof h.id==="string"?h.id:uid(), time:+h.time||Date.now(),
               label:String(h.label||"").slice(0,120),
               name:String(h.name||"").slice(0,80),
               important: h.important === true,
               formula:String(h.formula||"").slice(0,60),
               detail:String(h.detail||"").slice(0,4000), total:+h.total,
               kind: h.kind === "iniziativa" ? "iniziativa" : "",
               nat: isFinite(h.nat)?+h.nat:null, dice:dice };
    });
  }
  return s;
}
var state = (function(){
  try{
    var raw = window.localStorage.getItem(STORE_KEY);
    if(raw){
      try{ return sanitizeState(JSON.parse(raw)); }
      catch(e){
        /* stato corrotto: conserva una copia grezza prima di ripartire,
           così il lavoro non è perso in modo irreversibile */
        try{
          if(!window.localStorage.getItem(STORE_KEY + "-corrotto"))
            window.localStorage.setItem(STORE_KEY + "-corrotto", raw);
        }catch(e2){}
        storageOK = false;
      }
    }
  }catch(e){ storageOK = false; }
  var s = defaultState(); s.selectedId = s.characters[0].id; return s;
})();
var saveTimer = null;
/* ultima copia scritta su questo dispositivo: parte dallo stato appena
   letto, così flush/chiusura senza modifiche non riscrivono nulla
   (una finestra stantia non sovrascrive lo stato più nuovo) */
var lastLocalWrittenJSON = null;
try{ lastLocalWrittenJSON = JSON.stringify(state); }catch(e){}
function save(){
  /* La finestra giocatori è in sola lettura: non deve mai scrivere lo
     stato né lo snapshot, nemmeno durante la sua inizializzazione. */
  if(window.__BRACIERE_PLAYER_MODE__) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(function(){
    try{
      if(typeof syncLibraryEntry === "function") syncLibraryEntry();
      var json = JSON.stringify(state);
      /* Scrittura ridondante evitata: se lo stato è identico all'ultima
         copia scritta, non riscrivere (ogni riscrittura svegliava le
         altre finestre e alimentava un eco di sincronizzazione). */
      if(json === lastLocalWrittenJSON) return;
      try{ window.localStorage.setItem(STORE_KEY, json); storageOK = true;
           lastLocalWrittenJSON = json; }
      catch(e){
        storageOK = false;
        setArchStatus("La memoria su questo dispositivo è piena o non disponibile: salva la campagna come file dall'Archivio per non perdere il lavoro.", true);
        if(window.__braciereAutosaveUi) window.__braciereAutosaveUi("error");
      }
      if(typeof lastSavedJSON !== "undefined" && lastSavedJSON !== null){
        campaignDirty = json !== lastSavedJSON;
        if(typeof updateCampaignUI === "function") updateCampaignUI();
      }
      if(typeof scheduleTauriAutosave === "function") scheduleTauriAutosave();
    }finally{
      /* Lo snapshot giocatori si pubblica sempre, anche se un passaggio
         del salvataggio (libreria, UI campagna, autosave nativo) fallisce:
         la finestra giocatori non deve restare in attesa per questo. */
      if(typeof publishPlayerSnapshot === "function") publishPlayerSnapshot();
    }
  }, 180);
}
function selected(){
  return state.characters.filter(function(c){ return c.id === state.selectedId; })[0] || state.characters[0];
}

/* ================= DADI ================= */
function rollDie(sides){ return 1 + Math.floor(Math.random()*sides); }
function parseFormula(str){
  var s = String(str||"").toLowerCase().replace(/\s+/g,"").replace(/d%/g,"d100");
  if(!s) return null;
  if(!/^[+-]?(\d*d\d+(kh|kl)?\d*|\d+)([+-](\d*d\d+(kh|kl)?\d*|\d+))*$/.test(s)) return null;
  var terms = s.match(/[+-]?[^+-]+/g) || [];
  if(terms.length > 24) return null;
  var out = [], totalDice = 0;
  for(var i=0;i<terms.length;i++){
    var t = terms[i], sign = 1;
    if(t[0] === "+") t = t.slice(1);
    else if(t[0] === "-"){ sign = -1; t = t.slice(1); }
    var m = t.match(/^(\d*)d(\d+)(?:(kh|kl)(\d*))?$/);
    if(m){
      var n = m[1] === "" ? 1 : parseInt(m[1],10);
      var sides = parseInt(m[2],10);
      if(n < 1 || n > 100 || sides < 2 || sides > 1000) return null;
      totalDice += n;
      if(totalDice > 200) return null;
      var term = {sign:sign, n:n, sides:sides};
      if(m[3]){
        var keep = m[4] === "" ? Math.max(1, n-1) : parseInt(m[4],10);
        if(keep < 1 || keep > n) return null;
        term.keepMode = m[3]; term.keep = keep;
      }
      out.push(term);
    }else{
      var flat = parseInt(t,10);
      if(!isFinite(flat) || Math.abs(flat) > 999999) return null;
      out.push({sign:sign, flat:flat});
    }
  }
  return out;
}
function isSingleD20(terms){
  var dice = terms.filter(function(t){ return t.sides; });
  return dice.length === 1 && dice[0].n === 1 && dice[0].sides === 20 &&
         dice[0].sign === 1 && !dice[0].keepMode;
}
var rollAnimTimer = null;
var rollToken = 0, rollInFlight = false;
var STANDARD_DICE = [4,6,8,10,12,20];
/* Piano di tiro: i dadi logici della formula. Nessun valore viene
   estratto qui: i valori nascono dalla fisica e si leggono a dadi fermi. */
function planRoll(formula, label){
  var terms = parseFormula(formula);
  if(!terms) return null;
  var useAdv = state.adv !== "normale" && isSingleD20(terms);
  var logical = [];
  terms.forEach(function(t, ti){
    if(!t.sides) return;
    if(useAdv){
      logical.push({ sides:20, sign:1, term:ti, adv:true });
      logical.push({ sides:20, sign:1, term:ti, adv:true });
    }else{
      for(var i=0;i<t.n;i++) logical.push({ sides:t.sides, sign:t.sign, term:ti });
    }
  });
  return { terms:terms, useAdv:useAdv, logical:logical,
           formula:String(formula).replace(/\s+/g,""), label:label || formula };
}
/* Dai dadi logici ai dadi fisici da lanciare. I tipi non standard si
   lanciano con il poliedro più vicino e si rilanciano se il valore
   cade fuori intervallo (rifiuto fisico, mai correzione). */
function physicalSpecsFor(logical){
  var specs = [];
  logical.forEach(function(d, li){
    var variant = d.sign < 0 ? "negativo" : "set";
    var shape10 = DiceEngine.getShape(10);
    var unitsLabels = shape10.faces.map(function(f){ return String(f.value-1); });
    if(d.sides === 100){
      specs.push({ shape:10, logical:li, role:"tens",
        variant:d.sign<0 ? variant : "decine",
        labels:shape10.faces.map(function(f){ var t=(f.value-1)*10; return (t<10?"0":"")+t; }) });
      specs.push({ shape:10, logical:li, role:"units", variant:variant, labels:unitsLabels });
    }else if(STANDARD_DICE.indexOf(d.sides) >= 0){
      var sh = DiceEngine.getShape(d.sides);
      specs.push({ shape:d.sides, logical:li, role:"single", variant:variant,
        labels: d.sides === 10 ? unitsLabels
          : sh.faces.map(function(f){ return String(f.value); }) });
    }else if(d.sides < 20){
      var shape = STANDARD_DICE.filter(function(s){ return s >= d.sides; })[0];
      var sh2 = DiceEngine.getShape(shape);
      specs.push({ shape:shape, logical:li, role:"raw", variant:variant,
        labels:sh2.faces.map(function(f){ return String(f.value); }) });
    }else if(d.sides < 100){
      specs.push({ shape:10, logical:li, role:"tensRaw",
        variant:d.sign<0 ? variant : "decine",
        labels:shape10.faces.map(function(f){ var t=(f.value-1)*10; return (t<10?"0":"")+t; }) });
      specs.push({ shape:10, logical:li, role:"unitsRaw", variant:variant, labels:unitsLabels });
    }else{
      specs.push({ shape:10, logical:li, role:"hundredsRaw",
        variant:d.sign<0 ? variant : "decine",
        labels:shape10.faces.map(function(f){ return String((f.value-1)*100); }) });
      specs.push({ shape:10, logical:li, role:"tensRaw",
        variant:d.sign<0 ? variant : "decine",
        labels:shape10.faces.map(function(f){ var t=(f.value-1)*10; return (t<10?"0":"")+t; }) });
      specs.push({ shape:10, logical:li, role:"unitsRaw", variant:variant, labels:unitsLabels });
    }
  });
  return specs;
}
/* Letture fisiche (valore della faccia in alto) -> valori logici.
   Restituisce anche gli indici dei dadi da rilanciare perché fuori
   intervallo per i tipi non standard. */
function combineReadings(plan, specs, readings){
  var values = plan.logical.map(function(){ return null; });
  var reject = [];
  plan.logical.forEach(function(d, li){
    var mine = [];
    specs.forEach(function(sp, si){ if(sp.logical === li) mine.push(si); });
    if(mine.some(function(si){ return readings[si] == null; })) return;
    var byRole = {};
    mine.forEach(function(si){ byRole[specs[si].role] = readings[si]; });
    if(byRole.single != null){
      /* d10: la faccia 0 vale 10 */
      values[li] = d.sides === 10 && byRole.single === 1 ? 10 : byRole.single;
      if(d.sides === 10 && byRole.single > 1) values[li] = byRole.single-1;
    }else if(byRole.raw != null){
      if(byRole.raw > d.sides) reject.push(mine[0]);
      else values[li] = byRole.raw;
    }else if(byRole.hundredsRaw != null){
      var raw3 = (byRole.hundredsRaw-1)*100 + (byRole.tensRaw-1)*10 + (byRole.unitsRaw-1);
      if(raw3+1 > d.sides) mine.forEach(function(si){ reject.push(si); });
      else values[li] = raw3+1;
    }else if(byRole.tens != null){
      var pct = (byRole.tens-1)*10 + (byRole.units-1);
      values[li] = pct === 0 ? 100 : pct;
    }else if(byRole.tensRaw != null){
      var raw2 = (byRole.tensRaw-1)*10 + (byRole.unitsRaw-1);
      if(raw2 === 0 || raw2 > d.sides) mine.forEach(function(si){ reject.push(si); });
      else values[li] = raw2;
    }
  });
  return { values:values, reject:reject };
}
function entryFromValues(plan, values){
  var total = 0, parts = [], nat = null, visual = [];
  var logicalState = plan.logical.map(function(){ return ""; });
  plan.terms.forEach(function(t, ti){
    if(t.sides){
      var idxs = [];
      plan.logical.forEach(function(d, li){ if(d.term === ti) idxs.push(li); });
      if(plan.useAdv){
        var a = values[idxs[0]], b = values[idxs[1]];
        var kept = state.adv === "vantaggio" ? Math.max(a,b) : Math.min(a,b);
        nat = kept; total += kept;
        var keptIdx = a === kept ? idxs[0] : idxs[1];
        logicalState[keptIdx] = "tenuto";
        logicalState[keptIdx === idxs[0] ? idxs[1] : idxs[0]] = "scartato";
        parts.push((state.adv === "vantaggio" ? "vantaggio" : "svantaggio") +
          " [" + a + ", " + b + "] → " + kept);
      }else{
        var rolls = idxs.map(function(li){ return values[li]; });
        var keptSet = null;
        if(t.keepMode && t.keep < t.n){
          var order = rolls.map(function(v, i){ return i; }).sort(function(x,y){
            return t.keepMode === "kh" ? rolls[y]-rolls[x] : rolls[x]-rolls[y];
          });
          keptSet = {};
          order.slice(0, t.keep).forEach(function(i){ keptSet[i] = true; });
          idxs.forEach(function(li, i){
            logicalState[li] = keptSet[i] ? "tenuto" : "scartato";
          });
        }
        var sum = rolls.reduce(function(x,v,i){
          return x + (!keptSet || keptSet[i] ? v : 0);
        },0);
        total += t.sign * sum;
        if(t.n === 1 && t.sides === 20 && t.sign === 1 && !t.keepMode &&
           plan.logical.filter(function(d){ return d.sides === 20; }).length === 1)
          nat = rolls[0];
        parts.push((t.sign<0?"−":"") + t.n + "d" + t.sides +
          (t.keepMode ? t.keepMode + t.keep : "") +
          " [" + rolls.join(", ") + "]" + (keptSet ? " → " + sum : ""));
      }
    }else{
      total += t.sign * t.flat;
      parts.push((t.sign<0?"− ":"") + Math.abs(t.flat));
    }
  });
  plan.logical.forEach(function(d, li){
    visual.push({ sides:d.sides, value:values[li], sign:d.sign, state:logicalState[li] });
  });
  var entry = {
    id: uid(), time: Date.now(), label: plan.label, formula: plan.formula,
    detail: parts.join(" + ").replace(/\+ −/g,"− "),
    total: total, nat: nat, dice: visual.slice(0,200)
  };
  return { entry:entry, logicalState:logicalState };
}
function specStatesFor(plan, specs, values, logicalState){
  return specs.map(function(sp){
    var d = plan.logical[sp.logical];
    var st = logicalState[sp.logical] || "";
    return {
      state: st,
      crit: d.sides === 20 && values[sp.logical] === 20 && st !== "scartato",
      fumble: d.sides === 20 && values[sp.logical] === 1 && st !== "scartato"
    };
  });
}
function reducedMotion(){
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
/* 2.1.0: nome del tiro (facoltativo, per le cose importanti).
   Pulizia unica per campo DM, rinomina e nomi dei giocatori. */
function cleanRollName(v){
  return String(v == null ? "" : v)
    .replace(/<[^>]*>/g, " ")
    .replace(/[\u0000-\u001f\u007f<>]/g, " ")
    .replace(/\s+/g, " ").trim().slice(0, 80);
}
function rollTitle(entry){
  return (entry && entry.name) ? entry.name : (entry ? entry.label : "");
}
function setRollNameField(name){
  var inp = $("#rollNameInput");
  if(inp) inp.value = cleanRollName(name);
  $$("[data-roll-name]").forEach(function(b){
    b.setAttribute("aria-pressed",
      b.getAttribute("data-roll-name") === cleanRollName(name) &&
      cleanRollName(name) !== "" ? "true" : "false");
  });
}
function doRoll(formula, label, opts, onDone){
  opts = opts || {};
  var plan = planRoll(formula, label);
  if(!plan){
    $("#formulaError").textContent = "Formula non valida. Esempi: 1d20+5, 2d6+3, 4d6kh3, 1d8+1d6.";
    if(typeof showGlobalToast === "function" && $("#tab-dadi").hidden)
      showGlobalToast("Formula non valida: usa ad esempio 1d20+5, 2d6+3 o 4d6kh3.", true);
    return null;
  }
  $("#formulaError").textContent = "";
  /* nome: esplicito (scheda/mostro/magia/iniziativa lo precompilano)
     oppure quello scritto nel campo Nome del tiro */
  var rollName = opts.name != null ? cleanRollName(opts.name)
    : cleanRollName(($("#rollNameInput") || {}).value || "");
  if(opts.name != null) setRollNameField(rollName);
  var token = ++rollToken;
  rollInFlight = true;
  var useOverlay = beginRollUI(plan.formula, rollName);
  function finish(values, specs){
    if(token !== rollToken) return;
    rollInFlight = false;
    var built = entryFromValues(plan, values);
    built.entry.kind = opts.kind === "iniziativa" ? "iniziativa" : "";
    built.entry.name = rollName;
    built.entry.important = false;
    state.history.unshift(built.entry);
    state.history = state.history.slice(0,60);
    save();
    if(specs) Dice3D.markResults(specStatesFor(plan, specs, values, built.logicalState));
    revealRoll(built.entry, useOverlay);
    if(onDone) onDone(built.entry);
  }
  if(Dice3D.ensure) Dice3D.ensure();
  if(!Dice3D.available() || !plan.logical.length){
    /* senza WebGL: estrazione classica e faccia leggibile */
    var values = plan.logical.map(function(d){ return rollDie(d.sides); });
    var built0 = entryFromValues(plan, values);
    showFallbackFace(built0.entry);
    finish(values, null);
    return null;
  }
  var specs = physicalSpecsFor(plan.logical);
  if(specs.length > 72){
    /* troppi dadi fisici: estrazione classica dichiarata, mai un
       vassoio bloccato per minuti con centinaia di corpi rigidi */
    showGlobalToast("Formula con " + specs.length + " dadi fisici: oltre 72 uso l'estrazione classica per non bloccare il vassoio.");
    var valuesBig = plan.logical.map(function(d){ return rollDie(d.sides); });
    finish(valuesBig, null);
    return null;
  }
  var thrown = Dice3D.throwSpecs(specs, {
    throwOpts: opts.throw || null,
    reduced: reducedMotion(),
    validate: function(readings){
      return combineReadings(plan, specs, readings).reject;
    }
  }, {
    onProgress: function(settled, total){
      if(token !== rollToken) return;
      var txt = total > 1
        ? plan.formula + " · " + settled + " dadi fermi su " + total
        : plan.formula;
      $("#rollDetail").textContent = txt;
      if(useOverlay) $("#diceOverlayDetail").textContent = txt;
    },
    onDone: function(readings){
      var combined = combineReadings(plan, specs, readings);
      finish(combined.values, specs);
    }
  });
  if(!thrown){
    var values2 = plan.logical.map(function(d){ return rollDie(d.sides); });
    finish(values2, null);
  }
  return null;
}
/* 2.1.0: vista essenziale dei dadi. Impostazioni (finitura oltre il
   selettore) e cronologia si nascondono indipendentemente; la scelta
   è ricordata tra riavvii (localStorage, chiavi separate) e non tocca le altre finestre.
   Nel pannello Dadi staccato si parte dall'essenziale. */
function diceUiKey(){
  return "braciere-dice-ui-" + (window.__BRACIERE_PANEL_MODE__ === "dadi" ? "panel" : "main");
}
function diceUiPref(){
  try{
    var raw = window.localStorage.getItem(diceUiKey());
    if(raw){
      var p = JSON.parse(raw);
      if(p && typeof p === "object")
        return { settings: p.settings !== false,
                 history: p.history !== false };
    }
  }catch(e){}
  return window.__BRACIERE_PANEL_MODE__ === "dadi"
    ? { settings:false, history:false }
    : { settings:true, history:true };
}
function applyDiceUi(){
  var pref = diceUiPref();
  var sc = $("#diceSettingsCard"), hc = $("#diceHistoryCard");
  if(sc) sc.hidden = !pref.settings;
  if(hc) hc.hidden = !pref.history;
  var st = $("#diceSettingsToggle"), ht = $("#diceHistoryToggle");
  if(st){
    st.textContent = pref.settings ? "Nascondi impostazioni" : "Mostra impostazioni";
    st.setAttribute("aria-expanded", pref.settings ? "true" : "false");
  }
  if(ht){
    ht.textContent = pref.history ? "Nascondi cronologia" : "Mostra cronologia";
    ht.setAttribute("aria-expanded", pref.history ? "true" : "false");
  }
  document.body.setAttribute("data-dice-essential",
    (!pref.settings && !pref.history) ? "1" : "0");
  try{
    var f = window.localStorage.getItem(diceUiKey() + "-filter");
    if(f === "importanti" || f === "tutte") historyFilter = f;
  }catch(e){}
  if(Dice3D.resize) Dice3D.resize();
  renderHistory();
}
function toggleDiceUi(which){
  var pref = diceUiPref();
  pref[which] = !pref[which];
  try{ window.localStorage.setItem(diceUiKey(), JSON.stringify(pref)); }catch(e){}
  applyDiceUi();
}
function diceStageVisible(){
  var el = $("#diceStage3d");
  if(!el || $("#tab-dadi").hidden) return false;
  var r = el.getBoundingClientRect();
  return r.width > 40 && r.height > 40;
}
function beginRollUI(formula, rollName){
  var inDiceTab = diceStageVisible();
  var useOverlay = !inDiceTab;
  hideToast();
  if(useOverlay) openDiceOverlay(formula, rollName);
  else closeDiceOverlay(true);
  /* durante il volo il totale non esiste ancora: si legge a dadi fermi */
  $("#rollLabel").textContent = rollName
    ? rollName + " — rotolano…" : "Rotolano…";
  $("#rollDetail").textContent = formula;
  return useOverlay;
}
function showFallbackFace(entry){
  var face = $("#dieFace");
  var reduced = reducedMotion();
  clearInterval(rollAnimTimer);
  face.hidden = false;
  face.classList.remove("rolling");
  void face.offsetWidth;
  if(!reduced){
    face.classList.add("rolling");
    var ticks = 0;
    rollAnimTimer = setInterval(function(){
      face.textContent = 1 + Math.floor(Math.random()*20);
      if(++ticks >= 7){ clearInterval(rollAnimTimer); face.textContent = entry.total; }
    }, 55);
  }else{
    face.textContent = entry.total;
  }
}
function revealRoll(entry, useOverlay){
  var tag = entry.nat === 20 ? ' <span class="crit">· 20 naturale!</span>'
          : entry.nat === 1  ? ' <span class="fumble">· 1 naturale</span>' : "";
  $("#rollLabel").innerHTML = esc(rollTitle(entry)) + " — <b>" + entry.total + "</b>" + tag;
  $("#rollDetail").textContent =
    (entry.name && entry.name !== entry.label ? entry.label + "  ·  " : "") +
    entry.formula + "  ·  " + entry.detail;
  $("#lastRoll").hidden = false;
  $("#lastRollN").textContent = entry.total;
  $("#lastRollL").textContent = rollTitle(entry);
  renderHistory();
  if(typeof renderTokenQuick === "function") renderTokenQuick();
  if(useOverlay){
    $("#diceOverlayN").textContent = entry.total;
    $("#diceOverlayLabel").textContent = rollTitle(entry) +
      (entry.nat===20 ? " · 20 naturale!" : entry.nat===1 ? " · 1 naturale" : "");
    $("#diceOverlayDetail").textContent = entry.formula + " · " + entry.detail;
    clearTimeout(openDiceOverlay._t);
    openDiceOverlay._t = setTimeout(function(){ closeDiceOverlay(false); }, 6500);
    return;
  }
  $("#toastN").textContent = entry.total;
  $("#toastLabel").textContent = rollTitle(entry) + (entry.nat===20 ? " · 20 naturale!" : entry.nat===1 ? " · 1 naturale" : "");
  $("#toastDetail").textContent = entry.formula + " · " + entry.detail;
  var toast = $("#rollToast");
  toast.hidden = false;
  requestAnimationFrame(function(){ toast.classList.add("show"); });
  clearTimeout(revealRoll._t);
  revealRoll._t = setTimeout(hideToast, 6500);
}
function openDiceOverlay(formula, rollName){
  if(Dice3D.ensure) Dice3D.ensure();
  var overlay = $("#diceOverlay");
  $("#diceOverlaySlot").appendChild($("#diceCanvasWrap"));
  $("#diceOverlayN").textContent = "…";
  $("#diceOverlayLabel").textContent = rollName
    ? rollName + " — rotolano…" : "Rotolano…";
  $("#diceOverlayDetail").textContent = formula || "";
  overlay.hidden = false;
  clearTimeout(openDiceOverlay._t);
  Dice3D.resize();
}
function closeDiceOverlay(immediate){
  var overlay = $("#diceOverlay");
  if(overlay.hidden && !immediate) return;
  overlay.hidden = true;
  clearTimeout(openDiceOverlay._t);
  var stage = $("#diceStage3d");
  stage.insertBefore($("#diceCanvasWrap"), $("#dieFace"));
  Dice3D.resize();
}
function hideToast(){
  var toast = $("#rollToast");
  toast.classList.remove("show");
  setTimeout(function(){ if(!toast.classList.contains("show")) toast.hidden = true; }, 270);
}

/* ================= DADI 3D (three.js + motore fisico) =================
   I dadi sono corpi rigidi veri (motore fisico incorporato): partono in
   volo da un bordo del vassoio, rimbalzano, urtano pareti e tra loro,
   e il valore si legge dalla faccia in alto solo quando sono fermi.
   Nessuna guida verso un risultato predeterminato. Un dado appoggiato,
   impilato o fuori dal vassoio è viziato e viene rilanciato. */
var Dice3D = (function(){
  var ok = false, renderer = null, scene = null, camera = null, wrap = null;
  var items = [], anim = null, mode = "idle", lastSpecs = null, lastStates = null;
  var geoCache = {}, texCache = {}, matCache = {}, tray = null;
  var emberLight = null, flashLight = null, ambient = null, bursts = [];
  var frameCount = 0, frameEMA = 16, quality = 2, elapsed = 0, lastTime = 0;
  var accumulator = 0, STEP = 1/240;
  var initTried = false, loopRunning = false, lastStaticKey = null;
  var finishName = (typeof state !== "undefined" && state.diceSet) || "ossidiana";
  var previewSpin = false;
  var holdPreview = null; /* 3.0.0 G: anteprima shake tenendo premuto */
  var soundOn = !(typeof state !== "undefined" && state.diceSound === false);
  var MAX_VISUAL = 18;
  var BX0 = 3.62, BZ0 = 2.07; /* vassoio fisico di riferimento */
  var BX = BX0, BZ = BZ0;
  /* 1.5.1: in finestra piccola (pannello Dadi staccato o telefono) il
     vassoio fisico è il 15% più largo/profondo: più spazio vero, i
     dadi sbattono meno sulle pareti (misurato headless: urti parete
     -11% d20, -18% 5d6).
     2.1.0: il vassoio cresce anche nelle finestre GRANDI (palco largo
     = vassoio più largo, palco alto = più profondo), così lo spazio
     in più è spazio di rotolamento vero e non solo margine vuoto.
     Fisica e lettura a dado fermo invariate: cambiano solo i confini
     del vassoio, mai il risultato. */
  var TRAY_SCALE = (window.__BRACIERE_PANEL_MODE__ === "dadi" ||
                    window.innerWidth < 700) ? 1.15 : 1;
  var trayScaleX = TRAY_SCALE, trayScaleZ = TRAY_SCALE;
  var keyLight = null, pendingTrayResize = false;
  function desiredTrayScale(w, h){
    var aspect = w / Math.max(1, h);
    var sx = clamp(Math.max(TRAY_SCALE, 0.78 + aspect * 0.28), 1, 1.4);
    var sz = clamp(Math.max(TRAY_SCALE, 0.92 + (1 / Math.max(.2, aspect)) * 0.22),
                   1, 1.3);
    return { x: sx, z: sz };
  }
  function applyTrayScale(sx, sz){
    trayScaleX = sx; trayScaleZ = sz;
    BX = BX0 * sx; BZ = BZ0 * sz;
    if(typeof DiceEngine !== "undefined"){
      DiceEngine.BOUNDS.x = BX; DiceEngine.BOUNDS.z = BZ;
    }
    if(keyLight){
      keyLight.shadow.camera.left = -(BX + 2);
      keyLight.shadow.camera.right = BX + 2;
      keyLight.shadow.camera.top = BZ + 2.4;
      keyLight.shadow.camera.bottom = -(BZ + 2.4);
      keyLight.shadow.camera.updateProjectionMatrix();
    }
    if(scene && tray){
      scene.remove(tray);
      tray.traverse(function(o){
        if(o.geometry) o.geometry.dispose();
        if(o.material) o.material.dispose();
      });
      tray = null;
      buildTray();
    }
  }
  applyTrayScale(TRAY_SCALE, TRAY_SCALE);
  var FINISHES = {
    ossidiana:{ base:"#1b1626", deep:"#070510", hi:"#57497d", ink:"#eccd85", edge:"#a8894a",
                pattern:"vein", rough:.2, metal:.3, clear:1 },
    smeraldo:{ base:"#0e6244", deep:"#03241a", hi:"#35b585", ink:"#f5e7ba", edge:"#d8b25c",
               pattern:"vein", rough:.22, metal:.15, clear:1 },
    rubino:{ base:"#93142a", deep:"#3d0410", hi:"#e5506c", ink:"#ffedd0", edge:"#eccd85",
             pattern:"vein", rough:.2, metal:.15, clear:1 },
    galassia:{ base:"#2c1a63", deep:"#0c0530", hi:"#7d4fe3", ink:"#f2e9ff", edge:"#b79aff",
               pattern:"stars", rough:.24, metal:.2, clear:1 },
    brace:{ base:"#b44d18", deep:"#521d05", hi:"#ffa04a", ink:"#fff3e2", edge:"#ffd9a8",
            pattern:"ember", rough:.3, metal:.1, clear:.8 },
    avorio:{ base:"#efe2c4", deep:"#c9ae7d", hi:"#fffaf0", ink:"#4a2c14", edge:"#8a6a24",
             pattern:"marble", rough:.42, metal:0, clear:.35 }
  };
  var VARIANTS = {
    scartato:{ base:"#8d8578", deep:"#575046", hi:"#bcb4a6", ink:"#f7f1e4", edge:"#6b6459",
               pattern:"plain", rough:.5, metal:0, clear:.2 },
    negativo:{ base:"#39424f", deep:"#161c24", hi:"#5f7186", ink:"#ffb9a3", edge:"#8a97a5",
               pattern:"plain", rough:.35, metal:.2, clear:.6 }
  };
  function shade(hex, amt){
    var n = parseInt(hex.slice(1), 16);
    var r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    var t = amt < 0 ? 0 : 255, k = Math.abs(amt);
    r = Math.round(r + (t - r) * k); g = Math.round(g + (t - g) * k);
    b = Math.round(b + (t - b) * k);
    return "#" + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
  }
  function setCustomFinish(custom){
    if(!custom){ return; }
    FINISHES.__custom = {
      base: custom.base, deep: shade(custom.base, -.55), hi: shade(custom.base, .38),
      ink: custom.ink, edge: custom.edge,
      pattern: custom.effect === "glitter" ? "glitter" : custom.effect,
      intensity: custom.intensity, opacity: custom.opacity,
      rough: .22, metal: .15, clear: 1
    };
    finishName = "__custom:" + [custom.base, custom.ink, custom.edge,
      custom.opacity, custom.effect, custom.intensity].join("|");
    if(!ok) return;
    items.forEach(function(it){ it.mesh.material = materialsFor(it); });
    renderOnce();
  }
  function finishFor(variant){
    if(VARIANTS[variant]) return VARIANTS[variant];
    var f = FINISHES[finishName] ||
      (finishName.indexOf("__custom") === 0 ? FINISHES.__custom : null) ||
      FINISHES.ossidiana;
    if(variant === "decine"){
      return { base:f.deep, deep:f.deep, hi:f.base, ink:f.ink, edge:f.edge,
               pattern:f.pattern, intensity:f.intensity, opacity:f.opacity,
               rough:f.rough, metal:f.metal, clear:f.clear };
    }
    return f;
  }
  function V(x,y,z){ return new THREE.Vector3(x,y,z); }

  /* ---------- geometria renderizzata (stessi poliedri del motore) ---------- */
  function buildShape(shape){
    if(geoCache[shape]) return geoCache[shape];
    var def = DiceEngine.getShape(shape);
    var verts = def.verts.map(function(v){ return V(v[0],v[1],v[2]); });
    var faces = def.faces.map(function(f){
      var face = {
        idx: f.idx, value: f.value,
        pts: f.idx.map(function(i){ return verts[i]; }),
        normal: V(f.normal[0],f.normal[1],f.normal[2]),
        centroid: V(f.centroid[0],f.centroid[1],f.centroid[2])
      };
      var ref = Math.abs(face.normal.y) < .92 ? V(0,1,0) : V(0,0,-1);
      face.up = ref.clone().addScaledVector(face.normal, -ref.dot(face.normal)).normalize();
      face.right = new THREE.Vector3().crossVectors(face.up, face.normal);
      return face;
    });
    /* spigoli smussati: facce rientrate, smussi che catturano la luce */
    var insetK = shape === 6 ? .9 : shape === 4 ? .85 : .875;
    var pos = [], nor = [], uv = [], groups = [], start = 0;
    var vKey = function(v){ return v.x.toFixed(3) + "," + v.y.toFixed(3) + "," + v.z.toFixed(3); };
    var edgeMap = {}, vertexCaps = {};
    faces.forEach(function(f, fi){
      var maxD = 0;
      f.pts.forEach(function(pt){ maxD = Math.max(maxD, pt.distanceTo(f.centroid)); });
      var r = maxD*1.16, count = 0;
      f.uvR = r;
      f.inset = f.pts.map(function(pt){
        return f.centroid.clone().addScaledVector(pt.clone().sub(f.centroid), insetK);
      });
      /* d4: numeri agli angoli, come sui dadi veri (si legge il vertice in alto) */
      if(shape === 4){
        f.corners = f.pts.map(function(pt, j){
          var c = f.centroid.clone().addScaledVector(pt.clone().sub(f.centroid), .58);
          var d = c.clone().sub(f.centroid);
          var du = d.dot(f.right), dv = d.dot(f.up);
          return { label:String(def.vertexValues[f.idx[j]]),
                   x:(.5 + du/(2*r))*256, y:(1-(.5 + dv/(2*r)))*256,
                   theta:Math.atan2(du, dv) };
        });
      }
      for(var i=1;i<f.pts.length-1;i++){
        [0, i, i+1].forEach(function(j){
          var pt = f.inset[j];
          pos.push(pt.x, pt.y, pt.z);
          nor.push(f.normal.x, f.normal.y, f.normal.z);
          var d = pt.clone().sub(f.centroid);
          uv.push(.5 + d.dot(f.right)/(2*r), .5 + d.dot(f.up)/(2*r));
          count++;
        });
      }
      groups.push({ start:start, count:count, materialIndex:fi });
      start += count;
      f.pts.forEach(function(pt, j){
        var next = f.pts[(j+1)%f.pts.length];
        var ka = vKey(pt), kb = vKey(next);
        var key = ka < kb ? ka + "|" + kb : kb + "|" + ka;
        if(!edgeMap[key]) edgeMap[key] = [];
        edgeMap[key].push({ a:f.inset[j], b:f.inset[(j+1)%f.pts.length], ka:ka, kb:kb });
        if(!vertexCaps[ka]) vertexCaps[ka] = { dir:pt.clone().normalize(), pts:[] };
        vertexCaps[ka].pts.push(f.inset[j]);
      });
    });
    var bevelStart = start, bevelCount = 0;
    function pushTri(a, b, c, n){
      var normal = n || new THREE.Vector3().crossVectors(
        b.clone().sub(a), c.clone().sub(a)).normalize();
      [a,b,c].forEach(function(pt){
        pos.push(pt.x, pt.y, pt.z);
        nor.push(normal.x, normal.y, normal.z);
        uv.push(0,0);
        bevelCount++;
      });
    }
    Object.keys(edgeMap).forEach(function(key){
      var e = edgeMap[key];
      if(e.length !== 2) return;
      var p = e[0].a, q = e[0].b;
      var r2 = e[1].ka === e[0].kb ? e[1].a : e[1].b;
      var s2 = e[1].ka === e[0].kb ? e[1].b : e[1].a;
      var mid = p.clone().add(q).add(r2).add(s2).multiplyScalar(.25);
      var n = new THREE.Vector3().crossVectors(q.clone().sub(p), s2.clone().sub(p));
      if(n.dot(mid) < 0){ var tmp = q; q = s2; s2 = tmp; }
      pushTri(p, q, r2); pushTri(p, r2, s2);
    });
    Object.keys(vertexCaps).forEach(function(key){
      var cap = vertexCaps[key];
      if(cap.pts.length < 3) return;
      var ref = Math.abs(cap.dir.y) < .9 ? V(0,1,0) : V(1,0,0);
      var u = new THREE.Vector3().crossVectors(ref, cap.dir).normalize();
      var v = new THREE.Vector3().crossVectors(cap.dir, u);
      var pts = cap.pts.slice().sort(function(a,b){
        return Math.atan2(a.dot(v), a.dot(u)) - Math.atan2(b.dot(v), b.dot(u));
      });
      for(var i=1;i<pts.length-1;i++){
        var n = new THREE.Vector3().crossVectors(
          pts[i].clone().sub(pts[0]), pts[i+1].clone().sub(pts[0]));
        if(n.dot(cap.dir) < 0) pushTri(pts[0], pts[i+1], pts[i], cap.dir);
        else pushTri(pts[0], pts[i], pts[i+1], cap.dir);
      }
    });
    groups.push({ start:bevelStart, count:bevelCount, materialIndex:faces.length });
    var geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos,3));
    geo.setAttribute("normal", new THREE.Float32BufferAttribute(nor,3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv,2));
    groups.forEach(function(g){ geo.addGroup(g.start, g.count, g.materialIndex); });
    var built = { geometry:geo, faces:faces, radius:def.radius, inradius:def.inradius,
                  verts:verts };
    geoCache[shape] = built;
    return built;
  }

  /* ---------- texture delle facce ---------- */
  function seededRand(seedStr){
    var h = 2166136261;
    for(var i=0;i<seedStr.length;i++){ h ^= seedStr.charCodeAt(i); h = Math.imul(h, 16777619); }
    return function(){
      h = Math.imul(h ^ h>>>15, 2246822519); h ^= h>>>13;
      return ((h>>>0) % 10000) / 10000;
    };
  }
  function drawNumber(ctx, label, shape, ink, engrave){
    var size = label.length > 2 ? 72 : label.length === 2 ? 96 : 118;
    if(shape === 10) size = Math.round(size*.78);
    if(shape === 12 || shape === 20) size = Math.round(size*.92);
    ctx.font = "700 " + size + "px Cinzel, Georgia, serif";
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    if(engrave){
      ctx.fillStyle = "rgba(0,0,0,.5)";  ctx.fillText(label, 128, 130 - 2);
      ctx.fillStyle = "rgba(255,255,255,.38)"; ctx.fillText(label, 128, 130 + 2);
    }
    ctx.fillStyle = ink;
    ctx.fillText(label, 128, 130);
    if(label === "6" || label === "9"){
      ctx.fillRect(128-size*.3, 130+size*.55, size*.6, Math.max(5, size*.07));
    }
  }
  function drawCorners(ctx, corners, ink, engrave){
    ctx.font = "700 66px Cinzel, Georgia, serif";
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    corners.forEach(function(c){
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.rotate(c.theta);
      if(engrave){
        ctx.fillStyle = "rgba(0,0,0,.5)"; ctx.fillText(c.label, 0, -2);
        ctx.fillStyle = "rgba(255,255,255,.38)"; ctx.fillText(c.label, 0, 2);
      }
      ctx.fillStyle = ink;
      ctx.fillText(c.label, 0, 0);
      ctx.restore();
    });
  }
  function faceTexture(variant, label, shape, face, faceIdx){
    var f = finishFor(variant);
    var key = finishName + "|" + variant + "|" + label + "|" + shape +
      (shape === 4 ? "|" + faceIdx : "");
    if(texCache[key]) return texCache[key];
    var c = document.createElement("canvas"); c.width = c.height = 256;
    var ctx = c.getContext("2d");
    var rnd = seededRand(key);
    ctx.fillStyle = f.base; ctx.fillRect(0,0,256,256);
    var g = ctx.createRadialGradient(96,80,8,128,128,205);
    g.addColorStop(0, f.hi); g.addColorStop(.38, f.base); g.addColorStop(1, f.deep);
    ctx.globalAlpha = .78; ctx.fillStyle = g; ctx.fillRect(0,0,256,256);
    ctx.globalAlpha = 1;
    var i, x, y;
    var inten = f.intensity == null ? .6 : f.intensity;
    if(f.pattern === "glitter"){
      for(i=0;i<Math.round(60 + 340*inten);i++){
        var cols = ["255,255,255","255,225,150","180,220,255","255,180,220"];
        ctx.fillStyle = "rgba(" + cols[Math.floor(rnd()*cols.length)] + "," +
          (.25 + rnd()*.75) + ")";
        var gx = rnd()*256, gy = rnd()*256, gr = .7 + rnd()*2.1;
        ctx.beginPath(); ctx.arc(gx, gy, gr, 0, 7); ctx.fill();
        if(rnd() < .12*inten + .02){
          ctx.strokeStyle = "rgba(255,255,255,.85)"; ctx.lineWidth = 1.1;
          var L = 5 + rnd()*7;
          ctx.beginPath();
          ctx.moveTo(gx-L, gy); ctx.lineTo(gx+L, gy);
          ctx.moveTo(gx, gy-L); ctx.lineTo(gx, gy+L);
          ctx.stroke();
        }
      }
    }else if(f.pattern === "stars"){
      for(i=0;i<5;i++){
        var ng = ctx.createRadialGradient(rnd()*256, rnd()*256, 2, rnd()*256, rnd()*256, 70+rnd()*70);
        ng.addColorStop(0, i%2 ? "rgba(255,120,200,.34)" : "rgba(90,160,255,.36)");
        ng.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = ng; ctx.fillRect(0,0,256,256);
      }
      for(i=0;i<Math.round(40 + 160*inten);i++){
        ctx.fillStyle = "rgba(255,255,255," + (.35+rnd()*.65) + ")";
        ctx.beginPath(); ctx.arc(rnd()*256, rnd()*256, rnd()<.08 ? 2.2 : 1.1, 0, 7); ctx.fill();
      }
    }else if(f.pattern === "vein" || f.pattern === "marble"){
      for(i=0;i<Math.round(3 + 12*inten);i++){
        ctx.strokeStyle = f.pattern === "marble"
          ? "rgba(122,96,58," + (.14+rnd()*.2) + ")"
          : "rgba(255,240,210," + (.07+rnd()*.15) + ")";
        ctx.lineWidth = .8 + rnd()*2.2;
        ctx.beginPath();
        x = rnd()*256; y = -10; ctx.moveTo(x,y);
        ctx.bezierCurveTo(x+(rnd()-.5)*130, 70, x+(rnd()-.5)*130, 170, x+(rnd()-.5)*90, 266);
        ctx.stroke();
      }
      for(i=0;i<260;i++){
        ctx.fillStyle = "rgba(255,255,255," + (rnd()*.13) + ")";
        ctx.fillRect(rnd()*256, rnd()*256, 1.6, 1.6);
      }
    }else if(f.pattern === "ember"){
      for(i=0;i<Math.round(120 + 520*inten);i++){
        ctx.fillStyle = rnd()<.16 ? "rgba(255,190,90," + (.3+rnd()*.6) + ")"
                                  : "rgba(30,10,2," + (.12+rnd()*.3) + ")";
        ctx.beginPath(); ctx.arc(rnd()*256, rnd()*256, .8+rnd()*2.4, 0, 7); ctx.fill();
      }
    }else{
      for(i=0;i<300;i++){
        ctx.fillStyle = "rgba(255,255,255," + (rnd()*.09) + ")";
        ctx.fillRect(rnd()*256, rnd()*256, 1.7, 1.7);
      }
    }
    if(shape === 4 && face && face.corners){
      drawCorners(ctx, face.corners, f.ink, true);
    }else{
      var halo = ctx.createRadialGradient(128,130,6,128,130,86);
      halo.addColorStop(0, "rgba(0,0,0,.26)"); halo.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = halo; ctx.fillRect(0,0,256,256);
      drawNumber(ctx, label, shape, f.ink, true);
    }
    var tex = new THREE.CanvasTexture(c);
    if(THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = renderer ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 4;
    texCache[key] = tex;
    return tex;
  }
  function bumpTexture(label, shape, face, faceIdx){
    var key = "bump|" + label + "|" + shape + (shape === 4 ? "|" + faceIdx : "");
    if(texCache[key]) return texCache[key];
    var c = document.createElement("canvas"); c.width = c.height = 256;
    var ctx = c.getContext("2d");
    ctx.fillStyle = "#8a8a8a"; ctx.fillRect(0,0,256,256);
    if(shape === 4 && face && face.corners) drawCorners(ctx, face.corners, "#1a1a1a", false);
    else drawNumber(ctx, label, shape, "#1a1a1a", false);
    var tex = new THREE.CanvasTexture(c);
    texCache[key] = tex;
    return tex;
  }

  /* ---------- dadi in scena ---------- */
  var blobGeo = null, blobTex = null;
  function materialsFor(item){
    var spec = item.spec;
    var variant = item.state === "scartato" ? "scartato" : spec.variant;
    var f = finishFor(variant);
    var built = buildShape(spec.shape);
    var flags = (item.crit ? "c" : "") + (item.state === "tenuto" ? "k" : "");
    var materials = spec.labels.map(function(label, fi){
      var mk = finishName + "|" + variant + "|" + label + "|" + spec.shape + "|" + flags +
        (spec.shape === 4 ? "|" + fi : "");
      if(!matCache[mk]){
        matCache[mk] = new THREE.MeshPhysicalMaterial({
          map: faceTexture(variant, label, spec.shape, built.faces[fi], fi),
          bumpMap: bumpTexture(label, spec.shape, built.faces[fi], fi), bumpScale: .35,
          roughness: f.rough, metalness: f.metal,
          clearcoat: f.clear, clearcoatRoughness: .26,
          envMapIntensity: .95,
          transparent: item.state === "scartato" || (f.opacity != null && f.opacity < 1),
          opacity: (f.opacity == null ? 1 : f.opacity) *
            (item.state === "scartato" ? .5 : 1),
          emissive: new THREE.Color(item.crit ? "#8a5a00" :
            (item.state === "tenuto" ? "#331a04" : "#000000")),
          emissiveIntensity: item.crit ? .5 : 1
        });
      }
      return matCache[mk];
    });
    var ek = finishName + "|edge|" + variant + (item.state === "scartato" ? "|s" : "");
    if(!matCache[ek]){
      matCache[ek] = new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(f.edge), roughness: .3, metalness: .65,
        clearcoat: .7, clearcoatRoughness: .22, envMapIntensity: 1.1,
        transparent: item.state === "scartato" || (f.opacity != null && f.opacity < 1),
        opacity: (f.opacity == null ? 1 : f.opacity) *
          (item.state === "scartato" ? .5 : 1)
      });
    }
    materials.push(matCache[ek]);
    return materials;
  }
  function clearItems(){
    items.forEach(function(it){
      scene.remove(it.mesh);
      if(it.blob){ scene.remove(it.blob); it.blob.material.dispose(); }
    });
    items = [];
  }
  function buildItems(specs, specIndices){
    clearItems();
    var scale = DiceEngine.scaleForCount(specs.length);
    if(!blobGeo) blobGeo = new THREE.PlaneGeometry(1,1);
    if(!blobTex) blobTex = softDotTexture();
    specs.forEach(function(spec, i){
      var built = buildShape(spec.shape);
      var item = {
        spec: spec, specIdx: specIndices ? specIndices[i] : i,
        built: built, scale: scale, state: "", crit: false, fumble: false,
        reported: false, body: DiceEngine.createBody(spec.shape, scale)
      };
      item.mesh = new THREE.Mesh(built.geometry, materialsFor(item));
      item.mesh.castShadow = true; item.mesh.receiveShadow = true;
      item.mesh.scale.setScalar(scale);
      scene.add(item.mesh);
      /* ombra di contatto morbida: si stringe quando il dado tocca */
      var blobMat = new THREE.MeshBasicMaterial({
        map: blobTex, color: 0x000000, transparent: true, opacity: .3,
        depthWrite: false
      });
      item.blob = new THREE.Mesh(blobGeo, blobMat);
      item.blob.rotation.x = -Math.PI/2;
      item.blob.renderOrder = 1;
      scene.add(item.blob);
      items.push(item);
    });
    return items;
  }
  function setBadge(text){
    var badge = $("#diceBadge");
    if(text){ badge.textContent = text; badge.hidden = false; }
    else badge.hidden = true;
  }
  var _qa = null, _qb = null;
  function syncMeshes(alpha){
    if(!_qa && typeof THREE !== "undefined"){ _qa = new THREE.Quaternion(); _qb = new THREE.Quaternion(); }
    items.forEach(function(it){
      var b = it.body;
      it.mesh.visible = b.active;
      it.blob.visible = b.active;
      if(!b.active) return;
      if(alpha != null && anim){
        it.mesh.position.set(
          b.prevP.x + (b.p.x-b.prevP.x)*alpha,
          b.prevP.y + (b.p.y-b.prevP.y)*alpha,
          b.prevP.z + (b.p.z-b.prevP.z)*alpha);
        _qa.set(b.prevQ.x,b.prevQ.y,b.prevQ.z,b.prevQ.w);
        _qb.set(b.q.x,b.q.y,b.q.z,b.q.w);
        _qa.slerp(_qb, alpha);
        it.mesh.quaternion.copy(_qa);
      }else{
        it.mesh.position.set(b.p.x, b.p.y, b.p.z);
        it.mesh.quaternion.set(b.q.x, b.q.y, b.q.z, b.q.w);
      }
      var floorY = DiceEngine.floorHeightAt(b.p.x, b.p.z);
      var h = clamp((b.p.y - b.inradius - floorY)/2.0, 0, 1);
      var bs = b.radius*2.35*(1+h*.85);
      it.blob.scale.set(bs, bs, 1);
      it.blob.position.set(b.p.x, floorY + .008 + it.specIdx*.0006, b.p.z);
      it.blob.material.opacity = .34*(1-h*.62);
    });
  }

  /* ---------- posa statica (cronologia / riposo): mostra il valore già
     letto, non partecipa mai a un lancio ---------- */
  function staticQuaternion(spec, faceIdx){
    var built = buildShape(spec.shape);
    if(spec.shape === 4){
      var def = DiceEngine.getShape(4);
      var vi = def.vertexValues.indexOf(spec.staticValue);
      if(vi < 0) vi = 0;
      var apex = built.verts[vi].clone().normalize();
      var target = V(0,.95,.31).normalize();
      var q = new THREE.Quaternion().setFromUnitVectors(apex, target);
      var yaw = new THREE.Quaternion().setFromAxisAngle(target, .6);
      return yaw.multiply(q);
    }
    var face = built.faces[faceIdx];
    var nW = spec.shape === 10 ? V(0,.88,.475).normalize() : V(0,.985,.17).normalize();
    var ref = V(0,0,-1);
    var upW = ref.clone().addScaledVector(nW, -ref.dot(nW)).normalize();
    var rightW = new THREE.Vector3().crossVectors(upW, nW);
    var bw = new THREE.Matrix4().makeBasis(rightW, upW, nW);
    var bf = new THREE.Matrix4().makeBasis(face.right, face.up, face.normal);
    return new THREE.Quaternion().setFromRotationMatrix(bw.multiply(bf.transpose()));
  }
  function supportHeight(built, q){
    var minY = Infinity, tmp = new THREE.Vector3();
    built.verts.forEach(function(v){
      tmp.copy(v).applyQuaternion(q);
      if(tmp.y < minY) minY = tmp.y;
    });
    return -minY;
  }
  function poseStatic(){
    var n = items.length;
    if(!n) return;
    var cols = n === 1 ? 1 : Math.ceil(Math.sqrt(n * (BX/BZ) * .92));
    cols = Math.min(cols, n);
    var rows = Math.ceil(n/cols);
    items.forEach(function(it, i){
      var col = i % cols, row = Math.floor(i/cols);
      var rowCount = Math.min(cols, n - row*cols);
      var q = staticQuaternion(it.spec, it.spec.staticFaceIdx || 0);
      var spacing = it.scale*2.05;
      it.body.p.x = (col-(rowCount-1)/2)*spacing;
      it.body.p.z = (row-(rows-1)/2)*spacing;
      it.body.p.y = supportHeight(it.built, q)*it.scale;
      it.body.q.x=q.x; it.body.q.y=q.y; it.body.q.z=q.z; it.body.q.w=q.w;
      it.body.active = true; it.body.asleep = true; it.body.settled = true;
      it.body.v.x=it.body.v.y=it.body.v.z=0;
      it.body.w.x=it.body.w.y=it.body.w.z=0;
      DiceEngine.updateWorldVerts(it.body);
    });
    syncMeshes(null);
  }
  function specsFromVisual(visual){
    var logical = visual.map(function(d){
      return { sides:d.sides, sign:d.sign, state:d.state, value:d.value, noCrit:d.noCrit };
    });
    var specs = physicalSpecsFor(logical);
    specs.forEach(function(sp){
      var d = logical[sp.logical];
      var def = DiceEngine.getShape(sp.shape);
      var faceValue = null;
      if(sp.role === "tens" || sp.role === "tensRaw")
        faceValue = Math.floor((d.sides===100 ? d.value%100 : d.value)/10)+1;
      else if(sp.role === "hundredsRaw") faceValue = Math.floor(d.value/100)+1;
      else if(sp.role === "units" || sp.role === "unitsRaw") faceValue = (d.value%10)+1;
      else if(sp.shape === 10 && sp.role === "single") faceValue = d.value===10 ? 1 : d.value+1;
      else faceValue = Math.min(d.value, sp.shape);
      sp.staticValue = d.value;
      sp.staticFaceIdx = Math.max(0, def.faces.map(function(f){ return f.value; }).indexOf(faceValue));
      sp.staticState = d.state || "";
      sp.staticCrit = !d.noCrit && d.sides===20 && d.value===20 && d.state!=="scartato";
      sp.staticFumble = !d.noCrit && d.sides===20 && d.value===1 && d.state!=="scartato";
    });
    return specs;
  }
  function showStatic(visual){
    if(!ok || anim || holdPreview) return false;
    if(!visual || !visual.length){ idle(); return true; }
    $("#dieFace").hidden = true;
    /* Stesso ultimo tiro già in posa: niente ricostruzione dei dadi a
       ogni sincronizzazione tra finestre. */
    var staticKey = JSON.stringify(visual.slice(0, MAX_VISUAL));
    if(staticKey === lastStaticKey && items.length){
      mode = "static";
      setBadge(visual.some(function(d){ return d.state === "scartato"; })
        ? "dado chiaro = scartato" : null);
      poseStatic(); renderOnce(); wakeLoop();
      return true;
    }
    lastStaticKey = staticKey;
    var specs = specsFromVisual(visual).slice(0, MAX_VISUAL);
    lastSpecs = specs;
    buildItems(specs);
    items.forEach(function(it){
      it.state = it.spec.staticState || "";
      it.crit = !!it.spec.staticCrit;
      it.fumble = !!it.spec.staticFumble;
      it.mesh.material = materialsFor(it);
    });
    mode = "static";
    setBadge(visual.some(function(d){ return d.state === "scartato"; })
      ? "dado chiaro = scartato" : null);
    poseStatic();
    renderOnce(); wakeLoop();
    return true;
  }
  function idle(){
    if(!ok || anim || holdPreview) return;
    showStatic([{ sides:20, value:20, sign:1, state:"", noCrit:true }]);
    mode = "idle";
  }

  /* ---------- suono sintetizzato e vibrazione ---------- */
  var audioCtx = null, noiseBuf = null, rollGain = null;
  var lastClickByType = {}, lastVibrate = 0;
  function ensureAudio(){
    if(!soundOn) return null;
    try{
      if(!audioCtx){
        var AC = window.AudioContext || window.webkitAudioContext;
        if(!AC) return null;
        audioCtx = new AC();
        noiseBuf = audioCtx.createBuffer(1, audioCtx.sampleRate*.15, audioCtx.sampleRate);
        var data = noiseBuf.getChannelData(0);
        for(var i=0;i<data.length;i++) data[i] = (Math.random()*2-1) * (1-i/data.length);
        /* rotolamento: rumore filtrato continuo, guadagno dal moto vero */
        var rollSrc = audioCtx.createBufferSource();
        rollSrc.buffer = noiseBuf; rollSrc.loop = true;
        var rollFilter = audioCtx.createBiquadFilter();
        rollFilter.type = "lowpass"; rollFilter.frequency.value = 420;
        rollGain = audioCtx.createGain(); rollGain.gain.value = 0;
        rollSrc.connect(rollFilter); rollFilter.connect(rollGain);
        rollGain.connect(audioCtx.destination);
        rollSrc.start();
      }
      if(audioCtx.state === "suspended") audioCtx.resume();
      return audioCtx;
    }catch(e){ return null; }
  }
  function click(type, impact){
    var now = performance.now();
    if(lastClickByType[type] && now - lastClickByType[type] < 36) return;
    lastClickByType[type] = now;
    var ctx = ensureAudio();
    if(!ctx) return;
    var vol = clamp(impact/11, .03, .5);
    var src = ctx.createBufferSource(); src.buffer = noiseBuf;
    var filter = ctx.createBiquadFilter();
    var osc = ctx.createOscillator(); osc.type = "sine";
    var dur = .09, oscVol = vol*.5;
    if(type === "floor" || type === "table"){
      filter.type = "lowpass"; filter.frequency.value = 520 + Math.random()*260;
      osc.frequency.value = 95 + Math.random()*45; dur = .11; oscVol = vol*.85;
    }else if(type === "wall"){
      filter.type = "bandpass"; filter.frequency.value = 720 + Math.random()*420; filter.Q.value = 8;
      osc.frequency.value = 210 + Math.random()*90;
    }else{ /* dado contro dado: schiocco più acuto e breve */
      filter.type = "bandpass"; filter.frequency.value = 2300 + Math.random()*1200; filter.Q.value = 7;
      osc.frequency.value = 640 + Math.random()*260; dur = .06; oscVol = vol*.3;
    }
    var gain = ctx.createGain();
    gain.gain.setValueAtTime(vol, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(.0001, ctx.currentTime + dur);
    src.connect(filter); filter.connect(gain); gain.connect(ctx.destination);
    src.start(); src.stop(ctx.currentTime + dur + .02);
    var og = ctx.createGain();
    og.gain.setValueAtTime(oscVol, ctx.currentTime);
    og.gain.exponentialRampToValueAtTime(.0001, ctx.currentTime + dur*.8);
    osc.connect(og); og.connect(ctx.destination);
    osc.start(); osc.stop(ctx.currentTime + dur);
  }
  function vibrate(pattern){
    var now = performance.now();
    if(now - lastVibrate < 110) return;
    lastVibrate = now;
    /* senza un gesto dell'utente il browser blocca e logga errore */
    if(navigator.vibrate &&
       (!navigator.userActivation || navigator.userActivation.hasBeenActive))
      try{ navigator.vibrate(pattern); }catch(e){}
  }
  function updateRollingSound(){
    if(!audioCtx || !rollGain) return;
    var intensity = 0;
    if(anim){
      items.forEach(function(it){
        var b = it.body;
        if(b.active && b.grounded && !b.asleep){
          var sp = Math.sqrt(b.v.x*b.v.x + b.v.z*b.v.z);
          var an = Math.sqrt(b.w.x*b.w.x + b.w.y*b.w.y + b.w.z*b.w.z);
          intensity += clamp(sp*.22 + an*.045, 0, 1);
        }
      });
    }
    var target = soundOn ? clamp(intensity*.055, 0, .15) : 0;
    rollGain.gain.setTargetAtTime(target, audioCtx.currentTime, .05);
  }

  /* ---------- vassoio, luci, particelle ---------- */
  function leatherTexture(){
    var c = document.createElement("canvas"); c.width = 640; c.height = 400;
    var ctx = c.getContext("2d"), rnd = seededRand("cuoio");
    ctx.fillStyle = "#33200f"; ctx.fillRect(0,0,640,400);
    var g = ctx.createRadialGradient(320,190,40,320,200,430);
    g.addColorStop(0,"#4a2f18"); g.addColorStop(.6,"#38220f"); g.addColorStop(1,"#201204");
    ctx.fillStyle = g; ctx.fillRect(0,0,640,400);
    for(var i=0;i<9000;i++){
      ctx.fillStyle = rnd()<.5 ? "rgba(0,0,0,"+(rnd()*.22)+")" : "rgba(255,205,150,"+(rnd()*.07)+")";
      ctx.fillRect(rnd()*640, rnd()*400, 1.8, 1.2);
    }
    ctx.strokeStyle = "rgba(232,196,130,.34)"; ctx.lineWidth = 2.4;
    ctx.setLineDash([9,7]); ctx.strokeRect(26,26,588,348); ctx.setLineDash([]);
    ctx.strokeStyle = "rgba(232,196,130,.15)"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(320,200,104,0,7); ctx.stroke();
    ctx.beginPath(); ctx.arc(320,200,88,0,7); ctx.stroke();
    ctx.save(); ctx.translate(320,200); ctx.rotate(Math.PI/4);
    ctx.strokeRect(-62,-62,124,124); ctx.restore();
    var tex = new THREE.CanvasTexture(c);
    if(THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    return tex;
  }
  function woodTexture(){
    var c = document.createElement("canvas"); c.width = 512; c.height = 128;
    var ctx = c.getContext("2d"), rnd = seededRand("legno");
    ctx.fillStyle = "#5a3a1c"; ctx.fillRect(0,0,512,128);
    for(var i=0;i<46;i++){
      var y = rnd()*128;
      ctx.strokeStyle = rnd()<.55 ? "rgba(38,20,6,"+(.25+rnd()*.4)+")"
                                   : "rgba(196,138,74,"+(.16+rnd()*.3)+")";
      ctx.lineWidth = .8 + rnd()*3.2;
      ctx.beginPath(); ctx.moveTo(-6,y);
      ctx.bezierCurveTo(150, y+(rnd()-.5)*14, 350, y+(rnd()-.5)*14, 518, y+(rnd()-.5)*8);
      ctx.stroke();
    }
    var tex = new THREE.CanvasTexture(c);
    if(THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    return tex;
  }
  function softDotTexture(){
    var c = document.createElement("canvas"); c.width = c.height = 64;
    var ctx = c.getContext("2d");
    var g = ctx.createRadialGradient(32,32,2,32,32,30);
    g.addColorStop(0,"rgba(255,255,255,1)");
    g.addColorStop(.4,"rgba(255,255,255,.55)");
    g.addColorStop(1,"rgba(255,255,255,0)");
    ctx.fillStyle = g; ctx.fillRect(0,0,64,64);
    return new THREE.CanvasTexture(c);
  }
  var trayLeatherTex = null, trayWoodTex = null;
  function buildTray(){
    if(!trayLeatherTex) trayLeatherTex = leatherTexture();
    if(!trayWoodTex) trayWoodTex = woodTexture();
    tray = new THREE.Group();
    var floor = new THREE.Mesh(
      new THREE.BoxGeometry(BX*2+.56, .18, BZ*2+.56),
      new THREE.MeshStandardMaterial({ map:trayLeatherTex, roughness:.86, metalness:0,
                                       envMapIntensity:.3 }));
    floor.position.y = -.09;
    floor.receiveShadow = true;
    tray.add(floor);
    var wood = new THREE.MeshStandardMaterial({ map:trayWoodTex, roughness:.52,
                                                metalness:.05, envMapIntensity:.55 });
    var railGeoLong = THREE.RoundedBoxGeometry
      ? new THREE.RoundedBoxGeometry(BX*2+.84, .46, .3, 3, .09)
      : new THREE.BoxGeometry(BX*2+.84, .46, .3);
    var railGeoShort = THREE.RoundedBoxGeometry
      ? new THREE.RoundedBoxGeometry(.3, .46, BZ*2+.84, 3, .09)
      : new THREE.BoxGeometry(.3, .46, BZ*2+.84);
    [[0, BZ+.15, railGeoLong],[0, -BZ-.15, railGeoLong]].forEach(function(r){
      var m = new THREE.Mesh(r[2], wood);
      m.position.set(r[0], .13, r[1]); m.castShadow = true; m.receiveShadow = true;
      tray.add(m);
    });
    [[BX+.15,0],[-BX-.15,0]].forEach(function(r){
      var m = new THREE.Mesh(railGeoShort, wood);
      m.position.set(r[0], .13, r[1]); m.castShadow = true; m.receiveShadow = true;
      tray.add(m);
    });
    scene.add(tray);
  }
  function makeAmbientEmbers(){
    var n = 42, posArr = new Float32Array(n*3), speeds = [];
    for(var i=0;i<n;i++){
      posArr[i*3] = (Math.random()-.5)*BX*2;
      posArr[i*3+1] = Math.random()*2.4;
      posArr[i*3+2] = (Math.random()-.5)*BZ*2;
      speeds.push(.12 + Math.random()*.3);
    }
    var geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(posArr,3));
    var mat = new THREE.PointsMaterial({ size:.055, map:softDotTexture(), color:0xffa04a,
      transparent:true, opacity:.55, depthWrite:false, blending:THREE.AdditiveBlending });
    ambient = { points:new THREE.Points(geo, mat), speeds:speeds };
    scene.add(ambient.points);
  }
  function burst(origin, kind){
    if(reducedMotion()) return;
    var n = kind === "crit" ? 90 : 46;
    var posArr = new Float32Array(n*3), vels = [];
    for(var i=0;i<n;i++){
      posArr[i*3] = origin.x; posArr[i*3+1] = origin.y; posArr[i*3+2] = origin.z;
      var a = Math.random()*Math.PI*2, sp = .5 + Math.random()*1.7;
      vels.push(V(Math.cos(a)*sp, 1.1 + Math.random()*2.1, Math.sin(a)*sp));
    }
    var geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(posArr,3));
    var mat = new THREE.PointsMaterial({
      size: kind === "crit" ? .1 : .24, map:softDotTexture(),
      color: kind === "crit" ? 0xffb85c : 0x9a938a,
      transparent:true, opacity: kind === "crit" ? .95 : .34, depthWrite:false,
      blending: kind === "crit" ? THREE.AdditiveBlending : THREE.NormalBlending });
    var points = new THREE.Points(geo, mat);
    scene.add(points);
    bursts.push({ points:points, vels:vels, life:0, max: kind === "crit" ? 1.5 : 1.9,
                  kind:kind });
    if(flashLight){
      flashLight.position.copy(origin).y += .8;
      flashLight.color.set(kind === "crit" ? 0xffa63c : 0x8a97a5);
      flashLight.intensity = kind === "crit" ? 26 : 8;
    }
  }
  function updateParticles(dt){
    if(ambient && ambient.points.visible){
      var arr = ambient.points.geometry.attributes.position.array;
      for(var i=0;i<ambient.speeds.length;i++){
        arr[i*3+1] += ambient.speeds[i]*dt;
        arr[i*3] += Math.sin(elapsed*1.7 + i)*.12*dt;
        if(arr[i*3+1] > 2.7){
          arr[i*3+1] = .05;
          arr[i*3] = (Math.random()-.5)*BX*2;
          arr[i*3+2] = (Math.random()-.5)*BZ*2;
        }
      }
      ambient.points.geometry.attributes.position.needsUpdate = true;
    }
    bursts = bursts.filter(function(b){
      b.life += dt;
      var arr = b.points.geometry.attributes.position.array;
      for(var i=0;i<b.vels.length;i++){
        var v = b.vels[i];
        v.y += (b.kind === "crit" ? 1.15 : .55)*dt;
        v.multiplyScalar(Math.exp(-1.5*dt));
        arr[i*3] += v.x*dt; arr[i*3+1] += v.y*dt; arr[i*3+2] += v.z*dt;
      }
      b.points.geometry.attributes.position.needsUpdate = true;
      b.points.material.opacity = (b.kind === "crit" ? .95 : .34) *
        clamp(1 - b.life/b.max, 0, 1);
      if(b.life >= b.max){
        scene.remove(b.points);
        b.points.geometry.dispose(); b.points.material.dispose();
        return false;
      }
      return true;
    });
    if(flashLight && flashLight.intensity > 0)
      flashLight.intensity = Math.max(0, flashLight.intensity - dt*30);
  }

  /* 1.5.1: in finestra piccola (pannello Dadi staccato o telefono) il
     vassoio è lo stesso ma i dadi sembravano sbattere troppo sulle
     pareti. La velocità iniziale scala con la larghezza del palco
     (riferimento ~760px della sezione Dadi principale = energia
     piena, minimo -12%) e la parete restituisce un filo meno:
     finestra principale desktop intatta, fisica vera e lettura a
     dado fermo invariate. */
  function trayEnergyScale(){
    if(!wrap) return 1;
    var w = wrap.clientWidth || 0;
    if(w < 10) return 0.88;
    /* 2.1.0: proporzionale in entrambe le direzioni — palco piccolo
       più gentile (come 1.5.1), palco grande un filo più energico
       perché il vassoio è davvero più largo. Riferimento 760px. */
    return clamp(Math.sqrt(w/760), 0.84, 1.02);
  }

  /* ---------- lancio fisico ---------- */
  function throwSpecs(specs, opts, cb){
    ensure();
    if(!ok || !specs || !specs.length) return false;
    previewSpin = false;
    holdPreview = null;
    lastStaticKey = null;
    $("#dieFace").hidden = true;
    ensureAudio();
    anim = null; /* un nuovo lancio sostituisce quello in corso */
    lastSpecs = specs;
    lastStates = null;
    var batches = [], curBatch = [];
    specs.forEach(function(sp, i){
      if(curBatch.length >= MAX_VISUAL && sp.logical !== specs[i-1].logical){
        batches.push(curBatch); curBatch = [];
      }
      curBatch.push(sp);
    });
    if(curBatch.length) batches.push(curBatch);
    var readings = specs.map(function(){ return null; });
    var batchIdx = 0, settledBefore = 0, batchOffset = 0;
    function startBatch(){
      var batch = batches[batchIdx];
      var indices = batch.map(function(_, j){ return batchOffset + j; });
      buildItems(batch, indices);
      var bodies = items.map(function(it){ return it.body; });
      var throwOpts = {};
      if(opts && opts.throwOpts){
        throwOpts.dirX = opts.throwOpts.dirX;
        throwOpts.dirZ = opts.throwOpts.dirZ;
        throwOpts.speed = opts.throwOpts.speed;
        throwOpts.spawn = opts.throwOpts.spawn || null;
      }
      throwOpts.reduced = !!(opts && opts.reduced);
      throwOpts.energyScale = trayEnergyScale();
      if(DiceEngine.PARAMS){
        DiceEngine.PARAMS.wallRest = clamp(
          0.46 - (1 - throwOpts.energyScale) * 0.65, 0.34, 0.48);
        DiceEngine.PARAMS.wallMu = clamp(
          0.25 + (1 - throwOpts.energyScale) * 0.5, 0.18, 0.45);
      }
      if(throwOpts.spawn && typeof BraciereDiceGesture !== "undefined"){
        var sp = throwOpts.spawn;
        BraciereDiceGesture.makeSpawnThrow(DiceEngine, bodies, {
          x:sp.x, z:sp.z, dirX:sp.dirX, dirZ:sp.dirZ, speed:sp.speed,
          vy:sp.vy, height:sp.height, reduced:throwOpts.reduced,
          energyScale:throwOpts.energyScale }, Math.random);
      }else{
        DiceEngine.makeThrow(bodies, throwOpts, Math.random);
      }
      mode = "throwing";
      setBadge(batches.length > 1
        ? "gruppo " + (batchIdx+1) + " di " + batches.length : null);
      anim = {
        bodies: bodies, t: 0, rounds: 0,
        onSettledBatch: function(batchReadings){
          batchReadings.forEach(function(v, j){
            readings[batchOffset + j] = v;
          });
          settledBefore += batch.length;
          batchOffset += batch.length;
          batchIdx++;
          if(batchIdx < batches.length){
            if(cb && cb.onProgress) cb.onProgress(settledBefore, specs.length);
            startBatch();
          }else{
            anim = null;
            mode = "settled";
            if(pendingTrayResize){
              pendingTrayResize = false;
              resize();
            }
            syncMeshes(null);
            updateRollingSound();
            if(cb && cb.onDone) cb.onDone(readings);
          }
        },
        validate: opts && opts.validate,
        readingsSoFar: readings,
        batchStart: batchOffset,
        onProgress: function(){
          if(!cb || !cb.onProgress) return;
          var settled = settledBefore + items.filter(function(it){
            return it.body.settled && !it.body.cocked;
          }).length;
          cb.onProgress(Math.min(settled, specs.length), specs.length);
        }
      };
      accumulator = 0;
      syncMeshes(null);
    }
    startBatch();
    wakeLoop();
    return true;
  }
  function handleSettled(){
    if(!anim) return;
    var bodies = anim.bodies;
    if(!DiceEngine.allSettled(bodies)) return;
    var badItems = items.filter(function(it){ return it.body.cocked; });
    var batchReadings = items.map(function(it){
      return DiceEngine.read(it.body).value;
    });
    var rejectIdx = [];
    if(!badItems.length && anim.validate){
      var full = anim.readingsSoFar.slice();
      batchReadings.forEach(function(v, j){ full[anim.batchStart + j] = v; });
      rejectIdx = anim.validate(full) || [];
      rejectIdx = rejectIdx.filter(function(si){
        return si >= anim.batchStart && si < anim.batchStart + items.length;
      });
    }
    var toRethrow = badItems.slice();
    rejectIdx.forEach(function(si){
      var it = items[si - anim.batchStart];
      if(it && toRethrow.indexOf(it) < 0) toRethrow.push(it);
    });
    if(toRethrow.length && anim.rounds < (rejectIdx.length ? 80 : 6)){
      anim.rounds++;
      var cocked = badItems.length > 0;
      setBadge(cocked
        ? (badItems.some(function(it){ return it.body.out; })
            ? "dado fuori dal vassoio: rilanciato"
            : "dado viziato: rilanciato")
        : "valore fuori intervallo: rilanciato");
      var avoid = items.filter(function(it){
        return toRethrow.indexOf(it) < 0;
      }).map(function(it){ return { x:it.body.p.x, z:it.body.p.z }; });
      toRethrow.forEach(function(it){ it.reported = false; });
      DiceEngine.makeThrow(toRethrow.map(function(it){ return it.body; }),
        { gentle:true, avoid:avoid, reduced:reducedMotion(),
          energyScale:trayEnergyScale() }, Math.random);
      anim.t = 0;
      return;
    }
    var done = anim.onSettledBatch;
    done(batchReadings);
  }
  function markResults(states){
    lastStates = states;
    var anyDiscarded = false, anyCrit = false;
    items.forEach(function(it){
      var st = states[it.specIdx];
      if(!st) return;
      it.state = st.state || "";
      it.crit = !!st.crit;
      it.fumble = !!st.fumble;
      if(it.state === "scartato") anyDiscarded = true;
      it.mesh.material = materialsFor(it);
      if(it.crit){ burst(it.mesh.position.clone(), "crit"); anyCrit = true; }
      else if(it.fumble) burst(it.mesh.position.clone(), "fumble");
    });
    if(anyCrit) vibrate([18,45,32]);
    else vibrate(12);
    if(anyDiscarded) setBadge("dado chiaro = scartato");
    else if(lastSpecs && lastSpecs.length > MAX_VISUAL)
      setBadge("+" + (lastSpecs.length-MAX_VISUAL) + " dadi nel dettaglio");
    else setBadge(null);
    renderOnce();
  }

  /* ---------- anteprima shake (3.0.0 modulo G) ----------
     Dadi "tenuti in mano": seguono il puntatore tremando in
     proporzione all'agitazione. Solo visiva: alla release
     throwSpecs ricostruisce i corpi e li ri-orienta a caso
     (uniforme), quindi questa posa non guida il risultato. */
  function trayPoint(clientX, clientY){
    if(!ok || !camera || !wrap) return null;
    var rect = wrap.getBoundingClientRect();
    if(rect.width < 10 || rect.height < 10) return null;
    var v = new THREE.Vector3(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1, 0.5).unproject(camera);
    var dir = v.sub(camera.position);
    if(Math.abs(dir.y) < 1e-6) return null;
    /* piano alla quota della mano: il dado appare sotto il dito,
       non spostato dalla prospettiva come sul fondo */
    var t = (1.35 - camera.position.y) / dir.y;
    if(!(t > 0)) return null;
    var x = camera.position.x + dir.x * t;
    var z = camera.position.z + dir.z * t;
    return { x: clamp(x, -(BX - 0.62), BX - 0.62),
             z: clamp(z, -(BZ - 0.62), BZ - 0.62),
             inside: Math.abs(x) <= BX && Math.abs(z) <= BZ };
  }
  function holdStart(specs, point){
    if(!ok || anim || !specs || !specs.length) return false;
    if(typeof BraciereDiceGesture === "undefined") return false;
    previewSpin = false;
    lastStaticKey = null;
    $("#dieFace").hidden = true;
    buildItems(specs.slice(0, MAX_VISUAL));
    var maxRadius = 0;
    items.forEach(function(it){ maxRadius = Math.max(maxRadius, it.body.radius); });
    holdPreview = {
      point: { x:point.x, z:point.z },
      smooth: { x:point.x, z:point.z },
      energy: 0, t: 0,
      offsets: BraciereDiceGesture.clusterOffsets(
        items.length, maxRadius * 2 * 0.94),
      axes: items.map(function(_, i){
        var a = i * 2.39996;
        return new THREE.Vector3(Math.cos(a), 0.55, Math.sin(a)).normalize();
      })
    };
    items.forEach(function(it){
      it.body.active = true; it.body.asleep = false; it.body.settled = false;
    });
    mode = "hold";
    setBadge("Agita e rilascia per lanciare");
    updateHold(0);
    syncMeshes(null);
    renderOnce();
    wakeLoop();
    return true;
  }
  function holdMove(point, energy){
    if(!holdPreview || !point) return;
    holdPreview.point.x = clamp(point.x, -(BX - 0.62), BX - 0.62);
    holdPreview.point.z = clamp(point.z, -(BZ - 0.62), BZ - 0.62);
    holdPreview.energy = clamp(energy || 0, 0, 3);
  }
  var _holdQ = null;
  function updateHold(dt){
    if(!holdPreview) return;
    holdPreview.t += dt;
    var k = dt > 0 ? 1 - Math.exp(-dt * 16) : 1; /* inseguimento morbido */
    holdPreview.smooth.x += (holdPreview.point.x - holdPreview.smooth.x) * k;
    holdPreview.smooth.z += (holdPreview.point.z - holdPreview.smooth.z) * k;
    if(!_holdQ && typeof THREE !== "undefined") _holdQ = new THREE.Quaternion();
    var reduced = reducedMotion();
    items.forEach(function(it, i){
      var pose = BraciereDiceGesture.holdPose(holdPreview.smooth,
        holdPreview.offsets[i], holdPreview.t, holdPreview.energy, i, reduced);
      it.body.p.x = clamp(pose.x, -(BX - 0.3), BX - 0.3);
      it.body.p.y = pose.y;
      it.body.p.z = clamp(pose.z, -(BZ - 0.3), BZ - 0.3);
      if(dt > 0 && !reduced && _holdQ){
        _holdQ.setFromAxisAngle(holdPreview.axes[i],
          dt * (2.1 + holdPreview.energy * 3.4));
        var q = it.body.q;
        var cur = new THREE.Quaternion(q.x, q.y, q.z, q.w).premultiply(_holdQ);
        q.x = cur.x; q.y = cur.y; q.z = cur.z; q.w = cur.w;
      }
      it.body.prevP.x = it.body.p.x; it.body.prevP.y = it.body.p.y;
      it.body.prevP.z = it.body.p.z;
      it.body.prevQ.x = it.body.q.x; it.body.prevQ.y = it.body.q.y;
      it.body.prevQ.z = it.body.q.z; it.body.prevQ.w = it.body.q.w;
      DiceEngine.updateWorldVerts(it.body);
    });
  }
  function holdCancel(visual){
    if(!holdPreview) return;
    holdPreview = null;
    setBadge(null);
    if(visual && visual.length) showStatic(visual);
    else idle();
  }

  /* ---------- scena ---------- */
  function resize(){
    if(!ok || !wrap) return;
    var w = wrap.clientWidth, h = wrap.clientHeight;
    if(w < 10 || h < 10) return;
    /* vassoio proporzionale al palco: mai a metà rotolamento */
    var want = desiredTrayScale(w, h);
    if(Math.abs(want.x - trayScaleX) > .04 ||
       Math.abs(want.z - trayScaleZ) > .04){
      if(anim) pendingTrayResize = true;
      else applyTrayScale(want.x, want.z);
    }
    renderer.setSize(w, h, false);
    camera.aspect = w/h;
    /* 2.1.0: distanza continua che inquadra tutto il vassoio (bordi
       inclusi) a qualunque dimensione di finestra: niente più salti
       a scaglioni né vassoio tagliato ai lati in finestre strette. */
    var tanHalf = Math.tan(20 * Math.PI / 180); /* FOV verticale 40 */
    var dWide = (BX + .45) / (tanHalf * camera.aspect);
    var dTall = ((BZ + .5) * .72 + .35) / tanHalf;
    var d = clamp(Math.max(dWide, dTall), 6.0, 13.5);
    /* prospettiva un po' più bassa e ravvicinata, come al tavolo */
    camera.position.set(0, d*.60, d*.80);
    camera.lookAt(0, -.02, .10);
    camera.updateProjectionMatrix();
    if(mode === "static" || mode === "idle") poseStatic();
    else syncMeshes(null);
    renderOnce();
    wakeLoop();
  }
  function renderOnce(){ if(ok) renderer.render(scene, camera); }
  var stepEvents = [];
  /* Il loop gira solo quando serve: palco visibile (braci, anteprima)
     o tiro in corso. Se il palco viene nascosto a metà tiro (overlay
     chiuso, cambio sezione) la fisica continua comunque fino a dadi
     fermi: l'iniziativa non resta mai appesa. */
  function wakeLoop(){
    if(!ok || loopRunning) return;
    loopRunning = true;
    requestAnimationFrame(loop);
  }
  function loop(now){
    loopRunning = false;
    if(!ok) return;
    if(document.hidden){ lastTime = now; return; }
    var dtRaw = Math.min(.05, (now-lastTime)/1000 || .016);
    lastTime = now;
    var rect = wrap ? wrap.getBoundingClientRect() : { width:0, height:0 };
    var visible = rect.width >= 10 && rect.height >= 10;
    if(visible){
      elapsed += dtRaw;
      frameEMA = frameEMA*.94 + (dtRaw*1000)*.06;
      if(++frameCount % 90 === 0 && frameEMA > 25 && quality > 0){
        quality--;
        renderer.setPixelRatio(quality === 1 ? Math.min(window.devicePixelRatio||1, 1.4) : 1);
        resize();
      }
      if(emberLight)
        emberLight.intensity = 13 + Math.sin(elapsed*7.3)*1.7 + Math.sin(elapsed*13.7)*1.2;
    }
    if(anim){
      /* timestep fisico fisso, indipendente dal refresh rate */
      accumulator += dtRaw;
      var guard = 0;
      while(accumulator >= STEP && anim && guard++ < 24){
        stepEvents.length = 0;
        DiceEngine.step(anim.bodies, STEP, stepEvents);
        anim.t += STEP;
        accumulator -= STEP;
        stepEvents.forEach(function(ev){
          click(ev.type, ev.impact);
          if(ev.impact > 5.6) vibrate(9);
        });
        var newly = false;
        items.forEach(function(it){
          if(it.body.settled && !it.body.cocked && !it.reported){
            it.reported = true; newly = true;
          }
        });
        if(newly && anim.onProgress) anim.onProgress();
        handleSettled();
      }
      if(accumulator > STEP*4) accumulator = 0;
      if(visible) syncMeshes(clamp(accumulator/STEP, 0, 1));
      updateRollingSound();
    }else if(visible){
      if(holdPreview) updateHold(dtRaw);
      syncMeshes(null);
      if(previewSpin && items.length && typeof THREE !== "undefined"){
        var ang = dtRaw * .55;
        items.forEach(function(it){
          if(it.mesh.visible)
            it.mesh.rotateOnWorldAxis(new THREE.Vector3(0,1,0), ang);
        });
      }
    }
    if(visible){
      updateParticles(dtRaw);
      renderOnce();
    }
    if(anim || visible) wakeLoop();
  }
  /* WebGL creato solo al primo uso vero (sezione Dadi o un tiro):
     una finestra staccata Schede/Mostri non consuma un contesto GPU
     né gira a vuoto. */
  function ensure(){
    if(initTried) return ok;
    initTried = true;
    wrap = $("#diceCanvasWrap");
    try{
      if(typeof THREE === "undefined" || typeof DiceEngine === "undefined" ||
         !window.WebGLRenderingContext) throw new Error("no-webgl");
      renderer = new THREE.WebGLRenderer({ antialias:true, alpha:true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio||1, 2));
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFShadowMap;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.13;
      if(THREE.SRGBColorSpace) renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.domElement.setAttribute("aria-hidden","true");
      wrap.appendChild(renderer.domElement);
      wrap.appendChild($("#diceBadge"));
      renderer.domElement.addEventListener("webglcontextlost", function(e){
        e.preventDefault(); ok = false;
        $("#dieFace").hidden = false;
        if(anim){
          var done = anim.onSettledBatch;
          var readings = items.map(function(it){ return DiceEngine.read(it.body).value; });
          anim = null;
          if(done) done(readings);
        }
      });
      scene = new THREE.Scene();
      camera = new THREE.PerspectiveCamera(40, 1.6, .1, 60);
      try{
        var envScene = new THREE.Scene();
        var mkPanel = function(color, intensity, x,y,z, w,h){
          var m = new THREE.Mesh(new THREE.PlaneGeometry(w,h),
            new THREE.MeshBasicMaterial({ color:new THREE.Color(color).multiplyScalar(intensity) }));
          m.position.set(x,y,z); m.lookAt(0,0,0); envScene.add(m);
        };
        mkPanel(0xffd9a8, 5, 3, 6, 3, 7, 4);
        mkPanel(0x9db8ff, 2.2, -6, 3, -2, 6, 4);
        mkPanel(0xff7a2c, 2.6, -4, 1.2, 5, 4, 2.4);
        mkPanel(0x3a2a18, 1, 0, -6, 0, 10, 10);
        var pmrem = new THREE.PMREMGenerator(renderer);
        scene.environment = pmrem.fromScene(envScene, .05).texture;
        if("environmentIntensity" in scene) scene.environmentIntensity = .55;
      }catch(e){ /* senza ambiente i dadi restano leggibili */ }
      scene.add(new THREE.HemisphereLight(0xfff2dd, 0x3a2412, .5));
      var key = new THREE.DirectionalLight(0xffe3ba, 2.7);
      keyLight = key;
      key.position.set(4.2, 7.5, 3.4);
      key.castShadow = true;
      key.shadow.mapSize.set(2048,2048);
      key.shadow.camera.left = -(BX + 2); key.shadow.camera.right = BX + 2;
      key.shadow.camera.top = BZ + 2.4; key.shadow.camera.bottom = -(BZ + 2.4);
      key.shadow.camera.far = 22;
      key.shadow.bias = -0.0003;
      key.shadow.radius = 3;
      scene.add(key);
      var fill = new THREE.DirectionalLight(0xaec6ff, .75);
      fill.position.set(-5, 3.2, -2.6);
      scene.add(fill);
      emberLight = new THREE.PointLight(0xff7a2c, 13, 13, 2);
      emberLight.position.set(-3.9, 1.7, 2.6);
      scene.add(emberLight);
      flashLight = new THREE.PointLight(0xffa63c, 0, 9, 2);
      flashLight.position.set(0, 1.4, 0);
      scene.add(flashLight);
      buildTray();
      makeAmbientEmbers();
      ok = true;
      $("#dieFace").hidden = true;
      if(window.ResizeObserver) new ResizeObserver(resize).observe(wrap);
      window.addEventListener("resize", resize);
      document.addEventListener("visibilitychange", function(){
        if(!document.hidden) wakeLoop();
      });
      resize();
      wakeLoop();
    }catch(e){
      ok = false;
      var face = $("#dieFace");
      if(face) face.hidden = false;
    }
    return ok;
  }
  function setFinish(name){
    if(!FINISHES[name]) return;
    if(name === finishName) return;
    finishName = name;
    if(!ok) return;
    /* ricolora sul posto: pose e fisica non si toccano */
    items.forEach(function(it){ it.mesh.material = materialsFor(it); });
    renderOnce();
  }
  function setSound(on){
    soundOn = !!on;
    if(!soundOn && rollGain && audioCtx)
      rollGain.gain.setTargetAtTime(0, audioCtx.currentTime, .03);
  }
  function debugState(){
    return {
      mode: mode, rolling: !!anim, energyScale: trayEnergyScale(),
      trayScale: TRAY_SCALE, trayScaleX: trayScaleX, trayScaleZ: trayScaleZ,
      bounds: { x: BX, z: BZ },
      stage: wrap ? { w: wrap.clientWidth, h: wrap.clientHeight } : null,
      cameraDistance: camera ? camera.position.length() : null,
      items: items.map(function(it){
        var r = DiceEngine.read(it.body);
        return {
          shape: it.spec.shape, role: it.spec.role, specIdx: it.specIdx,
          labels: it.spec.labels, state: it.state,
          pos: [it.body.p.x, it.body.p.y, it.body.p.z],
          reading: r.value, alignment: r.alignment,
          settled: it.body.settled, cocked: it.body.cocked, asleep: it.body.asleep
        };
      })
    };
  }
  /* Niente WebGL all'avvio: ensure() lo crea al primo uso (mai in
     modalità giocatori, dove i dadi non servono). */
  var api = { throwSpecs: throwSpecs, markResults: markResults,
    resize: resize, showStatic: showStatic, idle: idle,
    ensure: function(){
      return window.__BRACIERE_PLAYER_MODE__ ? false : ensure();
    },
    setFinish: setFinish, setCustomFinish: setCustomFinish, setSound: setSound, debugState: debugState,
    setPreviewSpin: function(on){
      previewSpin = !!on && !reducedMotion();
      if(previewSpin) wakeLoop();
    },
    trayPoint: trayPoint, holdStart: holdStart,
    holdMove: holdMove, holdCancel: holdCancel,
    available: function(){ return ok; },
    rolling: function(){ return !!anim; } };
  if(typeof window !== "undefined") window.__braciereDice = api;
  return api;
})();
var historyFilter = "tutte";
var editingHistoryId = null;
function renderHistory(){
  if(!isShown($("#tab-dadi"))) return;
  var ul = $("#historyList");
  $$("[data-history-filter]").forEach(function(b){
    b.setAttribute("aria-pressed",
      b.getAttribute("data-history-filter") === historyFilter ? "true" : "false");
  });
  if(!state.history.length){
    ul.innerHTML = '<li class="history-empty" style="border:0">Nessun tiro ancora. Il primo 20 naturale ti aspetta.</li>';
    return;
  }
  var rows = state.history.map(function(h, idx){ return { h:h, idx:idx }; })
    .filter(function(r){
      return historyFilter !== "importanti" || r.h.important;
    });
  if(!rows.length){
    ul.innerHTML = '<li class="history-empty" style="border:0">Nessun tiro importante: tocca ★ su una voce per segnarla.</li>';
    return;
  }
  ul.innerHTML = rows.map(function(r){
    var h = r.h, idx = r.idx;
    var cls = (h.nat === 20 ? "crit" : h.nat === 1 ? "fumble" : "") +
      (h.important ? " important" : "");
    var time = new Date(h.time).toLocaleTimeString("it-IT",{hour:"2-digit",minute:"2-digit"});
    var title = rollTitle(h);
    var middle = editingHistoryId === h.id
      ? '<span class="rename-row"><input type="text" maxlength="80" data-rename-input="' +
        esc(h.id) + '" value="' + esc(h.name || "") +
        '" placeholder="Nome del tiro (vuoto = senza nome)" aria-label="Nuovo nome del tiro">' +
        '<button type="button" class="btn small primary" data-rename-save="' + esc(h.id) + '">Salva</button>' +
        '<button type="button" class="btn small" data-rename-cancel="1">Annulla</button></span>'
      : '<span class="hm"><span class="hl">' + (h.important ? "★ " : "") +
        esc(title) + '</span><br>' +
        '<span class="hd">' +
        (h.name && h.name !== h.label ? esc(h.label) + " · " : "") +
        esc(h.formula) + " · " + esc(h.detail) + "</span></span>";
    return '<li class="' + cls + '"><span class="hn">' + h.total + '</span>' +
      middle +
      "<time>" + time + "</time>" +
      '<button type="button" class="hbtn star" data-history-star="' + idx +
        '" aria-pressed="' + (h.important ? "true" : "false") +
        '" title="' + (h.important ? "Togli dai tiri importanti" : "Segna come tiro importante") +
        '" aria-label="' + (h.important ? "Togli dai tiri importanti" : "Segna come tiro importante") +
        '">★</button>' +
      '<button type="button" class="hbtn" data-history-rename="' + idx +
        '" title="Rinomina questo tiro" aria-label="Rinomina il tiro ' + esc(title) + '">✎</button>' +
      (parseFormula(h.formula)
        ? '<button type="button" class="reroll" data-reroll="' + idx +
          '" title="Ripeti questo tiro" aria-label="Ripeti il tiro ' + esc(title) + '">↻</button>'
        : "") + "</li>";
  }).join("");
  var renameInp = $("[data-rename-input]", ul);
  if(renameInp){ renameInp.focus(); renameInp.select(); }
}
var diceBuildKey = "";
function diceBuildStale(){
  return diceBuildKey !== state.diceSet + "|" +
    JSON.stringify(state.diceCustom || []);
}
function buildDiceIfStale(){ if(diceBuildStale()) buildDice(); }
function buildDice(){
  diceBuildKey = state.diceSet + "|" + JSON.stringify(state.diceCustom || []);
  var dice = [4,6,8,10,12,20,100];
  $("#diceGrid").innerHTML = dice.map(function(d){
    return '<button type="button" class="die-btn" data-die="' + d + '">d' + d +
      "<small>" + (d===100 ? "percentuale" : d===20 ? "prove e attacchi" : "danno") + "</small></button>";
  }).join("") +
  '<button type="button" class="die-btn" data-die="formula" style="color:var(--ember)">ƒx<small>formula</small></button>';
  var presets = ["1d20","2d6+3","1d8+3","3d6","4d6kh3","1d100","2d20"];
  $("#formulaPresets").innerHTML = presets.map(function(p){
    return '<button type="button" class="preset" data-preset="' + p + '">' + p + "</button>";
  }).join("");
  $("#diceSets").innerHTML = DICE_SETS.map(function(d){
    return '<button type="button" class="set-btn" data-dice-set="' + d.id +
      '" aria-pressed="false"><span class="sw" style="background:' + d.css +
      '"></span>' + d.label + "</button>";
  }).join("") + (state.diceCustom || []).map(function(d){
    return '<button type="button" class="set-btn" data-dice-set="custom:' + esc(d.id) +
      '" aria-pressed="false"><span class="sw" style="background:radial-gradient(circle at 32% 28%,' +
      esc(d.base) + ',' + esc(d.base) + ' 62%,#111)"></span>' + esc(d.name) + "</button>";
  }).join("");
  syncDicePrefs();
}
function syncDicePrefs(){
  $$("#diceSets .set-btn").forEach(function(b){
    b.setAttribute("aria-pressed",
      b.getAttribute("data-dice-set") === state.diceSet ? "true" : "false");
  });
  var sb = $("#diceSoundBtn");
  if(sb){
    sb.setAttribute("aria-pressed", state.diceSound ? "true" : "false");
    $("#diceSoundLbl").textContent = state.diceSound ? "Suono attivo" : "Suono muto";
  }
  var custom = (state.diceCustom || []).filter(function(d){
    return "custom:" + d.id === state.diceSet; })[0];
  if(custom) Dice3D.setCustomFinish(custom);
  else Dice3D.setFinish(state.diceSet);
  Dice3D.setSound(state.diceSound);
  syncShakeBtn();
}
function setAdv(mode){
  /* refreshAll() chiama setAdv(state.adv) a ogni render: salvare anche
     quando il valore non cambia faceva rimbalzare lo stato tra le
     finestre ogni ~400ms (eco perpetuo, pedine revertite a metà drag). */
  if(state.adv !== mode){ state.adv = mode; save(); }
  $$("[data-adv]").forEach(function(b){
    b.setAttribute("aria-pressed", b.getAttribute("data-adv") === mode ? "true" : "false");
  });
}
