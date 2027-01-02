//! Vista giocatore: applica snapshot/delta sanificati con controllo di
//! sequenza. Un buco nella sequenza non viene mai applicato a metà:
//! la vista segnala `Gap` e il client chiede risync da snapshot pieno.

use crate::protocollo::{Delta, Messaggio, SnapshotWire};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EsitoVista {
    Applicato,
    /// Sequenza già vista (duplicato/riordino): ignorato.
    Duplicato,
    /// Manca un delta: chiedere `RisyncRichiesta`.
    Gap {
        atteso: u64,
        ricevuto: u64,
    },
    /// Messaggio non di stato (chat, esiti…): gestito altrove.
    Ignorato,
}

/// Stato mappa lato giocatore (solo dati sanificati ricevuti).
#[derive(Debug, Clone, Default)]
pub struct VistaGiocatore {
    pub snapshot: Option<SnapshotWire>,
    pub ultimo_seq: u64,
}

impl VistaGiocatore {
    pub fn nuova() -> Self {
        VistaGiocatore::default()
    }

    pub fn applica(&mut self, messaggio: &Messaggio) -> EsitoVista {
        match messaggio {
            Messaggio::Snapshot { seq, snapshot } => {
                if *seq <= self.ultimo_seq && self.snapshot.is_some() {
                    return EsitoVista::Duplicato;
                }
                self.snapshot = Some(snapshot.clone());
                self.ultimo_seq = *seq;
                EsitoVista::Applicato
            }
            Messaggio::Delta { seq, delta } => {
                if *seq <= self.ultimo_seq {
                    return EsitoVista::Duplicato;
                }
                if self.snapshot.is_none() || *seq > self.ultimo_seq + 1 {
                    return EsitoVista::Gap {
                        atteso: self.ultimo_seq + 1,
                        ricevuto: *seq,
                    };
                }
                let snap = self.snapshot.as_mut().expect("controllato sopra");
                match delta {
                    Delta::PedinaAggiornata { pedina } => {
                        match snap.pedine.iter_mut().find(|p| p.id == pedina.id) {
                            Some(esistente) => *esistente = pedina.clone(),
                            None => snap.pedine.push(pedina.clone()),
                        }
                    }
                    Delta::PedinaRimossa { id } => {
                        snap.pedine.retain(|p| &p.id != id);
                    }
                    Delta::Nebbia { celle, rivelata } => {
                        for cella in celle {
                            if *rivelata {
                                if !snap.celle_rivelate.contains(cella) {
                                    snap.celle_rivelate.push(*cella);
                                }
                            } else {
                                snap.celle_rivelate.retain(|c| c != cella);
                            }
                        }
                    }
                    Delta::Porta { id, aperta } => {
                        if let Some(porta) = snap.porte.iter_mut().find(|p| &p.id == id) {
                            porta.aperta = *aperta;
                        }
                    }
                    Delta::Turno { round, turno_di } => {
                        snap.round = *round;
                        snap.turno_di = turno_di.clone();
                    }
                }
                self.ultimo_seq = *seq;
                EsitoVista::Applicato
            }
            _ => EsitoVista::Ignorato,
        }
    }
}

#[cfg(test)]
mod test {
    use super::*;
    use crate::protocollo::{PedinaWire, SnapshotWire};

    fn snapshot_vuoto() -> SnapshotWire {
        SnapshotWire {
            nome_campagna: "Prova".into(),
            mappa: "taverna".into(),
            piano: 0,
            pedine: vec![],
            porte: vec![],
            celle_rivelate: vec![],
            round: 1,
            turno_di: None,
            vista_abilitata: true,
        }
    }

    #[test]
    fn sequenze_gap_e_risync() {
        let mut vista = VistaGiocatore::nuova();
        // Delta senza snapshot: gap.
        let delta = Messaggio::Delta {
            seq: 1,
            delta: Delta::Turno {
                round: 2,
                turno_di: None,
            },
        };
        assert!(matches!(vista.applica(&delta), EsitoVista::Gap { .. }));
        let snap = Messaggio::Snapshot {
            seq: 5,
            snapshot: snapshot_vuoto(),
        };
        assert_eq!(vista.applica(&snap), EsitoVista::Applicato);
        assert_eq!(vista.applica(&snap), EsitoVista::Duplicato);
        // Buco: seq 7 senza 6.
        let buco = Messaggio::Delta {
            seq: 7,
            delta: Delta::Turno {
                round: 3,
                turno_di: None,
            },
        };
        assert_eq!(
            vista.applica(&buco),
            EsitoVista::Gap {
                atteso: 6,
                ricevuto: 7
            }
        );
        // Delta in sequenza con pedina nuova.
        let pedina = PedinaWire {
            id: "eroe-1".into(),
            nome: "Aria".into(),
            personaggio: true,
            x: 2.0,
            y: 3.0,
            rotazione: 0.0,
            scala: 1.0,
            condizioni: vec![],
            fascia_salute: None,
            pv_esatti: Some((14, 20)),
            propria: true,
        };
        let delta = Messaggio::Delta {
            seq: 6,
            delta: Delta::PedinaAggiornata { pedina },
        };
        assert_eq!(vista.applica(&delta), EsitoVista::Applicato);
        assert_eq!(vista.snapshot.unwrap().pedine.len(), 1);
    }
}
