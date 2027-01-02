//! Generatori deterministici da seme: nomi, taverne, incontri, bottino,
//! negozio, meteo, dicerie. Stesso seme = stesso risultato su desktop,
//! web e telefono. Equivalenza 4.3.0 (`generators.rs`): SplitMix64 e
//! seme-da-stringa FNV-1a identici, così i preset da seme non cambiano.
//!
//! Contenuti originali (niente copie dai manuali): liste scritte per
//! Braciere, ispirazione SRD solo per le meccaniche generiche.

/// SplitMix64: piccolo, deterministico, nessuna dipendenza. 4.3.0.
#[derive(Debug, Clone)]
pub struct GeneratoreCasuale {
    stato: u64,
}

impl GeneratoreCasuale {
    pub fn nuovo(seme: u64) -> Self {
        GeneratoreCasuale {
            stato: seme ^ 0x9E37_79B9_7F4A_7C15,
        }
    }

    pub fn prossimo_u64(&mut self) -> u64 {
        self.stato = self.stato.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.stato;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    }

    /// Intero in `[0, n)`. `n = 0` → 0.
    pub fn sotto(&mut self, n: u32) -> u32 {
        if n == 0 {
            return 0;
        }
        (self.prossimo_u64() % n as u64) as u32
    }

    /// Intero in `[minimo, massimo]` inclusivo.
    pub fn intervallo(&mut self, minimo: i32, massimo: i32) -> i32 {
        if massimo <= minimo {
            return minimo;
        }
        minimo + self.sotto((massimo - minimo + 1) as u32) as i32
    }

    /// Frazione in `[0, 1)`.
    pub fn frazione(&mut self) -> f64 {
        (self.prossimo_u64() >> 11) as f64 / (1u64 << 53) as f64
    }

    pub fn scegli<'a, T>(&mut self, elementi: &'a [T]) -> Option<&'a T> {
        if elementi.is_empty() {
            None
        } else {
            Some(&elementi[self.sotto(elementi.len() as u32) as usize])
        }
    }

    /// Scelta pesata: pesi non negativi, almeno uno positivo.
    pub fn pesata(&mut self, pesi: &[u32]) -> Option<usize> {
        let totale: u64 = pesi.iter().map(|&p| p as u64).sum();
        if totale == 0 {
            return None;
        }
        let mut tiro = self.prossimo_u64() % totale;
        for (i, &p) in pesi.iter().enumerate() {
            if tiro < p as u64 {
                return Some(i);
            }
            tiro -= p as u64;
        }
        Some(pesi.len() - 1)
    }

    pub fn mescola<T>(&mut self, elementi: &mut [T]) {
        for i in (1..elementi.len()).rev() {
            let j = self.sotto((i + 1) as u32) as usize;
            elementi.swap(i, j);
        }
    }

    /// Tiro dado del generatore (per generatori di contenuto, NON per i
    /// tiri di gioco: quelli sono fisica vera, vedi `dadi`).
    pub fn dado(&mut self, facce: u32) -> u32 {
        1 + self.sotto(facce.max(1))
    }
}

/// Seme stabile da stringa (nome luogo, codice preset...). FNV-1a, 4.3.0.
pub fn seme_da_stringa(s: &str) -> u64 {
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for b in s.bytes() {
        h ^= b as u64;
        h = h.wrapping_mul(0x0000_0100_0000_01b3);
    }
    h
}

// ---------------------------------------------------------------------------
// Nomi (sillabe originali, fantasy e cyberpunk)
// ---------------------------------------------------------------------------

const SILLABE_FANTASY: &[&str] = &[
    "ka", "el", "brun", "mi", "lo", "tha", "dor", "fin", "gar", "hel", "is", "jor", "kel", "li",
    "mor", "na", "or", "pel", "quil", "ran", "sel", "tor", "ul", "va", "wil", "ya", "zor", "an",
    "bel", "cor", "da", "er", "fal", "gal", "ha", "il", "jas", "kir", "la", "mer",
];
const FINALI_FANTASY: &[&str] = &[
    "a", "o", "ia", "us", "ek", "on", "is", "ar", "eth", "in", "ora", "und", "il", "as",
];
const COGNOMI_FANTASY: &[&str] = &[
    "Brumafosca", "Pietraforgia", "Scintilla", "Ventolesto", "Roccascura", "Albalunga",
    "Fiumargento", "Cenereviva", "Lunapiena", "Spinaforte", "Guadoalto", "Nebbiafitta",
    "Cornoalto", "Vallombra", "Pietrachiara", "Focolare", "Torrenera", "Salice", "Granoturco",
    "Marechiaro",
];
const SILLABE_CYBER: &[&str] = &[
    "nyx", "vex", "kai", "rex", "jax", "nova", "zero", "echo", "onyx", "pixel", "rogue", "sable",
    "tango", "volt", "wire", "xen", "yara", "zeph", "cinder", "drift", "glitch", "havoc", "ion",
    "jade", "koda", "lux", "mira", "neon", "orion", "pulse",
];
const TAG_CYBER: &[&str] = &[
    "404", "X9", "Prime", "Null", "Ghost", "Byte", "Vanta", "Chrome", "Static", "Riot",
];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StileNome {
    Fantasy,
    Cyberpunk,
}

/// Nome completo generato da seme (nome + cognome/tag).
pub fn genera_nome(rng: &mut GeneratoreCasuale, stile: StileNome) -> String {
    match stile {
        StileNome::Fantasy => {
            let sillabe = 2 + rng.sotto(2);
            let mut nome = String::new();
            for _ in 0..sillabe {
                nome.push_str(rng.scegli(SILLABE_FANTASY).unwrap());
            }
            nome.push_str(rng.scegli(FINALI_FANTASY).unwrap());
            let mut caratteri = nome.chars();
            let nome = match caratteri.next() {
                Some(prima) => prima.to_uppercase().collect::<String>() + caratteri.as_str(),
                None => nome,
            };
            format!("{} {}", nome, rng.scegli(COGNOMI_FANTASY).unwrap())
        }
        StileNome::Cyberpunk => {
            let base = rng.scegli(SILLABE_CYBER).unwrap();
            let mut caratteri = base.chars();
            let base = match caratteri.next() {
                Some(prima) => prima.to_uppercase().collect::<String>() + caratteri.as_str(),
                None => base.to_string(),
            };
            format!("{} {}", base, rng.scegli(TAG_CYBER).unwrap())
        }
    }
}

// ---------------------------------------------------------------------------
// Luoghi, meteo, dicerie
// ---------------------------------------------------------------------------

const TAVERNE_A: &[&str] = &[
    "Il Braciere", "La Lanterna", "Il Cinghiale", "La Sirena", "Il Viandante", "La Quercia",
    "Il Falco", "La Botte", "Il Guado", "La Luna", "Il Drago", "La Spada", "Il Ponte",
    "La Volpe", "Il Corvo",
];
const TAVERNE_B: &[&str] = &[
    "Addormentato", "d'Oro", "Ubriaco", "del Porto", "Stanco", "Vecchia", "Pellegrino", "Piena",
    "Basso", "Crescente", "Assonnato", "Spezzata", "di Pietra", "Arguta", "Nero",
];
const LOCALI_CYBER: &[&str] = &[
    "Neon Braciere", "Bar 404", "La Fonderia", "Sushi & Circuiti", "Il Relè", "Vanta Lounge",
    "Ramen Null", "La Discarica", "Club Static", "Il Saldatore",
];

pub fn genera_nome_locale(rng: &mut GeneratoreCasuale, stile: StileNome) -> String {
    match stile {
        StileNome::Fantasy => format!(
            "{} {}",
            rng.scegli(TAVERNE_A).unwrap(),
            rng.scegli(TAVERNE_B).unwrap()
        ),
        StileNome::Cyberpunk => rng.scegli(LOCALI_CYBER).unwrap().to_string(),
    }
}

const METEO: &[&str] = &[
    "Sereno e luminoso",
    "Nuvoloso con schiarite",
    "Pioggia leggera e costante",
    "Temporale in arrivo da ovest",
    "Nebbia fitta fino a metà mattina",
    "Vento forte, raffiche a tratti",
    "Nevischio leggero",
    "Caldo afoso, aria immobile",
    "Freddo secco e cielo limpido",
    "Pioggia battente e tuoni lontani",
];

pub fn genera_meteo(rng: &mut GeneratoreCasuale) -> &'static str {
    rng.scegli(METEO).unwrap()
}

const DICERIE: &[&str] = &[
    "Dicono che il vecchio mulino giri da solo nelle notti senza luna.",
    "Un mercante giura di aver visto luci sulla collina delle tombe.",
    "Il sindaco ha raddoppiato le guardie dopo l'ultimo furto al granaio.",
    "Chi beve alla fonte del bosco sogna il proprio futuro, dicono.",
    "La carovana del sale è in ritardo di tre giorni e nessuno sa perché.",
    "Un lupo enorme è stato avvistato vicino al guado, due volte.",
    "La campana del tempio ha suonato da sola all'alba, tre rintocchi.",
    "Nel pozzo vecchio si sente cantare, se ci si affaccia di notte.",
    "Il fabbro cerca un apprendista, ma l'ultimo è sparito senza dire nulla.",
    "Dicono che sotto la piazza ci sia una stanza murata piena d'oro.",
    "Le api del monastero hanno abbandonato le arnie tutte insieme.",
    "Un viandante incappucciato paga sempre con monete antichissime.",
];

pub fn genera_diceria(rng: &mut GeneratoreCasuale) -> &'static str {
    rng.scegli(DICERIE).unwrap()
}

// ---------------------------------------------------------------------------
// NPC rapido, incontro, bottino, negozio
// ---------------------------------------------------------------------------

const TRATTI_NPC: &[&str] = &[
    "Parla sempre a bassa voce, come se temesse di essere ascoltato",
    "Ride forte alle proprie battute, anche quando non fanno ridere",
    "Colleziona bottoni di ogni tipo e li mostra orgoglioso",
    "Non guarda mai negli occhi chi non conosce",
    "Canticchia vecchie canzoni di lavoro mentre fa qualsiasi cosa",
    "È convinto che il tempo stia per cambiare, sempre",
    "Tratta gli animali meglio delle persone",
    "Tiene un diario segreto e lo nasconde male",
    "Conosce il nome di ogni pianta entro un miglio",
    "Scommette su tutto, anche sulle cose più banali",
];
const DESIDERI_NPC: &[&str] = &[
    "Vuole lasciare il villaggio e vedere il mare",
    "Vuole ripagare un vecchio debito senza che si sappia",
    "Vuole ritrovare un fratello partito anni fa",
    "Vuole diventare la persona più rispettata del quartiere",
    "Vuole comprare la bottega in cui lavora",
    "Vuole che la figlia studi in città",
    "Vuole vendicarsi di un torto mai dimenticato",
    "Vuole solo una stagione tranquilla, senza guai",
];

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NpcRapido {
    pub nome: String,
    pub tratto: String,
    pub desiderio: String,
}

pub fn genera_npc(rng: &mut GeneratoreCasuale, stile: StileNome) -> NpcRapido {
    NpcRapido {
        nome: genera_nome(rng, stile),
        tratto: rng.scegli(TRATTI_NPC).unwrap().to_string(),
        desiderio: rng.scegli(DESIDERI_NPC).unwrap().to_string(),
    }
}

/// Creatura generica originale per generatore incontri (nome, XP, grado
/// sfida indicativo). Catalogo base: il bestiario SRD completo vive in
/// braciere-content, qui serve solo il budget.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct CreaturaGenerica {
    pub nome: &'static str,
    pub xp: u32,
}

pub const CREATURE_GENERICHE: &[CreaturaGenerica] = &[
    CreaturaGenerica { nome: "Ratto gigante", xp: 25 },
    CreaturaGenerica { nome: "Goblin predone", xp: 50 },
    CreaturaGenerica { nome: "Scheletro guerriero", xp: 50 },
    CreaturaGenerica { nome: "Lupo selvatico", xp: 50 },
    CreaturaGenerica { nome: "Orco razziatore", xp: 100 },
    CreaturaGenerica { nome: "Zombie barcollante", xp: 50 },
    CreaturaGenerica { nome: "Ragno delle cripte", xp: 100 },
    CreaturaGenerica { nome: "Bandito di strada", xp: 25 },
    CreaturaGenerica { nome: "Cultista incappucciato", xp: 25 },
    CreaturaGenerica { nome: "Orso bruno", xp: 200 },
    CreaturaGenerica { nome: "Ogre spaccaossa", xp: 450 },
    CreaturaGenerica { nome: "Golem di pietra minore", xp: 700 },
    CreaturaGenerica { nome: "Viverna giovane", xp: 1100 },
    CreaturaGenerica { nome: "Necromante errante", xp: 1100 },
    CreaturaGenerica { nome: "Drago giovane delle braci", xp: 2300 },
];

/// Incontro da budget XP: pesca creature finché il totale non supera il
/// budget (almeno una creatura sempre). Deterministico da seme.
pub fn genera_incontro(rng: &mut GeneratoreCasuale, budget_xp: u32) -> Vec<CreaturaGenerica> {
    let mut incontro = Vec::new();
    let mut totale: u32 = 0;
    loop {
        let candidate: Vec<CreaturaGenerica> = CREATURE_GENERICHE
            .iter()
            .copied()
            .filter(|c| totale + c.xp <= budget_xp.max(25))
            .collect();
        if candidate.is_empty() || incontro.len() >= 12 {
            break;
        }
        let scelta = *rng.scegli(&candidate).unwrap();
        totale += scelta.xp;
        incontro.push(scelta);
        // Fermati con probabilità crescente man mano che il budget si riempie.
        if totale as f64 > budget_xp as f64 * 0.6 && rng.frazione() < 0.5 {
            break;
        }
    }
    if incontro.is_empty() {
        incontro.push(CREATURE_GENERICHE[0]);
    }
    incontro
}

const BOTTINO_COMUNE: &[&str] = &[
    "Pozione di guarigione",
    "Pergamena con un incantesimo minore",
    "Gemma grezza da 50 mo",
    "Anello d'argento con inciso un falco",
    "Mappa parziale di una rovina vicina",
    "Chiave di ottone senza serratura nota",
    "Borsa di erbe medicinali rare",
    "Dadi d'avorio intagliati",
    "Fiala di olio alchemico",
    "Lettera sigillata, destinatario sconosciuto",
];
const BOTTINO_RARO: &[&str] = &[
    "Spada lunga +1 con lama che scalda al buio",
    "Mantello che sfuma i contorni in penombra",
    "Amuleto che vibra vicino ai non morti",
    "Stivali che non lasciano impronte sulla neve",
    "Bacchetta con 3 cariche di luce accecante",
    "Scudo con lo stemma di una casata estinta",
];

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Bottino {
    pub monete_oro: u32,
    pub oggetti: Vec<String>,
}

/// Bottino scalato sul livello del gruppo (1..=20).
pub fn genera_bottino(rng: &mut GeneratoreCasuale, livello: u32) -> Bottino {
    let livello = livello.clamp(1, 20);
    let monete = (rng.dado(6) + rng.dado(6)) * livello * 5;
    let mut oggetti = Vec::new();
    let quanti = 1 + rng.sotto(3);
    for _ in 0..quanti {
        oggetti.push(rng.scegli(BOTTINO_COMUNE).unwrap().to_string());
    }
    if livello >= 5 && rng.frazione() < 0.35 {
        oggetti.push(rng.scegli(BOTTINO_RARO).unwrap().to_string());
    }
    Bottino {
        monete_oro: monete,
        oggetti,
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TipoNegozio {
    Fabbro,
    Alchimista,
    Emporio,
    Libreria,
    Cyberware,
}

const MERCI: &[(TipoNegozio, &[(&str, u32)])] = &[
    (
        TipoNegozio::Fabbro,
        &[
            ("Spada lunga", 15),
            ("Scudo di legno rinforzato", 10),
            ("Cotta di maglia", 75),
            ("Pugnale equilibrato", 2),
            ("Ascia da battaglia", 10),
            ("Elmo di ferro", 10),
            ("Frecce (20)", 1),
            ("Martello da guerra", 15),
        ],
    ),
    (
        TipoNegozio::Alchimista,
        &[
            ("Pozione di guarigione", 50),
            ("Antitossina", 50),
            ("Olio alchemico", 25),
            ("Acido in fiala", 25),
            ("Erbe essiccate assortite", 5),
            ("Fuoco dell'alchimista", 50),
        ],
    ),
    (
        TipoNegozio::Emporio,
        &[
            ("Corda di canapa (15 m)", 1),
            ("Torce (10)", 1),
            ("Razioni da viaggio (5 giorni)", 3),
            ("Zaino capiente", 2),
            ("Coperta pesante", 1),
            ("Lanterna a olio", 5),
            ("Rampino", 2),
            ("Sacco di iuta", 1),
        ],
    ),
    (
        TipoNegozio::Libreria,
        &[
            ("Atlante delle coste conosciute", 25),
            ("Trattato sulle erbe medicinali", 30),
            ("Raccolta di ballate antiche", 8),
            ("Manuale di serrature e chiavi", 40),
            ("Diario di viaggio, autore ignoto", 12),
        ],
    ),
    (
        TipoNegozio::Cyberware,
        &[
            ("Occhio ottico base", 800),
            ("Braccio rinforzato Mk I", 1500),
            ("Interfaccia neurale usata", 600),
            ("Pelle sintetica mimetica", 2200),
            ("Batteria dorsale", 450),
            ("Lama retrattile", 900),
        ],
    ),
];

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Merce {
    pub nome: String,
    /// Prezzo in monete d'oro (crediti per il cyberware).
    pub prezzo: u32,
    pub scorta: u32,
}

/// Negozio generato: sottoinsieme casuale del catalogo con scorte.
pub fn genera_negozio(rng: &mut GeneratoreCasuale, tipo: TipoNegozio) -> Vec<Merce> {
    let catalogo = MERCI
        .iter()
        .find(|(t, _)| *t == tipo)
        .map(|(_, merci)| *merci)
        .unwrap_or(&[]);
    let mut indici: Vec<usize> = (0..catalogo.len()).collect();
    rng.mescola(&mut indici);
    let quanti = (3 + rng.sotto(4) as usize).min(catalogo.len());
    indici[..quanti]
        .iter()
        .map(|&i| {
            let (nome, prezzo) = catalogo[i];
            Merce {
                nome: nome.to_string(),
                prezzo,
                scorta: 1 + rng.sotto(5),
            }
        })
        .collect()
}


// ---------------------------------------------------------------------------
// Lucchetti per campo (blocco D, specifica generatori manuale 5.0 §VII):
// ogni campo generato può essere bloccato; rigenerando con un nuovo seme
// i campi bloccati restano, gli altri cambiano. Il valore manuale vince.
// ---------------------------------------------------------------------------

/// Campo generato con lucchetto.
#[derive(Debug, Clone, PartialEq)]
pub struct CampoLucchetto<T> {
    pub valore: T,
    pub bloccato: bool,
}

impl<T: Clone> CampoLucchetto<T> {
    pub fn nuovo(valore: T) -> Self {
        CampoLucchetto { valore, bloccato: false }
    }
    /// Rigenera il campo se non bloccato; restituisce `true` se cambiato.
    pub fn rigenera(&mut self, nuovo: T) -> bool {
        if self.bloccato {
            return false;
        }
        self.valore = nuovo;
        true
    }
    /// Imposta a mano e blocca (il manuale ha sempre precedenza).
    pub fn imposta_manuale(&mut self, valore: T) {
        self.valore = valore;
        self.bloccato = true;
    }
}

/// Pesca da una lista rispettando il lucchetto: se bloccato non consuma
/// casualità (gli altri campi restano riproducibili campo per campo).
pub fn pesca_con_lucchetto(
    rng: &mut GeneratoreCasuale,
    campo: &mut CampoLucchetto<String>,
    opzioni: &[String],
) {
    if campo.bloccato || opzioni.is_empty() {
        return;
    }
    if let Some(scelta) = rng.scegli(opzioni) {
        campo.valore = scelta.clone();
    }
}

#[cfg(test)]
mod test {
    use super::*;

    // --- Equivalenza 4.3.0 ---

    #[test]
    fn equivalenza_determinismo_stesso_seme() {
        let mut a = GeneratoreCasuale::nuovo(42);
        let mut b = GeneratoreCasuale::nuovo(42);
        for _ in 0..100 {
            assert_eq!(a.prossimo_u64(), b.prossimo_u64());
        }
        let mut c = GeneratoreCasuale::nuovo(43);
        assert_ne!(
            GeneratoreCasuale::nuovo(42).prossimo_u64(),
            c.prossimo_u64()
        );
    }

    #[test]
    fn equivalenza_intervalli_e_pesata() {
        let mut r = GeneratoreCasuale::nuovo(7);
        for _ in 0..1000 {
            let v = r.intervallo(3, 6);
            assert!((3..=6).contains(&v));
        }
        let mut r = GeneratoreCasuale::nuovo(7);
        for _ in 0..100 {
            assert_eq!(r.pesata(&[0, 0, 5]), Some(2));
        }
        assert_eq!(r.pesata(&[0, 0]), None);
        assert_eq!(seme_da_stringa("taverna"), seme_da_stringa("taverna"));
    }

    // --- Generatori base 5.0 ---

    #[test]
    fn generatori_deterministici_e_sensati() {
        let nome1 = genera_nome(&mut GeneratoreCasuale::nuovo(99), StileNome::Fantasy);
        let nome2 = genera_nome(&mut GeneratoreCasuale::nuovo(99), StileNome::Fantasy);
        assert_eq!(nome1, nome2);
        assert!(nome1.contains(' '), "{nome1}");
        let cyber = genera_nome(&mut GeneratoreCasuale::nuovo(99), StileNome::Cyberpunk);
        assert!(cyber.contains(' '), "{cyber}");

        let locale = genera_nome_locale(&mut GeneratoreCasuale::nuovo(5), StileNome::Fantasy);
        assert!(!locale.is_empty());
        assert!(!genera_meteo(&mut GeneratoreCasuale::nuovo(5)).is_empty());
        assert!(!genera_diceria(&mut GeneratoreCasuale::nuovo(5)).is_empty());

        let npc = genera_npc(&mut GeneratoreCasuale::nuovo(5), StileNome::Fantasy);
        assert!(!npc.nome.is_empty() && !npc.tratto.is_empty() && !npc.desiderio.is_empty());

        let incontro = genera_incontro(&mut GeneratoreCasuale::nuovo(5), 500);
        assert!(!incontro.is_empty());
        assert!(incontro.iter().map(|c| c.xp).sum::<u32>() <= 500);

        let bottino = genera_bottino(&mut GeneratoreCasuale::nuovo(5), 3);
        assert!(bottino.monete_oro > 0 && !bottino.oggetti.is_empty());

        let negozio = genera_negozio(&mut GeneratoreCasuale::nuovo(5), TipoNegozio::Fabbro);
        assert!((3..=6).contains(&negozio.len()));
        assert!(negozio.iter().all(|m| m.prezzo > 0 && m.scorta >= 1));
    }

    #[test]
    fn lucchetti_campo() {
        let opzioni: Vec<String> = ["a", "b", "c"].iter().map(|s| s.to_string()).collect();
        let mut campo = CampoLucchetto::nuovo("a".to_string());
        pesca_con_lucchetto(&mut GeneratoreCasuale::nuovo(1), &mut campo, &opzioni);
        let generato = campo.valore.clone();
        campo.imposta_manuale("manuale".into());
        pesca_con_lucchetto(&mut GeneratoreCasuale::nuovo(2), &mut campo, &opzioni);
        assert_eq!(campo.valore, "manuale");
        assert!(!campo.rigenera("x".into()));
        campo.bloccato = false;
        assert!(campo.rigenera(generato));
    }
}
