//! Blocco net attraverso il ponte JSON: due peer (DM + giocatore, più
//! spettatore e bannato) guidati solo dalle operazioni `net.*`, con
//! canale E2E e vista sanificata. Il trasporto qui è in-process (i
//! frame sigillati viaggiano come stringhe tra le chiamate): il test
//! due-peer su socket localhost vero è
//! `crates/braciere-net/tests/integrazione.rs` (relay+client nativi).
//! Percorso utente diretto zero-config; relay non deployato e non
//! richiesto: nessuna prova su reti diverse è dichiarata qui.

use braciere_bridge::net::OPERAZIONI_NET;
use braciere_bridge::{chiama, OPERAZIONI};
use serde_json::{json, Value};

fn valore(op: &str, input: Value) -> Value {
    let out: Value = serde_json::from_str(&chiama(op, &input.to_string())).unwrap();
    assert_eq!(out["ok"], true, "{op} {input} -> {out}");
    out["valore"].clone()
}

fn errore(op: &str, input: Value) -> String {
    let out: Value = serde_json::from_str(&chiama(op, &input.to_string())).unwrap();
    assert_eq!(out["ok"], false, "{op} {input} -> {out}");
    out["errore"].as_str().unwrap().to_string()
}

fn stato_demo() -> Value {
    // Contiene segreti nell'input di proposito: l'adattatore non deve
    // copiarli nel motore (anti-leak a monte della whitelist core).
    json!({
        "nome_campagna": "La brace spenta",
        "mappa": "taverna", "piano": 0, "round": 1, "turno_di": "eroe-1",
        "diario": ["SEGRETO-DIARIO"], "note_dm": "SEGRETO-SESSIONE",
        "seme_mappa": 987654321,
        "pedine": [
            { "id": "eroe-1", "nome": "Aria", "tipo": "personaggio",
              "proprietario": "eroe-1", "x": 1, "y": 1, "pv": 14, "pv_max": 20 },
            { "id": "eroe-2", "nome": "Bruno", "tipo": "personaggio",
              "proprietario": "eroe-2", "x": 2, "y": 1, "pv": 18, "pv_max": 20 },
            { "id": "mostro-1", "nome": "Viandante", "tipo": "creatura",
              "x": 3, "y": 1, "pv": 30, "pv_max": 30, "nascosta": true,
              "note_dm": "SEGRETO-NOTA", "nome_vero": "SEGRETO-VAMPIRO" }
        ],
        "porte": [
            { "id": "porta-1", "x": 4, "y": 1, "aperta": false },
            { "id": "porta-segreta", "x": 5, "y": 1, "aperta": false,
              "segreta": true }
        ],
        "celle_rivelate": [[1, 1], [2, 1]]
    })
}

fn hello() -> Value {
    json!({ "tipo": "hello", "protocollo": 5, "protocollo_min": 5,
        "capacita": ["snapshot_delta", "chat", "ping", "dadi"],
        "app": "4.3.0", "ruolo": "giocatore" })
}

fn tipi_uscite(risposta: &Value) -> Vec<String> {
    risposta["uscite"]
        .as_array()
        .unwrap()
        .iter()
        .map(|u| u["messaggio"]["tipo"].as_str().unwrap_or("?").to_string())
        .collect()
}

fn uscita(risposta: &Value, tipo: &str) -> Value {
    risposta["uscite"]
        .as_array()
        .unwrap()
        .iter()
        .find(|u| u["messaggio"]["tipo"] == tipo)
        .unwrap_or_else(|| panic!("uscita {tipo} assente in {risposta}"))
        .clone()
}

#[test]
fn operazioni_net_sincronizzate_e_info_dichiara_limiti() {
    let coda = &OPERAZIONI[OPERAZIONI.len() - OPERAZIONI_NET.len()..];
    assert_eq!(coda, OPERAZIONI_NET);
    let info = valore("net.info", json!({}));
    assert_eq!(info["protocollo"], 5);
    assert_eq!(info["protocollo_legacy_43"], 1);
    assert_eq!(info["permessi_default"], "negati");
    assert!(info["relay"].as_str().unwrap().contains("non richiesto"));
    assert_eq!(info["collegamento"], "diretto_zero_config");
    assert!(info["compatibilita_43"]
        .as_str()
        .unwrap()
        .contains("PeerJS"));
}

#[test]
fn host_deriva_kill_riapertura_scadenza_e_avvia() {
    // Kill con sessione attiva, riapertura: sonda in corso ->
    // Recupero senza codice, Avvia abilitato.
    let d = valore(
        "net.host.deriva",
        json!({ "ack_stato": "attiva", "ack_eta_ms": 5000,
                "sonda_in_corso": true }),
    );
    assert_eq!(d["stato"], "recupero");
    assert_eq!(d["invito_valido"], false);
    assert_eq!(d["avvia_abilitato"], true);
    assert_eq!(d["pulizia"], false);
    // Sonda senza risposta -> Chiusa con pulizia.
    let d = valore(
        "net.host.deriva",
        json!({ "ack_stato": "attiva", "ack_eta_ms": 5000,
                "sonda_fallita": true }),
    );
    assert_eq!(d["stato"], "chiusa");
    assert_eq!(d["pulizia"], true);
    // Scadenza dura battito stale -> Chiusa con pulizia.
    let d = valore(
        "net.host.deriva",
        json!({ "ack_stato": "attiva", "ack_eta_ms": 200000 }),
    );
    assert_eq!(d["stato"], "chiusa");
    assert_eq!(d["pulizia"], true);
    assert_eq!(d["avvia_abilitato"], true);
    // Host vivo verificato: codice valido, niente secondo avvio.
    let d = valore(
        "net.host.deriva",
        json!({ "ack_stato": "attiva", "ack_eta_ms": 2000 }),
    );
    assert_eq!(d["stato"], "attiva");
    assert_eq!(d["invito_valido"], true);
    assert_eq!(d["avvia_abilitato"], false);
    // Degradata: invito con avviso, Avvia raggiungibile.
    let d = valore(
        "net.host.deriva",
        json!({ "ack_stato": "attiva", "ack_eta_ms": 40000 }),
    );
    assert_eq!(d["stato"], "degradata");
    assert_eq!(d["invito_valido"], true);
    assert_eq!(d["avvia_abilitato"], true);
}

#[test]
fn due_peer_permessi_negati_scheda_partita_e_vista_sanificata() {
    // Invito + canale E2E giocatore; il DM sigilla/apre con la stessa
    // chiave (frame opachi: il trasporto non legge nulla).
    let invito = valore(
        "net.invito.nuova",
        json!({ "base_url": "https://esempio.invalid/gioca" }),
    );
    let codice = invito["codice"].as_str().unwrap().to_string();
    assert!(invito["link"].as_str().unwrap().contains("#codice="));
    // Matrice QR fuori dal WASM del ponte (feature qr spenta, la UI
    // 4.3 genera il QR in JS): errore-valore dichiarato, non finta.
    assert_eq!(
        errore(
            "net.invito.nuova",
            json!({ "base_url": "https://esempio.invalid/gioca", "qr": true })
        ),
        "qr"
    );
    let canale_g = valore(
        "net.canale.nuovo",
        json!({ "codice": codice, "chiave_fragment": invito["chiave_fragment"] }),
    )["canale"]
        .clone();
    let canale_dm = valore(
        "net.canale.nuovo",
        json!({ "codice": codice, "chiave_fragment": invito["chiave_fragment"] }),
    )["canale"]
        .clone();

    let dm = valore(
        "net.dm.nuova",
        json!({ "stato": stato_demo(), "trasporto_connesso": true, "ora_ms": 0 }),
    );
    let sessione = dm["sessione"].clone();
    assert_eq!(dm["diagnostica"]["invito_valido"], true);

    // Giocatore: hello sigillato -> aperto dal DM -> motore.
    let frame = valore(
        "net.canale.sigilla",
        json!({ "canale": canale_g, "messaggio": hello() }),
    )["frame"]
        .clone();
    assert!(!frame.as_str().unwrap().contains("hello"));
    let aperto = valore(
        "net.canale.apri",
        json!({ "canale": canale_dm, "frame": frame }),
    );
    let risposta = valore(
        "net.dm.gestisci",
        json!({ "sessione": sessione, "peer": 7,
            "messaggio": aperto["messaggio"], "ora_ms": 1 }),
    );
    assert_eq!(
        tipi_uscite(&risposta),
        ["benvenuto", "personaggi_disponibili"]
    );

    // Join: in attesa, nessun snapshot prima dell'approvazione DM.
    let risposta = valore(
        "net.dm.gestisci",
        json!({ "sessione": sessione, "peer": 7, "ora_ms": 2,
            "messaggio": { "tipo": "join", "nome": "Giulia",
                "personaggio_id": "eroe-1", "token": null } }),
    );
    assert_eq!(tipi_uscite(&risposta), ["in_attesa"]);
    assert_eq!(risposta["diagnostica"]["in_attesa"], 1);
    // Permessi negati di default nella scheda Partita.
    let partecipante = &risposta["partecipanti"][0];
    assert_eq!(partecipante["ruolo"], "in_attesa");
    assert_eq!(partecipante["permessi"]["muovi_pedina"], false);
    assert_eq!(partecipante["permessi"]["chat"], false);
    assert_eq!(partecipante["permessi"]["tira_dadi"], false);

    // Scheda Partita: approva -> snapshot sanificato per destinatario.
    let risposta = valore(
        "net.dm.controllo",
        json!({ "sessione": sessione, "peer": 7, "azione": "approva", "ora_ms": 3 }),
    );
    assert_eq!(tipi_uscite(&risposta), ["approvato", "snapshot"]);
    let snapshot_msg = uscita(&risposta, "snapshot")["messaggio"].clone();
    let testo = snapshot_msg.to_string();
    for segreto in [
        "SEGRETO",
        "Viandante",
        "mostro-1",
        "porta-segreta",
        "987654321",
    ] {
        assert!(!testo.contains(segreto), "trapelato {segreto}: {testo}");
    }
    // PV esatti propri sì, di Bruno no.
    let pedine = snapshot_msg["snapshot"]["pedine"].as_array().unwrap();
    let aria = pedine.iter().find(|p| p["id"] == "eroe-1").unwrap();
    let bruno = pedine.iter().find(|p| p["id"] == "eroe-2").unwrap();
    assert_eq!(aria["pv_esatti"], json!([14, 20]));
    assert_eq!(bruno["pv_esatti"], Value::Null);

    // Vista giocatore: applica lo snapshot ricevuto via canale E2E.
    let vista = valore("net.vista.nuova", json!({}))["vista"].clone();
    let frame = valore(
        "net.canale.sigilla",
        json!({ "canale": canale_dm, "messaggio": snapshot_msg }),
    )["frame"]
        .clone();
    let ricevuto = valore(
        "net.canale.apri",
        json!({ "canale": canale_g, "frame": frame }),
    );
    let applicata = valore(
        "net.vista.applica",
        json!({ "vista": vista, "messaggio": ricevuto["messaggio"] }),
    );
    assert_eq!(applicata["esito"], "applicato");
    assert_eq!(applicata["snapshot"]["pedine"].as_array().unwrap().len(), 2);
    // Replay dello stesso frame: rifiutato dal canale.
    assert_eq!(
        errore(
            "net.canale.apri",
            json!({ "canale": canale_g, "frame": frame })
        ),
        "frame_non_autentico"
    );

    // Default negato: movimento e chat rifiutati finché il DM non concede.
    let risposta = valore(
        "net.dm.gestisci",
        json!({ "sessione": sessione, "peer": 7, "ora_ms": 4,
            "messaggio": { "tipo": "azione_movimento",
                "pedina_id": "eroe-1", "x": 2, "y": 1 } }),
    );
    assert_eq!(uscita(&risposta, "esito_azione")["messaggio"]["ok"], false);
    let risposta = valore(
        "net.dm.gestisci",
        json!({ "sessione": sessione, "peer": 7, "ora_ms": 5,
            "messaggio": { "tipo": "chat", "da": null, "testo": "ciao" } }),
    );
    assert_eq!(
        uscita(&risposta, "errore")["messaggio"]["codice"],
        "permesso_negato"
    );

    // DM concede movimento+chat: ora passano; pedina altrui no.
    valore(
        "net.dm.permessi",
        json!({ "sessione": sessione, "peer": 7, "ora_ms": 6,
            "permessi": { "muovi_pedina": true, "scegli_bersaglio": false,
                "tira_dadi": false, "chat": true, "vocale": false,
                "ping": false } }),
    );
    let risposta = valore(
        "net.dm.gestisci",
        json!({ "sessione": sessione, "peer": 7, "ora_ms": 7,
            "messaggio": { "tipo": "azione_movimento",
                "pedina_id": "eroe-1", "x": 2, "y": 1 } }),
    );
    assert_eq!(uscita(&risposta, "esito_azione")["messaggio"]["ok"], true);
    let risposta = valore(
        "net.dm.gestisci",
        json!({ "sessione": sessione, "peer": 7, "ora_ms": 8,
            "messaggio": { "tipo": "azione_movimento",
                "pedina_id": "eroe-2", "x": 2, "y": 2 } }),
    );
    assert_eq!(uscita(&risposta, "esito_azione")["messaggio"]["ok"], false);

    // Secondo peer: spettatore (snapshot sì, azioni e permessi no).
    valore(
        "net.dm.gestisci",
        json!({ "sessione": sessione, "peer": 8, "messaggio": hello(), "ora_ms": 9 }),
    );
    valore(
        "net.dm.gestisci",
        json!({ "sessione": sessione, "peer": 8, "ora_ms": 10,
            "messaggio": { "tipo": "join", "nome": "Marco",
                "personaggio_id": "eroe-2", "token": null } }),
    );
    let risposta = valore(
        "net.dm.controllo",
        json!({ "sessione": sessione, "peer": 8, "azione": "spettatore", "ora_ms": 11 }),
    );
    assert_eq!(
        uscita(&risposta, "approvato")["messaggio"]["ruolo"],
        "spettatore"
    );
    // Concessione permessi a uno spettatore: ignorata, restano negati.
    let risposta = valore(
        "net.dm.permessi",
        json!({ "sessione": sessione, "peer": 8, "ora_ms": 12,
            "permessi": { "muovi_pedina": true, "scegli_bersaglio": true,
                "tira_dadi": true, "chat": true, "vocale": true, "ping": true } }),
    );
    assert_eq!(
        uscita(&risposta, "permessi")["messaggio"]["permessi"]["muovi_pedina"],
        false
    );

    // Ban: chiusura trasporto e rientro con token rifiutato.
    let risposta = valore(
        "net.dm.controllo",
        json!({ "sessione": sessione, "peer": 8, "azione": "banna", "ora_ms": 13 }),
    );
    let ban = uscita(&risposta, "bannato");
    assert_eq!(ban["chiudi"], true);
    let partita = valore(
        "net.dm.partita",
        json!({ "sessione": sessione, "ora_ms": 14 }),
    );
    let ruoli: Vec<&str> = partita["partecipanti"]
        .as_array()
        .unwrap()
        .iter()
        .map(|p| p["ruolo"].as_str().unwrap())
        .collect();
    assert_eq!(ruoli, ["giocatore", "bannato"]);

    // Pulizia registri.
    let chiuse = valore(
        "net.chiudi",
        json!({ "sessione": sessione, "canale": canale_g, "vista": vista }),
    );
    assert_eq!(chiuse["chiuse"], 3);
    assert_eq!(
        errore("net.dm.partita", json!({ "sessione": sessione })),
        "sessione_sconosciuta"
    );
}

#[test]
fn ponte_legacy_43_classifica_e_traduce() {
    // Hello 4.3: resta sul percorso PeerJS esistente.
    let esito = valore(
        "net.classifica_hello",
        json!({ "messaggio": { "v": 1, "t": "hello", "name": "Giulia",
            "code": "ABCDE-23456", "clientId": "abc" } }),
    );
    assert_eq!(esito["esito"], "legacy_43");
    assert_eq!(esito["percorso"], "peerjs_43");
    let esito = valore("net.classifica_hello", json!({ "messaggio": hello() }));
    assert_eq!(esito["esito"], "v5");

    let dm = valore(
        "net.dm.nuova",
        json!({ "stato": stato_demo(), "trasporto_connesso": true, "ora_ms": 0 }),
    );
    let sessione = dm["sessione"].clone();
    let contesto = json!({ "nome": "Giulia", "personaggio_id": "eroe-1",
        "quadretto_px": 50 });

    // Hello legacy via gestisci_legacy: nessuna uscita v5, percorso 4.3.
    let risposta = valore(
        "net.dm.gestisci_legacy",
        json!({ "sessione": sessione, "peer": 7, "ora_ms": 1,
            "legacy": { "v": 1, "t": "hello", "name": "Giulia" },
            "contesto": contesto }),
    );
    assert_eq!(risposta["esito"], "legacy_43");

    // char-pick legacy -> Join v5 -> InAttesa, ritradotto in legacy.
    let risposta = valore(
        "net.dm.gestisci_legacy",
        json!({ "sessione": sessione, "peer": 7, "ora_ms": 2,
            "legacy": { "v": 1, "t": "char-pick", "charId": "eroe-1" },
            "contesto": contesto }),
    );
    assert_eq!(risposta["esito"], "tradotto_v5");
    assert_eq!(tipi_uscite(&risposta), ["in_attesa"]);
    assert_eq!(risposta["uscite_legacy"][0]["legacy"]["t"], "char-pick-ack");

    // Approvazione DM, poi move legacy in pixel: default negato.
    valore(
        "net.dm.controllo",
        json!({ "sessione": sessione, "peer": 7, "azione": "approva", "ora_ms": 3 }),
    );
    let risposta = valore(
        "net.dm.gestisci_legacy",
        json!({ "sessione": sessione, "peer": 7, "ora_ms": 4,
            "legacy": { "v": 1, "t": "move", "x": 100, "y": 50 },
            "contesto": contesto }),
    );
    assert_eq!(uscita(&risposta, "esito_azione")["messaggio"]["ok"], false);
    assert_eq!(risposta["uscite_legacy"][0]["legacy"]["t"], "move-ack");
    assert_eq!(risposta["uscite_legacy"][0]["legacy"]["ok"], false);

    // Messaggio legacy ignoto: errore-valore, mai panic.
    assert_eq!(
        errore(
            "net.dm.gestisci_legacy",
            json!({ "sessione": sessione, "peer": 7, "ora_ms": 5,
                "legacy": { "v": 1, "t": "banana" }, "contesto": contesto })
        ),
        "legacy_non_traducibile"
    );
}

#[test]
fn errori_valore_e_codice_manuale_dichiarato_debole() {
    assert_eq!(errore("net.dm.gestisci", json!({})), "campo_peer_mancante");
    assert_eq!(
        errore(
            "net.dm.controllo",
            json!({ "sessione": 999, "peer": 1, "azione": "banana" })
        ),
        "azione_partita_ignota"
    );
    assert_eq!(
        errore(
            "net.canale.nuovo",
            json!({ "codice": "ABCDE-23456",
            "chiave_fragment": "non-valida!" })
        ),
        "chiave_fragment_non_valida"
    );
    // Senza chiave fragment: derivata dal codice, debole dichiarato.
    let canale = valore("net.canale.nuovo", json!({ "codice": "ABCDE-23456" }));
    assert_eq!(canale["debole"], true);
    assert!(canale["avviso"].as_str().unwrap().contains("più debole"));
}
