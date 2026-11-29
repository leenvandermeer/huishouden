import assert from "node:assert/strict";
import test from "node:test";
import { isManualCategorization, MANUAL_CATEGORY_MARKERS, notManuallyCategorizedSql, orphanedTransferReset, ruleMayOverwrite } from "../src/modules/finance/category-protection";

const rule = { kind: "variabele_uitgave" };

test("een handmatig gecorrigeerde transactie blijft staan bij het toepassen van regels", () => {
  assert.equal(ruleMayOverwrite({ amount: -25, kind: "variabele_uitgave", ruleApplied: "Handmatig gecorrigeerd" }, rule), false);
  assert.equal(ruleMayOverwrite({ amount: -25, kind: "variabele_uitgave", ruleApplied: "Bulk gecorrigeerd" }, rule), false);
});

test("een niet-handmatige transactie wordt wel door een regel bijgewerkt", () => {
  assert.equal(ruleMayOverwrite({ amount: -25, kind: "variabele_uitgave", ruleApplied: "Regel: Albert Heijn" }, rule), true);
  assert.equal(ruleMayOverwrite({ amount: -25, kind: "variabele_uitgave", ruleApplied: "Historische match: tegenpartij" }, rule), true);
  assert.equal(ruleMayOverwrite({ amount: -25, kind: "variabele_uitgave", ruleApplied: null }, rule), true);
});

test("regels raken geen interne overboekingen en respecteren de richting", () => {
  assert.equal(ruleMayOverwrite({ amount: -25, kind: "interne_overboeking" }, rule), false);
  assert.equal(ruleMayOverwrite({ amount: -25, kind: "variabele_uitgave", internalTransferGroup: "int_1" }, rule), false);
  assert.equal(ruleMayOverwrite({ amount: 25, kind: "variabele_uitgave" }, rule), false);
  assert.equal(ruleMayOverwrite({ amount: 25, kind: "inkomen" }, { kind: "inkomen" }), true);
});

test("het SQL-predicaat sluit precies de handmatige markeringen uit", () => {
  const sql = notManuallyCategorizedSql("t");
  assert.equal(sql, "(t.rule_applied is null or t.rule_applied not in ('Handmatig gecorrigeerd', 'Bulk gecorrigeerd'))");
  assert.equal(notManuallyCategorizedSql(), "(rule_applied is null or rule_applied not in ('Handmatig gecorrigeerd', 'Bulk gecorrigeerd'))");
  assert.deepEqual([...MANUAL_CATEGORY_MARKERS], ["Handmatig gecorrigeerd", "Bulk gecorrigeerd"]);
  assert.equal(isManualCategorization("Vaste last: Eneco"), false);
});

test("een handmatige rij in een verweesde interne groep houdt zijn categorie; een niet-handmatige wordt gereset", () => {
  const manual = orphanedTransferReset({ amount: -50, categoryId: "sparen", kind: "reservering", ruleApplied: "Handmatig gecorrigeerd", internalTransferGroup: "int_1" });
  assert.deepEqual(manual, { amount: -50, categoryId: "sparen", kind: "reservering", ruleApplied: "Handmatig gecorrigeerd", internalTransferGroup: null });
  const automatic = orphanedTransferReset({ amount: 75, categoryId: "potje-opname", kind: "interne_overboeking", ruleApplied: "Uit spaarrekening", internalTransferGroup: "int_1" });
  assert.deepEqual(automatic, { amount: 75, categoryId: null, kind: "inkomen", ruleApplied: null, internalTransferGroup: null });
});
