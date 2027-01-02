
/* ===== 3.0.0 F finestra aggiornamento ===== */
/* =====================================================================
   Braciere 3.0.0 — Modulo F: finestra dedicata aggiornamento
   all'apertura. Prefisso: v22 (funzioni v22Update*, id/classi v22-*).

   Comportamento (decisione pura: v22UpdateDecide, testata in Node):
   - Aggiornato / offline / controllo fallito / web / finestra
     staccata / vista giocatori collegati: NIENTE finestra.
   - Versione già rimandata con «Più tardi» (dismissedVersion):
     niente finestra (resta il controllo manuale in Archivio).
   - Sessione giocatori attiva o in avvio, anteprima vista
     giocatori aperta, o un'altra modale aperta: niente finestra e
     NIENTE auto-install (mai riavviare in faccia al gruppo): solo
     il banner discreto esistente in Archivio → Aggiornamenti.
   - Auto-update ATTIVO (default) con installer: finestra con
     versione, novità e conto alla rovescia annullabile di 5 s.
     «Aggiorna ora» parte subito, «Più tardi» annulla e rimanda
     questa versione, Esc/✕/sfondo chiudono solo per questa
     apertura (si ripropone alla prossima).
   - Auto-update SPENTO: stessa finestra, solo annuncio, nessun
     conto alla rovescia: decide il DM con «Aggiorna ora».
   - Senza installer per questa piattaforma (asset null): finestra
     di annuncio con «Apri pagina release», nessun conto alla
     rovescia (non c'è nulla da installare da qui).
   - Controllo manuale: niente finestra, il banner esistente basta
     (l'utente è già in Archivio → Aggiornamenti).

   Progresso: agganciato a setUpdateProgress esistente tramite
   v22UpdateProgress(pct, text) (ancora in integrazione.md); fasi
   installazione/riavvio ed errore via v22UpdateRestarting /
   v22UpdateFailed. Se la finestra non è aperta, sono no-op: il
   banner continua a mostrare il progresso come prima.

   Azioni: hooks window.__braciereUpdateHooks {installNow, later,
   openRelease} registrati dall'IIFE aggiornamenti (ancora in
   integrazione.md). Fallback senza hooks: clic sui pulsanti
   esistenti del banner (#updateInstallBtn ecc.).

   Struttura: PARTE PURA (decisione, macchina a stati, testi) senza
   DOM, testabile in Node; PARTE UI (dialog accessibile: role=dialog,
   aria-modal, focus trap, Esc, ritorno del focus).
   ===================================================================== */
(function(global){
"use strict";

/* ==================== PARTE PURA ==================== */

var V22_UPDATE_COUNTDOWN_SEC = 5;
var V22_UPDATE_NOTES_CAP = 4000;

/* Decisione: mostra o no la finestra, e come.
   ctx: {
     available, version,          // da UpdateInfo normalizzato
     checkFailed / offline,       // esito controllo all'avvio ok:false
     manual,                      // controllo manuale (Archivio)
     isTauri,                     // false = browser
     playerMode,                  // vista giocatori collegati (#giocatori)
     panelMode,                   // finestra staccata
     sessionActive,               // dmSession.active/starting o remota
     playerPreviewOpen,           // anteprima vista giocatori (DM)
     otherModalOpen,              // #modalBack visibile
     dismissedVersion,            // versione rimandata con Più tardi
     autoOn,                      // autoUpdateOn()
     hasAsset,                    // installer per questa piattaforma
     hasReleaseUrl,
     installing                   // download già in corso
   }
   Ritorna {action:"none"|"banner"|"dialog", reason, countdownSec,
            autoStart, primary:"install"|"release"|"none"}.
   "banner" = solo banner discreto esistente, niente auto-install. */
function v22UpdateDecide(ctx){
  ctx = (ctx && typeof ctx === "object") ? ctx : {};
  function none(reason){
    return { action:"none", reason:reason, countdownSec:0,
             autoStart:false, primary:"none" };
  }
  function banner(reason){
    return { action:"banner", reason:reason, countdownSec:0,
             autoStart:false,
             primary: ctx.hasAsset ? "install"
                    : (ctx.hasReleaseUrl ? "release" : "none") };
  }
  if(ctx.playerMode) return none("player");
  if(ctx.panelMode) return none("panel");
  if(!ctx.isTauri) return none("web");
  if(ctx.checkFailed || ctx.offline) return none("offline");
  if(!ctx.available || !String(ctx.version || "").trim())
    return none("aggiornato");
  if(ctx.manual) return banner("manual");
  if(ctx.dismissedVersion &&
     String(ctx.dismissedVersion) === String(ctx.version))
    return none("dismissed");
  /* Mai disturbare una partita in corso: niente finestra e niente
     riavvio automatico finché il gruppo è collegato o il DM sta
     guardando la vista giocatori / un'altra modale. */
  if(ctx.sessionActive) return banner("sessione");
  if(ctx.playerPreviewOpen) return banner("anteprima-giocatori");
  if(ctx.otherModalOpen) return banner("modale-aperta");
  var primary = ctx.hasAsset ? "install"
              : (ctx.hasReleaseUrl ? "release" : "none");
  if(ctx.installing)
    return { action:"dialog", reason:"installing", countdownSec:0,
             autoStart:false, primary:primary };
  if(ctx.autoOn && ctx.hasAsset)
    return { action:"dialog", reason:"auto", countdownSec:V22_UPDATE_COUNTDOWN_SEC,
             autoStart:true, primary:"install" };
  if(ctx.autoOn && !ctx.hasAsset)
    return { action:"dialog", reason:"auto-no-asset", countdownSec:0,
             autoStart:false, primary:primary };
  return { action:"dialog", reason:"annuncio", countdownSec:0,
           autoStart:false, primary:primary };
}

/* Macchina a stati della finestra.
   Fasi: announce | countdown | installing | restarting | failed | closed
   Eventi: {type:"tick"} {type:"now"} {type:"later"} {type:"esc"}
           {type:"progress",pct,text} {type:"restarting",text}
           {type:"failed",text} {type:"retry"}
   Ritorna {state, effects:[...]}; effetti: "start-install",
   "dismiss" (Più tardi: rimanda questa versione), "close",
   "open-release". La UI esegue gli effetti, la logica resta pura.
   Esc/✕/sfondo = chiudi per questa apertura SENZA rimandare la
   versione; «Più tardi» = rimanda (dismissedVersion esistente).
   Durante installing/restarting Esc e Più tardi non fanno nulla:
   il download non è annullabile dal guscio, meglio dirlo chiaro. */
function v22UpdateInitialState(decision){
  decision = decision || {};
  return {
    phase: decision.reason === "installing" ? "installing"
         : (decision.countdownSec > 0 ? "countdown" : "announce"),
    countdownLeft: decision.countdownSec > 0 ? decision.countdownSec : 0,
    primary: decision.primary || "none",
    pct: null, text: "", error: ""
  };
}
function v22UpdateReduce(state, event){
  var s = {
    phase: state.phase, countdownLeft: state.countdownLeft,
    primary: state.primary, pct: state.pct,
    text: state.text, error: state.error
  };
  var effects = [];
  var type = event && event.type;
  if(s.phase === "closed") return { state:s, effects:effects };
  if(type === "progress" && (s.phase === "installing" ||
                             s.phase === "countdown" ||
                             s.phase === "announce")){
    /* Il progresso reale aggancia la finestra anche se l'installazione
       è partita da altrove (banner): si passa a installing. */
    s.phase = "installing"; s.countdownLeft = 0;
    s.pct = (event.pct == null || !isFinite(+event.pct)) ? null
          : Math.max(0, Math.min(100, Math.round(+event.pct)));
    if(event.text) s.text = String(event.text);
  }else if(type === "tick" && s.phase === "countdown"){
    s.countdownLeft = Math.max(0, s.countdownLeft - 1);
    if(s.countdownLeft === 0){
      s.phase = "installing"; effects.push("start-install");
    }
  }else if(type === "now" &&
           (s.phase === "countdown" || s.phase === "announce" ||
            s.phase === "failed")){
    if(s.primary === "release"){
      s.phase = "closed"; effects.push("open-release", "close");
    }else if(s.primary === "install"){
      s.phase = "installing"; s.countdownLeft = 0; s.error = "";
      effects.push("start-install");
    }
  }else if(type === "later" &&
           (s.phase === "countdown" || s.phase === "announce" ||
            s.phase === "failed")){
    s.phase = "closed"; s.countdownLeft = 0;
    effects.push("dismiss", "close");
  }else if(type === "esc" &&
           (s.phase === "countdown" || s.phase === "announce" ||
            s.phase === "failed")){
    s.phase = "closed"; s.countdownLeft = 0;
    effects.push("close"); /* niente dismiss: riproposta al prossimo avvio */
  }else if(type === "restarting" &&
           (s.phase === "installing" || s.phase === "countdown")){
    s.phase = "restarting"; s.pct = 100; s.countdownLeft = 0;
    if(event.text) s.text = String(event.text);
  }else if(type === "failed" &&
           (s.phase === "installing" || s.phase === "countdown")){
    s.phase = "failed"; s.countdownLeft = 0; s.pct = null;
    s.error = String(event.text || "Aggiornamento non riuscito.");
  }
  /* tick/now/later/esc fuori fase: ignorati di proposito. */
  return { state:s, effects:effects };
}

function v22UpdateFmtSize(bytes){
  var n = +bytes;
  if(!isFinite(n) || n <= 0) return "";
  if(n < 1024 * 1024) return Math.round(n / 1024) + " KB";
  return (n / (1024 * 1024)).toFixed(1).replace(".", ",") + " MB";
}

/* Novità: testo piano (mai HTML), con tetto di lunghezza. */
function v22UpdateNotesText(info){
  info = (info && typeof info === "object") ? info : {};
  var notes = String(info.notes || "").trim();
  if(notes.length > V22_UPDATE_NOTES_CAP)
    notes = notes.slice(0, V22_UPDATE_NOTES_CAP).trim() + "…";
  var extra = "";
  if(info.asset && v22UpdateFmtSize(info.asset.size))
    extra = "Installer per il tuo sistema: " +
      String(info.asset.name || "") +
      " (" + v22UpdateFmtSize(info.asset.size) + ").";
  else if(!info.asset)
    extra = "Il download diretto non è disponibile da qui: apri la " +
      "pagina della release e scarica l'installer per il tuo sistema.";
  return notes && extra ? notes + "\n\n" + extra : (notes || extra);
}

function v22UpdateVersionLine(info){
  info = (info && typeof info === "object") ? info : {};
  var cur = String(info.currentVersion || "").trim();
  var ver = String(info.version || "").trim();
  if(cur && ver && cur !== ver)
    return "Hai la " + cur + " · nuova versione " + ver;
  return ver ? "Nuova versione " + ver : "";
}

function v22UpdateDateLabel(publishedAt){
  if(!publishedAt) return "";
  var d = new Date(publishedAt);
  if(isNaN(d.getTime())) return "";
  try{
    return "Pubblicata il " + d.toLocaleDateString("it-IT",
      { day:"numeric", month:"long", year:"numeric" });
  }catch(e){ return ""; }
}

/* ==================== PARTE UI ==================== */

var v22UpdateUi = {
  root:null, state:null, info:null, decision:null, hooks:null,
  timer:null, returnFocus:null, shownVersion:""
};

function v22UpdateEl(tag, cls, text){
  var el = document.createElement(tag);
  if(cls) el.className = cls;
  if(text != null) el.textContent = text;
  return el;
}

function v22UpdateBuild(){
  if(v22UpdateUi.root) return v22UpdateUi.root;
  var back = v22UpdateEl("div", "v22-update-back");
  back.id = "v22UpdateBack";
  back.hidden = true;
  var box = v22UpdateEl("div", "v22-update-box");
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-modal", "true");
  box.setAttribute("aria-labelledby", "v22UpdateTitle");
  box.setAttribute("aria-describedby", "v22UpdateSub");

  var head = v22UpdateEl("div", "v22-update-head");
  var titles = v22UpdateEl("div", "v22-update-titles");
  var title = v22UpdateEl("h3", "v22-update-title");
  title.id = "v22UpdateTitle";
  var sub = v22UpdateEl("p", "v22-update-sub");
  sub.id = "v22UpdateSub";
  titles.appendChild(title); titles.appendChild(sub);
  var closeBtn = v22UpdateEl("button", "v22-update-close", "✕");
  closeBtn.type = "button";
  closeBtn.id = "v22UpdateCloseBtn";
  closeBtn.setAttribute("aria-label",
    "Chiudi per ora (l'aggiornamento ti verrà riproposto)");
  head.appendChild(titles); head.appendChild(closeBtn);

  var notes = v22UpdateEl("div", "v22-update-notes");
  notes.id = "v22UpdateNotes";
  notes.tabIndex = 0;
  notes.setAttribute("aria-label", "Novità della nuova versione");

  var status = v22UpdateEl("p", "v22-update-status");
  status.id = "v22UpdateStatus";
  status.setAttribute("role", "status");

  var progress = v22UpdateEl("div", "v22-update-progress");
  progress.id = "v22UpdateProgress";
  progress.hidden = true;
  progress.setAttribute("role", "progressbar");
  progress.setAttribute("aria-label", "Progresso aggiornamento");
  progress.setAttribute("aria-valuemin", "0");
  progress.setAttribute("aria-valuemax", "100");
  progress.setAttribute("aria-valuenow", "0");
  var bar = v22UpdateEl("div", "v22-update-progress-bar");
  bar.id = "v22UpdateProgressBar";
  progress.appendChild(bar);

  var hint = v22UpdateEl("p", "v22-update-hint");
  hint.id = "v22UpdateHint";

  var row = v22UpdateEl("div", "v22-update-row");
  var laterBtn = v22UpdateEl("button", "btn", "Più tardi");
  laterBtn.type = "button"; laterBtn.id = "v22UpdateLaterBtn";
  var nowBtn = v22UpdateEl("button", "btn primary", "Aggiorna ora");
  nowBtn.type = "button"; nowBtn.id = "v22UpdateNowBtn";
  row.appendChild(laterBtn); row.appendChild(nowBtn);

  box.appendChild(head); box.appendChild(notes);
  box.appendChild(status); box.appendChild(progress);
  box.appendChild(hint); box.appendChild(row);
  back.appendChild(box);
  document.body.appendChild(back);
  v22UpdateUi.root = back;

  nowBtn.addEventListener("click", function(){
    v22UpdateDispatch({ type:"now" });
  });
  laterBtn.addEventListener("click", function(){
    v22UpdateDispatch({ type:"later" });
  });
  closeBtn.addEventListener("click", function(){
    v22UpdateDispatch({ type:"esc" });
  });
  back.addEventListener("mousedown", function(e){
    if(e.target === back) v22UpdateDispatch({ type:"esc" });
  });
  back.addEventListener("keydown", function(e){
    if(back.hidden) return;
    if(e.key === "Escape"){
      e.preventDefault(); e.stopPropagation();
      v22UpdateDispatch({ type:"esc" });
    }else if(e.key === "Tab"){
      /* Focus trap: solo controlli visibili e abilitati (+ note). */
      var focusables = Array.prototype.slice.call(
        box.querySelectorAll("button:not([disabled]), [tabindex='0']"))
        .filter(function(el){ return !el.hidden && el.offsetParent !== null; });
      if(!focusables.length) return;
      var first = focusables[0], last = focusables[focusables.length - 1];
      if(e.shiftKey && document.activeElement === first){
        e.preventDefault(); last.focus();
      }else if(!e.shiftKey && document.activeElement === last){
        e.preventDefault(); first.focus();
      }else if(focusables.indexOf(document.activeElement) < 0){
        e.preventDefault(); first.focus();
      }
    }
  }, true);
  return back;
}

function v22UpdateHooks(){
  if(v22UpdateUi.hooks) return v22UpdateUi.hooks;
  var h = global.__braciereUpdateHooks;
  if(h && typeof h === "object") return h;
  /* Fallback: pulsanti esistenti del banner. Nota: #updateInstallBtn
     passa da installUpdate() e quindi dal suo confirmDialog: è il
     percorso sicuro se gli hooks non sono stati registrati. */
  function click(id){
    var b = document.querySelector(id);
    if(b) b.click();
  }
  return {
    installNow: function(){ click("#updateInstallBtn"); },
    later: function(){ click("#updateLaterBtn"); },
    openRelease: function(){ click("#updateReleaseBtn"); }
  };
}

function v22UpdateRender(){
  var ui = v22UpdateUi, s = ui.state, info = ui.info || {};
  if(!ui.root || !s) return;
  var q = function(id){ return ui.root.querySelector(id); };
  q("#v22UpdateTitle").textContent =
    "È disponibile Braciere " + String(info.version || "");
  var subParts = [v22UpdateVersionLine(info),
                  v22UpdateDateLabel(info.publishedAt)]
    .filter(function(x){ return !!x; });
  q("#v22UpdateSub").textContent = subParts.join(" · ");
  var notesText = v22UpdateNotesText(info);
  var notes = q("#v22UpdateNotes");
  notes.textContent = notesText;
  notes.hidden = !notesText;

  var status = q("#v22UpdateStatus");
  var hint = q("#v22UpdateHint");
  var progress = q("#v22UpdateProgress");
  var bar = q("#v22UpdateProgressBar");
  var nowBtn = q("#v22UpdateNowBtn");
  var laterBtn = q("#v22UpdateLaterBtn");
  var closeBtn = q("#v22UpdateCloseBtn");
  var busy = s.phase === "installing" || s.phase === "restarting";

  if(s.phase === "countdown"){
    status.textContent = "Aggiornamenti automatici attivi: salvo la " +
      "campagna, scarico, installo e riapro Braciere da solo tra " +
      s.countdownLeft + " s.";
    hint.textContent = "«Aggiorna ora» parte subito. «Più tardi» annulla " +
      "e non te lo ripropongo per questa versione (lo ritrovi in " +
      "Archivio → Aggiornamenti). Esc chiude solo per questa apertura.";
  }else if(s.phase === "announce"){
    status.textContent = s.primary === "install"
      ? "Aggiornamenti automatici spenti: decidi tu quando aggiornare. " +
        "La campagna viene salvata prima del riavvio."
      : "Puoi scaricare la nuova versione dalla pagina della release.";
    hint.textContent = "«Più tardi» non te lo ripropongo per questa " +
      "versione (lo ritrovi in Archivio → Aggiornamenti). " +
      "Esc chiude solo per questa apertura.";
  }else if(s.phase === "installing"){
    status.textContent = s.text ||
      ("Scarico Braciere " + String(info.version || "") +
       "… Non chiudere Braciere.");
    hint.textContent = "La campagna è salvata. A download finito " +
      "Braciere si chiude, si installa e si riapre da solo.";
  }else if(s.phase === "restarting"){
    status.textContent = s.text ||
      "Installo e riavvio Braciere…";
    hint.textContent = "Fa tutto da solo su Mac, Windows e Linux: " +
      "niente da trascinare né chiudere a mano. Solo eventuali " +
      "conferme del sistema (Windows SmartScreen/UAC, password su " +
      "Linux .deb/.rpm) perché la build non è firmata.";
  }else if(s.phase === "failed"){
    status.textContent = s.error;
    hint.textContent = "La versione attuale resta attiva e la campagna " +
      "è al sicuro. Puoi riprovare ora o più tardi da " +
      "Archivio → Aggiornamenti.";
  }
  status.classList.toggle("err", s.phase === "failed");

  progress.hidden = !busy;
  if(busy){
    var pct = s.pct == null ? 0 : s.pct;
    progress.setAttribute("aria-valuenow", String(pct));
    bar.style.width = pct + "%";
  }
  nowBtn.hidden = busy || s.primary === "none";
  nowBtn.textContent = s.phase === "failed" ? "Riprova"
    : (s.primary === "release" ? "Apri pagina release" : "Aggiorna ora");
  laterBtn.hidden = busy;
  closeBtn.hidden = busy;
}

function v22UpdateStopTimer(){
  if(v22UpdateUi.timer){
    clearInterval(v22UpdateUi.timer);
    v22UpdateUi.timer = null;
  }
}

function v22UpdateCloseUi(){
  v22UpdateStopTimer();
  if(v22UpdateUi.root) v22UpdateUi.root.hidden = true;
  var rf = v22UpdateUi.returnFocus;
  v22UpdateUi.returnFocus = null;
  if(rf && document.contains(rf) && typeof rf.focus === "function")
    rf.focus();
}

function v22UpdateDispatch(event){
  var ui = v22UpdateUi;
  if(!ui.state) return;
  var out = v22UpdateReduce(ui.state, event);
  ui.state = out.state;
  if(ui.state.phase !== "countdown") v22UpdateStopTimer();
  out.effects.forEach(function(effect){
    var hooks = v22UpdateHooks();
    if(effect === "start-install"){
      /* Race: sessione avviata da un'altra finestra durante il conto
         alla rovescia → mai riavviare col gruppo collegato. */
      var nowCtx = v22UpdateDefaultCtx(ui.info, {});
      if(nowCtx.sessionActive){
        ui.state = { phase:"failed", countdownLeft:0,
          primary:ui.state.primary, pct:null, text:"",
          error:"Sessione giocatori in corso: aggiornamento rimandato " +
            "per non riavviare Braciere con il gruppo collegato. " +
            "Lo ritrovi in Archivio → Aggiornamenti a fine sessione." };
        return;
      }
      if(hooks.installNow) hooks.installNow();
    }
    else if(effect === "dismiss" && hooks.later) hooks.later();
    else if(effect === "open-release" && hooks.openRelease)
      hooks.openRelease();
    else if(effect === "close") v22UpdateCloseUi();
  });
  if(ui.root && !ui.root.hidden) v22UpdateRender();
}

/* Contesto di default letto dall'ambiente; l'integrazione può
   passare ctx esplicito (valori dell'IIFE aggiornamenti). */
function v22UpdateDefaultCtx(info, ctx){
  ctx = ctx || {};
  function pick(key, fallback){
    return ctx[key] !== undefined ? ctx[key] : fallback;
  }
  var sessionActive = false;
  try{
    var dm = global.dmSession;
    sessionActive = !!(dm && (dm.active || dm.starting));
    if(!sessionActive &&
       typeof global.remoteSessionStatus === "function")
      sessionActive = !!global.remoteSessionStatus();
  }catch(e){}
  function visible(sel){
    var el = document.querySelector(sel);
    return !!el && !el.hidden;
  }
  return {
    available: pick("available", !!(info && info.available)),
    version: pick("version", info && info.version),
    checkFailed: pick("checkFailed", false),
    offline: pick("offline", false),
    manual: pick("manual", false),
    isTauri: pick("isTauri",
      !!(global.__TAURI__ && global.__TAURI__.core)),
    playerMode: pick("playerMode", !!global.__BRACIERE_PLAYER_MODE__),
    panelMode: pick("panelMode", !!global.__BRACIERE_PANEL_MODE__),
    sessionActive: pick("sessionActive", sessionActive),
    playerPreviewOpen: pick("playerPreviewOpen",
      visible("#playerPreview")),
    otherModalOpen: pick("otherModalOpen", visible("#modalBack")),
    dismissedVersion: pick("dismissedVersion", ""),
    autoOn: pick("autoOn", true),
    hasAsset: pick("hasAsset", !!(info && info.asset)),
    hasReleaseUrl: pick("hasReleaseUrl", !!(info && info.releaseUrl)),
    installing: pick("installing", false)
  };
}

/* Punto d'ingresso dall'integrazione (applyUpdateInfo, non manuale).
   Ritorna la decisione; null se qualcosa va storto nella UI, così
   l'integrazione può ricadere sul comportamento precedente. */
function v22UpdateMaybeShow(info, ctx){
  try{
    if(typeof document === "undefined" || !document.body) return null;
    var full = v22UpdateDefaultCtx(info, ctx);
    var decision = v22UpdateDecide(full);
    if(decision.action !== "dialog") return decision;
    /* Già mostrata (e chiusa con Esc) in questa apertura: non
       riproporla a ogni nuovo controllo automatico. */
    if(v22UpdateUi.shownVersion === String(info.version) &&
       (!v22UpdateUi.root || v22UpdateUi.root.hidden) &&
       decision.reason !== "installing")
      return { action:"banner", reason:"gia-mostrata",
               countdownSec:0, autoStart:false,
               primary:decision.primary };
    v22UpdateUi.info = info;
    v22UpdateUi.decision = decision;
    v22UpdateUi.hooks = (ctx && ctx.hooks) || null;
    v22UpdateUi.state = v22UpdateInitialState(decision);
    v22UpdateUi.shownVersion = String(info.version);
    var back = v22UpdateBuild();
    v22UpdateUi.returnFocus = document.activeElement;
    back.hidden = false;
    v22UpdateRender();
    /* Focus su «Più tardi»: un Invio distratto non riavvia nulla. */
    var laterBtn = back.querySelector("#v22UpdateLaterBtn");
    var nowBtn = back.querySelector("#v22UpdateNowBtn");
    var target = (laterBtn && !laterBtn.hidden) ? laterBtn : nowBtn;
    if(target) target.focus();
    v22UpdateStopTimer();
    if(v22UpdateUi.state.phase === "countdown"){
      v22UpdateUi.timer = setInterval(function(){
        v22UpdateDispatch({ type:"tick" });
      }, 1000);
    }
    return decision;
  }catch(e){
    return null;
  }
}

/* Agganci dal flusso esistente: no-op se la finestra è chiusa. */
function v22UpdateProgress(pct, text){
  if(!v22UpdateUi.root || v22UpdateUi.root.hidden || !v22UpdateUi.state)
    return;
  if(pct == null) return; /* hideUpdateBanner/setUpdateProgress(null) */
  v22UpdateDispatch({ type:"progress", pct:pct, text:text });
}
function v22UpdateRestarting(text){
  if(!v22UpdateUi.root || v22UpdateUi.root.hidden) return;
  v22UpdateDispatch({ type:"restarting", text:text });
}
function v22UpdateFailed(text){
  if(!v22UpdateUi.root || v22UpdateUi.root.hidden) return;
  v22UpdateDispatch({ type:"failed", text:text });
}
function v22UpdateIsOpen(){
  return !!(v22UpdateUi.root && !v22UpdateUi.root.hidden);
}

var api = {
  V22_UPDATE_COUNTDOWN_SEC: V22_UPDATE_COUNTDOWN_SEC,
  v22UpdateDecide: v22UpdateDecide,
  v22UpdateInitialState: v22UpdateInitialState,
  v22UpdateReduce: v22UpdateReduce,
  v22UpdateFmtSize: v22UpdateFmtSize,
  v22UpdateNotesText: v22UpdateNotesText,
  v22UpdateVersionLine: v22UpdateVersionLine,
  v22UpdateDateLabel: v22UpdateDateLabel,
  v22UpdateMaybeShow: v22UpdateMaybeShow,
  v22UpdateProgress: v22UpdateProgress,
  v22UpdateRestarting: v22UpdateRestarting,
  v22UpdateFailed: v22UpdateFailed,
  v22UpdateIsOpen: v22UpdateIsOpen
};
Object.keys(api).forEach(function(k){ global[k] = api[k]; });
if(typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
