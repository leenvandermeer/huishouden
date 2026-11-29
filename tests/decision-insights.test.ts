import assert from "node:assert/strict";
import test from "node:test";
import { buildDecisionInsights } from "../src/modules/finance/decision-insights";

const rows = [
  { month: "2026-06", income: 3000, spendableExpenses: 1800, spendableNet: 1200 },
  { month: "2026-07", income: 3000, spendableExpenses: 2000, spendableNet: 1000 },
  { month: "2026-08", income: 3000, spendableExpenses: 1900, spendableNet: 1100 },
  { month: "2026-09", income: 3000, spendableExpenses: 2400, spendableNet: 600 },
];

test("beslisinzicht vergelijkt dezelfde maanddefinities", () => {
  const insights = buildDecisionInsights({ rows, selectedMonth: "2026-09", safeToSpend: 500, lowestBalance: 200, fixedMonthlyTotal: 1200 });
  assert.equal(insights.length, 4);
  assert.match(insights.find((item) => item.id === "spending")!.conclusion, /€ 500,00 boven/);
  assert.match(insights.find((item) => item.id === "structure")!.conclusion, /€ 1.200,00/);
  assert.equal(insights.find((item) => item.id === "runway")!.tone, "positive");
});

test("negatieve laagste ruimte wordt handelbaar benoemd", () => {
  const insights = buildDecisionInsights({ rows, selectedMonth: "2026-09", safeToSpend: -50, lowestBalance: -300, fixedMonthlyTotal: 1200 });
  const runway = insights.find((item) => item.id === "runway")!;
  assert.equal(runway.tone, "attention");
  assert.equal(runway.href, "/planning?days=90");
});

test("een onbekende gekozen maand valt terug op de laatste maand, niet de oudste", () => {
  const insights = buildDecisionInsights({ rows, selectedMonth: "2030-01", safeToSpend: 500, lowestBalance: 200, fixedMonthlyTotal: 1200 });
  assert.match(insights.find((item) => item.id === "spending")!.conclusion, /september 2026/);
});

test("Louwman-casus: een auto uit spaargeld vertekent Vier antwoorden niet", () => {
  const louwmanRows = [
    { month: "2026-08", income: 4300, spendableExpenses: 2500, spendableNet: 1800, withdrawals: 0 },
    { month: "2026-09", income: 4300 + 69353, spendableExpenses: 2400, spendableNet: 71253, withdrawals: 0, oneOffIncome: 69353, oneOffItems: [{ label: "Notaris", amount: 69353, date: "2026-09-08", financedFromSavings: false }] },
    { month: "2026-10", income: 4300, spendableExpenses: 2600, spendableNet: 1700, withdrawals: 0 },
    {
      month: "2026-11",
      income: 4300,
      spendableExpenses: 2550 + 36178,
      // The car is financed the same day by a +36.178 withdrawal from savings.
      spendableNet: 4300 + 36178 - 2550 - 36178,
      withdrawals: 36178,
      oneOffExpenses: 36178,
      oneOffItems: [{ label: "Louwman Brabant", amount: -36178, date: "2026-11-26", financedFromSavings: true }],
    },
  ];
  const insights = buildDecisionInsights({ rows: louwmanRows, selectedMonth: "2026-11", safeToSpend: 500, lowestBalance: 200, fixedMonthlyTotal: 1500 });
  const spending = insights.find((item) => item.id === "spending")!.conclusion;
  // Ordinary November 2.550 vs average (2.500 + 2.400 + 2.600) / 3 = 2.500.
  assert.match(spending, /€\s50,00 boven/);
  assert.doesNotMatch(spending, /21\.192/);
  assert.match(spending, /Exclusief eenmalige uitgave Louwman Brabant €\s36\.178 \(betaald uit spaargeld\)\./);
  const structure = insights.find((item) => item.id === "structure")!.conclusion;
  assert.match(structure, /ongeveer €\s1\.050,00 bestaat uit overige uitgaven/);
  assert.doesNotMatch(structure, /40\.410/);
  const period = insights.find((item) => item.id === "period")!.conclusion;
  // Gewone ruimte sep–nov: 1.900 + 1.700 + 1.750 = 5.350, without the house sale and the car.
  assert.match(period, /gewone ruimte €\s5\.350,00/);
  assert.match(period, /€\s36\.178 aan eenmalige uitgaven en €\s69\.353 aan eenmalige inkomsten zijn hierin niet meegeteld/);
});

test("meer dan twee eenmalige posten worden samengevat met 'en N andere'", () => {
  const items = [-5000, -3000, -2000, -1500].map((amount, index) => ({ label: `Post ${index + 1}`, amount, date: "2026-09-10", financedFromSavings: false }));
  const insights = buildDecisionInsights({
    rows: [...rows.slice(0, 3), { ...rows[3], spendableExpenses: 2400 + 11500, oneOffExpenses: 11500, oneOffItems: items }],
    selectedMonth: "2026-09",
    safeToSpend: 500,
    lowestBalance: 200,
    fixedMonthlyTotal: 1200,
  });
  assert.match(insights.find((item) => item.id === "spending")!.conclusion, /Exclusief eenmalige uitgaven Post 1 €\s5\.000, Post 2 €\s3\.000 en 2 andere\./);
  assert.match(insights.find((item) => item.id === "spending")!.conclusion, /€\s500,00 boven/);
});
