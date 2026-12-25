"use client";

import { useId, useRef, useState, type ElementType, type ReactNode, type Ref } from "react";
import { AlertTriangle, ChevronDown, Loader2, Paperclip, Send } from "lucide-react";
import { data, dataRelativa } from "../formato";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "../ui/dropdown-menu";
import { Label } from "../ui/label";
import { Textarea } from "../ui/textarea";
import { cn } from "../ui/utils";
import type { Azione, Campi, Campo, Voce } from "./regole";

/** Al posto del campo di testo: `voce` è come si legge a schermo, modifiche comprese.
 *  Riceve anche le voci in sola lettura (`voce.modificabili` senza `corpo`). */
export type Editor = (p: {
  valore: string;
  /** `campo` per scriverne un altro dallo stesso editor: `onCambia(proposta, "oggetto")` */
  onCambia: (valore: string, campo?: Campo) => void;
  voce: Voce;
}) => ReactNode;

const QUANDO = [[1, "A domani"], [3, "Fra 3 giorni"], [7, "Fra una settimana"], [30, "Fra un mese"]] as const;

export function Rimanda({ onScelta, disabled }: { onScelta: (giorni: number) => void; disabled: boolean }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger disabled={disabled} render={<Button variant="outline" />}>
        Rimanda <ChevronDown aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-auto min-w-44">
        {QUANDO.map(([giorni, testo]) => (
          <DropdownMenuItem key={giorni} onClick={() => onScelta(giorni)}>{testo}</DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function quando(v: Voce): string | null {
  if (v.stato === "inviata") return `Inviata ${data(v.inviata_il, "mediaOra")}`;
  if (v.stato === "rimandata" && v.rimandata_al) return `Rimandata al ${data(v.rimandata_al, "media")}`;
  const stato = { scartata: "Scartata, ", errore: "Non inviata, ", rimandata: "Rimandata, ", da_approvare: "" }[v.stato];
  const testo = v.creata_il ? `${stato}preparata ${dataRelativa(v.creata_il)}` : stato.replace(", ", "");
  return testo && testo[0].toUpperCase() + testo.slice(1);
}

function Segnale({ tono, children }: { tono: "warning" | "destructive"; children: ReactNode }) {
  return (
    <div role={tono === "destructive" ? "alert" : undefined}
      className={cn("flex items-start gap-2 rounded-lg border p-3 text-sm wrap-anywhere",
        tono === "warning" ? "border-warning/40 text-warning" : "border-destructive/40 text-destructive")}>
      <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
      <p>{children}</p>
    </div>
  );
}

/** Una riga sola che va a capo: un indirizzo o un oggetto lungo si deve leggere tutto. */
function CampoRiga({ nome, valore, modificabile, onCambia, indirizzo, errore, ref }: {
  nome: string;
  valore: string;
  modificabile: boolean;
  onCambia: (valore: string) => void;
  indirizzo?: boolean;
  /** cosa manca, scritto sotto il campo */
  errore?: string;
  ref?: Ref<HTMLTextAreaElement>;
}) {
  const id = useId();
  if (!modificabile) {
    return valore ? (
      <div className="text-sm">
        <span className="text-muted-foreground">{nome}: </span>
        <span className="wrap-anywhere">{valore}</span>
      </div>
    ) : null;
  }
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{nome}</Label>
      <Textarea ref={ref} id={id} rows={1} value={valore} maxLength={indirizzo ? 2000 : 500}
        aria-invalid={!!errore} aria-describedby={errore ? `${id}-errore` : undefined}
        inputMode={indirizzo ? "email" : undefined} autoCapitalize={indirizzo ? "none" : undefined}
        spellCheck={!indirizzo} className="min-h-0 resize-none wrap-anywhere pointer-coarse:min-h-11"
        onChange={(e) => onCambia(e.target.value.replace(/\n/g, ""))} />
      {errore && <p id={`${id}-errore`} role="alert" className="text-sm text-destructive">{errore}</p>}
    </div>
  );
}

/** Una email per intero e ciò che si può fare. Lo stato (modifiche, richieste) è di <Posta>. */
export function Dettaglio({ voce, campi, sporca, occupato, bloccata, onCampo, onSalva, onAzione, onRimanda, editor, extra, Titolo = "h2" }: {
  voce: Voce;
  /** le modifiche non ancora salvate */
  campi: Campi;
  sporca: boolean;
  /** l'azione in corso, o null */
  occupato: Azione | "salva" | null;
  /** si sta decidendo di questa email: ciò che si scrivesse adesso andrebbe perso */
  bloccata: boolean;
  onCampo: (campo: Campo, valore: string) => void;
  onSalva: () => void;
  onAzione: (azione: Exclude<Azione, "rimanda">) => void;
  onRimanda: (giorni: number) => void;
  editor?: Editor;
  extra?: ReactNode;
  Titolo?: ElementType;
}) {
  const idCorpo = useId();
  const puo = (c: Campo) => voce.modificabili.includes(c);
  const testo = (c: Campo) => campi[c] ?? voce[c] ?? "";
  const corpo = testo("corpo");
  const fermo = occupato !== null;
  const gira = (a: Azione | "salva") => occupato === a && <Loader2 className="animate-spin" aria-hidden="true" />;
  const sottotitolo = quando(voce);
  const campoEmail = useRef<HTMLTextAreaElement>(null);
  // l'email che si è provato a inviare senza indirizzo
  const [senzaIndirizzo, setSenzaIndirizzo] = useState<string | null>(null);
  const manca = puo("email") && !testo("email").trim();

  const approva = () => {
    if (!manca) return onAzione("approva");
    setSenzaIndirizzo(voce.id);
    campoEmail.current?.focus();
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* ferma: nel pannello su mobile accanto c'è la X, che sopra i campi li coprirebbe */}
      <div className="max-h-32 shrink-0 space-y-1 overflow-y-auto border-b p-4 pr-14 lg:pr-4">
        <div className="flex flex-wrap items-center gap-2">
          <Titolo className="min-w-0 text-base font-semibold wrap-anywhere">{voce.destinatario}</Titolo>
          {voce.etichetta && <Badge variant="outline">{voce.etichetta}</Badge>}
        </div>
        {sottotitolo && <p className="text-sm text-muted-foreground">{sottotitolo}</p>}
      </div>

      {/* key: un'altra email riparte dall'alto, e l'editor dell'app riparte da capo */}
      <fieldset key={voce.id} disabled={bloccata} className="min-h-0 min-w-0 flex-1 space-y-4 overflow-y-auto p-4">
        {voce.errore && <Segnale tono="destructive">{voce.errore}</Segnale>}
        {voce.avviso && <Segnale tono="warning">{voce.avviso}</Segnale>}

        <CampoRiga nome="A" indirizzo valore={testo("email")} modificabile={puo("email")} onCambia={(v) => onCampo("email", v)}
          ref={campoEmail} errore={manca && senzaIndirizzo === voce.id ? "Scrivi l'indirizzo prima di inviare" : undefined} />
        <CampoRiga nome="Copia a" indirizzo valore={testo("cc")} modificabile={puo("cc")} onCambia={(v) => onCampo("cc", v)} />
        <CampoRiga nome="Oggetto" valore={testo("oggetto")} modificabile={puo("oggetto")} onCambia={(v) => onCampo("oggetto", v)} />

        {editor ? (
          editor({ valore: corpo, onCambia: (v, campo = "corpo") => onCampo(campo, v), voce: { ...voce, ...campi } })
        ) : puo("corpo") ? (
          <div className="space-y-1.5">
            <Label htmlFor={idCorpo}>Testo</Label>
            <Textarea id={idCorpo} value={corpo} maxLength={100_000} onChange={(e) => onCampo("corpo", e.target.value)}
              className="min-h-64 leading-relaxed wrap-anywhere" />
          </div>
        ) : (
          <p className="border-t pt-4 text-sm leading-relaxed whitespace-pre-wrap wrap-anywhere">{corpo || "Nessun testo"}</p>
        )}

        {voce.allegati.length > 0 && (
          <ul aria-label="Allegati" className="space-y-1 text-sm">
            {voce.allegati.map((a) => (
              <li key={a} className="flex items-start gap-1.5">
                <Paperclip size={14} className="mt-0.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="wrap-anywhere">{a}</span>
              </li>
            ))}
          </ul>
        )}

        {voce.dettagli.length > 0 && (
          <dl className="grid gap-x-6 gap-y-2 border-t pt-4 text-sm sm:grid-cols-2">
            {voce.dettagli.map((d, i) => (
              <div key={i} className="min-w-0">
                <dt className="text-muted-foreground">{d.nome}</dt>
                <dd className="wrap-anywhere">
                  {d.url ? (
                    <a href={d.url} target="_blank" rel="noopener noreferrer"
                      className="inline-flex items-center text-primary underline underline-offset-2 pointer-coarse:min-h-11">{d.valore}</a>
                  ) : d.valore}
                </dd>
              </div>
            ))}
          </dl>
        )}

        {extra}
      </fieldset>

      {(voce.azioni.length > 0 || sporca) && (
        <div className="flex flex-wrap items-center gap-2 border-t p-4">
          {voce.azioni.includes("approva") && (
            <Button disabled={fermo} onClick={approva}>
              {gira("approva") || <Send aria-hidden="true" />} Approva e invia
            </Button>
          )}
          {voce.azioni.includes("ripristina") && (
            <Button disabled={fermo} onClick={() => onAzione("ripristina")}>{gira("ripristina")} Rimetti da approvare</Button>
          )}
          {sporca && <Button variant="outline" disabled={fermo} onClick={onSalva}>{gira("salva")} Salva</Button>}
          {voce.azioni.includes("rimanda") && <Rimanda disabled={fermo} onScelta={onRimanda} />}
          {voce.azioni.includes("scarta") && (
            <Button variant="ghost" disabled={fermo} onClick={() => onAzione("scarta")}>{gira("scarta")} Scarta</Button>
          )}
          {sporca && <span className="text-sm text-muted-foreground" role="status">Modifiche non salvate</span>}
        </div>
      )}
    </div>
  );
}
