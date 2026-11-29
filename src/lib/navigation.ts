import {
  BarChart3,
  CalendarClock,
  LayoutDashboard,
  ReceiptText,
  WalletCards,
  type LucideIcon,
} from "lucide-react";

export interface NavigationItem {
  label: string;
  href: string;
  icon: LucideIcon;
  matchPrefix?: string;
  matchPrefixes?: string[];
}

/** The five main destinations, identical in the header and the mobile bottom bar. Settings is the gear in the header. */
export const primaryNavigationItems: NavigationItem[] = [
  { label: "Vandaag", href: "/dashboard", icon: LayoutDashboard, matchPrefix: "/dashboard" },
  { label: "Planning", href: "/planning", icon: WalletCards, matchPrefix: "/planning" },
  { label: "Vaste lasten", href: "/vaste-lasten", icon: CalendarClock, matchPrefix: "/vaste-lasten" },
  { label: "Transacties", href: "/transacties", icon: ReceiptText, matchPrefixes: ["/transacties", "/categoriseren"] },
  { label: "Rapporten", href: "/inzicht", icon: BarChart3, matchPrefixes: ["/inzicht", "/rapportages", "/vermogen", "/rekeningen"] },
];

/** Routes that live under the settings gear rather than the main menu. */
export const settingsPrefixes = ["/beheer", "/instellingen", "/categorieen", "/mappingregels", "/exporteren"];

export function isSettingsActive(pathname: string): boolean {
  return settingsPrefixes.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

export function isNavigationItemActive(pathname: string, item: NavigationItem): boolean {
  if (item.href === "/") return pathname === "/";
  if (item.matchPrefixes?.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`))) return true;
  const prefix = item.matchPrefix ?? item.href;
  return pathname === item.href || pathname.startsWith(`${prefix}/`);
}
