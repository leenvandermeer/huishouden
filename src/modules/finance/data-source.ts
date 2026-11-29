import type { FinanceDataset } from "./bank-import";
import { getBusinessSalaryCapFromDatabase, getFinanceDatasetFromDatabase, getFinanceMetadataFromDatabase, getFixedExpensesFromDatabase, getRecurringIncomesFromDatabase } from "./repository";

export async function getFinanceDataset(): Promise<FinanceDataset> {
  return getFinanceDatasetFromDatabase();
}

export async function getFinanceMetadata(): Promise<Omit<FinanceDataset, "transactions">> {
  return getFinanceMetadataFromDatabase();
}

export async function getFixedExpenses() {
  return getFixedExpensesFromDatabase();
}

export async function getRecurringIncomes() {
  return getRecurringIncomesFromDatabase();
}

export async function getBusinessSalaryCap() {
  return getBusinessSalaryCapFromDatabase();
}
