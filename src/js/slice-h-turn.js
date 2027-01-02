
/* Braciere — collegamento diretto zero-config (ex slice H relay).
   Nessuna impostazione relay per l'utente: niente account
   Cloudflare, endpoint o chiavi da incollare. Il collegamento è
   WebRTC diretto, PeerJS pubblico solo segnalazione, STUN solo
   scoperta indirizzi. Questo layer mostra solo l'informazione
   onesta nei punti dove prima c'era il box relay (card Sessione,
   Impostazioni, schermata join) e pulisce la configurazione
   legacy. Se il diretto non passa (NAT simmetrico/CGNAT):
   alternative stessa Wi-Fi/hotspot/riprova, diagnostica copiabile. */
(function(){
"use strict";
if(typeof window==="undefined") return;
if(window.__braciere30H) return;
window.__braciere30H = true;

function hEl(tag,cls,text){
  var e=document.createElement(tag);
  if(cls) e.className=cls;
  if(text!=null) e.textContent=text;
  return e;
}
function hBuildPanel(context){
  var card=hEl("div","h30-card");
  card.setAttribute("data-h30-panel",context);
  card.appendChild(hEl("h4",null,
    "Collegamento diretto (nessuna impostazione)"));
  card.appendChild(hEl("p","h30-small",
    "I giocatori si collegano diretti a questo dispositivo " +
    "(WebRTC): nessun account, nessun relay da configurare, " +
    "nessuna chiave da incollare. Un servizio pubblico aiuta solo " +
    "a far incontrare i dispositivi; i dati viaggiano diretti. " +
    "Da rete dati, se il NAT blocca la diretta, le alternative " +
    "sono: stessa rete Wi-Fi del DM, hotspot del telefono a cui " +
    "si collega anche il DM, oppure riprova. Se qualcuno non " +
    "entra, apri «Diagnostica collegamento» e copia il log: dice " +
    "percorso, tempi e causa, senza codici né indirizzi."));
  return card;
}
function hMount(){
  try{
    if(typeof BraciereSessionCore!=="undefined" &&
       BraciereSessionCore.pulisciConfigRelayLegacy)
      BraciereSessionCore.pulisciConfigRelayLegacy(window.localStorage);
  }catch(e){}
  try{
    var sessionCard=document.querySelector("#sessionCard");
    if(sessionCard&&!sessionCard.querySelector("[data-h30-panel]")){
      var diag=sessionCard.querySelector("#sessionDiag");
      var panel=hBuildPanel("dm");
      if(diag) sessionCard.insertBefore(panel,diag);
      else sessionCard.appendChild(panel);
    }
  }catch(e){}
  try{
    var btn=document.querySelector("#setOpenSession");
    var card=btn?btn.closest(".section-card"):null;
    if(card&&!card.querySelector("[data-h30-panel]"))
      card.appendChild(hBuildPanel("settings"));
  }catch(e){}
  try{
    var joinDiag=document.querySelector("#joinDiag");
    if(joinDiag&&joinDiag.parentNode&&
       !joinDiag.parentNode.querySelector("[data-h30-panel]"))
      joinDiag.parentNode.insertBefore(hBuildPanel("join"),joinDiag);
  }catch(e){}
}
if(document.readyState==="loading")
  document.addEventListener("DOMContentLoaded",hMount);
else hMount();

/* API storica neutralizzata: nessun endpoint, nessun test relay. */
window.Braciere30H={
  version:"diretto-zero-config",
  endpoints:function(){ return []; },
  saveEndpoints:function(){ return []; },
  fetchTurnServers:function(){ return Promise.resolve([]); },
  testRelay:function(){
    return Promise.resolve({
      verdict:{ ok:true, level:"ok",
        title:"Collegamento diretto: nessun relay da provare",
        detail:"STUN solo scoperta indirizzi; se la diretta non " +
          "passa: stessa Wi-Fi, hotspot del telefono, riprova." },
      rows:[], dedicatedOk:false
    });
  },
  refresh:function(){}
};
})();
