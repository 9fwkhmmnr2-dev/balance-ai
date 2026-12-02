import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { analyzeFinance } from "@/lib/finance-algorithm/engine";
import { loadFinanceCurrencyRates } from "@/lib/finance-currency/rates";
import type {
  FinanceAlgorithmPreferences,
  FinanceCommitmentInput,
  FinanceGoalInput,
  FinanceProfileInput,
  FinancePriority,
  FinanceOperationType,
} from "@/lib/finance-algorithm/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const payFrequencies = ["monthly", "biweekly", "weekly", "daily", "variable", "none", "not_set"] as const;
const priorities = ["saving", "expense_organization", "debt_management", "cost_reduction", "purchase_planning"] as const;
const operationTypes = ["saving_plan", "expense_review", "debt_review", "purchase_planning", "price_tracking", "goal_follow_up"] as const;

function isOneOf<T extends readonly string[]>(value: unknown, values: T): value is T[number] {
  return typeof value === "string" && values.includes(value);
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string").slice(0, 30) : [];
}

export async function GET(request: Request) {
  try {
    const authorization = request.headers.get("authorization") || "";
    const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
    if (!token) return NextResponse.json({ error: "Tu sesión no está disponible." }, { status: 401 });

    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !key) return NextResponse.json({ error: "El servicio financiero no está configurado." }, { status: 503 });

    const supabase = createClient(url, key, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const { data: auth, error: authError } = await supabase.auth.getUser(token);
    if (authError || !auth.user) return NextResponse.json({ error: "Tu sesión venció." }, { status: 401 });

    const [{ data: profileRow, error: profileError }, { data: commitmentRows, error: commitmentError }, { data: preferenceRow, error: preferenceError }] = await Promise.all([
      supabase.from("financial_profiles")
        .select("pay_frequency, typical_income, currency, default_currency, protected_reserve_amount, protected_reserve_currency, expense_categories")
        .eq("user_id", auth.user.id).maybeSingle(),
      supabase.from("financial_commitments")
        .select("id, name, amount, currency, frequency, amount_type, cost_type, is_active")
        .eq("user_id", auth.user.id).eq("is_active", true).limit(200),
      supabase.from("finance_algorithm_preferences")
        .select("algorithm_mode, priorities, alert_intensity, operation_types, interests, personalization_enabled, ai_assistance_consent, cross_module_data_consent, adaptive_learning_consent")
        .eq("user_id", auth.user.id).maybeSingle(),
    ]);

    if (profileError || commitmentError) {
      return NextResponse.json({ error: "No pudimos leer el perfil y los compromisos financieros." }, { status: 503 });
    }
    if (preferenceError && !["42P01", "PGRST205"].includes(preferenceError.code || "")) {
      return NextResponse.json({ error: "No pudimos leer las preferencias del algoritmo." }, { status: 503 });
    }

    const crossModuleDataUsed = preferenceRow?.cross_module_data_consent === true;
    let goalRows: Array<{ id: string; title: string; target_amount: number; currency: string; target_date: string | null; status: string }> = [];
    let goalContributionRows: Array<{ goal_id: string; amount: number; contributed_at: string }> = [];
    if (crossModuleDataUsed) {
      const { data, error } = await supabase.from("financial_goals")
        .select("id, title, target_amount, currency, target_date, status")
        .eq("user_id", auth.user.id).neq("status", "archived").limit(100);
      if (error && !["42P01", "PGRST205"].includes(error.code || "")) {
        return NextResponse.json({ error: "No pudimos leer los objetivos autorizados." }, { status: 503 });
      }
      goalRows = data ?? [];
      if (goalRows.length > 0) {
        const { data: contributions, error: contributionError } = await supabase
          .from("financial_goal_contributions")
          .select("goal_id, amount, contributed_at")
          .eq("user_id", auth.user.id)
          .in("goal_id", goalRows.map((goal) => goal.id))
          .order("contributed_at", { ascending: true })
          .limit(5000);
        if (contributionError) {
          return NextResponse.json({ error: "No pudimos leer los aportes de tus objetivos autorizados." }, { status: 503 });
        }
        goalContributionRows = contributions ?? [];
      }
    }

    let accountRows: Array<{ id: string; currency: string; is_archived: boolean }> = [];
    let movementRows: Array<{ id: string; type: string; amount: number; currency: string; category: string; movement_date: string }> = [];
    if (crossModuleDataUsed) {
      const since = new Date(Date.now() - 60 * 86400000).toISOString().slice(0, 10);
      const [{ data: accounts, error: accountError }, { data: movements, error: movementError }] = await Promise.all([
        supabase.from("financial_accounts")
          .select("id, currency, is_archived").eq("user_id", auth.user.id).eq("is_archived", false).limit(200),
        supabase.from("movements")
          .select("id, type, amount, currency, category, movement_date")
          .eq("user_id", auth.user.id).gte("movement_date", since)
          .order("movement_date", { ascending: false }).limit(1000),
      ]);
      if (accountError || movementError) {
        return NextResponse.json({ error: "No pudimos leer las cuentas y movimientos autorizados." }, { status: 503 });
      }
      accountRows = accounts ?? [];
      movementRows = movements ?? [];
    }

    const preferredCurrency = profileRow?.default_currency ?? profileRow?.currency ?? "ARS";
    const baseCurrency = typeof preferredCurrency === "string" && /^[A-Z]{3}$/.test(preferredCurrency) ? preferredCurrency : "ARS";
    const currencyConversion = await loadFinanceCurrencyRates(baseCurrency, [
      ...(profileRow?.currency ? [profileRow.currency] : []),
      ...(commitmentRows ?? []).map((row) => row.currency),
      ...goalRows.map((row) => row.currency),
      ...accountRows.map((row) => row.currency),
      ...movementRows.map((row) => row.currency),
    ], request.url);

    const profile: FinanceProfileInput | null = profileRow ? {
      payFrequency: isOneOf(profileRow.pay_frequency, payFrequencies) ? profileRow.pay_frequency : "not_set",
      typicalIncome: profileRow.typical_income == null ? null : Number(profileRow.typical_income) * (currencyConversion.rates[profileRow.currency]?.rate ?? 1),
      currency: currencyConversion.rates[profileRow.currency] ? baseCurrency : profileRow.currency,
      protectedReserveAmount: profileRow.protected_reserve_amount == null ? null : Number(profileRow.protected_reserve_amount),
      protectedReserveCurrency: profileRow.protected_reserve_currency,
      expenseCategories: stringArray(profileRow.expense_categories),
    } : null;

    const commitments: FinanceCommitmentInput[] = (commitmentRows ?? []).flatMap((row) => {
      if (!isOneOf(row.frequency, ["weekly", "monthly", "yearly"] as const) ||
          !isOneOf(row.amount_type, ["exact", "approximate"] as const) ||
          !isOneOf(row.cost_type, ["fixed", "variable"] as const)) return [];
      const rate = currencyConversion.rates[row.currency];
      return [{
        id: row.id, name: row.name,
        amount: Number(row.amount) * (rate?.rate ?? 1),
        currency: rate ? baseCurrency : row.currency,
        frequency: row.frequency,
        amountType: row.amount_type,
        costType: row.cost_type,
        isActive: row.is_active,
      }];
    });

    const contributionsByGoal = new Map<string, { amount: number; count: number; firstDate: string | null; lastDate: string | null }>();
    for (const contribution of goalContributionRows) {
      const amount = Number(contribution.amount);
      if (!Number.isFinite(amount) || amount < 0) continue;
      const current = contributionsByGoal.get(contribution.goal_id) ?? {
        amount: 0, count: 0, firstDate: null, lastDate: null,
      };
      current.amount += amount;
      current.count += 1;
      current.firstDate ??= contribution.contributed_at;
      current.lastDate = contribution.contributed_at;
      contributionsByGoal.set(contribution.goal_id, current);
    }

    const goals: FinanceGoalInput[] = goalRows.flatMap((row) => {
      if (!isOneOf(row.status, ["active", "paused", "completed", "archived"] as const) ||
          !/^[A-Z]{3}$/.test(row.currency)) return [];
      const contributions = contributionsByGoal.get(row.id);
      return [{
        id: row.id, title: row.title, targetAmount: Number(row.target_amount),
        currency: row.currency, targetDate: row.target_date, status: row.status,
        contributedAmount: contributions?.amount ?? 0,
        contributionCount: contributions?.count ?? 0,
        firstContributionDate: contributions?.firstDate ?? null,
        lastContributionDate: contributions?.lastDate ?? null,
      }];
    });

    let preferences: FinanceAlgorithmPreferences | undefined;
    if (preferenceRow) {
      preferences = {
        mode: isOneOf(preferenceRow.algorithm_mode, ["automatic", "on-demand", "follow-up", "deep"] as const)
          ? preferenceRow.algorithm_mode : "on-demand",
        priorities: stringArray(preferenceRow.priorities).filter((item): item is FinancePriority => isOneOf(item, priorities)),
        alertIntensity: isOneOf(preferenceRow.alert_intensity, ["important_only", "balanced", "detailed"] as const)
          ? preferenceRow.alert_intensity : "balanced",
        operationTypes: stringArray(preferenceRow.operation_types).filter((item): item is FinanceOperationType => isOneOf(item, operationTypes)),
        interests: stringArray(preferenceRow.interests),
        personalizationEnabled: preferenceRow.personalization_enabled,
        aiAssistanceConsent: preferenceRow.ai_assistance_consent,
        crossModuleDataConsent: preferenceRow.cross_module_data_consent,
        adaptiveLearningConsent: preferenceRow.adaptive_learning_consent,
      };
    }

    const accounts = accountRows.map((row) => ({
      id: row.id, currency: row.currency, isArchived: row.is_archived,
    }));
    const movements = movementRows.flatMap((row) => {
      if (!isOneOf(row.type, ["income", "expense"] as const) || !/^[A-Z]{3}$/.test(row.currency)) return [];
      const rate = currencyConversion.rates[row.currency];
      return [{
        id: row.id, type: row.type, amount: Number(row.amount) * (rate?.rate ?? 1),
        currency: rate ? baseCurrency : row.currency,
        category: row.category, movementDate: row.movement_date,
      }];
    });

    const analysis = analyzeFinance({
      profile, commitments, goals, accounts, movements, preferences,
    });
    return NextResponse.json({
      analysis,
      baseCurrency,
      currencyConversion,
      crossModuleDataUsed,
      readOnly: true,
      source: "finance.track",
      generatedAt: analysis.analyzedAt,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "No pudimos ejecutar el análisis del algoritmo." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const analysisResponse = await GET(request);
    if (!analysisResponse.ok) return analysisResponse;
    const result = await analysisResponse.json() as {
      analysis?: {
        analyzedAt?: string;
        insights?: Array<{
          id: string; kind: string; priority: "low" | "medium" | "high";
          title: string; explanation: string; currency?: string; amount?: number;
          confidence: string; evidence: string[]; limitations: string[];
          requiresUserConfirmation: true;
        }>;
      };
    };
    const authorization = request.headers.get("authorization") || "";
    const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
    if (!token) return NextResponse.json({ error: "Tu sesión no está disponible." }, { status: 401 });
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !key) return NextResponse.json({ error: "El servicio financiero no está configurado." }, { status: 503 });
    const supabase = createClient(url, key, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const { data: auth, error: authError } = await supabase.auth.getUser(token);
    if (authError || !auth.user) return NextResponse.json({ error: "Tu sesión venció." }, { status: 401 });

    const insights = result.analysis?.insights ?? [];
    const day = (result.analysis?.analyzedAt ?? new Date().toISOString()).slice(0, 10);
    let created = 0;
    let existing = 0;
    for (const insight of insights) {
      const dedupeKey = `algorithm:${insight.id}:${day}`;
      const { error } = await supabase.from("finance_notifications").insert({
        user_id: auth.user.id,
        notification_type: "algorithm_insight",
        title: insight.title,
        body: insight.explanation,
        severity: insight.priority === "high" ? "urgent" : insight.priority === "medium" ? "attention" : "info",
        status: "unread",
        source_module: "FINANCE.TRACK",
        source_entity_type: "algorithm_insight",
        source_entity_id: insight.id,
        payload: {
          kind: insight.kind, priority: insight.priority, currency: insight.currency ?? null,
          amount: insight.amount ?? null, confidence: insight.confidence,
          evidence: insight.evidence, limitations: insight.limitations,
          requiresUserConfirmation: true,
        },
        dedupe_key: dedupeKey,
      });
      if (error?.code === "23505") { existing += 1; continue; }
      if (error) {
        console.error("[FINANCE_ALGORITHM_NOTIFICATION_CREATE_FAILED]", { code: error.code });
        return NextResponse.json({ error: "No pudimos guardar las alertas del análisis." }, { status: 503 });
      }
      created += 1;
    }
    return NextResponse.json({
      created, existing, evaluated: insights.length,
      generatedAt: result.analysis?.analyzedAt ?? new Date().toISOString(),
    }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "No pudimos sincronizar las alertas del análisis." }, { status: 500 });
  }
}
