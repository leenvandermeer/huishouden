"use client";

import Link from "next/link";
import { ArrowDownUp, ArrowLeft, ArrowRight, CheckSquare, ChevronLeft, ChevronRight, Download } from "lucide-react";
import { flexRender } from "@tanstack/react-table";
import { getCoreRowModel, useLegacyTable as useReactTable, type LegacyColumnDef as ColumnDef } from "@tanstack/react-table/legacy";
import { useEffect, useMemo, useRef, useState } from "react";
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
        <p className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-lg)] border border-border bg-[var(--color-warning-subtle)] px-3 py-2 text-xs text-[var(--color-text)]">
          <span>Je ziet alleen transacties zonder categorie. Kies een categorie, dan verdwijnt de transactie uit deze lijst.</span>
          <Link href="/transacties" className="inline-flex items-center gap-1 font-semibold text-brand hover:underline"><ArrowLeft aria-hidden="true" size={13} /> Alle transacties</Link>
        </p>
      ) : uncategorizedCount > 0 ? (
        <p className="flex flex-wrap items-center gap-2 rounded-[var(--radius-lg)] border border-border bg-[var(--color-warning-subtle)] px-3 py-2 text-xs text-[var(--color-text)]">
          <strong>{uncategorizedCount.toLocaleString("nl-NL")} {uncategorizedCount === 1 ? "transactie" : "transacties"} zonder categorie</strong>
          <span aria-hidden="true">·</span>
          <Link href="/transacties?mode=review" className="inline-flex items-center gap-1 font-semibold text-brand hover:underline">Toon <ArrowRight aria-hidden="true" size={13} /></Link>
        </p>
      ) : null}

      <section className="surface-panel rounded-[var(--radius-lg)]">
        {canEdit && targetCount > 0 ? (
          <form action={bulkChangeTransactionCategory} className="flex flex-wrap items-center gap-2 border-b border-border bg-[var(--color-brand-subtle)] px-3 py-2">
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
        <div className="grid gap-2 p-3 md:hidden">
          {visible.map((transaction) => (
            <article key={transaction.id} className="flow-card rounded-[var(--radius-lg)] p-3">
              <div className="flex items-start justify-between gap-3">
                <div className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] gap-2">
                  {canEdit && transaction.kind !== "interne_overboeking" ? (
                    <input
                      type="checkbox"
                      className="mt-0.5 h-3.5 w-3.5"
                      aria-label={`Selecteer transactie ${formatDate(transaction.date)} ${transaction.counterparty}`}
                      checked={applyToAllFiltered || selectedSet.has(transaction.id)}
                      onChange={(event) => toggleTransaction(transaction.id, event.target.checked)}
                    />
                  ) : <span />}
                  <div className="min-w-0">
                    <p className="text-[0.68rem] font-semibold text-[var(--color-text-subtle)]">{formatDate(transaction.date)}</p>
                    <strong className="mt-1 block truncate text-sm text-brand" title={transaction.description}>{transactionLabel(transaction)}</strong>
                    <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[0.68rem] text-[var(--color-text-subtle)]"><span className="truncate">{accountName(transaction)}</span><OneOffControl transaction={transaction} canEdit={canEdit} /></span>
                  </div>
                </div>
                <Amount value={transaction.amount} className="shrink-0 text-sm" />
              </div>
              <div className="mt-3">
                <CategoryCell transaction={transaction} canEdit={canEdit} categories={categories} sortedCategories={sortedCategories} />
              </div>
            </article>
          ))}
          {visible.length === 0 ? <EmptyState review={Boolean(filters.review)} /> : null}
        </div>
        <TransactionTable
          accountName={accountName}
          allVisibleSelected={applyToAllFiltered || allVisibleSelected}
          applyToAllFiltered={applyToAllFiltered}
          canEdit={canEdit}
          categories={categories}
          filters={filters}
          onToggleTransaction={toggleTransaction}
          onToggleVisible={toggleVisible}
          selectedSet={selectedSet}
          sortedCategories={sortedCategories}
          transactions={visible}
          visibleEditableCount={visibleEditableIds.length}
        />
      </section>
    </section>
  );
}

function TransactionTable({
  accountName,
  allVisibleSelected,
  applyToAllFiltered,
  canEdit,
  categories,
  filters,
  onToggleTransaction,
  onToggleVisible,
  selectedSet,
  sortedCategories,
  transactions,
  visibleEditableCount,
}: {
  accountName: (transaction: Transaction) => string;
  allVisibleSelected: boolean;
  applyToAllFiltered: boolean;
  canEdit: boolean;
  categories: Category[];
  filters: TransactionSearchFilters;
  onToggleTransaction: (id: string, checked: boolean) => void;
  onToggleVisible: (checked: boolean) => void;
  selectedSet: Set<string>;
  sortedCategories: Category[];
  transactions: Transaction[];
  visibleEditableCount: number;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const columns: ColumnDef<Transaction>[] = [
    {
      id: "select",
      size: 36,
      header: () => canEdit ? (
        <input type="checkbox" className="h-3.5 w-3.5" aria-label="Selecteer alle zichtbare transacties" checked={allVisibleSelected} disabled={visibleEditableCount === 0} onChange={(event) => onToggleVisible(event.target.checked)} />
      ) : null,
      cell: ({ row }) => canEdit && row.original.kind !== "interne_overboeking" ? (
        <input type="checkbox" className="h-3.5 w-3.5" aria-label={`Selecteer transactie ${formatDate(row.original.date)} ${row.original.counterparty}`} checked={applyToAllFiltered || selectedSet.has(row.original.id)} onChange={(event) => onToggleTransaction(row.original.id, event.target.checked)} />
      ) : null,
    },
    {
      accessorKey: "date",
      header: () => <SortHeader field="date" filters={filters}>Datum</SortHeader>,
      size: 92,
      cell: ({ getValue }) => formatDate(String(getValue())),
    },
    {
      id: "description",
      header: () => <SortHeader field="counterparty" filters={filters}>Omschrijving</SortHeader>,
      size: 300,
      cell: ({ row }) => (
        <div className="min-w-0" title={row.original.description}>
          <span className="block truncate font-semibold text-[var(--color-text)]">{transactionLabel(row.original)}</span>
          <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[0.68rem] text-[var(--color-text-subtle)]"><span className="truncate">{accountName(row.original)}</span><OneOffControl transaction={row.original} canEdit={canEdit} /></span>
        </div>
      ),
    },
    {
      accessorKey: "amount",
      header: () => <SortHeader field="amount" filters={filters} align="right">Bedrag</SortHeader>,
      size: 110,
      cell: ({ row }) => <Amount value={row.original.amount} className="block text-right" />,
    },
    {
      id: "category",
      header: () => <SortHeader field="category" filters={filters}>Categorie</SortHeader>,
      size: 320,
      cell: ({ row }) => <CategoryCell transaction={row.original} canEdit={canEdit} categories={categories} sortedCategories={sortedCategories} />,
    },
  ];
  const table = useReactTable({ data: transactions, columns, getCoreRowModel: getCoreRowModel() });

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollLeft = 0;
  }, [transactions]);

  return (
    <div ref={scrollRef} className="transaction-table-scroll hidden md:block">
      <table className="data-table-modern w-full min-w-[52rem] table-fixed text-left text-xs">
        <thead>
          {table.getHeaderGroups().map((headerGroup) => (
            <tr key={headerGroup.id}>
              {headerGroup.headers.map((header) => <th key={header.id} className="px-3 py-2.5" style={{ width: header.getSize() }}>{header.isPlaceholder ? null : flexRender(header.column.columnDef.header, header.getContext())}</th>)}
            </tr>
          ))}
        </thead>
        <tbody>
          {table.getRowModel().rows.map((row) => (
            <tr key={row.id}>
              {row.getVisibleCells().map((cell) => <td key={cell.id} className="px-3 py-2.5 align-top">{flexRender(cell.column.columnDef.cell, cell.getContext())}</td>)}
            </tr>
          ))}
          {!transactions.length ? <tr><td colSpan={columns.length} className="px-3 py-2"><EmptyState review={Boolean(filters.review)} /></td></tr> : null}
        </tbody>
      </table>
    </div>
  );
}

function CategoryCell({ transaction, canEdit, categories, sortedCategories }: { transaction: Transaction; canEdit: boolean; categories: Category[]; sortedCategories: Category[] }) {
  if (transaction.kind === "interne_overboeking") return <span className="text-[0.7rem] text-[var(--color-text-subtle)]">Eigen overboeking, telt niet mee</span>;
  if (!canEdit) {
    return (
      <span className={cn("inline-block max-w-full truncate rounded-md px-2 py-1 text-[0.72rem] font-bold", transaction.categoryId ? "bg-[var(--color-brand-subtle)] text-brand" : "bg-[var(--color-warning-subtle)] text-amber-900")}>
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
      {isOneOff ? <span className="rounded-full bg-[var(--color-brand-subtle)] px-1.5 py-px text-[0.6rem] font-bold uppercase tracking-[0.08em] text-brand" title={transaction.oneOffOverride != null ? "Zelf als eenmalig gemarkeerd" : "Automatisch herkend als eenmalige grote post; telt niet mee in je gewone tempo"}>Eenmalig</span> : null}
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
  return <strong className={cn("tabular-nums", value < 0 ? "text-[var(--color-text)]" : "text-emerald-700", className)}>{formatCurrency(value)}</strong>;
}

function EmptyState({ review }: { review: boolean }) {
  return (
    <p className="rounded-md bg-[var(--color-surface)] px-3 py-6 text-center text-xs text-[var(--color-text-muted)]">
      {review ? "Alle transacties hebben een categorie." : "Geen transacties gevonden voor deze filters."}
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

function SortHeader({ field, filters, children, align }: { field: NonNullable<TransactionSearchFilters["sortBy"]>; filters: TransactionSearchFilters; children: React.ReactNode; align?: "right" }) {
  const active = (filters.sortBy ?? "date") === field;
  const nextDirection = active && filters.sortDirection !== "asc" ? "asc" : "desc";
  const params = transactionFiltersToParams({ ...filters, sortBy: field, sortDirection: nextDirection });
  return <Link href={`/transacties?${params.toString()}`} className={cn("inline-flex items-center gap-1 hover:text-brand", align === "right" && "w-full justify-end", active && "text-brand")}><span>{children}</span><ArrowDownUp aria-hidden="true" size={11} /></Link>;
}

function PaginationLink({ children, disabled, href }: { children: React.ReactNode; disabled: boolean; href: string }) {
  if (disabled) {
    return (
      <span className="inline-flex min-h-7 items-center justify-center gap-1.5 rounded-md border border-border bg-white px-2 text-xs font-semibold text-[var(--color-text-subtle)] opacity-45">
        {children}
      </span>
    );
  }

  return (
    <Link className="inline-flex min-h-7 items-center justify-center gap-1.5 rounded-md border border-border bg-white px-2 text-xs font-semibold text-brand transition-colors duration-200 hover:border-brand hover:bg-[var(--color-brand-subtle)]" href={href}>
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
