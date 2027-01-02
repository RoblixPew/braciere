# Braciere — documentazione tecnica (stato 4.3.0 in preparazione)

Fonte: esame statico del 2026-12-27 sulla 3.3.0, aggiornato il 2027-01-01
alla 4.3.0 in preparazione (il numero di versione nei file è ancora
4.2.1 finché il coordinatore non fa il bump a fine gate). I numeri di
riga sono indicativi: verificare sul file corrente.

## 1. Forma del prodotto

Braciere è un'app ibrida: **Rust + Tauri 2** per le parti native/pesanti
(finestre, file, backup, aggiornamenti, APK giocatori) e
**HTML/JavaScript** per interfaccia e gioco, con un **nucleo logico
Rust** condiviso (`crates/braciere-core`, anche WASM nel frontend) per
le regole pure. Lo stesso frontend serve desktop e web/PWA; i giocatori
hanno una pagina Sessione dedicata e un APK Android solo-giocatori.
Niente account, niente server Braciere: la sessione è WebRTC
peer-to-peer (PeerJS) con broker pubblico di segnalazione e relay TURN
configurabile (dedicato Cloudflare predisposto, account del
proprietario richiesto). Piano di migrazione: `docs/migrazione-rust.md`
e `docs/piano-5.0-rust.md` (5.0 tutto Rust, parità prima del taglio).

```
braciere/
├── README.md / CHANGELOG.md   novità corrente / storico versioni
├── src/                  SORGENTE modulare del frontend DM
│   ├── index.template.html   HTML con marker /*@include styles|js|shared */
│   ├── styles/*.css          15 fogli di stile divisi per area
│   ├── js/**/*.js            70 script (core, map, sheets, session, prep,
│   │                         3D unificato, scena a piani, dadi, UI,
│   │                         vendor Three.js/PeerJS, glue WASM)
│   ├── shared/session-core.js  protocollo/codici/peer-id/ICE-TURN condivisi
│   └── session/              pagina Sessione autonoma (giocatori)
├── crates/braciere-core/ nucleo logico Rust zero-dipendenze (dadi,
│                         combattimento, protocollo sessione, generatori,
│                         validazione snapshot/scena) + abi WASM
├── apps/android-player/  crate APK «Braciere Sessioni» solo giocatori:
│                         zero comandi DM, capabilities vuote, deep link
├── dist/                 generato: guscio iframe + frontend ricomposto
│                         + bundle moduli puri
├── modules/              7 moduli puri generati da dist/braciere.html
├── tools/
│   ├── build.js          src/ -> dist/ + docs/index.html + docs/sessione/
│   ├── build-wasm.js     nucleo Rust -> WASM base64 nel frontend
│   ├── extract.js        estrattore/verificatore moduli puri
│   ├── version.js        fonte unica versione: check / bump
│   └── debug-status.js   report di debug per area (docs/debug/)
├── tests/                20 file node:test (dadi, mappa 3D, scena,
│                         sessione, UI, aggiornamenti, nucleo Rust, release…)
├── docs/                 GitHub Pages + PWA + documentazione
│   ├── index.html        identico byte-per-byte a dist/braciere.html
│   ├── sessione/         pagina giocatori pubblicata (generata)
│   ├── manifest.webmanifest, sw.js, icon-192/512.png, icon.svg
│   ├── setup-cloudflare-it.md, worker-cloudflare.js   relay TURN + sync KV
│   ├── aggiornamenti-firmati.md   piano firma Ed25519 aggiornamenti
│   ├── apk-android-it.md, migrazione-rust.md, piano-5.0-rust.md
│   ├── screenshot/       screenshot reali 4.2.0 (+ checklist in guida/)
│   ├── debug/            report di debug per area, indice generato
│   └── guida/            architettura, audit UI, guida rapida, firma
├── src-tauri/            guscio desktop Rust + Tauri 2
│   ├── tauri.conf.json   identifier local.mauro.braciere, CSP, bundle,
│   │                     associazione file .braciere, versione (fonte unica)
│   ├── capabilities/     permessi finestre DM
│   └── src/
│       ├── main.rs       entry point
│       ├── lib.rs        ~4.400 righe: finestre, campagne/backup/recenti,
│       │                 relay tra finestre, export, link esterni, test
│       └── update.rs     ~2.600 righe: aggiornamenti automatici con
│                         helper fuori bundle, hash, rollback, test
└── .github/workflows/
    ├── build.yml         verify + installer macOS/Windows/Linux + Release
    │                     (asset attesi verificati, SHA256SUMS.txt)
    └── android-player.yml  APK Braciere Sessioni arm64 solo giocatori
```

I vecchi workflow `android.yml`/`android-session.yml` e l'override
`src-tauri/tauri.sessions.conf.json` **non esistono più** (rimossi nella
4.3.0, presidiati da `tests/release.test.js`).

## 2. Perché il guscio iframe

Tauri inietta `window.isTauri` non configurabile nel frame principale; il
frontend dichiara una funzione globale `isTauri()` e lo script di
sincronizzazione abortiva (bug 1.1.2). Soluzione stabile: `dist/index.html`
crea un iframe con `braciere.html` + query/hash; il ponte Rust
(`INIT_SCRIPT` in `lib.rs`) si inietta nell'iframe e inoltra stato,
messaggi e comandi nativi. Conseguenza da ricordare: ogni API nativa
passa dal ponte, non da import npm (il frontend non ha dipendenze npm;
PeerJS e Three.js sono incorporati nel file unico — PeerJS è oggi
duplicato byte-identico in `src/js/vendor-peerjs.js` e
`src/session/peerjs.min.js`: dedup da fare in `tools/build.js` con una
sorgente vendor unica copiata in entrambi i frontend).

## 3. Moduli frontend e nucleo Rust

`styles/` (15 file) e `js/` (70 file) sono inclusi in
`src/index.template.html` con marker `/*@include … */`;
`node tools/build.js` ricompone `dist/braciere.html`, `docs/index.html`
e copia `src/session/` in `docs/sessione/` (icone copiate in binario,
hash presidiato da test). I file generati non si modificano a mano.
La pagina **Sessione** è un'app leggera per i giocatori; QR e link
d'invito puntano lì e propagano il relay pubblico, mai segreti. Il
nucleo di sessione (protocollo, codici, peer-id derivato, STUN/TURN,
strategie ICE a modalità esplicite) vive in `src/shared/session-core.js`,
condiviso tra DM e giocatori senza copie divergenti.

Le **regole pure** (formule dadi kh/kl e distribuzioni, iniziativa/
concentrazione/condizioni, codici e permessi sessione negati di
default, generatori deterministici da seme, validazione snapshot
anti-segreti e portali/scena) vivono in `crates/braciere-core`
(zero dipendenze, test Cargo) e lo stesso codice compila in **WASM**
incorporato base64 nel frontend (`tools/build-wasm.js` →
`src/js/rust-core-wasm.js`, glue `src/js/rust-core-glue.js` con fallback
minimo dichiarato). JS resta colla UI/rendering; ogni logica spostata
in Rust cancella la sua copia JS nella stessa release, con test di
equivalenza.

Aree funzionali: mappa 2D/3D unificata DM=giocatori ed editor, scena a
piani con strutture entranti e portali, pedine con modelli/aure/armi
(ruota/dimensiona sincronizzati), nebbia, schede, mostri/magie SRD
(325+6 / 335+6), dadi 3D con fisica prepara-agita-rilascia agitabili
anche durante/dopo un lancio, Sessione/Iniziativa unificate, sessione
giocatori (snapshot sanificato, chat/sussurri, ping, scheda Partita),
diario/generatori, guida DM (100 voci), campagne, impostazioni/temi,
ricerca globale Ctrl/Cmd+K, barra del turno, Modalità tavolo, finestra
aggiornamento.

I moduli puri (`modules/*.js`) sono generati **verbatim** da
`dist/braciere.html` con manifest in `tools/extract.js` (`--check`
verifica il drift, `--bundle` riscrive il bundle);
`modules/migrations.js` è l'unico modulo scritto a mano.

Persistenza locale: chiavi `braciere-*-vN` in localStorage (stato
tavolo, vista giocatori, UI, tema, impostazioni, percorso campagna,
recenti, endpoint TURN, permessi giocatori). Solo le chiavi in allowlist
sono inoltrate tra finestre desktop dal guscio (§5).

## 4. Guscio Rust: comandi nativi

Registrati in `lib.rs` (`generate_handler!`), payload camelCase, errori
stringhe in italiano pronte da mostrare. Le finestre secondarie si
creano da comandi `async` (un comando sincrono deadlocka su Windows/
WebView2) e gli errori di apertura restano visibili in UI.

- Campagne: salvataggio/apertura/autosave, recenti (scritture atomiche
  tmp+rename con fsync, segue symlink, conserva permessi, nomi riservati
  Windows, tetto 50 MB, backup rotazione 20, recenti max 10, dialoghi
  serializzati).
- Finestre: vista giocatori e pannelli staccabili coesistenti (aprirne
  uno non chiude gli altri), dimensioni ricordate, tema sincronizzato
  in tempo reale in tutte le finestre.
- Relay tra finestre con allowlist, dedupe anti-eco e rate-limit;
  payload vuoti/stale rifiutati (una race non deve revertire una mossa
  o azzerare schede).
- Varie: export file, link esterni nel browser di sistema,
  single-instance con consegna file `.braciere` da doppio clic,
  abilitazione WebRTC su Linux WebKitGTK (limite runtime dichiarato).
- Aggiornamenti (`update.rs`, §6).

Il crate APK giocatori (`apps/android-player`) è l'opposto: **nessun
comando invocabile**, capabilities vuote, solo permesso INTERNET,
niente cleartext/backup, deep link `braciere://join/CODICE` con codice
validato in Rust (`[A-Z0-9-]`). Identifier
`io.github.roblixpew.braciere.sessioni`, minSdk 24, solo arm64-v8a,
budget APK 20 MB (target 15 MB) verificato in CI.

## 5. Confini di sicurezza esistenti

- **Permessi giocatori negati di default**: movimento, bersaglio e dadi
  solo se il DM concede; mostri nascosti finché non rivelati. Il
  confine sta nel payload (snapshot sanificato lato DM), non solo nella
  UI del giocatore.
- **Vista giocatori in sola lettura anche nel guscio**: capability
  minima separata; i comandi mutanti sono rifiutati da label diverse da
  `main` e `panel-<pannello noto>`. I comandi custom non passano
  dall'ACL plugin: il controllo per label è il vero cancello.
- **Relay con allowlist**: al player arrivano solo le chiavi previste e
  mai il canale stato DM completo; diagnostica di collegamento
  sanificata (niente codici sessione/IP nei log da incollare).
- **CSP restrittiva** in `tauri.conf.json`: `object-src 'none'`,
  `base-uri 'none'`, `form-action 'none'`, nessun `unsafe-eval`;
  `connect-src` limitato a PeerJS, relay Cloudflare/Metered e server
  STUN/TURN nominati. `script-src` include `'unsafe-inline'` e `data:`
  (necessari al file unico): compromesso noto, da ridurre quando il
  frontend verrà spezzato (5.0).
- **Aggiornamenti**: rete solo nel guscio Rust (CSP non allargata a
  `api.github.com`), URL download validati in modo stretto (§6).
- **Segreti**: chiave TURN solo come secret del Worker Cloudflare (in
  app solo URL pubblico); keystore Android e chiave firma
  aggiornamenti solo come secret GitHub Actions del proprietario. Mai
  in repo/chat/zip. (La chiave SSH committata per errore il 2026-12-31
  è stata rimossa e revocata: vedi `docs/debug/aree/sicurezza.md`.)

## 6. Aggiornamenti automatici (`update.rs`)

Flusso: controllo API GitHub `releases/latest` (senza token; fallback
sul redirect in caso di rate-limit anonimo) → scelta asset per
piattaforma/arch (Windows setup>msi, macOS dmg universal, Linux
AppImage se in esecuzione da AppImage, altrimenti deb/rpm secondo la
distribuzione) → finestra dedicata con novità e conto alla rovescia
annullabile (mai con sessione giocatori attiva: solo banner) →
salvataggio campagna → download con progresso, verifica **dimensione
e hash SHA-256** (digest pubblicato da GitHub per l'asset) →
installazione tramite **helper copiato fuori dal bundle/eseguibile in
uso**: l'app si chiude, l'helper aspetta, installa con backup e
rollback in caso di errore e riapre l'app. Su **Mac niente
trascinamento** in Applicazioni; Windows installazione silenziosa con
possibile conferma di sicurezza (build non firmata); Linux AppImage si
sostituisce, deb/rpm via `pkexec` con password dichiarata. Validazioni:
nome installer con charset ristretto, URL esattamente
`github.com/RoblixPew/braciere/releases/download/v<versione>/<nome>`,
versione più recente obbligatoria (niente downgrade), HTTPS-only.

**Limite strutturale residuo**: integrità = HTTPS verso GitHub + hash
dell'asset, senza firma dell'editore. La firma Ed25519 resta il piano
in `docs/aggiornamenti-firmati.md`, in attesa del secret del
proprietario. Le release pubblicano anche `SHA256SUMS.txt` per la
verifica manuale degli asset scaricati.

## 7. PWA, pagina Sessione e relay

`docs/sw.js`: shell cache-first + stale-while-revalidate, navigazioni
network-first con fallback offline, mai intercettato traffico di
sessione. `VERSION` è allineata alla versione dell'app dai punti noti
di `tools/version.js` e la shell elenca solo file presenti in `docs/`
(presidiato da test). Worker Cloudflare: credenziali TURN temporanee
da chiave segreta lato Worker, origini consentite configurabili, KV
opzionale per sync. Senza relay dedicato, i relay pubblici gratuiti
restano inaffidabili da rete mobile (prove 2026-12-27: broker raggiunto,
TURN pubblico in errore 701, nessun candidato relay): è il limite
aperto principale, tracciato in `docs/debug/aree/sessione-rete.md`.

## 8. Build, release, versioni, debug

- **Fonte unica di versione**: `src-tauri/tauri.conf.json`.
  `tools/version.js check` verifica tutti i punti noti (meccanici,
  generati, manuali); `bump` allinea i meccanici e il versionCode
  Android. README (versione, albero sorgenti, esempio tag, sezione
  novità) e doc APK sono punti presidiati; lo storico sta in
  `CHANGELOG.md`.
- **CI desktop** (`.github/workflows/build.yml`): job `verify`
  (ricompila da `src/`, frontend generato aggiornato, frontend≡docs,
  drift moduli, test JS, coerenza tag) prima dei tre OS; release solo
  su tag `v<versione>` o dispatch manuale, con **verifica esplicita
  degli asset attesi** (`.dmg`, `.msi`, `-setup.exe`, `.deb`,
  `.AppImage`, `.rpm`: se ne manca uno la release non parte) e
  pubblicazione di **`SHA256SUMS.txt`** insieme agli installer. Cache
  Cargo con salvataggio anche in caso di fallimento; artifact senza
  ricompressione (gli installer sono già compressi). Build **non
  firmate** per scelta.
- **CI Android** (`.github/workflows/android-player.yml`): un solo APK
  giocatori arm64 dal crate dedicato, manifest canonico + overlay con
  asserzioni (niente patch sed), firma: su tag i 4 secret
  `ANDROID_KEYSTORE_*` sono obbligatori (fail immediato senza), firma
  effimera solo su dispatch esplicito e mai pubblicata, budget
  dimensione e verifiche identifier/versionCode/minSdk/arm64.
- **Report di debug riusabili** (`docs/debug/` +
  `tools/debug-status.js`): un report per area con scope, verifiche e
  finding con ID stabili; `scope_hash` rende stale solo l'area
  cambiata. `--check` è il gate: si ri-verifica quell'area, poi
  `--update-hashes`. Indice generato con `--write-index`, non a mano.
- **Test**: suite JavaScript in `tests/` (`node --test tests/*.test.js`,
  nessuna dipendenza npm), test Cargo in `src-tauri` e
  `crates/braciere-core`. I test non provano UI, telefono o sessione su
  reti diverse: quelle verifiche restano dal vivo, e i report di debug
  distinguono «chiuso-codice» da verificato sul campo.

## 9. Debiti tecnici prioritari

1. Relay TURN dedicato Cloudflare attivo (account gratuito del
   proprietario) e sessione vera DM-LAN + telefono-dati riuscita con
   candidato relay: è il valore principale del prodotto.
2. Firma Ed25519 degli aggiornamenti (secret del proprietario) e firma
   APK stabile (secret keystore): senza, niente aggiornamenti firmati
   e il tag APK fallisce di proposito.
3. Dedup vendor PeerJS (87.200 B × 2 copie sorgente byte-identiche) in
   `tools/build.js`; Three.js (865.454 B) resta la voce più pesante del
   frontend unico (3.880.397 B, gzip ≈ 1.016.742 B).
4. Strati CSS/JS per versione: selettori ridefiniti, `!important`,
   z-index senza scala unica. Consolidamento, non un nuovo strato
   «final» (dettagli in `audit-ui.md`); la 5.0 riscrive UI/rendering.
5. Screenshot 4.3.0 reali (checklist in `checklist-screenshot.md`):
   gli attuali sono 4.2.0 e dichiarati tali nel README.
6. Prima run CI e prova su telefono del nuovo APK (installazione,
   notch, deep link, ingresso sessione): finché non avviene è
   «chiuso-codice», non verificato.
