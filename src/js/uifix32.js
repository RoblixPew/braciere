
(function(){
"use strict";
function $(q,r){return (r||document).querySelector(q);}
function $$(q,r){return Array.prototype.slice.call((r||document).querySelectorAll(q));}
/* 4) Titolo pannello coerente con la sezione aperta (Campagne inclusa) */
var TITLES={mappa:"Mappa",schede:"Schede",mostri:"Mostri e incontri",
  dadi:"Dadi",iniziativa:"Sessione e iniziativa",sessione:"Sessione e iniziativa",
  incantesimi:"Magie",archivio:"Archivio",diario:"Diario",
  impostazioni:"Impostazioni",guida:"Guida DM",campagne:"Campagne e backup"};
function syncTitle(){
  var head=$("#panelHeadTitle"); if(!head) return;
  var campagne=$("#f30CampagnePanel")||$("[aria-label='Campagne e backup']");
  var open=campagne&&!campagne.hidden&&campagne.offsetParent!==null;
  var view=document.body.getAttribute("data-view")||"mappa";
  var label=open?TITLES.campagne:(TITLES[view]||"Braciere");
  var want="Braciere — "+label;
  if(head.textContent!==want) head.textContent=want;
}
/* 3) Fiamma salvataggio: stato/tooltip gestiti dal core, qui niente
   testo da riscrivere (niente flash o cambi di larghezza). */
function syncPill(){}
/* 7) Select: title = valore intero, leggibile anche se troncata */
function syncSelects(){
  $$("select").forEach(function(sel){
    var o=sel.options&&sel.options[sel.selectedIndex];
    if(o&&sel.title!==o.textContent) sel.title=o.textContent;
  });
}
/* 8) Nota nella card Archivio al posto dei duplicati nascosti */
function sessionNote(){
  var btn=$("#sessionStartBtn"); if(!btn||$("#b32SessionNote")) return;
  var note=document.createElement("p");
  note.id="b32SessionNote"; note.className="dice-hint";
  note.textContent="Avvio, codice invito, chiusura e richieste ingresso sono "+
    "nella sezione Sessione → Partita. Qui resta la diagnostica del collegamento diretto.";
  btn.parentNode.insertBefore(note,btn);
}
function tick(){syncTitle();syncPill();syncSelects();sessionNote();}
document.addEventListener("change",function(e){
  if(e.target&&e.target.tagName==="SELECT") syncSelects();
},true);
setInterval(tick,900);
if(document.readyState==="loading")
  document.addEventListener("DOMContentLoaded",tick); else tick();
})();
