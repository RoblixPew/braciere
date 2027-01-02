/* GENERATO da tools/extract.js — non modificare a mano.
   I blocchi marcati [verbatim] sono copiati carattere per carattere da
   dist/braciere.html; header/footer sono il confine del modulo. */
"use strict";
/* core: costanti e helper puri condivisi (nessuna dipendenza). */

/* [verbatim] clamp — index.html:11957 */
var clamp = function(v,a,b){ return Math.max(a, Math.min(b, v)); };

/* [verbatim] numOr — index.html:11960 */
var numOr = function(v, d){ var n = parseFloat(String(v).replace(",", ".")); return isFinite(n) ? n : d; };

/* [verbatim] intOr — index.html:11961 */
var intOr = function(v, d){ var n = parseInt(v, 10); return isFinite(n) ? n : d; };

/* [verbatim] uid — index.html:11962 */
var uid = function(){ return "id" + Date.now().toString(36) + Math.random().toString(36).slice(2,8); };

/* [verbatim] fmtMod — index.html:11963 */
var fmtMod = function(n){ return (n>=0?"+":"") + n; };

/* [verbatim] esc — index.html:11964 */
var esc = function(s){ return String(s==null?"":s).replace(/[&<>"']/g, function(c){ return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]; }); };

/* [verbatim] STATS — index.html:11966 */
var STATS = [
  {k:"FOR", name:"Forza"}, {k:"DES", name:"Destrezza"}, {k:"COS", name:"Costituzione"},
  {k:"INT", name:"Intelligenza"}, {k:"SAG", name:"Saggezza"}, {k:"CAR", name:"Carisma"}
];

/* [verbatim] SKILLS — index.html:11970 */
var SKILLS = [
  ["Acrobazia","DES"],["Addestrare Animali","SAG"],["Arcano","INT"],["Atletica","FOR"],
  ["Furtività","DES"],["Indagare","INT"],["Inganno","CAR"],["Intimidire","CAR"],
  ["Intrattenere","CAR"],["Intuizione","SAG"],["Medicina","SAG"],["Natura","INT"],
  ["Percezione","SAG"],["Persuasione","CAR"],["Rapidità di Mano","DES"],["Religione","INT"],
  ["Sopravvivenza","SAG"],["Storia","INT"]
];

/* [verbatim] XP_TABLE — index.html:11977 */
var XP_TABLE = [0,300,900,2700,6500,14000,23000,34000,48000,64000,85000,100000,120000,140000,165000,195000,225000,265000,305000,355000];

/* [verbatim] PALETTE — index.html:11978 */
var PALETTE = ["#c14e12","#4d7c3a","#38618c","#7a4a8c","#a03a5c","#2f7d74","#8a6a24","#5c5c8a"];

/* [verbatim] CONDITION_ICONS — index.html:11979 */
var CONDITION_ICONS = { "Accecato":"🕶", "Affascinato":"💗", "Afferrato":"✊",
  "Assordato":"🔇", "Avvelenato":"☠", "Esausto":"🥱", "Incapacitato":"💫",
  "Incosciente":"💤", "Invisibile":"👻", "Paralizzato":"⚡", "Pietrificato":"🗿",
  "Prono":"⬇", "Spaventato":"😱", "Stordito":"✦", "Trattenuto":"⛓" };

/* [verbatim] CONDITIONS — index.html:11983 */
var CONDITIONS = ["Accecato","Affascinato","Afferrato","Assordato","Avvelenato","Esausto",
  "Incapacitato","Incosciente","Invisibile","Paralizzato","Pietrificato","Prono",
  "Spaventato","Stordito","Trattenuto"];

/* [verbatim] DICE_SETS — index.html:11986 */
var DICE_SETS = [
  { id:"ossidiana", label:"Ossidiana e oro", css:"radial-gradient(circle at 32% 28%,#57497d,#171126 62%,#070510)" },
  { id:"smeraldo", label:"Smeraldo", css:"radial-gradient(circle at 32% 28%,#35b585,#0e6244 62%,#03241a)" },
  { id:"rubino", label:"Rubino", css:"radial-gradient(circle at 32% 28%,#e5506c,#93142a 62%,#3d0410)" },
  { id:"galassia", label:"Galassia", css:"radial-gradient(circle at 32% 28%,#7d4fe3,#2c1a63 62%,#0c0530)" },
  { id:"brace", label:"Brace", css:"radial-gradient(circle at 32% 28%,#ffa04a,#b44d18 62%,#521d05)" },
  { id:"avorio", label:"Avorio", css:"radial-gradient(circle at 32% 28%,#fffaf0,#efe2c4 62%,#c9ae7d)" }
];

/* [verbatim] WORLD — index.html:11994 */
var WORLD = { w:1600, h:1100 };

/* [verbatim] DATA_IMG_RE — index.html:11995 */
var DATA_IMG_RE = /^data:image\/(png|jpeg|jpg|gif|webp);base64,[A-Za-z0-9+/=]+$/;

/* [verbatim] STORE_KEY — index.html:12072 */
var STORE_KEY = "braciere-tavolo-v1";

/* [verbatim] CAPS — index.html:12091 */
var CAPS = { characters:24, monsters:200, npcs:200, maps:40, templates:60, dmPins:200,
             /* 4.3: drawing = proiezione del piano attivo; tetto per piano
                allineato a Scene43.CAPS.elementsPerFloor (città 30 case
                materializzata non deve perdere elementi al reload) */
             drawing:4000, diceCustom:40, initiative:144, attacks:12, diary:500, handouts:60 , tables:60, homebrewSpells:200,
             sceneFloors:96, sceneStructures:160, sceneElementsPerFloor:4000,
             sceneElementsTotal:24000 };

/* [verbatim] DRAW_TYPES — index.html:12256 */
var DRAW_TYPES = ["stanza","corridoio","muro","porta","oggetto","etichetta"];

/* [verbatim] OBJECT_KINDS — index.html:12257 */
var OBJECT_KINDS = ["torcia","tavolo","cassa","scala","trappola","altare",
  /* 3.2: oggetti costruzione 3D (vecchie versioni li leggono come "cassa") */
  "baule","barile","sedia","albero","roccia","colonna","tetto","muro",
  /* 3.2 libreria espansa: vecchie versioni li leggono come "cassa" */
  "finestra","cancello","ponte","tenda","camino","pozzo","fontana","trono","letto","libreria","tappeto","sacco","pentolone","gabbia","carro","barca","braciere","lampione","statua","sarcofago","lapide","stele","cristallo","incudine","rastrelliera","bersaglio","pino","palma","albero-morto","cespuglio","fungo","fuoco"];

/* [verbatim] STANDARD_DICE — index.html:13112 */
var STANDARD_DICE = [4,6,8,10,12,20];

/* [verbatim] deepClone — index.html:20302 */
function deepClone(o){ return JSON.parse(JSON.stringify(o)); }

module.exports = { clamp: clamp, numOr: numOr, intOr: intOr, uid: uid, fmtMod: fmtMod, esc: esc, STATS: STATS, SKILLS: SKILLS, XP_TABLE: XP_TABLE, PALETTE: PALETTE, CONDITION_ICONS: CONDITION_ICONS, CONDITIONS: CONDITIONS, DICE_SETS: DICE_SETS, WORLD: WORLD, DATA_IMG_RE: DATA_IMG_RE, STORE_KEY: STORE_KEY, CAPS: CAPS, DRAW_TYPES: DRAW_TYPES, OBJECT_KINDS: OBJECT_KINDS, STANDARD_DICE: STANDARD_DICE, deepClone: deepClone };
