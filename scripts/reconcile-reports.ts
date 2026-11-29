// Read-only reconciliation of the reported monthly figures (rekencontract 3.3.0).
//
//   npm run reports:reconcile               -> table per month of the current year
//   npm run reports:reconcile -- --summary  -> only anonymous counts and pass/fail (production)
//   npm run reports:reconcile -- --year 2025
//
// Per month it computes income per income category, expenses per kind and the bottom line
// with small, separate SQL queries directly on transactions and categories, and compares them
// with Inzicht (getDashboardInsightFromDatabase), the year table (buildYearMatrix) and the
// Maandrapport (getPeriodCategoryReport). Any difference above € 0,01 fails the command.
import { requireEnvironment } from "./environment";
import assert from "node:assert/strict";
import { getPool, query } from "../src/server/db/pool";
import { FINANCIAL_CONTRACT_VERSION, NON_SPENDING_CATEGORY_IDS } from "../src/modules/finance/financial-contract";
import { BUSINESS_EXTRA_CATEGORY_ID, BUSINESS_INCOME_CATEGORY_ID } from "../src/modules/finance/business-income";
import { getBusinessSalaryCapFromDatabase, getDashboardInsightFromDatabase, getFinanceDatasetFromDatabase } from "../src/modules/finance/repository";
import { getPeriodCategoryReport, reportTransactions } from "../src/modules/finance/reporting";
import { buildYearMatrix, checkYearMatrix, UNCATEGORIZED_INCOME_LABEL } from "../src/modules/finance/year-matrix";

const TOLERANCE_CENTS = 1;
const summaryOnly = process.argv.includes("--summary");
const yearArgument = process.argv.indexOf("--year");
const year = yearArgument > 0 ? process.argv[yearArgument + 1] : new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Amsterdam", year: "numeric" }).format(new Date());
if (!/^\d{4}$/.test(year ?? "")) throw new Error("Gebruik --year JJJJ.");

// The scope every query below shares: active accounts, no internal transfers (kind or linked).
const BASE = `from transactions t
  join accounts a on a.id = t.account_id
  left join categories c on c.id = t.category_id
  where a.archived_at is null
    and to_char(t.booked_at, 'YYYY') = $1`;
const NOT_INTERNAL = `t.kind <> 'interne_overboeking' and t.internal_transfer_group is null`;
const NOT_SAVINGS = `(t.category_id is null or not (t.category_id = any($2::text[])))`;

interface Independent {
  incomeByCategory: Map<string, { label: string; amount: number }>;
  uncategorizedIncome: number;
  fixed: number;
  variable: number;
  reservation: number;
  savings: number;
  withdrawals: number;
  investments: number;
  /** Positive amounts in `beleggen`: back from investments, no income or expense. */
  investmentWithdrawals: number;
  /** Σ of every counted amount: must equal income − expenses. */
  countedSum: number;
  /** Σ of all amounts on active payment accounts (Δ saldo betaalrekeningen). */
  paymentDelta: number;
}

async function independentFigures(): Promise<Map<string, Independent>> {
  const values = [year, NON_SPENDING_CATEGORY_IDS];
  const [incomeRows, uncategorizedRows, expenseRows, savingsRows, countedRows, paymentRows] = await Promise.all([
    query<{ month: string; category_id: string; name: string; amount: string }>(
      `select to_char(t.booked_at, 'YYYY-MM') as month, c.id as category_id, c.name, sum(t.amount)::text as amount
       ${BASE} and ${NOT_INTERNAL} and ${NOT_SAVINGS} and c.kind = 'inkomen'
       group by 1, 2, 3`,
      values,
    ),
    query<{ month: string; amount: string }>(
      `select to_char(t.booked_at, 'YYYY-MM') as month, sum(t.amount)::text as amount
       ${BASE} and ${NOT_INTERNAL} and t.category_id is null and t.amount > 0
       group by 1`,
      [year],
    ),
    // Expense kinds: the category kind; other kinds and negatives without a category are variable.
    query<{ month: string; kind: string; amount: string }>(
      `select to_char(t.booked_at, 'YYYY-MM') as month,
              case when c.kind in ('vaste_last', 'reservering') then c.kind::text else 'variabele_uitgave' end as kind,
              sum(-t.amount)::text as amount
       ${BASE} and ${NOT_INTERNAL} and ${NOT_SAVINGS}
         and ((c.id is not null and c.kind <> 'inkomen') or (c.id is null and t.amount <= 0))
       group by 1, 2`,
      values,
    ),
    query<{ month: string; savings: string; withdrawals: string; investments: string; investment_withdrawals: string }>(
      `select to_char(t.booked_at, 'YYYY-MM') as month,
              coalesce(sum(-t.amount) filter (where t.amount < 0 and t.category_id in ('sparen', 'banksparen')), 0)::text as savings,
              coalesce(sum(t.amount) filter (where t.amount > 0 and t.category_id in ('sparen', 'banksparen', 'potje-opname', 'ontsparen')), 0)::text as withdrawals,
              coalesce(sum(-t.amount) filter (where t.amount < 0 and t.category_id = 'beleggen'), 0)::text as investments,
              coalesce(sum(t.amount) filter (where t.amount > 0 and t.category_id = 'beleggen'), 0)::text as investment_withdrawals
       ${BASE}
       group by 1`,
      [year],
    ),
    query<{ month: string; amount: string }>(
      `select to_char(t.booked_at, 'YYYY-MM') as month, sum(t.amount)::text as amount
       ${BASE} and ${NOT_INTERNAL} and ${NOT_SAVINGS}
       group by 1`,
      values,
    ),
    query<{ month: string; amount: string }>(
      `select to_char(t.booked_at, 'YYYY-MM') as month, sum(t.amount)::text as amount
       ${BASE} and a.type = 'betaalrekening'
       group by 1`,
      [year],
    ),
  ]);

  const months = new Map<string, Independent>();
  const month = (key: string) => {
    const existing = months.get(key);
    if (existing) return existing;
    const created: Independent = { incomeByCategory: new Map(), uncategorizedIncome: 0, fixed: 0, variable: 0, reservation: 0, savings: 0, withdrawals: 0, investments: 0, investmentWithdrawals: 0, countedSum: 0, paymentDelta: 0 };
    months.set(key, created);
    return created;
  };
  for (const row of incomeRows.rows) month(row.month).incomeByCategory.set(row.category_id, { label: row.name, amount: Number(row.amount) });
  for (const row of uncategorizedRows.rows) month(row.month).uncategorizedIncome = Number(row.amount);
  for (const row of expenseRows.rows) {
    const target = month(row.month);
    if (row.kind === "vaste_last") target.fixed += Number(row.amount);
    else if (row.kind === "reservering") target.reservation += Number(row.amount);
    else target.variable += Number(row.amount);
  }
  for (const row of savingsRows.rows) {
    const target = month(row.month);
    target.savings = Number(row.savings);
    target.withdrawals = Number(row.withdrawals);
    target.investments = Number(row.investments);
    target.investmentWithdrawals = Number(row.investment_withdrawals);
  }
  for (const row of countedRows.rows) month(row.month).countedSum = Number(row.amount);
  for (const row of paymentRows.rows) month(row.month).paymentDelta = Number(row.amount);
  return months;
}

const cents = (value: number) => Math.round(value * 100);
const euro = (value: number | undefined) => (value === undefined ? "—" : new Intl.NumberFormat("nl-NL", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value));

interface Line {
  label: string;
  expected: number;
  inzicht?: number;
  jaartabel?: number;
  maandrapport?: number;
}

function differenceOf(line: Line) {
  return Math.max(...[line.inzicht, line.jaartabel, line.maandrapport].filter((value): value is number => value !== undefined).map((value) => Math.abs(cents(value) - cents(line.expected))), 0);
}

async function main() {
  requireEnvironment("DATABASE_URL");
  process.env.PGOPTIONS = `${process.env.PGOPTIONS ?? ""} -c default_transaction_read_only=on`;
  try {
    const mode = await query<{ default_transaction_read_only: string }>("show default_transaction_read_only");
    assert.equal(mode.rows[0].default_transaction_read_only, "on");

    const [independent, insight, dataset, businessSalaryCap] = await Promise.all([
      independentFigures(),
      getDashboardInsightFromDatabase(),
      getFinanceDatasetFromDatabase(),
      getBusinessSalaryCapFromDatabase(),
    ]);
    const matrix = buildYearMatrix(insight.balanceSeries, insight.categorySeries, year);
    const transactions = reportTransactions(dataset);
    const rows = (id: string) => matrix.blocks.find((block) => block.id === id)?.rows ?? [];
    const matrixValue = (id: string, label: string, index: number) => {
      const row = rows(id).find((item) => item.label === label);
      return row ? row.values[index] ?? 0 : 0;
    };

    let failures = 0;
    const residuals: Array<{ month: string; delta: number; explained: number; residual: number }> = [];
    let checkedMonths = 0;
    const internal = checkYearMatrix(matrix);
    for (const mismatch of internal) {
      failures += 1;
      if (!summaryOnly) console.log(`nok jaartabel ${mismatch.month}: ${mismatch.check}: ${euro(mismatch.expected)} ≠ ${euro(mismatch.actual)}`);
    }

    for (const [index, month] of matrix.months.entries()) {
      const own = independent.get(month);
      if (!own) continue;
      checkedMonths += 1;
      const series = insight.balanceSeries.find((row) => row.month === month);
      const report = getPeriodCategoryReport(transactions, dataset.categories, month, "month", { businessSalaryCap });

      const categorizedIncome = [...own.incomeByCategory.values()].reduce((sum, item) => sum + item.amount, 0);
      const income = categorizedIncome + own.uncategorizedIncome;
      const expenses = own.fixed + own.variable + own.reservation;
      // "Onder aan de streep" is income − expenses; savings and investing come after it.
      const result = income - expenses;
      const afterSavings = result - own.savings + own.withdrawals - own.investments + own.investmentWithdrawals;

      const lines: Line[] = [];
      // Income per category; the year table splits the business categories per month, so they
      // are compared together. The Maandrapport shows the same per-category rows.
      const business = [BUSINESS_INCOME_CATEGORY_ID, BUSINESS_EXTRA_CATEGORY_ID];
      const businessAmount = business.reduce((sum, id) => sum + (own.incomeByCategory.get(id)?.amount ?? 0), 0);
      const reportIncome = (ids: Array<string | undefined>) => report.incomeRows.filter((row) => ids.includes(row.categoryId)).reduce((sum, row) => sum + row.amount, 0);
      for (const [categoryId, item] of own.incomeByCategory) {
        if (business.includes(categoryId)) continue;
        lines.push({ label: `  ${item.label}`, expected: item.amount, jaartabel: matrixValue("income", item.label, index), maandrapport: reportIncome([categoryId]) });
      }
      if (own.incomeByCategory.has(BUSINESS_INCOME_CATEGORY_ID) || own.incomeByCategory.has(BUSINESS_EXTRA_CATEGORY_ID)) {
        const labelOf = (id: string, fallback: string) => dataset.categories.find((category) => category.id === id)?.name ?? fallback;
        const salaryLabel = labelOf(BUSINESS_INCOME_CATEGORY_ID, "Onderneming");
        const extraLabel = labelOf(BUSINESS_EXTRA_CATEGORY_ID, "Onderneming extra");
        lines.push({
          label: `  ${salaryLabel} + ${extraLabel}`,
          expected: businessAmount,
          jaartabel: matrixValue("income", salaryLabel, index) + matrixValue("income", extraLabel, index),
          maandrapport: reportIncome(business),
        });
      }
      lines.push({ label: `  ${UNCATEGORIZED_INCOME_LABEL}`, expected: own.uncategorizedIncome, jaartabel: matrixValue("income", UNCATEGORIZED_INCOME_LABEL, index), maandrapport: reportIncome([undefined]) });
      lines.push(
        { label: "Inkomsten", expected: income, inzicht: series?.income ?? 0, jaartabel: matrixValue("income", "Inkomsten", index), maandrapport: report.totals.income },
        { label: "Vaste lasten", expected: own.fixed, inzicht: series?.fixedExpenses ?? 0, jaartabel: matrixValue("expenses", "Vaste lasten", index) },
        { label: "Variabele uitgaven", expected: own.variable, inzicht: series?.variableExpenses ?? 0, jaartabel: matrixValue("expenses", "Variabele uitgaven", index) },
        { label: "Reserveringen", expected: own.reservation, inzicht: series?.reservationExpenses ?? 0, jaartabel: matrixValue("expenses", "Reserveringen", index) },
        { label: "Totaal uitgaven", expected: expenses, inzicht: series?.spendableExpenses ?? 0, jaartabel: matrixValue("expenses", "Totaal uitgaven", index), maandrapport: report.totals.expenses },
        { label: "Inkomsten − uitgaven = Σ bedragen", expected: own.countedSum, inzicht: (series?.income ?? 0) - (series?.spendableExpenses ?? 0) },
        { label: "Onder aan de streep", expected: result, inzicht: series?.result ?? 0, jaartabel: matrixValue("result", "Onder aan de streep", index), maandrapport: report.totals.net },
        { label: "Naar sparen", expected: own.savings, inzicht: series?.savings ?? 0, jaartabel: matrixValue("savings", "Naar sparen", index) },
        { label: "Uit sparen/buffer", expected: own.withdrawals, inzicht: series?.withdrawals ?? 0, jaartabel: matrixValue("savings", "Uit sparen/buffer", index) },
        { label: "Beleggen", expected: own.investments, inzicht: series?.investments ?? 0, jaartabel: matrixValue("savings", "Beleggen", index) },
        { label: "Uit beleggen", expected: own.investmentWithdrawals, inzicht: series?.investmentWithdrawals ?? 0, jaartabel: matrixValue("savings", "Uit beleggen", index) },
        { label: "Na sparen en beleggen", expected: afterSavings, inzicht: series?.spendableNet ?? 0 },
      );
      // Informational: the payment-account balance change explained by the figures above. The rest
      // is internal transfers between own accounts, income/expenses booked on savings accounts, etc.
      const explained = result - (own.savings - own.withdrawals) - (own.investments - own.investmentWithdrawals);
      const residual = own.paymentDelta - explained;
      residuals.push({ month, delta: own.paymentDelta, explained, residual });

      const monthFailures = lines.filter((line) => differenceOf(line) > TOLERANCE_CENTS);
      failures += monthFailures.length;
      if (summaryOnly) continue;
      console.log(`\n${month}  ${monthFailures.length ? `NOK (${monthFailures.length})` : "ok"}`);
      const header = ["Post", "Onafhankelijk", "Inzicht", "Jaartabel", "Maandrapport", "Verschil"];
      const table = lines.map((line) => [line.label, euro(line.expected), euro(line.inzicht), euro(line.jaartabel), euro(line.maandrapport), euro(differenceOf(line) / 100)]);
      const widths = header.map((title, column) => Math.max(title.length, ...table.map((row) => row[column].length)));
      const format = (row: string[]) => row.map((cell, column) => (column === 0 ? cell.padEnd(widths[column]) : cell.padStart(widths[column]))).join("  ");
      console.log(format(header));
      for (const row of table) console.log(format(row));
      console.log(`Δ saldo betaalrekeningen ${euro(own.paymentDelta)} = onder aan de streep − netto naar sparen/beleggen ${euro(explained)} + overige ${euro(residual)} (informatief)`);
    }

    const outcome = {
      contractVersion: FINANCIAL_CONTRACT_VERSION, readOnly: true, year, months: checkedMonths, differences: failures,
      // Informational only: months whose payment-balance change is not fully explained by income,
      // expenses and the savings/investment flows (internal transfers and the like).
      paymentDeltaMonthsWithRest: residuals.filter((item) => Math.abs(cents(item.residual)) > TOLERANCE_CENTS).length,
      reconciliation: failures === 0 ? "passed" : "failed",
    };
    console.log(summaryOnly ? JSON.stringify(outcome, null, 2) : `\n${checkedMonths} maanden gecontroleerd, ${failures} verschillen groter dan € 0,01.`);
    if (failures > 0) process.exitCode = 1;
  } finally {
    await getPool().end();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Rapportcontrole mislukt");
  process.exitCode = 1;
});
