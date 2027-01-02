/* ================= DADI 3D (three.js + motore fisico) =================
   I dadi sono corpi rigidi veri (motore fisico incorporato): partono in
   volo da un bordo del vassoio, rimbalzano, urtano pareti e tra loro,
   e il valore si legge dalla faccia in alto solo quando sono fermi.
   Nessuna guida verso un risultato predeterminato. Un dado appoggiato,
   impilato o fuori dal vassoio è viziato e viene rilanciato. */
var Dice3D = (function(){
  var ok = false, renderer = null, scene = null, camera = null, wrap = null;
  var items = [], anim = null, mode = "idle", lastSpecs = null, lastStates = null;
  var geoCache = {}, texCache = {}, matCache = {}, tray = null;
  var emberLight = null, flashLight = null, ambient = null, bursts = [];
  var frameCount = 0, frameEMA = 16, quality = 2, elapsed = 0, lastTime = 0;
  var accumulator = 0, STEP = 1/240;
  var initTried = false, loopRunning = false, lastStaticKey = null;
  var finishName = (typeof state !== "undefined" && state.diceSet) || "ossidiana";
  var previewSpin = false;
  var holdPreview = null; /* 3.0.0 G: anteprima shake tenendo premuto */
  var soundOn = !(typeof state !== "undefined" && state.diceSound === false);
  var MAX_VISUAL = 18;
  var BX0 = 3.62, BZ0 = 2.07; /* vassoio fisico di riferimento */
  var BX = BX0, BZ = BZ0;
  /* 1.5.1: in finestra piccola (pannello Dadi staccato o telefono) il
     vassoio fisico è il 15% più largo/profondo: più spazio vero, i
     dadi sbattono meno sulle pareti (misurato headless: urti parete
     -11% d20, -18% 5d6).
     2.1.0: il vassoio cresce anche nelle finestre GRANDI (palco largo
     = vassoio più largo, palco alto = più profondo), così lo spazio
     in più è spazio di rotolamento vero e non solo margine vuoto.
     Fisica e lettura a dado fermo invariate: cambiano solo i confini
     del vassoio, mai il risultato. */
  var TRAY_SCALE = (window.__BRACIERE_PANEL_MODE__ === "dadi" ||
                    window.innerWidth < 700) ? 1.15 : 1;
  var trayScaleX = TRAY_SCALE, trayScaleZ = TRAY_SCALE;
  var keyLight = null, pendingTrayResize = false;
  function desiredTrayScale(w, h){
    var aspect = w / Math.max(1, h);
    var sx = clamp(Math.max(TRAY_SCALE, 0.78 + aspect * 0.28), 1, 1.4);
    var sz = clamp(Math.max(TRAY_SCALE, 0.92 + (1 / Math.max(.2, aspect)) * 0.22),
                   1, 1.3);
    return { x: sx, z: sz };
  }
  function applyTrayScale(sx, sz){
    trayScaleX = sx; trayScaleZ = sz;
    BX = BX0 * sx; BZ = BZ0 * sz;
    if(typeof DiceEngine !== "undefined"){
      DiceEngine.BOUNDS.x = BX; DiceEngine.BOUNDS.z = BZ;
    }
    if(keyLight){
      keyLight.shadow.camera.left = -(BX + 2);
      keyLight.shadow.camera.right = BX + 2;
      keyLight.shadow.camera.top = BZ + 2.4;
      keyLight.shadow.camera.bottom = -(BZ + 2.4);
      keyLight.shadow.camera.updateProjectionMatrix();
    }
    if(scene && tray){
      scene.remove(tray);
      tray.traverse(function(o){
        if(o.geometry) o.geometry.dispose();
        if(o.material) o.material.dispose();
      });
      tray = null;
      buildTray();
    }
  }
  applyTrayScale(TRAY_SCALE, TRAY_SCALE);
  var FINISHES = {
    ossidiana:{ base:"#1b1626", deep:"#070510", hi:"#57497d", ink:"#eccd85", edge:"#a8894a",
                pattern:"vein", rough:.2, metal:.3, clear:1 },
    smeraldo:{ base:"#0e6244", deep:"#03241a", hi:"#35b585", ink:"#f5e7ba", edge:"#d8b25c",
               pattern:"vein", rough:.22, metal:.15, clear:1 },
    rubino:{ base:"#93142a", deep:"#3d0410", hi:"#e5506c", ink:"#ffedd0", edge:"#eccd85",
             pattern:"vein", rough:.2, metal:.15, clear:1 },
    galassia:{ base:"#2c1a63", deep:"#0c0530", hi:"#7d4fe3", ink:"#f2e9ff", edge:"#b79aff",
               pattern:"stars", rough:.24, metal:.2, clear:1 },
    brace:{ base:"#b44d18", deep:"#521d05", hi:"#ffa04a", ink:"#fff3e2", edge:"#ffd9a8",
            pattern:"ember", rough:.3, metal:.1, clear:.8 },
    avorio:{ base:"#efe2c4", deep:"#c9ae7d", hi:"#fffaf0", ink:"#4a2c14", edge:"#8a6a24",
             pattern:"marble", rough:.42, metal:0, clear:.35 }
  };
  var VARIANTS = {
    scartato:{ base:"#8d8578", deep:"#575046", hi:"#bcb4a6", ink:"#f7f1e4", edge:"#6b6459",
               pattern:"plain", rough:.5, metal:0, clear:.2 },
    negativo:{ base:"#39424f", deep:"#161c24", hi:"#5f7186", ink:"#ffb9a3", edge:"#8a97a5",
               pattern:"plain", rough:.35, metal:.2, clear:.6 }
  };
  function shade(hex, amt){
    var n = parseInt(hex.slice(1), 16);
    var r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    var t = amt < 0 ? 0 : 255, k = Math.abs(amt);
    r = Math.round(r + (t - r) * k); g = Math.round(g + (t - g) * k);
    b = Math.round(b + (t - b) * k);
    return "#" + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
  }
  function setCustomFinish(custom){
    if(!custom){ return; }
    FINISHES.__custom = {
      base: custom.base, deep: shade(custom.base, -.55), hi: shade(custom.base, .38),
      ink: custom.ink, edge: custom.edge,
      pattern: custom.effect === "glitter" ? "glitter" : custom.effect,
      intensity: custom.intensity, opacity: custom.opacity,
      rough: .22, metal: .15, clear: 1
    };
    finishName = "__custom:" + [custom.base, custom.ink, custom.edge,
      custom.opacity, custom.effect, custom.intensity].join("|");
    if(!ok) return;
    items.forEach(function(it){ it.mesh.material = materialsFor(it); });
    renderOnce();
  }
  function finishFor(variant){
    if(VARIANTS[variant]) return VARIANTS[variant];
    var f = FINISHES[finishName] ||
      (finishName.indexOf("__custom") === 0 ? FINISHES.__custom : null) ||
      FINISHES.ossidiana;
    if(variant === "decine"){
      return { base:f.deep, deep:f.deep, hi:f.base, ink:f.ink, edge:f.edge,
               pattern:f.pattern, intensity:f.intensity, opacity:f.opacity,
               rough:f.rough, metal:f.metal, clear:f.clear };
    }
    return f;
  }
  function V(x,y,z){ return new THREE.Vector3(x,y,z); }

  /* ---------- geometria renderizzata (stessi poliedri del motore) ---------- */
  function buildShape(shape){
    if(geoCache[shape]) return geoCache[shape];
    var def = DiceEngine.getShape(shape);
    var verts = def.verts.map(function(v){ return V(v[0],v[1],v[2]); });
    var faces = def.faces.map(function(f){
      var face = {
        idx: f.idx, value: f.value,
        pts: f.idx.map(function(i){ return verts[i]; }),
        normal: V(f.normal[0],f.normal[1],f.normal[2]),
        centroid: V(f.centroid[0],f.centroid[1],f.centroid[2])
      };
      var ref = Math.abs(face.normal.y) < .92 ? V(0,1,0) : V(0,0,-1);
      face.up = ref.clone().addScaledVector(face.normal, -ref.dot(face.normal)).normalize();
      face.right = new THREE.Vector3().crossVectors(face.up, face.normal);
      return face;
    });
    /* spigoli smussati: facce rientrate, smussi che catturano la luce */
    var insetK = shape === 6 ? .9 : shape === 4 ? .85 : .875;
    var pos = [], nor = [], uv = [], groups = [], start = 0;
    var vKey = function(v){ return v.x.toFixed(3) + "," + v.y.toFixed(3) + "," + v.z.toFixed(3); };
    var edgeMap = {}, vertexCaps = {};
    faces.forEach(function(f, fi){
      var maxD = 0;
      f.pts.forEach(function(pt){ maxD = Math.max(maxD, pt.distanceTo(f.centroid)); });
      var r = maxD*1.16, count = 0;
      f.uvR = r;
      f.inset = f.pts.map(function(pt){
        return f.centroid.clone().addScaledVector(pt.clone().sub(f.centroid), insetK);
      });
      /* d4: numeri agli angoli, come sui dadi veri (si legge il vertice in alto) */
      if(shape === 4){
        f.corners = f.pts.map(function(pt, j){
          var c = f.centroid.clone().addScaledVector(pt.clone().sub(f.centroid), .58);
          var d = c.clone().sub(f.centroid);
          var du = d.dot(f.right), dv = d.dot(f.up);
          return { label:String(def.vertexValues[f.idx[j]]),
                   x:(.5 + du/(2*r))*256, y:(1-(.5 + dv/(2*r)))*256,
                   theta:Math.atan2(du, dv) };
        });
      }
      for(var i=1;i<f.pts.length-1;i++){
        [0, i, i+1].forEach(function(j){
          var pt = f.inset[j];
          pos.push(pt.x, pt.y, pt.z);
          nor.push(f.normal.x, f.normal.y, f.normal.z);
          var d = pt.clone().sub(f.centroid);
          uv.push(.5 + d.dot(f.right)/(2*r), .5 + d.dot(f.up)/(2*r));
          count++;
        });
      }
      groups.push({ start:start, count:count, materialIndex:fi });
      start += count;
      f.pts.forEach(function(pt, j){
        var next = f.pts[(j+1)%f.pts.length];
        var ka = vKey(pt), kb = vKey(next);
        var key = ka < kb ? ka + "|" + kb : kb + "|" + ka;
        if(!edgeMap[key]) edgeMap[key] = [];
        edgeMap[key].push({ a:f.inset[j], b:f.inset[(j+1)%f.pts.length], ka:ka, kb:kb });
        if(!vertexCaps[ka]) vertexCaps[ka] = { dir:pt.clone().normalize(), pts:[] };
        vertexCaps[ka].pts.push(f.inset[j]);
      });
    });
    var bevelStart = start, bevelCount = 0;
    function pushTri(a, b, c, n){
      var normal = n || new THREE.Vector3().crossVectors(
        b.clone().sub(a), c.clone().sub(a)).normalize();
      [a,b,c].forEach(function(pt){
        pos.push(pt.x, pt.y, pt.z);
        nor.push(normal.x, normal.y, normal.z);
        uv.push(0,0);
        bevelCount++;
      });
    }
    Object.keys(edgeMap).forEach(function(key){
      var e = edgeMap[key];
      if(e.length !== 2) return;
      var p = e[0].a, q = e[0].b;
      var r2 = e[1].ka === e[0].kb ? e[1].a : e[1].b;
      var s2 = e[1].ka === e[0].kb ? e[1].b : e[1].a;
      var mid = p.clone().add(q).add(r2).add(s2).multiplyScalar(.25);
      var n = new THREE.Vector3().crossVectors(q.clone().sub(p), s2.clone().sub(p));
      if(n.dot(mid) < 0){ var tmp = q; q = s2; s2 = tmp; }
      pushTri(p, q, r2); pushTri(p, r2, s2);
    });
    Object.keys(vertexCaps).forEach(function(key){
      var cap = vertexCaps[key];
      if(cap.pts.length < 3) return;
      var ref = Math.abs(cap.dir.y) < .9 ? V(0,1,0) : V(1,0,0);
      var u = new THREE.Vector3().crossVectors(ref, cap.dir).normalize();
      var v = new THREE.Vector3().crossVectors(cap.dir, u);
      var pts = cap.pts.slice().sort(function(a,b){
        return Math.atan2(a.dot(v), a.dot(u)) - Math.atan2(b.dot(v), b.dot(u));
      });
      for(var i=1;i<pts.length-1;i++){
        var n = new THREE.Vector3().crossVectors(
          pts[i].clone().sub(pts[0]), pts[i+1].clone().sub(pts[0]));
        if(n.dot(cap.dir) < 0) pushTri(pts[0], pts[i+1], pts[i], cap.dir);
        else pushTri(pts[0], pts[i], pts[i+1], cap.dir);
      }
    });
    groups.push({ start:bevelStart, count:bevelCount, materialIndex:faces.length });
    var geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos,3));
    geo.setAttribute("normal", new THREE.Float32BufferAttribute(nor,3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv,2));
    groups.forEach(function(g){ geo.addGroup(g.start, g.count, g.materialIndex); });
    var built = { geometry:geo, faces:faces, radius:def.radius, inradius:def.inradius,
                  verts:verts };
    geoCache[shape] = built;
    return built;
  }

  /* ---------- texture delle facce ---------- */
  function seededRand(seedStr){
    var h = 2166136261;
    for(var i=0;i<seedStr.length;i++){ h ^= seedStr.charCodeAt(i); h = Math.imul(h, 16777619); }
    return function(){
      h = Math.imul(h ^ h>>>15, 2246822519); h ^= h>>>13;
      return ((h>>>0) % 10000) / 10000;
    };
  }
  function drawNumber(ctx, label, shape, ink, engrave){
    var size = label.length > 2 ? 72 : label.length === 2 ? 96 : 118;
    if(shape === 10) size = Math.round(size*.78);
    if(shape === 12 || shape === 20) size = Math.round(size*.92);
    ctx.font = "700 " + size + "px Cinzel, Georgia, serif";
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    if(engrave){
      ctx.fillStyle = "rgba(0,0,0,.5)";  ctx.fillText(label, 128, 130 - 2);
      ctx.fillStyle = "rgba(255,255,255,.38)"; ctx.fillText(label, 128, 130 + 2);
    }
    ctx.fillStyle = ink;
    ctx.fillText(label, 128, 130);
    if(label === "6" || label === "9"){
      ctx.fillRect(128-size*.3, 130+size*.55, size*.6, Math.max(5, size*.07));
    }
  }
  function drawCorners(ctx, corners, ink, engrave){
    ctx.font = "700 66px Cinzel, Georgia, serif";
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    corners.forEach(function(c){
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.rotate(c.theta);
      if(engrave){
        ctx.fillStyle = "rgba(0,0,0,.5)"; ctx.fillText(c.label, 0, -2);
        ctx.fillStyle = "rgba(255,255,255,.38)"; ctx.fillText(c.label, 0, 2);
      }
      ctx.fillStyle = ink;
      ctx.fillText(c.label, 0, 0);
      ctx.restore();
    });
  }
  function faceTexture(variant, label, shape, face, faceIdx){
    var f = finishFor(variant);
    var key = finishName + "|" + variant + "|" + label + "|" + shape +
      (shape === 4 ? "|" + faceIdx : "");
    if(texCache[key]) return texCache[key];
    var c = document.createElement("canvas"); c.width = c.height = 256;
    var ctx = c.getContext("2d");
    var rnd = seededRand(key);
    ctx.fillStyle = f.base; ctx.fillRect(0,0,256,256);
    var g = ctx.createRadialGradient(96,80,8,128,128,205);
    g.addColorStop(0, f.hi); g.addColorStop(.38, f.base); g.addColorStop(1, f.deep);
    ctx.globalAlpha = .78; ctx.fillStyle = g; ctx.fillRect(0,0,256,256);
    ctx.globalAlpha = 1;
    var i, x, y;
    var inten = f.intensity == null ? .6 : f.intensity;
    if(f.pattern === "glitter"){
      for(i=0;i<Math.round(60 + 340*inten);i++){
        var cols = ["255,255,255","255,225,150","180,220,255","255,180,220"];
        ctx.fillStyle = "rgba(" + cols[Math.floor(rnd()*cols.length)] + "," +
          (.25 + rnd()*.75) + ")";
        var gx = rnd()*256, gy = rnd()*256, gr = .7 + rnd()*2.1;
        ctx.beginPath(); ctx.arc(gx, gy, gr, 0, 7); ctx.fill();
        if(rnd() < .12*inten + .02){
          ctx.strokeStyle = "rgba(255,255,255,.85)"; ctx.lineWidth = 1.1;
          var L = 5 + rnd()*7;
          ctx.beginPath();
          ctx.moveTo(gx-L, gy); ctx.lineTo(gx+L, gy);
          ctx.moveTo(gx, gy-L); ctx.lineTo(gx, gy+L);
          ctx.stroke();
        }
      }
    }else if(f.pattern === "stars"){
      for(i=0;i<5;i++){
        var ng = ctx.createRadialGradient(rnd()*256, rnd()*256, 2, rnd()*256, rnd()*256, 70+rnd()*70);
        ng.addColorStop(0, i%2 ? "rgba(255,120,200,.34)" : "rgba(90,160,255,.36)");
        ng.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = ng; ctx.fillRect(0,0,256,256);
      }
      for(i=0;i<Math.round(40 + 160*inten);i++){
        ctx.fillStyle = "rgba(255,255,255," + (.35+rnd()*.65) + ")";
        ctx.beginPath(); ctx.arc(rnd()*256, rnd()*256, rnd()<.08 ? 2.2 : 1.1, 0, 7); ctx.fill();
      }
    }else if(f.pattern === "vein" || f.pattern === "marble"){
      for(i=0;i<Math.round(3 + 12*inten);i++){
        ctx.strokeStyle = f.pattern === "marble"
          ? "rgba(122,96,58," + (.14+rnd()*.2) + ")"
          : "rgba(255,240,210," + (.07+rnd()*.15) + ")";
        ctx.lineWidth = .8 + rnd()*2.2;
        ctx.beginPath();
        x = rnd()*256; y = -10; ctx.moveTo(x,y);
        ctx.bezierCurveTo(x+(rnd()-.5)*130, 70, x+(rnd()-.5)*130, 170, x+(rnd()-.5)*90, 266);
        ctx.stroke();
      }
      for(i=0;i<260;i++){
        ctx.fillStyle = "rgba(255,255,255," + (rnd()*.13) + ")";
        ctx.fillRect(rnd()*256, rnd()*256, 1.6, 1.6);
      }
    }else if(f.pattern === "ember"){
      for(i=0;i<Math.round(120 + 520*inten);i++){
        ctx.fillStyle = rnd()<.16 ? "rgba(255,190,90," + (.3+rnd()*.6) + ")"
                                  : "rgba(30,10,2," + (.12+rnd()*.3) + ")";
        ctx.beginPath(); ctx.arc(rnd()*256, rnd()*256, .8+rnd()*2.4, 0, 7); ctx.fill();
      }
    }else{
      for(i=0;i<300;i++){
        ctx.fillStyle = "rgba(255,255,255," + (rnd()*.09) + ")";
        ctx.fillRect(rnd()*256, rnd()*256, 1.7, 1.7);
      }
    }
    if(shape === 4 && face && face.corners){
      drawCorners(ctx, face.corners, f.ink, true);
    }else{
      var halo = ctx.createRadialGradient(128,130,6,128,130,86);
      halo.addColorStop(0, "rgba(0,0,0,.26)"); halo.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = halo; ctx.fillRect(0,0,256,256);
      drawNumber(ctx, label, shape, f.ink, true);
    }
    var tex = new THREE.CanvasTexture(c);
    if(THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = renderer ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 4;
    texCache[key] = tex;
    return tex;
  }
  function bumpTexture(label, shape, face, faceIdx){
    var key = "bump|" + label + "|" + shape + (shape === 4 ? "|" + faceIdx : "");
    if(texCache[key]) return texCache[key];
    var c = document.createElement("canvas"); c.width = c.height = 256;
    var ctx = c.getContext("2d");
    ctx.fillStyle = "#8a8a8a"; ctx.fillRect(0,0,256,256);
    if(shape === 4 && face && face.corners) drawCorners(ctx, face.corners, "#1a1a1a", false);
    else drawNumber(ctx, label, shape, "#1a1a1a", false);
    var tex = new THREE.CanvasTexture(c);
    texCache[key] = tex;
    return tex;
  }

  /* ---------- dadi in scena ---------- */
  var blobGeo = null, blobTex = null;
  function materialsFor(item){
    var spec = item.spec;
    var variant = item.state === "scartato" ? "scartato" : spec.variant;
    var f = finishFor(variant);
    var built = buildShape(spec.shape);
    var flags = (item.crit ? "c" : "") + (item.state === "tenuto" ? "k" : "");
    var materials = spec.labels.map(function(label, fi){
      var mk = finishName + "|" + variant + "|" + label + "|" + spec.shape + "|" + flags +
        (spec.shape === 4 ? "|" + fi : "");
      if(!matCache[mk]){
        matCache[mk] = new THREE.MeshPhysicalMaterial({
          map: faceTexture(variant, label, spec.shape, built.faces[fi], fi),
          bumpMap: bumpTexture(label, spec.shape, built.faces[fi], fi), bumpScale: .35,
          roughness: f.rough, metalness: f.metal,
          clearcoat: f.clear, clearcoatRoughness: .26,
          envMapIntensity: .95,
          transparent: item.state === "scartato" || (f.opacity != null && f.opacity < 1),
          opacity: (f.opacity == null ? 1 : f.opacity) *
            (item.state === "scartato" ? .5 : 1),
          emissive: new THREE.Color(item.crit ? "#8a5a00" :
            (item.state === "tenuto" ? "#331a04" : "#000000")),
          emissiveIntensity: item.crit ? .5 : 1
        });
      }
      return matCache[mk];
    });
    var ek = finishName + "|edge|" + variant + (item.state === "scartato" ? "|s" : "");
    if(!matCache[ek]){
      matCache[ek] = new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(f.edge), roughness: .3, metalness: .65,
        clearcoat: .7, clearcoatRoughness: .22, envMapIntensity: 1.1,
        transparent: item.state === "scartato" || (f.opacity != null && f.opacity < 1),
        opacity: (f.opacity == null ? 1 : f.opacity) *
          (item.state === "scartato" ? .5 : 1)
      });
    }
    materials.push(matCache[ek]);
    return materials;
  }
  function clearItems(){
    items.forEach(function(it){
      scene.remove(it.mesh);
      if(it.blob){ scene.remove(it.blob); it.blob.material.dispose(); }
    });
    items = [];
  }
  function buildItems(specs, specIndices){
    clearItems();
    var scale = DiceEngine.scaleForCount(specs.length);
    if(!blobGeo) blobGeo = new THREE.PlaneGeometry(1,1);
    if(!blobTex) blobTex = softDotTexture();
    specs.forEach(function(spec, i){
      var built = buildShape(spec.shape);
      var item = {
        spec: spec, specIdx: specIndices ? specIndices[i] : i,
        built: built, scale: scale, state: "", crit: false, fumble: false,
        reported: false, body: DiceEngine.createBody(spec.shape, scale)
      };
      item.mesh = new THREE.Mesh(built.geometry, materialsFor(item));
      item.mesh.castShadow = true; item.mesh.receiveShadow = true;
      item.mesh.scale.setScalar(scale);
      scene.add(item.mesh);
      /* ombra di contatto morbida: si stringe quando il dado tocca */
      var blobMat = new THREE.MeshBasicMaterial({
        map: blobTex, color: 0x000000, transparent: true, opacity: .3,
        depthWrite: false
      });
      item.blob = new THREE.Mesh(blobGeo, blobMat);
      item.blob.rotation.x = -Math.PI/2;
      item.blob.renderOrder = 1;
      scene.add(item.blob);
      items.push(item);
    });
    return items;
  }
  function setBadge(text){
    var badge = $("#diceBadge");
    if(text){ badge.textContent = text; badge.hidden = false; }
    else badge.hidden = true;
  }
  var _qa = null, _qb = null;
  function syncMeshes(alpha){
    if(!_qa && typeof THREE !== "undefined"){ _qa = new THREE.Quaternion(); _qb = new THREE.Quaternion(); }
    items.forEach(function(it){
      var b = it.body;
      it.mesh.visible = b.active;
      it.blob.visible = b.active;
      if(!b.active) return;
      if(alpha != null && anim){
        it.mesh.position.set(
          b.prevP.x + (b.p.x-b.prevP.x)*alpha,
          b.prevP.y + (b.p.y-b.prevP.y)*alpha,
          b.prevP.z + (b.p.z-b.prevP.z)*alpha);
        _qa.set(b.prevQ.x,b.prevQ.y,b.prevQ.z,b.prevQ.w);
        _qb.set(b.q.x,b.q.y,b.q.z,b.q.w);
        _qa.slerp(_qb, alpha);
        it.mesh.quaternion.copy(_qa);
      }else{
        it.mesh.position.set(b.p.x, b.p.y, b.p.z);
        it.mesh.quaternion.set(b.q.x, b.q.y, b.q.z, b.q.w);
      }
      var floorY = DiceEngine.floorHeightAt(b.p.x, b.p.z);
      var h = clamp((b.p.y - b.inradius - floorY)/2.0, 0, 1);
      var bs = b.radius*2.35*(1+h*.85);
      it.blob.scale.set(bs, bs, 1);
      it.blob.position.set(b.p.x, floorY + .008 + it.specIdx*.0006, b.p.z);
      it.blob.material.opacity = .34*(1-h*.62);
    });
  }

  /* ---------- posa statica (cronologia / riposo): mostra il valore già
     letto, non partecipa mai a un lancio ---------- */
  function staticQuaternion(spec, faceIdx){
    var built = buildShape(spec.shape);
    if(spec.shape === 4){
      var def = DiceEngine.getShape(4);
      var vi = def.vertexValues.indexOf(spec.staticValue);
      if(vi < 0) vi = 0;
      var apex = built.verts[vi].clone().normalize();
      var target = V(0,.95,.31).normalize();
      var q = new THREE.Quaternion().setFromUnitVectors(apex, target);
      var yaw = new THREE.Quaternion().setFromAxisAngle(target, .6);
      return yaw.multiply(q);
    }
    var face = built.faces[faceIdx];
    var nW = spec.shape === 10 ? V(0,.88,.475).normalize() : V(0,.985,.17).normalize();
    var ref = V(0,0,-1);
    var upW = ref.clone().addScaledVector(nW, -ref.dot(nW)).normalize();
    var rightW = new THREE.Vector3().crossVectors(upW, nW);
    var bw = new THREE.Matrix4().makeBasis(rightW, upW, nW);
    var bf = new THREE.Matrix4().makeBasis(face.right, face.up, face.normal);
    return new THREE.Quaternion().setFromRotationMatrix(bw.multiply(bf.transpose()));
  }
  function supportHeight(built, q){
    var minY = Infinity, tmp = new THREE.Vector3();
    built.verts.forEach(function(v){
      tmp.copy(v).applyQuaternion(q);
      if(tmp.y < minY) minY = tmp.y;
    });
    return -minY;
  }
  function poseStatic(){
    var n = items.length;
    if(!n) return;
    var cols = n === 1 ? 1 : Math.ceil(Math.sqrt(n * (BX/BZ) * .92));
    cols = Math.min(cols, n);
    var rows = Math.ceil(n/cols);
    items.forEach(function(it, i){
      var col = i % cols, row = Math.floor(i/cols);
      var rowCount = Math.min(cols, n - row*cols);
      var q = staticQuaternion(it.spec, it.spec.staticFaceIdx || 0);
      var spacing = it.scale*2.05;
      it.body.p.x = (col-(rowCount-1)/2)*spacing;
      it.body.p.z = (row-(rows-1)/2)*spacing;
      it.body.p.y = supportHeight(it.built, q)*it.scale;
      it.body.q.x=q.x; it.body.q.y=q.y; it.body.q.z=q.z; it.body.q.w=q.w;
      it.body.active = true; it.body.asleep = true; it.body.settled = true;
      it.body.v.x=it.body.v.y=it.body.v.z=0;
      it.body.w.x=it.body.w.y=it.body.w.z=0;
      DiceEngine.updateWorldVerts(it.body);
    });
    syncMeshes(null);
  }
  function specsFromVisual(visual){
    var logical = visual.map(function(d){
      return { sides:d.sides, sign:d.sign, state:d.state, value:d.value, noCrit:d.noCrit };
    });
    var specs = physicalSpecsFor(logical);
    specs.forEach(function(sp){
      var d = logical[sp.logical];
      var def = DiceEngine.getShape(sp.shape);
      var faceValue = null;
      if(sp.role === "tens" || sp.role === "tensRaw")
        faceValue = Math.floor((d.sides===100 ? d.value%100 : d.value)/10)+1;
      else if(sp.role === "hundredsRaw") faceValue = Math.floor(d.value/100)+1;
      else if(sp.role === "units" || sp.role === "unitsRaw") faceValue = (d.value%10)+1;
      else if(sp.shape === 10 && sp.role === "single") faceValue = d.value===10 ? 1 : d.value+1;
      else faceValue = Math.min(d.value, sp.shape);
      sp.staticValue = d.value;
      sp.staticFaceIdx = Math.max(0, def.faces.map(function(f){ return f.value; }).indexOf(faceValue));
      sp.staticState = d.state || "";
      sp.staticCrit = !d.noCrit && d.sides===20 && d.value===20 && d.state!=="scartato";
      sp.staticFumble = !d.noCrit && d.sides===20 && d.value===1 && d.state!=="scartato";
    });
    return specs;
  }
  function showStatic(visual){
    if(!ok || anim || holdPreview) return false;
    if(!visual || !visual.length){ idle(); return true; }
    $("#dieFace").hidden = true;
    /* Stesso ultimo tiro già in posa: niente ricostruzione dei dadi a
       ogni sincronizzazione tra finestre. */
    var staticKey = JSON.stringify(visual.slice(0, MAX_VISUAL));
    if(staticKey === lastStaticKey && items.length){
      mode = "static";
      setBadge(visual.some(function(d){ return d.state === "scartato"; })
        ? "dado chiaro = scartato" : null);
      poseStatic(); renderOnce(); wakeLoop();
      return true;
    }
    lastStaticKey = staticKey;
    var specs = specsFromVisual(visual).slice(0, MAX_VISUAL);
    lastSpecs = specs;
    buildItems(specs);
    items.forEach(function(it){
      it.state = it.spec.staticState || "";
      it.crit = !!it.spec.staticCrit;
      it.fumble = !!it.spec.staticFumble;
      it.mesh.material = materialsFor(it);
    });
    mode = "static";
    setBadge(visual.some(function(d){ return d.state === "scartato"; })
      ? "dado chiaro = scartato" : null);
    poseStatic();
    renderOnce(); wakeLoop();
    return true;
  }
  function idle(){
    if(!ok || anim || holdPreview) return;
    showStatic([{ sides:20, value:20, sign:1, state:"", noCrit:true }]);
    mode = "idle";
  }

  /* ---------- suono sintetizzato e vibrazione ---------- */
  var audioCtx = null, noiseBuf = null, rollGain = null;
  var lastClickByType = {}, lastVibrate = 0;
  function ensureAudio(){
    if(!soundOn) return null;
    try{
      if(!audioCtx){
        var AC = window.AudioContext || window.webkitAudioContext;
        if(!AC) return null;
        audioCtx = new AC();
        noiseBuf = audioCtx.createBuffer(1, audioCtx.sampleRate*.15, audioCtx.sampleRate);
        var data = noiseBuf.getChannelData(0);
        for(var i=0;i<data.length;i++) data[i] = (Math.random()*2-1) * (1-i/data.length);
        /* rotolamento: rumore filtrato continuo, guadagno dal moto vero */
        var rollSrc = audioCtx.createBufferSource();
        rollSrc.buffer = noiseBuf; rollSrc.loop = true;
        var rollFilter = audioCtx.createBiquadFilter();
        rollFilter.type = "lowpass"; rollFilter.frequency.value = 420;
        rollGain = audioCtx.createGain(); rollGain.gain.value = 0;
        rollSrc.connect(rollFilter); rollFilter.connect(rollGain);
        rollGain.connect(audioCtx.destination);
        rollSrc.start();
      }
      if(audioCtx.state === "suspended") audioCtx.resume();
      return audioCtx;
    }catch(e){ return null; }
  }
  function click(type, impact){
    var now = performance.now();
    if(lastClickByType[type] && now - lastClickByType[type] < 36) return;
    lastClickByType[type] = now;
    var ctx = ensureAudio();
    if(!ctx) return;
    var vol = clamp(impact/11, .03, .5);
    var src = ctx.createBufferSource(); src.buffer = noiseBuf;
    var filter = ctx.createBiquadFilter();
    var osc = ctx.createOscillator(); osc.type = "sine";
    var dur = .09, oscVol = vol*.5;
    if(type === "floor" || type === "table"){
      filter.type = "lowpass"; filter.frequency.value = 520 + Math.random()*260;
      osc.frequency.value = 95 + Math.random()*45; dur = .11; oscVol = vol*.85;
    }else if(type === "wall"){
      filter.type = "bandpass"; filter.frequency.value = 720 + Math.random()*420; filter.Q.value = 8;
      osc.frequency.value = 210 + Math.random()*90;
    }else{ /* dado contro dado: schiocco più acuto e breve */
      filter.type = "bandpass"; filter.frequency.value = 2300 + Math.random()*1200; filter.Q.value = 7;
      osc.frequency.value = 640 + Math.random()*260; dur = .06; oscVol = vol*.3;
    }
    var gain = ctx.createGain();
    gain.gain.setValueAtTime(vol, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(.0001, ctx.currentTime + dur);
    src.connect(filter); filter.connect(gain); gain.connect(ctx.destination);
    src.start(); src.stop(ctx.currentTime + dur + .02);
    var og = ctx.createGain();
    og.gain.setValueAtTime(oscVol, ctx.currentTime);
    og.gain.exponentialRampToValueAtTime(.0001, ctx.currentTime + dur*.8);
    osc.connect(og); og.connect(ctx.destination);
    osc.start(); osc.stop(ctx.currentTime + dur);
  }
  function vibrate(pattern){
    var now = performance.now();
    if(now - lastVibrate < 110) return;
    lastVibrate = now;
    /* senza un gesto dell'utente il browser blocca e logga errore */
    if(navigator.vibrate &&
       (!navigator.userActivation || navigator.userActivation.hasBeenActive))
      try{ navigator.vibrate(pattern); }catch(e){}
  }
  function updateRollingSound(){
    if(!audioCtx || !rollGain) return;
    var intensity = 0;
    if(anim){
      items.forEach(function(it){
        var b = it.body;
        if(b.active && b.grounded && !b.asleep){
          var sp = Math.sqrt(b.v.x*b.v.x + b.v.z*b.v.z);
          var an = Math.sqrt(b.w.x*b.w.x + b.w.y*b.w.y + b.w.z*b.w.z);
          intensity += clamp(sp*.22 + an*.045, 0, 1);
        }
      });
    }
    var target = soundOn ? clamp(intensity*.055, 0, .15) : 0;
    rollGain.gain.setTargetAtTime(target, audioCtx.currentTime, .05);
  }

  /* ---------- vassoio, luci, particelle ---------- */
  function leatherTexture(){
    var c = document.createElement("canvas"); c.width = 640; c.height = 400;
    var ctx = c.getContext("2d"), rnd = seededRand("cuoio");
    ctx.fillStyle = "#33200f"; ctx.fillRect(0,0,640,400);
    var g = ctx.createRadialGradient(320,190,40,320,200,430);
    g.addColorStop(0,"#4a2f18"); g.addColorStop(.6,"#38220f"); g.addColorStop(1,"#201204");
    ctx.fillStyle = g; ctx.fillRect(0,0,640,400);
    for(var i=0;i<9000;i++){
      ctx.fillStyle = rnd()<.5 ? "rgba(0,0,0,"+(rnd()*.22)+")" : "rgba(255,205,150,"+(rnd()*.07)+")";
      ctx.fillRect(rnd()*640, rnd()*400, 1.8, 1.2);
    }
    ctx.strokeStyle = "rgba(232,196,130,.34)"; ctx.lineWidth = 2.4;
    ctx.setLineDash([9,7]); ctx.strokeRect(26,26,588,348); ctx.setLineDash([]);
    ctx.strokeStyle = "rgba(232,196,130,.15)"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(320,200,104,0,7); ctx.stroke();
    ctx.beginPath(); ctx.arc(320,200,88,0,7); ctx.stroke();
    ctx.save(); ctx.translate(320,200); ctx.rotate(Math.PI/4);
    ctx.strokeRect(-62,-62,124,124); ctx.restore();
    var tex = new THREE.CanvasTexture(c);
    if(THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    return tex;
  }
  function woodTexture(){
    var c = document.createElement("canvas"); c.width = 512; c.height = 128;
    var ctx = c.getContext("2d"), rnd = seededRand("legno");
    ctx.fillStyle = "#5a3a1c"; ctx.fillRect(0,0,512,128);
    for(var i=0;i<46;i++){
      var y = rnd()*128;
      ctx.strokeStyle = rnd()<.55 ? "rgba(38,20,6,"+(.25+rnd()*.4)+")"
                                   : "rgba(196,138,74,"+(.16+rnd()*.3)+")";
      ctx.lineWidth = .8 + rnd()*3.2;
      ctx.beginPath(); ctx.moveTo(-6,y);
      ctx.bezierCurveTo(150, y+(rnd()-.5)*14, 350, y+(rnd()-.5)*14, 518, y+(rnd()-.5)*8);
      ctx.stroke();
    }
    var tex = new THREE.CanvasTexture(c);
    if(THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    return tex;
  }
  function softDotTexture(){
    var c = document.createElement("canvas"); c.width = c.height = 64;
    var ctx = c.getContext("2d");
    var g = ctx.createRadialGradient(32,32,2,32,32,30);
    g.addColorStop(0,"rgba(255,255,255,1)");
    g.addColorStop(.4,"rgba(255,255,255,.55)");
    g.addColorStop(1,"rgba(255,255,255,0)");
    ctx.fillStyle = g; ctx.fillRect(0,0,64,64);
    return new THREE.CanvasTexture(c);
  }
  var trayLeatherTex = null, trayWoodTex = null;
  function buildTray(){
    if(!trayLeatherTex) trayLeatherTex = leatherTexture();
    if(!trayWoodTex) trayWoodTex = woodTexture();
    tray = new THREE.Group();
    var floor = new THREE.Mesh(
      new THREE.BoxGeometry(BX*2+.56, .18, BZ*2+.56),
      new THREE.MeshStandardMaterial({ map:trayLeatherTex, roughness:.86, metalness:0,
                                       envMapIntensity:.3 }));
    floor.position.y = -.09;
    floor.receiveShadow = true;
    tray.add(floor);
    var wood = new THREE.MeshStandardMaterial({ map:trayWoodTex, roughness:.52,
                                                metalness:.05, envMapIntensity:.55 });
    var railGeoLong = THREE.RoundedBoxGeometry
      ? new THREE.RoundedBoxGeometry(BX*2+.84, .46, .3, 3, .09)
      : new THREE.BoxGeometry(BX*2+.84, .46, .3);
    var railGeoShort = THREE.RoundedBoxGeometry
      ? new THREE.RoundedBoxGeometry(.3, .46, BZ*2+.84, 3, .09)
      : new THREE.BoxGeometry(.3, .46, BZ*2+.84);
    [[0, BZ+.15, railGeoLong],[0, -BZ-.15, railGeoLong]].forEach(function(r){
      var m = new THREE.Mesh(r[2], wood);
      m.position.set(r[0], .13, r[1]); m.castShadow = true; m.receiveShadow = true;
      tray.add(m);
    });
    [[BX+.15,0],[-BX-.15,0]].forEach(function(r){
      var m = new THREE.Mesh(railGeoShort, wood);
      m.position.set(r[0], .13, r[1]); m.castShadow = true; m.receiveShadow = true;
      tray.add(m);
    });
    scene.add(tray);
  }
  function makeAmbientEmbers(){
    var n = 42, posArr = new Float32Array(n*3), speeds = [];
    for(var i=0;i<n;i++){
      posArr[i*3] = (Math.random()-.5)*BX*2;
      posArr[i*3+1] = Math.random()*2.4;
      posArr[i*3+2] = (Math.random()-.5)*BZ*2;
      speeds.push(.12 + Math.random()*.3);
    }
    var geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(posArr,3));
    var mat = new THREE.PointsMaterial({ size:.055, map:softDotTexture(), color:0xffa04a,
      transparent:true, opacity:.55, depthWrite:false, blending:THREE.AdditiveBlending });
    ambient = { points:new THREE.Points(geo, mat), speeds:speeds };
    scene.add(ambient.points);
  }
  function burst(origin, kind){
    if(reducedMotion()) return;
    var n = kind === "crit" ? 90 : 46;
    var posArr = new Float32Array(n*3), vels = [];
    for(var i=0;i<n;i++){
      posArr[i*3] = origin.x; posArr[i*3+1] = origin.y; posArr[i*3+2] = origin.z;
      var a = Math.random()*Math.PI*2, sp = .5 + Math.random()*1.7;
      vels.push(V(Math.cos(a)*sp, 1.1 + Math.random()*2.1, Math.sin(a)*sp));
    }
    var geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(posArr,3));
    var mat = new THREE.PointsMaterial({
      size: kind === "crit" ? .1 : .24, map:softDotTexture(),
      color: kind === "crit" ? 0xffb85c : 0x9a938a,
      transparent:true, opacity: kind === "crit" ? .95 : .34, depthWrite:false,
      blending: kind === "crit" ? THREE.AdditiveBlending : THREE.NormalBlending });
    var points = new THREE.Points(geo, mat);
    scene.add(points);
    bursts.push({ points:points, vels:vels, life:0, max: kind === "crit" ? 1.5 : 1.9,
                  kind:kind });
    if(flashLight){
      flashLight.position.copy(origin).y += .8;
      flashLight.color.set(kind === "crit" ? 0xffa63c : 0x8a97a5);
      flashLight.intensity = kind === "crit" ? 26 : 8;
    }
  }
  function updateParticles(dt){
    if(ambient && ambient.points.visible){
      var arr = ambient.points.geometry.attributes.position.array;
      for(var i=0;i<ambient.speeds.length;i++){
        arr[i*3+1] += ambient.speeds[i]*dt;
        arr[i*3] += Math.sin(elapsed*1.7 + i)*.12*dt;
        if(arr[i*3+1] > 2.7){
          arr[i*3+1] = .05;
          arr[i*3] = (Math.random()-.5)*BX*2;
          arr[i*3+2] = (Math.random()-.5)*BZ*2;
        }
      }
      ambient.points.geometry.attributes.position.needsUpdate = true;
    }
    bursts = bursts.filter(function(b){
      b.life += dt;
      var arr = b.points.geometry.attributes.position.array;
      for(var i=0;i<b.vels.length;i++){
        var v = b.vels[i];
        v.y += (b.kind === "crit" ? 1.15 : .55)*dt;
        v.multiplyScalar(Math.exp(-1.5*dt));
        arr[i*3] += v.x*dt; arr[i*3+1] += v.y*dt; arr[i*3+2] += v.z*dt;
      }
      b.points.geometry.attributes.position.needsUpdate = true;
      b.points.material.opacity = (b.kind === "crit" ? .95 : .34) *
        clamp(1 - b.life/b.max, 0, 1);
      if(b.life >= b.max){
        scene.remove(b.points);
        b.points.geometry.dispose(); b.points.material.dispose();
        return false;
      }
      return true;
    });
    if(flashLight && flashLight.intensity > 0)
      flashLight.intensity = Math.max(0, flashLight.intensity - dt*30);
  }

  /* 1.5.1: in finestra piccola (pannello Dadi staccato o telefono) il
     vassoio è lo stesso ma i dadi sembravano sbattere troppo sulle
     pareti. La velocità iniziale scala con la larghezza del palco
     (riferimento ~760px della sezione Dadi principale = energia
     piena, minimo -12%) e la parete restituisce un filo meno:
     finestra principale desktop intatta, fisica vera e lettura a
     dado fermo invariate. */
  function trayEnergyScale(){
    if(!wrap) return 1;
    var w = wrap.clientWidth || 0;
    if(w < 10) return 0.88;
    /* 2.1.0: proporzionale in entrambe le direzioni — palco piccolo
       più gentile (come 1.5.1), palco grande un filo più energico
       perché il vassoio è davvero più largo. Riferimento 760px. */
    return clamp(Math.sqrt(w/760), 0.84, 1.02);
  }

  /* ---------- lancio fisico ---------- */
  /* 4.3.0: interruzione esplicita del tiro in volo. Ferma la
     fisica senza leggere nessuna faccia: nessun risultato,
     nessuna cronologia. Il token e l'UI li invalida 04-dadi
     (cancelRoll); qui si ferma solo la scena. */
  function cancelRoll(reason){
    var was = !!anim;
    anim = null;
    holdPreview = null;
    mode = "idle";
    updateRollingSound();
    if(pendingTrayResize){ pendingTrayResize = false; resize(); }
    setBadge(reason === "webgl"
      ? "Grafica 3D interrotta: tiro annullato, nessun risultato"
      : "Tiro interrotto: nessun risultato");
    renderOnce(); wakeLoop();
    return was;
  }
  function throwSpecs(specs, opts, cb){
    ensure();
    if(!ok || !specs || !specs.length) return false;
    previewSpin = false;
    holdPreview = null;
    lastStaticKey = null;
    $("#dieFace").hidden = true;
    ensureAudio();
    anim = null; /* un nuovo lancio sostituisce quello in corso */
    lastSpecs = specs;
    lastStates = null;
    var batches = [], curBatch = [];
    specs.forEach(function(sp, i){
      if(curBatch.length >= MAX_VISUAL && sp.logical !== specs[i-1].logical){
        batches.push(curBatch); curBatch = [];
      }
      curBatch.push(sp);
    });
    if(curBatch.length) batches.push(curBatch);
    var readings = specs.map(function(){ return null; });
    var batchIdx = 0, settledBefore = 0, batchOffset = 0;
    function startBatch(){
      var batch = batches[batchIdx];
      var indices = batch.map(function(_, j){ return batchOffset + j; });
      buildItems(batch, indices);
      var bodies = items.map(function(it){ return it.body; });
      var throwOpts = {};
      if(opts && opts.throwOpts){
        throwOpts.dirX = opts.throwOpts.dirX;
        throwOpts.dirZ = opts.throwOpts.dirZ;
        throwOpts.speed = opts.throwOpts.speed;
        throwOpts.spawn = opts.throwOpts.spawn || null;
      }
      throwOpts.reduced = !!(opts && opts.reduced);
      throwOpts.energyScale = trayEnergyScale();
      if(DiceEngine.PARAMS){
        DiceEngine.PARAMS.wallRest = clamp(
          0.46 - (1 - throwOpts.energyScale) * 0.65, 0.34, 0.48);
        DiceEngine.PARAMS.wallMu = clamp(
          0.25 + (1 - throwOpts.energyScale) * 0.5, 0.18, 0.45);
      }
      if(throwOpts.spawn && typeof BraciereDiceGesture !== "undefined"){
        var sp = throwOpts.spawn;
        BraciereDiceGesture.makeSpawnThrow(DiceEngine, bodies, {
          x:sp.x, z:sp.z, dirX:sp.dirX, dirZ:sp.dirZ, speed:sp.speed,
          vy:sp.vy, height:sp.height, reduced:throwOpts.reduced,
          energyScale:throwOpts.energyScale }, Math.random);
      }else{
        DiceEngine.makeThrow(bodies, throwOpts, Math.random);
      }
      mode = "throwing";
      setBadge(batches.length > 1
        ? "gruppo " + (batchIdx+1) + " di " + batches.length : null);
      anim = {
        bodies: bodies, t: 0, rounds: 0,
        onSettledBatch: function(batchReadings){
          batchReadings.forEach(function(v, j){
            readings[batchOffset + j] = v;
          });
          settledBefore += batch.length;
          batchOffset += batch.length;
          batchIdx++;
          if(batchIdx < batches.length){
            if(cb && cb.onProgress) cb.onProgress(settledBefore, specs.length);
            startBatch();
          }else{
            anim = null;
            mode = "settled";
            if(pendingTrayResize){
              pendingTrayResize = false;
              resize();
            }
            syncMeshes(null);
            updateRollingSound();
            if(cb && cb.onDone) cb.onDone(readings);
          }
        },
        validate: opts && opts.validate,
        readingsSoFar: readings,
        batchStart: batchOffset,
        onProgress: function(){
          if(!cb || !cb.onProgress) return;
          var settled = settledBefore + items.filter(function(it){
            return it.body.settled && !it.body.cocked;
          }).length;
          cb.onProgress(Math.min(settled, specs.length), specs.length);
        }
      };
      accumulator = 0;
      syncMeshes(null);
    }
    startBatch();
    wakeLoop();
    return true;
  }
  function handleSettled(){
    if(!anim) return;
    var bodies = anim.bodies;
    if(!DiceEngine.allSettled(bodies)) return;
    var badItems = items.filter(function(it){ return it.body.cocked; });
    var batchReadings = items.map(function(it){
      return DiceEngine.read(it.body).value;
    });
    var rejectIdx = [];
    if(!badItems.length && anim.validate){
      var full = anim.readingsSoFar.slice();
      batchReadings.forEach(function(v, j){ full[anim.batchStart + j] = v; });
      rejectIdx = anim.validate(full) || [];
      rejectIdx = rejectIdx.filter(function(si){
        return si >= anim.batchStart && si < anim.batchStart + items.length;
      });
    }
    var toRethrow = badItems.slice();
    rejectIdx.forEach(function(si){
      var it = items[si - anim.batchStart];
      if(it && toRethrow.indexOf(it) < 0) toRethrow.push(it);
    });
    if(toRethrow.length && anim.rounds < (rejectIdx.length ? 80 : 6)){
      anim.rounds++;
      var cocked = badItems.length > 0;
      setBadge(cocked
        ? (badItems.some(function(it){ return it.body.out; })
            ? "dado fuori dal vassoio: rilanciato"
            : "dado viziato: rilanciato")
        : "valore fuori intervallo: rilanciato");
      var avoid = items.filter(function(it){
        return toRethrow.indexOf(it) < 0;
      }).map(function(it){ return { x:it.body.p.x, z:it.body.p.z }; });
      toRethrow.forEach(function(it){ it.reported = false; });
      DiceEngine.makeThrow(toRethrow.map(function(it){ return it.body; }),
        { gentle:true, avoid:avoid, reduced:reducedMotion(),
          energyScale:trayEnergyScale() }, Math.random);
      anim.t = 0;
      return;
    }
    var done = anim.onSettledBatch;
    done(batchReadings);
  }
  function markResults(states){
    lastStates = states;
    var anyDiscarded = false, anyCrit = false;
    items.forEach(function(it){
      var st = states[it.specIdx];
      if(!st) return;
      it.state = st.state || "";
      it.crit = !!st.crit;
      it.fumble = !!st.fumble;
      if(it.state === "scartato") anyDiscarded = true;
      it.mesh.material = materialsFor(it);
      if(it.crit){ burst(it.mesh.position.clone(), "crit"); anyCrit = true; }
      else if(it.fumble) burst(it.mesh.position.clone(), "fumble");
    });
    if(anyCrit) vibrate([18,45,32]);
    else vibrate(12);
    if(anyDiscarded) setBadge("dado chiaro = scartato");
    else if(lastSpecs && lastSpecs.length > MAX_VISUAL)
      setBadge("+" + (lastSpecs.length-MAX_VISUAL) + " dadi nel dettaglio");
    else setBadge(null);
    renderOnce();
  }

  /* ---------- anteprima shake (3.0.0 modulo G) ----------
     Dadi "tenuti in mano": seguono il puntatore tremando in
     proporzione all'agitazione. Solo visiva: alla release
     throwSpecs ricostruisce i corpi e li ri-orienta a caso
     (uniforme), quindi questa posa non guida il risultato. */
  function trayPoint(clientX, clientY){
    if(!ok || !camera || !wrap) return null;
    var rect = wrap.getBoundingClientRect();
    if(rect.width < 10 || rect.height < 10) return null;
    var v = new THREE.Vector3(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1, 0.5).unproject(camera);
    var dir = v.sub(camera.position);
    if(Math.abs(dir.y) < 1e-6) return null;
    /* piano alla quota della mano: il dado appare sotto il dito,
       non spostato dalla prospettiva come sul fondo */
    var t = (1.35 - camera.position.y) / dir.y;
    if(!(t > 0)) return null;
    var x = camera.position.x + dir.x * t;
    var z = camera.position.z + dir.z * t;
    return { x: clamp(x, -(BX - 0.62), BX - 0.62),
             z: clamp(z, -(BZ - 0.62), BZ - 0.62),
             inside: Math.abs(x) <= BX && Math.abs(z) <= BZ };
  }
  /* owner: "preview" (preparato in vassoio, default), "button"
     (tasto dado/Lancia tenuto premuto), "tray" (mano nel
     vassoio). Solo il proprietario muove/chiude la presa.
     4.3.0: afferrare durante il volo interrompe il tiro in
     corso (via hook di 04-dadi: token invalidato, niente
     cronologia) e i dadi passano subito in mano agitabili.
     L'anteprima preparato NON passa di qui durante il volo:
     previewPrepared la mette in coda. */
  function holdStart(specs, point, owner){
    if(!specs || !specs.length || !point) return false;
    if(typeof BraciereDiceGesture === "undefined") return false;
    var interrupted = !!anim;
    if(anim && typeof window !== "undefined" &&
       typeof window.__braciereCancelRoll === "function")
      window.__braciereCancelRoll("afferra");
    if(!ok || anim) return false;
    previewSpin = false;
    lastStaticKey = null;
    $("#dieFace").hidden = true;
    buildItems(specs.slice(0, MAX_VISUAL));
    var maxRadius = 0;
    items.forEach(function(it){ maxRadius = Math.max(maxRadius, it.body.radius); });
    holdPreview = {
      owner: owner || "preview",
      point: { x:point.x, z:point.z },
      smooth: { x:point.x, z:point.z },
      energy: 0, t: 0,
      offsets: BraciereDiceGesture.clusterOffsets(
        items.length, maxRadius * 2 * 0.94),
      axes: items.map(function(_, i){
        var a = i * 2.39996;
        return new THREE.Vector3(Math.cos(a), 0.55, Math.sin(a)).normalize();
      })
    };
    items.forEach(function(it){
      it.body.active = true; it.body.asleep = false; it.body.settled = false;
    });
    mode = "hold";
    setBadge(interrupted
      ? "Tiro interrotto, nessun risultato — agita e rilascia per lanciare"
      : "Agita e rilascia per lanciare");
    updateHold(0);
    syncMeshes(null);
    renderOnce();
    wakeLoop();
    return true;
  }
  function holdMove(point, energy, owner){
    if(!holdPreview || !point) return;
    if(owner && holdPreview.owner !== owner) return;
    holdPreview.point.x = clamp(point.x, -(BX - 0.62), BX - 0.62);
    holdPreview.point.z = clamp(point.z, -(BZ - 0.62), BZ - 0.62);
    holdPreview.energy = clamp(energy || 0, 0, 3);
  }
  var _holdQ = null;
  function updateHold(dt){
    if(!holdPreview) return;
    holdPreview.t += dt;
    var k = dt > 0 ? 1 - Math.exp(-dt * 16) : 1; /* inseguimento morbido */
    holdPreview.smooth.x += (holdPreview.point.x - holdPreview.smooth.x) * k;
    holdPreview.smooth.z += (holdPreview.point.z - holdPreview.smooth.z) * k;
    if(!_holdQ && typeof THREE !== "undefined") _holdQ = new THREE.Quaternion();
    var reduced = reducedMotion();
    items.forEach(function(it, i){
      var pose = BraciereDiceGesture.holdPose(holdPreview.smooth,
        holdPreview.offsets[i], holdPreview.t, holdPreview.energy, i, reduced);
      it.body.p.x = clamp(pose.x, -(BX - 0.3), BX - 0.3);
      it.body.p.y = pose.y;
      it.body.p.z = clamp(pose.z, -(BZ - 0.3), BZ - 0.3);
      if(dt > 0 && !reduced && _holdQ){
        _holdQ.setFromAxisAngle(holdPreview.axes[i],
          dt * (2.1 + holdPreview.energy * 3.4));
        var q = it.body.q;
        var cur = new THREE.Quaternion(q.x, q.y, q.z, q.w).premultiply(_holdQ);
        q.x = cur.x; q.y = cur.y; q.z = cur.z; q.w = cur.w;
      }
      it.body.prevP.x = it.body.p.x; it.body.prevP.y = it.body.p.y;
      it.body.prevP.z = it.body.p.z;
      it.body.prevQ.x = it.body.q.x; it.body.prevQ.y = it.body.q.y;
      it.body.prevQ.z = it.body.q.z; it.body.prevQ.w = it.body.q.w;
      DiceEngine.updateWorldVerts(it.body);
    });
  }
  function holdCancel(visual, owner){
    if(!holdPreview) return false;
    if(owner && holdPreview.owner !== owner) return false;
    holdPreview = null;
    setBadge(null);
    if(visual && visual.length) showStatic(visual);
    else idle();
    return true;
  }
  function holdOwner(){ return holdPreview ? holdPreview.owner : null; }

  /* ---------- scena ---------- */
  function resize(){
    if(!ok || !wrap) return;
    var w = wrap.clientWidth, h = wrap.clientHeight;
    if(w < 10 || h < 10) return;
    /* vassoio proporzionale al palco: mai a metà rotolamento */
    var want = desiredTrayScale(w, h);
    if(Math.abs(want.x - trayScaleX) > .04 ||
       Math.abs(want.z - trayScaleZ) > .04){
      if(anim) pendingTrayResize = true;
      else applyTrayScale(want.x, want.z);
    }
    renderer.setSize(w, h, false);
    camera.aspect = w/h;
    /* 2.1.0: distanza continua che inquadra tutto il vassoio (bordi
       inclusi) a qualunque dimensione di finestra: niente più salti
       a scaglioni né vassoio tagliato ai lati in finestre strette. */
    var tanHalf = Math.tan(20 * Math.PI / 180); /* FOV verticale 40 */
    var dWide = (BX + .45) / (tanHalf * camera.aspect);
    var dTall = ((BZ + .5) * .72 + .35) / tanHalf;
    var d = clamp(Math.max(dWide, dTall), 6.0, 13.5);
    /* prospettiva un po' più bassa e ravvicinata, come al tavolo */
    camera.position.set(0, d*.60, d*.80);
    camera.lookAt(0, -.02, .10);
    camera.updateProjectionMatrix();
    if(mode === "static" || mode === "idle") poseStatic();
    else syncMeshes(null);
    renderOnce();
    wakeLoop();
  }
  function renderOnce(){ if(ok) renderer.render(scene, camera); }
  var stepEvents = [];
  /* Il loop gira solo quando serve: palco visibile (braci, anteprima)
     o tiro in corso. Se il palco viene nascosto a metà tiro (overlay
     chiuso, cambio sezione) la fisica continua comunque fino a dadi
     fermi: l'iniziativa non resta mai appesa. */
  function wakeLoop(){
    if(!ok || loopRunning) return;
    loopRunning = true;
    requestAnimationFrame(loop);
  }
  function loop(now){
    loopRunning = false;
    if(!ok) return;
    if(document.hidden){ lastTime = now; return; }
    var dtRaw = Math.min(.05, (now-lastTime)/1000 || .016);
    lastTime = now;
    var rect = wrap ? wrap.getBoundingClientRect() : { width:0, height:0 };
    var visible = rect.width >= 10 && rect.height >= 10;
    if(visible){
      elapsed += dtRaw;
      frameEMA = frameEMA*.94 + (dtRaw*1000)*.06;
      if(++frameCount % 90 === 0 && frameEMA > 25 && quality > 0){
        quality--;
        renderer.setPixelRatio(quality === 1 ? Math.min(window.devicePixelRatio||1, 1.4) : 1);
        resize();
      }
      if(emberLight)
        emberLight.intensity = 13 + Math.sin(elapsed*7.3)*1.7 + Math.sin(elapsed*13.7)*1.2;
    }
    if(anim){
      /* timestep fisico fisso, indipendente dal refresh rate */
      accumulator += dtRaw;
      var guard = 0;
      while(accumulator >= STEP && anim && guard++ < 24){
        stepEvents.length = 0;
        DiceEngine.step(anim.bodies, STEP, stepEvents);
        anim.t += STEP;
        accumulator -= STEP;
        stepEvents.forEach(function(ev){
          click(ev.type, ev.impact);
          if(ev.impact > 5.6) vibrate(9);
        });
        var newly = false;
        items.forEach(function(it){
          if(it.body.settled && !it.body.cocked && !it.reported){
            it.reported = true; newly = true;
          }
        });
        if(newly && anim.onProgress) anim.onProgress();
        handleSettled();
      }
      if(accumulator > STEP*4) accumulator = 0;
      if(visible) syncMeshes(clamp(accumulator/STEP, 0, 1));
      updateRollingSound();
    }else if(visible){
      if(holdPreview) updateHold(dtRaw);
      syncMeshes(null);
      if(previewSpin && items.length && typeof THREE !== "undefined"){
        var ang = dtRaw * .55;
        items.forEach(function(it){
          if(it.mesh.visible)
            it.mesh.rotateOnWorldAxis(new THREE.Vector3(0,1,0), ang);
        });
      }
    }
    if(visible){
      updateParticles(dtRaw);
      renderOnce();
    }
    if(anim || visible) wakeLoop();
  }
  /* WebGL creato solo al primo uso vero (sezione Dadi o un tiro):
     una finestra staccata Schede/Mostri non consuma un contesto GPU
     né gira a vuoto. */
  function ensure(){
    if(initTried) return ok;
    initTried = true;
    wrap = $("#diceCanvasWrap");
    try{
      if(typeof THREE === "undefined" || typeof DiceEngine === "undefined" ||
         !window.WebGLRenderingContext) throw new Error("no-webgl");
      renderer = new THREE.WebGLRenderer({ antialias:true, alpha:true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio||1, 2));
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFShadowMap;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.13;
      if(THREE.SRGBColorSpace) renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.domElement.setAttribute("aria-hidden","true");
      wrap.appendChild(renderer.domElement);
      wrap.appendChild($("#diceBadge"));
      renderer.domElement.addEventListener("webglcontextlost", function(e){
        e.preventDefault(); ok = false;
        $("#dieFace").hidden = false;
        /* 4.3.0: contesto perso a meta' volo = tiro annullato.
           MAI leggere le facce dei dadi in aria (prima lo faceva
           e inventava un risultato). Token/UI/broadcast li
           chiude cancelRoll di 04-dadi via hook. */
        var wasAnim = !!anim;
        anim = null;
        holdPreview = null;
        mode = "idle";
        if(typeof BraciereDiceGesture !== "undefined" &&
           BraciereDiceGesture.flow)
          BraciereDiceGesture.flow.contextLost();
        if(wasAnim && typeof window.__braciereCancelRoll === "function")
          window.__braciereCancelRoll("webgl");
        else if(wasAnim)
          setBadge("Grafica 3D interrotta: tiro annullato, nessun risultato");
      });
      scene = new THREE.Scene();
      camera = new THREE.PerspectiveCamera(40, 1.6, .1, 60);
      try{
        var envScene = new THREE.Scene();
        var mkPanel = function(color, intensity, x,y,z, w,h){
          var m = new THREE.Mesh(new THREE.PlaneGeometry(w,h),
            new THREE.MeshBasicMaterial({ color:new THREE.Color(color).multiplyScalar(intensity) }));
          m.position.set(x,y,z); m.lookAt(0,0,0); envScene.add(m);
        };
        mkPanel(0xffd9a8, 5, 3, 6, 3, 7, 4);
        mkPanel(0x9db8ff, 2.2, -6, 3, -2, 6, 4);
        mkPanel(0xff7a2c, 2.6, -4, 1.2, 5, 4, 2.4);
        mkPanel(0x3a2a18, 1, 0, -6, 0, 10, 10);
        var pmrem = new THREE.PMREMGenerator(renderer);
        scene.environment = pmrem.fromScene(envScene, .05).texture;
        if("environmentIntensity" in scene) scene.environmentIntensity = .55;
      }catch(e){ /* senza ambiente i dadi restano leggibili */ }
      scene.add(new THREE.HemisphereLight(0xfff2dd, 0x3a2412, .5));
      var key = new THREE.DirectionalLight(0xffe3ba, 2.7);
      keyLight = key;
      key.position.set(4.2, 7.5, 3.4);
      key.castShadow = true;
      key.shadow.mapSize.set(2048,2048);
      key.shadow.camera.left = -(BX + 2); key.shadow.camera.right = BX + 2;
      key.shadow.camera.top = BZ + 2.4; key.shadow.camera.bottom = -(BZ + 2.4);
      key.shadow.camera.far = 22;
      key.shadow.bias = -0.0003;
      key.shadow.radius = 3;
      scene.add(key);
      var fill = new THREE.DirectionalLight(0xaec6ff, .75);
      fill.position.set(-5, 3.2, -2.6);
      scene.add(fill);
      emberLight = new THREE.PointLight(0xff7a2c, 13, 13, 2);
      emberLight.position.set(-3.9, 1.7, 2.6);
      scene.add(emberLight);
      flashLight = new THREE.PointLight(0xffa63c, 0, 9, 2);
      flashLight.position.set(0, 1.4, 0);
      scene.add(flashLight);
      buildTray();
      makeAmbientEmbers();
      ok = true;
      $("#dieFace").hidden = true;
      if(window.ResizeObserver) new ResizeObserver(resize).observe(wrap);
      window.addEventListener("resize", resize);
      document.addEventListener("visibilitychange", function(){
        if(!document.hidden) wakeLoop();
      });
      resize();
      wakeLoop();
    }catch(e){
      ok = false;
      var face = $("#dieFace");
      if(face) face.hidden = false;
    }
    return ok;
  }
  function setFinish(name){
    if(!FINISHES[name]) return;
    if(name === finishName) return;
    finishName = name;
    if(!ok) return;
    /* ricolora sul posto: pose e fisica non si toccano */
    items.forEach(function(it){ it.mesh.material = materialsFor(it); });
    renderOnce();
  }
  function setSound(on){
    soundOn = !!on;
    if(!soundOn && rollGain && audioCtx)
      rollGain.gain.setTargetAtTime(0, audioCtx.currentTime, .03);
  }
  function debugState(){
    return {
      mode: mode, rolling: !!anim, energyScale: trayEnergyScale(),
      trayScale: TRAY_SCALE, trayScaleX: trayScaleX, trayScaleZ: trayScaleZ,
      bounds: { x: BX, z: BZ },
      stage: wrap ? { w: wrap.clientWidth, h: wrap.clientHeight } : null,
      cameraDistance: camera ? camera.position.length() : null,
      items: items.map(function(it){
        var r = DiceEngine.read(it.body);
        return {
          shape: it.spec.shape, role: it.spec.role, specIdx: it.specIdx,
          labels: it.spec.labels, state: it.state,
          pos: [it.body.p.x, it.body.p.y, it.body.p.z],
          reading: r.value, alignment: r.alignment,
          settled: it.body.settled, cocked: it.body.cocked, asleep: it.body.asleep
        };
      })
    };
  }
  /* Niente WebGL all'avvio: ensure() lo crea al primo uso (mai in
     modalità giocatori, dove i dadi non servono). */
  var api = { throwSpecs: throwSpecs, markResults: markResults,
    resize: resize, showStatic: showStatic, idle: idle,
    ensure: function(){
      return window.__BRACIERE_PLAYER_MODE__ ? false : ensure();
    },
    setFinish: setFinish, setCustomFinish: setCustomFinish, setSound: setSound, debugState: debugState,
    setPreviewSpin: function(on){
      previewSpin = !!on && !reducedMotion();
      if(previewSpin) wakeLoop();
    },
    trayPoint: trayPoint, holdStart: holdStart,
    holdMove: holdMove, holdCancel: holdCancel, holdOwner: holdOwner,
    cancelRoll: cancelRoll,
    badge: setBadge,
    /* bounds reali correnti del vassoio (scala finestra inclusa) */
    bounds: function(){ return { x:BX, z:BZ }; },
    available: function(){ return ok; },
    rolling: function(){ return !!anim; } };
  if(typeof window !== "undefined") window.__braciereDice = api;
  return api;
})();
var historyFilter = "tutte";
var editingHistoryId = null;
function renderHistory(){
  if(!isShown($("#tab-dadi"))) return;
  var ul = $("#historyList");
  $$("[data-history-filter]").forEach(function(b){
    b.setAttribute("aria-pressed",
      b.getAttribute("data-history-filter") === historyFilter ? "true" : "false");
  });
  if(!state.history.length){
    ul.innerHTML = '<li class="history-empty" style="border:0">Nessun tiro ancora. Il primo 20 naturale ti aspetta.</li>';
    return;
  }
  var rows = state.history.map(function(h, idx){ return { h:h, idx:idx }; })
    .filter(function(r){
      return historyFilter !== "importanti" || r.h.important;
    });
  if(!rows.length){
    ul.innerHTML = '<li class="history-empty" style="border:0">Nessun tiro importante: tocca ★ su una voce per segnarla.</li>';
    return;
  }
  ul.innerHTML = rows.map(function(r){
    var h = r.h, idx = r.idx;
    var cls = (h.nat === 20 ? "crit" : h.nat === 1 ? "fumble" : "") +
      (h.important ? " important" : "");
    var time = new Date(h.time).toLocaleTimeString("it-IT",{hour:"2-digit",minute:"2-digit"});
    var title = rollTitle(h);
    var middle = editingHistoryId === h.id
      ? '<span class="rename-row"><input type="text" maxlength="80" data-rename-input="' +
        esc(h.id) + '" value="' + esc(h.name || "") +
        '" placeholder="Nome del tiro (vuoto = senza nome)" aria-label="Nuovo nome del tiro">' +
        '<button type="button" class="btn small primary" data-rename-save="' + esc(h.id) + '">Salva</button>' +
        '<button type="button" class="btn small" data-rename-cancel="1">Annulla</button></span>'
      : '<span class="hm"><span class="hl">' + (h.important ? "★ " : "") +
        esc(title) + '</span><br>' +
        '<span class="hd">' +
        (h.name && h.name !== h.label ? esc(h.label) + " · " : "") +
        esc(h.formula) + " · " + esc(h.detail) + "</span></span>";
    return '<li class="' + cls + '"><span class="hn">' + h.total + '</span>' +
      middle +
      "<time>" + time + "</time>" +
      '<button type="button" class="hbtn star" data-history-star="' + idx +
        '" aria-pressed="' + (h.important ? "true" : "false") +
        '" title="' + (h.important ? "Togli dai tiri importanti" : "Segna come tiro importante") +
        '" aria-label="' + (h.important ? "Togli dai tiri importanti" : "Segna come tiro importante") +
        '">★</button>' +
      '<button type="button" class="hbtn" data-history-rename="' + idx +
        '" title="Rinomina questo tiro" aria-label="Rinomina il tiro ' + esc(title) + '">✎</button>' +
      (parseFormula(h.formula)
        ? '<button type="button" class="reroll" data-reroll="' + idx +
          '" title="Ripeti questo tiro" aria-label="Ripeti il tiro ' + esc(title) + '">↻</button>'
        : "") + "</li>";
  }).join("");
  var renameInp = $("[data-rename-input]", ul);
  if(renameInp){ renameInp.focus(); renameInp.select(); }
}
var diceBuildKey = "";
function diceBuildStale(){
  return diceBuildKey !== state.diceSet + "|" +
    JSON.stringify(state.diceCustom || []);
}
function buildDiceIfStale(){ if(diceBuildStale()) buildDice(); }
function buildDice(){
  diceBuildKey = state.diceSet + "|" + JSON.stringify(state.diceCustom || []);
  var dice = [4,6,8,10,12,20,100];
  $("#diceGrid").innerHTML = dice.map(function(d){
    return '<button type="button" class="die-btn" data-die="' + d + '">d' + d +
      "<small>" + (d===100 ? "percentuale" : d===20 ? "prove e attacchi" : "danno") + "</small></button>";
  }).join("") +
  '<button type="button" class="die-btn" data-die="formula" style="color:var(--ember)">ƒx<small>formula</small></button>';
  var presets = ["1d20","2d6+3","1d8+3","3d6","4d6kh3","1d100","2d20"];
  $("#formulaPresets").innerHTML = presets.map(function(p){
    return '<button type="button" class="preset" data-preset="' + p + '">' + p + "</button>";
  }).join("");
  $("#diceSets").innerHTML = DICE_SETS.map(function(d){
    return '<button type="button" class="set-btn" data-dice-set="' + d.id +
      '" aria-pressed="false"><span class="sw" style="background:' + d.css +
      '"></span>' + d.label + "</button>";
  }).join("") + (state.diceCustom || []).map(function(d){
    return '<button type="button" class="set-btn" data-dice-set="custom:' + esc(d.id) +
      '" aria-pressed="false"><span class="sw" style="background:radial-gradient(circle at 32% 28%,' +
      esc(d.base) + ',' + esc(d.base) + ' 62%,#111)"></span>' + esc(d.name) + "</button>";
  }).join("");
  syncDicePrefs();
}
function syncDicePrefs(){
  $$("#diceSets .set-btn").forEach(function(b){
    b.setAttribute("aria-pressed",
      b.getAttribute("data-dice-set") === state.diceSet ? "true" : "false");
  });
  var sb = $("#diceSoundBtn");
  if(sb){
    sb.setAttribute("aria-pressed", state.diceSound ? "true" : "false");
    $("#diceSoundLbl").textContent = state.diceSound ? "Suono attivo" : "Suono muto";
  }
  var custom = (state.diceCustom || []).filter(function(d){
    return "custom:" + d.id === state.diceSet; })[0];
  if(custom) Dice3D.setCustomFinish(custom);
  else Dice3D.setFinish(state.diceSet);
  Dice3D.setSound(state.diceSound);
  syncShakeBtn();
}
function setAdv(mode){
  /* refreshAll() chiama setAdv(state.adv) a ogni render: salvare anche
     quando il valore non cambia faceva rimbalzare lo stato tra le
     finestre ogni ~400ms (eco perpetuo, pedine revertite a metà drag). */
  if(state.adv !== mode){ state.adv = mode; save(); }
  $$("[data-adv]").forEach(function(b){
    b.setAttribute("aria-pressed", b.getAttribute("data-adv") === mode ? "true" : "false");
  });
}
