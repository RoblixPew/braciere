//! Preparazione DM (blocco D): diario solo DM con recap automatico,
//! preparazione Lazy in 8 passi, orologio del mondo, fazioni con clock,
//! negozio e bottino assegnabile, tabelle pesate. Logica pura testata;
//! i contenuti (cosa vendere, cosa trovare) vengono da braciere-content.

use crate::generatori::GeneratoreCasuale;
use crate::scheda::{OggettoInventario, Personaggio};

// ---------------------------------------------------------------- diario
#[derive(Debug, Clone, PartialEq)]
pub struct VoceDiario {
    pub id: u64,
    /// Sessione di riferimento (0 = fuori sessione).
    pub sessione: u32,
    pub titolo: String,
    pub testo: String,
    /// Segreto DM: mai nello snapshot giocatori (whitelist in snapshot.rs).
    pub segreta: bool,
    pub tag: Vec<String>,
}

#[derive(Debug, Clone, Default)]
pub struct DiarioDm {
    pub voci: Vec<VoceDiario>,
    prossimo_id: u64,
}

impl DiarioDm {
    pub fn nuovo() -> Self {
        Self::default()
    }
    pub fn aggiungi(
        &mut self,
        sessione: u32,
        titolo: &str,
        testo: &str,
        segreta: bool,
        tag: Vec<String>,
    ) -> u64 {
        self.prossimo_id += 1;
        let id = self.prossimo_id;
        self.voci.push(VoceDiario {
            id,
            sessione,
            titolo: titolo.into(),
            testo: testo.into(),
            segreta,
            tag,
        });
        id
    }
    pub fn rimuovi(&mut self, id: u64) -> bool {
        let prima = self.voci.len();
        self.voci.retain(|v| v.id != id);
        self.voci.len() != prima
    }
    /// Recap automatico di una sessione: titoli e prime righe delle voci
    /// non segrete, più conteggio segreti (senza rivelarli). Pensato per
    /// aprire la sessione successiva (guida: «Recap che aggancia»).
    pub fn recap(&self, sessione: u32) -> String {
        let voci: Vec<&VoceDiario> = self
            .voci
            .iter()
            .filter(|v| v.sessione == sessione)
            .collect();
        if voci.is_empty() {
            return format!("Sessione {sessione}: nessuna voce di diario.");
        }
        let mut out = format!("Recap sessione {sessione}:\n");
        let mut segreti = 0;
        for v in voci {
            if v.segreta {
                segreti += 1;
                continue;
            }
            let prima_riga = v.testo.lines().next().unwrap_or("");
            out.push_str(&format!("• {} — {}\n", v.titolo, prima_riga));
        }
        if segreti > 0 {
            out.push_str(&format!("({segreti} segreti DM non mostrati nel recap)\n"));
        }
        out.trim_end().to_string()
    }
}

// ---------------------------------------------------------------- Lazy
/// Gli 8 passi della preparazione Lazy (checklist con note).
pub const PASSI_LAZY: [&str; 8] = [
    "Rivedi i personaggi (obiettivi e ganci)",
    "Scrivi un inizio forte (scena d'apertura)",
    "Elenca scene possibili (non una trama rigida)",
    "Segreti e indizi da rivelare",
    "Luoghi fantastici da mostrare",
    "PNG importanti (nome + desiderio)",
    "Mostri e incontri pronti da schierare",
    "Bottino e ricompense significative",
];

#[derive(Debug, Clone)]
pub struct PreparazioneLazy {
    pub fatti: [bool; 8],
    pub note: [String; 8],
}

impl Default for PreparazioneLazy {
    fn default() -> Self {
        PreparazioneLazy {
            fatti: [false; 8],
            note: Default::default(),
        }
    }
}

impl PreparazioneLazy {
    pub fn completati(&self) -> usize {
        self.fatti.iter().filter(|f| **f).count()
    }
    pub fn pronta(&self) -> bool {
        self.completati() == 8
    }
    pub fn azzera(&mut self) {
        *self = Self::default();
    }
}

// ---------------------------------------------------------------- orologio
pub const MESI: [&str; 12] = [
    "Mese delle Braci", "Mese del Gelo", "Mese dei Semi", "Mese delle Piogge",
    "Mese dei Fiori", "Mese del Sole Lungo", "Mese delle Spighe", "Mese delle Maree",
    "Mese del Raccolto", "Mese delle Foglie", "Mese delle Nebbie", "Mese della Veglia",
];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FaseGiorno {
    Notte,
    Alba,
    Mattina,
    Pomeriggio,
    Tramonto,
    Sera,
}

impl FaseGiorno {
    pub fn nome(self) -> &'static str {
        match self {
            Self::Notte => "Notte",
            Self::Alba => "Alba",
            Self::Mattina => "Mattina",
            Self::Pomeriggio => "Pomeriggio",
            Self::Tramonto => "Tramonto",
            Self::Sera => "Sera",
        }
    }
}

/// Orologio del mondo: data/ora di campagna, avanzamento manuale o
/// automatico (minuti di gioco per minuto reale, 0 = fermo).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct OrologioMondo {
    pub anno: i32,
    pub mese: u32,  // 1..=12
    pub giorno: u32, // 1..=30
    pub ora: u32,   // 0..=23
    pub minuto: u32, // 0..=59
    pub avanzamento_automatico_minuti: u32,
}

impl Default for OrologioMondo {
    fn default() -> Self {
        OrologioMondo {
            anno: 1,
            mese: 1,
            giorno: 1,
            ora: 9,
            minuto: 0,
            avanzamento_automatico_minuti: 0,
        }
    }
}

impl OrologioMondo {
    pub fn avanza_minuti(&mut self, minuti: u32) {
        let totale = self.minuto + minuti;
        self.minuto = totale % 60;
        let ore = self.ora + totale / 60;
        self.ora = ore % 24;
        let giorni = self.giorno + ore / 24;
        // Mesi di 30 giorni, 12 mesi: calendario semplice da tavolo.
        let mut resto = giorni - 1;
        self.giorno = resto % 30 + 1;
        resto /= 30;
        let mesi = self.mese - 1 + resto;
        self.mese = mesi % 12 + 1;
        self.anno += (mesi / 12) as i32;
    }
    pub fn avanza_ore(&mut self, ore: u32) {
        self.avanza_minuti(ore * 60);
    }
    pub fn fase(&self) -> FaseGiorno {
        match self.ora {
            5..=6 => FaseGiorno::Alba,
            7..=11 => FaseGiorno::Mattina,
            12..=17 => FaseGiorno::Pomeriggio,
            18..=19 => FaseGiorno::Tramonto,
            20..=22 => FaseGiorno::Sera,
            _ => FaseGiorno::Notte,
        }
    }
    pub fn descrivi(&self) -> String {
        format!(
            "{} {} {}, {:02}:{:02} ({})",
            self.giorno,
            MESI[(self.mese.clamp(1, 12) - 1) as usize],
            self.anno,
            self.ora,
            self.minuto,
            self.fase().nome()
        )
    }
}

// ---------------------------------------------------------------- fazioni
/// Fazione con clock di minaccia/progresso (segmenti riempiti).
#[derive(Debug, Clone, PartialEq)]
pub struct Fazione {
    pub id: String,
    pub nome: String,
    pub capo: String,
    pub allineamento: String,
    pub obiettivo: String,
    pub clock_segmenti: u32,
    pub clock_riempiti: u32,
    /// Cosa succede quando il clock si completa.
    pub conseguenza: String,
    pub note_dm: String,
}

impl Fazione {
    pub fn nuova(id: &str, nome: &str, segmenti: u32) -> Self {
        Fazione {
            id: id.into(),
            nome: nome.into(),
            capo: String::new(),
            allineamento: String::new(),
            obiettivo: String::new(),
            clock_segmenti: segmenti.clamp(2, 12),
            clock_riempiti: 0,
            conseguenza: String::new(),
            note_dm: String::new(),
        }
    }
    /// Avanza il clock; `true` se si è appena completato (evento scatta).
    pub fn avanza_clock(&mut self, segmenti: u32) -> bool {
        let prima = self.clock_riempiti;
        self.clock_riempiti = (self.clock_riempiti + segmenti).min(self.clock_segmenti);
        prima < self.clock_segmenti && self.clock_riempiti >= self.clock_segmenti
    }
    pub fn arretra_clock(&mut self, segmenti: u32) {
        self.clock_riempiti = self.clock_riempiti.saturating_sub(segmenti);
    }
    pub fn completata(&self) -> bool {
        self.clock_riempiti >= self.clock_segmenti
    }
}

// ---------------------------------------------------------------- negozio/bottino
#[derive(Debug, Clone, PartialEq)]
pub struct ArticoloNegozio {
    pub nome: String,
    pub prezzo_mo: f32,
    pub quantita: u32,
    pub peso_kg: f32,
}

#[derive(Debug, Clone, Default)]
pub struct Negozio {
    pub nome: String,
    pub tipo: String,
    pub articoli: Vec<ArticoloNegozio>,
    /// Moltiplicatore prezzi (1.0 normale, >1 caro, <1 occasione).
    pub moltiplicatore_prezzi: f32,
}

impl Negozio {
    pub fn nuovo(nome: &str, tipo: &str) -> Self {
        Negozio {
            nome: nome.into(),
            tipo: tipo.into(),
            articoli: Vec::new(),
            moltiplicatore_prezzi: 1.0,
        }
    }
    pub fn prezzo(&self, articolo: &ArticoloNegozio) -> f32 {
        (articolo.prezzo_mo * self.moltiplicatore_prezzi * 100.0).round() / 100.0
    }
    /// Compra per un personaggio: denaro, stock e inventario coerenti.
    /// Errore testuale se fondi/stock insufficienti (niente mezze vendite).
    pub fn compra(&mut self, pg: &mut Personaggio, nome_articolo: &str) -> Result<f32, String> {
        let indice = self
            .articoli
            .iter()
            .position(|a| a.nome == nome_articolo && a.quantita > 0)
            .ok_or_else(|| format!("«{nome_articolo}» non disponibile"))?;
        let prezzo = self.prezzo(&self.articoli[indice].clone());
        if pg.denaro_mo < prezzo {
            return Err(format!(
                "Denaro insufficiente: servono {prezzo:.2} mo, ne hai {:.2}",
                pg.denaro_mo
            ));
        }
        pg.denaro_mo -= prezzo;
        self.articoli[indice].quantita -= 1;
        let peso = self.articoli[indice].peso_kg;
        if let Some(esistente) = pg.inventario.iter_mut().find(|o| o.nome == nome_articolo) {
            esistente.quantita += 1;
        } else {
            pg.inventario.push(OggettoInventario {
                nome: nome_articolo.into(),
                quantita: 1,
                peso_kg: peso,
                valore_mo: prezzo,
                equipaggiato: false,
                note: format!("Comprato da {}", self.nome),
            });
        }
        Ok(prezzo)
    }
    /// Vendi dal personaggio al negozio (metà prezzo di listino).
    pub fn vendi(&mut self, pg: &mut Personaggio, nome_oggetto: &str) -> Result<f32, String> {
        let indice = pg
            .inventario
            .iter()
            .position(|o| o.nome == nome_oggetto && o.quantita > 0)
            .ok_or_else(|| format!("«{nome_oggetto}» non in inventario"))?;
        let ricavo = (pg.inventario[indice].valore_mo * 50.0).round() / 100.0;
        pg.inventario[indice].quantita -= 1;
        if pg.inventario[indice].quantita == 0 {
            pg.inventario.remove(indice);
        }
        pg.denaro_mo += ricavo;
        Ok(ricavo)
    }
}

/// Bottino da assegnare: pool comune, poi distribuzione ai personaggi.
#[derive(Debug, Clone, Default)]
pub struct BottinoAssegnabile {
    pub monete_mo: f32,
    pub oggetti: Vec<OggettoInventario>,
}

impl BottinoAssegnabile {
    /// Assegna un oggetto dal pool a un personaggio.
    pub fn assegna_oggetto(&mut self, pg: &mut Personaggio, nome: &str) -> bool {
        if let Some(i) = self.oggetti.iter().position(|o| o.nome == nome) {
            let oggetto = self.oggetti.remove(i);
            pg.inventario.push(oggetto);
            true
        } else {
            false
        }
    }
    /// Divide le monete in parti uguali (resto al primo personaggio).
    pub fn dividi_monete(&mut self, party: &mut [Personaggio]) {
        if party.is_empty() || self.monete_mo <= 0.0 {
            return;
        }
        let quota = (self.monete_mo / party.len() as f32 * 100.0).floor() / 100.0;
        let mut distribuite = 0.0;
        for pg in party.iter_mut() {
            pg.denaro_mo += quota;
            distribuite += quota;
        }
        party[0].denaro_mo += self.monete_mo - distribuite;
        self.monete_mo = 0.0;
    }
}

// ---------------------------------------------------------------- tabelle pesate
#[derive(Debug, Clone, PartialEq)]
pub struct TabellaPesata {
    pub nome: String,
    pub voci: Vec<(String, u32)>,
}

impl TabellaPesata {
    pub fn pesca(&self, rng: &mut GeneratoreCasuale) -> Option<&str> {
        let pesi: Vec<u32> = self.voci.iter().map(|v| v.1).collect();
        rng.pesata(&pesi).map(|i| self.voci[i].0.as_str())
    }
    pub fn valida(&self) -> bool {
        !self.voci.is_empty() && self.voci.iter().any(|v| v.1 > 0)
    }
}

#[cfg(test)]
mod test {
    use super::*;

    #[test]
    fn diario_recap_senza_segreti() {
        let mut d = DiarioDm::nuovo();
        d.aggiungi(3, "Il guado", "Hanno attraversato il fiume.\nDettagli.", false, vec![]);
        d.aggiungi(3, "Traditore", "È la locandiera.", true, vec![]);
        let recap = d.recap(3);
        assert!(recap.contains("Il guado"));
        assert!(!recap.contains("locandiera"));
        assert!(recap.contains("1 segreti"));
    }

    #[test]
    fn lazy_e_orologio() {
        let mut lazy = PreparazioneLazy::default();
        assert!(!lazy.pronta());
        lazy.fatti = [true; 8];
        assert!(lazy.pronta());
        let mut o = OrologioMondo::default();
        o.avanza_ore(20); // 9:00 + 20h = 5:00 giorno dopo
        assert_eq!((o.giorno, o.ora), (2, 5));
        assert_eq!(o.fase(), FaseGiorno::Alba);
        o.avanza_minuti(60 * 24 * 40);
        assert_eq!(o.mese, 2);
        assert!(o.descrivi().contains("Mese del Gelo"));
    }

    #[test]
    fn fazioni_clock() {
        let mut f = Fazione::nuova("gilda", "Gilda dei Tintori", 4);
        assert!(!f.avanza_clock(3));
        assert!(f.avanza_clock(1)); // completata ora
        assert!(!f.avanza_clock(1)); // già completa: niente doppio evento
        f.arretra_clock(2);
        assert!(!f.completata());
    }

    #[test]
    fn negozio_e_bottino() {
        let mut pg = Personaggio::nuovo("pg", "Aria");
        pg.denaro_mo = 30.0;
        let mut negozio = Negozio::nuovo("Emporio", "generale");
        negozio.articoli.push(ArticoloNegozio {
            nome: "Corda di canapa 15 m".into(),
            prezzo_mo: 1.0,
            quantita: 2,
            peso_kg: 5.0,
        });
        negozio.articoli.push(ArticoloNegozio {
            nome: "Pozione di guarigione".into(),
            prezzo_mo: 50.0,
            quantita: 1,
            peso_kg: 0.25,
        });
        assert_eq!(negozio.compra(&mut pg, "Corda di canapa 15 m").unwrap(), 1.0);
        assert!(negozio.compra(&mut pg, "Pozione di guarigione").is_err());
        assert_eq!(pg.inventario.len(), 1);
        let ricavo = negozio.vendi(&mut pg, "Corda di canapa 15 m").unwrap();
        assert_eq!(ricavo, 0.5);
        let mut bottino = BottinoAssegnabile {
            monete_mo: 101.0,
            oggetti: vec![],
        };
        let mut party = vec![Personaggio::nuovo("a", "A"), Personaggio::nuovo("b", "B")];
        bottino.dividi_monete(&mut party);
        assert_eq!(party[0].denaro_mo + party[1].denaro_mo, 101.0);
    }

    #[test]
    fn tabella_pesata_deterministica() {
        let t = TabellaPesata {
            nome: "Meteo".into(),
            voci: vec![("Sereno".into(), 5), ("Pioggia".into(), 3), ("Tempesta".into(), 1)],
        };
        assert!(t.valida());
        let a = t.pesca(&mut GeneratoreCasuale::nuovo(9)).unwrap().to_string();
        let b = t.pesca(&mut GeneratoreCasuale::nuovo(9)).unwrap().to_string();
        assert_eq!(a, b);
    }
}
