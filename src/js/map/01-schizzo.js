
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

