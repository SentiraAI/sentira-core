"use client";

import { useCallback, useEffect, useRef, useState, type ReactElement, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import ReactMarkdown from "react-markdown";
import remarkBreaks from "remark-breaks";
import remarkGfm from "remark-gfm";
import { Check, ChevronDown, Copy, History, Plus, RefreshCw, Send, Square } from "lucide-react";
import { createClient, getJson, leggiSSE } from "../api";
import { Intestazione } from "../layout/Intestazione";
import { Button } from "../ui/button";
import { Sheet, SheetContent, SheetTitle } from "../ui/sheet";
import { LoadingState } from "../ui/stati";
import { useIsMobile } from "../ui/use-mobile";
import { GraficoChat } from "./GraficoChat";
import { PannelloSessioni } from "./PannelloSessioni";

/* La pagina chat completa (elenco sessioni + conversazione), uguale per ogni cliente.
   Parla con le route di sentira_core.chat: POST /api/chat in SSE, /api/chat/sessions,
   /api/chat/config per i testi. */

interface Messaggio {
  role: "user" | "assistant";
  content: string;
  pending?: boolean;
}

interface Config {
  titolo: string;
  descrizione: string;
  suggerimenti: string[];
}

/** un evento dello stream di POST /api/chat */
type EventoChat =
  | { type: "text"; content: string }
  | { type: "tool"; etichetta?: string }
  | { type: "done"; session_id: number; content?: string }
  | { type: "error"; detail?: string };

interface Props {
  /** chiave di localStorage della sessione aperta, diversa per ogni prodotto */
  chiaveSessione: string;
  /** in testa al pannello delle conversazioni, sul computer. Il bottone del menu no: è
   *  già nella testata del Guscio */
  testata?: ReactNode;
}

const PENSIERI = ["Sto pensando…", "Analizzo i dati…", "Consulto il database…",
  "Cerco informazioni…", "Collego i dati…", "Quasi pronto…"];

/** Cosa sta facendo mentre si aspetta: una frase, o lo strumento che sta usando. */
function Attesa({ testo }: { testo: string }) {
  return (
    <div className="flex items-center gap-2.5 text-sm text-muted-foreground" role="status">
      <span className="inline-flex gap-1" aria-hidden="true">
        <span className="size-1.5 rounded-full bg-current animate-pulse-dot" />
        <span className="size-1.5 rounded-full bg-current animate-pulse-dot" />
        <span className="size-1.5 rounded-full bg-current animate-pulse-dot" />
      </span>
      {testo}
    </div>
  );
}

function BloccoCodice({ children }: { children?: ReactNode }) {
  const [copiato, setCopiato] = useState(false);
  const testo = String(children).replace(/\n$/, "");
  return (
    <div className="group relative pointer-coarse:[&_pre]:pr-14">
      <pre><code>{children}</code></pre>
      <Button variant="outline" size="icon-sm" aria-label="Copia"
        className="absolute top-1.5 right-1.5 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"
        onClick={async () => {
          await navigator.clipboard.writeText(testo);
          setCopiato(true);
          setTimeout(() => setCopiato(false), 2000);
        }}>
        {copiato ? <Check /> : <Copy />}
      </Button>
    </div>
  );
}

function Risposta({ testo }: { testo: string }) {
  return (
    <div className="prosa">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkBreaks]}
        components={{
          // un blocco è sempre <pre><code>, anche senza linguaggio: qui si sceglie chi lo disegna
          pre({ children }) {
            const { className, children: testo } =
              (children as ReactElement<{ className?: string; children?: ReactNode }>).props;
            if (className === "language-grafico") return <GraficoChat testo={String(testo)} />;
            return <BloccoCodice>{testo}</BloccoCodice>;
          },
          // l'unico h1 è il titolo della pagina
          h1: "h2",
          // nessun tool produce immagini: una ![...](...) è inventata
          img: () => null,
          a({ href, children }) {
            if (!href || !/^https?:/.test(href)) return <span className="line-through">{children}</span>;
            return <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>;
          },
        }}
      >
        {testo}
      </ReactMarkdown>
    </div>
  );
}

export function Chat({ chiaveSessione, testata }: Props) {
  const ridotto = useReducedMotion();
  const mobile = useIsMobile();
  const [elencoAperto, setElencoAperto] = useState(false);
  const [config, setConfig] = useState<Config | null>(null);
  const [messaggi, setMessaggi] = useState<Messaggio[]>([]);
  const [input, setInput] = useState("");
  const [inCorso, setInCorso] = useState(false);
  const [strumento, setStrumento] = useState<string | null>(null);
  const [errore, setErrore] = useState<string | null>(null);
  const [pensiero, setPensiero] = useState(0);
  const [sessionId, setSessionId] = useState<number | null>(() => {
    if (typeof window === "undefined") return null;
    try {
      const raw = localStorage.getItem(chiaveSessione);
      return raw ? Number(raw) : null;
    } catch {
      return null;
    }
  });
  const [caricaStorico, setCaricaStorico] = useState(false);
  const [scorrimentoUtente, setScorrimentoUtente] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const caricatoRef = useRef(false);
  const aggiornaPannello = useRef<(() => void) | null>(null);

  const ricorda = useCallback((id: number | null) => {
    try {
      if (id) localStorage.setItem(chiaveSessione, String(id));
      else localStorage.removeItem(chiaveSessione);
    } catch {
      /* storage non disponibile: la sessione vale solo per questa pagina */
    }
  }, [chiaveSessione]);

  useEffect(() => {
    getJson<Config>("/api/chat/config").then(setConfig).catch(() => {});
  }, []);

  useEffect(() => {
    if (!sessionId || caricatoRef.current) return;
    caricatoRef.current = true;
    setCaricaStorico(true);
    getJson<{ messages: Messaggio[] }>(`/api/chat/sessions/${sessionId}`)
      .then((data) => setMessaggi(data.messages ?? []))
      .catch(() => {
        // sessione sparita (404): l'id ricordato è vecchio
        ricorda(null);
        setSessionId(null);
      })
      .finally(() => setCaricaStorico(false));
  }, [sessionId, ricorda]);

  useEffect(() => {
    if (!inCorso || strumento) return;
    const t = setInterval(() => setPensiero((p) => (p + 1) % PENSIERI.length), 2200);
    return () => clearInterval(t);
  }, [inCorso, strumento]);

  useEffect(() => {
    ricorda(sessionId);
  }, [sessionId, ricorda]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el && !scorrimentoUtente) el.scrollTop = el.scrollHeight;
  }, [messaggi, strumento, scorrimentoUtente]);

  const aggiornaUltimo = useCallback((fn: (m: Messaggio) => Messaggio) => {
    setMessaggi((prev) => {
      const ultimo = prev[prev.length - 1];
      return ultimo?.role === "assistant" ? [...prev.slice(0, -1), fn(ultimo)] : prev;
    });
  }, []);

  const invia = useCallback(async () => {
    const testo = input.trim();
    if (!testo || inCorso) return;
    setErrore(null);
    setInput("");
    setInCorso(true);
    setScorrimentoUtente(false);
    if (textareaRef.current) textareaRef.current.style.height = "auto";
    setMessaggi((prev) => [...prev, { role: "user", content: testo },
      { role: "assistant", content: "", pending: true }]);
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await createClient().post("/api/chat", { message: testo, session_id: sessionId },
        { signal: controller.signal });
      for await (const ev of leggiSSE<EventoChat>(res)) {
        if (ev.type === "text") {
          setStrumento(null);
          aggiornaUltimo((m) => ({ ...m, content: m.content + ev.content }));
        } else if (ev.type === "tool") {
          setStrumento(ev.etichetta || "Sto elaborando…");
        } else if (ev.type === "done") {
          setStrumento(null);
          setSessionId(ev.session_id);
          caricatoRef.current = true;
          // testo definitivo del server: senza grafici non usciti dal database
          aggiornaUltimo((m) => ({ ...m, content: ev.content ?? m.content, pending: false }));
          aggiornaPannello.current?.();
        } else if (ev.type === "error") {
          throw new Error(ev.detail || "Errore durante la risposta");
        }
      }
    } catch (e) {
      if ((e as Error).name === "AbortError") {
        aggiornaUltimo((m) => ({ ...m, pending: false }));
      } else {
        setErrore((e as Error).message || "Errore di connessione");
        setMessaggi((prev) => (prev[prev.length - 1]?.pending ? prev.slice(0, -1) : prev));
      }
    } finally {
      setInCorso(false);
      setStrumento(null);
      abortRef.current = null;
    }
  }, [input, inCorso, sessionId, aggiornaUltimo]);

  const riprova = useCallback(() => {
    const idx = messaggi.findLastIndex((m) => m.role === "user");
    if (idx < 0) return;
    setInput(messaggi[idx].content);
    setMessaggi(messaggi.slice(0, idx));
    setErrore(null);
  }, [messaggi]);

  const nuova = useCallback(() => {
    setMessaggi([]);
    setSessionId(null);
    setErrore(null);
    caricatoRef.current = false;
    aggiornaPannello.current?.();
  }, []);

  const seleziona = useCallback((id: number) => {
    if (id === sessionId) return; // già aperta: ricaricarla svuoterebbe la vista
    setMessaggi([]);
    setErrore(null);
    caricatoRef.current = false;
    setSessionId(id);
  }, [sessionId]);

  const registraAggiorna = useCallback((fn: () => void) => {
    aggiornaPannello.current = fn;
  }, []);

  return (
    // l'altezza che resta tolti la testata, i margini del Guscio e, su mobile, la barra in basso
    <div className="flex h-[calc(100dvh-10rem)] md:h-[calc(100dvh-6.5rem)]">
      {mobile ? (
        <Sheet open={elencoAperto} onOpenChange={setElencoAperto}>
          <SheetContent side="left" className="gap-0 p-0 pt-2">
            <SheetTitle className="sr-only">Conversazioni</SheetTitle>
            <PannelloSessioni attiva={sessionId} onRegistraAggiorna={registraAggiorna}
              onSeleziona={(id) => { seleziona(id); setElencoAperto(false); }}
              onNuova={() => { nuova(); setElencoAperto(false); }} onEliminata={nuova} />
          </SheetContent>
        </Sheet>
      ) : (
        <PannelloSessioni attiva={sessionId} onSeleziona={seleziona} onNuova={nuova} onEliminata={nuova}
          onRegistraAggiorna={registraAggiorna} testata={testata} className="w-72 shrink-0 border-r" />
      )}

      <div className="relative flex min-w-0 flex-1 flex-col md:pl-6">
        <div className="shrink-0 pb-4">
          <Intestazione titolo="Chat" azioni={(mobile || messaggi.length > 0) && (
            <>
              {mobile && (
                <Button variant="outline" onClick={() => setElencoAperto(true)}><History /> Conversazioni</Button>
              )}
              {messaggi.length > 0 && <Button variant="outline" onClick={nuova}><Plus /> Nuova</Button>}
            </>
          )} />
        </div>

        <div ref={scrollRef} className="-mx-4 flex-1 overflow-y-auto border-t px-4"
          onScroll={() => {
            const el = scrollRef.current;
            if (el) setScorrimentoUtente(el.scrollHeight - el.scrollTop - el.clientHeight >= 80);
          }}>
          {caricaStorico ? (
            <LoadingState className="py-6" height="h-16" />
          ) : messaggi.length === 0 ? (
            <div className="flex min-h-full flex-col items-center justify-center gap-6 py-8">
              <div className="text-center">
                <h2 className="text-lg font-semibold">{config?.titolo ?? "Interroga i tuoi dati"}</h2>
                {config?.descrizione && <p className="mt-1 max-w-sm text-sm text-muted-foreground">{config.descrizione}</p>}
              </div>
              <div className="flex w-full max-w-md flex-col gap-2">
                {(config?.suggerimenti ?? []).map((s) => (
                  <button key={s} type="button"
                    onClick={() => {
                      setInput(s);
                      textareaRef.current?.focus();
                    }}
                    className="rounded-lg border bg-card px-4 py-3 text-left text-sm transition-colors outline-none hover:bg-muted focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50">
                    {s}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-5 py-4 text-sm" aria-live="polite">
              <AnimatePresence mode="popLayout">
                {messaggi.map((m, i) => {
                  const utente = m.role === "user";
                  if (i === messaggi.length - 1 && m.pending && !m.content) return null;
                  return (
                    <motion.div key={i} initial={ridotto ? undefined : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.2, ease: "easeOut" }}
                      className={utente ? "ml-auto w-fit max-w-[85%] rounded-lg bg-muted px-4 py-2.5" : undefined}>
                      <span className="sr-only">{utente ? "Tu:" : "Risposta:"}</span>
                      {utente ? <p className="leading-relaxed break-words whitespace-pre-wrap">{m.content}</p> : <Risposta testo={m.content} />}
                    </motion.div>
                  );
                })}
              </AnimatePresence>

              {inCorso && <Attesa testo={strumento ?? PENSIERI[pensiero]} />}

              {errore && (
                <div className="flex items-center gap-2.5 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2" role="alert">
                  <p className="flex-1 text-destructive">{errore}</p>
                  <Button variant="outline" size="sm" onClick={riprova}><RefreshCw /> Riprova</Button>
                </div>
              )}
            </div>
          )}
        </div>

        {scorrimentoUtente && messaggi.length > 0 && (
          <Button variant="outline" size="icon" aria-label="Vai in fondo"
            className="absolute bottom-28 left-1/2 z-10 -translate-x-1/2 rounded-full shadow-md"
            onClick={() => {
              const el = scrollRef.current;
              if (el) el.scrollTop = el.scrollHeight;
              setScorrimentoUtente(false);
            }}>
            <ChevronDown />
          </Button>
        )}

        <div className="shrink-0 pt-3">
          <div className="rounded-lg border border-input p-1.5 pl-3.5 transition-colors focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50">
            <div className="flex items-end gap-2">
              <textarea
                ref={textareaRef}
                value={input}
                aria-label="Messaggio"
                onChange={(e) => {
                  setInput(e.target.value);
                  e.target.style.height = "auto";
                  e.target.style.height = `${Math.min(e.target.scrollHeight, 160)}px`;
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    invia();
                  }
                }}
                placeholder="Scrivi un messaggio…"
                disabled={inCorso}
                rows={1}
                className="min-h-[44px] max-h-[160px] w-full resize-none border-0 bg-transparent px-0 py-2 text-base outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50"
                style={{ fontSize: "16px" }}
              />
              {inCorso ? (
                <Button variant="destructive" className="size-11" aria-label="Interrompi" onClick={() => abortRef.current?.abort()}>
                  <Square fill="currentColor" />
                </Button>
              ) : (
                <Button className="size-11" aria-label="Invia" onClick={invia} disabled={!input.trim()}>
                  <Send />
                </Button>
              )}
            </div>
          </div>
          <p className="mt-2 text-center text-xs text-muted-foreground">
            L&apos;AI può sbagliare: verifica le informazioni importanti.
          </p>
        </div>
      </div>
    </div>
  );
}
