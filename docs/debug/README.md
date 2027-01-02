# Report di debug — Braciere

Indice generato da `node tools/debug-status.js --write-index`:
non modificarlo a mano. I report per area stanno in `aree/`;
ognuno dichiara scope, verifiche e finding con ID stabili.
Se i file in scope cambiano, `scope_hash` non combacia più e il
report risulta **stale**: va ri-verificata solo quell'area, poi
`node tools/debug-status.js --update-hashes` riallinea l'hash.
`node tools/debug-status.js --check` fallisce se un report è
stale o malformato (gate di release).

| Area | Stato | Versione | Data | Finding aperti/parziali | Scope |
| --- | --- | --- | --- | --- | --- |
| [Aggiornamenti automatici desktop](aree/aggiornamenti.md) | parziale | 4.3.0 | 2027-01-01 | 2/5 | aggiornato |
| [APK Android giocatori](aree/apk-android.md) | parziale | 4.2.1 | 2027-01-01 | 5/10 | aggiornato |
| [Build, versioni e release](aree/build-release.md) | parziale | 4.2.1 | 2027-01-01 | 5/8 | aggiornato |
| [Dadi 3D e gesto di lancio](aree/dadi.md) | parziale | 4.3.0 | 2027-01-01 | 2/5 | aggiornato |
| [Mappa 3D e modelli](aree/mappa-3d.md) | parziale | 4.3.0 | 2027-01-01 | 2/6 | aggiornato |
| [Migrazione Rust e piano 5.0](aree/rust-migrazione.md) | parziale | 4.3.0 | 2027-01-01 | 4/5 | aggiornato |
| [Scena, preset ed editor mappa](aree/scena-editor.md) | parziale | 4.3.0 | 2027-01-01 | 1/5 | aggiornato |
| [Sessione giocatori e rete](aree/sessione-rete.md) | aperto | 4.2.1 | 2027-01-01 | 4/5 | aggiornato |
| [Sicurezza](aree/sicurezza.md) | parziale | 4.2.1 | 2027-01-01 | 3/5 | aggiornato |
| [Interfaccia e accessibilità](aree/ui.md) | parziale | 4.3.0 | 2027-01-01 | 2/6 | aggiornato |
