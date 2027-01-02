//! Nucleo logico condiviso di Braciere (migrazione JS -> Rust, 4.3.0).
//!
//! Regole pure, senza DOM ne' I/O: lo stesso codice gira nativo nel
//! desktop/Android e come WASM nel web/telefono. JavaScript resta colla
//! UI/rendering (DOM, Three.js) finche' la 5.0 non lo sostituisce.
//!
//! Confine importante: qui NON si estraggono risultati di dadi fisici.
//! Il tiro vero resta fisica 3D letta a dado fermo; il nucleo valida
//! formule, calcola distribuzioni e regole.

pub mod combat;
pub mod dice;
pub mod generators;
pub mod scene;
pub mod session;
pub mod snapshot;

#[cfg(target_arch = "wasm32")]
pub mod wasm_abi;
