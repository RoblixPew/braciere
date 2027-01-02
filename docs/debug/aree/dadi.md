---
area: dadi
titolo: Dadi 3D e gesto di lancio
versione: 4.3.0
commit: 1798d6503cd1e51c8ebb08b75286ee1067bfd1a6
data: 2027-01-01
stato: parziale
scope:
  - src/js/core/04-dadi.js
  - src/js/core/05-dadi-3d.js
  - src/js/sheets/07-dadi-gesto.js
  - tests/dice43.test.js
  - tests/dice.test.js
verifiche:
  - node --test tests/dice43.test.js tests/dice.test.js
  - prova dal vivo prepara-agita-rilascia (mouse e touch)
scope_hash: sha256:7b1ce1d7b0e443f002e99c6eb57c0ee6252b3d3a5fc9fd3bb6391158bf5abc8a
---

# Dadi 3D e gesto di lancio

Requisito storico: dadi che sembrano realmente lanciati — il tasto li
prepara senza lanciarli, il lancio lo fa l'utente tenendoli in mano,
agitandoli e rilasciandoli; nessun risultato pre-deciso, faccia letta
a dado fermo.

## Finding

- **DADI-01** [chiuso-codice] Non si poteva agitare durante/dopo un
  lancio precedente né appena selezionati: la macchina a stati ora
  permette grab durante il volo (interrompe e prende in mano),
  selezione durante il volo in coda (vince l'ultima, compare a dadi
  fermi), shake con preparato che interrompe e lancia.
- **DADI-02** [chiuso-codice] Regressione flick: movimento >72px non
  latcha più la presa; flick rapido e stati invalidi restano fuori.
  Solo il proprietario chiude la presa; Escape/blur/pointercancel
  ripristinano l'anteprima, il rilascio con lancio no.
- **DADI-03** [chiuso-codice] La macchina decide solo azioni di
  flusso, mai valori (test dedicato); context-lost annulla senza
  risultato e non legge i dadi in volo.
- **DADI-04** [aperto] Sensazione del lancio prepara-agita-rilascia da
  giudicare dal vivo (mouse e touch, finestra Dadi ingrandita): i test
  provano la macchina a stati, non la mano.
- **DADI-05** [parziale] Formule kh/kl, finiture personalizzabili al
  100%, nome ai tiri importanti: presenti; ri-verificare dal vivo a
  ogni cambio del gesto o della fisica.
