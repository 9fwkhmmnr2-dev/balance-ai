import type {
  FinanceAlgorithmAnalysis,
  FinanceAlgorithmInput,
  FinanceAlgorithmInsight,
  FinanceCommitmentInput,
  FinanceConfidence,
  FinanceCurrencySummary,
} from "./types";

const roundMoney = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
const isValidAmount = (value: number) => Number.isFinite(value) && value >= 0;
const isCurrency = (value: string) => /^[A-Z]{3}$/.test(value);

function monthlyIncome(profile: NonNullable<FinanceAlgorithmInput["profile"]>) {
  const amount = profile.typicalIncome;
  if (profile.payFrequency === "none") {
    return { amount: 0, basis: "no_income_reported" as const };
  }
  if (amount === null || !isValidAmount(amount) || profile.payFrequency === "variable" || profile.payFrequency === "not_set") {
    return { amount: null, basis: "not_estimable" as const };
  }

  const factors: Record<"monthly" | "biweekly" | "weekly" | "daily", number> = {
    monthly: 1,
    biweekly: 26 / 12,
    weekly: 52 / 12,
    daily: 365 / 12,
  };
  const factor = factors[profile.payFrequency as keyof typeof factors];
  return { amount: roundMoney(amount * factor), basis: profile.payFrequency === "monthly" ? "reported_monthly" as const : "normalized_frequency" as const };
}

function monthlyCommitment(commitment: FinanceCommitmentInput): number | null {
  if (!isValidAmount(commitment.amount)) return null;
  const factor = commitment.frequency === "weekly" ? 52 / 12 : commitment.frequency === "yearly" ? 1 / 12 : 1;
  const amount = commitment.amount * factor;
  return Number.isFinite(amount) ? roundMoney(amount) : null;
}

function summarizeCommitments(commitments: FinanceCommitmentInput[]): FinanceCurrencySummary[] {
  const summaries = new Map<string, FinanceCurrencySummary>();

  for (const commitment of commitments) {
    if (!commitment.isActive || !isCurrency(commitment.currency)) continue;
    const monthly = monthlyCommitment(commitment);
    if (monthly === null) continue;

    const summary = summaries.get(commitment.currency) ?? {
      currency: commitment.currency,
      knownMonthlyCommitments: 0,
      exactMonthlyCommitments: 0,
      approximateMonthlyCommitments: 0,
      activeCommitmentCount: 0,
    };
    summary.knownMonthlyCommitments = roundMoney(summary.knownMonthlyCommitments + monthly);
    if (commitment.amountType === "approximate") {
      summary.approximateMonthlyCommitments = roundMoney(summary.approximateMonthlyCommitments + monthly);
    } else {
      summary.exactMonthlyCommitments = roundMoney(summary.exactMonthlyCommitments + monthly);
    }
    summary.activeCommitmentCount += 1;
    summaries.set(commitment.currency, summary);
  }

  return [...summaries.values()].sort((a, b) => a.currency.localeCompare(b.currency));
}

function createInsight(input: Omit<FinanceAlgorithmInsight, "requiresUserConfirmation">): FinanceAlgorithmInsight {
  return { ...input, requiresUserConfirmation: true };
}

function rankInsights(insights: FinanceAlgorithmInsight[], priorities: string[] = []) {
  const preferred: Record<FinanceAlgorithmInsight["kind"], string[]> = {
    cashflow_review: ["debt_management", "expense_organization", "cost_reduction"],
    data_gap: ["expense_organization"],
    goal_follow_up: ["saving", "purchase_planning"],
  };
  return [...insights].sort((a, b) => {
    const score = (item: FinanceAlgorithmInsight) => {
      const index = priorities.findIndex((priority) => preferred[item.kind].includes(priority));
      return index === -1 ? priorities.length + 1 : index;
    };
    return score(a) - score(b);
  });
}

/**
 * Deterministic first-pass analysis.
 * It does not write data, move money, infer purchase intent, or mix currencies.
 */
export function analyzeFinance(input: FinanceAlgorithmInput): FinanceAlgorithmAnalysis {
  const analyzedAt = input.analyzedAt ?? new Date().toISOString();
  const profile = input.profile;
  const insights: FinanceAlgorithmInsight[] = [];
  const missing: string[] = [];
  const caveats: string[] = [];

  if (!profile) {
    missing.push("perfil_financiero");
  }

  const income = profile ? monthlyIncome(profile) : { amount: null, basis: "not_estimable" as const };
  const incomeCurrency = profile && isCurrency(profile.currency) ? profile.currency : null;
  if (profile && !incomeCurrency) missing.push("moneda_de_ingresos");
  if (income.basis === "not_estimable") missing.push("ingresos_mensuales_estimables");

  const activeCommitments = input.commitments.filter((item) => item.isActive);
  const validCommitments = activeCommitments.filter((item) => isValidAmount(item.amount) && isCurrency(item.currency));
  const invalidCommitmentCount = activeCommitments.length - validCommitments.length;
  if (invalidCommitmentCount > 0) {
    caveats.push("Hay compromisos incompletos o inválidos que no se incluyeron en los cálculos.");
  }
  if (validCommitments.some((item) => item.amountType === "approximate")) {
    caveats.push("Parte de los compromisos se informó con importes aproximados.");
  }
  if (validCommitments.some((item) => item.costType === "variable")) {
    caveats.push("Los compromisos variables se normalizan según su frecuencia, pero su importe puede cambiar.");
  }

  const currencies = summarizeCommitments(validCommitments);
  const sameCurrencySummary = incomeCurrency ? currencies.find((item) => item.currency === incomeCurrency) ?? {
    currency: incomeCurrency,
    knownMonthlyCommitments: 0,
    exactMonthlyCommitments: 0,
    approximateMonthlyCommitments: 0,
    activeCommitmentCount: 0,
  } : null;

  let cashflow: FinanceAlgorithmAnalysis["cashflow"] = null;
  if (income.amount !== null && incomeCurrency && sameCurrencySummary) {
    const beforeUnlistedExpenses = roundMoney(income.amount - sameCurrencySummary.knownMonthlyCommitments);
    cashflow = {
      currency: incomeCurrency,
      knownMonthlyCommitments: sameCurrencySummary.knownMonthlyCommitments,
      amountBeforeUnlistedExpenses: beforeUnlistedExpenses,
      status: beforeUnlistedExpenses < 0 ? "commitments_exceed_reported_income" : "nonnegative_before_unlisted_expenses",
    };

    if (beforeUnlistedExpenses < 0) {
      insights.push(createInsight({
        id: "review-known-commitments",
        kind: "cashflow_review",
        priority: "high",
        title: "Conviene revisar los compromisos registrados",
        explanation: "Los compromisos mensuales conocidos superan el ingreso mensual informado en esta moneda. Revisá que los importes y frecuencias estén actualizados antes de tomar decisiones.",
        currency: incomeCurrency,
        amount: Math.abs(beforeUnlistedExpenses),
        confidence: validCommitments.some((item) => item.amountType === "approximate") ? "limited" : "moderate",
        evidence: [
          "Ingreso mensual estimado a partir de la frecuencia informada.",
          "Suma de compromisos activos expresados en la misma moneda.",
        ],
        limitations: [
          "No incluye gastos cotidianos sin importe registrado.",
          "No convierte monedas ni estima ingresos variables.",
          "No demuestra por sí solo una situación de déficit real.",
        ],
      }));
    } else {
      caveats.push("El importe restante es anterior a gastos no registrados; no representa dinero disponible ni capacidad de ahorro.");
      if (income.amount > 0 && sameCurrencySummary.knownMonthlyCommitments > 0) {
        const commitmentShare = sameCurrencySummary.knownMonthlyCommitments / income.amount;
        if (commitmentShare >= 0.65) {
          insights.push(createInsight({
            id: "high-commitment-share",
            kind: "cashflow_review",
            priority: commitmentShare >= 0.85 ? "high" : "medium",
            title: "Los compromisos ocupan una parte importante del ingreso",
            explanation: `Los compromisos registrados equivalen al ${Math.round(commitmentShare * 100)}% del ingreso mensual informado en ${incomeCurrency}. El importe restante todavía debe cubrir gastos cotidianos y otros costos no registrados.`,
            currency: incomeCurrency,
            amount: sameCurrencySummary.knownMonthlyCommitments,
            confidence: validCommitments.some((item) => item.amountType === "approximate") ? "limited" : "moderate",
            evidence: [
              "Ingreso mensual normalizado según la frecuencia declarada.",
              "Suma de compromisos activos convertidos a la moneda base cuando hubo cotización válida.",
            ],
            limitations: [
              "No incluye gastos cotidianos sin importe registrado.",
              "No demuestra por sí solo que exista un déficit.",
              "Las cotizaciones de otras monedas son referencias indicativas.",
            ],
          }));
        }
      }
    }
  } else if (income.amount !== null && incomeCurrency && currencies.some((item) => item.currency !== incomeCurrency)) {
    cashflow = null;
    caveats.push("No se compararon compromisos en otras monedas con los ingresos: no se aplican conversiones cambiarias.");
  }

  if (!profile || !profile.expenseCategories?.length) {
    missing.push("categorias_de_gastos");
    insights.push(createInsight({
      id: "complete-expense-categories",
      kind: "data_gap",
      priority: "medium",
      title: "Completá las categorías de gastos",
      explanation: "Con las categorías de gastos registradas, el análisis podrá identificar mejor qué información falta para evaluar tu organización financiera.",
      confidence: "limited",
      evidence: ["No se encontraron categorías de gastos en el perfil disponible."],
      limitations: ["Las categorías por sí solas no incluyen importes ni permiten calcular gastos mensuales."],
    }));
  }

  const accountCurrencies: Record<string, number> = {};
  for (const account of input.accounts ?? []) {
    if (!account.isArchived && isCurrency(account.currency)) {
      accountCurrencies[account.currency] = (accountCurrencies[account.currency] ?? 0) + 1;
    }
  }
  const activeAccountCount = Object.values(accountCurrencies).reduce((sum, count) => sum + count, 0);

  const nowDate = new Date(analyzedAt);
  const recentStart = new Date(nowDate.getTime() - 30 * 86400000);
  const previousStart = new Date(nowDate.getTime() - 60 * 86400000);
  const movementSummaries = new Map<string, {
    currency: string; recentIncome: number; recentExpenses: number;
    previousIncome: number; previousExpenses: number;
    recentMovementCount: number; previousMovementCount: number;
  }>();
  for (const movement of input.movements ?? []) {
    if (!isCurrency(movement.currency) || !isValidAmount(movement.amount)) continue;
    const date = new Date(`${movement.movementDate}T00:00:00.000Z`);
    if (Number.isNaN(date.getTime()) || date < previousStart || date > nowDate) continue;
    const summary = movementSummaries.get(movement.currency) ?? {
      currency: movement.currency, recentIncome: 0, recentExpenses: 0,
      previousIncome: 0, previousExpenses: 0,
      recentMovementCount: 0, previousMovementCount: 0,
    };
    const recent = date >= recentStart;
    if (recent) {
      if (movement.type === "income") summary.recentIncome = roundMoney(summary.recentIncome + movement.amount);
      else summary.recentExpenses = roundMoney(summary.recentExpenses + movement.amount);
      summary.recentMovementCount += 1;
    } else {
      if (movement.type === "income") summary.previousIncome = roundMoney(summary.previousIncome + movement.amount);
      else summary.previousExpenses = roundMoney(summary.previousExpenses + movement.amount);
      summary.previousMovementCount += 1;
    }
    movementSummaries.set(movement.currency, summary);
  }

  for (const summary of movementSummaries.values()) {
    if (summary.previousExpenses > 0 && summary.recentMovementCount >= 3 && summary.previousMovementCount >= 3) {
      const change = (summary.recentExpenses - summary.previousExpenses) / summary.previousExpenses;
      if (change >= 0.3) {
        insights.push(createInsight({
          id: `expense-trend-${summary.currency}`,
          kind: "cashflow_review",
          priority: change >= 0.5 ? "high" : "medium",
          title: "Los gastos registrados aumentaron",
          explanation: `Los gastos registrados en ${summary.currency} durante los últimos 30 días aumentaron un ${Math.round(change * 100)}% frente a los 30 días anteriores. Revisá las categorías y movimientos antes de decidir si necesitás ajustar algo.`,
          currency: summary.currency,
          amount: roundMoney(summary.recentExpenses - summary.previousExpenses),
          confidence: "moderate",
          evidence: [
            `Gastos últimos 30 días: ${summary.recentExpenses} ${summary.currency}.`,
            `Gastos 30 días anteriores: ${summary.previousExpenses} ${summary.currency}.`,
            "Comparación basada en movimientos registrados y en la misma moneda.",
          ],
          limitations: [
            "No incluye gastos que no estén registrados en FINANCE.TRACK.",
            "Una variación no identifica por sí sola su causa ni implica que exista un problema.",
            "No se mezclan monedas diferentes.",
          ],
        }));
      }
    }
  }

  const goalSummaries = (input.goals ?? []).map((goal) => {
    const targetAmount = isValidAmount(goal.targetAmount) ? goal.targetAmount : 0;
    const contributedAmount = isValidAmount(goal.contributedAmount) ? goal.contributedAmount : 0;
    const remainingAmount = roundMoney(Math.max(0, targetAmount - contributedAmount));
    const progressPercent = targetAmount > 0
      ? Math.min(100, roundMoney((contributedAmount / targetAmount) * 100))
      : 0;
    const targetDate = goal.targetDate ?? null;
    let daysUntilTarget: number | null = null;
    let requiredMonthlyContribution: number | null = null;
    if (targetDate && /^\\d{4}-\\d{2}-\\d{2}$/.test(targetDate)) {
      const target = new Date(`${targetDate}T00:00:00.000Z`);
      if (!Number.isNaN(target.getTime())) {
        daysUntilTarget = Math.ceil((target.getTime() - Date.UTC(
          nowDate.getUTCFullYear(), nowDate.getUTCMonth(), nowDate.getUTCDate(),
        )) / 86400000);
        if (remainingAmount > 0 && daysUntilTarget > 0) {
          requiredMonthlyContribution = roundMoney(remainingAmount / (daysUntilTarget / 30.4375));
        }
      }
    }
    return {
      id: goal.id,
      title: goal.title,
      currency: goal.currency,
      targetAmount,
      contributedAmount: roundMoney(contributedAmount),
      remainingAmount,
      progressPercent,
      contributionCount: Math.max(0, Math.floor(goal.contributionCount || 0)),
      targetDate,
      daysUntilTarget,
      requiredMonthlyContribution,
      status: goal.status,
      lastContributionDate: goal.lastContributionDate ?? null,
    };
  });

  for (const goal of goalSummaries.filter((item) => item.status === "active")) {
    if (goal.targetAmount > 0 && goal.remainingAmount === 0) {
      insights.push(createInsight({
        id: `goal-target-reached-${goal.id}`,
        kind: "goal_follow_up",
        priority: "low",
        title: `El objetivo “${goal.title}” alcanzó el monto`,
        explanation: `Los aportes registrados suman ${goal.contributedAmount} ${goal.currency}, igualando o superando el objetivo de ${goal.targetAmount} ${goal.currency}. Revisá si querés actualizar su estado.`,
        currency: goal.currency,
        amount: goal.contributedAmount,
        confidence: "moderate",
        evidence: [
          `Aportes registrados: ${goal.contributionCount}.`,
          `Progreso calculado: ${goal.progressPercent}%.`,
        ],
        limitations: ["VERA no cambia el estado del objetivo ni modifica los aportes."],
      }));
    } else if (goal.remainingAmount > 0 && goal.daysUntilTarget !== null && goal.daysUntilTarget < 0) {
      insights.push(createInsight({
        id: `goal-date-passed-${goal.id}`,
        kind: "goal_follow_up",
        priority: "high",
        title: `Revisá la fecha del objetivo “${goal.title}”`,
        explanation: `La fecha objetivo ya pasó y todavía quedan ${goal.remainingAmount} ${goal.currency} según los aportes registrados. Podés revisar el plazo o el objetivo; VERA no cambiará nada automáticamente.`,
        currency: goal.currency,
        amount: goal.remainingAmount,
        confidence: "moderate",
        evidence: [
          `Monto acumulado: ${goal.contributedAmount} de ${goal.targetAmount} ${goal.currency}.`,
          `Fecha objetivo: ${goal.targetDate}.`,
        ],
        limitations: ["El cálculo solo contempla aportes cargados en FINANCE.TRACK.", "No estima capacidad de ahorro ni recomienda un aporte automático."],
      }));
    } else if (goal.remainingAmount > 0 && goal.daysUntilTarget !== null && goal.daysUntilTarget <= 30) {
      insights.push(createInsight({
        id: `goal-deadline-near-${goal.id}`,
        kind: "goal_follow_up",
        priority: "medium",
        title: `Se acerca la fecha del objetivo “${goal.title}”`,
        explanation: `Faltan ${goal.daysUntilTarget} día(s) para la fecha objetivo y quedan ${goal.remainingAmount} ${goal.currency} por reunir. El aporte mensual teórico para llegar a esa fecha sería de ${goal.requiredMonthlyContribution ?? 0} ${goal.currency}, sin evaluar si es asequible.`,
        currency: goal.currency,
        amount: goal.remainingAmount,
        confidence: "moderate",
        evidence: [
          `Monto acumulado: ${goal.contributedAmount} de ${goal.targetAmount} ${goal.currency}.`,
          `Aportes registrados: ${goal.contributionCount}.`,
          `Fecha objetivo: ${goal.targetDate}.`,
        ],
        limitations: ["El aporte mensual es una división matemática del saldo pendiente por el tiempo restante.", "No evalúa ingresos, gastos ni capacidad real de ahorro.", "No realiza aportes ni modifica la fecha."],
      }));
    }
  }
  if (goalSummaries.length > 0) {
    caveats.push("El progreso de objetivos se calcula con aportes registrados y se mantiene en la moneda propia de cada objetivo; no se mezclan monedas.");
  }

  if (input.preferences?.personalizationEnabled === false) {
    insights.length = 0;
  } else {
    const intensity = input.preferences?.alertIntensity ?? "balanced";
    const allowed = intensity === "important_only"
      ? ["high"]
      : intensity === "balanced"
        ? ["high", "medium"]
        : ["high", "medium", "low"];
    const visible = insights.filter((item) => allowed.includes(item.priority));
    insights.splice(0, insights.length, ...rankInsights(visible, input.preferences?.priorities));
  }

  caveats.push("El análisis de movimientos cubre como máximo los últimos 60 días disponibles y solo incluye datos registrados; no representa gastos que no se hayan cargado.");
  if (input.preferences?.crossModuleDataConsent !== true) {
    caveats.push("No se consultaron cuentas, movimientos ni objetivos porque no está habilitado el consentimiento de datos entre módulos.");
  }

  const confidence: FinanceConfidence = missing.length > 1 || caveats.length > 1
    ? "limited"
    : missing.length === 0 && caveats.length === 0
      ? "high"
      : "moderate";

  return {
    version: "1.2.0",
    analyzedAt,
    status: missing.length > 0 ? "incomplete" : "ready",
    income: {
      monthlyEstimate: income.amount,
      currency: incomeCurrency,
      basis: income.basis,
    },
    accounts: { activeCount: activeAccountCount, currencies: accountCurrencies },
    movements: { windowDays: 30, summaries: [...movementSummaries.values()].sort((a, b) => a.currency.localeCompare(b.currency)) },
    goals: goalSummaries,
    currencies,
    cashflow,
    dataQuality: { confidence, missing, caveats },
    insights,
  };
}
