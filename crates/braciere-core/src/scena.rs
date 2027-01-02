//! Validazione scena a piani: portali bidirezionali, piani raggiungibili,
//! controlli guidati dell'editor (porta su muro, scala con arrivo).
//! Equivalenza 4.3.0 (`scene.rs`): stessi problemi rilevati.

/// Portale tra piani (porta edificio, scala, passaggio).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Portale {
    pub id: String,
    pub da_piano: String,
    pub a_piano: String,
    /// Id del portale di ritorno (scala giù ↔ scala su, porta in/out).
    pub coppia: Option<String>,
    pub bloccato: bool,
    pub segreto: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ProblemaScena {
    PortaleVersoPianoIgnoto(String),
    CoppiaPortaleMancante(String),
    CoppiaPortaleNonReciproca(String),
    PianoIrraggiungibile(String),
    /// Porta posizionata dove non c'è un muro (controllo editor).
    PortaNonSuMuro(String),
    /// Scala senza arrivo sul piano di destinazione.
    ScalaSenzaArrivo(String),
}

/// Controlli guidati dell'editor: problemi non bloccanti ma segnalati.
/// Identica alla 4.3.0 (raggiungibilità dal primo piano via portali
/// non segreti).
pub fn valida_scena(piani: &[String], portali: &[Portale]) -> Vec<ProblemaScena> {
    let mut problemi = Vec::new();
    let noto = |id: &str| piani.iter().any(|p| p == id);
    for p in portali {
        if !noto(&p.da_piano) || !noto(&p.a_piano) {
            problemi.push(ProblemaScena::PortaleVersoPianoIgnoto(p.id.clone()));
        }
        if let Some(coppia_id) = &p.coppia {
            match portali.iter().find(|q| &q.id == coppia_id) {
                None => problemi.push(ProblemaScena::CoppiaPortaleMancante(p.id.clone())),
                Some(q) => {
                    if q.coppia.as_deref() != Some(p.id.as_str())
                        || q.da_piano != p.a_piano
                        || q.a_piano != p.da_piano
                    {
                        problemi.push(ProblemaScena::CoppiaPortaleNonReciproca(p.id.clone()));
                    }
                }
            }
        }
    }
    if let Some(primo) = piani.first() {
        let mut visti: Vec<String> = vec![primo.clone()];
        let mut cambiato = true;
        while cambiato {
            cambiato = false;
            for p in portali {
                if p.segreto {
                    continue;
                }
                if visti.contains(&p.da_piano) && !visti.contains(&p.a_piano) {
                    visti.push(p.a_piano.clone());
                    cambiato = true;
                }
            }
        }
        for piano in piani {
            if !visti.contains(piano) {
                problemi.push(ProblemaScena::PianoIrraggiungibile(piano.clone()));
            }
        }
    }
    problemi
}

/// Elemento posizionabile ai fini dei controlli editor: tipo e cella.
/// L'editor completo vive nel prototipo/UI; qui la regola pura.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TipoElementoScena {
    Muro,
    Porta,
    Finestra,
    Scala,
    Altro,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ElementoScena {
    pub id: String,
    pub tipo: TipoElementoScena,
    pub piano: i32,
    /// Cella griglia (quadretti).
    pub cella: (i32, i32),
}

/// Controlli editor su griglia: ogni porta/finestra deve stare su un muro
/// (stessa cella o cella adiacente con muro), ogni scala deve avere un
/// elemento scala sul piano di arrivo (±1) nella stessa cella o adiacente.
pub fn valida_elementi_editor(elementi: &[ElementoScena]) -> Vec<ProblemaScena> {
    let mut problemi = Vec::new();
    let vicino = |a: (i32, i32), b: (i32, i32)| (a.0 - b.0).abs() + (a.1 - b.1).abs() <= 1;
    for e in elementi {
        match e.tipo {
            TipoElementoScena::Porta | TipoElementoScena::Finestra => {
                let su_muro = elementi.iter().any(|m| {
                    m.tipo == TipoElementoScena::Muro
                        && m.piano == e.piano
                        && vicino(m.cella, e.cella)
                });
                if !su_muro {
                    problemi.push(ProblemaScena::PortaNonSuMuro(e.id.clone()));
                }
            }
            TipoElementoScena::Scala => {
                let arrivo = elementi.iter().any(|s| {
                    s.id != e.id
                        && s.tipo == TipoElementoScena::Scala
                        && (s.piano - e.piano).abs() == 1
                        && vicino(s.cella, e.cella)
                });
                if !arrivo {
                    problemi.push(ProblemaScena::ScalaSenzaArrivo(e.id.clone()));
                }
            }
            _ => {}
        }
    }
    problemi
}

#[cfg(test)]
mod test {
    use super::*;

    fn portale(id: &str, da: &str, a: &str, coppia: Option<&str>) -> Portale {
        Portale {
            id: id.into(),
            da_piano: da.into(),
            a_piano: a.into(),
            coppia: coppia.map(|s| s.into()),
            bloccato: false,
            segreto: false,
        }
    }

    // --- Equivalenza 4.3.0 ---

    #[test]
    fn equivalenza_portali_casa_ok() {
        let piani = vec!["esterno".into(), "terra".into(), "primo".into()];
        let portali = vec![
            portale("porta-in", "esterno", "terra", Some("porta-out")),
            portale("porta-out", "terra", "esterno", Some("porta-in")),
            portale("scala-su", "terra", "primo", Some("scala-giu")),
            portale("scala-giu", "primo", "terra", Some("scala-su")),
        ];
        assert!(valida_scena(&piani, &portali).is_empty());
    }

    #[test]
    fn equivalenza_scala_rotta_segnalata() {
        let piani = vec!["esterno".into(), "cantina".into()];
        let portali = vec![portale("scala", "esterno", "cantina", Some("manca"))];
        let problemi = valida_scena(&piani, &portali);
        assert!(problemi
            .iter()
            .any(|p| matches!(p, ProblemaScena::CoppiaPortaleMancante(_))));
    }

    // --- Controlli editor 5.0 ---

    #[test]
    fn controlli_editor_porta_e_scala() {
        let elementi = vec![
            ElementoScena { id: "muro-1".into(), tipo: TipoElementoScena::Muro, piano: 0, cella: (2, 0) },
            ElementoScena { id: "porta-ok".into(), tipo: TipoElementoScena::Porta, piano: 0, cella: (2, 0) },
            ElementoScena { id: "porta-volante".into(), tipo: TipoElementoScena::Porta, piano: 0, cella: (9, 9) },
            ElementoScena { id: "scala-su".into(), tipo: TipoElementoScena::Scala, piano: 0, cella: (5, 5) },
            ElementoScena { id: "scala-giu".into(), tipo: TipoElementoScena::Scala, piano: 1, cella: (5, 5) },
            ElementoScena { id: "scala-orfana".into(), tipo: TipoElementoScena::Scala, piano: 0, cella: (8, 8) },
        ];
        let problemi = valida_elementi_editor(&elementi);
        assert!(problemi.contains(&ProblemaScena::PortaNonSuMuro("porta-volante".into())));
        assert!(problemi.contains(&ProblemaScena::ScalaSenzaArrivo("scala-orfana".into())));
        assert_eq!(problemi.len(), 2);
    }
}
