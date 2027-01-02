//! Superficie browser del renderer 5.0 (solo wasm32): canvas nel
//! riquadro mappa esistente, dietro flag in `src/js/renderer50.js`.
//! Backend: WebGPU se disponibile, fallback WebGL2 (feature `webgl`
//! di wgpu); se nessuno dei due parte, `crea` fallisce come valore
//! e la glue resta sulla vista Three.js 4.3 invariata.

use crate::mappa;
use crate::materiali::{self, TextureMuro, TextureTetto};
use crate::renderer::{Grading, Impostazioni, Qualita, SceneRenderer};
use crate::scena::Scena;
use crate::Camera;
use std::sync::Arc;
use wasm_bindgen::prelude::*;
use web_sys::HtmlCanvasElement;

#[wasm_bindgen]
pub struct VistaRenderer50 {
    device: wgpu::Device,
    queue: wgpu::Queue,
    surface: wgpu::Surface<'static>,
    config: wgpu::SurfaceConfiguration,
    renderer: SceneRenderer,
    scena: Scena,
    camera: Camera,
    imp: Impostazioni,
    muro: TextureMuro,
    tetto: TextureTetto,
    viewport: (u32, u32),
    backend: String,
    adapter: String,
    versione_texture: u64,
}

fn errore(e: impl std::fmt::Display) -> JsValue {
    JsValue::from_str(&e.to_string())
}

#[wasm_bindgen]
impl VistaRenderer50 {
    /// Crea device+surface sul canvas dato. Async: adapter/device
    /// sono promise nel browser. Errore = niente WebGPU/WebGL2
    /// utilizzabile: il chiamante resta su Three.js.
    pub async fn crea(canvas: HtmlCanvasElement) -> Result<VistaRenderer50, JsValue> {
        let instance = wgpu::Instance::new(&wgpu::InstanceDescriptor {
            backends: wgpu::Backends::BROWSER_WEBGPU | wgpu::Backends::GL,
            ..Default::default()
        });
        let surface = instance
            .create_surface(wgpu::SurfaceTarget::Canvas(canvas.clone()))
            .map_err(errore)?;
        let adapter = instance
            .request_adapter(&wgpu::RequestAdapterOptions {
                power_preference: wgpu::PowerPreference::HighPerformance,
                compatible_surface: Some(&surface),
                force_fallback_adapter: false,
            })
            .await
            .ok_or_else(|| JsValue::from_str("nessun adapter WebGPU/WebGL2"))?;
        let info = adapter.get_info();
        // Limiti pavimento WebGL2: il percorso base del renderer è
        // pensato per questi (niente compute/storage), così lo
        // stesso device va bene su entrambi i backend.
        let mut limiti = wgpu::Limits::downlevel_webgl2_defaults();
        limiti.max_texture_dimension_2d = 8192;
        let (device, queue) = adapter
            .request_device(
                &wgpu::DeviceDescriptor {
                    label: Some("braciere renderer 5.0"),
                    required_features: wgpu::Features::empty(),
                    required_limits: limiti,
                    memory_hints: Default::default(),
                },
                None,
            )
            .await
            .map_err(errore)?;
        let caps = surface.get_capabilities(&adapter);
        let formato = caps
            .formats
            .iter()
            .copied()
            .find(|f| f.is_srgb())
            .unwrap_or(caps.formats[0]);
        let (w, h) = (canvas.width().max(16), canvas.height().max(16));
        let config = wgpu::SurfaceConfiguration {
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
            format: formato,
            width: w,
            height: h,
            present_mode: wgpu::PresentMode::Fifo,
            alpha_mode: caps.alpha_modes[0],
            view_formats: vec![],
            desired_maximum_frame_latency: 2,
        };
        surface.configure(&device, &config);
        let renderer = SceneRenderer::new(&device, &queue, formato);
        let scena = Scena::Preset(crate::scena::Preset::Edificio);
        let camera = Camera::per_scena(&scena);
        Ok(VistaRenderer50 {
            device,
            queue,
            surface,
            config,
            renderer,
            scena,
            camera,
            imp: Impostazioni::default(),
            muro: TextureMuro::Pietra,
            tetto: TextureTetto::Tegole,
            viewport: (w, h),
            backend: format!("{:?}", info.backend),
            adapter: info.name,
            versione_texture: 0,
        })
    }

    /// Scena dalla mappa 4.3 / preset generato (JSON, vedi mappa.rs).
    /// Ritorna JSON diagnostico {elementi,pedine,preset,camera}.
    pub fn imposta_scena(&mut self, json: &str) -> Result<String, JsValue> {
        let out = mappa::scena_da_json(json).map_err(errore)?;
        self.camera = Camera::per_scena(&out.scena);
        self.scena = out.scena;
        Ok(serde_json::json!({
            "elementi": out.elementi,
            "pedine": out.pedine,
            "preset": out.preset,
            "camera": [self.camera.yaw, self.camera.pitch, self.camera.distanza,
                       self.camera.target[0], self.camera.target[1], self.camera.target[2]],
        })
        .to_string())
    }

    pub fn imposta_camera(
        &mut self,
        yaw: f32,
        pitch: f32,
        distanza: f32,
        tx: f32,
        ty: f32,
        tz: f32,
    ) {
        let finito = |x: f32, d: f32| if x.is_finite() { x } else { d };
        self.camera = Camera {
            yaw: finito(yaw, 0.55),
            pitch: finito(pitch, 0.5).clamp(0.05, 1.5),
            distanza: finito(distanza, 26.0).clamp(2.0, 90.0),
            target: [
                finito(tx, 0.0).clamp(-200.0, 200.0),
                finito(ty, 1.0).clamp(-10.0, 40.0),
                finito(tz, 0.0).clamp(-200.0, 200.0),
            ],
        };
    }

    /// Opzioni qualità/effetti/grading/texture (JSON, campi
    /// opzionali): qualita bassa|media|alta|ultra, grading
    /// neutro|cinematico|caldo|freddo|notte, ora 0..24, ombre/pbr/
    /// riflessi/bloom/nebbia/gradingOn booleani, bloomIntensita,
    /// nebbiaDensita, esposizione, contrasto, saturazione,
    /// temperatura, muro pietra|legno|mattoni, tetto
    /// tegole|ardesia|paglia. Preset scalabili GPU modesta+5K:
    /// vedi Qualita::parametri (tetto pixel 1,2/2,5/4,2/8,3 MP).
    pub fn imposta_opzioni(&mut self, json: &str) -> Result<(), JsValue> {
        let v: serde_json::Value = serde_json::from_str(json).map_err(errore)?;
        let testo = |k: &str| v.get(k).and_then(|x| x.as_str()).unwrap_or("");
        let bool_ = |k: &str| v.get(k).and_then(|x| x.as_bool());
        let num = |k: &str| {
            v.get(k)
                .and_then(|x| x.as_f64())
                .filter(|x| x.is_finite())
                .map(|x| x as f32)
        };
        if let Some(q) = Qualita::da_nome(testo("qualita")) {
            self.imp.qualita = q;
        }
        if let Some(g) = Grading::da_nome(testo("grading")) {
            self.imp.grading = g;
        }
        if let Some(x) = bool_("ombre") {
            self.imp.ombre = x;
        }
        if let Some(x) = bool_("pbr") {
            self.imp.pbr = x;
        }
        if let Some(x) = bool_("riflessi") {
            self.imp.riflessi = x;
        }
        if let Some(x) = bool_("bloom") {
            self.imp.bloom = x;
        }
        if let Some(x) = bool_("nebbia") {
            self.imp.nebbia = x;
        }
        if let Some(x) = bool_("gradingOn") {
            self.imp.grading_on = x;
        }
        if let Some(x) = num("ora") {
            self.imp.ora = x.clamp(0.0, 24.0);
        }
        if let Some(x) = num("bloomIntensita") {
            self.imp.bloom_intensita = x.clamp(0.0, 2.0);
        }
        if let Some(x) = num("bloomSoglia") {
            self.imp.bloom_soglia = x.clamp(0.0, 2.0);
        }
        if let Some(x) = num("nebbiaDensita") {
            self.imp.nebbia_densita = x.clamp(0.0, 0.2);
        }
        if let Some(x) = num("esposizione") {
            self.imp.esposizione = x.clamp(0.2, 3.0);
        }
        if let Some(x) = num("contrasto") {
            self.imp.contrasto = x.clamp(0.5, 1.8);
        }
        if let Some(x) = num("saturazione") {
            self.imp.saturazione = x.clamp(0.0, 2.0);
        }
        if let Some(x) = num("temperatura") {
            self.imp.temperatura = x.clamp(-1.0, 1.0);
        }
        if let Some(m) = TextureMuro::da_nome(testo("muro")) {
            self.muro = m;
        }
        if let Some(t) = TextureTetto::da_nome(testo("tetto")) {
            self.tetto = t;
        }
        Ok(())
    }

    /// Texture muro personalizzata: pixel RGBA decodificati dal
    /// browser (immagine scelta dall'utente) -> set PBR derivato.
    pub fn texture_personalizzata(&mut self, rgba: &[u8], w: u32, h: u32) -> Result<(), JsValue> {
        let set = materiali::set_pbr_da_rgba(rgba, w as usize, h as usize).map_err(errore)?;
        self.versione_texture += 1;
        self.renderer.imposta_texture_personalizzata(
            &self.device,
            &self.queue,
            &Arc::new(set),
            self.versione_texture,
        );
        self.muro = TextureMuro::Pietra; // il set utente sostituisce "Pietra"
        Ok(())
    }

    pub fn ridimensiona(&mut self, w: u32, h: u32) {
        let (w, h) = (w.clamp(16, 8192), h.clamp(16, 8192));
        if (w, h) != self.viewport {
            self.viewport = (w, h);
            self.config.width = w;
            self.config.height = h;
            self.surface.configure(&self.device, &self.config);
        }
    }

    /// Un frame. Ritorna false se la surface va ricreata (Lost/
    /// Outdated gestiti qui con riconfigurazione; Timeout/altro =
    /// salta il frame, la glue riprova al prossimo rAF).
    pub fn render(&mut self, tempo: f32) -> bool {
        self.imp.tempo = if tempo.is_finite() { tempo } else { 0.0 };
        let frame = match self.surface.get_current_texture() {
            Ok(f) => f,
            Err(wgpu::SurfaceError::Lost | wgpu::SurfaceError::Outdated) => {
                self.surface.configure(&self.device, &self.config);
                return false;
            }
            Err(_) => return false,
        };
        let view = frame
            .texture
            .create_view(&wgpu::TextureViewDescriptor::default());
        let vista = self
            .camera
            .vista(self.viewport.0 as f32 / self.viewport.1 as f32);
        let mut encoder = self
            .device
            .create_command_encoder(&wgpu::CommandEncoderDescriptor {
                label: Some("encoder renderer 5.0"),
            });
        self.renderer.render(
            &self.device,
            &self.queue,
            &mut encoder,
            Some(&view),
            &vista,
            &self.scena,
            self.muro,
            self.tetto,
            &self.imp,
            self.viewport,
        );
        self.queue.submit(Some(encoder.finish()));
        frame.present();
        true
    }

    /// Diagnostica per pannello/report: backend, adapter, render
    /// interno effettivo (scala+tetto pixel della qualità scelta).
    pub fn info(&self) -> String {
        let (rw, rh) = self.renderer.dimensione_render().unwrap_or_else(|| {
            self.imp
                .qualita
                .dimensione_render(self.viewport.0, self.viewport.1)
        });
        serde_json::json!({
            "backend": self.backend,
            "adapter": self.adapter,
            "viewport": [self.viewport.0, self.viewport.1],
            "renderInterno": [rw, rh],
            "qualita": self.imp.qualita.nome(),
        })
        .to_string()
    }
}
