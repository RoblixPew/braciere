//! Regole di combattimento pure: iniziativa, concentrazione, condizioni.

/// CD concentrazione: max(10, meta' del danno).
pub fn concentration_dc(damage: u32) -> u32 {
    std::cmp::max(10, damage / 2)
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Combatant {
    pub id: String,
    pub initiative: i32,
    pub dex: i32,
    /// Ordine di inserimento: spareggio stabile finale.
    pub seq: u32,
}

/// Ordina per iniziativa desc, destrezza desc, inserimento asc.
/// Ritorna gli id nell'ordine dei turni.
pub fn initiative_order(combatants: &[Combatant]) -> Vec<String> {
    let mut sorted: Vec<&Combatant> = combatants.iter().collect();
    sorted.sort_by(|a, b| {
        b.initiative
            .cmp(&a.initiative)
            .then(b.dex.cmp(&a.dex))
            .then(a.seq.cmp(&b.seq))
    });
    sorted.into_iter().map(|c| c.id.clone()).collect()
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ConditionTimer {
    pub name: String,
    /// Round in cui scade (incluso l'ultimo round attivo).
    pub expires_round: u32,
}

/// Condizioni ancora attive nel round dato; quelle scadute vanno segnalate.
pub fn active_conditions(timers: &[ConditionTimer], round: u32) -> Vec<String> {
    timers
        .iter()
        .filter(|t| round <= t.expires_round)
        .map(|t| t.name.clone())
        .collect()
}

pub fn expired_conditions(timers: &[ConditionTimer], round: u32) -> Vec<String> {
    timers
        .iter()
        .filter(|t| round == t.expires_round + 1)
        .map(|t| t.name.clone())
        .collect()
}

/// Fascia salute mostrata ai giocatori (mai HP esatti dei mostri).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum HealthBand {
    Intatto,
    Ferito,
    Malconcio,
    ATerra,
}

pub fn health_band(hp: i32, max_hp: i32) -> HealthBand {
    if max_hp <= 0 || hp <= 0 {
        return HealthBand::ATerra;
    }
    let pct = hp as f64 / max_hp as f64;
    if pct > 0.66 {
        HealthBand::Intatto
    } else if pct > 0.33 {
        HealthBand::Ferito
    } else {
        HealthBand::Malconcio
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn concentration() {
        assert_eq!(concentration_dc(0), 10);
        assert_eq!(concentration_dc(21), 10);
        assert_eq!(concentration_dc(22), 11);
        assert_eq!(concentration_dc(50), 25);
    }

    #[test]
    fn initiative_tiebreaks() {
        let cs = vec![
            Combatant { id: "a".into(), initiative: 15, dex: 10, seq: 0 },
            Combatant { id: "b".into(), initiative: 15, dex: 14, seq: 1 },
            Combatant { id: "c".into(), initiative: 20, dex: 8, seq: 2 },
            Combatant { id: "d".into(), initiative: 15, dex: 14, seq: 3 },
        ];
        assert_eq!(initiative_order(&cs), vec!["c", "b", "d", "a"]);
    }

    #[test]
    fn conditions_and_health() {
        let t = vec![ConditionTimer { name: "accecato".into(), expires_round: 3 }];
        assert_eq!(active_conditions(&t, 3).len(), 1);
        assert_eq!(active_conditions(&t, 4).len(), 0);
        assert_eq!(expired_conditions(&t, 4), vec!["accecato"]);
        assert_eq!(health_band(10, 10), HealthBand::Intatto);
        assert_eq!(health_band(5, 10), HealthBand::Ferito);
        assert_eq!(health_band(2, 10), HealthBand::Malconcio);
        assert_eq!(health_band(0, 10), HealthBand::ATerra);
    }
}
