export interface DecisionOneOffItem {
  label: string;
  /** Signed: negative for an expense, positive for a credit. */
  amount: number;
  date: string;
  financedFromSavings: boolean;
}

export interface DecisionMonth {
  month: string;
  income: number;
  spendableExpenses: number;
  spendableNet: number;
  /** Withdrawals from savings, part of spendableNet. */
  withdrawals?: number;
  /** One-off part of spendableExpenses (eenmalige grote posten). */
  oneOffExpenses?: number;
  /** One-off part of income. */
  oneOffIncome?: number;
  oneOffItems?: DecisionOneOffItem[];
}

export interface DecisionInsight {
  id: "runway" | "spending" | "structure" | "period";
  question: string;
  conclusion: string;
  href: string;
  action: string;
  tone: "positive" | "attention" | "neutral";
}

export function buildDecisionInsights(input: {
  rows: DecisionMonth[];
  selectedMonth?: string;
  safeToSpend: number;
  lowestBalance: number;
  fixedMonthlyTotal: number;
}): DecisionInsight[] {
  const found = input.rows.findIndex((row) => row.month === input.selectedMonth);
  // An unknown month falls back to the latest month, never the oldest one.
  const index = found >= 0 ? found : Math.max(input.rows.length - 1, 0);
  const selected = input.rows[index];
  const previous = input.rows.slice(Math.max(0, index - 3), index);
  const averageExpenses = average(previous.map(ordinaryExpenses));
  const selectedOrdinary = selected ? ordinaryExpenses(selected) : 0;
  const spendingDifference = selected ? money(selectedOrdinary - averageExpenses) : 0;
  const incidental = selected ? Math.max(0, money(selectedOrdinary - input.fixedMonthlyTotal)) : 0;
  const quarter = input.rows.slice(Math.max(0, index - 2), index + 1);
  const quarterNet = money(quarter.reduce((sum, row) => sum + ordinaryNet(row), 0));
  const quarterOneOffExpenses = money(quarter.reduce((sum, row) => sum + (row.oneOffExpenses ?? 0), 0));
  const quarterOneOffIncome = money(quarter.reduce((sum, row) => sum + (row.oneOffIncome ?? 0), 0));
  const oneOffNote = selected ? oneOffExpenseSentence(selected) : "";
  return [
    {
      id: "runway",
      question: "Blijft je geld de komende tijd boven nul?",
      conclusion: input.lowestBalance < 0
        ? `Nee. Het laagste verwachte saldo is ${formatEuro(input.lowestBalance)}; veilig te besteden is nu ${formatEuro(input.safeToSpend)}.`
        : input.safeToSpend < 0
          ? `Ja, je laagste verwachte saldo is ${formatEuro(input.lowestBalance)}. Maar je inkomen dekt je uitgaven niet: je komt ${formatEuro(Math.abs(input.safeToSpend))} tekort, dat uit je buffer of spaargeld komt.`
          : `Ja. Je laagste verwachte saldo is ${formatEuro(input.lowestBalance)} en je kunt nu ${formatEuro(input.safeToSpend)} veilig besteden.`,
      href: "/planning?days=90",
      action: "Bekijk geldmomenten",
      tone: input.lowestBalance < 0 || input.safeToSpend < 0 ? "attention" : "positive",
    },
    {
      id: "spending",
      question: "Geef je meer uit dan gewoonlijk?",
      conclusion: !selected || !previous.length
        ? "Er zijn nog te weinig eerdere maanden voor een betrouwbare vergelijking."
        : `${spendingDifference > 0
          ? `Ja. ${formatMonth(selected.month)} ligt ${formatEuro(spendingDifference)} boven het gemiddelde van de vorige ${previous.length} maanden.`
          : `Nee. ${formatMonth(selected.month)} ligt ${formatEuro(Math.abs(spendingDifference))} onder het recente gemiddelde.`}${oneOffNote ? ` ${oneOffNote}` : ""}`,
      href: `/transacties?month=${selected?.month ?? "alle"}&kind=uitgaven`,
      action: "Bekijk uitgaven",
      tone: spendingDifference > 0 ? "attention" : previous.length ? "positive" : "neutral",
    },
    {
      id: "structure",
      question: "Welk deel van je uitgaven ligt al vast?",
      conclusion: selected
        ? `${formatEuro(Math.min(input.fixedMonthlyTotal, selectedOrdinary))} is als vaste maandlast beheerd; ongeveer ${formatEuro(incidental)} bestaat uit overige uitgaven.${(selected.oneOffExpenses ?? 0) > 0 ? ` Eenmalige posten (${formatWholeEuro(selected.oneOffExpenses ?? 0)}) tellen hier niet mee.` : ""}`
        : "Er is nog geen maand met uitgaven beschikbaar.",
      href: "/vaste-lasten",
      action: "Controleer vaste lasten",
      tone: "neutral",
    },
    {
      id: "period",
      question: "Wat bleef er dit kwartaal over?",
      conclusion: quarter.length
        ? `Over ${quarter.length} beschikbare maand${quarter.length === 1 ? "" : "en"} is de gewone ruimte ${formatEuro(quarterNet)}${quarterOneOffSentence(quarterOneOffExpenses, quarterOneOffIncome)}.`
        : "Er zijn nog geen maanden om samen te vergelijken.",
      href: "/rapportages?periodType=quarter",
      action: "Open kwartaalrapport",
      tone: quarterNet < 0 ? "attention" : "positive",
    },
  ];
}

/** Ordinary spending: spendable expenses without one-off items. */
function ordinaryExpenses(row: DecisionMonth) {
  return money(row.spendableExpenses - (row.oneOffExpenses ?? 0));
}

/**
 * Ordinary room: without one-off expenses, one-off income and the savings
 * withdrawals that financed one-off expenses.
 */
function ordinaryNet(row: DecisionMonth) {
  const financed = (row.oneOffItems ?? []).filter((item) => item.amount < 0 && item.financedFromSavings).reduce((sum, item) => sum + Math.abs(item.amount), 0);
  const financedWithdrawals = Math.min(financed, row.withdrawals ?? financed);
  return money(row.spendableNet + (row.oneOffExpenses ?? 0) - (row.oneOffIncome ?? 0) - financedWithdrawals);
}

function oneOffExpenseSentence(row: DecisionMonth) {
  const items = (row.oneOffItems ?? []).filter((item) => item.amount < 0).sort((a, b) => a.amount - b.amount);
  if (!items.length) return "";
  const describe = (item: DecisionOneOffItem) => `${item.label} ${formatWholeEuro(Math.abs(item.amount))}${item.financedFromSavings ? " (betaald uit spaargeld)" : ""}`;
  const shown = items.length > 2 ? items.slice(0, 2) : items;
  const rest = items.length - shown.length;
  const list = rest > 0
    ? `${shown.map(describe).join(", ")} en ${rest} andere`
    : shown.map(describe).join(" en ");
  return `Exclusief eenmalige uitgave${items.length === 1 ? "" : "n"} ${list}.`;
}

function quarterOneOffSentence(expenses: number, income: number) {
  const parts = [
    expenses > 0 ? `${formatWholeEuro(expenses)} aan eenmalige uitgaven` : "",
    income > 0 ? `${formatWholeEuro(income)} aan eenmalige inkomsten` : "",
  ].filter(Boolean);
  return parts.length ? `; ${parts.join(" en ")} ${parts.length === 1 ? "is" : "zijn"} hierin niet meegeteld` : "";
}

function average(values: number[]) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
}

function money(value: number) {
  return Math.round(value * 100) / 100;
}

function formatEuro(value: number) {
  return new Intl.NumberFormat("nl-NL", { style: "currency", currency: "EUR" }).format(value);
}

function formatWholeEuro(value: number) {
  return new Intl.NumberFormat("nl-NL", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(Math.round(value));
}

function formatMonth(value: string) {
  return new Intl.DateTimeFormat("nl-NL", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${value}-01T12:00:00Z`));
}
