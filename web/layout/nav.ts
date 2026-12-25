import type { LucideIcon } from "lucide-react";

/** Una voce del menu. L'elenco sta nell'app (lib/nav.ts), una volta sola: lo leggono
 *  il menu laterale e la barra in basso su mobile. */
export interface NavItem {
  /** nel menu laterale */
  title: string;
  /** etichetta breve per la barra in basso su mobile */
  short: string;
  url: string;
  icon: LucideIcon;
  /** nella barra in basso su mobile; le altre voci stanno dietro "Altro" */
  principale?: boolean;
  /** il titolo sotto cui sta nel menu laterale, es. «Archivio»; senza, sta in cima */
  gruppo?: string;
  /** una parola accanto alla voce, es. «Anteprima» */
  etichetta?: string;
}

/** Le voci divise per gruppo: prima quelle senza, poi i gruppi nell'ordine in cui
 *  compaiono. Le voci di uno stesso gruppo possono anche non essere vicine. */
export function perGruppo<T extends Pick<NavItem, "gruppo">>(voci: T[]): { gruppo?: string; voci: T[] }[] {
  const nomi = new Set(voci.map((v) => v.gruppo || undefined));
  nomi.delete(undefined);
  return [undefined, ...nomi]
    .map((gruppo) => ({ gruppo, voci: voci.filter((v) => (v.gruppo || undefined) === gruppo) }))
    .filter((g) => g.voci.length > 0);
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

/** La voce del menu della pagina aperta: quella con l'url uguale, altrimenti quella
 *  di cui la pagina è una sotto-pagina (`/aziende/detail` sta sotto `/aziende`).
 *  La usano il menu e la barra mobile: la stessa voce accesa ovunque. */
export function voceAttiva(items: NavItem[], pathname: string | null): NavItem | undefined {
  if (!pathname) return undefined;
  return (
    items.find((i) => i.url === pathname) ??
    items.find((i) => i.url !== "/" && pathname.startsWith(`${i.url}/`))
  );
}
