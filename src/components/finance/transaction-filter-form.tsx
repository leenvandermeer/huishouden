"use client";

import { ChevronDown, X } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState, useTransition } from "react";
import { Button, FieldLabel, Input, Select } from "@/components/ui";
import { Autocomplete } from "@/components/ui/autocomplete";
import { formatMonthLabel } from "@/lib/format";
import { useDebouncedCallback } from "@/lib/use-debounced-callback";
import type { TransactionSearchFilters } from "@/modules/finance/repository";
import type { Account, Category } from "@/modules/finance/types";

interface TransactionFilterFormProps {
  accounts: Account[];
  categories: Category[];
  counterAccounts: Array<{ key: string; value: string; count: number }>;
  filters: TransactionSearchFilters;
  months: string[];
}

/** Kinds that older links may still carry; shown as an extra option so the select reflects the URL. */
const LEGACY_KIND_LABELS: Record<string, string> = {
  vaste_last: "Vaste lasten",
  variabele_uitgave: "Variabele uitgaven",
  reservering: "Reserveringen",
  interne_overboeking: "Tussen eigen rekeningen",
};

export function TransactionFilterForm({ accounts, categories, counterAccounts, filters, months }: TransactionFilterFormProps) {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();
  const [query, setQuery] = useState(filters.query ?? "");
  const debouncedUpdateQuery = useDebouncedCallback((nextQuery: string) => updateFilters({ q: nextQuery }), 900);
  const moreFilterCount = [filters.accountId, filters.counterAccountKey, filters.minAmount, filters.maxAmount].filter((value) => value != null && value !== "").length;
  const hasActiveFilters = Array.from(searchParams.keys()).some((key) => key !== "mode" && key !== "page");
  const legacyKindLabel = filters.kind ? LEGACY_KIND_LABELS[filters.kind] : undefined;

  const sortedCategories = useMemo(
    () => [...categories].sort((a, b) => a.name.localeCompare(b.name, "nl", { sensitivity: "base" })),
    [categories],
  );

  useEffect(() => {
    if (query === (filters.query ?? "")) return;
    debouncedUpdateQuery.run(query);
    return debouncedUpdateQuery.cancel;
  }, [query, filters.query, debouncedUpdateQuery]);

  function updateFilters(updates: Record<string, string>) {
    const params = new URLSearchParams(searchParams.toString());
    for (const [key, value] of Object.entries(updates)) {
      const trimmed = value.trim();
      if (!trimmed || trimmed === "alle") {
        params.delete(key);
      } else {
        params.set(key, trimmed);
      }
    }
    params.delete("page");
    const nextQuery = params.toString();
    if (nextQuery === searchParams.toString()) return;
    startTransition(() => {
      router.replace(nextQuery ? `${pathname}?${nextQuery}` : pathname, { scroll: false });
    });
  }

  function submitFilters(formData: FormData) {
    debouncedUpdateQuery.cancel();
    updateFilters({
      q: String(formData.get("q") ?? ""),
      minAmount: String(formData.get("minAmount") ?? ""),
      maxAmount: String(formData.get("maxAmount") ?? ""),
    });
  }

  function clearFilters() {
    debouncedUpdateQuery.cancel();
    setQuery("");
    const params = new URLSearchParams();
    if (filters.review) params.set("mode", "review");
    startTransition(() => {
      router.replace(params.toString() ? `${pathname}?${params}` : pathname, { scroll: false });
    });
  }

  return (
    <form action={submitFilters} className="surface-panel rounded-[var(--radius-lg)] p-3" aria-busy={isPending}>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(16rem,1.6fr)_repeat(3,minmax(9rem,1fr))] lg:items-end">
        <div className="sm:col-span-2 lg:col-span-1">
          <FieldLabel htmlFor="zoek">Zoeken</FieldLabel>
          <Autocomplete
            id="zoek"
            name="q"
            value={query}
            onChange={setQuery}
            placeholder="Omschrijving, tegenpartij, rekening, bedrag"
            suggestions={counterAccounts.map((item) => ({ label: item.value, value: item.key, count: item.count }))}
          />
        </div>
        <div>
          <FieldLabel htmlFor="periode">Periode</FieldLabel>
          <Select id="periode" name="month" defaultValue={filters.month ?? "alle"} onChange={(event) => updateFilters({ month: event.target.value })}>
            <option value="alle">Alle maanden</option>
            {months.map((item) => <option key={item} value={item}>{formatMonthLabel(item)}</option>)}
          </Select>
        </div>
        <div>
          <FieldLabel htmlFor="categorie">Categorie</FieldLabel>
          <Select id="categorie" name="categoryId" defaultValue={filters.categoryId ?? "alle"} onChange={(event) => updateFilters({ categoryId: event.target.value })}>
            <option value="alle">Alle categorieën</option>
            <option value="geen">Geen categorie</option>
            {sortedCategories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
          </Select>
        </div>
        <div>
          <FieldLabel htmlFor="type">Type</FieldLabel>
          <Select id="type" name="kind" defaultValue={filters.kind ?? "alle"} onChange={(event) => updateFilters({ kind: event.target.value })}>
            <option value="alle">Alles</option>
            <option value="uitgaven">Uitgaven</option>
            <option value="inkomen">Inkomsten</option>
            {legacyKindLabel && filters.kind ? <option value={filters.kind}>{legacyKindLabel}</option> : null}
          </Select>
        </div>
      </div>

      <details className="group mt-3" open={moreFilterCount > 0 || undefined}>
        <summary className="inline-flex min-h-8 cursor-pointer list-none items-center gap-1.5 text-xs font-semibold text-brand marker:content-none">
          Meer filters{moreFilterCount ? ` (${moreFilterCount})` : ""}
          <ChevronDown aria-hidden="true" size={14} className="transition group-open:rotate-180" />
        </summary>
        <div className="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-[repeat(2,minmax(10rem,1fr))_8rem_8rem_auto] lg:items-end">
          <div>
            <FieldLabel htmlFor="rekening">Rekening</FieldLabel>
            <Select id="rekening" name="accountId" defaultValue={filters.accountId ?? "alle"} onChange={(event) => updateFilters({ accountId: event.target.value })}>
              <option value="alle">Alle rekeningen</option>
              {accounts.map((account) => <option key={account.id} value={account.id}>{account.name} - {account.iban}</option>)}
            </Select>
          </div>
          <div>
            <FieldLabel htmlFor="tegenrekening">Tegenpartij</FieldLabel>
            <Select id="tegenrekening" name="counterAccountKey" defaultValue={filters.counterAccountKey ?? "alle"} onChange={(event) => updateFilters({ counterAccountKey: event.target.value })}>
              <option value="alle">Alle tegenpartijen</option>
              {counterAccounts.map((item) => <option key={item.key} value={item.key}>{item.value} ({item.count})</option>)}
            </Select>
          </div>
          <div>
            <FieldLabel htmlFor="minAmount">Min. bedrag</FieldLabel>
            <Input id="minAmount" name="minAmount" defaultValue={filters.minAmount != null ? String(filters.minAmount).replace(".", ",") : ""} inputMode="decimal" placeholder="0,00" />
          </div>
          <div>
            <FieldLabel htmlFor="maxAmount">Max. bedrag</FieldLabel>
            <Input id="maxAmount" name="maxAmount" defaultValue={filters.maxAmount != null ? String(filters.maxAmount).replace(".", ",") : ""} inputMode="decimal" placeholder="500,00" />
          </div>
          <Button type="submit" variant="secondary" disabled={isPending}>Toepassen</Button>
        </div>
      </details>

      <div className="mt-2 flex min-h-6 items-center justify-between gap-2">
        <p aria-live="polite" className="text-[0.62rem] uppercase tracking-[0.22em] text-[var(--color-text-muted)]">{isPending ? "Filteren…" : ""}</p>
        {hasActiveFilters ? (
          <Button type="button" size="sm" variant="ghost" onClick={clearFilters}>
            <X aria-hidden="true" size={14} /> Filters wissen
          </Button>
        ) : null}
      </div>
    </form>
  );
}
