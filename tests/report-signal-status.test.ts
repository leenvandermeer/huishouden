import assert from "node:assert/strict";
import test from "node:test";
import { mergeActionSignalStatuses } from "../src/modules/finance/report-signal-status";
import { getActionSignals, type ActionSignal } from "../src/modules/finance/reporting";

const signals: ActionSignal[] = [
  { id: "uncategorized:geen", type: "uncategorized", title: "Categorie nog kiezen", detail: "1 transactie", amount: 25, count: 1, tone: "warning", href: "/transacties?mode=review", actionLabel: "Categorie kiezen" },
  { id: "fixed-changed:energie:energie", type: "fixed_expense_changed", title: "Vaste last hoger", detail: "Energie", amount: 50, count: 1, tone: "warning", href: "/vaste-lasten", actionLabel: "Vaste last bekijken" },
];

test("nieuwe rapportagesignalen starten open en bewaren een gekozen status", () => {
  const merged = mergeActionSignalStatuses(signals, [{ signalId: "fixed-changed:energie:energie", status: "resolved", updatedAt: "2026-09-23T10:00:00Z" }]);
  assert.equal(merged[0]?.status, "open");
  assert.equal(merged[1]?.status, "resolved");
  assert.equal(merged[1]?.updatedAt, "2026-09-23T10:00:00Z");
});

test("ieder deterministisch signaal heeft een directe vervolgstap", () => {
  const generated = getActionSignals([
    { id: "t", date: "2026-09-10", accountId: "a", counterparty: "Nieuwe winkel", description: "Aankoop", amount: -75, kind: "variabele_uitgave" },
  ], [], "2026-09", "month");
  assert.ok(generated.length > 0);
  assert.ok(generated.every((signal) => signal.href.startsWith("/") && signal.actionLabel.length > 0));
  assert.equal(generated.find((signal) => signal.type === "uncategorized")?.href, "/transacties?mode=review&month=2026-09");
});

test("alleen transacties zonder categorie vragen om een categorie; Overig is afgehandeld", () => {
  const generated = getActionSignals([
    { id: "a", date: "2026-09-10", accountId: "a", counterparty: "Winkel", description: "", amount: -20, kind: "variabele_uitgave", categoryId: "overig" },
    { id: "b", date: "2026-09-11", accountId: "a", counterparty: "Winkel", description: "", amount: -30, kind: "variabele_uitgave" },
  ], [], "2026-09", "month");
  const uncategorized = generated.filter((signal) => signal.type === "uncategorized");
  assert.equal(uncategorized.length, 1);
  assert.equal(uncategorized[0]?.count, 1);
  assert.equal(uncategorized[0]?.amount, 30);
});
