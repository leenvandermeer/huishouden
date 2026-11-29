import assert from "node:assert/strict";
import test from "node:test";
import { suggestFixedExpenseAmount } from "../src/modules/finance/fixed-expense-amount";

const suggest = (current: number, amounts: number[]) =>
  suggestFixedExpenseAmount({
    fixedExpenseId: "fixed_1",
    current,
    debits: amounts.map((amount, index) => ({ date: `2026-${String(11 - index).padStart(2, "0")}-04`, amount: -amount })),
  });

test("twee nieuwe afschrijvingen van € 220 bij ingesteld € 212,40 geven een voorstel met bewijs", () => {
  const suggestion = suggest(212.4, [220, 220, 212.4]);
  assert.deepEqual(suggestion, {
    fixedExpenseId: "fixed_1",
    current: 212.4,
    suggested: 220,
    evidence: [{ date: "2026-11-04", amount: 220 }, { date: "2026-10-04", amount: 220 }, { date: "2026-09-04", amount: 212.4 }],
  });
});

test("de mediaan van de laatste twee afschrijvingen beslist, ouder bewijs niet", () => {
  // Latest two: 230 and 210 → median 220; the third (100) is only evidence.
  assert.equal(suggest(200, [230, 210, 100])?.suggested, 220);
  // Unsorted input is sorted newest first.
  const unsorted = suggestFixedExpenseAmount({ fixedExpenseId: "f", current: 100, debits: [{ date: "2026-01-04", amount: -100 }, { date: "2026-03-04", amount: -120 }, { date: "2026-02-04", amount: -120 }] });
  assert.equal(unsorted?.suggested, 120);
  assert.equal(unsorted?.evidence[0].date, "2026-03-04");
});

test("het verschil moet groter zijn dan 3% én groter dan € 2", () => {
  // 3% of 1000 = 30: a €25 difference is above €2 but not above 3%.
  assert.equal(suggest(1000, [1025, 1025]), undefined);
  assert.equal(suggest(1000, [1030, 1030]), undefined);
  assert.equal(suggest(1000, [1030.01, 1030.01])?.suggested, 1030.01);
  // 20% of €10 = €2: above 3% but not above €2.
  assert.equal(suggest(10, [12, 12]), undefined);
  assert.equal(suggest(10, [12.01, 12.01])?.suggested, 12.01);
  // Decreases count too.
  assert.equal(suggest(64.5, [59.5, 59.5])?.suggested, 59.5);
});

test("minder dan twee afschrijvingen of een gelijk bedrag geven geen voorstel", () => {
  assert.equal(suggest(212.4, []), undefined);
  assert.equal(suggest(212.4, [260]), undefined);
  assert.equal(suggest(212.4, [212.4, 212.4, 212.4]), undefined);
});

test("alleen-lezengebruikers kunnen een voorstel niet toepassen: de action vraagt eerst een muteerbare gebruiker", async () => {
  const { readFile } = await import("node:fs/promises");
  const source = await readFile(new URL("../src/modules/finance/actions.ts", import.meta.url), "utf8");
  const start = source.indexOf("export async function applyFixedExpenseAmountSuggestion(");
  assert.ok(start > 0);
  const body = source.slice(start, source.indexOf("\n}\n", start));
  assert.ok(body.indexOf("await requireMutableUser()") > 0);
  assert.ok(body.indexOf("await requireMutableUser()") < body.indexOf("applyFixedExpenseAmountSuggestionRecord("));
  assert.match(body, /writeAuditLog\(/);
});
