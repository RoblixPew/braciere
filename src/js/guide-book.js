
(function(){
"use strict";
/* Mappatura capitoli estesa per la guida 5.0 (230 voci): stessi 6
 * capitoli e stesso aspetto; i capitoli nuovi dei contenuti 5.0
 * entrano come categorie/sottosezioni dei capitoli esistenti
 * (IV Mondo assorbe Governi/Divinita'/Allineamenti/Lingue, II Regole
 * Esplorazione/Preparazione, I Soldi Oggetti, V Al tavolo
 * Insediamenti, VI Tabelle Generatori). legacy = categorie 4.3, che
 * tengono le sottosezioni storiche per posizione; le categorie nuove
 * usano il proprio nome come sottosezione. */
var CHAPTERS=[
 {id:"soldi",roman:"I",title:"Soldi",cats:["Soldi e prezzi","Oggetti"],legacy:["Soldi e prezzi"],subs:[[2,"Monete e ricompense"],[7,"Prezzi e servizi"],[10,"Trasporti e vita quotidiana"],[99,"Tesori, contratti e paghe"]]},
 {id:"regole",roman:"II",title:"Regole",cats:["Regole rapide","Combattimento","Pericoli","Regole","Esplorazione","Preparazione"],legacy:["Regole rapide","Combattimento","Pericoli"],subs:[[6,"Prove, movimento e sensi"],[12,"Sopravvivenza, riposo e concentrazione"],[18,"Combattimento"],[26,"Incontri, esperienza e oggetti"],[28,"Furtività e inseguimenti"],[99,"Approfondimenti"]]},
 {id:"condizioni",roman:"III",title:"Condizioni",cats:["Condizioni"],legacy:["Condizioni"],subs:[[4,"Sensi, mente e corpo"],[8,"Controllo e movimento"],[12,"Condizioni gravi"],[99,"Estremi e sfinimento"]]},
 {id:"mondo",roman:"IV",title:"Mondo",cats:["Mondo","Mondo · Governi","Mondo · Divinità","Mondo · Allineamenti","Mondo · Lingue"],legacy:["Mondo"],subs:[[4,"Potere, nomi e titoli"],[8,"Luoghi e geografia"],[12,"Calendario, viaggio e misure"],[99,"Società, fede e storia"]]},
 {id:"tavolo",roman:"V",title:"Al tavolo",cats:["Al tavolo","Insediamenti"],legacy:["Al tavolo"],subs:[[3,"Iniziare bene"],[7,"Interpretare e gestire"],[99,"Condurre e chiudere"]]},
 {id:"tabelle",roman:"VI",title:"Tabelle",cats:["Tabelle rapide","Generatori"],legacy:["Tabelle rapide"],subs:[[2,"Luoghi e oggetti"],[7,"Incontri casuali"],[99,"Persone, scene e meteo"]]}
];
var KEY="braciere-guida-libro-v1";
var state={bookmarks:[],last:""};
try{var raw=JSON.parse(localStorage.getItem(KEY)||"{}");if(Array.isArray(raw.bookmarks))state.bookmarks=raw.bookmarks.filter(function(x){return typeof x==="string";}).slice(0,300);if(typeof raw.last==="string")state.last=raw.last;}catch(e){}
var currentId=state.last||"",sequence=[],chapterFilter="",indexOpen=false,lastQuery=null;
function save(){try{localStorage.setItem(KEY,JSON.stringify(state));}catch(e){}}
function esc(s){return String(s==null?"":s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");}
function data(){return Array.isArray(window.__braciereGuida)?window.__braciereGuida:[];}
function chapterOf(v){for(var i=0;i<CHAPTERS.length;i++)if(CHAPTERS[i].cats.indexOf(v.categoria)>=0)return CHAPTERS[i];return CHAPTERS[1];}
function bookEntries(){var out=[];CHAPTERS.forEach(function(ch){var n=0;var rows=data().map(function(v,i){return{v:v,i:i};}).filter(function(r){return ch.cats.indexOf(r.v.categoria)>=0;});rows.sort(function(a,b){return ch.cats.indexOf(a.v.categoria)-ch.cats.indexOf(b.v.categoria)||a.i-b.i;});rows.forEach(function(r){var v=r.v;n++;var sub;if(ch.legacy&&ch.legacy.indexOf(v.categoria)<0)sub=v.categoria;else{sub=ch.subs[ch.subs.length-1][1];for(var i=0;i<ch.subs.length;i++)if(n<=ch.subs[i][0]){sub=ch.subs[i][1];break;}}out.push({v:v,ch:ch,n:n,sub:sub,page:out.length+1});});});return out;}
function byId(entries,id){for(var i=0;i<entries.length;i++)if(entries[i].v.id===id)return entries[i];return null;}
function searchEntries(entries,q){
 var api=window.__braciere30FApi;
 if(api&&api.fuzzySearch){
  var items=entries.map(function(e){return{title:e.v.titolo,hint:e.ch.title+" · "+e.sub,keywords:(e.v.categoria+" "+(e.v.tag||[]).join(" ")+" "+(e.v.corpo||"")+" "+(e.v.tabella||[]).map(function(r){return r.voce+" "+r.valore;}).join(" ")),entry:e};});
  var found=api.fuzzySearch(items,q,300);
  if(found.length)return found.map(function(x){return x.item.entry;});
 }
 var nq=q.toLowerCase();return entries.filter(function(e){return (e.v.titolo+" "+e.v.categoria+" "+(e.v.tag||[]).join(" ")+" "+(e.v.corpo||"")).toLowerCase().indexOf(nq)>=0;});
}
function entryBtn(e){var marked=state.bookmarks.indexOf(e.v.id)>=0;return '<button type="button" class="guida-book-entry" data-book-page="'+esc(e.v.id)+'" aria-current="'+(e.v.id===currentId?"page":"false")+'"><span class="num">'+e.ch.roman+"."+e.n+'</span><span>'+esc(e.v.titolo)+'</span><span class="mark" aria-label="'+(marked?"Segnalibro":"")+'">'+(marked?"🔖":"")+"</span></button>";}
function indexHTML(entries,results,q){
 var h='<button type="button" class="btn small guida-book-index-toggle" data-book-index aria-expanded="'+indexOpen+'">☰ Indice dei capitoli</button><nav class="guida-book-index" aria-label="Indice della Guida del DM"><h4>Indice</h4>';
 if(q){h+='<p class="dice-hint">Risultati per «'+esc(q)+'»: '+results.length+'</p>'+results.map(entryBtn).join("");}
 else{
  var marks=state.bookmarks.map(function(id){return byId(entries,id);}).filter(Boolean);
  if(marks.length)h+='<div class="guida-book-chapter"><button type="button" data-book-bookmarks><span>🔖 Segnalibri</span><small>'+marks.length+"</small></button>"+marks.map(entryBtn).join("")+"</div>";
  CHAPTERS.forEach(function(ch){
   var list=entries.filter(function(e){return e.ch===ch;}),sub="";
   h+='<div class="guida-book-chapter"><button type="button" data-book-chapter="'+ch.id+'"><span>Capitolo '+ch.roman+" · "+esc(ch.title)+'</span><small>'+list.length+" pagine</small></button>";
   list.forEach(function(e){if(e.sub!==sub){sub=e.sub;h+='<div class="guida-book-sub">'+esc(sub)+"</div>";}h+=entryBtn(e);});
   h+="</div>";
  });
 }
 return h+"</nav>";
}
function pageHTML(e,seq){
 if(!e)return '<article class="guida-card guida-book-page guida-book-empty"><h4>Nessuna pagina trovata</h4><p>Prova «monete», «re», «condizione» o «riposo».</p></article>';
 var pos=seq.indexOf(e),marked=state.bookmarks.indexOf(e.v.id)>=0;
 var tab=(e.v.tabella&&e.v.tabella.length)?"<table>"+e.v.tabella.map(function(r){return "<tr><td>"+esc(r.voce)+"</td><td>"+esc(r.valore)+"</td></tr>";}).join("")+"</table>":"";
 return '<article class="guida-card guida-book-page" aria-live="polite"><div class="guida-book-kicker"><span>Capitolo '+e.ch.roman+" · "+esc(e.ch.title)+'</span><span>'+esc(e.sub)+'</span></div><h4>'+esc(e.v.titolo)+'</h4><p class="sub">§ '+e.ch.roman+"."+e.n+" · "+esc(e.v.categoria)+'</p><div class="guida-book-body">'+esc(e.v.corpo||"")+"</div>"+tab+
 '<div class="guida-book-actions"><button type="button" class="btn small" data-book-mark="'+esc(e.v.id)+'" aria-pressed="'+marked+'">'+(marked?"🔖 Togli segnalibro":"🔖 Segnalibro")+'</button><button type="button" class="btn small" data-guida-copy="'+esc(e.v.id)+'">Copia</button><button type="button" class="btn small" data-guida-diary="'+esc(e.v.id)+'">Aggiungi al diario</button></div>'+
 '<div class="guida-book-progress" aria-hidden="true"><i style="width:'+Math.round(((pos+1)/Math.max(1,seq.length))*100)+'%"></i></div>'+
 '<div class="guida-book-page-nav"><button type="button" class="btn small" data-book-prev '+(pos<=0?"disabled":"")+'>← Pagina precedente</button><span class="folio">Pagina '+(pos+1)+" di "+seq.length+' · libro p. '+e.page+'</span><button type="button" class="btn small next" data-book-next '+(pos>=seq.length-1?"disabled":"")+">Pagina successiva →</button></div></article>";
}
function render(){
 var list=document.querySelector("#guidaList");if(!list)return;
 var entries=bookEntries();if(!entries.length)return;
 var search=document.querySelector("#guidaSearch"),q=search?search.value.trim():"";
 var sel=document.querySelector("#guidaCat");
 if(sel&&CHAPTERS.some(function(c){return c.id===sel.value;}))chapterFilter=sel.value;
 else if(sel&&sel.value){var m=CHAPTERS.filter(function(c){return c.cats.indexOf(sel.value)>=0;})[0];chapterFilter=m?m.id:"";}
 else if(sel&&!sel.value&&lastQuery!==null&&q===lastQuery&&chapterFilter&&sel.dataset.bookTouched==="1"){chapterFilter="";sel.dataset.bookTouched="";}
 var results=q?searchEntries(entries,q):entries;
 var seq=q?results:(chapterFilter?entries.filter(function(e){return e.ch.id===chapterFilter;}):entries);
 if(q!==lastQuery){lastQuery=q;if(q&&results.length)currentId=results[0].v.id;}
 if(!byId(seq,currentId))currentId=seq.length?seq[0].v.id:"";
 sequence=seq;state.last=currentId;save();
 var count=document.querySelector("#guidaCount");if(count)count.textContent=(q?results.length+" risultati":entries.length+" pagine · 6 capitoli");
 var scroll=list.querySelector(".guida-book-index")?list.querySelector(".guida-book-index").scrollTop:0;
 list.classList.add("guida-libro");
 list.innerHTML='<div class="guida-book'+(indexOpen?" index-open":"")+'">'+indexHTML(entries,results,q)+pageHTML(byId(entries,currentId),seq)+"</div>";
 var nav=list.querySelector(".guida-book-index");if(nav)nav.scrollTop=scroll;
 var cur=list.querySelector('[aria-current="page"]');if(cur&&nav&&!q){var top=cur.offsetTop-nav.clientHeight/2;if(Math.abs(nav.scrollTop-top)>nav.clientHeight)nav.scrollTop=Math.max(0,top);}
}
function go(id,keepChapter){if(!keepChapter){chapterFilter="";var sel=document.querySelector("#guidaCat");if(sel)sel.value="";}currentId=id;indexOpen=false;render();var p=document.querySelector(".guida-book-page");if(p&&window.innerWidth<760)p.scrollIntoView({block:"start",behavior:"smooth"});}
function step(d){var ids=sequence.map(function(e){return e.v.id;}),i=ids.indexOf(currentId);if(i+d>=0&&i+d<ids.length)go(ids[i+d]);}
document.addEventListener("click",function(ev){
 var t=ev.target;if(!t.closest||!t.closest("#tab-guida"))return;
 var b;
 if(b=t.closest("[data-book-page]")){chapterFilter="";var s=document.querySelector("#guidaCat");if(s)s.value="";go(b.getAttribute("data-book-page"));}
 else if(b=t.closest("[data-book-chapter]")){chapterFilter=b.getAttribute("data-book-chapter");var first=bookEntries().filter(function(e){return e.ch.id===chapterFilter;})[0];if(first)go(first.v.id,true);}
 else if(t.closest("[data-book-bookmarks]")){if(state.bookmarks.length)go(state.bookmarks[0]);}
 else if(t.closest("[data-book-prev]"))step(-1);
 else if(t.closest("[data-book-next]"))step(1);
 else if(b=t.closest("[data-book-mark]")){var id=b.getAttribute("data-book-mark"),i=state.bookmarks.indexOf(id);if(i>=0)state.bookmarks.splice(i,1);else state.bookmarks.unshift(id);save();render();}
 else if(t.closest("[data-book-index]")){indexOpen=!indexOpen;render();}
});
document.addEventListener("change",function(ev){if(ev.target&&ev.target.id==="guidaCat")ev.target.dataset.bookTouched="1";},true);
document.addEventListener("keydown",function(ev){
 var tab=document.querySelector("#tab-guida");if(!tab||tab.hidden)return;
 if(/INPUT|SELECT|TEXTAREA/.test(document.activeElement&&document.activeElement.tagName||""))return;
 if(ev.key==="ArrowLeft"){ev.preventDefault();step(-1);}else if(ev.key==="ArrowRight"){ev.preventDefault();step(1);}
});
window.addEventListener("storage",function(ev){if(ev.key===KEY){try{var r=JSON.parse(ev.newValue||"{}");state.bookmarks=Array.isArray(r.bookmarks)?r.bookmarks:[];if(r.last)currentId=r.last;render();}catch(e){}}});
function init(){
 var title=document.querySelector("#tab-guida .section-title");if(title)title.innerHTML='Guida del DM <span class="hint">il manuale a capitoli: indice, pagine e segnalibri</span>';
 var search=document.querySelector("#guidaSearch");if(search)search.placeholder="Cerca nel manuale: monete, re, riposo, trappole…";
 var sel=document.querySelector("#guidaCat");
 if(sel){sel.setAttribute("aria-label","Capitolo della guida");sel.innerHTML='<option value="">Tutto il libro</option>'+CHAPTERS.map(function(c){return '<option value="'+c.id+'">Capitolo '+c.roman+" · "+c.title+"</option>";}).join("");}
 render();
}
window.__braciereGuidaLibroRender=render;
window.__braciereGuidaLibro={chapters:CHAPTERS,render:render,go:go};
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init);else init();
})();
