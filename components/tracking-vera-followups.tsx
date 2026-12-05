"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase } from "../lib/supabase";

type Followup = {
  id: string;
  followup_type: string;
  title: string;
  description: string;
  source_module: string | null;
  status: "pending" | "in_progress" | "completed" | "snoozed" | "dismissed";
  priority: "low" | "normal" | "high";
  due_at: string | null;
  next_check_at: string | null;
  created_at: string;
};

const panel = { background: "#111115", border: "1px solid #303038", borderRadius: 16, padding: 18 };
const button = { background: "#17171c", color: "#eee", border: "1px solid #383840", borderRadius: 9, padding: "8px 11px", cursor: "pointer" as const };
const muted = { color: "#9b9ba3" };
const gold = "#c5ad78";

const statusLabels: Record<Followup["status"], string> = {
  pending: "Pendiente", in_progress: "En curso", completed: "Completado",
  snoozed: "En pausa", dismissed: "Descartado",
};
const priorityLabels: Record<Followup["priority"], string> = { low: "Baja", normal: "Normal", high: "Alta" };

function dateLabel(value: string | null) {
  if (!value) return "Sin fecha definida";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Fecha no disponible" : date.toLocaleString("es-AR", { dateStyle: "medium", timeStyle: "short" });
}

export default function TrackingVeraFollowups() {
  const [items, setItems] = useState<Followup[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new Error("Tu sesión no está disponible.");
      const response = await fetch("/api/finance/followups", {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "No pudimos cargar los seguimientos de VERA.");
      setItems((payload.followups ?? []) as Followup[]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No pudimos cargar los seguimientos de VERA.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function updateStatus(item: Followup, status: Followup["status"]) {
    setBusyId(item.id);
    setError("");
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new Error("Tu sesión no está disponible.");
      const response = await fetch("/api/finance/followups", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ id: item.id, status }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "No pudimos actualizar el seguimiento.");
      setItems(current => current.map(row => row.id === item.id ? { ...row, status } : row));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No pudimos actualizar el seguimiento.");
    } finally {
      setBusyId(null);
    }
  }

  const active = items.filter(item => !["completed", "dismissed"].includes(item.status));
  const finished = items.filter(item => ["completed", "dismissed"].includes(item.status));

  return <section style={{ display: "grid", gap: 12 }}>
    <section style={panel}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
        <div>
          <p style={{ color: gold, letterSpacing: 1.5, fontSize: 10, margin: "0 0 6px" }}>VERA · CONTINUIDAD INTELIGENTE</p>
          <h2 style={{ fontSize: 19, margin: 0 }}>Seguimientos de VERA</h2>
          <p style={{ ...muted, margin: "7px 0 0", lineHeight: 1.5 }}>Recordatorios y revisiones que VERA dejó asociados a tus planes o conversaciones. Se administran por separado de las tareas del Organizador y de las notificaciones.</p>
        </div>
        <button style={button} onClick={() => void load()} disabled={loading}>Actualizar</button>
      </div>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 16 }}>
        <div style={{ ...panel, padding: 12, flex: "1 1 120px" }}><small style={muted}>Activos</small><strong style={{ display: "block", fontSize: 23, marginTop: 4 }}>{active.length}</strong></div>
        <div style={{ ...panel, padding: 12, flex: "1 1 120px" }}><small style={muted}>Cerrados</small><strong style={{ display: "block", fontSize: 23, marginTop: 4 }}>{finished.length}</strong></div>
        <div style={{ ...panel, padding: 12, flex: "1 1 120px" }}><small style={muted}>Total</small><strong style={{ display: "block", fontSize: 23, marginTop: 4 }}>{items.length}</strong></div>
      </div>
    </section>

    {error && <p role="alert" style={{ color: "#e6a2a2", margin: 0 }}>{error}</p>}
    {loading ? <section style={panel}><p style={muted}>Cargando seguimientos de VERA…</p></section> : items.length === 0 ? (
      <section style={panel}><h3 style={{ marginTop: 0, fontSize: 16 }}>Todavía no hay seguimientos de VERA</h3><p style={{ ...muted, marginBottom: 0, lineHeight: 1.5 }}>Cuando VERA genere un seguimiento persistente, va a aparecer acá. No se crean tareas ni recordatorios automáticamente desde esta pantalla.</p></section>
    ) : <>
      <section style={panel}>
        <h3 style={{ fontSize: 16, margin: "0 0 10px" }}>En seguimiento</h3>
        {active.length === 0 ? <p style={muted}>No tenés seguimientos activos.</p> : active.map(item => <article key={item.id} style={{ borderTop: "1px solid #303038", padding: "14px 0" }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "flex-start", flexWrap: "wrap" }}>
            <div style={{ minWidth: 0, flex: "1 1 220px" }}>
              <strong>{item.title}</strong>
              {item.description && <p style={{ color: "#c5c3c8", lineHeight: 1.5, margin: "6px 0" }}>{item.description}</p>}
              <div style={{ ...muted, fontSize: 12, display: "flex", gap: 8, flexWrap: "wrap" }}>
                <span>{statusLabels[item.status]}</span><span>Prioridad {priorityLabels[item.priority]}</span><span>{item.source_module || "VERA"}</span>
              </div>
              <small style={{ ...muted, display: "block", marginTop: 7 }}>Próxima revisión: {dateLabel(item.next_check_at || item.due_at)}</small>
            </div>
            <div style={{ display: "flex", gap: 7, flexWrap: "wrap" }}>
              {(item.status === "pending" || item.status === "snoozed") && <button style={button} disabled={busyId === item.id} onClick={() => void updateStatus(item, "in_progress")}>{item.status === "snoozed" ? "Retomar" : "Iniciar"}</button>}
              <button style={{ ...button, borderColor: gold, color: gold }} disabled={busyId === item.id} onClick={() => void updateStatus(item, "completed")}>Completar</button>
              {item.status !== "snoozed" && <button style={button} disabled={busyId === item.id} onClick={() => void updateStatus(item, "snoozed")}>Pausar</button>}
              <button style={button} disabled={busyId === item.id} onClick={() => void updateStatus(item, "dismissed")}>Descartar</button>
            </div>
          </div>
        </article>)}
      </section>
      {finished.length > 0 && <section style={panel}>
        <h3 style={{ fontSize: 16, margin: "0 0 10px" }}>Historial</h3>
        {finished.map(item => <div key={item.id} style={{ borderTop: "1px solid #303038", padding: "12px 0", display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
          <span>{item.title}</span><span style={muted}>{statusLabels[item.status]}</span>
        </div>)}
      </section>}
    </>}
  </section>;
}
