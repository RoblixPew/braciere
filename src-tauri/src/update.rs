//! Aggiornamenti desktop tramite GitHub Releases (Braciere 1.5.0).
//!
//! Flusso, sempre con consenso esplicito dell'utente:
//! 1. `check_for_updates` interroga l'API pubblica GitHub
//!    (`/repos/RoblixPew/braciere/releases/latest`, nessun token) e
//!    confronta la versione con quella in esecuzione. Se l'API non è
//!    utilizzabile (tipico: rate-limit anonimo per IP, 60 richieste/ora)
//!    ripiega sul redirect di `github.com/.../releases/latest`, che
//!    rivela il tag senza consumare quota API: in quel caso note e
//!    installer non sono noti (`asset: null`) e l'interfaccia rimanda
//!    alla pagina della release.
//! 2. `download_update` scarica l'installer della piattaforma corrente
//!    nella cartella Download, solo da URL strettamente validati
//!    (`https://github.com/RoblixPew/braciere/releases/download/...`),
//!    verificando la dimensione attesa. Emette eventi di progresso
//!    `braciere://update-progress` verso la finestra chiamante.
//! 3. `open_downloaded_update` avvia/apre l'installer scaricato, solo
//!    su richiesta esplicita e solo per file nella cartella Download
//!    (o nella cartella temporanea di riserva) con nome installer
//!    Braciere della piattaforma corrente. Niente esecuzione silenziosa,
//!    niente aggiornamento senza consenso, dati/campagne intatti.
//!
//! Questo NON è l'updater firmato di Tauri (`tauri-plugin-updater`):
//! quello richiede una chiave privata di firma custodita come secret
//! GitHub Actions e artefatti firmati + `latest.json` generati dal
//! workflow. Finché chiave e workflow non sono predisposti (vedi
//! `docs/aggiornamenti-firmati.md`), questo percorso è il fallback
//! completo e funzionante: l'integrità è garantita da HTTPS verso
//! GitHub + dimensione attesa, non da una firma dell'editore; gli
//! installer restano non firmati e i sistemi operativi mostrano gli
//! avvisi già documentati nel README.
//!
//! Contratto frontend (nomi invoke, payload camelCase, eventi) è
//! documentato nel README, sezione «Aggiornamenti».

use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};
use tauri_plugin_opener::OpenerExt;

use crate::ensure_can_mutate;

/// Repository pubblico delle release. Unica origine ammessa per
/// controllo e download: nessun URL fornito dal frontend può
/// puntare altrove (vedi `validate_download_url`).
const REPO_OWNER: &str = "RoblixPew";
const REPO_NAME: &str = "braciere";
const API_LATEST_URL: &str = "https://api.github.com/repos/RoblixPew/braciere/releases/latest";
const LATEST_PAGE_URL: &str = "https://github.com/RoblixPew/braciere/releases/latest";
const RELEASES_PAGE_URL: &str = "https://github.com/RoblixPew/braciere/releases";
const DOWNLOAD_URL_PREFIX: &str = "https://github.com/RoblixPew/braciere/releases/download/";
const TAG_URL_PREFIX: &str = "https://github.com/RoblixPew/braciere/releases/tag/";

/// Versione in esecuzione (Cargo.toml, allineata a tauri.conf.json da
/// un test in lib.rs).
const CURRENT_VERSION: &str = env!("CARGO_PKG_VERSION");

/// Tetto per il JSON della release: le note possono essere lunghe, ma
/// non centinaia di MB.
const MAX_RELEASE_JSON_BYTES: u64 = 2 * 1024 * 1024;
/// Tetto per le note restituite al frontend (caratteri).
const MAX_NOTES_CHARS: usize = 20_000;
/// Tetto per un installer scaricato (l'AppImage 1.4.0 è ~78 MB).
const MAX_INSTALLER_BYTES: u64 = 500 * 1024 * 1024;
/// Evento di progresso download verso la finestra chiamante.
const UPDATE_PROGRESS_EVENT: &str = "braciere://update-progress";

fn user_agent() -> String {
    format!("Braciere/{CURRENT_VERSION} (+https://github.com/{REPO_OWNER}/{REPO_NAME})")
}

// ---------------------------------------------------------------------------
// Tipi scambiati con il frontend (contratto invoke/eventi, camelCase)
// ---------------------------------------------------------------------------

/// Installer scelto per piattaforma/architettura corrente.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateAsset {
    /// Nome file, es. `Braciere_1.5.0_x64-setup.exe`.
    pub name: String,
    /// URL di download GitHub (validato).
    pub url: String,
    /// Dimensione attesa in byte.
    pub size: u64,
    /// `windows-setup` | `windows-msi` | `macos-dmg` |
    /// `linux-appimage` | `linux-deb`.
    pub kind: String,
}

/// Esito di `check_for_updates`.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    /// `true` se esiste una versione più recente di quella in uso.
    pub available: bool,
    /// Versione in esecuzione, es. `1.5.0`.
    pub current_version: String,
    /// Ultima versione pubblicata, senza `v` iniziale, es. `1.6.0`.
    pub version: String,
    /// Titolo della release (può essere vuoto dal fallback redirect).
    pub name: String,
    /// Note di release in Markdown (vuote dal fallback redirect).
    pub notes: String,
    /// Pagina della release su GitHub.
    pub release_url: String,
    /// Data di pubblicazione ISO 8601, se nota.
    pub published_at: Option<String>,
    /// Installer per questa piattaforma, se individuato. `null` dal
    /// fallback redirect o se la release non ha un installer adatto:
    /// l'interfaccia deve rimandare a `releaseUrl`.
    pub asset: Option<UpdateAsset>,
    /// `windows` | `macos` | `linux` | altro `target_os`.
    pub platform: String,
    /// `x86_64` | `aarch64` | altro `target_arch`.
    pub arch: String,
    /// `github-api` oppure `github-redirect` (fallback rate-limit).
    pub source: String,
    /// Riassunto in italiano pronto da mostrare.
    pub message: String,
}

/// Esito di `download_update`.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadedUpdate {
    /// Percorso del file scaricato (cartella Download).
    pub path: String,
    pub name: String,
    pub version: String,
    pub size: u64,
    /// `true` se il file era già presente con la dimensione attesa e
    /// non è stato riscaricato.
    pub reused: bool,
    pub message: String,
}

/// Esito di `open_downloaded_update`.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenedUpdate {
    pub path: String,
    pub message: String,
}

/// Payload dell'evento `braciere://update-progress`.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct UpdateProgress {
    phase: &'static str,
    downloaded: u64,
    total: u64,
    /// 0–100, oppure `null` se la dimensione totale è ignota.
    percent: Option<u32>,
}

// ---------------------------------------------------------------------------
// Piattaforma e scelta dell'installer
// ---------------------------------------------------------------------------

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Platform {
    Windows,
    MacOs,
    Linux,
    Other,
}

impl Platform {
    fn current() -> Self {
        if cfg!(target_os = "windows") {
            Platform::Windows
        } else if cfg!(target_os = "macos") {
            Platform::MacOs
        } else if cfg!(target_os = "linux") {
            Platform::Linux
        } else {
            Platform::Other
        }
    }

    fn as_str(&self) -> &'static str {
        match self {
            Platform::Windows => "windows",
            Platform::MacOs => "macos",
            Platform::Linux => "linux",
            Platform::Other => std::env::consts::OS,
        }
    }
}

/// L'app gira da AppImage? Il runtime imposta `APPIMAGE` con il
/// percorso del file `.AppImage` in esecuzione.
fn running_from_appimage() -> bool {
    std::env::var_os("APPIMAGE").is_some_and(|v| !v.is_empty())
}

/// Frammenti di nome che indicano l'architettura in un asset.
fn arch_fragments(arch: &str) -> &'static [&'static str] {
    match arch {
        "x86_64" => &["x86_64", "amd64", "x64"],
        "aarch64" => &["aarch64", "arm64"],
        _ => &[],
    }
}

fn name_has_arch(lower_name: &str, arch: &str) -> bool {
    arch_fragments(arch)
        .iter()
        .any(|frag| lower_name.contains(frag))
}

/// Asset grezzo come arriva dall'API GitHub (già validato a monte).
#[derive(Clone, Debug)]
struct ReleaseAsset {
    name: String,
    url: String,
    size: u64,
}

/// Sceglie l'installer giusto per piattaforma/architettura tra gli
/// asset della release. Nomi reali 1.4.0:
/// `Braciere_1.4.0_universal.dmg`, `Braciere_1.4.0_x64-setup.exe`,
/// `Braciere_1.4.0_x64_en-US.msi`, `Braciere_1.4.0_amd64.deb`,
/// `Braciere_1.4.0_amd64.AppImage`, `Braciere-1.4.0-1.x86_64.rpm`.
///
/// Regole: Windows setup.exe (fallback .msi), macOS .dmg universal
/// (fallback architettura specifica), Linux AppImage se in esecuzione
/// da AppImage altrimenti .deb (fallback reciproco se manca il
/// preferito; mai .rpm, che su Debian/Ubuntu non si installa).
/// Il nome deve contenere la versione della release: niente asset
/// estranei o residui di altre versioni.
fn select_asset(
    assets: &[ReleaseAsset],
    version: &str,
    platform: Platform,
    arch: &str,
    from_appimage: bool,
) -> Option<UpdateAsset> {
    let candidates: Vec<&ReleaseAsset> = assets
        .iter()
        .filter(|a| a.name.contains(version) && a.size > 0 && a.size <= MAX_INSTALLER_BYTES)
        .collect();
    let pick = |pred: &dyn Fn(&str) -> bool, kind: &str| -> Option<UpdateAsset> {
        candidates
            .iter()
            .find(|a| pred(&a.name.to_ascii_lowercase()))
            .map(|a| UpdateAsset {
                name: a.name.clone(),
                url: a.url.clone(),
                size: a.size,
                kind: kind.to_string(),
            })
    };
    match platform {
        Platform::Windows => pick(
            &|n| n.ends_with("-setup.exe") && name_has_arch(n, arch),
            "windows-setup",
        )
        .or_else(|| {
            pick(
                &|n| n.ends_with(".msi") && name_has_arch(n, arch),
                "windows-msi",
            )
        }),
        Platform::MacOs => pick(
            &|n| n.ends_with(".dmg") && n.contains("universal"),
            "macos-dmg",
        )
        .or_else(|| {
            pick(
                &|n| n.ends_with(".dmg") && name_has_arch(n, arch),
                "macos-dmg",
            )
        }),
        Platform::Linux => {
            let appimage = |n: &str| n.ends_with(".appimage") && name_has_arch(n, arch);
            let deb = |n: &str| n.ends_with(".deb") && name_has_arch(n, arch);
            if from_appimage {
                pick(&appimage, "linux-appimage").or_else(|| pick(&deb, "linux-deb"))
            } else {
                pick(&deb, "linux-deb").or_else(|| pick(&appimage, "linux-appimage"))
            }
        }
        Platform::Other => None,
    }
}

// ---------------------------------------------------------------------------
// Versioni e parsing della release
// ---------------------------------------------------------------------------

/// Parsa un tag `vX.Y.Z` (la `v` è opzionale) in versione semver.
fn parse_version_tag(tag: &str) -> Result<semver::Version, String> {
    let trimmed = tag.trim();
    let bare = trimmed
        .strip_prefix('v')
        .or_else(|| trimmed.strip_prefix('V'))
        .unwrap_or(trimmed);
    semver::Version::parse(bare)
        .map_err(|_| format!("Versione della release non riconosciuta: «{tag}»."))
}

fn current_version() -> Result<semver::Version, String> {
    semver::Version::parse(CURRENT_VERSION)
        .map_err(|_| "Versione interna dell'app non valida.".to_string())
}

/// C'è un aggiornamento? Confronto semver pieno (1.10.0 > 1.9.0,
/// prerelease sotto la stabile corrispondente). Una release
/// prerelease non viene mai proposta a chi usa una stabile.
fn update_available(current: &semver::Version, latest: &semver::Version) -> bool {
    if !latest.pre.is_empty() && current.pre.is_empty() {
        return false;
    }
    latest > current
}

#[derive(Deserialize)]
struct GithubRelease {
    tag_name: String,
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    body: Option<String>,
    #[serde(default)]
    html_url: Option<String>,
    #[serde(default)]
    published_at: Option<String>,
    #[serde(default)]
    draft: bool,
    #[serde(default)]
    prerelease: bool,
    #[serde(default)]
    assets: Vec<GithubAsset>,
}

#[derive(Deserialize)]
struct GithubAsset {
    name: String,
    browser_download_url: String,
    #[serde(default)]
    size: u64,
}

fn truncate_notes(notes: &str) -> String {
    let mut out: String = notes.chars().take(MAX_NOTES_CHARS).collect();
    if notes.chars().count() > MAX_NOTES_CHARS {
        out.push_str("\n\n… (note troncate: testo completo sulla pagina della release)");
    }
    out
}

fn update_message(available: bool, version: &str, asset: &Option<UpdateAsset>) -> String {
    if !available {
        format!("Braciere è aggiornato (versione {CURRENT_VERSION}).")
    } else if asset.is_some() {
        format!("È disponibile Braciere {version}.")
    } else {
        format!("È disponibile Braciere {version}: scaricalo dalla pagina della release su GitHub.")
    }
}

/// Costruisce `UpdateInfo` dal JSON dell'API GitHub. Funzione pura
/// (piattaforma/architettura/AppImage come parametri) per i test con
/// fixture.
fn info_from_release_json(
    json: &[u8],
    current: &semver::Version,
    platform: Platform,
    arch: &str,
    from_appimage: bool,
) -> Result<UpdateInfo, String> {
    let release: GithubRelease = serde_json::from_slice(json).map_err(|e| {
        format!("Risposta di GitHub non valida durante il controllo aggiornamenti: {e}")
    })?;
    if release.draft {
        return Err(
            "L'ultima release di Braciere su GitHub è ancora una bozza: nessun aggiornamento disponibile."
                .to_string(),
        );
    }
    let latest = parse_version_tag(&release.tag_name)?;
    let version = latest.to_string();
    let available = !release.prerelease && update_available(current, &latest);
    // Solo asset con URL e nome strettamente validi entrano in gioco.
    let assets: Vec<ReleaseAsset> = release
        .assets
        .into_iter()
        .filter(|a| validate_download_url(&a.browser_download_url, &version, &a.name).is_ok())
        .map(|a| ReleaseAsset {
            name: a.name,
            url: a.browser_download_url,
            size: a.size,
        })
        .collect();
    let asset = if available {
        select_asset(&assets, &version, platform, arch, from_appimage)
    } else {
        None
    };
    let release_url = match release.html_url {
        Some(url) if url.starts_with(TAG_URL_PREFIX) => url,
        _ => format!("{TAG_URL_PREFIX}v{version}"),
    };
    Ok(UpdateInfo {
        available,
        current_version: current.to_string(),
        message: update_message(available, &version, &asset),
        version,
        name: release.name.unwrap_or_default(),
        notes: truncate_notes(release.body.as_deref().unwrap_or("")),
        release_url,
        published_at: release.published_at,
        asset,
        platform: platform.as_str().to_string(),
        arch: arch.to_string(),
        source: "github-api".to_string(),
    })
}

/// `UpdateInfo` dal solo tag scoperto via redirect (fallback quando
/// l'API è in rate-limit): niente note, niente installer diretto.
fn info_from_tag(
    tag: &str,
    current: &semver::Version,
    platform: Platform,
    arch: &str,
) -> Result<UpdateInfo, String> {
    let latest = parse_version_tag(tag)?;
    let version = latest.to_string();
    let available = update_available(current, &latest);
    Ok(UpdateInfo {
        available,
        current_version: current.to_string(),
        message: update_message(available, &version, &None),
        version: version.clone(),
        name: String::new(),
        notes: String::new(),
        release_url: format!("{TAG_URL_PREFIX}v{version}"),
        published_at: None,
        asset: None,
        platform: platform.as_str().to_string(),
        arch: arch.to_string(),
        source: "github-redirect".to_string(),
    })
}

/// Estrae il tag dall'header `Location` del redirect di
/// `/releases/latest`, con validazione stretta host/percorso.
fn tag_from_redirect_location(location: &str) -> Result<String, String> {
    let tag = location
        .strip_prefix(TAG_URL_PREFIX)
        .ok_or_else(|| "Redirect di GitHub non riconosciuto.".to_string())?;
    if tag.is_empty()
        || tag.contains(['/', '?', '#', '%', '\\'])
        || tag.chars().any(|c| c.is_whitespace() || c.is_control())
    {
        return Err("Redirect di GitHub non riconosciuto.".to_string());
    }
    // Deve essere una versione valida: altrimenti non ci fidiamo.
    parse_version_tag(tag)?;
    Ok(tag.to_string())
}

// ---------------------------------------------------------------------------
// Validazione stretta di URL e nomi installer
// ---------------------------------------------------------------------------

/// Nome file installer accettabile: `Braciere...` con soli caratteri
/// sicuri, estensione installer nota, niente traversal. I nomi reali
/// delle release rispettano già queste regole.
fn validate_installer_name(name: &str) -> Result<(), String> {
    let lower = name.to_ascii_lowercase();
    let ext_ok = [".exe", ".msi", ".dmg", ".deb", ".appimage"]
        .iter()
        .any(|ext| lower.ends_with(ext));
    let chars_ok = !name.is_empty()
        && name.len() <= 120
        && name.starts_with("Braciere")
        && !name.contains("..")
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'));
    if ext_ok && chars_ok {
        Ok(())
    } else {
        Err(format!("Nome installer non valido: «{name}»."))
    }
}

/// L'URL di download deve essere esattamente
/// `https://github.com/RoblixPew/braciere/releases/download/v<VERSIONE>/<NOME>`
/// con nome e versione coerenti con quelli dichiarati. Niente query,
/// fragment, percent-encoding, host o percorsi estranei: un frontend
/// compromesso non può far scaricare (e poi avviare) altro.
fn validate_download_url(url: &str, version: &str, name: &str) -> Result<(), String> {
    validate_installer_name(name)?;
    parse_version_tag(version)?;
    if url.chars().any(|c| c.is_whitespace() || c.is_control())
        || url.contains(['?', '#', '%', '\\'])
    {
        return Err("URL di download non valido.".to_string());
    }
    let rest = url
        .strip_prefix(DOWNLOAD_URL_PREFIX)
        .ok_or_else(|| {
            "URL di download non valido: sono ammessi solo gli installer della release ufficiale di Braciere su GitHub."
                .to_string()
        })?;
    let mut parts = rest.split('/');
    let tag = parts.next().unwrap_or("");
    let file = parts.next().unwrap_or("");
    if parts.next().is_some() || file != name {
        return Err("URL di download non valido.".to_string());
    }
    let tag_version = parse_version_tag(tag)?;
    if tag_version.to_string() != version {
        return Err(
            "URL di download non valido: la versione nell'URL non coincide con quella dichiarata."
                .to_string(),
        );
    }
    Ok(())
}

// ---------------------------------------------------------------------------
// Client HTTP (ureq sincrono, eseguito su thread blocking)
// ---------------------------------------------------------------------------

/// Config TLS: rustls con provider ring esplicito (vedi Cargo.toml).
/// `default_provider` di ring è deprecato nelle rustls recenti perché
/// senza algoritmi post-quantum: per parlare con GitHub (X25519
/// classico) va benissimo, e in cambio la build nativa resta leggera
/// e prevedibile su Windows/macOS/Linux. Da rivalutare se ring
/// dovesse sparire da rustls.
#[allow(deprecated)]
fn tls_config() -> ureq::tls::TlsConfig {
    ureq::tls::TlsConfig::builder()
        .provider(ureq::tls::TlsProvider::Rustls)
        // Verifica certificati del sistema operativo (come il
        // browser): rispetta anche CA aziendali/proxy installate
        // dall'utente, che le radici webpki incorporate rifiuterebbero.
        .root_certs(ureq::tls::RootCerts::PlatformVerifier)
        .unversioned_rustls_crypto_provider(Arc::new(rustls::crypto::ring::default_provider()))
        .build()
}

fn http_agent(
    max_redirects: u32,
    max_redirects_will_error: bool,
    global_timeout: Option<Duration>,
) -> ureq::Agent {
    ureq::config::Config::builder()
        // Mai downgrade a http, nemmeno via redirect verso il CDN
        // GitHub (objects.githubusercontent.com /
        // release-assets.githubusercontent.com, sempre https).
        .https_only(true)
        .http_status_as_error(false)
        .max_redirects(max_redirects)
        .max_redirects_will_error(max_redirects_will_error)
        .timeout_global(global_timeout)
        .timeout_connect(Some(Duration::from_secs(15)))
        .timeout_recv_response(Some(Duration::from_secs(30)))
        // Stall detection in download: 60 s senza dati = errore.
        .timeout_per_read(Some(Duration::from_secs(60)))
        .user_agent(user_agent())
        .tls_config(tls_config())
        .build()
        .new_agent()
}

/// Traduce un errore di rete in un messaggio italiano chiaro: mai
/// errori silenziosi, mai gergo tecnico senza spiegazione.
fn network_error(context: &str, err: &ureq::Error) -> String {
    match err {
        ureq::Error::HostNotFound => format!(
            "{context}: impossibile raggiungere GitHub (connessione assente o DNS non risponde). Controlla la connessione e riprova; Braciere resta utilizzabile."
        ),
        ureq::Error::Timeout(_) => format!(
            "{context}: GitHub non ha risposto in tempo (timeout). Controlla la connessione e riprova; Braciere resta utilizzabile."
        ),
        ureq::Error::Tls(_) => format!(
            "{context}: connessione sicura a GitHub non riuscita (errore TLS/certificato). Riprova più tardi; Braciere resta utilizzabile."
        ),
        ureq::Error::Io(e) => format!(
            "{context}: connessione a GitHub non riuscita ({e}). Controlla la connessione e riprova; Braciere resta utilizzabile."
        ),
        other => format!(
            "{context}: richiesta a GitHub non riuscita ({other}). Riprova più tardi; Braciere resta utilizzabile."
        ),
    }
}

/// Minuti mancanti al reset del rate-limit GitHub, dall'header
/// `x-ratelimit-reset` (epoch Unix), se presente e sensato.
fn rate_limit_minutes(headers: &ureq::http::HeaderMap) -> Option<u64> {
    let reset: u64 = headers
        .get("x-ratelimit-reset")?
        .to_str()
        .ok()?
        .trim()
        .parse()
        .ok()?;
    let now = SystemTime::now().duration_since(UNIX_EPOCH).ok()?.as_secs();
    let secs = reset.saturating_sub(now);
    if secs == 0 || secs > 2 * 3600 {
        None
    } else {
        Some(secs.div_ceil(60))
    }
}

/// Controllo via API GitHub. `Err` con messaggio italiano per ogni
/// esito non utilizzabile (offline, rate-limit, HTTP, JSON rotto).
fn check_via_api(
    current: &semver::Version,
    platform: Platform,
    arch: &str,
    from_appimage: bool,
) -> Result<UpdateInfo, String> {
    let agent = http_agent(5, true, Some(Duration::from_secs(30)));
    let mut response = agent
        .get(API_LATEST_URL)
        .header("Accept", "application/vnd.github+json")
        .header("X-GitHub-Api-Version", "2022-11-28")
        .call()
        .map_err(|e| network_error("Controllo aggiornamenti", &e))?;
    let status = response.status().as_u16();
    if status == 200 {
        let body = response
            .body_mut()
            .with_config()
            .limit(MAX_RELEASE_JSON_BYTES)
            .read_to_vec()
            .map_err(|e| network_error("Controllo aggiornamenti", &e))?;
        return info_from_release_json(&body, current, platform, arch, from_appimage);
    }
    // Corpo piccolo, solo per riconoscere il rate-limit.
    let body = response
        .body_mut()
        .with_config()
        .limit(64 * 1024)
        .read_to_string()
        .unwrap_or_default();
    let rate_limited = (status == 403 || status == 429)
        && (body.to_ascii_lowercase().contains("rate limit")
            || response
                .headers()
                .get("x-ratelimit-remaining")
                .and_then(|v| v.to_str().ok())
                == Some("0"));
    if rate_limited {
        let when = match rate_limit_minutes(response.headers()) {
            Some(1) => " Riprova tra circa 1 minuto.".to_string(),
            Some(min) => format!(" Riprova tra circa {min} minuti."),
            None => " Riprova tra qualche minuto.".to_string(),
        };
        return Err(format!(
            "Controllo aggiornamenti: GitHub ha temporaneamente limitato le richieste da questa connessione (rate-limit).{when} Braciere resta utilizzabile; in alternativa apri {RELEASES_PAGE_URL}."
        ));
    }
    match status {
        404 => Err(
            "Controllo aggiornamenti: nessuna release di Braciere trovata su GitHub."
                .to_string(),
        ),
        403 | 429 => Err(format!(
            "Controllo aggiornamenti: GitHub ha rifiutato la richiesta (HTTP {status}). Riprova più tardi; Braciere resta utilizzabile."
        )),
        500..=599 => Err(format!(
            "Controllo aggiornamenti: GitHub non è raggiungibile in questo momento (HTTP {status}). Riprova più tardi; Braciere resta utilizzabile."
        )),
        _ => Err(format!(
            "Controllo aggiornamenti: risposta inattesa di GitHub (HTTP {status}). Riprova più tardi; Braciere resta utilizzabile."
        )),
    }
}

/// Fallback senza API: il redirect di `/releases/latest` rivela il
/// tag dell'ultima release e non consuma quota API anonima.
fn check_via_redirect(
    current: &semver::Version,
    platform: Platform,
    arch: &str,
) -> Result<UpdateInfo, String> {
    // max_redirects 0: vogliamo leggere il Location, non seguirlo.
    // ureq con max_redirects_will_error=false restituisce la risposta
    // di redirect invece di un errore.
    let agent = http_agent(0, false, Some(Duration::from_secs(30)));
    let response = agent
        .get(LATEST_PAGE_URL)
        .call()
        .map_err(|e| network_error("Controllo aggiornamenti", &e))?;
    let status = response.status().as_u16();
    if !(300..400).contains(&status) {
        return Err(format!(
            "Controllo aggiornamenti: risposta inattesa di GitHub (HTTP {status}). Riprova più tardi; Braciere resta utilizzabile."
        ));
    }
    let location = response
        .headers()
        .get("location")
        .and_then(|v| v.to_str().ok())
        .ok_or_else(|| {
            "Controllo aggiornamenti: redirect di GitHub senza destinazione.".to_string()
        })?;
    let tag = tag_from_redirect_location(location)?;
    info_from_tag(&tag, current, platform, arch)
}

/// Controllo completo: API GitHub, con fallback redirect se l'API
/// non è utilizzabile (rate-limit in testa). Se anche il fallback
/// fallisce si restituisce l'errore dell'API, il più informativo.
fn check_blocking() -> Result<UpdateInfo, String> {
    let current = current_version()?;
    let platform = Platform::current();
    let arch = std::env::consts::ARCH;
    match check_via_api(&current, platform, arch, running_from_appimage()) {
        Ok(info) => Ok(info),
        Err(api_error) => match check_via_redirect(&current, platform, arch) {
            Ok(info) => {
                eprintln!(
                    "Braciere: controllo aggiornamenti via API non riuscito ({api_error}); usato il fallback redirect."
                );
                Ok(info)
            }
            Err(_) => Err(api_error),
        },
    }
}

// ---------------------------------------------------------------------------
// Download dell'installer
// ---------------------------------------------------------------------------

/// Cartella di destinazione: Download dell'utente, con riserva nella
/// cartella temporanea di sistema se Download non è disponibile.
fn download_dir(app: &AppHandle) -> Result<PathBuf, String> {
    if let Ok(dir) = app.path().download_dir() {
        std::fs::create_dir_all(&dir).map_err(|e| {
            format!(
                "Impossibile usare la cartella Download {}: {e}",
                dir.display()
            )
        })?;
        return Ok(dir);
    }
    let dir = std::env::temp_dir().join("braciere-aggiornamenti");
    std::fs::create_dir_all(&dir).map_err(|e| {
        format!(
            "Impossibile creare la cartella di download {}: {e}",
            dir.display()
        )
    })?;
    Ok(dir)
}

/// Scarica `url` in `dir/name` con progresso, verifica dimensione e
/// rinomina atomica da file `.part`. Se il file finale esiste già con
/// la dimensione attesa viene riusato senza riscaricare (un file
/// finale esiste solo dopo un download completo e verificato).
/// `on_progress(downloaded, total)` viene chiamato al più ogni
/// 200 ms e alla fine.
fn download_to_dir(
    url: &str,
    name: &str,
    expected_size: u64,
    dir: &Path,
    on_progress: &dyn Fn(u64, u64),
) -> Result<(PathBuf, u64, bool), String> {
    if expected_size == 0 || expected_size > MAX_INSTALLER_BYTES {
        return Err(format!(
            "Dimensione installer non valida ({} byte): download rifiutato.",
            expected_size
        ));
    }
    std::fs::create_dir_all(dir)
        .map_err(|e| format!("Impossibile creare la cartella {}: {e}", dir.display()))?;
    let dest = dir.join(name);
    if let Ok(meta) = std::fs::metadata(&dest) {
        if meta.is_file() && meta.len() == expected_size {
            on_progress(expected_size, expected_size);
            return Ok((dest, expected_size, true));
        }
    }
    let part = dir.join(format!(".{name}.part-{}", std::process::id()));
    let result = download_to_part(url, expected_size, &part, on_progress);
    match result {
        Ok(size) => {
            // Sostituzione del file finale: su Windows rename non
            // sovrascrive, quindi rimuovi prima un eventuale file
            // con dimensione diversa (mai quello riusato sopra).
            if dest.exists() {
                std::fs::remove_file(&dest).map_err(|e| {
                    let _ = std::fs::remove_file(&part);
                    format!(
                        "Impossibile sostituire il file esistente {}: {e}",
                        dest.display()
                    )
                })?;
            }
            std::fs::rename(&part, &dest).map_err(|e| {
                let _ = std::fs::remove_file(&part);
                format!(
                    "Impossibile completare il download in {}: {e}",
                    dest.display()
                )
            })?;
            Ok((dest, size, false))
        }
        Err(e) => {
            let _ = std::fs::remove_file(&part);
            Err(e)
        }
    }
}

fn download_to_part(
    url: &str,
    expected_size: u64,
    part: &Path,
    on_progress: &dyn Fn(u64, u64),
) -> Result<u64, String> {
    // Niente timeout globale: un AppImage da ~80 MB su connessione
    // lenta può richiedere minuti. Restano timeout di connessione,
    // risposta e stall (per-read) in http_agent.
    let agent = http_agent(5, true, None);
    let mut response = agent
        .get(url)
        .header("Accept", "application/octet-stream")
        .call()
        .map_err(|e| network_error("Download aggiornamento", &e))?;
    let status = response.status().as_u16();
    if status != 200 {
        return Err(format!(
            "Download aggiornamento: GitHub ha risposto HTTP {status}. Riprova più tardi oppure scarica l'installer da {RELEASES_PAGE_URL}; Braciere resta utilizzabile."
        ));
    }
    if let Some(len) = response
        .headers()
        .get("content-length")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.trim().parse::<u64>().ok())
    {
        if len != expected_size {
            return Err(format!(
                "Download aggiornamento: dimensione dichiarata da GitHub ({len} byte) diversa da quella attesa ({expected_size} byte). Download interrotto per sicurezza; riprova più tardi."
            ));
        }
    }
    let mut reader = response
        .body_mut()
        .with_config()
        .limit(MAX_INSTALLER_BYTES + 1)
        .reader();
    let mut file = std::fs::File::create(part).map_err(|e| {
        format!(
            "Impossibile creare il file di download {}: {e}",
            part.display()
        )
    })?;
    let mut downloaded: u64 = 0;
    let mut buffer = [0u8; 64 * 1024];
    let mut last_emit = Instant::now() - Duration::from_millis(500);
    on_progress(0, expected_size);
    loop {
        let read = reader
            .read(&mut buffer)
            .map_err(|e| network_error("Download aggiornamento", &ureq::Error::Io(e)))?;
        if read == 0 {
            break;
        }
        downloaded += read as u64;
        if downloaded > expected_size {
            return Err(format!(
                "Download aggiornamento: ricevuti più dati del previsto ({downloaded} byte contro {expected_size} attesi). Download interrotto per sicurezza; riprova più tardi."
            ));
        }
        file.write_all(&buffer[..read]).map_err(|e| {
            format!(
                "Impossibile scrivere il file di download {}: {e}",
                part.display()
            )
        })?;
        if last_emit.elapsed() >= Duration::from_millis(200) {
            last_emit = Instant::now();
            on_progress(downloaded, expected_size);
        }
    }
    file.sync_all().map_err(|e| {
        format!(
            "Impossibile completare la scrittura di {}: {e}",
            part.display()
        )
    })?;
    if downloaded != expected_size {
        return Err(format!(
            "Download aggiornamento incompleto: ricevuti {downloaded} byte su {expected_size} attesi. Controlla la connessione e riprova; Braciere resta utilizzabile."
        ));
    }
    on_progress(downloaded, expected_size);
    Ok(downloaded)
}

// ---------------------------------------------------------------------------
// Apertura dell'installer scaricato (solo su richiesta esplicita)
// ---------------------------------------------------------------------------

/// L'estensione corrisponde a un installer della piattaforma corrente?
fn installer_kind_for_platform(name: &str, platform: Platform) -> Option<&'static str> {
    let lower = name.to_ascii_lowercase();
    match platform {
        Platform::Windows if lower.ends_with("-setup.exe") => Some("windows-setup"),
        Platform::Windows if lower.ends_with(".msi") => Some("windows-msi"),
        Platform::MacOs if lower.ends_with(".dmg") => Some("macos-dmg"),
        Platform::Linux if lower.ends_with(".appimage") => Some("linux-appimage"),
        Platform::Linux if lower.ends_with(".deb") => Some("linux-deb"),
        _ => None,
    }
}

/// Valida il percorso da aprire: file esistente, nome installer
/// Braciere della piattaforma corrente, dentro una delle cartelle
/// consentite (Download o temporanea di riserva). Confronto su
/// percorsi canonici: niente `..`, symlink o cartelle estranee.
fn validate_open_path(path: &Path, allowed_dirs: &[PathBuf]) -> Result<PathBuf, String> {
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_default();
    validate_installer_name(&name)?;
    if installer_kind_for_platform(&name, Platform::current()).is_none() {
        return Err(format!(
            "«{name}» non è un installer di Braciere per questo sistema operativo: apertura rifiutata."
        ));
    }
    let canonical = path.canonicalize().map_err(|e| {
        format!(
            "Installer non trovato ({}): {e}. Scaricalo di nuovo.",
            path.display()
        )
    })?;
    let meta = std::fs::metadata(&canonical)
        .map_err(|e| format!("Impossibile leggere {}: {e}", canonical.display()))?;
    if !meta.is_file() || meta.len() == 0 || meta.len() > MAX_INSTALLER_BYTES {
        return Err(format!(
            "Il file {} non è un installer valido (dimensione {} byte): apertura rifiutata.",
            canonical.display(),
            meta.len()
        ));
    }
    let parent = canonical.parent().map(Path::to_path_buf);
    let allowed = allowed_dirs
        .iter()
        .any(|dir| dir.canonicalize().ok().as_ref() == parent.as_ref());
    if !allowed {
        return Err(
            "Apertura rifiutata: l'installer deve trovarsi nella cartella Download (dove Braciere lo ha scaricato)."
                .to_string(),
        );
    }
    Ok(canonical)
}

fn open_installer(app: &AppHandle, path: &Path) -> Result<String, String> {
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_default();
    // AppImage: rendilo eseguibile e avvialo direttamente (xdg-open
    // lo aprirebbe come archivio). È la nuova versione che parte;
    // quella vecchia resta aperta finché l'utente non la chiude.
    if name.to_ascii_lowercase().ends_with(".appimage") {
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o755))
                .map_err(|e| format!("Impossibile rendere eseguibile {}: {e}", path.display()))?;
        }
        std::process::Command::new(path)
            .spawn()
            .map_err(|e| format!("Impossibile avviare {}: {e}", path.display()))?;
        return Ok(format!(
            "Nuova versione avviata da {}: chiudi questa finestra quando vuoi usare solo la nuova. Campagne e impostazioni restano al loro posto.",
            path.display()
        ));
    }
    app.opener()
        .open_path(path.display().to_string(), None::<&str>)
        .map_err(|e| {
            format!(
                "Impossibile aprire l'installer {}: {e}. Aprilo manualmente dalla cartella Download.",
                path.display()
            )
        })?;
    Ok(format!(
        "Installer aperto ({}): segui le indicazioni del sistema operativo per completare l'aggiornamento. Campagne e impostazioni non vengono toccate.",
        path.display()
    ))
}

// ---------------------------------------------------------------------------
// Comandi invocati dal frontend
// ---------------------------------------------------------------------------

/// Un controllo e un download alla volta: clic ripetuti non devono
/// consumare quota GitHub né scrivere lo stesso file in parallelo.
static CHECK_IN_PROGRESS: AtomicBool = AtomicBool::new(false);
static DOWNLOAD_IN_PROGRESS: AtomicBool = AtomicBool::new(false);

struct InProgressGuard(&'static AtomicBool);

impl InProgressGuard {
    fn acquire(flag: &'static AtomicBool, busy_message: &str) -> Result<Self, String> {
        flag.compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
            .map(|_| InProgressGuard(flag))
            .map_err(|_| busy_message.to_string())
    }
}

impl Drop for InProgressGuard {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

/// `check_for_updates`: controllo manuale o all'avvio (il ponte nel
/// guscio lo lancia una volta a sessione nella finestra principale e
/// lo espone al frontend; vedi README). Nessun argomento. Restituisce
/// `UpdateInfo` oppure un errore in italiano (offline, rate-limit…):
/// l'app resta sempre utilizzabile.
#[tauri::command]
pub async fn check_for_updates(window: WebviewWindow) -> Result<UpdateInfo, String> {
    ensure_can_mutate(&window, "il controllo aggiornamenti")?;
    let _guard = InProgressGuard::acquire(
        &CHECK_IN_PROGRESS,
        "Controllo aggiornamenti già in corso: attendi qualche secondo.",
    )?;
    tauri::async_runtime::spawn_blocking(check_blocking)
        .await
        .map_err(|e| format!("Controllo aggiornamenti interrotto: {e}"))?
}

/// `download_update`: scarica l'installer indicato dall'esito del
/// controllo (`version`, `name`, `url`, `size` da `UpdateInfo` /
/// `UpdateInfo.asset`) nella cartella Download, con eventi
/// `braciere://update-progress` verso la finestra chiamante.
/// Validazione stretta di URL/nome/versione: solo release ufficiale
/// più recente della versione in uso. Non avvia nulla: l'apertura è
/// il comando separato `open_downloaded_update`.
#[tauri::command]
pub async fn download_update(
    app: AppHandle,
    window: WebviewWindow,
    version: String,
    name: String,
    url: String,
    size: u64,
) -> Result<DownloadedUpdate, String> {
    ensure_can_mutate(&window, "il download dell'aggiornamento")?;
    validate_download_url(&url, &version, &name)?;
    let target = parse_version_tag(&version)?;
    if !update_available(&current_version()?, &target) {
        return Err(format!(
            "Download rifiutato: Braciere {version} non è più recente della versione in uso ({CURRENT_VERSION})."
        ));
    }
    let dir = download_dir(&app)?;
    let _guard = InProgressGuard::acquire(
        &DOWNLOAD_IN_PROGRESS,
        "Download dell'aggiornamento già in corso: attendi che finisca.",
    )?;
    let label = window.label().to_string();
    let progress_app = app.clone();
    let (path, downloaded_size, reused) = tauri::async_runtime::spawn_blocking(move || {
        download_to_dir(&url, &name, size, &dir, &|downloaded, total| {
            let percent = downloaded
                .saturating_mul(100)
                .checked_div(total)
                .map(|p| p.min(100) as u32);
            let _ = progress_app.emit_to(
                label.as_str(),
                UPDATE_PROGRESS_EVENT,
                UpdateProgress {
                    phase: "download",
                    downloaded,
                    total,
                    percent,
                },
            );
        })
    })
    .await
    .map_err(|e| format!("Download aggiornamento interrotto: {e}"))??;
    let file_name = path
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_default();
    Ok(DownloadedUpdate {
        message: if reused {
            format!(
                "Installer di Braciere {version} già presente in {}: pronto da aprire.",
                path.display()
            )
        } else {
            format!(
                "Installer di Braciere {version} scaricato in {}: aprilo per aggiornare.",
                path.display()
            )
        },
        path: path.display().to_string(),
        name: file_name,
        version,
        size: downloaded_size,
        reused,
    })
}

/// `open_downloaded_update`: apre/avvia l'installer già scaricato.
/// Solo su richiesta esplicita dell'utente e solo per il file nella
/// cartella Download (o temporanea di riserva) con nome installer
/// Braciere per questa piattaforma.
#[tauri::command]
pub async fn open_downloaded_update(
    app: AppHandle,
    window: WebviewWindow,
    path: String,
) -> Result<OpenedUpdate, String> {
    ensure_can_mutate(&window, "l'apertura dell'installer")?;
    let mut allowed = vec![std::env::temp_dir().join("braciere-aggiornamenti")];
    if let Ok(dir) = app.path().download_dir() {
        allowed.push(dir);
    }
    let canonical = validate_open_path(Path::new(&path), &allowed)?;
    let message = open_installer(&app, &canonical)?;
    Ok(OpenedUpdate {
        path: canonical.display().to_string(),
        message,
    })
}

/// `install_update_and_restart` (2.2.0): installa l'aggiornamento già
/// scaricato e riavvia Braciere, con il minimo intervento possibile.
/// Percorso onesto senza updater firmato (chiave privata solo secret
/// GitHub + workflow: vedi docs/aggiornamenti-firmati.md):
/// - Windows setup.exe (NSIS): installazione silenziosa /S, poi uscita
///   (l'installer riavvia/aggiorna i file; SmartScreen può chiedere
///   conferma perché la build non è firmata Microsoft);
/// - Windows .msi: msiexec passivo;
/// - Linux AppImage: sostituisce il file AppImage corrente e riavvia;
/// - Linux .deb/.rpm: pkexec (chiede password) poi riavvio;
/// - macOS .dmg: apre l'immagine (trascina in Applicazioni), niente
///   sostituzione automatica senza firma/notarizzazione.
/// Il frontend salva la campagna prima di chiamare questo comando.
#[tauri::command]
pub async fn install_update_and_restart(
    app: AppHandle,
    window: WebviewWindow,
    path: String,
) -> Result<OpenedUpdate, String> {
    ensure_can_mutate(&window, "l'installazione dell'aggiornamento")?;
    let mut allowed = vec![std::env::temp_dir().join("braciere-aggiornamenti")];
    if let Ok(dir) = app.path().download_dir() {
        allowed.push(dir);
    }
    let canonical = validate_open_path(Path::new(&path), &allowed)?;
    let name = canonical
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_default();
    let lower = name.to_ascii_lowercase();
    let msg = if lower.ends_with("-setup.exe") {
        std::process::Command::new(&canonical)
            .arg("/S")
            .spawn()
            .map_err(|e| format!("Avvio installer non riuscito: {e}"))?;
        "Installazione avviata in silenzio: Braciere si chiude e si aggiorna. Se Windows chiede conferma (build non firmata), accettala.".to_string()
    } else if lower.ends_with(".msi") {
        std::process::Command::new("msiexec")
            .args([
                "/i",
                &canonical.display().to_string(),
                "/passive",
                "/norestart",
            ])
            .spawn()
            .map_err(|e| format!("Avvio installer MSI non riuscito: {e}"))?;
        "Installazione avviata: Braciere si chiude e si aggiorna.".to_string()
    } else if lower.ends_with(".appimage") {
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = std::fs::set_permissions(&canonical, std::fs::Permissions::from_mode(0o755));
            if let Ok(current) = std::env::var("APPIMAGE") {
                let cur = Path::new(&current);
                if cur != canonical {
                    std::fs::copy(&canonical, cur)
                        .map_err(|e| format!("Sostituzione AppImage non riuscita: {e}"))?;
                    let _ = std::fs::set_permissions(cur, std::fs::Permissions::from_mode(0o755));
                }
                std::process::Command::new(cur)
                    .spawn()
                    .map_err(|e| format!("Riavvio nuova versione non riuscito: {e}"))?;
            } else {
                std::process::Command::new(&canonical)
                    .spawn()
                    .map_err(|e| format!("Avvio nuova versione non riuscito: {e}"))?;
            }
        }
        "Nuova versione installata e riavviata.".to_string()
    } else if lower.ends_with(".deb") || lower.ends_with(".rpm") {
        let tool = if lower.ends_with(".deb") {
            "dpkg"
        } else {
            "rpm"
        };
        let flag = if lower.ends_with(".deb") { "-i" } else { "-U" };
        let status = std::process::Command::new("pkexec")
            .args([tool, flag, &canonical.display().to_string()])
            .status()
            .map_err(|e| format!("Installazione non riuscita: {e}"))?;
        if !status.success() {
            return Err(
                "Installazione annullata o non riuscita: la versione attuale resta attiva."
                    .to_string(),
            );
        }
        app.restart();
    } else {
        // macOS .dmg e altri: apertura guidata minima.
        return Ok(OpenedUpdate {
            path: canonical.display().to_string(),
            message: open_installer(&app, &canonical)?,
        });
    };
    let out = OpenedUpdate {
        path: canonical.display().to_string(),
        message: msg,
    };
    // Lascia partire l'installer, poi chiudi: i file in uso si liberano.
    let handle = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(1200));
        handle.exit(0);
    });
    Ok(out)
}

// ---------------------------------------------------------------------------
// Test della logica pura (+ due test di rete reali, ignorati di default)
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;

    fn v(s: &str) -> semver::Version {
        semver::Version::parse(s).expect("versione di test valida")
    }

    /// Fixture modellata sulla release reale v1.4.0 (stessi nomi
    /// asset), con versione 9.9.9 per risultare sempre più recente.
    fn fixture_json() -> Vec<u8> {
        let asset = |name: &str, size: u64| {
            format!(
                r#"{{"name":"{name}","browser_download_url":"https://github.com/RoblixPew/braciere/releases/download/v9.9.9/{name}","size":{size},"state":"uploaded"}}"#
            )
        };
        format!(
            r#"{{
              "tag_name": "v9.9.9",
              "name": "Braciere 9.9.9",
              "body": "Novità di prova.\nSeconda riga.",
              "html_url": "https://github.com/RoblixPew/braciere/releases/tag/v9.9.9",
              "published_at": "2027-01-01T10:00:00Z",
              "draft": false,
              "prerelease": false,
              "assets": [
                {},
                {},
                {},
                {},
                {},
                {},
                {{"name":"latest.json","browser_download_url":"https://github.com/RoblixPew/braciere/releases/download/v9.9.9/latest.json","size":1234}},
                {{"name":"Braciere_9.9.9_amd64.deb.sig","browser_download_url":"https://github.com/RoblixPew/braciere/releases/download/v9.9.9/Braciere_9.9.9_amd64.deb.sig","size":100}},
                {{"name":"Braciere_9.9.9_x64-setup.exe","browser_download_url":"https://evil.example.com/Braciere_9.9.9_x64-setup.exe","size":999}}
              ]
            }}"#,
            asset("Braciere-9.9.9-1.x86_64.rpm", 3_300_000),
            asset("Braciere_9.9.9_amd64.AppImage", 81_000_000),
            asset("Braciere_9.9.9_amd64.deb", 3_308_808),
            asset("Braciere_9.9.9_universal.dmg", 5_800_000),
            asset("Braciere_9.9.9_x64-setup.exe", 2_100_000),
            asset("Braciere_9.9.9_x64_en-US.msi", 2_900_000),
        )
        .into_bytes()
    }

    #[test]
    fn semver_confronto_corretto() {
        assert!(update_available(&v("1.5.0"), &v("1.5.1")));
        assert!(update_available(&v("1.9.0"), &v("1.10.0")));
        assert!(update_available(&v("1.5.0"), &v("2.0.0")));
        assert!(!update_available(&v("1.5.0"), &v("1.5.0")));
        assert!(!update_available(&v("1.5.0"), &v("1.4.0")));
        // Prerelease: mai proposta a una stabile, anche se "più nuova".
        assert!(!update_available(&v("1.5.0"), &v("1.6.0-beta.1")));
        // Chi usa una prerelease riceve la stabile corrispondente.
        assert!(update_available(&v("1.6.0-beta.1"), &v("1.6.0")));
    }

    #[test]
    fn tag_parsing() {
        assert_eq!(parse_version_tag("v1.5.0").unwrap(), v("1.5.0"));
        assert_eq!(parse_version_tag("1.5.0").unwrap(), v("1.5.0"));
        assert_eq!(parse_version_tag(" v1.5.0 ").unwrap(), v("1.5.0"));
        assert!(parse_version_tag("ultima").is_err());
        assert!(parse_version_tag("v1.5").is_err());
        assert!(parse_version_tag("").is_err());
    }

    #[test]
    fn release_fixture_aggiornamento_disponibile_per_piattaforma() {
        let json = fixture_json();
        let current = v("1.5.0");

        let win =
            info_from_release_json(&json, &current, Platform::Windows, "x86_64", false).unwrap();
        assert!(win.available);
        assert_eq!(win.version, "9.9.9");
        assert_eq!(win.current_version, "1.5.0");
        assert_eq!(win.source, "github-api");
        assert!(win.notes.contains("Novità di prova."));
        assert_eq!(
            win.release_url,
            "https://github.com/RoblixPew/braciere/releases/tag/v9.9.9"
        );
        let asset = win.asset.expect("asset Windows");
        assert_eq!(asset.name, "Braciere_9.9.9_x64-setup.exe");
        assert_eq!(asset.kind, "windows-setup");
        assert_eq!(asset.size, 2_100_000);
        // L'asset con host estraneo non deve mai essere scelto.
        assert!(asset.url.starts_with(DOWNLOAD_URL_PREFIX));

        let mac =
            info_from_release_json(&json, &current, Platform::MacOs, "aarch64", false).unwrap();
        let asset = mac.asset.expect("asset macOS");
        assert_eq!(asset.name, "Braciere_9.9.9_universal.dmg");
        assert_eq!(asset.kind, "macos-dmg");

        let linux_deb =
            info_from_release_json(&json, &current, Platform::Linux, "x86_64", false).unwrap();
        let asset = linux_deb.asset.expect("asset Linux deb");
        assert_eq!(asset.name, "Braciere_9.9.9_amd64.deb");
        assert_eq!(asset.kind, "linux-deb");

        let linux_appimage =
            info_from_release_json(&json, &current, Platform::Linux, "x86_64", true).unwrap();
        let asset = linux_appimage.asset.expect("asset Linux AppImage");
        assert_eq!(asset.name, "Braciere_9.9.9_amd64.AppImage");
        assert_eq!(asset.kind, "linux-appimage");
    }

    #[test]
    fn release_fixture_nessun_aggiornamento() {
        let json = fixture_json();
        // Versione in uso uguale o più recente: niente banner, niente asset.
        for current in ["9.9.9", "10.0.0"] {
            let info = info_from_release_json(&json, &v(current), Platform::Linux, "x86_64", false)
                .unwrap();
            assert!(!info.available, "current {current}");
            assert!(info.asset.is_none());
            assert!(info.message.contains("aggiornato"));
        }
    }

    #[test]
    fn release_bozza_o_prerelease_non_proposta() {
        let draft = br#"{"tag_name":"v9.9.9","draft":true,"assets":[]}"#;
        assert!(
            info_from_release_json(draft, &v("1.5.0"), Platform::Linux, "x86_64", false).is_err()
        );
        let pre = br#"{"tag_name":"v9.9.9","prerelease":true,"assets":[]}"#;
        let info =
            info_from_release_json(pre, &v("1.5.0"), Platform::Linux, "x86_64", false).unwrap();
        assert!(!info.available);
        assert!(info.asset.is_none());
    }

    #[test]
    fn release_json_rotto_errore_italiano() {
        let err =
            info_from_release_json(b"non json", &v("1.5.0"), Platform::Linux, "x86_64", false)
                .unwrap_err();
        assert!(err.contains("GitHub"), "{err}");
    }

    #[test]
    fn scelta_asset_fallback_e_architettura() {
        let mk = |name: &str| ReleaseAsset {
            name: name.to_string(),
            url: format!("{DOWNLOAD_URL_PREFIX}v9.9.9/{name}"),
            size: 1000,
        };
        // Windows senza setup.exe: fallback .msi.
        let assets = vec![mk("Braciere_9.9.9_x64_en-US.msi")];
        let chosen = select_asset(&assets, "9.9.9", Platform::Windows, "x86_64", false).unwrap();
        assert_eq!(chosen.kind, "windows-msi");
        // Architettura diversa: nessun asset (niente installer sbagliato).
        assert!(select_asset(&assets, "9.9.9", Platform::Windows, "aarch64", false).is_none());
        // Linux da AppImage ma solo .deb presente: fallback .deb.
        let assets = vec![mk("Braciere_9.9.9_amd64.deb")];
        let chosen = select_asset(&assets, "9.9.9", Platform::Linux, "x86_64", true).unwrap();
        assert_eq!(chosen.kind, "linux-deb");
        // Solo .rpm: nessun asset diretto, si rimanda alla pagina release.
        let assets = vec![mk("Braciere-9.9.9-1.x86_64.rpm")];
        assert!(select_asset(&assets, "9.9.9", Platform::Linux, "x86_64", false).is_none());
        // Asset di un'altra versione: ignorato.
        let assets = vec![mk("Braciere_9.9.8_amd64.deb")];
        assert!(select_asset(&assets, "9.9.9", Platform::Linux, "x86_64", false).is_none());
        // macOS senza universal: dmg dell'architettura giusta.
        let assets = vec![
            mk("Braciere_9.9.9_x64.dmg"),
            mk("Braciere_9.9.9_aarch64.dmg"),
        ];
        let chosen = select_asset(&assets, "9.9.9", Platform::MacOs, "aarch64", false).unwrap();
        assert_eq!(chosen.name, "Braciere_9.9.9_aarch64.dmg");
    }

    #[test]
    fn validazione_url_download_stretta() {
        let name = "Braciere_9.9.9_x64-setup.exe";
        let good = format!("{DOWNLOAD_URL_PREFIX}v9.9.9/{name}");
        assert!(validate_download_url(&good, "9.9.9", name).is_ok());
        // Host estraneo, http, repo diverso, percorso diverso.
        for bad in [
            format!("https://evil.example.com/releases/download/v9.9.9/{name}"),
            format!("http://github.com/RoblixPew/braciere/releases/download/v9.9.9/{name}"),
            format!("https://github.com/Altro/braciere/releases/download/v9.9.9/{name}"),
            format!("https://github.com/RoblixPew/altro/releases/download/v9.9.9/{name}"),
            format!("https://github.com/RoblixPew/braciere/releases/download/v9.9.9/sub/{name}"),
            format!("{good}?token=abc"),
            format!("{good}#frag"),
            "https://github.com/RoblixPew/braciere/releases/download/v9.9.9/%42raciere_9.9.9_x64-setup.exe".to_string(),
            format!("https://github.com@evil.example.com/RoblixPew/braciere/releases/download/v9.9.9/{name}"),
        ] {
            assert!(
                validate_download_url(&bad, "9.9.9", name).is_err(),
                "deve rifiutare {bad}"
            );
        }
        // Versione o nome incoerenti con l'URL.
        assert!(validate_download_url(&good, "9.9.8", name).is_err());
        assert!(validate_download_url(&good, "9.9.9", "Braciere_9.9.9_amd64.deb").is_err());
    }

    #[test]
    fn validazione_nomi_installer() {
        for good in [
            "Braciere_9.9.9_x64-setup.exe",
            "Braciere_9.9.9_x64_en-US.msi",
            "Braciere_9.9.9_universal.dmg",
            "Braciere_9.9.9_amd64.deb",
            "Braciere_9.9.9_amd64.AppImage",
        ] {
            assert!(validate_installer_name(good).is_ok(), "{good}");
        }
        for bad in [
            "../Braciere_9.9.9_amd64.deb",
            "Braciere_9.9.9_amd64.deb/extra",
            "Braciere 9.9.9.deb",
            "altro_9.9.9_amd64.deb",
            "Braciere_9.9.9_amd64.rpm",
            "Braciere_9.9.9_amd64.deb.sig",
            "Braciere..deb",
            "",
        ] {
            assert!(
                validate_installer_name(bad).is_err(),
                "deve rifiutare {bad}"
            );
        }
    }

    #[test]
    fn redirect_location_validazione() {
        assert_eq!(
            tag_from_redirect_location("https://github.com/RoblixPew/braciere/releases/tag/v1.4.0")
                .unwrap(),
            "v1.4.0"
        );
        for bad in [
            "https://evil.example.com/RoblixPew/braciere/releases/tag/v9.9.9",
            "https://github.com/RoblixPew/braciere/releases/tag/v9.9.9/extra",
            "https://github.com/RoblixPew/braciere/releases/tag/ultima",
            "https://github.com/RoblixPew/braciere/releases",
            "",
        ] {
            assert!(
                tag_from_redirect_location(bad).is_err(),
                "deve rifiutare {bad}"
            );
        }
        // Dal tag: aggiornamento disponibile senza asset diretto.
        let info = info_from_tag("v9.9.9", &v("1.5.0"), Platform::Linux, "x86_64").unwrap();
        assert!(info.available);
        assert!(info.asset.is_none());
        assert_eq!(info.source, "github-redirect");
        let info = info_from_tag("v1.4.0", &v("1.5.0"), Platform::Linux, "x86_64").unwrap();
        assert!(!info.available);
    }

    #[test]
    fn note_troncate_e_messaggi() {
        let long = "a".repeat(MAX_NOTES_CHARS + 10);
        let truncated = truncate_notes(&long);
        assert!(truncated.contains("note troncate"));
        assert_eq!(truncate_notes("breve"), "breve");
        assert!(update_message(true, "9.9.9", &None).contains("È disponibile Braciere 9.9.9"));
        assert!(update_message(false, "9.9.9", &None).contains("aggiornato"));
    }

    fn temp_dir(tag: &str) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("braciere-update-test-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).expect("cartella temporanea");
        dir
    }

    #[test]
    fn apertura_solo_da_cartella_consentita() {
        let dir = temp_dir("open");
        let name = match Platform::current() {
            Platform::Windows => "Braciere_9.9.9_x64-setup.exe",
            Platform::MacOs => "Braciere_9.9.9_universal.dmg",
            _ => "Braciere_9.9.9_amd64.deb",
        };
        let file = dir.join(name);
        std::fs::write(&file, b"installer finto").unwrap();
        // Dentro la cartella consentita: ok.
        assert!(validate_open_path(&file, std::slice::from_ref(&dir)).is_ok());
        // Altra cartella consentita: rifiutato.
        let other = temp_dir("open-other");
        assert!(validate_open_path(&file, std::slice::from_ref(&other)).is_err());
        // Nome non installer: rifiutato anche nella cartella giusta.
        let txt = dir.join("Braciere_9.9.9.txt");
        std::fs::write(&txt, b"x").unwrap();
        assert!(validate_open_path(&txt, std::slice::from_ref(&dir)).is_err());
        // File inesistente: errore chiaro.
        assert!(validate_open_path(
            &dir.join(name.replace("9.9.9", "8.8.8")),
            std::slice::from_ref(&dir)
        )
        .is_err());
        let _ = std::fs::remove_dir_all(&dir);
        let _ = std::fs::remove_dir_all(&other);
    }

    #[test]
    fn download_riuso_file_gia_presente() {
        let dir = temp_dir("reuse");
        let name = "Braciere_9.9.9_amd64.deb";
        std::fs::write(dir.join(name), b"12345").unwrap();
        // URL irraggiungibile di proposito: il riuso non deve toccare la rete.
        let (path, size, reused) = download_to_dir(
            "https://github.com/RoblixPew/braciere/releases/download/v9.9.9/Braciere_9.9.9_amd64.deb",
            name,
            5,
            &dir,
            &|_, _| {},
        )
        .unwrap();
        assert!(reused);
        assert_eq!(size, 5);
        assert_eq!(path, dir.join(name));
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Controllo reale contro GitHub (rete): eseguire a mano con
    /// `cargo test -- --ignored controllo_reale_github --nocapture`.
    /// Con la 1.5.0 in sviluppo e la 1.4.0 pubblicata deve risultare
    /// «nessun aggiornamento» (via API o fallback redirect).
    #[test]
    #[ignore = "richiede rete verso github.com"]
    fn controllo_reale_github() {
        let info = check_blocking().expect("controllo reale deve riuscire");
        println!("controllo reale: {info:#?}");
        assert_eq!(info.current_version, CURRENT_VERSION);
        assert!(!info.version.is_empty());
    }

    /// Download reale di prova (installer .deb 1.4.0, ~3,3 MB) in
    /// cartella temporanea, poi pulizia. Solo a mano:
    /// `cargo test -- --ignored download_reale_github --nocapture`.
    /// Bypassa volutamente il controllo «versione più recente» del
    /// comando (1.4.0 < 1.5.0): qui si prova solo la meccanica.
    #[test]
    #[ignore = "richiede rete verso github.com e scarica ~3,3 MB"]
    fn download_reale_github() {
        let dir = temp_dir("download-reale");
        let name = "Braciere_1.4.0_amd64.deb";
        let url = format!("{DOWNLOAD_URL_PREFIX}v1.4.0/{name}");
        validate_download_url(&url, "1.4.0", name).unwrap();
        let (path, size, reused) = download_to_dir(&url, name, 3_308_808, &dir, &|done, total| {
            println!("progresso {done}/{total}");
        })
        .expect("download reale deve riuscire");
        assert!(!reused);
        assert_eq!(size, 3_308_808);
        assert_eq!(std::fs::metadata(&path).unwrap().len(), 3_308_808);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
