//! Integrazione locale blocco C: due peer veri (DM + giocatore, più un
//! secondo giocatore e un intruso) via relay WebSocket su localhost,
//! payload cifrato E2E. Copre join/approvazione, permessi negati poi
//! concessi, movimento/chat/sussurro/handout/ping/dadi, ban,
//! riconnessione, anti-leak snapshot e relay cieco.
//!
//! Limite dichiarato: localhost non prova rete dati/CGNAT né Cloudflare
//! (account del proprietario): quella è la prova dal vivo di Mauro.

use std::time::Duration;

use braciere_core::snapshot::{PedinaDm, StatoDm, TipoPedinaSnapshot};
use braciere_net::client::{Connessione, EventoConnessione};
use braciere_net::crypto::{genera_codice_stanza, ChiaveSessione};
use braciere_net::motore::{ConfigSessione, Destinatario, SessioneDm, Uscita};
use braciere_net::protocollo::{
    AzionePartita, Capacita, Messaggio, PermessiWire, RuoloRichiesto, RuoloWire,
};
use braciere_net::relay::{avvia_relay, ConfigRelay};
use braciere_net::vista::{EsitoVista, VistaGiocatore};
use tokio::sync::mpsc;

fn stato_demo() -> StatoDm {
    let pedina = |id: &str, nome: &str, tipo, proprietario: Option<&str>| PedinaDm {
        id: id.into(),
        nome: nome.into(),
        tipo,
        proprietario: proprietario.map(|s| s.into()),
        mappa: "taverna".into(),
        piano: 0,
        x: 1.0,
        y: 1.0,
        rotazione: 0.0,
        scala: 1.0,
        pv: 14,
        pv_max: 20,
        condizioni: vec![],
        nascosta: false,
        sotto_nebbia: false,
        note_dm: "SEGRETO-NOTA-DM".into(),
        nome_vero: None,
    };
    let mut vampiro = pedina("mostro-1", "Viandante", TipoPedinaSnapshot::Creatura, None);
    vampiro.nascosta = true;
    vampiro.nome_vero = Some("SEGRETO-VAMPIRO".into());
    StatoDm {
        nome_campagna: "La brace spenta".into(),
        mappa_attiva: "taverna".into(),
        piano_attivo: 0,
        pedine: vec![
            pedina(
                "eroe-1",
                "Aria",
                TipoPedinaSnapshot::Personaggio,
                Some("eroe-1"),
            ),
            pedina(
                "eroe-2",
                "Bruno",
                TipoPedinaSnapshot::Personaggio,
                Some("eroe-2"),
            ),
            vampiro,
        ],
        diario: vec!["SEGRETO-DIARIO il traditore è il sindaco".into()],
        note_dm: "SEGRETO-SESSIONE".into(),
        seme_mappa: 987_654_321,
        round: 1,
        turno_di: Some("eroe-1".into()),
    }
}

enum ComandoDm {
    Controllo(u32, AzionePartita),
    Permessi(u32, PermessiWire),
    Handout,
    RegistraTiro(u32, Vec<u32>),
    MuoviPedina(String, f32, f32),
}

/// Task DM: motore autorevole + connessione, guidato da comandi (come la UI).
async fn task_dm(
    mut conn: Connessione,
    mut comandi: mpsc::UnboundedReceiver<ComandoDm>,
    eventi_ui: mpsc::UnboundedSender<String>,
) {
    let mut motore = SessioneDm::nuova(stato_demo(), ConfigSessione::default());
    motore.avvia();
    motore.trasporto_connesso(motore.epoch(), 0);
    let inizio = std::time::Instant::now();
    loop {
        tokio::select! {
            evento = conn.ricevi() => {
                match evento {
                    EventoConnessione::Messaggio { mittente, messaggio } => {
                        let ora = inizio.elapsed().as_millis() as u64;
                        // La UI DM vedrebbe chat/sussurri qui.
                        let _ = eventi_ui.send(format!("{messaggio:?}"));
                        let uscite = motore.gestisci(mittente, messaggio, ora);
                        esegui(&mut conn, &motore, uscite).await;
                    }
                    EventoConnessione::PeerDisconnesso(peer) => motore.peer_disconnesso(peer),
                    EventoConnessione::Chiusa => break,
                    EventoConnessione::PeerConnesso(_) => {}
                }
            }
            comando = comandi.recv() => {
                match comando {
                    Some(ComandoDm::Controllo(peer, azione)) => {
                        let uscite = motore.controllo_partita(peer, azione);
                        esegui(&mut conn, &motore, uscite).await;
                    }
                    Some(ComandoDm::Permessi(peer, permessi)) => {
                        let uscite = motore.imposta_permessi(peer, permessi);
                        esegui(&mut conn, &motore, uscite).await;
                    }
                    Some(ComandoDm::Handout) => {
                        let uscite = motore.handout(None, "Lettera".into(), "SEGRETO-HANDOUT".into(), None);
                        esegui(&mut conn, &motore, uscite).await;
                    }
                    Some(ComandoDm::RegistraTiro(peer, facce)) => {
                        let uscite = motore.registra_tiro(peer, facce);
                        esegui(&mut conn, &motore, uscite).await;
                    }
                    Some(ComandoDm::MuoviPedina(id, x, y)) => {
                        let uscite = motore.muovi_pedina_dm(&id, x, y);
                        esegui(&mut conn, &motore, uscite).await;
                    }
                    None => break,
                }
            }
        }
    }
}

async fn esegui(conn: &mut Connessione, motore: &SessioneDm, uscite: Vec<Uscita>) {
    for uscita in uscite {
        match uscita.a {
            Destinatario::Peer(peer) => {
                let _ = conn.invia_a(peer, &uscita.messaggio).await;
            }
            Destinatario::Approvati => {
                // Per destinatario: niente broadcast con dati personali.
                for p in motore.partita() {
                    if p.connesso && p.ruolo != RuoloWire::InAttesa {
                        let _ = conn.invia_a(p.peer_id, &uscita.messaggio).await;
                    }
                }
            }
        }
    }
}

async fn attendi(
    conn: &mut Connessione,
    descrizione: &str,
    mut predicato: impl FnMut(&Messaggio) -> bool,
) -> Messaggio {
    let scadenza = tokio::time::Instant::now() + Duration::from_secs(5);
    loop {
        let evento = tokio::time::timeout_at(scadenza, conn.ricevi())
            .await
            .unwrap_or_else(|_| panic!("timeout in attesa di: {descrizione}"));
        if let EventoConnessione::Messaggio { messaggio, .. } = evento {
            if predicato(&messaggio) {
                return messaggio;
            }
        }
    }
}

fn hello() -> Messaggio {
    Messaggio::Hello {
        protocollo: 5,
        protocollo_min: 5,
        capacita: Capacita::tutte(),
        app: "5.0.0".into(),
        ruolo: RuoloRichiesto::Giocatore,
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn sessione_completa_due_peer_via_relay_locale() {
    let config = ConfigRelay {
        registra_payload_per_test: true,
        ..ConfigRelay::default()
    };
    let (addr, stats, _relay) = avvia_relay("127.0.0.1:0".parse().unwrap(), config)
        .await
        .unwrap();
    let relay_url = format!("ws://{addr}");
    let codice = genera_codice_stanza().unwrap();
    let chiave = ChiaveSessione::genera().unwrap();

    // DM avvia la sessione.
    let conn_dm = Connessione::connetti(&relay_url, &codice, RuoloRichiesto::Dm, &chiave)
        .await
        .unwrap();
    assert_eq!(conn_dm.peer_id, 0);
    let (comandi_tx, comandi_rx) = mpsc::unbounded_channel();
    let (eventi_tx, mut eventi_rx) = mpsc::unbounded_channel::<String>();
    let dm_task = tokio::spawn(task_dm(conn_dm, comandi_rx, eventi_tx));

    // Intruso con chiave sbagliata: il DM non decifra nulla, nessun join.
    let chiave_falsa = ChiaveSessione::genera().unwrap();
    let mut intruso = Connessione::connetti(
        &relay_url,
        &codice,
        RuoloRichiesto::Giocatore,
        &chiave_falsa,
    )
    .await
    .unwrap();
    intruso.invia_dm(&hello()).await.unwrap();
    let esito = tokio::time::timeout(Duration::from_millis(400), intruso.ricevi()).await;
    assert!(esito.is_err(), "l'intruso non deve ricevere risposte");
    intruso.chiudi().await;

    // Giocatrice entra col link (chiave dal fragment): hello + join.
    let mut aria = Connessione::connetti(&relay_url, &codice, RuoloRichiesto::Giocatore, &chiave)
        .await
        .unwrap();
    let peer_aria = aria.peer_id;
    assert!(peer_aria > 0);
    aria.invia_dm(&hello()).await.unwrap();
    attendi(&mut aria, "benvenuto", |m| {
        matches!(m, Messaggio::Benvenuto { protocollo: 5, .. })
    })
    .await;
    let personaggi = attendi(&mut aria, "personaggi", |m| {
        matches!(m, Messaggio::PersonaggiDisponibili { .. })
    })
    .await;
    if let Messaggio::PersonaggiDisponibili { personaggi } = personaggi {
        assert_eq!(personaggi.len(), 2);
        assert!(personaggi.iter().all(|p| !p.occupato));
    }
    aria.invia_dm(&Messaggio::Join {
        nome: "Giulia".into(),
        personaggio_id: "eroe-1".into(),
        token: None,
    })
    .await
    .unwrap();
    attendi(&mut aria, "in attesa", |m| {
        matches!(m, Messaggio::InAttesa { .. })
    })
    .await;

    // DM approva dalla scheda Partita: snapshot sanificato + token.
    comandi_tx
        .send(ComandoDm::Controllo(peer_aria, AzionePartita::Approva))
        .unwrap();
    let approvato = attendi(&mut aria, "approvato", |m| {
        matches!(m, Messaggio::Approvato { .. })
    })
    .await;
    let token_aria = match approvato {
        Messaggio::Approvato {
            ruolo,
            permessi,
            token_riconnessione,
        } => {
            assert_eq!(ruolo, RuoloWire::Giocatore);
            // Permessi negati di default.
            assert_eq!(permessi, PermessiWire::default());
            token_riconnessione
        }
        _ => unreachable!(),
    };
    let mut vista = VistaGiocatore::nuova();
    let snapshot_msg = attendi(&mut aria, "snapshot", |m| {
        matches!(m, Messaggio::Snapshot { .. })
    })
    .await;
    assert_eq!(vista.applica(&snapshot_msg), EsitoVista::Applicato);
    let json = serde_json::to_string(&snapshot_msg).unwrap();
    for segreto in ["SEGRETO", "Viandante", "987654321", "mostro-1"] {
        assert!(!json.contains(segreto), "anti-leak: trapelato {segreto}");
    }

    // Permessi negati: movimento e chat rifiutati dal motore DM.
    aria.invia_dm(&Messaggio::AzioneMovimento {
        pedina_id: "eroe-1".into(),
        x: 3.0,
        y: 1.0,
    })
    .await
    .unwrap();
    attendi(&mut aria, "movimento negato", |m| {
        matches!(m, Messaggio::EsitoAzione { ok: false, .. })
    })
    .await;
    aria.invia_dm(&Messaggio::Chat {
        da: None,
        testo: "SEGRETO-CHAT ciao a tutti".into(),
    })
    .await
    .unwrap();
    attendi(
        &mut aria,
        "chat negata",
        |m| matches!(m, Messaggio::Errore { codice, .. } if codice == "permesso_negato"),
    )
    .await;

    // DM concede movimento/chat/dadi/ping.
    comandi_tx
        .send(ComandoDm::Permessi(
            peer_aria,
            PermessiWire {
                muovi_pedina: true,
                scegli_bersaglio: true,
                tira_dadi: true,
                chat: true,
                vocale: false,
                ping: true,
            },
        ))
        .unwrap();
    attendi(
        &mut aria,
        "permessi concessi",
        |m| matches!(m, Messaggio::Permessi { permessi } if permessi.muovi_pedina && permessi.chat),
    )
    .await;

    // Movimento proprio: ok + delta tempo reale applicato alla vista.
    aria.invia_dm(&Messaggio::AzioneMovimento {
        pedina_id: "eroe-1".into(),
        x: 3.0,
        y: 1.0,
    })
    .await
    .unwrap();
    attendi(&mut aria, "movimento ok", |m| {
        matches!(m, Messaggio::EsitoAzione { ok: true, .. })
    })
    .await;
    let delta = attendi(&mut aria, "delta pedina", |m| {
        matches!(m, Messaggio::Delta { .. })
    })
    .await;
    assert_eq!(vista.applica(&delta), EsitoVista::Applicato);
    let pedina = vista
        .snapshot
        .as_ref()
        .unwrap()
        .pedine
        .iter()
        .find(|p| p.id == "eroe-1")
        .unwrap();
    assert_eq!((pedina.x, pedina.y), (3.0, 1.0));

    // Chat pubblica + sussurro al DM + ping + handout DM.
    aria.invia_dm(&Messaggio::Chat {
        da: None,
        testo: "SEGRETO-CHAT ciao a tutti".into(),
    })
    .await
    .unwrap();
    attendi(
        &mut aria,
        "chat eco",
        |m| matches!(m, Messaggio::Chat { testo, .. } if testo.contains("ciao")),
    )
    .await;
    aria.invia_dm(&Messaggio::Sussurro {
        da: None,
        a: None,
        testo: "SEGRETO-SUSSURRO solo per il DM".into(),
    })
    .await
    .unwrap();
    aria.invia_dm(&Messaggio::PingMappa {
        da: None,
        x: 2.0,
        y: 2.0,
    })
    .await
    .unwrap();
    attendi(&mut aria, "ping", |m| {
        matches!(m, Messaggio::PingMappa { .. })
    })
    .await;
    comandi_tx.send(ComandoDm::Handout).unwrap();
    attendi(
        &mut aria,
        "handout",
        |m| matches!(m, Messaggio::Handout { titolo, .. } if titolo == "Lettera"),
    )
    .await;

    // Dadi concessi: richiesta, facce fisiche registrate, esito valutato.
    aria.invia_dm(&Messaggio::RichiestaTiro {
        formula: "1d20+5".into(),
        nome: Some("Attacco".into()),
    })
    .await
    .unwrap();
    attendi(&mut aria, "tiro autorizzato", |m| {
        matches!(m, Messaggio::EsitoAzione { ok: true, .. })
    })
    .await;
    comandi_tx
        .send(ComandoDm::RegistraTiro(peer_aria, vec![17]))
        .unwrap();
    attendi(&mut aria, "esito tiro", |m| {
        matches!(m, Messaggio::EsitoTiro { totale: 22, .. })
    })
    .await;

    // DM muove una pedina: delta tempo reale alla giocatrice.
    comandi_tx
        .send(ComandoDm::MuoviPedina("eroe-2".into(), 4.0, 4.0))
        .unwrap();
    let delta = attendi(&mut aria, "delta DM", |m| {
        matches!(m, Messaggio::Delta { .. })
    })
    .await;
    assert_eq!(vista.applica(&delta), EsitoVista::Applicato);

    // Secondo giocatore: sussurro giocatore->giocatore via DM, poi ban.
    let mut bruno = Connessione::connetti(&relay_url, &codice, RuoloRichiesto::Giocatore, &chiave)
        .await
        .unwrap();
    let peer_bruno = bruno.peer_id;
    bruno.invia_dm(&hello()).await.unwrap();
    attendi(&mut bruno, "benvenuto bruno", |m| {
        matches!(m, Messaggio::Benvenuto { .. })
    })
    .await;
    bruno
        .invia_dm(&Messaggio::Join {
            nome: "Marco".into(),
            personaggio_id: "eroe-2".into(),
            token: None,
        })
        .await
        .unwrap();
    attendi(&mut bruno, "attesa bruno", |m| {
        matches!(m, Messaggio::InAttesa { .. })
    })
    .await;
    comandi_tx
        .send(ComandoDm::Controllo(peer_bruno, AzionePartita::Approva))
        .unwrap();
    let approvato_bruno = attendi(&mut bruno, "approvato bruno", |m| {
        matches!(m, Messaggio::Approvato { .. })
    })
    .await;
    let token_bruno = match approvato_bruno {
        Messaggio::Approvato {
            token_riconnessione,
            ..
        } => token_riconnessione,
        _ => unreachable!(),
    };
    attendi(&mut bruno, "snapshot bruno", |m| {
        matches!(m, Messaggio::Snapshot { .. })
    })
    .await;
    comandi_tx
        .send(ComandoDm::Permessi(
            peer_bruno,
            PermessiWire {
                chat: true,
                ..PermessiWire::default()
            },
        ))
        .unwrap();
    attendi(&mut bruno, "permessi bruno", |m| {
        matches!(m, Messaggio::Permessi { .. })
    })
    .await;
    bruno
        .invia_dm(&Messaggio::Sussurro {
            da: None,
            a: Some("Giulia".into()),
            testo: "SEGRETO-SUSSURRO2 piano segreto".into(),
        })
        .await
        .unwrap();
    attendi(
        &mut aria,
        "sussurro ricevuto",
        |m| matches!(m, Messaggio::Sussurro { testo, .. } if testo.contains("piano")),
    )
    .await;

    // Ban di Bruno: messaggio + rientro con token rifiutato.
    comandi_tx
        .send(ComandoDm::Controllo(peer_bruno, AzionePartita::Banna))
        .unwrap();
    attendi(&mut bruno, "bannato", |m| {
        matches!(m, Messaggio::Bannato { .. })
    })
    .await;
    bruno.chiudi().await;
    let mut bruno2 = Connessione::connetti(&relay_url, &codice, RuoloRichiesto::Giocatore, &chiave)
        .await
        .unwrap();
    bruno2.invia_dm(&hello()).await.unwrap();
    attendi(&mut bruno2, "benvenuto rientro", |m| {
        matches!(m, Messaggio::Benvenuto { .. })
    })
    .await;
    bruno2
        .invia_dm(&Messaggio::Join {
            nome: "Marco".into(),
            personaggio_id: "eroe-2".into(),
            token: Some(token_bruno),
        })
        .await
        .unwrap();
    attendi(&mut bruno2, "ban al rientro", |m| {
        matches!(m, Messaggio::Bannato { .. })
    })
    .await;
    bruno2.chiudi().await;

    // Riconnessione di Aria con token: ruolo/permessi ripristinati.
    aria.chiudi().await;
    tokio::time::sleep(Duration::from_millis(200)).await;
    let mut aria2 = Connessione::connetti(&relay_url, &codice, RuoloRichiesto::Giocatore, &chiave)
        .await
        .unwrap();
    aria2.invia_dm(&hello()).await.unwrap();
    attendi(&mut aria2, "benvenuto riconnessione", |m| {
        matches!(m, Messaggio::Benvenuto { .. })
    })
    .await;
    aria2
        .invia_dm(&Messaggio::Join {
            nome: "Giulia".into(),
            personaggio_id: "eroe-1".into(),
            token: Some(token_aria),
        })
        .await
        .unwrap();
    let riapprovata = attendi(&mut aria2, "riapprovata", |m| {
        matches!(m, Messaggio::Approvato { .. })
    })
    .await;
    if let Messaggio::Approvato { permessi, .. } = riapprovata {
        assert!(
            permessi.muovi_pedina && permessi.chat,
            "permessi ripristinati"
        );
    }
    attendi(&mut aria2, "snapshot riconnessione", |m| {
        matches!(m, Messaggio::Snapshot { .. })
    })
    .await;
    aria2.chiudi().await;

    // Relay cieco: nessun payload registrato contiene testo in chiaro.
    let payload = stats.payload_registrati.lock().unwrap();
    assert!(!payload.is_empty());
    for frame in payload.iter() {
        let testo = String::from_utf8_lossy(frame);
        for segreto in [
            "SEGRETO",
            "Giulia",
            "sindaco",
            "ciao a tutti",
            "Viandante",
            "987654321",
        ] {
            assert!(
                !testo.contains(segreto),
                "relay ha visto in chiaro: {segreto}"
            );
        }
    }
    drop(payload);
    assert!(
        stats
            .messaggi_inoltrati
            .load(std::sync::atomic::Ordering::Relaxed)
            > 10
    );

    // La UI DM ha visto chat e sussurro (consegna locale, non via relay).
    let mut visti = Vec::new();
    while let Ok(e) = eventi_rx.try_recv() {
        visti.push(e);
    }
    assert!(visti.iter().any(|e| e.contains("SEGRETO-SUSSURRO solo")));
    drop(comandi_tx);
    dm_task.abort();
}
