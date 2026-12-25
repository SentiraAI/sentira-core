import type { ReactNode } from "react";

/** La testa di una pagina: il suo unico `h1`, una riga che dice a cosa serve e le
 *  azioni a destra (sotto, su mobile). Lo spazio sotto lo dà la pagina (`space-y-6`). */
export function Intestazione({ titolo, descrizione, azioni }: {
  titolo: string;
  descrizione?: ReactNode;
  /** i bottoni della pagina: uno solo `default`, gli altri `outline` */
  azioni?: ReactNode;
}) {
  return (
    <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0">
        <h1 className="font-display text-3xl leading-none">{titolo}</h1>
        {descrizione && <div className="mt-1.5 text-sm text-muted-foreground">{descrizione}</div>}
      </div>
      {azioni && <div className="flex shrink-0 flex-wrap items-center gap-2">{azioni}</div>}
    </header>
  );
}
