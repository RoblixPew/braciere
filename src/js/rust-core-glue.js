/* Braciere 4.3 — glue del nucleo Rust/WASM (crates/braciere-core).
 * La logica vera vive in Rust; qui solo caricamento + fallback minimo
 * dichiarato se il WASM non parte (mai rompere web/telefono).
 * Stato: window.BraciereRustCore.ready (Promise), .usingWasm (bool).
 */
(function () {
  "use strict";
  var exportsWasm = null;
  var memory = null;

  function fallbackFormulaValid(s) {
    return /^\s*\d*d\d+(kh|kl)?\d*(\s*[+-]\s*(\d*d\d+(kh|kl)?\d*|\d+))*\s*$/i
      .test(String(s || ""));
  }

  var api = {
    usingWasm: false,
    concentrationDc: function (damage) {
      if (exportsWasm) return exportsWasm.bc_concentration_dc(damage >>> 0);
      return Math.max(10, Math.floor((damage || 0) / 2));
    },
    formulaValid: function (s) {
      if (exportsWasm) return callStr(exportsWasm.bc_formula_valid, s) === 1;
      return fallbackFormulaValid(s);
    },
    formulaMean: function (s) {
      if (exportsWasm) {
        var v = callStr(exportsWasm.bc_formula_mean_x100, s);
        return v < 0 ? null : v / 100;
      }
      return null; // media esatta solo dal nucleo Rust
    },
    sessionCodeValid: function (s) {
      if (exportsWasm) return callStr(exportsWasm.bc_session_code_valid, s) === 1;
      return /^[A-HJ-NP-Z2-9]{5}-[A-HJ-NP-Z2-9]{5}$/i.test(String(s || "").trim());
    }
  };

  function callStr(fn, s) {
    var bytes = new TextEncoder().encode(String(s || ""));
    var ptr = 1024; // area libera bassa; le stringhe qui sono corte
    if (bytes.length > 4096) return -1;
    new Uint8Array(memory.buffer, ptr, bytes.length).set(bytes);
    return fn(ptr, bytes.length);
  }

  api.ready = (async function () {
    try {
      var b64 = window.__BRACIERE_CORE_WASM_B64;
      if (!b64 || typeof WebAssembly === "undefined") return false;
      var bin = atob(b64);
      var bytes = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      var result = await WebAssembly.instantiate(bytes, {});
      exportsWasm = result.instance.exports;
      memory = exportsWasm.memory;
      api.usingWasm = exportsWasm.bc_abi_version() === 1;
      return api.usingWasm;
    } catch (e) {
      exportsWasm = null;
      api.usingWasm = false;
      return false;
    }
  })();

  window.BraciereRustCore = api;
})();
