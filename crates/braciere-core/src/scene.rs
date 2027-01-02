//! Validazione scena a piani: portali bidirezionali, piani raggiungibili.

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Portal {
    pub id: String,
    pub from_floor: String,
    pub to_floor: String,
    /// Id del portale di ritorno (scala giu' <-> scala su, porta in/out).
    pub pair: Option<String>,
    pub locked: bool,
    pub secret: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SceneProblem {
    PortalToUnknownFloor(String),
    PortalPairMissing(String),
    PortalPairNotReciprocal(String),
    FloorUnreachable(String),
}

/// Controlli guidati dell'editor: problemi non bloccanti ma segnalati.
pub fn validate_scene(floors: &[String], portals: &[Portal]) -> Vec<SceneProblem> {
    let mut problems = Vec::new();
    let known = |id: &str| floors.iter().any(|f| f == id);
    for p in portals {
        if !known(&p.from_floor) || !known(&p.to_floor) {
            problems.push(SceneProblem::PortalToUnknownFloor(p.id.clone()));
        }
        if let Some(pair_id) = &p.pair {
            match portals.iter().find(|q| &q.id == pair_id) {
                None => problems.push(SceneProblem::PortalPairMissing(p.id.clone())),
                Some(q) => {
                    if q.pair.as_deref() != Some(p.id.as_str())
                        || q.from_floor != p.to_floor
                        || q.to_floor != p.from_floor
                    {
                        problems
                            .push(SceneProblem::PortalPairNotReciprocal(p.id.clone()));
                    }
                }
            }
        }
    }
    // Raggiungibilita' dal primo piano (esterno) via portali non segreti.
    if let Some(first) = floors.first() {
        let mut seen: Vec<String> = vec![first.clone()];
        let mut changed = true;
        while changed {
            changed = false;
            for p in portals {
                if p.secret {
                    continue;
                }
                if seen.contains(&p.from_floor) && !seen.contains(&p.to_floor) {
                    seen.push(p.to_floor.clone());
                    changed = true;
                }
            }
        }
        for f in floors {
            if !seen.contains(f) {
                problems.push(SceneProblem::FloorUnreachable(f.clone()));
            }
        }
    }
    problems
}

#[cfg(test)]
mod tests {
    use super::*;

    fn portal(id: &str, from: &str, to: &str, pair: Option<&str>) -> Portal {
        Portal {
            id: id.into(),
            from_floor: from.into(),
            to_floor: to.into(),
            pair: pair.map(|s| s.into()),
            locked: false,
            secret: false,
        }
    }

    #[test]
    fn house_portals_ok() {
        let floors = vec!["esterno".into(), "terra".into(), "primo".into()];
        let portals = vec![
            portal("porta-in", "esterno", "terra", Some("porta-out")),
            portal("porta-out", "terra", "esterno", Some("porta-in")),
            portal("scala-su", "terra", "primo", Some("scala-giu")),
            portal("scala-giu", "primo", "terra", Some("scala-su")),
        ];
        assert!(validate_scene(&floors, &portals).is_empty());
    }

    #[test]
    fn broken_stairs_flagged() {
        let floors = vec!["esterno".into(), "cantina".into()];
        let portals = vec![portal("scala", "esterno", "cantina", Some("manca"))];
        let problems = validate_scene(&floors, &portals);
        assert!(problems
            .iter()
            .any(|p| matches!(p, SceneProblem::PortalPairMissing(_))));
    }
}
