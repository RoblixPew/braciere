---
area: scena-editor
titolo: Scena, preset ed editor mappa
versione: 4.3.0
commit: 1798d6503cd1e51c8ebb08b75286ee1067bfd1a6
data: 2027-01-01
stato: parziale
scope:
  - src/js/scene43.js
  - src/js/mapgen-levels.js
  - src/js/map/03-editor.js
  - tests/scene43.test.js
verifiche:
  - node --test tests/scene43.test.js
  - prova dal vivo città entrante e dungeon a piani con giocatori collegati
scope_hash: sha256:d8ed541a80ebff5fb932d3292562ec639a86c8c8b892af04216f9f597c2a9fee
---

# Scena, preset ed editor mappa

La 4.3.0 introduce la scena a piani con strutture entranti sopra
l'editor a livelli esistente, senza rompere le campagne 4.2.1.

## Finding

- **SCENA-01** [chiuso-codice] Migrazione campagne 4.2.1: oggetti del
  disegno convertiti 1:1 in elementi esterni, scale diventano portali,
  round-trip salva/riapri senza perdita (scena + posizione pedine).
- **SCENA-02** [chiuso-codice] Preset deterministici da seme per tutti
  i tipi; città grande con 30 edifici nominati entranti, interni
  pigri poi materializzati, caps rispettati al reload; portali
  bidirezionali e scale tra piani.
- **SCENA-03** [chiuso-codice] Snapshot giocatore puro: niente
  segreti, semi, altri piani o nebbia; controlli guidati per stanza
  irraggiungibile, scala senza arrivo, porta non su muro; timbro Casa
  in una transazione annullabile con ispettore dati.
- **SCENA-04** [chiuso-codice] Generatori strutturati: personaggio
  con lucchetti fermi alla rigenerazione, party bilanciato, negozio
  per tipo, incontro e bottino strutturati; merge editor senza
  perdere i portali.
- **SCENA-05** [aperto] Prova dal vivo con giocatori collegati:
  entrare in una struttura, salire di piano e rivelare una stanza
  intera devono restare coerenti su telefono (tempo reale, nebbia,
  pedine) — i test provano il modello, non la sessione.
