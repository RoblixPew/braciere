//! Snapshot sanificato per i giocatori: costruzione per **whitelist**.
//!
//! Regola: segreti, mostri nascosti, PV esatti dei mostri, note DM,
//! diario, semi di generazione e altri piani non lasciano mai il
//! dispositivo del DM. Qui lo snapshot giocatore si costruisce copiando
//! solo i campi ammessi da strutture tipizzate: un campo segreto nuovo
//! nello stato DM non può trapelare per dimenticanza, perché non esiste
//! nel tipo di destinazione. La scansione testuale delle chiavi segrete
//! (equivalenza 4.3.0 `snapshot.rs`) resta come difesa in profondità
//! prima dell'invio.

use crate::combattimento::{effetti_aggregati, fascia_salute, Condizione, FasciaSalute};

/// Chiavi che non devono mai comparire in uno snapshot per giocatori.
/// Identica alla 4.3.0, più le chiavi 5.0 (`seed`, `dmPins`, `fog`).
pub const CHIAVI_SEGRETE: &[&str] = &[
    "notes",
    "dmNotes",
    "secret",
    "secrets",
    "hidden",
    "trap",
    "traps",
    "spilli",
    "dmPins",
    "diary",
    "journal",
    "exactHp",
    "statBlock",
    "seed",
    "fog",
];

pub fn chiave_segreta(chiave: &str) -> bool {
    CHIAVI_SEGRETE.contains(&chiave)
}

/// Cerca chiavi segrete in un testo JSON serializzato (controllo rapido
/// prima dell'invio; il filtro vero resta la whitelist).
pub fn json_contiene_chiave_segreta(json: &str) -> Option<&'static str> {
    for chiave in CHIAVI_SEGRETE {
        let ago = format!("\"{chiave}\"");
        if json.contains(&ago) {
            return Some(chiave);
        }
    }
    None
}

/// Una pedina è visibile ai giocatori solo se non nascosta e fuori nebbia.
pub fn pedina_visibile(nascosta: bool, sotto_nebbia: bool) -> bool {
    !nascosta && !sotto_nebbia
}

/// Tipo di pedina ai fini dello snapshot (cosa il giocatore può sapere).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TipoPedinaSnapshot {
    /// Personaggio giocante: PV esatti solo al proprietario.
    Personaggio,
    /// Mostro/NPC: solo fascia salute, mai PV esatti.
    Creatura,
}

/// Pedina nello stato DM (ingresso della sanificazione). Contiene anche
/// campi segreti: è esattamente ciò che NON deve uscire.
#[derive(Debug, Clone, PartialEq)]
pub struct PedinaDm {
    pub id: String,
    pub nome: String,
    pub tipo: TipoPedinaSnapshot,
    /// Proprietario (id giocatore) per i personaggi.
    pub proprietario: Option<String>,
    pub mappa: String,
    pub piano: i32,
    pub x: f32,
    pub y: f32,
    pub rotazione: f32,
    pub scala: f32,
    pub pv: i32,
    pub pv_max: i32,
    pub condizioni: Vec<Condizione>,
    pub nascosta: bool,
    pub sotto_nebbia: bool,
    /// Note segrete del DM su questa pedina: mai nello snapshot.
    pub note_dm: String,
    /// Nome vero se la creatura è mascherata (es. "Viandante" = vampiro):
    /// mai nello snapshot finché il DM non rivela.
    pub nome_vero: Option<String>,
}

/// Pedina come la vede un giocatore: solo campi ammessi.
#[derive(Debug, Clone, PartialEq)]
pub struct PedinaGiocatore {
    pub id: String,
    pub nome: String,
    pub tipo: TipoPedinaSnapshot,
    pub x: f32,
    pub y: f32,
    pub rotazione: f32,
    pub scala: f32,
    pub condizioni: Vec<Condizione>,
    /// Fascia salute per le creature; `None` per i personaggi.
    pub fascia_salute: Option<FasciaSalute>,
    /// PV esatti solo se è il personaggio di questo giocatore.
    pub pv_esatti: Option<(i32, i32)>,
}

/// Stato DM completo (ingresso): include segreti di campagna.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct StatoDm {
    pub nome_campagna: String,
    pub mappa_attiva: String,
    pub piano_attivo: i32,
    pub pedine: Vec<PedinaDm>,
    /// Diario solo DM: mai nello snapshot.
    pub diario: Vec<String>,
    /// Note segrete di sessione: mai nello snapshot.
    pub note_dm: String,
    /// Seme di generazione mappa: mai nello snapshot (rivelerebbe i
    /// contenuti non ancora esplorati).
    pub seme_mappa: u64,
    pub round: u32,
    pub turno_di: Option<String>,
}

/// Snapshot per un singolo giocatore (whitelist).
#[derive(Debug, Clone, PartialEq)]
pub struct SnapshotGiocatore {
    pub nome_campagna: String,
    pub mappa: String,
    pub piano: i32,
    pub pedine: Vec<PedinaGiocatore>,
    pub round: u32,
    pub turno_di: Option<String>,
    /// `false` se il personaggio del giocatore è accecato/pietrificato/
    /// svenuto: la sua vista mappa si oscura (effetto vero, requisito
    /// Mauro). La UI deve rispettarlo, il dato viaggia sanificato.
    pub vista_abilitata: bool,
}

/// Costruisce lo snapshot per `giocatore_id` (proprietario del suo
/// personaggio). Filtri applicati:
/// - solo mappa/piano attivi (niente altri piani);
/// - pedine nascoste o sotto nebbia escluse (mostri nascosti di default);
/// - creature: fascia salute, mai PV esatti, nome mostrato (non il vero);
/// - personaggi: PV esatti solo al proprietario;
/// - diario, note, seme: strutturalmente assenti dal tipo di uscita.
pub fn sanifica_snapshot(stato: &StatoDm, giocatore_id: &str) -> SnapshotGiocatore {
    let mut vista_abilitata = true;
    let mut pedine = Vec::new();
    for p in &stato.pedine {
        if p.mappa != stato.mappa_attiva || p.piano != stato.piano_attivo {
            continue;
        }
        // La vista del giocatore dipende dalle condizioni del SUO
        // personaggio anche se la pedina è nascosta a lui stesso? No:
        // il suo personaggio è sempre visibile a lui; se è accecato la
        // vista si oscura comunque.
        if p.tipo == TipoPedinaSnapshot::Personaggio
            && p.proprietario.as_deref() == Some(giocatore_id)
        {
            vista_abilitata = effetti_aggregati(&p.condizioni).vede;
        }
        if !pedina_visibile(p.nascosta, p.sotto_nebbia) {
            continue;
        }
        let (fascia, pv_esatti) = match p.tipo {
            TipoPedinaSnapshot::Creatura => (Some(fascia_salute(p.pv, p.pv_max)), None),
            TipoPedinaSnapshot::Personaggio => {
                if p.proprietario.as_deref() == Some(giocatore_id) {
                    (None, Some((p.pv, p.pv_max)))
                } else {
                    (Some(fascia_salute(p.pv, p.pv_max)), None)
                }
            }
        };
        pedine.push(PedinaGiocatore {
            id: p.id.clone(),
            nome: p.nome.clone(),
            tipo: p.tipo,
            x: p.x,
            y: p.y,
            rotazione: p.rotazione,
            scala: p.scala,
            condizioni: p.condizioni.clone(),
            fascia_salute: fascia,
            pv_esatti,
        });
    }
    SnapshotGiocatore {
        nome_campagna: stato.nome_campagna.clone(),
        mappa: stato.mappa_attiva.clone(),
        piano: stato.piano_attivo,
        pedine,
        round: stato.round,
        turno_di: stato.turno_di.clone(),
        vista_abilitata,
    }
}

#[cfg(test)]
mod test {
    use super::*;

    // --- Equivalenza 4.3.0 ---

    #[test]
    fn equivalenza_chiavi_segrete() {
        assert!(chiave_segreta("dmNotes"));
        assert!(!chiave_segreta("name"));
        assert_eq!(
            json_contiene_chiave_segreta(r#"{"name":"x","diary":[]}"#),
            Some("diary")
        );
        assert_eq!(json_contiene_chiave_segreta(r#"{"name":"x"}"#), None);
        assert!(pedina_visibile(false, false));
        assert!(!pedina_visibile(true, false));
        assert!(!pedina_visibile(false, true));
    }

    // --- Anti-trapelamento 5.0 ---

    fn stato_con_segreti() -> StatoDm {
        StatoDm {
            nome_campagna: "La cripta del braciere".into(),
            mappa_attiva: "cripta".into(),
            piano_attivo: 0,
            pedine: vec![
                PedinaDm {
                    id: "eroe-1".into(),
                    nome: "Aria".into(),
                    tipo: TipoPedinaSnapshot::Personaggio,
                    proprietario: Some("giocatore-a".into()),
                    mappa: "cripta".into(),
                    piano: 0,
                    x: 1.0,
                    y: 2.0,
                    rotazione: 0.0,
                    scala: 1.0,
                    pv: 14,
                    pv_max: 20,
                    condizioni: vec![],
                    nascosta: false,
                    sotto_nebbia: false,
                    note_dm: "SEGRETO-EROE".into(),
                    nome_vero: None,
                },
                PedinaDm {
                    id: "mostro-1".into(),
                    nome: "Viandante".into(),
                    tipo: TipoPedinaSnapshot::Creatura,
                    proprietario: None,
                    mappa: "cripta".into(),
                    piano: 0,
                    x: 5.0,
                    y: 5.0,
                    rotazione: 0.0,
                    scala: 1.0,
                    pv: 37,
                    pv_max: 40,
                    condizioni: vec![Condizione::Avvelenato],
                    nascosta: false,
                    sotto_nebbia: false,
                    note_dm: "SEGRETO-VAMPIRO".into(),
                    nome_vero: Some("Conte Vampiro".into()),
                },
                PedinaDm {
                    id: "mostro-nascosto".into(),
                    nome: "Drago in agguato".into(),
                    tipo: TipoPedinaSnapshot::Creatura,
                    proprietario: None,
                    mappa: "cripta".into(),
                    piano: 0,
                    x: 9.0,
                    y: 9.0,
                    rotazione: 0.0,
                    scala: 2.0,
                    pv: 120,
                    pv_max: 120,
                    condizioni: vec![],
                    nascosta: true,
                    sotto_nebbia: false,
                    note_dm: "SEGRETO-DRAGO".into(),
                    nome_vero: None,
                },
                PedinaDm {
                    id: "altro-piano".into(),
                    nome: "Guardiano del piano superiore".into(),
                    tipo: TipoPedinaSnapshot::Creatura,
                    proprietario: None,
                    mappa: "cripta".into(),
                    piano: 1,
                    x: 0.0,
                    y: 0.0,
                    rotazione: 0.0,
                    scala: 1.0,
                    pv: 30,
                    pv_max: 30,
                    condizioni: vec![],
                    nascosta: false,
                    sotto_nebbia: false,
                    note_dm: "SEGRETO-PIANO".into(),
                    nome_vero: None,
                },
            ],
            diario: vec!["SEGRETO-DIARIO: il traditore è il sindaco".into()],
            note_dm: "SEGRETO-SESSIONE".into(),
            seme_mappa: 987_654_321,
            round: 3,
            turno_di: Some("eroe-1".into()),
        }
    }

    #[test]
    fn snapshot_non_trapela_segreti() {
        let stato = stato_con_segreti();
        let snapshot = sanifica_snapshot(&stato, "giocatore-a");
        // Solo pedine visibili su mappa/piano attivi.
        let nomi: Vec<&str> = snapshot.pedine.iter().map(|p| p.nome.as_str()).collect();
        assert_eq!(nomi, vec!["Aria", "Viandante"]);
        // PV esatti solo al proprietario; creatura solo fascia.
        assert_eq!(snapshot.pedine[0].pv_esatti, Some((14, 20)));
        assert_eq!(snapshot.pedine[1].pv_esatti, None);
        assert_eq!(snapshot.pedine[1].fascia_salute, Some(FasciaSalute::Intatto));
        // Nessun segreto in nessuna rappresentazione dello snapshot.
        let testo = format!("{snapshot:?}");
        for segreto in [
            "SEGRETO",
            "Conte Vampiro",
            "Drago in agguato",
            "Guardiano",
            "987654321",
            "37",
        ] {
            assert!(!testo.contains(segreto), "trapelato: {segreto} in {testo}");
        }
        // Un altro giocatore non vede i PV esatti di Aria.
        let altro = sanifica_snapshot(&stato, "giocatore-b");
        assert_eq!(altro.pedine[0].pv_esatti, None);
        assert!(altro.pedine[0].fascia_salute.is_some());
    }

    #[test]
    fn accecato_oscura_la_vista() {
        let mut stato = stato_con_segreti();
        stato.pedine[0].condizioni = vec![Condizione::Accecato];
        assert!(!sanifica_snapshot(&stato, "giocatore-a").vista_abilitata);
        // L'accecamento di Aria non oscura la vista di un altro giocatore.
        assert!(sanifica_snapshot(&stato, "giocatore-b").vista_abilitata);
    }
}
