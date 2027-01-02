//! Renderer wgpu HDR della 5.0: ombre direzionali PCF, PBR (albedo/normale/
//! ORM/emissiva), riflessi planari, emissive+bloom, nebbia volumetrica
//! ray-marched sul depth, color grading con LUT 3D, qualità scalabile.
//!
//! Percorso base senza compute/storage buffer (pavimento WebGL2/WASM
//! dichiarato in docs/architettura-5.0.md): solo vertex/fragment, texture
//! e uniform. Ogni effetto è disattivabile; i preset qualità limitano
//! pixel renderizzati, risoluzione ombre/riflessi/bloom e passi di nebbia
//! per GPU modeste con monitor 5K.

use crate::materiali::{
    self, SetPbr, TextureMuro, TextureTetto, INDICE_ACQUA, INDICE_CIELO, INDICE_FACCIATA,
    INDICE_PIANO, INDICE_TERRENO, N_SET_PBR,
};
use crate::scena::{self, IstanzaErba, Materiale, Scena, Vertice};
use std::sync::Arc;
use wgpu::util::DeviceExt;

pub type Mat4 = [f32; 16];

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Qualita {
    Bassa,
    Media,
    Alta,
    Ultra,
}

impl Qualita {
    pub fn nome(self) -> &'static str {
        match self {
            Qualita::Bassa => "Bassa",
            Qualita::Media => "Media",
            Qualita::Alta => "Alta",
            Qualita::Ultra => "Ultra",
        }
    }
    pub fn da_nome(s: &str) -> Option<Self> {
        match s.to_ascii_lowercase().as_str() {
            "bassa" => Some(Qualita::Bassa),
            "media" => Some(Qualita::Media),
            "alta" => Some(Qualita::Alta),
            "ultra" => Some(Qualita::Ultra),
            _ => None,
        }
    }
    /// (scala render, tetto pixel, lato shadow map, scala riflessi, passi nebbia, frazione erba)
    pub fn parametri(self) -> (f32, f32, u32, f32, u32, f32) {
        match self {
            Qualita::Bassa => (0.60, 1_200_000.0, 1024, 0.25, 8, 0.25),
            Qualita::Media => (0.80, 2_500_000.0, 2048, 0.50, 16, 0.55),
            Qualita::Alta => (1.00, 4_200_000.0, 2048, 0.50, 24, 1.0),
            Qualita::Ultra => (1.25, 8_300_000.0, 4096, 1.00, 32, 1.0),
        }
    }
    /// Dimensione interna di rendering dato il viewport: scala + tetto pixel.
    pub fn dimensione_render(self, w: u32, h: u32) -> (u32, u32) {
        let (scala, tetto, ..) = self.parametri();
        let pixel = (w as f32 * scala) * (h as f32 * scala);
        let fattore = if pixel > tetto {
            (tetto / pixel).sqrt()
        } else {
            1.0
        };
        let s = (scala * fattore).max(0.2);
        (
            ((w as f32 * s) as u32).max(16),
            ((h as f32 * s) as u32).max(16),
        )
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Grading {
    Neutro,
    Cinematico,
    Caldo,
    Freddo,
    Notte,
}

impl Grading {
    pub fn nome(self) -> &'static str {
        match self {
            Grading::Neutro => "Neutro",
            Grading::Cinematico => "Cinematico",
            Grading::Caldo => "Caldo",
            Grading::Freddo => "Freddo",
            Grading::Notte => "Notte",
        }
    }
    pub fn da_nome(s: &str) -> Option<Self> {
        match s.to_ascii_lowercase().as_str() {
            "neutro" => Some(Grading::Neutro),
            "cinematico" => Some(Grading::Cinematico),
            "caldo" => Some(Grading::Caldo),
            "freddo" => Some(Grading::Freddo),
            "notte" => Some(Grading::Notte),
            _ => None,
        }
    }
    pub fn indice(self) -> usize {
        match self {
            Grading::Neutro => 0,
            Grading::Cinematico => 1,
            Grading::Caldo => 2,
            Grading::Freddo => 3,
            Grading::Notte => 4,
        }
    }
    pub const TUTTI: [Grading; 5] = [
        Grading::Neutro,
        Grading::Cinematico,
        Grading::Caldo,
        Grading::Freddo,
        Grading::Notte,
    ];
}

/// LUT 3D 32^3 generata in Rust per ogni preset di grading.
pub fn genera_lut(grading: Grading) -> Vec<u8> {
    let n = 32usize;
    let mut out = vec![0u8; n * n * n * 4];
    for b in 0..n {
        for g in 0..n {
            for r in 0..n {
                let (mut cr, mut cg, mut cb) = (
                    r as f32 / (n - 1) as f32,
                    g as f32 / (n - 1) as f32,
                    b as f32 / (n - 1) as f32,
                );
                match grading {
                    Grading::Neutro => {}
                    Grading::Cinematico => {
                        // teal nelle ombre, arancio nelle luci, contrasto S
                        let lum = 0.2126 * cr + 0.7152 * cg + 0.0722 * cb;
                        let s = |v: f32| v * v * (3.0 - 2.0 * v);
                        cr = s(cr) * 1.04 + (1.0 - lum) * -0.02 + lum * 0.05;
                        cg = s(cg) * 1.0 + (1.0 - lum) * 0.03;
                        cb = s(cb) * 0.94 + (1.0 - lum) * 0.07 - lum * 0.03;
                    }
                    Grading::Caldo => {
                        cr *= 1.10;
                        cg *= 1.02;
                        cb *= 0.86;
                    }
                    Grading::Freddo => {
                        cr *= 0.90;
                        cg *= 0.99;
                        cb *= 1.12;
                    }
                    Grading::Notte => {
                        let lum = 0.2126 * cr + 0.7152 * cg + 0.0722 * cb;
                        cr = lum * 0.45 + cr * 0.25;
                        cg = lum * 0.55 + cg * 0.30;
                        cb = lum * 0.85 + cb * 0.55 + 0.03;
                    }
                }
                let i = ((b * n + g) * n + r) * 4;
                out[i] = (cr.clamp(0.0, 1.0) * 255.0) as u8;
                out[i + 1] = (cg.clamp(0.0, 1.0) * 255.0) as u8;
                out[i + 2] = (cb.clamp(0.0, 1.0) * 255.0) as u8;
                out[i + 3] = 255;
            }
        }
    }
    out
}

#[derive(Clone, Copy)]
pub struct Impostazioni {
    pub qualita: Qualita,
    pub ombre: bool,
    pub pbr: bool,
    pub riflessi: bool,
    pub bloom: bool,
    pub bloom_soglia: f32,
    pub bloom_intensita: f32,
    pub nebbia: bool,
    pub nebbia_densita: f32,
    pub nebbia_colore: [f32; 3],
    pub nebbia_guerra: bool,
    pub nebbia_guerra_raggio: f32,
    pub grading_on: bool,
    pub grading: Grading,
    pub esposizione: f32,
    pub contrasto: f32,
    pub saturazione: f32,
    pub temperatura: f32,
    /// Ora del giorno 0..24 (sole, ambiente, emissive relative).
    pub ora: f32,
    pub tempo: f32,
    /// Stagione vegetazione preset (palette/densita' foglie).
    pub stagione: crate::vegetazione::Stagione,
}

impl Default for Impostazioni {
    fn default() -> Self {
        Impostazioni {
            qualita: Qualita::Alta,
            ombre: true,
            pbr: true,
            riflessi: true,
            bloom: true,
            bloom_soglia: 0.85,
            bloom_intensita: 0.55,
            nebbia: true,
            nebbia_densita: 0.012,
            nebbia_colore: [0.62, 0.70, 0.82],
            nebbia_guerra: false,
            nebbia_guerra_raggio: 9.0,
            grading_on: true,
            grading: Grading::Cinematico,
            esposizione: 1.0,
            contrasto: 1.04,
            saturazione: 1.08,
            temperatura: 0.0,
            ora: 10.5,
            tempo: 0.0,
            stagione: crate::vegetazione::Stagione::Estate,
        }
    }
}

impl Impostazioni {
    pub fn senza_effetti() -> Self {
        Impostazioni {
            qualita: Qualita::Bassa,
            ombre: false,
            pbr: false,
            riflessi: false,
            bloom: false,
            nebbia: false,
            grading_on: false,
            esposizione: 1.0,
            contrasto: 1.0,
            saturazione: 1.0,
            ..Default::default()
        }
    }
    /// Direzione verso il sole, colore luce, intensità, ambiente dall'ora.
    pub fn sole(&self) -> ([f32; 3], [f32; 3], f32, f32) {
        let t = ((self.ora - 6.0) / 12.0).clamp(-0.25, 1.25);
        let angolo = t * std::f32::consts::PI;
        let altezza = angolo.sin();
        let dir = scena::normalize([angolo.cos() * 0.8, altezza.max(0.06), 0.45]);
        let giorno = altezza.clamp(0.0, 1.0);
        let tramonto = (1.0 - altezza.abs()).clamp(0.0, 1.0).powi(2);
        let colore = [1.0, 0.92 - tramonto * 0.35, 0.82 - tramonto * 0.45];
        let intensita = 0.35 + giorno * 2.1 + tramonto * 0.55;
        let ambiente = 0.30 + giorno * 0.42 + tramonto * 0.10;
        (dir, colore, intensita, ambiente)
    }
}

pub struct Vista {
    pub mvp: Mat4,
    pub inv_vp: Mat4,
    pub eye: [f32; 3],
    pub target: [f32; 3],
}

// ---------------------------------------------------------------------------
// Shader scena PBR
// ---------------------------------------------------------------------------

fn shader_scena(instanziato: bool) -> String {
    format!(
        r#"
struct Uniform {{
    mvp: mat4x4<f32>,
    shadow_vp: mat4x4<f32>,
    reflection_vp: mat4x4<f32>,
    luce: vec4<f32>,          // xyz direzione verso il sole, w ambiente
    luce_colore: vec4<f32>,   // rgb colore, w intensita'
    camera: vec4<f32>,        // xyz occhio, w tempo
    opzioni: vec4<f32>,       // ombre, pbr, riflessi, piano riflesso y
    clip: vec4<f32>,          // clip attivo, y minimo, -, -
}};
struct MaterialeU {{
    parametri: vec4<f32>, // roughness, metalness, emissive, tipo
    tinta: vec4<f32>,
}};
@group(0) @binding(0) var<uniform> u: Uniform;
@group(0) @binding(1) var tex_albedo: texture_2d<f32>;
@group(0) @binding(2) var tex_normale: texture_2d<f32>;
@group(0) @binding(3) var tex_orm: texture_2d<f32>;
@group(0) @binding(4) var tex_emissiva: texture_2d<f32>;
@group(0) @binding(5) var samp: sampler;
@group(0) @binding(6) var shadow_map: texture_depth_2d;
@group(0) @binding(7) var shadow_samp: sampler_comparison;
@group(0) @binding(8) var reflection_tex: texture_2d<f32>;
@group(0) @binding(9) var samp_lineare: sampler;
@group(0) @binding(10) var<uniform> mat: MaterialeU;

struct VsIn {{
    @location(0) pos: vec3<f32>,
    @location(1) normale: vec3<f32>,
    @location(2) uv: vec2<f32>,
    @location(3) colore: vec3<f32>,
    @location(4) peso: f32,
    @location(5) emissivo: f32,
    @location(6) riflesso: f32,
    @location(7) alfa: f32,
    {istanza}
}};
struct VsOut {{
    @builtin(position) clip: vec4<f32>,
    @location(0) normale: vec3<f32>,
    @location(1) uv: vec2<f32>,
    @location(2) colore: vec3<f32>,
    @location(3) peso: f32,
    @location(4) mondo: vec3<f32>,
    @location(5) emissivo: f32,
    @location(6) riflesso: f32,
    @location(7) alfa: f32,
}};

@vertex
fn vs_main(in: VsIn) -> VsOut {{
    var pos = in.pos;
    var colore = in.colore;
    {trasforma}
    var out: VsOut;
    out.clip = u.mvp * vec4<f32>(pos, 1.0);
    out.normale = in.normale;
    out.uv = in.uv;
    out.colore = colore;
    out.peso = in.peso;
    out.mondo = pos;
    out.emissivo = in.emissivo;
    out.riflesso = in.riflesso;
    out.alfa = in.alfa;
    return out;
}}

fn distribuzione_ggx(n_dot_h: f32, rough: f32) -> f32 {{
    let a = rough * rough;
    let a2 = a * a;
    let d = n_dot_h * n_dot_h * (a2 - 1.0) + 1.0;
    return a2 / (3.14159265 * d * d);
}}
fn geometria_smith(n_dot_v: f32, n_dot_l: f32, rough: f32) -> f32 {{
    let k = (rough + 1.0) * (rough + 1.0) / 8.0;
    let gv = n_dot_v / (n_dot_v * (1.0 - k) + k);
    let gl = n_dot_l / (n_dot_l * (1.0 - k) + k);
    return gv * gl;
}}
fn fresnel(cos_theta: f32, f0: vec3<f32>) -> vec3<f32> {{
    return f0 + (vec3<f32>(1.0) - f0) * pow(clamp(1.0 - cos_theta, 0.0, 1.0), 5.0);
}}

fn fattore_ombra(mondo: vec3<f32>, n_dot_l: f32) -> f32 {{
    if (u.opzioni.x < 0.5) {{ return 1.0; }}
    let p = u.shadow_vp * vec4<f32>(mondo, 1.0);
    let ndc = p.xyz / p.w;
    let uv = vec2<f32>(ndc.x * 0.5 + 0.5, 0.5 - ndc.y * 0.5);
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0 || ndc.z > 1.0) {{ return 1.0; }}
    let bias = max(0.0016 * (1.0 - n_dot_l), 0.0004);
    var somma = 0.0;
    let texel = 1.0 / f32(textureDimensions(shadow_map).x);
    for (var dy = -1; dy <= 1; dy++) {{
        for (var dx = -1; dx <= 1; dx++) {{
            somma += textureSampleCompare(shadow_map, shadow_samp,
                uv + vec2<f32>(f32(dx), f32(dy)) * texel, ndc.z - bias);
        }}
    }}
    return somma / 9.0;
}}

struct FsOut {{
    @location(0) colore: vec4<f32>,
    @location(1) profondita: f32,
}};

@fragment
fn fs_main(in: VsOut) -> FsOut {{
    if (u.clip.x > 0.5 && in.mondo.y < u.clip.y) {{ discard; }}
    // Fade tetto/piani: dither, niente pipeline trasparente.
    if (in.alfa < 0.01) {{ discard; }}
    if (in.alfa < 0.999) {{
        let soglia = fract(sin(dot(floor(in.clip.xy), vec2<f32>(12.9898, 78.233))) * 43758.5453);
        if (soglia > in.alfa) {{ discard; }}
    }}
    let tipo = mat.parametri.w;
    // Cielo / nuvole / sole: non illuminato
    if (tipo > 1.5 && tipo < 2.5) {{
        // Cielo/nuvole seguono l'ora (ambiente + tinta sole); il sole
        // emissivo (colore > 1.5) resta luminoso per il bloom.
        let lum = dot(in.colore, vec3<f32>(0.333));
        var c = in.colore * (0.10 + u.luce.w * 1.18);
        c *= mix(vec3<f32>(1.0), u.luce_colore.rgb, 0.35);
        if (lum > 1.5) {{ c = in.colore * (0.35 + u.luce.w); }}
        return FsOut(vec4<f32>(c, 1.0), 1.0);
    }}
    let albedo_tex = textureSample(tex_albedo, samp, in.uv).rgb;
    var albedo = mix(in.colore, albedo_tex * mat.tinta.rgb, in.peso);
    // Terreno (tipo 3): blending per-vertice x dettaglio fine PBR.
    if (tipo > 2.5) {{
        albedo = in.colore * albedo_tex * 1.12;
    }}
    let orm = textureSample(tex_orm, samp, in.uv).rgb;
    var rough = clamp(mat.parametri.x * mix(1.0, orm.g / max(mat.parametri.x, 0.05), in.peso), 0.03, 1.0);
    var metal = mat.parametri.y;
    let ao = mix(1.0, orm.r, in.peso);
    var n = normalize(in.normale);
    let v = normalize(u.camera.xyz - in.mondo);

    // Normal mapping con frame cotangente da derivate (niente tangenti vertice)
    if (u.opzioni.y > 0.5 && in.peso > 0.01) {{
        let n_tan = textureSample(tex_normale, samp, in.uv).rgb * 2.0 - 1.0;
        let q0 = dpdx(in.mondo);
        let q1 = dpdy(in.mondo);
        let st0 = dpdx(in.uv);
        let st1 = dpdy(in.uv);
        let det = st0.x * st1.y - st1.x * st0.y;
        if (abs(det) > 1e-8) {{
            let t = normalize((q0 * st1.y - q1 * st0.y) / det);
            let b = normalize(cross(n, t));
            n = normalize(t * n_tan.x + b * n_tan.y + n * n_tan.z);
        }}
    }}
    // Onde animate sull'acqua
    if (tipo > 0.5 && tipo < 1.5) {{
        let t = u.camera.w;
        let onda = sin(in.mondo.x * 1.7 + t * 1.6) * 0.06
                 + sin(in.mondo.z * 2.3 - t * 1.2) * 0.05
                 + sin((in.mondo.x + in.mondo.z) * 0.9 + t * 0.7) * 0.04;
        n = normalize(n + vec3<f32>(onda, 0.0, onda * 0.7));
        albedo = mix(albedo, vec3<f32>(0.03, 0.16, 0.28), 0.55);
        rough = 0.08;
    }}

    let l = normalize(u.luce.xyz);
    let h = normalize(v + l);
    let n_dot_l = max(dot(n, l), 0.0);
    let n_dot_v = max(dot(n, v), 0.001);
    let n_dot_h = max(dot(n, h), 0.0);
    let ombra = fattore_ombra(in.mondo, n_dot_l);

    var colore: vec3<f32>;
    if (u.opzioni.y > 0.5) {{
        // PBR GGX completo
        let f0 = mix(vec3<f32>(0.04), albedo, metal);
        let f = fresnel(max(dot(h, v), 0.0), f0);
        let d = distribuzione_ggx(n_dot_h, rough);
        let g = geometria_smith(n_dot_v, n_dot_l, rough);
        let spec = (d * g * f) / max(4.0 * n_dot_v * n_dot_l, 0.001);
        let kd = (vec3<f32>(1.0) - f) * (1.0 - metal);
        let diretto = (kd * albedo / 3.14159265 + spec) * u.luce_colore.rgb
            * u.luce_colore.w * n_dot_l * ombra;
        let cielo_amb = mix(vec3<f32>(0.32, 0.30, 0.28), vec3<f32>(0.45, 0.58, 0.78), n.y * 0.5 + 0.5);
        let ambiente = albedo * cielo_amb * u.luce.w * ao;
        colore = diretto + ambiente;
    }} else {{
        // Percorso semplice (prima/dopo): diffuso piatto
        let illum = u.luce.w + (1.0 - u.luce.w) * n_dot_l * ombra;
        colore = albedo * illum * (0.55 + 0.45 * u.luce_colore.rgb);
    }}

    // Riflesso planare (acqua, pavimenti lucidi, vasca fontana)
    if (u.opzioni.z > 0.5 && in.riflesso > 0.01) {{
        let p = u.reflection_vp * vec4<f32>(in.mondo, 1.0);
        var uv_r = (p.xy / p.w) * 0.5 + vec2<f32>(0.5);
        uv_r.y = 1.0 - uv_r.y;
        uv_r += n.xz * 0.035; // distorsione da normale/onde
        let bordo = smoothstep(0.0, 0.06, uv_r.x) * smoothstep(1.0, 0.94, uv_r.x)
            * smoothstep(0.0, 0.06, uv_r.y) * smoothstep(1.0, 0.94, uv_r.y);
        if (bordo > 0.001) {{
            let riflesso = textureSample(reflection_tex, samp_lineare, uv_r).rgb;
            let fres = pow(1.0 - n_dot_v, 3.0) * 0.75 + 0.18;
            colore = mix(colore, riflesso, clamp(in.riflesso * fres * bordo, 0.0, 0.92));
        }}
    }}

    // Emissive: texture (finestre facciata) + vertice (vetro, torce, lampioni)
    let emissiva_tex = textureSample(tex_emissiva, samp, in.uv).rgb;
    colore += emissiva_tex * mat.parametri.z;
    colore += in.colore * in.emissivo;
    return FsOut(vec4<f32>(colore, 1.0), in.clip.z);
}}
"#,
        istanza = if instanziato {
            "@location(8) i_offset: vec3<f32>,\n    @location(9) i_scala_rot: vec2<f32>,\n    @location(10) i_colore: vec3<f32>,"
        } else {
            ""
        },
        trasforma = if instanziato {
            // erba instanziata: piega da vento proporzionale all'altezza lama
            "let s = sin(in.i_scala_rot.y); let c = cos(in.i_scala_rot.y);\n    pos = vec3<f32>(pos.x * c - pos.z * s, pos.y, pos.x * s + pos.z * c) * in.i_scala_rot.x + in.i_offset;\n    colore = colore * in.i_colore;\n    let piega = clamp(in.pos.y / 0.5, 0.0, 1.0);\n    let fase = u.camera.w * 1.9 + in.i_offset.x * 0.55 + in.i_offset.z * 0.42;\n    pos.x += sin(fase) * 0.055 * piega * piega;\n    pos.z += cos(fase * 0.83) * 0.04 * piega * piega;"
        } else {
            // vegetazione: peso vento codificato in alfa (1+peso, vedi scena.rs)
            "let peso_vento = clamp(in.alfa - 1.0, 0.0, 1.0);\n    if (peso_vento > 0.001) {\n        let fase = u.camera.w * 1.55 + pos.x * 0.34 + pos.z * 0.27 + pos.y * 0.18;\n        pos.x += sin(fase) * 0.065 * peso_vento;\n        pos.z += cos(fase * 0.87) * 0.045 * peso_vento;\n        pos.y += sin(fase * 1.7) * 0.022 * peso_vento;\n    }"
        }
    )
}

const SHADER_OMBRA: &str = r#"
struct Uniform { mvp: mat4x4<f32> };
@group(0) @binding(0) var<uniform> u: Uniform;
@vertex
fn vs_main(@location(0) pos: vec3<f32>) -> @builtin(position) vec4<f32> {
    return u.mvp * vec4<f32>(pos, 1.0);
}
"#;

const SHADER_POST: &str = r#"
struct PostU {
    inv_vp: mat4x4<f32>,
    camera: vec4<f32>,       // xyz occhio, w tempo
    opzioni: vec4<f32>,      // nebbia, bloom, grading, passi nebbia
    nebbia: vec4<f32>,       // densita', falloff altezza, guerra on, raggio guerra
    colore_nebbia: vec4<f32>,
    grading: vec4<f32>,      // esposizione, contrasto, saturazione, temperatura
    sole: vec4<f32>,         // xyz direzione sole, w bloom intensita'
};
@group(0) @binding(0) var<uniform> u: PostU;
@group(0) @binding(1) var hdr: texture_2d<f32>;
@group(0) @binding(2) var depth_tex: texture_2d<f32>;
@group(0) @binding(3) var bloom_tex: texture_2d<f32>;
@group(0) @binding(4) var lut: texture_3d<f32>;
@group(0) @binding(5) var samp: sampler;

struct VsOut {
    @builtin(position) clip: vec4<f32>,
    @location(0) uv: vec2<f32>,
};
@vertex
fn vs_main(@builtin(vertex_index) i: u32) -> VsOut {
    var out: VsOut;
    let x = f32(i32(i & 1u) * 4 - 1);
    let y = f32(i32(i >> 1u) * 4 - 1);
    out.clip = vec4<f32>(x, y, 0.0, 1.0);
    out.uv = vec2<f32>((x + 1.0) * 0.5, (1.0 - y) * 0.5);
    return out;
}

fn hash3(p: vec3<f32>) -> f32 {
    let q = fract(p * 0.3183099 + vec3<f32>(0.1, 0.17, 0.13));
    let r = q * 17.0;
    return fract(r.x * r.y * r.z * (r.x + r.y + r.z));
}
fn rumore3(p: vec3<f32>) -> f32 {
    let i = floor(p);
    let f = fract(p);
    let s = f * f * (3.0 - 2.0 * f);
    return mix(
        mix(mix(hash3(i), hash3(i + vec3<f32>(1.0, 0.0, 0.0)), s.x),
            mix(hash3(i + vec3<f32>(0.0, 1.0, 0.0)), hash3(i + vec3<f32>(1.0, 1.0, 0.0)), s.x), s.y),
        mix(mix(hash3(i + vec3<f32>(0.0, 0.0, 1.0)), hash3(i + vec3<f32>(1.0, 0.0, 1.0)), s.x),
            mix(hash3(i + vec3<f32>(0.0, 1.0, 1.0)), hash3(i + vec3<f32>(1.0, 1.0, 1.0)), s.x), s.y),
        s.z);
}

fn aces(x: vec3<f32>) -> vec3<f32> {
    return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), vec3<f32>(0.0), vec3<f32>(1.0));
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
    var colore = textureSample(hdr, samp, in.uv).rgb;
    let depth = textureSample(depth_tex, samp, in.uv).r;

    // Nebbia volumetrica: ray-march con densita' per altezza + rumore,
    // inscattering del sole; opzionale nebbia di guerra radiale.
    if (u.opzioni.x > 0.5 && depth < 0.9995) {
        let ndc = vec4<f32>(in.uv.x * 2.0 - 1.0, 1.0 - in.uv.y * 2.0, depth, 1.0);
        var mondo4 = u.inv_vp * ndc;
        mondo4 /= mondo4.w;
        let bersaglio = mondo4.xyz;
        let raggio = bersaglio - u.camera.xyz;
        let distanza = min(length(raggio), 95.0);
        let dir = raggio / max(length(raggio), 0.001);
        let passi = i32(u.opzioni.w);
        let passo = distanza / f32(passi);
        var trasmittanza = 1.0;
        var accumulato = vec3<f32>(0.0);
        let fase_sole = pow(max(dot(dir, normalize(u.sole.xyz)), 0.0), 6.0) * 0.9 + 0.25;
        for (var i = 0; i < 32; i++) {
            if (i >= passi) { break; }
            let t = (f32(i) + 0.5) * passo;
            let p = u.camera.xyz + dir * t;
            var densita = u.nebbia.x * exp(-max(p.y, 0.0) * u.nebbia.y);
            densita *= 0.55 + 0.9 * rumore3(p * 0.16 + vec3<f32>(u.camera.w * 0.03, 0.0, u.camera.w * 0.02));
            if (u.nebbia.z > 0.5) {
                let d_centro = length(p.xz);
                let oltre = smoothstep(u.nebbia.w, u.nebbia.w + 6.0, d_centro);
                densita += oltre * 0.16; // muro di nebbia di guerra 3D
            }
            let a = 1.0 - exp(-densita * passo);
            accumulato += trasmittanza * a * u.colore_nebbia.rgb * fase_sole;
            trasmittanza *= 1.0 - a;
            if (trasmittanza < 0.01) { break; }
        }
        colore = colore * trasmittanza + accumulato;
    }

    if (u.opzioni.y > 0.5) {
        colore += textureSample(bloom_tex, samp, in.uv).rgb * u.sole.w;
    }

    // Esposizione + tonemap ACES (sempre: HDR -> display)
    colore = aces(colore * u.grading.x);

    if (u.opzioni.z > 0.5) {
        // LUT 3D in spazio display + regolazioni fini
        let lut_uv = colore * (31.0 / 32.0) + vec3<f32>(0.5 / 32.0);
        colore = textureSample(lut, samp, lut_uv).rgb;
        colore = (colore - 0.5) * u.grading.y + 0.5;
        let lum = dot(colore, vec3<f32>(0.2126, 0.7152, 0.0722));
        colore = mix(vec3<f32>(lum), colore, u.grading.z);
        colore.r += u.grading.w * 0.05;
        colore.b -= u.grading.w * 0.05;
    }
    // Vignettatura leggera
    let d = distance(in.uv, vec2<f32>(0.5));
    colore *= 1.0 - smoothstep(0.55, 0.95, d) * 0.18;
    return vec4<f32>(clamp(colore, vec3<f32>(0.0), vec3<f32>(1.0)), 1.0);
}
"#;

const SHADER_BLOOM: &str = r#"
struct BloomU { parametri: vec4<f32> }; // soglia, modo (0 bright, 1 blur), dir x, dir y
@group(0) @binding(0) var<uniform> u: BloomU;
@group(0) @binding(1) var tex: texture_2d<f32>;
@group(0) @binding(2) var samp: sampler;
struct VsOut { @builtin(position) clip: vec4<f32>, @location(0) uv: vec2<f32> };
@vertex
fn vs_main(@builtin(vertex_index) i: u32) -> VsOut {
    var out: VsOut;
    let x = f32(i32(i & 1u) * 4 - 1);
    let y = f32(i32(i >> 1u) * 4 - 1);
    out.clip = vec4<f32>(x, y, 0.0, 1.0);
    out.uv = vec2<f32>((x + 1.0) * 0.5, (1.0 - y) * 0.5);
    return out;
}
@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
    if (u.parametri.y < 0.5) {
        // bright pass con ginocchio morbido + downsample 4 tap
        let texel = 1.0 / vec2<f32>(textureDimensions(tex));
        var c = vec3<f32>(0.0);
        c += textureSample(tex, samp, in.uv + texel * vec2<f32>(-1.0, -1.0)).rgb;
        c += textureSample(tex, samp, in.uv + texel * vec2<f32>(1.0, -1.0)).rgb;
        c += textureSample(tex, samp, in.uv + texel * vec2<f32>(-1.0, 1.0)).rgb;
        c += textureSample(tex, samp, in.uv + texel * vec2<f32>(1.0, 1.0)).rgb;
        c *= 0.25;
        let lum = dot(c, vec3<f32>(0.2126, 0.7152, 0.0722));
        let peso = smoothstep(u.parametri.x, u.parametri.x + 0.6, lum);
        return vec4<f32>(c * peso, 1.0);
    }
    // blur gaussiano 9 tap separabile
    let texel = 1.0 / vec2<f32>(textureDimensions(tex));
    let dir = u.parametri.zw;
    var c = textureSample(tex, samp, in.uv).rgb * 0.227;
    let pesi = array<f32, 4>(0.194, 0.121, 0.054, 0.016);
    for (var i = 1; i <= 4; i++) {
        let o = dir * texel * f32(i);
        c += textureSample(tex, samp, in.uv + o).rgb * pesi[i - 1];
        c += textureSample(tex, samp, in.uv - o).rgb * pesi[i - 1];
    }
    return vec4<f32>(c, 1.0);
}
"#;

const SHADER_BLIT: &str = r#"
@group(0) @binding(0) var tex: texture_2d<f32>;
@group(0) @binding(1) var samp: sampler;
struct VsOut { @builtin(position) clip: vec4<f32>, @location(0) uv: vec2<f32> };
@vertex
fn vs_main(@builtin(vertex_index) i: u32) -> VsOut {
    var out: VsOut;
    let x = f32(i32(i & 1u) * 4 - 1);
    let y = f32(i32(i >> 1u) * 4 - 1);
    out.clip = vec4<f32>(x, y, 0.0, 1.0);
    out.uv = vec2<f32>((x + 1.0) * 0.5, (1.0 - y) * 0.5);
    return out;
}
@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
    return textureSample(tex, samp, in.uv);
}
"#;

// ---------------------------------------------------------------------------
// Matematica
// ---------------------------------------------------------------------------

pub fn mat_mul(a: &Mat4, b: &Mat4) -> Mat4 {
    let mut out = [0.0f32; 16];
    for col in 0..4 {
        for row in 0..4 {
            let mut s = 0.0;
            for k in 0..4 {
                s += a[k * 4 + row] * b[col * 4 + k];
            }
            out[col * 4 + row] = s;
        }
    }
    out
}

pub fn prospettiva(fov_y_rad: f32, aspect: f32, near: f32, far: f32) -> Mat4 {
    let f = 1.0 / (fov_y_rad / 2.0).tan();
    [
        f / aspect,
        0.0,
        0.0,
        0.0,
        0.0,
        f,
        0.0,
        0.0,
        0.0,
        0.0,
        far / (near - far),
        -1.0,
        0.0,
        0.0,
        near * far / (near - far),
        0.0,
    ]
}

pub fn guarda(eye: [f32; 3], target: [f32; 3], up: [f32; 3]) -> Mat4 {
    let f = scena::normalize(scena::sub(target, eye));
    let s = scena::normalize(scena::cross(f, up));
    let u = scena::cross(s, f);
    let dot = |a: [f32; 3], b: [f32; 3]| a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    [
        s[0],
        u[0],
        -f[0],
        0.0,
        s[1],
        u[1],
        -f[1],
        0.0,
        s[2],
        u[2],
        -f[2],
        0.0,
        -dot(s, eye),
        -dot(u, eye),
        dot(f, eye),
        1.0,
    ]
}

fn orto(raggio: f32, near: f32, far: f32) -> Mat4 {
    [
        1.0 / raggio,
        0.0,
        0.0,
        0.0,
        0.0,
        1.0 / raggio,
        0.0,
        0.0,
        0.0,
        0.0,
        1.0 / (near - far),
        0.0,
        0.0,
        0.0,
        near / (near - far),
        1.0,
    ]
}

/// Inversa generale 4x4 (per ricostruire il mondo dal depth nella nebbia).
pub fn inverti(m: &Mat4) -> Mat4 {
    // Gauss-Jordan con pivot parziale, in f64.
    let mut a = [[0.0f64; 8]; 4];
    for r in 0..4 {
        for c in 0..4 {
            a[r][c] = m[c * 4 + r] as f64;
        }
        a[r][4 + r] = 1.0;
    }
    for col in 0..4 {
        let pivot = (col..4)
            .max_by(|&x, &y| a[x][col].abs().partial_cmp(&a[y][col].abs()).unwrap())
            .unwrap();
        if a[pivot][col].abs() < 1e-12 {
            return [
                1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0,
            ];
        }
        a.swap(col, pivot);
        let d = a[col][col];
        for v in a[col].iter_mut() {
            *v /= d;
        }
        for r in 0..4 {
            if r != col {
                let f = a[r][col];
                if f != 0.0 {
                    for c in 0..8 {
                        let pv = a[col][c];
                        a[r][c] -= f * pv;
                    }
                }
            }
        }
    }
    let mut out = [0.0f32; 16];
    for r in 0..4 {
        for c in 0..4 {
            out[c * 4 + r] = a[r][4 + c] as f32;
        }
    }
    out
}

// ---------------------------------------------------------------------------
// Uniform POD
// ---------------------------------------------------------------------------

#[repr(C)]
#[derive(Clone, Copy, bytemuck::Pod, bytemuck::Zeroable)]
struct UniformScena {
    mvp: Mat4,
    shadow_vp: Mat4,
    reflection_vp: Mat4,
    luce: [f32; 4],
    luce_colore: [f32; 4],
    camera: [f32; 4],
    opzioni: [f32; 4],
    clip: [f32; 4],
}

#[repr(C)]
#[derive(Clone, Copy, bytemuck::Pod, bytemuck::Zeroable)]
struct UniformMateriale {
    parametri: [f32; 4],
    tinta: [f32; 4],
}

#[repr(C)]
#[derive(Clone, Copy, bytemuck::Pod, bytemuck::Zeroable)]
struct UniformPost {
    inv_vp: Mat4,
    camera: [f32; 4],
    opzioni: [f32; 4],
    nebbia: [f32; 4],
    colore_nebbia: [f32; 4],
    grading: [f32; 4],
    sole: [f32; 4],
}

#[repr(C)]
#[derive(Clone, Copy, bytemuck::Pod, bytemuck::Zeroable)]
struct UniformSemplice {
    mvp: Mat4,
}

#[repr(C)]
#[derive(Clone, Copy, bytemuck::Pod, bytemuck::Zeroable)]
struct UniformBloom {
    parametri: [f32; 4],
}

struct GruppoGpu {
    materiale: Materiale,
    vertici: wgpu::Buffer,
    indici: wgpu::Buffer,
    n_indici: u32,
}

struct ErbaGpu {
    vertici: wgpu::Buffer,
    indici: wgpu::Buffer,
    n_indici: u32,
    istanze: wgpu::Buffer,
    n_istanze: u32,
}

struct Target {
    chiave: (u32, u32, Qualita),
    hdr_view: wgpu::TextureView,
    depth_view: wgpu::TextureView,
    profondita_view: wgpu::TextureView,
    riflessione_profondita_view: wgpu::TextureView,
    riflessione_view: wgpu::TextureView,
    riflessione_depth_view: wgpu::TextureView,
    ombra_view: wgpu::TextureView,
    bloom_views: [wgpu::TextureView; 3],
    bloom_tmp_views: [wgpu::TextureView; 3],
    bind_scena: Vec<wgpu::BindGroup>,
    bind_riflesso: Vec<wgpu::BindGroup>,
    bind_post: [wgpu::BindGroup; 5],
    bind_bloom: Vec<wgpu::BindGroup>,
    finale_view: wgpu::TextureView,
    bind_blit: wgpu::BindGroup,
    dim_render: (u32, u32),
}

fn genera_mip(dati: &[u8], lato: u32) -> Vec<(u32, Vec<u8>)> {
    let mut livelli = vec![(lato, dati.to_vec())];
    let mut corrente = dati.to_vec();
    let mut l = lato;
    while l > 1 {
        let nl = l / 2;
        let mut next = vec![0u8; (nl * nl * 4) as usize];
        for y in 0..nl {
            for x in 0..nl {
                for c in 0..4 {
                    let mut s = 0u32;
                    for dy in 0..2 {
                        for dx in 0..2 {
                            s += corrente[(((y * 2 + dy) * l + x * 2 + dx) * 4 + c as u32) as usize]
                                as u32;
                        }
                    }
                    next[((y * nl + x) * 4 + c as u32) as usize] = (s / 4) as u8;
                }
            }
        }
        livelli.push((nl, next.clone()));
        corrente = next;
        l = nl;
    }
    livelli
}

fn carica_texture(
    device: &wgpu::Device,
    queue: &wgpu::Queue,
    dati: &[u8],
    formato: wgpu::TextureFormat,
    etichetta: &str,
) -> wgpu::Texture {
    let lato = materiali::TEX_SIZE;
    let mip = genera_mip(dati, lato);
    let texture = device.create_texture(&wgpu::TextureDescriptor {
        label: Some(etichetta),
        size: wgpu::Extent3d {
            width: lato,
            height: lato,
            depth_or_array_layers: 1,
        },
        mip_level_count: mip.len() as u32,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: formato,
        usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
        view_formats: &[],
    });
    for (livello, (l, dati_livello)) in mip.iter().enumerate() {
        queue.write_texture(
            wgpu::TexelCopyTextureInfo {
                texture: &texture,
                mip_level: livello as u32,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            dati_livello,
            wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(l * 4),
                rows_per_image: Some(*l),
            },
            wgpu::Extent3d {
                width: *l,
                height: *l,
                depth_or_array_layers: 1,
            },
        );
    }
    texture
}

fn texture_target(
    device: &wgpu::Device,
    w: u32,
    h: u32,
    formato: wgpu::TextureFormat,
    uso: wgpu::TextureUsages,
    etichetta: &str,
) -> wgpu::Texture {
    device.create_texture(&wgpu::TextureDescriptor {
        label: Some(etichetta),
        size: wgpu::Extent3d {
            width: w.max(1),
            height: h.max(1),
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: formato,
        usage: uso,
        view_formats: &[],
    })
}

pub struct SceneRenderer {
    formato_output: wgpu::TextureFormat,
    pipeline_scena: wgpu::RenderPipeline,
    pipeline_erba: wgpu::RenderPipeline,
    pipeline_ombra: wgpu::RenderPipeline,
    pipeline_post: wgpu::RenderPipeline,
    pipeline_bloom: wgpu::RenderPipeline,
    pipeline_bloom_add: wgpu::RenderPipeline,
    pipeline_blit: wgpu::RenderPipeline,
    layout_scena: wgpu::BindGroupLayout,
    layout_post: wgpu::BindGroupLayout,
    layout_bloom: wgpu::BindGroupLayout,
    layout_blit: wgpu::BindGroupLayout,
    layout_ombra: wgpu::BindGroupLayout,
    uniform_scena: wgpu::Buffer,
    uniform_riflesso: wgpu::Buffer,
    uniform_ombra: wgpu::Buffer,
    uniform_post: wgpu::Buffer,
    uniform_bloom: Vec<wgpu::Buffer>,
    sampler_repeat: wgpu::Sampler,
    sampler_clamp: wgpu::Sampler,
    sampler_confronto: wgpu::Sampler,
    set_texture: Vec<[wgpu::Texture; 4]>,
    set_view: Vec<[wgpu::TextureView; 4]>,
    uniform_materiali: Vec<wgpu::Buffer>,
    lut_view: Vec<wgpu::TextureView>,
    /// Cache geometria scena corrente (preset o edificio parametrico).
    cache_scena: Option<(u64, Vec<GruppoGpu>, ErbaGpu)>,
    target: Option<Target>,
    versione_texture_personalizzata: u64,
}

fn layout_voce(
    binding: u32,
    vis: wgpu::ShaderStages,
    ty: wgpu::BindingType,
) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility: vis,
        ty,
        count: None,
    }
}
fn ty_uniform() -> wgpu::BindingType {
    wgpu::BindingType::Buffer {
        ty: wgpu::BufferBindingType::Uniform,
        has_dynamic_offset: false,
        min_binding_size: None,
    }
}
fn ty_texture() -> wgpu::BindingType {
    wgpu::BindingType::Texture {
        sample_type: wgpu::TextureSampleType::Float { filterable: true },
        view_dimension: wgpu::TextureViewDimension::D2,
        multisampled: false,
    }
}
fn ty_sampler() -> wgpu::BindingType {
    wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering)
}

fn attributi_vertice() -> [wgpu::VertexAttribute; 8] {
    [
        wgpu::VertexAttribute {
            offset: 0,
            shader_location: 0,
            format: wgpu::VertexFormat::Float32x3,
        },
        wgpu::VertexAttribute {
            offset: 12,
            shader_location: 1,
            format: wgpu::VertexFormat::Float32x3,
        },
        wgpu::VertexAttribute {
            offset: 24,
            shader_location: 2,
            format: wgpu::VertexFormat::Float32x2,
        },
        wgpu::VertexAttribute {
            offset: 32,
            shader_location: 3,
            format: wgpu::VertexFormat::Float32x3,
        },
        wgpu::VertexAttribute {
            offset: 44,
            shader_location: 4,
            format: wgpu::VertexFormat::Float32,
        },
        wgpu::VertexAttribute {
            offset: 48,
            shader_location: 5,
            format: wgpu::VertexFormat::Float32,
        },
        wgpu::VertexAttribute {
            offset: 52,
            shader_location: 6,
            format: wgpu::VertexFormat::Float32,
        },
        wgpu::VertexAttribute {
            offset: 56,
            shader_location: 7,
            format: wgpu::VertexFormat::Float32,
        },
    ]
}

impl SceneRenderer {
    pub fn new(
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        formato_output: wgpu::TextureFormat,
    ) -> Self {
        let frag = wgpu::ShaderStages::FRAGMENT;
        let vert_frag = wgpu::ShaderStages::VERTEX | wgpu::ShaderStages::FRAGMENT;
        let layout_scena = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("layout scena pbr"),
            entries: &[
                layout_voce(0, vert_frag, ty_uniform()),
                layout_voce(1, frag, ty_texture()),
                layout_voce(2, frag, ty_texture()),
                layout_voce(3, frag, ty_texture()),
                layout_voce(4, frag, ty_texture()),
                layout_voce(5, frag, ty_sampler()),
                layout_voce(
                    6,
                    frag,
                    wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Depth,
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                ),
                layout_voce(
                    7,
                    frag,
                    wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Comparison),
                ),
                layout_voce(8, frag, ty_texture()),
                layout_voce(9, frag, ty_sampler()),
                layout_voce(10, frag, ty_uniform()),
            ],
        });
        let layout_post = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("layout post"),
            entries: &[
                layout_voce(0, frag, ty_uniform()),
                layout_voce(1, frag, ty_texture()),
                layout_voce(
                    2,
                    frag,
                    wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: true },
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                ),
                layout_voce(3, frag, ty_texture()),
                layout_voce(
                    4,
                    frag,
                    wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: true },
                        view_dimension: wgpu::TextureViewDimension::D3,
                        multisampled: false,
                    },
                ),
                layout_voce(5, frag, ty_sampler()),
            ],
        });
        let layout_bloom = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("layout bloom"),
            entries: &[
                layout_voce(0, frag, ty_uniform()),
                layout_voce(1, frag, ty_texture()),
                layout_voce(2, frag, ty_sampler()),
            ],
        });
        let layout_blit = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("layout blit"),
            entries: &[
                layout_voce(0, frag, ty_texture()),
                layout_voce(1, frag, ty_sampler()),
            ],
        });
        let layout_ombra = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("layout ombra"),
            entries: &[layout_voce(0, wgpu::ShaderStages::VERTEX, ty_uniform())],
        });

        let buffer_uniform = |dim: u64, etichetta: &str| {
            device.create_buffer(&wgpu::BufferDescriptor {
                label: Some(etichetta),
                size: dim,
                usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
                mapped_at_creation: false,
            })
        };
        let uniform_scena =
            buffer_uniform(std::mem::size_of::<UniformScena>() as u64, "uniform scena");
        let uniform_riflesso = buffer_uniform(
            std::mem::size_of::<UniformScena>() as u64,
            "uniform riflesso",
        );
        let uniform_ombra = buffer_uniform(
            std::mem::size_of::<UniformSemplice>() as u64,
            "uniform ombra",
        );
        let uniform_post =
            buffer_uniform(std::mem::size_of::<UniformPost>() as u64, "uniform post");
        let uniform_bloom: Vec<_> = (0..11)
            .map(|i| {
                buffer_uniform(
                    std::mem::size_of::<UniformBloom>() as u64,
                    &format!("uniform bloom {i}"),
                )
            })
            .collect();

        let sampler_repeat = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("sampler repeat"),
            address_mode_u: wgpu::AddressMode::Repeat,
            address_mode_v: wgpu::AddressMode::Repeat,
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            mipmap_filter: wgpu::FilterMode::Linear,
            ..Default::default()
        });
        let sampler_clamp = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("sampler clamp"),
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            address_mode_w: wgpu::AddressMode::ClampToEdge,
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            mipmap_filter: wgpu::FilterMode::Linear,
            ..Default::default()
        });
        let sampler_confronto = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("sampler confronto ombre"),
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            compare: Some(wgpu::CompareFunction::LessEqual),
            ..Default::default()
        });

        // Set PBR: albedo+emissiva sRGB, normale+ORM lineari.
        let set = materiali::tutti_i_set_pbr();
        assert_eq!(set.len(), N_SET_PBR);
        let mut set_texture = Vec::new();
        let mut set_view = Vec::new();
        let mut uniform_materiali = Vec::new();
        for (i, s) in set.iter().enumerate() {
            let texture = [
                carica_texture(
                    device,
                    queue,
                    &s.albedo,
                    wgpu::TextureFormat::Rgba8UnormSrgb,
                    &format!("albedo {i}"),
                ),
                carica_texture(
                    device,
                    queue,
                    &s.normale,
                    wgpu::TextureFormat::Rgba8Unorm,
                    &format!("normale {i}"),
                ),
                carica_texture(
                    device,
                    queue,
                    &s.orm,
                    wgpu::TextureFormat::Rgba8Unorm,
                    &format!("orm {i}"),
                ),
                carica_texture(
                    device,
                    queue,
                    &s.emissiva,
                    wgpu::TextureFormat::Rgba8UnormSrgb,
                    &format!("emissiva {i}"),
                ),
            ];
            set_view.push([
                texture[0].create_view(&wgpu::TextureViewDescriptor::default()),
                texture[1].create_view(&wgpu::TextureViewDescriptor::default()),
                texture[2].create_view(&wgpu::TextureViewDescriptor::default()),
                texture[3].create_view(&wgpu::TextureViewDescriptor::default()),
            ]);
            set_texture.push(texture);
            let u = UniformMateriale {
                parametri: [
                    s.parametri.roughness,
                    s.parametri.metalness,
                    s.parametri.emissive_intensita,
                    s.parametri.tipo,
                ],
                tinta: [1.0, 1.0, 1.0, 1.0],
            };
            uniform_materiali.push(
                device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                    label: Some(&format!("materiale {i}")),
                    contents: bytemuck::bytes_of(&u),
                    usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
                }),
            );
        }

        let lut_view: Vec<_> = Grading::TUTTI
            .iter()
            .map(|g| {
                let dati = genera_lut(*g);
                let texture = device.create_texture(&wgpu::TextureDescriptor {
                    label: Some(&format!("lut {}", g.nome())),
                    size: wgpu::Extent3d {
                        width: 32,
                        height: 32,
                        depth_or_array_layers: 32,
                    },
                    mip_level_count: 1,
                    sample_count: 1,
                    dimension: wgpu::TextureDimension::D3,
                    format: wgpu::TextureFormat::Rgba8Unorm,
                    usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
                    view_formats: &[],
                });
                queue.write_texture(
                    wgpu::TexelCopyTextureInfo {
                        texture: &texture,
                        mip_level: 0,
                        origin: wgpu::Origin3d::ZERO,
                        aspect: wgpu::TextureAspect::All,
                    },
                    &dati,
                    wgpu::TexelCopyBufferLayout {
                        offset: 0,
                        bytes_per_row: Some(32 * 4),
                        rows_per_image: Some(32),
                    },
                    wgpu::Extent3d {
                        width: 32,
                        height: 32,
                        depth_or_array_layers: 32,
                    },
                );
                texture.create_view(&wgpu::TextureViewDescriptor::default())
            })
            .collect();

        let shader = |sorgente: String, etichetta: &str| {
            device.create_shader_module(wgpu::ShaderModuleDescriptor {
                label: Some(etichetta),
                source: wgpu::ShaderSource::Wgsl(sorgente.into()),
            })
        };
        let pipeline_layout_scena =
            device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
                label: Some("pipeline layout scena"),
                bind_group_layouts: &[&layout_scena],
                push_constant_ranges: &[],
            });
        let attributi = attributi_vertice();
        let crea_pipeline_scena = |instanziato: bool| {
            let modulo = shader(
                shader_scena(instanziato),
                if instanziato {
                    "scena erba"
                } else {
                    "scena pbr"
                },
            );
            let attributi_istanza = [
                wgpu::VertexAttribute {
                    offset: 0,
                    shader_location: 8,
                    format: wgpu::VertexFormat::Float32x3,
                },
                wgpu::VertexAttribute {
                    offset: 12,
                    shader_location: 9,
                    format: wgpu::VertexFormat::Float32x2,
                },
                wgpu::VertexAttribute {
                    offset: 20,
                    shader_location: 10,
                    format: wgpu::VertexFormat::Float32x3,
                },
            ];
            let mut buffers = vec![wgpu::VertexBufferLayout {
                array_stride: std::mem::size_of::<Vertice>() as u64,
                step_mode: wgpu::VertexStepMode::Vertex,
                attributes: &attributi,
            }];
            if instanziato {
                buffers.push(wgpu::VertexBufferLayout {
                    array_stride: std::mem::size_of::<IstanzaErba>() as u64,
                    step_mode: wgpu::VertexStepMode::Instance,
                    attributes: &attributi_istanza,
                });
            }
            device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some(if instanziato {
                    "pipeline erba"
                } else {
                    "pipeline scena"
                }),
                layout: Some(&pipeline_layout_scena),
                vertex: wgpu::VertexState {
                    module: &modulo,
                    entry_point: Some("vs_main"),
                    compilation_options: Default::default(),
                    buffers: &buffers,
                },
                fragment: Some(wgpu::FragmentState {
                    module: &modulo,
                    entry_point: Some("fs_main"),
                    compilation_options: Default::default(),
                    targets: &[
                        Some(wgpu::ColorTargetState {
                            format: wgpu::TextureFormat::Rgba16Float,
                            blend: Some(wgpu::BlendState::REPLACE),
                            write_mask: wgpu::ColorWrites::ALL,
                        }),
                        Some(wgpu::ColorTargetState {
                            format: wgpu::TextureFormat::R16Float,
                            blend: Some(wgpu::BlendState::REPLACE),
                            write_mask: wgpu::ColorWrites::ALL,
                        }),
                    ],
                }),
                primitive: wgpu::PrimitiveState {
                    topology: wgpu::PrimitiveTopology::TriangleList,
                    front_face: wgpu::FrontFace::Ccw,
                    cull_mode: None,
                    ..Default::default()
                },
                depth_stencil: Some(wgpu::DepthStencilState {
                    format: wgpu::TextureFormat::Depth32Float,
                    depth_write_enabled: true,
                    depth_compare: wgpu::CompareFunction::Less,
                    stencil: Default::default(),
                    bias: Default::default(),
                }),
                multisample: wgpu::MultisampleState::default(),
                multiview: None,
                cache: None,
            })
        };
        let pipeline_scena = crea_pipeline_scena(false);
        let pipeline_erba = crea_pipeline_scena(true);

        let modulo_ombra = shader(SHADER_OMBRA.to_string(), "ombra");
        let pipeline_ombra = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("pipeline ombra"),
            layout: Some(
                &device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
                    label: Some("pipeline layout ombra"),
                    bind_group_layouts: &[&layout_ombra],
                    push_constant_ranges: &[],
                }),
            ),
            vertex: wgpu::VertexState {
                module: &modulo_ombra,
                entry_point: Some("vs_main"),
                compilation_options: Default::default(),
                buffers: &[wgpu::VertexBufferLayout {
                    array_stride: std::mem::size_of::<Vertice>() as u64,
                    step_mode: wgpu::VertexStepMode::Vertex,
                    attributes: &[wgpu::VertexAttribute {
                        offset: 0,
                        shader_location: 0,
                        format: wgpu::VertexFormat::Float32x3,
                    }],
                }],
            },
            fragment: None,
            primitive: wgpu::PrimitiveState {
                topology: wgpu::PrimitiveTopology::TriangleList,
                front_face: wgpu::FrontFace::Ccw,
                cull_mode: None,
                ..Default::default()
            },
            depth_stencil: Some(wgpu::DepthStencilState {
                format: wgpu::TextureFormat::Depth32Float,
                depth_write_enabled: true,
                depth_compare: wgpu::CompareFunction::Less,
                stencil: Default::default(),
                bias: wgpu::DepthBiasState {
                    constant: 2,
                    slope_scale: 2.0,
                    clamp: 0.0,
                },
            }),
            multisample: wgpu::MultisampleState::default(),
            multiview: None,
            cache: None,
        });

        let pipeline_schermo = |layout: &wgpu::BindGroupLayout,
                                sorgente: &str,
                                formato: wgpu::TextureFormat,
                                blend: wgpu::BlendState,
                                etichetta: &str| {
            let modulo = shader(sorgente.to_string(), etichetta);
            device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some(etichetta),
                layout: Some(
                    &device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
                        label: Some(etichetta),
                        bind_group_layouts: &[layout],
                        push_constant_ranges: &[],
                    }),
                ),
                vertex: wgpu::VertexState {
                    module: &modulo,
                    entry_point: Some("vs_main"),
                    compilation_options: Default::default(),
                    buffers: &[],
                },
                fragment: Some(wgpu::FragmentState {
                    module: &modulo,
                    entry_point: Some("fs_main"),
                    compilation_options: Default::default(),
                    targets: &[Some(wgpu::ColorTargetState {
                        format: formato,
                        blend: Some(blend),
                        write_mask: wgpu::ColorWrites::ALL,
                    })],
                }),
                primitive: wgpu::PrimitiveState::default(),
                depth_stencil: None,
                multisample: wgpu::MultisampleState::default(),
                multiview: None,
                cache: None,
            })
        };
        let pipeline_post = pipeline_schermo(
            &layout_post,
            SHADER_POST,
            formato_output,
            wgpu::BlendState::REPLACE,
            "pipeline post",
        );
        let pipeline_bloom = pipeline_schermo(
            &layout_bloom,
            SHADER_BLOOM,
            wgpu::TextureFormat::Rgba16Float,
            wgpu::BlendState::REPLACE,
            "pipeline bloom",
        );
        let pipeline_bloom_add = pipeline_schermo(
            &layout_bloom,
            SHADER_BLOOM,
            wgpu::TextureFormat::Rgba16Float,
            wgpu::BlendState {
                color: wgpu::BlendComponent {
                    src_factor: wgpu::BlendFactor::One,
                    dst_factor: wgpu::BlendFactor::One,
                    operation: wgpu::BlendOperation::Add,
                },
                alpha: wgpu::BlendComponent::REPLACE,
            },
            "pipeline bloom add",
        );
        // Blit dentro il pass egui (depth Depth24Plus presente): compare Always.
        let modulo_blit = shader(SHADER_BLIT.to_string(), "blit");
        let pipeline_blit = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("pipeline blit"),
            layout: Some(
                &device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
                    label: Some("pipeline layout blit"),
                    bind_group_layouts: &[&layout_blit],
                    push_constant_ranges: &[],
                }),
            ),
            vertex: wgpu::VertexState {
                module: &modulo_blit,
                entry_point: Some("vs_main"),
                compilation_options: Default::default(),
                buffers: &[],
            },
            fragment: Some(wgpu::FragmentState {
                module: &modulo_blit,
                entry_point: Some("fs_main"),
                compilation_options: Default::default(),
                targets: &[Some(wgpu::ColorTargetState {
                    format: formato_output,
                    blend: Some(wgpu::BlendState::REPLACE),
                    write_mask: wgpu::ColorWrites::ALL,
                })],
            }),
            primitive: wgpu::PrimitiveState::default(),
            depth_stencil: Some(wgpu::DepthStencilState {
                format: wgpu::TextureFormat::Depth24Plus,
                depth_write_enabled: false,
                depth_compare: wgpu::CompareFunction::Always,
                stencil: Default::default(),
                bias: Default::default(),
            }),
            multisample: wgpu::MultisampleState::default(),
            multiview: None,
            cache: None,
        });

        SceneRenderer {
            formato_output,
            pipeline_scena,
            pipeline_erba,
            pipeline_ombra,
            pipeline_post,
            pipeline_bloom,
            pipeline_bloom_add,
            pipeline_blit,
            layout_scena,
            layout_post,
            layout_bloom,
            layout_blit,
            layout_ombra,
            uniform_scena,
            uniform_riflesso,
            uniform_ombra,
            uniform_post,
            uniform_bloom,
            sampler_repeat,
            sampler_clamp,
            sampler_confronto,
            set_texture,
            set_view,
            uniform_materiali,
            lut_view,
            cache_scena: None,
            target: None,
            versione_texture_personalizzata: 0,
        }
    }

    pub fn formato_output(&self) -> wgpu::TextureFormat {
        self.formato_output
    }

    /// Sostituisce il set muro "Pietra" con una texture importata dall'utente.
    pub fn imposta_texture_personalizzata(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        set: &Arc<SetPbr>,
        versione: u64,
    ) {
        if versione == self.versione_texture_personalizzata || versione == 0 {
            return;
        }
        self.versione_texture_personalizzata = versione;
        let texture = [
            carica_texture(
                device,
                queue,
                &set.albedo,
                wgpu::TextureFormat::Rgba8UnormSrgb,
                "albedo utente",
            ),
            carica_texture(
                device,
                queue,
                &set.normale,
                wgpu::TextureFormat::Rgba8Unorm,
                "normale utente",
            ),
            carica_texture(
                device,
                queue,
                &set.orm,
                wgpu::TextureFormat::Rgba8Unorm,
                "orm utente",
            ),
            carica_texture(
                device,
                queue,
                &set.emissiva,
                wgpu::TextureFormat::Rgba8UnormSrgb,
                "emissiva utente",
            ),
        ];
        self.set_view[0] = [
            texture[0].create_view(&wgpu::TextureViewDescriptor::default()),
            texture[1].create_view(&wgpu::TextureViewDescriptor::default()),
            texture[2].create_view(&wgpu::TextureViewDescriptor::default()),
            texture[3].create_view(&wgpu::TextureViewDescriptor::default()),
        ];
        self.set_texture[0] = texture;
        self.target = None; // bind group da ricostruire con le nuove view
    }

    fn assicura_target(&mut self, device: &wgpu::Device, viewport: (u32, u32), qualita: Qualita) {
        let chiave = (viewport.0, viewport.1, qualita);
        if self.target.as_ref().map(|t| t.chiave) == Some(chiave) {
            return;
        }
        let (rw, rh) = qualita.dimensione_render(viewport.0, viewport.1);
        let (_, _, lato_ombra, scala_riflessi, _, _) = qualita.parametri();
        let uso_hdr = wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::TEXTURE_BINDING;
        let hdr = texture_target(
            device,
            rw,
            rh,
            wgpu::TextureFormat::Rgba16Float,
            uso_hdr,
            "hdr",
        );
        let depth = texture_target(
            device,
            rw,
            rh,
            wgpu::TextureFormat::Depth32Float,
            uso_hdr,
            "depth",
        );
        let profondita = texture_target(
            device,
            rw,
            rh,
            wgpu::TextureFormat::R16Float,
            uso_hdr,
            "profondita colore",
        );
        let (fw, fh) = (
            ((rw as f32 * scala_riflessi) as u32).max(16),
            ((rh as f32 * scala_riflessi) as u32).max(16),
        );
        let riflessione = texture_target(
            device,
            fw,
            fh,
            wgpu::TextureFormat::Rgba16Float,
            uso_hdr,
            "riflessione",
        );
        let riflessione_depth = texture_target(
            device,
            fw,
            fh,
            wgpu::TextureFormat::Depth32Float,
            wgpu::TextureUsages::RENDER_ATTACHMENT,
            "riflessione depth",
        );
        let riflessione_profondita = texture_target(
            device,
            fw,
            fh,
            wgpu::TextureFormat::R16Float,
            wgpu::TextureUsages::RENDER_ATTACHMENT,
            "riflessione profondita",
        );
        let ombra = texture_target(
            device,
            lato_ombra,
            lato_ombra,
            wgpu::TextureFormat::Depth32Float,
            uso_hdr,
            "shadow map",
        );
        let bloom_dim = [(rw / 2).max(8), (rw / 4).max(8), (rw / 8).max(8)];
        let bloom_h = [(rh / 2).max(8), (rh / 4).max(8), (rh / 8).max(8)];
        let bloom: Vec<_> = (0..3)
            .map(|i| {
                texture_target(
                    device,
                    bloom_dim[i],
                    bloom_h[i],
                    wgpu::TextureFormat::Rgba16Float,
                    uso_hdr,
                    &format!("bloom {i}"),
                )
            })
            .collect();
        let bloom_tmp: Vec<_> = (0..3)
            .map(|i| {
                texture_target(
                    device,
                    bloom_dim[i],
                    bloom_h[i],
                    wgpu::TextureFormat::Rgba16Float,
                    uso_hdr,
                    &format!("bloom tmp {i}"),
                )
            })
            .collect();
        let finale = texture_target(
            device,
            viewport.0,
            viewport.1,
            self.formato_output,
            uso_hdr,
            "finale",
        );

        let hdr_view = hdr.create_view(&wgpu::TextureViewDescriptor::default());
        let depth_view = depth.create_view(&wgpu::TextureViewDescriptor::default());
        let profondita_view = profondita.create_view(&wgpu::TextureViewDescriptor::default());
        let riflessione_profondita_view =
            riflessione_profondita.create_view(&wgpu::TextureViewDescriptor::default());
        let riflessione_view = riflessione.create_view(&wgpu::TextureViewDescriptor::default());
        let riflessione_depth_view =
            riflessione_depth.create_view(&wgpu::TextureViewDescriptor::default());
        let ombra_view = ombra.create_view(&wgpu::TextureViewDescriptor::default());
        let bloom_views: [wgpu::TextureView; 3] = [
            bloom[0].create_view(&wgpu::TextureViewDescriptor::default()),
            bloom[1].create_view(&wgpu::TextureViewDescriptor::default()),
            bloom[2].create_view(&wgpu::TextureViewDescriptor::default()),
        ];
        let bloom_tmp_views: [wgpu::TextureView; 3] = [
            bloom_tmp[0].create_view(&wgpu::TextureViewDescriptor::default()),
            bloom_tmp[1].create_view(&wgpu::TextureViewDescriptor::default()),
            bloom_tmp[2].create_view(&wgpu::TextureViewDescriptor::default()),
        ];
        let finale_view = finale.create_view(&wgpu::TextureViewDescriptor::default());

        // Dummy per il pass riflesso: non si puo' campionare la texture
        // mentre la si scrive come target.
        let dummy = texture_target(
            device,
            1,
            1,
            wgpu::TextureFormat::Rgba16Float,
            wgpu::TextureUsages::TEXTURE_BINDING,
            "dummy riflesso",
        );
        let dummy_view = dummy.create_view(&wgpu::TextureViewDescriptor::default());
        let bind_scena_di = |uniform: &wgpu::Buffer,
                             vista_riflesso: &wgpu::TextureView|
         -> Vec<wgpu::BindGroup> {
            (0..self.set_view.len())
                .map(|i| {
                    device.create_bind_group(&wgpu::BindGroupDescriptor {
                        label: Some(&format!("bind scena {i}")),
                        layout: &self.layout_scena,
                        entries: &[
                            wgpu::BindGroupEntry {
                                binding: 0,
                                resource: uniform.as_entire_binding(),
                            },
                            wgpu::BindGroupEntry {
                                binding: 1,
                                resource: wgpu::BindingResource::TextureView(&self.set_view[i][0]),
                            },
                            wgpu::BindGroupEntry {
                                binding: 2,
                                resource: wgpu::BindingResource::TextureView(&self.set_view[i][1]),
                            },
                            wgpu::BindGroupEntry {
                                binding: 3,
                                resource: wgpu::BindingResource::TextureView(&self.set_view[i][2]),
                            },
                            wgpu::BindGroupEntry {
                                binding: 4,
                                resource: wgpu::BindingResource::TextureView(&self.set_view[i][3]),
                            },
                            wgpu::BindGroupEntry {
                                binding: 5,
                                resource: wgpu::BindingResource::Sampler(&self.sampler_repeat),
                            },
                            wgpu::BindGroupEntry {
                                binding: 6,
                                resource: wgpu::BindingResource::TextureView(&ombra_view),
                            },
                            wgpu::BindGroupEntry {
                                binding: 7,
                                resource: wgpu::BindingResource::Sampler(&self.sampler_confronto),
                            },
                            wgpu::BindGroupEntry {
                                binding: 8,
                                resource: wgpu::BindingResource::TextureView(vista_riflesso),
                            },
                            wgpu::BindGroupEntry {
                                binding: 9,
                                resource: wgpu::BindingResource::Sampler(&self.sampler_clamp),
                            },
                            wgpu::BindGroupEntry {
                                binding: 10,
                                resource: self.uniform_materiali[i].as_entire_binding(),
                            },
                        ],
                    })
                })
                .collect()
        };
        let bind_scena = bind_scena_di(&self.uniform_scena, &riflessione_view);
        let bind_riflesso = bind_scena_di(&self.uniform_riflesso, &dummy_view);

        let bind_post: [wgpu::BindGroup; 5] = std::array::from_fn(|g| {
            device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some(&format!("bind post {g}")),
                layout: &self.layout_post,
                entries: &[
                    wgpu::BindGroupEntry {
                        binding: 0,
                        resource: self.uniform_post.as_entire_binding(),
                    },
                    wgpu::BindGroupEntry {
                        binding: 1,
                        resource: wgpu::BindingResource::TextureView(&hdr_view),
                    },
                    wgpu::BindGroupEntry {
                        binding: 2,
                        resource: wgpu::BindingResource::TextureView(&profondita_view),
                    },
                    wgpu::BindGroupEntry {
                        binding: 3,
                        resource: wgpu::BindingResource::TextureView(&bloom_views[0]),
                    },
                    wgpu::BindGroupEntry {
                        binding: 4,
                        resource: wgpu::BindingResource::TextureView(&self.lut_view[g]),
                    },
                    wgpu::BindGroupEntry {
                        binding: 5,
                        resource: wgpu::BindingResource::Sampler(&self.sampler_clamp),
                    },
                ],
            })
        });

        // Sequenza bloom: bright, blur H/V a 3 scale, upsample additivo.
        let sorgenti_bloom: [&wgpu::TextureView; 11] = [
            &hdr_view,
            &bloom_views[0],
            &bloom_tmp_views[0],
            &bloom_views[0],
            &bloom_views[1],
            &bloom_tmp_views[1],
            &bloom_views[1],
            &bloom_views[2],
            &bloom_tmp_views[2],
            &bloom_views[2],
            &bloom_views[1],
        ];
        let bind_bloom: Vec<_> = sorgenti_bloom
            .iter()
            .enumerate()
            .map(|(i, view)| {
                device.create_bind_group(&wgpu::BindGroupDescriptor {
                    label: Some(&format!("bind bloom {i}")),
                    layout: &self.layout_bloom,
                    entries: &[
                        wgpu::BindGroupEntry {
                            binding: 0,
                            resource: self.uniform_bloom[i].as_entire_binding(),
                        },
                        wgpu::BindGroupEntry {
                            binding: 1,
                            resource: wgpu::BindingResource::TextureView(view),
                        },
                        wgpu::BindGroupEntry {
                            binding: 2,
                            resource: wgpu::BindingResource::Sampler(&self.sampler_clamp),
                        },
                    ],
                })
            })
            .collect();

        let bind_blit = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("bind blit"),
            layout: &self.layout_blit,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(&finale_view),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::Sampler(&self.sampler_clamp),
                },
            ],
        });

        // Le texture devono vivere quanto le view: le view wgpu tengono
        // viva la risorsa sottostante (refcount interno).
        drop((
            hdr,
            depth,
            profondita,
            riflessione,
            riflessione_depth,
            riflessione_profondita,
            ombra,
            bloom,
            bloom_tmp,
            finale,
        ));
        self.target = Some(Target {
            chiave,
            hdr_view,
            depth_view,
            profondita_view,
            riflessione_profondita_view,
            riflessione_view,
            riflessione_depth_view,
            ombra_view,
            bloom_views,
            bloom_tmp_views,
            bind_scena,
            bind_riflesso,
            bind_post,
            bind_bloom,
            finale_view,
            bind_blit,
            dim_render: (rw, rh),
        });
    }

    fn indice_materiale(materiale: Materiale, muro: TextureMuro, tetto: TextureTetto) -> usize {
        match materiale {
            Materiale::Muro => muro.indice(),
            Materiale::Tetto => tetto.indice(),
            Materiale::Facciata => INDICE_FACCIATA,
            Materiale::Piano => INDICE_PIANO,
            Materiale::Terreno => INDICE_TERRENO,
            Materiale::Acqua => INDICE_ACQUA,
            Materiale::Cielo => INDICE_CIELO,
        }
    }

    fn assicura_cache(
        &mut self,
        device: &wgpu::Device,
        scena: &Scena,
        imp_stagione: crate::vegetazione::Stagione,
    ) {
        let chiave = scena.chiave() ^ ((imp_stagione as u64) << 56);
        if self.cache_scena.as_ref().map(|(k, _, _)| *k) == Some(chiave) {
            return;
        }
        let gruppi = scena::costruisci_scena(scena, imp_stagione)
            .into_iter()
            .filter(|(_, v, i)| !v.is_empty() && !i.is_empty())
            .map(|(materiale, vertici_dati, indici_dati)| GruppoGpu {
                materiale,
                vertici: device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                    label: Some("vertici scena"),
                    contents: bytemuck::cast_slice(&vertici_dati),
                    usage: wgpu::BufferUsages::VERTEX,
                }),
                indici: device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                    label: Some("indici scena"),
                    contents: bytemuck::cast_slice(&indici_dati),
                    usage: wgpu::BufferUsages::INDEX,
                }),
                n_indici: indici_dati.len() as u32,
            })
            .collect();
        let (ciuffo_v, ciuffo_i) = scena::geometria_ciuffo();
        let istanze = scena::istanze_erba_scena(scena);
        // Buffer wgpu a dimensione zero non valido: dummy mai disegnato.
        let istanze_buffer: &[IstanzaErba] = if istanze.is_empty() {
            &[IstanzaErba {
                offset: [0.0; 3],
                scala: 0.0,
                rotazione: 0.0,
                colore: [0.0; 3],
                _pad: 0.0,
            }]
        } else {
            &istanze
        };
        let erba = ErbaGpu {
            vertici: device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                label: Some("ciuffo vertici"),
                contents: bytemuck::cast_slice(&ciuffo_v),
                usage: wgpu::BufferUsages::VERTEX,
            }),
            indici: device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                label: Some("ciuffo indici"),
                contents: bytemuck::cast_slice(&ciuffo_i),
                usage: wgpu::BufferUsages::INDEX,
            }),
            n_indici: ciuffo_i.len() as u32,
            n_istanze: istanze.len() as u32,
            istanze: device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                label: Some("istanze erba"),
                contents: bytemuck::cast_slice(istanze_buffer),
                usage: wgpu::BufferUsages::VERTEX,
            }),
        };
        self.cache_scena = Some((chiave, gruppi, erba));
    }

    fn disegna_scena(
        &self,
        pass: &mut wgpu::RenderPass<'_>,
        muro: TextureMuro,
        tetto: TextureTetto,
        bind: &[wgpu::BindGroup],
        frazione_erba: f32,
        escludi_acqua: bool,
    ) {
        pass.set_pipeline(&self.pipeline_scena);
        let (_, gruppi, erba) = self.cache_scena.as_ref().expect("cache scena");
        for gruppo in gruppi {
            if escludi_acqua && gruppo.materiale == Materiale::Acqua {
                continue;
            }
            let i = Self::indice_materiale(gruppo.materiale, muro, tetto);
            pass.set_bind_group(0, &bind[i], &[]);
            pass.set_vertex_buffer(0, gruppo.vertici.slice(..));
            pass.set_index_buffer(gruppo.indici.slice(..), wgpu::IndexFormat::Uint32);
            pass.draw_indexed(0..gruppo.n_indici, 0, 0..1);
        }
        let n = ((erba.n_istanze as f32 * frazione_erba) as u32).min(erba.n_istanze);
        if n > 0 {
            pass.set_pipeline(&self.pipeline_erba);
            pass.set_bind_group(0, &bind[INDICE_PIANO], &[]);
            pass.set_vertex_buffer(0, erba.vertici.slice(..));
            pass.set_vertex_buffer(1, erba.istanze.slice(..));
            pass.set_index_buffer(erba.indici.slice(..), wgpu::IndexFormat::Uint32);
            pass.draw_indexed(0..erba.n_indici, 0, 0..n);
        }
    }

    /// Render completo: ombre -> riflessi -> HDR -> bloom -> post.
    /// `usa_finale`: post sulla texture interna (finestra egui, poi blit);
    /// altrimenti post diretto su `output` (screenshot).
    #[allow(clippy::too_many_arguments)]
    pub fn render(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        output: Option<&wgpu::TextureView>,
        vista: &Vista,
        scena: &Scena,
        muro: TextureMuro,
        tetto: TextureTetto,
        imp: &Impostazioni,
        viewport: (u32, u32),
    ) {
        self.assicura_cache(device, scena, imp.stagione);
        self.assicura_target(device, viewport, imp.qualita);
        let target = self.target.as_ref().unwrap();
        let (sole_dir, sole_colore, sole_intensita, ambiente) = imp.sole();
        let giorno = ((imp.ora - 6.0) / 12.0 * std::f32::consts::PI)
            .sin()
            .clamp(0.0, 1.0);
        let (piano_riflesso, centro_ombra, raggio_ombra) = scena.ambiente();
        let occhio_sole = [
            centro_ombra[0] + sole_dir[0] * 55.0,
            centro_ombra[1] + sole_dir[1] * 55.0,
            centro_ombra[2] + sole_dir[2] * 55.0,
        ];
        let shadow_vp = mat_mul(
            &orto(raggio_ombra, 5.0, 120.0),
            &guarda(occhio_sole, centro_ombra, [0.0, 1.0, 0.0]),
        );
        // Camera specchiata sul piano del riflesso
        let specchia = |p: [f32; 3]| [p[0], 2.0 * piano_riflesso - p[1], p[2]];
        let aspect = viewport.0 as f32 / viewport.1.max(1) as f32;
        let reflection_vp = mat_mul(
            &prospettiva(45f32.to_radians(), aspect, 0.1, 220.0),
            &guarda(
                specchia(vista.eye),
                specchia(vista.target),
                [0.0, -1.0, 0.0],
            ),
        );

        let opzioni = [
            if imp.ombre { 1.0 } else { 0.0 },
            if imp.pbr { 1.0 } else { 0.0 },
            if imp.riflessi { 1.0 } else { 0.0 },
            piano_riflesso,
        ];
        let uniform = UniformScena {
            mvp: vista.mvp,
            shadow_vp,
            reflection_vp,
            luce: [sole_dir[0], sole_dir[1], sole_dir[2], ambiente],
            luce_colore: [
                sole_colore[0],
                sole_colore[1],
                sole_colore[2],
                sole_intensita,
            ],
            camera: [vista.eye[0], vista.eye[1], vista.eye[2], imp.tempo],
            opzioni,
            clip: [0.0, 0.0, 0.0, 0.0],
        };
        queue.write_buffer(&self.uniform_scena, 0, bytemuck::bytes_of(&uniform));
        let uniform_riflesso = UniformScena {
            mvp: reflection_vp,
            opzioni: [opzioni[0], opzioni[1], 0.0, piano_riflesso],
            clip: [1.0, piano_riflesso - 0.03, 0.0, 0.0],
            camera: [
                vista.eye[0],
                2.0 * piano_riflesso - vista.eye[1],
                vista.eye[2],
                imp.tempo,
            ],
            ..uniform
        };
        queue.write_buffer(
            &self.uniform_riflesso,
            0,
            bytemuck::bytes_of(&uniform_riflesso),
        );
        queue.write_buffer(
            &self.uniform_ombra,
            0,
            bytemuck::bytes_of(&UniformSemplice { mvp: shadow_vp }),
        );
        let (_, _, _, _, passi_nebbia, frazione_erba) = imp.qualita.parametri();
        let uniform_post = UniformPost {
            inv_vp: vista.inv_vp,
            camera: [vista.eye[0], vista.eye[1], vista.eye[2], imp.tempo],
            opzioni: [
                if imp.nebbia { 1.0 } else { 0.0 },
                if imp.bloom { 1.0 } else { 0.0 },
                if imp.grading_on { 1.0 } else { 0.0 },
                passi_nebbia as f32,
            ],
            nebbia: [
                imp.nebbia_densita,
                0.10,
                if imp.nebbia_guerra { 1.0 } else { 0.0 },
                imp.nebbia_guerra_raggio,
            ],
            colore_nebbia: [
                imp.nebbia_colore[0] * (0.25 + giorno * 0.9),
                imp.nebbia_colore[1] * (0.25 + giorno * 0.9),
                imp.nebbia_colore[2] * (0.30 + giorno * 0.9),
                1.0,
            ],
            grading: [
                imp.esposizione,
                imp.contrasto,
                imp.saturazione,
                imp.temperatura,
            ],
            sole: [sole_dir[0], sole_dir[1], sole_dir[2], imp.bloom_intensita],
        };
        queue.write_buffer(&self.uniform_post, 0, bytemuck::bytes_of(&uniform_post));
        // Parametri bloom: bright, blur H, blur V, down, blur H, blur V, ...
        let bloom_params: [[f32; 4]; 11] = [
            [imp.bloom_soglia, 0.0, 0.0, 0.0],
            [0.0, 1.0, 1.0, 0.0],
            [0.0, 1.0, 0.0, 1.0],
            [-10.0, 0.0, 0.0, 0.0],
            [0.0, 1.0, 1.0, 0.0],
            [0.0, 1.0, 0.0, 1.0],
            [-10.0, 0.0, 0.0, 0.0],
            [0.0, 1.0, 1.0, 0.0],
            [0.0, 1.0, 0.0, 1.0],
            [-10.0, 0.0, 0.0, 0.0],
            [-10.0, 0.0, 0.0, 0.0],
        ];
        for (buffer, parametri) in self.uniform_bloom.iter().zip(bloom_params) {
            queue.write_buffer(buffer, 0, bytemuck::bytes_of(&UniformBloom { parametri }));
        }

        let cielo_clear = wgpu::Color {
            r: (0.10 + giorno * 0.45) as f64,
            g: (0.14 + giorno * 0.54) as f64,
            b: (0.30 + giorno * 0.55) as f64,
            a: 1.0,
        };

        // 1) Shadow map
        if imp.ombre {
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("pass ombre"),
                color_attachments: &[],
                depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
                    view: &target.ombra_view,
                    depth_ops: Some(wgpu::Operations {
                        load: wgpu::LoadOp::Clear(1.0),
                        store: wgpu::StoreOp::Store,
                    }),
                    stencil_ops: None,
                }),
                timestamp_writes: None,
                occlusion_query_set: None,
            });
            pass.set_pipeline(&self.pipeline_ombra);
            // bind group ombra creato al volo: layout piccolo, una uniform
            let bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("bind ombra"),
                layout: &self.layout_ombra,
                entries: &[wgpu::BindGroupEntry {
                    binding: 0,
                    resource: self.uniform_ombra.as_entire_binding(),
                }],
            });
            pass.set_bind_group(0, &bind, &[]);
            for gruppo in &self.cache_scena.as_ref().expect("cache scena").1 {
                if matches!(gruppo.materiale, Materiale::Cielo | Materiale::Acqua) {
                    continue;
                }
                pass.set_vertex_buffer(0, gruppo.vertici.slice(..));
                pass.set_index_buffer(gruppo.indici.slice(..), wgpu::IndexFormat::Uint32);
                pass.draw_indexed(0..gruppo.n_indici, 0, 0..1);
            }
        }

        // 2) Riflesso planare
        if imp.riflessi {
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("pass riflesso planare"),
                color_attachments: &[
                    Some(wgpu::RenderPassColorAttachment {
                        view: &target.riflessione_view,
                        resolve_target: None,
                        ops: wgpu::Operations {
                            load: wgpu::LoadOp::Clear(cielo_clear),
                            store: wgpu::StoreOp::Store,
                        },
                    }),
                    Some(wgpu::RenderPassColorAttachment {
                        view: &target.riflessione_profondita_view,
                        resolve_target: None,
                        ops: wgpu::Operations {
                            load: wgpu::LoadOp::Clear(wgpu::Color::WHITE),
                            store: wgpu::StoreOp::Store,
                        },
                    }),
                ],
                depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
                    view: &target.riflessione_depth_view,
                    depth_ops: Some(wgpu::Operations {
                        load: wgpu::LoadOp::Clear(1.0),
                        store: wgpu::StoreOp::Store,
                    }),
                    stencil_ops: None,
                }),
                timestamp_writes: None,
                occlusion_query_set: None,
            });
            self.disegna_scena(
                &mut pass,
                muro,
                tetto,
                &target.bind_riflesso,
                frazione_erba * 0.5,
                true,
            );
        }

        // 3) Scena HDR
        {
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("pass scena hdr"),
                color_attachments: &[
                    Some(wgpu::RenderPassColorAttachment {
                        view: &target.hdr_view,
                        resolve_target: None,
                        ops: wgpu::Operations {
                            load: wgpu::LoadOp::Clear(cielo_clear),
                            store: wgpu::StoreOp::Store,
                        },
                    }),
                    Some(wgpu::RenderPassColorAttachment {
                        view: &target.profondita_view,
                        resolve_target: None,
                        ops: wgpu::Operations {
                            load: wgpu::LoadOp::Clear(wgpu::Color::WHITE),
                            store: wgpu::StoreOp::Store,
                        },
                    }),
                ],
                depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
                    view: &target.depth_view,
                    depth_ops: Some(wgpu::Operations {
                        load: wgpu::LoadOp::Clear(1.0),
                        store: wgpu::StoreOp::Store,
                    }),
                    stencil_ops: None,
                }),
                timestamp_writes: None,
                occlusion_query_set: None,
            });
            self.disegna_scena(
                &mut pass,
                muro,
                tetto,
                &target.bind_scena,
                frazione_erba,
                false,
            );
        }

        // 4) Bloom a 3 scale
        if imp.bloom {
            let destinazioni: [&wgpu::TextureView; 11] = [
                &target.bloom_views[0],
                &target.bloom_tmp_views[0],
                &target.bloom_views[0],
                &target.bloom_views[1],
                &target.bloom_tmp_views[1],
                &target.bloom_views[1],
                &target.bloom_views[2],
                &target.bloom_tmp_views[2],
                &target.bloom_views[2],
                &target.bloom_views[1],
                &target.bloom_views[0],
            ];
            for (i, destinazione) in destinazioni.iter().enumerate() {
                let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                    label: Some(&format!("pass bloom {i}")),
                    color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                        view: destinazione,
                        resolve_target: None,
                        ops: wgpu::Operations {
                            load: if i >= 9 {
                                wgpu::LoadOp::Load
                            } else {
                                wgpu::LoadOp::Clear(wgpu::Color::BLACK)
                            },
                            store: wgpu::StoreOp::Store,
                        },
                    })],
                    depth_stencil_attachment: None,
                    timestamp_writes: None,
                    occlusion_query_set: None,
                });
                pass.set_pipeline(if i >= 9 {
                    &self.pipeline_bloom_add
                } else {
                    &self.pipeline_bloom
                });
                pass.set_bind_group(0, &target.bind_bloom[i], &[]);
                pass.draw(0..3, 0..1);
            }
        }

        // 5) Post: nebbia volumetrica + bloom + grading
        let destinazione = output.unwrap_or(&target.finale_view);
        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("pass post"),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: destinazione,
                resolve_target: None,
                ops: wgpu::Operations {
                    load: wgpu::LoadOp::Clear(wgpu::Color::BLACK),
                    store: wgpu::StoreOp::Store,
                },
            })],
            depth_stencil_attachment: None,
            timestamp_writes: None,
            occlusion_query_set: None,
        });
        pass.set_pipeline(&self.pipeline_post);
        pass.set_bind_group(0, &target.bind_post[imp.grading.indice()], &[]);
        pass.draw(0..3, 0..1);
    }

    /// Blit della texture finale nel pass egui (finestra nativa).
    pub fn blit(&self, pass: &mut wgpu::RenderPass<'_>) {
        if let Some(target) = &self.target {
            pass.set_pipeline(&self.pipeline_blit);
            pass.set_bind_group(0, &target.bind_blit, &[]);
            pass.draw(0..3, 0..1);
        }
    }

    pub fn dimensione_render(&self) -> Option<(u32, u32)> {
        self.target.as_ref().map(|t| t.dim_render)
    }
}

#[cfg(test)]
mod test_renderer {
    use super::*;

    #[test]
    fn qualita_tetto_pixel_5k() {
        // Monitor 5K 5120x2880: anche Ultra resta sotto il tetto dichiarato.
        for q in [
            Qualita::Bassa,
            Qualita::Media,
            Qualita::Alta,
            Qualita::Ultra,
        ] {
            let (w, h) = q.dimensione_render(5120, 2880);
            let (_, tetto, ..) = q.parametri();
            assert!((w * h) as f32 <= tetto * 1.05, "{q:?}: {w}x{h}");
        }
        let (w, h) = Qualita::Bassa.dimensione_render(1280, 800);
        assert!(w < 1280 && h < 800);
    }

    #[test]
    fn lut_grading_valide() {
        for g in Grading::TUTTI {
            let lut = genera_lut(g);
            assert_eq!(lut.len(), 32 * 32 * 32 * 4);
        }
        // Neutro = identita' agli angoli
        let lut = genera_lut(Grading::Neutro);
        assert_eq!(&lut[0..3], &[0, 0, 0]);
        let ultimo = lut.len() - 4;
        assert_eq!(&lut[ultimo..ultimo + 3], &[255, 255, 255]);
    }

    #[test]
    fn inversa_matrice() {
        let m = mat_mul(
            &prospettiva(0.8, 1.6, 0.1, 100.0),
            &guarda([5.0, 4.0, 8.0], [0.0, 1.0, 0.0], [0.0, 1.0, 0.0]),
        );
        let prodotto = mat_mul(&m, &inverti(&m));
        for col in 0..4 {
            for row in 0..4 {
                let atteso = if col == row { 1.0 } else { 0.0 };
                assert!((prodotto[col * 4 + row] - atteso).abs() < 1e-3);
            }
        }
    }
}
