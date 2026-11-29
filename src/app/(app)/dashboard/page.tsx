import Link from "next/link";
import { AlertCircle, ArrowDown, ArrowRight, ArrowUp, Lightbulb, ShieldCheck } from "lucide-react";
import { MoneyRunway } from "@/components/finance/money-runway";
import { PrivacyToggle } from "@/components/layout/privacy-toggle";
import { StatsStrip, StatusBadge } from "@/components/ui";
import { formatCurrency, formatDate } from "@/lib/format";
import { getDashboardSummaryFromDatabase, type DashboardCashflowForecast } from "@/modules/finance/repository";
import { getFinanceDataset } from "@/modules/finance/data-source";
import { getDailyMoneyInsight } from "@/modules/finance/daily-insight";
import { FINANCIAL_TERMS } from "@/modules/finance/financial-contract";
import { FORECAST_STATUS_LABELS } from "@/modules/finance/forecast-evidence";
import { requireUser } from "@/modules/auth/service";
import { ProductSignal } from "@/components/product/product-signal";

export default async function DashboardPage() {
  const [dashboard, dataset] = await Promise.all([getDashboardSummaryFromDatabase(), getFinanceDataset(), requireUser()]);
  const forecast = dashboard.cashflowForecast;
  const currentMonth = forecast.asOf.slice(0, 7);
  const insight = getDailyMoneyInsight({ transactions: dataset.transactions, categories: dataset.categories, month: currentMonth, forecast, reviewCount: dashboard.reviewCount });
  const expenses = forecast.timeline.filter((item) => item.type === "expense");
  const shortfall = forecast.shortfall;
  const horizonLabel = formatCompactDate(forecast.horizon.date);
  const lowPointLabel = formatCompactDate(forecast.lowPoint.date);
  const horizonHint = `t/m ${formatDate(forecast.horizon.date)} (${forecast.horizonDays} dagen)${forecast.horizon.anchorIncome ? `, tot het tweede inkomen van ${forecast.horizon.anchorIncome.label}` : forecast.horizon.reason === "no_income" ? ", geen inkomen gepland" : ""}`;

  return (
    <div className="today-screen">
      {forecast.state === "setup" ? <ProductSignal eventType="source.missing_income" /> : null}
      {forecast.state !== "planned" && forecast.state !== "setup" ? <ProductSignal eventType="source.estimated" /> : null}
      <header className="today-titlebar">
        <div className="band-row">
          <div>
            <p>{formatToday()}</p>
            <h1>Vandaag</h1>
            <span>Dit is hoe je geld er vandaag voor staat.</span>
          </div>
          <div className="flex items-center gap-2">
            <PrivacyToggle />
            <ForecastBadge state={forecast.state} />
          </div>
        </div>
        <StatsStrip
          items={[
            shortfall
              ? { label: FINANCIAL_TERMS.shortfall.label, value: formatCurrency(Math.abs(forecast.availableToSpend)), detail: `t/m ${horizonLabel}`, lead: true, tone: "risk" as const }
              : { label: FINANCIAL_TERMS.safeToSpend.label, value: formatCurrency(forecast.availableToSpend), detail: forecast.limitedBy === "low_point" ? `beperkt door laagste saldo op ${lowPointLabel}` : `over van je inkomen t/m ${horizonLabel}`, lead: true },
            { label: "Per dag", value: forecast.dailyAmount != null ? formatCurrency(forecast.dailyAmount) : "—", detail: `bovenop je gewone tempo van ${formatCurrency(forecast.dailyVariableRate)}/dag, t/m ${horizonLabel}` },
            { label: "Laagste saldo", value: formatCurrency(forecast.lowPoint.balance), detail: lowPointLabel, tone: forecast.lowPoint.balance < 0 ? "risk" as const : undefined },
            ...(forecast.nextIncome ? [{ label: "Volgend inkomen", value: `+${formatCurrency(forecast.nextIncome.amount)}`, detail: formatCompactDate(forecast.nextIncome.date) }] : []),
          ]}
        />
      </header>

      <section className={`runway-stage ${shortfall ? "runway-stage--risk" : "runway-stage--safe"}`} aria-labelledby="runway-title">
        <div className="section-head">
          <h2 id="runway-title">Geldroute</h2>
          <p>
            Je verwachte saldo t/m {horizonLabel}, met {expenses.length} betaling{expenses.length === 1 ? "" : "en"} en je gewone uitgaventempo. Laagste punt op {lowPointLabel}.
          </p>
        </div>
        <MoneyRunway forecast={forecast} />
      </section>

      <div className={`today-observation today-observation--${insight.tone}`}>
        <span className="today-observation__icon">{insight.tone === "attention" ? <AlertCircle aria-hidden="true" size={18} /> : insight.tone === "neutral" ? <Lightbulb aria-hidden="true" size={18} /> : <ShieldCheck aria-hidden="true" size={18} />}</span>
        <p>
          <strong>{insight.title}</strong> {insight.detail}
        </p>
        <Link href={insight.href}>{insight.actionLabel} <ArrowRight aria-hidden="true" size={14} /></Link>
      </div>

      <details className="runway-breakdown">
        <summary>Waarom dit bedrag? <ArrowRight aria-hidden="true" size={15} /></summary>
        <dl>
          <BreakdownRow label={FINANCIAL_TERMS.expectedIncome.label} value={forecast.expectedIncome} hint={`Vanaf vandaag tot ${horizonLabel}`} />
          <BreakdownRow label={FINANCIAL_TERMS.scheduledExpenses.label} value={-forecast.scheduledExpenses} />
          {forecast.explicitReservations > 0 ? <BreakdownRow label={FINANCIAL_TERMS.explicitReservations.label} value={-forecast.explicitReservations} /> : null}
          <BreakdownRow label={FINANCIAL_TERMS.expectedVariableExpenses.label} value={-forecast.expectedVariableExpenses} hint={[`${formatCurrency(forecast.dailyVariableRate)} per dag tot ${horizonLabel}, je gewone tempo`, ...forecast.seasonalAdjustments.map((item) => item.label)].join(" · ")} />
          <BreakdownRow label={FINANCIAL_TERMS.cycleSurplus.label} value={forecast.cycleSurplus} hint={`tot ${horizonLabel}`} subtotal />
          {forecast.liquidityLimit > 0 ? <BreakdownRow label={`${FINANCIAL_TERMS.liquidityLimit.label} op ${lowPointLabel}`} value={-forecast.liquidityLimit} hint={`Je saldo zakt onderweg naar ${formatCurrency(forecast.lowPoint.balance)}`} /> : null}
          {forecast.uncertaintyMargin > 0 ? <BreakdownRow label={FINANCIAL_TERMS.uncertaintyMargin.label} value={-forecast.uncertaintyMargin} hint="Voor onzekere datums en wisselend of afwijkend inkomen" /> : null}
          <BreakdownRow label={shortfall ? FINANCIAL_TERMS.shortfall.label : FINANCIAL_TERMS.safeToSpend.label} value={forecast.availableToSpend} hint={horizonHint} strong />
          <BreakdownRow label={`${FINANCIAL_TERMS.bankBalance.label} (buffer, telt niet mee)`} value={forecast.paymentBalance} href="/vermogen" hint="Alleen betaalrekeningen" info />
        </dl>
        {shortfall ? <p className="mt-2 text-xs text-[var(--color-text-muted)]">{forecast.limitedBy === "low_point" ? `Je saldo zakt op ${lowPointLabel} onder nul; je komt ${formatCurrency(Math.abs(forecast.availableToSpend))} tekort, dat uit je buffer of spaargeld komt.` : `Je inkomen dekt deze maand je uitgaven niet; je komt ${formatCurrency(Math.abs(forecast.availableToSpend))} tekort, dat uit je buffer of spaargeld komt.`}</p> : null}
        {forecast.state !== "planned" ? (
          <Link href="/vaste-lasten#income-planning" className="runway-breakdown__action">
            {forecast.state === "setup" ? "Inkomen plannen" : "Schattingen controleren"} <ArrowRight aria-hidden="true" size={14} />
          </Link>
        ) : null}
      </details>

      <section className="upcoming-stream" aria-labelledby="upcoming-title">
        <div className="upcoming-stream__header">
          <div>
            <p>Binnenkort</p>
            <h2 id="upcoming-title">Wat komt eraan?</h2>
          </div>
          <Link href="/planning">Alle betalingen <ArrowRight aria-hidden="true" size={14} /></Link>
        </div>
        <div className="upcoming-stream__list">
          {forecast.timeline.slice(0, 4).map((item) => (
            <article key={`${item.type}-${item.id}-${item.date}`}>
              <time dateTime={item.date}>{formatDay(item.date)}<small>{formatMonth(item.date)}</small></time>
              <span className={item.type === "income" ? "money-moment money-moment--income" : "money-moment"}>
                {item.type === "income" ? <ArrowDown aria-hidden="true" size={17} /> : <ArrowUp aria-hidden="true" size={17} />}
              </span>
              <span className="min-w-0">
                <strong><Link href={item.sourceHref} className="hover:text-brand hover:underline">{item.label}</Link></strong>
                <small>{FORECAST_STATUS_LABELS[item.status]} · {formatDate(item.date)}</small>
              </span>
              <strong className={item.type === "income" ? "money-value text-[var(--color-success)]" : "money-value"}>{item.type === "income" ? "+" : "−"}{formatCurrency(item.amount)}</strong>
            </article>
          ))}
          {!forecast.timeline.length ? <p className="upcoming-stream__empty">Plan je inkomsten en vaste lasten om hier je geldroute te zien.</p> : null}
        </div>
      </section>
    </div>
  );
}

function ForecastBadge({ state }: { state: DashboardCashflowForecast["state"] }) {
  if (state === "planned") return null;
  return (
    <Link href="/vaste-lasten#income-planning" aria-label="Planning controleren">
      <StatusBadge tone={state === "setup" ? "warning" : "info"}>{state === "setup" ? "Instellen" : "Deels geschat"}</StatusBadge>
    </Link>
  );
}

function BreakdownRow({ label, value, strong = false, subtotal = false, info = false, href, hint }: { label: string; value: number; strong?: boolean; subtotal?: boolean; info?: boolean; href?: string; hint?: string }) {
  return (
    <div className={strong ? "runway-breakdown__total" : subtotal ? "runway-breakdown__subtotal" : info ? "runway-breakdown__info" : undefined}>
      <dt>{href ? <Link href={href} className="underline decoration-border underline-offset-4 hover:text-brand">{label}</Link> : label}{hint ? <small className="mt-0.5 block font-normal text-[var(--color-text-subtle)]">{hint}</small> : null}</dt>
      <dd className="money-value">{value < 0 ? "−" : ""}{formatCurrency(Math.abs(value))}</dd>
    </div>
  );
}

function formatCompactDate(value: string) {
  return new Intl.DateTimeFormat("nl-NL", { day: "numeric", month: "long", timeZone: "Europe/Amsterdam" }).format(new Date(`${value}T12:00:00Z`));
}

function formatDay(value: string) {
  return new Intl.DateTimeFormat("nl-NL", { day: "2-digit", timeZone: "Europe/Amsterdam" }).format(new Date(`${value}T12:00:00Z`));
}

function formatMonth(value: string) {
  return new Intl.DateTimeFormat("nl-NL", { month: "short", timeZone: "Europe/Amsterdam" }).format(new Date(`${value}T12:00:00Z`)).replace(".", "");
}

function formatToday() {
  return new Intl.DateTimeFormat("nl-NL", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Amsterdam" }).format(new Date());
}
