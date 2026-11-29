import assert from "node:assert/strict";
import test from "node:test";
import { parseBankCsv } from "../src/modules/finance/bank-import";

const IBAN = "NL00 DNIB 0000 0099 99";

function nibcCsv(rows: Array<[string, string, string, string]>) {
  return Buffer.from([
    `Nr v/d rekening :;${IBAN};`,
    "Nr v/d verrichting;Boekhdk. datum;Beschrijving;Bedrag v/d verrichting;Munt;Valutadatum;Rekening tegenpartij;Naam v/d tegenpartij :;Mededeling 1 :;Mededeling 2 :;Ref. v/d verrichting",
    ...rows.map(([nr, date, description, amount]) => `${nr};${date};${description};${amount};EUR;${date};NL00 TEST 0000 0000 01;Testpersoon;${description}; ;TEST-${nr}`),
  ].join("\n"));
}

const fullExport = nibcCsv([
  ["0000001", "15-01-2026", "Inkomende overboeking", "1.000,00"],
  ["0000002", "15-02-2026", "Inkomende overboeking", "500,00"],
  ["0000003", "15-03-2026", "Uitgaande overboeking", "-200,00"],
]);
// Partial export (February–April): overlaps February and March, adds April.
const partialExport = nibcCsv([
  ["0000002", "15-02-2026", "Inkomende overboeking", "500,00"],
  ["0000003", "15-03-2026", "Uitgaande overboeking", "-200,00"],
  ["0000004", "15-04-2026", "Renteuitkering", "12,34"],
]);

test("een NIBC-bestand zonder saldokolom markeert het saldo als afgeleid", () => {
  const parsed = parseBankCsv(partialExport, { filename: "partial.csv" });
  assert.equal(parsed?.accounts[0].balanceInferred, true);
  // The parser alone only knows this file; the repository recomputes from all transactions.
  assert.equal(parsed?.accounts[0].balance, 312.34);
});

// Needs a migrated, disposable database: TEST_DATABASE_URL=postgres://…/huishouden_import_test
const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const dbTest = testDatabaseUrl && /test/.test(new URL(testDatabaseUrl).pathname) ? test : test.skip;

dbTest("volledige en daarna gedeeltelijke NIBC-export: saldo blijft opening + alle transacties", async () => {
  process.env.DATABASE_URL = testDatabaseUrl;
  const { importBankDataset } = await import("../src/modules/finance/repository");
  const { getPool, query } = await import("../src/server/db/pool");
  const iban = IBAN;
  const cleanup = async () => {
    const accounts = await query<{ id: string }>("select account_id as id from account_aliases where alias = $1 union select id from accounts where iban = $2", [iban.replaceAll(" ", "").toUpperCase(), iban]);
    const ids = accounts.rows.map((row) => row.id);
    await query("delete from transactions where account_id = any($1::text[])", [ids]);
    await query("delete from account_balance_observations where account_id = any($1::text[])", [ids]);
    await query("delete from account_aliases where account_id = any($1::text[])", [ids]);
    await query("delete from accounts where id = any($1::text[])", [ids]);
    await query("delete from imports where filename like 'nibc-test-%'");
  };
  try {
    await cleanup();
    await importBankDataset(parseBankCsv(fullExport, { filename: "nibc-test-full.csv" })!);
    const accountId = (await query<{ id: string }>("select id from accounts where iban = $1", [iban])).rows[0].id;
    await query("update accounts set opening_balance = 50 where id = $1", [accountId]);

    await importBankDataset(parseBankCsv(partialExport, { filename: "nibc-test-partial.csv" })!);
    const account = (await query<{ balance: string; balance_date: string; balance_source: string }>(
      "select balance::text, to_char(balance_date, 'YYYY-MM-DD') as balance_date, balance_source from accounts where id = $1", [accountId],
    )).rows[0];
    // 50 opening + 1000 + 500 − 200 + 12,34; not the 312,34 of only the partial file.
    assert.equal(Number(account.balance), 1362.34);
    assert.equal(account.balance_date, "2026-04-15");
    assert.equal(account.balance_source, "import");
    const observation = (await query<{ balance: string }>("select balance::text from account_balance_observations where account_id = $1 and observed_on = '2026-04-15'", [accountId])).rows[0];
    assert.equal(Number(observation.balance), 1362.34);

    // A manual balance is never touched by an import without balance column.
    await query("update accounts set balance_source = 'manual', manual_balance = 999, balance = 999, balance_date = '2026-04-15', balance_checked_at = now() where id = $1", [accountId]);
    await importBankDataset(parseBankCsv(partialExport, { filename: "nibc-test-partial.csv" })!);
    assert.equal(Number((await query<{ balance: string }>("select balance::text from accounts where id = $1", [accountId])).rows[0].balance), 999);
  } finally {
    await cleanup();
    await getPool().end();
  }
});
