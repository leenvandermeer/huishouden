import { NON_SPENDING_CATEGORY_IDS } from "./financial-contract";

export interface ForecastVariableExpenseRow {
  /** Daily expense rates for completed, sufficiently covered historical months (at most six). */
  historicalDailyRates?: number[];
  /** Total expenses per historical month, aligned with `historicalDailyRates`. */
  historicalMonthlyTotals?: number[];
}

/** Below this number of complete months the historical tempo is used with lower certainty. */
export const MIN_CONFIDENT_HISTORY_MONTHS = 3;

/** Average number of days per month, used to turn a monthly total into a daily tempo. */
export const AVERAGE_DAYS_PER_MONTH = 365.25 / 12;

/**
 * Rekencontract 3.1: total variable spending per historical month, summed over
 * all categories. Rows are aligned by month (as built by
 * `buildHistoricalDailyRates`); a row without monthly totals contributes its
 * daily rate × the average month length. A month counts when at least one row
 * has a valid value for it.
 */
export function monthlySpendingTotals(rows: ForecastVariableExpenseRow[]) {
  const length = Math.max(0, ...rows.map((row) => Math.max(row.historicalMonthlyTotals?.length ?? 0, row.historicalDailyRates?.length ?? 0)));
  const totals: number[] = [];
  for (let index = 0; index < length; index++) {
    let total = 0;
    let valid = false;
    for (const row of rows) {
      const monthly = row.historicalMonthlyTotals?.[index];
      const value = monthly != null ? monthly : row.historicalDailyRates?.[index] != null ? row.historicalDailyRates[index] * AVERAGE_DAYS_PER_MONTH : undefined;
      if (value == null || !Number.isFinite(value) || value < 0) continue;
      total += value;
      valid = true;
    }
    if (valid) totals.push(total);
  }
  return totals;
}

/** Median of the monthly totals; 0 without history. */
export function medianMonthlyTotal(totals: number[]) {
  return median(totals.filter((total) => Number.isFinite(total) && total >= 0));
}

/**
 * Ordinary daily spending r (rekencontract 3.1): the median of the total
 * variable spending per month over the last complete months, divided by the
 * average month length. The sum of per-category medians systematically
 * underestimates categories that do not occur every month, so the projection
 * uses the total. With one or two months of history those months are used (see
 * `hasLimitedSpendingHistory` for the extra buffer).
 */
export function estimateDailyVariableRate(rows: ForecastVariableExpenseRow[]) {
  return roundMoney(medianMonthlyTotal(monthlySpendingTotals(rows)) / AVERAGE_DAYS_PER_MONTH);
}

/** Variable spending that can still occur before the horizon: r × days. */
export function estimateVariableExpensesUntil(
  rows: ForecastVariableExpenseRow[],
  asOf: string,
  horizon: string,
) {
  const days = Math.max(daysBetween(asOf, horizon), 0);
  return roundMoney(estimateDailyVariableRate(rows) * days);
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
 * Daily rates and monthly totals per category for the last six complete months
 * before `asOf`. The per-category rates serve the pace signals on Vandaag; the
 * projection uses the median of the summed monthly totals.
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
    historicalMonthlyTotals: months.map((month) => roundMoney(totals.get(`${categoryId}|${month}`) ?? 0)),
  }));
}

export interface SpendingCoverageAccount {
  id: string;
  type: string;
  ownAccount: boolean;
  excludedFromImport?: boolean;
  archived?: boolean;
  /** YYYY-MM of the account's first transaction (usually a partial import month). */
  firstMonth?: string | null;
}

/**
 * Which months the spending tempo may use. Coverage is decided by own, active payment
 * accounts (betaalrekening, not archived, not excluded from import) that already have at
 * least one complete month after their first, partial month. The latest first month among
 * those wins, so every month used is complete for all of them. Accounts without a complete
 * month do not shift the coverage (their transactions still count in the covered months);
 * savings and investment accounts never decide it. Without any covered payment account the
 * tempo is uncertain: `covered` is false and the caller applies the short-history buffer.
 */
export function resolveSpendingCoverage(accounts: SpendingCoverageAccount[], asOf: string) {
  const lastCompleteFirstMonth = shiftMonth(asOf.slice(0, 7), -2);
  const payment = accounts.filter((account) => account.type === "betaalrekening" && account.ownAccount && !account.excludedFromImport && !account.archived && account.firstMonth);
  const covered = payment.filter((account) => (account.firstMonth as string) <= lastCompleteFirstMonth);
  if (covered.length) {
    return {
      covered: true as const,
      firstCoveredMonth: covered.map((account) => account.firstMonth as string).sort().at(-1),
      coveredAccountIds: covered.map((account) => account.id),
    };
  }
  return { covered: false as const, firstCoveredMonth: undefined, coveredAccountIds: [] as string[] };
}

/**
 * Daily tempo and history flag for the projection (rekencontract 3.1). With covered payment
 * accounts: the median monthly total over the covered complete months. Without them the
 * tempo never silently drops to 0: the complete months of the payment accounts' history are
 * used, or, with none at all, the spending so far this month (including the first partial
 * month) per elapsed day; in both cases `limitedSpendingHistory` is set so the uncertainty
 * buffer applies.
 */
export function estimateSpendingTempo(input: {
  asOf: string;
  categoryIds: string[];
  transactions: SpendingHistoryTransaction[];
  accounts: SpendingCoverageAccount[];
}) {
  const coverage = resolveSpendingCoverage(input.accounts, input.asOf);
  if (coverage.covered) {
    const rows = buildHistoricalDailyRates({ asOf: input.asOf, categoryIds: input.categoryIds, transactions: input.transactions, firstCoveredMonth: coverage.firstCoveredMonth });
    return { rows, coverage, dailyVariableRate: estimateDailyVariableRate(rows), limitedSpendingHistory: hasLimitedSpendingHistory(rows) };
  }
  const paymentFirstMonth = input.accounts
    .filter((account) => account.type === "betaalrekening" && account.ownAccount && !account.excludedFromImport && !account.archived && account.firstMonth)
    .map((account) => account.firstMonth as string)
    .sort()[0];
  const asOfMonth = input.asOf.slice(0, 7);
  // Partial months count here: the short history is better than no tempo at all.
  const rows = buildHistoricalDailyRates({
    asOf: input.asOf,
    categoryIds: input.categoryIds,
    transactions: input.transactions,
    firstCoveredMonth: paymentFirstMonth ? shiftMonth(paymentFirstMonth, -1) : asOfMonth,
  });
  if (monthlySpendingTotals(rows).length) {
    return { rows, coverage, dailyVariableRate: estimateDailyVariableRate(rows), limitedSpendingHistory: true };
  }
  const included = new Set(input.categoryIds.filter((categoryId) => !(NON_SPENDING_CATEGORY_IDS as readonly string[]).includes(categoryId)));
  const monthToDate = input.transactions
    .filter((transaction) => transaction.amount < 0 && !transaction.oneOff && included.has(transaction.categoryId) && transaction.date.slice(0, 7) === asOfMonth && transaction.date <= input.asOf)
    .reduce((sum, transaction) => sum + Math.abs(transaction.amount), 0);
  const elapsedDays = Math.max(Number(input.asOf.slice(8, 10)), 1);
  return { rows, coverage, dailyVariableRate: roundMoney(monthToDate / elapsedDays), limitedSpendingHistory: true };
}

/** True when history exists but covers fewer than three complete months. */
export function hasLimitedSpendingHistory(rows: ForecastVariableExpenseRow[]) {
  const months = monthlySpendingTotals(rows).length;
  return months > 0 && months < MIN_CONFIDENT_HISTORY_MONTHS;
}

function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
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
