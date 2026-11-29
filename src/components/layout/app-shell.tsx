"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { LogOut, Plus, Settings } from "lucide-react";
import { cn } from "@/lib/cn";
import { isNavigationItemActive, isSettingsActive, primaryNavigationItems } from "@/lib/navigation";
import type { AuthenticatedUser } from "@/modules/auth/service";
import { ThemeSelector } from "./theme-selector";

function SiteHeader({ pathname, user }: { pathname: string; user: AuthenticatedUser }) {
  const canMutate = user.role !== "readonly";
  const settingsActive = isSettingsActive(pathname);
  return (
    <header className="site-header">
      <Link href="/dashboard" className="site-brand" aria-label="Huishouden vandaag">
        <span className="site-brand__word">Huishouden</span>
        <span className="site-brand__sub">van {user.name.split(" ")[0]}</span>
      </Link>
      <nav aria-label="Hoofdnavigatie" className="site-nav">
        {primaryNavigationItems.map((item) => (
          <Link key={item.href} href={item.href} aria-current={isNavigationItemActive(pathname, item) ? "page" : undefined}>
            {item.label}
          </Link>
        ))}
      </nav>
      <div className="site-header__right">
        <ThemeSelector compact />
        {canMutate ? (
          <Link href="/importeren" className="site-header__button" aria-label="Importeren" title="Importeren">
            <Plus aria-hidden="true" size={13} /> <span className="site-header__label">Importeren</span>
          </Link>
        ) : null}
        <Link href="/beheer" className="site-header__icon" aria-label="Instellingen" title="Instellingen" aria-current={settingsActive ? "page" : undefined}>
          <Settings aria-hidden="true" size={15} />
        </Link>
        <form action="/api/auth/logout" method="post">
          <button type="submit" className="site-header__icon" aria-label="Uitloggen" title={`Uitloggen (${user.email})`}>
            <LogOut aria-hidden="true" size={15} />
          </button>
        </form>
      </div>
    </header>
  );
}

export function AppShell({ children, user }: { children: ReactNode; user: AuthenticatedUser }) {
  const pathname = usePathname();

  return (
    <div className="app-chrome">
      <a href="#hoofdinhoud" className="fixed left-4 top-4 z-[calc(var(--z-modal)+1)] -translate-y-24 bg-[var(--color-text)] px-4 py-3 text-[var(--color-bg)] transition focus:translate-y-0">
        Naar hoofdinhoud
      </a>
      <div aria-live="polite" aria-atomic="true" className="sr-only" id="live-announcer"></div>

      <SiteHeader pathname={pathname} user={user} />

      <main id="hoofdinhoud" tabIndex={-1} aria-label="Hoofdinhoud" className="app-main min-h-screen focus:outline-none">
        <div className="page-content">{children}</div>
        <footer className="site-footer">
          <span>Huishouden · privé huishoudboekje</span>
          <span>Ingelogd als {user.name}</span>
        </footer>
      </main>

      <nav aria-label="Mobiele hoofdnavigatie" className="shell-bottom-nav fixed inset-x-3 bottom-2 z-[var(--z-mobile-nav)] grid h-[calc(var(--mobile-nav-height)+env(safe-area-inset-bottom,0px))] grid-cols-5 px-1 pb-[env(safe-area-inset-bottom,0px)] md:hidden">
        {primaryNavigationItems.map((item) => {
          const active = isNavigationItemActive(pathname, item);
          const Icon = item.icon;
          return (
            <Link key={item.href} href={item.href} aria-current={active ? "page" : undefined} className={cn("touch-target flex min-w-0 flex-col items-center justify-center gap-0.5", active ? "text-[var(--color-text)]" : "text-[var(--color-text-subtle)]")}>
              <span className="grid h-8 w-10 place-items-center transition-colors">
                <Icon aria-hidden="true" size={19} strokeWidth={active ? 2.25 : 1.75} />
              </span>
              <span className="max-w-full truncate">{item.label}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
