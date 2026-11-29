import { NON_SPENDING_CATEGORY_IDS, SAVINGS_TRANSFER_CATEGORY_IDS, isStructuralIncomeCategory } from "./financial-contract";
import type { AccountType, TransactionKind } from "./types";

/**
 * Eenmalige grote posten (rekencontract v3).
 *
 * An expense (amount < 0, not an internal transfer, not linked to a fixed
 * expense) is one-off when
 *   1. `override` is true (an override always wins; false never is one-off), or
 *   2. it is financed from savings: within ±3 days a credit from savings lands
 *      on a payment account for ≥ 80% of the amount, and the amount is ≥ €500, or
 *   3. |amount| ≥ max(€1.000, 3 × the category's median monthly spending,
 *      0,4 × the median total variable monthly spending), measured over the last
 *      six complete months before the transaction, without earlier one-offs.
 * A credit is one-off when it is not internal or savings money, is ≥ €1.000 and
 * either has a non-structural category or is ≥ 3 × the median of the same
 * structural source.
 */

export const ONE_OFF_MINIMUM_AMOUNT = 1000;
export const ONE_OFF_SAVINGS_MINIMUM_AMOUNT = 500;
export const ONE_OFF_SAVINGS_COVERAGE = 0.8;
export const ONE_OFF_SAVINGS_WINDOW_DAYS = 3;
export const ONE_OFF_CATEGORY_FACTOR = 3;
export const ONE_OFF_TOTAL_FACTOR = 0.4;
export const ONE_OFF_HISTORY_MONTHS = 6;

const SAVINGS_CREDIT_CATEGORY_IDS = new Set<string>(SAVINGS_TRANSFER_CATEGORY_IDS);
const NON_SPENDING = new Set<string>(NON_SPENDING_CATEGORY_IDS);

export interface OneOffInputTransaction {
  id: string;
  date: string;
  amount: number;
  label: string;
  categoryId?: string | null;
  kind: TransactionKind;
  internalTransferGroup?: string | null;
  accountType: AccountType;
  /** Counterparty matches an active fixed expense. */
  linkedToFixedExpense?: boolean;
  /** Internal transfer whose other side is a savings account. */
  fromSavingsAccount?: boolean;
  override?: boolean | null;
}

export type OneOffReason = "override" | "financed_from_savings" | "large_amount" | "non_structural_income" | "structural_outlier";

export interface OneOffClassification {
  id: string;
  /** Automatic classification, stored in `transactions.one_off_auto`. */
  auto: boolean;
  /** coalesce(override, auto). */
  effective: boolean;
  financedFromSavings: boolean;
  reason?: OneOffReason;
}

export function classifyOneOffTransactions(transactions: OneOffInputTransaction[]): Map<string, OneOffClassification> {
  const sorted = [...transactions].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  const result = new Map<string, OneOffClassification>();
  const dataMonths = new Set(sorted.map((transaction) => transaction.date.slice(0, 7)));

  // Monthly aggregates of ordinary spending; one-offs are subtracted as they are found.
  const categoryMonth = new Map<string, number>();
  const totalMonth = new Map<string, number>();
  for (const transaction of sorted) {
    if (!isEligibleExpense(transaction)) continue;
    const month = transaction.date.slice(0, 7);
    const amount = Math.abs(transaction.amount);
    categoryMonth.set(categoryKey(transaction.categoryId, month), (categoryMonth.get(categoryKey(transaction.categoryId, month)) ?? 0) + amount);
    totalMonth.set(month, (totalMonth.get(month) ?? 0) + amount);
  }

  const savingsCredits = sorted.filter(isSavingsCredit);
  const usedCredits = new Set<string>();
  const structuralHistory = new Map<string, Array<{ month: string; amount: number }>>();

  for (const transaction of sorted) {
    const month = transaction.date.slice(0, 7);
    if (isEligibleExpense(transaction)) {
      const amount = Math.abs(transaction.amount);
      const financing = amount >= ONE_OFF_SAVINGS_MINIMUM_AMOUNT ? findFinancingCredit(transaction, savingsCredits, usedCredits) : undefined;
      let reason: OneOffReason | undefined = financing ? "financed_from_savings" : undefined;
      if (!reason && amount >= ONE_OFF_MINIMUM_AMOUNT) {
        const history = historyMonths(month, dataMonths);
        const categoryMedian = median(history.map((item) => categoryMonth.get(categoryKey(transaction.categoryId, item)) ?? 0));
        const totalMedian = median(history.map((item) => totalMonth.get(item) ?? 0));
        const threshold = Math.max(ONE_OFF_MINIMUM_AMOUNT, ONE_OFF_CATEGORY_FACTOR * categoryMedian, ONE_OFF_TOTAL_FACTOR * totalMedian);
        if (amount >= threshold) reason = "large_amount";
      }
      const auto = Boolean(reason);
      const effective = transaction.override ?? auto;
      if (financing && effective) usedCredits.add(financing.id);
      if (effective) {
        const key = categoryKey(transaction.categoryId, month);
        categoryMonth.set(key, (categoryMonth.get(key) ?? 0) - amount);
        totalMonth.set(month, (totalMonth.get(month) ?? 0) - amount);
      }
      result.set(transaction.id, { id: transaction.id, auto, effective, financedFromSavings: Boolean(financing), reason: transaction.override != null ? "override" : reason });
      continue;
    }

    if (isEligibleIncome(transaction)) {
      let reason: OneOffReason | undefined;
      const structural = isStructuralIncomeCategory(transaction.categoryId);
      const sourceKey = normalizedKey(transaction.label);
      if (transaction.amount >= ONE_OFF_MINIMUM_AMOUNT) {
        if (!structural) reason = "non_structural_income";
        else {
          const window = new Set(historyMonths(month, dataMonths));
          const previous = (structuralHistory.get(sourceKey) ?? []).filter((item) => window.has(item.month)).map((item) => item.amount);
          if (previous.length && transaction.amount >= ONE_OFF_CATEGORY_FACTOR * median(previous)) reason = "structural_outlier";
        }
      }
      const auto = Boolean(reason);
      const effective = transaction.override ?? auto;
      if (structural && !effective) structuralHistory.set(sourceKey, [...(structuralHistory.get(sourceKey) ?? []), { month, amount: transaction.amount }]);
      result.set(transaction.id, { id: transaction.id, auto, effective, financedFromSavings: false, reason: transaction.override != null ? "override" : reason });
      continue;
    }

    // Internal money, savings, investments and fixed-expense payments are never one-off automatically.
    result.set(transaction.id, { id: transaction.id, auto: false, effective: transaction.override ?? false, financedFromSavings: false, reason: transaction.override != null ? "override" : undefined });
  }
  return result;
}

/** For display: which of these one-off expenses were paid from savings. */
export function markFinancedFromSavings(expenses: OneOffInputTransaction[], credits: OneOffInputTransaction[]) {
  const used = new Set<string>();
  const savingsCredits = credits.filter(isSavingsCredit).sort((a, b) => a.date.localeCompare(b.date));
  const result = new Set<string>();
  for (const expense of [...expenses].sort((a, b) => a.date.localeCompare(b.date))) {
    if (Math.abs(expense.amount) < ONE_OFF_SAVINGS_MINIMUM_AMOUNT) continue;
    const credit = findFinancingCredit(expense, savingsCredits, used);
    if (!credit) continue;
    used.add(credit.id);
    result.add(expense.id);
  }
  return result;
}

export function isSavingsCredit(transaction: OneOffInputTransaction) {
  if (transaction.amount <= 0 || transaction.accountType !== "betaalrekening") return false;
  if (transaction.categoryId && SAVINGS_CREDIT_CATEGORY_IDS.has(transaction.categoryId)) return true;
  return transaction.kind === "interne_overboeking" && Boolean(transaction.fromSavingsAccount);
}

function isEligibleExpense(transaction: OneOffInputTransaction) {
  return transaction.amount < 0
    && transaction.kind !== "interne_overboeking"
    && transaction.kind !== "vaste_last"
    && !transaction.internalTransferGroup
    && !transaction.linkedToFixedExpense
    && !(transaction.categoryId && NON_SPENDING.has(transaction.categoryId));
}

function isEligibleIncome(transaction: OneOffInputTransaction) {
  return transaction.amount > 0
    && transaction.kind !== "interne_overboeking"
    && !transaction.internalTransferGroup
    && !(transaction.categoryId && NON_SPENDING.has(transaction.categoryId));
}

function findFinancingCredit(expense: OneOffInputTransaction, credits: OneOffInputTransaction[], used: Set<string>) {
  const amount = Math.abs(expense.amount);
  return credits
    .filter((credit) => !used.has(credit.id) && credit.amount >= ONE_OFF_SAVINGS_COVERAGE * amount && Math.abs(daysBetween(expense.date, credit.date)) <= ONE_OFF_SAVINGS_WINDOW_DAYS)
    .sort((a, b) => Math.abs(daysBetween(expense.date, a.date)) - Math.abs(daysBetween(expense.date, b.date)) || a.amount - b.amount)[0];
}

/** The last six complete months before `month` that contain data. */
function historyMonths(month: string, dataMonths: Set<string>) {
  return Array.from({ length: ONE_OFF_HISTORY_MONTHS }, (_, index) => shiftMonth(month, -(index + 1))).filter((item) => dataMonths.has(item));
}

function categoryKey(categoryId: string | null | undefined, month: string) {
  return `${categoryId ?? ""}|${month}`;
}

function normalizedKey(value: string) {
  return value.toLocaleLowerCase("nl-NL").replace(/[^a-z0-9]+/g, "").replace(/(?:nederland)?(?:bv|nv)$/, "");
}

function median(values: number[]) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function shiftMonth(month: string, offset: number) {
  const [year, value] = month.split("-").map(Number);
  return new Date(Date.UTC(year, value - 1 + offset, 1)).toISOString().slice(0, 7);
}

function daysBetween(from: string, to: string) {
  const parse = (value: string) => {
    const [year, month, day] = value.split("-").map(Number);
    return Date.UTC(year, month - 1, day);
  };
  return Math.round((parse(to) - parse(from)) / 86_400_000);
}
