//! ABI `extern "C"` del ponte: le 5 funzioni `bc_*` legacy 4.3 con
//! identici nomi e comportamento, più la superficie JSON
//! (`bc_alloc`/`bc_free`/`bc_call`/`bc_result_ptr`/`bc_result_len`).
//!
//! Contratto JSON: la glue alloca due buffer (operazione, input JSON),
//! chiama `bc_call`, poi legge l'envelope JSON dal buffer risultato
//! (valido fino alla `bc_call` successiva) e libera i propri buffer.
//! `bc_call` ritorna 1 se l'envelope è `{"ok":true,...}`, 0 altrimenti;
//! il dettaglio è sempre nel JSON, mai un panic attraverso il confine.
//!
//! Le legacy restano finché la glue non è migrata operazione per
//! operazione con golden test; `bc_abi_version` resta 1 (contratto
//! legacy invariato), la superficie JSON si annuncia con
//! `bc_bridge_version` e `ponte.info`.

use braciere_core::combattimento::cd_concentrazione;
use braciere_core::dadi::analizza_formula;
use braciere_core::generatori::{seme_da_stringa, GeneratoreCasuale};
use braciere_core::permessi::codice_sessione_valido;
use std::cell::RefCell;

/// Versione ABI legacy `bc_*` (invariata dalla 4.3).
pub const VERSIONE_ABI: u32 = 1;

/// Limite prudente per input legacy (come 4.3) e per l'operazione JSON.
const MAX_LEGACY: usize = 4096;
/// Limite per il payload JSON: deve contenere una campagna .braciere
/// intera (tetto file 50 MB in braciere-data, più l'escaping JSON del
/// campo testo); oltre, la glue ricade sul fallback JS 4.3. Finito
/// per non fidarsi mai di lunghezze dichiarate dal chiamante.
const MAX_JSON: usize = 64 * 1024 * 1024;

thread_local! {
    static RISULTATO: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
}

unsafe fn leggi_str(ptr: *const u8, len: usize, max: usize) -> Option<String> {
    if ptr.is_null() || len > max {
        return None;
    }
    let bytes = std::slice::from_raw_parts(ptr, len);
    String::from_utf8(bytes.to_vec()).ok()
}

// ---------------------------------------------------------------- legacy

/// Versione ABI legacy per la glue (4.3: 1, invariata).
#[no_mangle]
pub extern "C" fn bc_abi_version() -> u32 {
    VERSIONE_ABI
}

/// CD concentrazione per danno dato (legacy 4.3).
#[no_mangle]
pub extern "C" fn bc_concentration_dc(damage: u32) -> u32 {
    cd_concentrazione(damage)
}

/// Media formula x100, o -1 se formula non valida (legacy 4.3).
#[no_mangle]
pub extern "C" fn bc_formula_mean_x100(ptr: *const u8, len: usize) -> i32 {
    match unsafe { leggi_str(ptr, len, MAX_LEGACY) } {
        Some(s) => match analizza_formula(&s) {
            Ok(f) => (f.media() * 100.0).round() as i32,
            Err(_) => -1,
        },
        None => -1,
    }
}

/// 1 se la formula è valida, 0 altrimenti (legacy 4.3).
#[no_mangle]
pub extern "C" fn bc_formula_valid(ptr: *const u8, len: usize) -> u32 {
    match unsafe { leggi_str(ptr, len, MAX_LEGACY) } {
        Some(s) => analizza_formula(&s).is_ok() as u32,
        None => 0,
    }
}

/// 1 se il codice sessione è valido (legacy 4.3).
#[no_mangle]
pub extern "C" fn bc_session_code_valid(ptr: *const u8, len: usize) -> u32 {
    match unsafe { leggi_str(ptr, len, MAX_LEGACY) } {
        Some(s) => codice_sessione_valido(&s) as u32,
        None => 0,
    }
}

/// Primo numero deterministico da seme testuale, in [0, n) (legacy 4.3).
#[no_mangle]
pub extern "C" fn bc_seeded_below(ptr: *const u8, len: usize, n: u32) -> u32 {
    match unsafe { leggi_str(ptr, len, MAX_LEGACY) } {
        Some(s) => GeneratoreCasuale::nuovo(seme_da_stringa(&s)).sotto(n),
        None => 0,
    }
}

// ----------------------------------------------------------------- ponte

/// Versione della superficie JSON del ponte.
#[no_mangle]
pub extern "C" fn bc_bridge_version() -> u32 {
    crate::VERSIONE_PONTE
}

/// Alloca un buffer di `len` byte per la glue. `len` 0 o oltre il
/// limite JSON ritorna null: la glue deve trattarlo come fallback.
#[no_mangle]
pub extern "C" fn bc_alloc(len: usize) -> *mut u8 {
    if len == 0 || len > MAX_JSON {
        return std::ptr::null_mut();
    }
    let mut buf = Vec::<u8>::with_capacity(len);
    let ptr = buf.as_mut_ptr();
    std::mem::forget(buf);
    ptr
}

/// Libera un buffer da [`bc_alloc`] con la stessa `len` dichiarata.
#[no_mangle]
pub unsafe extern "C" fn bc_free(ptr: *mut u8, len: usize) {
    if ptr.is_null() || len == 0 || len > MAX_JSON {
        return;
    }
    drop(Vec::from_raw_parts(ptr, 0, len));
}

/// Esegue un'operazione JSON del ponte. Ritorna 1 se `ok`, 0 se errore
/// (dettaglio nell'envelope letto via `bc_result_ptr`/`bc_result_len`).
#[no_mangle]
pub extern "C" fn bc_call(
    op_ptr: *const u8,
    op_len: usize,
    json_ptr: *const u8,
    json_len: usize,
) -> u32 {
    let envelope = match (
        unsafe { leggi_str(op_ptr, op_len, MAX_LEGACY) },
        unsafe { leggi_str(json_ptr, json_len, MAX_JSON) },
    ) {
        (Some(op), Some(input)) => crate::chiama(&op, &input),
        _ => "{\"ok\":false,\"errore\":\"input_non_valido\"}".to_string(),
    };
    let ok = envelope.starts_with("{\"ok\":true");
    RISULTATO.with(|r| *r.borrow_mut() = envelope.into_bytes());
    ok as u32
}

/// Puntatore all'envelope JSON dell'ultima `bc_call` (mai null).
#[no_mangle]
pub extern "C" fn bc_result_ptr() -> *const u8 {
    RISULTATO.with(|r| r.borrow().as_ptr())
}

/// Lunghezza in byte dell'envelope JSON dell'ultima `bc_call`.
#[no_mangle]
pub extern "C" fn bc_result_len() -> usize {
    RISULTATO.with(|r| r.borrow().len())
}
