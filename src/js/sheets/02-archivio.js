/* ================= ARCHIVIO / file ================= */
var globalToastTimer = null;
function hideGlobalToast(){
  var el = $("#globalToast");
  if(!el) return;
  el.classList.remove("show");
  clearTimeout(globalToastTimer);
  globalToastTimer = setTimeout(function(){
    if(!el.classList.contains("show")) el.hidden = true;
  }, 240);
}
function showGlobalToast(msg, isErr){
  var el = $("#globalToast");
  if(!el || !msg) return;
  $("#globalToastText").textContent = msg;
  el.classList.toggle("err", !!isErr);
  el.hidden = false;
  requestAnimationFrame(function(){ el.classList.add("show"); });
  clearTimeout(globalToastTimer);
  globalToastTimer = setTimeout(hideGlobalToast, isErr ? 9000 : 5500);
}
(function(){
  var btn = $("#globalToastClose");
  if(btn) btn.addEventListener("click", hideGlobalToast);
})();
function setArchStatus(msg, isErr){
  var el = $("#archStatus");
  el.textContent = msg || "";
  el.classList.toggle("err", !!isErr);
  /* mai un errore (o una conferma importante) solo in una scheda nascosta */
  if(msg && (isErr || $("#tab-archivio").hidden)) showGlobalToast(msg, isErr);
}
function downloadBlob(blob, filename){
  var a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a); a.click();
  setTimeout(function(){ URL.revokeObjectURL(a.href); a.remove(); }, 400);
}
function slugName(s){
  return String(s||"braciere").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"")
    .replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"") || "braciere";
}
function exportJSON(obj, filename){
  downloadBlob(new Blob([JSON.stringify(obj,null,2)],{type:"application/json"}), filename);
}
function readImageFile(file, maxDim, square, done){
  var url = URL.createObjectURL(file);
  var img = new Image();
  img.onload = function(){
    URL.revokeObjectURL(url);
    var w = img.naturalWidth, h = img.naturalHeight;
    var canvas = document.createElement("canvas");
    if(square){
      var side = Math.min(w,h), out = Math.min(512, side);
      canvas.width = out; canvas.height = out;
      canvas.getContext("2d").drawImage(img,(w-side)/2,(h-side)/2,side,side,0,0,out,out);
      done(canvas.toDataURL("image/jpeg",.88), out, out);
    }else{
      var k = Math.min(1, maxDim/Math.max(w,h));
      canvas.width = Math.round(w*k); canvas.height = Math.round(h*k);
      canvas.getContext("2d").drawImage(img,0,0,canvas.width,canvas.height);
      done(canvas.toDataURL("image/jpeg",.9), canvas.width, canvas.height);
    }
  };
  img.onerror = function(){ URL.revokeObjectURL(url); done(null); };
  img.src = url;
}
function exportMapPNG(){
  confirmDialog("Scaricare il PNG DM con segreti?",
    "Questa immagine è la mappa del DM: include pedine nascoste, spilli segreti, etichette segrete e la nebbia vista dal DM. Non condividerla con i giocatori: per loro usa la Vista giocatori.",
    "Scarica PNG DM").then(function(ok){
      if(ok) loadMapImage(doExportMapPNG, true);
    });
}
function doExportMapPNG(){
  var ws = worldSize();
  var canvas = document.createElement("canvas");
  canvas.width = ws.w; canvas.height = ws.h;
  var ctx = canvas.getContext("2d");
  if(state.map.type === "image" && mapImg) ctx.drawImage(mapImg,0,0,ws.w,ws.h);
  else if(state.map.type === "blank") drawBlank(ctx, ws);
  else drawSketch(ctx, state.map.seed);
  drawDrawing(ctx, "floor", false);
  if(state.grid.on){
    ctx.strokeStyle = "rgba(60,44,24,.34)"; ctx.lineWidth = 1.6;
    ctx.beginPath();
    for(var x=state.grid.size;x<ws.w;x+=state.grid.size){ ctx.moveTo(x,0); ctx.lineTo(x,ws.h); }
    for(var y=state.grid.size;y<ws.h;y+=state.grid.size){ ctx.moveTo(0,y); ctx.lineTo(ws.w,y); }
    ctx.stroke();
  }
  drawDrawing(ctx, "top", false);
  if(typeof drawTemplates === "function") drawTemplates(ctx, state.templates, state.grid.size);
  if(typeof drawFog === "function") drawFog(ctx, state.fog, ws, false);
  if(typeof drawDmPins === "function") drawDmPins(ctx);
  state.characters.concat(state.creatures).forEach(function(c){
    ctx.save();
    ctx.fillStyle = "#fffaf0"; ctx.strokeStyle = c.color; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.arc(c.token.x,c.token.y,27,0,Math.PI*2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = "#2c2115"; ctx.font = "700 27px Cinzel, Georgia, serif";
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText((c.name||"?").trim().charAt(0).toUpperCase(), c.token.x, c.token.y+1);
    ctx.restore();
  });
  canvas.toBlob(function(blob){
    if(blob){
      downloadBlob(blob, slugName(state.map.name) + "-dm-con-segreti.png");
      showGlobalToast("PNG DM con segreti scaricato: non condividerlo con i giocatori.");
    }else{
      showGlobalToast("Esportazione PNG non riuscita: riprova.", true);
    }
  }, "image/png");
}

