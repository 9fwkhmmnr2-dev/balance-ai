export type VeraRole = "user" | "model";

export type VeraMessage = {
  role: VeraRole;
  content: string;
};

export type VeraMemory = {
  category: "goal" | "preference" | "important_detail";
  content: string;
  details: Record<string, string | number | boolean | null>;
};

export type VeraSimulatorContext = {
  baseCurrency: string;
  selectedMonth: number;
  scenarios: Array<{ title: string; type: string; amount: number; currency: string; frequency: string; horizon: number; impact: number; projectedBalance: number }>;
  timelinePoints: Array<{ month: number; baseline: number; scenario: number }>;
};

export type VeraConversationInput = {
  messages: VeraMessage[];
  financialContext?: VeraFinancialContext;
  memories?: VeraMemory[];
};

import type { FinanceAlgorithmAnalysis } from "@/lib/finance-algorithm/types";

export type VeraFinancialContext = {
  currency: string;
  period: "daily" | "weekly" | "monthly" | "yearly";
  income: number;
  expenses: number;
  netBalance: number;
  movementsCount: number;
  categoryTotals: Array<{ category: string; amount: number }>;
  currencyBreakdown?: Array<{ currency: string; income: number; expenses: number; netBalance: number; movementsCount: number; convertedIncome: number | null; convertedExpenses: number | null }>;
  unconvertedMovementsCount?: number;
  exchangeRates?: Array<{ currency: string; rateToBase: number; purchaseRateToBase: number; source: string; updatedAt: string | null; stale: boolean }>;
  unavailableCurrencies?: string[];
  simulator?: VeraSimulatorContext;
  algorithmAnalysis?: FinanceAlgorithmAnalysis;
  profile?: {
    payFrequency: string;
    typicalIncome: number | null;
    incomeSources: string[];
    expenseCategories: string[];
    protectedReserveAmount: number | null;
    protectedReserveCurrency: string | null;
  };
  accounts?: Array<{ name: string; type: string; currency: string; balance: number; archived: boolean }>;
  commitments?: Array<{ name: string; category: string; amount: number; currency: string; frequency: string; dueDate: string | null }>;
  transfers?: Array<{ date: string; amount: number; currency: string; fromAccount: string; toAccount: string }>;
  previousPeriod?: {
    from: string;
    to: string;
    income: number;
    expenses: number;
    netBalance: number;
    movementsCount: number;
    categoryTotals: Array<{ category: string; amount: number }>;
    currencyBreakdown?: Array<{ currency: string; income: number; expenses: number; netBalance: number; movementsCount: number; convertedIncome: number | null; convertedExpenses: number | null }>;
    unconvertedMovementsCount?: number;
  };
  goals?: Array<{
    title: string;
    currency: string;
    targetAmount: number;
    savedAmount: number;
    remainingAmount: number;
    progressPercent: number;
    targetDate: string | null;
    status: "active" | "paused" | "completed";
    contributionCount: number;
  }>;
  experience?: "standard" | "plus";
  financialPosition?: {
    currency: string;
    liquidBalance: number | null;
    monthlyIncomeAverage: number;
    monthlyExpensesAverage: number;
    monthlySurplusAverage: number;
    sampleDays: number;
    accountsCount: number;
    balanceComplete: boolean;
    unconvertedMovementsCount?: number;
    healthRating: "Excelente" | "Saludable" | "Estable" | "Ajustada" | "Crítica" | "Datos insuficientes";
    savingsRatePercent: number | null;
    expenseCoverageMonths: number | null;
  };
  decisionSimulation?: {
    type: "purchase";
    item: string;
    amount: number;
    currency: string;
    baseCurrency: string;
    amountInBase: number | null;
    currentLiquidBalance: number | null;
    liquidBalanceAfterCashPurchase: number | null;
    monthlySurplusAverage: number;
    projections: Array<{ months: 3 | 6 | 12; baselineLiquidBalance: number | null; purchaseScenarioLiquidBalance: number | null; difference: number | null; differencePercent: number | null }>;
    assumptions: string[];
  };
};

export type VeraProviderResponse = {
  text: string;
  provider: "gemini" | "local";
  model: string;
};

export interface VeraProvider {
  generate(input: VeraConversationInput): Promise<VeraProviderResponse>;
}
