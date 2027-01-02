//! Braciere Sessioni — guscio Android dedicato SOLO ai giocatori.
//!
//! Crate minimo da zero (4.3.0), separato dal guscio DM (`src-tauri/`):
//! - una sola finestra (`main`) con il frontend sessione
//!   (`src/session` + `src/shared`, assemblato da `../build-frontend.js`);
//! - nessun comando Tauri registrato e capabilities vuote: la webview
//!   del giocatore non può invocare nulla di nativo, e in questo
//!   binario non esistono proprio dialoghi, campagne o strumenti DM;
//! - unico plugin: deep link `braciere://join/CODICE`, letto in Rust
//!   e consegnato al frontend come hash `#join=CODICE`, che la pagina
//!   sessione già sa interpretare (prefill del codice, nessun ingresso
//!   automatico: nome e conferma restano del giocatore).

use std::sync::Mutex;

use tauri::Manager;
use tauri_plugin_deep_link::DeepLinkExt;

/// Codice arrivato da deep link prima che la pagina fosse pronta
/// (avvio a freddo): consegnato a caricamento completato.
static PENDING_CODE: Mutex<Option<String>> = Mutex::new(None);

/// Estrae e valida il codice da `braciere://join/CODICE`.
/// Accetta solo lettere, cifre e trattino (formato codici sessione):
/// il valore finisce in un `eval`, quindi niente caratteri liberi.
fn parse_join_code(url: &str) -> Option<String> {
    let rest = url.strip_prefix("braciere://join/")?;
    let code: String = rest
        .chars()
        .take_while(|c| c.is_ascii_alphanumeric() || *c == '-')
        .collect();
    // Niente resto non valido dopo il codice (query a parte).
    let tail = &rest[code.len()..];
    if code.len() < 5 || !(tail.is_empty() || tail.starts_with('?')) {
        return None;
    }
    Some(code.to_ascii_uppercase())
}

fn deliver_code(eval: impl Fn(&str) -> tauri::Result<()>, code: &str) {
    // code è validato da parse_join_code: solo [A-Z0-9-].
    let _ = eval(&format!("location.hash = 'join={code}';"));
}

fn handle_urls(app: &tauri::AppHandle, urls: &[tauri::Url]) {
    for url in urls {
        if let Some(code) = parse_join_code(url.as_str()) {
            if let Ok(mut pending) = PENDING_CODE.lock() {
                *pending = Some(code.clone());
            }
            if let Some(window) = app.get_webview_window("main") {
                deliver_code(|js| window.eval(js), &code);
            }
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_deep_link::init())
        .on_page_load(|window, payload| {
            if payload.event() == tauri::webview::PageLoadEvent::Finished {
                if let Ok(mut pending) = PENDING_CODE.lock() {
                    if let Some(code) = pending.take() {
                        deliver_code(|js| window.eval(js), &code);
                    }
                }
            }
        })
        .setup(|app| {
            // Avvio a freddo da deep link + risvegli ad app già aperta.
            if let Ok(Some(urls)) = app.deep_link().get_current() {
                handle_urls(app.handle(), &urls);
            }
            let handle = app.handle().clone();
            app.deep_link().on_open_url(move |event| {
                handle_urls(&handle, &event.urls());
            });
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("errore durante l'avvio di Braciere Sessioni");
}

#[cfg(test)]
mod tests {
    use super::parse_join_code;

    #[test]
    fn codice_valido() {
        assert_eq!(
            parse_join_code("braciere://join/ABCDE-FGHJK").as_deref(),
            Some("ABCDE-FGHJK")
        );
        assert_eq!(
            parse_join_code("braciere://join/abcde-fghjk?x=1").as_deref(),
            Some("ABCDE-FGHJK")
        );
    }

    #[test]
    fn rifiuti() {
        assert_eq!(parse_join_code("braciere://join/AB"), None);
        assert_eq!(parse_join_code("braciere://altro/ABCDE-FGHJK"), None);
        assert_eq!(parse_join_code("https://join/ABCDE-FGHJK"), None);
        assert_eq!(parse_join_code("braciere://join/ABCDE';alert(1)"), None);
    }
}
