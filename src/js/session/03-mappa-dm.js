/* ---------- nebbia di guerra ----------
   4.3: la nebbia è per piano (floor.fog nella scena, coordinate locali
   del piano). state.fog è la proiezione canvas del piano attivo:
   projectActiveFloor/commitActiveFloor (01-tavolo) la convertono a
   ogni cambio piano/salvataggio, quindi qui si lavora in canvas. */
function activeFloorFog43(){
  if(typeof window !== "undefined" && window.__braciereActiveFloor){
    var info = window.__braciereActiveFloor();
    if(info && info.scene && typeof Scene43 !== "undefined"){
      var floor = Scene43.floorById(info.scene, info.floorId);
      if(floor) return { floorId:floor.id, floorName:floor.name, fog:floor.fog };
    }
  }
  return { floorId:"esterno", floorName:"Esterno", fog:state.fog };
}
function pointInShape(p, shape){
  if(shape.type === "cells"){
    var cell = shape.cell || 25;
    var row = Math.floor(p.y / cell), col = Math.floor(p.x / cell);
    return (shape.runs || []).some(function(r){
      return r[0] === row && col >= r[1] && col <= r[2];
    });
  }
  if(shape.type === "rect")
    return p.x >= shape.x && p.x <= shape.x + shape.w &&
           p.y >= shape.y && p.y <= shape.y + shape.h;
  return Math.hypot(p.x - shape.x, p.y - shape.y) <= shape.r;
}
function pointFogged(p, fog){
  fog = fog || state.fog;
  if(!fog || fog.mode !== "fog") return false;
  var fogged = true;
  (Array.isArray(fog.ops) ? fog.ops : []).forEach(function(op){
    if(op && op.shape && pointInShape(p, op.shape)) fogged = op.op === "hide";
  });
  return fogged;
}
var fogIds = typeof WeakMap !== "undefined" ? new WeakMap() : null;
var fogIdSeq = 0;
function fogCanvasFor(fog, ws){
  /* chiave per identità dell'oggetto nebbia + numero di operazioni:
     due nebbie diverse con stesse dimensioni/ultime ops non si
     scambiano il canvas; addFogOp invalida fogCache.key a ogni tratto */
  var fid = 0;
  if(fogIds){
    fid = fogIds.get(fog) || 0;
    if(!fid){ fid = ++fogIdSeq; fogIds.set(fog, fid); }
  }
  var key = ws.w + "x" + ws.h + "|" + fid + "|" + (fog.ops || []).length + "|" +
    JSON.stringify((fog.ops || []).slice(-3));
  if(fogCache.canvas && fogCache.key === key) return fogCache.canvas;
  var scale = Math.min(1, 1600 / Math.max(ws.w, ws.h));
  var c = document.createElement("canvas");
  c.width = Math.max(2, Math.round(ws.w * scale));
  c.height = Math.max(2, Math.round(ws.h * scale));
  var ctx = c.getContext("2d");
  ctx.scale(scale, scale);
  ctx.fillStyle = "#120d08";
  ctx.fillRect(0, 0, ws.w, ws.h);
  (fog.ops || []).forEach(function(op){
    var s = op.shape;
    ctx.globalCompositeOperation = op.op === "reveal" ? "destination-out" : "source-over";
    ctx.fillStyle = "#120d08";
    ctx.beginPath();
    if(s.type === "rect") ctx.rect(s.x, s.y, s.w, s.h);
    else if(s.type === "cells"){
      var cell = s.cell || 25;
      (s.runs || []).forEach(function(r){
        ctx.rect(r[1] * cell, r[0] * cell, (r[2] - r[1] + 1) * cell, cell);
      });
    }
    else ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
    ctx.fill();
  });
  ctx.globalCompositeOperation = "source-over";
  fogCache = { canvas:c, key:key };
  return c;
}
function drawFog(ctx, fog, ws, player){
  if(!fog || fog.mode !== "fog") return;
  ctx.save();
  ctx.globalAlpha = player ? 1 : .58;
  ctx.drawImage(fogCanvasFor(fog, ws), 0, 0, ws.w, ws.h);
  ctx.restore();
  if(!player){
    /* bordo della nebbia per il DM */
    ctx.save();
    ctx.strokeStyle = "rgba(217,108,44,.5)";
    ctx.lineWidth = 2.4 / Math.max(view.scale, .2);
    ctx.setLineDash([10 / Math.max(view.scale, .2), 8 / Math.max(view.scale, .2)]);
    ctx.strokeRect(4, 4, ws.w - 8, ws.h - 8);
    ctx.restore();
  }
}
var fogLimitWarnedAt = 0;
function addFogOp(op, shape){
  if(state.fog.mode !== "fog"){ state.fog = { mode:"fog", ops: [] }; }
  if(state.fog.ops.length >= 1500){
    if(Date.now() - fogLimitWarnedAt > 5000){
      fogLimitWarnedAt = Date.now();
      showGlobalToast("Limite della nebbia raggiunto (1500 pennellate): usa «Copri tutto» o «Rivela tutto» per ripartire pulito.", true);
    }
    return false;
  }
  state.fog.ops.push({ op:op, shape:shape });
  fogCache.key = "";
  return true;
}

/* ---------- 2.1.0: rivela/nascondi stanza intera ---------- */
var roomHover = null; /* {shape,label} anteprima sotto il puntatore */
function knownRooms(){
  var rooms = [];
  var objs = (state.drawing && state.drawing.objects) || [];
  var labels = objs.filter(function(o){ return o.type === "etichetta"; });
  objs.filter(function(o){ return o.type === "stanza"; }).forEach(function(o, i){
    var lab = labels.filter(function(l){
      return l.x >= o.x && l.x <= o.x + o.w && l.y >= o.y && l.y <= o.y + o.h;
    })[0];
    rooms.push({ x:o.x, y:o.y, w:o.w, h:o.h,
                 label: lab ? lab.text : "Stanza " + (i + 1), source:"editor" });
  });
  /* 4.3: stanze della scena sul piano attivo (coordinate canvas:
     interno traslato sull'impronta), con nome/struttura veri */
  if(typeof Scene43 !== "undefined" && state.scene &&
     typeof activeFloorId !== "undefined"){
    var off43 = (typeof floorOffset === "function")
      ? floorOffset(state.scene, activeFloorId) : { x:0, y:0 };
    Scene43.roomsOfFloor(state.scene, activeFloorId).forEach(function(r){
      rooms.push({ x:r.x + off43.x, y:r.y + off43.y, w:r.w, h:r.h,
                   label:r.room.name, source:"scena" });
    });
    /* edifici dall'esterno: rivela/nascondi l'impronta intera */
    if(activeFloorId === "esterno"){
      (state.scene.structures || []).forEach(function(st){
        rooms.push({ x:st.x, y:st.y, w:st.w, h:st.h,
                     label:st.name, source:"struttura" });
      });
    }
  }
  if(state.map && state.map.type === "sketch" &&
     typeof layoutFor === "function"){
    layoutFor(state.map.seed).rooms.forEach(function(r){
      rooms.push({ x:r.x, y:r.y, w:r.w, h:r.h, label:r.label,
                   source:"schizzo" });
    });
  }
  return rooms;
}
function roomAt(p){
  var rooms = knownRooms();
  for(var i = rooms.length - 1; i >= 0; i--){
    var r = rooms[i];
    if(p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h)
      return r;
  }
  return null;
}
/* Area chiusa da muri/porte su mappa senza stanze note: flood fill su
   griglia. Barriere: muri disegnati, perimetri delle stanze, porte
   chiuse. Porte aperte = passaggio. Se l'area tocca il bordo o è
   enorme non è una stanza: si torna null e si suggerisce il rettangolo. */
function floodRoomShape(p){
  var ws = worldSize();
  var cell = clamp(Math.round((state.grid.size || 50) / 2), 10, 40);
  while(ws.w / cell > 200 || ws.h / cell > 200) cell += 5;
  var cols = Math.ceil(ws.w / cell), rows = Math.ceil(ws.h / cell);
  var barrier = new Uint8Array(cols * rows);
  function markSegment(a, b, thick){
    var minx = Math.min(a[0], b[0]) - thick, maxx = Math.max(a[0], b[0]) + thick;
    var miny = Math.min(a[1], b[1]) - thick, maxy = Math.max(a[1], b[1]) + thick;
    var c0 = Math.max(0, Math.floor(minx / cell)), c1 = Math.min(cols - 1, Math.floor(maxx / cell));
    var r0 = Math.max(0, Math.floor(miny / cell)), r1 = Math.min(rows - 1, Math.floor(maxy / cell));
    for(var r = r0; r <= r1; r++) for(var c = c0; c <= c1; c++){
      var ctr = { x:(c + .5) * cell, y:(r + .5) * cell };
      if(distToSegment(ctr, a, b) <= thick) barrier[r * cols + c] = 1;
    }
  }
  var objs = (state.drawing && state.drawing.objects) || [];
  var hasBarrier = false;
  objs.forEach(function(o){
    if(o.type === "muro" && o.points && o.points.length > 1){
      hasBarrier = true;
      for(var i = 0; i < o.points.length - 1; i++)
        markSegment(o.points[i], o.points[i + 1], (o.width || 12) / 2 + cell * .45);
    }else if(o.type === "stanza"){
      hasBarrier = true;
      var t = cell * .55;
      markSegment([o.x, o.y], [o.x + o.w, o.y], t);
      markSegment([o.x + o.w, o.y], [o.x + o.w, o.y + o.h], t);
      markSegment([o.x + o.w, o.y + o.h], [o.x, o.y + o.h], t);
      markSegment([o.x, o.y + o.h], [o.x, o.y], t);
    }
  });
  objs.filter(function(o){ return o.type === "porta"; }).forEach(function(o){
    var half = (o.size || 50) / 2;
    if(o.open){
      /* porta aperta: libera il passaggio nelle barriere */
      var c0 = Math.max(0, Math.floor((o.x - half) / cell));
      var c1 = Math.min(cols - 1, Math.floor((o.x + half) / cell));
      var r0 = Math.max(0, Math.floor((o.y - half) / cell));
      var r1 = Math.min(rows - 1, Math.floor((o.y + half) / cell));
      for(var r = r0; r <= r1; r++) for(var c = c0; c <= c1; c++)
        if(Math.hypot((c + .5) * cell - o.x, (r + .5) * cell - o.y) <= half)
          barrier[r * cols + c] = 0;
    }else{
      hasBarrier = true;
      if(o.dir === "v") markSegment([o.x, o.y - half], [o.x, o.y + half], cell * .55);
      else markSegment([o.x - half, o.y], [o.x + half, o.y], cell * .55);
    }
  });
  if(!hasBarrier) return null;
  var sc = clamp(Math.floor(p.x / cell), 0, cols - 1);
  var sr = clamp(Math.floor(p.y / cell), 0, rows - 1);
  if(barrier[sr * cols + sc]){
    var found = null;
    for(var rad = 1; rad <= 3 && !found; rad++)
      for(var dr = -rad; dr <= rad && !found; dr++)
        for(var dc = -rad; dc <= rad; dc++){
          var rr2 = sr + dr, cc2 = sc + dc;
          if(rr2 >= 0 && cc2 >= 0 && rr2 < rows && cc2 < cols &&
             !barrier[rr2 * cols + cc2]){ found = [rr2, cc2]; break; }
        }
    if(!found) return null;
    sr = found[0]; sc = found[1];
  }
  var seen = new Uint8Array(cols * rows);
  var queue = [[sr, sc]]; seen[sr * cols + sc] = 1;
  var count = 0, touchesBorder = false;
  while(queue.length){
    var cur = queue.pop(), r = cur[0], c = cur[1];
    count++;
    if(r === 0 || c === 0 || r === rows - 1 || c === cols - 1)
      touchesBorder = true;
    [[1,0],[-1,0],[0,1],[0,-1]].forEach(function(d){
      var nr = r + d[0], nc = c + d[1];
      if(nr < 0 || nc < 0 || nr >= rows || nc >= cols) return;
      var idx = nr * cols + nc;
      if(seen[idx] || barrier[idx]) return;
      seen[idx] = 1; queue.push([nr, nc]);
    });
  }
  if(touchesBorder || count > cols * rows * .55 || count < 4) return null;
  var runs = [];
  for(var r2 = 0; r2 < rows; r2++){
    var start = -1;
    for(var c2 = 0; c2 <= cols; c2++){
      var on = c2 < cols && seen[r2 * cols + c2];
      if(on && start < 0) start = c2;
      if(!on && start >= 0){ runs.push([r2, start, c2 - 1]); start = -1; }
    }
  }
  return { type:"cells", cell:cell, runs:runs };
}
function roomShapeAt(p){
  var room = roomAt(p);
  if(room) return { label: room.label,
                    shape: { type:"rect", x:room.x, y:room.y, w:room.w, h:room.h },
                    room: room };
  var shape = floodRoomShape(p);
  if(shape) return { label: "Area chiusa", shape: shape, room: null };
  return null;
}
function applyRoomFog(op, found){
  if(state.fog.mode !== "fog") state.fog = { mode:"fog", ops: [] };
  if(!addFogOp(op, found.shape)){
    showGlobalToast("Nebbia al limite (1500 pennellate): «" + found.label +
      "» non è stata " + (op === "reveal" ? "rivelata" : "nascosta") +
      ". Usa «Copri tutto» o «Rivela tutto» per ripartire pulito.", true);
    return;
  }
  /* porte sul perimetro: coerenti con la stanza (mai oltre una
     porta chiusa: si rivela solo il varco della porta stessa) */
  if(found.room){
    var r = found.room;
    ((state.drawing && state.drawing.objects) || [])
      .filter(function(o){ return o.type === "porta"; })
      .forEach(function(o){
        var onBorder =
          o.x >= r.x - 30 && o.x <= r.x + r.w + 30 &&
          o.y >= r.y - 30 && o.y <= r.y + r.h + 30 &&
          (Math.abs(o.x - r.x) <= 30 || Math.abs(o.x - (r.x + r.w)) <= 30 ||
           Math.abs(o.y - r.y) <= 30 || Math.abs(o.y - (r.y + r.h)) <= 30);
        if(onBorder){
          var half = (o.size || 50) / 2;
          addFogOp(op, { type:"rect", x:o.x - half, y:o.y - half,
                         w:o.size || 50, h:o.size || 50 });
        }
      });
  }
  fogCache.key = "";
  save(); drawMap(); renderTokens();
  if(typeof publishPlayerSnapshot === "function") publishPlayerSnapshot(true);
  renderRoomList();
  showGlobalToast(op === "reveal"
    ? "«" + found.label + "» rivelata ai giocatori."
    : "«" + found.label + "» nascosta ai giocatori.");
}
function roomFogState(r){
  var pts = [
    { x:r.x + r.w / 2, y:r.y + r.h / 2 },
    { x:r.x + 20, y:r.y + 20 }, { x:r.x + r.w - 20, y:r.y + 20 },
    { x:r.x + 20, y:r.y + r.h - 20 }, { x:r.x + r.w - 20, y:r.y + r.h - 20 }
  ];
  var fogged = pts.filter(function(p){ return pointFogged(p); }).length;
  if(state.fog.mode !== "fog" || fogged === 0) return "rivelata";
  if(fogged === pts.length) return "nascosta";
  return "parziale";
}
function renderRoomList(){
  var list = $("#roomList");
  if(!list) return;
  var rooms = knownRooms();
  if(!rooms.length){
    list.innerHTML = '<p class="dice-hint" style="margin:0">Nessuna stanza nota su questa mappa. Disegna stanze con l\'editor, oppure usa «Rivela stanza» su un\'area chiusa da muri e porte; in alternativa rettangolo o pennello.</p>';
    return;
  }
  list.innerHTML = rooms.map(function(r, i){
    return '<div class="room-item"><span class="nm">' + esc(r.label) +
      '</span><span class="st">' + roomFogState(r) + '</span>' +
      '<button type="button" class="btn small" data-room-reveal="' + i + '">Rivela</button>' +
      '<button type="button" class="btn small" data-room-hide="' + i + '">Nascondi</button></div>';
  }).join("");
}
window.__braciereRoomHover = function(e){
  if(typeof toolMode === "undefined" ||
     (toolMode !== "nebbia-stanza-rivela" && toolMode !== "nebbia-stanza-nascondi")){
    if(roomHover){ roomHover = null; drawMap(); }
    return;
  }
  var p = clampWorld(screenToWorld(e));
  var key = Math.round(p.x / 25) + ":" + Math.round(p.y / 25) + ":" +
    state.drawing.objects.length + ":" + (state.map.seed || "");
  if(roomHover && roomHover.key === key) return;
  var found = roomShapeAt(p);
  roomHover = found ? { key:key, shape:found.shape, label:found.label } : null;
  var vp = $("#mapViewport");
  if(vp) vp.style.cursor = found ? "pointer" : "crosshair";
  drawMap();
};

/* ---------- sagome area ---------- */
var TEMPLATE_LABELS = { cerchio:"Cerchio", cono:"Cono", linea:"Linea", quadrato:"Quadrato" };
function drawTemplateShape(ctx, t, gridSize){
  var s = t.size * gridSize;
  ctx.save();
  ctx.translate(t.x, t.y);
  ctx.rotate((t.angle || 0) * Math.PI / 180);
  ctx.fillStyle = "rgba(217,108,44,.30)";
  ctx.strokeStyle = "rgba(180,77,24,.95)";
  ctx.lineWidth = 3;
  ctx.beginPath();
  if(t.kind === "cerchio") ctx.arc(0, 0, s, 0, Math.PI * 2);
  else if(t.kind === "quadrato") ctx.rect(-s/2, -s/2, s, s);
  else if(t.kind === "cono"){
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, s, -Math.PI/6, Math.PI/6);
    ctx.closePath();
  }else{ /* linea: larga un quadretto, lunga size quadretti */
    ctx.rect(0, -gridSize/2, s, gridSize);
  }
  ctx.fill(); ctx.stroke();
  ctx.fillStyle = "rgba(180,77,24,.95)";
  ctx.beginPath(); ctx.arc(0, 0, 6, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}
function drawTemplates(ctx, templates, gridSize){
  (templates || []).forEach(function(t){ drawTemplateShape(ctx, t, gridSize); });
  var sel = (templates || []).filter(function(t){ return t.id === selectedTemplateId; })[0];
  if(sel && templates === state.templates){
    ctx.save();
    ctx.strokeStyle = "#fff7ea";
    ctx.lineWidth = 2.4 / Math.max(view.scale, .2);
    ctx.setLineDash([8 / Math.max(view.scale, .2), 6 / Math.max(view.scale, .2)]);
    ctx.beginPath();
    ctx.arc(sel.x, sel.y, sel.size * gridSize + 10, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}
function templateHit(p){
  var g = state.grid.size;
  for(var i = state.templates.length - 1; i >= 0; i--){
    var t = state.templates[i], s = t.size * g;
    var a = (t.angle || 0) * Math.PI / 180;
    var dx = p.x - t.x, dy = p.y - t.y;
    /* coordinate locali ruotate: test geometrico per forma */
    var lx = dx * Math.cos(a) + dy * Math.sin(a);
    var ly = -dx * Math.sin(a) + dy * Math.cos(a);
    var tol = g * .35;
    if(t.kind === "cerchio"){
      if(Math.hypot(dx, dy) <= Math.max(s, tol)) return t;
    }else if(t.kind === "quadrato"){
      if(Math.abs(lx) <= s/2 + tol && Math.abs(ly) <= s/2 + tol) return t;
    }else if(t.kind === "cono"){
      var dist = Math.hypot(dx, dy);
      if(dist <= tol) return t;
      if(lx > 0 && dist <= s + tol &&
         Math.abs(Math.atan2(ly, lx)) <= Math.PI/6 + tol/Math.max(dist,1))
        return t;
    }else{ /* linea */
      if(lx >= -tol && lx <= s + tol && Math.abs(ly) <= g/2 + tol) return t;
    }
  }
  return null;
}
function placeTemplate(kind){
  if(capReached(state.templates, CAPS.templates, "sagome")) return;
  var ctr = viewCenterWorld(), ws = worldSize();
  var t = { id:uid(), kind:kind,
            x:clamp(ctr.x, 40, ws.w - 40), y:clamp(ctr.y, 40, ws.h - 40),
            size: kind === "linea" ? 6 : 3, angle:0 };
  state.templates.push(t);
  selectedTemplateId = t.id;
  save(); drawMap(); updateTemplateRow();
}
function selectedTemplate(){
  return state.templates.filter(function(t){ return t.id === selectedTemplateId; })[0] || null;
}
function updateTemplateRow(){
  var row = $("#templateRow"), t = selectedTemplate();
  if(!row) return;
  row.hidden = !t;
  if(t){
    $("#templateLbl").textContent = TEMPLATE_LABELS[t.kind] + " · " + t.size +
      " quadretti · " + Math.round(t.angle || 0) + "°";
    var inp = $("#templateSize");
    if(document.activeElement !== inp) inp.value = t.size;
  }
}

/* ---------- spilli DM e righello ---------- */
function drawDmPins(ctx){
  state.dmPins.forEach(function(pin){
    ctx.save();
    ctx.translate(pin.x, pin.y);
    ctx.fillStyle = "#b3352b";
    ctx.strokeStyle = "#fff7ea"; ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(-13, -20, -11, -30);
    ctx.arc(0, -30, 11, Math.PI, 0);
    ctx.quadraticCurveTo(13, -20, 0, 0);
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = "#fff7ea";
    ctx.beginPath(); ctx.arc(0, -30, 4.4, 0, Math.PI * 2); ctx.fill();
    if(pin.text){
      ctx.font = "700 19px Public Sans, sans-serif";
      var w = Math.min(340, ctx.measureText(pin.text).width + 22);
      ctx.fillStyle = "rgba(36,26,16,.9)";
      rr(ctx, 14, -46, w, 34, 9); ctx.fill();
      ctx.strokeStyle = "rgba(216,196,156,.7)"; ctx.lineWidth = 1.8;
      rr(ctx, 14, -46, w, 34, 9); ctx.stroke();
      ctx.fillStyle = "#f6e8cb"; ctx.textAlign = "left"; ctx.textBaseline = "middle";
      ctx.fillText(pin.text, 25, -28, w - 20);
    }
    ctx.restore();
  });
}
function fmtDist(squares){
  var m = squares * 1.5, ft = squares * 5;
  var main = state.unit === "ft"
    ? (Math.round(ft * 10) / 10).toLocaleString("it-IT") + " ft"
    : (Math.round(m * 10) / 10).toLocaleString("it-IT") + " m";
  var other = state.unit === "ft"
    ? (Math.round(m * 10) / 10).toLocaleString("it-IT") + " m"
    : (Math.round(ft * 10) / 10).toLocaleString("it-IT") + " ft";
  return main + " (" + other + ")";
}
function rulerTotalSquares(){
  var pts = ruler.points.slice();
  if(ruler.preview && !ruler.done) pts.push(ruler.preview);
  var total = 0;
  for(var i = 1; i < pts.length; i++)
    total += Math.hypot(pts[i].x - pts[i-1].x, pts[i].y - pts[i-1].y) / state.grid.size;
  return total;
}
function updateRulerReadout(){
  var el = $("#rulerReadout");
  if(!el) return;
  if(!ruler.points.length){ el.hidden = true; return; }
  var sq = rulerTotalSquares();
  el.hidden = false;
  el.innerHTML = fmtDist(sq) + " · " +
    (Math.round(sq * 10) / 10).toLocaleString("it-IT") + " quadretti" +
    "<small>" + (ruler.done
      ? "Misura finita: tocca la mappa per ricominciare, Esc per cancellare."
      : "Tocca per aggiungere un punto, doppio tocco per finire, Esc per cancellare.") + "</small>";
}
function drawRuler(ctx){
  var pts = ruler.points.slice();
  if(ruler.preview && !ruler.done && pts.length) pts.push(ruler.preview);
  if(!pts.length) return;
  ctx.save();
  ctx.strokeStyle = "#d96c2c";
  ctx.fillStyle = "#d96c2c";
  ctx.lineWidth = 3.4 / Math.max(view.scale, .25);
  ctx.setLineDash([11 / Math.max(view.scale, .25), 7 / Math.max(view.scale, .25)]);
  ctx.beginPath();
  pts.forEach(function(p, i){ if(i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y); });
  ctx.stroke();
  ctx.setLineDash([]);
  pts.forEach(function(p){
    ctx.beginPath(); ctx.arc(p.x, p.y, 7 / Math.max(view.scale, .25), 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#fff7ea"; ctx.lineWidth = 2 / Math.max(view.scale, .25); ctx.stroke();
    ctx.strokeStyle = "#d96c2c";
  });
  ctx.font = "800 " + Math.round(17 / Math.max(view.scale, .3)) + "px Public Sans, sans-serif";
  ctx.textAlign = "center";
  for(var i = 1; i < pts.length; i++){
    var sq = Math.hypot(pts[i].x - pts[i-1].x, pts[i].y - pts[i-1].y) / state.grid.size;
    var mx = (pts[i].x + pts[i-1].x) / 2, my = (pts[i].y + pts[i-1].y) / 2 - 12;
    var txt = fmtDist(sq);
    var w = ctx.measureText(txt).width + 16;
    ctx.fillStyle = "rgba(36,26,16,.88)";
    rr(ctx, mx - w/2, my - 15, w, 30, 8); ctx.fill();
    ctx.fillStyle = "#f6e8cb"; ctx.textBaseline = "middle";
    ctx.fillText(txt, mx, my + 1);
  }
  ctx.restore();
}

/* ---------- livelli extra sulla mappa del DM ---------- */
var fogRectPreview = null;
function drawCombatLayers(ctx, player){
  var ws = worldSize();
  drawFog(ctx, state.fog, ws, player);
  if(!player && roomHover && typeof toolMode !== "undefined" &&
     toolMode.indexOf("nebbia-stanza") === 0){
    ctx.save();
    ctx.fillStyle = toolMode === "nebbia-stanza-rivela"
      ? "rgba(255,217,168,.30)" : "rgba(20,12,6,.42)";
    ctx.strokeStyle = "#ffd9a8";
    ctx.lineWidth = 3 / Math.max(view.scale, .2);
    var hs = roomHover.shape;
    ctx.beginPath();
    if(hs.type === "rect") ctx.rect(hs.x, hs.y, hs.w, hs.h);
    else if(hs.type === "cells"){
      (hs.runs || []).forEach(function(r){
        ctx.rect(r[1] * hs.cell, r[0] * hs.cell,
                 (r[2] - r[1] + 1) * hs.cell, hs.cell);
      });
    }
    ctx.fill(); ctx.stroke();
    ctx.restore();
  }
  drawTemplates(ctx, state.templates, state.grid.size);
  if(!player){
    drawDmPins(ctx);
    drawRuler(ctx);
    if(fogRectPreview){
      ctx.save();
      ctx.fillStyle = "rgba(217,108,44,.28)";
      ctx.strokeStyle = "#d96c2c"; ctx.lineWidth = 2.6 / Math.max(view.scale, .2);
      ctx.fillRect(fogRectPreview.x, fogRectPreview.y, fogRectPreview.w, fogRectPreview.h);
      ctx.strokeRect(fogRectPreview.x, fogRectPreview.y, fogRectPreview.w, fogRectPreview.h);
      ctx.restore();
    }
  }
}

/* ---------- strumenti mappa: modalità e puntatore ---------- */
var TOOL_LABELS = {
  muovi:"Muovi", righello:"Righello", "nebbia-rivela":"Nebbia: rivela",
  "nebbia-nascondi":"Nebbia: nascondi", "nebbia-rettangolo":"Nebbia: rettangolo",
  "nebbia-stanza-rivela":"Nebbia: rivela stanza (un clic)",
  "nebbia-stanza-nascondi":"Nebbia: nascondi stanza (un clic)",
  spillo:"Spillo DM", sagoma:"Sagome"
, ping:"Ping ai giocatori" };
function setToolMode(mode){
  toolMode = mode;
  if(mode.indexOf("nebbia") === 0 && state.fog.mode !== "fog"){
    state.fog = { mode:"fog", ops: [] };
    fogCache.key = "";
    save(); drawMap(); renderTokens();
  }
  $$("[data-map-tool]").forEach(function(b){
    b.setAttribute("aria-pressed",
      b.getAttribute("data-map-tool") === mode ? "true" : "false");
  });
  var vp = $("#mapViewport");
  if(vp) vp.style.cursor = mode === "muovi" ? "" : "crosshair";
  var hint = $(".map-hint");
  if(hint && !editor.on){
    hint.textContent = mode === "muovi"
      ? "Trascina per spostarti · Ctrl+rotella o pinch per lo zoom · rotella per scorrere · trascina le pedine · tocca una porta per aprirla"
      : "Strumento: " + TOOL_LABELS[mode] + " · Esc per tornare a Muovi";
  }
}
var toolDrag = null;
var pendingDoorTap = null;
var pendingStairsTap = null;
var pinEdit = null; /* {id|null, x, y} */
function openPinRow(pin, point){
  pinEdit = pin ? { id:pin.id, x:pin.x, y:pin.y }
                : { id:null, x:point.x, y:point.y };
  $("#pinRow").hidden = false;
  $("#pinInput").value = pin ? pin.text : "";
  $("#pinDeleteBtn").hidden = !pin;
  $("#pinInput").focus();
}
function closePinRow(){ pinEdit = null; $("#pinRow").hidden = true; }
function mapToolPointerDown(e){
  if(editor.on) return false;
  if(typeof v22DmPingPointerDown === "function" && v22DmPingPointerDown(e)){
    toolDrag = { kind:"none" }; return true;
  }
  var p = clampWorld(screenToWorld(e));
  if(toolMode === "righello"){
    if(ruler.done){ ruler = { points: [], preview: null, done: false }; }
    ruler.points.push(p);
    ruler.preview = p;
    drawMap(); updateRulerReadout();
    toolDrag = { kind:"righello" };
    return true;
  }
  if(toolMode === "nebbia-rivela" || toolMode === "nebbia-nascondi"){
    var op = toolMode === "nebbia-rivela" ? "reveal" : "hide";
    toolDrag = { kind:"fog-brush", op:op, last:p };
    addFogOp(op, { type:"circle", x:p.x, y:p.y, r:state.grid.size * .85 });
    drawMap(); positionTokens();
    return true;
  }
  if(toolMode === "nebbia-stanza-rivela" ||
     toolMode === "nebbia-stanza-nascondi"){
    var op2 = toolMode === "nebbia-stanza-rivela" ? "reveal" : "hide";
    var found = roomShapeAt(p);
    if(found) applyRoomFog(op2, found);
    else showGlobalToast(
      "Qui non trovo una stanza né un'area chiusa da muri e porte: " +
      "usa il rettangolo o il pennello, oppure disegna la stanza con l'editor.", true);
    toolDrag = { kind:"none" };
    return true;
  }
  if(toolMode === "nebbia-rettangolo"){
    toolDrag = { kind:"fog-rect", start:p };
    fogRectPreview = { x:p.x, y:p.y, w:0, h:0 };
    drawMap();
    return true;
  }
  if(toolMode === "spillo"){
    var near = state.dmPins.filter(function(pin){
      return Math.hypot(pin.x - p.x, pin.y - p.y) < 42 / Math.max(view.scale, .3);
    })[0];
    openPinRow(near || null, p);
    toolDrag = { kind:"none" };
    return true;
  }
  if(toolMode === "sagoma" || toolMode === "muovi"){
    /* In modalità Muovi le sagome non bloccano il pan: si spostano
       solo con lo strumento Sagome. */
    var t = toolMode === "sagoma" ? templateHit(p) : null;
    if(t){
      selectedTemplateId = t.id;
      toolDrag = { kind:"template", t:t, dx:t.x - p.x, dy:t.y - p.y, moved:false };
      drawMap(); updateTemplateRow();
      return true;
    }
    if(toolMode === "muovi"){
      /* porta: un tocco (senza trascinare) la apre o la chiude;
         se invece trascini, la mappa si sposta come sempre */
      var door = state.drawing.objects.filter(function(o){
        return o.type === "porta";
      }).map(function(o){ return { o:o, d:doorHitDistance(o,p) }; })
        .filter(function(x){
          return x.d <= Math.max(18,(x.o.size||50)*.34);
        }).sort(function(a,b){ return a.d-b.d; })
        .map(function(x){ return x.o; })[0];
      if(door && !e.target.closest(".token")){
        /* 4.3: porta-portale verso un altro piano (ingresso edificio,
           uscita, segreta): un tocco la attraversa, non la apre/chiude */
        if(door.portal && door.portal.toFloorId &&
           typeof activeFloorId !== "undefined" &&
           door.portal.toFloorId !== activeFloorId)
          pendingStairsTap = door;
        else pendingDoorTap = door;
      }
      /* 4.2/4.3: scala o portale — un tocco passa al piano collegato */
      var stairs = state.drawing.objects.filter(function(o){
        return (o.type === "oggetto" && o.kind === "scala" && o.link) ||
               (o.portal && o.portal.kind !== "porta") ||
               (o.portal && o.portal.toMapId);
      }).filter(function(o){
        return Math.hypot(o.x - p.x, o.y - p.y) <=
          Math.max(30, (o.size || 50) * 0.55);
      }).sort(function(a, b){
        return Math.hypot(a.x - p.x, a.y - p.y) -
               Math.hypot(b.x - p.x, b.y - p.y);
      })[0];
      if(stairs && !e.target.closest(".token")) pendingStairsTap = stairs;
    }
    if(toolMode === "sagoma"){
      selectedTemplateId = null;
      drawMap(); updateTemplateRow();
      toolDrag = { kind:"none" };
      return true;
    }
  }
  return false;
}
function mapToolPointerMove(e){
  if(!toolDrag) return false;
  var p = clampWorld(screenToWorld(e));
  if(toolDrag.kind === "righello"){
    ruler.preview = p;
    drawMap(); updateRulerReadout();
  }else if(toolDrag.kind === "fog-brush"){
    var spacing = state.grid.size * .42;
    if(Math.hypot(p.x - toolDrag.last.x, p.y - toolDrag.last.y) >= spacing){
      toolDrag.last = p;
      addFogOp(toolDrag.op, { type:"circle", x:p.x, y:p.y, r:state.grid.size * .85 });
      drawMap(); positionTokens();
    }
  }else if(toolDrag.kind === "fog-rect"){
    var s = toolDrag.start;
    fogRectPreview = { x:Math.min(s.x, p.x), y:Math.min(s.y, p.y),
                       w:Math.abs(p.x - s.x), h:Math.abs(p.y - s.y) };
    drawMap();
  }else if(toolDrag.kind === "template"){
    var ws = worldSize();
    toolDrag.t.x = clamp(p.x + toolDrag.dx, 0, ws.w);
    toolDrag.t.y = clamp(p.y + toolDrag.dy, 0, ws.h);
    toolDrag.moved = true;
    drawMap();
  }
  return true;
}
function mapToolPointerUp(e){
  if(!toolDrag) return false;
  var d = toolDrag; toolDrag = null;
  if(d.kind === "fog-brush"){ save(); renderTokens(); }
  else if(d.kind === "fog-rect"){
    if(fogRectPreview && fogRectPreview.w > 8 && fogRectPreview.h > 8){
      addFogOp("reveal", { type:"rect", x:fogRectPreview.x, y:fogRectPreview.y,
                           w:fogRectPreview.w, h:fogRectPreview.h });
    }
    fogRectPreview = null;
    save(); drawMap(); renderTokens();
  }
  else if(d.kind === "template" && d.moved) save();
  return true;
}

