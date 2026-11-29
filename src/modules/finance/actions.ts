"use server";

import { revalidatePath } from "next/cache";
import { parseRuleAmount } from "./rule-amount-range";
import { DEFAULT_BUSINESS_SALARY_CAP } from "./business-income";
import { redirect } from "next/navigation";
import { requireMutableUser } from "@/modules/auth/service";
import type { AccountType, Frequency } from "@/modules/finance/types";
import {
  applyAllCategorizationRules,
  addAccountAlias,
  archiveRecurringIncome,
  archiveCategorizationRule,
  archiveCategory,
  archiveFixedExpense,
  applyFixedExpenseAmountSuggestionRecord,
  bulkUpdateTransactionCategory,
  classifyFixedExpenseTransactions,
  createAccountRecord,
  installMarketMappingPreset,
  ignoreFixedExpenseCandidate,
  ignoreRecurringIncomeCandidate,
  mergeAccountRecords,
  resolveCounterAccountKeyFromDatabase,
  saveBusinessSalaryCap,
  saveCategorizationRule,
  saveCategoryRecord,
  savePlannedCashEvent,
  deletePlannedCashEvent,
  skipForecastEvent,
  overrideForecastEventRecord,
  restoreForecastEvent,
  toggleAccountImportExclusion,
  updateAccountDetails,
  updateAccountBalance,
  undoImport,
  upsertFixedExpense,
  upsertRecurringIncome,
  upsertMonthClosure,
  updateTransactionCategory,
  setTransactionOneOffOverride,
  writeAuditLog,
  type TransactionKindFilter,
  type TransactionSearchFilters,
} from "./repository";
import type { CategorizationRuleScope, Category } from "./types";

export async function changeTransactionCategory(formData: FormData) {
  const user = await requireMutableUser();
  const transactionId = String(formData.get("transactionId") ?? "");
  const categoryId = String(formData.get("categoryId") ?? "");
  const saveRule = formData.get("saveRule") === "on";
  const rulePattern = String(formData.get("rulePattern") ?? "").trim();
  const ruleScope = parseRuleScope(formData.get("ruleScope"));
  if (!transactionId || !categoryId) return;

  await updateTransactionCategory(transactionId, categoryId, { saveRule, rulePattern, ruleScope });
  await writeAuditLog({ actorUserId: user.id, eventType: "transaction.category_changed", entityType: "transaction", entityId: transactionId, details: { categoryId, saveRule, rulePattern, ruleScope } });
  revalidatePath("/");
  revalidatePath("/transacties");
  revalidatePath("/rapportages");
  revalidatePath("/categoriseren");
}

/** Mark a transaction as eenmalig / niet eenmalig (override) or back to automatic. */
export async function setTransactionOneOff(formData: FormData) {
  const user = await requireMutableUser();
  const transactionId = String(formData.get("transactionId") ?? "");
  const raw = String(formData.get("oneOff") ?? "");
  if (!transactionId || !["true", "false", "auto"].includes(raw)) return;
  const value = raw === "auto" ? null : raw === "true";
  await setTransactionOneOffOverride(transactionId, value);
  await writeAuditLog({ actorUserId: user.id, eventType: "transaction.one_off_changed", entityType: "transaction", entityId: transactionId, details: { oneOff: value } });
  revalidatePath("/");
  revalidatePath("/dashboard");
  revalidatePath("/transacties");
  revalidatePath("/planning");
  revalidatePath("/inzicht");
}

export async function bulkChangeTransactionCategory(formData: FormData) {
  const user = await requireMutableUser();
  const categoryId = String(formData.get("categoryId") ?? "");
  const applyToAllFiltered = formData.get("applyToAllFiltered") === "on";
  const returnTo = parseTransactionReturnPath(formData.get("returnTo"));
  if (!categoryId) return;

  const filters = await parseTransactionFiltersFromForm(formData);
  const updated = await bulkUpdateTransactionCategory(
    applyToAllFiltered
      ? { categoryId, filters }
      : { categoryId, transactionIds: formData.getAll("transactionId").map((value) => String(value)) },
  );

  await writeAuditLog({
    actorUserId: user.id,
    eventType: "transaction.category_bulk_changed",
    entityType: "transaction",
    entityId: applyToAllFiltered ? "filtered-selection" : "selected-transactions",
    details: {
      categoryId,
      updated,
      scope: applyToAllFiltered ? "filtered" : "selected",
      filters: applyToAllFiltered ? sanitizeTransactionFiltersForAudit(filters) : undefined,
    },
  });
  revalidatePath("/transacties");
  revalidatePath("/categoriseren");
  redirect(returnTo);
}

export async function saveMonthClosure(formData: FormData) {
  const user = await requireMutableUser();
  const month = String(formData.get("month") ?? "");
  const view = String(formData.get("view") ?? "begroting");
  const periodType = String(formData.get("periodType") ?? "month");
  const closed = formData.get("closed") === "on";
  const note = String(formData.get("note") ?? "").trim();
  if (!/^\d{4}-\d{2}$/.test(month)) return;

  await upsertMonthClosure({ month, closed, note });
  await writeAuditLog({ actorUserId: user.id, eventType: closed ? "month.closed" : "month.reopened", entityType: "month", entityId: month, details: { month, note } });
  revalidatePath("/");
  revalidatePath("/dashboard");
  revalidatePath("/rapportages");
  redirect(`/rapportages?periodType=${periodType}&period=${month}&view=${view}`);
}

export async function rollbackImport(formData: FormData) {
  const user = await requireMutableUser();
  const importId = String(formData.get("importId") ?? "");
  if (!importId) return;
  if (formData.get("confirmRollback") !== "on") {
    redirect("/importeren?status=bevestig-terugdraaien");
  }

  const result = await undoImport(importId);
  if (!result) {
    redirect("/importeren?status=import-niet-gevonden");
  }

  await writeAuditLog({ actorUserId: user.id, eventType: "import.rolled_back", entityType: "import", entityId: importId, details: result });
  revalidatePath("/");
  revalidatePath("/dashboard");
  revalidatePath("/importeren");
  revalidatePath("/transacties");
  revalidatePath("/categoriseren");
  revalidatePath("/rapportages");
  revalidatePath("/rekeningen");
  revalidatePath("/vermogen");
  redirect(`/importeren?status=import-teruggedraaid&deleted=${result.deletedTransactions}`);
}

export async function saveFixedExpense(formData: FormData) {
  const user = await requireMutableUser();
  const id = String(formData.get("fixedExpenseId") ?? "") || undefined;
  const supplier = String(formData.get("supplier") ?? "").trim();
  const categoryId = String(formData.get("categoryId") ?? "");
  const amount = parseAmount(formData.get("amount"));
  const frequency = parseFrequency(formData.get("frequency"));
  const dueDateMode = String(formData.get("dueDateMode") ?? (formData.get("nextDueOn") ? "manual" : "automatic"));
  const nextDueOn = dueDateMode === "manual" ? parseOptionalDate(formData.get("nextDueOn")) : undefined;
  if (!supplier || !categoryId || amount <= 0) return;
  if (dueDateMode === "manual" && !nextDueOn) return;

  await upsertFixedExpense({ id, supplier, categoryId, amount, frequency, nextDueOn });
  if (formData.get("updateTransactions") === "on") {
    await classifyFixedExpenseTransactions({ supplier, categoryId });
  }
  await writeAuditLog({ actorUserId: user.id, eventType: "fixed_expense.saved", entityType: "fixed_expense", entityId: id ?? supplier, details: { id, supplier, categoryId, amount, frequency, nextDueOn, updateTransactions: formData.get("updateTransactions") === "on" } });
  revalidatePath("/");
  revalidatePath("/dashboard");
  revalidatePath("/transacties");
  revalidatePath("/vaste-lasten");
  revalidatePath("/planning");
  revalidatePath("/rapportages");
}

/**
 * Set a fixed expense to its suggested amount (median of the latest two debits); the old
 * amount becomes previous_amount. Readonly users are refused by requireMutableUser.
 */
export async function applyFixedExpenseAmountSuggestion(fixedExpenseId: string) {
  const user = await requireMutableUser();
  if (typeof fixedExpenseId !== "string" || !fixedExpenseId) return { applied: false as const };
  const suggestion = await applyFixedExpenseAmountSuggestionRecord(fixedExpenseId);
  if (!suggestion) return { applied: false as const };
  await writeAuditLog({
    actorUserId: user.id,
    eventType: "fixed_expense.amount_suggestion_applied",
    entityType: "fixed_expense",
    entityId: fixedExpenseId,
    details: { previousAmount: suggestion.current, amount: suggestion.suggested, evidence: suggestion.evidence },
  });
  revalidatePath("/");
  revalidatePath("/dashboard");
  revalidatePath("/planning");
  revalidatePath("/vaste-lasten");
  return { applied: true as const, amount: suggestion.suggested };
}

/** Form wrapper for `applyFixedExpenseAmountSuggestion` (field `fixedExpenseId`). */
export async function applyFixedExpenseAmountSuggestionForm(formData: FormData) {
  await applyFixedExpenseAmountSuggestion(String(formData.get("fixedExpenseId") ?? ""));
}

export async function deleteFixedExpense(formData: FormData) {
  const user = await requireMutableUser();
  const fixedExpenseId = String(formData.get("fixedExpenseId") ?? "");
  if (!fixedExpenseId) return;

  await archiveFixedExpense(fixedExpenseId);
  await writeAuditLog({ actorUserId: user.id, eventType: "fixed_expense.archived", entityType: "fixed_expense", entityId: fixedExpenseId });
  revalidatePath("/");
  revalidatePath("/dashboard");
  revalidatePath("/vaste-lasten");
  revalidatePath("/rapportages");
}

export async function saveRecurringIncome(formData: FormData) {
  const user = await requireMutableUser();
  const id = String(formData.get("recurringIncomeId") ?? "") || undefined;
  const label = String(formData.get("label") ?? "").trim();
  const amount = parseAmount(formData.get("amount"));
  const frequency = parseFrequency(formData.get("frequency"));
  const nextExpectedOn = parseOptionalDate(formData.get("nextExpectedOn"));
  if (!label || amount <= 0 || !nextExpectedOn) return;

  await upsertRecurringIncome({ id, label, amount, frequency, nextExpectedOn });
  await writeAuditLog({
    actorUserId: user.id,
    eventType: "recurring_income.saved",
    entityType: "recurring_income",
    entityId: id ?? label,
    details: { id, label, amount, frequency, nextExpectedOn },
  });
  revalidatePath("/dashboard");
  revalidatePath("/vaste-lasten");
}

/** Instelling "Salaris uit onderneming per maand (max.)"; leeg zet de standaard terug. */
export async function saveBusinessSalaryCapSetting(formData: FormData) {
  const user = await requireMutableUser();
  const raw = String(formData.get("businessSalaryCap") ?? "").trim();
  const cap = raw ? parseAmount(raw) : DEFAULT_BUSINESS_SALARY_CAP;
  if (!Number.isFinite(cap) || cap < 0) return;

  await saveBusinessSalaryCap({ cap, userId: user.id });
  await writeAuditLog({ actorUserId: user.id, eventType: "settings.business_salary_cap_changed", entityType: "app_setting", entityId: "business_salary_cap", details: { cap } });
  for (const path of ["/beheer", "/rapportages", "/inzicht", "/dashboard", "/planning", "/vaste-lasten"]) revalidatePath(path);
}

export async function deleteRecurringIncome(formData: FormData) {
  const user = await requireMutableUser();
  const recurringIncomeId = String(formData.get("recurringIncomeId") ?? "");
  if (!recurringIncomeId) return;

  await archiveRecurringIncome(recurringIncomeId);
  await writeAuditLog({ actorUserId: user.id, eventType: "recurring_income.archived", entityType: "recurring_income", entityId: recurringIncomeId });
  revalidatePath("/dashboard");
  revalidatePath("/vaste-lasten");
}

export async function rejectRecurringIncomeCandidate(formData: FormData) {
  const user = await requireMutableUser();
  const candidateId = String(formData.get("candidateId") ?? "");
  const label = String(formData.get("label") ?? "").trim();
  if (!candidateId || !label) return;

  await ignoreRecurringIncomeCandidate({ candidateId, label });
  await writeAuditLog({ actorUserId: user.id, eventType: "recurring_income_candidate.ignored", entityType: "ignored_suggestion", entityId: candidateId, details: { label } });
  revalidatePath("/dashboard");
  revalidatePath("/vaste-lasten");
}

export async function rejectFixedExpenseCandidate(formData: FormData) {
  const user = await requireMutableUser();
  const candidateId = String(formData.get("candidateId") ?? "");
  const supplier = String(formData.get("supplier") ?? "").trim();
  const reason = String(formData.get("reason") ?? "").trim() || undefined;
  if (!candidateId || !supplier) return;

  await ignoreFixedExpenseCandidate({ candidateId, supplier, reason });
  await writeAuditLog({ actorUserId: user.id, eventType: "fixed_expense_candidate.ignored", entityType: "ignored_suggestion", entityId: candidateId, details: { supplier, reason } });
  revalidatePath("/");
  revalidatePath("/beheer");
  revalidatePath("/vaste-lasten");
}

export async function saveCategory(formData: FormData) {
  const user = await requireMutableUser();
  const id = String(formData.get("categoryId") ?? "") || undefined;
  const name = String(formData.get("name") ?? "").trim();
  const parent = String(formData.get("parent") ?? "").trim() || undefined;
  const kind = String(formData.get("kind") ?? "variabele_uitgave") as Category["kind"];
  if (!name) return;

  await saveCategoryRecord({ id, name, parent, kind });
  await writeAuditLog({ actorUserId: user.id, eventType: "category.saved", entityType: "category", entityId: id ?? name, details: { id, name, parent, kind } });
  revalidatePath("/");
  revalidatePath("/categorieen");
  revalidatePath("/transacties");
  revalidatePath("/vaste-lasten");
}

export async function deleteCategory(formData: FormData) {
  const user = await requireMutableUser();
  const categoryId = String(formData.get("categoryId") ?? "");
  if (!categoryId) return;

  await archiveCategory(categoryId);
  await writeAuditLog({ actorUserId: user.id, eventType: "category.archived", entityType: "category", entityId: categoryId });
  revalidatePath("/");
  revalidatePath("/categorieen");
  revalidatePath("/transacties");
  revalidatePath("/vaste-lasten");
}

export async function saveRule(formData: FormData) {
  const user = await requireMutableUser();
  const id = String(formData.get("ruleId") ?? "") || undefined;
  const pattern = String(formData.get("pattern") ?? "").trim();
  const categoryId = String(formData.get("categoryId") ?? "");
  const matchScope = parseRuleScope(formData.get("matchScope"));
  if (!pattern || !categoryId) return;
  const minAmount = parseRuleAmount(formData.get("minAmount")) ?? null;
  const maxAmount = parseRuleAmount(formData.get("maxAmount")) ?? null;

  await saveCategorizationRule({ id, pattern, categoryId, matchScope, minAmount, maxAmount });
  await writeAuditLog({ actorUserId: user.id, eventType: "rule.saved", entityType: "categorization_rule", entityId: id ?? pattern, details: { id, pattern, categoryId, matchScope, minAmount, maxAmount } });
  revalidatePath("/mappingregels");
  revalidatePath("/categorieen");
}

export async function deleteRule(formData: FormData) {
  const user = await requireMutableUser();
  const ruleId = String(formData.get("ruleId") ?? "");
  if (!ruleId) return;

  await archiveCategorizationRule(ruleId);
  await writeAuditLog({ actorUserId: user.id, eventType: "rule.archived", entityType: "categorization_rule", entityId: ruleId });
  revalidatePath("/mappingregels");
  revalidatePath("/categorieen");
}

export async function applyRules() {
  const user = await requireMutableUser();
  await applyAllCategorizationRules();
  await writeAuditLog({ actorUserId: user.id, eventType: "rules.applied", entityType: "categorization_rule" });
  revalidatePath("/");
  revalidatePath("/mappingregels");
  revalidatePath("/categorieen");
  revalidatePath("/transacties");
  revalidatePath("/rapportages");
}

export async function applyMarketPreset() {
  const user = await requireMutableUser();
  const result = await installMarketMappingPreset();
  await writeAuditLog({
    actorUserId: user.id,
    eventType: "rules.market_preset_applied",
    entityType: "categorization_rule",
    details: result,
  });
  revalidatePath("/");
  revalidatePath("/mappingregels");
  revalidatePath("/categorieen");
  revalidatePath("/transacties");
  revalidatePath("/vaste-lasten");
  revalidatePath("/rapportages");
}

export async function saveAccountBalance(formData: FormData) {
  const user = await requireMutableUser();
  const accountId = String(formData.get("accountId") ?? "");
  const accountIban = String(formData.get("accountIban") ?? "");
  const balance = parseAmount(formData.get("balance"));
  const balanceDate = String(formData.get("balanceDate") ?? "");
  if (!accountId || !accountIban || !balanceDate) return;

  await updateAccountBalance({ accountId, accountIban, balance, balanceDate });
  await writeAuditLog({ actorUserId: user.id, eventType: "account.balance_saved", entityType: "account", entityId: accountId, details: { accountIban, balance, balanceDate } });
  revalidatePath("/");
  revalidatePath("/rekeningen");
  revalidatePath("/vermogen");
  revalidatePath("/transacties");
  revalidatePath("/categoriseren");
  revalidatePath("/rapportages");
}

export async function saveAccountDetails(formData: FormData) {
  const user = await requireMutableUser();
  const accountId = String(formData.get("accountId") ?? "");
  const accountIban = String(formData.get("accountIban") ?? "");
  const name = String(formData.get("name") ?? "").trim();
  const type = parseAccountType(formData.get("type"));
  const ownAccount = true;
  const balance = parseAmount(formData.get("balance"));
  const balanceDate = String(formData.get("balanceDate") ?? "");
  if (!accountId || !accountIban || !name) return;

  await updateAccountDetails({ accountId, accountIban, name, type, ownAccount });
  if (balanceDate) {
    await updateAccountBalance({ accountId, accountIban, balance, balanceDate });
  }
  await writeAuditLog({ actorUserId: user.id, eventType: "account.saved", entityType: "account", entityId: accountId, details: { accountIban, name, type, ownAccount, balance, balanceDate } });
  revalidatePath("/");
  revalidatePath("/rekeningen");
  revalidatePath("/vermogen");
  revalidatePath("/rapportages");
}

export async function createAccount(formData: FormData) {
  const user = await requireMutableUser();
  const name = String(formData.get("name") ?? "").trim();
  const iban = String(formData.get("iban") ?? "").trim();
  const bank = String(formData.get("bank") ?? "Bank").trim() || "Bank";
  const type = parseAccountType(formData.get("type"));
  const balance = parseAmount(formData.get("balance"));
  const balanceDate = String(formData.get("balanceDate") ?? "");
  const ownAccount = true;
  if (!name || !iban || !balanceDate) return;

  const accountId = await createAccountRecord({ name, iban, bank, type, balance, balanceDate, ownAccount });
  await writeAuditLog({ actorUserId: user.id, eventType: "account.created", entityType: "account", entityId: accountId, details: { name, iban, bank, type, balance, balanceDate, ownAccount } });
  revalidatePath("/");
  revalidatePath("/rekeningen");
  revalidatePath("/vermogen");
  revalidatePath("/rapportages");
  redirect("/rekeningen");
}

function parseAccountType(value: FormDataEntryValue | null): AccountType {
  const type = String(value ?? "betaalrekening");
  return type === "spaarrekening" || type === "beleggingsrekening" || type === "schuld" ? type : "betaalrekening";
}

export async function saveAccountAlias(formData: FormData) {
  const user = await requireMutableUser();
  const accountId = String(formData.get("accountId") ?? "");
  const alias = String(formData.get("alias") ?? "").trim();
  const label = String(formData.get("label") ?? "").trim() || undefined;
  if (!accountId || !alias) return;

  await addAccountAlias({ accountId, alias, label });
  await writeAuditLog({ actorUserId: user.id, eventType: "account.alias_saved", entityType: "account", entityId: accountId, details: { alias, label } });
  revalidatePath("/rekeningen");
  revalidatePath("/transacties");
  revalidatePath("/categoriseren");
  revalidatePath("/importeren");
}

export async function mergeAccounts(formData: FormData) {
  const user = await requireMutableUser();
  const sourceAccountId = String(formData.get("sourceAccountId") ?? "");
  const targetAccountId = String(formData.get("targetAccountId") ?? "");
  if (!sourceAccountId || !targetAccountId || sourceAccountId === targetAccountId) return;

  const moved = await mergeAccountRecords({ sourceAccountId, targetAccountId });
  await writeAuditLog({ actorUserId: user.id, eventType: "account.merged", entityType: "account", entityId: targetAccountId, details: { sourceAccountId, targetAccountId, moved } });
  revalidatePath("/");
  revalidatePath("/rekeningen");
  revalidatePath("/vermogen");
  revalidatePath("/transacties");
  revalidatePath("/rapportages");
}

function parseAmount(value: FormDataEntryValue | null) {
  const normalized = String(value ?? "0").replace(/\./g, "").replace(",", ".");
  const parsed = Number.parseFloat(normalized);
  return Number.isFinite(parsed) ? Math.round(parsed * 100) / 100 : 0;
}

function parseRuleScope(value: FormDataEntryValue | null): CategorizationRuleScope {
  if (
    value === "counterparty" ||
    value === "description" ||
    value === "counter_account" ||
    value === "counterparty_description" ||
    value === "counterparty_counter_account" ||
    value === "description_counter_account" ||
    value === "all"
  ) return value;
  return "all";
}

async function parseTransactionFiltersFromForm(formData: FormData): Promise<TransactionSearchFilters> {
  const counterAccountKey = nonEmptyString(formData.get("counterAccountKey"));
  return {
    query: nonEmptyString(formData.get("q")),
    month: nonEmptyString(formData.get("month")),
    accountId: nonEmptyString(formData.get("accountId")),
    counterAccountKey,
    counterAccount: counterAccountKey ? await resolveCounterAccountKeyFromDatabase(counterAccountKey) : undefined,
    categoryId: nonEmptyString(formData.get("filterCategoryId")),
    kind: parseTransactionKindFilter(formData.get("kind")),
    minAmount: parseOptionalAmount(formData.get("minAmount")),
    maxAmount: parseOptionalAmount(formData.get("maxAmount")),
    review: formData.get("mode") === "review",
  };
}

function sanitizeTransactionFiltersForAudit(filters: TransactionSearchFilters): TransactionSearchFilters {
  const safeFilters = { ...filters };
  delete safeFilters.counterAccount;
  return safeFilters;
}

function parseTransactionKindFilter(value: FormDataEntryValue | null): TransactionKindFilter {
  if (value === "inkomen" || value === "vaste_last" || value === "variabele_uitgave" || value === "reservering" || value === "interne_overboeking" || value === "uitgaven") return value;
  return "alle";
}

function parseOptionalAmount(value: FormDataEntryValue | null) {
  const text = String(value ?? "").trim();
  if (!text) return undefined;
  const parsed = parseAmount(text);
  return parsed > 0 ? Math.abs(parsed) : undefined;
}

function parseOptionalDate(value: FormDataEntryValue | null) {
  const text = String(value ?? "").trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : undefined;
}

function parseFrequency(value: FormDataEntryValue | null): Frequency {
  if (value === "vierwekelijks" || value === "kwartaal" || value === "jaarlijks") return value;
  return "maandelijks";
}

function nonEmptyString(value: FormDataEntryValue | null) {
  const text = String(value ?? "").trim();
  return text || undefined;
}

function parseTransactionReturnPath(value: FormDataEntryValue | null) {
  const text = String(value ?? "");
  return text.startsWith("/transacties") ? text : "/transacties";
}

export async function saveOneOffCashEvent(formData: FormData) {
  const user = await requireMutableUser();
  const label = String(formData.get("label") ?? "").trim();
  const amount = parseAmount(formData.get("amount"));
  const direction = formData.get("direction") === "income" ? "income" : "expense";
  const dueOn = parseOptionalDate(formData.get("dueOn"));
  const accountId = nonEmptyString(formData.get("accountId"));
  if (!label || amount <= 0 || !dueOn) return;
  const id = await savePlannedCashEvent({ label, amount, direction, dueOn, accountId });
  await writeAuditLog({ actorUserId: user.id, eventType: "planned_event.saved", entityType: "planned_cash_event", entityId: id, details: { label, amount, direction, dueOn, accountId } });
  revalidatePath("/planning");
  revalidatePath("/dashboard");
}

export async function removeOneOffCashEvent(formData: FormData) {
  const user = await requireMutableUser();
  const id = String(formData.get("eventId") ?? "");
  if (!id) return;
  await deletePlannedCashEvent(id);
  await writeAuditLog({ actorUserId: user.id, eventType: "planned_event.deleted", entityType: "planned_cash_event", entityId: id, details: {} });
  revalidatePath("/planning");
  revalidatePath("/dashboard");
}

export async function skipOneForecastOccurrence(formData: FormData) {
  const user = await requireMutableUser();
  const eventKey = String(formData.get("eventKey") ?? "");
  const label = String(formData.get("label") ?? "").trim();
  const occurrenceDate = parseOptionalDate(formData.get("occurrenceDate"));
  if (!eventKey || !label || !occurrenceDate) return;
  await skipForecastEvent({ eventKey, label, occurrenceDate });
  await writeAuditLog({ actorUserId: user.id, eventType: "forecast_event.skipped", entityType: "forecast_event", entityId: eventKey, details: { label, occurrenceDate } });
  revalidatePath("/planning");
  revalidatePath("/dashboard");
}

/** "Deze keer ander bedrag": skips this occurrence and adds a linked one-off with the same label, date and account. */
export async function overrideForecastOccurrence(formData: FormData) {
  const user = await requireMutableUser();
  const eventKey = String(formData.get("eventKey") ?? "");
  const label = String(formData.get("label") ?? "").trim();
  const occurrenceDate = parseOptionalDate(formData.get("occurrenceDate"));
  const amount = parseAmount(formData.get("amount"));
  const direction = formData.get("direction") === "income" ? "income" : "expense";
  const accountId = String(formData.get("accountId") ?? "").trim() || undefined;
  if (!eventKey || !label || !occurrenceDate || amount <= 0) return;
  const plannedId = await overrideForecastEventRecord({ eventKey, label, occurrenceDate, amount, direction, accountId });
  await writeAuditLog({ actorUserId: user.id, eventType: "forecast_event.overridden", entityType: "forecast_event", entityId: eventKey, details: { label, occurrenceDate, amount, direction, accountId: accountId ?? null, plannedEventId: plannedId } });
  revalidatePath("/planning");
  revalidatePath("/dashboard");
}

export async function makeForecastEventOneOff(formData: FormData) {
  const user = await requireMutableUser();
  const sourceType = String(formData.get("sourceType") ?? "");
  const sourceId = String(formData.get("sourceId") ?? "");
  const label = String(formData.get("label") ?? "").trim();
  const amount = parseAmount(formData.get("amount"));
  const direction = formData.get("direction") === "income" ? "income" : "expense";
  const dueOn = parseOptionalDate(formData.get("dueOn"));
  if (!sourceId || !label || amount <= 0 || !dueOn || (sourceType !== "income" && sourceType !== "expense")) return;
  const plannedId = await savePlannedCashEvent({ label, amount, direction, dueOn });
  if (sourceType === "income") await ignoreRecurringIncomeCandidate({ candidateId: sourceId, label });
  if (sourceType === "expense") await archiveFixedExpense(sourceId);
  await writeAuditLog({ actorUserId: user.id, eventType: "forecast_event.made_one_off", entityType: "planned_cash_event", entityId: plannedId, details: { sourceType, sourceId, label, amount, direction, dueOn } });
  revalidatePath("/planning");
  revalidatePath("/dashboard");
  revalidatePath("/vaste-lasten");
}

export async function undoSkippedForecastOccurrence(formData: FormData) {
  const user = await requireMutableUser();
  const eventKey = String(formData.get("eventKey") ?? "");
  if (!eventKey) return;
  await restoreForecastEvent(eventKey);
  await writeAuditLog({ actorUserId: user.id, eventType: "forecast_event.restored", entityType: "forecast_event", entityId: eventKey, details: {} });
  revalidatePath("/planning");
  revalidatePath("/dashboard");
}

export async function toggleAccountExcludeFromImport(formData: FormData) {
  const user = await requireMutableUser();
  const accountId = String(formData.get("accountId") ?? "").trim();
  if (!accountId) return;

  const result = await toggleAccountImportExclusion(accountId);
  await writeAuditLog({
    eventType: "account.toggle_exclude_import",
    entityType: "account",
    entityId: accountId,
    details: result ? { excluded: result.excluded, deletedTransactions: result.deletedTransactions } : {},
    actorUserId: user.id,
  });
  revalidatePath("/");
  revalidatePath("/dashboard");
  revalidatePath("/rekeningen");
  revalidatePath("/transacties");
  revalidatePath("/categoriseren");
  revalidatePath("/rapportages");
  revalidatePath("/vermogen");
}
