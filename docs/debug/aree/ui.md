---
area: ui
titolo: Interfaccia e accessibilità
versione: 4.3.0
commit: 1798d6503cd1e51c8ebb08b75286ee1067bfd1a6
data: 2027-01-01
stato: parziale
scope:
  - src/styles/ui43.css
  - src/styles/ux43.css
  - tests/ui43.test.js
  - docs/guida/audit-ui.md
verifiche:
  - node --test tests/ui43.test.js
  - verifica visiva ogni superficie (desktop, telefono con notch, finestre staccate)
scope_hash: sha256:d9a6c6c9951023085704edfcdcdc215fcb1ee3468895e2ef91652150990edd9f
---

# Interfaccia e accessibilità

Regola dal 2026-12-27: qualità prima della velocità — controllare la
UI di ogni singolo elemento, debug anche visivo/grafico e
sovrapposizioni, non solo funzionale. I test non sostituiscono
l'occhio.

## Finding

- **UI-01** [chiuso-codice] Sessione e Iniziativa come sezioni
  separate senza senso: una sola sezione Sessione e iniziativa,
  niente voce Iniziativa separata (test dedicato).
- **UI-02** [chiuso-codice] Duplicati in Archivio e schede laterali
  non contestuali: rimossi i duplicati, schede laterali contestuali
  alla Mappa (solo quattro), detach contestuale, toolbar mappa
  raggruppata per compito con handler intatti.
- **UI-03** [chiuso-codice] Undo incoerente tra sezioni: una coppia
  annulla/ripeti per contesto con etichette unificate; label visibili
  sui segni, safe-area e target 44px unificati.
- **UI-04** [chiuso-codice] Sorprese 4.3.0: barra del turno ricavata
  dallo stato esistente e Modalità tavolo con un tasto, coperte da
  test.
- **UI-05** [aperto] Verifica visiva completa 4.3.0 da fare sulla
  build finale: ogni tab/pannello/dialogo/finestra staccata a
  dimensioni piccole e grandi, telefono con notch, temi/OLED in tutte
  le finestre, niente sovrapposizioni. Finché non è fatta, la UI non
  è "verificata" anche se i test passano.
- **UI-06** [parziale] Strati CSS per versione (selettori ridefiniti,
  !important, z-index senza scala unica): consolidamento rimandato
  alla riscrittura 5.0; nel frattempo niente nuovo strato "final".
