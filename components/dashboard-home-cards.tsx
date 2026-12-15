"use client";

import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import MobileMenu from "./mobile-menu";
import HomeQuickAccess from "./home-quick-access";
import HomeGuidedTour from "./home-guided-tour";
import type { ReactNode } from "react";

type Movement = {
  id: string;
  type: "income" | "expense";
  amount: number;
  currency: string;
  movement_date: string;
  description: string;
  category: string;
  recurring_rule_id: string | null;
  recurring_period_date: string | null;
  voided_at: string | null;
};
type Account = { id: string; name: string; currency: string; balance: number; is_featured: boolean | null };
type Goal = { id: string; title: string; target_amount: number; currency: string; target_date: string | null; status: string; is_priority: boolean };
type GoalMovement = { goal_id: string; type: "income" | "expense"; amount: number | string; goal_amount: number | string; status: string };
type RecurringRule = { id: string; event_type: "income" | "expense"; amount: number | string; currency: string; frequency: "weekly" | "biweekly" | "monthly" | "yearly"; start_date: string; next_due_date: string; end_date: string | null; is_active: boolean };
type Task = { id: string; title: string; due_date: string | null; status: string };
type CalendarEvent = { id: string; title: string; due_date: string; amount: number; currency: string; event_type: "income" | "expense"; status: "pending" | "completed" | "cancelled"; linked_movement_id: string | null };
type Quote = { id: string; currency: string; buy: number; sell: number; lastScrapedAt: string; stale: boolean; marketClosed: boolean };

const dateKey = (date: Date) => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
const money = (amount: number, currency: string) => {
  try { return new Intl.NumberFormat("es-AR", { style: "currency", currency, maximumFractionDigits: 0 }).format(amount); }
  catch { return currency + " " + Math.round(amount).toLocaleString("es-AR"); }
};
const dateLabel = (value: string | null) => value ? new Date(value + "T12:00:00").toLocaleDateString("es-AR", { day: "numeric", month: "short" }) : "Sin fecha";
const optionalTable = (code?: string) => code === "42P01" || code === "PGRST205";

function quoteRate(code: string, side: "buy" | "sell", quotes: Quote[]) {
  if (code === "ARS") return { value: 1, stale: false };
  const candidates = quotes
    .filter((quote) => quote.currency === code && Number.isFinite(quote[side]) && quote[side] > 0)
    .sort((a, b) => Date.parse(b.lastScrapedAt) - Date.parse(a.lastScrapedAt));
  const selected = candidates.find((quote) => !quote.stale) ?? candidates[0];
  return selected ? { value: selected[side], stale: selected.stale } : null;
}

function toProfileCurrency(value: number, from: string, target: string, quotes: Quote[]) {
  if (from === target) return value;
  const fromRate = quoteRate(from, "buy", quotes);
  const targetRate = quoteRate(target, "sell", quotes);
  if (!fromRate || !targetRate) return null;
  return value * fromRate.value / targetRate.value;
}

function usesStaleQuote(from: string, target: string, quotes: Quote[]) {
  if (from === target) return false;
  return Boolean(quoteRate(from, "buy", quotes)?.stale || quoteRate(target, "sell", quotes)?.stale);
}

function addRecurringDate(value: string, frequency: RecurringRule["frequency"], startDate: string) {
  const date = new Date(value + "T12:00:00");
  if (frequency === "weekly") date.setDate(date.getDate() + 7);
  else if (frequency === "biweekly") date.setDate(date.getDate() + 14);
  else if (frequency === "yearly") date.setFullYear(date.getFullYear() + 1);
  else {
    const targetDay = new Date(startDate + "T12:00:00").getDate();
    date.setDate(1);
    date.setMonth(date.getMonth() + 1);
    const lastDay = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
    date.setDate(Math.min(targetDay, lastDay));
  }
  return dateKey(date);
}

function Sparkline({ values }: { values: number[] }) {
  if (values.length < 2) return <div className="ft-home-spark-empty">La tendencia aparecerá con más registros.</div>;
  const min = Math.min(0, ...values);
  const max = Math.max(1, ...values);
  const range = Math.max(1, max - min);
  const points = values.map((value, index) => {
    const x = 2 + (index / (values.length - 1)) * 196;
    const y = 30 - ((value - min) / range) * 25;
    return x + "," + y;
  }).join(" ");
  return <svg className="ft-home-sparkline" viewBox="0 0 200 34" role="img" aria-label="Tendencia diaria del balance neto"><polyline points={points} fill="none" stroke="#C8A96B" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}

export default function DashboardHomeCards({ currency, movements, accounts, workspaceSelector }: { currency: string; movements: Movement[]; accounts: Account[]; workspaceSelector?: ReactNode }) {
  const [fxQuotes, setFxQuotes] = useState<Quote[]>([]);
  const [goal, setGoal] = useState<Goal | null>(null);
  const [goalSaved, setGoalSaved] = useState(0);
  const [goalSavings, setGoalSavings] = useState(0);
  const [hasActiveGoal, setHasActiveGoal] = useState(false);
  const [recurringRules, setRecurringRules] = useState<RecurringRule[]>([]);
  const [isPlus, setIsPlus] = useState(false);
  const [chartMode, setChartMode] = useState<"expense" | "income">("expense");
  const [liquidityMode, setLiquidityMode] = useState<"today" | "monthEnd">("today");
  const [nextTask, setNextTask] = useState<Task | null>(null);
  const [nextEvent, setNextEvent] = useState<CalendarEvent | null>(null);
  const [calendarEvents, setCalendarEvents] = useState<CalendarEvent[]>([]);
  const [contextLoaded, setContextLoaded] = useState(false);

  const now = new Date();
  const today = dateKey(now);
  const monthStart = dateKey(new Date(now.getFullYear(), now.getMonth(), 1));
  const monthEnd = dateKey(new Date(now.getFullYear(), now.getMonth() + 1, 0));
  const currentMonth = useMemo(() => movements.filter((item) => !item.voided_at && item.currency === currency && item.movement_date >= monthStart && item.movement_date <= today), [movements, currency, monthStart, today]);
  const income = currentMonth.filter((item) => item.type === "income").reduce((sum, item) => sum + Number(item.amount), 0);
  const expenses = currentMonth.filter((item) => item.type === "expense").reduce((sum, item) => sum + Number(item.amount), 0);
  const net = income - expenses;

  const trend = useMemo(() => Array.from({ length: 30 }, (_, index) => {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (29 - index));
    const key = dateKey(day);
    return movements.filter((item) => !item.voided_at && item.currency === currency && item.movement_date === key).reduce((sum, item) => sum + (item.type === "income" ? 1 : -1) * Number(item.amount), 0);
  }), [movements, currency, today]);

  const lastSevenStart = dateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6));
  const previousSevenStart = dateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 13));
  const previousSevenEnd = dateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 7));
  const categoryChange = useMemo(() => {
    const sums = (from: string, to: string) => {
      const map = new Map<string, number>();
      movements.filter((item) => !item.voided_at && item.currency === currency && item.type === "expense" && item.movement_date >= from && item.movement_date <= to).forEach((item) => {
        const key = item.category?.trim() || "Sin categoría";
        map.set(key, (map.get(key) ?? 0) + Number(item.amount));
      });
      return map;
    };
    const current = sums(lastSevenStart, today);
    const previous = sums(previousSevenStart, previousSevenEnd);
    return Array.from(current, ([name, amount]) => ({ name, amount, previous: previous.get(name) ?? 0 }))
      .sort((a, b) => (b.amount - b.previous) - (a.amount - a.previous))[0] ?? null;
  }, [movements, currency, lastSevenStart, previousSevenStart, previousSevenEnd, today]);

  const currencyBreakdown = useMemo(() => {
    const totals = new Map<string, number>();
    for (const account of accounts) {
      const balance = Math.max(0, Number(account.balance) || 0);
      if (balance <= 0) continue;
      totals.set(account.currency, (totals.get(account.currency) ?? 0) + balance);
    }
    return Array.from(totals, ([code, amount]) => ({ code, amount }))
      .sort((a, b) => a.code.localeCompare(b.code));
  }, [accounts]);
  const selectedCurrencyLiquidity = accounts.reduce((sum, account) => sum + (toProfileCurrency(Math.max(0, Number(account.balance)), account.currency, currency, fxQuotes) ?? 0), 0);
  const featuredAccounts = useMemo(() => {
    const ranked = accounts.map((account) => ({
      account,
      converted: toProfileCurrency(Number(account.balance), account.currency, currency, fxQuotes)
    }));
    const compare = (a: typeof ranked[number], b: typeof ranked[number]) =>
      (b.converted ?? Number.NEGATIVE_INFINITY) - (a.converted ?? Number.NEGATIVE_INFINITY);
    const manual = ranked.filter((item) => item.account.is_featured === true).sort(compare);
    const automatic = ranked.filter((item) => item.account.is_featured === null).sort(compare);
    return [...manual, ...automatic].slice(0, 3).map((item) => item.account);
  }, [accounts, currency, fxQuotes]);
  const liquidityProjection = useMemo(() => {
    let current = 0;
    let partial = false;
    for (const account of accounts) {
      const converted = toProfileCurrency(Math.max(0, Number(account.balance)), account.currency, currency, fxQuotes);
      if (converted === null) partial = true;
      else {
        current += converted;
        if (usesStaleQuote(account.currency, currency, fxQuotes)) partial = true;
      }
    }
    let recurringIncome = 0;
    let recurringExpense = 0;
    for (const rule of recurringRules) {
      if (!rule.is_active || rule.start_date > monthEnd || (rule.end_date && rule.end_date < today)) continue;
      const converted = toProfileCurrency(Number(rule.amount), rule.currency, currency, fxQuotes);
      if (converted === null) { partial = true; continue; }
      if (usesStaleQuote(rule.currency, currency, fxQuotes)) partial = true;
      const related = movements.filter((item) => !item.voided_at && item.recurring_rule_id === rule.id);
      const confirmedDates = new Set(related.map((item) => item.recurring_period_date || item.movement_date));
      let occurrence = rule.next_due_date;
      let guard = 0;
      while (occurrence < today && guard < 100) { occurrence = addRecurringDate(occurrence, rule.frequency, rule.start_date); guard += 1; }
      while (occurrence <= monthEnd && guard < 200) {
        if (!confirmedDates.has(occurrence)) {
          if (rule.event_type === "income") recurringIncome += converted;
          else recurringExpense += converted;
        }
        occurrence = addRecurringDate(occurrence, rule.frequency, rule.start_date);
        guard += 1;
      }
    }
    let calendarIncome = 0;
    let calendarExpense = 0;
    for (const event of calendarEvents) {
      if (event.status !== "pending" || event.linked_movement_id) continue;
      const converted = toProfileCurrency(Number(event.amount), event.currency, currency, fxQuotes);
      if (converted === null) { partial = true; continue; }
      if (usesStaleQuote(event.currency, currency, fxQuotes)) partial = true;
      if (event.event_type === "income") calendarIncome += converted;
      else calendarExpense += converted;
    }
    const projectedIncome = recurringIncome + calendarIncome;
    const projectedExpense = recurringExpense + calendarExpense;
    return { current, projected: current + projectedIncome - projectedExpense, recurringIncome, recurringExpense, calendarIncome, calendarExpense, partial };
  }, [accounts, currency, fxQuotes, recurringRules, movements, calendarEvents, today, monthEnd]);

  const recurringMetrics = useMemo(() => {
    const rules = recurringRules.filter((rule) => rule.is_active && rule.event_type === "expense" && rule.currency === currency && rule.start_date <= today && (!rule.end_date || rule.end_date >= monthStart));
    let expected = 0;
    let confirmed = 0;
    let pendingCount = 0;
    for (const rule of rules) {
      const related = currentMonth.filter((item) => item.type === "expense" && item.recurring_rule_id === rule.id);
      const confirmedDates = new Set(related.map((item) => item.recurring_period_date || item.movement_date));
      const confirmedAmount = related.reduce((sum, item) => sum + Number(item.amount), 0);
      confirmed += confirmedAmount;
      let nextDate = rule.next_due_date;
      let guard = 0;
      while (nextDate < monthStart && guard < 80) {
        nextDate = addRecurringDate(nextDate, rule.frequency, rule.start_date);
        guard += 1;
      }
      while (nextDate <= today && nextDate <= monthEnd && guard < 100) {
        if (!confirmedDates.has(nextDate)) {
          expected += Number(rule.amount);
          pendingCount += 1;
        }
        nextDate = addRecurringDate(nextDate, rule.frequency, rule.start_date);
        guard += 1;
      }
      expected += related.reduce((sum, item) => sum + Number(item.amount), 0);
    }
    return { expected, confirmed, pendingCount, ruleCount: rules.length };
  }, [recurringRules, currentMonth, currency, today, monthStart, monthEnd]);

  const history = useMemo(() => {
    const months: Array<{ total: number; hasData: boolean }> = [];
    for (let offset = 3; offset >= 1; offset -= 1) {
      const start = dateKey(new Date(now.getFullYear(), now.getMonth() - offset, 1));
      const end = dateKey(new Date(now.getFullYear(), now.getMonth() - offset + 1, 0));
      const rows = movements.filter((item) => !item.voided_at && item.currency === currency && item.movement_date >= start && item.movement_date <= end);
      const total = rows.reduce((sum, item) => sum + (item.type === "income" ? 1 : -1) * Number(item.amount), 0);
      months.push({ total, hasData: rows.length > 0 });
    }
    return months;
  }, [movements, currency, today]);
  const historyWithData = history.filter((item) => item.hasData);
  const balanceScore = income > 0 ? Math.max(0, Math.min(100, Math.round(55 + ((net / income) * 150)))) : null;
  const savingsCoverage = expenses > 0 ? goalSavings / expenses : null;
  const savingsScore = hasActiveGoal && savingsCoverage !== null ? Math.max(0, Math.min(100, Math.round((savingsCoverage / 3) * 100))) : null;
  const commitmentScore = recurringMetrics.expected > 0 ? Math.max(0, Math.min(100, Math.round((recurringMetrics.confirmed / recurringMetrics.expected) * 100))) : null;
  const liquidityCoverage = expenses > 0 ? selectedCurrencyLiquidity / expenses : null;
  const liquidityScore = liquidityCoverage !== null && accounts.length > 0
    ? Math.max(0, Math.min(100, Math.round((liquidityCoverage / 3) * 100))) : null;
  const stabilityScore = historyWithData.length >= 2
    ? Math.round((historyWithData.filter((item) => item.total >= 0).length / historyWithData.length) * 100) : null;
  const healthComponents = [
    { label: "Balance mensual", score: balanceScore, weight: 25 },
    { label: "Ahorro en objetivos", score: savingsScore, weight: 25 },
    { label: "Compromisos", score: commitmentScore, weight: 20 },
    { label: "Liquidez", score: liquidityScore, weight: 20 },
    { label: "Estabilidad", score: stabilityScore, weight: 10 },
  ].filter((item): item is { label: string; score: number; weight: number } => item.score !== null);
  const healthWeight = healthComponents.reduce((sum, item) => sum + item.weight, 0);
  const healthScore = income + expenses > 0 && healthWeight > 0
    ? Math.round(healthComponents.reduce((sum, item) => sum + item.score * item.weight, 0) / healthWeight) : null;
  const healthTone = healthScore === null ? "is-incomplete" : healthScore >= 80 ? "is-good" : healthScore >= 60 ? "is-medium" : "is-attention";
  const healthLabel = healthScore === null ? "Datos insuficientes" : healthScore >= 80 ? "Salud favorable" : healthScore >= 60 ? "En observación" : "Requiere atención";

  const chartRows = useMemo(() => {
    const map = new Map<string, number>();
    currentMonth.filter((item) => item.type === chartMode).forEach((item) => {
      const key = item.category?.trim() || "Sin categoría";
      map.set(key, (map.get(key) ?? 0) + Number(item.amount));
    });
    const sorted = Array.from(map, ([name, amount]) => ({ name, amount })).sort((a, b) => b.amount - a.amount);
    if (sorted.length <= 4) return sorted;
    const top = sorted.slice(0, 3);
    top.push({ name: "Otros", amount: sorted.slice(3).reduce((sum, item) => sum + item.amount, 0) });
    return top;
  }, [currentMonth, chartMode]);
  const chartTotal = chartRows.reduce((sum, item) => sum + item.amount, 0);
  const chartPalette = ["#C8A96B", "#8F79B5", "#82B89A", "#7F8B98"];
  let chartCursor = 0;
  const chartGradient = chartTotal > 0
    ? "conic-gradient(" + chartRows.map((item, index) => {
      const start = chartCursor;
      chartCursor += (item.amount / chartTotal) * 100;
      return chartPalette[index % chartPalette.length] + " " + start + "% " + chartCursor + "%";
    }).join(",") + ")"
    : "conic-gradient(#393631 0% 100%)";

  useEffect(() => {
    let active = true;
    fetch("/api/currency-quotes", { cache: "no-store" }).then(async (response) => {
      const payload = await response.json() as { quotes?: Quote[] };
      if (!response.ok) throw new Error("Cotización no disponible");
      if (active) setFxQuotes(payload.quotes ?? []);
    }).catch(() => { if (active) setFxQuotes([]); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const { data: auth } = await supabase.auth.getUser();
        if (!auth.user) return;
        const userId = auth.user.id;
        const [goalsResult, taskResult, eventResult, recurringResult, goalMovementResult] = await Promise.all([
          supabase.from("financial_goals").select("id,title,target_amount,currency,target_date,status,is_priority").eq("user_id", userId).eq("status", "active"),
          supabase.from("finance_organizer_tasks").select("id,title,due_date,status").eq("user_id", userId).in("status", ["pending", "in_progress"]).order("due_date", { ascending: true, nullsFirst: false }).limit(1),
          supabase.from("finance_organizer_calendar_events").select("id,title,due_date,amount,currency,event_type,status,linked_movement_id").eq("user_id", userId).eq("status", "pending").lte("due_date", monthEnd).order("due_date", { ascending: true }),
          supabase.from("finance_recurring_rules").select("id,event_type,amount,currency,frequency,start_date,next_due_date,end_date,is_active").eq("user_id", userId).eq("is_active", true),
          supabase.from("financial_goal_movements").select("goal_id,type,amount,goal_amount,status").eq("user_id", userId),
        ]);
        if (goalsResult.error && !optionalTable(goalsResult.error.code)) throw goalsResult.error;
        if (taskResult.error && !optionalTable(taskResult.error.code)) throw taskResult.error;
        if (eventResult.error && !optionalTable(eventResult.error.code)) throw eventResult.error;
        if (recurringResult.error && !optionalTable(recurringResult.error.code)) throw recurringResult.error;
        if (goalMovementResult.error && !optionalTable(goalMovementResult.error.code)) throw goalMovementResult.error;
        const activeGoals = (goalsResult.data ?? []) as Goal[];
        const selectedGoal = activeGoals.find((item) => item.is_priority) ?? null;
        const goalMovements = (goalMovementResult.data ?? []) as GoalMovement[];
        const goalCurrencyById = new Map(activeGoals.map((item) => [item.id, item.currency]));
        const savings = goalMovements.filter((item) => item.status === "posted" && goalCurrencyById.get(item.goal_id) === currency)
          .reduce((sum, item) => sum + (item.type === "income" ? 1 : -1) * Number(item.goal_amount ?? item.amount), 0);
        const selectedSaved = selectedGoal ? goalMovements.filter((item) => item.goal_id === selectedGoal.id && item.status === "posted")
          .reduce((sum, item) => sum + (item.type === "income" ? 1 : -1) * Number(item.goal_amount ?? item.amount), 0) : 0;
        if (active) {
          setGoal(selectedGoal);
          setGoalSaved(Math.max(0, selectedSaved));
          setGoalSavings(Math.max(0, savings));
          setHasActiveGoal(activeGoals.some((item) => item.currency === currency));
          setNextTask(((taskResult.data ?? [])[0] as Task | undefined) ?? null);
          const pendingCalendarEvents = (eventResult.data ?? []) as CalendarEvent[];
          setCalendarEvents(pendingCalendarEvents);
          setNextEvent(pendingCalendarEvents.find((item) => item.due_date >= today) ?? null);
          setRecurringRules((recurringResult.data ?? []) as RecurringRule[]);
        }
        const { data: session } = await supabase.auth.getSession();
        const token = session.session?.access_token;
        if (token) {
          const planResponse = await fetch("/api/user-plan", { headers: { Authorization: "Bearer " + token }, cache: "no-store" });
          if (planResponse.ok) {
            const plan = await planResponse.json() as { plan?: string; active?: boolean };
            if (active) setIsPlus(plan.plan === "premium" && plan.active === true);
          }
        }
      } catch {
        // El tablero sigue mostrando los datos financieros principales si falta un módulo auxiliar.
      } finally {
        if (active) setContextLoaded(true);
      }
    })();
    return () => { active = false; };
  }, [today, currency]);

  const goalProgress = goal && Number(goal.target_amount) > 0 ? Math.min(100, Math.max(0, goalSaved / Number(goal.target_amount) * 100)) : 0;
  const wrappedWindow = now.getDate() === 26 || now.getDate() === 27;
  const commitments = [nextTask, nextEvent].filter(Boolean).length;
  const veraInsight = currentMonth.length === 0
    ? "Todavía no hay movimientos registrados suficientes para elaborar una lectura mensual."
    : net < 0
      ? "Tus gastos superan tus ingresos registrados por " + money(Math.abs(net), currency) + " en lo que va del mes."
      : net > 0
        ? "Tu excedente registrado es de " + money(net, currency) + ". Es el margen que queda después de los gastos cargados."
        : "Tus ingresos y gastos registrados están equilibrados durante este mes.";
  const veraDetail = isPlus
    ? goal ? "Tu objetivo prioritario es " + goal.title + " y lleva un avance del " + goalProgress.toFixed(0) + "%." : "Podés profundizar el análisis de tus movimientos, patrones y objetivos con VERA PLUS."
    : categoryChange ? "La categoría con mayor cambio reciente es " + categoryChange.name + ". Revisá su evolución para entender qué pasó." : "Registrá tus gastos por categoría para detectar cambios y oportunidades de mejora.";

  return (
    <div className="ft-home">
      <header className="ft-home-header dashboard-identity-compact">
        <MobileMenu />
        <div className="ft-home-brand">FINANCE<span>.</span>TRACK<p>Entendé qué está pasando con tu dinero.</p></div>
        {workspaceSelector}
      </header>
      <HomeQuickAccess />
      <HomeGuidedTour />

      <section className="ft-home-grid" aria-label="Resumen financiero">
        <article className="ft-home-card ft-home-health" data-tour-target="health">
          <div className="ft-home-card-head"><div><span className="ft-home-eyebrow">INICIO · DIAGNÓSTICO</span><h2>Salud Financiera</h2></div><a href="/movimientos">Ver movimientos</a></div>
          <div className="ft-home-health-layout">
            <div className={"ft-home-health-score " + healthTone}>
              <strong>{healthScore === null ? "—" : healthScore}</strong><span>/100</span><small>{healthLabel}</small>
            </div>
            <div className="ft-home-health-details">
              <div className="ft-home-health-summary">
                <div><span>Ingresos del mes</span><strong className="is-positive">{money(income, currency)}</strong></div>
                <div><span>Gastos del mes</span><strong className="is-negative">{money(expenses, currency)}</strong></div>
                <div><span>Excedente</span><strong className={net >= 0 ? "is-positive" : "is-negative"}>{money(net, currency)}</strong></div>
              </div>
              <div className="ft-home-health-components">
                {healthComponents.map((item) => <div className="ft-home-health-component" key={item.label}><span>{item.label}</span><div><i className={item.score >= 80 ? "is-good" : item.score >= 60 ? "is-medium" : "is-attention"} style={{ width: item.score + "%" }} /></div><strong>{item.score}</strong></div>)}
              </div>
              <small className="ft-home-footnote">{healthScore === null ? "Necesitamos más movimientos y datos configurados para calcular el diagnóstico." : healthComponents.length < 5 ? "Índice parcial: algunas dimensiones todavía no tienen datos suficientes." : "Índice orientativo basado en movimientos, ahorro, reglas recurrentes y saldos disponibles."}</small>
            </div>
            <div className="ft-home-health-trend"><Sparkline values={trend} /><small>Tendencia de los últimos 30 días</small></div>
          </div>
        </article>

        <article className="ft-home-card ft-home-liquidity" data-tour-target="liquidity">
          <div className="ft-home-card-head"><div><span className="ft-home-eyebrow">MIS CUENTAS</span><h2>Liquidez disponible</h2></div><a href="/cuentas">Cuentas</a></div>
          <div className="ft-home-liquidity-switch" role="group" aria-label="Período de liquidez">
            <button type="button" className={liquidityMode === "today" ? "active" : ""} aria-pressed={liquidityMode === "today"} onClick={() => setLiquidityMode("today")}>Hoy</button>
            <button type="button" className={liquidityMode === "monthEnd" ? "active" : ""} aria-pressed={liquidityMode === "monthEnd"} onClick={() => setLiquidityMode("monthEnd")}>Fin de mes</button>
          </div>
          <div className="ft-home-liquidity-total">{money(liquidityMode === "today" ? liquidityProjection.current : liquidityProjection.projected, currency)}</div>
          <p className="ft-home-card-note">{liquidityMode === "today" ? "Liquidez actual · " + currency : "Proyección al " + dateLabel(monthEnd) + " · " + currency}</p>
          <div className="ft-home-currency-breakdown" aria-label="Distribución de liquidez por moneda">
            {currencyBreakdown.map((item) => <div className="ft-home-currency-row" key={item.code}><span>{item.code}</span><strong>{money(item.amount, item.code)}</strong></div>)}
            {currencyBreakdown.length === 0 && <small className="ft-home-footnote">No hay saldos disponibles para distribuir.</small>}
          </div>
          <div className="ft-home-featured-accounts">
            {featuredAccounts.map((account) => <div className="ft-home-featured-account" key={account.id}><span title={account.name}>{account.name}</span><strong>{money(Number(account.balance), account.currency)}</strong></div>)}
            {featuredAccounts.length === 0 && <small className="ft-home-footnote">Agregá cuentas para consultar tu liquidez.</small>}
          </div>
          {liquidityMode === "monthEnd" && <div className="ft-home-projection-breakdown">
            <div><span>Ingresos recurrentes</span><strong className="is-positive">+ {money(liquidityProjection.recurringIncome, currency)}</strong></div>
            <div><span>Gastos recurrentes</span><strong className="is-negative">− {money(liquidityProjection.recurringExpense, currency)}</strong></div>
            <div><span>Ingresos del calendario</span><strong className="is-positive">+ {money(liquidityProjection.calendarIncome, currency)}</strong></div>
            <div><span>Gastos del calendario</span><strong className="is-negative">− {money(liquidityProjection.calendarExpense, currency)}</strong></div>
          </div>}
          {liquidityProjection.partial && <small className="ft-home-footnote">Proyección parcial: faltan cotizaciones vigentes para convertir alguna moneda.</small>}
          <small className="ft-home-footnote">Podés cambiar tus cuentas destacadas desde <a href="/cuentas">Mis cuentas</a>.</small>
        </article>

        <article className="ft-home-card ft-home-flow" data-tour-target="flow">
          <div className="ft-home-card-head"><div><span className="ft-home-eyebrow">MOVIMIENTOS · MES ACTUAL</span><h2>Flujo mensual</h2></div><a href="/movimientos">Analizar</a></div>
          <div className="ft-home-flow-row"><span>Ingresos</span><strong className="is-positive">{money(income, currency)}</strong></div>
          <div className="ft-home-flow-bar"><i className="income" style={{ width: (income / Math.max(1, income, expenses) * 100) + "%" }} /></div>
          <div className="ft-home-flow-row"><span>Gastos</span><strong className="is-negative">{money(expenses, currency)}</strong></div>
          <div className="ft-home-flow-bar"><i className="expense" style={{ width: (expenses / Math.max(1, income, expenses) * 100) + "%" }} /></div>
          <div className="ft-home-flow-surplus"><span>Excedente del mes</span><strong className={net >= 0 ? "is-positive" : "is-negative"}>{money(net, currency)}</strong></div>
          {recurringMetrics.expected > 0 && <div className="ft-home-recurring-status"><span>Recurrentes confirmados / previstos</span><strong>{money(recurringMetrics.confirmed, currency)} / {money(recurringMetrics.expected, currency)}</strong><small>Compromisos con vencimiento hasta hoy</small></div>}
          <div className="ft-home-donut-section">
            <div className="ft-home-donut" style={{ background: chartGradient }}><div><strong>{chartTotal > 0 ? money(chartTotal, currency) : "—"}</strong><small>{chartMode === "expense" ? "Gastos" : "Ingresos"}</small></div></div>
            <div className="ft-home-donut-details">
              <div className="ft-home-chart-toggle"><button type="button" className={chartMode === "expense" ? "active" : ""} aria-pressed={chartMode === "expense"} onClick={() => setChartMode("expense")}>Gastos</button><button type="button" className={chartMode === "income" ? "active" : ""} aria-pressed={chartMode === "income"} onClick={() => setChartMode("income")}>Ingresos</button></div>
              {chartRows.length === 0 ? <small className="ft-home-chart-empty">Todavía no hay movimientos para distribuir.</small> : <div className="ft-home-donut-legend">{chartRows.map((item, index) => <div key={item.name}><i style={{ background: chartPalette[index % chartPalette.length] }} /><span>{item.name}</span><strong>{Math.round(item.amount / chartTotal * 100)}%</strong></div>)}</div>}
            </div>
          </div>
          {recurringMetrics.pendingCount > 0 && <small className="ft-home-footnote">{recurringMetrics.pendingCount} compromiso(s) recurrente(s) vencido(s) aún sin movimiento vinculado.</small>}
        </article>

        <article className={"ft-home-card ft-home-vera " + (isPlus ? "ft-home-vera-plus" : "ft-home-vera-free")}>
          <div className="ft-home-card-head"><div><span className="ft-home-eyebrow">{"VERA · " + (isPlus ? "FINANCE PLUS" : "LECTURA FINANCIERA")}</span><h2>Lectura y acción</h2></div><a href="/vera">Abrir VERA</a></div>
          <div className="ft-home-vera-block"><span>{isPlus ? "Análisis ampliado" : "Observación"}</span><p>{veraInsight}</p></div>
          <div className="ft-home-vera-action"><div><span>{isPlus ? "VERA PLUS" : "VERA"}</span><p>{veraDetail}</p></div><a href="/vera">{isPlus ? "Profundizar análisis" : "Consultar a VERA"}</a></div>
          <small className="ft-home-footnote">Los datos se basan en tus registros. Cualquier cambio requiere tu aprobación.</small>
        </article>

        <article className="ft-home-card ft-home-goal">
          <div className="ft-home-card-head"><div><span className="ft-home-eyebrow">OBJETIVOS · PLANIFICACIÓN</span><h2>Objetivo prioritario</h2></div><a href="/planificacion?section=objetivos">Ver objetivos</a></div>
          {!contextLoaded ? <p className="ft-home-card-note">Cargando tu objetivo…</p> : !goal ? <div className="ft-home-empty"><p>Todavía no elegiste un objetivo prioritario.</p><a href="/planificacion?section=objetivos">Elegir desde Objetivos</a></div> : <><strong className="ft-home-goal-title">{goal.title}</strong><div className="ft-home-goal-progress"><i style={{ width: goalProgress + "%" }} /></div><div className="ft-home-goal-stats"><strong>{goalProgress.toFixed(0)}%</strong><span>{money(goalSaved, goal.currency)} de {money(Number(goal.target_amount), goal.currency)}</span></div><small className="ft-home-footnote">{goal.target_date ? "Fecha objetivo registrada: " + dateLabel(goal.target_date) : "Todavía no definiste una fecha objetivo."}</small></>}
        </article>

        <article className="ft-home-card ft-home-commitments">
          <div className="ft-home-card-head"><div><span className="ft-home-eyebrow">{wrappedWindow ? "CIERRE MENSUAL" : "ORGANIZADOR · SEGUIMIENTO"}</span><h2>{wrappedWindow ? "FINANCE WRAPPED" : "Próximos compromisos"}</h2></div><a href={wrappedWindow ? "/wrapped" : "/organizador"}>{wrappedWindow ? "Ver resumen" : "Abrir"}</a></div>
          {wrappedWindow ? <div className="ft-home-empty"><p>Tu experiencia de cierre mensual y arquetipo financiero.</p><a href="/wrapped">Entrar a FINANCE WRAPPED</a></div> : !contextLoaded ? <p className="ft-home-card-note">Cargando próximos compromisos…</p> : commitments === 0 ? <div className="ft-home-empty"><p>No tenés tareas ni compromisos próximos registrados.</p><a href="/organizador">Abrir Organizador</a></div> : <div className="ft-home-commitment-list">{nextTask && <div><span>Tarea</span><strong>{nextTask.title}</strong><small>{nextTask.due_date ? dateLabel(nextTask.due_date) : "Sin fecha"}</small></div>}{nextEvent && <div><span>Compromiso</span><strong>{nextEvent.title}</strong><small>{dateLabel(nextEvent.due_date)} · {money(Number(nextEvent.amount), nextEvent.currency)}</small></div>}</div>}
        </article>
      </section>
    </div>
  );
}
