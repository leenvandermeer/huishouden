import assert from "node:assert/strict";
import test from "node:test";
import { applyBusinessIncomeSplit, DEFAULT_BUSINESS_SALARY_CAP, normalizeBusinessSalaryCap, splitBusinessIncomeByMonth } from "../src/modules/finance/business-income";
import { getPrivateExpenseReport } from "../src/modules/finance/reporting";
import { toReportCsv } from "../src/modules/finance/report-export";
import { inferRecurringIncomes, splitBusinessCategorySeries } from "../src/modules/finance/repository";
import type { Category, Transaction } from "../src/modules/finance/types";

const business = (date: string, amount: number, categoryId = "inkomsten-onderneming") => ({ date, amount, categoryId });

test("een maand met 7.000 is 5.500 salaris en 1.500 extra", () => {
  assert.equal(DEFAULT_BUSINESS_SALARY_CAP, 5500);
  assert.deepEqual(splitBusinessIncomeByMonth([business("2026-10-28", 7000)]), [
    { month: "2026-10", salary: 5500, extra: 1500, explicitExtra: 0, returned: 0, net: 7000 },
  ]);
});

test("4.000 + 1.000 in één maand is 5.000 salaris en geen extra", () => {
  const [month] = splitBusinessIncomeByMonth([business("2026-10-05", 4000), business("2026-10-25", 1000)], 5500);
  assert.equal(month.salary, 5000);
  assert.equal(month.extra, 0);
});

test("expliciet onderneming-extra telt altijd als extra en niet mee voor het plafond", () => {
  const [month] = splitBusinessIncomeByMonth([business("2026-10-05", 4000), business("2026-10-25", 1000, "onderneming-extra")], 5500);
  assert.deepEqual(month, { month: "2026-10", salary: 4000, extra: 1000, explicitExtra: 1000, returned: 0, net: 4000 });
});

test("een terugstorting van 4.000 in een maand met 7.000 geeft netto 3.000 salaris", () => {
  const [month] = splitBusinessIncomeByMonth([business("2026-10-28", 7000), business("2026-10-30", -4000)], 5500);
  assert.deepEqual(month, { month: "2026-10", salary: 3000, extra: 0, explicitExtra: 0, returned: 4000, net: 3000 });
});

test("negatief netto geeft salaris 0 en extra 0", () => {
  const [month] = splitBusinessIncomeByMonth([business("2026-10-02", 1000), business("2026-10-20", -2500)], 5500);
  assert.equal(month.salary, 0);
  assert.equal(month.extra, 0);
  assert.equal(month.net, -1500);
});

test("een ander plafond werkt, per kalendermaand", () => {
  const months = splitBusinessIncomeByMonth([business("2026-09-28", 7000), business("2026-10-28", 7000), business("2026-10-02", 300, "salaris")], 6000);
  assert.deepEqual(months.map((month) => [month.month, month.salary, month.extra]), [["2026-09", 6000, 1000], ["2026-10", 6000, 1000]]);
  assert.equal(normalizeBusinessSalaryCap("4500"), 4500);
  assert.equal(normalizeBusinessSalaryCap(-1), DEFAULT_BUSINESS_SALARY_CAP);
  assert.equal(normalizeBusinessSalaryCap(null), DEFAULT_BUSINESS_SALARY_CAP);
});

const categories: Category[] = [
  { id: "inkomsten-onderneming", name: "Onderneming", parent: "Inkomen", kind: "inkomen" },
  { id: "onderneming-extra", name: "Onderneming extra", parent: "Inkomen", kind: "inkomen" },
  { id: "boodschappen", name: "Boodschappen", kind: "variabele_uitgave" },
];
const tx = (id: string, date: string, amount: number, categoryId: string, kind: Transaction["kind"] = "inkomen"): Transaction => ({
  id, date, accountId: "betaal", counterparty: "Vdmeer Consultancy", description: "Uitkering", amount, categoryId, kind,
});
const transactions: Transaction[] = [
  tx("o1", "2026-07-28", 5000, "inkomsten-onderneming"),
  tx("o2", "2026-08-28", 7000, "inkomsten-onderneming"),
  tx("o3", "2026-09-10", 4000, "inkomsten-onderneming"),
  tx("o4", "2026-09-28", 2500, "inkomsten-onderneming"),
  tx("b1", "2026-08-12", -400, "boodschappen", "variabele_uitgave"),
];

test("rapportage toont Onderneming als salaris en Onderneming extra als extra; totalen blijven gelijk", () => {
  const before = getPrivateExpenseReport(transactions, categories, "2026-08", 3, "month", { businessSalaryCap: 1e9 });
  const report = getPrivateExpenseReport(transactions, categories, "2026-08", 3, "month");
  const income = report.sections.find((section) => section.id === "income");
  const other = report.sections.find((section) => section.id === "incomingAdjustments");
  assert.deepEqual(income?.rows.map((row) => [row.label, row.amount]), [["Onderneming", 5500]]);
  assert.deepEqual(other?.rows.map((row) => [row.label, row.amount]), [["Onderneming extra", 1500]]);
  assert.equal(report.totals.income + report.totals.incomingAdjustments, before.totals.income + before.totals.incomingAdjustments);
  assert.equal(report.totals.spendableNet, before.totals.spendableNet);
});

test("kwartaal en jaar zijn de som van de maanden, niet het plafond over de hele periode", () => {
  const quarter = getPrivateExpenseReport(transactions, categories, "2026-Q3", 3, "quarter");
  // Jul 5.000 + Aug 5.500 + Sep 5.500 salary; Aug 1.500 + Sep 1.000 extra.
  assert.equal(quarter.sections.find((section) => section.id === "income")?.total, 16000);
  assert.equal(quarter.sections.find((section) => section.id === "incomingAdjustments")?.total, 2500);
  const lowerCap = getPrivateExpenseReport(transactions, categories, "2026", 3, "year", { businessSalaryCap: 5000 });
  assert.equal(lowerCap.sections.find((section) => section.id === "income")?.total, 15000);
  assert.equal(lowerCap.sections.find((section) => section.id === "incomingAdjustments")?.total, 3500);
});

test("rapport-CSV gebruikt dezelfde split en het ingestelde plafond", () => {
  const csv = toReportCsv({ accounts: [], categories, transactions }, "2026-08", "month", 3, { businessSalaryCap: 6000 });
  assert.match(csv, /"Inkomen";"Onderneming";6000/);
  assert.match(csv, /"Andere bijschrijvingen";"Onderneming extra";1000/);
});

test("de split vervangt alleen de ondernemingsboekingen en houdt de som per maand gelijk", () => {
  const withRefund = [...transactions, tx("r1", "2026-09-29", -8000, "inkomsten-onderneming")];
  const split = applyBusinessIncomeSplit(withRefund, 5500);
  const sum = (rows: Transaction[], month: string) => rows.filter((row) => row.date.startsWith(month)).reduce((total, row) => total + row.amount, 0);
  for (const month of ["2026-07", "2026-08", "2026-09"]) assert.equal(sum(split, month), sum(withRefund, month));
  assert.ok(split.some((row) => row.id === "b1"));
  assert.deepEqual(split.filter((row) => row.date.startsWith("2026-09")).map((row) => [row.categoryId, row.amount]), [["inkomsten-onderneming", -1500]]);
});

test("Inzicht: categoriereeks splitst de onderneming per maand", () => {
  const rows = splitBusinessCategorySeries(
    [
      { month: "2026-08", categoryId: "inkomsten-onderneming", label: "Onderneming", kind: "bijschrijving", amount: 7000 },
      { month: "2026-08", categoryId: "boodschappen", label: "Boodschappen", kind: "variabele_uitgave", amount: 400 },
    ],
    [business("2026-08-28", 7000)],
    5500,
  );
  assert.deepEqual(rows.map((row) => [row.label, row.kind, row.amount]), [
    ["Onderneming", "bijschrijving", 5500],
    ["Onderneming extra", "bijschrijving", 1500],
    ["Boodschappen", "variabele_uitgave", 400],
  ]);
});

test("prognose: structureel ondernemingsinkomen is per voorkomen maximaal het plafond", () => {
  const rows = ["2026-06-28", "2026-07-28", "2026-08-28", "2026-09-28"].map((date, index) => ({
    id: `v${index}`, label: "Vdmeer Consultancy", amount: "7000", booked_on: date, category_id: "inkomsten-onderneming",
  }));
  assert.equal(inferRecurringIncomes(rows, "2026-10-01")[0]?.amount, 5500);
  assert.equal(inferRecurringIncomes(rows, "2026-10-01", { businessSalaryCap: 6000 })[0]?.maximumAmount, 6000);
  // Other structural income is never capped.
  const salary = rows.map((row) => ({ ...row, label: "Werkgever", category_id: "salaris" }));
  assert.equal(inferRecurringIncomes(salary, "2026-10-01")[0]?.amount, 7000);
});
