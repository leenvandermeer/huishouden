"use client";

import { useId, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { Select } from "@/components/ui";
import { cn } from "@/lib/cn";
import { changeTransactionCategory } from "@/modules/finance/actions";
import type { CategorizationRuleScope, Category } from "@/modules/finance/types";

interface CategoryCorrectionFormProps {
  transactionId: string;
  counterparty: string;
  categories: Category[];
  categoryId?: string;
  /** Rule settings derived from the transaction; fine-tuning happens on /mappingregels. */
  rulePattern: string;
  ruleScope: CategorizationRuleScope;
  suggestedCategoryId?: string;
  suggestionScore?: number;
  suggestionReason?: string;
  className?: string;
}

/**
 * The category column is the correction control: choosing a category saves it
 * immediately. When the checkbox is ticked first, the choice is also saved as a rule
 * (which re-categorises earlier and later payments of that counterparty). Ticking it
 * on its own never saves; a row that already has a category gets an explicit button.
 */
export function CategoryCorrectionForm({
  transactionId,
  counterparty,
  categories,
  categoryId,
  rulePattern,
  ruleScope,
  suggestedCategoryId,
  suggestionScore,
  suggestionReason,
  className,
}: CategoryCorrectionFormProps) {
  const formRef = useRef<HTMLFormElement>(null);
  const selectRef = useRef<HTMLSelectElement>(null);
  const baseId = useId();
  const selectId = `${baseId}-category`;
  const ruleId = `${baseId}-rule`;
  const suggestedCategory = !categoryId && suggestedCategoryId ? categories.find((category) => category.id === suggestedCategoryId) : undefined;
  const counterpartyLabel = counterparty.trim();
  const [saveRule, setSaveRule] = useState(false);

  function submit() {
    if (selectRef.current?.value) formRef.current?.requestSubmit();
  }

  return (
    <form ref={formRef} action={changeTransactionCategory} className={cn("grid min-w-0 gap-1.5", className)}>
      <input type="hidden" name="transactionId" value={transactionId} />
      <input type="hidden" name="rulePattern" value={rulePattern} />
      <input type="hidden" name="ruleScope" value={ruleScope} />
      {suggestedCategory ? (
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 border-l-2 border-brand py-0.5 pl-2 text-[0.68rem] text-brand">
          <span><strong>Voorstel {suggestionScore != null ? `${suggestionScore}% ` : ""}</strong>{suggestedCategory.name}{suggestionReason ? ` · ${suggestionReason}` : ""}</span>
          <button
            type="button"
            className="font-semibold underline underline-offset-2 hover:no-underline"
            onClick={() => {
              if (!selectRef.current) return;
              selectRef.current.value = suggestedCategory.id;
              submit();
            }}
          >
            Gebruiken
          </button>
        </p>
      ) : null}
      <label htmlFor={selectId} className="sr-only">Categorie{counterpartyLabel ? ` voor ${counterpartyLabel}` : ""}</label>
      <Select ref={selectRef} id={selectId} name="categoryId" defaultValue={categoryId ?? ""} onChange={submit} className={cn("min-w-0", !categoryId && "border-[var(--color-warning)]")}>
        <option value="" disabled>Kies categorie</option>
        {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
      </Select>
      <div className="flex min-w-0 items-center justify-between gap-2">
        <label htmlFor={ruleId} className="flex min-w-0 items-center gap-1.5 text-[0.68rem] text-[var(--color-text-muted)]">
          <input id={ruleId} name="saveRule" type="checkbox" className="h-3.5 w-3.5 shrink-0" checked={saveRule} onChange={(event) => setSaveRule(event.target.checked)} />
          <span className="truncate">{counterpartyLabel ? `Voor alle betalingen van ${counterpartyLabel}` : "Voor alle vergelijkbare betalingen"}</span>
        </label>
        {saveRule && categoryId ? (
          <button type="submit" className="shrink-0 text-[0.68rem] font-semibold text-brand underline underline-offset-2 hover:no-underline">
            Regel opslaan
          </button>
        ) : null}
        <SaveStatus />
      </div>
    </form>
  );
}

function SaveStatus() {
  const { pending } = useFormStatus();
  return <span aria-live="polite" className="shrink-0 text-[0.65rem] text-[var(--color-text-subtle)]">{pending ? "Opslaan…" : ""}</span>;
}
