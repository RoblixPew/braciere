//! Modelli 3D procedurali delle pedine (Braciere 5.0, blocco A).
//!
//! Ogni pedina del modello canonico (`modello.rs`) diventa geometria
//! nella scena edifici/mappa: tipo (eroe, NPC, mostro, animale,
//! non-morto, drago, costrutto, elementale) con varianti, colori per
//! parte, arma in mano, scudo, aura con particelle a tetto, barra PV e
//! condizioni visive. La geometria è derivata dalla posizione canonica
//! (+ rotazione/scala/elevazione): nessuna copia della posizione qui.
//!
//! Budget GPU modesta: primitive leggere (scatole/segmenti/sfere a bassa
//! risoluzione), una sola draw call per materiale come il resto della
//! scena, particelle aura ≤ 10 per pedina.

use crate::modello::{Arma, CondizioneVisiva, Pedina, TipoPedina};
use crate::scena::{cross, normalize, sub, Costruttore, Materiale, ScenaBuilder};

/// Altezza piano edifici (coerente con `edifici.rs`).
pub const ALTEZZA_PIANO: f32 = 2.6;

/// Trasformazione locale→mondo di una pedina: origine alla base,
/// rotazione Y (fronte = +z locale), scala uniforme, inclinazione X
/// per la condizione Prono.
#[derive(Clone, Copy)]
struct Trasforma {
    origine: [f32; 3],
    sin_y: f32,
    cos_y: f32,
    scala: f32,
    inclinazione: f32, // radianti attorno a X locale (prono)
}

impl Trasforma {
    fn punto(&self, p: [f32; 3]) -> [f32; 3] {
        // Inclinazione (prono): ruota y/z attorno alla base.
        let (s, c) = self.inclinazione.sin_cos();
        let y = p[1] * c - p[2] * s;
        let z = p[1] * s + p[2] * c;
        let x = p[0];
        // Scala + rotazione Y.
        let (x, y, z) = (x * self.scala, y * self.scala, z * self.scala);
        [
            self.origine[0] + x * self.cos_y + z * self.sin_y,
            self.origine[1] + y,
            self.origine[2] - x * self.sin_y + z * self.cos_y,
        ]
    }
    fn direzione(&self, d: [f32; 3]) -> [f32; 3] {
        let (s, c) = self.inclinazione.sin_cos();
        let y = d[1] * c - d[2] * s;
        let z = d[1] * s + d[2] * c;
        normalize([
            d[0] * self.cos_y + z * self.sin_y,
            y,
            -d[0] * self.sin_y + z * self.cos_y,
        ])
    }
}

/// Pennello: costruttore + trasformazione + alfa/emissivo correnti.
struct Pennello<'a> {
    c: &'a mut Costruttore,
    t: Trasforma,
}

impl Pennello<'_> {
    fn scatola(&mut self, centro: [f32; 3], dim: [f32; 3], colore: [f32; 3], emissivo: f32) {
        let (x0, x1) = (centro[0] - dim[0] / 2.0, centro[0] + dim[0] / 2.0);
        let (y0, y1) = (centro[1] - dim[1] / 2.0, centro[1] + dim[1] / 2.0);
        let (z0, z1) = (centro[2] - dim[2] / 2.0, centro[2] + dim[2] / 2.0);
        let facce: [([[f32; 3]; 4], [f32; 3]); 6] = [
            (
                [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]],
                [0.0, 0.0, 1.0],
            ),
            (
                [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]],
                [0.0, 0.0, -1.0],
            ),
            (
                [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]],
                [1.0, 0.0, 0.0],
            ),
            (
                [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]],
                [-1.0, 0.0, 0.0],
            ),
            (
                [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]],
                [0.0, 1.0, 0.0],
            ),
            (
                [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]],
                [0.0, -1.0, 0.0],
            ),
        ];
        self.c.emissivo_corrente = emissivo;
        for (punti, normale) in facce {
            let p: [[f32; 3]; 4] = [
                self.t.punto(punti[0]),
                self.t.punto(punti[1]),
                self.t.punto(punti[2]),
                self.t.punto(punti[3]),
            ];
            self.c.quad(
                p[0],
                p[1],
                p[2],
                p[3],
                Some(self.t.direzione(normale)),
                [1.0, 1.0],
                colore,
                0.0,
            );
        }
        self.c.emissivo_corrente = 0.0;
    }

    /// Trave orientata tra due punti locali (braccia, zampe, code, manici).
    fn segmento(
        &mut self,
        a: [f32; 3],
        b: [f32; 3],
        spessore: f32,
        colore: [f32; 3],
        emissivo: f32,
    ) {
        let d = normalize(sub(b, a));
        let riferimento = if d[1].abs() > 0.9 {
            [1.0, 0.0, 0.0]
        } else {
            [0.0, 1.0, 0.0]
        };
        let u = normalize(cross(d, riferimento));
        let v = cross(d, u);
        let s = spessore / 2.0;
        let angolo = |p: [f32; 3], su: f32, sv: f32| {
            [
                p[0] + (u[0] * su + v[0] * sv) * s,
                p[1] + (u[1] * su + v[1] * sv) * s,
                p[2] + (u[2] * su + v[2] * sv) * s,
            ]
        };
        let a1 = angolo(a, 1.0, 1.0);
        let a2 = angolo(a, -1.0, 1.0);
        let a3 = angolo(a, -1.0, -1.0);
        let a4 = angolo(a, 1.0, -1.0);
        let b1 = angolo(b, 1.0, 1.0);
        let b2 = angolo(b, -1.0, 1.0);
        let b3 = angolo(b, -1.0, -1.0);
        let b4 = angolo(b, 1.0, -1.0);
        self.c.emissivo_corrente = emissivo;
        for (punti, normale) in [
            ([a1, a2, b2, b1], v),
            ([a3, a4, b4, b3], [-v[0], -v[1], -v[2]]),
            ([a4, a1, b1, b4], u),
            ([a2, a3, b3, b2], [-u[0], -u[1], -u[2]]),
            ([b1, b2, b3, b4], d),
            ([a2, a1, a4, a3], [-d[0], -d[1], -d[2]]),
        ] {
            let p: [[f32; 3]; 4] = [
                self.t.punto(punti[0]),
                self.t.punto(punti[1]),
                self.t.punto(punti[2]),
                self.t.punto(punti[3]),
            ];
            self.c.quad(
                p[0],
                p[1],
                p[2],
                p[3],
                Some(self.t.direzione(normale)),
                [1.0, 1.0],
                colore,
                0.0,
            );
        }
        self.c.emissivo_corrente = 0.0;
    }

    fn cilindro(
        &mut self,
        centro: [f32; 3],
        r_basso: f32,
        r_alto: f32,
        altezza: f32,
        colore: [f32; 3],
        emissivo: f32,
    ) {
        let seg = 14u32;
        let y0 = centro[1] - altezza / 2.0;
        let y1 = centro[1] + altezza / 2.0;
        self.c.emissivo_corrente = emissivo;
        for i in 0..seg {
            let a0 = i as f32 / seg as f32 * std::f32::consts::TAU;
            let a1 = (i + 1) as f32 / seg as f32 * std::f32::consts::TAU;
            let (s0, c0) = a0.sin_cos();
            let (s1, c1) = a1.sin_cos();
            let normale = self.t.direzione(normalize([
                (s0 + s1) / 2.0,
                (r_basso - r_alto) / altezza.max(0.01),
                (c0 + c1) / 2.0,
            ]));
            let p = [
                self.t
                    .punto([centro[0] + r_basso * s0, y0, centro[2] + r_basso * c0]),
                self.t
                    .punto([centro[0] + r_basso * s1, y0, centro[2] + r_basso * c1]),
                self.t
                    .punto([centro[0] + r_alto * s1, y1, centro[2] + r_alto * c1]),
                self.t
                    .punto([centro[0] + r_alto * s0, y1, centro[2] + r_alto * c0]),
            ];
            self.c.quad(
                p[0],
                p[1],
                p[2],
                p[3],
                Some(normale),
                [1.0, 1.0],
                colore,
                0.0,
            );
        }
        // Tappo superiore (ventaglio).
        let centro_top = self.t.punto([centro[0], y1, centro[2]]);
        let normale_top = self.t.direzione([0.0, 1.0, 0.0]);
        for i in 0..seg {
            let a0 = i as f32 / seg as f32 * std::f32::consts::TAU;
            let a1 = (i + 1) as f32 / seg as f32 * std::f32::consts::TAU;
            let (s0, c0) = a0.sin_cos();
            let (s1, c1) = a1.sin_cos();
            let p1 = self
                .t
                .punto([centro[0] + r_alto * s0, y1, centro[2] + r_alto * c0]);
            let p2 = self
                .t
                .punto([centro[0] + r_alto * s1, y1, centro[2] + r_alto * c1]);
            self.c.emissivo_corrente = emissivo;
            // triangolo() calcola la normale da sola: usiamo quad degenere
            // con normale esplicita per coerenza con la trasformazione.
            self.c.quad(
                centro_top,
                p2,
                p1,
                p1,
                Some(normale_top),
                [1.0, 1.0],
                colore,
                0.0,
            );
        }
        self.c.emissivo_corrente = 0.0;
    }

    /// Ellissoide a bassa risoluzione (corpi, teste, pance).
    fn sfera(&mut self, centro: [f32; 3], raggi: [f32; 3], colore: [f32; 3], emissivo: f32) {
        let lat = 9u32;
        let lon = 13u32;
        self.c.emissivo_corrente = emissivo;
        let punto = |i: u32, j: u32| {
            let phi = i as f32 / lat as f32 * std::f32::consts::PI;
            let theta = j as f32 / lon as f32 * std::f32::consts::TAU;
            let n = [phi.sin() * theta.sin(), phi.cos(), phi.sin() * theta.cos()];
            (
                [
                    centro[0] + raggi[0] * n[0],
                    centro[1] + raggi[1] * n[1],
                    centro[2] + raggi[2] * n[2],
                ],
                normalize([
                    n[0] / raggi[0].max(0.01),
                    n[1] / raggi[1].max(0.01),
                    n[2] / raggi[2].max(0.01),
                ]),
            )
        };
        for i in 0..lat {
            for j in 0..lon {
                let (a, na) = punto(i, j);
                let (b, _) = punto(i + 1, j);
                let (cc, _) = punto(i + 1, j + 1);
                let (d, _) = punto(i, j + 1);
                self.c.quad(
                    self.t.punto(a),
                    self.t.punto(b),
                    self.t.punto(cc),
                    self.t.punto(d),
                    Some(self.t.direzione(na)),
                    [1.0, 1.0],
                    colore,
                    0.0,
                );
            }
        }
        self.c.emissivo_corrente = 0.0;
    }

    /// Triangolo doppio lato (ali, mantelli, membrane).
    fn triangolo(
        &mut self,
        a: [f32; 3],
        b: [f32; 3],
        cc: [f32; 3],
        colore: [f32; 3],
        emissivo: f32,
    ) {
        self.c.emissivo_corrente = emissivo;
        let (pa, pb, pc) = (self.t.punto(a), self.t.punto(b), self.t.punto(cc));
        self.c.triangolo(pa, pb, pc, colore, 0.0);
        self.c.triangolo(pa, pc, pb, colore, 0.0);
        self.c.emissivo_corrente = 0.0;
    }

    fn cono(
        &mut self,
        centro: [f32; 3],
        raggio: f32,
        altezza: f32,
        colore: [f32; 3],
        emissivo: f32,
    ) {
        self.cilindro(centro, raggio, 0.012, altezza, colore, emissivo);
    }
}

fn scurisci(c: [f32; 3], f: f32) -> [f32; 3] {
    [c[0] * f, c[1] * f, c[2] * f]
}

/// Altezza approssimativa del modello (per barra PV/icone), in unità
/// locali prima della scala.
pub fn altezza_modello(pedina: &Pedina) -> f32 {
    let base = match (pedina.tipo, pedina.variante) {
        (TipoPedina::Mostro, 0) => 1.35,
        (TipoPedina::Mostro, 1) => 2.05,
        (TipoPedina::Mostro, 2) => 2.6,
        (TipoPedina::Mostro, _) => 1.0,
        (TipoPedina::Animale, 1) => 2.1,
        (TipoPedina::Animale, 2) => 1.7,
        (TipoPedina::Animale, _) => 1.25,
        (TipoPedina::Drago, _) => 2.9,
        (TipoPedina::Costrutto, _) => 2.5,
        (TipoPedina::Elementale, _) => 2.2,
        _ => 1.95,
    };
    if pedina.ha_condizione(CondizioneVisiva::Prono) {
        base * 0.42
    } else {
        base
    }
}

/// Arma in mano destra (punto mano locale, fronte +z).
fn disegna_arma(p: &mut Pennello, arma: Arma, mano: [f32; 3], pedina: &Pedina) {
    let accento = pedina.colori.accento;
    let metallo = [0.72, 0.75, 0.82];
    let legno = [0.42, 0.28, 0.15];
    match arma {
        Arma::Nessuna => {}
        Arma::Spada => {
            p.segmento(mano, [mano[0], mano[1] + 0.16, mano[2]], 0.055, legno, 0.0);
            p.scatola(
                [mano[0], mano[1] + 0.20, mano[2]],
                [0.26, 0.045, 0.07],
                [0.75, 0.60, 0.25],
                0.0,
            );
            p.scatola(
                [mano[0], mano[1] + 0.62, mano[2]],
                [0.085, 0.82, 0.025],
                metallo,
                0.0,
            );
            p.cono(
                [mano[0], mano[1] + 1.08, mano[2]],
                0.045,
                0.12,
                metallo,
                0.0,
            );
        }
        Arma::Ascia => {
            p.segmento(
                [mano[0], mano[1] - 0.18, mano[2]],
                [mano[0], mano[1] + 0.55, mano[2]],
                0.06,
                legno,
                0.0,
            );
            p.scatola(
                [mano[0] + 0.14, mano[1] + 0.48, mano[2]],
                [0.30, 0.34, 0.045],
                metallo,
                0.0,
            );
        }
        Arma::Arco => {
            let alto = [mano[0], mano[1] + 0.62, mano[2] + 0.10];
            let basso = [mano[0], mano[1] - 0.62, mano[2] + 0.10];
            let centro = [mano[0], mano[1], mano[2] + 0.26];
            p.segmento(basso, centro, 0.045, legno, 0.0);
            p.segmento(centro, alto, 0.045, legno, 0.0);
            p.segmento(alto, basso, 0.014, [0.9, 0.9, 0.85], 0.0);
        }
        Arma::Bastone => {
            p.segmento(
                [mano[0], 0.05, mano[2]],
                [mano[0], mano[1] + 0.72, mano[2]],
                0.055,
                legno,
                0.0,
            );
            p.sfera(
                [mano[0], mano[1] + 0.82, mano[2]],
                [0.11, 0.11, 0.11],
                accento,
                1.6,
            );
        }
        Arma::Pugnale => {
            p.scatola(
                [mano[0], mano[1] + 0.20, mano[2]],
                [0.06, 0.34, 0.02],
                metallo,
                0.0,
            );
        }
        Arma::Martello => {
            p.segmento(
                [mano[0], mano[1] - 0.15, mano[2]],
                [mano[0], mano[1] + 0.50, mano[2]],
                0.065,
                legno,
                0.0,
            );
            p.scatola(
                [mano[0], mano[1] + 0.55, mano[2]],
                [0.34, 0.20, 0.20],
                metallo,
                0.0,
            );
        }
        Arma::Lancia => {
            p.segmento(
                [mano[0], 0.05, mano[2]],
                [mano[0], mano[1] + 0.95, mano[2]],
                0.05,
                legno,
                0.0,
            );
            p.cono([mano[0], mano[1] + 1.12, mano[2]], 0.07, 0.34, metallo, 0.0);
        }
        Arma::PistolaNeon => {
            p.scatola(
                [mano[0], mano[1] + 0.05, mano[2] + 0.16],
                [0.09, 0.14, 0.42],
                [0.16, 0.18, 0.24],
                0.0,
            );
            p.scatola(
                [mano[0], mano[1] + 0.10, mano[2] + 0.30],
                [0.05, 0.05, 0.30],
                accento,
                1.8,
            );
            p.scatola(
                [mano[0], mano[1] - 0.12, mano[2] + 0.02],
                [0.08, 0.22, 0.10],
                [0.16, 0.18, 0.24],
                0.0,
            );
        }
        Arma::LamaEnergetica => {
            p.segmento(
                mano,
                [mano[0], mano[1] + 0.18, mano[2]],
                0.06,
                [0.2, 0.2, 0.26],
                0.0,
            );
            p.scatola(
                [mano[0], mano[1] + 0.68, mano[2]],
                [0.055, 1.0, 0.055],
                accento,
                2.2,
            );
            p.cono([mano[0], mano[1] + 1.24, mano[2]], 0.04, 0.14, accento, 2.2);
        }
    }
}

fn disegna_scudo(p: &mut Pennello, mano: [f32; 3], pedina: &Pedina) {
    let primario = pedina.colori.primario;
    let secondario = pedina.colori.secondario;
    p.scatola(
        [mano[0] - 0.06, mano[1] + 0.08, mano[2] + 0.10],
        [0.07, 0.78, 0.56],
        primario,
        0.0,
    );
    p.scatola(
        [mano[0] - 0.11, mano[1] + 0.08, mano[2] + 0.10],
        [0.035, 0.62, 0.42],
        secondario,
        0.0,
    );
    p.sfera(
        [mano[0] - 0.14, mano[1] + 0.08, mano[2] + 0.10],
        [0.05, 0.09, 0.09],
        [0.75, 0.60, 0.25],
        0.0,
    );
}

/// Umanoide parametrico: eroi, NPC, mostri bipedi, non-morti bipedi.
#[allow(clippy::too_many_arguments)]
fn umanoide(
    p: &mut Pennello,
    pedina: &Pedina,
    altezza: f32,
    larghezza: f32,
    braccia_avanti: bool,
    tunica: bool,
) {
    let colori = pedina.colori;
    let gamba_y = altezza * 0.46;
    let torso_y = altezza * 0.68;
    let testa_y = altezza * 0.92;
    // Gambe e stivali (o tunica a cono per maghi/fantasmi).
    if tunica {
        p.cilindro(
            [0.0, altezza * 0.30, 0.0],
            0.34 * larghezza,
            0.20 * larghezza,
            altezza * 0.60,
            colori.primario,
            0.0,
        );
    } else {
        for lato in [-1.0f32, 1.0] {
            p.segmento(
                [lato * 0.14 * larghezza, gamba_y, 0.0],
                [lato * 0.17 * larghezza, 0.10, 0.02],
                0.17 * larghezza,
                colori.secondario,
                0.0,
            );
            p.scatola(
                [lato * 0.17 * larghezza, 0.06, 0.09],
                [0.17, 0.12, 0.34],
                scurisci(colori.secondario, 0.55),
                0.0,
            );
        }
    }
    // Torso, cintura, spalle.
    p.scatola(
        [0.0, torso_y, 0.0],
        [0.56 * larghezza, altezza * 0.42, 0.34 * larghezza],
        colori.primario,
        0.0,
    );
    p.scatola(
        [0.0, altezza * 0.50, 0.0],
        [0.58 * larghezza, 0.09, 0.36 * larghezza],
        scurisci(colori.secondario, 0.7),
        0.0,
    );
    p.scatola(
        [0.0, altezza * 0.85, 0.0],
        [0.72 * larghezza, 0.16, 0.38 * larghezza],
        scurisci(colori.primario, 0.85),
        0.0,
    );
    // Braccia: destra tiene l'arma, sinistra libera/scudo.
    let spalla_d = [0.38 * larghezza, altezza * 0.84, 0.0];
    let mano_d = [0.52 * larghezza, altezza * 0.56, 0.14];
    let spalla_s = [-0.38 * larghezza, altezza * 0.84, 0.0];
    let mano_s = if braccia_avanti {
        [-0.34 * larghezza, altezza * 0.72, 0.55]
    } else {
        [-0.52 * larghezza, altezza * 0.56, 0.10]
    };
    let mano_d_effettiva = if braccia_avanti {
        [0.34 * larghezza, altezza * 0.72, 0.55]
    } else {
        mano_d
    };
    p.segmento(
        spalla_d,
        mano_d_effettiva,
        0.15 * larghezza,
        colori.primario,
        0.0,
    );
    p.segmento(spalla_s, mano_s, 0.15 * larghezza, colori.primario, 0.0);
    p.sfera(mano_d_effettiva, [0.085, 0.085, 0.085], colori.pelle, 0.0);
    p.sfera(mano_s, [0.085, 0.085, 0.085], colori.pelle, 0.0);
    // Testa, occhi emissivi, capelli.
    p.sfera([0.0, testa_y, 0.0], [0.21, 0.24, 0.21], colori.pelle, 0.0);
    for lato in [-1.0f32, 1.0] {
        p.sfera(
            [lato * 0.075, testa_y + 0.03, 0.19],
            [0.028, 0.035, 0.02],
            colori.accento,
            1.4,
        );
    }
    if pedina.ha_condizione(CondizioneVisiva::Accecato) {
        p.scatola(
            [0.0, testa_y + 0.03, 0.10],
            [0.44, 0.13, 0.30],
            [0.12, 0.12, 0.15],
            0.0,
        );
    }
    disegna_arma(p, pedina.arma, mano_d_effettiva, pedina);
    if pedina.scudo {
        disegna_scudo(p, mano_s, pedina);
    }
}

fn cappello(p: &mut Pennello, y: f32, colore: [f32; 3]) {
    p.cilindro([0.0, y, 0.0], 0.34, 0.34, 0.045, colore, 0.0);
    p.cilindro([0.0, y + 0.11, 0.0], 0.20, 0.17, 0.20, colore, 0.0);
}

fn elmo(p: &mut Pennello, y: f32, pedina: &Pedina) {
    p.sfera(
        [0.0, y + 0.05, -0.02],
        [0.24, 0.22, 0.24],
        [0.62, 0.65, 0.72],
        0.0,
    );
    p.scatola(
        [0.0, y + 0.30, -0.02],
        [0.07, 0.16, 0.42],
        pedina.colori.secondario,
        0.0,
    );
}

fn cappuccio(p: &mut Pennello, y: f32, pedina: &Pedina) {
    p.cono(
        [0.0, y + 0.16, -0.05],
        0.27,
        0.52,
        pedina.colori.secondario,
        0.0,
    );
    p.triangolo(
        [-0.30, y + 0.05, -0.16],
        [0.30, y + 0.05, -0.16],
        [0.0, y - 0.85, -0.34],
        pedina.colori.secondario,
        0.0,
    );
}

fn mantello(p: &mut Pennello, altezza: f32, pedina: &Pedina) {
    p.triangolo(
        [-0.34, altezza * 0.88, -0.20],
        [0.34, altezza * 0.88, -0.20],
        [0.0, 0.10, -0.42],
        pedina.colori.secondario,
        0.0,
    );
}

fn quadrupede(p: &mut Pennello, pedina: &Pedina, corpo_y: f32, lunghezza: f32, raggio: f32) {
    let colori = pedina.colori;
    p.sfera(
        [0.0, corpo_y, 0.0],
        [raggio, raggio * 0.92, lunghezza],
        colori.primario,
        0.0,
    );
    p.sfera(
        [0.0, corpo_y - raggio * 0.45, 0.05],
        [raggio * 0.82, raggio * 0.6, lunghezza * 0.85],
        colori.secondario,
        0.0,
    );
    for (x, z) in [
        (-raggio * 0.62, lunghezza * 0.62),
        (raggio * 0.62, lunghezza * 0.62),
        (-raggio * 0.62, -lunghezza * 0.62),
        (raggio * 0.62, -lunghezza * 0.62),
    ] {
        p.segmento(
            [x, corpo_y - raggio * 0.5, z],
            [x, 0.08, z],
            raggio * 0.42,
            scurisci(colori.primario, 0.85),
            0.0,
        );
        p.scatola(
            [x, 0.05, z + 0.06],
            [raggio * 0.42, 0.10, raggio * 0.7],
            scurisci(colori.primario, 0.6),
            0.0,
        );
    }
}

fn testa_animale(p: &mut Pennello, centro: [f32; 3], raggio: f32, pedina: &Pedina, muso: f32) {
    let colori = pedina.colori;
    p.sfera(
        centro,
        [raggio, raggio * 0.92, raggio],
        colori.primario,
        0.0,
    );
    p.scatola(
        [
            centro[0],
            centro[1] - raggio * 0.25,
            centro[2] + raggio + muso / 2.0,
        ],
        [raggio * 0.95, raggio * 0.7, muso],
        scurisci(colori.primario, 0.8),
        0.0,
    );
    p.sfera(
        [
            centro[0],
            centro[1] - raggio * 0.15,
            centro[2] + raggio + muso,
        ],
        [0.05, 0.045, 0.05],
        [0.12, 0.10, 0.10],
        0.0,
    );
    for lato in [-1.0f32, 1.0] {
        p.sfera(
            [
                centro[0] + lato * raggio * 0.55,
                centro[1] + raggio * 0.25,
                centro[2] + raggio * 0.82,
            ],
            [0.035, 0.04, 0.03],
            colori.accento,
            1.3,
        );
        p.cono(
            [
                centro[0] + lato * raggio * 0.62,
                centro[1] + raggio * 1.05,
                centro[2] - raggio * 0.1,
            ],
            raggio * 0.34,
            raggio * 0.85,
            scurisci(colori.primario, 0.85),
            0.0,
        );
    }
}

fn genera_corpo(p: &mut Pennello, pedina: &Pedina) {
    let colori = pedina.colori;
    match (pedina.tipo, pedina.variante) {
        (TipoPedina::Eroe, v) => {
            umanoide(p, pedina, 1.85, 1.0, false, v == 1);
            match v {
                0 => elmo(p, 1.70, pedina),
                1 => cappuccio(p, 1.70, pedina),
                2 => {
                    cappuccio(p, 1.70, pedina);
                    mantello(p, 1.85, pedina);
                }
                _ => {
                    p.sfera([0.0, 1.28, 0.20], [0.09, 0.11, 0.04], colori.accento, 1.7);
                    mantello(p, 1.85, pedina);
                }
            }
        }
        (TipoPedina::Npc, v) => {
            umanoide(p, pedina, 1.80, 0.95, false, false);
            match v {
                0 => cappello(p, 1.82, colori.secondario),
                1 => {
                    cappello(p, 1.82, colori.secondario);
                    p.scatola(
                        [-0.55, 0.75, -0.15],
                        [0.34, 0.5, 0.3],
                        [0.55, 0.42, 0.25],
                        0.0,
                    );
                    p.sfera(
                        [-0.55, 1.08, -0.15],
                        [0.13, 0.13, 0.13],
                        colori.accento,
                        0.4,
                    );
                }
                2 => {
                    elmo(p, 1.66, pedina);
                    p.scatola(
                        [-0.55, 0.95, 0.25],
                        [0.16, 0.22, 0.16],
                        [0.25, 0.22, 0.18],
                        0.0,
                    );
                    p.sfera(
                        [-0.55, 0.95, 0.25],
                        [0.055, 0.07, 0.055],
                        [1.0, 0.75, 0.35],
                        1.9,
                    );
                }
                _ => {
                    cappuccio(p, 1.66, pedina);
                    mantello(p, 1.80, pedina);
                    p.scatola(
                        [0.0, 1.15, -0.30],
                        [0.44, 0.6, 0.24],
                        [0.45, 0.35, 0.22],
                        0.0,
                    );
                }
            }
        }
        (TipoPedina::Mostro, 0) => {
            // Goblin: piccolo, orecchie lunghe, naso a punta.
            umanoide(p, pedina, 1.28, 0.82, false, false);
            for lato in [-1.0f32, 1.0] {
                p.segmento(
                    [lato * 0.18, 1.22, 0.0],
                    [lato * 0.52, 1.38, -0.05],
                    0.09,
                    colori.pelle,
                    0.0,
                );
            }
            p.cono([0.0, 1.14, 0.30], 0.055, 0.22, colori.pelle, 0.0);
        }
        (TipoPedina::Mostro, 1) => {
            // Orco: spalle larghe, zanne.
            umanoide(p, pedina, 1.95, 1.28, false, false);
            for lato in [-1.0f32, 1.0] {
                p.cono(
                    [lato * 0.10, 1.66, 0.20],
                    0.045,
                    0.20,
                    [0.95, 0.92, 0.82],
                    0.0,
                );
                p.sfera(
                    [lato * 0.52, 1.72, 0.0],
                    [0.20, 0.18, 0.20],
                    scurisci(colori.primario, 0.8),
                    0.0,
                );
            }
        }
        (TipoPedina::Mostro, 2) => {
            // Ogre: enorme, pancia, testa piccola.
            umanoide(p, pedina, 2.45, 1.55, false, false);
            p.sfera([0.0, 1.45, 0.18], [0.62, 0.62, 0.48], colori.pelle, 0.0);
            p.scatola(
                [0.0, 1.05, 0.10],
                [1.05, 0.34, 0.62],
                colori.secondario,
                0.0,
            );
        }
        (TipoPedina::Mostro, _) => {
            // Ragno: corpo basso, 8 zampe, occhi rossi.
            p.sfera([0.0, 0.55, -0.25], [0.52, 0.42, 0.68], colori.primario, 0.0);
            p.sfera(
                [0.0, 0.50, 0.42],
                [0.34, 0.30, 0.34],
                scurisci(colori.primario, 0.8),
                0.0,
            );
            p.sfera(
                [0.0, 0.78, -0.45],
                [0.30, 0.16, 0.34],
                colori.secondario,
                0.35,
            );
            for lato in [-1.0f32, 1.0] {
                for i in 0..4 {
                    let z = 0.45 - i as f32 * 0.34;
                    let ginocchio = [lato * 0.95, 0.95, z + (i as f32 - 1.5) * 0.14];
                    p.segmento(
                        [lato * 0.30, 0.55, z],
                        ginocchio,
                        0.09,
                        scurisci(colori.primario, 0.75),
                        0.0,
                    );
                    p.segmento(
                        ginocchio,
                        [lato * 1.25, 0.05, z + (i as f32 - 1.5) * 0.30],
                        0.07,
                        scurisci(colori.primario, 0.65),
                        0.0,
                    );
                }
                for i in 0..3 {
                    p.sfera(
                        [lato * (0.08 + i as f32 * 0.11), 0.62, 0.72],
                        [0.04, 0.04, 0.03],
                        colori.accento,
                        1.8,
                    );
                }
                p.cono([lato * 0.14, 0.30, 0.72], 0.05, 0.26, [0.9, 0.88, 0.8], 0.0);
            }
        }
        (TipoPedina::Animale, 0) => {
            quadrupede(p, pedina, 0.72, 0.62, 0.34);
            testa_animale(p, [0.0, 0.95, 0.72], 0.26, pedina, 0.30);
            p.segmento(
                [0.0, 0.85, -0.62],
                [0.0, 1.15, -1.0],
                0.13,
                scurisci(colori.primario, 0.8),
                0.0,
            );
        }
        (TipoPedina::Animale, 1) => {
            quadrupede(p, pedina, 1.25, 0.78, 0.42);
            p.segmento(
                [0.0, 1.45, 0.62],
                [0.0, 1.95, 0.95],
                0.34,
                colori.primario,
                0.0,
            );
            testa_animale(p, [0.0, 2.02, 1.08], 0.27, pedina, 0.42);
            for i in 0..4 {
                p.scatola(
                    [0.0, 1.62 + i as f32 * 0.16, 0.55 + i as f32 * 0.11],
                    [0.10, 0.30, 0.22],
                    colori.secondario,
                    0.0,
                );
            }
            p.scatola(
                [0.0, 1.68, -0.05],
                [0.62, 0.14, 0.62],
                colori.secondario,
                0.0,
            );
            p.segmento(
                [0.0, 1.45, -0.80],
                [0.0, 0.75, -1.05],
                0.16,
                colori.secondario,
                0.0,
            );
        }
        (TipoPedina::Animale, 2) => {
            quadrupede(p, pedina, 0.95, 0.72, 0.52);
            p.sfera([0.0, 1.38, 0.35], [0.48, 0.34, 0.48], colori.primario, 0.0);
            testa_animale(p, [0.0, 1.18, 0.88], 0.36, pedina, 0.30);
        }
        (TipoPedina::Animale, _) => {
            // Gufo: corpo ovale, ali, occhi grandi (vola con elevazione).
            p.sfera([0.0, 0.72, 0.0], [0.36, 0.48, 0.34], colori.primario, 0.0);
            p.sfera(
                [0.0, 0.62, 0.16],
                [0.28, 0.36, 0.22],
                colori.secondario,
                0.0,
            );
            p.sfera([0.0, 1.22, 0.05], [0.30, 0.27, 0.27], colori.primario, 0.0);
            for lato in [-1.0f32, 1.0] {
                p.sfera(
                    [lato * 0.13, 1.28, 0.28],
                    [0.085, 0.095, 0.04],
                    colori.accento,
                    1.5,
                );
                p.triangolo(
                    [lato * 0.30, 0.95, 0.0],
                    [lato * 1.05, 0.72, -0.25],
                    [lato * 0.34, 0.42, -0.30],
                    scurisci(colori.primario, 0.85),
                    0.0,
                );
                p.cono([lato * 0.20, 1.52, 0.0], 0.07, 0.22, colori.secondario, 0.0);
            }
            p.cono([0.0, 1.14, 0.34], 0.06, 0.16, [0.95, 0.65, 0.2], 0.0);
        }
        (TipoPedina::NonMorto, 0) => {
            // Scheletro: ossa, costole, occhi vuoti emissivi.
            let osso = [0.88, 0.86, 0.78];
            let mut scheletro = pedina.clone();
            scheletro.colori.pelle = osso;
            scheletro.colori.primario = osso;
            scheletro.colori.secondario = scurisci(osso, 0.8);
            umanoide(p, &scheletro, 1.82, 0.78, false, false);
            for i in 0..3 {
                let y = 1.42 - i as f32 * 0.17;
                p.scatola([0.0, y, 0.16], [0.44, 0.055, 0.05], osso, 0.0);
                p.scatola([0.0, y, -0.16], [0.44, 0.055, 0.05], osso, 0.0);
            }
            p.scatola([0.0, 1.58, 0.14], [0.30, 0.10, 0.22], osso, 0.0);
        }
        (TipoPedina::NonMorto, 1) => {
            umanoide(p, pedina, 1.82, 1.0, true, false);
            p.scatola(
                [0.12, 1.30, 0.20],
                [0.30, 0.42, 0.06],
                scurisci(colori.secondario, 0.6),
                0.0,
            );
        }
        (TipoPedina::NonMorto, 2) => {
            // Fantasma: fluttua, coda a punta (alfa gestita dal chiamante).
            p.sfera([0.0, 1.45, 0.0], [0.30, 0.34, 0.30], colori.pelle, 0.55);
            p.cilindro([0.0, 0.95, 0.0], 0.16, 0.40, 0.95, colori.primario, 0.45);
            p.cono([0.0, 0.30, 0.0], 0.17, 0.55, colori.primario, 0.45);
            for lato in [-1.0f32, 1.0] {
                p.sfera(
                    [lato * 0.11, 1.50, 0.27],
                    [0.045, 0.07, 0.03],
                    [0.05, 0.05, 0.10],
                    0.0,
                );
                p.segmento(
                    [lato * 0.30, 1.25, 0.0],
                    [lato * 0.62, 0.95, 0.22],
                    0.16,
                    colori.primario,
                    0.4,
                );
            }
            p.sfera(
                [0.0, 1.32, 0.28],
                [0.06, 0.09, 0.03],
                [0.05, 0.05, 0.10],
                0.0,
            );
        }
        (TipoPedina::NonMorto, _) => {
            umanoide(p, pedina, 1.90, 0.95, false, false);
            // Colletto alto + mantello + zanne.
            for lato in [-1.0f32, 1.0] {
                p.triangolo(
                    [lato * 0.08, 1.62, -0.14],
                    [lato * 0.44, 2.08, -0.24],
                    [lato * 0.40, 1.55, -0.20],
                    colori.secondario,
                    0.0,
                );
                p.cono(
                    [lato * 0.07, 1.66, 0.20],
                    0.032,
                    0.16,
                    [0.97, 0.95, 0.90],
                    0.0,
                );
            }
            mantello(p, 1.90, pedina);
            p.sfera([0.0, 1.38, 0.20], [0.07, 0.09, 0.04], colori.accento, 1.6);
        }
        (TipoPedina::Drago, v) => {
            // Corpo, pancia, collo, testa con corna, ali, coda, spine.
            p.sfera([0.0, 1.05, -0.15], [0.62, 0.58, 1.05], colori.primario, 0.0);
            p.sfera(
                [0.0, 0.82, 0.05],
                [0.46, 0.44, 0.88],
                colori.secondario,
                0.0,
            );
            for (x, z) in [(-0.48, 0.55), (0.48, 0.55), (-0.50, -0.75), (0.50, -0.75)] {
                p.segmento(
                    [x, 0.85, z],
                    [x * 1.15, 0.10, z],
                    0.30,
                    scurisci(colori.primario, 0.85),
                    0.0,
                );
                for artiglio in -1..=1 {
                    p.cono(
                        [x * 1.15 + artiglio as f32 * 0.13, 0.07, z + 0.24],
                        0.045,
                        0.20,
                        [0.92, 0.90, 0.82],
                        0.0,
                    );
                }
            }
            p.segmento(
                [0.0, 1.35, 0.72],
                [0.0, 1.95, 1.12],
                0.44,
                colori.primario,
                0.0,
            );
            p.segmento(
                [0.0, 1.95, 1.12],
                [0.0, 2.28, 1.42],
                0.36,
                colori.primario,
                0.0,
            );
            // Testa: cranio, muso, corna, occhi, denti.
            p.scatola([0.0, 2.36, 1.52], [0.46, 0.40, 0.55], colori.primario, 0.0);
            p.scatola(
                [0.0, 2.26, 1.95],
                [0.34, 0.26, 0.45],
                scurisci(colori.primario, 0.88),
                0.0,
            );
            for lato in [-1.0f32, 1.0] {
                p.segmento(
                    [lato * 0.18, 2.52, 1.38],
                    [lato * 0.34, 2.86, 1.02],
                    0.09,
                    [0.90, 0.86, 0.74],
                    0.0,
                );
                p.sfera(
                    [lato * 0.20, 2.44, 1.78],
                    [0.05, 0.06, 0.04],
                    colori.accento,
                    2.0,
                );
                for i in 0..3 {
                    p.cono(
                        [lato * 0.13, 2.10, 1.82 + i as f32 * 0.14],
                        0.032,
                        0.14,
                        [0.96, 0.94, 0.88],
                        0.0,
                    );
                }
                // Ala: braccio + membrana a due triangoli.
                let spalla = [lato * 0.45, 1.55, 0.25];
                let gomito = [lato * 1.55, 2.35, -0.15];
                let punta = [lato * 2.35, 1.85, -1.05];
                let basso = [lato * 0.55, 0.95, -0.85];
                p.segmento(spalla, gomito, 0.16, scurisci(colori.primario, 0.8), 0.0);
                p.segmento(gomito, punta, 0.11, scurisci(colori.primario, 0.8), 0.0);
                p.triangolo(spalla, gomito, basso, colori.secondario, 0.15);
                p.triangolo(gomito, punta, basso, scurisci(colori.secondario, 0.9), 0.15);
            }
            // Coda segmentata con punta a freccia + spine dorsali.
            let mut precedente = [0.0, 1.0, -1.15];
            for i in 0..4 {
                let prossimo = [
                    (i as f32 - 1.5) * 0.10,
                    0.95 - i as f32 * 0.16,
                    -1.75 - i as f32 * 0.52,
                ];
                p.segmento(
                    precedente,
                    prossimo,
                    0.42 - i as f32 * 0.08,
                    colori.primario,
                    0.0,
                );
                precedente = prossimo;
            }
            p.triangolo(
                [precedente[0], precedente[1] + 0.28, precedente[2]],
                [
                    precedente[0] - 0.30,
                    precedente[1] - 0.05,
                    precedente[2] - 0.45,
                ],
                [
                    precedente[0] + 0.30,
                    precedente[1] - 0.05,
                    precedente[2] - 0.45,
                ],
                colori.secondario,
                0.2,
            );
            for i in 0..6 {
                let z = 0.95 - i as f32 * 0.42;
                let y = 1.95 - (i as f32 * 0.42).powf(1.25) * 0.28;
                p.cono(
                    [0.0, y, z],
                    0.09,
                    0.34,
                    colori.accento,
                    if v == 2 { 1.8 } else { 0.25 },
                );
            }
            if v == 2 {
                // Drago cyber: strisce neon sui fianchi.
                for lato in [-1.0f32, 1.0] {
                    p.scatola(
                        [lato * 0.63, 1.15, -0.15],
                        [0.04, 0.09, 1.55],
                        colori.accento,
                        2.0,
                    );
                }
            }
        }
        (TipoPedina::Costrutto, v) => {
            let pietra = colori.primario;
            // Gambe corte, torso massiccio, testa incassata, pugni.
            for lato in [-1.0f32, 1.0] {
                p.scatola(
                    [lato * 0.30, 0.42, 0.0],
                    [0.42, 0.84, 0.48],
                    scurisci(pietra, 0.85),
                    0.0,
                );
                p.segmento(
                    [lato * 0.72, 1.85, 0.0],
                    [lato * 0.95, 0.85, 0.10],
                    0.40,
                    pietra,
                    0.0,
                );
                p.scatola(
                    [lato * 0.98, 0.62, 0.14],
                    [0.46, 0.52, 0.50],
                    scurisci(pietra, 0.75),
                    0.0,
                );
                p.sfera(
                    [lato * 0.72, 1.88, 0.0],
                    [0.27, 0.27, 0.27],
                    scurisci(pietra, 0.9),
                    0.0,
                );
            }
            p.scatola([0.0, 1.55, 0.0], [1.15, 1.05, 0.72], pietra, 0.0);
            p.scatola(
                [0.0, 2.22, 0.0],
                [0.52, 0.42, 0.48],
                scurisci(pietra, 0.92),
                0.0,
            );
            // Nucleo emissivo + occhi.
            p.sfera([0.0, 1.62, 0.38], [0.17, 0.20, 0.08], colori.accento, 2.2);
            for lato in [-1.0f32, 1.0] {
                p.sfera(
                    [lato * 0.13, 2.28, 0.25],
                    [0.045, 0.045, 0.03],
                    colori.accento,
                    2.0,
                );
            }
            match v {
                0 => {
                    // Crepe luminose + massi sulle spalle.
                    p.scatola([0.30, 1.30, 0.37], [0.05, 0.55, 0.03], colori.accento, 1.5);
                    p.scatola([-0.38, 1.85, 0.37], [0.42, 0.05, 0.03], colori.accento, 1.5);
                    p.sfera(
                        [-0.72, 2.15, -0.1],
                        [0.30, 0.26, 0.30],
                        scurisci(pietra, 0.8),
                        0.0,
                    );
                    p.sfera(
                        [0.72, 2.12, 0.05],
                        [0.26, 0.24, 0.26],
                        scurisci(pietra, 0.85),
                        0.0,
                    );
                }
                1 => {
                    // Automa: antenna, ingranaggio petto, giunture a sfera.
                    p.segmento(
                        [0.0, 2.43, 0.0],
                        [0.0, 2.85, 0.0],
                        0.045,
                        [0.6, 0.62, 0.68],
                        0.0,
                    );
                    p.sfera([0.0, 2.90, 0.0], [0.07, 0.07, 0.07], colori.accento, 2.0);
                    p.cilindro([0.0, 1.62, 0.40], 0.26, 0.26, 0.08, colori.secondario, 0.3);
                }
                _ => {
                    // Mech: cabina vetro neon, cannoni braccia.
                    p.scatola([0.0, 2.22, 0.16], [0.46, 0.34, 0.30], colori.accento, 1.4);
                    for lato in [-1.0f32, 1.0] {
                        p.cilindro(
                            [lato * 0.98, 0.95, 0.55],
                            0.13,
                            0.15,
                            0.85,
                            [0.22, 0.24, 0.30],
                            0.0,
                        );
                        p.scatola(
                            [lato * 0.98, 1.42, 0.55],
                            [0.10, 0.08, 0.50],
                            colori.accento,
                            1.9,
                        );
                        p.scatola(
                            [lato * 0.30, 0.10, 0.10],
                            [0.55, 0.20, 0.85],
                            scurisci(pietra, 0.7),
                            0.0,
                        );
                    }
                }
            }
        }
        (TipoPedina::Elementale, v) => {
            match v {
                0 => {
                    // Fuoco: strati di fiamma emissivi.
                    p.cono([0.0, 0.85, 0.0], 0.52, 1.7, colori.primario, 1.5);
                    p.cono([0.12, 1.05, 0.08], 0.36, 1.5, colori.accento, 1.9);
                    p.cono([-0.14, 0.95, -0.05], 0.28, 1.25, [1.0, 0.80, 0.30], 2.1);
                }
                1 => {
                    // Acqua: goccia con bolle.
                    p.sfera([0.0, 0.95, 0.0], [0.50, 0.68, 0.50], colori.primario, 0.7);
                    p.cono([0.0, 1.85, 0.0], 0.30, 0.75, colori.accento, 0.9);
                    for (x, y, z) in [(0.3, 0.7, 0.3), (-0.35, 1.1, 0.2), (0.15, 1.35, 0.38)] {
                        p.sfera([x, y, z], [0.09, 0.09, 0.09], [0.85, 0.95, 1.0], 0.8);
                    }
                }
                2 => {
                    // Terra: rocce aggregate + cristalli.
                    p.sfera([0.0, 0.75, 0.0], [0.58, 0.62, 0.54], colori.primario, 0.0);
                    p.sfera(
                        [0.0, 1.55, 0.0],
                        [0.36, 0.34, 0.34],
                        scurisci(colori.primario, 0.9),
                        0.0,
                    );
                    for lato in [-1.0f32, 1.0] {
                        p.segmento(
                            [lato * 0.5, 1.1, 0.0],
                            [lato * 0.95, 0.45, 0.15],
                            0.34,
                            scurisci(colori.primario, 0.85),
                            0.0,
                        );
                        p.cono([lato * 0.38, 1.95, -0.1], 0.13, 0.55, colori.accento, 1.2);
                    }
                    p.cono([0.0, 2.05, 0.0], 0.16, 0.70, colori.accento, 1.4);
                }
                _ => {
                    // Aria: vortice di coni sovrapposti.
                    for i in 0..4 {
                        let y = 0.35 + i as f32 * 0.42;
                        let r = 0.55 - i as f32 * 0.09;
                        p.cono(
                            [(i as f32 - 1.5) * 0.07, y, 0.0],
                            r,
                            0.62,
                            colori.primario,
                            0.65,
                        );
                    }
                    p.sfera([0.0, 2.0, 0.0], [0.28, 0.30, 0.28], colori.accento, 0.8);
                }
            }
            // Occhi + braccia elementali (tranne terra, già rocciose).
            if v != 2 {
                for lato in [-1.0f32, 1.0] {
                    p.sfera(
                        [lato * 0.14, 1.72, 0.34],
                        [0.05, 0.07, 0.04],
                        [1.0, 1.0, 1.0],
                        2.0,
                    );
                    p.segmento(
                        [lato * 0.42, 1.25, 0.0],
                        [lato * 0.85, 0.85, 0.28],
                        0.20,
                        colori.primario,
                        1.1,
                    );
                }
            } else {
                for lato in [-1.0f32, 1.0] {
                    p.sfera(
                        [lato * 0.14, 1.62, 0.32],
                        [0.05, 0.06, 0.04],
                        colori.accento,
                        1.8,
                    );
                }
            }
        }
    }
}

/// Barra PV a croce (visibile da ogni lato) + icone condizioni.
fn barra_e_icone(p: &mut Pennello, pedina: &Pedina) {
    let altezza = altezza_modello(pedina);
    let y = altezza + 0.30;
    let larghezza = 0.82;
    let frazione = if pedina.pv_max > 0 {
        (pedina.pv as f32 / pedina.pv_max as f32).clamp(0.0, 1.0)
    } else {
        0.0
    };
    let colore = if frazione > 0.5 {
        [0.25, 0.85, 0.35]
    } else if frazione > 0.25 {
        [0.95, 0.75, 0.20]
    } else {
        [0.92, 0.25, 0.20]
    };
    // Sfondo + riempimento su due assi (croce).
    p.scatola(
        [0.0, y, 0.0],
        [larghezza + 0.06, 0.11, 0.04],
        [0.16, 0.16, 0.19],
        0.0,
    );
    p.scatola(
        [0.0, y, 0.0],
        [0.04, 0.11, larghezza + 0.06],
        [0.16, 0.16, 0.19],
        0.0,
    );
    if frazione > 0.0 {
        let riempita = larghezza * frazione;
        let offset = -larghezza / 2.0 + riempita / 2.0;
        // Riempimento più alto/spesso dello sfondo: visibile da sopra.
        p.scatola([offset, y, 0.0], [riempita, 0.14, 0.065], colore, 0.7);
        p.scatola([0.0, y, offset], [0.065, 0.14, riempita], colore, 0.7);
    }
    // Icone condizioni: sfere colorate in fila sopra la barra.
    let n = pedina.condizioni.len();
    for (i, condizione) in pedina.condizioni.iter().enumerate() {
        let x = (i as f32 - (n as f32 - 1.0) / 2.0) * 0.24;
        p.sfera(
            [x, y + 0.24, 0.0],
            [0.085, 0.085, 0.085],
            condizione.colore(),
            0.9,
        );
    }
    if pedina.ha_condizione(CondizioneVisiva::Concentrazione) {
        // Anello di concentrazione sopra la testa.
        let seg = 18;
        for i in 0..seg {
            let a = i as f32 / seg as f32 * std::f32::consts::TAU;
            let (s, c) = a.sin_cos();
            p.sfera(
                [0.34 * s, altezza + 0.16, 0.34 * c],
                [0.035, 0.035, 0.035],
                [0.35, 0.65, 1.0],
                1.6,
            );
        }
    }
}

/// Effetti visivi condizioni attorno alla base.
fn effetti_condizioni(p: &mut Pennello, pedina: &Pedina) {
    if pedina.ha_condizione(CondizioneVisiva::Avvelenato) {
        for i in 0..6 {
            let a = i as f32 / 6.0 * std::f32::consts::TAU + pedina.id as f32;
            let (s, c) = a.sin_cos();
            p.sfera(
                [0.48 * s, 0.25 + (i % 3) as f32 * 0.35, 0.48 * c],
                [0.07, 0.07, 0.07],
                [0.30, 0.90, 0.30],
                1.0,
            );
        }
    }
    if pedina.ha_condizione(CondizioneVisiva::Bruciato) {
        for i in 0..7 {
            let a = i as f32 / 7.0 * std::f32::consts::TAU;
            let (s, c) = a.sin_cos();
            p.cono(
                [0.46 * s, 0.22, 0.46 * c],
                0.10,
                0.45,
                [1.0, 0.45, 0.10],
                1.9,
            );
        }
    }
    if pedina.ha_condizione(CondizioneVisiva::Congelato) {
        for i in 0..6 {
            let a = i as f32 / 6.0 * std::f32::consts::TAU + 0.4;
            let (s, c) = a.sin_cos();
            p.cono(
                [0.48 * s, 0.30, 0.48 * c],
                0.11,
                0.62,
                [0.60, 0.90, 1.0],
                0.9,
            );
        }
    }
}

/// Genera la geometria di una pedina nella scena (materiale Piano:
/// colori per-vertice, emissivo per occhi/aure/neon).
pub fn genera_pedina(b: &mut ScenaBuilder, pedina: &Pedina, altezza_piano: f32, selezionata: bool) {
    let origine = pedina.coordinate_mondo(altezza_piano);
    let (sin_y, cos_y) = pedina.rotazione.sin_cos();
    let prono = pedina.ha_condizione(CondizioneVisiva::Prono);
    let t = Trasforma {
        origine,
        sin_y,
        cos_y,
        scala: pedina.scala.clamp(0.2, 4.0),
        inclinazione: if prono { -1.22 } else { 0.0 },
    };
    let c = b.m(Materiale::Piano);
    // Alfa: nascosta ai giocatori = fantasma per il DM; invisibile e
    // fantasma/aria traslucidi. Dither shader esistente.
    let alfa = if pedina.ha_condizione(CondizioneVisiva::Invisibile) {
        0.22
    } else if pedina.nascosta {
        0.38
    } else if pedina.tipo == TipoPedina::NonMorto && pedina.variante == 2 {
        0.55
    } else if pedina.tipo == TipoPedina::Elementale && pedina.variante == 3 {
        0.65
    } else {
        1.0
    };
    c.alfa_corrente = alfa;
    let mut p = Pennello { c, t };
    // Base: disco + anello colore pedina.
    p.cilindro([0.0, 0.035, 0.0], 0.46, 0.46, 0.07, [0.16, 0.14, 0.13], 0.0);
    p.cilindro([0.0, 0.085, 0.0], 0.40, 0.40, 0.035, pedina.colore, 0.35);
    genera_corpo(&mut p, pedina);
    effetti_condizioni(&mut p, pedina);
    // Aura: anello + particelle (tetto 10).
    if let Some(aura) = &pedina.aura {
        let raggio = aura.raggio.clamp(0.5, 3.0);
        p.cilindro(
            [0.0, 0.06, 0.0],
            raggio,
            raggio,
            0.05,
            aura.colore,
            aura.intensita,
        );
        for i in 0..10 {
            let a = i as f32 / 10.0 * std::f32::consts::TAU + (pedina.id % 7) as f32 * 0.4;
            let (s, co) = a.sin_cos();
            let y = 0.35 + ((i * 37 + pedina.id as usize * 11) % 10) as f32 * 0.16;
            p.sfera(
                [raggio * 0.82 * s, y, raggio * 0.82 * co],
                [0.05, 0.05, 0.05],
                aura.colore,
                aura.intensita * 1.4,
            );
        }
    }
    if selezionata {
        p.cilindro([0.0, 0.05, 0.0], 0.58, 0.58, 0.045, [1.0, 0.85, 0.30], 1.6);
        for i in 0..4 {
            let a = i as f32 / 4.0 * std::f32::consts::TAU + std::f32::consts::FRAC_PI_4;
            let (s, co) = a.sin_cos();
            p.cono(
                [0.62 * s, 0.16, 0.62 * co],
                0.07,
                0.30,
                [1.0, 0.85, 0.30],
                1.6,
            );
        }
    }
    barra_e_icone(&mut p, pedina);
    p.c.alfa_corrente = 1.0;
    p.c.emissivo_corrente = 0.0;
}

/// Genera tutte le pedine date (il chiamante filtra mappa/piano).
pub fn genera_pedine(
    b: &mut ScenaBuilder,
    pedine: &[Pedina],
    altezza_piano: f32,
    selezionata: Option<u64>,
) {
    for pedina in pedine {
        genera_pedina(b, pedina, altezza_piano, selezionata == Some(pedina.id));
    }
}

#[cfg(test)]
mod test {
    use super::*;
    use crate::modello::{Aura, Posizione};

    fn pedina(tipo: TipoPedina, variante: u32) -> Pedina {
        let mut p = Pedina::nuova(1, "Prova", Posizione::nuova(1, 0, 0.0, 0.0));
        p.tipo = tipo;
        p.variante = variante;
        p
    }

    fn vertici(p: &Pedina) -> Vec<crate::scena::Vertice> {
        let mut b = ScenaBuilder::default();
        genera_pedina(&mut b, p, ALTEZZA_PIANO, false);
        b.finisci().into_iter().flat_map(|(_, v, _)| v).collect()
    }

    #[test]
    fn ogni_tipo_e_variante_genera_geometria_valida() {
        for tipo in TipoPedina::TUTTI {
            for variante in 0..tipo.n_varianti() {
                let mut b = ScenaBuilder::default();
                genera_pedina(&mut b, &pedina(tipo, variante), ALTEZZA_PIANO, true);
                let gruppi = b.finisci();
                let totale: usize = gruppi.iter().map(|(_, v, _)| v.len()).sum();
                assert!(totale > 200, "{tipo:?} v{variante}: solo {totale} vertici");
                for (_, vertici, indici) in &gruppi {
                    assert!(indici.iter().all(|i| (*i as usize) < vertici.len()));
                    assert!(vertici.iter().all(|v| v.pos.iter().all(|x| x.is_finite())));
                }
            }
        }
    }

    #[test]
    fn posizione_canonica_guida_la_geometria() {
        // Spostare la posizione canonica sposta la geometria; piano ed
        // elevazione alzano la base. Nessuna copia specchio.
        let mut p = pedina(TipoPedina::Eroe, 0);
        let base = vertici(&p);
        let min_y = |vs: &[crate::scena::Vertice]| {
            vs.iter().map(|v| v.pos[1]).fold(f32::INFINITY, f32::min)
        };
        let centro_x = |vs: &[crate::scena::Vertice]| {
            vs.iter().map(|v| v.pos[0]).sum::<f32>() / vs.len() as f32
        };
        p.posizione = Posizione::nuova(1, 1, 5.0, -3.0);
        p.elevazione = 1.5;
        let spostata = vertici(&p);
        assert!((min_y(&spostata) - min_y(&base) - (ALTEZZA_PIANO + 1.5)).abs() < 0.01);
        assert!((centro_x(&spostata) - centro_x(&base) - 5.0).abs() < 0.6);
    }

    #[test]
    fn condizioni_e_aura_visive() {
        let mut p = pedina(TipoPedina::Eroe, 0);
        let normale = vertici(&p).len();
        p.condizioni = vec![CondizioneVisiva::Bruciato, CondizioneVisiva::Concentrazione];
        p.aura = Some(Aura {
            colore: [1.0, 0.4, 0.1],
            raggio: 1.2,
            intensita: 1.0,
        });
        assert!(
            vertici(&p).len() > normale + 200,
            "aura/condizioni aggiungono geometria"
        );

        // Invisibile/nascosta: alfa ridotta sui vertici.
        let mut invisibile = pedina(TipoPedina::Eroe, 0);
        invisibile.condizioni = vec![CondizioneVisiva::Invisibile];
        assert!(vertici(&invisibile).iter().all(|v| v.alfa < 0.3));

        // Prono: il modello si abbassa.
        let mut prono = pedina(TipoPedina::Eroe, 0);
        prono.condizioni = vec![CondizioneVisiva::Prono];
        let max_y = |vs: &[crate::scena::Vertice]| {
            vs.iter()
                .map(|v| v.pos[1])
                .fold(f32::NEG_INFINITY, f32::max)
        };
        assert!(max_y(&vertici(&prono)) < max_y(&vertici(&pedina(TipoPedina::Eroe, 0))) - 0.5);
    }

    #[test]
    fn drago_piu_grande_del_goblin_e_barra_pv() {
        let goblin = vertici(&pedina(TipoPedina::Mostro, 0));
        let drago = vertici(&pedina(TipoPedina::Drago, 0));
        let estensione = |vs: &[crate::scena::Vertice]| {
            let max = vs
                .iter()
                .map(|v| v.pos[0])
                .fold(f32::NEG_INFINITY, f32::max);
            let min = vs.iter().map(|v| v.pos[0]).fold(f32::INFINITY, f32::min);
            max - min
        };
        assert!(estensione(&drago) > estensione(&goblin) * 2.0);
        // PV a zero: barra senza riempimento verde (meno vertici emissivi verdi).
        let mut ferito = pedina(TipoPedina::Eroe, 0);
        ferito.pv = 0;
        let verdi = |vs: &[crate::scena::Vertice]| {
            vs.iter()
                .filter(|v| v.colore[1] > 0.8 && v.emissivo > 0.4)
                .count()
        };
        assert!(verdi(&vertici(&ferito)) < verdi(&vertici(&pedina(TipoPedina::Eroe, 0))));
    }
}
