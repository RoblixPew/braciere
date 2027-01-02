---
area: rust-migrazione
titolo: Migrazione Rust e piano 5.0
versione: 4.3.0
commit: 1798d6503cd1e51c8ebb08b75286ee1067bfd1a6
data: 2027-01-01
stato: parziale
scope:
  - crates/braciere-core/Cargo.toml
  - crates/braciere-core/src/**
  - crates/braciere-bridge/Cargo.toml
  - crates/braciere-bridge/src/**
  - src/js/rust-bridge-glue.js
  - tests/bridge.test.js
  - docs/pivot/blocco-ponte-core.md
  - docs/migrazione-rust.md
  - docs/piano-5.0-rust.md
verifiche:
  - cargo test --manifest-path crates/braciere-core/Cargo.toml
  - cargo test --manifest-path crates/braciere-bridge/Cargo.toml
  - node --test tests/bridge.test.js
  - misura quote linguaggi a ogni release (docs/migrazione-rust.md)
scope_hash: sha256:dcf494471b360215ca15d12f4a6e0a3bac14976592d43b59089f0c96a14fec65
---

# Migrazione Rust e piano 5.0

Direzione dichiarata il 2027-01-01: più Rust possibile, migrazione
incrementale della logica in Rust (nativo + WASM) con JS ridotto a
colla UI/rendering, e 5.0 tutto riscritto in Rust (UI e rendering wgpu
inclusi) con parità funzioni e compatibilità campagne prima del
taglio. La 4.3.0 prepara il terreno.

## Finding

- **RUST-01** [chiuso-codice] Nucleo logico nato: crates/braciere-core
  zero-dipendenze (formule dadi, combattimento, protocollo sessione,
  generatori da seme, validazione snapshot/scena) con test Cargo; lo
  stesso codice compila WASM incorporato base64 nel frontend, glue JS
  con fallback minimo dichiarato se il WASM non parte.
- **RUST-02** [parziale] Doppioni JS/Rust da eliminare man mano: la
  regola è che ogni logica spostata in Rust cancella la sua copia JS
  nella stessa release con test di equivalenza; finché una copia JS
  resta, è un debito dichiarato, non un doppione permanente.
- **RUST-03** [aperto] Quote linguaggi da rimisurare a ogni release
  con lo stesso metodo di docs/migrazione-rust.md (partenza 4.2.1:
  JS 76,3%, Rust 6,7% senza vendor/generati): la quota Rust deve
  salire, quella JS scendere; niente numeri a memoria.
- **RUST-04** [aperto] 5.0: prototipo renderer wgpu + UI Rust da
  scegliere con criteri espliciti (notch/safe-area, finestre staccate,
  accessibilità, temi/OLED, input complessi) e checklist di parità
  4.x verificata prima del taglio; campagne .braciere 4.x e protocollo
  sessione compatibili o con negoziazione versione.
- **RUST-05** [parziale] Documenti migrazione/piano presenti
  (docs/migrazione-rust.md, docs/piano-5.0-rust.md); da tenere
  allineati a ogni spostamento di logica, altrimenti diventano
  promesse invece di stato.

- **RUST-06** [chiuso-codice] Pivot 5.0 blocco 0+1 (2027-01-02): core 5.0
  vendorizzato verbatim in crates/braciere-core (sostituisce il piccolo
  4.3), nuovo crates/braciere-bridge cdylib+rlib con superficie JSON
  bc_call sopra ABI bc_* invariata, getrandom/wasm_js dichiarata (zero
  import nel WASM), glue con flag+fallback per operazione, primo
  consumatore reale JS (CD concentrazione in applyHp, golden 0..300).
  WASM 106.954 B / 42.615 gzip. Report: docs/pivot/blocco-ponte-core.md.
  Resta aperto: doppia copia sorgenti core finché la repo 5.0 non è
  unica; ponte nativo non ancora collegato a src-tauri; prove in
  browser/webview/telefono veri non fatte (Node, stesso contratto).
