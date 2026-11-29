import { addDays, dailyVariableCents, projectCashflow, variableRateCents, type CashflowProjection, type ProjectedEvent, type ProjectionSource, type ProjectionSourceType } from "./cashflow-projection";

export type ForwardSourceType = ProjectionSourceType | "variable";

/** Planning uses the shared projection sources (rekencontract v3). */
export type ForwardPlanningSource = ProjectionSource;

export interface ForwardPlanningEvent extends Omit<ProjectedEvent, "sourceType"> {
  sourceType: ForwardSourceType;
}

export const VARIABLE_SPENDING_LABEL = "Dagelijkse uitgaven (geschat)";

export interface ForwardPlanningModel {
  asOf: string;
  endDate: string;
  horizonDays: 30 | 60 | 90;
  openingBalance: number;
  /** Lowest balance before income within the chosen 30/60/90 days. */
  lowestBalance: number;
  lowestBalanceDate: string;
  closingBalance: number;
  events: ForwardPlanningEvent[];
  weeks: Array<{ key: string; label: string; events: ForwardPlanningEvent[]; lowestBalance: number }>;
  /** Same figure as Vandaag: min(Bpre(H) − S₀, lowest point) − uncertainty margin (rekencontract 3.1). */
  safeToSpend: number;
  shortfall: boolean;
  limitedBy: CashflowProjection["limitedBy"];
  lowPoint: CashflowProjection["lowPoint"];
  horizon: CashflowProjection["horizon"];
  /** Projected balance per day through `endDate`. */
  days: Array<{ date: string; beforeIncome: number; end: number }>;
  dailyVariableRate: number;
  /** Months within the chosen days with a seasonal factor ≠ 1 (rekencontract 3.2). */
  seasonalAdjustments: CashflowProjection["seasonalAdjustments"];
  dailyAmount?: number;
  bridge: CashflowProjection["bridge"];
  /** Serializable projection input, so a scenario can re-run the same engine. */
  projection: {
    sources: ForwardPlanningSource[];
    skippedEventKeys: string[];
    dailyVariableRate: number;
    seasonalFactors: Record<string, number>;
    limitedSpendingHistory: boolean;
  };
}

export function buildForwardPlanning(input: {
  asOf: string;
  horizonDays: 30 | 60 | 90;
  openingBalance: number;
  sources: ForwardPlanningSource[];
  skippedEventKeys?: Set<string>;
  dailyVariableRate?: number;
  seasonalFactors?: Record<string, number>;
  limitedSpendingHistory?: boolean;
}): ForwardPlanningModel {
  const endDate = addDays(input.asOf, input.horizonDays);
  const dailyVariableRate = input.dailyVariableRate ?? 0;
  const projection = projectCashflow({
    asOf: input.asOf,
    openingBalance: input.openingBalance,
    dailyVariableRate,
    seasonalFactors: input.seasonalFactors,
    sources: input.sources,
    skippedEventKeys: input.skippedEventKeys,
    limitedSpendingHistory: input.limitedSpendingHistory,
    through: endDate,
  });
  const days = projection.days.filter((day) => day.date <= endDate);
  const dayByDate = new Map(days.map((day) => [day.date, day]));
  const variableEvents = weeklyVariableEvents(input.asOf, endDate, projection.dailyVariableRate, input.seasonalFactors, dayByDate);
  const events: ForwardPlanningEvent[] = [...projection.events.filter((event) => event.date <= endDate), ...variableEvents]
    .sort((a, b) => a.date.localeCompare(b.date) || rank(a) - rank(b) || a.label.localeCompare(b.label, "nl"));
  const lowest = days.reduce((low, day) => (day.beforeIncome < low.beforeIncome ? day : low), days[0]);
  const weeks = new Map<string, ForwardPlanningEvent[]>();
  for (const event of events) {
    const key = mondayOfWeek(event.date);
    weeks.set(key, [...(weeks.get(key) ?? []), event]);
  }
  return {
    asOf: input.asOf,
    endDate,
    horizonDays: input.horizonDays,
    openingBalance: projection.openingBalance,
    lowestBalance: roundMoney(lowest.beforeIncome),
    lowestBalanceDate: lowest.date,
    closingBalance: roundMoney(days.at(-1)?.end ?? projection.openingBalance),
    events,
    weeks: Array.from(weeks.entries()).map(([key, weekEvents]) => ({
      key,
      label: weekLabel(key),
      events: weekEvents,
      lowestBalance: roundMoney(Math.min(...days.filter((day) => mondayOfWeek(day.date) === key).map((day) => day.beforeIncome))),
    })),
    safeToSpend: projection.safeToSpend,
    shortfall: projection.shortfall,
    limitedBy: projection.limitedBy,
    lowPoint: projection.lowPoint,
    horizon: projection.horizon,
    days,
    dailyVariableRate: projection.dailyVariableRate,
    seasonalAdjustments: projection.seasonalAdjustments.filter((item) => `${item.month}-01` <= endDate),
    dailyAmount: projection.dailyAmount,
    bridge: projection.bridge,
    projection: {
      sources: input.sources,
      skippedEventKeys: Array.from(input.skippedEventKeys ?? []),
      dailyVariableRate,
      seasonalFactors: input.seasonalFactors ?? {},
      limitedSpendingHistory: Boolean(input.limitedSpendingHistory),
    },
  };
}

/** Expenses first, then the weekly daily-spending line, then income. */
function rank(event: ForwardPlanningEvent) {
  if (event.direction === "income") return 2;
  return event.sourceType === "variable" ? 1 : 0;
}

/**
 * The ordinary daily spending is subtracted day by day in the projection; the
 * planning list shows it as one line per week, dated on the last day of the week.
 */
function weeklyVariableEvents(asOf: string, endDate: string, rate: number, seasonalFactors: Record<string, number> | undefined, dayByDate: Map<string, { beforeIncome: number }>): ForwardPlanningEvent[] {
  if (rate <= 0) return [];
  const rateCents = variableRateCents(rate);
  const totals = new Map<string, { last: string; cents: number }>();
  for (let date = addDays(asOf, 1); date <= endDate; date = addDays(date, 1)) {
    const key = mondayOfWeek(date);
    const current = totals.get(key);
    // Same per-day amount as the projection, including the seasonal factor of the day's month.
    totals.set(key, { last: date, cents: (current?.cents ?? 0) + dailyVariableCents(rateCents, seasonalFactors, date) });
  }
  return Array.from(totals.entries()).map(([key, week]) => ({
    sourceType: "variable" as const,
    sourceId: "daily-spending",
    label: VARIABLE_SPENDING_LABEL,
    amount: week.cents / 100,
    direction: "expense" as const,
    date: week.last,
    nominalDate: week.last,
    eventKey: `variable:daily-spending:${key}`,
    estimated: true,
    status: "strong_estimate" as const,
    confidence: "medium" as const,
    accountLabel: "Betaalrekeningen",
    sourceHref: "/transacties?kind=uitgaven",
    projectedBalance: roundMoney(dayByDate.get(week.last)?.beforeIncome ?? 0),
  }));
}

function mondayOfWeek(date: string) {
  const [year, month, day] = date.split("-").map(Number);
  const value = new Date(Date.UTC(year, month - 1, day));
  const offset = (value.getUTCDay() + 6) % 7;
  value.setUTCDate(value.getUTCDate() - offset);
  return value.toISOString().slice(0, 10);
}

function weekLabel(monday: string) {
  const end = addDays(monday, 6);
  const format = (value: string) => new Intl.DateTimeFormat("nl-NL", { day: "numeric", month: "short", timeZone: "Europe/Amsterdam" }).format(new Date(`${value}T12:00:00Z`)).replace(".", "");
  return `${format(monday)} – ${format(end)}`;
}

function roundMoney(value: number) {
  return Math.round(value * 100) / 100;
}
