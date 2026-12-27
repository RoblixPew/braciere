# Braciere — documentazione tecnica (stato 3.3.0, base per la 4.0)

Fonte: esame statico di `braciere-publish` il 2026-12-27. I numeri di riga
citati si riferiscono a quella copia; riverificarli dopo ogni slice 4.0.

## 1. Forma del prodotto

Braciere è un'app ibrida: **Rust + Tauri 2** per le parti native/pesanti
(finestre, file, backup, aggiornamenti) e **HTML/JavaScript** per
interfaccia e gioco. Lo stesso frontend serve desktop, web/PWA e giocatori
da telefono. Niente account, niente server Braciere: la sessione giocatori
è WebRTC peer-to-peer (PeerJS) con broker pubblico di segnalazione e relay
TURN configurabile.

```
braciere-publish/
├── dist/
│   ├── index.html        guscio iframe desktop (27 righe)
│   └── braciere.html     frontend unico autocontenuto (3,6 MB, ~56.400 righe)
├── docs/                 GitHub Pages + PWA
│   ├── index.html        identico byte-per-byte a dist/braciere.html (verificato cmp)
│   ├── manifest.webmanifest, sw.js, icon-192/512.png, icon.svg
│   ├── setup-cloudflare-it.md, worker-cloudflare.js   relay TURN + sync KV
│   ├── aggiornamenti-firmati.md   patch updater Ed25519 predisposta
│   └── apk-android-it.md
├── src-tauri/
│   ├── tauri.conf.json   identifier local.mauro.braciere, CSP, bundle, file assoc. .braciere
│   ├── capabilities/default.json   permessi finestre DM (core:default)
│   └── src/
│       ├── main.rs       entry point
│       ├── lib.rs        ~4.400 righe: finestre, campagne/backup/recenti,
│       │                 relay tra finestre, export, link esterni, test (35)
│       └── update.rs     ~1.620 righe: aggiornamenti GitHub Releases, test (15)
└── .github/workflows/build.yml   installer macOS/Windows/Linux + Release
```

## 2. Perché il guscio iframe

Tauri inietta `window.isTauri` non configurabile nel frame principale; il
frontend dichiara una funzione globale `isTauri()` e lo script di
sincronizzazione abortiva (bug 1.1.2). Soluzione stabile: `dist/index.html`
crea un iframe con `braciere.html` + query/hash; il ponte Rust
(`INIT_SCRIPT` in `lib.rs`) si inietta nell'iframe e inoltra stato,
messaggi e comandi nativi. Conseguenza da ricordare in 4.0: ogni API
nativa passa dal ponte, non da import npm (il frontend non ha dipendenze
npm; PeerJS e Three.js sono incorporati nel file unico).

## 3. Moduli frontend (file unico, strati per versione)

Il monolite è cresciuto per slice numerate (moduli A–L 3.0, slice a/b,
strati 3.1 giocatori, 3.2 UI, 3.3 dock mappa): ~9 blocchi `<style>` reali
(≈215 KB CSS) e ~40 blocchi `<script>` (≈3,2 MB JS+dati SRD). Aree
funzionali: mappa 2D/3D ed editor, pedine, nebbia, schede, mostri/magie
SRD (325/335), dadi 3D con fisica (Three.js), iniziativa, sessione
giocatori (snapshot sanificato, chat/sussurri, ping), diario/generatori,
guida DM (100 voci), archivio/campagne, impostazioni/temi/skin,
ricerca globale Ctrl/Cmd+K, finestra aggiornamento, vista giocatori/join.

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

## 7. PWA e relay

`docs/sw.js`: shell cache-first + stale-while-revalidate, navigazioni
network-first con fallback offline, mai intercettato traffico di sessione.
**Bug noto**: `VERSION = "3.0.0"` non bumpata alla 3.3.0 nonostante il
commento «BUMP a ogni release» — la cache vecchia non viene invalidata dal
nome (mitigato dal network-first sulle navigazioni). `manifest.webmanifest`
dichiara solo icone SVG `any`/`maskable` (i PNG 192/512 esistono ma non
sono elencati) e nessuno screenshot: installabilità da verificare.
Worker Cloudflare: credenziali TURN temporanee da chiave segreta lato
Worker, origini consentite configurabili, KV opzionale per sync.

## 8. Build, release, versioni

- Versioni da tenere allineate a mano in più posti: `Cargo.toml`,
  `tauri.conf.json`, titolo/topbar frontend, `APP_VERSION`/`V22_VERSION`,
  README, `sw.js` (già disallineata), doc APK (ferma a 3.0.0). Un test Rust
  presidia Cargo↔tauri.conf; gli altri allineamenti sono manuali → in 4.0
  serve uno script/check unico di bump.
- CI: `.github/workflows/build.yml` compila i tre OS e pubblica la Release
  `v<versione>`; workflow Android separato per l'APK giocatori (minSdk 24).
  Nessun `createUpdaterArtifacts`, nessun secret di firma updater presente
  in config/Cargo/workflow locale: conferma che l'updater firmato è solo
  predisposto su carta.
- Test: 35 in `lib.rs` + 15 in `update.rs` (logica pura; 2 di rete reali
  ignorati di default). Frontend senza test automatici: verifiche headless
  e dal vivo restano il presidio — da dichiarare sempre cosa è stato
  provato davvero (Windows/macOS/rete mobile non verificabili da qui).

## 9. Debiti tecnici prioritari per la 4.0

1. Firma aggiornamenti Ed25519 (documento dedicato) o, in attesa, almeno
   hash SHA-256 pubblicato e verificato prima di installare.
2. Capability finestre: `capabilities/default.json` elenca `panel-archivio`
   (inesistente in `PANELS`, non mutabile) e **manca** `panel-invito` e
   `panel-orologio`: le finestre invito/orologio nascono senza
   `core:default` (ascolto eventi Tauri a rischio). Allineare le tre liste
   (PANELS, capability, frontend) con un test.
3. Strati CSS/JS per versione nel monolite: selettori ridefiniti fino a
   17 volte (`.view-nav button`), 184 `!important`, z-index senza scala
   (valori 1–400 più 1200 iniettato da JS): serve consolidamento, non un
   nuovo strato «4.0-final». Dettagli in `audit-ui.md`.
4. Bump versione unico e automatico (inclusi sw.js, manifest, doc APK).
5. Screenshot reali nel repo (checklist dedicata) e manifest PWA completo.
