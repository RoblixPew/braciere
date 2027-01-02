//! Braciere 5.0 — nucleo logico tutto-Rust (architettura §0.1).
//!
//! Regole pure, zero I/O, zero dipendenze: lo stesso codice gira su
//! desktop, web (WASM), Android e nei test. `core` non conosce UI,
//! rete né file; `net` trasporta snapshot già sanificati da qui.
//!
//! Equivalenza 4.3.0: evolve da `crates/braciere-core` della 4.3.0
//! (dice/combat/generators/scene/session/snapshot) con gli stessi
//! algoritmi e limiti, API in italiano e le estensioni 5.0:
//! valutazione facce fisiche kh/kl, tracker turni/round, condizioni con
//! effetti sulla vista, validazione azioni giocatore, snapshot per
//! whitelist anti-trapelamento, generatori base, controlli editor.
//!
//! Confine importante: qui NON si estraggono risultati di dadi fisici.
//! Il tiro vero è fisica 3D prepara-agita-rilascia con faccia letta a
//! dado fermo; il nucleo valida formule e applica le regole dopo.
//!
//! Crediti: RoblixPew. Licenza MIT. Contenuti solo SRD/originali.

pub mod combattimento;
pub mod impostazioni;
pub mod preparazione;
pub mod ricerca;
pub mod scheda;
pub mod dadi;
pub mod generatori;
pub mod permessi;
pub mod scena;
pub mod snapshot;
