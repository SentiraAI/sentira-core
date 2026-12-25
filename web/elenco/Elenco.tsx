"use client";

import { Suspense, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { ChevronLeft, ChevronRight, Search, X } from "lucide-react";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select";
import { EmptyState } from "../ui/stati";
import { cn } from "../ui/utils";
import { dallIndirizzo, filtra, impagina, nellIndirizzo as scriviIndirizzo, type Filtro } from "./filtra";

/** Avvisa quando cambiano i parametri dell'indirizzo. A parte, dentro il suo <Suspense>:
 *  useSearchParams fermerebbe l'export statico della pagina intera. */
function SegueIndirizzo({ onCambia }: { onCambia: () => void }) {
  const search = useSearchParams().toString();
  const avvisa = useRef(onCambia);
  useEffect(() => { avvisa.current = onCambia; });
  useEffect(() => avvisa.current(), [search]);
  return null;
}

/** Un elenco lungo che resta leggibile: schede col contatore, ricerca, filtri e pagine.
 *  Le righe le disegna l'app (`children` riceve quelle della pagina): lista, tabella o card. */
// ponytail: filtra nel browser su tutte le righe; oltre qualche migliaio, filtri e pagine lato server.
export function Elenco<T>({ righe, testo, unita, segnaposto = "Cerca", schede, filtri = [], perPagina = 25, nellIndirizzo = false, children }: {
  righe: T[];
  /** I testi in cui cercare. */
  testo: (riga: T) => (string | null | undefined)[];
  /** Singolare e plurale: ["cliente", "clienti"]. */
  unita: [uno: string, molti: string];
  segnaposto?: string;
  /** Una scheda per valore, più «Tutti»: `di` dice in quale sta la riga. */
  schede?: { voci: { id: string; label: string }[]; di: (riga: T) => string };
  filtri?: Filtro<T>[];
  perPagina?: number;
  /** Ricerca, scheda e pagina nell'indirizzo (`?cerca=&scheda=&pagina=`): tornando indietro
   *  da una riga si ritrova l'elenco com'era. Uno solo per pagina. */
  nellIndirizzo?: boolean;
  children: (righe: T[]) => ReactNode;
}) {
  const [cerca, setCerca] = useState("");
  const [scelte, setScelte] = useState<Record<string, string>>({});
  const [scheda, setScheda] = useState("");
  const [n, setN] = useState(0);
  const cima = useRef<HTMLDivElement>(null);
  const [letto, setLetto] = useState(false);
  // ricerca, scheda e pagina che l'elenco ha già letto o scritto nell'indirizzo
  const noti = useRef("");

  const trovate = filtra(righe, cerca, testo, filtri, scelte);
  const inScheda = schede && scheda ? trovate.filter((r) => schede.di(r) === scheda) : trovate;
  const { pagina, pagine, da, visibili } = impagina(inScheda, n, perPagina);
  // finché le righe non ci sono, la pagina scritta nell'indirizzo resta quella
  const nPagina = righe.length ? pagina : n;

  /** L'elenco com'è scritto nell'indirizzo, se non è già quello a schermo. */
  function leggi() {
    const s = dallIndirizzo(window.location.search, schede?.voci.map((v) => v.id) ?? []);
    const nuovi = scriviIndirizzo("", s);
    if (letto && nuovi === noti.current) return;
    noti.current = nuovi;
    setCerca(s.cerca);
    setScheda(s.scheda);
    setN(s.n);
    setScelte({});
    setLetto(true);
  }

  // Non nello stato iniziale: l'HTML statico non conosce l'indirizzo e il primo disegno deve
  // essere uguale. In un layout effect si aggiorna prima che si veda. Poi ci pensa <SegueIndirizzo>.
  useLayoutEffect(() => {
    if (nellIndirizzo) leggi();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!nellIndirizzo || !letto) return;
    const { pathname, search, hash } = window.location;
    const stato = { cerca, scheda, n: nPagina };
    noti.current = scriviIndirizzo("", stato);
    const nuovo = scriviIndirizzo(search, stato);
    if (nuovo !== search) window.history.replaceState(null, "", pathname + nuovo + hash);
  }, [nellIndirizzo, letto, cerca, scheda, nPagina]);

  const filtrato = !!cerca.trim() || Object.values(scelte).some(Boolean);

  const azzera = () => { setCerca(""); setScelte({}); setN(0); };
  const vai = (p: number) => { setN(p); cima.current?.scrollIntoView({ block: "start" }); };

  return (
    <div ref={cima} className="scroll-mt-16 space-y-3">
      {/* la stessa voce di menu, «Indietro»: l'indirizzo cambia e la pagina resta montata */}
      {nellIndirizzo && <Suspense><SegueIndirizzo onCambia={leggi} /></Suspense>}
      {schede && (
        <div className="flex gap-1 overflow-x-auto border-b" role="group" aria-label="Stato">
          {[{ id: "", label: "Tutti" }, ...schede.voci].map((s) => (
            <button key={s.id} type="button" aria-pressed={scheda === s.id}
              onClick={() => { setScheda(s.id); setN(0); }}
              className={cn(
                "flex shrink-0 items-center gap-1.5 border-b-2 border-transparent px-3 py-2 text-sm text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset pointer-coarse:min-h-11",
                scheda === s.id && "border-primary font-medium text-foreground")}>
              {s.label}
              <span className="rounded-full bg-muted px-1.5 text-xs tabular-nums">
                {s.id ? trovate.filter((r) => schede.di(r) === s.id).length : trovate.length}
              </span>
            </button>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-56 flex-1">
          <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input type="search" aria-label="Cerca" placeholder={segnaposto} className="pl-8"
            value={cerca} onChange={(e) => { setCerca(e.target.value); setN(0); }} />
        </div>
        {filtri.map((f) => (
          <Select key={f.nome} value={scelte[f.nome] ?? ""}
            onValueChange={(v) => { setScelte((s) => ({ ...s, [f.nome]: (v as string) ?? "" })); setN(0); }}>
            <SelectTrigger aria-label={f.nome} className={cn(scelte[f.nome] && "border-primary")}>
              <SelectValue>{(v: string) => f.voci[v] ?? f.nome}</SelectValue>
            </SelectTrigger>
            <SelectContent alignItemWithTrigger={false}>
              <SelectItem value="">{f.nome}: tutti</SelectItem>
              {Object.entries(f.voci).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}
            </SelectContent>
          </Select>
        ))}
        {filtrato && (
          <Button variant="ghost" size="sm" className="gap-1" onClick={azzera}><X size={14} /> Azzera</Button>
        )}
      </div>

      {inScheda.length === 0 ? (
        <EmptyState icon={Search} title={filtrato ? `Nessun ${unita[0]} con questi filtri` : `Nessun ${unita[0]} qui`}
          action={filtrato ? <Button variant="outline" size="sm" onClick={azzera}>Azzera i filtri</Button> : undefined} />
      ) : children(visibili)}

      {inScheda.length > 0 && (
        <div className="flex items-center justify-between gap-3 text-sm text-muted-foreground">
          <span className="tabular-nums" aria-live="polite">
            {pagine > 1 ? `${da + 1}-${da + visibili.length} di ` : ""}{inScheda.length} {unita[inScheda.length === 1 ? 0 : 1]}
          </span>
          {pagine > 1 && (
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" aria-label="Pagina precedente" disabled={pagina === 0}
                onClick={() => vai(pagina - 1)}><ChevronLeft size={14} /></Button>
              <span className="tabular-nums">{pagina + 1} / {pagine}</span>
              <Button variant="outline" size="sm" aria-label="Pagina successiva" disabled={pagina === pagine - 1}
                onClick={() => vai(pagina + 1)}><ChevronRight size={14} /></Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
