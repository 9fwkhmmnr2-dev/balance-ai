"use client";

import { type FormEvent, useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { getOrganizerLimitMessage } from "@/lib/organizer/limit-messages";
import RecurringRulesPanel from "@/components/recurring-rules-panel";

type Frequency = "weekly" | "biweekly" | "monthly" | "yearly";
type Rule = {
  id: string; title: string; event_type: "expense" | "income"; amount: number; currency: string;
  category: string; frequency: Frequency; start_date: string; end_date: string | null;
  next_due_date: string; notes: string | null; is_active: boolean;
};
const currencies = ["ARS", "USD", "EUR", "BRL", "UYU", "CLP", "MXN"];
const categories = ["General", "Vivienda", "Servicios", "Tarjetas", "Suscripciones", "Impuestos", "Trabajo", "Clientes", "Salario", "Otros"];
const todayKey = () => new Date().toISOString().slice(0, 10);
const parseDate = (value: string) => new Date(value + "T12:00:00");
const dateKey = (value: Date) => [value.getFullYear(), String(value.getMonth() + 1).padStart(2, "0"), String(value.getDate()).padStart(2, "0")].join("-");
const addOccurrence = (value: string, frequency: Frequency) => {
  const date = parseDate(value);
  if (frequency === "weekly") date.setDate(date.getDate() + 7);
  if (frequency === "biweekly") date.setDate(date.getDate() + 14);
  if (frequency === "monthly") {
    const day = date.getDate();
    date.setDate(1); date.setMonth(date.getMonth() + 1);
    const lastDay = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
    date.setDate(Math.min(day, lastDay));
  }
  if (frequency === "yearly") {
    const month = date.getMonth(); const day = date.getDate();
    date.setDate(1); date.setFullYear(date.getFullYear() + 1); date.setMonth(month);
    date.setDate(Math.min(day, new Date(date.getFullYear(), month + 1, 0).getDate()));
  }
  return dateKey(date);
};
const money = (amount: number, currency: string) => {
  try { return new Intl.NumberFormat("es-AR", { style: "currency", currency, maximumFractionDigits: 2 }).format(amount); }
  catch { return amount.toLocaleString("es-AR") + " " + currency; }
};
const frequencyLabel: Record<Frequency, string> = { weekly: "Semanal", biweekly: "Cada 2 semanas", monthly: "Mensual", yearly: "Anual" };

export default function OrganizerRecurrences({ workspaceId }: { workspaceId: string }) {
  const [rules, setRules] = useState<Rule[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [showHelp, setShowHelp] = useState(false);
  const [form, setForm] = useState({
    title: "", event_type: "expense" as "expense" | "income", amount: "", currency: "ARS",
    category: "General", frequency: "monthly" as Frequency, start_date: todayKey(), end_date: "", notes: "",
  });

  const load = useCallback(async () => {
    setLoading(true); setError("");
    const { data, error: queryError } = await supabase.from("finance_organizer_recurring_rules")
      .select("id,title,event_type,amount,currency,category,frequency,start_date,end_date,next_due_date,notes,is_active")
      .eq("workspace_id", workspaceId)
      .order("is_active", { ascending: false }).order("next_due_date", { ascending: true });
    if (queryError) { setError("No pudimos cargar tus reglas. " + queryError.message); setRules([]); }
    else setRules((data ?? []) as Rule[]);
    setLoading(false);
  }, [workspaceId]);
  useEffect(() => { void load(); }, [load]);

  const createRule = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setSaving(true); setError(""); setNotice("");
    const amount = Number(form.amount);
    if (!Number.isFinite(amount) || amount <= 0 || !form.title.trim()) {
      setError("Completá una descripción y un importe mayor que cero."); setSaving(false); return;
    }
    if (form.end_date && form.end_date < form.start_date) {
      setError("La fecha de finalización no puede ser anterior al inicio."); setSaving(false); return;
    }
    const { data: auth, error: authError } = await supabase.auth.getUser();
    if (authError || !auth.user) { setError("Tu sesión venció. Volvé a iniciar sesión."); setSaving(false); return; }
    const { error: insertError } = await supabase.from("finance_organizer_recurring_rules").insert({
      user_id: auth.user.id, workspace_id: workspaceId, title: form.title.trim(), event_type: form.event_type, amount,
      currency: form.currency, category: form.category, frequency: form.frequency,
      start_date: form.start_date, end_date: form.end_date || null,
      next_due_date: form.start_date, notes: form.notes.trim() || null,
    });
    if (insertError) setError(getOrganizerLimitMessage(insertError.message) ?? ("No pudimos guardar la regla. " + insertError.message));
    else {
      setNotice("Regla recurrente guardada. Ahora podés generar sus próximos vencimientos en el Calendario.");
      setForm(current => ({ ...current, title: "", amount: "", notes: "", end_date: "" }));
      setShowForm(false); await load();
    }
    setSaving(false);
  };

  const toggleActive = async (rule: Rule) => {
    setError(""); setNotice("");
    const { error: updateError } = await supabase.from("finance_organizer_recurring_rules")
      .update({ is_active: !rule.is_active, updated_at: new Date().toISOString() }).eq("id", rule.id);
    if (updateError) setError(getOrganizerLimitMessage(updateError.message) ?? ("No pudimos actualizar la regla. " + updateError.message));
    else { setNotice(rule.is_active ? "Regla pausada." : "Regla reactivada."); await load(); }
  };

  const removeRule = async (rule: Rule) => {
    setError(""); setNotice("");
    const { error: deleteError } = await supabase.from("finance_organizer_recurring_rules").delete().eq("id", rule.id);
    if (deleteError) setError("No pudimos eliminar la regla. " + deleteError.message);
    else { setNotice("Regla eliminada. Los compromisos que ya estaban en el Calendario se conservan."); await load(); }
  };

  const generateUpcoming = async () => {
    setGenerating(true); setError(""); setNotice("");
    const { data: auth, error: authError } = await supabase.auth.getUser();
    if (authError || !auth.user) { setError("Tu sesión venció. Volvé a iniciar sesión."); setGenerating(false); return; }
    const horizon = new Date(); horizon.setMonth(horizon.getMonth() + 6);
    const horizonKey = dateKey(horizon);
    let created = 0;
    for (const rule of rules.filter(item => item.is_active)) {
      let due = rule.next_due_date;
      let guard = 0;
      while (due < todayKey() && guard < 2000) { due = addOccurrence(due, rule.frequency); guard++; }
      while (due <= horizonKey && (!rule.end_date || due <= rule.end_date) && guard < 2100) {
        const { error: eventError } = await supabase.from("finance_organizer_calendar_events").insert({
          user_id: auth.user.id, workspace_id: workspaceId, title: rule.title, event_type: rule.event_type, amount: rule.amount,
          currency: rule.currency, category: rule.category, due_date: due, notes: rule.notes,
          recurrence_rule_id: rule.id,
        });
        if (!eventError) created++;
        else if (eventError.code !== "23505") {
          setError("Se interrumpió la generación de compromisos: " + eventError.message);
          setGenerating(false); return;
        }
        due = addOccurrence(due, rule.frequency); guard++;
      }
      if (due !== rule.next_due_date) {
        const { error: updateError } = await supabase.from("finance_organizer_recurring_rules")
          .update({ next_due_date: due, updated_at: new Date().toISOString() }).eq("id", rule.id);
        if (updateError) { setError("Se generaron compromisos, pero no pudimos actualizar la próxima fecha de una regla: " + updateError.message); setGenerating(false); return; }
      }
    }
    setNotice(created ? created + " compromiso(s) agregado(s) al Calendario para los próximos seis meses." : "No había nuevos compromisos para generar. Los existentes no se duplicaron.");
    setGenerating(false); await load();
  };

  return <>
    <section style={{ marginBottom: 22, paddingBottom: 20, borderBottom: "1px solid #303038" }}>
      <RecurringRulesPanel compact />
    </section>
    <div className="organizer-recurrences">
    <div className="organizer-recurrence-toolbar">
      <div className="organizer-recurrence-title-block"><div className="organizer-recurrence-heading-line"><h4>Recurrencias del calendario</h4><button type="button" className="organizer-info-button" aria-label="Información sobre reglas recurrentes" aria-expanded={showHelp} onClick={() => setShowHelp(value => !value)}>i</button></div>{showHelp && <p className="organizer-recurrence-help">Estas reglas solo preparan compromisos en el Calendario hasta seis meses por adelantado. No crean movimientos ni alteran saldos. Para sueldos, alquileres, débitos y otros ingresos o gastos que deban cargarse en Movimientos, usá el Centro financiero compartido de arriba.</p>}</div>
      <div className="organizer-calendar-actions">
        <button type="button" className="organizer-secondary-button" disabled={generating || !rules.some(rule => rule.is_active)} onClick={() => void generateUpcoming()}>{generating ? "Generando…" : "Generar próximos 6 meses"}</button>
        <button type="button" className="organizer-primary-button" onClick={() => setShowForm(value => !value)}>{showForm ? "Cerrar" : "Nueva regla"}</button>
      </div>
    </div>
    {showForm && <form className="organizer-calendar-form" onSubmit={createRule}>
      <div className="organizer-calendar-form-heading"><strong>Crear recurrencia de calendario</strong><span>Solo prepara compromisos futuros. No genera movimientos ni modifica saldos.</span></div>
      <label>Descripción<input required maxLength={120} value={form.title} onChange={event => setForm(current => ({ ...current, title: event.target.value }))} placeholder="Ej. Alquiler, sueldo, suscripción o cobro de cliente" /></label>
      <div className="organizer-form-grid">
        <label>Tipo<select value={form.event_type} onChange={event => setForm(current => ({ ...current, event_type: event.target.value as "expense" | "income", category: event.target.value === "income" ? "Clientes" : "General" }))}><option value="expense">Gasto / pago</option><option value="income">Ingreso / cobro</option></select></label>
        <label>Importe<input type="number" min="0.01" step="0.01" required value={form.amount} onChange={event => setForm(current => ({ ...current, amount: event.target.value }))} placeholder="0,00" /></label>
        <label>Moneda<select value={form.currency} onChange={event => setForm(current => ({ ...current, currency: event.target.value }))}>{currencies.map(currency => <option key={currency}>{currency}</option>)}</select></label>
        <label>Categoría<select value={form.category} onChange={event => setForm(current => ({ ...current, category: event.target.value }))}>{categories.map(category => <option key={category}>{category}</option>)}</select></label>
        <label>Frecuencia<select value={form.frequency} onChange={event => setForm(current => ({ ...current, frequency: event.target.value as Frequency }))}>{Object.entries(frequencyLabel).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        <label>Fecha de inicio<input type="date" required value={form.start_date} onChange={event => setForm(current => ({ ...current, start_date: event.target.value }))} /></label>
        <label>Finalización (opcional)<input type="date" min={form.start_date} value={form.end_date} onChange={event => setForm(current => ({ ...current, end_date: event.target.value }))} /></label>
      </div>
      <label>Notas (opcional)<textarea rows={2} maxLength={500} value={form.notes} onChange={event => setForm(current => ({ ...current, notes: event.target.value }))} /></label>
      <div className="organizer-calendar-form-footer"><button type="button" className="organizer-secondary-button" onClick={() => setShowForm(false)}>Cancelar</button><button type="submit" className="organizer-primary-button" disabled={saving}>{saving ? "Guardando…" : "Guardar regla"}</button></div>
    </form>}
    {error && <p className="organizer-message organizer-error" role="alert">{error}</p>}
    {notice && <p className="organizer-message organizer-success" role="status">{notice}</p>}
    {loading ? <div className="organizer-state">Cargando reglas…</div> : rules.length ? <div className="organizer-recurrence-list">
      {rules.map(rule => <article className={"organizer-recurrence-card" + (!rule.is_active ? " paused" : "")} key={rule.id}>
        <div className="organizer-recurrence-main">
          <div className="organizer-recurrence-top"><strong>{rule.title}</strong><strong className="organizer-recurrence-amount">{money(Number(rule.amount), rule.currency)}</strong></div>
          <div className="organizer-recurrence-badges"><span className={"organizer-recurrence-type " + rule.event_type}>{rule.event_type === "income" ? "Ingreso" : "Gasto"}</span><span className="organizer-recurrence-frequency">{frequencyLabel[rule.frequency]}</span><span className="organizer-recurrence-category">{rule.category}</span><span className={"organizer-recurrence-status " + (rule.is_active ? "active" : "paused")}>{rule.is_active ? "Activa" : "Pausada"}</span></div>
          <small className="organizer-recurrence-next">Próxima fecha: {parseDate(rule.next_due_date).toLocaleDateString("es-AR")}</small>
        </div>
        <div className="organizer-recurrence-actions"><button type="button" className="organizer-text-button" onClick={() => void toggleActive(rule)}>{rule.is_active ? "Pausar" : "Reactivar"}</button><button type="button" className="organizer-delete-event" onClick={() => void removeRule(rule)}>Eliminar regla</button></div>
      </article>)}
    </div> : <div className="organizer-empty">Todavía no configuraste recurrencias exclusivas del Calendario. Para generar movimientos automáticos, usá el Centro financiero compartido de arriba.</div>}
    </div>
  </>;
}
