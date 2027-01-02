# Braciere Sessioni — APK Android giocatori

App Android **solo per i giocatori**, riscritta da zero nella 4.3.0.
Sostituisce i due vecchi APK-guscio (DM completo e Sessioni) che
condividevano il crate desktop: qui non esistono campagne, dialoghi,
aggiornamenti né comandi del DM — la webview non ha **nessuna** API
nativa invocabile (capabilities vuote, zero comandi registrati).

- **Identifier:** `io.github.roblixpew.braciere.sessioni`
  (prima: `local.mauro.braciere.sessioni`). Al primo aggiornamento
  serve **disinstallare una volta** la vecchia app e installare
  questa; dopo, con la firma stabile dai secret, gli aggiornamenti
  si installano sopra.
- **Frontend:** stessa fonte della sessione web (`src/session` +
  `src/shared/session-core.js`), assemblato in `dist/` da
  `node build-frontend.js` (fuori da `docs/`).
- **Deep link:** `braciere://join/CODICE` apre l'app con il codice
  già inserito (gestione in Rust, `src-tauri/src/lib.rs`).
- **Permessi:** solo `INTERNET`. Niente microfono: il vocale in APK
  non è attivo (resta possibile dal browser).
- **Budget dimensione:** gate CI **20 MB**, target 15 MB, solo arm64,
  minSdk 24 (Android 7+), `versionCode` deterministico dalla
  versione (`tools/version.js`).

## Struttura

```
apps/android-player/
  build-frontend.js      src/session + shared -> dist/ (copia binaria)
  android-overlay.js     decisioni Android applicate in CI con asserzioni
  src-tauri/             crate Rust minimo (tauri + deep-link)
    tauri.conf.json      identifier, minSdk, versionCode, CSP, deep link
    capabilities/        vuote di proposito
    gen/android/.../AndroidManifest.xml   unico file gen/ committato
```

Il resto di `gen/android` lo genera la CI
(`.github/workflows/android-player.yml`) con
`cargo tauri android init --ci`, perché in locale non c'è la
toolchain Android: poi `android-overlay.js` installa il manifest
canonico e verifica/aggiusta il gradle generato **fallendo** se il
template Tauri cambia forma. Niente patch sed silenziose, niente
merge JSON in CI: la config è già quella definitiva in questo crate.

## Build locale (con toolchain Android)

```bash
node apps/android-player/build-frontend.js
cd apps/android-player
cargo tauri android init --ci   # solo la prima volta
node android-overlay.js src-tauri/gen/android/app/src/main/AndroidManifest.xml
cargo tauri android build --apk --target aarch64
```

La firma release usa `src-tauri/gen/android/keystore.properties`
(mai committato): in CI arriva dai secret `ANDROID_KEYSTORE_*`;
su tag, senza i 4 secret la build **fallisce**. La firma effimera
esiste solo come dispatch manuale esplicito con warning e non viene
mai pubblicata in release.
