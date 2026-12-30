
/* Braciere 3.2 UI: micro-correzioni di presentazione.
   1) testo leggibile sul colore d'accento personalizzato;
   2) voce attiva della navigazione sempre in vista (mobile);
   3) splitter corretto con pannello a sinistra + larghezza
      Impostazioni collegata alla stessa variabile;
   4) select lunghe: titolo col valore intero. */
(function(){
"use strict";
if(window.__braciere32Ui) return; window.__braciere32Ui=true;
var root=document.documentElement;

/* 1) --ember-ink scelto per contrasto sull'accento corrente */
function lum(hex){
  var m=/^#([0-9a-f]{6})$/i.exec(hex||""); if(!m) return null;
  var n=parseInt(m[1],16),c=[n>>16&255,n>>8&255,n&255].map(function(v){
    v=v/255; return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4);});
  return 0.2126*c[0]+0.7152*c[1]+0.0722*c[2];
}
function contrast(a,b){
  var la=lum(a),lb=lum(b); if(la==null||lb==null) return 0;
  return (Math.max(la,lb)+0.05)/(Math.min(la,lb)+0.05);
}
function fixAccentInk(){
  try{
    var ember=getComputedStyle(root).getPropertyValue("--ember").trim();
    if(!/^#[0-9a-f]{6}$/i.test(ember)) return;
    var light="#fff7ea",dark="#1c1108";
    var best=contrast(ember,light)>=contrast(ember,dark)?light:dark;
    if(root.style.getPropertyValue("--ember-ink").trim()!==best)
      root.style.setProperty("--ember-ink",best);
  }catch(e){}
}
fixAccentInk();
try{
  new MutationObserver(fixAccentInk).observe(root,{
    attributes:true,attributeFilter:["style","data-theme","data-b30-skin","data-v22-bg"]});
}catch(e){}

/* 2) navigazione: porta in vista la voce attiva */
function revealActive(scope){
  var box=document.querySelector(scope);
  if(!box||box.scrollWidth<=box.clientWidth+4) return;
  var b=box.querySelector("[aria-pressed='true'],[aria-selected='true']");
  if(b&&b.scrollIntoView)
    b.scrollIntoView({block:"nearest",inline:"center",behavior:"auto"});
}
document.addEventListener("click",function(e){
  var t=e.target;
  if(t&&t.closest&&(t.closest(".view-nav")||t.closest(".side-tabs")))
    setTimeout(function(){revealActive(".view-nav");revealActive(".side-tabs");},0);
});
setTimeout(function(){revealActive(".view-nav");},0);

/* 3) splitter: con pannello a sinistra la direzione si inverte.
   Intercettiamo in capture solo in quel caso; a destra resta
   il comportamento esistente. La larghezza da Impostazioni
   (#setSideW) scrive --side-panel-w: la colleghiamo a --side-w. */
function sideW(){
  var v=parseFloat(getComputedStyle(root).getPropertyValue("--side-w"));
  return isFinite(v)?v:400;
}
function applySideW(w,save){
  w=Math.max(300,Math.min(640,Math.round(w)));
  root.style.setProperty("--side-w",w+"px");
  root.style.setProperty("--side-panel-w",w+"px");
  var sp=document.querySelector("#sideSplitter");
  if(sp) sp.setAttribute("aria-valuenow",String(w));
  if(save){
    clearTimeout(applySideW._t);
    applySideW._t=setTimeout(function(){try{
      var ui=JSON.parse(localStorage.getItem("braciere-ui-v1")||"{}");
      ui.sideW=w;
      var raw=JSON.stringify(ui);
      localStorage.setItem("braciere-ui-v1",raw);
      window.dispatchEvent(new StorageEvent("storage",
        {key:"braciere-ui-v1",newValue:raw}));
    }catch(e){}},250);
  }
  if(typeof window.scheduleDrawMap==="function") window.scheduleDrawMap();
}
function isLeft(){return root.getAttribute("data-side")==="sinistra";}
document.addEventListener("pointerdown",function(e){
  var sp=e.target&&e.target.closest?e.target.closest("#sideSplitter"):null;
  if(!sp||!isLeft()) return;
  e.preventDefault(); e.stopPropagation();
  sp.classList.add("dragging");
  try{sp.setPointerCapture(e.pointerId);}catch(err){}
  var startX=e.clientX,startW=sideW();
  function move(ev){applySideW(startW+(ev.clientX-startX),false);}
  function up(){
    sp.classList.remove("dragging");
    sp.removeEventListener("pointermove",move);
    sp.removeEventListener("pointerup",up);
    sp.removeEventListener("pointercancel",up);
    applySideW(sideW(),true);
  }
  sp.addEventListener("pointermove",move);
  sp.addEventListener("pointerup",up);
  sp.addEventListener("pointercancel",up);
},true);
document.addEventListener("keydown",function(e){
  var sp=e.target&&e.target.closest?e.target.closest("#sideSplitter"):null;
  if(!sp||!isLeft()) return;
  var step=e.shiftKey?50:16,next=null;
  if(e.key==="ArrowLeft") next=sideW()-step;
  else if(e.key==="ArrowRight") next=sideW()+step;
  else if(e.key==="PageUp") next=sideW()+50;
  else if(e.key==="PageDown") next=sideW()-50;
  else if(e.key==="Home") next=300;
  else if(e.key==="End") next=640;
  if(next==null) return;
  e.preventDefault(); e.stopPropagation();
  applySideW(next,true);
},true);
document.addEventListener("input",function(e){
  if(e.target&&e.target.id==="setSideW")
    applySideW(parseFloat(e.target.value)||400,true);
});

/* 4) select: titolo con l'opzione intera quando è troncata */
document.addEventListener("change",function(e){
  var s=e.target;
  if(s&&s.tagName==="SELECT"&&s.selectedOptions&&s.selectedOptions[0])
    s.title=s.selectedOptions[0].textContent.trim();
});
})();
