//! Edifici parametrici 3D (Braciere 5.0): casa, taverna, tempio, torre e
//! fortezza in tema fantasy, cyberpunk o misto.
//!
//! Solo API pubblica di `scena.rs`: [`ScenaBuilder`], [`Materiale`],
//! [`Costruttore`] e [`Vertice`]. Le funzioni private di scena (cielo,
//! finestra, pedina, albero...) sono reimplementate qui in versione
//! parametrica.
//!
//! Convenzioni: edificio centrato nell'origine, fronte (porta e finestre
//! principali) verso +z, lato finestrato verso +x (la camera del parent
//! guarda da +x/+z). Altezza piano ~2.6, pavimento del piano terra a
//! y = 0.18 su piattaforma. Il tetto usa `alfa_corrente = tetto_alfa`
//! (fade per vedere gli interni); con `piano_attivo = Some(n)` i piani
//! sopra `n` diventano una sagoma appena accennata (alfa 0.03).

use crate::scena::{Costruttore, Materiale, ScenaBuilder, Vertice};

// ---------------------------------------------------------------------------
// API pubblica: tema, tipo, materiali, parametri
// ---------------------------------------------------------------------------

#[derive(Clone, Copy, PartialEq, Eq, Debug, Hash)]
pub enum Tema {
    Fantasy,
    Cyberpunk,
    Misto,
}

impl Tema {
    pub fn nome(self) -> &'static str {
        match self {
            Tema::Fantasy => "Fantasy",
            Tema::Cyberpunk => "Cyberpunk",
            Tema::Misto => "Misto",
        }
    }
    pub fn da_nome(s: &str) -> Option<Self> {
        match s.trim().to_ascii_lowercase().as_str() {
            "fantasy" | "fantasia" | "medievale" => Some(Tema::Fantasy),
            "cyberpunk" | "cyber" | "neon" | "futuristico" => Some(Tema::Cyberpunk),
            "misto" | "mix" | "ibrido" => Some(Tema::Misto),
            _ => None,
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Hash)]
pub enum TipoEdificio {
    Casa,
    Taverna,
    Tempio,
    Torre,
    Fortezza,
}

impl TipoEdificio {
    pub fn nome(self) -> &'static str {
        match self {
            TipoEdificio::Casa => "Casa",
            TipoEdificio::Taverna => "Taverna",
            TipoEdificio::Tempio => "Tempio",
            TipoEdificio::Torre => "Torre",
            TipoEdificio::Fortezza => "Fortezza",
        }
    }
    pub fn da_nome(s: &str) -> Option<Self> {
        match s.trim().to_ascii_lowercase().as_str() {
            "casa" | "abitazione" => Some(TipoEdificio::Casa),
            "taverna" | "locanda" | "osteria" => Some(TipoEdificio::Taverna),
            "tempio" | "santuario" | "chiesa" => Some(TipoEdificio::Tempio),
            "torre" | "torrione" => Some(TipoEdificio::Torre),
            "fortezza" | "castello" | "rocca" => Some(TipoEdificio::Fortezza),
            _ => None,
        }
    }
    pub fn piani_default(self) -> u32 {
        match self {
            TipoEdificio::Casa => 2,
            TipoEdificio::Taverna => 2,
            TipoEdificio::Tempio => 1,
            TipoEdificio::Torre => 4,
            TipoEdificio::Fortezza => 3,
        }
    }
    /// (larghezza lungo x, profondità lungo z) consigliate.
    pub fn dimensioni_default(self) -> (f32, f32) {
        match self {
            TipoEdificio::Casa => (9.0, 8.0),
            TipoEdificio::Taverna => (12.0, 9.0),
            TipoEdificio::Tempio => (12.0, 10.0),
            TipoEdificio::Torre => (7.0, 7.0),
            TipoEdificio::Fortezza => (14.0, 11.0),
        }
    }
}

/// Colori personalizzabili dell'edificio. `finestra` è il colore emissivo
/// del vetro (valori > 1 alimentano il bloom), `accento` colora insegne,
/// stendardi, tappeti e — nei temi cyber/misto — le strisce neon.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct MaterialiEdificio {
    pub pavimento: [f32; 3],
    pub porta: [f32; 3],
    pub finestra: [f32; 3],
    pub accento: [f32; 3],
}

impl Default for MaterialiEdificio {
    /// Preset fantasy: legno caldo, vetro ambrato, accento rosso stendardo.
    fn default() -> Self {
        MaterialiEdificio {
            pavimento: [0.55, 0.42, 0.28],
            porta: [0.42, 0.26, 0.13],
            finestra: [1.55, 1.08, 0.52],
            accento: [0.62, 0.16, 0.18],
        }
    }
}

impl MaterialiEdificio {
    pub fn per_tema(tema: Tema) -> Self {
        match tema {
            Tema::Fantasy => MaterialiEdificio::default(),
            Tema::Cyberpunk => MaterialiEdificio {
                // pavimento scuro lucido (riflesso alto in genera), porta
                // metallo, vetro neon ciano emissivo, accento magenta.
                pavimento: [0.10, 0.12, 0.16],
                porta: [0.28, 0.32, 0.38],
                finestra: [0.15, 1.50, 1.70],
                accento: [1.60, 0.18, 0.95],
            },
            Tema::Misto => MaterialiEdificio {
                pavimento: [0.42, 0.32, 0.22],
                porta: [0.38, 0.24, 0.13],
                finestra: [0.35, 1.25, 1.35],
                accento: [0.10, 1.30, 1.45],
            },
        }
    }
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub struct ParametriEdificio {
    pub tipo: TipoEdificio,
    pub tema: Tema,
    pub piani: u32,
    pub larghezza: f32,
    pub profondita: f32,
    /// Piano "aperto" in vista interna: quelli sopra diventano sagoma.
    pub piano_attivo: Option<i32>,
    /// Alfa del tetto (1 = opaco, 0 = invisibile per vedere l'interno).
    pub tetto_alfa: f32,
    pub materiali: MaterialiEdificio,
}

impl Default for ParametriEdificio {
    fn default() -> Self {
        ParametriEdificio::nuovo(TipoEdificio::Casa, Tema::Fantasy)
    }
}

impl ParametriEdificio {
    /// Parametri con piani/dimensioni/materiali di preset per tipo e tema.
    pub fn nuovo(tipo: TipoEdificio, tema: Tema) -> Self {
        let (larghezza, profondita) = tipo.dimensioni_default();
        ParametriEdificio {
            tipo,
            tema,
            piani: tipo.piani_default(),
            larghezza,
            profondita,
            piano_attivo: None,
            tetto_alfa: 1.0,
            materiali: MaterialiEdificio::per_tema(tema),
        }
    }

    /// Hash stabile (FNV-1a) di tutti i parametri, float quantizzati:
    /// stessa chiave = stessa geometria, per la cache del parent.
    pub fn chiave(&self) -> u64 {
        fn mescola(mut h: u64, v: u64) -> u64 {
            for b in v.to_le_bytes() {
                h ^= b as u64;
                h = h.wrapping_mul(0x0000_0100_0000_01b3);
            }
            h
        }
        fn quantizza(v: f32, scala: f32) -> u64 {
            (v * scala).round() as i64 as u64
        }
        let mut h: u64 = 0xcbf2_9ce4_8422_2325;
        h = mescola(h, self.tipo as u64 + 1);
        h = mescola(h, self.tema as u64 + 11);
        h = mescola(h, self.piani as u64);
        h = mescola(h, quantizza(self.larghezza, 100.0));
        h = mescola(h, quantizza(self.profondita, 100.0));
        h = mescola(
            h,
            match self.piano_attivo {
                None => 0,
                Some(n) => (n as i64 + 1000) as u64,
            },
        );
        h = mescola(h, quantizza(self.tetto_alfa, 100.0));
        for c in [
            self.materiali.pavimento,
            self.materiali.porta,
            self.materiali.finestra,
            self.materiali.accento,
        ] {
            for v in c {
                h = mescola(h, quantizza(v, 1000.0));
            }
        }
        h
    }
}

// ---------------------------------------------------------------------------
// Contesto interno e palette
// ---------------------------------------------------------------------------

const ALTEZZA_PIANO: f32 = 2.6;
const BASE_Y: f32 = 0.18; // pavimento piano terra (piattaforma rialzata)

#[derive(Clone, Copy)]
struct Palette {
    legno: [f32; 3],
    legno_scuro: [f32; 3],
    pietra: [f32; 3],
    pietra_scura: [f32; 3],
    metallo: [f32; 3],
    muro_tinta: [f32; 3],
    tetto_tinta: [f32; 3],
    /// Secondo neon (cyber: ciano se accento è magenta e viceversa).
    neon2: [f32; 3],
}

impl Palette {
    fn per_tema(tema: Tema, mat: &MaterialiEdificio) -> Self {
        match tema {
            Tema::Fantasy => Palette {
                legno: [0.38, 0.25, 0.14],
                legno_scuro: [0.28, 0.18, 0.10],
                pietra: [0.56, 0.53, 0.48],
                pietra_scura: [0.42, 0.40, 0.37],
                metallo: [0.45, 0.46, 0.50],
                muro_tinta: [1.0, 1.0, 1.0],
                tetto_tinta: [1.0, 1.0, 1.0],
                neon2: mat.accento,
            },
            Tema::Cyberpunk => Palette {
                legno: [0.16, 0.18, 0.22],
                legno_scuro: [0.10, 0.11, 0.14],
                pietra: [0.24, 0.27, 0.33],
                pietra_scura: [0.15, 0.17, 0.21],
                metallo: [0.55, 0.60, 0.68],
                muro_tinta: [0.36, 0.40, 0.50],
                tetto_tinta: [0.24, 0.27, 0.34],
                neon2: [0.10, 1.45, 1.65],
            },
            Tema::Misto => Palette {
                legno: [0.36, 0.24, 0.14],
                legno_scuro: [0.26, 0.17, 0.10],
                pietra: [0.52, 0.50, 0.46],
                pietra_scura: [0.40, 0.38, 0.35],
                metallo: [0.48, 0.50, 0.55],
                muro_tinta: [0.95, 0.92, 0.88],
                tetto_tinta: [0.90, 0.85, 0.85],
                neon2: [1.55, 0.22, 0.95],
            },
        }
    }
}

#[derive(Clone, Copy)]
struct Ctx {
    tipo: TipoEdificio,
    tema: Tema,
    piani: u32,
    visibili: u32, // piani generati per intero (<= piani)
    w: f32,
    d: f32,
    spessore: f32,
    mat: MaterialiEdificio,
    pal: Palette,
    tetto_alfa: f32, // alfa effettivo del tetto
}

impl Ctx {
    fn neon(&self) -> bool {
        matches!(self.tema, Tema::Cyberpunk | Tema::Misto)
    }
    fn y_piano(&self, piano: u32) -> f32 {
        BASE_Y + piano as f32 * ALTEZZA_PIANO
    }
    fn y_tetto(&self) -> f32 {
        BASE_Y + self.piani as f32 * ALTEZZA_PIANO
    }
    /// Rettangolo del vano scala (x0, x1, z0, z1): striscia lungo il muro +x.
    fn vano_scala(&self) -> (f32, f32, f32, f32) {
        (
            self.w / 2.0 - 1.95,
            self.w / 2.0 - self.spessore - 0.05,
            -self.d / 2.0 + self.spessore + 0.05,
            self.d / 2.0 - 0.85,
        )
    }
}

fn scala(c: [f32; 3], f: f32) -> [f32; 3] {
    [c[0] * f, c[1] * f, c[2] * f]
}
fn mescola(a: [f32; 3], b: [f32; 3], t: f32) -> [f32; 3] {
    [
        a[0] + (b[0] - a[0]) * t,
        a[1] + (b[1] - a[1]) * t,
        a[2] + (b[2] - a[2]) * t,
    ]
}
/// Pseudo-casuale deterministico 0..1 (variazioni alberi/libri/pietre).
fn hash01(a: i32, b: i32) -> f32 {
    let mut h = (a.wrapping_mul(374_761_393) ^ b.wrapping_mul(668_265_263)) as u32;
    h = (h ^ (h >> 13)).wrapping_mul(1_274_126_177);
    ((h ^ (h >> 16)) % 10_000) as f32 / 10_000.0
}

// ---------------------------------------------------------------------------
// Primitive locali non presenti nell'API pubblica di scena
// ---------------------------------------------------------------------------

/// Scatola con trasformazione arbitraria dei vertici locali (rotazioni Y/X).
fn scatola_trasformata(
    c: &mut Costruttore,
    centro: [f32; 3],
    dim: [f32; 3],
    colore: [f32; 3],
    peso: f32,
    rot: impl Fn([f32; 3]) -> [f32; 3],
) {
    let (x0, x1) = (-dim[0] / 2.0, dim[0] / 2.0);
    let (y0, y1) = (-dim[1] / 2.0, dim[1] / 2.0);
    let (z0, z1) = (-dim[2] / 2.0, dim[2] / 2.0);
    let facce: [[[f32; 3]; 4]; 6] = [
        [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]],
        [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]],
        [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]],
        [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]],
        [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]],
        [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]],
    ];
    for f in facce {
        let p: Vec<[f32; 3]> = f
            .iter()
            .map(|q| {
                let r = rot(*q);
                [centro[0] + r[0], centro[1] + r[1], centro[2] + r[2]]
            })
            .collect();
        c.quad(
            p[0],
            p[1],
            p[2],
            p[3],
            None,
            [dim[0] * 0.5, dim[1] * 0.5],
            colore,
            peso,
        );
    }
}

/// Scatola ruotata attorno a Y (anta porta socchiusa, insegne, scudi).
fn scatola_ruotata_y(
    c: &mut Costruttore,
    centro: [f32; 3],
    dim: [f32; 3],
    angolo: f32,
    colore: [f32; 3],
    peso: f32,
) {
    let (s, co) = angolo.sin_cos();
    scatola_trasformata(c, centro, dim, colore, peso, |p| {
        [p[0] * co + p[2] * s, p[1], -p[0] * s + p[2] * co]
    });
}

/// Scatola ruotata attorno a X (falde con colmo lungo X, corrimano scala).
fn scatola_ruotata_x(
    c: &mut Costruttore,
    centro: [f32; 3],
    dim: [f32; 3],
    angolo: f32,
    colore: [f32; 3],
    peso: f32,
) {
    let (s, co) = angolo.sin_cos();
    scatola_trasformata(c, centro, dim, colore, peso, |p| {
        [p[0], p[1] * co - p[2] * s, p[1] * s + p[2] * co]
    });
}

/// Striscia neon emissiva (scatola sottile).
fn neon(c: &mut Costruttore, centro: [f32; 3], dim: [f32; 3], colore: [f32; 3]) {
    c.emissivo_corrente = 1.6;
    c.scatola(centro, dim, colore, 0.0);
    c.emissivo_corrente = 0.0;
}

// ---------------------------------------------------------------------------
// Ambiente: cielo, terreno/piazza, vegetazione, lampioni, pedine
// ---------------------------------------------------------------------------

fn cielo(b: &mut ScenaBuilder, ctx: &Ctx) {
    let (orizzonte, zenit) = match ctx.tema {
        Tema::Fantasy => ([0.64, 0.76, 0.90], [0.17, 0.41, 0.81]),
        Tema::Cyberpunk => ([0.42, 0.16, 0.38], [0.05, 0.05, 0.16]),
        Tema::Misto => ([0.72, 0.52, 0.55], [0.20, 0.30, 0.62]),
    };
    let c = b.m(Materiale::Cielo);
    let raggio = 85.0;
    let (lat, lon) = (12u32, 24u32);
    let luce_n = [0.42, 0.80, 0.51]; // normale ~ direzione luce: niente ombra
    for i in 0..lat {
        let phi0 = i as f32 / lat as f32 * std::f32::consts::FRAC_PI_2;
        let phi1 = (i + 1) as f32 / lat as f32 * std::f32::consts::FRAC_PI_2;
        for j in 0..lon {
            let t0 = j as f32 / lon as f32 * std::f32::consts::TAU;
            let t1 = (j + 1) as f32 / lon as f32 * std::f32::consts::TAU;
            let p = |phi: f32, th: f32| {
                [
                    raggio * phi.sin() * th.sin(),
                    raggio * phi.cos() - 2.0,
                    raggio * phi.sin() * th.cos(),
                ]
            };
            let col = |phi: f32| mescola(orizzonte, zenit, phi.cos().max(0.0).powf(0.75));
            let (c0, c1) = (col(phi0), col(phi1));
            c.quad_colori(
                [p(phi1, t0), p(phi1, t1), p(phi0, t1), p(phi0, t0)],
                luce_n,
                [c1, c1, c0, c0],
            );
        }
    }
    match ctx.tema {
        Tema::Fantasy | Tema::Misto => {
            c.emissivo_corrente = 1.2;
            c.sfera([36.0, 33.0, -50.0], 3.1, [2.8, 2.4, 1.7], 1.0);
            c.emissivo_corrente = 0.0;
            let nuvola = if ctx.tema == Tema::Fantasy {
                [1.05, 1.05, 1.08]
            } else {
                [0.92, 0.78, 0.85]
            };
            for (centro, s) in [([-24.0, 21.0, -40.0], 1.6), ([28.0, 25.0, -32.0], 1.2)] {
                c.sfera(centro, 2.2 * s, nuvola, 0.45);
                c.sfera(
                    [centro[0] + 2.0 * s, centro[1] - 0.2, centro[2]],
                    1.6 * s,
                    nuvola,
                    0.45,
                );
                c.sfera(
                    [centro[0] - 2.0 * s, centro[1] - 0.3, centro[2] + 0.4],
                    1.4 * s,
                    nuvola,
                    0.45,
                );
            }
        }
        Tema::Cyberpunk => {
            // Luna pallida + stelle emissive
            c.emissivo_corrente = 0.9;
            c.sfera([-34.0, 30.0, -52.0], 2.6, [1.5, 1.6, 1.9], 1.0);
            for i in 0..46 {
                let x = (hash01(i, 31) - 0.5) * 130.0;
                let y = 16.0 + hash01(i, 32) * 38.0;
                let z = -34.0 - hash01(i, 33) * 38.0;
                c.sfera([x, y, z], 0.16 + hash01(i, 34) * 0.14, [1.7, 1.8, 2.0], 1.0);
            }
            c.emissivo_corrente = 0.0;
        }
    }
}

/// Disco di terreno ad anelli con variazione deterministica e foschia.
fn disco_terreno(b: &mut ScenaBuilder, ctx: &Ctx) {
    let base = match ctx.tema {
        Tema::Fantasy => [0.30, 0.48, 0.24],
        Tema::Cyberpunk => [0.075, 0.08, 0.10],
        Tema::Misto => [0.26, 0.38, 0.24],
    };
    let foschia = match ctx.tema {
        Tema::Fantasy => [0.72, 0.78, 0.84],
        Tema::Cyberpunk => [0.20, 0.10, 0.24],
        Tema::Misto => [0.55, 0.45, 0.52],
    };
    let c = b.piano();
    if ctx.tema == Tema::Cyberpunk {
        c.riflesso_corrente = 0.55; // asfalto bagnato
    }
    let (anelli, seg, raggio, y) = (10u32, 40u32, 85.0f32, -0.30f32);
    for a in 0..anelli {
        let r0 = raggio * a as f32 / anelli as f32;
        let r1 = raggio * (a + 1) as f32 / anelli as f32;
        for s in 0..seg {
            let t0 = s as f32 / seg as f32 * std::f32::consts::TAU;
            let t1 = (s + 1) as f32 / seg as f32 * std::f32::consts::TAU;
            let p = |r: f32, t: f32| [r * t.sin(), y, r * t.cos()];
            let col = |r: f32, t: f32| {
                let n = hash01((r * t.sin() * 2.0) as i32, (r * t.cos() * 2.0) as i32);
                let f = 0.88 + n * 0.24;
                mescola(scala(base, f), foschia, (r / raggio).powi(3) * 0.5)
            };
            c.quad_colori(
                [p(r0, t0), p(r1, t0), p(r1, t1), p(r0, t1)],
                [0.0, 1.0, 0.0],
                [col(r0, t0), col(r1, t0), col(r1, t1), col(r0, t1)],
            );
        }
    }
    c.riflesso_corrente = 0.0;
}

fn terreno(b: &mut ScenaBuilder, ctx: &Ctx) {
    if ctx.tema == Tema::Cyberpunk {
        disco_terreno(b, ctx); // asfalto bagnato riflettente
    } else {
        crate::terreno::disco_terreno(
            b.terreno(),
            -0.30,
            85.0,
            (ctx.w.max(ctx.d) / 2.0 + 6.0).max(10.0),
            crate::vegetazione::Stagione::Estate,
            71,
        );
        crate::terreno::sparsi_sassi(b.piano(), [0.0, 4.0], 18.0, 80, 715, |x, z| {
            if x.abs() < ctx.w / 2.0 + 2.6 && z > -ctx.d / 2.0 - 1.0 && z < ctx.d / 2.0 + 6.0 {
                None
            } else {
                Some(-0.26)
            }
        });
    }
    let (w, d) = (ctx.w, ctx.d);
    let piazza_d = match ctx.tipo {
        TipoEdificio::Tempio | TipoEdificio::Taverna => 5.2,
        _ => 4.2,
    };
    {
        let c = b.piano();
        match ctx.tema {
            Tema::Fantasy | Tema::Misto => {
                // colline lontane dietro l'edificio
                let collina = if ctx.tema == Tema::Fantasy {
                    [0.30, 0.44, 0.30]
                } else {
                    [0.28, 0.36, 0.34]
                };
                c.sfera([-34.0, -1.6, -48.0], 17.0, collina, 0.28);
                c.sfera([32.0, -2.0, -54.0], 21.0, scala(collina, 1.12), 0.25);
                c.sfera([0.0, -2.6, -64.0], 26.0, scala(collina, 1.25), 0.22);
                // piazza in pietra a lastre davanti al fronte
                c.scatola(
                    [0.0, -0.13, d / 2.0 + piazza_d / 2.0],
                    [w + 4.4, 0.26, piazza_d],
                    ctx.pal.pietra_scura,
                    0.0,
                );
                let nx = ((w + 4.0) / 1.45) as i32;
                for ix in 0..nx {
                    for iz in 0..3 {
                        let x = -((nx - 1) as f32) * 0.725 + ix as f32 * 1.45;
                        let z = d / 2.0 + 0.75 + iz as f32 * 1.45;
                        let f = 0.9 + hash01(ix, iz + 40) * 0.2;
                        c.scatola(
                            [x, 0.005, z],
                            [1.36, 0.03, 1.36],
                            scala(ctx.pal.pietra, f),
                            0.0,
                        );
                    }
                }
                // sentiero di pietre piatte verso la camera
                for i in 0..5 {
                    let z = d / 2.0 + piazza_d + 0.7 + i as f32 * 1.15;
                    let x = (hash01(i, 41) - 0.5) * 0.5;
                    c.cilindro([x, -0.22, z], 0.56, 0.50, 0.15, scala(ctx.pal.pietra, 1.05));
                }
            }
            Tema::Cyberpunk => {
                // piattaforma asfalto lucido + griglia neon sulla piazza
                c.riflesso_corrente = 0.7;
                c.scatola(
                    [0.0, -0.13, d / 2.0 + piazza_d / 2.0],
                    [w + 5.0, 0.26, piazza_d + 1.0],
                    [0.09, 0.10, 0.13],
                    0.0,
                );
                c.riflesso_corrente = 0.0;
                let z0 = d / 2.0 + 0.35;
                let z1 = d / 2.0 + piazza_d + 0.35;
                neon(c, [0.0, 0.02, z0], [w + 4.6, 0.04, 0.09], ctx.pal.neon2);
                neon(c, [0.0, 0.02, z1], [w + 4.6, 0.04, 0.09], ctx.mat.accento);
                for lato in [-1.0f32, 1.0] {
                    neon(
                        c,
                        [lato * (w / 2.0 + 2.3), 0.02, (z0 + z1) / 2.0],
                        [0.09, 0.04, z1 - z0],
                        ctx.pal.neon2,
                    );
                }
                // strisce guida verso la porta + pozzanghere riflettenti
                for lato in [-1.0f32, 1.0] {
                    neon(
                        c,
                        [lato * 1.15, 0.02, d / 2.0 + piazza_d / 2.0],
                        [0.07, 0.035, piazza_d - 0.4],
                        ctx.mat.accento,
                    );
                }
                c.riflesso_corrente = 0.9;
                for (x, z, r) in [
                    (-w / 2.0 - 0.6, d / 2.0 + 2.6, 1.1),
                    (w / 2.0 + 1.2, d / 2.0 + 4.4, 0.85),
                ] {
                    c.cilindro([x, -0.24, z], r, r, 0.05, [0.10, 0.16, 0.24]);
                }
                c.riflesso_corrente = 0.0;
                // torri lontane con finestre neon (sfondo)
                for (i, (x, z, h)) in [
                    (-24.0, -26.0, 17.0),
                    (-13.0, -32.0, 23.0),
                    (15.0, -30.0, 20.0),
                    (26.0, -22.0, 14.0),
                    (4.0, -38.0, 27.0),
                ]
                .iter()
                .enumerate()
                {
                    c.scatola(
                        [*x, h / 2.0 - 0.3, *z],
                        [6.5, *h, 6.5],
                        [0.07, 0.08, 0.12],
                        0.0,
                    );
                    let col = if i % 2 == 0 {
                        ctx.pal.neon2
                    } else {
                        ctx.mat.accento
                    };
                    for riga in 0..5 {
                        let y = 2.5 + riga as f32 * (h - 4.0) / 5.0;
                        if hash01(i as i32, riga) > 0.3 {
                            neon(c, [*x, y, z + 3.28], [4.6, 0.14, 0.05], scala(col, 0.55));
                        }
                    }
                    neon(c, [*x, h - 0.1, *z], [0.12, 0.12, 0.12], ctx.mat.accento);
                }
            }
        }
        if ctx.tema == Tema::Misto {
            // bordo neon sulla piazza di pietra
            let z1 = d / 2.0 + piazza_d - 0.15;
            neon(c, [0.0, 0.03, z1], [w + 4.2, 0.04, 0.08], ctx.mat.accento);
            for lato in [-1.0f32, 1.0] {
                neon(
                    c,
                    [lato * (w / 2.0 + 2.1), 0.03, d / 2.0 + piazza_d / 2.0],
                    [0.08, 0.04, piazza_d - 0.3],
                    ctx.pal.neon2,
                );
            }
        }
    }
}

fn albero(b: &mut ScenaBuilder, pos: [f32; 3], scala_a: f32, seed: i32, ctx: &Ctx) {
    // Vegetazione vera (vegetazione.rs); misto = lucciole neon tra le
    // foglie, cyberpunk = albero neon in fioriera (chiamato a parte).
    use crate::vegetazione::{Opzioni, Specie};
    let specie = match seed.rem_euclid(4) {
        0 => Specie::Ciliegio,
        2 => Specie::Pino,
        3 => Specie::Salice,
        _ => Specie::Quercia,
    };
    let mut op = Opzioni::nuova((seed as u32).wrapping_mul(40503).wrapping_add(3), scala_a);
    if specie == Specie::Pino {
        op.scala *= 0.85;
    }
    op.neon = ctx.tema == Tema::Cyberpunk;
    crate::vegetazione::albero(b.piano(), pos, specie, &op);
    if ctx.tema == Tema::Misto {
        let c = b.piano();
        c.emissivo_corrente = 1.3;
        c.vento_corrente = 0.8;
        for i in 0..7 {
            let a = hash01(seed, 50 + i) * std::f32::consts::TAU;
            c.ciuffo(
                [
                    pos[0] + a.sin() * scala_a * 1.1,
                    pos[1] + (2.0 + hash01(seed, 60 + i) * 1.1) * scala_a,
                    pos[2] + a.cos() * scala_a * 1.1,
                ],
                [0.055, 0.055, 0.055],
                ctx.mat.accento,
                ctx.mat.accento,
                (seed as u32).wrapping_add(i as u32),
                0,
            );
        }
        c.emissivo_corrente = 0.0;
        c.vento_corrente = 0.0;
    }
}

fn lampione(b: &mut ScenaBuilder, pos: [f32; 3], ctx: &Ctx) {
    let c = b.piano();
    let metallo = ctx.pal.metallo;
    c.cilindro(
        [pos[0], pos[1] + 0.18, pos[2]],
        0.22,
        0.16,
        0.36,
        scala(metallo, 0.6),
    );
    c.cilindro(
        [pos[0], pos[1] + 1.75, pos[2]],
        0.055,
        0.045,
        3.2,
        scala(metallo, 0.75),
    );
    // braccio verso la piazza (verso -x se a destra, +x se a sinistra)
    let verso = if pos[0] > 0.0 { -1.0 } else { 1.0 };
    c.scatola(
        [pos[0] + verso * 0.42, pos[1] + 3.32, pos[2]],
        [0.95, 0.08, 0.08],
        scala(metallo, 0.75),
        0.0,
    );
    let testa = [pos[0] + verso * 0.85, pos[1] + 3.22, pos[2]];
    c.scatola(testa, [0.42, 0.10, 0.24], scala(metallo, 0.5), 0.0);
    let luce = if ctx.neon() {
        ctx.pal.neon2
    } else {
        [2.3, 1.55, 0.65]
    };
    c.emissivo_corrente = 1.5;
    c.scatola(
        [testa[0], testa[1] - 0.09, testa[2]],
        [0.34, 0.07, 0.17],
        luce,
        0.0,
    );
    if ctx.neon() {
        c.scatola(
            [pos[0], pos[1] + 1.75, pos[2] + 0.07],
            [0.05, 2.6, 0.03],
            ctx.mat.accento,
            0.0,
        );
    }
    c.emissivo_corrente = 0.0;
}

/// Pedina semplice: base, corpo rastremato, spalle, testa, copricapo/visore.
fn pedina(b: &mut ScenaBuilder, pos: [f32; 3], colore: [f32; 3], ctx: &Ctx, cappello: bool) {
    let c = b.piano();
    let (x, y, z) = (pos[0], pos[1], pos[2]);
    c.cilindro(
        [x, y + 0.07, z],
        0.52,
        0.47,
        0.14,
        scala(ctx.pal.legno_scuro, 1.1),
    );
    if ctx.neon() {
        c.emissivo_corrente = 1.4;
        c.cilindro([x, y + 0.155, z], 0.50, 0.50, 0.03, ctx.mat.accento);
        c.emissivo_corrente = 0.0;
    }
    c.cilindro([x, y + 0.62, z], 0.40, 0.27, 0.96, colore);
    // cintura e fibbia
    c.cilindro([x, y + 0.62, z], 0.335, 0.325, 0.12, ctx.pal.legno_scuro);
    c.scatola(
        [x, y + 0.62, z + 0.33],
        [0.14, 0.10, 0.04],
        [0.80, 0.64, 0.26],
        0.0,
    );
    c.sfera([x, y + 1.16, z], 0.34, scala(colore, 0.85), 0.95);
    c.sfera([x, y + 1.52, z], 0.27, [0.85, 0.64, 0.48], 1.0);
    match ctx.tema {
        Tema::Cyberpunk => {
            // visore neon + cresta
            c.emissivo_corrente = 1.5;
            c.scatola(
                [x, y + 1.56, z + 0.22],
                [0.42, 0.09, 0.10],
                ctx.pal.neon2,
                0.0,
            );
            c.scatola([x, y + 1.86, z], [0.07, 0.20, 0.44], ctx.mat.accento, 0.0);
            c.emissivo_corrente = 0.0;
        }
        _ => {
            if cappello {
                c.cilindro([x, y + 1.74, z], 0.42, 0.40, 0.05, ctx.pal.legno_scuro);
                c.cilindro([x, y + 1.92, z], 0.27, 0.05, 0.42, scala(colore, 0.8));
            } else {
                c.cilindro([x, y + 1.86, z], 0.30, 0.03, 0.46, ctx.pal.metallo);
                // elmo
            }
        }
    }
}

// ---------------------------------------------------------------------------
// Muri con aperture vere, finestre, porta
// ---------------------------------------------------------------------------

#[derive(Clone, Copy, PartialEq)]
enum Parete {
    Fronte,   // z = +d/2, asse x, fuori +z
    Retro,    // z = -d/2, asse x, fuori -z
    Destra,   // x = +w/2, asse z, fuori +x
    Sinistra, // x = -w/2, asse z, fuori -x
}

impl Parete {
    fn lungo_z(self) -> bool {
        matches!(self, Parete::Destra | Parete::Sinistra)
    }
    fn fuori(self) -> f32 {
        match self {
            Parete::Fronte | Parete::Destra => 1.0,
            Parete::Retro | Parete::Sinistra => -1.0,
        }
    }
    /// Coordinate 3D da (posizione lungo la parete, y, offset verso fuori).
    fn punto(self, ctx: &Ctx, lungo: f32, y: f32, fuori_offset: f32) -> [f32; 3] {
        match self {
            Parete::Fronte => [lungo, y, ctx.d / 2.0 + fuori_offset],
            Parete::Retro => [lungo, y, -ctx.d / 2.0 - fuori_offset],
            Parete::Destra => [ctx.w / 2.0 + fuori_offset, y, lungo],
            Parete::Sinistra => [-ctx.w / 2.0 - fuori_offset, y, lungo],
        }
    }
    fn dim(self, lungo: f32, alt: f32, spessore: f32) -> [f32; 3] {
        if self.lungo_z() {
            [spessore, alt, lungo]
        } else {
            [lungo, alt, spessore]
        }
    }
}

/// Apertura rettangolare in una parete (coordinate assolute y).
#[derive(Clone, Copy)]
struct Apertura {
    centro: f32, // lungo l'asse della parete
    largh: f32,
    y0: f32,
    y1: f32,
    finestra: bool,
}

/// Parete di un piano con veri buchi: segmenti pieni attorno alle aperture.
fn muro_con_aperture(
    b: &mut ScenaBuilder,
    ctx: &Ctx,
    parete: Parete,
    y_base: f32,
    aperture: &[Apertura],
) {
    let estensione = if parete.lungo_z() { ctx.d } else { ctx.w };
    let (a_min, a_max) = (-estensione / 2.0, estensione / 2.0);
    let y_top = y_base + ALTEZZA_PIANO;
    // tratti pieni a tutta altezza tra un'apertura e l'altra
    let mut tratti: Vec<(f32, f32)> = vec![(a_min, a_max)];
    for ap in aperture {
        let (o0, o1) = (ap.centro - ap.largh / 2.0, ap.centro + ap.largh / 2.0);
        let mut nuovi = Vec::new();
        for (t0, t1) in tratti {
            if o0 > t0 + 0.01 {
                nuovi.push((t0, o0.min(t1)));
            }
            if o1 < t1 - 0.01 {
                nuovi.push((o1.max(t0), t1));
            }
        }
        tratti = nuovi;
    }
    let c = b.m(Materiale::Muro);
    let sp = ctx.spessore;
    for (t0, t1) in tratti {
        if t1 - t0 > 0.01 {
            c.scatola(
                parete.punto(ctx, (t0 + t1) / 2.0, (y_base + y_top) / 2.0, -sp / 2.0),
                parete.dim(t1 - t0, ALTEZZA_PIANO, sp),
                ctx.pal.muro_tinta,
                1.0,
            );
        }
    }
    for ap in aperture {
        if ap.y0 > y_base + 0.01 {
            c.scatola(
                parete.punto(ctx, ap.centro, (y_base + ap.y0) / 2.0, -sp / 2.0),
                parete.dim(ap.largh, ap.y0 - y_base, sp),
                ctx.pal.muro_tinta,
                1.0,
            );
        }
        if ap.y1 < y_top - 0.01 {
            c.scatola(
                parete.punto(ctx, ap.centro, (ap.y1 + y_top) / 2.0, -sp / 2.0),
                parete.dim(ap.largh, y_top - ap.y1, sp),
                ctx.pal.muro_tinta,
                1.0,
            );
        }
        // spalle interne dell'apertura (profondità del muro)
        for lato in [-1.0f32, 1.0] {
            c.scatola(
                parete.punto(
                    ctx,
                    ap.centro + lato * (ap.largh / 2.0 - 0.03),
                    (ap.y0 + ap.y1) / 2.0,
                    -sp / 2.0,
                ),
                parete.dim(0.06, ap.y1 - ap.y0, sp),
                scala(ctx.pal.muro_tinta, 0.82),
                1.0,
            );
        }
    }
}

/// Finestra vera: telaio, crociera, vetro emissivo, davanzale, persiane
/// (fantasy casa/taverna) o cornice neon (cyber/misto).
fn finestra(b: &mut ScenaBuilder, ctx: &Ctx, parete: Parete, ap: &Apertura) {
    let largh = ap.largh;
    let alt = ap.y1 - ap.y0;
    let cy = (ap.y0 + ap.y1) / 2.0;
    let fuori = parete.fuori();
    let _ = fuori;
    let pos = |lungo_off: f32, y_off: f32, fuori_off: f32| {
        parete.punto(ctx, ap.centro + lungo_off, cy + y_off, fuori_off)
    };
    let dim = |l: f32, a: f32, s: f32| parete.dim(l, a, s);
    let c = b.piano();
    // vetro emissivo arretrato di metà muro
    c.emissivo_corrente = if ctx.tema == Tema::Cyberpunk {
        1.5
    } else {
        1.0
    };
    c.scatola(
        pos(0.0, 0.0, -ctx.spessore * 0.45),
        dim(largh - 0.06, alt - 0.06, 0.05),
        ctx.mat.finestra,
        0.0,
    );
    c.emissivo_corrente = 0.0;
    let telaio = if ctx.tema == Tema::Cyberpunk {
        ctx.pal.metallo
    } else {
        ctx.pal.legno_scuro
    };
    let t = 0.11;
    for lato in [-1.0f32, 1.0] {
        c.scatola(
            pos(lato * (largh / 2.0 - t / 2.0), 0.0, -0.04),
            dim(t, alt, 0.18),
            telaio,
            0.0,
        );
    }
    c.scatola(
        pos(0.0, alt / 2.0 - t / 2.0, -0.04),
        dim(largh, t, 0.18),
        telaio,
        0.0,
    );
    c.scatola(
        pos(0.0, -alt / 2.0 + t / 2.0, -0.04),
        dim(largh, t, 0.18),
        telaio,
        0.0,
    );
    // crociera / montanti
    if largh > 0.55 {
        c.scatola(pos(0.0, 0.0, -0.06), dim(0.06, alt - t, 0.10), telaio, 0.0);
        if ctx.tema != Tema::Cyberpunk {
            c.scatola(
                pos(0.0, 0.0, -0.06),
                dim(largh - t, 0.06, 0.10),
                telaio,
                0.0,
            );
        } else {
            for lato in [-1.0f32, 1.0] {
                c.scatola(
                    pos(lato * largh / 4.0, 0.0, -0.06),
                    dim(0.045, alt - t, 0.08),
                    telaio,
                    0.0,
                );
            }
        }
    }
    // davanzale e architrave
    c.scatola(
        pos(0.0, -alt / 2.0 - 0.05, 0.06),
        dim(largh + 0.26, 0.10, 0.36),
        ctx.pal.pietra,
        0.0,
    );
    match ctx.tipo {
        TipoEdificio::Tempio if ctx.tema == Tema::Fantasy => {
            // timpano triangolare sopra la finestra alta
            let zf = 0.10;
            let (p1, p2, p3) = (
                pos(-largh / 2.0 - 0.18, alt / 2.0 + 0.04, zf),
                pos(largh / 2.0 + 0.18, alt / 2.0 + 0.04, zf),
                pos(0.0, alt / 2.0 + 0.42, zf),
            );
            if parete.lungo_z() {
                c.triangolo(p2, p1, p3, ctx.pal.pietra, 0.0);
            } else if parete == Parete::Retro {
                c.triangolo(p2, p1, p3, ctx.pal.pietra, 0.0);
            } else {
                c.triangolo(p1, p2, p3, ctx.pal.pietra, 0.0);
            }
            c.scatola(
                pos(0.0, alt / 2.0 + 0.02, 0.02),
                dim(largh + 0.36, 0.09, 0.24),
                ctx.pal.pietra,
                0.0,
            );
        }
        _ => {
            c.scatola(
                pos(0.0, alt / 2.0 + 0.08, 0.03),
                dim(largh + 0.32, 0.14, 0.28),
                ctx.pal.pietra,
                0.0,
            );
        }
    }
    if ctx.neon() {
        // cornice neon sottile attorno al vetro
        let col = if ctx.tema == Tema::Cyberpunk {
            ctx.pal.neon2
        } else {
            ctx.mat.accento
        };
        neon(
            c,
            pos(0.0, alt / 2.0 + 0.17, 0.05),
            dim(largh + 0.30, 0.045, 0.05),
            col,
        );
        neon(
            c,
            pos(0.0, -alt / 2.0 - 0.13, 0.10),
            dim(largh + 0.30, 0.045, 0.05),
            col,
        );
    } else if matches!(ctx.tipo, TipoEdificio::Casa | TipoEdificio::Taverna) && largh > 0.7 {
        // persiane aperte con lamelle + fioriera sul davanzale
        let persiana = mescola([0.20, 0.38, 0.30], ctx.mat.accento, 0.25);
        for lato in [-1.0f32, 1.0] {
            let px = lato * (largh / 2.0 + largh * 0.23);
            c.scatola(
                pos(px, 0.0, 0.03),
                dim(largh * 0.42, alt, 0.05),
                persiana,
                0.0,
            );
            for i in 0..5 {
                let oy = -alt / 2.0 + (i as f32 + 0.5) * alt / 5.0;
                c.scatola(
                    pos(px, oy, 0.08),
                    dim(largh * 0.38, 0.045, 0.06),
                    scala(persiana, 0.75),
                    0.0,
                );
            }
        }
        c.scatola(
            pos(0.0, -alt / 2.0 + 0.06, 0.16),
            dim(largh * 0.8, 0.16, 0.20),
            ctx.pal.legno,
            0.0,
        );
        for i in 0..4 {
            let ox = -largh * 0.3 + i as f32 * largh * 0.2;
            c.sfera(
                pos(ox, -alt / 2.0 + 0.20, 0.16),
                0.11,
                [0.22, 0.44, 0.20],
                0.8,
            );
            c.sfera(
                pos(ox + 0.05, -alt / 2.0 + 0.28, 0.20),
                0.055,
                scala(ctx.mat.accento, 1.25),
                1.0,
            );
        }
    }
}

/// Porta sul fronte (+z): telaio, anta socchiusa (doppia per la fortezza,
/// scorrevole metallica cyberpunk), gradini, lanterna/neon sopra.
fn porta(b: &mut ScenaBuilder, ctx: &Ctx, centro_x: f32, largh: f32, alt: f32) {
    let z = ctx.d / 2.0;
    let y0 = BASE_Y;
    let c = b.piano();
    // stipiti e architrave in pietra/metallo
    let stipite = if ctx.tema == Tema::Cyberpunk {
        ctx.pal.metallo
    } else {
        ctx.pal.pietra
    };
    for lato in [-1.0f32, 1.0] {
        c.scatola(
            [
                centro_x + lato * (largh / 2.0 + 0.09),
                y0 + alt / 2.0,
                z + 0.02,
            ],
            [0.18, alt + 0.1, 0.30],
            stipite,
            0.0,
        );
    }
    c.scatola(
        [centro_x, y0 + alt + 0.10, z + 0.02],
        [largh + 0.55, 0.20, 0.34],
        stipite,
        0.0,
    );
    // gradini
    for i in 0..2 {
        c.scatola(
            [
                centro_x,
                y0 - 0.09 - i as f32 * 0.09,
                z + 0.42 + i as f32 * 0.34,
            ],
            [largh + 0.7 + i as f32 * 0.3, 0.10, 0.55],
            ctx.pal.pietra_scura,
            0.0,
        );
    }
    match ctx.tema {
        Tema::Cyberpunk => {
            // anta metallica scorrevole semiaperta + strisce neon + pannello
            let anta_w = largh * 0.92;
            let cx = centro_x + largh * 0.30;
            c.scatola(
                [cx, y0 + alt / 2.0, z - 0.10],
                [anta_w, alt, 0.09],
                ctx.mat.porta,
                0.0,
            );
            neon(
                c,
                [cx, y0 + alt - 0.16, z - 0.04],
                [anta_w - 0.15, 0.06, 0.03],
                ctx.pal.neon2,
            );
            neon(
                c,
                [cx - anta_w / 2.0 + 0.10, y0 + alt / 2.0, z - 0.04],
                [0.06, alt - 0.3, 0.03],
                ctx.mat.accento,
            );
            // oblò emissivo
            c.emissivo_corrente = 1.3;
            c.cilindro(
                [cx + 0.18, y0 + alt * 0.68, z - 0.03],
                0.17,
                0.17,
                0.04,
                ctx.mat.finestra,
            );
            c.emissivo_corrente = 0.0;
            // pannello di controllo a fianco
            c.scatola(
                [centro_x + largh / 2.0 + 0.38, y0 + 1.35, z + 0.10],
                [0.26, 0.42, 0.08],
                ctx.pal.legno_scuro,
                0.0,
            );
            neon(
                c,
                [centro_x + largh / 2.0 + 0.38, y0 + 1.44, z + 0.15],
                [0.17, 0.16, 0.02],
                ctx.pal.neon2,
            );
            neon(
                c,
                [centro_x, y0 + alt + 0.26, z + 0.12],
                [largh + 0.5, 0.05, 0.04],
                ctx.mat.accento,
            );
        }
        _ => {
            // anta/e in legno socchiuse verso l'interno, con pannelli e borchie
            let doppia = matches!(ctx.tipo, TipoEdificio::Fortezza | TipoEdificio::Tempio);
            let ante: Vec<(f32, f32)> = if doppia {
                // (x cerniera, segno direzione anta)
                vec![
                    (centro_x - largh / 2.0, 1.0),
                    (centro_x + largh / 2.0, -1.0),
                ]
            } else {
                vec![(centro_x - largh / 2.0, 1.0)]
            };
            let anta_w = if doppia { largh / 2.0 } else { largh - 0.06 };
            for (cerniera, segno) in ante {
                let angolo = segno * 0.62; // ~35° aperta verso l'interno
                let dir = [segno * angolo.cos(), -angolo.sin() * segno];
                // centro anta: dalla cerniera lungo la direzione ruotata
                let cx = cerniera + dir[0] * anta_w / 2.0;
                let cz = z - 0.06 + dir[1] * anta_w / 2.0;
                scatola_ruotata_y(
                    c,
                    [cx, y0 + alt / 2.0, cz],
                    [anta_w, alt, 0.09],
                    angolo,
                    ctx.mat.porta,
                    0.0,
                );
                // pannelli incassati (leggermente più chiari, sul fronte anta)
                let normale = [angolo.sin(), angolo.cos()];
                for (fy, fh) in [(0.68, 0.34), (0.28, 0.30)] {
                    let px = cx + normale[0] * 0.055;
                    let pz = cz + normale[1] * 0.055;
                    scatola_ruotata_y(
                        c,
                        [px, y0 + alt * fy, pz],
                        [anta_w * 0.66, alt * fh, 0.03],
                        angolo,
                        scala(ctx.mat.porta, 1.22),
                        0.0,
                    );
                }
                // bande di ferro + maniglia ad anello (sfera)
                for fy in [0.16, 0.5, 0.84] {
                    let px = cx + normale[0] * 0.06;
                    let pz = cz + normale[1] * 0.06;
                    scatola_ruotata_y(
                        c,
                        [px, y0 + alt * fy, pz],
                        [anta_w * 0.94, 0.09, 0.025],
                        angolo,
                        ctx.pal.metallo,
                        0.0,
                    );
                }
                let hx = cerniera + dir[0] * (anta_w - 0.16) + normale[0] * 0.09;
                let hz = z - 0.06 + dir[1] * (anta_w - 0.16) + normale[1] * 0.09;
                c.sfera([hx, y0 + alt * 0.48, hz], 0.07, [0.78, 0.62, 0.25], 1.0);
            }
            if ctx.tipo == TipoEdificio::Fortezza {
                // saracinesca sollevata: barre verticali sopra il varco
                for i in 0..7 {
                    let x = centro_x - largh / 2.0 + (i as f32 + 0.5) * largh / 7.0;
                    c.cilindro(
                        [x, y0 + alt - 0.28, z - 0.22],
                        0.035,
                        0.035,
                        0.62,
                        ctx.pal.metallo,
                    );
                }
                c.scatola(
                    [centro_x, y0 + alt - 0.58, z - 0.22],
                    [largh, 0.07, 0.07],
                    ctx.pal.metallo,
                    0.0,
                );
            }
            // lanterna sopra la porta (fantasy) / striscia neon (misto)
            if ctx.tema == Tema::Misto {
                neon(
                    c,
                    [centro_x, y0 + alt + 0.26, z + 0.12],
                    [largh + 0.5, 0.05, 0.04],
                    ctx.mat.accento,
                );
            } else {
                c.scatola(
                    [centro_x, y0 + alt + 0.30, z + 0.22],
                    [0.07, 0.22, 0.07],
                    ctx.pal.legno_scuro,
                    0.0,
                );
                c.emissivo_corrente = 1.4;
                c.sfera(
                    [centro_x, y0 + alt + 0.12, z + 0.24],
                    0.13,
                    [2.5, 1.55, 0.55],
                    1.0,
                );
                c.emissivo_corrente = 0.0;
                c.cilindro(
                    [centro_x, y0 + alt + 0.27, z + 0.24],
                    0.20,
                    0.05,
                    0.12,
                    ctx.pal.metallo,
                );
            }
        }
    }
}

// ---------------------------------------------------------------------------
// Solai, scala interna, arredi
// ---------------------------------------------------------------------------

/// Solaio del piano (top a y_piano) con piastrelle; dal primo piano in su
/// lascia il vano scala aperto lungo il muro +x, con travi sotto.
fn solaio(b: &mut ScenaBuilder, ctx: &Ctx, piano: u32) {
    let y = ctx.y_piano(piano);
    let (vx0, vx1, vz0, vz1) = ctx.vano_scala();
    let c = b.piano();
    let riflesso = match ctx.tema {
        Tema::Fantasy => 0.12,
        Tema::Cyberpunk => 0.65,
        Tema::Misto => 0.28,
    };
    // piastra di base (a pezzi se c'è il vano scala)
    let base_col = scala(ctx.mat.pavimento, 0.55);
    if piano == 0 {
        c.scatola(
            [0.0, y - 0.09, 0.0],
            [ctx.w + 0.5, 0.18, ctx.d + 0.5],
            ctx.pal.pietra_scura,
            0.0,
        );
    } else {
        // parte principale a sinistra del vano + pianerottoli fronte/retro
        let x1 = vx0;
        c.scatola(
            [(-ctx.w / 2.0 + x1) / 2.0, y - 0.09, 0.0],
            [x1 + ctx.w / 2.0, 0.18, ctx.d],
            base_col,
            0.0,
        );
        c.scatola(
            [
                (vx0 + ctx.w / 2.0) / 2.0,
                y - 0.09,
                (vz1 + ctx.d / 2.0) / 2.0,
            ],
            [ctx.w / 2.0 - vx0, 0.18, ctx.d / 2.0 - vz1],
            base_col,
            0.0,
        );
        c.scatola(
            [
                (vx0 + ctx.w / 2.0) / 2.0,
                y - 0.09,
                (-ctx.d / 2.0 + vz0) / 2.0,
            ],
            [ctx.w / 2.0 - vx0, 0.18, vz0 + ctx.d / 2.0],
            base_col,
            0.0,
        );
        // travi sotto il solaio (visibili dal piano inferiore)
        let mut x = -ctx.w / 2.0 + 0.9;
        while x < vx0 - 0.3 {
            c.scatola(
                [x, y - 0.27, 0.0],
                [0.18, 0.20, ctx.d - 0.5],
                ctx.pal.legno_scuro,
                0.0,
            );
            x += 1.55;
        }
        if ctx.neon() {
            neon(
                c,
                [vx0 - 0.02, y - 0.20, (vz0 + vz1) / 2.0],
                [0.04, 0.04, vz1 - vz0],
                ctx.mat.accento,
            );
        }
    }
    // piastrelle 1x1 a scacchiera morbida, saltando il vano scala
    c.riflesso_corrente = riflesso;
    let nx = ctx.w.floor() as i32;
    let nz = ctx.d.floor() as i32;
    for ix in 0..nx {
        for iz in 0..nz {
            let x = -ctx.w / 2.0 + 0.5 + ix as f32 + (ctx.w - nx as f32) / 2.0;
            let z = -ctx.d / 2.0 + 0.5 + iz as f32 + (ctx.d - nz as f32) / 2.0;
            if piano > 0 && x > vx0 - 0.4 && x < vx1 + 0.4 && z > vz0 - 0.4 && z < vz1 + 0.4 {
                continue;
            }
            let chiaro = (ix + iz) % 2 == 0;
            let col = if chiaro {
                ctx.mat.pavimento
            } else {
                scala(ctx.mat.pavimento, 0.78)
            };
            c.quad(
                [x - 0.47, y + 0.012, z + 0.47],
                [x + 0.47, y + 0.012, z + 0.47],
                [x + 0.47, y + 0.012, z - 0.47],
                [x - 0.47, y + 0.012, z - 0.47],
                Some([0.0, 1.0, 0.0]),
                [1.0, 1.0],
                col,
                0.0,
            );
        }
    }
    c.riflesso_corrente = 0.0;
}

/// Scala a rampa unica lungo il muro +x: sale dal fronte (z+) al retro (z-),
/// gradini veri, cosciale, corrimano con colonnine, pianerottolo in cima.
fn scala_interna(b: &mut ScenaBuilder, ctx: &Ctx, piano: u32) {
    let y0 = ctx.y_piano(piano);
    let (vx0, vx1, vz0, vz1) = ctx.vano_scala();
    let largh = vx1 - vx0 - 0.15;
    let cx = (vx0 + vx1) / 2.0;
    let gradini = 13u32;
    let corsa = vz1 - vz0;
    let pedata = corsa / gradini as f32;
    let alzata = ALTEZZA_PIANO / gradini as f32;
    let c = b.piano();
    for i in 0..gradini {
        let z = vz1 - (i as f32 + 0.5) * pedata;
        let y = y0 + (i as f32 + 1.0) * alzata;
        let col = if ctx.tema == Tema::Cyberpunk {
            ctx.pal.metallo
        } else {
            scala(ctx.mat.pavimento, 0.92)
        };
        c.scatola(
            [cx, y - alzata / 2.0, z],
            [largh, alzata, pedata + 0.04],
            col,
            0.0,
        );
        if ctx.neon() {
            neon(
                c,
                [vx0 + 0.06, y + 0.012, z],
                [0.05, 0.025, pedata * 0.9],
                ctx.pal.neon2,
            );
        }
    }
    // cosciale inclinato sul lato aperto
    let pendenza = (ALTEZZA_PIANO / corsa).atan();
    let lunghezza = (corsa * corsa + ALTEZZA_PIANO * ALTEZZA_PIANO).sqrt();
    scatola_ruotata_x(
        c,
        [
            vx0 + 0.05,
            y0 + ALTEZZA_PIANO / 2.0 - 0.18,
            (vz0 + vz1) / 2.0,
        ],
        [0.09, 0.34, lunghezza],
        pendenza,
        ctx.pal.legno_scuro,
        0.0,
    );
    // corrimano inclinato + colonnine
    scatola_ruotata_x(
        c,
        [
            vx0 + 0.05,
            y0 + ALTEZZA_PIANO / 2.0 + 0.85,
            (vz0 + vz1) / 2.0,
        ],
        [0.08, 0.08, lunghezza],
        pendenza,
        if ctx.neon() {
            ctx.pal.metallo
        } else {
            ctx.pal.legno
        },
        0.0,
    );
    if ctx.neon() {
        // filo neon sotto il corrimano
        c.emissivo_corrente = 1.5;
        scatola_ruotata_x(
            c,
            [
                vx0 + 0.05,
                y0 + ALTEZZA_PIANO / 2.0 + 0.78,
                (vz0 + vz1) / 2.0,
            ],
            [0.035, 0.035, lunghezza],
            pendenza,
            ctx.mat.accento,
            0.0,
        );
        c.emissivo_corrente = 0.0;
    }
    for i in 0..6 {
        let t = i as f32 / 5.0;
        let z = vz1 - t * corsa;
        let y_gradino = y0 + t * ALTEZZA_PIANO;
        c.scatola(
            [vx0 + 0.05, y_gradino + 0.45, z],
            [0.06, 0.9, 0.06],
            ctx.pal.legno_scuro,
            0.0,
        );
    }
    // palo di partenza con sfera (fantasy) / luce (neon)
    c.scatola(
        [vx0 + 0.05, y0 + 0.55, vz1 + 0.05],
        [0.13, 1.1, 0.13],
        ctx.pal.legno_scuro,
        0.0,
    );
    if ctx.neon() {
        c.emissivo_corrente = 1.5;
        c.sfera(
            [vx0 + 0.05, y0 + 1.18, vz1 + 0.05],
            0.09,
            ctx.pal.neon2,
            1.0,
        );
        c.emissivo_corrente = 0.0;
    } else {
        c.sfera(
            [vx0 + 0.05, y0 + 1.18, vz1 + 0.05],
            0.10,
            ctx.pal.legno,
            1.0,
        );
    }
}

/// Ringhiera attorno al vano scala sul piano di arrivo.
fn ringhiera_vano(b: &mut ScenaBuilder, ctx: &Ctx, piano: u32) {
    if piano == 0 {
        return;
    }
    let y = ctx.y_piano(piano);
    let (vx0, _vx1, vz0, vz1) = ctx.vano_scala();
    let c = b.piano();
    let col = if ctx.neon() {
        ctx.pal.metallo
    } else {
        ctx.pal.legno
    };
    // lato aperto lungo z (con varco in cima alla rampa, verso il retro)
    let z_fine = vz0 + 1.15;
    c.scatola(
        [vx0 - 0.02, y + 0.92, (z_fine + vz1) / 2.0],
        [0.08, 0.08, vz1 - z_fine],
        col,
        0.0,
    );
    let mut z = z_fine + 0.15;
    while z < vz1 {
        c.scatola(
            [vx0 - 0.02, y + 0.46, z],
            [0.055, 0.92, 0.055],
            ctx.pal.legno_scuro,
            0.0,
        );
        z += 0.55;
    }
    if ctx.neon() {
        neon(
            c,
            [vx0 - 0.02, y + 0.86, (z_fine + vz1) / 2.0],
            [0.04, 0.035, vz1 - z_fine],
            ctx.mat.accento,
        );
    }
}

fn tavolo(c: &mut Costruttore, ctx: &Ctx, centro: [f32; 3], dim: [f32; 2], sedie: bool) {
    let (x, y, z) = (centro[0], centro[1], centro[2]);
    c.scatola([x, y + 0.74, z], [dim[0], 0.09, dim[1]], ctx.pal.legno, 0.0);
    for (dx, dz) in [(-1.0, -1.0), (1.0, -1.0), (-1.0, 1.0), (1.0, 1.0)] {
        c.scatola(
            [
                x + dx * (dim[0] / 2.0 - 0.12),
                y + 0.36,
                z + dz * (dim[1] / 2.0 - 0.12),
            ],
            [0.11, 0.72, 0.11],
            ctx.pal.legno_scuro,
            0.0,
        );
    }
    if sedie {
        for lato in [-1.0f32, 1.0] {
            let sz = z + lato * (dim[1] / 2.0 + 0.42);
            c.scatola([x, y + 0.46, sz], [0.48, 0.07, 0.46], ctx.pal.legno, 0.0);
            c.scatola(
                [x, y + 0.78, sz + lato * 0.21],
                [0.48, 0.62, 0.06],
                ctx.pal.legno,
                0.0,
            );
            for (dx, dz) in [(-0.19, -0.18), (0.19, -0.18), (-0.19, 0.18), (0.19, 0.18)] {
                c.scatola(
                    [x + dx, y + 0.22, sz + dz],
                    [0.07, 0.45, 0.07],
                    ctx.pal.legno_scuro,
                    0.0,
                );
            }
        }
    }
    // boccale/libro sul tavolo
    c.cilindro(
        [x + dim[0] * 0.25, y + 0.88, z],
        0.09,
        0.075,
        0.18,
        ctx.pal.metallo,
    );
    c.scatola(
        [x - dim[0] * 0.22, y + 0.82, z + 0.1],
        [0.42, 0.07, 0.32],
        scala(ctx.mat.accento, 0.85),
        0.0,
    );
}

fn letto(c: &mut Costruttore, ctx: &Ctx, centro: [f32; 3], lungo_z: bool) {
    let (x, y, z) = (centro[0], centro[1], centro[2]);
    let dim = |a: f32, b: f32| if lungo_z { [b, a] } else { [a, b] };
    let d = dim(2.15, 1.15);
    c.scatola(
        [x, y + 0.28, z],
        [d[0], 0.38, d[1]],
        ctx.pal.legno_scuro,
        0.0,
    );
    c.scatola(
        [x, y + 0.52, z],
        [d[0] - 0.1, 0.18, d[1] - 0.1],
        [0.88, 0.85, 0.78],
        0.0,
    );
    // coperta accento sui 2/3 + cuscino
    let off = if lungo_z { [0.0, 0.28] } else { [0.28, 0.0] };
    let dc = dim(1.45, 1.02);
    c.scatola(
        [x + off[0], y + 0.60, z + off[1]],
        [dc[0], 0.10, dc[1]],
        scala(ctx.mat.accento, 0.8),
        0.0,
    );
    let off2 = if lungo_z { [0.0, -0.78] } else { [-0.78, 0.0] };
    let dp = dim(0.52, 0.82);
    c.scatola(
        [x + off2[0], y + 0.63, z + off2[1]],
        [dp[0], 0.16, dp[1]],
        [0.94, 0.92, 0.88],
        0.0,
    );
    let off3 = if lungo_z { [0.0, -1.08] } else { [-1.08, 0.0] };
    let dt = dim(0.10, 1.15);
    c.scatola(
        [x + off3[0], y + 0.62, z + off3[1]],
        [dt[0], 1.05, dt[1]],
        ctx.pal.legno,
        0.0,
    );
}

fn scaffale(c: &mut Costruttore, ctx: &Ctx, centro: [f32; 3], lungo_z: bool, seed: i32) {
    let (x, y, z) = (centro[0], centro[1], centro[2]);
    let dim = |l: f32, s: f32| if lungo_z { [s, l] } else { [l, s] };
    let d = dim(1.7, 0.38);
    for lato in [-1.0f32, 1.0] {
        let off = if lungo_z {
            [0.0, lato * 0.81]
        } else {
            [lato * 0.81, 0.0]
        };
        let dd = dim(0.08, 0.38);
        c.scatola(
            [x + off[0], y + 1.0, z + off[1]],
            [dd[0], 2.0, dd[1]],
            ctx.pal.legno_scuro,
            0.0,
        );
    }
    let libri = [
        [0.55, 0.16, 0.14],
        [0.14, 0.30, 0.45],
        [0.16, 0.42, 0.24],
        [0.62, 0.45, 0.16],
        [0.38, 0.20, 0.45],
    ];
    for ripiano in 0..4 {
        let ry = y + 0.18 + ripiano as f32 * 0.48;
        c.scatola([x, ry, z], [d[0], 0.06, d[1]], ctx.pal.legno, 0.0);
        let mut t = -0.72f32;
        let mut i = 0;
        while t < 0.62 {
            let bw = 0.09 + hash01(seed + ripiano * 17, i) * 0.08;
            if hash01(seed, ripiano * 31 + i) > 0.16 {
                let col = if ctx.tema == Tema::Cyberpunk && i % 4 == 0 {
                    ctx.pal.neon2
                } else {
                    libri[(i as usize + ripiano as usize) % libri.len()]
                };
                let off = if lungo_z {
                    [0.0, t + bw / 2.0]
                } else {
                    [t + bw / 2.0, 0.0]
                };
                let dd = dim(bw, 0.26);
                if ctx.tema == Tema::Cyberpunk && i % 4 == 0 {
                    c.emissivo_corrente = 0.9;
                }
                c.scatola(
                    [x + off[0], ry + 0.20, z + off[1]],
                    [dd[0], 0.34, dd[1]],
                    col,
                    0.0,
                );
                c.emissivo_corrente = 0.0;
            }
            t += bw + 0.015;
            i += 1;
        }
    }
    c.scatola(
        [x, y + 2.03, z],
        [d[0] + 0.06, 0.07, d[1] + 0.06],
        ctx.pal.legno_scuro,
        0.0,
    );
}

fn barile_cassa(c: &mut Costruttore, ctx: &Ctx, pos: [f32; 3], barile: bool) {
    if barile {
        c.cilindro(
            [pos[0], pos[1] + 0.46, pos[2]],
            0.36,
            0.36,
            0.92,
            ctx.pal.legno,
        );
        c.cilindro(
            [pos[0], pos[1] + 0.46, pos[2]],
            0.39,
            0.39,
            0.30,
            scala(ctx.pal.legno, 1.12),
        );
        for fy in [0.16, 0.76] {
            c.cilindro(
                [pos[0], pos[1] + fy, pos[2]],
                0.385,
                0.385,
                0.06,
                ctx.pal.metallo,
            );
        }
    } else {
        c.scatola(
            [pos[0], pos[1] + 0.36, pos[2]],
            [0.78, 0.72, 0.78],
            scala(ctx.pal.legno, 1.15),
            0.0,
        );
        c.scatola(
            [pos[0], pos[1] + 0.36, pos[2] + 0.40],
            [0.82, 0.12, 0.03],
            ctx.pal.legno_scuro,
            0.0,
        );
        c.scatola(
            [pos[0], pos[1] + 0.36, pos[2] - 0.40],
            [0.82, 0.12, 0.03],
            ctx.pal.legno_scuro,
            0.0,
        );
    }
}

fn lanterna_appesa(c: &mut Costruttore, ctx: &Ctx, x: f32, y_soffitto: f32, z: f32) {
    c.cilindro(
        [x, y_soffitto - 0.30, z],
        0.025,
        0.025,
        0.6,
        ctx.pal.legno_scuro,
    );
    let luce = if ctx.neon() {
        ctx.pal.neon2
    } else {
        [2.5, 1.6, 0.6]
    };
    c.emissivo_corrente = 1.45;
    c.sfera([x, y_soffitto - 0.72, z], 0.15, luce, 1.0);
    c.emissivo_corrente = 0.0;
    c.cilindro([x, y_soffitto - 0.55, z], 0.21, 0.06, 0.12, ctx.pal.metallo);
}

/// Arredi leggeri di un piano visibile, secondo tipo e piano.
fn interni(b: &mut ScenaBuilder, ctx: &Ctx, piano: u32) {
    let y = ctx.y_piano(piano);
    let xi = ctx.w / 2.0 - ctx.spessore; // interno x
    let zi = ctx.d / 2.0 - ctx.spessore;
    let (vx0, _, _, _) = ctx.vano_scala();
    let sinistra = -xi + 1.35;
    let centro_x = (-xi + vx0) / 2.0 - 0.2;
    {
        let c = b.piano();
        // tappeto centrale (accento smorzato; neon sottile ai bordi se cyber)
        let tappeto = mescola(scala(ctx.mat.accento, 0.55), [0.30, 0.24, 0.20], 0.45);
        c.scatola(
            [centro_x, y + 0.03, 0.0],
            [(vx0 + xi) * 0.62, 0.035, ctx.d * 0.44],
            tappeto,
            0.0,
        );
        if ctx.neon() {
            neon(
                c,
                [centro_x, y + 0.055, ctx.d * 0.22],
                [(vx0 + xi) * 0.62, 0.02, 0.05],
                ctx.mat.accento,
            );
            neon(
                c,
                [centro_x, y + 0.055, -ctx.d * 0.22],
                [(vx0 + xi) * 0.62, 0.02, 0.05],
                ctx.pal.neon2,
            );
        }
        lanterna_appesa(c, ctx, centro_x, y + ALTEZZA_PIANO - 0.05, 0.0);
        match (ctx.tipo, piano) {
            (TipoEdificio::Taverna, 0) => {
                // bancone lungo il retro con mensole, bottiglie, sgabelli
                let bz = -zi + 0.85;
                c.scatola(
                    [centro_x - 0.4, y + 0.55, bz],
                    [ctx.w * 0.52, 1.10, 0.72],
                    ctx.pal.legno_scuro,
                    0.0,
                );
                c.scatola(
                    [centro_x - 0.4, y + 1.14, bz + 0.06],
                    [ctx.w * 0.56, 0.09, 0.92],
                    scala(ctx.pal.legno, 1.25),
                    0.0,
                );
                if ctx.neon() {
                    neon(
                        c,
                        [centro_x - 0.4, y + 0.92, bz + 0.40],
                        [ctx.w * 0.52, 0.05, 0.03],
                        ctx.mat.accento,
                    );
                }
                for i in 0..5 {
                    let x = centro_x - ctx.w * 0.24 + i as f32 * ctx.w * 0.12;
                    c.cilindro([x, y + 0.30, bz + 0.95], 0.21, 0.21, 0.08, ctx.pal.legno);
                    c.cilindro(
                        [x, y + 0.15, bz + 0.95],
                        0.06,
                        0.08,
                        0.30,
                        ctx.pal.legno_scuro,
                    );
                }
                // mensole con bottiglie sulla parete di fondo
                for ripiano in 0..2 {
                    let ry = y + 1.55 + ripiano as f32 * 0.55;
                    c.scatola(
                        [centro_x - 0.4, ry, -zi + 0.22],
                        [ctx.w * 0.5, 0.06, 0.34],
                        ctx.pal.legno,
                        0.0,
                    );
                    for i in 0..9 {
                        let x = centro_x - ctx.w * 0.22 + i as f32 * ctx.w * 0.055;
                        let col =
                            [[0.16, 0.45, 0.22], [0.55, 0.30, 0.10], [0.20, 0.30, 0.55]][i % 3];
                        if ctx.neon() {
                            c.emissivo_corrente = 0.55;
                        }
                        c.cilindro([x, ry + 0.19, -zi + 0.22], 0.075, 0.05, 0.32, col);
                        c.emissivo_corrente = 0.0;
                    }
                }
                tavolo(c, ctx, [sinistra + 0.5, y, zi - 1.7], [1.7, 1.05], true);
                tavolo(c, ctx, [centro_x + 0.9, y, zi - 1.6], [1.7, 1.05], true);
                barile_cassa(c, ctx, [sinistra - 0.4, y, -zi + 0.8], true);
                barile_cassa(c, ctx, [sinistra + 0.45, y, -zi + 0.75], true);
            }
            (TipoEdificio::Tempio, 0) => {
                // altare su pedana, bracieri, panche in due file, statue
                let az = -zi + 1.5;
                c.scatola(
                    [centro_x, y + 0.14, az + 0.6],
                    [4.6, 0.28, 2.6],
                    ctx.pal.pietra_scura,
                    0.0,
                );
                c.scatola(
                    [centro_x, y + 0.75, az],
                    [2.3, 0.95, 1.0],
                    ctx.pal.pietra,
                    0.0,
                );
                c.scatola(
                    [centro_x, y + 1.28, az],
                    [2.6, 0.12, 1.25],
                    scala(ctx.pal.pietra, 1.15),
                    0.0,
                );
                c.scatola(
                    [centro_x, y + 0.95, az + 0.53],
                    [1.5, 0.55, 0.04],
                    scala(ctx.mat.accento, 0.85),
                    0.0,
                );
                // reliquia emissiva sull'altare
                c.emissivo_corrente = 1.5;
                c.sfera([centro_x, y + 1.62, az], 0.24, ctx.mat.finestra, 1.15);
                c.emissivo_corrente = 0.0;
                c.cilindro(
                    [centro_x, y + 1.40, az],
                    0.10,
                    0.16,
                    0.14,
                    [0.80, 0.64, 0.26],
                );
                for lato in [-1.0f32, 1.0] {
                    let bx = centro_x + lato * 2.1;
                    c.cilindro([bx, y + 0.45, az + 0.7], 0.16, 0.26, 0.9, ctx.pal.metallo);
                    c.cilindro([bx, y + 0.98, az + 0.7], 0.42, 0.30, 0.22, ctx.pal.metallo);
                    c.emissivo_corrente = 1.5;
                    let fiamma = if ctx.neon() {
                        ctx.pal.neon2
                    } else {
                        [2.6, 1.2, 0.3]
                    };
                    c.sfera([bx, y + 1.24, az + 0.7], 0.24, fiamma, 1.3);
                    c.emissivo_corrente = 0.0;
                }
                for fila in 0..3 {
                    for lato in [-1.0f32, 1.0] {
                        let px = centro_x + lato * 1.65;
                        let pz = az + 2.6 + fila as f32 * 1.25;
                        if pz < zi - 0.8 {
                            c.scatola([px, y + 0.47, pz], [2.3, 0.09, 0.48], ctx.pal.legno, 0.0);
                            c.scatola(
                                [px, y + 0.82, pz + 0.26],
                                [2.3, 0.55, 0.07],
                                ctx.pal.legno,
                                0.0,
                            );
                            for dx in [-0.95, 0.95] {
                                c.scatola(
                                    [px + dx, y + 0.22, pz],
                                    [0.12, 0.45, 0.42],
                                    ctx.pal.legno_scuro,
                                    0.0,
                                );
                            }
                        }
                    }
                }
            }
            (TipoEdificio::Fortezza, 0) => {
                // tavolo da guerra, rastrelliera armi, scudi, barili
                tavolo(c, ctx, [centro_x, y, 0.2], [3.4, 1.5], true);
                c.scatola(
                    [sinistra - 0.55, y + 1.05, -zi + 0.28],
                    [2.4, 2.1, 0.14],
                    ctx.pal.legno_scuro,
                    0.0,
                );
                for i in 0..4 {
                    let x = sinistra - 1.35 + i as f32 * 0.55;
                    // lancia: asta + punta
                    c.cilindro([x, y + 1.0, -zi + 0.48], 0.035, 0.035, 1.9, ctx.pal.legno);
                    c.cilindro([x, y + 2.05, -zi + 0.48], 0.09, 0.01, 0.28, ctx.pal.metallo);
                    // scudo tondo appeso
                    c.sfera(
                        [x + 0.27, y + 1.45, -zi + 0.42],
                        0.30,
                        scala(ctx.mat.accento, 0.85),
                        1.0,
                    );
                }
                barile_cassa(c, ctx, [sinistra - 0.5, y, zi - 1.0], true);
                barile_cassa(c, ctx, [sinistra + 0.4, y, zi - 0.9], false);
                barile_cassa(c, ctx, [vx0 - 0.8, y, -zi + 0.8], false);
            }
            (TipoEdificio::Torre, 0) => {
                // studio: scrivania, scaffali, calderone/sfera magica
                tavolo(c, ctx, [centro_x - 0.3, y, zi - 1.8], [2.0, 1.0], true);
                scaffale(c, ctx, [sinistra - 0.55, y, -zi + 0.45], false, 5);
                scaffale(c, ctx, [-xi + 0.45, y, 0.6], true, 9);
                c.cilindro(
                    [centro_x + 0.6, y + 0.42, -zi + 1.3],
                    0.52,
                    0.40,
                    0.84,
                    ctx.pal.metallo,
                );
                c.emissivo_corrente = 1.2;
                let pozione = if ctx.neon() {
                    ctx.mat.accento
                } else {
                    [0.35, 1.5, 0.55]
                };
                c.cilindro(
                    [centro_x + 0.6, y + 0.86, -zi + 1.3],
                    0.44,
                    0.44,
                    0.06,
                    pozione,
                );
                c.sfera([centro_x + 0.6, y + 1.05, -zi + 1.3], 0.13, pozione, 1.0);
                c.emissivo_corrente = 0.0;
            }
            (_, 0) => {
                // casa piano terra: tavolo, cucina con camino, scaffale
                tavolo(c, ctx, [centro_x - 0.4, y, 0.5], [2.1, 1.15], true);
                // camino sulla parete di fondo con fuoco emissivo
                let fx = sinistra - 0.3;
                c.scatola(
                    [fx, y + 1.3, -zi + 0.42],
                    [1.7, 2.6, 0.85],
                    ctx.pal.pietra,
                    0.0,
                );
                c.scatola(
                    [fx, y + 0.55, -zi + 0.78],
                    [0.95, 1.05, 0.30],
                    [0.08, 0.06, 0.05],
                    0.0,
                );
                c.emissivo_corrente = 1.5;
                let fuoco = if ctx.neon() {
                    ctx.pal.neon2
                } else {
                    [2.6, 1.15, 0.28]
                };
                c.sfera([fx, y + 0.42, -zi + 0.85], 0.30, fuoco, 1.25);
                c.emissivo_corrente = 0.0;
                c.scatola(
                    [fx, y + 1.28, -zi + 0.92],
                    [1.95, 0.12, 0.35],
                    ctx.pal.legno,
                    0.0,
                );
                // piano cucina
                c.scatola(
                    [centro_x + 0.8, y + 0.48, -zi + 0.55],
                    [2.6, 0.96, 0.85],
                    ctx.pal.legno_scuro,
                    0.0,
                );
                c.scatola(
                    [centro_x + 0.8, y + 1.0, -zi + 0.55],
                    [2.75, 0.09, 0.98],
                    ctx.pal.pietra,
                    0.0,
                );
                barile_cassa(c, ctx, [sinistra - 0.5, y, zi - 1.0], true);
                scaffale(c, ctx, [-xi + 0.45, y, -0.8], true, 3);
            }
            _ => {
                // piani superiori: camera con letto, scaffale, scrivania, armadio
                let varia = piano % 2 == 1;
                if varia {
                    letto(c, ctx, [sinistra - 0.2, y, -zi + 1.55], true);
                    letto(c, ctx, [sinistra + 1.55, y, -zi + 1.55], true);
                } else {
                    letto(c, ctx, [centro_x - 0.6, y, -zi + 1.15], false);
                    scaffale(
                        c,
                        ctx,
                        [sinistra - 0.55, y, zi - 0.5],
                        false,
                        piano as i32 * 7,
                    );
                }
                tavolo(c, ctx, [centro_x + 0.7, y, zi - 1.55], [1.6, 0.9], true);
                // armadio
                c.scatola(
                    [-xi + 0.42, y + 1.05, zi - 1.6],
                    [0.62, 2.1, 1.5],
                    ctx.pal.legno,
                    0.0,
                );
                c.scatola(
                    [-xi + 0.75, y + 1.05, zi - 1.6],
                    [0.04, 1.85, 0.05],
                    ctx.pal.legno_scuro,
                    0.0,
                );
                if ctx.neon() {
                    neon(
                        c,
                        [-xi + 0.76, y + 1.95, zi - 1.6],
                        [0.03, 0.05, 1.35],
                        ctx.mat.accento,
                    );
                }
                barile_cassa(c, ctx, [vx0 - 0.75, y, -zi + 0.75], false);
            }
        }
    }
}

// ---------------------------------------------------------------------------
// Tetto e dettagli esterni per tipo/tema
// ---------------------------------------------------------------------------

/// Merli (crenellatura) lungo il perimetro rettangolare a quota y.
fn merli(c: &mut Costruttore, ctx: &Ctx, y: f32, w: f32, d: f32, col: [f32; 3]) {
    let passo = 0.92;
    let mut x = -w / 2.0 + 0.35;
    while x < w / 2.0 - 0.2 {
        for lato in [-1.0f32, 1.0] {
            c.scatola(
                [x, y + 0.26, lato * (d / 2.0 - 0.14)],
                [0.52, 0.52, 0.28],
                col,
                0.0,
            );
        }
        x += passo;
    }
    let mut z = -d / 2.0 + 0.35;
    while z < d / 2.0 - 0.2 {
        for lato in [-1.0f32, 1.0] {
            c.scatola(
                [lato * (w / 2.0 - 0.14), y + 0.26, z],
                [0.28, 0.52, 0.52],
                col,
                0.0,
            );
        }
        z += passo;
    }
    if ctx.neon() {
        // filo neon sotto i merli del fronte e del lato +x
        neon(
            c,
            [0.0, y - 0.04, d / 2.0 + 0.02],
            [w, 0.045, 0.04],
            ctx.mat.accento,
        );
        neon(
            c,
            [w / 2.0 + 0.02, y - 0.04, 0.0],
            [0.04, 0.045, d],
            ctx.pal.neon2,
        );
    }
}

fn tetto(b: &mut ScenaBuilder, ctx: &Ctx) {
    let y = ctx.y_tetto();
    let alfa = ctx.tetto_alfa;
    match ctx.tipo {
        TipoEdificio::Torre | TipoEdificio::Fortezza => {
            // tetto piano: lastra (Materiale::Tetto, alfa fade), parapetto, merli
            {
                let c = b.m(Materiale::Tetto);
                c.alfa_corrente = alfa;
                c.scatola(
                    [0.0, y + 0.10, 0.0],
                    [ctx.w + 0.35, 0.20, ctx.d + 0.35],
                    ctx.pal.tetto_tinta,
                    1.0,
                );
                c.alfa_corrente = 1.0;
            }
            {
                let c = b.piano();
                c.alfa_corrente = alfa;
                // parapetto continuo
                for lato in [-1.0f32, 1.0] {
                    c.scatola(
                        [0.0, y + 0.42, lato * (ctx.d / 2.0 - 0.14)],
                        [ctx.w + 0.2, 0.48, 0.28],
                        ctx.pal.pietra,
                        0.0,
                    );
                    c.scatola(
                        [lato * (ctx.w / 2.0 - 0.14), y + 0.42, 0.0],
                        [0.28, 0.48, ctx.d + 0.2],
                        ctx.pal.pietra,
                        0.0,
                    );
                }
                merli(
                    c,
                    ctx,
                    y + 0.66,
                    ctx.w + 0.2,
                    ctx.d + 0.2,
                    scala(ctx.pal.pietra, 1.06),
                );
                if ctx.tipo == TipoEdificio::Torre {
                    // asta con stendardo accento / antenna neon
                    c.cilindro([0.0, y + 1.9, 0.0], 0.05, 0.035, 3.4, ctx.pal.legno_scuro);
                    if ctx.neon() {
                        c.emissivo_corrente = 1.6;
                        c.sfera([0.0, y + 3.68, 0.0], 0.13, ctx.mat.accento, 1.0);
                        c.scatola(
                            [0.55, y + 3.15, 0.0],
                            [1.05, 0.10, 0.03],
                            ctx.pal.neon2,
                            0.0,
                        );
                        c.emissivo_corrente = 0.0;
                    } else {
                        c.scatola(
                            [0.62, y + 3.18, 0.0],
                            [1.2, 0.62, 0.04],
                            scala(ctx.mat.accento, 0.95),
                            0.0,
                        );
                        c.scatola(
                            [0.62, y + 3.18, 0.035],
                            [0.34, 0.34, 0.02],
                            [0.92, 0.88, 0.78],
                            0.0,
                        );
                    }
                    // botola + casse sul tetto
                    c.scatola(
                        [-ctx.w / 4.0, y + 0.26, -ctx.d / 4.0],
                        [1.1, 0.12, 1.1],
                        ctx.pal.legno_scuro,
                        0.0,
                    );
                    barile_cassa(c, ctx, [ctx.w / 4.0, y + 0.20, -ctx.d / 4.0], true);
                } else {
                    // fortezza: ballatoio interno, catapulta stilizzata, bracieri
                    c.scatola(
                        [0.0, y + 0.30, ctx.d / 2.0 - 0.85],
                        [ctx.w - 1.2, 0.14, 1.1],
                        ctx.pal.legno,
                        0.0,
                    );
                    for lato in [-1.0f32, 1.0] {
                        let bx = lato * (ctx.w / 2.0 - 1.5);
                        c.cilindro(
                            [bx, y + 0.55, ctx.d / 2.0 - 0.85],
                            0.30,
                            0.20,
                            0.7,
                            ctx.pal.metallo,
                        );
                        c.emissivo_corrente = 1.5;
                        let fiamma = if ctx.neon() {
                            ctx.pal.neon2
                        } else {
                            [2.6, 1.2, 0.3]
                        };
                        c.sfera([bx, y + 1.05, ctx.d / 2.0 - 0.85], 0.22, fiamma, 1.3);
                        c.emissivo_corrente = 0.0;
                    }
                    c.scatola(
                        [-ctx.w / 4.0, y + 0.55, -ctx.d / 5.0],
                        [1.9, 0.7, 1.1],
                        ctx.pal.legno_scuro,
                        0.0,
                    );
                    c.scatola_ruotata_z(
                        [-ctx.w / 4.0, y + 1.35, -ctx.d / 5.0],
                        [2.3, 0.16, 0.16],
                        0.7,
                        ctx.pal.legno,
                        0.0,
                    );
                    c.sfera(
                        [-ctx.w / 4.0 - 0.95, y + 2.05, -ctx.d / 5.0],
                        0.30,
                        ctx.pal.pietra_scura,
                        1.0,
                    );
                }
                c.alfa_corrente = 1.0;
            }
        }
        _ => {
            // tetto a falde, colmo lungo X: la falda frontale guarda la camera
            let sporgenza = 0.65;
            let mezza = ctx.d / 2.0 + sporgenza;
            let altezza_colmo = match ctx.tipo {
                TipoEdificio::Tempio => (ctx.d * 0.20).clamp(1.2, 2.0),
                _ => (ctx.d * 0.34).clamp(1.7, 3.0),
            };
            let gronda_y = y + 0.12;
            let colmo_y = gronda_y + altezza_colmo;
            let pendenza = (altezza_colmo / mezza).atan();
            let lunghezza_falda = (mezza * mezza + altezza_colmo * altezza_colmo).sqrt() + 0.22;
            {
                let c = b.m(Materiale::Tetto);
                c.alfa_corrente = alfa;
                // falda frontale (+z): scende verso +z
                scatola_ruotata_x(
                    c,
                    [0.0, (gronda_y + colmo_y) / 2.0, mezza / 2.0],
                    [ctx.w + 1.15, 0.17, lunghezza_falda],
                    pendenza,
                    ctx.pal.tetto_tinta,
                    1.0,
                );
                scatola_ruotata_x(
                    c,
                    [0.0, (gronda_y + colmo_y) / 2.0, -mezza / 2.0],
                    [ctx.w + 1.15, 0.17, lunghezza_falda],
                    -pendenza,
                    ctx.pal.tetto_tinta,
                    1.0,
                );
                c.alfa_corrente = 1.0;
            }
            {
                // timpani laterali (muro) + trave di colmo + gronde
                let c = b.m(Materiale::Muro);
                c.alfa_corrente = alfa;
                for lato in [-1.0f32, 1.0] {
                    let x = lato * (ctx.w / 2.0 - ctx.spessore / 2.0);
                    if lato > 0.0 {
                        c.triangolo(
                            [x, y, -ctx.d / 2.0],
                            [x, y, ctx.d / 2.0],
                            [x, colmo_y - 0.08, 0.0],
                            ctx.pal.muro_tinta,
                            1.0,
                        );
                    } else {
                        c.triangolo(
                            [x, y, ctx.d / 2.0],
                            [x, y, -ctx.d / 2.0],
                            [x, colmo_y - 0.08, 0.0],
                            ctx.pal.muro_tinta,
                            1.0,
                        );
                    }
                }
                c.alfa_corrente = 1.0;
            }
            {
                let c = b.piano();
                c.alfa_corrente = alfa;
                c.scatola(
                    [0.0, colmo_y + 0.10, 0.0],
                    [ctx.w + 1.25, 0.17, 0.36],
                    ctx.pal.legno_scuro,
                    0.0,
                );
                // tegole di colmo segmentate
                let mut x = -ctx.w / 2.0 - 0.3;
                while x < ctx.w / 2.0 + 0.35 {
                    c.sfera(
                        [x, colmo_y + 0.20, 0.0],
                        0.20,
                        scala(ctx.pal.tetto_tinta, 0.75),
                        0.72,
                    );
                    x += 0.58;
                }
                for lato in [-1.0f32, 1.0] {
                    // grondaia + pluviali agli angoli frontali
                    c.scatola(
                        [0.0, gronda_y - 0.16, lato * (mezza + 0.04)],
                        [ctx.w + 1.2, 0.11, 0.30],
                        ctx.pal.metallo,
                        0.0,
                    );
                    if lato > 0.0 {
                        for sx in [-1.0f32, 1.0] {
                            c.cilindro(
                                [sx * (ctx.w / 2.0 + 0.45), gronda_y / 2.0, mezza + 0.04],
                                0.055,
                                0.055,
                                gronda_y - 0.25,
                                ctx.pal.metallo,
                            );
                        }
                    }
                }
                if ctx.neon() {
                    // filo neon lungo gronda frontale e colmo
                    neon(
                        c,
                        [0.0, gronda_y - 0.05, mezza + 0.20],
                        [ctx.w + 1.2, 0.05, 0.04],
                        ctx.mat.accento,
                    );
                    neon(
                        c,
                        [0.0, colmo_y + 0.30, 0.0],
                        [ctx.w + 1.2, 0.045, 0.045],
                        ctx.pal.neon2,
                    );
                }
                // puntoni a vista sotto la falda frontale
                if ctx.tema == Tema::Fantasy {
                    let mut x = -ctx.w / 2.0 + 0.7;
                    while x < ctx.w / 2.0 {
                        scatola_ruotata_x(
                            c,
                            [x, (gronda_y + colmo_y) / 2.0 - 0.24, mezza / 2.0],
                            [0.15, 0.15, lunghezza_falda - 0.3],
                            pendenza,
                            ctx.pal.legno_scuro,
                            0.0,
                        );
                        x += 1.45;
                    }
                }
                c.alfa_corrente = 1.0;
            }
            // abbaini sulla falda frontale (casa/taverna)
            if matches!(ctx.tipo, TipoEdificio::Casa | TipoEdificio::Taverna) && ctx.w >= 8.0 {
                for lato in [-1.0f32, 1.0] {
                    let dx = lato * ctx.w * 0.26;
                    let dz = ctx.d * 0.26;
                    let dy = colmo_y - (dz / mezza) * altezza_colmo;
                    {
                        let c = b.m(Materiale::Muro);
                        c.alfa_corrente = alfa;
                        c.scatola(
                            [dx, dy + 0.28, dz],
                            [1.15, 1.05, 0.95],
                            ctx.pal.muro_tinta,
                            1.0,
                        );
                        c.alfa_corrente = 1.0;
                    }
                    {
                        let c = b.m(Materiale::Tetto);
                        c.alfa_corrente = alfa;
                        c.scatola_ruotata_z(
                            [dx + 0.34, dy + 0.98, dz],
                            [0.95, 0.11, 1.25],
                            -0.72,
                            ctx.pal.tetto_tinta,
                            1.0,
                        );
                        c.scatola_ruotata_z(
                            [dx - 0.34, dy + 0.98, dz],
                            [0.95, 0.11, 1.25],
                            0.72,
                            ctx.pal.tetto_tinta,
                            1.0,
                        );
                        c.alfa_corrente = 1.0;
                    }
                    {
                        let c = b.piano();
                        c.alfa_corrente = alfa;
                        c.emissivo_corrente = 1.1;
                        c.scatola(
                            [dx, dy + 0.30, dz + 0.50],
                            [0.68, 0.72, 0.06],
                            ctx.mat.finestra,
                            0.0,
                        );
                        c.emissivo_corrente = 0.0;
                        c.scatola(
                            [dx, dy + 0.30, dz + 0.54],
                            [0.07, 0.72, 0.05],
                            ctx.pal.legno_scuro,
                            0.0,
                        );
                        c.scatola(
                            [dx, dy + 0.30, dz + 0.54],
                            [0.68, 0.07, 0.05],
                            ctx.pal.legno_scuro,
                            0.0,
                        );
                        c.alfa_corrente = 1.0;
                    }
                }
            }
            // camino con fumo (casa/taverna); antenna (cyber)
            if matches!(ctx.tipo, TipoEdificio::Casa | TipoEdificio::Taverna) {
                let cx = ctx.w * 0.30;
                let cz = -ctx.d * 0.18;
                let cy = colmo_y - (cz.abs() / mezza) * altezza_colmo;
                {
                    let c = b.m(Materiale::Muro);
                    c.alfa_corrente = alfa;
                    c.scatola(
                        [cx, cy + 0.55, cz],
                        [0.72, 1.9, 0.72],
                        ctx.pal.muro_tinta,
                        1.0,
                    );
                    c.alfa_corrente = 1.0;
                }
                let c = b.piano();
                c.alfa_corrente = alfa;
                c.scatola([cx, cy + 1.56, cz], [0.95, 0.16, 0.95], ctx.pal.pietra, 0.0);
                if ctx.tema == Tema::Cyberpunk {
                    c.cilindro([cx, cy + 2.35, cz], 0.035, 0.02, 1.5, ctx.pal.metallo);
                    c.emissivo_corrente = 1.6;
                    c.sfera([cx, cy + 3.15, cz], 0.11, ctx.mat.accento, 1.0);
                    c.emissivo_corrente = 0.0;
                } else {
                    c.alfa_corrente = alfa.min(0.55);
                    c.sfera([cx, cy + 1.95, cz], 0.32, [0.92, 0.92, 0.95], 0.8);
                    c.sfera(
                        [cx + 0.34, cy + 2.45, cz - 0.14],
                        0.46,
                        [0.95, 0.95, 0.97],
                        0.8,
                    );
                    c.sfera(
                        [cx + 0.78, cy + 3.0, cz - 0.3],
                        0.60,
                        [0.96, 0.96, 0.98],
                        0.8,
                    );
                }
                c.alfa_corrente = 1.0;
            }
            if ctx.tipo == TipoEdificio::Tempio {
                // acroterio centrale emissivo sul colmo
                let c = b.piano();
                c.alfa_corrente = alfa;
                c.cilindro([0.0, colmo_y + 0.45, 0.0], 0.16, 0.22, 0.55, ctx.pal.pietra);
                c.emissivo_corrente = 1.4;
                c.sfera([0.0, colmo_y + 0.95, 0.0], 0.30, ctx.mat.finestra, 1.2);
                c.emissivo_corrente = 0.0;
                c.alfa_corrente = 1.0;
            }
        }
    }
}

/// Sagoma semitrasparente dei piani sopra quello attivo.
/// Vista interna pulita: i piani sopra l'attivo non vengono generati.
/// (Una sagoma dither creava un rettangolo di rumore, verificato visivamente
/// negli screenshot: meglio assenti che fantasma.)
fn sagoma_piani_sopra(_b: &mut ScenaBuilder, _ctx: &Ctx) {}

/// Colonna classica con base e capitello.
fn colonna(c: &mut Costruttore, ctx: &Ctx, x: f32, y0: f32, z: f32, altezza: f32) {
    let pietra = if ctx.tema == Tema::Cyberpunk {
        ctx.pal.metallo
    } else {
        scala(ctx.pal.pietra, 1.12)
    };
    c.scatola([x, y0 + 0.14, z], [0.72, 0.28, 0.72], pietra, 0.0);
    c.cilindro(
        [x, y0 + altezza / 2.0, z],
        0.27,
        0.23,
        altezza - 0.55,
        pietra,
    );
    c.cilindro([x, y0 + altezza - 0.32, z], 0.34, 0.26, 0.22, pietra);
    c.scatola([x, y0 + altezza - 0.11, z], [0.74, 0.22, 0.74], pietra, 0.0);
    if ctx.neon() {
        neon(
            c,
            [x, y0 + altezza * 0.55, z + 0.28],
            [0.05, altezza * 0.7, 0.03],
            ctx.mat.accento,
        );
    }
}

/// Insegna a bandiera perpendicolare al fronte (taverna / negozio neon).
fn insegna(b: &mut ScenaBuilder, ctx: &Ctx, x: f32, y: f32) {
    let z = ctx.d / 2.0;
    let c = b.piano();
    c.scatola(
        [x, y + 0.55, z + 0.55],
        [0.09, 0.09, 1.25],
        ctx.pal.legno_scuro,
        0.0,
    );
    scatola_ruotata_x(
        c,
        [x, y + 0.28, z + 0.55],
        [0.06, 0.06, 1.15],
        0.65,
        ctx.pal.legno_scuro,
        0.0,
    );
    for dz in [0.35, 0.95] {
        c.cilindro([x, y + 0.38, z + dz], 0.025, 0.025, 0.36, ctx.pal.metallo);
    }
    // tavola appesa (piano YZ, leggibile da +x)
    let tavola = if ctx.tema == Tema::Cyberpunk {
        ctx.pal.legno_scuro
    } else {
        ctx.pal.legno
    };
    c.scatola([x, y - 0.18, z + 0.68], [0.09, 1.05, 1.15], tavola, 0.0);
    if ctx.neon() {
        // bordo neon + boccale stilizzato emissivo su entrambe le facce
        for lato in [-1.0f32, 1.0] {
            let fx = x + lato * 0.06;
            neon(
                c,
                [fx, y + 0.32, z + 0.68],
                [0.03, 0.05, 1.08],
                ctx.mat.accento,
            );
            neon(
                c,
                [fx, y - 0.68, z + 0.68],
                [0.03, 0.05, 1.08],
                ctx.mat.accento,
            );
            neon(
                c,
                [fx, y - 0.18, z + 0.68],
                [0.03, 0.42, 0.34],
                ctx.pal.neon2,
            );
            neon(
                c,
                [fx, y + 0.06, z + 0.68],
                [0.03, 0.10, 0.44],
                [1.8, 1.7, 1.5],
            );
        }
    } else {
        for lato in [-1.0f32, 1.0] {
            let fx = x + lato * 0.065;
            // boccale dipinto: corpo accento + schiuma chiara + manico
            c.scatola(
                [fx, y - 0.28, z + 0.68],
                [0.03, 0.48, 0.38],
                scala(ctx.mat.accento, 1.1),
                0.0,
            );
            c.scatola(
                [fx, y + 0.02, z + 0.68],
                [0.03, 0.14, 0.48],
                [0.94, 0.90, 0.80],
                0.0,
            );
            c.scatola(
                [fx, y - 0.28, z + 0.96],
                [0.03, 0.34, 0.09],
                scala(ctx.mat.accento, 0.85),
                0.0,
            );
        }
    }
}

/// Terrazza/deck frontale con tavoli (casa piccola, taverna grande).
fn terrazza(b: &mut ScenaBuilder, ctx: &Ctx, profondita_deck: f32, tavoli: u32) {
    let z0 = ctx.d / 2.0;
    let c = b.piano();
    let largh = ctx.w * 0.86;
    // assi del deck
    let assi = (profondita_deck / 0.36) as i32;
    for i in 0..assi {
        let z = z0 + 0.20 + i as f32 * 0.36;
        let f = 0.9 + hash01(i, 71) * 0.2;
        c.scatola(
            [0.0, 0.02, z],
            [largh, 0.14, 0.33],
            scala(ctx.pal.legno, f),
            0.0,
        );
    }
    // pergolato: pali + travi (non per cyberpunk: lì pali con neon)
    for lato in [-1.0f32, 1.0] {
        let x = lato * (largh / 2.0 - 0.25);
        c.scatola(
            [x, 1.45, z0 + profondita_deck - 0.25],
            [0.16, 2.9, 0.16],
            ctx.pal.legno_scuro,
            0.0,
        );
        if ctx.neon() {
            neon(
                c,
                [x, 1.45, z0 + profondita_deck - 0.15],
                [0.045, 2.7, 0.03],
                ctx.mat.accento,
            );
        }
    }
    c.scatola(
        [0.0, 2.92, z0 + profondita_deck - 0.25],
        [largh, 0.14, 0.18],
        ctx.pal.legno_scuro,
        0.0,
    );
    if ctx.tema == Tema::Fantasy {
        let mut x = -largh / 2.0 + 0.4;
        while x < largh / 2.0 {
            c.scatola(
                [x, 3.02, z0 + profondita_deck / 2.0],
                [0.12, 0.09, profondita_deck],
                ctx.pal.legno,
                0.0,
            );
            x += 0.85;
        }
        // rampicanti sul pergolato
        for i in 0..6 {
            let x = -largh / 2.0 + hash01(i, 72) * largh;
            c.sfera(
                [x, 3.05, z0 + profondita_deck - 0.5 - hash01(i, 73) * 0.8],
                0.42,
                [0.20, 0.44, 0.20],
                0.7,
            );
        }
    }
    // tavoli con ombrellone (fantasy) / ombrello neon (cyber-misto)
    for i in 0..tavoli {
        let x = if tavoli == 1 {
            -ctx.w * 0.26
        } else {
            -ctx.w * 0.28 + i as f32 * ctx.w * 0.30
        };
        let z = z0 + profondita_deck * 0.55;
        tavolo(c, ctx, [x, 0.10, z], [1.35, 0.95], true);
        c.cilindro([x, 1.45, z], 0.04, 0.04, 1.9, ctx.pal.legno_scuro);
        let ombrello = if ctx.neon() {
            scala(ctx.mat.accento, 0.75)
        } else {
            scala(ctx.mat.accento, 0.9)
        };
        c.cilindro([x, 2.42, z], 1.25, 0.12, 0.42, ombrello);
        if ctx.neon() {
            c.emissivo_corrente = 1.2;
            c.cilindro([x, 2.22, z], 1.26, 1.26, 0.045, ctx.pal.neon2);
            c.emissivo_corrente = 0.0;
        }
    }
    // barili e casse ai lati del deck
    barile_cassa(c, ctx, [largh / 2.0 - 0.55, 0.10, z0 + 0.75], true);
    barile_cassa(c, ctx, [-largh / 2.0 + 0.55, 0.10, z0 + 0.75], false);
}

/// Dettagli esterni specifici di tipo e tema (oltre a muri/finestre/porta).
fn dettagli_esterni(b: &mut ScenaBuilder, ctx: &Ctx, porta_x: f32) {
    let (w, d) = (ctx.w, ctx.d);
    let y_top_vis = ctx.y_piano(ctx.visibili); // sommità dei piani interi
    match ctx.tipo {
        TipoEdificio::Tempio => {
            // portico colonnato + trabeazione + frontone triangolare
            let pz = d / 2.0 + 1.55;
            let altezza_col = (ctx.visibili as f32 * ALTEZZA_PIANO).max(ALTEZZA_PIANO);
            {
                let c = b.piano();
                // gradinata larga
                for i in 0..3 {
                    c.scatola(
                        [0.0, -0.02 - i as f32 * 0.02, pz + 0.55 + i as f32 * 0.42],
                        [w * 0.92 + i as f32 * 0.5, 0.16, 0.85],
                        scala(ctx.pal.pietra, 0.95 - i as f32 * 0.05),
                        0.0,
                    );
                }
                // podio del portico
                c.scatola(
                    [0.0, 0.02, pz - 0.55],
                    [w * 0.94, 0.30, 2.6],
                    ctx.pal.pietra_scura,
                    0.0,
                );
            }
            let n_col = 6;
            for i in 0..n_col {
                let x = -w * 0.40 + i as f32 * (w * 0.80 / (n_col - 1) as f32);
                colonna(b.piano(), ctx, x, BASE_Y, pz, altezza_col - 0.1);
            }
            {
                let c = b.piano();
                let y_trab = BASE_Y + altezza_col;
                c.scatola(
                    [0.0, y_trab + 0.16, pz],
                    [w * 0.98, 0.34, 0.85],
                    scala(ctx.pal.pietra, 1.08),
                    0.0,
                );
                if ctx.neon() {
                    neon(
                        c,
                        [0.0, y_trab + 0.02, pz + 0.44],
                        [w * 0.98, 0.05, 0.04],
                        ctx.mat.accento,
                    );
                }
                // frontone: prisma triangolare (faccia frontale + falde)
                let (fx, fy) = (w * 0.49, y_trab + 0.33);
                let apice = fy + (w * 0.13).clamp(1.0, 1.7);
                c.triangolo(
                    [-fx, fy, pz + 0.42],
                    [fx, fy, pz + 0.42],
                    [0.0, apice, pz + 0.42],
                    scala(ctx.pal.pietra, 1.1),
                    0.0,
                );
                let pendenza = ((apice - fy) / fx).atan();
                let lung = (fx * fx + (apice - fy) * (apice - fy)).sqrt();
                c.scatola_ruotata_z(
                    [fx / 2.0, (fy + apice) / 2.0 + 0.08, pz - 0.35],
                    [lung, 0.14, 1.9],
                    -pendenza,
                    ctx.pal.pietra_scura,
                    0.0,
                );
                c.scatola_ruotata_z(
                    [-fx / 2.0, (fy + apice) / 2.0 + 0.08, pz - 0.35],
                    [lung, 0.14, 1.9],
                    pendenza,
                    ctx.pal.pietra_scura,
                    0.0,
                );
                // disco sacro emissivo nel frontone
                c.emissivo_corrente = 1.3;
                c.sfera(
                    [0.0, fy + (apice - fy) * 0.38, pz + 0.48],
                    0.34,
                    ctx.mat.finestra,
                    1.0,
                );
                c.emissivo_corrente = 0.0;
                // statue guardiane ai lati della gradinata (pedine di pietra)
                for lato in [-1.0f32, 1.0] {
                    let sx = lato * (w * 0.44);
                    c.scatola(
                        [sx, 0.45, pz + 0.9],
                        [0.85, 0.9, 0.85],
                        ctx.pal.pietra_scura,
                        0.0,
                    );
                }
            }
            for lato in [-1.0f32, 1.0] {
                pedina(
                    b,
                    [lato * (w * 0.44), 0.90, d / 2.0 + 2.45],
                    scala(ctx.pal.pietra, 1.05),
                    ctx,
                    false,
                );
            }
        }
        TipoEdificio::Fortezza => {
            // torrette angolari cilindriche con merli e tetto conico basso
            let altezza_torretta = ctx.y_tetto() + 1.15;
            for (sx, sz) in [(-1.0f32, -1.0f32), (1.0, -1.0), (-1.0, 1.0), (1.0, 1.0)] {
                let (tx, tz) = (sx * (w / 2.0 - 0.15), sz * (d / 2.0 - 0.15));
                {
                    let c = b.m(Materiale::Muro);
                    c.cilindro(
                        [tx, altezza_torretta / 2.0, tz],
                        1.18,
                        1.05,
                        altezza_torretta,
                        ctx.pal.muro_tinta,
                    );
                }
                let c = b.piano();
                c.cilindro(
                    [tx, altezza_torretta + 0.10, tz],
                    1.32,
                    1.32,
                    0.20,
                    ctx.pal.pietra,
                );
                for i in 0..8 {
                    let a = i as f32 / 8.0 * std::f32::consts::TAU;
                    c.scatola(
                        [
                            tx + a.sin() * 1.18,
                            altezza_torretta + 0.45,
                            tz + a.cos() * 1.18,
                        ],
                        [0.42, 0.5, 0.42],
                        ctx.pal.pietra,
                        0.0,
                    );
                }
                // feritoia emissiva verso l'esterno frontale
                if sz > 0.0 {
                    c.emissivo_corrente = 1.1;
                    c.scatola(
                        [tx, altezza_torretta - 1.15, tz + 1.06],
                        [0.20, 0.85, 0.08],
                        ctx.mat.finestra,
                        0.0,
                    );
                    c.emissivo_corrente = 0.0;
                }
                if ctx.neon() {
                    c.emissivo_corrente = 1.4;
                    c.cilindro(
                        [tx, altezza_torretta - 0.25, tz],
                        1.14,
                        1.14,
                        0.07,
                        ctx.mat.accento,
                    );
                    c.emissivo_corrente = 0.0;
                }
            }
            // stendardi ai lati del portone
            let c = b.piano();
            for lato in [-1.0f32, 1.0] {
                let x = porta_x + lato * 2.35;
                c.cilindro(
                    [x, y_top_vis - 0.15, d / 2.0 + 0.30],
                    0.045,
                    0.045,
                    0.7,
                    ctx.pal.legno_scuro,
                );
                c.scatola(
                    [x, y_top_vis - 1.35, d / 2.0 + 0.16],
                    [0.95, 1.9, 0.05],
                    scala(ctx.mat.accento, 0.9),
                    0.0,
                );
                c.scatola(
                    [x, y_top_vis - 1.15, d / 2.0 + 0.20],
                    [0.42, 0.42, 0.03],
                    [0.92, 0.88, 0.78],
                    0.0,
                );
                c.triangolo(
                    [x - 0.475, y_top_vis - 2.30, d / 2.0 + 0.16],
                    [x + 0.475, y_top_vis - 2.30, d / 2.0 + 0.16],
                    [x, y_top_vis - 2.75, d / 2.0 + 0.16],
                    scala(ctx.mat.accento, 0.9),
                    0.0,
                );
            }
        }
        TipoEdificio::Torre => {
            // contrafforti angolari + balcone all'ultimo piano visibile
            let c = b.piano();
            for (sx, sz) in [(-1.0f32, -1.0f32), (1.0, -1.0), (-1.0, 1.0), (1.0, 1.0)] {
                c.scatola(
                    [sx * (w / 2.0 - 0.05), 1.15, sz * (d / 2.0 - 0.05)],
                    [0.85, 2.3, 0.85],
                    ctx.pal.pietra_scura,
                    0.0,
                );
                c.scatola(
                    [sx * (w / 2.0 - 0.02), 2.45, sz * (d / 2.0 - 0.02)],
                    [0.68, 0.35, 0.68],
                    ctx.pal.pietra,
                    0.0,
                );
            }
            if ctx.visibili >= 2 {
                let yb = ctx.y_piano(ctx.visibili - 1);
                let bz = d / 2.0 + 0.62;
                c.scatola([0.0, yb - 0.08, bz], [3.1, 0.16, 1.35], ctx.pal.pietra, 0.0);
                for lato in [-1.0f32, 1.0] {
                    scatola_ruotata_x(
                        c,
                        [lato * 1.25, yb - 0.55, bz - 0.25],
                        [0.14, 0.14, 1.15],
                        0.75,
                        ctx.pal.legno_scuro,
                        0.0,
                    );
                    c.scatola(
                        [lato * 1.50, yb + 0.45, bz],
                        [0.07, 0.9, 1.3],
                        ctx.pal.legno_scuro,
                        0.0,
                    );
                }
                c.scatola(
                    [0.0, yb + 0.88, bz + 0.62],
                    [3.1, 0.08, 0.08],
                    ctx.pal.legno,
                    0.0,
                );
                let mut x = -1.4;
                while x <= 1.41 {
                    c.scatola(
                        [x, yb + 0.44, bz + 0.62],
                        [0.055, 0.88, 0.055],
                        ctx.pal.legno_scuro,
                        0.0,
                    );
                    x += 0.35;
                }
                if ctx.neon() {
                    neon(
                        c,
                        [0.0, yb + 0.80, bz + 0.68],
                        [3.1, 0.04, 0.03],
                        ctx.mat.accento,
                    );
                }
                // vaso con pianta / sfera olografica sul balcone
                c.cilindro(
                    [1.05, yb + 0.22, bz + 0.3],
                    0.24,
                    0.18,
                    0.45,
                    scala(ctx.mat.accento, 0.7),
                );
                if ctx.neon() {
                    c.emissivo_corrente = 1.2;
                    c.sfera([1.05, yb + 0.72, bz + 0.3], 0.26, ctx.pal.neon2, 1.0);
                    c.emissivo_corrente = 0.0;
                } else {
                    c.sfera([1.05, yb + 0.72, bz + 0.3], 0.34, [0.22, 0.46, 0.22], 0.9);
                }
            }
            if ctx.tema == Tema::Fantasy {
                // edera sul lato +x
                for i in 0..9 {
                    let y = 0.7 + hash01(i, 81) * (y_top_vis - 1.2).max(1.0);
                    let z = (hash01(i, 82) - 0.5) * (d - 1.6);
                    c.sfera(
                        [w / 2.0 + 0.10, y, z],
                        0.34 + hash01(i, 83) * 0.25,
                        [0.18, 0.42, 0.20],
                        0.85,
                    );
                }
            }
        }
        TipoEdificio::Taverna => {
            terrazza(b, ctx, 2.5, 3);
            insegna(b, ctx, w / 2.0 - 0.85, BASE_Y + ALTEZZA_PIANO - 0.55);
            // balcone al primo piano sul fronte
            if ctx.visibili >= 2 {
                let yb = ctx.y_piano(1);
                let c = b.piano();
                c.scatola(
                    [-w * 0.18, yb - 0.07, d / 2.0 + 0.55],
                    [w * 0.52, 0.14, 1.15],
                    ctx.pal.legno,
                    0.0,
                );
                c.scatola(
                    [-w * 0.18, yb + 0.85, d / 2.0 + 1.08],
                    [w * 0.52, 0.08, 0.08],
                    ctx.pal.legno_scuro,
                    0.0,
                );
                let mut x = -w * 0.18 - w * 0.25;
                while x < -w * 0.18 + w * 0.26 {
                    c.scatola(
                        [x, yb + 0.42, d / 2.0 + 1.08],
                        [0.055, 0.85, 0.055],
                        ctx.pal.legno_scuro,
                        0.0,
                    );
                    x += 0.42;
                }
                if ctx.neon() {
                    neon(
                        c,
                        [-w * 0.18, yb + 0.76, d / 2.0 + 1.14],
                        [w * 0.52, 0.04, 0.03],
                        ctx.pal.neon2,
                    );
                }
            }
        }
        TipoEdificio::Casa => {
            terrazza(b, ctx, 1.9, 1);
            // cassetta delle lettere / terminale + recinzione bassa laterale
            let c = b.piano();
            let mx = porta_x + 1.55;
            c.cilindro(
                [mx, 0.55, d / 2.0 + 2.35],
                0.05,
                0.05,
                1.1,
                ctx.pal.legno_scuro,
            );
            c.scatola(
                [mx, 1.22, d / 2.0 + 2.35],
                [0.62, 0.34, 0.42],
                scala(ctx.mat.accento, 0.9),
                0.0,
            );
            if ctx.neon() {
                neon(
                    c,
                    [mx, 1.22, d / 2.0 + 2.58],
                    [0.45, 0.06, 0.03],
                    ctx.pal.neon2,
                );
            }
            if ctx.tema == Tema::Fantasy {
                for lato in [-1.0f32, 1.0] {
                    let mut z = d / 2.0 + 0.6;
                    while z < d / 2.0 + 4.4 {
                        c.scatola(
                            [lato * (w / 2.0 + 1.9), 0.28, z],
                            [0.09, 0.85, 0.16],
                            ctx.pal.legno,
                            0.0,
                        );
                        z += 0.55;
                    }
                    c.scatola(
                        [lato * (w / 2.0 + 1.9), 0.48, d / 2.0 + 2.5],
                        [0.06, 0.09, 4.0],
                        ctx.pal.legno_scuro,
                        0.0,
                    );
                }
            }
        }
    }
    // --- accenti di tema comuni
    if ctx.tema == Tema::Cyberpunk {
        let c = b.piano();
        // insegna neon verticale all'angolo frontale destro (+x/+z)
        let (sx, sz) = (w / 2.0 + 0.42, d / 2.0 - 0.85);
        let alt_insegna = (ctx.visibili as f32 * ALTEZZA_PIANO - 0.5).max(2.2);
        c.scatola(
            [sx, BASE_Y + alt_insegna / 2.0, sz],
            [0.16, alt_insegna, 0.78],
            ctx.pal.legno_scuro,
            0.0,
        );
        let barre = (alt_insegna / 0.62) as i32;
        for i in 0..barre {
            let y = BASE_Y + 0.45 + i as f32 * 0.62;
            let col = if i % 2 == 0 {
                ctx.mat.accento
            } else {
                ctx.pal.neon2
            };
            let lung = 0.34 + hash01(i, 91) * 0.30;
            neon(c, [sx + 0.10, y, sz], [0.04, 0.30, lung], col);
            neon(c, [sx, y, sz + 0.41], [0.10, 0.30, 0.04], col);
        }
        // tubi verticali + unità esterne sul lato +x
        for (tz, r) in [(-d * 0.30, 0.09), (-d * 0.30 + 0.28, 0.06)] {
            c.cilindro(
                [w / 2.0 + 0.22, y_top_vis / 2.0, tz],
                r,
                r,
                y_top_vis,
                ctx.pal.metallo,
            );
        }
        for piano in 0..ctx.visibili {
            let y = ctx.y_piano(piano) + 0.55;
            c.scatola(
                [w / 2.0 + 0.30, y, d * 0.28],
                [0.55, 0.75, 1.05],
                scala(ctx.pal.metallo, 0.8),
                0.0,
            );
            c.cilindro(
                [w / 2.0 + 0.60, y, d * 0.28],
                0.30,
                0.30,
                0.06,
                ctx.pal.legno_scuro,
            );
            neon(
                c,
                [w / 2.0 + 0.60, y + 0.30, d * 0.28],
                [0.03, 0.05, 0.8],
                ctx.pal.neon2,
            );
        }
        // ologramma: anello emissivo rotante (segmenti) sopra il tetto
        let oy = ctx.y_tetto() + 2.6;
        for i in 0..20 {
            let a = i as f32 / 20.0 * std::f32::consts::TAU;
            let r = 1.55;
            let col = if i % 4 == 0 {
                ctx.mat.accento
            } else {
                ctx.pal.neon2
            };
            c.emissivo_corrente = 1.5;
            scatola_ruotata_y(
                c,
                [a.sin() * r, oy + (a * 2.0).sin() * 0.10, a.cos() * r],
                [0.46, 0.07, 0.07],
                a,
                col,
                0.0,
            );
            c.emissivo_corrente = 0.0;
        }
        c.emissivo_corrente = 1.3;
        c.sfera([0.0, oy, 0.0], 0.30, ctx.mat.finestra, 1.0);
        c.emissivo_corrente = 0.0;
        // raggio proiettore dal tetto
        c.alfa_corrente = 0.35;
        c.cilindro(
            [0.0, (ctx.y_tetto() + oy) / 2.0, 0.0],
            0.85,
            0.18,
            oy - ctx.y_tetto(),
            ctx.pal.neon2,
        );
        c.alfa_corrente = 1.0;
    } else if ctx.tema == Tema::Misto {
        // strisce neon agli spigoli frontali + piccolo ologramma insegna
        let c = b.piano();
        for lato in [-1.0f32, 1.0] {
            neon(
                c,
                [lato * (w / 2.0 + 0.05), y_top_vis / 2.0, d / 2.0 + 0.05],
                [0.05, y_top_vis - 0.3, 0.05],
                if lato > 0.0 {
                    ctx.mat.accento
                } else {
                    ctx.pal.neon2
                },
            );
        }
        let oy = ctx.y_tetto() + 1.7;
        for i in 0..16 {
            let a = i as f32 / 16.0 * std::f32::consts::TAU;
            c.emissivo_corrente = 1.35;
            scatola_ruotata_y(
                c,
                [a.sin() * 1.05, oy, a.cos() * 1.05],
                [0.38, 0.06, 0.06],
                a,
                ctx.mat.accento,
                0.0,
            );
            c.emissivo_corrente = 0.0;
        }
    }
}

// ---------------------------------------------------------------------------
// Generazione completa
// ---------------------------------------------------------------------------

fn porta_geometria(ctx: &Ctx) -> (f32, f32, f32) {
    // (x centro, larghezza, altezza)
    match ctx.tipo {
        TipoEdificio::Casa => (0.0, 1.15, 2.15),
        TipoEdificio::Taverna => (-ctx.w * 0.27, 1.35, 2.20),
        TipoEdificio::Tempio => (0.0, 1.90, 2.35),
        TipoEdificio::Torre => (0.0, 1.10, 2.15),
        TipoEdificio::Fortezza => (0.0, 2.20, 2.35),
    }
}

fn finestra_geometria(ctx: &Ctx, piano: u32) -> (f32, f32) {
    let (mut largh, mut alt): (f32, f32) = match ctx.tipo {
        TipoEdificio::Casa => (1.15, 1.30),
        TipoEdificio::Taverna => {
            if piano == 0 {
                (1.55, 1.35)
            } else {
                (1.10, 1.30)
            }
        }
        TipoEdificio::Tempio => (1.00, 1.75),
        TipoEdificio::Torre => (0.85, 1.25),
        TipoEdificio::Fortezza => (0.50, 1.15),
    };
    if ctx.tema == Tema::Cyberpunk && ctx.tipo != TipoEdificio::Fortezza {
        largh += 0.12;
        alt = (alt + 0.38).min(1.95);
    }
    (largh, alt)
}

/// Centri equispaziati lungo una parete, con margine dagli angoli.
fn posizioni(estensione: f32, passo: f32, margine: f32) -> Vec<f32> {
    let utile = (estensione - 2.0 * margine).max(0.0);
    let n = ((utile / passo).floor() as i32 + 1).clamp(1, 6);
    if n == 1 {
        return vec![0.0];
    }
    (0..n)
        .map(|i| -utile / 2.0 + i as f32 * utile / (n - 1) as f32)
        .collect()
}

fn aperture_parete(ctx: &Ctx, parete: Parete, piano: u32) -> Vec<Apertura> {
    let y = ctx.y_piano(piano);
    let (fw, fh) = finestra_geometria(ctx, piano);
    let cy = y + if ctx.tipo == TipoEdificio::Tempio {
        1.42
    } else {
        1.55
    };
    let mk = |centro: f32| Apertura {
        centro,
        largh: fw,
        y0: cy - fh / 2.0,
        y1: cy + fh / 2.0,
        finestra: true,
    };
    let mut out: Vec<Apertura> = Vec::new();
    match parete {
        Parete::Fronte => {
            let (porta_x, porta_w, porta_h) = porta_geometria(ctx);
            if ctx.tipo == TipoEdificio::Torre && piano > 0 {
                // finestra a spirale: si sposta a ogni piano; all'ultimo
                // piano visibile diventa la porta-finestra del balcone
                if piano == ctx.visibili - 1 && ctx.visibili >= 2 {
                    out.push(Apertura {
                        centro: 0.0,
                        largh: 1.05,
                        y0: y + 0.04,
                        y1: y + 2.12,
                        finestra: true,
                    });
                } else {
                    out.push(mk(if piano % 2 == 0 { -0.85 } else { 0.85 }));
                }
            } else {
                for x in posizioni(ctx.w, 2.75, 1.55) {
                    if piano == 0 && (x - porta_x).abs() < (porta_w + fw) / 2.0 + 0.60 {
                        continue;
                    }
                    out.push(mk(x));
                }
            }
            if piano == 0 {
                out.push(Apertura {
                    centro: porta_x,
                    largh: porta_w,
                    y0: BASE_Y,
                    y1: BASE_Y + porta_h,
                    finestra: false,
                });
            }
        }
        Parete::Destra => {
            for z in posizioni(ctx.d, 2.65, 1.45) {
                out.push(mk(z));
            }
        }
        Parete::Sinistra => {
            for z in posizioni(ctx.d, 3.3, 1.6) {
                out.push(mk(z));
            }
        }
        Parete::Retro => {
            for x in posizioni(ctx.w, 3.1, 1.7) {
                out.push(mk(x));
            }
        }
    }
    out
}

/// Genera la scena completa dell'edificio: cielo, terreno/piazza, struttura
/// parametrica con interni, tetto con fade, arredo esterno e pedine.
pub fn genera(p: &ParametriEdificio) -> Vec<(Materiale, Vec<Vertice>, Vec<u32>)> {
    genera_interno(p, true)
}

/// Solo l'edificio parametrico, senza cielo/terreno/vegetazione/pedine
/// decorative: per l'editor mappa, che lo piazza/trasforma tra altri
/// elementi posizionabili.
pub fn genera_solo_edificio(p: &ParametriEdificio) -> Vec<(Materiale, Vec<Vertice>, Vec<u32>)> {
    genera_interno(p, false)
}

fn genera_interno(
    p: &ParametriEdificio,
    ambiente: bool,
) -> Vec<(Materiale, Vec<Vertice>, Vec<u32>)> {
    let piani = p.piani.clamp(1, 8);
    let w = p.larghezza.clamp(5.0, 18.0);
    let d = p.profondita.clamp(5.0, 16.0);
    let visibili = match p.piano_attivo {
        None => piani,
        Some(n) => (n.clamp(0, piani as i32 - 1) + 1) as u32,
    };
    let tetto_alfa = if visibili < piani {
        // interno aperto sotto piani nascosti: tetto quasi invisibile
        p.tetto_alfa.clamp(0.0, 1.0).min(0.15)
    } else {
        p.tetto_alfa.clamp(0.0, 1.0)
    };
    let ctx = Ctx {
        tipo: p.tipo,
        tema: p.tema,
        piani,
        visibili,
        w,
        d,
        spessore: match p.tipo {
            TipoEdificio::Fortezza => 0.55,
            TipoEdificio::Torre => 0.42,
            _ => 0.32,
        },
        mat: p.materiali,
        pal: Palette::per_tema(p.tema, &p.materiali),
        tetto_alfa,
    };

    let mut b = ScenaBuilder::default();
    if ambiente {
        cielo(&mut b, &ctx);
        terreno(&mut b, &ctx);
    }

    // fondazione / zoccolo
    {
        let c = b.piano();
        c.scatola(
            [0.0, 0.0, 0.0],
            [w + 0.75, 0.36, d + 0.75],
            ctx.pal.pietra_scura,
            0.0,
        );
        if ctx.neon() {
            neon(
                c,
                [0.0, 0.10, d / 2.0 + 0.39],
                [w + 0.75, 0.045, 0.03],
                ctx.mat.accento,
            );
            neon(
                c,
                [w / 2.0 + 0.39, 0.10, 0.0],
                [0.03, 0.045, d + 0.75],
                ctx.pal.neon2,
            );
        }
    }

    let (porta_x, porta_w, porta_h) = porta_geometria(&ctx);
    for piano in 0..visibili {
        let y = ctx.y_piano(piano);
        solaio(&mut b, &ctx, piano);
        for parete in [
            Parete::Fronte,
            Parete::Retro,
            Parete::Destra,
            Parete::Sinistra,
        ] {
            let aperture = aperture_parete(&ctx, parete, piano);
            muro_con_aperture(&mut b, &ctx, parete, y, &aperture);
            for ap in &aperture {
                if ap.finestra {
                    finestra(&mut b, &ctx, parete, ap);
                }
            }
        }
        if piano == 0 {
            porta(&mut b, &ctx, porta_x, porta_w, porta_h);
        }
        ringhiera_vano(&mut b, &ctx, piano);
        interni(&mut b, &ctx, piano);
        if piano + 1 < visibili {
            scala_interna(&mut b, &ctx, piano);
        }
        // cornice marcapiano + conci d'angolo
        let c = b.piano();
        let y_cornice = y + ALTEZZA_PIANO - 0.09;
        let cornice = if ctx.tema == Tema::Cyberpunk {
            ctx.pal.metallo
        } else {
            ctx.pal.legno_scuro
        };
        for lato in [-1.0f32, 1.0] {
            c.scatola(
                [0.0, y_cornice, lato * (d / 2.0 + 0.05)],
                [w + 0.22, 0.17, 0.16],
                cornice,
                0.0,
            );
            c.scatola(
                [lato * (w / 2.0 + 0.05), y_cornice, 0.0],
                [0.16, 0.17, d + 0.22],
                cornice,
                0.0,
            );
        }
        if ctx.neon() {
            let col = if piano % 2 == 0 {
                ctx.mat.accento
            } else {
                ctx.pal.neon2
            };
            neon(
                c,
                [0.0, y_cornice - 0.13, d / 2.0 + 0.10],
                [w + 0.22, 0.04, 0.03],
                col,
            );
            neon(
                c,
                [w / 2.0 + 0.10, y_cornice - 0.13, 0.0],
                [0.03, 0.04, d + 0.22],
                col,
            );
        }
        if ctx.tema != Tema::Cyberpunk
            && matches!(
                ctx.tipo,
                TipoEdificio::Casa | TipoEdificio::Fortezza | TipoEdificio::Tempio
            )
        {
            for (sx, sz) in [(-1.0f32, -1.0f32), (1.0, -1.0), (-1.0, 1.0), (1.0, 1.0)] {
                for i in 0..4 {
                    let lungo = if i % 2 == 0 { 0.62 } else { 0.44 };
                    c.scatola(
                        [
                            sx * (w / 2.0 - 0.10),
                            y + 0.33 + i as f32 * 0.65,
                            sz * (d / 2.0 - 0.10),
                        ],
                        [lungo, 0.52, lungo],
                        scala(ctx.pal.pietra, 1.04),
                        0.0,
                    );
                }
            }
        }
    }

    dettagli_esterni(&mut b, &ctx, porta_x);
    sagoma_piani_sopra(&mut b, &ctx);
    tetto(&mut b, &ctx);

    // --- esterno: vegetazione / lampioni / pedine (solo scena completa)
    if !ambiente {
        return b.finisci();
    }
    match ctx.tema {
        Tema::Fantasy | Tema::Misto => {
            albero(&mut b, [-w / 2.0 - 2.7, -0.28, d / 2.0 + 0.6], 1.2, 1, &ctx);
            albero(
                &mut b,
                [w / 2.0 + 3.1, -0.28, -d / 2.0 + 0.8],
                1.35,
                2,
                &ctx,
            );
            albero(
                &mut b,
                [-w / 2.0 - 3.2, -0.28, -d / 2.0 - 0.6],
                1.05,
                3,
                &ctx,
            );
            albero(
                &mut b,
                [-w / 2.0 - 1.6, -0.28, -d / 2.0 - 3.4],
                0.95,
                4,
                &ctx,
            );
            for (i, (x, z, s)) in [
                (-w / 2.0 + 0.7, d / 2.0 + 0.75, 0.85),
                (w / 2.0 - 0.7, d / 2.0 + 0.75, 1.0),
                (w / 2.0 + 0.8, d / 2.0 - 1.4, 0.9),
                (-w / 2.0 - 0.8, -0.5, 0.8),
            ]
            .into_iter()
            .enumerate()
            {
                use crate::vegetazione::{Opzioni, Specie};
                let mut op = Opzioni::nuova(200 + i as u32 * 17, s);
                op.neon = ctx.tema == Tema::Misto && i % 2 == 0;
                crate::vegetazione::albero(b.piano(), [x, -0.24, z], Specie::Cespuglio, &op);
            }
            {
                use crate::vegetazione::{aiuola, Opzioni};
                let mut op = Opzioni::nuova(231, 1.0);
                op.neon = ctx.tema == Tema::Misto;
                aiuola(b.piano(), [-w / 2.0 - 1.9, -0.26, d / 2.0 + 3.4], 0.95, &op);
                aiuola(b.piano(), [w / 2.0 + 1.9, -0.26, d / 2.0 + 3.4], 0.95, &op);
            }
            lampione(&mut b, [-w / 2.0 - 1.7, -0.05, d / 2.0 + 3.7], &ctx);
            lampione(&mut b, [w / 2.0 + 1.7, -0.05, d / 2.0 + 3.7], &ctx);
        }
        Tema::Cyberpunk => {
            // alberi neon in fioriera metallica ai lati della piazza
            for (i, lato) in [-1.0f32, 1.0].into_iter().enumerate() {
                let x = lato * (w / 2.0 + 2.9);
                let z = d / 2.0 + 1.6;
                let c = b.piano();
                c.cilindro([x, -0.02, z], 0.85, 0.72, 0.55, [0.16, 0.17, 0.22]);
                c.emissivo_corrente = 1.2;
                c.cilindro([x, 0.27, z], 0.74, 0.74, 0.05, ctx.mat.accento);
                c.emissivo_corrente = 0.0;
                albero(&mut b, [x, 0.28, z], 0.95, 10 + i as i32, &ctx);
            }
            lampione(&mut b, [-w / 2.0 - 1.8, -0.05, d / 2.0 + 3.8], &ctx);
            lampione(&mut b, [w / 2.0 + 1.8, -0.05, d / 2.0 + 3.8], &ctx);
            lampione(&mut b, [w / 2.0 + 2.6, -0.28, -d / 2.0 + 0.6], &ctx);
            let c = b.piano();
            // casse tecnologiche e barriere con striscia neon
            barile_cassa(c, &ctx, [-w / 2.0 - 1.1, -0.05, d / 2.0 + 1.3], false);
            barile_cassa(c, &ctx, [-w / 2.0 - 1.15, 0.68, d / 2.0 + 1.35], false);
            for lato in [-1.0f32, 1.0] {
                let x = lato * (w / 2.0 + 0.9);
                c.scatola(
                    [x, 0.42, d / 2.0 + 4.6],
                    [1.7, 0.85, 0.22],
                    ctx.pal.legno_scuro,
                    0.0,
                );
                neon(
                    c,
                    [x, 0.72, d / 2.0 + 4.72],
                    [1.6, 0.09, 0.03],
                    ctx.mat.accento,
                );
                neon(
                    c,
                    [x, 0.30, d / 2.0 + 4.72],
                    [1.6, 0.06, 0.03],
                    ctx.pal.neon2,
                );
            }
        }
    }
    // pedine: piano terra (dentro, vicino alla porta e al centro) e piano attivo
    pedina(
        &mut b,
        [porta_x + 1.45, BASE_Y, d / 2.0 - 1.75],
        scala(ctx.mat.accento, 0.85),
        &ctx,
        true,
    );
    pedina(
        &mut b,
        [-w * 0.22, BASE_Y, 0.9],
        [0.15, 0.32, 0.58],
        &ctx,
        false,
    );
    if visibili >= 2 {
        let y_attivo = ctx.y_piano(visibili - 1);
        pedina(
            &mut b,
            [-w * 0.18, y_attivo, -0.4],
            [0.16, 0.45, 0.28],
            &ctx,
            true,
        );
        pedina(
            &mut b,
            [w * 0.10, y_attivo, 1.15],
            [0.55, 0.36, 0.14],
            &ctx,
            false,
        );
    }
    // pedina sulla piazza, di spalle alla camera verso la porta
    pedina(
        &mut b,
        [porta_x + 2.3, 0.02, d / 2.0 + 3.1],
        [0.48, 0.18, 0.42],
        &ctx,
        true,
    );

    b.finisci()
}

// ---------------------------------------------------------------------------
// Test
// ---------------------------------------------------------------------------

#[cfg(test)]
mod test {
    use super::*;

    fn totale_vertici(scena: &[(Materiale, Vec<Vertice>, Vec<u32>)]) -> usize {
        scena.iter().map(|(_, v, _)| v.len()).sum()
    }

    #[test]
    fn preset_e_nomi() {
        for tema in [Tema::Fantasy, Tema::Cyberpunk, Tema::Misto] {
            assert_eq!(Tema::da_nome(tema.nome()), Some(tema));
            assert_eq!(Tema::da_nome(&tema.nome().to_ascii_lowercase()), Some(tema));
        }
        assert_eq!(Tema::da_nome("steampunk"), None);
        for tipo in [
            TipoEdificio::Casa,
            TipoEdificio::Taverna,
            TipoEdificio::Tempio,
            TipoEdificio::Torre,
            TipoEdificio::Fortezza,
        ] {
            assert_eq!(TipoEdificio::da_nome(tipo.nome()), Some(tipo));
            assert!(tipo.piani_default() >= 1);
            let (w, d) = tipo.dimensioni_default();
            assert!((5.0..=16.0).contains(&w) && (5.0..=16.0).contains(&d));
            let p = ParametriEdificio::nuovo(tipo, Tema::Fantasy);
            assert_eq!(p.piani, tipo.piani_default());
            assert_eq!((p.larghezza, p.profondita), (w, d));
        }
        let def = ParametriEdificio::default();
        assert_eq!(def.tipo, TipoEdificio::Casa);
        assert_eq!(def.tema, Tema::Fantasy);
        assert_eq!(def.piano_attivo, None);
        assert_eq!(def.tetto_alfa, 1.0);
        // materiali: cyberpunk diverso dal fantasy (neon emissivo)
        let cyber = MaterialiEdificio::per_tema(Tema::Cyberpunk);
        assert_ne!(cyber, MaterialiEdificio::default());
        assert!(cyber.finestra[1] > 1.0 && cyber.accento[0] > 1.0);
        assert_eq!(
            MaterialiEdificio::per_tema(Tema::Fantasy),
            MaterialiEdificio::default()
        );
    }

    #[test]
    fn chiave_cambia_con_i_parametri() {
        let base = ParametriEdificio::default();
        assert_eq!(base.chiave(), ParametriEdificio::default().chiave());
        let mut varianti = Vec::new();
        let mut p = base;
        p.piani += 1;
        varianti.push(p);
        let mut p = base;
        p.tema = Tema::Cyberpunk;
        varianti.push(p);
        let mut p = base;
        p.tipo = TipoEdificio::Torre;
        varianti.push(p);
        let mut p = base;
        p.larghezza += 0.5;
        varianti.push(p);
        let mut p = base;
        p.profondita -= 0.5;
        varianti.push(p);
        let mut p = base;
        p.piano_attivo = Some(0);
        varianti.push(p);
        let mut p = base;
        p.tetto_alfa = 0.25;
        varianti.push(p);
        let mut p = base;
        p.materiali.accento = [0.1, 0.9, 0.2];
        varianti.push(p);
        for v in varianti {
            assert_ne!(v.chiave(), base.chiave(), "chiave invariata per {v:?}");
        }
        // quantizzazione: variazioni microscopiche non cambiano la chiave
        let mut p = base;
        p.larghezza += 0.001;
        assert_eq!(p.chiave(), base.chiave());
    }

    #[test]
    fn genera_non_vuoto_per_ogni_tipo_e_tema() {
        for tipo in [
            TipoEdificio::Casa,
            TipoEdificio::Taverna,
            TipoEdificio::Tempio,
            TipoEdificio::Torre,
            TipoEdificio::Fortezza,
        ] {
            for tema in [Tema::Fantasy, Tema::Cyberpunk, Tema::Misto] {
                let scena = genera(&ParametriEdificio::nuovo(tipo, tema));
                assert!(
                    totale_vertici(&scena) > 3000,
                    "{} {}: troppo pochi vertici",
                    tipo.nome(),
                    tema.nome()
                );
                for (mat, vertici, indici) in &scena {
                    assert!(!vertici.is_empty(), "{mat:?} vuoto");
                    assert_eq!(indici.len() % 3, 0);
                    assert!(indici.iter().all(|&i| (i as usize) < vertici.len()));
                    assert!(vertici
                        .iter()
                        .all(|v| v.pos.iter().all(|x| x.is_finite()) && v.alfa.is_finite()));
                }
                // il tetto c'è sempre (falde o piano)
                assert!(scena
                    .iter()
                    .any(|(m, v, _)| *m == Materiale::Tetto && !v.is_empty()));
            }
        }
    }

    #[test]
    fn piano_attivo_riduce_i_vertici() {
        let mut tutti = ParametriEdificio::nuovo(TipoEdificio::Fortezza, Tema::Fantasy);
        tutti.piani = 3;
        let mut attivo = tutti;
        attivo.piano_attivo = Some(0);
        let n_tutti = totale_vertici(&genera(&tutti));
        let n_attivo = totale_vertici(&genera(&attivo));
        assert!(
            n_attivo < n_tutti,
            "piano attivo {n_attivo} !< tutti {n_tutti}"
        );
        // anche con tetto a falde e tema cyberpunk
        let mut tutti = ParametriEdificio::nuovo(TipoEdificio::Casa, Tema::Cyberpunk);
        tutti.piani = 3;
        let mut attivo = tutti;
        attivo.piano_attivo = Some(1);
        assert!(totale_vertici(&genera(&attivo)) < totale_vertici(&genera(&tutti)));
    }

    #[test]
    fn tetto_alfa_cambia_alfa_vertici_tetto() {
        for tipo in [TipoEdificio::Casa, TipoEdificio::Fortezza] {
            let mut opaco = ParametriEdificio::nuovo(tipo, Tema::Fantasy);
            opaco.tetto_alfa = 1.0;
            let mut invisibile = opaco;
            invisibile.tetto_alfa = 0.0;
            let alfa_di = |p: &ParametriEdificio| -> Vec<f32> {
                genera(p)
                    .iter()
                    .filter(|(m, _, _)| *m == Materiale::Tetto)
                    .flat_map(|(_, v, _)| v.iter().map(|v| v.alfa))
                    .collect()
            };
            let a1 = alfa_di(&opaco);
            let a0 = alfa_di(&invisibile);
            assert!(!a1.is_empty() && a1.len() == a0.len());
            assert!(a1.iter().all(|&a| (a - 1.0).abs() < 1e-6));
            assert!(a0.iter().all(|&a| a.abs() < 1e-6));
        }
    }
    #[test]
    fn cielo_cupola_colorata_e_opaca() {
        let scena = genera(&ParametriEdificio::default());
        let cielo: Vec<&Vertice> = scena
            .iter()
            .filter(|(m, _, _)| *m == Materiale::Cielo)
            .flat_map(|(_, v, _)| v.iter())
            .filter(|v| v.pos[0].hypot(v.pos[2]) > 50.0)
            .collect();
        assert!(cielo.len() > 500, "cupola: {} vertici", cielo.len());
        assert!(cielo.iter().all(|v| v.alfa > 0.99));
        let minimo = cielo
            .iter()
            .map(|v| v.colore.iter().sum::<f32>())
            .fold(f32::MAX, f32::min);
        assert!(cielo.iter().all(|v| v.colore.iter().all(|c| c.is_finite())));
        assert!(minimo > 0.5, "colore cupola minimo {minimo}");
    }
}
