//! Editor mappa 5.0 (blocco A): posizionabili ampi sui parametrici.
//!
//! Elementi piazzabili/spostabili/ruotabili/scalabili/eliminabili con
//! snap griglia, undo/redo, colore/materiale/emissivo per elemento,
//! preset città/isola/dungeon/casa generati nell'editor e
//! salvataggio/caricamento scena in formato JSON versionato
//! (`braciere-scena` v1, campi sconosciuti tollerati).
//!
//! Gli edifici posizionabili riusano gli edifici parametrici veri
//! (`edifici::genera_solo_edificio`: piani, finestre, tetti a falde)
//! trasformati (posizione/rotazione/scala) e fusi nella scena.
//! Le pedine nell'editor sono le stesse del modello canonico
//! (`modello.rs` + `pedine3d.rs`): selezione/drag scrive solo la
//! posizione canonica.

use crate::edifici::{MaterialiEdificio, ParametriEdificio, Tema, TipoEdificio};
use crate::modello::{Arma, Aura, ColoriPedina, CondizioneVisiva, Pedina, Posizione, TipoPedina};
use crate::pedine3d;
use crate::scena::{normalize, Materiale, ScenaBuilder, Vertice};
use serde::{Deserialize, Serialize};

// ---------------------------------------------------------------------------
// Tipi elemento / materiale
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum CategoriaElemento {
    Edifici,
    Struttura,
    Natura,
    Arredi,
    Luci,
    Fantasy,
    Cyberpunk,
}

impl CategoriaElemento {
    pub const TUTTE: [CategoriaElemento; 7] = [
        CategoriaElemento::Edifici,
        CategoriaElemento::Struttura,
        CategoriaElemento::Natura,
        CategoriaElemento::Arredi,
        CategoriaElemento::Luci,
        CategoriaElemento::Fantasy,
        CategoriaElemento::Cyberpunk,
    ];
    pub fn nome(self) -> &'static str {
        match self {
            CategoriaElemento::Edifici => "Edifici",
            CategoriaElemento::Struttura => "Struttura",
            CategoriaElemento::Natura => "Natura",
            CategoriaElemento::Arredi => "Arredi",
            CategoriaElemento::Luci => "Luci",
            CategoriaElemento::Fantasy => "Fantasy",
            CategoriaElemento::Cyberpunk => "Cyberpunk",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum TipoElemento {
    // Edifici parametrici (variante = piani)
    Casa,
    Taverna,
    Tempio,
    Torre,
    Fortezza,
    // Struttura
    Muro,
    MuroAngolo,
    Porta,
    Finestra,
    Colonna,
    Scala,
    Pavimento,
    TettoFaldata,
    Ponte,
    Recinzione,
    // Natura
    Albero,
    Pino,
    Palma,
    Cespuglio,
    Roccia,
    Lago,
    Fiume,
    Collina,
    // Arredi
    Tavolo,
    Sedia,
    Letto,
    Scaffale,
    Barile,
    Cassa,
    Altare,
    Trono,
    Fontana,
    Pozzo,
    // Luci
    Torcia,
    Lampione,
    Braciere,
    Candela,
    // Fantasy
    Statua,
    Obelisco,
    PortaleMagico,
    Cristallo,
    Tenda,
    Carro,
    // Cyberpunk
    NeonInsegna,
    Terminale,
    Antenna,
    BarrieraNeon,
    MacchinaVolante,
    CassaTech,
}

impl TipoElemento {
    pub const TUTTI: [TipoElemento; 49] = [
        TipoElemento::Casa,
        TipoElemento::Taverna,
        TipoElemento::Tempio,
        TipoElemento::Torre,
        TipoElemento::Fortezza,
        TipoElemento::Muro,
        TipoElemento::MuroAngolo,
        TipoElemento::Porta,
        TipoElemento::Finestra,
        TipoElemento::Colonna,
        TipoElemento::Scala,
        TipoElemento::Pavimento,
        TipoElemento::TettoFaldata,
        TipoElemento::Ponte,
        TipoElemento::Recinzione,
        TipoElemento::Albero,
        TipoElemento::Pino,
        TipoElemento::Palma,
        TipoElemento::Cespuglio,
        TipoElemento::Roccia,
        TipoElemento::Lago,
        TipoElemento::Fiume,
        TipoElemento::Collina,
        TipoElemento::Tavolo,
        TipoElemento::Sedia,
        TipoElemento::Letto,
        TipoElemento::Scaffale,
        TipoElemento::Barile,
        TipoElemento::Cassa,
        TipoElemento::Altare,
        TipoElemento::Trono,
        TipoElemento::Fontana,
        TipoElemento::Pozzo,
        TipoElemento::Torcia,
        TipoElemento::Lampione,
        TipoElemento::Braciere,
        TipoElemento::Candela,
        TipoElemento::Statua,
        TipoElemento::Obelisco,
        TipoElemento::PortaleMagico,
        TipoElemento::Cristallo,
        TipoElemento::Tenda,
        TipoElemento::Carro,
        TipoElemento::NeonInsegna,
        TipoElemento::Terminale,
        TipoElemento::Antenna,
        TipoElemento::BarrieraNeon,
        TipoElemento::MacchinaVolante,
        TipoElemento::CassaTech,
    ];

    pub fn nome(self) -> &'static str {
        match self {
            TipoElemento::Casa => "Casa",
            TipoElemento::Taverna => "Taverna",
            TipoElemento::Tempio => "Tempio",
            TipoElemento::Torre => "Torre",
            TipoElemento::Fortezza => "Fortezza",
            TipoElemento::Muro => "Muro",
            TipoElemento::MuroAngolo => "Muro ad angolo",
            TipoElemento::Porta => "Porta",
            TipoElemento::Finestra => "Finestra",
            TipoElemento::Colonna => "Colonna",
            TipoElemento::Scala => "Scala",
            TipoElemento::Pavimento => "Pavimento",
            TipoElemento::TettoFaldata => "Tetto a falde",
            TipoElemento::Ponte => "Ponte",
            TipoElemento::Recinzione => "Recinzione",
            TipoElemento::Albero => "Albero",
            TipoElemento::Pino => "Pino",
            TipoElemento::Palma => "Palma",
            TipoElemento::Cespuglio => "Cespuglio",
            TipoElemento::Roccia => "Roccia",
            TipoElemento::Lago => "Lago",
            TipoElemento::Fiume => "Fiume",
            TipoElemento::Collina => "Collina",
            TipoElemento::Tavolo => "Tavolo",
            TipoElemento::Sedia => "Sedia",
            TipoElemento::Letto => "Letto",
            TipoElemento::Scaffale => "Scaffale",
            TipoElemento::Barile => "Barile",
            TipoElemento::Cassa => "Cassa",
            TipoElemento::Altare => "Altare",
            TipoElemento::Trono => "Trono",
            TipoElemento::Fontana => "Fontana",
            TipoElemento::Pozzo => "Pozzo",
            TipoElemento::Torcia => "Torcia",
            TipoElemento::Lampione => "Lampione",
            TipoElemento::Braciere => "Braciere",
            TipoElemento::Candela => "Candela",
            TipoElemento::Statua => "Statua",
            TipoElemento::Obelisco => "Obelisco",
            TipoElemento::PortaleMagico => "Portale magico",
            TipoElemento::Cristallo => "Cristallo",
            TipoElemento::Tenda => "Tenda",
            TipoElemento::Carro => "Carro",
            TipoElemento::NeonInsegna => "Insegna neon",
            TipoElemento::Terminale => "Terminale",
            TipoElemento::Antenna => "Antenna",
            TipoElemento::BarrieraNeon => "Barriera neon",
            TipoElemento::MacchinaVolante => "Macchina volante",
            TipoElemento::CassaTech => "Cassa tech",
        }
    }

    pub fn categoria(self) -> CategoriaElemento {
        use TipoElemento::*;
        match self {
            Casa | Taverna | Tempio | Torre | Fortezza => CategoriaElemento::Edifici,
            Muro | MuroAngolo | Porta | Finestra | Colonna | Scala | Pavimento | TettoFaldata
            | Ponte | Recinzione => CategoriaElemento::Struttura,
            Albero | Pino | Palma | Cespuglio | Roccia | Lago | Fiume | Collina => {
                CategoriaElemento::Natura
            }
            Tavolo | Sedia | Letto | Scaffale | Barile | Cassa | Altare | Trono | Fontana
            | Pozzo => CategoriaElemento::Arredi,
            Torcia | Lampione | Braciere | Candela => CategoriaElemento::Luci,
            Statua | Obelisco | PortaleMagico | Cristallo | Tenda | Carro => {
                CategoriaElemento::Fantasy
            }
            NeonInsegna | Terminale | Antenna | BarrieraNeon | MacchinaVolante | CassaTech => {
                CategoriaElemento::Cyberpunk
            }
        }
    }

    pub fn tipo_edificio(self) -> Option<TipoEdificio> {
        match self {
            TipoElemento::Casa => Some(TipoEdificio::Casa),
            TipoElemento::Taverna => Some(TipoEdificio::Taverna),
            TipoElemento::Tempio => Some(TipoEdificio::Tempio),
            TipoElemento::Torre => Some(TipoEdificio::Torre),
            TipoElemento::Fortezza => Some(TipoEdificio::Fortezza),
            _ => None,
        }
    }

    /// Colori/materiale/scala di default sensati per il tema.
    fn default_per(self, tema: Tema) -> (MaterialeElemento, [f32; 3], [f32; 3], f32) {
        let cyber = tema == Tema::Cyberpunk;
        use TipoElemento::*;
        match self {
            Casa | Taverna | Tempio | Torre | Fortezza => (
                MaterialeElemento::Pietra,
                [1.0, 1.0, 1.0],
                [0.62, 0.16, 0.18],
                0.0,
            ),
            Muro | MuroAngolo | Colonna | Scala | Pavimento | Ponte | Pozzo | Fontana => (
                MaterialeElemento::Pietra,
                [0.72, 0.70, 0.66],
                [0.5, 0.48, 0.45],
                0.0,
            ),
            Porta | Tavolo | Sedia | Letto | Scaffale | Barile | Cassa | Recinzione | Carro => (
                MaterialeElemento::Legno,
                [0.48, 0.33, 0.19],
                [0.36, 0.24, 0.14],
                0.0,
            ),
            Finestra => (
                MaterialeElemento::Vetro,
                if cyber {
                    [0.15, 1.2, 1.4]
                } else {
                    [1.3, 0.95, 0.45]
                },
                [0.4, 0.28, 0.16],
                1.2,
            ),
            TettoFaldata => (
                MaterialeElemento::Tegole,
                [0.62, 0.30, 0.20],
                [0.45, 0.22, 0.16],
                0.0,
            ),
            Albero | Cespuglio => (
                MaterialeElemento::Erba,
                [0.22, 0.48, 0.22],
                [0.38, 0.26, 0.16],
                0.0,
            ),
            Pino => (
                MaterialeElemento::Erba,
                [0.14, 0.36, 0.22],
                [0.34, 0.23, 0.14],
                0.0,
            ),
            Palma => (
                MaterialeElemento::Erba,
                [0.25, 0.58, 0.30],
                [0.55, 0.42, 0.26],
                0.0,
            ),
            Roccia | Collina => (
                MaterialeElemento::Pietra,
                [0.52, 0.50, 0.48],
                [0.42, 0.40, 0.38],
                0.0,
            ),
            Lago | Fiume => (
                MaterialeElemento::Acqua,
                [0.15, 0.45, 0.70],
                [0.75, 0.68, 0.50],
                0.0,
            ),
            Altare | Trono | Statua | Obelisco => (
                MaterialeElemento::Pietra,
                [0.78, 0.76, 0.72],
                [0.75, 0.60, 0.25],
                0.0,
            ),
            Torcia | Braciere | Candela => (
                MaterialeElemento::Legno,
                [1.0, 0.55, 0.15],
                [0.30, 0.22, 0.16],
                1.8,
            ),
            Lampione => (
                MaterialeElemento::Metallo,
                if cyber {
                    [0.2, 1.3, 1.5]
                } else {
                    [1.0, 0.80, 0.45]
                },
                [0.20, 0.20, 0.24],
                1.7,
            ),
            PortaleMagico => (
                MaterialeElemento::Neon,
                [0.45, 0.30, 1.45],
                [0.45, 0.42, 0.50],
                1.6,
            ),
            Cristallo => (
                MaterialeElemento::Vetro,
                [0.45, 0.85, 1.25],
                [0.35, 0.55, 0.85],
                1.1,
            ),
            Tenda => (
                MaterialeElemento::Tessuto,
                [0.65, 0.45, 0.28],
                [0.50, 0.34, 0.20],
                0.0,
            ),
            NeonInsegna => (
                MaterialeElemento::Neon,
                [1.55, 0.20, 0.95],
                [0.12, 0.12, 0.18],
                2.0,
            ),
            Terminale | CassaTech => (
                MaterialeElemento::Metallo,
                [0.25, 0.30, 0.38],
                [0.15, 1.25, 1.45],
                1.2,
            ),
            Antenna | BarrieraNeon => (
                MaterialeElemento::Metallo,
                [0.35, 0.40, 0.48],
                [0.15, 1.35, 1.55],
                1.5,
            ),
            MacchinaVolante => (
                MaterialeElemento::Metallo,
                [0.55, 0.20, 0.65],
                [0.15, 1.30, 1.50],
                1.4,
            ),
        }
    }
}

/// Classe materiale per elemento: texture procedurale (muro/tetto
/// globali scelte da UI) + tinta colore per elemento, oppure colore
/// piatto/emissivo/riflettente. Limite onesto: la texture di base è
/// quella globale della scena, la tinta è per elemento.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum MaterialeElemento {
    Pietra,
    Legno,
    Mattoni,
    Tegole,
    Metallo,
    Vetro,
    Neon,
    Erba,
    Sabbia,
    Acqua,
    Tessuto,
    ColorePiatto,
}

impl MaterialeElemento {
    pub const TUTTI: [MaterialeElemento; 12] = [
        MaterialeElemento::Pietra,
        MaterialeElemento::Legno,
        MaterialeElemento::Mattoni,
        MaterialeElemento::Tegole,
        MaterialeElemento::Metallo,
        MaterialeElemento::Vetro,
        MaterialeElemento::Neon,
        MaterialeElemento::Erba,
        MaterialeElemento::Sabbia,
        MaterialeElemento::Acqua,
        MaterialeElemento::Tessuto,
        MaterialeElemento::ColorePiatto,
    ];
    pub fn nome(self) -> &'static str {
        match self {
            MaterialeElemento::Pietra => "Pietra",
            MaterialeElemento::Legno => "Legno",
            MaterialeElemento::Mattoni => "Mattoni",
            MaterialeElemento::Tegole => "Tegole",
            MaterialeElemento::Metallo => "Metallo",
            MaterialeElemento::Vetro => "Vetro",
            MaterialeElemento::Neon => "Neon",
            MaterialeElemento::Erba => "Erba",
            MaterialeElemento::Sabbia => "Sabbia",
            MaterialeElemento::Acqua => "Acqua",
            MaterialeElemento::Tessuto => "Tessuto",
            MaterialeElemento::ColorePiatto => "Colore piatto",
        }
    }
    /// Materiale renderer + peso texture per le parti "corpo" elemento.
    fn renderer(self) -> (Materiale, f32) {
        match self {
            MaterialeElemento::Pietra | MaterialeElemento::Legno | MaterialeElemento::Mattoni => {
                (Materiale::Muro, 0.75)
            }
            MaterialeElemento::Tegole => (Materiale::Tetto, 0.75),
            MaterialeElemento::Acqua => (Materiale::Acqua, 0.0),
            _ => (Materiale::Piano, 0.0),
        }
    }
}

// ---------------------------------------------------------------------------
// Stato editor (serializzabile)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Elemento {
    pub id: u64,
    pub nome: String,
    pub tipo: TipoElemento,
    /// Variante: per gli edifici è il numero di piani; altrove seme forma.
    #[serde(default)]
    pub variante: u32,
    pub x: f32,
    pub z: f32,
    #[serde(default)]
    pub piano: i32,
    /// Offset verticale sopra il piano (isola, macchina volante...).
    #[serde(default)]
    pub altezza: f32,
    #[serde(default)]
    pub rotazione: f32,
    #[serde(default = "scala_uno")]
    pub scala: [f32; 3],
    pub colore: [f32; 3],
    pub colore_secondario: [f32; 3],
    pub materiale: MaterialeElemento,
    #[serde(default)]
    pub emissivo: f32,
}

fn scala_uno() -> [f32; 3] {
    [1.0, 1.0, 1.0]
}

/// Pedina salvata nella scena editor (specchio serializzabile del
/// modello canonico; conversione esplicita, posizione unica).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PedinaSalvata {
    pub id: u64,
    pub nome: String,
    pub mappa: u32,
    pub piano: i32,
    pub x: f32,
    pub y: f32,
    #[serde(default)]
    pub rotazione: f32,
    #[serde(default = "uno")]
    pub scala: f32,
    #[serde(default)]
    pub elevazione: f32,
    pub colore: [f32; 3],
    pub pv: i32,
    pub pv_max: i32,
    #[serde(default)]
    pub nascosta: bool,
    pub tipo: String,
    #[serde(default)]
    pub variante: u32,
    pub primario: [f32; 3],
    pub secondario: [f32; 3],
    pub pelle: [f32; 3],
    pub accento: [f32; 3],
    pub arma: String,
    #[serde(default)]
    pub scudo: bool,
    #[serde(default)]
    pub aura: Option<[f32; 5]>,
    #[serde(default)]
    pub condizioni: Vec<String>,
}

fn uno() -> f32 {
    1.0
}

impl From<&Pedina> for PedinaSalvata {
    fn from(p: &Pedina) -> Self {
        PedinaSalvata {
            id: p.id,
            nome: p.nome.clone(),
            mappa: p.posizione.mappa,
            piano: p.posizione.piano,
            x: p.posizione.x,
            y: p.posizione.y,
            rotazione: p.rotazione,
            scala: p.scala,
            elevazione: p.elevazione,
            colore: p.colore,
            pv: p.pv,
            pv_max: p.pv_max,
            nascosta: p.nascosta,
            tipo: p.tipo.codice().into(),
            variante: p.variante,
            primario: p.colori.primario,
            secondario: p.colori.secondario,
            pelle: p.colori.pelle,
            accento: p.colori.accento,
            arma: p.arma.codice().into(),
            scudo: p.scudo,
            aura: p
                .aura
                .map(|a| [a.colore[0], a.colore[1], a.colore[2], a.raggio, a.intensita]),
            condizioni: p.condizioni.iter().map(|c| c.codice().into()).collect(),
        }
    }
}

impl From<&PedinaSalvata> for Pedina {
    fn from(s: &PedinaSalvata) -> Self {
        let mut p = Pedina::nuova(
            s.id,
            s.nome.clone(),
            Posizione::nuova(s.mappa, s.piano, s.x, s.y),
        );
        p.rotazione = s.rotazione;
        p.scala = s.scala;
        p.elevazione = s.elevazione;
        p.colore = s.colore;
        p.pv = s.pv;
        p.pv_max = s.pv_max;
        p.nascosta = s.nascosta;
        p.tipo = TipoPedina::da_codice(&s.tipo).unwrap_or(TipoPedina::Eroe);
        p.variante = s.variante;
        p.colori = ColoriPedina {
            primario: s.primario,
            secondario: s.secondario,
            pelle: s.pelle,
            accento: s.accento,
        };
        p.arma = Arma::da_codice(&s.arma).unwrap_or(Arma::Nessuna);
        p.scudo = s.scudo;
        p.aura = s.aura.map(|a| Aura {
            colore: [a[0], a[1], a[2]],
            raggio: a[3],
            intensita: a[4],
        });
        p.condizioni = s
            .condizioni
            .iter()
            .filter_map(|c| CondizioneVisiva::da_codice(c))
            .collect();
        p
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct StatoEditor {
    pub nome: String,
    /// "fantasy" | "cyberpunk" | "misto"
    pub tema: String,
    #[serde(default)]
    pub seme: u64,
    #[serde(default)]
    pub elementi: Vec<Elemento>,
    #[serde(default)]
    pub pedine: Vec<PedinaSalvata>,
    /// yaw, pitch, distanza, target xyz consigliati.
    #[serde(default = "inquadratura_default")]
    pub inquadratura: [f32; 6],
    #[serde(default)]
    pub prossimo_id: u64,
}

fn inquadratura_default() -> [f32; 6] {
    [0.55, 0.50, 26.0, 0.0, 1.0, 0.0]
}

impl StatoEditor {
    pub fn nuovo(nome: &str, tema: Tema) -> Self {
        StatoEditor {
            nome: nome.into(),
            tema: codice_tema(tema).into(),
            seme: 42,
            elementi: Vec::new(),
            pedine: Vec::new(),
            inquadratura: inquadratura_default(),
            prossimo_id: 1,
        }
    }
    pub fn tema(&self) -> Tema {
        Tema::da_nome(&self.tema).unwrap_or(Tema::Fantasy)
    }
    pub fn pedine_modello(&self) -> Vec<Pedina> {
        self.pedine.iter().map(Pedina::from).collect()
    }
    /// Hash stabile per la cache geometria del renderer.
    pub fn chiave(&self) -> u64 {
        fn mescola(mut h: u64, v: u64) -> u64 {
            for b in v.to_le_bytes() {
                h ^= b as u64;
                h = h.wrapping_mul(0x0000_0100_0000_01b3);
            }
            h
        }
        fn q(v: f32) -> u64 {
            (v * 1000.0).round() as i64 as u64
        }
        let mut h: u64 = 0x51ab_3c9d_77e1_0001;
        h = mescola(h, self.seme);
        h = mescola(h, self.tema.len() as u64);
        for e in &self.elementi {
            h = mescola(h, e.id);
            h = mescola(h, e.tipo as u64);
            h = mescola(h, e.variante as u64);
            h = mescola(h, q(e.x));
            h = mescola(h, q(e.z));
            h = mescola(h, e.piano as i64 as u64);
            h = mescola(h, q(e.altezza));
            h = mescola(h, q(e.rotazione));
            for v in e
                .scala
                .iter()
                .chain(e.colore.iter())
                .chain(e.colore_secondario.iter())
            {
                h = mescola(h, q(*v));
            }
            h = mescola(h, e.materiale as u64);
            h = mescola(h, q(e.emissivo));
        }
        for p in &self.pedine {
            h = mescola(h, p.id ^ 0x9e37);
            h = mescola(h, q(p.x));
            h = mescola(h, q(p.y));
            h = mescola(h, p.piano as i64 as u64);
            h = mescola(h, q(p.rotazione));
            h = mescola(h, q(p.scala));
            h = mescola(h, q(p.elevazione));
            h = mescola(h, p.pv as i64 as u64);
            h = mescola(h, p.variante as u64);
            for v in p
                .primario
                .iter()
                .chain(p.secondario.iter())
                .chain(p.accento.iter())
            {
                h = mescola(h, q(*v));
            }
            h = mescola(h, p.condizioni.len() as u64);
            h = mescola(h, if p.aura.is_some() { 7 } else { 0 });
            h = mescola(h, if p.nascosta { 3 } else { 0 });
        }
        h
    }
}

pub fn codice_tema(tema: Tema) -> &'static str {
    match tema {
        Tema::Fantasy => "fantasy",
        Tema::Cyberpunk => "cyberpunk",
        Tema::Misto => "misto",
    }
}

// ---------------------------------------------------------------------------
// Editor con undo/redo e snap
// ---------------------------------------------------------------------------

pub struct Editor {
    pub stato: StatoEditor,
    pub selezionato: Option<u64>,
    pub snap: bool,
    pub passo_snap: f32,
    storia: Vec<StatoEditor>,
    futuro: Vec<StatoEditor>,
}

impl Editor {
    pub fn nuovo(stato: StatoEditor) -> Self {
        Editor {
            stato,
            selezionato: None,
            snap: true,
            passo_snap: 1.0,
            storia: Vec::new(),
            futuro: Vec::new(),
        }
    }

    fn registra(&mut self) {
        self.storia.push(self.stato.clone());
        if self.storia.len() > 100 {
            self.storia.remove(0);
        }
        self.futuro.clear();
    }

    pub fn puo_annullare(&self) -> bool {
        !self.storia.is_empty()
    }
    pub fn puo_ripetere(&self) -> bool {
        !self.futuro.is_empty()
    }

    pub fn annulla(&mut self) -> bool {
        match self.storia.pop() {
            Some(precedente) => {
                self.futuro
                    .push(std::mem::replace(&mut self.stato, precedente));
                if let Some(id) = self.selezionato {
                    if !self.stato.elementi.iter().any(|e| e.id == id) {
                        self.selezionato = None;
                    }
                }
                true
            }
            None => false,
        }
    }

    pub fn ripeti(&mut self) -> bool {
        match self.futuro.pop() {
            Some(prossimo) => {
                self.storia
                    .push(std::mem::replace(&mut self.stato, prossimo));
                true
            }
            None => false,
        }
    }

    pub fn applica_snap(&self, v: f32) -> f32 {
        if self.snap && self.passo_snap > 0.0 {
            (v / self.passo_snap).round() * self.passo_snap
        } else {
            v
        }
    }

    /// Piazza un elemento del tipo dato (con snap) e lo seleziona.
    pub fn piazza(&mut self, tipo: TipoElemento, x: f32, z: f32) -> u64 {
        self.registra();
        let tema = self.stato.tema();
        let (materiale, colore, secondario, emissivo) = tipo.default_per(tema);
        let id = self.stato.prossimo_id;
        self.stato.prossimo_id += 1;
        let variante = tipo.tipo_edificio().map(|t| t.piani_default()).unwrap_or(0);
        self.stato.elementi.push(Elemento {
            id,
            nome: tipo.nome().into(),
            tipo,
            variante,
            x: self.applica_snap(x),
            z: self.applica_snap(z),
            piano: 0,
            altezza: 0.0,
            rotazione: 0.0,
            scala: [1.0, 1.0, 1.0],
            colore,
            colore_secondario: secondario,
            materiale,
            emissivo,
        });
        self.selezionato = Some(id);
        id
    }

    pub fn elemento(&self, id: u64) -> Option<&Elemento> {
        self.stato.elementi.iter().find(|e| e.id == id)
    }

    /// Sposta un elemento (snap applicato). `registra=false` durante il
    /// drag continuo: la storia si registra una volta a inizio gesto
    /// con [`Editor::inizia_gesto`].
    pub fn sposta(&mut self, id: u64, x: f32, z: f32, registra: bool) -> bool {
        if registra {
            self.registra();
        }
        let (x, z) = (self.applica_snap(x), self.applica_snap(z));
        match self.stato.elementi.iter_mut().find(|e| e.id == id) {
            Some(e) => {
                e.x = x;
                e.z = z;
                true
            }
            None => false,
        }
    }

    pub fn inizia_gesto(&mut self) {
        self.registra();
    }

    pub fn ruota(&mut self, id: u64, rotazione: f32, registra: bool) -> bool {
        if registra {
            self.registra();
        }
        match self.stato.elementi.iter_mut().find(|e| e.id == id) {
            Some(e) => {
                e.rotazione = rotazione.rem_euclid(std::f32::consts::TAU);
                true
            }
            None => false,
        }
    }

    // API editor completa: usata dai test e dai blocchi successivi.
    #[allow(dead_code)]
    pub fn imposta_scala(&mut self, id: u64, scala: [f32; 3], registra: bool) -> bool {
        if registra {
            self.registra();
        }
        match self.stato.elementi.iter_mut().find(|e| e.id == id) {
            Some(e) => {
                e.scala = [
                    scala[0].clamp(0.2, 6.0),
                    scala[1].clamp(0.2, 6.0),
                    scala[2].clamp(0.2, 6.0),
                ];
                true
            }
            None => false,
        }
    }

    /// Modifica proprietà dell'elemento selezionato (colore, materiale,
    /// emissivo, variante/piani, piano) registrando la storia.
    #[allow(dead_code)]
    pub fn modifica<F: FnOnce(&mut Elemento)>(&mut self, id: u64, f: F) -> bool {
        if !self.stato.elementi.iter().any(|e| e.id == id) {
            return false;
        }
        self.registra();
        if let Some(e) = self.stato.elementi.iter_mut().find(|e| e.id == id) {
            f(e);
        }
        true
    }

    pub fn elimina(&mut self, id: u64) -> bool {
        if !self.stato.elementi.iter().any(|e| e.id == id) {
            return false;
        }
        self.registra();
        self.stato.elementi.retain(|e| e.id != id);
        if self.selezionato == Some(id) {
            self.selezionato = None;
        }
        true
    }

    pub fn duplica(&mut self, id: u64) -> Option<u64> {
        let originale = self.elemento(id)?.clone();
        self.registra();
        let nuovo_id = self.stato.prossimo_id;
        self.stato.prossimo_id += 1;
        let mut copia = originale;
        copia.id = nuovo_id;
        copia.x += self.passo_snap.max(1.0);
        copia.z += self.passo_snap.max(1.0);
        self.stato.elementi.push(copia);
        self.selezionato = Some(nuovo_id);
        Some(nuovo_id)
    }

    /// Elemento più vicino a un punto mondo (picking su piano terra).
    pub fn elemento_vicino(&self, x: f32, z: f32, raggio_max: f32) -> Option<u64> {
        self.stato
            .elementi
            .iter()
            .map(|e| {
                let raggio = raggio_elemento(e);
                let d = ((e.x - x).powi(2) + (e.z - z).powi(2)).sqrt() - raggio;
                (e.id, d)
            })
            .filter(|(_, d)| *d <= raggio_max)
            .min_by(|a, b| a.1.partial_cmp(&b.1).unwrap_or(std::cmp::Ordering::Equal))
            .map(|(id, _)| id)
    }

    /// Salva la scena in JSON versionato.
    pub fn salva_json(&self) -> String {
        let envelope = serde_json::json!({
            "format": "braciere-scena",
            "version": 1,
            "appVersion": env!("CARGO_PKG_VERSION"),
            "stato": self.stato,
        });
        serde_json::to_string_pretty(&envelope).unwrap_or_default()
    }

    /// Carica una scena da JSON versionato (campi sconosciuti tollerati,
    /// versione futura rifiutata senza distruggere lo stato corrente).
    pub fn carica_json(&mut self, testo: &str) -> Result<(), String> {
        let valore: serde_json::Value =
            serde_json::from_str(testo).map_err(|e| format!("JSON non valido: {e}"))?;
        if valore.get("format").and_then(|v| v.as_str()) != Some("braciere-scena") {
            return Err("non è una scena Braciere (format mancante)".into());
        }
        let versione = valore.get("version").and_then(|v| v.as_u64()).unwrap_or(0);
        if versione != 1 {
            return Err(format!(
                "versione scena {versione} non supportata (attesa 1)"
            ));
        }
        let stato_valore = valore
            .get("stato")
            .ok_or_else(|| "scena senza campo stato".to_string())?
            .clone();
        let stato: StatoEditor =
            serde_json::from_value(stato_valore).map_err(|e| format!("scena non valida: {e}"))?;
        self.registra();
        self.stato = stato;
        self.selezionato = None;
        Ok(())
    }
}

/// Raggio approssimativo di picking di un elemento.
pub fn raggio_elemento(e: &Elemento) -> f32 {
    let base = match e.tipo {
        TipoElemento::Casa | TipoElemento::Taverna | TipoElemento::Tempio => 5.5,
        TipoElemento::Torre => 4.0,
        TipoElemento::Fortezza => 7.0,
        TipoElemento::Lago | TipoElemento::Collina => 3.2,
        TipoElemento::Fontana | TipoElemento::Pozzo | TipoElemento::PortaleMagico => 1.6,
        TipoElemento::Muro | TipoElemento::Ponte | TipoElemento::Fiume => 2.2,
        _ => 1.1,
    };
    base * e.scala[0].max(e.scala[2])
}

// ---------------------------------------------------------------------------
// Preset generati nell'editor (deterministici da seme)
// ---------------------------------------------------------------------------

struct Rng(u64);
impl Rng {
    fn prossimo(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    }
    fn frazione(&mut self) -> f32 {
        (self.prossimo() >> 40) as f32 / (1u64 << 24) as f32
    }
    fn intervallo(&mut self, min: f32, max: f32) -> f32 {
        min + self.frazione() * (max - min)
    }
    fn sotto(&mut self, n: u32) -> u32 {
        (self.prossimo() % n.max(1) as u64) as u32
    }
}

fn piazza_preset(
    stato: &mut StatoEditor,
    tipo: TipoElemento,
    x: f32,
    z: f32,
    rotazione: f32,
    scala: [f32; 3],
) -> u64 {
    let tema = stato.tema();
    let (materiale, colore, secondario, emissivo) = tipo.default_per(tema);
    let id = stato.prossimo_id;
    stato.prossimo_id += 1;
    stato.elementi.push(Elemento {
        id,
        nome: tipo.nome().into(),
        tipo,
        variante: tipo.tipo_edificio().map(|t| t.piani_default()).unwrap_or(0),
        x,
        z,
        piano: 0,
        altezza: 0.0,
        rotazione,
        scala,
        colore,
        colore_secondario: secondario,
        materiale,
        emissivo,
    });
    id
}

fn pedina_preset(
    stato: &mut StatoEditor,
    nome: &str,
    tipo: TipoPedina,
    variante: u32,
    x: f32,
    y: f32,
    primario: [f32; 3],
    secondario: [f32; 3],
    arma: Arma,
) {
    let id = 1000 + stato.pedine.len() as u64;
    let mut p = Pedina::nuova(id, nome, Posizione::nuova(1, 0, x, y));
    p.tipo = tipo;
    p.variante = variante;
    p.colori.primario = primario;
    p.colori.secondario = secondario;
    p.colore = secondario;
    p.arma = arma;
    p.rotazione = 0.5;
    stato.pedine.push(PedinaSalvata::from(&p));
}

/// Preset città: isolati allineati, strade implicite nella griglia,
/// taverna/tempio/torre, lampioni, alberi, fontana, pedine.
pub fn preset_citta(tema: Tema, seme: u64) -> StatoEditor {
    let mut stato = StatoEditor::nuovo("Città dell'editor", tema);
    stato.seme = seme;
    let mut rng = Rng(seme ^ 0xC177A);
    let tipi = [
        TipoElemento::Casa,
        TipoElemento::Casa,
        TipoElemento::Taverna,
        TipoElemento::Casa,
        TipoElemento::Tempio,
        TipoElemento::Casa,
        TipoElemento::Torre,
        TipoElemento::Casa,
        TipoElemento::Casa,
    ];
    let mut i = 0;
    for gx in -1..=1 {
        for gz in -1..=1 {
            if gx == 0 && gz == 0 {
                continue; // piazza centrale
            }
            let tipo = tipi[i % tipi.len()];
            i += 1;
            let x = gx as f32 * 17.0 + rng.intervallo(-1.0, 1.0);
            let z = gz as f32 * 16.0 + rng.intervallo(-1.0, 1.0);
            let rot = if gz > 0 { std::f32::consts::PI } else { 0.0 };
            let id = piazza_preset(&mut stato, tipo, x, z, rot, [1.0, 1.0, 1.0]);
            if let Some(e) = stato.elementi.iter_mut().find(|e| e.id == id) {
                e.variante = 1 + rng.sotto(3);
                // Tinta per edificio: varietà senza perdere la texture.
                let tinte = [
                    [1.0, 1.0, 1.0],
                    [0.96, 0.88, 0.80],
                    [0.86, 0.90, 1.0],
                    [0.92, 1.0, 0.90],
                    [1.0, 0.92, 0.84],
                ];
                e.colore = tinte[(rng.sotto(tinte.len() as u32)) as usize];
                let s = rng.intervallo(0.9, 1.08);
                e.scala = [s, 1.0, s];
            }
        }
    }
    piazza_preset(
        &mut stato,
        TipoElemento::Fontana,
        0.0,
        0.0,
        0.0,
        [1.4, 1.0, 1.4],
    );
    for (x, z) in [
        (-8.5, -8.0),
        (8.5, -8.0),
        (-8.5, 8.0),
        (8.5, 8.0),
        (0.0, -8.0),
        (0.0, 8.0),
    ] {
        piazza_preset(
            &mut stato,
            TipoElemento::Lampione,
            x,
            z,
            0.0,
            [1.0, 1.0, 1.0],
        );
    }
    for _ in 0..10 {
        let x = rng.intervallo(-24.0, 24.0);
        let z = rng.intervallo(-22.0, 22.0);
        if x.abs() < 7.0 && z.abs() < 7.0 {
            continue;
        }
        piazza_preset(
            &mut stato,
            TipoElemento::Albero,
            x,
            z,
            rng.frazione() * 6.28,
            [1.0, 1.0, 1.0],
        );
    }
    if tema == Tema::Cyberpunk {
        for (x, z, rot) in [(-8.5, 0.0, 1.57), (8.5, 0.0, -1.57), (0.0, -12.0, 0.0)] {
            piazza_preset(
                &mut stato,
                TipoElemento::NeonInsegna,
                x,
                z,
                rot,
                [1.2, 1.2, 1.0],
            );
        }
        piazza_preset(
            &mut stato,
            TipoElemento::MacchinaVolante,
            6.0,
            -4.0,
            0.7,
            [1.0, 1.0, 1.0],
        );
        piazza_preset(
            &mut stato,
            TipoElemento::Antenna,
            -14.0,
            -14.0,
            0.0,
            [1.0, 1.0, 1.0],
        );
    } else {
        piazza_preset(
            &mut stato,
            TipoElemento::Carro,
            7.0,
            3.0,
            0.8,
            [1.0, 1.0, 1.0],
        );
        piazza_preset(
            &mut stato,
            TipoElemento::Braciere,
            -4.0,
            4.0,
            0.0,
            [1.0, 1.0, 1.0],
        );
        piazza_preset(
            &mut stato,
            TipoElemento::Statua,
            4.0,
            -4.0,
            -0.6,
            [1.0, 1.0, 1.0],
        );
    }
    pedina_preset(
        &mut stato,
        "Aria la Lesta",
        TipoPedina::Eroe,
        2,
        2.5,
        3.5,
        [0.20, 0.42, 0.30],
        [0.62, 0.16, 0.18],
        Arma::Arco,
    );
    pedina_preset(
        &mut stato,
        "Bruno Scudoforte",
        TipoPedina::Eroe,
        0,
        -2.0,
        4.5,
        [0.55, 0.58, 0.66],
        [0.20, 0.32, 0.62],
        Arma::Spada,
    );
    pedina_preset(
        &mut stato,
        "Oste Beppe",
        TipoPedina::Npc,
        1,
        5.0,
        -2.0,
        [0.55, 0.40, 0.22],
        [0.40, 0.25, 0.15],
        Arma::Nessuna,
    );
    stato.inquadratura = [0.55, 0.54, 48.0, 0.0, 1.0, 0.0];
    stato
}

/// Preset isola: lago/acqua, palme, rocce, capanna, collina, pedine.
pub fn preset_isola(tema: Tema, seme: u64) -> StatoEditor {
    let mut stato = StatoEditor::nuovo("Isola dell'editor", tema);
    stato.seme = seme;
    let mut rng = Rng(seme ^ 0x1501A);
    // Mare attorno, terra emersa al centro: elementi rialzati sulla spiaggia.
    piazza_preset(
        &mut stato,
        TipoElemento::Lago,
        0.0,
        0.0,
        0.0,
        [5.4, 1.0, 5.4],
    );
    let terra = piazza_preset(
        &mut stato,
        TipoElemento::Collina,
        0.0,
        0.0,
        0.4,
        [4.3, 0.38, 4.3],
    );
    if let Some(e) = stato.elementi.iter_mut().find(|e| e.id == terra) {
        e.colore = [0.34, 0.55, 0.28];
        e.colore_secondario = [0.80, 0.72, 0.52];
    }
    let rialza = |stato: &mut StatoEditor, id: u64| {
        if let Some(e) = stato.elementi.iter_mut().find(|e| e.id == id) {
            e.altezza = 0.34;
        }
    };
    let casa = piazza_preset(
        &mut stato,
        TipoElemento::Casa,
        5.5,
        -4.5,
        -0.5,
        [0.75, 0.9, 0.75],
    );
    rialza(&mut stato, casa);
    piazza_preset(
        &mut stato,
        TipoElemento::Ponte,
        0.0,
        12.5,
        0.0,
        [1.0, 1.0, 1.0],
    );
    for _ in 0..14 {
        let angolo = rng.frazione() * std::f32::consts::TAU;
        let r = rng.intervallo(6.0, 11.5);
        let (x, z) = (r * angolo.sin(), r * angolo.cos());
        let tipo = if rng.frazione() < 0.65 {
            TipoElemento::Palma
        } else {
            TipoElemento::Roccia
        };
        let id = piazza_preset(
            &mut stato,
            tipo,
            x,
            z,
            rng.frazione() * 6.28,
            [1.0, 1.0, 1.0],
        );
        rialza(&mut stato, id);
    }
    let braciere = piazza_preset(
        &mut stato,
        TipoElemento::Braciere,
        3.0,
        3.0,
        0.0,
        [1.0, 1.0, 1.0],
    );
    rialza(&mut stato, braciere);
    let tenda = piazza_preset(
        &mut stato,
        TipoElemento::Tenda,
        -4.5,
        4.5,
        0.9,
        [1.0, 1.0, 1.0],
    );
    rialza(&mut stato, tenda);
    let cristallo = piazza_preset(
        &mut stato,
        TipoElemento::Cristallo,
        -8.5,
        2.0,
        0.3,
        [1.2, 1.4, 1.2],
    );
    rialza(&mut stato, cristallo);
    pedina_preset(
        &mut stato,
        "Milo Scintilla",
        TipoPedina::Eroe,
        2,
        2.0,
        5.5,
        [0.30, 0.30, 0.38],
        [0.15, 0.55, 0.45],
        Arma::Pugnale,
    );
    pedina_preset(
        &mut stato,
        "Lupo di costa",
        TipoPedina::Animale,
        0,
        -3.5,
        6.5,
        [0.45, 0.42, 0.40],
        [0.80, 0.78, 0.72],
        Arma::Nessuna,
    );
    pedina_preset(
        &mut stato,
        "Gufo sentinella",
        TipoPedina::Animale,
        3,
        6.0,
        2.0,
        [0.50, 0.38, 0.24],
        [0.85, 0.78, 0.62],
        Arma::Nessuna,
    );
    if let Some(gufo) = stato.pedine.last_mut() {
        gufo.elevazione = 2.2;
    }
    for pedina in stato.pedine.iter_mut().take(2) {
        pedina.elevazione = 0.34;
    }
    stato.inquadratura = [0.55, 0.55, 34.0, 0.0, 0.8, 0.0];
    stato
}

/// Preset dungeon: stanze di muri/porte/colonne, altare, torce, mostri.
pub fn preset_dungeon(tema: Tema, seme: u64) -> StatoEditor {
    let mut stato = StatoEditor::nuovo("Dungeon dell'editor", tema);
    stato.seme = seme;
    // Perimetro e divisori con porte.
    for i in -3..=3 {
        let x = i as f32 * 4.0;
        piazza_preset(
            &mut stato,
            TipoElemento::Muro,
            x,
            -10.0,
            0.0,
            [1.0, 1.15, 1.0],
        );
        if i != 0 {
            piazza_preset(
                &mut stato,
                TipoElemento::Muro,
                x,
                10.0,
                0.0,
                [1.0, 1.15, 1.0],
            );
        }
        piazza_preset(
            &mut stato,
            TipoElemento::Muro,
            -14.0,
            i as f32 * 3.4,
            std::f32::consts::FRAC_PI_2,
            [0.85, 1.15, 1.0],
        );
        piazza_preset(
            &mut stato,
            TipoElemento::Muro,
            14.0,
            i as f32 * 3.4,
            std::f32::consts::FRAC_PI_2,
            [0.85, 1.15, 1.0],
        );
    }
    piazza_preset(
        &mut stato,
        TipoElemento::Porta,
        0.0,
        10.0,
        0.0,
        [1.2, 1.15, 1.0],
    );
    for i in -2..=2 {
        if i != 0 {
            piazza_preset(
                &mut stato,
                TipoElemento::Muro,
                -4.0,
                i as f32 * 4.0,
                std::f32::consts::FRAC_PI_2,
                [1.0, 1.15, 1.0],
            );
            piazza_preset(
                &mut stato,
                TipoElemento::Muro,
                6.0,
                i as f32 * 4.0,
                std::f32::consts::FRAC_PI_2,
                [1.0, 1.15, 1.0],
            );
        }
    }
    piazza_preset(
        &mut stato,
        TipoElemento::Porta,
        -4.0,
        0.0,
        std::f32::consts::FRAC_PI_2,
        [1.2, 1.15, 1.0],
    );
    piazza_preset(
        &mut stato,
        TipoElemento::Porta,
        6.0,
        0.0,
        std::f32::consts::FRAC_PI_2,
        [1.2, 1.15, 1.0],
    );
    let pavimento = piazza_preset(
        &mut stato,
        TipoElemento::Pavimento,
        1.0,
        0.0,
        0.0,
        [7.2, 1.0, 5.2],
    );
    if let Some(e) = stato.elementi.iter_mut().find(|e| e.id == pavimento) {
        e.colore = [0.48, 0.47, 0.50];
        e.colore_secondario = [0.32, 0.31, 0.34];
    }
    for (x, z) in [
        (-9.0, -6.0),
        (-9.0, 6.0),
        (10.0, -6.0),
        (10.0, 6.0),
        (1.0, -6.0),
        (1.0, 6.0),
    ] {
        piazza_preset(
            &mut stato,
            TipoElemento::Colonna,
            x,
            z,
            0.0,
            [1.0, 1.15, 1.0],
        );
        piazza_preset(
            &mut stato,
            TipoElemento::Torcia,
            x,
            z + 0.55,
            0.0,
            [1.0, 1.0, 1.0],
        );
    }
    piazza_preset(
        &mut stato,
        TipoElemento::Altare,
        1.0,
        -7.5,
        0.0,
        [1.3, 1.0, 1.3],
    );
    piazza_preset(
        &mut stato,
        TipoElemento::Cristallo,
        1.0,
        -7.5,
        0.4,
        [0.8, 1.0, 0.8],
    );
    piazza_preset(
        &mut stato,
        TipoElemento::Cassa,
        -11.0,
        7.5,
        0.4,
        [1.0, 1.0, 1.0],
    );
    piazza_preset(
        &mut stato,
        TipoElemento::Barile,
        -10.0,
        8.2,
        0.0,
        [1.0, 1.0, 1.0],
    );
    piazza_preset(
        &mut stato,
        TipoElemento::Scaffale,
        12.5,
        -8.0,
        -1.57,
        [1.0, 1.0, 1.0],
    );
    piazza_preset(
        &mut stato,
        TipoElemento::Scala,
        11.5,
        8.0,
        -1.57,
        [1.0, 1.0, 1.0],
    );
    if tema == Tema::Cyberpunk {
        piazza_preset(
            &mut stato,
            TipoElemento::Terminale,
            -11.5,
            -8.0,
            0.8,
            [1.0, 1.0, 1.0],
        );
        piazza_preset(
            &mut stato,
            TipoElemento::BarrieraNeon,
            1.0,
            3.5,
            0.0,
            [1.6, 1.0, 1.0],
        );
    } else {
        piazza_preset(
            &mut stato,
            TipoElemento::Statua,
            -11.5,
            -8.0,
            0.8,
            [1.0, 1.0, 1.0],
        );
        piazza_preset(
            &mut stato,
            TipoElemento::PortaleMagico,
            10.5,
            0.0,
            -1.57,
            [1.0, 1.0, 1.0],
        );
    }
    pedina_preset(
        &mut stato,
        "Aria la Lesta",
        TipoPedina::Eroe,
        2,
        0.0,
        7.5,
        [0.20, 0.42, 0.30],
        [0.62, 0.16, 0.18],
        Arma::Arco,
    );
    pedina_preset(
        &mut stato,
        "Goblin sentinella",
        TipoPedina::Mostro,
        0,
        -8.0,
        0.0,
        [0.35, 0.45, 0.25],
        [0.45, 0.32, 0.20],
        Arma::Pugnale,
    );
    pedina_preset(
        &mut stato,
        "Scheletro guerriero",
        TipoPedina::NonMorto,
        0,
        9.0,
        -3.0,
        [0.85, 0.83, 0.75],
        [0.45, 0.42, 0.38],
        Arma::Spada,
    );
    if let Some(scheletro) = stato.pedine.last_mut() {
        scheletro.pelle = [0.88, 0.86, 0.78];
        scheletro.accento = [0.30, 0.85, 1.0];
    }
    stato.inquadratura = [0.35, 0.78, 36.0, 0.0, 0.5, 0.0];
    stato
}

/// Preset casa: edificio parametrico + giardino arredato + pedine.
pub fn preset_casa(tema: Tema, seme: u64) -> StatoEditor {
    let mut stato = StatoEditor::nuovo("Casa dell'editor", tema);
    stato.seme = seme;
    piazza_preset(
        &mut stato,
        TipoElemento::Casa,
        0.0,
        -2.0,
        0.0,
        [1.0, 1.0, 1.0],
    );
    for i in -3..=3 {
        if i != 0 {
            piazza_preset(
                &mut stato,
                TipoElemento::Recinzione,
                i as f32 * 3.2,
                9.0,
                0.0,
                [1.0, 1.0, 1.0],
            );
        }
    }
    piazza_preset(
        &mut stato,
        TipoElemento::Albero,
        -9.0,
        4.0,
        0.5,
        [1.2, 1.2, 1.2],
    );
    piazza_preset(
        &mut stato,
        TipoElemento::Albero,
        9.5,
        2.0,
        2.1,
        [1.0, 1.0, 1.0],
    );
    piazza_preset(
        &mut stato,
        TipoElemento::Pozzo,
        6.5,
        6.5,
        0.0,
        [1.0, 1.0, 1.0],
    );
    piazza_preset(
        &mut stato,
        TipoElemento::Tavolo,
        -5.5,
        6.0,
        0.3,
        [1.0, 1.0, 1.0],
    );
    piazza_preset(
        &mut stato,
        TipoElemento::Sedia,
        -6.8,
        6.0,
        1.57,
        [1.0, 1.0, 1.0],
    );
    piazza_preset(
        &mut stato,
        TipoElemento::Sedia,
        -4.2,
        6.0,
        -1.57,
        [1.0, 1.0, 1.0],
    );
    piazza_preset(
        &mut stato,
        TipoElemento::Barile,
        5.2,
        3.8,
        0.0,
        [1.0, 1.0, 1.0],
    );
    piazza_preset(
        &mut stato,
        TipoElemento::Cassa,
        6.1,
        3.6,
        0.4,
        [1.0, 1.0, 1.0],
    );
    piazza_preset(
        &mut stato,
        TipoElemento::Lampione,
        -3.0,
        8.0,
        0.0,
        [1.0, 1.0, 1.0],
    );
    piazza_preset(
        &mut stato,
        TipoElemento::Lampione,
        3.0,
        8.0,
        0.0,
        [1.0, 1.0, 1.0],
    );
    if tema == Tema::Cyberpunk {
        piazza_preset(
            &mut stato,
            TipoElemento::NeonInsegna,
            0.0,
            3.2,
            0.0,
            [1.4, 1.0, 1.0],
        );
        piazza_preset(
            &mut stato,
            TipoElemento::CassaTech,
            -6.5,
            2.5,
            0.5,
            [1.0, 1.0, 1.0],
        );
    }
    pedina_preset(
        &mut stato,
        "Aria la Lesta",
        TipoPedina::Eroe,
        2,
        -1.5,
        5.5,
        [0.20, 0.42, 0.30],
        [0.62, 0.16, 0.18],
        Arma::Arco,
    );
    pedina_preset(
        &mut stato,
        "Bruno Scudoforte",
        TipoPedina::Eroe,
        0,
        1.8,
        6.5,
        [0.55, 0.58, 0.66],
        [0.20, 0.32, 0.62],
        Arma::Spada,
    );
    pedina_preset(
        &mut stato,
        "Ciro Incantatore",
        TipoPedina::Eroe,
        1,
        0.2,
        4.2,
        [0.30, 0.25, 0.55],
        [0.55, 0.35, 0.75],
        Arma::Bastone,
    );
    stato.inquadratura = [0.55, 0.48, 28.0, 0.0, 1.2, 1.0];
    stato
}

pub fn preset_da_nome(nome: &str, tema: Tema, seme: u64) -> Option<StatoEditor> {
    match nome.trim().to_ascii_lowercase().as_str() {
        "citta" | "città" => Some(preset_citta(tema, seme)),
        "isola" => Some(preset_isola(tema, seme)),
        "dungeon" => Some(preset_dungeon(tema, seme)),
        "casa" => Some(preset_casa(tema, seme)),
        _ => None,
    }
}

// ---------------------------------------------------------------------------
// Geometria elementi
// ---------------------------------------------------------------------------

fn scurisci(c: [f32; 3], f: f32) -> [f32; 3] {
    [c[0] * f, c[1] * f, c[2] * f]
}

/// Costruisce la geometria locale di un elemento (origine alla base).
fn geometria_elemento(e: &Elemento, tema: Tema) -> Vec<(Materiale, Vec<Vertice>, Vec<u32>)> {
    if let Some(tipo_edificio) = e.tipo.tipo_edificio() {
        let mut parametri = ParametriEdificio::nuovo(tipo_edificio, tema);
        parametri.piani = e.variante.clamp(1, 8);
        parametri.materiali = MaterialiEdificio {
            accento: e.colore_secondario,
            ..MaterialiEdificio::per_tema(tema)
        };
        return crate::edifici::genera_solo_edificio(&parametri);
    }
    let mut b = ScenaBuilder::default();
    let (mat_renderer, peso) = e.materiale.renderer();
    let colore = e.colore;
    let secondario = e.colore_secondario;
    let emissivo = e.emissivo;
    // Corpo con materiale elemento; dettagli sempre Piano.
    macro_rules! corpo {
        () => {
            b.m(mat_renderer)
        };
    }
    macro_rules! dettaglio {
        () => {
            b.m(Materiale::Piano)
        };
    }
    match e.tipo {
        TipoElemento::Muro => {
            let c = corpo!();
            c.emissivo_corrente = emissivo;
            c.scatola([0.0, 1.3, 0.0], [4.0, 2.6, 0.4], colore, peso);
            c.emissivo_corrente = 0.0;
            dettaglio!().scatola([0.0, 2.68, 0.0], [4.15, 0.16, 0.55], secondario, 0.0);
        }
        TipoElemento::MuroAngolo => {
            let c = corpo!();
            c.scatola([1.0, 1.3, 0.0], [4.0, 2.6, 0.4], colore, peso);
            c.scatola([-0.8, 1.3, 1.8], [0.4, 2.6, 4.0], colore, peso);
        }
        TipoElemento::Porta => {
            let c = dettaglio!();
            c.scatola([-0.75, 1.15, 0.0], [0.28, 2.3, 0.42], secondario, 0.0);
            c.scatola([0.75, 1.15, 0.0], [0.28, 2.3, 0.42], secondario, 0.0);
            c.scatola([0.0, 2.42, 0.0], [1.8, 0.30, 0.42], secondario, 0.0);
            let corpo_c = corpo!();
            corpo_c.scatola([0.0, 1.08, 0.0], [1.22, 2.16, 0.14], colore, peso);
            let c = dettaglio!();
            c.sfera([0.45, 1.05, 0.14], 0.07, [0.80, 0.65, 0.28], 1.0);
            c.scatola(
                [0.0, 1.75, 0.09],
                [1.22, 0.10, 0.04],
                scurisci(secondario, 0.7),
                0.0,
            );
            c.scatola(
                [0.0, 0.45, 0.09],
                [1.22, 0.10, 0.04],
                scurisci(secondario, 0.7),
                0.0,
            );
        }
        TipoElemento::Finestra => {
            let c = dettaglio!();
            c.scatola([0.0, 1.55, 0.0], [1.35, 1.65, 0.30], secondario, 0.0);
            c.emissivo_corrente = emissivo.max(0.8);
            c.scatola([0.0, 1.55, 0.06], [1.12, 1.42, 0.12], colore, 0.0);
            c.emissivo_corrente = 0.0;
            c.scatola([0.0, 1.55, 0.14], [0.07, 1.42, 0.05], secondario, 0.0);
            c.scatola([0.0, 1.55, 0.14], [1.12, 0.07, 0.05], secondario, 0.0);
            c.scatola([0.0, 0.68, 0.10], [1.55, 0.14, 0.45], secondario, 0.0);
            // Persiane.
            c.scatola(
                [-0.88, 1.55, 0.02],
                [0.38, 1.55, 0.06],
                scurisci(secondario, 1.25),
                0.0,
            );
            c.scatola(
                [0.88, 1.55, 0.02],
                [0.38, 1.55, 0.06],
                scurisci(secondario, 1.25),
                0.0,
            );
        }
        TipoElemento::Colonna => {
            let c = corpo!();
            c.scatola([0.0, 0.18, 0.0], [0.95, 0.36, 0.95], secondario, peso);
            c.cilindro([0.0, 1.55, 0.0], 0.34, 0.30, 2.4, colore);
            c.scatola([0.0, 2.88, 0.0], [0.95, 0.30, 0.95], secondario, peso);
        }
        TipoElemento::Scala => {
            let c = corpo!();
            for i in 0..8 {
                c.scatola(
                    [0.0, 0.16 + i as f32 * 0.32, -1.4 + i as f32 * 0.4],
                    [1.5, 0.32, 0.42],
                    colore,
                    peso,
                );
            }
            let c = dettaglio!();
            for lato in [-0.82f32, 0.82] {
                c.scatola_ruotata_z([lato, 1.55, 0.0], [0.09, 0.09, 3.6], 0.0, secondario, 0.0);
            }
        }
        TipoElemento::Pavimento => {
            let c = corpo!();
            c.scatola([0.0, 0.06, 0.0], [4.0, 0.12, 4.0], colore, peso);
            let c = dettaglio!();
            for i in -1..=1 {
                c.scatola(
                    [i as f32 * 1.33, 0.13, 0.0],
                    [0.05, 0.02, 4.0],
                    secondario,
                    0.0,
                );
                c.scatola(
                    [0.0, 0.13, i as f32 * 1.33],
                    [4.0, 0.02, 0.05],
                    secondario,
                    0.0,
                );
            }
        }
        TipoElemento::TettoFaldata => {
            let c = b.m(Materiale::Tetto);
            c.scatola_ruotata_z([-1.05, 1.05, 0.0], [2.6, 0.16, 4.2], 0.62, colore, 0.75);
            c.scatola_ruotata_z([1.05, 1.05, 0.0], [2.6, 0.16, 4.2], -0.62, colore, 0.75);
            dettaglio!().scatola([0.0, 1.86, 0.0], [0.30, 0.18, 4.3], secondario, 0.0);
        }
        TipoElemento::Ponte => {
            let c = corpo!();
            for i in 0..7 {
                let z = -2.7 + i as f32 * 0.9;
                let y = 0.55 + (1.0 - ((i as f32 - 3.0) / 3.0).powi(2)) * 0.55;
                c.scatola([0.0, y, z], [2.2, 0.22, 0.95], colore, peso);
            }
            let c = dettaglio!();
            for lato in [-1.05f32, 1.05] {
                for i in 0..5 {
                    let z = -2.4 + i as f32 * 1.2;
                    c.scatola([lato, 1.15, z], [0.12, 0.9, 0.12], secondario, 0.0);
                }
                c.scatola([lato, 1.62, 0.0], [0.10, 0.10, 5.6], secondario, 0.0);
            }
        }
        TipoElemento::Recinzione => {
            let c = corpo!();
            for i in 0..6 {
                c.scatola(
                    [-1.5 + i as f32 * 0.6, 0.55, 0.0],
                    [0.14, 1.1, 0.06],
                    colore,
                    peso,
                );
            }
            c.scatola([0.0, 0.82, -0.06], [3.4, 0.12, 0.05], secondario, 0.0);
            c.scatola([0.0, 0.35, -0.06], [3.4, 0.12, 0.05], secondario, 0.0);
        }
        TipoElemento::Albero
        | TipoElemento::Pino
        | TipoElemento::Palma
        | TipoElemento::Cespuglio => {
            // Vegetazione vera (vegetazione.rs): specie da variante,
            // tinta editor sulle foglie, neon se tema cyberpunk o
            // emissivo impostato sull'elemento.
            use crate::vegetazione::{Opzioni, Specie};
            let specie = match e.tipo {
                TipoElemento::Pino => Specie::Pino,
                TipoElemento::Palma => Specie::Palma,
                TipoElemento::Cespuglio => Specie::Cespuglio,
                _ => match e.variante % 4 {
                    1 => Specie::Ciliegio,
                    2 => Specie::Salice,
                    _ => Specie::Quercia,
                },
            };
            let neon = tema == Tema::Cyberpunk || emissivo > 0.05;
            let mut op = Opzioni::nuova(
                e.variante
                    .wrapping_mul(2654435761)
                    .wrapping_add(e.id as u32),
                match e.tipo {
                    TipoElemento::Albero => 1.15,
                    TipoElemento::Palma => 1.35,
                    TipoElemento::Cespuglio => 1.25,
                    _ => 1.0,
                },
            );
            op.neon = neon;
            op.colore_tronco = secondario;
            if !neon && specie != Specie::Ciliegio {
                op.colore_foglie = Some(colore);
            }
            crate::vegetazione::albero(dettaglio!(), [0.0, 0.0, 0.0], specie, &op);
        }
        TipoElemento::Roccia => {
            let c = corpo!();
            c.roccia_muschio(
                [0.0, 0.5, 0.0],
                [1.05, 0.78, 0.95],
                colore,
                [0.24, 0.44, 0.22],
                e.variante.wrapping_add(17),
            );
            c.roccia_muschio(
                [-0.85, 0.28, 0.4],
                [0.55, 0.4, 0.5],
                scurisci(colore, 0.9),
                [0.22, 0.42, 0.20],
                e.variante.wrapping_add(23),
            );
            c.roccia_muschio(
                [0.8, 0.34, -0.35],
                [0.62, 0.46, 0.55],
                scurisci(colore, 1.08),
                [0.26, 0.46, 0.24],
                e.variante.wrapping_add(29),
            );
        }
        TipoElemento::Lago => {
            let c = dettaglio!();
            c.cilindro([0.0, 0.02, 0.0], 3.4, 3.4, 0.10, secondario);
            let acqua = b.m(Materiale::Acqua);
            acqua.riflesso_corrente = 0.85;
            acqua.cilindro([0.0, 0.09, 0.0], 3.05, 3.05, 0.08, colore);
            acqua.riflesso_corrente = 0.0;
        }
        TipoElemento::Fiume => {
            let c = dettaglio!();
            c.scatola([0.0, 0.02, 0.0], [2.6, 0.10, 8.0], secondario, 0.0);
            let acqua = b.m(Materiale::Acqua);
            acqua.riflesso_corrente = 0.85;
            acqua.scatola([0.0, 0.09, 0.0], [2.1, 0.08, 8.0], colore, 0.0);
            acqua.riflesso_corrente = 0.0;
        }
        TipoElemento::Collina => {
            // collina erbosa irregolare con roccia affiorante col muschio
            let c = dettaglio!();
            c.ciuffo(
                [0.0, -0.55, 0.0],
                [3.4, 1.55, 3.4],
                scurisci(colore, 0.55),
                scurisci(colore, 1.25),
                e.variante.wrapping_add(31),
                1,
            );
            c.ciuffo(
                [-1.7, -0.65, 1.0],
                [2.0, 0.95, 2.0],
                scurisci(colore, 0.5),
                scurisci(colore, 1.15),
                e.variante.wrapping_add(37),
                1,
            );
            c.roccia_muschio(
                [1.5, 0.55, -0.7],
                [0.55, 0.42, 0.5],
                [0.52, 0.50, 0.48],
                [0.24, 0.44, 0.22],
                e.variante.wrapping_add(41),
            );
        }
        TipoElemento::Tavolo => {
            let c = corpo!();
            c.scatola([0.0, 0.78, 0.0], [1.9, 0.10, 1.1], colore, peso);
            for (x, z) in [(-0.82, -0.42), (0.82, -0.42), (-0.82, 0.42), (0.82, 0.42)] {
                c.scatola([x, 0.38, z], [0.12, 0.76, 0.12], secondario, peso);
            }
            let c = dettaglio!();
            c.cilindro([-0.45, 0.92, 0.1], 0.09, 0.07, 0.18, [0.75, 0.72, 0.68]);
            c.scatola(
                [0.35, 0.87, -0.1],
                [0.5, 0.07, 0.36],
                [0.62, 0.20, 0.22],
                0.0,
            );
        }
        TipoElemento::Sedia => {
            let c = corpo!();
            c.scatola([0.0, 0.48, 0.0], [0.55, 0.08, 0.52], colore, peso);
            c.scatola([0.0, 0.92, -0.24], [0.55, 0.85, 0.07], colore, peso);
            for (x, z) in [(-0.22, -0.2), (0.22, -0.2), (-0.22, 0.2), (0.22, 0.2)] {
                c.scatola([x, 0.24, z], [0.08, 0.48, 0.08], secondario, peso);
            }
        }
        TipoElemento::Letto => {
            let c = corpo!();
            c.scatola([0.0, 0.32, 0.0], [1.15, 0.42, 2.3], colore, peso);
            c.scatola([0.0, 0.75, -1.12], [1.15, 1.15, 0.12], secondario, peso);
            let c = dettaglio!();
            c.scatola(
                [0.0, 0.58, 0.18],
                [1.02, 0.16, 1.85],
                [0.82, 0.78, 0.70],
                0.0,
            );
            c.scatola([0.0, 0.62, 0.45], [1.04, 0.14, 1.25], secondario, 0.0);
            c.scatola(
                [0.0, 0.66, -0.82],
                [0.72, 0.16, 0.45],
                [0.92, 0.90, 0.84],
                0.0,
            );
        }
        TipoElemento::Scaffale => {
            let c = corpo!();
            c.scatola([-0.85, 1.1, 0.0], [0.10, 2.2, 0.45], colore, peso);
            c.scatola([0.85, 1.1, 0.0], [0.10, 2.2, 0.45], colore, peso);
            for i in 0..4 {
                c.scatola(
                    [0.0, 0.25 + i as f32 * 0.58, 0.0],
                    [1.8, 0.08, 0.45],
                    colore,
                    peso,
                );
            }
            let c = dettaglio!();
            let colori_libri = [
                [0.62, 0.20, 0.22],
                [0.20, 0.38, 0.62],
                [0.25, 0.52, 0.30],
                [0.72, 0.55, 0.22],
                [0.48, 0.30, 0.62],
            ];
            for ripiano in 0..3 {
                for i in 0..7 {
                    let x = -0.68 + i as f32 * 0.21;
                    let h = 0.36 + ((i * 7 + ripiano * 3) % 3) as f32 * 0.06;
                    c.scatola(
                        [x, 0.48 + ripiano as f32 * 0.58, 0.02],
                        [0.15, h, 0.30],
                        colori_libri[(i + ripiano * 2) % colori_libri.len()],
                        0.0,
                    );
                }
            }
        }
        TipoElemento::Barile => {
            let c = corpo!();
            c.cilindro([0.0, 0.45, 0.0], 0.34, 0.34, 0.9, colore);
            c.cilindro([0.0, 0.45, 0.0], 0.385, 0.385, 0.55, colore);
            let c = dettaglio!();
            c.cilindro([0.0, 0.18, 0.0], 0.365, 0.365, 0.07, secondario);
            c.cilindro([0.0, 0.72, 0.0], 0.365, 0.365, 0.07, secondario);
        }
        TipoElemento::Cassa => {
            let c = corpo!();
            c.scatola([0.0, 0.42, 0.0], [0.9, 0.84, 0.9], colore, peso);
            let c = dettaglio!();
            c.scatola([0.0, 0.42, 0.46], [0.94, 0.14, 0.04], secondario, 0.0);
            c.scatola([0.0, 0.42, -0.46], [0.94, 0.14, 0.04], secondario, 0.0);
            c.scatola([0.46, 0.42, 0.0], [0.04, 0.14, 0.94], secondario, 0.0);
            c.scatola([-0.46, 0.42, 0.0], [0.04, 0.14, 0.94], secondario, 0.0);
        }
        TipoElemento::Altare => {
            let c = corpo!();
            c.scatola([0.0, 0.25, 0.0], [2.4, 0.5, 1.4], colore, peso);
            c.scatola(
                [0.0, 0.72, 0.0],
                [2.0, 0.45, 1.1],
                scurisci(colore, 1.05),
                peso,
            );
            let c = dettaglio!();
            c.scatola([0.0, 1.0, 0.0], [1.7, 0.10, 0.85], secondario, 0.0);
            for lato in [-0.75f32, 0.75] {
                c.cilindro([lato, 1.22, 0.0], 0.06, 0.05, 0.34, [0.92, 0.88, 0.78]);
                c.emissivo_corrente = 1.9;
                c.sfera([lato, 1.48, 0.0], 0.07, [1.0, 0.70, 0.25], 1.0);
                c.emissivo_corrente = 0.0;
            }
            c.emissivo_corrente = 1.2;
            c.sfera([0.0, 1.35, 0.0], 0.16, secondario, 1.0);
            c.emissivo_corrente = 0.0;
        }
        TipoElemento::Trono => {
            let c = corpo!();
            c.scatola([0.0, 0.55, 0.0], [1.1, 0.5, 0.95], colore, peso);
            c.scatola([0.0, 1.65, -0.42], [1.1, 2.3, 0.22], colore, peso);
            let c = dettaglio!();
            c.scatola([0.0, 0.86, 0.05], [0.92, 0.16, 0.78], secondario, 0.0);
            c.scatola([0.0, 1.85, -0.29], [0.82, 1.55, 0.08], secondario, 0.0);
            for lato in [-0.62f32, 0.62] {
                c.scatola(
                    [lato, 0.95, 0.05],
                    [0.18, 0.55, 0.85],
                    scurisci(colore, 0.9),
                    0.0,
                );
                c.sfera([lato, 2.92, -0.42], 0.13, secondario, 1.0);
            }
            c.emissivo_corrente = 1.3;
            c.sfera([0.0, 3.02, -0.42], 0.17, secondario, 1.0);
            c.emissivo_corrente = 0.0;
        }
        TipoElemento::Fontana => {
            let c = corpo!();
            c.cilindro([0.0, 0.38, 0.0], 1.55, 1.65, 0.76, colore);
            c.cilindro([0.0, 1.05, 0.0], 0.28, 0.22, 1.35, colore);
            c.cilindro([0.0, 1.78, 0.0], 0.72, 0.82, 0.28, colore);
            let acqua = b.m(Materiale::Acqua);
            acqua.riflesso_corrente = 0.9;
            acqua.cilindro([0.0, 0.72, 0.0], 1.38, 1.38, 0.10, [0.18, 0.50, 0.75]);
            acqua.cilindro([0.0, 1.92, 0.0], 0.62, 0.62, 0.08, [0.18, 0.50, 0.75]);
            acqua.riflesso_corrente = 0.0;
            let c = dettaglio!();
            c.emissivo_corrente = 0.8;
            c.sfera([0.0, 2.25, 0.0], 0.14, [0.65, 0.85, 1.0], 1.0);
            c.emissivo_corrente = 0.0;
        }
        TipoElemento::Pozzo => {
            let c = corpo!();
            c.cilindro([0.0, 0.5, 0.0], 0.85, 0.92, 1.0, colore);
            let c = dettaglio!();
            c.cilindro([0.0, 0.96, 0.0], 0.72, 0.72, 0.08, [0.08, 0.14, 0.22]);
            for lato in [-0.85f32, 0.85] {
                c.scatola([lato, 1.45, 0.0], [0.14, 1.9, 0.14], secondario, 0.0);
            }
            c.scatola_ruotata_z([-0.55, 2.55, 0.0], [1.35, 0.10, 1.5], 0.55, secondario, 0.0);
            c.scatola_ruotata_z([0.55, 2.55, 0.0], [1.35, 0.10, 1.5], -0.55, secondario, 0.0);
            c.cilindro([0.0, 2.05, 0.0], 0.09, 0.09, 0.3, secondario);
        }
        TipoElemento::Torcia => {
            let c = dettaglio!();
            c.cilindro([0.0, 0.75, 0.0], 0.055, 0.045, 1.5, secondario);
            c.cilindro([0.0, 1.58, 0.0], 0.11, 0.14, 0.22, [0.30, 0.26, 0.22]);
            c.emissivo_corrente = emissivo.max(1.4);
            c.cilindro([0.0, 1.88, 0.0], 0.13, 0.02, 0.42, colore);
            c.sfera([0.0, 1.82, 0.0], 0.11, [1.0, 0.82, 0.35], 1.0);
            c.emissivo_corrente = 0.0;
        }
        TipoElemento::Lampione => {
            let c = dettaglio!();
            c.cilindro([0.0, 0.18, 0.0], 0.30, 0.24, 0.36, secondario);
            c.cilindro([0.0, 1.85, 0.0], 0.07, 0.055, 3.1, secondario);
            c.scatola([0.0, 3.62, 0.0], [0.46, 0.58, 0.46], secondario, 0.0);
            c.emissivo_corrente = emissivo.max(1.3);
            c.scatola([0.0, 3.62, 0.0], [0.34, 0.44, 0.34], colore, 0.0);
            c.emissivo_corrente = 0.0;
            c.cilindro([0.0, 4.05, 0.0], 0.42, 0.05, 0.30, secondario);
        }
        TipoElemento::Braciere => {
            let c = dettaglio!();
            for i in 0..3 {
                let a = i as f32 / 3.0 * std::f32::consts::TAU;
                let (s, co) = a.sin_cos();
                c.scatola(
                    [0.42 * s, 0.32, 0.42 * co],
                    [0.09, 0.68, 0.09],
                    secondario,
                    0.0,
                );
            }
            c.cilindro([0.0, 0.72, 0.0], 0.38, 0.58, 0.34, [0.28, 0.24, 0.22]);
            c.emissivo_corrente = emissivo.max(1.5);
            c.sfera([0.0, 0.98, 0.0], 0.42, colore, 0.62);
            c.cilindro([0.0, 1.25, 0.0], 0.30, 0.03, 0.65, [1.0, 0.72, 0.25]);
            c.emissivo_corrente = 0.0;
        }
        TipoElemento::Candela => {
            let c = dettaglio!();
            c.cilindro([0.0, 0.06, 0.0], 0.24, 0.28, 0.12, secondario);
            for (x, h) in [(-0.12, 0.55), (0.10, 0.78), (0.0, 0.40)] {
                c.cilindro([x, 0.12 + h / 2.0, 0.0], 0.055, 0.05, h, [0.93, 0.89, 0.80]);
                c.emissivo_corrente = emissivo.max(1.4);
                c.sfera([x, 0.22 + h, 0.0], 0.045, colore, 1.6);
                c.emissivo_corrente = 0.0;
            }
        }
        TipoElemento::Statua => {
            let c = corpo!();
            c.scatola([0.0, 0.45, 0.0], [1.1, 0.9, 1.1], secondario, peso);
            c.cilindro([0.0, 1.55, 0.0], 0.42, 0.26, 1.3, colore);
            c.sfera([0.0, 2.55, 0.0], 0.30, colore, 1.05);
            c.scatola([0.55, 2.05, 0.15], [0.18, 1.15, 0.18], colore, peso);
            c.scatola([-0.55, 1.85, 0.0], [0.18, 0.95, 0.18], colore, peso);
            let c = dettaglio!();
            c.emissivo_corrente = 1.1;
            c.sfera([0.55, 2.75, 0.15], 0.11, secondario, 1.0);
            c.emissivo_corrente = 0.0;
        }
        TipoElemento::Obelisco => {
            let c = corpo!();
            c.scatola([0.0, 0.3, 0.0], [1.2, 0.6, 1.2], secondario, peso);
            c.cilindro([0.0, 2.1, 0.0], 0.42, 0.30, 3.0, colore);
            c.cilindro([0.0, 3.85, 0.0], 0.30, 0.02, 0.55, secondario);
            let c = dettaglio!();
            c.emissivo_corrente = 1.0;
            c.scatola([0.0, 2.2, 0.34], [0.16, 1.6, 0.04], secondario, 0.0);
            c.emissivo_corrente = 0.0;
        }
        TipoElemento::PortaleMagico => {
            let c = dettaglio!();
            for lato in [-1.05f32, 1.05] {
                c.scatola([lato, 1.55, 0.0], [0.42, 3.1, 0.55], secondario, 0.0);
                c.sfera([lato, 3.25, 0.0], 0.24, colore, 1.0);
            }
            c.scatola([0.0, 3.28, 0.0], [2.55, 0.42, 0.55], secondario, 0.0);
            c.emissivo_corrente = emissivo.max(1.3);
            c.alfa_corrente = 0.55;
            c.quad(
                [-0.84, 0.1, 0.0],
                [0.84, 0.1, 0.0],
                [0.84, 3.05, 0.0],
                [-0.84, 3.05, 0.0],
                Some([0.0, 0.0, 1.0]),
                [1.0, 1.0],
                colore,
                0.0,
            );
            c.alfa_corrente = 1.0;
            c.emissivo_corrente = 0.0;
        }
        TipoElemento::Cristallo => {
            let c = dettaglio!();
            c.emissivo_corrente = emissivo.max(0.9);
            c.cilindro([0.0, 0.95, 0.0], 0.34, 0.03, 1.9, colore);
            c.cilindro([-0.42, 0.55, 0.18], 0.22, 0.02, 1.1, scurisci(colore, 0.85));
            c.cilindro([0.45, 0.68, -0.12], 0.26, 0.02, 1.35, scurisci(colore, 1.1));
            c.emissivo_corrente = 0.0;
            c.sfera([0.0, 0.16, 0.0], 0.55, secondario, 0.45);
        }
        TipoElemento::Tenda => {
            let c = corpo!();
            c.triangolo(
                [-1.35, 0.0, 1.15],
                [1.35, 0.0, 1.15],
                [0.0, 1.75, 1.15],
                colore,
                peso,
            );
            c.triangolo(
                [1.35, 0.0, -1.15],
                [-1.35, 0.0, -1.15],
                [0.0, 1.75, -1.15],
                scurisci(colore, 0.9),
                peso,
            );
            c.quad(
                [-1.35, 0.0, 1.15],
                [0.0, 1.75, 1.15],
                [0.0, 1.75, -1.15],
                [-1.35, 0.0, -1.15],
                None,
                [2.0, 1.0],
                colore,
                peso,
            );
            c.quad(
                [0.0, 1.75, 1.15],
                [1.35, 0.0, 1.15],
                [1.35, 0.0, -1.15],
                [0.0, 1.75, -1.15],
                None,
                [2.0, 1.0],
                scurisci(colore, 0.94),
                peso,
            );
            let c = dettaglio!();
            c.triangolo(
                [-0.45, 0.0, 1.17],
                [0.45, 0.0, 1.17],
                [0.0, 1.15, 1.17],
                [0.16, 0.13, 0.10],
                0.0,
            );
        }
        TipoElemento::Carro => {
            let c = corpo!();
            c.scatola([0.0, 0.95, 0.0], [1.5, 0.55, 2.4], colore, peso);
            c.scatola([0.0, 1.38, -0.55], [1.35, 0.35, 1.15], secondario, peso);
            let c = dettaglio!();
            for (x, z) in [(-0.85, 0.75), (0.85, 0.75), (-0.85, -0.75), (0.85, -0.75)] {
                c.cilindro([x, 0.52, z], 0.52, 0.52, 0.12, scurisci(secondario, 0.8));
            }
            c.scatola([-0.45, 0.72, 1.85], [0.10, 0.10, 1.5], secondario, 0.0);
            c.scatola([0.45, 0.72, 1.85], [0.10, 0.10, 1.5], secondario, 0.0);
            c.sfera([-0.3, 1.62, 0.55], 0.34, [0.78, 0.68, 0.42], 0.85);
            c.sfera([0.35, 1.58, 0.35], 0.30, [0.72, 0.62, 0.38], 0.85);
        }
        TipoElemento::NeonInsegna => {
            let c = dettaglio!();
            for lato in [-1.25f32, 1.25] {
                c.scatola([lato, 1.5, 0.0], [0.14, 3.0, 0.14], secondario, 0.0);
            }
            c.scatola([0.0, 3.15, 0.0], [2.9, 0.95, 0.16], secondario, 0.0);
            c.emissivo_corrente = emissivo.max(1.7);
            c.scatola([0.0, 3.15, 0.11], [2.62, 0.68, 0.05], colore, 0.0);
            c.scatola(
                [0.0, 2.55, 0.11],
                [1.7, 0.10, 0.05],
                [0.15, 1.35, 1.55],
                0.0,
            );
            c.emissivo_corrente = 0.0;
        }
        TipoElemento::Terminale => {
            let c = corpo!();
            c.scatola([0.0, 0.65, 0.0], [0.85, 1.3, 0.55], colore, peso);
            c.scatola(
                [0.0, 1.55, 0.05],
                [1.0, 0.72, 0.14],
                scurisci(colore, 0.8),
                peso,
            );
            let c = dettaglio!();
            c.emissivo_corrente = emissivo.max(1.1);
            c.scatola([0.0, 1.55, 0.14], [0.86, 0.58, 0.04], secondario, 0.0);
            c.scatola([0.0, 1.05, 0.29], [0.62, 0.07, 0.03], secondario, 0.0);
            c.emissivo_corrente = 0.0;
        }
        TipoElemento::Antenna => {
            let c = dettaglio!();
            c.cilindro([0.0, 2.6, 0.0], 0.16, 0.07, 5.2, colore);
            for i in 0..3 {
                let y = 3.6 + i as f32 * 0.75;
                c.scatola(
                    [0.0, y, 0.0],
                    [1.5 - i as f32 * 0.3, 0.07, 0.07],
                    colore,
                    0.0,
                );
            }
            c.scatola(
                [0.55, 3.1, 0.0],
                [0.55, 0.75, 0.16],
                scurisci(colore, 0.85),
                0.0,
            );
            c.emissivo_corrente = emissivo.max(1.5);
            c.sfera([0.0, 5.35, 0.0], 0.13, secondario, 1.0);
            c.scatola([0.55, 3.1, 0.10], [0.42, 0.10, 0.03], secondario, 0.0);
            c.emissivo_corrente = 0.0;
        }
        TipoElemento::BarrieraNeon => {
            let c = dettaglio!();
            for lato in [-1.45f32, 1.45] {
                c.scatola([lato, 0.65, 0.0], [0.24, 1.3, 0.5], colore, 0.0);
            }
            c.alfa_corrente = 0.5;
            c.emissivo_corrente = emissivo.max(1.2);
            c.quad(
                [-1.35, 0.15, 0.0],
                [1.35, 0.15, 0.0],
                [1.35, 1.25, 0.0],
                [-1.35, 1.25, 0.0],
                Some([0.0, 0.0, 1.0]),
                [3.0, 1.0],
                secondario,
                0.0,
            );
            c.alfa_corrente = 1.0;
            c.emissivo_corrente = 0.0;
        }
        TipoElemento::MacchinaVolante => {
            let c = dettaglio!();
            let y = 2.3;
            c.scatola([0.0, y, 0.0], [1.15, 0.5, 2.9], colore, 0.0);
            c.scatola(
                [0.0, y + 0.38, 0.25],
                [0.95, 0.42, 1.35],
                scurisci(colore, 0.85),
                0.0,
            );
            c.emissivo_corrente = emissivo.max(1.2);
            c.scatola([0.0, y + 0.42, 0.75], [0.82, 0.34, 0.55], secondario, 0.0);
            c.scatola(
                [-0.42, y - 0.05, 1.48],
                [0.28, 0.12, 0.06],
                [1.0, 0.95, 0.75],
                0.0,
            );
            c.scatola(
                [0.42, y - 0.05, 1.48],
                [0.28, 0.12, 0.06],
                [1.0, 0.95, 0.75],
                0.0,
            );
            c.scatola([0.0, y - 0.28, -1.2], [0.85, 0.10, 0.45], secondario, 0.0);
            c.emissivo_corrente = 0.0;
            for lato in [-0.75f32, 0.75] {
                c.cilindro(
                    [lato, y - 0.32, 0.85],
                    0.30,
                    0.34,
                    0.28,
                    scurisci(colore, 0.7),
                );
                c.cilindro(
                    [lato, y - 0.32, -0.95],
                    0.30,
                    0.34,
                    0.28,
                    scurisci(colore, 0.7),
                );
            }
        }
        TipoElemento::CassaTech => {
            let c = corpo!();
            c.scatola([0.0, 0.45, 0.0], [0.95, 0.9, 0.95], colore, peso);
            let c = dettaglio!();
            c.emissivo_corrente = emissivo.max(1.1);
            c.scatola([0.0, 0.72, 0.49], [0.72, 0.09, 0.04], secondario, 0.0);
            c.scatola([0.0, 0.30, 0.49], [0.45, 0.07, 0.04], secondario, 0.0);
            c.scatola([0.49, 0.72, 0.0], [0.04, 0.09, 0.72], secondario, 0.0);
            c.emissivo_corrente = 0.0;
        }
        // Edifici gestiti sopra.
        TipoElemento::Casa
        | TipoElemento::Taverna
        | TipoElemento::Tempio
        | TipoElemento::Torre
        | TipoElemento::Fortezza => unreachable!(),
    }
    b.finisci()
}

/// Fonde gruppi locali trasformati (scala, rotazione Y, posizione+piano)
/// nella scena. Tinta per elemento sulle parti texturizzate.
fn fondi_trasformato(
    destinazione: &mut ScenaBuilder,
    gruppi: Vec<(Materiale, Vec<Vertice>, Vec<u32>)>,
    e: &Elemento,
) {
    let (sin, cos) = e.rotazione.sin_cos();
    let base_y = e.piano as f32 * pedine3d::ALTEZZA_PIANO + e.altezza;
    let tinta = e.colore;
    let tinta_attiva = tinta != [1.0, 1.0, 1.0];
    for (materiale, vertici, indici) in gruppi {
        let c = destinazione.m(materiale);
        let offset = c.vertici.len() as u32;
        for mut v in vertici {
            let x = v.pos[0] * e.scala[0];
            let y = v.pos[1] * e.scala[1];
            let z = v.pos[2] * e.scala[2];
            v.pos = [e.x + x * cos + z * sin, base_y + y, e.z - x * sin + z * cos];
            let n = v.normale;
            v.normale = normalize([n[0] * cos + n[2] * sin, n[1], -n[0] * sin + n[2] * cos]);
            if tinta_attiva && materiale == Materiale::Muro {
                v.colore = tinta;
                v.peso_texture = v.peso_texture.min(0.62);
            }
            c.vertici.push(v);
        }
        c.indici.extend(indici.iter().map(|i| i + offset));
    }
}

/// Cielo + terreno editor (griglia quadretti visibile, tema coerente).
fn ambiente_editor(b: &mut ScenaBuilder, tema: Tema) {
    // Cupola cielo semplice.
    let c = b.m(Materiale::Cielo);
    let raggio = 90.0;
    let lat = 10u32;
    let lon = 20u32;
    let (alto, basso) = match tema {
        Tema::Cyberpunk => ([0.05, 0.06, 0.16], [0.16, 0.10, 0.28]),
        Tema::Misto => ([0.13, 0.18, 0.38], [0.48, 0.36, 0.42]),
        Tema::Fantasy => ([0.16, 0.38, 0.78], [0.62, 0.74, 0.86]),
    };
    for i in 0..lat {
        let phi0 = i as f32 / lat as f32 * std::f32::consts::PI * 0.55;
        let phi1 = (i + 1) as f32 / lat as f32 * std::f32::consts::PI * 0.55;
        for j in 0..lon {
            let t0 = j as f32 / lon as f32 * std::f32::consts::TAU;
            let t1 = (j + 1) as f32 / lon as f32 * std::f32::consts::TAU;
            let punto = |phi: f32, t: f32| {
                [
                    raggio * phi.sin() * t.sin(),
                    raggio * phi.cos() - 6.0,
                    raggio * phi.sin() * t.cos(),
                ]
            };
            let miscela = i as f32 / lat as f32;
            let colore = [
                alto[0] + (basso[0] - alto[0]) * miscela,
                alto[1] + (basso[1] - alto[1]) * miscela,
                alto[2] + (basso[2] - alto[2]) * miscela,
            ];
            c.quad_colori(
                [
                    punto(phi0, t0),
                    punto(phi0, t1),
                    punto(phi1, t1),
                    punto(phi1, t0),
                ],
                [0.0, 1.0, 0.0],
                [colore; 4],
            );
        }
    }
    // Terreno + griglia.
    let terreno = match tema {
        Tema::Cyberpunk => [0.10, 0.11, 0.16],
        Tema::Misto => [0.20, 0.26, 0.17],
        Tema::Fantasy => [0.24, 0.42, 0.22],
    };
    // Suolo dettagliato: piatto nell'area di gioco (griglia/pedine),
    // micro-rilievi e macchie oltre; cyberpunk tinta scura.
    crate::terreno::heightfield(
        b.terreno(),
        [0.0, 0.0],
        45.0,
        56,
        |x, z| {
            let r = x.abs().max(z.abs());
            -0.01
                + crate::terreno::micro_rilievo(x, z, 971, 0.30)
                    * ((r - 40.0) / 5.0).clamp(0.0, 1.0)
        },
        |x, z, h, pendenza| {
            let base = crate::terreno::colore_suolo(
                x,
                z,
                h,
                pendenza,
                0.0,
                -5.0,
                crate::vegetazione::Stagione::Estate,
                972,
            );
            match tema {
                Tema::Cyberpunk => [base[0] * 0.35, base[1] * 0.38, base[2] * 0.55],
                Tema::Misto => [base[0] * 0.8, base[1] * 0.9, base[2] * 0.85],
                Tema::Fantasy => base,
            }
        },
        None,
    );
    let _ = terreno;
    let c = b.m(Materiale::Piano);
    let linea = match tema {
        Tema::Cyberpunk => [0.10, 0.55, 0.65],
        _ => [0.92, 0.90, 0.78],
    };
    c.emissivo_corrente = if tema == Tema::Cyberpunk { 0.55 } else { 0.06 };
    for i in -20..=20 {
        let v = i as f32 * 2.0;
        c.scatola([v, 0.005, 0.0], [0.045, 0.012, 80.0], linea, 0.0);
        c.scatola([0.0, 0.005, v], [80.0, 0.012, 0.045], linea, 0.0);
    }
    c.emissivo_corrente = 0.0;
}

/// Geometria completa della scena editor: ambiente + elementi + pedine.
/// `selezionato` evidenzia l'elemento (anello) e la pedina selezionata.
pub fn genera_scena_editor(
    stato: &StatoEditor,
    selezionato: Option<u64>,
    pedina_selezionata: Option<u64>,
) -> Vec<(Materiale, Vec<Vertice>, Vec<u32>)> {
    let tema = stato.tema();
    let mut b = ScenaBuilder::default();
    ambiente_editor(&mut b, tema);
    for e in &stato.elementi {
        let gruppi = geometria_elemento(e, tema);
        fondi_trasformato(&mut b, gruppi, e);
        if selezionato == Some(e.id) {
            let c = b.m(Materiale::Piano);
            c.emissivo_corrente = 1.5;
            let r = raggio_elemento(e);
            c.cilindro([e.x, 0.06, e.z], r, r, 0.05, [1.0, 0.85, 0.30]);
            c.emissivo_corrente = 0.0;
        }
    }
    let pedine = stato.pedine_modello();
    pedine3d::genera_pedine(&mut b, &pedine, pedine3d::ALTEZZA_PIANO, pedina_selezionata);
    b.finisci()
}

#[cfg(test)]
mod test {
    use super::*;

    #[test]
    fn piazza_sposta_snap_undo_redo_elimina() {
        let mut editor = Editor::nuovo(StatoEditor::nuovo("Prova", Tema::Fantasy));
        let muro = editor.piazza(TipoElemento::Muro, 3.4, 2.6);
        // Snap passo 1: 3.4→3, 2.6→3.
        let e = editor.elemento(muro).unwrap();
        assert_eq!((e.x, e.z), (3.0, 3.0));
        editor.sposta(muro, 5.0, 5.0, true);
        assert_eq!(editor.elemento(muro).unwrap().x, 5.0);
        assert!(editor.annulla());
        assert_eq!(editor.elemento(muro).unwrap().x, 3.0);
        assert!(editor.ripeti());
        assert_eq!(editor.elemento(muro).unwrap().x, 5.0);
        editor.ruota(muro, std::f32::consts::FRAC_PI_2, true);
        editor.imposta_scala(muro, [2.0, 1.0, 1.0], true);
        editor.modifica(muro, |e| {
            e.colore = [0.8, 0.2, 0.2];
            e.materiale = MaterialeElemento::Mattoni;
        });
        assert_eq!(
            editor.elemento(muro).unwrap().materiale,
            MaterialeElemento::Mattoni
        );
        let copia = editor.duplica(muro).unwrap();
        assert_eq!(editor.stato.elementi.len(), 2);
        assert!(editor.elimina(copia));
        assert!(editor.elimina(muro));
        assert!(editor.stato.elementi.is_empty());
        assert!(editor.annulla());
        assert_eq!(editor.stato.elementi.len(), 1);
        // Snap disattivato: coordinate libere.
        editor.snap = false;
        let albero = editor.piazza(TipoElemento::Albero, 1.37, 2.71);
        assert_eq!(editor.elemento(albero).unwrap().x, 1.37);
    }

    #[test]
    fn salva_carica_scena_versionata() {
        let mut editor = Editor::nuovo(preset_casa(Tema::Cyberpunk, 7));
        let json = editor.salva_json();
        assert!(json.contains("braciere-scena"));
        let elementi = editor.stato.elementi.len();
        let pedine = editor.stato.pedine.len();
        let mut altro = Editor::nuovo(StatoEditor::nuovo("Vuota", Tema::Fantasy));
        altro.carica_json(&json).unwrap();
        assert_eq!(altro.stato.elementi.len(), elementi);
        assert_eq!(altro.stato.pedine.len(), pedine);
        assert_eq!(altro.stato.tema(), Tema::Cyberpunk);
        // Pedine round-trip nel modello canonico.
        assert_eq!(altro.stato.pedine_modello()[0].nome, "Aria la Lesta");
        // Versione futura e formato estraneo rifiutati, stato intatto.
        assert!(altro
            .carica_json(r#"{"format":"braciere-scena","version":99,"stato":{}}"#)
            .is_err());
        assert!(altro
            .carica_json(r#"{"format":"altro","version":1}"#)
            .is_err());
        assert_eq!(altro.stato.elementi.len(), elementi);
        // Campo sconosciuto tollerato.
        let con_extra = json.replace(
            &format!("\"appVersion\": \"{}\"", env!("CARGO_PKG_VERSION")),
            &format!(
                "\"appVersion\": \"{}\", \"campoFuturo\": true",
                env!("CARGO_PKG_VERSION")
            ),
        );
        assert!(altro.carica_json(&con_extra).is_ok());
        let _ = &mut editor;
    }

    #[test]
    fn preset_generano_scene_complete_e_deterministiche() {
        for (nome, preset) in [
            ("citta", preset_citta(Tema::Fantasy, 42)),
            ("citta-cyber", preset_citta(Tema::Cyberpunk, 42)),
            ("isola", preset_isola(Tema::Fantasy, 42)),
            ("dungeon", preset_dungeon(Tema::Fantasy, 42)),
            ("casa", preset_casa(Tema::Misto, 42)),
        ] {
            assert!(
                preset.elementi.len() >= 12,
                "{nome}: {} elementi",
                preset.elementi.len()
            );
            assert!(preset.pedine.len() >= 3, "{nome}: pedine");
            let gruppi = genera_scena_editor(&preset, None, None);
            let vertici: usize = gruppi.iter().map(|(_, v, _)| v.len()).sum();
            assert!(vertici > 3000, "{nome}: {vertici} vertici");
            for (_, v, i) in &gruppi {
                assert!(i.iter().all(|idx| (*idx as usize) < v.len()), "{nome}");
                assert!(
                    v.iter()
                        .all(|vertice| vertice.pos.iter().all(|x| x.is_finite())),
                    "{nome}"
                );
            }
        }
        // Determinismo da seme.
        assert_eq!(
            preset_citta(Tema::Fantasy, 42),
            preset_citta(Tema::Fantasy, 42)
        );
        assert_ne!(
            preset_citta(Tema::Fantasy, 42),
            preset_citta(Tema::Fantasy, 43)
        );
    }

    #[test]
    fn ogni_tipo_elemento_genera_geometria() {
        for tipo in TipoElemento::TUTTI {
            let mut stato = StatoEditor::nuovo("Prova", Tema::Fantasy);
            piazza_preset(&mut stato, tipo, 0.0, 0.0, 0.3, [1.0, 1.0, 1.0]);
            let gruppi = genera_scena_editor(&stato, None, None);
            let vertici: usize = gruppi.iter().map(|(_, v, _)| v.len()).sum();
            assert!(vertici > 500, "{}: {vertici} vertici", tipo.nome());
        }
        assert_eq!(TipoElemento::TUTTI.len(), 49);
    }
}
