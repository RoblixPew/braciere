# Braciere 5.0 — tutto Rust (piano)

Decisione di RoblixPew, 2027-01-01: «Per la 5.0 voglio tutto riscritto in rust».
La 4.3.0 prepara il terreno (nucleo Rust condiviso + WASM, vedi
`migrazione-rust.md`); la 5.0 è la riscrittura vera, sviluppata **in parallelo**
senza rompere la 4.x stabile finché non raggiunge la parità.

## Architettura obiettivo

- **Logica condivisa** (`crates/braciere-core`, già nato in 4.3.0): regole,
  sessione, generatori, scena, snapshot. Un solo codice per desktop, web,
  Android.
- **Rendering wgpu**: mappa 2D/3D e dadi con fisica, un solo renderer per
  nativo (Vulkan/Metal/DX12) e web (WebGPU, fallback WebGL2 via wgpu).
  Budget prestazioni: GPU modesta + monitor 5K, cap pixel/FPS, instancing.
- **UI Rust**: da scegliere con prototipo tra egui (immediata, matura,
  look da rifinire), Dioxus (dichiarativa, web+desktop+mobile, sopra
  WebView su desktop) e Slint (dichiarativa, nativa, licenza da verificare).
  Criteri: notch/safe-area, finestre staccate vere, accessibilità, temi/OLED,
  testo italiano e input complessi (schede, editor).
- **Desktop**: binario Rust nativo macOS universal/Windows/Linux, finestre
  staccate, file `.braciere`, aggiornamenti automatici (helper già Rust).
- **Android giocatori**: app Rust sola sessione (come l'APK 4.3.0), UI
  condivisa col web giocatore.
- **Web**: WASM + WebGPU dove disponibile; i giocatori dal telefono devono
  entrare da link/QR senza installare, come oggi.

## Compatibilità dati (vincolo non negoziabile)

- Campagne `.braciere` 4.x si aprono in 5.0 (migrazione automatica testata
  con fixture reali di ogni versione), export/import homebrew invariati.
- Protocollo sessione compatibile o con negoziazione versione: DM 5.0 con
  giocatori 4.x dal telefono non deve rompersi al primo aggiornamento.
- Crediti solo RoblixPew, licenza MIT, contenuti SRD/originali.

## Checklist parità 4.x prima del taglio

La 5.0 sostituisce la 4.x solo quando ogni voce è verificata, non promessa:

- [ ] Mappa 2D/3D: editor, preset/scena a piani, entrare nelle strutture,
      nebbia, porte/finestre, pedine ruota/dimensiona, modelli/aure/armi
- [ ] Dadi 3D fisica vera prepara-agita-rilascia, finiture, formule kh/kl
- [ ] Sessione giocatori: QR/codice, permessi negati default, tempo reale,
      chat/sussurri, scheda Partita, relay reti diverse
- [ ] Schede personaggio, creazione guidata, salita livello, magie in scheda
- [ ] Bestiario/magie SRD, miei mostri/NPC, Guida DM a libro cercabile
- [ ] Diario, generatori, negozio/bottino, orologio, fazioni, prep
- [ ] Campagne file/autosave/backup/recents, finestre staccate sincronizzate
- [ ] Aggiornamenti automatici con riavvio (Mac senza trascinamento)
- [ ] Impostazioni/temi/OLED/UI personalizzabile, ricerca globale
- [ ] APK Android solo giocatori, notch, prestazioni GPU modesta+5K
- [ ] Test automatici + report debug per area, screenshot ogni superficie

## Fasi

1. **Prototipo renderer+UI** (mappa 3D + dadi + una scheda) su desktop e web:
   scegliere UI con misure, non gusti.
2. **Nucleo completo**: tutta la logica 4.x nel core con test equivalenza.
3. **Superfici una alla volta** in parallelo alla 4.x: sessione giocatori,
   mappa/editor, schede/contenuti, preparazione/diario.
4. **Parità + migrazione dati** con fixture e prova dal vivo DM+telefono.
5. **Taglio**: 5.0 diventa la release; 4.x resta scaricabile.

## Rischi onesti

- **WebGPU sui telefoni**: copertura Android/iOS ancora diseguale; serve
  fallback WebGL2 o vista 2D leggera per i giocatori, da prototipare presto.
- **Ecosistema UI Rust**: meno maturo del web per accessibilità, IME/testo,
  layout complessi; egui/Dioxus/Slint hanno compromessi veri.
- **Tempi**: è una riscrittura di un'app grande; mesi di lavoro a blocchi,
  non una release. La 4.x deve continuare a funzionare e ricevere fix.
- **Fisica dadi e 3D**: rifare renderer e fisica senza perdere la sensazione
  "lanciati davvero" richiede prove dal vivo ripetute.
- **Firma/distribuzione**: restano build non firmate finché RoblixPew non decide
  certificati; aggiornamenti firmati Ed25519 richiedono il suo secret.
