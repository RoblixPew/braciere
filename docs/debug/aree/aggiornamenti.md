---
area: aggiornamenti
titolo: Aggiornamenti automatici desktop
versione: 4.3.0
commit: 1798d6503cd1e51c8ebb08b75286ee1067bfd1a6
data: 2027-01-01
stato: parziale
scope:
  - src-tauri/src/update.rs
  - src/js/update-window.js
  - tests/update43.test.js
  - docs/aggiornamenti-firmati.md
  - .github/workflows/build.yml
verifiche:
  - node --test tests/update43.test.js
  - cargo test --manifest-path src-tauri/Cargo.toml
  - primo aggiornamento reale a una release successiva (Mac/Windows/Linux)
scope_hash: sha256:885eafa9ae29e8d08b3cd43f631ef8821e41ed68450e65434c7f5116a51d9e6b
---

# Aggiornamenti automatici desktop

Obiettivo: finestra dedicata all'apertura, salvataggio campagna,
download verificato, installazione e riavvio senza trascinamento —
anche su Mac.

## Finding

- **AGG-01** [chiuso-codice] Su Mac l'aggiornamento richiedeva il
  trascinamento in Applicazioni: ora helper copiato fuori dal bundle,
  l'app si chiude, l'helper installa con backup/rollback e riapre
  l'app (test su macchina a stati e contratto frontend↔Rust).
- **AGG-02** [chiuso-codice] Integrità solo HTTPS + dimensione: ora
  verifica anche hash SHA-256 dal digest pubblicato da GitHub per
  l'asset; niente downgrade, solo URL della release ufficiale. Le
  release pubblicano anche SHA256SUMS.txt (workflow build.yml, con
  verifica esplicita degli asset attesi prima di pubblicare).
- **AGG-03** [chiuso-codice] Rischio installazione a sorpresa:
  conto alla rovescia annullabile, Più tardi rimanda, Esc chiude
  soltanto; con sessione giocatori attiva solo banner, mai
  auto-install; offline/web/giocatori nessuna finestra.
- **AGG-04** [aperto] Primo aggiornamento reale da una versione
  installata a una release successiva mai provato dal vivo su
  Mac/Windows/Linux (helper, rollback, riapertura, avvisi firma):
  serve la prova con la 4.3.0 pubblicata e la successiva.
- **AGG-05** [aperto] Firma Ed25519 degli aggiornamenti predisposta
  ma in attesa della chiave privata come secret del proprietario
  (docs/aggiornamenti-firmati.md); build desktop non firmate per
  scelta, avvisi Gatekeeper/SmartScreen da ricordare a ogni consegna.
