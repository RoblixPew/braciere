//! Impostazioni e personalizzazione (blocco D): temi fantasy/cyberpunk/
//! misto/OLED, accento/sfondo/densità/testo, profili disposizione,
//! qualità grafica ed effetti, **regole casalinghe come interruttori
//! veri** (funzioni di effetto in core, non solo spunte UI) e
//! personalizzazione pedine/dadi/materiali/UI. Serializzazione
//! esportabile/importabile in `braciere-content` (serde lì, core puro).

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Tema {
    Fantasy,
    Cyberpunk,
    Misto,
    /// Nero vero OLED: sfondo #000, accento brace attenuato.
    Oled,
}

impl Tema {
    pub fn nome(self) -> &'static str {
        match self {
            Self::Fantasy => "Fantasy",
            Self::Cyberpunk => "Cyberpunk",
            Self::Misto => "Misto",
            Self::Oled => "OLED nero vero",
        }
    }
    pub fn accento_predefinito(self) -> [u8; 3] {
        match self {
            Self::Fantasy => [232, 116, 44],
            Self::Cyberpunk => [0, 229, 255],
            Self::Misto => [255, 64, 180],
            Self::Oled => [232, 116, 44],
        }
    }
    pub fn sfondo_predefinito(self) -> [u8; 3] {
        match self {
            Self::Fantasy => [18, 14, 12],
            Self::Cyberpunk => [8, 10, 18],
            Self::Misto => [14, 10, 16],
            Self::Oled => [0, 0, 0],
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Densita {
    Compatta,
    Comoda,
    Ampia,
}

impl Densita {
    /// Spaziatura item (px logici) e padding bottoni.
    pub fn spaziatura(self) -> (f32, f32) {
        match self {
            Self::Compatta => (4.0, 4.0),
            Self::Comoda => (8.0, 6.0),
            Self::Ampia => (12.0, 10.0),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum QualitaGrafica {
    Bassa,
    Media,
    Alta,
    Ultra,
}

impl QualitaGrafica {
    /// Tetto pixel di rendering (lato lungo) per GPU modeste + 5K.
    pub fn tetto_pixel(self) -> u32 {
        match self {
            Self::Bassa => 1600,
            Self::Media => 2560,
            Self::Alta => 3840,
            Self::Ultra => 5120,
        }
    }
    /// Tetto particelle (aure/effetti) simultanee.
    pub fn tetto_particelle(self) -> u32 {
        match self {
            Self::Bassa => 200,
            Self::Media => 800,
            Self::Alta => 2000,
            Self::Ultra => 4000,
        }
    }
}

/// Profilo di disposizione pannelli (condivisibile/esportabile).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ProfiloDisposizione {
    /// Mappa protagonista, pannelli overlay richiudibili (default Mauro).
    MappaProtagonista,
    /// Pannello sinistro sempre aperto, pedine a destra.
    Classico,
    /// Solo mappa e barra turno (modalità tavolo/secondo schermo).
    Tavolo,
    /// Schede e contenuti in primo piano, mappa ridotta.
    Preparazione,
}

impl ProfiloDisposizione {
    pub fn nome(self) -> &'static str {
        match self {
            Self::MappaProtagonista => "Mappa protagonista",
            Self::Classico => "Classico",
            Self::Tavolo => "Tavolo (solo mappa)",
            Self::Preparazione => "Preparazione",
        }
    }
    /// (pannello sinistro, pannello pedine, contenuti) aperti di default.
    pub fn pannelli_predefiniti(self) -> (bool, bool, bool) {
        match self {
            Self::MappaProtagonista => (false, false, false),
            Self::Classico => (true, true, false),
            Self::Tavolo => (false, false, false),
            Self::Preparazione => (false, false, true),
        }
    }
}

/// Regole casalinghe: ogni interruttore ha una funzione di effetto
/// testata in core. La UI mostra lo stato; il motore applica l'effetto.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct RegoleCasalinghe {
    /// Fiancheggiare concede +2 ai tiri per colpire (invece di vantaggio).
    pub fiancheggiamento_bonus: bool,
    /// Bere/somministrare una pozione è azione bonus.
    pub pozioni_azione_bonus: bool,
    /// Critico: danni base massimizzati + dadi extra tirati.
    pub critico_massimizza: bool,
    /// Ispirazione a inizio sessione per tutti.
    pub ispirazione_iniziale: bool,
    /// Riposo breve in 10 minuti invece di 1 ora.
    pub riposo_breve_rapido: bool,
    /// TS contro morte a CD 10 invece di tiro secco 10+ (con modificatori).
    pub morte_cd: bool,
    /// Carico ingombrante: velocità ridotta se sovraccarico.
    pub carico_ingombrante: bool,
    /// Vantaggio/svantaggio anche a iniziativa se sorpresi/preparati.
    pub iniziativa_dinamica: bool,
    /// XP condivisi di gruppo invece che individuali.
    pub xp_condivisi: bool,
    /// Tiri per colpire del DM aperti (trasparenza al tavolo).
    pub tiri_dm_aperti: bool,
}

impl Default for RegoleCasalinghe {
    fn default() -> Self {
        RegoleCasalinghe {
            fiancheggiamento_bonus: false,
            pozioni_azione_bonus: false,
            critico_massimizza: false,
            ispirazione_iniziale: false,
            riposo_breve_rapido: false,
            morte_cd: false,
            carico_ingombrante: false,
            iniziativa_dinamica: false,
            xp_condivisi: false,
            tiri_dm_aperti: false,
        }
    }
}

impl RegoleCasalinghe {
    /// Bonus fiancheggiamento da sommare al tiro per colpire.
    pub fn bonus_fiancheggiamento(&self, fiancheggia: bool) -> i32 {
        if self.fiancheggiamento_bonus && fiancheggia {
            2
        } else {
            0
        }
    }
    /// Con fiancheggiamento-bonus attivo niente vantaggio da fiancheggio.
    pub fn vantaggio_da_fiancheggiamento(&self, fiancheggia: bool) -> bool {
        fiancheggia && !self.fiancheggiamento_bonus
    }
    pub fn azione_pozione(&self) -> &'static str {
        if self.pozioni_azione_bonus {
            "azione bonus"
        } else {
            "azione"
        }
    }
    /// Danno critico: `base_massimo` = massimo dei dadi base,
    /// `extra_tirati` = dadi extra tirati davvero (fisica/giocatore).
    pub fn danno_critico(&self, base_tirato: u32, base_massimo: u32, extra_tirati: u32) -> u32 {
        if self.critico_massimizza {
            base_massimo + extra_tirati
        } else {
            base_tirato + extra_tirati
        }
    }
    pub fn durata_riposo_breve_minuti(&self) -> u32 {
        if self.riposo_breve_rapido {
            10
        } else {
            60
        }
    }
    /// TS contro morte riuscito? Standard: faccia 10+. Con `morte_cd`:
    /// faccia + bonus dichiarato ≥ 10 (bonus da oggetti/aiuti).
    pub fn ts_morte_riuscito(&self, faccia_d20: u32, bonus: i32) -> bool {
        if self.morte_cd {
            faccia_d20 as i32 + bonus >= 10
        } else {
            faccia_d20 >= 10
        }
    }
    /// Velocità effettiva con carico ingombrante attivo.
    pub fn velocita_effettiva(&self, velocita_m: f32, sovraccarico: bool) -> f32 {
        if self.carico_ingombrante && sovraccarico {
            (velocita_m - 3.0).max(0.0)
        } else {
            velocita_m
        }
    }
    /// Elenco (nome, attivo) per UI/riepilogo, ordine stabile.
    pub fn elenco(&self) -> [(&'static str, bool); 10] {
        [
            ("Fiancheggiamento +2 (invece di vantaggio)", self.fiancheggiamento_bonus),
            ("Pozioni come azione bonus", self.pozioni_azione_bonus),
            ("Critico massimizza i danni base", self.critico_massimizza),
            ("Ispirazione a inizio sessione", self.ispirazione_iniziale),
            ("Riposo breve in 10 minuti", self.riposo_breve_rapido),
            ("TS morte con bonus (CD 10)", self.morte_cd),
            ("Carico ingombrante rallenta", self.carico_ingombrante),
            ("Iniziativa dinamica (vantaggio/svantaggio)", self.iniziativa_dinamica),
            ("XP condivisi di gruppo", self.xp_condivisi),
            ("Tiri del DM aperti", self.tiri_dm_aperti),
        ]
    }
}

/// Personalizzazione colori: pedine, dadi, materiali, UI.
/// Valori RGB 0..=255; esportabile come JSON da braciere-content.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Personalizzazione {
    pub pedina_primario: [u8; 3],
    pub pedina_secondario: [u8; 3],
    pub pedina_accento: [u8; 3],
    pub dado_resina: [u8; 3],
    pub dado_numeri: [u8; 3],
    pub dado_spigoli: [u8; 3],
    pub materiale_muro: [u8; 3],
    pub materiale_tetto: [u8; 3],
    pub ui_accento: [u8; 3],
    pub ui_sfondo: [u8; 3],
}

impl Default for Personalizzazione {
    fn default() -> Self {
        Personalizzazione {
            pedina_primario: [90, 70, 160],
            pedina_secondario: [140, 90, 190],
            pedina_accento: [115, 217, 255],
            dado_resina: [120, 30, 40],
            dado_numeri: [245, 235, 210],
            dado_spigoli: [230, 180, 90],
            materiale_muro: [150, 140, 130],
            materiale_tetto: [150, 70, 50],
            ui_accento: [232, 116, 44],
            ui_sfondo: [18, 14, 12],
        }
    }
}

impl Personalizzazione {
    /// Contrasto relativo (WCAG) tra accento UI e sfondo: la UI avvisa
    /// sotto 3.0 (testo grande) / 4.5 (testo normale).
    pub fn contrasto_ui(&self) -> f32 {
        fn luminanza(rgb: [u8; 3]) -> f32 {
            let canale = |v: u8| {
                let v = v as f32 / 255.0;
                if v <= 0.03928 {
                    v / 12.92
                } else {
                    ((v + 0.055) / 1.055).powf(2.4)
                }
            };
            0.2126 * canale(rgb[0]) + 0.7152 * canale(rgb[1]) + 0.0722 * canale(rgb[2])
        }
        let a = luminanza(self.ui_accento);
        let b = luminanza(self.ui_sfondo);
        let (chiaro, scuro) = if a > b { (a, b) } else { (b, a) };
        (chiaro + 0.05) / (scuro + 0.05)
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct Impostazioni {
    pub tema: Tema,
    pub accento: [u8; 3],
    pub sfondo: [u8; 3],
    pub densita: Densita,
    /// Scala testo 0.8..=1.6.
    pub scala_testo: f32,
    pub profilo: ProfiloDisposizione,
    pub qualita: QualitaGrafica,
    pub effetti: bool,
    pub bloom: bool,
    pub nebbia_volumetrica: bool,
    pub movimento_ridotto: bool,
    pub regole: RegoleCasalinghe,
    pub personalizzazione: Personalizzazione,
}

impl Default for Impostazioni {
    fn default() -> Self {
        Impostazioni {
            tema: Tema::Fantasy,
            accento: Tema::Fantasy.accento_predefinito(),
            sfondo: Tema::Fantasy.sfondo_predefinito(),
            densita: Densita::Comoda,
            scala_testo: 1.0,
            profilo: ProfiloDisposizione::MappaProtagonista,
            qualita: QualitaGrafica::Alta,
            effetti: true,
            bloom: true,
            nebbia_volumetrica: true,
            movimento_ridotto: false,
            regole: RegoleCasalinghe::default(),
            personalizzazione: Personalizzazione::default(),
        }
    }
}

impl Impostazioni {
    /// Cambia tema e riallinea accento/sfondo ai predefiniti del tema
    /// (le personalizzazioni successive restano possibili).
    pub fn applica_tema(&mut self, tema: Tema) {
        self.tema = tema;
        self.accento = tema.accento_predefinito();
        self.sfondo = tema.sfondo_predefinito();
        self.personalizzazione.ui_accento = self.accento;
        self.personalizzazione.ui_sfondo = self.sfondo;
    }
    /// Valida/clampa i valori (import da file non fidato).
    pub fn normalizza(&mut self) {
        self.scala_testo = self.scala_testo.clamp(0.8, 1.6);
        if self.tema == Tema::Oled {
            self.sfondo = [0, 0, 0];
            self.personalizzazione.ui_sfondo = [0, 0, 0];
        }
    }
}

#[cfg(test)]
mod test {
    use super::*;

    #[test]
    fn temi_e_oled() {
        let mut imp = Impostazioni::default();
        imp.applica_tema(Tema::Oled);
        assert_eq!(imp.sfondo, [0, 0, 0]);
        imp.sfondo = [10, 10, 10];
        imp.normalizza();
        assert_eq!(imp.sfondo, [0, 0, 0]); // OLED: nero vero sempre
        imp.applica_tema(Tema::Cyberpunk);
        assert_eq!(imp.accento, [0, 229, 255]);
    }

    #[test]
    fn regole_casalinghe_effetti_veri() {
        let mut regole = RegoleCasalinghe::default();
        assert_eq!(regole.bonus_fiancheggiamento(true), 0);
        assert!(regole.vantaggio_da_fiancheggiamento(true));
        regole.fiancheggiamento_bonus = true;
        assert_eq!(regole.bonus_fiancheggiamento(true), 2);
        assert!(!regole.vantaggio_da_fiancheggiamento(true));
        assert_eq!(regole.azione_pozione(), "azione");
        regole.pozioni_azione_bonus = true;
        assert_eq!(regole.azione_pozione(), "azione bonus");
        assert_eq!(regole.danno_critico(3, 8, 5), 8);
        regole.critico_massimizza = true;
        assert_eq!(regole.danno_critico(3, 8, 5), 13);
        assert_eq!(regole.durata_riposo_breve_minuti(), 60);
        regole.riposo_breve_rapido = true;
        assert_eq!(regole.durata_riposo_breve_minuti(), 10);
        assert!(!regole.ts_morte_riuscito(9, 2));
        regole.morte_cd = true;
        assert!(regole.ts_morte_riuscito(9, 2));
        regole.carico_ingombrante = true;
        assert_eq!(regole.velocita_effettiva(9.0, true), 6.0);
        assert_eq!(regole.elenco().len(), 10);
    }

    #[test]
    fn qualita_e_contrasto() {
        assert!(QualitaGrafica::Bassa.tetto_pixel() < QualitaGrafica::Ultra.tetto_pixel());
        let p = Personalizzazione::default();
        assert!(p.contrasto_ui() > 3.0);
        let mut imp = Impostazioni::default();
        imp.scala_testo = 3.0;
        imp.normalizza();
        assert_eq!(imp.scala_testo, 1.6);
    }
}
