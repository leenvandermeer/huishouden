import assert from "node:assert/strict";
import test from "node:test";
import { paymentAccountsBalance, projectCashflow, type ProjectionSource } from "../src/modules/finance/cashflow-projection";
import { buildForwardPlanning } from "../src/modules/finance/forward-planning";
import { buildHistoricalDailyRates, estimateDailyVariableRate } from "../src/modules/finance/forecast-variable-expenses";

const source = (overrides: Partial<ProjectionSource>): ProjectionSource => ({
  sourceType: "expense",
  sourceId: "vaste-lasten",
  label: "Vaste lasten",
  amount: 613.06,
  direction: "expense",
  date: "2026-11-30",
  frequency: "maandelijks",
  estimated: false,
  status: "manual",
  confidence: "high",
  accountLabel: "Betaalrekening",
  sourceHref: "/vaste-lasten",
  ...overrides,
});

const salary = (overrides: Partial<ProjectionSource> = {}) => source({
  sourceType: "income",
  sourceId: "salaris",
  label: "Salaris",
  amount: 4300,
  minimumAmount: 4300,
  direction: "income",
  estimated: true,
  status: "strong_estimate",
  confidence: "high",
  ...overrides,
});

const decemberCosts = [1, 2, 3, 4, 5].map((day) => source({ sourceType: "one_off", sourceId: `dec-${day}`, label: `December ${day}`, amount: 480, date: `2026-12-0${day}`, frequency: undefined }));

const reportCase = (sources: ProjectionSource[], limitedSpendingHistory = false) => projectCashflow({
  asOf: "2026-11-29",
  openingBalance: 2236.33,
  dailyVariableRate: 139.53,
  sources,
  limitedSpendingHistory,
});

test("meldingscasus: het inkomen van morgen is nodig voor december, dus een tekort", () => {
  const result = reportCase([source({}), salary(), ...decemberCosts]);
  assert.deepEqual({ date: result.horizon.date, reason: result.horizon.reason }, { date: "2026-12-30", reason: "income_cycle" });
  assert.equal(result.lowPoint.date, "2026-12-30");
  assert.equal(result.lowPoint.balance, -1415.22);
  // All sources are certain and the tempo has enough history: the buffer is exactly 0.
  assert.equal(result.bridge.uncertaintyMargin, 0);
  assert.equal(result.safeToSpend, -1415.22);
  assert.equal(result.shortfall, true);
  assert.equal(result.dailyAmount, undefined);
  // Bridge: saldo + inkomsten − vaste lasten − reserveringen − dagelijkse uitgaven − buffer = veilig.
  assert.deepEqual(result.bridge, {
    paymentBalance: 2236.33,
    expectedIncome: 4300,
    scheduledExpenses: 3626.12,
    explicitReservations: 0,
    expectedVariableExpenses: 4325.43,
    uncertaintyMargin: 0,
    safeToSpend: -1415.22,
  });
});

test("meldingscasus met beperkte historie: de buffer wordt exact tot het laagste punt doorgerekend", () => {
  const result = reportCase([source({}), salary(), ...decemberCosts], true);
  // 10% of 31 × 139,53 = 432,543 → 432,54.
  assert.equal(result.bridge.uncertaintyMargin, 432.54);
  assert.equal(result.safeToSpend, -1847.76);
});

test("meldingscasus zonder decemberlasten houdt ruimte over", () => {
  const result = reportCase([source({}), salary()]);
  assert.equal(result.lowPoint.date, "2026-12-30");
  assert.equal(result.safeToSpend, 984.78);
  assert.equal(result.shortfall, false);
  assert.equal(result.dailyAmount, 31.77);
});

test("horizon: inkomen over 25 dagen geeft peildatum + 56, geen inkomen + 31, jaarinkomen maximaal + 62", () => {
  const base = { asOf: "2026-11-29", openingBalance: 1000, dailyVariableRate: 0 };
  assert.equal(projectCashflow({ ...base, sources: [salary({ date: "2026-12-24" })] }).horizon.date, "2027-01-24");
  assert.deepEqual(projectCashflow({ ...base, sources: [] }).horizon, { date: "2026-12-30", reason: "no_income", anchorIncome: undefined });
  const yearly = projectCashflow({ ...base, sources: [salary({ date: "2026-12-09", frequency: "jaarlijks" })] });
  assert.equal(yearly.horizon.date, "2027-01-30");
  assert.equal(yearly.horizon.reason, "income_cycle");
});

test("het anker is het inkomen met het hoogste maandequivalent", () => {
  const result = projectCashflow({
    asOf: "2026-11-29",
    openingBalance: 0,
    dailyVariableRate: 0,
    sources: [salary({ sourceId: "klein", label: "Klein", amount: 300, minimumAmount: 300, date: "2026-12-01" }), salary({ date: "2026-12-20" })],
  });
  assert.equal(result.horizon.anchorIncome?.sourceId, "salaris");
  assert.equal(result.horizon.date, "2027-01-20");
});

test("inkomen dat vandaag al geboekt is zit in het saldo; het volgende voorkomen telt een cyclus later", () => {
  const base = { asOf: "2026-11-30", openingBalance: 100, dailyVariableRate: 0 };
  const booked = projectCashflow({ ...base, sources: [salary({ bookedToday: true })] });
  const expected = projectCashflow({ ...base, sources: [salary()] });
  assert.deepEqual(booked.events.filter((event) => event.direction === "income").map((event) => event.date), ["2026-12-30", "2027-01-30"]);
  assert.equal(expected.events.filter((event) => event.direction === "income")[0].date, "2026-11-30");
  assert.equal(booked.horizon.date, "2027-01-30");
});

test("onzeker inkomen telt met het minimum en twee dagen later", () => {
  const result = projectCashflow({
    asOf: "2026-11-29",
    openingBalance: 0,
    dailyVariableRate: 0,
    sources: [salary({ amount: 3000, minimumAmount: 2500, date: "2026-12-10", status: "provisional_estimate", confidence: "low" })],
  });
  const first = result.events.find((event) => event.direction === "income")!;
  assert.equal(first.date, "2026-12-12");
  assert.equal(first.nominalDate, "2026-12-10");
  assert.equal(first.amount, 2500);
  const medium = projectCashflow({ asOf: "2026-11-29", openingBalance: 0, dailyVariableRate: 0, sources: [salary({ amount: 3000, minimumAmount: 2500, date: "2026-12-10", status: "provisional_estimate", confidence: "medium" })] });
  assert.deepEqual([medium.events[0].date, medium.events[0].amount], ["2026-12-10", 2500]);
});

test("twee inkomens tellen allebei mee", () => {
  const result = projectCashflow({
    asOf: "2026-11-29",
    openingBalance: 0,
    dailyVariableRate: 0,
    sources: [salary({ date: "2026-12-20" }), salary({ sourceId: "partner", label: "Partner", amount: 1500, minimumAmount: 1500, date: "2026-12-05" }), source({ amount: 5000, date: "2026-12-21", frequency: undefined })],
  });
  assert.equal(result.lowPoint.date, "2026-11-29");
  assert.equal(result.bridge.expectedIncome, 0);
  const late = projectCashflow({
    asOf: "2026-11-29",
    openingBalance: 0,
    dailyVariableRate: 0,
    sources: [salary({ date: "2026-12-20" }), salary({ sourceId: "partner", label: "Partner", amount: 1500, minimumAmount: 1500, date: "2026-12-05" }), source({ amount: 6000, date: "2026-12-21", frequency: undefined })],
  });
  assert.equal(late.lowPoint.date, "2026-12-21");
  assert.equal(late.bridge.expectedIncome, 5800);
  assert.equal(late.safeToSpend, -200);
});

test("vaste lasten herhalen binnen de horizon; een kwartaalpost alleen als hij erin valt", () => {
  const result = projectCashflow({
    asOf: "2026-11-29",
    openingBalance: 0,
    dailyVariableRate: 0,
    sources: [
      salary({ date: "2026-12-24" }),
      source({ sourceId: "huur", label: "Huur", amount: 1000, date: "2026-12-01" }),
      source({ sourceId: "kwartaal-in", label: "Water", amount: 90, date: "2027-01-15", frequency: "kwartaal" }),
      source({ sourceId: "kwartaal-uit", label: "Verzekering", amount: 300, date: "2027-02-15", frequency: "kwartaal" }),
    ],
  });
  const withinHorizon = result.events.filter((event) => event.date <= result.horizon.date);
  assert.deepEqual(withinHorizon.filter((event) => event.sourceId === "huur").map((event) => event.date), ["2026-12-01", "2027-01-01"]);
  assert.equal(withinHorizon.filter((event) => event.sourceId === "kwartaal-in").length, 1);
  assert.equal(withinHorizon.filter((event) => event.sourceId === "kwartaal-uit").length, 0);
});

test("uitgave en inkomen op dezelfde dag: het minimum ligt vóór het inkomen", () => {
  const result = projectCashflow({
    asOf: "2026-11-29",
    openingBalance: 100,
    dailyVariableRate: 0,
    sources: [salary({ amount: 1000, minimumAmount: 1000, date: "2026-12-10" }), source({ amount: 600, date: "2026-12-10", frequency: undefined })],
  });
  assert.deepEqual(result.lowPoint, { date: "2026-12-10", balance: -500 });
});

test("spaarsaldo telt niet mee, een potreservering wel", () => {
  assert.equal(paymentAccountsBalance([{ type: "betaalrekening", balance: 1200 }, { type: "spaarrekening", balance: 25000 }, { type: "beleggingsrekening", balance: 9000 }]), 1200);
  const reservation = source({ sourceType: "reservation", sourceId: "pot", label: "Reservering Vakantie", amount: 150, date: "2026-01-31" });
  const result = projectCashflow({ asOf: "2026-11-29", openingBalance: 1200, dailyVariableRate: 0, sources: [reservation] });
  assert.deepEqual(result.events.map((event) => event.date), ["2026-11-30", "2026-12-31"].filter((date) => date <= result.horizon.date));
  assert.equal(result.bridge.explicitReservations, 150);
  assert.equal(result.safeToSpend, 1050);
});

test("sparen en beleggen vallen buiten het tempo", () => {
  const rows = buildHistoricalDailyRates({
    asOf: "2026-11-29",
    categoryIds: ["boodschappen", "sparen", "beleggen"],
    transactions: [
      { categoryId: "boodschappen", date: "2026-10-10", amount: -310 },
      { categoryId: "sparen", date: "2026-10-11", amount: -5000 },
      { categoryId: "beleggen", date: "2026-10-12", amount: -2000 },
    ],
    firstCoveredMonth: "2026-09",
  });
  assert.deepEqual(rows.map((row) => row.categoryId), ["boodschappen"]);
  assert.equal(estimateDailyVariableRate(rows), 10);
});

test("een negatief Veilig geeft geen bedrag per dag", () => {
  const result = projectCashflow({ asOf: "2026-11-29", openingBalance: 100, dailyVariableRate: 10, sources: [] });
  assert.equal(result.safeToSpend, -210);
  assert.equal(result.dailyAmount, undefined);
});

test("Planning en Vandaag geven bij dezelfde invoer hetzelfde bedrag", () => {
  const sources = [source({}), salary(), ...decemberCosts];
  const input = { asOf: "2026-11-29", openingBalance: 2236.33, dailyVariableRate: 139.53, sources };
  const today = projectCashflow(input);
  for (const horizonDays of [30, 60, 90] as const) {
    const planning = buildForwardPlanning({ ...input, horizonDays });
    assert.equal(planning.safeToSpend, today.safeToSpend);
    assert.deepEqual(planning.lowPoint, today.lowPoint);
  }
  const planning = buildForwardPlanning({ ...input, horizonDays: 30 });
  const daily = planning.events.filter((event) => event.sourceType === "variable");
  assert.ok(daily.length >= 4);
  assert.equal(daily[0].label, "Dagelijkse uitgaven (geschat)");
  assert.equal(Math.round(daily.reduce((sum, event) => sum + event.amount, 0) * 100) / 100, Math.round(139.53 * 30 * 100) / 100);
});
