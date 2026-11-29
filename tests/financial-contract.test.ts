import assert from "node:assert/strict";
import test from "node:test";
import {
  calculateSafeToSpend,
  calculateForecastUncertaintyMargin,
  compareForecastEvents,
  FINANCIAL_CONTRACT_VERSION,
  isInvestmentCategory,
  isSavingsTransferCategory,
  isStructuralIncomeCategory,
  resolveForecastHorizon,
} from "../src/modules/finance/financial-contract";

test("veilig te besteden reconcileert tot op de cent; het saldo telt niet mee", () => {
  const result = calculateSafeToSpend({
    paymentBalance: 684.74,
    expectedIncome: 1000,
    scheduledExpenses: 410.09,
    expectedVariableExpenses: 178,
    uncertaintyMargin: 5,
    lowPointBalance: 900,
    lowPointDate: "2026-09-24",
  });

  assert.equal(result.contractVersion, FINANCIAL_CONTRACT_VERSION);
  assert.equal(FINANCIAL_CONTRACT_VERSION, "3.3.0");
  assert.equal(result.bridge.cycleSurplus, 411.91);
  assert.equal(result.safeToSpend, 406.91);
  assert.equal(result.limitedBy, "income");
  assert.deepEqual(result.lowPoint, { date: "2026-09-24", balance: 900 });
  const bridge = result.bridge;
  assert.equal(Math.round((bridge.expectedIncome - bridge.scheduledExpenses - bridge.explicitReservations - bridge.expectedVariableExpenses - bridge.liquidityLimit - bridge.uncertaintyMargin) * 100) / 100, result.safeToSpend);
  assert.equal(result.shortfall, false);
});

test("het laagste saldo begrenst: min(overschot, laagste punt) − buffer", () => {
  const result = calculateSafeToSpend({ paymentBalance: 100, expectedIncome: 1000, scheduledExpenses: 500, expectedVariableExpenses: 0, uncertaintyMargin: 20, lowPointBalance: 300 });
  assert.equal(result.bridge.cycleSurplus, 500);
  assert.equal(result.bridge.liquidityLimit, 200);
  assert.equal(result.limitedBy, "low_point");
  assert.equal(result.safeToSpend, 280);
});

test("onzekerheidsbuffer dekt onzekere vaste lasten en een mogelijke latere inkomensdag", () => {
  const margin = calculateForecastUncertaintyMargin({
    estimatedExpenses: [{ amount: 100, confidence: "low" }, { amount: 200, confidence: "medium" }, { amount: 300, confidence: "high" }],
    expectedVariableExpenses: 150,
    daysUntilHorizon: 3,
    incomeConfidence: "low",
  });
  assert.equal(margin, 120);
});

test("betalingen gaan op dezelfde dag vóór inkomen", () => {
  const events = [
    { date: "2026-09-24", type: "income" as const },
    { date: "2026-09-24", type: "expense" as const },
  ].sort(compareForecastEvents);
  assert.equal(events[0]?.type, "expense");
});

test("aftrekposten kunnen de veilige ruimte negatief maken maar nooit zelf negatief zijn; negatief is een tekort", () => {
  const result = calculateSafeToSpend({ paymentBalance: 50, scheduledExpenses: 80, expectedVariableExpenses: -10, explicitReservations: 5 });
  assert.equal(result.bridge.expectedVariableExpenses, 0);
  // Without income the €50 balance is buffer: −80 − 5 = −85.
  assert.equal(result.safeToSpend, -85);
  assert.equal(result.shortfall, true);
});

test("horizon loopt tot het tweede ankerinkomen, minimaal 31 en maximaal 62 dagen", () => {
  assert.deepEqual(resolveForecastHorizon("2026-11-29", "2027-01-24"), { date: "2027-01-24", reason: "income_cycle" });
  assert.deepEqual(resolveForecastHorizon("2026-11-29", "2026-12-10"), { date: "2026-12-30", reason: "minimum_days" });
  assert.deepEqual(resolveForecastHorizon("2026-11-29", "2027-12-01"), { date: "2027-01-30", reason: "income_cycle" });
  assert.deepEqual(resolveForecastHorizon("2024-02-20"), { date: "2024-03-22", reason: "no_income" });
});

test("categoriecontract houdt inkomen, sparen en beleggen uit elkaar", () => {
  assert.equal(isStructuralIncomeCategory("salaris"), true);
  assert.equal(isStructuralIncomeCategory("inkomsten-onderneming"), true);
  assert.equal(isStructuralIncomeCategory("overig-inkomen"), false);
  assert.equal(isSavingsTransferCategory("ontsparen"), true);
  assert.equal(isInvestmentCategory("beleggen"), true);
});


test("inkomensafwijking krijgt een buffer ook als een bron hoge zekerheid doorgeeft", () => {
  assert.equal(calculateForecastUncertaintyMargin({ estimatedExpenses: [], expectedVariableExpenses: 150, daysUntilHorizon: 3, incomeConfidence: "high", incomeStatus: "deviation" }), 100);
  assert.equal(calculateForecastUncertaintyMargin({ estimatedExpenses: [], expectedVariableExpenses: 150, daysUntilHorizon: 3, incomeConfidence: "high", incomeStatus: "manual" }), 0);
});

test("een uitgaventempo op minder dan drie maanden historie krijgt een extra buffer", () => {
  assert.equal(calculateForecastUncertaintyMargin({ estimatedExpenses: [], expectedVariableExpenses: 150, daysUntilHorizon: 3, limitedSpendingHistory: true }), 15);
  assert.equal(calculateForecastUncertaintyMargin({ estimatedExpenses: [], expectedVariableExpenses: 150, daysUntilHorizon: 3, limitedSpendingHistory: false }), 0);
});
