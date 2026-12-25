# sentira-core

Il codice comune ai prodotti [Sentira](https://github.com/SentiraAI): auth a
password singola, invio email, notifiche operative, configurazione SQLite, consumo AI,
chat sui dati del cliente (backend Python + pagina React).

Qui vive **solo** ciò che era già identico in più progetti e che sbagliare costa.
Niente logica di business, niente schemi di dati, niente che riguardi un cliente.

```bash
pip install "sentira-core @ https://github.com/SentiraAI/sentira-core/archive/refs/tags/v7.tar.gz"
npm install https://github.com/SentiraAI/sentira-core/archive/refs/tags/v7.tar.gz   # frontend (web/)
```

## Perché esiste

`lead-hunter-v2` e `dropbox-agent` avevano `auth.py` identico al 95% (differivano
per tre costanti) ed `emailer.py` identico al 100% — differiva solo un commento.
Ogni correzione andava fatta due volte, e la seconda volta si dimenticava.

La regola per aggiungere qualcosa qui: **deve già esistere identico in almeno due
progetti**. Codice messo qui "perché prima o poi servirà" diventa un vincolo per
tutti senza essere utile a nessuno.

## `sentira_core.auth`

Password singola, cookie di sessione firmato HMAC, nessuno stato lato server.
Il segreto di firma è derivato da `SESSION_SECRET` e `DASHBOARD_PASSWORD` insieme:
cambiare uno dei due invalida tutte le sessioni esistenti.

```python
from sentira_core.auth import crea_auth

auth = crea_auth(nome_cookie="lh-session", giorni=30, ambito="lead-hunter")
app.include_router(auth.router)          # /api/auth/{login,logout,me}

@app.get("/api/dati", dependencies=[Depends(auth.require_auth)])
def dati(): ...
```

`ambito` entra nella derivazione del segreto: due prodotti con la stessa password
non accettano i reciproci cookie.

Variabili lette: `DASHBOARD_PASSWORD` (se manca, auth **disattivata** in sviluppo;
con `ENVIRONMENT=production` rotte protette e login rispondono 503),
`SESSION_SECRET` (in produzione va impostata: senza, chiunque può provare password
senza limiti firmandosi un cookie; se manca, un warning all'avvio),
`COOKIE_SECURE` (`1` di default).

Rate limit login: 5 tentativi al minuto per IP.

## `sentira_core.emailer`

Resend + template Jinja2 + `Idempotency-Key` + cap giornaliero.

```python
from sentira_core import emailer

emailer.invia("cliente@esempio.it", "Oggetto", testo="**Ciao**",
              idempotency_key="promemoria-2026-08-03-veicolo-42")
```

Il **contatore del cap** va iniettato, perché dove persisterlo dipende dallo
schema dell'applicazione. Con una tabella chiave/valore (colonne `key`, `value`):

```python
emailer.usa_contatore_kv(db.get_session, db.SyncState)
```

Altrimenti `emailer.usa_contatore(fn)`, con `fn(chiave, incrementa) -> conteggio`.
Il giorno del cap è quello di Roma: si azzera a mezzanotte italiana, non UTC.

Senza contatore il cap non viene applicato, e il modulo lo dice nei log una volta
sola: meglio inviare senza cap che non inviare per una dipendenza mancante.

Se `EMAIL_PROVIDER_API_KEY` o `EMAIL_FROM` mancano, `invia()` restituisce `None`
senza sollevare — un'applicazione con l'email non ancora configurata deve poter
girare lo stesso.

`send_html_email` e `render_template` restano come alias dei nomi precedenti.

## `sentira_core.notify`

Notifiche su Discord che **non sollevano mai**: sarebbe il colmo che l'allarme
causasse il guasto che deve segnalare.

```python
from sentira_core import notify

notify.allarme_job("Lead Hunter", "scrape", "completed_empty", entrati=10, usciti=0)
```

"Concluso senza risultati" è uno stato a sé, non un successo: un job che riceve
dati e non ne produce ha quasi sempre un problema silenzioso a monte.

## `sentira_core.errorreport`

Notifica su Discord (webhook dedicato, separato da `notify`) i 500 inaspettati
delle route FastAPI, deduplicati: il primo colpo manda un messaggio, i
successivi nella stessa finestra aggiornano lo stesso messaggio con un
contatore invece di spammarne uno nuovo.

```python
from sentira_core.errorreport import crea_errorreport

report = crea_errorreport(tenant="giallo")
app.middleware("http")(report.middleware)
```

Le `HTTPException` (comprese quelle sollevate a mano) non arrivano qui: sono
controllo di flusso, non bug, e Starlette le gestisce prima che risalgano al
middleware. Solo le eccezioni non gestite notificano.

Variabili lette: `DISCORD_WEBHOOK_URL_ERRORI` (vuota = solo log, nessun
invio), `ERROR_REPORT_DRY_RUN=1` (logga sempre, non manda mai — utile in
test/CI).

Deduplica in memoria (dict), finestra di 15 minuti: persa al riavvio e non
condivisa fra worker multipli. Basta a non spammare Discord, non è uno
storico — quello è il lavoro di GlitchTip quando arriverà.

## `sentira_core.sqlite`

Motore SQLite in WAL configurato per FastAPI. Le tabelle no: quelle sono di ogni
prodotto.

```python
from sentira_core.sqlite import crea_motore, crea_sessione

engine = crea_motore()               # dentro DATA_DIR, default ./data
Session = crea_sessione(engine)
Base.metadata.create_all(engine)
allinea_schema(engine, Base)         # colonne e indici nuovi su un DB esistente
```

`allinea_schema` è tutta la migrazione senza Alembic: confronta il modello col
DB e aggiunge le colonne e gli indici mancanti. Il default scalare del modello
diventa il `DEFAULT` SQL (le righe vecchie non restano NULL); una colonna NOT
NULL senza default resta fuori con un warning, perché SQLite non la sa aggiungere.

`DATA_DIR` in produzione deve puntare al volume persistente (`/app/data` su
Coolify). Se punta altrove, ogni redeploy ricrea il container e **il database
sparisce**.

PRAGMA applicati: `journal_mode=WAL` (letture concorrenti durante una scrittura),
`synchronous=NORMAL`, `foreign_keys=ON` (SQLite non le applica di default, e il
silenzio è la parte pericolosa), `busy_timeout=5000`. Gli errori SQL non riportano
i valori dei parametri (`hide_parameters`): finirebbero nei log.

## `sentira_core.ai_usage`

Formula USD con input cached, registrazione non bloccante e wrapper
`chat.completions.create`, estratti da Mauro e Rossella. Nessuna dipendenza
OpenAI aggiunta: il client viene passato dal chiamante.

```python
from functools import partial
from sentira_core import ai_usage as condiviso
from . import db

PRICING = condiviso.PRICING

def _cost_usd(model, prompt_tokens, cached_tokens, completion_tokens, cache_write_tokens=0):
    tariffa = PRICING.get(model, (0.25, 0.025, 0.0, 2.00))
    return condiviso.cost_usd(tariffa, prompt_tokens, cached_tokens, completion_tokens, cache_write_tokens)

record = partial(condiviso.record, db=db, cost_usd=_cost_usd)
complete = partial(condiviso.complete, record=record)
```

`GET /api/usage/stats`, la route che legge `<ConsumoAI>`:
`app.include_router(condiviso.crea_router(db, PRICING), dependencies=protected)`
(`colonna_data="created_at"` se la colonna non si chiama `ts`).

`db` espone `get_session()` e il modello `AiUsage` dell'applicazione.
I binding `partial` passano le dipendenze senza configurazione globale del core.
Schema, timestamp, fallback tariffario, riepiloghi HTTP e conversione EUR
restano nel consumer. `PRICING` contiene solo le tariffe (input, cached,
cache writes, output) identiche nei due progetti; eventuali estensioni vanno
in una copia locale.

Il **modello di default** di tutti i prodotti è `ai_usage.MODELLO_DEFAULT`, e si
legge con `ai_usage.modello("OPENAI_MODEL_REASONING")` (o un'altra variabile):
cambiare modello a tutti è cambiare quella costante e spostare il pin.

**Risposte strutturate.** Due forme, ognuna con il suo binding `partial` come
`complete`:

```python
chiama_tool = partial(condiviso.chiama_tool, record=record)

args = chiama_tool(client, "extract", model=model, tool=_TOOL, messages=[...],
                   max_completion_tokens=3000)       # dict, o None se la tool non è stata chiamata
dati = condiviso.leggi_json(complete(client, "insights", model=model,
                            response_format={"type": "json_object"}, ...))
```

`chiama_tool` forza la tool e mette da sé `reasoning_effort="none"`: con i
modelli gpt-5.6/gpt-6 le function tool funzionano solo così, e ometterlo dà un
400 a ogni chiamata (è successo due volte, in due app). Se un modello futuro
rifiuta il parametro, riprova una volta senza. Un JSON malformato o troncato
solleva `ValueError`, come `leggi_json` quando la risposta non contiene un
oggetto. Budget, effort delle altre chiamate e prompt restano nell'app.

## `sentira_core.posta`

Le email preparate dal sistema che partono solo con il sì di una persona. Stessi stati
(`da_approvare`, `rimandata`, `inviata`, `scartata`, `errore`), stesse route e stessa
pagina in ogni app; tabelle, regole e invio restano nell'app.

```python
from sentira_core.posta import Voce, crea_posta

posta = crea_posta(elenco=_elenco, conta=_conta, leggi=_leggi, modifica=_modifica,
                   approva=_approva, scarta=_scarta,
                   rimanda=_rimanda, ripristina=_ripristina,      # se l'app li ha
                   chi=require_ruolo("approvatore"))              # se l'app ha i ruoli
app.include_router(posta.router, dependencies=protected)          # /api/posta
```

Le firme delle funzioni sono in cima al modulo. Dicono di no con
`HTTPException(409, "il perché in italiano")`: quel testo arriva a schermo. Da sapere:

- Una decisione alla volta, con lo stato riletto prima di agire: un doppio clic invia una
  volta sola, la seconda richiesta prende 409. È un lock di processo: un solo worker. Chi
  trova un invio in corso aspetta al massimo 10 secondi, poi 409.
- `approva` riesce solo se dopo la voce risulta `inviata`; altrimenti è un 409, col testo
  di `voce.errore`. Una `inviata` con `errore` è partita, ma non a tutti. L'app non sollevi
  502 o 504: Cloudflare ne sostituisce il testo.
- `voce.errore` e i `detail` si leggono a schermo: scritti dall'app, mai il testo grezzo di
  SMTP o Resend.
- Si salva e parte solo ciò che la persona ha letto. La pagina manda `campi` (il testo a
  schermo) e `letto` (l'email da cui è partita, avviso compreso): se intanto un'altra scheda
  o un job ha cambiato un campo qualsiasi, o c'è un avviso nuovo, è un 409 e `modifica` e
  `approva` non vengono chiamate. Senza `letto` (una chiamata senza la pagina) i campi non
  si confrontano, ma una voce con `avviso` non parte.
- Le bozze stiano entro i limiti di `Campi` (oggetto 500 caratteri, indirizzi 2000, testo
  100.000): oltre, non si approvano. Un a capo nell'oggetto o in un indirizzo diventa uno spazio.
- In massa una voce con `avviso` non parte: va aperta e letta.
- `azioni` di una voce la decide il core dallo stato; l'app la scrive solo se per lei è
  diverso (`azioni=[]`: niente bottoni).
- `cerca` conviene guardi anche `etichetta`: è il modo di filtrare per tipo o priorità.
- `id` sta nell'URL: niente `/`. Un `id` che non esiste, anche malformato, è `None` da `leggi`.

## `sentira_core.web`

Serve l'export statico di Next.js dalla stessa app FastAPI, da montare **per
ultimo** (è un catch-all):

```python
from sentira_core.web import monta_frontend
monta_frontend(app)                  # STATIC_DIR, default ./static
```

`/x` cerca `x`, `x.html`, `x/index.html`, poi `404.html`. Una `/api/...` che non
esiste risponde 404 JSON. Ogni percorso deve restare dentro la cartella: senza
quel controllo `/%2e%2e/data/app.db` scaricava il database.

`proteggi(app)`, subito dopo `FastAPI(...)`, mette su ogni risposta gli header
di sicurezza (CSP, HSTS, nosniff, niente iframe, COOP, `no-store` sulle `/api`)
e rifiuta le scritture che un browser dichiara partite da un'altra origine
(`Sec-Fetch-Site`): SameSite=Lax del cookie non ferma gli altri `*.sentira.tech`.
Un corpo oltre 6 MB riceve 413 prima del login; chi accetta file più grandi passa
`proteggi(app, max_byte=…)`.

## `sentira_core.scheduler`

Un solo scheduler APScheduler per processo, sul fuso di Roma, spento con
`DISABLE_SCHEDULER=1`. L'app registra i job, il resto è qui:

```python
from sentira_core import scheduler

def _registra(s):
    s.add_job(scheduler.protetto("scrape", scrape.run), CronTrigger(hour=6), id="scrape")

scheduler.avvia(_registra, report=report)   # nel lifespan; report = crea_errorreport(...)
scheduler.ferma()
scheduler.prossime("automation-")           # {id: prossima esecuzione ISO}
```

`protetto(nome, fn)`: una sola esecuzione alla volta per nome, eccezione
loggata e mandata a errorreport, mai propagata allo scheduler.

## `sentira_core.tempo` e `sentira_core.env`

`tempo.oggi_roma()` è il giorno di Roma (il container gira in UTC: `date.today()`
cambiava giorno alle 2 di notte), `tempo.adesso_utc()` l'istante da scrivere
nelle colonne `DateTime`.

`env.valore/flag/intero(nome, default)` leggono una variabile togliendo il
commento in coda e le virgolette dei `.env` scritti a mano (`ORA=8  # ora`
faceva crashare `int()` all'avvio); il vuoto vale come assente.
`env.configura_logging()` usa `LOG_LEVEL`. Non per i segreti.

## `sentira_core.serie`

Il calendario delle dashboard, con i periodi vuoti a zero:

```python
from sentira_core import serie
serie.periodi(da, a, "settimana")            # [lunedì, lunedì, …], vuoti compresi
serie.per_periodo(date_, da, a, "mese")     # {primo del mese: n}, in ordine
serie.inizio(d, "settimana")                 # il lunedì di d
serie.conta(valori, top=8)                   # [{"nome", "n"}], la forma di chat.grafico
```

Passi: `giorno`, `settimana` (dal lunedì), `mese` (dal primo). Accetta `date` e
`datetime`. Query, etichette e forma dei punti restano nell'app.

## `sentira_core.rete`

Per scaricare da un URL che arriva da fuori (un banner, una landing, un link in
una email):

```python
from sentira_core import rete
p = rete.scarica(url, timeout=15, max_byte=5_000_000)   # p.url, p.tipo, p.contenuto, p.testo
rete.controlla(url)                                     # gli IP, ValueError se non è pubblico
with rete.crea_client(timeout=15) as client: ...        # un httpx.Client con lo stesso controllo
```

Ogni redirect è controllato **prima** di partire: un link verso
`169.254.169.254`, `127.0.0.1` o la rete dei container solleva `ValueError`
(SSRF), e così ogni porta diversa da 80 e 443 (`rete.PORTE`). La connessione va
all'IP controllato, quindi un DNS che cambia risposta nel
frattempo (rebinding) non serve; vale per `scarica` e `crea_client`, non per chi usa
solo `controlla` e poi si connette per conto suo (un browser). Il corpo di `scarica`
si ferma a `max_byte`. Errori di rete e 4xx/5xx sono
`httpx.HTTPError`. Ridurre l'HTML a testo resta nell'app (BeautifulSoup non è
una dipendenza del core).

## `sentira_core.testing`

Per `tests/conftest.py` delle app: `isola_ambiente(prefisso, segreti=…, valori=…)`
prima di importare l'app (DATA_DIR temporanea, scheduler spento, segreti tolti,
`.env` locale ignorato), `db_in_memoria(modulo_db, dopo=seed)` come fixture,
`finto_openai(monkeypatch, risposte)` + `chunk`/`chiamata`/`eventi_sse` per la chat.

## `sentira_core.chat`

La chat sui dati del cliente, uguale in ogni prodotto: agent loop OpenAI in
streaming SSE, validazione dei tool contro il loro schema, confine dei dati non
fidati, grafici costruiti dal database, storico, sessioni, consumo AI, e le regole
del prompt che valgono per tutti (sicurezza, verità dei numeri, formato, grafici,
domande di follow-up). L'applicazione porta **solo** i suoi strumenti e la parte
di prompt che parla del suo lavoro.

```python
from sentira_core import chat
from . import ai_usage, db

motore = chat.crea_chat(
    db=db, record=ai_usage.record,
    prompt=chat.prompt_sistema(
        identita="Ti chiami Sentira AI. Lavori per …", ambito="sul lavoro di …: …",
        rifiuto="Posso aiutarti solo su …", azioni="get_x consulta il DB; …",
        fonti="## Fonti\n- …: tool get_x.", dominio="## Regole di business\n- …"),
    strumenti=[chat.Strumento("get_x", "Cosa restituisce…", esegui=_get_x,
                              parametri={"testo": {"type": "string"}},
                              etichetta="Cerco nelle x…")],
    grafici={"x_per_mese": "X al mese"}, costruisci_grafico=_grafico,
    suggerimenti=["Quante x questo mese?"], titolo="Interroga …", descrizione="…")
app.include_router(motore.router, dependencies=protected)
```

Nel `db.py` dell'app: `ChatSession, ChatMessage = chat.modelli(Base)`, le due
tabelle sono le stesse ovunque. `esegui(args)` restituisce testo o un oggetto
JSON; `chat.grafico(titolo, dati, forma=…, serie=…, nota=…)` costruisce la
specifica che il frontend disegna. I numeri dei grafici li sceglie il database,
il modello sceglie solo **quale** grafico: un blocco grafico scritto dal modello
viene tolto dalla risposta.

Route: `POST /api/chat` (SSE), `GET /api/chat/config` (titolo, descrizione,
domande d'esempio), `GET|DELETE /api/chat/sessions`,
`GET|PATCH|DELETE /api/chat/sessions/{id}`. `motore.turno(messaggio)` fa girare
un turno senza HTTP (lo usa il confronto modelli). Il modello è
`OPENAI_MODEL_REASONING` (default `gpt-6-luna`) se l'app non passa `modello=`.

### La pagina (`web/chat`)

Stesso tag, lato frontend: la pagina completa (sessioni, conversazione, grafici)
come sorgente TSX, senza niente di specifico del cliente: i testi arrivano da
`/api/chat/config`.

```tsx
import { Chat } from "sentira-core/chat";
<Chat chiaveSessione="nomeprodotto_session_id" />
```

L'app la prepara come ogni altro pezzo di `web/` (sotto, «Frontend condiviso»).
Dipendenze in più per la chat: `react-markdown`, `remark-gfm`, `remark-breaks`.
Le risposte usano `.prosa` di `stili.css`: è la classe per ogni testo markdown, anche
nelle app (`<div className="prosa text-sm">`). Le classi `prose` non esistono.

### Cambiare la chat in tutti i prodotti

1. Modifica qui (motore o `prompt_sistema` in Python, `web/chat` per la pagina),
   test con `.venv/bin/python -m pytest tests/ -q`.
2. Nuovo tag (`v9`, …) e versione in `pyproject.toml`, `package.json`, `__init__.py`.
3. In ogni app: il tag in `requirements.txt` e
   `npm install https://github.com/SentiraAI/sentira-core/archive/refs/tags/v9.tar.gz`
   in `frontend/`, poi test, build e deploy come sempre.

Le regole di business di un cliente restano nel suo `src/chat.py` (o nei file
`prompts/` di Lead Hunter): qui va solo ciò che vale per tutti.

## Frontend condiviso (`web/`)

Lo stile di ogni prodotto, e perché è così, sta in [DESIGN.md](DESIGN.md): si legge
prima di disegnare una pagina.

Ciò che è uguale nei frontend Next.js dei prodotti, come sorgente TSX che l'app
compila: il guscio delle pagine protette, il login, il tema, i componenti. Nell'app
restano le pagine, le voci di menu, il logo, i contatori del menu e, se il cliente ne
ha uno, l'accento del brand. Così ogni prodotto ha la stessa forma, e una modifica al
guscio si fa una volta qui.

| Export | Cosa |
|---|---|
| `sentira-core/api` | `createClient()`, `request()`, `getJson<T>()`, `postJson<T>()`, `useApi<T>(url)`, `ApiError`, `messaggio(e, fallback)`, `leggiSSE(res)`. 401 → `/login`, `detail` di FastAPI (anche la lista di Pydantic) come testo, pagine HTML e rete assente come messaggio leggibile |
| `sentira-core/formato` | `parseUtc` (il backend manda UTC senza offset), `dataRelativa`, `data(iso, stile)` (`breve`, `numerica`, `media`, `mediaOra`), `numero`, `euro`, `plurale`. Solo `Intl` |
| `sentira-core/motion` | `FadeIn`, `StaggerList`, `AnimatedNumber` (in formato italiano), `PageTransition` |
| `sentira-core/ui` | `cn`, `useIsMobile`, `EmptyState`, `ErrorState`, `LoadingState`, `KpiCard`, `Conferma` (al posto di `window.confirm`), `ChartTooltip`, `coloreSerie(i)`. Accanto, un file ciascuno, i componenti shadcn (`web/ui/button.tsx`…) |
| `sentira-core/auth` | `AuthGuard` (sblocca solo con `autenticato: true`; se il server non risponde, «Riprova»), `esci()` |
| `sentira-core/layout` | `Guscio` (login verificato, menu laterale a gruppi, testata, barra mobile), `type Conteggio`, `Intestazione` (`titolo`, `descrizione`, `azioni`: l'unico `h1` di ogni pagina), `Providers`, `Login`, `ErrorPage`, `NotFound`, `type NavItem`, `voceAttiva`, `useConteggio<T>(path)`, `aggiornaConteggi()` (dopo un'azione: i numeri del menu si rileggono subito), `useNonSalvato(sporco)` → `{ prova, conferma }`: con del testo non salvato chiede prima di chiudere la scheda, seguire un link dell'app o cambiare voce (`prova(() => apri(voce))`); `sporco` può essere una funzione |
| `sentira-core/chat` | la pagina chat (sopra) |
| `sentira-core/consumo` | `<ConsumoAI etichette intestazione className>`: spesa AI in € (mese, storico 6/12/24 mesi, per funzione, totali). Legge `GET /api/usage/stats`, che l'app serve con `sentira_core.ai_usage.usage_stats(db, PRICING, mesi=…, colonna_data=…)`; cambio `AI_USD_TO_EUR` (default 0.86) |
| `sentira-core/tutorial` | per le demo: `<TestataDemo passi chiave ripristino>` nella prop `testata` del `Guscio` (avviso, tutorial che si propone la prima volta, ripristino con `POST /api/demo/ripristina`) e `<Tutorial>` da solo. Un `Passo` illumina un elemento (`dove`) e con `fatto` aspetta che l'utente lo faccia davvero. Lo sfondo del tutorial sta sopra i dialog: ciò che si illumina va in pagina, non in un `Dialog` |
| `sentira-core/elenco` | `<Elenco righe testo unita schede filtri perPagina>`: per ogni elenco lungo. Schede col contatore, ricerca (tutte le parole, senza accenti), filtri a menu, pagine da 25, stato vuoto con «Azzera». Le righe le disegna l'app: `children` riceve quelle della pagina. `type Filtro` = `{ nome, voci, vale }`. Filtra nel browser: fino a qualche migliaio di righe. Con `nellIndirizzo` ricerca, scheda e pagina stanno nell'URL (`?cerca=&scheda=&pagina=`) e si ritrovano tornando indietro |
| `sentira-core/posta` | `<Posta titolo descrizione extra editor schede>`: la pagina delle email da approvare, servita da `sentira_core.posta`. `extra(voce, ricarica, salva)` aggiunge un blocco dell'app nel dettaglio (`salva()` salva prima ciò che è a schermo, es. per un invio di prova), `editor({ valore, onCambia, voce })` sta al posto del campo di testo e disegna anche le voci in sola lettura, `schede` sono schede in più. `?id=` apre una voce. Un link dell'app con modifiche non salvate chiede conferma. `avvisoInvio` sostituisce «Parte subito e non si può annullare.» nella conferma (es. dove l'invio è simulato). `<PostaInBreve quante href titolo>` per la home, `useConteggioPosta()` per il menu |
| `sentira-core/stili.css` | `@theme inline` (token → utility, comprese sidebar e grafici), `tw-animate-css`, `dark:` legato al tema dell'app (`data-theme`) e non a quello del computer, `@layer base`, `.prosa`, il tema Sentira di default (rame su grafite, scuro e chiaro). I contrasti li misura `tests/test_stile.py` |

Nell'app, una volta:

- `next.config.ts`: `transpilePackages: ["sentira-core"]`.
- `globals.css`: `@import "tailwindcss";`, poi `@import "sentira-core/stili.css";` e
  `@source "../../node_modules/sentira-core/web";` (Tailwind non guarda in
  `node_modules`). Il tema c'è già; un cliente con un brand ridefinisce solo
  l'accento (`--primary`, `--primary-foreground`, `--ring`, `--chart-1…5`) in
  `:root` **e** in `[data-theme="light"]`.
- `tsconfig.json`, in `paths` prima di `"@/*"`:
  `"@/components/ui/*": ["./node_modules/sentira-core/web/ui/*"]`. Gli import
  `@/components/ui/button` restano com'erano e arrivano qui; `src/components/ui/`
  non esiste più. Funziona con il build di Next 16 (Turbopack).
- Dipendenze: le `peerDependencies` di `package.json`.

Le pagine di contorno diventano poche righe, uguali in ogni app (lo scheletro di
`infra/templates/app/frontend` le ha già):

```tsx
// app/error.tsx
"use client";
import { ErrorPage } from "sentira-core/layout";
export default ErrorPage;

// app/login/page.tsx
<Login logo={<Logo size={48} className="mx-auto mb-4" />} titolo="Lead Hunter"
  sottotitolo="Accedi alla tua inbox lead" />

// app/(protected)/layout.tsx — le pagine protette stanno tutte in app/(protected)/
<Guscio nome="Lead Hunter" logo={<Logo size={32} />} voci={NAV_ITEMS}
  useConteggi={useConteggiMenu}>{children}</Guscio>

// lib/nav.ts — il menu, e i contatori accanto alle voci
export const NAV_ITEMS: NavItem[] = [
  { title: "Inbox", short: "Inbox", url: "/inbox", icon: Inbox, principale: true },
  // `gruppo`: il titolo sotto cui sta nel menu; `etichetta`: una parola accanto alla voce
  { title: "Statistiche", short: "Stat.", url: "/statistiche", icon: BarChart3, gruppo: "Andamento", etichetta: "Anteprima" },
];
export function useConteggiMenu(): Record<string, Conteggio> {
  const c = useConteggio<Record<string, number>>("/api/inbox/counts");
  return { "/inbox": c?.draft ?? 0 };   // { n, tono: "info" }: informativo, non da fare
}
```

`useConteggi` è un hook: il Guscio lo chiama dentro il login verificato, quindi
nessuna richiesta parte da chi non è entrato. `testata` aggiunge un elemento in
testata (un'etichetta «Demo», un'azione globale). La testata non ripete il titolo: lo
scrive ogni pagina con `<Intestazione titolo="Inbox" azioni={…} />`.

Dentro `web/`: import relativi (niente `@/`, che è dell'app), `"use client"` in
cima ai file con hook. Un componente shadcn nuovo si aggiunge in `web/ui/`, con
`./utils` al posto di `@/lib/utils`. Le varianti `data-horizontal:` delle versioni
più recenti di shadcn vanno verificate su `@base-ui/react` 1.6 prima di adottarle.
Arriva alle app con lo stesso giro della chat: nuovo tag, `npm install` del tarball.

## Sviluppo

```bash
python3 -m venv .venv && .venv/bin/pip install -e . pytest
.venv/bin/python -m pytest tests/ -q
node --test tests/*.test.ts
```

I test non toccano mai la rete: `httpx` viene sostituito. Mandare una email vera
da una suite di test significa, prima o poi, mandarla a un cliente.

## Versioni

I progetti puntano a un tarball di tag (`v9`), mai a `main`: una modifica qui non deve
arrivare in produzione su tutti i clienti nello stesso istante.

La numerazione dei tag di distribuzione è distinta dalla versione Python:
`v4` corrisponde a `1.2.0`, `v5` a `1.3.0`, `v7` a `1.4.0` (chat), `v8` a `1.5.0`
(piattaforma: web, scheduler, tempo, env, testing, allinea_schema; frontend condiviso), `v9` a `1.6.0`
(risposte strutturate dell'AI, serie, rete), `v10` a `1.7.0` (sicurezza: `proteggi`,
template email in sandbox, HTML grezzo neutralizzato, limite globale ai login,
algoritmo JWT fisso, niente URL con segreti nei log, niente menzioni Discord), `v11` a `1.8.0`
(consumo AI in euro: `ai_usage.usage_stats` e `<ConsumoAI>` di `sentira-core/consumo`), `v12` a `1.8.1`
(il grafico mensile di `<ConsumoAI>` mostrava le barre a 3 px: corretto; usare `v12`, non `v11`), `v13` a `1.8.2`
(etichette delle funzioni per intero, barra più corta), `v14` a `1.9.0` (il `Guscio` delle
pagine protette, il tema Sentira e le decorazioni in `stili.css`, lo sfondo del `Login`:
le app tolgono `AppSidebar`, `CockpitHeader`, `ParticlesCanvas` e i token copiati;
`titoloSezione` diventa `voceAttiva`, `MobileBottomNav` e `ThemeToggle` non si esportano più), `v15` a `1.10.0`
(`sentira-core/tutorial`: il giro guidato delle demo, nato in DDS Desk, con i passi «tocca a te»), `v16` a `1.11.0`
(`sentira-core/elenco`: ricerca, filtri e pagine per gli elenchi lunghi), `v17` a `1.11.1`
(`AuthGuard`: al login va solo chi il server dice fuori; rete giù o ricaricamento mostrano «Riprova»), `v18` a `1.11.2`
(`rete.scarica`: il tetto vale sul corpo decompresso, le codifiche in fila si rifiutano), `v19` a `1.12.0`
(sicurezza: `rete` si connette all'IP verificato e c'è `rete.crea_client`; `rete` ammette solo le porte 80 e 443
(prima il server poteva contattare se stesso su porte chiuse dal firewall); la firma del cookie dipende
sempre da `SESSION_SECRET` e password; in produzione senza password 503; `proteggi` rifiuta i corpi oltre
6 MB; niente dati personali negli errori SQL e di `leggi_json`. **Al rilascio tutte le sessioni aperte
cadono una volta**: si rientra con la stessa password. In `web/` cambia solo il `Login`: «Password errata»
esce solo sul 401, gli altri errori dicono cosa succede), `v20` a `1.13.0`
(design più semplice, regole in [DESIGN.md](DESIGN.md): via le decorazioni e la prop `sfondo` del `Login`,
`Intestazione` in ogni pagina, menu a gruppi, `.prosa` al posto di `prose`, toast nel tema dell'app;
`sentira_core.posta` e `sentira-core/posta`, le email da approvare; `ai_usage.crea_router`).
Confronto, criteri di ammissione e passaggi di aggiornamento:
[migrazione v5](docs/migrazione-v5.md).

## Licenza

MIT.
