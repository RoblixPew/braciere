
/* Braciere 4.1.1 — dimensioni mappa personalizzate + cambio mappa rapido */
(function(){
  if (window.__BRACIERE_PLAYER_MODE__ || window.__BRACIERE_JOIN_CODE__ != null) return;
  function $(sel, root){ return (root || document).querySelector(sel); }
  function toast(msg, err){
    if (typeof showGlobalToast === "function") showGlobalToast(msg, !!err);
  }
  var lastQuickSig = "";
  function syncQuickMap(){
    var sel = $("#quickMapSelect");
    if (!sel) return;
    if (typeof state === "undefined" || !state || !Array.isArray(state.maps)) return;
    var sig = (state.currentMapId || "") + "|" + state.maps.map(function(m){
      return m.id + ":" + m.name;
    }).join("|");
    if (sig === lastQuickSig) return;
    lastQuickSig = sig;
    sel.innerHTML = state.maps.map(function(m){
      return '<option value="' + esc(m.id) + '">' + esc(m.name || "Mappa") + "</option>";
    }).join("");
    sel.value = state.currentMapId || (state.maps[0] && state.maps[0].id) || "";
  }
  function bindQuickMap(){
    var sel = $("#quickMapSelect");
    if (!sel || sel.dataset.bound) return;
    sel.dataset.bound = "1";
    sel.addEventListener("change", function(){
      var entry = (state.maps || []).filter(function(m){
        return m.id === sel.value;
      })[0];
      if (!entry || entry.id === state.currentMapId) return;
      syncLibraryEntry();
      loadMapEntry(entry);
      save();
      renderLibrary();
      lastQuickSig = "";
      syncQuickMap();
      if (window.BraciereMap3D && BraciereMap3D.refresh) {
        try { BraciereMap3D.refresh(); } catch (e) {}
      }
      toast("Mappa «" + (entry.name || "Mappa") + "» aperta.");
    });
  }
  function openMapSize(){
    var row = $("#mapSizeRow");
    if (!row || typeof worldSize !== "function") return;
    var ws = worldSize(), cell = (state.grid && state.grid.size) || 50;
    var wIn = $("#mapSizeW"), hIn = $("#mapSizeH");
    var maxCells = Math.max(2, Math.floor(8000 / cell));
    wIn.min = hIn.min = 2; wIn.max = hIn.max = maxCells;
    wIn.value = Math.max(2, Math.round(ws.w / cell));
    hIn.value = Math.max(2, Math.round(ws.h / cell));
    var hint = $("#mapSizeHint");
    if (hint) hint.textContent = "Ora " + Math.round(ws.w) + "×" +
      Math.round(ws.h) + " px · " + Math.round(ws.w / cell) + "×" +
      Math.round(ws.h / cell) + " quadretti da " + cell + " px";
    row.hidden = false;
    wIn.focus();
    if (wIn.select) wIn.select();
  }
  function closeMapSize(){
    var row = $("#mapSizeRow");
    if (row) row.hidden = true;
  }
  function applyMapSize(){
    var cell = (state.grid && state.grid.size) || 50;
    var wIn = $("#mapSizeW"), hIn = $("#mapSizeH");
    var maxCells = Math.max(2, Math.floor(8000 / cell));
    var cols = clamp(parseInt(wIn.value, 10) || 0, 2, maxCells);
    var rows = clamp(parseInt(hIn.value, 10) || 0, 2, maxCells);
    var nw = clamp(Math.round(cols * cell), 100, 8000);
    var nh = clamp(Math.round(rows * cell), 100, 8000);
    if (nw === state.map.w && nh === state.map.h) { closeMapSize(); return; }
    state.map.w = nw; state.map.h = nh;
    mapBaseCache.key = "";
    syncLibraryEntry();
    save();
    loadMapImage(function(){ refreshAll(); fitView(); });
    if (window.BraciereMap3D && BraciereMap3D.refresh) {
      try { BraciereMap3D.refresh(); } catch (e) {}
    }
    if (typeof publishPlayerSnapshot === "function") {
      try { publishPlayerSnapshot(true); } catch (e) {}
    }
    closeMapSize();
    toast("Mappa ridimensionata: " + cols + "×" + rows + " quadretti (" +
      nw + "×" + nh + " px).");
  }
  function init(){
    bindQuickMap();
    if (typeof window.renderLibrary === "function" && !window.renderLibrary.__quickWrapped) {
      var origRenderLibrary = window.renderLibrary;
      var wrappedRenderLibrary = function(){
        var res = origRenderLibrary.apply(this, arguments);
        try { lastQuickSig = ""; syncQuickMap(); } catch (e) {}
        return res;
      };
      wrappedRenderLibrary.__quickWrapped = true;
      window.renderLibrary = wrappedRenderLibrary;
    }
    var sizeBtn = $("#mapSizeBtn");
    if (sizeBtn && !sizeBtn.dataset.bound) {
      sizeBtn.dataset.bound = "1";
      sizeBtn.addEventListener("click", openMapSize);
    }
    var apply = $("#mapSizeApplyBtn");
    if (apply && !apply.dataset.bound) {
      apply.dataset.bound = "1";
      apply.addEventListener("click", applyMapSize);
    }
    var cancel = $("#mapSizeCancelBtn");
    if (cancel && !cancel.dataset.bound) {
      cancel.dataset.bound = "1";
      cancel.addEventListener("click", closeMapSize);
    }
    ["#mapSizeW", "#mapSizeH"].forEach(function(sel){
      var inp = $(sel);
      if (inp && !inp.dataset.bound) {
        inp.dataset.bound = "1";
        inp.addEventListener("keydown", function(e){
          if (e.key === "Enter") { e.preventDefault(); applyMapSize(); }
          else if (e.key === "Escape") { e.preventDefault(); closeMapSize(); }
        });
      }
    });
    syncQuickMap();
  }
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", init);
  else init();
  setInterval(function(){ try { init(); syncQuickMap(); } catch (e) {} }, 500);
})();
