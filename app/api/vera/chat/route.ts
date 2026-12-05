import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { assertVeraProviderConfigured, getVeraProvider } from "@/lib/vera/provider";
import { getFinancePlanAccess } from "@/lib/server/gold-access";
import { checkVeraAiEligibility } from "@/lib/server/vera-ai-eligibility";
import { analyzeFinance } from "@/lib/finance-algorithm/engine";
import { loadFinanceCurrencyRates } from "@/lib/finance-currency/rates";
import type { FinanceAlgorithmPreferences, FinanceCommitmentInput, FinanceGoalInput, FinanceProfileInput, FinancePriority, FinanceOperationType } from "@/lib/finance-algorithm/types";

import type { VeraMessage, VeraFinancialContext, VeraMemory } from "@/lib/vera/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 35;

type Period = "daily" | "weekly" | "monthly" | "yearly";
type MovementRow = {
  type: "income" | "expense";
  amount: number | string;
  category: string | null;
  currency: string;
  movement_date: string;
};

function buenosAiresToday() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Argentina/Buenos_Aires",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function startDate(period: Period, today: string) {
  const [year, month, day] = today.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (period === "weekly") date.setUTCDate(date.getUTCDate() - 6);
  if (period === "monthly") date.setUTCDate(1);
  if (period === "yearly") date.setUTCMonth(0, 1);
  return date.toISOString().slice(0, 10);
}

function previousStartDate(period: Period, currentFrom: string) {
  const [year, month, day] = currentFrom.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (period === "daily") date.setUTCDate(date.getUTCDate() - 1);
  if (period === "weekly") date.setUTCDate(date.getUTCDate() - 7);
  if (period === "monthly") date.setUTCMonth(date.getUTCMonth() - 1);
  if (period === "yearly") date.setUTCFullYear(date.getUTCFullYear() - 1);
  return date.toISOString().slice(0, 10);
}

function summarizeMovements(movements: MovementRow[]) {
  const income = movements.filter((item) => item.type === "income")
    .reduce((sum, item) => sum + Number(item.amount), 0);
  const expenses = movements.filter((item) => item.type === "expense")
    .reduce((sum, item) => sum + Number(item.amount), 0);
  const categories = new Map<string, number>();
  movements.filter((item) => item.type === "expense").forEach((item) => {
    const category = item.category?.trim() || "Sin categoría";
    categories.set(category, (categories.get(category) ?? 0) + Number(item.amount));
  });
  return {
    income,
    expenses,
    netBalance: income - expenses,
    movementsCount: movements.length,
    categoryTotals: Array.from(categories, ([category, amount]) => ({ category, amount }))
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 8),
  };
}

function detectPurchase(messages: VeraMessage[]) {
  const userMessages = messages.filter((message) => message.role === "user").map((message) => message.content);
  const combined = userMessages.join("\n");
  const intent = /\b(compr(?:a|ar|é|o)|adquirir|heladera|notebook|televisor|celular|mueble|electrodoméstico)\b/i.test(combined);
  if (!intent) return null;
  const match = combined.match(/(?:compr(?:a|ar|é|o)|adquirir|heladera|notebook|televisor|celular|mueble|electrodoméstico)[^$\d]{0,100}(?:\$\s*)?(\d{1,3}(?:[.,]\d{3})+|\d{6,})(?:,\d{1,2})?/i);
  if (!match?.[1]) return null;
  const amount = Number(match[1].replace(/\D/g, ""));
  if (!Number.isSafeInteger(amount) || amount <= 0) return null;
  const itemMatch = combined.match(/(?:compra de|comprar|adquirir)\s+(?:un|una|el|la)?\s*([^$,\.\n]{2,48}?)(?:\s+(?:por|de)\s+\$?\s*\d|[,\.\n]|$)/i);
  return { amount, item: itemMatch?.[1]?.trim() || "compra indicada" };
}

function rateFinancialHealth(input: {
  income: number; expenses: number; liquidBalance: number | null; sampleDays: number; movementCount: number;
}) {
  if (input.sampleDays < 60 || input.movementCount < 6 || input.income <= 0) return {
    label: "Datos insuficientes" as const, savingsRatePercent: null, expenseCoverageMonths: null,
  };
  const surplus = input.income - input.expenses;
  const savingsRatePercent = (surplus / input.income) * 100;
  const expenseCoverageMonths = input.liquidBalance !== null && input.expenses > 0
    ? input.liquidBalance / input.expenses : null;
  let label: "Excelente" | "Saludable" | "Estable" | "Ajustada" | "Crítica";
  if (surplus < 0 && (expenseCoverageMonths === null || expenseCoverageMonths < 1)) label = "Crítica";
  else if (surplus < 0 || savingsRatePercent < 5 || (expenseCoverageMonths !== null && expenseCoverageMonths < 1)) label = "Ajustada";
  else if (savingsRatePercent >= 25 && expenseCoverageMonths !== null && expenseCoverageMonths >= 6) label = "Excelente";
  else if (savingsRatePercent >= 15 && expenseCoverageMonths !== null && expenseCoverageMonths >= 3) label = "Saludable";
  else label = "Estable";
  return { label, savingsRatePercent, expenseCoverageMonths };
}

function isPeriod(value: unknown): value is Period {
  return value === "daily" || value === "weekly" || value === "monthly" || value === "yearly";
}

function isMessages(value: unknown): value is VeraMessage[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 32) return false;
  return value.every((item) =>
    item &&
    (item.role === "user" || item.role === "model") &&
    typeof item.content === "string" &&
    item.content.trim().length > 0 &&
    item.content.length <= 3000
  ) && value[0].role === "user" && value[value.length - 1].role === "user";
}

function extractComputerAmount(message: string, allowUnlabeledAmount = false) {
  const normalized = message.trim();
  if (!normalized) return null;

  // Aceptamos una cifra sola porque VERA puede haber pedido el precio en otro chat.
  const isAmountOnly =
    /^(?:\$\s*)?\d{1,3}(?:[.,]\d{3})+(?:,\d{1,2})?(?:\s*(?:ars|pesos?))?$/i.test(normalized) ||
    /^(?:\$\s*)?\d{6,}(?:,\d{1,2})?(?:\s*(?:ars|pesos?))?$/i.test(normalized);
  const hasPriceCue = /\b(una de|precio|presupuesto|sale|cuesta|vale|valor|es de)\b/i.test(normalized);
  if (!isAmountOnly && !hasPriceCue && !allowUnlabeledAmount) return null;

  const match = normalized.match(/(?:\$\s*)?(\d{1,3}(?:[.,]\d{3})+|\d{6,})(?:,\d{1,2})?/);
  const digits = match?.[1].replace(/\D/g, "");
  const amount = digits ? Number(digits) : null;
  return amount && Number.isSafeInteger(amount) && amount > 0 ? amount : null;
}

function extractComputerGoal(messages: VeraMessage[], hasExistingGoal: boolean) {
  const userMessages = messages.filter((message) => message.role === "user").map((message) => message.content);
  const combined = userMessages.join("\n").toLocaleLowerCase("es");
  const explicitlyMentionsGoal =
    /\b(computadora|pc|ordenador|notebook|laptop)\b/.test(combined) &&
    /\b(ahorrar|ahorro|comprar|comprarme|quiero una|quiero comprar|objetivo)\b/.test(combined);

  if (!explicitlyMentionsGoal && !hasExistingGoal) return null;

  // Si el objetivo ya existe, asociamos un precio enviado en un mensaje separado.
  const latestUserMessage = userMessages[userMessages.length - 1] ?? "";
  const amount = explicitlyMentionsGoal
    ? userMessages.map((message) => extractComputerAmount(message, true)).find((value) => value !== null) ?? null
    : extractComputerAmount(latestUserMessage);

  return {
    memoryKey: "goal:computer_purchase",
    category: "goal" as const,
    content: "Ahorrar para comprar una computadora",
    details: amount !== null ? { target_amount: amount, currency: "ARS" } : {},
  };
}

export async function POST(request: Request) {
  let refundReservedCredit: (() => Promise<void>) | null = null;
  try {
    const authorization = request.headers.get("authorization") || "";
    const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
    if (!token) {
      return NextResponse.json({ error: "Tu sesión no está disponible. Volvé a iniciar sesión." }, { status: 401 });
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!supabaseUrl || !supabaseAnonKey) {
      return NextResponse.json({ error: "El servicio financiero no está configurado." }, { status: 503 });
    }

    const supabase = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const { data: authData, error: authError } = await supabase.auth.getUser(token);
    if (authError || !authData.user) {
      return NextResponse.json({ error: "Tu sesión venció. Volvé a iniciar sesión." }, { status: 401 });
    }
    const eligibility = await checkVeraAiEligibility(supabase, authData.user.id);
    if (!eligibility.allowed) return NextResponse.json({ error: eligibility.error }, { status: eligibility.status });

    // La conversación general de VERA permanece en el espacio Personal.
    // Las consultas del espacio Empresas usan /api/vera/organizer y su contexto aislado.
    let { data: personalWorkspace, error: personalWorkspaceError } = await supabase
      .from("finance_organizer_workspaces")
      .select("id")
      .eq("user_id", authData.user.id)
      .eq("workspace_type", "personal")
      .maybeSingle();
    if (personalWorkspaceError) throw personalWorkspaceError;
    if (!personalWorkspace) {
      const { data: createdWorkspace, error: createWorkspaceError } = await supabase
        .from("finance_organizer_workspaces")
        .insert({ user_id: authData.user.id, name: "Personal", workspace_type: "personal", is_default: true })
        .select("id")
        .single();
      if (createWorkspaceError) throw createWorkspaceError;
      personalWorkspace = createdWorkspace;
    }
    const personalWorkspaceId = personalWorkspace.id;

    const body: unknown = await request.json();
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "La solicitud no es válida." }, { status: 400 });
    }
    const input = body as { messages?: unknown; period?: unknown; mode?: unknown };
    const requestedMode = input.mode === "planner" || input.mode === "agent" ? input.mode : "copilot";
    const modePlanAccess = await getFinancePlanAccess(supabase, authData.user.id);
    if (!modePlanAccess.isPlus) {
      return NextResponse.json({ error: "Copilot, Planner y Agent forman parte de VERA PLUS. Actualizá tu plan para usar los tres modos." }, { status: 403 });
    }
    if (!isMessages(input.messages) || !isPeriod(input.period)) {
      return NextResponse.json({ error: "La conversación no tiene un formato válido." }, { status: 400 });
    }
    const validatedMessages = input.messages as VeraMessage[];

    // Verificamos la conexión antes de leer o guardar memoria financiera.
    assertVeraProviderConfigured();

    // Recuperamos el objetivo existente antes de detectar nuevos datos.
    const { data: existingGoal, error: existingGoalError } = await supabase
      .from("vera_memories")
      .select("details")
      .eq("user_id", authData.user.id)
      .eq("memory_key", "goal:computer_purchase")
      .maybeSingle();
    if (existingGoalError) throw existingGoalError;

    // Guardamos el objetivo si se menciona explícitamente o si se aporta
    // un precio separado y ya existe ese objetivo para este usuario.
    const detectedGoal = extractComputerGoal(input.messages, Boolean(existingGoal));
    if (detectedGoal) {
      const existingDetails =
        existingGoal?.details &&
        typeof existingGoal.details === "object" &&
        !Array.isArray(existingGoal.details)
          ? existingGoal.details as Record<string, unknown>
          : {};
      const mergedDetails = { ...existingDetails, ...detectedGoal.details };

      const { error: memoryWriteError } = await supabase
        .from("vera_memories")
        .upsert({
          user_id: authData.user.id,
          memory_key: detectedGoal.memoryKey,
          category: detectedGoal.category,
          content: detectedGoal.content,
          details: mergedDetails,
          updated_at: new Date().toISOString(),
        }, { onConflict: "user_id,memory_key" });
      if (memoryWriteError) throw memoryWriteError;
    }

    const { data: memoryRows, error: memoriesError } = await supabase
      .from("vera_memories")
      .select("category, content, details")
      .eq("user_id", authData.user.id)
      .order("updated_at", { ascending: false })
      .limit(20);
    if (memoriesError) throw memoriesError;
    const memories = (memoryRows ?? []) as VeraMemory[];

    const { data: profile, error: profileError } = await supabase
      .from("financial_profiles")
      .select("currency, default_currency, pay_frequency, typical_income, income_sources, expense_categories, protected_reserve_amount, protected_reserve_currency")
      .eq("user_id", authData.user.id)
      .maybeSingle();
    if (profileError) throw profileError;

    const preferredCurrency = typeof profile?.default_currency === "string" ? profile.default_currency : typeof profile?.currency === "string" ? profile.currency : "ARS";
    const currency = /^[A-Z]{3}$/.test(preferredCurrency) ? preferredCurrency : "ARS";
    const today = buenosAiresToday();
    const from = startDate(input.period, today);
    const planAccess = await getFinancePlanAccess(supabase, authData.user.id);
    const isPlus = planAccess.isPlus;
    if (!isPlus && input.messages.length > 12) {
      return NextResponse.json({ error: "El historial extendido de VERA requiere FINANCE PLUS." }, { status: 403 });
    }
    const previousFrom = previousStartDate(input.period, from);
    const previousToDate = new Date(`${from}T00:00:00.000Z`);
    previousToDate.setUTCDate(previousToDate.getUTCDate() - 1);
    const previousTo = previousToDate.toISOString().slice(0, 10);

    const { data: rows, error: movementError } = await supabase
      .from("movements")
      .select("type, amount, category, currency, movement_date")
      .eq("user_id", authData.user.id)
      .eq("workspace_id", personalWorkspaceId)
      .gte("movement_date", isPlus ? previousFrom : from)
      .lte("movement_date", today)
      .order("movement_date", { ascending: false })
      .limit(5000);
    if (movementError) throw movementError;

    const rawMovements = (rows ?? []) as MovementRow[];
    const movementCurrencies = [...new Set(rawMovements.map((item) => item.currency).filter((value) => typeof value === "string"))];
    const currencyConversion = await loadFinanceCurrencyRates(currency, movementCurrencies, request.url);
    const allMovements = rawMovements.flatMap((item) => {
      const rate = currencyConversion.rates[item.currency];
      const amount = Number(item.amount);
      if (!rate || !Number.isFinite(amount)) return [];
      return [{ ...item, amount: amount * rate.rate }];
    });
    const movements = allMovements.filter((item) => item.movement_date >= from);
    const currentSummary = summarizeMovements(movements);
    const previousMovements = isPlus
      ? allMovements.filter((item) => item.movement_date >= previousFrom && item.movement_date <= previousTo)
      : [];
    const previousSummary = isPlus ? summarizeMovements(previousMovements) : null;

    let financialPosition: VeraFinancialContext["financialPosition"];
    let decisionSimulation: VeraFinancialContext["decisionSimulation"];
    if (isPlus) {
      const sixMonthsAgo = new Date(`${today}T00:00:00.000Z`);
      sixMonthsAgo.setUTCDate(sixMonthsAgo.getUTCDate() - 179);
      const positionFrom = sixMonthsAgo.toISOString().slice(0, 10);
      const [{ data: accountRows, error: accountError }, { data: balanceRows, error: balanceError }] = await Promise.all([
        supabase.from("financial_accounts").select("id, currency, initial_balance, is_archived").eq("user_id", authData.user.id).eq("is_archived", false),
        supabase.from("movements").select("account_id, type, amount, currency, movement_date").eq("user_id", authData.user.id).eq("workspace_id", personalWorkspaceId).gte("movement_date", "2000-01-01").lte("movement_date", today).order("movement_date", { ascending: true }).limit(10000),
      ]);
      if (accountError) throw accountError;
      if (balanceError) throw balanceError;

      const accounts = accountRows ?? [];
      const accountCurrencies = new Map(accounts.map((account) => [account.id, account.currency]));
      const balances = new Map<string, number>(accounts.map((account) => [account.id, Number(account.initial_balance)]));
      const accountMovements = balanceRows ?? [];
      accountMovements.forEach((movement) => {
        if (!movement.account_id || !balances.has(movement.account_id) ||
            movement.currency !== accountCurrencies.get(movement.account_id)) return;
        balances.set(movement.account_id, (balances.get(movement.account_id) ?? 0) + (movement.type === "income" ? 1 : -1) * Number(movement.amount));
      });
      const accountRateSet = await loadFinanceCurrencyRates(currency, accounts.map((account) => account.currency), request.url);
      let convertedAccountCount = 0;
      const liquidBalanceTotal = accounts.reduce((sum, account) => {
        const rate = accountRateSet.rates[account.currency];
        if (!rate) return sum;
        convertedAccountCount += 1;
        return sum + (balances.get(account.id) ?? 0) * rate.rate;
      }, 0);
      const liquidBalance = convertedAccountCount ? liquidBalanceTotal : null;
      const recentMovements = accountMovements.filter((movement) => movement.movement_date >= positionFrom && Boolean(movement.account_id) && movement.currency === accountCurrencies.get(movement.account_id!)).flatMap((movement) => {
        const rate = accountRateSet.rates[movement.currency];
        const amount = Number(movement.amount);
        return rate && Number.isFinite(amount) ? [{ ...movement, amount: amount * rate.rate }] : [];
      });
      const oldest = recentMovements[0]?.movement_date;
      const sampleDays = oldest
        ? Math.max(1, Math.min(180, Math.ceil((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${oldest}T00:00:00Z`)) / 86400000) + 1))
        : 0;
      const sampleMonths = Math.max(1, sampleDays / 30);
      const recentIncome = recentMovements.filter((movement) => movement.type === "income").reduce((sum, movement) => sum + Number(movement.amount), 0);
      const recentExpenses = recentMovements.filter((movement) => movement.type === "expense").reduce((sum, movement) => sum + Number(movement.amount), 0);
      const monthlyIncomeAverage = recentIncome / sampleMonths;
      const monthlyExpensesAverage = recentExpenses / sampleMonths;
      const health = rateFinancialHealth({
        income: monthlyIncomeAverage,
        expenses: monthlyExpensesAverage,
        liquidBalance,
        sampleDays,
        movementCount: recentMovements.length,
      });
      financialPosition = {
        currency,
        liquidBalance,
        monthlyIncomeAverage,
        monthlyExpensesAverage,
        monthlySurplusAverage: monthlyIncomeAverage - monthlyExpensesAverage,
        sampleDays,
        accountsCount: accounts.length,
        balanceComplete: accountMovements.length < 10000 && convertedAccountCount === accounts.length,
        healthRating: health.label,
        savingsRatePercent: health.savingsRatePercent,
        expenseCoverageMonths: health.expenseCoverageMonths,
      };

      const purchase = detectPurchase(input.messages);
      if (purchase) {
        decisionSimulation = {
          type: "purchase",
          item: purchase.item,
          amount: purchase.amount,
          currency,
          currentLiquidBalance: liquidBalance,
          liquidBalanceAfterCashPurchase: liquidBalance === null ? null : liquidBalance - purchase.amount,
          monthlySurplusAverage: monthlyIncomeAverage - monthlyExpensesAverage,
          projections: ([3, 6, 12] as const).map((months) => {
            const baseline = liquidBalance === null ? null : liquidBalance + (monthlyIncomeAverage - monthlyExpensesAverage) * months;
            const scenario = liquidBalance === null ? null : liquidBalance - purchase.amount + (monthlyIncomeAverage - monthlyExpensesAverage) * months;
            return {
              months,
              baselineLiquidBalance: baseline,
              purchaseScenarioLiquidBalance: scenario,
              difference: baseline === null || scenario === null ? null : scenario - baseline,
              differencePercent: baseline === null || scenario === null || baseline === 0 ? null : ((scenario - baseline) / Math.abs(baseline)) * 100,
            };
          }),
          assumptions: [
            "Compra pagada al contado en el momento inicial.",
            "El promedio mensual de ingresos y gastos recientes se mantiene durante la proyección.",
            "No se incluyen intereses, cuotas, inflación, depreciación, deudas ni costos adicionales no informados.",
            "El saldo de cuentas no representa el patrimonio neto completo: no incluye efectivo externo, bienes ni pasivos no registrados.",
          ],
        };
      }
    }

    let goalContext: NonNullable<VeraFinancialContext["goals"]> | undefined;
    const goalProgressById = new Map<string, { contributedAmount: number; contributionCount: number }>();
    const { data: goalRows, error: goalRowsError } = await supabase
      .from("financial_goals")
      .select("id, title, target_amount, currency, target_date, status")
      .eq("user_id", authData.user.id)
      .neq("status", "archived")
      .order("updated_at", { ascending: false })
      .limit(20);

    if (goalRowsError && !["42P01", "PGRST205"].includes(goalRowsError.code || "")) throw goalRowsError;
    if (!goalRowsError) {
      const goalIds = (goalRows ?? []).map((goal) => goal.id);
      let goalMovementRows: Array<{ goal_id: string; type: "income" | "expense"; amount: number | string; status: "pending" | "posted" | "cancelled" }> = [];
      if (goalIds.length) {
        const { data, error } = await supabase
          .from("financial_goal_movements")
          .select("goal_id, type, amount, status")
          .eq("user_id", authData.user.id)
          .in("goal_id", goalIds);
        if (error && !["42P01", "PGRST205"].includes(error.code || "")) throw error;
        if (!error) goalMovementRows = (data ?? []) as typeof goalMovementRows;
      }

      goalContext = (goalRows ?? []).map((goal) => {
        const movements = goalMovementRows.filter((entry) => entry.goal_id === goal.id);
        const posted = movements.filter((entry) => entry.status === "posted");
        const targetAmount = Number(goal.target_amount);
        const savedAmount = posted.reduce((sum, entry) =>
          sum + (entry.type === "income" ? Number(entry.amount) : -Number(entry.amount)), 0);
        const normalizedSavedAmount = Math.max(0, savedAmount);
        goalProgressById.set(goal.id, {
          contributedAmount: normalizedSavedAmount,
          contributionCount: posted.length,
        });
        return {
          title: goal.title,
          currency: goal.currency,
          targetAmount,
          savedAmount: normalizedSavedAmount,
          remainingAmount: Math.max(0, targetAmount - normalizedSavedAmount),
          progressPercent: Math.min(100, Math.max(0, Math.round((normalizedSavedAmount / targetAmount) * 1000) / 10)),
          targetDate: goal.target_date,
          status: goal.status as "active" | "paused" | "completed",
          contributionCount: posted.length,
        };
      });
    }

    const [{ data: accountContextRows, error: accountContextError }, { data: commitmentRows, error: commitmentError }, { data: transferContextRows, error: transferContextError }, { data: accountMovementRows, error: accountMovementError }, { data: preferenceRow, error: preferenceError }] = await Promise.all([
      supabase.from("financial_accounts").select("id, name, type, currency, initial_balance, is_archived").eq("user_id", authData.user.id).order("created_at", { ascending: true }).limit(200),
      supabase.from("financial_commitments").select("id, name, category, amount, currency, frequency, due_date, amount_type, cost_type, is_active").eq("user_id", authData.user.id).eq("is_active", true).order("due_date", { ascending: true }).limit(100),
      supabase.from("account_transfers").select("from_account_id, to_account_id, amount, currency, created_at").eq("user_id", authData.user.id).order("created_at", { ascending: false }).limit(100),
      supabase.from("movements").select("account_id, type, amount, currency").eq("user_id", authData.user.id).eq("workspace_id", personalWorkspaceId).not("account_id", "is", null).limit(10000),
      supabase.from("finance_algorithm_preferences").select("algorithm_mode, priorities, alert_intensity, operation_types, interests, personalization_enabled, ai_assistance_consent, cross_module_data_consent, adaptive_learning_consent").eq("user_id", authData.user.id).maybeSingle(),
    ]);
    if (accountContextError) throw accountContextError;
    if (commitmentError) throw commitmentError;
    if (transferContextError) throw transferContextError;
    if (accountMovementError) throw accountMovementError;
    if (preferenceError) throw preferenceError;

    // VERA solo recibe seguimientos y alertas si la persona habilitó
    // asistencia de IA y el intercambio de información entre módulos.
    let organizerTasks: NonNullable<VeraFinancialContext["organizerTasks"]> = [];
    let followUps: NonNullable<VeraFinancialContext["followUps"]> = [];
    let trackingNotifications: NonNullable<VeraFinancialContext["notifications"]> = [];
    let centralRecurringRules: NonNullable<VeraFinancialContext["recurringRules"]> = [];
    let automaticRecurringMovements: NonNullable<VeraFinancialContext["automaticRecurringMovements"]> = [];
    if (preferenceRow?.ai_assistance_consent === true && preferenceRow?.cross_module_data_consent === true) {
      const [organizerTasksResult, followUpsResult, notificationsResult, recurringRulesResult, automaticMovementsResult] = await Promise.all([
        supabase.from("finance_organizer_tasks")
          .select("title, description, status, priority, due_date")
          .eq("user_id", authData.user.id)
          .eq("workspace_id", personalWorkspaceId)
          .in("status", ["pending", "in_progress", "completed"])
          .order("updated_at", { ascending: false })
          .limit(50),
        supabase.from("finance_followups")
          .select("title, description, status, priority, due_at, source_module")
          .eq("user_id", authData.user.id)
          .in("status", ["pending", "in_progress", "snoozed"])
          .order("due_at", { ascending: true, nullsFirst: false })
          .limit(12),
        supabase.from("finance_notifications")
          .select("notification_type, title, body, severity, status, source_module, created_at")
          .eq("user_id", authData.user.id)
          .eq("status", "unread")
          .order("created_at", { ascending: false })
          .limit(10),
        supabase.from("finance_recurring_rules")
          .select("title, event_type, amount, currency, category, frequency, next_due_date, end_date")
          .eq("user_id", authData.user.id)
          .eq("is_active", true)
          .order("next_due_date", { ascending: true })
          .limit(100),
        supabase.from("movements")
          .select("recurring_rule_id, type, amount, currency, movement_date")
          .eq("user_id", authData.user.id)
          .eq("workspace_id", personalWorkspaceId)
          .not("recurring_rule_id", "is", null)
          .order("movement_date", { ascending: false })
          .limit(100),
      ]);
      const missingTableCodes = ["42P01", "PGRST205"];
      if (organizerTasksResult.error && !missingTableCodes.includes(organizerTasksResult.error.code || "")) throw organizerTasksResult.error;
      if (!organizerTasksResult.error) {
        organizerTasks = (organizerTasksResult.data ?? []).map((item) => ({
          title: item.title,
          description: item.description,
          status: item.status as "pending" | "in_progress" | "completed" | "cancelled",
          priority: item.priority as "low" | "normal" | "high",
          dueDate: item.due_date,
          workspaceName: "Personal",
        }));
      }
      if (followUpsResult.error && !missingTableCodes.includes(followUpsResult.error.code || "")) throw followUpsResult.error;
      if (notificationsResult.error && !missingTableCodes.includes(notificationsResult.error.code || "")) throw notificationsResult.error;
      if (recurringRulesResult.error && !missingTableCodes.includes(recurringRulesResult.error.code || "")) throw recurringRulesResult.error;
      if (automaticMovementsResult.error && !missingTableCodes.includes(automaticMovementsResult.error.code || "")) throw automaticMovementsResult.error;
      if (!followUpsResult.error) {
        followUps = (followUpsResult.data ?? []).map((item) => ({
          title: item.title,
          description: item.description,
          status: item.status as "pending" | "in_progress" | "snoozed",
          priority: item.priority as "low" | "normal" | "high",
          dueAt: item.due_at,
          sourceModule: item.source_module,
        }));
      }
      if (!notificationsResult.error) {
        trackingNotifications = (notificationsResult.data ?? []).map((item) => ({
          notificationType: item.notification_type,
          title: item.title,
          body: item.body,
          severity: item.severity,
          status: "unread" as const,
          sourceModule: item.source_module,
          createdAt: item.created_at,
        }));
      }
      if (!recurringRulesResult.error) {
        centralRecurringRules = (recurringRulesResult.data ?? []).map((item) => ({
          title: item.title,
          eventType: item.event_type as "income" | "expense",
          amount: Number(item.amount),
          currency: item.currency,
          category: item.category,
          frequency: item.frequency,
          nextDueDate: item.next_due_date,
          endDate: item.end_date,
        }));
      }
      if (!automaticMovementsResult.error) {
        automaticRecurringMovements = (automaticMovementsResult.data ?? []).map((item) => ({
          recurringRuleId: item.recurring_rule_id,
          type: item.type as "income" | "expense",
          amount: Number(item.amount),
          currency: item.currency,
          movementDate: item.movement_date,
        }));
      }
    }

    const contextCurrencies = [
      ...movementCurrencies,
      ...(accountContextRows ?? []).map((item) => item.currency),
      ...(commitmentRows ?? []).map((item) => item.currency),
      ...(transferContextRows ?? []).map((item) => item.currency),
      ...(goalContext ?? []).map((item) => item.currency),
      ...centralRecurringRules.map((item) => item.currency),
      ...automaticRecurringMovements.map((item) => item.currency),
    ];
    const contextCurrencyConversion = await loadFinanceCurrencyRates(currency, contextCurrencies, request.url);

    const accountNames = new Map((accountContextRows ?? []).map((account) => [account.id, account.name]));
    const accountCurrencies = new Map((accountContextRows ?? []).map((account) => [account.id, account.currency]));
    const accountBalances = new Map((accountContextRows ?? []).map((account) => [account.id, Number(account.initial_balance)]));
    (accountMovementRows ?? []).forEach((movement) => {
      if (!movement.account_id || !accountBalances.has(movement.account_id)) return;
      // Cada saldo se calcula únicamente con movimientos de la moneda de esa cuenta.
      if (movement.currency !== accountCurrencies.get(movement.account_id)) return;
      accountBalances.set(movement.account_id, (accountBalances.get(movement.account_id) ?? 0) + (movement.type === "income" ? 1 : -1) * Number(movement.amount));
    });
    (transferContextRows ?? []).forEach((transfer) => {
      if (accountBalances.has(transfer.from_account_id) && transfer.currency === accountCurrencies.get(transfer.from_account_id)) {
        accountBalances.set(transfer.from_account_id, (accountBalances.get(transfer.from_account_id) ?? 0) - Number(transfer.amount));
      }
      if (accountBalances.has(transfer.to_account_id) && transfer.currency === accountCurrencies.get(transfer.to_account_id)) {
        accountBalances.set(transfer.to_account_id, (accountBalances.get(transfer.to_account_id) ?? 0) + Number(transfer.amount));
      }
    });
    const accountContext = (accountContextRows ?? []).map((account) => {
      const balance = accountBalances.get(account.id) ?? Number(account.initial_balance);
      const rate = contextCurrencyConversion.rates[account.currency];
      return {
        name: account.name,
        type: account.type,
        currency: account.currency,
        balance,
        baseCurrency: currency,
        balanceInBaseCurrency: rate ? balance * rate.rate : null,
        conversionSource: rate?.source ?? null,
        conversionUpdatedAt: rate?.updatedAt ?? null,
        archived: account.is_archived,
      };
    });
    const commitmentContext = (commitmentRows ?? []).map((item) => {
      const amount = Number(item.amount);
      const rate = contextCurrencyConversion.rates[item.currency];
      return {
        name: item.name, category: item.category, amount,
        currency: item.currency, frequency: item.frequency, dueDate: item.due_date,
        baseCurrency: currency,
        amountInBaseCurrency: rate && Number.isFinite(amount) ? amount * rate.rate : null,
        conversionSource: rate?.source ?? null,
        conversionUpdatedAt: rate?.updatedAt ?? null,
      };
    });

    const allowed = <T extends string>(value: unknown, values: readonly T[]): T[] =>
      Array.isArray(value) ? value.filter((item): item is T => typeof item === "string" && values.includes(item as T)) : [];
    const algorithmProfile: FinanceProfileInput | null = profile ? {
      payFrequency: ["monthly", "biweekly", "weekly", "daily", "variable", "none", "not_set"].includes(profile.pay_frequency)
        ? profile.pay_frequency as FinanceProfileInput["payFrequency"] : "not_set",
      typicalIncome: profile.typical_income == null ? null : Number(profile.typical_income) * (contextCurrencyConversion.rates[profile.currency]?.rate ?? 1),
      currency: contextCurrencyConversion.rates[profile.currency] ? currency : profile.currency,
      protectedReserveAmount: profile.protected_reserve_amount == null ? null : Number(profile.protected_reserve_amount),
      protectedReserveCurrency: profile.protected_reserve_currency,
      expenseCategories: Array.isArray(profile.expense_categories) ? profile.expense_categories : [],
    } : null;
    const algorithmCommitments: FinanceCommitmentInput[] = (commitmentRows ?? []).flatMap((item) => {
      if (!["weekly", "monthly", "yearly"].includes(item.frequency) ||
          !["exact", "approximate"].includes(item.amount_type) ||
          !["fixed", "variable"].includes(item.cost_type)) return [];
      return [{
        id: item.id, name: item.name,
        amount: Number(item.amount) * (contextCurrencyConversion.rates[item.currency]?.rate ?? 1),
        currency: contextCurrencyConversion.rates[item.currency] ? currency : item.currency,
        frequency: item.frequency as FinanceCommitmentInput["frequency"],
        amountType: item.amount_type as FinanceCommitmentInput["amountType"],
        costType: item.cost_type as FinanceCommitmentInput["costType"],
        isActive: item.is_active,
      }];
    });
    const algorithmGoals: FinanceGoalInput[] = (goalRows ?? []).flatMap((item) => {
      if (!["active", "paused", "completed", "archived"].includes(item.status)) return [];
      const progress = goalProgressById.get(item.id);
      return [{
        id: item.id, title: item.title, targetAmount: Number(item.target_amount), currency: item.currency,
        targetDate: item.target_date, status: item.status as FinanceGoalInput["status"],
        contributedAmount: progress?.contributedAmount ?? 0,
        contributionCount: progress?.contributionCount ?? 0,
      }];
    });
    const algorithmPreferences: FinanceAlgorithmPreferences | undefined = preferenceRow ? {
      mode: ["automatic", "on-demand", "follow-up", "deep"].includes(preferenceRow.algorithm_mode)
        ? preferenceRow.algorithm_mode as FinanceAlgorithmPreferences["mode"] : "on-demand",
      priorities: allowed<FinancePriority>(preferenceRow.priorities, ["saving", "expense_organization", "debt_management", "cost_reduction", "purchase_planning"]),
      alertIntensity: ["important_only", "balanced", "detailed"].includes(preferenceRow.alert_intensity)
        ? preferenceRow.alert_intensity as FinanceAlgorithmPreferences["alertIntensity"] : "balanced",
      operationTypes: allowed<FinanceOperationType>(preferenceRow.operation_types, ["saving_plan", "expense_review", "debt_review", "purchase_planning", "price_tracking", "goal_follow_up"]),
      interests: Array.isArray(preferenceRow.interests) ? preferenceRow.interests : [],
      personalizationEnabled: preferenceRow.personalization_enabled,
      aiAssistanceConsent: preferenceRow.ai_assistance_consent,
      crossModuleDataConsent: preferenceRow.cross_module_data_consent,
      adaptiveLearningConsent: preferenceRow.adaptive_learning_consent,
    } : undefined;
    const algorithmAnalysis = analyzeFinance({
      profile: algorithmProfile,
      commitments: algorithmCommitments,
      goals: algorithmGoals,
      preferences: algorithmPreferences,
    });
    const transferContext = (transferContextRows ?? []).map((item) => {
      const amount = Number(item.amount);
      const rate = contextCurrencyConversion.rates[item.currency];
      return {
        date: item.created_at.slice(0, 10),
        amount,
        currency: item.currency,
        baseCurrency: currency,
        amountInBaseCurrency: rate && Number.isFinite(amount) ? amount * rate.rate : null,
        conversionSource: rate?.source ?? null,
        fromAccount: accountNames.get(item.from_account_id) ?? "Cuenta de origen",
        toAccount: accountNames.get(item.to_account_id) ?? "Cuenta de destino",
      };
    });
    const tomorrow = new Date(`${today}T00:00:00-03:00`);
    tomorrow.setDate(tomorrow.getDate() + 1);
    const currentTransferQuery = supabase.from("account_transfers").select("id", { count: "exact", head: true })
      .eq("user_id", authData.user.id).eq("currency", currency)
      .gte("created_at", `${from}T00:00:00-03:00`).lt("created_at", tomorrow.toISOString());
    const previousTransferQuery = supabase.from("account_transfers").select("id", { count: "exact", head: true })
      .eq("user_id", authData.user.id).eq("currency", currency)
      .gte("created_at", `${previousFrom}T00:00:00-03:00`).lt("created_at", `${from}T00:00:00-03:00`);
    const [{ count: currentTransfersCount, error: currentTransferCountError }, { count: previousTransfersCount, error: previousTransferCountError }] = await Promise.all([
      currentTransferQuery,
      isPlus ? previousTransferQuery : Promise.resolve({ count: 0, error: null }),
    ]);
    if (currentTransferCountError) throw currentTransferCountError;
    if (previousTransferCountError) throw previousTransferCountError;
    currentSummary.movementsCount += currentTransfersCount ?? 0;
    if (previousSummary) previousSummary.movementsCount += previousTransfersCount ?? 0;
    const profileContext = {
      payFrequency: profile?.pay_frequency ?? "not_set",
      typicalIncome: profile?.typical_income == null ? null : Number(profile.typical_income),
      incomeSources: Array.isArray(profile?.income_sources) ? profile.income_sources : [],
      expenseCategories: Array.isArray(profile?.expense_categories) ? profile.expense_categories : [],
      protectedReserveAmount: profile?.protected_reserve_amount == null ? null : Number(profile.protected_reserve_amount),
      protectedReserveCurrency: profile?.protected_reserve_currency ?? null,
    };

    const financialContext: VeraFinancialContext = {
      currency,
      currencyConversion: {
        ...contextCurrencyConversion,
        unavailableCurrencies: [...new Set([...contextCurrencyConversion.unavailableCurrencies, ...movementCurrencies.filter((code) => !contextCurrencyConversion.rates[code])])],
        convertedMovementCount: allMovements.length,
        originalMovementCount: rawMovements.length,
      },
      period: input.period,
      ...currentSummary,
      profile: profileContext,
      algorithmAnalysis,
      accounts: accountContext,
      commitments: commitmentContext,
      transfers: transferContext,
      ...(organizerTasks.length ? { organizerTasks } : {}),\n      ...(followUps.length ? { followUps } : {}),
      ...(trackingNotifications.length ? { notifications: trackingNotifications } : {}),
      ...(centralRecurringRules.length ? { recurringRules: centralRecurringRules } : {}),
      ...(automaticRecurringMovements.length ? { automaticRecurringMovements } : {}),
      ...(goalContext ? { goals: goalContext.map((goal) => {
        const rate = contextCurrencyConversion.rates[goal.currency];
        return {
          ...goal,
          baseCurrency: currency,
          targetAmountInBaseCurrency: rate ? goal.targetAmount * rate.rate : null,
          savedAmountInBaseCurrency: rate ? goal.savedAmount * rate.rate : null,
          remainingAmountInBaseCurrency: rate ? goal.remainingAmount * rate.rate : null,
          conversionSource: rate?.source ?? null,
          conversionUpdatedAt: rate?.updatedAt ?? null,
        };
      }) } : {}),
      experience: isPlus ? "plus" : "standard",
      ...(financialPosition ? { financialPosition } : {}),
      ...(decisionSimulation ? { decisionSimulation } : {}),
      ...(previousSummary ? {
        previousPeriod: {
          from: previousFrom,
          to: previousTo,
          ...previousSummary,
        },
      } : {}),
    };

    const provider = getVeraProvider();
    const { data: creditData, error: creditError } = await supabase.rpc("claim_vera_message_credit");
    if (creditError || !creditData || typeof creditData !== "object") {
      throw new Error("VERA_USAGE_UNAVAILABLE");
    }
    const credit = creditData as {
      allowed?: boolean;
      plan?: "free" | "plus";
      remaining?: number;
      dailyAllowance?: number;
      maxCredits?: number;
      resetAt?: string;
    };
    const usage = {
      plan: credit.plan ?? (isPlus ? "plus" : "free"),
      remaining: Number(credit.remaining ?? 0),
      dailyAllowance: Number(credit.dailyAllowance ?? (isPlus ? 40 : 20)),
      maxCredits: Number(credit.maxCredits ?? (isPlus ? 80 : 40)),
      resetAt: credit.resetAt ?? null,
    };
    if (credit.allowed !== true) {
      return NextResponse.json({
        error: "Llegaste al límite de mensajes de VERA por hoy. Tus créditos se renuevan automáticamente y los que no uses se acumulan hasta el máximo de tu plan.",
        code: "VERA_DAILY_LIMIT_REACHED",
        usage,
      }, { status: 429 });
    }

    refundReservedCredit = async () => {
      const serviceRoleKey = process.env.NEXT_SUPABASE_SERVICE_ROLE_KEY;
      if (!serviceRoleKey) {
        console.error("[VERA_USAGE_REFUND_FAILED]");
        return;
      }
      const adminSupabase = createClient(supabaseUrl, serviceRoleKey, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      });
      const { error } = await adminSupabase.rpc("refund_vera_message_credit", {
        p_user_id: authData.user.id,
      });
      if (error) console.error("[VERA_USAGE_REFUND_FAILED]");
    };
    const modeInstructions = requestedMode === "copilot"
      ? "MODO COPILOT — INSIGHTS / SOLO LECTURA: analizá datos financieros y tareas reales del Organizador incluidas en el contexto. Podés detectar tareas vencidas, prioridades, carga y conflictos de fechas, y recomendar ajustes. No afirmes que creaste, editaste ni modificaste registros. No ejecutes acciones."
      : requestedMode === "planner"
        ? "MODO PLANNER — HOJA DE RUTA: usá las tareas reales del Organizador incluidas en el contexto para evitar duplicados, reconocer lo ya hecho y organizar lo pendiente. Convertí el pedido en un plan estructurado con etapas, fechas, dependencias y prioridades; diferenciá claramente las tareas existentes de las propuestas nuevas. Prepará el camino, pero no crees ni modifiques registros. Si faltan datos esenciales, preguntá solo lo necesario."
        : "MODO AGENT — EJECUCIÓN: ayudá a gestionar tareas reales del Organizador, además de las acciones habilitadas. Podés preparar creación, actualización, reprogramación, cambio de prioridad y finalización de tareas; cada cambio requiere una propuesta visible y aprobación explícita. No crees tareas duplicadas si ya existe una equivalente. No afirmes que ejecutaste algo hasta recibir confirmación de la herramienta. Nunca realices pagos, transferencias ni cambios financieros sensibles.";
    const modeMessages = validatedMessages.map((message, index) => index === validatedMessages.length - 1
      ? { ...message, content: `${modeInstructions}\n\nSolicitud del usuario: ${message.content}` }
      : message);
    const result = await provider.generate({
      messages: modeMessages,
      financialContext,
      memories,
    });
    // A response generated successfully consumes one credit. Technical failures are refunded in catch.
    refundReservedCredit = null;

    return NextResponse.json({
      reply: result.text,
      usage,
      financialSummary: {
        currency: financialContext.currency,
        period: financialContext.period,
        income: financialContext.income,
        expenses: financialContext.expenses,
        netBalance: financialContext.netBalance,
        movementsCount: financialContext.movementsCount,
      },
    });
  } catch (error) {
    if (refundReservedCredit) {
      try { await refundReservedCredit(); } catch { console.error("[VERA_USAGE_REFUND_FAILED]"); }
      refundReservedCredit = null;
    }
    const rawCode = error instanceof Error ? error.message : "";
    const providerHttpMatch = rawCode.match(/^VERA_PROVIDER_HTTP_(\d{3})$/);
    const safeCode = [
      "VERA_AI_NOT_CONFIGURED",
      "VERA_PROVIDER_RATE_LIMIT",
      "VERA_EMPTY_RESPONSE",
      "VERA_PROVIDER_TIMEOUT",
      "VERA_PROVIDER_NETWORK_ERROR",
      "VERA_USAGE_UNAVAILABLE",
    ].includes(rawCode)
      ? rawCode
      : providerHttpMatch
        ? `GEMINI_HTTP_${providerHttpMatch[1]}`
        : "UNCLASSIFIED_SERVER_ERROR";

    // Never log API keys, authorization headers, prompts, or financial data.
    console.error("[VERA_CHAT_DIAGNOSTIC]", { code: safeCode });

    const code = rawCode;
    if (code === "VERA_USAGE_UNAVAILABLE") {
      return NextResponse.json({ error: "El sistema de créditos de VERA todavía no está disponible. Intentá nuevamente más tarde." }, { status: 503 });
    }
    if (code === "VERA_AI_NOT_CONFIGURED") {
      return NextResponse.json({ error: "VERA todavía no tiene su conexión de IA configurada." }, { status: 503 });
    }
    if (code === "VERA_PROVIDER_RATE_LIMIT") {
      return NextResponse.json({ error: "Estoy recibiendo muchas consultas en este momento. Probá de nuevo en un ratito." }, { status: 429 });
    }
    if (code === "VERA_EMPTY_RESPONSE") {
      return NextResponse.json({ error: "No pude preparar una respuesta esta vez. Intentemos de nuevo." }, { status: 502 });
    }
    if (code === "VERA_PROVIDER_TIMEOUT") {
      return NextResponse.json({ error: "La conexión con VERA tardó demasiado. Probá nuevamente." }, { status: 504 });
    }
    if (code === "VERA_PROVIDER_HTTP_401" || code === "VERA_PROVIDER_HTTP_403") {
      return NextResponse.json({ error: "La conexión de VERA con Gemini rechazó la autenticación. Hay que revisar la clave y los permisos del entorno." }, { status: 503 });
    }
    if (code === "VERA_PROVIDER_HTTP_404") {
      return NextResponse.json({ error: "El modelo configurado para VERA no está disponible. Hay que revisar GEMINI_MODEL." }, { status: 503 });
    }
    if (code === "VERA_PROVIDER_HTTP_400") {
      return NextResponse.json({ error: "Gemini rechazó el formato de la consulta. Revisá la configuración del modelo de VERA." }, { status: 502 });
    }
    return NextResponse.json({ error: "No pude conectar con VERA en este momento. Intentá nuevamente." }, { status: 502 });
  }
}
