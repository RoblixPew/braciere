---
area: sicurezza
titolo: Sicurezza
versione: 4.2.1
commit: 1798d6503cd1e51c8ebb08b75286ee1067bfd1a6
data: 2027-01-01
stato: parziale
scope:
  - apps/android-player/src-tauri/capabilities/default.json
  - apps/android-player/src-tauri/src/lib.rs
  - apps/android-player/src-tauri/gen/android/app/src/main/AndroidManifest.xml
  - docs/aggiornamenti-firmati.md
verifiche:
  - node --test tests/release.test.js
  - revisione capabilities/permessi a ogni cambio di scope
scope_hash: sha256:78233da47e39daa1f86cf9f62e582c0d4b91ea47cc5c104dedfaad0bc4acd4d8
---

# Sicurezza

## Finding

- **SEC-01** [chiuso] Chiave SSH committata per errore nel repo
  pubblico il 2026-12-31, rimossa con commit dedicato e revocata
  (confermato da RoblixPew il 2027-01-01). La rimozione da sola non
  annulla l'esposizione: la revoca era il passo necessario.
- **SEC-02** [chiuso-codice] Superficie nativa del giocatore: nel
  crate APK non esistono comandi DM, capabilities vuote, solo
  permesso INTERNET, niente cleartext, backup disattivato. Il deep
  link accetta solo codici `[A-Z0-9-]` validati in Rust.
- **SEC-03** [aperto] Permessi giocatori negati di default
  (movimento, bersaglio, dadi solo se il DM concede; mostri
  nascosti finché non rivelati): da ri-verificare dal vivo a ogni
  cambio del protocollo sessione, lato payload e non solo UI.
- **SEC-04** [aperto] Firma degli aggiornamenti desktop e firma
  APK stabile dipendono da secret di RoblixPew non ancora
  configurati: senza, niente aggiornamenti firmati e il tag APK
  fallisce (di proposito, vedi APK-09).
- **SEC-05** [parziale] Contenuti pubblici solo SRD/originali:
  mantenere il confine a ogni aggiunta di mostri/magie/guide.
