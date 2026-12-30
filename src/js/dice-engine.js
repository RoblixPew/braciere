
/* Braciere — motore fisico dei dadi.
   Corpi rigidi poliedrici veri: nessuna guida verso un risultato.
   L'orientamento iniziale è uniforme sulla sfera delle rotazioni, il
   lancio entra da un bordo del vassoio e il valore si legge solo a
   dado fermo, dalla faccia rivolta in alto (d4: dal vertice in alto,
   come sui dadi veri con i numeri agli angoli).
   Script classico: in browser espone DiceEngine, in Node module.exports
   (così la validazione headless usa esattamente questo codice). */
var DiceEngine = (function(){
  "use strict";

  var BOUNDS = { x: 3.62, z: 2.07, railTop: 0.36, railWidth: 0.30, tableY: -0.62 };
  var PARAMS = {
    gravity: 34,
    floorMu: 0.66, floorRest: 0.30,        /* resina su cuoio */
    wallMu: 0.25, wallRest: 0.46,          /* legno del bordo */
    tableMu: 0.45, tableRest: 0.38,
    dieMu: 0.18, dieRest: 0.45,            /* resina su resina */
    airLin: 0.06, airAng: 0.10,
    groundLinDamp: 0.40, groundAngDamp: 0.25,
    slop: 0.0015, baumgarte: 0.25, maxBias: 1.8,
    iterations: 12,
    sleepLin: 0.16, sleepAng: 0.50, sleepTime: 0.14, sleepAlign: 0.94,
    cockedAlign: 0.965, cockedSlowTime: 0.7,
    restThreshold: 1.2
  };

  /* ---------- vettori / quaternioni (oggetti semplici, riusati) ---------- */
  function v3(x,y,z){ return { x:x||0, y:y||0, z:z||0 }; }
  function q4(x,y,z,w){ return { x:x||0, y:y||0, z:z||0, w:w==null?1:w }; }
  function clamp(v,a,b){ return v<a?a:(v>b?b:v); }
  /* ruota il vettore v con il quaternione q, scrive in out */
  function qrot(q, v, out){
    var x=q.x, y=q.y, z=q.z, w=q.w;
    var ix =  w*v.x + y*v.z - z*v.y;
    var iy =  w*v.y + z*v.x - x*v.z;
    var iz =  w*v.z + x*v.y - y*v.x;
    var iw = -x*v.x - y*v.y - z*v.z;
    out.x = ix*w + iw*-x + iy*-z - iz*-y;
    out.y = iy*w + iw*-y + iz*-x - ix*-z;
    out.z = iz*w + iw*-z + ix*-y - iy*-x;
    return out;
  }
  function qrotInv(q, v, out){
    var x=-q.x, y=-q.y, z=-q.z, w=q.w;
    var ix =  w*v.x + y*v.z - z*v.y;
    var iy =  w*v.y + z*v.x - x*v.z;
    var iz =  w*v.z + x*v.y - y*v.x;
    var iw = -x*v.x - y*v.y - z*v.z;
    out.x = ix*w + iw*-x + iy*-z - iz*-y;
    out.y = iy*w + iw*-y + iz*-x - ix*-z;
    out.z = iz*w + iw*-z + ix*-y - iy*-x;
    return out;
  }
  /* orientamento davvero uniforme (Shoemake): niente bias da angoli di Eulero */
  function randomQuat(rng){
    var u1=rng(), u2=rng()*Math.PI*2, u3=rng()*Math.PI*2;
    var a=Math.sqrt(1-u1), b=Math.sqrt(u1);
    return q4(a*Math.sin(u2), a*Math.cos(u2), b*Math.sin(u3), b*Math.cos(u3));
  }
  function randomDir(rng){
    var z = rng()*2-1, t = rng()*Math.PI*2, r = Math.sqrt(Math.max(0,1-z*z));
    return v3(r*Math.cos(t), z, r*Math.sin(t));
  }

  /* ---------- geometria dei poliedri ---------- */
  var PHI = (1+Math.sqrt(5))/2;
  function shapeDef(sides){
    var verts = [], faces = [], i, j, k;
    if(sides === 4){
      verts = [[1,1,1],[1,-1,-1],[-1,1,-1],[-1,-1,1]].map(function(v){
        return [v[0]*0.62, v[1]*0.62, v[2]*0.62];
      });
      faces = [[0,1,2],[0,3,1],[0,2,3],[1,3,2]].map(function(idx){ return { idx:idx }; });
      /* il valore è del vertice: la faccia opposta al vertice i vale i+1 */
      faces.forEach(function(f){
        for(i=0;i<4;i++) if(f.idx.indexOf(i) < 0) f.value = i+1;
      });
      return finishShape(sides, verts, faces, [1,2,3,4]);
    }
    if(sides === 6){
      var h = 0.78;
      [-1,1].forEach(function(a){ [-1,1].forEach(function(b){ [-1,1].forEach(function(c){
        verts.push([a*h,b*h,c*h]);
      }); }); });
      var defs = [[[0,0,1],1],[[0,0,-1],6],[[0,1,0],2],[[0,-1,0],5],[[1,0,0],3],[[-1,0,0],4]];
      faces = defs.map(function(d){
        var n = d[0], axis = n[0]!==0?0:(n[1]!==0?1:2), sign = n[axis];
        var idx = [];
        verts.forEach(function(v, vi){ if(v[axis]*sign > 0) idx.push(vi); });
        return { idx: sortAround(verts, idx, n), value: d[1] };
      });
      return finishShape(sides, verts, faces, null);
    }
    if(sides === 8){
      verts = [[1.04,0,0],[-1.04,0,0],[0,1.04,0],[0,-1.04,0],[0,0,1.04],[0,0,-1.04]];
      [1,-1].forEach(function(sx){ [1,-1].forEach(function(sy){ [1,-1].forEach(function(sz){
        faces.push({ idx:[sx>0?0:1, sy>0?2:3, sz>0?4:5] });
      }); }); });
      return finishShape(sides, verts, faces, null);
    }
    if(sides === 10){
      var s = 0.84, ring = [];
      for(i=0;i<10;i++){
        var a = i*Math.PI/5, upper = i%2===0;
        ring.push([Math.cos(a)*s, (upper?0.22:-0.22)*s, Math.sin(a)*s]);
      }
      verts = ring.concat([[0,1.25*s,0],[0,-1.25*s,0]]);
      for(i=0;i<5;i++){
        var u0=(2*i)%10, l0=(2*i+1)%10, u1=(2*i+2)%10, l1=(2*i+3)%10;
        faces.push({ idx:[10,u0,l0,u1] });
        faces.push({ idx:[11,l0,u1,l1] });
      }
      return finishShape(sides, verts, faces, null);
    }
    if(sides === 12){
      [-1,1].forEach(function(a){ [-1,1].forEach(function(b){ [-1,1].forEach(function(c){
        verts.push([a*0.56,b*0.56,c*0.56]);
      }); }); });
      [-1,1].forEach(function(a){ [-1,1].forEach(function(b){
        verts.push([0,a*PHI*0.56,b/PHI*0.56]);
        verts.push([a/PHI*0.56,0,b*PHI*0.56]);
        verts.push([b*PHI*0.56,a/PHI*0.56,0]);
      }); });
      var normals12 = [];
      [-1,1].forEach(function(a){ [-1,1].forEach(function(b){
        normals12.push([0,a,b*PHI]); normals12.push([a,b*PHI,0]); normals12.push([b*PHI,0,a]);
      }); });
      faces = facesFromNormals(verts, normals12, 5);
      return finishShape(sides, verts, faces, null);
    }
    /* 20 */
    [-1,1].forEach(function(a){ [-1,1].forEach(function(b){
      verts.push([0,a*0.52,b*PHI*0.52]);
      verts.push([a*0.52,b*PHI*0.52,0]);
      verts.push([b*PHI*0.52,0,a*0.52]);
    }); });
    var normals20 = [];
    [-1,1].forEach(function(a){ [-1,1].forEach(function(b){ [-1,1].forEach(function(c){
      normals20.push([a,b,c]);
    }); }); });
    [-1,1].forEach(function(a){ [-1,1].forEach(function(b){
      normals20.push([0,a*PHI,b/PHI]); normals20.push([a/PHI,0,b*PHI]); normals20.push([a*PHI,b/PHI,0]);
    }); });
    faces = facesFromNormals(verts, normals20, 3);
    return finishShape(sides, verts, faces, null);
  }
  function sortAround(verts, idx, n){
    var c = [0,0,0];
    idx.forEach(function(i){ c[0]+=verts[i][0]; c[1]+=verts[i][1]; c[2]+=verts[i][2]; });
    c = c.map(function(x){ return x/idx.length; });
    var nl = Math.sqrt(n[0]*n[0]+n[1]*n[1]+n[2]*n[2]);
    var nn = [n[0]/nl, n[1]/nl, n[2]/nl];
    var ref = Math.abs(nn[1]) < 0.92 ? [0,1,0] : [0,0,-1];
    var up = ref.map(function(x,i){ return x - nn[i]*(ref[0]*nn[0]+ref[1]*nn[1]+ref[2]*nn[2]); });
    var ul = Math.sqrt(up[0]*up[0]+up[1]*up[1]+up[2]*up[2]);
    up = up.map(function(x){ return x/ul; });
    var right = [up[1]*nn[2]-up[2]*nn[1], up[2]*nn[0]-up[0]*nn[2], up[0]*nn[1]-up[1]*nn[0]];
    return idx.slice().sort(function(a,b){
      var pa = verts[a].map(function(x,i){ return x-c[i]; });
      var pb = verts[b].map(function(x,i){ return x-c[i]; });
      var aa = Math.atan2(pa[0]*right[0]+pa[1]*right[1]+pa[2]*right[2],
                          pa[0]*up[0]+pa[1]*up[1]+pa[2]*up[2]);
      var ab = Math.atan2(pb[0]*right[0]+pb[1]*right[1]+pb[2]*right[2],
                          pb[0]*up[0]+pb[1]*up[1]+pb[2]*up[2]);
      return aa-ab;
    });
  }
  function facesFromNormals(verts, normals, perFace){
    return normals.map(function(n){
      var nl = Math.sqrt(n[0]*n[0]+n[1]*n[1]+n[2]*n[2]);
      var nn = [n[0]/nl, n[1]/nl, n[2]/nl];
      var order = verts.map(function(v,i){
        return { i:i, d:v[0]*nn[0]+v[1]*nn[1]+v[2]*nn[2] };
      }).sort(function(a,b){ return b.d-a.d; }).slice(0,perFace)
        .map(function(o){ return o.i; });
      return { idx: sortAround(verts, order, nn) };
    });
  }
  function finishShape(sides, verts, faces, vertexValues){
    /* normali, centroidi, orientamento delle facce verso l'esterno */
    faces.forEach(function(f){
      var c = [0,0,0];
      f.idx.forEach(function(i){ c[0]+=verts[i][0]; c[1]+=verts[i][1]; c[2]+=verts[i][2]; });
      c = c.map(function(x){ return x/f.idx.length; });
      var n = [0,0,0];
      for(var i=0;i<f.idx.length;i++){
        var a = verts[f.idx[i]], b = verts[f.idx[(i+1)%f.idx.length]];
        n[0] += (a[1]-b[1])*(a[2]+b[2]);
        n[1] += (a[2]-b[2])*(a[0]+b[0]);
        n[2] += (a[0]-b[0])*(a[1]+b[1]);
      }
      if(n[0]*c[0]+n[1]*c[1]+n[2]*c[2] < 0){ f.idx = f.idx.slice().reverse(); n = n.map(function(x){ return -x; }); }
      var nl = Math.sqrt(n[0]*n[0]+n[1]*n[1]+n[2]*n[2]) || 1;
      f.normal = [n[0]/nl, n[1]/nl, n[2]/nl];
      f.centroid = c;
      f.dist = Math.abs(c[0]*f.normal[0]+c[1]*f.normal[1]+c[2]*f.normal[2]);
    });
    /* valori: facce opposte sommano sides+1 (d4 e d6 già assegnati) */
    if(faces[0].value == null){
      var values = faces.map(function(){ return null; }), next = 1;
      faces.forEach(function(f,i){
        if(values[i] !== null) return;
        var best=-1, bestDot=2;
        faces.forEach(function(g,j){
          if(j===i || values[j]!==null) return;
          var d = f.normal[0]*g.normal[0]+f.normal[1]*g.normal[1]+f.normal[2]*g.normal[2];
          if(d < bestDot){ bestDot=d; best=j; }
        });
        values[i] = next;
        if(best >= 0) values[best] = sides+1-next;
        next++;
      });
      faces.forEach(function(f,i){ f.value = values[i]; });
    }
    var radius = 0;
    verts.forEach(function(v){
      radius = Math.max(radius, Math.sqrt(v[0]*v[0]+v[1]*v[1]+v[2]*v[2]));
    });
    var inradius = Math.min.apply(null, faces.map(function(f){ return f.dist; }));
    /* spigoli unici */
    var edgeMap = {}, edges = [];
    faces.forEach(function(f){
      for(var i=0;i<f.idx.length;i++){
        var a=f.idx[i], b=f.idx[(i+1)%f.idx.length];
        var key = a<b ? a+"|"+b : b+"|"+a;
        if(!edgeMap[key]){ edgeMap[key]=1; edges.push([a,b]); }
      }
    });
    /* volume e tensore d'inerzia (decomposizione in tetraedri dal centro) */
    var volume = 0, S = [[0,0,0],[0,0,0],[0,0,0]];
    faces.forEach(function(f){
      for(var i=1;i<f.idx.length-1;i++){
        var a=verts[f.idx[0]], b=verts[f.idx[i]], c=verts[f.idx[i+1]];
        var cx=b[1]*c[2]-b[2]*c[1], cy=b[2]*c[0]-b[0]*c[2], cz=b[0]*c[1]-b[1]*c[0];
        var vol = (a[0]*cx+a[1]*cy+a[2]*cz)/6;
        volume += vol;
        var P=[a[0]+b[0]+c[0], a[1]+b[1]+c[1], a[2]+b[2]+c[2]];
        var pts=[a,b,c];
        for(var r=0;r<3;r++) for(var s2=0;s2<3;s2++){
          var sum = P[r]*P[s2];
          for(var t=0;t<3;t++) sum += pts[t][r]*pts[t][s2];
          S[r][s2] += vol*0.05*sum;
        }
      }
    });
    var density = 0.45;
    var trace = S[0][0]+S[1][1]+S[2][2];
    var inertia = [[0,0,0],[0,0,0],[0,0,0]];
    for(var r2=0;r2<3;r2++) for(var s3=0;s3<3;s3++)
      inertia[r2][s3] = density*((r2===s3?trace:0) - S[r2][s3]);
    return {
      sides: sides, verts: verts, faces: faces, edges: edges,
      vertexValues: vertexValues, radius: radius, inradius: inradius,
      volume: volume, mass: density*volume, inertia: inertia,
      invInertia: invert3(inertia)
    };
  }
  function invert3(m){
    var a=m[0][0],b=m[0][1],c=m[0][2],d=m[1][0],e=m[1][1],f=m[1][2],g=m[2][0],h=m[2][1],i=m[2][2];
    var A=e*i-f*h, B=-(d*i-f*g), C=d*h-e*g;
    var det=a*A+b*B+c*C || 1e-12;
    return [
      [A/det, (-(b*i-c*h))/det, (b*f-c*e)/det],
      [B/det, (a*i-c*g)/det, (-(a*f-c*d))/det],
      [C/det, (-(a*h-b*g))/det, (a*e-b*d)/det]
    ];
  }
  var shapeCache = {};
  function getShape(sides){
    if(!shapeCache[sides]) shapeCache[sides] = shapeDef(sides);
    return shapeCache[sides];
  }

  /* ---------- corpi ---------- */
  function createBody(sides, scale){
    var shape = getShape(sides);
    var mass = shape.mass*Math.pow(scale,3);
    var iScale = Math.pow(scale,5);
    var invI = shape.invInertia.map(function(row){
      return row.map(function(x){ return x/iScale; });
    });
    var inertia = shape.inertia.map(function(row){
      return row.map(function(x){ return x*iScale; });
    });
    var body = {
      sides: sides, shape: shape, scale: scale,
      verts: shape.verts.map(function(v){ return v3(v[0]*scale, v[1]*scale, v[2]*scale); }),
      radius: shape.radius*scale, inradius: shape.inradius*scale,
      mass: mass, invMass: 1/mass, inertia: inertia, invInertia: invI,
      p: v3(0,3,0), q: q4(), v: v3(), w: v3(),
      prevP: v3(0,3,0), prevQ: q4(),
      worldVerts: shape.verts.map(function(){ return v3(); }),
      delay: 0, active: false, asleep: false, cocked: false, out: false,
      grounded: false, sleepT: 0, slowT: 0, age: 0, rethrows: 0,
      gravityScale: 1, dampScale: 1, settled: false,
      rollDamp: sides===12 ? 1.9 : sides===20 ? 1.35 : sides===10 ? 1.2 : 1
    };
    updateWorldVerts(body);
    return body;
  }
  function updateWorldVerts(body){
    for(var i=0;i<body.verts.length;i++){
      var wv = body.worldVerts[i];
      qrot(body.q, body.verts[i], wv);
      wv.x += body.p.x; wv.y += body.p.y; wv.z += body.p.z;
    }
  }
  function applyInvInertia(body, vec, out){
    var tmp = applyInvInertia._t || (applyInvInertia._t = v3());
    qrotInv(body.q, vec, tmp);
    var m = body.invInertia;
    var x = m[0][0]*tmp.x + m[0][1]*tmp.y + m[0][2]*tmp.z;
    var y = m[1][0]*tmp.x + m[1][1]*tmp.y + m[1][2]*tmp.z;
    var z = m[2][0]*tmp.x + m[2][1]*tmp.y + m[2][2]*tmp.z;
    tmp.x=x; tmp.y=y; tmp.z=z;
    return qrot(body.q, tmp, out);
  }
  function applyInertia(body, vec, out){
    var tmp = applyInertia._t || (applyInertia._t = v3());
    qrotInv(body.q, vec, tmp);
    var m = body.inertia;
    var x = m[0][0]*tmp.x + m[0][1]*tmp.y + m[0][2]*tmp.z;
    var y = m[1][0]*tmp.x + m[1][1]*tmp.y + m[1][2]*tmp.z;
    var z = m[2][0]*tmp.x + m[2][1]*tmp.y + m[2][2]*tmp.z;
    tmp.x=x; tmp.y=y; tmp.z=z;
    return qrot(body.q, tmp, out);
  }

  /* ---------- lancio ---------- */
  function scaleForCount(n){
    if(n<=1) return 1.0;
    if(n===2) return 0.88;
    if(n<=4) return 0.76;
    if(n<=6) return 0.68;
    if(n<=9) return 0.58;
    if(n<=12) return 0.50;
    if(n<=16) return 0.42;
    return 0.36;
  }
  /* Prepara un lancio vero: i dadi entrano in volo da un bordo, come
     lanciati da una mano fuori campo. opts: {dirX,dirZ,speed,reduced,
     gentle,energyScale} oppure vuoto per il lancio standard a energia
     variabile. energyScale (0.6..1, 1.5.1) riduce solo la velocità
     iniziale in finestre piccole, così i dadi non sbattono troppo
     sulle pareti: fisica, orientamento casuale e lettura a dado fermo
     restano identici, nessun risultato guidato. */
  function makeThrow(bodies, opts, rng){
    opts = opts || {}; rng = rng || Math.random;
    /* rilancio di un dado viziato: si mira allo spazio libero del
       vassoio, come farebbe una mano — mai al risultato */
    if(opts.avoid && opts.avoid.length && bodies.length <= 4 && !opts._aimed){
      var avoid = opts.avoid.slice();
      bodies.forEach(function(body){
        var best=null, bestScore=-1;
        for(var gx=-BOUNDS.x+0.75; gx<=BOUNDS.x-0.7; gx+=0.55){
          for(var gz=-BOUNDS.z+0.65; gz<=BOUNDS.z-0.6; gz+=0.5){
            var md=Infinity;
            avoid.forEach(function(a){
              var d=Math.sqrt((gx-a.x)*(gx-a.x)+(gz-a.z)*(gz-a.z));
              if(d<md) md=d;
            });
            var score=md+(rng()-0.5)*0.35;
            if(score>bestScore){ bestScore=score; best={x:gx,z:gz}; }
          }
        }
        avoid.push(best);
        /* entra dal bordo più vicino al bersaglio */
        var dFront=BOUNDS.z-best.z, dBack=best.z+BOUNDS.z;
        var dLeft=best.x+BOUNDS.x, dRight=BOUNDS.x-best.x;
        var m=Math.min(dFront,dBack,dLeft,dRight);
        var dirX=0, dirZ=-1, perpOff=best.x;
        if(m===dBack){ dirZ=1; perpOff=-best.x; }
        else if(m===dLeft){ dirX=1; dirZ=0; perpOff=-best.z; }
        else if(m===dRight){ dirX=-1; dirZ=0; perpOff=best.z; }
        var dist=m+0.85;
        makeThrow([body], { dirX:dirX, dirZ:dirZ, perpOff:perpOff,
          speed:clamp(dist*0.95,3.3,5.0), reduced:opts.reduced,
          energyScale:opts.energyScale, _aimed:true }, rng);
      });
      return { dirX:0, dirZ:-1, speed:4 };
    }
    var n = bodies.length;
    var dirX, dirZ, speed;
    if(opts.dirX != null && opts.dirZ != null){
      var dl = Math.sqrt(opts.dirX*opts.dirX + opts.dirZ*opts.dirZ) || 1;
      dirX = opts.dirX/dl; dirZ = opts.dirZ/dl;
      speed = opts.speed != null ? opts.speed : 5;
    }else{
      var edges = [
        { x:0, z:-1, w:0.46 },   /* dal lato vicino, verso il fondo */
        { x:1, z:0, w:0.27 },    /* da sinistra */
        { x:-1, z:0, w:0.17 },   /* da destra */
        { x:0, z:1, w:0.10 }     /* dal fondo, verso chi guarda */
      ];
      var pick = rng(), acc = 0, edge = edges[0];
      for(var i=0;i<edges.length;i++){ acc += edges[i].w; if(pick <= acc){ edge = edges[i]; break; } }
      var jitter = (rng()-0.5)*0.55;
      dirX = edge.x + (edge.z!==0 ? jitter : 0);
      dirZ = edge.z + (edge.x!==0 ? jitter : 0);
      var dl2 = Math.sqrt(dirX*dirX+dirZ*dirZ);
      dirX/=dl2; dirZ/=dl2;
      var energy = rng();
      if(opts.speed != null) speed = opts.speed;
      else if(opts.gentle) speed = 3.6 + rng()*1.5;
      else if(opts.reduced) speed = 3.3 + rng()*1.1;
      else if(energy < 0.20) speed = 3.2 + rng()*1.0;        /* lancio secco */
      else if(energy < 0.80) speed = 4.2 + rng()*1.5;        /* normale */
      else speed = 5.8 + rng()*1.3;                           /* forte, pareti */
      if(n > 6) speed *= 0.92;
    }
    if(opts.energyScale != null)
      speed *= clamp(opts.energyScale, 0.6, 1);
    var perpX = -dirZ, perpZ = dirX;
    var extent = Math.abs(dirX)*BOUNDS.x + Math.abs(dirZ)*BOUNDS.z;
    var perpExtent = Math.abs(perpX)*BOUNDS.x + Math.abs(perpZ)*BOUNDS.z;
    /* grappolo come in una mano: dadi vicini ma mai compenetrati,
       disposti in file dietro il bordo; le velocità diverse li
       disperdono in volo e negli urti */
    var spacing = 0;
    bodies.forEach(function(b){ spacing = Math.max(spacing, b.radius*2*0.88); });
    var cols = Math.max(1, Math.min(n,
      Math.floor(perpExtent*1.45/Math.max(spacing,0.2))+1,
      Math.ceil(Math.sqrt(n*1.6))));
    var rows = Math.ceil(n/cols);
    var order = bodies.map(function(_,i){ return i; });
    for(var s=order.length-1;s>0;s--){
      var j = Math.floor(rng()*(s+1)), tmp = order[s]; order[s]=order[j]; order[j]=tmp;
    }
    bodies.forEach(function(body, idx){
      var slot = order.indexOf(idx);
      var col = slot % cols, row = Math.floor(slot/cols);
      var rowCount = Math.min(cols, n-row*cols);
      var perpOff = (col-(rowCount-1)/2)*spacing + (rng()-0.5)*0.16;
      if(n===1) perpOff = opts.perpOff != null ? opts.perpOff : (rng()-0.5)*perpExtent*0.7;
      var back = extent + 0.75 + row*spacing*0.92 + rng()*0.35;
      body.p.x = -dirX*back + perpX*perpOff;
      body.p.z = -dirZ*back + perpZ*perpOff;
      body.p.y = (opts.reduced ? 1.2 : 1.4) + rng()*0.75 + speed*0.06 + (row%2)*0.22;
      body.q = randomQuat(rng);
      var sp = speed*(n>4 ? 0.82+rng()*0.36 : 0.90+rng()*0.20);
      body.v.x = dirX*sp + perpX*(rng()-0.5)*(n>4?3.0:1.5);
      body.v.z = dirZ*sp + perpZ*(rng()-0.5)*(n>4?3.0:1.5);
      body.v.y = (opts.reduced ? 0.05 : 0.25) + rng()*0.95 - (speed<4 ? 0.45 : 0);
      var axis = randomDir(rng);
      var spin = (opts.reduced ? 5 : 6) + rng()*11 + speed*0.6;
      body.w.x = axis.x*spin; body.w.y = axis.y*spin; body.w.z = axis.z*spin;
      /* una componente di rotazione coerente col volo (topspin o backspin) */
      var rollAmt = (sp/Math.max(body.radius,0.3))*(rng()*1.05-0.30);
      body.w.x += -dirZ*rollAmt;
      body.w.z += dirX*rollAmt;
      body.delay = rng()*0.05;
      body.active = body.delay <= 0;
      body.asleep = false; body.cocked = false; body.out = false;
      body.settled = false; body.grounded = false;
      body.sleepT = 0; body.slowT = 0; body.age = 0; body.entered = false;
      body.gravityScale = opts.reduced ? 1.3 : 1;
      body.dampScale = opts.reduced ? 2.3 : 1;
      body.prevP.x=body.p.x; body.prevP.y=body.p.y; body.prevP.z=body.p.z;
      body.prevQ.x=body.q.x; body.prevQ.y=body.q.y; body.prevQ.z=body.q.z; body.prevQ.w=body.q.w;
      updateWorldVerts(body);
    });
    return { dirX:dirX, dirZ:dirZ, speed:speed };
  }

  /* ---------- contatti ---------- */
  var contactPool = [], contactCount = 0;
  function newContact(){
    if(contactCount < contactPool.length){
      var c = contactPool[contactCount++];
      c.accN = 0; c.accTx = 0; c.accTy = 0; c.accTz = 0;
      return c;
    }
    var nc = { a:null, b:null, px:0,py:0,pz:0, nx:0,ny:1,nz:0, pen:0,
               mu:0.5, rest:0.4, type:"floor", accN:0, accTx:0,accTy:0,accTz:0,
               bias:0, kn:1, rax:0,ray:0,raz:0, rbx:0,rby:0,rbz:0 };
    contactPool.push(nc); contactCount++;
    return nc;
  }
  function floorHeightAt(x, z){
    var ax = Math.abs(x), az = Math.abs(z);
    if(ax <= BOUNDS.x && az <= BOUNDS.z) return 0;
    if(ax <= BOUNDS.x+BOUNDS.railWidth && az <= BOUNDS.z+BOUNDS.railWidth)
      return BOUNDS.railTop;
    return BOUNDS.tableY;
  }
  var _tmpV = v3(), _tmpV2 = v3(), _tmpV3 = v3();
  function generateContacts(bodies, events){
    contactCount = 0;
    var i, j, k;
    for(i=0;i<bodies.length;i++){
      var body = bodies[i];
      if(!body.active) continue;
      if(body.asleep || body.cocked){ body.grounded = true; continue; }
      body.grounded = false;
      /* fondo (cuoio / bordo / tavolo) e pareti: contatti sui vertici,
         così lo spigolo aggancia e ribalta il dado come dal vero */
      for(j=0;j<body.worldVerts.length;j++){
        var wv = body.worldVerts[j];
        var fh = floorHeightAt(wv.x, wv.z);
        if(wv.y < fh){
          var c = newContact();
          c.a = body; c.b = null;
          c.px=wv.x; c.py=fh; c.pz=wv.z;
          c.nx=0; c.ny=1; c.nz=0; c.pen = fh-wv.y;
          if(fh === 0){ c.mu=PARAMS.floorMu; c.rest=PARAMS.floorRest; c.type="floor"; }
          else if(fh === BOUNDS.railTop){ c.mu=PARAMS.tableMu; c.rest=PARAMS.wallRest; c.type="wall"; }
          else { c.mu=PARAMS.tableMu; c.rest=PARAMS.tableRest; c.type="table"; }
          body.grounded = true;
        }
        if(wv.y < BOUNDS.railTop){
          if(wv.x < -BOUNDS.x && Math.abs(wv.z) < BOUNDS.z+BOUNDS.railWidth){
            var c1 = newContact();
            c1.a=body; c1.b=null; c1.px=-BOUNDS.x; c1.py=wv.y; c1.pz=wv.z;
            c1.nx=1; c1.ny=0; c1.nz=0; c1.pen=-BOUNDS.x-wv.x;
            c1.mu=PARAMS.wallMu; c1.rest=PARAMS.wallRest; c1.type="wall";
          }else if(wv.x > BOUNDS.x && Math.abs(wv.z) < BOUNDS.z+BOUNDS.railWidth){
            var c2 = newContact();
            c2.a=body; c2.b=null; c2.px=BOUNDS.x; c2.py=wv.y; c2.pz=wv.z;
            c2.nx=-1; c2.ny=0; c2.nz=0; c2.pen=wv.x-BOUNDS.x;
            c2.mu=PARAMS.wallMu; c2.rest=PARAMS.wallRest; c2.type="wall";
          }
          if(wv.z < -BOUNDS.z && Math.abs(wv.x) < BOUNDS.x+BOUNDS.railWidth){
            var c3 = newContact();
            c3.a=body; c3.b=null; c3.px=wv.x; c3.py=wv.y; c3.pz=-BOUNDS.z;
            c3.nx=0; c3.ny=0; c3.nz=1; c3.pen=-BOUNDS.z-wv.z;
            c3.mu=PARAMS.wallMu; c3.rest=PARAMS.wallRest; c3.type="wall";
          }else if(wv.z > BOUNDS.z && Math.abs(wv.x) < BOUNDS.x+BOUNDS.railWidth){
            var c4 = newContact();
            c4.a=body; c4.b=null; c4.px=wv.x; c4.py=wv.y; c4.pz=BOUNDS.z;
            c4.nx=0; c4.ny=0; c4.nz=-1; c4.pen=wv.z-BOUNDS.z;
            c4.mu=PARAMS.wallMu; c4.rest=PARAMS.wallRest; c4.type="wall";
          }
        }
      }
    }
    /* dado-dado: vertici di uno dentro l'altro (faccia, spigolo o vertice) */
    for(i=0;i<bodies.length;i++){
      var A = bodies[i];
      if(!A.active) continue;
      for(j=i+1;j<bodies.length;j++){
        var B = bodies[j];
        if(!B.active) continue;
        if(A.asleep && B.asleep) continue;
        var dx=B.p.x-A.p.x, dy=B.p.y-A.p.y, dz=B.p.z-A.p.z;
        var rr=A.radius+B.radius;
        if(dx*dx+dy*dy+dz*dz > rr*rr) continue;
        var found = vertexInBody(A, B) + vertexInBody(B, A);
        if(!found){
          /* spigoli incrociati senza vertici dentro: spinta morbida centrale */
          var dist = Math.sqrt(dx*dx+dy*dy+dz*dz);
          var minDist = (A.inradius+B.inradius)*0.92;
          if(dist > 1e-6 && dist < minDist){
            var c5 = newContact();
            c5.a=A; c5.b=B;
            c5.px=(A.p.x+B.p.x)/2; c5.py=(A.p.y+B.p.y)/2; c5.pz=(A.p.z+B.p.z)/2;
            c5.nx=-dx/dist; c5.ny=-dy/dist; c5.nz=-dz/dist;
            c5.pen=minDist-dist;
            c5.mu=PARAMS.dieMu; c5.rest=PARAMS.dieRest; c5.type="die";
          }
        }
      }
    }
    /* preparazione: bracci, massa normale, bias, eventi d'impatto */
    for(k=0;k<contactCount;k++){
      var ct = contactPool[k];
      var a=ct.a, b=ct.b;
      ct.rax=ct.px-a.p.x; ct.ray=ct.py-a.p.y; ct.raz=ct.pz-a.p.z;
      if(b){ ct.rbx=ct.px-b.p.x; ct.rby=ct.py-b.p.y; ct.rbz=ct.pz-b.p.z; }
      else { ct.rbx=0; ct.rby=0; ct.rbz=0; }
      var vn = relVelNormal(ct);
      /* sveglia un dado fermo solo se l'urto è vero */
      if(vn < -0.9){
        if(a.asleep){ a.asleep=false; a.settled=false; a.sleepT=0; a.slowT=0; }
        if(b && b.asleep){ b.asleep=false; b.settled=false; b.sleepT=0; b.slowT=0; }
      }
      ct.kn = normalMass(ct);
      var bias = PARAMS.baumgarte/STEP_DT*Math.max(0, ct.pen-PARAMS.slop);
      if(bias > PARAMS.maxBias) bias = PARAMS.maxBias;
      if(vn < -PARAMS.restThreshold){
        var restTarget = -ct.rest*vn;
        if(restTarget > bias) bias = restTarget;
      }
      ct.bias = bias;
      if(events && vn < -0.55){
        events.push({ type:ct.type, impact:-vn, x:ct.px, z:ct.pz });
      }
    }
  }
  function wakeIfHit(sleeper, mover, ct){
    var sp = Math.sqrt(mover.v.x*mover.v.x+mover.v.y*mover.v.y+mover.v.z*mover.v.z);
    if(sp > 0.7){ sleeper.asleep=false; sleeper.settled=false; sleeper.sleepT=0; sleeper.slowT=0; }
  }
  function effInvMass(body){ return body.asleep ? 0 : body.invMass; }
  function normalMass(ct){
    var a=ct.a, b=ct.b;
    var kn = effInvMass(a) + (b?effInvMass(b):0);
    /* n · ((I⁻¹(r×n)) × r) per ciascun corpo */
    kn += angularTerm(a, ct.rax,ct.ray,ct.raz, ct.nx,ct.ny,ct.nz);
    if(b) kn += angularTerm(b, ct.rbx,ct.rby,ct.rbz, ct.nx,ct.ny,ct.nz);
    return kn > 1e-9 ? kn : 1e-9;
  }
  function angularTerm(body, rx,ry,rz, nx,ny,nz){
    if(body.asleep) return 0;
    _tmpV.x = ry*nz-rz*ny; _tmpV.y = rz*nx-rx*nz; _tmpV.z = rx*ny-ry*nx;
    applyInvInertia(body, _tmpV, _tmpV2);
    var cx = _tmpV2.y*rz-_tmpV2.z*ry;
    var cy = _tmpV2.z*rx-_tmpV2.x*rz;
    var cz = _tmpV2.x*ry-_tmpV2.y*rx;
    return nx*cx+ny*cy+nz*cz;
  }
  function relVel(ct, out){
    var a=ct.a, b=ct.b;
    out.x = a.v.x + (a.w.y*ct.raz - a.w.z*ct.ray);
    out.y = a.v.y + (a.w.z*ct.rax - a.w.x*ct.raz);
    out.z = a.v.z + (a.w.x*ct.ray - a.w.y*ct.rax);
    if(b){
      out.x -= b.v.x + (b.w.y*ct.rbz - b.w.z*ct.rby);
      out.y -= b.v.y + (b.w.z*ct.rbx - b.w.x*ct.rbz);
      out.z -= b.v.z + (b.w.x*ct.rby - b.w.y*ct.rbx);
    }
    return out;
  }
  function relVelNormal(ct){
    relVel(ct, _tmpV3);
    return _tmpV3.x*ct.nx + _tmpV3.y*ct.ny + _tmpV3.z*ct.nz;
  }
  function applyImpulse(body, ix,iy,iz, rx,ry,rz, sign){
    if(body.asleep) return;
    var im = body.invMass*sign;
    body.v.x += ix*im; body.v.y += iy*im; body.v.z += iz*im;
    _tmpV.x = ry*iz-rz*iy; _tmpV.y = rz*ix-rx*iz; _tmpV.z = rx*iy-ry*ix;
    applyInvInertia(body, _tmpV, _tmpV2);
    body.w.x += _tmpV2.x*sign; body.w.y += _tmpV2.y*sign; body.w.z += _tmpV2.z*sign;
  }
  /* vertici di `inner` dentro `outer`: contatto con la faccia d'uscita più vicina */
  function vertexInBody(inner, outer){
    var made = 0;
    var faces = outer.shape.faces;
    for(var i=0;i<inner.worldVerts.length;i++){
      var wv = inner.worldVerts[i];
      var dx=wv.x-outer.p.x, dy=wv.y-outer.p.y, dz=wv.z-outer.p.z;
      if(dx*dx+dy*dy+dz*dz > outer.radius*outer.radius) continue;
      _tmpV.x=dx; _tmpV.y=dy; _tmpV.z=dz;
      qrotInv(outer.q, _tmpV, _tmpV2); /* nel riferimento di outer */
      var lx=_tmpV2.x/outer.scale, ly=_tmpV2.y/outer.scale, lz=_tmpV2.z/outer.scale;
      var bestPen = Infinity, bestFace = null, inside = true;
      for(var f=0;f<faces.length;f++){
        var face = faces[f];
        var d = face.normal[0]*(lx-face.centroid[0]) +
                face.normal[1]*(ly-face.centroid[1]) +
                face.normal[2]*(lz-face.centroid[2]);
        if(d > 0){ inside = false; break; }
        if(-d < bestPen){ bestPen = -d; bestFace = face; }
      }
      if(!inside || !bestFace) continue;
      _tmpV.x=bestFace.normal[0]; _tmpV.y=bestFace.normal[1]; _tmpV.z=bestFace.normal[2];
      qrot(outer.q, _tmpV, _tmpV2);
      var c = newContact();
      c.a=inner; c.b=outer;
      c.px=wv.x; c.py=wv.y; c.pz=wv.z;
      c.nx=_tmpV2.x; c.ny=_tmpV2.y; c.nz=_tmpV2.z;
      c.pen=bestPen*outer.scale;
      c.mu=PARAMS.dieMu; c.rest=PARAMS.dieRest; c.type="die";
      inner.grounded = inner.grounded || c.ny > 0.5;
      made++;
    }
    return made;
  }

  /* ---------- passo fisico ---------- */
  var STEP_DT = 1/240;
  function step(bodies, dt, events){
    STEP_DT = dt;
    var i, k;
    for(i=0;i<bodies.length;i++){
      var body = bodies[i];
      body.prevP.x=body.p.x; body.prevP.y=body.p.y; body.prevP.z=body.p.z;
      body.prevQ.x=body.q.x; body.prevQ.y=body.q.y; body.prevQ.z=body.q.z; body.prevQ.w=body.q.w;
      if(!body.active){
        body.delay -= dt;
        if(body.delay <= 0) body.active = true;
        else continue;
      }
      if(body.asleep || body.cocked) continue;
      body.age += dt;
      body.v.y -= PARAMS.gravity*body.gravityScale*dt;
      var linDamp = Math.exp(-PARAMS.airLin*body.dampScale*dt);
      var angDamp = Math.exp(-PARAMS.airAng*body.dampScale*dt);
      if(body.grounded){
        linDamp *= Math.exp(-PARAMS.groundLinDamp*body.dampScale*dt);
        angDamp *= Math.exp(-PARAMS.groundAngDamp*body.rollDamp*body.dampScale*dt);
      }
      body.v.x*=linDamp; body.v.y*=linDamp; body.v.z*=linDamp;
      body.w.x*=angDamp; body.w.y*=angDamp; body.w.z*=angDamp;
      /* effetto giroscopico: ẇ = I⁻¹(−w × Iw) */
      applyInertia(body, body.w, _tmpV);
      _tmpV2.x = -(body.w.y*_tmpV.z - body.w.z*_tmpV.y);
      _tmpV2.y = -(body.w.z*_tmpV.x - body.w.x*_tmpV.z);
      _tmpV2.z = -(body.w.x*_tmpV.y - body.w.y*_tmpV.x);
      applyInvInertia(body, _tmpV2, _tmpV3);
      body.w.x += _tmpV3.x*dt; body.w.y += _tmpV3.y*dt; body.w.z += _tmpV3.z*dt;
      /* integrazione */
      body.p.x += body.v.x*dt; body.p.y += body.v.y*dt; body.p.z += body.v.z*dt;
      var q=body.q, w=body.w;
      var dqx = 0.5*( w.x*q.w + w.y*q.z - w.z*q.y);
      var dqy = 0.5*(-w.x*q.z + w.y*q.w + w.z*q.x);
      var dqz = 0.5*( w.x*q.y - w.y*q.x + w.z*q.w);
      var dqw = 0.5*(-w.x*q.x - w.y*q.y - w.z*q.z);
      q.x+=dqx*dt; q.y+=dqy*dt; q.z+=dqz*dt; q.w+=dqw*dt;
      var ql = Math.sqrt(q.x*q.x+q.y*q.y+q.z*q.z+q.w*q.w) || 1;
      q.x/=ql; q.y/=ql; q.z/=ql; q.w/=ql;
      updateWorldVerts(body);
    }
    generateContacts(bodies, events);
    /* impulsi sequenziali: normale + attrito */
    for(var iter=0;iter<PARAMS.iterations;iter++){
      for(k=0;k<contactCount;k++){
        var ct = contactPool[k];
        if(ct.kn < 1e-7) continue;
        var vn = relVelNormal(ct);
        var lambda = -(vn-ct.bias)/ct.kn;
        var newAcc = Math.max(0, ct.accN+lambda);
        lambda = newAcc-ct.accN; ct.accN = newAcc;
        if(lambda !== 0){
          applyImpulse(ct.a, ct.nx*lambda, ct.ny*lambda, ct.nz*lambda, ct.rax,ct.ray,ct.raz, 1);
          if(ct.b) applyImpulse(ct.b, ct.nx*lambda, ct.ny*lambda, ct.nz*lambda, ct.rbx,ct.rby,ct.rbz, -1);
        }
        /* attrito: impulso tangenziale limitato da μ·N */
        relVel(ct, _tmpV3);
        var vnNow = _tmpV3.x*ct.nx+_tmpV3.y*ct.ny+_tmpV3.z*ct.nz;
        var tx=_tmpV3.x-vnNow*ct.nx, ty=_tmpV3.y-vnNow*ct.ny, tz=_tmpV3.z-vnNow*ct.nz;
        var tSpeed = Math.sqrt(tx*tx+ty*ty+tz*tz);
        if(tSpeed > 1e-6 && ct.accN > 0){
          tx/=tSpeed; ty/=tSpeed; tz/=tSpeed;
          var kt = effInvMass(ct.a)+(ct.b?effInvMass(ct.b):0) +
            angularTerm(ct.a, ct.rax,ct.ray,ct.raz, tx,ty,tz) +
            (ct.b?angularTerm(ct.b, ct.rbx,ct.rby,ct.rbz, tx,ty,tz):0);
          if(kt > 1e-9){
            var jt = -tSpeed/kt;
            var maxF = ct.mu*ct.accN;
            var ntx=ct.accTx+tx*jt, nty=ct.accTy+ty*jt, ntz=ct.accTz+tz*jt;
            var fMag = Math.sqrt(ntx*ntx+nty*nty+ntz*ntz);
            if(fMag > maxF){ var sc=maxF/fMag; ntx*=sc; nty*=sc; ntz*=sc; }
            var dtx=ntx-ct.accTx, dty=nty-ct.accTy, dtz=ntz-ct.accTz;
            ct.accTx=ntx; ct.accTy=nty; ct.accTz=ntz;
            applyImpulse(ct.a, dtx,dty,dtz, ct.rax,ct.ray,ct.raz, 1);
            if(ct.b) applyImpulse(ct.b, dtx,dty,dtz, ct.rbx,ct.rby,ct.rbz, -1);
          }
        }
      }
    }
    /* guardia numerica: nessuna velocità assurda deve propagarsi */
    for(i=0;i<bodies.length;i++){
      var bv=bodies[i];
      var ls=bv.v.x*bv.v.x+bv.v.y*bv.v.y+bv.v.z*bv.v.z;
      if(ls > 256){ var lf=16/Math.sqrt(ls); bv.v.x*=lf; bv.v.y*=lf; bv.v.z*=lf; }
      var as=bv.w.x*bv.w.x+bv.w.y*bv.w.y+bv.w.z*bv.w.z;
      if(as > 1156){ var af=34/Math.sqrt(as); bv.w.x*=af; bv.w.y*=af; bv.w.z*=af; }
      if(!isFinite(ls+as)){ bv.v.x=bv.v.y=bv.v.z=0; bv.w.x=bv.w.y=bv.w.z=0; bv.cocked=true; bv.settled=true; }
    }
    /* correzione posizionale anti-affondamento: somma dei contatti ma
       con tetto, altrimenti i vertici di una faccia si sommano e il
       dado viene sparato in alto; nelle pile serve più di un contatto */
    for(i=0;i<bodies.length;i++){ bodies[i]._corrMax=0; bodies[i]._cx=0; bodies[i]._cy=0; bodies[i]._cz=0; }
    for(k=0;k<contactCount;k++){
      var cp = contactPool[k];
      if(cp.pen <= PARAMS.slop) continue;
      var ima=effInvMass(cp.a), imb=cp.b?effInvMass(cp.b):0;
      var tot=ima+imb;
      if(tot <= 0) continue;
      var push=(cp.pen-PARAMS.slop)*0.85;
      if(ima>0){
        var pa=push*(ima/tot);
        cp.a._cx+=cp.nx*pa; cp.a._cy+=cp.ny*pa; cp.a._cz+=cp.nz*pa;
        if(pa>cp.a._corrMax) cp.a._corrMax=pa;
      }
      if(cp.b && imb>0){
        var pb=push*(imb/tot);
        cp.b._cx-=cp.nx*pb; cp.b._cy-=cp.ny*pb; cp.b._cz-=cp.nz*pb;
        if(pb>cp.b._corrMax) cp.b._corrMax=pb;
      }
    }
    for(i=0;i<bodies.length;i++){
      var cb=bodies[i];
      var cm=Math.sqrt(cb._cx*cb._cx+cb._cy*cb._cy+cb._cz*cb._cz);
      var cap=cb._corrMax*1.3;
      if(cm>cap && cm>0){ var cs=cap/cm; cb._cx*=cs; cb._cy*=cs; cb._cz*=cs; }
      cb.p.x+=cb._cx; cb.p.y+=cb._cy; cb.p.z+=cb._cz;
    }
    for(i=0;i<bodies.length;i++){
      var bd = bodies[i];
      if(bd.active && !bd.asleep) updateWorldVerts(bd);
      updateRestState(bd, dt);
    }
  }
  function updateRestState(body, dt){
    if(!body.active || body.asleep || body.cocked) return;
    var lin = Math.sqrt(body.v.x*body.v.x+body.v.y*body.v.y+body.v.z*body.v.z);
    var ang = Math.sqrt(body.w.x*body.w.x+body.w.y*body.w.y+body.w.z*body.w.z);
    if(Math.abs(body.p.x) < BOUNDS.x+0.6 && Math.abs(body.p.z) < BOUNDS.z+0.6)
      body.entered = true;
    var outside = Math.abs(body.p.x) > BOUNDS.x+0.10 || Math.abs(body.p.z) > BOUNDS.z+0.10;
    if((body.entered || body.age > 2.5) &&
       (Math.abs(body.p.x) > BOUNDS.x+2.4 || Math.abs(body.p.z) > BOUNDS.z+2.4 ||
        body.p.y < BOUNDS.tableY-2)){
      body.cocked = true; body.out = true; body.settled = true;
      body.v.x=body.v.y=body.v.z=0; body.w.x=body.w.y=body.w.z=0;
      return;
    }
    var slow = lin < PARAMS.sleepLin && ang < PARAMS.sleepAng;
    if(slow && body.grounded){
      var r = read(body);
      var marginOk = body.sides === 4 ? r.margin > 0.30*body.scale : r.margin > 0.12;
      var canSleep = !outside && r.alignment > PARAMS.sleepAlign && marginOk &&
        body.p.y < body.inradius + 0.30*body.scale + 0.06;
      if(canSleep){
        body.sleepT += dt; body.slowT = 0;
        if(body.sleepT >= PARAMS.sleepTime){
          body.asleep = true; body.settled = true;
          body.v.x=body.v.y=body.v.z=0; body.w.x=body.w.y=body.w.z=0;
        }
        return;
      }
      /* lento ma in posa impossibile: appoggiato, impilato o fuori.
         Non si corregge: è un dado viziato, va rilanciato. */
      body.slowT += dt; body.sleepT = 0;
      if(body.slowT >= PARAMS.cockedSlowTime){
        body.cocked = true; body.out = outside; body.settled = true;
        body.v.x=body.v.y=body.v.z=0; body.w.x=body.w.y=body.w.z=0;
      }
    }else{
      body.sleepT = 0; body.slowT = 0;
    }
    if(body.age > 7){
      var r2 = read(body);
      if(!outside && r2.alignment > PARAMS.cockedAlign && lin < 0.7){
        body.asleep = true; body.settled = true;
      }else{
        body.cocked = true; body.out = outside; body.settled = true;
      }
      body.v.x=body.v.y=body.v.z=0; body.w.x=body.w.y=body.w.z=0;
    }
  }

  /* ---------- lettura del risultato (solo a dado fermo) ---------- */
  function read(body){
    var faces = body.shape.faces;
    var best=-2, second=-2, bestFace=null, worst=2;
    for(var i=0;i<faces.length;i++){
      var f = faces[i];
      _tmpV.x=f.normal[0]; _tmpV.y=f.normal[1]; _tmpV.z=f.normal[2];
      qrot(body.q, _tmpV, _tmpV2);
      var ny = _tmpV2.y;
      if(ny > best){ second=best; best=ny; bestFace=f; }
      else if(ny > second){ second=ny; }
      if(ny < worst) worst=ny;
    }
    if(body.sides === 4){
      /* d4: si legge il numero al vertice in alto */
      var topIdx=0, topY=-Infinity, secondY=-Infinity;
      for(var j=0;j<body.worldVerts.length;j++){
        var y = body.worldVerts[j].y;
        if(y > topY){ secondY=topY; topY=y; topIdx=j; }
        else if(y > secondY){ secondY=y; }
      }
      return {
        value: body.shape.vertexValues[topIdx],
        alignment: -worst,               /* faccia in basso piatta */
        margin: topY-secondY,
        face: bestFace
      };
    }
    return { value: bestFace.value, alignment: best, margin: best-second, face: bestFace };
  }
  function allSettled(bodies){
    return bodies.every(function(b){ return b.active && b.settled; });
  }

  /* ---------- simulazione completa (validazione / fallback) ---------- */
  function simulate(specs, opts, rng){
    opts = opts || {}; rng = rng || Math.random;
    var scale = scaleForCount(specs.length);
    var bodies = specs.map(function(s){ return createBody(s.sides, s.scale||scale); });
    makeThrow(bodies, opts, rng);
    var dt = 1/240, t = 0, rethrows = 0, escapes = 0, impacts = 0;
    var events = [];
    while(t < 30){
      events.length = 0;
      step(bodies, dt, events);
      impacts += events.length;
      t += dt;
      if(allSettled(bodies)){
        var bad = bodies.filter(function(b){ return b.cocked; });
        if(!bad.length) break;
        bad.forEach(function(b){
          rethrows++; if(b.out) escapes++;
          b.rethrows++;
        });
        makeThrow(bad, { gentle:true, reduced:opts.reduced,
          energyScale:opts.energyScale,
          avoid:bodies.filter(function(b){ return !b.cocked; })
            .map(function(b){ return {x:b.p.x,z:b.p.z}; }) }, rng);
      }
    }
    return {
      values: bodies.map(function(b){ return read(b).value; }),
      alignments: bodies.map(function(b){ return read(b).alignment; }),
      duration: t, rethrows: rethrows, escapes: escapes, impacts: impacts,
      bodies: bodies
    };
  }

  return {
    BOUNDS: BOUNDS, PARAMS: PARAMS,
    getShape: getShape, createBody: createBody, makeThrow: makeThrow,
    step: step, read: read, allSettled: allSettled, simulate: simulate,
    scaleForCount: scaleForCount, randomQuat: randomQuat,
    floorHeightAt: floorHeightAt, updateWorldVerts: updateWorldVerts
  };
})();
if(typeof module !== "undefined" && module.exports) module.exports = DiceEngine;

