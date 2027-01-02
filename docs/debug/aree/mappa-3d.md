---
area: mappa-3d
titolo: Mappa 3D e modelli
versione: 4.3.0
commit: 1798d6503cd1e51c8ebb08b75286ee1067bfd1a6
data: 2027-01-01
stato: parziale
scope:
  - src/js/map3d.js
  - tests/map3d43.test.js
  - tests/token-drag43.test.js
  - src/js/scene43.js
verifiche:
  - node --test tests/map3d43.test.js
  - prova dal vivo DM e finestra giocatori (stessi gesti)
  - resa su GPU modesta con monitor 5K (tetto pixel, qualità Auto)
scope_hash: sha256:464e457b9714278f8f44549fc78e86cc9793ff660657c44a835861529882421d
---

# Mappa 3D e modelli

Report nato nella 4.3.0 (working tree sopra il commit 4.2.1, bump a
fine gate). "Chiuso-codice" = corretto nel codice e coperto da test,
verifica dal vivo ancora pendente.

## Finding

- **MAP-01** [chiuso-codice] Comandi 3D diversi tra DM e finestra
  giocatori: schema unico `pointerIntent` (sinistro seleziona/muove,
  destro ruota, centrale sposta, rotella zoom verso il cursore),
  presidiato da test.
- **MAP-02** [chiuso-codice] Eventi 3D che trapelavano nel 2D e pedine
  che si teletrasportavano: isolamento degli eventi e niente
  teletrasporto, con test di regressione.
- **MAP-03** [chiuso-codice] Aure pedina: sanitize, override e
  particelle con tetto (niente esplosione di particelle su GPU
  modeste).
- **MAP-04** [chiuso-codice] Classificazione bestiario→modello:
  corretti ordine/regex e ripiego per tipo; copertura generico sotto
  il 5% sui 331 mostri. Modelli nuovi leggeri (budget ≤15 mesh) e
  silhouette d'arma SRD nuove in mano.
- **MAP-05** [aperto] Resa e fluidità su PC con GPU modesta e monitor
  5K (eventuale secondo monitor) da giudicare dal vivo: i test non
  misurano FPS con scena affollata.
- **MAP-06** [aperto] Screenshot 3D 4.3.0 reali da catturare sulla
  build finale (checklist in docs/guida/checklist-screenshot.md);
  nel README gli scatti restano dichiarati 4.2.0.
- **MAP-07** [chiuso-codice] Bug dal vivo 2027-01-02: DM sposta la
  pedina di un giocatore e torna indietro. Causa: drag scriveva
  solo token.x/y senza token.loc canonico (altro piano/mappa) e
  syncTokenLocs al save ripristinava la vecchia posizione; drag
  3D inoltre senza guardia sync anti-eco. Fix: Scene43.setTokenPos
  + setTokenPos43 in drag DM 2D/3D/tastiera/spawn, mosse giocatore
  sul suo piano, eco finestre; guardia drag 3D come 2D con flush
  preserve. Regressione tests/token-drag43.test.js (simulazione
  save/sync due piani). Verifica dal vivo Mauro pendente.
- **MAP-08** [chiuso-codice] Vegetazione renderer 5.0 (2027-01-02,
  richiesta Mauro «alberi più realistici, non palle verdi»): nuovo
  modulo vegetazione.rs nel crate renderer (specie quercia/pino/
  salice/ciliegio/palma/cespuglio, rami con corteccia, chiome a
  ciuffi flat-shaded + foglie, erba a lame curve con fiori a
  macchie, aiuole/sentieri/rocce col muschio, vento in shader,
  stagioni, neon cyberpunk), budget <3400 tris/albero medio,
  test renderer 34/34, JS 228/228, screenshot prima/dopo in
  docs/pivot/screenshot-vegetazione/, report
  docs/pivot/blocco-vegetazione.md. UI/dadi intoccati. Verifica
  dal vivo GPU 5K pendente (MAP-05).
