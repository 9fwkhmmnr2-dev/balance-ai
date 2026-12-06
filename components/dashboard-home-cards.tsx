"use client";

import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import MobileMenu from "./mobile-menu";

type Movement = {
  id: string;
  type: "income" | "expense";
  amount: number;
  currency: string;
  movement_date: string;
  description: string;
  category: string;
};
type Account = { id: string; name: string; currency: string; balance: number };
type Goal = { id: string; title: string; target_amount: number; currency: string; target_date: string | null };
type GoalMovement = { goal_id: string; type: "income" | "expense"; amount: number | string; status: string };
type Task = { id: string; title: string; due_date: string | null; status: string };
type CalendarEvent = { id: string; title: string; due_date: string; amount: number; currency: string };
type Quote = { id: string; currency: string; sell: number; lastScrapedAt: string; stale: boolean; marketClosed: boolean };

const dateKey = (date: Date) => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
const money = (amount: number, currency: string) => {
  try { return new Intl.NumberFormat("es-AR", { style: "currency", currency, maximumFractionDigits: 0 }).format(amount); }
  catch { return currency + " " + Math.round(amount).toLocaleString("es-AR"); }
};
const dateLabel = (value: string | null) => value ? new Date(value + "T12:00:00").toLocaleDateString("es-AR", { day: "numeric", month: "short" }) : "Sin fecha";
const optionalTable = (code?: string) => code === "42P01" || code === "PGRST205";

function Sparkline({ values }: { values: number[] }) {
  if (values.length < 2) return <div className="ft-home-spark-empty">La tendencia aparecerá cuando haya más registros.</div>;
  const min = Math.min(0, ...values);
  const max = Math.max(1, ...values);
  const range = Math.max(1, max - min);
  const points = values.map((value, index) => {
    const x = 2 + (index / (values.length - 1)) * 296;
    const y = 34 - ((value - min) / range) * 29;
    return x + "," + y;
  }).join(" ");
  return <svg className="ft-home-sparkline" viewBox="0 0 300 38" role="img" aria-label="Tendencia diaria del balance neto de los últimos 30 días"><polyline points={points} fill="none" stroke="#C8A96B" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}

export default function DashboardHomeCards({ currency, movements, accounts }: { currency: string; movements: Movement[]; accounts: Account[] }) {
  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoteStatus, setQuoteStatus] = useState<"loading" | "ready" | "unavailable">("loading");
  const [goal, setGoal] = useState<Goal | null>(null);
  const [goalSaved, setGoalSaved] = useState(0);
  const [nextTask, setNextTask] = useState<Task | null>(null);
  const [nextEvent, setNextEvent] = useState<CalendarEvent | null>(null);
  const [contextLoaded, setContextLoaded] = useState(false);

  const now = new Date();
  const today = dateKey(now);
  const monthStart = dateKey(new Date(now.getFullYear(), now.getMonth(), 1));
  const currentMonth = useMemo(() => movements.filter((item) => item.movement_date >= monthStart && item.movement_date <= today), [movements, monthStart, today]);
  const income = currentMonth.filter((item) => item.type === "income").reduce((sum, item) => sum + Number(item.amount), 0);
  const expenses = currentMonth.filter((item) => item.type === "expense").reduce((sum, item) => sum + Number(item.amount), 0);
  const net = income - expenses;

  const trend = useMemo(() => Array.from({ length: 30 }, (_, index) => {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (29 - index));
    const key = dateKey(day);
    return movements.filter((item) => item.movement_date === key).reduce((sum, item) => sum + (item.type === "income" ? 1 : -1) * Number(item.amount), 0);
  }), [movements, today]);

  const comparison = useMemo(() => {
    const previousStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const previousEndDay = Math.min(now.getDate(), new Date(now.getFullYear(), now.getMonth(), 0).getDate());
    const start = dateKey(previousStart);
    const end = dateKey(new Date(previousStart.getFullYear(), previousStart.getMonth(), previousEndDay));
    return movements.filter((item) => item.movement_date >= start && item.movement_date <= end)
      .reduce((sum, item) => sum + (item.type === "income" ? 1 : -1) * Number(item.amount), 0);
  }, [movements, today]);
  const comparisonText = useMemo(() => {
    if (currentMonth.length === 0) return "Cuando registres movimientos, vas a poder comparar tu ritmo con el mes anterior.";
    if (comparison > 0 && net >= 0) {
      const change = ((net - comparison) / Math.abs(comparison)) * 100;
      return "Venís " + (change >= 0 ? change.toFixed(0) + "% mejor" : Math.abs(change).toFixed(0) + "% por debajo") + " que a esta altura del mes pasado.";
    }
    if (net > comparison) return "Tu resultado mejoró respecto del mismo tramo del mes pasado.";
    if (net < comparison) return "Tu resultado está por debajo del mismo tramo del mes pasado.";
    return "Tu resultado está al mismo nivel que el mismo tramo del mes pasado.";
  }, [comparison, currentMonth.length, net]);

  const lastSevenStart = dateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6));
  const previousSevenStart = dateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 13));
  const previousSevenEnd = dateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 7));
  const categoryChange = useMemo(() => {
    const sums = (from: string, to: string) => {
      const map = new Map<string, number>();
      movements.filter((item) => item.type === "expense" && item.movement_date >= from && item.movement_date <= to).forEach((item) => {
        const key = item.category?.trim() || "Sin categoría";
        map.set(key, (map.get(key) ?? 0) + Number(item.amount));
      });
      return map;
    };
    const current = sums(lastSevenStart, today);
    const previous = sums(previousSevenStart, previousSevenEnd);
    return Array.from(current, ([name, amount]) => ({ name, amount, previous: previous.get(name) ?? 0 }))
      .sort((a, b) => (b.amount - b.previous) - (a.amount - a.previous))[0] ?? null;
  }, [movements, lastSevenStart, previousSevenStart, previousSevenEnd, today]);

  const liquidityByCurrency = useMemo(() => {
    const map = new Map<string, number>();
    accounts.forEach((account) => map.set(account.currency, (map.get(account.currency) ?? 0) + Number(account.balance)));
    return Array.from(map, ([code, amount]) => ({ code, amount })).sort((a, b) => a.code === "ARS" ? -1 : b.code === "ARS" ? 1 : a.code.localeCompare(b.code));
  }, [accounts]);
  const arsTotal = liquidityByCurrency.find((item) => item.code === "ARS")?.amount ?? 0;

  useEffect(() => {
    let active = true;
    fetch("/api/currency-quotes", { cache: "no-store" }).then(async (response) => {
      const payload = await response.json() as { quotes?: Quote[] };
      if (!response.ok) throw new Error("Cotización no disponible");
      const usd = (payload.quotes ?? []).find((item) => item.currency === "USD" && item.id === "oficial" && !item.stale);
      if (active) { setQuote(usd ?? null); setQuoteStatus(usd ? "ready" : "unavailable"); }
    }).catch(() => { if (active) setQuoteStatus("unavailable"); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const { data: auth } = await supabase.auth.getUser();
        if (!auth.user) return;
        const userId = auth.user.id;
        const [goalResult, taskResult, eventResult] = await Promise.all([
          supabase.from("financial_goals").select("id,title,target_amount,currency,target_date").eq("user_id", userId).eq("status", "active").order("updated_at", { ascending: false }).limit(1),
          supabase.from("finance_organizer_tasks").select("id,title,due_date,status").eq("user_id", userId).in("status", ["pending", "in_progress"]).order("due_date", { ascending: true, nullsFirst: false }).limit(1),
          supabase.from("finance_organizer_calendar_events").select("id,title,due_date,amount,currency").eq("user_id", userId).eq("status", "pending").gte("due_date", today).order("due_date", { ascending: true }).limit(1)
        ]);
        if (goalResult.error && !optionalTable(goalResult.error.code)) throw goalResult.error;
        if (taskResult.error && !optionalTable(taskResult.error.code)) throw taskResult.error;
        if (eventResult.error && !optionalTable(eventResult.error.code)) throw eventResult.error;
        const selectedGoal = (goalResult.data ?? [])[0] as Goal | undefined;
        if (active) {
          setGoal(selectedGoal ?? null);
          setNextTask(((taskResult.data ?? [])[0] as Task | undefined) ?? null);
          setNextEvent(((eventResult.data ?? [])[0] as CalendarEvent | undefined) ?? null);
        }
        if (selectedGoal) {
          const savedResult = await supabase.from("financial_goal_movements").select("goal_id,type,amount,status").eq("user_id", userId).eq("goal_id", selectedGoal.id);
          if (savedResult.error && !optionalTable(savedResult.error.code)) throw savedResult.error;
          const saved = ((savedResult.data ?? []) as GoalMovement[]).filter((item) => item.status === "posted")
            .reduce((sum, item) => sum + (item.type === "income" ? 1 : -1) * Number(item.amount), 0);
          if (active) setGoalSaved(Math.max(0, saved));
        }
      } catch {
        // Los módulos principales siguen funcionando aunque falten tablas auxiliares.
      } finally {
        if (active) setContextLoaded(true);
      }
    })();
    return () => { active = false; };
  }, [today]);

  const goalProgress = goal && Number(goal.target_amount) > 0 ? Math.min(100, Math.max(0, goalSaved / Number(goal.target_amount) * 100)) : 0;
  const wrappedWindow = now.getDate() === 26 || now.getDate() === 27;
  const commitments = [nextTask, nextEvent].filter(Boolean).length;

  return (
    <div className="ft-home">
      <header className="ft-home-header dashboard-identity-compact">
        <MobileMenu />
        <div className="ft-home-brand">FINANCE<span>.</span>TRACK<p>Entendé qué está pasando con tu dinero.</p></div>
      </header>

      <section className="ft-home-grid" aria-label="Resumen financiero">
        <article className="ft-home-card ft-home-pulse">
          <div className="ft-home-card-head"><div><span className="ft-home-eyebrow">INICIO · BALANCE NETO DEL MES</span><h2>Pulso financiero</h2></div><a href="/movimientos">Ver movimientos</a></div>
          <div className="ft-home-pulse-content">
            <div><strong className={net > 0 ? "is-positive" : net < 0 ? "is-negative" : ""}>{money(net, currency)}</strong><p>{net > 0 ? "Tu resultado está en positivo." : net < 0 ? "Tus gastos registrados superan tus ingresos." : "Tus ingresos y gastos registrados están equilibrados."}</p><small>{comparisonText}</small></div>
            <Sparkline values={trend} />
          </div>
          <span className="ft-home-footnote">Tendencia diaria de los últimos 30 días · Datos registrados</span>
        </article>

        <article className="ft-home-card ft-home-liquidity">
          <div className="ft-home-card-head"><div><span className="ft-home-eyebrow">MIS CUENTAS · CONVERSOR</span><h2>Liquidez y pulso cambiario</h2></div><a href="/cuentas">Cuentas</a></div>
          <div className="ft-home-liquidity-total">{liquidityByCurrency.length === 0 ? "Sin cuentas activas" : money(arsTotal, "ARS")}</div>
          <p className="ft-home-card-note">{accounts.length} cuentas activas · Saldos separados por moneda, sin conversiones estimadas.</p>
          {liquidityByCurrency.filter((item) => item.code !== "ARS").slice(0, 2).map((item) => <div className="ft-home-currency-line" key={item.code}><span>{item.code}</span><strong>{money(item.amount, item.code)}</strong></div>)}
          <div className="ft-home-quote"><span>USD / ARS · Oficial vendedor</span><strong>{quoteStatus === "ready" && quote ? money(quote.sell, "ARS") : quoteStatus === "loading" ? "Consultando…" : "Cotización no disponible"}</strong></div>
          {quote?.lastScrapedAt && <small className="ft-home-quote-date">Actualizada {new Date(quote.lastScrapedAt).toLocaleString("es-AR", { dateStyle: "short", timeStyle: "short" })}{quote.marketClosed ? " · Último dato disponible" : ""}</small>}
        </article>

        <article className="ft-home-card ft-home-flow">
          <div className="ft-home-card-head"><div><span className="ft-home-eyebrow">MOVIMIENTOS</span><h2>Flujo mensual</h2></div><a href="/movimientos">Analizar</a></div>
          <div className="ft-home-flow-row"><span>Ingresos</span><strong className="is-positive">{money(income, currency)}</strong></div>
          <div className="ft-home-flow-bar"><i className="income" style={{ width: (income / Math.max(1, income, expenses) * 100) + "%" }} /></div>
          <div className="ft-home-flow-row"><span>Gastos</span><strong className="is-negative">{money(expenses, currency)}</strong></div>
          <div className="ft-home-flow-bar"><i className="expense" style={{ width: (expenses / Math.max(1, income, expenses) * 100) + "%" }} /></div>
          <p className="ft-home-card-note">{income > 0 ? "Llevás gastado el " + (expenses / income * 100).toFixed(0) + "% de tus ingresos registrados." : "Registrá ingresos para calcular qué proporción representan tus gastos."}</p>
          {categoryChange && <div className="ft-home-category-change"><span>{categoryChange.name}</span><strong>{categoryChange.previous > 0 ? (categoryChange.amount >= categoryChange.previous ? "+" : "") + ((categoryChange.amount - categoryChange.previous) / categoryChange.previous * 100).toFixed(0) + "%" : categoryChange.amount > 0 ? "Nuevo gasto" : "Sin variación"}</strong><small>Variación frente a los 7 días anteriores</small></div>}
        </article>

        <article className="ft-home-card ft-home-vera">
          <div className="ft-home-card-head"><div><span className="ft-home-eyebrow">VERA · LECTURA FINANCIERA</span><h2>Lectura y acción</h2></div><a href="/vera">Abrir VERA</a></div>
          <div className="ft-home-vera-block"><span>Dato calculado</span><p>{currentMonth.length === 0 ? "Todavía no hay movimientos suficientes para calcular una lectura mensual." : net > 0 ? "Este mes registraste " + money(net, currency) + " más en ingresos que en gastos." : net < 0 ? "Este mes tus gastos registrados superan tus ingresos por " + money(Math.abs(net), currency) + "." : "Tus ingresos y gastos registrados tienen el mismo total este mes."}</p></div>
          <div className="ft-home-vera-action"><div><span>VERA Copilot</span><p>Podés pedirle que analice tu situación y prepare una propuesta para que la revises.</p></div><a href="/vera">Consultar a VERA</a></div>
          <small className="ft-home-footnote">Las propuestas requieren tu aprobación antes de ejecutar cambios.</small>
        </article>

        <article className="ft-home-card ft-home-goal">
          <div className="ft-home-card-head"><div><span className="ft-home-eyebrow">OBJETIVOS · PLANIFICACIÓN</span><h2>Objetivo prioritario</h2></div><a href="/objetivos">Ver objetivos</a></div>
          {!contextLoaded ? <p className="ft-home-card-note">Cargando tu objetivo…</p> : !goal ? <div className="ft-home-empty"><p>No tenés un objetivo activo seleccionado.</p><a href="/objetivos">Crear o activar un objetivo</a></div> : <><strong className="ft-home-goal-title">{goal.title}</strong><div className="ft-home-goal-progress"><i style={{ width: goalProgress + "%" }} /></div><div className="ft-home-goal-stats"><strong>{goalProgress.toFixed(0)}%</strong><span>{money(goalSaved, goal.currency)} de {money(Number(goal.target_amount), goal.currency)}</span></div><small className="ft-home-footnote">{goal.target_date ? "Fecha objetivo registrada: " + dateLabel(goal.target_date) : "Todavía no definiste una fecha objetivo."}</small></>}
        </article>

        <article className="ft-home-card ft-home-commitments">
          <div className="ft-home-card-head"><div><span className="ft-home-eyebrow">{wrappedWindow ? "CIERRE MENSUAL" : "ORGANIZADOR · SEGUIMIENTO"}</span><h2>{wrappedWindow ? "FINANCE WRAPPED" : "Próximos compromisos"}</h2></div><a href={wrappedWindow ? "/wrapped" : "/organizador"}>{wrappedWindow ? "Ver resumen" : "Abrir"}</a></div>
          {wrappedWindow ? <div className="ft-home-empty"><p>Tu experiencia de cierre mensual y arquetipo financiero.</p><a href="/wrapped">Entrar a FINANCE WRAPPED</a></div> : !contextLoaded ? <p className="ft-home-card-note">Cargando próximos compromisos…</p> : commitments === 0 ? <div className="ft-home-empty"><p>No tenés tareas ni compromisos próximos registrados.</p><a href="/organizador">Abrir Organizador</a></div> : <div className="ft-home-commitment-list">{nextTask && <div><span>Tarea</span><strong>{nextTask.title}</strong><small>{nextTask.due_date ? dateLabel(nextTask.due_date) : "Sin fecha"}</small></div>}{nextEvent && <div><span>Compromiso</span><strong>{nextEvent.title}</strong><small>{dateLabel(nextEvent.due_date)} · {money(Number(nextEvent.amount), nextEvent.currency)}</small></div>}</div>}
        </article>
      </section>
    </div>
  );
}
