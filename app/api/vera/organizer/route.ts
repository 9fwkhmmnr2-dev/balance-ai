import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { assertVeraProviderConfigured, getVeraProvider } from "@/lib/vera/provider";
import { getFinancePlanAccess } from "@/lib/server/gold-access";
import { checkVeraAiEligibility } from "@/lib/server/vera-ai-eligibility";
import type { VeraFinancialContext, VeraMessage } from "@/lib/vera/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 35;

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

function monthStart(date: string) {
  return date.slice(0, 7) + "-01";
}

export async function POST(request: Request) {
  let reservedCredit = false;
  let supabaseUrl = "";
  let userId = "";
  try {
    const authorization = request.headers.get("authorization") || "";
    const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
    if (!token) return NextResponse.json({ error: "Tu sesión no está disponible. Volvé a iniciar sesión." }, { status: 401 });

    supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
    if (!supabaseUrl || !anonKey) return NextResponse.json({ error: "El servicio financiero no está configurado." }, { status: 503 });

    const supabase = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const { data: authData, error: authError } = await supabase.auth.getUser(token);
    if (authError || !authData.user) return NextResponse.json({ error: "Tu sesión venció. Volvé a iniciar sesión." }, { status: 401 });
    userId = authData.user.id;

    const eligibility = await checkVeraAiEligibility(supabase, userId);
    if (!eligibility.allowed) return NextResponse.json({ error: eligibility.error }, { status: eligibility.status });

    const body: unknown = await request.json();
    if (!body || typeof body !== "object") return NextResponse.json({ error: "La solicitud no es válida." }, { status: 400 });
    const input = body as { workspaceId?: unknown; messages?: unknown };
    if (typeof input.workspaceId !== "string" || !/^[0-9a-f-]{36}$/i.test(input.workspaceId) || !isMessages(input.messages)) {
      return NextResponse.json({ error: "La conversación o el espacio no son válidos." }, { status: 400 });
    }

    const { data: workspace, error: workspaceError } = await supabase
      .from("finance_organizer_workspaces")
      .select("id,name,workspace_type,business_profile,description")
      .eq("id", input.workspaceId)
      .eq("user_id", userId)
      .maybeSingle();
    if (workspaceError) throw workspaceError;
    if (!workspace) return NextResponse.json({ error: "No encontramos ese espacio de trabajo." }, { status: 404 });

    assertVeraProviderConfigured();
    const planAccess = await getFinancePlanAccess(supabase, userId);
    if (!planAccess.isPlus && input.messages.length > 12) {
      return NextResponse.json({ error: "El historial extendido de VERA requiere FINANCE PLUS." }, { status: 403 });
    }

    const today = buenosAiresToday();
    const month = monthStart(today);
    const ninetyDaysDate = new Date(`${today}T00:00:00Z`);
    ninetyDaysDate.setUTCDate(ninetyDaysDate.getUTCDate() + 90);
    const ninetyDaysFromNow = ninetyDaysDate.toISOString().slice(0, 10);
    const sixMonthsAgoDate = new Date(`${today}T00:00:00-03:00`);
    sixMonthsAgoDate.setMonth(sixMonthsAgoDate.getMonth() - 5);
    const sixMonthsAgo = [
      sixMonthsAgoDate.getFullYear(),
      String(sixMonthsAgoDate.getMonth() + 1).padStart(2, "0"),
      "01",
    ].join("-");

    const movementQuery = workspace.workspace_type === "business"
      ? supabase.from("finance_organizer_business_movements")
        .select("organizer_project_id,organizer_client_id,organizer_supplier_id,description,type,amount,currency,category,movement_date")
        .eq("user_id", userId).eq("workspace_id", workspace.id)
        .gte("movement_date", sixMonthsAgo).lte("movement_date", today)
        .order("movement_date", { ascending: false }).limit(5000)
      : supabase.from("movements")
        .select("organizer_project_id,type,amount,currency,category,movement_date")
        .eq("user_id", userId).eq("workspace_id", workspace.id)
        .gte("movement_date", sixMonthsAgo).lte("movement_date", today)
        .order("movement_date", { ascending: false }).limit(5000);
    const [movementResult, clientResult, projectResult, supplierResult, accountsResult, accountPaymentsResult, eventResult, budgetResult, ruleResult] = await Promise.all([
      movementQuery,
      supabase.from("finance_organizer_clients")
        .select("id,name,status").eq("user_id", userId).eq("workspace_id", workspace.id)
        .order("name").limit(100),
      supabase.from("finance_organizer_projects")
        .select("id,title,status,currency,agreed_amount,payment_due_date,client:finance_organizer_clients!finance_organizer_projects_client_workspace_fk(name)")
        .eq("user_id", userId).eq("workspace_id", workspace.id)
        .order("created_at", { ascending: false }).limit(100),
      workspace.workspace_type === "business"
        ? supabase.from("finance_organizer_suppliers").select("id,name,category,status").eq("user_id", userId).eq("workspace_id", workspace.id).order("name").limit(100)
        : Promise.resolve({ data: [], error: null }),
      workspace.workspace_type === "business"
        ? supabase.from("finance_organizer_business_accounts").select("id,account_type,title,amount,currency,due_date,organizer_client_id,organizer_supplier_id,organizer_project_id,status").eq("user_id", userId).eq("workspace_id", workspace.id).eq("status", "open").order("due_date").limit(300)
        : Promise.resolve({ data: [], error: null }),
      workspace.workspace_type === "business"
        ? supabase.from("finance_organizer_business_account_payments").select("account_id,amount").eq("user_id", userId).eq("workspace_id", workspace.id).limit(1000)
        : Promise.resolve({ data: [], error: null }),
      supabase.from("finance_organizer_calendar_events")
        .select("title,event_type,amount,currency,category,due_date,status")
        .eq("user_id", userId).eq("workspace_id", workspace.id)
        .neq("status", "cancelled").gte("due_date", sixMonthsAgo).lte("due_date", ninetyDaysFromNow)
        .order("due_date", { ascending: true }).limit(100),
      supabase.from("finance_organizer_budgets")
        .select("category,amount_limit,currency,month_start")
        .eq("user_id", userId).eq("workspace_id", workspace.id).eq("month_start", month)
        .order("category").limit(100),
      supabase.from("finance_organizer_recurring_rules")
        .select("title,event_type,amount,currency,category,frequency,next_due_date,is_active")
        .eq("user_id", userId).eq("workspace_id", workspace.id).eq("is_active", true)
        .order("next_due_date").limit(100),
    ]);
    const failed = [movementResult, clientResult, projectResult, supplierResult, accountsResult, accountPaymentsResult, eventResult, budgetResult, ruleResult].find((result) => result.error);
    if (failed?.error) throw failed.error;

    const movements = movementResult.data ?? [];
    const currencies = [...new Set(movements.map((item) => item.currency))];
    const currencyTotals = currencies.map((currency) => {
      const rows = movements.filter((item) => item.currency === currency && item.movement_date >= month);
      const income = rows.filter((item) => item.type === "income").reduce((sum, item) => sum + Number(item.amount), 0);
      const expenses = rows.filter((item) => item.type === "expense").reduce((sum, item) => sum + Number(item.amount), 0);
      return { currency, income, expenses, net: income - expenses, movementCount: rows.length };
    });
    const baseCurrency = currencyTotals[0]?.currency || currencies[0] || "ARS";
    const baseTotals = currencyTotals.find((item) => item.currency === baseCurrency);
    const categoryTotalsMap = new Map<string, number>();
    movements.filter((item) => item.currency === baseCurrency && item.movement_date >= month && item.type === "expense")
      .forEach((item) => categoryTotalsMap.set(item.category || "Sin categoría", (categoryTotalsMap.get(item.category || "Sin categoría") ?? 0) + Number(item.amount)));
    const categoryTotals = [...categoryTotalsMap.entries()].map(([category, amount]) => ({ category, amount }));

    const projectContext = (projectResult.data ?? []).map((project) => {
      const rows = movements.filter((item) => item.organizer_project_id === project.id && item.currency === project.currency);
      const income = rows.filter((item) => item.type === "income").reduce((sum, item) => sum + Number(item.amount), 0);
      const expenses = rows.filter((item) => item.type === "expense").reduce((sum, item) => sum + Number(item.amount), 0);
      return {
        title: project.title,
        client: (project.client as { name?: string } | null)?.name ?? "Sin cliente",
        status: project.status,
        currency: project.currency,
        agreedAmount: project.agreed_amount == null ? null : Number(project.agreed_amount),
        recordedIncome: income,
        recordedExpenses: expenses,
        recordedResult: income - expenses,
        paymentDueDate: project.payment_due_date,
        totalsWindow: "Movimientos registrados en los últimos seis meses",
      };
    });

    const suppliersForContext = (supplierResult.data ?? []) as Array<{ id: string; name: string; category: string; status: string }>;
    const businessMovementRows = (workspace.workspace_type === "business" ? movements : []) as unknown as Array<{
      organizer_project_id: string | null; organizer_client_id: string | null; organizer_supplier_id: string | null;
      description: string; type: string; amount: number; currency: string; category: string; movement_date: string;
    }>;
    const supplierNames = new Map(suppliersForContext.map((supplier) => [supplier.id, supplier.name]));
    const clientNames = new Map((clientResult.data ?? []).map((client) => [client.id, client.name]));
    const projectNames = new Map((projectResult.data ?? []).map((project) => [project.id, project.title]));
    const paidByAccount = new Map<string, number>();
    for (const payment of accountPaymentsResult.data ?? []) {
      paidByAccount.set(payment.account_id, (paidByAccount.get(payment.account_id) ?? 0) + Number(payment.amount));
    }
    const businessAccounts = (accountsResult.data ?? []).map((account) => {
      const paid = paidByAccount.get(account.id) ?? 0;
      const remaining = Math.max(0, Number(account.amount) - paid);
      const status = remaining <= 0 ? "paid" : account.due_date < today ? "overdue" : paid > 0 ? "partial" : "pending";
      return {
        type: account.account_type as "receivable" | "payable",
        title: account.title,
        amount: Number(account.amount),
        paid,
        remaining,
        currency: account.currency,
        dueDate: account.due_date,
        status,
        client: account.organizer_client_id ? clientNames.get(account.organizer_client_id) ?? "Cliente no disponible" : null,
        supplier: account.organizer_supplier_id ? supplierNames.get(account.organizer_supplier_id) ?? "Proveedor no disponible" : null,
        project: account.organizer_project_id ? projectNames.get(account.organizer_project_id) ?? "Proyecto no disponible" : null,
      };
    });
    const businessOperations = workspace.workspace_type === "business" ? {
      suppliers: suppliersForContext.map((supplier) => ({
        name: supplier.name,
        category: supplier.category,
        status: supplier.status,
      })),
      recentOperations: businessMovementRows.slice(0, 50).map((item) => ({
        type: item.type,
        description: item.description,
        amount: Number(item.amount),
        currency: item.currency,
        category: item.category,
        date: item.movement_date,
        project: item.organizer_project_id ? projectNames.get(item.organizer_project_id) ?? "Proyecto no disponible" : null,
        client: item.organizer_client_id ? clientNames.get(item.organizer_client_id) ?? "Cliente no disponible" : null,
        supplier: item.organizer_supplier_id ? supplierNames.get(item.organizer_supplier_id) ?? "Proveedor no disponible" : null,
      })),
      accounts: businessAccounts,
    } : null;

    const budgetContext = (budgetResult.data ?? []).map((budget) => {
      const spent = movements.filter((item) =>
        item.movement_date >= month &&
        item.type === "expense" &&
        item.currency === budget.currency &&
        item.category === budget.category
      ).reduce((sum, item) => sum + Number(item.amount), 0);
      return {
        category: budget.category,
        currency: budget.currency,
        monthStart: budget.month_start,
        limit: Number(budget.amount_limit),
        spent,
        remaining: Number(budget.amount_limit) - spent,
      };
    });

    const organizerContext = {
      workspace: {
        name: workspace.name,
        type: workspace.workspace_type,
        businessProfile: workspace.business_profile,
        description: workspace.description,
      },
      asOfDate: today,
      currentMonth: month,
      currencyTotals,
      clients: (clientResult.data ?? []).map((client) => ({ name: client.name, status: client.status })),
      projects: projectContext,
      businessOperations,
      commitments: (eventResult.data ?? []).map((event) => ({
        title: event.title,
        type: event.event_type,
        amount: Number(event.amount),
        currency: event.currency,
        category: event.category,
        dueDate: event.due_date,
        status: event.status,
      })),
      budgets: budgetContext,
      recurringRules: (ruleResult.data ?? []).map((rule) => ({
        title: rule.title,
        type: rule.event_type,
        amount: Number(rule.amount),
        currency: rule.currency,
        category: rule.category,
        frequency: rule.frequency,
        nextDueDate: rule.next_due_date,
      })),
    };

    const financialContext: VeraFinancialContext = {
      currency: baseCurrency,
      period: "monthly",
      income: baseTotals?.income ?? 0,
      expenses: baseTotals?.expenses ?? 0,
      netBalance: baseTotals?.net ?? 0,
      movementsCount: baseTotals?.movementCount ?? 0,
      categoryTotals,
      experience: planAccess.isPlus ? "plus" : "standard",
      organizer: organizerContext,
    };

    const { data: creditData, error: creditError } = await supabase.rpc("claim_vera_message_credit");
    if (creditError || !creditData || typeof creditData !== "object") throw new Error("VERA_USAGE_UNAVAILABLE");
    const credit = creditData as { allowed?: boolean; plan?: "free" | "plus"; remaining?: number; dailyAllowance?: number; maxCredits?: number; resetAt?: string };
    const usage = {
      plan: credit.plan ?? (planAccess.isPlus ? "plus" : "free"),
      remaining: Number(credit.remaining ?? 0),
      dailyAllowance: Number(credit.dailyAllowance ?? (planAccess.isPlus ? 40 : 20)),
      maxCredits: Number(credit.maxCredits ?? (planAccess.isPlus ? 80 : 40)),
      resetAt: credit.resetAt ?? null,
    };
    if (credit.allowed !== true) {
      return NextResponse.json({
        error: "Llegaste al límite de mensajes de VERA por hoy. Tus créditos se renuevan automáticamente.",
        code: "VERA_DAILY_LIMIT_REACHED",
        usage,
      }, { status: 429 });
    }
    reservedCredit = true;

    const result = await getVeraProvider().generate({
      messages: input.messages,
      financialContext,
      memories: [],
    });
    reservedCredit = false;
    return NextResponse.json({ reply: result.text, usage });
  } catch (error) {
    if (reservedCredit && supabaseUrl && userId && process.env.NEXT_SUPABASE_SERVICE_ROLE_KEY) {
      try {
        const admin = createClient(supabaseUrl, process.env.NEXT_SUPABASE_SERVICE_ROLE_KEY, {
          auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
        });
        await admin.rpc("refund_vera_message_credit", { p_user_id: userId });
      } catch {
        console.error("[VERA_ORGANIZER_CREDIT_REFUND_FAILED]");
      }
    }
    const rawCode = error instanceof Error ? error.message : "";
    if (rawCode === "VERA_AI_NOT_CONFIGURED") {
      return NextResponse.json({ error: "VERA todavía no tiene su conexión de IA configurada." }, { status: 503 });
    }
    if (rawCode === "VERA_USAGE_UNAVAILABLE") {
      return NextResponse.json({ error: "El sistema de créditos de VERA todavía no está disponible." }, { status: 503 });
    }
    const safeCode = ["VERA_AI_NOT_CONFIGURED", "VERA_USAGE_UNAVAILABLE"].includes(rawCode) ? rawCode : "UNCLASSIFIED_SERVER_ERROR";
    console.error("[VERA_ORGANIZER_DIAGNOSTIC]", { code: safeCode });
    return NextResponse.json({ error: "No pudimos completar la consulta de VERA. Intentá nuevamente." }, { status: 500 });
  }
}
