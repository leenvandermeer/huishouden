import { encodeExcelCsv } from "@/lib/csv";
import { BUSINESS_EXTRA_CATEGORY_ID, BUSINESS_INCOME_CATEGORY_ID } from "./business-income";
import type { DashboardInsight } from "./repository";

type BalanceRow = DashboardInsight["balanceSeries"][number];
type CategoryRow = DashboardInsight["categorySeries"][number];

/**
 * flow: an ordinary flow row; sub: an indented part of the row above (business split);
 * oneOff: the indented, muted "waarvan eenmalig"; total: bold with a top border;
 * result: the bottom line; muted: savings and investing; balance: month-end balances.
 */
export type YearMatrixRowVariant = "flow" | "sub" | "oneOff" | "total" | "result" | "muted" | "balance";

export interface YearMatrixRow {
  label: string;
  variant: YearMatrixRowVariant;
  /** null: no data for that month (future or before the first import). */
  values: Array<number | null>;
  /** Flow rows: the year total. Balance rows: the latest month-end balance. */
  total: number | null;
  /** The actual average over the months with data. */
  average: number | null;
}

export interface YearMatrixBlock {
  id: "income" | "expenses" | "result" | "savings" | "balances";
  title: string;
  rows: YearMatrixRow[];
}

export interface YearMatrix {
  year: string;
  months: string[];
  blocks: YearMatrixBlock[];
}

type Getter = (row: BalanceRow | undefined, month: string) => number;
interface RowSpec {
  label: string;
  variant: YearMatrixRowVariant;
  get: Getter;
  /** Only shown when the year has a non-zero value. */
  optional?: boolean;
}

export function buildYearMatrix(rows: BalanceRow[], categoryRows: CategoryRow[], year: string): YearMatrix {
  const months = Array.from({ length: 12 }, (_, index) => `${year}-${String(index + 1).padStart(2, "0")}`);
  const byMonth = new Map(rows.map((row) => [row.month, row]));
  const monthsWithData = new Set([...rows.map((row) => row.month), ...categoryRows.map((row) => row.month)]);
  // Rekencontract 3.3.0: an income category counts net (a return to the business lowers it).
  // categorySeries amounts are absolute; "bijschrijving" rows are the positive ones. Business
  // income is already split per month (salary up to the cap, the rest extra) in categorySeries.
  const signedAmount = (row: CategoryRow) => (row.kind === "bijschrijving" ? row.amount : -row.amount);
  const incomeCategoryAmount = (month: string, categoryId: string) => categoryRows.filter((row) => row.month === month && row.categoryId === categoryId && row.categoryKind === "inkomen").reduce((sum, row) => sum + signedAmount(row), 0);

  // Every income category of this year as its own indented row: salary, business (split per
  // month), extra withdrawals, benefits, other income, and income without a category. The rows
  // add up exactly to "Inkomsten". Largest first, business pair kept together.
  const yearRows = categoryRows.filter((row) => row.month.startsWith(`${year}-`) && row.categoryKind === "inkomen" && row.categoryId);
  const incomeCategories = [...new Map(yearRows.map((row) => [row.categoryId as string, row.label])).entries()]
    .map(([categoryId, label]) => ({ categoryId, label, total: yearRows.filter((row) => row.categoryId === categoryId).reduce((sum, row) => sum + signedAmount(row), 0) }))
    .sort((a, b) => incomeOrder(a.categoryId) - incomeOrder(b.categoryId) || b.total - a.total);
  const incomeSubRows: RowSpec[] = [
    ...incomeCategories.map((category): RowSpec => ({
      label: category.label,
      variant: "sub",
      optional: true,
      get: (_row, month) => incomeCategoryAmount(month, category.categoryId),
    })),
    { label: UNCATEGORIZED_INCOME_LABEL, variant: "sub", optional: true, get: (row) => row?.uncategorizedIncome ?? 0 },
  ];

  const specs: Array<{ id: YearMatrixBlock["id"]; title: string; rows: RowSpec[] }> = [
    {
      id: "income",
      title: "Inkomsten",
      rows: [
        { label: "Inkomsten", variant: "total", get: (row) => row?.income ?? 0 },
        ...incomeSubRows,
        { label: "waarvan eenmalig", variant: "oneOff", optional: true, get: (row) => row?.oneOffIncome ?? 0 },
      ],
    },
    {
      id: "expenses",
      title: "Uitgaven",
      rows: [
        // Net per kind of category: a refund lowers the expense in its own kind.
        { label: "Vaste lasten", variant: "flow", get: (row) => row?.fixedExpenses ?? 0 },
        { label: "Variabele uitgaven", variant: "flow", get: (row) => row?.variableExpenses ?? 0 },
        { label: "waarvan eenmalig", variant: "oneOff", optional: true, get: (row) => row?.oneOffVariableExpenses ?? 0 },
        { label: "Reserveringen", variant: "flow", get: (row) => row?.reservationExpenses ?? 0 },
        { label: "Totaal uitgaven", variant: "total", get: (row) => row?.spendableExpenses ?? 0 },
      ],
    },
    {
      id: "result",
      title: "Resultaat",
      // Inkomsten − Totaal uitgaven; savings and investing are shown below, not deducted here.
      rows: [{ label: "Onder aan de streep", variant: "result", get: (row) => row?.result ?? 0 }],
    },
    {
      id: "savings",
      title: "Sparen & beleggen",
      rows: [
        { label: "Naar sparen", variant: "muted", get: (row) => row?.savings ?? 0 },
        { label: "Uit sparen/buffer", variant: "muted", get: (row) => row?.withdrawals ?? 0 },
        { label: "Beleggen", variant: "muted", get: (row) => row?.investments ?? 0 },
        { label: "Uit beleggen", variant: "muted", optional: true, get: (row) => row?.investmentWithdrawals ?? 0 },
      ],
    },
    {
      id: "balances",
      title: "Stand eind maand",
      rows: [
        { label: "Saldo betaalrekeningen", variant: "balance", get: (row) => row?.paymentBalance ?? 0 },
        { label: "Saldo spaarrekeningen", variant: "balance", get: (row) => row?.savingsBalance ?? 0 },
        { label: "Totaal saldo", variant: "balance", get: (row) => row?.totalBalance ?? 0 },
      ],
    },
  ];

  const blocks = specs.map((block) => ({
    id: block.id,
    title: block.title,
    rows: block.rows
      .map((spec): YearMatrixRow => {
        const values = months.map((month) => (monthsWithData.has(month) ? roundMoney(spec.get(byMonth.get(month), month)) : null));
        const known = values.filter((value): value is number => value !== null);
        const sum = known.reduce((total, value) => total + value, 0);
        const total = known.length ? roundMoney(spec.variant === "balance" ? known.at(-1) ?? 0 : sum) : null;
        const average = known.length ? roundMoney(sum / known.length) : null;
        return { label: spec.label, variant: spec.variant, values, total, average };
      })
      .filter((row, index) => !block.rows[index].optional || row.values.some((value) => value !== null && value !== 0)),
  }));

  return { year, months, blocks };
}

export const UNCATEGORIZED_INCOME_LABEL = "Zonder categorie";

export interface YearMatrixMismatch {
  check: string;
  month: string;
  expected: number;
  actual: number;
}

/**
 * Internal consistency of the table, per month (to the cent): the income sub-rows add up to
 * "Inkomsten", the three kinds add up to "Totaal uitgaven", and "Onder aan de streep" is
 * Inkomsten − Totaal uitgaven. Empty means consistent.
 */
export function checkYearMatrix(matrix: YearMatrix): YearMatrixMismatch[] {
  const mismatches: YearMatrixMismatch[] = [];
  const block = (id: YearMatrixBlock["id"]) => matrix.blocks.find((item) => item.id === id)?.rows ?? [];
  const value = (rows: YearMatrixRow[], label: string, index: number) => rows.find((row) => row.label === label)?.values[index] ?? 0;
  const cents = (amount: number) => Math.round(amount * 100);
  const income = block("income");
  const expenses = block("expenses");
  matrix.months.forEach((month, index) => {
    if (income[0]?.values[index] === null || income[0]?.values[index] === undefined) return;
    const compare = (check: string, expected: number, parts: number[]) => {
      const actual = parts.reduce((sum, part) => sum + cents(part), 0) / 100;
      if (Math.abs(cents(expected) - cents(actual)) > 1) mismatches.push({ check, month, expected, actual });
    };
    const totalIncome = value(income, "Inkomsten", index);
    const totalExpenses = value(expenses, "Totaal uitgaven", index);
    compare("inkomsten = som subregels", totalIncome, income.filter((row) => row.variant === "sub").map((row) => row.values[index] ?? 0));
    compare("totaal uitgaven = vaste + variabele + reserveringen", totalExpenses, ["Vaste lasten", "Variabele uitgaven", "Reserveringen"].map((label) => value(expenses, label, index)));
    compare("onder aan de streep", value(block("result"), "Onder aan de streep", index), [totalIncome, -totalExpenses]);
  });
  return mismatches;
}

/** CSV with the same blocks and row names as the table; one-off parts are separate rows. */
export function yearMatrixToCsv(matrix: YearMatrix, formatMonth: (month: string) => string) {
  const headers = ["Blok", "Post", ...matrix.months.map(formatMonth), "Jaar (standen: eind)", "Gem."];
  const rows = matrix.blocks.flatMap((block) => block.rows.map((row) => [block.title, row.label, ...row.values, row.total, row.average]));
  return encodeExcelCsv([headers, ...rows]);
}

/** Salary first, then the business salary and extra next to each other, then the rest. */
function incomeOrder(categoryId: string) {
  if (categoryId === "salaris") return 0;
  if (categoryId === BUSINESS_INCOME_CATEGORY_ID) return 1;
  if (categoryId === BUSINESS_EXTRA_CATEGORY_ID) return 2;
  return 3;
}

function roundMoney(value: number) {
  return Math.round(value * 100) / 100;
}
