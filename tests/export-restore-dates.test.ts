import assert from "node:assert/strict";
import test from "node:test";
import { types as pgTypes } from "pg";

import { backupDataChecksum, BACKUP_CHECKSUM_ALGORITHM, checksumJson } from "../src/modules/finance/backup-integrity";
import { exportTypeParsers, normalizeRow, PG_DATE_OID } from "../src/modules/finance/export";
import { applyRestore, normalizeRestoreDate, prepareRestoreSnapshot } from "../src/modules/finance/restore";

// Node applies TZ changes at runtime; every Date below is created after this line.
process.env.TZ = "Europe/Amsterdam";

const parseDateForExport = exportTypeParsers.getTypeParser(PG_DATE_OID, "text") as (value: string) => unknown;
const parseDateGlobally = pgTypes.getTypeParser(PG_DATE_OID, "text") as (value: string) => unknown;
const parseTimestamptz = exportTypeParsers.getTypeParser(1184, "text") as (value: string) => unknown;

function snapshotWith(data: Record<string, Array<Record<string, unknown>>>) {
  const full: Record<string, Array<Record<string, unknown>>> = {
    accounts: [], account_balance_observations: [], categories: [], imports: [], transactions: [], pots: [], fixed_expenses: [],
    recurring_incomes: [], planned_cash_events: [], forecast_event_skips: [], report_signal_statuses: [], ignored_suggestions: [],
    categorization_rules: [], audit_log: [], ...data,
  };
  return {
    manifest: {
      application: "vdmeer-huishouden", schemaVersion: "1", exportedAt: "2026-11-01T10:00:00.000Z",
      checksumAlgorithm: BACKUP_CHECKSUM_ALGORITHM, checksum: backupDataChecksum(full),
      tables: Object.fromEntries(Object.entries(full).map(([table, rows]) => [table, { rows: rows.length, checksum: checksumJson(rows) }])),
    },
    data: full,
  };
}

async function restoredValues(snapshot: ReturnType<typeof snapshotWith>, table: string) {
  const inserts: Array<{ text: string; values: unknown[] }> = [];
  const client = { query: async (text: string, values: unknown[] = []) => { inserts.push({ text, values }); return { rows: [] }; } };
  await applyRestore(client as never, prepareRestoreSnapshot(JSON.stringify(snapshot)), [table as never]);
  return inserts.filter((entry) => entry.text.startsWith(`insert into ${table} `));
}

test("de server draait in deze test in Europe/Amsterdam (de oude export schoof daar een dag)", () => {
  const legacy = normalizeRow({ booked_at: parseDateGlobally("2026-03-15") });
  assert.equal(legacy.booked_at, "2026-03-14T23:00:00.000Z");
});

test("export schrijft date-kolommen als YYYY-MM-DD en timestamps als ISO", () => {
  const row = normalizeRow({
    booked_at: parseDateForExport("2026-03-15"),
    next_due_on: parseDateForExport("2026-12-31"),
    created_at: parseTimestamptz("2026-03-15 10:00:00+01"),
  });
  assert.equal(row.booked_at, "2026-03-15");
  assert.equal(row.next_due_on, "2026-12-31");
  assert.equal(row.created_at, "2026-03-15T09:00:00.000Z");
});

test("export en daarna restore geven dezelfde datums in Europe/Amsterdam", async () => {
  const dates = ["2026-01-01", "2026-03-29", "2026-03-30", "2026-10-25", "2026-12-31"];
  const exported = dates.map((date, index) => normalizeRow({ id: `t${index}`, account_id: "a", booked_at: parseDateForExport(date), counter_account: null, amount: "-1.00", one_off_override: null }));
  const inserts = await restoredValues(snapshotWith({ transactions: exported }), "transactions");
  const bookedAtIndex = 3; // id, account_id, import_id, booked_at
  assert.deepEqual(inserts.map((entry) => entry.values[bookedAtIndex]), dates);
});

test("een oude back-up met ISO-tijdstempels herstelt dezelfde kalenderdatum en blijft geldig", async () => {
  const dates = ["2026-01-01", "2026-03-29", "2026-07-15", "2026-10-25", "2026-12-31"];
  const legacyRows = dates.map((date, index) => normalizeRow({ id: `f${index}`, supplier: "Energie", amount: "100.00", frequency: "maandelijks", next_due_on: parseDateGlobally(date), valid_from: parseDateGlobally("2026-01-01"), valid_to: null }));
  assert.ok(String(legacyRows[0]!.next_due_on).endsWith("T23:00:00.000Z"));
  const snapshot = snapshotWith({ fixed_expenses: legacyRows });
  const inserts = await restoredValues(snapshot, "fixed_expenses");
  const columns = ["id", "supplier", "category_id", "amount", "previous_amount", "frequency", "next_due_on", "valid_from", "valid_to", "created_at"];
  assert.deepEqual(inserts.map((entry) => entry.values[columns.indexOf("next_due_on")]), dates);
  assert.ok(inserts.every((entry) => entry.values[columns.indexOf("valid_from")] === "2026-01-01"));
  assert.ok(inserts.every((entry) => entry.values[columns.indexOf("valid_to")] === null));
  // The checksum still covers the untouched legacy strings.
  assert.equal(snapshot.manifest.tables.fixed_expenses.checksum, checksumJson(legacyRows));
});

test("normalizeRestoreDate werkt ook voor back-ups van een UTC-server en laat andere waarden ongemoeid", () => {
  assert.equal(normalizeRestoreDate("2026-03-15T00:00:00.000Z"), "2026-03-15");
  assert.equal(normalizeRestoreDate("2026-03-14T22:00:00.000Z"), "2026-03-15");
  assert.equal(normalizeRestoreDate("2026-03-15T05:00:00.000Z"), "2026-03-15");
  assert.equal(normalizeRestoreDate("2026-03-15"), "2026-03-15");
  assert.equal(normalizeRestoreDate(null), null);
  assert.equal(normalizeRestoreDate("geen datum"), "geen datum");
});
