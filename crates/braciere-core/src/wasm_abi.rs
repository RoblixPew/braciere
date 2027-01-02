//! ABI WASM minima (extern C, zero dipendenze): la glue JS chiama queste
//! funzioni; se il WASM non carica, resta il fallback JS dichiarato.

use crate::combat::concentration_dc;
use crate::dice::parse_formula;
use crate::generators::{seed_from_str, Rng};
use crate::session::valid_session_code;

unsafe fn read_str(ptr: *const u8, len: usize) -> Option<String> {
    if ptr.is_null() || len > 4096 {
        return None;
    }
    let bytes = std::slice::from_raw_parts(ptr, len);
    String::from_utf8(bytes.to_vec()).ok()
}

/// CD concentrazione per danno dato.
#[no_mangle]
pub extern "C" fn bc_concentration_dc(damage: u32) -> u32 {
    concentration_dc(damage)
}

/// Media formula x100, o -1 se formula non valida.
#[no_mangle]
pub extern "C" fn bc_formula_mean_x100(ptr: *const u8, len: usize) -> i32 {
    match unsafe { read_str(ptr, len) } {
        Some(s) => match parse_formula(&s) {
            Ok(f) => (f.mean() * 100.0).round() as i32,
            Err(_) => -1,
        },
        None => -1,
    }
}

/// 1 se la formula e' valida, 0 altrimenti.
#[no_mangle]
pub extern "C" fn bc_formula_valid(ptr: *const u8, len: usize) -> u32 {
    match unsafe { read_str(ptr, len) } {
        Some(s) => parse_formula(&s).is_ok() as u32,
        None => 0,
    }
}

/// 1 se il codice sessione e' valido.
#[no_mangle]
pub extern "C" fn bc_session_code_valid(ptr: *const u8, len: usize) -> u32 {
    match unsafe { read_str(ptr, len) } {
        Some(s) => valid_session_code(&s) as u32,
        None => 0,
    }
}

/// Primo numero deterministico da seme testuale, in [0, n).
#[no_mangle]
pub extern "C" fn bc_seeded_below(ptr: *const u8, len: usize, n: u32) -> u32 {
    match unsafe { read_str(ptr, len) } {
        Some(s) => Rng::new(seed_from_str(&s)).below(n),
        None => 0,
    }
}

/// Versione ABI per la glue.
#[no_mangle]
pub extern "C" fn bc_abi_version() -> u32 {
    1
}
