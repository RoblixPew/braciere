//! Braciere — dati campagna (pivot 5.0, blocco data).
//!
//! Il file `.braciere` resta JSON singolo file ispezionabile:
//! - **lettore tollerante**: parse in `serde_json::Value`, rilevamento
//!   versione per impronta dei campi, campi sconosciuti preservati e
//!   riscritti (aprire e salvare non perde ciò che questa Braciere non
//!   capisce), BOM tollerato, tetto 50 MB;
//! - **formati letti**: envelope reale 4.3
//!   `{app:"braciere", formatVersion:1, name, savedAt, state}` (il
//!   formato che la 4.3 scrive davvero), stato nudo legacy / vecchio
//!   export `{state:{...}}`, envelope 5.0
//!   `{format:"braciere", version:1, state}` in sola lettura;
//! - **salvataggio ancora in formato 4.x** ([`scrivi_4x`]): l'envelope
//!   5.0 non diventa il formato salvato finché ogni percorso di
//!   rilettura non è provato (audit pivot §4);
//! - **copia pre-5.0**: il primo salvataggio envelope su un file 4.x
//!   crea `*.pre-5.0.braciere` prima di sovrascrivere (solo nativo).
//!
//! Vendorizzato da `braciere-5.0/crates/braciere-data` e adattato:
//! a monte mancava l'envelope 4.3 reale (un file salvato dalla 4.3
//! risultava «non campagna») e `esporta_4x` scriveva lo stato nudo,
//! leggibile dalla 4.3 ma diverso da ciò che la 4.3 scrive.
//!
//! Crediti: RoblixPew. Licenza MIT. Contenuti solo SRD/originali.

mod formato;
mod snapshot_json;

pub use formato::{
    esporta_4x, leggi_campagna, leggi_campagna_grezza, nome_copia_pre50, piano_salvataggio,
    rileva_versione, scrivi_4x, scrivi_envelope, Campagna, ConteggiCampagna, ErroreDati,
    PianoSalvataggio, VersioneFormato, CAMPI_ENVELOPE_NOTI, CAMPI_NOTI, CAMPI_RUNTIME,
    DIMENSIONE_MASSIMA_BYTE,
};
#[cfg(not(target_arch = "wasm32"))]
pub use formato::salva_campagna_su_file;
pub use snapshot_json::snapshot_giocatore_json;
