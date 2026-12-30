# Checklist screenshot da catturare

Stato: **primi screenshot reali catturati** sulla build 4.2.0 in
`docs/screenshot/` (desktop 1440×813 e telefono 390×844, dati di scena
generici, codice sessione del test chiuso). Restano da catturare gli
scatti 07 e 10, la finestra aggiornamento e gli avvisi di installazione;
la verifica visiva è stata fatta su Chrome desktop e mobile emulato,
non su iOS (escluso dalla richiesta).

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

- [x] `01-mappa-dm.png` — Mappa del DM con nebbia parzialmente rivelata,
      pedine con barre HP, toolbar visibile. È l'immagine hero del README.
- [x] `02-dadi-3d.png` — Dadi 3D a riposo dopo un lancio (risultato
      leggibile), finitura colorata, cronologia con un tiro nominato.
- [x] `03-scheda-personaggio.png` — Scheda completa (statistiche, magie
      con slot, inventario) senza dati personali.
- [x] `04-sessione-qr.png` — Sessione giocatori avviata con QR e codice
      di scena (sessione poi chiusa), elenco giocatori collegati.
- [x] `05-giocatore-telefono.png` — Vista giocatore su telefono: mappa
      rivelata, propria pedina, tab Mappa/Scheda/Dadi/Chat.
- [x] `06-mostri-magie.png` — Mostri o Magie con ricerca e una card aperta
      (contenuti SRD cercabili).
- [ ] `07-finestre-staccate.png` — Desktop con mappa + finestra Dadi
      staccata affiancate (multi-monitor/Discord).
- [x] `08-editor-mappa.png` — Editor di mappe con palette oggetti e una
      stanza in costruzione.
- [x] `09-guida-dm.png` — Guida del DM con ricerca e card espansa.
- [ ] `10-temi.png` — Collage o singola schermata Impostazioni con
      skin/temi (incluso OLED) — opzionale se il collage risulta caotico.

## Scatti tecnici (PWA / store / documentazione)

- [x] `pwa-mobile-home.png` e `pwa-mobile-mappa.png` (390×844) per
      `manifest.webmanifest` → `screenshots` con `form_factor: "narrow"`.
- [x] `pwa-desktop-mappa.png` (1280×720 o 1600×1000) con
      `form_factor: "wide"`.
- [ ] `aggiornamento.png` — Finestra aggiornamento con novità e progresso
      (solo quando l'updater firmato sarà attivo; altrimenti non promettere
      nelle immagini ciò che l'app non fa).
- [ ] `installazione-macos.png` / `installazione-windows.png` — avvisi
      Gatekeeper/SmartScreen con il pulsante giusto evidenziato, per la
      guida rapida (facoltativi, utili per il gruppo).

## Dopo la cattura

- [x] Inserire hero + galleria nel README sostituendo la nota «nessuno
      screenshot è ancora nel repository».
- [x] Aggiungere `screenshots` al manifest; `VERSION` resta 4.2.0
      (release non ancora pubblicata, shell coerente).
- [x] Controllare peso totale (tutti sotto 500 KB; PNG in docs/screenshot)
      e che le immagini non finiscano nel bundle desktop se non servono.
