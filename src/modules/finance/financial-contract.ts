/** Version of the shared financial definitions and equations used by UI and exports. */
export const FINANCIAL_CONTRACT_VERSION = "3.0.0";

/** The forecast horizon covers at least this many days ... */
export const MINIMUM_HORIZON_DAYS = 31;
/** ... and never more than this many days. */
export const MAXIMUM_HORIZON_DAYS = 62;

export const FINANCIAL_TERMS = {
  bankBalance: {
    label: "Saldo nu",
    definition: "De actuele bankstand van alle actieve betaalrekeningen op de peildatum. Spaarrekeningen tellen niet mee.",
  },
  expectedIncome: {
    label: "Verwachte inkomsten",
    definition: "Structurele inkomsten en geplande bijschrijvingen tot het laagste punt. Zeker inkomen telt met het mediaanbedrag, minder zeker inkomen met het laagste bedrag (en bij lage zekerheid twee dagen later).",
  },
  scheduledExpenses: {
    label: "Vaste lasten",
    definition: "Alle herhalingen van vaste lasten en eenmalig geplande uitgaven vanaf de peildatum tot en met het laagste punt.",
  },
  expectedVariableExpenses: {
    label: "Dagelijkse uitgaven",
    definition: "Het gewone uitgaventempo (som van de mediane dagtempo's per variabele categorie over de laatste zes volledige maanden, zonder sparen, beleggen, interne overboekingen en eenmalige posten) maal het aantal dagen tot het laagste punt.",
  },
  explicitReservations: {
    label: "Reserveringen",
    definition: "Maandelijkse reserveringen voor potjes tot het laagste punt; geld dat bewust apart wordt gezet.",
  },
  uncertaintyMargin: {
    label: "Onzekerheidsbuffer",
    definition: "Voorzichtige marge voor geschatte datums, bronnen met beperkte historische zekerheid en een uitgaventempo op minder dan drie maanden historie, berekend tot het laagste punt.",
  },
  lowPoint: {
    label: "Laagste punt",
    definition: "Het laagste verwachte saldo op de betaalrekeningen binnen de horizon, gemeten vóór de inkomsten van die dag.",
  },
  horizon: {
    label: "Horizon",
    definition: "Tot het tweede voorkomen van je belangrijkste inkomen, minimaal 31 en maximaal 62 dagen vooruit; zonder inkomen 31 dagen.",
  },
  safeToSpend: {
    label: "Veilig te besteden",
    definition: "Laagste verwachte saldo binnen de horizon min de onzekerheidsbuffer. Een negatief bedrag is een tekort.",
  },
  shortfall: {
    label: "Tekort",
    definition: "Het bedrag dat vóór het laagste punt ontbreekt om alle verwachte uitgaven en de buffer te dekken.",
  },
} as const;

export const STRUCTURAL_INCOME_CATEGORY_IDS = ["salaris", "inkomsten-onderneming", "uitkering-toeslagen"] as const;
export const SAVINGS_TRANSFER_CATEGORY_IDS = ["sparen", "potje-opname", "ontsparen"] as const;
export const INVESTMENT_CATEGORY_IDS = ["beleggen"] as const;
/** Categories that move money to or from savings/investments; never part of the spending tempo. */
export const NON_SPENDING_CATEGORY_IDS = [...SAVINGS_TRANSFER_CATEGORY_IDS, ...INVESTMENT_CATEGORY_IDS] as const;

export interface SafeToSpendInput {
  paymentBalance: number;
  /** Income expected before the low point (not on the low-point day itself). */
  expectedIncome?: number;
  scheduledExpenses: number;
  expectedVariableExpenses: number;
  explicitReservations?: number;
  uncertaintyMargin?: number;
  /** Date of the lowest projected balance; defaults to the peildatum. */
  lowPointDate?: string;
}

export interface SafeToSpendBridge {
  paymentBalance: number;
  expectedIncome: number;
  scheduledExpenses: number;
  explicitReservations: number;
  expectedVariableExpenses: number;
  uncertaintyMargin: number;
  safeToSpend: number;
}

export interface SafeToSpendCalculation {
  contractVersion: typeof FINANCIAL_CONTRACT_VERSION;
  safeToSpend: number;
  lowPoint: { date?: string; balance: number };
  bridge: SafeToSpendBridge;
  shortfall: boolean;
}

/**
 * v3: safe to spend = lowest projected balance − uncertainty margin, where the
 * lowest balance is reconciled by the bridge
 * balance + income − fixed costs − reservations − daily spending.
 * The result is deliberately not floored at zero: negative means shortfall.
 */
export function calculateSafeToSpend(input: SafeToSpendInput): SafeToSpendCalculation {
  const paymentBalance = roundMoney(input.paymentBalance);
  const expectedIncome = roundMoney(input.expectedIncome ?? 0);
  const scheduledExpenses = positiveMoney(input.scheduledExpenses);
  const expectedVariableExpenses = positiveMoney(input.expectedVariableExpenses);
  const explicitReservations = positiveMoney(input.explicitReservations ?? 0);
  const uncertaintyMargin = positiveMoney(input.uncertaintyMargin ?? 0);
  const lowPointBalance = roundMoney(paymentBalance + expectedIncome - scheduledExpenses - explicitReservations - expectedVariableExpenses);
  const safeToSpend = roundMoney(lowPointBalance - uncertaintyMargin);

  return {
    contractVersion: FINANCIAL_CONTRACT_VERSION,
    safeToSpend,
    lowPoint: { date: input.lowPointDate, balance: lowPointBalance },
    bridge: { paymentBalance, expectedIncome, scheduledExpenses, explicitReservations, expectedVariableExpenses, uncertaintyMargin, safeToSpend },
    shortfall: safeToSpend < 0,
  };
}

export function calculateForecastUncertaintyMargin(input: {
  estimatedExpenses: Array<{ amount: number; confidence: "high" | "medium" | "low" }>;
  expectedVariableExpenses: number;
  daysUntilHorizon?: number;
  incomeConfidence?: "high" | "medium" | "low";
  incomeStatus?: "manual" | "strong_estimate" | "provisional_estimate" | "deviation";
  /** True when the spending tempo is based on fewer than three complete months. */
  limitedSpendingHistory?: boolean;
}) {
  const expenseMargin = input.estimatedExpenses.reduce((sum, expense) => {
    const factor = expense.confidence === "low" ? 0.1 : expense.confidence === "medium" ? 0.05 : 0;
    return sum + Math.max(expense.amount, 0) * factor;
  }, 0);
  const days = Math.max(input.daysUntilHorizon ?? 0, 1);
  const dailyExpected = Math.max(input.expectedVariableExpenses, 0) / days;
  const incomeDays = input.incomeStatus === "deviation" || input.incomeConfidence === "low" ? 2 : input.incomeConfidence === "medium" ? 1 : 0;
  const historyMargin = input.limitedSpendingHistory ? Math.max(input.expectedVariableExpenses, 0) * 0.1 : 0;
  return roundMoney(expenseMargin + dailyExpected * incomeDays + historyMargin);
}

export function compareForecastEvents(
  a: { date: string; type: "income" | "expense" },
  b: { date: string; type: "income" | "expense" },
) {
  return a.date.localeCompare(b.date) || (a.type === b.type ? 0 : a.type === "expense" ? -1 : 1);
}

export type ForecastHorizonReason = "income_cycle" | "minimum_days" | "no_income";

/**
 * H = min(asOf + 62, max(asOf + 31, second occurrence of the anchor income)).
 * The anchor is the structural income with the highest monthly equivalent;
 * without structural income the horizon is asOf + 31.
 */
export function resolveForecastHorizon(asOf: string, secondAnchorIncomeDate?: string): { date: string; reason: ForecastHorizonReason } {
  const minimum = addDays(asOf, MINIMUM_HORIZON_DAYS);
  if (!secondAnchorIncomeDate) return { date: minimum, reason: "no_income" };
  const maximum = addDays(asOf, MAXIMUM_HORIZON_DAYS);
  if (secondAnchorIncomeDate < minimum) return { date: minimum, reason: "minimum_days" };
  return { date: secondAnchorIncomeDate > maximum ? maximum : secondAnchorIncomeDate, reason: "income_cycle" };
}

/** Monthly equivalent of a recurring amount, used to choose the anchor income. */
export function monthlyEquivalent(amount: number, frequency: "maandelijks" | "vierwekelijks" | "kwartaal" | "jaarlijks") {
  const factor = frequency === "vierwekelijks" ? 13 / 12 : frequency === "kwartaal" ? 1 / 3 : frequency === "jaarlijks" ? 1 / 12 : 1;
  return amount * factor;
}

export function isStructuralIncomeCategory(categoryId?: string | null) {
  return Boolean(categoryId && STRUCTURAL_INCOME_CATEGORY_IDS.includes(categoryId as typeof STRUCTURAL_INCOME_CATEGORY_IDS[number]));
}

export function isSavingsTransferCategory(categoryId?: string | null) {
  return Boolean(categoryId && SAVINGS_TRANSFER_CATEGORY_IDS.includes(categoryId as typeof SAVINGS_TRANSFER_CATEGORY_IDS[number]));
}

export function isInvestmentCategory(categoryId?: string | null) {
  return Boolean(categoryId && INVESTMENT_CATEGORY_IDS.includes(categoryId as typeof INVESTMENT_CATEGORY_IDS[number]));
}

function positiveMoney(value: number) {
  return roundMoney(Math.max(value, 0));
}

function roundMoney(value: number) {
  return Math.round(value * 100) / 100;
}

function addDays(date: string, days: number) {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}
