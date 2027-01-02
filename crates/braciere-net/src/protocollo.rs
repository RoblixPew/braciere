//! Protocollo sessione Braciere v5 (architettura §4.3): versionato con
//! negoziazione `hello`, messaggi tipizzati serde (JSON dentro il payload
//! cifrato E2E: ispezionabile dai due capi, opaco per il relay).
//!
//! Regole di confine:
//! - il relay inoltra byte opachi e non decide nulla;
//! - il DM valida ogni azione in `braciere-core` (permessi negati di
//!   default) e invia solo snapshot sanificati per whitelist;
//! - snapshot/delta portano un numero di sequenza per destinatario: un
//!   buco nella sequenza fa chiedere un risync da snapshot completo.

use braciere_core::combattimento::{Condizione, FasciaSalute};
use braciere_core::permessi::{PermessiGiocatore, RuoloSessione};
use braciere_core::snapshot::{sanifica_snapshot, SnapshotGiocatore, StatoDm, TipoPedinaSnapshot};
use serde::{Deserialize, Serialize};

/// Versione del protocollo sessione 5.0.
pub const PROTOCOLLO: u16 = 5;
/// Destinatari frame relay (contratto sul filo, condiviso client/relay).
pub const DEST_DM: u32 = 0;
pub const DEST_TUTTI: u32 = u32::MAX;
pub const MITTENTE_RELAY: u32 = u32::MAX;

/// Versione applicativa dichiarata in `hello` (sorgente unica workspace).
pub const VERSIONE_APP: &str = env!("CARGO_PKG_VERSION");
/// Tetto dimensione di un messaggio applicativo (byte, prima di cifrare).
pub const MAX_MESSAGGIO_BYTE: usize = 256 * 1024;
/// Tetto lunghezza chat/sussurro (caratteri).
pub const MAX_TESTO_CHAT: usize = 500;
/// Tetto lunghezza nome giocatore (caratteri).
pub const MAX_NOME: usize = 40;

/// Capacità negoziabili in `hello`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Capacita {
    SnapshotDelta,
    Chat,
    Sussurri,
    Handout,
    Ping,
    Dadi,
    NebbiaPorte,
    Riconnessione,
}

impl Capacita {
    pub fn tutte() -> Vec<Capacita> {
        vec![
            Capacita::SnapshotDelta,
            Capacita::Chat,
            Capacita::Sussurri,
            Capacita::Handout,
            Capacita::Ping,
            Capacita::Dadi,
            Capacita::NebbiaPorte,
            Capacita::Riconnessione,
        ]
    }
}

/// Ruolo richiesto alla connessione (il relay lo usa solo per instradare:
/// giocatore -> DM, DM -> tutti/uno; l'autorità resta il motore DM).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RuoloRichiesto {
    Dm,
    Giocatore,
}

/// Ruolo di sessione sul filo (specchio di `RuoloSessione` core).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RuoloWire {
    InAttesa,
    Giocatore,
    Spettatore,
    Bannato,
}

impl From<RuoloSessione> for RuoloWire {
    fn from(r: RuoloSessione) -> Self {
        match r {
            RuoloSessione::InAttesa => RuoloWire::InAttesa,
            RuoloSessione::Giocatore => RuoloWire::Giocatore,
            RuoloSessione::Spettatore => RuoloWire::Spettatore,
            RuoloSessione::Bannato => RuoloWire::Bannato,
        }
    }
}

/// Permessi sul filo (specchio di `PermessiGiocatore` core: negati di
/// default, concessi solo dal DM).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
pub struct PermessiWire {
    pub muovi_pedina: bool,
    pub scegli_bersaglio: bool,
    pub tira_dadi: bool,
    pub chat: bool,
    pub vocale: bool,
    pub ping: bool,
}

impl From<PermessiGiocatore> for PermessiWire {
    fn from(p: PermessiGiocatore) -> Self {
        PermessiWire {
            muovi_pedina: p.muovi_pedina,
            scegli_bersaglio: p.scegli_bersaglio,
            tira_dadi: p.tira_dadi,
            chat: p.chat,
            vocale: p.vocale,
            ping: p.ping,
        }
    }
}

impl From<PermessiWire> for PermessiGiocatore {
    fn from(p: PermessiWire) -> Self {
        PermessiGiocatore {
            muovi_pedina: p.muovi_pedina,
            scegli_bersaglio: p.scegli_bersaglio,
            tira_dadi: p.tira_dadi,
            chat: p.chat,
            vocale: p.vocale,
            ping: p.ping,
        }
    }
}

/// Personaggio scegliibile all'ingresso (solo nome: niente schede/segreti
/// prima dell'approvazione DM).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PersonaggioDisponibile {
    pub id: String,
    pub nome: String,
    pub occupato: bool,
}

/// Pedina come la vede UN giocatore (whitelist core + flag `propria`).
/// I PV esatti esistono solo per il proprietario: il motore genera una
/// copia per destinatario, mai un broadcast con i PV di qualcuno.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PedinaWire {
    pub id: String,
    pub nome: String,
    pub personaggio: bool,
    pub x: f32,
    pub y: f32,
    pub rotazione: f32,
    pub scala: f32,
    pub condizioni: Vec<String>,
    pub fascia_salute: Option<String>,
    pub pv_esatti: Option<(i32, i32)>,
    pub propria: bool,
}

/// Porta visibile ai giocatori (stato aperto/chiuso; le porte segrete non
/// esistono in questo tipo finché il DM non le rivela).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PortaWire {
    pub id: String,
    pub x: f32,
    pub y: f32,
    pub aperta: bool,
}

/// Snapshot sanificato sul filo: costruito SOLO da `sanifica_snapshot`
/// core (whitelist) più porte/celle rivelate già filtrate dal motore.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SnapshotWire {
    pub nome_campagna: String,
    pub mappa: String,
    pub piano: i32,
    pub pedine: Vec<PedinaWire>,
    pub porte: Vec<PortaWire>,
    /// Celle rivelate dalla nebbia di guerra (quadretti interi).
    pub celle_rivelate: Vec<(i32, i32)>,
    pub round: u32,
    pub turno_di: Option<String>,
    /// `false` se il personaggio è accecato ecc.: vista oscurata.
    pub vista_abilitata: bool,
}

fn nome_condizione(c: Condizione) -> String {
    c.nome().to_string()
}

fn nome_fascia(f: FasciaSalute) -> String {
    f.nome().to_string()
}

/// Converte lo snapshot core per un giocatore: `personaggio_id` è il suo
/// personaggio (convenzione: `PedinaDm.proprietario == id personaggio`,
/// così i PV esatti vanno solo al proprietario).
pub fn snapshot_wire(
    stato: &StatoDm,
    personaggio_id: &str,
    porte_visibili: Vec<PortaWire>,
    celle_rivelate: Vec<(i32, i32)>,
) -> SnapshotWire {
    let snap: SnapshotGiocatore = sanifica_snapshot(stato, personaggio_id);
    SnapshotWire {
        nome_campagna: snap.nome_campagna,
        mappa: snap.mappa,
        piano: snap.piano,
        pedine: snap
            .pedine
            .into_iter()
            .map(|p| PedinaWire {
                propria: p.id == personaggio_id,
                personaggio: p.tipo == TipoPedinaSnapshot::Personaggio,
                id: p.id,
                nome: p.nome,
                x: p.x,
                y: p.y,
                rotazione: p.rotazione,
                scala: p.scala,
                condizioni: p.condizioni.into_iter().map(nome_condizione).collect(),
                fascia_salute: p.fascia_salute.map(nome_fascia),
                pv_esatti: p.pv_esatti,
            })
            .collect(),
        porte: porte_visibili,
        celle_rivelate,
        round: snap.round,
        turno_di: snap.turno_di,
        vista_abilitata: snap.vista_abilitata,
    }
}

/// Delta tempo reale (pedina/nebbia/porte/turno). `PedinaAggiornata` è
/// generata per destinatario dal motore (PV esatti solo al proprietario).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "delta", rename_all = "snake_case")]
pub enum Delta {
    PedinaAggiornata {
        pedina: PedinaWire,
    },
    PedinaRimossa {
        id: String,
    },
    Nebbia {
        celle: Vec<(i32, i32)>,
        rivelata: bool,
    },
    Porta {
        id: String,
        aperta: bool,
    },
    Turno {
        round: u32,
        turno_di: Option<String>,
    },
}

/// Azione scheda Partita (DM): approva/spettatore/banna/espelli.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AzionePartita {
    Approva,
    Spettatore,
    Banna,
    Espelli,
}

/// Partecipante nella scheda Partita (vista DM; ai giocatori arriva solo
/// la lista nomi/ruoli senza permessi altrui dettagliati dal motore).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PartecipanteWire {
    pub peer_id: u32,
    pub nome: String,
    pub personaggio: Option<String>,
    pub ruolo: RuoloWire,
    pub permessi: PermessiWire,
    pub connesso: bool,
}

/// Messaggi tipizzati del protocollo v5. Direzioni:
/// G->DM: Hello, Join, Chat, Sussurro, PingMappa, Azione*, RichiestaTiro,
/// RisyncRichiesta, DiagnosticaPong. DM->G: Benvenuto,
/// PersonaggiDisponibili, InAttesa, Approvato, Snapshot, Delta, Chat,
/// Sussurro, Handout, PingMappa, Esito*, Permessi, Partita, Espulso,
/// Bannato, SessioneChiusa, Errore. ControlloPartita è DM locale -> motore.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "tipo", rename_all = "snake_case")]
pub enum Messaggio {
    Hello {
        protocollo: u16,
        protocollo_min: u16,
        capacita: Vec<Capacita>,
        app: String,
        ruolo: RuoloRichiesto,
    },
    Benvenuto {
        protocollo: u16,
        capacita: Vec<Capacita>,
        peer_id: u32,
    },
    PersonaggiDisponibili {
        personaggi: Vec<PersonaggioDisponibile>,
    },
    Join {
        nome: String,
        personaggio_id: String,
        /// Token di riconnessione (se rientra): ripristina ruolo/permessi.
        token: Option<String>,
    },
    InAttesa {
        motivo: String,
    },
    Approvato {
        ruolo: RuoloWire,
        permessi: PermessiWire,
        /// Da conservare per la riconnessione; il DM ne tiene solo l'hash.
        token_riconnessione: String,
    },
    Rifiutato {
        motivo: String,
    },
    Snapshot {
        seq: u64,
        snapshot: SnapshotWire,
    },
    Delta {
        seq: u64,
        delta: Delta,
    },
    RisyncRichiesta {
        ultimo_seq: u64,
    },
    Chat {
        da: Option<String>,
        testo: String,
    },
    Sussurro {
        da: Option<String>,
        /// `None` = al DM; `Some(nome)` = a quel giocatore (via DM).
        a: Option<String>,
        testo: String,
    },
    Handout {
        titolo: String,
        testo: String,
        /// Riferimento immagine (hash asset), mai dati DM grezzi.
        immagine_ref: Option<String>,
    },
    PingMappa {
        da: Option<String>,
        x: f32,
        y: f32,
    },
    AzioneMovimento {
        pedina_id: String,
        x: f32,
        y: f32,
    },
    AzioneBersaglio {
        pedina_id: String,
    },
    EsitoAzione {
        ok: bool,
        motivo: Option<String>,
    },
    RichiestaTiro {
        formula: String,
        nome: Option<String>,
    },
    EsitoTiro {
        da: String,
        formula: String,
        /// Facce lette a dado fermo dalla fisica lato DM/giocatore
        /// autorizzato: il motore le valuta con le regole core (kh/kl).
        facce: Vec<u32>,
        totale: i32,
        nome: Option<String>,
    },
    Permessi {
        permessi: PermessiWire,
    },
    Partita {
        partecipanti: Vec<PartecipanteWire>,
    },
    ControlloPartita {
        peer_id: u32,
        azione: AzionePartita,
    },
    Espulso {
        motivo: String,
    },
    Bannato {
        motivo: String,
    },
    DiagnosticaPing {
        nonce: u64,
    },
    DiagnosticaPong {
        nonce: u64,
    },
    Errore {
        codice: String,
        messaggio: String,
    },
    SessioneChiusa {
        motivo: String,
    },
}

/// Esito negoziazione `hello`: versione scelta e capacità attive
/// (intersezione). Rifiuta protocolli incompatibili con messaggio chiaro
/// (es. client 4.x: «sessione 5.0: riapri dal QR»).
pub fn negozia(
    protocollo: u16,
    protocollo_min: u16,
    capacita_client: &[Capacita],
) -> Result<(u16, Vec<Capacita>), String> {
    if protocollo_min > PROTOCOLLO {
        return Err(format!(
            "client troppo nuovo (protocollo min {protocollo_min}, DM {PROTOCOLLO}): aggiorna Braciere sul dispositivo del DM"
        ));
    }
    if protocollo < PROTOCOLLO {
        return Err(
            "sessione 5.0: questa versione dell'app è vecchia, riapri dal QR/link del DM"
                .to_string(),
        );
    }
    let attive: Vec<Capacita> = Capacita::tutte()
        .into_iter()
        .filter(|c| capacita_client.contains(c))
        .collect();
    Ok((PROTOCOLLO, attive))
}

#[cfg(test)]
mod test {
    use super::*;

    #[test]
    fn negoziazione_versioni() {
        let (v, cap) = negozia(5, 5, &Capacita::tutte()).unwrap();
        assert_eq!(v, 5);
        assert_eq!(cap.len(), Capacita::tutte().len());
        // Client vecchio (4.x): rifiuto comprensibile.
        assert!(negozia(4, 4, &[]).unwrap_err().contains("riapri dal QR"));
        // Client futuro incompatibile.
        assert!(negozia(9, 9, &[]).is_err());
        // Intersezione capacità.
        let (_, cap) = negozia(6, 5, &[Capacita::Chat]).unwrap();
        assert_eq!(cap, vec![Capacita::Chat]);
    }

    #[test]
    fn messaggi_roundtrip_serde() {
        let m = Messaggio::Join {
            nome: "Aria".into(),
            personaggio_id: "eroe-1".into(),
            token: None,
        };
        let json = serde_json::to_string(&m).unwrap();
        assert!(json.contains("\"tipo\":\"join\""));
        let indietro: Messaggio = serde_json::from_str(&json).unwrap();
        assert_eq!(m, indietro);
    }
}
