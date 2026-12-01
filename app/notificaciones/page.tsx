"use client";

import { useCallback, useEffect, useState } from "react";
import AuthGuard from "../../components/auth-guard";
import OnboardingGate from "../../components/onboarding-gate";
import MobileMenu from "../../components/mobile-menu";
import { supabase } from "../../lib/supabase";

type Notification = { id: string; title: string; body: string; severity: string; status: string; source_module: string | null; created_at: string };

function NotificationsContent() {
  const [items, setItems] = useState<Notification[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState("all");
  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new Error("Tu sesión no está disponible.");
      const response = await fetch("/api/finance/notifications", { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "No pude cargar las notificaciones.");
      setItems(payload.notifications ?? []);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "No pude cargar las notificaciones."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  async function update(id: string, status: string) {
    try {
      const { data } = await supabase.auth.getSession();
      const response = await fetch("/api/finance/notifications", { method: "PATCH", headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session?.access_token ?? ""}` }, body: JSON.stringify({ id, status }) });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "No pude actualizar la notificación.");
      setItems(current => current.map(item => item.id === id ? { ...item, status } : item));
    } catch (cause) { setError(cause instanceof Error ? cause.message : "No pude actualizar la notificación."); }
  }
  const visible = filter === "all" ? items : items.filter(item => item.status === filter);
  const unread = items.filter(item => item.status === "unread").length;
  return <div style={{ maxWidth: 920, margin: "0 auto", padding: "28px 20px", color: "var(--foreground, #f5f3ef)" }}>
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
      <div><p style={{ color: "#b7a477", letterSpacing: 2, fontSize: 11 }}>FINANCE.TRACK</p><h1 style={{ margin: "6px 0" }}>Notificaciones</h1><p style={{ color: "#9b9ba3" }}>{unread} sin leer</p></div>
      <button onClick={() => void load()} style={buttonStyle}>Actualizar</button>
    </div>
    <div style={{ display: "flex", gap: 8, margin: "22px 0", flexWrap: "wrap" }}>
      {["all", "unread", "read", "archived"].map(value => <button key={value} onClick={() => setFilter(value)} style={{ ...buttonStyle, borderColor: filter === value ? "#b7a477" : "#333" }}>{({ all: "Todas", unread: "Sin leer", read: "Leídas", archived: "Archivadas" } as Record<string,string>)[value]}</button>)}
    </div>
    {error && <p role="alert" style={{ color: "#e6a2a2" }}>{error}</p>}
    {loading ? <p style={{ color: "#9b9ba3" }}>Cargando…</p> : visible.length === 0 ? <div style={panelStyle}><h3>No hay notificaciones</h3><p style={{ color: "#9b9ba3" }}>Las alertas que se generen para tu cuenta aparecerán acá.</p></div> : visible.map(item => <article key={item.id} style={{ ...panelStyle, marginBottom: 10, borderColor: item.status === "unread" ? "#79663e" : "#303038" }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}><strong>{item.title}</strong><small style={{ color: "#9b9ba3" }}>{new Date(item.created_at).toLocaleString("es-AR")}</small></div>
      <p style={{ color: "#c5c3c8", lineHeight: 1.5 }}>{item.body}</p>
      <small style={{ color: "#b7a477" }}>{item.source_module ?? "FINANCE.TRACK"} · {item.severity}</small>
      <div style={{ marginTop: 14, display: "flex", gap: 8 }}>
        {item.status !== "read" && <button style={buttonStyle} onClick={() => void update(item.id, "read")}>Marcar leída</button>}
        {item.status !== "archived" && <button style={buttonStyle} onClick={() => void update(item.id, "archived")}>Archivar</button>}
      </div>
    </article>)}
  </div>;
}
const buttonStyle = { background: "#17171c", color: "#eee", border: "1px solid #383840", borderRadius: 9, padding: "9px 13px", cursor: "pointer" as const };
const panelStyle = { background: "#111115", border: "1px solid #303038", borderRadius: 14, padding: 18 };
export default function NotificationsPage() { return <AuthGuard><OnboardingGate><div className="dashboard"><MobileMenu /><main className="main-content"><NotificationsContent /></main></div></OnboardingGate></AuthGuard>; }
