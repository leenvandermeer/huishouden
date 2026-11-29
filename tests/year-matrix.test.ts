import assert from "node:assert/strict";
import test from "node:test";
import { buildYearMatrix, yearMatrixToCsv } from "../src/modules/finance/year-matrix";
import type { DashboardInsight } from "../src/modules/finance/repository";

type BalanceRow = DashboardInsight["balanceSeries"][number];
const month = (value: string, overrides: Partial<BalanceRow> = {}): BalanceRow => ({
  month: value, totalBalance: 10000, paymentBalance: 2000, savingsBalance: 8000, income: 6000, uncategorizedIncome: 0, expenses: 4000, spendableExpenses: 3500,
  fixedExpenses: 1500, variableExpenses: 1800, reservationExpenses: 200,
  savings: 500, investments: 0, withdrawals: 0, investmentWithdrawals: 0, cashNet: 2000, result: 2000, spendableNet: 2000, oneOffExpenses: 0, oneOffVariableExpenses: 0, oneOffIncome: 0, oneOffItems: [], ...overrides,
});

test("jaartabel: blokken, totaalregels, standen met eindstand en toekomstige maanden leeg", () => {
  const matrix = buildYearMatrix(
    [month("2026-10"), month("2026-11", { result: -800, spendableNet: -800, totalBalance: 9000, oneOffVariableExpenses: 3000 })],
    [
      { month: "2026-11", categoryId: "inkomsten-onderneming", label: "Onderneming", categoryKind: "inkomen", kind: "bijschrijving", amount: 5500 },
      { month: "2026-11", categoryId: "salaris", label: "Salaris", categoryKind: "inkomen", kind: "bijschrijving", amount: 2900 },
      // A refund in an expense category is not income and gets no income row.
      { month: "2026-11", categoryId: "horeca", label: "Horeca", categoryKind: "variabele_uitgave", kind: "bijschrijving", amount: 40 },
    ],
    "2026",
  );
  assert.deepEqual(matrix.blocks.map((block) => block.title), ["Inkomsten", "Uitgaven", "Resultaat", "Sparen & beleggen", "Stand eind maand"]);
  const labels = matrix.blocks.map((block) => block.rows.map((row) => row.label));
  // Eenmalig only where non-zero this year: not under income, yes under variable expenses.
  assert.deepEqual(labels[0], ["Inkomsten", "Salaris", "Onderneming"]);
  assert.deepEqual(labels[1], ["Vaste lasten", "Variabele uitgaven", "waarvan eenmalig", "Reserveringen", "Totaal uitgaven"]);
  const result = matrix.blocks[2].rows[0];
  assert.equal(result.variant, "result");
  assert.equal(result.total, 1200);
  assert.equal(result.average, 600);
  assert.equal(result.values[11], null);
  const total = matrix.blocks[4].rows.find((row) => row.label === "Totaal saldo");
  assert.equal(total?.total, 9000);
  const csv = yearMatrixToCsv(matrix, (value) => value);
  assert.match(csv, /"Uitgaven";"waarvan eenmalig"/);
  assert.match(csv, /"Totaal uitgaven"/);
  assert.match(csv, /"Jaar \(standen: eind\)"/);
});
