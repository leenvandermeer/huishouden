import assert from "node:assert/strict";
import test from "node:test";
import { resultBucket, sumResult } from "../src/modules/finance/monthly-result";
import { NON_SPENDING_CATEGORY_IDS } from "../src/modules/finance/financial-contract";
import { buildDashboardBalanceSeries, splitBusinessCategorySeries, type DashboardInsight, type DashboardMonthlyRow } from "../src/modules/finance/repository";
import { getCashflowByPeriod, getPeriodCategoryReport, getPrivateExpenseReport, reportTransactions } from "../src/modules/finance/reporting";
import { buildYearMatrix, checkYearMatrix, UNCATEGORIZED_INCOME_LABEL } from "../src/modules/finance/year-matrix";
import type { Category, Transaction } from "../src/modules/finance/types";

const categories: Category[] = [
  { id: "salaris", name: "Salaris", parent: "Inkomen", kind: "inkomen" },
  { id: "inkomsten-onderneming", name: "Onderneming", parent: "Inkomen", kind: "inkomen" },
  { id: "onderneming-extra", name: "Onderneming extra", parent: "Inkomen", kind: "inkomen" },
  { id: "horeca", name: "Horeca", parent: "Vrije tijd", kind: "variabele_uitgave" },
  { id: "kleding", name: "Kleding", parent: "Persoonlijk", kind: "variabele_uitgave" },
  { id: "energie", name: "Energie", parent: "Wonen", kind: "vaste_last" },
  { id: "sparen", name: "Sparen", parent: "Financiën", kind: "reservering" },
  { id: "intern", name: "Intern", parent: "Financiën", kind: "interne_overboeking" },
  { id: "beleggen", name: "Beleggen", parent: "Financiën", kind: "reservering" },
];
const kindOf = new Map(categories.map((category) => [category.id, category.kind]));

let sequence = 0;
const tx = (date: string, amount: number, categoryId: string | undefined, kind: Transaction["kind"], extra: Partial<Transaction> = {}): Transaction => ({
  id: `t${(sequence += 1)}`, date, accountId: "betaal", counterparty: "Tegenpartij", description: "", amount, categoryId, kind, ...extra,
});

// January: the case from the incident. February: no category, a fixed-cost refund, savings and internal.
const transactions: Transaction[] = [
  tx("2026-01-24", 2900, "salaris", "inkomen"),
  tx("2026-01-28", 7000, "inkomsten-onderneming", "inkomen", { counterparty: "Vdmeer" }),
  // The transaction kind differs from the category kind: the category kind decides.
  tx("2026-01-30", -1000, "inkomsten-onderneming", "variabele_uitgave", { counterparty: "Vdmeer" }),
  tx("2026-01-10", 40, "horeca", "variabele_uitgave", { counterparty: "Tikkie" }),
  tx("2026-01-09", -200, "horeca", "variabele_uitgave"),
  tx("2026-01-15", 50, "kleding", "variabele_uitgave", { counterparty: "Retour" }),
  tx("2026-01-12", -150, "kleding", "variabele_uitgave"),
  tx("2026-02-24", 2900, "salaris", "inkomen"),
  tx("2026-02-03", 25, undefined, "inkomen"),
  tx("2026-02-04", -10, undefined, "variabele_uitgave"),
  tx("2026-02-01", -120, "energie", "vaste_last"),
  tx("2026-02-20", 20, "energie", "vaste_last", { counterparty: "Teruggave" }),
  tx("2026-02-25", -500, "sparen", "reservering"),
  tx("2026-02-26", -300, "intern", "interne_overboeking"),
  tx("2026-02-26", 300, "intern", "interne_overboeking"),
  // Linked internal transfer with an ordinary kind: does not count either.
  tx("2026-02-27", -75, "horeca", "variabele_uitgave", { internalTransferGroup: "g1" }),
  // Sold from investments: no income, no expense; shown as "Uit beleggen", symmetric with savings.
  tx("2026-02-28", 387, "beleggen", "reservering", { counterparty: "Flatex" }),
  tx("2026-02-28", -100, "beleggen", "reservering", { counterparty: "Flatex" }),
];

const withKind = (transaction: Transaction) => ({ ...transaction, categoryKind: transaction.categoryId ? kindOf.get(transaction.categoryId) : undefined });
const inMonth = (month: string) => transactions.filter((transaction) => transaction.date.startsWith(month));

/** The 3.2.0 definition: every positive is income, every negative an expense (both gross). The linked internal transfer is left out: excluding it is new in 3.3.0 and not part of this comparison. */
function oldSpendableNet(month: string) {
  const counted = inMonth(month).filter((transaction) => transaction.kind !== "interne_overboeking" && !(NON_SPENDING_CATEGORY_IDS as readonly string[]).includes(transaction.categoryId ?? ""));
  const income = counted.filter((transaction) => transaction.amount > 0).reduce((sum, transaction) => sum + transaction.amount, 0);
  const expenses = counted.filter((transaction) => transaction.amount < 0 && !transaction.internalTransferGroup).reduce((sum, transaction) => sum - transaction.amount, 0);
  const savings = inMonth(month).filter((transaction) => transaction.categoryId === "sparen" && transaction.amount < 0).reduce((sum, transaction) => sum - transaction.amount, 0);
  const investments = inMonth(month).filter((transaction) => transaction.categoryId === "beleggen" && transaction.amount < 0).reduce((sum, transaction) => sum - transaction.amount, 0);
  const round = (value: number) => Math.round(value * 100) / 100;
  // 3.2.0 dropped positive investment amounts from every total.
  return { income, expenses, net: round(income - expenses), spendableNet: round(income - expenses - savings - investments) };
}

/** What dashboardMonthlySql returns for one month (one account type). */
function monthlyRow(month: string): DashboardMonthlyRow {
  const rows = inMonth(month).map(withKind);
  const totals = sumResult(rows);
  const savings = rows.filter((row) => row.categoryId === "sparen" && row.amount < 0).reduce((sum, row) => sum - row.amount, 0);
  const investments = rows.filter((row) => row.categoryId === "beleggen" && row.amount < 0).reduce((sum, row) => sum - row.amount, 0);
  const investmentWithdrawals = rows.filter((row) => row.categoryId === "beleggen" && row.amount > 0).reduce((sum, row) => sum + row.amount, 0);
  return {
    month, type: "betaalrekening", delta: String(rows.reduce((sum, row) => sum + row.amount, 0)),
    income: String(totals.income), uncategorized_income: String(totals.uncategorizedIncome),
    spendable_expenses: String(totals.spendableExpenses), fixed_expenses: String(totals.fixedExpenses),
    variable_expenses: String(totals.variableExpenses), reservation_expenses: String(totals.reservationExpenses),
    savings: String(savings), investments: String(investments), withdrawals: "0", investment_withdrawals: String(investmentWithdrawals),
  };
}

/** What the categorySeries query returns: absolute amounts, positives as "bijschrijving". */
function categorySeries(): DashboardInsight["categorySeries"] {
  const grouped = new Map<string, DashboardInsight["categorySeries"][number]>();
  for (const transaction of transactions) {
    if (transaction.kind === "interne_overboeking" || transaction.internalTransferGroup) continue;
    const month = transaction.date.slice(0, 7);
    const kind = transaction.categoryId === "sparen" && transaction.amount < 0 ? "sparen" : transaction.amount > 0 ? "bijschrijving" : transaction.kind;
    const key = `${month}|${transaction.categoryId}|${kind}`;
    const category = categories.find((item) => item.id === transaction.categoryId);
    const row = grouped.get(key) ?? { month, categoryId: transaction.categoryId, label: category?.name ?? "Nog kiezen", categoryKind: category?.kind, kind, amount: 0 };
    row.amount += Math.abs(transaction.amount);
    grouped.set(key, row);
  }
  const business = transactions
    .filter((transaction) => transaction.categoryId === "inkomsten-onderneming" || transaction.categoryId === "onderneming-extra")
    .map((transaction) => ({ date: transaction.date, amount: transaction.amount, categoryId: transaction.categoryId as string }));
  return splitBusinessCategorySeries([...grouped.values()], business, 5500);
}

test("3.3.0: tikkie, retour en terugstorting verlagen hun eigen soort; netto blijft gelijk", () => {
  const january = sumResult(inMonth("2026-01").map(withKind));
  assert.equal(january.income, 8900);
  assert.equal(january.variableExpenses, 260);
  assert.equal(january.fixedExpenses, 0);
  assert.equal(january.reservationExpenses, 0);
  assert.equal(january.spendableExpenses, 260);
  assert.equal(january.result, 8640);
  const old = oldSpendableNet("2026-01");
  assert.equal(old.income, 9990);
  assert.equal(old.expenses, 1350);
  assert.equal(january.result, old.net);
  // Inkomsten and Totaal uitgaven both drop by the same amount (1.090).
  assert.equal(old.income - january.income, old.expenses - january.spendableExpenses);

  const february = sumResult(inMonth("2026-02").map(withKind));
  assert.deepEqual(
    [february.income, february.uncategorizedIncome, february.fixedExpenses, february.variableExpenses, february.spendableExpenses],
    [2925, 25, 100, 10, 110],
  );
});

test("indeling: categoriesoort beslist; intern, gekoppeld intern en sparen tellen niet mee", () => {
  assert.equal(resultBucket({ amount: 40, kind: "inkomen", categoryId: "horeca", categoryKind: "variabele_uitgave" }), "variabele_uitgave");
  assert.equal(resultBucket({ amount: -1000, kind: "variabele_uitgave", categoryId: "inkomsten-onderneming", categoryKind: "inkomen" }), "inkomen");
  assert.equal(resultBucket({ amount: 10, kind: "inkomen" }), "inkomen");
  assert.equal(resultBucket({ amount: -10, kind: "inkomen" }), "variabele_uitgave");
  assert.equal(resultBucket({ amount: -10, kind: "reservering", categoryId: "vakantie", categoryKind: "reservering" }), "reservering");
  assert.equal(resultBucket({ amount: -10, kind: "interne_overboeking", categoryId: "intern", categoryKind: "interne_overboeking" }), undefined);
  assert.equal(resultBucket({ amount: -10, kind: "variabele_uitgave", internalTransferGroup: "g", categoryId: "horeca", categoryKind: "variabele_uitgave" }), undefined);
  for (const categoryId of NON_SPENDING_CATEGORY_IDS) assert.equal(resultBucket({ amount: -10, kind: "reservering", categoryId, categoryKind: "reservering" }), undefined);
});

test("maandreeks: Onder aan de streep (inkomsten − uitgaven) ongewijzigd t.o.v. 3.2.0; totaal = som van de soorten", () => {
  const series = buildDashboardBalanceSeries([monthlyRow("2026-02"), monthlyRow("2026-01")], 0, 0, 0);
  for (const row of series) {
    const old = oldSpendableNet(row.month);
    assert.equal(row.result, old.net);
    assert.equal(row.result, Math.round((row.income - row.spendableExpenses) * 100) / 100);
    // After savings and investing: only the new "uit beleggen" differs from 3.2.0.
    assert.equal(row.spendableNet, Math.round((old.spendableNet + row.investmentWithdrawals) * 100) / 100);
    assert.equal(Math.round((row.fixedExpenses + row.variableExpenses + row.reservationExpenses) * 100), Math.round(row.spendableExpenses * 100));
    assert.equal(row.expenses, row.spendableExpenses + row.savings + row.investments);
  }
  assert.deepEqual(series.map((row) => [row.month, row.income, row.spendableExpenses, row.result, row.investments, row.investmentWithdrawals, row.spendableNet]), [
    ["2026-01", 8900, 260, 8640, 0, 0, 8640],
    ["2026-02", 2925, 110, 2815, 100, 387, 2602],
  ]);
});

test("jaartabel: inkomsten-subregels (met Onderneming-split en Zonder categorie) tellen op tot Inkomsten", () => {
  const series = buildDashboardBalanceSeries([monthlyRow("2026-02"), monthlyRow("2026-01")], 0, 0, 0);
  const matrix = buildYearMatrix(series, categorySeries(), "2026");
  assert.deepEqual(checkYearMatrix(matrix), []);
  const income = matrix.blocks[0].rows;
  assert.deepEqual(income.map((row) => [row.label, row.values[0], row.values[1]]), [
    ["Inkomsten", 8900, 2925],
    ["Salaris", 2900, 2900],
    ["Onderneming", 5500, 0],
    ["Onderneming extra", 500, 0],
    [UNCATEGORIZED_INCOME_LABEL, 0, 25],
  ]);
  const expenses = matrix.blocks[1].rows;
  assert.deepEqual(expenses.map((row) => [row.label, row.values[0], row.values[1]]), [
    ["Vaste lasten", 0, 100],
    ["Variabele uitgaven", 260, 10],
    ["Reserveringen", 0, 0],
    ["Totaal uitgaven", 260, 110],
  ]);
  assert.equal(matrix.blocks[2].rows[0].values[0], 8640);
  assert.equal(matrix.blocks[2].rows[0].values[1], 2815);
  const savings = matrix.blocks[3].rows;
  assert.deepEqual(savings.map((row) => [row.label, row.values[1]]), [["Naar sparen", 500], ["Uit sparen/buffer", 0], ["Beleggen", 100], ["Uit beleggen", 387]]);
});

test("checkYearMatrix meldt een subregel die niet optelt", () => {
  const series = buildDashboardBalanceSeries([monthlyRow("2026-01")], 0, 0, 0);
  const matrix = buildYearMatrix(series.map((row) => ({ ...row, income: row.income + 1 })), categorySeries().filter((row) => row.month === "2026-01"), "2026");
  assert.deepEqual(checkYearMatrix(matrix).map((item) => [item.check, item.month]), [["inkomsten = som subregels", "2026-01"], ["onder aan de streep", "2026-01"]]);
});

test("Maandrapport en rapport-CSV-totalen zijn gelijk aan de jaartabel", () => {
  const series = buildDashboardBalanceSeries([monthlyRow("2026-02"), monthlyRow("2026-01")], 0, 0, 0);
  for (const row of series) {
    const report = getPeriodCategoryReport(transactions, categories, row.month, "month", { businessSalaryCap: 5500 });
    assert.equal(report.totals.income, row.income);
    assert.equal(report.totals.expenses, row.spendableExpenses);
    assert.equal(report.totals.net, row.result);
    const full = getPrivateExpenseReport(transactions, categories, row.month, 3, "month", { businessSalaryCap: 5500 });
    assert.equal(full.totals.income + full.totals.incomingAdjustments, row.income);
    assert.equal(full.totals.spendableExpenses, row.spendableExpenses);
    assert.equal(full.totals.result, row.result);
    assert.equal(full.totals.investmentWithdrawals, row.investmentWithdrawals);
    assert.equal(full.totals.spendableNet, row.spendableNet);
    const cashflow = getCashflowByPeriod(transactions, "month", categories).find((item) => item.period === row.month);
    assert.equal(cashflow?.income, row.income);
    assert.equal(cashflow?.spendableExpenses, row.spendableExpenses);
    assert.equal(cashflow?.variableExpenses, row.variableExpenses);
    assert.equal(cashflow?.fixedExpenses, row.fixedExpenses);
    assert.equal(cashflow?.result, row.result);
    assert.equal(cashflow?.spendableNet, row.spendableNet);
  }
  const january = getPeriodCategoryReport(transactions, categories, "2026-01", "month", { businessSalaryCap: 5500 });
  assert.deepEqual(january.incomeRows.map((row) => [row.label, row.amount]), [["Onderneming", 5500], ["Salaris", 2900], ["Onderneming extra", 500]]);
  assert.deepEqual(january.expenseGroups.flatMap((group) => group.categories.map((row) => [row.label, row.amount])), [["Horeca", 160], ["Kleding", 100]]);
});

test("rapport rekent alleen met actieve rekeningen", () => {
  const archived = tx("2026-01-05", -999, "horeca", "variabele_uitgave", { accountId: "gearchiveerd" });
  const scoped = reportTransactions({ accounts: [{ id: "betaal" }], transactions: [...transactions, archived] });
  assert.equal(scoped.length, transactions.length);
});
