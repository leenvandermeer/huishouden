import { SubmitButton } from "@/components/ui";
import { formatCurrency, formatDate } from "@/lib/format";
import { applyFixedExpenseAmountSuggestionForm } from "@/modules/finance/actions";
import type { FixedExpenseAmountSuggestion as Suggestion } from "@/modules/finance/fixed-expense-amount";

/**
 * "Nu € 220 · Bijwerken": the latest debits differ from the configured amount.
 * Self-contained (own form), so it can be placed anywhere; readonly users only see the hint.
 */
export function FixedExpenseAmountSuggestion({ suggestion, canMutate, className }: { suggestion: Suggestion; canMutate: boolean; className?: string }) {
  const evidence = suggestion.evidence.map((debit) => `${formatDate(debit.date)}: ${formatCurrency(debit.amount)}`).join(", ");
  const title = `Ingesteld ${formatCurrency(suggestion.current)}; laatste afschrijvingen ${evidence}`;
  return (
    <form action={applyFixedExpenseAmountSuggestionForm} className={["inline-flex items-center justify-end gap-1.5 text-xs text-[var(--color-warning)]", className].filter(Boolean).join(" ")} title={title}>
      <input type="hidden" name="fixedExpenseId" value={suggestion.fixedExpenseId} />
      <span>Nu {formatCurrency(suggestion.suggested)}</span>
      {canMutate ? (
        <>
          <span aria-hidden="true">·</span>
          <SubmitButton size="sm" variant="ghost" pendingLabel="Bijwerken..." aria-label={`Bedrag bijwerken naar ${formatCurrency(suggestion.suggested)}`}>Bijwerken</SubmitButton>
        </>
      ) : null}
      <span className="sr-only">{title}</span>
    </form>
  );
}
