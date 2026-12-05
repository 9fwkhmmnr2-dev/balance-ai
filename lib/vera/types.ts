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

export type VeraConversationInput = {
  messages: VeraMessage[];
  financialContext?: VeraFinancialContext;
  memories?: VeraMemory[];
};

import type { FinanceAlgorithmAnalysis } from "@/lib/finance-algorithm/types";

export type VeraFinancialContext = {
  currency: string;
  currencyConversion?: {
    baseCurrency: string;
    basis: "indicative";
    rates: Record<string, { rate: number; source: string; updatedAt: string | null; stale: boolean; marketClosed?: boolean }>;
    unavailableCurrencies: string[];
    convertedMovementCount: number;
    originalMovementCount: number;
  };
  period: "daily" | "weekly" | "monthly" | "yearly";
  income: number;
  expenses: number;
  netBalance: number;
  movementsCount: number;
  categoryTotals: Array<{ category: string; amount: number }>;
  algorithmAnalysis?: FinanceAlgorithmAnalysis;
  profile?: {
    payFrequency: string;
    typicalIncome: number | null;
    incomeSources: string[];
    expenseCategories: string[];
    protectedReserveAmount: number | null;
    protectedReserveCurrency: string | null;
  };
  accounts?: Array<{ name: string; type: string; currency: string; balance: number; baseCurrency?: string; balanceInBaseCurrency?: number | null; conversionSource?: string | null; conversionUpdatedAt?: string | null; archived: boolean }>;
  commitments?: Array<{ name: string; category: string; amount: number; currency: string; frequency: string; dueDate: string | null; baseCurrency?: string; amountInBaseCurrency?: number | null; conversionSource?: string | null; conversionUpdatedAt?: string | null }>;
  transfers?: Array<{ date: string; amount: number; currency: string; baseCurrency?: string; amountInBaseCurrency?: number | null; conversionSource?: string | null; fromAccount: string; toAccount: string }>;
  previousPeriod?: {
    from: string;
    to: string;
    income: number;
    expenses: number;
    netBalance: number;
    movementsCount: number;
    categoryTotals: Array<{ category: string; amount: number }>;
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
    baseCurrency?: string;
    targetAmountInBaseCurrency?: number | null;
    savedAmountInBaseCurrency?: number | null;
    remainingAmountInBaseCurrency?: number | null;
    conversionSource?: string | null;
    conversionUpdatedAt?: string | null;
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
    healthRating: "Excelente" | "Saludable" | "Estable" | "Ajustada" | "Crítica" | "Datos insuficientes";
    savingsRatePercent: number | null;
    expenseCoverageMonths: number | null;
  };
  decisionSimulation?: {
    type: "purchase";
    item: string;
    amount: number;
    currency: string;
    currentLiquidBalance: number | null;
    liquidBalanceAfterCashPurchase: number | null;
    monthlySurplusAverage: number;
    projections: Array<{ months: 3 | 6 | 12; baselineLiquidBalance: number | null; purchaseScenarioLiquidBalance: number | null; difference: number | null; differencePercent: number | null }>;
    assumptions: string[];
  };
  organizerTasks?: Array<{
    title: string;
    description: string | null;
    status: "pending" | "in_progress" | "completed" | "cancelled";
    priority: "low" | "normal" | "high";
    dueDate: string | null;
    workspaceName: string;
  }>;
  followUps?: Array<{
    title: string;
    description: string;
    status: "pending" | "in_progress" | "snoozed";
    priority: "low" | "normal" | "high";
    dueAt: string | null;
    sourceModule: string | null;
  }>;
  notifications?: Array<{
    notificationType: string;
    title: string;
    body: string;
    severity: string;
    status: "unread";
    sourceModule: string | null;
    createdAt: string;
  }>;
  recurringRules?: Array<{
    title: string;
    eventType: "income" | "expense";
    amount: number;
    currency: string;
    category: string;
    frequency: string;
    nextDueDate: string;
    endDate: string | null;
  }>;
  automaticRecurringMovements?: Array<{
    recurringRuleId: string;
    type: "income" | "expense";
    amount: number;
    currency: string;
    movementDate: string;
  }>;
  organizer?: {
    workspace: { name: string; type: "personal" | "business"; businessProfile: "freelancer" | "venture" | "company" | null; description: string | null };
    asOfDate: string;
    currentMonth: string;
    currencyTotals: Array<{ currency: string; income: number; expenses: number; net: number; movementCount: number }>;
    clients: Array<{ name: string; status: string }>;
    projects: Array<{ title: string; client: string; status: string; currency: string; agreedAmount: number | null; recordedIncome: number; recordedExpenses: number; recordedResult: number; paymentDueDate: string | null; totalsWindow: string }>;
    commitments: Array<{ title: string; type: string; amount: number; currency: string; category: string; dueDate: string; status: string }>;
    budgets: Array<{ category: string; currency: string; monthStart: string; limit: number; spent: number; remaining: number }>;
    recurringRules: Array<{ title: string; type: string; amount: number; currency: string; category: string; frequency: string; nextDueDate: string }>;
    businessOperations?: {
      suppliers: Array<{ name: string; category: string; status: string }>;
      recentOperations: Array<{
        type: string; description: string; amount: number; currency: string; category: string; date: string;
        project: string | null; client: string | null; supplier: string | null;
      }>;
      accounts: Array<{
        type: "receivable" | "payable"; title: string; amount: number; paid: number; remaining: number;
        currency: string; dueDate: string; status: string; client: string | null; supplier: string | null; project: string | null;
      }>;
    } | null;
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
