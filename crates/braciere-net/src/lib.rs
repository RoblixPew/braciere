//! Braciere — sessione giocatori a strati (pivot 5.0, blocco net:
//! `docs/pivot/blocco-net.md`; audit `docs/pivot/audit-crates-rust.md` §7).
//!
//! Sorgenti riusati da `braciere-5.0/crates/braciere-net` e vendorizzati
//! verbatim come il core; qui cambiano solo manifest (feature separate)
//! e questo file (gate per strato + modulo `legacy` nuovo).
//!
//! Strati, dal puro al trasporto:
//!
//! - `protocollo` (sempre): protocollo v5 versionato, `hello`/
//!   negoziazione, messaggi tipizzati serde, snapshot/delta sanificati,
//!   sequenze/risync, tetti anti-abuso.
//! - `crypto` (sempre): cifratura E2E XChaCha20-Poly1305, chiave nel
//!   fragment del QR/link, derivata da codice manuale dichiarata più
//!   debole, nonce contatore, anti-replay, QR generato in Rust
//!   (feature `qr`, spenta nel WASM del ponte: QR già in JS nella UI).
//!   Entropia via `getrandom` (`wasm_js` dichiarata per il target WASM
//!   nel manifest, non ereditata per unificazione feature).
//! - `vista` (sempre): vista giocatore da snapshot/delta sanificati con
//!   controllo sequenza/gap/risync.
//! - `legacy` (sempre): compatibilità dichiarata col protocollo 4.3
//!   (`{v:1,t:"…"}` su PeerJS): classificazione `hello` e traduzione
//!   azioni/esiti. La sessione 4.3 resta il percorso di default finché
//!   il flag JS `netV5` è spento; il ponte legacy è la negoziazione che
//!   permette ai due protocolli di coesistere senza aggiornamento
//!   simultaneo di tutti i dispositivi.
//! - `motore` (feature `motore`, default): autorità DM sincrona e senza
//!   I/O — `gestisci(peer, messaggio, ora_ms) -> Vec<Uscita>`, tempo
//!   iniettato, nessun tokio/socket. Approvazione/scheda Partita
//!   (approva/spettatore/banna/espelli), permessi negati di default
//!   validati in `braciere-core`, snapshot sanificati per whitelist,
//!   tetto 12, rate limit, riconnessione con token (hash a riposo),
//!   macchina a stati host anti «forse chiusa». Compila in WASM: è lo
//!   strato che il crate ponte espone alla UI 4.3.
//! - `client` (feature `trasporto`): connessione WebSocket nativa
//!   tokio-tungstenite al relay + canale E2E. Solo desktop/server: su
//!   web/telefono il trasporto è il WebSocket del browser guidato da
//!   poca colla JS che passa frame opachi al WASM.
//! - `relay` (feature `relay`): server WebSocket, stanze effimere,
//!   byte opachi, instradamento stretto. **Non deployato e non
//!   richiesto all'utente**: il percorso di sessione è diretto
//!   zero-config (WebRTC, PeerJS solo segnalazione, STUN solo
//!   scoperta indirizzi; nessun account/endpoint/chiave da
//!   impostare). Questo strato resta codice self-host opzionale,
//!   fuori dal percorso utente; la prova DM LAN + telefono su rete
//!   dati/CGNAT va fatta dal vivo e non è promessa «perfetta» dai
//!   test locali.
//!
//! Crediti: RoblixPew. Licenza MIT. Contenuti solo SRD/originali.

#[cfg(feature = "trasporto")]
pub mod client;
pub mod crypto;
pub mod legacy;
/// Autorità DM sincrona: feature `motore` (default), senza trasporto.
/// Mai nelle app giocatore (usano `default-features = false`).
#[cfg(feature = "motore")]
pub mod motore;
pub mod protocollo;
/// Server relay: solo feature `relay`/self-host, mai nelle app
/// giocatore e mai nel WASM.
#[cfg(feature = "relay")]
pub mod relay;
pub mod vista;
