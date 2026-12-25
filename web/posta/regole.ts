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

/** Solo ciò che è stato davvero cambiato: riscrivere il testo di prima non è una modifica. */
export function daSalvare(voce: Voce, campi: Campi): Campi {
  return Object.fromEntries(
    voce.modificabili.filter((c) => campi[c] !== undefined && campi[c] !== (voce[c] ?? "")).map((c) => [c, campi[c]]),
  );
}

/** Tutti i campi modificabili come si leggono a schermo: è ciò che si approva. */
export function aSchermo(voce: Voce, campi: Campi): Campi {
  return Object.fromEntries(voce.modificabili.map((c) => [c, campi[c] ?? voce[c] ?? ""]));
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

/** I nomi da leggere prima di confermare: i primi cinque e quanti altri. */
export function nomi(voci: Voce[]): string {
  const primi = voci.slice(0, 5).map((v) => v.destinatario).join(", ");
  const altri = voci.length - 5;
  return altri > 0 ? `${primi} e ${altri === 1 ? "un altro" : `altri ${altri}`}` : primi;
}
