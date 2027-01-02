---
area: sessione-rete
titolo: Sessione giocatori e rete
versione: 4.2.1
commit: 1798d6503cd1e51c8ebb08b75286ee1067bfd1a6
data: 2027-01-01
stato: aperto
scope:
  - src/session/js/net.js
  - src/shared/session-core.js
  - src/js/session/06-rete-base.js
verifiche:
  - node --test tests/sync.test.js tests/realtime401.test.js
  - prova dal vivo DM su LAN + telefono su rete dati
scope_hash: sha256:83dff0d5188b74aed60458c1438a42a85ee2bce8a20d40aefdbfad3491604738
---

# Sessione giocatori e rete

Il valore principale di Braciere: giocatori collegati da telefono,
anche su reti diverse dal DM. I test locali/sulla stessa rete non
provano questo percorso.

## Finding

- **NET-01** [aperto] Collegamento su reti diverse non verificato
  dal vivo: nelle prove del 2026-12-27 (DM su LAN, telefono su rete
  dati) il broker si raggiungeva ma il TURN pubblico dava errore
  701, nessun candidato relay, ICE fallita. Serve una sessione vera
  riuscita con candidato relay quando la diretta non passa.
- **NET-02** [aperto] Relay TURN dedicato predisposto via Cloudflare
  ma richiede un account gratuito di RoblixPew: finché non c'è, i
  relay pubblici restano inaffidabili da rete mobile.
- **NET-03** [aperto] Deep link `braciere://join/CODICE` del nuovo
  APK: codice validato in Rust e consegnato come hash alla pagina
  sessione, ma mai provato su telefono (avvio a freddo e ad app
  già aperta).
- **NET-04** [parziale] Diagnostica collegamento presente e
  copiabile; verificare che distingua sempre segnalazione (broker)
  da trasporto (candidati ICE) e non esponga codici sessione nei
  log da incollare.
- **NET-05** [chiuso-codice] Strategie 4.3.0 a modalità esplicite:
  relay dedicato mai scartato quando configurato, endpoint in
  parallelo con timeout breve, QR/link che propagano il relay
  pubblico e mai segreti, diagnostica sanificata con verdetto e
  autoverifica ICE (tests/session43.test.js). Non chiude NET-01/02:
  senza relay attivo e prova su reti diverse resta non verificato.
