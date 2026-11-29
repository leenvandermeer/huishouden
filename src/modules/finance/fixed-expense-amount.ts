/**
 * Amount suggestions for fixed expenses: compare the configured amount with the
 * latest actual debits linked to the fixed expense (same counterparty key as the
 * rest of the app, see `getFixedExpensesFromDatabase`).
 */

/** Relative difference that must be exceeded (3%). */
export const AMOUNT_SUGGESTION_RELATIVE_THRESHOLD = 0.03;
/** Absolute difference in euros that must be exceeded as well. */
export const AMOUNT_SUGGESTION_ABSOLUTE_THRESHOLD = 2;
/** Number of latest debits whose median decides the suggestion. */
export const AMOUNT_SUGGESTION_DECIDING_DEBITS = 2;
/** Number of latest debits shown as evidence. */
export const AMOUNT_SUGGESTION_EVIDENCE_DEBITS = 3;

export interface FixedExpenseDebit {
  /** YYYY-MM-DD */
  date: string;
  /** Debit amount; the sign is ignored. */
  amount: number;
}

export interface FixedExpenseAmountSuggestion {
  fixedExpenseId: string;
  current: number;
  suggested: number;
  /** Latest 1–3 debits, newest first, as positive amounts. */
  evidence: FixedExpenseDebit[];
}

/**
 * Suggest a new amount when the median of the latest two debits differs from the
 * configured amount by more than 3% and more than €2. Fewer than two debits give
 * no suggestion.
 */
export function suggestFixedExpenseAmount(input: { fixedExpenseId: string; current: number; debits: FixedExpenseDebit[] }): FixedExpenseAmountSuggestion | undefined {
  const debits = input.debits
    .filter((debit) => Number.isFinite(debit.amount) && debit.amount !== 0 && /^\d{4}-\d{2}-\d{2}$/.test(debit.date))
    .map((debit) => ({ date: debit.date, amount: roundMoney(Math.abs(debit.amount)) }))
    .sort((a, b) => b.date.localeCompare(a.date));
  if (debits.length < AMOUNT_SUGGESTION_DECIDING_DEBITS) return undefined;
  const suggested = roundMoney(median(debits.slice(0, AMOUNT_SUGGESTION_DECIDING_DEBITS).map((debit) => debit.amount)));
  const current = roundMoney(input.current);
  const difference = Math.abs(suggested - current);
  if (difference <= AMOUNT_SUGGESTION_ABSOLUTE_THRESHOLD) return undefined;
  if (difference <= Math.abs(current) * AMOUNT_SUGGESTION_RELATIVE_THRESHOLD) return undefined;
  return { fixedExpenseId: input.fixedExpenseId, current, suggested, evidence: debits.slice(0, AMOUNT_SUGGESTION_EVIDENCE_DEBITS) };
}

function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function roundMoney(value: number) {
  return Math.round(value * 100) / 100;
}
