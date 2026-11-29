import Link from "next/link";
import { CalendarDays, Download } from "lucide-react";
import { Button, ButtonLink, FieldLabel, Input, PageHeader, PeriodPager, Select } from "@/components/ui";
import { ReportNavigation } from "@/components/finance/report-navigation";
import { formatCurrency } from "@/lib/format";
import { getBusinessSalaryCap, getFinanceDataset } from "@/modules/finance/data-source";
import { requireUser } from "@/modules/auth/service";
import { resultLabel } from "@/modules/finance/ux-labels";
import {
  getAvailableReportPeriods,
  getCurrentReportPeriod,
  getPeriodCategoryReport,
  getReportPeriodLabel,
  getReportPeriodTypeLabel,
  isReportPeriodType,
  reportTransactions,
  type PeriodCategoryGroup,
  type PeriodCategoryRow,
  type ReportPeriodType,
} from "@/modules/finance/reporting";

interface ReportsPageProps {
  /** `view` and `referencePeriods` are old parameters; they are accepted and ignored. */
  searchParams?: Promise<{ period?: string; periodType?: string; referencePeriods?: string; view?: string }>;
}

export default async function ReportsPage({ searchParams }: ReportsPageProps) {
  const params = (await searchParams) ?? {};
  const [, dataset, businessSalaryCap] = await Promise.all([requireUser(), getFinanceDataset(), getBusinessSalaryCap()]);
  const periodType: ReportPeriodType = isReportPeriodType(params.periodType) ? params.periodType : "month";
  const periods = getAvailableReportPeriods(dataset.transactions, periodType);
  const selectedPeriod = params.period && periods.includes(params.period) ? params.period : periods[0] ?? getCurrentReportPeriod(periodType);
  const periodLabel = getReportPeriodLabel(selectedPeriod, periodType);
  const selectedPeriodIndex = periods.indexOf(selectedPeriod);
  const previousPeriod = selectedPeriodIndex >= 0 ? periods[selectedPeriodIndex + 1] : undefined;
  const nextPeriod = selectedPeriodIndex > 0 ? periods[selectedPeriodIndex - 1] : undefined;
  const report = getPeriodCategoryReport(reportTransactions(dataset), dataset.categories, selectedPeriod, periodType, { businessSalaryCap });
  const { totals } = report;
  const periodTypeLabel = getReportPeriodTypeLabel(periodType);

  return (
    <>
      <PageHeader
        eyebrow="Rapporten"
        title={`${periodTypeLabel}rapport ${periodType === "month" ? periodLabel : periodLabel.replace(`${periodTypeLabel} `, "")}`}
        actions={
          <PeriodPager
            label={periodLabel}
            previousHref={previousPeriod ? reportPeriodHref(previousPeriod, periodType) : undefined}
            nextHref={nextPeriod ? reportPeriodHref(nextPeriod, periodType) : undefined}
            previousLabel={previousPeriod ? getReportPeriodLabel(previousPeriod, periodType) : "Geen eerdere periode"}
            nextLabel={nextPeriod ? getReportPeriodLabel(nextPeriod, periodType) : "Geen latere periode"}
          />
        }
        stats={[
          { label: "Inkomsten", value: formatCurrency(totals.income) },
          { label: "Uitgaven", value: formatCurrency(totals.expenses) },
          { label: resultLabel(totals.net), value: `${totals.net >= 0 ? "+" : "−"}${formatCurrency(Math.abs(totals.net))}`, lead: true, tone: totals.net < 0 ? "risk" : undefined },
          { label: "Gespaard", value: formatCurrency(totals.saved), detail: totals.investments ? `Plus ${formatCurrency(totals.investments)} belegd` : undefined },
        ]}
      />

      <ReportNavigation active="month" />

      <form action="/rapportages" className="mb-8 flex flex-wrap items-end gap-3 border border-border bg-[var(--color-panel-strong)] p-4 md:p-5">
        <div className="w-[8.5rem]">
          <FieldLabel htmlFor="report-period-type">Periode</FieldLabel>
          <Select id="report-period-type" name="periodType" defaultValue={periodType}>
            <option value="month">Maand</option>
            <option value="quarter">Kwartaal</option>
            <option value="year">Jaar</option>
          </Select>
        </div>
        <div className="w-[11rem]">
          <FieldLabel htmlFor="report-period">Kies periode</FieldLabel>
          {periodType === "month" ? (
            <Input id="report-period" name="period" type="month" defaultValue={selectedPeriod} />
          ) : (
            <Select id="report-period" name="period" defaultValue={selectedPeriod}>
              {periods.map((period) => (
                <option key={period} value={period}>{getReportPeriodLabel(period, periodType)}</option>
              ))}
            </Select>
          )}
        </div>
        <Button type="submit" variant="primary">
          <CalendarDays aria-hidden="true" size={14} /> Tonen
        </Button>
        <ButtonLink href={`/api/export/report?periodType=${periodType}&period=${selectedPeriod}`} size="sm" variant="secondary" className="sm:ml-auto">
          <Download aria-hidden="true" size={14} /> Download CSV
        </ButtonLink>
      </form>

      <div className="mb-10 grid gap-8 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] xl:items-start">
        <ExpenseTable groups={report.expenseGroups} total={report.expenseTotal} period={selectedPeriod} periodType={periodType} />
        <IncomeTable rows={report.incomeRows} total={report.incomeTotal} period={selectedPeriod} periodType={periodType} />
      </div>
    </>
  );
}

const cardClass = "border border-border bg-[var(--color-panel-strong)]";
const headClass = "border-b border-border px-5 py-4 text-base font-normal text-[var(--color-text)]";

function TableHead() {
  return (
    <thead>
      <tr>
        <th className="py-2 pl-5 pr-3 text-left">Categorie</th>
        <th className="px-3 py-2 text-right">Bedrag</th>
        <th className="py-2 pl-3 pr-5 text-right">%</th>
      </tr>
    </thead>
  );
}

function ExpenseTable({ groups, total, period, periodType }: { groups: PeriodCategoryGroup[]; total: number; period: string; periodType: ReportPeriodType }) {
  return (
    <section className={cardClass} aria-labelledby="report-expenses-title">
      <h2 id="report-expenses-title" className={headClass}>Uitgaven per categorie</h2>
      <div className="table-responsive">
        <table className="data-table-modern report-table w-full border-collapse text-xs">
          <TableHead />
          {groups.length ? groups.map((group) => (
            <tbody key={group.label}>
              <tr className="report-table-group">
                <td className="py-2 pl-5 pr-3 font-medium text-[var(--color-text)]">{group.label}</td>
                <td className="px-3 py-2 text-right font-medium tabular-nums text-[var(--color-text)]">{formatCurrency(group.amount)}</td>
                <td className="py-2 pl-3 pr-5 text-right tabular-nums text-[var(--color-text-muted)]">{formatShare(group.share)}</td>
              </tr>
              {group.categories.length > 1 || group.categories[0]?.label !== group.label
                ? group.categories.map((row) => <CategoryRow key={row.categoryId ?? row.label} row={row} period={period} periodType={periodType} kind="uitgaven" indent />)
                : null}
            </tbody>
          )) : <tbody><EmptyRow label="Geen uitgaven in deze periode." /></tbody>}
          <tfoot>
            <TotalRow label="Totaal uitgaven" amount={total} />
          </tfoot>
        </table>
      </div>
    </section>
  );
}

function IncomeTable({ rows, total, period, periodType }: { rows: PeriodCategoryRow[]; total: number; period: string; periodType: ReportPeriodType }) {
  return (
    <section className={cardClass} aria-labelledby="report-income-title">
      <h2 id="report-income-title" className={headClass}>Inkomsten per categorie</h2>
      <div className="table-responsive">
        <table className="data-table-modern report-table w-full border-collapse text-xs">
          <TableHead />
          <tbody>
            {rows.length ? rows.map((row) => <CategoryRow key={row.categoryId ?? row.label} row={row} period={period} periodType={periodType} kind="alle" />) : <EmptyRow label="Geen inkomsten in deze periode." />}
          </tbody>
          <tfoot>
            <TotalRow label="Totaal inkomsten" amount={total} />
          </tfoot>
        </table>
      </div>
    </section>
  );
}

function CategoryRow({ row, period, periodType, kind, indent = false }: { row: PeriodCategoryRow; period: string; periodType: ReportPeriodType; kind: "uitgaven" | "alle"; indent?: boolean }) {
  const monthFilter = periodType === "month" ? `&month=${period}` : "";
  return (
    <tr>
      <td className={`py-1.5 pr-3 ${indent ? "pl-8 text-[var(--color-text-muted)]" : "pl-5 text-[var(--color-text)]"}`}>
        <Link href={`/transacties?categoryId=${row.categoryId ?? "geen"}${monthFilter}&kind=${kind}`} className="hover:underline">{row.label}</Link>
      </td>
      <td className="px-3 py-1.5 text-right tabular-nums text-[var(--color-text)]">{formatCurrency(row.amount)}</td>
      <td className="py-1.5 pl-3 pr-5 text-right tabular-nums text-[var(--color-text-muted)]">{formatShare(row.share)}</td>
    </tr>
  );
}

function TotalRow({ label, amount }: { label: string; amount: number }) {
  return (
    <tr className="report-table-total">
      <td className="py-2.5 pl-5 pr-3 font-semibold text-[var(--color-text)]">{label}</td>
      <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-[var(--color-text)]">{formatCurrency(amount)}</td>
      <td className="py-2.5 pl-3 pr-5 text-right tabular-nums text-[var(--color-text-muted)]">{amount ? "100%" : ""}</td>
    </tr>
  );
}

function EmptyRow({ label }: { label: string }) {
  return <tr><td colSpan={3} className="px-5 py-4 text-[var(--color-text-muted)]">{label}</td></tr>;
}

function formatShare(share: number) {
  return `${Math.round(share * 100)}%`;
}

function reportPeriodHref(period: string, periodType: ReportPeriodType) {
  return `/rapportages?periodType=${periodType}&period=${period}`;
}
