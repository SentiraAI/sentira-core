"use client";

import Link from "next/link";
import { Mail } from "lucide-react";
import { useApi } from "../api/useApi";
import { buttonVariants } from "../ui/button";
import { EmptyState, ErrorState, LoadingState } from "../ui/stati";
import type { Voce } from "./regole";

/** Per la home: le prime email da approvare, ognuna col suo «Rivedi». `href` è la pagina
 *  con `<Posta>`; `titolo` serve a chi approva anche altro (es. circolari). */
export function PostaInBreve({ quante = 5, href, titolo = "Email da approvare" }: { quante?: number; href: string; titolo?: string }) {
  const { data, error, refetch } = useApi<{ righe: Voce[]; totale: number }>(`/api/posta?stato=da_approvare&limite=${quante}`);

  return (
    <section aria-labelledby="posta-in-breve" className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h2 id="posta-in-breve" className="text-base font-semibold">
          {titolo}{data && data.totale > 0 && <span className="font-normal text-muted-foreground"> ({data.totale})</span>}
        </h2>
        <Link href={href} className={buttonVariants({ variant: "link" })}>Vedi tutte</Link>
      </div>
      {error ? (
        <ErrorState title="Impossibile caricare le email" onRetry={refetch} />
      ) : !data ? (
        <LoadingState rows={Math.min(quante, 3)} height="h-14" />
      ) : data.righe.length === 0 ? (
        <EmptyState icon={Mail} title="Niente da approvare" body="Le nuove email compaiono qui appena sono pronte." />
      ) : (
        <ul className="rounded-xl border bg-card">
          {data.righe.map((v) => (
            <li key={v.id} className="flex items-center gap-3 border-b px-4 py-3 text-sm last:border-b-0">
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{v.destinatario}</p>
                <p className="truncate text-muted-foreground">{v.oggetto || "Senza oggetto"}</p>
              </div>
              <Link href={`${href}?id=${encodeURIComponent(v.id)}`} aria-label={`Rivedi l'email per ${v.destinatario}`}
                className={buttonVariants({ variant: "outline" })}>Rivedi</Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
