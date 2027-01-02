//! Ponte legacy: compatibilità dichiarata col protocollo sessione 4.3.
//!
//! La 4.3 parla su PeerJS con messaggi JSON `{v:1, t:"…", …}`
//! (`SESSION_PROTO = 1` in `src/shared/session-core.js`); la 5.0 parla
//! il protocollo tipizzato v5 (`protocollo::Messaggio`, `tipo:"…"`)
//! dentro il canale E2E. I due formati sono incompatibili sul filo:
//! senza un ponte, DM e giocatori dovrebbero aggiornarsi tutti nello
//! stesso momento (audit pivot §7, rischio b).
//!
//! Questo modulo è la negoziazione che li fa coesistere:
//!
//! - [`classifica_hello`] decide, dal primo messaggio di un peer, se è
//!   un client legacy 4.3 (resta sul percorso PeerJS esistente, che è
//!   il default finché il flag JS `netV5` è spento), un client v5
//!   (negoziazione `protocollo::negozia`) o un rifiuto con motivo
//!   comprensibile.
//! - [`da_legacy`] traduce le azioni giocatore 4.3 (`hello`,
//!   `char-pick`, `move`, `target`, `roll`, `chat`, `map-ping`,
//!   `ping`) in `Messaggio` v5, così il motore sincrono può decidere
//!   permessi/approvazioni anche per un peer legacy.
//! - [`a_legacy`] traduce gli esiti v5 nei messaggi 4.3 che quel peer
//!   capisce (`welcome`, `kicked`, `closed`, `reject`, `move-ack`,
//!   `roll-ack`, `chat`, `map-ping`, `pong`).
//!
//! Limiti dichiarati, non nascosti:
//!
//! - Lo snapshot pieno NON è tradotto: il formato `snap` 4.3 (mappa,
//!   disegno, pedine in pixel) e `SnapshotWire` v5 (quadretti, vista
//!   sanificata per destinatario) sono due viste diverse; un client
//!   legacy vero continua a ricevere lo snapshot dal percorso PeerJS
//!   4.3 esistente. [`a_legacy`] su `Snapshot`/`Delta` restituisce
//!   `None`: chi chiama deve usare il percorso legacy, non improvvisare
//!   una conversione che perderebbe campi in silenzio.
//! - Le coordinate legacy sono pixel canvas; v5 ragiona in quadretti.
//!   La traduzione richiede la dimensione del quadretto
//!   (`ContestoLegacy::quadretto_px`): senza, `move`/`map-ping` non
//!   vengono tradotti (`None`), mai approssimati.
//! - `hello` legacy porta codice+clientId ma nessun personaggio: la
//!   scelta arriva dopo con `char-pick`, come in 4.3. [`da_legacy`]
//!   traduce `hello` in `Hello` v5 e `char-pick` in `Join` usando il
//!   nome del contesto (il DM lo conosce dall'hello).
//! - Il token di riconnessione v5 non esiste in 4.3 (là è il
//!   `clientId` persistente): `Approvato` verso legacy diventa
//!   `welcome` senza token; la riconnessione legacy resta quella 4.3.

use serde_json::{json, Value};

use crate::protocollo::{negozia, Capacita, Messaggio, RuoloRichiesto, PROTOCOLLO};

/// Versione del protocollo sessione 4.3 sul filo PeerJS (`v:1`).
pub const PROTOCOLLO_LEGACY_43: u16 = 1;

/// Esito della classificazione del primo messaggio di un peer.
#[derive(Debug, Clone, PartialEq)]
pub enum EsitoHello {
    /// Client 4.3 (`{v:1,t:"hello"}`): resta sul percorso PeerJS
    /// esistente (default finché il flag `netV5` è spento).
    Legacy43,
    /// Client v5 negoziato: versione e capacità attive (intersezione).
    V5 {
        protocollo: u16,
        capacita: Vec<Capacita>,
    },
    /// Rifiuto con motivo da mostrare all'utente.
    Rifiutato { motivo: String },
}

/// Classifica il primo messaggio ricevuto da un peer (JSON già
/// analizzato). Non decide permessi: decide solo quale protocollo
/// parla quel peer.
pub fn classifica_hello(messaggio: &Value) -> EsitoHello {
    // Legacy 4.3: {v:1, t:"hello", name, code, clientId}.
    if messaggio.get("v").and_then(Value::as_u64) == Some(PROTOCOLLO_LEGACY_43 as u64)
        && messaggio.get("t").and_then(Value::as_str) == Some("hello")
    {
        return EsitoHello::Legacy43;
    }
    // V5: {tipo:"hello", protocollo, protocollo_min, capacita, …}.
    if messaggio.get("tipo").and_then(Value::as_str) == Some("hello") {
        let protocollo = messaggio
            .get("protocollo")
            .and_then(Value::as_u64)
            .unwrap_or(0) as u16;
        let protocollo_min = messaggio
            .get("protocollo_min")
            .and_then(Value::as_u64)
            .unwrap_or(protocollo as u64) as u16;
        let capacita: Vec<Capacita> = messaggio
            .get("capacita")
            .cloned()
            .and_then(|c| serde_json::from_value(c).ok())
            .unwrap_or_default();
        return match negozia(protocollo, protocollo_min, &capacita) {
            Ok((versione, attive)) => EsitoHello::V5 {
                protocollo: versione,
                capacita: attive,
            },
            Err(motivo) => EsitoHello::Rifiutato { motivo },
        };
    }
    EsitoHello::Rifiutato {
        motivo: "versione di Braciere non riconosciuta: riapri dal QR/link del DM".to_string(),
    }
}

/// Contesto che il DM conosce già del peer legacy e che il messaggio
/// 4.3 non porta (nome dall'hello, personaggio assegnato, griglia).
#[derive(Debug, Clone, Default)]
pub struct ContestoLegacy {
    /// Nome dichiarato nell'hello legacy (per `char-pick` -> `Join`).
    pub nome: String,
    /// Personaggio assegnato al peer (per `move` -> pedina propria).
    pub personaggio_id: Option<String>,
    /// Dimensione del quadretto in pixel canvas 4.3. `0` = ignota:
    /// le azioni con coordinate non vengono tradotte.
    pub quadretto_px: f32,
}

fn testo<'a>(m: &'a Value, campo: &str) -> Option<&'a str> {
    m.get(campo).and_then(Value::as_str)
}

fn numero(m: &Value, campo: &str) -> Option<f32> {
    m.get(campo).and_then(Value::as_f64).map(|n| n as f32)
}

/// Traduce un'azione giocatore 4.3 in `Messaggio` v5. `None` =
/// messaggio ignoto o non traducibile senza approssimare (il percorso
/// legacy esistente lo gestisce o lo ignora, come in 4.3).
pub fn da_legacy(messaggio: &Value, contesto: &ContestoLegacy) -> Option<Messaggio> {
    if messaggio.get("v").and_then(Value::as_u64) != Some(PROTOCOLLO_LEGACY_43 as u64) {
        return None;
    }
    match testo(messaggio, "t")? {
        "hello" => Some(Messaggio::Hello {
            protocollo: PROTOCOLLO,
            protocollo_min: PROTOCOLLO,
            capacita: Capacita::tutte(),
            app: "legacy-4.3".to_string(),
            ruolo: RuoloRichiesto::Giocatore,
        }),
        "char-pick" => Some(Messaggio::Join {
            nome: contesto.nome.clone(),
            personaggio_id: testo(messaggio, "charId")?.to_string(),
            token: None,
        }),
        "move" => {
            let pedina_id = contesto.personaggio_id.clone()?;
            if contesto.quadretto_px <= 0.0 {
                return None;
            }
            Some(Messaggio::AzioneMovimento {
                pedina_id,
                x: numero(messaggio, "x")? / contesto.quadretto_px,
                y: numero(messaggio, "y")? / contesto.quadretto_px,
            })
        }
        "target" => Some(Messaggio::AzioneBersaglio {
            pedina_id: testo(messaggio, "targetId")?.to_string(),
        }),
        "roll" => Some(Messaggio::RichiestaTiro {
            formula: testo(messaggio, "formula")?.to_string(),
            nome: testo(messaggio, "name").map(str::to_string),
        }),
        "chat" => {
            // 4.3: scope "gruppo" = tutti, "sussurro" = al DM (o a un
            // giocatore con campo dedicato nelle versioni recenti).
            let testo_chat = testo(messaggio, "text")?.to_string();
            match testo(messaggio, "scope") {
                Some("sussurro") => Some(Messaggio::Sussurro {
                    da: None,
                    a: testo(messaggio, "to").map(str::to_string),
                    testo: testo_chat,
                }),
                _ => Some(Messaggio::Chat {
                    da: None,
                    testo: testo_chat,
                }),
            }
        }
        "map-ping" => {
            if contesto.quadretto_px <= 0.0 {
                return None;
            }
            Some(Messaggio::PingMappa {
                da: None,
                x: numero(messaggio, "x")? / contesto.quadretto_px,
                y: numero(messaggio, "y")? / contesto.quadretto_px,
            })
        }
        "ping" => Some(Messaggio::DiagnosticaPong {
            nonce: messaggio.get("ts").and_then(Value::as_u64).unwrap_or(0),
        }),
        _ => None,
    }
}

/// Traduce un esito v5 nel messaggio 4.3 equivalente. `None` = nessun
/// equivalente legacy (snapshot/delta/personaggi/permessi/handout…):
/// quel contenuto viaggia sul percorso PeerJS 4.3 esistente, dichiarato
/// in testa al modulo.
pub fn a_legacy(messaggio: &Messaggio, contesto: &ContestoLegacy) -> Option<Value> {
    let v = PROTOCOLLO_LEGACY_43;
    match messaggio {
        Messaggio::Benvenuto { .. } | Messaggio::Approvato { .. } => {
            Some(json!({ "v": v, "t": "welcome", "campaign": "" }))
        }
        Messaggio::InAttesa { .. } => Some(json!({ "v": v, "t": "char-pick-ack",
            "ok": false, "pending": true })),
        Messaggio::Rifiutato { motivo } => Some(json!({ "v": v, "t": "reject", "reason": motivo })),
        Messaggio::Espulso { .. } | Messaggio::Bannato { .. } => {
            Some(json!({ "v": v, "t": "kicked" }))
        }
        Messaggio::SessioneChiusa { motivo } => {
            Some(json!({ "v": v, "t": "closed", "reason": motivo }))
        }
        Messaggio::Errore { codice, messaggio } => {
            Some(json!({ "v": v, "t": "reject", "reason": codice,
                "msg": messaggio }))
        }
        Messaggio::EsitoAzione { ok, motivo } => {
            // In 4.3 move-ack e roll-ack sono distinti; l'esito v5 è
            // unico. move-ack è la forma che il client 4.3 usa per
            // sbloccare la pedina: il motivo testuale resta leggibile.
            Some(json!({ "v": v, "t": "move-ack", "ok": ok,
                "msg": motivo.clone().unwrap_or_default() }))
        }
        Messaggio::EsitoTiro {
            formula,
            totale,
            nome,
            ..
        } => Some(json!({ "v": v, "t": "roll-ack", "ok": true,
            "total": totale, "formula": formula,
            "name": nome.clone().unwrap_or_default() })),
        Messaggio::Chat { da, testo } => Some(json!({ "v": v, "t": "chat",
            "scope": "gruppo", "from": da.clone().unwrap_or_default(),
            "text": testo })),
        Messaggio::Sussurro { da, testo, .. } => {
            Some(json!({ "v": v, "t": "chat", "scope": "sussurro",
                "from": da.clone().unwrap_or_default(), "text": testo }))
        }
        Messaggio::PingMappa { x, y, .. } => {
            if contesto.quadretto_px <= 0.0 {
                return None;
            }
            Some(json!({ "v": v, "t": "map-ping",
                "x": x * contesto.quadretto_px,
                "y": y * contesto.quadretto_px }))
        }
        Messaggio::DiagnosticaPing { nonce } => Some(json!({ "v": v, "t": "ping", "ts": nonce })),
        // Snapshot/delta e il resto: nessun equivalente legacy fedele.
        _ => None,
    }
}

#[cfg(test)]
mod test {
    use super::*;

    fn contesto() -> ContestoLegacy {
        ContestoLegacy {
            nome: "Giulia".into(),
            personaggio_id: Some("eroe-1".into()),
            quadretto_px: 50.0,
        }
    }

    #[test]
    fn classifica_hello_legacy_v5_e_rifiuti() {
        let legacy = json!({ "v": 1, "t": "hello", "name": "Giulia",
            "code": "ABCDE-23456", "clientId": "abc" });
        assert_eq!(classifica_hello(&legacy), EsitoHello::Legacy43);

        let v5 = json!({ "tipo": "hello", "protocollo": 5,
            "protocollo_min": 5, "capacita": ["chat", "ping"],
            "app": "5.0.0", "ruolo": "giocatore" });
        match classifica_hello(&v5) {
            EsitoHello::V5 {
                protocollo,
                capacita,
            } => {
                assert_eq!(protocollo, 5);
                assert_eq!(capacita, vec![Capacita::Chat, Capacita::Ping]);
            }
            altro => panic!("atteso V5, ottenuto {altro:?}"),
        }

        // Client futuro incompatibile e spazzatura: rifiuto chiaro.
        let futuro = json!({ "tipo": "hello", "protocollo": 9,
            "protocollo_min": 9, "capacita": [] });
        assert!(matches!(
            classifica_hello(&futuro),
            EsitoHello::Rifiutato { .. }
        ));
        assert!(matches!(
            classifica_hello(&json!({ "banana": true })),
            EsitoHello::Rifiutato { .. }
        ));
        // Un messaggio legacy che non è hello non classifica il peer.
        assert!(matches!(
            classifica_hello(&json!({ "v": 1, "t": "move", "x": 1, "y": 2 })),
            EsitoHello::Rifiutato { .. }
        ));
    }

    #[test]
    fn azioni_legacy_tradotte_in_v5() {
        let c = contesto();
        assert!(matches!(
            da_legacy(&json!({ "v": 1, "t": "hello" }), &c),
            Some(Messaggio::Hello { .. })
        ));
        assert_eq!(
            da_legacy(&json!({ "v": 1, "t": "char-pick", "charId": "eroe-2" }), &c),
            Some(Messaggio::Join {
                nome: "Giulia".into(),
                personaggio_id: "eroe-2".into(),
                token: None,
            })
        );
        // Pixel -> quadretti con la griglia del contesto.
        assert_eq!(
            da_legacy(&json!({ "v": 1, "t": "move", "x": 150, "y": 100 }), &c),
            Some(Messaggio::AzioneMovimento {
                pedina_id: "eroe-1".into(),
                x: 3.0,
                y: 2.0,
            })
        );
        // Senza griglia nota le coordinate non si approssimano.
        let senza_griglia = ContestoLegacy {
            quadretto_px: 0.0,
            ..contesto()
        };
        assert_eq!(
            da_legacy(
                &json!({ "v": 1, "t": "move", "x": 150, "y": 100 }),
                &senza_griglia
            ),
            None
        );
        assert_eq!(
            da_legacy(
                &json!({ "v": 1, "t": "target", "targetId": "goblin-1" }),
                &c
            ),
            Some(Messaggio::AzioneBersaglio {
                pedina_id: "goblin-1".into()
            })
        );
        assert_eq!(
            da_legacy(
                &json!({ "v": 1, "t": "roll", "formula": "1d20+5", "name": "Percezione" }),
                &c
            ),
            Some(Messaggio::RichiestaTiro {
                formula: "1d20+5".into(),
                nome: Some("Percezione".into()),
            })
        );
        assert!(matches!(
            da_legacy(
                &json!({ "v": 1, "t": "chat", "scope": "sussurro", "text": "psst" }),
                &c
            ),
            Some(Messaggio::Sussurro { a: None, .. })
        ));
        // Versione sbagliata / tipo ignoto: nessuna traduzione.
        assert_eq!(da_legacy(&json!({ "v": 2, "t": "move" }), &c), None);
        assert_eq!(da_legacy(&json!({ "v": 1, "t": "banana" }), &c), None);
    }

    #[test]
    fn esiti_v5_tradotti_in_legacy_snapshot_escluso() {
        let c = contesto();
        assert_eq!(
            a_legacy(
                &Messaggio::Bannato {
                    motivo: "bannato dal DM".into()
                },
                &c
            )
            .unwrap()["t"],
            "kicked"
        );
        assert_eq!(
            a_legacy(
                &Messaggio::SessioneChiusa {
                    motivo: "fine".into()
                },
                &c
            )
            .unwrap()["t"],
            "closed"
        );
        let tiro = a_legacy(
            &Messaggio::EsitoTiro {
                da: "Giulia".into(),
                formula: "2d20kh1+3".into(),
                facce: vec![7, 18],
                totale: 21,
                nome: Some("Percezione".into()),
            },
            &c,
        )
        .unwrap();
        assert_eq!(tiro["t"], "roll-ack");
        assert_eq!(tiro["total"], 21);
        // Snapshot v5: nessun equivalente legacy fedele, dichiarato.
        let snapshot = Messaggio::Snapshot {
            seq: 1,
            snapshot: crate::protocollo::SnapshotWire {
                nome_campagna: "Prova".into(),
                mappa: "taverna".into(),
                piano: 0,
                pedine: vec![],
                porte: vec![],
                celle_rivelate: vec![],
                round: 1,
                turno_di: None,
                vista_abilitata: true,
            },
        };
        assert_eq!(a_legacy(&snapshot, &c), None);
    }
}
