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

