//! Golden test del ponte: gli stessi valori attesi dal JS 4.3
//! (tests/bridge.test.js li riverifica attraverso il WASM incorporato).

use braciere_bridge::abi;
use braciere_bridge::{chiama, OPERAZIONI};
use serde_json::Value;

fn valore(op: &str, input: &str) -> Value {
    let out: Value = serde_json::from_str(&chiama(op, input)).unwrap();
    assert_eq!(out["ok"], true, "{op} {input} -> {out}");
    out["valore"].clone()
}

fn errore(op: &str, input: &str) -> String {
    let out: Value = serde_json::from_str(&chiama(op, input)).unwrap();
    assert_eq!(out["ok"], false, "{op} {input} -> {out}");
    out["errore"].as_str().unwrap().to_string()
}

#[test]
fn info_elenca_le_operazioni() {
    let v = valore("ponte.info", "{}");
    assert_eq!(v["versione_ponte"], 1);
    assert_eq!(v["versione_abi"], 1);
    let ops: Vec<&str> = v["operazioni"]
        .as_array()
        .unwrap()
        .iter()
        .map(|o| o.as_str().unwrap())
        .collect();
    assert_eq!(ops, OPERAZIONI);
}

#[test]
fn concentrazione_cd_golden_4_3() {
    // JS 4.3: Math.max(10, Math.floor(dealt / 2))
    for (danno, cd) in [(0, 10), (3, 10), (19, 10), (20, 10), (21, 10), (22, 11), (50, 25), (101, 50)] {
        let v = valore("concentrazione.cd", &format!("{{\"danno\":{danno}}}"));
        assert_eq!(v["cd"], cd, "danno {danno}");
        assert_eq!(abi::bc_concentration_dc(danno), cd, "legacy danno {danno}");
    }
    assert_eq!(errore("concentrazione.cd", "{}"), "campo_danno_mancante");
    assert_eq!(errore("concentrazione.cd", "{\"danno\":-1}"), "campo_danno_mancante");
}

#[test]
fn formula_valida_media_info_golden() {
    assert_eq!(valore("formula.valida", "{\"formula\":\"2d6+3\"}")["valida"], true);
    assert_eq!(valore("formula.valida", "{\"formula\":\"banana\"}")["valida"], false);
    // Valori già asseriti dal test WASM 4.3 (tests/rust-core.test.js).
    assert_eq!(valore("formula.media", "{\"formula\":\"4d6kh3\"}")["media_x100"], 1224);
    assert_eq!(valore("formula.media", "{\"formula\":\"2d20kh1\"}")["media_x100"], 1383);
    assert_eq!(errore("formula.media", "{\"formula\":\"banana\"}"), "formula_non_valida");
    let info = valore("formula.info", "{\"formula\":\"2d6+3\"}");
    assert_eq!(info["testo"], "2d6+3");
    assert_eq!(info["minimo"], 5);
    assert_eq!(info["massimo"], 15);
    assert_eq!(info["media_x100"], 1000);
}

#[test]
fn codice_sessione_golden() {
    assert_eq!(valore("sessione.codice_valido", "{\"codice\":\"ABCDE-23456\"}")["valido"], true);
    assert_eq!(valore("sessione.codice_valido", "{\"codice\":\"AB0DE-23456\"}")["valido"], false);
    assert_eq!(errore("sessione.codice_valido", "{}"), "campo_codice_mancante");
}

#[test]
fn sotto_da_seme_coerente_col_legacy() {
    for seme in ["taverna", "preset-1", ""] {
        let v = valore(
            "generatori.sotto_da_seme",
            &format!("{{\"seme\":\"{seme}\",\"n\":100}}"),
        );
        let legacy = abi::bc_seeded_below(seme.as_ptr(), seme.len(), 100);
        assert_eq!(v["valore"], legacy, "seme {seme:?}");
        assert!(legacy < 100);
    }
}

#[test]
fn errori_sono_valori_mai_panic() {
    assert_eq!(errore("operazione.che.non.esiste", "{}"), "operazione_ignota");
    assert_eq!(errore("ponte.info", "{non json"), "json_non_valido");
    // Input vuoto = oggetto vuoto (comodo per ponte.info).
    assert_eq!(valore("ponte.info", "")["versione_ponte"], 1);
}

#[test]
fn abi_bc_call_alloc_free_risultato() {
    assert_eq!(abi::bc_abi_version(), 1);
    assert_eq!(abi::bc_bridge_version(), 1);
    let op = b"concentrazione.cd";
    let input = b"{\"danno\":50}";
    let op_ptr = abi::bc_alloc(op.len());
    let in_ptr = abi::bc_alloc(input.len());
    assert!(!op_ptr.is_null() && !in_ptr.is_null());
    unsafe {
        std::ptr::copy_nonoverlapping(op.as_ptr(), op_ptr, op.len());
        std::ptr::copy_nonoverlapping(input.as_ptr(), in_ptr, input.len());
        assert_eq!(abi::bc_call(op_ptr, op.len(), in_ptr, input.len()), 1);
        let out = std::slice::from_raw_parts(abi::bc_result_ptr(), abi::bc_result_len());
        let v: Value = serde_json::from_slice(out).unwrap();
        assert_eq!(v["valore"]["cd"], 25);
        // Operazione ignota: 0 + envelope errore, nessun panic.
        assert_eq!(abi::bc_call(op_ptr, 3, in_ptr, input.len()), 0);
        abi::bc_free(op_ptr, op.len());
        abi::bc_free(in_ptr, input.len());
    }
    assert!(abi::bc_alloc(0).is_null());
}

const FIXTURE_43: &str =
    include_str!("../../../tests/fixtures/campagna-4.3.braciere");

#[test]
fn campagna_leggi_scrivi_4x_golden_fixture_43() {
    let input = serde_json::json!({ "testo": FIXTURE_43 }).to_string();
    let v = valore("campagna.leggi", &input);
    assert_eq!(v["kind"], "campagna");
    assert_eq!(v["formato"], "4.3");
    assert_eq!(v["nome"], "La cripta del braciere");
    assert_eq!(v["conteggi"]["personaggi"], 3);
    assert_eq!(v["extraStato"]["altroCampoFuturo"], "preservami");
    assert_eq!(v["extraEnvelope"]["campoEnvelopeFuturo"]["da"], "preservare");
    assert!(v["extraStato"].get("scene").is_none(), "runtime escluso");

    // Salvataggio ancora 4.x: riapri e confronta stato/extra.
    let scrivi = serde_json::json!({
        "nome": v["nome"],
        "salvatoIl": "2027-01-02T12:00:00.000Z",
        "stato": v["stato"],
        "extraStato": v["extraStato"],
        "extraEnvelope": v["extraEnvelope"],
        "indentato": false,
    })
    .to_string();
    let contenuti = valore("campagna.scrivi_4x", &scrivi)["contenuti"]
        .as_str()
        .unwrap()
        .to_string();
    let envelope: Value = serde_json::from_str(&contenuti).unwrap();
    assert_eq!(envelope["app"], "braciere");
    assert_eq!(envelope["formatVersion"], 1);
    assert!(envelope.get("format").is_none());
    let riletta = valore(
        "campagna.leggi",
        &serde_json::json!({ "testo": contenuti }).to_string(),
    );
    // Lo stato riscritto perde solo gli specchi runtime (scene,
    // activeFloorId), rigenerati dalla UI in lettura.
    let mut stato_atteso = v["stato"].clone();
    stato_atteso.as_object_mut().unwrap().remove("scene");
    stato_atteso.as_object_mut().unwrap().remove("activeFloorId");
    assert_eq!(riletta["stato"], stato_atteso);
    assert_eq!(riletta["extraStato"], v["extraStato"]);
    assert_eq!(riletta["extraEnvelope"], v["extraEnvelope"]);
}

#[test]
fn campagna_leggi_errori_e_personaggio() {
    // File personaggio: stesso contratto di parseCampaignText 4.3.
    let v = valore(
        "campagna.leggi",
        &serde_json::json!({
            "testo": "{\"kind\":\"personaggio\",\"character\":{\"name\":\"A\"}}"
        })
        .to_string(),
    );
    assert_eq!(v["kind"], "personaggio");
    assert_eq!(v["character"]["name"], "A");
    // Futuro: codice stabile + dettaglio versione per il messaggio.
    let out: Value = serde_json::from_str(&chiama(
        "campagna.leggi",
        &serde_json::json!({
            "testo": "{\"app\":\"braciere\",\"formatVersion\":2,\"state\":{\"characters\":[]}}"
        })
        .to_string(),
    ))
    .unwrap();
    assert_eq!(out["ok"], false);
    assert_eq!(out["errore"], "versione_futura");
    assert_eq!(out["dettaglio"], "2");
    assert_eq!(errore("campagna.leggi", "{}"), "campo_testo_mancante");
    assert_eq!(
        errore("campagna.scrivi_4x", "{}"),
        "campo_stato_mancante"
    );
}
