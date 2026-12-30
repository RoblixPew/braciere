
/* Braciere 3.0 slice-h.js */
/* =====================================================================
   Braciere 3.0 — slice H: relay TURN vero (priorità assoluta)
   Diagnosi reale (Opera Android, rete dati): OpenRelay e TURN PeerJS
   morti, solo candidati host/srflx => su CGNAT mobile la sessione
   non si apre. Il relay affidabile richiede credenziali temporanee
   da un endpoint HTTPS proprio (Worker Cloudflare, vedi
   worker-cloudflare.js + setup-cloudflare-it.md). Nessuna chiave
   nell'app/repo: qui vive solo l'URL pubblico del Worker.

   Layer additivo: incollare come ultimo <script> prima di </body>.
   Non modifica sorgente/stato campagna/snapshot. Avvolge:
   - sessionFetchTurnServers: più endpoint in fallback (primario +
     riserve), fetch parallela con timeout, cache con scadenza;
   - sessionPeerOptions: la modalità 2 «predefinita PeerJS» non
     scarta più l'ICE dedicato (era una trappola su CGNAT: buttava
     via proprio il relay buono); con relay dedicato attivo i TURN
     morti noti (OpenRelay/PeerJS) escono dalla lista;
   - sessionDiagLog: se ICE fallisce e manca il relay, banner chiaro.
   UI evidente (non più nascosta nella diagnostica): card in
   Sessione, riga in Impostazioni > Sessione giocatori, box nella
   schermata join. Test relay one-click con verdetto per provider.
   Diagnostica senza IP, senza credenziali, senza URL completi.
   ===================================================================== */
(function(){
"use strict";
if(typeof window==="undefined") return;
if(window.__braciere30H) return;
window.__braciere30H = true;

var H_VERSION = "3.0-H";
var H_ENDPOINTS_KEY = "braciere-turn-endpoints-v2"; /* JSON [url,...] */
var H_LEGACY_KEY = "braciere-turn-endpoint-v1";     /* chiave 2.2.0 */
var H_LASTTEST_KEY = "braciere-turn-lasttest-v1";
var H_MAX_ENDPOINTS = 3;
var H_FETCH_TIMEOUT_MS = 6000;
var H_TEST_TIMEOUT_MS = 14000;
var H_CACHE_MS = 10*60*1000;
var H_DEAD_TURN_HOSTS = ["openrelay.metered.ca","turn.peerjs.com"];

/* ---------------- funzioni pure (testabili) ---------------- */
function hIsHttpsUrl(v){
  if(typeof v!=="string") return false;
  v=v.trim();
  if(v.length<12||v.length>500) return false;
  if(!/^https:\/\/[^\s"'<>]+$/i.test(v)) return false;
  try{ var u=new URL(v); return u.protocol==="https:"&&!!u.hostname; }
  catch(e){ return false; }
}
function hNormalizeEndpoints(list){
  var out=[], seen={};
  (Array.isArray(list)?list:[]).forEach(function(v){
    if(typeof v!=="string") return;
    v=v.trim().replace(/\/+$/,"");
    if(!hIsHttpsUrl(v)||seen[v]) return;
    seen[v]=1; out.push(v);
  });
  return out.slice(0,H_MAX_ENDPOINTS);
}
function hHostOf(url){
  try{ return new URL(String(url)).hostname; }catch(e){ return ""; }
}
/* Estrae la lista iceServers da qualunque forma nota:
   [..] | {iceServers:[..]} | {iceServers:{..}} | {urls,username,..}
   (Cloudflare e Metered inclusi). Ritorna [] se non valida. */
function hExtractIceServers(data){
  if(!data||typeof data!=="object") return [];
  if(Array.isArray(data)) return data;
  if(Array.isArray(data.iceServers)) return data.iceServers;
  if(data.iceServers&&typeof data.iceServers==="object")
    return [data.iceServers];
  if(data.urls) return [data];
  return [];
}
function hSanitizeIceServers(list){
  if(typeof sessionSanitizeIceServers==="function")
    return sessionSanitizeIceServers(list);
  var out=[];
  (Array.isArray(list)?list:[]).slice(0,8).forEach(function(srv){
    if(!srv||typeof srv!=="object") return;
    var urls=(Array.isArray(srv.urls)?srv.urls:[srv.urls]).filter(
      function(u){ return typeof u==="string"&&u.length<=300&&
        /^(stun|turn|turns):/.test(u); }).slice(0,8);
    if(!urls.length) return;
    var clean={urls:urls};
    if(typeof srv.username==="string")
      clean.username=srv.username.slice(0,200);
    if(typeof srv.credential==="string")
      clean.credential=srv.credential.slice(0,400);
    out.push(clean);
  });
  return out;
}
/* Copertura porte/trasporti: su rete dati servono 443/80 TCP/TLS,
   non solo 3478 UDP. Punteggio descrittivo per il verdetto. */
function hTurnCoverage(servers){
  var cov={turnUrls:0,udp:false,tcp:false,tls:false,
           p3478:false,p443:false,p80:false,p5349:false,hosts:[]};
  (servers||[]).forEach(function(srv){
    (Array.isArray(srv.urls)?srv.urls:[srv.urls]).forEach(function(u){
      if(typeof u!=="string"||!/^turns?:/.test(u)) return;
      cov.turnUrls++;
      var m=/^turns?:([^:/?]+)(?::(\d+))?(\?[^#]*)?/.exec(u);
      if(!m) return;
      if(cov.hosts.indexOf(m[1])<0) cov.hosts.push(m[1]);
      var port=m[2]?parseInt(m[2],10):(u.indexOf("turns:")===0?5349:3478);
      var tcp=/transport=tcp/i.test(m[3]||"")||u.indexOf("turns:")===0;
      if(u.indexOf("turns:")===0) cov.tls=true;
      if(tcp) cov.tcp=true; else cov.udp=true;
      if(port===3478) cov.p3478=true;
      if(port===443) cov.p443=true;
      if(port===80) cov.p80=true;
      if(port===5349) cov.p5349=true;
    });
  });
  cov.goodForMobile = cov.turnUrls>0&&(cov.p443||cov.p80);
  return cov;
}
function hCoverageText(cov){
  if(!cov||!cov.turnUrls) return "nessun URL TURN";
  var parts=[];
  if(cov.udp) parts.push("UDP");
  if(cov.tcp) parts.push("TCP");
  if(cov.tls) parts.push("TLS");
  var ports=[];
  if(cov.p3478) ports.push("3478");
  if(cov.p5349) ports.push("5349");
  if(cov.p443) ports.push("443");
  if(cov.p80) ports.push("80");
  return cov.turnUrls+" URL TURN ("+parts.join("/")+
    "; porte "+(ports.join(", ")||"?")+")"+
    (cov.goodForMobile?" — buone per rete dati (443/80)":
      " — ATTENZIONE: niente 443/80, su rete dati può essere bloccato");
}
/* Verdetto test relay da conteggi candidati (mai IP). */
function hRelayVerdict(r){
  if(!r) return {ok:false,level:"err",title:"Test non eseguito",
    detail:"Riprova."};
  if(r.relay>0){
    var via=[];
    if(r.relayUdp) via.push("UDP ×"+r.relayUdp);
    if(r.relayTcp) via.push("TCP/TLS ×"+r.relayTcp);
    return {ok:true,level:"ok",
      title:"Relay FUNZIONA su questa rete",
      detail:r.relay+" candidati relay ottenuti ("+
        (via.join(", ")||"trasporto ?")+"). Con questo relay anche "+
        "una rete mobile CGNAT può entrare in sessione."};
  }
  if(r.errorKind==="no-endpoint")
    return {ok:false,level:"warn",
      title:"Nessun relay dedicato impostato",
      detail:"Di serie restano solo i relay gratuiti noti, risultati "+
        "morti su rete dati (solo host/srflx). Imposta l'endpoint del "+
        "tuo Worker Cloudflare qui sopra: guida in "+
        "setup-cloudflare-it.md (un solo account, pochi minuti)."};
  if(r.errorKind==="endpoint-http"||r.errorKind==="endpoint-net")
    return {ok:false,level:"err",
      title:"Endpoint credenziali non raggiungibile",
      detail:(r.errorDetail||"")+" Controlla: URL esatto con "+
        "https:// e percorso /credenziali-turn, Worker pubblicato, "+
        "CORS del Worker che include questa origine. Su desktop "+
        "Tauri l'origine del Worker va anche nella CSP connect-src."};
  if(r.errorKind==="endpoint-shape")
    return {ok:false,level:"err",
      title:"Endpoint raggiunto ma risposta senza TURN validi",
      detail:"La risposta deve contenere iceServers con URL turn:/"+
        "turns:, username e credential temporanei. Controlla le "+
        "variabili/secret del Worker (TURN_KEY_ID, "+
        "TURN_KEY_API_TOKEN) senza incollarli nell'app."};
  if(r.authErrors>0)
    return {ok:false,level:"err",
      title:"Relay rifiuta le credenziali",
      detail:"Il server TURN risponde ma rifiuta username/password "+
        "(errori ICE 401/403). Credenziali scadute o chiave TURN "+
        "sbagliata lato Worker: rigenera la chiave e aggiorna i "+
        "secret del Worker."};
  return {ok:false,level:"err",
    title:"Nessun candidato relay su questa rete",
    detail:"Credenziali ricevute ma nessun relay ottenuto entro "+
      Math.round(H_TEST_TIMEOUT_MS/1000)+" s (candidati: "+
      (r.summary||"nessuno")+"). La rete blocca probabilmente UDP e "+
      "le porte TURN: servono URL turns:…:443?transport=tcp "+
      "(Cloudflare li fornisce). Se sei su Wi-Fi aziendale/scuola "+
      "prova da rete dati o altra rete."};
}
function hCandidateKind(candidateStr){
  var m=/ typ (\w+)/.exec(String(candidateStr||""));
  var p=/\b(udp|tcp)\b/i.exec(String(candidateStr||""));
  return {typ:m?m[1]:"?", proto:p?p[1].toLowerCase():"?"};
}
function hIsDeadTurnUrl(u){
  return H_DEAD_TURN_HOSTS.some(function(h){
    return String(u).indexOf(h)>=0; });
}

/* ---------------- storage endpoint ---------------- */
function hLoadEndpoints(){
  var list=[];
  try{
    var raw=window.localStorage.getItem(H_ENDPOINTS_KEY);
    if(raw) list=hNormalizeEndpoints(JSON.parse(raw));
  }catch(e){}
  if(!list.length){
    try{
      var legacy=window.localStorage.getItem(H_LEGACY_KEY);
      if(legacy) list=hNormalizeEndpoints([legacy]);
    }catch(e){}
  }
  return list;
}
function hSaveEndpoints(list){
  list=hNormalizeEndpoints(list);
  try{
    if(list.length){
      window.localStorage.setItem(H_ENDPOINTS_KEY,JSON.stringify(list));
      /* compat 2.2.0: il primario resta nella chiave vecchia, così
         sessionTurnEndpoint()/UI esistenti vedono lo stesso valore */
      window.localStorage.setItem(H_LEGACY_KEY,list[0]);
    }else{
      window.localStorage.removeItem(H_ENDPOINTS_KEY);
      window.localStorage.removeItem(H_LEGACY_KEY);
    }
  }catch(e){}
  hCache={at:0,servers:null,expiresAt:0};
  if(typeof sessionTurnCache!=="undefined"){
    try{ sessionTurnCache={at:0,servers:null}; }catch(e){}
  }
  return list;
}

/* ---------------- fetch credenziali multi-provider ---------------- */
var hCache={at:0,servers:null,expiresAt:0};
function hDiag(side,msg){
  try{
    if(typeof sessionDiagLog==="function") sessionDiagLog(side,msg);
  }catch(e){}
}
function hFetchOne(endpoint,side){
  var ctrl=("AbortController" in window)?new AbortController():null;
  var timer=ctrl?setTimeout(function(){ctrl.abort();},
    H_FETCH_TIMEOUT_MS):null;
  return fetch(endpoint,{method:"GET",cache:"no-store",
      credentials:"omit",
      signal:ctrl?ctrl.signal:undefined})
    .then(function(r){
      if(timer) clearTimeout(timer);
      if(!r.ok){
        var e=new Error("HTTP "+r.status); e.kind="endpoint-http";
        e.status=r.status; throw e;
      }
      return r.json();
    })
    .then(function(data){
      var servers=hSanitizeIceServers(hExtractIceServers(data));
      var cov=hTurnCoverage(servers);
      if(!cov.turnUrls){
        var e=new Error("risposta senza URL TURN");
        e.kind="endpoint-shape"; throw e;
      }
      var exp=0;
      if(data&&typeof data.expiresAt==="number") exp=data.expiresAt;
      else if(data&&typeof data.ttl==="number")
        exp=Date.now()+data.ttl*1000;
      return {endpoint:endpoint,servers:servers,cov:cov,expiresAt:exp,
              provider:(data&&data.provider)||hHostOf(endpoint)};
    })
    .catch(function(err){
      if(timer) clearTimeout(timer);
      if(!err.kind) err.kind="endpoint-net";
      err.endpoint=endpoint;
      throw err;
    });
}
/* Tutti gli endpoint in parallelo; vince chi risponde, in ordine di
   priorità. Se più provider rispondono li uniamo (dedup per URL):
   ICE sceglie la strada che passa. Fallimento totale = [] con
   diagnostica chiara, mai blocco del collegamento. */
function hFetchTurnServers(side){
  var endpoints=hLoadEndpoints();
  if(!endpoints.length) return Promise.resolve([]);
  var now=Date.now();
  if(hCache.servers&&now-hCache.at<H_CACHE_MS&&
     (!hCache.expiresAt||now<hCache.expiresAt-60000))
    return Promise.resolve(hCache.servers);
  var settled=endpoints.map(function(ep){
    return hFetchOne(ep,side).then(
      function(ok){ return {ok:true,value:ok}; },
      function(err){ return {ok:false,error:err,endpoint:ep}; });
  });
  return Promise.all(settled).then(function(results){
    var servers=[], seen={}, expiresAt=0, okCount=0;
    results.forEach(function(r,i){
      if(r.ok){
        okCount++;
        hDiag(side,"Relay dedicato "+(i+1)+"/"+endpoints.length+
          " ("+hHostOf(r.value.endpoint)+"): credenziali OK, "+
          hCoverageText(r.value.cov)+".");
        if(r.value.expiresAt&&
           (!expiresAt||r.value.expiresAt<expiresAt))
          expiresAt=r.value.expiresAt;
        r.value.servers.forEach(function(srv){
          var key=(Array.isArray(srv.urls)?srv.urls:[srv.urls])
            .join("|")+"|"+(srv.username||"");
          if(seen[key]) return;
          seen[key]=1; servers.push(srv);
        });
      }else{
        hDiag(side,"Relay dedicato "+(i+1)+"/"+endpoints.length+
          " ("+hHostOf(r.endpoint)+") non utilizzabile: "+
          (r.error&&r.error.message?r.error.message:"rete")+
          (endpoints.length>1?"; provo il provider successivo.":"."));
      }
    });
    if(!okCount){
      hDiag(side,"Nessun relay dedicato utilizzabile: continuo con "+
        "STUN + relay gratuiti noti (su rete dati possono non "+
        "bastare). Usa «Prova relay ora» per il verdetto.");
      return [];
    }
    hCache={at:Date.now(),servers:servers,expiresAt:expiresAt};
    return servers;
  });
}

/* ---------------- wrap sessione esistente ---------------- */
try{
  if(typeof sessionFetchTurnServers==="function"){
    var hOrigFetch=sessionFetchTurnServers;
    sessionFetchTurnServers=function(side){
      if(hLoadEndpoints().length) return hFetchTurnServers(side);
      return hOrigFetch(side); /* config manuale locale 2.2.0 */
    };
  }
}catch(e){}
try{
  if(typeof sessionPeerOptions==="function"){
    var hOrigOptions=sessionPeerOptions;
    sessionPeerOptions=function(mode,side){
      var hasDedicated=hLoadEndpoints().length>0;
      if(mode===2&&hasDedicated){
        /* Prima: modalità 2 = default PeerJS, buttava via il relay
           dedicato proprio quando serviva. Ora: relay forzato con
           la nostra lista completa. */
        hDiag(side,"Strategia «predefinita PeerJS» sostituita da "+
          "relay forzato: hai un relay dedicato impostato e non va "+
          "scartato su rete mobile.");
        mode=1;
      }
      return hOrigOptions(mode,side).then(function(opts){
        if(opts&&opts.config&&Array.isArray(opts.config.iceServers)&&
           hasDedicated){
          /* Via i TURN morti noti: rallentano la raccolta ICE con
             errori 701 e non hanno mai dato un candidato relay. */
          opts.config.iceServers=opts.config.iceServers
            .map(function(srv){
              var urls=(Array.isArray(srv.urls)?srv.urls:[srv.urls])
                .filter(function(u){ return !hIsDeadTurnUrl(u); });
              if(!urls.length) return null;
              var copy={urls:urls};
              if(srv.username) copy.username=srv.username;
              if(srv.credential) copy.credential=srv.credential;
              return copy;
            })
            .filter(Boolean);
        }
        return opts;
      });
    };
  }
}catch(e){}

/* ---------------- test relay one-click ---------------- */
function hGatherRelay(iceServers,label){
  return new Promise(function(resolve){
    var r={label:label,relay:0,relayUdp:0,relayTcp:0,host:0,srflx:0,
           other:0,authErrors:0,errors:[],summary:""};
    if(typeof RTCPeerConnection==="undefined"){
      r.errorKind="no-webrtc"; r.summary="WebRTC non supportato";
      resolve(r); return;
    }
    var pc;
    try{
      pc=new RTCPeerConnection({iceServers:iceServers,
        iceTransportPolicy:"relay",iceCandidatePoolSize:0});
    }catch(e){
      r.errorKind="no-webrtc"; r.summary=String(e&&e.message||e);
      resolve(r); return;
    }
    var done=false;
    var finish=function(){
      if(done) return; done=true;
      clearTimeout(timer);
      var parts=[];
      if(r.relay) parts.push("relay×"+r.relay);
      if(r.srflx) parts.push("srflx×"+r.srflx);
      if(r.host) parts.push("host×"+r.host);
      if(r.other) parts.push("altri×"+r.other);
      r.summary=parts.join(", ")||"nessun candidato";
      try{ pc.close(); }catch(e){}
      resolve(r);
    };
    var timer=setTimeout(finish,H_TEST_TIMEOUT_MS);
    pc.addEventListener("icecandidate",function(ev){
      if(!ev.candidate){ finish(); return; }
      var k=hCandidateKind(ev.candidate.candidate);
      if(k.typ==="relay"){
        r.relay++;
        if(k.proto==="udp") r.relayUdp++; else r.relayTcp++;
        /* relay ottenuto: basta, non aspettare tutta la raccolta */
        if(r.relay>=2) finish();
      }
      else if(k.typ==="host") r.host++;
      else if(k.typ==="srflx") r.srflx++;
      else r.other++;
    });
    pc.addEventListener("icecandidateerror",function(ev){
      var code=ev.errorCode||0;
      if(code===401||code===403) r.authErrors++;
      var host=String(ev.url||"").replace(/^(stun|turn|turns):/,"")
        .split(/[?:]/)[0];
      var line="errore ICE "+(code||"?")+(host?" da "+host:"");
      if(r.errors.indexOf(line)<0&&r.errors.length<6)
        r.errors.push(line);
    });
    pc.addEventListener("icegatheringstatechange",function(){
      if(pc.iceGatheringState==="complete") finish();
    });
    try{
      pc.createDataChannel("braciere-relay-test");
      pc.createOffer().then(function(offer){
        return pc.setLocalDescription(offer);
      }).catch(function(){ finish(); });
    }catch(e){ finish(); }
  });
}
/* Prova in sequenza: ogni endpoint dedicato, poi i relay gratuiti
   noti come confronto. Ritorna {verdict, rows:[...]}. */
function hTestRelay(onProgress){
  var endpoints=hLoadEndpoints();
  var rows=[];
  var progress=function(msg){ if(onProgress) onProgress(msg); };
  if(!endpoints.length){
    var r0={label:"Relay dedicato",relay:0,errorKind:"no-endpoint",
            summary:"endpoint non impostato"};
    rows.push(r0);
    return hTestBaseFallback(progress).then(function(base){
      rows=rows.concat(base);
      return {verdict:hRelayVerdict(r0),rows:rows,
              dedicatedOk:false};
    });
  }
  var chain=Promise.resolve(), firstOk=null, firstErr=null;
  endpoints.forEach(function(ep,i){
    chain=chain.then(function(){
      if(firstOk) return null; /* già un relay buono: stop */
      progress("Provo relay dedicato "+(i+1)+"/"+endpoints.length+
        " ("+hHostOf(ep)+"): chiedo le credenziali…");
      return hFetchOne(ep,"test").then(function(ok){
        progress("Credenziali OK ("+hCoverageText(ok.cov)+
          "). Raccolgo candidati relay (max "+
          Math.round(H_TEST_TIMEOUT_MS/1000)+" s)…");
        return hGatherRelay(ok.servers,
          "Dedicato "+(i+1)+" · "+hHostOf(ep)).then(function(r){
          r.coverage=hCoverageText(ok.cov);
          rows.push(r);
          if(r.relay>0) firstOk=r; else if(!firstErr) firstErr=r;
        });
      }).catch(function(err){
        var r={label:"Dedicato "+(i+1)+" · "+hHostOf(ep),relay:0,
          errorKind:err.kind||"endpoint-net",
          errorDetail:"("+hHostOf(ep)+": "+
            (err.message||"rete")+")",
          summary:"endpoint non utilizzabile",errors:[]};
        rows.push(r);
        if(!firstErr) firstErr=r;
      });
    });
  });
  return chain.then(function(){
    if(firstOk)
      return {verdict:hRelayVerdict(firstOk),rows:rows,
              dedicatedOk:true};
    return hTestBaseFallback(progress).then(function(base){
      rows=rows.concat(base);
      var baseOk=base.filter(function(r){return r.relay>0;})[0];
      if(baseOk){
        var v=hRelayVerdict(baseOk);
        v.level="warn";
        v.title="Relay dedicato KO, ma un relay gratuito risponde";
        v.detail="Il dedicato non ha dato candidati relay; "+
          baseOk.label+" sì, su questa rete. Non farci affidamento "+
          "per le sessioni su rete dati: sistema il dedicato.";
        return {verdict:v,rows:rows,dedicatedOk:false};
      }
      return {verdict:hRelayVerdict(firstErr),rows:rows,
              dedicatedOk:false};
    });
  });
}
function hTestBaseFallback(progress){
  var base=[];
  try{
    if(typeof sessionBaseIceServers==="function")
      base=sessionBaseIceServers().filter(function(srv){
        return (Array.isArray(srv.urls)?srv.urls:[srv.urls])
          .some(function(u){ return /^turns?:/.test(u); });
      });
  }catch(e){}
  var rows=[], chain=Promise.resolve();
  base.forEach(function(srv){
    var urls=Array.isArray(srv.urls)?srv.urls:[srv.urls];
    var host=String(urls[0]).replace(/^(stun|turn|turns):/,"")
      .split(/[?:]/)[0];
    chain=chain.then(function(){
      progress("Confronto: provo il relay gratuito "+host+"…");
      return hGatherRelay([srv],"Gratuito · "+host)
        .then(function(r){ rows.push(r); });
    });
  });
  return chain.then(function(){ return rows; });
}

/* ---------------- UI evidente ---------------- */
var H_CSS=[
".h30-card{border:1px solid var(--line,#444);border-radius:12px;",
"padding:12px 14px;margin:12px 0;background:var(--panel2,transparent)}",
".h30-card h4{margin:0 0 6px;font-size:1rem}",
".h30-pill{display:inline-block;padding:2px 10px;border-radius:999px;",
"font-size:.82rem;font-weight:600;border:1px solid currentColor}",
".h30-pill.ok{color:#2e9e5b}.h30-pill.warn{color:#d9930d}",
".h30-pill.err{color:#d64545}",
".h30-row{display:flex;gap:8px;flex-wrap:wrap;margin:8px 0}",
".h30-row input[type=url]{flex:1 1 260px;min-width:0}",
".h30-result{white-space:pre-wrap;font-size:.92rem;margin:8px 0}",
".h30-result.ok{color:#2e9e5b}.h30-result.warn{color:#d9930d}",
".h30-result.err{color:#d64545}",
".h30-small{font-size:.86rem;opacity:.85}",
".h30-banner{border:1px solid #d9930d;border-radius:10px;",
"padding:10px 12px;margin:10px 0}"
].join("\n");
function hEl(tag,cls,text){
  var e=document.createElement(tag);
  if(cls) e.className=cls;
  if(text!=null) e.textContent=text;
  return e;
}
function hLastTest(){
  try{ return JSON.parse(
    window.localStorage.getItem(H_LASTTEST_KEY)||"null"); }
  catch(e){ return null; }
}
function hStatusPill(){
  var eps=hLoadEndpoints(), last=hLastTest();
  if(!eps.length)
    return {cls:"warn",text:"Relay dedicato: NON impostato — su "+
      "rete dati i giocatori possono non entrare"};
  if(last&&last.ok&&last.endpoints===eps.join("|"))
    return {cls:"ok",text:"Relay dedicato: impostato e testato OK ("+
      new Date(last.at).toLocaleString("it-IT")+")"};
  if(last&&!last.ok&&last.endpoints===eps.join("|"))
    return {cls:"err",text:"Relay dedicato: impostato ma ultimo "+
      "test FALLITO ("+new Date(last.at).toLocaleString("it-IT")+")"};
  return {cls:"warn",text:"Relay dedicato: impostato, mai testato "+
    "su questo dispositivo — premi «Prova relay ora»"};
}
var hPanels=[];
function hRefreshPanels(){
  var pill=hStatusPill(), eps=hLoadEndpoints();
  hPanels.forEach(function(p){
    p.pill.className="h30-pill "+pill.cls;
    p.pill.textContent=pill.text;
    p.inputs.forEach(function(inp,i){
      if(document.activeElement!==inp) inp.value=eps[i]||"";
    });
  });
  /* sincronizza anche gli input 2.2.0 nascosti nella diagnostica */
  ["#turnEndpointInput","#joinTurnEndpointInput"].forEach(
    function(sel){
      var el=document.querySelector(sel);
      if(el&&document.activeElement!==el) el.value=eps[0]||"";
    });
}
function hBuildPanel(context){
  var card=hEl("div","h30-card");
  card.setAttribute("data-h30-panel",context);
  var title=hEl("h4",null,
    "Relay per rete mobile (consigliato per giocare da telefono)");
  var pill=hEl("span","h30-pill warn","");
  var intro=hEl("p","h30-small",
    "Senza relay dedicato, con rete dati/CGNAT la sessione può non "+
    "aprirsi (diagnosi reale: relay gratuiti morti, solo host/srflx). "+
    "Incolla l'indirizzo HTTPS del tuo Worker che fornisce "+
    "credenziali TURN temporanee (Cloudflare: 1000 GB/mese gratis; "+
    "guida passo-passo in setup-cloudflare-it.md). Va impostato su "+
    "DM e telefoni dei giocatori. Nessuna chiave va incollata qui: "+
    "solo l'URL pubblico, es. https://braciere-relay.TUO-NOME."+
    "workers.dev/credenziali-turn");
  card.appendChild(title); card.appendChild(pill);
  card.appendChild(intro);
  var inputs=[];
  var labels=["Endpoint primario (Cloudflare)",
              "Riserva 1 (opzionale, es. secondo Worker/Metered)",
              "Riserva 2 (opzionale)"];
  labels.forEach(function(label,i){
    var row=hEl("div","h30-row");
    var inp=document.createElement("input");
    inp.type="url"; inp.autocomplete="off"; inp.spellcheck=false;
    inp.placeholder=(i===0?"https://…/credenziali-turn":
      "https://… (riserva, facoltativo)");
    inp.setAttribute("aria-label",label);
    row.appendChild(inp); card.appendChild(row);
    inputs.push(inp);
  });
  var actions=hEl("div","h30-row");
  var saveBtn=hEl("button","btn small","Salva relay");
  saveBtn.type="button";
  var testBtn=hEl("button","btn small primary","Prova relay ora");
  testBtn.type="button";
  var copyBtn=hEl("button","btn small",
    "Copia istruzioni per i giocatori");
  copyBtn.type="button";
  actions.appendChild(saveBtn); actions.appendChild(testBtn);
  actions.appendChild(copyBtn); card.appendChild(actions);
  var result=hEl("div","h30-result","");
  result.setAttribute("role","status");
  card.appendChild(result);
  var note=hEl("p","h30-small",
    "Il test chiede le credenziali e raccoglie solo candidati relay "+
    "(max ~"+Math.round(H_TEST_TIMEOUT_MS/1000)+" s per provider): "+
    "non mostra indirizzi IP né credenziali. Fallo anche dal "+
    "telefono con Wi-Fi spento: è la rete che conta.");
  card.appendChild(note);

  saveBtn.addEventListener("click",function(){
    var vals=inputs.map(function(i){return i.value;});
    var bad=vals.filter(function(v){
      return v.trim()&&!hIsHttpsUrl(v.trim()); });
    if(bad.length){
      result.className="h30-result err";
      result.textContent="Serve un indirizzo HTTPS completo "+
        "(https://…). Non salvato.";
      return;
    }
    var saved=hSaveEndpoints(vals);
    hRefreshPanels();
    result.className="h30-result "+(saved.length?"ok":"warn");
    result.textContent=saved.length?
      "Relay salvato su questo dispositivo ("+saved.length+
      " endpoint). Ora premi «Prova relay ora».":
      "Relay rimosso: restano solo i relay gratuiti noti.";
    if(typeof showGlobalToast==="function")
      showGlobalToast(saved.length?
        "Relay TURN dedicato salvato.":"Relay TURN rimosso.");
  });
  testBtn.addEventListener("click",function(){
    /* salva prima ciò che è scritto, così il test prova quello */
    var vals=inputs.map(function(i){return i.value;});
    if(vals.some(function(v){return v.trim()&&!hIsHttpsUrl(v.trim());})){
      result.className="h30-result err";
      result.textContent="Indirizzo non valido: serve https://…";
      return;
    }
    hSaveEndpoints(vals); hRefreshPanels();
    testBtn.disabled=true;
    result.className="h30-result";
    result.textContent="Test relay in corso…";
    hTestRelay(function(msg){ result.textContent=msg; })
      .then(function(out){
        testBtn.disabled=false;
        var lines=[(out.verdict.ok?"✅ ":"❌ ")+out.verdict.title,
                   out.verdict.detail,""];
        out.rows.forEach(function(r){
          lines.push("• "+r.label+": "+
            (r.relay>0?"relay ×"+r.relay+" ("+r.summary+")":
             "nessun relay ("+(r.summary||"")+")")+
            (r.coverage?" · "+r.coverage:"")+
            (r.errors&&r.errors.length?
              " · "+r.errors.join("; "):""));
        });
        result.className="h30-result "+out.verdict.level;
        result.textContent=lines.join("\n");
        try{
          window.localStorage.setItem(H_LASTTEST_KEY,JSON.stringify({
            at:Date.now(),ok:!!out.dedicatedOk,
            endpoints:hLoadEndpoints().join("|")}));
        }catch(e){}
        hRefreshPanels();
        hDiag(context==="join"?"giocatore":"DM",
          "Test relay: "+out.verdict.title+". "+
          out.rows.map(function(r){
            return r.label+"="+(r.relay>0?
              "relay×"+r.relay:"nessun relay"); }).join(", ")+".");
      })
      .catch(function(err){
        testBtn.disabled=false;
        result.className="h30-result err";
        result.textContent="Test relay fallito: "+
          (err&&err.message?err.message:"errore sconosciuto");
      });
  });
  copyBtn.addEventListener("click",function(){
    var eps=hLoadEndpoints();
    var text=eps.length?
      "Per entrare nella sessione Braciere da rete mobile: apri il "+
      "link del DM, nella schermata di ingresso incolla questo "+
      "indirizzo nel box «Relay per rete mobile» e premi Salva "+
      "relay, poi «Prova relay ora»: deve dire Relay FUNZIONA.\n"+
      eps[0]:
      "Prima imposta e salva il relay qui sopra, poi copia le "+
      "istruzioni per i giocatori.";
    var done=function(){
      result.className="h30-result ok";
      result.textContent=eps.length?
        "Istruzioni copiate: mandale ai giocatori (WhatsApp/Discord).":
        text;
    };
    if(navigator.clipboard&&navigator.clipboard.writeText)
      navigator.clipboard.writeText(text).then(done,function(){
        result.textContent=text; });
    else result.textContent=text;
  });
  hPanels.push({card:card,pill:pill,inputs:inputs,result:result});
  return card;
}
function hMount(){
  try{
    var style=document.createElement("style");
    style.textContent=H_CSS; document.head.appendChild(style);
  }catch(e){}
  /* 1) Sessione DM: card evidente PRIMA della diagnostica chiusa */
  try{
    var sessionCard=document.querySelector("#sessionCard");
    if(sessionCard&&!sessionCard.querySelector("[data-h30-panel]")){
      var diag=sessionCard.querySelector("#sessionDiag");
      var panel=hBuildPanel("dm");
      if(diag) sessionCard.insertBefore(panel,diag);
      else sessionCard.appendChild(panel);
    }
  }catch(e){}
  /* 2) Impostazioni > Sessione giocatori: stessa card, non solo
        un rimando alla card Archivio */
  try{
    var btn=document.querySelector("#setOpenSession");
    var card=btn?btn.closest(".section-card"):null;
    if(card&&!card.querySelector("[data-h30-panel]"))
      card.appendChild(hBuildPanel("settings"));
  }catch(e){}
  /* 3) Schermata join giocatore: box visibile prima della
        diagnostica chiusa (il giocatore su rete dati è quello
        che ne ha bisogno) */
  try{
    var joinDiag=document.querySelector("#joinDiag");
    if(joinDiag&&joinDiag.parentNode&&
       !joinDiag.parentNode.querySelector("[data-h30-panel]"))
      joinDiag.parentNode.insertBefore(hBuildPanel("join"),joinDiag);
  }catch(e){}
  hRefreshPanels();
}
/* Banner se ICE fallisce senza relay dedicato: errore mai silenzioso */
var hBannerShown=false;
try{
  if(typeof sessionDiagLog==="function"){
    var hOrigDiag=sessionDiagLog;
    sessionDiagLog=function(side,msg){
      hOrigDiag(side,msg);
      if(hBannerShown||hLoadEndpoints().length) return;
      if(!/ICE fallito|nessuna strada/i.test(String(msg))) return;
      hBannerShown=true;
      try{
        var host=document.querySelector("#sessionCard")||
                 document.querySelector("#joinScreen .join-card");
        if(!host) return;
        var banner=hEl("div","h30-banner",
          "⚠️ Collegamento bloccato dalla rete (NAT/CGNAT) e nessun "+
          "relay dedicato impostato: è la causa più probabile. "+
          "Imposta il relay Cloudflare nel box «Relay per rete "+
          "mobile» qui sopra e premi «Prova relay ora» — guida "+
          "setup-cloudflare-it.md. Senza, da rete dati può non "+
          "entrare nessuno.");
        var panel=host.querySelector("[data-h30-panel]");
        if(panel) host.insertBefore(banner,panel);
        else host.appendChild(banner);
        banner.scrollIntoView({block:"nearest"});
      }catch(e){}
    };
  }
}catch(e){}

if(document.readyState==="loading")
  document.addEventListener("DOMContentLoaded",hMount);
else hMount();

/* API per integrazione/test */
window.Braciere30H={
  version:H_VERSION,
  endpoints:hLoadEndpoints,
  saveEndpoints:hSaveEndpoints,
  fetchTurnServers:hFetchTurnServers,
  testRelay:hTestRelay,
  verdict:hRelayVerdict,
  coverage:hTurnCoverage,
  normalizeEndpoints:hNormalizeEndpoints,
  extractIceServers:hExtractIceServers,
  refresh:hRefreshPanels
};
})();

