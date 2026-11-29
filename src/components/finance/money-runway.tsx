import { formatCurrency, formatDate } from "@/lib/format";
import type { DashboardCashflowForecast } from "@/modules/finance/repository";

interface MoneyRunwayProps {
  forecast: DashboardCashflowForecast;
  compact?: boolean;
}

export function MoneyRunway({ forecast, compact = false }: MoneyRunwayProps) {
  const endDate = forecast.horizon.date;
  const totalDays = Math.max(daysBetween(forecast.asOf, endDate), 1);
  const xFor = (date: string) => 40 + Math.min(Math.max(daysBetween(forecast.asOf, date) / totalDays, 0), 1) * 920;
  // Daily balance line to the horizon; on income days the line drops to the
  // balance before income first, so the low point is visible as a dip.
  const points = forecast.days.length
    ? forecast.days.flatMap((day) => (day.beforeIncome !== day.end
      ? [{ x: xFor(day.date), balance: day.beforeIncome, date: day.date }, { x: xFor(day.date), balance: day.end, date: day.date }]
      : [{ x: xFor(day.date), balance: day.end, date: day.date }]))
    : [{ x: 40, balance: forecast.paymentBalance, date: forecast.asOf }];
  const balances = points.map((point) => point.balance);
  const minBalance = Math.min(...balances, forecast.lowPoint.balance);
  const maxBalance = Math.max(...balances);
  const span = Math.max(maxBalance - minBalance, Math.max(Math.abs(maxBalance), 1) * 0.18, 1);
  const yFor = (balance: number) => 128 - ((balance - minBalance) / span) * 92;
  const path = points.map((point, index) => `${index === 0 ? "M" : "L"} ${point.x.toFixed(1)} ${yFor(point.balance).toFixed(1)}`).join(" ");
  const low = { x: xFor(forecast.lowPoint.date), y: yFor(forecast.lowPoint.balance) };
  const lowLabelX = Math.min(Math.max(low.x, 120), 880);
  const endBalance = forecast.days.at(-1)?.end ?? forecast.paymentBalance;
  const eventCount = forecast.timeline.filter((item) => item.type === "expense").length;

  return (
    <figure className={compact ? "money-runway money-runway--compact" : "money-runway"} aria-labelledby="money-runway-caption">
      <svg viewBox="0 0 1000 180" role="img" aria-label={`Verwacht saldo van vandaag tot ${formatDate(endDate)}`} preserveAspectRatio="none">
        <defs>
          <linearGradient id="runway-line" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="currentColor" stopOpacity="0.72" />
            <stop offset="1" stopColor="currentColor" />
          </linearGradient>
          <linearGradient id="runway-area" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="currentColor" stopOpacity="0.2" />
            <stop offset="1" stopColor="currentColor" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d={`${path} L ${points.at(-1)?.x ?? 960} 154 L 40 154 Z`} fill="url(#runway-area)" />
        <path d={path} fill="none" stroke="url(#runway-line)" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        <circle cx={low.x} cy={low.y} r={11} fill="var(--runway-dot, #f7f5ee)" stroke="currentColor" strokeWidth={5} vectorEffect="non-scaling-stroke" />
      </svg>
      <span className="runway-low-label" style={{ left: `${lowLabelX / 10}%`, top: `calc(${(low.y / 180).toFixed(3)} * 10rem + 0.85rem)` }}>
        Laagste punt {formatShortDate(forecast.lowPoint.date)} · {formatCurrency(forecast.lowPoint.balance)}
      </span>
      <figcaption id="money-runway-caption" className="runway-caption">
        <span><strong>Nu</strong><small>{formatCurrency(forecast.paymentBalance)}</small></span>
        <span className="text-center"><strong>Laagste punt</strong><small>{formatCurrency(forecast.lowPoint.balance)} · {formatShortDate(forecast.lowPoint.date)}</small></span>
        <span className="text-right">
          <strong>Horizon</strong>
          <small>{formatCurrency(endBalance)} · {formatShortDate(endDate)}</small>
        </span>
      </figcaption>
      {!compact ? (
        <div className="runway-events" aria-label="Geplande betalingen en inkomsten">
          {forecast.timeline.slice(0, 4).map((item) => (
            <span key={`${item.type}-${item.id}-${item.date}`}>
              <i className={item.type === "income" ? "runway-event-sign runway-event-sign--income" : "runway-event-sign"} aria-hidden="true">{item.type === "income" ? "+" : "−"}</i>
              <span className="runway-event-copy"><span>{item.label}</span><small>{formatShortDate(item.date)}</small></span>
              <strong>{item.type === "income" ? "+" : "−"}{formatCurrency(item.amount)}</strong>
            </span>
          ))}
          {forecast.timeline.length > 4 ? <span className="runway-more">+ {forecast.timeline.length - 4} meer</span> : null}
          {!forecast.timeline.length ? <span className="runway-more">Nog niets gepland</span> : null}
        </div>
      ) : null}
      <p className="sr-only">{eventCount} geplande betalingen tot {formatDate(endDate)}. Laagste verwachte saldo: {formatCurrency(forecast.lowPoint.balance)} op {formatDate(forecast.lowPoint.date)}.</p>
    </figure>
  );
}

function daysBetween(from: string, to: string) {
  const fromDate = new Date(`${from}T12:00:00Z`);
  const toDate = new Date(`${to}T12:00:00Z`);
  return Math.max(Math.round((toDate.getTime() - fromDate.getTime()) / 86_400_000), 0);
}

function formatShortDate(value: string) {
  return new Intl.DateTimeFormat("nl-NL", { day: "numeric", month: "short", timeZone: "Europe/Amsterdam" }).format(new Date(`${value}T12:00:00Z`)).replace(".", "");
}
