# Audit UI Braciere 3.3.0 — ogni elemento, bug concreti da grep/CSS

Metodo: esame statico di `dist/braciere.html` (3,6 MB, ~56.400 righe;
identico a `docs/index.html`) + `capabilities/default.json` + `lib.rs`,
2026-12-27. **Non** è una prova dal vivo: layout reale, sensazione dadi,
sessione su rete vera e finestre Windows/Mac restano da giudicare dal vivo.
I numeri di riga sono della copia esaminata. Severità: P1 = rompe o espone,
P2 = degrada uso/accessibilità, P3 = debito/coerenza.

> **Esito 4.1.1 (2026-12-28), confermato in 4.2.0**: P1-1 risolto (`capabilities/default.json`
> allineata a `PANELS`: 11 pannelli, niente `panel-archivio`); `sw.js`
> VERSION allineata (4.1.1) e icone PNG/SVG presenti e dichiarate nel
> manifest; pannelli Mostri / «Le mie schede» / NPC separati e
> navigazione giocatore accessibile da tastiera; modulo di ingresso
> giocatori adattato ai piccoli schermi; retry e riconnessione offline
> sistemati. Restano aperti il contrasto dell'accento (P1-2) e i target
> touch/testi piccoli nel DM desktop (P2-4, P2-5).

## Inventario misurato

- ~550 `<button>` (tutti con `type`, 10 solo-icona), 198 `<input>`,
  59 `<select>`, 18 `<textarea>`, 19 `<details>`, 0 `<dialog>` nativi,
  2 `<canvas>` statici (+ WebGL creati da JS), 78 SVG, 9 `<img>` (tutte
  con `alt`). `aria-label` ×297, `role` ×83, `tabindex` ×7.
- CSS: ~215 KB in 9 blocchi `<style>` reali (+ stili iniettati da JS),
  **184 `!important`**, selettori ridefiniti: `.view-nav button` ×17,
  `.tchip` ×12, `.side-tabs button` ×11, `.view-nav` ×10, `.token-bar` ×10.
- z-index senza scala/token: valori 1–400 nei CSS + **1200** iniettato da
  JS (`.b30-panel`, riga 36740) poi contraddetto da `#b30Panel{z-index:150}`
  (riga 38573) e da strati 3.3 con `z-index:165/320 !important`.
- Breakpoint incoerenti: 380/430/480/520/560/640/700/760/1023/1024/1100/
  1279/1500 px; `prefers-reduced-motion` ×13, `forced-colors` ×3,
  safe-area ×63 (buono), `100dvh` ×17, `100vw` ×16.
- Punti forti da non perdere: `[hidden]{display:none!important}` globale
  (riga 135), `:focus-visible` ×43 con un solo `outline:none`, toast e
  stati con `role=status`/`aria-live`, modali con `aria-modal` e focus
  trap JS, target giocatori ≥44–52 px negli strati 3.1–3.3.

## Bug concreti (in ordine di priorità)

### P1-1. Finestre Invito e Orologio senza capability; Archivio fantasma
`PANELS` in `lib.rs` (riga 2241) ha 11 pannelli inclusi `invito` e
`orologio`, ma `capabilities/default.json` elenca `panel-archivio`
(inesistente, `label_can_mutate` lo rifiuta, test riga 3507) e **non**
`panel-invito`/`panel-orologio`. Quelle finestre nascono senza
`core:default`: ascolto eventi Tauri e API core a rischio di rifiuto
silenzioso. Fix 4.0: allineare le tre liste (Rust, capability, frontend)
e aggiungere un test che le confronti.

### P1-2. Contrasto testo su accento attivo sotto AA
Skin Braciere: `--ember:#e8712a` con `--ember-ink:#fff6e8` (riga 38558)
= contrasto **2,87:1**, usato per nav attiva e pulsanti primari: sotto
WCAG AA (4,5:1 testo normale, 3:1 grande). Pergamena è 5,48:1 (ok).
Fix: scurire l'ember di fondo o usare inchiostro scuro sullo stato attivo,
verificando tutte le 5 skin + accento libero dell'utente.

### P2-3. Doppia navigazione e tab orfane
Topbar con **11** pulsanti sezione (Mappa…Guida DM, righe 2783–2793) +
side-tabs con 8 tab (righe 3027–3034): Iniziativa e Impostazioni non hanno
tab laterale; `tab-impostazioni` (riga 3896) è `role=tabpanel` **senza**
`aria-labelledby` (tutti gli altri ce l'hanno) e Iniziativa riusa
`tab-sessione` nascondendo card via CSS (righe 975–976, 1276). Archivio e
Impostazioni non sono staccabili mentre Guida/Diario sì: incoerenza da
decidere e documentare in 4.0, non da lasciare implicita.

### P2-4. Target touch sotto i 44 px promessi
README dichiara «target touch 44px», ma la base CSS ha decine di
`min-height:36–42px`: `.btn.small` 36 (218), `.map-tools .btn` 36 (634),
`.tool-btn` 37–38 (299/310), `.preset` 36 (523), nav 40–42 (1202/1360),
densità compatta 36 (132). Gli strati giocatori correggono a 44–52 px,
il DM su tablet no. Fix: token `--target-min:44px` con eccezione esplicita
e dichiarata per densità compatta desktop-mouse (`pointer:fine`).

### P2-5. Testi sotto i 12 px diffusi
Font 9–11,5 px in etichette vitali/statistiche (362/373/1128/1310),
badge pedine (431/646), nav a 11 px (1106/2332/53944), side-tabs 11,5 px
(1152). Con dimensione testo utente e densità si somma. Fix: pavimento
12 px per testo informativo, badge inclusi; 11 px solo per micro-etichette
maiuscole non essenziali.

### P2-6. Strati CSS per versione: l'ultimo vince, nessuno sa perché
Stessa proprietà ridefinita in strati successivi con `!important`:
altezza palco dadi definita alle righe 1594, 1610, 1844, 1851, 56286;
`body[data-view]` display alle righe 600–601, 1369–1371, 53952–53953,
54749–54750; blocchi `<style>`/`<script>` anche in `<body>` e a fine file
(`braciere-33-final-css`, riga 56383). Ogni fix UI richiede grep su tutto
il monolite e rischia regressioni invisibili. Fix 4.0: consolidare in un
unico foglio con token (spazi, z-index, target) e cancellare gli strati
morti, con screenshot di confronto prima/dopo (vedi checklist).

### P2-7. Input generati senza etichetta associata
22 `<input>` da template JS senza `id` né `aria-label` (checkbox segreti/
preparazione, campi scheda `data-v30c-field`, ecc.): dipendono dal contesto
visivo. Fix: `aria-label` generata col nome del campo/voce in ogni template.

### P3-8. Versioni e testi disallineati nell'UI e nei doc
Topbar/title 3.3.0 corretti, ma `sw.js` VERSION 3.0.0 (cache PWA non
invalidata), doc APK ferma a 3.0.0, README screenshot «della 3.0.0»,
commenti modulo 3.0 ovunque. Fix: bump unico scriptato (vedi architettura §8).

### P3-9. Manifest PWA incompleto
Solo icone SVG `any`/`maskable`, PNG 192/512 esistenti non elencati,
nessuno `screenshots`: prompt di installazione e scheda PWA poveri.
Fix con la checklist screenshot.

### P3-10. Dettagli minori verificati
- `dist/index.html`: iframe senza `allow` esplicito e `100vw/100vh`
  (niente `dvh`): su mobile browser la barra URL può tagliare il fondo;
  desktop ok, ma il guscio è riusato anche da file.
- `.topbar{max-width:100vw}` (2312) e larghezze `calc(100vw-…)` ×16:
  con scrollbar classica Windows rischiano overflow orizzontale di pochi px.
- 4 `console.log` residui; 168 `innerHTML` (da presidiare con le funzioni
  di escape esistenti a ogni nuovo template: nomi giocatori/homebrew sono
  input non fidato nella vista DM).
- Heading: solo 2 `<h1>` e 4 `<h2>` statici contro 90 `<h3>`: gerarchia
  titoli debole per screen reader nelle sezioni lunghe.

## Audit per elemento

| Elemento | Stato | Note / azione 4.0 |
|---|---|---|
| Topbar + brand + chip campagna + fiamma autosave | Buono | Fiamma a dimensione fissa (3.2); chip e autosave sono pulsanti con title/aria. Nav 11 voci: vedi P2-3/P2-5. |
| Nav sezioni (11) + undo/redo + Pannello | Da correggere | Contrasto attivo P1-2, target P2-4, font 11 px. |
| Toolbar mappa (carica/genera/disegna/sessione/griglia/zoom/stacca) | Buono | Avviso segreti su «Stacca mappa» presente. Slider quadretto con aria-label. |
| Strumenti combattimento (nebbia/sagome/ping/porte) | Buono | `<details>` collassato di default; gruppi con role/aria; pulsanti 36 px (P2-4). |
| Editor mappa (9 strumenti + ~44 oggetti) | Da correggere | Palette oggetti enorme a 36 px/12,5 px: raggruppare/cercare in 4.0. |
| Viewport mappa + badge + hint + righello | Buono | `tabindex=0` con istruzioni aria complete; badge 11,5 px. |
| Barra pedine + quick HP/condizioni/concentrazione | Buono | Label sr-only corrette; badge condizioni 10,5 px (P2-5). |
| Dock mappa 3.3 (Segnala/Freccia/Disegna/Chat) | Da verificare dal vivo | Statico sotto la mappa per design; z-index strati multipli (P2-6) da consolidare. |
| Side panel + splitter + side-tabs | Da correggere | Splitter accessibile (separator, frecce, valori aria) ottimo; tab orfane P2-3. |
| Schede personaggio | Buono | Vitali/statistiche con label 9–11 px (P2-5); input template P2-7. |
| Mostri / incontri / homebrew | Buono | Sottocategorie collassate con conteggi; chip 36 px. |
| Dadi (palco, formula, finiture, cronologia) | Da verificare dal vivo | Altezze palco ridefinite 5 volte (P2-6); sensazione lancio solo dal vivo. |
| Iniziativa/Sessione | Da correggere | Stesso tabpanel riusato con CSS che nasconde card (P2-3). |
| Magie (compendio) | Buono | Filtri e card coerenti con Mostri. |
| Archivio (campagne/backup/aggiornamenti) | Da correggere | Non staccabile; capability fantasma `panel-archivio` (P1-1). |
| Diario/generatori/preparazione Lazy | Buono | `aria-live` sul risultato generatore. |
| Impostazioni/temi/skin/OLED | Da correggere | Tabpanel senza `aria-labelledby` (P2-3); contrasto skin (P1-2). |
| Guida DM (+ libro) | Buono | Card visive, navigazione pagine; chip 11,5 px. |
| Join giocatori / scelta personaggio / permessi | Buono | Target 48–64 px, safe-area, stati chiari; da provare su rete mobile vera. |
| Vista giocatori (mappa/scheda/dadi/chat) | Buono | Tabbar 50 px, notch rispettato; segreti fuori dallo snapshot. |
| Modali, palette Ctrl+K, toast, overlay sessione | Buono | `aria-modal`, focus trap, Esc, `aria-live`; niente `<dialog>` nativo (scelta coerente col monolite). |
| Finestre staccate (11 pannelli) | Da correggere | Capability invito/orologio (P1-1); dimensioni ricordate ok. |
| Temi/contrasto/movimento ridotto/forced-colors | Da correggere | Reduced-motion e forced-colors presenti; contrasto ember P1-2. |
| Mobile DM (≤1023 px) | Da verificare dal vivo | Nav a griglia, safe-area; target DM sotto 44 px (P2-4). |
| PWA (manifest/SW/icone) | Da correggere | P3-8/P3-9: VERSION sw e manifest da aggiornare. |

## Ordine di lavoro consigliato per la 4.0

1. P1-1 capability + test di allineamento (piccolo, sblocca invito/orologio).
2. P1-2 contrasto skin + verifica accento libero.
3. Token CSS unici (target, font-min, z-index) e consolidamento strati
   con confronto screenshot; poi P2-3/P2-4/P2-5 dentro quel passaggio.
4. P2-7 etichette input template; P3-8/P3-9 bump e manifest con screenshot.
5. Verifica dal vivo obbligatoria prima di dichiarare chiuso: Windows
   (finestre staccate, SmartScreen), telefono giocatore su rete mobile,
   sensazione dadi, nav mobile.
