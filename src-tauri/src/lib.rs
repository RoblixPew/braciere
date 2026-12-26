//! Braciere desktop — guscio nativo Rust + Tauri 2.
//!
//! Il frontend è un singolo file HTML autocontenuto (`dist/index.html`)
//! incorporato nel binario: funziona offline e i salvataggi locali
//! (localStorage) persistono nella cartella dati dell'app.
//!
//! Oltre alla finestra principale, questo crate fornisce:
//! - comandi nativi per le campagne `.braciere` (salva/apri con dialogo di
//!   sistema, autosave con backup a rotazione, elenco recenti, apertura da
//!   percorso e da doppio clic sul file);
//! - la seconda finestra "Vista giocatori" (`#player`), aperta quando il
//!   frontend chiama `window.open` con quell'hash;
//! - le finestre pannello staccate (`#panel=mappa|schede|dadi|iniziativa|
//!   mostri|sessione`), native e sincronizzate con la principale;
//! - il dialogo nativo "Salva con nome" per gli export del frontend e
//!   l'apertura dei link esterni nel browser di sistema.

use std::collections::VecDeque;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::{Deserialize, Serialize};
use tauri::webview::{NewWindowFeatures, NewWindowResponse};
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

/// Estensione dei file campagna.
const CAMPAIGN_EXT: &str = "braciere";
/// Dimensione massima accettata per un file campagna (50 MB).
const MAX_CAMPAIGN_BYTES: u64 = 50 * 1024 * 1024;
/// Dimensione massima per un export generico del frontend (100 MB).
const MAX_EXPORT_BYTES: usize = 100 * 1024 * 1024;
/// Backup automatici da conservare per campagna.
const KEEP_BACKUPS: usize = 20;
/// Campagne recenti da ricordare.
const MAX_RECENT: usize = 10;
/// Evento emesso verso il frontend quando l'app viene aperta con un file
/// `.braciere` (doppio clic). Payload: `{ name, contents }`.
const OPEN_CAMPAIGN_EVENT: &str = "braciere://open-campaign";

/// Script iniettato nelle webview prima del caricamento della pagina.
///
/// Il frontend di Braciere è un singolo file HTML autocontenuto e non va
/// modificato: questo script fa da ponte con il sistema operativo.
/// - I download di export (link `<a download>` con URL blob:/data:) aprono
///   un vero dialogo nativo "Salva con nome" tramite il comando `save_file`.
/// - I link esterni (http/https) si aprono nel browser di sistema tramite
///   il comando `open_external`, invece che dentro la finestra dell'app.
/// - A pagina caricata avvisa Rust (`frontend_ready`) così un'eventuale
///   campagna aperta da doppio clic, accodata all'avvio, viene consegnata
///   solo quando il frontend può riceverla.
const INIT_SCRIPT: &str = r##"
(() => {
  // Frame principale: il frontend gira in un iframe (vedi dist/index.html)
  // per evitare la collisione window.isTauri. Qui si inietta questo stesso
  // ponte dentro l'iframe appena il suo documento è disponibile.
  if (window.top === window) {
    let injectedDocument = null;
    const injectBridge = () => {
      const frame = document.querySelector("iframe");
      if (!frame || !frame.contentWindow || !frame.contentDocument) return;
      const doc = frame.contentDocument;
      if (doc === injectedDocument) return;
      // Solo sul documento vero del frontend, non su about:blank.
      if (!frame.contentWindow.location.pathname.endsWith("braciere.html")) return;
      try {
        const script = doc.createElement("script");
        script.textContent = __BRIDGE_SOURCE_JSON__;
        (doc.head || doc.documentElement).appendChild(script);
        if (frame.contentWindow.__braciereBridgeDocument === doc) {
          injectedDocument = doc;
        }
      } catch (e) {}
    };
    setInterval(injectBridge, 50);
    return;
  }
  if (window.__braciereBridgeDocument === document) return;
  window.__braciereBridgeDocument = document;
  // Shim __TAURI__ senza window.isTauri: l'API globale di Tauri definisce
  // `window.isTauri` come proprietà non scrivibile e non configurabile,
  // che collide con la funzione globale `isTauri()` dichiarata dal
  // frontend ("Can't declare global function 'isTauri'") abortendo lo
  // script di sincronizzazione della vista giocatori. Con
  // withGlobalTauri=false il guscio fornisce qui l'API minima usata da
  // frontend e ponte (invoke + eventi) sopra __TAURI_INTERNALS__.
  try {
    const internals =
      window.__TAURI_INTERNALS__ ||
      (window.parent && window.parent.__TAURI_INTERNALS__);
    if (!window.__TAURI__ && internals && typeof internals.invoke === "function") {
      const invoke = (cmd, args) => internals.invoke(cmd, args);
      const listen = (event, handler) =>
        invoke("plugin:event|listen", {
          event,
          target: { kind: "Any" },
          handler: internals.transformCallback(handler),
        });
      const emit = (event, payload) =>
        invoke("plugin:event|emit", { event, payload });
      const emitTo = (target, event, payload) =>
        invoke("plugin:event|emit_to", {
          target:
            typeof target === "string"
              ? { kind: "WebviewWindow", label: target }
              : target,
          event,
          payload,
        });
      window.__TAURI__ = {
        core: { invoke, isTauri: () => true },
        event: {
          listen,
          emit,
          emitTo,
          once: (event, handler) => {
            let unlisten;
            return listen(event, (e) => {
              if (unlisten) unlisten();
              handler(e);
            }).then((id) => {
              unlisten = () =>
                invoke("plugin:event|unlisten", { event, eventId: id }).catch(
                  () => {}
                );
              return unlisten;
            });
          },
        },
        window: {
          getCurrentWindow: () => ({
            label:
              (internals.metadata &&
                internals.metadata.currentWindow &&
                internals.metadata.currentWindow.label) ||
              "main",
            listen,
            emit,
            emitTo,
          }),
        },
        webviewWindow: {
          getCurrentWebviewWindow: () => ({
            label:
              (internals.metadata &&
                internals.metadata.currentWebview &&
                internals.metadata.currentWebview.label) ||
              "main",
            listen,
            emit,
            emitTo,
          }),
        },
      };
    }
  } catch (e) {}
  // Polyfill API mancanti in alcuni motori webview (vedi sotto).
  // Il protocollo custom tauri:// può non essere un "secure context" per
  // la webview: API come crypto.randomUUID/structuredClone possono
  // mancare e far fallire in silenzio la pubblicazione dello snapshot.
  try {
    if (window.crypto && typeof crypto.randomUUID !== "function") {
      const randomUUID = () => {
        const bytes = new Uint8Array(16);
        if (crypto.getRandomValues) {
          crypto.getRandomValues(bytes);
        } else {
          for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
        }
        bytes[6] = (bytes[6] & 0x0f) | 0x40;
        bytes[8] = (bytes[8] & 0x3f) | 0x80;
        const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0"));
        return (
          hex.slice(0, 4).join("") + "-" + hex.slice(4, 6).join("") + "-" +
          hex.slice(6, 8).join("") + "-" + hex.slice(8, 10).join("") + "-" +
          hex.slice(10, 16).join("")
        );
      };
      try {
        crypto.randomUUID = randomUUID;
      } catch (e) {
        Object.defineProperty(crypto, "randomUUID", { value: randomUUID });
      }
    }
  } catch (e) {}
  try {
    if (typeof window.structuredClone !== "function") {
      window.structuredClone = (value) =>
        value === undefined ? undefined : JSON.parse(JSON.stringify(value));
    }
  } catch (e) {}
  const invoke = () =>
    window.__TAURI__ && window.__TAURI__.core && window.__TAURI__.core.invoke;

  const notifyReady = () => {
    if (invoke()) invoke()("frontend_ready", { url: location.href }).catch(() => {});
  };
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", notifyReady);
  } else {
    notifyReady();
  }
  // Secondo avviso di sicurezza: idempotente lato Rust.
  setTimeout(notifyReady, 2000);

  // Ponte di sincronizzazione DM -> vista giocatori. Le webview native
  // non si scambiano in modo affidabile eventi `storage` e
  // BroadcastChannel, quindi il guscio inoltra le scritture localStorage
  // della finestra DM alla finestra player tramite eventi Tauri.
  const isPlayerWindow =
    location.hash === "#player" ||
    new URLSearchParams(location.search).get("player") === "1";
  const relayEntry = (key, value) => {
    if (invoke()) {
      invoke()("relay_storage", { key, value }).catch(() => {});
    }
  };

  // L'API globale Tauri (`window.__TAURI__`) può non essere ancora stata
  // iniettata quando questo script di inizializzazione gira: registrare i
  // listener subito significherebbe non registrarli mai. Si attende che
  // `__TAURI__.event.listen` compaia (polling breve, poi si rinuncia).
  const whenTauriListen = (callback) => {
    let attempts = 0;
    const tick = () => {
      const listen =
        window.__TAURI__ && window.__TAURI__.event && window.__TAURI__.event.listen;
      if (listen) {
        callback(listen);
      } else if (++attempts < 200) {
        setTimeout(tick, 50);
      }
    };
    tick();
  };

  // Ponte BroadcastChannel tra le due finestre (stesso motivo sopra).
  // Niente sottoclasse: alcuni motori webview la rifiutano e un'eccezione
  // qui abortirebbe la sincronizzazione del frontend. Si avvolge invece
  // l'istanza originale, intercettando postMessage/close.
  try {
    if (window.BroadcastChannel) {
      const OriginalBroadcastChannel = window.BroadcastChannel;
      const channels = new Set();
      const WrappedBroadcastChannel = function (name) {
        const channel = new OriginalBroadcastChannel(name);
        channels.add(channel);
        const originalPostMessage = channel.postMessage.bind(channel);
        channel.postMessage = (data) => {
          originalPostMessage(data);
          if (invoke()) {
            try {
              invoke()("relay_broadcast", {
                channel: channel.name,
                data: JSON.stringify(data),
              }).catch(() => {});
            } catch (e) {}
          }
        };
        const originalClose = channel.close.bind(channel);
        channel.close = () => {
          channels.delete(channel);
          originalClose();
        };
        return channel;
      };
      WrappedBroadcastChannel.prototype = OriginalBroadcastChannel.prototype;
      window.BroadcastChannel = WrappedBroadcastChannel;
      whenTauriListen((listenBroadcast) => {
        listenBroadcast("braciere://broadcast", (event) => {
          const { channel, data } = event.payload || {};
          let parsed;
          try {
            parsed = JSON.parse(data);
          } catch (e) {
            return;
          }
          channels.forEach((instance) => {
            if (instance.name === channel) {
              instance.dispatchEvent(
                new MessageEvent("message", { data: parsed })
              );
            }
          });
        }).catch(() => {});
      });
    }
  } catch (e) {}
  // Relay bidirezionale dello storage tra le due finestre. Oltre a
  // intercettare setItem/removeItem, un polling breve rileva anche le
  // scritture che li bypassano (es. `localStorage[chiave] = valore`):
  // lo snapshot della vista giocatori viene pubblicato così dal DM e la
  // richiesta di sincronizzazione così dalla finestra giocatori.
  const originalSetItem = Storage.prototype.setItem;
  const originalRemoveItem = Storage.prototype.removeItem;
  const relayCache = new Map();
  const pollStorage = () => {
    try {
      const seen = new Set();
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key) continue;
        seen.add(key);
        const value = localStorage.getItem(key);
        if (relayCache.get(key) !== value) {
          relayCache.set(key, value);
          relayEntry(key, value);
        }
      }
      relayCache.forEach((_, key) => {
        if (!seen.has(key)) {
          relayCache.delete(key);
          relayEntry(key, null);
        }
      });
    } catch (e) {}
  };
  Storage.prototype.setItem = function (key, value) {
    originalSetItem.call(this, key, value);
    if (this === localStorage) {
      relayCache.set(String(key), String(value));
      relayEntry(String(key), String(value));
    }
  };
  Storage.prototype.removeItem = function (key) {
    originalRemoveItem.call(this, key);
    if (this === localStorage) {
      relayCache.delete(String(key));
      relayEntry(String(key), null);
    }
  };
  // Applica uno stato ricevuto dall'altra finestra senza riecheggiarlo.
  const applyRemoteEntry = (key, value) => {
    if (!key) return;
    try {
      if (value === null || value === undefined) {
        originalRemoveItem.call(localStorage, key);
        relayCache.delete(key);
      } else {
        originalSetItem.call(localStorage, key, value);
        relayCache.set(key, value);
      }
      window.dispatchEvent(
        new StorageEvent("storage", {
          key,
          newValue: value ?? null,
          url: location.href,
        })
      );
    } catch (e) {}
  };
  whenTauriListen((listen) => {
    listen("braciere://storage-sync", (event) => {
      const { key, value } = event.payload || {};
      applyRemoteEntry(key, value);
    })
      .then(() => {
        if (isPlayerWindow && invoke()) {
          invoke()("request_storage_sync").catch(() => {});
        }
      })
      .catch(() => {});
    if (!isPlayerWindow) {
      listen("braciere://storage-request", () => {
        // Ripubblica tutto lo stato corrente alla vista giocatori.
        relayCache.clear();
        pollStorage();
      }).catch(() => {});
    }
  });
  setInterval(pollStorage, 600);

  // Finestra giocatori: nella webview nativa `window.open` restituisce
  // null anche quando il guscio crea davvero la finestra, e il frontend
  // può interpretarlo come "finestra chiusa" e smettere di pubblicare lo
  // snapshot. Si restituisce quindi un oggetto finestra fittizio che
  // inoltra focus/close/postMessage al guscio nativo.
  const fakeWindow = (label) => ({
    closed: false,
    name: label === "player" ? "braciere-player" : "braciere-panel-" + label,
    location: {
      href:
        location.origin +
        (label === "player" ? "/#player" : "/#panel=" + label),
    },
    focus() {
      if (!invoke()) return;
      if (label === "player") invoke()("open_player_window").catch(() => {});
      else invoke()("open_panel_window", { panel: label }).catch(() => {});
    },
    close() {
      this.closed = true;
      if (!invoke()) return;
      if (label === "player") invoke()("close_player_window").catch(() => {});
      else invoke()("close_panel_window", { panel: label }).catch(() => {});
    },
    postMessage(data) {
      if (invoke()) {
        try {
          invoke()("relay_window_message", {
            data: JSON.stringify(data),
          }).catch(() => {});
        } catch (e) {}
      }
    },
    addEventListener() {},
    removeEventListener() {},
  });
  if (!isPlayerWindow) {
    const originalOpen = window.open.bind(window);
    window.open = (url, name, features) => {
      const target = String(url || "");
      if (target.includes("#player") || name === "braciere-player") {
        if (invoke()) invoke()("open_player_window").catch(() => {});
        return fakeWindow("player");
      }
      const panelMatch =
        target.match(/#panel=(mappa|schede|mostri|dadi|iniziativa|sessione)/) ||
        String(name || "").match(
          /^braciere-panel-(mappa|schede|mostri|dadi|iniziativa|sessione)$/
        );
      if (panelMatch) {
        if (invoke())
          invoke()("open_panel_window", { panel: panelMatch[1] }).catch(
            () => {}
          );
        return fakeWindow(panelMatch[1]);
      }
      return originalOpen(url, name, features);
    };
  } else if (!window.opener) {
    try {
      Object.defineProperty(window, "opener", {
        value: fakeWindow("main"),
        configurable: true,
      });
    } catch (e) {}
  }
  whenTauriListen((listen) => {
    listen("braciere://window-message", (event) => {
      const { data } = event.payload || {};
      let parsed;
      try {
        parsed = JSON.parse(data);
      } catch (e) {
        return;
      }
      window.dispatchEvent(
        new MessageEvent("message", { data: parsed, origin: location.origin })
      );
    }).catch(() => {});
  });

  const toBase64 = (buffer) => {
    const bytes = new Uint8Array(buffer);
    let binary = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  };

  document.addEventListener(
    "click",
    async (event) => {
      // Finestra giocatori: il guscio nativo garantisce l'apertura della
      // seconda finestra (window.open condivide sessione e localStorage
      // con la finestra DM; se la webview la blocca, comando Rust).
      const button =
        event.target.closest && event.target.closest("button");
      if (
        button &&
        button.textContent.trim() === "Finestra giocatori" &&
        location.hash !== "#player"
      ) {
        // Apertura ritardata: prima gira il gestore del frontend (che
        // pubblica lo snapshot per la vista giocatori), poi il guscio
        // garantisce la finestra nativa se quella del frontend non si
        // è aperta. Una doppia apertura viene assorbita dal guscio, che
        // riporta in primo piano la finestra già creata.
        setTimeout(async () => {
          const opened = window.open("#player", "braciere-player");
          if (!opened && invoke()) {
            try {
              await invoke()("open_player_window");
            } catch (error) {
              console.error("Braciere: apertura vista giocatori fallita", error);
            }
          }
        }, 350);
        return;
      }

      const anchor = event.target.closest && event.target.closest("a[href]");
      if (!anchor || !invoke()) return;
      const href = anchor.getAttribute("href") || "";

      // Export del frontend: <a download="..." href="blob:..."> (o data:)
      if (anchor.hasAttribute("download") && /^(blob:|data:)/.test(href)) {
        event.preventDefault();
        event.stopPropagation();
        const name = anchor.getAttribute("download") || "braciere-export";
        try {
          const response = await fetch(href);
          const buffer = await response.arrayBuffer();
          await invoke()("save_file", {
            name,
            contentsBase64: toBase64(buffer),
          });
        } catch (error) {
          console.error("Braciere: salvataggio export fallito", error);
        }
        return;
      }

      // Link esterni: fuori dall'app, nel browser di sistema.
      if (/^https?:\/\//i.test(href) && anchor.target === "_blank") {
        event.preventDefault();
        event.stopPropagation();
        try {
          await invoke()("open_external", { url: href });
        } catch (error) {
          console.error("Braciere: apertura link esterno fallita", error);
        }
      }
    },
    true
  );
})();
"##;

/// Da eseguire prima del frontend nella finestra giocatori: garantisce
/// l'hash `#player` anche se la piattaforma lo perdesse nell'URL dell'app.
const PLAYER_HASH_SCRIPT: &str = r##"
try {
  if (location.hash !== "#player") {
    history.replaceState(null, "", "#player");
  }
} catch (e) {}
"##;

// ---------------------------------------------------------------------------
// Tipi scambiati con il frontend (contratto invoke/eventi)
// ---------------------------------------------------------------------------

#[derive(Serialize)]
struct CampaignSaved {
    path: String,
    name: String,
}

#[derive(Serialize)]
struct CampaignOpened {
    path: String,
    name: String,
    contents: String,
}

#[derive(Serialize)]
struct CampaignLoaded {
    name: String,
    contents: String,
}

#[derive(Serialize)]
struct AutosaveDone {
    path: String,
}

#[derive(Clone, Serialize, Deserialize)]
struct RecentCampaign {
    name: String,
    path: String,
    /// Ultima modifica del file, in millisecondi dall'epoch Unix.
    modified: i64,
}

#[derive(Clone, Serialize)]
struct OpenCampaignEvent {
    name: String,
    contents: String,
}

/// Campagne aperte da doppio clic in attesa che il frontend sia pronto.
#[derive(Default)]
struct PendingCampaigns {
    queue: Mutex<VecDeque<OpenCampaignEvent>>,
    main_ready: AtomicBool,
}

// ---------------------------------------------------------------------------
// Logica pura su percorsi e file (testabile senza Tauri)
// ---------------------------------------------------------------------------

fn now_millis() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn modified_millis(path: &Path) -> i64 {
    std::fs::metadata(path)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as i64)
        .unwrap_or_else(now_millis)
}

fn is_braciere_path(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|e| e.eq_ignore_ascii_case(CAMPAIGN_EXT))
        .unwrap_or(false)
}

/// Nome campagna da mostrare: il nome del file senza estensione.
fn campaign_name_from_path(path: &Path) -> String {
    path.file_stem()
        .map(|s| s.to_string_lossy().trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "Campagna".to_string())
}

/// Ripulisce un nome campagna per usarlo in un nome file: niente separatori
/// di percorso né caratteri problematici, lunghezza limitata.
fn sanitize_stem(raw: &str) -> String {
    // Via eventuali componenti di percorso: conta solo l'ultimo pezzo.
    let last = raw.rsplit(['/', '\\']).next().unwrap_or(raw);
    let mut cleaned: String = last
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || matches!(c, ' ' | '-' | '_' | '\'') {
                c
            } else {
                '_'
            }
        })
        .collect();
    // Spazi multipli compressi.
    while cleaned.contains("  ") {
        cleaned = cleaned.replace("  ", " ");
    }
    let trimmed = cleaned
        .trim()
        .trim_matches(|c| c == '.' || c == '_' || c == '-')
        .trim();
    let truncated: String = trimmed.chars().take(80).collect();
    let truncated = truncated.trim().to_string();
    if truncated.is_empty() {
        "Campagna".to_string()
    } else {
        truncated
    }
}

/// Nome file suggerito per il dialogo di salvataggio, sempre `.braciere`.
fn suggested_campaign_filename(suggested: &str) -> String {
    let last = suggested.rsplit(['/', '\\']).next().unwrap_or(suggested);
    let stem = if last
        .to_lowercase()
        .ends_with(&format!(".{CAMPAIGN_EXT}"))
    {
        &last[..last.len() - CAMPAIGN_EXT.len() - 1]
    } else {
        last
    };
    format!("{}.{CAMPAIGN_EXT}", sanitize_stem(stem))
}

/// Forza l'estensione `.braciere` sul percorso scelto nel dialogo.
fn ensure_braciere_extension(path: &Path) -> PathBuf {
    if is_braciere_path(path) {
        path.to_path_buf()
    } else {
        path.with_extension(CAMPAIGN_EXT)
    }
}

fn check_contents_size(contents: &str) -> Result<(), String> {
    if contents.len() as u64 > MAX_CAMPAIGN_BYTES {
        return Err(format!(
            "La campagna è troppo grande ({} MB, massimo {} MB).",
            contents.len() / (1024 * 1024),
            MAX_CAMPAIGN_BYTES / (1024 * 1024)
        ));
    }
    Ok(())
}

/// Scrittura atomica: file temporaneo nella stessa cartella, poi rename.
/// Un crash a metà scrittura non lascia mai un file campagna troncato.
fn write_atomic(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let dir = path.parent().filter(|d| !d.as_os_str().is_empty());
    if let Some(dir) = dir {
        std::fs::create_dir_all(dir)
            .map_err(|e| format!("Impossibile creare la cartella {}: {e}", dir.display()))?;
    }
    let file_name = path
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| "campagna.braciere".to_string());
    let tmp = path.with_file_name(format!(
        ".{file_name}.tmp-{}-{}",
        std::process::id(),
        now_millis()
    ));
    let result = std::fs::write(&tmp, bytes)
        .and_then(|_| std::fs::rename(&tmp, path))
        .map_err(|e| format!("Impossibile scrivere {}: {e}", path.display()));
    if result.is_err() {
        let _ = std::fs::remove_file(&tmp);
    }
    result
}

/// Legge e valida un file campagna: estensione, esistenza, dimensione, UTF-8.
fn read_campaign_file(path: &Path) -> Result<(String, String), String> {
    read_campaign_file_with_limit(path, MAX_CAMPAIGN_BYTES)
}

fn read_campaign_file_with_limit(path: &Path, max_bytes: u64) -> Result<(String, String), String> {
    if !is_braciere_path(path) {
        return Err(format!(
            "«{}» non è un file campagna .{CAMPAIGN_EXT}.",
            path.display()
        ));
    }
    let metadata = std::fs::metadata(path).map_err(|_| {
        format!(
            "Il file campagna «{}» non esiste più o non è leggibile.",
            path.display()
        )
    })?;
    if !metadata.is_file() {
        return Err(format!("«{}» non è un file.", path.display()));
    }
    if metadata.len() > max_bytes {
        return Err(format!(
            "Il file campagna è troppo grande ({} MB, massimo {} MB).",
            metadata.len() / (1024 * 1024),
            max_bytes / (1024 * 1024)
        ));
    }
    let contents = std::fs::read_to_string(path).map_err(|e| {
        if e.kind() == std::io::ErrorKind::InvalidData {
            format!(
                "«{}» non contiene testo valido: potrebbe non essere una campagna di Braciere.",
                path.display()
            )
        } else {
            format!("Impossibile leggere {}: {e}", path.display())
        }
    })?;
    Ok((campaign_name_from_path(path), contents))
}

// --- Backup automatici -----------------------------------------------------

/// Se `file_name` è un backup di `stem` (formato `{stem}-{timestamp}.braciere`,
/// con eventuale contatore `-N`), restituisce il timestamp.
fn backup_timestamp(file_name: &str, stem: &str) -> Option<i64> {
    let rest = file_name.strip_prefix(stem)?.strip_prefix('-')?;
    let rest = rest.strip_suffix(&format!(".{CAMPAIGN_EXT}"))?;
    let digits = rest.split('-').next()?;
    if digits.is_empty() || !digits.chars().all(|c| c.is_ascii_digit()) {
        return None;
    }
    digits.parse::<i64>().ok()
}

/// Scrive un backup nella cartella indicata e ruota i vecchi: restano solo
/// gli ultimi `keep` backup di questa campagna.
fn autosave_to_dir(
    backups_dir: &Path,
    name: &str,
    contents: &str,
    timestamp_millis: i64,
    keep: usize,
) -> Result<PathBuf, String> {
    check_contents_size(contents)?;
    std::fs::create_dir_all(backups_dir).map_err(|e| {
        format!(
            "Impossibile creare la cartella dei backup {}: {e}",
            backups_dir.display()
        )
    })?;
    let stem = sanitize_stem(name);
    let mut candidate = backups_dir.join(format!("{stem}-{timestamp_millis}.{CAMPAIGN_EXT}"));
    let mut counter = 1;
    while candidate.exists() {
        candidate = backups_dir.join(format!(
            "{stem}-{timestamp_millis}-{counter}.{CAMPAIGN_EXT}"
        ));
        counter += 1;
    }
    write_atomic(&candidate, contents.as_bytes())?;
    rotate_backups(backups_dir, &stem, keep);
    Ok(candidate)
}

fn rotate_backups(backups_dir: &Path, stem: &str, keep: usize) {
    let Ok(entries) = std::fs::read_dir(backups_dir) else {
        return;
    };
    let mut backups: Vec<(i64, PathBuf)> = entries
        .flatten()
        .filter_map(|entry| {
            let path = entry.path();
            let file_name = path.file_name()?.to_string_lossy().to_string();
            backup_timestamp(&file_name, stem).map(|ts| (ts, path))
        })
        .collect();
    // Più recenti prima; a parità di timestamp decide il nome (contatore).
    backups.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| b.1.cmp(&a.1)));
    for (_, old) in backups.into_iter().skip(keep) {
        let _ = std::fs::remove_file(old);
    }
}

// --- Registro campagne recenti ---------------------------------------------

fn recents_registry_path(data_dir: &Path) -> PathBuf {
    data_dir.join("recent-campaigns.json")
}

fn load_recents_from(data_dir: &Path) -> Vec<RecentCampaign> {
    let Ok(text) = std::fs::read_to_string(recents_registry_path(data_dir)) else {
        return Vec::new();
    };
    serde_json::from_str(&text).unwrap_or_default()
}

fn save_recents_to(data_dir: &Path, recents: &[RecentCampaign]) -> Result<(), String> {
    let text = serde_json::to_string_pretty(recents)
        .map_err(|e| format!("Impossibile salvare l'elenco recenti: {e}"))?;
    write_atomic(&recents_registry_path(data_dir), text.as_bytes())
}

/// Porta `path` in cima ai recenti (deduplicato, massimo MAX_RECENT).
fn touch_recent_in(data_dir: &Path, path: &Path) -> Result<(), String> {
    let path_str = path.display().to_string();
    let mut recents = load_recents_from(data_dir);
    recents.retain(|r| r.path != path_str);
    recents.insert(
        0,
        RecentCampaign {
            name: campaign_name_from_path(path),
            path: path_str,
            modified: modified_millis(path),
        },
    );
    recents.truncate(MAX_RECENT);
    save_recents_to(data_dir, &recents)
}

/// Ripulisce i recenti: via i file spariti o non `.braciere`, date di
/// modifica aggiornate dal disco, ordinati dal più recente.
fn clean_recents(recents: Vec<RecentCampaign>) -> Vec<RecentCampaign> {
    let mut seen: Vec<String> = Vec::new();
    let mut cleaned: Vec<RecentCampaign> = recents
        .into_iter()
        .filter(|r| {
            let path = Path::new(&r.path);
            is_braciere_path(path) && path.is_file() && !seen.contains(&r.path) && {
                seen.push(r.path.clone());
                true
            }
        })
        .map(|mut r| {
            r.modified = modified_millis(Path::new(&r.path));
            r
        })
        .collect();
    cleaned.sort_by(|a, b| b.modified.cmp(&a.modified));
    cleaned.truncate(MAX_RECENT);
    cleaned
}

// --- Argomenti da riga di comando (doppio clic su Windows/Linux) -----------

/// Primo argomento che sembra un file campagna, ignorando il nome del
/// programma e le opzioni (`--qualcosa`).
fn campaign_arg(args: &[String]) -> Option<PathBuf> {
    args.iter()
        .skip(1)
        .filter(|a| !a.starts_with('-'))
        .map(PathBuf::from)
        .find(|p| is_braciere_path(p))
}

fn resolve_against(path: PathBuf, cwd: &Path) -> PathBuf {
    if path.is_absolute() {
        path
    } else {
        cwd.join(path)
    }
}

// ---------------------------------------------------------------------------
// Helper Tauri
// ---------------------------------------------------------------------------

fn app_data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Cartella dati dell'app non disponibile: {e}"))?;
    std::fs::create_dir_all(&dir)
        .map_err(|e| format!("Impossibile creare la cartella dati {}: {e}", dir.display()))?;
    Ok(dir)
}

/// Aggiorna i recenti senza far fallire l'operazione principale.
fn touch_recent_best_effort(app: &AppHandle, path: &Path) {
    match app_data_dir(app).and_then(|dir| touch_recent_in(&dir, path)) {
        Ok(()) => {}
        Err(e) => eprintln!("Braciere: elenco recenti non aggiornato: {e}"),
    }
}

fn focus_window(window: &WebviewWindow) {
    let _ = window.show();
    let _ = window.unminimize();
    let _ = window.set_focus();
}

/// Consegna le campagne accodate alla finestra principale.
fn flush_pending_campaigns(app: &AppHandle) {
    let Some(main) = app.get_webview_window("main") else {
        return;
    };
    let pending = app.state::<PendingCampaigns>();
    let drained: Vec<OpenCampaignEvent> = {
        let Ok(mut queue) = pending.queue.lock() else {
            return;
        };
        queue.drain(..).collect()
    };
    for event in drained {
        if let Err(e) = main.emit(OPEN_CAMPAIGN_EVENT, event.clone()) {
            eprintln!("Braciere: consegna campagna aperta fallita: {e}");
            if let Ok(mut queue) = pending.queue.lock() {
                queue.push_front(event);
            }
        }
    }
}

/// Accoda una campagna aperta da doppio clic; se il frontend è già pronto
/// la consegna subito.
fn queue_open_campaign(app: &AppHandle, event: OpenCampaignEvent) {
    let pending = app.state::<PendingCampaigns>();
    if let Ok(mut queue) = pending.queue.lock() {
        queue.push_back(event);
    }
    if pending.main_ready.load(Ordering::SeqCst) {
        flush_pending_campaigns(app);
    }
}

/// Legge un file campagna dal percorso e lo consegna al frontend.
/// Gli errori vanno su stderr: da doppio clic non c'è un dialogo a cui
/// restituirli, ma il file non viene mai perso in silenzio nel codice.
fn open_campaign_from_path(app: &AppHandle, path: &Path) {
    match read_campaign_file(path) {
        Ok((name, contents)) => {
            touch_recent_best_effort(app, path);
            queue_open_campaign(app, OpenCampaignEvent { name, contents });
        }
        Err(e) => eprintln!("Braciere: apertura campagna fallita: {e}"),
    }
}

fn player_window_builder(
    app: &AppHandle,
    features: Option<NewWindowFeatures>,
) -> WebviewWindowBuilder<'_, tauri::Wry, AppHandle> {
    let mut builder = WebviewWindowBuilder::new(
        app,
        "player",
        WebviewUrl::App("index.html#player".into()),
    );
    if let Some(features) = features {
        // Gestisce vista correlata (Linux), environment (Windows) e
        // configurazione webview (macOS): stessa sessione/dati della
        // finestra principale, così localStorage e BroadcastChannel
        // restano condivisi tra DM e vista giocatori.
        builder = builder.window_features(features);
    }
    builder
        .title("Braciere — Vista giocatori")
        .inner_size(1100.0, 750.0)
        .min_inner_size(800.0, 550.0)
        .initialization_script(format!("{PLAYER_HASH_SCRIPT}\n{}", init_script()))
        .on_new_window(new_window_handler(app.clone()))
}

/// Apre la vista giocatori o la riporta in primo piano se esiste già.
fn create_or_focus_player(app: &AppHandle) -> Result<(), String> {
    if let Some(player) = app.get_webview_window("player") {
        focus_window(&player);
        return Ok(());
    }
    player_window_builder(app, None)
        .build()
        .map(|_| ())
        .map_err(|e| format!("Impossibile aprire la vista giocatori: {e}"))
}

/// Pannelli staccabili in finestre native separate (1.2.0).
const PANELS: [&str; 6] = ["mappa", "schede", "mostri", "dadi", "iniziativa", "sessione"];

fn panel_title(panel: &str) -> &'static str {
    match panel {
        "mappa" => "Braciere — Mappa",
        "schede" => "Braciere — Schede personaggio",
        "mostri" => "Braciere — Mostri e incontri",
        "dadi" => "Braciere — Dadi",
        "iniziativa" => "Braciere — Iniziativa",
        _ => "Braciere — Sessione",
    }
}

fn panel_size(panel: &str) -> (f64, f64) {
    match panel {
        "mappa" => (1280.0, 820.0),
        "mostri" | "sessione" => (620.0, 860.0),
        "iniziativa" => (560.0, 760.0),
        _ => (560.0, 860.0),
    }
}

fn panel_window_builder<'a>(
    app: &'a AppHandle,
    panel: &str,
    features: Option<NewWindowFeatures>,
) -> WebviewWindowBuilder<'a, tauri::Wry, AppHandle> {
    let label = format!("panel-{panel}");
    let mut builder = WebviewWindowBuilder::new(
        app,
        label,
        WebviewUrl::App(format!("index.html#panel={panel}").into()),
    );
    if let Some(features) = features {
        builder = builder.window_features(features);
    }
    let (w, h) = panel_size(panel);
    let hash_script = format!(
        "try {{ if (location.hash !== '#panel={panel}') {{ history.replaceState(null, '', '#panel={panel}'); }} }} catch (e) {{}}"
    );
    builder
        .title(panel_title(panel))
        .inner_size(w, h)
        .min_inner_size(420.0, 480.0)
        .initialization_script(format!("{hash_script}\n{}", init_script()))
        .on_new_window(new_window_handler(app.clone()))
}

/// Apre il pannello staccato o lo riporta in primo piano se esiste già.
fn create_or_focus_panel(app: &AppHandle, panel: &str) -> Result<(), String> {
    if !PANELS.contains(&panel) {
        return Err(format!("Pannello sconosciuto: {panel}"));
    }
    if let Some(win) = app.get_webview_window(&format!("panel-{panel}")) {
        focus_window(&win);
        return Ok(());
    }
    panel_window_builder(app, panel, None)
        .build()
        .map(|_| ())
        .map_err(|e| format!("Impossibile aprire il pannello {panel}: {e}"))
}

/// Gestore `window.open` condiviso da tutte le finestre: vista giocatori
/// e pannelli staccati diventano finestre native; il resto va al browser.
fn new_window_handler(
    handle: AppHandle,
) -> impl Fn(tauri::Url, NewWindowFeatures) -> NewWindowResponse<tauri::Wry> + Send + Sync + 'static {
    move |url, features| {
        eprintln!("Braciere: richiesta nuova finestra: {url}");
        let fragment = url.fragment().unwrap_or("");
        if fragment == "player" {
            if let Some(player) = handle.get_webview_window("player") {
                focus_window(&player);
                return NewWindowResponse::Deny;
            }
            return match player_window_builder(&handle, Some(features)).build() {
                Ok(window) => NewWindowResponse::Create { window },
                Err(e) => {
                    eprintln!("Braciere: apertura vista giocatori fallita: {e}");
                    NewWindowResponse::Deny
                }
            };
        }
        if let Some(panel) = fragment.strip_prefix("panel=") {
            if PANELS.contains(&panel) {
                if let Some(win) = handle.get_webview_window(&format!("panel-{panel}")) {
                    focus_window(&win);
                    return NewWindowResponse::Deny;
                }
                return match panel_window_builder(&handle, panel, Some(features)).build() {
                    Ok(window) => NewWindowResponse::Create { window },
                    Err(e) => {
                        eprintln!("Braciere: apertura pannello {panel} fallita: {e}");
                        NewWindowResponse::Deny
                    }
                };
            }
        }
        if matches!(url.scheme(), "http" | "https" | "mailto") {
            let _ = handle.opener().open_url(url.to_string(), None::<&str>);
        }
        NewWindowResponse::Deny
    }
}

// ---------------------------------------------------------------------------
// Comandi invocati dal frontend
// ---------------------------------------------------------------------------

/// `save_campaign_file`: dialogo nativo "Salva", filtro `.braciere`.
/// Restituisce `{path, name}` oppure `null` se l'utente annulla.
#[tauri::command]
async fn save_campaign_file(
    app: AppHandle,
    suggested_name: String,
    contents: String,
) -> Result<Option<CampaignSaved>, String> {
    check_contents_size(&contents)?;
    let file_name = suggested_campaign_filename(&suggested_name);
    let chosen = app
        .dialog()
        .file()
        .set_title("Salva campagna di Braciere")
        .set_file_name(&file_name)
        .add_filter("Campagna Braciere", &[CAMPAIGN_EXT])
        .blocking_save_file();
    let Some(chosen) = chosen else {
        return Ok(None);
    };
    let path = chosen
        .into_path()
        .map_err(|e| format!("Percorso di salvataggio non valido: {e}"))?;
    let path = ensure_braciere_extension(&path);
    write_atomic(&path, contents.as_bytes())?;
    touch_recent_best_effort(&app, &path);
    Ok(Some(CampaignSaved {
        name: campaign_name_from_path(&path),
        path: path.display().to_string(),
    }))
}

/// `open_campaign_file`: dialogo nativo "Apri", filtro `.braciere`.
/// Restituisce `{path, name, contents}` oppure `null` se annullato.
#[tauri::command]
async fn open_campaign_file(app: AppHandle) -> Result<Option<CampaignOpened>, String> {
    let chosen = app
        .dialog()
        .file()
        .set_title("Apri campagna di Braciere")
        .add_filter("Campagna Braciere", &[CAMPAIGN_EXT])
        .blocking_pick_file();
    let Some(chosen) = chosen else {
        return Ok(None);
    };
    let path = chosen
        .into_path()
        .map_err(|e| format!("Percorso scelto non valido: {e}"))?;
    let (name, contents) = read_campaign_file(&path)?;
    touch_recent_best_effort(&app, &path);
    Ok(Some(CampaignOpened {
        path: path.display().to_string(),
        name,
        contents,
    }))
}

/// `load_campaign_path`: apre una campagna da percorso noto (recenti).
#[tauri::command]
async fn load_campaign_path(app: AppHandle, path: String) -> Result<CampaignLoaded, String> {
    let path = PathBuf::from(path);
    let (name, contents) = read_campaign_file(&path)?;
    touch_recent_best_effort(&app, &path);
    Ok(CampaignLoaded { name, contents })
}

/// `autosave_campaign`: backup silenzioso in `<dati app>/backups`,
/// con rotazione (ultimi 20 per campagna). Restituisce `{path}`.
#[tauri::command]
async fn autosave_campaign(
    app: AppHandle,
    name: String,
    contents: String,
) -> Result<AutosaveDone, String> {
    let backups_dir = app_data_dir(&app)?.join("backups");
    let path = autosave_to_dir(&backups_dir, &name, &contents, now_millis(), KEEP_BACKUPS)?;
    Ok(AutosaveDone {
        path: path.display().to_string(),
    })
}

/// Autosalvataggio sul file campagna aperto: scrittura atomica sul file
/// stesso più backup a rotazione nella cartella dati.
fn autosave_file_to(
    backups_dir: &Path,
    path: &Path,
    contents: &str,
    timestamp_millis: i64,
    keep: usize,
) -> Result<PathBuf, String> {
    check_contents_size(contents)?;
    if !is_braciere_path(path) {
        return Err("Autosave rifiutato: il file non è una campagna .braciere.".to_string());
    }
    write_atomic(path, contents.as_bytes())?;
    autosave_to_dir(
        backups_dir,
        &campaign_name_from_path(path),
        contents,
        timestamp_millis,
        keep,
    )
}

/// `autosave_campaign_file`: autosalva sul file `.braciere` aperto.
#[tauri::command]
async fn autosave_campaign_file(
    app: AppHandle,
    path: String,
    contents: String,
) -> Result<AutosaveDone, String> {
    let backups_dir = app_data_dir(&app)?.join("backups");
    let target = PathBuf::from(&path);
    let backup = autosave_file_to(&backups_dir, &target, &contents, now_millis(), KEEP_BACKUPS)?;
    Ok(AutosaveDone {
        path: backup.display().to_string(),
    })
}

/// `save_campaign_path`: autosalvataggio sul file campagna già aperto
/// (contratto frontend 1.2.0). Scrittura atomica sul percorso, backup a
/// rotazione e aggiornamento dei recenti. Restituisce `{path}` con il
/// percorso del file campagna (non del backup).
#[tauri::command]
async fn save_campaign_path(
    app: AppHandle,
    path: String,
    contents: String,
) -> Result<AutosaveDone, String> {
    let backups_dir = app_data_dir(&app)?.join("backups");
    let target = PathBuf::from(&path);
    autosave_file_to(&backups_dir, &target, &contents, now_millis(), KEEP_BACKUPS)?;
    touch_recent_best_effort(&app, &target);
    Ok(AutosaveDone {
        path: target.display().to_string(),
    })
}

/// `list_recent_campaigns`: `[{name, path, modified}]`, `modified` in
/// millisecondi dall'epoch Unix; i file spariti vengono esclusi.
#[tauri::command]
async fn list_recent_campaigns(app: AppHandle) -> Result<Vec<RecentCampaign>, String> {
    let data_dir = app_data_dir(&app)?;
    let cleaned = clean_recents(load_recents_from(&data_dir));
    // Persisti l'elenco ripulito, senza far fallire la lettura.
    let _ = save_recents_to(&data_dir, &cleaned);
    Ok(cleaned)
}

/// Avviso interno: il frontend della finestra principale è caricato.
/// Sblocca la consegna delle campagne aperte da doppio clic all'avvio.
#[tauri::command]
fn frontend_ready(app: AppHandle, window: WebviewWindow, url: Option<String>) {
    eprintln!(
        "Braciere: frontend pronto (finestra {}, url {})",
        window.label(),
        url.as_deref().unwrap_or("?")
    );
    if window.label() == "main" {
        app.state::<PendingCampaigns>()
            .main_ready
            .store(true, Ordering::SeqCst);
        flush_pending_campaigns(&app);
    }
}

/// Apre (o riporta in primo piano) la finestra vista giocatori.
#[tauri::command]
fn open_player_window(app: AppHandle) -> Result<(), String> {
    create_or_focus_player(&app)
}

/// Apre (o riporta in primo piano) una finestra pannello staccata.
#[tauri::command]
fn open_panel_window(app: AppHandle, panel: String) -> Result<(), String> {
    create_or_focus_panel(&app, &panel)
}

/// Chiude una finestra pannello staccata, se aperta.
#[tauri::command]
fn close_panel_window(app: AppHandle, panel: String) {
    if let Some(win) = app.get_webview_window(&format!("panel-{panel}")) {
        let _ = win.close();
    }
}

#[derive(Clone, Serialize)]
struct StorageSyncEvent {
    key: String,
    value: Option<String>,
}

/// Inoltra una scrittura localStorage della finestra DM alla vista
/// giocatori (le webview native non condividono in modo affidabile
/// eventi `storage` e BroadcastChannel).
#[tauri::command]
fn relay_storage(app: AppHandle, window: WebviewWindow, key: String, value: Option<String>) {
    for (label, _) in app.webview_windows() {
        if label != window.label() {
            let _ = app.emit_to(
                label.as_str(),
                "braciere://storage-sync",
                StorageSyncEvent {
                    key: key.clone(),
                    value: value.clone(),
                },
            );
        }
    }
}

/// La vista giocatori chiede alla finestra DM di ripubblicare lo stato.
#[tauri::command]
fn request_storage_sync(app: AppHandle) {
    let _ = app.emit_to("main", "braciere://storage-request", ());
}

#[derive(Clone, Serialize)]
struct BroadcastEvent {
    channel: String,
    data: String,
}

/// Inoltra un messaggio BroadcastChannel all'altra finestra.
#[tauri::command]
fn relay_broadcast(app: AppHandle, window: WebviewWindow, channel: String, data: String) {
    for (label, _) in app.webview_windows() {
        if label != window.label() {
            let _ = app.emit_to(
                label.as_str(),
                "braciere://broadcast",
                BroadcastEvent {
                    channel: channel.clone(),
                    data: data.clone(),
                },
            );
        }
    }
}

#[derive(Clone, Serialize)]
struct WindowMessageEvent {
    data: String,
}

/// Inoltra un `postMessage` tra finestra DM e vista giocatori.
#[tauri::command]
fn relay_window_message(app: AppHandle, window: WebviewWindow, data: String) {
    for (label, _) in app.webview_windows() {
        if label != window.label() {
            let _ = app.emit_to(
                label.as_str(),
                "braciere://window-message",
                WindowMessageEvent { data: data.clone() },
            );
        }
    }
}

/// Chiude la finestra vista giocatori, se aperta.
#[tauri::command]
fn close_player_window(app: AppHandle) {
    if let Some(player) = app.get_webview_window("player") {
        let _ = player.close();
    }
}

/// Mostra il dialogo nativo "Salva con nome" per gli export del frontend.
/// Restituisce il percorso salvato, oppure `None` se l'utente annulla.
#[tauri::command]
async fn save_file(
    app: AppHandle,
    name: String,
    contents_base64: String,
) -> Result<Option<String>, String> {
    let bytes = STANDARD
        .decode(contents_base64.as_bytes())
        .map_err(|e| format!("Contenuto export non valido: {e}"))?;
    if bytes.len() > MAX_EXPORT_BYTES {
        return Err(format!(
            "Export troppo grande ({} MB, massimo {} MB).",
            bytes.len() / (1024 * 1024),
            MAX_EXPORT_BYTES / (1024 * 1024)
        ));
    }

    // Nome file ripulito da eventuali separatori di percorso.
    let safe_name = name
        .rsplit(['/', '\\'])
        .next()
        .filter(|n| !n.trim().is_empty())
        .unwrap_or("braciere-export")
        .to_string();

    let mut dialog = app
        .dialog()
        .file()
        .set_title("Salva export di Braciere")
        .set_file_name(&safe_name);
    if let Some(ext) = safe_name.rsplit('.').next().filter(|e| *e != safe_name) {
        dialog = dialog.add_filter("File Braciere", &[ext]);
    }

    // I dialoghi bloccanti vanno chiamati fuori dal thread principale:
    // questo comando è async, quindi gira su un thread del runtime.
    let Some(chosen) = dialog.blocking_save_file() else {
        return Ok(None); // L'utente ha annullato: nessun errore.
    };
    let path = chosen
        .into_path()
        .map_err(|e| format!("Percorso di salvataggio non valido: {e}"))?;
    write_atomic(&path, &bytes)?;
    Ok(Some(path.display().to_string()))
}

/// Apre un URL esterno nel browser predefinito del sistema.
#[tauri::command]
fn open_external(app: AppHandle, url: String) -> Result<(), String> {
    if !(url.starts_with("https://") || url.starts_with("http://") || url.starts_with("mailto:"))
    {
        return Err("Solo link http, https o mailto possono essere aperti".into());
    }
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|e| format!("Impossibile aprire il link: {e}"))
}

// ---------------------------------------------------------------------------
// Avvio
// ---------------------------------------------------------------------------

fn init_script() -> String {
    let bridge_json =
        serde_json::to_string(INIT_SCRIPT).expect("sorgente ponte serializzabile");
    INIT_SCRIPT.replace("__BRIDGE_SOURCE_JSON__", &bridge_json)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();

    // Una sola istanza: un secondo doppio clic su un file .braciere
    // consegna il file alla finestra già aperta invece di duplicare l'app.
    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, argv, cwd| {
        if let Some(path) = campaign_arg(&argv) {
            let path = resolve_against(path, Path::new(&cwd));
            open_campaign_from_path(app, &path);
        }
        if let Some(main) = app.get_webview_window("main") {
            focus_window(&main);
        }
    }));

    let app = builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(PendingCampaigns::default())
        .invoke_handler(tauri::generate_handler![
            save_campaign_file,
            open_campaign_file,
            load_campaign_path,
            autosave_campaign,
            autosave_campaign_file,
            save_campaign_path,
            list_recent_campaigns,
            frontend_ready,
            open_player_window,
            open_panel_window,
            close_panel_window,
            relay_storage,
            request_storage_sync,
            relay_broadcast,
            relay_window_message,
            close_player_window,
            save_file,
            open_external
        ])
        .setup(|app| {
            let handle = app.handle().clone();
            let new_window_handle = handle.clone();

            // Finestra principale: il frontend è dist/index.html, incorporato
            // nel binario. I salvataggi locali (localStorage) persistono
            // nella cartella dati dell'app tra un riavvio e l'altro.
            WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("Braciere")
                .inner_size(1280.0, 800.0)
                .min_inner_size(960.0, 640.0)
                .center()
                .initialization_script(init_script())
                .on_new_window(new_window_handler(new_window_handle.clone()))
                .build()?;

            // Apertura da doppio clic (Windows/Linux): il file arriva come
            // argomento. Viene accodato e consegnato a frontend pronto.
            let args: Vec<String> = std::env::args().collect();
            if let Some(path) = campaign_arg(&args) {
                let cwd = std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
                let path = resolve_against(path, &cwd);
                open_campaign_from_path(&handle, &path);
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("errore durante l'avvio di Braciere");

    app.run(|app_handle, event| {
        // Apertura da doppio clic su macOS: il sistema consegna gli URL.
        #[cfg(target_os = "macos")]
        if let tauri::RunEvent::Opened { urls } = &event {
            for url in urls {
                if let Ok(path) = url.to_file_path() {
                    if is_braciere_path(&path) {
                        open_campaign_from_path(app_handle, &path);
                    }
                }
            }
            if let Some(main) = app_handle.get_webview_window("main") {
                focus_window(&main);
            }
        }
        let _ = (app_handle, event);
    });
}

// ---------------------------------------------------------------------------
// Test della logica pura
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::AtomicU64;

    fn temp_dir(tag: &str) -> PathBuf {
        static COUNTER: AtomicU64 = AtomicU64::new(0);
        let dir = std::env::temp_dir().join(format!(
            "braciere-test-{tag}-{}-{}",
            std::process::id(),
            COUNTER.fetch_add(1, Ordering::SeqCst)
        ));
        std::fs::create_dir_all(&dir).expect("crea cartella temporanea");
        dir
    }

    #[test]
    fn pannelli_staccabili_noti() {
        for panel in PANELS {
            assert!(panel_title(panel).starts_with("Braciere"));
            let (w, h) = panel_size(panel);
            assert!(w >= 500.0 && h >= 700.0);
        }
        assert!(PANELS.contains(&"mappa"));
        assert!(!PANELS.contains(&"archivio"));
    }

    #[test]
    fn autosave_scrive_sul_file_e_backup() {
        let dir = temp_dir("autosave-file");
        let backups = dir.join("backups");
        let file = dir.join("La Cripta.braciere");
        std::fs::write(&file, "vecchio").unwrap();
        let backup = autosave_file_to(&backups, &file, "nuovo", 123, 20).unwrap();
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "nuovo");
        assert_eq!(std::fs::read_to_string(&backup).unwrap(), "nuovo");
        // Estensione sbagliata: rifiutato, file intatto.
        let altro = dir.join("note.txt");
        std::fs::write(&altro, "x").unwrap();
        assert!(autosave_file_to(&backups, &altro, "y", 124, 20).is_err());
        assert_eq!(std::fs::read_to_string(&altro).unwrap(), "x");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn sanitize_stem_ripulisce_nomi() {
        assert_eq!(sanitize_stem("La Cripta"), "La Cripta");
        assert_eq!(sanitize_stem("../../etc/passwd"), "passwd");
        assert_eq!(sanitize_stem("C:\\campagne\\Mia: Campagna?"), "Mia_ Campagna");
        assert_eq!(sanitize_stem("   "), "Campagna");
        assert_eq!(sanitize_stem("..."), "Campagna");
        assert_eq!(sanitize_stem("L'Alba dei Re"), "L'Alba dei Re");
        assert!(sanitize_stem(&"a".repeat(200)).chars().count() <= 80);
    }

    #[test]
    fn nome_file_suggerito_sempre_braciere() {
        assert_eq!(
            suggested_campaign_filename("La Cripta"),
            "La Cripta.braciere"
        );
        assert_eq!(
            suggested_campaign_filename("La Cripta.braciere"),
            "La Cripta.braciere"
        );
        assert_eq!(
            suggested_campaign_filename("La Cripta.BRACIERE"),
            "La Cripta.braciere"
        );
        assert_eq!(suggested_campaign_filename(""), "Campagna.braciere");
        assert_eq!(
            suggested_campaign_filename("/tmp/evil/../Campagna"),
            "Campagna.braciere"
        );
    }

    #[test]
    fn estensione_forzata_e_riconosciuta() {
        assert!(is_braciere_path(Path::new("a.braciere")));
        assert!(is_braciere_path(Path::new("a.BRACIERE")));
        assert!(!is_braciere_path(Path::new("a.json")));
        assert_eq!(
            ensure_braciere_extension(Path::new("/tmp/campagna")),
            PathBuf::from("/tmp/campagna.braciere")
        );
        assert_eq!(
            ensure_braciere_extension(Path::new("/tmp/campagna.json")),
            PathBuf::from("/tmp/campagna.braciere")
        );
        assert_eq!(
            ensure_braciere_extension(Path::new("/tmp/campagna.braciere")),
            PathBuf::from("/tmp/campagna.braciere")
        );
    }

    #[test]
    fn lettura_campagna_valida_ed_errori_chiari() {
        let dir = temp_dir("read");
        let ok = dir.join("La Cripta.braciere");
        std::fs::write(&ok, "{\"nome\":\"La Cripta\"}").unwrap();
        let (name, contents) = read_campaign_file(&ok).unwrap();
        assert_eq!(name, "La Cripta");
        assert!(contents.contains("La Cripta"));

        // Estensione sbagliata, file assente, troppo grande, non UTF-8.
        assert!(read_campaign_file(&dir.join("x.json")).is_err());
        assert!(read_campaign_file(&dir.join("assente.braciere")).is_err());
        assert!(read_campaign_file_with_limit(&ok, 4).is_err());
        let bin = dir.join("bin.braciere");
        std::fs::write(&bin, [0xff, 0xfe, 0x00]).unwrap();
        assert!(read_campaign_file(&bin).is_err());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn scrittura_atomica_sovrascrive_senza_residui() {
        let dir = temp_dir("atomic");
        let path = dir.join("campagna.braciere");
        write_atomic(&path, b"uno").unwrap();
        write_atomic(&path, b"due").unwrap();
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "due");
        let leftovers: Vec<_> = std::fs::read_dir(&dir)
            .unwrap()
            .flatten()
            .filter(|e| e.file_name().to_string_lossy().contains(".tmp-"))
            .collect();
        assert!(leftovers.is_empty());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn backup_ruota_e_tiene_gli_ultimi() {
        let dir = temp_dir("backups");
        for i in 0..25 {
            autosave_to_dir(&dir, "La Cripta", &format!("v{i}"), 1_000 + i, 20).unwrap();
        }
        // Backup di un'altra campagna: non deve essere toccato.
        autosave_to_dir(&dir, "Altra", "x", 500, 20).unwrap();
        // File estraneo con prefisso simile: non è un backup valido.
        std::fs::write(dir.join("La Cripta-note.braciere"), "note").unwrap();

        let names: Vec<String> = std::fs::read_dir(&dir)
            .unwrap()
            .flatten()
            .map(|e| e.file_name().to_string_lossy().to_string())
            .collect();
        let cripta: Vec<&String> = names
            .iter()
            .filter(|n| backup_timestamp(n, "La Cripta").is_some())
            .collect();
        assert_eq!(cripta.len(), 20);
        assert!(names.iter().any(|n| n == "La Cripta-1024.braciere"));
        assert!(!names.iter().any(|n| n == "La Cripta-1000.braciere"));
        assert!(names.iter().any(|n| n == "Altra-500.braciere"));
        assert!(names.iter().any(|n| n == "La Cripta-note.braciere"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn backup_stesso_timestamp_non_sovrascrive() {
        let dir = temp_dir("backup-collision");
        let a = autosave_to_dir(&dir, "Campagna", "a", 42, 20).unwrap();
        let b = autosave_to_dir(&dir, "Campagna", "b", 42, 20).unwrap();
        assert_ne!(a, b);
        assert_eq!(std::fs::read_to_string(&a).unwrap(), "a");
        assert_eq!(std::fs::read_to_string(&b).unwrap(), "b");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn recenti_registro_dedupe_e_pulizia() {
        let dir = temp_dir("recents");
        let a = dir.join("A.braciere");
        let b = dir.join("B.braciere");
        std::fs::write(&a, "{}").unwrap();
        std::fs::write(&b, "{}").unwrap();
        touch_recent_in(&dir, &a).unwrap();
        touch_recent_in(&dir, &b).unwrap();
        touch_recent_in(&dir, &a).unwrap(); // di nuovo in cima, niente doppioni
        let recents = load_recents_from(&dir);
        assert_eq!(recents.len(), 2);
        assert_eq!(recents[0].name, "A");
        assert!(recents[0].modified > 0);

        // File sparito: escluso dalla pulizia.
        std::fs::remove_file(&b).unwrap();
        let cleaned = clean_recents(recents);
        assert_eq!(cleaned.len(), 1);
        assert_eq!(cleaned[0].name, "A");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn argomento_campagna_da_riga_di_comando() {
        let args = vec![
            "braciere".to_string(),
            "--opzione".to_string(),
            "/home/mauro/La Cripta.braciere".to_string(),
        ];
        assert_eq!(
            campaign_arg(&args),
            Some(PathBuf::from("/home/mauro/La Cripta.braciere"))
        );
        assert_eq!(campaign_arg(&["braciere".to_string()]), None);
        assert_eq!(
            campaign_arg(&["braciere".to_string(), "--opzione".to_string()]),
            None
        );
        assert_eq!(
            resolve_against(PathBuf::from("relativa.braciere"), Path::new("/tmp")),
            PathBuf::from("/tmp/relativa.braciere")
        );
    }
}
