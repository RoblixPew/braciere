# Migrazione JS → Rust (4.3.0: primo passo reale)

RoblixPew, 2027-01-01: «Io odio javascript». Obiettivo dichiarato: **5.0 tutto
Rust**. La 4.3.0 non riscrive tutto (sarebbe rischioso in una release): sposta
la logica in un nucleo Rust condiviso e riduce JS a colla UI/rendering.

## Misura di partenza (4.2.1, sorgenti senza vendor/generati)

| Linguaggio | Byte | Quota |
|---|---:|---:|
| JavaScript | 2.718.212 | 76,3% |
| CSS | 242.009 | 6,8% |
| Rust | 240.051 | 6,7% |
| HTML | 131.071 | 3,7% |
| altro | ~229.000 | 6,4% |

Metodo: `git ls-files` su `src/ src-tauri/ tools/ tests/`, esclusi vendor
(Three.js, PeerJS) e `Cargo.lock`. La stessa misura va rifatta a ogni release
e riportata nel report: la quota Rust deve salire, quella JS scendere.

## Cosa è Rust già nella 4.3.0

- **Guscio desktop** (`src-tauri/`): finestre, file campagne, backup,
  aggiornamenti automatici con helper fuori dal bundle, sicurezza finestre.
- **APK giocatori da zero** (`apps/android-player/`): crate Rust minimo,
  zero comandi DM.
- **Nucleo logico** (`crates/braciere-core/`): formule dadi (parse kh/kl,
  distribuzione, media esatta), combattimento (iniziativa, concentrazione,
  condizioni, fasce salute), protocollo sessione (codici, permessi negati di
  default, rate limit), generatori deterministici da seme, validazione
  snapshot anti-segreti, validazione portali/scena. Zero dipendenze,
  15 test Cargo.
- Lo stesso nucleo compila **WASM** (46.297 byte, ~20 KB gzip) incorporato
  base64 nel frontend unico (`tools/build-wasm.js` →
  `src/js/rust-core-wasm.js`, glue `src/js/rust-core-glue.js` con fallback
  minimo dichiarato se il WASM non parte).
- **Pivot 5.0, blocco ponte+core (2027-01-02)**: UI 4.3 identica, Rust
  sotto. Il core 5.0 (4.250 righe, 45 test) sostituisce il piccolo core
  4.3 in `crates/braciere-core/`; nuovo `crates/braciere-bridge`
  (cdylib+rlib) espone una superficie JSON-in/JSON-out (`bc_call`) sopra
  l'ABI `bc_*` 4.3 invariata. Glue `src/js/rust-bridge-glue.js` con flag
  e fallback JS per operazione; primo consumatore reale: CD
  concentrazione in `applyHp`, golden JS↔Rust esaustivo. WASM ponte
  106.954 byte (42.615 gzip). Dettaglio: `docs/pivot/blocco-ponte-core.md`.

## Cosa resta JS e perché (per ora)

DOM/UI, rendering Three.js (mappa/dadi 3D), WebRTC PeerJS, editor: sono le
superfici dove il browser è la piattaforma. Riscriverle in Rust è il lavoro
della 5.0 (wgpu + UI Rust), non un salto nel buio dentro la 4.3.0.

## Perché WASM mirato e non Dioxus/Leptos/Yew subito

Dioxus/Leptos/Yew riscrivono la UI in Rust ma restano sopra DOM/WebView:
guadagno di linguaggio, non di architettura, con costo di riscrittura totale
della UI e rischio regressioni su notch/finestre staccate/mobile. Il WASM
mirato sposta subito le regole (la parte che deve essere identica ovunque)
senza toccare le superfici verificate. Per la 5.0 la scelta va rifatta con
prototipo: vedi `piano-5.0-rust.md`.

## Piano incrementale per release

1. **4.3.0** (questa): nucleo Rust + WASM + glue; nuove logiche nascono in
   Rust quando sono regole pure.
2. **4.x successive**: spostare nel nucleo, una alla volta con test di
   equivalenza: sanitizzazione stato/campagne, snapshot giocatori completo,
   generatori preset/scena, protocollo sessione completo, validazione
   homebrew. JS chiama il nucleo, le copie JS si cancellano.
3. **5.0**: UI e rendering Rust (wgpu), JS residuo zero o quasi: piano in
   `piano-5.0-rust.md`.

Regola: niente doppioni permanenti. Ogni logica spostata in Rust cancella la
sua copia JS nella stessa release, con test che provano l'equivalenza.
