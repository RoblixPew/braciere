//! Golden .braciere 4.3 (blocco data pivot): la fixture è un file
//! come lo scrive la 4.3 (`campaignContents`), con campi sconosciuti
//! di stato ed envelope. Apri → salva ancora 4.x → riapri: identico.

use braciere_data::{
    esporta_4x, leggi_campagna, leggi_campagna_grezza, nome_copia_pre50,
    piano_salvataggio, scrivi_4x, scrivi_envelope, snapshot_giocatore_json,
    Campagna, ErroreDati, VersioneFormato,
};
use serde_json::{json, Map, Value};
use std::path::Path;

const FIXTURE_43: &str =
    include_str!("../../../tests/fixtures/campagna-4.3.braciere");

#[test]
fn fixture_43_envelope_reale_letto_e_sconosciuti_preservati() {
    let c = leggi_campagna_grezza(FIXTURE_43).unwrap();
    assert_eq!(c.versione_origine, VersioneFormato::Envelope43);
    assert_eq!(c.nome(), "La cripta del braciere");
    assert_eq!(c.conteggi().personaggi, 3);
    assert_eq!(c.conteggi().diario, 1);
    assert_eq!(c.conteggi().mappe, 1);
    // Sconosciuti di stato (anche annidati) ed envelope: verbatim.
    assert_eq!(c.stato["altroCampoFuturo"], "preservami");
    assert_eq!(c.stato["campoFuturoSconosciuto"]["testo"], "da preservare");
    assert_eq!(
        c.stato["characters"][0]["campoFuturoScheda"]["annidato"],
        json!([1, 2, 3])
    );
    assert_eq!(c.extra_envelope["campoEnvelopeFuturo"]["da"], "preservare");
    let sconosciuti = c.campi_sconosciuti();
    assert!(sconosciuti.contains(&"campoFuturoSconosciuto"));
    assert!(sconosciuti.contains(&"altroCampoFuturo"));
    // Specchi runtime: non sono sconosciuti da preservare.
    assert!(!sconosciuti.contains(&"scene"));
    assert!(!c.extra_stato().contains_key("scene"));
    assert!(!c.extra_stato().contains_key("activeFloorId"));
}

#[test]
fn golden_round_trip_43_salvataggio_ancora_4x() {
    let c = leggi_campagna_grezza(FIXTURE_43).unwrap();
    for indentato in [true, false] {
        let salvata = scrivi_4x(
            &c,
            c.nome(),
            "2027-01-02T12:00:00.000Z",
            indentato,
        );
        // Formato 4.x, NON envelope 5.0.
        let valore: Value = serde_json::from_str(&salvata).unwrap();
        assert_eq!(valore["app"], "braciere");
        assert_eq!(valore["formatVersion"], 1);
        assert!(valore.get("format").is_none(), "niente envelope 5.0");
        assert_eq!(valore["campoEnvelopeFuturo"]["da"], "preservare");
        // Riapri: stato ed extra identici alla fixture.
        let riaperta = leggi_campagna_grezza(&salvata).unwrap();
        assert_eq!(riaperta.versione_origine, VersioneFormato::Envelope43);
        assert_eq!(riaperta.stato, c.stato);
        assert_eq!(riaperta.extra_envelope, c.extra_envelope);
        assert_eq!(riaperta.nome(), c.nome());
    }
    // Export stato nudo: rileggibile come legacy, stesso stato.
    let nudo = esporta_4x(&c);
    let da_nudo = leggi_campagna_grezza(&nudo).unwrap();
    assert_eq!(da_nudo.versione_origine, VersioneFormato::V0Legacy);
    assert_eq!(da_nudo.stato, c.stato);
}

#[test]
fn formati_legacy_envelope5_e_default() {
    // Stato nudo minimo: default completati senza toccare i presenti.
    let c = leggi_campagna(
        r#"{"campaignName":"Minima","characters":[],"map":{"seed":7}}"#,
    )
    .unwrap();
    assert_eq!(c.versione_origine, VersioneFormato::V0Legacy);
    assert!(c.stato["monsters"].is_array());
    assert!(c.stato["diary"].is_array());
    assert_eq!(c.stato["map"]["seed"], 7);
    // Grezza: nessun default aggiunto (semantica sanitizeState JS).
    let g = leggi_campagna_grezza(
        r#"{"campaignName":"Minima","characters":[]}"#,
    )
    .unwrap();
    assert!(g.stato.get("monsters").is_none());
    // Vecchio export annidato + extra envelope.
    let v = leggi_campagna_grezza(
        r#"{"name":"Vecchia","extra":1,"state":{"characters":[],"campaignName":"Vecchia"}}"#,
    )
    .unwrap();
    assert_eq!(v.versione_origine, VersioneFormato::V0Legacy);
    assert_eq!(v.extra_envelope["extra"], 1);
    // Envelope 5.0 in lettura; riscritto in 4.x diventa 4.3.
    let e = leggi_campagna_grezza(
        r#"{"format":"braciere","version":1,"appVersion":"5.0.0","state":{"characters":[],"campaignName":"Env","futuro":true}}"#,
    )
    .unwrap();
    assert_eq!(e.versione_origine, VersioneFormato::V1Envelope);
    let salvata = scrivi_4x(&e, e.nome(), "2027-01-02T12:00:00Z", false);
    let riaperta = leggi_campagna_grezza(&salvata).unwrap();
    assert_eq!(riaperta.versione_origine, VersioneFormato::Envelope43);
    assert_eq!(riaperta.stato, e.stato);
    // Envelope 5.0 scritto dal percorso nativo: rileggibile.
    let env = scrivi_envelope(&e, "5.0.0", "2027-01-02T12:00:00Z");
    assert_eq!(
        leggi_campagna_grezza(&env).unwrap().stato,
        e.stato
    );
}

#[test]
fn rifiuti_chiari_senza_distruggere() {
    assert_eq!(leggi_campagna_grezza("").unwrap_err(), ErroreDati::Vuoto);
    assert!(matches!(
        leggi_campagna_grezza("{rotto").unwrap_err(),
        ErroreDati::JsonNonValido(_)
    ));
    assert_eq!(
        leggi_campagna_grezza("[1,2]").unwrap_err(),
        ErroreDati::NonOggetto
    );
    assert_eq!(
        leggi_campagna_grezza(r#"{"qualcosa":1}"#).unwrap_err(),
        ErroreDati::NonCampagna
    );
    assert_eq!(
        leggi_campagna_grezza(
            r#"{"app":"braciere","formatVersion":2,"state":{"characters":[]}}"#
        )
        .unwrap_err(),
        ErroreDati::VersioneFutura("2".into())
    );
    assert_eq!(
        leggi_campagna_grezza(
            r#"{"app":"braciere","formatVersion":"uno","state":{"characters":[]}}"#
        )
        .unwrap_err(),
        ErroreDati::VersioneIlleggibile
    );
    assert_eq!(
        leggi_campagna_grezza(
            r#"{"app":"braciere","formatVersion":1,"state":{}}"#
        )
        .unwrap_err(),
        ErroreDati::EnvelopeSenzaStato
    );
    assert_eq!(
        leggi_campagna_grezza(r#"{"format":"braciere","version":99,"state":{}}"#)
            .unwrap_err(),
        ErroreDati::VersioneFutura("99".into())
    );
    // BOM tollerato, anche sulla fixture vera.
    assert!(leggi_campagna_grezza(&format!("\u{feff}{FIXTURE_43}")).is_ok());
    // Codici stabili per il ponte.
    assert_eq!(ErroreDati::VersioneFutura("2".into()).codice(), "versione_futura");
}

#[test]
fn da_parti_ui_reinserisce_extra_e_toglie_contenitore() {
    let mut stato = Map::new();
    stato.insert("campaignName".into(), json!("Tavolo"));
    stato.insert("characters".into(), json!([]));
    stato.insert(
        "campiSconosciuti50".into(),
        json!({"stato": {"x": 1}, "envelope": {}}),
    );
    stato.insert("scene".into(), json!({"specchio": true}));
    let mut extra = Map::new();
    extra.insert("campoFuturo".into(), json!({"a": 1}));
    extra.insert("campaignName".into(), json!("NON deve vincere"));
    extra.insert("scene".into(), json!("runtime"));
    let mut extra_env = Map::new();
    extra_env.insert("campoEnvelope".into(), json!(true));
    extra_env.insert("formatVersion".into(), json!(99));
    let c = Campagna::da_parti_ui(stato, &extra, extra_env);
    assert_eq!(c.stato["campoFuturo"]["a"], 1);
    assert_eq!(c.stato["campaignName"], "Tavolo");
    assert!(c.stato.get("campiSconosciuti50").is_none());
    assert!(c.stato.get("scene").is_none());
    assert_eq!(c.extra_envelope["campoEnvelope"], true);
    assert!(c.extra_envelope.get("formatVersion").is_none());
    let salvata = scrivi_4x(&c, "Tavolo", "2027-01-02T12:00:00Z", false);
    let v: Value = serde_json::from_str(&salvata).unwrap();
    assert_eq!(v["formatVersion"], 1);
    assert_eq!(v["campoEnvelope"], true);
    assert_eq!(v["state"]["campoFuturo"]["a"], 1);
}

#[test]
fn piano_copia_pre50_e_snapshot_senza_segreti() {
    let percorso = Path::new("/tmp/campagna.braciere");
    assert_eq!(
        nome_copia_pre50(percorso),
        Path::new("/tmp/campagna.pre-5.0.braciere")
    );
    // File 4.3 sul disco → copia se un giorno si salva envelope.
    assert!(piano_salvataggio(percorso, Some(FIXTURE_43)).crea_copia_pre50);
    assert!(!piano_salvataggio(
        percorso,
        Some(r#"{"format":"braciere","version":1,"state":{"characters":[]}}"#)
    )
    .crea_copia_pre50);
    assert!(!piano_salvataggio(percorso, None).crea_copia_pre50);

    let c = leggi_campagna_grezza(FIXTURE_43).unwrap();
    let snap = snapshot_giocatore_json(&c).to_string();
    for segreto in [
        "campoFuturoSconosciuto",
        "altroCampoFuturo",
        "campiSconosciuti50",
        "\"diary\"",
        "\"dmPins\"",
        "\"scene\"",
    ] {
        assert!(!snap.contains(segreto), "trapelato: {segreto}");
    }
}
