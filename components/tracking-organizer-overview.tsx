"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

type Workspace = { id: string; name: string; workspace_type: "personal" | "business" };
type Task = { id: string; title: string; status: "pending" | "in_progress" | "completed" | "cancelled"; priority: "low" | "normal" | "high"; due_date: string | null; workspace_id: string };
type CalendarEvent = { id: string; title: string; event_type: "income" | "expense"; amount: number; currency: string; due_date: string; status: "pending" | "completed" | "cancelled"; workspace_id: string };
type BusinessAccount = { id: string; account_type: "receivable" | "payable"; amount: number; currency: string; due_date: string; status: "open" | "void"; workspace_id: string };
type Payment = { account_id: string; amount: number };

const panel = { background: "#111115", border: "1px solid #303038", borderRadius: 16, padding: 18 };
const muted = { color: "#9b9ba3" };
const gold = "#c5ad78";
const optionalTableError = (code?: string | null) => code === "42P01" || code === "PGRST205";
const todayKey = () => {
  const date = new Date();
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
};
const dateLabel = (value: string | null) => value ? new Date(value + "T12:00:00").toLocaleDateString("es-AR", { day: "numeric", month: "short" }) : "Sin fecha";

export default function TrackingOrganizerOverview() {
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [businessAccounts, setBusinessAccounts] = useState<BusinessAccount[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) throw new Error("Tu sesión no está disponible.");
      const userId = auth.user.id;
      const [workspaceResult, taskResult, eventResult, accountResult, paymentResult] = await Promise.all([
        supabase.from("finance_organizer_workspaces").select("id,name,workspace_type").eq("user_id", userId).order("created_at", { ascending: true }),
        supabase.from("finance_organizer_tasks").select("id,title,status,priority,due_date,workspace_id").eq("user_id", userId).in("status", ["pending", "in_progress"]).order("due_date", { ascending: true, nullsFirst: false }).limit(100),
        supabase.from("finance_organizer_calendar_events").select("id,title,event_type,amount,currency,due_date,status,workspace_id").eq("user_id", userId).eq("status", "pending").order("due_date", { ascending: true }).limit(100),
        supabase.from("finance_organizer_business_accounts").select("id,account_type,amount,currency,due_date,status,workspace_id").eq("user_id", userId).eq("status", "open").limit(200),
        supabase.from("finance_organizer_business_account_payments").select("account_id,amount").eq("user_id", userId).limit(1000),
      ]);
      if (workspaceResult.error && !optionalTableError(workspaceResult.error.code)) throw workspaceResult.error;
      if (taskResult.error && !optionalTableError(taskResult.error.code)) throw taskResult.error;
      if (eventResult.error && !optionalTableError(eventResult.error.code)) throw eventResult.error;
      if (accountResult.error && !optionalTableError(accountResult.error.code)) throw accountResult.error;
      if (paymentResult.error && !optionalTableError(paymentResult.error.code)) throw paymentResult.error;
      setWorkspaces((workspaceResult.data ?? []) as Workspace[]);
      setTasks((taskResult.data ?? []) as Task[]);
      setEvents((eventResult.data ?? []) as CalendarEvent[]);
      setBusinessAccounts((accountResult.data ?? []) as BusinessAccount[]);
      setPayments((paymentResult.data ?? []) as Payment[]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No pudimos cargar la actividad del Organizador.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const workspaceNames = new Map(workspaces.map(workspace => [workspace.id, workspace.workspace_type === "personal" ? "Personal" : workspace.name]));
  const today = todayKey();
  const upcomingLimit = new Date();
  upcomingLimit.setDate(upcomingLimit.getDate() + 30);
  const limitKey = [upcomingLimit.getFullYear(), String(upcomingLimit.getMonth() + 1).padStart(2, "0"), String(upcomingLimit.getDate()).padStart(2, "0")].join("-");
  const overdueTasks = tasks.filter(task => task.due_date && task.due_date < today);
  const dueTasks = tasks.filter(task => task.due_date && task.due_date >= today && task.due_date <= limitKey);
  const overdueEvents = events.filter(event => event.due_date < today);
  const upcomingEvents = events.filter(event => event.due_date >= today && event.due_date <= limitKey);
  const paidByAccount = new Map<string, number>();
  payments.forEach(payment => paidByAccount.set(payment.account_id, (paidByAccount.get(payment.account_id) ?? 0) + Number(payment.amount)));
  const openReceivables = businessAccounts.filter(account => account.account_type === "receivable" && Number(account.amount) - (paidByAccount.get(account.id) ?? 0) > 0);
  const openPayables = businessAccounts.filter(account => account.account_type === "payable" && Number(account.amount) - (paidByAccount.get(account.id) ?? 0) > 0);
  const taskItems = [...overdueTasks, ...dueTasks].slice(0, 5);
  const eventItems = [...overdueEvents, ...upcomingEvents].slice(0, 5);

  if (loading) return <section style={{ ...panel, marginTop: 12 }}><p style={muted}>Cargando actividad del Organizador…</p></section>;

  return <section style={{ ...panel, marginTop: 12 }}>
    <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "flex-start", flexWrap: "wrap" }}>
      <div><h2 style={{ fontSize: 18, margin: 0 }}>Actividad del Organizador</h2><p style={{ ...muted, margin: "6px 0 0" }}>Vista de seguimiento. La gestión y edición siguen dentro del Organizador.</p></div>
      <button type="button" onClick={() => void load()} style={{ background: "#17171c", color: "#eee", border: "1px solid #383840", borderRadius: 9, padding: "8px 12px", cursor: "pointer" }}>Actualizar</button>
    </div>
    {error && <p role="alert" style={{ color: "#e6a2a2" }}>{error}</p>}
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(145px,1fr))", gap: 9, marginTop: 14 }}>
      {[{ label: "Tareas abiertas", value: tasks.length }, { label: "Tareas vencidas", value: overdueTasks.length }, { label: "Compromisos vencidos", value: overdueEvents.length }, { label: "Por cobrar", value: openReceivables.length }, { label: "Por pagar", value: openPayables.length }].map(item =>
        <article key={item.label} style={{ background: "#17171c", border: "1px solid #303038", borderRadius: 12, padding: 12 }}><small style={muted}>{item.label}</small><strong style={{ display: "block", fontSize: 23, marginTop: 6, color: item.label.includes("vencid") && item.value ? "#d99a9a" : gold }}>{item.value}</strong></article>)}
    </div>
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(240px,1fr))", gap: 12, marginTop: 14 }}>
      <div><h3 style={{ fontSize: 14, margin: "0 0 8px" }}>Tareas próximas</h3>{taskItems.length ? taskItems.map(task => <div key={task.id} style={{ padding: "9px 0", borderTop: "1px solid #292930" }}><strong style={{ fontSize: 13 }}>{task.title}</strong><small style={{ ...muted, display: "block", marginTop: 3 }}>{workspaceNames.get(task.workspace_id) ?? "Organizador"} · {task.status === "in_progress" ? "En curso" : "Pendiente"} · {dateLabel(task.due_date)}</small></div>) : <p style={muted}>No hay tareas abiertas con vencimiento próximo.</p>}</div>
      <div><h3 style={{ fontSize: 14, margin: "0 0 8px" }}>Compromisos próximos</h3>{eventItems.length ? eventItems.map(event => <div key={event.id} style={{ padding: "9px 0", borderTop: "1px solid #292930" }}><strong style={{ fontSize: 13 }}>{event.title}</strong><small style={{ ...muted, display: "block", marginTop: 3 }}>{workspaceNames.get(event.workspace_id) ?? "Organizador"} · {event.event_type === "income" ? "Cobro previsto" : "Pago previsto"} · {dateLabel(event.due_date)} · {event.currency} {Number(event.amount).toLocaleString("es-AR")}</small></div>) : <p style={muted}>No hay compromisos pendientes en los próximos 30 días.</p>}</div>
    </div>
    {workspaces.length === 0 && !error && <p style={muted}>Todavía no hay espacios del Organizador configurados.</p>}
    <p style={{ ...muted, fontSize: 11, margin: "12px 0 0" }}>Los compromisos vinculados a cuentas por cobrar o pagar aparecen en el calendario. Los contadores de cuentas muestran saldos pendientes y no se suman a los importes del calendario para evitar duplicaciones.</p>
  </section>;
}
