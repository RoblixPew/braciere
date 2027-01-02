//! Motore sessione lato DM: l'unica autorità. Il relay trasporta, il
//! motore decide — permessi negati di default, validazione in
//! `braciere-core`, snapshot sanificati per whitelist, scheda Partita
//! (approva/spettatore/banna/espelli), tetto 12, rate limit, sequenze
//! per destinatario e risync, riconnessione con token (hash a riposo).
//!
//! Macchina a stati host (requisito dal bug 4.3.0 «sessione forse
//! chiusa», `docs/debug/sessione-desktop-diretta-5.0.md`): un solo
//! proprietario, stati `Chiusa/Avvio/Attiva/Degradata/Chiusura/Recupero`,
//! epoch di generazione, codice/QR esposti solo con host vivo, stato
//! salvato al riavvio = solo storico (`Chiusa`, nessun codice esposto).

use std::collections::{HashMap, HashSet};

use braciere_core::dadi::analizza_formula;
use braciere_core::permessi::{
    valida_azione, AzioneGiocatore, ContestoAzione, LimitatoreFrequenza, MotivoRifiuto,
    PermessiGiocatore, RuoloSessione, MAX_GIOCATORI,
};
use braciere_core::snapshot::{StatoDm, TipoPedinaSnapshot};

use crate::crypto::{genera_token, hash_token};
use crate::protocollo::{
    negozia, snapshot_wire, AzionePartita, Delta, Messaggio, PartecipanteWire, PermessiWire,
    PersonaggioDisponibile, PortaWire, RuoloWire, MAX_NOME, MAX_TESTO_CHAT,
};

/// Soglie battito host (specchio JS session-core): ack oltre 30 s
/// Degradata, oltre 90 s Recupero, oltre 180 s scadenza dura Chiusa
/// con pulizia. Mai limbo «forse chiusa» permanente.
pub const BATTITO_DEGRADATA_MS: u64 = 30_000;
pub const BATTITO_RECUPERO_MS: u64 = 90_000;
pub const BATTITO_SCADENZA_MS: u64 = 180_000;

/// Stato dell'host sessione (mai «forse chiusa»: o vivo con età ack
/// dichiarata, o chiuso/recupero con azione raggiungibile).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StatoSessione {
    Chiusa,
    Avvio,
    Attiva,
    /// Host lento a rispondere: invito visibile con avviso.
    Degradata,
    Chiusura,
    /// Host non raggiungibile oltre soglia: recupero esplicito,
    /// invito non valido, «Avvia sessione» raggiungibile.
    Recupero,
}

impl StatoSessione {
    /// Codice/QR/link esponibili solo con host vivo.
    pub fn invito_valido(self) -> bool {
        matches!(self, StatoSessione::Attiva | StatoSessione::Degradata)
    }
    pub fn nome(self) -> &'static str {
        match self {
            StatoSessione::Chiusa => "Chiusa",
            StatoSessione::Avvio => "Avvio…",
            StatoSessione::Attiva => "Attiva",
            StatoSessione::Degradata => "Degradata (host lento a rispondere)",
            StatoSessione::Chiusura => "Chiusura…",
            StatoSessione::Recupero => "Host non raggiungibile — recupero",
        }
    }
    /// Nome corto stabile per ponte/UI (`chiusa`, `avvio`, …).
    pub fn nome_corto(self) -> &'static str {
        match self {
            StatoSessione::Chiusa => "chiusa",
            StatoSessione::Avvio => "avvio",
            StatoSessione::Attiva => "attiva",
            StatoSessione::Degradata => "degradata",
            StatoSessione::Chiusura => "chiusura",
            StatoSessione::Recupero => "recupero",
        }
    }
    pub fn da_nome_corto(nome: &str) -> Option<Self> {
        match nome {
            "chiusa" => Some(StatoSessione::Chiusa),
            "avvio" => Some(StatoSessione::Avvio),
            "attiva" => Some(StatoSessione::Attiva),
            "degradata" => Some(StatoSessione::Degradata),
            "chiusura" => Some(StatoSessione::Chiusura),
            "recupero" => Some(StatoSessione::Recupero),
            _ => None,
        }
    }
}

/// Esito della derivazione stato host unico.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct DerivazioneHost {
    pub stato: StatoSessione,
    pub invito_valido: bool,
    pub avvia_abilitato: bool,
    /// Il record persistito va rimosso (scadenza dura/ack chiuso).
    pub pulizia: bool,
}

/// Derivazione pura dello stato sessione unico da ack/età: la stessa
/// regola in Rust (qui, via ponte `net.host.deriva`) e nel fallback
/// JS `derivaStatoHost`. `locale` = host in questa finestra;
/// `ack` = (stato dichiarato, età ms) dell'host remoto;
/// `sonda_in_corso`/`sonda_fallita` = verifica all'avvio se l'host
/// salvato è vivo (un record persistito da solo non lo prova: kill
/// del processo → riapertura Recupero senza codice, poi Chiusa).
pub fn deriva_stato_host(
    locale: Option<StatoSessione>,
    ack: Option<(StatoSessione, u64)>,
    sonda_in_corso: bool,
    sonda_fallita: bool,
) -> DerivazioneHost {
    fn esito(stato: StatoSessione, pulizia: bool) -> DerivazioneHost {
        DerivazioneHost {
            stato,
            invito_valido: stato.invito_valido(),
            avvia_abilitato: matches!(
                stato,
                StatoSessione::Chiusa | StatoSessione::Degradata | StatoSessione::Recupero
            ),
            pulizia,
        }
    }
    if let Some(stato) = locale {
        if stato != StatoSessione::Chiusa {
            let mut proprio = esito(stato, false);
            proprio.avvia_abilitato = stato == StatoSessione::Recupero;
            return proprio;
        }
    }
    let (ack_stato, eta_ms) = match ack {
        Some(coppia) => coppia,
        None => return esito(StatoSessione::Chiusa, false),
    };
    if matches!(ack_stato, StatoSessione::Chiusa | StatoSessione::Chiusura) {
        return esito(StatoSessione::Chiusa, true);
    }
    if eta_ms > BATTITO_SCADENZA_MS {
        return esito(StatoSessione::Chiusa, true);
    }
    if sonda_fallita {
        return esito(StatoSessione::Chiusa, true);
    }
    if sonda_in_corso {
        return esito(StatoSessione::Recupero, false);
    }
    if eta_ms > BATTITO_RECUPERO_MS {
        return esito(StatoSessione::Recupero, false);
    }
    if eta_ms > BATTITO_DEGRADATA_MS {
        return esito(StatoSessione::Degradata, false);
    }
    esito(
        if ack_stato == StatoSessione::Recupero {
            StatoSessione::Degradata
        } else {
            ack_stato
        },
        false,
    )
}

/// Porta nello stato DM (può essere segreta: non esce finché non rivelata).
#[derive(Debug, Clone, PartialEq)]
pub struct PortaDm {
    pub id: String,
    pub x: f32,
    pub y: f32,
    pub aperta: bool,
    pub segreta: bool,
}

/// Configurazione motore (tetti e limiti dichiarati).
#[derive(Debug, Clone)]
pub struct ConfigSessione {
    pub max_giocatori: usize,
    pub limite_quadretti: Option<u32>,
    /// Messaggi ammessi per finestra, per peer.
    pub rate_max: u32,
    pub rate_finestra_ms: u64,
    /// Violazioni rate limit prima della disconnessione forzata.
    pub max_violazioni: u32,
}

impl Default for ConfigSessione {
    fn default() -> Self {
        ConfigSessione {
            max_giocatori: MAX_GIOCATORI,
            limite_quadretti: None,
            rate_max: 60,
            rate_finestra_ms: 10_000,
            max_violazioni: 5,
        }
    }
}

/// Destinatario di un messaggio in uscita dal motore.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Destinatario {
    Peer(u32),
    /// Tutti i peer che ricevono snapshot (giocatori + spettatori).
    Approvati,
}

/// Uscita del motore: messaggio + eventuale chiusura trasporto (ban,
/// espulsione, abuso). Il trasporto esegue, il motore decide.
#[derive(Debug, Clone, PartialEq)]
pub struct Uscita {
    pub a: Destinatario,
    pub messaggio: Messaggio,
    pub chiudi_connessione: bool,
}

impl Uscita {
    fn a(peer: u32, messaggio: Messaggio) -> Self {
        Uscita {
            a: Destinatario::Peer(peer),
            messaggio,
            chiudi_connessione: false,
        }
    }
    fn chiudi(peer: u32, messaggio: Messaggio) -> Self {
        Uscita {
            a: Destinatario::Peer(peer),
            messaggio,
            chiudi_connessione: true,
        }
    }
}

#[derive(Debug)]
struct Partecipante {
    nome: String,
    personaggio_id: Option<String>,
    ruolo: RuoloSessione,
    permessi: PermessiGiocatore,
    connesso: bool,
    limitatore: LimitatoreFrequenza,
    violazioni: u32,
    seq: u64,
    tiro_in_attesa: Option<(String, Option<String>)>,
}

/// Diagnostica sanificata: conteggi e stato, MAI chat, nomi segreti,
/// chiavi, codici o contenuti di campagna. Copiabile per supporto.
#[derive(Debug, Clone, PartialEq)]
pub struct Diagnostica {
    pub stato: StatoSessione,
    pub epoch: u64,
    pub partecipanti: usize,
    pub in_attesa: usize,
    pub messaggi_accettati: u64,
    pub messaggi_rifiutati: u64,
    pub ultimo_ack_eta_ms: Option<u64>,
}

impl Diagnostica {
    pub fn testo(&self) -> String {
        format!(
            "Braciere 5.0 sessione: stato={} epoch={} partecipanti={} in_attesa={} \
             accettati={} rifiutati={} ultimo_ack_ms={}",
            self.stato.nome(),
            self.epoch,
            self.partecipanti,
            self.in_attesa,
            self.messaggi_accettati,
            self.messaggi_rifiutati,
            self.ultimo_ack_eta_ms
                .map(|v| v.to_string())
                .unwrap_or_else(|| "mai".into())
        )
    }
}

/// Motore DM. Convenzione personaggi: `PedinaDm.proprietario ==
/// Some(id personaggio)` e l'id personaggio è l'id della pedina.
pub struct SessioneDm {
    pub stato_dm: StatoDm,
    pub porte: Vec<PortaDm>,
    pub celle_rivelate: HashSet<(i32, i32)>,
    config: ConfigSessione,
    partecipanti: HashMap<u32, Partecipante>,
    /// hash token -> peer corrente (riconnessione).
    token_a_peer: HashMap<String, u32>,
    /// hash token bannati: il rientro con quel token è rifiutato.
    token_bannati: HashSet<String>,
    stato: StatoSessione,
    epoch: u64,
    ultimo_ack_ms: Option<u64>,
    accettati: u64,
    rifiutati: u64,
}

impl SessioneDm {
    /// Nuovo motore in stato `Chiusa`: al riavvio lo stato salvato è
    /// solo storico, nessun codice esposto (regressione 4.3.0).
    pub fn nuova(stato_dm: StatoDm, config: ConfigSessione) -> Self {
        SessioneDm {
            stato_dm,
            porte: Vec::new(),
            celle_rivelate: HashSet::new(),
            config,
            partecipanti: HashMap::new(),
            token_a_peer: HashMap::new(),
            token_bannati: HashSet::new(),
            stato: StatoSessione::Chiusa,
            epoch: 0,
            ultimo_ack_ms: None,
            accettati: 0,
            rifiutati: 0,
        }
    }

    pub fn stato(&self) -> StatoSessione {
        self.stato
    }
    pub fn epoch(&self) -> u64 {
        self.epoch
    }

    /// Avvio: nuova generazione (epoch+1), ack di generazioni vecchie
    /// ignorati da `ack_host`.
    pub fn avvia(&mut self) {
        self.epoch += 1;
        self.stato = StatoSessione::Avvio;
        self.ultimo_ack_ms = None;
    }

    /// Il trasporto conferma il collegamento al relay (host vivo).
    pub fn trasporto_connesso(&mut self, epoch: u64, ora_ms: u64) {
        if epoch == self.epoch && self.stato == StatoSessione::Avvio {
            self.stato = StatoSessione::Attiva;
            self.ultimo_ack_ms = Some(ora_ms);
        }
    }

    /// Battito host: aggiorna l'età ack dichiarata in UI. Ack di
    /// generazioni vecchie o di una sessione già chiusa (scadenza
    /// dura) sono ignorati: non resuscitano un codice morto.
    pub fn ack_host(&mut self, epoch: u64, ora_ms: u64) {
        if epoch != self.epoch {
            return;
        }
        if matches!(
            self.stato,
            StatoSessione::Chiusa | StatoSessione::Chiusura
        ) {
            return;
        }
        self.ultimo_ack_ms = Some(ora_ms);
        if matches!(
            self.stato,
            StatoSessione::Avvio | StatoSessione::Degradata | StatoSessione::Recupero
        ) {
            self.stato = StatoSessione::Attiva;
        }
    }

    /// Scadenza dura del battito: oltre 30 s Degradata, oltre 90 s
    /// Recupero, oltre 180 s Chiusa con pulizia dei partecipanti
    /// fantasma (mai limbo «forse chiusa» permanente, nessun codice
    /// esposto, «Avvia» di nuovo raggiungibile con epoch nuovo).
    pub fn controlla_battito(&mut self, ora_ms: u64) {
        if !matches!(
            self.stato,
            StatoSessione::Attiva | StatoSessione::Degradata | StatoSessione::Recupero
        ) {
            return;
        }
        let eta = match self.ultimo_ack_ms {
            Some(t) => ora_ms.saturating_sub(t),
            None => u64::MAX,
        };
        self.stato = if eta > BATTITO_SCADENZA_MS {
            self.partecipanti.clear();
            self.token_a_peer.clear();
            StatoSessione::Chiusa
        } else if eta > BATTITO_RECUPERO_MS {
            StatoSessione::Recupero
        } else if eta > BATTITO_DEGRADATA_MS {
            StatoSessione::Degradata
        } else {
            StatoSessione::Attiva
        };
    }

    /// Chiusura pulita: avvisa tutti, torna `Chiusa`, codice non più valido.
    pub fn chiudi(&mut self, motivo: &str) -> Vec<Uscita> {
        self.stato = StatoSessione::Chiusa;
        self.partecipanti
            .keys()
            .copied()
            .map(|peer| {
                Uscita::chiudi(
                    peer,
                    Messaggio::SessioneChiusa {
                        motivo: motivo.to_string(),
                    },
                )
            })
            .collect()
    }

    pub fn diagnostica(&self, ora_ms: u64) -> Diagnostica {
        Diagnostica {
            stato: self.stato,
            epoch: self.epoch,
            partecipanti: self.partecipanti.len(),
            in_attesa: self
                .partecipanti
                .values()
                .filter(|p| p.ruolo == RuoloSessione::InAttesa)
                .count(),
            messaggi_accettati: self.accettati,
            messaggi_rifiutati: self.rifiutati,
            ultimo_ack_eta_ms: self.ultimo_ack_ms.map(|t| ora_ms.saturating_sub(t)),
        }
    }

    fn personaggi_disponibili(&self) -> Vec<PersonaggioDisponibile> {
        self.stato_dm
            .pedine
            .iter()
            .filter(|p| p.tipo == TipoPedinaSnapshot::Personaggio)
            .map(|p| PersonaggioDisponibile {
                occupato: self.partecipanti.values().any(|x| {
                    x.personaggio_id.as_deref() == Some(p.id.as_str()) && x.ruolo.riceve_snapshot()
                }),
                id: p.id.clone(),
                nome: p.nome.clone(),
            })
            .collect()
    }

    fn porte_visibili(&self) -> Vec<PortaWire> {
        self.porte
            .iter()
            .filter(|p| !p.segreta)
            .map(|p| PortaWire {
                id: p.id.clone(),
                x: p.x,
                y: p.y,
                aperta: p.aperta,
            })
            .collect()
    }

    fn snapshot_per(&mut self, peer: u32) -> Option<Messaggio> {
        let partecipante = self.partecipanti.get_mut(&peer)?;
        if !partecipante.ruolo.riceve_snapshot() {
            return None;
        }
        partecipante.seq += 1;
        let seq = partecipante.seq;
        let personaggio = partecipante.personaggio_id.clone().unwrap_or_default();
        let mut celle: Vec<(i32, i32)> = self.celle_rivelate.iter().copied().collect();
        celle.sort_unstable();
        Some(Messaggio::Snapshot {
            seq,
            snapshot: snapshot_wire(&self.stato_dm, &personaggio, self.porte_visibili(), celle),
        })
    }

    fn delta_per(&mut self, peer: u32, delta: Delta) -> Option<Uscita> {
        let partecipante = self.partecipanti.get_mut(&peer)?;
        if !partecipante.ruolo.riceve_snapshot() || !partecipante.connesso {
            return None;
        }
        partecipante.seq += 1;
        let seq = partecipante.seq;
        Some(Uscita::a(peer, Messaggio::Delta { seq, delta }))
    }

    /// Delta a tutti gli approvati, con pedina sanificata per destinatario.
    fn delta_pedina_a_tutti(&mut self, pedina_id: &str) -> Vec<Uscita> {
        let peer_ids: Vec<u32> = self.partecipanti.keys().copied().collect();
        let mut uscite = Vec::new();
        for peer in peer_ids {
            let personaggio = match self.partecipanti.get(&peer) {
                Some(p) if p.ruolo.riceve_snapshot() && p.connesso => {
                    p.personaggio_id.clone().unwrap_or_default()
                }
                _ => continue,
            };
            let snap = snapshot_wire(&self.stato_dm, &personaggio, Vec::new(), Vec::new());
            match snap.pedine.into_iter().find(|p| p.id == pedina_id) {
                Some(pedina) => {
                    if let Some(u) = self.delta_per(peer, Delta::PedinaAggiornata { pedina }) {
                        uscite.push(u);
                    }
                }
                None => {
                    // Nascosta/sotto nebbia/altro piano: per questo
                    // giocatore la pedina non esiste più.
                    if let Some(u) = self.delta_per(
                        peer,
                        Delta::PedinaRimossa {
                            id: pedina_id.to_string(),
                        },
                    ) {
                        uscite.push(u);
                    }
                }
            }
        }
        uscite
    }

    fn delta_semplice_a_tutti(&mut self, delta: Delta) -> Vec<Uscita> {
        let peer_ids: Vec<u32> = self.partecipanti.keys().copied().collect();
        peer_ids
            .into_iter()
            .filter_map(|peer| self.delta_per(peer, delta.clone()))
            .collect()
    }

    /// Lista scheda Partita per la UI DM.
    pub fn partita(&self) -> Vec<PartecipanteWire> {
        let mut lista: Vec<PartecipanteWire> = self
            .partecipanti
            .iter()
            .map(|(peer, p)| PartecipanteWire {
                peer_id: *peer,
                nome: p.nome.clone(),
                personaggio: p.personaggio_id.clone(),
                ruolo: p.ruolo.into(),
                permessi: p.permessi.into(),
                connesso: p.connesso,
            })
            .collect();
        lista.sort_by_key(|p| p.peer_id);
        lista
    }

    fn errore(&mut self, peer: u32, codice: &str, messaggio: &str) -> Vec<Uscita> {
        self.rifiutati += 1;
        vec![Uscita::a(
            peer,
            Messaggio::Errore {
                codice: codice.to_string(),
                messaggio: messaggio.to_string(),
            },
        )]
    }

    /// Peer disconnesso dal trasporto: resta in Partita come non connesso
    /// (riconnessione con token), niente snapshot finché non rientra.
    pub fn peer_disconnesso(&mut self, peer: u32) {
        if let Some(p) = self.partecipanti.get_mut(&peer) {
            p.connesso = false;
        }
    }

    /// Gestisce un messaggio giocatore. `ora_ms` monotono (rate limit).
    pub fn gestisci(&mut self, peer: u32, messaggio: Messaggio, ora_ms: u64) -> Vec<Uscita> {
        // Rate limit per peer (anche prima del join: peer sconosciuto ha
        // un limitatore temporaneo registrato al primo messaggio).
        let config = self.config.clone();
        let partecipante = self
            .partecipanti
            .entry(peer)
            .or_insert_with(|| Partecipante {
                nome: String::new(),
                personaggio_id: None,
                ruolo: RuoloSessione::InAttesa,
                permessi: PermessiGiocatore::negati(),
                connesso: true,
                limitatore: LimitatoreFrequenza::nuovo(config.rate_max, config.rate_finestra_ms),
                violazioni: 0,
                seq: 0,
                tiro_in_attesa: None,
            });
        partecipante.connesso = true;
        if !partecipante.limitatore.consenti(ora_ms) {
            partecipante.violazioni += 1;
            let chiudi = partecipante.violazioni >= self.config.max_violazioni;
            self.rifiutati += 1;
            let msg = Messaggio::Errore {
                codice: "rate_limit".into(),
                messaggio: "troppi messaggi: rallenta".into(),
            };
            return vec![if chiudi {
                Uscita::chiudi(peer, msg)
            } else {
                Uscita::a(peer, msg)
            }];
        }

        match messaggio {
            Messaggio::Hello {
                protocollo,
                protocollo_min,
                capacita,
                ..
            } => match negozia(protocollo, protocollo_min, &capacita) {
                Ok((versione, attive)) => {
                    self.accettati += 1;
                    vec![
                        Uscita::a(
                            peer,
                            Messaggio::Benvenuto {
                                protocollo: versione,
                                capacita: attive,
                                peer_id: peer,
                            },
                        ),
                        Uscita::a(
                            peer,
                            Messaggio::PersonaggiDisponibili {
                                personaggi: self.personaggi_disponibili(),
                            },
                        ),
                    ]
                }
                Err(motivo) => vec![Uscita::chiudi(peer, Messaggio::Rifiutato { motivo })],
            },
            Messaggio::Join {
                nome,
                personaggio_id,
                token,
            } => self.gestisci_join(peer, nome, personaggio_id, token),
            Messaggio::Chat { testo, .. } => self.gestisci_chat(peer, testo, None),
            Messaggio::Sussurro { a, testo, .. } => self.gestisci_chat(peer, testo, Some(a)),
            Messaggio::PingMappa { x, y, .. } => self.gestisci_ping(peer, x, y),
            Messaggio::AzioneMovimento { pedina_id, x, y } => {
                self.gestisci_movimento(peer, &pedina_id, x, y)
            }
            Messaggio::AzioneBersaglio { pedina_id } => self.gestisci_bersaglio(peer, &pedina_id),
            Messaggio::RichiestaTiro { formula, nome } => {
                self.gestisci_richiesta_tiro(peer, formula, nome)
            }
            Messaggio::RisyncRichiesta { .. } => match self.snapshot_per(peer) {
                Some(snapshot) => {
                    self.accettati += 1;
                    vec![Uscita::a(peer, snapshot)]
                }
                None => self.errore(peer, "non_approvato", "in attesa di approvazione del DM"),
            },
            Messaggio::DiagnosticaPong { .. } => {
                self.accettati += 1;
                Vec::new()
            }
            _ => self.errore(
                peer,
                "messaggio_non_valido",
                "messaggio non atteso da un giocatore",
            ),
        }
    }

    fn gestisci_join(
        &mut self,
        peer: u32,
        nome: String,
        personaggio_id: String,
        token: Option<String>,
    ) -> Vec<Uscita> {
        let nome = nome.trim().chars().take(MAX_NOME).collect::<String>();
        if nome.is_empty() {
            return self.errore(peer, "nome_vuoto", "scegli un nome");
        }
        // Riconnessione: token valido ripristina ruolo/permessi/personaggio.
        if let Some(token) = &token {
            let hash = hash_token(token);
            if self.token_bannati.contains(&hash) {
                return vec![Uscita::chiudi(
                    peer,
                    Messaggio::Bannato {
                        motivo: "sei stato bannato da questa sessione".into(),
                    },
                )];
            }
            if let Some(&vecchio_peer) = self.token_a_peer.get(&hash) {
                if vecchio_peer != peer {
                    if let Some(mut record) = self.partecipanti.remove(&vecchio_peer) {
                        record.connesso = true;
                        record.seq = 0;
                        let ruolo = record.ruolo;
                        let permessi = record.permessi;
                        self.partecipanti.insert(peer, record);
                        self.token_a_peer.insert(hash, peer);
                        self.accettati += 1;
                        let mut uscite = vec![Uscita::a(
                            peer,
                            Messaggio::Approvato {
                                ruolo: ruolo.into(),
                                permessi: permessi.into(),
                                token_riconnessione: token.clone(),
                            },
                        )];
                        if let Some(snapshot) = self.snapshot_per(peer) {
                            uscite.push(Uscita::a(peer, snapshot));
                        }
                        return uscite;
                    }
                }
            }
        }
        // Nuovo ingresso: personaggio esistente e libero, tetto 12.
        let disponibili = self.personaggi_disponibili();
        match disponibili.iter().find(|p| p.id == personaggio_id) {
            None => {
                return self.errore(peer, "personaggio_invalido", "personaggio non disponibile")
            }
            Some(p) if p.occupato => {
                return self.errore(peer, "personaggio_occupato", "personaggio già scelto")
            }
            _ => {}
        }
        let presenti = self
            .partecipanti
            .values()
            .filter(|p| p.ruolo != RuoloSessione::Bannato && !p.nome.is_empty())
            .count();
        let gia_presente = self
            .partecipanti
            .get(&peer)
            .map(|p| !p.nome.is_empty())
            .unwrap_or(false);
        if !gia_presente && presenti >= self.config.max_giocatori {
            return vec![Uscita::chiudi(
                peer,
                Messaggio::Rifiutato {
                    motivo: format!("sessione piena (max {})", self.config.max_giocatori),
                },
            )];
        }
        if let Some(p) = self.partecipanti.get_mut(&peer) {
            p.nome = nome;
            p.personaggio_id = Some(personaggio_id);
            p.ruolo = RuoloSessione::InAttesa;
            p.permessi = PermessiGiocatore::negati();
        }
        self.accettati += 1;
        vec![Uscita::a(
            peer,
            Messaggio::InAttesa {
                motivo: "in attesa di approvazione del DM".into(),
            },
        )]
    }

    fn gestisci_chat(
        &mut self,
        peer: u32,
        testo: String,
        sussurro_a: Option<Option<String>>,
    ) -> Vec<Uscita> {
        let (nome, permessi, ruolo) = match self.partecipanti.get(&peer) {
            Some(p) => (p.nome.clone(), p.permessi, p.ruolo),
            None => return Vec::new(),
        };
        if !ruolo.puo_agire()
            || valida_azione(&permessi, AzioneGiocatore::Chat, &ContestoAzione::default()).is_err()
        {
            return self.errore(peer, "permesso_negato", "chat non concessa dal DM");
        }
        let testo: String = testo.trim().chars().take(MAX_TESTO_CHAT).collect();
        if testo.is_empty() {
            return Vec::new();
        }
        self.accettati += 1;
        match sussurro_a {
            // Chat pubblica: a tutti gli approvati (il DM la vede in UI
            // tramite il trasporto locale, non serve un'uscita).
            None => vec![Uscita {
                a: Destinatario::Approvati,
                messaggio: Messaggio::Chat {
                    da: Some(nome),
                    testo,
                },
                chiudi_connessione: false,
            }],
            // Sussurro al DM: nessuna uscita rete, lo consegna la UI DM.
            Some(None) => Vec::new(),
            // Sussurro a un giocatore: instradato dal DM, mai peer-to-peer.
            Some(Some(destinatario)) => {
                let target = self
                    .partecipanti
                    .iter()
                    .find(|(_, p)| p.nome == destinatario && p.ruolo.riceve_snapshot())
                    .map(|(id, _)| *id);
                match target {
                    Some(id) => vec![Uscita::a(
                        id,
                        Messaggio::Sussurro {
                            da: Some(nome),
                            a: Some(destinatario),
                            testo,
                        },
                    )],
                    None => self.errore(peer, "destinatario_assente", "giocatore non trovato"),
                }
            }
        }
    }

    fn gestisci_ping(&mut self, peer: u32, x: f32, y: f32) -> Vec<Uscita> {
        let (nome, permessi, ruolo) = match self.partecipanti.get(&peer) {
            Some(p) => (p.nome.clone(), p.permessi, p.ruolo),
            None => return Vec::new(),
        };
        if !ruolo.puo_agire()
            || valida_azione(&permessi, AzioneGiocatore::Ping, &ContestoAzione::default()).is_err()
        {
            return self.errore(peer, "permesso_negato", "ping non concesso dal DM");
        }
        // Mai sotto nebbia: se la nebbia è attiva, la cella deve essere rivelata.
        if !self.celle_rivelate.is_empty()
            && !self
                .celle_rivelate
                .contains(&(x.floor() as i32, y.floor() as i32))
        {
            return self.errore(peer, "sotto_nebbia", "ping sotto la nebbia di guerra");
        }
        self.accettati += 1;
        vec![Uscita {
            a: Destinatario::Approvati,
            messaggio: Messaggio::PingMappa {
                da: Some(nome),
                x,
                y,
            },
            chiudi_connessione: false,
        }]
    }

    fn motivo_testo(motivo: MotivoRifiuto) -> &'static str {
        match motivo {
            MotivoRifiuto::PermessoNegato => "permesso non concesso dal DM",
            MotivoRifiuto::PedinaNonPropria => "puoi muovere solo la tua pedina",
            MotivoRifiuto::OltreLimiteQuadretti => "oltre il limite di quadretti del DM",
            MotivoRifiuto::BersaglioNonVisibile => "bersaglio non visibile",
        }
    }

    fn gestisci_movimento(&mut self, peer: u32, pedina_id: &str, x: f32, y: f32) -> Vec<Uscita> {
        let (permessi, ruolo, personaggio) = match self.partecipanti.get(&peer) {
            Some(p) => (p.permessi, p.ruolo, p.personaggio_id.clone()),
            None => return Vec::new(),
        };
        let pedina = match self.stato_dm.pedine.iter().find(|p| p.id == pedina_id) {
            Some(p) => p.clone(),
            None => return self.errore(peer, "pedina_assente", "pedina non trovata"),
        };
        let distanza = ((x - pedina.x).powi(2) + (y - pedina.y).powi(2)).sqrt();
        let contesto = ContestoAzione {
            distanza_quadretti: distanza.ceil() as u32,
            limite_quadretti: self.config.limite_quadretti,
            bersaglio_visibile: false,
            pedina_propria: personaggio.as_deref() == Some(pedina_id)
                || pedina.proprietario == personaggio,
        };
        if !ruolo.puo_agire() {
            return vec![Uscita::a(
                peer,
                Messaggio::EsitoAzione {
                    ok: false,
                    motivo: Some("non sei un giocatore approvato".into()),
                },
            )];
        }
        if let Err(motivo) = valida_azione(&permessi, AzioneGiocatore::MuoviPedina, &contesto) {
            self.rifiutati += 1;
            return vec![Uscita::a(
                peer,
                Messaggio::EsitoAzione {
                    ok: false,
                    motivo: Some(Self::motivo_testo(motivo).into()),
                },
            )];
        }
        if let Some(p) = self.stato_dm.pedine.iter_mut().find(|p| p.id == pedina_id) {
            p.x = x;
            p.y = y;
        }
        self.accettati += 1;
        let mut uscite = vec![Uscita::a(
            peer,
            Messaggio::EsitoAzione {
                ok: true,
                motivo: None,
            },
        )];
        uscite.extend(self.delta_pedina_a_tutti(pedina_id));
        uscite
    }

    fn gestisci_bersaglio(&mut self, peer: u32, pedina_id: &str) -> Vec<Uscita> {
        let (permessi, ruolo, personaggio) = match self.partecipanti.get(&peer) {
            Some(p) => (p.permessi, p.ruolo, p.personaggio_id.clone()),
            None => return Vec::new(),
        };
        // Visibile = presente nello snapshot sanificato di questo giocatore.
        let snap = snapshot_wire(
            &self.stato_dm,
            personaggio.as_deref().unwrap_or_default(),
            Vec::new(),
            Vec::new(),
        );
        let contesto = ContestoAzione {
            bersaglio_visibile: snap.pedine.iter().any(|p| p.id == pedina_id),
            ..ContestoAzione::default()
        };
        if !ruolo.puo_agire() {
            return vec![Uscita::a(
                peer,
                Messaggio::EsitoAzione {
                    ok: false,
                    motivo: Some("non sei un giocatore approvato".into()),
                },
            )];
        }
        match valida_azione(&permessi, AzioneGiocatore::ScegliBersaglio, &contesto) {
            Ok(()) => {
                self.accettati += 1;
                vec![Uscita::a(
                    peer,
                    Messaggio::EsitoAzione {
                        ok: true,
                        motivo: None,
                    },
                )]
            }
            Err(motivo) => {
                self.rifiutati += 1;
                vec![Uscita::a(
                    peer,
                    Messaggio::EsitoAzione {
                        ok: false,
                        motivo: Some(Self::motivo_testo(motivo).into()),
                    },
                )]
            }
        }
    }

    fn gestisci_richiesta_tiro(
        &mut self,
        peer: u32,
        formula: String,
        nome: Option<String>,
    ) -> Vec<Uscita> {
        let (permessi, ruolo) = match self.partecipanti.get(&peer) {
            Some(p) => (p.permessi, p.ruolo),
            None => return Vec::new(),
        };
        if !ruolo.puo_agire()
            || valida_azione(
                &permessi,
                AzioneGiocatore::TiraDadi,
                &ContestoAzione::default(),
            )
            .is_err()
        {
            return self.errore(peer, "permesso_negato", "dadi non concessi dal DM");
        }
        if analizza_formula(&formula).is_err() {
            return self.errore(peer, "formula_invalida", "formula dadi non valida");
        }
        if let Some(p) = self.partecipanti.get_mut(&peer) {
            p.tiro_in_attesa = Some((formula, nome));
        }
        self.accettati += 1;
        vec![Uscita::a(
            peer,
            Messaggio::EsitoAzione {
                ok: true,
                motivo: Some("tiro autorizzato: lancia i dadi".into()),
            },
        )]
    }

    /// Registra le facce lette a dado fermo (fisica) per la richiesta in
    /// attesa di `peer`: valuta con le regole core e diffonde l'esito.
    /// Nessun risultato pre-deciso qui: le facce arrivano dalla fisica.
    pub fn registra_tiro(&mut self, peer: u32, facce: Vec<u32>) -> Vec<Uscita> {
        let (nome, attesa) = match self.partecipanti.get_mut(&peer) {
            Some(p) => (p.nome.clone(), p.tiro_in_attesa.take()),
            None => return Vec::new(),
        };
        let (formula_testo, nome_tiro) = match attesa {
            Some(v) => v,
            None => return self.errore(peer, "nessun_tiro", "nessun tiro autorizzato in attesa"),
        };
        let formula = match analizza_formula(&formula_testo) {
            Ok(f) => f,
            Err(_) => return self.errore(peer, "formula_invalida", "formula dadi non valida"),
        };
        match formula.valuta(&facce) {
            Ok(esito) => vec![Uscita {
                a: Destinatario::Approvati,
                messaggio: Messaggio::EsitoTiro {
                    da: nome,
                    formula: formula_testo,
                    facce,
                    totale: esito.totale,
                    nome: nome_tiro,
                },
                chiudi_connessione: false,
            }],
            Err(_) => self.errore(
                peer,
                "facce_incoerenti",
                "facce non coerenti con la formula",
            ),
        }
    }

    // --- Comandi DM locali (scheda Partita, permessi, mondo) ---

    /// Azione scheda Partita del DM su un partecipante.
    pub fn controllo_partita(&mut self, peer: u32, azione: AzionePartita) -> Vec<Uscita> {
        match azione {
            AzionePartita::Approva => self.imposta_ruolo(peer, RuoloSessione::Giocatore),
            AzionePartita::Spettatore => self.imposta_ruolo(peer, RuoloSessione::Spettatore),
            AzionePartita::Espelli => {
                self.partecipanti.remove(&peer);
                self.token_a_peer.retain(|_, p| *p != peer);
                vec![Uscita::chiudi(
                    peer,
                    Messaggio::Espulso {
                        motivo: "espulso dal DM (puoi rientrare se il DM lo consente)".into(),
                    },
                )]
            }
            AzionePartita::Banna => {
                // Banna anche il token: il rientro con quel token è rifiutato.
                let hash: Vec<String> = self
                    .token_a_peer
                    .iter()
                    .filter(|(_, p)| **p == peer)
                    .map(|(h, _)| h.clone())
                    .collect();
                for h in hash {
                    self.token_bannati.insert(h.clone());
                    self.token_a_peer.remove(&h);
                }
                if let Some(p) = self.partecipanti.get_mut(&peer) {
                    p.ruolo = RuoloSessione::Bannato;
                    p.permessi = PermessiGiocatore::negati();
                    p.connesso = false;
                }
                vec![Uscita::chiudi(
                    peer,
                    Messaggio::Bannato {
                        motivo: "bannato dal DM".into(),
                    },
                )]
            }
        }
    }

    fn imposta_ruolo(&mut self, peer: u32, ruolo: RuoloSessione) -> Vec<Uscita> {
        let token = match genera_token() {
            Ok(t) => t,
            Err(e) => return self.errore(peer, "entropia", &e),
        };
        let permessi = match self.partecipanti.get_mut(&peer) {
            Some(p) => {
                p.ruolo = ruolo;
                if ruolo == RuoloSessione::Spettatore {
                    // Spettatore: permessi forzati negati sempre.
                    p.permessi = PermessiGiocatore::negati();
                }
                p.permessi
            }
            None => return Vec::new(),
        };
        self.token_a_peer.retain(|_, p| *p != peer);
        self.token_a_peer.insert(hash_token(&token), peer);
        let mut uscite = vec![Uscita::a(
            peer,
            Messaggio::Approvato {
                ruolo: RuoloWire::from(ruolo),
                permessi: PermessiWire::from(permessi),
                token_riconnessione: token,
            },
        )];
        if let Some(snapshot) = self.snapshot_per(peer) {
            uscite.push(Uscita::a(peer, snapshot));
        }
        uscite
    }

    /// Il DM concede/revoca permessi (default negati). Spettatore: sempre
    /// negati, la concessione viene ignorata.
    pub fn imposta_permessi(&mut self, peer: u32, permessi: PermessiWire) -> Vec<Uscita> {
        match self.partecipanti.get_mut(&peer) {
            Some(p) if p.ruolo == RuoloSessione::Giocatore => {
                p.permessi = permessi.into();
                vec![Uscita::a(peer, Messaggio::Permessi { permessi })]
            }
            Some(_) => vec![Uscita::a(
                peer,
                Messaggio::Permessi {
                    permessi: PermessiWire::default(),
                },
            )],
            None => Vec::new(),
        }
    }

    /// Movimento pedina deciso dal DM: delta tempo reale sanificato.
    pub fn muovi_pedina_dm(&mut self, pedina_id: &str, x: f32, y: f32) -> Vec<Uscita> {
        if let Some(p) = self.stato_dm.pedine.iter_mut().find(|p| p.id == pedina_id) {
            p.x = x;
            p.y = y;
        }
        self.delta_pedina_a_tutti(pedina_id)
    }

    /// Rivela/nascondi celle nebbia (rivela stanza = elenco celle).
    pub fn imposta_nebbia(&mut self, celle: Vec<(i32, i32)>, rivelata: bool) -> Vec<Uscita> {
        for cella in &celle {
            if rivelata {
                self.celle_rivelate.insert(*cella);
            } else {
                self.celle_rivelate.remove(cella);
            }
        }
        // Le pedine possono entrare/uscire dalla vista: snapshot pieno
        // per ciascuno è la via corretta (niente delta parziali che
        // trapelano posizioni sotto nebbia).
        let peer_ids: Vec<u32> = self.partecipanti.keys().copied().collect();
        let mut uscite = self.delta_semplice_a_tutti(Delta::Nebbia { celle, rivelata });
        for peer in peer_ids {
            if let Some(snapshot) = self.snapshot_per(peer) {
                uscite.push(Uscita::a(peer, snapshot));
            }
        }
        uscite
    }

    /// Apri/chiudi una porta visibile: delta tempo reale.
    pub fn imposta_porta(&mut self, porta_id: &str, aperta: bool) -> Vec<Uscita> {
        let visibile = match self.porte.iter_mut().find(|p| p.id == porta_id) {
            Some(p) => {
                p.aperta = aperta;
                !p.segreta
            }
            None => false,
        };
        if visibile {
            self.delta_semplice_a_tutti(Delta::Porta {
                id: porta_id.to_string(),
                aperta,
            })
        } else {
            Vec::new()
        }
    }

    /// Handout DM a tutti gli approvati o a un singolo peer.
    pub fn handout(
        &mut self,
        a: Option<u32>,
        titolo: String,
        testo: String,
        immagine_ref: Option<String>,
    ) -> Vec<Uscita> {
        let messaggio = Messaggio::Handout {
            titolo,
            testo,
            immagine_ref,
        };
        vec![Uscita {
            a: a.map(Destinatario::Peer).unwrap_or(Destinatario::Approvati),
            messaggio,
            chiudi_connessione: false,
        }]
    }

    /// Chat/sussurro del DM.
    pub fn chat_dm(&mut self, testo: String, sussurro_a: Option<u32>) -> Vec<Uscita> {
        match sussurro_a {
            None => vec![Uscita {
                a: Destinatario::Approvati,
                messaggio: Messaggio::Chat {
                    da: Some("DM".into()),
                    testo,
                },
                chiudi_connessione: false,
            }],
            Some(peer) => vec![Uscita::a(
                peer,
                Messaggio::Sussurro {
                    da: Some("DM".into()),
                    a: None,
                    testo,
                },
            )],
        }
    }

    /// Ping del DM sulla mappa.
    pub fn ping_dm(&mut self, x: f32, y: f32) -> Vec<Uscita> {
        vec![Uscita {
            a: Destinatario::Approvati,
            messaggio: Messaggio::PingMappa {
                da: Some("DM".into()),
                x,
                y,
            },
            chiudi_connessione: false,
        }]
    }
}

#[cfg(test)]
mod test {
    use super::*;
    use braciere_core::snapshot::{PedinaDm, TipoPedinaSnapshot};

    pub fn stato_demo() -> StatoDm {
        let pedina = |id: &str, nome: &str, tipo, proprietario: Option<&str>| PedinaDm {
            id: id.into(),
            nome: nome.into(),
            tipo,
            proprietario: proprietario.map(|s| s.into()),
            mappa: "taverna".into(),
            piano: 0,
            x: 1.0,
            y: 1.0,
            rotazione: 0.0,
            scala: 1.0,
            pv: 14,
            pv_max: 20,
            condizioni: vec![],
            nascosta: false,
            sotto_nebbia: false,
            note_dm: "SEGRETO-NOTA".into(),
            nome_vero: None,
        };
        let mut nascosto = pedina("mostro-1", "Viandante", TipoPedinaSnapshot::Creatura, None);
        nascosto.nascosta = true;
        nascosto.nome_vero = Some("SEGRETO-VAMPIRO".into());
        StatoDm {
            nome_campagna: "La brace spenta".into(),
            mappa_attiva: "taverna".into(),
            piano_attivo: 0,
            pedine: vec![
                pedina(
                    "eroe-1",
                    "Aria",
                    TipoPedinaSnapshot::Personaggio,
                    Some("eroe-1"),
                ),
                pedina(
                    "eroe-2",
                    "Bruno",
                    TipoPedinaSnapshot::Personaggio,
                    Some("eroe-2"),
                ),
                nascosto,
            ],
            diario: vec!["SEGRETO-DIARIO".into()],
            note_dm: "SEGRETO-SESSIONE".into(),
            seme_mappa: 987_654_321,
            round: 1,
            turno_di: Some("eroe-1".into()),
        }
    }

    fn hello() -> Messaggio {
        Messaggio::Hello {
            protocollo: 5,
            protocollo_min: 5,
            capacita: crate::protocollo::Capacita::tutte(),
            app: env!("CARGO_PKG_VERSION").into(),
            ruolo: crate::protocollo::RuoloRichiesto::Giocatore,
        }
    }

    #[test]
    fn macchina_stati_host_niente_forse_chiusa() {
        let mut s = SessioneDm::nuova(stato_demo(), ConfigSessione::default());
        // Riavvio: Chiusa, invito non valido, Avvia raggiungibile.
        assert_eq!(s.stato(), StatoSessione::Chiusa);
        assert!(!s.stato().invito_valido());
        s.avvia();
        assert_eq!(s.stato(), StatoSessione::Avvio);
        assert!(!s.stato().invito_valido());
        let epoch = s.epoch();
        s.trasporto_connesso(epoch, 1_000);
        assert_eq!(s.stato(), StatoSessione::Attiva);
        assert!(s.stato().invito_valido());
        // Ack di generazione vecchia: ignorato.
        s.ack_host(epoch - 1, 500_000);
        s.controlla_battito(40_000);
        assert_eq!(s.stato(), StatoSessione::Degradata);
        assert!(s.stato().invito_valido());
        s.controlla_battito(100_000);
        assert_eq!(s.stato(), StatoSessione::Recupero);
        assert!(!s.stato().invito_valido());
        // Ack fresco della generazione giusta: torna Attiva.
        s.ack_host(epoch, 100_100);
        assert_eq!(s.stato(), StatoSessione::Attiva);
        // Scadenza dura: Chiusa con pulizia, ack tardivo non
        // resuscita il codice; nuovo avvio = epoch nuovo.
        s.controlla_battito(100_100 + BATTITO_SCADENZA_MS + 1);
        assert_eq!(s.stato(), StatoSessione::Chiusa);
        assert!(!s.stato().invito_valido());
        s.ack_host(epoch, 400_000);
        assert_eq!(s.stato(), StatoSessione::Chiusa);
        s.avvia();
        assert_eq!(s.epoch(), epoch + 1);
        assert_eq!(s.stato(), StatoSessione::Avvio);
    }

    #[test]
    fn derivazione_host_kill_riapertura_e_scadenze() {
        use StatoSessione::*;
        // Kill con sessione attiva, riapertura subito dopo: record
        // fresco ma non verificato → Recupero, nessun codice, Avvia sì.
        let d = deriva_stato_host(None, Some((Attiva, 5_000)), true, false);
        assert_eq!(d.stato, Recupero);
        assert!(!d.invito_valido && d.avvia_abilitato && !d.pulizia);
        // Sonda senza risposta → Chiusa con pulizia.
        let d = deriva_stato_host(None, Some((Attiva, 5_000)), false, true);
        assert_eq!(d.stato, Chiusa);
        assert!(d.pulizia && d.avvia_abilitato && !d.invito_valido);
        // Host vivo in altra finestra (ack fresco verificato).
        let d = deriva_stato_host(None, Some((Attiva, 2_000)), false, false);
        assert_eq!(d.stato, Attiva);
        assert!(d.invito_valido && !d.avvia_abilitato);
        // Soglie età.
        assert_eq!(
            deriva_stato_host(None, Some((Attiva, 40_000)), false, false).stato,
            Degradata
        );
        assert_eq!(
            deriva_stato_host(None, Some((Attiva, 100_000)), false, false).stato,
            Recupero
        );
        let d = deriva_stato_host(None, Some((Attiva, 200_000)), false, false);
        assert_eq!(d.stato, Chiusa);
        assert!(d.pulizia);
        // Nessun ack / ack chiuso / host locale.
        assert_eq!(deriva_stato_host(None, None, false, false).stato, Chiusa);
        assert!(deriva_stato_host(None, Some((Chiusura, 0)), false, false).pulizia);
        let d = deriva_stato_host(Some(Attiva), Some((Attiva, 999_999)), false, false);
        assert_eq!(d.stato, Attiva);
        assert!(d.invito_valido && !d.avvia_abilitato);
        // Avvio remoto fresco: codice non ancora esponibile.
        let d = deriva_stato_host(None, Some((Avvio, 1_000)), false, false);
        assert_eq!(d.stato, Avvio);
        assert!(!d.invito_valido && !d.avvia_abilitato);
    }

    #[test]
    fn permessi_negati_poi_concessi_e_anti_leak() {
        let mut s = SessioneDm::nuova(stato_demo(), ConfigSessione::default());
        s.avvia();
        s.trasporto_connesso(s.epoch(), 0);
        s.gestisci(7, hello(), 0);
        let uscite = s.gestisci(
            7,
            Messaggio::Join {
                nome: "Giulia".into(),
                personaggio_id: "eroe-1".into(),
                token: None,
            },
            1,
        );
        assert!(matches!(uscite[0].messaggio, Messaggio::InAttesa { .. }));
        // Prima dell'approvazione: nessun snapshot, azioni rifiutate.
        let uscite = s.gestisci(7, Messaggio::RisyncRichiesta { ultimo_seq: 0 }, 2);
        assert!(matches!(uscite[0].messaggio, Messaggio::Errore { .. }));

        let uscite = s.controllo_partita(7, AzionePartita::Approva);
        let snapshot = uscite
            .iter()
            .find_map(|u| match &u.messaggio {
                Messaggio::Snapshot { snapshot, .. } => Some(snapshot.clone()),
                _ => None,
            })
            .expect("snapshot dopo approvazione");
        // Anti-leak: serializzato non contiene segreti/nascosti/semi.
        let json = serde_json::to_string(&snapshot).unwrap();
        for segreto in ["SEGRETO", "Viandante", "987654321", "mostro-1"] {
            assert!(!json.contains(segreto), "trapelato {segreto}: {json}");
        }
        // PV esatti propri sì, di Bruno no (solo fascia).
        let aria = snapshot.pedine.iter().find(|p| p.id == "eroe-1").unwrap();
        let bruno = snapshot.pedine.iter().find(|p| p.id == "eroe-2").unwrap();
        assert_eq!(aria.pv_esatti, Some((14, 20)));
        assert_eq!(bruno.pv_esatti, None);
        assert!(bruno.fascia_salute.is_some());

        // Default negato: movimento/chat/dadi rifiutati.
        let uscite = s.gestisci(
            7,
            Messaggio::AzioneMovimento {
                pedina_id: "eroe-1".into(),
                x: 2.0,
                y: 1.0,
            },
            3,
        );
        assert!(matches!(
            uscite[0].messaggio,
            Messaggio::EsitoAzione { ok: false, .. }
        ));
        let uscite = s.gestisci(
            7,
            Messaggio::Chat {
                da: None,
                testo: "ciao".into(),
            },
            4,
        );
        assert!(matches!(uscite[0].messaggio, Messaggio::Errore { .. }));

        // DM concede movimento+chat+dadi: ora passano.
        s.imposta_permessi(
            7,
            PermessiWire {
                muovi_pedina: true,
                chat: true,
                tira_dadi: true,
                ..PermessiWire::default()
            },
        );
        let uscite = s.gestisci(
            7,
            Messaggio::AzioneMovimento {
                pedina_id: "eroe-1".into(),
                x: 2.0,
                y: 1.0,
            },
            5,
        );
        assert!(matches!(
            uscite[0].messaggio,
            Messaggio::EsitoAzione { ok: true, .. }
        ));
        // Pedina altrui: rifiutata anche col permesso.
        let uscite = s.gestisci(
            7,
            Messaggio::AzioneMovimento {
                pedina_id: "eroe-2".into(),
                x: 2.0,
                y: 1.0,
            },
            6,
        );
        assert!(matches!(
            uscite[0].messaggio,
            Messaggio::EsitoAzione { ok: false, .. }
        ));
        // Dadi: richiesta autorizzata, facce fisiche valutate dal core.
        s.gestisci(
            7,
            Messaggio::RichiestaTiro {
                formula: "2d20kh1+3".into(),
                nome: Some("Percezione".into()),
            },
            7,
        );
        let uscite = s.registra_tiro(7, vec![7, 18]);
        assert!(matches!(
            uscite[0].messaggio,
            Messaggio::EsitoTiro { totale: 21, .. }
        ));
    }

    #[test]
    fn ban_riconnessione_e_tetto() {
        let mut s = SessioneDm::nuova(
            stato_demo(),
            ConfigSessione {
                max_giocatori: 1,
                ..ConfigSessione::default()
            },
        );
        s.avvia();
        s.trasporto_connesso(s.epoch(), 0);
        s.gestisci(1, hello(), 0);
        s.gestisci(
            1,
            Messaggio::Join {
                nome: "Uno".into(),
                personaggio_id: "eroe-1".into(),
                token: None,
            },
            1,
        );
        let uscite = s.controllo_partita(1, AzionePartita::Approva);
        let token = uscite
            .iter()
            .find_map(|u| match &u.messaggio {
                Messaggio::Approvato {
                    token_riconnessione,
                    ..
                } => Some(token_riconnessione.clone()),
                _ => None,
            })
            .unwrap();
        // Tetto 1: il secondo viene rifiutato.
        s.gestisci(2, hello(), 2);
        let uscite = s.gestisci(
            2,
            Messaggio::Join {
                nome: "Due".into(),
                personaggio_id: "eroe-2".into(),
                token: None,
            },
            3,
        );
        assert!(matches!(uscite[0].messaggio, Messaggio::Rifiutato { .. }));
        // Riconnessione con token su nuovo peer: ruolo ripristinato.
        s.peer_disconnesso(1);
        s.gestisci(9, hello(), 4);
        let uscite = s.gestisci(
            9,
            Messaggio::Join {
                nome: "Uno".into(),
                personaggio_id: "eroe-1".into(),
                token: Some(token.clone()),
            },
            5,
        );
        assert!(matches!(
            uscite[0].messaggio,
            Messaggio::Approvato {
                ruolo: RuoloWire::Giocatore,
                ..
            }
        ));
        // Ban: token bannato, rientro rifiutato.
        s.controllo_partita(9, AzionePartita::Banna);
        s.gestisci(10, hello(), 6);
        let uscite = s.gestisci(
            10,
            Messaggio::Join {
                nome: "Uno".into(),
                personaggio_id: "eroe-1".into(),
                token: Some(token),
            },
            7,
        );
        assert!(matches!(uscite[0].messaggio, Messaggio::Bannato { .. }));
        assert!(uscite[0].chiudi_connessione);
    }
}
