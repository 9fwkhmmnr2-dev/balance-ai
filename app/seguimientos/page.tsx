"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import AuthGuard from "../../components/auth-guard";
import OnboardingGate from "../../components/onboarding-gate";
import MobileMenu from "../../components/mobile-menu";
import FinanceTrackLoader from "../../components/finance-track-loader";
import { supabase } from "../../lib/supabase";
import RecurringRulesPanel from "../../components/recurring-rules-panel";
import TrackingOrganizerOverview from "../../components/tracking-organizer-overview";
import TrackingVeraFollowups from "../../components/tracking-vera-followups";

type Movement = { id: string; account_id: string | null; type: "income" | "expense"; amount: number; currency: string; movement_date: string; description: string | null; category: string | null; recurring_rule_id: string | null };
type RecurringRule = { id: string; title: string; event_type: "income" | "expense"; amount: number; currency: string; category: string; frequency: string; next_due_date: string; is_active: boolean };
type Account = { id: string; name: string; currency: string; is_archived: boolean };
type Goal = { id: string; title: string; target_amount: number; currency: string; status: string; target_date: string | null };
type Contribution = { goal_id: string; amount: number; contributed_at: string };
type Notification = { id: string; title: string; body: string; severity: string; status: string; source_module: string | null; created_at: string };
type NotificationPreferences = { in_app_enabled: boolean; module_preferences: Record<string, boolean> };
type Period = "month" | "quarter" | "semester" | "year" | "all";
type Tab = "overview" | "activity" | "goals" | "organizer" | "vera" | "notifications" | "recurrences";

const panel = { background: "#111115", border: "1px solid #303038", borderRadius: 16, padding: 18 };
const button = { background: "#17171c", color: "#eee", border: "1px solid #383840", borderRadius: 9, padding: "9px 13px", cursor: "pointer" as const };
const muted = { color: "#9b9ba3" };
const gold = "#c5ad78";

function formatMoney(value: number, currency: string) {
  try { return new Intl.NumberFormat("es-AR", { style: "currency", currency, maximumFractionDigits: 0 }).format(value); }
  catch { return currency + " " + Math.round(value).toLocaleString("es-AR"); }
}
function periodStart(period: Period, now = new Date()) {
  if (period === "all") return "0000-01-01";
  const start = new Date(now.getFullYear(), now.getMonth(), 1);
  if (period === "quarter") start.setMonth(start.getMonth() - 2);
  if (period === "semester") start.setMonth(start.getMonth() - 5);
  if (period === "year") start.setMonth(0);
  return `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, "0")}-01`;
}
function monthLabel(key: string) {
  const [year, month] = key.split("-").map(Number);
  return new Date(year, month - 1, 1).toLocaleDateString("es-AR", { month: "short", year: "2-digit" }).replace(".", "");
}
function localDateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function TrackingContent() {
  const [movements, setMovements] = useState<Movement[]>([]);
  const [recurringRules, setRecurringRules] = useState<RecurringRule[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [contributions, setContributions] = useState<Contribution[]>([]);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [notificationPreferences, setNotificationPreferences] = useState<NotificationPreferences>({ in_app_enabled: true, module_preferences: { objectives: true, accounts: true, movements: true, savings: true, operations: true, organizer: true, algorithm: true, system: true } });
  const [currency, setCurrency] = useState("ARS");
  const [currencies, setCurrencies] = useState<string[]>(["ARS"]);
  const [period, setPeriod] = useState<Period>("semester");
  const [tab, setTab] = useState<Tab>("overview");
  const [notificationFilter, setNotificationFilter] = useState("all");
  const [notificationModuleFilter, setNotificationModuleFilter] = useState("all");
  const [isPlus, setIsPlus] = useState(false);
  const [loading, setLoading] = useState(true);
  const [creatingTestNotification, setCreatingTestNotification] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) throw new Error("Tu sesión no está disponible.");
      const userId = auth.user.id;
      const [profileResult, movementResult, accountResult, goalResult, notificationResult, recurringResult] = await Promise.all([
        supabase.from("financial_profiles").select("currency, default_currency").eq("user_id", userId).maybeSingle(),
        supabase.from("movements").select("id, account_id, type, amount, currency, movement_date, description, category, recurring_rule_id").eq("user_id", userId).order("movement_date", { ascending: true }).limit(10000),
        supabase.from("financial_accounts").select("id, name, currency, is_archived").eq("user_id", userId).order("created_at", { ascending: true }).limit(500),
        supabase.from("financial_goals").select("id, title, target_amount, currency, status, target_date").eq("user_id", userId).neq("status", "archived").limit(500),
        supabase.from("finance_notifications").select("id, title, body, severity, status, source_module, created_at").eq("user_id", userId).order("created_at", { ascending: false }).limit(100),
        supabase.from("finance_recurring_rules").select("id, title, event_type, amount, currency, category, frequency, next_due_date, is_active").eq("user_id", userId).eq("is_active", true).order("next_due_date", { ascending: true }).limit(1000),
      ]);
      if (movementResult.error) throw movementResult.error;
      if (accountResult.error) throw accountResult.error;
      if (goalResult.error && !["42P01", "PGRST205"].includes(goalResult.error.code || "")) throw goalResult.error;
      if (notificationResult.error && !["42P01", "PGRST205"].includes(notificationResult.error.code || "")) throw notificationResult.error;
      const rows = (movementResult.data ?? []) as Movement[];
      const accountRows = (accountResult.data ?? []) as Account[];
      const goalRows = (goalResult.data ?? []) as Goal[];
      setMovements(rows); setAccounts(accountRows); setGoals(goalRows);
      setNotifications((notificationResult.data ?? []) as Notification[]);
      if (recurringResult.error && !["42P01", "PGRST205"].includes(recurringResult.error.code || "")) throw recurringResult.error;
      setRecurringRules((recurringResult.data ?? []) as RecurringRule[]);
      const preferred = profileResult.data?.default_currency || profileResult.data?.currency || "ARS";
      const available = Array.from(new Set([preferred, ...rows.map(x => x.currency), ...accountRows.map(x => x.currency), ...goalRows.map(x => x.currency)].filter(Boolean)));
      setCurrencies(available); setCurrency(current => available.includes(current) ? current : preferred);
      if (goalRows.length) {
        const contributionResult = await supabase.from("financial_goal_contributions").select("goal_id, amount, contributed_at").eq("user_id", userId).in("goal_id", goalRows.map(x => x.id)).order("contributed_at", { ascending: true }).limit(10000);
        if (contributionResult.error) throw contributionResult.error;
        setContributions((contributionResult.data ?? []) as Contribution[]);
      } else setContributions([]);
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      if (token) {
        const preferenceResponse = await fetch("/api/finance/notification-preferences", { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
        if (preferenceResponse.ok) {
          const preferencePayload = await preferenceResponse.json() as { preferences?: NotificationPreferences };
          if (preferencePayload.preferences) setNotificationPreferences({ in_app_enabled: preferencePayload.preferences.in_app_enabled, module_preferences: { objectives: true, accounts: true, movements: true, savings: true, operations: true, algorithm: true, system: true, ...(preferencePayload.preferences.module_preferences ?? {}) } });
        }
        const entitlementResponse = await fetch("/api/vera/entitlement", { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
        if (entitlementResponse.ok) {
          const entitlement = await entitlementResponse.json() as { isPlus?: boolean };
          setIsPlus(Boolean(entitlement.isPlus));
        }
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No pudimos cargar tu evolución financiera.");
    } finally { setLoading(false); }
  }, []);

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("tab") === "notificaciones") setTab("notifications");
    void load();
    const refresh = () => { void load(); };
    window.addEventListener("finance:movement-saved", refresh);
    window.addEventListener("finance:transfer-saved", refresh);
    window.addEventListener("finance:recurring-rules-updated", refresh);
    return () => {
      window.removeEventListener("finance:movement-saved", refresh);
      window.removeEventListener("finance:transfer-saved", refresh);
      window.removeEventListener("finance:recurring-rules-updated", refresh);
    };
  }, [load]);

  const start = periodStart(period);
  const selected = useMemo(() => movements.filter(x => x.currency === currency && x.movement_date.slice(0, 10) >= start), [movements, currency, start]);
  const income = selected.filter(x => x.type === "income").reduce((s, x) => s + Number(x.amount), 0);
  const expenses = selected.filter(x => x.type === "expense").reduce((s, x) => s + Number(x.amount), 0);
  const net = income - expenses;
  const expenseRows = selected.filter(x => x.type === "expense");
  const activeAccounts = accounts.filter(x => !x.is_archived && x.currency === currency);
  const accountUsage = useMemo(() => activeAccounts.map(account => ({
    ...account, count: selected.filter(m => m.account_id === account.id).length,
    spent: selected.filter(m => m.account_id === account.id && m.type === "expense").reduce((s, m) => s + Number(m.amount), 0),
  })).sort((a, b) => b.count - a.count), [activeAccounts, selected]);
  const categories = useMemo(() => {
    const totals = new Map<string, { amount: number; count: number }>();
    expenseRows.forEach(m => {
      const key = m.category?.trim() || "Sin categoría";
      const current = totals.get(key) ?? { amount: 0, count: 0 };
      current.amount += Number(m.amount); current.count += 1; totals.set(key, current);
    });
    return Array.from(totals, ([name, value]) => ({ name, ...value })).sort((a, b) => b.amount - a.amount).slice(0, 8);
  }, [expenseRows]);
  const monthly = useMemo(() => {
    const buckets = new Map<string, { income: number; expenses: number; count: number }>();
    selected.forEach(m => {
      const key = m.movement_date.slice(0, 7);
      const item = buckets.get(key) ?? { income: 0, expenses: 0, count: 0 };
      if (m.type === "income") item.income += Number(m.amount); else item.expenses += Number(m.amount);
      item.count += 1; buckets.set(key, item);
    });
    return Array.from(buckets, ([month, value]) => ({ month, ...value })).sort((a, b) => a.month.localeCompare(b.month));
  }, [selected]);
  const contributionTotals = useMemo(() => {
    const totals = new Map<string, number>();
    contributions.forEach(row => totals.set(row.goal_id, (totals.get(row.goal_id) ?? 0) + Number(row.amount)));
    return totals;
  }, [contributions]);
  const currencyGoals = goals.filter(goal => goal.currency === currency);
  const notificationModuleKey = (source: string | null) => {
    const value = (source ?? "system").toLocaleLowerCase();
    if (value.includes("goal") || value.includes("objet")) return "objectives";
    if (value.includes("account") || value.includes("cuenta")) return "accounts";
    if (value.includes("movement") || value.includes("movim")) return "movements";
    if (value.includes("saving") || value.includes("ahorro")) return "savings";
    if (value.includes("operation") || value.includes("operac")) return "operations";
    if (value.includes("organizer") || value.includes("organiz")) return "organizer";
    if (value.includes("algorithm") || value.includes("algorit")) return "algorithm";
    return "system";
  };
  const enabledNotifications = notificationPreferences.in_app_enabled
    ? notifications.filter(n => notificationPreferences.module_preferences[notificationModuleKey(n.source_module)] !== false)
    : [];
  const unreadCount = enabledNotifications.filter(n => n.status === "unread").length;
  const visibleNotifications = enabledNotifications.filter(n => (notificationFilter === "all" || n.status === notificationFilter) && (notificationModuleFilter === "all" || notificationModuleKey(n.source_module) === notificationModuleFilter));
  const repeatedSmall = useMemo(() => {
    const groups = new Map<string, { count: number; total: number }>();
    expenseRows.forEach(m => {
      const label = (m.description?.trim() || m.category?.trim() || "Gasto").toLocaleLowerCase();
      const current = groups.get(label) ?? { count: 0, total: 0 };
      current.count += 1; current.total += Number(m.amount); groups.set(label, current);
    });
    return Array.from(groups, ([name, value]) => ({ name, ...value })).filter(x => x.count >= 3).sort((a, b) => b.count - a.count).slice(0, 5);
  }, [expenseRows]);

  async function createTestNotification() {
    setCreatingTestNotification(true);
    setError("");
    try {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) throw new Error("Tu sesión no está disponible.");
      if (!notificationPreferences.in_app_enabled) throw new Error("Activá primero las notificaciones internas en Configuración.");
      const { data, error } = await supabase.from("finance_notifications").insert({
        user_id: auth.user.id,
        notification_type: "delivery_test",
        title: "Notificación de prueba",
        body: "La entrega interna de FINANCE.TRACK está funcionando correctamente.",
        severity: "info",
        status: "unread",
        source_module: "system",
        payload: { test: true, origin: "Seguimiento" },
        dedupe_key: "delivery-test:" + Date.now(),
      }).select("id, title, body, severity, status, source_module, created_at").single();
      if (error) throw error;
      setNotifications(current => [data as Notification, ...current]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No pudimos crear la notificación de prueba.");
    } finally {
      setCreatingTestNotification(false);
    }
  }
  async function updateNotification(id: string, status: string) {
    try {
      const { data } = await supabase.auth.getSession();
      const response = await fetch("/api/finance/notifications", {
        method: "PATCH", headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session?.access_token ?? ""}` },
        body: JSON.stringify({ id, status }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "No pudimos actualizar la notificación.");
      setNotifications(current => current.map(item => item.id === id ? { ...item, status } : item));
    } catch (cause) { setError(cause instanceof Error ? cause.message : "No pudimos actualizar la notificación."); }
  }

  if (loading) return <FinanceTrackLoader message="Preparando tu evolución financiera" />;
  if (error && !movements.length && !notifications.length) return <section style={panel}><p>{error}</p><button style={button} onClick={() => void load()}>Reintentar</button></section>;

  const periodOptions: Array<{ value: Period; label: string }> = [
    { value: "month", label: "Mes" }, { value: "quarter", label: "Trimestre" }, { value: "semester", label: "Semestre" },
    { value: "year", label: "Año" }, { value: "all", label: "Todo el uso" },
  ];
  const maxBar = Math.max(1, ...monthly.flatMap(x => [x.income, x.expenses]));
  const maxCategory = Math.max(1, ...categories.map(x => x.amount));
  const today = new Date();
  const todayKey = localDateKey(today);
  const next30Days = new Date(today);
  next30Days.setDate(next30Days.getDate() + 30);
  const next30DaysKey = localDateKey(next30Days);
  const upcomingRules = recurringRules.filter(rule => rule.next_due_date >= todayKey && rule.next_due_date <= next30DaysKey);

  return <div style={{ maxWidth: 1120, margin: "0 auto", padding: "28px 20px 48px", color: "var(--foreground, #f5f3ef)" }}>
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 16, flexWrap: "wrap" }}>
      <div><p style={{ color: gold, letterSpacing: 2, fontSize: 11, margin: 0 }}>FINANCE.TRACK · INTELIGENCIA FINANCIERA</p><h1 style={{ margin: "7px 0" }}>Seguimiento</h1><p style={{ ...muted, margin: 0 }}>Tu evolución financiera, actividad y avisos en un solo lugar.</p></div>
      <button style={button} onClick={() => void load()}>Actualizar datos</button>
    </div>

    <section style={{ ...panel, marginTop: 22, display: "flex", justifyContent: "space-between", gap: 14, flexWrap: "wrap", alignItems: "center" }}>
      <div style={{ display: "flex", gap: 7, flexWrap: "wrap" }}>
        {periodOptions.map(option => <button key={option.value} onClick={() => setPeriod(option.value)} style={{ ...button, borderColor: period === option.value ? gold : "#383840", color: period === option.value ? gold : "#eee" }}>{option.label}</button>)}
      </div>
      <label style={{ ...muted, display: "flex", gap: 8, alignItems: "center" }}>Moneda <select value={currency} onChange={e => setCurrency(e.target.value)} style={{ background: "#09090c", color: "#eee", border: "1px solid #383840", borderRadius: 8, padding: "9px 12px" }}>{currencies.map(c => <option key={c}>{c}</option>)}</select></label>
    </section>

    <nav style={{ display: "flex", gap: 8, overflowX: "auto", margin: "18px 0" }}>
      {([{ value: "overview", label: "Resumen" }, { value: "activity", label: "Actividad" }, { value: "goals", label: "Objetivos" }, { value: "organizer", label: "Organizador" }, { value: "vera", label: "VERA" }, { value: "notifications", label: `Notificaciones ${unreadCount ? `· ${unreadCount}` : ""}` }, { value: "recurrences", label: "Reglas recurrentes" }] as Array<{ value: Tab; label: string }>).map(item =>
        <button key={item.value} onClick={() => setTab(item.value)} style={{ ...button, whiteSpace: "nowrap", borderColor: tab === item.value ? gold : "#383840", color: tab === item.value ? gold : "#eee" }}>{item.label}</button>)}
    </nav>

    {error && <p role="alert" style={{ color: "#e6a2a2" }}>{error}</p>}

    {tab === "overview" && <>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(190px,1fr))", gap: 10 }}>
        {[{ label: "Ingresos", value: income, color: "#9cc9a5" }, { label: "Gastos", value: expenses, color: "#d99a9a" }, { label: "Balance del período", value: net, color: net >= 0 ? gold : "#d99a9a" }, { label: "Movimientos", value: selected.length, color: "#c7c3d8", count: true }].map(metric =>
          <article key={metric.label} style={panel}><p style={{ ...muted, margin: 0 }}>{metric.label}</p><strong style={{ display: "block", fontSize: 23, marginTop: 10, color: metric.color }}>{metric.count ? metric.value : formatMoney(metric.value, currency)}</strong></article>)}
      </div>
      <section style={{ ...panel, marginTop: 12 }}>
        <h2 style={{ fontSize: 17, marginTop: 0 }}>Evolución mensual</h2>
        {monthly.length === 0 ? <p style={muted}>Todavía no hay movimientos en este período. Cuando registres actividad, vas a ver la evolución acá.</p> : <div style={{ display: "grid", gap: 14 }}>
          {monthly.slice(-12).map(item => <div key={item.month} style={{ display: "grid", gridTemplateColumns: "58px 1fr", gap: 10, alignItems: "center" }}>
            <small style={muted}>{monthLabel(item.month)}</small><div style={{ display: "grid", gap: 5 }}>
              <div style={{ height: 8, background: "#24242b", borderRadius: 8, overflow: "hidden" }}><div style={{ width: `${item.income / maxBar * 100}%`, height: "100%", background: "#9cc9a5", borderRadius: 8 }} /></div>
              <div style={{ height: 8, background: "#24242b", borderRadius: 8, overflow: "hidden" }}><div style={{ width: `${item.expenses / maxBar * 100}%`, height: "100%", background: "#bd8585", borderRadius: 8 }} /></div>
              <small style={muted}>{formatMoney(item.income, currency)} ingresos · {formatMoney(item.expenses, currency)} gastos</small>
            </div>
          </div>)}
          <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}><small style={{ color: "#9cc9a5" }}>● Ingresos</small><small style={{ color: "#bd8585" }}>● Gastos</small></div>
        </div>}
      </section>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(260px,1fr))", gap: 12, marginTop: 12 }}>
        <section style={panel}><h2 style={{ fontSize: 17, marginTop: 0 }}>Distribución de gastos</h2>{categories.length === 0 ? <p style={muted}>No hay gastos registrados en este período.</p> : categories.map(item => <div key={item.name} style={{ margin: "13px 0" }}><div style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 13 }}><span>{item.name} <small style={muted}>({item.count})</small></span><strong>{formatMoney(item.amount, currency)}</strong></div><div style={{ height: 6, background: "#292930", borderRadius: 6, marginTop: 7 }}><div style={{ width: `${item.amount / maxCategory * 100}%`, height: "100%", background: gold, borderRadius: 6 }} /></div></div>)}</section>
        <section style={panel}><h2 style={{ fontSize: 17, marginTop: 0 }}>Cuentas más utilizadas</h2>{accountUsage.length === 0 ? <p style={muted}>No hay cuentas activas en {currency}.</p> : accountUsage.slice(0, 6).map((item, index) => <div key={item.id} style={{ display: "flex", justifyContent: "space-between", gap: 10, padding: "11px 0", borderBottom: "1px solid #292930" }}><span>{index + 1}. {item.name}</span><span style={muted}>{item.count} mov.</span></div>)}</section>
      </div>
      <section style={{ ...panel, marginTop: 12 }}><h2 style={{ fontSize: 17, marginTop: 0 }}>Gastos recurrentes de bajo importe</h2><p style={muted}>Identificamos descripciones o conceptos repetidos al menos tres veces. No los clasificamos automáticamente como innecesarios.</p>{repeatedSmall.length === 0 ? <p style={muted}>Todavía no hay suficientes repeticiones para mostrar patrones.</p> : repeatedSmall.map(item => <div key={item.name} style={{ display: "flex", justifyContent: "space-between", gap: 10, padding: "9px 0", borderBottom: "1px solid #292930" }}><span>{item.name} <small style={muted}>· {item.count} veces</small></span><strong>{formatMoney(item.total, currency)}</strong></div>)}</section>
    </>}

    {tab === "activity" && <section style={panel}><h2 style={{ fontSize: 18, marginTop: 0 }}>Actividad registrada</h2><p style={muted}>{selected.length} movimientos en el período seleccionado.</p>{selected.length === 0 ? <p style={muted}>No hay actividad para mostrar todavía.</p> : [...selected].sort((a,b) => b.movement_date.localeCompare(a.movement_date)).slice(0, 100).map(item => <div key={item.id} style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "12px 0", borderBottom: "1px solid #292930" }}><div><strong>{item.description || item.category || (item.type === "income" ? "Ingreso" : "Gasto")}</strong><div style={{ ...muted, fontSize: 12, marginTop: 4 }}>{new Date(item.movement_date + "T12:00:00").toLocaleDateString("es-AR")} · {item.category || "Sin categoría"}</div></div><strong style={{ color: item.type === "income" ? "#9cc9a5" : "#d99a9a", whiteSpace: "nowrap" }}>{item.type === "income" ? "+" : "−"}{formatMoney(Number(item.amount), currency)}</strong></div>)}</section>}

    {tab === "organizer" && <TrackingOrganizerOverview />}

    {tab === "vera" && <TrackingVeraFollowups />}

    {tab === "goals" && <section style={panel}><h2 style={{ fontSize: 18, marginTop: 0 }}>Evolución de objetivos</h2>{currencyGoals.length === 0 ? <p style={muted}>No hay objetivos activos o pausados registrados en {currency}.</p> : currencyGoals.map(goal => { const saved = contributionTotals.get(goal.id) ?? 0; const target = Number(goal.target_amount) || 0; const progress = target > 0 ? Math.min(100, saved / target * 100) : 0; return <article key={goal.id} style={{ padding: "14px 0", borderBottom: "1px solid #292930" }}><div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}><strong>{goal.title}</strong><small style={muted}>{goal.status}</small></div><div style={{ height: 8, background: "#292930", borderRadius: 8, margin: "12px 0 8px", overflow: "hidden" }}><div style={{ width: `${progress}%`, height: "100%", background: gold }} /></div><div style={{ display: "flex", justifyContent: "space-between", gap: 10, fontSize: 13 }}><span>{formatMoney(saved, currency)} aportados</span><strong>{formatMoney(target, currency)}</strong></div><small style={muted}>{progress.toFixed(1)}% del objetivo{goal.target_date ? ` · fecha objetivo ${new Date(goal.target_date + "T12:00:00").toLocaleDateString("es-AR")}` : ""}</small></article>; })}</section>}

    {tab === "recurrences" && <>
      <section style={{ ...panel, marginBottom: 12 }}>
        <h2 style={{ fontSize: 18, marginTop: 0 }}>Resumen de reglas y movimientos automáticos</h2>
        <p style={muted}>Las reglas representan importes previstos. Solo los movimientos generados o registrados se incluyen en los totales reales.</p>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(170px,1fr))", gap: 10, marginTop: 14 }}>
          <article style={{ ...panel, padding: 14 }}><small style={muted}>Reglas activas</small><strong style={{ display: "block", fontSize: 24, color: gold, marginTop: 6 }}>{recurringRules.length}</strong></article>
          <article style={{ ...panel, padding: 14 }}><small style={muted}>Movimientos automáticos registrados</small><strong style={{ display: "block", fontSize: 24, marginTop: 6 }}>{movements.filter(item => Boolean(item.recurring_rule_id)).length}</strong></article>
          <article style={{ ...panel, padding: 14 }}><small style={muted}>Próximos vencimientos · 30 días</small><strong style={{ display: "block", fontSize: 24, marginTop: 6 }}>{upcomingRules.length}</strong></article>
        </div>
      </section>
      <section style={{ ...panel, marginBottom: 12 }}>
        <h2 style={{ fontSize: 17, marginTop: 0 }}>Próximos vencimientos</h2>
        {upcomingRules.length === 0 ? <p style={muted}>No hay vencimientos previstos dentro de los próximos 30 días. Las reglas activas se mantienen disponibles en el panel inferior.</p> : upcomingRules.map(rule => <div key={rule.id} style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center", padding: "11px 0", borderBottom: "1px solid #292930" }}>
          <div><strong>{rule.title}</strong><div style={{ ...muted, fontSize: 12, marginTop: 4 }}>{rule.event_type === "income" ? "Ingreso previsto" : "Gasto previsto"} · {rule.category} · {rule.frequency === "biweekly" ? "Quincenal" : rule.frequency === "weekly" ? "Semanal" : rule.frequency === "yearly" ? "Anual" : "Mensual"}</div><small style={muted}>Próxima fecha: {new Date(rule.next_due_date + "T12:00:00").toLocaleDateString("es-AR")}</small></div>
          <strong style={{ color: rule.event_type === "income" ? "#9cc9a5" : "#d99a9a", whiteSpace: "nowrap" }}>{formatMoney(Number(rule.amount), rule.currency)}</strong>
        </div>)}
      </section>
      <RecurringRulesPanel />
    </>}

    {tab === "notifications" && <section style={panel}><div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center", flexWrap: "wrap" }}><div><h2 style={{ fontSize: 18, margin: 0 }}>Centro de notificaciones</h2><p style={muted}>{unreadCount} sin leer · avisos generados por los módulos de FINANCE.TRACK</p></div><div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}><button style={button} onClick={() => void load()}>Actualizar</button><button style={{ ...button, borderColor: gold, color: gold }} onClick={() => void createTestNotification()} disabled={creatingTestNotification || !notificationPreferences.in_app_enabled || notificationPreferences.module_preferences.system === false}>{creatingTestNotification ? "Creando prueba…" : "Probar notificación interna"}</button></div></div>{!notificationPreferences.in_app_enabled && <p style={muted}>Las notificaciones dentro de la app están desactivadas. Podés volver a activarlas desde <a href="/configuracion" style={{ color: gold }}>Configuración</a>.</p>}<div style={{ display: "flex", gap: 7, flexWrap: "wrap", margin: "16px 0" }}>{[{value:"all",label:"Todas"},{value:"unread",label:"Sin leer"},{value:"read",label:"Leídas"},{value:"archived",label:"Archivadas"}].map(x => <button key={x.value} onClick={() => setNotificationFilter(x.value)} style={{ ...button, borderColor: notificationFilter === x.value ? gold : "#383840" }}>{x.label}</button>)}</div><div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", marginBottom: 14 }}><label style={{ ...muted, fontSize: 13 }} htmlFor="notification-module-filter">Filtrar por módulo</label><select id="notification-module-filter" value={notificationModuleFilter} onChange={e => setNotificationModuleFilter(e.target.value)} style={{ background: "#09090c", color: "#eee", border: "1px solid #383840", borderRadius: 8, padding: "9px 12px" }}><option value="all">Todos los módulos</option>{[{value:"objectives",label:"Objetivos"},{value:"accounts",label:"Mis cuentas"},{value:"movements",label:"Movimientos"},{value:"savings",label:"Plan ahorro"},{value:"operations",label:"Operaciones"},{value:"organizer",label:"Organizador"},{value:"algorithm",label:"FINANCE: ALGORITMO"},{value:"system",label:"Cuenta y sistema"}].map(x => <option key={x.value} value={x.value}>{x.label}</option>)}</select></div>{visibleNotifications.length === 0 ? <p style={muted}>No hay notificaciones en esta categoría.</p> : visibleNotifications.map(item => <article key={item.id} style={{ borderTop: `1px solid ${item.status === "unread" ? (isPlus ? "rgba(197,173,120,.55)" : "rgba(169,112,239,.55)") : "#303038"}`, padding: "14px 0" }}><div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap", alignItems: "center" }}><strong style={{ display: "inline-flex", alignItems: "center", gap: 9 }}>{item.status === "unread" && <span aria-label="Sin leer" title="Sin leer" style={{ width: 9, height: 9, borderRadius: "50%", background: isPlus ? gold : "#a970ef", boxShadow: isPlus ? "0 0 10px rgba(197,173,120,.6)" : "0 0 10px rgba(169,112,239,.65)", display: "inline-block", flex: "0 0 9px" }} />}{item.title}</strong><small style={muted}>{new Date(item.created_at).toLocaleString("es-AR")}</small></div><p style={{ color: "#c5c3c8", lineHeight: 1.5 }}>{item.body}</p><small style={{ color: gold }}>{item.source_module || "FINANCE.TRACK"} · {item.severity}</small><div style={{ display: "flex", gap: 8, marginTop: 12 }}>{item.status !== "read" && <button style={button} onClick={() => void updateNotification(item.id, "read")}>Marcar leída</button>}{item.status !== "archived" && <button style={button} onClick={() => void updateNotification(item.id, "archived")}>Archivar</button>}</div></article>)}</section>}

    <p style={{ ...muted, fontSize: 12, marginTop: 18 }}>Los períodos sin movimientos no se completan con estimaciones. Las métricas reflejan únicamente información registrada. {isPlus ? "FINANCE PLUS: análisis avanzados disponibles en VERA Copilot." : "FINANCE PLUS amplía este resumen con análisis y proyecciones avanzadas."}</p>
  </div>;
}

export default function TrackingPage() {
  return <AuthGuard><OnboardingGate><div className="dashboard"><MobileMenu /><main className="main-content"><TrackingContent /></main></div></OnboardingGate></AuthGuard>;
}
