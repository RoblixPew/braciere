//! Sessione giocatori: codice invito, permessi negati di default,
//! validazione lato DM di ogni azione, rate limit.
//! Equivalenza 4.3.0 (`session.rs`): formato codice `XXXXX-XXXXX` senza
//! caratteri ambigui, permessi tutti negati, finestra scorrevole.
//!
//! Regola Mauro: i giocatori non decidono nulla di default; movimento,
//! bersaglio e dadi solo quando il DM concede l'opzione. La validazione
//! vive qui (core), il trasporto (relay/WebRTC) non decide nulla.

use crate::generatori::GeneratoreCasuale;

/// Alfabeto codici sessione: niente 0/O/1/I ambigui (4.3.0).
pub const ALFABETO_CODICE: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/// Codice sessione `XXXXX-XXXXX` valido? Identica alla 4.3.0.
pub fn codice_sessione_valido(codice: &str) -> bool {
    let c = codice.trim().to_ascii_uppercase();
    let parti: Vec<&str> = c.split('-').collect();
    if parti.len() != 2 {
        return false;
    }
    parti.iter().all(|p| {
        p.len() == 5
            && p.chars()
                .all(|ch| ch.is_ascii_alphanumeric() && !"01IO".contains(ch))
    })
}

/// Normalizza un codice digitato/incollato; `None` se non valido.
pub fn normalizza_codice_sessione(codice: &str) -> Option<String> {
    let pulito: String = codice
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .collect::<String>()
        .to_ascii_uppercase();
    if pulito.len() != 10 {
        return None;
    }
    let out = format!("{}-{}", &pulito[..5], &pulito[5..]);
    if codice_sessione_valido(&out) {
        Some(out)
    } else {
        None
    }
}

/// Genera un codice sessione da un generatore con seme (in produzione il
/// seme viene da entropia di piattaforma; qui resta deterministico e
/// testabile).
pub fn genera_codice_sessione(rng: &mut GeneratoreCasuale) -> String {
    let mut out = String::with_capacity(11);
    for i in 0..10 {
        if i == 5 {
            out.push('-');
        }
        let indice = rng.sotto(ALFABETO_CODICE.len() as u32) as usize;
        out.push(ALFABETO_CODICE[indice] as char);
    }
    out
}

/// Permessi di un giocatore: TUTTO negato di default, il DM concede.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct PermessiGiocatore {
    pub muovi_pedina: bool,
    pub scegli_bersaglio: bool,
    pub tira_dadi: bool,
    pub chat: bool,
    pub vocale: bool,
    /// Ping sulla mappa (mai sotto nebbia: lo impone lo snapshot).
    pub ping: bool,
}

impl PermessiGiocatore {
    pub fn negati() -> Self {
        Self::default()
    }

    pub fn puo(&self, azione: AzioneGiocatore) -> bool {
        match azione {
            AzioneGiocatore::MuoviPedina => self.muovi_pedina,
            AzioneGiocatore::ScegliBersaglio => self.scegli_bersaglio,
            AzioneGiocatore::TiraDadi => self.tira_dadi,
            AzioneGiocatore::Chat => self.chat,
            AzioneGiocatore::Vocale => self.vocale,
            AzioneGiocatore::Ping => self.ping,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AzioneGiocatore {
    MuoviPedina,
    ScegliBersaglio,
    TiraDadi,
    Chat,
    Vocale,
    Ping,
}

/// Contesto di validazione di un'azione, calcolato lato DM.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct ContestoAzione {
    /// Distanza del movimento richiesto, in quadretti (se movimento).
    pub distanza_quadretti: u32,
    /// Limite quadretti impostato dal DM; `None` = nessun limite.
    pub limite_quadretti: Option<u32>,
    /// Il bersaglio è visibile al giocatore (non nascosto/sotto nebbia)?
    pub bersaglio_visibile: bool,
    /// La pedina mossa appartiene al giocatore che la muove?
    pub pedina_propria: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MotivoRifiuto {
    PermessoNegato,
    PedinaNonPropria,
    OltreLimiteQuadretti,
    BersaglioNonVisibile,
}

/// Validazione lato DM: permesso concesso + vincoli di contesto.
/// Default negato: senza concessione esplicita tutto è rifiutato.
pub fn valida_azione(
    permessi: &PermessiGiocatore,
    azione: AzioneGiocatore,
    contesto: &ContestoAzione,
) -> Result<(), MotivoRifiuto> {
    if !permessi.puo(azione) {
        return Err(MotivoRifiuto::PermessoNegato);
    }
    match azione {
        AzioneGiocatore::MuoviPedina => {
            if !contesto.pedina_propria {
                return Err(MotivoRifiuto::PedinaNonPropria);
            }
            if let Some(limite) = contesto.limite_quadretti {
                if contesto.distanza_quadretti > limite {
                    return Err(MotivoRifiuto::OltreLimiteQuadretti);
                }
            }
        }
        AzioneGiocatore::ScegliBersaglio => {
            if !contesto.bersaglio_visibile {
                return Err(MotivoRifiuto::BersaglioNonVisibile);
            }
        }
        _ => {}
    }
    Ok(())
}

/// Ruolo nella sessione (scheda Partita: approva/spettatore/banna).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RuoloSessione {
    /// In attesa di approvazione DM (vede solo la schermata di attesa).
    InAttesa,
    Giocatore,
    Spettatore,
    Bannato,
}

impl RuoloSessione {
    /// Solo giocatore e spettatore ricevono snapshot; lo spettatore non
    /// agisce mai (permessi forzati negati a prescindere).
    pub fn riceve_snapshot(self) -> bool {
        matches!(self, RuoloSessione::Giocatore | RuoloSessione::Spettatore)
    }
    pub fn puo_agire(self) -> bool {
        matches!(self, RuoloSessione::Giocatore)
    }
}

/// Tetto giocatori in sessione (4.3.0).
pub const MAX_GIOCATORI: usize = 12;

/// Rate limit a finestra scorrevole (messaggi per finestra). 4.3.0.
#[derive(Debug, Clone)]
pub struct LimitatoreFrequenza {
    pub massimo: u32,
    pub finestra_ms: u64,
    eventi: Vec<u64>,
}

impl LimitatoreFrequenza {
    pub fn nuovo(massimo: u32, finestra_ms: u64) -> Self {
        LimitatoreFrequenza {
            massimo,
            finestra_ms,
            eventi: Vec::new(),
        }
    }

    /// `true` se il messaggio a `ora_ms` è ammesso (e lo registra).
    pub fn consenti(&mut self, ora_ms: u64) -> bool {
        self.eventi
            .retain(|&t| ora_ms.saturating_sub(t) < self.finestra_ms);
        if (self.eventi.len() as u32) >= self.massimo {
            return false;
        }
        self.eventi.push(ora_ms);
        true
    }
}

#[cfg(test)]
mod test {
    use super::*;

    // --- Equivalenza 4.3.0 ---

    #[test]
    fn equivalenza_codici() {
        assert!(codice_sessione_valido("ABCDE-23456"));
        assert!(!codice_sessione_valido("ABCDE23456"));
        assert!(!codice_sessione_valido("AB0DE-23456"));
        assert_eq!(
            normalizza_codice_sessione(" abcde 23456 ").as_deref(),
            Some("ABCDE-23456")
        );
        assert_eq!(normalizza_codice_sessione("corto"), None);
    }

    #[test]
    fn equivalenza_permessi_negati_di_default() {
        let p = PermessiGiocatore::negati();
        for azione in [
            AzioneGiocatore::MuoviPedina,
            AzioneGiocatore::ScegliBersaglio,
            AzioneGiocatore::TiraDadi,
            AzioneGiocatore::Chat,
            AzioneGiocatore::Vocale,
            AzioneGiocatore::Ping,
        ] {
            assert!(!p.puo(azione), "{azione:?}");
            assert_eq!(
                valida_azione(&p, azione, &ContestoAzione::default()),
                Err(MotivoRifiuto::PermessoNegato)
            );
        }
    }

    #[test]
    fn equivalenza_rate_limit() {
        let mut rl = LimitatoreFrequenza::nuovo(3, 1000);
        assert!(rl.consenti(0));
        assert!(rl.consenti(100));
        assert!(rl.consenti(200));
        assert!(!rl.consenti(300));
        assert!(rl.consenti(1101));
    }

    // --- Nuovo in 5.0 ---

    #[test]
    fn validazione_movimento_e_bersaglio() {
        let permessi = PermessiGiocatore {
            muovi_pedina: true,
            scegli_bersaglio: true,
            ..PermessiGiocatore::negati()
        };
        let ok = ContestoAzione {
            distanza_quadretti: 6,
            limite_quadretti: Some(6),
            bersaglio_visibile: true,
            pedina_propria: true,
        };
        assert!(valida_azione(&permessi, AzioneGiocatore::MuoviPedina, &ok).is_ok());
        assert!(valida_azione(&permessi, AzioneGiocatore::ScegliBersaglio, &ok).is_ok());

        let troppo = ContestoAzione {
            distanza_quadretti: 7,
            ..ok
        };
        assert_eq!(
            valida_azione(&permessi, AzioneGiocatore::MuoviPedina, &troppo),
            Err(MotivoRifiuto::OltreLimiteQuadretti)
        );
        let altrui = ContestoAzione {
            pedina_propria: false,
            ..ok
        };
        assert_eq!(
            valida_azione(&permessi, AzioneGiocatore::MuoviPedina, &altrui),
            Err(MotivoRifiuto::PedinaNonPropria)
        );
        let nascosto = ContestoAzione {
            bersaglio_visibile: false,
            ..ok
        };
        assert_eq!(
            valida_azione(&permessi, AzioneGiocatore::ScegliBersaglio, &nascosto),
            Err(MotivoRifiuto::BersaglioNonVisibile)
        );
    }

    #[test]
    fn generazione_codice_e_ruoli() {
        let mut rng = GeneratoreCasuale::nuovo(42);
        for _ in 0..100 {
            let codice = genera_codice_sessione(&mut rng);
            assert!(codice_sessione_valido(&codice), "{codice}");
        }
        assert!(!RuoloSessione::InAttesa.riceve_snapshot());
        assert!(RuoloSessione::Spettatore.riceve_snapshot());
        assert!(!RuoloSessione::Spettatore.puo_agire());
        assert!(!RuoloSessione::Bannato.riceve_snapshot());
    }
}
