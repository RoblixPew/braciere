//! Braciere — crate renderer wgpu del pivot 5.0.
//!
//! Estratto dal prototipo `~/workspace/braciere-5.0/prototipo/src/`
//! (blocco renderer, docs/pivot/blocco-renderer.md): moduli
//! `renderer` (HDR, ombre PCF, PBR, riflessi planari, bloom, nebbia
//! volumetrica, grading LUT, qualità scalabile), `scena` (preset
//! edificio/isola organica/città), `edifici` (parametrici: piani,
//! tetti a falde, finestre), `editor` (posizionabili + preset
//! città/isola/dungeon/casa), `materiali` (set PBR procedurali +
//! import texture utente), `pedine3d` (modelli pedina) e `modello`
//! (loro dipendenza: pedina canonica). **Niente egui, niente dadi**:
//! la variante `Scena::Dadi` del prototipo è stata rimossa in
//! estrazione, i dadi restano quelli 4.3 intoccati.
//!
//! Consumatori: vista 3D alternativa dietro flag nella sezione Mappa
//! 4.3 (`src/web.rs`, WASM) e benchmark/screenshot offscreen nativo
//! (`examples/bench.rs`). A flag spento la UI non carica nulla di
//! questo crate e la vista Three.js 4.3 è invariata.

pub mod edifici;
pub mod editor;
pub mod mappa;
pub mod materiali;
// API del modello canonico: parte usata dai test e dai blocchi successivi.
#[allow(dead_code)]
pub mod modello;
pub mod pedine3d;
pub mod renderer;
pub mod scena;
pub mod terreno;
pub mod vegetazione;

#[cfg(target_arch = "wasm32")]
mod web;

use renderer::{guarda, inverti, mat_mul, prospettiva, Vista};
use scena::Scena;

/// Camera orbitale (yaw/pitch/distanza/target), stessa convenzione
/// del prototipo e dei controlli 3D DM=giocatori della 4.3:
/// destro trascinato ruota, centrale/Maiusc sposta, rotella zoom.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Camera {
    pub yaw: f32,
    pub pitch: f32,
    pub distanza: f32,
    pub target: [f32; 3],
}

impl Camera {
    pub fn per_scena(scena: &Scena) -> Self {
        let (yaw, pitch, distanza, target) = scena.camera();
        Camera {
            yaw,
            pitch,
            distanza,
            target,
        }
    }

    pub fn eye(&self) -> [f32; 3] {
        [
            self.target[0] + self.distanza * self.yaw.sin() * self.pitch.cos(),
            self.target[1] + self.distanza * self.pitch.sin(),
            self.target[2] + self.distanza * self.yaw.cos() * self.pitch.cos(),
        ]
    }

    pub fn vista(&self, aspect: f32) -> Vista {
        let eye = self.eye();
        let mvp = mat_mul(
            &prospettiva(45f32.to_radians(), aspect.max(0.1), 0.1, 220.0),
            &guarda(eye, self.target, [0.0, 1.0, 0.0]),
        );
        Vista {
            mvp,
            inv_vp: inverti(&mvp),
            eye,
            target: self.target,
        }
    }
}
