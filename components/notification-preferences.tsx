"use client";

import { useEffect, useState } from "react";

type Modules = { objectives: boolean; accounts: boolean; movements: boolean; savings: boolean; operations: boolean; algorithm: boolean; system: boolean };
type Preferences = {
  in_app_enabled: boolean; email_enabled: boolean; phone_enabled: boolean;
  phone_number: string; phone_channel: "sms" | "whatsapp";
  delivery_frequency: "immediate" | "daily" | "weekly"; module_preferences: Modules;
};
const defaults: Preferences = {
  in_app_enabled: true, email_enabled: false, phone_enabled: false, phone_number: "",
  phone_channel: "whatsapp", delivery_frequency: "immediate",
  module_preferences: { objectives: true, accounts: true, movements: true, savings: true, operations: true, algorithm: true, system: true },
};
const modules: Array<{ key: keyof Modules; label: string; description: string }> = [
  { key: "objectives", label: "Objetivos", description: "Avances, vencimientos y desvíos." },
  { key: "accounts", label: "Mis cuentas", description: "Cambios relevantes en tus cuentas." },
  { key: "movements", label: "Movimientos", description: "Actividad y movimientos registrados." },
  { key: "savings", label: "Plan ahorro", description: "Precios, canastas y oportunidades." },
  { key: "operations", label: "Operaciones", description: "Acciones y planes que requieren atención." },
  { key: "algorithm", label: "FINANCE: ALGORITMO", description: "Patrones y alertas detectadas." },
  { key: "system", label: "Cuenta y sistema", description: "Seguridad y avisos importantes del servicio." },
];
const card: React.CSSProperties = { background: "#111115", border: "1px solid #303038", borderRadius: 14, padding: 16, color: "#f3f0e9" };
const field: React.CSSProperties = { width: "100%", background: "#09090c", color: "#f3f0e9", border: "1px solid #3b3b43", borderRadius: 9, padding: "11px 12px" };

export default function NotificationPreferences() {
  const [preferences, setPreferences] = useState<Preferences>(defaults);
  const [email, setEmail] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const sessionResponse = await fetch("/api/auth/session");
        void sessionResponse;
        const { supabase } = await import("../lib/supabase");
        const { data } = await supabase.auth.getSession();
        const token = data.session?.access_token;
        if (!token) throw new Error("Tu sesión no está disponible.");
        const response = await fetch("/api/finance/notification-preferences", { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || "No pudimos cargar las preferencias.");
        if (active) {
          setEmail(payload.email ?? null);
          setPreferences({ ...defaults, ...payload.preferences, module_preferences: { ...defaults.module_preferences, ...(payload.preferences?.module_preferences ?? {}) } });
        }
      } catch (cause) { if (active) setError(cause instanceof Error ? cause.message : "No pudimos cargar las preferencias."); }
      finally { if (active) setLoading(false); }
    }
    void load();
    return () => { active = false; };
  }, []);

  async function save() {
    setSaving(true); setError(""); setMessage("");
    try {
      const { supabase } = await import("../lib/supabase");
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new Error("Tu sesión no está disponible.");
      const response = await fetch("/api/finance/notification-preferences", {
        method: "PUT", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(preferences),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "No pudimos guardar tus preferencias.");
      setPreferences({ ...defaults, ...payload.preferences, module_preferences: { ...defaults.module_preferences, ...(payload.preferences?.module_preferences ?? {}) } });
      setMessage("Preferencias guardadas. Los canales externos quedarán listos cuando conectemos el servicio de envío.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "No pudimos guardar tus preferencias."); }
    finally { setSaving(false); }
  }

  const toggle = (key: keyof Preferences, value: boolean) => setPreferences(current => ({ ...current, [key]: value }));
  if (loading) return <div style={card}>Cargando preferencias de comunicación…</div>;

  return <section style={{ display: "grid", gap: 14, color: "#f3f0e9" }}>
    <div style={card}>
      <h3 style={{ margin: "0 0 5px", fontSize: 16 }}>Canales de comunicación</h3>
      <p style={{ margin: "0 0 14px", color: "#aaa7b0", fontSize: 13 }}>Elegí dónde querés recibir avisos. Los canales externos requieren tu autorización.</p>
      <label style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: "10px 0", borderBottom: "1px solid #2b2b32" }}>
        <input type="checkbox" checked={preferences.in_app_enabled} onChange={e => toggle("in_app_enabled", e.target.checked)} />
        <span><strong>Dentro de FINANCE.TRACK</strong><small style={{ display: "block", color: "#aaa7b0" }}>Centro de notificaciones en Seguimiento.</small></span>
      </label>
      <label style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: "12px 0", borderBottom: "1px solid #2b2b32" }}>
        <input type="checkbox" checked={preferences.email_enabled} onChange={e => toggle("email_enabled", e.target.checked)} />
        <span><strong>Email</strong><small style={{ display: "block", color: "#aaa7b0" }}>{email || "No hay email asociado a esta cuenta."}</small></span>
      </label>
      <label style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: "12px 0 8px" }}>
        <input type="checkbox" checked={preferences.phone_enabled} onChange={e => toggle("phone_enabled", e.target.checked)} />
        <span><strong>Teléfono</strong><small style={{ display: "block", color: "#aaa7b0" }}>Elegí SMS o WhatsApp y autorizá expresamente este canal.</small></span>
      </label>
      {preferences.phone_enabled && <div style={{ display: "grid", gap: 10, marginTop: 8 }}>
        <label style={{ fontSize: 13, color: "#d8d4dc" }}>Número internacional</label>
        <input style={field} value={preferences.phone_number} onChange={e => setPreferences(p => ({ ...p, phone_number: e.target.value }))} placeholder="+54911XXXXXXXX" inputMode="tel" />
        <label style={{ fontSize: 13, color: "#d8d4dc" }}>Canal telefónico</label>
        <select style={field} value={preferences.phone_channel} onChange={e => setPreferences(p => ({ ...p, phone_channel: e.target.value as "sms" | "whatsapp" }))}>
          <option value="whatsapp">WhatsApp</option><option value="sms">SMS</option>
        </select>
      </div>}
      <p style={{ color: "#a9a5af", fontSize: 12, margin: "12px 0 0" }}>Los avisos externos no incluirán saldos, montos ni detalles de tus movimientos.</p>
    </div>

    <div style={card}>
      <h3 style={{ margin: "0 0 5px", fontSize: 16 }}>Qué módulos pueden avisarte</h3>
      <p style={{ margin: "0 0 10px", color: "#aaa7b0", fontSize: 13 }}>Podés activar o silenciar cada origen sin afectar los datos del módulo.</p>
      <div style={{ display: "grid", gap: 2 }}>
        {modules.map(item => <label key={item.key} style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center", padding: "10px 0", borderBottom: "1px solid #292930" }}>
          <span><strong style={{ fontSize: 14 }}>{item.label}</strong><small style={{ display: "block", color: "#aaa7b0", fontSize: 12 }}>{item.description}</small></span>
          <input type="checkbox" checked={preferences.module_preferences[item.key]} onChange={e => setPreferences(p => ({ ...p, module_preferences: { ...p.module_preferences, [item.key]: e.target.checked } }))} />
        </label>)}
      </div>
    </div>

    <div style={card}>
      <h3 style={{ margin: "0 0 5px", fontSize: 16 }}>Frecuencia de avisos externos</h3>
      <p style={{ margin: "0 0 12px", color: "#aaa7b0", fontSize: 13 }}>Define cómo agruparemos los avisos por email o teléfono.</p>
      <select style={field} value={preferences.delivery_frequency} onChange={e => setPreferences(p => ({ ...p, delivery_frequency: e.target.value as Preferences["delivery_frequency"] }))}>
        <option value="immediate">Inmediatamente</option><option value="daily">Resumen diario</option><option value="weekly">Resumen semanal</option>
      </select>
      <p style={{ color: "#aaa7b0", fontSize: 12, marginBottom: 0 }}>Los avisos urgentes podrán mantener prioridad inmediata cuando el canal esté habilitado.</p>
    </div>

    {error && <p role="alert" style={{ color: "#e6a2a2", margin: 0 }}>{error}</p>}
    {message && <p role="status" style={{ color: "#9cc9a5", margin: 0 }}>{message}</p>}
    <button onClick={() => void save()} disabled={saving} style={{ background: "#c5ad78", color: "#17130b", border: 0, borderRadius: 10, padding: "13px 18px", fontWeight: 700, cursor: saving ? "wait" : "pointer", opacity: saving ? .7 : 1 }}>
      {saving ? "Guardando…" : "Guardar preferencias"}
    </button>
  </section>;
}
