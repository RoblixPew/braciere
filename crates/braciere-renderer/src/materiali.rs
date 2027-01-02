//! Texture procedurali generate in Rust (256x256 RGBA, deterministiche).
//! Muro: pietra / legno / mattoni. Tetto: tegole / ardesia / paglia.
//! Facciata: palazzi della mini-citta' con finestre accese/spente.

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum TextureMuro {
    Pietra,
    Legno,
    Mattoni,
}

impl TextureMuro {
    pub fn nome(self) -> &'static str {
        match self {
            TextureMuro::Pietra => "Pietra",
            TextureMuro::Legno => "Legno",
            TextureMuro::Mattoni => "Mattoni",
        }
    }
    pub fn indice(self) -> usize {
        match self {
            TextureMuro::Pietra => 0,
            TextureMuro::Legno => 1,
            TextureMuro::Mattoni => 2,
        }
    }
    pub fn da_nome(s: &str) -> Option<Self> {
        match s.to_ascii_lowercase().as_str() {
            "pietra" => Some(TextureMuro::Pietra),
            "legno" => Some(TextureMuro::Legno),
            "mattoni" => Some(TextureMuro::Mattoni),
            _ => None,
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum TextureTetto {
    Tegole,
    Ardesia,
    Paglia,
}

impl TextureTetto {
    pub fn nome(self) -> &'static str {
        match self {
            TextureTetto::Tegole => "Tegole",
            TextureTetto::Ardesia => "Ardesia",
            TextureTetto::Paglia => "Paglia",
        }
    }
    /// Indice nel vettore dei bind group (dopo le 3 texture muro).
    pub fn indice(self) -> usize {
        match self {
            TextureTetto::Tegole => 3,
            TextureTetto::Ardesia => 4,
            TextureTetto::Paglia => 5,
        }
    }
    pub fn da_nome(s: &str) -> Option<Self> {
        match s.to_ascii_lowercase().as_str() {
            "tegole" => Some(TextureTetto::Tegole),
            "ardesia" => Some(TextureTetto::Ardesia),
            "paglia" => Some(TextureTetto::Paglia),
            _ => None,
        }
    }
}

/// Indice bind group della facciata palazzi.
pub const INDICE_FACCIATA: usize = 6;

pub const TEX_SIZE: u32 = 256;

/// Hash deterministico 2D -> [0,1).
pub fn hash2(x: i32, y: i32, seed: u32) -> f32 {
    let mut h = (x as u32)
        .wrapping_mul(374_761_393)
        .wrapping_add((y as u32).wrapping_mul(668_265_263))
        .wrapping_add(seed.wrapping_mul(2_246_822_519));
    h = (h ^ (h >> 13)).wrapping_mul(1_274_126_177);
    ((h ^ (h >> 16)) & 0xffff) as f32 / 65_535.0
}

/// Value noise bilineare con smoothstep.
pub fn value_noise(x: f32, y: f32, seed: u32) -> f32 {
    let xi = x.floor() as i32;
    let yi = y.floor() as i32;
    let xf = x - xi as f32;
    let yf = y - yi as f32;
    let u = xf * xf * (3.0 - 2.0 * xf);
    let v = yf * yf * (3.0 - 2.0 * yf);
    let a = hash2(xi, yi, seed);
    let b = hash2(xi + 1, yi, seed);
    let c = hash2(xi, yi + 1, seed);
    let d = hash2(xi + 1, yi + 1, seed);
    a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v
}

fn clamp255(v: f32) -> u8 {
    (v.clamp(0.0, 1.0) * 255.0) as u8
}

fn genera<F: Fn(i32, i32) -> (f32, f32, f32)>(f: F) -> Vec<u8> {
    let n = TEX_SIZE as i32;
    let mut px = vec![0u8; (TEX_SIZE * TEX_SIZE * 4) as usize];
    for y in 0..n {
        for x in 0..n {
            let (r, g, b) = f(x, y);
            let i = ((y * n + x) * 4) as usize;
            px[i] = clamp255(r);
            px[i + 1] = clamp255(g);
            px[i + 2] = clamp255(b);
            px[i + 3] = 255;
        }
    }
    px
}

pub fn genera_muro(tipo: TextureMuro) -> Vec<u8> {
    genera(|x, y| match tipo {
        TextureMuro::Pietra => {
            let row = y / 42;
            let off = if row % 2 == 0 { 0 } else { 42 };
            let bx = (x + off).rem_euclid(84);
            let by = y.rem_euclid(42);
            let block_id = hash2((x + off) / 84, row, 11);
            if bx < 3 || by < 3 {
                let m = 0.22 + hash2(x, y, 12) * 0.08;
                (m, m * 0.97, m * 0.92)
            } else {
                let grana = value_noise(x as f32 / 18.0, y as f32 / 18.0, 13) * 0.22
                    + value_noise(x as f32 / 5.0, y as f32 / 5.0, 14) * 0.10
                    + hash2(x, y, 15) * 0.05;
                let base = 0.42 + block_id * 0.16 + grana;
                let luce = if by < 6 {
                    0.10
                } else if by > 36 {
                    -0.10
                } else {
                    0.0
                };
                let v = base + luce;
                (v * 0.96, v * 0.98, v * 1.06)
            }
        }
        TextureMuro::Mattoni => {
            let row = y / 32;
            let off = if row % 2 == 0 { 0 } else { 32 };
            let bx = (x + off).rem_euclid(64);
            let by = y.rem_euclid(32);
            if bx < 4 || by < 4 {
                let m = 0.62 + hash2(x, y, 21) * 0.10;
                (m, m * 0.92, m * 0.78)
            } else {
                let id = hash2((x + off) / 64, row, 22);
                let grana =
                    value_noise(x as f32 / 9.0, y as f32 / 9.0, 23) * 0.16 + hash2(x, y, 24) * 0.06;
                let luce = if by < 7 {
                    0.07
                } else if by > 26 {
                    -0.08
                } else {
                    0.0
                };
                let r = 0.52 + id * 0.20 + grana + luce;
                (r, r * (0.38 + id * 0.10), r * 0.30)
            }
        }
        TextureMuro::Legno => {
            let plank = x / 64;
            let bx = x.rem_euclid(64);
            if bx < 3 {
                let m = 0.16 + hash2(x, y, 31) * 0.05;
                (m, m * 0.7, m * 0.45)
            } else {
                let id = hash2(plank, 0, 32);
                let distorsione = value_noise(x as f32 / 30.0, y as f32 / 60.0, 33) * 14.0;
                let venatura = ((x as f32 + distorsione) * 0.55).sin() * 0.5 + 0.5;
                let venatura = venatura * venatura;
                let grana = hash2(x, y, 34) * 0.04;
                let base = 0.34 + id * 0.14 + venatura * 0.16 + grana;
                (base * 1.25, base * 0.82, base * 0.48)
            }
        }
    })
}

pub fn genera_tetto(tipo: TextureTetto) -> Vec<u8> {
    genera(|x, y| match tipo {
        TextureTetto::Tegole => {
            // File di tegole curve: ombra in basso, luce sulla cresta.
            let row = y / 36;
            let off = if row % 2 == 0 { 0 } else { 18 };
            let bx = (x + off).rem_euclid(36) as f32 / 36.0;
            let by = y.rem_euclid(36) as f32 / 36.0;
            let curva = (bx * std::f32::consts::PI).sin(); // 0 ai bordi, 1 al centro
            let id = hash2((x + off) / 36, row, 41);
            let ombra_fila = if by > 0.82 { 0.55 } else { 1.0 };
            let v = (0.38 + curva * 0.30 + id * 0.12 + hash2(x, y, 42) * 0.05) * ombra_fila;
            (v * 1.35, v * 0.62, v * 0.42)
        }
        TextureTetto::Ardesia => {
            // Scandole di ardesia sfalsate, blu-grigio.
            let row = y / 42;
            let off = if row % 2 == 0 { 0 } else { 32 };
            let bx = (x + off).rem_euclid(64);
            let by = y.rem_euclid(42);
            if bx < 2 || by > 38 {
                (0.10, 0.11, 0.14)
            } else {
                let id = hash2((x + off) / 64, row, 43);
                let v = 0.26
                    + id * 0.14
                    + value_noise(x as f32 / 12.0, y as f32 / 12.0, 44) * 0.10
                    + hash2(x, y, 45) * 0.04;
                (v * 0.85, v * 0.95, v * 1.20)
            }
        }
        TextureTetto::Paglia => {
            // Paglia: fili verticali giallo-marroni, fasce orizzontali.
            let filo = hash2(x / 2, 0, 46) * 0.25 + hash2(x, y / 6, 47) * 0.12;
            let fascia = if y.rem_euclid(64) > 56 { 0.72 } else { 1.0 };
            let v =
                (0.42 + filo + value_noise(x as f32 / 24.0, y as f32 / 24.0, 48) * 0.14) * fascia;
            (v * 1.30, v * 1.02, v * 0.55)
        }
    })
}

pub fn genera_facciata() -> Vec<u8> {
    genera(|x, y| {
        // Griglia finestre 4 colonne x 6 file su intonaco.
        let col = x / 64;
        let row = y / 42;
        let bx = x.rem_euclid(64);
        let by = y.rem_euclid(42);
        let in_finestra = (14..50).contains(&bx) && (8..34).contains(&by);
        if in_finestra {
            let accesa = hash2(col, row, 51) > 0.45;
            let bordo = bx < 17 || bx > 46 || by < 11 || by > 30;
            if bordo {
                (0.28, 0.27, 0.26) // telaio
            } else if accesa {
                let v = 0.92 + hash2(x, y, 52) * 0.08;
                (v, v * 0.78, v * 0.45) // luce calda
            } else {
                let v = 0.16 + value_noise(x as f32 / 16.0, y as f32 / 16.0, 53) * 0.14;
                (v * 0.8, v, v * 1.35) // vetro scuro azzurrato
            }
        } else {
            let v = 0.58
                + value_noise(x as f32 / 20.0, y as f32 / 20.0, 54) * 0.12
                + hash2(x, y, 55) * 0.03;
            (v, v * 0.95, v * 0.86)
        }
    })
}

// ---------------------------------------------------------------------------
// PBR: set completo albedo / normale / ORM (AO, roughness, metalness) /
// emissiva, derivato proceduralmente in Rust da ogni texture base.
// ---------------------------------------------------------------------------

/// Parametri PBR di un materiale (uniform per-gruppo nel renderer).
#[derive(Clone, Copy, Debug)]
pub struct ParametriPbr {
    pub roughness: f32,
    pub metalness: f32,
    pub emissive_intensita: f32,
    /// 0 = superficie normale, 1 = acqua (onde animate), 2 = non illuminato (cielo).
    pub tipo: f32,
}

pub struct SetPbr {
    pub albedo: Vec<u8>,
    pub normale: Vec<u8>,
    /// R = ambient occlusion, G = roughness, B = metalness.
    pub orm: Vec<u8>,
    pub emissiva: Vec<u8>,
    pub parametri: ParametriPbr,
}

fn luminanza(px: &[u8], x: i32, y: i32) -> f32 {
    let n = TEX_SIZE as i32;
    let (x, y) = (x.rem_euclid(n), y.rem_euclid(n));
    let i = ((y * n + x) * 4) as usize;
    (px[i] as f32 * 0.2126 + px[i + 1] as f32 * 0.7152 + px[i + 2] as f32 * 0.0722) / 255.0
}

/// Normale tangente da heightmap = luminanza albedo (Sobel, tileabile).
fn normale_da_albedo(albedo: &[u8], forza: f32) -> Vec<u8> {
    let n = TEX_SIZE as i32;
    let mut out = vec![0u8; albedo.len()];
    for y in 0..n {
        for x in 0..n {
            let dx = (luminanza(albedo, x + 1, y) - luminanza(albedo, x - 1, y)) * forza;
            let dy = (luminanza(albedo, x, y + 1) - luminanza(albedo, x, y - 1)) * forza;
            let inv = 1.0 / (dx * dx + dy * dy + 1.0).sqrt();
            let i = ((y * n + x) * 4) as usize;
            out[i] = clamp255((-dx * inv) * 0.5 + 0.5);
            out[i + 1] = clamp255((dy * inv) * 0.5 + 0.5);
            out[i + 2] = clamp255(inv * 0.5 + 0.5);
            out[i + 3] = 255;
        }
    }
    out
}

fn orm_da_albedo(albedo: &[u8], roughness_base: f32, metalness: f32, variazione: f32) -> Vec<u8> {
    let n = TEX_SIZE as i32;
    let mut out = vec![0u8; albedo.len()];
    for y in 0..n {
        for x in 0..n {
            let lum = luminanza(albedo, x, y);
            let ao = (0.55 + lum * 0.65).clamp(0.0, 1.0);
            let rough = (roughness_base + (0.5 - lum) * variazione).clamp(0.03, 1.0);
            let i = ((y * n + x) * 4) as usize;
            out[i] = clamp255(ao);
            out[i + 1] = clamp255(rough);
            out[i + 2] = clamp255(metalness);
            out[i + 3] = 255;
        }
    }
    out
}

fn emissiva_vuota() -> Vec<u8> {
    let mut v = vec![0u8; (TEX_SIZE * TEX_SIZE * 4) as usize];
    for px in v.chunks_exact_mut(4) {
        px[3] = 255;
    }
    v
}

/// Emissiva facciata: solo le finestre accese (calde e luminose) emettono.
fn emissiva_facciata(albedo: &[u8]) -> Vec<u8> {
    let mut out = emissiva_vuota();
    for (i, px) in albedo.chunks_exact(4).enumerate() {
        let (r, g, b) = (px[0] as f32, px[1] as f32, px[2] as f32);
        if r > 200.0 && g > 140.0 && r > b * 1.6 {
            let o = i * 4;
            out[o] = px[0];
            out[o + 1] = px[1];
            out[o + 2] = px[2];
        }
    }
    out
}

fn set_da_albedo(
    albedo: Vec<u8>,
    p: ParametriPbr,
    forza_normale: f32,
    emissiva: Vec<u8>,
) -> SetPbr {
    let normale = normale_da_albedo(&albedo, forza_normale);
    let orm = orm_da_albedo(&albedo, p.roughness, p.metalness, 0.35);
    SetPbr {
        albedo,
        normale,
        orm,
        emissiva,
        parametri: p,
    }
}

/// Dettaglio suolo tileabile (neutro, moltiplica il colore vertice):
/// grana di terra, fili d'erba scuri/chiari, sassolini, macchie.
pub fn genera_dettaglio_terreno() -> Vec<u8> {
    genera(|x, y| {
        let (fx, fy) = (x as f32, y as f32);
        // Macchie larghe + grana fine (tileabile via wrap dei semi:
        // value_noise non e' periodico, ma a 256px con queste scale
        // la cucitura e' mascherata dalla grana; dichiarato).
        let macchia = value_noise(fx / 46.0, fy / 46.0, 601) * 0.16
            + value_noise(fx / 13.0, fy / 13.0, 602) * 0.13;
        let grana = hash2(x, y, 603) * 0.13 + hash2(x / 2, y / 2, 604) * 0.09;
        // Fili d'erba: tratti verticali corti sfalsati.
        let filo = if hash2(x, y / 7, 605) > 0.86 {
            0.16
        } else if hash2(x, y / 5, 606) > 0.90 {
            -0.13
        } else {
            0.0
        };
        // Sassolini: punti chiari con ombra sotto.
        let sasso = if hash2(x / 3, y / 3, 607) > 0.965 {
            0.22
        } else if hash2(x / 3, (y + 3) / 3, 607) > 0.965 {
            -0.16
        } else {
            0.0
        };
        let v = (0.72 + macchia + grana + filo + sasso).clamp(0.40, 1.05);
        // Leggera tinta: verde nei fili, calda nella grana.
        (v * (0.96 + filo * 0.2), v, v * (0.94 - filo * 0.25))
    })
}

/// Set PBR di tutti i materiali, stesso ordine dei bind group storici:
/// muro pietra/legno/mattoni, tetto tegole/ardesia/paglia, facciata,
/// poi piano (colore vertice), acqua, cielo.
pub fn tutti_i_set_pbr() -> Vec<SetPbr> {
    let p = |roughness, metalness, emissive_intensita, tipo| ParametriPbr {
        roughness,
        metalness,
        emissive_intensita,
        tipo,
    };
    let bianco = genera(|_, _| (1.0, 1.0, 1.0));
    vec![
        set_da_albedo(
            genera_muro(TextureMuro::Pietra),
            p(0.92, 0.0, 0.0, 0.0),
            2.2,
            emissiva_vuota(),
        ),
        set_da_albedo(
            genera_muro(TextureMuro::Legno),
            p(0.78, 0.0, 0.0, 0.0),
            1.6,
            emissiva_vuota(),
        ),
        set_da_albedo(
            genera_muro(TextureMuro::Mattoni),
            p(0.88, 0.0, 0.0, 0.0),
            2.0,
            emissiva_vuota(),
        ),
        set_da_albedo(
            genera_tetto(TextureTetto::Tegole),
            p(0.82, 0.0, 0.0, 0.0),
            2.4,
            emissiva_vuota(),
        ),
        set_da_albedo(
            genera_tetto(TextureTetto::Ardesia),
            p(0.55, 0.05, 0.0, 0.0),
            1.8,
            emissiva_vuota(),
        ),
        set_da_albedo(
            genera_tetto(TextureTetto::Paglia),
            p(0.95, 0.0, 0.0, 0.0),
            2.8,
            emissiva_vuota(),
        ),
        {
            let albedo = genera_facciata();
            let emissiva = emissiva_facciata(&albedo);
            set_da_albedo(albedo, p(0.70, 0.0, 1.6, 0.0), 1.2, emissiva)
        },
        // Piano: albedo bianco, il colore viene dai vertici.
        set_da_albedo(
            bianco.clone(),
            p(0.85, 0.0, 1.0, 0.0),
            0.0,
            emissiva_vuota(),
        ),
        // Acqua: liscia, riflesso planare + onde nello shader.
        set_da_albedo(
            bianco.clone(),
            p(0.08, 0.0, 0.0, 1.0),
            0.0,
            emissiva_vuota(),
        ),
        // Cielo/nuvole/sole: non illuminato, colore vertice = emissivo.
        set_da_albedo(bianco, p(1.0, 0.0, 1.0, 2.0), 0.0, emissiva_vuota()),
        // Terreno (tipo 3): dettaglio neutro x colore vertice,
        // normal detail forte, roughness alta (terra/erba/sabbia).
        set_da_albedo(
            genera_dettaglio_terreno(),
            p(0.96, 0.0, 0.0, 3.0),
            3.2,
            emissiva_vuota(),
        ),
    ]
}

pub const INDICE_PIANO: usize = 7;
pub const INDICE_ACQUA: usize = 8;
pub const INDICE_CIELO: usize = 9;
pub const INDICE_TERRENO: usize = 10;
pub const N_SET_PBR: usize = 11;

/// Import texture utente da pixel RGBA gia' decodificati (browser:
/// ImageBitmap/canvas; nativo: qualunque decoder). Ridimensiona
/// bilinearmente a 256x256 tileabile e deriva le mappe PBR.
pub fn set_pbr_da_rgba(rgba: &[u8], w: usize, h: usize) -> Result<SetPbr, String> {
    if w == 0 || h == 0 || rgba.len() < w * h * 4 {
        return Err("pixel RGBA insufficienti".into());
    }
    let n = TEX_SIZE as usize;
    let mut albedo = vec![0u8; n * n * 4];
    for y in 0..n {
        for x in 0..n {
            let sx = x as f32 / n as f32 * w as f32;
            let sy = y as f32 / n as f32 * h as f32;
            let (x0, y0) = (sx.floor() as usize % w, sy.floor() as usize % h);
            let (x1, y1) = ((x0 + 1) % w, (y0 + 1) % h);
            let (fx, fy) = (sx.fract(), sy.fract());
            for c in 0..3 {
                let campione = |cx: usize, cy: usize| rgba[(cy * w + cx) * 4 + c] as f32;
                let v = campione(x0, y0) * (1.0 - fx) * (1.0 - fy)
                    + campione(x1, y0) * fx * (1.0 - fy)
                    + campione(x0, y1) * (1.0 - fx) * fy
                    + campione(x1, y1) * fx * fy;
                albedo[(y * n + x) * 4 + c] = v.clamp(0.0, 255.0) as u8;
            }
            albedo[(y * n + x) * 4 + 3] = 255;
        }
    }
    Ok(set_da_albedo(
        albedo,
        ParametriPbr {
            roughness: 0.85,
            metalness: 0.0,
            emissive_intensita: 0.0,
            tipo: 0.0,
        },
        2.0,
        emissiva_vuota(),
    ))
}

/// Import texture utente: PNG qualsiasi -> albedo 256x256 tileabile
/// (ridimensionamento bilineare) + mappe PBR derivate. Solo nativo:
/// in WASM la decodifica la fa il browser (`set_pbr_da_rgba`).
#[cfg(not(target_arch = "wasm32"))]
pub fn set_pbr_da_png(path: &std::path::Path) -> Result<SetPbr, String> {
    let file =
        std::fs::File::open(path).map_err(|e| format!("apertura {}: {e}", path.display()))?;
    let decoder = png::Decoder::new(std::io::BufReader::new(file));
    let mut reader = decoder
        .read_info()
        .map_err(|e| format!("PNG non valido: {e}"))?;
    let mut buf = vec![0u8; reader.output_buffer_size()];
    let info = reader
        .next_frame(&mut buf)
        .map_err(|e| format!("lettura PNG: {e}"))?;
    let (w, h) = (info.width as usize, info.height as usize);
    let canali = match info.color_type {
        png::ColorType::Rgba => 4,
        png::ColorType::Rgb => 3,
        png::ColorType::Grayscale => 1,
        png::ColorType::GrayscaleAlpha => 2,
        altro => return Err(format!("tipo colore PNG non supportato: {altro:?}")),
    };
    if info.bit_depth != png::BitDepth::Eight {
        return Err("supportati solo PNG a 8 bit per canale".into());
    }
    let n = TEX_SIZE as usize;
    let mut albedo = vec![0u8; n * n * 4];
    for y in 0..n {
        for x in 0..n {
            let sx = x as f32 / n as f32 * w as f32;
            let sy = y as f32 / n as f32 * h as f32;
            let (x0, y0) = (sx.floor() as usize % w, sy.floor() as usize % h);
            let (x1, y1) = ((x0 + 1) % w, (y0 + 1) % h);
            let (fx, fy) = (sx.fract(), sy.fract());
            let campione = |cx: usize, cy: usize, c: usize| -> f32 {
                let i = (cy * w + cx) * canali;
                match canali {
                    1 => buf[i] as f32,
                    2 => buf[i] as f32,
                    _ => buf[i + c.min(canali - 1)] as f32,
                }
            };
            for c in 0..3 {
                let v = campione(x0, y0, c) * (1.0 - fx) * (1.0 - fy)
                    + campione(x1, y0, c) * fx * (1.0 - fy)
                    + campione(x0, y1, c) * (1.0 - fx) * fy
                    + campione(x1, y1, c) * fx * fy;
                albedo[(y * n + x) * 4 + c] = v.clamp(0.0, 255.0) as u8;
            }
            albedo[(y * n + x) * 4 + 3] = 255;
        }
    }
    Ok(set_da_albedo(
        albedo,
        ParametriPbr {
            roughness: 0.85,
            metalness: 0.0,
            emissive_intensita: 0.0,
            tipo: 0.0,
        },
        2.0,
        emissiva_vuota(),
    ))
}

#[cfg(test)]
mod test_pbr {
    use super::*;

    #[test]
    fn set_pbr_completi() {
        let set = tutti_i_set_pbr();
        assert_eq!(set.len(), N_SET_PBR);
        let atteso = (TEX_SIZE * TEX_SIZE * 4) as usize;
        for s in &set {
            assert_eq!(s.albedo.len(), atteso);
            assert_eq!(s.normale.len(), atteso);
            assert_eq!(s.orm.len(), atteso);
            assert_eq!(s.emissiva.len(), atteso);
        }
        // La facciata ha finestre accese emissive, la pietra no.
        assert!(set[INDICE_FACCIATA].emissiva.iter().any(|&v| v > 200));
        assert!(set[0].emissiva.iter().all(|&v| v == 0 || v == 255));
        // Normali plausibili: componente Z dominante.
        assert!(set[0].normale.chunks_exact(4).all(|px| px[2] > 160));
    }
}
