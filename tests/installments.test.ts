import assert from "node:assert/strict";
import test from "node:test";
import { projectCashflow, type ProjectionSource } from "../src/modules/finance/cashflow-projection";
import { installmentLabel, limitByInstallments, parseInstallment } from "../src/modules/finance/installments";

const levy = (overrides: Partial<ProjectionSource> = {}): ProjectionSource => ({
  sourceType: "expense",
  sourceId: "heffing",
  label: "HHRS Rijnland",
  amount: 48.5,
  direction: "expense",
  date: "2026-12-27",
  frequency: "maandelijks",
  estimated: true,
  status: "strong_estimate",
  confidence: "high",
  accountLabel: "Betaalrekening",
  sourceHref: "/vaste-lasten",
  ...overrides,
});

/** Same helper as the forecast source builder. */
function sourceFor(description: string) {
  const limited = limitByInstallments(levy(), parseInstallment(description));
  return limited ? [limited] : [];
}

const project = (sources: ProjectionSource[]) => projectCashflow({ asOf: "2026-11-29", openingBalance: 1000, dailyVariableRate: 0, sources, through: "2027-02-27" });

test("termijn N van M wordt hoofdletterongevoelig herkend", () => {
  assert.deepEqual(parseInstallment("Lokale heffingen gemeente HHRS Rijnland Termijn 8 van 8 Vervaldatum 27 okt 2026"), { number: 8, total: 8, remaining: 0 });
  assert.deepEqual(parseInstallment("GBLT incasso maandelijkse termijn Termijn 9 van 10"), { number: 9, total: 10, remaining: 1 });
  assert.deepEqual(parseInstallment("TERMIJN 1 VAN 12"), { number: 1, total: 12, remaining: 11 });
  assert.equal(parseInstallment("Huur december"), undefined);
  assert.equal(parseInstallment("termijn 11 van 10"), undefined);
  assert.equal(installmentLabel({ number: 8, total: 8, remaining: 0 }), "Laatste termijn betaald");
  assert.match(installmentLabel({ number: 9, total: 10, remaining: 1 })!, /^Nog 1 termijn/);
});

test("8 van 8 geeft geen voorkomens binnen de horizon", () => {
  const result = project(sourceFor("Lokale heffingen gemeente HHRS Rijnland Termijn 8 van 8 Vervaldatum 27 okt 2026"));
  assert.equal(result.events.length, 0);
});

test("9 van 10 geeft precies één voorkomen", () => {
  const result = project(sourceFor("GBLT incasso maandelijkse termijn Termijn 9 van 10"));
  assert.deepEqual(result.events.map((event) => event.date), ["2026-12-27"]);
});

test("zonder termijntekst blijft het huidige gedrag", () => {
  const result = project(sourceFor("Waterschapsbelasting"));
  assert.deepEqual(result.events.map((event) => event.date), ["2026-12-27", "2027-01-27", "2027-02-27"]);
});

test("a finished instalment series is not reported as missing in later months", async () => {
  const { getFixedExpenseHealthSignals } = await import("../src/modules/finance/reporting");
  const transactions = [
    { id: "t8", date: "2026-10-27", accountId: "betaal", counterparty: "Gemeente Testdorp", description: "Termijn 8 van 8", amount: -87.5, kind: "vaste_last" as const },
    { id: "other", date: "2026-11-02", accountId: "betaal", counterparty: "Jumbo", description: "Betaalautomaat", amount: -20, kind: "variabele_uitgave" as const },
  ];
  const base = { supplier: "Gemeente Testdorp", categoryId: "gemeentelijke-lasten", amount: 87.5, frequency: "maandelijks" as const };
  const finished = getFixedExpenseHealthSignals(transactions, [{ ...base, id: "done", installment: { number: 8, total: 8, remaining: 0 } }], "2026-11");
  assert.equal(finished.length, 0);
  const open = getFixedExpenseHealthSignals(transactions, [{ ...base, id: "open", installment: { number: 8, total: 10, remaining: 2 } }], "2026-11");
  assert.equal(open[0]?.type, "missing");
});
