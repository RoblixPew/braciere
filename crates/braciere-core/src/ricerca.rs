//! Ricerca italiana per contenuti e Guida DM (blocco D): normalizzazione
//! accenti/maiuscole, plurali leggeri, sinonimi di concetto («re» →
//! monarchia, «dio del mare» → divinità del mare), fuzzy con distanza di
//! Levenshtein limitata. Zero dipendenze, deterministica: a parità di
//! punteggio l'ordine è quello del catalogo (stabile tra piattaforme).

/// Normalizza per la ricerca: minuscolo, accenti rimossi, apostrofi e
/// punteggiatura → spazi, spazi collassati. «Città» = «citta».
pub fn normalizza(testo: &str) -> String {
    let mut out = String::with_capacity(testo.len());
    let mut spazio = true;
    for c in testo.chars() {
        let c = c.to_lowercase().next().unwrap_or(c);
        let c = match c {
            'à' | 'á' | 'â' | 'ä' => 'a',
            'è' | 'é' | 'ê' | 'ë' => 'e',
            'ì' | 'í' | 'î' | 'ï' => 'i',
            'ò' | 'ó' | 'ô' | 'ö' => 'o',
            'ù' | 'ú' | 'û' | 'ü' => 'u',
            'ç' => 'c',
            'ñ' => 'n',
            altro => altro,
        };
        if c.is_alphanumeric() {
            out.push(c);
            spazio = false;
        } else if !spazio {
            out.push(' ');
            spazio = true;
        }
    }
    out.trim_end().to_string()
}

/// Radice leggera italiana: taglia desinenze comuni (plurali/femminili)
/// solo su parole abbastanza lunghe da non creare collisioni banali.
/// «mostri»→«mostr», «mostro»→«mostr», «magie»→«magi», «magia»→«magi».
pub fn radice(parola: &str) -> &str {
    let p = parola;
    if p.len() >= 5 {
        for suffisso in ["amente", "azioni", "azione", "mente", "ando", "endo"] {
            if let Some(r) = p.strip_suffix(suffisso) {
                if r.len() >= 3 {
                    return r;
                }
            }
        }
    }
    // Plurali in -ghi/-ghe: draghi→drag (come drago→drag), lunghi→lung.
    if p.len() >= 5 && (p.ends_with("ghi") || p.ends_with("ghe")) {
        return &p[..p.len() - 2];
    }
    if p.len() >= 4 {
        let ultimo = p.chars().last().unwrap();
        if matches!(ultimo, 'a' | 'e' | 'i' | 'o') {
            return &p[..p.len() - ultimo.len_utf8()];
        }
    }
    p
}

fn parole(testo_normalizzato: &str) -> Vec<&str> {
    testo_normalizzato.split_whitespace().collect()
}

/// Sinonimi di concetto: cercare la parola colloquiale o opposta deve
/// trovare la voce giusta (manuale 5.0). Chiave normalizzata → termini
/// aggiuntivi cercati insieme alla query.
pub const SINONIMI: &[(&str, &[&str])] = &[
    ("re", &["monarchia", "sovrano", "corona"]),
    ("regina", &["monarchia", "sovrano", "corona"]),
    ("dio", &["divinita", "culto"]),
    ("dea", &["divinita", "culto"]),
    ("mare", &["ondaris", "maree", "navigazione"]),
    ("morte", &["threnal", "trapasso", "lutto"]),
    ("guerra", &["vardun", "battaglia"]),
    ("fuoco", &["pyrath", "forgia", "fiamme"]),
    ("ladro", &["qirath", "furto", "gergo ladresco"]),
    ("soldi", &["monete", "prezzi", "commercio"]),
    ("oro", &["monete", "mo"]),
    ("cura", &["guarigione", "punti vita"]),
    ("guarire", &["guarigione", "cura ferite"]),
    ("veleno", &["avvelenato", "tossina"]),
    ("drago", &["draconico", "draghi"]),
    ("elfo", &["elfico", "elfi"]),
    ("nano", &["nanico", "nani", "rune"]),
    ("orco", &["orchesco", "orchi"]),
    ("neutrale vero", &["neutrale", "equilibrio"]),
    ("paladino", &["legale buono", "giuramento"]),
    ("tiranno", &["tirannia", "morvain", "dominio"]),
    ("tempesta", &["zevra", "fulmine"]),
    ("fortuna", &["orveth", "caso", "tessara"]),
    ("giustizia", &["haluna", "legge", "giuramenti"]),
    ("lingua", &["lingue", "idioma", "dialetti"]),
    ("governo", &["regno", "potere", "forme di governo"]),
    ("regno", &["governo", "monarchia"]),
    ("incantesimo", &["magia", "magie"]),
    ("magia", &["incantesimi", "magie"]),
    ("mostro", &["bestiario", "creatura"]),
    ("png", &["npc", "abitanti", "personaggi"]),
    ("npc", &["png", "abitanti"]),
    ("negozio", &["mercante", "prezzi", "bottega"]),
    ("bottino", &["tesoro", "loot"]),
    ("riposo", &["recupero", "dadi vita"]),
    ("iniziativa", &["turni", "round"]),
];

/// Espande la query con i sinonimi (frasi intere prima delle parole).
pub fn espandi_sinonimi(query_normalizzata: &str) -> Vec<String> {
    let mut termini: Vec<String> = vec![query_normalizzata.to_string()];
    for (chiave, sinonimi) in SINONIMI {
        let presente = if chiave.contains(' ') {
            query_normalizzata.contains(chiave)
        } else {
            parole(query_normalizzata).contains(chiave)
        };
        if presente {
            for s in *sinonimi {
                if !termini.iter().any(|t| t == s) {
                    termini.push(s.to_string());
                }
            }
        }
    }
    termini
}

/// Distanza di Levenshtein con tetto: `None` se supera `massima`.
pub fn distanza(a: &str, b: &str, massima: usize) -> Option<usize> {
    let a: Vec<char> = a.chars().collect();
    let b: Vec<char> = b.chars().collect();
    if a.len().abs_diff(b.len()) > massima {
        return None;
    }
    let mut prec: Vec<usize> = (0..=b.len()).collect();
    let mut corr = vec![0usize; b.len() + 1];
    for i in 1..=a.len() {
        corr[0] = i;
        let mut minimo = corr[0];
        for j in 1..=b.len() {
            let costo = if a[i - 1] == b[j - 1] { 0 } else { 1 };
            corr[j] = (prec[j] + 1).min(corr[j - 1] + 1).min(prec[j - 1] + costo);
            minimo = minimo.min(corr[j]);
        }
        if minimo > massima {
            return None;
        }
        std::mem::swap(&mut prec, &mut corr);
    }
    if prec[b.len()] <= massima {
        Some(prec[b.len()])
    } else {
        None
    }
}

/// Punteggio di una voce contro la query (0 = nessun match).
/// Pesi: titolo esatto > prefisso > parola titolo > sinonimi/tag >
/// corpo; fuzzy solo su parole titolo/sinonimi (evita falsi positivi
/// dal corpo lungo). Query vuota → 1 (mostra tutto, ordine catalogo).
pub fn punteggio(query: &str, titolo: &str, sinonimi: &[String], corpo: &str) -> u32 {
    let q = normalizza(query);
    if q.is_empty() {
        return 1;
    }
    let t = normalizza(titolo);
    let sin: Vec<String> = sinonimi.iter().map(|s| normalizza(s)).collect();
    let c = normalizza(corpo);
    let mut punti = 0u32;
    for termine in espandi_sinonimi(&q) {
        let principale = termine == q;
        let peso = if principale { 1 } else { 0 }; // sinonimi: punteggio ridotto sotto
        let _ = peso;
        let mut p = 0u32;
        if t == termine {
            p += 100;
        } else if t.starts_with(&termine) {
            p += 60;
        } else if t.contains(&termine) {
            p += 40;
        }
        // Parole della query nel titolo (anche per radice).
        for parola_q in parole(&termine) {
            let rq = radice(parola_q);
            for parola_t in parole(&t) {
                if parola_t == parola_q {
                    p += 25;
                } else if radice(parola_t) == rq && rq.len() >= 3 {
                    p += 18;
                } else if parola_t.starts_with(parola_q) && parola_q.len() >= 3 {
                    p += 12;
                } else if parola_q.len() >= 5
                    && distanza(parola_q, parola_t, 1).is_some()
                {
                    p += 10; // fuzzy: un refuso
                } else if parola_q.len() >= 8
                    && distanza(parola_q, parola_t, 2).is_some()
                {
                    p += 6; // fuzzy: due refusi su parola lunga
                }
            }
            for s in &sin {
                if s == parola_q || parole(s).contains(&parola_q) {
                    p += 20;
                } else if parole(s).iter().any(|w| radice(w) == rq && rq.len() >= 3) {
                    p += 14;
                } else if s.contains(parola_q) && parola_q.len() >= 3 {
                    p += 8;
                }
            }
            if parola_q.len() >= 3 && c.contains(parola_q) {
                p += 3;
            }
        }
        if !principale {
            p = p * 2 / 3; // i sinonimi aiutano ma non scavalcano il match diretto
        }
        punti += p;
    }
    punti
}

/// Cerca in una lista: `campi` estrae (titolo, sinonimi, corpo) da ogni
/// voce. Restituisce indici ordinati per punteggio decrescente, stabili
/// a parità. `limite` 0 = nessun limite.
pub fn cerca<T, F>(voci: &[T], query: &str, limite: usize, campi: F) -> Vec<usize>
where
    F: Fn(&T) -> (String, Vec<String>, String),
{
    let mut risultati: Vec<(usize, u32)> = voci
        .iter()
        .enumerate()
        .filter_map(|(i, v)| {
            let (titolo, sinonimi, corpo) = campi(v);
            let p = punteggio(query, &titolo, &sinonimi, &corpo);
            if p > 0 {
                Some((i, p))
            } else {
                None
            }
        })
        .collect();
    risultati.sort_by(|a, b| b.1.cmp(&a.1).then(a.0.cmp(&b.0)));
    if limite > 0 {
        risultati.truncate(limite);
    }
    risultati.into_iter().map(|(i, _)| i).collect()
}

#[cfg(test)]
mod test {
    use super::*;

    #[test]
    fn normalizza_accenti_e_punteggiatura() {
        assert_eq!(normalizza("Città-stato!"), "citta stato");
        assert_eq!(normalizza("  L'Elfo  "), "l elfo");
        assert_eq!(normalizza("perché"), "perche");
    }

    #[test]
    fn radici_plurali() {
        assert_eq!(radice("mostri"), radice("mostro"));
        assert_eq!(radice("magie"), radice("magia"));
        assert_eq!(radice("re"), "re");
    }

    #[test]
    fn sinonimi_concetto() {
        let e = espandi_sinonimi("re");
        assert!(e.iter().any(|t| t == "monarchia"));
        let e = espandi_sinonimi("dio del mare");
        assert!(e.iter().any(|t| t == "ondaris"));
    }

    #[test]
    fn fuzzy_refusi() {
        assert_eq!(distanza("monarchia", "monarkia", 2), Some(2));
        assert_eq!(distanza("goblin", "dragone", 2), None);
        // Refuso nella query trova comunque la voce.
        let p = punteggio("monarkia", "Monarchia assoluta", &[], "");
        assert!(p > 0);
    }

    #[test]
    fn ordine_punteggi() {
        let voci = vec![
            ("Monarchia assoluta".to_string(), vec![], String::new()),
            ("Autocrazia".to_string(), vec!["re assoluto".into()], String::new()),
            ("Democrazia".to_string(), vec![], "niente re qui".into()),
        ];
        let r = cerca(&voci, "monarchia", 0, |v| v.clone());
        assert_eq!(r[0], 0);
        // «re» trova la monarchia via sinonimi prima del corpo altrui.
        let r = cerca(&voci, "re", 0, |v| v.clone());
        assert_eq!(r[0], 0);
        // Query vuota: tutto, ordine catalogo.
        assert_eq!(cerca(&voci, "", 0, |v| v.clone()), vec![0, 1, 2]);
    }
}
