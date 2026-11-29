import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { ReportNavigation } from "@/components/finance/report-navigation";
import { WealthHistoryChart } from "@/components/finance/wealth-history-chart";
import { ButtonLink, PageHeader, StatusBadge } from "@/components/ui";
import { formatCurrency, formatDate } from "@/lib/format";
import { requireUser } from "@/modules/auth/service";
import { getWealthOverviewFromDatabase } from "@/modules/finance/wealth-service";
import type { WealthAccount, WealthGroup } from "@/modules/finance/wealth";

const cardClass = "border border-border bg-[var(--color-panel-strong)] p-5 md:p-6";
const labelClass = "text-[0.62rem] uppercase tracking-[0.22em] text-[var(--color-text-muted)]";

export default async function WealthPage() {
  const [user, wealth] = await Promise.all([requireUser(), getWealthOverviewFromDatabase()]);
  const canMutate = user.role !== "readonly";
  const latest = wealth.history.at(-1);
  const previous = wealth.history.at(-2);
  const monthlyChange = latest && previous ? latest.netWorth - previous.netWorth : undefined;

  return (
    <>
      <PageHeader
        eyebrow="Rapporten"
        title="Vermogen"
        description={`Saldo per ${formatDate(wealth.asOf)}, terug te voeren naar je rekeningen.`}
        stats={[
          { label: "Netto vermogen", value: formatCurrency(wealth.netWorth), detail: `Bezittingen ${formatCurrency(wealth.assets)} min ${formatCurrency(wealth.debt)} schuld`, lead: true },
          { label: "Direct beschikbaar", value: formatCurrency(wealth.directAvailable), detail: "Betaalrekeningen" },
          { label: "Gereserveerd", value: formatCurrency(wealth.reserved), detail: "Spaarrekeningen" },
          { label: "Lange termijn", value: formatCurrency(wealth.longTerm), detail: "Beleggingen" },
          { label: "Sinds vorige maand", value: monthlyChange == null ? "—" : `${monthlyChange > 0 ? "+" : ""}${formatCurrency(monthlyChange)}`, detail: wealth.debt ? `Schulden ${formatCurrency(-wealth.debt)}` : "Geen schulden", tone: monthlyChange != null && monthlyChange < 0 ? "risk" : undefined },
        ]}
      />

      <ReportNavigation active="vermogen" />

      {wealth.accounts.length ? (
        <>
          <section className="mb-8 grid gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
            <div className={cardClass}>
              <p className={labelClass}>Ontwikkeling · laatste 12 maanden</p>
              <h2 className="mt-2 text-lg font-normal text-[var(--color-text)]">Hoe je vermogen zich ontwikkelt</h2>
              <WealthHistoryChart rows={wealth.history} />
            </div>
            <aside className={`${cardClass} self-start ${wealth.attentionCount ? "border-t-2 border-t-[var(--color-warning)]" : ""}`}>
              <p className={labelClass}>Datakwaliteit</p>
              <p className="mt-3 text-sm leading-6 text-[var(--color-text-muted)]">{wealth.attentionCount ? `${wealth.attentionCount} rekening${wealth.attentionCount === 1 ? " vraagt" : "en vragen"} aandacht. Open de rekening voor het saldoverschil of de ontbrekende periode.` : "Alle rekeningstanden sluiten aan en zijn actueel."}</p>
              <p className="mt-3 border-t border-border pt-3 text-xs leading-5 text-[var(--color-text-muted)]">Direct + gereserveerd + lange termijn − schulden = netto vermogen.</p>
            </aside>
          </section>

          <section className="space-y-6">
            {(["direct", "reserved", "long_term", "debt"] as WealthGroup[]).map((group) => {
              const accounts = wealth.accounts.filter((account) => account.group === group);
              if (!accounts.length) return null;
              return <AccountGroup key={group} group={group} accounts={accounts} />;
            })}
          </section>
        </>
      ) : (
        <p className="border-t border-[var(--color-text)] pt-4 text-sm text-[var(--color-text-muted)]">
          Nog geen rekeningen.{" "}
          {canMutate ? <ButtonLink href="/rekeningen" variant="secondary" size="sm" className="ml-2">Rekening toevoegen</ButtonLink> : null}
        </p>
      )}
    </>
  );
}

function AccountGroup({ group, accounts }: { group: WealthGroup; accounts: WealthAccount[] }) {
  const labels: Record<WealthGroup, string> = { direct: "Direct beschikbaar", reserved: "Gereserveerd", long_term: "Lange termijn", debt: "Schulden" };
  const total = accounts.reduce((sum, account) => sum + account.balance, 0);
  return (
    <section>
      <div className="flex items-baseline justify-between gap-3 border-b border-[var(--color-text)] pb-2">
        <h2 className={labelClass}>{labels[group]}</h2>
        <strong className="money-value text-sm font-normal text-[var(--color-text)]">{formatCurrency(total)}</strong>
      </div>
      <div className="divide-y divide-border">{accounts.map((account) => <AccountRow key={account.id} account={account} />)}</div>
    </section>
  );
}

function AccountRow({ account }: { account: WealthAccount }) {
  const updatedOn = latestAccountDate(account);
  return (
    <Link href={`/rekeningen/${account.id}`} className="group grid gap-3 px-1 py-3 transition-colors hover:bg-[var(--color-surface)] sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-center">
      <span className="min-w-0">
        <strong className="block truncate text-sm font-medium text-[var(--color-text)] group-hover:underline">{account.name}</strong>
        <small className="mt-1 block truncate text-xs text-[var(--color-text-muted)]">{account.iban} · {account.typeLabel}{updatedOn ? ` · bijgewerkt ${formatDate(updatedOn)}` : " · peildatum ontbreekt"}</small>
      </span>
      <span>{account.quality.status !== "good" ? <StatusBadge tone="warning">{account.quality.label}</StatusBadge> : null}</span>
      <span className="flex items-center justify-between gap-2 sm:min-w-32 sm:justify-end">
        <strong className="money-value text-sm font-normal text-[var(--color-text)]">{formatCurrency(account.balance)}</strong>
        <ArrowRight aria-hidden="true" size={14} className="text-[var(--color-text-subtle)]" />
      </span>
    </Link>
  );
}

function latestAccountDate(account: WealthAccount) {
  const importedOn = account.lastImportAt?.slice(0, 10);
  return [account.balanceDate, importedOn].filter((value): value is string => Boolean(value)).sort().at(-1);
}

