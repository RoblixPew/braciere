
/* Braciere 3.0 slice-c.js */
/* ===== Braciere 3.0 — slice C (contenuti/assistente/statistiche/
   homebrew/campagne/scheda telefono) =====
   Layer ADDITIVO: da incollare come ultimo <script> in index.html
   (o caricare dopo lo script principale). Non modifica sorgenti,
   migrazioni o sanitize esistenti:
   - i dati propri vivono SOLO in localStorage separata
     "braciere-v30-slice-c-v1" (scheda telefono locale, scaffale
     pacchetti homebrew, preferiti assistente, archivio statistiche);
   - scrive nello stato del tavolo solo su azione esplicita del DM
     (installa pacchetto, carica campagna, aggiungi al diario/note)
     usando i contenitori e le forme già esistenti (monsters, npcs,
     homebrewSpells, tables, handouts, factions, loot, diary,
     sessionNotes) e poi save()/refresh esistenti se disponibili;
   - in modalità giocatori aggiunge solo la scheda telefono locale:
     niente card DM, niente segreti, le note locali non lasciano
     mai il telefono.
   Contenuti: solo originali scritti per Braciere (campagne, nomi,
   colpi di scena, creature d'esempio) o meccaniche generiche SRD
   già presenti nell'app (condizioni, modificatori, competenza).
   Funzioni pure esportate per i test in Node (module.exports). */
(function(){
  "use strict";
  var G = typeof globalThis !== "undefined" ? globalThis : this;
  var V30C_KEY = "braciere-v30-slice-c-v1";
  var V30C_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
  var V30C_HEX_RE = /^#[0-9a-f]{6}$/i;
  var V30C_FORMULA_RE =
    /^[+-]?(\d*d\d+(kh|kl)?\d*|\d+)([+-](\d*d\d+(kh|kl)?\d*|\d+))*$/i;
  var V30C_STATS = ["FOR","DES","COS","INT","SAG","CAR"];
  var V30C_STAT_NAMES = { FOR:"Forza", DES:"Destrezza", COS:"Costituzione",
    INT:"Intelligenza", SAG:"Saggezza", CAR:"Carisma" };
  var V30C_CONDITIONS = ["Accecato","Affascinato","Afferrato","Assordato",
    "Avvelenato","Esausto","Incapacitato","Incosciente","Invisibile",
    "Paralizzato","Pietrificato","Prono","Spaventato","Stordito",
    "Trattenuto"];
  var V30C_SPELL_LEVELS = ["Trucchetto","1","2","3","4","5","6","7","8","9"];
  var V30C_CAPS = { monsters:200, npcs:200, spells:200, tables:60,
    handouts:60, factions:40, loot:100, diary:500, packs:30,
    packItems:500, packBytes:1500000, linkChars:120000,
    phoneInventory:100, phoneSpells:80, favorites:60 };

  /* ---------- utilità pure ---------- */
  function v30cIsObj(v){ return !!v && typeof v === "object" && !Array.isArray(v); }
  function v30cArr(v){ return Array.isArray(v) ? v : []; }
  function v30cStr(v, max){
    var s = String(v == null ? "" : v);
    return max ? s.slice(0, max) : s;
  }
  function v30cTrim(v, max){ return v30cStr(v, max).trim(); }
  function v30cClamp(n, a, b){ return Math.max(a, Math.min(b, n)); }
  function v30cNum(v, d){
    if(typeof v === "number" && isFinite(v)) return v;
    if(typeof v === "string" && v.trim() !== "" && isFinite(+v)) return +v;
    return d;
  }
  function v30cInt(v, d){ var n = parseInt(v, 10); return isFinite(n) ? n : d; }
  function v30cUid(){
    return "v30c" + Date.now().toString(36) +
      Math.random().toString(36).slice(2, 9);
  }
  function v30cClone(v){
    try{ return JSON.parse(JSON.stringify(v == null ? null : v)); }
    catch(e){ return null; }
  }
  function v30cEsc(s){
    return String(s == null ? "" : s).replace(/[&<>"']/g, function(c){
      return { "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;",
               "'":"&#39;" }[c];
    });
  }
  function v30cSlug(s){
    return String(s || "braciere").toLowerCase()
      .replace(/[àáâ]/g, "a").replace(/[èéê]/g, "e")
      .replace(/[ìí]/g, "i").replace(/[òó]/g, "o")
      .replace(/[ùú]/g, "u")
      .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
      .slice(0, 60) || "braciere";
  }
  function v30cMod(score){ return Math.floor((v30cNum(score, 10) - 10) / 2); }
  function v30cFmtMod(n){ return (n >= 0 ? "+" : "") + n; }
  function v30cProf(level){
    return 2 + Math.floor((v30cClamp(v30cInt(level, 1), 1, 20) - 1) / 4);
  }
  function v30cPick(rng, list){
    if(!list.length) return "";
    return list[Math.floor(rng() * list.length) % list.length];
  }
  function v30cRng(){
    /* generatore locale per spunti: crypto se c'è, altrimenti Math */
    try{
      if(typeof crypto !== "undefined" && crypto.getRandomValues){
        var buf = new Uint32Array(1);
        crypto.getRandomValues(buf);
        return buf[0] / 4294967296;
      }
    }catch(e){}
    return Math.random();
  }
  function v30cFormulaOk(f){
    var s = String(f || "").replace(/\s+/g, "").replace(/d%/gi, "d100");
    return !!s && s.length <= 40 && V30C_FORMULA_RE.test(s);
  }
  /* tiro locale semplice (solo scheda telefono fuori sessione):
     stessa famiglia di formule dell'app, niente dadi 3D */
  function v30cRollLocal(formula, rng){
    rng = rng || v30cRng;
    var s = String(formula || "").toLowerCase().replace(/\s+/g, "")
      .replace(/d%/g, "d100");
    if(!v30cFormulaOk(s)) return null;
    var terms = s.match(/[+-]?[^+-]+/g) || [];
    var total = 0, parts = [], nat = null;
    for(var i = 0; i < terms.length; i++){
      var t = terms[i], sign = 1;
      if(t[0] === "+") t = t.slice(1);
      else if(t[0] === "-"){ sign = -1; t = t.slice(1); }
      var m = t.match(/^(\d*)d(\d+)(?:(kh|kl)(\d*))?$/);
      if(m){
        var n = m[1] === "" ? 1 : parseInt(m[1], 10);
        var sides = parseInt(m[2], 10);
        if(n < 1 || n > 100 || sides < 2 || sides > 1000) return null;
        var rolls = [];
        for(var j = 0; j < n; j++)
          rolls.push(1 + Math.floor(rng() * sides));
        var kept = rolls.slice();
        if(m[3]){
          var keep = m[4] === "" ? Math.max(1, n - 1)
            : parseInt(m[4], 10);
          if(keep < 1 || keep > n) return null;
          kept = rolls.slice().sort(function(a, b){
            return m[3] === "kh" ? b - a : a - b;
          }).slice(0, keep);
        }
        var sum = kept.reduce(function(a, b){ return a + b; }, 0);
        total += sign * sum;
        if(n === 1 && sides === 20 && sign === 1 && !m[3]) nat = rolls[0];
        parts.push((sign < 0 ? "−" : "") + n + "d" + sides +
          " [" + rolls.join(", ") + "]");
      }else{
        var flat = parseInt(t, 10);
        if(!isFinite(flat)) return null;
        total += sign * flat;
        parts.push((sign < 0 ? "− " : "") + Math.abs(flat));
      }
    }
    return { total:total, detail:parts.join(" + ").replace(/\+ −/g, "− "),
             nat:nat, formula:s };
  }

  /* ---------- store separato (mai lo stato campagna) ---------- */
  var v30cMemStore = null;
  function v30cDefaultStore(){
    return { v:1,
      phone:{ sheets:{}, activeKey:"" },
      market:{ packs:[], author:"", provenance:"Creazione mia",
               license:"Uso personale" },
      assistant:{ favorites:[] },
      statsArchive:{} };
  }
  function v30cStorage(){
    try{
      if(typeof localStorage !== "undefined") return localStorage;
    }catch(e){}
    return null;
  }
  function v30cLoadStore(){
    if(v30cMemStore) return v30cMemStore;
    var st = v30cDefaultStore();
    try{
      var ls = v30cStorage();
      var raw = ls && ls.getItem(V30C_KEY);
      if(raw){
        var parsed = JSON.parse(raw);
        if(v30cIsObj(parsed)){
          if(v30cIsObj(parsed.phone)) st.phone = parsed.phone;
          if(!v30cIsObj(st.phone.sheets)) st.phone.sheets = {};
          if(v30cIsObj(parsed.market)) st.market = parsed.market;
          if(!Array.isArray(st.market.packs)) st.market.packs = [];
          if(v30cIsObj(parsed.assistant)) st.assistant = parsed.assistant;
          if(!Array.isArray(st.assistant.favorites))
            st.assistant.favorites = [];
          if(v30cIsObj(parsed.statsArchive))
            st.statsArchive = parsed.statsArchive;
        }
      }
    }catch(e){ /* store corrotto: si riparte puliti, il tavolo è salvo */ }
    v30cMemStore = st;
    return st;
  }
  function v30cSaveStore(){
    var st = v30cLoadStore();
    try{
      var ls = v30cStorage();
      if(ls) ls.setItem(V30C_KEY, JSON.stringify(st));
      return true;
    }catch(e){ return false; }
  }

  /* ---------- 14: scheda giocatore telefono (modello locale) ----------
     La scheda ricevuta dal DM (snapshot.you.sheet) è in sola lettura:
     qui nasce una COPIA LOCALE sul telefono, modificabile offline
     (PV, oro, slot, inventario, magie, condizioni, note proprie).
     Non viene mai inviata al DM né agli altri giocatori.
     "Risincronizza dal DM" riallinea la copia conservando le note. */
  function v30cPhoneKey(charId, name){
    if(charId && V30C_ID_RE.test(String(charId)))
      return "pg:" + String(charId);
    var n = v30cTrim(name, 60);
    return n ? "nome:" + v30cSlug(n) : "locale";
  }
  function v30cSanitizePhoneInventory(raw){
    return v30cArr(raw).slice(0, V30C_CAPS.phoneInventory)
      .filter(function(it){ return v30cIsObj(it) &&
        v30cTrim(it.name, 80) !== ""; })
      .map(function(it){
        return { name:v30cTrim(it.name, 80),
                 qty:v30cClamp(v30cInt(it.qty, 1), 1, 999),
                 note:v30cStr(it.note, 200) };
      });
  }
  function v30cSanitizePhoneSpells(raw){
    return v30cArr(raw).slice(0, V30C_CAPS.phoneSpells)
      .filter(function(sp){ return v30cIsObj(sp) &&
        v30cTrim(sp.name, 80) !== ""; })
      .map(function(sp){
        var level = String(sp.level == null ? "Trucchetto" : sp.level);
        return { name:v30cTrim(sp.name, 80),
                 level:V30C_SPELL_LEVELS.indexOf(level) >= 0
                   ? level : "Trucchetto",
                 prepared:sp.prepared !== false,
                 formula:v30cFormulaOk(sp.formula)
                   ? String(sp.formula).replace(/\s+/g, "").slice(0, 30)
                   : "",
                 note:v30cStr(sp.note, 300) };
      });
  }
  function v30cSanitizePhoneSheet(raw, fallback){
    raw = v30cIsObj(raw) ? raw : {};
    fallback = v30cIsObj(fallback) ? fallback : {};
    var stats = {};
    V30C_STATS.forEach(function(k){
      stats[k] = v30cClamp(v30cInt((raw.stats || {})[k],
        v30cInt((fallback.stats || {})[k], 10)), 1, 30);
    });
    var slots = [];
    for(var i = 0; i < 9; i++){
      var r = v30cArr(raw.spellSlots)[i] || {};
      var max = v30cClamp(v30cInt(r.max, 0), 0, 9);
      slots.push({ max:max,
                   used:v30cClamp(v30cInt(r.used, 0), 0, max) });
    }
    var hpMax = v30cClamp(v30cNum(raw.hpMax,
      v30cNum(fallback.hpMax, 10)), 1, 9999);
    return {
      key:v30cStr(raw.key || fallback.key || "locale", 80),
      charId:v30cStr(raw.charId || fallback.charId || "", 64),
      standalone:raw.standalone === true || fallback.standalone === true,
      name:v30cTrim(raw.name || fallback.name || "Il mio personaggio", 60),
      cls:v30cStr(raw.cls != null ? raw.cls : fallback.cls, 60),
      subclass:v30cStr(raw.subclass != null ? raw.subclass
        : fallback.subclass, 80),
      background:v30cStr(raw.background != null ? raw.background
        : fallback.background, 80),
      feat:v30cStr(raw.feat != null ? raw.feat : fallback.feat, 80),
      level:v30cClamp(v30cInt(raw.level,
        v30cInt(fallback.level, 1)), 1, 20),
      hp:v30cClamp(v30cNum(raw.hp, v30cNum(fallback.hp, hpMax)), -999, 9999),
      hpMax:hpMax,
      ac:v30cClamp(v30cNum(raw.ac, v30cNum(fallback.ac, 10)), 0, 40),
      speed:v30cClamp(v30cNum(raw.speed,
        v30cNum(fallback.speed, 9)), 0, 60),
      gold:v30cClamp(v30cNum(raw.gold, v30cNum(fallback.gold, 0)),
        0, 9999999),
      stats:stats,
      attackName:v30cStr(raw.attackName != null ? raw.attackName
        : fallback.attackName, 50),
      attackBonus:v30cClamp(v30cNum(raw.attackBonus,
        v30cNum(fallback.attackBonus, 0)), -20, 20),
      attackDamage:v30cFormulaOk(raw.attackDamage || fallback.attackDamage)
        ? String(raw.attackDamage || fallback.attackDamage)
            .replace(/\s+/g, "").slice(0, 30) : "",
      conditions:v30cArr(raw.conditions).filter(function(c, idx, a){
        return V30C_CONDITIONS.indexOf(c) >= 0 && a.indexOf(c) === idx;
      }),
      conc:v30cStr(raw.conc != null ? raw.conc : fallback.conc, 80),
      inventory:v30cSanitizePhoneInventory(
        raw.inventory != null ? raw.inventory : fallback.inventory),
      spells:v30cSanitizePhoneSpells(
        raw.spells != null ? raw.spells : fallback.spells),
      spellSlots:slots,
      notes:v30cStr(raw.notes != null ? raw.notes : fallback.notes, 8000),
      updatedAt:isFinite(raw.updatedAt) ? +raw.updatedAt : Date.now()
    };
  }
  /* snapshot.you.sheet -> copia locale (le note locali restano) */
  function v30cPhoneFromSnapshot(you, existing){
    you = v30cIsObj(you) ? you : {};
    var sh = v30cIsObj(you.sheet) ? you.sheet : {};
    var key = v30cPhoneKey(you.charId, sh.name || you.name);
    var fresh = v30cSanitizePhoneSheet({
      key:key, charId:you.charId || "", standalone:false,
      name:sh.name || you.name || "Il mio personaggio",
      cls:sh.cls, subclass:sh.subclass, background:sh.background,
      feat:sh.feat, level:sh.level, hp:sh.hp, hpMax:sh.hpMax,
      ac:sh.ac, speed:sh.speed, gold:sh.gold, stats:sh.stats,
      attackName:sh.attackName, attackBonus:sh.attackBonus,
      attackDamage:sh.attackDamage, conditions:sh.conditions,
      conc:sh.conc, inventory:sh.inventory, spells:sh.spells,
      spellSlots:sh.spellSlots,
      notes:existing ? existing.notes : ""
    });
    return fresh;
  }
  function v30cPhoneStandalone(){
    return v30cSanitizePhoneSheet({ key:"locale", standalone:true,
      name:"Il mio personaggio", cls:"", level:1, hp:10, hpMax:10,
      ac:12, speed:9, gold:0,
      stats:{ FOR:10, DES:10, COS:10, INT:10, SAG:10, CAR:10 },
      attackName:"", attackBonus:0, attackDamage:"1d6",
      inventory:[], spells:[], notes:"" });
  }

  /* ---------- 15: mercato homebrew (pacchetti file + link) ----------
     Un pacchetto è un involucro con metadati (titolo, autore,
     provenienza, licenza, descrizione, tag) + voci nello STESSO
     formato envelope dell'homebrew 2.2 ({kind, provenance, license,
     data}): il file scaricato si importa anche dalla card homebrew
     esistente, e viceversa qui accettiamo i file 2.2 senza pacchetto.
     Il link porta lo stesso JSON in base64url nel frammento
     #homebrew=…: nessun server, niente viene caricato online.
     Braciere mostra provenienza/licenza dichiarate, non le verifica. */
  var V30C_KINDS = ["mostro", "npc", "magia", "tabella"];
  var V30C_KIND_LABEL = { mostro:"Mostri", npc:"NPC",
    magia:"Magie homebrew", tabella:"Tabelle" };
  var V30C_KIND_KEYS = {
    mostro:["name","type","cr","ac","hpMax","speed","color","stats",
      "saveProf","profBonus","attacks","skills","senses","languages",
      "resistances","immunities","vulnerabilities","traits"],
    npc:["name","role","attitude","look","want","tell","leva","secret",
      "phrases","notes","color","ac","hpMax","initMod","attack"],
    magia:["name","level","school","classes","time","range","duration",
      "components","formula","desc","conc","ritual","scaling"],
    tabella:["name","note","entries"]
  };
  function v30cWhitelist(kind, data){
    var out = {};
    (V30C_KIND_KEYS[kind] || []).forEach(function(k){
      if(data && data[k] !== undefined) out[k] = v30cClone(data[k]);
    });
    return out;
  }
  function v30cPackCounts(pack){
    var counts = { mostro:0, npc:0, magia:0, tabella:0, totale:0 };
    v30cArr(pack && pack.items).forEach(function(it){
      if(counts[it.kind] != null){ counts[it.kind]++; counts.totale++; }
    });
    return counts;
  }
  /* valida + normalizza un pacchetto (da file, link o scaffale).
     Ritorna {pack} oppure {error}. Ogni voce DEVE avere provenienza
     e licenza (proprie o del pacchetto): senza, la voce è rifiutata. */
  function v30cSanitizePack(raw){
    if(!v30cIsObj(raw)) return { error:"Pacchetto non leggibile." };
    var meta = v30cIsObj(raw.pack) ? raw.pack : raw;
    var itemsRaw = v30cArr(raw.items);
    if(!itemsRaw.length)
      return { error:"Il pacchetto non contiene nessuna voce." };
    if(itemsRaw.length > V30C_CAPS.packItems)
      return { error:"Troppe voci: massimo " + V30C_CAPS.packItems +
        " per pacchetto." };
    var packProv = v30cTrim(meta.provenance, 120);
    var packLic = v30cTrim(meta.license, 120);
    var items = [], rejected = 0;
    itemsRaw.forEach(function(it){
      if(!v30cIsObj(it) || V30C_KINDS.indexOf(it.kind) < 0 ||
         !v30cIsObj(it.data) || !v30cTrim(it.data.name, 80)){
        rejected++; return;
      }
      var prov = v30cTrim(it.provenance, 120) || packProv;
      var lic = v30cTrim(it.license, 120) || packLic;
      if(!prov || !lic){ rejected++; return; }
      items.push({ kind:it.kind, provenance:prov, license:lic,
                   data:v30cWhitelist(it.kind, it.data) });
    });
    if(!items.length)
      return { error:"Nessuna voce valida: ogni voce homebrew deve " +
        "dichiarare provenienza e licenza." };
    var pack = {
      id:V30C_ID_RE.test(String(meta.id || "")) ? String(meta.id)
        : v30cUid(),
      title:v30cTrim(meta.title, 80) || "Pacchetto homebrew",
      author:v30cTrim(meta.author, 80) || "Autore non dichiarato",
      provenance:packProv || items[0].provenance,
      license:packLic || items[0].license,
      description:v30cStr(meta.description, 600),
      tags:v30cArr(meta.tags).map(function(t){
        return v30cTrim(t, 30);
      }).filter(Boolean).slice(0, 8),
      version:v30cTrim(meta.version, 20) || "1",
      createdAt:isFinite(meta.createdAt) ? +meta.createdAt : Date.now(),
      items:items
    };
    return { pack:pack, rejected:rejected };
  }
  function v30cPackFileData(pack){
    /* compatibile con l'import homebrew 2.2 (app/formatVersion/items)
       + metadati pacchetto per il mercato */
    return { app:"braciere-homebrew", formatVersion:1,
      exportedAt:new Date().toISOString(),
      pack:{ id:pack.id, title:pack.title, author:pack.author,
        provenance:pack.provenance, license:pack.license,
        description:pack.description, tags:pack.tags,
        version:pack.version, createdAt:pack.createdAt },
      items:pack.items };
  }
  function v30cParsePackText(text){
    if(typeof text !== "string" || !text.trim())
      return { error:"Testo vuoto: incolla un link o scegli un file." };
    if(text.length > V30C_CAPS.packBytes)
      return { error:"File troppo grande (oltre ~1,5 MB)." };
    var parsed;
    try{ parsed = JSON.parse(text); }
    catch(e){ return { error:"Non è un JSON leggibile: controlla " +
      "di aver scelto un pacchetto homebrew di Braciere." }; }
    if(parsed.app && parsed.app !== "braciere-homebrew")
      return { error:"Questo file non è un pacchetto homebrew " +
        "di Braciere." };
    if(isFinite(parsed.formatVersion) && +parsed.formatVersion > 1)
      return { error:"Pacchetto di formato più recente: aggiorna " +
        "Braciere per importarlo." };
    return v30cSanitizePack(parsed);
  }
  /* link: JSON UTF-8 -> base64url (niente librerie) */
  function v30cB64UrlEncode(text){
    var bytes = unescape(encodeURIComponent(text));
    var b64 = typeof btoa === "function" ? btoa(bytes)
      : Buffer.from(bytes, "binary").toString("base64");
    return b64.replace(/\+/g, "-").replace(/\//g, "_")
      .replace(/=+$/, "");
  }
  function v30cB64UrlDecode(code){
    var b64 = String(code || "").replace(/-/g, "+").replace(/_/g, "/");
    while(b64.length % 4) b64 += "=";
    var bytes = typeof atob === "function" ? atob(b64)
      : Buffer.from(b64, "base64").toString("binary");
    return decodeURIComponent(escape(bytes));
  }
  function v30cPackLink(pack, baseUrl){
    var json = JSON.stringify(v30cPackFileData(pack));
    var code = v30cB64UrlEncode(json);
    if(code.length > V30C_CAPS.linkChars)
      return { error:"Pacchetto troppo grande per un link (" +
        Math.round(code.length / 1000) + "k caratteri): usa il file." };
    var base = String(baseUrl || "").split("#")[0];
    return { link:base + "#homebrew=" + code, chars:code.length };
  }
  function v30cPackFromLink(text){
    var s = String(text || "").trim();
    var m = s.match(/#(?:homebrew|mercato)=([A-Za-z0-9_-]+)/) ||
            s.match(/^(?:homebrew|mercato)=([A-Za-z0-9_-]+)$/);
    if(!m) return { error:"Nel testo incollato non c'è un link " +
      "homebrew (#homebrew=…)." };
    if(m[1].length > V30C_CAPS.linkChars)
      return { error:"Link troppo lungo: chiedi il file .json." };
    var json;
    try{ json = v30cB64UrlDecode(m[1]); }
    catch(e){ return { error:"Link danneggiato o tagliato: " +
      "ricopialo per intero." }; }
    return v30cParsePackText(json);
  }
  /* crea un pacchetto dalla raccolta del tavolo.
     opts: {title, author, provenance, license, description, tags,
            onlyMarked (default true: solo voci marcate homebrew;
            le magie homebrew lo sono per definizione)} */
  function v30cPackFromState(stateLike, opts){
    opts = opts || {};
    var st = v30cIsObj(stateLike) ? stateLike : {};
    var onlyMarked = opts.onlyMarked !== false;
    var prov = v30cTrim(opts.provenance, 120);
    var lic = v30cTrim(opts.license, 120);
    if(!prov || !lic)
      return { error:"Dichiara provenienza e licenza del pacchetto." };
    var sources = { mostro:v30cArr(st.monsters), npc:v30cArr(st.npcs),
      magia:v30cArr(st.homebrewSpells),
      tabella:v30cArr(st.tables).filter(function(t){
        return t && t.preset !== true;
      }) };
    var items = [];
    V30C_KINDS.forEach(function(kind){
      sources[kind].forEach(function(item){
        if(!item || !v30cTrim(item.name, 80)) return;
        if(onlyMarked && kind !== "magia" && item.homebrew !== true)
          return;
        items.push({ kind:kind,
          provenance:v30cTrim(item.provenance, 120) || prov,
          license:v30cTrim(item.license, 120) || lic,
          data:v30cWhitelist(kind, item) });
      });
    });
    if(!items.length)
      return { error:onlyMarked
        ? "Nessuna voce marcata homebrew da impacchettare: crea o " +
          "importa prima qualcosa, oppure includi tutta la raccolta."
        : "La raccolta personale è vuota: niente da impacchettare." };
    return v30cSanitizePack({
      pack:{ title:opts.title, author:opts.author, provenance:prov,
        license:lic, description:opts.description,
        tags:typeof opts.tags === "string"
          ? opts.tags.split(",") : opts.tags,
        version:opts.version, createdAt:Date.now() },
      items:items });
  }
  /* sanitize voce per l'installazione nei contenitori esistenti:
     forme identiche a sanitizeMonster/sanitizeNpc/homebrewSpells/
     tables dell'app, id nuovo, marchio homebrew+provenienza+licenza */
  function v30cCleanItem(kind, data, prov, lic){
    data = v30cIsObj(data) ? data : {};
    var out = { id:v30cUid(), homebrew:true,
                provenance:prov, license:lic };
    var stats = function(raw){
      var o = {};
      V30C_STATS.forEach(function(k){
        o[k] = v30cClamp(v30cInt((raw || {})[k], 10), 1, 30);
      });
      return o;
    };
    var color = V30C_HEX_RE.test(data.color || "") ? data.color : "#b44d18";
    if(kind === "mostro"){
      out.name = v30cTrim(data.name, 60) || "Mostro homebrew";
      out.type = v30cStr(data.type, 60);
      out.cr = v30cStr(data.cr == null ? "1" : data.cr, 12);
      out.ac = v30cClamp(v30cNum(data.ac, 12), 0, 40);
      out.hpMax = v30cClamp(v30cNum(data.hpMax, 10), 1, 9999);
      out.speed = v30cClamp(v30cNum(data.speed, 9), 0, 60);
      out.color = color;
      out.stats = stats(data.stats);
      out.saveProf = {};
      V30C_STATS.forEach(function(k){
        out.saveProf[k] = !!((data.saveProf || {})[k]);
      });
      out.profBonus = v30cClamp(v30cInt(data.profBonus, 2), 2, 9);
      out.attacks = v30cArr(data.attacks).slice(0, 12).map(function(a){
        a = v30cIsObj(a) ? a : {};
        return { name:v30cStr(a.name || "Attacco", 50),
          bonus:v30cClamp(v30cNum(a.bonus, 0), -20, 20),
          damage:v30cFormulaOk(a.damage)
            ? String(a.damage).replace(/\s+/g, "").slice(0, 30) : "1d6",
          note:v30cStr(a.note, 300) };
      });
      ["skills","senses","languages","resistances","immunities",
       "vulnerabilities"].forEach(function(k){
        out[k] = v30cStr(data[k], 600);
      });
      out.traits = v30cStr(data.traits, 6000);
    }else if(kind === "npc"){
      out.name = v30cTrim(data.name, 60) || "NPC homebrew";
      out.role = v30cStr(data.role, 80);
      out.attitude = ["amichevole","neutrale","ostile"]
        .indexOf(data.attitude) >= 0 ? data.attitude : "neutrale";
      out.look = v30cStr(data.look, 600);
      out.want = v30cStr(data.want, 200);
      out.tell = v30cStr(data.tell, 200);
      out.leva = v30cStr(data.leva, 300);
      out.secret = v30cStr(data.secret, 1000);
      out.phrases = v30cStr(data.phrases, 1000);
      out.notes = v30cStr(data.notes, 2000);
      out.color = color;
      out.ac = data.ac == null ? null
        : v30cClamp(v30cNum(data.ac, 12), 0, 40);
      out.hpMax = data.hpMax == null ? null
        : v30cClamp(v30cNum(data.hpMax, 10), 1, 9999);
      out.initMod = v30cClamp(v30cNum(data.initMod, 0), -10, 15);
      var atk = v30cIsObj(data.attack) ? data.attack : {};
      out.attack = { name:v30cStr(atk.name, 50),
        bonus:v30cClamp(v30cNum(atk.bonus, 0), -20, 20),
        damage:v30cFormulaOk(atk.damage)
          ? String(atk.damage).replace(/\s+/g, "").slice(0, 30) : "" };
    }else if(kind === "magia"){
      out.name = v30cTrim(data.name, 80) || "Magia homebrew";
      var level = String(data.level == null ? "Trucchetto" : data.level);
      out.level = V30C_SPELL_LEVELS.indexOf(level) >= 0
        ? level : "Trucchetto";
      out.school = v30cStr(data.school, 40);
      out.classes = v30cStr(data.classes, 120);
      out.time = v30cStr(data.time, 40);
      out.range = v30cStr(data.range, 40);
      out.duration = v30cStr(data.duration, 60);
      out.components = v30cStr(data.components, 40);
      out.formula = v30cFormulaOk(data.formula)
        ? String(data.formula).replace(/\s+/g, "").slice(0, 30) : "";
      out.desc = v30cStr(data.desc, 2000);
      out.conc = data.conc === true;
      out.ritual = data.ritual === true;
      out.scaling = v30cStr(data.scaling, 300);
    }else{ /* tabella */
      out.name = v30cTrim(data.name, 80) || "Tabella homebrew";
      out.note = v30cStr(data.note, 300);
      out.entries = v30cArr(data.entries).slice(0, 100)
        .filter(function(e){ return v30cIsObj(e) &&
          v30cTrim(e.text, 300) !== ""; })
        .map(function(e){
          return { id:v30cUid(), text:v30cTrim(e.text, 300),
            weight:v30cClamp(Math.round(v30cNum(e.weight, 1)), 1, 1000) };
        });
      out.history = [];
    }
    return out;
  }
  /* installa nel tavolo: duplicati (tipo+nome) saltati, tetti
     rispettati, niente sovrascritture silenziose */
  function v30cInstallPack(stateLike, pack){
    var st = stateLike;
    var report = { installed:0, skippedDup:0, skippedCap:0,
                   byKind:{ mostro:0, npc:0, magia:0, tabella:0 } };
    if(!v30cIsObj(st) || !pack) return report;
    var targets = { mostro:"monsters", npc:"npcs",
      magia:"homebrewSpells", tabella:"tables" };
    var caps = { mostro:V30C_CAPS.monsters, npc:V30C_CAPS.npcs,
      magia:V30C_CAPS.spells, tabella:V30C_CAPS.tables };
    v30cArr(pack.items).forEach(function(it){
      /* contenitore creato solo se serve: state.tables null vuol
         dire "semina le preimpostate" e non va azzerato */
      if(!Array.isArray(st[targets[it.kind]]))
        st[targets[it.kind]] = [];
      var list = st[targets[it.kind]];
      var name = v30cTrim(it.data.name, 80).toLowerCase();
      var dup = list.some(function(x){
        return x && v30cTrim(x.name, 80).toLowerCase() === name;
      });
      if(dup){ report.skippedDup++; return; }
      if(list.length >= caps[it.kind]){ report.skippedCap++; return; }
      list.push(v30cCleanItem(it.kind, it.data,
        it.provenance, it.license));
      report.installed++;
      report.byKind[it.kind]++;
    });
    return report;
  }

  /* ---------- 16: campagne pronte (originali, brevi) ----------
     Due mini-campagne scritte per Braciere: struttura dati +
     caricamento. "Aggiungi al tavolo" innesta NPC/mostri/documenti/
     fazioni/bottino/diario e preparazione nelle note di sessione,
     senza toccare personaggi, mappa o cronologia. "Nuova campagna"
     sostituisce il mondo conservando i personaggi del gruppo.
     I mostri sono creature originali con numeri generici. */
  var V30C_CAMPAIGNS = [
  {
    id:"campana-sotto-il-lago",
    title:"La campana sotto il lago",
    subtitle:"Un villaggio di palafitte, una campana sommersa che " +
      "suona da sola e l'acqua che sale di un dito a notte.",
    levels:"Livelli 1–3", sessions:"2–3 sessioni", players:"3–5 giocatori",
    mapName:"Vadochiaro e il lago", mapSeed:731904,
    synopsis:"A Vadochiaro nessuno pesca più dopo il tramonto: dal " +
      "fondo del lago arriva un rintocco lento, e ogni mattina il " +
      "livello dell'acqua è più alto. Il consiglio del villaggio " +
      "offre vitto, alloggio e la vecchia barca del traghetto a chi " +
      "scopre perché la campana della cappella sommersa ha ricominciato " +
      "a suonare. La verità è più triste che malvagia: qualcuno la " +
      "sta suonando per farsi trovare.",
    hook:"Arrivate a Vadochiaro con l'ultima corriera fluviale. " +
      "Mentre scaricate i bagagli, dal lago sale un rintocco grave " +
      "e tutte le conversazioni si fermano per tre secondi esatti.",
    acts:[
      { title:"Atto 1 — Il villaggio che ascolta",
        goal:"Conoscere Vadochiaro, raccogliere versioni contrastanti " +
          "e guadagnare la fiducia di chi sa davvero.",
        scenes:[
          { title:"L'arrivo e il rintocco",
            dm:"Descrivi palafitte, reti appese, odore di pesce " +
              "affumicato. Al rintocco, un bambino conta sulle dita: " +
              "«Oggi sono sette. Ieri erano sei.»",
            challenge:"Prove sociali libere; chi ascolta con calma " +
              "(Saggezza CD 11) nota che i rintocchi seguono un ritmo: " +
              "tre brevi, uno lungo. È un segnale, non un caso.",
            clue:"Il ritmo è quello che i traghettatori usavano per " +
              "chiamare soccorso nella nebbia." },
          { title:"Il consiglio e l'offerta",
            dm:"La sindaca offre 150 mo, la barca e le chiavi del " +
              "magazzino. Il vecchio campanaro, invece, supplica di " +
              "non toccare la campana: «Chi la sveglia, la deve " +
              "anche ascoltare fino in fondo.»",
            challenge:"Negoziazione e domande: con Intuizione CD 12 " +
              "si capisce che il campanaro non teme un mostro, ma " +
              "una colpa vecchia di quarant'anni.",
            clue:"Quarant'anni fa la cappella sprofondò in una notte " +
              "di piena; il campanaro si salvò, sua sorella no." },
          { title:"La casa del traghetto",
            dm:"Tessa, la traghettatrice, mostra la mappa delle " +
              "correnti e un remo con tacche incise: una per ogni " +
              "notte di rintocchi. Sono ventitré.",
            challenge:"Se aiutano a riparare la barca (forza o " +
              "attrezzi), Tessa regala una corda cerata e il suo " +
              "fischietto da nebbia: vantaggio alle prove per " +
              "orientarsi sul lago.",
            clue:"Le correnti portano tutto verso la cappella " +
              "sommersa, anche ciò che dovrebbe allontanarsene." }
        ] },
      { title:"Atto 2 — Sull'acqua nera",
        goal:"Raggiungere la cappella sommersa e capire chi suona.",
        scenes:[
          { title:"La traversata",
            dm:"Nebbia bassa, acqua immobile, rintocchi sempre più " +
              "vicini. A metà lago la barca urta qualcosa di morbido " +
              "che si sposta da solo.",
            challenge:"Anguille di limo (2–3) cercano di ribaltare " +
              "la barca, non di uccidere: chi cade in acqua deve " +
              "nuotare (Atletica CD 11) mentre le anguille girano " +
              "in cerchio, curiose.",
            clue:"Le anguille portano al collo frammenti di corda " +
              "di campana, annodati da mani umane." },
          { title:"La cappella sommersa",
            dm:"Il tetto emerge di un palmo: tegole verdi, una " +
              "finestra rotta, il campanile storto come un dito che " +
              "indica il cielo. Dentro, l'acqua arriva alla cintola " +
              "e la luce si muove anche senza vento.",
            challenge:"Esplorazione con aria limitata nelle stanze " +
              "allagate; guardiani di canne (2) difendono la " +
              "scaletta del campanile, ma si fermano se qualcuno " +
              "suona il fischietto da nebbia.",
            clue:"Sui muri, segni di gesso contano i giorni: " +
              "qualcuno vive qui, o ci ha vissuto a lungo." },
          { title:"Chi suona la campana",
            dm:"In cima al campanile, una figura avvolta in reti e " +
              "stracci tira la corda con mani che non sono più " +
              "mani. È l'Eco della campana: il ricordo di chi " +
              "aspettava soccorso, rimasto a chiamare.",
            challenge:"Non è un combattimento obbligato: l'Eco " +
              "risponde a chi parla con calma, ripete le ultime " +
              "parole di ogni frase e chiede: «Mi avete sentita?»",
            clue:"L'Eco non vuole vendetta: vuole che qualcuno " +
              "risponda al segnale e la accompagni a riva." }
        ] },
      { title:"Atto 3 — Rispondere al segnale",
        goal:"Decidere come chiudere la storia e cosa resta al villaggio.",
        scenes:[
          { title:"La notte dell'acqua alta",
            dm:"Il lago sale di colpo: le palafitte scricchiolano, " +
              "le barche si staccano. Il villaggio ha bisogno di " +
              "mani, non di eroi con la spada in pugno.",
            challenge:"Scena di soccorso a prove concatenate: " +
              "ancorare barche, svuotare magazzini, calmare la " +
              "folla. Ogni successo riduce i danni; l'Eco, se " +
              "trattata con gentilezza, guida i soccorritori " +
              "suonando dove serve aiuto.",
            clue:"L'acqua sale perché la corda della campana, " +
              "impigliata nella paratia della vecchia diga, la sta " +
              "tenendo socchiusa." },
          { title:"La scelta alla diga",
            dm:"Liberare la paratia fa defluire il lago ma zittisce " +
              "la campana per sempre. Lasciarla com'è condanna " +
              "Vadochiaro a un'alluvione lenta. Esiste una terza " +
              "via: spostare la campana a riva, insieme.",
            challenge:"La terza via richiede il villaggio intero: " +
              "persuadere il campanaro a suonare lui, una volta, " +
              "in risposta (Persuasione CD 13, o automatica se gli " +
              "hanno portato il fazzoletto ricamato trovato in " +
              "cappella).",
            clue:"Il fazzoletto con le iniziali della sorella è " +
              "nella nicchia dietro l'altare sommerso." },
          { title:"Epilogo",
            dm:"Qualunque scelta, chiudi con un'immagine: la " +
              "campana a riva che suona per le feste, oppure il " +
              "silenzio nuovo sul lago e Tessa che incide l'ultima " +
              "tacca sul remo.",
            challenge:"Ricompense: la paga promessa, la barca se " +
              "l'hanno meritata, e il titolo onorario di " +
              "«Risponditori» inciso sulla banchina.",
            clue:"Gancio futuro: sotto la cappella c'è una cripta " +
              "asciutta che nessuno ha aperto. Ancora." }
        ] }
    ],
    npcs:[
      { name:"Tessa Marangoni", role:"Traghettatrice di Vadochiaro",
        attitude:"amichevole",
        look:"Mani grandi, treccia grigia, stivali sempre bagnati.",
        want:"Che il lago torni un posto di lavoro, non di paura.",
        tell:"Conta le cose sulle dita quando è nervosa.",
        leva:"Chi aiuta la sua barca, per lei è di famiglia.",
        secret:"Ha già visto la figura nel campanile e le ha " +
          "lasciato del pane. Non l'ha detto a nessuno.",
        phrases:"«Sul lago, chi grida si perde. Chi ascolta, arriva.»",
        notes:"Guida ideale per l'atto 2; non combatte, ma conosce " +
          "ogni corrente.",
        color:"#2e6f6a", ac:12, hpMax:14, initMod:1,
        attack:{ name:"Remo", bonus:3, damage:"1d6+1" } },
      { name:"Aldo Campanari", role:"Vecchio campanaro, 78 anni",
        attitude:"neutrale",
        look:"Curvo, orecchio sempre teso verso il lago.",
        want:"Che nessuno tocchi la campana. E, sotto sotto, " +
          "sentirla suonare un'ultima volta da vicino.",
        tell:"Si tocca il petto a ogni rintocco, come per contarli.",
        leva:"Il ricordo della sorella: chi lo tratta con rispetto " +
          "ottiene la verità intera.",
        secret:"Quarant'anni fa tagliò la corda per salvarsi. " +
          "La sorella restò a suonare.",
        phrases:"«Le campane non chiamano i vivi. Chiamano chi " +
          "deve rispondere.»",
        notes:"Cuore emotivo della campagna: la sua scelta chiude " +
          "l'atto 3.",
        color:"#8a6a24", ac:10, hpMax:8, initMod:-1,
        attack:{ name:"Bastone", bonus:1, damage:"1d4" } },
      { name:"Sindaca Vera Lodi", role:"Sindaca di Vadochiaro",
        attitude:"amichevole",
        look:"Giacca cerata, registro dei conti sempre in mano.",
        want:"Risolvere in fretta e senza panico: la fiera del " +
          "pesce è tra dieci giorni.",
        tell:"Sorride con la bocca, mai con gli occhi, quando " +
          "parla di soldi.",
        leva:"La reputazione del villaggio e la fiera.",
        secret:"Ha già chiesto un preventivo per dragare il lago " +
          "e vendere il bronzo della campana.",
        phrases:"«Problemi grandi, soluzioni semplici. Possibilmente " +
          "prima della fiera.»",
        notes:"Committente e possibile antagonista burocratica.",
        color:"#7a4a6e", ac:11, hpMax:12, initMod:0,
        attack:{ name:"Pugnale", bonus:2, damage:"1d4+1" } }
    ],
    monsters:[
      { name:"Anguilla di limo", type:"Bestia acquatica originale",
        cr:"1/4", ac:12, hpMax:11, speed:0, color:"#3f6b4f",
        stats:{ FOR:12, DES:14, COS:12, INT:2, SAG:12, CAR:4 },
        saveProf:{}, profBonus:2,
        attacks:[{ name:"Morso viscido", bonus:4, damage:"1d6+2",
          note:"Se colpisce una creatura in acqua, la trascina di " +
            "1,5 m verso il largo." }],
        skills:"Nuoto silenzioso", senses:"Percezione delle vibrazioni",
        languages:"—", resistances:"", immunities:"", vulnerabilities:"",
        traits:"Curiosa, non predatrice: attacca barche e remi " +
          "perché la campana la rende nervosa. Fugge se ferita " +
          "gravemente o se la campana tace." },
      { name:"Guardiano di canne", type:"Costrutto vegetale originale",
        cr:"1/2", ac:13, hpMax:22, speed:6, color:"#5c7a3a",
        stats:{ FOR:14, DES:8, COS:14, INT:3, SAG:12, CAR:5 },
        saveProf:{}, profBonus:2,
        attacks:[{ name:"Braccio di giunco", bonus:4, damage:"1d8+2",
          note:"Portata 3 m nelle stanze allagate." }],
        skills:"", senses:"Vista cieca 9 m", languages:"Comprende " +
          "il fischio dei traghettatori",
        resistances:"Contundente", immunities:"Veleno",
        vulnerabilities:"Fuoco",
        traits:"Nato da reti, canne e vecchie corde: difende la " +
          "scaletta del campanile. Il fischietto da nebbia lo " +
          "calma per un minuto." },
      { name:"Eco della campana", type:"Spirito originale",
        cr:"2", ac:13, hpMax:38, speed:9, color:"#6e7f9e",
        stats:{ FOR:8, DES:15, COS:12, INT:11, SAG:14, CAR:16 },
        saveProf:{ SAG:true, CAR:true }, profBonus:2,
        attacks:[{ name:"Rintocco", bonus:5, damage:"2d6+3",
          note:"Danni da tuono; chi fallisce Saggezza CD 12 è " +
            "assordato fino a fine turno." }],
        skills:"Persuasione +5", senses:"Scurovisione 18 m",
        languages:"La lingua del villaggio, con eco",
        resistances:"Non magico", immunities:"Veleno, necrotico",
        vulnerabilities:"",
        traits:"Non vuole uccidere: vuole risposta. Se qualcuno " +
          "suona una campana, un fischietto o la chiama per nome " +
          "con gentilezza, smette di attaccare e ascolta." }
    ],
    handouts:[
      { title:"Avviso del consiglio di Vadochiaro",
        text:"Si cercano persone coraggiose e discrete per " +
          "indagare sui rintocchi provenienti dal lago e sul " +
          "rialzo delle acque. Compenso: 150 monete d'oro, vitto " +
          "e alloggio, uso della barca del traghetto. Presentarsi " +
          "dalla sindaca. Si prega di non spargere voci.",
        shared:false },
      { title:"Lettera bagnata (trovata in cappella)",
        text:"«…se l'acqua sale ancora, suona tre volte e aspetta. " +
          "Io rispondo dal molo, come sempre. Non restare sola " +
          "con la campana, sorella mia. — A.»",
        shared:false }
    ],
    factions:[
      { name:"Il lago che sale", goal:"L'acqua sommerge le " +
          "palafitte entro la fiera del pesce",
        notes:"Avanza di 1 a ogni notte in cui la campana suona " +
          "senza risposta.", clock:1, max:6, shared:true }
    ],
    loot:[
      { name:"Corda cerata (15 m)", price:5, qty:1,
        note:"Non si inzuppa; regalo di Tessa se aiutano con la barca." },
      { name:"Fischietto da nebbia", price:10, qty:1,
        note:"Calma i guardiani di canne e orienta sul lago." },
      { name:"Pozione di guarigione", price:50, qty:2,
        note:"Nel magazzino del consiglio, chiavi dalla sindaca." }
    ],
    diarySeed:"Campagna pronta caricata: «La campana sotto il " +
      "lago». Gancio: rintocchi dal lago, acqua che sale, " +
      "consiglio che offre 150 mo. Verità per il DM: l'Eco della " +
      "campana chiama soccorso da quarant'anni; la corda tiene " +
      "socchiusa la paratia della diga."
  },
  {
    id:"serra-dei-vetri-neri",
    title:"La serra dei vetri neri",
    subtitle:"Una serra abbandonata dove le piante ripetono le " +
      "voci di chi è entrato prima di voi.",
    levels:"Livelli 3–5", sessions:"3 sessioni", players:"3–6 giocatori",
    mapName:"La serra dei vetri neri", mapSeed:445102,
    synopsis:"Sulla collina sopra il borgo di Pietralta, la serra " +
      "della botanica Elide Vantini è chiusa da vent'anni, da " +
      "quando lei sparì durante una notte di tempesta. Ora i vetri " +
      "anneriti riflettono una luce che non c'è, le piante " +
      "crescono fuori stagione e chi passa sul sentiero sente " +
      "frasi intere, dette con voci conosciute. L'erede vuole " +
      "vendere il terreno, ma prima qualcuno deve certificare che " +
      "dentro non c'è «niente di pericoloso». Dentro c'è un giardino " +
      "che ricorda tutto — e che sta proteggendo qualcosa.",
    hook:"L'erede vi consegna una chiave di ottone, una mappa " +
      "ingiallita della serra e una sola raccomandazione: " +
      "«Se sentite la mia voce chiamarvi da dentro, non sono io. " +
      "Io resto in paese.»",
    acts:[
      { title:"Atto 1 — Il borgo e la chiave",
        goal:"Raccogliere storie, strumenti e un primo assaggio " +
          "delle voci.",
        scenes:[
          { title:"Pietralta e l'erede",
            dm:"Borgo di pietra, una piazza, tre versioni diverse " +
              "della sparizione di Elide: fuggita, morta, «diventata " +
              "parte della serra».",
            challenge:"Indagini sociali: ogni versione contiene un " +
              "dettaglio vero (il temporale, il seme raro, la porta " +
              "chiusa dall'interno).",
            clue:"Elide studiava una pianta che «trattiene i suoni» " +
              "per aiutare chi perde la memoria." },
          { title:"L'erborista e i rimedi",
            dm:"L'erborista del borgo vende tappi di cera, guanti " +
              "spessi e un infuso amaro «contro le voci che non " +
              "sono vostre».",
            challenge:"Chi compra e ascolta i consigli guadagna " +
              "vantaggio contro gli effetti sonori della serra " +
              "nella prima visita.",
            clue:"«Le piante non mentono. Ripetono. È diverso, e " +
              "più pericoloso.»" },
          { title:"Il sentiero delle frasi",
            dm:"Salendo alla serra, le siepi ripetono frammenti: " +
              "risate, un nome, «…non aprire la terza porta…».",
            challenge:"Saggezza CD 12 per non seguire una voce " +
              "familiare fuori sentiero; chi la segue trova un " +
              "vecchio attrezzo da giardiniere con iniziali E.V.",
            clue:"Le voci sono registrazioni, non spiriti: ripetono " +
              "solo ciò che è stato detto vicino alle piante." }
        ] },
      { title:"Atto 2 — Dentro la serra",
        goal:"Esplorare le tre ali, capire le regole del giardino " +
          "e trovare il diario di Elide.",
        scenes:[
          { title:"L'ala delle felci",
            dm:"Umidità, luce verde, foglie grandi come scudi. " +
              "Le falene di fuliggine si alzano in nuvole quando " +
              "qualcuno parla a voce alta.",
            challenge:"Falene di fuliggine (sciame o 3–4 singole): " +
              "accecano e confondono; il silenzio o un sussurro le " +
              "tiene calme. Insegna la regola: in serra, la voce " +
              "è una risorsa.",
            clue:"Tra le felci, un cartellino scritto a mano: " +
              "«Ascoltano. Non rispondere a tutto.»" },
          { title:"L'ala dei vetri neri",
            dm:"Pannelli anneriti che riflettono la stanza com'era " +
              "vent'anni fa: tavoli pieni, una figura che scrive, " +
              "poi si volta verso di voi.",
            challenge:"Enigma visivo: confrontando riflesso e " +
              "realtà (Indagare CD 13) si trova il cassetto " +
              "nascosto con la prima metà del diario.",
            clue:"Diario, prima metà: Elide piantò il Seme " +
              "dell'Eco per conservare la voce della madre malata. " +
              "Funzionò troppo bene." },
          { title:"La terza porta",
            dm:"La porta che le voci sconsigliano: oltre, radici " +
              "parlanti ripetono le frasi dei personaggi stessi, " +
              "dette minuti prima, con toni leggermente sbagliati.",
            challenge:"Radici parlanti (2) e un custode di vetro " +
              "che difende il semenzaio; combattere è possibile, " +
              "ma ogni incantesimo con componente verbale viene " +
              "«imparato» e ripetuto il round dopo a vuoto.",
            clue:"Seconda metà del diario: Elide non sparì. Scelse " +
              "di restare come giardiniera del Seme, e la serra la " +
              "sta ancora ascoltando." }
        ] },
      { title:"Atto 3 — Il Seme dell'Eco",
        goal:"Decidere il destino della serra, del Seme e di Elide.",
        scenes:[
          { title:"La giardiniera",
            dm:"Nel cuore della serra, una donna anziana pota una " +
              "pianta luminosa e parla con tre voci diverse, " +
              "tutte sue. È Elide, invecchiata di vent'anni in " +
              "una stagione, o il giardino che la ricorda benissimo.",
            challenge:"Dialogo delicato: Elide teme che fuori " +
              "dalla serra le voci si spengano, compresa quella " +
              "della madre. Non è ostile; è stanca e protettiva.",
            clue:"Il Seme può essere trapiantato, ma serve un " +
              "luogo dove le voci siano benvenute: un teatro, un " +
              "tempio, una scuola." },
          { title:"L'erede e i compratori",
            dm:"Intanto l'erede arriva con due compratori e un " +
              "notaio: vogliono firmare entro sera, serra o non " +
              "serra. I vetri neri riflettono la scena di vent'anni " +
              "fa, e qualcuno tra i compratori riconosce una voce.",
            challenge:"Pressione sociale e tempo: negoziare, " +
              "mostrare le prove, o lasciare che la serra parli " +
              "da sola (con conseguenze imprevedibili ma oneste).",
            clue:"Uno dei compratori è il fratello di Elide: è " +
              "venuto a comprare per proteggere, non per demolire." },
          { title:"Epilogo",
            dm:"Trapianto, custodia o chiusura definitiva: ogni " +
              "scelta lascia un segno. Se il Seme resta, Pietralta " +
              "guadagna un giardino dove i vecchi ritrovano le " +
              "voci perdute — e i giovani imparano ad ascoltare.",
            challenge:"Ricompense: paga dell'erede, un taglio del " +
              "Seme in vaso (ripete una frase al giorno, a scelta " +
              "del DM) e la gratitudine del borgo.",
            clue:"Gancio futuro: altre serre, altri semi. Qualcuno " +
              "sta raccogliendo le voci del mondo, una pianta " +
              "alla volta." }
        ] }
    ],
    npcs:[
      { name:"Elide Vantini", role:"Botanica, giardiniera della serra",
        attitude:"neutrale",
        look:"Capelli bianchi intrecciati con rampicanti, mani " +
          "da terra, occhi lucidissimi.",
        want:"Proteggere il Seme dell'Eco e la voce di sua madre.",
        tell:"A volte risponde con la voce di qualcun altro, " +
          "poi si scusa ridendo.",
        leva:"La memoria: chi le porta una storia nuova, lei " +
          "lo ascolta fino in fondo.",
        secret:"Non sa più dove finisce lei e dove comincia " +
          "il giardino. E non le dispiace.",
        phrases:"«Le piante non dimenticano. Siamo noi che " +
          "dimentichiamo di ascoltare.»",
        notes:"Non è un boss: è una scelta. Se attaccata, la " +
          "serra la difende.",
        color:"#4f7a3a", ac:12, hpMax:34, initMod:2,
        attack:{ name:"Forbici da pota", bonus:5, damage:"1d8+3" } },
      { name:"Corrado Vantini", role:"Erede, nipote di Elide",
        attitude:"neutrale",
        look:"Abito buono, chiave di ottone sempre in tasca.",
        want:"Vendere e chiudere con il passato. O forse no.",
        tell:"Chiama la serra «l'immobile», mai «la serra di zia».",
        leva:"I ricordi d'infanzia in serra, se qualcuno glieli " +
          "restituisce con garbo.",
        secret:"Da bambino sentì la voce della nonna tra le " +
          "piante. Non l'ha mai detto.",
        phrases:"«Certificate che è sicura. Il resto non mi " +
          "riguarda. …Non mi riguarda, vero?»",
        notes:"Committente; può diventare alleato nell'atto 3.",
        color:"#5a4a7a", ac:11, hpMax:16, initMod:0,
        attack:{ name:"Pugnale", bonus:3, damage:"1d4+1" } },
      { name:"Marta Erbaiola", role:"Erborista di Pietralta",
        attitude:"amichevole",
        look:"Grembiule pieno di tasche, odore di salvia e fumo.",
        want:"Che la serra non venga bruciata dai superstiziosi.",
        tell:"Assaggia ogni infuso prima di venderlo, anche " +
          "quelli degli altri.",
        leva:"Rispetto per il suo sapere pratico.",
        secret:"Porta da vent'anni semi e acqua alla serra, " +
          "di notte, senza entrare.",
        phrases:"«Le piante non mentono. Ripetono. È diverso.»",
        notes:"Fornitrice di rimedi e informazioni oneste.",
        color:"#7a5a2e", ac:12, hpMax:18, initMod:1,
        attack:{ name:"Falce piccola", bonus:4, damage:"1d6+2" } }
    ],
    monsters:[
      { name:"Falena di fuliggine", type:"Bestia originale",
        cr:"1/4", ac:13, hpMax:7, speed:3, color:"#4a4a55",
        stats:{ FOR:6, DES:16, COS:10, INT:2, SAG:12, CAR:6 },
        saveProf:{}, profBonus:2,
        attacks:[{ name:"Polvere d'ali", bonus:5, damage:"1d4+3",
          note:"Costituzione CD 11 o accecato fino a fine turno." }],
        skills:"Furtività +5", senses:"Scurovisione 18 m",
        languages:"—", resistances:"", immunities:"",
        vulnerabilities:"Fuoco",
        traits:"Si agita con le voci alte e i rumori improvvisi; " +
          "in silenzio si posa e dorme. Volo 9 m." },
      { name:"Radice parlante", type:"Pianta originale",
        cr:"1", ac:14, hpMax:30, speed:3, color:"#3a5f2e",
        stats:{ FOR:16, DES:8, COS:15, INT:6, SAG:13, CAR:12 },
        saveProf:{ COS:true }, profBonus:2,
        attacks:[{ name:"Frusta radicale", bonus:5, damage:"1d10+3",
          note:"Portata 3 m; se colpisce, afferra (fuga CD 13)." },
          { name:"Eco distorto", bonus:4, damage:"1d8+2",
            note:"Danni psichici; ripete una frase del bersaglio " +
              "con tono sbagliato." }],
        skills:"", senses:"Percezione delle vibrazioni 12 m",
        languages:"Ripete frasi ascoltate",
        resistances:"Contundente", immunities:"Accecato, assordato",
        vulnerabilities:"Fuoco",
        traits:"Impara le componenti verbali: un incantesimo " +
          "lanciato vicino a lei viene ripetuto a vuoto il " +
          "round successivo, senza effetto ma con grande scena." },
      { name:"Custode di vetro", type:"Costrutto originale",
        cr:"3", ac:16, hpMax:52, speed:9, color:"#2e3a44",
        stats:{ FOR:17, DES:12, COS:16, INT:8, SAG:13, CAR:10 },
        saveProf:{ FOR:true, COS:true }, profBonus:2,
        attacks:[{ name:"Braccio di vetro nero", bonus:6,
            damage:"2d6+3", note:"Tagliente; riflette una luce " +
              "che non c'è." },
          { name:"Riflesso passato", bonus:5, damage:"1d10+3",
            note:"Danni radiosi; il bersaglio vede se stesso " +
              "vent'anni fa o tra vent'anni (Saggezza CD 12 o " +
              "spaventato per 1 round)." }],
        skills:"Percezione +3", senses:"Scurovisione 18 m",
        languages:"Comprende la voce di Elide",
        resistances:"Tagliente non magico", immunities:"Veleno, psichico",
        vulnerabilities:"Tuono",
        traits:"Difende il semenzaio. Si ferma se Elide parla, " +
          "o se qualcuno depone le armi e dichiara a voce alta " +
          "di essere venuto ad ascoltare." }
    ],
    handouts:[
      { title:"Mappa ingiallita della serra",
        text:"Tre ali disegnate a inchiostro: felci a ovest, " +
          "vetri neri a est, semenzaio al centro. In margine, " +
          "con grafia minuta: «Terza porta: bussare piano. " +
          "Le voci dormono.»",
        shared:false },
      { title:"Pagina del diario di Elide (prima metà)",
        text:"«Il Seme trattiene i suoni come la terra trattiene " +
          "l'acqua. Oggi ho risentito mamma che mi chiamava per " +
          "la cena. Se questo è un errore, è l'errore più " +
          "gentile che abbia mai fatto.»",
        shared:false }
    ],
    factions:[
      { name:"La vendita della serra", goal:"L'erede firma e i " +
          "compratori demoliscono",
        notes:"Avanza a ogni giorno perso o scandalo in paese.",
        clock:0, max:6, shared:false },
      { name:"Il giardino che ricorda", goal:"Le voci si fanno " +
          "più forti e meno controllabili",
        notes:"Avanza quando in serra si grida o si combatte.",
        clock:1, max:6, shared:true }
    ],
    loot:[
      { name:"Tappi di cera e guanti spessi", price:2, qty:4,
        note:"Vantaggio contro effetti sonori nella prima visita." },
      { name:"Infuso amaro di Marta", price:15, qty:2,
        note:"Chiarisce la mente: vantaggio a una prova di " +
          "Saggezza contro illusioni sonore." },
      { name:"Taglio del Seme in vaso", price:0, qty:1,
        note:"Ricompensa finale: ripete una frase al giorno." }
    ],
    diarySeed:"Campagna pronta caricata: «La serra dei vetri " +
      "neri». Gancio: certificare la serra per l'erede; le piante " +
      "ripetono le voci. Verità per il DM: Elide vive ancora in " +
      "serra come giardiniera del Seme dell'Eco; un compratore " +
      "è suo fratello."
  }
  ];

  function v30cCampaignPrepText(c){
    var lines = [c.title + " — " + c.levels + " · " + c.sessions,
      "", c.synopsis, "", "Gancio: " + c.hook];
    c.acts.forEach(function(act){
      lines.push("", act.title, "Obiettivo: " + act.goal);
      act.scenes.forEach(function(sc, i){
        lines.push("", (i + 1) + ". " + sc.title,
          "DM: " + sc.dm,
          "Sfida: " + sc.challenge,
          "Indizio: " + sc.clue);
      });
    });
    return lines.join("\n");
  }
  function v30cFreshIds(list){
    return v30cArr(list).map(function(item){
      var copy = v30cClone(item) || {};
      copy.id = v30cUid();
      return copy;
    });
  }
  /* innesto additivo: dedupe per nome/titolo, tetti rispettati */
  function v30cApplyCampaignAdditive(stateLike, campaign){
    var st = stateLike;
    var report = { npcs:0, monsters:0, handouts:0, factions:0,
                   loot:0, diary:0, skipped:0 };
    if(!v30cIsObj(st) || !campaign) return report;
    var plan = [
      ["npcs", campaign.npcs, V30C_CAPS.npcs, "npcs", "name"],
      ["monsters", campaign.monsters, V30C_CAPS.monsters,
        "monsters", "name"],
      ["handouts", campaign.handouts, V30C_CAPS.handouts,
        "handouts", "title"],
      ["factions", campaign.factions, V30C_CAPS.factions,
        "factions", "name"],
      ["loot", campaign.loot, V30C_CAPS.loot, "loot", "name"]
    ];
    plan.forEach(function(p){
      var key = p[0], items = v30cArr(p[1]), cap = p[2],
          field = p[4];
      if(!Array.isArray(st[key])) st[key] = [];
      items.forEach(function(item){
        var name = v30cTrim(item[field], 100).toLowerCase();
        var dup = st[key].some(function(x){
          return x && v30cTrim(x[field], 100).toLowerCase() === name;
        });
        if(dup || st[key].length >= cap){ report.skipped++; return; }
        var copy = v30cClone(item);
        copy.id = v30cUid();
        st[key].push(copy);
        report[p[3]]++;
      });
    });
    if(!Array.isArray(st.diary)) st.diary = [];
    if(st.diary.length < V30C_CAPS.diary){
      st.diary.unshift({ id:v30cUid(), at:Date.now(),
        session:campaign.title, text:campaign.diarySeed,
        tags:"campagna pronta", people:"", places:"",
        createdAt:Date.now(), updatedAt:Date.now() });
      report.diary = 1;
    }
    var prep = "\n\n===== " + campaign.title + " =====\n" +
      v30cCampaignPrepText(campaign);
    st.sessionNotes = (String(st.sessionNotes || "") + prep)
      .slice(-6000);
    return report;
  }
  /* stato completo per "nuova campagna" o download .braciere:
     base = defaultState() dell'app se disponibile (UI), altrimenti
     scheletro minimo compatibile con sanitizeState */
  function v30cBuildCampaignState(campaign, baseState, keepCharacters){
    var st = v30cIsObj(baseState) ? v30cClone(baseState) : {
      v:1, characters:[], selectedId:null,
      map:{ type:"sketch", seed:campaign.mapSeed,
        name:campaign.mapName, image:"", w:1600, h:1100 },
      drawing:{ objects:[] }, grid:{ on:true, size:50 },
      adv:"normale", history:[], initiative:{ entries:[],
        activeId:null, round:1 },
      sessionNotes:"", diary:[], monsters:[], npcs:[],
      handouts:[], factions:[], loot:[], creatures:[],
      fog:{ mode:"none", ops:[] }, templates:[], dmPins:[],
      maps:[], currentMapId:null, unit:"m",
      encounter:{ qty:{}, partyCount:4, partyLevel:3 },
      campaignName:campaign.title
    };
    if(Array.isArray(keepCharacters) && keepCharacters.length)
      st.characters = v30cClone(keepCharacters);
    if(!v30cArr(st.characters).length)
      st.characters = [{ id:v30cUid(), name:"Personaggio",
        cls:"", level:1, hp:10, hpMax:10, ac:12, speed:9,
        stats:{ FOR:10, DES:10, COS:10, INT:10, SAG:10, CAR:10 },
        attack:{ name:"Attacco", bonus:2, damage:"1d6" },
        notes:"", conditions:[], inventory:[], spells:[],
        spellSlots:[], gold:0, xp:0 }];
    st.selectedId = st.characters[0].id;
    st.campaignName = campaign.title;
    st.map = { type:"sketch", seed:campaign.mapSeed,
      name:campaign.mapName, image:"", w:1600, h:1100 };
    st.drawing = { objects:[] };
    st.fog = { mode:"none", ops:[] };
    st.templates = [];
    st.dmPins = [];
    st.creatures = [];
    st.initiative = { entries:[], activeId:null, round:1 };
    st.history = [];
    st.monsters = v30cFreshIds(campaign.monsters);
    st.selectedMonsterId = st.monsters.length ? st.monsters[0].id : null;
    st.npcs = v30cFreshIds(campaign.npcs);
    st.selectedNpcId = st.npcs.length ? st.npcs[0].id : null;
    st.handouts = v30cFreshIds(campaign.handouts);
    st.factions = v30cFreshIds(campaign.factions);
    st.loot = v30cFreshIds(campaign.loot);
    st.diary = [{ id:v30cUid(), at:Date.now(),
      session:campaign.title, text:campaign.diarySeed,
      tags:"campagna pronta", people:"", places:"",
      createdAt:Date.now(), updatedAt:Date.now() }];
    st.sessionNotes = v30cCampaignPrepText(campaign).slice(0, 6000);
    st.maps = [];
    st.currentMapId = null;
    return st;
  }

  /* ---------- 17: assistente DM locale (generatori originali) ----------
     Tutto offline, tabelle scritte per Braciere. Ogni generatore
     accetta un rng iniettabile (test) e ritorna {title, text, data}. */
  var V30C_ENCOUNTERS = {
    bosco:{ label:"Bosco e radure",
      foes:["lupi di cenere","banditi di passo","cinghiali corazzati " +
        "di corteccia","corvi guardiani troppo intelligenti",
        "un eremita che difende il suo orto con trappole gentili"],
      terrain:["tronchi caduti che fanno da copertura",
        "una radura di funghi luminosi che si spengono se calpestati",
        "un ruscello guadoso che rallenta chi è in armatura pesante"],
      goal:["proteggere un viandante ferito","recuperare un carro " +
        "incastrato","attraversare senza dare fuoco alla radura"] },
    palude:{ label:"Palude e acque basse",
      foes:["anguille di limo","rane tamburo che chiamano rinforzi",
        "sciacalli di canneto","una vecchia chiatta abitata da " +
        "contrabbandieri"],
      terrain:["passerelle marce che reggono una persona alla volta",
        "pozze di fango che afferrano gli stivali",
        "nebbia bassa che taglia la visuale a 9 metri"],
      goal:["raggiungere la barca prima della marea",
        "non svegliare ciò che dorme sotto la passerella",
        "salvare le casse di provviste dall'acqua"] },
    montagna:{ label:"Montagna e passi",
      foes:["capre da guerra addestrate da pastori ostili",
        "predoni del valico","un gigante gentile che chiede un " +
        "pedaggio in storie, non in oro","aquile che difendono il nido"],
      terrain:["un ponte di corda che oscilla a ogni colpo mancato",
        "ghiaione instabile: chi corre, scivola",
        "un rifugio di pietra con una sola porta"],
      goal:["tenere il valico finché la carovana passa",
        "negoziare il pedaggio senza perdere la faccia",
        "scendere prima che la bufera chiuda il passo"] },
    citta:{ label:"Città e vicoli",
      foes:["tagliaborse organizzati in squadra","guardie corrotte " +
        "in borghese","una banda di tetti che ruba solo ai ricchi",
        "un duellante in cerca di reputazione"],
      terrain:["bancarelle che si ribaltano e creano copertura",
        "tetti collegati da assi","una fontana che rende tutto scivoloso"],
      goal:["catturare senza uccidere, con testimoni intorno",
        "proteggere un testimone fino al tribunale",
        "non farsi riconoscere dalla ronda"] },
    sotterraneo:{ label:"Sotterranei e rovine",
      foes:["scarabei lanterna che esplodono in luce",
        "guardiani di pietra con ordini vecchi di secoli",
        "funghi parlanti che barattano passaggi con ricordi",
        "topi corazzati con un capo che porta una corona di latta"],
      terrain:["una sala che si allaga lentamente",
        "specchi di bronzo che mostrano la stanza un minuto fa",
        "scale che cambiano direzione quando nessuno guarda"],
      goal:["uscire prima che l'aria finisca",
        "recuperare l'oggetto senza svegliare la sala",
        "convincere i guardiani che la guerra è finita"] },
    costa:{ label:"Costa e porto",
      foes:["granchi martello che difendono le uova",
        "marinai ammutinati","gabbiani ladri addestrati da un " +
        "vecchio farista","una sirena di scoglio che canta solo " +
        "per chi è triste"],
      terrain:["scogli bagnati e onde a tempo: ogni 3 round, " +
        "un'onda spazza la riva","reti e casse come copertura",
        "una barca che si allontana lentamente dalla banchina"],
      goal:["salvare il carico prima dell'onda",
        "raggiungere il faro e riaccenderlo",
        "trattare con chi non vuole oro, ma una canzone"] }
  };
  var V30C_TACTICS = [
    "I nemici colpiscono e si ritirano verso il terreno favorevole: " +
      "chi li insegue da solo, si espone.",
    "Un nemico resta indietro a dare ordini: se cade o viene " +
      "zittito, gli altri perdono coraggio.",
    "I nemici puntano a separare il gruppo, non a uccidere: " +
      "spinte, corde, porte che si chiudono.",
    "A metà scontro qualcosa cambia: arriva un terzo incomodo, " +
      "il terreno cede, o i nemici ricevono un segnale e trattano.",
    "I nemici proteggono qualcosa di fragile al centro della " +
      "scena: ogni colpo mancato rischia di romperlo.",
    "Chi resta indietro viene circondato; chi avanza unito, " +
      "trova i nemici impreparati."
  ];
  var V30C_TWIST_PARTS = {
    rivelazione:[
      "L'antagonista stava proteggendo il gruppo da qualcosa di peggio.",
      "Il tesoro cercato è già stato speso — per salvare il villaggio.",
      "La persona da salvare è partita volontariamente e non vuole tornare.",
      "La mappa era giusta, ma disegnata da chi voleva essere seguito.",
      "Il mostro temuto è l'ultimo guardiano di un patto antico.",
      "Due fazioni rivali stanno obbedendo alla stessa persona, senza saperlo.",
      "L'oggetto maledetto è innocuo: la maledizione è la voce che lo circonda.",
      "Il traditore ha tradito per comprare tempo a tutti gli altri."
    ],
    conseguenza:[
      "Ora il gruppo deve scegliere a chi credere, in pubblico.",
      "La vittoria crea un vuoto di potere che qualcuno riempirà entro sera.",
      "Un alleato chiede il conto: il favore andava restituito ieri.",
      "La notizia si sparge e cambia il prezzo di tutto, anche della verità.",
      "Qualcuno nel gruppo riconosce un dettaglio che non dovrebbe conoscere.",
      "Il prossimo passo è chiaro, ma farlo costa una reputazione."
    ],
    indizio:[
      "Ripensa a un dettaglio già visto: una frase ripetuta due volte, " +
        "un oggetto fuori posto, una porta già aperta.",
      "Un NPC secondario lo sapeva da sempre e lo aveva detto, " +
        "in mezzo ad altre cose.",
      "Il luogo stesso lo raccontava: segni, usura, assenze.",
      "La versione ufficiale aveva un buco di un'ora che nessuno " +
        "aveva notato."
    ]
  };
  var V30C_NAME_STYLES = {
    montanaro:{ label:"Montanaro e rustico",
      start:["Bran","Tor","Gher","Valt","Roc","Fen","Alp","Cim","Bosc","Gran"],
      end:["o","e","a","ino","etta","aldo","ina","etto","aro","ella"],
      surname:["Pietraforgia","Valchiusa","Dossalto","Rivafredda",
        "Cimabosco","Sassolungo","Ventarossa","Pontesecco"] },
    portuale:{ label:"Portuale e marinaro",
      start:["Mar","Vel","Cor","Sal","Ond","Port","Farr","Bric","Gav","Timm"],
      end:["o","a","ino","ina","etto","ella","aro","etta","one","ina"],
      surname:["Salgemma","Ventilargo","Banchina","Faroalto",
        "Marechiaro","Cordalunga","Salsedine","Portobello"] },
    bosco:{ label:"Del bosco e delle radure",
      start:["Sil","Fron","Mus","Rad","Fior","Lun","Ver","Ombr","Elc","Noc"],
      end:["a","o","ina","etto","ella","ino","ara","etta","io","ia"],
      surname:["Frondeverdi","Muschiobasso","Radiconda","Lunachiaro",
        "Ombralunga","Fiorisecchi","Nocciolata","Verdelago"] },
    nobile:{ label:"Nobile e di corte",
      start:["Aurel","Cels","Dorian","Elv","Fior","Gav","Isol","Lor","Mira","Vald"],
      end:["io","ia","ano","ana","eo","ea","ino","ina","ardo","arda"],
      surname:["Altavilla","Montefiore","Valdoro","Chiaramonte",
        "Bellafonte","Roccaforte","Ventimiglia","Serravalle"] },
    deserto:{ label:"Del deserto e delle carovane",
      start:["Sah","Zar","Amir","Tal","Nadir","Qas","Raml","Jas","Omar","Sel"],
      end:["a","im","ir","ia","an","ah","ina","ek","ur","a"],
      surname:["Delle Dune","Del Pozzo","Carovaniero","Sabbiachiaro",
        "Oasiperduta","Ventoasciutto","Stelladelsud","Pozzoscuro"] }
  };
  var V30C_NICKNAMES = ["il Paziente","la Sveglia","Mezzanotte",
    "il Contafavole","Tre Dita","la Muta","il Senza Fretta",
    "Occhi di Pozzo","il Rimandato","la Cartografa","Mezza Luna",
    "il Troppo Onesto"];
  var V30C_TRAITS = [
    "ride sempre un secondo prima della battuta",
    "colleziona chiavi che non aprono niente",
    "parla alle piante e giura che rispondono",
    "non si siede mai con le spalle alla porta",
    "ricorda ogni debito, anche quelli degli altri",
    "canticchia quando mente",
    "porta sempre un secondo paio di scarpe, per qualcuno",
    "scrive lettere che non spedisce mai",
    "sa il nome di tutti i cani del quartiere",
    "si scusa con i mobili quando ci sbatte contro"
  ];
  function v30cGenEncounter(opts, rng){
    opts = opts || {};
    rng = rng || v30cRng;
    var level = v30cClamp(v30cInt(opts.level, 3), 1, 20);
    var party = v30cClamp(v30cInt(opts.party, 4), 1, 12);
    var envKey = V30C_ENCOUNTERS[opts.env] ? opts.env : "bosco";
    var env = V30C_ENCOUNTERS[envKey];
    var diff = ["facile","medio","difficile","mortale"]
      .indexOf(opts.difficulty) >= 0 ? opts.difficulty : "medio";
    var mult = { facile:0.6, medio:1, difficile:1.5, mortale:2.2 }[diff];
    /* budget indicativo in PE: scala semplice e dichiarata,
       non una tabella ufficiale */
    var budget = Math.round(party * (25 + level * level * 12) * mult);
    var foeCount = v30cClamp(Math.round(party * mult) +
      (rng() < 0.5 ? 0 : 1), 1, 14);
    var foes = v30cPick(rng, env.foes);
    var terrain = v30cPick(rng, env.terrain);
    var goal = v30cPick(rng, env.goal);
    var tactic = v30cPick(rng, V30C_TACTICS);
    var title = "Incontro — " + env.label + " (" + diff + ")";
    var text = title + "\n" +
      "Gruppo: " + party + " personaggi di livello " + level +
      " · budget indicativo ~" + budget + " PE (calibra a occhio " +
      "con le schede che hai al tavolo).\n" +
      "Chi c'è: " + foeCount + " × " + foes + ".\n" +
      "Terreno: " + terrain + ".\n" +
      "Obiettivo oltre la vittoria: " + goal + ".\n" +
      "Tattica: " + tactic + "\n" +
      "Via d'uscita: lascia sempre una fuga possibile o una " +
      "trattativa: un incontro che può finire in tre modi è " +
      "meglio di uno che finisce in un modo solo.";
    return { title:title, text:text,
      data:{ env:envKey, level:level, party:party, difficulty:diff,
        budget:budget, foeCount:foeCount, foes:foes,
        terrain:terrain, goal:goal, tactic:tactic } };
  }
  function v30cGenNames(opts, rng){
    opts = opts || {};
    rng = rng || v30cRng;
    var styleKey = V30C_NAME_STYLES[opts.style] ? opts.style
      : "montanaro";
    var style = V30C_NAME_STYLES[styleKey];
    var count = v30cClamp(v30cInt(opts.count, 8), 1, 20);
    var seen = {}, names = [], guard = 0;
    while(names.length < count && guard++ < 200){
      var name = v30cPick(rng, style.start) + v30cPick(rng, style.end);
      name = name.charAt(0).toUpperCase() + name.slice(1);
      var full = name + " " + v30cPick(rng, style.surname);
      if(seen[full]) continue;
      seen[full] = true;
      names.push({ name:full,
        nickname:v30cPick(rng, V30C_NICKNAMES),
        trait:v30cPick(rng, V30C_TRAITS) });
    }
    var title = "Nomi — " + style.label;
    var text = title + "\n" + names.map(function(n){
      return "• " + n.name + " («" + n.nickname + "»): " + n.trait + ".";
    }).join("\n");
    return { title:title, text:text,
      data:{ style:styleKey, names:names } };
  }
  function v30cGenTwist(opts, rng){
    opts = opts || {};
    rng = rng || v30cRng;
    var context = v30cTrim(opts.context, 120);
    var rev = v30cPick(rng, V30C_TWIST_PARTS.rivelazione);
    var cons = v30cPick(rng, V30C_TWIST_PARTS.conseguenza);
    var clue = v30cPick(rng, V30C_TWIST_PARTS.indizio);
    var title = "Colpo di scena" + (context ? " — " + context : "");
    var text = title + "\n" +
      "Rivelazione: " + rev + "\n" +
      "Conseguenza immediata: " + cons + "\n" +
      "Indizio da seminare prima: " + clue + "\n" +
      "Regola d'oro: il colpo di scena deve rendere le scelte " +
      "passate più interessanti, non inutili.";
    return { title:title, text:text,
      data:{ context:context, rivelazione:rev, conseguenza:cons,
        indizio:clue } };
  }

  /* ---------- 18: statistiche e recap dalla cronologia ----------
     state.history è accessibile lato DM (ultimi 60 tiri, con nat,
     formula, etichetta, nome, importante, dice[]). Danni = tiri con
     etichetta «Nome — danni …» o nome «Danni». Attribuzione =
     prefisso prima di « — » nell'etichetta. L'archivio locale
     (store separato) accumula i tiri visti oltre il tetto dei 60. */
  function v30cRollIsDamage(h){
    var label = String((h && h.label) || "");
    var name = String((h && h.name) || "");
    return /—\s*danni\b/i.test(label) || /^danni$/i.test(name.trim());
  }
  function v30cRollWho(h){
    var label = String((h && h.label) || "");
    var idx = label.indexOf(" — ");
    if(idx > 0) return label.slice(0, idx).trim();
    return "";
  }
  function v30cComputeStats(history){
    var list = v30cArr(history).filter(function(h){
      return h && isFinite(h.total);
    });
    var st = { rolls:list.length, d20:0, crit:0, fumble:0,
      d20Sum:0, d20Avg:null, critPct:null,
      highest:null, lowest:null,
      damageRolls:0, damageTotal:0, damageAvg:null, maxDamage:null,
      byWho:{}, memorable:[] };
    list.forEach(function(h){
      var who = v30cRollWho(h) || "Senza nome";
      if(!st.byWho[who])
        st.byWho[who] = { rolls:0, crit:0, fumble:0,
                          damageRolls:0, damageTotal:0 };
      st.byWho[who].rolls++;
      if(isFinite(h.nat)){
        st.d20++;
        st.d20Sum += +h.nat;
        if(+h.nat === 20){ st.crit++; st.byWho[who].crit++; }
        if(+h.nat === 1){ st.fumble++; st.byWho[who].fumble++; }
      }
      if(!st.highest || +h.total > +st.highest.total) st.highest = h;
      if(!st.lowest || +h.total < +st.lowest.total) st.lowest = h;
      if(v30cRollIsDamage(h)){
        st.damageRolls++;
        st.damageTotal += +h.total;
        st.byWho[who].damageRolls++;
        st.byWho[who].damageTotal += +h.total;
        if(!st.maxDamage || +h.total > +st.maxDamage.total)
          st.maxDamage = h;
      }
    });
    if(st.d20){
      st.d20Avg = Math.round((st.d20Sum / st.d20) * 10) / 10;
      st.critPct = Math.round((st.crit / st.d20) * 1000) / 10;
    }
    if(st.damageRolls)
      st.damageAvg = Math.round(
        (st.damageTotal / st.damageRolls) * 10) / 10;
    /* memorabili: stellati, critici, fallimenti, danno massimo,
       totale massimo — senza doppioni, max 8, ordine cronologico */
    var seen = {}, mem = [];
    function addMem(h, why){
      if(!h) return;
      var key = h.id || (h.time + "|" + h.label + "|" + h.total);
      if(seen[key]) return;
      seen[key] = true;
      mem.push({ roll:h, why:why });
    }
    list.filter(function(h){ return h.important; })
      .forEach(function(h){ addMem(h, "stellato"); });
    list.filter(function(h){ return +h.nat === 20; })
      .forEach(function(h){ addMem(h, "critico"); });
    list.filter(function(h){ return +h.nat === 1; })
      .forEach(function(h){ addMem(h, "fallimento critico"); });
    addMem(st.maxDamage, "danno più alto");
    addMem(st.highest, "totale più alto");
    st.memorable = mem.slice(0, 8).sort(function(a, b){
      return (+a.roll.time || 0) - (+b.roll.time || 0);
    });
    return st;
  }
  function v30cStatsArchiveScan(archive, history){
    /* archive: oggetto per-campagna mutato in place; ritorna quanti
       tiri nuovi sono stati archiviati */
    if(!v30cIsObj(archive)) return 0;
    if(!v30cIsObj(archive.seen)) archive.seen = {};
    ["rolls","d20","crit","fumble","damageRolls","damageTotal",
     "maxDamage"].forEach(function(k){
      if(!isFinite(archive[k])) archive[k] = 0;
    });
    if(!isFinite(archive.since)) archive.since = Date.now();
    var added = 0;
    v30cArr(history).forEach(function(h){
      if(!h || !isFinite(h.total)) return;
      var key = h.id || (h.time + "|" + h.label + "|" + h.total);
      if(archive.seen[key]) return;
      archive.seen[key] = 1;
      archive.rolls++;
      if(isFinite(h.nat)){
        archive.d20++;
        if(+h.nat === 20) archive.crit++;
        if(+h.nat === 1) archive.fumble++;
      }
      if(v30cRollIsDamage(h)){
        archive.damageRolls++;
        archive.damageTotal += +h.total;
        if(+h.total > archive.maxDamage) archive.maxDamage = +h.total;
      }
      added++;
    });
    /* tetto id ricordati: oltre, si dimenticano i più vecchi
       (possono rientrare se ancora in cronologia: effetto minimo
       e dichiarato in UI) */
    var keys = Object.keys(archive.seen);
    if(keys.length > 2000){
      keys.slice(0, keys.length - 2000).forEach(function(k){
        delete archive.seen[k];
      });
    }
    return added;
  }
  function v30cRollLine(h){
    var title = h.name || h.label || h.formula || "Tiro";
    var when = isFinite(h.time)
      ? new Date(+h.time).toLocaleString("it-IT") : "";
    return "• " + title + ": " + h.total +
      (h.formula ? " (" + h.formula + ")" : "") +
      (isFinite(h.nat) ? " · d20 naturale " + h.nat : "") +
      (when ? " · " + when : "");
  }
  function v30cStatsRecapText(campaignName, stats, archive){
    var lines = ["Recap statistiche — " +
      (campaignName || "Campagna"),
      new Date().toLocaleDateString("it-IT"), ""];
    if(!stats.rolls){
      lines.push("Nessun tiro in cronologia: i dadi non hanno " +
        "ancora parlato.");
      return lines.join("\n");
    }
    lines.push("Tiri in cronologia: " + stats.rolls +
      " (d20: " + stats.d20 + ")");
    if(stats.d20)
      lines.push("Critici: " + stats.crit + " (" + stats.critPct +
        "%) · Fallimenti critici: " + stats.fumble +
        " · Media d20 naturale: " + stats.d20Avg);
    if(stats.damageRolls)
      lines.push("Tiri di danno: " + stats.damageRolls +
        " · Danni totali: " + stats.damageTotal +
        " · Media: " + stats.damageAvg +
        " · Colpo più duro: " + stats.maxDamage.total +
        " (" + (stats.maxDamage.label || stats.maxDamage.name) + ")");
    var who = Object.keys(stats.byWho)
      .filter(function(k){ return k !== "Senza nome"; })
      .sort(function(a, b){
        return stats.byWho[b].damageTotal -
          stats.byWho[a].damageTotal;
      });
    if(who.length){
      lines.push("", "Per personaggio (dalla cronologia):");
      who.forEach(function(k){
        var w = stats.byWho[k];
        lines.push("• " + k + ": " + w.rolls + " tiri, " +
          w.crit + " critici, " + w.damageTotal + " danni totali");
      });
    }
    if(stats.memorable.length){
      lines.push("", "Tiri memorabili:");
      stats.memorable.forEach(function(m){
        lines.push(v30cRollLine(m.roll) + " [" + m.why + "]");
      });
    }
    if(archive && archive.rolls > stats.rolls)
      lines.push("", "Archivio locale (oltre gli ultimi 60 tiri): " +
        archive.rolls + " tiri visti, " + archive.crit +
        " critici, " + archive.damageTotal + " danni totali, " +
        "colpo più duro " + archive.maxDamage + ".");
    return lines.join("\n");
  }

  /* ---------- interfaccia (solo browser) ---------- */
  var v30cPendingPack = null;
  var v30cAssistantOut = null;
  var v30cPhoneSig = "";
  var v30cStatsSig = "";
  var v30cHashSeen = "";

  function v30cEl(sel, root){
    return (root || document).querySelector(sel);
  }
  function v30cIsPlayer(){
    return !!(G.__BRACIERE_PLAYER_MODE__ ||
      (typeof location !== "undefined" &&
       /(^|[#?&])(player|giocatori|join)(=|&|$)/.test(
         String(location.hash || "") + String(location.search || ""))));
  }
  function v30cToast(msg, isErr){
    if(typeof G.showGlobalToast === "function" && !v30cIsPlayer()){
      G.showGlobalToast(msg, !!isErr);
      return;
    }
    var box = v30cEl("#v30cToast");
    if(!box){
      box = document.createElement("div");
      box.id = "v30cToast";
      box.setAttribute("role", "status");
      box.setAttribute("aria-live", "polite");
      document.body.appendChild(box);
    }
    box.textContent = msg;
    box.className = "v30c-toast" + (isErr ? " err" : "");
    box.hidden = false;
    clearTimeout(box._v30cTimer);
    box._v30cTimer = setTimeout(function(){ box.hidden = true; }, 4200);
  }
  function v30cConfirm(title, text, okLabel){
    if(typeof G.confirmDialog === "function")
      return G.confirmDialog(title, text, okLabel || "Conferma");
    return Promise.resolve(
      typeof confirm === "function" ? confirm(title + "\n\n" + text)
        : false);
  }
  function v30cDownload(filename, text, type){
    var blob = new Blob([text], { type:type || "application/json" });
    if(typeof G.downloadBlob === "function"){
      G.downloadBlob(blob, filename);
      return;
    }
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(function(){
      URL.revokeObjectURL(url);
      a.remove();
    }, 400);
  }
  function v30cCopy(text, okMsg){
    function done(){ v30cToast(okMsg || "Copiato."); }
    function fallback(){
      var ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      try{ document.execCommand("copy"); done(); }
      catch(e){ v30cToast("Copia non riuscita: seleziona e copia " +
        "a mano.", true); }
      ta.remove();
    }
    if(typeof navigator !== "undefined" && navigator.clipboard &&
       navigator.clipboard.writeText)
      navigator.clipboard.writeText(text).then(done, fallback);
    else fallback();
  }
  function v30cPersistTable(){
    try{ if(typeof G.save === "function") G.save(); }catch(e){}
    try{
      if(typeof G.refreshAll === "function") G.refreshAll();
      else {
        ["__braciereRenderHomebrew","__braciereRenderDiario",
         "__braciereRenderNpcs","__braciereRenderBestiary"]
          .forEach(function(k){
            if(typeof G[k] === "function") G[k]();
          });
      }
    }catch(e){}
    v30cStatsSig = "";
  }
  function v30cInjectCss(){
    if(v30cEl("#v30cCss")) return;
    var style = document.createElement("style");
    style.id = "v30cCss";
    style.textContent = [
      ".v30c-card{border:1px solid var(--line,#d8c49c);border-radius:14px;",
      "padding:14px;margin:14px 0;background:var(--panel,#fffaf0);",
      "color:var(--ink,#2c2115)}",
      ".v30c-card h3{margin:0 0 6px}.v30c-card h4{margin:12px 0 6px}",
      ".v30c-hint{color:var(--muted,#75644c);font-size:13.5px;",
      "line-height:1.5}",
      ".v30c-grid{display:grid;grid-template-columns:repeat(auto-fit,",
      "minmax(170px,1fr));gap:10px;margin:10px 0}",
      ".v30c-field{display:flex;flex-direction:column;gap:4px;",
      "font-size:13px;font-weight:600}",
      ".v30c-field input,.v30c-field select,.v30c-field textarea{",
      "min-height:44px;padding:8px 10px;border:1px solid ",
      "var(--line2,#c3ab7c);border-radius:10px;background:",
      "var(--panel2,#f7ecd4);color:var(--ink,#2c2115);font:inherit}",
      ".v30c-actions{display:flex;flex-wrap:wrap;gap:8px;margin:10px 0}",
      ".v30c-actions .btn,.v30c-phone .btn{min-height:44px}",
      ".v30c-item{border:1px solid var(--line,#d8c49c);",
      "border-radius:12px;padding:10px 12px;margin:8px 0;",
      "background:var(--panel2,#f7ecd4)}",
      ".v30c-badge{display:inline-block;border:1.5px dashed ",
      "var(--brass,#8a6a24);color:var(--brass,#8a6a24);",
      "border-radius:999px;padding:1px 8px;font-size:12px;",
      "font-weight:700;margin:2px 4px 2px 0}",
      ".v30c-out{white-space:pre-wrap;border:1px solid ",
      "var(--line,#d8c49c);border-radius:12px;padding:12px;",
      "background:var(--panel2,#f7ecd4);line-height:1.55;",
      "max-height:46vh;overflow:auto}",
      ".v30c-stats{display:grid;grid-template-columns:repeat(auto-fit,",
      "minmax(130px,1fr));gap:8px;margin:10px 0}",
      ".v30c-stat{border:1px solid var(--line,#d8c49c);",
      "border-radius:12px;padding:10px;text-align:center;",
      "background:var(--panel2,#f7ecd4)}",
      ".v30c-stat b{display:block;font-size:22px}",
      ".v30c-phone{border:1px solid var(--line,#d8c49c);",
      "border-radius:14px;padding:12px;margin:12px 0;",
      "background:var(--panel,#fffaf0);color:var(--ink,#2c2115)}",
      ".v30c-phone h3{margin:0 0 4px}",
      ".v30c-phone details{border-top:1px solid var(--line,#d8c49c);",
      "padding:8px 0}",
      ".v30c-phone summary{min-height:44px;display:flex;",
      "align-items:center;font-weight:700;cursor:pointer}",
      ".v30c-row{display:flex;align-items:center;gap:8px;",
      "flex-wrap:wrap;margin:6px 0}",
      ".v30c-row .grow{flex:1 1 140px}",
      ".v30c-qty{min-width:44px;min-height:44px}",
      ".v30c-ability{display:grid;grid-template-columns:",
      "repeat(3,1fr);gap:8px;margin:10px 0}",
      ".v30c-ability button{min-height:56px;border:1px solid ",
      "var(--line2,#c3ab7c);border-radius:12px;background:",
      "var(--panel2,#f7ecd4);color:var(--ink,#2c2115);font:inherit;",
      "cursor:pointer}",
      ".v30c-ability b{display:block;font-size:18px}",
      ".v30c-chip{min-height:44px;border:1px solid ",
      "var(--line2,#c3ab7c);border-radius:999px;padding:6px 12px;",
      "background:var(--panel2,#f7ecd4);color:var(--ink,#2c2115);",
      "font:inherit;cursor:pointer}",
      ".v30c-chip[aria-pressed=\"true\"]{background:",
      "var(--ember,#b44d18);color:var(--ember-ink,#fff7ea)}",
      ".v30c-pip{width:44px;height:44px;border-radius:50%;",
      "border:2px solid var(--brass,#8a6a24);background:transparent;",
      "color:var(--ink,#2c2115);font:inherit;cursor:pointer}",
      ".v30c-pip.used{background:var(--brass,#8a6a24);",
      "color:var(--ember-ink,#fff7ea)}",
      ".v30c-phone textarea{width:100%;min-height:110px;",
      "box-sizing:border-box;padding:10px;border:1px solid ",
      "var(--line2,#c3ab7c);border-radius:10px;background:",
      "var(--panel2,#f7ecd4);color:var(--ink,#2c2115);font:inherit}",
      ".v30c-phone input,.v30c-phone select{min-height:44px;",
      "padding:8px;border:1px solid var(--line2,#c3ab7c);",
      "border-radius:10px;background:var(--panel2,#f7ecd4);",
      "color:var(--ink,#2c2115);font:inherit;box-sizing:border-box}",
      ".v30c-toast{position:fixed;left:50%;bottom:calc(18px + ",
      "env(safe-area-inset-bottom,0px));transform:translateX(-50%);",
      "z-index:9999;max-width:min(92vw,560px);padding:12px 16px;",
      "border-radius:12px;background:var(--panel,#fffaf0);",
      "color:var(--ink,#2c2115);border:1px solid ",
      "var(--line2,#c3ab7c);box-shadow:var(--shadow,0 10px 30px ",
      "rgba(0,0,0,.25));line-height:1.45}",
      ".v30c-toast.err{border-color:var(--bad,#b3352b)}",
      "@media (max-width:640px){.v30c-ability{grid-template-columns:",
      "repeat(2,1fr)}}"
    ].join("");
    document.head.appendChild(style);
  }

  /* ----- 14 UI: scheda telefono ----- */
  function v30cPhoneYou(){
    try{
      var snap = G.joinState && G.joinState.lastSnap;
      if(snap && snap.you && snap.you.sheet) return snap.you;
    }catch(e){}
    return null;
  }
  function v30cPhoneCurrent(){
    var store = v30cLoadStore();
    var you = v30cPhoneYou();
    if(you){
      var key = v30cPhoneKey(you.charId,
        (you.sheet && you.sheet.name) || you.name);
      if(!store.phone.sheets[key]){
        store.phone.sheets[key] =
          v30cPhoneFromSnapshot(you, null);
        v30cSaveStore();
      }
      if(store.phone.activeKey !== key){
        store.phone.activeKey = key;
        v30cSaveStore();
      }
      return { sheet:store.phone.sheets[key], you:you, key:key };
    }
    var active = store.phone.activeKey;
    if(active && store.phone.sheets[active])
      return { sheet:store.phone.sheets[active], you:null, key:active };
    if(!store.phone.sheets.locale){
      store.phone.sheets.locale = v30cPhoneStandalone();
      store.phone.activeKey = "locale";
      v30cSaveStore();
    }
    return { sheet:store.phone.sheets.locale, you:null, key:"locale" };
  }
  function v30cPhoneSave(sheet){
    var store = v30cLoadStore();
    sheet.updatedAt = Date.now();
    store.phone.sheets[sheet.key] = v30cSanitizePhoneSheet(sheet);
    store.phone.activeKey = sheet.key;
    if(!v30cSaveStore())
      v30cToast("Memoria del telefono piena: scheda locale non " +
        "salvata. Esportala come file.", true);
    return store.phone.sheets[sheet.key];
  }
  function v30cPhoneRoll(formula, label){
    if(!v30cFormulaOk(formula)){
      v30cToast("Formula non valida: usa ad esempio 1d20+5 o 2d6+3.",
        true);
      return;
    }
    var joined = false;
    try{
      joined = !!(G.joinState && G.joinState.conn &&
        G.joinState.conn.open && G.joinState.welcomed);
    }catch(e){}
    if(joined && typeof G.joinSendRoll === "function"){
      G.joinSendRoll(formula, label || "");
      v30cToast("Tiro inviato al tavolo: " + (label || formula));
      return;
    }
    if(!v30cIsPlayer() && typeof G.doRoll === "function"){
      G.doRoll(formula, label || formula, { name:label || "" });
      return;
    }
    var res = v30cRollLocal(formula);
    var box = v30cEl("#v30cPhoneRollOut");
    if(box && res){
      box.hidden = false;
      box.textContent = (label ? label + ": " : "") + res.total +
        " (" + res.formula + " · " + res.detail + ")" +
        (res.nat === 20 ? " — critico!" :
         res.nat === 1 ? " — fallimento critico!" : "") +
        " · tiro locale, non visto dal DM";
    }
  }
  function v30cPhoneHtml(sheet, you){
    var prof = v30cProf(sheet.level);
    var percBase = 10 + v30cMod(sheet.stats.SAG);
    var dmLine = "";
    if(you && you.sheet){
      var sh = you.sheet;
      dmLine = "Collegato al tavolo del DM. Questa è la tua copia " +
        "locale: modifiche e note restano su questo telefono e " +
        "non si sincronizzano." +
        (sh.hp !== sheet.hp || sh.gold !== sheet.gold
          ? " Valori dal DM: PV " + sh.hp + "/" + sh.hpMax +
            ", oro " + (sh.gold || 0) + "."
          : "");
    }else{
      dmLine = "Scheda locale autonoma: funziona anche senza " +
        "sessione. Quando il DM ti assegna un personaggio, qui " +
        "compare la sua copia locale.";
    }
    var abilities = V30C_STATS.map(function(k){
      var mod = v30cMod(sheet.stats[k]);
      return '<button type="button" data-v30c-act="ability" ' +
        'data-k="' + k + '" aria-label="Prova di ' +
        V30C_STAT_NAMES[k] + '">' + k + "<b>" + sheet.stats[k] +
        "</b>" + v30cFmtMod(mod) + "</button>";
    }).join("");
    var conds = V30C_CONDITIONS.map(function(c){
      var on = sheet.conditions.indexOf(c) >= 0;
      return '<button type="button" class="v30c-chip" ' +
        'data-v30c-act="cond" data-c="' + v30cEsc(c) +
        '" aria-pressed="' + on + '">' + v30cEsc(c) + "</button>";
    }).join("");
    var inv = sheet.inventory.length ? sheet.inventory.map(
      function(it, i){
        return '<div class="v30c-row"><span class="grow"><b>' +
          v30cEsc(it.name) + "</b>" +
          (it.note ? "<br><small>" + v30cEsc(it.note) +
            "</small>" : "") + "</span>" +
          '<button type="button" class="btn small v30c-qty" ' +
          'data-v30c-act="inv-dec" data-i="' + i +
          '" aria-label="Diminuisci quantità">−</button>' +
          "<b>×" + it.qty + "</b>" +
          '<button type="button" class="btn small v30c-qty" ' +
          'data-v30c-act="inv-inc" data-i="' + i +
          '" aria-label="Aumenta quantità">+</button>' +
          '<button type="button" class="btn small danger" ' +
          'data-v30c-act="inv-del" data-i="' + i +
          '">Togli</button></div>';
      }).join("")
      : '<p class="v30c-hint">Inventario locale vuoto: aggiungi ' +
        "ciò che porti davvero.</p>";
    var slots = sheet.spellSlots.map(function(sl, i){
      if(!sl.max) return "";
      var pips = "";
      for(var j = 0; j < sl.max; j++)
        pips += '<button type="button" class="v30c-pip' +
          (j < sl.used ? " used" : "") +
          '" data-v30c-act="slot" data-lvl="' + i +
          '" data-j="' + j + '" aria-label="Slot livello ' +
          (i + 1) + " " + (j + 1) + (j < sl.used
            ? " usato" : " libero") + '">' + (j + 1) + "</button>";
      return '<div class="v30c-row"><b>Liv. ' + (i + 1) +
        "</b> " + pips + "<span>" + (sl.max - sl.used) + "/" +
        sl.max + " liberi</span></div>";
    }).join("");
    var spells = sheet.spells.length ? sheet.spells.map(
      function(sp, i){
        return '<div class="v30c-row"><label class="grow">' +
          '<input type="checkbox" data-v30c-act="spell-prep" ' +
          'data-i="' + i + '"' + (sp.prepared ? " checked" : "") +
          "> <b>" + v30cEsc(sp.name) + "</b> <small>" +
          (sp.level === "Trucchetto" ? "trucchetto"
            : "liv. " + v30cEsc(sp.level)) +
          (sp.note ? " · " + v30cEsc(sp.note) : "") +
          "</small></label>" +
          (sp.formula
            ? '<button type="button" class="btn small primary" ' +
              'data-v30c-act="spell-roll" data-i="' + i +
              '">Tira ' + v30cEsc(sp.formula) + "</button>" : "") +
          '<button type="button" class="btn small danger" ' +
          'data-v30c-act="spell-del" data-i="' + i +
          '">Togli</button></div>';
      }).join("")
      : '<p class="v30c-hint">Nessuna magia locale: aggiungi ' +
        "quelle che hai preparato.</p>";
    var statInputs = V30C_STATS.map(function(k){
      return '<label class="v30c-field">' + k +
        '<input type="number" min="1" max="30" data-v30c-field="stat-' +
        k + '" value="' + sheet.stats[k] + '"></label>';
    }).join("");
    return "<h3>La tua scheda <span class=\"v30c-badge\">telefono · " +
      "locale</span></h3>" +
      '<p class="v30c-hint">' + v30cEsc(dmLine) + "</p>" +
      "<h4>" + v30cEsc(sheet.name) + "</h4>" +
      '<p class="v30c-hint">' +
      v30cEsc([sheet.cls, sheet.subclass, sheet.background,
        sheet.feat].filter(Boolean).join(" · ") || "Personaggio") +
      " · livello " + sheet.level + " · competenza +" + prof +
      " · percezione passiva base " + percBase + "</p>" +
      '<div class="v30c-stats">' +
      '<div class="v30c-stat"><b>' + sheet.hp + "/" + sheet.hpMax +
      "</b>Punti ferita</div>" +
      '<div class="v30c-stat"><b>' + sheet.ac + "</b>Classe armatura</div>" +
      '<div class="v30c-stat"><b>' + sheet.speed + " m</b>Velocità</div>" +
      '<div class="v30c-stat"><b>' + sheet.gold +
      "</b>Monete d'oro</div></div>" +
      '<div class="v30c-row">' +
      '<button type="button" class="btn small" data-v30c-act="hp" ' +
      'data-d="-1">PV −1</button>' +
      '<button type="button" class="btn small" data-v30c-act="hp" ' +
      'data-d="-5">PV −5</button>' +
      '<button type="button" class="btn small" data-v30c-act="hp" ' +
      'data-d="1">PV +1</button>' +
      '<button type="button" class="btn small" data-v30c-act="hp" ' +
      'data-d="5">PV +5</button>' +
      '<button type="button" class="btn small" data-v30c-act="gold" ' +
      'data-d="-1">Oro −1</button>' +
      '<button type="button" class="btn small" data-v30c-act="gold" ' +
      'data-d="1">Oro +1</button></div>' +
      '<div class="v30c-ability">' + abilities + "</div>" +
      '<div class="v30c-row">' +
      '<button type="button" class="btn primary" ' +
      'data-v30c-act="attack">Attacco' +
      (sheet.attackName ? ": " + v30cEsc(sheet.attackName) : "") +
      " " + v30cFmtMod(sheet.attackBonus) + "</button>" +
      (sheet.attackDamage
        ? '<button type="button" class="btn" data-v30c-act="damage">' +
          "Danni " + v30cEsc(sheet.attackDamage) + "</button>" : "") +
      '<button type="button" class="btn" data-v30c-act="initiative">' +
      "Iniziativa " + v30cFmtMod(v30cMod(sheet.stats.DES)) +
      "</button></div>" +
      '<div class="v30c-out" id="v30cPhoneRollOut" hidden></div>' +
      "<details><summary>Condizioni e concentrazione</summary>" +
      '<div class="v30c-row">' + conds + "</div>" +
      '<label class="v30c-field">Concentrazione su' +
      '<input type="text" maxlength="80" data-v30c-field="conc" ' +
      'value="' + v30cEsc(sheet.conc) +
      '" placeholder="Es. Benedizione"></label></details>' +
      "<details open><summary>Inventario (" +
      sheet.inventory.length + ")</summary>" + inv +
      '<div class="v30c-row">' +
      '<input class="grow" type="text" maxlength="80" ' +
      'id="v30cInvName" placeholder="Nuovo oggetto" ' +
      'aria-label="Nuovo oggetto">' +
      '<input type="number" min="1" max="999" value="1" ' +
      'id="v30cInvQty" aria-label="Quantità" style="width:84px">' +
      '<button type="button" class="btn primary" ' +
      'data-v30c-act="inv-add">Aggiungi</button></div></details>' +
      "<details open><summary>Magie e slot (" +
      sheet.spells.length + ")</summary>" +
      (slots || '<p class="v30c-hint">Nessuno slot: impostali in ' +
        "«Modifica scheda» o risincronizza dal DM.</p>") + spells +
      '<div class="v30c-row">' +
      '<input class="grow" type="text" maxlength="80" ' +
      'id="v30cSpellName" placeholder="Nuova magia" ' +
      'aria-label="Nuova magia">' +
      '<select id="v30cSpellLevel" aria-label="Livello magia">' +
      V30C_SPELL_LEVELS.map(function(l){
        return '<option value="' + l + '">' +
          (l === "Trucchetto" ? "Trucchetto" : "Liv. " + l) +
          "</option>";
      }).join("") + "</select>" +
      '<input type="text" maxlength="30" id="v30cSpellFormula" ' +
      'placeholder="Formula es. 2d6+3" aria-label="Formula magia" ' +
      'style="width:130px">' +
      '<button type="button" class="btn primary" ' +
      'data-v30c-act="spell-add">Aggiungi</button></div></details>' +
      "<details open><summary>Note proprie (solo su questo " +
      "telefono)</summary>" +
      '<textarea data-v30c-field="notes" maxlength="8000" ' +
      'placeholder="Indizi, promesse, nomi da ricordare… ' +
      'Nessuno le vede: né il DM né gli altri giocatori.">' +
      v30cEsc(sheet.notes) + "</textarea>" +
      '<p class="v30c-hint">Salvataggio automatico locale.</p>' +
      "</details>" +
      "<details><summary>Modifica scheda locale</summary>" +
      '<div class="v30c-grid">' +
      '<label class="v30c-field">Nome<input type="text" ' +
      'maxlength="60" data-v30c-field="name" value="' +
      v30cEsc(sheet.name) + '"></label>' +
      '<label class="v30c-field">Classe / specie<input type="text" ' +
      'maxlength="60" data-v30c-field="cls" value="' +
      v30cEsc(sheet.cls) + '"></label>' +
      '<label class="v30c-field">Livello<input type="number" ' +
      'min="1" max="20" data-v30c-field="level" value="' +
      sheet.level + '"></label>' +
      '<label class="v30c-field">PV massimi<input type="number" ' +
      'min="1" max="9999" data-v30c-field="hpMax" value="' +
      sheet.hpMax + '"></label>' +
      '<label class="v30c-field">CA<input type="number" min="0" ' +
      'max="40" data-v30c-field="ac" value="' + sheet.ac +
      '"></label>' +
      '<label class="v30c-field">Velocità (m)<input type="number" ' +
      'min="0" max="60" step="0.5" data-v30c-field="speed" value="' +
      sheet.speed + '"></label>' +
      '<label class="v30c-field">Oro<input type="number" min="0" ' +
      'data-v30c-field="gold" value="' + sheet.gold + '"></label>' +
      '<label class="v30c-field">Attacco<input type="text" ' +
      'maxlength="50" data-v30c-field="attackName" value="' +
      v30cEsc(sheet.attackName) + '"></label>' +
      '<label class="v30c-field">Bonus attacco<input type="number" ' +
      'min="-20" max="20" data-v30c-field="attackBonus" value="' +
      sheet.attackBonus + '"></label>' +
      '<label class="v30c-field">Danni<input type="text" ' +
      'maxlength="30" data-v30c-field="attackDamage" value="' +
      v30cEsc(sheet.attackDamage) + '"></label>' +
      statInputs + "</div>" +
      '<div class="v30c-grid">' + sheet.spellSlots.map(
        function(sl, i){
          return '<label class="v30c-field">Slot liv. ' + (i + 1) +
            '<input type="number" min="0" max="9" ' +
            'data-v30c-field="slot-' + i + '" value="' + sl.max +
            '"></label>';
        }).join("") + "</div></details>" +
      '<div class="v30c-actions">' +
      (you
        ? '<button type="button" class="btn" data-v30c-act="resync">' +
          "Risincronizza dal DM (note conservate)</button>" : "") +
      '<button type="button" class="btn" data-v30c-act="export">' +
      "Esporta scheda locale</button>" +
      '<button type="button" class="btn" data-v30c-act="import">' +
      "Importa scheda locale…</button>" +
      '<input type="file" id="v30cPhoneFile" ' +
      'accept=".json,application/json" hidden ' +
      'aria-label="Scegli un file scheda locale">' +
      '<button type="button" class="btn" data-v30c-act="rest">' +
      "Riposo lungo locale (PV e slot pieni)</button></div>";
  }
  function v30cPhoneRender(force){
    var panel = v30cEl("#v30cPhonePanel");
    if(!panel) return;
    var cur = v30cPhoneCurrent();
    var sig = cur.key + "|" + JSON.stringify(cur.sheet) + "|" +
      (cur.you ? "join" : "solo");
    if(!force && sig === v30cPhoneSig) return;
    if(!force && panel.contains(document.activeElement) &&
       /INPUT|TEXTAREA|SELECT/.test(
         document.activeElement.tagName || "")) return;
    v30cPhoneSig = sig;
    var openState = Array.prototype.map.call(
      panel.querySelectorAll("details"),
      function(d){ return !!d.open; });
    panel.innerHTML = v30cPhoneHtml(cur.sheet, cur.you);
    if(openState.length){
      var details = panel.querySelectorAll("details");
      if(details.length === openState.length)
        Array.prototype.forEach.call(details, function(d, i){
          d.open = openState[i];
        });
    }
  }
  function v30cPhoneBind(panel){
    if(panel.dataset.v30cBound) return;
    panel.dataset.v30cBound = "1";
    panel.addEventListener("click", function(e){
      var btn = e.target.closest &&
        e.target.closest("[data-v30c-act]");
      if(!btn) return;
      var act = btn.getAttribute("data-v30c-act");
      var cur = v30cPhoneCurrent();
      var sheet = v30cClone(cur.sheet);
      var i = v30cInt(btn.getAttribute("data-i"), -1);
      function commit(){
        v30cPhoneSave(sheet);
        v30cPhoneSig = "";
        v30cPhoneRender(true);
      }
      if(act === "ability"){
        var k = btn.getAttribute("data-k");
        var mod = v30cMod(sheet.stats[k]);
        v30cPhoneRoll("1d20" + (mod ? v30cFmtMod(mod) : ""),
          sheet.name.split(" ")[0] + " — " + V30C_STAT_NAMES[k]);
      }else if(act === "attack"){
        v30cPhoneRoll("1d20" + v30cFmtMod(sheet.attackBonus),
          sheet.name.split(" ")[0] + " — attacco " +
          (sheet.attackName || ""));
      }else if(act === "damage"){
        v30cPhoneRoll(sheet.attackDamage,
          sheet.name.split(" ")[0] + " — danni " +
          (sheet.attackName || ""));
      }else if(act === "initiative"){
        var im = v30cMod(sheet.stats.DES);
        v30cPhoneRoll("1d20" + (im ? v30cFmtMod(im) : ""),
          sheet.name.split(" ")[0] + " — iniziativa");
      }else if(act === "hp"){
        sheet.hp = v30cClamp(sheet.hp +
          v30cInt(btn.getAttribute("data-d"), 0), -999, sheet.hpMax);
        commit();
      }else if(act === "gold"){
        sheet.gold = Math.max(0, sheet.gold +
          v30cInt(btn.getAttribute("data-d"), 0));
        commit();
      }else if(act === "cond"){
        var c = btn.getAttribute("data-c");
        var at = sheet.conditions.indexOf(c);
        if(at >= 0) sheet.conditions.splice(at, 1);
        else sheet.conditions.push(c);
        commit();
      }else if(act === "inv-inc" && sheet.inventory[i]){
        sheet.inventory[i].qty =
          Math.min(999, sheet.inventory[i].qty + 1);
        commit();
      }else if(act === "inv-dec" && sheet.inventory[i]){
        sheet.inventory[i].qty--;
        if(sheet.inventory[i].qty < 1)
          sheet.inventory.splice(i, 1);
        commit();
      }else if(act === "inv-del"){
        sheet.inventory.splice(i, 1);
        commit();
      }else if(act === "inv-add"){
        var name = v30cTrim((v30cEl("#v30cInvName", panel) || {})
          .value, 80);
        if(!name){ v30cToast("Scrivi il nome dell'oggetto.", true);
          return; }
        sheet.inventory.push({ name:name,
          qty:v30cClamp(v30cInt((v30cEl("#v30cInvQty", panel) || {})
            .value, 1), 1, 999), note:"" });
        commit();
      }else if(act === "spell-del"){
        sheet.spells.splice(i, 1);
        commit();
      }else if(act === "spell-roll" && sheet.spells[i]){
        v30cPhoneRoll(sheet.spells[i].formula,
          sheet.name.split(" ")[0] + " — " + sheet.spells[i].name);
      }else if(act === "spell-add"){
        var sname = v30cTrim((v30cEl("#v30cSpellName", panel) || {})
          .value, 80);
        if(!sname){ v30cToast("Scrivi il nome della magia.", true);
          return; }
        sheet.spells.push({ name:sname,
          level:(v30cEl("#v30cSpellLevel", panel) || {}).value ||
            "Trucchetto",
          prepared:true,
          formula:v30cTrim((v30cEl("#v30cSpellFormula", panel) || {})
            .value, 30), note:"" });
        commit();
      }else if(act === "slot"){
        var lvl = v30cInt(btn.getAttribute("data-lvl"), 0);
        var j = v30cInt(btn.getAttribute("data-j"), 0);
        var sl = sheet.spellSlots[lvl];
        if(sl) sl.used = (j < sl.used) ? j : j + 1;
        commit();
      }else if(act === "rest"){
        sheet.hp = sheet.hpMax;
        sheet.spellSlots.forEach(function(s){ s.used = 0; });
        commit();
        v30cToast("Riposo lungo locale: PV e slot ripristinati " +
          "sul telefono.");
      }else if(act === "resync" && cur.you){
        v30cConfirm("Risincronizza dal DM",
          "La copia locale viene riallineata alla scheda del DM " +
          "(PV, oro, inventario, magie, slot). Le note proprie " +
          "restano. Continuare?", "Risincronizza").then(function(ok){
            if(!ok) return;
            var fresh = v30cPhoneFromSnapshot(cur.you, cur.sheet);
            v30cPhoneSave(fresh);
            v30cPhoneSig = "";
            v30cPhoneRender(true);
            v30cToast("Scheda riallineata dal DM; note conservate.");
          });
      }else if(act === "export"){
        v30cDownload("scheda-" + v30cSlug(sheet.name) + ".json",
          JSON.stringify({ app:"braciere-scheda-locale",
            formatVersion:1, sheet:sheet }, null, 2));
      }else if(act === "import"){
        var file = v30cEl("#v30cPhoneFile", panel);
        if(file) file.click();
      }
    });
    panel.addEventListener("change", function(e){
      var t = e.target;
      if(t.id === "v30cPhoneFile" && t.files && t.files[0]){
        var reader = new FileReader();
        reader.onload = function(){
          try{
            var parsed = JSON.parse(String(reader.result || ""));
            var raw = parsed.sheet || parsed;
            var cur = v30cPhoneCurrent();
            var imported = v30cSanitizePhoneSheet(raw,
              { key:cur.key, charId:cur.sheet.charId,
                notes:cur.sheet.notes });
            imported.key = cur.key;
            imported.charId = cur.sheet.charId;
            v30cPhoneSave(imported);
            v30cPhoneSig = "";
            v30cPhoneRender(true);
            v30cToast("Scheda locale importata sul telefono.");
          }catch(err){
            v30cToast("File scheda non leggibile.", true);
          }
        };
        reader.readAsText(t.files[0]);
        t.value = "";
        return;
      }
      if(t.getAttribute && t.getAttribute("data-v30c-act") ===
         "spell-prep"){
        var cur2 = v30cPhoneCurrent();
        var sheet2 = v30cClone(cur2.sheet);
        var idx = v30cInt(t.getAttribute("data-i"), -1);
        if(sheet2.spells[idx]){
          sheet2.spells[idx].prepared = !!t.checked;
          v30cPhoneSave(sheet2);
          v30cPhoneSig = "";
        }
        return;
      }
      v30cPhoneFieldChange(t);
    });
    panel.addEventListener("input", function(e){
      var t = e.target;
      if(t.getAttribute &&
         t.getAttribute("data-v30c-field") === "notes")
        v30cPhoneFieldChange(t, true);
    });
  }
  function v30cPhoneFieldChange(t, quiet){
    if(!t.getAttribute) return;
    var field = t.getAttribute("data-v30c-field");
    if(!field) return;
    var cur = v30cPhoneCurrent();
    var sheet = v30cClone(cur.sheet);
    if(field.indexOf("stat-") === 0)
      sheet.stats[field.slice(5)] = v30cInt(t.value, 10);
    else if(field.indexOf("slot-") === 0){
      var lvl = v30cInt(field.slice(5), 0);
      if(sheet.spellSlots[lvl])
        sheet.spellSlots[lvl].max = v30cClamp(v30cInt(t.value, 0), 0, 9);
    }
    else if(["level","hpMax","ac","speed","gold","attackBonus"]
            .indexOf(field) >= 0)
      sheet[field] = v30cNum(t.value, sheet[field]);
    else sheet[field] = t.value;
    v30cPhoneSave(sheet);
    v30cPhoneSig = "";
    if(!quiet) v30cPhoneRender(true);
  }
  function v30cEnsurePhonePanel(){
    var sheetEl = v30cEl("[data-player-sheet]");
    var joinCard = v30cEl("#joinScreen .join-card");
    var host = sheetEl ? sheetEl.parentNode : joinCard;
    if(!host) return;
    var panel = v30cEl("#v30cPhonePanel");
    if(!panel){
      panel = document.createElement("section");
      panel.id = "v30cPhonePanel";
      panel.className = "v30c-phone";
      panel.setAttribute("aria-label",
        "La tua scheda sul telefono");
      v30cPhoneBind(panel);
    }
    if(panel.parentNode !== host){
      if(sheetEl && sheetEl.nextSibling)
        host.insertBefore(panel, sheetEl.nextSibling);
      else host.appendChild(panel);
      v30cPhoneSig = "";
    }
    v30cPhoneRender(false);
  }

  /* ----- 15 UI: mercato homebrew ----- */
  function v30cPackBadges(pack){
    var counts = v30cPackCounts(pack);
    return '<span class="v30c-badge">Homebrew</span>' +
      '<span class="v30c-badge">' + counts.totale + " voci</span>" +
      V30C_KINDS.filter(function(k){ return counts[k]; })
        .map(function(k){
          return '<span class="v30c-badge">' + V30C_KIND_LABEL[k] +
            ": " + counts[k] + "</span>";
        }).join("") +
      "<br><small>Autore: " + v30cEsc(pack.author) +
      " · Provenienza: " + v30cEsc(pack.provenance) +
      " · Licenza: " + v30cEsc(pack.license) +
      " · Versione " + v30cEsc(pack.version) + "</small>" +
      (pack.tags.length ? "<br><small>Tag: " +
        v30cEsc(pack.tags.join(", ")) + "</small>" : "") +
      (pack.description ? "<p>" + v30cEsc(pack.description) +
        "</p>" : "");
  }
  function v30cMarketRender(){
    var card = v30cEl("#v30cMarketCard");
    if(!card) return;
    var store = v30cLoadStore();
    var shelf = v30cEl("#v30cShelf", card);
    if(shelf){
      shelf.innerHTML = store.market.packs.length
        ? store.market.packs.map(function(pack){
            return '<article class="v30c-item"><b>' +
              v30cEsc(pack.title) + "</b><br>" +
              v30cPackBadges(pack) +
              '<div class="v30c-actions">' +
              '<button type="button" class="btn small primary" ' +
              'data-v30c-mkt="install" data-id="' + pack.id +
              '">Installa nel tavolo</button>' +
              '<button type="button" class="btn small" ' +
              'data-v30c-mkt="download" data-id="' + pack.id +
              '">Scarica file</button>' +
              '<button type="button" class="btn small" ' +
              'data-v30c-mkt="link" data-id="' + pack.id +
              '">Copia link</button>' +
              '<button type="button" class="btn small danger" ' +
              'data-v30c-mkt="delete" data-id="' + pack.id +
              '">Togli dallo scaffale</button></div></article>';
          }).join("")
        : '<p class="v30c-hint">Scaffale vuoto: crea un pacchetto ' +
          "dalla tua raccolta o importane uno da file/link.</p>";
    }
    var prev = v30cEl("#v30cPackPreview", card);
    if(prev){
      if(v30cPendingPack){
        prev.hidden = false;
        prev.innerHTML = "<b>Anteprima import: " +
          v30cEsc(v30cPendingPack.title) + "</b><br>" +
          v30cPackBadges(v30cPendingPack) +
          '<p class="v30c-hint">Installando, le voci entrano ' +
          "nella raccolta personale marcate Homebrew con " +
          "provenienza e licenza qui sopra. I duplicati (stesso " +
          "tipo e nome) vengono saltati. Braciere mostra " +
          "provenienza e licenza dichiarate, non le verifica: " +
          "installa solo materiale che hai il diritto di usare.</p>" +
          '<div class="v30c-actions">' +
          '<button type="button" class="btn primary" ' +
          'data-v30c-mkt="install-pending">Installa pacchetto</button>' +
          '<button type="button" class="btn" ' +
          'data-v30c-mkt="shelve-pending">Metti sullo scaffale</button>' +
          '<button type="button" class="btn" ' +
          'data-v30c-mkt="cancel-pending">Annulla</button></div>';
      }else{
        prev.hidden = true;
        prev.innerHTML = "";
      }
    }
  }
  function v30cMarketInstall(pack){
    if(!G.state){
      v30cToast("Tavolo non disponibile in questa finestra.", true);
      return;
    }
    v30cConfirm("Installa pacchetto homebrew",
      "«" + pack.title + "» di " + pack.author + " (" +
      v30cPackCounts(pack).totale + " voci). Provenienza: " +
      pack.provenance + ". Licenza: " + pack.license +
      ". I duplicati vengono saltati.", "Installa")
      .then(function(ok){
        if(!ok) return;
        var report = v30cInstallPack(G.state, pack);
        v30cPersistTable();
        v30cToast("Pacchetto installato: " + report.installed +
          " voci aggiunte" +
          (report.skippedDup ? ", " + report.skippedDup +
            " duplicati saltati" : "") +
          (report.skippedCap ? ", " + report.skippedCap +
            " oltre il limite" : "") + ".");
      });
  }
  function v30cEnsureMarketCard(){
    if(v30cIsPlayer()) return;
    var tab = v30cEl("#tab-archivio");
    if(!tab || v30cEl("#v30cMarketCard")) return;
    var store = v30cLoadStore();
    var card = document.createElement("div");
    card.className = "arch-card v30c-card";
    card.id = "v30cMarketCard";
    card.innerHTML =
      "<h3>Mercato homebrew <span class=\"v30c-badge\">pacchetti" +
      "</span></h3>" +
      '<p class="v30c-hint">Impacchetta la tua raccolta homebrew ' +
      "con titolo, autore, <b>provenienza e licenza</b>, e " +
      "condividila come <b>file</b> o come <b>link</b> " +
      "(#homebrew=…: il contenuto viaggia nel link stesso, nessun " +
      "server). Chi lo riceve vede l'anteprima con provenienza e " +
      "licenza prima di installare. Il file è compatibile anche " +
      "con l'import homebrew qui sopra. Condividi solo materiale " +
      "che hai il diritto di condividere. Attenzione: gli NPC " +
      "impacchettati includono segreti e note del DM.</p>" +
      '<div class="v30c-grid">' +
      '<label class="v30c-field">Titolo pacchetto' +
      '<input type="text" id="v30cPackTitle" maxlength="80" ' +
      'placeholder="Es. Creature della palude"></label>' +
      '<label class="v30c-field">Autore' +
      '<input type="text" id="v30cPackAuthor" maxlength="80" ' +
      'value="' + v30cEsc(store.market.author || "") + '"></label>' +
      '<label class="v30c-field">Provenienza*' +
      '<input type="text" id="v30cPackProv" maxlength="120" ' +
      'value="' + v30cEsc(store.market.provenance ||
        "Creazione mia") + '"></label>' +
      '<label class="v30c-field">Licenza*' +
      '<input type="text" id="v30cPackLic" maxlength="120" ' +
      'value="' + v30cEsc(store.market.license ||
        "Uso personale") + '"></label>' +
      '<label class="v30c-field">Tag (separati da virgola)' +
      '<input type="text" id="v30cPackTags" maxlength="160" ' +
      'placeholder="palude, livelli bassi"></label>' +
      '<label class="v30c-field">Versione' +
      '<input type="text" id="v30cPackVersion" maxlength="20" ' +
      'value="1"></label></div>' +
      '<label class="v30c-field">Descrizione' +
      '<textarea id="v30cPackDesc" maxlength="600" rows="2" ' +
      'placeholder="Cosa contiene, per chi è pensato…"></textarea>' +
      "</label>" +
      '<label class="v30c-row"><input type="checkbox" ' +
      'id="v30cPackOnlyMarked" checked> Solo voci marcate ' +
      "homebrew (consigliato: la provenienza resta pulita)</label>" +
      '<div class="v30c-actions">' +
      '<button type="button" class="btn primary" ' +
      'data-v30c-mkt="create">Crea pacchetto dalla raccolta</button>' +
      "</div>" +
      "<h4>Importa un pacchetto</h4>" +
      '<div class="v30c-actions">' +
      '<button type="button" class="btn" data-v30c-mkt="import-file">' +
      "Importa da file…</button>" +
      '<input type="file" id="v30cPackFile" ' +
      'accept=".json,application/json" hidden ' +
      'aria-label="Scegli un pacchetto homebrew JSON"></div>' +
      '<label class="v30c-field">…oppure incolla un link homebrew' +
      '<textarea id="v30cPackLink" rows="2" ' +
      'placeholder="Incolla qui il link #homebrew=…"></textarea>' +
      "</label>" +
      '<div class="v30c-actions">' +
      '<button type="button" class="btn" data-v30c-mkt="import-link">' +
      "Leggi link e mostra anteprima</button></div>" +
      '<div class="v30c-item" id="v30cPackPreview" hidden></div>' +
      "<h4>Il tuo scaffale</h4>" +
      '<p class="v30c-hint">Pacchetti salvati su questo ' +
      "dispositivo (memoria separata dalla campagna).</p>" +
      '<div id="v30cShelf"></div>';
    var srd = v30cEl("#srdCard", tab);
    if(srd) tab.insertBefore(card, srd);
    else tab.appendChild(card);
    card.addEventListener("click", function(e){
      var btn = e.target.closest &&
        e.target.closest("[data-v30c-mkt]");
      if(!btn) return;
      var act = btn.getAttribute("data-v30c-mkt");
      var store2 = v30cLoadStore();
      var pack = store2.market.packs.filter(function(p){
        return p.id === btn.getAttribute("data-id");
      })[0];
      function val(id){
        var el = v30cEl(id, card);
        return el ? el.value : "";
      }
      if(act === "create"){
        var made = v30cPackFromState(G.state, {
          title:val("#v30cPackTitle"),
          author:val("#v30cPackAuthor"),
          provenance:val("#v30cPackProv"),
          license:val("#v30cPackLic"),
          description:val("#v30cPackDesc"),
          tags:val("#v30cPackTags"),
          version:val("#v30cPackVersion"),
          onlyMarked:!!(v30cEl("#v30cPackOnlyMarked", card) || {})
            .checked
        });
        if(made.error){ v30cToast(made.error, true); return; }
        store2.market.author = made.pack.author;
        store2.market.provenance = made.pack.provenance;
        store2.market.license = made.pack.license;
        store2.market.packs.unshift(made.pack);
        store2.market.packs =
          store2.market.packs.slice(0, V30C_CAPS.packs);
        v30cSaveStore();
        v30cMarketRender();
        v30cToast("Pacchetto «" + made.pack.title + "» creato: " +
          v30cPackCounts(made.pack).totale +
          " voci sullo scaffale.");
      }else if(act === "import-file"){
        var f = v30cEl("#v30cPackFile", card);
        if(f) f.click();
      }else if(act === "import-link"){
        var res = v30cPackFromLink(val("#v30cPackLink"));
        if(res.error){ v30cToast(res.error, true); return; }
        v30cPendingPack = res.pack;
        v30cMarketRender();
        v30cToast("Anteprima pronta: controlla provenienza e " +
          "licenza prima di installare.");
      }else if(act === "install-pending" && v30cPendingPack){
        v30cMarketInstall(v30cPendingPack);
      }else if(act === "shelve-pending" && v30cPendingPack){
        store2.market.packs.unshift(v30cPendingPack);
        store2.market.packs =
          store2.market.packs.slice(0, V30C_CAPS.packs);
        v30cSaveStore();
        v30cPendingPack = null;
        v30cMarketRender();
        v30cToast("Pacchetto messo sullo scaffale.");
      }else if(act === "cancel-pending"){
        v30cPendingPack = null;
        v30cMarketRender();
        v30cClearHomebrewHash();
      }else if(act === "install" && pack){
        v30cMarketInstall(pack);
      }else if(act === "download" && pack){
        v30cDownload(v30cSlug(pack.title) + ".homebrew.json",
          JSON.stringify(v30cPackFileData(pack), null, 2));
      }else if(act === "link" && pack){
        var made2 = v30cPackLink(pack,
          typeof location !== "undefined" ? location.href : "");
        if(made2.error){ v30cToast(made2.error, true); return; }
        v30cCopy(made2.link,
          "Link pacchetto copiato (" + made2.chars +
          " caratteri): chi lo apre vede l'anteprima in Archivio.");
      }else if(act === "delete" && pack){
        v30cConfirm("Togli dallo scaffale",
          "«" + pack.title + "» viene tolto dallo scaffale di " +
          "questo dispositivo. Le voci già installate nel tavolo " +
          "restano.", "Togli").then(function(ok){
            if(!ok) return;
            var st3 = v30cLoadStore();
            st3.market.packs = st3.market.packs.filter(function(p){
              return p.id !== pack.id;
            });
            v30cSaveStore();
            v30cMarketRender();
          });
      }
    });
    card.addEventListener("change", function(e){
      if(e.target.id !== "v30cPackFile" ||
         !e.target.files || !e.target.files[0]) return;
      var file = e.target.files[0];
      if(file.size > V30C_CAPS.packBytes){
        v30cToast("File troppo grande (oltre ~1,5 MB).", true);
        e.target.value = "";
        return;
      }
      var reader = new FileReader();
      reader.onload = function(){
        var res = v30cParsePackText(String(reader.result || ""));
        if(res.error){ v30cToast(res.error, true); return; }
        v30cPendingPack = res.pack;
        v30cMarketRender();
        v30cToast("Anteprima pronta: controlla provenienza e " +
          "licenza prima di installare.");
      };
      reader.readAsText(file);
      e.target.value = "";
    });
    v30cMarketRender();
  }
  function v30cClearHomebrewHash(){
    try{
      if(typeof location !== "undefined" &&
         /#(?:homebrew|mercato)=/.test(location.hash) &&
         typeof history !== "undefined" && history.replaceState)
        history.replaceState(null, "",
          location.pathname + location.search);
      v30cHashSeen = "";
    }catch(e){}
  }
  function v30cCheckHomebrewHash(){
    if(v30cIsPlayer() || typeof location === "undefined") return;
    var hash = String(location.hash || "");
    if(!/#(?:homebrew|mercato)=/.test(hash) ||
       hash === v30cHashSeen) return;
    v30cHashSeen = hash;
    var res = v30cPackFromLink(hash);
    if(res.error){ v30cToast(res.error, true); return; }
    v30cPendingPack = res.pack;
    v30cEnsureMarketCard();
    v30cMarketRender();
    v30cToast("Pacchetto homebrew dal link: anteprima in " +
      "Archivio → Mercato homebrew. Controlla provenienza e " +
      "licenza prima di installare.");
  }

  /* ----- 16 UI: campagne pronte ----- */
  function v30cEnsureCampaignsCard(){
    if(v30cIsPlayer()) return;
    var tab = v30cEl("#tab-archivio");
    if(!tab || v30cEl("#v30cCampaignsCard")) return;
    var card = document.createElement("div");
    card.className = "arch-card v30c-card";
    card.id = "v30cCampaignsCard";
    card.innerHTML = "<h3>Campagne pronte " +
      '<span class="v30c-badge">originali Braciere</span></h3>' +
      '<p class="v30c-hint">Due mini-campagne complete e ' +
      "originali: atti, scene con indizi, NPC, creature, " +
      "documenti, fazioni e bottino. <b>Aggiungi al tavolo</b> le " +
      "innesta nella campagna attuale senza toccare personaggi, " +
      "mappa e cronologia (la preparazione va nelle note di " +
      "sessione). <b>Nuova campagna</b> sostituisce il mondo " +
      "conservando i personaggi del gruppo. Puoi anche scaricarle " +
      "come file .braciere.</p>" +
      V30C_CAMPAIGNS.map(function(c){
        return '<article class="v30c-item"><b>' +
          v30cEsc(c.title) + "</b> — " + v30cEsc(c.subtitle) +
          '<br><span class="v30c-badge">' + v30cEsc(c.levels) +
          '</span><span class="v30c-badge">' + v30cEsc(c.sessions) +
          '</span><span class="v30c-badge">' + v30cEsc(c.players) +
          "</span><p>" + v30cEsc(c.synopsis) + "</p>" +
          "<details><summary>Struttura: " + c.acts.length +
          " atti, " + c.npcs.length + " NPC, " +
          c.monsters.length + " creature</summary>" +
          c.acts.map(function(act){
            return "<h4>" + v30cEsc(act.title) + "</h4>" +
              '<p class="v30c-hint">' + v30cEsc(act.goal) +
              "</p><ul>" + act.scenes.map(function(sc){
                return "<li><b>" + v30cEsc(sc.title) +
                  "</b> — " + v30cEsc(sc.dm) + "</li>";
              }).join("") + "</ul>";
          }).join("") + "</details>" +
          '<div class="v30c-actions">' +
          '<button type="button" class="btn primary" ' +
          'data-v30c-camp="add" data-id="' + c.id +
          '">Aggiungi al tavolo</button>' +
          '<button type="button" class="btn" ' +
          'data-v30c-camp="new" data-id="' + c.id +
          '">Nuova campagna con questi contenuti</button>' +
          '<button type="button" class="btn" ' +
          'data-v30c-camp="download" data-id="' + c.id +
          '">Scarica .braciere</button></div></article>';
      }).join("");
    var srd = v30cEl("#srdCard", tab);
    if(srd) tab.insertBefore(card, srd);
    else tab.appendChild(card);
    card.addEventListener("click", function(e){
      var btn = e.target.closest &&
        e.target.closest("[data-v30c-camp]");
      if(!btn) return;
      var campaign = V30C_CAMPAIGNS.filter(function(c){
        return c.id === btn.getAttribute("data-id");
      })[0];
      if(!campaign) return;
      var act = btn.getAttribute("data-v30c-camp");
      if(act === "add"){
        if(!G.state){
          v30cToast("Tavolo non disponibile.", true);
          return;
        }
        v30cConfirm("Aggiungi «" + campaign.title + "»",
          "NPC, creature, documenti, fazioni, bottino e una voce " +
          "di diario vengono aggiunti alla campagna attuale; la " +
          "preparazione completa va nelle note di sessione. " +
          "Personaggi, mappa e cronologia non vengono toccati. " +
          "I duplicati per nome vengono saltati.", "Aggiungi")
          .then(function(ok){
            if(!ok) return;
            var report = v30cApplyCampaignAdditive(G.state,
              campaign);
            v30cPersistTable();
            v30cToast("«" + campaign.title + "» aggiunta: " +
              report.npcs + " NPC, " + report.monsters +
              " creature, " + report.handouts + " documenti, " +
              report.factions + " fazioni" +
              (report.skipped ? " (" + report.skipped +
                " duplicati/limiti saltati)" : "") +
              ". Preparazione nelle note di sessione.");
          });
      }else if(act === "new"){
        v30cConfirm("Nuova campagna: «" + campaign.title + "»",
          "Il mondo attuale (mappa, mostri, NPC, diario, " +
          "cronologia) viene sostituito dai contenuti della " +
          "campagna pronta. I personaggi del gruppo vengono " +
          "conservati. Se la campagna attuale ti serve, salvala " +
          "prima come file .braciere da Archivio.", "Crea campagna")
          .then(function(ok){
            if(!ok) return;
            var base = typeof G.defaultState === "function"
              ? G.defaultState() : null;
            var keep = G.state && G.state.characters
              ? G.state.characters : null;
            var prefs = {};
            if(G.state){
              ["diceSet","diceCustom","spellFavs","autosaveOn",
               "diceSound","diceShake"].forEach(function(k){
                if(G.state[k] !== undefined)
                  prefs[k] = v30cClone(G.state[k]);
              });
            }
            var fresh = v30cBuildCampaignState(campaign, base,
              keep);
            Object.keys(prefs).forEach(function(k){
              fresh[k] = prefs[k];
            });
            if(typeof G.loadCampaignParsed === "function"){
              G.loadCampaignParsed(
                { kind:"campagna", name:campaign.title,
                  state:fresh }, null);
              /* nessuna copia su file: l'etichetta deve dirlo */
              if(typeof G.noteCampaignSaved === "function")
                G.noteCampaignSaved(false);
            }else{
              G.state = fresh;
              v30cPersistTable();
            }
            v30cToast("Campagna «" + campaign.title +
              "» pronta: preparazione nelle note di sessione, " +
              "gancio nel diario.");
          });
      }else if(act === "download"){
        var base2 = typeof G.defaultState === "function"
          ? G.defaultState() : null;
        var state2 = v30cBuildCampaignState(campaign, base2,
          null);
        v30cDownload(v30cSlug(campaign.title) + ".braciere",
          JSON.stringify({ app:"braciere", formatVersion:1,
            name:campaign.title,
            savedAt:new Date().toISOString(), state:state2 },
            null, 2));
      }
    });
  }

  /* ----- 17+18 UI: assistente DM e statistiche (Diario) ----- */
  function v30cAssistantRenderFavs(){
    var box = v30cEl("#v30cFavList");
    if(!box) return;
    var favs = v30cLoadStore().assistant.favorites;
    box.innerHTML = favs.length ? favs.map(function(f, i){
      return '<div class="v30c-row"><button type="button" ' +
        'class="btn small grow" data-v30c-asst="fav-load" ' +
        'data-i="' + i + '">' + v30cEsc(f.title) + "</button>" +
        '<button type="button" class="btn small danger" ' +
        'data-v30c-asst="fav-del" data-i="' + i +
        '">Togli</button></div>';
    }).join("")
      : '<p class="v30c-hint">Nessun preferito salvato.</p>';
  }
  function v30cEnsureAssistantCard(){
    if(v30cIsPlayer()) return;
    var tab = v30cEl("#tab-diario");
    if(!tab || v30cEl("#v30cAssistantCard")) return;
    var card = document.createElement("div");
    card.className = "section-card v30c-card";
    card.id = "v30cAssistantCard";
    card.setAttribute("aria-label", "Assistente del DM");
    var partyLevel = 3, partyCount = 4;
    try{
      if(G.state && G.state.encounter){
        partyLevel = G.state.encounter.partyLevel || 3;
        partyCount = G.state.encounter.partyCount || 4;
      }
    }catch(e){}
    card.innerHTML =
      '<h3 class="section-title" style="margin-top:0">' +
      "Assistente del DM <span class=\"v30c-badge\">locale · " +
      "offline</span></h3>" +
      '<p class="v30c-hint">Incontri, nomi e colpi di scena ' +
      "generati sul dispositivo da tabelle originali Braciere: " +
      "nessuna rete, nessun contenuto copiato. Solo per il DM: " +
      "mai nella vista giocatori.</p>" +
      "<h4>Incontro rapido</h4>" +
      '<div class="v30c-grid">' +
      '<label class="v30c-field">Ambiente<select id="v30cEncEnv">' +
      Object.keys(V30C_ENCOUNTERS).map(function(k){
        return '<option value="' + k + '">' +
          V30C_ENCOUNTERS[k].label + "</option>";
      }).join("") + "</select></label>" +
      '<label class="v30c-field">Livello gruppo' +
      '<input type="number" id="v30cEncLevel" min="1" max="20" ' +
      'value="' + partyLevel + '"></label>' +
      '<label class="v30c-field">Giocatori' +
      '<input type="number" id="v30cEncParty" min="1" max="12" ' +
      'value="' + partyCount + '"></label>' +
      '<label class="v30c-field">Difficoltà' +
      '<select id="v30cEncDiff">' +
      '<option value="facile">Facile</option>' +
      '<option value="medio" selected>Medio</option>' +
      '<option value="difficile">Difficile</option>' +
      '<option value="mortale">Mortale</option></select></label>' +
      "</div>" +
      '<div class="v30c-actions">' +
      '<button type="button" class="btn primary" ' +
      'data-v30c-asst="encounter">Genera incontro</button></div>' +
      "<h4>Nomi</h4>" +
      '<div class="v30c-grid">' +
      '<label class="v30c-field">Stile<select id="v30cNameStyle">' +
      Object.keys(V30C_NAME_STYLES).map(function(k){
        return '<option value="' + k + '">' +
          V30C_NAME_STYLES[k].label + "</option>";
      }).join("") + "</select></label></div>" +
      '<div class="v30c-actions">' +
      '<button type="button" class="btn primary" ' +
      'data-v30c-asst="names">Genera 8 nomi</button></div>' +
      "<h4>Colpo di scena</h4>" +
      '<label class="v30c-field">Contesto (facoltativo)' +
      '<input type="text" id="v30cTwistContext" maxlength="120" ' +
      'placeholder="Es. il tradimento del sindaco"></label>' +
      '<div class="v30c-actions">' +
      '<button type="button" class="btn primary" ' +
      'data-v30c-asst="twist">Genera colpo di scena</button></div>' +
      '<div class="v30c-out" id="v30cAssistantOut" ' +
      'aria-live="polite">Genera qualcosa: qui compare il testo ' +
      "pronto da copiare, salvare o aggiungere al diario.</div>" +
      '<div class="v30c-actions">' +
      '<button type="button" class="btn" data-v30c-asst="copy">' +
      "Copia</button>" +
      '<button type="button" class="btn" data-v30c-asst="diary">' +
      "Aggiungi al diario</button>" +
      '<button type="button" class="btn" data-v30c-asst="notes">' +
      "Aggiungi alle note di sessione</button>" +
      '<button type="button" class="btn" data-v30c-asst="fav">' +
      "Salva preferito</button></div>" +
      "<h4>Preferiti</h4><div id=\"v30cFavList\"></div>";
    tab.appendChild(card);
    card.addEventListener("click", function(e){
      var btn = e.target.closest &&
        e.target.closest("[data-v30c-asst]");
      if(!btn) return;
      var act = btn.getAttribute("data-v30c-asst");
      function val(id){
        var el = v30cEl(id, card);
        return el ? el.value : "";
      }
      function show(result){
        v30cAssistantOut = result;
        var out = v30cEl("#v30cAssistantOut", card);
        if(out) out.textContent = result.text;
      }
      if(act === "encounter"){
        show(v30cGenEncounter({ env:val("#v30cEncEnv"),
          level:val("#v30cEncLevel"), party:val("#v30cEncParty"),
          difficulty:val("#v30cEncDiff") }));
      }else if(act === "names"){
        show(v30cGenNames({ style:val("#v30cNameStyle"),
          count:8 }));
      }else if(act === "twist"){
        show(v30cGenTwist({ context:val("#v30cTwistContext") }));
      }else if(act === "copy"){
        if(v30cAssistantOut) v30cCopy(v30cAssistantOut.text);
        else v30cToast("Genera prima qualcosa.", true);
      }else if(act === "diary" || act === "notes"){
        if(!v30cAssistantOut || !G.state){
          v30cToast("Genera prima qualcosa.", true);
          return;
        }
        if(act === "diary"){
          if(!Array.isArray(G.state.diary)) G.state.diary = [];
          if(G.state.diary.length >= V30C_CAPS.diary){
            v30cToast("Diario pieno (500 voci).", true);
            return;
          }
          G.state.diary.unshift({ id:v30cUid(), at:Date.now(),
            session:v30cAssistantOut.title,
            text:v30cAssistantOut.text.slice(0, 4000),
            tags:"assistente DM", people:"", places:"",
            createdAt:Date.now(), updatedAt:Date.now() });
          v30cToast("Aggiunto al diario del DM.");
        }else{
          G.state.sessionNotes =
            (String(G.state.sessionNotes || "") + "\n\n" +
             v30cAssistantOut.text).slice(-6000);
          v30cToast("Aggiunto alle note di sessione.");
        }
        v30cPersistTable();
      }else if(act === "fav"){
        if(!v30cAssistantOut){
          v30cToast("Genera prima qualcosa.", true);
          return;
        }
        var store = v30cLoadStore();
        store.assistant.favorites.unshift({
          title:v30cAssistantOut.title,
          text:v30cAssistantOut.text, at:Date.now() });
        store.assistant.favorites =
          store.assistant.favorites.slice(0, V30C_CAPS.favorites);
        v30cSaveStore();
        v30cAssistantRenderFavs();
        v30cToast("Preferito salvato su questo dispositivo.");
      }else if(act === "fav-load" || act === "fav-del"){
        var store2 = v30cLoadStore();
        var idx = v30cInt(btn.getAttribute("data-i"), -1);
        var fav = store2.assistant.favorites[idx];
        if(!fav) return;
        if(act === "fav-load")
          show({ title:fav.title, text:fav.text, data:{} });
        else{
          store2.assistant.favorites.splice(idx, 1);
          v30cSaveStore();
          v30cAssistantRenderFavs();
        }
      }
    });
    v30cAssistantRenderFavs();
  }

  function v30cStatsArchiveFor(campaignName){
    var store = v30cLoadStore();
    var key = v30cSlug(campaignName || "campagna");
    if(!v30cIsObj(store.statsArchive[key]))
      store.statsArchive[key] = { seen:{}, rolls:0, d20:0, crit:0,
        fumble:0, damageRolls:0, damageTotal:0, maxDamage:0,
        since:Date.now() };
    return { key:key, archive:store.statsArchive[key] };
  }
  function v30cStatsRender(force){
    var card = v30cEl("#v30cStatsCard");
    if(!card || !G.state) return;
    var history = v30cArr(G.state.history);
    var sig = history.length + "|" +
      (history[0] ? (history[0].id || history[0].time) : "") + "|" +
      (G.state.campaignName || "");
    if(!force && sig === v30cStatsSig) return;
    if(!force && card.contains(document.activeElement)) return;
    v30cStatsSig = sig;
    var stats = v30cComputeStats(history);
    var arch = v30cStatsArchiveFor(G.state.campaignName);
    var box = v30cEl("#v30cStatsBody", card);
    if(!box) return;
    if(!stats.rolls){
      box.innerHTML = '<p class="v30c-hint">Nessun tiro in ' +
        "cronologia per ora: appena i dadi rotolano, qui " +
        "compaiono critici, danni e tiri memorabili.</p>";
      return;
    }
    var who = Object.keys(stats.byWho)
      .filter(function(k){ return k !== "Senza nome"; })
      .sort(function(a, b){
        return stats.byWho[b].damageTotal -
          stats.byWho[a].damageTotal;
      });
    box.innerHTML =
      '<div class="v30c-stats">' +
      '<div class="v30c-stat"><b>' + stats.rolls +
      "</b>Tiri in cronologia</div>" +
      '<div class="v30c-stat"><b>' + stats.crit +
      "</b>Critici (20 naturale)</div>" +
      '<div class="v30c-stat"><b>' + stats.fumble +
      "</b>Fallimenti (1 naturale)</div>" +
      '<div class="v30c-stat"><b>' +
      (stats.d20Avg == null ? "—" : stats.d20Avg) +
      "</b>Media d20 naturale</div>" +
      '<div class="v30c-stat"><b>' + stats.damageTotal +
      "</b>Danni totali</div>" +
      '<div class="v30c-stat"><b>' +
      (stats.maxDamage ? stats.maxDamage.total : "—") +
      "</b>Colpo più duro</div></div>" +
      (stats.d20 ? '<p class="v30c-hint">Critici: ' +
        stats.critPct + "% dei " + stats.d20 +
        " tiri d20 registrati.</p>" : "") +
      (who.length ? "<h4>Per personaggio</h4>" + who.map(
        function(k){
          var w = stats.byWho[k];
          return '<div class="v30c-row"><b class="grow">' +
            v30cEsc(k) + "</b><span>" + w.rolls + " tiri · " +
            w.crit + " critici · " + w.fumble +
            " fallimenti · " + w.damageTotal +
            " danni</span></div>";
        }).join("") : "") +
      (stats.memorable.length
        ? "<h4>Tiri memorabili</h4>" + stats.memorable.map(
            function(m){
              return '<div class="v30c-row"><span class="grow">' +
                v30cEsc(v30cRollLine(m.roll).replace(/^• /, "")) +
                '</span><span class="v30c-badge">' +
                v30cEsc(m.why) + "</span></div>";
            }).join("")
        : "") +
      '<p class="v30c-hint">Archivio locale di questa campagna ' +
      "(memoria separata, oltre gli ultimi 60 tiri): " +
      arch.archive.rolls + " tiri visti dal " +
      new Date(arch.archive.since).toLocaleDateString("it-IT") +
      ", " + arch.archive.crit + " critici, " +
      arch.archive.damageTotal + " danni totali, colpo più " +
      "duro " + arch.archive.maxDamage + ".</p>";
  }
  function v30cEnsureStatsCard(){
    if(v30cIsPlayer()) return;
    var tab = v30cEl("#tab-diario");
    if(!tab || v30cEl("#v30cStatsCard")) return;
    var card = document.createElement("div");
    card.className = "section-card v30c-card";
    card.id = "v30cStatsCard";
    card.setAttribute("aria-label", "Statistiche e recap");
    card.innerHTML =
      '<h3 class="section-title" style="margin-top:0">' +
      "Statistiche e recap <span class=\"v30c-badge\">dalla " +
      "cronologia</span></h3>" +
      '<p class="v30c-hint">Critici, danni e tiri memorabili ' +
      "letti dalla cronologia dei tiri (ultimi 60). I danni sono " +
      "i tiri etichettati «danni»; l'attribuzione usa il nome " +
      "nell'etichetta del tiro. Un archivio locale separato " +
      "accumula i totali oltre il tetto dei 60.</p>" +
      '<div id="v30cStatsBody"></div>' +
      '<div class="v30c-actions">' +
      '<button type="button" class="btn primary" ' +
      'data-v30c-stats="copy">Copia recap statistiche</button>' +
      '<button type="button" class="btn" data-v30c-stats="md">' +
      "Scarica recap .md</button>" +
      '<button type="button" class="btn" data-v30c-stats="diary">' +
      "Aggiungi recap al diario</button>" +
      '<button type="button" class="btn danger" ' +
      'data-v30c-stats="reset">Azzera archivio locale</button>' +
      "</div>";
    tab.appendChild(card);
    card.addEventListener("click", function(e){
      var btn = e.target.closest &&
        e.target.closest("[data-v30c-stats]");
      if(!btn || !G.state) return;
      var act = btn.getAttribute("data-v30c-stats");
      var stats = v30cComputeStats(G.state.history);
      var arch = v30cStatsArchiveFor(G.state.campaignName);
      var text = v30cStatsRecapText(G.state.campaignName, stats,
        arch.archive);
      if(act === "copy"){
        v30cCopy(text, "Recap statistiche copiato.");
      }else if(act === "md"){
        v30cDownload("recap-statistiche-" +
          v30cSlug(G.state.campaignName) + ".md", text,
          "text/markdown");
      }else if(act === "diary"){
        if(!Array.isArray(G.state.diary)) G.state.diary = [];
        if(G.state.diary.length >= V30C_CAPS.diary){
          v30cToast("Diario pieno (500 voci).", true);
          return;
        }
        G.state.diary.unshift({ id:v30cUid(), at:Date.now(),
          session:"Recap statistiche", text:text.slice(0, 4000),
          tags:"statistiche, recap", people:"", places:"",
          createdAt:Date.now(), updatedAt:Date.now() });
        v30cPersistTable();
        v30cToast("Recap aggiunto al diario del DM.");
      }else if(act === "reset"){
        v30cConfirm("Azzera archivio statistiche",
          "I totali accumulati oltre la cronologia per questa " +
          "campagna vengono azzerati su questo dispositivo. La " +
          "cronologia dei tiri non viene toccata.", "Azzera")
          .then(function(ok){
            if(!ok) return;
            var store = v30cLoadStore();
            delete store.statsArchive[arch.key];
            v30cSaveStore();
            v30cStatsSig = "";
            v30cStatsRender(true);
            v30cToast("Archivio statistiche azzerato.");
          });
      }
    });
    v30cStatsRender(true);
  }
  function v30cStatsTick(){
    if(v30cIsPlayer() || !G.state) return;
    var arch = v30cStatsArchiveFor(G.state.campaignName);
    var added = v30cStatsArchiveScan(arch.archive,
      G.state.history);
    if(added) v30cSaveStore();
    v30cStatsRender(false);
  }

  /* ----- avvio idempotente ----- */
  function v30cTick(){
    try{ v30cInjectCss(); }catch(e){}
    try{ v30cEnsurePhonePanel(); }catch(e){}
    if(!v30cIsPlayer()){
      try{ v30cEnsureCampaignsCard(); }catch(e){}
      try{ v30cEnsureMarketCard(); }catch(e){}
      try{ v30cEnsureAssistantCard(); }catch(e){}
      try{ v30cEnsureStatsCard(); }catch(e){}
      try{ v30cCheckHomebrewHash(); }catch(e){}
      try{ v30cStatsTick(); }catch(e){}
    }
  }
  if(typeof document !== "undefined"){
    if(document.readyState === "loading")
      document.addEventListener("DOMContentLoaded", v30cTick);
    else v30cTick();
    /* le superfici giocatori e le sezioni nascono/riappaiono:
       controllo leggero e idempotente, come gli altri moduli */
    setInterval(v30cTick, 1000);
    if(typeof window !== "undefined" && window.addEventListener)
      window.addEventListener("hashchange", function(){
        v30cHashSeen = "";
        v30cTick();
      });
  }

  var v30cApi = {
    V30C_KEY:V30C_KEY,
    V30C_CAMPAIGNS:V30C_CAMPAIGNS,
    V30C_ENCOUNTERS:V30C_ENCOUNTERS,
    V30C_NAME_STYLES:V30C_NAME_STYLES,
    loadStore:v30cLoadStore,
    saveStore:v30cSaveStore,
    phoneKey:v30cPhoneKey,
    sanitizePhoneSheet:v30cSanitizePhoneSheet,
    phoneFromSnapshot:v30cPhoneFromSnapshot,
    phoneStandalone:v30cPhoneStandalone,
    rollLocal:v30cRollLocal,
    sanitizePack:v30cSanitizePack,
    packFileData:v30cPackFileData,
    parsePackText:v30cParsePackText,
    packLink:v30cPackLink,
    packFromLink:v30cPackFromLink,
    packFromState:v30cPackFromState,
    packCounts:v30cPackCounts,
    cleanItem:v30cCleanItem,
    installPack:v30cInstallPack,
    campaignPrepText:v30cCampaignPrepText,
    applyCampaignAdditive:v30cApplyCampaignAdditive,
    buildCampaignState:v30cBuildCampaignState,
    genEncounter:v30cGenEncounter,
    genNames:v30cGenNames,
    genTwist:v30cGenTwist,
    computeStats:v30cComputeStats,
    statsArchiveScan:v30cStatsArchiveScan,
    statsRecapText:v30cStatsRecapText,
    tick:v30cTick
  };
  G.__braciereV30C = v30cApi;
  if(typeof module !== "undefined" && module.exports)
    module.exports = v30cApi;
})();

