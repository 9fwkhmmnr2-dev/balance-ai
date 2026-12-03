import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getFinancePlanAccess } from "@/lib/server/gold-access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Candidate = {
  type: string;
  module: string;
  title: string;
  body: string;
  severity?: "info" | "attention" | "urgent";
  key: string;
  tier?: "free" | "plus";
  entityType?: string;
  entityId?: string;
  payload?: Record<string, unknown>;
};

/**
 * Available notification types by module and minimum plan.
 * This is a feature catalog, not a delivery quota: each eligible event can
 * generate its own notification, protected by the event-specific dedupe key.
 */
const NOTIFICATION_CATALOG: Record<string, Record<string, "free" | "plus">> = {
  system: {
    account_setup_incomplete: "free",
    income_profile_incomplete: "free",
    profile_country_currency_missing: "plus",
    profile_pay_frequency_missing: "plus",
  },
  accounts: {
    accounts_not_configured: "free",
    account_negative_balance: "free",
    account_without_activity: "plus",
    accounts_multiple_currencies: "plus",
  },
  movements: {
    movement_first_entry_reminder: "free",
    movement_uncategorized_entries: "free",
    movement_tracking_inactive: "plus",
    movement_expense_spike: "plus",
  },
  objectives: {
    goal_deadline_approaching: "free",
    goal_deadline_passed: "free",
    goal_progress_milestone: "plus",
    goal_without_recent_contribution: "plus",
  },
  operations: {
    commitment_overdue: "free",
    commitment_due_soon: "free",
    recurring_rule_due_soon: "plus",
    commitment_missing_due_date: "plus",
    recurring_rule_missing_next_date: "plus",
  },
  organizer: {
    organizer_event_overdue: "free",
    organizer_event_approaching: "free",
    organizer_business_account_due: "plus",
    organizer_budget_threshold: "plus",
    organizer_event_without_date: "plus",
  },
  algorithm: {
    monthly_cashflow_negative: "free",
    monthly_expense_concentration: "free",
    monthly_expense_increase: "plus",
    monthly_income_decrease: "plus",
  },
};

const dayKey = (date: Date) => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Argentina/Buenos_Aires",
    year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(date);
  const part = (type: string) => parts.find(item => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
};
const shiftDay = (key: string, days: number) => {
  const [year, month, day] = key.split("-").map(Number);
  const shifted = new Date(Date.UTC(year, month - 1, day + days));
  return shifted.toISOString().slice(0, 10);
};
async function optionalRows<T>(query: PromiseLike<{ data: T[] | null; error: { code?: string } | null }>) {
  const result = await query;
  if (result.error) {
    if (["42P01", "PGRST205", "42703"].includes(result.error.code ?? "")) return [] as T[];
    throw new Error("No pudimos revisar uno de los módulos para generar notificaciones.");
  }
  return (result.data ?? []) as T[];
}

export async function POST(request: Request) {
  const authorization = request.headers.get("authorization") ?? "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!token) return NextResponse.json({ error: "Tu sesión no está disponible." }, { status: 401 });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return NextResponse.json({ error: "El servicio de notificaciones no está configurado." }, { status: 503 });

  const supabase = createClient(url, key, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data: auth, error: authError } = await supabase.auth.getUser(token);
  if (authError || !auth.user) return NextResponse.json({ error: "Tu sesión venció." }, { status: 401 });

  try {
    const userId = auth.user.id;
    const [{ data: preferences }, planAccess] = await Promise.all([
      supabase.from("finance_notification_preferences")
        .select("in_app_enabled,module_preferences")
        .eq("user_id", userId).maybeSingle(),
      getFinancePlanAccess(supabase, userId),
    ]);
    if (preferences?.in_app_enabled === false) return NextResponse.json({ created: 0, skipped: "disabled" });

    const modules = preferences?.module_preferences && typeof preferences.module_preferences === "object"
      ? preferences.module_preferences as Record<string, boolean> : {};
    const now = new Date();
    const today = dayKey(now);
    const month = today.slice(0, 7);
    const [year, monthNumber] = month.split("-").map(Number);
    const previousMonthDate = new Date(Date.UTC(year, monthNumber - 2, 1));
    const previousMonth = previousMonthDate.toISOString().slice(0, 7);
    const candidates: Candidate[] = [];

    const [
      profileRows, accountRows, movementRows, transferRows, goalRows, recurringRows,
      commitmentRows, calendarRows, budgetRows, businessAccountRows,
    ] = await Promise.all([
      optionalRows<any>(supabase.from("financial_profiles")
        .select("onboarding_completed,country_code,default_currency,pay_frequency,typical_income,created_at")
        .eq("user_id", userId).limit(1)),
      optionalRows<any>(supabase.from("financial_accounts")
        .select("id,name,currency,initial_balance,is_archived,created_at")
        .eq("user_id", userId).eq("is_archived", false).limit(300)),
      optionalRows<any>(supabase.from("movements")
        .select("id,account_id,type,amount,currency,movement_date,created_at,category")
        .eq("user_id", userId).is("voided_at", null)
        .gte("movement_date", shiftDay(today, -400)).limit(5000)),
      optionalRows<any>(supabase.from("account_transfers")
        .select("from_account_id,to_account_id,amount,currency")
        .eq("user_id", userId).limit(3000)),
      optionalRows<any>(supabase.from("financial_goals")
        .select("id,title,target_amount,currency,status,target_date,created_at")
        .eq("user_id", userId).in("status", ["active","paused"]).limit(300)),
      optionalRows<any>(supabase.from("finance_recurring_rules")
        .select("id,title,event_type,amount,currency,next_due_date,is_active")
        .eq("user_id", userId).eq("is_active", true).limit(500)),
      optionalRows<any>(supabase.from("financial_commitments")
        .select("id,name,due_date,amount,currency,is_active")
        .eq("user_id", userId).eq("is_active", true).limit(500)),
      optionalRows<any>(supabase.from("finance_organizer_calendar_events")
        .select("id,title,due_date,status")
        .eq("user_id", userId).in("status", ["pending","in_progress"]).limit(500)),
      optionalRows<any>(supabase.from("finance_organizer_budgets")
        .select("id,month_start,category,amount_limit,currency")
        .eq("user_id", userId).eq("month_start", `${month}-01`).limit(300)),
      optionalRows<any>(supabase.from("finance_organizer_business_accounts")
        .select("id,title,due_date,status,amount,currency,account_type")
        .eq("user_id", userId).eq("status", "open").limit(500)),
    ]);

    const profile = profileRows[0] ?? null;
    const activeAccounts = accountRows;
    const movements = movementRows;
    const transfers = transferRows;
    const goals = goalRows;
    const recurringRules = recurringRows;
    const commitments = commitmentRows;
    const calendarEvents = calendarRows;
    const budgets = budgetRows;
    const businessAccounts = businessAccountRows;

    // Cuenta y configuración: solo se señalan campos realmente ausentes.
    const missingSetup: string[] = [];
    if (!profile) missingSetup.push("perfil financiero");
    else if (!profile.onboarding_completed) missingSetup.push("configuración inicial");
    if (missingSetup.length) {
      candidates.push({
        type: "account_setup_incomplete", module: "system",
        title: "Todavía faltan datos de tu cuenta",
        body: `Podés completar: ${missingSetup.join(", ")}. Así FINANCE.TRACK puede ajustar mejor sus herramientas y avisos.`,
        severity: "attention", key: `setup:${missingSetup.slice().sort().join("|")}`,
        payload: { missing_fields: missingSetup },
      });
    }
    if (profile && (!profile.typical_income || Number(profile.typical_income) <= 0)) {
      candidates.push({
        type: "income_profile_incomplete", module: "system",
        title: "Completá tu referencia de ingresos",
        body: "Todavía no hay un ingreso de referencia configurado. Podés agregarlo en tu perfil para mejorar el seguimiento.",
        key: "income-reference-missing",
      });
    }
    if (profile?.onboarding_completed && (!profile.country_code || !profile.default_currency)) {
      candidates.push({
        type: "profile_country_currency_missing", module: "system",
        title: "Personalizá tu configuración regional",
        body: "Completá tu país y moneda principal para que los formatos y las comparaciones coincidan con tu configuración.",
        key: "profile-country-currency-missing",
      });
    }
    if (profile?.onboarding_completed && (!profile.pay_frequency || profile.pay_frequency === "not_set")) {
      candidates.push({
        type: "profile_pay_frequency_missing", module: "system",
        title: "Configurá la frecuencia de tus ingresos",
        body: "Indicar cada cuánto recibís ingresos ayuda a ordenar el seguimiento de tu flujo de dinero.",
        key: "profile-pay-frequency-missing",
      });
    }

    // Mis cuentas: no se generan alertas sobre saldos que no puedan calcularse.
    if (activeAccounts.length === 0) {
      candidates.push({
        type: "accounts_not_configured", module: "accounts",
        title: "Todavía no configuraste tus cuentas",
        body: "Agregá al menos una cuenta para consultar tu dinero disponible y ordenar tus movimientos.",
        severity: "attention", key: "no-active-accounts",
      });
    }
    const accountBalances = new Map<string, number>();
    activeAccounts.forEach(account => accountBalances.set(account.id, Number(account.initial_balance) || 0));
    movements.forEach(movement => {
      if (!movement.account_id || !accountBalances.has(movement.account_id)) return;
      const account = activeAccounts.find(item => item.id === movement.account_id);
      if (account && account.currency !== movement.currency) return;
      const current = accountBalances.get(movement.account_id) ?? 0;
      const amount = Number(movement.amount) || 0;
      accountBalances.set(movement.account_id, current + (movement.type === "income" ? amount : -amount));
    });
    transfers.forEach(transfer => {
      const amount = Number(transfer.amount) || 0;
      const from = activeAccounts.find(account => account.id === transfer.from_account_id);
      const to = activeAccounts.find(account => account.id === transfer.to_account_id);
      if (from && from.currency === transfer.currency) accountBalances.set(from.id, (accountBalances.get(from.id) ?? 0) - amount);
      if (to && to.currency === transfer.currency) accountBalances.set(to.id, (accountBalances.get(to.id) ?? 0) + amount);
    });
    const activeCurrencySet = new Set(activeAccounts.map(account => String(account.currency || "")).filter(Boolean));
    if (activeCurrencySet.size > 1) candidates.push({
      type: "accounts_multiple_currencies", module: "accounts",
      title: "Tenés cuentas en distintas monedas",
      body: "Mantené presente la moneda de cada cuenta al comparar saldos: los importes se muestran por separado y no representan una conversión automática.",
      key: `accounts-multiple-currencies:${[...activeCurrencySet].sort().join("-")}`,
      payload: { currencies: [...activeCurrencySet].sort() },
    });
    const activeMovementAccountIds = new Set(movements.map(row => row.account_id).filter(Boolean));
    const activeTransferAccountIds = new Set(transfers.flatMap(row => [row.from_account_id, row.to_account_id]).filter(Boolean));
    activeAccounts.forEach(account => {
      const createdAt = account.created_at ? new Date(account.created_at).getTime() : now.getTime();
      if (!activeMovementAccountIds.has(account.id) && !activeTransferAccountIds.has(account.id) &&
          now.getTime() - createdAt >= 30 * 24 * 60 * 60 * 1000) {
        candidates.push({
          type: "account_without_activity", module: "accounts",
          title: `Todavía no registraste actividad en “${account.name}”`,
          body: "Si usás esta cuenta, podés registrar sus movimientos para mantener actualizado el saldo calculado.",
          key: `account-without-activity:${account.id}:${month}`,
          entityType: "financial_account", entityId: account.id,
        });
      }
      const balance = accountBalances.get(account.id) ?? 0;
      if (balance < 0) candidates.push({
        type: "account_negative_balance", module: "accounts",
        title: `Revisá el saldo de ${account.name}`,
        body: "El saldo calculado con el balance inicial y los movimientos registrados quedó por debajo de cero. Verificá que los datos estén actualizados.",
        severity: "attention", key: `negative-balance:${account.id}:${month}`,
        entityType: "financial_account", entityId: account.id,
      });
    });

    // Movimientos: recordatorio de inicio o reactivación, sin inventar actividad.
    const lastMovement = movements.reduce((latest, row) => {
      const value = String(row.movement_date ?? row.created_at ?? "");
      return value > latest ? value : latest;
    }, "");
    const profileCreated = profile?.created_at ? new Date(profile.created_at) : null;
    if (!movements.length && profileCreated && now.getTime() - profileCreated.getTime() >= 48 * 60 * 60 * 1000) {
      candidates.push({
        type: "movement_first_entry_reminder", module: "movements",
        title: "Empezá a registrar tu actividad",
        body: "Todavía no hay movimientos guardados. Cuando registres ingresos y gastos, vas a poder seguir tu evolución.",
        key: "no-movements-first-entry",
      });
    } else if (lastMovement && lastMovement < shiftDay(today, -30)) {
      candidates.push({
        type: "movement_tracking_inactive", module: "movements",
        title: "Hace un tiempo que no actualizás tus movimientos",
        body: "Tu último movimiento registrado tiene más de 30 días. Si hubo actividad nueva, podés actualizarla para mantener el seguimiento al día.",
        key: `movement-inactive:${month}`,
      });
    }

    const uncategorizedMovements = movements.filter(row => !String(row.category ?? "").trim());
    if (uncategorizedMovements.length >= 3) {
      candidates.push({
        type: "movement_uncategorized_entries", module: "movements",
        title: "Tenés movimientos sin categoría",
        body: `Hay ${uncategorizedMovements.length} movimientos sin categoría. Organizarlos mejora la lectura de tus gastos.`,
        severity: "info", key: `movement-uncategorized:${month}:${uncategorizedMovements.length}`,
        payload: { count: uncategorizedMovements.length },
      });
    }
    const recentExpenses = movements.filter(row => row.type === "expense" && String(row.movement_date) >= shiftDay(today, -60) && String(row.movement_date) < today);
    const expenseGroups = new Map<string, number[]>();
    recentExpenses.forEach(row => {
      const group = expenseGroups.get(String(row.currency)) ?? [];
      group.push(Number(row.amount) || 0);
      expenseGroups.set(String(row.currency), group);
    });
    const median = (values: number[]) => {
      const sorted = [...values].sort((a, b) => a - b);
      const middle = Math.floor(sorted.length / 2);
      return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
    };
    movements.filter(row => row.type === "expense" && String(row.movement_date) === today).forEach(row => {
      const history = expenseGroups.get(String(row.currency)) ?? [];
      const amount = Number(row.amount) || 0;
      const baseline = history.length >= 5 ? median(history) : 0;
      if (baseline > 0 && amount >= baseline * 2.5) candidates.push({
        type: "movement_expense_spike", module: "movements",
        title: "Registraste un gasto mayor a tu referencia reciente",
        body: `Este gasto en ${row.currency} supera 2,5 veces la mediana de tus gastos de los últimos 60 días. Revisá el registro por si necesitás corregirlo.`,
        severity: "attention", key: `movement-expense-spike:${row.id}`,
        entityType: "movement", entityId: row.id,
        payload: { amount, currency: row.currency, baseline, sample_size: history.length },
      });
    });

    // Objetivos: fechas y progreso se calculan con aportes reales.
    const contributions = goals.length
      ? await optionalRows<any>(supabase.from("financial_goal_contributions")
          .select("goal_id,amount,contributed_at").eq("user_id", userId)
          .in("goal_id", goals.map(goal => goal.id)).limit(5000))
      : [];
    const savedByGoal = new Map<string, number>();
    contributions.forEach(row => savedByGoal.set(row.goal_id, (savedByGoal.get(row.goal_id) ?? 0) + Number(row.amount || 0)));
    goals.forEach(goal => {
      if (!goal.target_date) return;
      const due = String(goal.target_date);
      if (due >= today && due <= shiftDay(today, 7)) {
        candidates.push({
          type: "goal_deadline_approaching", module: "objectives",
          title: `Se acerca la fecha de “${goal.title}”`,
          body: `Tu objetivo tiene como fecha prevista el ${new Date(due + "T12:00:00").toLocaleDateString("es-AR")}.`,
          severity: "attention", key: `goal-due:${goal.id}:${due}`,
          entityType: "financial_goal", entityId: goal.id,
        });
      } else if (due < today && goal.status === "active") {
        candidates.push({
          type: "goal_deadline_passed", module: "objectives",
          title: `Revisá el plazo de “${goal.title}”`,
          body: "La fecha objetivo ya pasó. Podés actualizar el plazo o revisar el progreso registrado.",
          severity: "attention", key: `goal-overdue:${goal.id}:${due}`,
          entityType: "financial_goal", entityId: goal.id,
        });
      }
      const target = Number(goal.target_amount) || 0;
      const saved = savedByGoal.get(goal.id) ?? 0;
      const goalCreatedAt = goal.created_at ? new Date(goal.created_at).getTime() : now.getTime();
      const goalContributions = contributions.filter(row => row.goal_id === goal.id);
      const latestContribution = goalContributions.reduce((latest, row) => {
        const timestamp = new Date(row.contributed_at).getTime();
        return Number.isFinite(timestamp) ? Math.max(latest, timestamp) : latest;
      }, 0);
      if (goal.status === "active" && now.getTime() - goalCreatedAt >= 30 * 24 * 60 * 60 * 1000 &&
          (!latestContribution || now.getTime() - latestContribution >= 30 * 24 * 60 * 60 * 1000)) {
        candidates.push({
          type: "goal_without_recent_contribution", module: "objectives",
          title: `Hace tiempo que no actualizás “${goal.title}”`,
          body: "No hay aportes registrados durante los últimos 30 días. Si avanzaste por fuera de FINANCE.TRACK, podés actualizar el progreso.",
          severity: "info", key: `goal-no-recent-contribution:${goal.id}:${month}`,
          entityType: "financial_goal", entityId: goal.id,
        });
      }
      if (planAccess.isPlus && target > 0) {
        [25, 50, 75, 100].forEach(milestone => {
          if (saved / target * 100 >= milestone) candidates.push({
            type: "goal_progress_milestone", module: "objectives",
            title: milestone === 100 ? `Completaste “${goal.title}”` : `“${goal.title}” alcanzó el ${milestone}%`,
            body: `El progreso registrado llegó al ${milestone}% de tu objetivo.`,
            severity: milestone === 100 ? "info" : "info",
            key: `goal-milestone:${goal.id}:${milestone}`,
            entityType: "financial_goal", entityId: goal.id,
            payload: { milestone, saved, target, currency: goal.currency },
          });
        });
      }
    });

    // Operaciones: compromisos y reglas recurrentes existentes.
    commitments.forEach(item => {
      if (!item.due_date) {
        candidates.push({
          type: "commitment_missing_due_date", module: "operations",
          title: `Completá el vencimiento de “${item.name}”`,
          body: "Este compromiso está activo, pero no tiene una fecha de vencimiento registrada.",
          severity: "info", key: `commitment-missing-due:${item.id}`,
          entityType: "financial_commitment", entityId: item.id,
        });
        return;
      }
      const due = String(item.due_date);
      if (due < today) candidates.push({
        type: "commitment_overdue", module: "operations",
        title: `Revisá el vencimiento de “${item.name}”`,
        body: "El compromiso figura con una fecha anterior a hoy y continúa activo.",
        severity: "urgent", key: `commitment-overdue:${item.id}:${due}`,
        entityType: "financial_commitment", entityId: item.id,
      });
      else if (due <= shiftDay(today, 7)) candidates.push({
        type: "commitment_due_soon", module: "operations",
        title: `Se acerca “${item.name}”`,
        body: `El vencimiento está previsto para el ${new Date(due + "T12:00:00").toLocaleDateString("es-AR")}.`,
        severity: "attention", key: `commitment-due:${item.id}:${due}`,
        entityType: "financial_commitment", entityId: item.id,
      });
    });
    recurringRules.forEach(rule => {
      if (!rule.next_due_date) {
        candidates.push({
          type: "recurring_rule_missing_next_date", module: "operations",
          title: `Revisá la próxima fecha de “${rule.title}”`,
          body: "La regla recurrente está activa, pero no tiene una próxima fecha configurada.",
          severity: "info", key: `recurring-missing-next-date:${rule.id}`,
          entityType: "finance_recurring_rule", entityId: rule.id,
        });
        return;
      }
      const due = String(rule.next_due_date);
      if (due >= today && due <= shiftDay(today, 3)) candidates.push({
        type: "recurring_rule_due_soon", module: "operations",
        title: `Próximo movimiento: “${rule.title}”`,
        body: `La regla recurrente tiene su próxima fecha el ${new Date(due + "T12:00:00").toLocaleDateString("es-AR")}.`,
        severity: "info", key: `recurring-due:${rule.id}:${due}`,
        entityType: "finance_recurring_rule", entityId: rule.id,
      });
    });

    // Seguimiento del Organizador: eventos y cuentas comerciales con vencimientos.
    calendarEvents.forEach(event => {
      if (!event.due_date) {
        candidates.push({
          type: "organizer_event_without_date", module: "organizer",
          title: `Agregá una fecha a “${event.title}”`,
          body: "Este evento sigue pendiente, pero no tiene una fecha asignada en el Organizador.",
          severity: "info", key: `organizer-event-no-date:${event.id}`,
          entityType: "organizer_calendar_event", entityId: event.id,
        });
        return;
      }
      const due = String(event.due_date);
      if (due < today) candidates.push({
        type: "organizer_event_overdue", module: "organizer",
        title: `Tenés pendiente “${event.title}”`,
        body: "El evento del Organizador tiene una fecha pasada y sigue pendiente.",
        severity: "attention", key: `organizer-event-overdue:${event.id}:${due}`,
        entityType: "organizer_calendar_event", entityId: event.id,
      });
      else if (due <= shiftDay(today, 2)) candidates.push({
        type: "organizer_event_approaching", module: "organizer",
        title: `Próximo en tu Organizador: “${event.title}”`,
        body: `Está previsto para el ${new Date(due + "T12:00:00").toLocaleDateString("es-AR")}.`,
        severity: "info", key: `organizer-event-due:${event.id}:${due}`,
        entityType: "organizer_calendar_event", entityId: event.id,
      });
    });
    businessAccounts.forEach(item => {
      if (!item.due_date) return;
      const due = String(item.due_date);
      if (due <= shiftDay(today, 3)) candidates.push({
        type: "organizer_business_account_due", module: "organizer",
        title: `${item.account_type === "receivable" ? "Cobro" : "Pago"} próximo: “${item.title}”`,
        body: `La fecha registrada es ${new Date(due + "T12:00:00").toLocaleDateString("es-AR")}.`,
        severity: due < today ? "attention" : "info",
        key: `organizer-business-due:${item.id}:${due}`,
        entityType: "organizer_business_account", entityId: item.id,
      });
    });

    // Algoritmo: comparaciones dentro de la misma moneda y con historial suficiente.
    const expenseByMonthCurrency = new Map<string, { total: number; count: number }>();
    movements.filter(row => row.type === "expense").forEach(row => {
      const key = `${String(row.movement_date).slice(0, 7)}:${row.currency}`;
      const current = expenseByMonthCurrency.get(key) ?? { total: 0, count: 0 };
      current.total += Number(row.amount) || 0;
      current.count += 1;
      expenseByMonthCurrency.set(key, current);
    });
    for (const [key, current] of expenseByMonthCurrency) {
      const [period, currency] = key.split(":");
      if (period !== month || current.count < 3) continue;
      const previous = expenseByMonthCurrency.get(`${previousMonth}:${currency}`);
      if (previous && previous.count >= 3 && previous.total > 0 && current.total >= previous.total * 1.3) {
        candidates.push({
          type: "monthly_expense_increase", module: "algorithm",
          title: "Tus gastos vienen por encima del mes anterior",
          body: `En ${currency}, los gastos registrados de este mes superan en al menos un 30% el total del mes anterior. Es una comparación parcial si el mes todavía no terminó.`,
          severity: "attention", key: `expense-increase:${month}:${currency}`,
          payload: { currency, current: current.total, previous: previous.total },
        });
      }
    }
    for (const [key, current] of expenseByMonthCurrency) {
      const [period, currency] = key.split(":");
      if (period !== month || current.count < 5 || current.total <= 0) continue;
      const categoryTotals = new Map<string, number>();
      movements.filter(row => row.type === "expense" && String(row.movement_date).slice(0, 7) === month && row.currency === currency)
        .forEach(row => {
          const category = String(row.category || "Sin categoría");
          categoryTotals.set(category, (categoryTotals.get(category) ?? 0) + (Number(row.amount) || 0));
        });
      if (categoryTotals.size < 2) continue;
      const [category, categoryTotal] = [...categoryTotals.entries()].sort((a, b) => b[1] - a[1])[0];
      if (categoryTotal / current.total >= 0.6) candidates.push({
        type: "monthly_expense_concentration", module: "algorithm",
        title: "Una categoría concentra gran parte de tus gastos",
        body: `“${category}” representa al menos el 60% de tus gastos registrados en ${currency} este mes. Revisá si refleja tus prioridades actuales.`,
        severity: "info", key: `expense-concentration:${month}:${currency}:${category}`,
        payload: { currency, category, category_total: categoryTotal, total: current.total },
      });
    }
    const currentExpenses = movements.filter(row => row.type === "expense" && String(row.movement_date).slice(0, 7) === month);
    const currentIncome = movements.filter(row => row.type === "income" && String(row.movement_date).slice(0, 7) === month);
    const previousIncome = movements.filter(row => row.type === "income" && String(row.movement_date).slice(0, 7) === previousMonth);
    const incomeCurrencies = new Set([...currentIncome, ...previousIncome].map(row => row.currency));
    incomeCurrencies.forEach(currency => {
      const currentTotal = currentIncome.filter(row => row.currency === currency).reduce((sum, row) => sum + (Number(row.amount) || 0), 0);
      const previousTotal = previousIncome.filter(row => row.currency === currency).reduce((sum, row) => sum + (Number(row.amount) || 0), 0);
      const currentCount = currentIncome.filter(row => row.currency === currency).length;
      const previousCount = previousIncome.filter(row => row.currency === currency).length;
      if (previousCount >= 2 && currentCount >= 1 && previousTotal > 0 && currentTotal <= previousTotal * 0.7) {
        candidates.push({
          type: "monthly_income_decrease", module: "algorithm",
          title: "Tus ingresos registrados bajaron frente al mes anterior",
          body: `En ${currency}, los ingresos cargados este mes están al menos un 30% por debajo del mes anterior. La comparación es parcial si el mes todavía no terminó.`,
          severity: "attention", key: `income-decrease:${month}:${currency}`,
          payload: { currency, current: currentTotal, previous: previousTotal },
        });
      }
    });
    const currencies = new Set([...currentExpenses, ...currentIncome].map(row => row.currency));
    currencies.forEach(currency => {
      const spent = currentExpenses.filter(row => row.currency === currency).reduce((sum, row) => sum + Number(row.amount || 0), 0);
      const income = currentIncome.filter(row => row.currency === currency).reduce((sum, row) => sum + Number(row.amount || 0), 0);
      if (spent > income && currentExpenses.filter(row => row.currency === currency).length >= 3) candidates.push({
        type: "monthly_cashflow_negative", module: "algorithm",
        title: "Tus gastos superan los ingresos registrados",
        body: `En ${currency}, los movimientos de este mes muestran más gastos que ingresos. Es una lectura del registro actual, no una proyección.`,
        severity: "attention", key: `cashflow-negative:${month}:${currency}`,
      });
    });
    budgets.forEach(budget => {
      if (!planAccess.isPlus) return;
      const spent = currentExpenses.filter(row => row.currency === budget.currency && (row.category || "Sin categoría") === budget.category)
        .reduce((sum, row) => sum + Number(row.amount || 0), 0);
      const limit = Number(budget.amount_limit) || 0;
      if (limit > 0 && spent >= limit * 0.8) candidates.push({
        type: "organizer_budget_threshold", module: "organizer",
        title: `El presupuesto de “${budget.category}” está cerca del límite`,
        body: `Registraste el ${Math.round(spent / limit * 100)}% del importe definido para este período.`,
        severity: spent >= limit ? "attention" : "info",
        key: `budget-threshold:${budget.id}:${month}`,
        entityType: "finance_organizer_budget", entityId: budget.id,
        payload: { spent, limit, currency: budget.currency },
      });
    });

    // El plan habilita tipos del catálogo; no limita la cantidad de eventos recibidos.
    let created = 0;
    let skippedByPlan = 0;
    for (const item of candidates) {
      const minimumPlan = NOTIFICATION_CATALOG[item.module]?.[item.type];
      if (!minimumPlan) continue;
      if (minimumPlan === "plus" && !planAccess.isPlus) {
        skippedByPlan += 1;
        continue;
      }
      if (modules[item.module] === false) continue;
      const { error } = await supabase.from("finance_notifications").insert({
        user_id: userId,
        notification_type: item.type,
        title: item.title,
        body: item.body,
        severity: item.severity ?? "info",
        status: "unread",
        source_module: item.module,
        source_entity_type: item.entityType ?? null,
        source_entity_id: item.entityId ?? null,
        payload: { ...(item.payload ?? {}), plan: planAccess.isPlus ? "plus" : "free", minimum_plan: minimumPlan },
        dedupe_key: `auto:${item.key}`,
      });
      if (!error) {
        created += 1;
      } else if (error.code !== "23505") {
        console.error("[FINANCE_AUTO_NOTIFICATION_INSERT_FAILED]", { code: error.code, module: item.module, type: item.type });
      }
    }

    return NextResponse.json({
      created,
      skipped_by_plan: skippedByPlan,
      plan: planAccess.isPlus ? "plus" : "free",
      checked_modules: ["system","accounts","movements","objectives","operations","organizer","algorithm"],
      skipped_modules: ["savings"],
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[FINANCE_AUTO_NOTIFICATIONS_EVALUATION_FAILED]", error);
    return NextResponse.json({ error: error instanceof Error ? error.message : "No pudimos revisar las notificaciones automáticas." }, { status: 500 });
  }
}
