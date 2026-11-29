import type { DashboardCashflowForecast } from "./repository";
import type { Category, Transaction } from "./types";

export interface DailyMoneyInsight {
  title: string;
  detail: string;
  actionLabel: string;
  href: string;
  tone: "positive" | "attention" | "neutral";
}

/** Number of complete months before the selected month used as the spending norm. */
const HISTORY_MONTHS = 6;

export function getDailyMoneyInsight(input: {
  transactions: Transaction[];
  categories: Category[];
  month: string;
  forecast: DashboardCashflowForecast;
  reviewCount: number;
  today?: Date;
}): DailyMoneyInsight {
  if (input.forecast.state === "setup") {
    return {
      title: "Plan je volgende inkomen.",
      detail: "Zonder inkomen rekenen we 31 dagen vooruit zonder bijschrijvingen; plan je inkomen voor een betrouwbaar bedrag.",
      actionLabel: "Inkomen plannen",
      href: "/vaste-lasten#income-planning",
      tone: "attention",
    };
  }

  if (input.forecast.shortfall || input.forecast.availableToSpend < 0) {
    const shortfall = formatWholeEuros(Math.abs(input.forecast.availableToSpend));
    const lowPointFirst = input.forecast.limitedBy === "low_point";
    return {
      title: lowPointFirst
        ? `Je saldo zakt op ${formatLongDate(input.forecast.lowPoint.date)} onder nul.`
        : "Je inkomen dekt deze maand je uitgaven niet.",
      detail: `Je komt ${shortfall} tekort t/m ${formatLongDate(input.forecast.horizon.date)}; dat komt uit je buffer of spaargeld. Bekijk welke betalingen de ruimte kleiner maken.`,
      actionLabel: "Bekijk planning",
      href: "/planning",
      tone: "attention",
    };
  }

  const paceSignal = getFastestPaceSignal(input);
  if (paceSignal) {
    return {
      title: `${paceSignal.name} gaat sneller dan normaal.`,
      detail: `Je ligt ongeveer ${formatWholeEuros(paceSignal.ahead)} voor op je gebruikelijke tempo.`,
      actionLabel: "Bekijk uitgaven",
      href: `/transacties?month=${input.month}&kind=uitgaven&categoryId=${encodeURIComponent(paceSignal.categoryId)}`,
      tone: "attention",
    };
  }

  if (input.reviewCount > 0) {
    return {
      title: `${input.reviewCount} ${input.reviewCount === 1 ? "transactie" : "transacties"} zonder categorie.`,
      detail: "Met een categorie worden je inzichten nauwkeuriger.",
      actionLabel: "Nu opruimen",
      href: "/transacties?mode=review",
      tone: "neutral",
    };
  }

  return {
    title: "Je geldplanning ligt op koers.",
    detail: "Geplande betalingen en je gebruikelijke uitgaventempo zijn meegerekend.",
    actionLabel: "Bekijk uitgaven",
    href: `/transacties?month=${input.month}&kind=uitgaven`,
    tone: "positive",
  };
}

/**
 * Compare this month's spending per variable category with the historical
 * monthly average over up to six earlier months, scaled to today's progress
 * through the month.
 */
function getFastestPaceSignal(input: { transactions: Transaction[]; categories: Category[]; month: string; today?: Date }) {
  const variableCategories = new Map(input.categories.filter((category) => category.kind === "variabele_uitgave").map((category) => [category.id, category]));
  const referenceMonths = Array.from(new Set(input.transactions.map((transaction) => transaction.date.slice(0, 7))))
    .filter((month) => month < input.month)
    .sort()
    .reverse()
    .slice(0, HISTORY_MONTHS);
  if (!referenceMonths.length) return undefined;

  const referenceSet = new Set(referenceMonths);
  const current = new Map<string, number>();
  const history = new Map<string, number>();
  for (const transaction of input.transactions) {
    // One-off large items (rekencontract v3) are not part of the ordinary tempo.
    if (transaction.amount >= 0 || transaction.kind === "interne_overboeking" || !transaction.categoryId || transaction.oneOff) continue;
    if (!variableCategories.has(transaction.categoryId)) continue;
    const month = transaction.date.slice(0, 7);
    const target = month === input.month ? current : referenceSet.has(month) ? history : undefined;
    target?.set(transaction.categoryId, (target.get(transaction.categoryId) ?? 0) + Math.abs(transaction.amount));
  }

  const todayParts = getAmsterdamDateParts(input.today ?? new Date());
  const daysInMonth = new Date(Date.UTC(Number(input.month.slice(0, 4)), Number(input.month.slice(5, 7)), 0)).getUTCDate();
  const isCurrentMonth = input.month === `${todayParts.year}-${String(todayParts.month).padStart(2, "0")}`;
  const progress = isCurrentMonth ? todayParts.day / daysInMonth : 1;

  return Array.from(current.entries())
    .map(([categoryId, actual]) => {
      const average = (history.get(categoryId) ?? 0) / referenceMonths.length;
      return { categoryId, name: variableCategories.get(categoryId)?.name ?? "Je uitgaven", ahead: roundMoney(actual - average * progress) };
    })
    .filter((signal) => signal.ahead >= 20)
    .sort((a, b) => b.ahead - a.ahead)[0];
}

function getAmsterdamDateParts(date: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Amsterdam",
    year: "numeric",
    month: "numeric",
    day: "numeric",
  }).formatToParts(date);
  const value = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? "";
  return { year: Number(value("year")), month: Number(value("month")), day: Number(value("day")) };
}

function formatLongDate(value: string) {
  return new Intl.DateTimeFormat("nl-NL", { day: "numeric", month: "long", timeZone: "Europe/Amsterdam" }).format(new Date(`${value}T12:00:00Z`));
}

function formatWholeEuros(value: number) {
  return new Intl.NumberFormat("nl-NL", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(value);
}

function roundMoney(value: number) {
  return Math.round(value * 100) / 100;
}
