# Aggiornamenti automatici — stato 4.3.0 e updater firmato predisposto

## Stato attuale (4.3.0): helper automatico, niente passi manuali

Dal controllo all'avvio (GitHub Releases, finestra dedicata con conto
alla rovescia annullabile se gli aggiornamenti automatici sono attivi,
solo banner discreto se una sessione giocatori è in corso, nessuna
finestra se aggiornato/offline) Braciere **fa tutto da solo**: salva la
campagna, scarica l'installer giusto per sistema/architettura con
progresso, verifica dimensione e SHA-256 (campo `digest` dell'API
GitHub, se pubblicato), poi un **helper copiato fuori dal bundle**
(`--braciere-update-helper`, vedi `src-tauri/src/update.rs`) aspetta la
chiusura dell'app, installa e **riapre Braciere aggiornato**:

- **macOS**: monta il DMG (`hdiutil`), copia `Braciere.app` con `ditto`
  in staging, sostituisce il `.app` installato con **backup e
  rollback** se qualcosa va storto, riapre l'app. **Niente
  trascinamento in Applicazioni, niente chiusura manuale.** Se
  `/Applications` non è scrivibile dall'utente, chiede una volta la
  password amministratore per la sola sostituzione.
  **Quarantena Gatekeeper, dichiarata**: la build non è firmata Apple
  né notarizzata. L'helper rimuove l'attributo `com.apple.quarantine`
  **solo dal nuovo bundle appena scaricato** dalla release ufficiale
  `RoblixPew/braciere` dopo verifica HTTPS + dimensione (+ SHA-256 se
  pubblicato): è lo stesso gesto che l'utente farebbe con
  «Apri comunque», automatizzato e limitato a quel file. Non viene
  disattivato Gatekeeper né toccato nient'altro. Con firma Apple +
  notarizzazione questo passo sparirebbe.
- **Windows**: setup NSIS silenzioso (`/S`) o MSI passivo attesi
  dall'helper, poi riavvio automatico dell'eseguibile installato.
  SmartScreen/UAC possono chiedere conferma (build non firmata
  Microsoft): è l'unico passo possibile, non aggirabile onestamente.
- **Linux AppImage**: sostituzione atomica del file e riavvio.
  **.deb/.rpm**: installazione via `pkexec` (password dichiarata,
  scelta .deb/.rpm dalla distro in `/etc/os-release`), poi riavvio.

Integrità senza secret: HTTPS verso `github.com/RoblixPew/braciere`
(URL validati in modo stretto, niente downgrade) + dimensione attesa +
SHA-256 quando GitHub pubblica il `digest` dell'asset. Il workflow può
rafforzarla pubblicando anche un file di checksum (snippet per il
coordinatore, il workflow non è modificato da questo intervento):

```yaml
      - name: Checksum installer (SHA256SUMS.txt)
        run: |
          cd artifacts && sha256sum Braciere_* Braciere-* > SHA256SUMS.txt
      # poi includere SHA256SUMS.txt tra gli asset della Release
```

## Valutazione: updater Tauri firmato (Ed25519) vs helper custom

| | Helper custom 4.3.0 (attivo) | `tauri-plugin-updater` (predisposto sotto) |
|---|---|---|
| Secret richiesto | nessuno | chiave privata Ed25519 come secret GitHub di RoblixPew + password |
| Integrità | HTTPS GitHub + dimensione + SHA-256 digest | firma Ed25519 verificata in-app (più forte: anche se GitHub/asset fossero compromessi) |
| macOS | DMG → swap `.app` con backup/rollback, quarantena rimossa sul bundle verificato | `.app.tar.gz` firmato, sostituzione in-app; Gatekeeper resta (build non firmata Apple) |
| Windows | NSIS `/S`/MSI + riavvio | NSIS passivo + riavvio gestiti dal plugin |
| Linux | AppImage, .deb, .rpm | solo AppImage (.deb/.rpm restano al fallback) |
| Rischi | codice nostro da mantenere/testare per piattaforma | chiave persa = aggiornamenti firmati impossibili per sempre; artefatti `latest.json`+`.sig` da generare in CI |

Conclusione: l'helper copre **ora** tutte le piattaforme senza secret;
l'updater firmato è il passo successivo quando RoblixPew crea la chiave
e la mette nei secret (patch esatta sotto, **non attivarla senza
secret**: senza chiave in CI le release si romperebbero).

---

## Patch updater firmato Tauri (da applicare con chiave e workflow)

Questo documento
è la patch esatta per passare all'updater ufficiale
`tauri-plugin-updater` (download + verifica firma Ed25519 +
installazione in-app + riavvio), che **non** è ancora attivo perché
richiede due cose che non possono stare nel sorgente:

1. una **chiave privata di firma** degli aggiornamenti, custodita
   solo come secret GitHub Actions (mai in repo, zip, chat o report);
2. un **workflow** che firmi gli artefatti di aggiornamento e
   pubblichi `latest.json` in ogni Release (il workflow non è
   modificabile dal connettore GitHub: va applicato dal browser o da
   un push con credenziali adeguate).

Finché questi due passi non sono fatti, **non** attivare
`createUpdaterArtifacts`/plugin in `tauri.conf.json`: senza chiave in
CI gli artefatti risulterebbero non firmati e l'updater li
rifiuterebbe (o la build fallirebbe), rompendo le release.

## 1. Generare e custodire le chiavi (una sola volta, in locale)

Sul computer di Mauro, fuori dal repository:

```bash
npm install --global @tauri-apps/cli@^2
tauri signer generate -w ~/.tauri/braciere.key
# chiede una password: custodirla insieme alla chiave privata
```

- `~/.tauri/braciere.key` = chiave **privata**. Non va mai committata,
  incollata in chat o messa in uno zip. Va salvata in un posto sicuro
  (password manager) **e** come secret del repository:
  ```bash
  gh secret set TAURI_SIGNING_PRIVATE_KEY --repo RoblixPew/braciere < ~/.tauri/braciere.key
  gh secret set TAURI_SIGNING_PRIVATE_KEY_PASSWORD --repo RoblixPew/braciere
  # (la seconda chiede il valore in modo interattivo)
  ```
- `~/.tauri/braciere.key.pub` = chiave **pubblica**: il suo
  **contenuto** (non il percorso) va in `tauri.conf.json` (sotto).
- **Se la chiave privata si perde**, le installazioni esistenti non
  potranno mai più ricevere aggiornamenti firmati: andranno
  aggiornate a mano con il fallback 1.5.0. Backup obbligatorio.

## 2. Patch `src-tauri/Cargo.toml`

```toml
[dependencies]
# ... esistenti ...
tauri-plugin-updater = "2"
tauri-plugin-process = "2"   # solo se si usa relaunch da JS; con il
                             # wrapper Rust sotto basta app.restart()
```

## 3. Patch `src-tauri/tauri.conf.json`

```json
{
  "bundle": {
    "createUpdaterArtifacts": true
  },
  "plugins": {
    "updater": {
      "pubkey": "<contenuto di braciere.key.pub>",
      "endpoints": [
        "https://github.com/RoblixPew/braciere/releases/latest/download/latest.json"
      ],
      "windows": { "installMode": "passive" }
    }
  }
}
```

Nota macOS universal: l'updater cerca la chiave piattaforma
`darwin-aarch64` o `darwin-x86_64` secondo la macchina, quindi
`latest.json` deve contenere **entrambe** le chiavi puntate allo
stesso `.app.tar.gz` universal (vedi §6), oppure va impostato un
target custom `darwin-universal` nel builder del plugin.

## 4. Patch `src-tauri/src/lib.rs` (registrazione + wrapper Rust)

Il frontend di Braciere non ha dipendenze npm e il ponte espone solo
`invoke`: conviene un wrapper Rust con gli stessi nomi/contratto del
fallback, così l'interfaccia non cambia. Registrazione in `run()`:

```rust
let builder = builder.plugin(tauri_plugin_updater::Builder::new().build());
```

Comandi (schizzo, da integrare in `update.rs` sostituendo
download/apertura manuali quando l'updater è attivo):

```rust
use tauri_plugin_updater::UpdaterExt;

// check: let update = app.updater()?.check().await?;
//   -> Some(update) con update.version / update.body (note)
// download+install con progresso:
//   update.download_and_install(
//       |chunk, total| { /* emit braciere://update-progress */ },
//       || { /* download completato */ },
//   ).await?;
// poi, solo su conferma dell'utente: app.restart();
```

Con il wrapper Rust **non** servono nuove capability: i comandi
`plugin:updater|*` restano non esposti alla webview. Se invece si
volesse usare l'API JS del plugin (`@tauri-apps/plugin-updater`),
servirebbero in `capabilities/default.json` i permessi
`"updater:default"` e `"process:allow-restart"`, solo per le finestre
DM (mai `player`).

## 5. Patch workflow `.github/workflows/build.yml`

Da applicare sul workflow **reale** del repository (verificarlo su
GitHub prima: la copia locale può non coincidere con quella che crea
le Release da push su `main`). Tre modifiche:

a) Nel passo di build Tauri, esporre i secret come variabili
   d'ambiente (mai stamparli nei log):

```yaml
      - name: Build Tauri
        env:
          TAURI_SIGNING_PRIVATE_KEY: ${{ secrets.TAURI_SIGNING_PRIVATE_KEY }}
          TAURI_SIGNING_PRIVATE_KEY_PASSWORD: ${{ secrets.TAURI_SIGNING_PRIVATE_KEY_PASSWORD }}
        run: |
          npm install --global @tauri-apps/cli@^2
          tauri build ${{ matrix.args }}
```

b) Includere gli artefatti di aggiornamento tra gli artifact/asset
   della Release (oltre a dmg/msi/setup.exe/deb/AppImage/rpm):

```yaml
          path: |
            ${{ matrix.bundles }}/**/*.dmg
            ${{ matrix.bundles }}/**/*.msi
            ${{ matrix.bundles }}/**/*-setup.exe
            ${{ matrix.bundles }}/**/*.deb
            ${{ matrix.bundles }}/**/*.AppImage
            ${{ matrix.bundles }}/**/*.rpm
            ${{ matrix.bundles }}/**/*.app.tar.gz
            ${{ matrix.bundles }}/**/*.sig
```

   Artefatti firmati prodotti da `tauri build`:
   macOS `Braciere.app.tar.gz` + `.sig`, Windows
   `Braciere_X.Y.Z_x64-setup.exe` + `.sig`, Linux
   `Braciere_X.Y.Z_amd64.AppImage` + `.sig`.

c) Un job finale (permesso `contents: write`) che scarica gli
   artifact, genera `latest.json` (§6) e lo carica nella Release
   insieme agli artefatti firmati:

```yaml
  release-updater-json:
    needs: build
    runs-on: ubuntu-22.04
    permissions:
      contents: write
    steps:
      - uses: actions/download-artifact@v4
        with:
          path: artifacts
      - name: Genera latest.json
        run: python3 scripts/make-latest-json.py artifacts "$GITHUB_REF_NAME"
      - name: Carica nella Release
        env:
          GH_TOKEN: ${{ github.token }}
        run: |
          gh release upload "$GITHUB_REF_NAME" latest.json \
            artifacts/**/*.app.tar.gz artifacts/**/*.sig --clobber \
            --repo RoblixPew/braciere
```

   (Adattare tag/trigger alla pipeline reale: se la Release nasce da
   push su `main`, il tag è quello della versione in
   `tauri.conf.json` e va passato esplicitamente allo script e a
   `gh release upload`. In alternativa, `tauri-apps/tauri-action`
   genera e carica `latest.json` da solo con gli input
   `updaterJsonPreferNsis: true` e gli stessi secret in `env`.)

## 6. Formato `latest.json` (generato, mai scritto a mano)

`signature` è il **contenuto** del file `.sig` corrispondente;
`url` è l'URL dell'asset nella Release. Lo script
`scripts/make-latest-json.py` deve scoprire i nomi reali degli
artefatti (contengono la versione) invece di indovinarli.

```json
{
  "version": "1.6.0",
  "notes": "Note di release in Markdown",
  "pub_date": "2027-01-01T10:00:00Z",
  "platforms": {
    "darwin-aarch64": {
      "signature": "<contenuto Braciere.app.tar.gz.sig>",
      "url": "https://github.com/RoblixPew/braciere/releases/download/v1.6.0/Braciere.app.tar.gz"
    },
    "darwin-x86_64": {
      "signature": "<contenuto Braciere.app.tar.gz.sig>",
      "url": "https://github.com/RoblixPew/braciere/releases/download/v1.6.0/Braciere.app.tar.gz"
    },
    "windows-x86_64": {
      "signature": "<contenuto Braciere_1.6.0_x64-setup.exe.sig>",
      "url": "https://github.com/RoblixPew/braciere/releases/download/v1.6.0/Braciere_1.6.0_x64-setup.exe"
    },
    "linux-x86_64": {
      "signature": "<contenuto Braciere_1.6.0_amd64.AppImage.sig>",
      "url": "https://github.com/RoblixPew/braciere/releases/download/v1.6.0/Braciere_1.6.0_amd64.AppImage"
    }
  }
}
```

## 7. Verifica prima di dichiararlo attivo

1. Pubblicare una release di prova con versione incrementata e
   controllare che contenga `latest.json`, `.app.tar.gz` e i `.sig`.
2. Installare la versione precedente (con plugin attivo e pubkey
   corretta) su Windows, macOS e Linux AppImage.
3. Avviare: deve comparire l'avviso con le note; un clic scarica,
   verifica la firma, installa e propone il riavvio; campagne e
   impostazioni intatte.
4. Provare offline: messaggio chiaro, app usabile, nessun blocco.
5. Tenere il fallback 1.5.0 per installazioni `.deb`/`.msi` e per
   chi salta versioni: l'updater Tauri su Linux copre solo AppImage.

Limiti che restano anche con l'updater firmato: firma Ed25519
dell'aggiornamento ≠ firma del sistema operativo (Gatekeeper/
SmartScreen restano finché non ci sono certificati Apple/Microsoft),
e la chiave privata diventa un segreto critico da custodire per
sempre.

## Relay TURN dedicato (sessione giocatori)

Diagnostica reale 2026-12-27 (telefono Opera Android, rete mobile):
broker e DM raggiunti, ICE checking con host/srflx, TURN PeerJS
pubblico in errore 701 (host lookup/failed), nessun candidato relay,
connessione fallita anche con relay forzato. Causa: TURN PeerJS
irraggiungibile da quella rete + CGNAT mobile che blocca il diretto.

Dalla 2.2.0 il relay primario è Open Relay (Metered) su porte
80/443 UDP/TCP/TLS con credenziali pubbliche documentate; PeerJS
resta fallback. Per un relay dedicato e garantito serve un account
gratuito Metered/Open Relay di RoblixPew (20 GB/mese): poi in
Braciere → Sessione → Diagnostica si incolla l'endpoint credenziali
HTTPS dell'account (mai chiavi nel repo) e Braciere lo usa in più.
