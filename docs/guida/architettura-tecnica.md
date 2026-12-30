# Braciere — documentazione tecnica (stato 4.2.0)

Fonte: esame statico del 2026-12-27 sulla 3.3.0, aggiornato il 2026-12-30
alla 4.2.0. I numeri di riga sono indicativi: verificare sul file corrente.

## 1. Forma del prodotto

Braciere è un'app ibrida: **Rust + Tauri 2** per le parti native/pesanti
(finestre, file, backup, aggiornamenti) e **HTML/JavaScript** per
interfaccia e gioco. Lo stesso frontend serve desktop, web/PWA e giocatori
da telefono. Niente account, niente server Braciere: la sessione giocatori
è WebRTC peer-to-peer (PeerJS) con broker pubblico di segnalazione e relay
TURN configurabile.

```
braciere/
├── src/                  SORGENTE modulare del frontend (4.2.0)
│   ├── index.template.html   HTML con marker /*@include styles|js/x */
│   ├── styles/*.css          13 fogli di stile divisi
│   ├── js/*.js               43 script divisi per area (core, mappa, schede,
│   │                         sessione, dadi, 3D, preset, UI, slice storiche)
│   ├── shared/session-core.js  protocollo/codici/peer-id/ICE-TURN condivisi
│   └── session/              pagina Sessione autonoma (giocatori): HTML,
│                             styles.css, js/protocol|net|map|app, sw, manifest
├── dist/
│   ├── index.html        guscio iframe desktop (viewport-fit/100dvh)
│   └── braciere.html     frontend ricomposto da tools/build.js
├── modules/              moduli puri generati da dist/braciere.html
│                         (core, dice, state, combat, snapshot, sync)
├── tools/
│   ├── build.js          src/ -> dist/braciere.html + docs/index.html +
│   │                     docs/sessione/ (pagina giocatori)
│   └── extract.js        estrattore/verificatore moduli puri
├── tests/                test node:test (dadi, combattimento, migrazioni,
│                         snapshot, sync, realtime, release, 4.2.0)
├── docs/                 GitHub Pages + PWA
│   ├── index.html        identico byte-per-byte a dist/braciere.html
│   ├── sessione/         pagina giocatori pubblicata (generata da src/session)
│   ├── manifest.webmanifest, sw.js, icon-192/512.png, icon.svg
│   ├── setup-cloudflare-it.md, worker-cloudflare.js   relay TURN + sync KV
│   ├── aggiornamenti-firmati.md   patch updater Ed25519 predisposta
│   ├── apk-android-it.md
│   └── guida/            architettura, audit UI, guida rapida, firma
├── src-tauri/
│   ├── tauri.conf.json   identifier local.mauro.braciere, CSP, bundle, file assoc. .braciere
│   ├── tauri.sessions.conf.json   override APK «Braciere Sessioni» (docs/sessione)
│   ├── capabilities/default.json   permessi finestre DM (core:default)
│   └── src/
│       ├── main.rs       entry point
│       ├── lib.rs        ~4.400 righe: finestre, campagne/backup/recenti,
│       │                 relay tra finestre, export, link esterni, test (35)
│       └── update.rs     ~1.620 righe: aggiornamenti GitHub Releases, test (15)
└── .github/workflows/
    ├── build.yml         build src/ + verify + installer macOS/Windows/Linux + Release
    ├── android.yml       APK Android arm64 completo (DM), versione dinamica
    └── android-session.yml  APK Android arm64 «Braciere Sessioni» (solo giocatori)
```

## 2. Perché il guscio iframe

Tauri inietta `window.isTauri` non configurabile nel frame principale; il
frontend dichiara una funzione globale `isTauri()` e lo script di
sincronizzazione abortiva (bug 1.1.2). Soluzione stabile: `dist/index.html`
crea un iframe con `braciere.html` + query/hash; il ponte Rust
(`INIT_SCRIPT` in `lib.rs`) si inietta nell'iframe e inoltra stato,
messaggi e comandi nativi. Conseguenza da ricordare: ogni API
nativa passa dal ponte, non da import npm (il frontend non ha dipendenze
npm; PeerJS e Three.js sono incorporati nel file unico).

## 3. Moduli frontend (sorgenti modulari + build)

Dalla 4.2.0 il monolite è diviso in `src/`: `styles/` (13 file) e
`js/` (43 file) sono inclusi in `src/index.template.html` con marker
`/*@include styles|x.css */` / `/*@include js|x.js */`; `node tools/build.js`
ricompone `dist/braciere.html`, `docs/index.html` e copia `src/session/`
in `docs/sessione/`. I file `dist/*`, `docs/index.html` e `docs/sessione/`
sono generati: si modificano i sorgenti in `src/` e si ricompila.
La pagina **Sessione** (`src/session/`, pubblicata su
`https://roblixpew.github.io/braciere/sessione/`) è un'app leggera
progettata da zero per i giocatori: protocollo e sanitizzazione in
`js/protocol.js`, connessione PeerJS in `js/net.js`, mappa/pedine/nebbia
in `js/map.js`, interfaccia in `js/app.js`; QR e link d'invito puntano lì
(la vista legacy `#giocatori` nel frontend principale resta supportata).
Dal 4.2 il nucleo di sessione (protocollo v1, codici, peer-id derivato,
STUN/TURN e strategie ICE) vive in `src/shared/session-core.js`: il build
lo include nel frontend principale e lo copia in `docs/sessione/js/`,
mentre i moduli puri lo usano via `require`; niente più copie divergenti
di peer-id/ICE tra DM e giocatori.
Aree funzionali: mappa 2D/3D ed editor, pedine (rotazione e dimensione
sincronizzate), nebbia, schede, mostri/magie SRD (325/335), dadi 3D con
fisica (Three.js), iniziativa, sessione giocatori (snapshot sanificato,
chat/sussurri, ping, riconnessione sospesa offline e ripresa online),
diario/generatori, guida DM (100 voci), archivio/campagne,
impostazioni/temi/skin, ricerca globale Ctrl/Cmd+K, finestra aggiornamento,
vista giocatori/join (navigazione a tab accessibile da tastiera).

I moduli puri (`modules/*.js`) sono generati **verbatim** da
`dist/braciere.html` con manifest in `tools/extract.js` (non si modificano
a mano; `--check` verifica il drift, `--bundle` riscrive il bundle in
`dist/braciere-modules.bundle.js`). `modules/migrations.js` è l'unico
modulo scritto a mano.

Persistenza locale: ~31 chiavi `braciere-*-vN` in localStorage (stato
tavolo, vista giocatori, UI, tema, impostazioni, percorso campagna,
recenti, endpoint TURN, permessi giocatori, ecc.). Solo 9 chiavi sono
inoltrate tra finestre desktop dal guscio (allowlist §5).

## 4. Guscio Rust: comandi nativi

Registrati in `lib.rs` (`generate_handler!`, riga ~3363), payload camelCase,
errori stringhe in italiano pronte da mostrare:

- Campagne: `save_campaign_file`, `open_campaign_file`, `load_campaign_path`,
  `autosave_campaign`, `save_campaign_path`, `list_recent_campaigns`
  (scritture atomiche tmp+rename con fsync, segue symlink, conserva
  permessi, nomi riservati Windows, tetto 50 MB, backup rotazione 20,
  recenti max 10, dialoghi serializzati).
- Finestre: `open_player_window`, `close_player_window`,
  `open_panel_window`, `close_panel_window`, `remember_panel_size`,
  `resize_panel_window` (11 pannelli in `PANELS`: mappa, schede, mostri,
  dadi, iniziativa, sessione, incantesimi, diario, guida, invito, orologio;
  dimensioni ricordate in `panel-sizes.json`, nessun tetto d'uso sotto la
  guardia anti-corruzione 16384).
- Relay: `relay_storage` (tetto 60 MB), `request_storage_sync`,
  `relay_broadcast` (tetto 1 MB), `relay_window_message` — con allowlist e
  dedupe (hash FNV-1a) e rate-limit delle richieste di sync.
- Varie: `frontend_ready`, `save_file` (export, tetto 100 MB),
  `open_external` (validazione URL), single-instance con consegna file
  `.braciere` da doppio clic, abilitazione WebRTC su Linux WebKitGTK.
- Aggiornamenti (`update.rs`): `check_for_updates`, `download_update`,
  `open_downloaded_update`, `install_update_and_restart` (§6).

## 5. Confini di sicurezza esistenti

- **Vista giocatori in sola lettura anche nel guscio**: capability separata
  minima (`core:event:allow-listen/unlisten`, registrata a runtime);
  `ensure_can_mutate` rifiuta i comandi mutanti da label diverse da `main`
  e `panel-<pannello noto>`. I comandi custom non passano dall'ACL plugin,
  quindi il controllo per label è il vero cancello: mantenerlo su ogni
  nuovo comando 4.0.
- **Relay con allowlist**: al player arrivano solo 4 chiavi
  (`braciere-vista-giocatori-v1`, richiesta sync, tema, impostazioni) e mai
  il canale `braciere-pannelli` (stato DM completo). Snapshot giocatori
  sanificato lato frontend (niente nomi/HP mostri nascosti, spilli, note).
- **CSP restrittiva** in `tauri.conf.json`: `object-src 'none'`,
  `base-uri 'none'`, `form-action 'none'`, nessun `unsafe-eval`;
  `connect-src` limitato a PeerJS, `*.workers.dev`, `*.metered.live` e
  server STUN/TURN nominati. Nota: `script-src` include `'unsafe-inline'`
  e `data:` (necessari al file unico) — è il compromesso da ridurre in 4.0
  se il frontend verrà spezzato in moduli. Navigazione webview limitata
  alle origini dell'app; link esterni nel browser di sistema.
- **Aggiornamenti**: rete solo nel guscio Rust (CSP non allargata a
  `api.github.com`), URL download validati in modo stretto (§6).
- **Segreti**: chiave TURN solo come secret del Worker Cloudflare (in app
  solo URL pubblico); eventuale chiave firma aggiornamenti solo come secret
  GitHub Actions; keystore Android solo come secret. Mai in repo/chat/zip.

## 6. Aggiornamenti attuali (`update.rs`, fallback non firmato)

Flusso: controllo API GitHub `releases/latest` (senza token; fallback sul
redirect in caso di rate-limit anonimo, con `asset: null`) → scelta asset
per piattaforma/arch (Windows setup>msi, macOS dmg universal, Linux
AppImage se in esecuzione da AppImage altrimenti deb; mai rpm) → download
in Download con progresso (`braciere://update-progress`), file `.part` +
rinomina, verifica **dimensione attesa**, tetto 500 MB, HTTPS-only con
rustls/ring e verifica certificati di sistema → installazione su consenso:
Windows `/S` silenziosa o msiexec passivo, AppImage sostituita e riavviata,
deb/rpm via pkexec, dmg aperto per trascinamento. Un controllo e un
download alla volta (guardie atomiche). Validazioni forti: nome installer
`Braciere…` con charset ristretto, URL esattamente
`github.com/RoblixPew/braciere/releases/download/v<versione>/<nome>`,
versione più recente obbligatoria, apertura solo da Download/temp di
riserva con percorsi canonici.

**Limite strutturale**: integrità = HTTPS verso GitHub + dimensione. Nessuna
firma dell'editore: chi controllasse la release o piazzasse in Download un
file omonimo della stessa dimensione (riuso senza hash, `download_to_dir`)
farebbe eseguire quel file. È il motivo del piano Ed25519 separato.
Incoerenze da chiudere in 4.0: `validate_installer_name` rifiuta `.rpm`
ma `install_update_and_restart` lo gestisce (ramo irraggiungibile) e il
README promette aggiornamento rpm con password; sostituzione AppImage con
`fs::copy` non atomica e senza rollback; uscita dopo 1,2 s dall'avvio
installer Windows senza attenderne l'esito.

## 7. PWA, pagina Sessione e relay

`docs/sw.js`: shell cache-first + stale-while-revalidate, navigazioni
network-first con fallback offline, mai intercettato traffico di sessione.
`VERSION` è allineata alla versione dell'app (4.2.0) e la shell elenca
solo file presenti in `docs/` (`index.html`, manifest, `icon-192.png`,
`icon-512.png`). `manifest.webmanifest` dichiara le icone PNG 192/512
(`any`) più l'SVG `maskable`; nessuno screenshot (installabilità come PWA
da verificare sul campo).
Worker Cloudflare: credenziali TURN temporanee da chiave segreta lato
Worker, origini consentite configurabili, KV opzionale per sync.

## 8. Build, release, versioni

- La versione di riferimento è `src-tauri/tauri.conf.json` (4.2.0);
  `Cargo.toml` e `Cargo.lock` (pacchetto `braciere`), titolo/topbar
  frontend, `APP_VERSION`/`V22_VERSION`, README, `sw.js` e doc APK sono
  allineati. Un test Rust presidia Cargo↔tauri.conf e `tests/release.test.js`
  presidia il resto (incluso `docs/index.html` identico a
  `dist/braciere.html` e la coerenza di workflow Android e asset PWA).
- CI: `.github/workflows/build.yml` ha un job `verify` (ricompila da
  `src/` con `tools/build.js`, verifica frontend generato aggiornato,
  drift moduli, frontend≡docs, test JS, controllo tag) prima di compilare
  i tre OS e pubblicare la Release `v<versione>`; workflow Android
  separato per l'APK arm64 completo (minSdk 24) e workflow
  `android-session.yml` per l'APK arm64 «Braciere Sessioni» che usa
  `src-tauri/tauri.sessions.conf.json` e carica i file da
  `docs/sessione`; versione letta da `tauri.conf.json`, pubblicazione
  su `v<versione>`. Nessun `createUpdaterArtifacts`, nessun
  secret di firma updater presente in config/Cargo/workflow locale:
  conferma che l'updater firmato è solo predisposto su carta.
- Test: 35 in `lib.rs` + 15 in `update.rs` (logica pura; 2 di rete reali
  ignorati di default) e suite JavaScript in `tests/` (`node --test
  tests/*.test.js`, nessuna dipendenza npm). Le verifiche live su
  Windows/macOS/rete mobile restano da fare dei dispositivi reali.

## 9. Debiti tecnici prioritari

1. Firma aggiornamenti Ed25519 (documento dedicato) o, in attesa, almeno
   hash SHA-256 pubblicato e verificato prima di installare.
2. ~~Capability finestre disallineate~~: risolto (4.0.1/4.1.1),
   `capabilities/default.json` elenca 11 pannelli allineati a `PANELS`.
3. Strati CSS/JS per versione nel monolite: selettori ridefiniti più
   volte, molti `!important`, z-index senza scala; la 4.1.1 aggiunge
   `ui410` e `braciere-410-player-viewport`. Serve consolidamento, non un
   nuovo strato «final». Dettagli in `audit-ui.md`.
4. Bump versione: resta manuale ma ora è coperto da test (Rust +
   `tests/release.test.js`) e il workflow Android deriva la versione da
   `tauri.conf.json`.
5. Screenshot reali nel repo (checklist dedicata) e manifest PWA
   completo di `screenshots`.
