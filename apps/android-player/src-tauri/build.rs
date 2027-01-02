use std::path::Path;

/// Come nel guscio DM: l'icona sorgente viaggia in base64
/// (`icons/app-icon.png.b64`) perché i binari non passano dal canale
/// di pubblicazione. La CI genera le misure vere con `tauri icon`;
/// qui ricreiamo solo le PNG mancanti referenziate da tauri.conf.json
/// perché `generate_context!` non fallisca da checkout pulito.
fn ensure_icons() {
    let icons = Path::new("icons");
    let needed = ["32x32.png", "128x128.png", "128x128@2x.png", "icon.png"];
    if needed.iter().all(|name| icons.join(name).exists()) {
        return;
    }
    let Ok(encoded) = std::fs::read_to_string(icons.join("app-icon.png.b64")) else {
        return;
    };
    let Some(png) = decode_base64(&encoded) else {
        return;
    };
    let _ = std::fs::create_dir_all(icons);
    if !icons.join("app-icon.png").exists() {
        let _ = std::fs::write(icons.join("app-icon.png"), &png);
    }
    for name in needed {
        let path = icons.join(name);
        if !path.exists() {
            let _ = std::fs::write(path, &png);
        }
    }
}

/// Decodifica base64 standard senza dipendenze (build script leggero).
fn decode_base64(input: &str) -> Option<Vec<u8>> {
    fn value(byte: u8) -> Option<u32> {
        match byte {
            b'A'..=b'Z' => Some(u32::from(byte - b'A')),
            b'a'..=b'z' => Some(u32::from(byte - b'a') + 26),
            b'0'..=b'9' => Some(u32::from(byte - b'0') + 52),
            b'+' => Some(62),
            b'/' => Some(63),
            _ => None,
        }
    }
    let mut out = Vec::new();
    let mut acc: u32 = 0;
    let mut bits = 0;
    for byte in input.bytes() {
        if byte == b'=' || byte.is_ascii_whitespace() {
            continue;
        }
        acc = (acc << 6) | value(byte)?;
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push((acc >> bits) as u8);
        }
    }
    if out.starts_with(b"\x89PNG\r\n\x1a\n") {
        Some(out)
    } else {
        None
    }
}

fn main() {
    println!("cargo:rerun-if-changed=icons/app-icon.png.b64");
    println!("cargo:rerun-if-changed=tauri.conf.json");
    ensure_icons();
    tauri_build::build()
}
