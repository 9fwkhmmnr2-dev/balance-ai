"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { supabase } from "../lib/supabase";

type Frequency = "weekly" | "biweekly" | "monthly" | "yearly";
type Rule = {
  id: string; title: string; event_type: "income" | "expense"; amount: number; currency: string;
  category: string; frequency: Frequency; start_date: string; next_due_date: string;
  end_date: string | null; source_type: string; source_id: string | null; notes: string | null; is_active: boolean; account_id: string | null;
};
type SetupStatus = "pending" | "configured" | "none";
type Draft = { title: string; event_type: "income" | "expense"; amount: string; currency: string; category: string; frequency: Frequency; start_date: string; end_date: string; notes: string; account_id: string };
const today = () => new Date().toLocaleDateString("en-CA");
const blank: Draft = { title: "", event_type: "expense", amount: "", currency: "ARS", category: "General", frequency: "monthly", start_date: today(), end_date: "", notes: "", account_id: "" };
const field: React.CSSProperties = { width: "100%", minHeight: 42, boxSizing: "border-box", background: "#0b0b0f", border: "1px solid #383840", borderRadius: 9, color: "#f1eee8", padding: "9px 11px" };
const button: React.CSSProperties = { background: "#17171c", border: "1px solid #383840", borderRadius: 9, color: "#eee", padding: "9px 12px", cursor: "pointer" };

function money(amount: number, currency: string) {
  try { return new Intl.NumberFormat("es-AR", { style: "currency", currency, maximumFractionDigits: 2 }).format(amount); }
  catch { return amount.toLocaleString("es-AR") + " " + currency; }
}
function frequencyLabel(value: Frequency) {
  return ({ weekly: "Semanal", biweekly: "Quincenal", monthly: "Mensual", yearly: "Anual" })[value];
}

export default function RecurringRulesPanel({ compact = false, onComplete }: { compact?: boolean; onComplete?: () => void }) {
  const [rules, setRules] = useState<Rule[]>([]);
  const [accounts, setAccounts] = useState<{ id: string; name: string; currency: string }[]>([]);
  const [status, setStatus] = useState<SetupStatus>("pending");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [importing, setImporting] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [draft, setDraft] = useState<Draft>(blank);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true); setError("");
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) { setError("Tu sesión no está disponible."); setLoading(false); return; }
    const [rulesResult, settingsResult, accountsResult] = await Promise.all([
      supabase.from("finance_recurring_rules").select("*").eq("user_id", auth.user.id).order("is_active", { ascending: false }).order("next_due_date", { ascending: true }),
      supabase.from("finance_recurring_rule_settings").select("setup_status").eq("user_id", auth.user.id).maybeSingle(),
      supabase.from("financial_accounts").select("id,name,currency").eq("user_id", auth.user.id).eq("is_archived", false).order("created_at", { ascending: true }),
    ]);
    if (rulesResult.error) setError("No pudimos cargar las reglas recurrentes. " + rulesResult.error.message);
    else setRules((rulesResult.data ?? []) as Rule[]);
    if (accountsResult.error) setError("No pudimos cargar tus cuentas. " + accountsResult.error.message);
    else setAccounts(accountsResult.data ?? []);
    setStatus((settingsResult.data?.setup_status ?? "pending") as SetupStatus);
    setLoading(false);
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function saveStatus(next: SetupStatus) {
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) throw new Error("Tu sesión no está disponible.");
    const { error } = await supabase.from("finance_recurring_rule_settings").upsert({
      user_id: auth.user.id, setup_status: next, updated_at: new Date().toISOString(),
    }, { onConflict: "user_id" });
    if (error) throw error;
    setStatus(next);
  }

  async function importExisting() {
    setImporting(true); setError(""); setNotice("");
    try {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) throw new Error("Tu sesión no está disponible.");
      const userId = auth.user.id;
      const [{ data: profile, error: profileError }, { data: commitments, error: commitmentsError }, { data: existing, error: existingError }] = await Promise.all([
        supabase.from("financial_profiles").select("typical_income,currency,pay_frequency,next_pay_date").eq("user_id", userId).maybeSingle(),
        supabase.from("financial_commitments").select("id,name,category,amount,currency,frequency,due_date,is_active").eq("user_id", userId).eq("is_active", true),
        supabase.from("finance_recurring_rules").select("source_type,source_id").eq("user_id", userId),
      ]);
      if (profileError) throw profileError;
      if (commitmentsError) throw commitmentsError;
      if (existingError) throw existingError;
      const seen = new Set((existing ?? []).map(x => x.source_type + ":" + x.source_id));
      const rows: Record<string, unknown>[] = [];
      const incomeFrequency: Record<string, Frequency | undefined> = { weekly: "weekly", biweekly: "biweekly", monthly: "monthly" };
      const profileFrequency = profile?.pay_frequency ? incomeFrequency[profile.pay_frequency] : undefined;
      if (profile?.typical_income && Number(profile.typical_income) > 0 && profileFrequency && !seen.has("profile_income:" + userId)) {
        rows.push({
          user_id: userId, title: "Ingreso habitual del perfil", event_type: "income", amount: Number(profile.typical_income),
          currency: profile.currency || "ARS", category: "Ingresos", frequency: profileFrequency,
          start_date: profile.next_pay_date || today(), next_due_date: profile.next_pay_date || today(),
          source_type: "profile_income", source_id: userId,
        });
      }
      for (const item of commitments ?? []) {
        const freq = item.frequency as Frequency;
        if (!["weekly", "monthly", "yearly"].includes(freq) || seen.has("financial_commitment:" + item.id)) continue;
        rows.push({
          user_id: userId, title: item.name, event_type: "expense", amount: Number(item.amount), currency: item.currency,
          category: item.category || "General", frequency: freq, start_date: item.due_date || today(),
          next_due_date: item.due_date || today(), source_type: "financial_commitment", source_id: item.id,
        });
      }
      if (rows.length) {
        const { error: insertError } = await supabase.from("finance_recurring_rules").insert(rows);
        if (insertError) throw insertError;
      }
      await saveStatus(rows.length || rules.length ? "configured" : "none");
      setNotice(rows.length ? rows.length + " regla(s) importada(s) desde tu perfil y compromisos. Revisalas antes de usarlas en otros módulos." : "No encontramos nuevos ingresos o gastos periódicos para importar.");
      await load();
      window.dispatchEvent(new Event("finance:recurring-rules-updated"));
    } catch (cause) { setError(cause instanceof Error ? cause.message : "No pudimos importar tus datos."); }
    finally { setImporting(false); }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setSaving(true); setError(""); setNotice("");
    const amount = Number(draft.amount.replace(",", "."));
    if (!draft.title.trim() || !Number.isFinite(amount) || amount <= 0) { setError("Completá un nombre y un importe válido mayor que cero."); setSaving(false); return; }
    if (draft.end_date && draft.end_date < draft.start_date) { setError("La fecha final no puede ser anterior al inicio."); setSaving(false); return; }
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) { setError("Tu sesión no está disponible."); setSaving(false); return; }
    const payload = {
      title: draft.title.trim(), event_type: draft.event_type, amount, currency: draft.currency.toUpperCase(),
      category: draft.category.trim() || "General", frequency: draft.frequency, start_date: draft.start_date,
      ...(editing ? {} : { next_due_date: draft.start_date }), end_date: draft.end_date || null, notes: draft.notes.trim() || null,
      account_id: draft.account_id || null, source_type: "manual", source_id: null, updated_at: new Date().toISOString(),
    };
    const result = editing
      ? await supabase.from("finance_recurring_rules").update(payload).eq("id", editing).eq("user_id", auth.user.id)
      : await supabase.from("finance_recurring_rules").insert({ ...payload, user_id: auth.user.id });
    if (result.error) setError("No pudimos guardar la regla. " + result.error.message);
    else {
      await saveStatus("configured");
      setNotice(editing ? "Regla actualizada." : "Regla recurrente agregada.");
      setEditing(null); setShowForm(false); setDraft(blank); await load();
      window.dispatchEvent(new Event("finance:recurring-rules-updated"));
    }
    setSaving(false);
  }

  function startEdit(rule: Rule) {
    setEditing(rule.id); setShowForm(true);
    setDraft({ title: rule.title, event_type: rule.event_type, amount: String(rule.amount), currency: rule.currency, category: rule.category, frequency: rule.frequency, start_date: rule.start_date, end_date: rule.end_date ?? "", notes: rule.notes ?? "", account_id: rule.account_id ?? "" });
  }

  async function toggleActive(rule: Rule) {
    setError(""); setNotice("");
    const { error } = await supabase.from("finance_recurring_rules").update({ is_active: !rule.is_active, updated_at: new Date().toISOString() }).eq("id", rule.id);
    if (error) setError("No pudimos cambiar el estado de la regla. " + error.message);
    else { setNotice(rule.is_active ? "Regla pausada." : "Regla reactivada."); await load(); window.dispatchEvent(new Event("finance:recurring-rules-updated")); }
  }

  async function remove(rule: Rule) {
    if (!window.confirm("¿Eliminar la regla “" + rule.title + "”? Los movimientos ya registrados no se modificarán.")) return;
    const { error } = await supabase.from("finance_recurring_rules").delete().eq("id", rule.id);
    if (error) setError("No pudimos eliminar la regla. " + error.message);
    else { setNotice("Regla eliminada."); await load(); window.dispatchEvent(new Event("finance:recurring-rules-updated")); }
  }

  async function markNone() {
    setSaving(true); setError(""); setNotice("");
    try { await saveStatus("none"); setNotice("Guardamos que actualmente no tenés reglas recurrentes."); window.dispatchEvent(new Event("finance:recurring-rules-updated")); onComplete?.(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "No pudimos guardar la configuración."); }
    finally { setSaving(false); }
  }

  return <section style={{ display: "grid", gap: 14, background: compact ? "transparent" : "#111115", border: compact ? 0 : "1px solid #303038", borderRadius: 16, padding: compact ? 0 : 18 }}>
    <div><p style={{ color: "#c5ad78", fontSize: 10, letterSpacing: 1.6, margin: 0 }}>CENTRO FINANCIERO COMPARTIDO</p><h2 style={{ margin: "6px 0", fontSize: 18 }}>Reglas recurrentes</h2><p style={{ color: "#9b9ba3", fontSize: 13, margin: 0 }}>Ingresos y gastos que se repiten. Al llegar su fecha se generan en Movimientos automáticamente. Podés anular cada movimiento y pausar la regla cuando quieras.</p></div>
    {status === "none" && <p style={{ color: "#aaa7b0", fontSize: 13, margin: 0 }}>Configuraste que no tenés reglas recurrentes. Podés agregar una cuando quieras.</p>}
    {notice && <p role="status" style={{ color: "#9cc9a5", fontSize: 13 }}>{notice}</p>}
    {error && <p role="alert" style={{ color: "#e6a2a2", fontSize: 13 }}>{error}</p>}
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
      <button type="button" style={{ ...button, borderColor: "#8d7547", color: "#e0ca98" }} onClick={() => void importExisting()} disabled={importing || loading}>{importing ? "Cargando datos…" : "Cargar datos del perfil automáticamente"}</button>
      <button type="button" style={button} onClick={() => { setEditing(null); setDraft(blank); setShowForm(value => !value); }}>{showForm ? "Cerrar formulario" : "Agregar regla"}</button>
      {status !== "none" && rules.length === 0 && <button type="button" style={button} onClick={() => void markNone()} disabled={saving}>No tengo reglas recurrentes</button>}
    </div>
    {showForm && <form onSubmit={submit} style={{ display: "grid", gap: 10, padding: 14, background: "#0b0b0f", border: "1px solid #303038", borderRadius: 12 }}>
      <label style={{ color: "#aaa7b0", fontSize: 12 }}>Nombre<input required maxLength={120} value={draft.title} onChange={e => setDraft(x => ({ ...x, title: e.target.value }))} style={field} placeholder="Ej. Sueldo, alquiler, internet" /></label>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(140px,1fr))", gap: 10 }}>
        <label style={{ color: "#aaa7b0", fontSize: 12 }}>Tipo<select value={draft.event_type} onChange={e => setDraft(x => ({ ...x, event_type: e.target.value as Draft["event_type"] }))} style={field}><option value="income">Ingreso</option><option value="expense">Gasto</option></select></label>
        <label style={{ color: "#aaa7b0", fontSize: 12 }}>Importe<input required inputMode="decimal" value={draft.amount} onChange={e => setDraft(x => ({ ...x, amount: e.target.value }))} style={field} placeholder="0,00" /></label>
        <label style={{ color: "#aaa7b0", fontSize: 12 }}>Moneda<input required maxLength={8} value={draft.currency} onChange={e => setDraft(x => ({ ...x, currency: e.target.value, account_id: "" }))} style={field} /></label>
        <label style={{ color: "#aaa7b0", fontSize: 12 }}>Frecuencia<select value={draft.frequency} onChange={e => setDraft(x => ({ ...x, frequency: e.target.value as Frequency }))} style={field}><option value="weekly">Semanal</option><option value="biweekly">Quincenal</option><option value="monthly">Mensual</option><option value="yearly">Anual</option></select></label>
        <label style={{ color: "#aaa7b0", fontSize: 12 }}>Categoría<input value={draft.category} onChange={e => setDraft(x => ({ ...x, category: e.target.value }))} style={field} /></label>
        <label style={{ color: "#aaa7b0", fontSize: 12 }}>Cuenta (opcional)<select value={draft.account_id} onChange={e => setDraft(x => ({ ...x, account_id: e.target.value }))} style={field}><option value="">Sin cuenta asociada</option>{accounts.filter(account => account.currency === draft.currency.toUpperCase()).map(account => <option key={account.id} value={account.id}>{account.name} · {account.currency}</option>)}</select></label>
        <label style={{ color: "#aaa7b0", fontSize: 12 }}>Fecha de inicio<input type="date" required value={draft.start_date} onChange={e => setDraft(x => ({ ...x, start_date: e.target.value }))} style={field} /></label>
        <label style={{ color: "#aaa7b0", fontSize: 12 }}>Fecha de finalización (opcional)<input type="date" value={draft.end_date} onChange={e => setDraft(x => ({ ...x, end_date: e.target.value }))} style={field} /></label>
      </div>
      <label style={{ color: "#aaa7b0", fontSize: 12 }}>Notas<textarea value={draft.notes} onChange={e => setDraft(x => ({ ...x, notes: e.target.value }))} style={{ ...field, minHeight: 70 }} /></label>
      <div style={{ display: "flex", gap: 8 }}><button type="submit" disabled={saving} style={{ ...button, borderColor: "#8d7547", color: "#e0ca98" }}>{saving ? "Guardando…" : editing ? "Guardar cambios" : "Guardar regla"}</button><button type="button" style={button} onClick={() => { setEditing(null); setShowForm(false); setDraft(blank); }}>Cancelar</button></div>
    </form>}
    {loading ? <p style={{ color: "#9b9ba3" }}>Cargando reglas…</p> : rules.length === 0 ? <p style={{ color: "#9b9ba3", fontSize: 13 }}>Todavía no hay reglas guardadas. Podés importar los datos existentes o crear la primera.</p> : <div style={{ display: "grid", gap: 9 }}>
      {rules.map(rule => <article key={rule.id} style={{ border: "1px solid #303038", borderRadius: 11, padding: 12, opacity: rule.is_active ? 1 : .62 }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}><div><strong>{rule.title}</strong><p style={{ color: "#9b9ba3", fontSize: 12, margin: "4px 0" }}>{rule.event_type === "income" ? "Ingreso" : "Gasto"} · {frequencyLabel(rule.frequency)} · {rule.category} · {rule.source_type === "manual" ? "Cargada manualmente" : "Importada desde el perfil"}{rule.account_id ? " · " + (accounts.find(account => account.id === rule.account_id)?.name ?? "Cuenta asociada") : ""}</p></div><strong style={{ color: rule.event_type === "income" ? "#9cc9a5" : "#d99a9a" }}>{money(Number(rule.amount), rule.currency)}</strong></div>
        <div style={{ display: "flex", gap: 7, flexWrap: "wrap", marginTop: 9 }}><button type="button" style={button} onClick={() => startEdit(rule)}>Editar</button><button type="button" style={button} onClick={() => void toggleActive(rule)}>{rule.is_active ? "Pausar" : "Reactivar"}</button><button type="button" style={{ ...button, color: "#d99a9a" }} onClick={() => void remove(rule)}>Eliminar</button></div>
      </article>)}
    </div>}
    {onComplete && <button type="button" onClick={onComplete} disabled={saving || status === "pending"} style={{ ...button, borderColor: "#8d7547", color: "#e0ca98", justifySelf: "end" }}>Continuar</button>}
  </section>;
}
