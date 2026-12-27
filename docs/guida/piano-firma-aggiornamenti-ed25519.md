# Piano firma aggiornamenti Ed25519 — predisposto, da attivare

Stato al 2026-12-27 (3.3.0): aggiornamenti desktop **non firmati**
(fallback in `src-tauri/src/update.rs`: HTTPS verso GitHub + dimensione
attesa, installazione silenziosa dal 2.2.0). La patch esatta è già scritta
in `braciere-publish/docs/aggiornamenti-firmati.md`; questo piano la rende
eseguibile in 4.0 con regole di custodia, verifica **prima**
dell'installazione e passi assegnati a RoblixPew. Finché chiave e workflow
non esistono, **non** attivare `createUpdaterArtifacts`/plugin: artefatti
non firmati verrebbero rifiutati e le release si romperebbero.

## Perché serve (minaccia concreta)

Oggi un file omonimo già presente in Download con la stessa dimensione
attesa viene **riusato senza hash** e poi eseguito (`/S` su Windows,
sostituzione AppImage su Linux). HTTPS protegge il transito, non un file
locale sostituito né una release compromessa. Con Ed25519 l'app verifica
che l'artefatto sia stato firmato dalla chiave privata di RoblixPew prima
di installarlo; una firma invalida = installazione rifiutata, app attuale
intatta.

## Regole non negoziabili

1. **Chiave privata solo come secret**: generata in locale sul PC di
   RoblixPew, custodita in password manager + secret GitHub Actions
   (`TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`).
   Mai in repo, zip, chat, report, log CI o variabili stampate.
2. **Chiave pubblica nel codice**: il contenuto di `braciere.key.pub` va in
   `tauri.conf.json` (`plugins.updater.pubkey`). È pubblica per design.
3. **Verifica prima dell'installazione**: download → verifica firma
   Ed25519 → solo se valida, installa e proponi riavvio. Mai eseguire
   prima e verificare dopo; mai fallback silenzioso al percorso non
   firmato se la firma è presente ma invalida (errore chiaro in italiano,
   resta la versione attuale).
4. **Consenso e contesto**: mai con sessione giocatori attiva; campagna
   salvata prima; conto alla rovescia annullabile come oggi.
5. **Perdita chiave = fine aggiornamenti firmati** per le installazioni
   esistenti (si torna al fallback manuale): backup della chiave e della
   password obbligatorio, in due posti sicuri.

## Passi per RoblixPew (una tantum, ~15 minuti, dal suo PC/browser)

1. Installa la CLI: `npm install --global @tauri-apps/cli@^2`.
2. Genera le chiavi **fuori dal repository**:
   `tauri signer generate -w ~/.tauri/braciere.key` (scegli una password
   forte; custodiscila nel password manager insieme alla chiave).
3. Carica i secret (la privata non passa da chat né da Muse):
   ```bash
   gh secret set TAURI_SIGNING_PRIVATE_KEY --repo RoblixPew/braciere < ~/.tauri/braciere.key
   gh secret set TAURI_SIGNING_PRIVATE_KEY_PASSWORD --repo RoblixPew/braciere
   ```
   In alternativa: GitHub → repo → Settings → Secrets and variables →
   Actions → New repository secret (stessi nomi).
4. Consegna a Muse **solo** il contenuto di `~/.tauri/braciere.key.pub`
   (è pubblico) per la patch di config.
5. Approva la modifica del workflow `.github/workflows/build.yml`
   (il connettore GitHub non può modificare workflow: serve push con
   credenziali adeguate o modifica dal browser).
6. Prova dal vivo l'aggiornamento firmato su Windows (e Mac se disponibile)
   prima di dichiararlo attivo agli utenti.

## Patch tecnica (da applicare in un'unica slice, dopo i passi sopra)

Dettaglio già pronto in `docs/aggiornamenti-firmati.md` §§2–6; sintesi:

- `Cargo.toml`: `tauri-plugin-updater = "2"` (process solo se serve
  relaunch da JS; con wrapper Rust basta `app.restart()`).
- `tauri.conf.json`: `bundle.createUpdaterArtifacts: true`,
  `plugins.updater.pubkey`, endpoint
  `https://github.com/RoblixPew/braciere/releases/latest/download/latest.json`,
  `windows.installMode: "passive"`.
- `lib.rs`/`update.rs`: registrare il plugin e un wrapper Rust con lo
  stesso contratto frontend attuale (`check` → note; `download_and_install`
  con progresso `braciere://update-progress`; riavvio solo su conferma).
  Con wrapper Rust **nessuna nuova capability** esposta alla webview; mai
  permessi updater alla finestra `player`.
- Workflow: esporre i due secret solo come `env` del passo di build (mai
  `echo`), includere `*.app.tar.gz` e `*.sig` tra gli asset, job finale
  `contents: write` che genera `latest.json` dai nomi reali degli
  artefatti (o `tauri-action` con `updaterJsonPreferNsis: true`).
- `latest.json`: `version`, `notes`, `pub_date`, `platforms` con
  `signature` = contenuto del `.sig` e `url` asset Release; macOS
  universal richiede **entrambe** le chiavi `darwin-aarch64` e
  `darwin-x86_64` sullo stesso `.app.tar.gz`.

## Verifica prima di dichiararlo attivo (gate di release)

1. Release di prova con versione incrementata: contiene `latest.json`,
   `.app.tar.gz`, `.sig` per Windows/macOS/Linux AppImage.
2. Installa la versione precedente (con pubkey corretta) sui tre sistemi;
   avvia: avviso con note → clic → download → **verifica firma** →
   installazione → riavvio proposto; campagne/impostazioni intatte.
3. **Test negativo obbligatorio**: artefatto manomesso o `.sig` di un'altra
   build → installazione rifiutata con messaggio chiaro, versione attuale
   funzionante. Senza questo test la firma è solo dichiarata.
4. Offline / GitHub irraggiungibile: messaggio chiaro, app usabile.
5. Salto di più versioni e installazioni `.deb`/`.msi`: resta il fallback
   attuale (l'updater Tauri su Linux copre solo AppImage) — ma il fallback
   non deve mai scattare per firma invalida, solo per piattaforma non
   coperta o `latest.json` assente in release vecchie.

## Limiti che restano

- Firma Ed25519 dell'aggiornamento ≠ firma del sistema operativo:
  Gatekeeper/SmartScreen restano finché non ci sono certificati
  Apple (99 USD/anno + notarizzazione) / Microsoft. Mauro ha già scelto di
  tenere le build non firmate per sé e il gruppo: questo piano non cambia
  quella scelta, rende solo verificabile l'aggiornamento in-app.
- La chiave privata diventa un segreto critico permanente: rotazione =
  nuova chiave pubblica nelle build successive + aggiornamento manuale una
  tantum per chi è rimasto indietro.
- In attesa dell'attivazione, mitigazione economica possibile in 4.0:
  pubblicare `SHA256SUMS` nella Release e verificare l'hash in
  `update.rs` prima di riuso/installazione (chiude il riuso di file locali
  sostituiti, non una release compromessa).
