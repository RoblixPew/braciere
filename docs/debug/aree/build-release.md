---
area: build-release
titolo: Build, versioni e release
versione: 4.2.1
commit: 1798d6503cd1e51c8ebb08b75286ee1067bfd1a6
data: 2027-01-01
stato: parziale
scope:
  - tools/version.js
  - tools/build.js
  - tools/debug-status.js
  - .github/workflows/build.yml
  - .github/workflows/android-player.yml
verifiche:
  - node tools/version.js check
  - node tools/debug-status.js --check
  - node --test tests/release.test.js tests/debug-reports.test.js
scope_hash: sha256:cdc79deae26c6511a6ebdd8d9967f27ab6bf5b9f5802c586cac3a79defa4a863
---

# Build, versioni e release

## Finding

- **REL-01** [chiuso-codice] Versione sparsa in ~15 punti senza
  fonte unica: `tools/version.js` dichiara tutti i punti noti
  (meccanici, generati, manuali), `check` li verifica, `bump`
  allinea i meccanici e il versionCode Android. La fonte unica è
  `src-tauri/tauri.conf.json`; il bump a 4.3.0 lo fa il
  coordinatore a fine gate, non prima.
- **REL-02** [chiuso-codice] README con changelog duplicato/lungo
  (61.750 B): storico spostato in `CHANGELOG.md`, README riscritto con
  link chiari, limiti onesti in alto e sezione Novità della 4.3.0 in
  preparazione; i punti versione restano 4.2.1 e `version.js check`
  passa (il bump lo fa il coordinatore a fine gate).
- **REL-03** [aperto] `dist/` e `docs/` generati da rigenerare a
  fine gate (`node tools/build.js && node tools/extract.js`),
  incluse le icone sessione corrette (vedi APK-06); finché non
  succede, i test che leggono i generati possono divergere dai
  sorgenti.
- **REL-04** [aperto] Test con versione hardcoded
  (`tests/fixes420.test.js`, `tests/realtime401.test.js`):
  aggiornare al bump o renderli relativi alla fonte unica.
- **REL-05** [parziale] Report di debug riusabili introdotti
  (`docs/debug/` + `tools/debug-status.js` con staleness per
  scope): da usare a ogni gate, ri-verificando solo le aree stale.
- **REL-06** [aperto] Build desktop non firmate (scelta accettata):
  avvisi macOS/Windows da ricordare a ogni consegna; firma
  Ed25519 degli aggiornamenti in attesa del secret di RoblixPew.
- **REL-07** [chiuso-codice] Release pubblicabile a metà senza che
  nessuno se ne accorgesse: `build.yml` ora verifica esplicitamente
  gli asset attesi (.dmg, .msi, -setup.exe, .deb, .AppImage, .rpm) e
  fallisce prima di pubblicare se ne manca uno; genera e pubblica
  `SHA256SUMS.txt` (nomi piatti, duplicati = errore; script simulato
  in locale con installer finti e `sha256sum -c` verde). Artifact CI
  senza ricompressione e cache Cargo anche in caso di fallimento.
- **REL-08** [aperto] Vendor PeerJS duplicato: 87.200 B byte-identici
  in `src/js/vendor-peerjs.js` e `src/session/peerjs.min.js` (più la
  copia generata in `docs/sessione/`). Dedup da fare in
  `tools/build.js` (sorgente vendor unica copiata in entrambi i
  frontend): segnalata, non applicata durante il gate per non
  toccare il build mentre altri agenti lo modificano.
