//! Regole di combattimento pure: iniziativa/turni/round, condizioni con
//! scadenza ed effetti sulla vista, concentrazione, punti vita.
//! Equivalenza 4.3.0 (`combat.rs`): CD concentrazione, spareggi
//! iniziativa, scadenze condizioni e fasce salute identici.

/// CD concentrazione: max(10, metà del danno). Identica alla 4.3.0.
pub fn cd_concentrazione(danno: u32) -> u32 {
    std::cmp::max(10, danno / 2)
}

/// Esito del tiro salvezza concentrazione: la faccia d20 è fisica
/// (letta a dado fermo), il nucleo confronta soltanto.
pub fn concentrazione_tiene(faccia_d20: u32, bonus: i32, danno: u32) -> bool {
    faccia_d20 as i32 + bonus >= cd_concentrazione(danno) as i32
}

/// Fascia salute mostrata ai giocatori (mai PV esatti dei mostri).
/// Soglie identiche alla 4.3.0: >66% intatto, >33% ferito, else malconcio.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FasciaSalute {
    Intatto,
    Ferito,
    Malconcio,
    ATerra,
}

impl FasciaSalute {
    pub fn nome(self) -> &'static str {
        match self {
            FasciaSalute::Intatto => "Intatto",
            FasciaSalute::Ferito => "Ferito",
            FasciaSalute::Malconcio => "Malconcio",
            FasciaSalute::ATerra => "A terra",
        }
    }
}

pub fn fascia_salute(pv: i32, pv_max: i32) -> FasciaSalute {
    if pv_max <= 0 || pv <= 0 {
        return FasciaSalute::ATerra;
    }
    let frazione = pv as f64 / pv_max as f64;
    if frazione > 0.66 {
        FasciaSalute::Intatto
    } else if frazione > 0.33 {
        FasciaSalute::Ferito
    } else {
        FasciaSalute::Malconcio
    }
}

/// Punti vita con temporanei: il danno consuma prima i temporanei,
/// la cura non supera il massimo e non risveglia dai temporanei.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PuntiVita {
    pub correnti: i32,
    pub massimi: i32,
    pub temporanei: i32,
}

impl PuntiVita {
    pub fn nuovi(massimi: i32) -> Self {
        PuntiVita {
            correnti: massimi.max(0),
            massimi: massimi.max(0),
            temporanei: 0,
        }
    }

    /// Applica danno; ritorna il danno effettivo ai PV veri (per la CD
    /// concentrazione si usa il danno totale subito, vedi
    /// [`cd_concentrazione`]).
    pub fn subisci_danno(&mut self, danno: u32) -> u32 {
        let mut resto = danno as i32;
        let assorbito = self.temporanei.min(resto);
        self.temporanei -= assorbito;
        resto -= assorbito;
        let prima = self.correnti;
        self.correnti = (self.correnti - resto).max(0);
        (prima - self.correnti).max(0) as u32
    }

    pub fn cura(&mut self, quantita: u32) {
        self.correnti = (self.correnti + quantita as i32).min(self.massimi);
    }

    /// I PV temporanei non si sommano: resta il valore più alto.
    pub fn concedi_temporanei(&mut self, quantita: u32) {
        self.temporanei = self.temporanei.max(quantita as i32);
    }

    pub fn a_terra(&self) -> bool {
        self.correnti <= 0
    }

    pub fn fascia(&self) -> FasciaSalute {
        fascia_salute(self.correnti, self.massimi)
    }
}

/// Condizioni SRD con effetti veri (requisito Mauro: accecato non vede).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Condizione {
    Accecato,
    Affascinato,
    Afferrato,
    Assordato,
    Avvelenato,
    Incapacitato,
    Invisibile,
    Paralizzato,
    Pietrificato,
    Prono,
    Spaventato,
    Stordito,
    Svenuto,
}

impl Condizione {
    pub const TUTTE: [Condizione; 13] = [
        Condizione::Accecato,
        Condizione::Affascinato,
        Condizione::Afferrato,
        Condizione::Assordato,
        Condizione::Avvelenato,
        Condizione::Incapacitato,
        Condizione::Invisibile,
        Condizione::Paralizzato,
        Condizione::Pietrificato,
        Condizione::Prono,
        Condizione::Spaventato,
        Condizione::Stordito,
        Condizione::Svenuto,
    ];

    pub fn nome(self) -> &'static str {
        match self {
            Condizione::Accecato => "Accecato",
            Condizione::Affascinato => "Affascinato",
            Condizione::Afferrato => "Afferrato",
            Condizione::Assordato => "Assordato",
            Condizione::Avvelenato => "Avvelenato",
            Condizione::Incapacitato => "Incapacitato",
            Condizione::Invisibile => "Invisibile",
            Condizione::Paralizzato => "Paralizzato",
            Condizione::Pietrificato => "Pietrificato",
            Condizione::Prono => "Prono",
            Condizione::Spaventato => "Spaventato",
            Condizione::Stordito => "Stordito",
            Condizione::Svenuto => "Svenuto",
        }
    }

    pub fn da_nome(s: &str) -> Option<Self> {
        let pulito = s.trim().to_ascii_lowercase();
        Condizione::TUTTE
            .into_iter()
            .find(|c| c.nome().to_ascii_lowercase() == pulito)
    }

    /// Effetti meccanici/di vista di questa condizione da sola.
    pub fn effetti(self) -> EffettiCondizione {
        let mut e = EffettiCondizione::default();
        match self {
            Condizione::Accecato => {
                e.vede = false;
                e.svantaggio_attacchi = true;
                e.vantaggio_contro = true;
            }
            Condizione::Affascinato | Condizione::Spaventato => {
                e.svantaggio_attacchi = true;
            }
            Condizione::Afferrato => e.velocita_zero = true,
            Condizione::Assordato => e.sente = false,
            Condizione::Avvelenato => {
                e.svantaggio_attacchi = true;
                e.svantaggio_prove = true;
            }
            Condizione::Incapacitato => e.incapacitato = true,
            Condizione::Invisibile => {
                e.vantaggio_attacchi = true;
                e.svantaggio_contro = true;
            }
            Condizione::Paralizzato | Condizione::Stordito | Condizione::Svenuto => {
                e.incapacitato = true;
                e.velocita_zero = true;
                e.vantaggio_contro = true;
            }
            Condizione::Pietrificato => {
                e.incapacitato = true;
                e.velocita_zero = true;
                e.vede = false;
                e.sente = false;
            }
            Condizione::Prono => {
                e.svantaggio_attacchi = true;
                e.vantaggio_contro = true; // in mischia; a distanza è svantaggio, nota in UI
            }
        }
        if self == Condizione::Svenuto {
            e.vede = false;
            e.sente = false;
        }
        e
    }
}

/// Effetti aggregati delle condizioni attive su una creatura.
/// `vede = false` è l'effetto sulla vista del giocatore (accecato,
/// pietrificato, svenuto: la sua vista mappa si oscura).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct EffettiCondizione {
    pub vede: bool,
    pub sente: bool,
    pub incapacitato: bool,
    pub velocita_zero: bool,
    pub vantaggio_attacchi: bool,
    pub svantaggio_attacchi: bool,
    pub vantaggio_contro: bool,
    pub svantaggio_contro: bool,
    pub svantaggio_prove: bool,
}

impl Default for EffettiCondizione {
    fn default() -> Self {
        EffettiCondizione {
            vede: true,
            sente: true,
            incapacitato: false,
            velocita_zero: false,
            vantaggio_attacchi: false,
            svantaggio_attacchi: false,
            vantaggio_contro: false,
            svantaggio_contro: false,
            svantaggio_prove: false,
        }
    }
}

/// Aggrega gli effetti di più condizioni: i divieti vincono, vantaggio e
/// svantaggio contemporanei si annullano (regola SRD).
pub fn effetti_aggregati(condizioni: &[Condizione]) -> EffettiCondizione {
    let mut out = EffettiCondizione::default();
    for c in condizioni {
        let e = c.effetti();
        out.vede &= e.vede;
        out.sente &= e.sente;
        out.incapacitato |= e.incapacitato;
        out.velocita_zero |= e.velocita_zero;
        out.vantaggio_attacchi |= e.vantaggio_attacchi;
        out.svantaggio_attacchi |= e.svantaggio_attacchi;
        out.vantaggio_contro |= e.vantaggio_contro;
        out.svantaggio_contro |= e.svantaggio_contro;
        out.svantaggio_prove |= e.svantaggio_prove;
    }
    if out.vantaggio_attacchi && out.svantaggio_attacchi {
        out.vantaggio_attacchi = false;
        out.svantaggio_attacchi = false;
    }
    if out.vantaggio_contro && out.svantaggio_contro {
        out.vantaggio_contro = false;
        out.svantaggio_contro = false;
    }
    out
}

/// Condizione con scadenza a round (equivalenza 4.3.0 `ConditionTimer`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CondizioneTemporizzata {
    pub condizione: Condizione,
    /// Round in cui scade (incluso l'ultimo round attivo).
    pub scade_round: u32,
}

impl CondizioneTemporizzata {
    pub fn attiva(&self, round: u32) -> bool {
        round <= self.scade_round
    }
    /// true solo nel round in cui va segnalata come appena scaduta.
    pub fn appena_scaduta(&self, round: u32) -> bool {
        round == self.scade_round + 1
    }
}

/// Un combattente nel tracker iniziativa (Sessione = Iniziativa).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Combattente {
    pub id: String,
    pub nome: String,
    pub iniziativa: i32,
    pub destrezza: i32,
    /// Ordine di inserimento: spareggio stabile finale (4.3.0).
    pub sequenza: u32,
    pub pv: PuntiVita,
    pub condizioni: Vec<CondizioneTemporizzata>,
    /// Incantesimo su cui si concentra, se presente.
    pub concentrazione: Option<String>,
    pub nascosto_ai_giocatori: bool,
}

/// Ordina per iniziativa desc, destrezza desc, inserimento asc.
/// Ritorna gli id nell'ordine dei turni. Identica alla 4.3.0.
pub fn ordine_iniziativa(combattenti: &[Combattente]) -> Vec<String> {
    let mut ordinati: Vec<&Combattente> = combattenti.iter().collect();
    ordinati.sort_by(|a, b| {
        b.iniziativa
            .cmp(&a.iniziativa)
            .then(b.destrezza.cmp(&a.destrezza))
            .then(a.sequenza.cmp(&b.sequenza))
    });
    ordinati.into_iter().map(|c| c.id.clone()).collect()
}

/// Tracker turni/round: avanzamento, scadenze segnalate a inizio turno.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct TrackerIniziativa {
    pub combattenti: Vec<Combattente>,
    /// Id del combattente di turno; `None` = combattimento non iniziato.
    pub attivo: Option<String>,
    pub round: u32,
    prossima_sequenza: u32,
}

impl TrackerIniziativa {
    pub fn nuovo() -> Self {
        TrackerIniziativa {
            combattenti: Vec::new(),
            attivo: None,
            round: 1,
            prossima_sequenza: 0,
        }
    }

    pub fn aggiungi(&mut self, mut combattente: Combattente) -> bool {
        if self.combattenti.iter().any(|c| c.id == combattente.id) {
            return false;
        }
        combattente.sequenza = self.prossima_sequenza;
        self.prossima_sequenza += 1;
        self.combattenti.push(combattente);
        true
    }

    pub fn rimuovi(&mut self, id: &str) -> bool {
        let prima = self.combattenti.len();
        self.combattenti.retain(|c| c.id != id);
        if self.attivo.as_deref() == Some(id) {
            self.attivo = None;
        }
        self.combattenti.len() != prima
    }

    pub fn ordine(&self) -> Vec<String> {
        ordine_iniziativa(&self.combattenti)
    }

    pub fn combattente(&self, id: &str) -> Option<&Combattente> {
        self.combattenti.iter().find(|c| c.id == id)
    }

    pub fn combattente_mut(&mut self, id: &str) -> Option<&mut Combattente> {
        self.combattenti.iter_mut().find(|c| c.id == id)
    }

    /// Passa al turno successivo (o inizia dal primo). Ritorna
    /// `(id_di_turno, condizioni_appena_scadute_su_di_lui)`. A fine giro
    /// il round aumenta. `None` se non ci sono combattenti.
    pub fn turno_successivo(&mut self) -> Option<(String, Vec<Condizione>)> {
        let ordine = self.ordine();
        if ordine.is_empty() {
            return None;
        }
        let prossimo = match &self.attivo {
            None => ordine[0].clone(),
            Some(attuale) => match ordine.iter().position(|id| id == attuale) {
                Some(i) if i + 1 < ordine.len() => ordine[i + 1].clone(),
                _ => {
                    self.round += 1;
                    ordine[0].clone()
                }
            },
        };
        self.attivo = Some(prossimo.clone());
        let round = self.round;
        let scadute = self
            .combattente(&prossimo)
            .map(|c| {
                c.condizioni
                    .iter()
                    .filter(|t| t.appena_scaduta(round))
                    .map(|t| t.condizione)
                    .collect()
            })
            .unwrap_or_default();
        // Le condizioni scadute da più di un round si puliscono in silenzio.
        if let Some(c) = self.combattente_mut(&prossimo) {
            c.condizioni.retain(|t| t.attiva(round) || t.appena_scaduta(round));
        }
        Some((prossimo, scadute))
    }

    /// Condizioni attive (non scadute) di un combattente nel round corrente.
    pub fn condizioni_attive(&self, id: &str) -> Vec<Condizione> {
        self.combattente(id)
            .map(|c| {
                c.condizioni
                    .iter()
                    .filter(|t| t.attiva(self.round))
                    .map(|t| t.condizione)
                    .collect()
            })
            .unwrap_or_default()
    }
}

#[cfg(test)]
mod test {
    use super::*;

    fn combattente(id: &str, iniziativa: i32, destrezza: i32) -> Combattente {
        Combattente {
            id: id.into(),
            nome: id.into(),
            iniziativa,
            destrezza,
            sequenza: 0,
            pv: PuntiVita::nuovi(10),
            condizioni: Vec::new(),
            concentrazione: None,
            nascosto_ai_giocatori: false,
        }
    }

    // --- Equivalenza 4.3.0 ---

    #[test]
    fn equivalenza_concentrazione() {
        assert_eq!(cd_concentrazione(0), 10);
        assert_eq!(cd_concentrazione(21), 10);
        assert_eq!(cd_concentrazione(22), 11);
        assert_eq!(cd_concentrazione(50), 25);
        assert!(concentrazione_tiene(10, 0, 21));
        assert!(!concentrazione_tiene(9, 0, 21));
        assert!(concentrazione_tiene(5, 6, 22));
    }

    #[test]
    fn equivalenza_spareggi_iniziativa() {
        let mut tracker = TrackerIniziativa::nuovo();
        tracker.aggiungi(combattente("a", 15, 10));
        tracker.aggiungi(combattente("b", 15, 14));
        tracker.aggiungi(combattente("c", 20, 8));
        tracker.aggiungi(combattente("d", 15, 14));
        assert_eq!(tracker.ordine(), vec!["c", "b", "d", "a"]);
    }

    #[test]
    fn equivalenza_condizioni_e_salute() {
        let t = CondizioneTemporizzata {
            condizione: Condizione::Accecato,
            scade_round: 3,
        };
        assert!(t.attiva(3));
        assert!(!t.attiva(4));
        assert!(t.appena_scaduta(4));
        assert_eq!(fascia_salute(10, 10), FasciaSalute::Intatto);
        assert_eq!(fascia_salute(5, 10), FasciaSalute::Ferito);
        assert_eq!(fascia_salute(2, 10), FasciaSalute::Malconcio);
        assert_eq!(fascia_salute(0, 10), FasciaSalute::ATerra);
    }

    // --- Nuovo in 5.0 ---

    #[test]
    fn turni_round_e_scadenze() {
        let mut tracker = TrackerIniziativa::nuovo();
        tracker.aggiungi(combattente("eroe", 18, 14));
        let mut goblin = combattente("goblin", 12, 14);
        goblin.condizioni.push(CondizioneTemporizzata {
            condizione: Condizione::Avvelenato,
            scade_round: 1,
        });
        tracker.aggiungi(goblin);
        assert_eq!(tracker.turno_successivo().unwrap().0, "eroe");
        assert_eq!(tracker.round, 1);
        let (id, scadute) = tracker.turno_successivo().unwrap();
        assert_eq!(id, "goblin");
        assert!(scadute.is_empty(), "scade a fine round 1, non durante");
        assert_eq!(tracker.condizioni_attive("goblin"), vec![Condizione::Avvelenato]);
        tracker.turno_successivo(); // eroe, round 2
        assert_eq!(tracker.round, 2);
        let (id, scadute) = tracker.turno_successivo().unwrap();
        assert_eq!(id, "goblin");
        assert_eq!(scadute, vec![Condizione::Avvelenato]);
        assert!(tracker.condizioni_attive("goblin").is_empty());
    }

    #[test]
    fn effetti_vista_e_annullamento() {
        // Accecato non vede (effetto vero sulla vista giocatore).
        assert!(!effetti_aggregati(&[Condizione::Accecato]).vede);
        assert!(effetti_aggregati(&[]).vede);
        // Invisibile (vantaggio) + avvelenato (svantaggio) si annullano.
        let e = effetti_aggregati(&[Condizione::Invisibile, Condizione::Avvelenato]);
        assert!(!e.vantaggio_attacchi && !e.svantaggio_attacchi);
        assert!(e.svantaggio_prove);
        assert!(effetti_aggregati(&[Condizione::Afferrato]).velocita_zero);
        assert_eq!(Condizione::da_nome(" accecato "), Some(Condizione::Accecato));
        assert_eq!(Condizione::da_nome("inventata"), None);
    }

    #[test]
    fn punti_vita_temporanei_e_cura() {
        let mut pv = PuntiVita::nuovi(20);
        pv.concedi_temporanei(5);
        pv.concedi_temporanei(3); // non si sommano
        assert_eq!(pv.temporanei, 5);
        assert_eq!(pv.subisci_danno(8), 3);
        assert_eq!(pv.correnti, 17);
        assert_eq!(pv.temporanei, 0);
        pv.cura(100);
        assert_eq!(pv.correnti, 20);
        pv.subisci_danno(50);
        assert!(pv.a_terra());
        assert_eq!(pv.fascia(), FasciaSalute::ATerra);
    }
}
