"use strict";
/* migrations — SCRITTO A MANO (non generato): è il confine esplicito
 * sopra la logica storica.
 *
 * Realtà del sorgente (verificata 2026-12-27): Braciere NON ha una catena
 * di migrazioni versionata. Lo stato ha `v:1` da sempre, il file campagna
 * ha `formatVersion:1`, e la migrazione è sanitizeState(): ogni campo
 * mancante/ostile viene completato o clampato, quindi uno stato di
 * qualsiasi versione passata si carica completandolo. Questo modulo non
 * cambia quel comportamento: lo nomina, lo rende testabile e prepara il
 * punto in cui una futura v2 si aggancia senza toccare i chiamanti.
 *
 * Regola per il coordinatore: quando arriverà un formatVersion 2,
 * aggiungere un passo in STEPS (raw v1 -> raw v2) PRIMA di sanitizeState
 * e alzare CURRENT_FORMAT; parseCampaignText oggi rifiuta formatVersion>1
 * e va aggiornato insieme. */
const _state = require("./state.js");
const _core = require("./core.js");

const CURRENT_FORMAT = 1;          /* formatVersion del file .braciere */
const CURRENT_STATE_V = 1;         /* state.v */
const STORE_KEY = _core.STORE_KEY; /* chiave localStorage dello stato */

/* Stima della "generazione" di uno stato grezzo dai campi presenti.
   Solo diagnostica/test: il caricamento non dipende da questo. */
function detectGeneration(raw) {
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.characters))
    return "sconosciuta";
  if ("prep" in raw || "homebrewSpells" in raw || "tables" in raw)
    return "3.0+";
  if ("npcs" in raw || "handouts" in raw || "factions" in raw ||
      "loot" in raw)
    return "2.1+";
  if ("effects" in raw || "diceCustom" in raw) return "2.0+";
  if ("diary" in raw || "maps" in raw) return "1.5+";
  return "1.0";
}

/* Passi di migrazione sul grezzo, in ordine. Oggi vuoto di proposito:
   sanitizeState copre tutto il passato. Ogni passo futuro dichiara
   {from, to, apply(raw)->raw}. */
const STEPS = [];

/* Stato grezzo (localStorage, import, file) -> stato valido completo.
   Equivale esattamente a sanitizeState finché STEPS è vuoto. */
function migrateState(raw) {
  let out = raw;
  for (const step of STEPS) out = step.apply(out);
  return _state.sanitizeState(out);
}

/* Testo di un file .braciere / vecchio export -> {kind, name, state}
   con stato già migrato/sanificato. Gli errori di formato restano quelli
   di parseCampaignText (messaggi italiani per l'utente). */
function migrateCampaignText(text) {
  const parsed = _state.parseCampaignText(text);
  if (parsed.kind === "campagna")
    parsed.state = migrateState(parsed.state);
  return parsed;
}

module.exports = {
  CURRENT_FORMAT, CURRENT_STATE_V, STORE_KEY, STEPS,
  detectGeneration, migrateState, migrateCampaignText
};
