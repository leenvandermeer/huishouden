/**
 * Handmatige keuze wint van regels. A category chosen by hand (single or bulk
 * correction) is never overwritten by a categorisation rule or a historical
 * match: not on import, not when rules are re-applied, not when a new rule is
 * saved. Only a new manual correction changes it again.
 */
export const MANUAL_CATEGORY_MARKERS = ["Handmatig gecorrigeerd", "Bulk gecorrigeerd"] as const;

export function isManualCategorization(ruleApplied?: string | null) {
  return Boolean(ruleApplied && (MANUAL_CATEGORY_MARKERS as readonly string[]).includes(ruleApplied));
}

/** SQL predicate: the transaction's category may be changed by a rule (not manually chosen). */
export function notManuallyCategorizedSql(alias?: string) {
  const column = alias ? `${alias}.rule_applied` : "rule_applied";
  return `(${column} is null or ${column} not in (${MANUAL_CATEGORY_MARKERS.map((marker) => `'${marker}'`).join(", ")}))`;
}

/** Same decision as the rule-application SQL, for tests and explanations. */
export function ruleMayOverwrite(
  transaction: { amount: number; kind: string; internalTransferGroup?: string | null; ruleApplied?: string | null },
  rule: { kind: string },
) {
  if (transaction.kind === "interne_overboeking" || transaction.internalTransferGroup) return false;
  if (isManualCategorization(transaction.ruleApplied)) return false;
  return rule.kind === "inkomen" ? transaction.amount > 0 : transaction.amount < 0;
}

/**
 * Reset of a member of an orphaned internal-transfer group (count ≠ 2 or sum ≠ 0).
 * Mirrors the SQL in resetOrphanedInternalTransfers: the group link is always
 * removed; a manually categorised row keeps category, kind and origin.
 */
export function orphanedTransferReset<T extends { amount: number; categoryId?: string | null; kind: string; ruleApplied?: string | null; internalTransferGroup?: string | null }>(transaction: T): T {
  if (isManualCategorization(transaction.ruleApplied)) return { ...transaction, internalTransferGroup: null };
  return { ...transaction, categoryId: null, kind: transaction.amount > 0 ? "inkomen" : "variabele_uitgave", ruleApplied: null, internalTransferGroup: null };
}
