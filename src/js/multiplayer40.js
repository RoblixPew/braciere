
(function(){
"use strict";
var G = (typeof window !== "undefined") ? window : {};

/* ---------- logica pura (testabile in Node) ---------- */
/* Gruppi nav: Sessione = al tavolo adesso; Preparazione = prima/dopo
   per preparare e consultare; Gestione = file e sistema.
   diario in Preparazione (recap/prep), guida in Preparazione (consulto),
   cerca in Gestione (utilità trasversale, in coda). */
var NAV_GROUPS = [
  { id:"sessione",     label:"Sessione",
    views:["mappa","sessione","iniziativa","dadi"] },
  { id:"preparazione", label:"Preparazione",
    views:["schede","mostri","incantesimi","guida","diario"] },
  { id:"gestione",     label:"Gestione",
    views:["archivio","campagne","impostazioni","cerca"] }
];
function navGroupOf(view){
  for(var i=0;i<NAV_GROUPS.length;i++)
    if(NAV_GROUPS[i].views.indexOf(view) >= 0) return NAV_GROUPS[i].id;
  return "";
}
/* Traduzione seq snapshot con epoca.
   Problema: dmSession.seq riparte da ~1 se il DM ricarica la pagina o
   riavvia; joinState.lastSeq del giocatore resta alto e
   joinApplySnapshot scarta ogni snapshot nuovo (seq < lastSeq) finché
   il DM non "raggiunge" il vecchio valore: mappa congelata con pill
   «Collegato». Qui il seq grezzo viene tradotto in un seq effettivo
   monotono: al cambio di epoca la base salta all'ultimo effettivo.
   Senza epoca (DM vecchio) vale pendingReset: primo snapshot dopo una
   riconnessione con seq regresso = nuova epoca implicita.
   Duplicati/regressioni nella stessa epoca: scartati (<=, non <). */
function translateSeq(st, epoch, rawSeq){
  if(typeof rawSeq !== "number" || !isFinite(rawSeq))
    return { accept:true, seq:rawSeq };
  var raw = Math.floor(rawSeq);
  if(epoch && st.epoch && epoch !== st.epoch) st.seqBase = st.lastEff;
  else if(!epoch && st.pendingReset && st.lastEff > 0 &&
          st.seqBase + raw <= st.lastEff) st.seqBase = st.lastEff;
  if(epoch) st.epoch = epoch;
  var eff = st.seqBase + raw;
  if(st.lastEff > 0 && eff <= st.lastEff)
    return { accept:false, seq:eff };
  st.lastEff = eff;
  st.pendingReset = false;
  return { accept:true, seq:eff };
}
/* Ripristino assegnazione dopo drop: solo entro la grazia, solo se il
   personaggio esiste ancora e nessun altro collegato lo sta usando
   (ultimo scrittore = DM: se il DM lo ha riassegnato, vince lui). */
var GRACE_MS = 10 * 60 * 1000;
function graceDecision(saved, now, charExists, charTaken){
  if(!saved || !saved.charId) return "none";
  if(now - (saved.at || 0) > GRACE_MS) return "expired";
  if(!charExists) return "gone";
  if(charTaken) return "taken";
  return "restore";
}
var api = { NAV_GROUPS:NAV_GROUPS, navGroupOf:navGroupOf,
            translateSeq:translateSeq, graceDecision:graceDecision,
            GRACE_MS:GRACE_MS };
G.__braciere40Multiplayer = api;
if(typeof module !== "undefined" && module.exports) module.exports = api;
if(typeof document === "undefined") return;
if(G.__braciere40mpInit) return;
G.__braciere40mpInit = true;

function $(s, r){ return (r || document).querySelector(s); }
function $$(s, r){
  return Array.prototype.slice.call((r || document).querySelectorAll(s));
}
function newEpoch(){
  return "e" + Date.now().toString(36) +
    Math.random().toString(36).slice(2, 10);
}
var S = { epoch:"", dmEpoch:newEpoch(), seqBase:0, lastEff:0,
          pendingReset:false, grace:{}, brokerRetryAt:0 };
api.state = S;

var isPlayer = !!G.__BRACIERE_PLAYER_MODE__ ||
  document.documentElement.classList.contains("b32-join") ||
  document.documentElement.classList.contains("player-mode-boot");
var isPanel = !!G.__BRACIERE_PANEL_MODE__;

/* ---------- DM: epoca su ogni messaggio in uscita ----------
   Client vecchi ignorano il campo extra; lo snapshot sanificato NON
   viene toccato (l'epoca viaggia nel messaggio, non in snap: il
   sanitize 3.2 ricostruisce snap per elenco e la scarterebbe). */
function wrap(name, factory){
  var orig = G[name];
  if(typeof orig !== "function" || orig.__b40) return false;
  var wrapped = factory(orig);
  wrapped.__b40 = true;
  wrapped.__b40Orig = orig;
  G[name] = wrapped;
  return true;
}
if(!isPlayer){
  wrap("sessionSend", function(orig){
    return function(player, msg){
      if(msg && typeof msg === "object" && !msg.epoch)
        msg.epoch = S.dmEpoch;
      return orig(player, msg);
    };
  });
  /* nuova sessione = nuova epoca + grazia azzerata (il codice nuovo
     non deve ereditare assegnazioni della sessione precedente).
     I retry interni (ICE/broker, starting=true) non rigenerano. */
  wrap("startDmSession", function(orig){
    return function(){
      var dm = G.dmSession;
      if(dm && !dm.active && !dm.starting){
        S.dmEpoch = newEpoch();
        S.grace = {};
      }
      return orig.apply(this, arguments);
    };
  });
  wrap("stopDmSession", function(orig){
    return function(){
      var r = orig.apply(this, arguments);
      S.grace = {};
      return r;
    };
  });
  /* drop (heartbeat 45s, canale chiuso, errore): ricorda assegnazione
     e blocco per clientId. Espulsi (blocked) esclusi: kickPlayer mette
     blocked prima di sessionDropPlayer. stop/regen non passano di qui. */
  wrap("sessionDropPlayer", function(orig){
    return function(connId, silent){
      var dm = G.dmSession;
      var p = dm && dm.players ? dm.players[connId] : null;
      if(p && p.hello && p.clientId && !(dm.blocked && dm.blocked[p.clientId]))
        S.grace[p.clientId] = { charId:p.charId || "",
          locked:!!p.locked, at:Date.now(),
          pending:(p.charPickPending && !p.charId)
            ? { charId:p.charPickPending.charId,
                at:p.charPickPending.at || 0 } : null };
      return orig(connId, silent);
    };
  });
  /* inbound: messaggi stantii di un'epoca precedente + conflitto drag.
     Questo wrap è il più esterno (layer in coda): gira prima di
     permessi 3.0.1 / slice A / core, che restano l'autorità. */
  wrap("sessionHandlePlayerData", function(orig){
    return function(player, data){
      try{
        if(player && player.hello && data &&
           (data.t === "move" || data.t === "rt-move" || data.t === "roll")){
          var now = Date.now();
          var ack = function(t, text){
            if(now - (player.__b40AckAt || 0) < 2000) return;
            player.__b40AckAt = now;
            if(typeof G.sessionSend === "function")
              G.sessionSend(player, { v:G.SESSION_PROTO || 1, t:t,
                ok:false, msg:text });
          };
          if(data.epoch && data.epoch !== S.dmEpoch){
            /* accodato prima di una disconnessione/riavvio DM:
               non deve spostare pedine né tirare dadi adesso */
            if(data.t === "roll")
              ack("roll-ack", "Tiro di una connessione precedente: riprova.");
            else if(data.final)
              ack("move-ack", "Movimento di una connessione precedente: pedina ferma, riprova.");
            return;
          }
          if(data.t !== "roll" && player.charId &&
             G.__braciereMapDragActive && G.selectedTokenRef &&
             G.selectedTokenRef.kind === "char" &&
             String(G.selectedTokenRef.id) === String(player.charId)){
            /* ultimo scrittore = DM: mentre il DM trascina la stessa
               pedina, il giocatore non la strappa di mano */
            if(data.final || data.t === "rt-move")
              ack("move-ack", "Il DM sta spostando la tua pedina: un attimo.");
            return;
          }
        }
      }catch(e){}
      var wasHello = player && player.hello;
      var r = orig(player, data);
      /* hello appena ammesso: ripristina assegnazione in grazia */
      try{
        if(data && data.t === "hello" && player && player.hello &&
           !wasHello && player.clientId){
          var saved = S.grace[player.clientId];
          if(saved){
            var chars = (G.state && G.state.characters) || [];
            var exists = chars.some(function(c){
              return c && c.id === saved.charId; });
            var taken = typeof G.sessionPlayerList === "function" &&
              G.sessionPlayerList().some(function(o){
                return o !== player && o.charId &&
                  o.charId === saved.charId; });
            var decision = graceDecision(saved, Date.now(), exists, taken);
            if(decision === "restore" && !player.charId){
              player.charId = saved.charId;
              player.locked = !!saved.locked;
              delete S.grace[player.clientId];
              if(G.dmSession) G.dmSession.lastFp = null;
              if(typeof G.renderDmSession === "function")
                G.renderDmSession();
              if(typeof G.publishPlayerSnapshot === "function")
                G.publishPlayerSnapshot(true);
              if(typeof G.v22CharPickDmBroadcastLists === "function")
                G.v22CharPickDmBroadcastLists();
              if(typeof G.showGlobalToast === "function")
                G.showGlobalToast(player.name +
                  " è rientrato: personaggio e pedina ripristinati.");
            }else if(decision !== "restore"){
              if(saved.pending && !player.charId &&
                 Date.now() - saved.at <= GRACE_MS){
                player.charPickPending = saved.pending;
                if(typeof G.v22CharPickDmBroadcastLists === "function")
                  G.v22CharPickDmBroadcastLists();
                if(typeof G.renderDmSession === "function")
                  G.renderDmSession();
              }
              delete S.grace[player.clientId];
            }
          }
        }
      }catch(e){}
      return r;
    };
  });
  /* watchdog broker: peer.on("disconnected") del core chiama
     reconnect() una volta sola; se fallisce in silenzio, qui si
     riprova con backoff finché la sessione è attiva. */
  setInterval(function(){
    var dm = G.dmSession;
    if(!dm || !dm.active || !dm.peer) return;
    if(dm.peer.disconnected && !dm.peer.destroyed &&
       Date.now() > S.brokerRetryAt){
      S.brokerRetryAt = Date.now() + 15000;
      try{ dm.peer.reconnect(); }catch(e){}
      if(typeof G.sessionDiagLog === "function")
        G.sessionDiagLog("DM",
          "Broker ancora scollegato: nuovo tentativo di riconnessione.");
    }
  }, 5000);
}

/* ---------- giocatore: seq con epoca + messaggi timbrati ---------- */
if(isPlayer || G.joinState){
  wrap("joinApplySnapshot", function(orig){
    return function(msg){
      if(msg && msg.snap){
        var tr = translateSeq(S, msg.epoch || "", msg.seq);
        if(!tr.accept) return; /* duplicato/regressione stessa epoca */
        msg = Object.assign({}, msg, { seq:tr.seq });
      }
      return orig(msg);
    };
  });
  wrap("joinConnect", function(orig){
    return function(){
      if(S.lastEff > 0) S.pendingReset = true;
      return orig.apply(this, arguments);
    };
  });
  /* timbra move/rt-move/roll in uscita con l'epoca corrente: il DM
     scarta quelli accodati da una connessione precedente */
  setInterval(function(){
    var js = G.joinState;
    var conn = js && js.conn;
    if(!conn || conn.__b40Send || typeof conn.send !== "function") return;
    conn.__b40Send = true;
    var origSend = conn.send.bind(conn);
    conn.send = function(msg){
      if(msg && (msg.t === "move" || msg.t === "rt-move" ||
                 msg.t === "roll")){
        if(S.epoch) msg.epoch = S.epoch;
        if(msg.t !== "roll" && js) msg.baseSeq = js.lastSeq || 0;
      }
      return origSend(msg);
    };
  }, 400);
  /* DM silenzioso ma canale aperto (tab DM congelata): dillo in pill
     prima del timeout core a 35s, senza coprire l'esito di un tiro */
  setInterval(function(){
    var js = G.joinState;
    if(!js || !js.welcomed || !js.lastMsgAt) return;
    var age = Date.now() - js.lastMsgAt;
    if(age > 20000 && Date.now() > (js.pillHoldUntil || 0) &&
       typeof G.joinPill === "function")
      G.joinPill("DM non risponde da " + Math.round(age / 1000) +
        " s: riconnessione automatica…", "off");
  }, 2000);
}

/* ---------- risveglio mobile / rete tornata ----------
   In background i timer sono strozzati (ping giocatore 10s, heartbeat
   DM 45s): al ritorno in primo piano o al ritorno della rete non
   aspettare il prossimo giro di timer/backoff. */
function wake(){
  try{
    var js = G.joinState;
    if(js && js.code && !js.stopped){
      if(js.welcomed && js.lastMsgAt &&
         Date.now() - js.lastMsgAt > 20000){
        if(js.conn){ try{ js.conn.close(); }catch(e){} }
        if(js.peer){ try{ js.peer.destroy(); }catch(e){} }
        js.conn = null; js.peer = null;
        if(typeof G.joinScheduleReconnect === "function")
          G.joinScheduleReconnect("Collegamento con il DM perso.");
      }else if(!js.welcomed && !js.connecting &&
               typeof G.joinConnect === "function"){
        clearTimeout(js.reconnectTimer);
        js.attempts = Math.min(js.attempts || 0, 1);
        G.joinConnect();
      }
      return;
    }
    var dm = G.dmSession;
    if(dm && dm.active){
      if(dm.peer && dm.peer.disconnected && !dm.peer.destroyed)
        try{ dm.peer.reconnect(); }catch(e){}
      if(typeof G.publishSessionStatus === "function")
        G.publishSessionStatus();
      if(typeof G.publishPlayerSnapshot === "function")
        G.publishPlayerSnapshot(true);
    }
  }catch(e){}
}
G.addEventListener("online", wake);
G.addEventListener("pageshow", wake);
document.addEventListener("visibilitychange", function(){
  if(document.visibilityState === "visible") wake();
});

/* ---------- organizzazione nav a gruppi ---------- */
function viewKey(btn){
  return btn.getAttribute("data-view-btn") ||
    (btn.id === "f30CampagneBtn" ? "campagne" :
     btn.id === "f30SearchBtn" ? "cerca" : "");
}
function organizeNav(){
  if(isPlayer || isPanel) return true;
  var nav = $(".view-nav");
  if(!nav) return false;
  var byKey = {};
  $$("button", nav).forEach(function(b){
    var k = viewKey(b);
    if(k && !byKey[k]) byKey[k] = b;
  });
  /* già in ordine di gruppo con etichette: non toccare il DOM
     (il poll gira finché Campagne/Cerca compaiono) */
  var want = [];
  NAV_GROUPS.forEach(function(group){
    var present = group.views.filter(function(v){ return byKey[v]; });
    if(present.length) want.push("§" + group.id);
    present.forEach(function(v){ want.push(v); });
  });
  var have = $$(".b40-nav-group, button", nav).map(function(n){
    return n.classList.contains("b40-nav-group")
      ? "§" + NAV_GROUPS.filter(function(g){
          return g.label === n.textContent; })[0].id
      : viewKey(n);
  }).filter(Boolean);
  if(want.join("|") === have.join("|"))
    return !!($("#f30CampagneBtn", nav) && $("#f30SearchBtn", nav));
  $$(".b40-nav-group", nav).forEach(function(n){ n.remove(); });
  NAV_GROUPS.forEach(function(group){
    var present = group.views.filter(function(v){ return byKey[v]; });
    if(!present.length) return;
    var lbl = document.createElement("span");
    lbl.className = "b40-nav-group";
    lbl.setAttribute("aria-hidden", "true");
    lbl.textContent = group.label;
    nav.appendChild(lbl);
    present.forEach(function(v){
      byKey[v].dataset.b40Group = group.id;
      nav.appendChild(byKey[v]); /* sposta: listener intatti */
      delete byKey[v];
    });
  });
  Object.keys(byKey).forEach(function(k){ nav.appendChild(byKey[k]); });
  /* tab laterali: stesso ordine, senza etichette (spazio) */
  var side = $(".side-tabs");
  if(side){
    var sideByKey = {};
    $$("[data-tab-btn]", side).forEach(function(b){
      sideByKey[b.getAttribute("data-tab-btn")] = b;
    });
    var campTab = $("#f30CampagneTabBtn", side);
    if(campTab) sideByKey.campagne = campTab;
    NAV_GROUPS.forEach(function(group){
      group.views.forEach(function(v){
        if(sideByKey[v]){
          sideByKey[v].dataset.b40Group = group.id;
          side.appendChild(sideByKey[v]);
          delete sideByKey[v];
        }
      });
    });
    Object.keys(sideByKey).forEach(function(k){
      side.appendChild(sideByKey[k]);
    });
    /* strumenti finestra (stacca ecc.) restano in coda a destra */
    $$(".side-tools", side).forEach(function(n){ side.appendChild(n); });
  }
  /* completo solo quando anche Campagne/Cerca (inseriti da layer
     precedenti a DOMContentLoaded) sono stati raggruppati */
  return !!($("[data-view-btn]", nav) && $("#f30CampagneBtn", nav) &&
            $("#f30SearchBtn", nav));
}
var navTries = 0;
var navTimer = setInterval(function(){
  if(organizeNav() || ++navTries > 40) clearInterval(navTimer);
}, 250);
if(document.readyState === "loading")
  document.addEventListener("DOMContentLoaded", organizeNav);
else organizeNav();

/* «Sessione giocatori» dalla mappa deve atterrare su Sessione ›
   Partita (posto canonico avvio/codice/permessi), non in Archivio
   dove il fix 3.2 nasconde avvio/copia/rigenera/chiudi. In finestra
   staccata resta l'overlay esistente. */
document.addEventListener("click", function(e){
  if(isPanel || isPlayer) return;
  var btn = e.target.closest ? e.target.closest("#sessionJumpBtn") : null;
  if(!btn) return;
  e.preventDefault();
  e.stopPropagation();
  if(typeof G.setView === "function") G.setView("sessione");
  setTimeout(function(){
    var card = $("[data-g30-partita]") || $("#tab-sessione");
    if(card) card.scrollIntoView({ block:"start" });
  }, 120);
}, true);
})();
