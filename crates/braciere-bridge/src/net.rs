//! Blocco net nel ponte: motore sessione sincrono, protocollo v5,
//! crypto E2E e vista sanificata di `braciere-net` (feature `motore`,
//! nessun trasporto) esposti alla UI 4.3 come operazioni JSON `net.*`.
//!
//! Contratto (docs/pivot/blocco-net.md):
//! - il motore decide (permessi negati di default, scheda Partita
//!   approva/spettatore/banna, snapshot sanificati per whitelist), il
//!   trasporto esegue: qui non ci sono socket. Sul web/telefono il
//!   trasporto è il WebSocket del browser o il PeerJS esistente guidati
//!   dalla colla JS; il client nativo è la feature `trasporto` del
//!   crate. Percorso utente: diretto zero-config (WebRTC, PeerJS
//!   solo segnalazione, STUN solo scoperta); relay non deployato e
//!   non richiesto, nessuna configurazione per l'utente.
//! - stato con maniglie numeriche (`sessione`, `canale`, `vista`)
//!   tenute in registri thread-local: in WASM la pagina è un thread,
//!   nativo ogni thread di test ha i suoi. `net.chiudi` libera.
//! - l'adattatore stato JSON -> `StatoDm` NON legge segreti: note DM,
//!   diario, seme mappa e nomi veri non vengono copiati dall'input
//!   anche se presenti (restano vuoti nel motore); la sanificazione
//!   whitelist di core è la seconda difesa, non l'unica.
//! - compatibilità 4.3 dichiarata: `net.classifica_hello` +
//!   `net.dm.gestisci_legacy` (ponte legacy di `braciere_net::legacy`);
//!   la sessione PeerJS 4.3 resta il default finché il flag JS `netV5`
//!   è spento.
//! - errori come valori (`{"ok":false,"errore":…}`), mai panic; frame
//!   E2E opachi in base64url, chiave solo nel fragment mai in log.

use std::cell::RefCell;
use std::collections::{HashMap, HashSet};

use braciere_core::combattimento::Condizione;
use braciere_core::snapshot::{PedinaDm, StatoDm, TipoPedinaSnapshot};
use braciere_net::crypto::{
    base64url_codifica, base64url_decodifica, genera_codice_stanza, CanaleE2E, ChiaveSessione,
    Invito, AVVISO_CODICE_MANUALE,
};
use braciere_net::legacy::{a_legacy, classifica_hello, da_legacy, ContestoLegacy, EsitoHello};
use braciere_net::motore::{
    deriva_stato_host, ConfigSessione, Destinatario, PortaDm, SessioneDm, StatoSessione, Uscita,
};
use braciere_net::protocollo::{
    negozia, AzionePartita, Capacita, Messaggio, PermessiWire, MAX_MESSAGGIO_BYTE, PROTOCOLLO,
};
use braciere_net::vista::{EsitoVista, VistaGiocatore};
use serde_json::{json, Value};

/// Operazioni net esposte (contratto lato Rust; la glue JS ha il flag
/// unico `netV5`, spento di default = fallback PeerJS 4.3 intatto).
pub const OPERAZIONI_NET: &[&str] = &[
    "net.info",
    "net.host.deriva",
    "net.classifica_hello",
    "net.negozia",
    "net.invito.nuova",
    "net.dm.nuova",
    "net.dm.stato",
    "net.dm.gestisci",
    "net.dm.gestisci_legacy",
    "net.dm.controllo",
    "net.dm.permessi",
    "net.dm.comando",
    "net.dm.partita",
    "net.canale.nuovo",
    "net.canale.sigilla",
    "net.canale.apri",
    "net.vista.nuova",
    "net.vista.applica",
    "net.chiudi",
];

type Esito = Result<Value, (String, Option<String>)>;

fn err(codice: &str) -> (String, Option<String>) {
    (codice.to_string(), None)
}

fn err_dettaglio(codice: &str, dettaglio: String) -> (String, Option<String>) {
    (codice.to_string(), Some(dettaglio))
}

thread_local! {
    static SESSIONI: RefCell<HashMap<u64, SessioneDm>> =
        RefCell::new(HashMap::new());
    static CANALI: RefCell<HashMap<u64, CanaleE2E>> =
        RefCell::new(HashMap::new());
    static VISTE: RefCell<HashMap<u64, VistaGiocatore>> =
        RefCell::new(HashMap::new());
    static PROSSIMO_ID: RefCell<u64> = const { RefCell::new(1) };
}

fn nuovo_id() -> u64 {
    PROSSIMO_ID.with(|p| {
        let mut p = p.borrow_mut();
        let id = *p;
        *p += 1;
        id
    })
}

// ------------------------------------------------------------ campi JSON

fn s<'a>(input: &'a Value, nome: &str) -> Option<&'a str> {
    input.get(nome).and_then(Value::as_str)
}

fn u64_campo(input: &Value, nome: &str) -> Option<u64> {
    input.get(nome).and_then(Value::as_u64)
}

fn u32_campo(input: &Value, nome: &str) -> Option<u32> {
    u64_campo(input, nome).and_then(|n| u32::try_from(n).ok())
}

fn i32_campo(input: &Value, nome: &str) -> Option<i32> {
    input
        .get(nome)
        .and_then(Value::as_i64)
        .and_then(|n| i32::try_from(n).ok())
}

fn f32_campo(input: &Value, nome: &str) -> Option<f32> {
    input
        .get(nome)
        .and_then(Value::as_f64)
        .filter(|n| n.is_finite())
        .map(|n| n as f32)
}

fn bool_campo(input: &Value, nome: &str) -> bool {
    input.get(nome).and_then(Value::as_bool).unwrap_or(false)
}

fn ora_ms(input: &Value) -> u64 {
    u64_campo(input, "ora_ms").unwrap_or(0)
}

// ------------------------------------------------- adattatore stato DM

/// Stato DM adattato: stato tipizzato + porte + celle rivelate.
type StatoAdattato = (StatoDm, Vec<PortaDm>, HashSet<(i32, i32)>);

/// Stato JSON della UI -> `StatoDm` tipizzato. Solo campi ammessi:
/// segreti dell'input (note, diario, seme, nomi veri) non vengono
/// letti, quindi non entrano nel motore e non possono uscire.
fn stato_da_json(input: &Value) -> Result<StatoAdattato, (String, Option<String>)> {
    let nome_campagna = s(input, "nome_campagna").unwrap_or("Campagna").to_string();
    let mappa = s(input, "mappa").unwrap_or("mappa").to_string();
    let piano = i32_campo(input, "piano").unwrap_or(0);
    let pedine_json = input
        .get("pedine")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    if pedine_json.len() > 512 {
        return Err(err("troppe_pedine"));
    }
    let mut pedine = Vec::with_capacity(pedine_json.len());
    for p in &pedine_json {
        let id = match s(p, "id").filter(|v| !v.is_empty()) {
            Some(id) => id.to_string(),
            None => continue,
        };
        let tipo = match s(p, "tipo") {
            Some("personaggio") => TipoPedinaSnapshot::Personaggio,
            _ => TipoPedinaSnapshot::Creatura,
        };
        let condizioni = p
            .get("condizioni")
            .and_then(Value::as_array)
            .map(|lista| {
                lista
                    .iter()
                    .filter_map(Value::as_str)
                    .filter_map(Condizione::da_nome)
                    .collect()
            })
            .unwrap_or_default();
        pedine.push(PedinaDm {
            nome: s(p, "nome").unwrap_or("").to_string(),
            proprietario: s(p, "proprietario").map(str::to_string),
            mappa: s(p, "mappa").unwrap_or(&mappa).to_string(),
            piano: i32_campo(p, "piano").unwrap_or(piano),
            x: f32_campo(p, "x").unwrap_or(0.0),
            y: f32_campo(p, "y").unwrap_or(0.0),
            rotazione: f32_campo(p, "rotazione").unwrap_or(0.0),
            scala: f32_campo(p, "scala").unwrap_or(1.0),
            pv: i32_campo(p, "pv").unwrap_or(0),
            pv_max: i32_campo(p, "pv_max").unwrap_or(0),
            condizioni,
            nascosta: bool_campo(p, "nascosta"),
            sotto_nebbia: bool_campo(p, "sotto_nebbia"),
            // Segreti: mai copiati dall'input (vedi testa modulo).
            note_dm: String::new(),
            nome_vero: None,
            tipo,
            id,
        });
    }
    let porte_json = input
        .get("porte")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    if porte_json.len() > 512 {
        return Err(err("troppe_porte"));
    }
    let porte = porte_json
        .iter()
        .filter_map(|p| {
            Some(PortaDm {
                id: s(p, "id")?.to_string(),
                x: f32_campo(p, "x").unwrap_or(0.0),
                y: f32_campo(p, "y").unwrap_or(0.0),
                aperta: bool_campo(p, "aperta"),
                segreta: bool_campo(p, "segreta"),
            })
        })
        .collect();
    let celle_json = input
        .get("celle_rivelate")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    if celle_json.len() > 100_000 {
        return Err(err("troppe_celle"));
    }
    let celle = celle_json
        .iter()
        .filter_map(|c| {
            let coppia = c.as_array()?;
            Some((
                coppia.first()?.as_i64()? as i32,
                coppia.get(1)?.as_i64()? as i32,
            ))
        })
        .collect();
    Ok((
        StatoDm {
            nome_campagna,
            mappa_attiva: mappa,
            piano_attivo: piano,
            pedine,
            diario: Vec::new(),
            note_dm: String::new(),
            seme_mappa: 0,
            round: u32_campo(input, "round").unwrap_or(1),
            turno_di: s(input, "turno_di").map(str::to_string),
        },
        porte,
        celle,
    ))
}

fn config_da_json(input: &Value) -> ConfigSessione {
    let mut config = ConfigSessione::default();
    if let Some(c) = input.get("config") {
        if let Some(n) = u64_campo(c, "max_giocatori") {
            config.max_giocatori = (n as usize).clamp(1, 12);
        }
        config.limite_quadretti = u32_campo(c, "limite_quadretti");
        if let Some(n) = u32_campo(c, "rate_max") {
            config.rate_max = n.max(1);
        }
        if let Some(n) = u64_campo(c, "rate_finestra_ms") {
            config.rate_finestra_ms = n.max(1);
        }
        if let Some(n) = u32_campo(c, "max_violazioni") {
            config.max_violazioni = n.max(1);
        }
    }
    config
}

// ---------------------------------------------------------- serializza

fn uscite_json(uscite: &[Uscita]) -> Value {
    Value::Array(
        uscite
            .iter()
            .map(|u| {
                let mut out = json!({
                    "messaggio": serde_json::to_value(&u.messaggio)
                        .unwrap_or(Value::Null),
                    "chiudi": u.chiudi_connessione,
                });
                match u.a {
                    Destinatario::Peer(peer) => {
                        out["a"] = json!("peer");
                        out["peer"] = json!(peer);
                    }
                    Destinatario::Approvati => {
                        out["a"] = json!("approvati");
                    }
                }
                out
            })
            .collect(),
    )
}

fn partita_json(motore: &SessioneDm, ora: u64) -> Value {
    let diag = motore.diagnostica(ora);
    json!({
        "partecipanti": serde_json::to_value(motore.partita())
            .unwrap_or(Value::Null),
        "diagnostica": {
            "stato": diag.stato.nome(),
            "invito_valido": diag.stato.invito_valido(),
            "epoch": diag.epoch,
            "partecipanti": diag.partecipanti,
            "in_attesa": diag.in_attesa,
            "messaggi_accettati": diag.messaggi_accettati,
            "messaggi_rifiutati": diag.messaggi_rifiutati,
            "ultimo_ack_eta_ms": diag.ultimo_ack_eta_ms,
        },
    })
}

fn risposta_motore(motore: &SessioneDm, uscite: Vec<Uscita>, ora: u64) -> Value {
    let mut out = partita_json(motore, ora);
    out["uscite"] = uscite_json(&uscite);
    out
}

fn messaggio_da_json(input: &Value, campo: &str) -> Result<Messaggio, (String, Option<String>)> {
    let grezzo = input
        .get(campo)
        .ok_or_else(|| err("campo_messaggio_mancante"))?;
    if grezzo.to_string().len() > MAX_MESSAGGIO_BYTE {
        return Err(err("messaggio_troppo_grande"));
    }
    serde_json::from_value(grezzo.clone())
        .map_err(|e| err_dettaglio("messaggio_non_valido", e.to_string()))
}

fn con_sessione<T>(
    input: &Value,
    f: impl FnOnce(&mut SessioneDm) -> Result<T, (String, Option<String>)>,
) -> Result<T, (String, Option<String>)> {
    let id = u64_campo(input, "sessione").ok_or_else(|| err("campo_sessione_mancante"))?;
    SESSIONI.with(|registro| {
        let mut registro = registro.borrow_mut();
        let motore = registro
            .get_mut(&id)
            .ok_or_else(|| err("sessione_sconosciuta"))?;
        f(motore)
    })
}

// -------------------------------------------------------------- operazioni

/// Dispatch `net.*`: chiamato da `chiama` in lib.rs. Errori-valore.
pub fn chiama_net(operazione: &str, input: &Value) -> Esito {
    match operazione {
        "net.info" => Ok(json!({
            "protocollo": PROTOCOLLO,
            "protocollo_legacy_43": braciere_net::legacy::PROTOCOLLO_LEGACY_43,
            "compatibilita_43": "negoziazione hello + ponte legacy azioni/esiti; \
                snapshot pieno legacy resta sul percorso PeerJS 4.3 (default, flag netV5 spento)",
            "strati": ["protocollo", "crypto", "vista", "legacy", "motore"],
            "trasporto": "diretto WebRTC via colla JS: PeerJS solo segnalazione \
                zero-account, STUN solo scoperta indirizzi",
            "collegamento": "diretto_zero_config",
            "relay": "non deployato e non richiesto: nessuna impostazione \
                relay per l'utente",
            "permessi_default": "negati",
            "operazioni": OPERAZIONI_NET,
        })),
        // Stato host unico derivato da ack/età (puro, senza maniglie:
        // la glue lo chiama anche a flag netV5 spento, fallback JS
        // identico in session-core). Kill processo -> sonda ->
        // Recupero senza codice -> Chiusa con pulizia.
        "net.host.deriva" => {
            let locale = s(input, "locale").and_then(StatoSessione::da_nome_corto);
            let ack_stato =
                s(input, "ack_stato").and_then(StatoSessione::da_nome_corto);
            let ack = match (ack_stato, u64_campo(input, "ack_eta_ms")) {
                (Some(stato), Some(eta)) => Some((stato, eta)),
                _ => None,
            };
            let mut d = deriva_stato_host(
                locale,
                ack,
                bool_campo(input, "sonda_in_corso"),
                bool_campo(input, "sonda_fallita"),
            );
            // Ack dichiarato senza età (record senza timestamp):
            // non prova un host vivo, va ripulito (specchio JS).
            if ack_stato.is_some() && ack.is_none() && locale.is_none() {
                d.pulizia = true;
            }
            Ok(json!({
                "stato": d.stato.nome_corto(),
                "stato_nome": d.stato.nome(),
                "invito_valido": d.invito_valido,
                "avvia_abilitato": d.avvia_abilitato,
                "pulizia": d.pulizia,
            }))
        }
        "net.classifica_hello" => {
            let messaggio = input
                .get("messaggio")
                .ok_or_else(|| err("campo_messaggio_mancante"))?;
            Ok(match classifica_hello(messaggio) {
                EsitoHello::Legacy43 => json!({ "esito": "legacy_43",
                    "percorso": "peerjs_43" }),
                EsitoHello::V5 {
                    protocollo,
                    capacita,
                } => json!({ "esito": "v5", "protocollo": protocollo,
                    "capacita": serde_json::to_value(capacita)
                        .unwrap_or(Value::Null) }),
                EsitoHello::Rifiutato { motivo } => {
                    json!({ "esito": "rifiutato", "motivo": motivo })
                }
            })
        }
        "net.negozia" => {
            let protocollo = u32_campo(input, "protocollo").unwrap_or(0) as u16;
            let minimo = u32_campo(input, "protocollo_min").unwrap_or(protocollo as u32) as u16;
            let capacita: Vec<Capacita> = input
                .get("capacita")
                .cloned()
                .and_then(|c| serde_json::from_value(c).ok())
                .unwrap_or_default();
            match negozia(protocollo, minimo, &capacita) {
                Ok((versione, attive)) => Ok(json!({
                    "protocollo": versione,
                    "capacita": serde_json::to_value(attive)
                        .unwrap_or(Value::Null),
                })),
                Err(motivo) => Err(err_dettaglio("negoziazione_rifiutata", motivo)),
            }
        }
        "net.invito.nuova" => {
            // Codice stanza + chiave E2E da entropia di piattaforma
            // (getrandom; in WASM via shim crypto.getRandomValues).
            let codice = genera_codice_stanza().map_err(|e| err_dettaglio("entropia", e))?;
            let chiave = ChiaveSessione::genera().map_err(|e| err_dettaglio("entropia", e))?;
            let invito = Invito {
                base_url: s(input, "base_url").unwrap_or("").to_string(),
                codice: codice.clone(),
                chiave: chiave.clone(),
            };
            let mut out = json!({
                "codice": codice,
                "chiave_fragment": chiave.in_fragment(),
                "link": invito.link(),
                "avviso_codice_manuale": AVVISO_CODICE_MANUALE,
            });
            if bool_campo(input, "qr") {
                let matrice = invito.matrice_qr().map_err(|e| err_dettaglio("qr", e))?;
                out["qr_matrice"] = Value::Array(
                    matrice
                        .iter()
                        .map(|riga| {
                            Value::String(riga.iter().map(|m| if *m { '1' } else { '0' }).collect())
                        })
                        .collect(),
                );
            }
            Ok(out)
        }
        "net.dm.nuova" => {
            let stato_input = input.get("stato").cloned().unwrap_or_else(|| json!({}));
            let (stato, porte, celle) = stato_da_json(&stato_input)?;
            let mut motore = SessioneDm::nuova(stato, config_da_json(input));
            motore.porte = porte;
            motore.celle_rivelate = celle;
            motore.avvia();
            if bool_campo(input, "trasporto_connesso") {
                motore.trasporto_connesso(motore.epoch(), ora_ms(input));
            }
            let id = nuovo_id();
            let mut out = partita_json(&motore, ora_ms(input));
            out["sessione"] = json!(id);
            SESSIONI.with(|r| r.borrow_mut().insert(id, motore));
            Ok(out)
        }
        "net.dm.stato" => {
            let stato_input = input.get("stato").cloned().unwrap_or_else(|| json!({}));
            let (stato, porte, celle) = stato_da_json(&stato_input)?;
            con_sessione(input, |motore| {
                motore.stato_dm = stato;
                motore.porte = porte;
                motore.celle_rivelate = celle;
                Ok(partita_json(motore, ora_ms(input)))
            })
        }
        "net.dm.gestisci" => {
            let peer = u32_campo(input, "peer").ok_or_else(|| err("campo_peer_mancante"))?;
            let messaggio = messaggio_da_json(input, "messaggio")?;
            con_sessione(input, |motore| {
                let uscite = motore.gestisci(peer, messaggio, ora_ms(input));
                Ok(risposta_motore(motore, uscite, ora_ms(input)))
            })
        }
        "net.dm.gestisci_legacy" => {
            let peer = u32_campo(input, "peer").ok_or_else(|| err("campo_peer_mancante"))?;
            let legacy = input
                .get("legacy")
                .ok_or_else(|| err("campo_legacy_mancante"))?
                .clone();
            // Hello legacy: il peer resta sul percorso PeerJS 4.3.
            if matches!(classifica_hello(&legacy), EsitoHello::Legacy43) {
                return Ok(json!({ "esito": "legacy_43",
                    "percorso": "peerjs_43", "uscite": [] }));
            }
            let contesto_input = input.get("contesto").cloned().unwrap_or_else(|| json!({}));
            let contesto = ContestoLegacy {
                nome: s(&contesto_input, "nome").unwrap_or("").to_string(),
                personaggio_id: s(&contesto_input, "personaggio_id").map(str::to_string),
                quadretto_px: f32_campo(&contesto_input, "quadretto_px").unwrap_or(0.0),
            };
            let messaggio =
                da_legacy(&legacy, &contesto).ok_or_else(|| err("legacy_non_traducibile"))?;
            con_sessione(input, |motore| {
                let uscite = motore.gestisci(peer, messaggio, ora_ms(input));
                let uscite_legacy: Vec<Value> = uscite
                    .iter()
                    .filter_map(|u| {
                        let tradotto = a_legacy(&u.messaggio, &contesto)?;
                        let mut out = json!({ "legacy": tradotto,
                            "chiudi": u.chiudi_connessione });
                        match u.a {
                            Destinatario::Peer(p) => {
                                out["a"] = json!("peer");
                                out["peer"] = json!(p);
                            }
                            Destinatario::Approvati => {
                                out["a"] = json!("approvati");
                            }
                        }
                        Some(out)
                    })
                    .collect();
                let mut out = risposta_motore(motore, uscite, ora_ms(input));
                out["esito"] = json!("tradotto_v5");
                out["uscite_legacy"] = Value::Array(uscite_legacy);
                Ok(out)
            })
        }
        "net.dm.controllo" => {
            // Scheda Partita: approva / spettatore / banna / espelli.
            let peer = u32_campo(input, "peer").ok_or_else(|| err("campo_peer_mancante"))?;
            let azione = match s(input, "azione") {
                Some("approva") => AzionePartita::Approva,
                Some("spettatore") => AzionePartita::Spettatore,
                Some("banna") => AzionePartita::Banna,
                Some("espelli") => AzionePartita::Espelli,
                _ => return Err(err("azione_partita_ignota")),
            };
            con_sessione(input, |motore| {
                let uscite = motore.controllo_partita(peer, azione);
                Ok(risposta_motore(motore, uscite, ora_ms(input)))
            })
        }
        "net.dm.permessi" => {
            let peer = u32_campo(input, "peer").ok_or_else(|| err("campo_peer_mancante"))?;
            let permessi: PermessiWire = input
                .get("permessi")
                .cloned()
                .and_then(|p| serde_json::from_value(p).ok())
                .unwrap_or_default();
            con_sessione(input, |motore| {
                let uscite = motore.imposta_permessi(peer, permessi);
                Ok(risposta_motore(motore, uscite, ora_ms(input)))
            })
        }
        "net.dm.comando" => con_sessione(input, |motore| {
            let uscite = match s(input, "comando") {
                Some("trasporto_connesso") => {
                    motore.trasporto_connesso(motore.epoch(), ora_ms(input));
                    Vec::new()
                }
                Some("ack_host") => {
                    motore.ack_host(motore.epoch(), ora_ms(input));
                    Vec::new()
                }
                Some("battito") => {
                    motore.controlla_battito(ora_ms(input));
                    Vec::new()
                }
                Some("peer_disconnesso") => {
                    let peer =
                        u32_campo(input, "peer").ok_or_else(|| err("campo_peer_mancante"))?;
                    motore.peer_disconnesso(peer);
                    Vec::new()
                }
                Some("muovi_pedina") => motore.muovi_pedina_dm(
                    s(input, "pedina_id").unwrap_or(""),
                    f32_campo(input, "x").unwrap_or(0.0),
                    f32_campo(input, "y").unwrap_or(0.0),
                ),
                Some("nebbia") => {
                    let celle: Vec<(i32, i32)> = input
                        .get("celle")
                        .and_then(Value::as_array)
                        .map(|lista| {
                            lista
                                .iter()
                                .filter_map(|c| {
                                    let coppia = c.as_array()?;
                                    Some((
                                        coppia.first()?.as_i64()? as i32,
                                        coppia.get(1)?.as_i64()? as i32,
                                    ))
                                })
                                .collect()
                        })
                        .unwrap_or_default();
                    motore.imposta_nebbia(celle, bool_campo(input, "rivelata"))
                }
                Some("porta") => motore.imposta_porta(
                    s(input, "porta_id").unwrap_or(""),
                    bool_campo(input, "aperta"),
                ),
                Some("handout") => motore.handout(
                    u32_campo(input, "peer"),
                    s(input, "titolo").unwrap_or("").to_string(),
                    s(input, "testo").unwrap_or("").to_string(),
                    s(input, "immagine_ref").map(str::to_string),
                ),
                Some("chat") => motore.chat_dm(
                    s(input, "testo").unwrap_or("").to_string(),
                    u32_campo(input, "peer"),
                ),
                Some("ping") => motore.ping_dm(
                    f32_campo(input, "x").unwrap_or(0.0),
                    f32_campo(input, "y").unwrap_or(0.0),
                ),
                Some("registra_tiro") => {
                    // Facce lette a dado fermo dalla fisica esistente:
                    // qui si valutano solo le regole (kh/kl), nessun
                    // risultato pre-deciso e nessuna fisica toccata.
                    let peer =
                        u32_campo(input, "peer").ok_or_else(|| err("campo_peer_mancante"))?;
                    let facce: Vec<u32> = input
                        .get("facce")
                        .and_then(Value::as_array)
                        .map(|lista| {
                            lista
                                .iter()
                                .filter_map(Value::as_u64)
                                .filter_map(|n| u32::try_from(n).ok())
                                .collect()
                        })
                        .unwrap_or_default();
                    motore.registra_tiro(peer, facce)
                }
                Some("chiudi") => motore.chiudi(s(input, "motivo").unwrap_or("sessione chiusa")),
                _ => return Err(err("comando_dm_ignoto")),
            };
            Ok(risposta_motore(motore, uscite, ora_ms(input)))
        }),
        "net.dm.partita" => con_sessione(input, |motore| Ok(partita_json(motore, ora_ms(input)))),
        "net.canale.nuovo" => {
            let codice = s(input, "codice")
                .filter(|c| !c.is_empty())
                .ok_or_else(|| err("campo_codice_mancante"))?
                .to_string();
            let (chiave, debole) = match s(input, "chiave_fragment") {
                Some(fragment) => (
                    ChiaveSessione::da_fragment(fragment)
                        .ok_or_else(|| err("chiave_fragment_non_valida"))?,
                    false,
                ),
                // Senza chiave nel fragment: derivata dal codice
                // digitato a mano, più debole e dichiarata.
                None => (ChiaveSessione::da_codice_manuale(&codice), true),
            };
            let canale =
                CanaleE2E::nuovo(&chiave, &codice).map_err(|e| err_dettaglio("entropia", e))?;
            let id = nuovo_id();
            CANALI.with(|r| r.borrow_mut().insert(id, canale));
            Ok(json!({ "canale": id, "debole": debole,
                "avviso": if debole { Some(AVVISO_CODICE_MANUALE) } else { None } }))
        }
        "net.canale.sigilla" => {
            let id = u64_campo(input, "canale").ok_or_else(|| err("campo_canale_mancante"))?;
            let messaggio = messaggio_da_json(input, "messaggio")?;
            CANALI.with(|registro| {
                let mut registro = registro.borrow_mut();
                let canale = registro
                    .get_mut(&id)
                    .ok_or_else(|| err("canale_sconosciuto"))?;
                let frame = canale
                    .sigilla(&messaggio)
                    .map_err(|e| err_dettaglio("sigilla", e))?;
                Ok(json!({ "frame": base64url_codifica(&frame) }))
            })
        }
        "net.canale.apri" => {
            let id = u64_campo(input, "canale").ok_or_else(|| err("campo_canale_mancante"))?;
            let frame = s(input, "frame")
                .and_then(base64url_decodifica)
                .ok_or_else(|| err("frame_non_valido"))?;
            CANALI.with(|registro| {
                let mut registro = registro.borrow_mut();
                let canale = registro
                    .get_mut(&id)
                    .ok_or_else(|| err("canale_sconosciuto"))?;
                let messaggio = canale
                    .apri(&frame)
                    .map_err(|e| err_dettaglio("frame_non_autentico", e))?;
                Ok(json!({ "messaggio": serde_json::to_value(messaggio)
                    .unwrap_or(Value::Null) }))
            })
        }
        "net.vista.nuova" => {
            let id = nuovo_id();
            VISTE.with(|r| r.borrow_mut().insert(id, VistaGiocatore::nuova()));
            Ok(json!({ "vista": id }))
        }
        "net.vista.applica" => {
            let id = u64_campo(input, "vista").ok_or_else(|| err("campo_vista_mancante"))?;
            let messaggio = messaggio_da_json(input, "messaggio")?;
            VISTE.with(|registro| {
                let mut registro = registro.borrow_mut();
                let vista = registro
                    .get_mut(&id)
                    .ok_or_else(|| err("vista_sconosciuta"))?;
                let esito = vista.applica(&messaggio);
                let mut out = json!({
                    "ultimo_seq": vista.ultimo_seq,
                    "snapshot": serde_json::to_value(&vista.snapshot)
                        .unwrap_or(Value::Null),
                });
                match esito {
                    EsitoVista::Applicato => out["esito"] = json!("applicato"),
                    EsitoVista::Duplicato => out["esito"] = json!("duplicato"),
                    EsitoVista::Ignorato => out["esito"] = json!("ignorato"),
                    EsitoVista::Gap { atteso, ricevuto } => {
                        out["esito"] = json!("gap");
                        out["atteso"] = json!(atteso);
                        out["ricevuto"] = json!(ricevuto);
                    }
                }
                Ok(out)
            })
        }
        "net.chiudi" => {
            let mut chiuse = 0;
            if let Some(id) = u64_campo(input, "sessione") {
                chiuse += SESSIONI.with(|r| r.borrow_mut().remove(&id).is_some() as u32);
            }
            if let Some(id) = u64_campo(input, "canale") {
                chiuse += CANALI.with(|r| r.borrow_mut().remove(&id).is_some() as u32);
            }
            if let Some(id) = u64_campo(input, "vista") {
                chiuse += VISTE.with(|r| r.borrow_mut().remove(&id).is_some() as u32);
            }
            Ok(json!({ "chiuse": chiuse }))
        }
        _ => Err(err("operazione_ignota")),
    }
}
