import assert from "node:assert/strict";
import test from "node:test";
import { projectCashflow } from "../src/modules/finance/cashflow-projection";
import { buildForwardPlanning } from "../src/modules/finance/forward-planning";
import {
  estimateSeasonalFactors,
  seasonalFactorLabel,
  seasonalFactorMap,
  SEASONAL_FACTOR_MAX,
  SEASONAL_FACTOR_MIN,
  type SpendingHistoryTransaction,
} from "../src/modules/finance/forecast-variable-expenses";

const account = { id: "betaal", type: "betaalrekening", ownAccount: true, firstMonth: "2025-03" };

/** Groceries of €1.000 per month from 2025-04 to 2026-10, with `december` in December 2025. */
function history(december: number, extra: SpendingHistoryTransaction[] = []): SpendingHistoryTransaction[] {
  const rows: SpendingHistoryTransaction[] = [];
  for (let index = 0; index < 19; index++) {
    const month = new Date(Date.UTC(2025, 3 + index, 1)).toISOString().slice(0, 7);
    rows.push({ categoryId: "boodschappen", date: `${month}-15`, amount: month === "2025-12" ? -december : -1000 });
  }
  return [...rows, ...extra];
}

function decemberFactor(transactions: SpendingHistoryTransaction[], accounts = [account]) {
  return estimateSeasonalFactors({ asOf: "2026-11-29", categoryIds: ["boodschappen", "sparen"], transactions, accounts }).find((item) => item.month === "2026-12")!;
}

test("december vorig jaar 27% hoger geeft factor 1,27 in december", () => {
  const december = decemberFactor(history(1270));
  assert.equal(december.referenceMonth, "2025-12");
  assert.equal(december.factor, 1.27);
  assert.equal(december.baselineMonths, 6);
  assert.equal(december.baselineAverage, 1000);
  assert.equal(seasonalFactorLabel(december.month, december.factor), "December: +27% t.o.v. normaal (vorig jaar)");
  assert.equal(seasonalFactorLabel("2027-02", 0.88), "Februari: −12% t.o.v. normaal (vorig jaar)");
  // A normal month stays neutral and is left out of the projection map.
  const factors = estimateSeasonalFactors({ asOf: "2026-11-29", categoryIds: ["boodschappen"], transactions: history(1270), accounts: [account] });
  assert.equal(factors.find((item) => item.month === "2027-07")?.factor, 1);
  // January's baseline (Jul–Dec 2025) includes the high December: 1000 / 1045 → 0,96.
  assert.equal(factors.find((item) => item.month === "2027-01")?.factor, 0.96);
  const map = seasonalFactorMap(factors);
  assert.equal(map["2026-12"], 1.27);
  assert.equal("2027-07" in map, false);
});

test("eenmalige posten, sparen en beleggen tellen niet mee in de seizoensfactor", () => {
  const december = decemberFactor(history(1000, [
    { categoryId: "boodschappen", date: "2025-12-20", amount: -5000, oneOff: true },
    { categoryId: "sparen", date: "2025-12-21", amount: -5000 },
  ]));
  assert.equal(december.factor, 1);
});

test("zonder historie van vorig jaar is de factor 1", () => {
  // Payment account only since 2026-03: December 2025 is not covered.
  const recent = decemberFactor(history(1270), [{ ...account, firstMonth: "2026-03" }]);
  assert.equal(recent.factor, 1);
  assert.equal(recent.rawFactor, undefined);
  // Reference month covered, but fewer than three baseline months (first month 2025-09 → only Oct, Nov).
  assert.equal(decemberFactor(history(1270), [{ ...account, firstMonth: "2025-09" }]).factor, 1);
  // No transactions or no covered payment account at all.
  assert.equal(decemberFactor([]).factor, 1);
  assert.equal(decemberFactor(history(1270), []).factor, 1);
});

test("de seizoensfactor is begrensd tussen 0,8 en 1,4", () => {
  const high = decemberFactor(history(2500));
  assert.equal(high.rawFactor, 2.5);
  assert.equal(high.factor, SEASONAL_FACTOR_MAX);
  const low = decemberFactor(history(300));
  assert.equal(low.rawFactor, 0.3);
  assert.equal(low.factor, SEASONAL_FACTOR_MIN);
});

test("de projectie past de factor per dag toe: een dag in december telt r × de decemberfactor", () => {
  const base = { asOf: "2026-11-29", openingBalance: 5000, dailyVariableRate: 100, sources: [] };
  const plain = projectCashflow(base);
  const seasonal = projectCashflow({ ...base, seasonalFactors: { "2026-12": 1.27 } });
  // no_income: H = 30-12; tempo days 30-11 (November) and 1–29 December.
  assert.equal(plain.bridge.expectedVariableExpenses, 3000);
  assert.equal(seasonal.bridge.expectedVariableExpenses, 100 + 29 * 127);
  const day = (projection: typeof plain, date: string) => projection.days.find((item) => item.date === date)!;
  assert.equal(day(seasonal, "2026-11-30").end, 4900);
  assert.equal(day(seasonal, "2026-12-01").end, 4773);
  assert.equal(seasonal.dailyVariableRate, 100);
  assert.deepEqual(seasonal.seasonalAdjustments, [{ month: "2026-12", factor: 1.27, dailyRate: 127, inCycle: true, label: "December: +27% t.o.v. normaal (vorig jaar)" }]);
  assert.deepEqual(plain.seasonalAdjustments, []);
  // The bridge still adds up exactly.
  assert.equal(seasonal.horizonBalance - seasonal.openingBalance, seasonal.bridge.cycleSurplus);
});

test("Planning gebruikt dezelfde seizoensfactor als Vandaag, ook in de wekelijkse regel", () => {
  const input = { asOf: "2026-11-29", openingBalance: 5000, dailyVariableRate: 100, sources: [], seasonalFactors: { "2026-12": 1.27 } };
  const today = projectCashflow(input);
  const planning = buildForwardPlanning({ ...input, horizonDays: 30 });
  assert.equal(planning.safeToSpend, today.safeToSpend);
  const weekly = planning.events.filter((event) => event.sourceType === "variable").reduce((sum, event) => sum + Math.round(event.amount * 100), 0);
  assert.equal(weekly, (100 + 29 * 127) * 100);
  assert.equal(planning.seasonalAdjustments[0]?.label, "December: +27% t.o.v. normaal (vorig jaar)");
  assert.deepEqual(planning.projection.seasonalFactors, { "2026-12": 1.27 });
});
