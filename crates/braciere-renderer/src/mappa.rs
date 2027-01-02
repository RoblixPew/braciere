//! Conversione mappa 4.3 (JSON compatto preparato dalla glue JS)
//! -> scena editor 5.0 renderizzabile da `renderer`.
//!
//! La glue (`src/js/renderer50.js`) legge le stesse sorgenti della
//! vista Three.js: DM da `window.state`, giocatori SOLO dallo
//! snapshot sanificato (pedine nascoste/sotto nebbia già filtrate
//! lì, come in map3d.js). Qui arrivano coordinate già in quadretti
//! con origine al centro mappa (convenzione `worldToScene` 4.3),
//! tetti di conteggio già applicati lato JS e ri-applicati qui:
//! il JSON è input non fidato, ogni numero è clampato finito.
//!
//! Formato (tutti i campi opzionali tranne quelli usati):
//! ```json
//! {"tema":"fantasy|cyberpunk|misto",
//!  "preset":"citta|isola|dungeon|casa|edificio|null",
//!  "seme":42, "inquadratura":[yaw,pitch,distanza,tx,ty,tz],
//!  "stanze":[{"x":0,"z":0,"w":6,"h":4}],
//!  "muri":[{"x1":-3,"z1":-2,"x2":3,"z2":-2,"lvl":0,"col":"#8a7150","spessore":0.16}],
//!  "oggetti":[{"kind":"torcia","x":1,"z":1,"rot":0,"size":1,"lvl":0,"col":"#e86e28","mat":"ferro"}],
//!  "pedine":[{"id":1,"nome":"Aria","x":0,"z":0,"rot":0,"scala":1,
//!             "colore":"#d96c2c","tipo":"eroe","variante":0,"arma":"spada",
//!             "scudo":false,"aura":[1,0.6,0.2,1.2,0.8],"condizioni":[],
//!             "pv":10,"pvMax":10,"nascosta":false,
//!             "primario":"#888","secondario":"#444","pelle":"#e8b88a","accento":"#d96c2c"}]}
//! ```
//! `preset` non nullo = scena generata 5.0 (città/isola organica/
//! dungeon/casa con edifici a piani/tetti/finestre, o preset
//! edificio) con sopra le pedine della mappa; nullo = la mappa
//! vera: pavimenti stanza, muri estrusi, oggetti editor, pedine.

use crate::edifici::Tema;
use crate::editor::{
    preset_casa, preset_citta, preset_dungeon, preset_isola, Elemento, MaterialeElemento,
    PedinaSalvata, StatoEditor, TipoElemento,
};
use crate::scena::{Preset, Scena};
use serde_json::Value;

pub const MAX_STANZE: usize = 200;
pub const MAX_MURI: usize = 900;
pub const MAX_OGGETTI: usize = 250;
pub const MAX_PEDINE: usize = 80;

fn num(v: &Value, chiave: &str, default: f32) -> f32 {
    v.get(chiave)
        .and_then(|x| x.as_f64())
        .map(|x| x as f32)
        .filter(|x| x.is_finite())
        .unwrap_or(default)
}

fn coord(v: &Value, chiave: &str) -> f32 {
    num(v, chiave, 0.0).clamp(-200.0, 200.0)
}

fn testo<'a>(v: &'a Value, chiave: &str) -> &'a str {
    v.get(chiave).and_then(|x| x.as_str()).unwrap_or("")
}

/// "#rgb" / "#rrggbb" -> lineare approssimato (sRGB^2.2 come i
/// colori vertice del prototipo); assente/invalido -> default.
fn colore(v: &Value, chiave: &str, default: [f32; 3]) -> [f32; 3] {
    let s = testo(v, chiave).trim().trim_start_matches('#');
    let espanso;
    let s = if s.len() == 3 {
        espanso = s.chars().flat_map(|c| [c, c]).collect::<String>();
        &espanso
    } else {
        s
    };
    if s.len() != 6 || !s.chars().all(|c| c.is_ascii_hexdigit()) {
        return default;
    }
    let canale = |i: usize| {
        let n = u8::from_str_radix(&s[i..i + 2], 16).unwrap_or(0) as f32 / 255.0;
        n.powf(2.2)
    };
    [canale(0), canale(2), canale(4)]
}

fn elemento(
    id: u64,
    tipo: TipoElemento,
    x: f32,
    z: f32,
    rotazione: f32,
    scala: [f32; 3],
    colore: [f32; 3],
    materiale: MaterialeElemento,
    piano: i32,
) -> Elemento {
    Elemento {
        id,
        nome: tipo.nome().into(),
        tipo,
        variante: 0,
        x,
        z,
        piano,
        altezza: 0.0,
        rotazione,
        scala,
        colore,
        colore_secondario: [colore[0] * 0.7, colore[1] * 0.7, colore[2] * 0.7],
        materiale,
        emissivo: 0.0,
    }
}

/// Materiale elemento dal campo `mat` 4.3 (finiture BUILD_TOOLS).
fn materiale_da_mat(mat: &str, kind: &str) -> MaterialeElemento {
    match mat {
        "legno" => MaterialeElemento::Legno,
        "terracotta" => MaterialeElemento::Tegole,
        "ferro" | "oro" | "acciaio-neon" => MaterialeElemento::Metallo,
        "vetro-arcano" => MaterialeElemento::Vetro,
        "marmo" | "pietra" => MaterialeElemento::Pietra,
        _ => match kind {
            "albero" | "pino" | "palma" | "cespuglio" | "fungo" | "albero-morto" => {
                MaterialeElemento::Erba
            }
            "tenda" | "tappeto" | "bancarella" => MaterialeElemento::Tessuto,
            "cristallo" | "finestra" => MaterialeElemento::Vetro,
            _ => MaterialeElemento::Pietra,
        },
    }
}

/// Oggetto costruzione 4.3 (`kind` BUILD_TOOLS) -> posizionabile
/// editor 5.0. Kind sconosciuti -> Cassa (mai sparire in silenzio:
/// la glue conta e dichiara i mappati approssimati).
fn tipo_da_kind(kind: &str) -> TipoElemento {
    use TipoElemento::*;
    match kind {
        "porta" => Porta,
        "muro" => Muro,
        "tetto" => TettoFaldata,
        "colonna" | "camino" | "stele" | "incudine" | "rastrelliera" | "bersaglio" => Colonna,
        "finestra" => Finestra,
        "cancello" | "recinzione" => Recinzione,
        "ponte" => Ponte,
        "scala" => Scala,
        "tenda" | "bancarella" => Tenda,
        "pozzo" => Pozzo,
        "fontana" => Fontana,
        "tavolo" => Tavolo,
        "sedia" => Sedia,
        "trono" => Trono,
        "letto" => Letto,
        "libreria" => Scaffale,
        "tappeto" => Pavimento,
        "baule" | "cassa" | "sacco" | "pentolone" | "gabbia" | "trappola" => Cassa,
        "barile" => Barile,
        "carro" | "barca" => Carro,
        "torcia" | "fuoco" => Torcia,
        "braciere" => Braciere,
        "lampione" => Lampione,
        "altare" | "sarcofago" => Altare,
        "statua" | "lapide" => Statua,
        "cristallo" => Cristallo,
        "albero" | "albero-morto" | "fungo" => Albero,
        "pino" => Pino,
        "palma" => Palma,
        "cespuglio" => Cespuglio,
        "roccia" => Roccia,
        _ => Cassa,
    }
}

fn pedina_da_json(v: &Value, indice: usize) -> PedinaSalvata {
    let colore_base = colore(v, "colore", [0.85, 0.42, 0.17]);
    let aura = v.get("aura").and_then(|a| a.as_array()).and_then(|a| {
        if a.len() < 5 {
            return None;
        }
        let mut out = [0.0f32; 5];
        for (i, x) in a.iter().take(5).enumerate() {
            out[i] = x.as_f64().filter(|n| n.is_finite()).unwrap_or(0.0) as f32;
        }
        Some(out)
    });
    PedinaSalvata {
        id: v
            .get("id")
            .and_then(|x| x.as_u64())
            .unwrap_or(indice as u64 + 1),
        nome: {
            let n = testo(v, "nome");
            if n.is_empty() { "Pedina" } else { n }
                .chars()
                .take(60)
                .collect()
        },
        mappa: 1,
        piano: num(v, "lvl", 0.0).clamp(-2.0, 8.0) as i32,
        x: coord(v, "x"),
        y: coord(v, "z"),
        rotazione: num(v, "rot", 0.0).to_radians(),
        scala: num(v, "scala", 1.0).clamp(0.4, 3.0),
        elevazione: 0.0,
        colore: colore_base,
        pv: num(v, "pv", 10.0).clamp(-999.0, 9999.0) as i32,
        pv_max: num(v, "pvMax", 10.0).clamp(1.0, 9999.0) as i32,
        nascosta: v.get("nascosta").and_then(|x| x.as_bool()).unwrap_or(false),
        tipo: {
            let t = testo(v, "tipo");
            if t.is_empty() { "eroe" } else { t }.into()
        },
        variante: num(v, "variante", 0.0).clamp(0.0, 15.0) as u32,
        primario: colore(v, "primario", colore_base),
        secondario: colore(v, "secondario", [0.25, 0.22, 0.20]),
        pelle: colore(v, "pelle", [0.82, 0.62, 0.46]),
        accento: colore(v, "accento", colore_base),
        arma: {
            let a = testo(v, "arma");
            if a.is_empty() { "nessuna" } else { a }.into()
        },
        scudo: v.get("scudo").and_then(|x| x.as_bool()).unwrap_or(false),
        aura,
        condizioni: v
            .get("condizioni")
            .and_then(|c| c.as_array())
            .map(|c| {
                c.iter()
                    .take(8)
                    .filter_map(|x| x.as_str().map(|s| s.chars().take(24).collect()))
                    .collect()
            })
            .unwrap_or_default(),
    }
}

/// Scena + conteggi effettivi (per il pannello/diagnostica glue).
pub struct ScenaMappa {
    pub scena: Scena,
    pub elementi: usize,
    pub pedine: usize,
    pub preset: Option<String>,
}

pub fn scena_da_json(json: &str) -> Result<ScenaMappa, String> {
    if json.len() > 2_000_000 {
        return Err("scena troppo grande".into());
    }
    let v: Value = serde_json::from_str(json).map_err(|e| format!("JSON scena: {e}"))?;
    let tema = Tema::da_nome(testo(&v, "tema")).unwrap_or(Tema::Fantasy);
    let seme = v.get("seme").and_then(|x| x.as_u64()).unwrap_or(42);
    let pedine_json: Vec<PedinaSalvata> = v
        .get("pedine")
        .and_then(|p| p.as_array())
        .map(|p| {
            p.iter()
                .take(MAX_PEDINE)
                .enumerate()
                .map(|(i, x)| pedina_da_json(x, i))
                .collect()
        })
        .unwrap_or_default();
    let n_pedine = pedine_json.len();

    // Preset generati 5.0: la scena la costruisce l'editor, le
    // pedine della mappa si aggiungono sopra (posizioni mappa).
    let preset = testo(&v, "preset");
    if !preset.is_empty() {
        let mut stato = match preset {
            "citta" | "città" => preset_citta(tema, seme),
            "isola" => preset_isola(tema, seme),
            "dungeon" => preset_dungeon(tema, seme),
            "casa" => preset_casa(tema, seme),
            "edificio" => {
                // Preset scena storico: edificio con tetto/finestre.
                let pedine = pedine_json.iter().map(|p| p.into()).collect();
                return Ok(ScenaMappa {
                    scena: Scena::Composta {
                        base: Box::new(Scena::Preset(Preset::Edificio)),
                        pedine,
                        pedina_selezionata: None,
                    },
                    elementi: 0,
                    pedine: n_pedine,
                    preset: Some(preset.into()),
                });
            }
            altro => return Err(format!("preset sconosciuto: {altro}")),
        };
        let elementi = stato.elementi.len();
        if n_pedine > 0 {
            stato.pedine = pedine_json;
        }
        return Ok(ScenaMappa {
            scena: Scena::Editor {
                stato: Box::new(stato),
                selezionato: None,
                pedina_selezionata: None,
            },
            elementi,
            pedine: n_pedine,
            preset: Some(preset.into()),
        });
    }

    // Mappa vera 4.3 -> elementi editor.
    let mut stato = StatoEditor::nuovo("Mappa", tema);
    stato.seme = seme;
    if let Some(i) = v.get("inquadratura").and_then(|x| x.as_array()) {
        if i.len() >= 6 {
            for (k, x) in i.iter().take(6).enumerate() {
                if let Some(n) = x.as_f64().filter(|n| n.is_finite()) {
                    stato.inquadratura[k] = n as f32;
                }
            }
        }
    }
    let mut id = 1u64;
    let mut prossimo = || {
        let i = id;
        id += 1;
        i
    };

    if let Some(stanze) = v.get("stanze").and_then(|s| s.as_array()) {
        for s in stanze.iter().take(MAX_STANZE) {
            let (w, h) = (
                num(s, "w", 0.0).clamp(0.1, 120.0),
                num(s, "h", 0.0).clamp(0.1, 120.0),
            );
            // Pavimento editor base 4x4 -> scala w/4, h/4.
            stato.elementi.push(elemento(
                prossimo(),
                TipoElemento::Pavimento,
                coord(s, "x"),
                coord(s, "z"),
                0.0,
                [w / 4.0, 1.0, h / 4.0],
                colore(s, "col", [0.72, 0.62, 0.48]),
                MaterialeElemento::Pietra,
                0,
            ));
        }
    }

    if let Some(muri) = v.get("muri").and_then(|m| m.as_array()) {
        for m in muri.iter().take(MAX_MURI) {
            let (x1, z1, x2, z2) = (
                coord(m, "x1"),
                coord(m, "z1"),
                coord(m, "x2"),
                coord(m, "z2"),
            );
            let (dx, dz) = (x2 - x1, z2 - z1);
            let len = (dx * dx + dz * dz).sqrt();
            if len < 0.02 {
                continue;
            }
            // Muro editor base 4 x 2.6 x 0.4; rotazione: +x locale
            // -> (cos, -sin) nel piano xz (fondi_trasformato).
            let altezza = num(m, "altezza", 1.12).clamp(0.1, 3.0);
            let spessore = num(m, "spessore", 0.16).clamp(0.05, 0.8);
            stato.elementi.push(elemento(
                prossimo(),
                TipoElemento::Muro,
                (x1 + x2) / 2.0,
                (z1 + z2) / 2.0,
                (-dz).atan2(dx),
                [len / 4.0, altezza / 2.6, spessore / 0.4],
                colore(m, "col", [0.55, 0.44, 0.32]),
                materiale_da_mat(testo(m, "mat"), "muro"),
                num(m, "lvl", 0.0).clamp(-2.0, 8.0) as i32,
            ));
        }
    }

    if let Some(oggetti) = v.get("oggetti").and_then(|o| o.as_array()) {
        for o in oggetti.iter().take(MAX_OGGETTI) {
            let kind = testo(o, "kind");
            let tipo = tipo_da_kind(kind);
            let size = num(o, "size", 1.0).clamp(0.2, 4.0);
            let mut e = elemento(
                prossimo(),
                tipo,
                coord(o, "x"),
                coord(o, "z"),
                -num(o, "rot", 0.0).to_radians(),
                [size, size, size],
                colore(o, "col", [0.6, 0.5, 0.4]),
                materiale_da_mat(testo(o, "mat"), kind),
                num(o, "lvl", 0.0).clamp(-2.0, 8.0) as i32,
            );
            if matches!(
                tipo,
                TipoElemento::Torcia
                    | TipoElemento::Braciere
                    | TipoElemento::Lampione
                    | TipoElemento::Finestra
                    | TipoElemento::Cristallo
            ) {
                e.emissivo = 1.4;
            }
            stato.elementi.push(e);
        }
    }

    let elementi = stato.elementi.len();
    stato.pedine = pedine_json;
    stato.prossimo_id = id;
    Ok(ScenaMappa {
        scena: Scena::Editor {
            stato: Box::new(stato),
            selezionato: None,
            pedina_selezionata: None,
        },
        elementi,
        pedine: n_pedine,
        preset: None,
    })
}

#[cfg(test)]
mod test {
    use super::*;
    use crate::scena::costruisci_scena;

    #[test]
    fn mappa_vera_diventa_scena_editor_con_pedine() {
        let json = r##"{"tema":"fantasy",
          "stanze":[{"x":0,"z":0,"w":8,"h":6}],
          "muri":[{"x1":-4,"z1":-3,"x2":4,"z2":-3,"col":"#8a7150"}],
          "oggetti":[{"kind":"torcia","x":2,"z":1,"col":"#e86e28","mat":"ferro"},
                     {"kind":"porta","x":0,"z":-3,"rot":0},
                     {"kind":"sconosciuto","x":-2,"z":0}],
          "pedine":[{"id":7,"nome":"Aria","x":1,"z":0.5,"tipo":"eroe","arma":"spada",
                     "colore":"#d96c2c","pv":9,"pvMax":12}]}"##;
        let out = scena_da_json(json).unwrap();
        assert_eq!(out.elementi, 5);
        assert_eq!(out.pedine, 1);
        let gruppi = costruisci_scena(&out.scena, crate::vegetazione::Stagione::Estate);
        let vertici: usize = gruppi.iter().map(|(_, v, _)| v.len()).sum();
        assert!(vertici > 3000, "{vertici} vertici");
        for (_, v, i) in &gruppi {
            assert!(i.iter().all(|idx| (*idx as usize) < v.len()));
            assert!(v.iter().all(|x| x.pos.iter().all(|c| c.is_finite())));
        }
    }

    #[test]
    fn preset_e_input_ostile_clampati() {
        let out = scena_da_json(r#"{"preset":"isola","seme":7,"pedine":[]}"#).unwrap();
        assert_eq!(out.preset.as_deref(), Some("isola"));
        assert!(out.elementi >= 12);
        assert!(scena_da_json(r#"{"preset":"nope"}"#).is_err());
        assert!(scena_da_json("non json").is_err());
        // Coordinate enormi/NaN testuali non rompono la geometria.
        let out = scena_da_json(
            r#"{"muri":[{"x1":1e30,"z1":0,"x2":-1e30,"z2":0}],"pedine":[{"x":1e30,"z":0}]}"#,
        )
        .unwrap();
        let gruppi = costruisci_scena(&out.scena, crate::vegetazione::Stagione::Estate);
        assert!(gruppi
            .iter()
            .all(|(_, v, _)| v.iter().all(|x| x.pos.iter().all(|c| c.is_finite()))));
    }
}
