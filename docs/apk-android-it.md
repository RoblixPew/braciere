# Braciere Android — APK giocatori

Dalla **5.0.0** esiste **un solo APK Android**, quello per i
giocatori: **Braciere Sessioni**. I due vecchi APK (guscio DM
completo e Sessioni) sono stati rimossi: il DM usa l'app desktop o
il browser, sul telefono dei giocatori non girano campagne né
strumenti del DM.

| File | A chi serve | Contenuto |
| --- | --- | --- |
| `Braciere_Sessioni_5.0.0_android-arm64.apk` | **Giocatori** | Solo Sessione: ingresso con codice, mappa rivelata, pedina, scheda, dadi, chat |

> Nota di transizione: la release **v5.0.0** contiene ancora i due
> APK vecchi. Il nuovo APK unico arriva con la prima release dal
> crate `apps/android-player` e ha un **nuovo identifier**
> (`io.github.roblixpew.braciere.sessioni`): la prima volta va
> **disinstallata una tantum** la vecchia app Sessioni, poi gli
> aggiornamenti si installano sopra (firma stabile, vedi sotto).

Release: https://github.com/RoblixPew/braciere/releases/tag/v5.0.0
(versione corrente **5.0.0**; dalla prossima, asset
`Braciere_Sessioni_5.0.0_android-arm64.apk` con la versione nuova).

Senza installare nulla, la stessa sessione funziona dal browser:
[braciere/sessione](https://roblixpew.github.io/braciere/sessione/).
L'invito del DM può aprire direttamente l'app con il link
`braciere://join/CODICE` (codice già inserito, conferma manuale).

## Installazione sul telefono

1. Dal telefono apri la Release e scarica
   `Braciere_Sessioni_5.0.0_android-arm64.apk`.
2. Se hai la vecchia app Sessioni, disinstallala (una tantum:
   identifier cambiato).
3. Tocca il file scaricato: Android chiede di consentire
   l'installazione da questa origine (browser/file manager) —
   accetta solo per questa installazione.
4. Installa e apri l'app. La sessione richiede internet; l'app
   chiede solo il permesso di rete (niente microfono: il vocale in
   APK non è attivo, resta possibile dal browser).

Requisiti: Android 7.0 o successivo (minSdk 24) e CPU arm64.
Su dispositivi non arm64 si può usare la PWA da
[Braciere online](https://roblixpew.github.io/braciere/) (Chrome →
menu **⋮ → Installa app**).

## Come viene prodotto

- Crate Rust dedicato `apps/android-player` (solo Tauri + deep
  link; capabilities vuote, nessun comando nativo per la webview),
  frontend da `src/session` + `src/shared` assemblato fuori da
  `docs/` da `apps/android-player/build-frontend.js`.
- Workflow unico `.github/workflows/android-player.yml`:
  push/PR con path-filter compilano e verificano **senza
  pubblicare** (APK non firmato come artifact); il tag
  `v<versione>` firma e pubblica nella release.
- Il progetto Android (`gen/android`) lo genera la CI con
  `cargo tauri android init --ci`; nel repo è committato solo il
  manifest canonico (solo INTERNET, deep link, singleTask), che
  `apps/android-player/android-overlay.js` installa verificando le
  assunzioni sul template (niente patch silenziose).
- Versioni pinnate: JDK 17, SDK 34, build-tools 34.0.0,
  NDK 26.1.10909125, target `aarch64-linux-android`, crate da
  `Cargo.lock`. Versione e `versionCode` deterministico da
  `tools/version.js` (fonte unica `src-tauri/tauri.conf.json`).
- Verifiche sull'APK prodotto: identifier, `versionCode`,
  `versionName`, minSdk 24, solo `arm64-v8a`, firma (se firmato) e
  **budget dimensione: gate 20 MB, target 15 MB**.

## Firma

- **Release (tag)**: servono tutti e 4 i secret GitHub Actions
  `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`,
  `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`. Se ne manca anche
  uno, il workflow **fallisce**: nessuna release con firma
  effimera. La chiave privata non sta mai nel repository né in
  chat: solo nei secret GitHub.
- **Prova manuale**: `workflow_dispatch` con
  `ephemeral_signing=true` produce un APK firmato con keystore
  effimero (warning esplicito, nome `-effimero`, mai in release);
  per aggiornare può servire disinstallare.
- **Push/PR**: APK non firmato, solo verifica di compilazione.

Per generare la chiave definitiva (una tantum, sul proprio PC):

```bash
keytool -genkeypair -v -keystore braciere.keystore -alias braciere \
  -keyalg RSA -keysize 2048 -validity 10000
base64 -w0 braciere.keystore   # valore del secret ANDROID_KEYSTORE_BASE64
```

Conservare `braciere.keystore` e le password in un posto sicuro:
senza, non si potranno pubblicare aggiornamenti installabili sopra
le versioni precedenti.

### Predisposizione secret (checklist, senza valori)

I valori li inserisce solo il proprietario in GitHub:
**Settings → Secrets and variables → Actions → New repository
secret**. Nel repository, nei workflow e in questa guida stanno
solo i **nomi**: nessun valore, nessuna password, nessun keystore
committato (`.gitignore` blocca `keystore.jks`,
`keystore.properties` e `*.keystore`).

| Secret | Contenuto (da inserire solo in GitHub) | Se manca |
| --- | --- | --- |
| `ANDROID_KEYSTORE_BASE64` | keystore definitivo codificato base64 su una riga | tag: workflow fallisce, niente release |
| `ANDROID_KEYSTORE_PASSWORD` | password dello store | tag: workflow fallisce |
| `ANDROID_KEY_ALIAS` | alias della chiave nel keystore | tag: workflow fallisce |
| `ANDROID_KEY_PASSWORD` | password della chiave | tag: workflow fallisce |

Push/PR senza secret: solo build di verifica non firmata, nessuna
pubblicazione. Firma effimera: solo `workflow_dispatch` esplicito
con `ephemeral_signing=true`, mai in release. Ruotare la chiave
significa firma diversa: gli utenti dovrebbero disinstallare, va
fatto solo se la chiave è compromessa.
