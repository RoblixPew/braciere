# Braciere Android — APK

L'APK Android di Braciere sta nella **Release v3.0.0** di GitHub,
accanto agli installer desktop:
https://github.com/RoblixPew/braciere/releases/tag/v3.0.0
(asset `Braciere_3.0.0_android.apk`).

## Installazione sul telefono

1. Dal telefono apri la Release e scarica `Braciere_3.0.0_android.apk`.
2. Tocca il file scaricato: Android chiede di consentire
   l'installazione da questa origine (browser/file manager) — accetta
   solo per questa installazione.
3. Installa e apri Braciere. La sessione giocatori richiede internet;
   il resto funziona offline. Il microfono serve solo per il vocale
   opzionale e viene chiesto solo se lo attivi.

Requisiti: Android 7.0 o successivo (minSdk 24).

## Come viene prodotto

Workflow `.github/workflows/android.yml` (GitHub Actions):

- JDK 17, Android SDK 34, NDK 26, target Rust Android, Tauri CLI 2.
- `cargo tauri android init --ci`, permessi INTERNET e
  RECORD_AUDIO/MODIFY_AUDIO_SETTINGS nel manifest.
- Build APK universale, caricata come artifact e come asset nella
  Release v3.0.0 (`gh release upload v3.0.0 --clobber`).

## Firma

- **Con secret** `ANDROID_KEYSTORE_BASE64`,
  `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`,
  `ANDROID_KEY_PASSWORD` in GitHub Actions: APK release firmata con
  la chiave di RoblixPew. La chiave privata non sta mai nel
  repository né in chat: solo nei secret GitHub.
- **Senza secret**: APK debug firmata con chiave di debug generata
  in CI. Installabile subito per lui e il gruppo; quando si passa
  alla firma definitiva servirà disinstallare e reinstallare una
  volta (Android non aggiorna app con firma diversa).

Per generare la chiave definitiva (una tantum, sul proprio PC):

```bash
keytool -genkeypair -v -keystore braciere.keystore -alias braciere \
  -keyalg RSA -keysize 2048 -validity 10000
base64 -w0 braciere.keystore   # valore del secret ANDROID_KEYSTORE_BASE64
```

Conservare `braciere.keystore` e le password in un posto sicuro:
senza, non si potranno pubblicare aggiornamenti installabili sopra
le versioni precedenti.
