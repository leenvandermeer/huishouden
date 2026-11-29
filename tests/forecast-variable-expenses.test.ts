import assert from "node:assert/strict";
import test from "node:test";
import { estimateVariableExpensesUntil, hasLimitedSpendingHistory } from "../src/modules/finance/forecast-variable-expenses";

test("verwacht variabel uitgaventempo is de mediaan van het historische dagtempo per categorie", () => {
  // mediaan 22 × 3 dagen + mediaan 10 × 3 dagen
  const result = estimateVariableExpensesUntil([
    { historicalDailyRates: [20, 22, 200] },
    { historicalDailyRates: [8, 10, 12, 10, 9, 11] },
  ], "2026-09-21", "2026-09-24");
  assert.equal(result, 96);
});

test("het historische tempo loopt door over de maandgrens tot de horizon", () => {
  assert.equal(estimateVariableExpensesUntil([{ historicalDailyRates: [150, 170, 1100] }], "2026-10-27", "2026-11-15"), 3230);
});

test("met één of twee maanden historie telt het tempo mee met lagere zekerheid", () => {
  const rows = [{ historicalDailyRates: [150, 170] }];
  assert.equal(estimateVariableExpensesUntil(rows, "2026-10-27", "2026-11-15"), 3040);
  assert.equal(hasLimitedSpendingHistory(rows), true);
  assert.equal(hasLimitedSpendingHistory([{ historicalDailyRates: [1, 2, 3] }]), false);
  assert.equal(hasLimitedSpendingHistory([{ historicalDailyRates: [] }]), false);
});

test("zonder historie of met een horizon in het verleden is er geen verwacht tempo", () => {
  assert.equal(estimateVariableExpensesUntil([{ historicalDailyRates: [] }, {}], "2026-09-21", "2026-09-24"), 0);
  assert.equal(estimateVariableExpensesUntil([{ historicalDailyRates: [10, 10, 10] }], "2026-09-24", "2026-09-21"), 0);
});

test("ongeldige tarieven worden genegeerd", () => {
  assert.equal(estimateVariableExpensesUntil([{ historicalDailyRates: [Number.NaN, -5, 10, 10, 10] }], "2026-09-21", "2026-09-22"), 10);
});
