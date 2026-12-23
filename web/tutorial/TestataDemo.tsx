"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { GraduationCap, RotateCcw } from "lucide-react";
import { createClient, messaggio } from "../api/cliente";
import { Button } from "../ui/button";
import { Conferma } from "../ui/Conferma";
import { Tutorial, type Passo } from "./Tutorial";

/** In testata (`testata` del Guscio) finché l'app è una demo: l'avviso, il tutorial (che si propone da
 *  solo la prima volta su ogni browser) e il ripristino dei dati di esempio, con
 *  `POST /api/demo/ripristina` dell'app. `chiave`: dove il browser ricorda che il giro
 *  è già stato visto; `ripristino`: cosa succede ai dati, detto prima di confermare. */
export function TestataDemo({ passi, chiave, ripristino: descrizione }: {
  passi: Passo[];
  chiave: string;
  ripristino: string;
}) {
  const [passo, setPasso] = useState<number | null>(null);
  const [ripristino, setRipristino] = useState(false);

  useEffect(() => {
    if (!localStorage.getItem(chiave)) setPasso(0);
  }, [chiave]);

  function cambiaPasso(p: number | null) {
    if (p === null) localStorage.setItem(chiave, "1");
    setPasso(p);
  }

  async function ripristina() {
    try {
      await createClient().post("/api/demo/ripristina");
      toast.success("Demo ripristinata");
      window.location.reload();
    } catch (e) {
      toast.error(messaggio(e, "Ripristino non riuscito"));
    }
  }

  return (
    <>
      <span className="hidden text-xs text-muted-foreground xl:inline">Demo · dati di esempio inventati</span>
      <Button variant="outline" size="sm" onClick={() => setPasso(0)}>
        <GraduationCap size={14} /> Tutorial
      </Button>
      <Button variant="ghost" size="sm" onClick={() => setRipristino(true)} aria-label="Ripristina demo">
        <RotateCcw size={14} /> <span className="hidden md:inline">Ripristina demo</span>
      </Button>
      <Conferma
        open={ripristino}
        onOpenChange={setRipristino}
        titolo="Ripristinare la demo?"
        descrizione={descrizione}
        etichetta="Ripristina"
        distruttiva
        onConferma={ripristina}
      />
      <Tutorial passi={passi} passo={passo} onPasso={cambiaPasso} />
    </>
  );
}
