"use client";

import type { CSSProperties } from "react";
import { ThemeProvider, useTheme } from "next-themes";
import { Toaster } from "sonner";
import { TooltipProvider } from "../ui/tooltip";

/** I colori di sonner con i token del tema: i suoi, sul chiaro, scendono sotto 4,5:1. */
const COLORI = Object.fromEntries(
  [["normal", "popover-foreground"], ["info", "popover-foreground"], ["success", "success"], ["warning", "warning"], ["error", "destructive"]]
    .flatMap(([tipo, testo]) => [[`--${tipo}-bg`, "var(--popover)"], [`--${tipo}-border`, "var(--border)"], [`--${tipo}-text`, `var(--${testo})`]]),
) as CSSProperties;

/** I toast nel tema dell'app: sonner da solo resta chiaro. */
function Avvisi() {
  const { resolvedTheme } = useTheme();
  return (
    <Toaster theme={resolvedTheme === "light" ? "light" : "dark"} style={COLORI} position="top-right" richColors closeButton
      containerAriaLabel="Avvisi" toastOptions={{ closeButtonAriaLabel: "Chiudi l'avviso" }} />
  );
}

/** Tema (scuro di default, chiaro con data-theme="light"), tooltip e toast. */
export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider attribute="data-theme" defaultTheme="dark" enableSystem={false} disableTransitionOnChange>
      {/* 300ms: abbastanza perché un tooltip non insegua il puntatore lungo la sidebar */}
      <TooltipProvider delay={300}>{children}</TooltipProvider>
      <Avvisi />
    </ThemeProvider>
  );
}
