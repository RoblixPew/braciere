//! Formule dado: parsing, validazione, distribuzione esatta (convoluzione).
//! Nessuna estrazione: il risultato fisico lo decide il vassoio 3D.

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DiceTerm {
    pub count: u32,
    pub sides: u32,
    /// Tieni i `keep` piu' alti (kh) se `keep_high`, altrimenti i piu' bassi.
    pub keep: Option<(u32, bool)>,
}

#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct Formula {
    pub terms: Vec<DiceTerm>,
    pub modifier: i32,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum FormulaError {
    Empty,
    BadTerm(String),
    TooManyDice,
    BadSides,
    BadKeep,
}

/// Analizza formule tipo `2d6+3`, `4d6kh3`, `1d20-1`, `d8`, `2d6+1d4+2`.
/// Vantaggio/svantaggio sono `2d20kh1` / `2d20kl1`.
pub fn parse_formula(input: &str) -> Result<Formula, FormulaError> {
    let s: String = input.chars().filter(|c| !c.is_whitespace()).collect();
    if s.is_empty() {
        return Err(FormulaError::Empty);
    }
    let mut formula = Formula::default();
    let mut sign: i64 = 1;
    let mut cur = String::new();
    let mut parts: Vec<(i64, String)> = Vec::new();
    for ch in s.chars() {
        if ch == '+' || ch == '-' {
            if !cur.is_empty() {
                parts.push((sign, std::mem::take(&mut cur)));
            } else if !parts.is_empty() {
                return Err(FormulaError::BadTerm(s.clone()));
            }
            sign = if ch == '+' { 1 } else { -1 };
        } else {
            cur.push(ch);
        }
    }
    if cur.is_empty() {
        return Err(FormulaError::BadTerm(s));
    }
    parts.push((sign, cur));

    let mut total_dice: u32 = 0;
    for (sign, part) in parts {
        let lower = part.to_ascii_lowercase();
        if let Some(dpos) = lower.find('d') {
            if sign < 0 {
                return Err(FormulaError::BadTerm(part));
            }
            let count: u32 = if dpos == 0 {
                1
            } else {
                lower[..dpos]
                    .parse()
                    .map_err(|_| FormulaError::BadTerm(part.clone()))?
            };
            let rest = &lower[dpos + 1..];
            let (sides_s, keep) = if let Some(kpos) = rest.find('k') {
                let mode = rest.as_bytes().get(kpos + 1).copied();
                let keep_n: u32 = rest[kpos + 2..]
                    .parse()
                    .map_err(|_| FormulaError::BadKeep)?;
                let high = match mode {
                    Some(b'h') => true,
                    Some(b'l') => false,
                    _ => return Err(FormulaError::BadKeep),
                };
                (&rest[..kpos], Some((keep_n, high)))
            } else {
                (rest, None)
            };
            let sides: u32 = sides_s
                .parse()
                .map_err(|_| FormulaError::BadTerm(part.clone()))?;
            if !(2..=1000).contains(&sides) {
                return Err(FormulaError::BadSides);
            }
            if count == 0 || count > 100 {
                return Err(FormulaError::TooManyDice);
            }
            if let Some((k, _)) = keep {
                if k == 0 || k > count {
                    return Err(FormulaError::BadKeep);
                }
            }
            total_dice += count;
            if total_dice > 200 {
                return Err(FormulaError::TooManyDice);
            }
            formula.terms.push(DiceTerm { count, sides, keep });
        } else {
            let n: i64 = lower
                .parse()
                .map_err(|_| FormulaError::BadTerm(part.clone()))?;
            formula.modifier += (sign * n) as i32;
        }
    }
    if formula.terms.is_empty() {
        return Err(FormulaError::Empty);
    }
    Ok(formula)
}

impl Formula {
    pub fn min(&self) -> i32 {
        let mut m = self.modifier;
        for t in &self.terms {
            let kept = t.keep.map(|(k, _)| k).unwrap_or(t.count);
            m += kept as i32;
        }
        m
    }
    pub fn max(&self) -> i32 {
        let mut m = self.modifier;
        for t in &self.terms {
            let kept = t.keep.map(|(k, _)| k).unwrap_or(t.count);
            m += (kept * t.sides) as i32;
        }
        m
    }
    /// Media esatta. Per kh/kl usa enumerazione se lo spazio e' piccolo,
    /// altrimenti approssimazione dichiarata via simulazione deterministica.
    pub fn mean(&self) -> f64 {
        let mut mean = self.modifier as f64;
        for t in &self.terms {
            mean += term_mean(t);
        }
        mean
    }
}

fn term_mean(t: &DiceTerm) -> f64 {
    match t.keep {
        None => t.count as f64 * (t.sides as f64 + 1.0) / 2.0,
        Some((k, high)) => {
            // Enumerazione esatta se sides^count <= 2_000_000.
            let space = (t.sides as u64).checked_pow(t.count).unwrap_or(u64::MAX);
            if space <= 2_000_000 {
                let mut sum: u128 = 0;
                let mut rolls = vec![1u32; t.count as usize];
                loop {
                    let mut sorted = rolls.clone();
                    sorted.sort_unstable();
                    let kept: u32 = if high {
                        sorted.iter().rev().take(k as usize).sum()
                    } else {
                        sorted.iter().take(k as usize).sum()
                    };
                    sum += kept as u128;
                    // incrementa in base `sides`
                    let mut i = 0;
                    loop {
                        if i >= rolls.len() {
                            return sum as f64 / space as f64;
                        }
                        rolls[i] += 1;
                        if rolls[i] > t.sides {
                            rolls[i] = 1;
                            i += 1;
                        } else {
                            break;
                        }
                    }
                }
            }
            // Approssimazione: media dei k migliori attesi (ordine statistico).
            let n = t.count as f64;
            let mut approx = 0.0;
            for rank in 1..=k {
                let q = if high {
                    (n - rank as f64 + 1.0) / (n + 1.0)
                } else {
                    rank as f64 / (n + 1.0)
                };
                approx += 1.0 + q * (t.sides as f64 - 1.0);
            }
            approx
        }
    }
}

/// Distribuzione esatta (valore -> conteggio) per formule senza kh/kl,
/// con tetto di sicurezza. Ritorna None se troppo grande o con keep.
pub fn distribution(f: &Formula) -> Option<Vec<(i32, u128)>> {
    if f.terms.iter().any(|t| t.keep.is_some()) {
        return None;
    }
    let span = (f.max() - f.min()) as usize;
    if span > 10_000 {
        return None;
    }
    let mut counts: Vec<u128> = vec![1];
    let mut offset = 0i32;
    for t in &f.terms {
        for _ in 0..t.count {
            let mut next = vec![0u128; counts.len() + t.sides as usize - 1];
            for (i, &c) in counts.iter().enumerate() {
                if c == 0 {
                    continue;
                }
                for face in 1..=t.sides as usize {
                    next[i + face - 1] += c;
                }
            }
            counts = next;
            offset += 1;
        }
    }
    Some(
        counts
            .into_iter()
            .enumerate()
            .map(|(i, c)| (offset + f.modifier + i as i32, c))
            .collect(),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_basic_and_modifier() {
        let f = parse_formula("2d6+3").unwrap();
        assert_eq!(f.terms.len(), 1);
        assert_eq!(f.modifier, 3);
        assert_eq!(f.min(), 5);
        assert_eq!(f.max(), 15);
        assert!((f.mean() - 10.0).abs() < 1e-9);
    }

    #[test]
    fn parse_keep_and_advantage() {
        let f = parse_formula("4d6kh3").unwrap();
        assert_eq!(f.min(), 3);
        assert_eq!(f.max(), 18);
        // Media nota di 4d6kh3: circa 12.24
        assert!((f.mean() - 12.2446).abs() < 0.01, "{}", f.mean());
        let adv = parse_formula("2d20kh1").unwrap();
        assert!((adv.mean() - 13.825).abs() < 0.01, "{}", adv.mean());
        let dis = parse_formula("2d20kl1").unwrap();
        assert!((dis.mean() - 7.175).abs() < 0.01, "{}", dis.mean());
    }

    #[test]
    fn parse_rejects_garbage() {
        assert!(parse_formula("").is_err());
        assert!(parse_formula("2d").is_err());
        assert!(parse_formula("2d6kh9").is_err());
        assert!(parse_formula("999d6").is_err());
        assert!(parse_formula("2x6").is_err());
        assert!(parse_formula("-2d6").is_err());
    }

    #[test]
    fn distribution_2d6() {
        let f = parse_formula("2d6").unwrap();
        let d = distribution(&f).unwrap();
        assert_eq!(d.len(), 11);
        assert_eq!(d[0], (2, 1));
        assert_eq!(d[5], (7, 6));
        assert_eq!(d.iter().map(|(_, c)| c).sum::<u128>(), 36);
    }
}
