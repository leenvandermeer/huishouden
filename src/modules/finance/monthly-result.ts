/**
 * Resultaatdefinitie (rekencontract 3.3.0, sectie "Inkomsten en uitgaven in de maandreeks").
 *
 * Eén indeling voor de historische maandreeks: Vandaag-signalen, Vier antwoorden, Trends,
 * jaartabel, rapportages en CSV gebruiken dezelfde bakken. Elke transactie valt in precies
 * één bak of telt niet mee:
 *
 * - niet mee: interne overboeking (soort of `internal_transfer_group`) en de categorieën
 *   sparen, banksparen, potje-opname, ontsparen en beleggen (`NON_SPENDING_CATEGORY_IDS`);
 * - `inkomen`: alle bedragen (positief én negatief) in een categorie van soort inkomen,
 *   plus positieve bedragen zonder categorie. Een terugstorting verlaagt dus het inkomen;
 * - `vaste_last` / `reservering`: alle bedragen in een categorie van die soort;
 * - `variabele_uitgave`: alle bedragen in de overige categorieën, plus negatieve bedragen
 *   zonder categorie.
 *
 * Inkomsten = Σ bedrag in `inkomen`; uitgaven per soort = −Σ bedrag in die soort, zodat een
 * retour of tikkie de uitgave in de eigen soort verlaagt. Inkomsten − totaal uitgaven is gelijk
 * aan de som van alle meetellende bedragen, precies wat de oude bruto-definitie ook als netto gaf.
 */
import { NON_SPENDING_CATEGORY_IDS } from "./financial-contract";

export type ResultBucket = "inkomen" | "vaste_last" | "variabele_uitgave" | "reservering";
export const EXPENSE_BUCKETS = ["vaste_last", "variabele_uitgave", "reservering"] as const satisfies readonly ResultBucket[];
export type ExpenseBucket = (typeof EXPENSE_BUCKETS)[number];

export interface ResultTransaction {
  amount: number;
  /** Soort van de transactie; alleen `interne_overboeking` is hier van belang. */
  kind: string;
  internalTransferGroup?: string | null;
  categoryId?: string | null;
  /** Soort van de categorie; leeg = zonder categorie. */
  categoryKind?: string | null;
}

const nonSpending = new Set<string>(NON_SPENDING_CATEGORY_IDS);

export function isExcludedFromResult(transaction: Pick<ResultTransaction, "kind" | "internalTransferGroup" | "categoryId">) {
  return transaction.kind === "interne_overboeking"
    || Boolean(transaction.internalTransferGroup)
    || (transaction.categoryId ? nonSpending.has(transaction.categoryId) : false);
}

/** The bucket of one transaction, or undefined when it does not count (internal, savings, investing). */
export function resultBucket(transaction: ResultTransaction): ResultBucket | undefined {
  if (isExcludedFromResult(transaction)) return undefined;
  const categoryKind = transaction.categoryId ? transaction.categoryKind : undefined;
  if (!categoryKind) return transaction.amount > 0 ? "inkomen" : "variabele_uitgave";
  if (categoryKind === "inkomen" || categoryKind === "vaste_last" || categoryKind === "reservering") return categoryKind;
  return "variabele_uitgave";
}

/** Contribution of a transaction to its bucket: income counts as is, expenses with the sign flipped. */
export function resultAmount(bucket: ResultBucket, amount: number) {
  return bucket === "inkomen" ? amount : -amount;
}

export interface ResultTotals {
  income: number;
  /** Part of income without a category. */
  uncategorizedIncome: number;
  fixedExpenses: number;
  variableExpenses: number;
  reservationExpenses: number;
  /** fixedExpenses + variableExpenses + reservationExpenses */
  spendableExpenses: number;
  /** income − spendableExpenses */
  result: number;
}

export function sumResult(transactions: ResultTransaction[]): ResultTotals {
  const cents = { inkomen: 0, vaste_last: 0, variabele_uitgave: 0, reservering: 0, uncategorized: 0 };
  for (const transaction of transactions) {
    const bucket = resultBucket(transaction);
    if (!bucket) continue;
    const value = Math.round(resultAmount(bucket, transaction.amount) * 100);
    cents[bucket] += value;
    if (bucket === "inkomen" && !(transaction.categoryId && transaction.categoryKind)) cents.uncategorized += value;
  }
  const spendable = cents.vaste_last + cents.variabele_uitgave + cents.reservering;
  return {
    income: cents.inkomen / 100,
    uncategorizedIncome: cents.uncategorized / 100,
    fixedExpenses: cents.vaste_last / 100,
    variableExpenses: cents.variabele_uitgave / 100,
    reservationExpenses: cents.reservering / 100,
    spendableExpenses: spendable / 100,
    result: (cents.inkomen - spendable) / 100,
  };
}

// ---------- SQL: the same buckets, used by every query of the monthly series ----------

function sqlList(ids: readonly string[]) {
  return ids.map((id) => `'${id.replaceAll("'", "''")}'`).join(", ");
}

/**
 * SQL expression with the bucket of a transaction (`'inkomen'`, `'vaste_last'`,
 * `'variabele_uitgave'`, `'reservering'`) or null when it does not count. Needs
 * `left join categories <c> on <c>.id = <t>.category_id`.
 */
export function resultBucketSql(t = "t", c = "c") {
  return `(case
    when ${t}.kind = 'interne_overboeking' or ${t}.internal_transfer_group is not null then null
    when coalesce(${t}.category_id, '') in (${sqlList(NON_SPENDING_CATEGORY_IDS)}) then null
    when ${c}.kind is null then case when ${t}.amount > 0 then 'inkomen' else 'variabele_uitgave' end
    when ${c}.kind in ('inkomen', 'vaste_last', 'reservering') then ${c}.kind::text
    else 'variabele_uitgave'
  end)`;
}

/**
 * Aggregate columns of the monthly series (all `::text`): income, uncategorized_income,
 * spendable_expenses, fixed_expenses, variable_expenses, reservation_expenses, one_off_expenses,
 * one_off_variable_expenses and one_off_income. Needs the categories join of `resultBucketSql`.
 */
export function monthlyResultColumnsSql(t = "t", c = "c") {
  const bucket = resultBucketSql(t, c);
  const expense = `${bucket} in (${sqlList(EXPENSE_BUCKETS)})`;
  const oneOff = `coalesce(${t}.one_off_override, ${t}.one_off_auto)`;
  return `
         coalesce(sum(${t}.amount) filter (where ${bucket} = 'inkomen'), 0)::text as income,
         coalesce(sum(${t}.amount) filter (where ${bucket} = 'inkomen' and ${c}.kind is null), 0)::text as uncategorized_income,
         coalesce(sum(-${t}.amount) filter (where ${expense}), 0)::text as spendable_expenses,
         coalesce(sum(-${t}.amount) filter (where ${bucket} = 'vaste_last'), 0)::text as fixed_expenses,
         coalesce(sum(-${t}.amount) filter (where ${bucket} = 'variabele_uitgave'), 0)::text as variable_expenses,
         coalesce(sum(-${t}.amount) filter (where ${bucket} = 'reservering'), 0)::text as reservation_expenses,
         coalesce(sum(-${t}.amount) filter (where ${expense} and ${oneOff}), 0)::text as one_off_expenses,
         coalesce(sum(-${t}.amount) filter (where ${bucket} = 'variabele_uitgave' and ${oneOff}), 0)::text as one_off_variable_expenses,
         coalesce(sum(${t}.amount) filter (where ${bucket} = 'inkomen' and ${oneOff}), 0)::text as one_off_income`;
}

/** Income and expenses only (lists and account pages), same buckets. */
export function resultTotalsColumnsSql(t = "t", c = "c") {
  const bucket = resultBucketSql(t, c);
  return `
         coalesce(sum(${t}.amount) filter (where ${bucket} = 'inkomen'), 0)::text as income,
         coalesce(sum(-${t}.amount) filter (where ${bucket} in (${sqlList(EXPENSE_BUCKETS)})), 0)::text as expenses`;
}
