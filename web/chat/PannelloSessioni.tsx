"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Check, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { createClient, getJson } from "../api";
import { dataRelativa } from "../formato";
import { Conferma } from "../ui/Conferma";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Skeleton } from "../ui/skeleton";
import { cn } from "../ui/utils";

interface Sessione {
  id: number;
  title: string | null;
  created_at: string;
}

interface Props {
  attiva: number | null;
  onSeleziona: (id: number) => void;
  onNuova: () => void;
  /** La conversazione aperta non c'è più: si svuota la vista, il pannello resta. */
  onEliminata: () => void;
  onRegistraAggiorna: (fn: () => void) => void;
  testata?: ReactNode;
  className?: string;
}

export function PannelloSessioni({ attiva, onSeleziona, onNuova, onEliminata, onRegistraAggiorna, testata, className }: Props) {
  const [sessioni, setSessioni] = useState<Sessione[]>([]);
  const [cerca, setCerca] = useState("");
  const [caricamento, setCaricamento] = useState(false);
  const [rinomina, setRinomina] = useState<number | null>(null);
  const [nuovoTitolo, setNuovoTitolo] = useState("");
  const [confermaTutte, setConfermaTutte] = useState(false);
  const inputRinomina = useRef<HTMLInputElement>(null);

  const carica = useCallback(async () => {
    setCaricamento(true);
    try {
      setSessioni(await getJson<Sessione[]>("/api/chat/sessions"));
    } catch {
      /* elenco non disponibile: resta quello che c'era */
    } finally {
      setCaricamento(false);
    }
  }, []);

  useEffect(() => {
    carica();
  }, [carica]);

  useEffect(() => {
    onRegistraAggiorna(carica);
  }, [onRegistraAggiorna, carica]);

  const elimina = useCallback(async (id: number) => {
    try {
      await createClient().delete(`/api/chat/sessions/${id}`);
    } catch (e) {
      // la chat esiste ancora sul server: la riga resta, altrimenti ricomparirebbe
      toast.error("Eliminazione fallita: " + (e as Error).message);
      return;
    }
    setSessioni((prev) => prev.filter((s) => s.id !== id));
    if (attiva === id) onEliminata();
  }, [attiva, onEliminata]);

  const eliminaTutte = useCallback(async () => {
    try {
      await createClient().delete("/api/chat/sessions");
    } catch (e) {
      toast.error("Eliminazione fallita: " + (e as Error).message);
      return;
    }
    setSessioni([]);
    onEliminata();
  }, [onEliminata]);

  const iniziaRinomina = useCallback((s: Sessione) => {
    setRinomina(s.id);
    setNuovoTitolo(s.title ?? "");
    setTimeout(() => inputRinomina.current?.focus(), 50);
  }, []);

  const salvaRinomina = useCallback(async (id: number) => {
    const title = nuovoTitolo.trim();
    setRinomina(null);
    if (!title) return;
    try {
      const aggiornata: Sessione = await (await createClient().patch(`/api/chat/sessions/${id}`, { title })).json();
      setSessioni((prev) => prev.map((s) => (s.id === id ? { ...s, title: aggiornata.title } : s)));
    } catch (e) {
      toast.error("Rinomina fallita: " + (e as Error).message);
    }
  }, [nuovoTitolo]);

  const filtrate = cerca.trim()
    ? sessioni.filter((s) => s.title?.toLowerCase().includes(cerca.trim().toLowerCase()))
    : sessioni;

  return (
    <div className={cn("flex h-full flex-col", className)}>
      <div className="flex min-h-11 items-center gap-2 px-3">
        {testata}
        <h2 className="text-sm font-semibold">Conversazioni</h2>
      </div>

      <div className="flex gap-2 px-3 py-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input type="search" value={cerca} onChange={(e) => setCerca(e.target.value)}
            placeholder="Cerca" aria-label="Cerca nelle conversazioni" className="pl-8" />
        </div>
        {sessioni.length > 0 && (
          <Button variant="ghost" size="icon" className="text-muted-foreground hover:text-destructive"
            onClick={() => setConfermaTutte(true)} title="Elimina tutte le conversazioni" aria-label="Elimina tutte le conversazioni">
            <Trash2 />
          </Button>
        )}
        <Button variant="outline" size="icon" onClick={onNuova} title="Nuova conversazione" aria-label="Nuova conversazione">
          <Plus />
        </Button>
      </div>

      <Conferma open={confermaTutte} onOpenChange={setConfermaTutte} titolo="Eliminare tutte le conversazioni?"
        descrizione="Si cancellano tutte e non si può annullare." etichetta="Elimina tutto"
        distruttiva onConferma={eliminaTutte} />

      <div className="flex-1 overflow-y-auto px-2 pb-2">
        {caricamento && sessioni.length === 0 ? (
          <div className="space-y-2 px-1 py-2" role="status" aria-label="Caricamento delle conversazioni">
            {Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-10 w-full" />)}
          </div>
        ) : filtrate.length === 0 ? (
          <p className="px-2 py-8 text-center text-sm text-muted-foreground">
            {cerca.trim() ? "Nessuna conversazione con queste parole." : "Le tue conversazioni compariranno qui."}
          </p>
        ) : (
          <ul className="space-y-0.5 py-1">
            {filtrate.map((s) => {
              const selezionata = s.id === attiva;
              const inRinomina = rinomina === s.id;
              return (
                <li key={s.id}
                  className={cn("group relative flex items-center rounded-md transition-colors hover:bg-muted", selezionata && "bg-muted")}>
                  {selezionata && <span aria-hidden="true" className="absolute inset-y-1 left-0 w-[3px] rounded-r-full bg-primary" />}
                  {inRinomina ? (
                    <Input
                      ref={inputRinomina}
                      value={nuovoTitolo}
                      aria-label="Nuovo titolo"
                      onChange={(e) => setNuovoTitolo(e.target.value)}
                      onBlur={() => salvaRinomina(s.id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") salvaRinomina(s.id);
                        if (e.key === "Escape") {
                          e.stopPropagation(); // su mobile chiuderebbe anche il pannello
                          setRinomina(null);
                        }
                      }}
                      className="m-1 flex-1"
                    />
                  ) : (
                    <button type="button" onClick={() => onSeleziona(s.id)} aria-current={selezionata || undefined}
                      className="min-w-0 flex-1 rounded-md px-3 py-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring">
                      <span className={cn("block truncate text-sm", selezionata && "font-medium")}>{s.title ?? "Senza titolo"}</span>
                      <span className="block text-xs text-muted-foreground">{dataRelativa(s.created_at)}</span>
                    </button>
                  )}
                  {inRinomina ? (
                    <span className="flex shrink-0 pr-1">
                      <Button variant="ghost" size="icon-xs" onMouseDown={(e) => e.preventDefault()}
                        onClick={() => salvaRinomina(s.id)} aria-label="Salva titolo"><Check /></Button>
                      <Button variant="ghost" size="icon-xs" onMouseDown={(e) => e.preventDefault()}
                        onClick={() => setRinomina(null)} aria-label="Annulla"><X /></Button>
                    </span>
                  ) : (
                    // al dito il passaggio del mouse non esiste: le azioni si vedono sempre
                    <span className="flex shrink-0 pr-1 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100 pointer-coarse:opacity-100">
                      <Button variant="ghost" size="icon-xs" onClick={() => iniziaRinomina(s)}
                        title="Rinomina" aria-label="Rinomina"><Pencil /></Button>
                      <Button variant="ghost" size="icon-xs" className="hover:text-destructive" onClick={() => elimina(s.id)}
                        title="Elimina" aria-label="Elimina"><Trash2 /></Button>
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
