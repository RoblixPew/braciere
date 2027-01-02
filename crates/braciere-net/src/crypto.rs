//! Cifratura end-to-end del payload di sessione (architettura §4.1).
//!
//! - AEAD **XChaCha20-Poly1305** (crate RustCrypto `chacha20poly1305`,
//!   pinnata esatta in Cargo.toml): nonce lungo 24 byte, adatto a nonce
//!   contatore senza rischio pratico di riuso.
//! - La chiave (256 bit, entropia di piattaforma) viaggia nel **fragment**
//!   del link/QR (`#codice=…&k=…`): il fragment non viene mai inviato a
//!   un server HTTP; il relay vede solo il codice stanza nell'URL WS e
//!   byte opachi.
//! - Chi entra digitando il codice a mano usa una chiave **derivata dal
//!   codice** (HKDF-SHA256): più debole, perché il codice è corto —
//!   dichiarato in UI (`AVVISO_CODICE_MANUALE`). Il QR/link resta la via
//!   forte.
//! - Nonce = id mittente casuale per connessione (8 byte) + contatore
//!   monotono (8 byte) + zeri: unico per (chiave, mittente, messaggio)
//!   anche con più giocatori sulla stessa chiave di sessione.
//! - Anti-replay: finestra scorrevole per mittente; un frame già visto o
//!   troppo vecchio viene rifiutato dopo la verifica AEAD.
//! - AAD = codice stanza + versione protocollo: un frame catturato in
//!   un'altra stanza/sessione non si trapianta.
//!
//! Limite onesto: è una chiave di gruppo. Chi viene bannato la conosce
//! già: dopo un ban il DM deve chiudere e riaprire la sessione (nuovo
//! codice+chiave) per escluderlo crittograficamente; il ban impedisce
//! subito rientro e ricezione tramite relay/motore.

use std::collections::HashMap;

use chacha20poly1305::aead::{Aead, KeyInit, Payload};
use chacha20poly1305::XChaCha20Poly1305;
use hkdf::Hkdf;
use sha2::{Digest, Sha256};

use crate::protocollo::{Messaggio, PROTOCOLLO};

/// Avviso da mostrare in UI per l'ingresso con codice digitato a mano.
pub const AVVISO_CODICE_MANUALE: &str =
    "Codice digitato a mano: cifratura più debole (chiave derivata dal codice). \
     Per la protezione piena entra dal QR o dal link del DM.";

/// Chiave di sessione 256 bit.
#[derive(Clone, PartialEq, Eq)]
pub struct ChiaveSessione(pub [u8; 32]);

impl std::fmt::Debug for ChiaveSessione {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        // Mai stampare la chiave (log/diagnostica sanificata).
        write!(f, "ChiaveSessione(***)")
    }
}

fn riempi_casuale(buf: &mut [u8]) -> Result<(), String> {
    getrandom::fill(buf).map_err(|e| format!("entropia di piattaforma non disponibile: {e}"))
}

impl ChiaveSessione {
    /// Nuova chiave da entropia di piattaforma (via QR/link).
    pub fn genera() -> Result<Self, String> {
        let mut k = [0u8; 32];
        riempi_casuale(&mut k)?;
        Ok(ChiaveSessione(k))
    }

    /// Chiave derivata dal codice digitato a mano (HKDF-SHA256).
    /// Più debole per costruzione: vedi `AVVISO_CODICE_MANUALE`.
    pub fn da_codice_manuale(codice_normalizzato: &str) -> Self {
        let hk = Hkdf::<Sha256>::new(
            Some(b"braciere5-codice-manuale-v1"),
            codice_normalizzato.as_bytes(),
        );
        let mut k = [0u8; 32];
        hk.expand(b"chiave-sessione", &mut k)
            .expect("32 byte entro i limiti HKDF");
        ChiaveSessione(k)
    }

    /// Rappresentazione per il fragment del link (base64url senza padding).
    pub fn in_fragment(&self) -> String {
        base64url_codifica(&self.0)
    }

    pub fn da_fragment(testo: &str) -> Option<Self> {
        let byte = base64url_decodifica(testo)?;
        let k: [u8; 32] = byte.try_into().ok()?;
        Some(ChiaveSessione(k))
    }
}

/// Token di riconnessione opaco (256 bit, base64url). Il DM conserva solo
/// `hash_token`, mai il token in chiaro.
pub fn genera_token() -> Result<String, String> {
    let mut b = [0u8; 32];
    riempi_casuale(&mut b)?;
    Ok(base64url_codifica(&b))
}

pub fn hash_token(token: &str) -> String {
    let digest = Sha256::digest(token.as_bytes());
    digest.iter().map(|b| format!("{b:02x}")).collect()
}

/// Codice stanza ad alta entropia nel formato core `XXXXX-XXXXX`
/// (~49 bit dall'alfabeto senza ambigui; la protezione vera è la chiave
/// E2E nel fragment, il codice da solo non basta a leggere nulla).
pub fn genera_codice_stanza() -> Result<String, String> {
    let mut b = [0u8; 10];
    riempi_casuale(&mut b)?;
    let alfabeto = braciere_core::permessi::ALFABETO_CODICE;
    let mut out = String::with_capacity(11);
    for (i, byte) in b.iter().enumerate() {
        if i == 5 {
            out.push('-');
        }
        // Modulo su 32 simboli: 256 è multiplo di 32, nessuna distorsione.
        out.push(alfabeto[(*byte as usize) % alfabeto.len()] as char);
    }
    Ok(out)
}

/// Invito di sessione: link con codice e chiave nel fragment + QR.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Invito {
    pub base_url: String,
    pub codice: String,
    pub chiave: ChiaveSessione,
}

impl Invito {
    pub fn link(&self) -> String {
        format!(
            "{}#codice={}&k={}",
            self.base_url.trim_end_matches('#'),
            self.codice,
            self.chiave.in_fragment()
        )
    }

    /// Analizza un link incollato/scansionato: `(codice, chiave?)`.
    /// La chiave è `None` se il link non la porta (ingresso debole da
    /// codice, da dichiarare in UI).
    pub fn analizza_link(link: &str) -> Option<(String, Option<ChiaveSessione>)> {
        let fragment = link.split('#').nth(1).unwrap_or(link);
        let mut codice = None;
        let mut chiave = None;
        for parte in fragment.split('&') {
            if let Some(v) = parte.strip_prefix("codice=") {
                codice = braciere_core::permessi::normalizza_codice_sessione(v);
            } else if let Some(v) = parte.strip_prefix("k=") {
                chiave = ChiaveSessione::da_fragment(v);
            }
        }
        codice.map(|c| (c, chiave))
    }

    /// Matrice moduli QR del link (true = modulo scuro), generata in
    /// Rust: la UI la disegna senza dipendenze grafiche qui.
    pub fn matrice_qr(&self) -> Result<Vec<Vec<bool>>, String> {
        matrice_qr(&self.link())
    }
}

/// Matrice QR per un testo qualsiasi (link invito).
///
/// Feature `qr` (default del crate): nel WASM del ponte è spenta —
/// la UI 4.3 genera già il QR in JS e il crate `qrcode` costava
/// ~29 KB grezzi nel bundle (misurato, docs/pivot/blocco-net.md).
/// Senza feature l'errore è esplicito, mai una matrice finta.
#[cfg(not(feature = "qr"))]
pub fn matrice_qr(_testo: &str) -> Result<Vec<Vec<bool>>, String> {
    Err("matrice QR non compilata (feature qr spenta): la UI genera il QR in JS".to_string())
}

#[cfg(feature = "qr")]
pub fn matrice_qr(testo: &str) -> Result<Vec<Vec<bool>>, String> {
    let codice = qrcode::QrCode::new(testo.as_bytes())
        .map_err(|e| format!("generazione QR fallita: {e}"))?;
    let larghezza = codice.width();
    let colori = codice.to_colors();
    let mut righe = Vec::with_capacity(larghezza);
    for y in 0..larghezza {
        let mut riga = Vec::with_capacity(larghezza);
        for x in 0..larghezza {
            riga.push(colori[y * larghezza + x] == qrcode::Color::Dark);
        }
        righe.push(riga);
    }
    Ok(righe)
}

/// Finestra anti-replay per mittente (contatori monotoni).
#[derive(Debug, Default)]
struct AntiReplay {
    massimo: Option<u64>,
    /// Bit i = contatore (massimo - i) già visto, i in 0..128.
    visti: u128,
}

impl AntiReplay {
    fn accetta(&mut self, contatore: u64) -> bool {
        match self.massimo {
            None => {
                self.massimo = Some(contatore);
                self.visti = 1;
                true
            }
            Some(max) if contatore > max => {
                let salto = contatore - max;
                self.visti = if salto >= 128 {
                    1
                } else {
                    (self.visti << salto) | 1
                };
                self.massimo = Some(contatore);
                true
            }
            Some(max) => {
                let indietro = max - contatore;
                if indietro >= 128 {
                    return false;
                }
                let bit = 1u128 << indietro;
                if self.visti & bit != 0 {
                    return false;
                }
                self.visti |= bit;
                true
            }
        }
    }
}

/// Canale E2E di una connessione: sigilla/apre messaggi del protocollo.
/// Frame sul filo: `[mittente 8][contatore 8 LE][ciphertext AEAD]`.
pub struct CanaleE2E {
    cifrario: XChaCha20Poly1305,
    mittente: [u8; 8],
    contatore: u64,
    aad: Vec<u8>,
    anti_replay: HashMap<[u8; 8], AntiReplay>,
}

impl CanaleE2E {
    pub fn nuovo(chiave: &ChiaveSessione, codice_stanza: &str) -> Result<Self, String> {
        let mut mittente = [0u8; 8];
        riempi_casuale(&mut mittente)?;
        Ok(CanaleE2E {
            cifrario: XChaCha20Poly1305::new((&chiave.0).into()),
            mittente,
            contatore: 0,
            aad: format!("braciere5|{PROTOCOLLO}|{codice_stanza}").into_bytes(),
            anti_replay: HashMap::new(),
        })
    }

    fn nonce(mittente: &[u8; 8], contatore: u64) -> [u8; 24] {
        let mut nonce = [0u8; 24];
        nonce[..8].copy_from_slice(mittente);
        nonce[8..16].copy_from_slice(&contatore.to_le_bytes());
        nonce
    }

    /// Serializza e cifra un messaggio. Il relay vede solo questi byte.
    pub fn sigilla(&mut self, messaggio: &Messaggio) -> Result<Vec<u8>, String> {
        let chiaro =
            serde_json::to_vec(messaggio).map_err(|e| format!("serializzazione messaggio: {e}"))?;
        if chiaro.len() > crate::protocollo::MAX_MESSAGGIO_BYTE {
            return Err("messaggio oltre il tetto di dimensione".to_string());
        }
        let contatore = self.contatore;
        self.contatore = self
            .contatore
            .checked_add(1)
            .ok_or("contatore nonce esaurito: riaprire la sessione")?;
        let nonce = Self::nonce(&self.mittente, contatore);
        let cifrato = self
            .cifrario
            .encrypt(
                (&nonce).into(),
                Payload {
                    msg: &chiaro,
                    aad: &self.aad,
                },
            )
            .map_err(|_| "cifratura fallita".to_string())?;
        let mut frame = Vec::with_capacity(16 + cifrato.len());
        frame.extend_from_slice(&self.mittente);
        frame.extend_from_slice(&contatore.to_le_bytes());
        frame.extend_from_slice(&cifrato);
        Ok(frame)
    }

    /// Decifra e verifica un frame (AEAD + anti-replay). Errori generici:
    /// niente oracoli su cosa è andato storto.
    pub fn apri(&mut self, frame: &[u8]) -> Result<Messaggio, String> {
        if frame.len() < 16 + 16 {
            return Err("frame troppo corto".to_string());
        }
        let mut mittente = [0u8; 8];
        mittente.copy_from_slice(&frame[..8]);
        let contatore = u64::from_le_bytes(frame[8..16].try_into().unwrap());
        let nonce = Self::nonce(&mittente, contatore);
        let chiaro = self
            .cifrario
            .decrypt(
                (&nonce).into(),
                Payload {
                    msg: &frame[16..],
                    aad: &self.aad,
                },
            )
            .map_err(|_| "frame non autentico (chiave o stanza sbagliata)".to_string())?;
        if !self
            .anti_replay
            .entry(mittente)
            .or_default()
            .accetta(contatore)
        {
            return Err("frame già visto (replay rifiutato)".to_string());
        }
        serde_json::from_slice(&chiaro).map_err(|_| "messaggio non valido".to_string())
    }
}

// --- base64url senza padding (RFC 4648 §5), implementazione locale ---

const ALFABETO_B64: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

pub fn base64url_codifica(dati: &[u8]) -> String {
    let mut out = String::new();
    for gruppo in dati.chunks(3) {
        let b = [
            gruppo[0] as u32,
            *gruppo.get(1).unwrap_or(&0) as u32,
            *gruppo.get(2).unwrap_or(&0) as u32,
        ];
        let n = (b[0] << 16) | (b[1] << 8) | b[2];
        out.push(ALFABETO_B64[(n >> 18) as usize & 63] as char);
        out.push(ALFABETO_B64[(n >> 12) as usize & 63] as char);
        if gruppo.len() > 1 {
            out.push(ALFABETO_B64[(n >> 6) as usize & 63] as char);
        }
        if gruppo.len() > 2 {
            out.push(ALFABETO_B64[n as usize & 63] as char);
        }
    }
    out
}

pub fn base64url_decodifica(testo: &str) -> Option<Vec<u8>> {
    let mut valori = Vec::with_capacity(testo.len());
    for ch in testo.bytes() {
        let v = ALFABETO_B64.iter().position(|&c| c == ch)? as u32;
        valori.push(v);
    }
    let mut out = Vec::new();
    for gruppo in valori.chunks(4) {
        if gruppo.len() == 1 {
            return None;
        }
        let mut n = 0u32;
        for (i, v) in gruppo.iter().enumerate() {
            n |= v << (18 - 6 * i);
        }
        out.push((n >> 16) as u8);
        if gruppo.len() > 2 {
            out.push((n >> 8) as u8);
        }
        if gruppo.len() > 3 {
            out.push(n as u8);
        }
    }
    Some(out)
}

#[cfg(test)]
mod test {
    use super::*;
    use crate::protocollo::{Capacita, RuoloRichiesto};

    fn hello() -> Messaggio {
        Messaggio::Hello {
            protocollo: 5,
            protocollo_min: 5,
            capacita: Capacita::tutte(),
            app: env!("CARGO_PKG_VERSION").into(),
            ruolo: RuoloRichiesto::Giocatore,
        }
    }

    #[test]
    fn e2e_roundtrip_e_relay_cieco() {
        let chiave = ChiaveSessione::genera().unwrap();
        let mut a = CanaleE2E::nuovo(&chiave, "ABCDE-23456").unwrap();
        let mut b = CanaleE2E::nuovo(&chiave, "ABCDE-23456").unwrap();
        let segreto = Messaggio::Chat {
            da: Some("Aria".into()),
            testo: "SEGRETO-CHAT il traditore è il sindaco".into(),
        };
        let frame = a.sigilla(&segreto).unwrap();
        // Il relay vede byte opachi: nessun testo in chiaro.
        let visto_dal_relay = String::from_utf8_lossy(&frame);
        assert!(!visto_dal_relay.contains("SEGRETO"));
        assert!(!visto_dal_relay.contains("sindaco"));
        assert_eq!(b.apri(&frame).unwrap(), segreto);
        // Replay dello stesso frame: rifiutato.
        assert!(b.apri(&frame).is_err());
        // Chiave sbagliata: rifiutato.
        let altra = ChiaveSessione::genera().unwrap();
        let mut c = CanaleE2E::nuovo(&altra, "ABCDE-23456").unwrap();
        let frame2 = a.sigilla(&hello()).unwrap();
        assert!(c.apri(&frame2).is_err());
        // Stanza sbagliata (AAD): rifiutato anche con la chiave giusta.
        let mut d = CanaleE2E::nuovo(&chiave, "ZZZZZ-99999").unwrap();
        assert!(d.apri(&frame2).is_err());
        // Manomissione di un byte: rifiutato.
        let mut manomesso = frame2.clone();
        let ultimo = manomesso.len() - 1;
        manomesso[ultimo] ^= 1;
        assert!(b.apri(&manomesso).is_err());
    }

    #[test]
    fn chiave_manuale_e_fragment() {
        let debole = ChiaveSessione::da_codice_manuale("ABCDE-23456");
        assert_eq!(debole, ChiaveSessione::da_codice_manuale("ABCDE-23456"));
        assert_ne!(debole, ChiaveSessione::da_codice_manuale("ABCDE-23457"));
        let forte = ChiaveSessione::genera().unwrap();
        assert_eq!(
            ChiaveSessione::da_fragment(&forte.in_fragment()),
            Some(forte.clone())
        );
        let invito = Invito {
            base_url: "https://esempio.invalid/gioca".into(),
            codice: "ABCDE-23456".into(),
            chiave: forte,
        };
        let (codice, chiave) = Invito::analizza_link(&invito.link()).unwrap();
        assert_eq!(codice, "ABCDE-23456");
        assert_eq!(chiave, Some(invito.chiave.clone()));
        // QR generato in Rust (feature qr): matrice quadrata con
        // moduli scuri. Senza feature: errore esplicito dichiarato.
        #[cfg(feature = "qr")]
        {
            let qr = invito.matrice_qr().unwrap();
            assert!(qr.len() >= 21 && qr.iter().all(|r| r.len() == qr.len()));
            assert!(qr.iter().flatten().any(|&m| m));
        }
        #[cfg(not(feature = "qr"))]
        assert!(invito.matrice_qr().is_err());
    }

    #[test]
    fn codice_stanza_valido() {
        for _ in 0..50 {
            let codice = genera_codice_stanza().unwrap();
            assert!(braciere_core::permessi::codice_sessione_valido(&codice));
        }
    }
}
