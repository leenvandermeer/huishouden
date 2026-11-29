"use client";

import Link from "next/link";
import { ArrowDown, ArrowDownUp, ArrowLeft, ArrowUp, ArrowRight, CheckSquare, ChevronLeft, ChevronRight, Download } from "lucide-react";
import { useMemo, useState } from "react";
import { useFormStatus } from "react-dom";
import { usePathname, useSearchParams } from "next/navigation";
import { Button, Select } from "@/components/ui";
import { formatCurrency, formatDate } from "@/lib/format";
import { cn } from "@/lib/cn";
import { CategoryCorrectionForm } from "@/components/finance/category-correction-form";
import { TransactionFilterForm } from "@/components/finance/transaction-filter-form";
import { bulkChangeTransactionCategory, setTransactionOneOff } from "@/modules/finance/actions";
import { getCategoryName } from "@/modules/finance/reporting";
import type { TransactionSearchFilters, TransactionSearchResult } from "@/modules/finance/repository";
import { transactionFiltersToParams } from "@/modules/finance/transaction-query";
import type { Account, Category, Transaction } from "@/modules/finance/types";

interface TransactionSearchProps {
  accounts: Account[];
  canEdit?: boolean;
  categories: Category[];
  counterAccounts: Array<{ key: string; value: string; count: number }>;
  filters: TransactionSearchFilters;
  months: string[];
  result: TransactionSearchResult;
  uncategorizedCount: number;
}

export function TransactionSearch({ accounts, canEdit = true, categories, counterAccounts, filters, months, result, uncategorizedCount }: TransactionSearchProps) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const safePage = Math.min(result.page, result.pageCount);
  const visible = result.transactions;
  const sortedCategories = useMemo(() => [...categories].sort((a, b) => a.name.localeCompare(b.name, "nl", { sensitivity: "base" })), [categories]);
  const accountNames = useMemo(() => new Map(accounts.map((account) => [account.id, account.name])), [accounts]);
  const visibleEditableIds = useMemo(() => visible.filter((transaction) => transaction.kind !== "interne_overboeking").map((transaction) => transaction.id), [visible]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [applyToAllFiltered, setApplyToAllFiltered] = useState(false);
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const allVisibleSelected = visibleEditableIds.length > 0 && visibleEditableIds.every((id) => selectedSet.has(id));
  const targetCount = applyToAllFiltered ? result.total : selectedIds.length;
  const returnTo = useMemo(() => {
    const query = searchParams.toString();
    return query ? `${pathname}?${query}` : pathname;
  }, [pathname, searchParams]);
  const accountName = (transaction: Transaction) => transaction.accountName ?? accountNames.get(transaction.accountId) ?? "Onbekende rekening";

  function toggleVisible(checked: boolean) {
    setApplyToAllFiltered(false);
    setSelectedIds((current) => {
      const next = new Set(current);
      for (const id of visibleEditableIds) {
        if (checked) {
          next.add(id);
        } else {
          next.delete(id);
        }
      }
      return Array.from(next);
    });
  }

  function toggleTransaction(transactionId: string, checked: boolean) {
    setApplyToAllFiltered(false);
    setSelectedIds((current) => {
      const next = new Set(current);
      if (checked) {
        next.add(transactionId);
      } else {
        next.delete(transactionId);
      }
      return Array.from(next);
    });
  }

  function clearSelection() {
    setApplyToAllFiltered(false);
    setSelectedIds([]);
  }

  return (
    <section className="space-y-3">
      <TransactionFilterForm key={transactionFilterKey(filters)} accounts={accounts} categories={categories} counterAccounts={counterAccounts} filters={filters} months={months} />

      {filters.review ? (
        <p className="planning-notice flex flex-wrap items-center justify-between gap-2">
          <span>Je ziet alleen transacties zonder categorie. Kies een categorie, dan verdwijnt de transactie uit deze lijst.</span>
          <Link href="/transacties" className="inline-flex items-center gap-1 font-semibold text-brand hover:underline"><ArrowLeft aria-hidden="true" size={13} /> Alle transacties</Link>
        </p>
      ) : uncategorizedCount > 0 ? (
        <p className="planning-notice flex flex-wrap items-center gap-2">
          <strong>{uncategorizedCount.toLocaleString("nl-NL")} {uncategorizedCount === 1 ? "transactie" : "transacties"} zonder categorie</strong>
          <span aria-hidden="true">·</span>
          <Link href="/transacties?mode=review" className="inline-flex items-center gap-1 font-semibold text-brand hover:underline">Toon <ArrowRight aria-hidden="true" size={13} /></Link>
        </p>
      ) : null}

      <section className="border border-border bg-[var(--color-panel-strong)]">
        {canEdit && targetCount > 0 ? (
          <form action={bulkChangeTransactionCategory} className="flex flex-wrap items-center gap-2 border-b border-l-2 border-border border-l-brand px-3 py-2">
            {applyToAllFiltered ? null : selectedIds.map((id) => <input key={id} type="hidden" name="transactionId" value={id} />)}
            {applyToAllFiltered ? <input type="hidden" name="applyToAllFiltered" value="on" /> : null}
            <input type="hidden" name="returnTo" value={returnTo} />
            <input type="hidden" name="q" value={filters.query ?? ""} />
            <input type="hidden" name="month" value={filters.month ?? ""} />
            <input type="hidden" name="accountId" value={filters.accountId ?? ""} />
            <input type="hidden" name="counterAccountKey" value={filters.counterAccountKey ?? ""} />
            <input type="hidden" name="filterCategoryId" value={filters.categoryId ?? ""} />
            <input type="hidden" name="kind" value={filters.kind ?? ""} />
            <input type="hidden" name="minAmount" value={filters.minAmount != null ? String(filters.minAmount) : ""} />
            <input type="hidden" name="maxAmount" value={filters.maxAmount != null ? String(filters.maxAmount) : ""} />
            <input type="hidden" name="mode" value={filters.review ? "review" : ""} />
            <strong className="text-xs text-brand">{targetCount.toLocaleString("nl-NL")} geselecteerd</strong>
            {allVisibleSelected && !applyToAllFiltered && result.total > visibleEditableIds.length ? (
              <button type="button" className="text-xs font-semibold text-brand underline underline-offset-2 hover:no-underline" onClick={() => { setSelectedIds([]); setApplyToAllFiltered(true); }}>
                Alle {result.total.toLocaleString("nl-NL")} gevonden selecteren
              </button>
            ) : null}
            <label htmlFor="bulk-category" className="sr-only">Categorie voor selectie</label>
            <Select id="bulk-category" name="categoryId" defaultValue="" required className="w-auto min-w-[12rem]">
              <option value="" disabled>Categorie</option>
              {sortedCategories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
            </Select>
            <BulkSubmitButton />
            <Button type="button" size="sm" variant="ghost" onClick={clearSelection}>Annuleren</Button>
          </form>
        ) : null}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2">
          <p className="text-[0.68rem] text-[var(--color-text-subtle)]">{result.pageCount > 1 ? `Pagina ${safePage} van ${result.pageCount}` : `${result.total.toLocaleString("nl-NL")} ${result.total === 1 ? "transactie" : "transacties"}`}</p>
          <div className="flex items-center gap-3">
            {canEdit ? <Link href={`/api/export/transactions?${transactionFiltersToParams(filters).toString()}`} className="inline-flex items-center gap-1 text-xs font-semibold text-brand hover:underline"><Download aria-hidden="true" size={13} /> Exporteer</Link> : null}
            {result.pageCount > 1 ? (
              <span className="flex items-center gap-2">
                <PaginationLink disabled={safePage <= 1} href={transactionHref(filters, safePage - 1)}>
                  <ChevronLeft aria-hidden="true" size={14} /> Vorige
                </PaginationLink>
                <PaginationLink disabled={safePage >= result.pageCount} href={transactionHref(filters, safePage + 1)}>
                  Volgende <ChevronRight aria-hidden="true" size={14} />
                </PaginationLink>
              </span>
            ) : null}
          </div>
        </div>
        <SortBar
          allVisibleSelected={applyToAllFiltered || allVisibleSelected}
          canEdit={canEdit}
          filters={filters}
          onToggleVisible={toggleVisible}
          visibleEditableCount={visibleEditableIds.length}
        />
        <ul className="tx-list divide-y divide-border" aria-label="Transacties">
          {visible.map((transaction) => (
            <li key={transaction.id} className="tx-row">
              <span className="tx-row__select">
                {canEdit && transaction.kind !== "interne_overboeking" ? (
                  <input
                    type="checkbox"
                    className="h-3.5 w-3.5"
                    aria-label={`Selecteer transactie ${formatDate(transaction.date)} ${transactionLabel(transaction)}`}
                    checked={applyToAllFiltered || selectedSet.has(transaction.id)}
                    onChange={(event) => toggleTransaction(transaction.id, event.target.checked)}
                  />
                ) : null}
              </span>
              <time dateTime={transaction.date} className="tx-row__date">{formatDate(transaction.date)}</time>
              <div className="min-w-0" title={transaction.description}>
                <strong className="block truncate text-sm font-medium text-[var(--color-text)]">{transactionLabel(transaction)}</strong>
                <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[0.68rem] text-[var(--color-text-subtle)]"><span className="truncate">{accountName(transaction)}</span><OneOffControl transaction={transaction} canEdit={canEdit} /></span>
              </div>
              <Amount value={transaction.amount} className="text-right text-sm" />
              <div className="tx-row__category min-w-0">
                <CategoryCell transaction={transaction} canEdit={canEdit} categories={categories} sortedCategories={sortedCategories} />
              </div>
            </li>
          ))}
        </ul>
        {visible.length === 0 ? <EmptyState review={Boolean(filters.review)} /> : null}
      </section>
    </section>
  );
}

function SortBar({ allVisibleSelected, canEdit, filters, onToggleVisible, visibleEditableCount }: { allVisibleSelected: boolean; canEdit: boolean; filters: TransactionSearchFilters; onToggleVisible: (checked: boolean) => void; visibleEditableCount: number }) {
  return (
    <div className="tx-sortbar">
      {canEdit ? (
        <label className="mr-2 inline-flex min-h-9 items-center gap-2 normal-case tracking-normal">
          <input type="checkbox" className="h-3.5 w-3.5" checked={allVisibleSelected} disabled={visibleEditableCount === 0} onChange={(event) => onToggleVisible(event.target.checked)} />
          <span className="text-xs">Alles op deze pagina</span>
        </label>
      ) : null}
      <span aria-hidden="true">Sorteer op</span>
      <nav aria-label="Sorteren" className="contents">
        <SortLink field="date" filters={filters}>Datum</SortLink>
        <SortLink field="counterparty" filters={filters}>Omschrijving</SortLink>
        <SortLink field="amount" filters={filters}>Bedrag</SortLink>
        <SortLink field="category" filters={filters}>Categorie</SortLink>
      </nav>
    </div>
  );
}

function CategoryCell({ transaction, canEdit, categories, sortedCategories }: { transaction: Transaction; canEdit: boolean; categories: Category[]; sortedCategories: Category[] }) {
  if (transaction.kind === "interne_overboeking") return <span className="text-[0.7rem] text-[var(--color-text-subtle)]">Eigen overboeking, telt niet mee</span>;
  if (!canEdit) {
    return (
      <span className={cn("inline-block max-w-full truncate text-xs", transaction.categoryId ? "text-[var(--color-text)]" : "text-[var(--color-warning)]")}>
        {transaction.categoryId ? getCategoryName(categories, transaction.categoryId) : "Geen categorie"}
      </span>
    );
  }
  const rule = suggestRule(transaction);
  return (
    <CategoryCorrectionForm
      key={`${transaction.id}:${transaction.categoryId ?? ""}`}
      transactionId={transaction.id}
      counterparty={transaction.counterparty}
      categories={sortedCategories}
      categoryId={transaction.categoryId}
      rulePattern={rule.pattern}
      ruleScope={rule.scope}
      suggestedCategoryId={transaction.categoryId ? undefined : transaction.suggestedCategoryId}
      suggestionScore={transaction.categorySuggestionScore}
      suggestionReason={transaction.categorySuggestionReason}
    />
  );
}

/** Small "Eenmalig" badge with a toggle for the user's override (eenmalige grote posten). */
function OneOffControl({ transaction, canEdit }: { transaction: Transaction; canEdit: boolean }) {
  if (transaction.kind === "interne_overboeking") return null;
  const isOneOff = Boolean(transaction.oneOff);
  const offerToggle = canEdit && (isOneOff || transaction.oneOffOverride != null || Math.abs(transaction.amount) >= 500);
  if (!isOneOff && !offerToggle) return null;
  return (
    <span className="inline-flex shrink-0 items-center gap-1">
      {isOneOff ? <span className="border border-border px-1.5 py-px text-[0.6rem] uppercase tracking-[0.12em] text-[var(--color-text)]" title={transaction.oneOffOverride != null ? "Zelf als eenmalig gemarkeerd" : "Automatisch herkend als eenmalige grote post; telt niet mee in je gewone tempo"}>Eenmalig</span> : null}
      {offerToggle ? (
        <form action={setTransactionOneOff} className="inline">
          <input type="hidden" name="transactionId" value={transaction.id} />
          <input type="hidden" name="oneOff" value={isOneOff ? "false" : "true"} />
          <button type="submit" className="text-[0.6rem] font-semibold text-[var(--color-text-subtle)] underline decoration-border underline-offset-2 hover:text-brand" aria-label={isOneOff ? `Markeer ${transactionLabel(transaction)} als niet eenmalig` : `Markeer ${transactionLabel(transaction)} als eenmalig`}>
            {isOneOff ? "niet eenmalig" : "eenmalig?"}
          </button>
        </form>
      ) : null}
    </span>
  );
}

function Amount({ value, className }: { value: number; className?: string }) {
  return <strong className={cn("money-value font-light tabular-nums", value < 0 ? "text-[var(--color-text)]" : "text-[var(--color-success)]", className)}>{formatCurrency(value)}</strong>;
}

function EmptyState({ review }: { review: boolean }) {
  return (
    <p className="px-3 py-6 text-center text-xs text-[var(--color-text-muted)]">
      {review ? "Alle transacties hebben een categorie. " : "Nog geen transacties gevonden. "}<Link href={review ? "/transacties" : "/importeren"} className="text-brand underline-offset-4 hover:underline">{review ? "Alle transacties" : "Importeer transacties"}</Link>
    </p>
  );
}

function BulkSubmitButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" size="sm" variant="primary" disabled={pending}>
      <CheckSquare aria-hidden="true" size={14} /> {pending ? "Bezig..." : "Toepassen"}
    </Button>
  );
}

function transactionLabel(transaction: Transaction) {
  return transaction.counterparty.trim() || transaction.description.trim() || "Onbekend";
}

function suggestRule(transaction: Transaction) {
  const counterparty = normalizeRuleText(transaction.counterparty);
  const counterAccount = normalizeRuleText(transaction.counterAccount ?? "");
  const description = normalizeRuleText(transaction.description);
  if (isPersonLikeCounterparty(counterparty) && counterAccount) return { pattern: `${counterparty} ${counterAccount}`.slice(0, 110), scope: "counterparty_counter_account" as const };
  if (isPersonLikeCounterparty(counterparty) && description) return { pattern: `${counterparty} ${description}`.slice(0, 110), scope: "counterparty_description" as const };
  const merchant = counterparty.replace(/\s+\d{2,}$/g, "").trim();
  return { pattern: merchant || description.slice(0, 110), scope: counterparty ? "counterparty" as const : "description" as const };
}

function normalizeRuleText(value: string) {
  return value.replace(/\s+/g, " ").replace(/\s*"+\s*$/g, "").trim();
}

function isPersonLikeCounterparty(value: string) {
  return /\b(?:van der|van den|de|van)\s+[A-Z][a-z]+/.test(value) || /^[A-Z]\.?\s*[A-Z]?\.?\s+/.test(value);
}

function SortLink({ field, filters, children }: { field: NonNullable<TransactionSearchFilters["sortBy"]>; filters: TransactionSearchFilters; children: string }) {
  const active = (filters.sortBy ?? "date") === field;
  const descending = filters.sortDirection !== "asc";
  const nextDirection = active && descending ? "asc" : "desc";
  const params = transactionFiltersToParams({ ...filters, sortBy: field, sortDirection: nextDirection });
  const state = active ? (descending ? "aflopend" : "oplopend") : undefined;
  return (
    <Link href={`/transacties?${params.toString()}`} aria-current={active ? "true" : undefined} aria-label={active ? `${children}, nu ${state} gesorteerd; klik voor ${nextDirection === "asc" ? "oplopend" : "aflopend"}` : `Sorteer op ${children.toLowerCase()}`}>
      <span>{children}</span>
      {active ? (descending ? <ArrowDown aria-hidden="true" size={11} /> : <ArrowUp aria-hidden="true" size={11} />) : <ArrowDownUp aria-hidden="true" size={11} />}
    </Link>
  );
}

function PaginationLink({ children, disabled, href }: { children: React.ReactNode; disabled: boolean; href: string }) {
  if (disabled) {
    return (
      <span className="inline-flex min-h-7 items-center justify-center gap-1.5 border border-border px-2 text-xs text-[var(--color-text-subtle)] opacity-45">
        {children}
      </span>
    );
  }

  return (
    <Link className="inline-flex min-h-7 items-center justify-center gap-1.5 border border-border px-2 text-xs text-brand transition-colors duration-200 hover:border-brand hover:bg-[var(--color-surface)]" href={href}>
      {children}
    </Link>
  );
}

function transactionHref(filters: TransactionSearchFilters, page: number) {
  const params = transactionFiltersToParams(filters);
  if (page > 1) params.set("page", String(page));
  const query = params.toString();
  return query ? `/transacties?${query}` : "/transacties";
}

function transactionFilterKey(filters: TransactionSearchFilters) {
  return [
    filters.month ?? "alle",
    filters.accountId ?? "alle",
    filters.counterAccountKey ?? "alle",
    filters.categoryId ?? "alle",
    filters.kind ?? "alle",
    filters.minAmount ?? "",
    filters.maxAmount ?? "",
    filters.review ? "review" : "all",
    filters.query ?? "",
  ].join("|");
}
