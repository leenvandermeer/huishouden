import assert from "node:assert/strict";
import test from "node:test";
import { classifyOneOffTransactions, type OneOffInputTransaction } from "../src/modules/finance/one-off-transactions";
import { inferRecurringIncomes } from "../src/modules/finance/repository";

let sequence = 0;
const tx = (overrides: Partial<OneOffInputTransaction>): OneOffInputTransaction => ({
  id: `t${++sequence}`,
  date: "2026-11-26",
  amount: -10,
  label: "Winkel",
  categoryId: "boodschappen",
  kind: "variabele_uitgave",
  accountType: "betaalrekening",
  ...overrides,
});

const months = ["2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10"];

/** Six months with huis-tuin 75 and a total variable spend of 5.000 per month. */
function history() {
  return months.flatMap((month) => [
    tx({ date: `${month}-10`, amount: -75, categoryId: "huis-tuin", label: "Karwei" }),
    tx({ date: `${month}-12`, amount: -900, categoryId: "boodschappen", label: "Albert Heijn" }),
    tx({ date: `${month}-15`, amount: -4025, categoryId: "overig", label: "Overig" }),
  ]);
}

test("Louwman met de opname uit spaargeld is eenmalig en betaald uit spaargeld", () => {
  const car = tx({ date: "2026-11-26", amount: -36178, categoryId: "vervoer", label: "Louwman Brabant" });
  const withdrawal = tx({ date: "2026-11-26", amount: 36178, categoryId: "potje-opname", kind: "interne_overboeking", label: "Spaarrekening" });
  const result = classifyOneOffTransactions([...history(), car, withdrawal]);
  assert.equal(result.get(car.id)?.effective, true);
  assert.equal(result.get(car.id)?.financedFromSavings, true);
  assert.equal(result.get(car.id)?.reason, "financed_from_savings");
  assert.equal(result.get(withdrawal.id)?.effective, false);
});

test("Boxspring −3.218 in huis-tuin is eenmalig (categoriemediaan 75, totaal 5.000)", () => {
  const boxspring = tx({ date: "2026-11-29", amount: -3218, categoryId: "huis-tuin", label: "Boxspring" });
  const result = classifyOneOffTransactions([...history(), boxspring]);
  assert.equal(result.get(boxspring.id)?.effective, true);
  assert.equal(result.get(boxspring.id)?.financedFromSavings, false);
  assert.equal(result.get(boxspring.id)?.reason, "large_amount");
});

test("−950 is niet eenmalig", () => {
  const item = tx({ date: "2026-11-20", amount: -950, categoryId: "huis-tuin" });
  assert.equal(classifyOneOffTransactions([item]).get(item.id)?.effective, false);
});

test("boodschappen −1.200 bij een mediaan van 900 zijn niet eenmalig", () => {
  const groceries = tx({ date: "2026-11-20", amount: -1200, categoryId: "boodschappen", label: "Albert Heijn" });
  const result = classifyOneOffTransactions([...history(), groceries]);
  assert.equal(result.get(groceries.id)?.effective, false);
});

test("een opname van 400 bij een uitgave van 600 is niet gefinancierd uit spaargeld", () => {
  const expense = tx({ date: "2026-11-20", amount: -600, categoryId: "huis-tuin" });
  const withdrawal = tx({ date: "2026-11-21", amount: 400, categoryId: "potje-opname", kind: "interne_overboeking" });
  const result = classifyOneOffTransactions([expense, withdrawal]);
  assert.equal(result.get(expense.id)?.effective, false);
  assert.equal(result.get(expense.id)?.financedFromSavings, false);
});

test("een opname van ≥ 80% binnen drie dagen financiert een uitgave vanaf € 500", () => {
  const expense = tx({ date: "2026-11-20", amount: -600, categoryId: "huis-tuin" });
  const withdrawal = tx({ date: "2026-11-23", amount: 480, kind: "interne_overboeking", categoryId: null, fromSavingsAccount: true });
  const result = classifyOneOffTransactions([expense, withdrawal]);
  assert.equal(result.get(expense.id)?.effective, true);
  assert.equal(result.get(expense.id)?.financedFromSavings, true);
});

test("override false houdt de post in het tempo; override true maakt 600 eenmalig", () => {
  const boxspring = tx({ date: "2026-11-29", amount: -3218, categoryId: "huis-tuin", override: false });
  const small = tx({ date: "2026-11-20", amount: -600, categoryId: "huis-tuin", override: true });
  const result = classifyOneOffTransactions([...history(), boxspring, small]);
  assert.equal(result.get(boxspring.id)?.auto, true);
  assert.equal(result.get(boxspring.id)?.effective, false);
  assert.equal(result.get(small.id)?.auto, false);
  assert.equal(result.get(small.id)?.effective, true);
});

test("een post gekoppeld aan een vaste last is nooit automatisch eenmalig", () => {
  const insurance = tx({ date: "2026-11-01", amount: -2400, categoryId: "verzekering", label: "Centraal Beheer", linkedToFixedExpense: true });
  const fixedKind = tx({ date: "2026-11-01", amount: -1800, categoryId: "hypotheek", kind: "vaste_last", label: "Bank" });
  const result = classifyOneOffTransactions([insurance, fixedKind]);
  assert.equal(result.get(insurance.id)?.effective, false);
  assert.equal(result.get(fixedKind.id)?.effective, false);
});

test("notaris +69.353 is een eenmalige bijschrijving en geen inkomensbron; een 13e maand van 2× salaris niet", () => {
  const salaries = months.map((month) => tx({ date: `${month}-25`, amount: 4300, categoryId: "salaris", kind: "inkomen", label: "Werkgever BV" }));
  const thirteenth = tx({ date: "2026-11-25", amount: 8600, categoryId: "salaris", kind: "inkomen", label: "Werkgever BV" });
  const notary = tx({ date: "2026-09-08", amount: 69353, categoryId: "overig-inkomen", kind: "inkomen", label: "Notaris" });
  const result = classifyOneOffTransactions([...salaries, thirteenth, notary]);
  assert.equal(result.get(notary.id)?.effective, true);
  assert.equal(result.get(notary.id)?.reason, "non_structural_income");
  assert.equal(result.get(thirteenth.id)?.effective, false);
  assert.ok(salaries.every((salary) => result.get(salary.id)?.effective === false));

  // Income inference only receives non-one-off structural credits; the notary never becomes a source.
  const incomeRows = [...salaries, thirteenth, notary]
    .filter((item) => !result.get(item.id)?.effective && item.categoryId === "salaris")
    .map((item) => ({ id: item.id, label: item.label, amount: String(item.amount), booked_on: item.date, category_id: item.categoryId ?? null }));
  const sources = inferRecurringIncomes(incomeRows, "2026-11-29");
  assert.deepEqual(sources.map((source) => source.label), ["Werkgever BV"]);
});

test("een uitschieter van ≥ 3× dezelfde structurele bron is een eenmalige bijschrijving", () => {
  const salaries = months.map((month) => tx({ date: `${month}-25`, amount: 1000, categoryId: "salaris", kind: "inkomen", label: "Werkgever" }));
  const bonus = tx({ date: "2026-11-25", amount: 3500, categoryId: "salaris", kind: "inkomen", label: "Werkgever" });
  const result = classifyOneOffTransactions([...salaries, bonus]);
  assert.equal(result.get(bonus.id)?.reason, "structural_outlier");
});
