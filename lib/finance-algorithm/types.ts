export type FinanceAlgorithmMode = "automatic" | "on-demand" | "follow-up" | "deep";
export type FinancePriority = "saving" | "expense_organization" | "debt_management" | "cost_reduction" | "purchase_planning";
export type FinanceAlertIntensity = "important_only" | "balanced" | "detailed";
export type FinanceOperationType = "saving_plan" | "expense_review" | "debt_review" | "purchase_planning" | "price_tracking" | "goal_follow_up";
export type FinanceConfidence = "limited" | "moderate" | "high";

export type FinanceAlgorithmPreferences = {
  mode?: FinanceAlgorithmMode;
  priorities?: FinancePriority[];
  alertIntensity?: FinanceAlertIntensity;
  interests?: string[];
  operationTypes?: FinanceOperationType[];
  personalizationEnabled?: boolean;
  aiAssistanceConsent?: boolean;
  crossModuleDataConsent?: boolean;
  adaptiveLearningConsent?: boolean;
};

export type FinanceProfileInput = {
  payFrequency: "monthly" | "biweekly" | "weekly" | "daily" | "variable" | "none" | "not_set";
  typicalIncome: number | null;
  currency: string;
  protectedReserveAmount?: number | null;
  protectedReserveCurrency?: string | null;
  expenseCategories?: string[];
};

export type FinanceCommitmentInput = {
  id: string;
  name: string;
  amount: number;
  currency: string;
  frequency: "weekly" | "monthly" | "yearly";
  amountType: "exact" | "approximate";
  costType: "fixed" | "variable";
  isActive: boolean;
};

export type FinanceGoalInput = {
  id: string;
  title: string;
  targetAmount: number;
  currency: string;
  targetDate?: string | null;
  status: "active" | "paused" | "completed" | "archived";
  contributedAmount: number;
  contributionCount: number;
  firstContributionDate?: string | null;
  lastContributionDate?: string | null;
};

export type FinanceAccountInput = {
  id: string;
  currency: string;
  isArchived: boolean;
};

export type FinanceMovementInput = {
  id: string;
  type: "income" | "expense";
  amount: number;
  currency: string;
  category: string;
  movementDate: string;
};

export type FinanceAlgorithmInput = {
  profile: FinanceProfileInput | null;
  commitments: FinanceCommitmentInput[];
  goals?: FinanceGoalInput[];
  accounts?: FinanceAccountInput[];
  movements?: FinanceMovementInput[];
  preferences?: FinanceAlgorithmPreferences;
  analyzedAt?: string;
};

export type FinanceCurrencySummary = {
  currency: string;
  knownMonthlyCommitments: number;
  exactMonthlyCommitments: number;
  approximateMonthlyCommitments: number;
  activeCommitmentCount: number;
};

export type FinanceMovementSummary = {
  currency: string;
  recentIncome: number;
  recentExpenses: number;
  previousIncome: number;
  previousExpenses: number;
  recentMovementCount: number;
  previousMovementCount: number;
};

export type FinanceGoalSummary = {
  id: string;
  title: string;
  currency: string;
  targetAmount: number;
  contributedAmount: number;
  remainingAmount: number;
  progressPercent: number;
  contributionCount: number;
  targetDate: string | null;
  daysUntilTarget: number | null;
  requiredMonthlyContribution: number | null;
  status: "active" | "paused" | "completed" | "archived";
  lastContributionDate: string | null;
};

export type FinanceAlgorithmInsight = {
  id: string;
  kind: "cashflow_review" | "data_gap" | "goal_follow_up";
  priority: "low" | "medium" | "high";
  title: string;
  explanation: string;
  currency?: string;
  amount?: number;
  confidence: FinanceConfidence;
  evidence: string[];
  limitations: string[];
  requiresUserConfirmation: true;
};

export type FinanceAlgorithmAnalysis = {
  version: "1.2.0";
  analyzedAt: string;
  status: "ready" | "incomplete";
  income: {
    monthlyEstimate: number | null;
    currency: string | null;
    basis: "reported_monthly" | "normalized_frequency" | "not_estimable" | "no_income_reported";
  };
  accounts: {
    activeCount: number;
    currencies: Record<string, number>;
  };
  movements: {
    windowDays: 30;
    summaries: FinanceMovementSummary[];
  };
  goals: FinanceGoalSummary[];
  currencies: FinanceCurrencySummary[];
  cashflow: {
    currency: string;
    knownMonthlyCommitments: number;
    amountBeforeUnlistedExpenses: number;
    status: "commitments_exceed_reported_income" | "nonnegative_before_unlisted_expenses" | "not_comparable";
  } | null;
  dataQuality: {
    confidence: FinanceConfidence;
    missing: string[];
    caveats: string[];
  };
  insights: FinanceAlgorithmInsight[];
};
