"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

type Notification = { id: string; title: string; body: string; severity: string; status: string; source_module: string | null; created_at: string };
type Preferences = { in_app_enabled: boolean; module_preferences: Record<string, boolean> };

const panel = { background: "#111115", border: "1px solid #303038", borderRadius: 16, padding: 18 };
const button = { background: "#17171c", color: "#eee", border: "1px solid #383840", borderRadius: 9, padding: "9px 13px", cursor: "pointer" as const };
const muted = { color: "#9b9ba3" };
const gold = "#c5ad78";
const defaults: Record<string, boolean> = { objectives: true, accounts: true, movements: true, savings: true, operations: true, organizer: true, algorithm: true, system: true };

function moduleKey(source: string | null) {
  const value = (source ?? "system").toLocaleLowerCase();
  if (value.includes("goal") || value.includes("objet")) return "objectives";
  if (value.includes("account") || value.includes("cuenta")) return "accounts";
  if (value.includes("movement") || value.includes("movim")) return "movements";
  if (value.includes("saving") || value.includes("ahorro")) return "savings";
  if (value.includes("operation") || value.includes("operac")) return "operations";
  if (value.includes("organizer") || value.includes("organiz")) return "organizer";
  if (value.includes("algorithm") || value.includes("algorit")) return "algorithm";
  return "system";
}

export default function NotificationsCenter() {
  const [items, setItems] = useState<Notification[]>([]);
  const [preferences, setPreferences] = useState<Preferences>({ in_app_enabled: true, module_preferences: defaults });
  const [filter, setFilter] = useState("all");
  const [moduleFilter, setModuleFilter] = useState("all");
  const [isPlus, setIsPlus] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) throw new Error("Tu sesión no está disponible.");
      const [notificationResult, sessionResult] = await Promise.all([
        supabase.from("finance_notifications").select("id,title,body,severity,status,source_module,created_at").eq("user_id", auth.user.id).order("created_at", { ascending: false }).limit(100),
        supabase.auth.getSession()
      ]);
      if (notificationResult.error && !["42P01", "PGRST205"].includes(notificationResult.error.code || "")) throw notificationResult.error;
      setItems((notificationResult.data ?? []) as Notification[]);
      const token = sessionResult.data.session?.access_token;
      if (token) {
        const [preferenceResponse, entitlementResponse] = await Promise.all([
          fetch("/api/finance/notification-preferences", { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" }),
          fetch("/api/vera/entitlement", { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" })
        ]);
        if (preferenceResponse.ok) {
          const payload = await preferenceResponse.json() as { preferences?: Preferences };
          if (payload.preferences) setPreferences({ in_app_enabled: payload.preferences.in_app_enabled, module_preferences: { ...defaults, ...(payload.preferences.module_preferences ?? {}) } });
        }
        if (entitlementResponse.ok) {
          const entitlement = await entitlementResponse.json() as { isPlus?: boolean };
          setIsPlus(Boolean(entitlement.isPlus));
        }
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No pudimos cargar tus notificaciones.");
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const enabled = preferences.in_app_enabled ? items.filter(item => preferences.module_preferences[moduleKey(item.source_module)] !== false) : [];
  const unreadCount = enabled.filter(item => item.status === "unread").length;
  const visible = enabled.filter(item => (filter === "all" || item.status === filter) && (moduleFilter === "all" || moduleKey(item.source_module) === moduleFilter));

  async function updateStatus(id: string, status: string) {
    try {
      const { data } = await supabase.auth.getSession();
      const response = await fetch("/api/finance/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session?.access_token ?? ""}` },
        body: JSON.stringify({ id, status })
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "No pudimos actualizar la notificación.");
      setItems(current => current.map(item => item.id === id ? { ...item, status } : item));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No pudimos actualizar la notificación.");
    }
  }

  async function createTestNotification() {
    setBusy(true); setError("");
    try {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) throw new Error("Tu sesión no está disponible.");
      if (!preferences.in_app_enabled) throw new Error("Activá primero las notificaciones internas en Configuración.");
      const { data, error: insertError } = await supabase.from("finance_notifications").insert({
        user_id: auth.user.id, notification_type: "delivery_test", title: "Notificación de prueba",
        body: "La entrega interna de FINANCE.TRACK está funcionando correctamente.", severity: "info",
        status: "unread", source_module: "system", payload: { test: true, origin: "Notificaciones" },
        dedupe_key: "delivery-test:" + Date.now()
      }).select("id,title,body,severity,status,source_module,created_at").single();
      if (insertError) throw insertError;
      setItems(current => [data as Notification, ...current]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No pudimos crear la notificación de prueba.");
    } finally { setBusy(false); }
  }

  const moduleOptions = [
    { value: "objectives", label: "Objetivos" }, { value: "accounts", label: "Mis cuentas" },
    { value: "movements", label: "Movimientos" }, { value: "savings", label: "Plan ahorro" },
    { value: "operations", label: "Operaciones" }, { value: "organizer", label: "Organizador" },
    { value: "algorithm", label: "FINANCE: ALGORITMO" }, { value: "system", label: "Cuenta y sistema" }
  ];

  return <main style={{ maxWidth: 1050, margin: "0 auto", padding: "28px 20px 48px", color: "var(--foreground, #f5f3ef)" }}>
    <header style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 16, flexWrap: "wrap" }}>
      <div><p style={{ color: gold, letterSpacing: 2, fontSize: 11, margin: 0 }}>FINANCE.TRACK · CENTRO DE AVISOS</p><h1 style={{ margin: "7px 0" }}>Notificaciones</h1><p style={{ ...muted, margin: 0 }}>Alertas, vencimientos y recordatorios relevantes de tus módulos.</p></div>
      <button style={button} onClick={() => void load()} disabled={loading}>Actualizar</button>
    </header>
    <section style={{ ...panel, marginTop: 20, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
      <div><strong style={{ fontSize: 22 }}>{unreadCount}</strong><span style={{ ...muted, marginLeft: 9 }}>sin leer</span><p style={{ ...muted, margin: "5px 0 0", fontSize: 12 }}>Se muestran hasta 100 notificaciones recientes.</p></div>
      <button style={{ ...button, borderColor: gold, color: gold }} onClick={() => void createTestNotification()} disabled={busy || !preferences.in_app_enabled || preferences.module_preferences.system === false}>{busy ? "Creando prueba…" : "Probar notificación interna"}</button>
    </section>
    {error && <p role="alert" style={{ color: "#e6a2a2" }}>{error}</p>}
    {!preferences.in_app_enabled && <p style={muted}>Las notificaciones dentro de la app están desactivadas. Podés volver a activarlas desde <a href="/configuracion" style={{ color: gold }}>Configuración</a>.</p>}
    <section style={{ ...panel, marginTop: 12 }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 14 }}>
        {[{ value: "all", label: "Todas" }, { value: "unread", label: "Sin leer" }, { value: "read", label: "Leídas" }, { value: "archived", label: "Archivadas" }].map(option => <button key={option.value} onClick={() => setFilter(option.value)} style={{ ...button, borderColor: filter === option.value ? gold : "#383840", color: filter === option.value ? gold : "#eee" }}>{option.label}</button>)}
      </div>
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", marginBottom: 14 }}>
        <label htmlFor="notification-module-filter" style={{ ...muted, fontSize: 13 }}>Módulo</label>
        <select id="notification-module-filter" value={moduleFilter} onChange={event => setModuleFilter(event.target.value)} style={{ background: "#09090c", color: "#eee", border: "1px solid #383840", borderRadius: 8, padding: "9px 12px" }}>
          <option value="all">Todos los módulos</option>{moduleOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </div>
      {loading ? <p style={muted}>Cargando notificaciones…</p> : visible.length === 0 ? <p style={muted}>No hay notificaciones en esta categoría.</p> : visible.map(item => <article key={item.id} style={{ borderTop: `1px solid ${item.status === "unread" ? (isPlus ? "rgba(197,173,120,.55)" : "rgba(169,112,239,.55)") : "#303038"}`, padding: "14px 0" }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
          <strong style={{ display: "inline-flex", alignItems: "center", gap: 9 }}>{item.status === "unread" && <span aria-label="Sin leer" title="Sin leer" style={{ width: 9, height: 9, borderRadius: "50%", background: isPlus ? gold : "#a970ef", display: "inline-block", flex: "0 0 9px" }} />}{item.title}</strong>
          <small style={muted}>{new Date(item.created_at).toLocaleString("es-AR")}</small>
        </div>
        <p style={{ color: "#c5c3c8", lineHeight: 1.5 }}>{item.body}</p>
        <small style={{ color: gold }}>{item.source_module || "FINANCE.TRACK"} · {item.severity}</small>
        <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
          {item.status !== "read" && <button style={button} onClick={() => void updateStatus(item.id, "read")}>Marcar leída</button>}
          {item.status !== "archived" && <button style={button} onClick={() => void updateStatus(item.id, "archived")}>Archivar</button>}
        </div>
      </article>)}
    </section>
  </main>;
}
