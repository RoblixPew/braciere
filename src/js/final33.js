
(function(){"use strict";if(window.__braciere33)return;window.__braciere33=true;
function dock(){var h=document.documentElement.classList;
if(h.contains("b32-join")||h.contains("join-mode-boot")||h.contains("player-mode-boot")||h.contains("panel-mode-boot"))return true;
var tools=document.querySelector(".b30-tools"),fab=document.querySelector(".b30-fab"),chat=document.querySelector(".b30-panel"),vp=document.querySelector("#mapViewport");
if(!tools||!vp)return false;var d=document.querySelector(".b33-map-dock");
if(!d){d=document.createElement("div");d.className="b33-map-dock";d.setAttribute("aria-label","Contrassegni e chat della mappa");var l=document.createElement("span");l.className="b33-lbl";l.textContent="Segni sul tavolo";d.appendChild(l);vp.insertAdjacentElement("afterend",d);}
if(tools.parentElement!==d)d.appendChild(tools);if(fab&&fab.parentElement!==d)d.appendChild(fab);if(chat&&chat.parentElement!==d)d.appendChild(chat);
function sync(){d.hidden=!!(tools.hidden&&(!fab||fab.hidden));}sync();
[tools,fab].forEach(function(n){if(n&&!n.dataset.b33Obs){n.dataset.b33Obs="1";new MutationObserver(sync).observe(n,{attributes:true,attributeFilter:["hidden"]});}});
if(fab&&chat&&!fab.dataset.b33Scroll){fab.dataset.b33Scroll="1";fab.addEventListener("click",function(){if(!chat.hidden)setTimeout(function(){chat.scrollIntoView({block:"nearest"});},0);});}
return true;}
var n=0,t=setInterval(function(){if(dock()||++n>40)clearInterval(t);},250);
document.addEventListener("DOMContentLoaded",dock);
new MutationObserver(function(){dock();}).observe(document.body,{childList:true});
})();
