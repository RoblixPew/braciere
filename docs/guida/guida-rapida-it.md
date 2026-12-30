# Braciere — guida rapida

> Il tavolo della sessione D&D: mappa, schede, dadi 3D con fisica vera e
> giocatori collegati dal telefono, senza account.
> Web: <https://roblixpew.github.io/braciere/> ·
> Giocatori: <https://roblixpew.github.io/braciere/sessione/> ·
> App desktop: <https://github.com/RoblixPew/braciere/releases/latest>

## DM in 3 passi

1. Apri Braciere online oppure l'app desktop (macOS, Windows, Linux).
2. **Sessione** → avvia la sessione giocatori e mostra il **QR** o detta il
   **codice** (formato `XXXXX-XXXXX`).
3. Rivela la mappa e gioca: i giocatori vedono solo ciò che riveli tu.

## Giocatori in 3 passi

1. Inquadra il QR del DM, oppure apri la pagina Sessione (anche come APK «Braciere Sessioni» su Android arm64).
2. Inserisci **nome** e **codice** sessione.
3. Scegli il tuo personaggio (con approvazione del DM o libera, a seconda
   dell'impostazione) e gioca dal telefono: muovi solo la tua pedina,
   consulti la tua scheda, lanci i dadi, usi chat e sussurri.

Non serve installare nulla e non serve un account. Con `#join=CODICE` in
fondo all'indirizzo il codice è già compilato.

## Installare l'app desktop

Scarica l'installer dalla release più recente su GitHub Releases.
Le build **non sono firmate** con certificati Apple/Microsoft: al primo
avvio il sistema avvisa, ma l'app si apre comunque.

- **macOS** (Intel + Apple Silicon): scarica il `.dmg` universal, trascina
  Braciere in Applicazioni; primo avvio con **tasto destro → Apri → Apri**,
  oppure *Impostazioni di sistema → Privacy e sicurezza → Apri comunque*.
- **Windows**: scarica `-setup.exe` (NSIS) o `.msi`; se SmartScreen avvisa,
  **Ulteriori informazioni → Esegui comunque**. WebView2, se manca, viene
  scaricato dall'installer.
- **Linux**: `.AppImage` da rendere eseguibile (`chmod +x`) e avviare
  (si aggiorna sostituendosi); oppure `.deb`/`.rpm` con il gestore
  pacchetti (per aggiornare verrà chiesta la password).
- **Android**: apri Braciere online in Chrome → menu **⋮ → Installa app**
  (PWA: icona, schermo intero, offline dopo la prima apertura). Esiste
  anche un APK giocatori nelle release. Su iPhone/iPad: Safari →
  **Condividi → Aggiungi a Home**.

Sul desktop Braciere funziona **offline**; solo la sessione giocatori
collegati richiede internet su entrambi i lati e la finestra del DM aperta.

## Le sezioni (tasti 1–9, 0)

| Tasto | Sezione | A cosa serve |
|---|---|---|
| 1 | Mappa | Mappa caricabile/generabile, editor, nebbia di guerra, righello, sagome, porte, spilli DM, libreria mappe, pedine con barre HP |
| 2 | Schede | Schede personaggio, creazione guidata, salita di livello assistita, magie con slot, inventario, condizioni |
| 3 | Mostri | 325 mostri SRD cercabili, incontri anche casuali, «I miei mostri e NPC», homebrew |
| 4 | Dadi | Dadi 3D con fisica vera (nessun risultato pre-deciso), finiture personalizzabili, formule `kh`/`kl`, vantaggio/svantaggio, cronologia |
| 5 | Iniziativa | Tracker iniziativa/turni/round, condizioni, timer effetti |
| 6 | Sessione | Sessione giocatori collegati, note, panoramica del gruppo |
| 7 | Magie | 335 incantesimi SRD cercabili, preferiti, tiro danni/cura |
| 8 | Archivio | Campagne `.braciere`, recenti, backup, aggiornamenti, aspetto |
| 9 | Diario | Diario di campagna (solo DM), recap, generatori rapidi, preparazione Lazy |
| 0 | Guida DM | 100 voci cercabili: prezzi, CD, condizioni, nomi, tabelle |
| Ctrl+, | Impostazioni | Temi/skin, accento, sfondo, densità, testo, accessibilità |

Scorciatoie utili: `Ctrl/Cmd+K` ricerca globale, `?` elenco scorciatoie,
`Ctrl+Z` / `Ctrl+Shift+Z` annulla/ripristina nella sezione corrente.
Trascina un file `.braciere` o un'immagine mappa nella finestra per aprirli.

## Sessione giocatori: cosa vedono e cosa no

- **Vedono**: mappa rivelata dalla nebbia, pedine visibili (mostri solo
  come fascia di salute), iniziativa, ultimi tiri, la propria scheda in
  sola lettura; muovono solo la propria pedina.
- **Non vedono mai**: note e spilli del DM, schede altrui, pedine nascoste
  o sotto nebbia, HP esatti e nomi dei mostri nascosti, il file campagna.
  Ai giocatori arriva solo uno snapshot sanificato; i segreti del DM non
  lasciano il suo dispositivo.
- Il codice è la chiave di accesso: mandalo solo al gruppo. Se gira troppo,
  rigeneralo (tutti scollegati) o chiudi la sessione. Massimo 12 giocatori.
- **Rete mobile difficile?** Se su rete dati (CGNAT) i giocatori non
  entrano, la diagnostica in **Sessione** spiega il problema e guida a
  impostare il relay dedicato gratuito su Cloudflare
  (`docs/setup-cloudflare-it.md` nel repository): la chiave segreta resta
  su Cloudflare, in Braciere va solo l'URL pubblico del Worker.
- Dall'app desktop non esiste un link raggiungibile dai telefoni: Braciere
  mostra il codice e «Copia codice»; link e QR compaiono avviando la
  sessione da Braciere sul web.

## Salvataggi e dati tuoi

- Le campagne sono file **`.braciere`** dove li salvi tu: copiabili,
  rinominabili, apribili con doppio clic.
- **Autosave** con indicatore in alto; backup automatici a rotazione
  (ultimi 20 per campagna) nella cartella dati dell'app; elenco recenti.
- Le scritture sono atomiche: un crash a metà salvataggio non lascia file
  troncati. File campagna oltre 50 MB rifiutati con errore esplicito.
- Cartella dati: Linux `~/.local/share/local.mauro.braciere/`,
  macOS `~/Library/Application Support/local.mauro.braciere/`,
  Windows `%APPDATA%\local.mauro.braciere\` (backup in `backups/`).

## Aggiornamenti

All'avvio (disattivabile in Archivio → Aggiornamenti) Braciere controlla
GitHub Releases: se c'è una versione nuova mostra le novità, salva la
campagna, scarica l'installer giusto e lo installa con riavvio — mai
durante una sessione giocatori attiva, mai senza che tu possa annullare il
conto alla rovescia. Offline o con GitHub irraggiungibile compare un
messaggio chiaro e l'app resta usabile. Campagne e impostazioni non vengono
toccate. Nota onesta: gli installer non hanno firma dell'editore
(Gatekeeper/SmartScreen possono chiedere conferma); l'updater con verifica
crittografica Ed25519 è predisposto ma non ancora attivo.

## Finestre staccabili (desktop)

Mappa, dadi, schede e altre sezioni si staccano in finestre native
sincronizzate (pulsante «Stacca»): ideali per più monitor e per condividere
su Discord **solo** la finestra giusta. Attenzione: la mappa staccata del
DM contiene segreti e pedine nascoste — per Discord usa la
**Finestra giocatori**. Tema, accento e sfondo si aggiornano in tempo reale
in tutte le finestre; le dimensioni scelte vengono ricordate.

## Problemi frequenti

- **«Sviluppatore non verificato» / SmartScreen**: normale per build non
  firmate; vedi i passi di installazione qui sopra.
- **I giocatori non entrano**: controlla codice e connessione; poi
  **Sessione → Diagnostica** («Prova relay ora», «Copia diagnostica» senza
  IP/codice) e, se serve, il relay Cloudflare gratuito.
- **Sessione da desktop Linux non parte**: dipende dal runtime
  WebKitGTK/GStreamer del sistema; Braciere lo dice e indica la versione
  web. Il resto dell'app funziona comunque.
- **Ho chiuso la finestra del DM**: la sessione finisce; riaprila e
  riavvia la sessione (nuovo codice).

## Licenze

Codice MIT © 2026 RoblixPew. Contenuti derivati dall'SRD 5.1/5.2 di
Wizards of the Coast, licenza CC-BY 4.0 con attribuzione separata in app e
nel README. Librerie PeerJS e Three.js: MIT.
