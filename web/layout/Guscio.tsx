"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogOut } from "lucide-react";
import { AuthGuard } from "../auth/AuthGuard";
import { esci } from "../auth/esci";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from "../ui/sidebar";
import { cn } from "../ui/utils";
import { MobileBottomNav } from "./MobileBottomNav";
import { ThemeToggle } from "./ThemeToggle";
import { perGruppo, voceAttiva, type NavItem } from "./nav";

/** Il numero accanto a una voce del menu: da fare (in evidenza) oppure solo
 *  informativo, `{ n, tono: "info" }`. Zero non si mostra. */
export type Conteggio = number | { n: number; tono: "info" };

const nessunConteggio = (): Record<string, Conteggio> => ({});

/** Tutto ciò che sta intorno alle pagine protette, uguale in ogni prodotto: login
 *  verificato, menu laterale a gruppi (icone da chiuso, pannello su mobile), testata,
 *  barra in basso su mobile. Il titolo lo scrive la pagina con `<Intestazione>`. L'app
 *  passa solo ciò che è suo; in `app/(protected)/layout.tsx`:
 *
 *    <Guscio nome="Lead Hunter" logo={<Logo size={32} />} voci={NAV_ITEMS}
 *            useConteggi={useConteggiMenu}>{children}</Guscio>
 */
export function Guscio({ nome, logo, voci, useConteggi = nessunConteggio, testata, children }: {
  /** il nome del prodotto: accanto al logo nel menu e, su mobile, in testata */
  nome: string;
  /** il logo, già dimensionato (32 px) */
  logo: ReactNode;
  /** le voci del menu, da `lib/nav.ts` */
  voci: NavItem[];
  /** hook che restituisce i contatori per url (`{ "/inbox": 3 }`), di solito con
   *  `useConteggio`. Gira solo dopo il login: niente richieste da anonimi */
  useConteggi?: () => Record<string, Conteggio>;
  /** in testata, a destra: un'etichetta «Demo», un'azione globale */
  testata?: ReactNode;
  children: ReactNode;
}) {
  return (
    <AuthGuard>
      <SidebarProvider>
        <BarraLaterale nome={nome} logo={logo} voci={voci} useConteggi={useConteggi} />
        <main className="flex min-h-screen min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-10 flex h-14 items-center gap-2 border-b bg-background px-4 print:hidden">
            <SidebarTrigger />
            <span className="min-w-0 truncate text-sm font-semibold md:hidden">{nome}</span>
            {testata && <div className="ml-auto flex shrink-0 items-center gap-2">{testata}</div>}
          </header>
          <div className="flex-1 p-6 pb-20 md:pb-6 print:p-0">{children}</div>
        </main>
        <MobileBottomNav items={voci} />
      </SidebarProvider>
    </AuthGuard>
  );
}

function Contatore({ c }: { c: Conteggio | undefined }) {
  const n = typeof c === "number" ? c : (c?.n ?? 0);
  if (n <= 0) return null;
  return (
    <span
      className={cn(
        "inline-flex h-5 shrink-0 items-center justify-center text-xs tabular-nums",
        typeof c === "number" ? "min-w-5 rounded-full bg-foreground px-1.5 font-semibold text-background" : "text-muted-foreground",
      )}
    >
      {n}
    </span>
  );
}

function BarraLaterale({ nome, logo, voci, useConteggi }: {
  nome: string;
  logo: ReactNode;
  voci: NavItem[];
  useConteggi: () => Record<string, Conteggio>;
}) {
  const attiva = voceAttiva(voci, usePathname());
  const { setOpenMobile } = useSidebar();
  const conteggi = useConteggi();

  return (
    <Sidebar variant="sidebar" collapsible="icon">
      <SidebarHeader className="h-14 justify-center border-b px-4 group-data-[collapsible=icon]:items-center group-data-[collapsible=icon]:px-0">
        <div className="flex items-center gap-2">
          {logo}
          <span className="truncate text-sm font-semibold group-data-[collapsible=icon]:hidden">{nome}</span>
        </div>
      </SidebarHeader>
      <SidebarContent role="navigation" aria-label="Menu">
        {perGruppo(voci).map(({ gruppo, voci: delGruppo }) => (
          <SidebarGroup key={gruppo ?? ""} role={gruppo ? "group" : undefined} aria-label={gruppo}>
            {gruppo && <SidebarGroupLabel>{gruppo}</SidebarGroupLabel>}
            <SidebarGroupContent>
              <SidebarMenu>
                {delGruppo.map((item) => {
                  const active = item === attiva;
                  return (
                    <SidebarMenuItem key={item.url}>
                      {active && <span aria-hidden="true" className="absolute inset-y-1 left-0 w-[3px] rounded-r-full bg-primary" />}
                      <SidebarMenuButton
                        render={<Link href={item.url} />}
                        isActive={active}
                        aria-current={active ? "page" : undefined}
                        tooltip={item.title}
                        // su mobile il menu è un pannello (si apre da "Altro" o dall'icona in alto): chiuderlo alla scelta
                        onClick={() => setOpenMobile(false)}
                      >
                        <item.icon aria-hidden="true" />
                        <span className="min-w-0 flex-1 truncate">{item.title}</span>
                        {item.etichetta && <span className="shrink-0 text-xs font-normal text-muted-foreground">{item.etichetta}</span>}
                        <Contatore c={conteggi[item.url]} />
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}
      </SidebarContent>

      <SidebarFooter className="border-t">
        <SidebarMenu>
          <SidebarMenuItem>
            <ThemeToggle />
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton onClick={esci} tooltip="Esci" className="text-muted-foreground hover:text-foreground">
              <LogOut aria-hidden="true" />
              <span>Esci</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  );
}
