//! Schede personaggio (blocco D): modello completo, creazione guidata,
//! salita di livello assistita come **proposta da confermare** (mai
//! applicata di nascosto), magie con slot/preparate/annotazioni,
//! inventario e denaro. Liste SRD (classi/stirpi) vivono in
//! `braciere-content`; qui la logica pura con testo libero sempre
//! possibile (classe/stirpe personalizzate non bloccano nulla).

use crate::generatori::GeneratoreCasuale;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Caratteristica {
    Forza,
    Destrezza,
    Costituzione,
    Intelligenza,
    Saggezza,
    Carisma,
}

impl Caratteristica {
    pub const TUTTE: [Self; 6] = [
        Self::Forza,
        Self::Destrezza,
        Self::Costituzione,
        Self::Intelligenza,
        Self::Saggezza,
        Self::Carisma,
    ];
    pub fn sigla(self) -> &'static str {
        match self {
            Self::Forza => "FOR",
            Self::Destrezza => "DES",
            Self::Costituzione => "COS",
            Self::Intelligenza => "INT",
            Self::Saggezza => "SAG",
            Self::Carisma => "CAR",
        }
    }
    pub fn da_sigla(s: &str) -> Option<Self> {
        Self::TUTTE
            .into_iter()
            .find(|c| c.sigla().eq_ignore_ascii_case(s))
    }
    pub fn indice(self) -> usize {
        self as usize
    }
}

/// Modificatore da punteggio (10-11 → 0, ogni 2 punti ±1).
pub fn modificatore(punteggio: i32) -> i32 {
    (punteggio - 10).div_euclid(2)
}

/// Bonus di competenza per livello personaggio 1..=20.
pub fn bonus_competenza(livello: u32) -> i32 {
    2 + (livello.clamp(1, 20) as i32 - 1) / 4
}

/// Punti esperienza richiesti per livello (soglie SRD 1..=20).
pub const XP_PER_LIVELLO: [u32; 20] = [
    0, 300, 900, 2700, 6500, 14000, 23000, 34000, 48000, 64000, 85000, 100000, 120000, 140000,
    165000, 195000, 225000, 265000, 305000, 355000,
];

pub fn livello_da_xp(xp: u32) -> u32 {
    let mut livello = 1;
    for (i, soglia) in XP_PER_LIVELLO.iter().enumerate() {
        if xp >= *soglia {
            livello = i as u32 + 1;
        }
    }
    livello
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TipoSlot {
    Nessuno,
    Pieno,
    Mezzo,
    Patto,
}

const SLOT_PIENO: [[u32; 9]; 20] = [
    [2, 0, 0, 0, 0, 0, 0, 0, 0],
    [3, 0, 0, 0, 0, 0, 0, 0, 0],
    [4, 2, 0, 0, 0, 0, 0, 0, 0],
    [4, 3, 0, 0, 0, 0, 0, 0, 0],
    [4, 3, 2, 0, 0, 0, 0, 0, 0],
    [4, 3, 3, 0, 0, 0, 0, 0, 0],
    [4, 3, 3, 1, 0, 0, 0, 0, 0],
    [4, 3, 3, 2, 0, 0, 0, 0, 0],
    [4, 3, 3, 3, 1, 0, 0, 0, 0],
    [4, 3, 3, 3, 2, 0, 0, 0, 0],
    [4, 3, 3, 3, 2, 1, 0, 0, 0],
    [4, 3, 3, 3, 2, 1, 0, 0, 0],
    [4, 3, 3, 3, 2, 1, 1, 0, 0],
    [4, 3, 3, 3, 2, 1, 1, 0, 0],
    [4, 3, 3, 3, 2, 1, 1, 1, 0],
    [4, 3, 3, 3, 2, 1, 1, 1, 0],
    [4, 3, 3, 3, 2, 1, 1, 1, 1],
    [4, 3, 3, 3, 3, 1, 1, 1, 1],
    [4, 3, 3, 3, 3, 2, 1, 1, 1],
    [4, 3, 3, 3, 3, 2, 2, 1, 1],
];
const SLOT_MEZZO: [[u32; 9]; 20] = [
    [0; 9],
    [2, 0, 0, 0, 0, 0, 0, 0, 0],
    [3, 0, 0, 0, 0, 0, 0, 0, 0],
    [3, 0, 0, 0, 0, 0, 0, 0, 0],
    [4, 2, 0, 0, 0, 0, 0, 0, 0],
    [4, 2, 0, 0, 0, 0, 0, 0, 0],
    [4, 3, 0, 0, 0, 0, 0, 0, 0],
    [4, 3, 0, 0, 0, 0, 0, 0, 0],
    [4, 3, 2, 0, 0, 0, 0, 0, 0],
    [4, 3, 2, 0, 0, 0, 0, 0, 0],
    [4, 3, 3, 0, 0, 0, 0, 0, 0],
    [4, 3, 3, 0, 0, 0, 0, 0, 0],
    [4, 3, 3, 1, 0, 0, 0, 0, 0],
    [4, 3, 3, 1, 0, 0, 0, 0, 0],
    [4, 3, 3, 2, 0, 0, 0, 0, 0],
    [4, 3, 3, 2, 0, 0, 0, 0, 0],
    [4, 3, 3, 3, 1, 0, 0, 0, 0],
    [4, 3, 3, 3, 1, 0, 0, 0, 0],
    [4, 3, 3, 3, 2, 0, 0, 0, 0],
    [4, 3, 3, 3, 2, 0, 0, 0, 0],
];
/// Patto (warlock): (numero slot, livello slot) per livello personaggio.
const SLOT_PATTO: [(u32, u32); 20] = [
    (1, 1), (2, 1), (2, 2), (2, 2), (2, 3), (2, 3), (2, 4), (2, 4), (2, 5), (2, 5),
    (3, 5), (3, 5), (3, 5), (3, 5), (3, 5), (3, 5), (4, 5), (4, 5), (4, 5), (4, 5),
];

/// Slot massimi per livello di incantesimo 1..=9 (indice 0 = 1°).
pub fn slot_massimi(tipo: TipoSlot, livello: u32) -> [u32; 9] {
    let i = (livello.clamp(1, 20) - 1) as usize;
    match tipo {
        TipoSlot::Nessuno => [0; 9],
        TipoSlot::Pieno => SLOT_PIENO[i],
        TipoSlot::Mezzo => SLOT_MEZZO[i],
        TipoSlot::Patto => {
            let mut slot = [0; 9];
            let (quanti, livello_slot) = SLOT_PATTO[i];
            slot[(livello_slot - 1) as usize] = quanti;
            slot
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct OggettoInventario {
    pub nome: String,
    pub quantita: u32,
    pub peso_kg: f32,
    pub valore_mo: f32,
    pub equipaggiato: bool,
    pub note: String,
}

#[derive(Debug, Clone, PartialEq)]
pub struct MagiaScheda {
    /// Id nel catalogo contenuti, se nota; vuoto per magia libera.
    pub id_catalogo: String,
    pub nome: String,
    pub livello: u32,
    pub preparata: bool,
    /// Annotazione libera del giocatore (mai sovrascritta dal catalogo).
    pub annotazione: String,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Personaggio {
    pub id: String,
    pub nome: String,
    /// Id classe SRD se scelta da lista; testo libero in `classe`.
    pub classe_id: String,
    pub classe: String,
    pub sottoclasse: String,
    pub stirpe_id: String,
    pub stirpe: String,
    pub background: String,
    pub allineamento: String,
    pub livello: u32,
    pub xp: u32,
    pub caratteristiche: [i32; 6],
    pub ts_competenti: Vec<Caratteristica>,
    pub competenze: Vec<String>,
    pub talenti: Vec<String>,
    pub lingue: Vec<String>,
    pub dado_vita: u32,
    pub pv: i32,
    pub pv_max: i32,
    pub pv_temporanei: i32,
    pub dadi_vita_usati: u32,
    pub classe_armatura: i32,
    pub velocita_m: f32,
    pub tipo_slot: TipoSlot,
    pub caratteristica_incantatore: Option<Caratteristica>,
    pub slot_usati: [u32; 9],
    pub magie: Vec<MagiaScheda>,
    pub inventario: Vec<OggettoInventario>,
    /// Denaro in monete d'oro equivalenti (frazioni = argento/rame).
    pub denaro_mo: f32,
    pub ispirazione: bool,
    pub note: String,
    pub segreti_dm: String,
}

impl Personaggio {
    pub fn nuovo(id: &str, nome: &str) -> Self {
        Personaggio {
            id: id.into(),
            nome: nome.into(),
            classe_id: String::new(),
            classe: String::new(),
            sottoclasse: String::new(),
            stirpe_id: String::new(),
            stirpe: String::new(),
            background: String::new(),
            allineamento: String::new(),
            livello: 1,
            xp: 0,
            caratteristiche: [10; 6],
            ts_competenti: Vec::new(),
            competenze: Vec::new(),
            talenti: Vec::new(),
            lingue: vec!["Comune".into()],
            dado_vita: 8,
            pv: 8,
            pv_max: 8,
            pv_temporanei: 0,
            dadi_vita_usati: 0,
            classe_armatura: 10,
            velocita_m: 9.0,
            tipo_slot: TipoSlot::Nessuno,
            caratteristica_incantatore: None,
            slot_usati: [0; 9],
            magie: Vec::new(),
            inventario: Vec::new(),
            denaro_mo: 0.0,
            ispirazione: false,
            note: String::new(),
            segreti_dm: String::new(),
        }
    }

    pub fn punteggio(&self, c: Caratteristica) -> i32 {
        self.caratteristiche[c.indice()]
    }
    pub fn modificatore(&self, c: Caratteristica) -> i32 {
        modificatore(self.punteggio(c))
    }
    pub fn bonus_competenza(&self) -> i32 {
        bonus_competenza(self.livello)
    }
    pub fn bonus_ts(&self, c: Caratteristica) -> i32 {
        self.modificatore(c)
            + if self.ts_competenti.contains(&c) {
                self.bonus_competenza()
            } else {
                0
            }
    }
    pub fn iniziativa(&self) -> i32 {
        self.modificatore(Caratteristica::Destrezza)
    }
    pub fn percezione_passiva(&self) -> i32 {
        10 + self.modificatore(Caratteristica::Saggezza)
            + if self.competenze.iter().any(|c| c == "Percezione") {
                self.bonus_competenza()
            } else {
                0
            }
    }
    /// CD incantesimi (8 + competenza + modificatore), se incantatore.
    pub fn cd_incantesimi(&self) -> Option<i32> {
        self.caratteristica_incantatore
            .map(|c| 8 + self.bonus_competenza() + self.modificatore(c))
    }
    pub fn bonus_attacco_incantatore(&self) -> Option<i32> {
        self.caratteristica_incantatore
            .map(|c| self.bonus_competenza() + self.modificatore(c))
    }
    pub fn slot_disponibili(&self, livello_magia: u32) -> u32 {
        if !(1..=9).contains(&livello_magia) {
            return 0;
        }
        let max = slot_massimi(self.tipo_slot, self.livello)[(livello_magia - 1) as usize];
        max.saturating_sub(self.slot_usati[(livello_magia - 1) as usize])
    }
    /// Consuma uno slot; `false` se non disponibile (niente magie gratis).
    pub fn usa_slot(&mut self, livello_magia: u32) -> bool {
        if self.slot_disponibili(livello_magia) == 0 {
            return false;
        }
        self.slot_usati[(livello_magia - 1) as usize] += 1;
        true
    }
    pub fn magie_preparate(&self) -> Vec<&MagiaScheda> {
        self.magie.iter().filter(|m| m.preparata).collect()
    }
    pub fn peso_inventario_kg(&self) -> f32 {
        self.inventario
            .iter()
            .map(|o| o.peso_kg * o.quantita as f32)
            .sum()
    }
    /// Capacità di carico indicativa: FOR × 7,5 kg.
    pub fn capacita_carico_kg(&self) -> f32 {
        self.punteggio(Caratteristica::Forza).max(1) as f32 * 7.5
    }
    pub fn sovraccarico(&self) -> bool {
        self.peso_inventario_kg() > self.capacita_carico_kg()
    }
    /// Aggiunge XP; restituisce `true` se il livello sale (la salita
    /// vera passa dalla proposta da confermare, non da qui).
    pub fn aggiungi_xp(&mut self, xp: u32) -> bool {
        self.xp += xp;
        livello_da_xp(self.xp) > self.livello
    }
    /// Riposo lungo: PV pieni, slot recuperati, metà dadi vita.
    pub fn riposo_lungo(&mut self) {
        self.pv = self.pv_max;
        self.pv_temporanei = 0;
        self.slot_usati = [0; 9];
        let recupero = (self.livello / 2).max(1);
        self.dadi_vita_usati = self.dadi_vita_usati.saturating_sub(recupero);
    }
    /// Riposo breve con dado vita dichiarato (il tiro vero è del
    /// giocatore coi dadi fisici; qui si applica il valore dichiarato).
    pub fn riposo_breve(&mut self, tiro_dado_vita: u32) -> bool {
        if self.dadi_vita_usati >= self.livello || self.pv >= self.pv_max {
            return false;
        }
        self.dadi_vita_usati += 1;
        let cura = tiro_dado_vita as i32 + self.modificatore(Caratteristica::Costituzione);
        self.pv = (self.pv + cura.max(0)).min(self.pv_max);
        if self.tipo_slot == TipoSlot::Patto {
            self.slot_usati = [0; 9]; // slot del patto: recupero a riposo breve
        }
        true
    }
}

/// Array standard delle caratteristiche (creazione guidata).
pub const ARRAY_STANDARD: [i32; 6] = [15, 14, 13, 12, 10, 8];

/// Genera caratteristiche 4d6 scarta il più basso (generatore contenuti,
/// non tiro di gioco: il seme è dichiarato e riproducibile).
pub fn genera_caratteristiche(rng: &mut GeneratoreCasuale) -> [i32; 6] {
    let mut out = [0; 6];
    for valore in out.iter_mut() {
        let mut dadi = [rng.dado(6), rng.dado(6), rng.dado(6), rng.dado(6)];
        dadi.sort_unstable();
        *valore = (dadi[1] + dadi[2] + dadi[3]) as i32;
    }
    out
}

/// Creazione guidata: passi con validazione, ogni scelta sostituibile
/// da testo libero. `completa` produce la scheda solo se i passi
/// obbligatori (nome, classe, stirpe, caratteristiche) sono presenti.
#[derive(Debug, Clone, Default)]
pub struct CreazioneGuidata {
    pub nome: String,
    pub classe_id: String,
    pub classe: String,
    pub stirpe_id: String,
    pub stirpe: String,
    pub background: String,
    pub allineamento: String,
    pub caratteristiche: Option<[i32; 6]>,
    pub competenze: Vec<String>,
    pub dado_vita: u32,
    pub tipo_slot: Option<TipoSlot>,
    pub caratteristica_incantatore: Option<Caratteristica>,
    pub ts_competenti: Vec<Caratteristica>,
    pub velocita_m: f32,
    pub equipaggiamento: Vec<String>,
}

impl CreazioneGuidata {
    /// Passi mancanti in italiano (per UI guidata), vuoto = pronta.
    pub fn passi_mancanti(&self) -> Vec<&'static str> {
        let mut mancanti = Vec::new();
        if self.nome.trim().is_empty() {
            mancanti.push("nome");
        }
        if self.classe.trim().is_empty() {
            mancanti.push("classe");
        }
        if self.stirpe.trim().is_empty() {
            mancanti.push("stirpe");
        }
        if self.caratteristiche.is_none() {
            mancanti.push("caratteristiche");
        }
        mancanti
    }

    pub fn completa(&self, id: &str) -> Result<Personaggio, Vec<&'static str>> {
        let mancanti = self.passi_mancanti();
        if !mancanti.is_empty() {
            return Err(mancanti);
        }
        let caratteristiche = self.caratteristiche.unwrap();
        let dado_vita = if self.dado_vita == 0 { 8 } else { self.dado_vita };
        let pv_max = (dado_vita as i32
            + modificatore(caratteristiche[Caratteristica::Costituzione.indice()]))
        .max(1);
        let mut p = Personaggio::nuovo(id, self.nome.trim());
        p.classe_id = self.classe_id.clone();
        p.classe = self.classe.clone();
        p.stirpe_id = self.stirpe_id.clone();
        p.stirpe = self.stirpe.clone();
        p.background = self.background.clone();
        p.allineamento = self.allineamento.clone();
        p.caratteristiche = caratteristiche;
        p.competenze = self.competenze.clone();
        p.dado_vita = dado_vita;
        p.pv = pv_max;
        p.pv_max = pv_max;
        p.classe_armatura = 10 + modificatore(caratteristiche[Caratteristica::Destrezza.indice()]);
        p.velocita_m = if self.velocita_m > 0.0 { self.velocita_m } else { 9.0 };
        p.tipo_slot = self.tipo_slot.unwrap_or(TipoSlot::Nessuno);
        p.caratteristica_incantatore = self.caratteristica_incantatore;
        p.ts_competenti = self.ts_competenti.clone();
        p.inventario = self
            .equipaggiamento
            .iter()
            .map(|nome| OggettoInventario {
                nome: nome.clone(),
                quantita: 1,
                peso_kg: 0.0,
                valore_mo: 0.0,
                equipaggiato: false,
                note: String::new(),
            })
            .collect();
        Ok(p)
    }
}

/// Proposta di salita di livello: mostrata al giocatore, applicata solo
/// con `applica` esplicito (conferma). Include scelte da fare a mano
/// (talento/aumento, sottoclasse, nuove magie) come promemoria testuali.
#[derive(Debug, Clone, PartialEq)]
pub struct PropostaLivello {
    pub da_livello: u32,
    pub a_livello: u32,
    /// PV guadagnati con media del dado vita (alternativa: tiro dichiarato).
    pub pv_guadagno_medio: i32,
    pub slot_prima: [u32; 9],
    pub slot_dopo: [u32; 9],
    pub bonus_competenza_prima: i32,
    pub bonus_competenza_dopo: i32,
    pub scelte: Vec<String>,
}

pub fn proponi_salita(p: &Personaggio) -> Option<PropostaLivello> {
    if p.livello >= 20 {
        return None;
    }
    let a = p.livello + 1;
    let media = (p.dado_vita / 2 + 1) as i32;
    let pv = (media + p.modificatore(Caratteristica::Costituzione)).max(1);
    let mut scelte = Vec::new();
    if a == 3 && p.sottoclasse.trim().is_empty() {
        scelte.push("Scegli la sottoclasse".into());
    }
    if matches!(a, 4 | 8 | 12 | 16 | 19) {
        scelte.push("Aumento di caratteristica (+2 o +1/+1) oppure talento".into());
    }
    if p.tipo_slot != TipoSlot::Nessuno {
        scelte.push("Controlla nuove magie conosciute/preparate".into());
    }
    scelte.push("Aggiorna dadi vita e PV massimi".into());
    Some(PropostaLivello {
        da_livello: p.livello,
        a_livello: a,
        pv_guadagno_medio: pv,
        slot_prima: slot_massimi(p.tipo_slot, p.livello),
        slot_dopo: slot_massimi(p.tipo_slot, a),
        bonus_competenza_prima: bonus_competenza(p.livello),
        bonus_competenza_dopo: bonus_competenza(a),
        scelte,
    })
}

impl PropostaLivello {
    /// Applica la proposta confermata. `pv_dichiarati` sostituisce la
    /// media se il giocatore ha tirato il dado vita fisico.
    pub fn applica(&self, p: &mut Personaggio, pv_dichiarati: Option<i32>) {
        if p.livello != self.da_livello {
            return; // proposta stantia: non applicare alla cieca
        }
        let guadagno = pv_dichiarati.unwrap_or(self.pv_guadagno_medio).max(1);
        p.livello = self.a_livello;
        p.pv_max += guadagno;
        p.pv += guadagno;
        p.xp = p.xp.max(XP_PER_LIVELLO[(self.a_livello - 1) as usize]);
    }
}

#[cfg(test)]
mod test {
    use super::*;

    fn mago() -> Personaggio {
        let mut c = CreazioneGuidata {
            nome: "Ciro".into(),
            classe_id: "mago".into(),
            classe: "Mago".into(),
            stirpe: "Umano".into(),
            caratteristiche: Some([8, 14, 13, 15, 12, 10]),
            dado_vita: 6,
            tipo_slot: Some(TipoSlot::Pieno),
            caratteristica_incantatore: Some(Caratteristica::Intelligenza),
            ts_competenti: vec![Caratteristica::Intelligenza, Caratteristica::Saggezza],
            ..Default::default()
        };
        c.competenze = vec!["Arcano".into(), "Percezione".into()];
        c.completa("pg1").unwrap()
    }

    #[test]
    fn creazione_guidata_e_derivati() {
        let p = mago();
        assert_eq!(p.pv_max, 7); // 6 + mod COS +1
        assert_eq!(p.classe_armatura, 12);
        assert_eq!(p.cd_incantesimi(), Some(12)); // 8+2+2
        assert_eq!(p.percezione_passiva(), 13);
        assert_eq!(p.slot_disponibili(1), 2);
        let incompleta = CreazioneGuidata::default();
        assert_eq!(incompleta.passi_mancanti().len(), 4);
        assert!(incompleta.completa("x").is_err());
    }

    #[test]
    fn slot_e_riposi() {
        let mut p = mago();
        assert!(p.usa_slot(1));
        assert!(p.usa_slot(1));
        assert!(!p.usa_slot(1)); // finiti
        p.pv = 3;
        assert!(p.riposo_breve(4));
        assert_eq!(p.pv, 7); // 3+4+1 tappato a max
        p.riposo_lungo();
        assert_eq!(p.slot_disponibili(1), 2);
        // Tabelle slot note.
        assert_eq!(slot_massimi(TipoSlot::Pieno, 5), [4, 3, 2, 0, 0, 0, 0, 0, 0]);
        assert_eq!(slot_massimi(TipoSlot::Mezzo, 1), [0; 9]);
        assert_eq!(slot_massimi(TipoSlot::Patto, 5)[2], 2);
    }

    #[test]
    fn salita_proposta_da_confermare() {
        let mut p = mago();
        assert!(p.aggiungi_xp(300));
        assert_eq!(p.livello, 1); // non sale da solo
        let proposta = proponi_salita(&p).unwrap();
        assert_eq!(proposta.a_livello, 2);
        assert_eq!(proposta.pv_guadagno_medio, 5); // media d6=4 +1
        proposta.applica(&mut p, None);
        assert_eq!(p.livello, 2);
        assert_eq!(p.pv_max, 12);
        // Proposta stantia non si riapplica.
        proposta.applica(&mut p, None);
        assert_eq!(p.livello, 2);
        assert_eq!(livello_da_xp(355_000), 20);
        assert_eq!(bonus_competenza(9), 4);
    }

    #[test]
    fn caratteristiche_generate_deterministiche() {
        let mut a = GeneratoreCasuale::nuovo(42);
        let mut b = GeneratoreCasuale::nuovo(42);
        assert_eq!(genera_caratteristiche(&mut a), genera_caratteristiche(&mut b));
        for v in genera_caratteristiche(&mut GeneratoreCasuale::nuovo(7)) {
            assert!((3..=18).contains(&v));
        }
    }
}
