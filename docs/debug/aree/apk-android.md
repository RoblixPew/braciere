---
area: apk-android
titolo: APK Android giocatori
versione: 4.3.0
commit: 1798d6503cd1e51c8ebb08b75286ee1067bfd1a6
data: 2027-01-02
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
scope_hash: sha256:b6382493389cc5ed419f6a9f1214317ec35856ee71c48ab7ef8c3f8e836f3902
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
  locale manca la toolchain Android. Prima run CI
  (ephemeral_signing, 2027-01-02) fallita come previsto
  dall'asserzione: il template Tauri attuale NON include
  `signingConfigs`/`keystore.properties` (la doc ufficiale chiede
  di aggiungerlo a mano in build.gradle.kts). Fix: l'overlay ora
  inietta la firma da keystore.properties in forma condizionale
  (senza file, build non firmata compila lo stesso), con fixture
  template attuale + idempotenza in tests/release.test.js.
  Run #5 (2027-01-02) superato l'overlay ma fallita in Gradle
  `processUniversalReleaseMainManifest` (ManifestMerger2: Error
  parsing AndroidManifest.xml): causa il commento del manifest
  canonico con `--ci` — nei commenti XML `--` è vietato, manifest
  non ben formato (riprodotto con parser XML locale). Fix: commento
  riscritto, overlay valida i commenti XML e fa escaping dei valori
  sostituiti, test con parse XML vero del manifest finale.
  Rerun CI da verificare.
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
