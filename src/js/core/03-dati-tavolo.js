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
    token:(function(){
      var t = (c.token && typeof c.token === "object") ? c.token : {};
      var tok = { x:isFinite(t.x) ? clamp(+t.x,-200,8200) : WORLD.w/2,
            y:isFinite(t.y) ? clamp(+t.y,-200,8200) : WORLD.h/2,
            rot:((numField(t.rot,0)%360)+360)%360,
            scalePct:clamp(numField(t.scalePct,100),40,300) };
      /* 4.3: posizione canonica token.loc {mapId,floorId,x,y,rot,
         scalePct}, come i personaggi: una creatura dentro un
         edificio resta dentro al reload e negli snapshot per piano.
         x/y sopra restano specchi canvas. Campagne 4.2.1 senza loc:
         migrazione a piano esterno (la mappa la assegna il tavolo). */
      if(typeof sanitizeTokenLoc43 === "function")
        tok.loc = sanitizeTokenLoc43(t.loc, tok);
      return tok;
    })()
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
  /* 4.3: scena a piani in UN solo posto, entry.scene (fonte
     canonica). migrateEntryScene legge raw.scene e, in compatibilità
     con le campagne salvate dalle ondate precedenti, lo specchio
     raw.map.scene (già validato da sanitizeMap in map.scene); se
     mancano entrambi la costruisce da drawing/fog sanificati.
     Lo specchio viene poi tolto da map: niente entry.scene +
     entry.map.scene duplicati in campagna. */
  if(typeof Scene43 !== "undefined" && Scene43.migrateEntryScene){
    entry.scene = Scene43.migrateEntryScene({
      id: entry.id, name: entry.name, map: map, scene: raw.scene,
      drawing: entry.drawing, fog: entry.fog });
  }
  if(map && typeof map === "object") delete map.scene;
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
         lei, senza sovrascrivere la prima della libreria al salvataggio.
         Passa da sanitizeMapEntry: scena canonica in entry.scene,
         niente specchio map.scene (4.3). */
      active = sanitizeMapEntry({ id:uid(), name:s.map.name, map:s.map,
                 drawing:s.drawing, fog:s.fog, templates:s.templates,
                 dmPins:s.dmPins });
      s.map = active.map; s.drawing = active.drawing; s.fog = active.fog;
      s.templates = active.templates; s.dmPins = active.dmPins;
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
    /* campagna senza libreria: la voce nasce da sanitizeMapEntry,
       così ha subito entry.scene e nessuno specchio map.scene */
    var entry = sanitizeMapEntry({ id:uid(), name:s.map.name, map:s.map,
                  drawing:s.drawing, fog:s.fog, templates:s.templates,
                  dmPins:s.dmPins });
    s.map = entry.map; s.drawing = entry.drawing; s.fog = entry.fog;
    s.templates = entry.templates; s.dmPins = entry.dmPins;
    s.maps = [entry];
    s.currentMapId = entry.id;
  }
  /* 4.3: la scena vive solo in entry.scene; la mappa di lavoro e il
     backup di base non ne portano una seconda copia */
  if(s.map && typeof s.map === "object") delete s.map.scene;
  if(s.baseBackup && typeof s.baseBackup === "object")
    delete s.baseBackup.scene;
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
  /* Pivot 5.0 blocco data: campi sconosciuti del file .braciere
     custoditi verbatim (stato+envelope) finche' il salvataggio 4.x
     non li rimette al loro posto. Solo oggetti piani: il resto cade.
     Mai nello snapshot giocatori (whitelist esplicita). */
  var extra50 = raw.campiSconosciuti50;
  if(extra50 && typeof extra50 === "object" && !Array.isArray(extra50)){
    var piano50 = function(o){
      return (o && typeof o === "object" && !Array.isArray(o)) ? o : {};
    };
    var statoExtra50 = piano50(extra50.stato);
    var envExtra50 = piano50(extra50.envelope);
    if(Object.keys(statoExtra50).length || Object.keys(envExtra50).length)
      s.campiSconosciuti50 = { stato: statoExtra50, envelope: envExtra50 };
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

