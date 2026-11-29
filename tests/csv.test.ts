import assert from "node:assert/strict";
import test from "node:test";
import { encodeExcelCsv, protectExcelFormula } from "../src/lib/csv";
import { toReportCsv } from "../src/modules/finance/report-export";
import type { FinanceDataset } from "../src/modules/finance/bank-import";
import { parseReportSlug, reportDestinations } from "../src/lib/report-destinations";
import { FINANCIAL_CONTRACT_VERSION } from "../src/modules/finance/financial-contract";
import { CSV_PRODUCT_VERSION, toFilteredTransactionsCsv, toForwardCsv, toTodayCalculationCsv } from "../src/modules/finance/csv-product-contract";
import type { DashboardCashflowForecast } from "../src/modules/finance/repository";
import { parseTransactionFilters, transactionFiltersToParams } from "../src/modules/finance/transaction-query";

test("CSV voorkomt dat Excel geïmporteerde tekst als formule uitvoert", () => {
  for (const value of ["=2+2", "+cmd", "-10+20", "@SUM(A1:A2)", "  =2+2", "\t=2+2"]) {
    assert.equal(protectExcelFormula(value), `'${value}`);
  }
  assert.equal(protectExcelFormula("Normale tekst"), "Normale tekst");
  assert.match(encodeExcelCsv([["=2+2"]]), /"'=2\+2"/);
});

test("CSV houdt gehele aantallen geheel en bedragen rekenbaar voor Nederlandse Excel", () => {
  const csv = encodeExcelCsv([["Aantal", "Bedrag"], [3, 12.5]]);
  assert.match(csv, /3;12,5/);
  assert.doesNotMatch(csv, /3,00/);
});

test("rapportexport gebruikt de gekozen periode en beveiligt categorienamen", () => {
  const dataset: FinanceDataset = {
    accounts: [],
    categories: [{ id: "gevaarlijk", name: "=SOM(A1:A2)", kind: "variabele_uitgave" }],
    transactions: [
      { id: "jan", date: "2026-01-10", accountId: "rekening", counterparty: "Winkel", description: "Januari", amount: -10, categoryId: "gevaarlijk", kind: "variabele_uitgave" },
      { id: "feb", date: "2026-02-10", accountId: "rekening", counterparty: "Winkel", description: "Februari", amount: -20, categoryId: "gevaarlijk", kind: "variabele_uitgave" },
    ],
  };
  const csv = toReportCsv(dataset, "2026-01", "month");
  assert.match(csv, /"januari 2026"/i);
  assert.match(csv, new RegExp(`"Rekencontract";"${FINANCIAL_CONTRACT_VERSION.replaceAll(".", "\\.")}"`));
  assert.match(csv, new RegExp(`"CSV-productcontract";"${CSV_PRODUCT_VERSION.replaceAll(".", "\\.")}"`));
  assert.match(csv, /"'=SOM\(A1:A2\)";10/);
  assert.doesNotMatch(csv, /;20(?:;|\r)/);
});

test("gefilterde transactie-export bewaart filters, sortering en bronvelden", () => {
  const filters = parseTransactionFilters({ month: "2026-09", kind: "uitgaven", pattern: "afwijking", sortBy: "amount", sortDirection: "asc", mode: "review" });
  const csv = toFilteredTransactionsCsv({
    filters,
    exportedAt: "2026-09-21T12:00:00.000Z",
    asOf: "2026-09-21",
    accounts: [{ id: "a", name: "Betaalrekening", iban: "NL01TEST0000000001", bank: "Test", type: "betaalrekening", balance: 10, ownAccount: true, excluded_from_import: false, lastImportAt: "2026-09-21" }],
    categories: [{ id: "eten", name: "Eten", kind: "variabele_uitgave" }],
    transactions: [{ id: "t", date: "2026-09-20", accountId: "a", accountName: "Betaalrekening", counterparty: "=Onveilig", description: "+formule", amount: -12.34, categoryId: "eten", kind: "variabele_uitgave", recurrencePattern: "afwijking", recurrenceConfidence: "high", recurrenceEvidenceCount: 6 }],
  });
  assert.match(csv, /"# csv_product_version";"1.1"/);
  assert.match(csv, /sortBy/);
  assert.match(csv, /"'\=Onveilig"/);
  assert.match(csv, /-12,34/);
  assert.match(csv, /"transaction:t"/);
  assert.equal(transactionFiltersToParams(filters).get("mode"), "review");
  assert.equal(transactionFiltersToParams(filters).get("sortBy"), "amount");
});

test("Vandaag-CSV reconcileert exact met veilig te besteden; het saldo is alleen informatie", () => {
  const forecast: DashboardCashflowForecast = {
    calculationVersion: "3.2.0",
    seasonalAdjustments: [],
    asOf: "2026-09-21",
    horizon: { date: "2026-10-24", reason: "income_cycle" },
    horizonDays: 33,
    state: "estimated",
    paymentBalance: 684.74,
    expectedIncome: 2000,
    scheduledExpenses: 1110.09,
    expectedVariableExpenses: 178,
    explicitReservations: 100,
    cycleSurplus: 611.91,
    liquidityLimit: 215.26,
    uncertaintyMargin: 5,
    availableToSpend: 391.65,
    shortfall: false,
    limitedBy: "low_point",
    lowPoint: { date: "2026-09-27", balance: 396.65 },
    dailyVariableRate: 5.39,
    dailyAmount: 11.87,
    incomeSources: [],
    timeline: [],
    days: [],
  };

  const csv = toTodayCalculationCsv(forecast, "2026-09-21T12:00:00.000Z");
  assert.match(csv, /"Veilig te besteden";391,65/);
  assert.match(csv, /"spending_history"/);
  assert.doesNotMatch(csv, /budget/);
  assert.match(csv, /"Over van je inkomen";611,91/);
  assert.match(csv, /"Beperkt door laagste saldo op 2026-09-27";-215,26/);
  assert.match(csv, /"info";"2026-09-21";"Op je betaalrekeningen \(buffer, telt niet mee\)";684,74/);
  assert.match(csv, /"# calculation_contract";"3\.2\.0"/);
  // Only addition and deduction rows add up to the result; the balance is not one of them.
  const amount = (line: string) => Number(line.split(";")[3].replaceAll('"', "").replace(",", "."));
  const lines = csv.split(/\r?\n/);
  const bridge = lines.filter((line) => line.startsWith('"addition";') || line.startsWith('"deduction";'));
  const result = lines.find((line) => line.startsWith('"result";'))!;
  assert.equal(Math.round(bridge.reduce((sum, line) => sum + amount(line), 0) * 100) / 100, amount(result));
  assert.equal(amount(result), forecast.availableToSpend);
});

test("Vooruit-CSV sorteert uitgaven vóór inkomen op dezelfde dag", () => {
  const csv = toForwardCsv([
    { date: "2026-09-24", label: "Salaris", amount: 3000, direction: "inkomen", frequency: "maandelijks", status: "Zelf ingevuld", confidence: "high", estimated: false, source: "income:i" },
    { date: "2026-09-24", label: "Huur", amount: -1000, direction: "uitgave", frequency: "maandelijks", status: "Zelf ingevuld", confidence: "high", estimated: false, source: "expense:e" },
  ], "2026-09-21", "2026-09-21T12:00:00.000Z");
  assert.ok(csv.indexOf('"Huur"') < csv.indexOf('"Salaris"'));
});

test("rapportexport benoemt maand, kwartaal en jaar correct", () => {
  const dataset: FinanceDataset = { accounts: [], categories: [], transactions: [] };
  assert.match(toReportCsv(dataset, "2026-01", "month"), /"Huishouden maandrapport"/);
  assert.match(toReportCsv(dataset, "2026-Q1", "quarter"), /"Huishouden kwartaalrapport"/);
  assert.match(toReportCsv(dataset, "2026", "year"), /"Huishouden jaarrapport"/);
});

test("alle rapportbestemmingen hebben een vaste, herlaadbare URL", () => {
  assert.deepEqual(reportDestinations.map(({ id }) => id), ["overview", "trends", "year", "month", "vermogen"]);
  for (const destination of reportDestinations.filter((item) => item.id !== "month" && item.id !== "vermogen")) {
    assert.match(destination.href, new RegExp(`rapport=${destination.slug}#${destination.slug}$`));
    assert.equal(parseReportSlug(destination.slug), destination.id);
  }
  assert.equal(parseReportSlug("onbekend"), "overview");
  assert.equal(parseReportSlug("verwachting"), "overview");
});
