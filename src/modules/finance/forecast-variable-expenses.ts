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

function daysBetween(from: string, to: string) {
  const fromDate = new Date(`${from}T12:00:00Z`);
  const toDate = new Date(`${to}T12:00:00Z`);
  return Math.round((toDate.getTime() - fromDate.getTime()) / 86_400_000);
}

function roundMoney(value: number) {
  return Math.round(value * 100) / 100;
}
