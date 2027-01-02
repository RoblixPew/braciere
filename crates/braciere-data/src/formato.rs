//! Lettore tollerante, migrazione in lettura, salvataggio 4.x.
//! Adattato dal crate a monte: riconosciuto l'envelope reale 4.3,
//! salvataggio [`scrivi_4x`] nello stesso envelope, campi sconosciuti
//! di stato ed envelope preservati.

use serde_json::{json, Map, Value};
use std::path::{Path, PathBuf};

/// Tetto dimensione file campagna (4.3.0: 50 MB).
pub const DIMENSIONE_MASSIMA_BYTE: usize = 50 * 1024 * 1024;

/// Campi noti dello stato 4.3 (chiavi di `defaultState()` più il
/// contenitore dei campi sconosciuti preservati). Servono per
/// l'impronta di versione, i default di migrazione e per separare i
/// campi sconosciuti da preservare. Duplicata nella glue JS
/// (fallback): un test JS verifica che le liste coincidano.
pub const CAMPI_NOTI: &[&str] = &[
    "v", "characters", "selectedId", "map", "baseBackup", "drawing",
    "grid", "adv", "history", "diceSet", "diceCustom", "spellFavs",
    "autosaveOn", "diceSound", "diceShake", "initiative",
    "sessionNotes", "diary", "prep", "homebrewSpells", "tables",
    "effects", "campaignName", "monsters", "selectedMonsterId",
    "npcs", "selectedNpcId", "handouts", "factions", "loot", "clock",
    "creatures", "fog", "templates", "dmPins", "maps", "currentMapId",
    "unit", "encounter",
    // Contenitore UI dei campi sconosciuti: viaggia nello stato
    // locale, mai nel file (in scrittura viene sciolto).
    "campiSconosciuti50",
];

/// Specchi runtime che la UI 4.3 aggiunge allo stato e serializza
/// (`state.scene`, `state.activeFloorId`): derivati dalla voce mappa
/// attiva, rigenerati in lettura. Preservarli farebbe divergere la
/// copia dalla scena vera: non sono campi sconosciuti.
pub const CAMPI_RUNTIME: &[&str] = &["scene", "activeFloorId"];

/// Chiavi note dell'envelope (4.3 e 5.0): il resto è sconosciuto da
/// preservare in riscrittura.
pub const CAMPI_ENVELOPE_NOTI: &[&str] = &[
    "app", "formatVersion", "name", "savedAt", "state",
    "format", "version", "appVersion",
];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum VersioneFormato {
    /// Stato nudo legacy o vecchio export `{state:{...}}`.
    V0Legacy,
    /// Envelope reale 4.x: `{app:"braciere", formatVersion:1, state}`.
    Envelope43,
    /// Envelope 5.0 `{format:"braciere", version:1, state}` (lettura).
    V1Envelope,
    /// Formato futuro: non leggere, non distruggere.
    Futura(u64),
    Sconosciuta,
}

impl VersioneFormato {
    pub fn nome(&self) -> &'static str {
        match self {
            VersioneFormato::V0Legacy => "legacy",
            VersioneFormato::Envelope43 => "4.3",
            VersioneFormato::V1Envelope => "envelope-5.0",
            VersioneFormato::Futura(_) => "futura",
            VersioneFormato::Sconosciuta => "sconosciuta",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ErroreDati {
    Vuoto,
    TroppoGrande(usize),
    JsonNonValido(String),
    NonOggetto,
    NonCampagna,
    VersioneIlleggibile,
    /// Versione futura come testo (la 4.3 la mostra all'utente).
    VersioneFutura(String),
    EnvelopeSenzaStato,
    Io(String),
}

impl ErroreDati {
    /// Codice stabile per il ponte JSON: la glue lo mappa sul
    /// messaggio italiano 4.3 identico al fallback JS.
    pub fn codice(&self) -> &'static str {
        match self {
            ErroreDati::Vuoto | ErroreDati::NonOggetto => "vuoto",
            ErroreDati::TroppoGrande(_) => "troppo_grande",
            ErroreDati::JsonNonValido(_) => "json_non_valido",
            ErroreDati::NonCampagna => "non_riconosciuto",
            ErroreDati::VersioneIlleggibile => "versione_illeggibile",
            ErroreDati::VersioneFutura(_) => "versione_futura",
            ErroreDati::EnvelopeSenzaStato => "senza_stato",
            ErroreDati::Io(_) => "io",
        }
    }
}

impl std::fmt::Display for ErroreDati {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            ErroreDati::Vuoto => write!(f, "file vuoto"),
            ErroreDati::TroppoGrande(n) => write!(
                f, "file troppo grande: {n} byte (tetto {DIMENSIONE_MASSIMA_BYTE})"),
            ErroreDati::JsonNonValido(e) => write!(f, "JSON non valido: {e}"),
            ErroreDati::NonOggetto => {
                write!(f, "la campagna deve essere un oggetto JSON")
            }
            ErroreDati::NonCampagna => {
                write!(f, "non sembra una campagna Braciere (nessun campo noto)")
            }
            ErroreDati::VersioneIlleggibile => {
                write!(f, "versione del formato illeggibile")
            }
            ErroreDati::VersioneFutura(v) => write!(
                f,
                "campagna di formato più recente (versione {v}): aggiorna Braciere per aprirla"
            ),
            ErroreDati::EnvelopeSenzaStato => {
                write!(f, "envelope braciere senza stato della campagna")
            }
            ErroreDati::Io(e) => write!(f, "errore file: {e}"),
        }
    }
}

impl std::error::Error for ErroreDati {}

/// Campagna in memoria: stato JSON completo (sconosciuti inclusi,
/// verbatim) più i campi sconosciuti dell'envelope separati.
#[derive(Debug, Clone, PartialEq)]
pub struct Campagna {
    pub stato: Map<String, Value>,
    pub versione_origine: VersioneFormato,
    pub nome_file: Option<String>,
    pub extra_envelope: Map<String, Value>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct ConteggiCampagna {
    pub personaggi: usize,
    pub mostri: usize,
    pub npc: usize,
    pub diario: usize,
    pub handout: usize,
    pub fazioni: usize,
    pub mappe: usize,
}

impl Campagna {
    pub fn nuova_vuota(nome: &str) -> Self {
        let mut stato = Map::new();
        stato.insert("campaignName".into(), json!(nome));
        completa_default(&mut stato);
        Campagna {
            stato,
            versione_origine: VersioneFormato::Envelope43,
            nome_file: Some(nome.to_string()),
            extra_envelope: Map::new(),
        }
    }

    /// Da parti UI: stato sanificato dalla UI 4.3 (che scarta gli
    /// sconosciuti) + extra da reinserire. Lo stato vince sugli extra
    /// omonimi; contenitore e specchi runtime non entrano nel file.
    pub fn da_parti_ui(
        stato: Map<String, Value>,
        extra_stato: &Map<String, Value>,
        extra_envelope: Map<String, Value>,
    ) -> Self {
        let mut stato = stato;
        stato.remove("campiSconosciuti50");
        for campo in CAMPI_RUNTIME {
            stato.remove(*campo);
        }
        for (chiave, valore) in extra_stato {
            if CAMPI_RUNTIME.contains(&chiave.as_str())
                || chiave == "campiSconosciuti50"
            {
                continue;
            }
            stato.entry(chiave.clone()).or_insert_with(|| valore.clone());
        }
        let extra_envelope = extra_envelope
            .into_iter()
            .filter(|(k, _)| !CAMPI_ENVELOPE_NOTI.contains(&k.as_str()))
            .collect();
        Campagna {
            stato,
            versione_origine: VersioneFormato::Envelope43,
            nome_file: None,
            extra_envelope,
        }
    }

    pub fn nome(&self) -> &str {
        self.nome_file
            .as_deref()
            .filter(|n| !n.is_empty())
            .or_else(|| self.stato.get("campaignName").and_then(Value::as_str))
            .unwrap_or("Campagna senza nome")
    }

    pub fn conteggi(&self) -> ConteggiCampagna {
        let len = |chiave: &str| {
            self.stato.get(chiave).and_then(Value::as_array)
                .map(Vec::len).unwrap_or(0)
        };
        ConteggiCampagna {
            personaggi: len("characters"),
            mostri: len("monsters"),
            npc: len("npcs"),
            diario: len("diary"),
            handout: len("handouts"),
            fazioni: len("factions"),
            mappe: len("maps"),
        }
    }

    pub fn campi_sconosciuti(&self) -> Vec<&str> {
        self.stato.keys().map(String::as_str)
            .filter(|k| !CAMPI_NOTI.contains(k) && !CAMPI_RUNTIME.contains(k))
            .collect()
    }

    /// Sottoinsieme sconosciuto dello stato, da custodire mentre la
    /// UI sanifica (la sanificazione 4.3 lo scarterebbe).
    pub fn extra_stato(&self) -> Map<String, Value> {
        self.stato.iter()
            .filter(|(k, _)| !CAMPI_NOTI.contains(&k.as_str())
                && !CAMPI_RUNTIME.contains(&k.as_str()))
            .map(|(k, v)| (k.clone(), v.clone()))
            .collect()
    }
}

/// Rileva la versione dal valore JSON già parsato.
pub fn rileva_versione(valore: &Value) -> VersioneFormato {
    let Some(oggetto) = valore.as_object() else {
        return VersioneFormato::Sconosciuta;
    };
    if oggetto.get("format").and_then(Value::as_str) == Some("braciere") {
        return match oggetto.get("version").and_then(Value::as_u64) {
            Some(1) => VersioneFormato::V1Envelope,
            Some(v) if v > 1 => VersioneFormato::Futura(v),
            _ => VersioneFormato::Sconosciuta,
        };
    }
    if oggetto.get("app").and_then(Value::as_str) == Some("braciere")
        && oggetto.contains_key("formatVersion")
    {
        return match oggetto.get("formatVersion").and_then(Value::as_f64) {
            Some(v) if v > 1.0 => VersioneFormato::Futura(v as u64),
            Some(_) => VersioneFormato::Envelope43,
            None => VersioneFormato::Sconosciuta,
        };
    }
    let stato_con_personaggi = oggetto.get("state")
        .and_then(|s| s.get("characters")).map(Value::is_array)
        .unwrap_or(false);
    if stato_con_personaggi
        || oggetto.get("characters").map(Value::is_array).unwrap_or(false)
    {
        return VersioneFormato::V0Legacy;
    }
    // Impronta legacy: almeno due campi noti (uno solo potrebbe
    // essere un JSON estraneo con un campo omonimo).
    let noti = CAMPI_NOTI.iter()
        .filter(|c| oggetto.contains_key(**c)).count();
    if noti >= 2 {
        VersioneFormato::V0Legacy
    } else {
        VersioneFormato::Sconosciuta
    }
}

/// Completa i campi noti assenti coi default 4.x (migrazione senza
/// perdita: presenti, noti o sconosciuti, non vengono toccati).
fn completa_default(stato: &mut Map<String, Value>) {
    let default: &[(&str, Value)] = &[
        ("v", json!(1)),
        ("campaignName", json!("Nuova campagna")),
        ("characters", json!([])),
        ("selectedId", Value::Null),
        ("monsters", json!([])),
        ("selectedMonsterId", Value::Null),
        ("npcs", json!([])),
        ("selectedNpcId", Value::Null),
        ("creatures", json!([])),
        ("diary", json!([])),
        ("handouts", json!([])),
        ("factions", json!([])),
        ("loot", json!([])),
        ("effects", json!([])),
        ("maps", json!([])),
        ("currentMapId", Value::Null),
        ("templates", json!([])),
        ("dmPins", json!([])),
        ("fog", json!({})),
        ("drawing", json!({"objects": []})),
        ("grid", json!({"on": true, "size": 50})),
        ("adv", json!("normale")),
        ("history", json!([])),
        ("diceCustom", json!([])),
        ("spellFavs", json!([])),
        ("initiative", json!({"entries": [], "activeId": null, "round": 1})),
        ("encounter", Value::Null),
        ("clock", json!({"day": 1, "minutes": 480, "timers": []})),
        ("homebrewSpells", json!([])),
        ("tables", Value::Null),
        ("prep", Value::Null),
        ("sessionNotes", json!("")),
        ("unit", json!("m")),
    ];
    for (chiave, valore) in default {
        stato.entry(chiave.to_string()).or_insert_with(|| valore.clone());
    }
}

fn extra_da_envelope(oggetto: &Map<String, Value>) -> Map<String, Value> {
    oggetto.iter()
        .filter(|(k, _)| !CAMPI_ENVELOPE_NOTI.contains(&k.as_str()))
        .map(|(k, v)| (k.clone(), v.clone()))
        .collect()
}

/// Legge una campagna completando i default dei campi noti assenti.
/// Tollerante: BOM, sconosciuti, noti assenti. Rifiuta con errore
/// chiaro vuoto/enorme/rotto/non-campagna/futuro. Mai tocca l'originale.
pub fn leggi_campagna(testo: &str) -> Result<Campagna, ErroreDati> {
    leggi_interna(testo, true)
}

/// Come [`leggi_campagna`] ma stato **verbatim**, senza default: è il
/// percorso UI 4.3, dove la migrazione è `sanitizeState()` e un
/// default Rust (es. `monsters: []`) cambierebbe la semantica JS
/// (mostri assenti = preset). Round-trip esatto con [`scrivi_4x`].
pub fn leggi_campagna_grezza(testo: &str) -> Result<Campagna, ErroreDati> {
    leggi_interna(testo, false)
}

fn leggi_interna(testo: &str, completa: bool) -> Result<Campagna, ErroreDati> {
    if testo.len() > DIMENSIONE_MASSIMA_BYTE {
        return Err(ErroreDati::TroppoGrande(testo.len()));
    }
    let testo = testo.strip_prefix('\u{feff}').unwrap_or(testo);
    if testo.trim().is_empty() {
        return Err(ErroreDati::Vuoto);
    }
    let valore: Value = serde_json::from_str(testo)
        .map_err(|e| ErroreDati::JsonNonValido(e.to_string()))?;
    let oggetto = valore.as_object().ok_or(ErroreDati::NonOggetto)?;
    let finisci = |mut stato: Map<String, Value>,
                   versione: VersioneFormato,
                   nome_file: Option<String>,
                   extra_envelope: Map<String, Value>| {
        if completa {
            completa_default(&mut stato);
        }
        Campagna { stato, versione_origine: versione, nome_file, extra_envelope }
    };
    let nome_envelope = oggetto.get("name")
        .and_then(Value::as_str).map(str::to_string);
    match rileva_versione(&valore) {
        VersioneFormato::Futura(_) => {
            let v = oggetto.get("formatVersion")
                .or_else(|| oggetto.get("version"))
                .map(|v| v.to_string()).unwrap_or_default();
            Err(ErroreDati::VersioneFutura(v))
        }
        VersioneFormato::Sconosciuta => {
            if oggetto.get("app").and_then(Value::as_str) == Some("braciere")
                && oggetto.contains_key("formatVersion")
            {
                Err(ErroreDati::VersioneIlleggibile)
            } else {
                Err(ErroreDati::NonCampagna)
            }
        }
        VersioneFormato::Envelope43 => {
            // Parità JS 4.3: senza personaggi lo stato è danneggiato.
            let stato = oggetto.get("state").and_then(Value::as_object)
                .filter(|s| s.get("characters")
                    .map(Value::is_array).unwrap_or(false))
                .ok_or(ErroreDati::EnvelopeSenzaStato)?;
            Ok(finisci(stato.clone(), VersioneFormato::Envelope43,
                       nome_envelope, extra_da_envelope(oggetto)))
        }
        VersioneFormato::V1Envelope => {
            let stato = oggetto.get("state").and_then(Value::as_object)
                .ok_or(ErroreDati::EnvelopeSenzaStato)?;
            Ok(finisci(stato.clone(), VersioneFormato::V1Envelope,
                       nome_envelope, extra_da_envelope(oggetto)))
        }
        VersioneFormato::V0Legacy => {
            if let Some(stato) = oggetto.get("state")
                .and_then(Value::as_object)
                .filter(|s| s.get("characters")
                    .map(Value::is_array).unwrap_or(false))
            {
                return Ok(finisci(stato.clone(), VersioneFormato::V0Legacy,
                                  nome_envelope, extra_da_envelope(oggetto)));
            }
            Ok(finisci(oggetto.clone(), VersioneFormato::V0Legacy,
                       None, Map::new()))
        }
    }
}

/// Formato di salvataggio corrente: envelope 4.x
/// `{app:"braciere", formatVersion:1, name, savedAt, state}`, come
/// scrive la 4.3 (`campaignContents`), sconosciuti inclusi.
/// `salvato_il` ISO-8601 dal chiamante (niente orologio nel crate).
/// Chiavi ordinate (serde_json senza preserve_order): la 4.3 legge
/// qualsiasi ordine.
pub fn scrivi_4x(
    campagna: &Campagna, nome: &str, salvato_il: &str, indentato: bool,
) -> String {
    let mut envelope = Map::new();
    envelope.insert("app".into(), json!("braciere"));
    envelope.insert("formatVersion".into(), json!(1));
    envelope.insert("name".into(), json!(nome));
    envelope.insert("savedAt".into(), json!(salvato_il));
    for (chiave, valore) in &campagna.extra_envelope {
        if !CAMPI_ENVELOPE_NOTI.contains(&chiave.as_str()) {
            envelope.insert(chiave.clone(), valore.clone());
        }
    }
    envelope.insert("state".into(), Value::Object(campagna.stato.clone()));
    let valore = Value::Object(envelope);
    if indentato {
        serde_json::to_string_pretty(&valore).unwrap_or_default()
    } else {
        serde_json::to_string(&valore).unwrap_or_default()
    }
}

/// Envelope v1 5.0: **non** è il salvataggio corrente (vedi
/// [`scrivi_4x`]); resta per il percorso nativo futuro con copia
/// pre-5.0, quando ogni rilettura sarà provata.
pub fn scrivi_envelope(
    campagna: &Campagna, versione_app: &str, salvato_il: &str,
) -> String {
    let envelope = json!({
        "format": "braciere",
        "version": 1,
        "appVersion": versione_app,
        "savedAt": salvato_il,
        "state": Value::Object(campagna.stato.clone()),
    });
    serde_json::to_string_pretty(&envelope).unwrap_or_default()
}

/// Export stato nudo (vecchio export del tavolo, la 4.3 lo rilegge).
/// Non è il salvataggio campagna: quello è [`scrivi_4x`].
pub fn esporta_4x(campagna: &Campagna) -> String {
    serde_json::to_string(&Value::Object(campagna.stato.clone()))
        .unwrap_or_default()
}

pub fn nome_copia_pre50(percorso: &Path) -> PathBuf {
    let nome = percorso.file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| "campagna.braciere".into());
    let base = nome.strip_suffix(".braciere").unwrap_or(&nome);
    percorso.with_file_name(format!("{base}.pre-5.0.braciere"))
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PianoSalvataggio {
    pub crea_copia_pre50: bool,
    pub percorso_copia: PathBuf,
}

/// La copia pre-5.0 serve solo se sul disco c'è un file 4.x (legacy o
/// envelope 4.3) e il salvataggio lo convertirebbe in envelope 5.0.
/// Finché si salva in 4.x non serve mai.
pub fn piano_salvataggio(
    percorso: &Path, contenuto_esistente: Option<&str>,
) -> PianoSalvataggio {
    let crea = match contenuto_esistente {
        Some(testo) => {
            let testo = testo.strip_prefix('\u{feff}').unwrap_or(testo);
            serde_json::from_str::<Value>(testo)
                .map(|v| matches!(rileva_versione(&v),
                    VersioneFormato::V0Legacy | VersioneFormato::Envelope43))
                .unwrap_or(false)
        }
        None => false,
    };
    PianoSalvataggio {
        crea_copia_pre50: crea,
        percorso_copia: nome_copia_pre50(percorso),
    }
}

/// Salva in envelope v1 con copia pre-5.0 e scrittura atomica. Solo
/// nativo: su WASM `std::fs` è uno stub che fallisce (audit §4).
#[cfg(not(target_arch = "wasm32"))]
pub fn salva_campagna_su_file(
    percorso: &Path, campagna: &Campagna,
    versione_app: &str, salvato_il: &str,
) -> Result<PianoSalvataggio, ErroreDati> {
    let esistente = std::fs::read_to_string(percorso).ok();
    let piano = piano_salvataggio(percorso, esistente.as_deref());
    if piano.crea_copia_pre50 && !piano.percorso_copia.exists() {
        if let Some(contenuto) = &esistente {
            std::fs::write(&piano.percorso_copia, contenuto)
                .map_err(|e| ErroreDati::Io(e.to_string()))?;
        }
    }
    let testo = scrivi_envelope(campagna, versione_app, salvato_il);
    let temporaneo = percorso.with_extension("braciere.tmp");
    std::fs::write(&temporaneo, &testo)
        .map_err(|e| ErroreDati::Io(e.to_string()))?;
    std::fs::rename(&temporaneo, percorso)
        .map_err(|e| ErroreDati::Io(e.to_string()))?;
    Ok(piano)
}
