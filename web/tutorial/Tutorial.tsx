"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname, useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, Loader2, X } from "lucide-react";
import { Button } from "../ui/button";

const MARGINE = 10;
const LARGHEZZA = 400;
const ATTESA = 10_000; // ms: quanto si aspetta che una pagina finisca di caricare

/** Un passo del giro. Gli agganci sono selettori CSS (di solito `[data-tour="…"]`). */
export interface Passo {
  /** la pagina su cui sta il passo */
  url?: string;
  /** un elemento da premere prima, per preparare lo schermo */
  clicca?: string;
  /** l'elemento da illuminare; senza, la scheda sta al centro */
  dove?: string;
  /** «tocca a te»: quando questo elemento compare il giro va avanti da solo */
  fatto?: string;
  titolo: string;
  testo: string;
  /** parole testuali del cliente, dal suo sito */
  citazione?: string;
}

interface Box {
  top: number;
  left: number;
  width: number;
  height: number;
}

/** L'elemento appena compare (le pagine caricano), o null dopo `ms`. */
async function aspetta(selettore: string, ms = ATTESA): Promise<HTMLElement | null> {
  for (const fine = Date.now() + ms; Date.now() < fine; ) {
    const el = document.querySelector<HTMLElement>(selettore);
    if (el) return el;
    // executor e non Promise.withResolvers: Safari lo ha solo dalla 17.4
    await new Promise((avanti) => setTimeout(avanti, 150));
  }
  return null;
}

/** Un elemento più alto dello schermo si mostra dall'inizio, sotto la testata. */
const daCima = (altezza: number) => altezza > window.innerHeight * 0.6;

function portaASchermo(el: HTMLElement) {
  const behavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth";
  const r = el.getBoundingClientRect();
  if (daCima(r.height)) window.scrollTo({ top: r.top + window.scrollY - 72, behavior });
  else el.scrollIntoView({ block: "center", behavior });
}

/** Su mobile la scheda copre il fondo dello schermo: ciò che sta lì sotto non si vede. */
function fuoriSchermo(r: DOMRect, altoScheda: number) {
  const y = daCima(r.height) ? r.top : r.top + r.height / 2;
  return y < 0 || y > window.innerHeight - (window.innerWidth < 640 ? altoScheda : 0);
}

/** Dove sta la scheda: sotto il bersaglio, sopra, a destra, a sinistra, altrimenti
 *  in basso a destra sopra di lui. Su mobile sempre in basso, a tutta larghezza. */
function posizione(b: Box | null, alto: number) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const width = Math.min(LARGHEZZA, vw - 2 * MARGINE);
  const dentro = (v: number, max: number) => Math.max(MARGINE, Math.min(v, max));
  if (vw < 640) return { left: MARGINE, top: vh - alto - MARGINE, width };
  if (!b) return { left: (vw - width) / 2, top: Math.max(MARGINE, (vh - alto) / 2), width };
  const left = dentro(b.left, vw - width - MARGINE);
  const aLato = dentro(b.top, vh - alto - MARGINE);
  // il bersaglio può essere ancora fuori schermo mentre si scorre: la scheda no
  const sottoOSopra = (top: number) => ({ left, top: dentro(top, vh - alto - MARGINE), width });
  if (b.top + b.height + MARGINE + alto <= vh) return sottoOSopra(b.top + b.height + MARGINE);
  if (b.top - MARGINE - alto >= 0) return sottoOSopra(b.top - MARGINE - alto);
  if (b.left + b.width + MARGINE + width <= vw) return { left: b.left + b.width + MARGINE, top: aLato, width };
  if (b.left - MARGINE - width >= 0) return { left: b.left - MARGINE - width, top: aLato, width };
  return { left: vw - width - 2 * MARGINE, top: vh - alto - 2 * MARGINE, width };
}

/** Il giro guidato: oscura la pagina tranne l'elemento del passo, che resta
 *  cliccabile, e accanto mette la spiegazione. `passo` null = chiuso. */
export function Tutorial({ passi, passo, onPasso }: {
  passi: Passo[];
  passo: number | null;
  onPasso: (p: number | null) => void;
}) {
  const router = useRouter();
  const pathname = usePathname();
  // il passo per cui l'elemento è stato cercato (trovato o no): finché non è quello attuale si cerca
  const [cercato, setCercato] = useState<number | null>(null);
  const [misurato, setMisurato] = useState<Box | null>(null);
  const [alto, setAlto] = useState(260);
  const scheda = useRef<HTMLDivElement>(null);
  const p = passo === null ? null : passi[passo];
  const cercando = !!p?.dove && cercato !== passo;
  const box = p?.dove && !cercando ? misurato : null;

  const vai = useCallback(
    (n: number) => {
      if (n < 0) return;
      onPasso(n < passi.length ? n : null);
    },
    [onPasso, passi],
  );

  // La pagina giusta, il clic che prepara lo schermo, poi l'elemento da illuminare.
  useEffect(() => {
    if (!p) return;
    // la query non conta: chi è già arrivato alla pagina da solo ci resta
    if (p.url && pathname !== p.url.split("?")[0]) {
      router.push(p.url);
      return;
    }
    let annullato = false;
    (async () => {
      const daPremere = p.clicca ? await aspetta(p.clicca) : null;
      if (annullato) return;
      if (daPremere) {
        daPremere.click();
        // React applica il clic dopo il gestore: senza aspettare si troverebbe
        // l'elemento della schermata di prima, che sta per sparire
        await new Promise((avanti) => setTimeout(avanti, 100));
      }
      const el = p.dove ? await aspetta(p.dove) : null;
      if (annullato) return;
      if (el) portaASchermo(el);
      setCercato(passo);
    })();
    return () => {
      annullato = true;
    };
  }, [p, passo, pathname, router]);

  // «Tocca a te»: avanti da solo quando l'elemento compare. Se c'è già (si è tornati
  // indietro) no, o il passo non si potrebbe più rileggere.
  useEffect(() => {
    if (passo === null || !p?.fatto || cercando || document.querySelector(p.fatto)) return;
    const timer = setInterval(() => {
      if (document.querySelector(p.fatto!)) vai(passo + 1);
    }, 200);
    return () => clearInterval(timer);
  }, [p, passo, cercando, vai]);

  // Segue l'elemento a ogni frame: scorrimento, caricamenti, ridimensionamenti. A passo appena
  // iniziato i dati della pagina possono ancora arrivare e spingerlo fuori schermo: ce lo si
  // riporta, finché chi guarda non scorre, tocca o preme un tasto. Da lì lo scorrimento è suo.
  useEffect(() => {
    if (!p?.dove || cercando) return;
    let frame = 0;
    let insegui = true;
    const fine = performance.now() + ATTESA;
    let y = NaN;
    let fermoDa = 0;
    const ctrl = new AbortController();
    for (const gesto of ["wheel", "touchmove", "pointerdown", "keydown"])
      window.addEventListener(gesto, () => { insegui = false; }, { capture: true, passive: true, signal: ctrl.signal });

    const misura = () => {
      const el = document.querySelector<HTMLElement>(p.dove!);
      const r = el?.getBoundingClientRect();
      const ora = performance.now();
      if (r?.top !== y) {
        y = r?.top ?? NaN;
        fermoDa = ora;
      }
      // fermo da un po': né uno scorrimento in corso né un elenco che sta crescendo
      if (insegui && ora < fine && ora - fermoDa > 150 && el && r && r.width > 0 && fuoriSchermo(r, scheda.current?.offsetHeight ?? 0)) {
        portaASchermo(el);
        fermoDa = ora;
      }
      const nuovo = r && r.width > 0 ? { top: r.top - 6, left: r.left - 6, width: r.width + 12, height: r.height + 12 } : null;
      setMisurato((b) =>
        b && nuovo && b.top === nuovo.top && b.left === nuovo.left && b.width === nuovo.width && b.height === nuovo.height
          ? b
          : nuovo,
      );
      frame = requestAnimationFrame(misura);
    };
    frame = requestAnimationFrame(misura);
    return () => {
      cancelAnimationFrame(frame);
      ctrl.abort();
    };
  }, [p, cercando]);

  useEffect(() => {
    if (passo === null) return;
    const tasto = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && e.target.closest("input, textarea, select, [contenteditable]")) return;
      if (e.key === "ArrowRight") vai(passo + 1);
      else if (e.key === "ArrowLeft") vai(passo - 1);
      else if (e.key === "Escape") onPasso(null);
    };
    window.addEventListener("keydown", tasto);
    return () => window.removeEventListener("keydown", tasto);
  }, [passo, vai, onPasso]);

  // L'altezza vera della scheda, per metterla dove ci sta: cambia con il testo del passo.
  const misuraScheda = useCallback(
    (nodo: HTMLDivElement | null) => {
      scheda.current = nodo;
      if (nodo) setAlto(nodo.offsetHeight);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [passo],
  );

  if (passo === null || !p) return null;
  const pos = posizione(box, alto);
  const ultimo = passo === passi.length - 1;
  const scuro = "pointer-events-auto absolute bg-black/60";

  return createPortal(
    <div className="pointer-events-none fixed inset-0 z-[100]">
      {box ? (
        <>
          {/* quattro pannelli intorno al bersaglio: fuori si guarda, dentro si può cliccare */}
          <div className={scuro} style={{ top: 0, left: 0, right: 0, height: Math.max(0, box.top) }} />
          <div className={scuro} style={{ top: box.top + box.height, left: 0, right: 0, bottom: 0 }} />
          <div className={scuro} style={{ top: box.top, left: 0, width: Math.max(0, box.left), height: box.height }} />
          <div className={scuro} style={{ top: box.top, left: box.left + box.width, right: 0, height: box.height }} />
          <div
            className="absolute rounded-xl ring-2 ring-primary transition-all duration-200 motion-reduce:transition-none"
            style={{ ...box }}
          />
        </>
      ) : (
        <div className={`${scuro} inset-0`} />
      )}

      <div
        ref={misuraScheda}
        role="dialog"
        aria-label={p.titolo}
        className="pointer-events-auto absolute rounded-xl border bg-popover p-4 text-popover-foreground shadow-lg transition-[top,left] duration-200 motion-reduce:transition-none"
        style={pos}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs tabular-nums text-muted-foreground">
            Passo {passo + 1} di {passi.length}
          </span>
          <Button variant="ghost" size="icon-xs" onClick={() => onPasso(null)} aria-label="Chiudi il tutorial">
            <X />
          </Button>
        </div>

        <h3 className="mt-1 text-base font-semibold">{p.titolo}</h3>
        <p className="mt-1.5 text-sm leading-relaxed">{p.testo}</p>
        {p.citazione && (
          <blockquote className="mt-3 border-l-2 pl-3 text-xs text-muted-foreground">
            <span className="italic">«{p.citazione}»</span> · dal vostro sito
          </blockquote>
        )}
        {p.fatto && !cercando && (
          <p className="mt-3 text-sm font-medium">Tocca a te: il tutorial prosegue da solo.</p>
        )}
        {cercando && (
          <p className="mt-3 flex items-center gap-1.5 text-xs text-muted-foreground">
            <Loader2 size={12} className="animate-spin" /> Un attimo…
          </p>
        )}
        {!cercando && p.dove && !box && (
          <p className="mt-3 text-xs text-warning">Questa parte non è sullo schermo in questo momento.</p>
        )}

        <div className="mt-4 flex items-center justify-between gap-2">
          {passo === 0 ? (
            <Button variant="ghost" size="sm" onClick={() => onPasso(null)}>
              Più tardi
            </Button>
          ) : (
            <Button variant="ghost" size="sm" onClick={() => vai(passo - 1)}>
              <ArrowLeft size={14} /> Indietro
            </Button>
          )}
          <Button size="sm" onClick={() => vai(passo + 1)} autoFocus>
            {passo === 0 ? "Inizia" : ultimo ? "Fine" : p.fatto ? "Salta" : "Avanti"} {!ultimo && <ArrowRight size={14} />}
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
