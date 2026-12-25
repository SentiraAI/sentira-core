"use client";

import { Suspense, useCallback, useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertTriangle, Mail, Search, Send, X } from "lucide-react";
import { toast } from "sonner";
import { ApiError, createClient, getJson, messaggio, postJson } from "../api/cliente";
import { dataRelativa, plurale } from "../formato";
import { Intestazione } from "../layout/Intestazione";
import { aggiornaConteggi } from "../layout/useConteggio";
import { Conferma } from "../ui/Conferma";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Sheet, SheetContent, SheetTitle } from "../ui/sheet";
import { EmptyState, ErrorState, LoadingState } from "../ui/stati";
import { Textarea } from "../ui/textarea";
import { cn } from "../ui/utils";
import { Dettaglio, Rimanda, type Editor } from "./Dettaglio";
import {
  altraPagina, aSchermo, azioniComuni, daSalvare, destinatari, dopoSalvataggio, esitoIgnoto, letta, scritti, scrivi, vicina,
  type Azione, type Campo, type Modifiche, type Stato, type Voce,
} from "./regole";

const API = "/api/posta";
const PASSO = 50;
const MASSIMO = 500; // quante ne dà il server in una volta

interface Risposta { righe: Voce[]; totale: number; conteggi: Record<Stato, number>; azioni: Azione[] }
type Corpo = { motivo?: string; giorni?: number };

const SCHEDE: { id: Stato; label: string; vuoto: string; spiega: string }[] = [
  { id: "da_approvare", label: "Da approvare", vuoto: "Niente da approvare", spiega: "Le nuove email compaiono qui appena sono pronte." },
  { id: "errore", label: "Non inviate", vuoto: "Nessun invio fallito", spiega: "Qui finiscono le email approvate che non sono partite." },
  { id: "rimandata", label: "Rimandate", vuoto: "Nessuna email rimandata", spiega: "Qui aspettano quelle che hai deciso di vedere più avanti." },
  { id: "inviata", label: "Inviate", vuoto: "Nessuna email inviata", spiega: "Quelle che approvi compaiono qui dopo l'invio." },
  { id: "scartata", label: "Scartate", vuoto: "Nessuna email scartata", spiega: "Quelle che scarti restano qui." },
];

const FATTO: Record<Azione, [una: string, uno: string, molte: string]> = {
  approva: ["Email inviata", "email inviata", "email inviate"],
  scarta: ["Email scartata", "email scartata", "email scartate"],
  rimanda: ["Email rimandata", "email rimandata", "email rimandate"],
  ripristina: ["Email di nuovo da approvare", "email di nuovo da approvare", "email di nuovo da approvare"],
};

function perche(e: unknown, azione: Azione): string {
  if (azione === "approva" && esitoIgnoto(e instanceof ApiError ? e.status : null))
    return "Non so se l'email è partita: guarda fra le inviate prima di riprovare";
  return messaggio(e, "Operazione non riuscita");
}

const LARGO = "(min-width: 1024px)"; // `lg`: elenco e dettaglio affiancati
const useLargo = () => useSyncExternalStore(
  (f) => { const q = window.matchMedia(LARGO); q.addEventListener("change", f); return () => q.removeEventListener("change", f); },
  () => window.matchMedia(LARGO).matches,
  () => true,
);

/** L'elenco di uno stato. Cambiando ricerca o quantità resta a schermo quello di prima;
 *  cambiando stato no: sarebbero email di un'altra scheda. */
function useElenco(stato: Stato | null, cerca: string, limite: number) {
  const [giro, setGiro] = useState(0);
  const [risposta, setRisposta] = useState<{ stato: Stato; dati: Risposta } | null>(null);
  const [guasto, setGuasto] = useState<{ chiave: string; testo: string } | null>(null);
  const url = stato && `${API}?${new URLSearchParams({ stato, cerca, limite: String(limite) })}`;
  const chiave = `${giro}:${url}`;

  useEffect(() => {
    if (!url || !stato) return;
    const ctrl = new AbortController();
    getJson<Risposta>(url, { signal: ctrl.signal })
      .then((dati) => { setRisposta({ stato, dati }); setGuasto(null); })
      .catch((e) => { if ((e as Error).name !== "AbortError") setGuasto({ chiave: `${giro}:${url}`, testo: messaggio(e, "Riprova fra poco") }); });
    return () => ctrl.abort();
  }, [url, stato, giro]);

  return {
    /** i contatori valgono anche mentre si carica un'altra scheda */
    ultima: risposta?.dati ?? null,
    dati: risposta && risposta.stato === stato ? risposta.dati : null,
    guasto: guasto?.chiave === chiave ? guasto.testo : null,
    rileggi: useCallback(() => setGiro((g) => g + 1), []),
    cambiaRighe: useCallback((f: (righe: Voce[]) => Voce[]) =>
      setRisposta((r) => r && { ...r, dati: { ...r.dati, righe: f(r.dati.righe) } }), []),
  };
}

export interface PostaProps {
  titolo: string;
  descrizione?: ReactNode;
  /** Un blocco dell'app nel dettaglio. `ricarica` rilegge la voce dopo un'azione dell'app;
   *  `salva` salva prima le modifiche a schermo (es. per un invio di prova) e solleva se non riesce. */
  extra?: (voce: Voce, ricarica: () => void, salva: () => Promise<void>) => ReactNode;
  editor?: Editor;
  /** Nella conferma, al posto di «Parte subito e non si può annullare.»: es. un invio simulato. */
  avvisoInvio?: string;
  /** Schede in più dell'app, dopo gli stati. */
  schede?: { id: string; label: string; conteggio?: number; contenuto: ReactNode }[];
}

/** Le email preparate dal sistema: si leggono, si correggono, si approvano. Il server è
 *  `sentira_core.posta.crea_posta`. `?id=` apre una voce, da qualunque scheda. */
export function Posta(props: PostaProps) {
  // Suspense: senza, useSearchParams ferma l'export statico della pagina
  return <Suspense fallback={<LoadingState rows={4} height="h-20" />}><Pagina {...props} /></Suspense>;
}

function Pagina({ titolo, descrizione, extra, editor, avvisoInvio, schede = [] }: PostaProps) {
  const idUrl = useSearchParams().get("id");
  const router = useRouter();
  const largo = useLargo();
  const idMotivo = useId();
  // null finché non si sa in quale scheda sta la voce di ?id=
  const [scheda, setScheda] = useState<string | null>(idUrl ? null : "da_approvare");
  const [scritto, setScritto] = useState("");
  const [cerca, setCerca] = useState("");
  const [limite, setLimite] = useState(PASSO);
  const [aperta, setAperta] = useState<Voce | null>(null);
  const [modifiche, setModifiche] = useState<Modifiche | null>(null);
  const [scelte, setScelte] = useState<Set<string>>(new Set());
  const [occupato, setOccupato] = useState<Azione | "salva" | null>(null);
  // le email di cui si sta decidendo: finché non c'è l'esito non ci si scrive
  const [bloccate, setBloccate] = useState<string[]>([]);
  const [avanzamento, setAvanzamento] = useState<string | null>(null);
  const [fallite, setFallite] = useState<{ nome: string; errore: string }[]>([]);
  const [inAttesa, setInAttesa] = useState<{ aperto: boolean; poi: () => void }>({ aperto: false, poi: () => {} });
  const [domanda, setDomanda] = useState<{ aperta: boolean; azione: "approva" | "scarta"; voci: Voce[]; massa: boolean }>(
    { aperta: false, azione: "approva", voci: [], massa: false });
  const [motivo, setMotivo] = useState("");

  const stato = SCHEDE.find((s) => s.id === scheda);
  const { ultima, dati, guasto, rileggi, cambiaRighe } = useElenco(stato?.id ?? null, cerca, limite);
  const righe = dati?.righe ?? [];
  // con lo schermo largo il dettaglio non resta mai vuoto: vale la prima
  const voce = aperta ? (righe.find((r) => r.id === aperta.id) ?? aperta) : largo ? (righe[0] ?? null) : null;
  const campi = voce ? scritti(voce, modifiche) : {};
  const cambiati = voce ? daSalvare(voce, campi) : {};
  const sporca = Object.keys(cambiati).length > 0;
  const selezionate = righe.filter((r) => scelte.has(r.id));
  const inMassa = azioniComuni(selezionate);
  const sporcaScelta = sporca && selezionate.some((v) => v.id === voce?.id);
  const selezionabili = righe.filter((r) => r.azioni.length > 0);
  const aSchermoOra = useRef(voce);
  useEffect(() => { aSchermoOra.current = voce; });

  useEffect(() => {
    if (!idUrl) return;
    let annullato = false;
    getJson<Voce>(`${API}/${encodeURIComponent(idUrl)}`)
      .then((v) => {
        // `?id=conteggi` risponde, ma non è un'email
        if (v?.id !== idUrl) throw new ApiError(404, "Email non trovata");
        if (!annullato) { setScheda(v.stato); setAperta(v); }
      })
      .catch((e) => {
        if (annullato) return;
        toast.error(e instanceof ApiError && e.status === 404 ? "L'email del link non c'è più" : messaggio(e, "Impossibile aprire l'email del link"));
        setScheda((s) => s ?? "da_approvare");
      })
      .finally(() => {
        if (annullato) return;
        // via dall'indirizzo: lo stesso link deve poterla riaprire
        const p = new URLSearchParams(window.location.search);
        p.delete("id");
        window.history.replaceState(null, "", `${window.location.pathname}${p.size ? `?${p}` : ""}`);
      });
    return () => { annullato = true; };
  }, [idUrl]);

  useEffect(() => {
    const t = setTimeout(() => { setCerca(scritto.trim()); setLimite(PASSO); }, 300);
    return () => clearTimeout(t);
  }, [scritto]);

  useEffect(() => {
    if (!sporca) return;
    const ferma = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", ferma);
    return () => window.removeEventListener("beforeunload", ferma);
  }, [sporca]);

  // I link dell'app cambiano pagina senza passare da beforeunload. In cattura, prima di next/link.
  useEffect(() => {
    if (!sporca) return;
    const ferma = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const link = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (!link || link.hasAttribute("download") || (link.target && link.target !== "_self")) return;
      const verso = altraPagina(link.href, window.location.href);
      if (!verso) return;
      e.preventDefault();
      e.stopPropagation();
      setInAttesa({ aperto: true, poi: () => { setModifiche(null); router.push(verso); } });
    };
    window.addEventListener("click", ferma, true);
    return () => window.removeEventListener("click", ferma, true);
  }, [sporca, router]);

  /** `poi` subito, o dopo aver chiesto se perdere le modifiche. A buttarle è `poi`, quando
   *  riesce: fino ad allora si può sempre tornare indietro. */
  const prova = (poi: () => void, tocca = sporca) => (tocca ? setInAttesa({ aperto: true, poi }) : poi());

  const vaiA = (id: string) => {
    if (id === scheda) return;
    prova(() => { setModifiche(null); setScheda(id); setAperta(null); setScelte(new Set()); setFallite([]); setScritto(""); setCerca(""); setLimite(PASSO); });
  };

  const scriviCampo = (campo: Campo, valore: string) => {
    // un editor può rispondere tardi (una riscrittura): a schermo può esserci un'altra email,
    // o la stessa già salvata, e si riparte da quella
    const ora = aSchermoOra.current;
    if (!voce || ora?.id !== voce.id) return;
    setAperta((a) => a ?? ora);
    setModifiche((m) => scrivi(ora, m, campo, valore));
  };

  /** La voce com'è adesso sul server, nell'elenco e nel dettaglio. */
  const sostituisci = (v: Voce) => {
    cambiaRighe((r) => r.map((x) => (x.id === v.id ? v : x)));
    setAperta((a) => (a?.id === v.id ? v : a));
  };

  /** Rilegge elenco e contatori, e quella voce anche se dall'elenco è uscita. */
  const aggiorna = (id?: string) => {
    rileggi();
    aggiornaConteggi();
    if (id) getJson<Voce>(`${API}/${encodeURIComponent(id)}`).then(sostituisci).catch(() => {});
  };

  const ricarica = () => {
    if (largo && voce) setAperta((a) => a ?? voce);
    aggiorna(voce?.id);
  };

  const salva = async () => {
    if (!voce || !sporca) return;
    const res = await createClient().patch(`${API}/${encodeURIComponent(voce.id)}`, { ...cambiati, letto: letta(voce, modifiche) });
    const salvata: Voce = await res.json();
    sostituisci(salvata);
    setModifiche((m) => dopoSalvataggio(m, modifiche, salvata));
    rileggi(); // un elenco chiesto prima del salvataggio arriverebbe col testo vecchio
  };

  const salvaBozza = async () => {
    setOccupato("salva");
    try {
      await salva();
      toast.success("Modifiche salvate");
    } catch (e) {
      toast.error(messaggio(e, "Modifiche non salvate"));
      aggiorna(voce?.id); // può essere cambiata: si rivede com'è adesso
    } finally {
      setOccupato(null);
    }
  };

  const decidi = async (v: Voce, azione: Azione, corpo: Corpo) => {
    setAperta(v);
    setOccupato(azione);
    setBloccate([v.id]);
    try {
      const dopo = await postJson<Voce>(`${API}/${encodeURIComponent(v.id)}/${azione}`,
        azione === "approva" ? { campi: aSchermo(v, scritti(v, modifiche)), letto: letta(v, modifiche) } : corpo);
      // partita, ma non a tutti: è l'app a dirlo in `errore`
      if (azione === "approva" && dopo.errore) toast.warning(dopo.errore, { duration: 15000 });
      else toast.success(azione === "approva" ? `Email inviata a ${v.destinatario}` : FATTO[azione][0]);
      setModifiche((m) => (m?.id === v.id ? null : m));
      setAperta((a) => (a?.id === v.id ? (largo ? vicina(righe, v.id) : null) : a));
      cambiaRighe((r) => r.filter((x) => x.id !== v.id));
      aggiorna();
    } catch (e) {
      toast.error(perche(e, azione), { duration: 10000 });
      aggiorna(v.id);
    } finally {
      setOccupato(null);
      setBloccate([]);
    }
  };

  const decidiInsieme = async (voci: Voce[], azione: Azione, corpo: Corpo) => {
    setOccupato(azione);
    setBloccate(voci.map((v) => v.id));
    setFallite([]);
    const perse: typeof fallite = [];
    const riuscite = new Set<string>();
    let fatte = 0;
    // a gruppi: cento invii in una richiesta sola superano il tempo massimo del proxy
    for (let i = 0; i < voci.length; i += 10) {
      const gruppo = voci.slice(i, i + 10);
      setAvanzamento(`${i} di ${voci.length}`);
      try {
        const r = await postJson<{ fatte: number; fallite: { id: string; errore: string }[] }>(`${API}/insieme`,
          { ...corpo, azione, ids: gruppo.map((v) => v.id),
            ...(azione === "approva" && {
              campi: Object.fromEntries(gruppo.map((v) => [v.id, aSchermo(v, scritti(v, modifiche))])),
              letto: Object.fromEntries(gruppo.map((v) => [v.id, letta(v, modifiche)])),
            }) });
        fatte += r.fatte;
        const no = new Set(r.fallite.map((f) => f.id));
        for (const v of gruppo) if (!no.has(v.id)) riuscite.add(v.id);
        perse.push(...r.fallite.map((f) => ({ nome: voci.find((v) => v.id === f.id)?.destinatario ?? f.id, errore: f.errore })));
      } catch (e) {
        const testo = perche(e, azione);
        perse.push(...gruppo.map((v) => ({ nome: v.destinatario, errore: testo })));
        const resto = voci.length - i - gruppo.length;
        if (resto > 0) perse.push({ nome: plurale(resto, "altra email", "altre email"), errore: "non elaborate, mi sono fermato prima" });
        break;
      }
    }
    if (fatte) toast.success(plurale(fatte, FATTO[azione][1], FATTO[azione][2]));
    setFallite(perse);
    setAvanzamento(null);
    setOccupato(null);
    setBloccate([]);
    // solo ciò di cui ci si è occupati: su un'altra email si può star scrivendo
    setModifiche((m) => (m && riuscite.has(m.id) ? null : m));
    setAperta((a) => (a && riuscite.has(a.id) ? null : a));
    setScelte((s) => new Set([...s].filter((id) => !voci.some((v) => v.id === id))));
    aggiorna(voce && voci.some((v) => v.id === voce.id) && !riuscite.has(voce.id) ? voce.id : undefined);
  };

  const chiedi = (azione: "approva" | "scarta", voci: Voce[], massa: boolean) => {
    setMotivo(""); // quello scritto per un'altra email
    setDomanda({ aperta: true, azione, voci, massa });
  };
  const conferma = () => {
    const corpo = domanda.azione === "scarta" && motivo.trim() ? { motivo: motivo.trim() } : {};
    return domanda.massa ? decidiInsieme(domanda.voci, domanda.azione, corpo) : decidi(domanda.voci[0], domanda.azione, corpo);
  };

  const conteggi = ultima?.conteggi;
  const visibili = SCHEDE.filter((s) =>
    s.id === scheda || (s.id === "errore" ? !!conteggi?.errore
      : s.id === "rimandata" ? !!conteggi?.rimandata || ultima?.azioni.includes("rimanda") : true));
  const altre = Math.min((dati?.totale ?? 0) - righe.length, PASSO);
  const inviando = domanda.azione === "approva";
  const conAvviso = domanda.massa ? domanda.voci.filter((v) => v.avviso).length : 0;
  const prima = domanda.voci[0];
  const indirizzo = prima && !domanda.massa ? aSchermo(prima, scritti(prima, modifiche)).email : null;
  const siPerdono = !inviando && sporca && domanda.voci.some((v) => v.id === voce?.id);

  const dettaglio = (Titolo?: typeof SheetTitle) => voce && (
    <Dettaglio voce={voce} campi={campi} sporca={sporca} occupato={occupato} bloccata={bloccate.includes(voce.id)} Titolo={Titolo} editor={editor}
      extra={extra?.(voce, ricarica, salva)} onCampo={scriviCampo} onSalva={salvaBozza}
      onAzione={(a) => (a === "ripristina" ? prova(() => void decidi(voce, a, {})) : chiedi(a, [voce], false))}
      onRimanda={(giorni) => prova(() => void decidi(voce, "rimanda", { giorni }))} />
  );

  return (
    <div className="space-y-4">
      <Intestazione titolo={titolo} descrizione={descrizione} />

      <div className="flex gap-1 overflow-x-auto border-b" role="group" aria-label="Schede">
        {[...visibili.map((s) => ({ id: s.id as string, label: s.label, conteggio: conteggi?.[s.id] })), ...schede].map((s) => (
          <button key={s.id} type="button" aria-pressed={scheda === s.id} onClick={() => vaiA(s.id)}
            className={cn(
              "flex shrink-0 items-center gap-1.5 border-b-2 border-transparent px-3 py-2 text-sm text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset pointer-coarse:min-h-11",
              scheda === s.id && "border-primary font-medium text-foreground")}>
            {s.label}
            {s.conteggio !== undefined && <span className="rounded-full bg-muted px-1.5 text-xs tabular-nums">{s.conteggio}</span>}
          </button>
        ))}
      </div>

      {fallite.length > 0 && (
        <div role="alert" className="flex items-start gap-2 rounded-lg border border-destructive/40 p-3 text-sm">
          <AlertTriangle size={16} className="mt-0.5 shrink-0 text-destructive" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="font-medium text-destructive">Non tutte sono andate a buon fine</p>
            <ul className="mt-1 max-h-48 space-y-1 overflow-y-auto wrap-anywhere">
              {fallite.map((f, i) => <li key={i}><span className="font-medium">{f.nome}</span>: {f.errore}</li>)}
            </ul>
          </div>
          <Button variant="ghost" size="icon-sm" aria-label="Chiudi l'avviso" onClick={() => setFallite([])}><X aria-hidden="true" /></Button>
        </div>
      )}

      {scheda !== null && !stato ? (
        schede.find((s) => s.id === scheda)?.contenuto
      ) : guasto ? (
        <ErrorState title="Impossibile caricare le email" body={guasto} onRetry={rileggi} />
      ) : !dati || !stato ? (
        <LoadingState rows={4} height="h-20" />
      ) : righe.length === 0 && !cerca && !scritto && !voce ? (
        <EmptyState icon={Mail} title={stato.vuoto} body={stato.spiega} />
      ) : (
        // affiancati, ciascuno scorre per conto suo: i bottoni restano sempre a vista.
        // 15rem: testata, titolo, schede e margini sopra e sotto.
        <div className="grid gap-4 lg:h-[calc(100dvh-15rem)] lg:min-h-[28rem] lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <section aria-label="Elenco" className="flex min-h-0 flex-col overflow-hidden rounded-xl border bg-card">
            <div className="space-y-2 border-b p-3">
              <div className="relative">
                <Search size={14} className="absolute top-1/2 left-2.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                <Input type="search" aria-label="Cerca fra le email" placeholder="Cerca" maxLength={200} className="pl-8"
                  value={scritto} onChange={(e) => setScritto(e.target.value)} />
              </div>
              {selezionabili.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <label className="flex items-center gap-2 text-sm pointer-coarse:min-h-11">
                    <input type="checkbox" className="size-4 accent-primary" disabled={occupato !== null}
                      checked={selezionate.length === selezionabili.length}
                      ref={(el) => { if (el) el.indeterminate = selezionate.length > 0 && selezionate.length < selezionabili.length; }}
                      onChange={(e) => setScelte(new Set(e.target.checked ? selezionabili.map((r) => r.id) : []))} />
                    {selezionate.length ? plurale(selezionate.length, "selezionata", "selezionate") : "Seleziona tutte"}
                  </label>
                  {inMassa.includes("approva") && (
                    <Button variant="outline" disabled={occupato !== null} onClick={() => chiedi("approva", selezionate, true)}>
                      <Send aria-hidden="true" /> Approva e invia
                    </Button>
                  )}
                  {inMassa.includes("ripristina") && (
                    <Button variant="outline" disabled={occupato !== null} onClick={() => prova(() => void decidiInsieme(selezionate, "ripristina", {}), sporcaScelta)}>
                      Rimetti da approvare
                    </Button>
                  )}
                  {inMassa.includes("rimanda") && (
                    <Rimanda disabled={occupato !== null} onScelta={(giorni) => prova(() => void decidiInsieme(selezionate, "rimanda", { giorni }), sporcaScelta)} />
                  )}
                  {inMassa.includes("scarta") && (
                    <Button variant="ghost" disabled={occupato !== null} onClick={() => chiedi("scarta", selezionate, true)}>Scarta</Button>
                  )}
                  {avanzamento && <span role="status" className="text-sm text-muted-foreground tabular-nums">{avanzamento}</span>}
                </div>
              )}
            </div>

            {righe.length === 0 ? (
              <EmptyState icon={Search} className="m-3" title={cerca ? `Nessuna email con «${cerca}»` : stato.vuoto}
                action={cerca ? <Button variant="outline" size="sm" onClick={() => setScritto("")}>Azzera la ricerca</Button> : undefined} />
            ) : (
              <div className="min-h-0 flex-1 overflow-y-auto">
                <ul>
                  {righe.map((r) => (
                    <Riga key={r.id} voce={r} attiva={largo && r.id === voce?.id} scelta={scelte.has(r.id)}
                      onScegli={() => setScelte((s) => { const n = new Set(s); if (!n.delete(r.id)) n.add(r.id); return n; })}
                      onApri={() => { if (r.id !== voce?.id) prova(() => { setModifiche(null); setAperta(r); }); }} />
                  ))}
                </ul>
                {altre > 0 && (
                  <div className="p-3 text-center text-sm text-muted-foreground">
                    {limite < MASSIMO
                      ? <Button variant="outline" onClick={() => setLimite((l) => l + PASSO)}>Mostra altre {altre}</Button>
                      : "Ce ne sono altre più vecchie: usa la ricerca per trovarle."}
                  </div>
                )}
              </div>
            )}
          </section>

          {largo && (
            <section aria-label="Email aperta" className="flex min-h-0 flex-col overflow-hidden rounded-xl border bg-card">
              {dettaglio() || <p className="m-auto p-8 text-center text-sm text-muted-foreground">Scegli un&apos;email dall&apos;elenco.</p>}
            </section>
          )}
        </div>
      )}

      {!largo && (
        <Sheet open={!!voce && !!stato} onOpenChange={(o) => { if (!o && !occupato) prova(() => { setModifiche(null); setAperta(null); }); }}>
          <SheetContent className="gap-0 data-[side=right]:w-full data-[side=right]:sm:max-w-xl">{dettaglio(SheetTitle)}</SheetContent>
        </Sheet>
      )}

      <Conferma open={domanda.aperta} onOpenChange={(o) => setDomanda((d) => ({ ...d, aperta: o }))} onConferma={conferma}
        distruttiva={!inviando}
        etichetta={inviando ? "Approva e invia" : "Scarta"}
        titolo={<span className="leading-snug wrap-anywhere">
          {domanda.massa
            ? `${inviando ? "Inviare" : "Scartare"} ${plurale(domanda.voci.length, "email", "email")}?`
            : `${inviando ? "Inviare l'email a" : "Scartare l'email per"} ${prima?.destinatario}?`}
        </span>}
        descrizione={<span className="wrap-anywhere">
          {inviando && indirizzo && <>All&apos;indirizzo <strong className="text-foreground">{indirizzo}</strong>. </>}
          {inviando && (avvisoInvio ?? `${domanda.massa ? "Partono" : "Parte"} subito e non si può annullare.`)}
          {siPerdono && "Le modifiche non salvate vanno perse."}
        </span>}>
        {domanda.massa && (
          <ul aria-label="Destinatari" className="space-y-1 wrap-anywhere">
            {destinatari(domanda.voci.map((v) => ({ ...v, ...scritti(v, modifiche) })), inviando).map((d, i) => <li key={i}>{d}</li>)}
          </ul>
        )}
        {inviando && conAvviso > 0 && (
          <p className="text-warning">
            {conAvviso === 1 ? "Una ha un avviso e non parte: va aperta e controllata." : `${conAvviso} hanno un avviso e non partono: vanno aperte e controllate.`}
          </p>
        )}
        {!inviando && (
          <div className="space-y-1.5">
            <Label htmlFor={idMotivo}>Motivo (facoltativo)</Label>
            <Textarea id={idMotivo} value={motivo} maxLength={1000} onChange={(e) => setMotivo(e.target.value)} />
          </div>
        )}
        {avanzamento && <p role="status" className="text-sm text-muted-foreground tabular-nums">{avanzamento}</p>}
      </Conferma>

      <Conferma open={inAttesa.aperto} onOpenChange={(o) => setInAttesa((a) => ({ ...a, aperto: o }))}
        titolo="Hai modifiche non salvate" descrizione="Se continui, ciò che hai cambiato in questa email va perso."
        etichetta="Continua senza salvare" distruttiva onConferma={() => inAttesa.poi()} />
    </div>
  );
}

function Riga({ voce, attiva, scelta, onScegli, onApri }: {
  voce: Voce;
  attiva: boolean;
  scelta: boolean;
  onScegli: () => void;
  onApri: () => void;
}) {
  const quando = voce.inviata_il ?? voce.creata_il;
  return (
    // la barra a sinistra dice quale è aperta: lo sfondo da solo si vede appena
    <li className={cn("flex border-b last:border-b-0", attiva && "bg-muted shadow-[inset_3px_0_0_var(--primary)]")}>
      {voce.azioni.length > 0 && (
        <label className="flex shrink-0 justify-center pt-3.5 pl-4 pointer-coarse:w-11 pointer-coarse:pl-0">
          <input type="checkbox" className="size-4 accent-primary" checked={scelta} onChange={onScegli} aria-label={`Seleziona ${voce.destinatario}`} />
        </label>
      )}
      <button type="button" onClick={onApri} aria-current={attiva || undefined}
        className="min-w-0 flex-1 space-y-0.5 px-3 py-3 text-left text-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
        <span className="flex items-baseline justify-between gap-3">
          <span className="truncate font-medium">{voce.destinatario}</span>
          {quando && <span className="shrink-0 text-xs text-muted-foreground">{dataRelativa(quando)}</span>}
        </span>
        <span className="block truncate text-muted-foreground">{voce.oggetto || "Senza oggetto"}</span>
        {(voce.etichetta || voce.avviso || voce.errore) && (
          <span className="flex flex-wrap items-center gap-2 pt-1 text-xs">
            {voce.etichetta && <Badge variant="outline">{voce.etichetta}</Badge>}
            {voce.errore ? <Segno testo={voce.stato === "inviata" ? "Non a tutti" : "Invio non riuscito"} className="text-destructive" />
              : voce.avviso && <Segno testo="Da controllare" className="text-warning" />}
          </span>
        )}
      </button>
    </li>
  );
}

function Segno({ testo, className }: { testo: string; className: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1", className)}>
      <AlertTriangle size={12} aria-hidden="true" /> {testo}
    </span>
  );
}
