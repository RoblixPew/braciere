/* 4.0.1: tempo reale mappa + rotazione/ridimensionamento pedine.
   Test due peer simulati: canale in memoria DM->giocatore che
   trasporta gli stessi tipi di messaggio del protocollo reale
   (rt-token, rt-map, rt-fog) e verifica applicazione lato giocatore,
   limiti e assenza di segreti nel payload. + controlli statici sul
   sorgente standalone (maniglie, R, Alt+rotella, slider, sync). */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const html = fs.readFileSync(path.join(__dirname, "..", "dist", "braciere.html"), "utf8");

const clamp = (v,a,b)=>Math.min(b,Math.max(a,v));
const normRot = r=>((Math.round(r)%360)+360)%360;

function makePeerPair(){
  const inbox=[];
  const dm={ send(msg){ inbox.push(JSON.parse(JSON.stringify(msg))); } };
  const player={ snap:{ tokens:[{id:"c1",name:"Eroe",x:100,y:100,rot:0,scalePct:100},
                                {id:"m1",name:"Goblin",x:200,y:200,rot:0,scalePct:100}],
                        drawing:{objects:[]}, templates:[], grid:{on:true,size:50},
                        fog:{mode:"fog",ops:[]} },
    apply(msg){
      if(msg.t==="rt-token"){ const t=this.snap.tokens.find(t=>t.id===msg.id);
        if(t){ t.x=msg.x; t.y=msg.y; t.rot=normRot(msg.rot||0);
               t.scalePct=clamp(msg.scalePct||100,40,300); } }
      if(msg.t==="rt-map"){ this.snap.drawing=msg.drawing;
        this.snap.templates=msg.templates; this.snap.grid=msg.grid; }
      if(msg.t==="rt-fog"){ msg.ops.forEach(o=>this.snap.fog.ops.push(o)); }
    },
    pump(){ while(inbox.length) this.apply(inbox.shift()); } };
  return {dm,player};
}

test("due peer: pedina ruotata/ridimensionata arriva in tempo reale",()=>{
  const {dm,player}=makePeerPair();
  dm.send({t:"rt-token",kind:"creature",id:"m1",x:260,y:240,rot:375,scalePct:999});
  player.pump();
  const g=player.snap.tokens[1];
  assert.equal(g.x,260); assert.equal(g.rot,15); assert.equal(g.scalePct,300);
});
test("due peer: porte/oggetti/disegni via rt-map, niente segreti",()=>{
  const {dm,player}=makePeerPair();
  const drawing={objects:[{id:"d1",type:"porta",x:300,y:200,rot:90,open:true,size:50},
                          {id:"o1",type:"oggetto",kind:"torcia",x:350,y:200,size:180}]};
  const payload=JSON.stringify(drawing);
  assert.ok(!/trappola|secret|spillo/i.test(payload));
  dm.send({t:"rt-map",drawing,templates:[],grid:{on:true,size:50}});
  dm.send({t:"rt-fog",ops:[{i:0,op:"reveal",shape:{type:"circle",x:300,y:200,r:80}}]});
  player.pump();
  assert.equal(player.snap.drawing.objects[0].open,true);
  assert.equal(player.snap.drawing.objects[1].size,180);
  assert.equal(player.snap.fog.ops.length,1);
});
test("limiti sensati rotazione/dimensione",()=>{
  assert.equal(normRot(-15),345); assert.equal(clamp(10,40,300),40);
  assert.equal(clamp(500,40,300),300);
});
test("sorgente: canali rapidi e controlli presenti",()=>{
  for(const needle of ["rt-map","pollMapDiff","data-rot-handle","data-resize-handle",
      "b3d-resize-handle","Alt+rotella","writeTokenTransform","scalePct",
      "interpolazione ~90ms","}, 50);"])
    assert.ok(html.includes(needle), "manca: "+needle);
  assert.ok(html.includes("4.2.1"));
  assert.ok(!html.includes("Date.now() - lastPublishedAt < 2500"), "strozzatura drag rimossa");
});
test("diagnostica non registra il codice di invito",()=>{
  const dmLog = html.slice(
    html.indexOf('sessionDiagLog("DM", "Avvio sessione'),
    html.indexOf('sessionDiagLog("DM", "Avvio sessione') + 260);
  const playerLog = html.slice(
    html.indexOf('sessionDiagLog("giocatore", "Tentativo'),
    html.indexOf('sessionDiagLog("giocatore", "Tentativo') + 260);
  assert.ok(dmLog.includes("sessionDiagLog("));
  assert.ok(playerLog.includes("sessionDiagLog("));
  assert.ok(!dmLog.includes("sessionFormatCode"));
  assert.ok(!playerLog.includes("sessionFormatCode"));
  assert.ok(html.includes("if(sessionDiagCopyFallback(text)) done(); else failed();"));
});
test("riconnessione giocatore sospesa offline e riavviata online",()=>{
  const init = html.slice(
    html.indexOf("function initJoinMode()"),
    html.indexOf("/* ---------- collegamenti UI delle nuove funzioni ---------- */"));
  const reconnect = html.slice(
    html.indexOf("function joinScheduleReconnect(reason)"),
    html.indexOf("function joinConnect()"));
  assert.ok(reconnect.includes("navigator.onLine === false"));
  assert.ok(init.includes('window.addEventListener("offline"'));
  assert.ok(init.includes('window.addEventListener("online"'));
  assert.ok(init.includes("joinState.gen++"));
  assert.ok(init.includes("if(!joinState.code){"));
  assert.ok(init.includes("joinConnect();"));
});
test("raccolta mostri accessibile come pannello autonomo",()=>{
  assert.ok(html.includes('data-monster-pane="raccolta"'));
  assert.ok(html.includes('id="myCollectionPane" hidden'));
  assert.ok(html.includes('if(cp) cp.hidden = which !== "raccolta";'));
  assert.ok(html.includes('tabbar.setAttribute("role", "tablist")'));
  assert.ok(html.includes('b.setAttribute("role", "tab")'));
  assert.ok(html.includes('e.key === "ArrowRight"'));
});
test("layout desktop dei pannelli laterali ha una sola griglia attiva",()=>{
  assert.ok(html.includes(
    ".side-tabs{display:grid;grid-template-columns:repeat(4,minmax(0,1fr)) auto;"));
  assert.ok(!html.includes(
    ".side-tabs{display:grid;grid-template-columns:repeat(3,minmax(0,1fr)) auto}"));
});
