import assert from "node:assert/strict";
import test from "node:test";
import { getDailyMoneyInsight } from "../src/modules/finance/daily-insight";
import type { Category, Transaction } from "../src/modules/finance/types";
import type { DashboardCashflowForecast } from "../src/modules/finance/repository";

const categories: Category[] = [
  { id: "boodschappen", name: "Boodschappen", kind: "variabele_uitgave" },
  { id: "hypotheek", name: "Hypotheek", kind: "vaste_last" },
];

const forecast: DashboardCashflowForecast = {
  calculationVersion: "3.2.0",
  seasonalAdjustments: [],
  asOf: "2026-09-20",
  horizon: { date: "2026-10-21", reason: "minimum_days" },
  horizonDays: 31,
  state: "planned",
  paymentBalance: 1000,
  availableToSpend: 500,
  shortfall: false,
  limitedBy: "low_point",
  lowPoint: { date: "2026-09-30", balance: 500 },
  expectedIncome: 0,
  scheduledExpenses: 300,
  expectedVariableExpenses: 200,
  explicitReservations: 0,
  cycleSurplus: 800,
  liquidityLimit: 300,
  uncertaintyMargin: 0,
  dailyVariableRate: 20,
  dailyAmount: 16.13,
  incomeSources: [],
  timeline: [],
  days: [],
};

const today = new Date("2026-09-15T10:00:00Z");

function expense(id: string, date: string, amount: number, categoryId = "boodschappen"): Transaction {
  return { id, date, accountId: "a", counterparty: "Winkel", description: "", amount: -amount, kind: categoryId === "hypotheek" ? "vaste_last" : "variabele_uitgave", categoryId };
}

const history = [expense("j", "2026-07-10", 300), expense("a", "2026-08-10", 300)];

test("Vandaag signaleert een categorie die sneller gaat dan het historische gemiddelde", () => {
  // Gemiddeld 300 per maand; halverwege september verwacht 150, werkelijk 400.
  const insight = getDailyMoneyInsight({ transactions: [...history, expense("s", "2026-09-05", 400)], categories, month: "2026-09", forecast, reviewCount: 3, today });
  assert.equal(insight.title, "Boodschappen gaat sneller dan normaal.");
  assert.match(insight.detail, /€\s?250/);
  assert.equal(insight.href, "/transacties?month=2026-09&kind=uitgaven&categoryId=boodschappen");
});

test("vaste lasten en uitgaven op tempo geven geen temposignaal", () => {
  const insight = getDailyMoneyInsight({
    transactions: [...history, expense("s", "2026-09-05", 120), expense("h", "2026-09-01", 1200, "hypotheek")],
    categories,
    month: "2026-09",
    forecast,
    reviewCount: 0,
    today,
  });
  assert.equal(insight.title, "Je geldplanning ligt op koers.");
  assert.doesNotMatch(`${insight.detail} ${insight.href}`, /budget/i);
});

test("transacties zonder categorie krijgen een eenvoudig opruimsignaal", () => {
  const insight = getDailyMoneyInsight({ transactions: history, categories, month: "2026-09", forecast, reviewCount: 4, today });
  assert.equal(insight.title, "4 transacties zonder categorie.");
  assert.equal(insight.detail, "Met een categorie worden je inzichten nauwkeuriger.");
  assert.equal(insight.href, "/transacties?mode=review");
});

test("ontbrekend inkomen krijgt voorrang op uitgavensignalen", () => {
  const insight = getDailyMoneyInsight({
    transactions: [...history, expense("s", "2026-09-05", 400)],
    categories,
    month: "2026-09",
    forecast: { ...forecast, state: "setup" },
    reviewCount: 99,
    today,
  });
  assert.equal(insight.title, "Plan je volgende inkomen.");
  assert.equal(insight.href, "/vaste-lasten#income-planning");
});

test("een tekort krijgt voorrang op een snel uitgaventempo", () => {
  const insight = getDailyMoneyInsight({
    transactions: [...history, expense("s", "2026-09-05", 400)],
    categories,
    month: "2026-09",
    forecast: { ...forecast, availableToSpend: -125, cycleSurplus: -125, liquidityLimit: 0, limitedBy: "income", shortfall: true, dailyAmount: undefined },
    reviewCount: 0,
    today,
  });
  assert.equal(insight.title, "Je inkomen dekt deze maand je uitgaven niet.");
  assert.match(insight.detail, /€\s?125 tekort t\/m 21 oktober; dat komt uit je buffer of spaargeld/);
  assert.equal(insight.href, "/planning");
});

test("een tekort door het laagste saldo noemt de datum", () => {
  const insight = getDailyMoneyInsight({
    transactions: history,
    categories,
    month: "2026-09",
    forecast: { ...forecast, availableToSpend: -40, lowPoint: { date: "2026-09-30", balance: -40 }, shortfall: true, dailyAmount: undefined },
    reviewCount: 0,
    today,
  });
  assert.equal(insight.title, "Je saldo zakt op 30 september onder nul.");
  assert.match(insight.detail, /€\s?40 tekort/);
});
