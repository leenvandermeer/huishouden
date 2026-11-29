/** Version of the shared financial definitions and equations used by UI and exports. */
export const FINANCIAL_CONTRACT_VERSION = "2.0.0";

export const FINANCIAL_TERMS = {
  bankBalance: {
    label: "Op betaalrekeningen",
    definition: "De actuele bankstand van alle actieve betaalrekeningen op de peildatum.",
  },
  scheduledExpenses: {
    label: "Vaste lasten vóór inkomen",
    definition: "Verwachte vaste afschrijvingen vanaf de peildatum tot vóór de gekozen horizon.",
  },
  expectedVariableExpenses: {
    label: "Verwachte uitgaven vóór inkomen",
    definition: "Verwachte dagelijkse uitgaven tot de horizon op basis van de mediaan van het historische dagtempo per variabele categorie over de laatste zes volledige maanden.",
  },
  explicitReservations: {
    label: "Bewuste reserveringen",
    definition: "Geld dat expliciet apart is gezet en daarom niet vrij beschikbaar is.",
  },
  uncertaintyMargin: {
    label: "Onzekerheidsbuffer",
    definition: "Voorzichtige marge voor geschatte datums, bronnen met beperkte historische zekerheid en een uitgaventempo op minder dan drie maanden historie.",
  },
  safeToSpend: {
    label: "Veilig te besteden",
    definition: "Bankstand min vaste lasten, verwachte uitgaven, bewuste reserveringen en onzekerheidsbuffer tot de horizon.",
  },
} as const;

export const STRUCTURAL_INCOME_CATEGORY_IDS = ["salaris", "inkomsten-onderneming", "uitkering-toeslagen"] as const;
export const SAVINGS_TRANSFER_CATEGORY_IDS = ["sparen", "potje-opname", "ontsparen"] as const;
export const INVESTMENT_CATEGORY_IDS = ["beleggen"] as const;

export interface SafeToSpendInput {
  paymentBalance: number;
  scheduledExpenses: number;
  expectedVariableExpenses: number;
  explicitReservations?: number;
  uncertaintyMargin?: number;
}

export interface SafeToSpendCalculation {
  contractVersion: typeof FINANCIAL_CONTRACT_VERSION;
  paymentBalance: number;
  scheduledExpenses: number;
  expectedVariableExpenses: number;
  explicitReservations: number;
  uncertaintyMargin: number;
  safeToSpend: number;
}

export function calculateSafeToSpend(input: SafeToSpendInput): SafeToSpendCalculation {
  const paymentBalance = roundMoney(input.paymentBalance);
  const scheduledExpenses = positiveMoney(input.scheduledExpenses);
  const expectedVariableExpenses = positiveMoney(input.expectedVariableExpenses);
  const explicitReservations = positiveMoney(input.explicitReservations ?? 0);
  const uncertaintyMargin = positiveMoney(input.uncertaintyMargin ?? 0);
  const safeToSpend = roundMoney(paymentBalance - scheduledExpenses - expectedVariableExpenses - explicitReservations - uncertaintyMargin);

  return {
    contractVersion: FINANCIAL_CONTRACT_VERSION,
    paymentBalance,
    scheduledExpenses,
    expectedVariableExpenses,
    explicitReservations,
    uncertaintyMargin,
    safeToSpend,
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

export function resolveForecastHorizon(asOf: string, nextIncomeDate?: string) {
  if (nextIncomeDate && nextIncomeDate >= asOf) {
    return { date: nextIncomeDate, reason: "next_income" as const };
  }
  return { date: endOfMonth(asOf), reason: "end_of_month" as const };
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

function endOfMonth(date: string) {
  const [year, month] = date.split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${year}-${String(month).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
}
