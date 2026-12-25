"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Conferma } from "../ui/Conferma";
import { altraPagina } from "./nav";

/** Il testo non salvato non si perde senza chiederlo: chiudendo la scheda del browser,
 *  premendo un link dell'app, o cambiando voce con `prova`.
 *
 *    const { prova, conferma } = useNonSalvato(sporco);
 *    …onClick={() => prova(() => apri(voce))}   e nella pagina   {conferma}
 *
 *  `nonSalvato` può essere una funzione, chiamata al momento del bisogno: per chi non ha
 *  quello stato a portata di mano. */
export function useNonSalvato(nonSalvato: boolean | (() => boolean), {
  scarta, descrizione = "Se continui, ciò che hai scritto qui va perso.",
}: {
  /** butta il testo prima di seguire un link: serve se il link può restare su questa pagina */
  scarta?: () => void;
  descrizione?: string;
} = {}) {
  const router = useRouter();
  const [inAttesa, setInAttesa] = useState<{ aperto: boolean; poi: () => void }>({ aperto: false, poi: () => {} });
  const sporco = () => (typeof nonSalvato === "function" ? nonSalvato() : nonSalvato);
  const ora = useRef({ sporco, scarta });
  useEffect(() => { ora.current = { sporco, scarta }; });
  const attento = nonSalvato !== false;

  useEffect(() => {
    if (!attento) return;
    const allaChiusura = (e: BeforeUnloadEvent) => { if (ora.current.sporco()) e.preventDefault(); };
    // I link dell'app cambiano pagina senza passare da beforeunload. In cattura, prima di next/link.
    const alClic = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const link = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (!link || link.hasAttribute("download") || (link.target && link.target !== "_self")) return;
      const verso = altraPagina(link.href, window.location.href);
      if (!verso || !ora.current.sporco()) return;
      e.preventDefault();
      e.stopPropagation();
      setInAttesa({ aperto: true, poi: () => { ora.current.scarta?.(); router.push(verso); } });
    };
    window.addEventListener("beforeunload", allaChiusura);
    window.addEventListener("click", alClic, true);
    return () => {
      window.removeEventListener("beforeunload", allaChiusura);
      window.removeEventListener("click", alClic, true);
    };
  }, [attento, router]);

  return {
    /** `poi` subito, o dopo aver chiesto se perdere il testo. A buttarlo è `poi`: fino ad allora
     *  si può sempre tornare indietro. `chiedi` se la domanda dipende da altro. */
    prova: (poi: () => void, chiedi = sporco()) => (chiedi ? setInAttesa({ aperto: true, poi }) : poi()),
    /** da mettere nella pagina */
    conferma: (
      <Conferma open={inAttesa.aperto} onOpenChange={(o) => setInAttesa((a) => ({ ...a, aperto: o }))}
        titolo="Hai modifiche non salvate" descrizione={descrizione}
        etichetta="Continua senza salvare" distruttiva onConferma={() => inAttesa.poi()} />
    ),
  };
}
