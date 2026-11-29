/**
 * Onderneming-uitkering per kalendermaand (rekencontract, sectie "Onderneming-uitkering").
 *
 * De eigenaar keert zichzelf uit vanuit zijn onderneming, meestal als één bedrag per maand.
 * Per maand telt de eerste `cap` netto uit `inkomsten-onderneming` als salaris; alles daarboven
 * is extra onttrekking. Transacties die expliciet in `onderneming-extra` staan, tellen altijd als
 * extra en niet mee voor het plafond. Een grens per transactie werkt niet, want één overboeking
 * van € 7.000 is € 5.500 salaris plus € 1.500 extra.
 */

export const BUSINESS_INCOME_CATEGORY_ID = "inkomsten-onderneming";
export const BUSINESS_EXTRA_CATEGORY_ID = "onderneming-extra";
/** Standaardplafond voor het salaris uit de onderneming per kalendermaand. */
export const DEFAULT_BUSINESS_SALARY_CAP = 5500;
/** Instellingssleutel in app_settings. */
export const BUSINESS_SALARY_CAP_SETTING = "business_salary_cap";

export interface BusinessIncomeRow {
  /** YYYY-MM-DD */
  date: string;
  amount: number;
  categoryId?: string | null;
}

export interface BusinessIncomeMonth {
  /** YYYY-MM */
  month: string;
  /** min(max(netto, 0), cap) */
  salary: number;
  /** max(0, netto − cap) + expliciet extra */
  extra: number;
  /** Som van de transacties in onderneming-extra. */
  explicitExtra: number;
  /** Som van de terugstortingen (negatieve bedragen in inkomsten-onderneming), als positief bedrag. */
  returned: number;
  /** Netto inkomsten-onderneming (bijschrijvingen min terugstortingen), zonder expliciet extra. */
  net: number;
}

export function isBusinessIncomeCategory(categoryId?: string | null) {
  return categoryId === BUSINESS_INCOME_CATEGORY_ID || categoryId === BUSINESS_EXTRA_CATEGORY_ID;
}

/** A cap is a finite, non-negative amount; anything else falls back to the default. */
export function normalizeBusinessSalaryCap(value: unknown) {
  const parsed = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : Number.NaN;
  return Number.isFinite(parsed) && parsed >= 0 ? roundMoney(parsed) : DEFAULT_BUSINESS_SALARY_CAP;
}

/**
 * Splits business income per calendar month into salary and extra withdrawal.
 * Rows outside the two business categories are ignored. Months are returned ascending.
 */
export function splitBusinessIncomeByMonth(rows: BusinessIncomeRow[], cap: number = DEFAULT_BUSINESS_SALARY_CAP): BusinessIncomeMonth[] {
  const limit = Math.max(0, Number.isFinite(cap) ? cap : DEFAULT_BUSINESS_SALARY_CAP);
  const months = new Map<string, { net: number; returned: number; explicitExtra: number }>();
  for (const row of rows) {
    if (!isBusinessIncomeCategory(row.categoryId) || !Number.isFinite(row.amount)) continue;
    const month = row.date.slice(0, 7);
    const current = months.get(month) ?? { net: 0, returned: 0, explicitExtra: 0 };
    if (row.categoryId === BUSINESS_EXTRA_CATEGORY_ID) {
      current.explicitExtra += row.amount;
    } else {
      current.net += row.amount;
      if (row.amount < 0) current.returned += Math.abs(row.amount);
    }
    months.set(month, current);
  }
  return Array.from(months.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, value]) => {
      const net = roundMoney(value.net);
      const explicitExtra = roundMoney(value.explicitExtra);
      const salary = roundMoney(Math.min(Math.max(net, 0), limit));
      const extraAboveCap = roundMoney(Math.max(0, net - limit));
      return { month, salary, extra: roundMoney(extraAboveCap + explicitExtra), explicitExtra, returned: roundMoney(value.returned), net };
    });
}

/**
 * Replaces the transactions in the two business categories by one salary and one extra
 * transaction per month, so category views show "Onderneming" (salary) and
 * "Onderneming extra" (extra) while every total stays the same: a negative monthly net
 * remains as one negative business transaction.
 */
export function applyBusinessIncomeSplit<T extends { id: string; date: string; amount: number; categoryId?: string; kind: string; counterparty: string; description: string }>(
  transactions: T[],
  cap: number = DEFAULT_BUSINESS_SALARY_CAP,
): T[] {
  const business = transactions.filter((transaction) => isBusinessIncomeCategory(transaction.categoryId) && transaction.kind !== "interne_overboeking");
  if (!business.length) return transactions;
  const templates = new Map<string, { template: T; latestDate: string }>();
  for (const transaction of business) {
    const month = transaction.date.slice(0, 7);
    const current = templates.get(month);
    if (!current || transaction.date > current.latestDate) templates.set(month, { template: transaction, latestDate: transaction.date });
  }
  const synthetic = splitBusinessIncomeByMonth(business, cap).flatMap((month) => {
    const base = templates.get(month.month);
    if (!base) return [];
    const make = (suffix: string, categoryId: string, amount: number): T => ({
      ...base.template,
      id: `business-split:${month.month}:${suffix}`,
      date: base.latestDate,
      amount,
      categoryId,
      kind: "inkomen",
      counterparty: "",
      description: "",
    });
    const result: T[] = [];
    if (month.salary > 0) result.push(make("salary", BUSINESS_INCOME_CATEGORY_ID, month.salary));
    if (month.extra !== 0) result.push(make("extra", BUSINESS_EXTRA_CATEGORY_ID, month.extra));
    // A month that returned more than it paid out keeps that shortfall as one negative booking.
    if (month.net < 0) result.push(make("returned", BUSINESS_INCOME_CATEGORY_ID, month.net));
    return result;
  });
  const businessSet = new Set(business);
  return [...transactions.filter((transaction) => !businessSet.has(transaction)), ...synthetic];
}

function roundMoney(value: number) {
  return Math.round(value * 100) / 100;
}
