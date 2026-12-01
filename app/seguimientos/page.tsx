"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import AuthGuard from "../../components/auth-guard";
import OnboardingGate from "../../components/onboarding-gate";
import MobileMenu from "../../components/mobile-menu";
import { supabase } from "../../lib/supabase";

type Followup = { id: string; title: string; description: string; followup_type: string; status: string; priority: string; due_at: string | null; created_at: string };
const buttonStyle = { background: "#17171c", color: "#eee", border: "1px solid #383840", borderRadius: 9, padding: "9px 13px", cursor: "pointer" as const };
const panelStyle = { background: "#111115", border: "1px solid #303038", borderRadius: 14, padding: 18, marginBottom: 10 };

function FollowupsContent() {
  const [items, setItems] = useState<Followup[]>([]);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [dueAt, setDueAt] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const { data } = await supabase.auth.getSession();
      const response = await fetch("/api/finance/followups", { headers: { Authorization: `Bearer ${data.session?.access_token ?? ""}` }, cache: "no-store" });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "No pude cargar los seguimientos.");
      setItems(payload.followups ?? []);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "No pude cargar los seguimientos."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  async function create(event: FormEvent) {
    event.preventDefault(); setError("");
    try {
      const { data } = await supabase.auth.getSession();
      const response = await fetch("/api/finance/followups", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session?.access_token ?? ""}` }, body: JSON.stringify({ title, description, followupType: "user_followup", sourceModule: "VERA", dueAt: dueAt ? new Date(dueAt).toISOString() : null }) });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "No pude guardar el seguimiento.");
      setItems(current => [payload.followup, ...current]); setTitle(""); setDescription(""); setDueAt("");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "No pude guardar el seguimiento."); }
  }
  async function setStatus(id: string, status: string) {
    try {
      const { data } = await supabase.auth.getSession();
      const response = await fetch("/api/finance/followups", { method: "PATCH", headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session?.access_token ?? ""}` }, body: JSON.stringify({ id, status }) });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "No pude actualizar el seguimiento.");
      setItems(current => current.map(item => item.id === id ? { ...item, status } : item));
    } catch (cause) { setError(cause instanceof Error ? cause.message : "No pude actualizar el seguimiento."); }
  }
  return <div style={{ maxWidth: 920, margin: "0 auto", padding: "28px 20px", color: "var(--foreground, #f5f3ef)" }}>
    <p style={{ color: "#b7a477", letterSpacing: 2, fontSize: 11 }}>VERA · COPILOTO</p><h1 style={{ margin: "6px 0" }}>Seguimientos</h1>
    <p style={{ color: "#9b9ba3" }}>Objetivos, compromisos y tareas que decidiste mantener bajo seguimiento. VERA no modifica tus cuentas ni toma decisiones financieras por su cuenta.</p>
    <form onSubmit={create} style={{ ...panelStyle, display: "grid", gap: 10 }}>
      <h3 style={{ margin: 0 }}>Nuevo seguimiento</h3>
      <input required maxLength={120} value={title} onChange={event => setTitle(event.target.value)} placeholder="Qué querés seguir" style={fieldStyle} />
      <textarea maxLength={1000} value={description} onChange={event => setDescription(event.target.value)} placeholder="Detalle (opcional)" rows={3} style={fieldStyle} />
      <label style={{ color: "#aaa" }}>Fecha objetivo (opcional)<input type="date" value={dueAt} onChange={event => setDueAt(event.target.value)} style={fieldStyle} /></label>
      <button type="submit" style={{ ...buttonStyle, borderColor: "#8c774a", justifySelf: "start" }}>Guardar seguimiento</button>
    </form>
    {error && <p role="alert" style={{ color: "#e6a2a2" }}>{error}</p>}
    {loading ? <p style={{ color: "#9b9ba3" }}>Cargando…</p> : items.length === 0 ? <div style={panelStyle}><strong>Todavía no hay seguimientos.</strong><p style={{ color: "#9b9ba3" }}>Podés crear uno y conservar su progreso entre sesiones.</p></div> : items.map(item => <article key={item.id} style={panelStyle}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}><strong>{item.title}</strong><small style={{ color: "#b7a477" }}>{item.priority} · {item.status}</small></div>
      {item.description && <p style={{ color: "#c5c3c8" }}>{item.description}</p>}
      {item.due_at && <small style={{ color: "#9b9ba3" }}>Fecha objetivo: {new Date(item.due_at).toLocaleDateString("es-AR")}</small>}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12 }}>
        {item.status !== "in_progress" && item.status !== "completed" && <button style={buttonStyle} onClick={() => void setStatus(item.id, "in_progress")}>En curso</button>}
        {item.status !== "completed" && <button style={buttonStyle} onClick={() => void setStatus(item.id, "completed")}>Completar</button>}
        {item.status !== "dismissed" && <button style={buttonStyle} onClick={() => void setStatus(item.id, "dismissed")}>Descartar</button>}
      </div>
    </article>)}
  </div>;
}
const fieldStyle = { width: "100%", boxSizing: "border-box" as const, background: "#09090c", color: "#eee", border: "1px solid #383840", borderRadius: 9, padding: "11px 12px" };
export default function FollowupsPage() { return <AuthGuard><OnboardingGate><div className="dashboard"><MobileMenu /><main className="main-content"><FollowupsContent /></main></div></OnboardingGate></AuthGuard>; }
