//! Snapshot giocatore da campagna JSON: difesa in profondità.
//!
//! Il filtro vero è la whitelist tipizzata di `braciere-core`
//! (`sanifica_snapshot`). Qui, per lo stato JSON 4.x/5.0 non ancora
//! tipizzato, si applica la rimozione ricorsiva delle chiavi segrete +
//! regole specifiche: mostri nascosti rimossi, PV esatti dei mostri
//! sostituiti dalla fascia salute, semi di generazione rimossi.

use crate::formato::{Campagna, CAMPI_NOTI};
use braciere_core::combattimento::fascia_salute;
use braciere_core::snapshot::chiave_segreta;
use serde_json::{json, Map, Value};

/// Chiavi rimosse solo a livello campagna (non ricorsive): diario,
/// spilli DM, nebbia grezza, preparazione DM.
const CHIAVI_DM_CAMPAGNA: &[&str] = &["diary", "dmPins", "fog", "prep", "sessionNotes"];

fn ripulisci(valore: &Value) -> Value {
    match valore {
        Value::Object(oggetto) => {
            let mut out = Map::new();
            for (chiave, v) in oggetto {
                if chiave_segreta(chiave) {
                    continue;
                }
                out.insert(chiave.clone(), ripulisci(v));
            }
            Value::Object(out)
        }
        Value::Array(elementi) => Value::Array(elementi.iter().map(ripulisci).collect()),
        altro => altro.clone(),
    }
}

/// Snapshot JSON per i giocatori da una campagna: niente diario/note/
/// spilli/semi, mostri nascosti assenti, mostri visibili con fascia
/// salute invece dei PV esatti, note dei personaggi rimosse.
pub fn snapshot_giocatore_json(campagna: &Campagna) -> Value {
    let mut out = Map::new();
    for (chiave, valore) in &campagna.stato {
        // Solo campi noti: sconosciuti preservati e contenitore
        // campiSconosciuti50 sono roba del DM, mai dei giocatori.
        if !CAMPI_NOTI.contains(&chiave.as_str())
            || chiave == "campiSconosciuti50"
            || CHIAVI_DM_CAMPAGNA.contains(&chiave.as_str())
            || chiave_segreta(chiave)
        {
            continue;
        }
        match chiave.as_str() {
            "monsters" => {
                let mostri: Vec<Value> = valore
                    .as_array()
                    .map(|lista| {
                        lista
                            .iter()
                            .filter(|m| {
                                m.get("hidden").and_then(Value::as_bool) != Some(true)
                            })
                            .map(|m| {
                                let mut pulito = ripulisci(m);
                                if let Value::Object(ref mut oggetto) = pulito {
                                    let pv = oggetto
                                        .remove("hp")
                                        .and_then(|v| v.as_i64())
                                        .unwrap_or(0) as i32;
                                    let pv_max = oggetto
                                        .remove("hpMax")
                                        .and_then(|v| v.as_i64())
                                        .unwrap_or(0) as i32;
                                    oggetto.insert(
                                        "fasciaSalute".into(),
                                        json!(fascia_salute(pv, pv_max).nome()),
                                    );
                                }
                                pulito
                            })
                            .collect()
                    })
                    .unwrap_or_default();
                out.insert(chiave.clone(), Value::Array(mostri));
            }
            // Personaggi/NPC: via le note (chiave segreta ricorsiva),
            // il resto resta: i PV dei personaggi sono noti al tavolo.
            _ => {
                out.insert(chiave.clone(), ripulisci(valore));
            }
        }
    }
    Value::Object(out)
}
