"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ErrorState, LoadingState } from "../ui/stati";
import { esitoSessione } from "./sessione";

/** Niente di ciò che sta dietro il login si vede finché il cookie non è verificato.
 *
 *  Il controllo è nel browser (export statico: nessun server che reindirizzi prima).
 *  Si sblocca SOLO con `autenticato: true`. Chi il server dice fuori va al login; se
 *  il server non risponde la pagina resta chiusa, con «Riprova», perché la sessione può
 *  essere ancora buona. Se il componente sparisce prima della risposta, viene ignorata. */
export function AuthGuard({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [stato, setStato] = useState<"verifica" | "dentro" | "errore">("verifica");

  useEffect(() => {
    let annullato = false;
    void esitoSessione(fetch("/api/auth/me", { credentials: "include" })).then((esito) => {
      if (annullato) return;
      if (esito === "fuori") router.replace("/login");
      else setStato(esito);
    });
    return () => {
      annullato = true;
    };
  }, [router]);

  if (stato === "errore") {
    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        {/* Ricarica tutta la pagina: se è scaduto l'accesso di Cloudflare, lo richiede. */}
        <ErrorState
          title="Il server non risponde"
          body="Controlla la connessione e riprova."
          onRetry={() => window.location.reload()}
        />
      </div>
    );
  }

  if (stato === "verifica") {
    return (
      <div className="flex min-h-screen flex-col gap-4 p-6">
        <LoadingState rows={1} height="h-9" className="max-w-xs" />
        <LoadingState rows={3} height="h-28" grid />
        <LoadingState rows={1} height="h-64" />
      </div>
    );
  }

  return <>{children}</>;
}
