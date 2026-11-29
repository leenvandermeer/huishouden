import {
  calculateForecastUncertaintyMargin,
  calculateSafeToSpend,
  FINANCIAL_CONTRACT_VERSION,
  MAXIMUM_HORIZON_DAYS,
  monthlyEquivalent,
  resolveForecastHorizon,
  type ForecastHorizonReason,
  type SafeToSpendBridge,
  type SafeToSpendLimit,
} from "./financial-contract";
import type { ForecastConfidence, ForecastEvidenceStatus } from "./forecast-evidence";
import { recurringOccurrence } from "./recurrence";
import type { Frequency } from "./types";

/**
 * One shared cash-flow engine (financieel rekencontract v3.1) for Vandaag,
 * Planning, Scenario and exports. Pure: all data comes in through the input.
 */

export type ProjectionSourceType = "income" | "expense" | "reservation" | "one_off";

export interface ProjectionSource {
  sourceType: ProjectionSourceType;
  sourceId: string;
  label: string;
  /** Positive amount; for estimated income the median amount. */
  amount: number;
  /** Lowest observed amount for estimated income; defaults to `amount`. */
  minimumAmount?: number;
  direction: "income" | "expense";
  /** First (or anchor) date; recurring sources are rolled forward from it. */
  date: string;
  frequency?: Frequency;
  estimated: boolean;
  status: ForecastEvidenceStatus;
  confidence: ForecastConfidence;
  accountLabel: string;
  sourceHref: string;
  evidenceCount?: number;
  /** The occurrence on the peildatum is already booked and therefore part of the opening balance. */
  bookedToday?: boolean;
  /** At most this many occurrences from the peildatum (e.g. remaining instalments). */
  maxOccurrences?: number;
  /** Short explanation shown with the source, e.g. "nog 1 termijn". */
  note?: string;
}

export interface ProjectedEvent extends ProjectionSource {
  /** `${sourceType}:${sourceId}:${nominalDate}`; used for skipping occurrences. */
  eventKey: string;
  /** Date before any certainty shift. */
  nominalDate: string;
  /** Balance on the payment accounts directly after this event (daily spending included). */
  projectedBalance: number;
}

export interface ProjectedDay {
  date: string;
  /** Balance after daily spending and the day's expenses, before the day's income (Bpre). */
  beforeIncome: number;
  /** Balance at the end of the day. */
  end: number;
}

export interface CashflowProjectionInput {
  asOf: string;
  /** Balance of the payment accounts only (S₀). */
  openingBalance: number;
  /** Ordinary daily spending r: median of the monthly variable totals / average month length. */
  dailyVariableRate: number;
  sources: ProjectionSource[];
  skippedEventKeys?: Set<string>;
  limitedSpendingHistory?: boolean;
  /** Project the balance further than the horizon (e.g. a 90-day planning view). */
  through?: string;
}

export interface CashflowProjection {
  contractVersion: typeof FINANCIAL_CONTRACT_VERSION;
  asOf: string;
  horizon: { date: string; reason: ForecastHorizonReason; anchorIncome?: { sourceId: string; label: string } };
  /** Number of days from the peildatum to the horizon. */
  horizonDays: number;
  through: string;
  openingBalance: number;
  dailyVariableRate: number;
  events: ProjectedEvent[];
  days: ProjectedDay[];
  lowPoint: { date: string; balance: number };
  /** Bpre(H): projected balance at the end of day H − 1 (the cycle is [asOf, H)). */
  horizonBalance: number;
  /** min(Bpre(H) − S₀, lowest balance) − uncertainty margin (rekencontract 3.1). */
  safeToSpend: number;
  shortfall: boolean;
  /** "income" when the cycle surplus decides, "low_point" when the lowest balance does. */
  limitedBy: SafeToSpendLimit;
  bridge: SafeToSpendBridge;
  /** max(safe, 0) / days to the horizon; undefined on a shortfall. */
  dailyAmount?: number;
}

export function projectCashflow(input: CashflowProjectionInput): CashflowProjection {
  const asOf = input.asOf;
  const rateCents = Math.max(Math.round((Number.isFinite(input.dailyVariableRate) ? input.dailyVariableRate : 0) * 100), 0);
  const anchor = findAnchorIncome(input.sources, asOf, input.skippedEventKeys);
  const horizon = resolveForecastHorizon(asOf, anchor?.second);
  const through = input.through && input.through > horizon.date ? input.through : horizon.date;
  const expansionEnd = maxDate(through, addDays(asOf, MAXIMUM_HORIZON_DAYS));

  const occurrences = input.sources
    .flatMap((source) => expandSource(source, asOf, expansionEnd))
    .filter((event) => !input.skippedEventKeys?.has(event.eventKey))
    .filter((event) => event.date >= asOf && event.date <= through)
    .sort(compareEvents);

  const byDate = new Map<string, typeof occurrences>();
  for (const event of occurrences) byDate.set(event.date, [...(byDate.get(event.date) ?? []), event]);

  let balance = toCents(input.openingBalance);
  const events: ProjectedEvent[] = [];
  const days: ProjectedDay[] = [];
  for (let date = asOf; date <= through; date = addDays(date, 1)) {
    if (date > asOf) balance -= rateCents;
    const dayEvents = byDate.get(date) ?? [];
    for (const event of dayEvents.filter((item) => item.direction === "expense")) {
      balance -= toCents(event.amount);
      events.push({ ...event, projectedBalance: fromCents(balance) });
    }
    const beforeIncome = balance;
    for (const event of dayEvents.filter((item) => item.direction === "income")) {
      balance += toCents(event.amount);
      events.push({ ...event, projectedBalance: fromCents(balance) });
    }
    days.push({ date, beforeIncome: fromCents(beforeIncome), end: fromCents(balance) });
  }

  // The cycle is [asOf, H): everything on day H (expenses and income) belongs to the next cycle.
  // Bpre(H) is therefore the balance at the end of day H − 1.
  const cycleEnd = addDays(horizon.date, -1);
  const inCycleDays = days.filter((day) => day.date <= cycleEnd);
  const low = inCycleDays.reduce((lowest, day) => (day.beforeIncome < lowest.beforeIncome ? day : lowest), inCycleDays[0]);
  const lastCycleDay = inCycleDays[inCycleDays.length - 1];
  const inCycle = events.filter((event) => event.date < horizon.date);
  const sumCents = (items: ProjectedEvent[]) => items.reduce((sum, item) => sum + toCents(item.amount), 0);
  const incomeCents = sumCents(inCycle.filter((event) => event.direction === "income"));
  const fixedCents = sumCents(inCycle.filter((event) => event.direction === "expense" && event.sourceType !== "reservation"));
  const reservationCents = sumCents(inCycle.filter((event) => event.direction === "expense" && event.sourceType === "reservation"));
  const horizonDays = Math.max(daysBetween(asOf, horizon.date), 1);
  const tempoDays = daysBetween(asOf, cycleEnd);
  const variableCents = rateCents * tempoDays;

  const incomesInCycle = inCycle.filter((event) => event.direction === "income" && event.sourceType === "income");
  const uncertaintyMargin = calculateForecastUncertaintyMargin({
    estimatedExpenses: inCycle.filter((event) => event.direction === "expense" && event.estimated).map((event) => ({ amount: event.amount, confidence: event.confidence })),
    expectedVariableExpenses: fromCents(variableCents),
    daysUntilHorizon: Math.max(tempoDays, 1),
    incomeConfidence: weakestConfidence(incomesInCycle.filter((event) => event.status !== "manual").map((event) => event.confidence)),
    incomeStatus: incomesInCycle.some((event) => event.status === "deviation") ? "deviation" : undefined,
    limitedSpendingHistory: input.limitedSpendingHistory,
  });

  const calculation = calculateSafeToSpend({
    paymentBalance: fromCents(toCents(input.openingBalance)),
    expectedIncome: fromCents(incomeCents),
    scheduledExpenses: fromCents(fixedCents),
    explicitReservations: fromCents(reservationCents),
    expectedVariableExpenses: fromCents(variableCents),
    uncertaintyMargin,
    lowPointBalance: low.beforeIncome,
    lowPointDate: low.date,
  });

  return {
    contractVersion: calculation.contractVersion,
    asOf,
    horizon: { ...horizon, anchorIncome: anchor ? { sourceId: anchor.source.sourceId, label: anchor.source.label } : undefined },
    horizonDays,
    through,
    openingBalance: fromCents(toCents(input.openingBalance)),
    dailyVariableRate: fromCents(rateCents),
    events,
    days,
    lowPoint: { date: low.date, balance: low.beforeIncome },
    horizonBalance: lastCycleDay.end,
    safeToSpend: calculation.safeToSpend,
    shortfall: calculation.shortfall,
    limitedBy: calculation.limitedBy,
    bridge: calculation.bridge,
    dailyAmount: calculation.shortfall ? undefined : roundMoney(Math.max(calculation.safeToSpend, 0) / horizonDays),
  };
}

/** S₀: only payment accounts count; savings and investments are not spendable. */
export function paymentAccountsBalance(accounts: Array<{ type: string; balance: number }>) {
  return roundMoney(accounts.filter((account) => account.type === "betaalrekening").reduce((sum, account) => sum + account.balance, 0));
}

/** Effective amount and date of one income occurrence according to its certainty. */
export function effectiveIncome(source: Pick<ProjectionSource, "amount" | "minimumAmount" | "status" | "confidence">, nominalDate: string) {
  const minimum = source.minimumAmount ?? source.amount;
  if (source.status === "manual") return { amount: source.amount, date: nominalDate };
  if (source.status === "deviation" || source.confidence === "low") return { amount: minimum, date: addDays(nominalDate, 2) };
  if (source.confidence === "medium") return { amount: minimum, date: nominalDate };
  return { amount: source.amount, date: nominalDate };
}

function findAnchorIncome(sources: ProjectionSource[], asOf: string, skipped?: Set<string>) {
  const candidates = sources
    .filter((source) => source.sourceType === "income" && source.direction === "income" && source.frequency && source.amount > 0)
    .map((source) => ({ source, monthly: monthlyEquivalent(effectiveIncome(source, source.date).amount, source.frequency!) }))
    .sort((a, b) => b.monthly - a.monthly || a.source.date.localeCompare(b.source.date));
  const best = candidates[0];
  if (!best) return undefined;
  // Two occurrences that still count (not booked today, not skipped), without date limit.
  const found: string[] = [];
  let index = 0;
  let nominal = best.source.date;
  while (nominal < asOf) nominal = recurringOccurrence(best.source.date, best.source.frequency!, ++index);
  for (let guard = 0; found.length < 2 && guard < 60; guard++) {
    const key = eventKey(best.source, nominal);
    if (!(best.source.bookedToday && nominal === asOf) && !skipped?.has(key)) found.push(effectiveIncome(best.source, nominal).date);
    nominal = recurringOccurrence(best.source.date, best.source.frequency!, ++index);
  }
  return { source: best.source, first: found[0], second: found[1] };
}

function expandSource(source: ProjectionSource, asOf: string, endDate: string) {
  const events: Array<Omit<ProjectedEvent, "projectedBalance">> = [];
  let nominal = source.date;
  let occurrence = 0;
  while (nominal < asOf && source.frequency) nominal = recurringOccurrence(source.date, source.frequency, ++occurrence);
  let counted = 0;
  while (nominal >= asOf && nominal <= endDate) {
    if (source.maxOccurrences != null && counted >= source.maxOccurrences) break;
    counted++;
    const skipBooked = source.direction === "income" && source.bookedToday && nominal === asOf;
    if (!skipBooked) {
      const effective = source.direction === "income" && source.sourceType === "income" ? effectiveIncome(source, nominal) : { amount: source.amount, date: nominal };
      events.push({ ...source, amount: roundMoney(effective.amount), date: effective.date, nominalDate: nominal, eventKey: eventKey(source, nominal) });
    }
    if (!source.frequency) break;
    nominal = recurringOccurrence(source.date, source.frequency, ++occurrence);
  }
  return events;
}

function eventKey(source: Pick<ProjectionSource, "sourceType" | "sourceId">, nominalDate: string) {
  return `${source.sourceType}:${source.sourceId}:${nominalDate}`;
}

function compareEvents(a: { date: string; direction: string; label: string }, b: { date: string; direction: string; label: string }) {
  return a.date.localeCompare(b.date) || (a.direction === b.direction ? a.label.localeCompare(b.label, "nl") : a.direction === "expense" ? -1 : 1);
}

function weakestConfidence(values: ForecastConfidence[]): ForecastConfidence | undefined {
  if (values.includes("low")) return "low";
  if (values.includes("medium")) return "medium";
  return values.length ? "high" : undefined;
}

export function addDays(date: string, days: number) {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string) {
  const parse = (value: string) => {
    const [year, month, day] = value.split("-").map(Number);
    return Date.UTC(year, month - 1, day);
  };
  return Math.max(0, Math.round((parse(to) - parse(from)) / 86_400_000));
}

function maxDate(a: string, b: string) {
  return a > b ? a : b;
}

function toCents(value: number) {
  return Math.round(value * 100);
}

function fromCents(value: number) {
  return value / 100;
}

function roundMoney(value: number) {
  return Math.round(value * 100) / 100;
}
