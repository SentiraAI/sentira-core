"use client";

import { useEffect, useState } from "react";
import { getJson } from "../api/cliente";

const CAMBIATI = "sentira:conteggi";

/** Da chiamare dopo un'azione che cambia i contatori del menu: si rileggono subito. */
export function aggiornaConteggi() {
  window.dispatchEvent(new Event(CAMBIATI));
}

/** Un contatore del menu (bozze da rivedere, lead nuovi…): `path` letto subito, poi
 *  ogni `ms`, quando la scheda torna in primo piano e con `aggiornaConteggi()`. Gli
 *  errori sono muti: un badge che manca è meglio di un allarme rosso accanto al menu. */
export function useConteggio<T>(path: string, ms = 30000): T | null {
  const [dato, setDato] = useState<T | null>(null);

  useEffect(() => {
    let annullato = false;
    let ultima = 0;
    async function carica() {
      const mia = ++ultima;
      try {
        const d = await getJson<T>(path);
        // una risposta partita prima non copre quella dopo
        if (!annullato && mia === ultima) setDato(d);
      } catch {
        /* il 401 porta già al login; il resto non vale un avviso */
      }
    }
    void carica();
    const timer = setInterval(() => void carica(), ms);
    const alRitorno = () => {
      if (document.visibilityState === "visible") void carica();
    };
    const subito = () => void carica();
    document.addEventListener("visibilitychange", alRitorno);
    window.addEventListener(CAMBIATI, subito);
    return () => {
      annullato = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", alRitorno);
      window.removeEventListener(CAMBIATI, subito);
    };
  }, [path, ms]);

  return dato;
}
