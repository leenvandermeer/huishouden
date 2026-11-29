import assert from "node:assert/strict";
import test from "node:test";
import { AVERAGE_DAYS_PER_MONTH, buildHistoricalDailyRates, estimateDailyVariableRate, estimateSpendingTempo, resolveSpendingCoverage, estimateVariableExpensesUntil, hasLimitedSpendingHistory, medianMonthlyTotal, monthlySpendingTotals } from "../src/modules/finance/forecast-variable-expenses";
import { isNonSpendingCategory, isSavingsTransferCategory, NON_SPENDING_CATEGORY_IDS, notNonSpendingCategorySql } from "../src/modules/finance/financial-contract";

test("verwacht variabel uitgaventempo is de mediaan van de maandtotalen, niet de som van medianen per categorie", () => {
  // Month totals 28, 32, 212 → median 32 per day-equivalent × 3 days.
  const result = estimateVariableExpensesUntil([
    { historicalDailyRates: [20, 22, 200] },
    { historicalDailyRates: [8, 10, 12] },
  ], "2026-09-21", "2026-09-24");
  assert.equal(result, 96);
});

test("meldingscasus 3.1: maanden mei–okt geven een mediaan van 4.897,50 per maand", () => {
  const months = ["2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10"];
  const totals = [5146, 4649, 7002, 4037, 3688, 5763];
  const transactions = months.flatMap((month, index) => [
    { categoryId: "boodschappen", date: `${month}-08`, amount: -Math.round(totals[index] * 0.6) },
    { categoryId: "webwinkels", date: `${month}-18`, amount: -(totals[index] - Math.round(totals[index] * 0.6)) },
  ]);
  const rows = buildHistoricalDailyRates({ asOf: "2026-11-29", categoryIds: ["boodschappen", "webwinkels"], transactions, firstCoveredMonth: "2026-04" });
  assert.deepEqual(monthlySpendingTotals(rows), totals);
  assert.equal(medianMonthlyTotal(monthlySpendingTotals(rows)), 4897.5);
  assert.equal(estimateDailyVariableRate(rows), Math.round((4897.5 / AVERAGE_DAYS_PER_MONTH) * 100) / 100);
  assert.equal(estimateDailyVariableRate(rows), 160.9);
  assert.equal(hasLimitedSpendingHistory(rows), false);
});

test("categorieën die niet elke maand voorkomen onderschatten het tempo niet langer", () => {
  // Three categories, each €600 in two of the six months: every month totals €600.
  const months = ["2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10"];
  const categories = ["kleding", "huis-tuin", "cadeaus"];
  const transactions = months.map((month, index) => ({ categoryId: categories[index % 3], date: `${month}-12`, amount: -600 }));
  const rows = buildHistoricalDailyRates({ asOf: "2026-11-29", categoryIds: categories, transactions, firstCoveredMonth: "2026-04" });
  // The old method (sum of per-category medians) would give 0 here.
  assert.equal(medianMonthlyTotal(monthlySpendingTotals(rows)), 600);
  assert.equal(estimateDailyVariableRate(rows), 19.71);
});

test("banksparen telt niet als uitgave en niet in het tempo", () => {
  const rows = buildHistoricalDailyRates({
    asOf: "2026-11-29",
    categoryIds: ["boodschappen", "banksparen", "sparen"],
    transactions: [
      { categoryId: "boodschappen", date: "2026-10-10", amount: -310 },
      { categoryId: "banksparen", date: "2026-10-25", amount: -1500 },
      { categoryId: "sparen", date: "2026-10-26", amount: -500 },
    ],
    firstCoveredMonth: "2026-09",
  });
  assert.deepEqual(rows.map((row) => row.categoryId), ["boodschappen"]);
  assert.deepEqual(monthlySpendingTotals(rows), [310]);
  assert.ok(NON_SPENDING_CATEGORY_IDS.includes("banksparen"));
  assert.equal(isNonSpendingCategory("banksparen"), true);
  assert.equal(isSavingsTransferCategory("banksparen"), true);
  // The SQL predicate used by the tempo, the expense filter and the monthly series excludes banksparen.
  assert.match(notNonSpendingCategorySql("t.category_id"), /'banksparen'/);
  assert.match(notNonSpendingCategorySql("t.category_id"), /^coalesce\(t\.category_id, ''\) not in \(/);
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
  // (62 + 310) / 30,4375 days.
  assert.equal(estimateDailyVariableRate(withOneOff), 12.22);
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

const tempoMonths = ["2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10"];
const tempoTransactions = tempoMonths.map((month, index) => ({ categoryId: "boodschappen", date: `${month}-12`, amount: -(600 + index * 10) }));
const mainAccount = { id: "betaal", type: "betaalrekening", ownAccount: true, firstMonth: "2026-04" };

test("een nieuwe rekening met alleen transacties van deze maand verandert het tempo niet", () => {
  const base = estimateSpendingTempo({ asOf: "2026-11-29", categoryIds: ["boodschappen"], transactions: tempoTransactions, accounts: [mainAccount] });
  const withNewAccount = estimateSpendingTempo({
    asOf: "2026-11-29",
    categoryIds: ["boodschappen"],
    transactions: [...tempoTransactions, { categoryId: "boodschappen", date: "2026-11-20", amount: -900 }],
    accounts: [mainAccount, { id: "nieuw", type: "betaalrekening", ownAccount: true, firstMonth: "2026-11" }],
  });
  assert.ok(base.dailyVariableRate > 0);
  assert.equal(withNewAccount.dailyVariableRate, base.dailyVariableRate);
  assert.equal(withNewAccount.limitedSpendingHistory, false);
  assert.deepEqual(withNewAccount.coverage.coveredAccountIds, ["betaal"]);
  // Also a payment account that only started last month (no complete month yet) does not shift coverage.
  const lastMonth = estimateSpendingTempo({ asOf: "2026-11-29", categoryIds: ["boodschappen"], transactions: tempoTransactions, accounts: [mainAccount, { id: "okt", type: "betaalrekening", ownAccount: true, firstMonth: "2026-10" }] });
  assert.equal(lastMonth.dailyVariableRate, base.dailyVariableRate);
});

test("spaar- en beleggingsrekeningen en uitgesloten rekeningen bepalen de dekking nooit", () => {
  const coverage = resolveSpendingCoverage([
    mainAccount,
    { id: "spaar", type: "spaarrekening", ownAccount: true, firstMonth: "2026-09" },
    { id: "beleg", type: "beleggingsrekening", ownAccount: true, firstMonth: "2026-09" },
    { id: "extern", type: "betaalrekening", ownAccount: false, firstMonth: "2026-09" },
    { id: "uitgesloten", type: "betaalrekening", ownAccount: true, excludedFromImport: true, firstMonth: "2026-09" },
  ], "2026-11-29");
  assert.equal(coverage.firstCoveredMonth, "2026-04");
  // A second covered payment account with a later start does narrow the window to its complete months.
  assert.equal(resolveSpendingCoverage([mainAccount, { id: "tweede", type: "betaalrekening", ownAccount: true, firstMonth: "2026-08" }], "2026-11-29").firstCoveredMonth, "2026-08");
});

test("zonder gedekte betaalrekening geldt de korte-historiebuffer en is het tempo nooit stil 0", () => {
  // Only a payment account that started last month: its partial month is used, with the buffer flag.
  const partial = estimateSpendingTempo({
    asOf: "2026-11-29",
    categoryIds: ["boodschappen"],
    transactions: [{ categoryId: "boodschappen", date: "2026-10-20", amount: -450 }, { categoryId: "boodschappen", date: "2026-11-05", amount: -300 }],
    accounts: [{ id: "nieuw", type: "betaalrekening", ownAccount: true, firstMonth: "2026-10" }],
  });
  assert.ok(partial.dailyVariableRate > 0);
  assert.equal(partial.limitedSpendingHistory, true);
  // Only this month: the spending so far per elapsed day.
  const fresh = estimateSpendingTempo({
    asOf: "2026-11-10",
    categoryIds: ["boodschappen"],
    transactions: [{ categoryId: "boodschappen", date: "2026-11-05", amount: -300 }],
    accounts: [{ id: "nieuw", type: "betaalrekening", ownAccount: true, firstMonth: "2026-11" }, { id: "spaar", type: "spaarrekening", ownAccount: true, firstMonth: "2025-01" }],
  });
  assert.equal(fresh.dailyVariableRate, 30);
  assert.equal(fresh.limitedSpendingHistory, true);
});
