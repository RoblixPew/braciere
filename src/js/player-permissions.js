
/* 3.0.1: permessi giocatori negati di default.
   Il DM decide: movimento, bersaglio attacco, dadi. Globale +
   eccezioni per giocatore. Validazione lato DM sui messaggi. */
(function(){
"use strict";
var G=window; if(G.__braciere301Permessi) return; G.__braciere301Permessi=true;
var KEY="braciere-permessi-giocatori-v1";
var prefs={global:{move:false,dice:false,target:false},players:{}};
try{var raw=JSON.parse(localStorage.getItem(KEY)||"null");
 if(raw&&raw.global) prefs={global:{move:!!raw.global.move,dice:!!raw.global.dice,target:!!raw.global.target},players:raw.players||{}};
}catch(e){}
function save(){try{localStorage.setItem(KEY,JSON.stringify(prefs));}catch(e){}}
function keyOf(p){return p&&(p.clientId||p.connId)||"";}
function effective(p){
 var o=prefs.players[keyOf(p)]||{};
 return {move:typeof o.move==="boolean"?o.move:prefs.global.move,
         dice:typeof o.dice==="boolean"?o.dice:prefs.global.dice,
         target:typeof o.target==="boolean"?o.target:prefs.global.target};
}
function send(p,msg){try{msg.v=G.SESSION_PROTO||1;G.sessionSend(p,msg);}catch(e){}}
function deny(p,kind){
 if(kind==="dice") send(p,{t:"roll-ack",ok:false,msg:"Dadi disattivati dal DM: chiedigli di abilitarli in Partita › Permessi."});
 else if(kind==="move") send(p,{t:"move-ack",ok:false,msg:"Movimento disattivato dal DM: chiedigli di abilitarlo in Partita › Permessi."});
 else send(p,{t:"target-ack",ok:false,msg:"Scelta bersaglio disattivata dal DM."});
}
var wrapped=null;
function install(){
 if(typeof G.sessionHandlePlayerData!=="function") return;
 if(wrapped) return;
 var orig=G.sessionHandlePlayerData;
 wrapped=function(player,data){
  try{
   if(player&&player.hello&&data){
    var perm=effective(player);
    if((data.t==="roll")&&!perm.dice){deny(player,"dice");return;}
    if(data.t==="rt-move"&&!perm.move){return;} if(data.t==="move"&&!perm.move){deny(player,"move");return;}
    if(data.t==="target"||data.t==="attack-target"){
      if(!perm.target){deny(player,"target");return;}
      var id=String(data.targetId||"").slice(0,80);
      var all=[].concat((G.state&&G.state.characters)||[],(G.state&&G.state.creatures)||[]);
      var tok=all.filter(function(x){return String(x.id)===id&&x.visible!==false&&!(x.token&&x.token.visible===false);})[0]; if(player.__aRole==="spettatore")tok=null;
      if(!tok){send(player,{t:"target-ack",ok:false,msg:"Bersaglio non valido."});return;}
      player.__b301TargetId=id;
      if(typeof G.showGlobalToast==="function")
        G.showGlobalToast(player.name+" indica come bersaglio: "+(tok.name||"pedina"));
      send(player,{t:"target-ack",ok:true,msg:"Bersaglio indicato al DM: "+(tok.name||"pedina")});
      return;
    }
   }
  }catch(e){}
  return orig(player,data);
 };
 wrapped.__b301=true;
 G.sessionHandlePlayerData=wrapped;
}
/* snapshot: permessi personali + canMove coerente */
var persWrapped=null;
function installPersonalize(){
 if(persWrapped||typeof G.sessionPersonalize!=="function") return;
 var orig=G.sessionPersonalize;
 persWrapped=function(player,snap){
  var out=orig(player,snap);
  try{var perm=effective(player); out.permissions=perm;
   if(out.you){out.you.permissions=perm; out.you.canMove=!!(out.you.canMove&&perm.move);}
  }catch(e){}
  return out;
 };
 G.sessionPersonalize=persWrapped;
}
function publish(){try{if(G.dmSession)G.dmSession.lastFp=null;
 if(typeof G.publishPlayerSnapshot==="function")G.publishPlayerSnapshot(true);}catch(e){}}
function esc(s){return String(s==null?"":s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");}
function checks(scope,perm,conn){
 return [["move","Muoversi"],["dice","Lanciare dadi"],["target","Scegliere bersaglio"]].map(function(x){
  return '<label><input type="checkbox" data-b301-perm="'+x[0]+'" data-b301-scope="'+scope+'"'+
   (conn?' data-b301-conn="'+esc(conn)+'"':'')+(perm[x[0]]?" checked":"")+'> '+x[1]+'</label>';
 }).join("");
}
function renderDm(){
 if(G.__BRACIERE_PLAYER_MODE__) return;
 var host=document.querySelector("[data-g30-partita]")||document.querySelector("#tab-sessione");
 if(!host) return;
 var card=document.querySelector("#b301PermCard");
 if(!card){card=document.createElement("div");card.id="b301PermCard";card.className="b301-perm-card";host.appendChild(card);}
 var players=[];
 try{players=Object.values((G.dmSession&&G.dmSession.players)||{}).filter(function(p){return p.hello;});}catch(e){}
 var sig=JSON.stringify([prefs,players.map(function(p){return [p.connId,p.name,p.clientId];})]);
 if(card.dataset.sig===sig) return; card.dataset.sig=sig;
 card.innerHTML="<h3>Permessi giocatori — decide il DM</h3>"+
  '<p class="b301-note"><b>Di default i giocatori non decidono nulla:</b> niente movimento, niente bersaglio, niente dadi. Attiva solo ciò che vuoi concedere. Le eccezioni per giocatore vincono sul globale.</p>'+
  '<div class="b301-perm-row"><b>Tutti:</b>'+checks("global",prefs.global,"")+"</div>"+
  players.map(function(p){
   return '<div class="b301-perm-row"><b>'+esc(p.name||"Giocatore")+'</b>'+checks("player",effective(p),p.connId)+"</div>";
  }).join("");
 card.querySelectorAll("[data-b301-perm]").forEach(function(cb){
  cb.addEventListener("change",function(){
   var kind=cb.getAttribute("data-b301-perm");
   if(cb.getAttribute("data-b301-scope")==="global") prefs.global[kind]=cb.checked;
   else{
    var conn=cb.getAttribute("data-b301-conn");
    var p=players.filter(function(x){return x.connId===conn;})[0];
    if(!p)return; var k=keyOf(p);
    prefs.players[k]=Object.assign({},effective(p)); prefs.players[k][kind]=cb.checked;
   }
   save(); card.dataset.sig=""; renderDm(); publish();
  });
 });
}
/* UI giocatore: disabilita dadi/bersaglio finché DM non concede */
function renderPlayer(){
 var snap=G.joinState&&G.joinState.lastSnap;
 var perm=(snap&&((snap.you&&snap.you.permissions)||snap.permissions))||{move:false,dice:false,target:false};
 document.querySelectorAll("[data-join-roll],[data-join-roll-custom],[data-join-formula],[data-join-roll-name],[data-join-roll-chip]").forEach(function(el){
  el.disabled=!perm.dice;
  el.title=perm.dice?"":"Dadi disattivati dal DM";
 });
 var side=document.querySelector(".player-side");
 if(side&&snap){
  var note=side.querySelector("#b301PlayerPermNote");
  if(!note){note=document.createElement("p");note.id="b301PlayerPermNote";note.className="b301-note";side.insertBefore(note,side.firstChild);}
  var txt="Permessi dal DM: movimento "+(perm.move?"sì":"no")+" · dadi "+(perm.dice?"sì":"no")+" · bersaglio "+(perm.target?"sì":"no")+". Se qualcosa è disattivato, chiedi al DM di abilitarlo.";
  if(note.textContent!==txt)note.textContent=txt;
  var box=side.querySelector("#b301TargetBox");
  if(!box){
   box=document.createElement("div");box.id="b301TargetBox";box.className="b301-target";
   box.innerHTML='<select id="b301TargetSel" aria-label="Bersaglio attacco"></select><button type="button" class="btn" id="b301TargetBtn">Indica bersaglio</button>';
   side.appendChild(box);
   box.querySelector("#b301TargetBtn").addEventListener("click",function(){
    var sel=box.querySelector("#b301TargetSel");
    if(!sel.value||!G.joinState||!G.joinState.conn)return;
    G.joinState.conn.send({v:G.SESSION_PROTO||1,t:"target",targetId:sel.value});
   });
  }
  var sel=box.querySelector("#b301TargetSel"), btn=box.querySelector("#b301TargetBtn");
  var toks=(snap.tokens||[]).filter(function(t){return t.id;});
  var sig=toks.map(function(t){return t.id+":"+t.name;}).join("|");
  if(sel.dataset.sig!==sig){sel.dataset.sig=sig;
   sel.innerHTML='<option value="">Scegli bersaglio…</option>'+toks.map(function(t){
    return '<option value="'+esc(t.id)+'">'+esc(t.name||"Pedina")+"</option>";}).join("");}
  sel.disabled=!perm.target; btn.disabled=!perm.target;
  btn.title=perm.target?"":"Scelta bersaglio disattivata dal DM";
 }
}
function tick(){install();installPersonalize();renderDm();renderPlayer();}
tick(); setInterval(tick,1000);
G.__bracierePlayerPermissions={effective:effective,prefs:function(){return prefs;}};
})();
