//! Client di sessione (DM e giocatore): connessione WebSocket al relay +
//! canale E2E. API asincrona; la UI la guida da un thread dedicato con
//! runtime tokio, così l'interfaccia egui non si blocca mai sulla rete.

use futures_util::{SinkExt, StreamExt};
use tokio::net::TcpStream;
use tokio::sync::mpsc;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream};

use crate::crypto::{CanaleE2E, ChiaveSessione};
use crate::protocollo::{Messaggio, RuoloRichiesto, DEST_DM, DEST_TUTTI, MITTENTE_RELAY};

/// Evento in arrivo dalla connessione.
#[derive(Debug, Clone, PartialEq)]
pub enum EventoConnessione {
    /// Messaggio applicativo decifrato (mittente = peer id relay).
    Messaggio {
        mittente: u32,
        messaggio: Messaggio,
    },
    PeerConnesso(u32),
    PeerDisconnesso(u32),
    /// Connessione chiusa (relay irraggiungibile, stanza scaduta…).
    Chiusa,
}

/// Connessione attiva al relay con cifratura E2E.
pub struct Connessione {
    ws: WebSocketStream<MaybeTlsStream<TcpStream>>,
    canale: CanaleE2E,
    pub peer_id: u32,
    pub ruolo: RuoloRichiesto,
    /// Frame in attesa già letti durante la stretta di mano.
    in_attesa: std::collections::VecDeque<EventoConnessione>,
}

impl Connessione {
    /// Collega a `{relay_url}/stanza/<codice>?ruolo=…`. `relay_url` è
    /// `ws://127.0.0.1:8787` in locale o `wss://…` in produzione
    /// (Cloudflare Worker / reverse proxy TLS).
    pub async fn connetti(
        relay_url: &str,
        codice: &str,
        ruolo: RuoloRichiesto,
        chiave: &ChiaveSessione,
    ) -> Result<Self, String> {
        let ruolo_txt = match ruolo {
            RuoloRichiesto::Dm => "dm",
            RuoloRichiesto::Giocatore => "giocatore",
        };
        let url = format!(
            "{}/stanza/{}?ruolo={}",
            relay_url.trim_end_matches('/'),
            codice,
            ruolo_txt
        );
        let (mut ws, _) = tokio_tungstenite::connect_async(&url)
            .await
            .map_err(|e| format!("connessione al relay fallita: {e}"))?;
        // Primo frame: benvenuto del relay (controllo, non cifrato:
        // contiene solo il peer id assegnato).
        let peer_id = loop {
            match tokio::time::timeout(std::time::Duration::from_secs(10), ws.next()).await {
                Ok(Some(Ok(Message::Binary(dati)))) if dati.len() > 4 => {
                    let mittente = u32::from_le_bytes(dati[..4].try_into().unwrap());
                    if mittente == MITTENTE_RELAY {
                        let json: serde_json::Value =
                            serde_json::from_slice(&dati[4..]).unwrap_or_default();
                        if json["controllo"] == "benvenuto_relay" {
                            break json["peer_id"].as_u64().unwrap_or(0) as u32;
                        }
                    }
                }
                Ok(Some(Ok(Message::Ping(dati)))) => {
                    let _ = ws.send(Message::Pong(dati)).await;
                }
                _ => return Err("relay: nessun benvenuto (stanza piena o scaduta?)".into()),
            }
        };
        Ok(Connessione {
            ws,
            canale: CanaleE2E::nuovo(chiave, codice)?,
            peer_id,
            ruolo,
            in_attesa: std::collections::VecDeque::new(),
        })
    }

    async fn invia_frame(&mut self, dest: u32, messaggio: &Messaggio) -> Result<(), String> {
        let payload = self.canale.sigilla(messaggio)?;
        let mut frame = Vec::with_capacity(4 + payload.len());
        frame.extend_from_slice(&dest.to_le_bytes());
        frame.extend_from_slice(&payload);
        self.ws
            .send(Message::Binary(frame.into()))
            .await
            .map_err(|e| format!("invio al relay fallito: {e}"))
    }

    /// Giocatore -> DM.
    pub async fn invia_dm(&mut self, messaggio: &Messaggio) -> Result<(), String> {
        self.invia_frame(DEST_DM, messaggio).await
    }

    /// DM -> un giocatore.
    pub async fn invia_a(&mut self, peer_id: u32, messaggio: &Messaggio) -> Result<(), String> {
        self.invia_frame(peer_id, messaggio).await
    }

    /// DM -> tutti i giocatori (broadcast relay). Attenzione: usare solo
    /// per messaggi identici per tutti (chat/handout/ping/esito tiro):
    /// snapshot/delta con PV vanno per destinatario con `invia_a`.
    pub async fn invia_tutti(&mut self, messaggio: &Messaggio) -> Result<(), String> {
        self.invia_frame(DEST_TUTTI, messaggio).await
    }

    /// Prossimo evento (attende). `EventoConnessione::Chiusa` a fine flusso.
    pub async fn ricevi(&mut self) -> EventoConnessione {
        if let Some(evento) = self.in_attesa.pop_front() {
            return evento;
        }
        loop {
            match self.ws.next().await {
                Some(Ok(Message::Binary(dati))) if dati.len() > 4 => {
                    let mittente = u32::from_le_bytes(dati[..4].try_into().unwrap());
                    if mittente == MITTENTE_RELAY {
                        let json: serde_json::Value =
                            serde_json::from_slice(&dati[4..]).unwrap_or_default();
                        let peer = json["peer_id"].as_u64().unwrap_or(0) as u32;
                        match json["controllo"].as_str() {
                            Some("peer_connesso") => return EventoConnessione::PeerConnesso(peer),
                            Some("peer_disconnesso") => {
                                return EventoConnessione::PeerDisconnesso(peer)
                            }
                            _ => continue,
                        }
                    }
                    match self.canale.apri(&dati[4..]) {
                        Ok(messaggio) => {
                            return EventoConnessione::Messaggio {
                                mittente,
                                messaggio,
                            }
                        }
                        // Frame non autentico/replay: scartato in silenzio
                        // (niente oracoli, niente crash).
                        Err(_) => continue,
                    }
                }
                Some(Ok(Message::Ping(dati))) => {
                    let _ = self.ws.send(Message::Pong(dati)).await;
                }
                Some(Ok(Message::Close(_))) | None => return EventoConnessione::Chiusa,
                Some(Ok(_)) => continue,
                Some(Err(_)) => return EventoConnessione::Chiusa,
            }
        }
    }

    pub async fn chiudi(&mut self) {
        let _ = self.ws.close(None).await;
    }
}

/// Canale comandi/eventi per guidare una connessione da UI sincrona:
/// la UI invia `Messaggio` con destinazione e riceve eventi.
pub type CanaleComandi = mpsc::UnboundedSender<(u32, Messaggio)>;
