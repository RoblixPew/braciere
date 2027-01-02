//! Braciere — crate ponte del pivot 5.0 («UI 4.3 identica, Rust sotto»).
//!
//! Unica superficie JSON-in/JSON-out sopra l'ABI `bc_*` esistente 4.3
//! (vedi `abi`): la colla JS cambia una volta sola, le operazioni
//! crescono senza toccare l'ABI, gli errori tornano come valori
//! (`{"ok":false,"errore":"..."}`), mai panic attraverso il confine.
//!
//! Lo stesso crate, compilato nativo (rlib), fornisce in futuro i Tauri
//! command desktop per le operazioni con I/O: stessa API logica
//! ([`chiama`]), due trasporti, nessuna logica duplicata.
//!
//! Regole del pivot: ogni operazione nasce dietro flag JS con fallback
//! 4.3 intatto; il fallback si rimuove solo dopo equivalenza provata
//! (golden test JS↔Rust), una funzione alla volta. Qui NON si estraggono
//! risultati di dadi fisici: il tiro vero resta fisica 3D
//! prepara-agita-rilascia con faccia letta a dado fermo.
//!
//! Crediti: RoblixPew. Licenza MIT. Contenuti solo SRD/originali.

pub mod abi;
/// Blocco net: motore sessione sincrono/protocollo/crypto/vista
/// sanificata/ponte legacy 4.3 (operazioni `net.*`, flag JS `netV5`
/// spento di default = fallback PeerJS esistente).
pub mod net;

use braciere_core::combattimento::cd_concentrazione;
use braciere_core::dadi::analizza_formula;
use braciere_core::generatori::{seme_da_stringa, GeneratoreCasuale};
use braciere_core::permessi::codice_sessione_valido;
use braciere_data::{leggi_campagna_grezza, scrivi_4x, Campagna, ErroreDati};
use serde_json::{json, Map, Value};

/// Versione della superficie JSON del ponte (non dell'app).
pub const VERSIONE_PONTE: u32 = 1;

/// Operazioni esposte, in ordine di accensione. La glue JS tiene un flag
/// per operazione; questa lista è il contratto lato Rust.
pub const OPERAZIONI: &[&str] = &[
    "ponte.info",
    "concentrazione.cd",
    "formula.valida",
    "formula.media",
    "formula.info",
    "sessione.codice_valido",
    "generatori.sotto_da_seme",
    // Blocco data: parse/migrazione .braciere tollerante, salvataggio
    // ancora formato 4.x (docs/pivot/blocco-data-ui.md).
    "campagna.leggi",
    "campagna.scrivi_4x",
    // Blocco net: sessione a strati sotto UI identica, flag JS netV5
    // spento di default (docs/pivot/blocco-net.md). Deve coincidere
    // con net::OPERAZIONI_NET (asserito nei test del ponte).
    "net.info",
    "net.host.deriva",
    "net.classifica_hello",
    "net.negozia",
    "net.invito.nuova",
    "net.dm.nuova",
    "net.dm.stato",
    "net.dm.gestisci",
    "net.dm.gestisci_legacy",
    "net.dm.controllo",
    "net.dm.permessi",
    "net.dm.comando",
    "net.dm.partita",
    "net.canale.nuovo",
    "net.canale.sigilla",
    "net.canale.apri",
    "net.vista.nuova",
    "net.vista.applica",
    "net.chiudi",
];

fn ok(valore: Value) -> String {
    json!({ "ok": true, "valore": valore }).to_string()
}

fn errore(codice: &str) -> String {
    json!({ "ok": false, "errore": codice }).to_string()
}

/// Errore con dettaglio testuale (es. versione futura da mostrare):
/// la glue lo mappa sul messaggio italiano 4.3.
fn errore_dettaglio(codice: &str, dettaglio: &str) -> String {
    json!({ "ok": false, "errore": codice, "dettaglio": dettaglio })
        .to_string()
}

fn campo_oggetto(input: &Value, nome: &str) -> Map<String, Value> {
    input
        .get(nome)
        .and_then(Value::as_object)
        .cloned()
        .unwrap_or_default()
}

fn campo_str<'a>(input: &'a Value, nome: &str) -> Option<&'a str> {
    input.get(nome).and_then(Value::as_str)
}

fn campo_u32(input: &Value, nome: &str) -> Option<u32> {
    input
        .get(nome)
        .and_then(Value::as_u64)
        .and_then(|n| u32::try_from(n).ok())
}

/// Punto d'ingresso unico: `operazione` + JSON in, JSON out (envelope
/// `{"ok":true,"valore":...}` oppure `{"ok":false,"errore":...}`).
/// Input malformato o operazione ignota sono errori-valore, mai panic.
pub fn chiama(operazione: &str, input_json: &str) -> String {
    let input: Value = if input_json.trim().is_empty() {
        json!({})
    } else {
        match serde_json::from_str(input_json) {
            Ok(v) => v,
            Err(_) => return errore("json_non_valido"),
        }
    };
    match operazione {
        "ponte.info" => ok(json!({
            "versione_ponte": VERSIONE_PONTE,
            "versione_abi": abi::VERSIONE_ABI,
            "operazioni": OPERAZIONI,
        })),
        // Primo consumatore reale JS: applyHp (TS concentrazione).
        // Identica alla 4.3: max(10, metà danno).
        "concentrazione.cd" => match campo_u32(&input, "danno") {
            Some(danno) => ok(json!({ "cd": cd_concentrazione(danno) })),
            None => errore("campo_danno_mancante"),
        },
        "formula.valida" => match campo_str(&input, "formula") {
            Some(f) => ok(json!({ "valida": analizza_formula(f).is_ok() })),
            None => errore("campo_formula_mancante"),
        },
        "formula.media" => match campo_str(&input, "formula") {
            Some(f) => match analizza_formula(f) {
                Ok(formula) => ok(json!({
                    "media_x100": (formula.media() * 100.0).round() as i64,
                })),
                Err(_) => errore("formula_non_valida"),
            },
            None => errore("campo_formula_mancante"),
        },
        "formula.info" => match campo_str(&input, "formula") {
            Some(f) => match analizza_formula(f) {
                Ok(formula) => ok(json!({
                    "testo": formula.testo(),
                    "minimo": formula.minimo(),
                    "massimo": formula.massimo(),
                    "media_x100": (formula.media() * 100.0).round() as i64,
                })),
                Err(_) => errore("formula_non_valida"),
            },
            None => errore("campo_formula_mancante"),
        },
        "sessione.codice_valido" => match campo_str(&input, "codice") {
            Some(c) => ok(json!({ "valido": codice_sessione_valido(c) })),
            None => errore("campo_codice_mancante"),
        },
        // Equivalente JSON del legacy bc_seeded_below: stesso seme FNV-1a
        // e stesso SplitMix64 della 4.3 (preset da seme invariati).
        "generatori.sotto_da_seme" => {
            match (campo_str(&input, "seme"), campo_u32(&input, "n")) {
                (Some(seme), Some(n)) => {
                    let valore =
                        GeneratoreCasuale::nuovo(seme_da_stringa(seme)).sotto(n);
                    ok(json!({ "valore": valore }))
                }
                _ => errore("campi_seme_n_mancanti"),
            }
        }
        // Parse/migrazione campagna: stato verbatim (la migrazione è
        // sanitizeState JS, come in 4.3), sconosciuti separati in
        // extraStato/extraEnvelope perché la sanificazione li
        // scarterebbe. Contratto identico a parseCampaignText 4.3,
        // file personaggio incluso.
        "campagna.leggi" => match campo_str(&input, "testo") {
            Some(testo) => {
                if let Ok(valore) = serde_json::from_str::<Value>(
                    testo.strip_prefix('\u{feff}').unwrap_or(testo),
                ) {
                    if valore.get("kind").and_then(Value::as_str)
                        == Some("personaggio")
                        && valore.get("character").is_some()
                    {
                        return ok(json!({
                            "kind": "personaggio",
                            "character": valore["character"].clone(),
                        }));
                    }
                }
                match leggi_campagna_grezza(testo) {
                    Ok(campagna) => {
                        let conteggi = campagna.conteggi();
                        ok(json!({
                            "kind": "campagna",
                            "nome": campagna.nome(),
                            "formato": campagna.versione_origine.nome(),
                            "stato": Value::Object(campagna.stato.clone()),
                            "extraStato": Value::Object(
                                campagna.extra_stato()),
                            "extraEnvelope": Value::Object(
                                campagna.extra_envelope.clone()),
                            "conteggi": {
                                "personaggi": conteggi.personaggi,
                                "mostri": conteggi.mostri,
                                "npc": conteggi.npc,
                                "diario": conteggi.diario,
                                "handout": conteggi.handout,
                                "fazioni": conteggi.fazioni,
                                "mappe": conteggi.mappe,
                            },
                        }))
                    }
                    Err(e) => {
                        let dettaglio = match &e {
                            ErroreDati::VersioneFutura(v) => v.clone(),
                            _ => e.to_string(),
                        };
                        errore_dettaglio(e.codice(), &dettaglio)
                    }
                }
            }
            None => errore("campo_testo_mancante"),
        },
        // Salvataggio ancora formato 4.x (envelope 4.3), sconosciuti
        // reinseriti: mai envelope 5.0 in questo blocco.
        "campagna.scrivi_4x" => {
            let stato = campo_oggetto(&input, "stato");
            if stato.is_empty() {
                return errore("campo_stato_mancante");
            }
            let campagna = Campagna::da_parti_ui(
                stato,
                &campo_oggetto(&input, "extraStato"),
                campo_oggetto(&input, "extraEnvelope"),
            );
            let nome = campo_str(&input, "nome")
                .filter(|n| !n.is_empty())
                .unwrap_or_else(|| campagna.nome());
            let salvato_il =
                campo_str(&input, "salvatoIl").unwrap_or("");
            let indentato = input
                .get("indentato")
                .and_then(Value::as_bool)
                .unwrap_or(true);
            ok(json!({
                "contenuti": scrivi_4x(
                    &campagna, nome, salvato_il, indentato),
            }))
        }
        // Blocco net: dispatch separato (src/net.rs), stesso envelope.
        op if op.starts_with("net.") => match net::chiama_net(op, &input) {
            Ok(valore) => ok(valore),
            Err((codice, Some(dettaglio))) => {
                errore_dettaglio(&codice, &dettaglio)
            }
            Err((codice, None)) => errore(&codice),
        },
        _ => errore("operazione_ignota"),
    }
}
