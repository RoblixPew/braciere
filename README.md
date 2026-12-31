<p align="center">
  <img src="docs/icon.svg" alt="Icona di Braciere" width="160">
</p>

<h1 align="center">🔥 Braciere</h1>

<p align="center">
  <b>Il tavolo della sessione D&amp;D</b> — mappa, schede, dadi 3D con fisica vera<br>
  e giocatori collegati dal telefono, senza account.
</p>

<p align="center">
  <b>Versione 4.2.1</b> · 🖥️ macOS · Windows · Linux · 📱 Android (PWA/APK) · 🌐 Web<br>
  Codice sotto licenza <a href="LICENSE">MIT</a> © 2026 RoblixPew
</p>

## ▶️ [Gioca online](https://roblixpew.github.io/braciere/) · 📱 [Entra come giocatore](https://roblixpew.github.io/braciere/sessione/) · ⬇️ [Scarica l'app](https://github.com/RoblixPew/braciere/releases/latest)

**DM in 3 passi:** 1) apri Braciere online o l'app desktop · 2) **Sessione** → avvia e mostra QR/codice · 3) rivela la mappa e gioca.
**Giocatori in 3 passi:** 1) inquadra il QR o apri il link giocatori · 2) nome + codice · 3) scegli il personaggio e gioca dal telefono.

![Mappa del DM con pedine, nebbia e orologio di mondo](docs/screenshot/01-mappa-dm.png)

## 📸 Screenshot

| | |
|---|---|
| ![Mappa del DM](docs/screenshot/01-mappa-dm.png) **Mappa del DM** | ![Dadi 3D](docs/screenshot/02-dadi-3d.png) **Dadi 3D** |
| ![Scheda personaggio](docs/screenshot/03-scheda-personaggio.png) **Scheda personaggio** | ![Sessione e QR](docs/screenshot/04-sessione-qr.png) **Sessione, QR e giocatori** |
| ![Giocatore sul telefono](docs/screenshot/05-giocatore-telefono.png) **Giocatore sul telefono** | ![Mostri e magie](docs/screenshot/06-mostri-magie.png) **Mostri e magie** |
| ![Editor mappa](docs/screenshot/08-editor-mappa.png) **Editor mappa** | ![Guida DM](docs/screenshot/09-guida-dm.png) **Guida del DM** |

Le immagini sono scattate sulla build 4.2.0 con dati di scena generici;
altri scatti sono in [`docs/screenshot/`](docs/screenshot/).

## ✨ Funzioni

- 🗺️ **Mappa completa**: caricabile da immagine o generabile, editor di
  mappe, nebbia di guerra, righello, sagome, porte, spilli DM, libreria
  mappe, ping mappa, luce semplice ed elevazione delle pedine.
- 🧑 **Schede personaggio**: creazione guidata, salita di livello
  assistita, magie con slot/preparate/CD, inventario, condizioni e
  concentrazione con scadenza.
- 🎲 **Dadi 3D con fisica vera**: nessun risultato pre-deciso, faccia
  letta a dado fermo; finiture e colori personalizzabili al 100%,
  formule `kh`/`kl`, vantaggio/svantaggio, cronologia con nomi e stelle.
- ⚔️ **Combattimento**: tracker iniziativa/turni/round, condizioni,
  timer effetti, barre HP sulle pedine, incontri anche casuali.
- 👹 **Contenuti SRD cercabili**: **325 mostri SRD** più **6 signori
  oscuri extra** (GS 8–30, filtro «Solo boss»), **335 incantesimi SRD**
  più **6 magie homebrew**, e **Guida del DM con 100 voci** (prezzi, CD,
  condizioni, nomi, tabelle), più homebrew import/export e tabelle
  casuali pesate.
- 📱 **Sessione giocatori collegati**: QR o codice, scelta del
  personaggio, pedina propria muovibile dal telefono, scheda propria in
  sola lettura, chat e sussurri, contrassegni sulla mappa, tempo reale
  per pedine/nebbia/dadi. I segreti del DM non lasciano mai il suo
  dispositivo: ai giocatori arriva solo uno snapshot sanificato.
- 🪟 **Finestre staccabili** (desktop): mappa, dadi, schede e altre
  sezioni in finestre native sincronizzate, ideali per più monitor e
  condivisione schermo; tema/accento/sfondo si aggiornano in tempo
  reale in tutte le finestre.
- 📓 **Preparazione e diario**: preparazione Lazy in 8 passi, schermo DM
  stampabile, recap automatico, handout, negozio/bottino, fazioni con
  clock di minaccia, orologio del mondo, campagne pronte e assistente DM.
- 🎨 **Aspetto e accessibilità**: temi, skin, accento e sfondo
  personalizzabili, OLED nero vero, densità, dimensione testo, contrasto
  alto, movimento ridotto, target touch 44px, ricerca globale `Ctrl/Cmd+K`.
- 💾 **Dati tuoi**: campagne `.braciere` con backup automatici e recenti,
  autosave, aggiornamenti desktop da GitHub Releases. Offline sul
  desktop; la sessione collegati richiede internet.

## ⬇️ Installazione

Scarica l'installer della **release più recente** da
[GitHub Releases](https://github.com/RoblixPew/braciere/releases/latest).
Le build **non sono firmate**: al primo avvio il sistema operativo
avvisa, ma l'app si apre comunque (dettagli e costi della firma più
sotto, in «Avvisi "sviluppatore non verificato" e firma»).

### 🍎 macOS (Intel + Apple Silicon)

1. Scarica il `.dmg` **universal** dalla release.
2. Aprilo e trascina **Braciere** in **Applicazioni**.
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

### 📱 Android (PWA, senza store)

1. Apri [Braciere online](https://roblixpew.github.io/braciere/) in
   Chrome su Android.
2. Menu **⋮ → Installa app** (o «Aggiungi a schermata Home»).
3. Braciere si installa come app vera (icona, schermo intero, offline
   dopo la prima apertura) e si aggiorna da sola alla riapertura.

Su iPhone/iPad: Safari → **Condividi → Aggiungi a Home**. I giocatori
non devono installare nulla: basta il link con QR/codice. Su Android
arm64 c'è anche l'APK **Braciere Sessioni** (solo pagina giocatori,
accanto all'APK storico): dettagli in
[`docs/apk-android-it.md`](docs/apk-android-it.md).

## 📱 Sessione giocatori: QR e codice

1. **DM**: apri **Sessione giocatori**, avvia la sessione e mostra il
   **QR** o detta il **codice** (formato `XXXXX-XXXXX`).
2. **Giocatori**: inquadrano il QR oppure aprono
   [la pagina Sessione](https://roblixpew.github.io/braciere/sessione/),
   inseriscono nome e codice e scelgono il personaggio (con approvazione
   del DM o libera, impostabile in Sessione). Con `#join=CODICE` in fondo
   all'indirizzo il codice è già compilato. La vecchia vista `#giocatori`
   resta disponibile per compatibilità.
3. Ogni giocatore vede la mappa rivelata, muove **solo la propria
   pedina** e consulta la propria scheda. Mai schede altrui, note del DM,
   spilli segreti, mostri nascosti o HP esatti dei mostri.

**Rete mobile difficile?** Se i giocatori su rete dati (CGNAT) non
entrano, imposta il **relay dedicato gratuito** su Cloudflare: guida
passo-passo in [`docs/setup-cloudflare-it.md`](docs/setup-cloudflare-it.md)
(Worker in [`docs/worker-cloudflare.js`](docs/worker-cloudflare.js); la
chiave segreta resta su Cloudflare, nell'app va solo l'URL pubblico del
Worker). Diagnostica passo-passo e «Prova relay ora» sono dentro
Braciere, in Sessione.

Dettaglio completo (passi, cosa vedono i giocatori, limiti onesti) più
sotto, in «Sessione giocatori collegati».

## 🆕 Novità della 4.2.1 — moduli, dadi pronti, mappa e contenuti
- **Sorgenti ancora più modulari**: i monoliti `app-core`, `app-map`, `app-sheets`, `app-session` e `prep-recap` sono divisi in 30 moduli in `src/js/{core,map,sheets,session,prep}/`; il build li ricompone in `dist/braciere.html` e `docs/index.html`.
- **Dadi**: clic su un dado lo mostra subito nel vassoio, fermo e non lanciato; si agita quando si vuole (tieni premuto/muovi) o si lancia con «Lancia». La card formula non copre più il vassoio quando si ridimensiona la finestra.
- **Mappa**: barra pedine che va a capo e scorre in verticale con campo «Cerca pedina…»; comandi rinominati in italiano naturale e guida rapida «Come si usa la mappa».
- **Signori oscuri e magie extra**: 6 boss homebrew originali con filtro «Solo boss (GS 15+)» e 6 magie homebrew originali nel compendio, marcati Homebrew con provenienza e licenza.
- **Sessione**: pulsante «Verifica collegamento» nella diagnostica, configurazione del relay TURN più evidente, CSP desktop aggiornata per i relay Cloudflare/Metered, permesso rete locale macOS in `Info.plist`.
- **APK rigenerati da zero** per macOS/desktop e Android arm64 (Braciere e Braciere Sessioni) con progetto Android ricreato e firma verificata.

## 🆕 Novità della 4.2.0 — Sessione dedicata, mappa 3D e preset
- **Pagina Sessione separata** su GitHub Pages: [braciere/sessione/](https://roblixpew.github.io/braciere/sessione/) è un'app leggera progettata da zero per i giocatori (ingresso con codice, mappa, pedina, scheda, dadi, chat, segni); QR e link d'invito ora puntano lì. La pagina principale resta il tavolo del DM.
- **APK Braciere Sessioni**: build Android arm64 solo per i giocatori (pagina Sessione dedicata), accanto all'APK Android storico.
- **Mappa 3D**: trascina sul vuoto per ruotare, tasto destro/centrale/Maiusc per spostare la vista, rotella/pizzico per lo zoom verso il cursore, pulsanti −/+, clic per spostare la pedina selezionata, scala e porta cliccabili, aiuto aggiornato.
- **Preset mappa**: dal pulsante Preset della mappa aggiungi Dungeon, Isola, Città o Natura con seme riproducibile; «Dungeon a piani» genera 2–4 piani collegati da scale (clic sulla scala in 2D o 3D) con posizioni delle pedine ricordate per piano.
- **Orologio**: trascinabile, comprimibile, richiudibile, staccabile in una finestra separata (sparisce dalla mappa) e con avanzamento automatico opzionale; si riapre dal pulsante nella barra mappa.
- **Barra campagna**: visibile solo nella scheda Campagna, niente duplicati fuori.
- **Dadi**: agitazione con accelerometro più affidabile e sincronizzata con l'impostazione; anteprima in mano della formula preparata.
- **Personalizzazione nuovo eroe**: campi, anteprima e azioni riallineati su desktop e mobile.
- **Finestra Sessione**: stato aggiornato tra finestre con richiesta/risposta e soglia più tollerante per i timer in background (niente più «Sessione forse chiusa» per falsi positivi).
- **Codice modulare**: sorgenti in `src/` (HTML, CSS e JS divisi per area), ricomposti da `tools/build.js` in `dist/braciere.html` e `docs/index.html`; la pagina Sessione vive in `src/session/`.

## 🆕 Novità della 4.1.1 — correzioni sessione, mappa e 3D
- Sincronizzazione tra finestre staccate corretta: canale invito (`braciere-slice-g-invito`) e stato sessione autorizzati dal guscio; niente più avvisi «canale non consentito» né «Sessione forse chiusa» quando la finestra DM è in background.
- Tasto Campagna e Libreria mappe portano sempre all'Archivio (anche da desktop); barra campagna nascosta sulla vista Mappa.
- Scorciatoie D/Spazio dei dadi attive solo nella sezione Dadi (niente più tiro d20 improvviso premendo tasti nella mappa o nel 3D).
- Finestra giocatori con gli stessi controlli zoom della mappa DM: pulsanti −/+/Adatta e rotella per lo zoom.
- Mappa 3D: clic sinistro per selezionare e spostare le pedine (anche cliccando la destinazione), Ping funzionante anche in 3D.
- Dimensioni mappa personalizzabili in quadretti (larghezza × altezza) e cambio mappa rapido dalla barra della mappa.

## 🆕 Novità della 4.1.0 — UI e collegamento più coerenti
- Schede del bestiario allineate visivamente al compendio Magie, mantenendo le azioni specifiche dei mostri.
- Il retry manuale in partita conserva la vista giocatore e l'ultimo snapshot mentre riavvia la connessione.
- In caso di perdita della rete, la riconnessione si sospende e riparte automaticamente quando torna online; la schermata giocatore e l'ultimo stato restano disponibili.
- Bestiario, raccolta personale e NPC sono separati in pannelli dedicati; la navigazione giocatore supporta tastiera e tecnologie assistive.
- Modulo di ingresso giocatori adattato ai piccoli schermi e ai target touch, senza scorrimento orizzontale.
- Diagnostica di collegamento senza codici invito e con esito corretto quando la copia fallisce.
- Shell PWA, cache e icone PNG/SVG allineate agli asset realmente presenti.

## Novità della 4.0.1 — mappa in tempo reale, pedine ruotabili
- Mappa DM→giocatori in tempo reale: pedine, nebbia, porte, oggetti e disegni con delta leggeri (~30 fps, interpolazione).
- Pedine ruotabili 2D/3D: maniglia ↻, R / Maiusc+R, Alt+trascina in 3D, slider; orientamento salvato e sincronizzato.
- Pedine e oggetti 3D ridimensionabili: maniglia ⤢, slider, Alt+rotella, limiti 40–300% / 16–300; salvato e sincronizzato.

## Novità della 4.0.0 — ultimo controllo UI/debug

- Segnala/Freccia/Disegna/Pulisci segni/Chat in dock statico sotto la mappa: mai sopra pannelli, pedine, dadi o navigazione.
- Audit UI desktop/mobile/giocatori/finestre, scala z-index corretta, nav mobile ancorata, orologio/badge senza sovrapposizioni.
- Oggetti in mano, tap porta 3D, wrapper sessione una volta sola, dadi non standard e batch logici corretti.

## Novità della 3.2.0 — UI rifatta, 3D serio, giocatori semplici

- **UI ogni elemento**: desktop, mobile, finestre staccate e temi/OLED con sistema coerente; corretti pannello a sinistra, nav mobile, safe-area notch, select e contrasti.
- **Mappa 3D**: tasto sinistro seleziona/muove pedine e oggetti, destro trascina ruota la camera, centrale sposta la vista, rotella zoom verso il cursore, WASD muove e Spazio resetta; touch un dito ruota, due dita spostano/pizzicano. Preset Alto/Iso/Bassa/Reset, inerzia, aggancio griglia, qualità Auto/Bassa/Media/Alta con tetto pixel per GPU modeste e monitor 5K.
- **Salvataggio discreto**: in alto una piccola fiamma a dimensione fissa si accende e danza solo mentre salva, poi resta spenta/discreta; tooltip con ultimo salvataggio e clic per Campagne/backup, niente pillola che si muove o flasha.
- **Modelli ed editor**: 14 pedine (eroi, mostri, drago) e palette costruzione con porte, muri, tetti, alberi, rocce, bauli, tavoli, torce e altro; snap, livelli, materiali, anteprima.
- **Giocatori rifatti**: entra con codice/link/QR, attesa approvazione chiara, scelta personaggio, schede Mappa/Scheda/Dadi/Chat, permessi del DM sempre visibili (negati di default), dadi in mano, notch rispettato. APK Android solo giocatori, arm64 leggero.

## Novità della 3.0.0

- **Tempo reale**: pedine, nebbia e dadi del DM si muovono in diretta
  sui telefoni dei giocatori; chat di gruppo, **sussurri** DM↔giocatore,
  contrassegni (ping) sulla mappa e ruolo spettatore.
- **Mappa e pedine 3D**, livelli/elevazione visivi, effetti magie,
  overlay visione (torce, scurovisione, notte) e animazioni pedine.
- **QR invito** e scheda **Partita** per entrare in sessione in pochi
  secondi; campagne pronte da giocare subito e **assistente DM**.
- **Relay dedicato configurabile** per la rete mobile: endpoint Worker
  Cloudflare con credenziali TURN temporanee, fallback multi-provider,
  test relay con verdetto e guida
  [`docs/setup-cloudflare-it.md`](docs/setup-cloudflare-it.md).
- **PWA installabile** (Android/iOS): manifest, icone e service worker
  in `docs/`; offline dopo la prima apertura, aggiornamento alla
  riapertura successiva.
- **Temi, skin e accessibilità**: skin Braciere/Ghiaccio/Arcano/
  Pergamena/OLED, sfondo personalizzabile con contrasto automatico,
  accento libero; **sincronizzazione dell'aspetto in tempo reale** tra
  finestra principale, finestre staccate e vista giocatori.
- **Finestre desktop più solide**: stacco pannelli nativo diretto,
  aggiornamenti automatici con finestra dedicata, autosave e backup
  campagne con ripristino.

Braciere è un'app **desktop vera** per **macOS (universal: Intel +
Apple Silicon), Windows e Linux**, costruita in Rust con
[Tauri 2](https://tauri.app), più la versione web/PWA su GitHub Pages.
L'interfaccia è incorporata nel binario (`dist/braciere.html`, caricata
da un guscio iframe `dist/index.html`): sul desktop funziona **offline**
(la sessione giocatori collegati richiede internet) e i salvataggi
locali restano sul dispositivo, nella cartella dati dell'app.

## Sviluppo e moduli

`dist/braciere.html` è la sorgente UI autonoma condivisa da desktop e
GitHub Pages; `docs/index.html` deve restarne una copia identica.
Le funzioni di dominio pure sono estratte nei moduli `modules/*.js`
tramite il manifest in `tools/extract.js`: non modificarle a mano.
Per rigenerare e verificare i moduli e il bundle:

```sh
node tools/extract.js
node tools/extract.js --bundle
node tools/extract.js --check
node --test tests/*.test.js
```

## 📜 Changelog

Le versioni precedenti, dalla più recente alla più vecchia:

## Novità della 2.2.0

- **Aggiornamenti automatici veri**: all'avvio Braciere controlla,
  salva la campagna, scarica, installa e riavvia da solo
  (disattivabile in Archivio → Aggiornamenti). Windows: installazione
  silenziosa, con possibile conferma di sicurezza perché la build
  non è firmata; Linux AppImage si sostituisce e riavvia, .deb/.rpm
  chiedono la password; Mac: l'immagine va trascinata in
  Applicazioni. L'updater firmato Tauri resta predisposto in
  `docs/aggiornamenti-firmati.md` (serve chiave privata come secret
  GitHub + workflow, mai nel repo).
- **Collegamento giocatori**: diagnostica passo-passo con verdetto e
  «Copia diagnostica» ripulita (niente IP/codice), fallback relay
  forzato al secondo tentativo, **ping mappa** DM e giocatori
  (sotto nebbia mai ritrasmesso).
- **Preparazione Lazy** 8 passi nel Diario con segreti/indizi,
  **schermo DM stampabile** componibile, statistiche e recap
  automatico dai dati reali.
- **Homebrew** import/export JSON con provenienza e licenza per voce,
  badge distinto dai contenuti SRD, **tabelle casuali pesate**.
- **Luce semplice** (torcia/lanterna/incantesimo/buio con durata
  sull'orologio del mondo) ed **elevazione** pedine in metri.
- **Accessibilità/mobile**: target touch 44px, niente zoom iOS sugli
  input, contrasto pulsanti temi scuri, overflow ridotti.
- **Debug mirato 2.1.0**: corretti trapelamenti snapshot (nomi
  NPC/mostri senza pedina, disegno sotto nebbia), immagine mappa
  persa per backpressure, undo cross-sezione a metà, concentrazione
  creatura persa al ricarico e altri bug minori.

- **Finestra aggiornamento all'apertura** con novità, conto alla
  rovescia annullabile, progresso e riavvio; mai con sessione
  giocatori attiva.
- **Dadi**: clic nel vassoio lancia da quel punto; tieni premuto,
  agita e rilascia per lanciare con la velocità del gesto
  (disattivabile; fisica vera, nessun risultato pre-deciso).
- **Barra Campagna sempre visibile**: Nuova (vuota o con esempi),
  Apri, Salva, Salva con nome, Recenti; esempi distinguibili ed
  eliminabili in blocco con annulla. «I miei mostri e NPC» in
  sezione Mostri, fuori da Schede.
- **Magie e Mostri a sottocategorie collassate** con conteggi;
  ricerca e filtri aprono i risultati. **Guida visiva** con
  icone/emoji e card espandibili.
- **Sfondo personalizzabile e OLED nero vero** nelle Impostazioni,
  contrasto testo automatico.
- **Il giocatore sceglie il personaggio** all'ingresso (con
  approvazione del DM o libera, impostabile in Sessione).
- **Relay giocatori rinforzato**: Open Relay su 80/443 UDP/TCP/TLS
  come primario dopo la diagnostica reale sul TURN PeerJS
  irraggiungibile da rete mobile; PeerJS resta fallback.
- Crediti e licenza intestati a **RoblixPew**.

## Novità della 2.1.0

- **Pedine sulla mappa corrette**: il centro del disco è il punto
  mappa (prima, con nomi lunghi o zoom basso, la pedina risultava
  spostata di lato e si afferrava male); trascinamento con punto di
  presa reale anche per la pedina del giocatore collegato (niente
  salto al centro del dito); fine pinch con un dito rimasto continua
  come pan senza sollevare; se trascini una pedina, la sincronizzazione
  dalle altre finestre non te la strappa di mano (niente jitter);
  limite quadretti per mossa misurato dall'inizio della mossa.
- **Finestra Dadi ingrandibile quanto vuoi**: rimosso il tetto
  artificiale (2400×1800); il palco e il vassoio fisico crescono con
  la finestra, anche grande/ultrawide, e la dimensione scelta viene
  ritrovata alla riapertura. Minimi più bassi per tutti i pannelli
  (Dadi 320×420). Aprendo «Personalizza finitura» la finestra cresce
  solo se serve e non viene mai rimpicciolita contro la tua volontà.
- **Dadi essenziali e nome del tiro**: impostazioni e cronologia si
  nascondono indipendentemente e la scelta è ricordata tra riavvii
  (separata tra finestra principale e pannello staccato, che parte
  dall'essenziale). Ogni tiro può avere un nome (con suggerimenti
  rapidi), rinominabile in cronologia, con stella per gli importanti,
  filtro «solo importanti» e nomi precompilati; i tiri dei giocatori
  collegati portano il loro nome.
- **Annulla contestuale per sezione**: Ctrl+Z/Ctrl+Shift+Z agiscono
  sulla sezione in cui stai lavorando, con etichetta dell'azione
  annullata/ripristinata; nei campi di testo resta l'annulla nativo.
- **Mostri nascosti finché non li riveli**: le pedine mostro nuove
  nascono nascoste ai giocatori, con indicatore e «Mostra ai
  giocatori» sulla pedina; i nomi nascosti non trapelano nemmeno da
  iniziativa o cronologia tiri. «Rivela/nascondi stanza» per la nebbia
  di un'intera stanza.
- **NPC dedicati**: personaggi non giocanti con pedina visibile ai
  giocatori di default; segreti, leva e note restano solo del DM e
  non entrano mai nello snapshot inviato ai giocatori.
- **Sessione giocatori più solida**: configurazione ICE esplicita
  uguale su entrambi i lati, secondo tentativo con relay forzato e
  terzo con la configurazione predefinita, timeout per fase, id di
  sessione deterministico identico su ogni dispositivo, diagnostica
  ICE passo-passo copiabile, snapshot leggero con backpressure su
  rete lenta. Il pulsante «Sessione giocatori» dalla Mappa funziona
  su desktop, telefono e finestra Mappa staccata.
- **Scheda più completa**: classe/stirpe (specie), sottoclasse,
  background e talento selezionabili da liste SRD 5.2.1 con testo
  libero sempre modificabile; magie in scheda con slot, preparate e
  CD; creazione guidata e salita di livello assistita (proposta da
  confermare, niente automatismi nascosti).
- **Mostri modificabili e «I miei mostri e NPC»**: raccolta
  personale riutilizzabile; «Schiera incontro» piazza l'incontro in
  mappa con iniziativa.
- **Strumenti di sessione**: handout/documenti da mostrare ai
  giocatori, concentrazione e condizioni con scadenza a turni,
  scheda del proprio personaggio sul telefono, negozio e bottino
  assegnabile, orologio del mondo, fazioni con clock di minaccia
  (condivisibili ai giocatori solo se lo decidi tu).
- **Impostazioni dedicate e interfaccia personalizzabile**: tema,
  colore d'accento, dimensione testo, densità, dimensione pedine e
  nomi, ordine/visibilità delle sezioni, lato e larghezza pannello,
  animazioni ridotte, contrasto alto, ripristina predefiniti;
  profili di disposizione Combattimento / Esplorazione /
  Preparazione. Tutto ricordato e sincronizzato tra finestre.
- **Licenze chiare**: codice di Braciere sotto licenza MIT (file
  `LICENSE`, testo anche in Archivio); contenuti SRD con attribuzione
  Creative Commons separata (vedi sotto).
- **Braciere sul web (GitHub Pages)**: https://roblixpew.github.io/braciere/
  I giocatori aprono https://roblixpew.github.io/braciere/sessione/ dal
  telefono/browser, inseriscono nome e codice sessione e entrano senza
  account e senza installare nulla. Con `#join=CODICE` in fondo
  all'indirizzo il codice è già compilato.

## Novità della 2.0.0

- **Bestiario completo**: **325 mostri SRD 5.1** cercabili per nome,
  grado sfida e tipo nella sezione Mostri, con attacchi, tratti,
  sensi e lingue in italiano breve. «Usa» copia il mostro nelle tue
  schede modificabili, «In mappa» lo piazza con iniziativa; anche
  generatore casuale e incontri pescano dal bestiario.
- **Magie complete**: **335 incantesimi SRD** (trucchetti e livelli
  1–9) con ricerca, filtri per livello/scuola/classe,
  concentrazione/rituale, preferiti e tiro danni/cura con dadi veri.
- **Guida del DM (tasto 0)**: nuova sezione cercabile con **100
  voci** — monete e cambi, prezzi di equipaggiamento/alloggio/
  servizi/trasporti, ricompense per livello, CD tipiche, tutte le
  condizioni, azioni in combattimento, riposo, concentrazione,
  luce e viaggio, nomi di re/regine/casate e titoli, luoghi,
  calendario e feste, tabelle rapide e gestione del tavolo. Copia
  o aggiungi al diario; si stacca in finestra nativa.
- **Giocatori che muovono la propria pedina**: nella sessione
  collegati il DM assegna a ogni giocatore un personaggio; il
  giocatore trascina solo la propria pedina (validazione lato DM,
  blocco globale o per giocatore, limite opzionale di quadretti per
  mossa) e vede la propria scheda in sola lettura. Mai schede
  altrui, note, spilli o HP esatti dei mostri.
- **Temi e aspetto**: Braciere (segue il sistema), Scuro profondo,
  Chiaro leggibile, più dimensione testo e densità compatta/comoda
  in Archivio → Aspetto, ricordati e applicati ovunque.
- **Ricerca globale Ctrl/Cmd+K**: mostri, magie, guida, personaggi,
  sezioni e azioni da tastiera; `?` mostra le scorciatoie.
  Trascina un file `.braciere` o un'immagine mappa nella finestra
  per aprirli. Eliminazioni con **Annulla**. Sezione ripristinata
  all'avvio.
- **Panoramica del gruppo e timer effetti** in Sessione: PV/CA/
  percezione passiva a colpo d'occhio; timer di concentrazione ed
  effetti che scalano a ogni turno successivo.
- **Doppia selezione corretta**: nelle sezioni a tutta finestra
  resta evidenziata solo la barra dall'alto (prima anche le schede
  laterali ripetevano la stessa sezione); allineamenti rivisti.

Contenuti: materiale derivato dall'SRD 5.1, tradotto e riassunto.
This work includes material taken from the System Reference
Document 5.1 (“SRD 5.1”) by Wizards of the Coast LLC and available
at https://dnd.wizards.com/resources/systems-reference-document.
The SRD 5.1 is licensed under the Creative Commons Attribution 4.0
International License available at
https://creativecommons.org/licenses/by/4.0/legalcode.

## Novità della 1.5.1

- **Finestra Dadi compatta**: la finestra Dadi staccata si apre
  piccola (480×720) con solo l'essenziale per tirare — vassoio più
  grande, tiri rapidi d4–d100, vantaggio/svantaggio, formula e
  cronologia. L'editor colori/finiture è chiuso dietro il pulsante
  «Personalizza finitura» (le finiture rapide restano in una riga
  scorrevole) e non ruba più spazio; stessa logica nella sezione
  Dadi principale e su telefono, con la guida al lancio collassata
  in «Come si lanciano i dadi».
- **Finestra ingrandibile e ricordata**: la finestra Dadi (e gli
  altri pannelli) si ridimensiona liberamente e la dimensione scelta
  viene ricordata alla riapertura. Aprendo «Personalizza finitura»
  la finestra cresce per dare spazio vero all'editor e chiudendolo
  torna alla misura precedente, se non l'hai ridimensionata tu.
- **Dadi più calmi in finestra piccola**: nel pannello Dadi staccato
  e su telefono il vassoio fisico è il 15% più largo/profondo, la
  velocità iniziale del lancio scala con la larghezza del palco
  (minimo −12%) e la parete restituisce un filo meno: i dadi
  sbattono meno sulle pareti (misurato headless: urti parete −8%
  d20, −6% impatto 5d6, distribuzioni uniformi). Fisica vera
  intatta — nessun risultato predeciso, valore letto a dado fermo —
  e finestra principale desktop invariata.

## Novità della 1.5.0

- **Aggiornamenti dall'app**: all'avvio (e su richiesta) Braciere
  controlla GitHub Releases e segnala «È disponibile Braciere X.Y.Z»
  con le note di release. Un clic scarica l'installer giusto per il
  tuo sistema nella cartella Download (con progresso), un secondo
  clic esplicito lo apre: mai aggiornamenti di sorpresa, mai senza
  consenso. Offline o con GitHub irraggiungibile compare un messaggio
  chiaro e l'app resta utilizzabile; campagne e impostazioni non
  vengono toccate. Dettagli e contratto per l'interfaccia nella
  sezione «Aggiornamenti» qui sotto. Limite onesto: è il percorso
  «controlla → scarica in Download → apri installer tu», senza firma
  dell'editore; l'updater firmato Tauri (installazione in-app con
  verifica Ed25519) è predisposto ma **non attivo**: richiede una
  chiave privata custodita solo come secret GitHub Actions e un
  workflow che firmi gli artefatti, passi da fare dal browser —
  patch esatta in
  [`docs/aggiornamenti-firmati.md`](docs/aggiornamenti-firmati.md).
- **Diario di campagna (tasto 9)**: nuova sezione **Diario** —
  scorciatoie **1–9** (1–8 invariate, 9 = Diario) — con voci per
  sessione (titolo, data/ora, testo, tag, personaggi, luoghi),
  ricerca, modifica/eliminazione e **recap di sessione** componibile
  dal diario (copia, scarica `.md`/`.txt`, testo modificabile prima
  di mandarlo al gruppo). Le voci viaggiano con la campagna (copia
  locale e file `.braciere`, con migrazione degli stati vecchi) e
  sono **solo del DM: mai nella vista né nella sessione giocatori**.
  Il diario si stacca anche in finestra nativa separata
  («Braciere — Diario e generatori», da Archivio → Finestre
  staccabili), sincronizzata come gli altri pannelli.
- **Generatori rapidi** (nella sezione Diario): PNG, bottino per
  fascia di livello, dicerie, ganci di missione e luoghi, con
  opzioni per tipo e azioni rigenera / copia / aggiungi al diario /
  aggiungi alle note di sessione.

## Novità della 1.4.0

- **Sessione giocatori collegati**: il DM avvia una sessione con codice
  (e, da Braciere sul web, link e QR) e il gruppo entra da telefono o
  browser in sola lettura, in tempo reale: mappa rivelata dalla nebbia,
  pedine visibili, iniziativa e ultimi tiri. I giocatori possono anche
  lanciare i dadi dalla loro vista (il tiro lo esegue e lo registra il
  DM). Niente account e niente server di Braciere: connessione diretta
  WebRTC tra i dispositivi, con un broker pubblico gratuito che serve
  solo a farli incontrare. Dettagli e limiti nella sezione dedicata qui
  sotto.
- **Link giocatori onesto dall'app desktop**: dall'app desktop (o da
  file) non esiste un link raggiungibile dai telefoni, quindi Braciere
  non mostra link/QR finti: mostra il codice, il pulsante diventa
  «Copia codice» e un avviso spiega che i giocatori devono aprire
  Braciere dal web e inserire il codice. Link e QR compaiono solo
  quando la sessione è avviata da Braciere sul web.
- **WebRTC abilitato nell'app Linux**: WebKitGTK lo tiene spento di
  default, quindi il guscio Rust lo accende (`enable-webrtc`) nella
  finestra principale, altrimenti la sessione non partirebbe dal DM
  desktop Linux. Su Windows (WebView2) e macOS (WKWebView) è già
  disponibile. Limite onesto: su Linux il supporto WebRTC dipende
  anche dal runtime di sistema (WebKitGTK + plugin GStreamer webrtc);
  dove non è esposto — verificato nell'ambiente di build Linux —
  Braciere lo dice in italiano e indica di avviare la sessione dalla
  versione web, senza bloccare il resto dell'app.
- **CSP desktop mirata per la sessione**: la policy di sicurezza della
  webview consente in `connect-src`, oltre a quanto già previsto, solo
  `wss://0.peerjs.com` e `https://0.peerjs.com` (segnalazione del broker
  PeerJS: WebSocket di incontro e richieste HTTPS di servizio) e i
  server ICE di default PeerJS `stun://stun.l.google.com:19302`,
  `turn://eu-0.turn.peerjs.com:3478` e
  `turn://us-0.turn.peerjs.com:3478` (attraversamento NAT). Nessuna
  apertura generica (`*`, `https:`, `wss:`) e nessun `unsafe-eval`;
  un test Rust presidia versione e CSP.

## Sessione giocatori collegati

Il gruppo guarda il tavolo dal proprio telefono o browser, in tempo
reale e in sola lettura, mentre il DM conduce dall'app desktop o da
Braciere sul web. Serve **internet su entrambi i lati** e la finestra
del DM deve restare aperta: se la chiudi, la sessione finisce.

### Passi del DM

1. Apri la sezione **Archivio** e la card «Sessione giocatori
   collegati» (oppure il pulsante «Sessione giocatori» sulla mappa).
2. Tocca **«Avvia sessione giocatori»**: compare un **codice** del tipo
   `XXXXX-XXXXX`.
3. Manda il codice al gruppo. Se hai avviato la sessione da Braciere
   **sul web**, puoi mandare anche il **link** di invito o far
   inquadrare il **QR**. Se invece sei nell'**app desktop** (o hai
   aperto Braciere da file), link e QR non esistono — l'indirizzo
   interno dell'app non è raggiungibile dai telefoni — e Braciere te lo
   dice chiaramente: usa «Copia codice» e manda il codice.
4. Nella card vedi i giocatori collegati con l'orario di ingresso.
   Da lì puoi **espellere** un giocatore (non potrà rientrare in questa
   sessione), **rigenerare il codice** (tutti vengono scollegati e
   serve il codice nuovo) o **chiudere la sessione** (il codice smette
   di funzionare).

### Passi dei giocatori

1. Apri la pagina **Sessione** di Braciere dal web
   (https://roblixpew.github.io/braciere/sessione/, oppure l'APK
   «Braciere Sessioni» su Android arm64), oppure apri direttamente il
   link/QR ricevuto dal DM (il codice è già compilato). La vecchia vista
   `#giocatori` resta disponibile per compatibilità.
2. Inserisci il **tuo nome** (o quello del personaggio) e il **codice
   sessione**, poi tocca «Entra nella sessione».
3. La schermata si aggiorna da sola. Se cade la connessione, Braciere
   riprova a ricollegarsi automaticamente.

### Cosa vedono e cosa non vedono

- **Vedono**: la mappa con la nebbia di guerra applicata, le pedine
  visibili (personaggi con nome e punti vita; mostri solo come fascia
  di salute, senza nome né dettagli), l'iniziativa e gli ultimi tiri.
- **Non vedono**: note e spilli del DM, schede dei personaggi, schede
  mostro, pedine nascoste o sotto nebbia, la campagna e i suoi file.
  La vista è in **sola lettura**: dal telefono non si può modificare
  nulla del tavolo.
- **Tiro dadi del giocatore**: dalla propria vista il giocatore può
  chiedere un tiro (es. `1d20+3`); il DM lo valida, lo esegue con i
  dadi di Braciere e lo registra nella cronologia con il nome del
  giocatore, così tutti vedono lo stesso risultato.

### Limiti onesti

- La connessione è diretta tra i dispositivi (WebRTC, libreria PeerJS
  incorporata): un **broker pubblico gratuito** (`0.peerjs.com`) serve
  solo a far incontrare DM e giocatori, poi i dati viaggiano
  peer-to-peer (con STUN/TURN pubblici di PeerJS per attraversare i
  NAT; in quel caso il traffico cifrato può transitare dal relay TURN).
  Non c'è un server di Braciere: se il broker pubblico è irraggiungibile
  o sovraccarico, la sessione non parte e Braciere mostra un errore in
  italiano; riprova più tardi.
- Reti molto chiuse (NAT simmetrico, firewall aziendali/scolastici,
  VPN restrittive) possono impedire il collegamento diretto nonostante
  STUN/TURN: in quel caso prova un'altra rete (es. dati mobili).
- Il codice è la chiave di accesso: chi lo ha può entrare finché la
  sessione è aperta. Mandalo solo al gruppo; se gira troppo, rigeneralo
  o chiudi la sessione.
- Massimo 12 giocatori collegati contemporaneamente.
- Dall'app desktop Linux la sessione parte solo se il runtime
  WebKitGTK/GStreamer del sistema espone WebRTC (il guscio lo abilita,
  ma non può crearlo dove manca): in caso contrario Braciere mostra
  l'errore e la sessione va avviata da Braciere sul web. La finestra
  giocatori locale (#player) e i pannelli staccati non dipendono da
  WebRTC e funzionano comunque.

## Novità della 1.3.2

- **Giro completo di debug dell'interfaccia**: sincronizzazione tra
  finestre senza race (stato in sospeso consegnato all'apertura,
  payload incompleti rifiutati invece di azzerare le schede, niente
  eco di salvataggio a vuoto), scroll delle sezioni preservato allo
  switch, tetti di sicurezza coerenti tra import e uso con avviso
  quando un limite viene raggiunto. **Vista giocatori**: anonimizzazione
  completa (niente nomi, HP o dettagli dei mostri sotto nebbia o
  nascosti, sagome coperte dalla nebbia, salute mostrata solo come
  fascia), pedine e sagome coerenti con la mappa del DM. **Combattimento
  e dadi**: passaggio di turno corretto anche rimuovendo chi è di turno,
  sagome e righello geometricamente esatti, tetto ai dadi fisici
  simultanei con ripiego dichiarato (la fisica del lancio è invariata),
  formule con modificatori grandi gestite, Dardo incantato corretto
  (4d4+4), ricerca incantesimi per parole, campi numerici ripuliti,
  generatore incontri con avviso di difficoltà. **Mappa e libreria**:
  pinch con terzo dito, trascinamento pedine sbloccato alla perdita di
  fuoco, libreria mappe robusta (duplicati, miniature, eliminazioni),
  autosave con coda sicura e flush alla chiusura, cache della nebbia
  più leggera.
- **Finestre più affidabili**: chiusa la finestra principale con
  pannelli o vista giocatori ancora aperti, un doppio clic su una
  campagna (o il click sull'icona nel Dock su macOS) la ricrea e
  consegna il file; le finestre nuove restano dentro l'area di lavoro
  del monitor della principale, anche con più monitor e coordinate
  negative, e nascono centrate se la principale è minimizzata; la
  chiusura manuale della vista giocatori o di un pannello viene
  rilevata dal frontend, e `focus` la riapre.
- **Vista giocatori ancora più protetta**: dalla finestra giocatori
  non si possono più creare finestre DM con `window.open`, un link
  esterno contenente `#player`/`#panel=…` si apre nel browser invece
  di diventare una finestra di Braciere, e le pagine `localhost` non
  restano più nella webview con il ponte nativo.
- **Salvataggi più sicuri**: la scrittura atomica segue i link
  simbolici (il file puntato viene aggiornato, il link non viene
  distrutto) e conserva i permessi; forzare l'estensione `.braciere`
  non sovrascrive più in silenzio un file esistente non confermato
  nel dialogo; una campagna vuota viene rifiutata; i nomi `CON`,
  `PRN`, `COM1`… non rompono più il salvataggio su Windows; tetti di
  lunghezza in byte per nomi con emoji/caratteri multibyte; BOM UTF-8
  tollerato in lettura; dialoghi di file serializzati (niente
  dialoghi impilati da finestre diverse).
- **Backup e recenti robusti**: rotazione insensibile a
  maiuscole/minuscole (Windows/macOS), cartelle con nome da backup
  ignorate, registro recenti con tetto di dimensione e compatibilità
  con formati vecchi, niente riscrittura del registro a ogni autosave
  se la campagna è già in cima.
- **Sincronizzazione**: un inoltro di stato fallito viene ritentato
  una volta invece di lasciare le finestre indietro fino alla
  modifica successiva; export oltre 100 MB rifiutato prima della
  codifica; coda delle campagne da doppio clic limitata.

## Novità della 1.3.1

- **Finestre staccate corrette**: schede, mostri, dadi, iniziativa,
  sessione e mappa si aprono con il contenuto giusto anche in finestra
  stretta (prima le schede potevano restare vuote); ora si stacca anche
  il **compendio incantesimi** («Braciere — Compendio incantesimi»).
  Le finestre nuove nascono centrate e sfalsate rispetto alla
  principale e vengono portate in primo piano, così su Windows non
  restano coperte; se l'apertura impiega più di qualche secondo compare
  un avviso «apertura in corso…» e gli errori restano visibili.
- **Switch sezioni dall'alto**: le sezioni del pannello si cambiano
  dalla barra superiore, sempre a portata di mano.
- **Pedine affidabili**: tenere premuta una pedina a lungo o
  trascinarla lentamente non la fa più saltare indietro; resta dove la
  lasci e segue spostamento e zoom della mappa.
- **Sincronizzazione più leggera e sicura**: gli aggiornamenti tra
  finestre vengono raggruppati e deduplicati (niente raffica di
  messaggi durante trascinamenti e digitazione), gli errori di
  sincronizzazione vengono segnalati una volta invece di restare
  silenziosi, e la vista giocatori è ancora più protetta: permessi
  minimi separati, stato DM mai inoltrato alla finestra giocatori,
  messaggi mirati alla finestra destinataria.

## Novità della 1.3.0

- **Perfezionamento completo**: schede e sezioni del pannello laterale
  separate in card leggibili, zoom e «Stacca mappa» sempre visibili,
  toast globali per errori e conferme, testi e scorciatoie corretti.
- **Salvataggi più sicuri**: «Salva» e «Salva con nome» distinti,
  autosave seriale con indicatore onesto, niente sovrascrittura del file
  campagna senza modifiche reali, backup della versione precedente,
  scritture atomiche con sincronizzazione su disco.
- **Finestre staccabili corrette su Windows** (deadlock WebView2:
  comandi finestra asincroni), mappa staccata già sincronizzata e
  adattata all'apertura, errori di apertura visibili.
- **Vista giocatori protetta**: sola lettura anche nel guscio nativo,
  stato DM e segreti mai inoltrati alla finestra giocatori, iniziativa
  e cronologia filtrate per pedine nascoste; PNG mappa rinominato
  «PNG DM con segreti» con conferma.
- **Sicurezza**: CSP restrittiva, navigazione webview limitata alle
  origini dell'app, relay tra finestre con allowlist.

## Novità della 1.2.0

- **Finestre staccabili**: mappa, schede, dadi, iniziativa, mostri e
  sessione si staccano in finestre native separate (pulsante «Stacca»),
  da spostare su un altro monitor o condividere singolarmente su
  Discord — la mappa staccata è pulita e a tutto schermo. Le finestre
  restano sincronizzate in tempo reale con la principale in entrambe
  le direzioni; la vista giocatori con nebbia di guerra resta distinta
  e in sola lettura. Nel browser le stesse finestre si aprono come popup.
- **UI con mappa protagonista**: strumenti di combattimento chiusi di
  default, barre compatte, pannello laterale ridimensionabile con il
  divisore e collassabile dal pulsante «Pannello».
- **Finiture dadi personalizzabili**: editor «Personalizza finitura» con
  colore resina, numeri e spigoli liberi, opacità, effetto (glitter,
  marmorizzato, stelle, brace, tinta unita) con intensità, anteprima dal
  vivo e finiture salvate con nome (applica/modifica/elimina), persistenti
  in locale e nelle campagne.
- **Salvataggio automatico**: indicatore «Salvato alle HH:MM» in alto e
  interruttore in Archivio; con una campagna aperta da file autosalva su
  quel file (backup a rotazione inclusi), altrimenti nella copia locale
  ripristinata all'avvio.
- **Generatore di incontri casuali** per ambiente e difficoltà, con
  piazzamento pedine e iniziativa; **barre vita e icone condizioni**
  sulle pedine (ai giocatori solo la fascia di salute dei mostri);
  **compendio incantesimi SRD** cercabile con filtri, tiro danni e
  annotazione sulla scheda.
- **Correzioni**: rotella sopra la mappa scorre il pannello (zoom con
  Ctrl+rotella o pinch), anteprima vista giocatori sempre chiudibile
  (pulsante ed Esc); rinominando un personaggio si aggiornano subito anche
  iniziale e nome sul ritratto (oltre a lista e pedina); allineamento
  di etichette e valori nella sezione mostri sistemato.
- **Debugging intensivo**: pedine ancorate alle coordinate della mappa
  durante spostamento, zoom e ridimensionamento; pedine visibili nella
  vista giocatori senza segreti né punti vita esatti dei mostri; barra
  Danno/Cura/condizioni funzionante anche nei pannelli staccati.

## Correzione della 1.1.2

- **Allineamento vista giocatori corretto**: la finestra del DM pubblica
  ora lo stato per la vista giocatori in modo incondizionato — all'avvio,
  a ogni salvataggio e periodicamente — anche quando `window.open` non
  restituisce una finestra (come accade nel guscio nativo), e rileva le
  richieste di sincronizzazione della finestra giocatori anche tramite
  polling. La vista giocatori non resta più bloccata su "In attesa del
  tavolo del DM…", ma mostra la mappa allineata in sola lettura e segue
  le modifiche del DM.
- **Causa radice nel guscio nativo**: Tauri inietta nel frame principale
  `window.isTauri` come proprietà non scrivibile e non configurabile, che
  collide con la funzione globale `isTauri()` dichiarata dal frontend:
  lo script di sincronizzazione abortiva all'avvio nelle webview native
  (in Chromium funzionava). Il frontend gira ora in un iframe
  (`dist/index.html` è il guscio, `dist/braciere.html` il frontend
  intatto), dove la collisione non avviene; il ponte nativo Rust viene
  iniettato nell'iframe e inoltra stato, messaggi e comandi nativi
  (campagne, backup, recenti, export) tra le finestre.

## Correzione della 1.1.1

- **Vista giocatori corretta**: la finestra "Braciere — Vista giocatori"
  si apre ora sempre in sola lettura (prima poteva mostrare l'interfaccia
  del DM); lo stato si allinea automaticamente con la finestra del DM.
  Il pulsante "Finestra giocatori" è inoltre garantito dal guscio nativo,
  che inoltra anche sincronizzazione di stato e messaggi tra le finestre.
  Nessun'altra modifica funzionale rispetto alla 1.1.0.

## Novità della 1.1.0

- **Campagne come file veri `.braciere`**: salvataggio e apertura con i
  dialoghi nativi di sistema, elenco delle campagne recenti, **doppio clic
  su un file `.braciere`** per aprirlo direttamente in Braciere (l'app è
  registrata come editor del formato; una seconda apertura consegna il file
  alla finestra già aperta invece di duplicare l'app).
- **Backup automatici**: durante la sessione l'app salva copie di sicurezza
  nella cartella dati (vedi sotto), con rotazione: restano gli ultimi 20
  backup per campagna.
- **Vista giocatori su finestra nativa separata**: dal pulsante dedicato si
  apre la finestra "Braciere — Vista giocatori" (sola lettura, nebbia di
  guerra e pedine nascoste gestite dal DM), da trascinare sul secondo
  schermo o sulla TV. Se è già aperta, viene riportata in primo piano.
- Sottotitolo corretto e integrazioni native della 1.0.0 mantenute:
  export con dialogo **"Salva con nome"**, link esterni nel browser di
  sistema, icona e finestra native.

## Dove stanno i dati

- **File campagna `.braciere`**: dove li salvi tu, come qualsiasi documento.
  Contengono l'intera campagna e si possono copiare, rinominare e
  condividere; il doppio clic li apre in Braciere.
- **Backup automatici**: nella sottocartella `backups` della cartella dati
  dell'app, con nomi tipo `NomeCampagna-<timestamp>.braciere`:
  - Linux: `~/.local/share/local.mauro.braciere/backups/`
  - macOS: `~/Library/Application Support/local.mauro.braciere/backups/`
  - Windows: `%APPDATA%\local.mauro.braciere\backups\`
- **Elenco recenti**: `recent-campaigns.json` nella stessa cartella dati
  (massimo 10 campagne; i file spariti vengono rimossi dall'elenco).
- **Salvataggi locali della webview** (impostazioni e stato corrente):
  sempre nella cartella dati dell'app.

Le scritture dei file campagna e dei backup sono atomiche (file temporaneo
+ rinomina): un crash a metà salvataggio non lascia file troncati. I file
campagna oltre i 50 MB vengono rifiutati con un errore esplicito.

## Struttura del progetto

```
braciere/
├── LICENSE                 # licenza MIT del codice Braciere
├── README.md
├── src/                    # SORGENTI modulari del frontend (4.2.1)
│   ├── index.template.html # HTML + marker /*@include styles|js|shared */
│   ├── styles/             # 13 fogli CSS divisi per area
│   ├── js/                 # 43 script divisi (core, mappa, schede, dadi,
│   │                       # sessione, 3D, preset, UI, slice storiche)
│   ├── shared/session-core.js # protocollo, codici, peer-id e ICE/TURN condivisi
│   └── session/            # pagina Sessione autonoma per i giocatori
├── dist/
│   ├── index.html          # guscio iframe (evita la collisione isTauri)
│   ├── braciere.html       # frontend ricomposto da tools/build.js
│   └── braciere-modules.bundle.js  # bundle generato dai moduli
├── modules/                # moduli puri estratti (generati, non a mano)
│   └── core.js, dice.js, state.js, combat.js, snapshot.js, sync.js,
│       migrations.js
├── tools/
│   ├── build.js            # src/ -> dist/braciere.html + docs/index.html
│   │                       # + docs/sessione/
│   └── extract.js          # estrattore/verificatore moduli (--check, --bundle)
├── tests/                  # test JavaScript (node --test tests/*.test.js)
├── docs/                   # GitHub Pages + PWA
│   ├── index.html          # Braciere web (copia identica di dist/braciere.html)
│   ├── sessione/           # pagina giocatori pubblicata (generata da src/session)
│   ├── manifest.webmanifest, sw.js, icon.svg, icon-192.png, icon-512.png
│   ├── setup-cloudflare-it.md  # guida relay TURN gratuito
│   ├── worker-cloudflare.js    # Worker credenziali TURN + sync
│   ├── aggiornamenti-firmati.md
│   ├── screenshot/             # screenshot reali 4.2.0 (README/PWA)
│   ├── apk-android-it.md       # guida APK Android
│   └── guida/                  # architettura, audit UI, guida rapida, firma
├── src-tauri/
│   ├── Cargo.toml          # crate Rust dell'app
│   ├── build.rs
│   ├── tauri.conf.json     # nome, identifier, versione, associazione .braciere
│   ├── tauri.sessions.conf.json  # override APK «Braciere Sessioni»
│   ├── capabilities/       # permessi Tauri 2 (ACL)
│   ├── icons/              # icona sorgente 1024px + set completo
│   └── src/
│       ├── main.rs
│       ├── update.rs       # aggiornamenti da GitHub Releases
│       └── lib.rs          # finestre, comandi campagne/backup/recenti,
│                           # vista giocatori, export, link esterni, test
└── .github/workflows/
    ├── build.yml           # build src/ + verifica + installer Mac/Windows/Linux
    ├── android.yml         # APK Android arm64 storico (versione da tauri.conf.json)
    └── android-session.yml # APK Android arm64 «Braciere Sessioni» (giocatori)
```

## Compilare in locale

Prerequisiti comuni: [Rust stable](https://rustup.rs) e la CLI Tauri:

```bash
npm install --global @tauri-apps/cli@^2
# oppure: cargo install tauri-cli --version "^2"
```

Test della logica Rust (nomi file, rotazione backup, recenti, argomenti):

```bash
cargo test --manifest-path src-tauri/Cargo.toml
```

Ricompilare il frontend dopo aver modificato i sorgenti in `src/`:

```bash
node tools/build.js
# scrive dist/braciere.html, docs/index.html e docs/sessione/
```

Test JavaScript (moduli, dadi, combattimento, snapshot, sync, versione,
Sessione e release; serve solo Node.js, nessuna dipendenza npm):

```bash
node tools/build.js
node tools/extract.js --check
node --test tests/*.test.js
```

### Linux (Debian/Ubuntu)

```bash
sudo apt update
sudo apt install libwebkit2gtk-4.1-dev build-essential curl wget file \
  libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev patchelf

tauri build
# Installer in src-tauri/target/release/bundle/ (.deb, .AppImage, .rpm)
```

### macOS

Servono Xcode (o i Command Line Tools) e i due target per la build universal:

```bash
rustup target add aarch64-apple-darwin x86_64-apple-darwin
tauri build --target universal-apple-darwin
# Installer in src-tauri/target/universal-apple-darwin/release/bundle/dmg/
```

Il `.dmg` universal gira sia su Mac Intel sia su Apple Silicon.

### Windows

Servono i Microsoft C++ Build Tools (workload "Desktop development with C++")
e WebView2 (già presente su Windows 10/11 aggiornati; in caso contrario
l'installer lo scarica da solo):

```powershell
tauri build
# Installer in src-tauri\target\release\bundle\ (.msi e -setup.exe NSIS)
```

Per provare l'app senza installarla, su qualsiasi sistema:

```bash
tauri dev     # oppure: cargo run --manifest-path src-tauri/Cargo.toml
```

## Ottenere gli installer senza compilare: pipeline GitHub Actions

Il workflow `.github/workflows/build.yml` compila Braciere su tutti e tre i
sistemi e carica gli installer come **artifact** della run. Prima della
build un job di verifica controlla che `dist/braciere.html` e
`docs/index.html` siano identici, che i moduli non siano in drift e che
tutti i test JavaScript passino:

1. Crea un repository GitHub e carica il contenuto di questa cartella
   (la cartella `.github/` deve stare alla radice del repository).
2. Vai su **Actions → Build Braciere → Run workflow**
   (oppure crea un tag `v4.2.1` e fai push: parte da sola; il tag deve
   corrispondere alla versione in `src-tauri/tauri.conf.json`).
3. A fine run, scarica gli artifact `Braciere-macOS universal`,
   `Braciere-Windows` e `Braciere-Linux`: dentro trovi `.dmg`, `.msi` /
   `-setup.exe`, `.deb` / `.AppImage`.

È la strada consigliata per Mac e Windows se non hai quelle macchine a
disposizione: ogni installer va compilato sul suo sistema operativo.

Il workflow separato `.github/workflows/android.yml` produce l'APK
Android **solo arm64** (release, firmato con `apksigner`, sotto 80 MB) e
lo allega alla release della versione corrente; `.github/workflows/android-session.yml`
produce l'APK **Braciere Sessioni** solo per i giocatori usando
`src-tauri/tauri.sessions.conf.json` e `docs/sessione`. La versione e i
nomi degli asset sono letti dinamicamente da `src-tauri/tauri.conf.json`
(`Braciere_<versione>_android-arm64.apk` e
`Braciere_Sessioni_<versione>_android-arm64.apk`); i dettagli sono in
[`docs/apk-android-it.md`](docs/apk-android-it.md).

## Avvisi "sviluppatore non verificato" e firma

Le build prodotte da questo progetto **non sono firmate**. L'app funziona
ugualmente, ma al primo avvio i sistemi operativi avvisano:

- **macOS**: Gatekeeper blocca l'app ("non è possibile verificare lo
  sviluppatore"). Si apre comunque con **tasto destro sull'app → Apri →
  Apri**, oppure da *Impostazioni di sistema → Privacy e sicurezza → Apri
  comunque*. Per eliminare l'avviso serve un account **Apple Developer**
  (99 USD/anno), un certificato *Developer ID Application* e la
  **notarizzazione** Apple; Tauri li supporta con le variabili d'ambiente
  `APPLE_CERTIFICATE`, `APPLE_SIGNING_IDENTITY`, `APPLE_ID` /
  `APPLE_API_KEY` nella build o nella pipeline.
- **Windows**: SmartScreen mostra "Windows ha protetto il tuo PC" →
  **Ulteriori informazioni → Esegui comunque**. Per eliminarlo serve un
  certificato di **code signing** (OV/EV) di una CA riconosciuta,
  configurabile in `tauri.conf.json` (`bundle.windows.certificateThumbprint`)
  o con Azure Trusted Signing.
- **Linux**: nessun avviso; `.deb` si installa con il gestore pacchetti,
  `.AppImage` si rende eseguibile (`chmod +x`) e si avvia.

Per un uso personale o tra amici gli avvisi sono solo un clic in più; la
firma ha senso se Braciere verrà distribuito pubblicamente.

## Aggiornamenti

Dalla 1.5.0 l'app desktop controlla da sé se esiste una versione più
recente su GitHub Releases (`RoblixPew/braciere`) e aiuta a
installarla, **sempre con il consenso dell'utente**:

1. **Controllo all'avvio e manuale.** Il guscio Rust interroga l'API
   pubblica GitHub (`/repos/RoblixPew/braciere/releases/latest`,
   nessun token né account) pochi secondi dopo l'avvio della finestra
   principale, una volta per sessione; l'interfaccia può ripetere il
   controllo in qualsiasi momento. Se l'API è in rate-limit anonimo
   (60 richieste/ora per IP) il guscio ripiega sul redirect di
   `github.com/RoblixPew/braciere/releases/latest`, che rivela
   l'ultima versione senza consumare quota: in quel caso note e
   download diretto non sono disponibili e l'app rimanda alla pagina
   della release.
2. **Avviso con note.** Se c'è una versione più recente, l'interfaccia
   mostra «È disponibile Braciere X.Y.Z» con le note di release. Se
   l'app è aggiornata non compare nessun avviso invadente. Offline o
   con GitHub irraggiungibile, il controllo restituisce un messaggio
   d'errore in italiano e l'app resta pienamente utilizzabile.
3. **Download su clic.** L'installer della piattaforma corrente
   (Windows `-setup.exe`, macOS `.dmg` universal, Linux `.AppImage`
   se l'app gira da AppImage altrimenti `.deb`) viene scaricato nella
   cartella **Download** con barra di progresso e verifica della
   dimensione attesa. Sono accettati solo URL della release ufficiale
   `https://github.com/RoblixPew/braciere/releases/download/...`,
   validati in modo stretto nel guscio Rust.
4. **Apertura su clic separato.** L'installer scaricato si apre solo
   con un secondo clic esplicito: niente esecuzione silenziosa.
   L'AppImage viene reso eseguibile e avviato; `.dmg`/`.exe`/`.deb`
   si aprono con il gestore del sistema operativo. Gli installer
   restano **non firmati** (avvisi Gatekeeper/SmartScreen come sopra)
   e campagne, backup e impostazioni nella cartella dati non vengono
   toccati dall'aggiornamento.

### Contratto per l'interfaccia (comandi nativi)

Payload JSON camelCase; gli errori sono stringhe in italiano pronte
da mostrare. La vista giocatori (sola lettura) non può invocare
nessuno di questi comandi.

- **Controllo all'avvio** (già lanciato dal ponte del guscio, solo
  finestra principale, ~4 s dopo il caricamento, una volta per
  sessione): `window.__braciereUpdateCheck` è una
  `Promise<UpdateInfo>`; a conclusione compaiono anche
  `window.__braciereUpdateCheckResult` (`{ok:true, info}` oppure
  `{ok:false, error}`) e l'evento window `braciere:update-check` con
  `detail` uguale al risultato. L'interfaccia **non** deve lanciare
  un secondo controllo all'avvio: usa questi.
- **Controllo manuale**: `invoke("check_for_updates")` →
  `UpdateInfo { available, currentVersion, version, name, notes,
  releaseUrl, publishedAt, asset, platform, arch, source, message }`
  dove `asset` è `{ name, url, size, kind }` oppure `null` (fallback
  rate-limit o nessun installer adatto: rimandare a `releaseUrl`,
  apribile con il comando esistente `open_external`). `source` è
  `github-api` oppure `github-redirect`. `message` è il riassunto in
  italiano già pronto.
- **Download**: `invoke("download_update", { version, name, url,
  size })` con i valori di `UpdateInfo.version` e `UpdateInfo.asset`;
  progresso tramite evento Tauri `braciere://update-progress`
  (`{ phase:"download", downloaded, total, percent }`, percent
  0–100) ascoltato con `__TAURI__.event.listen`. Restituisce
  `{ path, name, version, size, reused, message }`; `reused:true` se
  l'installer era già in Download con la dimensione attesa.
- **Apertura**: `invoke("open_downloaded_update", { path })` solo su
  clic esplicito; restituisce `{ path, message }`. Il guscio accetta
  solo installer Braciere della piattaforma corrente presenti nella
  cartella Download (o nella temporanea di riserva).

La rete degli aggiornamenti gira **nel guscio Rust**, non nella
webview: per questo la CSP non è stata allargata (niente
`api.github.com` in `connect-src`) e non servono nuove capability
(i comandi custom non passano dall'ACL dei plugin, come gli altri
comandi del guscio).

### Updater firmato Tauri (passo successivo, predisposto)

L'updater ufficiale `tauri-plugin-updater` — download, verifica
firma Ed25519 e installazione in-app — richiede una chiave privata
di firma custodita **solo** come secret GitHub Actions e un workflow
che firmi gli artefatti e generi `latest.json` a ogni release.
Finché chiave e workflow non sono predisposti, il percorso qui sopra
è il fallback completo: integrità da HTTPS verso GitHub + dimensione
attesa, senza firma dell'editore. La patch esatta (config, Cargo,
capability, workflow, `latest.json`) e i passi per generare e
custodire le chiavi sono in
[`docs/aggiornamenti-firmati.md`](docs/aggiornamenti-firmati.md).
Anche con l'updater firmato attivo, questo fallback resta utile per
chi installa da `.deb`/`.msi` (l'updater Tauri su Linux copre solo
AppImage).

## Note

- **Aggiornare il frontend**: modifica `dist/braciere.html`, copialo
  identico in `docs/index.html`, rigenera i moduli con
  `node tools/extract.js && node tools/extract.js --bundle` e ricompila
  (`dist/index.html` è solo il guscio iframe, non va sostituito). Il guscio
  Rust non va toccato, salvo nuovi comandi nativi richiesti dal frontend.
- **Icona**: sorgente in `src-tauri/icons/app-icon.png` (1024×1024); il set
  completo (PNG, `.ico`, `.icns`) è già generato nella stessa cartella.

## Licenza

Il **codice di Braciere** è rilasciato sotto licenza **MIT**:
Copyright (c) 2026 RoblixPew. Testo completo nel file
[`LICENSE`](LICENSE) alla radice del progetto: puoi usare, copiare,
modificare e ridistribuire il codice, anche commercialmente, a patto di
mantenere l'avviso di copyright e il testo della licenza; il software è
fornito «così com'è», senza garanzia.

La licenza MIT copre solo il codice di Braciere, non tutto ciò che
l'app contiene:

- **Contenuti SRD**: il materiale derivato dal System Reference
  Document 5.1 / 5.2 (SRD 5.1 / SRD 5.2) di Wizards of the Coast LLC
  resta sotto **Creative Commons Attribution 4.0 International
  (CC-BY 4.0)**, con la sua attribuzione separata — riportata qui
  sopra (sezione «Novità della 2.0.0») e nell'app — che resta
  invariata e non è sostituita né coperta dalla licenza MIT.
- **Librerie di terze parti**: PeerJS, Three.js e le altre librerie
  incorporate o usate da Braciere restano sotto le rispettive
  licenze (MIT per PeerJS e Three.js), con i loro avvisi di copyright.
