import assert from "node:assert/strict";
import test from "node:test";
import { buildHistoricalDailyRates, estimateDailyVariableRate, estimateVariableExpensesUntil, hasLimitedSpendingHistory } from "../src/modules/finance/forecast-variable-expenses";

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

test("het tempo is gelijk met of zonder een eenmalige post, ook bij één maand historie", () => {
  const ordinary = [
    { categoryId: "huis-tuin", date: "2026-10-04", amount: -62 },
    { categoryId: "boodschappen", date: "2026-10-12", amount: -310 },
  ];
  const boxspring = { categoryId: "huis-tuin", date: "2026-10-20", amount: -3218, oneOff: true };
  const base = { asOf: "2026-11-29", categoryIds: ["huis-tuin", "boodschappen"], firstCoveredMonth: "2026-09" };
  const without = buildHistoricalDailyRates({ ...base, transactions: ordinary });
  const withOneOff = buildHistoricalDailyRates({ ...base, transactions: [...ordinary, boxspring] });
  assert.deepEqual(withOneOff, without);
  assert.equal(estimateDailyVariableRate(withOneOff), 12);
  // The month with the one-off still counts as (limited) history.
  assert.equal(hasLimitedSpendingHistory(withOneOff), true);
  assert.deepEqual(withOneOff.map((row) => row.historicalDailyRates?.length), [1, 1]);
});

test("met zes maanden historie verandert een eenmalige post de mediaan niet", () => {
  const months = ["2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10"];
  const ordinary = months.map((month) => ({ categoryId: "huis-tuin", date: `${month}-10`, amount: -93 }));
  const base = { asOf: "2026-11-29", categoryIds: ["huis-tuin"], firstCoveredMonth: "2026-04" };
  const withOneOff = buildHistoricalDailyRates({ ...base, transactions: [...ordinary, { categoryId: "huis-tuin", date: "2026-08-29", amount: -3218, oneOff: true }] });
  assert.equal(estimateDailyVariableRate(withOneOff), estimateDailyVariableRate(buildHistoricalDailyRates({ ...base, transactions: ordinary })));
});
