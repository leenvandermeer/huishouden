import assert from "node:assert/strict";
import test from "node:test";
import { backupDataChecksum, BACKUP_CHECKSUM_ALGORITHM, checksumJson } from "../src/modules/finance/backup-integrity";
import { applyRestore, parseRestoreSections, prepareRestoreSnapshot, RESTORE_SECTIONS, restoreTablesForSections } from "../src/modules/finance/restore";

function legacySnapshotWithBudgets() {
  const data: Record<string, Array<Record<string, unknown>>> = {
    accounts: [{ id: "a", name: "Betaal", iban: "NL01TEST0000000001", bank: "Test", type: "betaalrekening", balance: "10.00", own_account: true }],
    account_balance_observations: [],
    categories: [{ id: "boodschappen", name: "Boodschappen", parent: null, kind: "variabele_uitgave", valid_from: "2026-01-01", valid_to: null }],
    imports: [],
    transactions: [],
    budgets: [{ id: "budget_1", month: "2026-09", category_id: "boodschappen", planned_amount: "400.00", actual_amount: "0", rollover: false }],
    annual_budgets: [{ id: "abud_1", year: 2026, category_id: "boodschappen", planned_amount: "1200.00" }],
    hidden_budget_items: [{ month: "2026-08", category_id: "boodschappen" }],
    pots: [],
    fixed_expenses: [],
    recurring_incomes: [],
    planned_cash_events: [],
    forecast_event_skips: [],
    report_signal_statuses: [],
    ignored_suggestions: [],
    categorization_rules: [],
    audit_log: [],
  };
  return {
    manifest: {
      application: "vdmeer-huishouden",
      schemaVersion: "1",
      exportedAt: "2026-10-01T10:00:00.000Z",
      checksumAlgorithm: BACKUP_CHECKSUM_ALGORITHM,
      checksum: backupDataChecksum(data),
      tables: Object.fromEntries(Object.entries(data).map(([table, rows]) => [table, { rows: rows.length, checksum: checksumJson(rows) }])),
    },
    data,
  };
}

test("een oude back-up met budgetdata en geldige checksum valideert en herstelt zonder budgetten", async () => {
  const snapshot = prepareRestoreSnapshot(JSON.stringify(legacySnapshotWithBudgets()));
  const tables = restoreTablesForSections(["all"]);
  assert.ok(tables.includes("categories"));
  assert.ok(!tables.some((table) => String(table).includes("budget")));

  const statements: string[] = [];
  const client = { query: async (text: string) => { statements.push(text); return { rows: [] }; } };
  await applyRestore(client as never, snapshot, tables);

  const inserts = statements.filter((statement) => statement.startsWith("insert into"));
  assert.ok(inserts.some((statement) => statement.startsWith("insert into categories")));
  assert.ok(!inserts.some((statement) => /budget/.test(statement)));
  // Legacy budget rows reference categories and are cleared before categories are replaced.
  assert.ok(statements.indexOf("delete from budgets") < statements.indexOf("delete from categories"));
});

test("een gewijzigde oude back-up wordt nog steeds geweigerd", () => {
  const snapshot = legacySnapshotWithBudgets();
  snapshot.data.budgets[0]!.planned_amount = "999.00";
  assert.throws(() => prepareRestoreSnapshot(JSON.stringify(snapshot)), /Checksum/);
});

test("het herstelonderdeel budgetten bestaat niet meer en wordt netjes geweigerd", () => {
  assert.equal("budgets" in RESTORE_SECTIONS, false);
  assert.throws(() => parseRestoreSections(["budgets"]), /niet \(meer\) worden hersteld/);
  assert.deepEqual(parseRestoreSections(["budgets", "planning"]), ["planning"]);
  assert.deepEqual(parseRestoreSections([]), ["all"]);
});
