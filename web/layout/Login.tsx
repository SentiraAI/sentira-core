"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { motion, useReducedMotion } from "motion/react";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { ApiError, createClient, messaggio } from "../api";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Label } from "../ui/label";

/** Gli stati per cui il testo della risposta non va bene qui: il 401 del client comune
 *  dice «Sessione scaduta», il 500 di FastAPI è in inglese. Gli altri (503 «accesso non
 *  configurato», rete assente) dicono già cosa succede. */
const ERRORI: Record<number, string> = {
  401: "Password errata. Riprova.",
  429: "Troppi tentativi. Riprova tra un minuto.",
  500: "Errore del server. Riprova più tardi.",
};

/** La pagina di login: una password, un bottone. Il cookie, la firma e la durata li
 *  decide il backend (sentira_core.auth); qui solo la chiamata e i messaggi, compreso
 *  il limite di 5 tentativi al minuto. */
export function Login({ logo, titolo, sottotitolo }: {
  /** il logo del prodotto, già dimensionato */
  logo: ReactNode;
  titolo: string;
  sottotitolo: string;
}) {
  const router = useRouter();
  const shouldReduce = useReducedMotion();
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [shake, setShake] = useState(0);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      await createClient().post("/api/auth/login", { password });
      router.replace("/");
    } catch (err) {
      const noto = err instanceof ApiError ? ERRORI[err.status] : undefined;
      setError(noto ?? messaggio(err, "Accesso non riuscito. Riprova."));
      setShake((s) => s + 1);
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center overflow-x-clip p-4">
      <motion.div
        key={shake}
        animate={shake > 0 && !shouldReduce ? { x: [0, -10, 10, -8, 8, -4, 4, 0] } : undefined}
        transition={{ duration: 0.4, ease: "easeOut" }}
        className="w-full max-w-sm"
      >
        <div className="rounded-xl border bg-card">
          <div className="px-6 pt-8 pb-4 text-center">
            {logo}
            <h1 className="font-display text-3xl">{titolo}</h1>
            <p className="mt-1 text-sm text-muted-foreground">{sottotitolo}</p>
          </div>

          <div className="px-6 pb-8">
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="password">Password</Label>
                <div className="relative">
                  <Input
                    id="password"
                    type={show ? "text" : "password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoFocus
                    autoComplete="current-password"
                    aria-invalid={!!error}
                    aria-describedby={error ? "login-errore" : undefined}
                    className="pr-11"
                  />
                  <button
                    type="button"
                    onClick={() => setShow((s) => !s)}
                    className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-lg text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                    aria-label={show ? "Nascondi password" : "Mostra password"}
                  >
                    {show ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </div>

              {error && (
                <p id="login-errore" className="text-sm text-destructive" role="alert">
                  {error}
                </p>
              )}

              <Button type="submit" className="w-full" disabled={loading}>
                {loading ? (
                  <>
                    <Loader2 size={16} className="animate-spin" />
                    Accesso in corso...
                  </>
                ) : (
                  "Accedi"
                )}
              </Button>
            </form>
          </div>
        </div>
      </motion.div>
    </main>
  );
}
