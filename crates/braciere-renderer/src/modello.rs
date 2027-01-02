//! Modello dati del tavolo di Braciere 5.0.
//!
//! # Invariante fondamentale: un'unica fonte di verità per la posizione
//!
//! Ogni pedina ha **una sola** posizione canonica, [`Pedina::posizione`],
//! composta da mappa, piano e coordinate `x`/`y` sul piano 2D di quella
//! mappa. Non esistono copie specchio di questi valori altrove nel modello:
//! in particolare non esiste un campo separato per l'altezza 3D né una
//! coppia `x`/`y` "di comodo" per il canvas 2D.
//!
//! Le coordinate del mondo 3D ([`Posizione::coordinate_mondo`]) e quelle
//! del canvas 2D ([`Posizione::coordinate_canvas`]) sono **sempre derivate**
//! dalla posizione canonica al momento dell'uso e **non vengono mai
//! salvate**. L'altezza 3D, per esempio, si ricava dal piano
//! (`piano * altezza_piano`), non da un campo memorizzato.
//!
//! Questo elimina alla radice il bug della 4.3 in cui il DM spostava la
//! pedina di un giocatore ma la pedina "tornava indietro": lì esistevano
//! due rappresentazioni divergenti della posizione (un `loc` con
//! mappa/piano e una coppia `x`/`y` separata) e lo spostamento ne
//! aggiornava una sola, così alla sincronizzazione successiva l'altra
//! vinceva e annullava la mossa. Qui lo spostamento scrive nell'unico
//! campo canonico, quindi non c'è nulla con cui possa divergere: dopo uno
//! spostamento, salvataggio e ricarica restituiscono esattamente la
//! posizione in cui la pedina è stata messa (vedi il test di regressione
//! `regressione_dm_trascina_pedina_di_altro_piano_e_resta_li`).

/// Scala minima consentita per una pedina (vedi [`Tavolo::imposta_scala`]).
pub const SCALA_MINIMA: f32 = 0.4;

/// Scala massima consentita per una pedina (vedi [`Tavolo::imposta_scala`]).
pub const SCALA_MASSIMA: f32 = 3.0;

/// Posizione canonica di una pedina: l'unica fonte di verità.
///
/// `x` e `y` sono le coordinate sul piano 2D della mappa (l'asse `y` è
/// l'asse "in profondità" del piano, non l'altezza). L'altezza nel mondo
/// 3D non è un campo: si deriva da `piano` in
/// [`Posizione::coordinate_mondo`].
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Posizione {
    /// Identificativo della mappa su cui si trova la pedina.
    pub mappa: u32,
    /// Piano della mappa (0 = piano terra, negativi = sotterranei).
    pub piano: i32,
    /// Coordinata orizzontale sul piano 2D della mappa.
    pub x: f32,
    /// Coordinata verticale sul piano 2D della mappa (profondità in 3D).
    pub y: f32,
}

impl Posizione {
    /// Crea una posizione su `mappa`, al `piano` dato, alle coordinate
    /// `x`/`y` del piano 2D.
    pub fn nuova(mappa: u32, piano: i32, x: f32, y: f32) -> Self {
        Self { mappa, piano, x, y }
    }

    /// Coordinate nel mondo 3D, derivate dalla posizione canonica:
    /// `[x, altezza, y]`, dove l'altezza è `piano * altezza_piano`.
    ///
    /// Il risultato è calcolato al volo e non va mai salvato: se il piano
    /// cambia, l'altezza segue automaticamente.
    pub fn coordinate_mondo(&self, altezza_piano: f32) -> [f32; 3] {
        [self.x, self.piano as f32 * altezza_piano, self.y]
    }

    /// Coordinate sul canvas 2D, derivate dalla posizione canonica:
    /// `[x + offset[0], y + offset[1]]`.
    ///
    /// Anche queste sono calcolate al volo e non vanno mai salvate: lo
    /// spostamento sul canvas deve scrivere in `x`/`y` canoniche (tramite
    /// i metodi di [`Tavolo`]), non in una copia locale.
    pub fn coordinate_canvas(&self, offset: [f32; 2]) -> [f32; 2] {
        [self.x + offset[0], self.y + offset[1]]
    }
}

/// Tipo di modello 3D procedurale della pedina (`pedine3d.rs`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum TipoPedina {
    Eroe,
    Npc,
    Mostro,
    Animale,
    NonMorto,
    Drago,
    Costrutto,
    Elementale,
}

impl TipoPedina {
    pub const TUTTI: [TipoPedina; 8] = [
        TipoPedina::Eroe,
        TipoPedina::Npc,
        TipoPedina::Mostro,
        TipoPedina::Animale,
        TipoPedina::NonMorto,
        TipoPedina::Drago,
        TipoPedina::Costrutto,
        TipoPedina::Elementale,
    ];
    pub fn nome(self) -> &'static str {
        match self {
            TipoPedina::Eroe => "Eroe",
            TipoPedina::Npc => "NPC",
            TipoPedina::Mostro => "Mostro",
            TipoPedina::Animale => "Animale",
            TipoPedina::NonMorto => "Non-morto",
            TipoPedina::Drago => "Drago",
            TipoPedina::Costrutto => "Costrutto",
            TipoPedina::Elementale => "Elementale",
        }
    }
    /// Nome della variante `v` di questo tipo (per UI e salvataggio).
    pub fn nome_variante(self, v: u32) -> &'static str {
        match (self, v) {
            (TipoPedina::Eroe, 0) => "Guerriero",
            (TipoPedina::Eroe, 1) => "Mago",
            (TipoPedina::Eroe, 2) => "Ladro",
            (TipoPedina::Eroe, _) => "Chierico",
            (TipoPedina::Npc, 0) => "Cittadino",
            (TipoPedina::Npc, 1) => "Mercante",
            (TipoPedina::Npc, 2) => "Guardia",
            (TipoPedina::Npc, _) => "Viandante",
            (TipoPedina::Mostro, 0) => "Goblin",
            (TipoPedina::Mostro, 1) => "Orco",
            (TipoPedina::Mostro, 2) => "Ogre",
            (TipoPedina::Mostro, _) => "Ragno",
            (TipoPedina::Animale, 0) => "Lupo",
            (TipoPedina::Animale, 1) => "Cavallo",
            (TipoPedina::Animale, 2) => "Orso",
            (TipoPedina::Animale, _) => "Gufo",
            (TipoPedina::NonMorto, 0) => "Scheletro",
            (TipoPedina::NonMorto, 1) => "Zombie",
            (TipoPedina::NonMorto, 2) => "Fantasma",
            (TipoPedina::NonMorto, _) => "Vampiro",
            (TipoPedina::Drago, 0) => "Drago delle braci",
            (TipoPedina::Drago, 1) => "Drago di ghiaccio",
            (TipoPedina::Drago, _) => "Drago cyber",
            (TipoPedina::Costrutto, 0) => "Golem di pietra",
            (TipoPedina::Costrutto, 1) => "Automa di metallo",
            (TipoPedina::Costrutto, _) => "Mech da strada",
            (TipoPedina::Elementale, 0) => "Fuoco",
            (TipoPedina::Elementale, 1) => "Acqua",
            (TipoPedina::Elementale, 2) => "Terra",
            (TipoPedina::Elementale, _) => "Aria",
        }
    }
    pub fn n_varianti(self) -> u32 {
        match self {
            TipoPedina::Drago | TipoPedina::Costrutto => 3,
            _ => 4,
        }
    }
    pub fn codice(self) -> &'static str {
        match self {
            TipoPedina::Eroe => "eroe",
            TipoPedina::Npc => "npc",
            TipoPedina::Mostro => "mostro",
            TipoPedina::Animale => "animale",
            TipoPedina::NonMorto => "nonmorto",
            TipoPedina::Drago => "drago",
            TipoPedina::Costrutto => "costrutto",
            TipoPedina::Elementale => "elementale",
        }
    }
    pub fn da_codice(s: &str) -> Option<Self> {
        TipoPedina::TUTTI.into_iter().find(|t| t.codice() == s)
    }
}

/// Arma visibile in mano alla pedina.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Arma {
    Nessuna,
    Spada,
    Ascia,
    Arco,
    Bastone,
    Pugnale,
    Martello,
    Lancia,
    PistolaNeon,
    LamaEnergetica,
}

impl Arma {
    pub const TUTTE: [Arma; 10] = [
        Arma::Nessuna,
        Arma::Spada,
        Arma::Ascia,
        Arma::Arco,
        Arma::Bastone,
        Arma::Pugnale,
        Arma::Martello,
        Arma::Lancia,
        Arma::PistolaNeon,
        Arma::LamaEnergetica,
    ];
    pub fn nome(self) -> &'static str {
        match self {
            Arma::Nessuna => "Nessuna",
            Arma::Spada => "Spada",
            Arma::Ascia => "Ascia",
            Arma::Arco => "Arco",
            Arma::Bastone => "Bastone",
            Arma::Pugnale => "Pugnale",
            Arma::Martello => "Martello",
            Arma::Lancia => "Lancia",
            Arma::PistolaNeon => "Pistola neon",
            Arma::LamaEnergetica => "Lama energetica",
        }
    }
    pub fn codice(self) -> &'static str {
        match self {
            Arma::Nessuna => "nessuna",
            Arma::Spada => "spada",
            Arma::Ascia => "ascia",
            Arma::Arco => "arco",
            Arma::Bastone => "bastone",
            Arma::Pugnale => "pugnale",
            Arma::Martello => "martello",
            Arma::Lancia => "lancia",
            Arma::PistolaNeon => "pistola-neon",
            Arma::LamaEnergetica => "lama-energetica",
        }
    }
    pub fn da_codice(s: &str) -> Option<Self> {
        Arma::TUTTE.into_iter().find(|a| a.codice() == s)
    }
}

/// Aura luminosa attorno alla pedina (anello + particelle, tetto basso
/// per GPU modeste).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Aura {
    pub colore: [f32; 3],
    pub raggio: f32,
    pub intensita: f32,
}

/// Condizione con effetto visivo sulla pedina 3D.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum CondizioneVisiva {
    Accecato,
    Avvelenato,
    Prono,
    Invisibile,
    Concentrazione,
    Bruciato,
    Congelato,
    Spaventato,
}

impl CondizioneVisiva {
    pub const TUTTE: [CondizioneVisiva; 8] = [
        CondizioneVisiva::Accecato,
        CondizioneVisiva::Avvelenato,
        CondizioneVisiva::Prono,
        CondizioneVisiva::Invisibile,
        CondizioneVisiva::Concentrazione,
        CondizioneVisiva::Bruciato,
        CondizioneVisiva::Congelato,
        CondizioneVisiva::Spaventato,
    ];
    pub fn nome(self) -> &'static str {
        match self {
            CondizioneVisiva::Accecato => "Accecato",
            CondizioneVisiva::Avvelenato => "Avvelenato",
            CondizioneVisiva::Prono => "Prono",
            CondizioneVisiva::Invisibile => "Invisibile",
            CondizioneVisiva::Concentrazione => "Concentrazione",
            CondizioneVisiva::Bruciato => "Bruciato",
            CondizioneVisiva::Congelato => "Congelato",
            CondizioneVisiva::Spaventato => "Spaventato",
        }
    }
    pub fn codice(self) -> &'static str {
        match self {
            CondizioneVisiva::Accecato => "accecato",
            CondizioneVisiva::Avvelenato => "avvelenato",
            CondizioneVisiva::Prono => "prono",
            CondizioneVisiva::Invisibile => "invisibile",
            CondizioneVisiva::Concentrazione => "concentrazione",
            CondizioneVisiva::Bruciato => "bruciato",
            CondizioneVisiva::Congelato => "congelato",
            CondizioneVisiva::Spaventato => "spaventato",
        }
    }
    pub fn da_codice(s: &str) -> Option<Self> {
        CondizioneVisiva::TUTTE
            .into_iter()
            .find(|c| c.codice() == s)
    }
    /// Colore della sfera-icona sopra la testa.
    pub fn colore(self) -> [f32; 3] {
        match self {
            CondizioneVisiva::Accecato => [0.15, 0.15, 0.18],
            CondizioneVisiva::Avvelenato => [0.25, 0.85, 0.25],
            CondizioneVisiva::Prono => [0.75, 0.55, 0.25],
            CondizioneVisiva::Invisibile => [0.75, 0.85, 1.0],
            CondizioneVisiva::Concentrazione => [0.35, 0.65, 1.0],
            CondizioneVisiva::Bruciato => [1.0, 0.42, 0.10],
            CondizioneVisiva::Congelato => [0.55, 0.90, 1.0],
            CondizioneVisiva::Spaventato => [0.85, 0.30, 0.85],
        }
    }
}

/// Colori personalizzabili per parte della pedina.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct ColoriPedina {
    /// Armatura / corpo principale.
    pub primario: [f32; 3],
    /// Mantello / dettagli / pancia.
    pub secondario: [f32; 3],
    /// Pelle / materiale del corpo.
    pub pelle: [f32; 3],
    /// Accenti emissivi (occhi, gemme, neon).
    pub accento: [f32; 3],
}

impl Default for ColoriPedina {
    fn default() -> Self {
        ColoriPedina {
            primario: [0.45, 0.48, 0.55],
            secondario: [0.62, 0.16, 0.18],
            pelle: [0.92, 0.72, 0.55],
            accento: [1.0, 0.55, 0.15],
        }
    }
}

/// Una pedina sul tavolo.
///
/// La sua posizione vive solo in [`Pedina::posizione`]: nessun altro campo
/// ne duplica mappa, piano o coordinate. L'elevazione è un offset
/// verticale *sopra* il piano (volo, piattaforma), non una seconda
/// posizione: la base resta la posizione canonica.
#[derive(Debug, Clone, PartialEq)]
pub struct Pedina {
    /// Identificativo univoco della pedina sul tavolo.
    pub id: u64,
    /// Nome mostrato (può contenere spazi e caratteri speciali).
    pub nome: String,
    /// Posizione canonica, unica fonte di verità.
    pub posizione: Posizione,
    /// Rotazione sul piano, in radianti.
    pub rotazione: f32,
    /// Fattore di scala (1.0 = dimensione normale).
    pub scala: f32,
    /// Elevazione sopra il piano (0 = a terra), in unità mondo.
    pub elevazione: f32,
    /// Colore RGB con componenti in `0.0..=1.0` (base/anello selezione).
    pub colore: [f32; 3],
    /// Punti vita correnti.
    pub pv: i32,
    /// Punti vita massimi.
    pub pv_max: i32,
    /// Se `true`, la pedina è nascosta ai giocatori.
    pub nascosta: bool,
    /// Modello 3D procedurale e sua variante.
    pub tipo: TipoPedina,
    pub variante: u32,
    pub colori: ColoriPedina,
    pub arma: Arma,
    pub scudo: bool,
    pub aura: Option<Aura>,
    pub condizioni: Vec<CondizioneVisiva>,
}

impl Pedina {
    /// Crea una pedina con valori predefiniti: eroe guerriero, rotazione
    /// 0, scala 1.0, 10/10 PV, visibile.
    pub fn nuova(id: u64, nome: impl Into<String>, posizione: Posizione) -> Self {
        Self {
            id,
            nome: nome.into(),
            posizione,
            rotazione: 0.0,
            scala: 1.0,
            elevazione: 0.0,
            colore: [1.0, 1.0, 1.0],
            pv: 10,
            pv_max: 10,
            nascosta: false,
            tipo: TipoPedina::Eroe,
            variante: 0,
            colori: ColoriPedina::default(),
            arma: Arma::Spada,
            scudo: false,
            aura: None,
            condizioni: Vec::new(),
        }
    }

    /// Coordinate mondo 3D della base: derivate dalla posizione canonica
    /// + elevazione. Mai salvate.
    pub fn coordinate_mondo(&self, altezza_piano: f32) -> [f32; 3] {
        let base = self.posizione.coordinate_mondo(altezza_piano);
        [base[0], base[1] + self.elevazione, base[2]]
    }

    pub fn ha_condizione(&self, condizione: CondizioneVisiva) -> bool {
        self.condizioni.contains(&condizione)
    }

    pub fn alterna_condizione(&mut self, condizione: CondizioneVisiva) {
        if let Some(i) = self.condizioni.iter().position(|c| *c == condizione) {
            self.condizioni.remove(i);
        } else {
            self.condizioni.push(condizione);
        }
    }
}

/// Il tavolo: l'insieme delle pedine e la mappa/piano che il DM sta
/// guardando in questo momento.
///
/// `mappa_attiva`/`piano_attivo` descrivono solo la vista corrente del DM
/// (e la destinazione di [`Tavolo::trascina_dm_su_mappa_attiva`]): non sono
/// una copia della posizione di nessuna pedina.
#[derive(Debug, Clone, PartialEq)]
pub struct Tavolo {
    /// Tutte le pedine, su qualsiasi mappa e piano.
    pub pedine: Vec<Pedina>,
    /// Mappa attualmente aperta nella vista del DM.
    pub mappa_attiva: u32,
    /// Piano attualmente aperto nella vista del DM.
    pub piano_attivo: i32,
}

impl Default for Tavolo {
    fn default() -> Self {
        Self::nuovo(0, 0)
    }
}

impl Tavolo {
    /// Crea un tavolo vuoto con la mappa e il piano attivi indicati.
    pub fn nuovo(mappa_attiva: u32, piano_attivo: i32) -> Self {
        Self {
            pedine: Vec::new(),
            mappa_attiva,
            piano_attivo,
        }
    }

    /// Aggiunge una pedina. Restituisce `false` (senza aggiungere nulla)
    /// se esiste già una pedina con lo stesso `id`.
    pub fn aggiungi(&mut self, pedina: Pedina) -> bool {
        if self.pedina(pedina.id).is_some() {
            return false;
        }
        self.pedine.push(pedina);
        true
    }

    /// Riferimento alla pedina con l'`id` dato, se esiste.
    pub fn pedina(&self, id: u64) -> Option<&Pedina> {
        self.pedine.iter().find(|p| p.id == id)
    }

    /// Riferimento mutabile alla pedina con l'`id` dato, se esiste.
    pub fn pedina_mut(&mut self, id: u64) -> Option<&mut Pedina> {
        self.pedine.iter_mut().find(|p| p.id == id)
    }

    /// Spostamento deciso dal DM verso una posizione completa: la pedina
    /// adotta mappa, piano e coordinate di destinazione, scrivendoli
    /// nell'unico campo canonico.
    ///
    /// Restituisce `false` se la pedina non esiste o le coordinate di
    /// destinazione non sono finite.
    pub fn sposta_dm(&mut self, id: u64, destinazione: Posizione) -> bool {
        if !destinazione.x.is_finite() || !destinazione.y.is_finite() {
            return false;
        }
        match self.pedina_mut(id) {
            Some(pedina) => {
                pedina.posizione = destinazione;
                true
            }
            None => false,
        }
    }

    /// Spostamento deciso dal giocatore: cambiano solo `x`/`y`; la pedina
    /// resta sulla propria mappa e sul proprio piano, qualunque siano la
    /// mappa e il piano attivi nella vista del DM.
    ///
    /// Restituisce `false` se la pedina non esiste o le coordinate non
    /// sono finite.
    pub fn sposta_giocatore(&mut self, id: u64, x: f32, y: f32) -> bool {
        if !x.is_finite() || !y.is_finite() {
            return false;
        }
        match self.pedina_mut(id) {
            Some(pedina) => {
                pedina.posizione.x = x;
                pedina.posizione.y = y;
                true
            }
            None => false,
        }
    }

    /// Il DM trascina una pedina sulla mappa che sta guardando: la pedina
    /// adotta `mappa_attiva` e `piano_attivo` del tavolo, oltre alle nuove
    /// coordinate `x`/`y`.
    ///
    /// È il gesto al centro del bug 4.3: la pedina poteva trovarsi su un
    /// altro piano e, dopo il trascinamento, "tornava indietro" perché
    /// mappa/piano venivano letti da una rappresentazione specchio non
    /// aggiornata. Qui mappa, piano e coordinate vengono scritti insieme
    /// nell'unica posizione canonica, quindi la pedina resta dove è stata
    /// messa anche dopo salvataggio e ricarica.
    ///
    /// Restituisce `false` se la pedina non esiste o le coordinate non
    /// sono finite.
    pub fn trascina_dm_su_mappa_attiva(&mut self, id: u64, x: f32, y: f32) -> bool {
        let destinazione = Posizione::nuova(self.mappa_attiva, self.piano_attivo, x, y);
        self.sposta_dm(id, destinazione)
    }

    /// Imposta la rotazione assoluta della pedina, in radianti,
    /// normalizzata in `0.0..2π`. Restituisce `false` se la pedina non
    /// esiste o la rotazione non è finita.
    pub fn ruota(&mut self, id: u64, rotazione: f32) -> bool {
        if !rotazione.is_finite() {
            return false;
        }
        match self.pedina_mut(id) {
            Some(pedina) => {
                pedina.rotazione = rotazione.rem_euclid(std::f32::consts::TAU);
                true
            }
            None => false,
        }
    }

    /// Imposta la scala della pedina, limitandola a
    /// [`SCALA_MINIMA`]`..=`[`SCALA_MASSIMA`] (0.4..=3.0).
    ///
    /// Restituisce `false` se la pedina non esiste o la scala è `NaN`.
    pub fn imposta_scala(&mut self, id: u64, scala: f32) -> bool {
        if scala.is_nan() {
            return false;
        }
        match self.pedina_mut(id) {
            Some(pedina) => {
                pedina.scala = scala.clamp(SCALA_MINIMA, SCALA_MASSIMA);
                true
            }
            None => false,
        }
    }

    /// Imposta l'elevazione sopra il piano (volo/piattaforma), limitata
    /// a -2..=12. Non tocca la posizione canonica.
    pub fn imposta_elevazione(&mut self, id: u64, elevazione: f32) -> bool {
        if !elevazione.is_finite() {
            return false;
        }
        match self.pedina_mut(id) {
            Some(pedina) => {
                pedina.elevazione = elevazione.clamp(-2.0, 12.0);
                true
            }
            None => false,
        }
    }

    /// Le pedine visibili ai giocatori su una data mappa e piano: quelle
    /// che si trovano lì e non sono nascoste.
    pub fn pedine_visibili(&self, mappa: u32, piano: i32) -> Vec<&Pedina> {
        self.pedine
            .iter()
            .filter(|p| !p.nascosta && p.posizione.mappa == mappa && p.posizione.piano == piano)
            .collect()
    }

    /// Serializza il tavolo in testo versionato, senza dipendenze.
    ///
    /// Formato (versione 1): una riga di intestazione
    /// `BRACIERE5-TAVOLO 1`, poi righe `chiave=valore` per la vista attiva
    /// e una riga `pedina chiave=valore ...` per pedina. Viene salvata
    /// solo la posizione canonica (mappa, piano, `x`, `y`): le coordinate
    /// derivate di mondo e canvas non compaiono nel file, così al
    /// ricaricamento non possono divergere da essa.
    ///
    /// Nel nome, `%`, spazio, `=`, tabulazione e a-capo sono codificati
    /// come `%XX`, in modo che nomi con spazi sopravvivano intatti.
    /// I numeri in virgola mobile sono scritti con la rappresentazione
    /// più corta che si rilegge identica bit per bit.
    pub fn salva(&self) -> String {
        let mut out = String::new();
        out.push_str("BRACIERE5-TAVOLO 1\n");
        out.push_str(&format!("mappa_attiva={}\n", self.mappa_attiva));
        out.push_str(&format!("piano_attivo={}\n", self.piano_attivo));
        for p in &self.pedine {
            let aura = match &p.aura {
                Some(a) => format!(
                    "{:?},{:?},{:?},{:?},{:?}",
                    a.colore[0], a.colore[1], a.colore[2], a.raggio, a.intensita
                ),
                None => "nessuna".to_string(),
            };
            let condizioni = if p.condizioni.is_empty() {
                "nessuna".to_string()
            } else {
                p.condizioni
                    .iter()
                    .map(|c| c.codice())
                    .collect::<Vec<_>>()
                    .join(",")
            };
            out.push_str(&format!(
                "pedina id={} nome={} mappa={} piano={} x={:?} y={:?} \
                 rotazione={:?} scala={:?} elevazione={:?} colore={:?},{:?},{:?} \
                 pv={} pv_max={} nascosta={} tipo={} variante={} arma={} scudo={} \
                 primario={:?},{:?},{:?} secondario={:?},{:?},{:?} \
                 pelle={:?},{:?},{:?} accento={:?},{:?},{:?} aura={} condizioni={}\n",
                p.id,
                codifica_nome(&p.nome),
                p.posizione.mappa,
                p.posizione.piano,
                p.posizione.x,
                p.posizione.y,
                p.rotazione,
                p.scala,
                p.elevazione,
                p.colore[0],
                p.colore[1],
                p.colore[2],
                p.pv,
                p.pv_max,
                if p.nascosta { 1 } else { 0 },
                p.tipo.codice(),
                p.variante,
                p.arma.codice(),
                if p.scudo { 1 } else { 0 },
                p.colori.primario[0],
                p.colori.primario[1],
                p.colori.primario[2],
                p.colori.secondario[0],
                p.colori.secondario[1],
                p.colori.secondario[2],
                p.colori.pelle[0],
                p.colori.pelle[1],
                p.colori.pelle[2],
                p.colori.accento[0],
                p.colori.accento[1],
                p.colori.accento[2],
                aura,
                condizioni,
            ));
        }
        out.push_str("fine\n");
        out
    }

    /// Ricostruisce un tavolo da testo prodotto da [`Tavolo::salva`].
    ///
    /// È tollerante verso il futuro: righe sconosciute, campi sconosciuti
    /// nelle righe `pedina`, righe vuote e commenti (`#`) vengono ignorati,
    /// così un file scritto da una versione più nuova resta leggibile.
    /// Restituisce invece un errore per intestazione assente o di versione
    /// non supportata, valori malformati nei campi noti e `id` duplicati.
    pub fn carica(testo: &str) -> Result<Tavolo, String> {
        let testo = testo.strip_prefix('\u{feff}').unwrap_or(testo);
        let mut righe = testo.lines().enumerate();

        // Intestazione: prima riga non vuota, con versione.
        let mut intestazione: Option<&str> = None;
        for (_, riga) in righe.by_ref() {
            let riga = riga.trim();
            if !riga.is_empty() {
                intestazione = Some(riga);
                break;
            }
        }
        let intestazione = intestazione.ok_or_else(|| "file vuoto".to_string())?;
        let mut parti = intestazione.split_whitespace();
        if parti.next() != Some("BRACIERE5-TAVOLO") {
            return Err(format!("intestazione non riconosciuta: {intestazione:?}"));
        }
        let versione: u32 = parti
            .next()
            .ok_or_else(|| "versione mancante nell'intestazione".to_string())?
            .parse()
            .map_err(|_| "versione non numerica nell'intestazione".to_string())?;
        if versione != 1 {
            return Err(format!("versione {versione} non supportata (attesa 1)"));
        }

        let mut tavolo = Tavolo::default();
        for (indice, riga) in righe {
            let numero = indice + 1;
            let riga = riga.trim();
            if riga.is_empty() || riga.starts_with('#') || riga == "fine" {
                continue;
            }
            if let Some(resto) = riga.strip_prefix("pedina ") {
                let pedina = leggi_pedina(resto).map_err(|e| format!("riga {numero}: {e}"))?;
                let id = pedina.id;
                if !tavolo.aggiungi(pedina) {
                    return Err(format!("riga {numero}: id pedina duplicato {id}"));
                }
            } else if let Some((chiave, valore)) = riga.split_once('=') {
                match chiave.trim() {
                    "mappa_attiva" => {
                        tavolo.mappa_attiva = leggi(valore, "mappa_attiva", numero)?;
                    }
                    "piano_attivo" => {
                        tavolo.piano_attivo = leggi(valore, "piano_attivo", numero)?;
                    }
                    // Campo sconosciuto: ignorato per compatibilità futura.
                    _ => {}
                }
            }
            // Righe senza '=' e non riconosciute: ignorate.
        }
        Ok(tavolo)
    }
}

/// Legge un valore numerico da un campo noto, con errore descrittivo.
fn leggi<T: std::str::FromStr>(valore: &str, campo: &str, riga: usize) -> Result<T, String> {
    valore
        .trim()
        .parse::<T>()
        .map_err(|_| format!("riga {riga}: valore non valido per {campo}: {valore:?}"))
}

/// Codifica un nome per la riga `pedina`: `%`, spazio, `=`, tabulazione,
/// a-capo e ritorno carrello diventano `%XX`; il resto (unicode incluso)
/// resta com'è.
fn codifica_nome(nome: &str) -> String {
    let mut out = String::with_capacity(nome.len());
    for c in nome.chars() {
        match c {
            '%' | ' ' | '=' | '\t' | '\n' | '\r' => {
                out.push_str(&format!("%{:02X}", c as u32));
            }
            _ => out.push(c),
        }
    }
    out
}

/// Inverso di [`codifica_nome`]. Una sequenza `%` non seguita da due cifre
/// esadecimali viene lasciata com'è, per tolleranza.
fn decodifica_nome(testo: &str) -> Result<String, String> {
    let byte = testo.as_bytes();
    let mut out: Vec<u8> = Vec::with_capacity(byte.len());
    let mut i = 0;
    while i < byte.len() {
        if byte[i] == b'%' && i + 2 < byte.len() {
            if let Ok(valore) = u8::from_str_radix(&testo[i + 1..i + 3], 16) {
                out.push(valore);
                i += 3;
                continue;
            }
        }
        out.push(byte[i]);
        i += 1;
    }
    String::from_utf8(out).map_err(|_| format!("nome non valido (UTF-8): {testo:?}"))
}

fn leggi_colore(valore: &str) -> Result<[f32; 3], String> {
    let componenti: Vec<&str> = valore.split(',').collect();
    if componenti.len() != 3 {
        return Err(format!("colore non valido: {valore:?}"));
    }
    let mut colore = [0.0f32; 3];
    for (i, componente) in componenti.iter().enumerate() {
        colore[i] = componente
            .parse()
            .map_err(|_| format!("colore non valido: {valore:?}"))?;
    }
    Ok(colore)
}

/// Legge i campi `chiave=valore` di una riga `pedina`. Solo `id` è
/// obbligatorio; gli altri campi assenti prendono i valori predefiniti di
/// [`Pedina::nuova`] e i campi sconosciuti vengono ignorati.
fn leggi_pedina(resto: &str) -> Result<Pedina, String> {
    let mut pedina = Pedina::nuova(0, "", Posizione::nuova(0, 0, 0.0, 0.0));
    let mut id_visto = false;

    for token in resto.split_whitespace() {
        let Some((chiave, valore)) = token.split_once('=') else {
            // Token senza '=': ignorato per tolleranza.
            continue;
        };
        match chiave {
            "id" => {
                pedina.id = valore
                    .parse()
                    .map_err(|_| format!("id non valido: {valore:?}"))?;
                id_visto = true;
            }
            "nome" => pedina.nome = decodifica_nome(valore)?,
            "mappa" => {
                pedina.posizione.mappa = valore
                    .parse()
                    .map_err(|_| format!("mappa non valida: {valore:?}"))?;
            }
            "piano" => {
                pedina.posizione.piano = valore
                    .parse()
                    .map_err(|_| format!("piano non valido: {valore:?}"))?;
            }
            "x" => {
                pedina.posizione.x = valore
                    .parse()
                    .map_err(|_| format!("x non valida: {valore:?}"))?;
            }
            "y" => {
                pedina.posizione.y = valore
                    .parse()
                    .map_err(|_| format!("y non valida: {valore:?}"))?;
            }
            "rotazione" => {
                pedina.rotazione = valore
                    .parse()
                    .map_err(|_| format!("rotazione non valida: {valore:?}"))?;
            }
            "scala" => {
                pedina.scala = valore
                    .parse()
                    .map_err(|_| format!("scala non valida: {valore:?}"))?;
            }
            "colore" => {
                let componenti: Vec<&str> = valore.split(',').collect();
                if componenti.len() != 3 {
                    return Err(format!("colore non valido: {valore:?}"));
                }
                for (i, componente) in componenti.iter().enumerate() {
                    pedina.colore[i] = componente
                        .parse()
                        .map_err(|_| format!("colore non valido: {valore:?}"))?;
                }
            }
            "pv" => {
                pedina.pv = valore
                    .parse()
                    .map_err(|_| format!("pv non validi: {valore:?}"))?;
            }
            "pv_max" => {
                pedina.pv_max = valore
                    .parse()
                    .map_err(|_| format!("pv_max non validi: {valore:?}"))?;
            }
            "nascosta" => {
                pedina.nascosta = match valore {
                    "1" | "true" => true,
                    "0" | "false" => false,
                    _ => return Err(format!("nascosta non valido: {valore:?}")),
                };
            }
            "elevazione" => {
                pedina.elevazione = valore
                    .parse()
                    .map_err(|_| format!("elevazione non valida: {valore:?}"))?;
            }
            "tipo" => {
                // Tipo futuro sconosciuto: default, non errore.
                if let Some(tipo) = TipoPedina::da_codice(valore) {
                    pedina.tipo = tipo;
                }
            }
            "variante" => {
                pedina.variante = valore
                    .parse()
                    .map_err(|_| format!("variante non valida: {valore:?}"))?;
            }
            "arma" => {
                if let Some(arma) = Arma::da_codice(valore) {
                    pedina.arma = arma;
                }
            }
            "scudo" => {
                pedina.scudo = match valore {
                    "1" | "true" => true,
                    "0" | "false" => false,
                    _ => return Err(format!("scudo non valido: {valore:?}")),
                };
            }
            "primario" => pedina.colori.primario = leggi_colore(valore)?,
            "secondario" => pedina.colori.secondario = leggi_colore(valore)?,
            "pelle" => pedina.colori.pelle = leggi_colore(valore)?,
            "accento" => pedina.colori.accento = leggi_colore(valore)?,
            "aura" => {
                if valore != "nessuna" {
                    // Formato aura futuro/diverso: ignorato, non errore.
                    if let Ok(parti) = valore
                        .split(',')
                        .map(|s| s.parse::<f32>())
                        .collect::<Result<Vec<f32>, _>>()
                    {
                        if parti.len() == 5 {
                            pedina.aura = Some(Aura {
                                colore: [parti[0], parti[1], parti[2]],
                                raggio: parti[3],
                                intensita: parti[4],
                            });
                        }
                    }
                }
            }
            "condizioni" => {
                if valore != "nessuna" {
                    for codice in valore.split(',') {
                        if let Some(condizione) = CondizioneVisiva::da_codice(codice) {
                            if !pedina.condizioni.contains(&condizione) {
                                pedina.condizioni.push(condizione);
                            }
                        }
                    }
                }
            }
            // Campo sconosciuto: ignorato per compatibilità futura.
            _ => {}
        }
    }

    if !id_visto {
        return Err("pedina senza id".to_string());
    }
    Ok(pedina)
}

#[cfg(test)]
mod test {
    use super::*;

    /// Regressione del bug 4.3: la pedina di un giocatore si trova su un
    /// altro piano (e un'altra mappa), il DM la trascina sulla mappa
    /// attiva e — anche dopo salvataggio e ricarica — la pedina resta lì,
    /// invece di "tornare indietro" alla vecchia posizione.
    #[test]
    fn regressione_dm_trascina_pedina_di_altro_piano_e_resta_li() {
        // Il DM sta guardando la mappa 1, piano 0; l'eroe è rimasto nella
        // cripta: mappa 2, piano -1.
        let mut tavolo = Tavolo::nuovo(1, 0);
        assert!(tavolo.aggiungi(Pedina::nuova(7, "Eroe", Posizione::nuova(2, -1, 3.0, 4.0),)));

        // Il DM lo trascina sulla mappa attiva, in (10, 12).
        assert!(tavolo.trascina_dm_su_mappa_attiva(7, 10.0, 12.0));
        assert_eq!(
            tavolo.pedina(7).unwrap().posizione,
            Posizione::nuova(1, 0, 10.0, 12.0),
        );

        // Dopo salva/carica la pedina è ancora sulla mappa attiva: non
        // esiste una copia specchio che possa riportarla nella cripta.
        let ricaricato = Tavolo::carica(&tavolo.salva()).unwrap();
        assert_eq!(
            ricaricato.pedina(7).unwrap().posizione,
            Posizione::nuova(1, 0, 10.0, 12.0),
        );
        assert_eq!(ricaricato, tavolo);
    }

    /// Lo spostamento del giocatore cambia solo x/y: mappa e piano della
    /// pedina non cambiano, anche se il DM sta guardando altrove.
    #[test]
    fn giocatore_non_cambia_mappa_ne_piano() {
        let mut tavolo = Tavolo::nuovo(1, 0);
        assert!(tavolo.aggiungi(Pedina::nuova(3, "Ladra", Posizione::nuova(2, -2, 1.0, 1.0),)));

        assert!(tavolo.sposta_giocatore(3, 5.5, 6.5));
        assert_eq!(
            tavolo.pedina(3).unwrap().posizione,
            Posizione::nuova(2, -2, 5.5, 6.5),
        );
    }

    /// Lo spostamento del DM verso una posizione completa adotta mappa,
    /// piano e coordinate di destinazione.
    #[test]
    fn sposta_dm_adotta_mappa_e_piano_destinazione() {
        let mut tavolo = Tavolo::nuovo(1, 0);
        assert!(tavolo.aggiungi(Pedina::nuova(1, "Mago", Posizione::nuova(1, 0, 0.0, 0.0),)));

        assert!(tavolo.sposta_dm(1, Posizione::nuova(9, 3, 2.0, 8.0)));
        assert_eq!(
            tavolo.pedina(1).unwrap().posizione,
            Posizione::nuova(9, 3, 2.0, 8.0),
        );
        // Id inesistente o coordinate non finite: nessuna modifica.
        assert!(!tavolo.sposta_dm(99, Posizione::nuova(9, 3, 0.0, 0.0)));
        assert!(!tavolo.sposta_dm(1, Posizione::nuova(9, 3, f32::NAN, 0.0)));
        assert_eq!(
            tavolo.pedina(1).unwrap().posizione,
            Posizione::nuova(9, 3, 2.0, 8.0),
        );
    }

    /// Round-trip esatto: nomi con spazi e caratteri speciali, posizioni
    /// con valori "scomodi" e tutti gli altri campi sopravvivono a
    /// salva/carica identici, bit per bit.
    #[test]
    fn round_trip_esatto_posizioni_e_nomi_con_spazi() {
        let mut tavolo = Tavolo::nuovo(4, 2);
        let mut eroe = Pedina::nuova(
            42,
            "Sir Lancillotto del Lago = 100% eroe",
            Posizione::nuova(4, 2, 0.1, -1234.5678),
        );
        eroe.rotazione = 1.2345;
        eroe.scala = 1.75;
        eroe.colore = [0.25, 0.5, 0.999];
        eroe.pv = 17;
        eroe.pv_max = 23;
        assert!(tavolo.aggiungi(eroe));

        let mut goblin =
            Pedina::nuova(43, "Goblin\tnascosto", Posizione::nuova(4, -1, 1e-30, -0.0));
        goblin.nascosta = true;
        assert!(tavolo.aggiungi(goblin));

        let testo = tavolo.salva();
        assert!(testo.starts_with("BRACIERE5-TAVOLO 1\n"));
        let ricaricato = Tavolo::carica(&testo).unwrap();
        assert_eq!(ricaricato, tavolo);
        // Confronto bit per bit sulle coordinate, per escludere anche
        // differenze invisibili a == (come -0.0 contro 0.0).
        for (prima, dopo) in tavolo.pedine.iter().zip(&ricaricato.pedine) {
            assert_eq!(prima.posizione.x.to_bits(), dopo.posizione.x.to_bits());
            assert_eq!(prima.posizione.y.to_bits(), dopo.posizione.y.to_bits());
            assert_eq!(prima.nome, dopo.nome);
        }
    }

    /// Caricamento tollerante: campi e righe sconosciuti (di una versione
    /// futura) vengono ignorati; intestazione sbagliata o versione non
    /// supportata danno errore.
    #[test]
    fn carica_tollera_campi_sconosciuti() {
        let testo = "\
BRACIERE5-TAVOLO 1
# commento
mappa_attiva=5
piano_attivo=-1
campo_futuro=qualcosa
pedina id=1 nome=Eroe%20del%20Lago mappa=5 piano=-1 x=2.5 y=3.5 aura=fuoco livello=9
riga sconosciuta senza uguale
fine
";
        let tavolo = Tavolo::carica(testo).unwrap();
        assert_eq!(tavolo.mappa_attiva, 5);
        assert_eq!(tavolo.piano_attivo, -1);
        let eroe = tavolo.pedina(1).unwrap();
        assert_eq!(eroe.nome, "Eroe del Lago");
        assert_eq!(eroe.posizione, Posizione::nuova(5, -1, 2.5, 3.5));

        assert!(Tavolo::carica("").is_err());
        assert!(Tavolo::carica("ALTRO 1\n").is_err());
        assert!(Tavolo::carica("BRACIERE5-TAVOLO 99\n").is_err());
        assert!(Tavolo::carica("BRACIERE5-TAVOLO 1\npedina nome=SenzaId\n").is_err());
    }

    /// La scala viene limitata a 0.4..=3.0.
    #[test]
    fn scala_limitata_tra_0_4_e_3() {
        let mut tavolo = Tavolo::nuovo(0, 0);
        assert!(tavolo.aggiungi(Pedina::nuova(1, "Orco", Posizione::nuova(0, 0, 0.0, 0.0),)));

        assert!(tavolo.imposta_scala(1, 100.0));
        assert_eq!(tavolo.pedina(1).unwrap().scala, SCALA_MASSIMA);
        assert!(tavolo.imposta_scala(1, 0.01));
        assert_eq!(tavolo.pedina(1).unwrap().scala, SCALA_MINIMA);
        assert!(tavolo.imposta_scala(1, 1.5));
        assert_eq!(tavolo.pedina(1).unwrap().scala, 1.5);
        assert!(!tavolo.imposta_scala(1, f32::NAN));
        assert!(!tavolo.imposta_scala(99, 1.0));
    }

    /// Le pedine visibili sono filtrate per mappa, piano e flag nascosta.
    #[test]
    fn pedine_visibili_per_mappa_e_piano() {
        let mut tavolo = Tavolo::nuovo(1, 0);
        assert!(tavolo.aggiungi(Pedina::nuova(
            1,
            "Al piano terra",
            Posizione::nuova(1, 0, 0.0, 0.0),
        )));
        assert!(tavolo.aggiungi(Pedina::nuova(
            2,
            "Al primo piano",
            Posizione::nuova(1, 1, 0.0, 0.0),
        )));
        assert!(tavolo.aggiungi(Pedina::nuova(
            3,
            "Altra mappa",
            Posizione::nuova(2, 0, 0.0, 0.0),
        )));
        let mut nascosto = Pedina::nuova(4, "In agguato", Posizione::nuova(1, 0, 1.0, 1.0));
        nascosto.nascosta = true;
        assert!(tavolo.aggiungi(nascosto));

        let visibili: Vec<u64> = tavolo.pedine_visibili(1, 0).iter().map(|p| p.id).collect();
        assert_eq!(visibili, vec![1]);
        assert_eq!(tavolo.pedine_visibili(1, 1).len(), 1);
        assert!(tavolo.pedine_visibili(1, -1).is_empty());
    }

    /// Mondo e canvas sono derivati dalla posizione canonica: cambiando
    /// piano cambia l'altezza 3D senza toccare x/y, e l'offset del canvas
    /// non altera la posizione salvata.
    #[test]
    fn coordinate_mondo_e_canvas_derivate() {
        let posizione = Posizione::nuova(1, 2, 3.0, 4.0);
        assert_eq!(posizione.coordinate_mondo(2.5), [3.0, 5.0, 4.0]);
        assert_eq!(posizione.coordinate_canvas([10.0, 20.0]), [13.0, 24.0]);

        let sotterraneo = Posizione::nuova(1, -1, 3.0, 4.0);
        assert_eq!(sotterraneo.coordinate_mondo(2.5), [3.0, -2.5, 4.0]);
    }

    /// Rotazione normalizzata e id duplicati rifiutati.
    #[test]
    fn ruota_normalizza_e_id_duplicati_rifiutati() {
        let mut tavolo = Tavolo::nuovo(0, 0);
        assert!(tavolo.aggiungi(Pedina::nuova(1, "Nano", Posizione::nuova(0, 0, 0.0, 0.0),)));
        assert!(!tavolo.aggiungi(Pedina::nuova(
            1,
            "Doppione",
            Posizione::nuova(0, 0, 5.0, 5.0),
        )));
        assert_eq!(tavolo.pedine.len(), 1);

        assert!(tavolo.ruota(1, -std::f32::consts::FRAC_PI_2));
        let rotazione = tavolo.pedina(1).unwrap().rotazione;
        assert!((rotazione - 3.0 * std::f32::consts::FRAC_PI_2).abs() < 1e-6);
        assert!(!tavolo.ruota(99, 1.0));
    }

    /// Nuovi campi 5.0 (tipo/variante/colori parti/arma/aura/condizioni/
    /// elevazione) sopravvivono a salva/carica; un file vecchio senza
    /// questi campi si carica con i default.
    #[test]
    fn round_trip_campi_pedina_3d_e_compatibilita_vecchio_formato() {
        let mut tavolo = Tavolo::nuovo(1, 0);
        let mut drago = Pedina::nuova(9, "Vexalor", Posizione::nuova(1, 0, 3.0, 4.0));
        drago.tipo = TipoPedina::Drago;
        drago.variante = 2;
        drago.arma = Arma::Nessuna;
        drago.elevazione = 2.5;
        drago.scala = 1.8;
        drago.colori.primario = [0.2, 0.1, 0.3];
        drago.colori.accento = [0.1, 1.4, 1.6];
        drago.aura = Some(Aura {
            colore: [1.0, 0.4, 0.1],
            raggio: 1.6,
            intensita: 0.9,
        });
        drago.condizioni = vec![CondizioneVisiva::Bruciato, CondizioneVisiva::Concentrazione];
        assert!(tavolo.aggiungi(drago));
        let ricaricato = Tavolo::carica(&tavolo.salva()).unwrap();
        assert_eq!(ricaricato, tavolo);

        // Formato precedente (senza campi 3D): default sensati.
        let vecchio = "BRACIERE5-TAVOLO 1\nmappa_attiva=1\npiano_attivo=0\n\
            pedina id=1 nome=Aria mappa=1 piano=0 x=1.0 y=2.0 rotazione=0.0 scala=1.0 \
            colore=1.0,1.0,1.0 pv=10 pv_max=10 nascosta=0\nfine\n";
        let tavolo = Tavolo::carica(vecchio).unwrap();
        let aria = tavolo.pedina(1).unwrap();
        assert_eq!(aria.tipo, TipoPedina::Eroe);
        assert_eq!(aria.elevazione, 0.0);
        assert!(aria.aura.is_none() && aria.condizioni.is_empty());
    }
}
