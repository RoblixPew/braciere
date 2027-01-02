//! Relay WebSocket proprio (architettura §4.1, opzione A: percorso
//! garantito su 443, niente NAT da attraversare).
//!
//! Proprietà:
//! - stanze effimere per codice sessione ad alta entropia, con scadenza;
//! - **inoltro di byte opachi**: il payload è cifrato E2E, il relay legge
//!   solo un'intestazione di instradamento di 4 byte e non può leggere
//!   snapshot/chat/schede anche se compromesso;
//! - instradamento stretto: giocatore -> solo DM; DM -> tutti o un peer.
//!   Niente traffico giocatore->giocatore (i sussurri passano dal DM);
//! - tetti: giocatori per stanza, dimensione messaggio, rate per peer,
//!   numero stanze; nessuna persistenza (la campagna vive sul DM);
//! - frame di controllo del relay (peer connesso/disconnesso) con
//!   mittente `u32::MAX`, distinti dai frame E2E del DM (peer 0).
//!
//! Il binario self-host è `apps/relay`; l'equivalente Cloudflare Worker
//! (colla TypeScript dichiarata, non deployato: serve l'account del
//! proprietario) è in `apps/relay-cloudflare` con la stessa semantica.
//! TLS: il relay parla `ws://`; in produzione sta dietro HTTPS/WSS
//! (Cloudflare Worker o reverse proxy), mai esposto in chiaro su Internet.

use std::collections::HashMap;
use std::net::SocketAddr;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use futures_util::{SinkExt, StreamExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::mpsc;
use tokio_tungstenite::tungstenite::handshake::server::{ErrorResponse, Request, Response};
use tokio_tungstenite::tungstenite::http::StatusCode;
use tokio_tungstenite::tungstenite::Message;

// Costanti sul filo definite in `protocollo` (il client giocatore non
// compila questo modulo server): qui solo ri-esportate per compatibilità.
pub use crate::protocollo::{DEST_DM, DEST_TUTTI, MITTENTE_RELAY};

#[derive(Debug, Clone)]
pub struct ConfigRelay {
    pub max_stanze: usize,
    /// Peer per stanza inclusa la DM (12 giocatori + DM = 13).
    pub max_peer_stanza: usize,
    pub max_messaggio_byte: usize,
    pub scadenza_stanza: Duration,
    /// Messaggi al secondo per peer (finestra 1 s).
    pub rate_per_secondo: u32,
    /// Solo per i test: registra i payload inoltrati per provare che il
    /// relay è cieco. In produzione deve restare `false`.
    pub registra_payload_per_test: bool,
}

impl Default for ConfigRelay {
    fn default() -> Self {
        ConfigRelay {
            max_stanze: 256,
            max_peer_stanza: 13,
            max_messaggio_byte: 256 * 1024,
            scadenza_stanza: Duration::from_secs(12 * 3600),
            rate_per_secondo: 120,
            registra_payload_per_test: false,
        }
    }
}

/// Statistiche relay (sanificate: conteggi, mai contenuti).
#[derive(Debug, Default)]
pub struct StatisticheRelay {
    pub stanze_create: AtomicU64,
    pub messaggi_inoltrati: AtomicU64,
    pub byte_inoltrati: AtomicU64,
    pub messaggi_scartati: AtomicU64,
    /// Payload visti dal relay (solo se `registra_payload_per_test`).
    pub payload_registrati: Mutex<Vec<Vec<u8>>>,
}

struct Peer {
    tx: mpsc::UnboundedSender<Vec<u8>>,
    dm: bool,
}

struct Stanza {
    creata: Instant,
    prossimo_id: u32,
    peer: HashMap<u32, Peer>,
}

type Stanze = Arc<Mutex<HashMap<String, Stanza>>>;

fn frame_controllo(json: &str) -> Vec<u8> {
    let mut frame = Vec::with_capacity(4 + json.len());
    frame.extend_from_slice(&MITTENTE_RELAY.to_le_bytes());
    frame.extend_from_slice(json.as_bytes());
    frame
}

/// Avvia il relay su `addr` (usa porta 0 nei test). Restituisce
/// l'indirizzo effettivo, le statistiche e l'handle del task server.
pub async fn avvia_relay(
    addr: SocketAddr,
    config: ConfigRelay,
) -> Result<
    (
        SocketAddr,
        Arc<StatisticheRelay>,
        tokio::task::JoinHandle<()>,
    ),
    String,
> {
    let listener = TcpListener::bind(addr)
        .await
        .map_err(|e| format!("relay: bind {addr} fallito: {e}"))?;
    let effettivo = listener
        .local_addr()
        .map_err(|e| format!("relay: indirizzo locale: {e}"))?;
    let stanze: Stanze = Arc::new(Mutex::new(HashMap::new()));
    let stats = Arc::new(StatisticheRelay::default());
    let stats_task = stats.clone();
    let handle = tokio::spawn(async move {
        loop {
            match listener.accept().await {
                Ok((stream, _)) => {
                    let stanze = stanze.clone();
                    let config = config.clone();
                    let stats = stats_task.clone();
                    tokio::spawn(async move {
                        gestisci_connessione(stream, stanze, config, stats).await;
                    });
                }
                Err(_) => {
                    tokio::time::sleep(Duration::from_millis(50)).await;
                }
            }
        }
    });
    Ok((effettivo, stats, handle))
}

/// Analizza `/stanza/<CODICE>?ruolo=dm|giocatore`.
fn analizza_percorso(uri: &str) -> Option<(String, bool)> {
    let (percorso, query) = match uri.split_once('?') {
        Some((p, q)) => (p, q),
        None => (uri, ""),
    };
    let codice = percorso.strip_prefix("/stanza/")?;
    let codice = braciere_core::permessi::normalizza_codice_sessione(codice)?;
    let dm = query.split('&').any(|p| p == "ruolo=dm");
    Some((codice, dm))
}

async fn gestisci_connessione(
    stream: TcpStream,
    stanze: Stanze,
    config: ConfigRelay,
    stats: Arc<StatisticheRelay>,
) {
    let percorso = Arc::new(Mutex::new(None::<(String, bool)>));
    let percorso_cb = percorso.clone();
    let ws = tokio_tungstenite::accept_hdr_async(
        stream,
        move |req: &Request, risposta: Response| -> Result<Response, ErrorResponse> {
            match analizza_percorso(req.uri().path_and_query().map(|p| p.as_str()).unwrap_or("")) {
                Some(v) => {
                    *percorso_cb.lock().unwrap() = Some(v);
                    Ok(risposta)
                }
                None => {
                    let mut errore = ErrorResponse::new(Some(
                        "percorso non valido: /stanza/<CODICE>?ruolo=dm|giocatore".to_string(),
                    ));
                    *errore.status_mut() = StatusCode::NOT_FOUND;
                    Err(errore)
                }
            }
        },
    )
    .await;
    let ws = match ws {
        Ok(ws) => ws,
        Err(_) => return,
    };
    let (codice, dm) = match percorso.lock().unwrap().take() {
        Some(v) => v,
        None => return,
    };

    let (tx, mut rx) = mpsc::unbounded_channel::<Vec<u8>>();
    // Registrazione nella stanza (creazione effimera, scadenza, tetti).
    let peer_id = {
        let mut mappa = stanze.lock().unwrap();
        // Pulizia stanze scadute/vuote.
        mappa.retain(|_, s| s.creata.elapsed() < config.scadenza_stanza && !s.peer.is_empty());
        if !mappa.contains_key(&codice) && mappa.len() >= config.max_stanze {
            stats.messaggi_scartati.fetch_add(1, Ordering::Relaxed);
            return;
        }
        let stanza = mappa.entry(codice.clone()).or_insert_with(|| {
            stats.stanze_create.fetch_add(1, Ordering::Relaxed);
            Stanza {
                creata: Instant::now(),
                prossimo_id: 1,
                peer: HashMap::new(),
            }
        });
        if stanza.creata.elapsed() >= config.scadenza_stanza {
            stats.messaggi_scartati.fetch_add(1, Ordering::Relaxed);
            return;
        }
        if stanza.peer.len() >= config.max_peer_stanza {
            stats.messaggi_scartati.fetch_add(1, Ordering::Relaxed);
            return;
        }
        if dm && stanza.peer.values().any(|p| p.dm) {
            // Una sola DM per stanza.
            stats.messaggi_scartati.fetch_add(1, Ordering::Relaxed);
            return;
        }
        let id = if dm {
            0
        } else {
            let id = stanza.prossimo_id;
            stanza.prossimo_id += 1;
            id
        };
        stanza.peer.insert(id, Peer { tx, dm });
        id
    };

    let (mut sink, mut stream_ws) = ws.split();
    // Benvenuto relay + avviso alla DM (controllo, mittente 0).
    let benvenuto = frame_controllo(&format!(
        "{{\"controllo\":\"benvenuto_relay\",\"peer_id\":{peer_id},\"ruolo\":\"{}\"}}",
        if dm { "dm" } else { "giocatore" }
    ));
    let _ = sink.send(Message::Binary(benvenuto.into())).await;
    if !dm {
        invia_a(
            &stanze,
            &codice,
            DEST_DM,
            frame_controllo(&format!(
                "{{\"controllo\":\"peer_connesso\",\"peer_id\":{peer_id}}}"
            )),
        );
    }

    let mut finestra_inizio = Instant::now();
    let mut conteggio_finestra: u32 = 0;
    loop {
        tokio::select! {
            uscita = rx.recv() => {
                match uscita {
                    Some(frame) => {
                        if sink.send(Message::Binary(frame.into())).await.is_err() {
                            break;
                        }
                    }
                    None => break,
                }
            }
            entrata = stream_ws.next() => {
                match entrata {
                    Some(Ok(Message::Binary(dati))) => {
                        // Rate limit per peer.
                        if finestra_inizio.elapsed() >= Duration::from_secs(1) {
                            finestra_inizio = Instant::now();
                            conteggio_finestra = 0;
                        }
                        conteggio_finestra += 1;
                        if conteggio_finestra > config.rate_per_secondo
                            || dati.len() > config.max_messaggio_byte + 4
                            || dati.len() < 4
                        {
                            stats.messaggi_scartati.fetch_add(1, Ordering::Relaxed);
                            continue;
                        }
                        let dest = u32::from_le_bytes(dati[..4].try_into().unwrap());
                        let payload = &dati[4..];
                        // Instradamento stretto.
                        let consentito = if dm {
                            dest == DEST_TUTTI || dest != DEST_DM
                        } else {
                            dest == DEST_DM
                        };
                        if !consentito {
                            stats.messaggi_scartati.fetch_add(1, Ordering::Relaxed);
                            continue;
                        }
                        if config.registra_payload_per_test {
                            stats.payload_registrati.lock().unwrap().push(payload.to_vec());
                        }
                        let mut frame = Vec::with_capacity(4 + payload.len());
                        frame.extend_from_slice(&peer_id.to_le_bytes());
                        frame.extend_from_slice(payload);
                        let inoltrati = if dest == DEST_TUTTI {
                            inoltra_a_tutti(&stanze, &codice, peer_id, &frame)
                        } else if invia_a(&stanze, &codice, dest, frame) {
                            1
                        } else {
                            0
                        };
                        stats.messaggi_inoltrati.fetch_add(inoltrati, Ordering::Relaxed);
                        stats.byte_inoltrati
                            .fetch_add(payload.len() as u64 * inoltrati, Ordering::Relaxed);
                    }
                    Some(Ok(Message::Ping(dati))) => {
                        let _ = sink.send(Message::Pong(dati)).await;
                    }
                    Some(Ok(Message::Close(_))) | None => break,
                    Some(Ok(_)) => {
                        // Testo non ammesso: solo frame binari opachi.
                        stats.messaggi_scartati.fetch_add(1, Ordering::Relaxed);
                    }
                    Some(Err(_)) => break,
                }
            }
        }
    }

    // Uscita: rimuovi dalla stanza, avvisa la DM, stanza vuota = sparita.
    {
        let mut mappa = stanze.lock().unwrap();
        if let Some(stanza) = mappa.get_mut(&codice) {
            stanza.peer.remove(&peer_id);
            if stanza.peer.is_empty() {
                mappa.remove(&codice);
            }
        }
    }
    if !dm {
        invia_a(
            &stanze,
            &codice,
            DEST_DM,
            frame_controllo(&format!(
                "{{\"controllo\":\"peer_disconnesso\",\"peer_id\":{peer_id}}}"
            )),
        );
    }
}

fn invia_a(stanze: &Stanze, codice: &str, dest: u32, frame: Vec<u8>) -> bool {
    let mappa = stanze.lock().unwrap();
    match mappa.get(codice).and_then(|s| s.peer.get(&dest)) {
        Some(peer) => peer.tx.send(frame).is_ok(),
        None => false,
    }
}

fn inoltra_a_tutti(stanze: &Stanze, codice: &str, mittente: u32, frame: &[u8]) -> u64 {
    let mappa = stanze.lock().unwrap();
    let mut n = 0;
    if let Some(stanza) = mappa.get(codice) {
        for (id, peer) in &stanza.peer {
            if *id != mittente && peer.tx.send(frame.to_vec()).is_ok() {
                n += 1;
            }
        }
    }
    n
}
