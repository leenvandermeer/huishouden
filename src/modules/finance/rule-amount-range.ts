/**
 * Bedraggrens op categorisatieregels.
 *
 * `min_amount` en `max_amount` zijn optioneel, gelden voor de absolute waarde van
 * het bedrag en zijn inclusief. Een regel met een grens matcht alleen als
 * |amount| binnen de grens valt.
 *
 * Volgorde bij toepassen: regels worden na elkaar toegepast en een latere regel
 * overschrijft een eerdere. Daarom komt de meest specifieke regel als laatste:
 * eerst alle regels zonder grens, daarna alle regels met een grens; binnen elke
 * groep korte patronen eerst, dan oudste eerst, dan id. Zo wint een regel met
 * bedraggrens altijd van een regel zonder grens op dezelfde tegenpartij.
 * Handmatig gekozen categorieën blijven altijd buiten schot.
 */

export interface RuleAmountRange {
  minAmount?: number | null;
  maxAmount?: number | null;
}

/** SQL `order by` for applying active rules (most specific last, so it wins). Columns of categorization_rules. */
export const RULE_APPLICATION_ORDER_SQL = "(min_amount is not null or max_amount is not null), length(pattern), created_at, id";

export function hasAmountRange(range: RuleAmountRange) {
  return range.minAmount != null || range.maxAmount != null;
}

/** Same decision as ruleAmountRangeSql: inclusive bounds on |amount|. */
export function amountWithinRuleRange(amount: number, range: RuleAmountRange) {
  const value = Math.abs(amount);
  if (range.minAmount != null && value < range.minAmount) return false;
  if (range.maxAmount != null && value > range.maxAmount) return false;
  return true;
}

/** SQL predicate: |amountExpr| lies within [minExpr, maxExpr]; a null bound is open. */
export function ruleAmountRangeSql(amountExpr: string, minExpr: string, maxExpr: string) {
  return `((${minExpr})::numeric is null or abs(${amountExpr}) >= (${minExpr})::numeric) and ((${maxExpr})::numeric is null or abs(${amountExpr}) <= (${maxExpr})::numeric)`;
}

/** Pure order used by applyActiveRules (mirrors RULE_APPLICATION_ORDER_SQL). */
export function sortRulesForApplication<T extends RuleAmountRange & { pattern: string; createdAt?: string; id: string }>(rules: T[]): T[] {
  return [...rules].sort(
    (a, b) =>
      Number(hasAmountRange(a)) - Number(hasAmountRange(b)) ||
      a.pattern.length - b.pattern.length ||
      (a.createdAt ?? "").localeCompare(b.createdAt ?? "") ||
      a.id.localeCompare(b.id),
  );
}

/** The category the last matching rule (in application order) assigns, or undefined. */
export function winningRuleCategory<T extends RuleAmountRange & { pattern: string; createdAt?: string; id: string; categoryId: string }>(
  amount: number,
  matchingRules: T[],
) {
  let category: string | undefined;
  for (const rule of sortRulesForApplication(matchingRules)) {
    if (amountWithinRuleRange(amount, rule)) category = rule.categoryId;
  }
  return category;
}

/** Suffix for the stable rule id, so a ranged rule never collides with the same rule without a range. */
export function ruleAmountRangeIdSuffix(range: RuleAmountRange) {
  if (!hasAmountRange(range)) return "";
  return `|${range.minAmount ?? ""}-${range.maxAmount ?? ""}`;
}

/** Parses an optional euro amount from a form ("4.000", "4000,50", ""); undefined when empty. Throws on nonsense. */
export function parseRuleAmount(value: FormDataEntryValue | null | undefined) {
  const text = String(value ?? "").trim().replace(/\s|€/g, "");
  if (!text) return undefined;
  const normalized = text.includes(",") ? text.replace(/\./g, "").replace(",", ".") : /^\d{1,3}(\.\d{3})+$/.test(text) ? text.replace(/\./g, "") : text;
  const amount = Number(normalized);
  if (!Number.isFinite(amount) || amount < 0) throw new Error("Bedraggrens moet een positief bedrag zijn.");
  return Math.round(amount * 100) / 100;
}

export function validateRuleAmountRange(range: RuleAmountRange) {
  if (range.minAmount != null && range.maxAmount != null && range.minAmount > range.maxAmount) {
    throw new Error("Bij de bedraggrens moet 'van' kleiner of gelijk zijn aan 'tot'.");
  }
}

const wholeEuro = new Intl.NumberFormat("nl-NL", { style: "currency", currency: "EUR", maximumFractionDigits: 0, minimumFractionDigits: 0 });
const centEuro = new Intl.NumberFormat("nl-NL", { style: "currency", currency: "EUR", maximumFractionDigits: 2, minimumFractionDigits: 2 });
/** Whole euros without decimals ("€ 4.000"), otherwise always two decimals ("€ 5.500,50", never "€ 5.500,5"). */
const euro = { format: (value: number) => (Number.isInteger(value) ? wholeEuro : centEuro).format(value) };

/** "€ 4.000 – € 5.500", "vanaf € 4.000", "tot € 5.500" or "" without a range. */
export function formatRuleAmountRange(range: RuleAmountRange) {
  if (range.minAmount != null && range.maxAmount != null) return `${euro.format(range.minAmount)} – ${euro.format(range.maxAmount)}`;
  if (range.minAmount != null) return `vanaf ${euro.format(range.minAmount)}`;
  if (range.maxAmount != null) return `tot ${euro.format(range.maxAmount)}`;
  return "";
}
