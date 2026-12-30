
"use strict";
/* ================= MAPPA: schizzo procedurale ================= */
function mulberry(seed){
  var a = seed >>> 0;
  return function(){
    a |= 0; a = a + 0x6D2B79F5 | 0;
    var t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
var layoutCache = {};
function layoutFor(seed){
  if(layoutCache[seed]) return layoutCache[seed];
  var rnd = mulberry(seed);
  var j = function(n){ return Math.round((rnd()*2-1)*n); };
  var base = [
    {x:600,y:790,w:400,h:230,label:"Ingresso",kind:"stairs"},
    {x:545,y:400,w:510,h:300,label:"Sala del braciere",kind:"brazier"},
    {x:110,y:350,w:320,h:430,label:"Tombe",kind:"tombs"},
    {x:590,y:70,w:420,h:230,label:"Altare",kind:"altar"},
    {x:1170,y:330,w:320,h:400,label:"Cripta",kind:"tombs"},
    {x:1160,y:800,w:320,h:210,label:"Cella segreta",kind:"cell"},
    {x:130,y:80,w:310,h:200,label:"Ossario",kind:"bones"}
  ];
  var rooms = base.map(function(r){
    return { x:r.x+j(26), y:r.y+j(20), w:r.w+j(36), h:r.h+j(28), label:r.label, kind:r.kind,
             cx:0, cy:0, features:[] };
  });
  rooms.forEach(function(r){
    r.cx = r.x + r.w/2; r.cy = r.y + r.h/2;
    var n = 5 + Math.floor(rnd()*6);
    for(var i=0;i<n;i++){
      r.features.push({ x:r.x+36+rnd()*(r.w-72), y:r.y+36+rnd()*(r.h-72),
                        rot:rnd()*Math.PI, s:.7+rnd()*.7, t:rnd() });
    }
    r.pillars = [[r.x+44,r.y+44],[r.x+r.w-44,r.y+44],[r.x+44,r.y+r.h-44],[r.x+r.w-44,r.y+r.h-44]]
      .filter(function(){ return rnd() > .22; });
  });
  var corridors = [[0,1],[1,2],[1,3],[1,4],[4,5],[2,6],[3,6],[3,4]];
  var speckles = [];
  for(var i=0;i<900;i++) speckles.push([rnd()*WORLD.w, rnd()*WORLD.h, rnd()]);
  var layout = { rooms:rooms, corridors:corridors, speckles:speckles, entrance:rooms[0] };
  layoutCache = {}; layoutCache[seed] = layout;
  return layout;
}
function rr(ctx,x,y,w,h,r){
  ctx.beginPath();
  ctx.moveTo(x+r,y); ctx.arcTo(x+w,y,x+w,y+h,r); ctx.arcTo(x+w,y+h,x,y+h,r);
  ctx.arcTo(x,y+h,x,y,r); ctx.arcTo(x,y,x+w,y,r); ctx.closePath();
}
function drawSketch(ctx, seed){
  var L = layoutFor(seed);
  var ink = "#4a3826", floor = "#e8d5ab", floor2 = "#dfc896";
  /* fondo: pergamena scura fuori dalle stanze */
  var g = ctx.createRadialGradient(WORLD.w/2,WORLD.h/2,120,WORLD.w/2,WORLD.h/2,1050);
  g.addColorStop(0,"#c9ae7d"); g.addColorStop(1,"#a98c5c");
  ctx.fillStyle = g; ctx.fillRect(0,0,WORLD.w,WORLD.h);
  ctx.fillStyle = "rgba(74,56,38,.28)";
  L.speckles.forEach(function(s){ ctx.fillRect(s[0], s[1], 2.4, 2.4); });
  /* tratteggio esterno */
  ctx.strokeStyle = "rgba(74,56,38,.30)"; ctx.lineWidth = 2; ctx.lineCap = "round";
  var rnd = mulberry(seed ^ 0x9e37);
  for(var i=0;i<260;i++){
    var x = rnd()*WORLD.w, y = rnd()*WORLD.h, a = rnd()*Math.PI;
    ctx.beginPath(); ctx.moveTo(x,y); ctx.lineTo(x+Math.cos(a)*16, y+Math.sin(a)*16); ctx.stroke();
  }
  /* corridoi */
  function corridor(width, style){
    ctx.strokeStyle = style; ctx.lineWidth = width; ctx.lineCap = "round"; ctx.lineJoin = "round";
    L.corridors.forEach(function(c){
      var A = L.rooms[c[0]], B = L.rooms[c[1]];
      ctx.beginPath(); ctx.moveTo(A.cx,A.cy);
      ctx.lineTo(B.cx, A.cy); ctx.lineTo(B.cx, B.cy); ctx.stroke();
    });
  }
  corridor(104, ink);
  corridor(84, floor2);
  /* stanze */
  L.rooms.forEach(function(r){
    ctx.save();
    ctx.shadowColor = "rgba(50,36,18,.45)"; ctx.shadowBlur = 22; ctx.shadowOffsetY = 8;
    ctx.fillStyle = floor; rr(ctx,r.x,r.y,r.w,r.h,10); ctx.fill();
    ctx.restore();
    ctx.save();
    rr(ctx,r.x,r.y,r.w,r.h,10); ctx.clip();
    /* lastre del pavimento */
    ctx.strokeStyle = "rgba(120,92,52,.30)"; ctx.lineWidth = 1.6;
    for(var gx = r.x - (r.x % 50); gx < r.x + r.w; gx += 50){
      ctx.beginPath(); ctx.moveTo(gx,r.y); ctx.lineTo(gx,r.y+r.h); ctx.stroke();
    }
    for(var gy = r.y - (r.y % 50); gy < r.y + r.h; gy += 50){
      ctx.beginPath(); ctx.moveTo(r.x,gy); ctx.lineTo(r.x+r.w,gy); ctx.stroke();
    }
    /* macchie e crepe */
    r.features.forEach(function(f){
      if(f.t < .45){
        ctx.fillStyle = "rgba(140,110,64,.20)";
        ctx.beginPath(); ctx.ellipse(f.x,f.y,34*f.s,20*f.s,f.rot,0,Math.PI*2); ctx.fill();
      }else{
        ctx.strokeStyle = "rgba(90,68,40,.5)"; ctx.lineWidth = 1.8;
        ctx.beginPath(); ctx.moveTo(f.x,f.y);
        ctx.lineTo(f.x+Math.cos(f.rot)*44*f.s, f.y+Math.sin(f.rot)*44*f.s);
        ctx.lineTo(f.x+Math.cos(f.rot+.7)*70*f.s, f.y+Math.sin(f.rot+.7)*70*f.s);
        ctx.stroke();
      }
    });
    drawRoomKind(ctx, r, ink);
    /* pilastri */
    r.pillars.forEach(function(p){
      ctx.fillStyle = "#cbb083"; ctx.strokeStyle = ink; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(p[0],p[1],17,0,Math.PI*2); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.arc(p[0],p[1],8,0,Math.PI*2); ctx.stroke();
    });
    ctx.restore();
    /* muri */
    ctx.strokeStyle = ink; ctx.lineWidth = 13; rr(ctx,r.x,r.y,r.w,r.h,10); ctx.stroke();
    ctx.strokeStyle = "rgba(255,244,214,.5)"; ctx.lineWidth = 2.4; rr(ctx,r.x+9,r.y+9,r.w-18,r.h-18,7); ctx.stroke();
    /* nome della stanza */
    ctx.fillStyle = "rgba(74,56,38,.62)";
    ctx.font = "700 21px Cinzel, Georgia, serif"; ctx.textAlign = "center";
    try{ ctx.letterSpacing = "3px"; }catch(e){}
    ctx.fillText(r.label.toUpperCase(), r.cx, r.y + 34);
    try{ ctx.letterSpacing = "0px"; }catch(e){}
  });
  /* rosa dei venti */
  ctx.save(); ctx.translate(WORLD.w-78, 78);
  ctx.strokeStyle = "rgba(74,56,38,.75)"; ctx.fillStyle = "rgba(74,56,38,.75)"; ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.arc(0,0,34,0,Math.PI*2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(0,-30); ctx.lineTo(8,0); ctx.lineTo(0,30); ctx.lineTo(-8,0); ctx.closePath(); ctx.fill();
  ctx.font = "700 19px Cinzel, Georgia, serif"; ctx.textAlign = "center"; ctx.fillText("N",0,-42);
  ctx.restore();
}
function sarcophagus(ctx,x,y,rot,ink){
  ctx.save(); ctx.translate(x,y); ctx.rotate(rot);
  ctx.fillStyle = "#d3ba8a"; ctx.strokeStyle = ink; ctx.lineWidth = 4;
  rr(ctx,-52,-24,104,48,9); ctx.fill(); ctx.stroke();
  ctx.strokeStyle = "rgba(74,56,38,.65)"; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(-34,0); ctx.lineTo(34,0); ctx.moveTo(0,-13); ctx.lineTo(0,13); ctx.stroke();
  ctx.restore();
}
function brazier(ctx,x,y,r){
  var g = ctx.createRadialGradient(x,y,2,x,y,r*3.4);
  g.addColorStop(0,"rgba(255,176,66,.85)"); g.addColorStop(.45,"rgba(232,110,40,.38)"); g.addColorStop(1,"rgba(232,110,40,0)");
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x,y,r*3.4,0,Math.PI*2); ctx.fill();
  ctx.fillStyle = "#5a4030"; ctx.strokeStyle = "#3c2a1c"; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.arc(x,y,r,0,Math.PI*2); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#ffb042"; ctx.beginPath(); ctx.arc(x,y,r*.58,0,Math.PI*2); ctx.fill();
  ctx.fillStyle = "#ffe3a1"; ctx.beginPath(); ctx.arc(x,y,r*.3,0,Math.PI*2); ctx.fill();
}
function drawRoomKind(ctx, r, ink){
  var i, f;
  if(r.kind === "tombs"){
    for(i=0;i<Math.min(6,r.features.length);i++){
      f = r.features[i];
      sarcophagus(ctx, clamp(f.x,r.x+66,r.x+r.w-66), clamp(f.y,r.y+52,r.y+r.h-52),
                  (i%2? Math.PI/2 : 0) + (f.rot-.5)*.24, ink);
    }
  }else if(r.kind === "brazier"){
    brazier(ctx, r.cx, r.cy, 34);
    brazier(ctx, r.x+78, r.y+r.h-74, 20);
    brazier(ctx, r.x+r.w-78, r.y+r.h-74, 20);
    ctx.strokeStyle = "rgba(160,74,26,.55)"; ctx.lineWidth = 3.4;
    ctx.beginPath(); ctx.arc(r.cx, r.cy, 92, 0, Math.PI*2); ctx.stroke();
    ctx.beginPath(); ctx.arc(r.cx, r.cy, 76, 0, Math.PI*2); ctx.stroke();
  }else if(r.kind === "altar"){
    ctx.fillStyle = "#d3ba8a"; ctx.strokeStyle = ink; ctx.lineWidth = 4.5;
    rr(ctx, r.cx-110, r.y+62, 220, 58, 8); ctx.fill(); ctx.stroke();
    brazier(ctx, r.cx-150, r.y+92, 17); brazier(ctx, r.cx+150, r.y+92, 17);
    sarcophagus(ctx, r.cx, r.cy+58, 0, ink);
  }else if(r.kind === "stairs"){
    ctx.strokeStyle = "rgba(74,56,38,.7)"; ctx.lineWidth = 4;
    for(i=0;i<5;i++){
      var y = r.y + r.h - 26 - i*21;
      ctx.beginPath(); ctx.moveTo(r.cx-120+i*9, y); ctx.lineTo(r.cx+120-i*9, y); ctx.stroke();
    }
    brazier(ctx, r.x+70, r.y+78, 18); brazier(ctx, r.x+r.w-70, r.y+78, 18);
  }else if(r.kind === "bones"){
    ctx.strokeStyle = "rgba(240,230,205,.95)"; ctx.lineWidth = 5; ctx.lineCap = "round";
    r.features.forEach(function(f){
      ctx.beginPath();
      ctx.moveTo(f.x-Math.cos(f.rot)*20, f.y-Math.sin(f.rot)*20);
      ctx.lineTo(f.x+Math.cos(f.rot)*20, f.y+Math.sin(f.rot)*20); ctx.stroke();
      ctx.fillStyle = "rgba(240,230,205,.95)";
      ctx.beginPath(); ctx.arc(f.x+26*f.s, f.y+10, 9*f.s, 0, Math.PI*2); ctx.fill();
    });
  }else if(r.kind === "cell"){
    ctx.strokeStyle = ink; ctx.lineWidth = 5;
    for(i=0;i<7;i++){
      var x = r.x + 42 + i*((r.w-84)/6);
      ctx.beginPath(); ctx.moveTo(x, r.y+46); ctx.lineTo(x, r.y+r.h-40); ctx.stroke();
    }
    ctx.beginPath(); ctx.moveTo(r.x+34, r.cy); ctx.lineTo(r.x+r.w-34, r.cy); ctx.stroke();
  }
}

/* ================= MAPPA: vista, pan, zoom, pedine ================= */
var view = { scale:.5, ox:0, oy:0, fitted:false, userMoved:false };
var mapImg = null, mapImgSrc = "", mapImgFailedSrc = "";
var mapImgLoadingSrc = "", mapImgWaiters = [];
function worldSize(){ return { w: state.map.w || WORLD.w, h: state.map.h || WORLD.h }; }
/* Immagine mappa caricata una volta sola: le sincronizzazioni tra
   finestre non la ri-decodificano, e se la mappa non è visibile
   (finestra Schede, sezione a tutta finestra) il caricamento aspetta
   il ritorno alla Mappa. */
function loadMapImage(done, force){
  if(state.map.type !== "image" || !state.map.image){
    mapImg = null; mapImgSrc = ""; mapImgFailedSrc = "";
    if(done) done();
    return;
  }
  var src = state.map.image;
  if(mapImg && mapImgSrc === src){ if(done) done(); return; }
  if(mapImgFailedSrc === src){ if(done) done(); return; }
  if(!force && !isShown($("#mapPanel"))){ if(done) done(); return; }
  if(mapImgLoadingSrc === src){
    if(done) mapImgWaiters.push(done);
    return;
  }
  mapImgLoadingSrc = src;
  mapImgWaiters = done ? [done] : [];
  var img = new Image();
  img.onload = function(){
    if(mapImgLoadingSrc !== src) return;
    mapImgLoadingSrc = "";
    mapImg = img; mapImgSrc = src; mapImgFailedSrc = "";
    var waiters = mapImgWaiters; mapImgWaiters = [];
    waiters.forEach(function(fn){ fn(); });
    drawMap();
  };
  img.onerror = function(){
    if(mapImgLoadingSrc !== src) return;
    mapImgLoadingSrc = "";
    mapImg = null; mapImgSrc = ""; mapImgFailedSrc = src;
    var waiters = mapImgWaiters; mapImgWaiters = [];
    waiters.forEach(function(fn){ fn(); });
    drawMap();
  };
  img.src = src;
}
/* Fondale schizzo/foglio in cache: pan e zoom ridisegnano solo
   l'immagine pronta, non centinaia di tratti e ombre a ogni frame. */
var mapBaseCache = { key:"", canvas:null };
function drawCachedMapBase(ctx, type, seed, ws){
  var key = type + "|" + (seed || 0) + "|" + ws.w + "x" + ws.h;
  if(mapBaseCache.key !== key || !mapBaseCache.canvas){
    var scale = 1.5;
    var c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(ws.w * scale));
    c.height = Math.max(1, Math.round(ws.h * scale));
    var bctx = c.getContext("2d");
    bctx.scale(scale, scale);
    if(type === "blank") drawBlank(bctx, ws);
    else {
      bctx.save();
      bctx.scale(ws.w / WORLD.w, ws.h / WORLD.h);
      drawSketch(bctx, seed);
      bctx.restore();
    }
    mapBaseCache = { key:key, canvas:c };
  }
  ctx.drawImage(mapBaseCache.canvas, 0, 0, ws.w, ws.h);
}
function fitView(){
  var vp = $("#mapViewport"), ws = worldSize();
  var cw = vp.clientWidth, ch = vp.clientHeight;
  if(!cw || !ch) return;
  /* Viewport schiacciato (finestra bassissima): non rimpicciolire la
     mappa già inquadrata, si riadatta quando c'è di nuovo spazio. */
  if(view.fitted && (cw < 200 || ch < 160)) return;
  view.scale = clamp(Math.min(cw/ws.w, ch/ws.h) * .985, .06, 4);
  view.ox = (cw - ws.w*view.scale)/2;
  view.oy = (ch - ws.h*view.scale)/2;
  view.fitted = true;
  view.userMoved = false;
  positionTokens();
  drawMap();
}
function clampView(){
  var vp = $("#mapViewport"), ws = worldSize();
  var w = ws.w*view.scale, h = ws.h*view.scale, m = 90;
  view.ox = clamp(view.ox, -w + m, vp.clientWidth - m);
  view.oy = clamp(view.oy, -h + m, vp.clientHeight - m);
}
function zoomAt(cx, cy, factor){
  var ns = clamp(view.scale * factor, .06, 4);
  var k = ns / view.scale;
  view.ox = cx - (cx - view.ox) * k;
  view.oy = cy - (cy - view.oy) * k;
  view.scale = ns;
  view.userMoved = true;
  clampView(); scheduleDrawMap();
}
function panViewBy(dx, dy){
  view.ox += dx; view.oy += dy;
  view.userMoved = true;
  clampView(); positionTokens(); drawMap();
}
var drawMapQueued = false;
function scheduleDrawMap(){
  /* Pan/pinch/zoom a rotella: un solo ridisegno per frame; pedine e
     canvas si muovono insieme in drawMap, ancorati alla mappa. */
  if(drawMapQueued) return;
  drawMapQueued = true;
  requestAnimationFrame(function(){ drawMapQueued = false; drawMap(); });
}
function drawMap(){
  if(!isShown($("#mapPanel"))) return;
  var vp = $("#mapViewport"), canvas = $("#mapCanvas");
  var cw = vp.clientWidth, ch = vp.clientHeight;
  if(!cw || !ch) return;
  /* Le pedine si ancorano alla mappa PRIMA di disegnare il canvas:
     anche se un livello (nebbia, sagome, disegno) dovesse fallire,
     pedine, nomi, barre HP e condizioni seguono sempre pan e zoom. */
  positionTokens();
  var zl = $("#zoomLabel");
  if(zl) zl.textContent = Math.round(view.scale*100) + "%";
  var dpr = Math.min(window.devicePixelRatio || 1, 2);
  if(canvas.width !== Math.round(cw*dpr) || canvas.height !== Math.round(ch*dpr)){
    canvas.width = Math.round(cw*dpr); canvas.height = Math.round(ch*dpr);
  }
  var ctx = canvas.getContext("2d");
  ctx.setTransform(dpr,0,0,dpr,0,0);
  ctx.fillStyle = "#241c13"; ctx.fillRect(0,0,cw,ch);
  ctx.translate(view.ox, view.oy); ctx.scale(view.scale, view.scale);
  var ws = worldSize();
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,.55)"; ctx.shadowBlur = 34/view.scale; ctx.shadowOffsetY = 10/view.scale;
  ctx.fillStyle = "#c9ae7d"; ctx.fillRect(0,0,ws.w,ws.h);
  ctx.restore();
  if(state.map.type === "image" && mapImg){
    ctx.drawImage(mapImg, 0, 0, ws.w, ws.h);
  }else if(state.map.type === "image"){
    /* immagine in caricamento: fondale neutro, mai uno schizzo falso */
    ctx.fillStyle = "#c9ae7d"; ctx.fillRect(0, 0, ws.w, ws.h);
  }else{
    drawCachedMapBase(ctx, state.map.type, state.map.seed, ws);
  }
  drawDrawing(ctx, "floor", true);
  if(state.grid.on){
    var gs = state.grid.size;
    ctx.strokeStyle = "rgba(60,44,24,.34)"; ctx.lineWidth = 1.4/view.scale;
    ctx.beginPath();
    for(var x = gs; x < ws.w; x += gs){ ctx.moveTo(x,0); ctx.lineTo(x,ws.h); }
    for(var y = gs; y < ws.h; y += gs){ ctx.moveTo(0,y); ctx.lineTo(ws.w,y); }
    ctx.stroke();
  }
  drawDrawing(ctx, "top", true);
  if(typeof drawCombatLayers === "function") drawCombatLayers(ctx, false);
  ctx.strokeStyle = "rgba(40,28,16,.8)"; ctx.lineWidth = 3/view.scale;
  ctx.strokeRect(0,0,ws.w,ws.h);
}
function tokenSize(){
  var f = window.__braciereTokenScale || 1;
  return clamp(52*view.scale*f, 20, 96);
}
var tokenElsCache = null, tokenElsCacheSize = -1, tokenElsCacheSmall = null;
function positionTokens(){
  if(typeof v22PingReposition==="function") setTimeout(v22PingReposition,0);
  var layer = $("#tokenLayer");
  if(!layer || !isShown(layer)) return;
  var size = tokenSize();
  var ws = worldSize();
  /* Cache degli elementi pedina: durante drag/pan si aggiorna solo il
     transform, senza query DOM e scritture di stile ridondanti. */
  if(!tokenElsCache || tokenElsCache.length !== layer.childElementCount)
    tokenElsCache = $$(".token", layer);
  var sizeChanged = size !== tokenElsCacheSize;
  var small = view.scale < .34;
  var smallChanged = small !== tokenElsCacheSmall;
  tokenElsCacheSize = size; tokenElsCacheSmall = small;
  var byId = {};
  state.characters.forEach(function(c){ byId["char:" + c.id] = c; });
  state.creatures.forEach(function(c){ byId["creature:" + c.id] = c; });
  tokenElsCache.forEach(function(el){
    var kind = el.getAttribute("data-kind") || "char";
    var c = byId[kind + ":" + el.getAttribute("data-id")];
    if(!c) return;
    if(!c.token || !isFinite(c.token.x) || !isFinite(c.token.y))
      c.token = { x:ws.w/2, y:ws.h/2 };
    /* nessuna pedina persa fuori mappa in modo irrecuperabile */
    c.token.x = clamp(c.token.x, 24, Math.max(24, ws.w-24));
    c.token.y = clamp(c.token.y, 24, Math.max(24, ws.h-24));
    var sx = c.token.x*view.scale + view.ox;
    var sy = c.token.y*view.scale + view.oy;
    /* 2.1.0: il centro del disco è il punto mappa. Prima il translate
       usava metà disco ma l'elemento era largo quanto il nome: con
       nomi lunghi o zoom basso la pedina risultava spostata di
       lato rispetto alla sua posizione vera (e afferrabile male).
       Ora larghezza elemento = disco e centratura percentuale. */
    var tScale = clamp((c.token && c.token.scalePct) || 100, 40, 300);
    var tSize = Math.max(14, Math.round(size * tScale / 100));
    var tRot = ((c.token && c.token.rot) || 0) % 360;
    if(el._w !== tSize){ el._w = tSize; el.style.width = tSize + "px"; }
    el.style.transform = "translate(" + sx + "px," + sy + "px) " +
      "translate(-50%," + (-tSize/2) + "px)";
    var discEl = el._disc || $(".disc", el); el._disc = discEl;
    if(discEl){
      if(discEl._sz !== tSize){ discEl._sz = tSize;
        discEl.style.width = tSize + "px"; discEl.style.height = tSize + "px";
        discEl.style.fontSize = Math.round(tSize*.42) + "px"; }
      discEl.style.transform = "rotate(" + tRot + "deg)";
    }
    if(!sizeChanged && !smallChanged) return;
    if(!el._disc) el._disc = $(".disc", el);
    if(!el._tname) el._tname = $(".tname", el);
    if(!el._hpbar) el._hpbar = $(".hpbar", el);
    if(!el._badges) el._badges = $$(".tcond, .tconds, .tbadge", el);
    if(el._disc && sizeChanged){
      el._disc.style.width = size + "px"; el._disc.style.height = size + "px";
      el._disc.style.fontSize = Math.round(size*.42) + "px";
    }
    if(smallChanged){
      if(el._tname) el._tname.style.display = small ? "none" : "";
      el._badges.forEach(function(b){
        b.style.display = small ? "none" : "";
      });
    }
    if(sizeChanged && el._hpbar) el._hpbar.style.width = size + "px";
  });
}
function tokenHTML(kind, c){
  var pct = c.hpMax ? clamp(c.hp/c.hpMax*100,0,100) : 0;
  var inner = (kind === "char" && c.portrait && DATA_IMG_RE.test(c.portrait))
    ? '<img src="' + esc(c.portrait) + '" alt="">'
    : esc((c.name||"?").trim().charAt(0).toUpperCase());
  var selRef = typeof selectedTokenRef !== "undefined" ? selectedTokenRef : null;
  var isSel = selRef && selRef.kind === kind && selRef.id === c.id;
  if(kind === "char" && (!selRef || selRef.kind === "char"))
    isSel = c.id === state.selectedId;
  var badges = "";
  if(c.hp <= 0)
    badges += '<span class="tbadge">' + (kind === "char" ? "a terra" : "sconfitto") + "</span>";
  if(c.visible === false)
    badges += '<span class="tbadge hidden-badge">◌ nascosta ai giocatori</span>';
  return '<button type="button" class="token' + (isSel ? " selected" : "") +
    (c.visible === false ? " hidden-token" : "") +
    (c.hp <= 0 ? " defeated" : "") +
    '" data-kind="' + kind + '" data-id="' + esc(c.id) + '" style="--tc:' + esc(c.color) +
    '" aria-label="Pedina di ' + esc(c.name) + '">' +
    '<span class="disc">' + inner + "</span>" +
    '<span class="tok-handle tok-rot" data-rot-handle="1" title="Trascina per ruotare la pedina (R / Maiusc+R)" aria-hidden="true">↻</span>' +
    '<span class="tok-handle tok-resize" data-resize-handle="1" title="Trascina per ingrandire/ridurre (Alt+rotella)" aria-hidden="true">⤢</span>' +
    '<span class="tname">' + esc(kind === "creature" ? c.name : c.name.split(" ")[0]) + "</span>" +
    '<span class="hpbar"><i class="' + (pct<=30 ? "low" : pct<=60 ? "mid" : "") + '" style="width:' + pct + '%"></i></span>' +
    badges +
    (c.conditions && c.conditions.length
      ? '<span class="tconds" title="' + esc(c.conditions.join(", ")) + '">' +
        c.conditions.map(function(x){
          return '<span title="' + esc(x) + '">' + (CONDITION_ICONS[x] || "•") + "</span>";
        }).join("") + "</span>" : "") +
    "</button>";
}
function renderTokens(){
  if(!isShown($("#mapPanel"))) return;
  tokenElsCache = null; tokenElsCacheSize = -1; tokenElsCacheSmall = null;
  var layer = $("#tokenLayer");
  layer.innerHTML =
    state.characters.map(function(c){ return tokenHTML("char", c); }).join("") +
    state.creatures.map(function(c){ return tokenHTML("creature", c); }).join("");
  positionTokens();
  renderTokenChips();
  if(typeof renderTokenQuick === "function") renderTokenQuick();
}
function tokenChipHTML(kind, c){
  var inner = (kind === "char" && c.portrait && DATA_IMG_RE.test(c.portrait)) ? '<img src="' + esc(c.portrait) + '" alt="">'
    : esc((c.name||"?").trim().charAt(0).toUpperCase());
  var selRef = typeof selectedTokenRef !== "undefined" ? selectedTokenRef : null;
  var isSel = selRef && selRef.kind === kind && selRef.id === c.id;
  if(kind === "char" && (!selRef || selRef.kind === "char"))
    isSel = c.id === state.selectedId;
  return '<span class="tchip' + (isSel ? " selected" : "") +
    (c.visible === false ? " hidden-token" : "") +
    (c.hp <= 0 ? " defeated" : "") + '" style="--tc:' + esc(c.color) + '">' +
    '<span class="avatar">' + inner + "</span>" +
    '<button type="button" class="chip-name" data-chip-select="' + esc(c.id) +
    '" data-chip-kind="' + kind + '" title="Seleziona ' + esc(c.name) +
    '" aria-label="Seleziona ' + esc(c.name) + '">' +
    esc(kind === "creature" ? c.name : c.name.split(" ")[0]) +
    ' <span style="color:var(--muted);font-size:12px">' + c.hp + "/" + c.hpMax + "</span></button>" +
    (c.conditions && c.conditions.length
      ? ' <span class="tcond-txt">' + esc(c.conditions.join(", ")) + "</span>" : "") +
    '<button type="button" class="eye-btn" data-vis-kind="' + kind + '" data-vis-id="' + esc(c.id) +
    '" title="' + (c.visible === false ? "Mostra ai giocatori" : "Nascondi ai giocatori") +
    '" aria-label="' + (c.visible === false ? "Mostra " : "Nascondi ") + esc(c.name) +
    ' ai giocatori">' + (c.visible === false ? "◌" : "◉") + "</button>" +
    '<button type="button" class="center-btn" data-center-kind="' + kind + '" data-center="' + esc(c.id) + '" title="Piazza ' +
    esc(c.name) + ' al centro della vista" aria-label="Piazza ' + esc(c.name) + ' al centro della vista">' +
    '<svg class="ic"><use href="#i-cross"/></svg></button></span>';
}
function renderTokenChips(){
  var showBtn = $("#showHiddenBtn");
  if(showBtn){
    var hiddenCount = state.creatures.filter(function(c){
      return c.visible === false; }).length;
    showBtn.hidden = !hiddenCount;
    showBtn.textContent = "Mostra mostri nascosti (" + hiddenCount + ")";
  }
  $("#tokenChips").innerHTML =
    state.characters.map(function(c){ return tokenChipHTML("char", c); }).join("") +
    state.creatures.map(function(c){ return tokenChipHTML("creature", c); }).join("");
}
function viewCenterWorld(){
  var vp = $("#mapViewport");
  /* Mappa nascosta (sezione a tutta finestra, pannello staccato):
     il viewport misura 0 e il «centro» cadrebbe nell'angolo (0,0),
     con le pedine nuove piazzate fuori dalla stanza. In quel caso
     il centro è quello del mondo. */
  if(!vp.clientWidth || !vp.clientHeight){
    var ws = worldSize();
    return { x:ws.w/2, y:ws.h/2 };
  }
  return { x:(vp.clientWidth/2 - view.ox)/view.scale, y:(vp.clientHeight/2 - view.oy)/view.scale };
}
function placeAtCenter(c, dx, dy){
  var ctr = viewCenterWorld(), ws = worldSize();
  c.token.x = clamp(ctr.x + (dx||0), 30, ws.w-30);
  c.token.y = clamp(ctr.y + (dy||0), 30, ws.h-30);
}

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
