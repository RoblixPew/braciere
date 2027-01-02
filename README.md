<p align="center">
  <img src="docs/icon.svg" alt="Icona di Braciere" width="160">
</p>

<h1 align="center">🔥 Braciere</h1>

<p align="center">
  <b>Il tavolo della sessione D&amp;D</b> — mappa 2D/3D, schede, dadi 3D con
  fisica vera e giocatori collegati dal telefono, senza account.
</p>

<p align="center">
  <b>Versione 5.0.0</b> · 🖥️ macOS · Windows · Linux · 📱 Android (APK/PWA) · 🌐 Web<br>
  Codice sotto licenza <a href="LICENSE">MIT</a> © 2026 RoblixPew
</p>

## ▶️ Gioca subito

| Chi sei | Link |
|---|---|
| 🧙 **DM — gioca online** (niente da installare) | **[roblixpew.github.io/braciere](https://roblixpew.github.io/braciere/)** |
| 📱 **Giocatore — entra in sessione** (telefono o browser) | **[roblixpew.github.io/braciere/sessione](https://roblixpew.github.io/braciere/sessione/)** |
| ⬇️ **DM — scarica l'app desktop** (macOS/Windows/Linux) | **[GitHub Releases](https://github.com/RoblixPew/braciere/releases/latest)** |
| 🤖 **Giocatore Android — APK Braciere Sessioni** (solo giocatori, arm64) | **[GitHub Releases](https://github.com/RoblixPew/braciere/releases/latest)** — asset `Braciere_Sessioni_<versione>_android-arm64.apk` |

**DM in 3 passi:** 1) apri Braciere online o l'app desktop ·
2) **Sessione** → avvia e mostra QR/codice · 3) rivela la mappa e gioca.
**Giocatori in 3 passi:** 1) inquadra il QR o apri il link giocatori ·
2) nome + codice · 3) scegli il personaggio e gioca dal telefono.

> ⚠️ **Limiti onesti, prima di tutto**
>
> - **Giocatori su rete mobile difficile** (dati/CGNAT, reti diverse dal DM):
>   il collegamento diretto WebRTC può non passare con i relay pubblici
>   gratuiti. La soluzione affidabile è il **relay TURN dedicato gratuito su
>   Cloudflare**, predisposto ma da attivare con un account gratuito del
>   proprietario: guida passo-passo in
>   [`docs/setup-cloudflare-it.md`](docs/setup-cloudflare-it.md). Finché non
>   è attivo, una sessione DM-su-LAN + telefono-su-dati non è garantita.
> - **Build desktop non firmate** (scelta consapevole, niente costi Apple/
>   Microsoft): al primo avvio macOS e Windows mostrano l'avviso
>   «sviluppatore non verificato»; sotto trovi come aprirle comunque.
> - **APK Android**: la firma stabile tra versioni richiede i secret
>   `ANDROID_KEYSTORE_*` del proprietario; senza, il workflow di release
>   fallisce di proposito invece di pubblicare un APK con firma effimera
>   (che costringerebbe a disinstallare a ogni aggiornamento).
> - **Linux desktop**: la sessione giocatori richiede WebRTC dal runtime
>   WebKitGTK/GStreamer di sistema; dove manca, Braciere lo dice e la
>   sessione va avviata dalla versione web. Il resto dell'app funziona.
> - I giocatori **non decidono nulla di default**: movimento, bersaglio e
>   dadi solo quando il DM concede l'opzione.

![Mappa del DM con pedine, nebbia e orologio di mondo](docs/screenshot/01-mappa-dm.png)

## 📸 Screenshot

| | |
|---|---|
| ![Mappa del DM](docs/screenshot/01-mappa-dm.png) **Mappa del DM** | ![Dadi 3D](docs/screenshot/02-dadi-3d.png) **Dadi 3D** |
| ![Scheda personaggio](docs/screenshot/03-scheda-personaggio.png) **Scheda personaggio** | ![Sessione e QR](docs/screenshot/04-sessione-qr.png) **Sessione, QR e giocatori** |
| ![Giocatore sul telefono](docs/screenshot/05-giocatore-telefono.png) **Giocatore sul telefono** | ![Mostri e magie](docs/screenshot/06-mostri-magie.png) **Mostri e magie** |
| ![Editor mappa](docs/screenshot/08-editor-mappa.png) **Editor mappa** | ![Guida DM](docs/screenshot/09-guida-dm.png) **Guida del DM** |

Gli screenshot sono reali, scattati sulla **build 4.2.0** con dati di scena
generici (non sulla 4.3.0: gli scatti nuovi — 3D unificato, scena a piani,
finestre staccate, temi — sono nella checklist
[`docs/guida/checklist-screenshot.md`](docs/guida/checklist-screenshot.md)
e vanno catturati sulla build finale, non inventati).

## ✨ Funzioni

- 🗺️ **Mappa completa 2D/3D**: caricabile da immagine o generabile
  (preset e scena a piani, sotto), editor a livelli, nebbia di guerra,
  porte e finestre, righello, sagome, spilli DM, libreria mappe, ping,
  luce semplice ed elevazione delle pedine.
- 🧑 **Schede personaggio**: creazione guidata, salita di livello
  assistita, magie con slot/preparate/CD annotabili in scheda,
  inventario, condizioni e concentrazione con scadenza.
- 🎲 **Dadi 3D con fisica vera**: nessun risultato pre-deciso, faccia
  letta a dado fermo; prepara-agita-rilascia, finiture e colori
  personalizzabili al 100%, formule `kh`/`kl`, vantaggio/svantaggio,
  cronologia con nomi e stelle.
- ⚔️ **Combattimento**: tracker iniziativa/turni/round (Sessione e
  Iniziativa sono la stessa sezione), condizioni con effetti veri sulla
  vista del giocatore, barre HP sulle pedine, incontri anche casuali.
- 👹 **Contenuti SRD cercabili**: **325 mostri SRD** più **6 signori
  oscuri extra** homebrew, **335 incantesimi SRD** più **6 magie
  homebrew**, **Guida del DM con 100 voci** a libro cercabile, «I miei
  mostri e NPC» in sezione distinta, homebrew import/export, tabelle
  casuali pesate. Solo contenuti SRD/originali.
- 📱 **Sessione giocatori collegati**: QR, link invito o codice, scelta
  del personaggio con approvazione del DM, scheda Partita
  (approva/spettatore/banna), chat e sussurri, handout, tempo reale per
  pedine/nebbia/dadi. Ai giocatori arriva solo uno snapshot sanificato:
  mostri nascosti, note e HP esatti non lasciano mai il dispositivo del DM.
- 🪟 **Finestre staccabili** (desktop): mappa, dadi, schede, QR/invito e
  altre sezioni in finestre native sincronizzate e coesistenti, per più
  monitor e condivisione schermo; tema/accento/sfondo si aggiornano in
  tempo reale in tutte le finestre.
- 📓 **Preparazione e diario**: preparazione Lazy in 8 passi, diario di
  campagna solo DM, recap automatico, generatori rapidi,
  negozio/bottino, fazioni con clock di minaccia, orologio del mondo.
- 🎨 **Aspetto e accessibilità**: temi, skin, accento e sfondo
  personalizzabili, OLED nero vero, densità, dimensione testo, contrasto
  alto, movimento ridotto, target touch 44px, safe-area/notch
  rispettati, ricerca globale `Ctrl/Cmd+K`, Impostazioni in un'unica
  scheda.
- 💾 **Dati tuoi**: campagne `.braciere` con autosave con debounce,
  backup automatici e sezione Campagne dedicata; aggiornamenti desktop
  automatici da GitHub Releases. Offline sul desktop; la sessione
  collegati richiede internet.

## 🆕 Novità della 5.0.0 — UI come prima, Rust sotto

Braciere resta lei: stessa interfaccia, stessi colori e font, dadi
perfetti intoccati. Sotto, il motore è Rust (nucleo, dati, sessione,
renderer 3D wgpu): mappa e pedine nuove con edifici a piani, tetti e
finestre veri, isole organiche, alberi ed erba veri, terreno
dettagliato, texture PBR, riflessi planari, emissive+bloom, nebbia
volumetrica e color grading con qualità scalabile per GPU modeste e
monitor 5K. Più tutto: 379 mostri, 365 magie, 179 oggetti, 56 NPC,
Guida ampliata (governi, divinità originali, allineamenti, lingue),
personalizzazione ovunque e tema medievale-cyberpunk aggiuntivo.
Mappa più grande con barre richiudibili, richieste d'ingresso in
Sessione. APK giocatori firmato con chiave stabile. Build desktop non
firmate (Mac: tasto destro → Apri; Windows: «Esegui comunque»).
Storico in [`CHANGELOG.md`](CHANGELOG.md).

### Novità della 4.3.0

- **Mappa 3D unificata DM = giocatori**: gli stessi comandi ovunque —
  sinistro seleziona/muove pedine e oggetti, destro trascinato ruota la
  camera, centrale sposta la vista, rotella zoom verso il cursore — con
  isolamento degli eventi (niente più gesti 3D che trapelano nel 2D o
  pedine che si teletrasportano), qualità scalabile e tetto pixel per
  GPU modeste e monitor 5K.
- **Modelli, aure e armi**: più modelli pedina leggeri (budget mesh per
  modello), classificazione bestiario→modello con copertura quasi totale
  sui 331 mostri, **aure** personalizzabili con particelle a tetto,
  silhouette d'arma SRD nuove in mano alle pedine, colori modificabili
  su più parti, oggetti di costruzione extra e pannelli richiudibili.
- **Scena a piani e strutture entranti**: preset deterministici da seme
  (dungeon, isola, **città con edifici nominati in cui si entra**,
  natura), interni generati pigri e poi materializzati, portali
  bidirezionali e scale tra piani, timbro Casa in una transazione
  annullabile, controlli guidati (stanza irraggiungibile, scala senza
  arrivo, porta non su muro), migrazione senza perdita dalle campagne
  4.2.1 e snapshot giocatore senza segreti, semi o altri piani.
- **Generatori strutturati**: personaggio con lucchetti che restano
  fermi alla rigenerazione, party bilanciato, negozio per tipo,
  incontro e bottino strutturati.
- **Dadi agitabili sempre**: si afferra e si agita anche **durante o
  dopo** un lancio precedente e **appena selezionati**; la selezione
  durante il volo va in coda e compare a dadi fermi, annullo con
  Escape/blur ripristina l'anteprima, il nuovo tiro durante il volo
  segnala l'interruzione. La macchina a stati decide solo il flusso,
  mai il valore: la faccia si legge a dado fermo.
- **Sessione più onesta e robusta**: strategie di collegamento a
  modalità esplicite, relay dedicato mai scartato quando configurato,
  QR/link che propagano il relay pubblico (mai segreti), diagnostica
  sanificata con verdetto e autoverifica ICE, endpoint in parallelo con
  timeout breve. Il relay Cloudflare resta il passo del proprietario
  (vedi limiti in alto).
- **UI secondo buona etiquette**: niente voce Iniziativa separata,
  schede laterali contestuali alla Mappa, toolbar raggruppata per
  compito, undo con una coppia per contesto ed etichette unificate,
  label visibili sui segni, safe-area e target 44px unificati,
  duplicati rimossi da Archivio.
- **Sorprese**: **barra del turno** ricavata dallo stato esistente e
  **Modalità tavolo** con un tasto, per giocare senza pannelli di mezzo.
- **APK Android rifatto da zero**: un solo APK **Braciere Sessioni**
  solo per partecipare come giocatore (crate Rust dedicato
  `apps/android-player`, zero comandi DM, capabilities vuote, solo
  permesso INTERNET, deep link `braciere://join/CODICE`, budget
  20 MB/target 15 MB, solo arm64). I due vecchi APK guscio sono rimossi;
  il nuovo identifier richiede una disinstallazione una tantum della
  vecchia app. Dettagli in [`docs/apk-android-it.md`](docs/apk-android-it.md).
- **Aggiornamenti automatici veri, Mac incluso**: finestra dedicata
  all'apertura con novità e conto alla rovescia annullabile, salvataggio
  campagna, download con verifica dimensione **e hash**, installazione
  tramite helper fuori dal bundle con backup/rollback e riavvio —
  **su Mac senza trascinamento** in Applicazioni. Mai con una sessione
  giocatori attiva (solo banner). Le release pubblicano anche
  `SHA256SUMS.txt` per verificare gli asset a mano.
- **Nucleo Rust/WASM e piano 5.0**: le regole pure (formule dadi,
  combattimento, protocollo sessione, generatori, validazione snapshot
  e scena) vivono in `crates/braciere-core` (zero dipendenze, test
  Cargo) e lo stesso codice compila in WASM incorporato nel frontend,
  con glue JS e fallback dichiarato. JavaScript resta colla UI/
  rendering; la migrazione incrementale e il piano **5.0 tutto Rust**
  (UI e rendering wgpu, parità funzioni e compatibilità campagne prima
  del taglio) sono in [`docs/migrazione-rust.md`](docs/migrazione-rust.md)
  e [`docs/piano-5.0-rust.md`](docs/piano-5.0-rust.md).
- **Report di debug riusabili**: `docs/debug/` con un report per area
  (scope, verifiche, finding con ID stabili) e
  `node tools/debug-status.js --check` come gate: si ri-verifica solo
  l'area cambiata, non tutto da capo.

## ⬇️ Installazione

Scarica l'installer della **release più recente** da
[GitHub Releases](https://github.com/RoblixPew/braciere/releases/latest).
Le build **non sono firmate**: al primo avvio il sistema operativo
avvisa, ma l'app si apre comunque (dettagli più sotto). Ogni release
include `SHA256SUMS.txt`: `sha256sum -c SHA256SUMS.txt` (o
`shasum -a 256 -c` su Mac) verifica che i file scaricati siano quelli
pubblicati.

### 🍎 macOS (Intel + Apple Silicon)

1. Scarica il `.dmg` **universal** dalla release.
2. Aprilo e trascina **Braciere** in **Applicazioni** (solo la prima
   volta: gli aggiornamenti successivi si installano da soli, senza
   trascinamento).
3. Primo avvio: **tasto destro sull'app → Apri → Apri** (Gatekeeper),
   oppure *Impostazioni di sistema → Privacy e sicurezza → Apri comunque*.

### 🪟 Windows

1. Scarica il `-setup.exe` (NSIS) o il `.msi` dalla release.
2. Avvialo: se SmartScreen avvisa, **Ulteriori informazioni → Esegui
   comunque**. WebView2, se manca, viene scaricato dall'installer.

### 🐧 Linux

- **`.AppImage`**: rendilo eseguibile (`chmod +x Braciere*.AppImage`) e
  avvialo; si aggiorna da solo sostituendosi.
- **`.deb` / `.rpm`**: installali con il gestore pacchetti della tua
  distribuzione; per gli aggiornamenti verrà chiesta la password.

### 📱 Android — APK Braciere Sessioni (giocatori) e PWA (DM)

- **Giocatori**: scarica `Braciere_Sessioni_<versione>_android-arm64.apk`
  dalla release e installalo (Android chiederà il permesso per le
  installazioni da questa origine). È **solo** l'app per partecipare
  come giocatore, non il tavolo del DM. Se avevi la vecchia app
  Sessioni, disinstallala una volta: il nuovo identifier non la
  aggiorna sul posto. In alternativa non serve installare nulla: basta
  il link/QR del DM nel browser.
- **DM da telefono/tablet**: apri [Braciere online](https://roblixpew.github.io/braciere/)
  in Chrome su Android → menu **⋮ → Installa app** (PWA: icona, schermo
  intero, offline dopo la prima apertura, si aggiorna alla riapertura).
  Su iPhone/iPad: Safari → **Condividi → Aggiungi a Home**.

## 📱 Sessione giocatori: QR, link e codice

1. **DM**: apri **Sessione**, avvia la sessione e mostra il **QR**, manda
   il **link invito** o detta il **codice** (formato `XXXXX-XXXXX`). La
   finestra invito si stacca per condividerla sul secondo schermo o su
   Discord insieme a mappa e dadi.
2. **Giocatori**: inquadrano il QR, aprono
   [la pagina Sessione](https://roblixpew.github.io/braciere/sessione/)
   (o l'APK Braciere Sessioni), inseriscono nome e codice e scelgono uno
   dei personaggi presenti; il DM approva dalla scheda **Partita**
   (approva come chi dichiara, spettatore, banna). Con `#join=CODICE` in
   fondo all'indirizzo il codice è già compilato.
3. Ogni giocatore vede la mappa rivelata e la propria scheda; muove la
   propria pedina, sceglie chi attaccare o lancia i dadi **solo se il DM
   concede l'opzione**. Mai schede altrui, note del DM, spilli segreti,
   mostri non rivelati o HP esatti dei mostri. Le condizioni hanno
   effetti veri sulla vista (es. accecato non vede).

**Come viaggia il traffico**: connessione diretta WebRTC tra i
dispositivi (PeerJS incorporato); un broker pubblico gratuito serve solo
a far incontrare DM e giocatori, poi i dati vanno peer-to-peer (con
STUN/TURN per attraversare i NAT; in quel caso il traffico cifrato può
transitare dal relay). Non c'è un server di Braciere e la finestra del
DM deve restare aperta: se la chiudi, la sessione finisce. Massimo 12
giocatori. Il codice è la chiave di accesso: mandalo solo al gruppo, se
gira troppo rigeneralo.

**Rete mobile difficile?** Se i giocatori su rete dati non entrano,
imposta il **relay dedicato gratuito** su Cloudflare (account gratuito
del proprietario): guida in
[`docs/setup-cloudflare-it.md`](docs/setup-cloudflare-it.md), Worker in
[`docs/worker-cloudflare.js`](docs/worker-cloudflare.js); la chiave
segreta resta su Cloudflare, nell'app va solo l'URL pubblico del Worker.
Diagnostica passo-passo, autoverifica ICE e «Prova relay ora» sono
dentro Braciere, in Sessione.

## 💾 Dove stanno i dati

- **File campagna `.braciere`**: dove li salvi tu, come qualsiasi
  documento; il doppio clic li apre in Braciere. Scritture atomiche
  (temporaneo + rinomina), tetto 50 MB.
- **Backup automatici**: sottocartella `backups` della cartella dati
  dell'app (identifier `local.mauro.braciere`): Linux
  `~/.local/share/local.mauro.braciere/backups/`, macOS
  `~/Library/Application Support/local.mauro.braciere/backups/`,
  Windows `%APPDATA%\local.mauro.braciere\backups\`. Rotazione: ultimi
  20 backup per campagna.
- **Recenti e salvataggi locali**: `recent-campaigns.json` (max 10) e
  stato/impostazioni nella stessa cartella dati. L'autosave ha un
  debounce (non scrive di continuo) e la piccola fiamma in alto segnala
  il salvataggio senza lampeggiare.

## 🧱 Struttura del progetto

```
braciere/
├── LICENSE                  # licenza MIT del codice Braciere
├── README.md                # questa pagina (novità versione corrente)
├── CHANGELOG.md             # storico versioni precedenti
├── src/                     # SORGENTI modulari del frontend (5.0.0)
│   ├── index.template.html  # HTML + marker /*@include styles|js|shared */
│   ├── styles/              # 15 fogli CSS divisi per area
│   ├── js/                  # 70 script (core, map, sheets, session, prep,
│   │                        # 3D, scena, dadi, UI, vendor Three/PeerJS, glue WASM)
│   ├── shared/session-core.js # protocollo, codici, peer-id, ICE/TURN condivisi
│   └── session/             # pagina Sessione autonoma per i giocatori
├── crates/braciere-core/    # nucleo logico Rust (dadi, combattimento,
│                            # sessione, generatori, scena) + WASM
├── apps/android-player/     # crate APK «Braciere Sessioni» solo giocatori
├── dist/                    # generato: guscio iframe + frontend ricomposto
│   ├── index.html           # guscio iframe (evita la collisione isTauri)
│   ├── braciere.html        # frontend da tools/build.js
│   └── braciere-modules.bundle.js
├── modules/                 # 7 moduli puri generati (non a mano)
├── tools/
│   ├── build.js             # src/ -> dist/ + docs/index.html + docs/sessione/
│   ├── build-wasm.js        # crates/braciere-core -> WASM base64 nel frontend
│   ├── extract.js           # estrattore/verificatore moduli (--check, --bundle)
│   ├── version.js           # fonte unica versione: check / bump
│   └── debug-status.js      # report di debug per area (docs/debug/)
├── tests/                   # 20 file di test (node --test tests/*.test.js)
├── docs/                    # GitHub Pages + PWA + documentazione
│   ├── index.html           # Braciere web (copia identica di dist/braciere.html)
│   ├── sessione/            # pagina giocatori pubblicata (generata)
│   ├── manifest.webmanifest, sw.js, icon.svg, icon-192.png, icon-512.png
│   ├── setup-cloudflare-it.md, worker-cloudflare.js   # relay TURN gratuito
│   ├── apk-android-it.md    # guida APK giocatori
│   ├── aggiornamenti-firmati.md  # piano firma Ed25519 aggiornamenti
│   ├── migrazione-rust.md, piano-5.0-rust.md
│   ├── screenshot/          # screenshot reali 4.2.0
│   ├── debug/               # report di debug per area (indice generato)
│   └── guida/               # architettura, audit UI, guida rapida, checklist
├── src-tauri/               # guscio desktop Rust + Tauri 2
│   ├── tauri.conf.json      # nome, identifier, versione, file .braciere
│   ├── capabilities/        # permessi Tauri 2 (ACL)
│   └── src/                 # lib.rs (finestre, campagne, backup),
│                            # update.rs (aggiornamenti automatici)
└── .github/workflows/
    ├── build.yml            # verify + installer Mac/Windows/Linux + Release
    │                        # con SHA256SUMS.txt e verifica asset attesi
    └── android-player.yml   # APK Braciere Sessioni arm64 (solo giocatori)
```

Braciere è un'app **desktop vera** per **macOS (universal: Intel +
Apple Silicon), Windows e Linux**, costruita in Rust con
[Tauri 2](https://tauri.app), più la versione web/PWA su GitHub Pages.
L'interfaccia è incorporata nel binario (`dist/braciere.html`, caricata
da un guscio iframe `dist/index.html`): sul desktop funziona **offline**
(la sessione giocatori richiede internet). Architettura in dettaglio:
[`docs/guida/architettura-tecnica.md`](docs/guida/architettura-tecnica.md).

## 🛠️ Compilare e verificare in locale

Prerequisiti: [Rust stable](https://rustup.rs), Node.js 20 e la CLI Tauri
(`npm install --global @tauri-apps/cli@^2`). Nessuna dipendenza npm del
progetto.

```bash
node tools/build.js            # src/ -> dist/braciere.html, docs/index.html, docs/sessione/
node tools/extract.js --check  # moduli puri senza drift
node tools/version.js check    # versione coerente in tutti i punti noti
node tools/debug-status.js --check  # report di debug non stale
node --test tests/*.test.js    # suite JavaScript
cargo test --manifest-path src-tauri/Cargo.toml        # guscio desktop
cargo test --manifest-path crates/braciere-core/Cargo.toml  # nucleo Rust
tauri dev                      # prova l'app senza installarla
```

Installer locali: Linux `tauri build` (servono le librerie WebKitGTK di
sistema, vedi il workflow), macOS
`tauri build --target universal-apple-darwin`, Windows `tauri build`
con i Microsoft C++ Build Tools.

**Pipeline GitHub Actions**: `.github/workflows/build.yml` verifica
(build dai sorgenti, frontend desktop ≡ GitHub Pages, moduli, versione,
test) e compila gli installer sui tre sistemi; su tag `v5.0.0` (o avvio
manuale) pubblica la Release con gli asset attesi verificati uno a uno
(`.dmg`, `.msi`, `-setup.exe`, `.deb`, `.AppImage`, `.rpm`) più
`SHA256SUMS.txt`. `.github/workflows/android-player.yml` produce l'APK
Braciere Sessioni arm64 e lo allega alla stessa release. La versione si
legge sempre da `src-tauri/tauri.conf.json` (fonte unica,
`tools/version.js`).

## 🔄 Aggiornamenti automatici

All'apertura Braciere segnala se c'è una versione più recente su GitHub
Releases, in una finestra dedicata con le novità. Con l'aggiornamento
automatico attivo: salva la campagna, scarica l'installer della tua
piattaforma verificando **dimensione e hash SHA-256** (digest pubblicato
da GitHub), lo installa con un helper fuori dal bundle (backup e
rollback se qualcosa va storto) e riavvia — **anche su Mac, senza
trascinare nulla**. Conto alla rovescia annullabile, «Più tardi» ed Esc
rimandano; con una sessione giocatori attiva compare solo un banner,
mai un'installazione a sorpresa. Sono accettati solo URL della release
ufficiale `github.com/RoblixPew/braciere/releases/download/...`,
validati nel guscio Rust; niente downgrade. La rete degli aggiornamenti
gira nel guscio Rust, non nella webview (CSP non allargata).

Limite onesto: integrità = HTTPS verso GitHub + hash dell'asset, senza
firma dell'editore (build non firmate). La firma Ed25519 degli
aggiornamenti è predisposta in
[`docs/aggiornamenti-firmati.md`](docs/aggiornamenti-firmati.md) e
richiede la chiave privata come secret del proprietario, mai nel repo.

## 🔐 Avvisi «sviluppatore non verificato» e firma

Le build **non sono firmate** (scelta accettata per uso personale e del
gruppo, invece di pagare le firme):

- **macOS**: Gatekeeper avvisa al primo avvio → tasto destro → **Apri**,
  o *Privacy e sicurezza → Apri comunque*. Eliminarlo richiede account
  Apple Developer (99 USD/anno) + notarizzazione.
- **Windows**: SmartScreen → **Ulteriori informazioni → Esegui
  comunque**. Eliminarlo richiede un certificato di code signing.
- **Linux**: nessun avviso; `.AppImage` eseguibile, `.deb`/`.rpm` dal
  gestore pacchetti.

## 📏 Dimensioni e ottimizzazione (misure vere)

Misure sul working tree 4.3.0 in preparazione (i generati vanno
rigenerati a fine gate, quindi i byte possono muoversi di poco):

| Voce | Prima | Ora | Nota |
|---|---:|---:|---|
| Frontend unico `dist/braciere.html` | 3.813.668 B (4.2.1) | 3.880.397 B | +66.729 B: scena 3D, UI 4.3 e WASM base64 (61.898 B) inclusi; gzip ≈ 1.016.742 B |
| README.md | 61.750 B / 1.079 righe | 26.751 B | changelog storico spostato in `CHANGELOG.md` (34.857 B): la pagina principale si legge in un colpo d'occhio |
| `docs/` totale (Pages+PWA+screenshot) | — | 6.524.297 B | di cui screenshot 2.232.125 B e `docs/index.html` 3.880.397 B (copia del frontend) |
| `dist/` totale | — | 4.031.016 B | frontend + guscio + bundle moduli 149.414 B |
| PeerJS vendor | 87.200 B × 2 copie sorgente | 87.200 B × 2 | **duplicato noto**: `src/js/vendor-peerjs.js` e `src/session/peerjs.min.js` sono byte-identici (stesso md5) più la copia generata in `docs/sessione/`; la dedup va fatta in `tools/build.js` (una sorgente vendor, copiata in entrambi i frontend) — segnalata, non applicata qui per non toccare il build in gate |
| Three.js vendor | — | 865.454 B | la voce più pesante del frontend unico; resta incorporata per l'offline desktop |
| Suite test JS pertinente (release+debug) | — | 13 test in ~0,3 s | `node --test tests/release.test.js tests/debug-reports.test.js` |

Ottimizzazioni applicate in questa passata (solo file documentazione/
workflow): changelog fuori dal README, verifica asset esplicita e
`SHA256SUMS.txt` in release, artifact CI senza ricompressione
(`compression-level: 0`, gli installer sono già compressi) e cache
Cargo con salvataggio anche in caso di fallimento. Niente numeri
inventati: dove una misura manca, c'è scritto «—».

## 🤝 Contribuire

Issue e pull request sono benvenute. Nota sui collaboratori: **non
esiste un account «Muse» da aggiungere** come collaboratore GitHub —
l'assistente che aiuta nello sviluppo non ha un account proprio e non
può essere invitato; il repository resta del proprietario, RoblixPew.

## 📜 Licenza e crediti

Crediti e licenza: **RoblixPew**. Il **codice di Braciere** è rilasciato
sotto licenza **MIT**: Copyright (c) 2026 RoblixPew, testo completo nel
file [`LICENSE`](LICENSE). Puoi usare, copiare, modificare e
ridistribuire il codice, anche commercialmente, mantenendo avviso di
copyright e testo della licenza; il software è fornito «così com'è»,
senza garanzia.

La licenza MIT copre solo il codice di Braciere:

- **Contenuti SRD**: materiale derivato dal System Reference Document
  5.1 di Wizards of the Coast LLC, sotto **Creative Commons Attribution
  4.0 International (CC-BY 4.0)**. Attribuzione: *This work includes
  material taken from the System Reference Document 5.1 (“SRD 5.1”) by
  Wizards of the Coast LLC and available at
  https://dnd.wizards.com/resources/systems-reference-document. The SRD
  5.1 is licensed under the Creative Commons Attribution 4.0
  International License available at
  https://creativecommons.org/licenses/by/4.0/legalcode.*
- **Contenuti homebrew originali** (signori oscuri, magie extra):
  originali di Braciere, marcati Homebrew in app con provenienza.
- **Librerie di terze parti**: PeerJS e Three.js (MIT) e le altre
  dipendenze restano sotto le rispettive licenze, con i loro avvisi di
  copyright.
