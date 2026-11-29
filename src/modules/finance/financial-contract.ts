/** Version of the shared financial definitions and equations used by UI and exports. */
export const FINANCIAL_CONTRACT_VERSION = "3.1.0";

/** The forecast horizon covers at least this many days ... */
export const MINIMUM_HORIZON_DAYS = 31;
/** ... and never more than this many days. */
export const MAXIMUM_HORIZON_DAYS = 62;

export const FINANCIAL_TERMS = {
  bankBalance: {
    label: "Op je betaalrekeningen",
    definition: "De actuele bankstand van alle actieve betaalrekeningen op de peildatum. Dit is je buffer en telt niet mee als bestedingsruimte; spaarrekeningen tellen niet mee.",
  },
  expectedIncome: {
    label: "Inkomsten deze cyclus",
    definition: "Structurele inkomsten en geplande bijschrijvingen vanaf de peildatum tot (niet op) de horizondatum; het tweede inkomen hoort bij de volgende cyclus. Zeker inkomen telt met het mediaanbedrag, minder zeker inkomen met het laagste bedrag (en bij lage zekerheid twee dagen later).",
  },
  scheduledExpenses: {
    label: "Vaste lasten",
    definition: "Alle herhalingen van vaste lasten en eenmalig geplande uitgaven vanaf de peildatum tot (niet op) de horizondatum; posten op die dag horen bij de volgende cyclus.",
  },
  expectedVariableExpenses: {
    label: "Dagelijkse uitgaven",
    definition: "Het gewone uitgaventempo maal het aantal dagen na de peildatum tot de horizondatum (de horizondag zelf niet). Het tempo is de mediaan van je totale variabele uitgaven per maand over de laatste zes volledige maanden, gedeeld door de gemiddelde maandlengte; zonder sparen, banksparen, beleggen, interne overboekingen en eenmalige posten.",
  },
  explicitReservations: {
    label: "Reserveringen",
    definition: "Maandelijkse reserveringen voor potjes tot (niet op) de horizondatum; geld dat bewust apart wordt gezet.",
  },
  cycleSurplus: {
    label: "Over van je inkomen",
    definition: "Inkomsten deze cyclus min vaste lasten, reserveringen en dagelijkse uitgaven: wat je deze cyclus overhoudt, zonder je huidige saldo.",
  },
  liquidityLimit: {
    label: "Beperkt door laagste saldo",
    definition: "Als je saldo onderweg lager uitkomt dan wat je overhoudt, telt het laagste saldo: je mag nooit onder nul.",
  },
  uncertaintyMargin: {
    label: "Onzekerheidsbuffer",
    definition: "Voorzichtige marge voor geschatte datums, bronnen met beperkte historische zekerheid en een uitgaventempo op minder dan drie maanden historie, berekend tot de horizon.",
  },
  lowPoint: {
    label: "Laagste punt",
    definition: "Het laagste verwachte saldo op de betaalrekeningen van de peildatum tot de dag vóór de horizon, gemeten vóór de inkomsten van die dag.",
  },
  horizon: {
    label: "Horizon",
    definition: "Tot het tweede voorkomen van je belangrijkste inkomen, minimaal 31 en maximaal 62 dagen vooruit; zonder inkomen 31 dagen.",
  },
  safeToSpend: {
    label: "Veilig te besteden",
    definition: "Wat er t/m de horizon over is van je inkomen na vaste lasten, reserveringen en je gewone uitgaventempo, nooit meer dan het laagste verwachte saldo, min de onzekerheidsbuffer. Je huidige saldo is buffer en telt niet mee. Een negatief bedrag is een tekort.",
  },
  shortfall: {
    label: "Tekort",
    definition: "Je inkomen dekt deze cyclus je verwachte uitgaven niet (of je saldo zakt onder nul); het verschil komt uit je buffer of spaargeld.",
  },
} as const;

export const STRUCTURAL_INCOME_CATEGORY_IDS = ["salaris", "inkomsten-onderneming", "uitkering-toeslagen"] as const;
/** Deposits into savings: `sparen` (spaarrekening) and `banksparen` (bankspaarproduct). */
export const SAVINGS_DEPOSIT_CATEGORY_IDS = ["sparen", "banksparen"] as const;
export const SAVINGS_TRANSFER_CATEGORY_IDS = [...SAVINGS_DEPOSIT_CATEGORY_IDS, "potje-opname", "ontsparen"] as const;
export const INVESTMENT_CATEGORY_IDS = ["beleggen"] as const;
/** Categories that move money to or from savings/investments; never spending, income or part of the tempo. */
export const NON_SPENDING_CATEGORY_IDS = [...SAVINGS_TRANSFER_CATEGORY_IDS, ...INVESTMENT_CATEGORY_IDS] as const;

/** SQL list of the fixed category ids above, e.g. `'sparen', 'banksparen'`. Never pass user input. */
function sqlCategoryList(ids: readonly string[]) {
  return ids.map((id) => `'${id.replaceAll("'", "''")}'`).join(", ");
}

/** SQL predicate: not a savings/investment movement (a missing category counts as not). */
export function notNonSpendingCategorySql(column: string) {
  return `coalesce(${column}, '') not in (${sqlCategoryList(NON_SPENDING_CATEGORY_IDS)})`;
}

/** SQL predicate: a savings deposit category (`sparen`, `banksparen`). */
export function savingsDepositCategorySql(column: string) {
  return `${column} in (${sqlCategoryList(SAVINGS_DEPOSIT_CATEGORY_IDS)})`;
}

/** SQL predicate: any savings transfer (deposit, potje-opname, ontsparen). */
export function savingsTransferCategorySql(column: string) {
  return `${column} in (${sqlCategoryList(SAVINGS_TRANSFER_CATEGORY_IDS)})`;
}

export interface SafeToSpendInput {
  /** S₀: current balance of the payment accounts. Shown as buffer; not part of the result. */
  paymentBalance: number;
  /** Income in this cycle [asOf, H): from the peildatum up to (not on) the horizon date. */
  expectedIncome?: number;
  /** Fixed costs and planned expenses in the cycle [asOf, H). */
  scheduledExpenses: number;
  /** Ordinary tempo × days(asOf, H − 1). */
  expectedVariableExpenses: number;
  explicitReservations?: number;
  uncertaintyMargin?: number;
  /** Lowest projected balance before income within the horizon; defaults to S₀ + the cycle surplus. */
  lowPointBalance?: number;
  /** Date of the lowest projected balance. */
  lowPointDate?: string;
}

/**
 * Optelbrug (3.1): expectedIncome − scheduledExpenses − explicitReservations −
 * expectedVariableExpenses = cycleSurplus; cycleSurplus − liquidityLimit −
 * uncertaintyMargin = safeToSpend. `paymentBalance` is information only.
 */
export interface SafeToSpendBridge {
  /** Information only: buffer on the payment accounts, not counted. */
  paymentBalance: number;
  expectedIncome: number;
  scheduledExpenses: number;
  explicitReservations: number;
  expectedVariableExpenses: number;
  /** What is left of this cycle's income: Bpre(H) − S₀. */
  cycleSurplus: number;
  /** Extra deduction when the lowest balance is below the cycle surplus (≥ 0). */
  liquidityLimit: number;
  uncertaintyMargin: number;
  safeToSpend: number;
}

export type SafeToSpendLimit = "income" | "low_point";

export interface SafeToSpendCalculation {
  contractVersion: typeof FINANCIAL_CONTRACT_VERSION;
  safeToSpend: number;
  lowPoint: { date?: string; balance: number };
  /** Which part of the minimum decides: the cycle surplus or the lowest balance. */
  limitedBy: SafeToSpendLimit;
  bridge: SafeToSpendBridge;
  shortfall: boolean;
}

/**
 * v3.1: safe to spend = min(Bpre(H) − S₀, lowest balance) − uncertainty margin.
 * Bpre(H) − S₀ is what is left of this cycle's income after fixed costs,
 * reservations and the ordinary tempo; the current balance is a buffer and
 * never spending room. The lowest balance guards liquidity (never below zero).
 * The result is deliberately not floored at zero: negative means shortfall.
 */
export function calculateSafeToSpend(input: SafeToSpendInput): SafeToSpendCalculation {
  const paymentBalance = roundMoney(input.paymentBalance);
  const expectedIncome = roundMoney(input.expectedIncome ?? 0);
  const scheduledExpenses = positiveMoney(input.scheduledExpenses);
  const expectedVariableExpenses = positiveMoney(input.expectedVariableExpenses);
  const explicitReservations = positiveMoney(input.explicitReservations ?? 0);
  const uncertaintyMargin = positiveMoney(input.uncertaintyMargin ?? 0);
  const cycleSurplus = roundMoney(expectedIncome - scheduledExpenses - explicitReservations - expectedVariableExpenses);
  const lowPointBalance = roundMoney(input.lowPointBalance ?? paymentBalance + cycleSurplus);
  const limitedBy: SafeToSpendLimit = lowPointBalance < cycleSurplus ? "low_point" : "income";
  const liquidityLimit = roundMoney(Math.max(cycleSurplus - lowPointBalance, 0));
  const safeToSpend = roundMoney(cycleSurplus - liquidityLimit - uncertaintyMargin);

  return {
    contractVersion: FINANCIAL_CONTRACT_VERSION,
    safeToSpend,
    lowPoint: { date: input.lowPointDate, balance: lowPointBalance },
    limitedBy,
    bridge: { paymentBalance, expectedIncome, scheduledExpenses, explicitReservations, expectedVariableExpenses, cycleSurplus, liquidityLimit, uncertaintyMargin, safeToSpend },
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

export function isSavingsDepositCategory(categoryId?: string | null) {
  return Boolean(categoryId && SAVINGS_DEPOSIT_CATEGORY_IDS.includes(categoryId as typeof SAVINGS_DEPOSIT_CATEGORY_IDS[number]));
}

/** Savings or investment movement: never spending, income or part of the tempo. */
export function isNonSpendingCategory(categoryId?: string | null) {
  return Boolean(categoryId && NON_SPENDING_CATEGORY_IDS.includes(categoryId as typeof NON_SPENDING_CATEGORY_IDS[number]));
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
