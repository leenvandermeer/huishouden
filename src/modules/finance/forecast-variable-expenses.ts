import { NON_SPENDING_CATEGORY_IDS } from "./financial-contract";

export interface ForecastVariableExpenseRow {
  /** Daily expense rates for completed, sufficiently covered historical months (at most six). */
  historicalDailyRates?: number[];
}

/** Below this number of complete months the historical tempo is used with lower certainty. */
export const MIN_CONFIDENT_HISTORY_MONTHS = 3;

/**
 * Estimate the variable spending that can still occur before the forecast
 * horizon. Each variable category contributes the median of its historical
 * daily expense rate over the last complete months. With one or two months of
 * history that limited history is still used, so available data never means
 * zero expected spending; see `hasLimitedSpendingHistory`.
 */
export function estimateVariableExpensesUntil(
  rows: ForecastVariableExpenseRow[],
  asOf: string,
  horizon: string,
) {
  const days = Math.max(daysBetween(asOf, horizon), 0);
  return roundMoney(rows.reduce((total, row) => total + medianRate(row.historicalDailyRates) * days, 0));
}

/** Ordinary daily spending r: the sum of the median daily rate per variable category. */
export function estimateDailyVariableRate(rows: ForecastVariableExpenseRow[]) {
  return roundMoney(rows.reduce((total, row) => total + medianRate(row.historicalDailyRates), 0));
}

export interface SpendingHistoryTransaction {
  categoryId: string;
  date: string;
  /** Negative for an expense. */
  amount: number;
  /** Effective one-off flag (override wins over the automatic classification). */
  oneOff?: boolean;
}

/**
 * Daily rates per category for the last six complete months before `asOf`.
 * One-off transactions are left out of the amounts, but their month still
 * counts as covered history. Months up to and including `firstCoveredMonth`
 * (the first, usually partial import month) are skipped.
 */
export function buildHistoricalDailyRates(input: {
  asOf: string;
  categoryIds: string[];
  transactions: SpendingHistoryTransaction[];
  firstCoveredMonth?: string;
}): Array<ForecastVariableExpenseRow & { categoryId: string }> {
  const asOfMonth = input.asOf.slice(0, 7);
  const months = Array.from({ length: 6 }, (_, index) => shiftMonth(asOfMonth, index - 6))
    .filter((month) => !input.firstCoveredMonth || month > input.firstCoveredMonth);
  const monthSet = new Set(months);
  const totals = new Map<string, number>();
  for (const transaction of input.transactions) {
    if (transaction.amount >= 0 || transaction.oneOff) continue;
    const month = transaction.date.slice(0, 7);
    if (!monthSet.has(month)) continue;
    const key = `${transaction.categoryId}|${month}`;
    totals.set(key, (totals.get(key) ?? 0) + Math.abs(transaction.amount));
  }
  const excluded = new Set<string>(NON_SPENDING_CATEGORY_IDS);
  return input.categoryIds.filter((categoryId) => !excluded.has(categoryId)).map((categoryId) => ({
    categoryId,
    historicalDailyRates: months.map((month) => (totals.get(`${categoryId}|${month}`) ?? 0) / daysInMonth(month)),
  }));
}

/** True when history exists but covers fewer than three complete months. */
export function hasLimitedSpendingHistory(rows: ForecastVariableExpenseRow[]) {
  const months = Math.max(0, ...rows.map((row) => validRates(row.historicalDailyRates).length));
  return months > 0 && months < MIN_CONFIDENT_HISTORY_MONTHS;
}

function validRates(rates: number[] | undefined) {
  return (rates ?? []).filter((rate) => Number.isFinite(rate) && rate >= 0);
}

function medianRate(rates: number[] | undefined) {
  const sorted = validRates(rates).sort((a, b) => a - b);
  if (!sorted.length) return 0;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function shiftMonth(month: string, offset: number) {
  const [year, value] = month.split("-").map(Number);
  const date = new Date(Date.UTC(year, value - 1 + offset, 1));
  return date.toISOString().slice(0, 7);
}

function daysInMonth(month: string) {
  const [year, value] = month.split("-").map(Number);
  return new Date(Date.UTC(year, value, 0)).getUTCDate();
}

function daysBetween(from: string, to: string) {
  const fromDate = new Date(`${from}T12:00:00Z`);
  const toDate = new Date(`${to}T12:00:00Z`);
  return Math.round((toDate.getTime() - fromDate.getTime()) / 86_400_000);
}

function roundMoney(value: number) {
  return Math.round(value * 100) / 100;
}
