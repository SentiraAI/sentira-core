"use client";

import { useState, type ReactNode } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { useApi } from "../api";
import { data as dataIt, euro, numero, plurale } from "../formato";
import { Button } from "../ui/button";
import { Card, CardContent } from "../ui/card";

/* Forma di usage_stats (sentira_core.ai_usage). */
interface Voce { richieste: number; cost_eur: number }
interface Consumo {
  current: {
    mese: string; cost_eur: number; richieste: number;
    per_feature: Record<string, Voce>;
  };
  history: { mese: string; cost_eur: number; richieste: number }[];
  totals: {
    richieste: number; cost_eur: number;
    prompt_tokens: number; completion_tokens: number; dal: string | null;
  };
}

const MESI_BREVI = ["gen", "feb", "mar", "apr", "mag", "giu", "lug", "ago", "set", "ott", "nov", "dic"];
const meseBreve = (mese: string) => MESI_BREVI[parseInt(mese.slice(5, 7), 10) - 1] ?? mese;

/** Barra orizzontale: etichetta + barra proporzionale + valore. */
function BarraCosto({ label, cost, max }: { label: string; cost: number; max: number }) {
  const pct = max > 0 ? Math.max((cost / max) * 100, 2) : 0;
  return (
    <div className="flex items-center gap-2.5">
      <span title={label} className="w-36 shrink-0 text-xs leading-tight text-muted-foreground sm:w-60">
        {label}
      </span>
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
        <div className="h-full rounded-full bg-chart-1" style={{ width: `${pct}%` }} />
      </div>
      <span className="min-w-16 text-right text-xs whitespace-nowrap tabular-nums">
        {euro(cost, 2)}
      </span>
    </div>
  );
}

/** Spesa AI in euro: mese corrente, storico a barre (6/12/24 mesi), costo per funzione
 *  e totali dall'inizio. `etichette` traduce i nomi delle feature dell'app;
 *  `intestazione` sostituisce il titolo; `className` va sulla card. */
export function ConsumoAI({ etichette = {}, intestazione, className }: {
  etichette?: Record<string, string>;
  intestazione?: ReactNode;
  className?: string;
}) {
  const [mesi, setMesi] = useState(6);
  const [hovered, setHovered] = useState<string | null>(null);
  const { data, error, refetch } = useApi<Consumo>(`/api/usage/stats?mesi=${mesi}`);

  const titolo = intestazione ?? <h2 className="text-base font-semibold">Consumo AI</h2>;

  if (!data) {
    return (
      <Card className={className}><CardContent>
        {titolo}
        {error ? (
          <p className="text-sm text-destructive pt-3">Errore caricamento: {error}</p>
        ) : (
          <div className="pt-4 flex items-center gap-2 text-muted-foreground">
            <Loader2 className="animate-spin h-4 w-4" />
            <span className="text-sm">Caricamento statistiche…</span>
          </div>
        )}
      </CardContent></Card>
    );
  }

  const c = data.current;
  const t = data.totals;
  const maxMese = Math.max(...data.history.map(h => h.cost_eur), 0.0001);
  const features = Object.entries(c.per_feature)
    .map(([k, v]) => ({ label: etichette[k] ?? k, ...v }))
    .sort((a, b) => b.cost_eur - a.cost_eur);
  const maxFeature = Math.max(...features.map(f => f.cost_eur), 0.0001);

  return (
    <Card className={className}>
      <CardContent>
        <div className="flex items-center justify-between gap-2">
          {titolo}
          <Button variant="ghost" size="icon-sm" onClick={refetch} title="Aggiorna" aria-label="Aggiorna"
            className="text-muted-foreground">
            <RefreshCw />
          </Button>
        </div>

        {t.richieste === 0 ? (
          <p className="text-sm text-muted-foreground pt-4">
            Nessuna attività AI registrata. Apparirà qui non appena l&apos;AI verrà usata.
          </p>
        ) : (
          <div className="pt-4 space-y-5">
            <div>
              <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                <div className="flex items-baseline gap-2">
                  <span className="text-3xl font-semibold tabular-nums">
                    {euro(c.cost_eur, 2)}
                  </span>
                  <span className="text-sm text-muted-foreground">questo mese</span>
                </div>
                <div className="text-sm tabular-nums text-muted-foreground">
                  {plurale(c.richieste, "richiesta", "richieste")}
                </div>
              </div>
              <p className="mt-1.5 text-xs text-muted-foreground">
                Paghi solo ciò che consumi, senza un tetto mensile.
              </p>
            </div>

            <div>
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-sm font-medium">Ultimi {mesi} mesi</h3>
                <div className="flex gap-0.5" role="group" aria-label="Quanti mesi mostrare">
                  {[6, 12, 24].map(m => (
                    <Button key={m} variant={mesi === m ? "secondary" : "ghost"} size="xs" aria-pressed={mesi === m}
                      onClick={() => setMesi(m)}>
                      {m}
                    </Button>
                  ))}
                </div>
              </div>
              <div className={`flex items-end justify-between h-20 ${mesi > 12 ? "gap-0.5" : "gap-1"}`}>
                {data.history.map((h, i) => {
                  const altezza = h.cost_eur > 0 ? Math.max((h.cost_eur / maxMese) * 100, 4) : 0;
                  const corrente = h.mese === c.mese;
                  const showLabel = i % (mesi > 12 ? 3 : 1) === 0 || corrente;
                  const isHover = hovered === h.mese;
                  return (
                    <div key={h.mese}
                      className="relative flex flex-col items-center gap-1 flex-1 h-full"
                      onMouseEnter={() => setHovered(h.mese)}
                      onMouseLeave={() => setHovered(null)}>
                      {isHover && (
                        <div className="absolute -top-1 left-1/2 -translate-x-1/2 -translate-y-full z-10 whitespace-nowrap rounded-md border border-border bg-popover px-2 py-1 shadow-lg pointer-events-none">
                          <div className="text-xs tabular-nums">{euro(h.cost_eur, 2)}</div>
                          <div className="text-xs text-muted-foreground">{plurale(h.richieste, "richiesta", "richieste")}</div>
                        </div>
                      )}
                      <div className="w-full flex-1 min-h-0 flex items-end justify-center">
                        <div
                          className={`w-full max-w-[1.75rem] rounded-t-sm transition-all ${
                            h.cost_eur > 0
                              ? (corrente || isHover) ? "bg-chart-1" : "bg-chart-1/60"
                              : "bg-border"
                          }`}
                          style={{ height: `${altezza}%`, minHeight: h.cost_eur > 0 ? "3px" : "1px" }}
                        />
                      </div>
                      {showLabel && (
                        <span className={`text-xs ${corrente ? "font-medium" : "text-muted-foreground"}`}>
                          {meseBreve(h.mese)}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {features.length > 0 && (
              <div>
                <h3 className="mb-2 text-sm font-medium">Per funzione</h3>
                <div className="space-y-1.5">
                  {features.map(f => (
                    <BarraCosto key={f.label} label={f.label} cost={f.cost_eur} max={maxFeature} />
                  ))}
                </div>
              </div>
            )}

            <div className="border-t pt-3">
              <h3 className="mb-2 text-sm font-medium">
                Dal primo utilizzo{t.dal && <span className="font-normal text-muted-foreground">, {dataIt(t.dal, "media")}</span>}
              </h3>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <div className="text-lg font-semibold tabular-nums">{t.richieste.toLocaleString("it-IT")}</div>
                  <div className="text-xs text-muted-foreground">richieste totali</div>
                </div>
                <div>
                  <div className="text-lg font-semibold tabular-nums">{euro(t.cost_eur, 2)}</div>
                  <div className="text-xs text-muted-foreground">spesa totale</div>
                </div>
                <div>
                  <div className="text-lg font-semibold tabular-nums">{numero((t.prompt_tokens + t.completion_tokens) / 1_000_000, 2)}M</div>
                  <div className="text-xs text-muted-foreground">token usati</div>
                </div>
              </div>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
