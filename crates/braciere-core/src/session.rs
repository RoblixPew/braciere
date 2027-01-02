//! Protocollo sessione: codici, permessi (negati di default), rate limit.

/// Codice sessione `XXXXX-XXXXX` (alfabeto senza caratteri ambigui).
pub fn valid_session_code(code: &str) -> bool {
    let c = code.trim().to_ascii_uppercase();
    let parts: Vec<&str> = c.split('-').collect();
    if parts.len() != 2 {
        return false;
    }
    parts.iter().all(|p| {
        p.len() == 5
            && p.chars()
                .all(|ch| ch.is_ascii_alphanumeric() && !"01IO".contains(ch))
    })
}

/// Normalizza un codice digitato/incollato; None se non valido.
pub fn normalize_session_code(code: &str) -> Option<String> {
    let cleaned: String = code
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .collect::<String>()
        .to_ascii_uppercase();
    if cleaned.len() != 10 {
        return None;
    }
    let out = format!("{}-{}", &cleaned[..5], &cleaned[5..]);
    if valid_session_code(&out) {
        Some(out)
    } else {
        None
    }
}

/// Permessi giocatore: TUTTO negato di default, il DM concede.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct PlayerPermissions {
    pub move_token: bool,
    pub choose_target: bool,
    pub roll_dice: bool,
    pub chat: bool,
    pub voice: bool,
}

impl PlayerPermissions {
    pub fn denied() -> Self {
        Self::default()
    }
    pub fn can(&self, action: &str) -> bool {
        match action {
            "move" => self.move_token,
            "target" => self.choose_target,
            "roll" => self.roll_dice,
            "chat" => self.chat,
            "voice" => self.voice,
            _ => false,
        }
    }
}

/// Rate limit a finestra scorrevole semplice (messaggi per finestra).
#[derive(Debug, Clone)]
pub struct RateLimiter {
    pub max: u32,
    pub window_ms: u64,
    hits: Vec<u64>,
}

impl RateLimiter {
    pub fn new(max: u32, window_ms: u64) -> Self {
        Self { max, window_ms, hits: Vec::new() }
    }
    /// true se il messaggio a `now_ms` e' ammesso (e lo registra).
    pub fn allow(&mut self, now_ms: u64) -> bool {
        self.hits
            .retain(|&t| now_ms.saturating_sub(t) < self.window_ms);
        if (self.hits.len() as u32) >= self.max {
            return false;
        }
        self.hits.push(now_ms);
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn codes() {
        assert!(valid_session_code("ABCDE-23456"));
        assert!(!valid_session_code("ABCDE23456"));
        assert!(!valid_session_code("AB0DE-23456"));
        assert_eq!(
            normalize_session_code(" abcde 23456 ").as_deref(),
            Some("ABCDE-23456")
        );
        assert_eq!(normalize_session_code("corto"), None);
    }

    #[test]
    fn permissions_denied_by_default() {
        let p = PlayerPermissions::denied();
        for a in ["move", "target", "roll", "chat", "voice", "admin"] {
            assert!(!p.can(a), "{a}");
        }
    }

    #[test]
    fn rate_limit_window() {
        let mut rl = RateLimiter::new(3, 1000);
        assert!(rl.allow(0));
        assert!(rl.allow(100));
        assert!(rl.allow(200));
        assert!(!rl.allow(300));
        assert!(rl.allow(1101));
    }
}
