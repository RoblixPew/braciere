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
/* 4.3: una pedina sta sulla mappa/piano del suo token.loc.
   loc assente (campagne 4.2.1) o senza mapId = mappa corrente,
   piano esterno: compatibilità piena col comportamento storico.
   Pura e testabile: mappa/piano attivi passati esplicitamente. */
function tokenOnFloor43(c, mapId, floorId){
  var loc = c && c.token && c.token.loc;
  if(!loc || typeof loc !== "object") return (floorId || "esterno") === "esterno";
  if(loc.mapId && mapId && loc.mapId !== mapId) return false;
  return (loc.floorId || "esterno") === (floorId || "esterno");
}
function tokensOnFloor43(list, mapId, floorId){
  return (list || []).filter(function(c){
    return tokenOnFloor43(c, mapId, floorId);
  });
}
function renderTokens(){
  if(!isShown($("#mapPanel"))) return;
  tokenElsCache = null; tokenElsCacheSize = -1; tokenElsCacheSmall = null;
  var layer = $("#tokenLayer");
  /* Solo le pedine della mappa e del piano attivi del DM: chi è
     dentro un edificio (o su un'altra mappa) non compare fuori, e
     viceversa. Le chip sotto restano l'elenco completo di gestione. */
  var floorId = typeof activeFloorId !== "undefined" && activeFloorId
    ? activeFloorId : "esterno";
  layer.innerHTML =
    tokensOnFloor43(state.characters, state.currentMapId, floorId)
      .map(function(c){ return tokenHTML("char", c); }).join("") +
    tokensOnFloor43(state.creatures, state.currentMapId, floorId)
      .map(function(c){ return tokenHTML("creature", c); }).join("");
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
  var filter = $("#tokenFilter");
  if(filter && !filter.dataset.bound){
    filter.dataset.bound = "1";
    filter.addEventListener("input", function(){ renderTokenChips(); });
  }
  function norm(s){
    return String(s || "").toLowerCase().normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
  }
  var q = norm(filter ? filter.value : "").trim();
  var tokens = q.split(/\s+/).filter(Boolean);
  function match(c){
    if(!tokens.length) return true;
    var hay = norm(c.name);
    return tokens.every(function(t){ return hay.indexOf(t) >= 0; });
  }
  var chars = state.characters.filter(match);
  var creatures = state.creatures.filter(match);
  var total = state.characters.length + state.creatures.length;
  var html = chars.map(function(c){ return tokenChipHTML("char", c); }).join("") +
    creatures.map(function(c){ return tokenChipHTML("creature", c); }).join("");
  if(filter){
    filter.title = total > 12
      ? "Cerca tra " + total + " pedine: scrivi un nome per trovare e modificare quella giusta"
      : "Cerca una pedina per nome";
  }
  if(!html && tokens.length)
    html = '<span class="dice-hint" style="padding:6px 2px">Nessuna pedina trovata per «' +
      esc(filter.value.trim()) + '».</span>';
  $("#tokenChips").innerHTML = html;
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

