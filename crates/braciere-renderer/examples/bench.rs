//! Benchmark/screenshot offscreen nativo del crate renderer
//! (stesso percorso del prototipo 5.0, senza egui): misura FPS
//! software (llvmpipe in CI/headless) dichiarati come tali.
//!
//! Uso: cargo run --release --example bench --
//!   [--preset edificio|isola|citta|casa|dungeon]
//!   [--scena-json file.json]        (formato mappa.rs)
//!   [--qualita bassa|media|alta|ultra] [--effetti tutti|nessuno]
//!   [--grading neutro|cinematico|caldo|freddo|notte] [--ora 10.5]
//!   [--larghezza 1280] [--altezza 800] [--frame 30]
//!   [--screenshot out.png]

use braciere_renderer::materiali::{TextureMuro, TextureTetto};
use braciere_renderer::renderer::{Grading, Impostazioni, Qualita, SceneRenderer};
use braciere_renderer::scena::{Preset, Scena};
use braciere_renderer::Camera;

fn arg(args: &[String], nome: &str) -> Option<String> {
    args.windows(2).find(|w| w[0] == nome).map(|w| w[1].clone())
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let larghezza: u32 = arg(&args, "--larghezza")
        .and_then(|s| s.parse().ok())
        .unwrap_or(1280);
    let altezza: u32 = arg(&args, "--altezza")
        .and_then(|s| s.parse().ok())
        .unwrap_or(800);
    let frame: u32 = arg(&args, "--frame")
        .and_then(|s| s.parse().ok())
        .unwrap_or(30);

    let scena = if let Some(file) = arg(&args, "--scena-json") {
        let json = std::fs::read_to_string(&file).expect("leggi scena-json");
        braciere_renderer::mappa::scena_da_json(&json)
            .expect("scena-json valida")
            .scena
    } else {
        match arg(&args, "--preset").as_deref() {
            Some("isola") => Scena::Preset(Preset::Isola),
            Some("citta") | Some("città") => Scena::Preset(Preset::Citta),
            Some(nome @ ("casa" | "dungeon" | "citta-editor" | "isola-editor")) => {
                let preset = nome.trim_end_matches("-editor");
                let tema = arg(&args, "--tema").unwrap_or_else(|| "fantasy".into());
                braciere_renderer::mappa::scena_da_json(&format!(
                    r#"{{"preset":"{preset}","tema":"{tema}","seme":42,"pedine":[]}}"#
                ))
                .expect("preset editor")
                .scena
            }
            _ => Scena::Preset(Preset::Edificio),
        }
    };

    let mut imp = if arg(&args, "--effetti").as_deref() == Some("nessuno") {
        Impostazioni::senza_effetti()
    } else {
        Impostazioni::default()
    };
    if let Some(q) = arg(&args, "--qualita").and_then(|s| Qualita::da_nome(&s)) {
        imp.qualita = q;
    }
    if let Some(g) = arg(&args, "--grading").and_then(|s| Grading::da_nome(&s)) {
        imp.grading = g;
    }
    if let Some(ora) = arg(&args, "--ora").and_then(|s| s.parse().ok()) {
        imp.ora = ora;
    }
    if let Some(stagione) =
        arg(&args, "--stagione").and_then(|s| braciere_renderer::vegetazione::Stagione::da_nome(&s))
    {
        imp.stagione = stagione;
    }
    if let Some(tempo) = arg(&args, "--tempo").and_then(|s| s.parse().ok()) {
        imp.tempo = tempo;
    }

    let instance = wgpu::Instance::new(&wgpu::InstanceDescriptor {
        backends: wgpu::Backends::all(),
        ..Default::default()
    });
    let adapter = pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions {
        power_preference: wgpu::PowerPreference::HighPerformance,
        compatible_surface: None,
        force_fallback_adapter: false,
    }))
    .or_else(|| {
        pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions {
            power_preference: wgpu::PowerPreference::LowPower,
            compatible_surface: None,
            force_fallback_adapter: true,
        }))
    })
    .expect("nessun adapter wgpu disponibile");
    let info = adapter.get_info();
    eprintln!(
        "adapter: {} ({:?}, backend {:?})",
        info.name, info.device_type, info.backend
    );
    let (device, queue) = pollster::block_on(adapter.request_device(
        &wgpu::DeviceDescriptor {
            label: Some("braciere renderer bench"),
            required_features: wgpu::Features::empty(),
            required_limits: wgpu::Limits::default(),
            memory_hints: Default::default(),
        },
        None,
    ))
    .expect("request_device fallita");

    let formato = wgpu::TextureFormat::Rgba8UnormSrgb;
    let mut renderer = SceneRenderer::new(&device, &queue, formato);
    let camera = Camera::per_scena(&scena);
    let vista = camera.vista(larghezza as f32 / altezza as f32);
    let target = device.create_texture(&wgpu::TextureDescriptor {
        label: Some("bench target"),
        size: wgpu::Extent3d {
            width: larghezza,
            height: altezza,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: formato,
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
        view_formats: &[],
    });
    let target_view = target.create_view(&wgpu::TextureViewDescriptor::default());

    let render_frame = |renderer: &mut SceneRenderer, imp: &Impostazioni| {
        let mut encoder = device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
            label: Some("encoder bench"),
        });
        renderer.render(
            &device,
            &queue,
            &mut encoder,
            Some(&target_view),
            &vista,
            &scena,
            TextureMuro::Pietra,
            TextureTetto::Tegole,
            imp,
            (larghezza, altezza),
        );
        queue.submit(Some(encoder.finish()));
    };

    render_frame(&mut renderer, &imp);
    device.poll(wgpu::Maintain::Wait);
    if frame > 0 {
        let inizio = std::time::Instant::now();
        for i in 0..frame {
            let mut imp_frame = imp;
            imp_frame.tempo = i as f32 / 60.0;
            render_frame(&mut renderer, &imp_frame);
            device.poll(wgpu::Maintain::Wait);
        }
        let ms = inizio.elapsed().as_secs_f64() * 1000.0 / frame as f64;
        eprintln!(
            "benchmark: {} frame, {:.1} ms/frame, {:.1} FPS (qualità {}, viewport {}x{}, adapter {})",
            frame,
            ms,
            1000.0 / ms,
            imp.qualita.nome(),
            larghezza,
            altezza,
            info.name
        );
    }
    if let Some((rw, rh)) = renderer.dimensione_render() {
        eprintln!("render interno: {rw}x{rh} (viewport {larghezza}x{altezza})");
    }

    if let Some(path) = arg(&args, "--screenshot") {
        render_frame(&mut renderer, &imp);
        let bytes_per_row = larghezza * 4;
        let buffer = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("bench readback"),
            size: (bytes_per_row * altezza) as u64,
            usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
            mapped_at_creation: false,
        });
        let mut encoder = device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
            label: Some("copy bench"),
        });
        encoder.copy_texture_to_buffer(
            wgpu::TexelCopyTextureInfo {
                texture: &target,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            wgpu::TexelCopyBufferInfo {
                buffer: &buffer,
                layout: wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(bytes_per_row),
                    rows_per_image: Some(altezza),
                },
            },
            wgpu::Extent3d {
                width: larghezza,
                height: altezza,
                depth_or_array_layers: 1,
            },
        );
        queue.submit(Some(encoder.finish()));
        let slice = buffer.slice(..);
        slice.map_async(wgpu::MapMode::Read, |_| {});
        device.poll(wgpu::Maintain::Wait);
        let dati = slice.get_mapped_range();
        let file = std::fs::File::create(&path).expect("crea screenshot");
        let mut encoder_png = png::Encoder::new(std::io::BufWriter::new(file), larghezza, altezza);
        encoder_png.set_color(png::ColorType::Rgba);
        encoder_png.set_depth(png::BitDepth::Eight);
        let mut writer = encoder_png.write_header().expect("header png");
        writer.write_image_data(&dati).expect("dati png");
        writer.finish().expect("fine png");
        eprintln!("screenshot: {path}");
    }
}
