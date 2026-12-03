"use client";

import { type FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { getOrganizerLimitMessage } from "@/lib/organizer/limit-messages";
import { useFinanceRecurringRules } from "@/components/recurring-rules-provider";

type Budget = { id: string; month_start: string; category: string; amount_limit: number; currency: string };
type Movement = { category: string; amount: number; currency: string; movement_date: string };
const currencies = ["ARS", "USD", "EUR", "BRL", "UYU", "CLP", "MXN"];
const suggestedCategories = ["Alimentación", "Vivienda", "Servicios", "Transporte", "Salud", "Educación", "Suscripciones", "Impuestos", "Trabajo", "Otros"];
const monthKey = (date: Date) => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), "01"].join("-");
const advanceRecurringDate = (value: string, startDate: string, frequency: "weekly" | "biweekly" | "monthly" | "yearly") => {
  const date = new Date(value + "T12:00:00");
  if (frequency === "weekly") date.setDate(date.getDate() + 7);
  if (frequency === "biweekly") date.setDate(date.getDate() + 14);
  if (frequency === "monthly") {
    const day = Number(startDate.slice(8, 10));
    date.setDate(1); date.setMonth(date.getMonth() + 1);
    date.setDate(Math.min(day, new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()));
  }
  if (frequency === "yearly") {
    const month = Number(startDate.slice(5, 7)) - 1, day = Number(startDate.slice(8, 10));
    date.setDate(1); date.setFullYear(date.getFullYear() + 1); date.setMonth(month);
    date.setDate(Math.min(day, new Date(date.getFullYear(), month + 1, 0).getDate()));
  }
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
};
const money = (amount: number, currency: string) => {
  try { return new Intl.NumberFormat("es-AR", { style: "currency", currency, maximumFractionDigits: 2 }).format(amount); }
  catch { return amount.toLocaleString("es-AR") + " " + currency; }
};

export default function OrganizerBudgets({ workspaceId, workspaceType }: { workspaceId: string; workspaceType: "personal" | "business" }) {\n  const { rules: recurringRules } = useFinanceRecurringRules();
  const [cursor, setCursor] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [budgets, setBudgets] = useState<Budget[]>([]);
  const [movements, setMovements] = useState<Movement[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [form, setForm] = useState({ category: "Alimentación", amount_limit: "", currency: "ARS" });

  const period = useMemo(() => {
    const start = monthKey(cursor);
    const next = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1);
    return { start, end: monthKey(next) };
  }, [cursor]);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    const movementQuery = workspaceType === "business"
      ? supabase.from("finance_organizer_business_movements").select("category,amount,currency,movement_date").eq("type", "expense").gte("movement_date", period.start).lt("movement_date", period.end).eq("workspace_id", workspaceId)
      : supabase.from("movements").select("category,amount,currency,movement_date").eq("type", "expense").gte("movement_date", period.start).lt("movement_date", period.end).eq("workspace_id", workspaceId);
    const [budgetResult, movementResult] = await Promise.all([
      supabase.from("finance_organizer_budgets").select("id,month_start,category,amount_limit,currency").eq("month_start", period.start).eq("workspace_id", workspaceId).order("category"),
      movementQuery,
    ]);
    if (budgetResult.error) {
      setError("No pudimos cargar tus presupuestos. " + budgetResult.error.message);
      setBudgets([]);
    } else setBudgets((budgetResult.data ?? []) as Budget[]);
    if (movementResult.error) {
      setError("No pudimos leer los gastos registrados. " + movementResult.error.message);
      setMovements([]);
    } else setMovements((movementResult.data ?? []) as Movement[]);
    setLoading(false);
  }, [period, workspaceId, workspaceType]);

  useEffect(() => { void load(); }, [load]);

  const categories = useMemo(() => [...new Set([...suggestedCategories, ...movements.map(item => item.category).filter(Boolean), ...budgets.map(item => item.category)])].sort((a, b) => a.localeCompare(b, "es")), [movements, budgets]);
  const expectedRecurring = useMemo(() => {\n    if (workspaceType !== "personal") return [];\n    const grouped = new Map<string, { category: string; currency: string; amount: number; occurrences: number }>();\n    for (const rule of recurringRules) {\n      if (!rule.is_active || rule.event_type !== "expense") continue;\n      let due = rule.next_due_date;\n      let guard = 0;\n      while (due < period.start && guard < 1000) { due = advanceRecurringDate(due, rule.start_date, rule.frequency); guard++; }\n      while (due >= period.start && due < period.end && (!rule.end_date || due <= rule.end_date) && guard < 1100) {\n        const key = rule.currency + "|" + rule.category;\n        const item = grouped.get(key) ?? { category: rule.category, currency: rule.currency, amount: 0, occurrences: 0 };\n        item.amount += Number(rule.amount); item.occurrences += 1; grouped.set(key, item);\n        due = advanceRecurringDate(due, rule.start_date, rule.frequency); guard++;\n      }\n    }\n    return Array.from(grouped.values()).sort((a, b) => a.currency.localeCompare(b.currency) || a.category.localeCompare(b.category));\n  }, [recurringRules, period, workspaceType]);\n\n  const totals = useMemo(() => budgets.map(budget => {
    const spent = movements.filter(item => item.category === budget.category && item.currency === budget.currency)
      .reduce((sum, item) => sum + Number(item.amount), 0);
    const limit = Number(budget.amount_limit);
    const percent = limit > 0 ? spent / limit * 100 : 0;
    return { ...budget, spent, remaining: limit - spent, percent };
  }), [budgets, movements]);

  const saveBudget = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true); setError(""); setNotice("");
    const amount = Number(form.amount_limit);
    if (!form.category.trim() || !Number.isFinite(amount) || amount <= 0) {
      setError("Completá una categoría y un límite mayor que cero.");
      setSaving(false);
      return;
    }
    const { data: authData, error: authError } = await supabase.auth.getUser();
    if (authError || !authData.user) {
      setError("Tu sesión venció. Volvé a iniciar sesión.");
      setSaving(false);
      return;
    }
    const { error: saveError } = await supabase.from("finance_organizer_budgets").upsert({
      user_id: authData.user.id,
      workspace_id: workspaceId,
      month_start: period.start,
      category: form.category.trim(),
      amount_limit: amount,
      currency: form.currency,
      updated_at: new Date().toISOString(),
    }, { onConflict: "user_id,workspace_id,month_start,category,currency" });
    if (saveError) setError(getOrganizerLimitMessage(saveError.message) ?? ("No pudimos guardar el presupuesto. " + saveError.message));
    else {
      setNotice("Presupuesto guardado y vinculado con los gastos del espacio activo.");
      setForm(current => ({ ...current, amount_limit: "" }));
      setShowForm(false);
      await load();
    }
    setSaving(false);
  };

  const removeBudget = async (id: string) => {
    setError(""); setNotice("");
    const { error: deleteError } = await supabase.from("finance_organizer_budgets").delete().eq("id", id);
    if (deleteError) setError("No pudimos eliminar el presupuesto. " + deleteError.message);
    else { setNotice("Presupuesto eliminado."); await load(); }
  };

  const changeMonth = (direction: -1 | 1) => setCursor(current => new Date(current.getFullYear(), current.getMonth() + direction, 1));
  const monthTitle = cursor.toLocaleDateString("es-AR", { month: "long", year: "numeric" });

  return <div className="organizer-budgets">
    <div className="organizer-budget-toolbar">
      <div><h4>{monthTitle}</h4><p>{workspaceType === "business" ? "Los gastos se actualizan desde el registro empresarial." : "Los gastos se actualizan desde Movimientos."}</p></div>
      <div className="organizer-calendar-actions">
        <div className="organizer-calendar-period">
          <button type="button" aria-label="Mes anterior" onClick={() => changeMonth(-1)}>‹</button>
          <button type="button" onClick={() => setCursor(new Date(new Date().getFullYear(), new Date().getMonth(), 1))}>Este mes</button>
          <button type="button" aria-label="Mes siguiente" onClick={() => changeMonth(1)}>›</button>
        </div>
        <button type="button" className="organizer-primary-button" onClick={() => setShowForm(value => !value)}>{showForm ? "Cerrar" : "Crear presupuesto"}</button>
      </div>
    </div>

    {showForm && <form className="organizer-calendar-form" onSubmit={saveBudget}>
      <div className="organizer-calendar-form-heading"><strong>Nuevo límite mensual</strong><span>Se calcula por categoría y moneda para no mezclar importes distintos.</span></div>
      <div className="organizer-form-grid">
        <label>Categoría
          <input list="organizer-budget-categories" value={form.category} onChange={event => setForm(current => ({ ...current, category: event.target.value }))} maxLength={80} required />
          <datalist id="organizer-budget-categories">{categories.map(category => <option key={category} value={category} />)}</datalist>
        </label>
        <label>Límite mensual
          <input type="number" min="0.01" step="0.01" placeholder="Ej. 150000" value={form.amount_limit} onChange={event => setForm(current => ({ ...current, amount_limit: event.target.value }))} required />
        </label>
        <label>Moneda
          <select value={form.currency} onChange={event => setForm(current => ({ ...current, currency: event.target.value }))}>{currencies.map(currency => <option key={currency}>{currency}</option>)}</select>
        </label>
      </div>
      <div className="organizer-calendar-form-footer">
        <button type="button" className="organizer-secondary-button" onClick={() => setShowForm(false)}>Cancelar</button>
        <button type="submit" className="organizer-primary-button" disabled={saving}>{saving ? "Guardando…" : "Guardar presupuesto"}</button>
      </div>
    </form>}

    {workspaceType === "personal" && expectedRecurring.length > 0 && <section style={{ border: "1px solid #383840", borderRadius: 12, padding: 14, marginBottom: 14, background: "#111115" }}>\n      <strong style={{ color: "#e0ca98" }}>Compromisos recurrentes previstos</strong>\n      <p style={{ color: "#9b9ba3", fontSize: 12, margin: "5px 0 10px" }}>Estimación del mes según tus reglas centrales. No se suma a los gastos realizados hasta que se genere el movimiento en su fecha.</p>\n      <div style={{ display: "grid", gap: 7 }}>{expectedRecurring.map(item => <div key={item.currency + item.category} style={{ display: "flex", justifyContent: "space-between", gap: 10, fontSize: 13 }}><span>{item.category} · {item.occurrences} {item.occurrences === 1 ? "vencimiento" : "vencimientos"}</span><strong>{money(item.amount, item.currency)}</strong></div>)}</div>\n    </section>}\n    {error && <p className="organizer-message organizer-error" role="alert">{error}</p>}
    {notice && <p className="organizer-message organizer-success" role="status">{notice}</p>}
    {loading ? <div className="organizer-state">Actualizando presupuestos…</div> : totals.length ? <div className="organizer-budget-list">
      {totals.map(item => {
        const over = item.percent >= 100;
        const warning = item.percent >= 80 && !over;
        return <article className="organizer-budget-card" key={item.id}>
          <div className="organizer-budget-card-top">
            <div><strong>{item.category}</strong><span>{item.currency}</span></div>
            <button type="button" className="organizer-delete-event" onClick={() => void removeBudget(item.id)}>Eliminar</button>
          </div>
          <div className="organizer-budget-numbers">
            <strong>{money(item.spent, item.currency)} <span>utilizados</span></strong>
            <span>{money(Number(item.amount_limit), item.currency)} de límite</span>
          </div>
          <div className="organizer-budget-track" role="progressbar" aria-label={"Uso del presupuesto de " + item.category} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.round(item.percent))}>
            <span className={over ? "over" : warning ? "warning" : ""} style={{ width: Math.min(100, Math.max(0, item.percent)) + "%" }} />
          </div>
          <div className="organizer-budget-footer">
            <span className={over ? "over" : warning ? "warning" : ""}>{Math.round(item.percent)}% utilizado</span>
            <strong>{item.remaining >= 0 ? money(item.remaining, item.currency) + " disponibles" : money(Math.abs(item.remaining), item.currency) + " por encima del límite"}</strong>
          </div>
          {over || warning ? <p className={"organizer-budget-alert " + (over ? "over" : "warning")}>{over ? "Superaste el límite de esta categoría." : "Ya utilizaste al menos el 80% del presupuesto."}</p> : null}
        </article>;
      })}
    </div> : <div className="organizer-empty">Todavía no creaste presupuestos para este mes. Definí un límite por categoría para empezar a seguir tus gastos.</div>}
    <p className="organizer-calendar-footnote">Solo se cuentan movimientos de tipo gasto de la misma categoría, mes y moneda. Los ingresos y transferencias no se suman al gasto.</p>
  </div>;
}
