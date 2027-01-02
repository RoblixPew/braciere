//! Formule dado: parsing, validazione, distribuzione, valutazione delle
//! facce fisiche. Equivalenza 4.3.0 (`crates/braciere-core/src/dice.rs`):
//! stessi limiti, stessa media, stessa distribuzione.
//!
//! Confine importante: qui NON si estraggono risultati. Il tiro vero è
//! fisica 3D prepara-agita-rilascia, faccia letta a dado fermo; il nucleo
//! valida la formula e applica kh/kl/vantaggio **dopo** la lettura fisica
//! ([`Formula::valuta`]).

/// Un termine `NdF` con eventuale keep-high/keep-low (`kh`/`kl`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TermineDado {
    pub quantita: u32,
    pub facce: u32,
    /// `Some((k, true))` = tieni i k più alti (kh), `Some((k, false))` =
    /// tieni i k più bassi (kl). Vantaggio = `2d20kh1`, svantaggio =
    /// `2d20kl1`.
    pub tieni: Option<(u32, bool)>,
}

#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct Formula {
    pub termini: Vec<TermineDado>,
    pub modificatore: i32,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ErroreFormula {
    Vuota,
    TermineNonValido(String),
    TroppiDadi,
    FacceNonValide,
    TieniNonValido,
    /// Facce fisiche fornite a `valuta` non coerenti con la formula.
    FacceIncoerenti(String),
}

/// Analizza formule tipo `2d6+3`, `4d6kh3`, `1d20-1`, `d8`, `2d6+1d4+2`.
/// Stesse regole della 4.3.0: facce 2..=1000, max 100 dadi per termine,
/// max 200 dadi totali, niente termini dado negativi.
pub fn analizza_formula(input: &str) -> Result<Formula, ErroreFormula> {
    let s: String = input.chars().filter(|c| !c.is_whitespace()).collect();
    if s.is_empty() {
        return Err(ErroreFormula::Vuota);
    }
    let mut formula = Formula::default();
    let mut segno: i64 = 1;
    let mut corrente = String::new();
    let mut parti: Vec<(i64, String)> = Vec::new();
    for ch in s.chars() {
        if ch == '+' || ch == '-' {
            if !corrente.is_empty() {
                parti.push((segno, std::mem::take(&mut corrente)));
            } else if !parti.is_empty() {
                return Err(ErroreFormula::TermineNonValido(s.clone()));
            }
            segno = if ch == '+' { 1 } else { -1 };
        } else {
            corrente.push(ch);
        }
    }
    if corrente.is_empty() {
        return Err(ErroreFormula::TermineNonValido(s));
    }
    parti.push((segno, corrente));

    let mut dadi_totali: u32 = 0;
    for (segno, parte) in parti {
        let minuscolo = parte.to_ascii_lowercase();
        if let Some(pos_d) = minuscolo.find('d') {
            if segno < 0 {
                return Err(ErroreFormula::TermineNonValido(parte));
            }
            let quantita: u32 = if pos_d == 0 {
                1
            } else {
                minuscolo[..pos_d]
                    .parse()
                    .map_err(|_| ErroreFormula::TermineNonValido(parte.clone()))?
            };
            let resto = &minuscolo[pos_d + 1..];
            let (facce_s, tieni) = if let Some(pos_k) = resto.find('k') {
                let modo = resto.as_bytes().get(pos_k + 1).copied();
                let k: u32 = resto[pos_k + 2..]
                    .parse()
                    .map_err(|_| ErroreFormula::TieniNonValido)?;
                let alti = match modo {
                    Some(b'h') => true,
                    Some(b'l') => false,
                    _ => return Err(ErroreFormula::TieniNonValido),
                };
                (&resto[..pos_k], Some((k, alti)))
            } else {
                (resto, None)
            };
            let facce: u32 = facce_s
                .parse()
                .map_err(|_| ErroreFormula::TermineNonValido(parte.clone()))?;
            if !(2..=1000).contains(&facce) {
                return Err(ErroreFormula::FacceNonValide);
            }
            if quantita == 0 || quantita > 100 {
                return Err(ErroreFormula::TroppiDadi);
            }
            if let Some((k, _)) = tieni {
                if k == 0 || k > quantita {
                    return Err(ErroreFormula::TieniNonValido);
                }
            }
            dadi_totali += quantita;
            if dadi_totali > 200 {
                return Err(ErroreFormula::TroppiDadi);
            }
            formula.termini.push(TermineDado {
                quantita,
                facce,
                tieni,
            });
        } else {
            let n: i64 = minuscolo
                .parse()
                .map_err(|_| ErroreFormula::TermineNonValido(parte.clone()))?;
            formula.modificatore += (segno * n) as i32;
        }
    }
    if formula.termini.is_empty() {
        return Err(ErroreFormula::Vuota);
    }
    Ok(formula)
}

/// Esito di un tiro fisico valutato: totale, facce tenute e scartate
/// (per mostrarle in cronologia, es. il d20 scartato dal vantaggio).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EsitoTiro {
    pub totale: i32,
    pub tenute: Vec<u32>,
    pub scartate: Vec<u32>,
    pub modificatore: i32,
}

impl Formula {
    /// Formula vantaggio: `2d20kh1` + modificatore.
    pub fn vantaggio(modificatore: i32) -> Self {
        Formula {
            termini: vec![TermineDado {
                quantita: 2,
                facce: 20,
                tieni: Some((1, true)),
            }],
            modificatore,
        }
    }

    /// Formula svantaggio: `2d20kl1` + modificatore.
    pub fn svantaggio(modificatore: i32) -> Self {
        Formula {
            termini: vec![TermineDado {
                quantita: 2,
                facce: 20,
                tieni: Some((1, false)),
            }],
            modificatore,
        }
    }

    /// Dadi fisici da preparare nel vassoio, in ordine di termine:
    /// es. `2d6+1d4` → `[6, 6, 4]`.
    pub fn dadi_da_lanciare(&self) -> Vec<u32> {
        let mut out = Vec::new();
        for t in &self.termini {
            out.extend(std::iter::repeat_n(t.facce, t.quantita as usize));
        }
        out
    }

    /// Applica kh/kl e modificatore alle facce lette a dado fermo.
    /// `facce` è nell'ordine di [`Formula::dadi_da_lanciare`]; ogni faccia
    /// deve stare in `1..=facce_del_dado`, altrimenti errore (mai un
    /// valore indovinato o clampato in silenzio).
    pub fn valuta(&self, facce: &[u32]) -> Result<EsitoTiro, ErroreFormula> {
        let attese = self.dadi_da_lanciare();
        if facce.len() != attese.len() {
            return Err(ErroreFormula::FacceIncoerenti(format!(
                "attese {} facce, ricevute {}",
                attese.len(),
                facce.len()
            )));
        }
        for (faccia, max) in facce.iter().zip(&attese) {
            if *faccia == 0 || faccia > max {
                return Err(ErroreFormula::FacceIncoerenti(format!(
                    "faccia {faccia} fuori da 1..={max}"
                )));
            }
        }
        let mut tenute = Vec::new();
        let mut scartate = Vec::new();
        let mut indice = 0usize;
        for t in &self.termini {
            let gruppo = &facce[indice..indice + t.quantita as usize];
            indice += t.quantita as usize;
            match t.tieni {
                None => tenute.extend_from_slice(gruppo),
                Some((k, alti)) => {
                    let mut ordinate: Vec<u32> = gruppo.to_vec();
                    ordinate.sort_unstable();
                    if alti {
                        ordinate.reverse();
                    }
                    tenute.extend_from_slice(&ordinate[..k as usize]);
                    scartate.extend_from_slice(&ordinate[k as usize..]);
                }
            }
        }
        let totale = tenute.iter().map(|f| *f as i32).sum::<i32>() + self.modificatore;
        Ok(EsitoTiro {
            totale,
            tenute,
            scartate,
            modificatore: self.modificatore,
        })
    }

    pub fn minimo(&self) -> i32 {
        let mut m = self.modificatore;
        for t in &self.termini {
            m += t.tieni.map(|(k, _)| k).unwrap_or(t.quantita) as i32;
        }
        m
    }

    pub fn massimo(&self) -> i32 {
        let mut m = self.modificatore;
        for t in &self.termini {
            let tenuti = t.tieni.map(|(k, _)| k).unwrap_or(t.quantita);
            m += (tenuti * t.facce) as i32;
        }
        m
    }

    /// Media esatta (enumerazione per kh/kl se lo spazio è piccolo,
    /// altrimenti approssimazione dichiarata via ordine statistico).
    /// Identica alla 4.3.0.
    pub fn media(&self) -> f64 {
        let mut media = self.modificatore as f64;
        for t in &self.termini {
            media += media_termine(t);
        }
        media
    }

    /// Testo canonico della formula (per cronologia/nomi tiro).
    pub fn testo(&self) -> String {
        let mut out = String::new();
        for (i, t) in self.termini.iter().enumerate() {
            if i > 0 {
                out.push('+');
            }
            out.push_str(&format!("{}d{}", t.quantita, t.facce));
            if let Some((k, alti)) = t.tieni {
                out.push_str(if alti { "kh" } else { "kl" });
                out.push_str(&k.to_string());
            }
        }
        if self.modificatore > 0 {
            out.push_str(&format!("+{}", self.modificatore));
        } else if self.modificatore < 0 {
            out.push_str(&self.modificatore.to_string());
        }
        out
    }
}

fn media_termine(t: &TermineDado) -> f64 {
    match t.tieni {
        None => t.quantita as f64 * (t.facce as f64 + 1.0) / 2.0,
        Some((k, alti)) => {
            let spazio = (t.facce as u64).checked_pow(t.quantita).unwrap_or(u64::MAX);
            if spazio <= 2_000_000 {
                let mut somma: u128 = 0;
                let mut tiri = vec![1u32; t.quantita as usize];
                loop {
                    let mut ordinati = tiri.clone();
                    ordinati.sort_unstable();
                    let tenuti: u32 = if alti {
                        ordinati.iter().rev().take(k as usize).sum()
                    } else {
                        ordinati.iter().take(k as usize).sum()
                    };
                    somma += tenuti as u128;
                    let mut i = 0;
                    loop {
                        if i >= tiri.len() {
                            return somma as f64 / spazio as f64;
                        }
                        tiri[i] += 1;
                        if tiri[i] > t.facce {
                            tiri[i] = 1;
                            i += 1;
                        } else {
                            break;
                        }
                    }
                }
            }
            let n = t.quantita as f64;
            let mut approssimata = 0.0;
            for rango in 1..=k {
                let q = if alti {
                    (n - rango as f64 + 1.0) / (n + 1.0)
                } else {
                    rango as f64 / (n + 1.0)
                };
                approssimata += 1.0 + q * (t.facce as f64 - 1.0);
            }
            approssimata
        }
    }
}

/// Distribuzione esatta (valore → conteggio) per formule senza kh/kl,
/// con tetto di sicurezza. `None` se troppo grande o con keep.
/// Identica alla 4.3.0.
pub fn distribuzione(f: &Formula) -> Option<Vec<(i32, u128)>> {
    if f.termini.iter().any(|t| t.tieni.is_some()) {
        return None;
    }
    let ampiezza = (f.massimo() - f.minimo()) as usize;
    if ampiezza > 10_000 {
        return None;
    }
    let mut conteggi: Vec<u128> = vec![1];
    let mut offset = 0i32;
    for t in &f.termini {
        for _ in 0..t.quantita {
            let mut prossimo = vec![0u128; conteggi.len() + t.facce as usize - 1];
            for (i, &c) in conteggi.iter().enumerate() {
                if c == 0 {
                    continue;
                }
                for faccia in 1..=t.facce as usize {
                    prossimo[i + faccia - 1] += c;
                }
            }
            conteggi = prossimo;
            offset += 1;
        }
    }
    Some(
        conteggi
            .into_iter()
            .enumerate()
            .map(|(i, c)| (offset + f.modificatore + i as i32, c))
            .collect(),
    )
}

/// Statistica chi-quadrato di una serie di facce fisiche contro la
/// distribuzione uniforme: serve al test di equità in CI (architettura
/// §3: un dado truccato dalla geometria deve saltare fuori in CI).
/// `None` se la serie è vuota o contiene facce fuori range.
pub fn chi_quadrato(facce: &[u32], lati: u32) -> Option<f64> {
    if facce.is_empty() || lati < 2 || facce.iter().any(|f| *f == 0 || *f > lati) {
        return None;
    }
    let mut osservati = vec![0u64; lati as usize];
    for f in facce {
        osservati[(f - 1) as usize] += 1;
    }
    let atteso = facce.len() as f64 / lati as f64;
    Some(
        osservati
            .iter()
            .map(|o| {
                let d = *o as f64 - atteso;
                d * d / atteso
            })
            .sum(),
    )
}

/// Voce di cronologia tiri (nome del tiro importante, stella): modello
/// puro, la UI la mostra/filtra.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TiroRegistrato {
    pub nome: String,
    pub formula: String,
    pub totale: i32,
    pub tenute: Vec<u32>,
    pub scartate: Vec<u32>,
    pub preferito: bool,
    /// Istante logico (secondi epoch o contatore sessione): il nucleo
    /// non legge l'orologio, lo riceve.
    pub istante: u64,
}

#[cfg(test)]
mod test {
    use super::*;

    // --- Equivalenza 4.3.0: stessi casi dei test dice.rs originali ---

    #[test]
    fn equivalenza_parse_base_e_modificatore() {
        let f = analizza_formula("2d6+3").unwrap();
        assert_eq!(f.termini.len(), 1);
        assert_eq!(f.modificatore, 3);
        assert_eq!(f.minimo(), 5);
        assert_eq!(f.massimo(), 15);
        assert!((f.media() - 10.0).abs() < 1e-9);
    }

    #[test]
    fn equivalenza_keep_e_vantaggio() {
        let f = analizza_formula("4d6kh3").unwrap();
        assert_eq!(f.minimo(), 3);
        assert_eq!(f.massimo(), 18);
        assert!((f.media() - 12.2446).abs() < 0.01, "{}", f.media());
        let vantaggio = analizza_formula("2d20kh1").unwrap();
        assert!((vantaggio.media() - 13.825).abs() < 0.01, "{}", vantaggio.media());
        let svantaggio = analizza_formula("2d20kl1").unwrap();
        assert!((svantaggio.media() - 7.175).abs() < 0.01, "{}", svantaggio.media());
    }

    #[test]
    fn equivalenza_rifiuta_spazzatura() {
        assert!(analizza_formula("").is_err());
        assert!(analizza_formula("2d").is_err());
        assert!(analizza_formula("2d6kh9").is_err());
        assert!(analizza_formula("999d6").is_err());
        assert!(analizza_formula("2x6").is_err());
        assert!(analizza_formula("-2d6").is_err());
    }

    #[test]
    fn equivalenza_distribuzione_2d6() {
        let f = analizza_formula("2d6").unwrap();
        let d = distribuzione(&f).unwrap();
        assert_eq!(d.len(), 11);
        assert_eq!(d[0], (2, 1));
        assert_eq!(d[5], (7, 6));
        assert_eq!(d.iter().map(|(_, c)| c).sum::<u128>(), 36);
    }

    // --- Nuovo in 5.0: valutazione facce fisiche ---

    #[test]
    fn valuta_kh_kl_vantaggio_svantaggio() {
        let f = analizza_formula("4d6kh3+2").unwrap();
        let esito = f.valuta(&[6, 1, 4, 5]).unwrap();
        assert_eq!(esito.totale, 6 + 5 + 4 + 2);
        assert_eq!(esito.tenute, vec![6, 5, 4]);
        assert_eq!(esito.scartate, vec![1]);

        let vantaggio = Formula::vantaggio(5);
        let esito = vantaggio.valuta(&[3, 17]).unwrap();
        assert_eq!(esito.totale, 22);
        assert_eq!(esito.scartate, vec![3]);

        let svantaggio = Formula::svantaggio(-1);
        assert_eq!(svantaggio.valuta(&[3, 17]).unwrap().totale, 2);

        let mista = analizza_formula("2d6+1d4-1").unwrap();
        assert_eq!(mista.dadi_da_lanciare(), vec![6, 6, 4]);
        assert_eq!(mista.valuta(&[6, 6, 4]).unwrap().totale, 15);
        assert_eq!(mista.testo(), "2d6+1d4-1");
    }

    #[test]
    fn valuta_rifiuta_facce_incoerenti() {
        let f = analizza_formula("2d6").unwrap();
        assert!(f.valuta(&[6]).is_err());
        assert!(f.valuta(&[6, 7]).is_err());
        assert!(f.valuta(&[0, 3]).is_err());
    }

    #[test]
    fn chi_quadrato_equita() {
        // Serie perfettamente uniforme: chi-quadrato 0.
        let uniforme: Vec<u32> = (0..600).map(|i| (i % 6) + 1).collect();
        assert!(chi_quadrato(&uniforme, 6).unwrap() < 1e-9);
        // Dado truccato (sempre 6): statistica enorme.
        let truccato = vec![6u32; 600];
        assert!(chi_quadrato(&truccato, 6).unwrap() > 1000.0);
        assert!(chi_quadrato(&[], 6).is_none());
        assert!(chi_quadrato(&[7], 6).is_none());
    }
}
