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
//!   mostri|sessione|incantesimi|diario`), native e sincronizzate con la
//!   principale;
//! - il dialogo nativo "Salva con nome" per gli export del frontend e
//!   l'apertura dei link esterni nel browser di sistema;
//! - gli aggiornamenti da GitHub Releases (`update.rs`): controllo
//!   all'avvio e manuale, download dell'installer con progresso e
//!   apertura solo su richiesta esplicita dell'utente.

use std::collections::{HashMap, VecDeque};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::{Deserialize, Serialize};
use tauri::webview::{NewWindowFeatures, NewWindowResponse};
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

mod update;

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
/// Tetto per il valore inoltrato da `relay_storage` (stato DM con mappe
/// e ritratti in data URL può essere grande, ma non illimitato).
const MAX_RELAY_STORAGE_BYTES: usize = 60 * 1024 * 1024;
/// Tetto per messaggi BroadcastChannel/postMessage inoltrati.
const MAX_RELAY_MESSAGE_BYTES: usize = 1024 * 1024;
/// Chiavi localStorage che il ponte può inoltrare tra finestre. Tutto il
/// resto resta locale alla finestra che lo ha scritto.
const RELAY_STORAGE_KEYS: [&str; 11] = [
    "braciere-tavolo-v1",
    "braciere-vista-giocatori-v1",
    "braciere-vista-giocatori-richiesta-v1",
    "braciere-ui-v1",
    "braciere-campagna-path-v1",
    "braciere-campagne-recenti-v1",
    // Aspetto (3.0.0): senza queste chiavi le finestre staccate
    // restavano coi colori vecchi quando il DM cambiava
    // tema/accento/sfondo/OLED/densita/testo/skin nella principale.
    "braciere-tema-v1",
    "braciere-impostazioni-v1",
    "braciere-30-slice-b-v1",
    // Battito/stato della sessione giocatori (finestra DM): serve alle
    // finestre staccate (mappa/sessione/invito) per leggere codice e
    // collegati senza avviarne una seconda. Mai alla vista giocatori.
    "braciere-sessione-stato-v1",
    // Posizione/compressione del widget orologio (4.2): stessa UI tra
    // finestre principali/staccate, mai inviata alla vista giocatori.
    "braciere-orologio-ui-v1",
];
/// Uniche chiavi che possono raggiungere la finestra giocatori: snapshot
/// pubblicato dal DM, richiesta di sincronizzazione e aspetto
/// (tema/impostazioni: solo colori e interfaccia, nessun dato di gioco).
/// Mai lo stato DM completo (`braciere-tavolo-v1`), percorsi/recenti e
/// slice-B (`braciere-30-slice-b-v1`: contiene livelli/effetti del DM;
/// alla vista giocatori la skin arriva solo come sottoinsieme via
/// canale `braciere-aspetto`).
const PLAYER_VISIBLE_KEYS: [&str; 4] = [
    "braciere-vista-giocatori-v1",
    "braciere-vista-giocatori-richiesta-v1",
    "braciere-tema-v1",
    "braciere-impostazioni-v1",
];
/// Evento emesso verso il frontend quando l'app viene aperta con un file
/// `.braciere` (doppio clic). Payload: `{ name, contents }`.
const OPEN_CAMPAIGN_EVENT: &str = "braciere://open-campaign";
/// Canali BroadcastChannel che il ponte può inoltrare tra finestre.
/// `braciere-pannelli` trasporta lo stato DM completo tra principale e
/// pannelli staccati: non deve mai raggiungere la vista giocatori.
/// `braciere-giocatori` trasporta snapshot/richieste della vista
/// giocatori e può raggiungerla.
/// `braciere-aspetto` trasporta solo tema/accento/sfondo/skin (per
/// slice-B solo il sottoinsieme skin/a11y): può raggiungere il player.
const BROADCAST_CHANNELS: [&str; 4] = [
    "braciere-pannelli",
    "braciere-giocatori",
    "braciere-aspetto",
    // Invito/QR tra finestra principale e pannello invito (solo DM).
    "braciere-slice-g-invito",
];
/// Capability separata e minima della vista giocatori (sola lettura):
/// può solo ascoltare gli eventi Tauri che il guscio le invia. Niente
/// `core:default` (finestra/webview/app). I comandi custom del guscio
/// non passano dall'ACL dei plugin: `frontend_ready` e
/// `request_storage_sync` restano invocabili, e i comandi che mutano
/// stato sono comunque rifiutati da `ensure_can_mutate`. Registrata a
/// runtime in `setup` così resta in questo file (unico sorgente del
/// guscio) invece che in un secondo file capability.
const PLAYER_CAPABILITY: &str = r#"{
  "identifier": "player",
  "description": "Vista giocatori in sola lettura: solo ascolto eventi",
  "windows": ["player"],
  "permissions": ["core:event:allow-listen", "core:event:allow-unlisten"]
}"#;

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
    let watchedFrame = null;
    let injectTimer = null;
    let injectAttempts = 0;
    const stopInjectPolling = () => {
      if (injectTimer !== null) {
        clearInterval(injectTimer);
        injectTimer = null;
      }
    };
    // Polling limitato (~30 s): se l'iframe non carica mai il
    // frontend, non girare a vuoto per tutta la sessione. Un nuovo
    // caricamento dell'iframe lo riavvia dal gestore load.
    const startInjectPolling = () => {
      if (injectTimer !== null) return;
      injectAttempts = 0;
      injectTimer = setInterval(() => {
        if (++injectAttempts > 600) {
          stopInjectPolling();
          return;
        }
        injectBridge();
      }, 50);
    };
    const injectBridge = () => {
      const frame = document.querySelector("iframe");
      if (!frame || !frame.contentWindow || !frame.contentDocument) return;
      if (frame !== watchedFrame) {
        watchedFrame = frame;
        // Reiniezione a ogni ricaricamento dell'iframe (nuovo documento),
        // senza polling permanente: il timer si ferma alla prima
        // iniezione riuscita e riparte solo se serve.
        frame.addEventListener("load", () => {
          injectedDocument = null;
          injectBridge();
          if (!injectedDocument) startInjectPolling();
        });
      }
      const doc = frame.contentDocument;
      if (doc === injectedDocument) {
        stopInjectPolling();
        return;
      }
      // Solo sul documento vero del frontend, non su about:blank.
      if (!frame.contentWindow.location.pathname.endsWith("braciere.html")) return;
      try {
        const script = doc.createElement("script");
        script.textContent = __BRIDGE_SOURCE_JSON__;
        (doc.head || doc.documentElement).appendChild(script);
        if (frame.contentWindow.__braciereBridgeDocument === doc) {
          injectedDocument = doc;
          stopInjectPolling();
        }
      } catch (e) {}
    };
    startInjectPolling();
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
      // Listener mirati alla finestra corrente (non "Any"): ogni finestra
      // riceve solo gli eventi emessi verso la sua label. Tutti gli eventi
      // del guscio sono emessi con emit_to/main.emit, quindi arrivano.
      const currentLabel =
        (internals.metadata &&
          ((internals.metadata.currentWebview &&
            internals.metadata.currentWebview.label) ||
            (internals.metadata.currentWindow &&
              internals.metadata.currentWindow.label))) ||
        "main";
      const listen = (event, handler) =>
        invoke("plugin:event|listen", {
          event,
          target: { kind: "WebviewWindow", label: currentLabel },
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

  // Controllo aggiornamenti all'avvio (solo finestra principale, una
  // volta per sessione, con ritardo per non competere con l'avvio).
  // Il ponte NON mostra banner: espone l'esito al frontend, che decide
  // come presentarlo («È disponibile Braciere X.Y.Z» con note, oppure
  // errore discreto se offline). Contratto:
  // - window.__braciereUpdateCheck: Promise<UpdateInfo> (rigetta con
  //   il messaggio di errore in italiano);
  // - window.__braciereUpdateCheckResult: {ok:true, info} oppure
  //   {ok:false, error}, presente dopo la conclusione;
  // - evento window "braciere:update-check" con detail = result.
  // Il controllo manuale resta invoke("check_for_updates") e non è
  // soggetto alla guardia di sessione. Download/apertura installer:
  // invoke("download_update", {version, name, url, size}) con eventi
  // Tauri "braciere://update-progress", poi
  // invoke("open_downloaded_update", {path}) solo su clic esplicito.
  try {
    const labelInternals =
      window.__TAURI_INTERNALS__ ||
      (window.parent && window.parent.__TAURI_INTERNALS__);
    const windowLabel =
      (labelInternals &&
        labelInternals.metadata &&
        ((labelInternals.metadata.currentWebview &&
          labelInternals.metadata.currentWebview.label) ||
          (labelInternals.metadata.currentWindow &&
            labelInternals.metadata.currentWindow.label))) ||
      null;
    const isMainWindow = windowLabel
      ? windowLabel === "main"
      : location.hash !== "#player" &&
        !location.hash.startsWith("#panel=");
    if (isMainWindow && !window.__braciereUpdateCheck) {
      const errText = (err) =>
        err && err.message ? err.message : String(err || "errore sconosciuto");
      const publishResult = (result) => {
        window.__braciereUpdateCheckResult = result;
        try {
          sessionStorage.setItem(
            "braciere-update-check-v1",
            JSON.stringify(result)
          );
        } catch (e) {}
        try {
          window.dispatchEvent(
            new CustomEvent("braciere:update-check", { detail: result })
          );
        } catch (e) {}
      };
      let storedResult = null;
      try {
        const raw = sessionStorage.getItem("braciere-update-check-v1");
        if (raw) storedResult = JSON.parse(raw);
      } catch (e) {}
      if (storedResult && typeof storedResult.ok === "boolean") {
        window.__braciereUpdateCheckResult = storedResult;
        window.__braciereUpdateCheck = storedResult.ok
          ? Promise.resolve(storedResult.info)
          : Promise.reject(storedResult.error);
      } else {
        window.__braciereUpdateCheck = new Promise((resolve, reject) => {
          setTimeout(() => {
            const inv = invoke();
            if (!inv) {
              const error =
                "Controllo aggiornamenti non disponibile: ponte nativo assente.";
              publishResult({ ok: false, error });
              reject(error);
              return;
            }
            inv("check_for_updates").then(
              (info) => {
                publishResult({ ok: true, info });
                resolve(info);
              },
              (err) => {
                const error = errText(err);
                publishResult({ ok: false, error });
                reject(error);
              }
            );
          }, 4000);
        });
      }
      // Nessuna unhandled rejection se il frontend osserva più tardi:
      // la promise resta comunque rigettata per chi la attende.
      window.__braciereUpdateCheck.catch(() => {});
    }
  } catch (e) {}

  // Ponte di sincronizzazione DM -> vista giocatori. Le webview native
  // non si scambiano in modo affidabile eventi `storage` e
  // BroadcastChannel, quindi il guscio inoltra le scritture localStorage
  // della finestra DM alla finestra player tramite eventi Tauri.
  const isPlayerWindow =
    location.hash === "#player" ||
    new URLSearchParams(location.search).get("player") === "1";
  // Stessa allowlist lato Rust: le altre chiavi restano locali.
  const RELAY_KEYS = new Set([
    "braciere-tavolo-v1",
    "braciere-vista-giocatori-v1",
    "braciere-vista-giocatori-richiesta-v1",
    "braciere-ui-v1",
    "braciere-campagna-path-v1",
    "braciere-campagne-recenti-v1",
    // Aspetto: tema/accento/sfondo/OLED/densita/testo/skin devono
    // aggiornare in tempo reale finestre staccate e vista giocatori.
    "braciere-tema-v1",
    "braciere-impostazioni-v1",
    "braciere-30-slice-b-v1",
    // Stato/battito sessione per le finestre staccate (mai al player).
    "braciere-sessione-stato-v1",
    // Posizione/compressione del widget orologio tra finestre DM.
    "braciere-orologio-ui-v1",
  ]);
  // Errori di sincronizzazione mai silenziosi, ma una volta sola per
  // finestra: il canale di riserva (storage condiviso/polling) resta
  // attivo e le finestre si riallineano comunque.
  let relayErrorWarned = false;
  function showRelayError(detail) {
    if (relayErrorWarned) return;
    relayErrorWarned = true;
    try {
      showError(
        "Sincronizzazione diretta tra finestre non riuscita (" + detail +
          "): uso il canale di riserva, le finestre restano allineate."
      );
    } catch (e) {}
  }
  // Coalescing del relay storage: durante trascinamenti e digitazione il
  // frontend scrive lo stato molte volte al secondo; si inoltra al più
  // una volta ogni 180 ms per chiave, sempre con l'ultimo valore
  // (trailing), e i valori identici all'ultimo inviato non si reinviano.
  // La ripubblicazione su richiesta (nuova finestra) forza l'invio.
  const RELAY_COALESCE_MS = 180;
  const relayPending = new Map();
  const relayTimers = new Map();
  const relayLastSent = new Map();
  const flushRelay = (key) => {
    const timer = relayTimers.get(key);
    if (timer !== undefined) {
      clearTimeout(timer);
      relayTimers.delete(key);
    }
    if (!relayPending.has(key)) return;
    const pending = relayPending.get(key);
    relayPending.delete(key);
    if (
      !pending.force &&
      relayLastSent.has(key) &&
      relayLastSent.get(key) === pending.value
    ) {
      return;
    }
    if (!invoke()) return;
    // Segna come inviato solo a successo: prima il valore veniva
    // marcato subito e, se l'invoke falliva, le altre finestre
    // restavano indietro finché il valore non cambiava di nuovo.
    invoke()("relay_storage", { key, value: pending.value }).then(
      () => relayLastSent.set(key, pending.value),
      (err) => {
        showRelayError(errorText(err));
        // Un solo ritentativo ritardato, se nel frattempo non è
        // arrivato un valore più recente per la stessa chiave.
        if (!pending.retried && !relayPending.has(key)) {
          relayPending.set(key, {
            value: pending.value,
            force: true,
            retried: true,
          });
          relayTimers.set(
            key,
            setTimeout(() => flushRelay(key), 1000)
          );
        }
      }
    );
  };
  const flushAllRelays = () => {
    Array.from(relayPending.keys()).forEach(flushRelay);
  };
  window.addEventListener("pagehide", flushAllRelays);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushAllRelays();
  });
  const relayEntry = (key, value, force) => {
    // La vista giocatori è in sola lettura: il guscio rifiuta i relay
    // dalla finestra player, quindi non li tentiamo nemmeno. Per chiedere
    // uno snapshot fresco usa request_storage_sync.
    if (isPlayerWindow || !RELAY_KEYS.has(key)) return;
    const previous = relayPending.get(key);
    relayPending.set(key, {
      value,
      force: !!(force || (previous && previous.force)),
    });
    if (!relayTimers.has(key)) {
      relayTimers.set(
        key,
        setTimeout(() => flushRelay(key), RELAY_COALESCE_MS)
      );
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
          if (!isPlayerWindow && invoke()) {
            try {
              const serialized = JSON.stringify(data);
              // Tetto del guscio: 1 MB. Oltre, il relay diretto viene
              // rifiutato: avvisa una volta e lascia lavorare il canale
              // di riserva (relay storage dello snapshot/stato).
              if (serialized.length > 1024 * 1024) {
                showRelayError("messaggio troppo grande");
                return;
              }
              invoke()("relay_broadcast", {
                channel: channel.name,
                data: serialized,
              }).catch((err) => showRelayError(errorText(err)));
            } catch (e) {
              showRelayError("messaggio non serializzabile");
            }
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
  // Primo poll: inizializza solo la cache, senza ripubblicare tutto lo
  // stato preesistente alle altre finestre. La ripubblicazione completa
  // avviene su richiesta esplicita (storage-request).
  let firstPoll = true;
  // Ripubblicazione su richiesta: il prossimo poll forza l'invio anche
  // di valori identici all'ultimo relay (nuova finestra da allineare).
  let forceNextPoll = false;
  const pollStorage = () => {
    const force = forceNextPoll;
    forceNextPoll = false;
    try {
      const seen = new Set();
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key || !RELAY_KEYS.has(key)) continue;
        seen.add(key);
        const value = localStorage.getItem(key);
        if (relayCache.get(key) !== value) {
          relayCache.set(key, value);
          if (!firstPoll) relayEntry(key, value, force);
        } else if (force && !firstPoll) {
          relayEntry(key, value, true);
        }
      }
      firstPoll = false;
      relayCache.forEach((_, key) => {
        if (!seen.has(key)) {
          relayCache.delete(key);
          relayEntry(key, null, force);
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
    if (!key || !RELAY_KEYS.has(key)) return;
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
        const isPanelWindow = /panel[=/]/.test(location.hash + location.search);
        if ((isPlayerWindow || isPanelWindow) && invoke()) {
          invoke()("request_storage_sync").catch(() => {});
          setTimeout(() => invoke()("request_storage_sync").catch(() => {}), 1200);
        }
      })
      .catch(() => {});
    const isPanelWindow2 = /panel[=/]/.test(location.hash + location.search);
    if (!isPlayerWindow && !isPanelWindow2) {
      listen("braciere://storage-request", () => {
        // Ripubblica tutto lo stato corrente alla finestra che lo chiede
        // (il guscio filtra: al player arriva solo lo snapshot). Forza
        // l'invio bypassando dedupe/coalescing lato ponte e guscio.
        relayCache.clear();
        relayLastSent.clear();
        firstPoll = false;
        forceNextPoll = true;
        pollStorage();
        flushAllRelays();
      }).catch(() => {});
    }
  });
  setInterval(pollStorage, 600);

  // Finestra giocatori: nella webview nativa `window.open` restituisce
  // null anche quando il guscio crea davvero la finestra, e il frontend
  // può interpretarlo come "finestra chiusa" e smettere di pubblicare lo
  // snapshot. Si restituisce quindi un oggetto finestra fittizio che
  // inoltra focus/close/postMessage al guscio nativo.
  // Errore apertura finestra: mai in silenzio. Banner visibile in UI
  // con la causa restituita dal guscio nativo.
  const errorText = (err) =>
    err && err.message ? err.message : String(err || "errore sconosciuto");
  const showError = (msg) => {
    try {
      console.error("Braciere:", msg);
      const show = () => {
        if (!document.body) { setTimeout(show, 100); return; }
        let banner = document.getElementById("braciere-window-error");
        if (!banner) {
          banner = document.createElement("div");
          banner.id = "braciere-window-error";
          banner.setAttribute("role", "alert");
          banner.style.cssText =
            "position:fixed;left:50%;bottom:18px;transform:translateX(-50%);" +
            "z-index:2147483647;max-width:min(92vw,640px);padding:12px 16px;" +
            "border-radius:10px;background:#5b1a12;color:#ffe9e2;" +
            "border:1px solid #ff9d7a;font:14px/1.45 system-ui,sans-serif;" +
            "box-shadow:0 8px 30px rgba(0,0,0,.45);cursor:pointer";
          banner.title = "Tocca per chiudere";
          banner.addEventListener("click", () => banner.remove());
          document.body.appendChild(banner);
        }
        banner.textContent = msg + " (tocca per chiudere)";
        clearTimeout(banner.__braciereTimer);
        banner.__braciereTimer = setTimeout(() => banner.remove(), 12000);
      };
      show();
    } catch (e) {}
  };
  const showWindowError = (what, err) =>
    showError("Impossibile aprire " + what + ": " + errorText(err));
  const openWindowCommand = (cmd, args, what) => {
    if (!invoke()) {
      showWindowError(what, "ponte nativo non disponibile");
      return;
    }
    // Se l'apertura nativa impiega più di ~4 s (primo avvio webview su
    // Windows/Mac), dillo: un click senza alcun riscontro sembra un
    // pulsante rotto. Il banner sparisce appena il guscio risponde.
    let progressBanner = null;
    const progressTimer = setTimeout(() => {
      const show = () => {
        if (!document.body) return;
        progressBanner = document.createElement("div");
        progressBanner.id = "braciere-window-progress";
        progressBanner.setAttribute("role", "status");
        progressBanner.style.cssText =
          "position:fixed;left:50%;bottom:18px;transform:translateX(-50%);" +
          "z-index:2147483647;max-width:min(92vw,640px);padding:12px 16px;" +
          "border-radius:10px;background:#2b1d10;color:#ffe9c9;" +
          "border:1px solid #c98a3d;font:14px/1.45 system-ui,sans-serif;" +
          "box-shadow:0 8px 30px rgba(0,0,0,.45)";
        progressBanner.textContent =
          "Apertura di " + what + " in corso…";
        document.body.appendChild(progressBanner);
      };
      show();
    }, 4000);
    const settle = () => {
      clearTimeout(progressTimer);
      if (progressBanner) progressBanner.remove();
    };
    invoke()(cmd, args).then(settle, (err) => {
      settle();
      showWindowError(what, err);
    });
  };
  // Finestre fittizie vive, per aggiornarne `closed` quando la
  // finestra nativa viene chiusa a mano (evento del guscio): senza,
  // il frontend crede la vista giocatori ancora aperta per sempre.
  const fakeWindows = new Set();
  const fakeWindow = (label) => {
    const fake = {
    closed: false,
    __braciereLabel: label === "player" ? "player" : label === "main" ? "main" : "panel-" + label,
    name:
      label === "player"
        ? "braciere-player"
        : label === "main"
          ? "braciere-main"
          : "braciere-panel-" + label,
    location: {
      href:
        location.origin +
        (label === "player"
          ? "/#player"
          : label === "main"
            ? "/"
            : "/#panel=" + label),
    },
    focus() {
      // "main" è l'opener fittizio della vista giocatori: focus/close
      // non devono invocare comandi pannello (prima: open_panel_window
      // con panel "main", rifiutato con banner nella vista giocatori).
      if (label === "main" || !invoke()) return;
      // focus su una finestra chiusa a mano la riapre (comando nativo).
      this.closed = false;
      if (label === "player")
        openWindowCommand("open_player_window", undefined, "la vista giocatori");
      else
        openWindowCommand("open_panel_window", { panel: label }, "la finestra " + label);
    },
    close() {
      if (label === "main") return;
      this.closed = true;
      if (!invoke()) return;
      if (label === "player") invoke()("close_player_window").catch(() => {});
      else invoke()("close_panel_window", { panel: label }).catch(() => {});
    },
    postMessage(data) {
      if (!invoke()) return;
      try {
        if (label === "main") {
          // Dalla vista giocatori verso il DM: solo richiesta di
          // snapshot, tramite il comando dedicato in sola lettura.
          if (data && data.type === "request-snapshot") {
            invoke()("request_storage_sync").catch(() => {});
          }
          return;
        }
        if (isPlayerWindow) return;
        // Messaggio mirato alla finestra destinataria: lo snapshot va
        // solo al player, lo stato DM mai in broadcast al player.
        invoke()("relay_window_message", {
          data: JSON.stringify(data),
          target: label === "player" ? "player" : "panel-" + label,
        }).catch((err) => showRelayError(errorText(err)));
      } catch (e) {}
    },
    addEventListener() {},
    removeEventListener() {},
    };
    fakeWindows.add(fake);
    // Ogni click crea una fittizia nuova: pota le chiuse più vecchie
    // così l'insieme non cresce per tutta la sessione.
    if (fakeWindows.size > 32) {
      for (const old of fakeWindows) {
        if (fakeWindows.size <= 32) break;
        if (old !== fake && old.closed) fakeWindows.delete(old);
      }
    }
    return fake;
  };
  whenTauriListen((listen) => {
    listen("braciere://window-closed", (event) => {
      const closedLabel = event.payload && event.payload.label;
      fakeWindows.forEach((fake) => {
        if (fake.__braciereLabel === closedLabel) fake.closed = true;
      });
    }).catch(() => {});
  });
  if (!isPlayerWindow) {
    const originalOpen = window.open.bind(window);
    window.open = (url, name, features) => {
      const target = String(url || "");
      // Solo destinazioni interne all'app: un URL esterno che contiene
      // "#player" o "#panel=…" (es. un link nelle note) deve aprirsi
      // nel browser, non trasformarsi in una finestra di Braciere.
      let internal = target === "" || target === "about:blank";
      let hash = "";
      try {
        const parsed = new URL(target || "about:blank", location.href);
        internal =
          internal ||
          (parsed.origin === location.origin &&
            (/^\/$/.test(parsed.pathname) ||
              /(^|\/)(index|braciere)\.html$/.test(parsed.pathname)));
        hash = parsed.hash;
      } catch (e) {}
      if (internal && (hash === "#player" || name === "braciere-player")) {
        openWindowCommand("open_player_window", undefined, "la vista giocatori");
        return fakeWindow("player");
      }
      const panelMatch = internal
        ? hash.match(
            /^#panel=(mappa|schede|mostri|dadi|iniziativa|sessione|incantesimi|diario|guida|invito|orologio)$/
          ) ||
          String(name || "").match(
            /^braciere-panel-(mappa|schede|mostri|dadi|iniziativa|sessione|incantesimi|diario|guida|invito|orologio)$/
          )
        : null;
      if (panelMatch) {
        openWindowCommand(
          "open_panel_window",
          { panel: panelMatch[1] },
          "la finestra " + panelMatch[1]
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
        setTimeout(() => {
          // window.open è intercettato dal ponte: apre la finestra
          // nativa e mostra un banner se il guscio rifiuta/fallisce.
          window.open("#player", "braciere-player");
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
          // Stesso tetto del guscio (100 MB), controllato PRIMA della
          // codifica base64: oltre, la stringa in memoria e nel canale
          // IPC crescerebbe senza limite per un export comunque rifiutato.
          if (buffer.byteLength > 100 * 1024 * 1024) {
            showError("Export troppo grande (massimo 100 MB).");
            return;
          }
          await invoke()("save_file", {
            name,
            contentsBase64: toBase64(buffer),
          });
        } catch (error) {
          showError(
            "Salvataggio export non riuscito: " + errorText(error)
          );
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
          showError(
            "Apertura link esterno non riuscita: " + errorText(error)
          );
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
    // Default per robustezza: un registro scritto da una versione più
    // vecchia (o ritoccato a mano) senza qualche campo non deve essere
    // dichiarato corrotto e perdere tutti i recenti.
    #[serde(default)]
    name: String,
    path: String,
    /// Ultima modifica del file, in millisecondi dall'epoch Unix.
    #[serde(default)]
    modified: i64,
}

#[derive(Clone, Serialize)]
struct OpenCampaignEvent {
    name: String,
    contents: String,
}

/// Massimo di campagne accodate in attesa del frontend: ogni evento
/// porta l'intero contenuto del file (fino a 50 MB), una raffica di
/// doppi clic prima che la finestra sia pronta non deve saturare la RAM.
const MAX_PENDING_CAMPAIGNS: usize = 8;

/// Campagne aperte da doppio clic in attesa che il frontend sia pronto.
#[derive(Default)]
struct PendingCampaigns {
    queue: Mutex<VecDeque<OpenCampaignEvent>>,
    main_ready: AtomicBool,
}

impl PendingCampaigns {
    /// Accoda; oltre il tetto scarta la più vecchia (l'ultima aperta è
    /// quella che l'utente si aspetta di vedere). Restituisce `true`
    /// se qualcosa è stato scartato.
    fn enqueue(&self, event: OpenCampaignEvent) -> bool {
        let Ok(mut queue) = self.queue.lock() else {
            return false;
        };
        let mut dropped = false;
        while queue.len() >= MAX_PENDING_CAMPAIGNS {
            queue.pop_front();
            dropped = true;
        }
        queue.push_back(event);
        dropped
    }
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
    let trimmed = cleaned.trim().trim_matches(['.', '_', '-']).trim();
    // Tetto in caratteri E in byte: 80 caratteri multibyte (emoji, CJK)
    // supererebbero il limite di 255 byte del nome file una volta
    // aggiunti timestamp di backup ed estensione.
    let truncated = truncate_chars_bytes(trimmed, 80, 120);
    let truncated = truncated
        .trim()
        .trim_end_matches(['.', '_', '-'])
        .trim()
        .to_string();
    if truncated.is_empty() {
        "Campagna".to_string()
    } else if is_windows_reserved_stem(&truncated) {
        // «CON.braciere» non è creabile su Windows anche con estensione.
        format!("_{truncated}")
    } else {
        truncated
    }
}

/// Tronca a un massimo di caratteri e di byte UTF-8, senza spezzare
/// un carattere multibyte.
fn truncate_chars_bytes(text: &str, max_chars: usize, max_bytes: usize) -> String {
    let mut out = String::new();
    for c in text.chars().take(max_chars) {
        if out.len() + c.len_utf8() > max_bytes {
            break;
        }
        out.push(c);
    }
    out
}

/// Nome file suggerito per il dialogo di salvataggio, sempre `.braciere`.
fn suggested_campaign_filename(suggested: &str) -> String {
    let last = suggested.rsplit(['/', '\\']).next().unwrap_or(suggested);
    let stem = if last.to_lowercase().ends_with(&format!(".{CAMPAIGN_EXT}")) {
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

/// Percorso finale di un salvataggio con dialogo. Se forzare
/// l'estensione cambia il percorso (l'utente ha scritto `nome.json` e
/// il file diventa `nome.braciere`) e quel file esiste già, il dialogo
/// NON ne ha confermato la sovrascrittura: rifiuta invece di
/// sovrascrivere in silenzio un'altra campagna.
fn resolve_save_campaign_path(chosen: &Path) -> Result<PathBuf, String> {
    let path = ensure_braciere_extension(chosen);
    if path != chosen && path.exists() {
        return Err(format!(
            "«{}» esiste già: selezionalo direttamente nel dialogo per confermare la sovrascrittura.",
            path.display()
        ));
    }
    Ok(path)
}

/// La vista giocatori è in sola lettura: solo finestra principale e
/// pannelli staccati possono invocare comandi che modificano file,
/// finestre o stato delle altre finestre.
fn label_can_mutate(label: &str) -> bool {
    label == "main"
        || label
            .strip_prefix("panel-")
            .map(|panel| PANELS.contains(&panel))
            .unwrap_or(false)
}

fn ensure_can_mutate(window: &WebviewWindow, azione: &str) -> Result<(), String> {
    if label_can_mutate(window.label()) {
        Ok(())
    } else {
        Err(format!(
            "La vista giocatori è in sola lettura: {azione} non è consentito da questa finestra."
        ))
    }
}

fn relay_key_allowed(key: &str) -> bool {
    RELAY_STORAGE_KEYS.contains(&key)
}

/// Una chiave può essere inoltrata a `target_label`? Al player solo
/// snapshot/richiesta vista giocatori, mai lo stato DM completo.
fn relay_key_visible_to(key: &str, target_label: &str) -> bool {
    relay_key_allowed(key) && (target_label != "player" || PLAYER_VISIBLE_KEYS.contains(&key))
}

fn broadcast_channel_allowed(channel: &str) -> bool {
    BROADCAST_CHANNELS.contains(&channel)
}

/// Un messaggio BroadcastChannel può raggiungere `target_label`?
/// `braciere-pannelli` (stato DM completo) mai alla vista giocatori.
fn broadcast_visible_to(channel: &str, target_label: &str) -> bool {
    // Canali con stato DM completo: mai alla vista giocatori.
    let dm_only =
        channel == "braciere-pannelli" || channel == "braciere-slice-g-invito";
    broadcast_channel_allowed(channel) && (!dm_only || target_label != "player")
}

/// Destinatari validi per `relay_window_message` mirato.
fn valid_message_target(target: &str) -> bool {
    target == "main"
        || target == "player"
        || target
            .strip_prefix("panel-")
            .map(|panel| PANELS.contains(&panel))
            .unwrap_or(false)
}

/// Hash FNV-1a 64 bit: stabile tra chiamate (a differenza di
/// `DefaultHasher`, con chiavi casuali), sufficiente per la dedupe.
fn fnv1a64(bytes: &[u8]) -> u64 {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for byte in bytes {
        hash ^= u64::from(*byte);
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
    hash
}

/// Dedupe dei relay storage lato guscio: stesso mittente, stessa chiave,
/// stesso valore (lunghezza + hash) già inoltrato = niente da rifare.
/// `clear` (richiesta di ripubblicazione da una nuova finestra) azzera
/// la memoria così lo stato corrente viene reinviato per intero.
#[derive(Default)]
struct RelayDedupe {
    seen: HashMap<(String, String), (usize, u64)>,
}

impl RelayDedupe {
    /// `true` se il valore va inoltrato (nuovo o cambiato).
    fn should_relay(&mut self, sender: &str, key: &str, value: &Option<String>) -> bool {
        let fingerprint = match value {
            Some(value) => (value.len(), fnv1a64(value.as_bytes())),
            None => (0, 0),
        };
        let slot = (sender.to_string(), key.to_string());
        if self.seen.get(&slot) == Some(&fingerprint) {
            false
        } else {
            self.seen.insert(slot, fingerprint);
            true
        }
    }

    fn clear(&mut self) {
        self.seen.clear();
    }
}

static RELAY_DEDUPE: Mutex<Option<RelayDedupe>> = Mutex::new(None);

fn relay_dedupe_should_relay(sender: &str, key: &str, value: &Option<String>) -> bool {
    let mut guard = RELAY_DEDUPE
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    guard
        .get_or_insert_with(RelayDedupe::default)
        .should_relay(sender, key, value)
}

fn relay_dedupe_clear() {
    let mut guard = RELAY_DEDUPE
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    if let Some(dedupe) = guard.as_mut() {
        dedupe.clear();
    }
}

/// Intervallo minimo tra due `request_storage_sync` della stessa
/// finestra: l'apertura ne manda due a ~1,2 s di distanza (entrambe
/// passano), un loop impazzito viene tagliato.
const SYNC_REQUEST_MIN_INTERVAL_MS: u64 = 800;

fn sync_request_allowed(last_ms: Option<u64>, now_ms: u64) -> bool {
    match last_ms {
        None => true,
        Some(last) => now_ms.saturating_sub(last) >= SYNC_REQUEST_MIN_INTERVAL_MS,
    }
}

/// Valida un URL esterno: solo http/https/mailto, schema senza riguardo
/// a maiuscole/minuscole, niente spazi o caratteri di controllo.
fn validate_external_url(url: &str) -> Result<String, String> {
    let trimmed = url.trim();
    if trimmed.is_empty() || trimmed.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return Err("Link esterno non valido.".to_string());
    }
    let lower = trimmed.to_ascii_lowercase();
    let ok = (lower.starts_with("https://") && trimmed.len() > "https://".len())
        || (lower.starts_with("http://") && trimmed.len() > "http://".len())
        || (lower.starts_with("mailto:") && trimmed.len() > "mailto:".len());
    if ok {
        Ok(trimmed.to_string())
    } else {
        Err("Solo link http, https o mailto possono essere aperti.".to_string())
    }
}

#[derive(Debug, PartialEq, Eq)]
enum NavigationDecision {
    /// Origine dell'app: resta nella webview.
    Allow,
    /// Link esterno: browser di sistema, mai nella webview.
    External,
    Deny,
}

/// Decisione di navigazione per le webview: solo origini dell'app
/// (schema `tauri`, host `tauri.localhost` su Windows) restano dentro;
/// http/https/mailto escono nel browser. `localhost` NON è un'origine
/// dell'app (nessun devUrl configurato): lasciarlo dentro inietterebbe
/// il ponte nativo — con accesso ai comandi che scrivono file — in
/// qualunque pagina servita da un server locale.
fn navigation_decision(scheme: &str, host: Option<&str>) -> NavigationDecision {
    let scheme = scheme.to_ascii_lowercase();
    match scheme.as_str() {
        "tauri" | "asset" | "about" => NavigationDecision::Allow,
        "http" | "https" => {
            let host = host.unwrap_or("").to_ascii_lowercase();
            if host == "tauri.localhost" {
                NavigationDecision::Allow
            } else {
                NavigationDecision::External
            }
        }
        "mailto" => NavigationDecision::External,
        _ => NavigationDecision::Deny,
    }
}

/// Nomi riservati Windows (device names): un file `CON.txt` non è
/// creabile su Windows anche con estensione.
fn is_windows_reserved_stem(stem: &str) -> bool {
    let upper = stem.trim().to_ascii_uppercase();
    if matches!(upper.as_str(), "CON" | "PRN" | "AUX" | "NUL") {
        return true;
    }
    // COM1-9/LPT1-9, incluse le varianti con cifre in apice (COM¹…),
    // che Windows tratta come gli stessi device.
    let mut chars = upper.chars();
    let prefix: String = chars.by_ref().take(3).collect();
    if prefix != "COM" && prefix != "LPT" {
        return false;
    }
    let rest: String = chars.collect();
    rest.chars().count() == 1
        && rest
            .chars()
            .all(|c| ('1'..='9').contains(&c) || matches!(c, '¹' | '²' | '³'))
}

/// Ripulisce il nome suggerito per un export: via componenti di percorso,
/// caratteri vietati su Windows (`<>:"|?*` e controlli), punti/spazi
/// finali (Windows li tronca in silenzio) e nomi riservati.
fn sanitize_export_name(raw: &str) -> String {
    let last = raw.rsplit(['/', '\\']).next().unwrap_or(raw);
    let mut cleaned: String = last
        .chars()
        .map(|c| {
            if c.is_control() || matches!(c, '<' | '>' | ':' | '"' | '|' | '?' | '*') {
                '_'
            } else {
                c
            }
        })
        .collect();
    while cleaned.ends_with(['.', ' ']) {
        cleaned.pop();
    }
    // Niente punti/spazi iniziali: su Linux/macOS sarebbe un file
    // nascosto, nel dialogo di salvataggio quasi invisibile.
    let cleaned = cleaned.trim_start_matches(['.', ' ']).to_string();
    if cleaned.is_empty() {
        return "braciere-export".to_string();
    }
    let stem = cleaned.split('.').next().unwrap_or("");
    let cleaned = if is_windows_reserved_stem(stem) {
        format!("_{cleaned}")
    } else {
        cleaned
    };
    // Tetto in byte, non in caratteri: il limite del nome file è
    // 255 byte e i caratteri multibyte lo supererebbero in silenzio.
    if cleaned.len() <= 180 {
        return cleaned;
    }
    let (stem, ext) = match cleaned.rsplit_once('.') {
        Some((stem, ext)) if !ext.is_empty() && ext.len() <= 16 => {
            (stem.to_string(), format!(".{ext}"))
        }
        _ => (cleaned.clone(), String::new()),
    };
    let keep = 180usize.saturating_sub(ext.len());
    let mut truncated = truncate_chars_bytes(&stem, usize::MAX, keep);
    while truncated.ends_with(['.', ' ']) {
        truncated.pop();
    }
    if truncated.is_empty() {
        "braciere-export".to_string()
    } else {
        format!("{truncated}{ext}")
    }
}

/// Controllo dimensione base64 PRIMA della decodifica: evita di allocare
/// centinaia di MB per un export che verrà comunque rifiutato.
fn check_base64_size(encoded_len: usize) -> Result<(), String> {
    let max_encoded = (MAX_EXPORT_BYTES / 3 + 2) * 4;
    if encoded_len > max_encoded {
        return Err(format!(
            "Export troppo grande (massimo {} MB).",
            MAX_EXPORT_BYTES / (1024 * 1024)
        ));
    }
    Ok(())
}

fn check_contents_size(contents: &str) -> Result<(), String> {
    // Una campagna vuota non è mai un salvataggio legittimo: se il
    // frontend la produce per un bug, rifiutare protegge il file
    // esistente dalla sovrascrittura con il nulla.
    if contents.trim().is_empty() {
        return Err(
            "La campagna è vuota: salvataggio rifiutato per non perdere i dati.".to_string(),
        );
    }
    if contents.len() as u64 > MAX_CAMPAIGN_BYTES {
        return Err(format!(
            "La campagna è troppo grande ({} MB, massimo {} MB).",
            contents.len() / (1024 * 1024),
            MAX_CAMPAIGN_BYTES / (1024 * 1024)
        ));
    }
    Ok(())
}

/// Contatore per nomi temporanei unici anche tra scritture nello stesso
/// millisecondo dallo stesso processo (autosave concorrenti).
static TMP_COUNTER: AtomicU64 = AtomicU64::new(0);

fn unique_tmp_path(path: &Path) -> PathBuf {
    let file_name = path
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| "campagna.braciere".to_string());
    path.with_file_name(format!(
        ".{file_name}.tmp-{}-{}-{}",
        std::process::id(),
        now_millis(),
        TMP_COUNTER.fetch_add(1, Ordering::SeqCst)
    ))
}

/// Destinazione reale di una scrittura: se `path` è un link simbolico
/// si scrive sul file puntato, non si sostituisce il link con un file
/// vero (il rename lo distruggerebbe in silenzio, lasciando intatto —
/// e indietro — il file che l'utente credeva di aggiornare, es. in una
/// cartella sincronizzata). Un link penzolante viene seguito fino alla
/// destinazione, che verrà creata.
fn resolve_write_target(path: &Path) -> PathBuf {
    let Ok(meta) = std::fs::symlink_metadata(path) else {
        return path.to_path_buf();
    };
    if !meta.file_type().is_symlink() {
        return path.to_path_buf();
    }
    if let Ok(canon) = std::fs::canonicalize(path) {
        return canon;
    }
    match std::fs::read_link(path) {
        Ok(target) if target.is_absolute() => target,
        Ok(target) => path.parent().map(|dir| dir.join(&target)).unwrap_or(target),
        Err(_) => path.to_path_buf(),
    }
}

/// Errori di rename che vale la pena ritentare (file tenuto occupato
/// per qualche millisecondo da antivirus/indicizzazione su Windows).
/// Gli altri (permessi, destinazione è una cartella…) sono definitivi:
/// ritentarli ritarda solo l'errore all'utente di quasi un secondo.
fn rename_error_is_transient(error: &std::io::Error) -> bool {
    use std::io::ErrorKind;
    matches!(
        error.kind(),
        ErrorKind::PermissionDenied
            | ErrorKind::AlreadyExists
            | ErrorKind::Interrupted
            | ErrorKind::WouldBlock
            | ErrorKind::ResourceBusy
    )
}

/// Scrittura atomica: file temporaneo unico nella stessa cartella,
/// `sync_all` prima del rename, rename con brevi retry (su Windows un
/// antivirus o l'indicizzazione possono tenere il file occupato per
/// qualche millisecondo). Un crash a metà scrittura non lascia mai un
/// file campagna troncato e non restano residui `.tmp-`. Segue i link
/// simbolici e conserva i permessi Unix del file sostituito.
fn write_atomic(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let resolved = resolve_write_target(path);
    let path = resolved.as_path();
    let dir = path.parent().filter(|d| !d.as_os_str().is_empty());
    if let Some(dir) = dir {
        std::fs::create_dir_all(dir)
            .map_err(|e| format!("Impossibile creare la cartella {}: {e}", dir.display()))?;
    }
    let mut tmp = unique_tmp_path(path);
    let mut file = None;
    for _ in 0..16 {
        match std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&tmp)
        {
            Ok(f) => {
                file = Some(f);
                break;
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {
                tmp = unique_tmp_path(path);
            }
            Err(e) => {
                return Err(format!("Impossibile scrivere {}: {e}", path.display()));
            }
        }
    }
    let Some(mut file) = file else {
        return Err(format!(
            "Impossibile scrivere {}: nome temporaneo non disponibile.",
            path.display()
        ));
    };
    // Conserva i permessi del file sostituito: il rename rimpiazza
    // l'inode, senza questo passaggio un file 0600 tornerebbe 0644.
    #[cfg(unix)]
    if let Ok(meta) = std::fs::metadata(path) {
        use std::os::unix::fs::PermissionsExt;
        let _ = file.set_permissions(std::fs::Permissions::from_mode(meta.permissions().mode()));
    }
    let write_result = file
        .write_all(bytes)
        .and_then(|_| file.sync_all())
        .map_err(|e| format!("Impossibile scrivere {}: {e}", path.display()));
    drop(file);
    if let Err(e) = write_result {
        let _ = std::fs::remove_file(&tmp);
        return Err(e);
    }
    let mut last_error = None;
    for attempt in 0..12 {
        match std::fs::rename(&tmp, path) {
            Ok(()) => {
                #[cfg(unix)]
                if let Some(dir) = dir {
                    if let Ok(dir_file) = std::fs::File::open(dir) {
                        let _ = dir_file.sync_all();
                    }
                }
                return Ok(());
            }
            Err(e) => {
                let transient = rename_error_is_transient(&e);
                last_error = Some(e);
                if !transient {
                    break;
                }
                if attempt < 11 {
                    std::thread::sleep(std::time::Duration::from_millis(15 * (attempt as u64 + 1)));
                }
            }
        }
    }
    let _ = std::fs::remove_file(&tmp);
    Err(format!(
        "Impossibile scrivere {}: {}",
        path.display(),
        last_error
            .map(|e| e.to_string())
            .unwrap_or_else(|| "errore sconosciuto".to_string())
    ))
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
    // Lettura limitata a max+1 byte: anche se il file cresce tra il
    // controllo metadata e la lettura, non si carica tutto in memoria.
    let mut file = std::fs::File::open(path)
        .map_err(|e| format!("Impossibile leggere {}: {e}", path.display()))?;
    let mut bytes = Vec::new();
    Read::by_ref(&mut file)
        .take(max_bytes.saturating_add(1))
        .read_to_end(&mut bytes)
        .map_err(|e| format!("Impossibile leggere {}: {e}", path.display()))?;
    if bytes.len() as u64 > max_bytes {
        return Err(format!(
            "Il file campagna è troppo grande (massimo {} MB).",
            max_bytes / (1024 * 1024)
        ));
    }
    let contents = String::from_utf8(bytes).map_err(|_| {
        format!(
            "«{}» non contiene testo valido: potrebbe non essere una campagna di Braciere.",
            path.display()
        )
    })?;
    // BOM UTF-8 (editor Windows): JSON.parse lo rifiuta, via.
    let contents = contents
        .strip_prefix('\u{feff}')
        .map(str::to_string)
        .unwrap_or(contents);
    Ok((campaign_name_from_path(path), contents))
}

// --- Backup automatici -----------------------------------------------------

/// Se `file_name` è un backup di `stem` (formato `{stem}-{timestamp}.braciere`,
/// con eventuale contatore `-N`), restituisce il timestamp.
fn backup_timestamp(file_name: &str, stem: &str) -> Option<i64> {
    // Confronto ASCII senza maiuscole/minuscole: su Windows/macOS il
    // filesystem non le distingue, e un backup scritto come
    // «Cripta-<ts>» deve ruotare anche se la campagna ora si chiama
    // «cripta», altrimenti i backup si accumulano senza limite.
    let lower_name = file_name.to_ascii_lowercase();
    let lower_stem = stem.to_ascii_lowercase();
    let rest = lower_name.strip_prefix(&lower_stem)?.strip_prefix('-')?;
    let rest = rest.strip_suffix(&format!(".{CAMPAIGN_EXT}"))?;
    let mut parts = rest.split('-');
    let digits = parts.next()?;
    // Solo timestamp in millisecondi (13 cifre): così un backup della
    // campagna «A-123» (`A-123-<ts>.braciere`) non viene scambiato per
    // un backup della campagna «A» e la rotazione non lo cancella.
    if digits.len() != 13 || !digits.chars().all(|c| c.is_ascii_digit()) {
        return None;
    }
    // Eventuale contatore di collisione `-N`, solo cifre.
    if let Some(counter) = parts.next() {
        if counter.is_empty() || !counter.chars().all(|c| c.is_ascii_digit()) {
            return None;
        }
        if parts.next().is_some() {
            return None;
        }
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
    // keep=0 cancellerebbe il backup appena scritto e restituirebbe
    // un percorso inesistente: minimo un backup conservato.
    rotate_backups(backups_dir, &stem, keep.max(1));
    Ok(candidate)
}

fn rotate_backups(backups_dir: &Path, stem: &str, keep: usize) {
    let Ok(entries) = std::fs::read_dir(backups_dir) else {
        return;
    };
    let mut backups: Vec<(i64, PathBuf)> = entries
        .flatten()
        .filter_map(|entry| {
            // Solo file veri: una cartella con nome da backup non deve
            // occupare un posto nella rotazione spingendo fuori i
            // backup reali (remove_file su di lei fallirebbe in silenzio).
            if !entry.file_type().map(|t| t.is_file()).unwrap_or(false) {
                return None;
            }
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

/// Serializza lettura/modifica/scrittura del registro recenti: comandi
/// async concorrenti (autosave + apertura) non devono perdersi a vicenda.
static RECENTS_LOCK: Mutex<()> = Mutex::new(());

/// Percorso assoluto e, quando il file esiste, canonicalizzato (symlink
/// e `..` risolti). Su Windows rimuove il prefisso verbatim `\\?\`
/// prodotto da canonicalize, che il frontend mostrerebbe all'utente.
fn canonical_or_absolute(path: &Path) -> PathBuf {
    if let Ok(canon) = std::fs::canonicalize(path) {
        #[cfg(windows)]
        {
            let text = canon.display().to_string();
            if let Some(stripped) = text.strip_prefix(r"\\?\") {
                // Solo percorsi disco (C:\...), non UNC (\\?\UNC\...).
                if !stripped.starts_with("UNC\\") {
                    return PathBuf::from(stripped);
                }
            }
        }
        return canon;
    }
    if path.is_absolute() {
        path.to_path_buf()
    } else {
        std::env::current_dir()
            .map(|cwd| cwd.join(path))
            .unwrap_or_else(|_| path.to_path_buf())
    }
}

/// Chiave di deduplica dei recenti: su Windows i percorsi non distinguono
/// maiuscole/minuscole né `/` da `\`.
fn recent_dedupe_key(path_str: &str) -> String {
    #[cfg(windows)]
    {
        path_str.replace('/', "\\").to_lowercase()
    }
    #[cfg(not(windows))]
    {
        path_str.to_string()
    }
}

/// Tetto per il registro recenti: 10 voci occupano pochi KB; oltre,
/// il file è corrotto o manomesso e non va caricato intero in memoria.
const MAX_RECENTS_REGISTRY_BYTES: u64 = 1024 * 1024;

fn load_recents_from(data_dir: &Path) -> Vec<RecentCampaign> {
    let registry = recents_registry_path(data_dir);
    if let Ok(meta) = std::fs::metadata(&registry) {
        if meta.len() > MAX_RECENTS_REGISTRY_BYTES {
            preserve_corrupt_registry(data_dir, &registry, "registro troppo grande");
            return Vec::new();
        }
    }
    let text = match std::fs::read_to_string(&registry) {
        Ok(text) => text,
        Err(_) => return Vec::new(),
    };
    match serde_json::from_str(&text) {
        Ok(recents) => recents,
        Err(e) => {
            preserve_corrupt_registry(data_dir, &registry, &e.to_string());
            Vec::new()
        }
    }
}

/// Registro corrotto: non azzerarlo in silenzio, conservalo rinominato
/// per diagnosi/recupero manuale.
fn preserve_corrupt_registry(data_dir: &Path, registry: &Path, reason: &str) {
    let mut corrupt = registry.with_extension("json.corrotto");
    if corrupt.exists() {
        corrupt = data_dir.join(format!("recent-campaigns-{}.json.corrotto", now_millis()));
    }
    match std::fs::rename(registry, &corrupt) {
        Ok(()) => eprintln!(
            "Braciere: registro recenti corrotto ({reason}), conservato in {}",
            corrupt.display()
        ),
        Err(rename_err) => eprintln!(
            "Braciere: registro recenti corrotto ({reason}) e non rinominabile: {rename_err}"
        ),
    }
}

fn save_recents_to(data_dir: &Path, recents: &[RecentCampaign]) -> Result<(), String> {
    let text = serde_json::to_string_pretty(recents)
        .map_err(|e| format!("Impossibile salvare l'elenco recenti: {e}"))?;
    write_atomic(&recents_registry_path(data_dir), text.as_bytes())
}

/// Porta `path` in cima ai recenti (deduplicato, massimo MAX_RECENT).
fn touch_recent_in(data_dir: &Path, path: &Path) -> Result<(), String> {
    let _guard = RECENTS_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let canonical = canonical_or_absolute(path);
    let path_str = canonical.display().to_string();
    let key = recent_dedupe_key(&path_str);
    let mut recents = load_recents_from(data_dir);
    // Già in cima e senza doppioni: niente da riscrivere. L'autosave
    // chiama touch a ogni salvataggio; riscrivere il registro ogni
    // volta è solo churn su disco (la data viene comunque rinfrescata
    // dal disco in clean_recents alla lettura).
    let already_top = recents
        .first()
        .map(|r| {
            recent_dedupe_key(
                &canonical_or_absolute(Path::new(&r.path))
                    .display()
                    .to_string(),
            ) == key
        })
        .unwrap_or(false);
    if already_top
        && recents[1..]
            .iter()
            .all(|r| recent_dedupe_key(&r.path) != key)
    {
        return Ok(());
    }
    recents.retain(|r| {
        recent_dedupe_key(
            &canonical_or_absolute(Path::new(&r.path))
                .display()
                .to_string(),
        ) != key
    });
    recents.insert(
        0,
        RecentCampaign {
            name: campaign_name_from_path(&canonical),
            path: path_str,
            modified: modified_millis(&canonical),
        },
    );
    recents.truncate(MAX_RECENT);
    save_recents_to(data_dir, &recents)
}

/// Ripulisce i recenti: via i file spariti o non `.braciere`, date di
/// modifica aggiornate dal disco. L'ordine è quello di apertura più
/// recente (primo = ultimo aperto): NON riordinare per mtime, un file
/// toccato da un autosave di un'altra campagna non deve saltare in cima.
fn clean_recents(recents: Vec<RecentCampaign>) -> Vec<RecentCampaign> {
    let mut seen: Vec<String> = Vec::new();
    let mut cleaned: Vec<RecentCampaign> = recents
        .into_iter()
        .filter_map(|mut r| {
            let canonical = canonical_or_absolute(Path::new(&r.path));
            if !is_braciere_path(&canonical) || !canonical.is_file() {
                return None;
            }
            let path_str = canonical.display().to_string();
            let key = recent_dedupe_key(&path_str);
            if seen.contains(&key) {
                return None;
            }
            seen.push(key);
            r.modified = modified_millis(&canonical);
            // Nome dal percorso attuale: un registro vecchio o ritoccato
            // non deve mostrare un nome diverso dal file vero.
            r.name = campaign_name_from_path(&canonical);
            r.path = path_str;
            Some(r)
        })
        .collect();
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
    // `unminimize` esiste solo desktop: su Android/iOS la finestra è
    // unica e non minimizzabile, show+focus bastano.
    #[cfg(desktop)]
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
    let mut failed: Vec<OpenCampaignEvent> = Vec::new();
    for event in drained {
        if let Err(e) = main.emit(OPEN_CAMPAIGN_EVENT, event.clone()) {
            eprintln!("Braciere: consegna campagna aperta fallita: {e}");
            failed.push(event);
        }
    }
    if !failed.is_empty() {
        if let Ok(mut queue) = pending.queue.lock() {
            // Riaccoda in testa preservando l'ordine originale (un
            // push_front per evento lo invertirebbe).
            for event in failed.into_iter().rev() {
                queue.push_front(event);
            }
        }
    }
}

/// Accoda una campagna aperta da doppio clic; se il frontend è già pronto
/// la consegna subito.
fn queue_open_campaign(app: &AppHandle, event: OpenCampaignEvent) {
    let pending = app.state::<PendingCampaigns>();
    if pending.enqueue(event) {
        eprintln!("Braciere: troppe campagne in attesa del frontend, scartata la più vecchia.");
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

/// Gestore navigazione: solo origini dell'app restano nella webview;
/// http/https/mailto vengono dirottati al browser di sistema e negati
/// in-app, ogni altro schema è negato.
fn navigation_handler(handle: AppHandle) -> impl Fn(&tauri::Url) -> bool + Send + Sync + 'static {
    move |url| match navigation_decision(url.scheme(), url.host_str()) {
        NavigationDecision::Allow => true,
        NavigationDecision::External => {
            let _ = handle.opener().open_url(url.to_string(), None::<&str>);
            false
        }
        NavigationDecision::Deny => false,
    }
}

/// Limita la posizione di una finestra all'area di lavoro del monitor
/// (coordinate logiche; l'area può avere origine negativa con più
/// monitor). Se la finestra è più grande dell'area, allinea all'origine
/// così barra del titolo e angolo superiore restano raggiungibili.
fn clamp_window_position(
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    area: Option<(f64, f64, f64, f64)>,
) -> (f64, f64) {
    let Some((area_x, area_y, area_w, area_h)) = area else {
        return (x, y);
    };
    let max_x = area_x + (area_w - width).max(0.0);
    let max_y = area_y + (area_h - height).max(0.0);
    (x.clamp(area_x, max_x), y.clamp(area_y, max_y))
}

/// Posizione iniziale di una finestra secondaria: centrata sulla
/// finestra principale e sfalsata a cascata in base a quante finestre
/// secondarie esistono già. Senza posizione esplicita, su Windows le
/// finestre strette possono nascere coperte dalla principale e il
/// click «Stacca» sembra non fare nulla. Coordinate logiche, limitate
/// all'area di lavoro del monitor della principale: con un monitor a
/// sinistra di quello primario le coordinate sono negative e un
/// semplice `.max(0)` spedirebbe la finestra sull'altro schermo. Si
/// limita solo la posizione, mai la misura: una finestra ricordata più
/// grande dell'area nasce allineata all'origine e deborda, libera di
/// essere spostata/ingrandita a mano oltre.
fn secondary_window_position(app: &AppHandle, width: f64, height: f64) -> Option<(f64, f64)> {
    let main = app.get_webview_window("main")?;
    let scale = main.scale_factor().ok().filter(|s| *s > 0.0)?;
    let area = main.current_monitor().ok().flatten().and_then(|monitor| {
        let monitor_scale = monitor.scale_factor();
        if monitor_scale <= 0.0 {
            return None;
        }
        let work = monitor.work_area();
        Some((
            f64::from(work.position.x) / monitor_scale,
            f64::from(work.position.y) / monitor_scale,
            f64::from(work.size.width) / monitor_scale,
            f64::from(work.size.height) / monitor_scale,
        ))
    });
    // Principale minimizzata: su Windows la sua posizione è fuori
    // schermo (-32000,-32000); centra sull'area di lavoro.
    if main.is_minimized().unwrap_or(false) {
        let (area_x, area_y, area_w, area_h) = area?;
        return Some(clamp_window_position(
            area_x + (area_w - width) / 2.0,
            area_y + (area_h - height) / 2.0,
            width,
            height,
            area,
        ));
    }
    let main_pos = main.outer_position().ok()?;
    let main_size = main.outer_size().ok()?;
    let main_x = f64::from(main_pos.x) / scale;
    let main_y = f64::from(main_pos.y) / scale;
    let main_w = f64::from(main_size.width) / scale;
    let main_h = f64::from(main_size.height) / scale;
    let cascade = app
        .webview_windows()
        .keys()
        .filter(|label| label.as_str() != "main")
        .count() as f64
        * 36.0;
    Some(clamp_window_position(
        main_x + (main_w - width) / 2.0 + cascade,
        main_y + (main_h - height) / 2.0 + cascade,
        width,
        height,
        area,
    ))
}

fn player_window_builder(
    app: &AppHandle,
    features: Option<NewWindowFeatures>,
) -> WebviewWindowBuilder<'_, tauri::Wry, AppHandle> {
    let mut builder =
        WebviewWindowBuilder::new(app, "player", WebviewUrl::App("index.html#player".into()));
    // `window_features` esiste solo desktop (vista correlata Linux,
    // environment Windows, configurazione webview macOS: stessa
    // sessione/dati della finestra principale, così localStorage e
    // BroadcastChannel restano condivisi tra DM e vista giocatori).
    // Su mobile non c'è una seconda finestra nativa da correlare.
    #[cfg(desktop)]
    if let Some(features) = features {
        builder = builder.window_features(features);
    }
    #[cfg(mobile)]
    let _ = features;
    if let Some((x, y)) = secondary_window_position(app, 1100.0, 750.0) {
        builder = builder.position(x, y);
    }
    builder
        .title("Braciere — Vista giocatori")
        .inner_size(1100.0, 750.0)
        .min_inner_size(800.0, 550.0)
        .initialization_script(format!("{PLAYER_HASH_SCRIPT}\n{}", init_script()))
        .on_navigation(navigation_handler(app.clone()))
        .on_new_window(new_window_handler(app.clone(), "player".to_string()))
}

/// Serializza la creazione delle finestre secondarie: due click ravvicinati
/// (o due invoke concorrenti dai comandi async) non devono creare due
/// finestre con la stessa label.
static WINDOW_CREATION_LOCK: Mutex<()> = Mutex::new(());

/// Serializza i dialoghi nativi di file: principale e pannelli possono
/// chiedere «Salva»/«Apri»/export nello stesso istante e due dialoghi
/// di sistema impilati (uno nascosto dietro l'altro) sembrano un'app
/// bloccata. Il secondo dialogo aspetta la chiusura del primo.
static DIALOG_LOCK: Mutex<()> = Mutex::new(());

fn dialog_guard() -> std::sync::MutexGuard<'static, ()> {
    DIALOG_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// Apre la vista giocatori o la riporta in primo piano se esiste già.
fn create_or_focus_player(app: &AppHandle) -> Result<(), String> {
    let _guard = WINDOW_CREATION_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    if let Some(player) = app.get_webview_window("player") {
        focus_window(&player);
        return Ok(());
    }
    let window = player_window_builder(app, None)
        .build()
        .map_err(|e| format!("Impossibile aprire la vista giocatori: {e}"))?;
    // Mai coperta dalla principale: mostra e porta in primo piano.
    focus_window(&window);
    Ok(())
}

/// Pannelli staccabili in finestre native separate (1.2.0, incantesimi
/// dalla 1.3.1, diario dalla 1.5.0: prima il frontend li staccava e il
/// guscio li rifiutava in silenzio).
const PANELS: [&str; 11] = [
    "mappa",
    "schede",
    "mostri",
    "dadi",
    "iniziativa",
    "sessione",
    "incantesimi",
    "diario",
    "guida",
    "invito",
    "orologio",
];

fn panel_title(panel: &str) -> &'static str {
    match panel {
        "mappa" => "Braciere — Mappa",
        "schede" => "Braciere — Schede personaggio",
        "mostri" => "Braciere — Mostri e incontri",
        "dadi" => "Braciere — Dadi",
        "iniziativa" => "Braciere — Iniziativa",
        "incantesimi" => "Braciere — Compendio incantesimi",
        "diario" => "Braciere — Diario e generatori",
        "guida" => "Braciere — Guida del DM",
        "invito" => "Braciere — Invito partita",
        "orologio" => "Braciere — Orologio di mondo",
        _ => "Braciere — Sessione",
    }
}

fn panel_size(panel: &str) -> (f64, f64) {
    match panel {
        "mappa" => (1280.0, 820.0),
        "mostri" | "sessione" | "incantesimi" | "diario" | "guida" => (620.0, 860.0),
        "invito" => (760.0, 940.0),
        "orologio" => (520.0, 420.0),
        "iniziativa" => (560.0, 760.0),
        // 1.5.1: finestra Dadi compatta di default (solo l'essenziale
        // per tirare, editor colori chiuso), liberamente
        // ridimensionabile e con dimensione ricordata.
        "dadi" => (480.0, 720.0),
        _ => (560.0, 860.0),
    }
}

fn panel_min_size(panel: &str) -> (f64, f64) {
    // 2.1.0: minimi più bassi e sensati (la finestra Dadi compatta deve
    // poter stare in un angolo dello schermo); nessun massimo, vedi
    // `sanitize_panel_size`.
    match panel {
        "dadi" => (320.0, 420.0),
        "mappa" => (480.0, 360.0),
        _ => (340.0, 400.0),
    }
}

/// Guardia anti-corruzione per le dimensioni pannello: ben oltre
/// qualsiasi schermo reale o span multi-monitor (un 4K è 3840 logici a
/// scala 100%, tre 4K affiancati 11520), serve solo a non passare al
/// sistema operativo valori assurdi da un file danneggiato. NON è un
/// tetto d'uso: fino a qui la misura scelta da Mauro passa intatta.
const PANEL_SIZE_SANITY_MAX: f64 = 16384.0;

/// Dimensioni finestra pannello ricordate tra un'apertura e l'altra
/// (`panel-sizes.json` nella cartella dati): Mauro può ingrandire la
/// finestra Dadi (o un altro pannello) quanto vuole — 2.1.0, prima un
/// clamp a 2400×1800 la tagliava alla riapertura e nel resize
/// programmatico — e la ritrova com'era. Qui si correggono solo valori
/// impossibili: non finiti o non positivi tornano alla misura di
/// default del pannello, sotto il minimo si sale al minimo (così la
/// misura ricordata non confligge con `min_inner_size`), sopra la
/// guardia anti-corruzione si scende a quella.
fn sanitize_panel_size(panel: &str, width: f64, height: f64) -> (f64, f64) {
    let (default_w, default_h) = panel_size(panel);
    let (min_w, min_h) = panel_min_size(panel);
    let w = if width.is_finite() && width > 0.0 {
        width
    } else {
        default_w
    };
    let h = if height.is_finite() && height > 0.0 {
        height
    } else {
        default_h
    };
    (
        w.clamp(min_w, PANEL_SIZE_SANITY_MAX),
        h.clamp(min_h, PANEL_SIZE_SANITY_MAX),
    )
}

/// Crescita programmatica in corso per un pannello (editor finitura
/// Dadi): misura prima della crescita (`baseline`) e misura applicata
/// dal guscio (`applied`). Serve a garantire lato guscio che la
/// chiusura dell'editor non rimpicciolisca mai la finestra contro la
/// volontà di Mauro, anche se il frontend perdesse il conto (resize
/// manuale entro la sua finestra di soppressione, stato perso): il
/// ritorno alla misura precedente è ammesso solo se la finestra è
/// ancora esattamente alla misura applicata dal guscio.
#[derive(Clone, Copy, Debug, PartialEq)]
struct ProgrammaticPanelResize {
    baseline: (f64, f64),
    applied: (f64, f64),
}

static PROGRAMMATIC_PANEL_RESIZES: Mutex<
    std::collections::BTreeMap<String, ProgrammaticPanelResize>,
> = Mutex::new(std::collections::BTreeMap::new());

fn clear_programmatic_panel_resize(panel: &str) {
    PROGRAMMATIC_PANEL_RESIZES
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .remove(panel);
}

/// Tolleranza (px logici) per arrotondamenti scala/DPI nel confronto
/// tra misura richiesta e misura reale della finestra.
const PANEL_RESIZE_TOLERANCE: f64 = 2.0;

/// Decide un resize programmatico: restituisce la misura da applicare
/// (`None` = non toccare la finestra) e il nuovo stato tracciato.
///
/// - Se un ciclo è in corso ma la finestra non è più alla misura
///   applicata dal guscio, Mauro è intervenuto a mano (o il sistema ha
///   imposto la sua misura): si rifiuta qualsiasi ulteriore resize
///   programmatico del ciclo e lo si chiude. Senza questa regola, dopo
///   un rimpicciolimento manuale il «ritorno alla baseline» farebbe
///   ricrescere la finestra contro la sua volontà.
/// - Crescita (anche in una sola dimensione): si applica il massimo
///   per dimensione tra misura attuale e richiesta, così una finestra
///   già più grande del target editor non viene mai rimpicciolita per
///   «farla crescere». La `baseline` di una crescita già in corso si
///   conserva.
/// - Misura uguale all'attuale: nessun intervento, stato invariato.
/// - Rimpicciolimento: ammesso solo come ritorno da una crescita del
///   guscio (finestra ancora alla misura applicata, vedi sopra). In
///   ogni altro caso si rifiuta: la finestra resta com'è.
fn panel_resize_decision(
    current: (f64, f64),
    target: (f64, f64),
    tracked: Option<ProgrammaticPanelResize>,
) -> (Option<(f64, f64)>, Option<ProgrammaticPanelResize>) {
    if let Some(t) = tracked {
        let at_applied = (current.0 - t.applied.0).abs() <= PANEL_RESIZE_TOLERANCE
            && (current.1 - t.applied.1).abs() <= PANEL_RESIZE_TOLERANCE;
        if !at_applied {
            return (None, None);
        }
    }
    let grows = target.0 > current.0 + PANEL_RESIZE_TOLERANCE
        || target.1 > current.1 + PANEL_RESIZE_TOLERANCE;
    if grows {
        let applied = (current.0.max(target.0), current.1.max(target.1));
        let baseline = tracked.map(|t| t.baseline).unwrap_or(current);
        return (
            Some(applied),
            Some(ProgrammaticPanelResize { baseline, applied }),
        );
    }
    let same = (target.0 - current.0).abs() <= PANEL_RESIZE_TOLERANCE
        && (target.1 - current.1).abs() <= PANEL_RESIZE_TOLERANCE;
    if same {
        return (None, tracked);
    }
    // Rimpicciolimento: solo ritorno pulito da una crescita del guscio.
    match tracked {
        Some(t)
            if (current.0 - t.applied.0).abs() <= PANEL_RESIZE_TOLERANCE
                && (current.1 - t.applied.1).abs() <= PANEL_RESIZE_TOLERANCE =>
        {
            (Some(target), None)
        }
        _ => (None, None),
    }
}

fn panel_sizes_path(data_dir: &Path) -> PathBuf {
    data_dir.join("panel-sizes.json")
}

fn load_panel_sizes_from(data_dir: &Path) -> HashMap<String, (f64, f64)> {
    let mut out = HashMap::new();
    let Ok(text) = std::fs::read_to_string(panel_sizes_path(data_dir)) else {
        return out;
    };
    let Ok(value) = serde_json::from_str::<serde_json::Value>(&text) else {
        return out;
    };
    let Some(obj) = value.as_object() else {
        return out;
    };
    for (panel, size) in obj {
        if !PANELS.contains(&panel.as_str()) {
            continue;
        }
        let Some(pair) = size.as_array() else {
            continue;
        };
        let (Some(w), Some(h)) = (
            pair.first().and_then(|v| v.as_f64()),
            pair.get(1).and_then(|v| v.as_f64()),
        ) else {
            continue;
        };
        out.insert(panel.clone(), sanitize_panel_size(panel, w, h));
    }
    out
}

fn save_panel_size_to(data_dir: &Path, panel: &str, width: f64, height: f64) -> Result<(), String> {
    if !PANELS.contains(&panel) {
        return Err(format!("Pannello sconosciuto: {panel}"));
    }
    let mut sizes = load_panel_sizes_from(data_dir);
    sizes.insert(panel.to_string(), sanitize_panel_size(panel, width, height));
    let serializable: HashMap<&str, [f64; 2]> = sizes
        .iter()
        .map(|(k, (w, h))| (k.as_str(), [*w, *h]))
        .collect();
    let text = serde_json::to_string_pretty(&serializable)
        .map_err(|e| format!("Dimensioni finestre non salvabili: {e}"))?;
    write_atomic(&panel_sizes_path(data_dir), text.as_bytes())
}

fn stored_panel_size(app: &AppHandle, panel: &str) -> Option<(f64, f64)> {
    let dir = app_data_dir(app).ok()?;
    load_panel_sizes_from(&dir).get(panel).copied()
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
    // Vedi player_window_builder: `window_features` solo desktop.
    #[cfg(desktop)]
    if let Some(features) = features {
        builder = builder.window_features(features);
    }
    #[cfg(mobile)]
    let _ = features;
    // Finestra nuova (i chiamanti verificano prima che non esista):
    // nessun ciclo di crescita editor ereditato da una vita precedente
    // della stessa label.
    clear_programmatic_panel_resize(panel);
    // Misura ricordata intatta anche se più grande dello schermo del
    // monitor principale: la posizione viene limitata all'area di
    // lavoro (`secondary_window_position`), la misura no — e nessun
    // `max_inner_size`: l'ingrandimento manuale è libero, decide il
    // sistema operativo.
    let (w, h) = stored_panel_size(app, panel).unwrap_or_else(|| panel_size(panel));
    let (min_w, min_h) = panel_min_size(panel);
    let hash_script = format!(
        "try {{ if (location.hash !== '#panel={panel}') {{ history.replaceState(null, '', '#panel={panel}'); }} }} catch (e) {{}}"
    );
    if let Some((x, y)) = secondary_window_position(app, w, h) {
        builder = builder.position(x, y);
    }
    builder
        .title(panel_title(panel))
        .inner_size(w, h)
        .min_inner_size(min_w, min_h)
        .initialization_script(format!("{hash_script}\n{}", init_script()))
        .on_navigation(navigation_handler(app.clone()))
        .on_new_window(new_window_handler(app.clone(), format!("panel-{panel}")))
}

/// Apre il pannello staccato o lo riporta in primo piano se esiste già.
fn create_or_focus_panel(app: &AppHandle, panel: &str) -> Result<(), String> {
    let _guard = WINDOW_CREATION_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    if !PANELS.contains(&panel) {
        return Err(format!("Pannello sconosciuto: {panel}"));
    }
    if let Some(win) = app.get_webview_window(&format!("panel-{panel}")) {
        focus_window(&win);
        return Ok(());
    }
    let window = panel_window_builder(app, panel, None)
        .build()
        .map_err(|e| format!("Impossibile aprire il pannello {panel}: {e}"))?;
    // Mai coperta dalla principale: mostra e porta in primo piano.
    focus_window(&window);
    Ok(())
}

/// La finestra `source_label` può creare finestre DM (pannelli) o la
/// vista giocatori tramite `window.open`? La vista giocatori no: è in
/// sola lettura e un pannello staccato è una finestra DM a tutti gli
/// effetti, con comandi che scrivono file. Senza questo controllo,
/// `window.open('#panel=schede')` dalla finestra giocatori aggirerebbe
/// `ensure_can_mutate` e la capability minima.
fn new_window_creation_allowed(source_label: &str) -> bool {
    label_can_mutate(source_label)
}

/// Gestore `window.open` condiviso da tutte le finestre: vista giocatori
/// e pannelli staccati diventano finestre native; il resto va al browser.
/// `source_label` è la finestra da cui parte la richiesta.
fn new_window_handler(
    handle: AppHandle,
    source_label: String,
) -> impl Fn(tauri::Url, NewWindowFeatures) -> NewWindowResponse<tauri::Wry> + Send + Sync + 'static
{
    move |url, features| {
        eprintln!("Braciere: richiesta nuova finestra: {url}");
        let fragment = url.fragment().unwrap_or("");
        if !new_window_creation_allowed(&source_label)
            && (fragment == "player" || fragment.starts_with("panel="))
        {
            eprintln!("Braciere: creazione finestra negata alla vista giocatori ({fragment})");
            return NewWindowResponse::Deny;
        }
        if fragment == "player" {
            if let Some(player) = handle.get_webview_window("player") {
                focus_window(&player);
                return NewWindowResponse::Deny;
            }
            // Anti doppia finestra: se una creazione è già in corso
            // (comando async o altro window.open), questa richiesta è
            // un duplicato: negala, la finestra in creazione basterà.
            // try_lock e non lock: questo handler può girare sul thread
            // principale e bloccarsi rischierebbe un deadlock su Windows.
            let Ok(_guard) = WINDOW_CREATION_LOCK.try_lock() else {
                return NewWindowResponse::Deny;
            };
            if let Some(player) = handle.get_webview_window("player") {
                focus_window(&player);
                return NewWindowResponse::Deny;
            }
            return match player_window_builder(&handle, Some(features)).build() {
                Ok(window) => {
                    focus_window(&window);
                    NewWindowResponse::Create { window }
                }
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
                let Ok(_guard) = WINDOW_CREATION_LOCK.try_lock() else {
                    return NewWindowResponse::Deny;
                };
                if let Some(win) = handle.get_webview_window(&format!("panel-{panel}")) {
                    focus_window(&win);
                    return NewWindowResponse::Deny;
                }
                return match panel_window_builder(&handle, panel, Some(features)).build() {
                    Ok(window) => {
                        focus_window(&window);
                        NewWindowResponse::Create { window }
                    }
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
    window: WebviewWindow,
    suggested_name: String,
    contents: String,
) -> Result<Option<CampaignSaved>, String> {
    ensure_can_mutate(&window, "il salvataggio della campagna")?;
    check_contents_size(&contents)?;
    let file_name = suggested_campaign_filename(&suggested_name);
    let _dialog = dialog_guard();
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
    let path = resolve_save_campaign_path(&path)?;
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
async fn open_campaign_file(
    app: AppHandle,
    window: WebviewWindow,
) -> Result<Option<CampaignOpened>, String> {
    ensure_can_mutate(&window, "l'apertura di una campagna")?;
    let _dialog = dialog_guard();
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
async fn load_campaign_path(
    app: AppHandle,
    window: WebviewWindow,
    path: String,
) -> Result<CampaignLoaded, String> {
    ensure_can_mutate(&window, "l'apertura di una campagna")?;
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
    window: WebviewWindow,
    name: String,
    contents: String,
) -> Result<AutosaveDone, String> {
    ensure_can_mutate(&window, "il salvataggio automatico")?;
    let backups_dir = app_data_dir(&app)?.join("backups");
    let path = autosave_to_dir(&backups_dir, &name, &contents, now_millis(), KEEP_BACKUPS)?;
    Ok(AutosaveDone {
        path: path.display().to_string(),
    })
}

/// Autosalvataggio sul file campagna aperto: prima il backup del
/// contenuto PRECEDENTE (così la rotazione conserva le versioni
/// sostituite, non duplicati del file corrente), poi scrittura atomica
/// sul file stesso. Un fallimento del backup non fa fallire il
/// salvataggio del file: viene registrato su stderr e il comando
/// restituisce comunque successo (l'API frontend non distingue i due
/// esiti; il file, che è ciò che conta, è salvato).
/// Restituisce il percorso del backup creato, o del file se nessun
/// backup era necessario/possibile.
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
    // Contenuto precedente, se leggibile e nei limiti: va in backup
    // PRIMA di sovrascrivere. Se è identico al nuovo, nessun backup.
    let previous = read_campaign_file(path).ok().map(|(_, c)| c);
    let mut backup_path: Option<PathBuf> = None;
    if let Some(previous) = &previous {
        if previous != contents {
            match autosave_to_dir(
                backups_dir,
                &campaign_name_from_path(path),
                previous,
                timestamp_millis,
                keep,
            ) {
                Ok(p) => backup_path = Some(p),
                Err(e) => {
                    eprintln!("Braciere: backup pre-autosave non riuscito: {e}")
                }
            }
        }
    }
    write_atomic(path, contents.as_bytes())?;
    if previous.is_none() {
        // File nuovo (o precedente illeggibile): backup del contenuto
        // appena scritto, così esiste almeno una copia di recupero.
        match autosave_to_dir(
            backups_dir,
            &campaign_name_from_path(path),
            contents,
            timestamp_millis,
            keep,
        ) {
            Ok(p) => backup_path = Some(p),
            Err(e) => eprintln!("Braciere: backup autosave non riuscito: {e}"),
        }
    }
    Ok(backup_path.unwrap_or_else(|| path.to_path_buf()))
}

/// `save_campaign_path`: autosalvataggio sul file campagna già aperto
/// (contratto frontend 1.2.0). Scrittura atomica sul percorso, backup a
/// rotazione e aggiornamento dei recenti. Restituisce `{path}` con il
/// percorso del file campagna (non del backup).
#[tauri::command]
async fn save_campaign_path(
    app: AppHandle,
    window: WebviewWindow,
    path: String,
    contents: String,
) -> Result<AutosaveDone, String> {
    ensure_can_mutate(&window, "il salvataggio automatico")?;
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
async fn list_recent_campaigns(
    app: AppHandle,
    window: WebviewWindow,
) -> Result<Vec<RecentCampaign>, String> {
    // I recenti espongono percorsi sul disco: mai alla vista giocatori.
    ensure_can_mutate(&window, "l'elenco delle campagne recenti")?;
    let data_dir = app_data_dir(&app)?;
    let _guard = RECENTS_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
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
///
/// `async` è obbligatorio: su Windows creare una `WebviewWindow` da un
/// comando sincrono va in deadlock con WebView2 (wry#583) e il click
/// sembra non fare nulla; i comandi async girano su un thread separato.
#[tauri::command]
async fn open_player_window(app: AppHandle, window: WebviewWindow) -> Result<(), String> {
    ensure_can_mutate(&window, "l'apertura della vista giocatori")?;
    create_or_focus_player(&app)
}

/// Apre (o riporta in primo piano) una finestra pannello staccata.
///
/// `async` è obbligatorio: su Windows creare una `WebviewWindow` da un
/// comando sincrono va in deadlock con WebView2 (wry#583) e «Stacca
/// mappa» sembra non fare nulla; i comandi async girano su un thread
/// separato, come raccomandato dalla documentazione Tauri.
#[tauri::command]
async fn open_panel_window(
    app: AppHandle,
    window: WebviewWindow,
    panel: String,
) -> Result<(), String> {
    ensure_can_mutate(&window, "l'apertura delle finestre pannello")?;
    create_or_focus_panel(&app, &panel)
}

/// Chiude una finestra pannello staccata, se aperta.
#[tauri::command]
async fn close_panel_window(
    app: AppHandle,
    window: WebviewWindow,
    panel: String,
) -> Result<(), String> {
    ensure_can_mutate(&window, "la chiusura delle finestre")?;
    if !PANELS.contains(&panel.as_str()) {
        return Err(format!("Pannello sconosciuto: {panel}"));
    }
    if let Some(win) = app.get_webview_window(&format!("panel-{panel}")) {
        win.close()
            .map_err(|e| format!("Impossibile chiudere il pannello {panel}: {e}"))?;
    }
    clear_programmatic_panel_resize(&panel);
    Ok(())
}

/// Solo la finestra pannello stessa può ricordare/ridimensionare sé
/// stessa (mai la vista giocatori, mai un altro pannello).
fn ensure_own_panel(window: &WebviewWindow, panel: &str) -> Result<(), String> {
    ensure_can_mutate(window, "il ridimensionamento delle finestre")?;
    if !PANELS.contains(&panel) {
        return Err(format!("Pannello sconosciuto: {panel}"));
    }
    if window.label() != format!("panel-{panel}") {
        return Err("Solo la finestra del pannello può cambiarne le dimensioni.".to_string());
    }
    Ok(())
}

/// Ricorda la dimensione scelta da Mauro per una finestra pannello.
/// Il frontend la invoca solo per resize manuali (quelli programmatici
/// dell'editor sono soppressi lato frontend): è quindi anche il segnale
/// che Mauro ha preso in mano la finestra, e chiude un eventuale ciclo
/// di crescita editor tracciato dal guscio.
#[tauri::command]
async fn remember_panel_size(
    app: AppHandle,
    window: WebviewWindow,
    panel: String,
    width: f64,
    height: f64,
) -> Result<(), String> {
    ensure_own_panel(&window, &panel)?;
    clear_programmatic_panel_resize(&panel);
    let dir = app_data_dir(&app)?;
    save_panel_size_to(&dir, &panel, width, height)
}

/// Ridimensiona la finestra pannello stessa (1.5.1: aprendo
/// «Personalizza finitura» la finestra Dadi cresce per dare spazio
/// all'editor, chiudendolo torna alla misura precedente). 2.1.0:
/// nessun tetto alla crescita e mai un rimpicciolimento contro la
/// volontà di Mauro — vedi `panel_resize_decision`. Un rimpicciolimento
/// rifiutato non è un errore: la finestra resta com'è, in silenzio.
#[tauri::command]
async fn resize_panel_window(
    window: WebviewWindow,
    panel: String,
    width: f64,
    height: f64,
) -> Result<(), String> {
    ensure_own_panel(&window, &panel)?;
    let target = sanitize_panel_size(&panel, width, height);
    // Misura attuale in px logici, stessa base di `set_size` e delle
    // misure ricordate. Se non si riesce a leggerla non si tocca nulla:
    // meglio un editor senza crescita automatica (Mauro può trascinare
    // il bordo) che un rimpicciolimento alla cieca.
    let current = window.inner_size().ok().and_then(|size| {
        let scale = window.scale_factor().ok().filter(|s| *s > 0.0)?;
        Some((
            f64::from(size.width) / scale,
            f64::from(size.height) / scale,
        ))
    });
    let Some(current) = current else {
        eprintln!("Braciere: misura finestra {panel} non leggibile, resize automatico saltato");
        return Ok(());
    };
    let (apply, previous) = {
        let mut tracked = PROGRAMMATIC_PANEL_RESIZES
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let previous = tracked.get(&panel).copied();
        let (apply, next) = panel_resize_decision(current, target, previous);
        match next {
            Some(state) => {
                tracked.insert(panel.clone(), state);
            }
            None => {
                tracked.remove(&panel);
            }
        }
        (apply, previous)
    };
    let Some((w, h)) = apply else {
        return Ok(());
    };
    if let Err(e) = window.set_size(tauri::LogicalSize::new(w, h)) {
        // Ripristina lo stato tracciato: la crescita/ritorno non è
        // avvenuta, un prossimo tentativo deve ripartire da qui.
        let mut tracked = PROGRAMMATIC_PANEL_RESIZES
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        match previous {
            Some(state) => {
                tracked.insert(panel.clone(), state);
            }
            None => {
                tracked.remove(&panel);
            }
        }
        return Err(format!(
            "Impossibile ridimensionare la finestra {panel}: {e}"
        ));
    }
    Ok(())
}

#[derive(Clone, Serialize)]
struct StorageSyncEvent {
    key: String,
    value: Option<String>,
}

/// Inoltra una scrittura localStorage alle altre finestre (le webview
/// native non condividono in modo affidabile eventi `storage` e
/// BroadcastChannel). Solo chiavi in allowlist; verso la vista
/// giocatori solo snapshot/richiesta, mai lo stato DM completo.
#[tauri::command]
async fn relay_storage(
    app: AppHandle,
    window: WebviewWindow,
    key: String,
    value: Option<String>,
) -> Result<(), String> {
    ensure_can_mutate(&window, "la sincronizzazione dello stato")?;
    if !relay_key_allowed(&key) {
        return Err(format!("Chiave di sincronizzazione non consentita: {key}"));
    }
    if let Some(value) = &value {
        if value.len() > MAX_RELAY_STORAGE_BYTES {
            return Err(format!(
                "Stato da sincronizzare troppo grande ({} MB, massimo {} MB).",
                value.len() / (1024 * 1024),
                MAX_RELAY_STORAGE_BYTES / (1024 * 1024)
            ));
        }
    }
    // Dedupe lato guscio: valore identico già inoltrato da questa
    // finestra (polling + setItem possono doppiare) non si reinvia.
    // La ripubblicazione su richiesta azzera la dedupe prima.
    if !relay_dedupe_should_relay(window.label(), &key, &value) {
        return Ok(());
    }
    let mut first_error: Option<String> = None;
    for (label, _) in app.webview_windows() {
        if label == window.label() || !relay_key_visible_to(&key, &label) {
            continue;
        }
        if let Err(e) = app.emit_to(
            label.as_str(),
            "braciere://storage-sync",
            StorageSyncEvent {
                key: key.clone(),
                value: value.clone(),
            },
        ) {
            first_error.get_or_insert_with(|| e.to_string());
        }
    }
    match first_error {
        Some(e) => Err(format!("Sincronizzazione non riuscita: {e}")),
        None => Ok(()),
    }
}

/// Una finestra appena aperta (player o pannello) chiede alla finestra
/// DM di ripubblicare lo stato. Rate-limit per finestra; azzera la
/// dedupe dei relay così la ripubblicazione arriva per intero anche se
/// i valori sono identici all'ultimo inoltro.
#[tauri::command]
fn request_storage_sync(app: AppHandle, window: WebviewWindow) {
    static LAST_REQUEST_MS: Mutex<Option<HashMap<String, u64>>> = Mutex::new(None);
    let now_ms = now_millis().max(0) as u64;
    let allowed = {
        let mut guard = LAST_REQUEST_MS
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let map = guard.get_or_insert_with(HashMap::new);
        let allowed = sync_request_allowed(map.get(window.label()).copied(), now_ms);
        if allowed {
            map.insert(window.label().to_string(), now_ms);
        }
        allowed
    };
    if !allowed {
        return;
    }
    relay_dedupe_clear();
    let _ = app.emit_to("main", "braciere://storage-request", ());
}

#[derive(Clone, Serialize)]
struct BroadcastEvent {
    channel: String,
    data: String,
}

/// Inoltra un messaggio BroadcastChannel alle altre finestre.
#[tauri::command]
async fn relay_broadcast(
    app: AppHandle,
    window: WebviewWindow,
    channel: String,
    data: String,
) -> Result<(), String> {
    ensure_can_mutate(&window, "la sincronizzazione tra finestre")?;
    if !broadcast_channel_allowed(&channel) {
        return Err(format!(
            "Canale di sincronizzazione non consentito: {channel}"
        ));
    }
    if data.len() > MAX_RELAY_MESSAGE_BYTES {
        return Err("Messaggio di sincronizzazione troppo grande.".to_string());
    }
    let mut first_error: Option<String> = None;
    for (label, _) in app.webview_windows() {
        // braciere-pannelli trasporta lo stato DM: mai al player.
        if label == window.label() || !broadcast_visible_to(&channel, &label) {
            continue;
        }
        if let Err(e) = app.emit_to(
            label.as_str(),
            "braciere://broadcast",
            BroadcastEvent {
                channel: channel.clone(),
                data: data.clone(),
            },
        ) {
            first_error.get_or_insert_with(|| e.to_string());
        }
    }
    match first_error {
        Some(e) => Err(format!("Sincronizzazione non riuscita: {e}")),
        None => Ok(()),
    }
}

#[derive(Clone, Serialize)]
struct WindowMessageEvent {
    data: String,
}

/// Inoltra un `postMessage` alla finestra destinataria (`target`:
/// `player`, `main` o `panel-<nome>`). Senza destinatario va solo alle
/// finestre DM/pannello: lo stato DM non deve mai raggiungere la vista
/// giocatori in broadcast.
#[tauri::command]
async fn relay_window_message(
    app: AppHandle,
    window: WebviewWindow,
    data: String,
    target: Option<String>,
) -> Result<(), String> {
    ensure_can_mutate(&window, "la sincronizzazione tra finestre")?;
    if data.len() > MAX_RELAY_MESSAGE_BYTES {
        return Err("Messaggio di sincronizzazione troppo grande.".to_string());
    }
    if let Some(target) = &target {
        if !valid_message_target(target) {
            return Err(format!(
                "Destinatario di sincronizzazione non valido: {target}"
            ));
        }
    }
    let mut first_error: Option<String> = None;
    for (label, _) in app.webview_windows() {
        if label == window.label() {
            continue;
        }
        match &target {
            Some(target) => {
                if &label != target {
                    continue;
                }
            }
            None => {
                if label == "player" {
                    continue;
                }
            }
        }
        if let Err(e) = app.emit_to(
            label.as_str(),
            "braciere://window-message",
            WindowMessageEvent { data: data.clone() },
        ) {
            first_error.get_or_insert_with(|| e.to_string());
        }
    }
    match first_error {
        Some(e) => Err(format!("Sincronizzazione non riuscita: {e}")),
        None => Ok(()),
    }
}

/// Chiude la finestra vista giocatori, se aperta.
#[tauri::command]
async fn close_player_window(app: AppHandle, window: WebviewWindow) -> Result<(), String> {
    ensure_can_mutate(&window, "la chiusura delle finestre")?;
    if let Some(player) = app.get_webview_window("player") {
        player
            .close()
            .map_err(|e| format!("Impossibile chiudere la vista giocatori: {e}"))?;
    }
    Ok(())
}

/// Mostra il dialogo nativo "Salva con nome" per gli export del frontend.
/// Restituisce il percorso salvato, oppure `None` se l'utente annulla.
#[tauri::command]
async fn save_file(
    app: AppHandle,
    window: WebviewWindow,
    name: String,
    contents_base64: String,
) -> Result<Option<String>, String> {
    ensure_can_mutate(&window, "l'esportazione di file")?;
    check_base64_size(contents_base64.len())?;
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

    // Nome file ripulito: separatori, caratteri vietati e nomi
    // riservati Windows, punti/spazi finali.
    let safe_name = sanitize_export_name(&name);

    let mut dialog = app
        .dialog()
        .file()
        .set_title("Salva export di Braciere")
        .set_file_name(&safe_name);
    if let Some(ext) = safe_name
        .rsplit_once('.')
        .map(|(_, ext)| ext)
        .filter(|ext| {
            !ext.is_empty() && ext.len() <= 16 && ext.chars().all(|c| c.is_ascii_alphanumeric())
        })
    {
        dialog = dialog.add_filter("File Braciere", &[ext]);
    }

    // I dialoghi bloccanti vanno chiamati fuori dal thread principale:
    // questo comando è async, quindi gira su un thread del runtime.
    let _dialog = dialog_guard();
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
/// `async`: l'apertura nel browser può bloccare brevemente (ShellExecute
/// su Windows) e non deve farlo sul thread principale.
#[tauri::command]
async fn open_external(app: AppHandle, window: WebviewWindow, url: String) -> Result<(), String> {
    ensure_can_mutate(&window, "l'apertura di link esterni")?;
    let url = validate_external_url(&url)?;
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|e| format!("Impossibile aprire il link: {e}"))
}

// ---------------------------------------------------------------------------
// Avvio
// ---------------------------------------------------------------------------

fn init_script() -> String {
    let bridge_json = serde_json::to_string(INIT_SCRIPT).expect("sorgente ponte serializzabile");
    INIT_SCRIPT.replace("__BRIDGE_SOURCE_JSON__", &bridge_json)
}

/// Finestra principale: il frontend è dist/index.html, incorporato nel
/// binario. I salvataggi locali (localStorage) persistono nella
/// cartella dati dell'app tra un riavvio e l'altro.
fn main_window_builder(app: &AppHandle) -> WebviewWindowBuilder<'_, tauri::Wry, AppHandle> {
    let builder = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
        .title("Braciere")
        .inner_size(1280.0, 800.0)
        .min_inner_size(960.0, 640.0);
    // `center` esiste solo desktop: su mobile la finestra è a tutto
    // schermo e la posizione la decide il sistema.
    #[cfg(desktop)]
    let builder = builder.center();
    builder
        .initialization_script(init_script())
        .on_page_load(|window, _payload| {
            // Linux/WebKitGTK: WebRTC è spento di default
            // (enable-webrtc=false) e senza RTCPeerConnection la
            // sessione giocatori non può partire dall'app desktop:
            // lo accendiamo a ogni caricamento. Resta il limite del
            // runtime di sistema: se WebKitGTK/GStreamer non espongono
            // WebRTC, il frontend mostra un errore in italiano e
            // indica di avviare la sessione dalla versione web. Su
            // Windows (WebView2) e macOS (WKWebView) WebRTC è già
            // disponibile.
            #[cfg(target_os = "linux")]
            {
                use webkit2gtk::{SettingsExt, WebViewExt};
                let _ = window.with_webview(|platform| {
                    if let Some(settings) = platform.inner().settings() {
                        settings.set_enable_webrtc(true);
                        settings.set_enable_media_stream(true);
                    }
                });
            }
            #[cfg(not(target_os = "linux"))]
            let _ = window;
        })
        .on_navigation(navigation_handler(app.clone()))
        .on_new_window(new_window_handler(app.clone(), "main".to_string()))
}

/// Apre la finestra principale o la riporta in primo piano. Serve
/// anche dopo la sua chiusura: se restano aperti solo pannelli/vista
/// giocatori, un doppio clic su una campagna (o la riapertura da Dock
/// su macOS) deve ricrearla, altrimenti il file accodato non viene mai
/// consegnato e l'app sembra morta. Alla ricreazione il frontend non
/// è ancora pronto: `main_ready` riparte da falso così le campagne in
/// coda aspettano `frontend_ready`.
fn create_or_focus_main(app: &AppHandle) -> Result<(), String> {
    let _guard = WINDOW_CREATION_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    if let Some(main) = app.get_webview_window("main") {
        focus_window(&main);
        return Ok(());
    }
    app.state::<PendingCampaigns>()
        .main_ready
        .store(false, Ordering::SeqCst);
    let window = main_window_builder(app)
        .build()
        .map_err(|e| format!("Impossibile aprire la finestra principale: {e}"))?;
    focus_window(&window);
    Ok(())
}

#[derive(Clone, Serialize)]
struct WindowClosedEvent {
    label: String,
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Helper aggiornamento (4.3.0): copia dell'eseguibile fuori dal
    // bundle, lanciata da install_update_and_restart. Installa e
    // riapre Braciere senza avviare Tauri né la single-instance.
    if let Some(code) = update::run_update_helper_if_requested() {
        std::process::exit(code);
    }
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
        } else {
            // Principale chiusa (restano pannelli/giocatori): ricreala
            // su un thread del runtime, non in questo callback — su
            // Windows creare una webview dal thread principale può
            // andare in deadlock (wry#583), come per i comandi sincroni.
            let app = app.clone();
            tauri::async_runtime::spawn(async move {
                if let Err(e) = create_or_focus_main(&app) {
                    eprintln!("Braciere: {e}");
                }
            });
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
            save_campaign_path,
            list_recent_campaigns,
            frontend_ready,
            open_player_window,
            open_panel_window,
            close_panel_window,
            remember_panel_size,
            resize_panel_window,
            relay_storage,
            request_storage_sync,
            relay_broadcast,
            relay_window_message,
            close_player_window,
            save_file,
            open_external,
            update::check_for_updates,
            update::download_update,
            update::open_downloaded_update,
            update::install_update_and_restart
        ])
        .setup(|app| {
            // Capability minima della vista giocatori (sola lettura),
            // separata da quella di principale/pannelli in
            // capabilities/default.json. Se la registrazione fallisce
            // l'app non parte: meglio un errore esplicito che una vista
            // giocatori muta in silenzio.
            app.add_capability(PLAYER_CAPABILITY)?;
            let handle = app.handle().clone();

            main_window_builder(&handle).build()?;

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
        match &event {
            // Finestra distrutta: avvisa le altre (il ponte aggiorna
            // `closed` sulle finestre fittizie restituite da
            // window.open, altrimenti il frontend crede la vista
            // giocatori/pannello ancora aperti dopo la chiusura
            // manuale) e, se era la principale, azzera lo stato di
            // prontezza/dedupe per la sua eventuale ricreazione.
            tauri::RunEvent::WindowEvent {
                label,
                event: tauri::WindowEvent::Destroyed,
                ..
            } => {
                if label == "main" {
                    app_handle
                        .state::<PendingCampaigns>()
                        .main_ready
                        .store(false, Ordering::SeqCst);
                    relay_dedupe_clear();
                }
                for other in app_handle.webview_windows().keys() {
                    if other != label {
                        let _ = app_handle.emit_to(
                            other.as_str(),
                            "braciere://window-closed",
                            WindowClosedEvent {
                                label: label.clone(),
                            },
                        );
                    }
                }
            }
            // Apertura da doppio clic su macOS: il sistema consegna gli URL.
            #[cfg(target_os = "macos")]
            tauri::RunEvent::Opened { urls } => {
                for url in urls {
                    if let Ok(path) = url.to_file_path() {
                        if is_braciere_path(&path) {
                            open_campaign_from_path(app_handle, &path);
                        }
                    }
                }
                if let Err(e) = create_or_focus_main(app_handle) {
                    eprintln!("Braciere: {e}");
                }
            }
            // Click sull'icona nel Dock senza finestre visibili: senza
            // questo gestore, chiusa la principale l'app restava senza
            // finestra e senza modo di riaprirla.
            #[cfg(target_os = "macos")]
            tauri::RunEvent::Reopen {
                has_visible_windows,
                ..
            } => {
                if !has_visible_windows || app_handle.get_webview_window("main").is_none() {
                    if let Err(e) = create_or_focus_main(app_handle) {
                        eprintln!("Braciere: {e}");
                    }
                }
            }
            _ => {}
        }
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
            assert!(w >= 460.0 && (h >= 700.0 || panel == "orologio"));
            let (min_w, min_h) = panel_min_size(panel);
            assert!(min_w < w && min_h < h);
        }
        assert!(PANELS.contains(&"mappa"));
        assert!(!PANELS.contains(&"archivio"));
    }

    #[test]
    fn pannello_incantesimi_noto_e_mutabile() {
        assert_eq!(PANELS.len(), 11);
        assert!(PANELS.contains(&"incantesimi"));
        assert_eq!(
            panel_title("incantesimi"),
            "Braciere — Compendio incantesimi"
        );
        assert_eq!(panel_size("incantesimi"), (620.0, 860.0));
        assert!(label_can_mutate("panel-incantesimi"));
        assert!(PANELS.contains(&"diario"));
        assert_eq!(panel_title("diario"), "Braciere — Diario e generatori");
        assert_eq!(panel_size("diario"), (620.0, 860.0));
        assert!(label_can_mutate("panel-diario"));
        assert!(PANELS.contains(&"guida"));
        assert_eq!(panel_title("guida"), "Braciere — Guida del DM");
        assert_eq!(panel_size("guida"), (620.0, 860.0));
        assert!(label_can_mutate("panel-guida"));
        assert!(label_can_mutate("main"));
        assert!(!label_can_mutate("player"));
        assert!(!label_can_mutate("panel-archivio"));
    }

    #[test]
    fn finestra_dadi_compatta_e_dimensioni_ricordate() {
        assert_eq!(panel_size("dadi"), (480.0, 720.0));
        assert_eq!(panel_min_size("dadi"), (320.0, 420.0));
        // 2.1.0: nessun tetto d'uso — misure da schermo grande,
        // ultrawide e span multi-monitor passano intatte per ogni
        // pannello (prima: taglio a 2400×1800).
        for panel in PANELS {
            assert_eq!(sanitize_panel_size(panel, 3840.0, 2160.0), (3840.0, 2160.0));
            assert_eq!(sanitize_panel_size(panel, 7680.0, 2160.0), (7680.0, 2160.0));
        }
        assert_eq!(
            sanitize_panel_size("dadi", 5120.0, 1440.0),
            (5120.0, 1440.0)
        );
        // Solo valori impossibili vengono corretti: sotto il minimo si
        // sale al minimo del pannello, non finiti/non positivi tornano
        // al default, oltre la guardia anti-corruzione si scende a
        // quella (mai un valore assurdo al sistema operativo).
        assert_eq!(sanitize_panel_size("dadi", 100.0, 100.0), (320.0, 420.0));
        assert_eq!(sanitize_panel_size("schede", 100.0, 100.0), (340.0, 400.0));
        assert_eq!(
            sanitize_panel_size("dadi", f64::NAN, f64::INFINITY),
            (480.0, 720.0)
        );
        assert_eq!(sanitize_panel_size("dadi", 0.0, -50.0), (480.0, 720.0));
        assert_eq!(
            sanitize_panel_size("dadi", 99999.0, 99999.0),
            (PANEL_SIZE_SANITY_MAX, PANEL_SIZE_SANITY_MAX)
        );
        let dir = temp_dir("panel-sizes");
        assert!(load_panel_sizes_from(&dir).is_empty());
        save_panel_size_to(&dir, "dadi", 640.0, 900.0).expect("salva dimensione");
        save_panel_size_to(&dir, "schede", 700.0, 800.0).expect("salva altra");
        let loaded = load_panel_sizes_from(&dir);
        assert_eq!(loaded.get("dadi"), Some(&(640.0, 900.0)));
        assert_eq!(loaded.get("schede"), Some(&(700.0, 800.0)));
        // Misura grande ricordata e ritrovata intatta, senza tagli.
        save_panel_size_to(&dir, "dadi", 3840.0, 2160.0).expect("salva grande");
        let loaded = load_panel_sizes_from(&dir);
        assert_eq!(loaded.get("dadi"), Some(&(3840.0, 2160.0)));
        assert!(save_panel_size_to(&dir, "archivio", 1.0, 1.0).is_err());
        // File corrotto o pannelli sconosciuti: ignorati, mai panic.
        // Valori impossibili nel file: corretti, non propagati.
        std::fs::write(
            panel_sizes_path(&dir),
            "{\"dadi\":[500,700],\"archivio\":[1,1],\"schede\":\"x\",\
             \"mappa\":[-10,99999]}",
        )
        .expect("scrive file misto");
        let loaded = load_panel_sizes_from(&dir);
        assert_eq!(loaded.get("dadi"), Some(&(500.0, 700.0)));
        assert_eq!(loaded.get("mappa"), Some(&(1280.0, PANEL_SIZE_SANITY_MAX)));
        assert!(!loaded.contains_key("archivio"));
        assert!(!loaded.contains_key("schede"));
        std::fs::write(panel_sizes_path(&dir), "non-json").expect("scrive corrotto");
        assert!(load_panel_sizes_from(&dir).is_empty());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn resize_programmatico_non_rimpicciolisce_mai() {
        // Crescita editor da finestra compatta: applicata e tracciata.
        let (apply, tracked) = panel_resize_decision((480.0, 720.0), (560.0, 900.0), None);
        assert_eq!(apply, Some((560.0, 900.0)));
        let tracked = tracked.expect("crescita tracciata");
        assert_eq!(tracked.baseline, (480.0, 720.0));
        assert_eq!(tracked.applied, (560.0, 900.0));
        // Chiusura editor senza resize manuali: ritorno alla baseline.
        let (apply, next) = panel_resize_decision((560.0, 900.0), (480.0, 720.0), Some(tracked));
        assert_eq!(apply, Some((480.0, 720.0)));
        assert_eq!(next, None);
        // Arrotondamenti di scala entro tolleranza: ritorno ammesso.
        let (apply, _) = panel_resize_decision((561.0, 899.0), (480.0, 720.0), Some(tracked));
        assert_eq!(apply, Some((480.0, 720.0)));
        // Mauro ha ingrandito a mano con l'editor aperto: la chiusura
        // non deve rimpicciolire, e il ciclo si chiude.
        let (apply, next) = panel_resize_decision((1400.0, 1000.0), (480.0, 720.0), Some(tracked));
        assert_eq!(apply, None);
        assert_eq!(next, None);
        // Mauro ha rimpicciolito a mano: niente ritorno forzato.
        let (apply, next) = panel_resize_decision((400.0, 600.0), (480.0, 720.0), Some(tracked));
        assert_eq!(apply, None);
        assert_eq!(next, None);
        // Finestra già più grande del target editor: nessuna crescita
        // richiesta dal frontend, ma se arrivasse un rimpicciolimento
        // senza ciclo tracciato va rifiutato.
        let (apply, next) = panel_resize_decision((2000.0, 1000.0), (560.0, 900.0), None);
        assert_eq!(apply, None);
        assert_eq!(next, None);
        // Finestra larga ma bassa: cresce solo in altezza, la larghezza
        // scelta da Mauro non viene toccata; baseline = misura vera.
        let (apply, tracked) = panel_resize_decision((2000.0, 700.0), (560.0, 900.0), None);
        assert_eq!(apply, Some((2000.0, 900.0)));
        let tracked = tracked.expect("crescita tracciata");
        assert_eq!(tracked.baseline, (2000.0, 700.0));
        let (apply, _) = panel_resize_decision((2000.0, 900.0), (2000.0, 700.0), Some(tracked));
        assert_eq!(apply, Some((2000.0, 700.0)));
        // Doppia crescita nello stesso ciclo: baseline originale
        // conservata, ritorno a quella.
        let (_, tracked) = panel_resize_decision((480.0, 720.0), (560.0, 900.0), None);
        let (apply, tracked) = panel_resize_decision((560.0, 900.0), (700.0, 1000.0), tracked);
        assert_eq!(apply, Some((700.0, 1000.0)));
        let tracked = tracked.expect("crescita tracciata");
        assert_eq!(tracked.baseline, (480.0, 720.0));
        // Misura uguale: nessun intervento, ciclo invariato.
        let (apply, next) = panel_resize_decision((700.0, 1000.0), (700.0, 1000.0), Some(tracked));
        assert_eq!(apply, None);
        assert_eq!(next, Some(tracked));
    }

    #[test]
    fn relay_broadcast_filtra_player_e_canali() {
        // Stato DM completo: mai alla vista giocatori.
        assert!(!broadcast_visible_to("braciere-pannelli", "player"));
        assert!(broadcast_visible_to("braciere-pannelli", "main"));
        assert!(broadcast_visible_to("braciere-pannelli", "panel-schede"));
        // Snapshot/richieste giocatori: può raggiungere il player.
        assert!(broadcast_visible_to("braciere-giocatori", "player"));
        // Aspetto (solo colori/skin): raggiunge pannelli e player.
        assert!(broadcast_visible_to("braciere-aspetto", "panel-dadi"));
        assert!(broadcast_visible_to("braciere-aspetto", "player"));
        // Invito/QR: ammesso tra finestre DM, mai alla vista giocatori.
        assert!(broadcast_channel_allowed("braciere-slice-g-invito"));
        assert!(broadcast_visible_to("braciere-slice-g-invito", "main"));
        assert!(broadcast_visible_to("braciere-slice-g-invito", "panel-invito"));
        assert!(!broadcast_visible_to("braciere-slice-g-invito", "player"));
        // Canali fuori allowlist: rifiutati ovunque.
        assert!(!broadcast_channel_allowed("altro-canale"));
        assert!(!broadcast_visible_to("altro-canale", "main"));
        assert!(!broadcast_visible_to("altro-canale", "player"));
    }

    #[test]
    fn relay_window_message_destinatari_validi() {
        assert!(valid_message_target("player"));
        assert!(valid_message_target("main"));
        assert!(valid_message_target("panel-mappa"));
        assert!(valid_message_target("panel-incantesimi"));
        assert!(valid_message_target("panel-diario"));
        assert!(!valid_message_target("panel-archivio"));
        assert!(!valid_message_target(""));
        assert!(!valid_message_target("player2"));
    }

    #[test]
    fn dedupe_relay_storage_e_ripubblicazione() {
        let mut dedupe = RelayDedupe::default();
        let stato = Some("{\"hp\":10}".to_string());
        assert!(dedupe.should_relay("main", "braciere-tavolo-v1", &stato));
        // Identico dallo stesso mittente: non reinviare.
        assert!(!dedupe.should_relay("main", "braciere-tavolo-v1", &stato));
        // Stesso valore da un'altra finestra: passa.
        assert!(dedupe.should_relay("panel-schede", "braciere-tavolo-v1", &stato));
        // Valore cambiato: passa; rimozione: passa una volta sola.
        let nuovo = Some("{\"hp\":7}".to_string());
        assert!(dedupe.should_relay("main", "braciere-tavolo-v1", &nuovo));
        assert!(dedupe.should_relay("main", "braciere-tavolo-v1", &None));
        assert!(!dedupe.should_relay("main", "braciere-tavolo-v1", &None));
        // Ripubblicazione su richiesta: dopo clear tutto ripassa.
        dedupe.clear();
        assert!(dedupe.should_relay("main", "braciere-tavolo-v1", &nuovo));
        assert_ne!(fnv1a64(b"a"), fnv1a64(b"b"));
        assert_eq!(fnv1a64(b"braciere"), fnv1a64(b"braciere"));
    }

    #[test]
    fn rate_limit_richiesta_sincronizzazione() {
        assert!(sync_request_allowed(None, 1_000));
        assert!(!sync_request_allowed(Some(1_000), 1_100));
        assert!(!sync_request_allowed(Some(1_000), 1_799));
        // La seconda richiesta del ponte a ~1,2 s passa.
        assert!(sync_request_allowed(Some(1_000), 2_200));
        assert!(sync_request_allowed(Some(1_000), 1_800));
    }

    #[test]
    fn autosave_scrive_sul_file_e_backup() {
        let dir = temp_dir("autosave-file");
        let backups = dir.join("backups");
        let file = dir.join("La Cripta.braciere");
        std::fs::write(&file, "vecchio").unwrap();
        let backup = autosave_file_to(&backups, &file, "nuovo", 1_700_000_000_123, 20).unwrap();
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "nuovo");
        // Il backup conserva il contenuto PRECEDENTE sostituito.
        assert_eq!(std::fs::read_to_string(&backup).unwrap(), "vecchio");
        // Estensione sbagliata: rifiutato, file intatto.
        let altro = dir.join("note.txt");
        std::fs::write(&altro, "x").unwrap();
        assert!(autosave_file_to(&backups, &altro, "y", 1_700_000_000_124, 20).is_err());
        assert_eq!(std::fs::read_to_string(&altro).unwrap(), "x");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn sanitize_stem_ripulisce_nomi() {
        assert_eq!(sanitize_stem("La Cripta"), "La Cripta");
        assert_eq!(sanitize_stem("../../etc/passwd"), "passwd");
        assert_eq!(
            sanitize_stem("C:\\campagne\\Mia: Campagna?"),
            "Mia_ Campagna"
        );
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
        let base: i64 = 1_700_000_000_000;
        for i in 0..25 {
            autosave_to_dir(&dir, "La Cripta", &format!("v{i}"), base + i, 20).unwrap();
        }
        // Backup di un'altra campagna: non deve essere toccato.
        autosave_to_dir(&dir, "Altra", "x", base - 500, 20).unwrap();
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
        assert!(names
            .iter()
            .any(|n| n == &format!("La Cripta-{}.braciere", base + 24)));
        assert!(!names
            .iter()
            .any(|n| n == &format!("La Cripta-{base}.braciere")));
        assert!(names
            .iter()
            .any(|n| n == &format!("Altra-{}.braciere", base - 500)));
        assert!(names.iter().any(|n| n == "La Cripta-note.braciere"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn backup_stesso_timestamp_non_sovrascrive() {
        let dir = temp_dir("backup-collision");
        let a = autosave_to_dir(&dir, "Campagna", "a", 1_700_000_000_042, 20).unwrap();
        let b = autosave_to_dir(&dir, "Campagna", "b", 1_700_000_000_042, 20).unwrap();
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

    #[test]
    fn backup_prefisso_a_contro_a_123() {
        let ts = 1_700_000_000_000i64;
        // Backup di «A-123» non è un backup di «A» (e viceversa).
        assert_eq!(backup_timestamp(&format!("A-123-{ts}.braciere"), "A"), None);
        assert_eq!(
            backup_timestamp(&format!("A-123-{ts}.braciere"), "A-123"),
            Some(ts)
        );
        assert_eq!(backup_timestamp(&format!("A-{ts}.braciere"), "A"), Some(ts));
        assert_eq!(
            backup_timestamp(&format!("A-{ts}-2.braciere"), "A"),
            Some(ts)
        );
        // Timestamp non a 13 cifre o contatore sporco: non è un backup.
        assert_eq!(backup_timestamp("A-123.braciere", "A"), None);
        assert_eq!(backup_timestamp(&format!("A-{ts}-x.braciere"), "A"), None);
        assert_eq!(backup_timestamp(&format!("A-{ts}-1-2.braciere"), "A"), None);
    }

    #[test]
    fn tmp_unici_e_scritture_concorrenti() {
        let dir = temp_dir("tmp-unici");
        let path = dir.join("campagna.braciere");
        let mut seen = std::collections::HashSet::new();
        for _ in 0..1000 {
            assert!(seen.insert(unique_tmp_path(&path)));
        }
        // Scritture concorrenti sullo stesso file: nessuna fallisce,
        // il risultato è uno dei contenuti, nessun residuo .tmp-.
        let handles: Vec<_> = (0..8)
            .map(|i| {
                let path = path.clone();
                std::thread::spawn(move || write_atomic(&path, format!("contenuto-{i}").as_bytes()))
            })
            .collect();
        for h in handles {
            h.join().unwrap().unwrap();
        }
        let final_text = std::fs::read_to_string(&path).unwrap();
        assert!(final_text.starts_with("contenuto-"));
        let leftovers: Vec<_> = std::fs::read_dir(&dir)
            .unwrap()
            .flatten()
            .filter(|e| e.file_name().to_string_lossy().contains(".tmp-"))
            .collect();
        assert!(leftovers.is_empty());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn sanitize_export_nomi_windows() {
        assert_eq!(sanitize_export_name("scheda.pdf"), "scheda.pdf");
        assert_eq!(sanitize_export_name("../../etc/passwd"), "passwd");
        assert_eq!(sanitize_export_name("C:\\temp\\CON.txt"), "_CON.txt");
        assert_eq!(sanitize_export_name("con"), "_con");
        assert_eq!(sanitize_export_name("COM1.json"), "_COM1.json");
        assert_eq!(sanitize_export_name("lpt9"), "_lpt9");
        assert_eq!(sanitize_export_name("COM10.json"), "COM10.json");
        assert_eq!(
            sanitize_export_name("mappa:finale?.png"),
            "mappa_finale_.png"
        );
        assert_eq!(sanitize_export_name("nome.txt   "), "nome.txt");
        assert_eq!(sanitize_export_name("nome..."), "nome");
        assert_eq!(sanitize_export_name("   "), "braciere-export");
        assert_eq!(sanitize_export_name("..."), "braciere-export");
        let long = format!("{}.json", "a".repeat(300));
        let sanitized = sanitize_export_name(&long);
        assert!(sanitized.chars().count() <= 180);
        assert!(sanitized.ends_with(".json"));
    }

    #[test]
    fn validazione_url_esterni_e_navigazione() {
        assert!(validate_external_url("https://example.com/x").is_ok());
        assert!(validate_external_url("HTTPS://example.com").is_ok());
        assert!(validate_external_url("Http://example.com").is_ok());
        assert!(validate_external_url("MAILTO:mauro@example.com").is_ok());
        assert!(validate_external_url("javascript:alert(1)").is_err());
        assert!(validate_external_url("file:///etc/passwd").is_err());
        assert!(validate_external_url("https:example.com").is_err());
        assert!(validate_external_url("https://exa mple.com").is_err());
        assert!(validate_external_url("").is_err());

        assert_eq!(
            navigation_decision("tauri", Some("localhost")),
            NavigationDecision::Allow
        );
        assert_eq!(
            navigation_decision("http", Some("tauri.localhost")),
            NavigationDecision::Allow
        );
        assert_eq!(
            navigation_decision("https", Some("example.com")),
            NavigationDecision::External
        );
        assert_eq!(
            navigation_decision("mailto", None),
            NavigationDecision::External
        );
        assert_eq!(navigation_decision("file", None), NavigationDecision::Deny);
    }

    #[test]
    fn player_sola_lettura_e_relay_filtrato() {
        assert!(label_can_mutate("main"));
        assert!(label_can_mutate("panel-mappa"));
        assert!(label_can_mutate("panel-sessione"));
        assert!(!label_can_mutate("player"));
        assert!(!label_can_mutate("panel-archivio"));
        assert!(!label_can_mutate("sconosciuta"));

        // Al player solo snapshot/richiesta, mai stato DM o percorsi.
        assert!(relay_key_visible_to(
            "braciere-vista-giocatori-v1",
            "player"
        ));
        assert!(relay_key_visible_to(
            "braciere-vista-giocatori-richiesta-v1",
            "player"
        ));
        assert!(!relay_key_visible_to("braciere-tavolo-v1", "player"));
        assert!(!relay_key_visible_to("braciere-campagna-path-v1", "player"));
        assert!(!relay_key_visible_to("braciere-ui-v1", "player"));
        // Aspetto: tema/impostazioni anche al player (solo colori);
        // slice-B intero mai al player (livelli/effetti DM), si ai pannelli.
        assert!(relay_key_visible_to("braciere-tema-v1", "player"));
        assert!(relay_key_visible_to("braciere-impostazioni-v1", "player"));
        assert!(!relay_key_visible_to("braciere-30-slice-b-v1", "player"));
        assert!(relay_key_visible_to("braciere-tema-v1", "panel-dadi"));
        assert!(relay_key_visible_to(
            "braciere-impostazioni-v1",
            "panel-mappa"
        ));
        assert!(relay_key_visible_to(
            "braciere-30-slice-b-v1",
            "panel-schede"
        ));
        // Battito sessione: visibile a main e pannelli, mai al player.
        assert!(relay_key_visible_to("braciere-sessione-stato-v1", "main"));
        assert!(relay_key_visible_to(
            "braciere-sessione-stato-v1",
            "panel-sessione"
        ));
        assert!(!relay_key_visible_to(
            "braciere-sessione-stato-v1",
            "player"
        ));
        // Main e pannelli ricevono tutte le chiavi in allowlist.
        assert!(relay_key_visible_to("braciere-tavolo-v1", "main"));
        assert!(relay_key_visible_to("braciere-tavolo-v1", "panel-mappa"));
        // Fuori allowlist: nessuno.
        assert!(!relay_key_visible_to("altra-chiave", "main"));
        assert!(!relay_key_allowed("braciere-altro-v1"));
    }

    #[test]
    fn recenti_ordine_apertura_e_registro_corrotto() {
        let dir = temp_dir("recents-ordine");
        let a = dir.join("A.braciere");
        let b = dir.join("B.braciere");
        std::fs::write(&a, "{}").unwrap();
        std::fs::write(&b, "{}").unwrap();
        // B toccato dopo A (mtime più recente), ma l'ordine di apertura
        // dice A prima: clean_recents non deve riordinare per mtime.
        std::fs::write(&b, "{\"x\":1}").unwrap();
        let input = vec![
            RecentCampaign {
                name: "A".into(),
                path: a.display().to_string(),
                modified: 1,
            },
            RecentCampaign {
                name: "B".into(),
                path: b.display().to_string(),
                modified: 2,
            },
            // Doppione di A: deduplicato.
            RecentCampaign {
                name: "A".into(),
                path: a.display().to_string(),
                modified: 3,
            },
        ];
        let cleaned = clean_recents(input);
        assert_eq!(cleaned.len(), 2);
        assert_eq!(cleaned[0].name, "A");
        assert_eq!(cleaned[1].name, "B");

        // Registro corrotto: conservato in .corrotto, non azzerato.
        std::fs::write(recents_registry_path(&dir), "{non-json").unwrap();
        assert!(load_recents_from(&dir).is_empty());
        let corrupt = dir.join("recent-campaigns.json.corrotto");
        assert_eq!(std::fs::read_to_string(&corrupt).unwrap(), "{non-json");
        assert!(!recents_registry_path(&dir).exists());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn base64_troppo_grande_rifiutato_prima_decode() {
        assert!(check_base64_size(1024).is_ok());
        assert!(check_base64_size(MAX_EXPORT_BYTES * 2).is_err());
    }

    #[test]
    fn nomi_riservati_windows_e_tetti_in_byte() {
        // Nome campagna riservato: «CON.braciere» non è creabile su Windows.
        assert_eq!(sanitize_stem("CON"), "_CON");
        assert_eq!(sanitize_stem("nul"), "_nul");
        assert_eq!(sanitize_stem("COM1"), "_COM1");
        assert_eq!(suggested_campaign_filename("PRN"), "_PRN.braciere");
        assert!(is_windows_reserved_stem("COM¹"));
        assert!(is_windows_reserved_stem("lpt³"));
        assert!(!is_windows_reserved_stem("COM10"));
        assert!(!is_windows_reserved_stem("CONSOLE"));
        // Tetto in byte: stem multibyte resta entro 120 byte (+ backup).
        let emoji = sanitize_stem(&"🎲".repeat(100));
        assert!(emoji.len() <= 120, "stem {} byte", emoji.len());
        let export = sanitize_export_name(&format!("{}.png", "🎲".repeat(100)));
        assert!(export.len() <= 180, "export {} byte", export.len());
        assert!(export.ends_with(".png"));
        // Niente file nascosti suggeriti per gli export.
        assert_eq!(sanitize_export_name(".nascosto.json"), "nascosto.json");
        assert_eq!(sanitize_export_name("..json"), "json");
    }

    #[test]
    fn salvataggio_estensione_forzata_non_sovrascrive_in_silenzio() {
        let dir = temp_dir("save-ext");
        // Scelto nome.json, nome.braciere esiste già: rifiuta, intatto.
        std::fs::write(dir.join("nome.braciere"), "vecchia").unwrap();
        assert!(resolve_save_campaign_path(&dir.join("nome.json")).is_err());
        assert_eq!(
            std::fs::read_to_string(dir.join("nome.braciere")).unwrap(),
            "vecchia"
        );
        // Selezionato direttamente il .braciere: sovrascrittura confermata.
        assert_eq!(
            resolve_save_campaign_path(&dir.join("nome.braciere")).unwrap(),
            dir.join("nome.braciere")
        );
        // Nessun file in conflitto: estensione forzata come prima.
        assert_eq!(
            resolve_save_campaign_path(&dir.join("nuova.json")).unwrap(),
            dir.join("nuova.braciere")
        );
        assert_eq!(
            resolve_save_campaign_path(&dir.join("nuova")).unwrap(),
            dir.join("nuova.braciere")
        );
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[cfg(unix)]
    #[test]
    fn scrittura_atomica_segue_symlink_e_conserva_permessi() {
        use std::os::unix::fs::PermissionsExt;
        let dir = temp_dir("symlink");
        let target = dir.join("vera.braciere");
        std::fs::write(&target, "uno").unwrap();
        std::fs::set_permissions(&target, std::fs::Permissions::from_mode(0o640)).unwrap();
        let link = dir.join("collegata.braciere");
        std::os::unix::fs::symlink(&target, &link).unwrap();
        write_atomic(&link, b"due").unwrap();
        // Il link resta un link e il file puntato è aggiornato.
        assert!(std::fs::symlink_metadata(&link)
            .unwrap()
            .file_type()
            .is_symlink());
        assert_eq!(std::fs::read_to_string(&target).unwrap(), "due");
        assert_eq!(
            std::fs::metadata(&target).unwrap().permissions().mode() & 0o777,
            0o640
        );
        // Link penzolante: crea la destinazione, il link diventa valido.
        let dangling_target = dir.join("futura.braciere");
        let dangling = dir.join("penzolante.braciere");
        std::os::unix::fs::symlink(&dangling_target, &dangling).unwrap();
        write_atomic(&dangling, b"tre").unwrap();
        assert_eq!(std::fs::read_to_string(&dangling_target).unwrap(), "tre");
        // Destinazione cartella: errore, nessun residuo temporaneo.
        let as_dir = dir.join("cartella.braciere");
        std::fs::create_dir_all(&as_dir).unwrap();
        assert!(write_atomic(&as_dir, b"x").is_err());
        let leftovers: Vec<_> = std::fs::read_dir(&dir)
            .unwrap()
            .flatten()
            .filter(|e| e.file_name().to_string_lossy().contains(".tmp-"))
            .collect();
        assert!(leftovers.is_empty());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn campagna_vuota_rifiutata_e_bom_rimosso() {
        assert!(check_contents_size("").is_err());
        assert!(check_contents_size("  \n ").is_err());
        assert!(check_contents_size("{}").is_ok());
        let dir = temp_dir("bom");
        let file = dir.join("Bom.braciere");
        std::fs::write(&file, "\u{feff}{\"nome\":\"Bom\"}").unwrap();
        let (_, contents) = read_campaign_file(&file).unwrap();
        assert_eq!(contents, "{\"nome\":\"Bom\"}");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn backup_maiuscole_cartelle_e_keep_minimo() {
        let ts = 1_700_000_000_000i64;
        // Filesystem Windows/macOS insensibile alle maiuscole.
        assert_eq!(
            backup_timestamp(&format!("CRIPTa-{ts}.BRACIERE"), "cripta"),
            Some(ts)
        );
        let dir = temp_dir("backup-keep");
        // Una cartella con nome da backup non occupa posti in rotazione.
        std::fs::create_dir_all(dir.join(format!("Campagna-{}.braciere", ts + 100))).unwrap();
        for i in 0..3 {
            autosave_to_dir(&dir, "Campagna", &format!("v{i}"), ts + i, 2).unwrap();
        }
        let files: Vec<_> = std::fs::read_dir(&dir)
            .unwrap()
            .flatten()
            .filter(|e| e.file_type().map(|t| t.is_file()).unwrap_or(false))
            .collect();
        assert_eq!(files.len(), 2);
        // keep=0 non cancella il backup appena scritto.
        let kept = autosave_to_dir(&dir, "Altra", "x", ts, 0).unwrap();
        assert!(kept.is_file());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn recenti_formato_vecchio_tetto_e_niente_riscrittura_inutile() {
        let dir = temp_dir("recents-robusti");
        let a = dir.join("A.braciere");
        std::fs::write(&a, "{}").unwrap();
        // Registro senza campo modified (versione vecchia): si legge.
        std::fs::write(
            recents_registry_path(&dir),
            format!(
                "[{{\"name\":\"Vecchio nome\",\"path\":{}}}]",
                serde_json::to_string(&a.display().to_string()).unwrap()
            ),
        )
        .unwrap();
        let loaded = load_recents_from(&dir);
        assert_eq!(loaded.len(), 1);
        assert_eq!(loaded[0].modified, 0);
        // Nome rinfrescato dal percorso in pulizia.
        let cleaned = clean_recents(loaded);
        assert_eq!(cleaned[0].name, "A");
        // Già in cima: touch non riscrive il registro (autosave frequente).
        save_recents_to(
            &dir,
            &[RecentCampaign {
                name: "A".into(),
                path: a.display().to_string(),
                modified: 42,
            }],
        )
        .unwrap();
        let before = std::fs::read_to_string(recents_registry_path(&dir)).unwrap();
        touch_recent_in(&dir, &a).unwrap();
        assert_eq!(
            std::fs::read_to_string(recents_registry_path(&dir)).unwrap(),
            before
        );
        // Registro oltre il tetto: conservato come corrotto, non caricato.
        std::fs::write(
            recents_registry_path(&dir),
            "x".repeat((MAX_RECENTS_REGISTRY_BYTES + 1) as usize),
        )
        .unwrap();
        assert!(load_recents_from(&dir).is_empty());
        assert!(dir.join("recent-campaigns.json.corrotto").exists());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn navigazione_localhost_non_e_origine_app_e_player_non_crea_finestre() {
        // Solo tauri.localhost resta nella webview; un server locale
        // va nel browser (niente ponte nativo in pagine localhost).
        assert_eq!(
            navigation_decision("http", Some("tauri.localhost")),
            NavigationDecision::Allow
        );
        assert_eq!(
            navigation_decision("http", Some("localhost")),
            NavigationDecision::External
        );
        assert_eq!(
            navigation_decision("http", Some("127.0.0.1")),
            NavigationDecision::External
        );
        assert_eq!(
            navigation_decision("https", Some("TAURI.LOCALHOST")),
            NavigationDecision::Allow
        );
        // window.open dalla vista giocatori non crea finestre DM.
        assert!(!new_window_creation_allowed("player"));
        assert!(new_window_creation_allowed("main"));
        assert!(new_window_creation_allowed("panel-mappa"));
        assert!(!new_window_creation_allowed("panel-archivio"));
    }

    #[test]
    fn posizionamento_finestre_multi_monitor_e_cascata() {
        // Monitor a sinistra del primario: coordinate negative valide,
        // la finestra resta su quel monitor (niente clamp a 0).
        let area = Some((-1920.0, 0.0, 1920.0, 1040.0));
        assert_eq!(
            clamp_window_position(-1400.0, 100.0, 620.0, 860.0, area),
            (-1400.0, 100.0)
        );
        // Cascata oltre il bordo destro/inferiore: rientra nell'area.
        assert_eq!(
            clamp_window_position(-100.0, 900.0, 620.0, 860.0, area),
            (-620.0, 180.0)
        );
        // Finestra più grande dell'area: origine dell'area.
        assert_eq!(
            clamp_window_position(50.0, 50.0, 2560.0, 1440.0, Some((0.0, 0.0, 1920.0, 1040.0))),
            (0.0, 0.0)
        );
        // Senza area nota: posizione invariata.
        assert_eq!(
            clamp_window_position(-500.0, -20.0, 620.0, 860.0, None),
            (-500.0, -20.0)
        );
    }

    #[test]
    fn coda_campagne_doppio_clic_limitata() {
        let pending = PendingCampaigns::default();
        for i in 0..(MAX_PENDING_CAMPAIGNS + 3) {
            let dropped = pending.enqueue(OpenCampaignEvent {
                name: format!("C{i}"),
                contents: "{}".into(),
            });
            assert_eq!(dropped, i >= MAX_PENDING_CAMPAIGNS);
        }
        let queue = pending.queue.lock().unwrap();
        assert_eq!(queue.len(), MAX_PENDING_CAMPAIGNS);
        // Scartate le più vecchie, resta l'ultima aperta.
        assert_eq!(queue.front().unwrap().name, "C3");
        assert_eq!(
            queue.back().unwrap().name,
            format!("C{}", MAX_PENDING_CAMPAIGNS + 2)
        );
    }

    #[test]
    fn config_versione_e_csp_sessione_giocatori() {
        // La versione in tauri.conf.json deve restare allineata a Cargo.
        let config: serde_json::Value = serde_json::from_str(include_str!("../tauri.conf.json"))
            .expect("tauri.conf.json valido");
        assert_eq!(config["version"].as_str(), Some(env!("CARGO_PKG_VERSION")));
        // CSP: la sessione giocatori (PeerJS/WebRTC) richiede solo il
        // broker pubblico di segnalazione e i server ICE di default
        // PeerJS; nessuna apertura generica.
        let csp = config["app"]["security"]["csp"]
            .as_str()
            .expect("CSP presente");
        let connect = csp
            .split(';')
            .map(str::trim)
            .find(|d| d.starts_with("connect-src "))
            .expect("connect-src presente");
        for allowed in [
            "wss://0.peerjs.com",
            "https://0.peerjs.com",
            // Endpoint credenziali TURN/cloud dell'utente: solo i
            // sottodomini dei servizi documentati (Worker Cloudflare
            // proprio e riserva Metered), mai https:/wss: generici.
            "https://*.workers.dev",
            "https://*.metered.live",
            "stun://stun.l.google.com:19302",
            "stun://stun1.l.google.com:19302",
            "stun://stun.cloudflare.com:3478",
            "turn://openrelay.metered.ca:80",
            "turn://openrelay.metered.ca:443",
            "turns://openrelay.metered.ca:443",
            "turn://eu-0.turn.peerjs.com:3478",
            "turn://us-0.turn.peerjs.com:3478",
            "turn://turn.cloudflare.com:3478",
            "turn://turn.cloudflare.com:80",
            "turn://turn.cloudflare.com:443",
            "turns://turn.cloudflare.com:443",
            "turn://*.metered.live:80",
            "turn://*.metered.live:443",
            "turns://*.metered.live:443",
        ] {
            assert!(
                connect.split_whitespace().any(|t| t == allowed),
                "connect-src deve contenere {allowed}: {connect}"
            );
        }
        for forbidden in ["*", "'unsafe-eval'", "https:", "wss:", "ws:"] {
            assert!(
                !connect.split_whitespace().any(|t| t == forbidden),
                "connect-src non deve contenere {forbidden}: {connect}"
            );
        }
        assert!(!csp.contains("'unsafe-eval'"));
    }
}
