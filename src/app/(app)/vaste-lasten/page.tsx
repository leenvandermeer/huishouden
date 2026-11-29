import { installmentLabel } from "@/modules/finance/installments";
import Link from "next/link";
import { AlertTriangle, Ban } from "lucide-react";
import { Button, FieldLabel, Input, PageHeader, Select, StatusBadge, SubmitButton } from "@/components/ui";
import { ReadonlyNotice } from "@/components/finance/readonly-notice";
import { FixedExpenseDateFields } from "@/components/finance/fixed-expense-date-fields";
import { HashDetailsOpener } from "@/components/finance/hash-details-opener";
import { formatCurrency, formatDate, formatMonthLabel } from "@/lib/format";
import { deleteFixedExpense, deleteRecurringIncome, rejectFixedExpenseCandidate, rejectRecurringIncomeCandidate, saveFixedExpense, saveRecurringIncome } from "@/modules/finance/actions";
import { getFinanceDataset, getFixedExpenses, getRecurringIncomes } from "@/modules/finance/data-source";
import { getFixedExpenseAmountSuggestionsFromDatabase, getFixedExpenseCandidatesFromDatabase, getInferredRecurringIncomeCandidatesFromDatabase, type IncomeForecastSource } from "@/modules/finance/repository";
import { FixedExpenseAmountSuggestion } from "@/components/finance/fixed-expense-amount-suggestion";
import type { FixedExpenseAmountSuggestion as AmountSuggestion } from "@/modules/finance/fixed-expense-amount";
import { requireUser } from "@/modules/auth/service";
import { getAvailableMonths, getCategoryName, getFixedExpenseHealthSignals, monthlyAmount } from "@/modules/finance/reporting";
import { dueDateConfidenceLabel } from "@/modules/finance/fixed-expense-date";
import { rollDateForward } from "@/modules/finance/recurrence";
import type { Category, FixedExpense, FixedExpenseCandidate, Frequency, RecurringIncome } from "@/modules/finance/types";

export default async function FixedExpensesPage() {
  const [user, dataset, fixedExpenses, recurringIncomes, candidates, incomeCandidates, amountSuggestions] = await Promise.all([
    requireUser(),
    getFinanceDataset(),
    getFixedExpenses(),
    getRecurringIncomes(),
    getFixedExpenseCandidatesFromDatabase(),
    getInferredRecurringIncomeCandidatesFromDatabase(),
    getFixedExpenseAmountSuggestionsFromDatabase(),
  ]);
  const amountSuggestionById = new Map(amountSuggestions.map((suggestion) => [suggestion.fixedExpenseId, suggestion]));
  const canMutate = user.role !== "readonly";
  const { categories } = dataset;
  const fixedCategories = categories.filter((category) => !category.validTo && category.kind === "vaste_last");
  const totalMonthly = fixedExpenses.reduce((sum, expense) => sum + monthlyAmount(expense), 0);
  const openCandidates = candidates.filter((candidate) => !candidate.alreadyManaged);
  const latestMonth = getAvailableMonths(dataset.transactions)[0];
  const healthSignals = getFixedExpenseHealthSignals(dataset.transactions, fixedExpenses, latestMonth);
  // A deviating amount shows as the amount suggestion in the row, a missing payment as a quiet row, duplicates as one notice.
  const missingIds = new Set(healthSignals.filter((signal) => signal.type === "missing").map((signal) => signal.id.replace(/^missing:/, "")));
  const duplicates = healthSignals.filter((signal) => signal.type === "duplicate");
  // Stored dates may lie in the past; the overview shows each income's next occurrence from today.
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Amsterdam", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const upcomingIncomes = recurringIncomes.map((income) => ({ ...income, nextExpectedOn: rollDateForward(income.nextExpectedOn, income.frequency, today) }));
  const nextIncome = [...upcomingIncomes].sort((a, b) => a.nextExpectedOn.localeCompare(b.nextExpectedOn))[0];

  return (
    <>
      <HashDetailsOpener />
      <PageHeader
        eyebrow="Planning"
        title="Inkomen en vaste lasten"
        description="Welke vaste bedragen komen terug, en kloppen ze nog?"
        stats={[
          { label: "Vaste lasten per maand", value: formatCurrency(totalMonthly), detail: `${fixedExpenses.length} vaste lasten, omgerekend naar maandbasis`, lead: true },
          { label: "Volgend inkomen", value: nextIncome ? `+${formatCurrency(nextIncome.amount)}` : "—", detail: nextIncome ? `${nextIncome.label} · ${formatDate(nextIncome.nextExpectedOn)}` : incomeCandidates.length ? `${incomeCandidates.length} geschat uit transacties` : "Nog niet ingesteld", tone: nextIncome ? undefined : "risk" },
        ]}
      />
      {!canMutate ? <div className="mb-6"><ReadonlyNotice /></div> : null}

      {duplicates.length ? (
        <p className="planning-notice mb-6">
          Mogelijk dubbel: {duplicates.map((signal) => signal.detail.replace(/ lijken dezelfde leverancier.*$/, "")).join("; ")}
        </p>
      ) : null}

      <IncomePlanningSection canMutate={canMutate} incomes={upcomingIncomes} candidates={incomeCandidates} />

      <section className="mb-8" aria-labelledby="fixed-expenses-title">
        <div className="section-head"><h2 id="fixed-expenses-title">Vaste lasten</h2></div>
        <div className="border border-border bg-[var(--color-panel-strong)]">
          {canMutate ? (
            <details className="planning-editor border-b border-border">
              <summary>Nieuwe vaste last toevoegen</summary>
              <form action={saveFixedExpense} className="p-5 pt-1 md:p-6 md:pt-1">
                <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_8rem_9rem_10rem_auto] xl:items-end">
                  <div><FieldLabel htmlFor="supplier">Leverancier</FieldLabel><Input id="supplier" name="supplier" placeholder="KPN" /></div>
                  <div><FieldLabel htmlFor="categoryId">Categorie</FieldLabel><CategorySelect id="categoryId" name="categoryId" categories={fixedCategories} /></div>
                  <div><FieldLabel htmlFor="amount">Bedrag</FieldLabel><Input id="amount" name="amount" inputMode="decimal" placeholder="100,00" /></div>
                  <div><FieldLabel htmlFor="frequency">Frequentie</FieldLabel><FrequencySelect id="frequency" name="frequency" /></div>
                  <FixedExpenseDateFields idPrefix="new-fixed-expense" />
                  <SubmitButton variant="primary" pendingLabel="Opslaan...">Opslaan</SubmitButton>
                </div>
                <label className="mt-4 flex items-center gap-2 text-xs text-[var(--color-text-muted)]">
                  <input name="updateTransactions" type="checkbox" className="h-3.5 w-3.5" />
                  Bestaande transacties van deze leverancier koppelen aan de gekozen categorie
                </label>
              </form>
            </details>
          ) : null}
          {fixedExpenses.length ? (
            <>
              <div className="fixed-list__head hidden md:grid" aria-hidden="true">
                <span>Leverancier</span><span>Categorie</span><span>Frequentie</span><span>Volgende datum</span><span className="text-right">Bedrag</span><span className="text-right">Per maand</span>
              </div>
              <ul className="fixed-list divide-y divide-border">
                {fixedExpenses.map((expense) => (
                  <li key={expense.id}>
                    <FixedExpenseRow canMutate={canMutate} expense={expense} categories={categories} fixedCategories={fixedCategories} amountSuggestion={amountSuggestionById.get(expense.id)} missingMonth={missingIds.has(expense.id) ? latestMonth : undefined} />
                  </li>
                ))}
              </ul>
              <div className="list-total"><span>Totaal per maand</span><strong className="money-value">{formatCurrency(totalMonthly)}</strong></div>
            </>
          ) : (
            <p className="p-5 text-xs text-[var(--color-text-muted)]">Nog geen vaste lasten. {canMutate ? "Voeg er hierboven een toe." : null}</p>
          )}
        </div>
      </section>

      {openCandidates.length ? (
        <details className="planning-editor mb-8 border border-border bg-[var(--color-panel-strong)]">
          <summary>{openCandidates.length} nieuwe terugkerende betaling{openCandidates.length === 1 ? "" : "en"}</summary>
          <div className="divide-y divide-border border-t border-border">
            {openCandidates.map((candidate) => (
              <CandidateRow key={candidate.id} canMutate={canMutate} candidate={candidate} categories={fixedCategories} />
            ))}
          </div>
        </details>
      ) : null}
    </>
  );
}

function IncomePlanningSection({ canMutate, incomes, candidates }: { canMutate: boolean; incomes: RecurringIncome[]; candidates: IncomeForecastSource[] }) {
  return (
    <section id="income-planning" className="mb-8 scroll-mt-24" aria-labelledby="income-planning-title">
      <div className="section-head"><h2 id="income-planning-title">Inkomsten</h2></div>
      <div className="border border-border bg-[var(--color-panel-strong)]">
        {canMutate ? (
          <details className="planning-editor border-b border-border">
            <summary>Nieuw inkomen plannen</summary>
            <form action={saveRecurringIncome} className="grid gap-4 p-5 pt-2 sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_9rem_10rem_10rem_auto] xl:items-end">
              <div><FieldLabel htmlFor="income-label">Naam</FieldLabel><Input id="income-label" name="label" placeholder="Salaris" required /></div>
              <div><FieldLabel htmlFor="income-amount">Bedrag</FieldLabel><Input id="income-amount" name="amount" inputMode="decimal" placeholder="3.250,00" required /></div>
              <div><FieldLabel htmlFor="income-frequency">Frequentie</FieldLabel><FrequencySelect id="income-frequency" name="frequency" /></div>
              <div><FieldLabel htmlFor="income-date">Eerstvolgende betaling</FieldLabel><Input id="income-date" name="nextExpectedOn" type="date" required /></div>
              <SubmitButton variant="primary" pendingLabel="Plannen...">Inkomen plannen</SubmitButton>
            </form>
          </details>
        ) : null}
        <ul className="fixed-list fixed-list--income divide-y divide-border">
          {incomes.map((income) => (
            <li key={income.id}>
              <EditableRow id={`inkomen-${income.id}`} canMutate={canMutate} line={(
                <>
                  <span className="min-w-0"><strong className="block truncate text-sm font-medium text-[var(--color-text)]">{income.label}</strong><span className="fixed-row__meta">{frequencyLabel(income.frequency)} · {formatDate(income.nextExpectedOn)}</span></span>
                  <strong className="money-value text-right font-light text-[var(--color-success)]">+{formatCurrency(income.amount)}</strong>
                </>
              )}>
                <form action={saveRecurringIncome} className="grid gap-3 sm:grid-cols-[9rem_10rem_10rem_auto] sm:items-end">
                  <input type="hidden" name="recurringIncomeId" value={income.id} />
                  <input type="hidden" name="label" value={income.label} />
                  <div><FieldLabel htmlFor={`income-amount-${income.id}`}>Bedrag</FieldLabel><Input id={`income-amount-${income.id}`} name="amount" inputMode="decimal" defaultValue={String(income.amount).replace(".", ",")} /></div>
                  <div><FieldLabel htmlFor={`income-date-${income.id}`}>Eerstvolgende betaling</FieldLabel><Input id={`income-date-${income.id}`} name="nextExpectedOn" type="date" defaultValue={income.nextExpectedOn} /></div>
                  <div><FieldLabel htmlFor={`income-frequency-${income.id}`}>Frequentie</FieldLabel><FrequencySelect id={`income-frequency-${income.id}`} name="frequency" defaultValue={income.frequency} /></div>
                  <SubmitButton size="sm" variant="primary" pendingLabel="Bewaren...">Bewaren</SubmitButton>
                </form>
                <form action={deleteRecurringIncome} className="mt-3">
                  <input type="hidden" name="recurringIncomeId" value={income.id} />
                  <Button type="submit" size="sm" variant="danger">Archiveren</Button>
                </form>
              </EditableRow>
            </li>
          ))}
          {candidates.map((candidate) => (
            <li key={candidate.candidateId}>
              <EditableRow id={`inkomen-${candidate.candidateId}`} canMutate={canMutate} line={(
                <>
                  <span className="min-w-0"><strong className="block truncate text-sm font-medium text-[var(--color-text)]">{candidate.label}</strong><span className="fixed-row__meta">{frequencyLabel(candidate.frequency)} · {formatDate(candidate.date)} · geschat uit {candidate.evidenceCount} perioden, {formatCurrency(candidate.minimumAmount)}–{formatCurrency(candidate.maximumAmount)}</span></span>
                  <strong className="money-value text-right font-light text-[var(--color-success)]">+{formatCurrency(candidate.amount)}</strong>
                </>
              )}>
                <div className="flex flex-wrap items-center gap-2">
                  <form action={saveRecurringIncome}>
                    <input type="hidden" name="label" value={candidate.label} />
                    <input type="hidden" name="amount" value={String(candidate.amount)} />
                    <input type="hidden" name="frequency" value={candidate.frequency} />
                    <input type="hidden" name="nextExpectedOn" value={candidate.date} />
                    <SubmitButton size="sm" variant="primary" pendingLabel="Bevestigen...">Bevestigen</SubmitButton>
                  </form>
                  <form action={rejectRecurringIncomeCandidate}>
                    <input type="hidden" name="candidateId" value={candidate.candidateId} />
                    <input type="hidden" name="label" value={candidate.label} />
                    <Button type="submit" size="sm" variant="ghost">Niet gebruiken</Button>
                  </form>
                  <Link href={`/transacties?q=${encodeURIComponent(candidate.label)}&kind=inkomen`} className="inline-flex min-h-9 items-center px-3 text-xs text-brand underline-offset-4 hover:underline">Brontransacties</Link>
                </div>
              </EditableRow>
            </li>
          ))}
        </ul>
        {!incomes.length && !candidates.length ? <p className="p-5 text-xs text-[var(--color-text-muted)]">Nog geen inkomen. {canMutate ? "Plan je salaris hierboven." : null}</p> : null}
      </div>
    </section>
  );
}

/** A read-only line; for editors a <details> that opens the edit form. The id lets /vaste-lasten#… open the right row. */
function EditableRow({ id, canMutate, quiet = false, line, children }: { id: string; canMutate: boolean; quiet?: boolean; line: React.ReactNode; children: React.ReactNode }) {
  const className = quiet ? "fixed-row fixed-row--quiet scroll-mt-24" : "fixed-row scroll-mt-24";
  if (!canMutate) return <div id={id} className={className}><div className="fixed-row__line">{line}</div></div>;
  return (
    <details id={id} className={className}>
      <summary className="fixed-row__line">{line}</summary>
      <div className="border-t border-border bg-[var(--color-surface)] p-4 md:px-6">{children}</div>
    </details>
  );
}

function FixedExpenseRow({ canMutate, expense, categories, fixedCategories, amountSuggestion, missingMonth }: { canMutate: boolean; expense: FixedExpense; categories: Category[]; fixedCategories: Category[]; amountSuggestion?: AmountSuggestion; missingMonth?: string }) {
  const changed = expense.previousAmount != null && expense.previousAmount !== expense.amount;
  const dueDate = fixedExpenseDueDate(expense);
  const category = getCategoryName(categories, expense.categoryId);
  const prefix = `vaste-last-${expense.id}`;
  const meta = [
    installmentLabel(expense.installment),
    changed ? `was ${formatCurrency(expense.previousAmount ?? expense.amount)}` : undefined,
    missingMonth ? `Niet gezien in ${formatMonthLabel(missingMonth)}` : undefined,
    expense.manualDueDateExpired ? "Datum verlopen" : undefined,
  ].filter(Boolean);

  return (
    <EditableRow id={prefix} canMutate={canMutate} quiet={Boolean(missingMonth)} line={(
      <>
        <span className="min-w-0">
          <strong className="block truncate text-sm font-medium text-[var(--color-text)]">{expense.supplier}</strong>
          <span className="fixed-row__meta block md:hidden">{category} · {frequencyLabel(expense.frequency)} · {dueDate ? formatDate(dueDate) : "datum onbekend"}</span>
          {meta.length ? <span className="fixed-row__meta block">{meta.join(" · ")}</span> : null}
        </span>
        <span className="hidden truncate text-xs text-[var(--color-text-muted)] md:block">{category}</span>
        <span className="hidden text-xs text-[var(--color-text-muted)] md:block">{frequencyLabel(expense.frequency)}</span>
        <span className="hidden text-xs text-[var(--color-text-muted)] md:block" title={dueDate && !expense.nextDueOn ? `Schatting, ${dueDateConfidenceLabel(expense.dueDateConfidence)} zekerheid` : undefined}>{dueDate ? formatDate(dueDate) : "onbekend"}{dueDate && !expense.nextDueOn ? " (geschat)" : ""}</span>
        <span className="fixed-row__amount">
          <strong className="money-value text-sm font-light text-[var(--color-text)]">{formatCurrency(expense.amount)}</strong>
          {amountSuggestion ? <FixedExpenseAmountSuggestion suggestion={amountSuggestion} canMutate={canMutate} className="mt-0.5 flex" /> : null}
        </span>
        <span className="money-value hidden text-right text-xs text-[var(--color-text-muted)] md:block">{formatCurrency(monthlyAmount(expense))}</span>
      </>
    )}>
      <form action={saveFixedExpense} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_8rem_9rem_minmax(10rem,1fr)] xl:items-start">
        <input type="hidden" name="fixedExpenseId" value={expense.id} />
        <div><FieldLabel htmlFor={`${prefix}-supplier`}>Leverancier</FieldLabel><Input id={`${prefix}-supplier`} name="supplier" defaultValue={expense.supplier} /></div>
        <div><FieldLabel htmlFor={`${prefix}-category`}>Categorie</FieldLabel><CategorySelect id={`${prefix}-category`} name="categoryId" categories={fixedCategories} defaultValue={expense.categoryId} /></div>
        <div><FieldLabel htmlFor={`${prefix}-amount`}>Bedrag</FieldLabel><Input id={`${prefix}-amount`} name="amount" inputMode="decimal" defaultValue={String(expense.amount).replace(".", ",")} /></div>
        <div><FieldLabel htmlFor={`${prefix}-frequency`}>Frequentie</FieldLabel><FrequencySelect id={`${prefix}-frequency`} name="frequency" defaultValue={expense.frequency} /></div>
        <FixedExpenseDateFields
          idPrefix={`${prefix}-date`}
          manualDate={expense.nextDueOn}
          estimatedDate={expense.estimatedNextDueOn}
          confidence={expense.dueDateConfidence}
          evidenceCount={expense.dueDateEvidenceCount}
          expired={expense.manualDueDateExpired}
        />
        <div className="sm:col-span-2 xl:col-span-5"><SubmitButton size="sm" variant="primary" pendingLabel="Bewaren...">Bewaren</SubmitButton></div>
      </form>
      <form action={deleteFixedExpense} className="mt-3">
        <input type="hidden" name="fixedExpenseId" value={expense.id} />
        <Button type="submit" size="sm" variant="danger">Archiveren</Button>
      </form>
    </EditableRow>
  );
}

function fixedExpenseDueDate(expense: FixedExpense) {
  return expense.nextDueOn ?? expense.estimatedNextDueOn;
}

function CandidateRow({ canMutate, candidate, categories }: { canMutate: boolean; candidate: FixedExpenseCandidate; categories: Array<{ id: string; name: string }> }) {
  const defaultCategoryId = categories.some((category) => category.id === candidate.categoryId) ? candidate.categoryId : categories[0]?.id;
  const prefix = `kandidaat-${candidate.id}`;

  return (
    <article className="grid gap-4 p-5 md:p-6 xl:grid-cols-[minmax(0,1fr)_minmax(26rem,0.85fr)] xl:items-center xl:gap-8">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-medium text-[var(--color-text)]">{candidate.supplier}</h3>
          {candidate.duplicateOf?.length ? <StatusBadge tone="warning"><AlertTriangle aria-hidden="true" size={12} /> Mogelijke dubbeling</StatusBadge> : null}
        </div>
        <p className="mt-1 text-xs text-[var(--color-text-muted)]">
          {formatCurrency(candidate.amount)} · {frequencyLabel(candidate.frequency)} · {candidate.categoryName} · {candidate.transactionCount} transacties in {candidate.monthsSeen} maanden ({candidate.confidence}% zeker)
        </p>
        {candidate.duplicateOf?.length ? <p className="mt-1 text-xs text-[var(--color-text-muted)]">Lijkt op {candidate.duplicateOf.map((duplicate) => `${duplicate.supplier} (${formatCurrency(duplicate.amount)})`).join(", ")}</p> : null}
      </div>
      {canMutate ? (
        <div className="grid gap-2">
          <form action={saveFixedExpense} className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_8rem_9rem_auto] sm:items-end">
            <div><FieldLabel htmlFor={`${prefix}-supplier`}>Leverancier</FieldLabel><Input id={`${prefix}-supplier`} name="supplier" defaultValue={candidate.supplier} /></div>
            <div><FieldLabel htmlFor={`${prefix}-category`}>Categorie</FieldLabel><CategorySelect id={`${prefix}-category`} name="categoryId" categories={categories} defaultValue={defaultCategoryId} /></div>
            <div><FieldLabel htmlFor={`${prefix}-amount`}>Bedrag</FieldLabel><Input id={`${prefix}-amount`} name="amount" inputMode="decimal" defaultValue={String(candidate.amount).replace(".", ",")} /></div>
            <div><FieldLabel htmlFor={`${prefix}-frequency`}>Frequentie</FieldLabel><FrequencySelect id={`${prefix}-frequency`} name="frequency" defaultValue={candidate.frequency} /></div>
            <SubmitButton size="sm" variant="primary" pendingLabel="Accepteren...">Accepteren</SubmitButton>
            <input type="hidden" name="updateTransactions" value="on" />
            <input type="hidden" name="dueDateMode" value="automatic" />
          </form>
          <form action={rejectFixedExpenseCandidate} className="flex justify-end">
            <input type="hidden" name="candidateId" value={candidate.id} />
            <input type="hidden" name="supplier" value={candidate.supplier} />
            <input type="hidden" name="reason" value="Geen vaste last" />
            <Button type="submit" size="sm" variant="ghost"><Ban aria-hidden="true" size={13} /> Weigeren</Button>
          </form>
        </div>
      ) : null}
    </article>
  );
}

function CategorySelect({ id, name, categories, defaultValue }: { id: string; name: string; categories: Array<{ id: string; name: string }>; defaultValue?: string }) {
  return (
    <Select id={id} name={name} defaultValue={defaultValue}>
      {categories.map((category) => (
        <option key={category.id} value={category.id}>
          {category.name}
        </option>
      ))}
    </Select>
  );
}

function FrequencySelect({ id, name, defaultValue = "maandelijks" }: { id: string; name: string; defaultValue?: Frequency }) {
  return (
    <Select id={id} name={name} defaultValue={defaultValue}>
      <option value="maandelijks">Maandelijks</option>
      <option value="vierwekelijks">Elke 4 weken</option>
      <option value="kwartaal">Kwartaal</option>
      <option value="jaarlijks">Jaarlijks</option>
    </Select>
  );
}

function frequencyLabel(frequency: Frequency) {
  if (frequency === "vierwekelijks") return "Elke 4 weken";
  if (frequency === "jaarlijks") return "Jaarlijks";
  if (frequency === "kwartaal") return "Kwartaal";
  return "Maandelijks";
}
