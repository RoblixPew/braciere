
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

