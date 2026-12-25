"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { MoreHorizontal } from "lucide-react";
import { useSidebar } from "../ui/sidebar";
import { voceAttiva, type NavItem } from "./nav";

/* La voce attiva ha anche una barra in cima: il colore da solo non basta a chi non lo distingue. */
const VOCE = "relative flex min-w-0 flex-1 flex-col items-center gap-0.5 px-0.5 pt-3 pb-2 text-xs transition-colors";
const ATTIVA = "font-medium text-primary before:absolute before:inset-x-3 before:top-0 before:h-[3px] before:rounded-b-full before:bg-primary";
const SPENTA = "text-muted-foreground";

/** La barra in basso su mobile: le voci `principale`; se ce ne sono altre, "Altro"
 *  apre il menu laterale (su mobile è un pannello). Va dentro SidebarProvider. */
export function MobileBottomNav({ items }: { items: NavItem[] }) {
  const attiva = voceAttiva(items, usePathname());
  const { setOpenMobile } = useSidebar();
  const principali = items.filter((i) => i.principale);
  const altre = principali.length < items.length;
  // "Altro" è acceso quando si è su una pagina che non sta nella barra
  const inAltro = !attiva?.principale;

  return (
    <nav
      className="pb-safe fixed right-0 bottom-0 left-0 z-50 flex border-t bg-background px-2 md:hidden print:hidden"
      aria-label="Navigazione principale"
    >
      {principali.map((item) => {
        const active = item === attiva;
        return (
          <Link
            key={item.url}
            href={item.url}
            className={`${VOCE} ${active ? ATTIVA : SPENTA}`}
            aria-current={active ? "page" : undefined}
          >
            <item.icon size={20} aria-hidden="true" />
            <span className="max-w-full truncate">{item.short}</span>
          </Link>
        );
      })}
      {altre && (
        <button
          type="button"
          onClick={() => setOpenMobile(true)}
          className={`${VOCE} ${inAltro ? ATTIVA : SPENTA}`}
          aria-label="Altro: tutte le voci del menu"
        >
          <MoreHorizontal size={20} aria-hidden="true" />
          <span>Altro</span>
        </button>
      )}
    </nav>
  );
}
