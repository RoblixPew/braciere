/* ================= conferma in pagina =================
   Coda di dialoghi: una seconda richiesta non ruba la prima. Focus
   intrappolato nel dialogo e ripristinato alla chiusura; Esc annulla. */
var modalResolve = null;
var modalQueue = [];
var modalOpen = false;
var modalReturnFocus = null;
function pumpModalQueue(){
  if(modalOpen || !modalQueue.length) return;
  var item = modalQueue.shift();
  modalOpen = true;
  modalResolve = item.resolve;
  modalReturnFocus = document.activeElement;
  $("#modalTitle").textContent = item.title;
  $("#modalText").textContent = item.text;
  $("#modalOk").textContent = item.okLabel || "Conferma";
  var alt = $("#modalAlt");
  alt.textContent = item.altLabel || "";
  alt.hidden = !item.altLabel;
  $("#modalBack").hidden = false;
  (item.focusOk ? $("#modalOk") : $("#modalCancel")).focus();
}
function queueModal(title, text, okLabel, altLabel, focusOk){
  return new Promise(function(res){
    modalQueue.push({ title:title, text:text, okLabel:okLabel,
                      altLabel:altLabel, focusOk:focusOk, resolve:res });
    pumpModalQueue();
  });
}
function confirmDialog(title, text, okLabel){
  return queueModal(title, text, okLabel, "", false);
}
function choiceDialog(title, text, okLabel, altLabel){
  return queueModal(title, text, okLabel, altLabel, true);
}
function closeModal(val){
  if(!modalOpen) return;
  $("#modalBack").hidden = true;
  modalOpen = false;
  var res = modalResolve; modalResolve = null;
  if(modalReturnFocus && document.contains(modalReturnFocus) &&
     typeof modalReturnFocus.focus === "function") modalReturnFocus.focus();
  modalReturnFocus = null;
  if(res) res(val);
  pumpModalQueue();
}
document.addEventListener("keydown", function(e){
  if($("#modalBack").hidden) return;
  if(e.key === "Escape"){
    e.preventDefault(); e.stopPropagation();
    closeModal($("#modalAlt").hidden ? false : "cancel");
  }else if(e.key === "Tab"){
    var btns = [$("#modalCancel"), $("#modalAlt"), $("#modalOk")]
      .filter(function(b){ return b && !b.hidden && !b.disabled; });
    if(!btns.length) return;
    var first = btns[0], last = btns[btns.length - 1];
    if(e.shiftKey && document.activeElement === first){
      e.preventDefault(); last.focus();
    }else if(!e.shiftKey && document.activeElement === last){
      e.preventDefault(); first.focus();
    }else if(btns.indexOf(document.activeElement) < 0){
      e.preventDefault(); first.focus();
    }
  }
}, true);


