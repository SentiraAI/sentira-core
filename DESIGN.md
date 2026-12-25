# Lo stile dei prodotti Sentira

Si legge prima di disegnare una pagina, in ogni app. I valori stanno in `web/stili.css`;
qui c'è come si usano e perché.

**Riga di lettura**: strumento di lavoro per piccoli studi e aziende, non tecnici.
`ENERGY 1 / RHYTHM 1 / MOTION 1`. Identità: rame su grafite, titoli nel font display,
una sola azione evidente per schermata.

## Personalità

Un programma che lo studio usa da due anni, non la presentazione di un prodotto. Sobrio,
chiaro, tranquillo. Se una schermata sembra voler vendere l'AI, è sbagliata.

## Colori

| Token | Dove |
|---|---|
| `primary` (rame, o il brand del cliente) | azione principale, voce attiva, fuoco, link. Nient'altro |
| `success`, `warning`, `destructive` | solo quando significano qualcosa, e sempre con una parola accanto |
| `muted-foreground` | testo secondario. Mai schiarito con un'opacità (`/70`): scende sotto soglia |
| `border` | separa le superfici |
| `input` | bordo di un campo: deve vedersi, 3:1 |
| `chart-1…5` | dati nei grafici |

- Scuro di default, chiaro con `[data-theme="light"]`. `dark:` segue il tema dell'app, non
  quello del computer.
- Nessun colore scritto a mano in un componente: sempre un token.
- Testo 4,5:1, campi e fuoco 3:1, in entrambi i temi. Lo misura `tests/test_stile.py`.
  Un'app con un brand suo misura il suo accento.
- Raggio `0.625rem`. Bordi di 1 px. Ombra solo a ciò che sta davvero sopra la pagina:
  menu a tendina, dialog, pannelli.

## Caratteri

- **Font display** (`.font-display`): il titolo della pagina e il nome nel login. Basta.
- **Font del testo**: tutto il resto, numeri grandi compresi.
- `.metric` e `.font-instrument`: cifre larghe uguali, per numeri che cambiano o in colonna.
- Il monospazio è per il codice.
- Niente sotto i 12 px. Niente maiuscolo spaziato: un'etichetta si scrive come una frase.
- Il testo markdown sta dentro `.prosa`.

## La pagina

- `<Intestazione>` in cima: l'unico `h1`, una riga che dice a cosa serve, le azioni.
- Un solo bottone `default` per schermata; gli altri sono `outline` o `ghost`.
- **La home: prima il lavoro da fare, poi i numeri.** In cima ciò che aspetta una
  decisione, con il bottone per farla. Un numero sta in home solo se cambia cosa si fa oggi.
- Una card raggruppa cose che vanno insieme. Mai una card dentro una card.
- Sotto i 768 px si impila; una tabella larga scorre da sola, la pagina mai.
- Al dito ogni controllo è di almeno 44 px (`pointer-coarse:`, già nei componenti);
  col mouse resta la densità normale.

## Il menu

- Le pagine di ogni giorno in cima, senza gruppo. Le altre in gruppi (`gruppo`) con un nome
  semplice: «Archivio», «Andamento», «Impostazioni».
- La voce attiva ha una barra e uno sfondo, anche a menu chiuso e su mobile: il colore da
  solo non basta.
- Il numero accanto a una voce è lavoro da fare. Se è solo un'informazione, `tono: "info"`.
- `etichetta` dice uno stato vero («Anteprima»), non fa pubblicità («Nuovo!»).

## I tre stati

Ogni sezione che carica dati li ha tutti, da `sentira-core/ui`:

- `LoadingState`: alto quanto il contenuto vero, così la pagina non salta.
- `EmptyState`: dice perché è vuoto e cosa fare. Mai una tabella vuota: sembra rotta.
- `ErrorState`: cosa non ha funzionato e «Riprova», nella sua sezione. Il resto della
  pagina continua a funzionare. Niente codici né testi in inglese.

## Movimento

- 150–300 ms, `ease-out`. Serve a far capire cosa è cambiato, non a decorare.
- Con «riduci movimento» acceso non si muove niente.
- Card in fila: 30–50 ms fra una e l'altra, al massimo dieci.
- Non si animano numeri che si aggiornano, tabelle lunghe, niente che faccia aspettare.
- Niente va avanti all'infinito, tranne l'indicatore di un'attesa vera.

## Le parole

Chi legge non è tecnico e ha altro da fare.

- Frasi corte, parole di tutti i giorni, niente superlativi, niente emoji.
- Un bottone dice cosa succede: «Approva e invia», non «Conferma».
- Un errore dice cosa è successo e cosa fare.
- Il sistema prepara, la persona decide: «Bozza pronta», non «Ho risposto io».
- Niente trattino lungo nelle frasi. «—» da solo resta il segno di un valore che manca.

## Cosa non si usa, e perché

| | |
|---|---|
| Grana, particelle, vetro, bagliori, griglie di sfondo | non dicono niente e abbassano il contrasto |
| LED, tacche agli angoli, monospazio maiuscolo | fanno sembrare tecnico uno strumento per chi tecnico non è |
| Filo colorato in cima alle card, barra a sinistra delle righe | il colore vale solo se indica qualcosa: la voce attiva |
| Card che si alzano o si ingrandiscono al passaggio | promettono un clic che spesso non c'è |
| Orologio, data, «Online» in testata | li dà già il computer |
| Icone di robot, stelline, cervelli | parlano dell'AI, non del lavoro |
