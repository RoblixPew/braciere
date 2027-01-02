//! Validazione snapshot giocatori: i segreti del DM non devono viaggiare.

/// Chiavi che non devono mai comparire in uno snapshot per giocatori.
pub const SECRET_KEYS: &[&str] = &[
    "notes",
    "dmNotes",
    "secret",
    "secrets",
    "hidden",
    "trap",
    "traps",
    "spilli",
    "diary",
    "journal",
    "exactHp",
    "statBlock",
];

/// true se la chiave (a qualunque livello, confronto esatto) e' segreta.
pub fn is_secret_key(key: &str) -> bool {
    SECRET_KEYS.contains(&key)
}

/// Cerca chiavi segrete in un testo JSON serializzato (controllo rapido
/// prima dell'invio; il filtro vero resta la whitelist lato DM).
pub fn json_contains_secret_key(json: &str) -> Option<&'static str> {
    for key in SECRET_KEYS {
        let needle = format!("\"{key}\"");
        if json.contains(&needle) {
            return Some(key);
        }
    }
    None
}

/// Una pedina e' visibile ai giocatori solo se non nascosta e fuori nebbia.
pub fn token_visible(hidden: bool, under_fog: bool) -> bool {
    !hidden && !under_fog
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn secret_keys_detected() {
        assert!(is_secret_key("dmNotes"));
        assert!(!is_secret_key("name"));
        assert_eq!(
            json_contains_secret_key(r#"{"name":"x","diary":[]}"#),
            Some("diary")
        );
        assert_eq!(json_contains_secret_key(r#"{"name":"x"}"#), None);
        assert!(token_visible(false, false));
        assert!(!token_visible(true, false));
        assert!(!token_visible(false, true));
    }
}
