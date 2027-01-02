//! Vegetazione realistica-stilizzata della 5.0 (richiesta Mauro
//! 2027-01-02: «alberi più realistici, non palle verdi, erba, cose
//! così che lo rendono carino»).
//!
//! Niente sfere lisce: tronchi/rami rastremati con solchi di
//! corteccia, chiome a ciuffi low-poly flat-shaded con gradiente
//! buio->luce e foglie a rombo sulla superficie, specie riconoscibili
//! (quercia, pino, salice, ciliegio, palma, cespuglio), stagioni con
//! palette/densità diverse, variante neon per il tema cyberpunk.
//! Il vento leggero è nel vertex shader (peso codificato in `alfa`,
//! vedi `Costruttore::vento_corrente`); qui si dichiara solo quanto
//! ogni parte si muove (tronco fermo, foglie libere).
//!
//! LOD: `dettaglio` 0/1/2 scala segmenti dei ciuffi, numero di rami e
//! foglie; l'erba instanziata è scalata dalla frazione qualità del
//! renderer (Bassa 0.25 -> Ultra 1.0). Deterministico da `seed`.

use crate::materiali::hash2;
use crate::scena::{normalize, sub, Costruttore};

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Specie {
    Quercia,
    Pino,
    Salice,
    Ciliegio,
    Palma,
    Cespuglio,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub enum Stagione {
    Primavera,
    #[default]
    Estate,
    Autunno,
    Inverno,
}

impl Stagione {
    pub fn nome(self) -> &'static str {
        match self {
            Stagione::Primavera => "Primavera",
            Stagione::Estate => "Estate",
            Stagione::Autunno => "Autunno",
            Stagione::Inverno => "Inverno",
        }
    }
    pub fn da_nome(s: &str) -> Option<Self> {
        match s.trim().to_ascii_lowercase().as_str() {
            "primavera" => Some(Stagione::Primavera),
            "estate" => Some(Stagione::Estate),
            "autunno" => Some(Stagione::Autunno),
            "inverno" => Some(Stagione::Inverno),
            _ => None,
        }
    }
    /// (buio, luce) fogliame generico per stagione.
    fn palette(self) -> ([f32; 3], [f32; 3]) {
        match self {
            Stagione::Primavera => ([0.16, 0.42, 0.18], [0.55, 0.80, 0.36]),
            Stagione::Estate => ([0.13, 0.38, 0.16], [0.50, 0.76, 0.34]),
            Stagione::Autunno => ([0.42, 0.20, 0.07], [0.85, 0.48, 0.14]),
            Stagione::Inverno => ([0.16, 0.30, 0.24], [0.42, 0.55, 0.46]),
        }
    }
    /// Frazione di ciuffi presenti (inverno spoglio, pino escluso).
    fn densita(self) -> f32 {
        match self {
            Stagione::Primavera => 0.9,
            Stagione::Estate => 1.0,
            Stagione::Autunno => 0.8,
            Stagione::Inverno => 0.38,
        }
    }
}

#[derive(Clone, Copy)]
pub struct Opzioni {
    pub seed: u32,
    pub scala: f32,
    pub stagione: Stagione,
    /// Tema cyberpunk/misto: foglie emissive ciano/magenta, tronco scuro.
    pub neon: bool,
    /// Tinta foglie dell'editor (None = palette specie/stagione).
    pub colore_foglie: Option<[f32; 3]>,
    pub colore_tronco: [f32; 3],
    /// 0 basso, 1 medio, 2 alto (segmenti/rami/foglie).
    pub dettaglio: u8,
}

impl Opzioni {
    pub fn nuova(seed: u32, scala: f32) -> Self {
        Opzioni {
            seed,
            scala,
            stagione: Stagione::Estate,
            neon: false,
            colore_foglie: None,
            colore_tronco: [0.34, 0.24, 0.15],
            dettaglio: 1,
        }
    }
}

fn h(seed: u32, i: i32, sale: u32) -> f32 {
    hash2(seed as i32, i, sale)
}

fn mescola(a: [f32; 3], b: [f32; 3], t: f32) -> [f32; 3] {
    [
        a[0] + (b[0] - a[0]) * t,
        a[1] + (b[1] - a[1]) * t,
        a[2] + (b[2] - a[2]) * t,
    ]
}

fn scala_col(c: [f32; 3], f: f32) -> [f32; 3] {
    [c[0] * f, c[1] * f, c[2] * f]
}

impl Opzioni {
    /// (buio, luce) effettivi per la specie: tinta editor se presente
    /// (derivata buio/luce), rosa ciliegio in primavera/estate, neon.
    fn colori_foglie(&self, specie: Specie, variazione: f32) -> ([f32; 3], [f32; 3]) {
        if self.neon {
            // alterna ciano e magenta per ciuffo, emissivo nel chiamante
            return if variazione > 0.5 {
                ([0.02, 0.22, 0.30], [0.10, 0.78, 0.92])
            } else {
                ([0.28, 0.04, 0.26], [0.88, 0.18, 0.78])
            };
        }
        if specie == Specie::Ciliegio
            && matches!(self.stagione, Stagione::Primavera | Stagione::Estate)
        {
            return if variazione > 0.72 {
                ([0.72, 0.42, 0.52], [1.0, 0.78, 0.84]) // quasi bianco-rosa
            } else {
                ([0.62, 0.30, 0.42], [0.98, 0.62, 0.72])
            };
        }
        if let Some(tinta) = self.colore_foglie {
            // la tinta editor resta protagonista, la stagione la modula
            let (buio_s, luce_s) = self.stagione.palette();
            let buio = mescola(scala_col(tinta, 0.45), buio_s, 0.35);
            let luce = mescola(scala_col(tinta, 1.45), luce_s, 0.35);
            return (buio, luce);
        }
        let (buio, luce) = self.stagione.palette();
        if self.stagione == Stagione::Autunno {
            // miscela giallo/arancio/rosso per ciuffo
            let giallo = ([0.55, 0.36, 0.08], [0.95, 0.72, 0.22]);
            let rosso = ([0.40, 0.12, 0.06], [0.78, 0.28, 0.12]);
            return if variazione > 0.66 {
                giallo
            } else if variazione > 0.33 {
                (buio, luce)
            } else {
                rosso
            };
        }
        let f = 0.9 + variazione * 0.25;
        (scala_col(buio, f), scala_col(luce, f))
    }

    fn tronco(&self) -> [f32; 3] {
        if self.neon {
            [0.10, 0.09, 0.13]
        } else {
            self.colore_tronco
        }
    }
}

/// Ciuffo + foglie di superficie + eventuale neve/neon. Ritorna falso
/// se la stagione lo ha spogliato (il chiamante può ripiegare).
fn ciuffo_con_foglie(
    c: &mut Costruttore,
    centro: [f32; 3],
    raggi: [f32; 3],
    op: &Opzioni,
    specie: Specie,
    indice: i32,
) -> bool {
    let variazione = h(op.seed, indice * 7 + 1, 501);
    if specie != Specie::Pino && h(op.seed, indice * 7 + 2, 502) > op.stagione.densita() {
        return false;
    }
    let (buio, luce) = op.colori_foglie(specie, variazione);
    c.vento_corrente = 0.45;
    if op.neon {
        c.emissivo_corrente = 0.30;
    }
    c.ciuffo(
        centro,
        raggi,
        buio,
        luce,
        op.seed.wrapping_add(indice as u32 * 31),
        op.dettaglio,
    );
    // foglie a rombo sulla superficie: rompono la silhouette
    let n_foglie = match op.dettaglio {
        0 => 4,
        1 => 8,
        _ => 14,
    };
    c.vento_corrente = 0.9;
    for k in 0..n_foglie {
        let a = h(op.seed, indice * 101 + k, 503) * std::f32::consts::TAU;
        let elev = (h(op.seed, indice * 101 + k, 504) - 0.35) * 1.5;
        let dir = normalize([a.sin() * elev.cos(), elev.sin(), a.cos() * elev.cos()]);
        let base = [
            centro[0] + dir[0] * raggi[0] * 0.82,
            centro[1] + dir[1] * raggi[1] * 0.82,
            centro[2] + dir[2] * raggi[2] * 0.82,
        ];
        let lungh = raggi[0] * (0.42 + h(op.seed, indice * 101 + k, 505) * 0.3);
        let punta = [
            base[0] + dir[0] * lungh,
            base[1] + dir[1] * lungh - lungh * 0.22, // ricaduta
            base[2] + dir[2] * lungh,
        ];
        let col = mescola(buio, luce, 0.45 + h(op.seed, indice * 101 + k, 506) * 0.55);
        c.foglia(
            base,
            punta,
            lungh * 0.34,
            col,
            op.seed.wrapping_add((indice * 101 + k) as u32),
        );
    }
    c.emissivo_corrente = 0.0;
    // neve invernale appoggiata sopra il ciuffo
    if op.stagione == Stagione::Inverno && !op.neon {
        c.vento_corrente = 0.3;
        c.ciuffo(
            [centro[0], centro[1] + raggi[1] * 0.72, centro[2]],
            [raggi[0] * 0.78, raggi[1] * 0.34, raggi[2] * 0.78],
            [0.78, 0.84, 0.92],
            [0.97, 0.99, 1.02],
            op.seed.wrapping_add(900 + indice as u32),
            0,
        );
    }
    c.vento_corrente = 0.0;
    true
}

/// Ramo ricorsivo: segmento rastremato, poi 2 figli più sottili fino
/// alla profondità data; le punte raccolgono i centri dei ciuffi.
#[allow(clippy::too_many_arguments)]
fn ramo(
    c: &mut Costruttore,
    da: [f32; 3],
    dir: [f32; 3],
    lunghezza: f32,
    raggio: f32,
    profondita: u8,
    op: &Opzioni,
    indice: i32,
    punte: &mut Vec<([f32; 3], f32)>,
) {
    // leggera curvatura: due tratti con deviazione deterministica
    let dev = [
        (h(op.seed, indice, 511) - 0.5) * 0.35,
        (h(op.seed, indice, 512) - 0.5) * 0.15,
        (h(op.seed, indice, 513) - 0.5) * 0.35,
    ];
    let meta_dir = normalize([
        dir[0] + dev[0] * 0.4,
        dir[1] + dev[1],
        dir[2] + dev[2] * 0.4,
    ]);
    let meta = [
        da[0] + meta_dir[0] * lunghezza * 0.55,
        da[1] + meta_dir[1] * lunghezza * 0.55,
        da[2] + meta_dir[2] * lunghezza * 0.55,
    ];
    let dir2 = normalize([dir[0] + dev[0], dir[1] + dev[1], dir[2] + dev[2]]);
    let fine = [
        meta[0] + dir2[0] * lunghezza * 0.45,
        meta[1] + dir2[1] * lunghezza * 0.45,
        meta[2] + dir2[2] * lunghezza * 0.45,
    ];
    let seg = if raggio > 0.09 * op.scala { 7 } else { 5 };
    c.segmento(
        da,
        meta,
        raggio,
        raggio * 0.78,
        op.tronco(),
        seg,
        op.seed + indice as u32,
    );
    c.segmento(
        meta,
        fine,
        raggio * 0.78,
        raggio * 0.58,
        op.tronco(),
        seg,
        op.seed + indice as u32 + 7,
    );
    if profondita == 0 {
        punte.push((fine, lunghezza));
        return;
    }
    let figli = 2; // budget tris: le punte portano i ciuffi
    for f in 0..figli {
        let a = h(op.seed, indice * 13 + f, 514) * std::f32::consts::TAU;
        let apertura = 0.45 + h(op.seed, indice * 13 + f, 515) * 0.55;
        let nuova = normalize([
            dir2[0] + a.sin() * apertura,
            dir2[1] + 0.25 + h(op.seed, indice * 13 + f, 516) * 0.4,
            dir2[2] + a.cos() * apertura,
        ]);
        ramo(
            c,
            fine,
            nuova,
            lunghezza * (0.62 + h(op.seed, indice * 13 + f, 517) * 0.18),
            raggio * 0.55,
            profondita - 1,
            op,
            indice * 13 + f + 1,
            punte,
        );
    }
}

/// Albero completo alla posizione `pos` (base a terra).
pub fn albero(c: &mut Costruttore, pos: [f32; 3], specie: Specie, op: &Opzioni) {
    let s = op.scala;
    match specie {
        Specie::Quercia | Specie::Ciliegio => {
            // tronco tozzo con radici affioranti, chioma larga a ciuffi
            let altezza_tronco = if specie == Specie::Quercia {
                1.55
            } else {
                1.85
            } * s;
            let incl = (h(op.seed, 1, 521) - 0.5) * 0.22;
            let cima_tronco = [pos[0] + incl * s, pos[1] + altezza_tronco, pos[2]];
            for k in 0..5 {
                let a = k as f32 / 5.0 * std::f32::consts::TAU + h(op.seed, k, 522);
                c.segmento(
                    [
                        pos[0] + a.sin() * 0.55 * s,
                        pos[1] - 0.06 * s,
                        pos[2] + a.cos() * 0.55 * s,
                    ],
                    [pos[0], pos[1] + 0.38 * s, pos[2]],
                    0.05 * s,
                    0.13 * s,
                    op.tronco(),
                    5,
                    op.seed + k as u32,
                );
            }
            let mut punte = Vec::new();
            ramo(
                c,
                [pos[0], pos[1] - 0.1 * s, pos[2]],
                normalize([incl, 1.0, 0.05]),
                altezza_tronco,
                0.24 * s,
                0,
                op,
                3,
                &mut punte,
            );
            let n_rami = match op.dettaglio {
                0 => 4,
                1 => 6,
                _ => 8,
            };
            let mut centri: Vec<([f32; 3], f32)> = Vec::new();
            for i in 0..n_rami {
                let a = i as f32 / n_rami as f32 * std::f32::consts::TAU + h(op.seed, i, 523) * 0.8;
                let dir = normalize([
                    a.sin() * (0.75 + h(op.seed, i, 524) * 0.4),
                    0.75 + h(op.seed, i, 525) * 0.55,
                    a.cos() * (0.75 + h(op.seed, i, 524) * 0.4),
                ]);
                let mut p = Vec::new();
                ramo(
                    c,
                    cima_tronco,
                    dir,
                    (1.25 + h(op.seed, i, 526) * 0.5) * s,
                    0.11 * s,
                    if op.dettaglio == 2 { 2 } else { 1 },
                    op,
                    10 + i,
                    &mut p,
                );
                centri.extend(p);
            }
            // ciuffo centrale alto + ciuffi sulle punte dei rami
            let mut indice = 0;
            ciuffo_con_foglie(
                c,
                [cima_tronco[0], cima_tronco[1] + 1.55 * s, cima_tronco[2]],
                [1.02 * s, 0.86 * s, 1.02 * s],
                op,
                specie,
                indice,
            );
            indice += 1;
            for (punta, lungh) in centri {
                let r = (0.48 + lungh * 0.30).clamp(0.45, 0.88) * s;
                ciuffo_con_foglie(
                    c,
                    [punta[0], punta[1] + r * 0.35, punta[2]],
                    [r, r * 0.82, r],
                    op,
                    specie,
                    indice,
                );
                indice += 1;
            }
            // tappeto di foglie/petali caduti sotto la chioma
            if !op.neon {
                let col = match (specie, op.stagione) {
                    (Specie::Ciliegio, Stagione::Primavera | Stagione::Estate) => {
                        [0.92, 0.66, 0.74]
                    }
                    (_, Stagione::Autunno) => [0.72, 0.42, 0.16],
                    (_, Stagione::Inverno) => [0.88, 0.91, 0.96],
                    _ => [0.24, 0.42, 0.20],
                };
                c.disco_piatto([pos[0], pos[1] + 0.035, pos[2]], 1.9 * s, col, op.seed + 77);
            }
        }
        Specie::Pino => {
            // tronco dritto alto, verticilli di rami ricadenti con
            // ciuffi appiattiti a strati (niente coni lisci)
            let altezza = 4.6 * s;
            let mut punte = Vec::new();
            ramo(
                c,
                [pos[0], pos[1] - 0.1 * s, pos[2]],
                [0.03, 1.0, 0.0],
                altezza,
                0.20 * s,
                0,
                op,
                5,
                &mut punte,
            );
            let strati = match op.dettaglio {
                0 => 4,
                1 => 5,
                _ => 7,
            };
            let mut indice = 0;
            for strato in 0..strati {
                let t = strato as f32 / (strati - 1).max(1) as f32;
                let y = pos[1] + (1.35 + t * 3.0) * s;
                let raggio_strato = (1.55 - t * 1.05) * s;
                let n = 5 + (strato % 2);
                for i in 0..n {
                    let a = i as f32 / n as f32 * std::f32::consts::TAU
                        + strato as f32 * 0.7
                        + h(op.seed, strato * 9 + i, 531) * 0.5;
                    let fine = [
                        pos[0] + a.sin() * raggio_strato,
                        y - 0.28 * s, // ricaduta
                        pos[2] + a.cos() * raggio_strato,
                    ];
                    c.segmento(
                        [pos[0], y + 0.18 * s, pos[2]],
                        fine,
                        0.055 * s,
                        0.025 * s,
                        op.tronco(),
                        5,
                        op.seed + indice as u32,
                    );
                    let r = raggio_strato * 0.52;
                    // strati appiattiti: dettaglio ciuffo ridotto (budget)
                    let mut op_strato = *op;
                    op_strato.dettaglio = op.dettaglio.saturating_sub(1);
                    ciuffo_con_foglie(
                        c,
                        [
                            pos[0] + a.sin() * raggio_strato * 0.78,
                            y - 0.05 * s,
                            pos[2] + a.cos() * raggio_strato * 0.78,
                        ],
                        [r, r * 0.42, r],
                        &op_strato,
                        specie,
                        indice,
                    );
                    indice += 1;
                }
                // pigne appese sotto lo strato
                if op.dettaglio > 0 && strato % 2 == 0 {
                    for i in 0..3 {
                        let a = h(op.seed, strato * 3 + i, 532) * std::f32::consts::TAU;
                        c.ciuffo(
                            [
                                pos[0] + a.sin() * raggio_strato * 0.85,
                                y - 0.34 * s,
                                pos[2] + a.cos() * raggio_strato * 0.85,
                            ],
                            [0.09 * s, 0.13 * s, 0.09 * s],
                            [0.34, 0.22, 0.12],
                            [0.50, 0.35, 0.19],
                            op.seed + indice as u32,
                            0,
                        );
                    }
                }
            }
            ciuffo_con_foglie(
                c,
                [pos[0], pos[1] + altezza + 0.15 * s, pos[2]],
                [0.42 * s, 0.62 * s, 0.42 * s],
                op,
                specie,
                indice,
            );
        }
        Specie::Salice => {
            // tronco inclinato, cupola di ciuffi + tende di foglie lunghe
            let cima = [pos[0] + 0.35 * s, pos[1] + 2.1 * s, pos[2] + 0.1 * s];
            let mut punte = Vec::new();
            ramo(
                c,
                [pos[0], pos[1] - 0.1 * s, pos[2]],
                normalize([0.18, 1.0, 0.05]),
                2.1 * s,
                0.26 * s,
                0,
                op,
                7,
                &mut punte,
            );
            let mut indice = 0;
            for i in 0..6 {
                let a = i as f32 / 6.0 * std::f32::consts::TAU + h(op.seed, i, 541) * 0.6;
                let mut p = Vec::new();
                ramo(
                    c,
                    cima,
                    normalize([a.sin() * 0.85, 0.55, a.cos() * 0.85]),
                    1.15 * s,
                    0.09 * s,
                    1,
                    op,
                    20 + i,
                    &mut p,
                );
                for (punta, _) in p {
                    ciuffo_con_foglie(c, punta, [0.78 * s, 0.62 * s, 0.78 * s], op, specie, indice);
                    indice += 1;
                }
            }
            ciuffo_con_foglie(
                c,
                [cima[0], cima[1] + 1.15 * s, cima[2]],
                [1.35 * s, 0.85 * s, 1.35 * s],
                op,
                specie,
                indice,
            );
            // tende: strisce verticali ondulate attorno alla cupola
            let (buio, luce) = op.colori_foglie(specie, 0.4);
            let n_tende = match op.dettaglio {
                0 => 18,
                1 => 30,
                _ => 44,
            };
            c.vento_corrente = 0.85;
            if op.neon {
                c.emissivo_corrente = 0.5;
            }
            for i in 0..n_tende {
                if h(op.seed, i, 542) > op.stagione.densita() + 0.25 {
                    continue;
                }
                let a =
                    i as f32 / n_tende as f32 * std::f32::consts::TAU + h(op.seed, i, 543) * 0.25;
                let r = (1.45 + h(op.seed, i, 544) * 0.55) * s;
                let x = cima[0] + a.sin() * r;
                let z = cima[2] + a.cos() * r;
                let y_alto = cima[1] + (1.35 - (r / s - 1.45) * 0.5) * s;
                let lungh = (1.25 + h(op.seed, i, 545) * 0.75) * s;
                let largh = 0.13 * s;
                let tangente = [a.cos(), 0.0, -a.sin()];
                let onda = (h(op.seed, i, 546) - 0.5) * 0.3 * s;
                let col_alto = mescola(buio, luce, 0.75);
                let col_basso = mescola(buio, luce, 0.25);
                // due segmenti con piega a meta' (tenda che ondeggia)
                let meta_y = y_alto - lungh * 0.55;
                let p = |dx: f32, y: f32, extra: f32| {
                    [
                        x + tangente[0] * dx + a.sin() * extra,
                        y,
                        z + tangente[2] * dx + a.cos() * extra,
                    ]
                };
                c.quad_libero(
                    [
                        p(-largh, y_alto, 0.0),
                        p(largh, y_alto, 0.0),
                        p(largh, meta_y, onda),
                        p(-largh, meta_y, onda),
                    ],
                    [col_alto, col_alto, col_basso, col_basso],
                );
                c.quad_libero(
                    [
                        p(-largh, meta_y, onda),
                        p(largh, meta_y, onda),
                        p(largh * 0.4, y_alto - lungh, onda * 1.6),
                        p(-largh * 0.4, y_alto - lungh, onda * 1.6),
                    ],
                    [col_basso, col_basso, col_alto, col_alto],
                );
            }
            c.emissivo_corrente = 0.0;
            c.vento_corrente = 0.0;
        }
        Specie::Palma => {
            // tronco curvo a segmenti con anelli, fronde arcuate a
            // foglioline, noci di cocco
            let incl = (h(op.seed, 1, 551) - 0.5) * 1.1;
            let mut da = [pos[0], pos[1] - 0.08 * s, pos[2]];
            let segmenti = 6;
            for i in 0..segmenti {
                let t = (i + 1) as f32 / segmenti as f32;
                let a = [
                    pos[0] + incl * t * t * 1.35 * s,
                    pos[1] + t * 3.1 * s,
                    pos[2] + (h(op.seed, i, 552) - 0.5) * 0.12 * s,
                ];
                let r = (0.17 - t * 0.06) * s;
                c.segmento(da, a, r, r * 0.94, op.tronco(), 7, op.seed + i as u32);
                // anello chiaro del fusto
                c.segmento(
                    a,
                    [a[0], a[1] + 0.05 * s, a[2]],
                    r * 0.96,
                    r * 0.96,
                    scala_col(op.tronco(), 1.35),
                    7,
                    op.seed + 40 + i as u32,
                );
                da = a;
            }
            let cima = da;
            for i in 0..4 {
                let a = h(op.seed, i, 553) * std::f32::consts::TAU;
                c.ciuffo(
                    [
                        cima[0] + a.sin() * 0.22 * s,
                        cima[1] - 0.18 * s,
                        cima[2] + a.cos() * 0.22 * s,
                    ],
                    [0.15 * s, 0.15 * s, 0.15 * s],
                    [0.38, 0.28, 0.15],
                    [0.54, 0.42, 0.22],
                    op.seed + i as u32,
                    0,
                );
            }
            let (buio, luce) = op.colori_foglie(specie, 0.5);
            let n_fronde = match op.dettaglio {
                0 => 7,
                1 => 10,
                _ => 13,
            };
            c.vento_corrente = 0.8;
            if op.neon {
                c.emissivo_corrente = 0.30;
            }
            for i in 0..n_fronde {
                let a =
                    i as f32 / n_fronde as f32 * std::f32::consts::TAU + h(op.seed, i, 554) * 0.4;
                let dir = [a.sin(), 0.0, a.cos()];
                let lungh = (2.1 + h(op.seed, i, 555) * 0.6) * s;
                // nervatura arcuata + foglioline alternate
                let passi = 7;
                let mut precedente = cima;
                for p in 1..=passi {
                    let t = p as f32 / passi as f32;
                    let punto = [
                        cima[0] + dir[0] * lungh * t,
                        cima[1] + (0.85 * t - 1.55 * t * t) * s,
                        cima[2] + dir[2] * lungh * t,
                    ];
                    c.segmento(
                        precedente,
                        punto,
                        0.035 * s * (1.0 - t * 0.7),
                        0.03 * s * (1.0 - t * 0.7),
                        scala_col(buio, 0.8),
                        4,
                        op.seed + (i * 10 + p) as u32,
                    );
                    if p > 1 {
                        for lato in [-1.0f32, 1.0] {
                            let tangente = [dir[2] * lato, 0.0, -dir[0] * lato];
                            let fl = (0.78 - t * 0.40) * s;
                            let punta = [
                                punto[0] + tangente[0] * fl + dir[0] * fl * 0.45,
                                punto[1] - fl * 0.38,
                                punto[2] + tangente[2] * fl + dir[2] * fl * 0.45,
                            ];
                            let col = mescola(buio, luce, 0.35 + t * 0.5);
                            c.foglia(punto, punta, fl * 0.24, col, op.seed + (i * 31 + p) as u32);
                        }
                    }
                    precedente = punto;
                }
            }
            c.emissivo_corrente = 0.0;
            c.vento_corrente = 0.0;
        }
        Specie::Cespuglio => {
            // fusticini dal centro + ciuffi bassi + bacche/fiori
            let n = match op.dettaglio {
                0 => 4,
                1 => 6,
                _ => 8,
            };
            for i in 0..n {
                let a = i as f32 / n as f32 * std::f32::consts::TAU + h(op.seed, i, 561) * 0.7;
                let r = (0.18 + h(op.seed, i, 562) * 0.42) * s;
                let centro = [
                    pos[0] + a.sin() * r,
                    pos[1] + (0.42 + h(op.seed, i, 563) * 0.35) * s,
                    pos[2] + a.cos() * r,
                ];
                c.segmento(
                    [pos[0], pos[1], pos[2]],
                    centro,
                    0.045 * s,
                    0.025 * s,
                    op.tronco(),
                    5,
                    op.seed + i as u32,
                );
                let cr = (0.42 + h(op.seed, i, 564) * 0.28) * s;
                ciuffo_con_foglie(c, centro, [cr, cr * 0.78, cr], op, specie, i);
            }
            ciuffo_con_foglie(
                c,
                [pos[0], pos[1] + 0.72 * s, pos[2]],
                [0.62 * s, 0.5 * s, 0.62 * s],
                op,
                specie,
                99,
            );
            // bacche rosse / fiori primaverili / punti neon
            let (colore_punti, emissivo) = if op.neon {
                ([0.25, 1.15, 1.25], 1.1)
            } else if op.stagione == Stagione::Primavera {
                ([0.98, 0.82, 0.88], 0.0)
            } else {
                ([0.78, 0.16, 0.14], 0.0)
            };
            c.emissivo_corrente = emissivo;
            c.vento_corrente = 0.7;
            let n_punti = match op.dettaglio {
                0 => 6,
                1 => 12,
                _ => 18,
            };
            for i in 0..n_punti {
                let a = h(op.seed, i, 565) * std::f32::consts::TAU;
                let r = (0.45 + h(op.seed, i, 566) * 0.55) * s;
                c.ciuffo(
                    [
                        pos[0] + a.sin() * r,
                        pos[1] + (0.45 + h(op.seed, i, 567) * 0.65) * s,
                        pos[2] + a.cos() * r,
                    ],
                    [0.065 * s, 0.065 * s, 0.065 * s],
                    colore_punti,
                    colore_punti,
                    op.seed + i as u32,
                    0,
                );
            }
            c.emissivo_corrente = 0.0;
            c.vento_corrente = 0.0;
        }
    }
}

/// Sentiero di terra battuta con bordi irregolari e pietre piatte,
/// da `da` a `a` (segmenti con larghezza variabile).
pub fn sentiero(c: &mut Costruttore, da: [f32; 3], a: [f32; 3], larghezza: f32, seed: u32) {
    let dir = normalize(sub(a, da));
    let lato = normalize([dir[2], 0.0, -dir[0]]);
    let passi = 10;
    let mut precedente: Option<([f32; 3], [f32; 3])> = None;
    for i in 0..=passi {
        let t = i as f32 / passi as f32;
        let centro = [
            da[0] + (a[0] - da[0]) * t + (h(seed, i, 571) - 0.5) * 0.35,
            da[1] + (a[1] - da[1]) * t + 0.03,
            da[2] + (a[2] - da[2]) * t + (h(seed, i, 572) - 0.5) * 0.35,
        ];
        let w = larghezza * (0.82 + h(seed, i, 573) * 0.4);
        let sx = [centro[0] - lato[0] * w, centro[1], centro[2] - lato[2] * w];
        let dx = [centro[0] + lato[0] * w, centro[1], centro[2] + lato[2] * w];
        if let Some((psx, pdx)) = precedente {
            let f = 0.9 + h(seed, i, 574) * 0.2;
            let col = [0.62 * f, 0.52 * f, 0.38 * f];
            let col_bordo = [0.48 * f, 0.40 * f, 0.29 * f];
            c.quad_libero([psx, sx, dx, pdx], [col_bordo, col, col, col_bordo]);
        }
        precedente = Some((sx, dx));
        if i % 2 == 0 && i > 0 && i < passi {
            c.disco_piatto(
                [centro[0], centro[1] + 0.015, centro[2]],
                larghezza * 0.42,
                [0.66, 0.63, 0.58],
                seed + i as u32,
            );
        }
    }
}

/// Aiuola fiorita: terra scura + ciuffetti + fiori colorati.
pub fn aiuola(c: &mut Costruttore, pos: [f32; 3], raggio: f32, op: &Opzioni) {
    c.disco_piatto(
        [pos[0], pos[1] + 0.04, pos[2]],
        raggio,
        [0.30, 0.22, 0.15],
        op.seed + 601,
    );
    let colori_fiori: [[f32; 3]; 5] = [
        [0.95, 0.45, 0.55],
        [0.98, 0.80, 0.30],
        [0.92, 0.90, 0.95],
        [0.65, 0.45, 0.90],
        [0.95, 0.55, 0.25],
    ];
    let n = match op.dettaglio {
        0 => 10,
        1 => 20,
        _ => 32,
    };
    for i in 0..n {
        let a = h(op.seed, i, 602) * std::f32::consts::TAU;
        let r = raggio * (0.15 + h(op.seed, i, 603) * 0.8);
        let x = pos[0] + a.sin() * r;
        let z = pos[2] + a.cos() * r;
        let alto = 0.22 + h(op.seed, i, 604) * 0.25;
        c.segmento(
            [x, pos[1] + 0.04, z],
            [x, pos[1] + alto, z],
            0.018,
            0.012,
            [0.20, 0.42, 0.18],
            4,
            op.seed + i as u32,
        );
        // corolla: 4 petali a rombo + centro giallo
        let col = if op.neon {
            [0.25, 1.1, 1.2]
        } else {
            colori_fiori[(h(op.seed, i, 605) * 5.0) as usize % 5]
        };
        c.vento_corrente = 0.8;
        if op.neon {
            c.emissivo_corrente = 0.9;
        }
        for k in 0..4 {
            let pa = k as f32 / 4.0 * std::f32::consts::TAU + h(op.seed, i, 606);
            c.foglia(
                [x, pos[1] + alto, z],
                [
                    x + pa.sin() * 0.11,
                    pos[1] + alto + 0.045,
                    z + pa.cos() * 0.11,
                ],
                0.055,
                col,
                op.seed + (i * 4 + k) as u32,
            );
        }
        c.ciuffo(
            [x, pos[1] + alto + 0.03, z],
            [0.035, 0.028, 0.035],
            [0.98, 0.78, 0.25],
            [0.98, 0.78, 0.25],
            op.seed + i as u32,
            0,
        );
        c.emissivo_corrente = 0.0;
        c.vento_corrente = 0.0;
    }
}

#[cfg(test)]
mod test {
    use super::*;
    use crate::scena::Costruttore;

    fn conta(specie: Specie, op: &Opzioni) -> (usize, usize) {
        let mut c = Costruttore::default();
        albero(&mut c, [0.0, 0.0, 0.0], specie, op);
        (c.vertici.len(), c.indici.len() / 3)
    }

    #[test]
    fn specie_generate_e_budget_triangoli() {
        for specie in [
            Specie::Quercia,
            Specie::Pino,
            Specie::Salice,
            Specie::Ciliegio,
            Specie::Palma,
            Specie::Cespuglio,
        ] {
            let (v, t) = conta(specie, &Opzioni::nuova(42, 1.0));
            assert!(v > 200, "{specie:?} troppo povero: {v} vertici");
            // budget GPU modesta: un albero medio resta sotto ~4k tris
            assert!(t < 3400, "{specie:?} troppo pesante: {t} tris");
        }
    }

    #[test]
    fn dettaglio_scala_la_geometria() {
        let mut basso = Opzioni::nuova(7, 1.0);
        basso.dettaglio = 0;
        let mut alto = Opzioni::nuova(7, 1.0);
        alto.dettaglio = 2;
        assert!(conta(Specie::Quercia, &basso).1 < conta(Specie::Quercia, &alto).1);
        assert!(conta(Specie::Pino, &basso).1 < conta(Specie::Pino, &alto).1);
    }

    #[test]
    fn inverno_piu_spoglio_e_neon_emissivo() {
        let estate = Opzioni::nuova(11, 1.0);
        let mut inverno = estate;
        inverno.stagione = Stagione::Inverno;
        assert!(conta(Specie::Quercia, &inverno).1 < conta(Specie::Quercia, &estate).1);
        let mut neon = estate;
        neon.neon = true;
        let mut c = Costruttore::default();
        albero(&mut c, [0.0, 0.0, 0.0], Specie::Quercia, &neon);
        assert!(c.vertici.iter().any(|v| v.emissivo > 0.2));
        // peso vento presente sulle foglie, assente sul tronco
        assert!(c.vertici.iter().any(|v| v.alfa > 1.4));
        assert!(c.vertici.iter().any(|v| (v.alfa - 1.0).abs() < 0.001));
    }

    #[test]
    fn deterministico_da_seed() {
        let a = conta(Specie::Salice, &Opzioni::nuova(99, 1.3));
        let b = conta(Specie::Salice, &Opzioni::nuova(99, 1.3));
        assert_eq!(a, b);
        let somma = |seed: u32| {
            let mut c = Costruttore::default();
            albero(
                &mut c,
                [0.0, 0.0, 0.0],
                Specie::Salice,
                &Opzioni::nuova(seed, 1.3),
            );
            c.vertici
                .iter()
                .map(|v| v.pos[0] + v.pos[1] * 3.0)
                .sum::<f32>()
        };
        assert!((somma(99) - somma(100)).abs() > 1.0);
    }
}
