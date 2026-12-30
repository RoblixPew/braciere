# Braciere Android — APK

Gli APK Android di Braciere (versione corrente **4.2.0**) stanno nella
**Release v4.2.0** di GitHub, accanto agli installer desktop:
https://github.com/RoblixPew/braciere/releases/tag/v4.2.0

Sono due file separati, entrambi solo per dispositivi arm64/aarch64:

| File | A chi serve | Contenuto |
| --- | --- | --- |
| `Braciere_4.2.0_android-arm64.apk` | **DM / storico** | APK Android di Braciere (su Android apre la vista giocatori integrata) |
| `Braciere_Sessioni_4.2.0_android-arm64.apk` | **Giocatori** | Solo Sessione: ingresso con codice, mappa, pedina, scheda, dadi, chat |

L'APK **Braciere Sessioni** è la versione leggera per chi si collega al
tavolo del DM: frontend autonomo in `docs/sessione`, senza il pannello
del DM, le campagne locali né gli strumenti di preparazione. Si può usare anche dal browser, senza
installare nulla, su
[braciere/sessione](https://roblixpew.github.io/braciere/sessione/).

## Installazione sul telefono

1. Dal telefono apri la Release e scarica
   `Braciere_4.2.0_android-arm64.apk` (DM) oppure
   `Braciere_Sessioni_4.2.0_android-arm64.apk` (giocatore).
2. Tocca il file scaricato: Android chiede di consentire
   l'installazione da questa origine (browser/file manager) — accetta
   solo per questa installazione.
3. Installa e apri l'app. La sessione giocatori richiede internet;
   il resto di Braciere DM funziona offline. Il microfono serve solo per
   il vocale opzionale e viene chiesto solo se lo attivi.

Requisiti: Android 7.0 o successivo (minSdk 24) e CPU arm64.
Su dispositivi non arm64 o senza APK si può usare la PWA da
[Braciere online](https://roblixpew.github.io/braciere/) (Chrome →
menu **⋮ → Installa app**).

## Come viene prodotto

- **Braciere completo**: workflow `.github/workflows/android.yml`
  (GitHub Actions).
- **Braciere Sessioni**: workflow `.github/workflows/android-session.yml`,
  che usa l'override Tauri `src-tauri/tauri.sessions.conf.json`
  (`productName` «Braciere Sessioni», identificatore dedicato e
  `frontendDist` verso `docs/sessione`).

In entrambi i casi la versione viene letta da `src-tauri/tauri.conf.json`,
quindi nomi dell'asset, artifact e release di destinazione (`v<versione>`)
non sono scritti a mano; se il workflow parte da un tag, il tag deve
corrispondere alla versione. Prima della build viene eseguito
`node tools/build.js` per generare `docs/sessione` dai sorgenti in
`src/session/`.

- JDK 17, Android SDK 34, NDK 26, target Rust `aarch64-linux-android`,
  Tauri CLI 2.
- `cargo tauri android init --ci`, permesso INTERNET (più
  RECORD_AUDIO/MODIFY_AUDIO_SETTINGS per il vocale nel DM).
- Build **release solo arm64** (niente APK universale/debug): rimozione
  dei simboli di debug dalle librerie native e compressione legacy
  delle `.so`.
- Firma con `zipalign` + `apksigner`, verifica della firma e controllo
  della dimensione (< 80 MB). L'APK viene caricato come artifact e
  allegato con `gh release upload v<versione> --clobber` alla release
  della versione corrente (attende fino a ~10 minuti che la release
  desktop esista).

## Firma

- **Con secret** `ANDROID_KEYSTORE_BASE64`,
  `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`,
  `ANDROID_KEY_PASSWORD` in GitHub Actions: APK release firmata con
  la chiave di RoblixPew. La chiave privata non sta mai nel
  repository né in chat: solo nei secret GitHub.
- **Senza secret**: il workflow genera a ogni run un **keystore
  effimero** e firma comunque la build release ottimizzata (non una
  build debug: l'APK resta piccolo e senza simboli). Installabile
  subito per lui e il gruppo; la firma cambia a ogni run, quindi per
  aggiornare può servire disinstallare la versione precedente. Con i
  secret configurati la firma è stabile e gli aggiornamenti si
  installano sopra.

Per generare la chiave definitiva (una tantum, sul proprio PC):

```bash
keytool -genkeypair -v -keystore braciere.keystore -alias braciere \
  -keyalg RSA -keysize 2048 -validity 10000
base64 -w0 braciere.keystore   # valore del secret ANDROID_KEYSTORE_BASE64
```

Conservare `braciere.keystore` e le password in un posto sicuro:
senza, non si potranno pubblicare aggiornamenti installabili sopra
le versioni precedenti.
