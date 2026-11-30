import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { assertVeraProviderConfigured, getVeraProvider } from "@/lib/vera/provider";
import { getFinancePlanAccess } from "@/lib/server/gold-access";
import { checkVeraAiEligibility } from "@/lib/server/vera-ai-eligibility";
import { analyzeFinance } from "@/lib/finance-algorithm/engine";
import type { FinanceAlgorithmPreferences, FinanceCommitmentInput, FinanceGoalInput, FinanceProfileInput, FinancePriority, FinanceOperationType } from "@/lib/finance-algorithm/types";

import type { VeraMessage, VeraFinancialContext, VeraMemory, VeraSimulatorContext } from "@/lib/vera/types";
import { getFinancialRateSnapshots } from "@/lib/currency/financial-rates";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 35;

type Period = "daily" | "weekly" | "monthly" | "yearly";
type MovementRow = {
  type: "income" | "expense";
  amount: number | string;
  currency: string;
  category: string | null;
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

function summarizeMovements(movements: MovementRow[], rates: Map<string, number>, baseCurrency: string) {
  const native = new Map<string, { income: number; expenses: number; movementsCount: number }>();
  const categories = new Map<string, number>();
  let income = 0;
  let expenses = 0;
  let unconvertedMovementsCount = 0;
  for (const item of movements) {
    const amount = Number(item.amount) || 0;
    const current = native.get(item.currency) ?? { income: 0, expenses: 0, movementsCount: 0 };
    if (item.type === "income") current.income += amount;
    else current.expenses += amount;
    current.movementsCount += 1;
    native.set(item.currency, current);
    const rate = item.currency === baseCurrency ? 1 : rates.get(item.currency);
    if (rate === undefined || !Number.isFinite(rate) || rate <= 0) {
      unconvertedMovementsCount += 1;
      continue;
    }
    if (item.type === "income") income += amount * rate;
    else {
      expenses += amount * rate;
      const category = item.category?.trim() || "Sin categoría";
      categories.set(category, (categories.get(category) ?? 0) + amount * rate);
    }
  }
  const currencyBreakdown = [...native.entries()].map(([currency, values]) => {
    const rate = currency === baseCurrency ? 1 : rates.get(currency);
    return {
      currency, ...values, netBalance: values.income - values.expenses,
      convertedIncome: rate && Number.isFinite(rate) ? values.income * rate : null,
      convertedExpenses: rate && Number.isFinite(rate) ? values.expenses * rate : null,
    };
  }).sort((a, b) => a.currency.localeCompare(b.currency));
  return {
    income, expenses, netBalance: income - expenses, movementsCount: movements.length,
    categoryTotals: Array.from(categories, ([category, amount]) => ({ category, amount }))
      .sort((a, b) => b.amount - a.amount).slice(0, 8),
    currencyBreakdown, unconvertedMovementsCount,
  };
}

function detectPurchase(messages: VeraMessage[], defaultCurrency: string) {
  const userMessages = messages.filter((message) => message.role === "user").map((message) => message.content);
  const combined = userMessages.join("\n");
  const intent = /\b(compr(?:a|ar|é|o)|adquirir|heladera|notebook|televisor|celular|mueble|electrodoméstico)\b/i.test(combined);
  if (!intent) return null;
  const explicitAmount = combined.match(/(?:€|EUR|euros?|US\$|USD|d[oó]lares?|ARS|pesos?|\$)\s*(\d{1,3}(?:[.,]\d{3})+|\d{6,}|\d{1,3})(?:[.,](\d{1,2}))?|\b(\d{1,3}(?:[.,]\d{3})+|\d{6,}|\d{1,3})(?:[.,](\d{1,2}))?\s*(?:EUR|euros?|USD|d[oó]lares?|ARS|pesos?)\b/i);
  const fallbackAmount = combined.match(/(?:compr(?:a|ar|é|o)|adquirir|heladera|notebook|televisor|celular|mueble|electrodoméstico)[^$\d]{0,100}(?:\$\s*)?(\d{1,3}(?:[.,]\d{3})+|\d{6,})(?:[.,](\d{1,2}))?/i);
  const match = explicitAmount ?? fallbackAmount;
  if (!match) return null;
  const integerPart = match[1] ?? match[3];
  const decimalPart = match[2] ?? match[4];
  if (!integerPart) return null;
  const amount = Number(integerPart.replace(/[.,]/g, "") + (decimalPart ? "." + decimalPart : ""));
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const itemMatch = combined.match(/(?:compra de|comprar|adquirir)\s+(?:un|una|el|la)?\s*([^$,\.\n]{2,48}?)(?:\s+(?:por|de)\s+\$?\s*\d|[,\.\n]|$)/i);
  const currency = /(?:€|\bEUR\b|\beuros?\b)/i.test(combined)
    ? "EUR"
    : /(?:US\$|\bUSD\b|\bd[oó]lares?\b)/i.test(combined)
      ? "USD"
      : /\bARS\b|\bpesos?\b/i.test(combined)
        ? "ARS"
        : defaultCurrency;
  return { amount, item: itemMatch?.[1]?.trim() || "compra indicada", currency };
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

function isSimulatorContext(value: unknown): value is VeraSimulatorContext {
  if (!value || typeof value !== "object") return false;
  const item = value as Record<string, unknown>;
  if (typeof item.baseCurrency !== "string" || !/^[A-Z]{3}$/.test(item.baseCurrency) ||
      !Number.isInteger(item.selectedMonth) || Number(item.selectedMonth) < 0 || Number(item.selectedMonth) > 24 ||
      !Array.isArray(item.scenarios) || item.scenarios.length > 3 ||
      !Array.isArray(item.timelinePoints) || item.timelinePoints.length > 25) return false;
  const scenariosValid = item.scenarios.every((scenario) => {
    if (!scenario || typeof scenario !== "object") return false;
    const row = scenario as Record<string, unknown>;
    return typeof row.title === "string" && row.title.length <= 80 &&
      typeof row.type === "string" && typeof row.frequency === "string" &&
      typeof row.currency === "string" && /^[A-Z]{3}$/.test(row.currency) &&
      ["amount", "horizon", "impact", "projectedBalance"].every((key) => typeof row[key] === "number" && Number.isFinite(row[key]));
  });
  const pointsValid = item.timelinePoints.every((point) => {
    if (!point || typeof point !== "object") return false;
    const row = point as Record<string, unknown>;
    return ["month", "baseline", "scenario"].every((key) => typeof row[key] === "number" && Number.isFinite(row[key]));
  });
  return scenariosValid && pointsValid;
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

    const body: unknown = await request.json();
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "La solicitud no es válida." }, { status: 400 });
    }
    const input = body as { messages?: unknown; period?: unknown; simulatorContext?: unknown };
    if (!isMessages(input.messages) || !isPeriod(input.period) ||
        (input.simulatorContext !== undefined && !isSimulatorContext(input.simulatorContext))) {
      return NextResponse.json({ error: "La conversación o el contexto del simulador no tienen un formato válido." }, { status: 400 });
    }
    const simulatorContext = input.simulatorContext as VeraSimulatorContext | undefined;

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
      .select("currency, default_currency, favorite_currencies, pay_frequency, typical_income, income_sources, expense_categories, protected_reserve_amount, protected_reserve_currency")
      .eq("user_id", authData.user.id)
      .maybeSingle();
    if (profileError) throw profileError;

    const currency = typeof profile?.default_currency === "string" && /^[A-Z]{3}$/.test(profile.default_currency)
      ? profile.default_currency
      : typeof profile?.currency === "string" ? profile.currency : "ARS";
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
      .select("type, amount, currency, category, movement_date")
      .eq("user_id", authData.user.id)
      .gte("movement_date", isPlus ? previousFrom : from)
      .lte("movement_date", today)
      .order("movement_date", { ascending: false })
      .limit(5000);
    if (movementError) throw movementError;

    const allMovements = (rows ?? []) as MovementRow[];
    const currencyDiscovery = await Promise.all([
      supabase.from("financial_accounts").select("currency").eq("user_id", authData.user.id).eq("is_archived", false),
      supabase.from("financial_commitments").select("currency").eq("user_id", authData.user.id).eq("is_active", true),
      supabase.from("financial_goals").select("currency").eq("user_id", authData.user.id).neq("status", "archived"),
    ]);
    const discoveredCurrencies = [
      ...allMovements.map((item) => item.currency),
      ...(profile?.favorite_currencies ?? []),
      ...currencyDiscovery.flatMap((result) => (result.data ?? []).map((item) => item.currency)),
      currency, "ARS", "USD", "EUR",
    ].filter((code): code is string => typeof code === "string" && /^[A-Z]{3}$/.test(code));
    const rateResult = await getFinancialRateSnapshots(currency, discoveredCurrencies);
    const exchangeRates = rateResult.rates;
    const rateMap = new Map<string, number>(exchangeRates.map((item) => [item.currency, item.rateToBase] as const));
    const movements = allMovements.filter((item) => item.movement_date >= from);
    const currentSummary = summarizeMovements(movements, rateMap, currency);
    const previousMovements = isPlus
      ? allMovements.filter((item) => item.movement_date >= previousFrom && item.movement_date <= previousTo)
      : [];
    const previousSummary = isPlus ? summarizeMovements(previousMovements, rateMap, currency) : null;

    let financialPosition: VeraFinancialContext["financialPosition"];
    let decisionSimulation: VeraFinancialContext["decisionSimulation"];
    if (isPlus) {
      const sixMonthsAgo = new Date(`${today}T00:00:00.000Z`);
      sixMonthsAgo.setUTCDate(sixMonthsAgo.getUTCDate() - 179);
      const positionFrom = sixMonthsAgo.toISOString().slice(0, 10);
      const [{ data: accountRows, error: accountError }, { data: balanceRows, error: balanceError }] = await Promise.all([
        supabase.from("financial_accounts").select("id, type, currency, initial_balance, is_archived").eq("user_id", authData.user.id).eq("is_archived", false),
        supabase.from("movements").select("account_id, type, amount, currency, movement_date").eq("user_id", authData.user.id).gte("movement_date", "2000-01-01").lte("movement_date", today).order("movement_date", { ascending: true }).limit(10000),
      ]);
      if (accountError) throw accountError;
      if (balanceError) throw balanceError;

      const accounts = accountRows ?? [];
      const accountCurrencyById = new Map(accounts.map((account) => [account.id, account.currency]));
      const balances = new Map<string, number>(accounts.map((account) => [account.id, Number(account.initial_balance)]));
      const accountMovements = balanceRows ?? [];
      accountMovements.forEach((movement) => {
        if (!movement.account_id || !balances.has(movement.account_id) ||
            movement.currency !== accountCurrencyById.get(movement.account_id)) return;
        balances.set(movement.account_id, (balances.get(movement.account_id) ?? 0) + (movement.type === "income" ? 1 : -1) * Number(movement.amount));
      });
      const liquidAccounts = accounts.filter((account) => ["cash", "wallet", "bank", "savings"].includes(account.type));
      const liquidHasUnconverted = liquidAccounts.some((account) => !rateMap.has(account.currency) && account.currency !== currency);
      const liquidBalance = liquidAccounts.length && !liquidHasUnconverted
        ? liquidAccounts.reduce((sum, account) => sum + (balances.get(account.id) ?? 0) * (account.currency === currency ? 1 : rateMap.get(account.currency) ?? 0), 0)
        : null;
      const recentMovements = accountMovements.filter((movement) => movement.movement_date >= positionFrom);
      const oldest = recentMovements[0]?.movement_date;
      const sampleDays = oldest
        ? Math.max(1, Math.min(180, Math.ceil((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${oldest}T00:00:00Z`)) / 86400000) + 1))
        : 0;
      const sampleMonths = Math.max(1, sampleDays / 30);
      const unconvertedRecent = recentMovements.filter((movement) => !rateMap.has(movement.currency) && movement.currency !== currency).length;
      const recentIncome = recentMovements.filter((movement) => movement.type === "income").reduce((sum, movement) => sum + Number(movement.amount) * (movement.currency === currency ? 1 : rateMap.get(movement.currency) ?? 0), 0);
      const recentExpenses = recentMovements.filter((movement) => movement.type === "expense").reduce((sum, movement) => sum + Number(movement.amount) * (movement.currency === currency ? 1 : rateMap.get(movement.currency) ?? 0), 0);
      const monthlyIncomeAverage = recentIncome / sampleMonths;
      const monthlyExpensesAverage = recentExpenses / sampleMonths;
      const health = unconvertedRecent > 0 || liquidHasUnconverted ? { label: "Datos insuficientes" as const, savingsRatePercent: null, expenseCoverageMonths: null } : rateFinancialHealth({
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
        balanceComplete: accountMovements.length < 10000 && !liquidHasUnconverted,
        unconvertedMovementsCount: unconvertedRecent,
        healthRating: health.label,
        savingsRatePercent: health.savingsRatePercent,
        expenseCoverageMonths: health.expenseCoverageMonths,
      };

      const purchase = simulatorContext ? null : detectPurchase(input.messages, currency);
      if (purchase) {
        const purchaseRate = purchase.currency === currency ? 1 : exchangeRates.find((item) => item.currency === purchase.currency)?.purchaseRateToBase ?? null;
        const purchaseAmountInBase = purchaseRate === null ? null : purchase.amount * purchaseRate;
        decisionSimulation = {
          type: "purchase",
          item: purchase.item,
          amount: purchase.amount,
          currency: purchase.currency,
          baseCurrency: currency,
          amountInBase: purchaseAmountInBase,
          currentLiquidBalance: liquidBalance,
          liquidBalanceAfterCashPurchase: liquidBalance === null || purchaseAmountInBase === null ? null : liquidBalance - purchaseAmountInBase,
          monthlySurplusAverage: monthlyIncomeAverage - monthlyExpensesAverage,
          projections: ([3, 6, 12] as const).map((months) => {
            const baseline = liquidBalance === null ? null : liquidBalance + (monthlyIncomeAverage - monthlyExpensesAverage) * months;
            const scenario = baseline === null || purchaseAmountInBase === null ? null : baseline - purchaseAmountInBase;
            return {
              months,
              baselineLiquidBalance: baseline,
              purchaseScenarioLiquidBalance: scenario,
              difference: baseline === null || scenario === null ? null : scenario - baseline,
              differencePercent: baseline === null || scenario === null || baseline === 0 ? null : ((scenario - baseline) / Math.abs(baseline)) * 100,
            };
          }),
          assumptions: [
            `Compra expresada en ${purchase.currency}; ${purchaseAmountInBase === null ? "no hay una cotización disponible para convertirla a " + currency : "equivalencia indicativa en " + currency + ": " + purchaseAmountInBase.toFixed(2)}.`,
            "Compra pagada al contado en el momento inicial.",
            "El promedio mensual de ingresos y gastos recientes se mantiene durante la proyección.",
            "No se incluyen intereses, cuotas, inflación, depreciación, deudas ni costos adicionales no informados.",
            "El saldo de cuentas no representa el patrimonio neto completo: no incluye efectivo externo, bienes ni pasivos no registrados.",
          ],
        };
      }
    }

    let goalContext: NonNullable<VeraFinancialContext["goals"]> | undefined;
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
          .select("goal_id, type, amount, goal_amount, currency, status")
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
          sum + (entry.type === "income" ? 1 : -1) * Number((entry as typeof entry & { goal_amount?: number }).goal_amount ?? entry.amount), 0);
        return {
          title: goal.title,
          currency: goal.currency,
          targetAmount,
          savedAmount: Math.max(0, savedAmount),
          remainingAmount: Math.max(0, targetAmount - savedAmount),
          progressPercent: Math.min(100, Math.max(0, Math.round((savedAmount / targetAmount) * 1000) / 10)),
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
      supabase.from("movements").select("account_id, type, amount, currency").eq("user_id", authData.user.id).not("account_id", "is", null).limit(10000),
      supabase.from("finance_algorithm_preferences").select("algorithm_mode, priorities, alert_intensity, operation_types, interests, personalization_enabled, ai_assistance_consent, cross_module_data_consent, adaptive_learning_consent").eq("user_id", authData.user.id).maybeSingle(),
    ]);
    if (accountContextError) throw accountContextError;
    if (commitmentError) throw commitmentError;
    if (transferContextError) throw transferContextError;
    if (accountMovementError) throw accountMovementError;
    if (preferenceError) throw preferenceError;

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
      if (accountBalances.has(transfer.from_account_id) && accountCurrencies.get(transfer.from_account_id) === transfer.currency) accountBalances.set(transfer.from_account_id, (accountBalances.get(transfer.from_account_id) ?? 0) - Number(transfer.amount));
      if (accountBalances.has(transfer.to_account_id) && accountCurrencies.get(transfer.to_account_id) === transfer.currency) accountBalances.set(transfer.to_account_id, (accountBalances.get(transfer.to_account_id) ?? 0) + Number(transfer.amount));
    });
    const accountContext = (accountContextRows ?? []).map((account) => ({
      name: account.name,
      type: account.type,
      currency: account.currency,
      balance: accountBalances.get(account.id) ?? Number(account.initial_balance),
      archived: account.is_archived,
    }));
    const commitmentContext = (commitmentRows ?? []).map((item) => ({
      name: item.name, category: item.category, amount: Number(item.amount),
      currency: item.currency, frequency: item.frequency, dueDate: item.due_date,
    }));

    const allowed = <T extends string>(value: unknown, values: readonly T[]): T[] =>
      Array.isArray(value) ? value.filter((item): item is T => typeof item === "string" && values.includes(item as T)) : [];
    const algorithmProfile: FinanceProfileInput | null = profile ? {
      payFrequency: ["monthly", "biweekly", "weekly", "daily", "variable", "none", "not_set"].includes(profile.pay_frequency)
        ? profile.pay_frequency as FinanceProfileInput["payFrequency"] : "not_set",
      typicalIncome: profile.typical_income == null ? null : Number(profile.typical_income),
      currency: profile.currency,
      protectedReserveAmount: profile.protected_reserve_amount == null ? null : Number(profile.protected_reserve_amount),
      protectedReserveCurrency: profile.protected_reserve_currency,
      expenseCategories: Array.isArray(profile.expense_categories) ? profile.expense_categories : [],
    } : null;
    const algorithmCommitments: FinanceCommitmentInput[] = (commitmentRows ?? []).flatMap((item) => {
      if (!["weekly", "monthly", "yearly"].includes(item.frequency) ||
          !["exact", "approximate"].includes(item.amount_type) ||
          !["fixed", "variable"].includes(item.cost_type)) return [];
      return [{
        id: item.id, name: item.name, amount: Number(item.amount), currency: item.currency,
        frequency: item.frequency as FinanceCommitmentInput["frequency"],
        amountType: item.amount_type as FinanceCommitmentInput["amountType"],
        costType: item.cost_type as FinanceCommitmentInput["costType"],
        isActive: item.is_active,
      }];
    });
    const algorithmGoals: FinanceGoalInput[] = (goalRows ?? []).flatMap((item) => {
      if (!["active", "paused", "completed", "archived"].includes(item.status)) return [];
      return [{
        id: item.id, title: item.title, targetAmount: Number(item.target_amount), currency: item.currency,
        targetDate: item.target_date, status: item.status as FinanceGoalInput["status"],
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
      baseCurrency: currency,
      exchangeRates,
      commitments: algorithmCommitments,
      goals: algorithmGoals,
      preferences: algorithmPreferences,
    });
    const transferContext = (transferContextRows ?? []).map((item) => ({
      date: item.created_at.slice(0, 10),
      amount: Number(item.amount),
      currency: item.currency,
      fromAccount: accountNames.get(item.from_account_id) ?? "Cuenta de origen",
      toAccount: accountNames.get(item.to_account_id) ?? "Cuenta de destino",
    }));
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
      period: input.period,
      ...currentSummary,
      currencyBreakdown: currentSummary.currencyBreakdown,
      unconvertedMovementsCount: currentSummary.unconvertedMovementsCount,
      exchangeRates,
      unavailableCurrencies: rateResult.unavailableCurrencies,
      ...(simulatorContext ? { simulator: simulatorContext } : {}),
      profile: profileContext,
      algorithmAnalysis,
      accounts: accountContext,
      commitments: commitmentContext,
      transfers: transferContext,
      ...(goalContext ? { goals: goalContext } : {}),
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
      dailyAllowance: Number(credit.dailyAllowance ?? (isPlus ? 100 : 20)),
      maxCredits: Number(credit.maxCredits ?? (isPlus ? 200 : 40)),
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
    const result = await provider.generate({
      messages: input.messages,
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
