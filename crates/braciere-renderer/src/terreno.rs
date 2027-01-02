//! Terreno con dettaglio vero (richiesta Mauro: «la terra sembra liscia»).
//!
//! Heightfield con micro-rilievi fBm, colore per-vertice miscelato per
//! altezza / pendenza / umidita' (macchie di rumore a piu' scale) /
//! stagione (neve invernale, erba secca autunnale), costa bagnata
//! scura vicino all'acqua, sentieri calpestati e rotaie come strisce
//! di terra battuta, sparsi deterministici: sassi, ghiaia, pozze
//! riflettenti, impronte. Il dettaglio fine (grana, fili, sassolini)
//! lo aggiunge la texture PBR `Materiale::Terreno` (normal detail
//! nello shader, tipo 3: colore vertice x dettaglio).
//!
//! Budget: griglie contenute (isola 110x110, disco 48x72 polare,
//! patch 40x40) e sparsi a basso numero di triangoli; qualita'
//! scalabile esistente (tetto pixel GPU modesta + 5K) invariata.

use crate::materiali::{hash2, value_noise};
use crate::scena::{normalize, Costruttore};
use crate::vegetazione::Stagione;

/// Rumore frattale 3 ottave in [0,1] circa.
pub fn fbm(x: f32, z: f32, seed: u32) -> f32 {
    value_noise(x, z, seed) * 0.55
        + value_noise(x * 2.13 + 17.0, z * 2.13 + 17.0, seed + 1) * 0.30
        + value_noise(x * 4.71 + 41.0, z * 4.71 + 41.0, seed + 2) * 0.15
}

/// Micro-rilievo del suolo: dossi e avvallamenti a due scale.
/// Ampiezza tipica 0.10-0.16 unita' (visibile, non onde).
pub fn micro_rilievo(x: f32, z: f32, seed: u32, ampiezza: f32) -> f32 {
    let dossi = fbm(x * 0.32 + 8.0, z * 0.32 + 8.0, seed) - 0.5;
    let grana = fbm(x * 1.35 + 30.0, z * 1.35 + 30.0, seed + 7) - 0.5;
    (dossi * 1.5 + grana * 0.55) * ampiezza
}

/// Umidita' del suolo in [0,1]: macchie grandi + dettaglio.
pub fn umidita(x: f32, z: f32, seed: u32) -> f32 {
    fbm(x * 0.11 + 55.0, z * 0.11 + 55.0, seed + 21).clamp(0.0, 1.0)
}

fn miscela(a: [f32; 3], b: [f32; 3], t: f32) -> [f32; 3] {
    let t = t.clamp(0.0, 1.0);
    [
        a[0] + (b[0] - a[0]) * t,
        a[1] + (b[1] - a[1]) * t,
        a[2] + (b[2] - a[2]) * t,
    ]
}

fn scala(c: [f32; 3], f: f32) -> [f32; 3] {
    [c[0] * f, c[1] * f, c[2] * f]
}

/// Palette suolo per stagione: (erba umida, erba secca, terra, roccia, sabbia).
fn palette(stagione: Stagione) -> ([f32; 3], [f32; 3], [f32; 3], [f32; 3], [f32; 3]) {
    match stagione {
        Stagione::Primavera => (
            [0.13, 0.38, 0.15],
            [0.34, 0.50, 0.22],
            [0.36, 0.27, 0.18],
            [0.46, 0.44, 0.41],
            [0.84, 0.74, 0.53],
        ),
        Stagione::Estate => (
            [0.15, 0.41, 0.17],
            [0.42, 0.52, 0.24],
            [0.40, 0.30, 0.20],
            [0.48, 0.46, 0.43],
            [0.86, 0.76, 0.55],
        ),
        Stagione::Autunno => (
            [0.30, 0.40, 0.18],
            [0.62, 0.47, 0.20],
            [0.38, 0.26, 0.16],
            [0.45, 0.42, 0.39],
            [0.80, 0.70, 0.50],
        ),
        Stagione::Inverno => (
            [0.30, 0.40, 0.32],
            [0.48, 0.50, 0.42],
            [0.32, 0.26, 0.20],
            [0.44, 0.45, 0.48],
            [0.78, 0.76, 0.68],
        ),
    }
}

/// Colore suolo miscelato: sabbia bassa/costa bagnata, erba per
/// umidita', terra nelle macchie secche e nei calpestii, roccia in
/// pendenza, neve invernale sulle parti piane e alte.
/// `h` altezza, `pendenza` 0=piano 1=verticale, `calpestio` 0..1
/// (sentiero/rotaie), `acqua_y` livello acqua per la costa bagnata.
#[allow(clippy::too_many_arguments)]
pub fn colore_suolo(
    x: f32,
    z: f32,
    h: f32,
    pendenza: f32,
    calpestio: f32,
    acqua_y: f32,
    stagione: Stagione,
    seed: u32,
) -> [f32; 3] {
    let (erba_umida, erba_secca, terra, roccia, sabbia) = palette(stagione);
    let u = umidita(x, z, seed);
    let macchia = fbm(x * 0.55 + 90.0, z * 0.55 + 90.0, seed + 31);
    let grana = fbm(x * 2.6 + 12.0, z * 2.6 + 12.0, seed + 41);

    // Base: erba umida <-> secca per umidita' e macchie.
    let mut c = miscela(
        erba_secca,
        erba_umida,
        (u * 0.75 + macchia * 0.45).clamp(0.0, 1.0),
    );
    // Macchie di terra nuda dove secco e rumoroso.
    let nuda = ((macchia - 0.62) * 2.6).clamp(0.0, 1.0) * (1.0 - u * 0.7);
    c = miscela(c, terra, nuda * 0.75);
    // Sabbia vicino e sotto il livello acqua; fascia bagnata scura.
    let sopra = h - acqua_y;
    if sopra < 0.36 {
        c = miscela(sabbia, c, ((sopra - 0.04) / 0.32).clamp(0.0, 1.0));
    }
    if sopra < 0.16 {
        let bagnato = ((0.16 - sopra) / 0.16).clamp(0.0, 1.0);
        c = miscela(c, scala(sabbia, 0.52), bagnato * 0.85);
    }
    // Roccia in pendenza (con striature per altezza).
    let roccioso = ((pendenza - 0.28) * 2.4).clamp(0.0, 1.0);
    let stria = 0.88 + ((h * 2.7).sin() * 0.5 + 0.5) * 0.20;
    c = miscela(c, scala(roccia, stria), roccioso);
    // Cime chiare.
    if h > 2.6 {
        c = miscela(
            c,
            [0.86, 0.88, 0.92],
            ((h - 2.6) / 1.2).clamp(0.0, 1.0) * (1.0 - roccioso * 0.4),
        );
    }
    // Calpestio: terra battuta chiara al centro, bordi scuri umidi.
    if calpestio > 0.01 {
        let battuta = miscela(terra, [0.58, 0.48, 0.34], 0.55);
        c = miscela(c, battuta, calpestio * 0.92);
    }
    // Neve invernale: parti piane, macchie, niente su calpestio/roccia ripida.
    if stagione == Stagione::Inverno {
        let neve = ((macchia - 0.34) * 1.9).clamp(0.0, 1.0)
            * (1.0 - pendenza * 1.5).clamp(0.0, 1.0)
            * (1.0 - calpestio * 0.85);
        c = miscela(c, [0.90, 0.92, 0.96], neve * 0.92);
    }
    // Variazione fine a macchie (mai tinta piatta).
    scala(c, 0.86 + grana * 0.30)
}

/// Distanza punto-segmento in pianta (per sentieri/rotaie).
pub fn distanza_segmento(x: f32, z: f32, a: [f32; 2], b: [f32; 2]) -> f32 {
    let (dx, dz) = (b[0] - a[0], b[1] - a[1]);
    let l2 = (dx * dx + dz * dz).max(1e-6);
    let t = (((x - a[0]) * dx + (z - a[1]) * dz) / l2).clamp(0.0, 1.0);
    let (px, pz) = (a[0] + dx * t, a[1] + dz * t);
    ((x - px).powi(2) + (z - pz).powi(2)).sqrt()
}

/// Calpestio 0..1 attorno a un segmento (sentiero), bordo morbido
/// e irregolare da rumore.
pub fn calpestio_segmento(
    x: f32,
    z: f32,
    a: [f32; 2],
    b: [f32; 2],
    larghezza: f32,
    seed: u32,
) -> f32 {
    let d = distanza_segmento(x, z, a, b);
    let irregolare = larghezza * (0.82 + fbm(x * 0.9, z * 0.9, seed + 51) * 0.45);
    (1.0 - (d / irregolare.max(0.05))).clamp(0.0, 1.0).powf(1.4)
}

/// Heightfield cartesiano dettagliato nel costruttore Terreno.
/// `altezza(x,z)` e `colore(x,z,h,pendenza)` definiscono la forma;
/// UV in coordinate mondo (dettaglio PBR tileabile ogni ~1.6 unita').
pub fn heightfield<H, C>(
    c: &mut Costruttore,
    centro: [f32; 2],
    estensione: f32,
    n: i32,
    altezza: H,
    colore: C,
    salta_sotto: Option<f32>,
) where
    H: Fn(f32, f32) -> f32,
    C: Fn(f32, f32, f32, f32) -> [f32; 3],
{
    let passo = estensione * 2.0 / n as f32;
    let punto = |ix: i32, iz: i32| {
        let x = centro[0] - estensione + ix as f32 * passo;
        let z = centro[1] - estensione + iz as f32 * passo;
        let h = altezza(x, z);
        let e = passo * 0.9;
        let dx = altezza(x + e, z) - altezza(x - e, z);
        let dz = altezza(x, z + e) - altezza(x, z - e);
        let normale = normalize([-dx / (2.0 * e), 1.0, -dz / (2.0 * e)]);
        let pendenza = (1.0 - normale[1]).clamp(0.0, 1.0);
        ([x, h, z], normale, colore(x, z, h, pendenza))
    };
    for iz in 0..n {
        for ix in 0..n {
            let p00 = punto(ix, iz);
            let p10 = punto(ix + 1, iz);
            let p11 = punto(ix + 1, iz + 1);
            let p01 = punto(ix, iz + 1);
            if let Some(soglia) = salta_sotto {
                if p00.0[1] < soglia && p10.0[1] < soglia && p11.0[1] < soglia && p01.0[1] < soglia
                {
                    continue;
                }
            }
            c.quad_terreno([p00, p10, p11, p01]);
        }
    }
}

/// Disco di terreno polare con micro-rilievi (sfondo preset):
/// piatto entro `raggio_piatto` (edifici/citta'), dossi oltre,
/// colore a macchie con foschia verso l'orizzonte.
#[allow(clippy::too_many_arguments)]
pub fn disco_terreno(
    c: &mut Costruttore,
    y: f32,
    raggio: f32,
    raggio_piatto: f32,
    stagione: Stagione,
    seed: u32,
) {
    let anelli = 44u32;
    let seg = 72u32;
    let altezza = |x: f32, z: f32| {
        let r = (x * x + z * z).sqrt();
        let fattore = ((r - raggio_piatto) / 14.0).clamp(0.0, 1.0);
        // Dossi lontani piu' alti (colline morbide), micro vicino.
        y + micro_rilievo(x, z, seed, 0.34) * fattore
            + (fbm(x * 0.045 + 4.0, z * 0.045 + 4.0, seed + 61) - 0.42)
                * 3.2
                * ((r - raggio_piatto - 10.0) / 45.0).clamp(0.0, 1.0)
    };
    let punto = |r: f32, t: f32| {
        let (x, z) = (r * t.sin(), r * t.cos());
        let h = altezza(x, z);
        let e = 0.8;
        let dx = altezza(x + e, z) - altezza(x - e, z);
        let dz = altezza(x, z + e) - altezza(x, z - e);
        let normale = normalize([-dx / (2.0 * e), 1.0, -dz / (2.0 * e)]);
        let pendenza = (1.0 - normale[1]).clamp(0.0, 1.0);
        let mut col = colore_suolo(x, z, h, pendenza, 0.0, y - 2.0, stagione, seed);
        let nebbia = (r / raggio).powi(3) * 0.45;
        col = miscela(col, [0.72, 0.78, 0.84], nebbia);
        ([x, h, z], normale, col)
    };
    for a in 0..anelli {
        // Anelli fitti vicino, radi lontano.
        let f0 = (a as f32 / anelli as f32).powf(1.55);
        let f1 = ((a + 1) as f32 / anelli as f32).powf(1.55);
        let (r0, r1) = (raggio * f0, raggio * f1);
        for s in 0..seg {
            let t0 = s as f32 / seg as f32 * std::f32::consts::TAU;
            let t1 = (s + 1) as f32 / seg as f32 * std::f32::consts::TAU;
            c.quad_terreno([punto(r0, t0), punto(r0, t1), punto(r1, t1), punto(r1, t0)]);
        }
    }
}

/// Sparsi deterministici sul suolo: sassi e ghiaia (piccole rocce
/// schiacciate), chiazze di terra. `suolo(x,z) -> Option<h>` decide
/// dove posare (None = salta: acqua, strade, edifici).
pub fn sparsi_sassi<H: Fn(f32, f32) -> Option<f32>>(
    c: &mut Costruttore,
    centro: [f32; 2],
    raggio: f32,
    quanti: i32,
    seed: u32,
    suolo: H,
) {
    for i in 0..quanti {
        let angolo = hash2(i, 1, seed) * std::f32::consts::TAU;
        let r = raggio * hash2(i, 2, seed).sqrt();
        let (x, z) = (centro[0] + r * angolo.sin(), centro[1] + r * angolo.cos());
        let Some(h) = suolo(x, z) else { continue };
        let grande = hash2(i, 3, seed);
        if grande > 0.86 {
            // Sasso vero con muschio.
            let s = 0.14 + grande * 0.22;
            c.roccia_muschio(
                [x, h + s * 0.25, z],
                [s, s * 0.62, s * 0.85],
                [0.50, 0.48, 0.45],
                [0.26, 0.46, 0.24],
                seed + i as u32,
            );
        } else {
            // Ghiaia: disco irregolare chiaro + sassolino.
            let g = 0.10 + hash2(i, 4, seed) * 0.20;
            c.disco_piatto([x, h + 0.015, z], g, [0.58, 0.54, 0.46], seed + i as u32);
            if hash2(i, 5, seed) > 0.55 {
                c.sfera([x, h + 0.03, z], g * 0.42, [0.55, 0.52, 0.48], 0.55);
            }
        }
    }
}

/// Pozza d'acqua: disco irregolare scuro riflettente (riflesso
/// planare esistente) con bordo di terra bagnata.
pub fn pozza(c: &mut Costruttore, centro: [f32; 3], raggio: f32, seed: u32) {
    c.disco_piatto(
        [centro[0], centro[1] + 0.012, centro[2]],
        raggio * 1.35,
        [0.30, 0.24, 0.17],
        seed,
    );
    c.riflesso_corrente = 0.85;
    c.disco_piatto(
        [centro[0], centro[1] + 0.025, centro[2]],
        raggio,
        [0.16, 0.30, 0.42],
        seed + 1,
    );
    c.riflesso_corrente = 0.0;
}

/// Impronte lungo un segmento: coppie alternate di ovali scuri
/// schiacciati (disco piatto piccolo, tinta terra umida).
pub fn impronte(c: &mut Costruttore, a: [f32; 3], b: [f32; 3], seed: u32) {
    let (dx, dz) = (b[0] - a[0], b[2] - a[2]);
    let lunghezza = (dx * dx + dz * dz).sqrt();
    if lunghezza < 0.5 {
        return;
    }
    let (ux, uz) = (dx / lunghezza, dz / lunghezza);
    let passi = (lunghezza / 0.55) as i32;
    for i in 0..passi {
        let t = (i as f32 + 0.5) / passi as f32;
        let lato = if i % 2 == 0 { 0.14 } else { -0.14 };
        let x = a[0] + dx * t - uz * lato;
        let z = a[2] + dz * t + ux * lato;
        let y = a[1] + (b[1] - a[1]) * t;
        let f = 0.8 + hash2(i, 9, seed) * 0.4;
        c.disco_piatto(
            [x, y + 0.02, z],
            0.11,
            [0.30 * f, 0.23 * f, 0.16 * f],
            seed + i as u32,
        );
    }
}

#[cfg(test)]
mod test_terreno {
    use super::*;

    #[test]
    fn micro_rilievo_non_piatto_e_contenuto() {
        let mut min = f32::MAX;
        let mut max = f32::MIN;
        for i in 0..200 {
            let h = micro_rilievo(i as f32 * 0.37, i as f32 * 0.53, 7, 0.34);
            min = min.min(h);
            max = max.max(h);
        }
        assert!(max - min > 0.15, "rilievo troppo piatto: {min}..{max}");
        assert!(max.abs() < 0.6 && min.abs() < 0.6);
    }

    #[test]
    fn blending_costa_pendenza_neve() {
        // Costa bagnata piu' scura della sabbia asciutta.
        let asciutta = colore_suolo(3.0, 4.0, 0.20, 0.0, 0.0, 0.0, Stagione::Estate, 5);
        let bagnata = colore_suolo(3.0, 4.0, 0.02, 0.0, 0.0, 0.0, Stagione::Estate, 5);
        let lum = |c: [f32; 3]| c[0] + c[1] + c[2];
        assert!(lum(bagnata) < lum(asciutta));
        // Pendenza -> roccia grigia (canali vicini).
        let roccia = colore_suolo(1.0, 1.0, 1.6, 0.9, 0.0, -5.0, Stagione::Estate, 5);
        assert!((roccia[0] - roccia[2]).abs() < 0.12);
        // Inverno piano -> neve chiara da qualche parte.
        let mut neve = false;
        for i in 0..60 {
            let c = colore_suolo(
                i as f32 * 0.8,
                i as f32 * 1.1,
                0.8,
                0.0,
                0.0,
                -5.0,
                Stagione::Inverno,
                5,
            );
            if lum(c) > 2.2 {
                neve = true;
            }
        }
        assert!(neve);
        // Calpestio -> terra battuta (rosso > verde).
        let sentiero = colore_suolo(0.0, 0.0, 0.8, 0.0, 1.0, -5.0, Stagione::Estate, 5);
        assert!(sentiero[0] > sentiero[1]);
    }

    #[test]
    fn calpestio_segmento_decade() {
        let centro = calpestio_segmento(0.0, 0.0, [-3.0, 0.0], [3.0, 0.0], 0.6, 3);
        let lontano = calpestio_segmento(0.0, 4.0, [-3.0, 0.0], [3.0, 0.0], 0.6, 3);
        assert!(centro > 0.7);
        assert_eq!(lontano, 0.0);
    }
}
