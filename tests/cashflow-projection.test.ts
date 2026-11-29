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

const cents = (value: number) => Math.round(value * 100);
/** Optelbrug 3.1: inkomsten − vaste lasten − reserveringen − dagelijkse uitgaven − beperking − buffer = veilig. */
function assertBridgeAddsUp(result: ReturnType<typeof projectCashflow>) {
  const bridge = result.bridge;
  assert.equal(cents(bridge.expectedIncome) - cents(bridge.scheduledExpenses) - cents(bridge.explicitReservations) - cents(bridge.expectedVariableExpenses), cents(bridge.cycleSurplus));
  assert.equal(cents(bridge.cycleSurplus) - cents(bridge.liquidityLimit) - cents(bridge.uncertaintyMargin), cents(result.safeToSpend));
  // Bpre(H) − S₀ is exactly the cycle surplus: the current balance is never spending room.
  assert.equal(cents(result.horizonBalance) - cents(result.openingBalance), cents(bridge.cycleSurplus));
}

test("meldingscasus v3: het inkomen van morgen dekt december niet, dus een tekort", () => {
  const result = reportCase([source({}), salary(), ...decemberCosts]);
  assert.deepEqual({ date: result.horizon.date, reason: result.horizon.reason }, { date: "2026-12-30", reason: "income_cycle" });
  // The cycle is [29-11, 30-12): the lowest balance is at the end of 29-12.
  assert.deepEqual(result.lowPoint, { date: "2026-12-29", balance: -662.63 });
  assert.equal(result.bridge.uncertaintyMargin, 0);
  // 4.300 − 3.013,06 − 30 × 139,53 = −2.898,96; the €2.236,33 on the account does not count.
  assert.equal(result.safeToSpend, -2898.96);
  assert.equal(result.limitedBy, "income");
  assert.equal(result.shortfall, true);
  assert.equal(result.dailyAmount, undefined);
  assert.deepEqual(result.bridge, {
    paymentBalance: 2236.33,
    expectedIncome: 4300,
    scheduledExpenses: 3013.06,
    explicitReservations: 0,
    expectedVariableExpenses: 4185.9,
    cycleSurplus: -2898.96,
    liquidityLimit: 0,
    uncertaintyMargin: 0,
    safeToSpend: -2898.96,
  });
  assertBridgeAddsUp(result);
});

test("meldingscasus met beperkte historie: de buffer wordt exact tot de horizon doorgerekend", () => {
  const result = reportCase([source({}), salary(), ...decemberCosts], true);
  // 10% of 30 × 139,53 = 418,59.
  assert.equal(result.bridge.uncertaintyMargin, 418.59);
  assert.equal(result.safeToSpend, -3317.55);
  assertBridgeAddsUp(result);
});

test("met een lager tempo blijft er van het inkomen over en is er een bedrag per dag", () => {
  const result = projectCashflow({ asOf: "2026-11-29", openingBalance: 2236.33, dailyVariableRate: 80, sources: [source({}), salary()] });
  // 4.300 − 613,06 − 30 × 80 = 1.286,94; the lowest balance (1.543,27 on 30 Nov) does not limit.
  assert.equal(result.bridge.cycleSurplus, 1286.94);
  assert.deepEqual(result.lowPoint, { date: "2026-11-30", balance: 1543.27 });
  assert.equal(result.limitedBy, "income");
  assert.equal(result.safeToSpend, 1286.94);
  assert.equal(result.shortfall, false);
  assert.equal(result.dailyAmount, 41.51);
  assertBridgeAddsUp(result);
});

// Meldingscasus 3.1 (29-11): S₀ 2.378,78; Vdmeer 5.000 op 30-11 en 30-12 (anker), 2.900 op 24-12;
// vaste lasten 3.390 per maand verspreid; reservering 400; tempo 4.898 per maand.
const ownerSources = (): ProjectionSource[] => [
  salary({ sourceId: "vdmeer", label: "Vdmeer", amount: 5000, minimumAmount: 5000, date: "2026-11-30", status: "manual" }),
  salary({ sourceId: "partner", label: "Partner", amount: 2900, minimumAmount: 2900, date: "2026-12-24", status: "manual" }),
  source({ sourceId: "huur", label: "Hypotheek", amount: 1200, date: "2026-12-01" }),
  source({ sourceId: "energie", label: "Energie", amount: 600, date: "2026-12-05" }),
  source({ sourceId: "verzekering", label: "Verzekeringen", amount: 800, date: "2026-12-15" }),
  source({ sourceId: "abonnementen", label: "Abonnementen", amount: 490, date: "2026-12-20" }),
  source({ sourceId: "overig", label: "Overig", amount: 300, date: "2026-12-28" }),
  source({ sourceType: "reservation", sourceId: "jaarlasten", label: "Reservering Jaarlijkse lasten", amount: 400, date: "2026-01-31" }),
];

test("meldingscasus 3.1: het saldo is buffer; het inkomen dekt deze cyclus de uitgaven niet", () => {
  const dailyVariableRate = Math.round((4898 / (365.25 / 12)) * 100) / 100;
  const result = projectCashflow({ asOf: "2026-11-29", openingBalance: 2378.78, dailyVariableRate, sources: ownerSources() });
  assert.deepEqual({ date: result.horizon.date, reason: result.horizon.reason, anchor: result.horizon.anchorIncome?.sourceId }, { date: "2026-12-30", reason: "income_cycle", anchor: "vdmeer" });
  assert.equal(dailyVariableRate, 160.92);
  assert.equal(result.bridge.expectedIncome, 7900);
  assert.equal(result.bridge.scheduledExpenses, 3390);
  assert.equal(result.bridge.explicitReservations, 400);
  // 30 tempo days in the cycle [29-11, 30-12): 30 × 160,92.
  assert.equal(result.bridge.expectedVariableExpenses, 4827.6);
  // (5.000 + 2.900) − 3.390 − 400 − 4.827,60 = −717,60: a shortfall, not €1.600 of room.
  assert.equal(result.safeToSpend, -717.6);
  assert.equal(result.limitedBy, "income");
  assert.equal(result.shortfall, true);
  assert.equal(result.dailyAmount, undefined);
  // The balance also dips below zero just before the 2.900 on 24 Dec, but the cycle surplus decides.
  assert.deepEqual(result.lowPoint, { date: "2026-12-24", balance: -134.22 });
  assertBridgeAddsUp(result);
  // The €2.378,78 does not count: a different opening balance gives the same result as long as it does not limit.
  assert.equal(projectCashflow({ asOf: "2026-11-29", openingBalance: 9000, dailyVariableRate, sources: ownerSources() }).safeToSpend, -717.6);
});

test("meldingscasus 3.1, variant: overschot 500 maar laagste saldo 300 → liquiditeit beperkt", () => {
  // 7.900 − 3.390 − 400 − 30 × 120,33 = 500,10; lowest balance before the 2.900 on 24 Dec.
  const result = projectCashflow({ asOf: "2026-11-29", openingBalance: 1798.25, dailyVariableRate: 120.33, sources: ownerSources() });
  assert.equal(result.bridge.cycleSurplus, 500.1);
  assert.deepEqual(result.lowPoint, { date: "2026-12-24", balance: 300 });
  assert.equal(result.limitedBy, "low_point");
  assert.equal(result.bridge.liquidityLimit, 200.1);
  assert.equal(result.safeToSpend, 300);
  assert.equal(result.dailyAmount, 9.68);
  assertBridgeAddsUp(result);
  // With a buffer M the result is 300 − M.
  const limited = projectCashflow({ asOf: "2026-11-29", openingBalance: 1798.25, dailyVariableRate: 120.33, sources: ownerSources(), limitedSpendingHistory: true });
  assert.equal(limited.bridge.uncertaintyMargin, 360.99);
  assert.equal(limited.safeToSpend, -60.99);
  assertBridgeAddsUp(limited);
});

test("cyclus [asOf, H): een maandelijkse vaste last op de 30e telt precies één keer", () => {
  const result = projectCashflow({
    asOf: "2026-11-29",
    openingBalance: 0,
    dailyVariableRate: 0,
    sources: [salary({ amount: 2000, minimumAmount: 2000, status: "manual" }), source({ sourceId: "huur", label: "Huur", amount: 1000, date: "2026-11-30" })],
  });
  assert.equal(result.horizon.date, "2026-12-30");
  // Only the occurrence on 30-11 is in the cycle; the 30-12 rent and salary belong to the next one.
  assert.equal(result.bridge.scheduledExpenses, 1000);
  assert.equal(result.bridge.expectedIncome, 2000);
  assert.equal(result.bridge.cycleSurplus, 1000);
  assert.ok(result.lowPoint.date < result.horizon.date);
  // The Geldroute still runs through H for display.
  assert.equal(result.days.at(-1)?.date, "2026-12-30");
  assertBridgeAddsUp(result);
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
  // Income in the cycle: partner on 5 Dec and 5 Jan plus salary on 20 Dec; the second salary (20 Jan) is the horizon.
  assert.equal(result.bridge.expectedIncome, 7300);
  assert.equal(result.bridge.cycleSurplus, 2300);
  // The lowest balance is today's 0: never spend below zero.
  assert.deepEqual(result.lowPoint, { date: "2026-11-29", balance: 0 });
  assert.equal(result.safeToSpend, 0);
  assert.equal(result.limitedBy, "low_point");
  const late = projectCashflow({
    asOf: "2026-11-29",
    openingBalance: 0,
    dailyVariableRate: 0,
    sources: [salary({ date: "2026-12-20" }), salary({ sourceId: "partner", label: "Partner", amount: 1500, minimumAmount: 1500, date: "2026-12-05" }), source({ amount: 6000, date: "2026-12-21", frequency: undefined })],
  });
  assert.equal(late.lowPoint.date, "2026-12-21");
  assert.equal(late.bridge.expectedIncome, 7300);
  assert.equal(late.bridge.cycleSurplus, 1300);
  assert.equal(late.safeToSpend, -200);
  assert.equal(late.limitedBy, "low_point");
  assertBridgeAddsUp(late);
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
  // Without income the reservation is not covered: the €1.200 is buffer, not room.
  assert.equal(result.safeToSpend, -150);
  assert.equal(result.lowPoint.balance, 1050);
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
  // 310 / 30,4375 days.
  assert.equal(estimateDailyVariableRate(rows), 10.18);
});

test("een negatief Veilig geeft geen bedrag per dag", () => {
  const result = projectCashflow({ asOf: "2026-11-29", openingBalance: 100, dailyVariableRate: 10, sources: [] });
  // no_income: H = 30-12, cycle [29-11, 30-12) with 30 tempo days → −300.
  assert.equal(result.horizon.reason, "no_income");
  assert.equal(result.safeToSpend, -300);
  assert.equal(result.dailyAmount, undefined);
});

test("Planning en Vandaag geven bij dezelfde invoer hetzelfde bedrag", () => {
  const sources = [source({}), salary(), ...decemberCosts];
  const input = { asOf: "2026-11-29", openingBalance: 2236.33, dailyVariableRate: 139.53, sources };
  const today = projectCashflow(input);
  for (const horizonDays of [30, 60, 90] as const) {
    const planning = buildForwardPlanning({ ...input, horizonDays });
    assert.equal(planning.safeToSpend, today.safeToSpend);
    assert.equal(planning.limitedBy, today.limitedBy);
    assert.deepEqual(planning.bridge, today.bridge);
    assert.deepEqual(planning.lowPoint, today.lowPoint);
  }
  const planning = buildForwardPlanning({ ...input, horizonDays: 30 });
  const daily = planning.events.filter((event) => event.sourceType === "variable");
  assert.ok(daily.length >= 4);
  assert.equal(daily[0].label, "Dagelijkse uitgaven (geschat)");
  assert.equal(Math.round(daily.reduce((sum, event) => sum + event.amount, 0) * 100) / 100, Math.round(139.53 * 30 * 100) / 100);
});
