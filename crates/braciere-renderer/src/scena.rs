//! Geometria dei preset 3D: Edificio (tetto a falde, finestre vere, cielo e
//! terreno), Isola (costa organica da heightmap radiale con rumore, spiaggia,
//! acqua) e Citta' (strade e edifici allineati a isolati).
//!
//! La geometria e' divisa per materiale: muri e tetto usano la texture
//! scelta dalla UI, la facciata quella dei palazzi, il resto colori piatti.

use crate::materiali::{hash2, value_noise};

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Preset {
    Edificio,
    Isola,
    Citta,
}

impl Preset {
    pub fn nome(self) -> &'static str {
        match self {
            Preset::Edificio => "Edificio",
            Preset::Isola => "Isola",
            Preset::Citta => "Città",
        }
    }
    pub fn indice(self) -> usize {
        match self {
            Preset::Edificio => 0,
            Preset::Isola => 1,
            Preset::Citta => 2,
        }
    }
    pub fn da_nome(s: &str) -> Option<Self> {
        match s.to_ascii_lowercase().as_str() {
            "edificio" | "casa" => Some(Preset::Edificio),
            "isola" => Some(Preset::Isola),
            "citta" | "città" => Some(Preset::Citta),
            _ => None,
        }
    }
    /// (yaw, pitch, distanza, target) consigliati per inquadrare il preset.
    pub fn camera(self) -> (f32, f32, f32, [f32; 3]) {
        match self {
            Preset::Edificio => (0.48, 0.40, 17.5, [0.0, 1.5, -1.2]),
            Preset::Isola => (0.55, 0.46, 24.5, [0.0, 0.6, 0.0]),
            Preset::Citta => (0.62, 0.60, 37.0, [0.0, 0.8, 0.0]),
        }
    }
}

/// Scena da renderizzare: preset storico, edificio parametrico 5.0,
/// scena editor (posizionabili + pedine) oppure scena composta
/// (base + pedine del modello canonico renderizzate sopra).
#[derive(Clone, PartialEq, Debug)]
pub enum Scena {
    Preset(Preset),
    Edificio(crate::edifici::ParametriEdificio),
    Editor {
        stato: Box<crate::editor::StatoEditor>,
        selezionato: Option<u64>,
        pedina_selezionata: Option<u64>,
    },
    Composta {
        base: Box<Scena>,
        pedine: Vec<crate::modello::Pedina>,
        pedina_selezionata: Option<u64>,
    },
}

impl Scena {
    pub fn chiave(&self) -> u64 {
        match self {
            Scena::Preset(p) => 0x1000 + p.indice() as u64,
            Scena::Edificio(p) => 0x2000_0000 ^ p.chiave(),
            Scena::Editor {
                stato,
                selezionato,
                pedina_selezionata,
            } => {
                0x3000_0000
                    ^ stato.chiave()
                    ^ selezionato.unwrap_or(0).wrapping_mul(0x9E37_79B9)
                    ^ pedina_selezionata.unwrap_or(0).wrapping_mul(0x85EB_CA6B)
            }
            Scena::Composta {
                base,
                pedine,
                pedina_selezionata,
            } => {
                let mut h = 0x4000_0000 ^ base.chiave();
                for pedina in pedine {
                    h ^= pedina.id.wrapping_mul(0x9E37_79B9_7F4A_7C15);
                    h = h.wrapping_mul(0x0000_0100_0000_01b3);
                    for v in [
                        pedina.posizione.x,
                        pedina.posizione.y,
                        pedina.rotazione,
                        pedina.scala,
                        pedina.elevazione,
                        pedina.pv as f32,
                        pedina.variante as f32,
                    ] {
                        h ^= (v * 1000.0).round() as i64 as u64;
                        h = h.wrapping_mul(0x0000_0100_0000_01b3);
                    }
                    h ^= (pedina.tipo as u64) << 8;
                    h ^= (pedina.condizioni.len() as u64) << 16;
                    if pedina.aura.is_some() {
                        h ^= 0xA0A0;
                    }
                    if pedina.nascosta {
                        h ^= 0x0B0B;
                    }
                }
                h ^ pedina_selezionata.unwrap_or(0).wrapping_mul(0x85EB_CA6B)
            }
        }
    }
    pub fn camera(&self) -> (f32, f32, f32, [f32; 3]) {
        match self {
            Scena::Preset(p) => p.camera(),
            Scena::Edificio(p) => {
                let d = (p.larghezza.max(p.profondita) * 1.55).clamp(13.0, 34.0);
                (0.55, 0.42, d, [0.0, 1.8, 0.0])
            }
            Scena::Editor { stato, .. } => {
                let i = stato.inquadratura;
                (i[0], i[1], i[2], [i[3], i[4], i[5]])
            }
            Scena::Composta { base, .. } => base.camera(),
        }
    }
    /// (piano riflesso y, centro ombra, raggio ombra)
    pub fn ambiente(&self) -> (f32, [f32; 3], f32) {
        match self {
            Scena::Preset(Preset::Edificio) => (0.01, [0.0, 0.0, -1.0], 16.0),
            Scena::Preset(Preset::Isola) => (0.0, [0.0, 0.0, 0.0], 18.0),
            Scena::Preset(Preset::Citta) => (0.03, [0.0, 0.0, 0.0], 36.0),
            Scena::Edificio(p) => (
                0.02,
                [0.0, 0.0, 0.0],
                (p.larghezza.max(p.profondita) * 1.3).clamp(14.0, 30.0),
            ),
            Scena::Editor { stato, .. } => {
                let raggio = (stato.inquadratura[2] * 0.9).clamp(18.0, 45.0);
                (0.02, [0.0, 0.0, 0.0], raggio)
            }
            Scena::Composta { base, .. } => base.ambiente(),
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Materiale {
    Muro,     // texture muro scelta dalla UI
    Tetto,    // texture tetto scelta dalla UI
    Facciata, // texture palazzi
    Piano,    // colori per-vertice (texture ignorata: peso 0)
    Terreno,  // suolo: colore vertice x dettaglio PBR (tipo shader 3)
    Acqua,    // riflesso planare + onde
    Cielo,    // non illuminato: cielo, nuvole, sole
}

#[repr(C)]
#[derive(Clone, Copy, bytemuck::Pod, bytemuck::Zeroable)]
pub struct Vertice {
    pub pos: [f32; 3],
    pub normale: [f32; 3],
    pub uv: [f32; 2],
    pub colore: [f32; 3],
    pub peso_texture: f32,
    /// 0..n: quanto il colore vertice emette luce (vetro, torcia, lampioni, aure).
    pub emissivo: f32,
    /// 0..1: forza del riflesso planare (acqua, pavimenti lucidi).
    pub riflesso: f32,
    /// 0..1: opacita' (fade tetto/piani via dither nel fragment shader).
    pub alfa: f32,
}

pub fn sub(a: [f32; 3], b: [f32; 3]) -> [f32; 3] {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
pub fn cross(a: [f32; 3], b: [f32; 3]) -> [f32; 3] {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}
pub fn normalize(v: [f32; 3]) -> [f32; 3] {
    let l = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt().max(1e-6);
    [v[0] / l, v[1] / l, v[2] / l]
}

pub struct Costruttore {
    pub vertici: Vec<Vertice>,
    pub indici: Vec<u32>,
    /// Valori applicati ai vertici creati da ora in poi.
    pub emissivo_corrente: f32,
    pub riflesso_corrente: f32,
    pub alfa_corrente: f32,
    /// Peso vento 0..1 per i vertici creati ora (vegetazione): codificato
    /// in `alfa` come 1+peso, letto dal vertex shader (alfa>=1 niente
    /// dither nel fragment). 0 = fermo (tutto il resto della scena).
    pub vento_corrente: f32,
}

impl Default for Costruttore {
    fn default() -> Self {
        Costruttore {
            vertici: Vec::new(),
            indici: Vec::new(),
            emissivo_corrente: 0.0,
            riflesso_corrente: 0.0,
            alfa_corrente: 1.0,
            vento_corrente: 0.0,
        }
    }
}

impl Costruttore {
    fn vertice(
        &mut self,
        pos: [f32; 3],
        normale: [f32; 3],
        uv: [f32; 2],
        colore: [f32; 3],
        peso: f32,
    ) {
        self.vertici.push(Vertice {
            pos,
            normale,
            uv,
            colore,
            peso_texture: peso,
            emissivo: self.emissivo_corrente,
            riflesso: self.riflesso_corrente,
            alfa: self.alfa_corrente + self.vento_corrente,
        });
    }

    /// Quad a,b,c,d in ordine (a-b-c-d attorno). Normale calcolata se `None`.
    #[allow(clippy::too_many_arguments)]
    pub fn quad(
        &mut self,
        a: [f32; 3],
        b: [f32; 3],
        c: [f32; 3],
        d: [f32; 3],
        normale: Option<[f32; 3]>,
        uv_max: [f32; 2],
        colore: [f32; 3],
        peso: f32,
    ) {
        let n = normale.unwrap_or_else(|| normalize(cross(sub(b, a), sub(d, a))));
        let base = self.vertici.len() as u32;
        let uvs = [
            [0.0, uv_max[1]],
            [uv_max[0], uv_max[1]],
            [uv_max[0], 0.0],
            [0.0, 0.0],
        ];
        for (p, uv) in [a, b, c, d].into_iter().zip(uvs) {
            self.vertice(p, n, uv, colore, peso);
        }
        self.indici
            .extend_from_slice(&[base, base + 1, base + 2, base, base + 2, base + 3]);
    }

    /// Quad con colori per-vertice (cielo, terreno, acqua).
    pub fn quad_colori(&mut self, punti: [[f32; 3]; 4], normale: [f32; 3], colori: [[f32; 3]; 4]) {
        let base = self.vertici.len() as u32;
        for (p, col) in punti.into_iter().zip(colori) {
            self.vertice(p, normale, [0.0, 0.0], col, 0.0);
        }
        self.indici
            .extend_from_slice(&[base, base + 1, base + 2, base, base + 2, base + 3]);
    }

    /// Quad terreno: normali/colori per-vertice, UV mondo (dettaglio
    /// PBR tileabile), peso texture pieno (shader tipo 3).
    pub fn quad_terreno(&mut self, punti: [([f32; 3], [f32; 3], [f32; 3]); 4]) {
        let base = self.vertici.len() as u32;
        for (p, n, col) in punti {
            self.vertice(p, n, [p[0] * 0.62, p[2] * 0.62], col, 1.0);
        }
        self.indici
            .extend_from_slice(&[base, base + 2, base + 1, base, base + 3, base + 2]);
    }

    pub fn triangolo(
        &mut self,
        a: [f32; 3],
        b: [f32; 3],
        c: [f32; 3],
        colore: [f32; 3],
        peso: f32,
    ) {
        let n = normalize(cross(sub(b, a), sub(c, a)));
        let base = self.vertici.len() as u32;
        self.vertice(a, n, [0.0, 1.0], colore, peso);
        self.vertice(b, n, [1.0, 1.0], colore, peso);
        self.vertice(c, n, [0.5, 0.0], colore, peso);
        self.indici.extend_from_slice(&[base, base + 1, base + 2]);
    }

    /// Scatola allineata agli assi; uv proporzionali (ripetizione ogni 2 unita').
    pub fn scatola(&mut self, centro: [f32; 3], dim: [f32; 3], colore: [f32; 3], peso: f32) {
        let (x0, x1) = (centro[0] - dim[0] / 2.0, centro[0] + dim[0] / 2.0);
        let (y0, y1) = (centro[1] - dim[1] / 2.0, centro[1] + dim[1] / 2.0);
        let (z0, z1) = (centro[2] - dim[2] / 2.0, centro[2] + dim[2] / 2.0);
        let s = 0.5;
        let q = |c: &mut Costruttore, a, b, cc, d, n, uv| {
            c.quad(a, b, cc, d, Some(n), uv, colore, peso)
        };
        q(
            self,
            [x0, y0, z1],
            [x1, y0, z1],
            [x1, y1, z1],
            [x0, y1, z1],
            [0.0, 0.0, 1.0],
            [dim[0] * s, dim[1] * s],
        );
        q(
            self,
            [x1, y0, z0],
            [x0, y0, z0],
            [x0, y1, z0],
            [x1, y1, z0],
            [0.0, 0.0, -1.0],
            [dim[0] * s, dim[1] * s],
        );
        q(
            self,
            [x1, y0, z1],
            [x1, y0, z0],
            [x1, y1, z0],
            [x1, y1, z1],
            [1.0, 0.0, 0.0],
            [dim[2] * s, dim[1] * s],
        );
        q(
            self,
            [x0, y0, z0],
            [x0, y0, z1],
            [x0, y1, z1],
            [x0, y1, z0],
            [-1.0, 0.0, 0.0],
            [dim[2] * s, dim[1] * s],
        );
        q(
            self,
            [x0, y1, z1],
            [x1, y1, z1],
            [x1, y1, z0],
            [x0, y1, z0],
            [0.0, 1.0, 0.0],
            [dim[0] * s, dim[2] * s],
        );
        q(
            self,
            [x0, y0, z0],
            [x1, y0, z0],
            [x1, y0, z1],
            [x0, y0, z1],
            [0.0, -1.0, 0.0],
            [dim[0] * s, dim[2] * s],
        );
    }

    /// Scatola ruotata attorno all'asse Z (falde del tetto con colmo lungo Z).
    pub fn scatola_ruotata_z(
        &mut self,
        centro: [f32; 3],
        dim: [f32; 3],
        angolo: f32,
        colore: [f32; 3],
        peso: f32,
    ) {
        let (s, c) = angolo.sin_cos();
        let rot = |p: [f32; 3]| {
            [
                centro[0] + p[0] * c - p[1] * s,
                centro[1] + p[0] * s + p[1] * c,
                centro[2] + p[2],
            ]
        };
        let rot_n = |n: [f32; 3]| [n[0] * c - n[1] * s, n[0] * s + n[1] * c, n[2]];
        let (x0, x1) = (-dim[0] / 2.0, dim[0] / 2.0);
        let (y0, y1) = (-dim[1] / 2.0, dim[1] / 2.0);
        let (z0, z1) = (-dim[2] / 2.0, dim[2] / 2.0);
        let sc = 0.5;
        let facce: [([[f32; 3]; 4], [f32; 3], [f32; 2]); 6] = [
            (
                [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]],
                [0.0, 0.0, 1.0],
                [dim[0] * sc, dim[1] * sc],
            ),
            (
                [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]],
                [0.0, 0.0, -1.0],
                [dim[0] * sc, dim[1] * sc],
            ),
            (
                [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]],
                [1.0, 0.0, 0.0],
                [dim[2] * sc, dim[1] * sc],
            ),
            (
                [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]],
                [-1.0, 0.0, 0.0],
                [dim[2] * sc, dim[1] * sc],
            ),
            (
                [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]],
                [0.0, 1.0, 0.0],
                [dim[0] * sc, dim[2] * sc],
            ),
            (
                [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]],
                [0.0, -1.0, 0.0],
                [dim[0] * sc, dim[2] * sc],
            ),
        ];
        for (punti, n, uv) in facce {
            self.quad(
                rot(punti[0]),
                rot(punti[1]),
                rot(punti[2]),
                rot(punti[3]),
                Some(rot_n(n)),
                uv,
                colore,
                peso,
            );
        }
    }

    pub fn cilindro(
        &mut self,
        centro: [f32; 3],
        r_basso: f32,
        r_alto: f32,
        altezza: f32,
        colore: [f32; 3],
    ) {
        let seg = 24u32;
        let y0 = centro[1] - altezza / 2.0;
        let y1 = centro[1] + altezza / 2.0;
        for i in 0..seg {
            let a0 = i as f32 / seg as f32 * std::f32::consts::TAU;
            let a1 = (i + 1) as f32 / seg as f32 * std::f32::consts::TAU;
            let (s0, c0) = a0.sin_cos();
            let (s1, c1) = a1.sin_cos();
            let n = normalize([
                (s0 + s1) / 2.0,
                (r_basso - r_alto) / altezza,
                (c0 + c1) / 2.0,
            ]);
            self.quad(
                [centro[0] + r_basso * s0, y0, centro[2] + r_basso * c0],
                [centro[0] + r_basso * s1, y0, centro[2] + r_basso * c1],
                [centro[0] + r_alto * s1, y1, centro[2] + r_alto * c1],
                [centro[0] + r_alto * s0, y1, centro[2] + r_alto * c0],
                Some(n),
                [1.0, 1.0],
                colore,
                0.0,
            );
        }
        // tappo superiore
        let base = self.vertici.len() as u32;
        self.vertice(
            [centro[0], y1, centro[2]],
            [0.0, 1.0, 0.0],
            [0.5, 0.5],
            colore,
            0.0,
        );
        for i in 0..=seg {
            let a = i as f32 / seg as f32 * std::f32::consts::TAU;
            let (s, c) = a.sin_cos();
            self.vertice(
                [centro[0] + r_alto * s, y1, centro[2] + r_alto * c],
                [0.0, 1.0, 0.0],
                [0.5 + 0.5 * s, 0.5 + 0.5 * c],
                colore,
                0.0,
            );
        }
        for i in 0..seg {
            self.indici
                .extend_from_slice(&[base, base + 2 + i, base + 1 + i]);
        }
    }

    /// Quad libero con colori per-vertice (foglie, strisce salice, fronde).
    pub fn quad_libero(&mut self, punti: [[f32; 3]; 4], colori: [[f32; 3]; 4]) {
        let n = normalize(cross(sub(punti[1], punti[0]), sub(punti[3], punti[0])));
        let base = self.vertici.len() as u32;
        for (p, col) in punti.into_iter().zip(colori) {
            self.vertice(p, n, [0.0, 0.0], col, 0.0);
        }
        self.indici
            .extend_from_slice(&[base, base + 1, base + 2, base, base + 2, base + 3]);
    }

    /// Triangolo con colori per-vertice.
    pub fn triangolo_colori(&mut self, punti: [[f32; 3]; 3], colori: [[f32; 3]; 3]) {
        let n = normalize(cross(sub(punti[1], punti[0]), sub(punti[2], punti[0])));
        let base = self.vertici.len() as u32;
        for (p, col) in punti.into_iter().zip(colori) {
            self.vertice(p, n, [0.0, 0.0], col, 0.0);
        }
        self.indici.extend_from_slice(&[base, base + 1, base + 2]);
    }

    /// Tubo rastremato tra due punti arbitrari (tronchi/rami): sezioni
    /// poligonali con solchi di corteccia (shading per angolo) e colore
    /// che scurisce verso la base. Niente tappi: le estremita' stanno
    /// dentro tronco/chioma.
    #[allow(clippy::too_many_arguments)]
    pub fn segmento(
        &mut self,
        a: [f32; 3],
        b: [f32; 3],
        r_a: f32,
        r_b: f32,
        colore: [f32; 3],
        seg: u32,
        seed: u32,
    ) {
        let asse = normalize(sub(b, a));
        let helper = if asse[1].abs() > 0.9 {
            [1.0, 0.0, 0.0]
        } else {
            [0.0, 1.0, 0.0]
        };
        let u = normalize(cross(helper, asse));
        let v = cross(asse, u);
        let anello = |centro: [f32; 3], r: f32, i: u32| -> ([f32; 3], [f32; 3], f32) {
            let ang = i as f32 / seg as f32 * std::f32::consts::TAU;
            let (s, c) = ang.sin_cos();
            // solchi: raggio modulato deterministicamente attorno
            let solco = 1.0
                + (hash2(i as i32, seed as i32, 401) - 0.5) * 0.22
                + (ang * 3.0 + seed as f32).sin() * 0.05;
            let dir = [
                u[0] * c + v[0] * s,
                u[1] * c + v[1] * s,
                u[2] * c + v[2] * s,
            ];
            (
                [
                    centro[0] + dir[0] * r * solco,
                    centro[1] + dir[1] * r * solco,
                    centro[2] + dir[2] * r * solco,
                ],
                dir,
                solco,
            )
        };
        for i in 0..seg {
            let (pa0, na0, sa0) = anello(a, r_a, i);
            let (pa1, na1, sa1) = anello(a, r_a, i + 1);
            let (pb1, nb1, sb1) = anello(b, r_b, i + 1);
            let (pb0, nb0, sb0) = anello(b, r_b, i);
            let base = self.vertici.len() as u32;
            for (p, n, f, t) in [
                (pa0, na0, sa0, 0.82f32),
                (pa1, na1, sa1, 0.82),
                (pb1, nb1, sb1, 1.0),
                (pb0, nb0, sb0, 1.0),
            ] {
                let shade = t * (0.78 + (f - 0.89) * 1.4).clamp(0.65, 1.12);
                self.vertice(
                    p,
                    n,
                    [0.0, 0.0],
                    [colore[0] * shade, colore[1] * shade, colore[2] * shade],
                    0.0,
                );
            }
            self.indici
                .extend_from_slice(&[base, base + 1, base + 2, base, base + 2, base + 3]);
        }
    }

    /// Ciuffo di fogliame: ellissoide low-poly con raggio rumoroso e
    /// flat shading, colore gradiente buio-interno -> luce-esterno/alto.
    /// Sostituisce la sfera liscia ("palla verde") delle chiome.
    #[allow(clippy::too_many_arguments)]
    pub fn ciuffo(
        &mut self,
        centro: [f32; 3],
        raggi: [f32; 3],
        colore_buio: [f32; 3],
        colore_luce: [f32; 3],
        seed: u32,
        dettaglio: u8,
    ) {
        let (lat, lon) = match dettaglio {
            0 => (4u32, 6u32),
            1 => (6, 9),
            _ => (8, 11),
        };
        let punto = |i: u32, j: u32| -> ([f32; 3], [f32; 3], f32) {
            let phi = i as f32 / lat as f32 * std::f32::consts::PI;
            let theta = j as f32 / lon as f32 * std::f32::consts::TAU;
            let dir = [phi.sin() * theta.sin(), phi.cos(), phi.sin() * theta.cos()];
            let rumore = 0.78
                + hash2(
                    (dir[0] * 37.0) as i32 + seed as i32,
                    (dir[1] * 41.0 + dir[2] * 29.0) as i32,
                    402,
                ) * 0.44;
            (
                [
                    centro[0] + dir[0] * raggi[0] * rumore,
                    centro[1] + dir[1] * raggi[1] * rumore,
                    centro[2] + dir[2] * raggi[2] * rumore,
                ],
                dir,
                rumore,
            )
        };
        for i in 0..lat {
            for j in 0..lon {
                let quad = [
                    punto(i, j),
                    punto(i, j + 1),
                    punto(i + 1, j + 1),
                    punto(i + 1, j),
                ];
                // due triangoli flat, colore per faccia da altezza+rumore
                for tri in [[0usize, 1, 2], [0, 2, 3]] {
                    let punti = [quad[tri[0]].0, quad[tri[1]].0, quad[tri[2]].0];
                    let alto = (quad[tri[0]].1[1] + quad[tri[1]].1[1] + quad[tri[2]].1[1]) / 3.0;
                    let rum = (quad[tri[0]].2 + quad[tri[1]].2 + quad[tri[2]].2) / 3.0;
                    let t = (0.42 + alto * 0.45 + (rum - 0.78) * 0.85).clamp(0.0, 1.0);
                    let col = [
                        colore_buio[0] + (colore_luce[0] - colore_buio[0]) * t,
                        colore_buio[1] + (colore_luce[1] - colore_buio[1]) * t,
                        colore_buio[2] + (colore_luce[2] - colore_buio[2]) * t,
                    ];
                    self.triangolo_colori(punti, [col, col, col]);
                }
            }
        }
    }

    /// Foglia a rombo piegata lungo la nervatura (doppia faccia: culling
    /// disattivato nel renderer), da `base` verso `punta`.
    pub fn foglia(
        &mut self,
        base_p: [f32; 3],
        punta: [f32; 3],
        larghezza: f32,
        colore: [f32; 3],
        seed: u32,
    ) {
        let dir = sub(punta, base_p);
        let helper = if dir[1].abs() > 0.8 * dir[0].abs().max(dir[2].abs()) {
            [1.0, 0.0, 0.0]
        } else {
            [0.0, 1.0, 0.0]
        };
        let lato = normalize(cross(dir, helper));
        let meta = [
            (base_p[0] + punta[0]) / 2.0,
            (base_p[1] + punta[1]) / 2.0,
            (base_p[2] + punta[2]) / 2.0,
        ];
        let piega = larghezza * (0.25 + hash2(seed as i32, 3, 403) * 0.3);
        let su = normalize(cross(lato, normalize(dir)));
        let centro = [
            meta[0] + su[0] * piega,
            meta[1] + su[1] * piega,
            meta[2] + su[2] * piega,
        ];
        let sx = [
            meta[0] - lato[0] * larghezza,
            meta[1] - lato[1] * larghezza,
            meta[2] - lato[2] * larghezza,
        ];
        let dx = [
            meta[0] + lato[0] * larghezza,
            meta[1] + lato[1] * larghezza,
            meta[2] + lato[2] * larghezza,
        ];
        let chiaro = [
            (colore[0] * 1.18).min(1.2),
            (colore[1] * 1.18).min(1.2),
            (colore[2] * 1.18).min(1.2),
        ];
        self.triangolo_colori([base_p, sx, centro], [colore, colore, chiaro]);
        self.triangolo_colori([base_p, centro, dx], [colore, chiaro, colore]);
        self.triangolo_colori([sx, punta, centro], [colore, chiaro, chiaro]);
        self.triangolo_colori([centro, punta, dx], [chiaro, chiaro, colore]);
    }

    /// Disco irregolare piatto (foglie cadute, petali, muschio, chiazze).
    pub fn disco_piatto(&mut self, centro: [f32; 3], raggio: f32, colore: [f32; 3], seed: u32) {
        let seg = 9u32;
        for i in 0..seg {
            let a0 = i as f32 / seg as f32 * std::f32::consts::TAU;
            let a1 = (i + 1) as f32 / seg as f32 * std::f32::consts::TAU;
            let r0 = raggio * (0.65 + hash2(i as i32, seed as i32, 404) * 0.55);
            let r1 = raggio * (0.65 + hash2(i as i32 + 1, seed as i32, 404) * 0.55);
            let f = 0.85 + hash2(i as i32, seed as i32, 405) * 0.3;
            let col = [colore[0] * f, colore[1] * f, colore[2] * f];
            self.triangolo_colori(
                [
                    centro,
                    [
                        centro[0] + a0.sin() * r0,
                        centro[1],
                        centro[2] + a0.cos() * r0,
                    ],
                    [
                        centro[0] + a1.sin() * r1,
                        centro[1],
                        centro[2] + a1.cos() * r1,
                    ],
                ],
                [col, col, col],
            );
        }
    }

    /// Roccia low-poly spigolosa con muschio sulle facce rivolte in alto.
    pub fn roccia_muschio(
        &mut self,
        centro: [f32; 3],
        raggi: [f32; 3],
        colore: [f32; 3],
        muschio: [f32; 3],
        seed: u32,
    ) {
        let (lat, lon) = (6u32, 9u32);
        let punto = |i: u32, j: u32| -> ([f32; 3], [f32; 3]) {
            let phi = i as f32 / lat as f32 * std::f32::consts::PI;
            let theta = j as f32 / lon as f32 * std::f32::consts::TAU;
            let dir = [phi.sin() * theta.sin(), phi.cos(), phi.sin() * theta.cos()];
            let rumore = 0.72
                + hash2(
                    (dir[0] * 31.0) as i32 + seed as i32,
                    (dir[1] * 43.0 + dir[2] * 23.0) as i32,
                    406,
                ) * 0.55;
            (
                [
                    centro[0] + dir[0] * raggi[0] * rumore,
                    centro[1] + dir[1] * raggi[1] * rumore,
                    centro[2] + dir[2] * raggi[2] * rumore,
                ],
                dir,
            )
        };
        for i in 0..lat {
            for j in 0..lon {
                let quad = [
                    punto(i, j),
                    punto(i, j + 1),
                    punto(i + 1, j + 1),
                    punto(i + 1, j),
                ];
                for tri in [[0usize, 1, 2], [0, 2, 3]] {
                    let punti = [quad[tri[0]].0, quad[tri[1]].0, quad[tri[2]].0];
                    let alto = (quad[tri[0]].1[1] + quad[tri[1]].1[1] + quad[tri[2]].1[1]) / 3.0;
                    let m = ((alto - 0.25) * 1.6).clamp(0.0, 1.0)
                        * (0.45 + hash2(i as i32 * 7 + j as i32, seed as i32, 407) * 0.55);
                    let f = 0.82 + hash2(i as i32, j as i32 + seed as i32, 408) * 0.36;
                    let col = [
                        (colore[0] * f) * (1.0 - m) + muschio[0] * m,
                        (colore[1] * f) * (1.0 - m) + muschio[1] * m,
                        (colore[2] * f) * (1.0 - m) + muschio[2] * m,
                    ];
                    self.triangolo_colori(punti, [col, col, col]);
                }
            }
        }
    }

    /// Sfera; `schiaccia_y` < 1 per chiome/colline/nuvole appiattite.
    pub fn sfera(&mut self, centro: [f32; 3], raggio: f32, colore: [f32; 3], schiaccia_y: f32) {
        let lat = 16u32;
        let lon = 24u32;
        let base = self.vertici.len() as u32;
        for i in 0..=lat {
            let phi = i as f32 / lat as f32 * std::f32::consts::PI;
            for j in 0..=lon {
                let theta = j as f32 / lon as f32 * std::f32::consts::TAU;
                let n = [phi.sin() * theta.sin(), phi.cos(), phi.sin() * theta.cos()];
                self.vertice(
                    [
                        centro[0] + raggio * n[0],
                        centro[1] + raggio * schiaccia_y * n[1],
                        centro[2] + raggio * n[2],
                    ],
                    normalize([n[0], n[1] / schiaccia_y.max(0.05), n[2]]),
                    [j as f32 / lon as f32, i as f32 / lat as f32],
                    colore,
                    0.0,
                );
            }
        }
        for i in 0..lat {
            for j in 0..lon {
                let a = base + i * (lon + 1) + j;
                let b = a + lon + 1;
                self.indici
                    .extend_from_slice(&[a, b, a + 1, a + 1, b, b + 1]);
            }
        }
    }
}

/// Insieme di costruttori, uno per materiale.
#[derive(Default)]
pub struct ScenaBuilder {
    gruppi: Vec<(Materiale, Costruttore)>,
}

impl ScenaBuilder {
    pub fn m(&mut self, materiale: Materiale) -> &mut Costruttore {
        if let Some(i) = self.gruppi.iter().position(|(m, _)| *m == materiale) {
            &mut self.gruppi[i].1
        } else {
            self.gruppi.push((materiale, Costruttore::default()));
            &mut self.gruppi.last_mut().unwrap().1
        }
    }
    pub fn piano(&mut self) -> &mut Costruttore {
        self.m(Materiale::Piano)
    }
    pub fn terreno(&mut self) -> &mut Costruttore {
        self.m(Materiale::Terreno)
    }
    pub fn finisci(self) -> Vec<(Materiale, Vec<Vertice>, Vec<u32>)> {
        self.gruppi
            .into_iter()
            .map(|(m, c)| (m, c.vertici, c.indici))
            .collect()
    }
}

// ---------------------------------------------------------------------------
// Elementi comuni: cielo, terreno, pedina, albero, nuvola
// ---------------------------------------------------------------------------

/// Cupola celeste con gradiente (normale = direzione luce => niente ombreggiatura).
fn cielo(b: &mut ScenaBuilder) {
    let c = b.m(Materiale::Cielo);
    let raggio = 85.0;
    let lat = 12u32;
    let lon = 24u32;
    let luce_n = normalize([0.45, 0.85, 0.55]);
    let colore_a = |t: f32| {
        // t: 0 orizzonte -> 1 zenit
        let orizzonte = [0.62, 0.74, 0.88];
        let zenit = [0.16, 0.40, 0.80];
        [
            orizzonte[0] + (zenit[0] - orizzonte[0]) * t,
            orizzonte[1] + (zenit[1] - orizzonte[1]) * t,
            orizzonte[2] + (zenit[2] - orizzonte[2]) * t,
        ]
    };
    for i in 0..lat {
        let phi0 = i as f32 / lat as f32 * std::f32::consts::FRAC_PI_2; // 0 zenit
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
            let c0 = colore_a(phi0.cos());
            let c1 = colore_a(phi1.cos());
            c.quad_colori(
                [p(phi1, t0), p(phi1, t1), p(phi0, t1), p(phi0, t0)],
                luce_n,
                [c1, c1, c0, c0],
            );
        }
    }
    // Sole emissivo
    c.sfera([38.0, 34.0, -52.0], 3.2, [2.8, 2.4, 1.7], 1.0);
}

fn nuvola(b: &mut ScenaBuilder, centro: [f32; 3], scala: f32) {
    let c = b.m(Materiale::Cielo);
    let bianco = [1.05, 1.05, 1.08];
    c.sfera(centro, 2.2 * scala, bianco, 0.45);
    c.sfera(
        [centro[0] + 2.0 * scala, centro[1] - 0.2, centro[2]],
        1.6 * scala,
        bianco,
        0.45,
    );
    c.sfera(
        [centro[0] - 2.0 * scala, centro[1] - 0.3, centro[2] + 0.4],
        1.4 * scala,
        bianco,
        0.45,
    );
}

fn disco_mat(
    b: &mut ScenaBuilder,
    y: f32,
    raggio: f32,
    colore_base: [f32; 3],
    variazione: f32,
    seed: u32,
    materiale: Materiale,
) {
    let c = b.m(materiale);
    if materiale == Materiale::Acqua {
        c.riflesso_corrente = 1.0;
    }
    let anelli = 10u32;
    let seg = 40u32;
    for a in 0..anelli {
        let r0 = raggio * a as f32 / anelli as f32;
        let r1 = raggio * (a + 1) as f32 / anelli as f32;
        for s in 0..seg {
            let t0 = s as f32 / seg as f32 * std::f32::consts::TAU;
            let t1 = (s + 1) as f32 / seg as f32 * std::f32::consts::TAU;
            let p = |r: f32, t: f32| [r * t.sin(), y, r * t.cos()];
            let col = |r: f32, t: f32| {
                let n = value_noise(r * t.sin() * 0.14 + 40.0, r * t.cos() * 0.14 + 40.0, seed);
                let f = 1.0 - variazione / 2.0 + n * variazione;
                // verso l'orizzonte schiarisce (foschia)
                let nebbia = (r / raggio).powi(3) * 0.45;
                [
                    colore_base[0] * f + (0.72 - colore_base[0] * f) * nebbia,
                    colore_base[1] * f + (0.78 - colore_base[1] * f) * nebbia,
                    colore_base[2] * f + (0.84 - colore_base[2] * f) * nebbia,
                ]
            };
            c.quad_colori(
                [p(r0, t0), p(r1, t0), p(r1, t1), p(r0, t1)],
                [0.0, 1.0, 0.0],
                [col(r0, t0), col(r1, t0), col(r1, t1), col(r0, t1)],
            );
        }
    }
}

fn pedina(b: &mut ScenaBuilder, pos: [f32; 3], colore_corpo: [f32; 3]) {
    let c = b.piano();
    let (x, y, z) = (pos[0], pos[1], pos[2]);
    c.cilindro([x, y + 0.08, z], 0.66, 0.60, 0.16, [0.23, 0.16, 0.10]);
    c.cilindro([x, y + 0.66, z], 0.48, 0.31, 1.0, colore_corpo);
    c.sfera(
        [x, y + 1.28, z],
        0.38,
        [
            colore_corpo[0] * 0.85,
            colore_corpo[1] * 0.85,
            colore_corpo[2] * 0.85,
        ],
        1.0,
    );
    c.sfera([x, y + 1.72, z], 0.30, [0.85, 0.64, 0.48], 1.0);
    c.cilindro([x, y + 2.12, z], 0.34, 0.03, 0.5, [0.55, 0.58, 0.62]);
}

fn albero(
    b: &mut ScenaBuilder,
    pos: [f32; 3],
    scala: f32,
    seed: u32,
    stagione: crate::vegetazione::Stagione,
) {
    // Specie varia per seme: niente piu' "palle verdi" (vegetazione.rs)
    use crate::vegetazione::{Opzioni, Specie};
    let specie = match seed % 5 {
        0 => Specie::Ciliegio,
        1 => Specie::Quercia,
        2 => Specie::Pino,
        3 => Specie::Salice,
        _ => Specie::Quercia,
    };
    let scala = if specie == Specie::Pino {
        scala * 0.82
    } else {
        scala
    };
    let mut op = Opzioni::nuova(seed.wrapping_mul(7919).wrapping_add(13), scala);
    op.stagione = stagione;
    crate::vegetazione::albero(b.piano(), pos, specie, &op);
}

fn cespuglio(
    b: &mut ScenaBuilder,
    pos: [f32; 3],
    scala: f32,
    seed: u32,
    stagione: crate::vegetazione::Stagione,
) {
    use crate::vegetazione::{Opzioni, Specie};
    let mut op = Opzioni::nuova(seed.wrapping_mul(104729).wrapping_add(7), scala);
    op.stagione = stagione;
    crate::vegetazione::albero(b.piano(), pos, Specie::Cespuglio, &op);
}

// ---------------------------------------------------------------------------
// Preset EDIFICIO: casa a falde, finestre vere, pavimento + soppalco
// ---------------------------------------------------------------------------

/// Muro lungo X (fronte +z) con aperture rettangolari (finestre/porta).
/// `aperture`: (x_centro, larghezza, y_basso, y_alto). Costruisce segmenti
/// pieni attorno alle aperture: le aperture sono veri buchi nel muro.
fn muro_con_aperture_x(
    b: &mut ScenaBuilder,
    x0: f32,
    x1: f32,
    altezza: f32,
    z_centro: f32,
    spessore: f32,
    aperture: &[(f32, f32, f32, f32)],
) {
    let c = b.m(Materiale::Muro);
    let mut tratti: Vec<(f32, f32)> = vec![(x0, x1)];
    for &(cx, largh, _, _) in aperture {
        let (a0, a1) = (cx - largh / 2.0, cx + largh / 2.0);
        let mut nuovi = Vec::new();
        for (t0, t1) in tratti {
            if a0 > t0 {
                nuovi.push((t0, a0.min(t1)));
            }
            if a1 < t1 {
                nuovi.push((a1.max(t0), t1));
            }
        }
        tratti = nuovi;
    }
    for (t0, t1) in tratti {
        if t1 - t0 > 0.01 {
            c.scatola(
                [(t0 + t1) / 2.0, altezza / 2.0, z_centro],
                [t1 - t0, altezza, spessore],
                [1.0, 1.0, 1.0],
                1.0,
            );
        }
    }
    for &(cx, largh, y_basso, y_alto) in aperture {
        if y_basso > 0.01 {
            c.scatola(
                [cx, y_basso / 2.0, z_centro],
                [largh, y_basso, spessore],
                [1.0; 3],
                1.0,
            );
        }
        if y_alto < altezza - 0.01 {
            c.scatola(
                [cx, (y_alto + altezza) / 2.0, z_centro],
                [largh, altezza - y_alto, spessore],
                [1.0; 3],
                1.0,
            );
        }
    }
}

/// Finestra vera: telaio in legno, crociera, vetro emissivo caldo, davanzale.
fn finestra(b: &mut ScenaBuilder, centro: [f32; 3], largh: f32, alt: f32, lungo_z: bool) {
    let legno = [0.30, 0.20, 0.11];
    let vetro = [1.55, 1.10, 0.55]; // emissivo caldo
    let (cx, cy, cz) = (centro[0], centro[1], centro[2]);
    let c = b.piano();
    let dim = |dx: f32, dy: f32, dz: f32| if lungo_z { [dz, dy, dx] } else { [dx, dy, dz] };
    let pos = |ox: f32, oy: f32| {
        if lungo_z {
            [cx, cy + oy, cz + ox]
        } else {
            [cx + ox, cy + oy, cz]
        }
    };
    // vetro emissivo (alimenta il bloom)
    c.emissivo_corrente = 1.0;
    c.scatola(pos(0.0, 0.0), dim(largh, alt, 0.06), vetro, 0.0);
    c.emissivo_corrente = 0.0;
    // persiane aperte con lamelle inclinate
    let persiana = [0.20, 0.38, 0.30];
    for lato in [-1.0f32, 1.0] {
        let px = lato * (largh / 2.0 + largh * 0.24);
        c.scatola(pos(px, 0.0), dim(largh * 0.44, alt, 0.05), persiana, 0.0);
        for i in 0..6 {
            let oy = -alt / 2.0 + (i as f32 + 0.5) * alt / 6.0;
            c.scatola(
                pos(px, oy),
                dim(largh * 0.40, 0.05, 0.10),
                [persiana[0] * 0.75, persiana[1] * 0.75, persiana[2] * 0.75],
                0.0,
            );
        }
    }
    // architrave
    c.scatola(
        pos(0.0, alt / 2.0 + 0.10),
        dim(largh + 0.36, 0.16, 0.30),
        [0.55, 0.52, 0.48],
        0.0,
    );
    // telaio: montanti e traverse
    let t = 0.12;
    c.scatola(
        pos(-largh / 2.0 + t / 2.0, 0.0),
        dim(t, alt, 0.16),
        legno,
        0.0,
    );
    c.scatola(
        pos(largh / 2.0 - t / 2.0, 0.0),
        dim(t, alt, 0.16),
        legno,
        0.0,
    );
    c.scatola(
        pos(0.0, alt / 2.0 - t / 2.0),
        dim(largh, t, 0.16),
        legno,
        0.0,
    );
    c.scatola(
        pos(0.0, -alt / 2.0 + t / 2.0),
        dim(largh, t, 0.16),
        legno,
        0.0,
    );
    // crociera centrale
    c.scatola(pos(0.0, 0.0), dim(0.07, alt, 0.10), legno, 0.0);
    c.scatola(pos(0.0, 0.0), dim(largh, 0.07, 0.10), legno, 0.0);
    // davanzale
    c.scatola(
        pos(0.0, -alt / 2.0 - 0.05),
        dim(largh + 0.24, 0.10, 0.34),
        [0.55, 0.52, 0.48],
        0.0,
    );
}

fn preset_edificio(
    stagione: crate::vegetazione::Stagione,
) -> Vec<(Materiale, Vec<Vertice>, Vec<u32>)> {
    let mut b = ScenaBuilder::default();
    cielo(&mut b);
    nuvola(&mut b, [-22.0, 20.0, -38.0], 1.6);
    nuvola(&mut b, [26.0, 24.0, -30.0], 1.2);
    // Terreno dettagliato (micro-rilievi, macchie, stagione) + colline
    crate::terreno::disco_terreno(b.terreno(), -0.28, 85.0, 9.0, stagione, 71);
    {
        // Sassi/ghiaia, pozza e impronte sul sentiero frontale.
        crate::terreno::sparsi_sassi(b.piano(), [0.0, 2.0], 17.0, 90, 711, |x, z| {
            if x.abs() < 6.2 && (-6.2..3.6).contains(&z) {
                None
            } else {
                Some(-0.24)
            }
        });
        crate::terreno::pozza(b.piano(), [6.8, -0.22, 5.2], 0.85, 712);
        crate::terreno::pozza(b.piano(), [-7.6, -0.22, 1.8], 0.6, 713);
        crate::terreno::impronte(b.piano(), [0.0, -0.16, 3.4], [0.3, -0.16, 8.6], 714);
    }
    {
        let c = b.piano();
        c.sfera([-34.0, -1.5, -46.0], 17.0, [0.30, 0.44, 0.30], 0.28);
        c.sfera([30.0, -2.0, -52.0], 21.0, [0.34, 0.47, 0.33], 0.25);
        c.sfera([2.0, -2.5, -62.0], 26.0, [0.38, 0.50, 0.38], 0.22);
    }

    // --- Struttura: impronta x[-5,5], z[-5,1], muri alti 3.2, fronte aperto
    // Pavimento interno a quadretti su piattaforma rialzata
    {
        let c = b.piano();
        c.scatola(
            [0.0, -0.14, -2.0],
            [10.6, 0.28, 6.6],
            [0.45, 0.42, 0.38],
            0.0,
        );
        for tz in -5..1 {
            for tx in -5..5 {
                let chiaro = (tx + tz) % 2 == 0;
                let colore = if chiaro {
                    [0.66, 0.61, 0.52]
                } else {
                    [0.36, 0.34, 0.32]
                };
                let (x0, x1) = (tx as f32 + 0.035, tx as f32 + 0.965);
                let (z0, z1) = (tz as f32 + 0.035, tz as f32 + 0.965);
                c.riflesso_corrente = 0.45;
                c.quad(
                    [x0, 0.01, z1],
                    [x1, 0.01, z1],
                    [x1, 0.01, z0],
                    [x0, 0.01, z0],
                    Some([0.0, 1.0, 0.0]),
                    [1.0, 1.0],
                    colore,
                    0.0,
                );
                c.riflesso_corrente = 0.0;
            }
        }
        // Terrazza in legno davanti (z da 1 a 3)
        for i in 0..6 {
            let z = 1.25 + i as f32 * 0.34;
            let v = 0.42 + hash2(i, 3, 72) * 0.10;
            c.scatola(
                [0.0, -0.06, z],
                [10.6, 0.12, 0.30],
                [v * 1.25, v * 0.85, v * 0.5],
                0.0,
            );
        }
        // Sentiero di pietre verso il fronte
        for i in 0..5 {
            let z = 3.8 + i as f32 * 1.1;
            let x = (hash2(i, 9, 73) - 0.5) * 0.5;
            c.cilindro([x, -0.20, z], 0.55, 0.5, 0.14, [0.58, 0.55, 0.50]);
        }
    }

    // Muro di fondo con 2 finestre + porta (aperture vere)
    muro_con_aperture_x(
        &mut b,
        -5.0,
        5.0,
        3.2,
        -4.75,
        0.5,
        &[
            (-3.0, 1.3, 1.15, 2.55), // finestra sinistra
            (0.2, 1.3, 1.15, 2.55),  // finestra centrale
            (3.4, 1.15, 0.0, 2.3),   // porta
        ],
    );
    finestra(&mut b, [-3.0, 1.85, -4.75], 1.3, 1.4, false);
    finestra(&mut b, [0.2, 1.85, -4.75], 1.3, 1.4, false);
    // Porta in legno socchiusa
    {
        let c = b.piano();
        c.scatola(
            [3.95, 1.15, -4.55],
            [0.95, 2.3, 0.09],
            [0.42, 0.28, 0.15],
            0.0,
        );
        c.sfera([3.62, 1.15, -4.45], 0.06, [0.75, 0.62, 0.25], 1.0);
    }
    // Muro laterale sinistro con finestra (segmenti attorno all'apertura)
    {
        let c = b.m(Materiale::Muro);
        // z da -5 a 1, finestra a z=-2.2 (largh 1.2, y 1.15..2.55)
        c.scatola([-4.75, 1.6, -3.9], [0.5, 3.2, 2.2], [1.0; 3], 1.0);
        c.scatola([-4.75, 1.6, -0.3], [0.5, 3.2, 2.6], [1.0; 3], 1.0);
        c.scatola([-4.75, 0.575, -2.2], [0.5, 1.15, 1.2], [1.0; 3], 1.0);
        c.scatola([-4.75, 2.875, -2.2], [0.5, 0.65, 1.2], [1.0; 3], 1.0);
    }
    finestra(&mut b, [-4.75, 1.85, -2.2], 1.2, 1.4, true);
    // Pilastri frontali in legno (fronte aperto stile casa di bambola)
    {
        let c = b.piano();
        for x in [-4.9, 4.9] {
            c.scatola([x, 1.6, 0.9], [0.28, 3.2, 0.28], [0.34, 0.23, 0.13], 0.0);
        }
        c.scatola([0.0, 3.28, 0.9], [10.4, 0.26, 0.3], [0.34, 0.23, 0.13], 0.0);
        // trave frontale
    }

    // --- Tetto a falde vero: colmo lungo Z a x=0, gronde x=+-5.7
    let (gronda_y, colmo_y, mezza_luce) = (3.35f32, 5.35f32, 5.7f32);
    let pendenza = ((colmo_y - gronda_y) / mezza_luce).atan();
    let lunghezza_falda = (mezza_luce * mezza_luce + (colmo_y - gronda_y).powi(2)).sqrt() + 0.25;
    {
        let c = b.m(Materiale::Tetto);
        // falda destra e sinistra (spessore vero, sporgenza frontale/posteriore)
        c.scatola_ruotata_z(
            [mezza_luce / 2.0, (gronda_y + colmo_y) / 2.0, -2.0],
            [lunghezza_falda, 0.18, 7.6],
            -pendenza,
            [1.0; 3],
            1.0,
        );
        c.scatola_ruotata_z(
            [-mezza_luce / 2.0, (gronda_y + colmo_y) / 2.0, -2.0],
            [lunghezza_falda, 0.18, 7.6],
            pendenza,
            [1.0; 3],
            1.0,
        );
    }
    {
        // trave di colmo lungo Z (cilindro ruotato: approssimato da scatola)
        let c = b.piano();
        c.scatola(
            [0.0, colmo_y + 0.08, -2.0],
            [0.34, 0.18, 7.7],
            [0.36, 0.24, 0.14],
            0.0,
        );
        // puntoni frontali a vista sotto le falde
        for lato in [-1.0f32, 1.0] {
            c.scatola_ruotata_z(
                [
                    lato * mezza_luce / 2.0,
                    (gronda_y + colmo_y) / 2.0 - 0.22,
                    1.72,
                ],
                [lunghezza_falda, 0.16, 0.18],
                -lato * pendenza,
                [0.34, 0.23, 0.13],
                0.0,
            );
        }
        c.scatola(
            [0.0, (3.2 + colmo_y) / 2.0, 1.72],
            [0.2, colmo_y - 3.2, 0.18],
            [0.34, 0.23, 0.13],
            0.0,
        );
    }
    // Gronde con pluviali e colmo a tegole segmentate
    {
        let c = b.piano();
        for lato in [-1.0f32, 1.0] {
            // grondaia: mezzo cilindro approssimato da scatola sottile + bordo
            c.scatola(
                [lato * (mezza_luce + 0.08), gronda_y - 0.14, -2.0],
                [0.30, 0.10, 7.7],
                [0.32, 0.30, 0.30],
                0.0,
            );
            c.scatola(
                [lato * (mezza_luce + 0.22), gronda_y - 0.02, -2.0],
                [0.06, 0.16, 7.7],
                [0.38, 0.36, 0.36],
                0.0,
            );
            // pluviale all'angolo frontale
            c.cilindro(
                [lato * (mezza_luce + 0.08), gronda_y / 2.0, 1.72],
                0.055,
                0.055,
                gronda_y - 0.2,
                [0.35, 0.33, 0.33],
            );
        }
        // tegole di colmo: segmenti cilindrici lungo Z
        for i in 0..13 {
            let z = -5.55 + i as f32 * 0.60;
            c.sfera([0.0, colmo_y + 0.16, z], 0.21, [0.62, 0.30, 0.20], 0.72);
        }
        // corrimano della scala interna
        c.scatola_ruotata_z(
            [1.28, 1.55, -1.55],
            [0.07, 2.9, 0.07],
            0.0,
            [0.34, 0.23, 0.13],
            0.0,
        );
        for i in 0..4 {
            c.scatola(
                [1.28, 0.45 + i as f32 * 0.72, -1.55],
                [0.06, 0.9, 0.06],
                [0.38, 0.26, 0.15],
                0.0,
            );
        }
    }
    // Timpano posteriore (triangolo muro) e camino
    {
        let c = b.m(Materiale::Muro);
        c.triangolo(
            [-5.0, 3.2, -4.75],
            [5.0, 3.2, -4.75],
            [0.0, colmo_y - 0.1, -4.75],
            [1.0; 3],
            1.0,
        );
        c.scatola([3.1, 5.1, -3.6], [0.7, 1.9, 0.7], [1.0; 3], 1.0);
    }
    {
        let c = b.piano();
        c.scatola(
            [3.1, 6.12, -3.6],
            [0.92, 0.16, 0.92],
            [0.5, 0.48, 0.45],
            0.0,
        );
        c.sfera([3.1, 6.55, -3.6], 0.34, [0.92, 0.92, 0.95], 0.8); // sbuffo di fumo
        c.sfera([3.45, 7.05, -3.75], 0.48, [0.95, 0.95, 0.97], 0.8);
    }

    // --- Soppalco (piano superiore visibile) con travi, ringhiera, scala
    {
        let c = b.piano();
        // solaio in legno sopra la meta' posteriore sinistra
        for i in 0..9 {
            let x = -4.7 + i as f32 * 0.62;
            let v = 0.40 + hash2(i, 5, 74) * 0.10;
            c.scatola(
                [x, 2.42, -3.4],
                [0.58, 0.12, 3.1],
                [v * 1.25, v * 0.85, v * 0.5],
                0.0,
            );
        }
        for i in 0..4 {
            let x = -4.5 + i as f32 * 1.6;
            c.scatola([x, 2.28, -3.4], [0.18, 0.2, 3.1], [0.32, 0.21, 0.12], 0.0);
        }
        // ringhiera sul bordo del soppalco
        c.scatola(
            [-2.2, 3.25, -1.92],
            [5.4, 0.09, 0.09],
            [0.34, 0.23, 0.13],
            0.0,
        );
        for i in 0..8 {
            let x = -4.7 + i as f32 * 0.72;
            c.scatola([x, 2.85, -1.92], [0.07, 0.8, 0.07], [0.38, 0.26, 0.15], 0.0);
        }
        // scala a pioli
        for i in 0..6 {
            let y = 0.35 + i as f32 * 0.38;
            c.scatola([0.85, y, -1.55], [0.7, 0.07, 0.3], [0.45, 0.32, 0.18], 0.0);
        }
        // letto sul soppalco
        c.scatola([-3.6, 2.68, -4.1], [2.2, 0.4, 1.1], [0.55, 0.20, 0.22], 0.0);
        c.scatola(
            [-4.45, 2.95, -4.1],
            [0.5, 0.22, 0.9],
            [0.92, 0.90, 0.85],
            0.0,
        );
    }

    // Arredi piano terra + torcia
    {
        let c = b.piano();
        c.scatola(
            [-2.6, 0.42, -0.6],
            [0.9, 0.85, 0.9],
            [0.48, 0.33, 0.19],
            0.0,
        ); // cassa
        c.cilindro([-3.9, 0.5, 0.2], 0.42, 0.42, 1.0, [0.42, 0.29, 0.16]); // barile
        c.scatola([2.2, 0.75, -2.4], [1.9, 0.12, 1.0], [0.50, 0.35, 0.20], 0.0); // tavolo
        for (dx, dz) in [(-0.8, -0.4), (0.8, -0.4), (-0.8, 0.4), (0.8, 0.4)] {
            c.scatola(
                [2.2 + dx, 0.36, -2.4 + dz],
                [0.12, 0.72, 0.12],
                [0.38, 0.26, 0.15],
                0.0,
            );
        }
        c.cilindro([1.6, 1.95, -4.32], 0.05, 0.07, 0.55, [0.25, 0.17, 0.10]);
        c.emissivo_corrente = 1.4;
        c.sfera([1.6, 2.38, -4.32], 0.15, [2.6, 1.25, 0.30], 1.0);
        c.emissivo_corrente = 0.0;
    }

    pedina(&mut b, [1.1, 0.0, 0.1], [0.62, 0.13, 0.16]);

    // Alberi e cespugli attorno
    albero(&mut b, [-9.0, -0.28, 2.5], 1.2, 1, stagione);
    albero(&mut b, [9.2, -0.28, 0.5], 1.05, 2, stagione);
    albero(&mut b, [8.0, -0.28, -6.5], 1.35, 3, stagione);
    albero(&mut b, [-9.5, -0.28, -5.0], 1.1, 4, stagione);
    for (i, (x, z, s)) in [
        (-6.2, 2.2, 0.85),
        (6.0, 2.6, 1.05),
        (5.8, -4.6, 0.9),
        (-6.0, -3.8, 0.8),
    ]
    .into_iter()
    .enumerate()
    {
        cespuglio(&mut b, [x, -0.26, z], s, 40 + i as u32, stagione);
    }
    // aiuole fiorite ai lati della terrazza + sentiero di terra
    {
        use crate::vegetazione::{aiuola, sentiero, Opzioni};
        aiuola(b.piano(), [-6.4, -0.26, 4.6], 1.15, &{
            let mut op = Opzioni::nuova(61, 1.0);
            op.stagione = stagione;
            op
        });
        aiuola(b.piano(), [6.4, -0.26, 4.4], 1.0, &{
            let mut op = Opzioni::nuova(62, 1.0);
            op.stagione = stagione;
            op
        });
        sentiero(b.piano(), [0.0, -0.24, 3.4], [0.4, -0.24, 10.5], 0.85, 63);
    }

    b.finisci()
}

// ---------------------------------------------------------------------------
// Preset ISOLA: heightmap radiale con rumore, spiaggia, acqua
// ---------------------------------------------------------------------------

fn altezza_isola(x: f32, z: f32) -> f32 {
    let r = (x * x + z * z).sqrt();
    let angolo = z.atan2(x);
    // costa irregolare: il raggio effettivo varia con l'angolo (rumore)
    let costa = 1.0
        + 0.22
            * (value_noise(angolo.cos() * 1.6 + 10.0, angolo.sin() * 1.6 + 10.0, 81) - 0.5)
            * 2.0
        + 0.10
            * (value_noise(angolo.cos() * 4.0 + 30.0, angolo.sin() * 4.0 + 30.0, 82) - 0.5)
            * 2.0;
    let r_eff = r / costa;
    let base = (1.0 - (r_eff / 10.5).powi(2)).max(0.0);
    let rilievo = value_noise(x * 0.16 + 20.0, z * 0.16 + 20.0, 83) * 2.4
        + value_noise(x * 0.45 + 40.0, z * 0.45 + 40.0, 84) * 0.7;
    base.powf(1.35) * (2.0 + rilievo * 0.8) - 0.85
        + crate::terreno::micro_rilievo(x, z, 89, 0.17) * base.clamp(0.0, 1.0)
}

fn preset_isola(
    stagione: crate::vegetazione::Stagione,
) -> Vec<(Materiale, Vec<Vertice>, Vec<u32>)> {
    let mut b = ScenaBuilder::default();
    cielo(&mut b);
    nuvola(&mut b, [-26.0, 22.0, -40.0], 1.8);
    nuvola(&mut b, [30.0, 26.0, -34.0], 1.3);
    // Acqua fino all'orizzonte
    disco_mat(
        &mut b,
        0.0,
        85.0,
        [0.10, 0.38, 0.62],
        0.30,
        85,
        Materiale::Acqua,
    );

    // Terreno isola: heightfield fitto, blending sabbia bagnata/
    // erba per umidita'/terra/roccia in pendenza/neve, sentiero
    // calpestato capanna -> molo con rotaie leggere.
    {
        let sentiero_a = [2.8f32, 6.7];
        let sentiero_b = [-3.4f32, 7.4];
        crate::terreno::heightfield(
            b.terreno(),
            [0.0, 0.0],
            13.0,
            112,
            |x, z| altezza_isola(x, z),
            |x, z, h, pendenza| {
                let calp =
                    crate::terreno::calpestio_segmento(x, z, sentiero_a, sentiero_b, 0.62, 92).max(
                        // rotaie: due solchi paralleli offset dal sentiero
                        crate::terreno::calpestio_segmento(
                            x,
                            z,
                            [sentiero_a[0], sentiero_a[1] - 0.42],
                            [sentiero_b[0], sentiero_b[1] - 0.42],
                            0.16,
                            93,
                        )
                        .max(crate::terreno::calpestio_segmento(
                            x,
                            z,
                            [sentiero_a[0], sentiero_a[1] + 0.42],
                            [sentiero_b[0], sentiero_b[1] + 0.42],
                            0.16,
                            94,
                        )) * 0.85,
                    );
                crate::terreno::colore_suolo(x, z, h, pendenza, calp, 0.0, stagione, 86)
            },
            Some(-0.55),
        );
        crate::terreno::sparsi_sassi(b.piano(), [0.0, 0.0], 11.0, 130, 861, |x, z| {
            let h = altezza_isola(x, z);
            if (0.14..2.1).contains(&h) {
                Some(h)
            } else {
                None
            }
        });
        let (qx, qz) = (6.1f32, 2.6f32);
        crate::terreno::pozza(
            b.piano(),
            [qx, altezza_isola(qx, qz).max(0.10), qz],
            0.7,
            862,
        );
        crate::terreno::impronte(
            b.piano(),
            [2.8, altezza_isola(2.8, 6.7).max(0.06), 6.7],
            [-3.2, altezza_isola(-3.2, 7.3).max(0.06), 7.3],
            863,
        );
    }

    // Palme e rocce sulla costa, alberi all'interno (posizioni verificate sull'altezza)
    let mut piantate = 0;
    for i in 0..40 {
        let angolo = hash2(i, 1, 87) * std::f32::consts::TAU;
        let r = 3.5 + hash2(i, 2, 88) * 6.5;
        let (x, z) = (r * angolo.sin(), r * angolo.cos());
        let h = altezza_isola(x, z);
        if (0.25..1.9).contains(&h) && piantate < 14 {
            if h < 0.8 {
                use crate::vegetazione::{Opzioni, Specie};
                let op = Opzioni::nuova((i as u32).wrapping_mul(31).wrapping_add(5), 1.05);
                crate::vegetazione::albero(b.piano(), [x, h - 0.08, z], Specie::Palma, &op);
            } else {
                albero(
                    &mut b,
                    [x, h - 0.1, z],
                    0.9 + hash2(i, 4, 90) * 0.6,
                    i as u32,
                    stagione,
                );
            }
            piantate += 1;
        }
    }
    {
        let c = b.piano();
        for i in 0..10 {
            let angolo = hash2(i, 11, 91) * std::f32::consts::TAU;
            let r = 7.5 + hash2(i, 12, 92) * 3.5;
            let (x, z) = (r * angolo.sin(), r * angolo.cos());
            let h = altezza_isola(x, z);
            if h > -0.4 {
                let r = 0.45 + hash2(i, 13, 93) * 0.5;
                c.roccia_muschio(
                    [x, h + 0.1, z],
                    [r, r * 0.72, r * 0.9],
                    [0.48, 0.47, 0.45],
                    [0.24, 0.44, 0.22],
                    i as u32 + 300,
                );
            }
        }
    }

    // Capanna con tetto a falde sulla spiaggia (lato frontale)
    let (hx, hz) = (3.4f32, 5.6f32);
    let hy = altezza_isola(hx, hz).max(0.05);
    {
        let c = b.m(Materiale::Muro);
        c.scatola([hx, hy + 0.85, hz], [2.6, 1.7, 2.2], [1.0; 3], 1.0);
    }
    {
        let c = b.m(Materiale::Tetto);
        let pendenza = 0.62f32;
        c.scatola_ruotata_z(
            [hx + 0.78, hy + 2.15, hz],
            [2.1, 0.14, 2.9],
            -pendenza,
            [1.0; 3],
            1.0,
        );
        c.scatola_ruotata_z(
            [hx - 0.78, hy + 2.15, hz],
            [2.1, 0.14, 2.9],
            pendenza,
            [1.0; 3],
            1.0,
        );
    }
    finestra(&mut b, [hx, hy + 0.95, hz + 1.11], 0.8, 0.9, false);

    // Barca a vela sull'acqua
    {
        let c = b.piano();
        let (bx, bz) = (-11.5f32, 7.5f32);
        c.scatola([bx, 0.28, bz], [2.6, 0.55, 0.9], [0.50, 0.30, 0.16], 0.0);
        c.cilindro([bx, 1.7, bz], 0.06, 0.05, 2.6, [0.36, 0.26, 0.16]);
        c.triangolo(
            [bx + 0.08, 0.75, bz],
            [bx + 0.08, 2.85, bz],
            [bx + 1.35, 0.8, bz],
            [0.95, 0.93, 0.88],
            0.0,
        );
        c.triangolo(
            [bx - 0.08, 0.75, bz],
            [bx - 1.1, 0.8, bz],
            [bx - 0.08, 2.6, bz],
            [0.88, 0.30, 0.26],
            0.0,
        );
    }

    // Molo in legno con pali, casse e barili
    {
        let c = b.piano();
        let (mx, mz) = (-4.2f32, 8.6f32);
        for i in 0..7 {
            let z = mz - 2.4 + i as f32 * 0.8;
            let v = 0.40 + hash2(i, 21, 101) * 0.10;
            c.scatola(
                [mx, 0.42, z],
                [1.7, 0.10, 0.72],
                [v * 1.25, v * 0.85, v * 0.5],
                0.0,
            );
        }
        for (dx, dz) in [
            (-0.75, -2.6),
            (0.75, -2.6),
            (-0.75, 0.0),
            (0.75, 0.0),
            (-0.75, 2.6),
            (0.75, 2.6),
        ] {
            c.cilindro([mx + dx, 0.0, mz + dz], 0.09, 0.09, 1.1, [0.34, 0.24, 0.14]);
        }
        c.scatola(
            [mx - 0.35, 0.82, mz + 1.9],
            [0.72, 0.72, 0.72],
            [0.52, 0.38, 0.22],
            0.0,
        );
        c.scatola(
            [mx + 0.42, 0.72, mz + 2.35],
            [0.55, 0.55, 0.55],
            [0.46, 0.33, 0.19],
            0.0,
        );
        c.cilindro(
            [mx + 0.45, 0.85, mz - 1.8],
            0.34,
            0.34,
            0.8,
            [0.42, 0.29, 0.16],
        );
        // lanterna sul molo (emissiva, bloom)
        c.cilindro(
            [mx - 0.7, 1.35, mz + 2.6],
            0.05,
            0.04,
            1.8,
            [0.25, 0.20, 0.14],
        );
        c.emissivo_corrente = 1.3;
        c.sfera([mx - 0.7, 2.35, mz + 2.6], 0.14, [2.4, 1.6, 0.6], 1.0);
        c.emissivo_corrente = 0.0;
    }

    // Cespugli, aiuola e sentiero capanna -> molo
    for (i, (x, z)) in [(-2.5, 3.5), (6.2, 2.2), (-5.5, -1.5), (2.0, -5.8)]
        .into_iter()
        .enumerate()
    {
        let h = altezza_isola(x, z);
        if h > 0.15 {
            cespuglio(&mut b, [x, h - 0.05, z], 0.9, 80 + i as u32, stagione);
        }
    }
    {
        use crate::vegetazione::{aiuola, sentiero, Opzioni};
        aiuola(
            b.piano(),
            [5.3, altezza_isola(5.3, 6.1).max(0.05), 6.1],
            0.62,
            &{
                let mut op = Opzioni::nuova(91, 1.0);
                op.stagione = stagione;
                op
            },
        );
        sentiero(
            b.piano(),
            [hx - 0.6, hy + 0.02, hz + 1.2],
            [0.2, altezza_isola(0.2, 6.9).max(0.08), 6.9],
            0.55,
            92,
        );
    }

    // Pedina sulla spiaggia frontale
    let (px, pz) = (5.4f32, 4.6f32);
    pedina(
        &mut b,
        [px, altezza_isola(px, pz).max(0.02), pz],
        [0.13, 0.35, 0.62],
    );

    b.finisci()
}

// ---------------------------------------------------------------------------
// Preset CITTA': isolati allineati, strade con strisce, palazzi con finestre
// ---------------------------------------------------------------------------

fn palazzo(b: &mut ScenaBuilder, centro: [f32; 2], lato: f32, altezza: f32, tinta: [f32; 3]) {
    let (cx, cz) = (centro[0], centro[1]);
    let h = lato / 2.0;
    // 4 facciate con texture finestre (uv: 1 ripetizione ogni ~3 unita')
    let uv = [lato / 4.5, altezza / 6.0];
    let c = b.m(Materiale::Facciata);
    c.quad(
        [cx - h, 0.0, cz + h],
        [cx + h, 0.0, cz + h],
        [cx + h, altezza, cz + h],
        [cx - h, altezza, cz + h],
        Some([0.0, 0.0, 1.0]),
        uv,
        tinta,
        1.0,
    );
    c.quad(
        [cx + h, 0.0, cz - h],
        [cx - h, 0.0, cz - h],
        [cx - h, altezza, cz - h],
        [cx + h, altezza, cz - h],
        Some([0.0, 0.0, -1.0]),
        uv,
        tinta,
        1.0,
    );
    c.quad(
        [cx + h, 0.0, cz + h],
        [cx + h, 0.0, cz - h],
        [cx + h, altezza, cz - h],
        [cx + h, altezza, cz + h],
        Some([1.0, 0.0, 0.0]),
        uv,
        tinta,
        1.0,
    );
    c.quad(
        [cx - h, 0.0, cz - h],
        [cx - h, 0.0, cz + h],
        [cx - h, altezza, cz + h],
        [cx - h, altezza, cz - h],
        Some([-1.0, 0.0, 0.0]),
        uv,
        tinta,
        1.0,
    );
    // tetto piano con parapetto
    let c = b.piano();
    c.scatola(
        [cx, altezza + 0.06, cz],
        [lato + 0.15, 0.12, lato + 0.15],
        [0.30, 0.30, 0.32],
        0.0,
    );
    c.scatola(
        [cx, altezza + 0.35, cz],
        [lato * 0.35, 0.5, lato * 0.35],
        [0.42, 0.42, 0.44],
        0.0,
    );
}

fn preset_citta(
    stagione: crate::vegetazione::Stagione,
) -> Vec<(Materiale, Vec<Vertice>, Vec<u32>)> {
    let mut b = ScenaBuilder::default();
    cielo(&mut b);
    nuvola(&mut b, [-30.0, 26.0, -44.0], 1.7);
    nuvola(&mut b, [34.0, 30.0, -38.0], 1.4);
    crate::terreno::disco_terreno(b.terreno(), -0.30, 85.0, 29.0, stagione, 95);

    // Griglia: strade larghe 3.4 ogni 11 unita', isolati 7.6
    let passo = 11.0f32;
    let strada = 3.4f32;
    let isolato = passo - strada;
    let raggio_griglia = 2i32; // isolati da -2..=2
    let estensione = (raggio_griglia as f32 + 0.5) * passo;

    {
        let c = b.piano();
        // base urbana
        c.scatola(
            [0.0, -0.16, 0.0],
            [estensione * 2.0, 0.3, estensione * 2.0],
            [0.52, 0.52, 0.50],
            0.0,
        );
        // asfalto: strisce lungo X e lungo Z
        for i in -raggio_griglia..=raggio_griglia {
            let p = i as f32 * passo + passo / 2.0;
            c.scatola(
                [0.0, 0.005, p],
                [estensione * 2.0, 0.03, strada],
                [0.16, 0.16, 0.18],
                0.0,
            );
            c.scatola(
                [p, 0.005, 0.0],
                [strada, 0.03, estensione * 2.0],
                [0.16, 0.16, 0.18],
                0.0,
            );
            let p2 = i as f32 * passo - passo / 2.0;
            c.scatola(
                [0.0, 0.005, p2],
                [estensione * 2.0, 0.03, strada],
                [0.16, 0.16, 0.18],
                0.0,
            );
            c.scatola(
                [p2, 0.005, 0.0],
                [strada, 0.03, estensione * 2.0],
                [0.16, 0.16, 0.18],
                0.0,
            );
        }
        // strisce centrali tratteggiate
        for i in -raggio_griglia..=raggio_griglia {
            for lato in [-0.5f32, 0.5] {
                let p = i as f32 * passo + lato * passo;
                let mut t = -estensione + 1.0;
                while t < estensione - 1.0 {
                    c.scatola([t, 0.03, p], [1.1, 0.02, 0.16], [0.92, 0.90, 0.80], 0.0);
                    c.scatola([p, 0.03, t], [0.16, 0.02, 1.1], [0.92, 0.90, 0.80], 0.0);
                    t += 2.2;
                }
            }
        }
    }

    {
        // Pozze sull'asfalto, macchie e ghiaia ai bordi strada.
        for (i, (x, z, r)) in [
            (-8.0, 5.5, 0.95),
            (6.5, -5.5, 0.8),
            (16.5, 5.5, 0.7),
            (-16.5, -16.5, 0.85),
            (5.5, 14.0, 0.65),
        ]
        .into_iter()
        .enumerate()
        {
            crate::terreno::pozza(b.piano(), [x, 0.035, z], r, 960 + i as u32);
        }
        crate::terreno::sparsi_sassi(b.piano(), [0.0, 0.0], 26.0, 110, 970, |x, z| {
            // Solo vicino alle strade (griglia passo 11, mezze vie a 5.5)
            let fx = (x / 11.0).fract().abs();
            let fz = (z / 11.0).fract().abs();
            if (fx - 0.5).abs() < 0.09 || (fz - 0.5).abs() < 0.09 {
                Some(0.03)
            } else {
                None
            }
        });
    }

    // Isolati: palazzi allineati (o parco in un isolato)
    for iz in -raggio_griglia..=raggio_griglia {
        for ix in -raggio_griglia..=raggio_griglia {
            let cx = ix as f32 * passo;
            let cz = iz as f32 * passo;
            if ix == 1 && iz == 1 {
                // parco
                // Prato parco: micro-rilievi + macchie + calpestio vialetti
                crate::terreno::heightfield(
                    b.terreno(),
                    [cx, cz],
                    isolato / 2.0,
                    40,
                    |x, z| {
                        0.09 + crate::terreno::micro_rilievo(x, z, 951, 0.10)
                            * (((x - cx).abs().max((z - cz).abs())) / (isolato / 2.0))
                                .clamp(0.0, 1.0)
                    },
                    |x, z, h, pendenza| {
                        let calp = crate::terreno::calpestio_segmento(
                            x,
                            z,
                            [cx - isolato / 2.0, cz],
                            [cx + isolato / 2.0, cz],
                            0.75,
                            952,
                        )
                        .max(crate::terreno::calpestio_segmento(
                            x,
                            z,
                            [cx, cz - isolato / 2.0],
                            [cx, cz + isolato / 2.0],
                            0.75,
                            953,
                        ));
                        crate::terreno::colore_suolo(x, z, h, pendenza, calp, -5.0, stagione, 954)
                    },
                    None,
                );
                let c = b.piano();
                c.scatola(
                    [cx, 0.10, cz],
                    [isolato, 0.04, 1.2],
                    [0.72, 0.68, 0.60],
                    0.0,
                );
                c.scatola(
                    [cx, 0.10, cz],
                    [1.2, 0.04, isolato],
                    [0.72, 0.68, 0.60],
                    0.0,
                );
                for (dx, dz) in [
                    (-2.4, -2.4),
                    (2.4, -2.4),
                    (-2.4, 2.4),
                    (2.4, 2.4),
                    (0.0, -2.6),
                ] {
                    albero(
                        &mut b,
                        [cx + dx, 0.08, cz + dz],
                        0.85,
                        (ix * 10 + iz) as u32,
                        stagione,
                    );
                }
                {
                    use crate::vegetazione::{aiuola, Opzioni};
                    aiuola(b.piano(), [cx - 2.5, 0.10, cz], 0.95, &{
                        let mut op = Opzioni::nuova(71, 1.0);
                        op.stagione = stagione;
                        op
                    });
                    aiuola(b.piano(), [cx + 2.5, 0.10, cz], 0.95, &{
                        let mut op = Opzioni::nuova(72, 1.0);
                        op.stagione = stagione;
                        op
                    });
                    aiuola(b.piano(), [cx, 0.10, cz - 2.5], 0.8, &{
                        let mut op = Opzioni::nuova(73, 1.0);
                        op.stagione = stagione;
                        op
                    });
                }
                for (i, (dx, dz)) in [(-3.2, 0.8), (3.2, -0.8), (-0.8, 3.2), (0.8, -3.2)]
                    .into_iter()
                    .enumerate()
                {
                    cespuglio(
                        &mut b,
                        [cx + dx, 0.10, cz + dz],
                        0.85,
                        74 + i as u32,
                        stagione,
                    );
                }
                // fontana con vasca d'acqua riflettente e getto emissivo leggero
                {
                    let c = b.piano();
                    c.cilindro([cx, 0.32, cz], 1.55, 1.65, 0.5, [0.58, 0.56, 0.52]);
                    c.cilindro([cx, 0.85, cz], 0.16, 0.22, 0.9, [0.52, 0.50, 0.47]);
                    c.cilindro([cx, 1.38, cz], 0.62, 0.45, 0.22, [0.58, 0.56, 0.52]);
                    c.emissivo_corrente = 0.35;
                    c.sfera([cx, 1.62, cz], 0.20, [0.75, 0.88, 1.0], 1.25);
                    c.emissivo_corrente = 0.0;
                    // panchine
                    for (dx, dz) in [(-2.2, 0.0), (2.2, 0.0), (0.0, 2.2)] {
                        c.scatola(
                            [cx + dx, 0.38, cz + dz],
                            [1.5, 0.09, 0.45],
                            [0.45, 0.32, 0.18],
                            0.0,
                        );
                        c.scatola(
                            [cx + dx, 0.18, cz + dz],
                            [1.4, 0.36, 0.10],
                            [0.30, 0.30, 0.32],
                            0.0,
                        );
                    }
                }
                {
                    let c = b.m(Materiale::Acqua);
                    c.riflesso_corrente = 1.0;
                    c.cilindro([cx, 0.52, cz], 1.42, 1.42, 0.06, [0.16, 0.42, 0.62]);
                    c.riflesso_corrente = 0.0;
                }
                continue;
            }
            // marciapiede dell'isolato
            {
                let c = b.piano();
                c.scatola(
                    [cx, 0.05, cz],
                    [isolato + 0.5, 0.12, isolato + 0.5],
                    [0.62, 0.62, 0.60],
                    0.0,
                );
            }
            // 1 palazzo grande o 4 piccoli, sempre allineati alla griglia
            let scelta = hash2(ix, iz, 96);
            let centro_dist = ((ix * ix + iz * iz) as f32).sqrt();
            if scelta > 0.45 {
                let altezza = (7.5 - centro_dist * 1.4 + hash2(ix, iz, 97) * 2.8).max(3.0);
                let tinta_v = 0.82 + hash2(ix, iz, 98) * 0.30;
                palazzo(
                    &mut b,
                    [cx, cz],
                    isolato - 1.2,
                    altezza,
                    [tinta_v, tinta_v * 0.97, tinta_v * 0.92],
                );
            } else {
                for (dx, dz) in [(-1.95, -1.95), (1.95, -1.95), (-1.95, 1.95), (1.95, 1.95)] {
                    let altezza = (5.2 - centro_dist * 1.0
                        + hash2(ix * 3 + dx as i32, iz * 3 + dz as i32, 99) * 2.4)
                        .max(2.4);
                    let tinta_v = 0.80 + hash2(ix + dx as i32, iz + dz as i32, 100) * 0.32;
                    palazzo(
                        &mut b,
                        [cx + dx, cz + dz],
                        3.3,
                        altezza,
                        [tinta_v, tinta_v * 0.96, tinta_v * 0.90],
                    );
                }
            }
        }
    }

    // Lampioni e alberi lungo le strade principali
    for i in -2..=2 {
        let t = i as f32 * 5.5;
        for (x, z) in [
            (t, 5.5 + 1.9),
            (t, -5.5 - 1.9),
            (5.5 + 1.9, t),
            (-5.5 - 1.9, t),
        ] {
            let c = b.piano();
            c.cilindro([x, 1.5, z], 0.06, 0.05, 3.0, [0.25, 0.25, 0.28]);
            c.emissivo_corrente = 1.2;
            c.sfera([x, 3.1, z], 0.17, [2.2, 1.9, 1.2], 1.0);
            c.emissivo_corrente = 0.0;
        }
        albero(
            &mut b,
            [t + 2.7, 0.0, 5.5 - 2.1],
            0.8,
            (20 + i) as u32,
            stagione,
        );
        albero(
            &mut b,
            [5.5 - 2.1, 0.0, t + 2.7],
            0.8,
            (30 + i) as u32,
            stagione,
        );
    }

    // Attraversamenti pedonali zebrati agli incroci principali + tombini
    {
        let c = b.piano();
        for (cx, cz) in [(5.5, 5.5), (-5.5, 5.5), (5.5, -5.5), (-5.5, -5.5)] {
            for i in 0..5 {
                let o = -1.2 + i as f32 * 0.6;
                c.scatola(
                    [cx + o, 0.035, cz + 2.35],
                    [0.38, 0.02, 1.5],
                    [0.90, 0.90, 0.86],
                    0.0,
                );
                c.scatola(
                    [cx + 2.35, 0.035, cz + o],
                    [1.5, 0.02, 0.38],
                    [0.90, 0.90, 0.86],
                    0.0,
                );
            }
            c.cilindro([cx, 0.035, cz], 0.42, 0.42, 0.03, [0.28, 0.28, 0.30]);
        }
        // cordoli dei marciapiedi lungo la via principale
        for lato in [-1.0f32, 1.0] {
            c.scatola(
                [0.0, 0.07, 5.5 + lato * 1.78],
                [estensione * 2.0, 0.14, 0.16],
                [0.66, 0.66, 0.64],
                0.0,
            );
            c.scatola(
                [5.5 + lato * 1.78, 0.07, 0.0],
                [0.16, 0.14, estensione * 2.0],
                [0.66, 0.66, 0.64],
                0.0,
            );
        }
    }

    pedina(&mut b, [4.6, 0.02, 2.0], [0.62, 0.13, 0.16]);

    b.finisci()
}

pub fn costruisci_preset(
    preset: Preset,
    stagione: crate::vegetazione::Stagione,
) -> Vec<(Materiale, Vec<Vertice>, Vec<u32>)> {
    match preset {
        Preset::Edificio => preset_edificio(stagione),
        Preset::Isola => preset_isola(stagione),
        Preset::Citta => preset_citta(stagione),
    }
}

pub fn costruisci_scena(
    scena: &Scena,
    stagione: crate::vegetazione::Stagione,
) -> Vec<(Materiale, Vec<Vertice>, Vec<u32>)> {
    match scena {
        Scena::Preset(p) => costruisci_preset(*p, stagione),
        Scena::Edificio(p) => crate::edifici::genera(p),
        Scena::Editor {
            stato,
            selezionato,
            pedina_selezionata,
        } => crate::editor::genera_scena_editor(stato, *selezionato, *pedina_selezionata),
        Scena::Composta {
            base,
            pedine,
            pedina_selezionata,
        } => {
            // Base + pedine canoniche fuse per materiale.
            let mut b = ScenaBuilder::default();
            for (materiale, vertici, indici) in costruisci_scena(base, stagione) {
                let c = b.m(materiale);
                let offset = c.vertici.len() as u32;
                c.vertici.extend(vertici);
                c.indici.extend(indici.iter().map(|i| i + offset));
            }
            crate::pedine3d::genera_pedine(
                &mut b,
                pedine,
                crate::pedine3d::ALTEZZA_PIANO,
                *pedina_selezionata,
            );
            b.finisci()
        }
    }
}

// ---------------------------------------------------------------------------
// Vegetazione instanziata: ciuffi d'erba (una draw call, conteggio = LOD)
// ---------------------------------------------------------------------------

#[repr(C)]
#[derive(Clone, Copy, bytemuck::Pod, bytemuck::Zeroable)]
pub struct IstanzaErba {
    pub offset: [f32; 3],
    pub scala: f32,
    pub rotazione: f32,
    pub colore: [f32; 3],
    pub _pad: f32,
}

/// Geometria di un ciuffo d'erba: 7 lame curve affusolate a due
/// segmenti (piega naturale), gradiente buio alla base -> luce in
/// punta, 2 fiorellini con corolla. Una draw call instanziata; il
/// vento piega le lame nel vertex shader per altezza.
pub fn geometria_ciuffo() -> (Vec<Vertice>, Vec<u32>) {
    let mut c = Costruttore::default();
    for k in 0..7 {
        let a = k as f32 / 7.0 * std::f32::consts::TAU + hash2(k, 1, 601) * 0.7;
        let (s, co) = a.sin_cos();
        let r_base = 0.05 + hash2(k, 2, 602) * 0.10;
        let (bx, bz) = (co * r_base, s * r_base);
        let altezza = 0.26 + hash2(k, 3, 603) * 0.20;
        let piega = 0.10 + hash2(k, 4, 604) * 0.16;
        let largh = 0.034 + hash2(k, 5, 605) * 0.022;
        // direzione lama + perpendicolare per la larghezza
        let (dx, dz) = (co, s);
        let (px, pz) = (-s, co);
        let col_basso = [0.15, 0.36, 0.15];
        let col_medio = [0.28, 0.56, 0.22];
        let col_alto = [0.55, 0.80, 0.36];
        let punto = |t: f32, lato: f32| {
            let w = largh * (1.0 - t * 0.85) * lato;
            [
                bx + dx * piega * t * t + px * w,
                altezza * t,
                bz + dz * piega * t * t + pz * w,
            ]
        };
        c.quad_libero(
            [
                punto(0.0, -1.0),
                punto(0.0, 1.0),
                punto(0.55, 1.0),
                punto(0.55, -1.0),
            ],
            [col_basso, col_basso, col_medio, col_medio],
        );
        c.triangolo_colori(
            [punto(0.55, -1.0), punto(0.55, 1.0), punto(1.0, 0.0)],
            [col_medio, col_medio, col_alto],
        );
        // fiorellino su due lame: corolla a rombo + centro
        if k == 1 || k == 4 {
            let cima = punto(1.0, 0.0);
            let col_fiore = if k == 1 {
                [0.96, 0.78, 0.82]
            } else {
                [0.98, 0.85, 0.40]
            };
            c.foglia(
                [cima[0], cima[1] - 0.02, cima[2]],
                [cima[0] + dx * 0.10, cima[1] + 0.07, cima[2] + dz * 0.10],
                0.055,
                col_fiore,
                610 + k as u32,
            );
            c.foglia(
                [cima[0], cima[1] - 0.02, cima[2]],
                [cima[0] - dx * 0.10, cima[1] + 0.07, cima[2] - dz * 0.10],
                0.055,
                col_fiore,
                620 + k as u32,
            );
        }
    }
    (c.vertici, c.indici)
}

pub fn istanze_erba_scena(scena: &Scena) -> Vec<IstanzaErba> {
    match scena {
        Scena::Preset(p) => istanze_erba(*p),
        Scena::Editor { .. } => Vec::new(),
        Scena::Composta { base, .. } => istanze_erba_scena(base),
        Scena::Edificio(p) => {
            if p.tema == crate::edifici::Tema::Cyberpunk {
                return Vec::new();
            }
            let mut out = Vec::new();
            for i in 0..1900 {
                let x = (hash2(i, 21, 121) - 0.5) * 36.0;
                let z = (hash2(i, 22, 122) - 0.5) * 32.0 + 2.0;
                if x.abs() < p.larghezza / 2.0 + 1.2 && z.abs() < p.profondita / 2.0 + 1.2 {
                    continue;
                }
                if value_noise(x * 0.22 + 9.0, z * 0.22 + 9.0, 124) < 0.30 {
                    continue; // macchie naturali, non tappeto uniforme
                }
                let v = hash2(i, 23, 123);
                out.push(IstanzaErba {
                    offset: [x, -0.24, z],
                    scala: 0.62 + v * 0.72,
                    rotazione: v * std::f32::consts::TAU,
                    colore: [0.85 + v * 0.35, 0.95 + v * 0.25, 0.80],
                    _pad: 0.0,
                });
            }
            out
        }
    }
}

/// Istanze deterministiche per preset (massimo; la qualità ne disegna una parte).
pub fn istanze_erba(preset: Preset) -> Vec<IstanzaErba> {
    let mut out = Vec::new();
    let mut aggiungi = |x: f32, y: f32, z: f32, i: i32| {
        let v = hash2(i, 31, 111);
        out.push(IstanzaErba {
            offset: [x, y, z],
            scala: 0.62 + v * 0.72,
            rotazione: v * std::f32::consts::TAU,
            colore: [0.85 + v * 0.35, 0.95 + v * 0.25, 0.80],
            _pad: 0.0,
        });
    };
    match preset {
        Preset::Edificio => {
            for i in 0..2400 {
                let x = (hash2(i, 1, 112) - 0.5) * 34.0;
                let z = (hash2(i, 2, 113) - 0.5) * 30.0 + 1.0;
                if x.abs() < 6.2 && (-6.0..3.6).contains(&z) {
                    continue; // non dentro casa/terrazza
                }
                if value_noise(x * 0.20 + 3.0, z * 0.20 + 3.0, 118) < 0.28 {
                    continue;
                }
                aggiungi(x, -0.26, z, i);
            }
        }
        Preset::Isola => {
            for i in 0..3200 {
                let angolo = hash2(i, 3, 114) * std::f32::consts::TAU;
                let r = 2.0 + hash2(i, 4, 115) * 8.5;
                let (x, z) = (r * angolo.sin(), r * angolo.cos());
                let h = altezza_isola(x, z);
                if (0.18..2.0).contains(&h)
                    && value_noise(x * 0.35 + 5.0, z * 0.35 + 5.0, 119) > 0.26
                {
                    aggiungi(x, h - 0.03, z, i);
                }
            }
        }
        Preset::Citta => {
            // parco (isolato 1,1) fitto + aiuole lungo le vie principali
            for i in 0..1500 {
                let x = 11.0 + (hash2(i, 5, 116) - 0.5) * 7.0;
                let z = 11.0 + (hash2(i, 6, 117) - 0.5) * 7.0;
                if (x - 11.0).abs() < 0.75 || (z - 11.0).abs() < 0.75 {
                    continue; // vialetti del parco
                }
                aggiungi(x, 0.10, z, i);
            }
            for i in 0..700 {
                // strisce d'erba ai bordi delle strade principali
                let t = (hash2(i, 7, 120) - 0.5) * 44.0;
                let lato = if hash2(i, 8, 121) > 0.5 { 1.0 } else { -1.0 };
                if i % 2 == 0 {
                    aggiungi(t, 0.02, 5.5 + lato * 2.05, i + 5000);
                } else {
                    aggiungi(5.5 + lato * 2.05, 0.02, t, i + 5000);
                }
            }
        }
    }
    out
}
