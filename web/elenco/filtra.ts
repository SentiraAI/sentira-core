/* La logica di <Elenco>, senza React: si prova con `node --test tests/elenco.test.ts`. */

export interface Filtro<T> {
  /** Etichetta del menu quando non filtra: "Tipo cliente". */
  nome: string;
  /** Le scelte: { azienda: "Azienda", … }. */
  voci: Record<string, string>;
  vale: (riga: T, scelta: string) => boolean;
}

/** Senza accenti e maiuscole: "Citroën" si trova scrivendo "citroen". */
const semplice = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Le righe che contengono tutte le parole cercate e passano ogni filtro scelto. */
export function filtra<T>(
  righe: T[], cerca: string, testo: (riga: T) => (string | null | undefined)[],
  filtri: Filtro<T>[] = [], scelte: Record<string, string> = {},
): T[] {
  const parole = semplice(cerca).split(/\s+/).filter(Boolean);
  const attivi = filtri.filter((f) => scelte[f.nome]);
  return righe.filter((r) => {
    if (!attivi.every((f) => f.vale(r, scelte[f.nome]))) return false;
    if (!parole.length) return true;
    const t = semplice(testo(r).filter(Boolean).join(" "));
    return parole.every((p) => t.includes(p));
  });
}

/** Ricerca, scheda e pagina scritte nell'indirizzo. Ciò che non è valido vale come assente. */
export function dallIndirizzo(search: string, schede: string[]) {
  const p = new URLSearchParams(search);
  const scheda = p.get("scheda") ?? "";
  const pagina = p.get("pagina") ?? "";
  return {
    cerca: p.get("cerca") ?? "",
    scheda: schede.includes(scheda) ? scheda : "",
    n: /^[1-9]\d{0,5}$/.test(pagina) ? Number(pagina) - 1 : 0,
  };
}

/** `search` con ricerca, scheda e pagina (n da 0) aggiornate; gli altri parametri restano. */
export function nellIndirizzo(search: string, s: { cerca: string; scheda: string; n: number }): string {
  const p = new URLSearchParams(search);
  const valori = { cerca: s.cerca.trim(), scheda: s.scheda, pagina: s.n > 0 ? String(s.n + 1) : "" };
  for (const [nome, valore] of Object.entries(valori)) {
    if (valore) p.set(nome, valore);
    else p.delete(nome);
  }
  return p.size ? `?${p}` : "";
}

/** La pagina `n` (da 0). Se le righe calano e la pagina non c'è più, vale l'ultima. */
export function impagina<T>(righe: T[], n: number, perPagina: number) {
  const pagine = Math.max(1, Math.ceil(righe.length / perPagina));
  const pagina = Math.min(n, pagine - 1);
  const da = pagina * perPagina;
  return { pagina, pagine, da, visibili: righe.slice(da, da + perPagina) };
}
