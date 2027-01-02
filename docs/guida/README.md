# Braciere 4.0 — slice C: sicurezza, documentazione, UI

Documenti preparati il 2026-12-27 esaminando `braciere-publish` alla
versione **3.3.0** (README, `src-tauri/src/update.rs`, `src-tauri/src/lib.rs`,
`docs/`, frontend `dist/braciere.html` ≡ `docs/index.html`). Nessun file di
`braciere-publish` è stato modificato.

**Aggiornamento 5.0.0 (2027-01-02)**: UI come prima e dadi intoccati, Rust sotto (nucleo/dati/sessione/renderer wgpu), mappa/pedine nuove, vegetazione e terreno dettagliati, più mostri/oggetti/NPC/manuale, tema medievale-cyberpunk, APK firmato stabile. Precedente 4.3.0 (2027-01-01): comandi 3D unificati DM/giocatori, scena a piani con città entranti e preset/generatori, dadi agitabili sempre, sessione e aggiornamenti automatici sistemati, APK giocatori da zero, nucleo Rust/WASM. Precedente 4.2.1 (2026-12-31): moduli `core/map/sheets/session/prep` separati, dadi pronti al clic, pedine cercabili, signori oscuri e magie homebrew extra, autoverifica sessione e APK rigenerati da zero.

**Aggiornamento 4.2.0 (2026-12-30)**: sorgenti modulari in `src/` con
`tools/build.js`, pagina giocatori separata in `docs/sessione/` (APK
«Braciere Sessioni»), preset mappa/3D/orologio e versioni allineate alla
4.2.0. Restano valide le note 4.1.1.

**Aggiornamento 4.1.1 (2026-12-28)**: i documenti sono stati riletti e
riallineati allo stato della 4.1.1 — `architettura-tecnica.md` aggiornato
(estrattore su `dist/braciere.html`, moduli, PWA/icone, versioni dinamiche
nei workflow); `audit-ui.md` conserva l'audit 3.3.0 con una nota sugli
esiti; `checklist-screenshot.md` e il piano Ed25519 aggiornati al contesto
4.1.1.

| Documento | Contenuto |
|---|---|
| [guida-rapida-it.md](guida-rapida-it.md) | Guida rapida per DM e giocatori, pronta per README/sito |
| [architettura-tecnica.md](architettura-tecnica.md) | Architettura, moduli, contratti, confini di sicurezza, limiti noti |
| [piano-firma-aggiornamenti-ed25519.md](piano-firma-aggiornamenti-ed25519.md) | Piano predisposto per updater firmato: chiave privata solo come secret, verifica prima dell'installazione, passi per RoblixPew |
| [checklist-screenshot.md](checklist-screenshot.md) | Screenshot da catturare (README, release, store/PWA), con nomi file e criteri |
| [audit-ui.md](audit-ui.md) | Audit UI elemento per elemento con bug concreti da grep/CSS e priorità 4.0 |

Stato onesto di partenza: gli aggiornamenti desktop **non sono firmati**
(fallback HTTPS + dimensione attesa); la firma Ed25519 è predisposta in
`docs/aggiornamenti-firmati.md` ma non attiva. Nessuno screenshot è ancora
nel repository (lo dichiara il README stesso).
