---
area: apk-android
titolo: APK Android giocatori
versione: 4.2.1
commit: 1798d6503cd1e51c8ebb08b75286ee1067bfd1a6
data: 2027-01-01
stato: parziale
scope:
  - apps/android-player/**
  - .github/workflows/android-player.yml
  - docs/apk-android-it.md
  - tools/build.js
verifiche:
  - node --test tests/release.test.js
  - node apps/android-player/build-frontend.js
  - cargo check (crate giocatori, host)
scope_hash: sha256:74106cddb94a848b52a5e0f319d72c7e55fd0893bc074fec7660995a413e7307
---

# APK Android giocatori

Audit 4.3.0 sui due vecchi APK e riscrittura da zero. "Chiuso-codice"
significa: corretto nel codice, verifica CI/telefono ancora pendente.

## Finding

- **APK-01** [chiuso-codice] Due APK guscio DM completo (android.yml +
  android-session.yml sullo stesso crate desktop): rimossi, resta un
  solo APK giocatori dal crate dedicato `apps/android-player`.
- **APK-02** [chiuso-codice] Comandi DM invocabili dalla webview
  giocatore (label `main` mutabile, stesso binario): nel nuovo crate
  non esistono comandi registrati e le capabilities sono vuote.
- **APK-03** [parziale] Progetto Android non committato e patchato con
  sed/regex in CI: ora manifest canonico committato + overlay con
  asserzioni (`android-overlay.js`); il resto di `gen/android` lo
  genera ancora la CI (`cargo tauri android init --ci`) perché in
  locale manca la toolchain Android. Prima run CI da verificare:
  se il template differisce, l'overlay fallisce dicendo dove.
- **APK-04** [chiuso-codice] Firma effimera verde senza secret anche
  in release: ora su tag i 4 secret `ANDROID_KEYSTORE_*` sono
  obbligatori (fail immediato), effimero solo dispatch esplicito
  con warning e mai pubblicato, push/PR non firmati.
- **APK-05** [chiuso-codice] Gate dimensione 80 MB inutile: ora gate
  20 MB, target 15 MB, verificati sull'APK insieme a identifier,
  versionCode, minSdk 24 e solo arm64-v8a.
- **APK-06** [chiuso-codice] Icone PNG sessione corrotte dalla copia
  UTF-8 in `tools/build.js` (hash diversi dalla sorgente): copia
  binaria ovunque + test hash in cartella temporanea. `dist/` e
  `docs/` nel repo vanno rigenerati dal coordinatore a fine gate.
- **APK-07** [aperto] APK nuovo mai compilato con SDK Android né
  provato su telefono (qui mancano SDK/Java/Tauri CLI): serve la
  prima run CI verde e la prova dal vivo (installazione, notch,
  ingresso sessione, deep link `braciere://join/CODICE`).
- **APK-08** [aperto] Identifier cambiato in
  `io.github.roblixpew.braciere.sessioni`: disinstallazione una
  tantum della vecchia app da comunicare ai giocatori.
- **APK-09** [aperto] Secret keystore da configurare da parte di
  RoblixPew: senza, il primo tag 4.3.0 fallisce di proposito.
- **APK-10** [aperto] Vocale in APK non attivo (solo permesso
  INTERNET, niente RECORD_AUDIO): decidere se serve ai giocatori
  o resta solo browser/desktop.
