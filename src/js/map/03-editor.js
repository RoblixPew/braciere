/* ================= MAPPA: foglio vuoto e disegno dell'editor ================= */
var editor = { on:false, tool:"stanza", objectKind:"torcia", snap:true,
               selectedId:null, preview:null, undo:[], redo:[], labelPoint:null, labelEditId:null };
function drawBlank(ctx, ws){
  var g = ctx.createRadialGradient(ws.w/2,ws.h/2,140,ws.w/2,ws.h/2,1050);
  g.addColorStop(0,"#ecd9ae"); g.addColorStop(1,"#d9bf8a");
  ctx.fillStyle = g; ctx.fillRect(0,0,ws.w,ws.h);
  var rnd = mulberry(4242);
  ctx.fillStyle = "rgba(120,92,52,.20)";
  for(var i=0;i<700;i++) ctx.fillRect(rnd()*ws.w, rnd()*ws.h, 2.2, 2.2);
  ctx.strokeStyle = "rgba(74,56,38,.35)"; ctx.lineWidth = 3;
  ctx.strokeRect(14,14,ws.w-28,ws.h-28);
}
function drawPath(ctx, points){
  ctx.beginPath();
  points.forEach(function(p,i){ if(i===0) ctx.moveTo(p[0],p[1]); else ctx.lineTo(p[0],p[1]); });
}
function drawDoor(ctx, o){
  var s = o.size || 50;
  ctx.save(); ctx.translate(o.x,o.y);
  if(o.preview){
    ctx.save();
    ctx.strokeStyle = o.onWall ? "#4d8f2f" : "#d96c2c";
    ctx.lineWidth = 4; ctx.setLineDash([8,6]);
    ctx.beginPath(); ctx.arc(0,0,s*.72,0,Math.PI*2); ctx.stroke();
    ctx.restore();
  }
  if(o.rot) ctx.rotate(o.rot * Math.PI / 180); /* 3.2 costruzione */
  else if(o.dir === "v") ctx.rotate(Math.PI/2);
  ctx.fillStyle = "#e9d6ac";
  ctx.fillRect(-s/2,-10,s,20);
  ctx.strokeStyle = "#4a3826"; ctx.lineWidth = 5; ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(-s/2,-11); ctx.lineTo(-s/2,11);
  ctx.moveTo(s/2,-11); ctx.lineTo(s/2,11);
  ctx.stroke();
  ctx.lineWidth = 4.5;
  if(o.open){
    /* anta spalancata contro il muro */
    ctx.beginPath(); ctx.moveTo(-s/2,0); ctx.lineTo(-s/2,-s*.92); ctx.stroke();
    ctx.fillStyle = "#8a6a24";
    ctx.beginPath(); ctx.arc(-s/2+7,-s*.8,4.5,0,Math.PI*2); ctx.fill();
  }else{
    /* anta chiusa che sbarra il passaggio */
    ctx.strokeStyle = o.col || "#6e4a22"; ctx.lineWidth = 10;
    ctx.beginPath(); ctx.moveTo(-s/2,0); ctx.lineTo(s/2,0); ctx.stroke();
    ctx.strokeStyle = "#4a3826"; ctx.lineWidth = 3;
    [-.28,0,.28].forEach(function(k){
      ctx.beginPath(); ctx.moveTo(s*k,-7); ctx.lineTo(s*k,7); ctx.stroke();
    });
    ctx.fillStyle = "#8a6a24";
    ctx.beginPath(); ctx.arc(s*.34,0,5,0,Math.PI*2); ctx.fill();
    ctx.strokeStyle = "rgba(74,56,38,.55)"; ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.arc(-s/2,0,s*.96,-Math.PI/2.6,0); ctx.stroke();
  }
  ctx.restore();
}
function drawObject(ctx, o){
  var s = o.size || 50, ink = "#4a3826";
  ctx.save(); ctx.translate(o.x,o.y);
  if(o.rot) ctx.rotate(o.rot * Math.PI / 180); /* 3.2 costruzione */
  ctx.lineCap = "round"; ctx.lineJoin = "round";
  if(o.kind === "torcia"){
    var g = ctx.createRadialGradient(0,-s*.18,2,0,-s*.18,s*1.05);
    g.addColorStop(0,"rgba(255,176,66,.8)"); g.addColorStop(1,"rgba(255,140,40,0)");
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0,-s*.18,s*1.05,0,Math.PI*2); ctx.fill();
    ctx.strokeStyle = "#5a4030"; ctx.lineWidth = s*.13;
    ctx.beginPath(); ctx.moveTo(0,s*.42); ctx.lineTo(0,-s*.05); ctx.stroke();
    ctx.fillStyle = "#e86e28";
    ctx.beginPath();
    ctx.moveTo(0,-s*.62);
    ctx.quadraticCurveTo(s*.3,-s*.25,0,-s*.02);
    ctx.quadraticCurveTo(-s*.3,-s*.25,0,-s*.62);
    ctx.fill();
    ctx.fillStyle = "#ffd97a";
    ctx.beginPath(); ctx.ellipse(0,-s*.2,s*.11,s*.19,0,0,Math.PI*2); ctx.fill();
  }else if(o.kind === "tavolo"){
    ctx.fillStyle = "#9a6f3e"; ctx.strokeStyle = ink; ctx.lineWidth = 4.5;
    rr(ctx,-s*.78,-s*.48,s*1.56,s*.96,7); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = "rgba(60,40,20,.55)"; ctx.lineWidth = 2.6;
    [-.24,0,.24].forEach(function(k){
      ctx.beginPath(); ctx.moveTo(-s*.78,s*k); ctx.lineTo(s*.78,s*k); ctx.stroke();
    });
    ctx.strokeStyle = "rgba(255,240,205,.5)";
    rr(ctx,-s*.68,-s*.38,s*1.36,s*.76,5); ctx.stroke();
  }else if(o.kind === "cassa"){
    ctx.fillStyle = "#a87c46"; ctx.strokeStyle = ink; ctx.lineWidth = 4.5;
    rr(ctx,-s*.44,-s*.44,s*.88,s*.88,6); ctx.fill(); ctx.stroke();
    ctx.lineWidth = 3.4;
    ctx.beginPath();
    ctx.moveTo(-s*.44,-s*.44); ctx.lineTo(s*.44,s*.44);
    ctx.moveTo(s*.44,-s*.44); ctx.lineTo(-s*.44,s*.44);
    ctx.stroke();
    ctx.fillStyle = "#6e5230";
    ctx.fillRect(-s*.1,-s*.44,s*.2,s*.88);
    ctx.fillStyle = "#e3bc63"; ctx.beginPath(); ctx.arc(0,0,s*.09,0,Math.PI*2); ctx.fill();
  }else if(o.kind === "scala"){
    ctx.fillStyle = "#dcc493"; ctx.strokeStyle = ink; ctx.lineWidth = 4.5;
    rr(ctx,-s*.46,-s*.78,s*.92,s*1.56,6); ctx.fill(); ctx.stroke();
    ctx.lineWidth = 3.2;
    for(var i=1;i<6;i++){
      var y = -s*.78 + i*(s*1.56/6);
      ctx.beginPath(); ctx.moveTo(-s*.46,y); ctx.lineTo(s*.46,y); ctx.stroke();
    }
    ctx.strokeStyle = "rgba(160,74,26,.85)"; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(0,s*.62); ctx.lineTo(0,-s*.55);
    ctx.moveTo(-s*.16,-s*.38); ctx.lineTo(0,-s*.58); ctx.lineTo(s*.16,-s*.38); ctx.stroke();
  }else if(o.kind === "trappola"){
    ctx.strokeStyle = "#a03a2a"; ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.moveTo(0,-s*.52); ctx.lineTo(s*.52,0); ctx.lineTo(0,s*.52); ctx.lineTo(-s*.52,0);
    ctx.closePath(); ctx.stroke();
    ctx.lineWidth = 3.6;
    ctx.beginPath();
    ctx.moveTo(-s*.3,-s*.3); ctx.lineTo(s*.3,s*.3);
    ctx.moveTo(s*.3,-s*.3); ctx.lineTo(-s*.3,s*.3);
    ctx.stroke();
    ctx.fillStyle = "#a03a2a";
    ctx.beginPath(); ctx.arc(0,0,s*.1,0,Math.PI*2); ctx.fill();
  }else if(o.kind === "baule" || o.kind === "barile" || o.kind === "sedia" ||
           o.kind === "albero" || o.kind === "roccia" ||
           o.kind === "colonna" || o.kind === "tetto" || o.kind === "muro"){
    /* 3.2: glifi dall'alto per gli oggetti di costruzione */
    var defCol = { baule:"#8a5a2b", barile:"#9a6f3e", sedia:"#a87c46",
      albero:"#3f6b2f", roccia:"#7d7468", colonna:"#cbb693",
      tetto:"#a03a2a", muro:"#8a7150" }[o.kind];
    ctx.fillStyle = o.col || defCol; ctx.strokeStyle = ink; ctx.lineWidth = 4.5;
    if(o.kind === "albero"){
      ctx.beginPath(); ctx.arc(0,0,s*.46,0,Math.PI*2); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.arc(-s*.16,-s*.12,s*.24,0,Math.PI*2); ctx.stroke();
      ctx.fillStyle = "#6e4a22";
      ctx.beginPath(); ctx.arc(0,0,s*.09,0,Math.PI*2); ctx.fill();
    }else if(o.kind === "roccia"){
      ctx.beginPath();
      ctx.moveTo(-s*.44,s*.3); ctx.lineTo(-s*.3,-s*.34); ctx.lineTo(s*.12,-s*.46);
      ctx.lineTo(s*.46,-s*.08); ctx.lineTo(s*.34,s*.38); ctx.closePath();
      ctx.fill(); ctx.stroke();
    }else if(o.kind === "colonna" || o.kind === "barile"){
      ctx.beginPath(); ctx.arc(0,0,s*.36,0,Math.PI*2); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.arc(0,0,s*.2,0,Math.PI*2); ctx.stroke();
    }else if(o.kind === "tetto"){
      rr(ctx,-s*.52,-s*.52,s*1.04,s*1.04,5); ctx.fill(); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-s*.52,-s*.52); ctx.lineTo(s*.52,s*.52);
      ctx.moveTo(s*.52,-s*.52); ctx.lineTo(-s*.52,s*.52); ctx.stroke();
    }else if(o.kind === "muro"){
      rr(ctx,-s*.52,-s*.16,s*1.04,s*.32,4); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0,-s*.16); ctx.lineTo(0,s*.16); ctx.stroke();
    }else if(o.kind === "sedia"){
      rr(ctx,-s*.3,-s*.3,s*.6,s*.6,6); ctx.fill(); ctx.stroke();
      ctx.fillRect(-s*.3,-s*.46,s*.6,s*.14); ctx.strokeRect(-s*.3,-s*.46,s*.6,s*.14);
    }else{ /* baule */
      rr(ctx,-s*.46,-s*.36,s*.92,s*.72,7); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#e3bc63";
      ctx.fillRect(-s*.08,-s*.1,s*.16,s*.24); ctx.strokeRect(-s*.08,-s*.1,s*.16,s*.24);
    }
  }else if(["finestra","cancello","ponte","tenda","camino","pozzo","fontana",
      "trono","letto","libreria","tappeto","sacco","pentolone","gabbia",
      "carro","barca","braciere","lampione","statua","sarcofago","lapide",
      "stele","cristallo","incudine","rastrelliera","bersaglio","pino",
      "palma","albero-morto","cespuglio","fungo","fuoco"].indexOf(o.kind) >= 0){
    /* 3.2: glifi dall'alto libreria espansa (forma per famiglia) */
    var defCol2 = { finestra:"#7fb3c8", cancello:"#4a4a52", ponte:"#9a6f3e",
      tenda:"#b08954", camino:"#8a7150", pozzo:"#8a7150", fontana:"#7fb3c8",
      trono:"#7a2a3a", letto:"#8a4a5a", libreria:"#6e4a22", tappeto:"#a03a2a",
      sacco:"#b08954", pentolone:"#3a3a40", gabbia:"#5a5a62", carro:"#9a6f3e",
      barca:"#8a5a2b", braciere:"#e86e28", lampione:"#ffd97a",
      statua:"#b8b0a0", sarcofago:"#c9a227", lapide:"#9a948a",
      stele:"#8a7150", cristallo:"#7fd4ff", incudine:"#4a4a52",
      rastrelliera:"#6e4a22", bersaglio:"#e8e0cc", pino:"#2f5a3a",
      palma:"#4a8a3a", "albero-morto":"#6a5a4a", cespuglio:"#4a7a34",
      fungo:"#c85a4a", fuoco:"#e86e28" }[o.kind];
    ctx.fillStyle = o.col || defCol2; ctx.strokeStyle = ink; ctx.lineWidth = 4.5;
    if(["pozzo","fontana","pentolone","braciere","lampione","bersaglio",
        "pino","palma","cespuglio","fungo","sacco","fuoco"].indexOf(o.kind) >= 0){
      ctx.beginPath(); ctx.arc(0,0,s*.44,0,Math.PI*2); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.arc(0,0,s*.24,0,Math.PI*2); ctx.stroke();
      ctx.fillStyle = "#ffb042";
      ctx.beginPath(); ctx.arc(0,0,s*.09,0,Math.PI*2); ctx.fill();
    }else if(["tenda","cristallo","stele","lapide"].indexOf(o.kind) >= 0){
      ctx.beginPath();
      ctx.moveTo(0,-s*.52); ctx.lineTo(s*.46,s*.42); ctx.lineTo(-s*.46,s*.42);
      ctx.closePath(); ctx.fill(); ctx.stroke();
    }else{
      rr(ctx,-s*.52,-s*.4,s*1.04,s*.8,7); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = "rgba(60,40,20,.55)"; ctx.lineWidth = 3;
      rr(ctx,-s*.38,-s*.27,s*.76,s*.54,5); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-s*.52,0); ctx.lineTo(s*.52,0); ctx.stroke();
    }
  }else{ /* altare */
    ctx.fillStyle = "#cbb693"; ctx.strokeStyle = ink; ctx.lineWidth = 4.5;
    rr(ctx,-s*.72,-s*.42,s*1.44,s*.84,7); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = "rgba(74,56,38,.6)"; ctx.lineWidth = 3;
    rr(ctx,-s*.58,-s*.29,s*1.16,s*.58,5); ctx.stroke();
    ctx.fillStyle = "#ffb042";
    [-.45,.45].forEach(function(k){
      ctx.beginPath(); ctx.arc(s*k,0,s*.1,0,Math.PI*2); ctx.fill();
    });
    ctx.strokeStyle = "rgba(160,74,26,.8)"; ctx.lineWidth = 3.4;
    ctx.beginPath(); ctx.arc(0,0,s*.2,0,Math.PI*2); ctx.stroke();
  }
  ctx.restore();
}
function drawLabel(ctx, o){
  ctx.save();
  ctx.font = "700 30px Cinzel, Georgia, serif";
  var w = ctx.measureText(o.text).width + 30;
  ctx.fillStyle = "rgba(36,26,16,.84)";
  rr(ctx, o.x-w/2, o.y-24, w, 48, 12); ctx.fill();
  ctx.strokeStyle = "rgba(216,196,156,.7)"; ctx.lineWidth = 2;
  rr(ctx, o.x-w/2, o.y-24, w, 48, 12); ctx.stroke();
  ctx.fillStyle = "#f6e8cb"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(o.text, o.x, o.y+1);
  ctx.restore();
}
function drawDrawObject(ctx, o, phase, player){
  if(player && o.type === "oggetto" && o.kind === "trappola") return;
  if(player && o.type === "etichetta" && o.secret) return;
  var floor = o.type === "stanza" || o.type === "corridoio";
  if(phase === "floor" && !floor) return;
  if(phase === "top" && floor) return;
  var ink = "#4a3826";
  if(o.type === "stanza"){
    ctx.fillStyle = "#e9d6ac";
    ctx.fillRect(o.x,o.y,o.w,o.h);
    ctx.fillStyle = "rgba(160,120,64,.13)";
    ctx.fillRect(o.x,o.y,o.w,Math.min(26,o.h));
    ctx.strokeStyle = ink; ctx.lineWidth = 11;
    ctx.strokeRect(o.x,o.y,o.w,o.h);
    ctx.strokeStyle = "rgba(255,244,214,.55)"; ctx.lineWidth = 2.4;
    ctx.strokeRect(o.x+8,o.y+8,Math.max(0,o.w-16),Math.max(0,o.h-16));
  }else if(o.type === "corridoio"){
    ctx.lineJoin = "round"; ctx.lineCap = "round";
    ctx.strokeStyle = ink; ctx.lineWidth = o.width + 15;
    drawPath(ctx,o.points); ctx.stroke();
    ctx.strokeStyle = "#e2cb9c"; ctx.lineWidth = o.width;
    drawPath(ctx,o.points); ctx.stroke();
  }else if(o.type === "muro"){
    ctx.lineJoin = "round"; ctx.lineCap = "round";
    ctx.strokeStyle = "#3c2a1c"; ctx.lineWidth = o.width || 12;
    drawPath(ctx,o.points); ctx.stroke();
    ctx.strokeStyle = "rgba(255,240,205,.35)"; ctx.lineWidth = 2.4;
    drawPath(ctx,o.points); ctx.stroke();
  }else if(o.type === "porta"){
    drawDoor(ctx,o);
  }else if(o.type === "oggetto"){
    drawObject(ctx,o);
  }else if(o.type === "etichetta"){
    drawLabel(ctx,o);
  }
}
function objectBounds(o){
  if(o.type === "stanza") return { x:o.x, y:o.y, w:o.w, h:o.h };
  if(o.type === "corridoio" || o.type === "muro"){
    var xs = o.points.map(function(p){ return p[0]; }), ys = o.points.map(function(p){ return p[1]; });
    var pad = (o.width||12)/2 + 8;
    return { x:Math.min.apply(null,xs)-pad, y:Math.min.apply(null,ys)-pad,
             w:Math.max.apply(null,xs)-Math.min.apply(null,xs)+pad*2,
             h:Math.max.apply(null,ys)-Math.min.apply(null,ys)+pad*2 };
  }
  if(o.type === "etichetta"){
    var lw = Math.max(90, o.text.length*19);
    return { x:o.x-lw/2, y:o.y-28, w:lw, h:56 };
  }
  var s = o.size || 50;
  if(o.type === "porta"){
    var vertical = o.rot ? Math.abs(Math.sin(o.rot*Math.PI/180)) > .7
                         : o.dir === "v";
    return vertical ? { x:o.x-s*.34, y:o.y-s*.62, w:s*.68, h:s*1.24 }
                    : { x:o.x-s*.62, y:o.y-s*.34, w:s*1.24, h:s*.68 };
  }
  return { x:o.x-s*.85, y:o.y-s*.85, w:s*1.7, h:s*1.7 };
}
function drawDrawingObjects(ctx, objects, phase, player){
  objects.forEach(function(o){ drawDrawObject(ctx,o,phase,player); });
}
function drawDrawing(ctx, phase, interactive){
  drawDrawingObjects(ctx, state.drawing.objects, phase, false);
  if(interactive && editor.preview){
    var pvFloor = editor.preview.type === "stanza" || editor.preview.type === "corridoio";
    if((phase === "floor") === pvFloor){
      ctx.save(); ctx.globalAlpha = .78;
      drawDrawObject(ctx, editor.preview, "all");
      ctx.restore();
    }
  }
  if(interactive && editor.on && editor.selectedId && phase === "top"){
    var sel = state.drawing.objects.filter(function(o){ return o.id === editor.selectedId; })[0];
    if(sel){
      var b = objectBounds(sel);
      ctx.save();
      ctx.strokeStyle = "#d96c2c"; ctx.lineWidth = 3/Math.max(view.scale,.2);
      ctx.setLineDash([9/Math.max(view.scale,.2), 7/Math.max(view.scale,.2)]);
      ctx.strokeRect(b.x-6,b.y-6,b.w+12,b.h+12);
      ctx.setLineDash([]);
      if(sel.type === "stanza"){
        var hs = 15/Math.max(view.scale,.2);
        ctx.fillStyle = "#d96c2c";
        ctx.fillRect(sel.x+sel.w-hs/2, sel.y+sel.h-hs/2, hs, hs);
        ctx.strokeStyle = "#fff7ea"; ctx.lineWidth = 2/Math.max(view.scale,.2);
        ctx.strokeRect(sel.x+sel.w-hs/2, sel.y+sel.h-hs/2, hs, hs);
      }
      ctx.restore();
    }
  }
}

function bindMapPointer(){
  var vp = $("#mapViewport");
  /* Guardia difensiva 4.3: gli eventi nati sull'overlay 3D
     (canvas/pannelli) non devono mai attivare tool 2D (nebbia,
     spilli, pan fantasma, doppio toggle porte), anche se un
     stopPropagation a monte venisse a mancare. */
  function fromMap3d(e){
    return !!(e && e.target && e.target.closest &&
      e.target.closest(".b3d-wrap,.b3d-bar,.b3d-panel," +
                       ".b3d-build,.b3d-help,.b3d-resize-handle"));
  }
  var pointers = new Map();
  var drag = null; /* {kind:'pan'|'token'|'pinch', ...} */
  /* Guardia per la sincronizzazione: mentre si trascina (pedina, pan,
     pennello nebbia, editor) uno stato arrivato da un'altra finestra
     non deve sostituire `state` a metà gesto — la pedina tornava
     indietro e il drag continuava su un oggetto orfano. Il modulo di
     sync accoda l'aggiornamento e lo applica a gesto finito,
     preservando la posizione finale della pedina. */
  function setDragGuard(){
    window.__braciereMapDragActive = !!drag;
    window.__braciereMapDragKind = drag ? drag.kind : null;
    window.__braciereTokenDrag = (drag && drag.kind === "token")
      ? { kind:drag.tKind, id:drag.id, x:drag.c.token.x, y:drag.c.token.y }
      : null;
  }
  function clearDragGuard(preserve){
    window.__braciereMapDragActive = false;
    window.__braciereMapDragKind = null;
    window.__braciereTokenDrag = null;
    if(typeof window.__braciereFlushPendingRemote === "function")
      window.__braciereFlushPendingRemote(preserve || null);
  }
  /* Durante il drag viaggia solo la posizione della pedina (messaggio
     leggero, max ~20/s): lo stato completo parte a pedina rilasciata.
     Così tenere cliccato a lungo non fa rimbalzare eco di sync che
     riportavano la pedina indietro. */
  function notifyTokenMoved(final){
    if(drag && drag.kind === "token" &&
       typeof window.__braciereTokenMoved === "function")
      window.__braciereTokenMoved(drag.tKind, drag.id,
        drag.c.token.x, drag.c.token.y, !!final);
  }
  vp.addEventListener("pointerdown", function(e){
    if(fromMap3d(e)) return;
    if(e.pointerType === "mouse" && e.button !== 0 && e.button !== 1) return;
    /* terzo dito: ignorato, non deve sovrascrivere il pinch in corso */
    if(pointers.size >= 2 && !pointers.has(e.pointerId)) return;
    try{ vp.setPointerCapture(e.pointerId); }catch(err){}
    pointers.set(e.pointerId, {x:e.clientX, y:e.clientY});
    if(pointers.size === 2){
      /* Secondo dito a metà gesto: la pedina resta dov'è arrivata e
         viene salvata, non torna indietro quando parte il pinch. */
      if(drag && drag.kind === "token"){ notifyTokenMoved(true); save(); }
      if(drag && drag.kind === "tool" &&
         typeof mapToolPointerUp === "function") mapToolPointerUp(e);
      if(typeof editorCancelDrag === "function") editorCancelDrag();
      var pts = Array.from(pointers.values());
      drag = { kind:"pinch",
        d0: Math.hypot(pts[0].x-pts[1].x, pts[0].y-pts[1].y),
        scale0: view.scale,
        mid:{ x:(pts[0].x+pts[1].x)/2, y:(pts[0].y+pts[1].y)/2 },
        ox0: view.ox, oy0: view.oy };
      setDragGuard();
      return;
    }
    if(typeof editorPointerDown === "function" && editorPointerDown(e)){
      drag = { kind:"editor" };
      setDragGuard();
      return;
    }
    if(typeof mapToolPointerDown === "function" && mapToolPointerDown(e)){
      drag = { kind:"tool" };
      setDragGuard();
      return;
    }
    var handleEl = e.target.closest ? e.target.closest("[data-rot-handle],[data-resize-handle]") : null;
    var tokenEl = e.target.closest ? e.target.closest(".token") : null;
    if(handleEl && tokenEl){
      var hKind = tokenEl.getAttribute("data-kind") || "char";
      var hList = hKind === "creature" ? state.creatures : state.characters;
      var hc = hList.filter(function(x){ return x.id === tokenEl.getAttribute("data-id"); })[0];
      if(hc){
        var rectH = vp.getBoundingClientRect();
        drag = { kind: handleEl.hasAttribute("data-rot-handle") ? "tokrot" : "tokresize",
          c:hc, tKind:hKind, id:hc.id,
          cx: rectH.left + hc.token.x*view.scale + view.ox,
          cy: rectH.top + hc.token.y*view.scale + view.oy,
          startDist: Math.max(12, Math.hypot(e.clientX-(rectH.left+hc.token.x*view.scale+view.ox),
                                             e.clientY-(rectH.top+hc.token.y*view.scale+view.oy))),
          startScale: clamp(hc.token.scalePct || 100, 40, 300), moved:true };
        setDragGuard(); return;
      }
    }
    if(tokenEl){
      var tKind = tokenEl.getAttribute("data-kind") || "char";
      var tList = tKind === "creature" ? state.creatures : state.characters;
      var c = tList.filter(function(x){ return x.id === tokenEl.getAttribute("data-id"); })[0];
      if(c){
        if(tKind === "char") selectCharacter(c.id, false);
        else{
          selectedTokenRef = { kind:"creature", id:c.id };
          renderTokens();
        }
        drag = { kind:"token", c:c, tKind:tKind, id:c.id,
                 startX:e.clientX, startY:e.clientY,
                 tx:c.token.x, ty:c.token.y, moved:false };
        /* la pedina presa sta sopra le altre finché la trascini */
        var dragEl = $("#tokenLayer .token[data-kind='" + tKind +
                       "'][data-id='" + c.id + "']");
        if(dragEl) dragEl.classList.add("dragging");
        setDragGuard();
        notifyTokenMoved(false);
        return;
      }
    }
    drag = { kind:"pan", startX:e.clientX, startY:e.clientY, ox:view.ox, oy:view.oy };
    setDragGuard();
    vp.classList.add("panning");
  });
  vp.addEventListener("pointermove", function(e){
    if(fromMap3d(e)) return;
    if(!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, {x:e.clientX, y:e.clientY});
    if(drag && drag.kind === "editor"){
      if(typeof editorPointerMove === "function") editorPointerMove(e);
      return;
    }
    if(drag && drag.kind === "tool"){
      if(typeof mapToolPointerMove === "function") mapToolPointerMove(e);
      return;
    }
    if(!drag && typeof window.__braciereRoomHover === "function")
      window.__braciereRoomHover(e);
    if(!drag && typeof toolMode !== "undefined" && toolMode === "righello" &&
       typeof ruler !== "undefined" && ruler.points.length && !ruler.done){
      ruler.preview = clampWorld(screenToWorld(e));
      drawMap(); updateRulerReadout();
    }
    if(!drag) return;
    var rect = vp.getBoundingClientRect();
    if(drag.kind === "pinch" && pointers.size >= 2){
      var pts = Array.from(pointers.values());
      var d = Math.hypot(pts[0].x-pts[1].x, pts[0].y-pts[1].y);
      var mid = { x:(pts[0].x+pts[1].x)/2, y:(pts[0].y+pts[1].y)/2 };
      var ns = clamp(drag.scale0 * (d / Math.max(drag.d0,1)), .06, 4);
      var k = ns / drag.scale0;
      var mx = drag.mid.x - rect.left, my = drag.mid.y - rect.top;
      view.scale = ns;
      view.ox = (mid.x - rect.left) - (mx - drag.ox0) * k;
      view.oy = (mid.y - rect.top) - (my - drag.oy0) * k;
      view.userMoved = true;
      clampView(); scheduleDrawMap();
    }else if(drag.kind === "token"){
      var ws = worldSize();
      /* Ri-risolvi la pedina nello stato corrente: se `state` è stato
         sostituito (sync, apertura campagna) il riferimento catturato
         al pointerdown è orfano e la pedina resterebbe indietro. */
      var tList2 = drag.tKind === "creature" ? state.creatures : state.characters;
      var cur = tList2.filter(function(x){ return x.id === drag.id; })[0];
      if(cur) drag.c = cur;
      drag.c.token.x = clamp(drag.tx + (e.clientX-drag.startX)/view.scale, 24, ws.w-24);
      drag.c.token.y = clamp(drag.ty + (e.clientY-drag.startY)/view.scale, 24, ws.h-24);
      if(Math.abs(e.clientX-drag.startX) + Math.abs(e.clientY-drag.startY) > 4) drag.moved = true;
      setDragGuard();
      positionTokens();
      notifyTokenMoved(false);
    }else if(drag.kind === "tokrot"){
      var ang = Math.atan2(e.clientY-drag.cy, e.clientX-drag.cx)*180/Math.PI + 90;
      if(e.shiftKey) ang = Math.round(ang/15)*15;
      drag.c.token.rot = ((Math.round(ang)%360)+360)%360;
      positionTokens();
      if(typeof window.__braciereTokenMoved === "function")
        window.__braciereTokenMoved(drag.tKind, drag.id, drag.c.token.x, drag.c.token.y, false);
    }else if(drag.kind === "tokresize"){
      var dist = Math.hypot(e.clientX-drag.cx, e.clientY-drag.cy);
      drag.c.token.scalePct = clamp(Math.round(drag.startScale*dist/drag.startDist), 40, 300);
      positionTokens();
      if(typeof window.__braciereTokenMoved === "function")
        window.__braciereTokenMoved(drag.tKind, drag.id, drag.c.token.x, drag.c.token.y, false);
    }else if(drag.kind === "pan"){
      view.ox = drag.ox + (e.clientX - drag.startX);
      view.oy = drag.oy + (e.clientY - drag.startY);
      view.userMoved = true;
      clampView(); scheduleDrawMap();
    }
  });
  function endPointer(e){
    if(fromMap3d(e)) return;
    pointers.delete(e.pointerId);
    if(drag && drag.kind === "editor" && e.type === "pointerup"){
      if(typeof editorPointerUp === "function") editorPointerUp(e);
    }else if(drag && drag.kind === "editor"){
      if(typeof editorCancelDrag === "function") editorCancelDrag();
    }
    if(drag && drag.kind === "tool" && e.type === "pointerup"){
      if(typeof mapToolPointerUp === "function") mapToolPointerUp(e);
    }
    var preserveToken = null;
    if(drag && (drag.kind === "tokrot" || drag.kind === "tokresize")){
      preserveToken = { kind:drag.tKind, id:drag.id, x:drag.c.token.x, y:drag.c.token.y };
      if(typeof window.__braciereTokenMoved === "function")
        window.__braciereTokenMoved(drag.tKind, drag.id, drag.c.token.x, drag.c.token.y, true);
    }
    if(drag && drag.kind === "token"){
      /* La pedina resta dove la si lascia: anche con pointercancel
         (rilascio fuori mappa, gesto interrotto) la posizione finale
         viene salvata, mai ripristinata a quella iniziale. */
      preserveToken = { kind:drag.tKind, id:drag.id,
                        x:drag.c.token.x, y:drag.c.token.y };
      notifyTokenMoved(true);
    }
    if(drag && drag.kind === "pan" && e.type === "pointerup" &&
       Math.abs(e.clientX - drag.startX) + Math.abs(e.clientY - drag.startY) < 7){
      if(typeof pendingDoorTap !== "undefined" && pendingDoorTap){
        pendingDoorTap.open = !pendingDoorTap.open;
        save(); drawMap();
      }else if(typeof pendingStairsTap !== "undefined" && pendingStairsTap){
        var stObj = pendingStairsTap;
        if(typeof window.__braciereUseStairs === "function")
          window.__braciereUseStairs(stObj);
      }
    }
    if(typeof pendingDoorTap !== "undefined") pendingDoorTap = null;
    if(typeof pendingStairsTap !== "undefined") pendingStairsTap = null;
    if(pointers.size === 0){
      drag = null; vp.classList.remove("panning");
      $$("#tokenLayer .token.dragging").forEach(function(el){
        el.classList.remove("dragging"); });
      /* Prima si applica l'eventuale stato accodato preservando la
         pedina, poi si salva: il salvataggio cattura lo stato unito
         e la pedina non torna indietro. */
      clearDragGuard(preserveToken);
      if(preserveToken) save();
    }else if(drag && drag.kind === "pinch"){
      var p = Array.from(pointers.values())[0];
      drag = { kind:"pan", startX:p.x, startY:p.y, ox:view.ox, oy:view.oy };
      setDragGuard();
    }
  }
  vp.addEventListener("pointerup", endPointer);
  vp.addEventListener("pointercancel", endPointer);
  /* Niente drag nativo HTML5 / callout da pressione lunga sulle pedine */
  vp.addEventListener("dragstart", function(e){ e.preventDefault(); });
  window.addEventListener("blur", function(){
    if(!drag) return;
    /* qualsiasi gesto (pedina, pan, nebbia, editor, pinch): la guardia
       sync si sblocca sempre, o gli aggiornamenti restano accodati
       per sempre */
    var preserve = null;
    if(drag.kind === "token"){
      preserve = { kind:drag.tKind, id:drag.id,
                   x:drag.c.token.x, y:drag.c.token.y };
      notifyTokenMoved(true);
    }else if(drag.kind === "editor" &&
             typeof editorCancelDrag === "function"){
      editorCancelDrag();
    }
    if(typeof pendingDoorTap !== "undefined") pendingDoorTap = null;
    if(typeof pendingStairsTap !== "undefined") pendingStairsTap = null;
    pointers.clear();
    drag = null; vp.classList.remove("panning");
    clearDragGuard(preserve);
    if(preserve) save();
  });
  vp.addEventListener("wheel", function(e){
    if(fromMap3d(e)) return;
    if(e.altKey){
      /* Alt+rotella: ridimensiona la pedina sotto il cursore (o selezionata) */
      var wEl = e.target.closest ? e.target.closest(".token") : null;
      var wRef = wEl ? { kind:wEl.getAttribute("data-kind")||"char", id:wEl.getAttribute("data-id") }
        : (typeof selectedTokenRef !== "undefined" && selectedTokenRef ? selectedTokenRef
           : { kind:"char", id:state.selectedId });
      var wList = wRef.kind === "creature" ? state.creatures : state.characters;
      var wc = wList.filter(function(x){ return x.id === wRef.id; })[0];
      if(wc){ e.preventDefault();
        wc.token.scalePct = clamp(Math.round((wc.token.scalePct||100) * Math.exp(-e.deltaY*.0016)), 40, 300);
        positionTokens();
        if(typeof window.__braciereTokenMoved === "function")
          window.__braciereTokenMoved(wRef.kind, wc.id, wc.token.x, wc.token.y, true);
        save(); return; }
    }
    if(e.ctrlKey || e.metaKey){
      /* zoom mappa: Ctrl+rotella (pinch trackpad incluso) */
      e.preventDefault();
      var rect = vp.getBoundingClientRect();
      zoomAt(e.clientX-rect.left, e.clientY-rect.top, Math.exp(-e.deltaY*.0016));
      return;
    }
    /* rotella normale: scorre il pannello laterale, mai intrappolati */
    var scroller = document.querySelector(".tab-scroll");
    if(scroller && isShown(scroller)){
      e.preventDefault();
      scroller.scrollTop += e.deltaY;
      scroller.scrollLeft += e.deltaX;
    }
  }, { passive:false });
  vp.addEventListener("dblclick", function(e){
    if(fromMap3d(e)) return;
    /* doppio clic su pedina (apre la scheda) o col righello (chiude la
       misura): niente zoom in aggiunta */
    var dblToken = e.target.closest ? e.target.closest(".token") : null;
    if(dblToken){
      if((dblToken.getAttribute("data-kind") || "char") === "char")
        selectCharacter(dblToken.getAttribute("data-id"), true);
      return;
    }
    if(typeof toolMode !== "undefined" && toolMode === "righello") return;
    if(typeof editor !== "undefined" && editor.on){
      var p = clampWorld(screenToWorld(e));
      var hit = hitObject(p);
      if(hit && hit.type === "etichetta"){
        editor.selectedId = hit.id;
        openLabelRow({ x:hit.x, y:hit.y }, hit);
        drawMap(); updateEditUI();
      }else if(hit){
        editor.selectedId = hit.id;
        drawMap(); updateEditUI();
      }
      return;
    }
    var rect = vp.getBoundingClientRect();
    zoomAt(e.clientX-rect.left, e.clientY-rect.top, 1.45);
  });
  vp.addEventListener("contextmenu", function(e){ e.preventDefault(); });
  /* Tastiera: frecce muovono la mappa (le pedine la seguono), +/- zoom,
     0 adatta. Se il fuoco è su una pedina, le frecce muovono la pedina. */
  vp.addEventListener("keydown", function(e){
    if(fromMap3d(e)) return;
    if(!$("#modalBack").hidden || !$("#playerPreview").hidden) return;
    var tag = (e.target && e.target.tagName) || "";
    if(tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    var tokenEl = e.target.closest ? e.target.closest(".token") : null;
    var step = e.shiftKey ? 180 : 60;
    var handled = true;
    if(tokenEl && e.key.indexOf("Arrow") === 0){
      var tKind = tokenEl.getAttribute("data-kind") || "char";
      var tList = tKind === "creature" ? state.creatures : state.characters;
      var c = tList.filter(function(x){
        return x.id === tokenEl.getAttribute("data-id"); })[0];
      if(c){
        var d = (e.shiftKey ? state.grid.size : state.grid.size/2);
        if(e.key === "ArrowLeft") c.token.x -= d;
        else if(e.key === "ArrowRight") c.token.x += d;
        else if(e.key === "ArrowUp") c.token.y -= d;
        else if(e.key === "ArrowDown") c.token.y += d;
        var wsK = worldSize();
        c.token.x = clamp(c.token.x, 24, Math.max(24, wsK.w-24));
        c.token.y = clamp(c.token.y, 24, Math.max(24, wsK.h-24));
        positionTokens();
        if(typeof window.__braciereTokenMoved === "function")
          window.__braciereTokenMoved(tKind, c.id, c.token.x, c.token.y, true);
        save();
      }
    }else if(e.key === "r" || e.key === "R" || e.key === "[" || e.key === "]"){
      var rRef = tokenEl ? { kind:tokenEl.getAttribute("data-kind")||"char", id:tokenEl.getAttribute("data-id") }
        : (typeof selectedTokenRef !== "undefined" && selectedTokenRef ? selectedTokenRef
           : { kind:"char", id:state.selectedId });
      var rList = rRef.kind === "creature" ? state.creatures : state.characters;
      var rc = rList.filter(function(x){ return x.id === rRef.id; })[0];
      if(rc){
        if(e.key === "r" || e.key === "R")
          rc.token.rot = (((rc.token.rot||0) + (e.shiftKey ? -15 : 15))%360+360)%360;
        else rc.token.scalePct = clamp(Math.round((rc.token.scalePct||100) * (e.key === "]" ? 1.1 : 1/1.1)), 40, 300);
        positionTokens();
        if(typeof window.__braciereTokenMoved === "function")
          window.__braciereTokenMoved(rRef.kind, rc.id, rc.token.x, rc.token.y, true);
        save();
      } else handled = false;
    }else if(e.key === "ArrowLeft") panViewBy(-step, 0);
    else if(e.key === "ArrowRight") panViewBy(step, 0);
    else if(e.key === "ArrowUp") panViewBy(0, -step);
    else if(e.key === "ArrowDown") panViewBy(0, step);
    else if(e.key === "+" || e.key === "=")
      zoomAt(vp.clientWidth/2, vp.clientHeight/2, 1.25);
    else if(e.key === "-" || e.key === "_")
      zoomAt(vp.clientWidth/2, vp.clientHeight/2, 1/1.25);
    else if(e.key === "0") fitView();
    else handled = false;
    if(handled){ e.preventDefault(); e.stopPropagation(); }
  });
  /* click (anche da tastiera con Invio) su una pedina: selezionala */
  $("#tokenLayer").addEventListener("click", function(e){
    var t = e.target.closest ? e.target.closest(".token") : null;
    if(!t) return;
    var kind = t.getAttribute("data-kind") || "char";
    if(kind === "char") selectCharacter(t.getAttribute("data-id"), false);
    else if(typeof selectedTokenRef !== "undefined"){
      selectedTokenRef = { kind:"creature", id:t.getAttribute("data-id") };
      renderTokens();
    }
  });
}
