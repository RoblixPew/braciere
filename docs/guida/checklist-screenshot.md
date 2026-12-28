# Checklist screenshot da catturare

Stato: **nessuno screenshot dell'app nel repository** (README 4.1.1 lo
dichiara; ci sono le icone `docs/icon-192.png`, `docs/icon-512.png`,
`docs/icon.svg`). Servono per README, pagina release, manifest PWA
(`screenshots`) e condivisione. Catturarli sulla build 4.1.1 definitiva,
non su una intermedia.

## Regole di cattura

- Dati di scena **inventati e puliti**: campagna di esempio con nomi
  generici, nessun dato personale, nessun codice sessione reale visibile
  (o codice già chiuso/rigenerato), nessuna nota DM «vera».
- Stessa campagna/mappa in tutti gli scatti desktop per coerenza; tema
  predefinito Braciere, salvo lo scatto temi.
- Desktop: finestra 1600×1000 (o 1920×1080 ritagliata), PNG, niente barra
  del sistema operativo se possibile; mobile: 390×844 circa, PNG.
- Nomi file in `docs/screenshot/` (nuova cartella nel repo pubblico):
  minuscoli, trattini, prefisso numerico per l'ordine nel README.
- Testo alternativo in italiano per ogni immagine nel README.
- Verificare a occhio: niente segreti DM negli scatti «giocatori», niente
  sovrapposizioni/dock sopra pedine, dadi leggibili, contrasto ok.

## Scatti obbligatori (README + release)

- [ ] `01-mappa-dm.png` — Mappa del DM con nebbia parzialmente rivelata,
      pedine con barre HP, toolbar visibile. È l'immagine hero del README.
- [ ] `02-dadi-3d.png` — Dadi 3D a riposo dopo un lancio (risultato
      leggibile), finitura colorata, cronologia con un tiro nominato.
- [ ] `03-scheda-personaggio.png` — Scheda completa (statistiche, magie
      con slot, inventario) senza dati personali.
- [ ] `04-sessione-qr.png` — Sessione giocatori avviata con QR e codice
      di scena (sessione poi chiusa), elenco giocatori collegati.
- [ ] `05-giocatore-telefono.png` — Vista giocatore su telefono: mappa
      rivelata, propria pedina, tab Mappa/Scheda/Dadi/Chat.
- [ ] `06-mostri-magie.png` — Mostri o Magie con ricerca e una card aperta
      (contenuti SRD cercabili).
- [ ] `07-finestre-staccate.png` — Desktop con mappa + finestra Dadi
      staccata affiancate (multi-monitor/Discord).
- [ ] `08-editor-mappa.png` — Editor di mappe con palette oggetti e una
      stanza in costruzione.
- [ ] `09-guida-dm.png` — Guida del DM con ricerca e card espansa.
- [ ] `10-temi.png` — Collage o singola schermata Impostazioni con
      skin/temi (incluso OLED) — opzionale se il collage risulta caotico.

## Scatti tecnici (PWA / store / documentazione)

- [ ] `pwa-mobile-home.png` e `pwa-mobile-mappa.png` (390×844) per
      `manifest.webmanifest` → `screenshots` con `form_factor: "narrow"`.
- [ ] `pwa-desktop-mappa.png` (1280×720 o 1600×1000) con
      `form_factor: "wide"`.
- [ ] `aggiornamento.png` — Finestra aggiornamento con novità e progresso
      (solo quando l'updater firmato sarà attivo; altrimenti non promettere
      nelle immagini ciò che l'app non fa).
- [ ] `installazione-macos.png` / `installazione-windows.png` — avvisi
      Gatekeeper/SmartScreen con il pulsante giusto evidenziato, per la
      guida rapida (facoltativi, utili per il gruppo).

## Dopo la cattura

- [ ] Inserire hero + galleria nel README sostituendo la nota «nessuno
      screenshot è ancora nel repository».
- [ ] Aggiungere `screenshots` al manifest e bump `VERSION` in `sw.js`
      (oggi 4.1.1) se cambia la shell messa in cache.
- [ ] Controllare peso totale (comprimere PNG, target < 500 KB a scatto)
      e che le immagini non finiscano nel bundle desktop se non servono.
