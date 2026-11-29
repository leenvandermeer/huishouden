import assert from "node:assert/strict";
import test from "node:test";
import { historicalMatchAllowed, isOwnCounterAccount, ownCounterAccountSql } from "../src/modules/finance/historical-match";

const own = ["NL00RABO0123456789", "NL11NIBC0000000545"];

test("geen historische match als de tegenrekening een eigen rekening is", () => {
  // Uitboeking van de NIBC-spaarrekening naar de eigen Rabo-rekening: geen "bankkosten" via historie.
  assert.equal(historicalMatchAllowed({ counterAccount: "NL00 RABO 0123 4567 89" }, own), false);
  assert.equal(historicalMatchAllowed({ counterAccount: "nl11nibc0000000545" }, own), false);
});

test("historische match blijft werken voor externe tegenrekeningen en zonder tegenrekening", () => {
  assert.equal(historicalMatchAllowed({ counterAccount: "NL22INGB0001234567" }, own), true);
  assert.equal(historicalMatchAllowed({ counterAccount: null }, own), true);
  assert.equal(historicalMatchAllowed({ counterAccount: "  " }, own), true);
  assert.equal(isOwnCounterAccount("", own), false);
});

test("de SQL toetst IBAN van eigen rekeningen én aliassen", () => {
  const sql = ownCounterAccountSql("t.counter_account");
  assert.match(sql, /from accounts own_account\s+where own_account\.own_account = true/);
  assert.match(sql, /from account_aliases own_alias/);
  assert.match(sql, /alias_account\.own_account = true/);
  assert.match(sql, /coalesce\(t\.counter_account, ''\)/);
  // No JS-escaped backslashes that would silently turn into a different regex.
  assert.doesNotMatch(sql, /\\/);
});
