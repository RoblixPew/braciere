/* ================= EDITOR DI MAPPE ================= */
var TOOL_HINTS = {
  mano: "<b>Mano:</b> trascina per spostare la vista. Ctrl+rotella o pinch per lo zoom; rotella normale per scorrere.",
  seleziona: "<b>Seleziona:</b> tocca un elemento e trascinalo. Le porte si agganciano ai muri; con una porta scelta puoi aprirla, ruotarla o eliminarla dai pulsanti qui sopra.",
  stanza: "<b>Stanza:</b> trascina per disegnare il rettangolo della stanza. Un semplice tocco piazza una stanza pronta.",
  corridoio: "<b>Corridoio:</b> trascina lungo il percorso: il corridoio segue la griglia, largo un quadretto.",
  muro: "<b>Muro:</b> trascina per tracciare un muro o una parete divisoria.",
  porta: "<b>Porta:</b> avvicinati a un muro: la porta si aggancia da sola e si orienta col muro (cerchio verde). Clicca per piazzarla; trascina per farla scorrere lungo il muro. Senza muro vicino resta libera (cerchio arancione).",
  oggetto: "<b>Oggetto:</b> scegli il tipo qui sopra, poi tocca la mappa per piazzarlo.",
  etichetta: "<b>Etichetta:</b> tocca la mappa e scrivi il nome della stanza o un avviso. Con «Solo DM» l'etichetta resta segreta e i giocatori non la vedono.",
  gomma: "<b>Gomma:</b> tocca o trascina sugli elementi da cancellare. Annulla ripristina tutto."
};
var editorDrag = null;
function drawingSnapshot(){ return JSON.stringify(state.drawing.objects); }
function pushUndoSnapshot(snap){
  editor.undo.push(snap);
  if(editor.undo.length > 60) editor.undo.shift();
  editor.redo = [];
  updateEditUI();
}
function pushUndo(){ pushUndoSnapshot(drawingSnapshot()); }
function restoreDrawing(snap){
  state.drawing = sanitizeDrawing({ objects: JSON.parse(snap) });
  editor.selectedId = null; editor.preview = null;
  save(); drawMap(); updateEditUI();
}
function undoDrawing(){
  if(!editor.undo.length) return;
  editor.redo.push(drawingSnapshot());
  restoreDrawing(editor.undo.pop());
}
function redoDrawing(){
  if(!editor.redo.length) return;
  editor.undo.push(drawingSnapshot());
  restoreDrawing(editor.redo.pop());
}
function setTool(tool){
  editor.tool = tool;
  if(tool !== "porta" && editor.preview && editor.preview.type === "porta")
    editor.preview = null;
  if(tool !== "etichetta") hideLabelRow();
  updateEditUI();
}
function updateEditUI(){
  var bar = $("#editBar");
  if(!bar) return;
  bar.hidden = !editor.on;
  document.body.classList.toggle("editing", editor.on);
  $("#editMapBtn").setAttribute("aria-pressed", editor.on ? "true" : "false");
  $$("[data-tool]").forEach(function(b){
    b.setAttribute("aria-pressed", b.getAttribute("data-tool") === editor.tool ? "true" : "false");
  });
  $$("[data-object-kind]").forEach(function(b){
    b.setAttribute("aria-pressed", b.getAttribute("data-object-kind") === editor.objectKind ? "true" : "false");
  });
  $("#objectKinds").hidden = !(editor.on && editor.tool === "oggetto");
  var secUndo = window.__braciereSectionUndoState
    ? window.__braciereSectionUndoState("mappa") : null;
  $("#undoBtn").disabled = secUndo ? !secUndo.undo : !editor.undo.length;
  $("#redoBtn").disabled = secUndo ? !secUndo.redo : !editor.redo.length;
  $("#deleteSelBtn").disabled = !editor.selectedId;
  var selDoor = state.drawing.objects.filter(function(o){
    return o.id === editor.selectedId && o.type === "porta";
  })[0];
  var doorRow = $("#doorActions");
  if(doorRow) doorRow.hidden = !(editor.on && selDoor);
  var toggleDoorBtn = $("#toggleDoorBtn");
  if(toggleDoorBtn && selDoor)
    toggleDoorBtn.textContent = selDoor.open ? "Chiudi porta" : "Apri porta";
  $("#snapBtn").setAttribute("aria-pressed", editor.snap ? "true" : "false");
  $("#blankBtn").textContent = state.map.type === "blank"
    ? (state.baseBackup ? "Ripristina base precedente" : "Foglio vuoto ✓")
    : "Foglio vuoto";
  $("#clearDrawingBtn").disabled = !state.drawing.objects.length;
  var nameInput = $("#mapNameInput");
  if(document.activeElement !== nameInput) nameInput.value = state.map.name;
  var n = state.drawing.objects.length;
  $("#editHint").innerHTML = (TOOL_HINTS[editor.tool] || "") +
    ' <span style="white-space:nowrap">· ' + n + (n === 1 ? " elemento disegnato" : " elementi disegnati") +
    " · le pedine sono ferme finché modifichi</span>";
  $(".map-hint").textContent = editor.on
    ? "Modalità modifica · due dita per spostarti e zoomare"
    : "Trascina per spostarti · Ctrl+rotella o pinch per lo zoom · rotella per scorrere · trascina le pedine";
}
function enterEdit(){
  if(editor.on){ exitEdit(); return; }
  var start = function(){
    editor.on = true;
    updateEditUI();
    requestAnimationFrame(function(){
      if(!view.fitted || !view.userMoved) fitView(); else drawMap();
    });
  };
  if(!state.drawing.objects.length && state.map.type !== "blank"){
    choiceDialog("Disegnare la mappa",
      "Vuoi partire da un foglio vuoto di pergamena, oppure disegnare sopra la mappa attuale (stanze, porte, trappole, etichette)? La base attuale non viene persa in nessuno dei due casi.",
      "Foglio vuoto", "Disegna sopra").then(function(choice){
        if(choice === "cancel") return;
        if(choice === "ok") useBlankBase();
        start();
      });
  }else{
    start();
  }
}
function exitEdit(){
  editor.on = false;
  editor.preview = null; editor.selectedId = null; editorDrag = null;
  hideLabelRow();
  updateEditUI();
  requestAnimationFrame(function(){
    if(!view.fitted || !view.userMoved) fitView(); else drawMap();
  });
}
function useBlankBase(){
  if(state.map.type === "blank") return;
  state.baseBackup = JSON.parse(JSON.stringify(state.map));
  state.map = { type:"blank", seed:state.map.seed, name:"Mappa disegnata",
                image:"", w:WORLD.w, h:WORLD.h };
  mapImg = null;
  save(); refreshAll(); fitView();
}
function restoreBase(){
  if(!state.baseBackup) return;
  state.map = state.baseBackup;
  state.baseBackup = null;
  save();
  loadMapImage(function(){ refreshAll(); fitView(); });
}
function resetEditorState(){
  editor.undo = []; editor.redo = []; editor.selectedId = null;
  editor.preview = null; editorDrag = null;
  if(editor.on) exitEdit(); else updateEditUI();
}
/* --- geometria e aggancio --- */
function screenToWorld(e){
  var rect = $("#mapViewport").getBoundingClientRect();
  return { x:(e.clientX-rect.left-view.ox)/view.scale,
           y:(e.clientY-rect.top-view.oy)/view.scale };
}
function clampWorld(p){
  var ws = worldSize();
  return { x:clamp(p.x,0,ws.w), y:clamp(p.y,0,ws.h) };
}
function snapLine(v){ return editor.snap ? Math.round(v/state.grid.size)*state.grid.size : v; }
function snapCenter(v){
  var g = state.grid.size;
  return editor.snap ? (Math.floor(v/g)+.5)*g : v;
}
function distToSegment(p, a, b){
  var dx = b[0]-a[0], dy = b[1]-a[1];
  var len2 = dx*dx+dy*dy;
  var t = len2 ? clamp(((p.x-a[0])*dx+(p.y-a[1])*dy)/len2, 0, 1) : 0;
  var x = a[0]+t*dx, y = a[1]+t*dy;
  return Math.hypot(p.x-x, p.y-y);
}
/* Porte: aggancio magnetico ai muri. Una porta appartiene a un muro:
   centro sul segmento, orientamento del segmento, posizione agganciata
   alla griglia lungo il muro. Senza muro vicino resta libera al centro
   del quadretto. Questo evita porte sfalsate di mezzo quadretto. */
function doorWallSegments(objects){
  var segs = [];
  (objects || []).forEach(function(o){
    if(o.type === "stanza"){
      segs.push([[o.x,o.y],[o.x+o.w,o.y]], [[o.x+o.w,o.y],[o.x+o.w,o.y+o.h]],
                [[o.x+o.w,o.y+o.h],[o.x,o.y+o.h]], [[o.x,o.y+o.h],[o.x,o.y]]);
    }else if(o.type === "muro" && Array.isArray(o.points)){
      for(var i=0;i+1<o.points.length;i++) segs.push([o.points[i],o.points[i+1]]);
    }else if(o.type === "corridoio" && Array.isArray(o.points)){
      var half = (o.width || state.grid.size) / 2;
      for(var j=0;j+1<o.points.length;j++){
        var a=o.points[j], b=o.points[j+1];
        var dx=b[0]-a[0], dy=b[1]-a[1], len=Math.hypot(dx,dy)||1;
        var nx=-dy/len*half, ny=dx/len*half;
        segs.push([[a[0]+nx,a[1]+ny],[b[0]+nx,b[1]+ny]],
                  [[a[0]-nx,a[1]-ny],[b[0]-nx,b[1]-ny]]);
      }
    }else if(o.type === "oggetto" && o.kind === "muro"){
      var ang = (o.rot || 0) * Math.PI / 180;
      var hx = Math.cos(ang) * (o.size || state.grid.size) * .52;
      var hy = Math.sin(ang) * (o.size || state.grid.size) * .52;
      segs.push([[o.x-hx,o.y-hy],[o.x+hx,o.y+hy]]);
    }
  });
  return segs;
}
function snapDoorPlacement(p, preferredDir, objects){
  var g = state.grid.size;
  var dir = preferredDir === "v" ? "v" : "h";
  if(!editor.snap)
    return { x:p.x, y:p.y, dir:dir, rot:dir === "v" ? 90 : 0, onWall:false };
  var best = null;
  doorWallSegments(objects || state.drawing.objects).forEach(function(seg){
    var a=seg[0], b=seg[1], dx=b[0]-a[0], dy=b[1]-a[1];
    var len2=dx*dx+dy*dy; if(!len2) return;
    var len=Math.sqrt(len2);
    var t=clamp(((p.x-a[0])*dx+(p.y-a[1])*dy)/len2,0,1);
    var qx=a[0]+dx*t, qy=a[1]+dy*t;
    var dist=Math.hypot(p.x-qx,p.y-qy);
    if(!best || dist < best.dist)
      best={a:a,b:b,dx:dx,dy:dy,len:len,t:t,x:qx,y:qy,dist:dist};
  });
  if(best && best.dist <= g*.95){
    /* scorri lungo il muro a passi di quadretto; estremi inclusi solo
       se il muro è corto, altrimenti la porta resta tutta nel muro */
    var along = best.t * best.len;
    var snappedAlong = (Math.floor(along/g)+.5)*g;
    if(best.len > g) snappedAlong=clamp(snappedAlong,g/2,best.len-g/2);
    else snappedAlong=best.len/2;
    var tt=snappedAlong/best.len;
    var x=best.a[0]+best.dx*tt, y=best.a[1]+best.dy*tt;
    var rot=((Math.round(Math.atan2(best.dy,best.dx)*180/Math.PI)%180)+180)%180;
    return { x:x, y:y, dir:Math.abs(Math.cos(rot*Math.PI/180))>=.5?"h":"v",
             rot:rot, onWall:true };
  }
  return { x:snapCenter(p.x), y:snapCenter(p.y), dir:dir,
           rot:dir === "v" ? 90 : 0, onWall:false };
}
function doorHitDistance(o,p){
  var s=o.size||state.grid.size;
  var ang=(o.rot ? o.rot : (o.dir==="v"?90:0))*Math.PI/180;
  var dx=Math.cos(ang), dy=Math.sin(ang);
  var relx=p.x-o.x, rely=p.y-o.y;
  var along=relx*dx+rely*dy, across=Math.abs(-relx*dy+rely*dx);
  if(Math.abs(along)>s*.66) return Infinity;
  return across;
}
function selectedDoor(){
  return state.drawing.objects.filter(function(o){
    return o.id===editor.selectedId && o.type==="porta";
  })[0] || null;
}
function toggleSelectedDoor(){
  var door=selectedDoor(); if(!door) return;
  pushUndo(); door.open=!door.open;
  save(); drawMap(); updateEditUI();
}
function rotateSelectedDoor(){
  var door=selectedDoor(); if(!door) return;
  pushUndo();
  door.dir=door.dir==="v"?"h":"v";
  door.rot=door.dir==="v"?90:0;
  save(); drawMap(); updateEditUI();
}
function hitObject(p){
  var tol = 15/Math.max(view.scale,.25), g = state.grid.size;
  var objs = state.drawing.objects;
  var ordered = objs.filter(function(o){ return o.type!=="stanza" && o.type!=="corridoio"; }).reverse()
    .concat(objs.filter(function(o){ return o.type==="stanza" || o.type==="corridoio"; }).reverse());
  for(var i=0;i<ordered.length;i++){
    var o = ordered[i];
    if(o.type === "porta"){
      if(doorHitDistance(o,p) <= Math.max(15,(o.size||g)*.3)+tol) return o;
      continue;
    }
    if(o.type === "stanza"){
      if(p.x>=o.x-tol && p.x<=o.x+o.w+tol && p.y>=o.y-tol && p.y<=o.y+o.h+tol) return o;
    }else if(o.type === "corridoio" || o.type === "muro"){
      var lim = (o.type==="corridoio" ? o.width/2 : Math.max(o.width/2,11)) + tol;
      for(var j=0;j<o.points.length-1;j++){
        if(distToSegment(p,o.points[j],o.points[j+1]) <= lim) return o;
      }
    }else{
      var b = objectBounds(o);
      if(p.x>=b.x-tol && p.x<=b.x+b.w+tol && p.y>=b.y-tol && p.y<=b.y+b.h+tol) return o;
    }
  }
  return null;
}
function addDrawObject(obj){
  if(capReached(state.drawing.objects, CAPS.drawing, "oggetti disegnati")) return null;
  pushUndo();
  state.drawing.objects.push(obj);
  editor.selectedId = obj.id;
  save(); drawMap(); updateEditUI();
  return obj;
}
function deleteSelected(){
  if(!editor.selectedId) return;
  pushUndo();
  state.drawing.objects = state.drawing.objects.filter(function(o){
    return o.id !== editor.selectedId;
  });
  editor.selectedId = null;
  save(); drawMap(); updateEditUI();
}
function hideLabelRow(){
  var row = $("#labelRow");
  if(row) row.hidden = true;
  editor.labelPoint = null; editor.labelEditId = null;
}
function openLabelRow(point, existing){
  editor.labelPoint = point;
  editor.labelEditId = existing ? existing.id : null;
  $("#labelRow").hidden = false;
  var input = $("#labelInput");
  input.value = existing ? existing.text : "";
  var secretBox = $("#labelSecret");
  if(secretBox) secretBox.checked = !!(existing && existing.secret);
  input.focus(); input.select();
}
function confirmLabel(){
  var text = $("#labelInput").value.trim().slice(0,48);
  if(!text){
    showGlobalToast("Scrivi il testo dell'etichetta, oppure annulla.", true);
    $("#labelInput").focus();
    return;
  }
  if(editor.labelEditId){
    var o = state.drawing.objects.filter(function(x){ return x.id === editor.labelEditId; })[0];
    if(o){ pushUndo(); o.text = text;
      o.secret = !!($("#labelSecret") && $("#labelSecret").checked);
      editor.selectedId = o.id; save(); drawMap(); updateEditUI(); }
  }else if(editor.labelPoint){
    addDrawObject({ id:uid(), type:"etichetta",
                    x:editor.labelPoint.x, y:editor.labelPoint.y, text:text,
                    secret: !!($("#labelSecret") && $("#labelSecret").checked) });
  }
  hideLabelRow();
}
function eraseAt(p, drag){
  var hit = hitObject(p);
  if(!hit) return;
  if(!drag.snapshotTaken){ pushUndoSnapshot(drag.before); drag.snapshotTaken = true; }
  state.drawing.objects = state.drawing.objects.filter(function(o){ return o.id !== hit.id; });
  if(editor.selectedId === hit.id) editor.selectedId = null;
  save(); drawMap(); updateEditUI();
}
function moveObjectTo(obj, orig, dx, dy){
  if(obj.type === "stanza" || obj.type === "porta" || obj.type === "oggetto" || obj.type === "etichetta"){
    obj.x = orig.x + dx; obj.y = orig.y + dy;
  }else{
    obj.points = orig.points.map(function(pt){ return [pt[0]+dx, pt[1]+dy]; });
  }
}
function simplifyPoints(points){
  if(points.length < 3) return points;
  var out = [points[0]];
  for(var i=1;i<points.length-1;i++){
    var a = out[out.length-1], b = points[i], c = points[i+1];
    var cross = (b[0]-a[0])*(c[1]-b[1]) - (b[1]-a[1])*(c[0]-b[0]);
    if(Math.abs(cross) > 1) out.push(b);
  }
  out.push(points[points.length-1]);
  return out;
}
/* --- puntatore nell'editor: true = gesto gestito qui --- */
function editorPointerDown(e){
  if(!editor.on || editor.tool === "mano") return false;
  var p = clampWorld(screenToWorld(e));
  var g = state.grid.size;
  if(editor.tool === "seleziona"){
    var sel = state.drawing.objects.filter(function(o){ return o.id === editor.selectedId; })[0];
    if(sel && sel.type === "stanza"){
      var tol = 22/Math.max(view.scale,.25);
      if(Math.abs(p.x-(sel.x+sel.w)) < tol && Math.abs(p.y-(sel.y+sel.h)) < tol){
        editorDrag = { kind:"resize", obj:sel, orig:JSON.parse(JSON.stringify(sel)),
                       before:drawingSnapshot(), changed:false };
        return true;
      }
    }
    var hit = hitObject(p);
    if(!hit){ editor.selectedId = null; drawMap(); updateEditUI(); return false; }
    editor.selectedId = hit.id;
    editorDrag = { kind:"move", obj:hit, orig:JSON.parse(JSON.stringify(hit)),
                   start:p, before:drawingSnapshot(), changed:false };
    drawMap(); updateEditUI();
    return true;
  }
  if(editor.tool === "stanza"){
    var s = { x:snapLine(p.x), y:snapLine(p.y) };
    editorDrag = { kind:"stanza", start:s };
    editor.preview = { id:"preview", type:"stanza", x:s.x, y:s.y, w:0, h:0 };
    drawMap();
    return true;
  }
  if(editor.tool === "corridoio" || editor.tool === "muro"){
    var pt = editor.tool === "corridoio"
      ? [snapCenter(p.x), snapCenter(p.y)] : [snapLine(p.x), snapLine(p.y)];
    editorDrag = { kind:"path", tool:editor.tool, points:[pt] };
    editor.preview = { id:"preview", type:editor.tool, points:[pt,pt],
                       width: editor.tool === "corridoio" ? g : 12 };
    drawMap();
    return true;
  }
  if(editor.tool === "porta"){
    var placed = snapDoorPlacement(p, "h");
    var existingDoor = state.drawing.objects.filter(function(o){
      return o.type === "porta" &&
        Math.hypot(o.x-placed.x,o.y-placed.y) < g*.4;
    })[0];
    if(existingDoor){
      editor.selectedId = existingDoor.id; editor.preview = null;
      drawMap(); updateEditUI();
      return true;
    }
    editorDrag = { kind:"porta", start:p, placement:placed };
    editor.preview = { id:"preview", type:"porta", preview:true,
      x:placed.x, y:placed.y, dir:placed.dir, rot:placed.rot,
      onWall:placed.onWall, open:false, size:g };
    drawMap();
    return true;
  }
  if(editor.tool === "oggetto"){
    addDrawObject({ id:uid(), type:"oggetto", kind:editor.objectKind,
                    x:snapCenter(p.x), y:snapCenter(p.y), size:g });
    return true;
  }
  if(editor.tool === "etichetta"){
    openLabelRow({ x:snapCenter(p.x), y:snapCenter(p.y) }, null);
    return true;
  }
  if(editor.tool === "gomma"){
    editorDrag = { kind:"gomma", before:drawingSnapshot(), snapshotTaken:false };
    eraseAt(p, editorDrag);
    return true;
  }
  return false;
}
function editorPointerMove(e){
  if(!editor.on || !editorDrag) return false;
  var p = clampWorld(screenToWorld(e));
  var g = state.grid.size, d = editorDrag;
  if(d.kind === "stanza"){
    var x = snapLine(p.x), y = snapLine(p.y);
    editor.preview = { id:"preview", type:"stanza",
      x:Math.min(d.start.x,x), y:Math.min(d.start.y,y),
      w:Math.abs(x-d.start.x), h:Math.abs(y-d.start.y) };
    drawMap();
  }else if(d.kind === "path"){
    var pt = d.tool === "corridoio"
      ? [snapCenter(p.x), snapCenter(p.y)] : [snapLine(p.x), snapLine(p.y)];
    var last = d.points[d.points.length-1];
    if(Math.hypot(pt[0]-last[0], pt[1]-last[1]) >= g*.45){
      d.points.push(pt);
      editor.preview.points = d.points.slice();
      drawMap();
    }
  }else if(d.kind === "porta"){
    var dx = p.x-d.start.x, dy = p.y-d.start.y;
    var preferred = Math.hypot(dx,dy) > 12
      ? (Math.abs(dx) >= Math.abs(dy) ? "h" : "v")
      : (editor.preview ? editor.preview.dir : "h");
    /* trascinando si scorre lungo il muro vicino; lontano dai muri
       la direzione del gesto orienta la porta libera */
    var placedMove = snapDoorPlacement(p, preferred);
    d.placement = placedMove;
    editor.preview = { id:"preview", type:"porta", preview:true,
      x:placedMove.x, y:placedMove.y, dir:placedMove.dir,
      rot:placedMove.rot, onWall:placedMove.onWall, open:false, size:g };
    drawMap();
  }else if(d.kind === "gomma"){
    eraseAt(p, d);
  }else if(d.kind === "move" && d.obj.type === "porta"){
    var candidate = { x:d.orig.x + (p.x-d.start.x),
                      y:d.orig.y + (p.y-d.start.y) };
    var placedDrag = snapDoorPlacement(candidate, d.orig.dir,
      state.drawing.objects.filter(function(o){ return o.id !== d.obj.id; }));
    if(placedDrag.x !== d.orig.x || placedDrag.y !== d.orig.y ||
       placedDrag.rot !== (d.orig.rot || 0)) d.changed = true;
    d.obj.x=placedDrag.x; d.obj.y=placedDrag.y;
    d.obj.dir=placedDrag.dir; d.obj.rot=placedDrag.rot;
    drawMap();
  }else if(d.kind === "move"){
    var mdx = p.x-d.start.x, mdy = p.y-d.start.y;
    if(editor.snap){
      mdx = Math.round(mdx/g)*g; mdy = Math.round(mdy/g)*g;
    }
    if(mdx || mdy) d.changed = true;
    moveObjectTo(d.obj, d.orig, mdx, mdy);
    /* spostando una stanza, le pedine che sono dentro la seguono */
    if(d.obj.type === "stanza"){
      var ddx = mdx - (d.appliedDx || 0), ddy = mdy - (d.appliedDy || 0);
      if(ddx || ddy){
        if(!d.carried){
          d.carried = state.characters.concat(state.creatures).filter(function(c){
            return c.token.x >= d.orig.x && c.token.x <= d.orig.x + d.orig.w &&
                   c.token.y >= d.orig.y && c.token.y <= d.orig.y + d.orig.h;
          });
        }
        d.carried.forEach(function(c){ c.token.x += ddx; c.token.y += ddy; });
        d.appliedDx = mdx; d.appliedDy = mdy;
        positionTokens();
      }
    }
    drawMap();
  }else if(d.kind === "resize"){
    var nw = Math.max(g*.8, snapLine(p.x)-d.obj.x);
    var nh = Math.max(g*.8, snapLine(p.y)-d.obj.y);
    if(nw !== d.orig.w || nh !== d.orig.h) d.changed = true;
    d.obj.w = nw; d.obj.h = nh;
    drawMap();
  }
  return true;
}
function editorPointerUp(e){
  if(!editor.on || !editorDrag) return false;
  var d = editorDrag, g = state.grid.size;
  editorDrag = null;
  if(d.kind === "stanza"){
    var pv = editor.preview; editor.preview = null;
    if(pv && pv.w >= g*.8 && pv.h >= g*.8){
      addDrawObject({ id:uid(), type:"stanza", x:pv.x, y:pv.y, w:pv.w, h:pv.h });
    }else if(pv){
      /* tocco semplice: stanza pronta 4x3 quadretti */
      addDrawObject({ id:uid(), type:"stanza",
        x:clamp(pv.x-g*2,0,worldSize().w-g*4), y:clamp(pv.y-g*1.5,0,worldSize().h-g*3),
        w:g*4, h:g*3 });
    }
  }else if(d.kind === "path"){
    editor.preview = null;
    var points = simplifyPoints(d.points);
    if(points.length >= 2){
      addDrawObject({ id:uid(), type:d.tool, points:points,
                      width: d.tool === "corridoio" ? g : 12 });
    }else{
      drawMap();
    }
  }else if(d.kind === "porta"){
    var placedUp = d.placement || snapDoorPlacement(d.start, "h");
    editor.preview = null;
    addDrawObject({ id:uid(), type:"porta", x:placedUp.x, y:placedUp.y,
                    dir:placedUp.dir, rot:placedUp.rot, open:false, size:g });
  }else if(d.kind === "move" || d.kind === "resize"){
    if(d.changed){ pushUndoSnapshot(d.before); save(); positionTokens(); }
    drawMap(); updateEditUI();
  }else if(d.kind === "gomma"){
    drawMap(); updateEditUI();
  }
  return true;
}
function editorCancelDrag(){
  if(editorDrag && (editorDrag.kind === "move" || editorDrag.kind === "resize")){
    var obj = editorDrag.obj, orig = editorDrag.orig;
    Object.keys(obj).forEach(function(k){
      if(!(k in orig)) delete obj[k];
    });
    Object.keys(orig).forEach(function(k){ obj[k] = orig[k]; });
    if(editorDrag.carried){
      var adx = editorDrag.appliedDx || 0, ady = editorDrag.appliedDy || 0;
      editorDrag.carried.forEach(function(c){ c.token.x -= adx; c.token.y -= ady; });
      positionTokens();
    }
  }
  editorDrag = null; editor.preview = null;
  if(editor.on) drawMap();
}
function bindEditorEvents(){
  $("#editMapBtn").addEventListener("click", enterEdit);
  $("#doneEditBtn").addEventListener("click", exitEdit);
  $$("[data-tool]").forEach(function(b){
    b.addEventListener("click", function(){ setTool(b.getAttribute("data-tool")); });
  });
  $$("[data-object-kind]").forEach(function(b){
    b.addEventListener("click", function(){
      editor.objectKind = b.getAttribute("data-object-kind");
      updateEditUI();
    });
  });
  $("#undoBtn").addEventListener("click", undoDrawing);
  $("#redoBtn").addEventListener("click", redoDrawing);
  $("#deleteSelBtn").addEventListener("click", deleteSelected);
  var toggleDoorBtn = $("#toggleDoorBtn");
  if(toggleDoorBtn) toggleDoorBtn.addEventListener("click", toggleSelectedDoor);
  var rotateDoorBtn = $("#rotateDoorBtn");
  if(rotateDoorBtn) rotateDoorBtn.addEventListener("click", rotateSelectedDoor);
  var mapVp = $("#mapViewport");
  if(mapVp){
    mapVp.addEventListener("pointermove", function(e){
      if(!editor.on || editor.tool !== "porta" || editorDrag ||
         e.pointerType !== "mouse" || e.buttons) return;
      var hp = clampWorld(screenToWorld(e));
      var placedHover = snapDoorPlacement(hp, "h");
      editor.preview = { id:"preview", type:"porta", preview:true,
        x:placedHover.x, y:placedHover.y, dir:placedHover.dir,
        rot:placedHover.rot, onWall:placedHover.onWall,
        open:false, size:state.grid.size };
      drawMap();
    });
    mapVp.addEventListener("pointerleave", function(){
      if(editor.preview && editor.preview.type === "porta" && !editorDrag){
        editor.preview = null; drawMap();
      }
    });
  }
  $("#snapBtn").addEventListener("click", function(){
    editor.snap = !editor.snap; updateEditUI();
  });
  $("#blankBtn").addEventListener("click", function(){
    if(state.map.type === "blank") restoreBase(); else useBlankBase();
    updateEditUI();
  });
  $("#clearDrawingBtn").addEventListener("click", function(){
    if(!state.drawing.objects.length) return;
    confirmDialog("Cancellare tutto il disegno?",
      "Stanze, corridoi, muri, porte, oggetti ed etichette disegnati verranno rimossi. Potrai comunque annullare con Annulla subito dopo.",
      "Cancella disegno").then(function(ok){
        if(!ok) return;
        pushUndo();
        state.drawing.objects = [];
        editor.selectedId = null;
        save(); drawMap(); updateEditUI();
      });
  });
  $("#mapNameInput").addEventListener("input", function(){
    state.map.name = this.value.slice(0,80);
    $("#mapName").textContent = state.map.name || "Mappa";
    save();
  });
  $("#labelOkBtn").addEventListener("click", confirmLabel);
  $("#labelCancelBtn").addEventListener("click", hideLabelRow);
  $("#labelInput").addEventListener("keydown", function(e){
    if(e.key === "Enter"){ e.preventDefault(); confirmLabel(); }
    if(e.key === "Escape"){ e.preventDefault(); hideLabelRow(); }
  });
  document.addEventListener("keydown", function(e){
    if(!editor.on) return;
    if(!$("#modalBack").hidden) return;
    if(!$("#playerPreview").hidden) return;
    var tag = (e.target && e.target.tagName) || "";
    if(tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z"){
      e.preventDefault();
      if(e.shiftKey) redoDrawing(); else undoDrawing();
    }else if((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y"){
      e.preventDefault(); redoDrawing();
    }else if((e.key === "r" || e.key === "R") && selectedDoor()){
      e.preventDefault(); rotateSelectedDoor();
    }else if((e.key === "o" || e.key === "O") && selectedDoor()){
      e.preventDefault(); toggleSelectedDoor();
    }else if(e.key === "Delete" || e.key === "Backspace"){
      if(editor.selectedId){ e.preventDefault(); deleteSelected(); }
    }else if(e.key === "Escape"){
      if(editorDrag) editorCancelDrag(); else exitEdit();
    }
  });
}

