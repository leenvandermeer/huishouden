import { redirect } from "next/navigation";
import { TransactionSearch } from "@/components/finance/transaction-search";
import { requireUser } from "@/modules/auth/service";
import { PageHeader } from "@/components/ui";
import { formatCurrency } from "@/lib/format";
import { getCategoryReviewCount, getFinanceMetadataFromDatabase, getTransactionCounterAccountsFromDatabase, getTransactionMonthsFromDatabase, searchTransactionsFromDatabase } from "@/modules/finance/repository";
import { parseTransactionFilters } from "@/modules/finance/transaction-query";

export default async function TransactionsPage({ searchParams }: { searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  const params = (await searchParams) ?? {};
  const parsedFilters = parseTransactionFilters(params);
  const user = await requireUser();
  const [{ accounts, categories }, months, counterAccounts, uncategorizedCount] = await Promise.all([
    getFinanceMetadataFromDatabase(),
    getTransactionMonthsFromDatabase(),
    getTransactionCounterAccountsFromDatabase(),
    getCategoryReviewCount(),
  ]);
  const rawCounterAccount = single(params.counterAccount);
  if (rawCounterAccount) {
    redirect(counterAccountRedirectPath(params, counterAccounts.find((account) => account.value === rawCounterAccount)?.key));
  }
  const filters = {
    ...parsedFilters,
    counterAccount: counterAccounts.find((account) => account.key === parsedFilters.counterAccountKey)?.value,
  };
  const result = await searchTransactionsFromDatabase(filters);
  return (
    <>
      <PageHeader
        eyebrow="Transacties"
        title={filters.review ? "Zonder categorie" : "Transacties"}
        description={filters.review ? "Kies een categorie; hij wordt direct opgeslagen." : "Zoek een betaling of kies direct een andere categorie."}
        stats={[
          { label: "Aantal", value: result.total.toLocaleString("nl-NL"), detail: result.total === 1 ? "transactie" : "transacties", lead: true },
          { label: "Inkomsten", value: formatCurrency(result.totals.income), tone: "positive" },
          { label: "Uitgaven", value: formatCurrency(result.totals.expenses) },
        ]}
      />
      <TransactionSearch accounts={accounts} canEdit={user.role !== "readonly"} categories={categories} counterAccounts={counterAccounts} filters={filters} months={months} result={result} uncategorizedCount={uncategorizedCount} />
    </>
  );
}

function single(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function counterAccountRedirectPath(params: Record<string, string | string[] | undefined>, counterAccountKey?: string) {
  const next = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (key === "counterAccount") continue;
    const text = single(value);
    if (text) next.set(key, text);
  }
  if (counterAccountKey) next.set("counterAccountKey", counterAccountKey);
  const query = next.toString();
  return query ? `/transacties?${query}` : "/transacties";
}
