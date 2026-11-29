import type { Account, Category, FixedExpense, SavingsPot, Transaction, TransactionKind } from "./types";
import { formatMonthLabel } from "@/lib/format";
import { isInvestmentCategory, isSavingsDepositCategory, isSavingsTransferCategory, isStructuralIncomeCategory } from "./financial-contract";
import { applyBusinessIncomeSplit, DEFAULT_BUSINESS_SALARY_CAP } from "./business-income";
import { resultAmount, resultBucket, type ResultBucket } from "./monthly-result";

type CategoryKindLookup = Map<string, string>;

function categoryKindLookup(categories?: Category[]): CategoryKindLookup | undefined {
  return categories ? new Map(categories.map((category) => [category.id, category.kind])) : undefined;
}

/**
 * Bucket of a transaction under rekencontract 3.3.0 (see monthly-result.ts). The category kind
 * comes from the categories; for a category that is not in the list (or without a list) the
 * transaction kind stands in for it.
 */
function bucketOf(transaction: Transaction, kinds?: CategoryKindLookup): ResultBucket | undefined {
  const categoryKind = transaction.categoryId ? kinds?.get(transaction.categoryId) ?? transaction.kind : undefined;
  return resultBucket({ ...transaction, categoryKind });
}

/** Transactions of the active (not archived) accounts: the same scope as Inzicht and the year table. */
export function reportTransactions(dataset: { accounts: Pick<Account, "id">[]; transactions: Transaction[] }) {
  const active = new Set(dataset.accounts.map((account) => account.id));
  return dataset.transactions.filter((transaction) => active.has(transaction.accountId));
}

export type ReportPeriodType = "month" | "quarter" | "year";
export const REPORT_REFERENCE_WINDOWS = [3, 6, 12] as const;
export type ReportReferenceWindow = (typeof REPORT_REFERENCE_WINDOWS)[number];
export function isReportPeriodType(value: unknown): value is ReportPeriodType {
  return value === "month" || value === "quarter" || value === "year";
}

export function isValidReportPeriod(value: string, periodType: ReportPeriodType) {
  if (periodType === "month") return /^\d{4}-(?:0[1-9]|1[0-2])$/.test(value);
  if (periodType === "quarter") return /^\d{4}-Q[1-4]$/.test(value);
  return /^\d{4}$/.test(value);
}

export function getCurrentReportPeriod(periodType: ReportPeriodType, date = new Date()) {
  const month = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Amsterdam",
    year: "numeric",
    month: "2-digit",
  }).format(date);
  return getReportPeriodKey(`${month}-01`, periodType);
}

export function getReportPeriodTypeLabel(periodType: ReportPeriodType) {
  if (periodType === "quarter") return "Kwartaal";
  if (periodType === "year") return "Jaar";
  return "Maand";
}

export function getReportPeriodTypePlural(periodType: ReportPeriodType) {
  if (periodType === "quarter") return "kwartalen";
  if (periodType === "year") return "jaren";
  return "maanden";
}

export function getReportPeriodDemonstrative(periodType: ReportPeriodType) {
  return periodType === "month" ? "Deze maand" : periodType === "quarter" ? "Dit kwartaal" : "Dit jaar";
}

export function parseReportReferenceWindow(value: unknown): ReportReferenceWindow {
  const parsed = typeof value === "number" ? value : typeof value === "string" ? Number(value) : Number.NaN;
  return REPORT_REFERENCE_WINDOWS.includes(parsed as ReportReferenceWindow) ? parsed as ReportReferenceWindow : 3;
}

export interface CashflowPeriodRow {
  period: string;
  month: string;
  income: number;
  expenses: number;
  spendableExpenses: number;
  fixedExpenses: number;
  variableExpenses: number;
  reservations: number;
  savings: number;
  investments: number;
  withdrawals: number;
  /** Positive amounts in `beleggen`: no income, no expense. */
  investmentWithdrawals: number;
  internal: number;
  net: number;
  /** "Onder aan de streep": income − spendableExpenses. */
  result: number;
  /** After savings and investing. */
  spendableNet: number;
}

export interface FixedExpenseHealthSignal {
  id: string;
  type: "missing" | "changed" | "duplicate";
  title: string;
  detail: string;
  supplier: string;
  amount: number;
  expectedAmount?: number;
  tone: "info" | "warning" | "success";
}

export function getCategoryName(categories: Category[], categoryId?: string) {
  if (!categoryId || categoryId === "geen") return "Nog kiezen";
  return categories.find((category) => category.id === categoryId)?.name ?? "Onbekend";
}

export function getAccountName(accounts: Account[], accountId: string) {
  return accounts.find((account) => account.id === accountId)?.name ?? "Onbekende rekening";
}

export function monthlyAmount(expense: FixedExpense) {
  if (expense.frequency === "vierwekelijks") return expense.amount * 13 / 12;
  if (expense.frequency === "jaarlijks") return expense.amount / 12;
  if (expense.frequency === "kwartaal") return expense.amount / 3;
  return expense.amount;
}

export function sumKind(transactions: Transaction[], kind: TransactionKind) {
  return transactions.filter((transaction) => transaction.kind === kind).reduce((sum, transaction) => sum + transaction.amount, 0);
}

export function getAvailableMonths(transactions: Transaction[]) {
  return Array.from(new Set(transactions.map((transaction) => transaction.date.slice(0, 7)))).sort().reverse();
}

export function getAvailableReportPeriods(transactions: Transaction[], periodType: ReportPeriodType) {
  return Array.from(new Set(transactions.map((transaction) => getReportPeriodKey(transaction.date, periodType)))).sort(comparePeriodsDesc);
}

export function getReportPeriodKey(date: string, periodType: ReportPeriodType) {
  const year = date.slice(0, 4);
  if (periodType === "year") return year;
  const month = Number(date.slice(5, 7));
  if (periodType === "quarter") return `${year}-Q${Math.ceil(month / 3)}`;
  return date.slice(0, 7);
}

export function getReportPeriodLabel(period: string, periodType: ReportPeriodType) {
  if (periodType === "year") return `Jaar ${period}`;
  if (periodType === "quarter") return `Kwartaal ${period.replace("-Q", " Q")}`;
  return formatMonthLabel(period);
}

export function getCashflowByMonth(transactions: Transaction[], categories?: Category[]) {
  return getCashflowByPeriod(transactions, "month", categories);
}

export function getCashflowByPeriod(transactions: Transaction[], periodType: ReportPeriodType = "month", categories?: Category[]) {
  const rows = new Map<string, CashflowPeriodRow>();
  const kinds = categoryKindLookup(categories);

  for (const transaction of transactions) {
    const period = getReportPeriodKey(transaction.date, periodType);
    const row = rows.get(period) ?? {
      period,
      month: period,
      income: 0,
      expenses: 0,
      spendableExpenses: 0,
      fixedExpenses: 0,
      variableExpenses: 0,
      reservations: 0,
      savings: 0,
      investments: 0,
      withdrawals: 0,
      investmentWithdrawals: 0,
      internal: 0,
      net: 0,
      result: 0,
      spendableNet: 0,
    };

    if (isSavingsTransfer(transaction)) {
      const amount = Math.abs(transaction.amount);
      if (transaction.amount > 0) {
        row.withdrawals += transaction.amount;
      } else if (transaction.amount < 0) {
        row.savings += amount;
        row.expenses += amount;
        row.reservations += amount;
      }
    } else if (isInvestmentTransfer(transaction)) {
      const amount = Math.abs(transaction.amount);
      if (transaction.amount < 0) {
        row.investments += amount;
        row.expenses += amount;
        row.reservations += amount;
      } else {
        row.investmentWithdrawals += transaction.amount;
      }
    } else {
      // Rekencontract 3.3.0: income and expenses per category kind, net of refunds.
      const bucket = bucketOf(transaction, kinds);
      if (!bucket) {
        row.internal += Math.abs(transaction.amount);
      } else if (bucket === "inkomen") {
        row.income += transaction.amount;
      } else {
        const amount = resultAmount(bucket, transaction.amount);
        row.expenses += amount;
        row.spendableExpenses += amount;
        if (bucket === "vaste_last") row.fixedExpenses += amount;
        if (bucket === "variabele_uitgave") row.variableExpenses += amount;
        if (bucket === "reservering") row.reservations += amount;
      }
    }

    row.net = row.income - row.expenses;
    row.result = row.income - row.spendableExpenses;
    row.spendableNet = row.income + row.withdrawals + row.investmentWithdrawals - row.spendableExpenses - row.savings - row.investments;
    rows.set(period, row);
  }

  return Array.from(rows.values())
    .map((row) => ({
      ...row,
      income: roundMoney(row.income),
      expenses: roundMoney(row.expenses),
      spendableExpenses: roundMoney(row.spendableExpenses),
      fixedExpenses: roundMoney(row.fixedExpenses),
      variableExpenses: roundMoney(row.variableExpenses),
      reservations: roundMoney(row.reservations),
      savings: roundMoney(row.savings),
      investments: roundMoney(row.investments),
      withdrawals: roundMoney(row.withdrawals),
      investmentWithdrawals: roundMoney(row.investmentWithdrawals),
      internal: roundMoney(row.internal),
      net: roundMoney(row.net),
      result: roundMoney(row.result),
      spendableNet: roundMoney(row.spendableNet),
    }))
    .sort((a, b) => comparePeriodsDesc(a.period, b.period));
}

export interface PrivateExpenseReportOptions {
  /** Salary cap per calendar month for business income (see business-income.ts). */
  businessSalaryCap?: number;
}

export function getPrivateExpenseReport(
  inputTransactions: Transaction[],
  categories: Category[],
  selectedPeriod: string,
  windowSize = 3,
  periodType: ReportPeriodType = "month",
  options: PrivateExpenseReportOptions = {},
) {
  // Business income is split per month into "Onderneming" (salary) and "Onderneming extra";
  // quarters and years are the sum of their months.
  const transactions = applyBusinessIncomeSplit(inputTransactions, options.businessSalaryCap ?? DEFAULT_BUSINESS_SALARY_CAP);
  const kinds = categoryKindLookup(categories);
  const inBucket = (transaction: Transaction, ...buckets: ResultBucket[]) => {
    const bucket = bucketOf(transaction, kinds);
    return bucket !== undefined && buckets.includes(bucket);
  };
  // Expenses count net: a refund (positive) lowers the section of its own category kind.
  const expenseAmount = (transaction: Transaction) => -transaction.amount;
  const referencePeriods = getCashflowByPeriod(transactions, periodType, categories)
    .filter((row) => comparePeriodsAsc(row.period, selectedPeriod) < 0)
    .slice(0, windowSize)
    .map((row) => row.period);
  const categoryById = new Map(categories.map((category) => [category.id, category]));

  const sections = [
    buildReportSection({
      id: "income",
      title: "Inkomen",
      transactions,
      categories,
      selectedPeriod,
      referencePeriods,
      periodType,
      include: (transaction) => inBucket(transaction, "inkomen") && isStructuralIncomeCategory(transaction.categoryId),
      amount: (transaction) => transaction.amount,
      group: (transaction) => normalizeReportLabel(transaction.counterparty) || getCategoryName(categories, transaction.categoryId),
    }),
    buildReportSection({
      id: "incomingAdjustments",
      title: "Overige inkomsten",
      transactions,
      categories,
      selectedPeriod,
      referencePeriods,
      periodType,
      include: (transaction) => inBucket(transaction, "inkomen") && !isStructuralIncomeCategory(transaction.categoryId),
      amount: (transaction) => transaction.amount,
      group: (transaction) => normalizeReportLabel(transaction.counterparty) || getCategoryName(categories, transaction.categoryId),
    }),
    buildReportSection({
      id: "savings",
      title: "Naar spaarrekening",
      transactions,
      categories,
      selectedPeriod,
      referencePeriods,
      periodType,
      include: (transaction) => transaction.amount < 0 && isSavingsDepositCategory(transaction.categoryId),
      amount: (transaction) => Math.abs(transaction.amount),
      group: getSavingsTransferLabel,
    }),
    buildReportSection({
      id: "investments",
      title: "Naar beleggingen",
      transactions,
      categories,
      selectedPeriod,
      referencePeriods,
      periodType,
      include: (transaction) => transaction.amount < 0 && isInvestmentTransfer(transaction),
      amount: (transaction) => Math.abs(transaction.amount),
      group: (transaction) => normalizeReportLabel(transaction.counterparty) || getCategoryName(categories, transaction.categoryId),
    }),
    buildReportSection({
      id: "withdrawals",
      title: "Uit spaarrekening",
      transactions,
      categories,
      selectedPeriod,
      referencePeriods,
      periodType,
      includeInternal: true,
      include: (transaction) => transaction.amount > 0 && isSavingsTransfer(transaction),
      amount: (transaction) => transaction.amount,
      group: getSavingsTransferLabel,
    }),
    buildReportSection({
      id: "investmentWithdrawals",
      title: "Uit beleggingen",
      transactions,
      categories,
      selectedPeriod,
      referencePeriods,
      periodType,
      include: (transaction) => transaction.amount > 0 && isInvestmentTransfer(transaction),
      amount: (transaction) => transaction.amount,
      group: (transaction) => normalizeReportLabel(transaction.counterparty) || getCategoryName(categories, transaction.categoryId),
    }),
    buildReportSection({
      id: "fixed",
      title: "Vaste kosten",
      transactions,
      categories,
      selectedPeriod,
      referencePeriods,
      periodType,
      include: (transaction) => inBucket(transaction, "vaste_last"),
      amount: expenseAmount,
      group: (transaction) => groupByCategoryAndSupplier(transaction, categoryById),
    }),
    buildReportSection({
      id: "reservations",
      title: "Reserveringsuitgaven",
      transactions,
      categories,
      selectedPeriod,
      referencePeriods,
      periodType,
      include: (transaction) => inBucket(transaction, "reservering"),
      amount: expenseAmount,
      group: (transaction) => groupByCategoryAndSupplier(transaction, categoryById),
    }),
    buildReportSection({
      id: "household",
      title: "Huishoudelijke uitgaven",
      transactions,
      categories,
      selectedPeriod,
      referencePeriods,
      periodType,
      include: (transaction) => inBucket(transaction, "variabele_uitgave"),
      amount: expenseAmount,
      group: (transaction) => getCategoryName(categories, transaction.categoryId),
    }),
  ];

  const income = sections.find((section) => section.id === "income")?.total ?? 0;
  const incomingAdjustments = sections.find((section) => section.id === "incomingAdjustments")?.total ?? 0;
  const savings = sections.find((section) => section.id === "savings")?.total ?? 0;
  const investments = sections.find((section) => section.id === "investments")?.total ?? 0;
  const withdrawals = sections.find((section) => section.id === "withdrawals")?.total ?? 0;
  const investmentWithdrawals = sections.find((section) => section.id === "investmentWithdrawals")?.total ?? 0;
  const nonExpenseSections = new Set(["income", "incomingAdjustments", "withdrawals", "investments", "investmentWithdrawals"]);
  const expenses = sections.filter((section) => !nonExpenseSections.has(section.id)).reduce((sum, section) => sum + section.total, 0);
  const spendableExpenses = expenses - savings;
  const referenceIncome = sections.find((section) => section.id === "income")?.referenceTotal ?? 0;
  const referenceIncomingAdjustments = sections.find((section) => section.id === "incomingAdjustments")?.referenceTotal ?? 0;
  const referenceSavings = sections.find((section) => section.id === "savings")?.referenceTotal ?? 0;
  const referenceInvestments = sections.find((section) => section.id === "investments")?.referenceTotal ?? 0;
  const referenceWithdrawals = sections.find((section) => section.id === "withdrawals")?.referenceTotal ?? 0;
  const referenceExpenses = sections.filter((section) => !nonExpenseSections.has(section.id)).reduce((sum, section) => sum + section.referenceTotal, 0);

  return {
    month: selectedPeriod,
    referenceMonths: referencePeriods,
    sections,
    totals: {
      income,
      incomingAdjustments,
      savings,
      investments,
      withdrawals,
      investmentWithdrawals,
      expenses,
      spendableExpenses,
      net: income - expenses,
      cashNet: income + incomingAdjustments - expenses,
      /** "Onder aan de streep": all income − all expenses, before savings and investing. */
      result: income + incomingAdjustments - spendableExpenses,
      spendableNet: income + incomingAdjustments + withdrawals + investmentWithdrawals - spendableExpenses - savings - investments,
      referenceIncome,
      referenceIncomingAdjustments,
      referenceSavings,
      referenceInvestments,
      referenceWithdrawals,
      referenceExpenses,
      referenceNet: referenceIncome - referenceExpenses,
      referenceCashNet: referenceIncome + referenceIncomingAdjustments - referenceExpenses,
    },
  };
}

export interface PeriodCategoryRow {
  categoryId?: string;
  label: string;
  amount: number;
  /** Share of the section total, 0–1. */
  share: number;
  count: number;
}

export interface PeriodCategoryGroup {
  label: string;
  amount: number;
  share: number;
  categories: PeriodCategoryRow[];
}

/**
 * Maandrapport (lean): where the money went in one period. Expenses per category grouped by
 * main group (category parent), income per category with the business split, and four key
 * figures. Same scope as getPrivateExpenseReport: expenses total = spendableExpenses,
 * income total = income + other income, result ("Onder aan de streep") = income − expenses. Rekencontract 3.3.0: income
 * categories and expense categories count net, so these match Inzicht and the year table.
 */
export function getPeriodCategoryReport(
  inputTransactions: Transaction[],
  categories: Category[],
  selectedPeriod: string,
  periodType: ReportPeriodType = "month",
  options: PrivateExpenseReportOptions = {},
) {
  const report = getPrivateExpenseReport(inputTransactions, categories, selectedPeriod, 3, periodType, options);
  const kinds = categoryKindLookup(categories);
  const transactions = applyBusinessIncomeSplit(inputTransactions, options.businessSalaryCap ?? DEFAULT_BUSINESS_SALARY_CAP)
    .filter((transaction) => getReportPeriodKey(transaction.date, periodType) === selectedPeriod);
  const categoryById = new Map(categories.map((category) => [category.id, category]));
  const isExpense = (transaction: Transaction) => {
    const bucket = bucketOf(transaction, kinds);
    return bucket !== undefined && bucket !== "inkomen";
  };
  const isIncome = (transaction: Transaction) => bucketOf(transaction, kinds) === "inkomen";
  const byCategory = (rows: Transaction[], amount: (transaction: Transaction) => number) => {
    const totals = new Map<string, PeriodCategoryRow>();
    for (const transaction of rows) {
      const key = transaction.categoryId ?? "geen";
      const row = totals.get(key) ?? { categoryId: transaction.categoryId, label: getCategoryName(categories, transaction.categoryId), amount: 0, share: 0, count: 0 };
      row.amount += amount(transaction);
      row.count += 1;
      totals.set(key, row);
    }
    const total = Array.from(totals.values()).reduce((sum, row) => sum + row.amount, 0);
    return Array.from(totals.values())
      .map((row) => ({ ...row, amount: roundMoney(row.amount), share: total > 0 ? row.amount / total : 0 }))
      .sort((a, b) => b.amount - a.amount || a.label.localeCompare(b.label));
  };
  const expenseRows = byCategory(transactions.filter(isExpense), (transaction) => -transaction.amount);
  const groups = new Map<string, PeriodCategoryGroup>();
  for (const row of expenseRows) {
    const category = row.categoryId ? categoryById.get(row.categoryId) : undefined;
    const label = category?.parent ?? category?.name ?? row.label;
    const group = groups.get(label) ?? { label, amount: 0, share: 0, categories: [] };
    group.amount += row.amount;
    group.share += row.share;
    group.categories.push(row);
    groups.set(label, group);
  }
  const incomeRows = byCategory(transactions.filter(isIncome), (transaction) => transaction.amount);
  const incomeTotal = roundMoney(incomeRows.reduce((sum, row) => sum + row.amount, 0));
  const expenseTotal = roundMoney(expenseRows.reduce((sum, row) => sum + row.amount, 0));
  return {
    period: selectedPeriod,
    totals: {
      income: incomeTotal,
      expenses: expenseTotal,
      net: roundMoney(report.totals.result),
      saved: roundMoney(report.totals.savings - report.totals.withdrawals),
      /** Net invested: to investments minus back from investments. */
      investments: roundMoney(report.totals.investments - report.totals.investmentWithdrawals),
    },
    expenseGroups: Array.from(groups.values())
      .map((group) => ({ ...group, amount: roundMoney(group.amount) }))
      .sort((a, b) => b.amount - a.amount || a.label.localeCompare(b.label)),
    expenseTotal,
    incomeRows,
    incomeTotal,
  };
}

export function isSavingsTransfer(transaction: Pick<Transaction, "categoryId">) {
  return isSavingsTransferCategory(transaction.categoryId);
}

export function isInvestmentTransfer(transaction: Pick<Transaction, "categoryId">) {
  return isInvestmentCategory(transaction.categoryId);
}

function buildReportSection(input: {
  id: string;
  title: string;
  transactions: Transaction[];
  categories: Category[];
  selectedPeriod: string;
  referencePeriods: string[];
  periodType: ReportPeriodType;
  includeInternal?: boolean;
  include: (transaction: Transaction) => boolean;
  amount: (transaction: Transaction) => number;
  group: (transaction: Transaction) => string;
}) {
  const rows = new Map<string, { label: string; amount: number; referenceAmount: number; count: number }>();

  for (const transaction of input.transactions) {
    if (!input.includeInternal && transaction.kind === "interne_overboeking") continue;
    if (!input.include(transaction)) continue;
    const period = getReportPeriodKey(transaction.date, input.periodType);
    const label = input.group(transaction);
    const row = rows.get(label) ?? { label, amount: 0, referenceAmount: 0, count: 0 };
    if (period === input.selectedPeriod) {
      row.amount += input.amount(transaction);
      row.count += 1;
    }
    if (input.referencePeriods.includes(period)) {
      row.referenceAmount += input.amount(transaction) / Math.max(input.referencePeriods.length, 1);
    }
    rows.set(label, row);
  }

  // Net sections (expenses after refunds) can hold a negative row; only empty rows are hidden.
  const sectionRows = Array.from(rows.values())
    .filter((row) => roundMoney(row.amount) !== 0)
    .map((row) => ({
      ...row,
      amount: roundMoney(row.amount),
      referenceAmount: roundMoney(row.referenceAmount),
      delta: roundMoney(row.amount - row.referenceAmount),
    }))
    .sort((a, b) => b.amount - a.amount || b.referenceAmount - a.referenceAmount || a.label.localeCompare(b.label));

  return {
    id: input.id,
    title: input.title,
    rows: sectionRows,
    total: roundMoney(sectionRows.reduce((sum, row) => sum + row.amount, 0)),
    referenceTotal: roundMoney(sectionRows.reduce((sum, row) => sum + row.referenceAmount, 0)),
  };
}

function groupByCategoryAndSupplier(transaction: Transaction, categoryById: Map<string, Category>) {
  const category = transaction.categoryId ? categoryById.get(transaction.categoryId) : undefined;
  const supplier = normalizeReportLabel(transaction.counterparty);
  if (!supplier) return category?.name ?? "Onbekend";
  const categoryName = category?.name ?? "Onbekend";
  if (supplier.toLowerCase().includes(categoryName.toLowerCase())) return supplier;
  return `${categoryName} - ${supplier}`;
}

function getSavingsTransferLabel(transaction: Transaction) {
  const counterparty = normalizeReportLabel(transaction.counterparty);
  if (counterparty) return counterparty;
  const description = normalizeReportLabel(transaction.description.replace(/\b(?:naar|van):\s*/i, ""));
  return description || getCategoryName([], transaction.categoryId);
}

function normalizeReportLabel(value: string) {
  return value.replace(/\s+/g, " ").trim();
}

function roundMoney(value: number) {
  return Math.round(value * 100) / 100;
}

export function getFixedExpenseHealthSignals(transactions: Transaction[], fixedExpenses: FixedExpense[], selectedMonth?: string) {
  const month = selectedMonth ?? getAvailableMonths(transactions)[0];
  if (!month) return [];
  const signals: FixedExpenseHealthSignal[] = [];
  const currentExpenses = transactions.filter((transaction) => transaction.date.startsWith(month) && transaction.amount < 0 && transaction.kind !== "interne_overboeking");

  for (const expense of fixedExpenses) {
    const expected = monthlyAmount(expense);
    const matches = currentExpenses.filter((transaction) => supplierMatches(expense.supplier, transaction.counterparty || transaction.description));
    const actual = roundMoney(matches.reduce((sum, transaction) => sum + Math.abs(transaction.amount), 0));
    if (actual === 0) {
      // A finished instalment series ("Termijn 8 van 8") is not expected in later months.
      if (expense.installment?.remaining === 0) continue;
      signals.push({
        id: `missing:${expense.id}`,
        type: "missing",
        title: "Niet gezien deze maand",
        detail: `${expense.supplier} staat wel als vaste last, maar is in ${formatMonthLabel(month)} niet gevonden.`,
        supplier: expense.supplier,
        amount: 0,
        expectedAmount: roundMoney(expected),
        tone: "warning",
      });
      continue;
    }
    const delta = roundMoney(actual - expected);
    const percent = expected > 0 ? Math.abs(delta) / expected : 0;
    if (Math.abs(delta) >= 5 && percent >= 0.08) {
      signals.push({
        id: `changed:${expense.id}`,
        type: "changed",
        title: delta > 0 ? "Bedrag hoger dan vastgelegd" : "Bedrag lager dan vastgelegd",
        detail: `${expense.supplier} is gevonden voor ${formatMonthLabel(month)}, maar wijkt af van de maandbasis.`,
        supplier: expense.supplier,
        amount: actual,
        expectedAmount: roundMoney(expected),
        tone: "warning",
      });
    }
  }

  for (const duplicate of findDuplicateFixedExpenses(fixedExpenses)) {
    signals.push(duplicate);
  }

  return signals.sort((a, b) => signalSortValue(a.type) - signalSortValue(b.type) || Math.abs(b.amount - (b.expectedAmount ?? 0)) - Math.abs(a.amount - (a.expectedAmount ?? 0))).slice(0, 12);
}

function supplierMatches(managedSupplier: string, transactionLabel: string) {
  const supplier = normalizeSupplier(managedSupplier);
  const label = normalizeSupplier(transactionLabel);
  if (!supplier || !label) return false;
  return supplier.includes(label) || label.includes(supplier) || tokenOverlap(supplier, label) >= 0.65;
}

function findDuplicateFixedExpenses(fixedExpenses: FixedExpense[]) {
  const signals: FixedExpenseHealthSignal[] = [];
  for (let index = 0; index < fixedExpenses.length; index += 1) {
    const current = fixedExpenses[index];
    if (!current) continue;
    for (const other of fixedExpenses.slice(index + 1)) {
      const overlap = tokenOverlap(normalizeSupplier(current.supplier), normalizeSupplier(other.supplier));
      if (overlap < 0.72) continue;
      signals.push({
        id: `duplicate:${current.id}:${other.id}`,
        type: "duplicate",
        title: "Mogelijk dubbel beheerd",
        detail: `${current.supplier} en ${other.supplier} lijken dezelfde leverancier met andere omschrijving.`,
        supplier: current.supplier,
        amount: roundMoney(monthlyAmount(current) + monthlyAmount(other)),
        expectedAmount: roundMoney(monthlyAmount(current)),
        tone: "info",
      });
    }
  }
  return signals;
}

function tokenOverlap(a: string, b: string) {
  const left = new Set(a.split(" ").filter((token) => token.length >= 3));
  const right = new Set(b.split(" ").filter((token) => token.length >= 3));
  if (!left.size || !right.size) return 0;
  const shared = Array.from(left).filter((token) => right.has(token)).length;
  return shared / Math.min(left.size, right.size);
}

function normalizeSupplier(value: string) {
  return value
    .toLowerCase()
    .replace(/\b(?:via|bv|b\.v\.|nv|n\.v\.|incasso|mollie|mol|ideal|sepa|ccv|group|payments?)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function signalSortValue(type: FixedExpenseHealthSignal["type"]) {
  if (type === "changed") return 1;
  if (type === "missing") return 2;
  return 3;
}

function comparePeriodsAsc(a: string, b: string) {
  return periodSortValue(a) - periodSortValue(b);
}

function comparePeriodsDesc(a: string, b: string) {
  return periodSortValue(b) - periodSortValue(a);
}

function periodSortValue(period: string) {
  const quarterMatch = /^(\d{4})-Q([1-4])$/.exec(period);
  if (quarterMatch) return Number(quarterMatch[1]) * 10 + Number(quarterMatch[2]);
  if (/^\d{4}-\d{2}$/.test(period)) return Number(period.slice(0, 4)) * 100 + Number(period.slice(5, 7));
  if (/^\d{4}$/.test(period)) return Number(period) * 10;
  return 0;
}
