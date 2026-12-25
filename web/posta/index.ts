/* Le email da approvare: la pagina, il riassunto per la home e il numero per il menu.
   Il server è `sentira_core.posta.crea_posta`. */
import { useConteggio } from "../layout/useConteggio";

export { Posta, type PostaProps } from "./Posta";
export { PostaInBreve } from "./PostaInBreve";
export type { Editor } from "./Dettaglio";
export type { Azione, Campo, Stato, Voce } from "./regole";

/** Quante email aspettano, per il contatore del menu. */
export function useConteggioPosta(): number {
  return useConteggio<{ da_approvare: number }>("/api/posta/conteggi")?.da_approvare ?? 0;
}
