import assert from "node:assert/strict";
import test from "node:test";
import { STRUCTURAL_INCOME_CATEGORY_IDS } from "../src/modules/finance/financial-contract";
import { inferRecurringIncomes } from "../src/modules/finance/repository";
import {
  amountWithinRuleRange,
  formatRuleAmountRange,
  parseRuleAmount,
  RULE_APPLICATION_ORDER_SQL,
  ruleAmountRangeIdSuffix,
  ruleAmountRangeSql,
  sortRulesForApplication,
  winningRuleCategory,
} from "../src/modules/finance/rule-amount-range";

const salaryRange = { minAmount: 4000, maxAmount: 5500 };

test("bedraggrens is inclusief en geldt voor de absolute waarde", () => {
  assert.equal(amountWithinRuleRange(4000, salaryRange), true);
  assert.equal(amountWithinRuleRange(5500, salaryRange), true);
  assert.equal(amountWithinRuleRange(3999.99, salaryRange), false);
  assert.equal(amountWithinRuleRange(5500.01, salaryRange), false);
  assert.equal(amountWithinRuleRange(-4500, salaryRange), true);
  assert.equal(amountWithinRuleRange(-6000, salaryRange), false);
  assert.equal(amountWithinRuleRange(12, {}), true);
  assert.equal(amountWithinRuleRange(12, { minAmount: 10 }), true);
  assert.equal(amountWithinRuleRange(12, { maxAmount: 10 }), false);
});

test("de SQL toetst abs(amount) inclusief en laat een lege grens open", () => {
  const sql = ruleAmountRangeSql("amount", "$6", "$7");
  assert.match(sql, /abs\(amount\) >= \(\$6\)::numeric/);
  assert.match(sql, /abs\(amount\) <= \(\$7\)::numeric/);
  assert.match(sql, /\(\$6\)::numeric is null/);
});

const vdmeerRules = [
  { id: "rule_salary", pattern: "Vdmeer Consultancy", categoryId: "inkomsten-onderneming", ...salaryRange, createdAt: "2026-11-29T10:00:00Z" },
  { id: "rule_extra", pattern: "Vdmeer Consultancy", categoryId: "onderneming-extra", createdAt: "2026-11-29T10:00:00Z" },
  { id: "rule_short", pattern: "Vdmeer", categoryId: "overig-inkomen", createdAt: "2025-01-01T00:00:00Z" },
];

test("een regel met bedraggrens wordt als laatste toegepast en wint", () => {
  assert.deepEqual(sortRulesForApplication(vdmeerRules).map((rule) => rule.id), ["rule_short", "rule_extra", "rule_salary"]);
  assert.match(RULE_APPLICATION_ORDER_SQL, /^\(min_amount is not null or max_amount is not null\), length\(pattern\)/);
  assert.equal(winningRuleCategory(5000, vdmeerRules), "inkomsten-onderneming");
  assert.equal(winningRuleCategory(4000, vdmeerRules), "inkomsten-onderneming");
  assert.equal(winningRuleCategory(5500, vdmeerRules), "inkomsten-onderneming");
  assert.equal(winningRuleCategory(3000, vdmeerRules), "onderneming-extra");
  assert.equal(winningRuleCategory(8000, vdmeerRules), "onderneming-extra");
});

test("regel-id met grens botst niet met dezelfde regel zonder grens", () => {
  assert.equal(ruleAmountRangeIdSuffix(salaryRange), "|4000-5500");
  assert.equal(ruleAmountRangeIdSuffix({}), "");
  assert.equal(ruleAmountRangeIdSuffix({ minAmount: 100 }), "|100-");
});

test("bedragen uit het formulier en weergave van de grens", () => {
  assert.equal(parseRuleAmount(""), undefined);
  assert.equal(parseRuleAmount("4.000"), 4000);
  assert.equal(parseRuleAmount("4000,50"), 4000.5);
  assert.equal(parseRuleAmount("€ 5500"), 5500);
  assert.throws(() => parseRuleAmount("-5"));
  assert.equal(formatRuleAmountRange(salaryRange).replace(/\s/g, " "), "€ 4.000 – € 5.500");
  assert.equal(formatRuleAmountRange({}), "");
  assert.equal(formatRuleAmountRange({ minAmount: 3000, maxAmount: 5500.5 }).replace(/\s/g, " "), "€ 3.000 – € 5.500,50");
});

test("onderneming-extra telt nooit als structureel inkomen", () => {
  assert.ok(!(STRUCTURAL_INCOME_CATEGORY_IDS as readonly string[]).includes("onderneming-extra"));
  const rows = ["2026-06-25", "2026-07-25", "2026-08-25", "2026-09-25"].flatMap((date, index) => [
    { id: `s${index}`, label: "Vdmeer Consultancy", amount: "5000", booked_on: date, category_id: "inkomsten-onderneming" },
    { id: `x${index}`, label: "Vdmeer Consultancy extra", amount: "2500", booked_on: date, category_id: "onderneming-extra" },
  ]);
  const result = inferRecurringIncomes(rows, "2026-10-01");
  assert.deepEqual(result.map((income) => income.label), ["Vdmeer Consultancy"]);
  assert.ok(result.every((income) => !income.sourceTransactionIds.some((id) => id.startsWith("x"))));
  assert.equal(result[0]?.amount, 5000);
});
