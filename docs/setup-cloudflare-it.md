# Braciere — relay Cloudflare: setup guidato (un solo account)

**Perché serve.** Da rete dati mobile (CGNAT) i giocatori spesso non
entrano: diagnosi reale su Opera Android — i relay gratuiti noti
(OpenRelay, TURN PeerJS) sono morti, restano solo candidati
host/srflx e la strada diretta è bloccata. Serve un relay TURN vero.
Cloudflare Realtime TURN dà **1000 GB/mese gratis** (verifica la
quota nella dashboard al momento dell'attivazione), con porte
pensate per le reti mobili: UDP 3478, TCP 3478/80, TLS 5349/443 su
`turn.cloudflare.com`. Le credenziali sono temporanee e le genera
un piccolo Worker gratuito: **la chiave segreta resta su
Cloudflare, nell'app va solo l'URL pubblico del Worker**.

Tempo: ~10 minuti, una volta sola. Account: quello Cloudflare di
**RoblixPew** (se non esiste ancora, crealo al passo 1 con la sua
email; non serve carta per Worker free + quota TURN gratuita —
se la dashboard chiede un metodo di pagamento per Realtime,
fermati e rivaluta: non è previsto per la quota free).

> ⚠️ Regola d'oro: il **secret** della chiave TURN non va mai
> incollato in Braciere, in chat, su GitHub o in un file del repo.
> Va solo nel campo «Secret» del Worker (passo 4). Se lo esponi,
> eliminalo e rigeneralo (passo 3).

## Passo 1 — Account Cloudflare

1. Vai su <https://dash.cloudflare.com/sign-up> e crea l'account
   (o accedi se RoblixPew ne ha già uno). Verifica l'email.
2. Non serve aggiungere un dominio: Worker e TURN funzionano sul
   sottodominio gratuito `*.workers.dev`.

## Passo 2 — Crea la chiave TURN

1. Nella dashboard cerca **Realtime** (menu a sinistra) → sezione
   **TURN** / **TURN Keys**.
2. **Create TURN key**, nome: `braciere`.
3. Cloudflare mostra **Key ID** (`uid`) e **secret**: copiali in
   un posto sicuro temporaneo (gestore password). Il secret si
   vede una volta sola: se lo perdi, crea una nuova chiave.

## Passo 3 — Crea il Worker

1. **Workers & Pages → Create → Create Worker**.
2. Nome: `braciere-relay` (l'URL sarà tipo
   `https://braciere-relay.<tuo-sottodominio>.workers.dev`).
3. **Deploy** (versione segnaposto), poi **Edit code**: cancella
   tutto e incolla l'intero contenuto di `worker-cloudflare.js`.
4. **Deploy** di nuovo.

## Passo 4 — Variabili e secret del Worker

Nel Worker: **Settings → Variables and Secrets → Add**:

| Nome | Tipo | Valore |
|---|---|---|
| `TURN_KEY_ID` | Variable (testo) | Key ID del passo 2 |
| `TURN_KEY_API_TOKEN` | **Secret** | secret del passo 2 |
| `ALLOWED_ORIGINS` | Variable (opzionale) | solo se Braciere web è su un'origine diversa da `https://roblixpew.github.io` (già consentita dal codice, come le origini desktop Tauri); più origini separate da virgola |
| `TURN_TTL` | Variable (opzionale) | `21600` (6 ore, già il default) |

Salva e fai **Deploy** se richiesto. Le origini desktop Tauri
(`https://tauri.localhost`) sono già consentite dal codice.

## Passo 5 — (Opzionale) Sync cloud su KV

Solo se vuoi lo slot sync cloud; per il relay non serve.

1. **Workers & Pages → KV → Create namespace**: nome
   `braciere-sync`.
2. Nel Worker: **Settings → Bindings → Add → KV namespace**:
   variabile `SYNC_KV`, namespace `braciere-sync`. Deploy.

## Passo 6 — Verifica il Worker

Apri nel browser:

- `https://braciere-relay.<sottodominio>.workers.dev/` →
  deve rispondere JSON con `"turnConfigured": true`.
- `https://braciere-relay.<sottodominio>.workers.dev/credenziali-turn`
  → JSON con `iceServers`, URL `turn:turn.cloudflare.com:…` e
  `turns:turn.cloudflare.com:443…`, username/credential
  temporanei. (Queste credenziali scadono in poche ore: vederle
  nel browser è normale, non sono la chiave segreta.)

Se leggi `worker-non-configurato`: manca una variabile del
passo 4. Se leggi `turn-non-disponibile`: chiave TURN errata o
quota — ricontrolla passo 2/4.

## Passo 7 — Imposta Braciere (solo DM: i giocatori lo ricevono dal QR)

1. In Braciere: **Sessione giocatori** (o Impostazioni →
   Sessione giocatori) → box **«Relay per rete mobile
   (consigliato per giocare da telefono)»**.
2. Incolla `https://braciere-relay.<sottodominio>.workers.dev/credenziali-turn`
   → **Salva relay** → **Prova relay ora**.
3. Verdetto atteso: **«✅ Relay FUNZIONA su questa rete»** con
   candidati relay UDP e/o TCP/TLS.
4. Avvia la sessione e manda al gruppo il **QR/link invito**: da
   Braciere 4.3 contiene già codice **e** indirizzo pubblico del
   relay (`#join=CODICE&relay=…`), quindi ogni telefono se lo
   ritrova salvato da solo, senza incollare nulla. Chi entra col
   codice a mano può incollarlo nel box con lo stesso nome nella
   pagina Sessione e premere **«Prova relay ora»** anche da lì.
   **Prova decisiva: telefono con Wi-Fi spento, solo rete dati.**

Da quel momento ogni collegamento chiede credenziali fresche al
Worker e usa il relay Cloudflare; i relay gratuiti morti non
vengono più interrogati.

## Riserva opzionale: Metered

Metered offre un piano free da **500 MB/mese** (poco: solo
emergenza). Due modi, in ordine di preferenza:

1. **Server-side nel Worker** (consigliato): crea app Metered,
   aggiungi al Worker `METERED_APP` (Variable, nome app) e
   `METERED_API_KEY` (**Secret**). Se Cloudflare non risponde, il
   Worker serve credenziali Metered senza esporre la chiave.
2. **Secondo endpoint nel client**: nel box relay, campo
   «Riserva 1», incolla un secondo URL HTTPS che restituisca
   `iceServers` (es. un secondo Worker). Non incollare URL con
   `apiKey=` dentro: la chiave finirebbe su ogni telefono.

## Problemi frequenti

| Sintomo | Causa probabile | Cosa fare |
|---|---|---|
| Test: «Endpoint non raggiungibile» | URL sbagliato, Worker non pubblicato, CORS | Controlla `/credenziali-turn`; `ALLOWED_ORIGINS` deve contenere l'origine esatta da cui apri Braciere web |
| Test: «risposta senza TURN validi» | Variabili/secret mancanti o errati | Passo 4, poi apri `/` e cerca `turnConfigured: true` |
| Test: «Relay rifiuta le credenziali» (401/403) | Chiave TURN revocata/errata | Nuova chiave (passo 2) e aggiorna i secret |
| Credenziali OK, nessun candidato relay | Rete blocca anche 443/80 in uscita (Wi-Fi scuola/lavoro, VPN) | Prova da rete dati o altra rete; disattiva VPN |
| DM OK, giocatore su dati KO | Telefono entrato col codice a mano senza relay, o test fatto solo in Wi-Fi | Fai aprire il QR/link invito (porta il relay), poi «Prova relay ora» sul telefono, Wi-Fi spento |
| Desktop: endpoint irraggiungibile, web OK | CSP Tauri `connect-src` senza l'origine del Worker | La CSP include già `https://*.workers.dev` e le porte TURN Cloudflare/Metered; se usi un dominio custom per il Worker, aggiungi la sua origine alla CSP in `tauri.conf.json` e ricompila |
| Tutto OK ma sessione lenta a partire | Normale: prima si tenta la diretta, poi relay forzato | Attendi il secondo tentativo; la diagnostica dice la strada scelta |
| Diagnostica da mandare a chi aiuta | — | «Copia diagnostica» (DM e pagina Sessione): verdetto, candidati, errori ICE e strada scelta, senza codice, nomi, IP o indirizzi completi |

## Costi e limiti, in chiaro

- Worker free: ampiamente sufficiente (una chiamata per
  collegamento, credenziali cache 10 minuti lato Worker).
- TURN Cloudflare: 1000 GB/mese gratis secondo la ricerca del
  2026-12-27; una sessione Braciere muove snapshot piccoli (KB),
  quindi la quota è enorme per un gruppo. Controlla comunque
  **Realtime → TURN → usage** ogni tanto e imposta un avviso di
  fatturazione se la dashboard lo offre.
- Rate limit integrato: 30 richieste credenziali/minuto per IP.
  Per un limite più duro: Cloudflare **Security → WAF → Rate
  limiting rules** su `/credenziali-turn`.
- Rotazione: se sospetti un abuso, elimina la chiave TURN e
  creane una nuova (passi 2+4): le credenziali già emesse
  scadono entro il TTL (6 ore).
