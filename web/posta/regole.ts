/* La logica di <Posta>, senza React: si prova con `node --test tests/posta.test.ts`. */

export type Stato = "da_approvare" | "rimandata" | "inviata" | "scartata" | "errore";
export type Campo = "oggetto" | "corpo" | "email" | "cc";
export type Azione = "approva" | "scarta" | "rimanda" | "ripristina";
export type Campi = Partial<Record<Campo, string>>;

/** Una email, come la manda `sentira_core.posta.Voce`. */
export interface Voce {
  id: string;
  stato: Stato;
  destinatario: string;
  email: string | null;
  cc: string | null;
  oggetto: string;
  corpo: string;
  creata_il: string | null;
  inviata_il: string | null;
  rimandata_al: string | null;
  avviso: string | null;
  errore: string | null;
  etichetta: string | null;
  dettagli: { nome: string; valore: string; url: string | null }[];
  allegati: string[];
  modificabili: Campo[];
  /** Cosa si può fare adesso: lo decide il server. */
  azioni: Azione[];
  extra: Record<string, unknown>;
}

/** Ciò che si sta scrivendo su questa email. Dove non si può più modificare vale il testo vero. */
export function scritti(voce: Voce, modifiche: { id: string; campi: Campi } | null): Campi {
  if (modifiche?.id !== voce.id) return {};
  return Object.fromEntries(Object.entries(modifiche.campi).filter(([c]) => voce.modificabili.includes(c as Campo)));
}

/** Solo ciò che è stato davvero cambiato: riscrivere il testo di prima non è una modifica. */
export function daSalvare(voce: Voce, campi: Campi): Campi {
  return Object.fromEntries(
    voce.modificabili.filter((c) => campi[c] !== undefined && campi[c] !== (voce[c] ?? "")).map((c) => [c, campi[c]]),
  );
}

/** L'email come si legge a schermo, campi fissi compresi: è ciò che si approva, e il server
 *  non la fa partire se nel frattempo è cambiata. */
export function aSchermo(voce: Voce, campi: Campi): Required<Campi> {
  const testo = (c: Campo) => campi[c] ?? voce[c] ?? "";
  return { oggetto: testo("oggetto"), corpo: testo("corpo"), email: testo("email"), cc: testo("cc") };
}

/** Quella che prende il posto di `id` quando esce dall'elenco: la successiva, o la precedente. */
export function vicina(righe: Voce[], id: string): Voce | null {
  const i = righe.findIndex((r) => r.id === id);
  return i < 0 ? null : (righe[i + 1] ?? righe[i - 1] ?? null);
}

/** Le azioni possibili su tutte le voci scelte. */
export function azioniComuni(voci: Voce[]): Azione[] {
  return voci.length ? voci[0].azioni.filter((a) => voci.every((v) => v.azioni.includes(a))) : [];
}

/** Approvando, la risposta si è persa per strada: l'email può essere partita lo stesso.
 *  `null`: è arrivata, ma non si legge. */
export function esitoIgnoto(status: number | null): boolean {
  return status === null || [0, 500, 502, 504, 520, 524].includes(status);
}

/** Dove porta un link, se lascia questa pagina restando nell'app; null se non la lascia o se
 *  se ne occupa il browser (un altro sito, un file sotto /api). */
export function altraPagina(href: string, qui: string): string | null {
  const verso = new URL(href, qui);
  const ora = new URL(qui);
  if (verso.origin !== ora.origin || verso.pathname.startsWith("/api/")) return null;
  if (verso.pathname === ora.pathname && verso.search === ora.search) return null;
  return verso.pathname + verso.search + verso.hash;
}

/** I destinatari da leggere prima di confermare, uno per riga: i primi cinque e quanti altri. */
export function destinatari(voci: Pick<Voce, "destinatario" | "email">[], conIndirizzo = false): string[] {
  const righe = voci.slice(0, 5).map((v) => (conIndirizzo && v.email ? `${v.destinatario} <${v.email}>` : v.destinatario));
  const altri = voci.length - 5;
  return altri > 0 ? [...righe, altri === 1 ? "e un altro" : `e altri ${altri}`] : righe;
}
