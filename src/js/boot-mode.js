
/* Modalità giocatori: decisa subito, prima di costruire l'interfaccia DM.
   #player (anche #/player) o ?player=1 bastano da soli: nessun opener,
   nessun handshake. La classe su <html> nasconde il DM via CSS anche se
   uno script successivo dovesse fallire (es. finestra nativa Tauri). */
(function(){
  var player = false;
  var joinCode = null; /* null = non è modalità giocatori collegati */
  try{
    var h = (window.location.hash || "").toLowerCase();
    var q = (window.location.search || "").toLowerCase();
    player = /(^|[#\/&?])player(=1|=true)?($|[&\/])/.test(h) ||
             /[?&](player(=1|=true)?|view=player|mode=player)(&|$)/.test(q);
    /* Sessione giocatori collegati (1.4.0): #giocatori oppure
       #join=CODICE. È una vista giocatori a tutti gli effetti (DM mai
       inizializzato, sola lettura), ma i dati arrivano dal DM via
       WebRTC invece che da questo dispositivo. */
    var jm = (window.location.hash || "").match(/join[=\/]([A-Za-z0-9-]+)/);
    if(jm) joinCode = jm[1].toUpperCase().replace(/[^A-Z0-9]/g, "");
    else if(/(^|[#\/&?])giocatori($|[&\/])/.test(h)) joinCode = "";
    if(joinCode !== null) player = true;
  }catch(e){ player = false; joinCode = null; }
  window.__BRACIERE_PLAYER_MODE__ = player;
  window.__BRACIERE_JOIN_CODE__ = joinCode;
  if(player) document.documentElement.classList.add("player-mode-boot");
  if(joinCode !== null) document.documentElement.classList.add("join-mode-boot");
  var panel = null;
  try{
    var pm = (h + " " + q).match(/panel[=\/](mappa|schede|mostri|dadi|iniziativa|sessione|incantesimi|diario|guida|invito|orologio)/);
    if(pm) panel = pm[1];
  }catch(e){ panel = null; }
  window.__BRACIERE_PANEL_MODE__ = player ? null : panel;
  if(panel && !player)
    document.documentElement.classList.add("panel-mode-boot","panel-" + panel);
  /* 2.0: tema/testo/densità ricordati, applicati subito */
  try{
    var tema = JSON.parse(window.localStorage.getItem("braciere-tema-v1") || "{}");
    if(["braciere","scuro","chiaro"].indexOf(tema.tema) >= 0)
      document.documentElement.setAttribute("data-theme", tema.tema);
    if(["piccolo","normale","grande"].indexOf(tema.testo) >= 0)
      document.documentElement.setAttribute("data-text", tema.testo);
    if(["compatta","comoda"].indexOf(tema.densita) >= 0)
      document.documentElement.setAttribute("data-density", tema.densita);
  }catch(e){}
})();
/* 3.0.0 K: sfondo personalizzato/OLED applicato subito, prima del paint.
   Solo superfici: testo/accento li adatta applyPrefs (modulo K). */
try{
  var prefsBg = JSON.parse(
    window.localStorage.getItem("braciere-impostazioni-v1") || "{}").bg;
  if(/^#[0-9a-f]{6}$/i.test(prefsBg || "")){
    var bgHex = prefsBg.toLowerCase();
    var rgbBg = [1,3,5].map(function(i){
      return parseInt(bgHex.substr(i,2),16); });
    var lumBg = rgbBg.reduce(function(acc,c,i){
      c = c/255;
      c = c <= 0.03928 ? c/12.92 : Math.pow((c+0.055)/1.055,2.4);
      return acc + c * [0.2126,0.7152,0.0722][i];
    },0);
    document.documentElement.setAttribute("data-v22-bg",
      bgHex === "#000000" ? "oled" : (lumBg < 0.18 ? "scuro" : "chiaro"));
    document.documentElement.style.setProperty("--v22-bg", bgHex);
  }
}catch(e){}
