"use client";

import { CSSProperties, useEffect, useState } from "react";

type Modules = { objectives: boolean; accounts: boolean; movements: boolean; savings: boolean; operations: boolean; organizer: boolean; algorithm: boolean; system: boolean };
type Preferences = {
  in_app_enabled: boolean;
  email_enabled: boolean;
  delivery_frequency: "immediate" | "daily" | "weekly";
  module_preferences: Modules;
};
const defaults: Preferences = {
  in_app_enabled: true,
  email_enabled: false,
  delivery_frequency: "immediate",
  module_preferences: { objectives: true, accounts: true, movements: true, savings: true, operations: true, organizer: true, algorithm: true, system: true },
};
const modules: Array<{ key: keyof Modules; label: string; description: string }> = [
  { key: "objectives", label: "Objetivos", description: "Avances, vencimientos y desvíos." },
  { key: "accounts", label: "Mis cuentas", description: "Cambios relevantes en tus cuentas." },
  { key: "movements", label: "Movimientos", description: "Actividad y movimientos registrados." },
  { key: "savings", label: "Plan ahorro", description: "Precios, canastas y oportunidades." },
  { key: "operations", label: "Operaciones", description: "Acciones y planes que requieren atención." },\n  { key: "organizer", label: "Organizador", description: "Agenda, compromisos y actividad de trabajo." },
  { key: "algorithm", label: "FINANCE: ALGORITMO", description: "Patrones y alertas detectadas." },
  { key: "system", label: "Cuenta y sistema", description: "Seguridad y avisos importantes del servicio." },
];
const card: CSSProperties = { background: "#111115", border: "1px solid #303038", borderRadius: 14, padding: 16, color: "#f3f0e9" };
const field: React.CSSProperties = { width: "100%", background: "#09090c", color: "#f3f0e9", border: "1px solid #3b3b43", borderRadius: 9, padding: "11px 12px" };

export default function NotificationPreferences() {
  const [preferences, setPreferences] = useState<Preferences>(defaults);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [testSending, setTestSending] = useState(false);
  const [emailSaved, setEmailSaved] = useState(false);
  const [accountEmail, setAccountEmail] = useState<string | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const { supabase } = await import("../lib/supabase");
        const { data } = await supabase.auth.getSession();
        const token = data.session?.access_token;
        if (!token) throw new Error("Tu sesión no está disponible.");
        const response = await fetch("/api/finance/notification-preferences", { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || "No pudimos cargar las preferencias.");
        if (active) {
          setPreferences({ ...defaults, ...payload.preferences, module_preferences: { ...defaults.module_preferences, ...(payload.preferences?.module_preferences ?? {}) } });
          setEmailSaved(Boolean(payload.preferences?.email_enabled));
          setAccountEmail(payload.email ?? null);
        }
      } catch (cause) { if (active) setError(cause instanceof Error ? cause.message : "No pudimos cargar las preferencias."); }
      finally { if (active) setLoading(false); }
    }
    void load();
    return () => { active = false; };
  }, []);

  async function getToken() {
    const { supabase } = await import("../lib/supabase");
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) throw new Error("Tu sesión no está disponible.");
    return token;
  }

  async function save() {
    setSaving(true); setError(""); setMessage("");
    try {
      const token = await getToken();
      const response = await fetch("/api/finance/notification-preferences", {
        method: "PUT", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ ...preferences, delivery_frequency: "immediate" }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "No pudimos guardar tus preferencias.");
      setPreferences({ ...defaults, ...payload.preferences, module_preferences: { ...defaults.module_preferences, ...(payload.preferences?.module_preferences ?? {}) } });
      setEmailSaved(Boolean(payload.preferences?.email_enabled));
      setMessage("Preferencias guardadas correctamente.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "No pudimos guardar tus preferencias."); }
    finally { setSaving(false); }
  }

  const toggle = (key: keyof Preferences, value: boolean) => {
    setPreferences(current => ({ ...current, [key]: value }));
    if (key === "email_enabled") setEmailSaved(false);
  };

  async function sendTestEmail() {
    setTestSending(true); setError(""); setMessage("");
    try {
      const token = await getToken();
      const response = await fetch("/api/finance/notifications/test-email", { method: "POST", headers: { Authorization: "Bearer " + token } });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "No pudimos enviar el email de prueba.");
      setMessage("Brevo aceptó el envío del email de prueba a " + payload.to + ". Revisá también la carpeta de correo no deseado.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "No pudimos enviar el email de prueba."); }
    finally { setTestSending(false); }
  }
  if (loading) return <div style={card}>Cargando preferencias de comunicación…</div>;

  return <section style={{ display: "grid", gap: 14, color: "#f3f0e9" }}>
    <div style={card}>
      <h3 style={{ margin: "0 0 5px", fontSize: 16 }}>Notificaciones internas</h3>
      <p style={{ margin: "0 0 14px", color: "#aaa7b0", fontSize: 13 }}>Podés recibir avisos dentro de la aplicación y, si lo habilitás, también por email. SMS y WhatsApp no están incluidos.</p>
      <label style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: "10px 0" }}>
        <input type="checkbox" checked={preferences.in_app_enabled} onChange={e => toggle("in_app_enabled", e.target.checked)} />
        <span><strong>Dentro de FINANCE.TRACK</strong><small style={{ display: "block", color: "#aaa7b0" }}>Centro de notificaciones en Seguimiento y avisos push en Inicio.</small></span>
      </label>
    </div>

    <div style={card}>
      <h3 style={{ margin: "0 0 5px", fontSize: 16 }}>Email</h3>
      <p style={{ margin: "0 0 12px", color: "#aaa7b0", fontSize: 13 }}>Activá los avisos por correo de FINANCE.TRACK. El envío se realiza mediante Brevo y solo se usa el email de tu cuenta.</p>
      <label style={{ display: "flex", gap: 10, alignItems: "center", padding: "8px 0 12px" }}>
        <input type="checkbox" checked={preferences.email_enabled} onChange={e => toggle("email_enabled", e.target.checked)} />
        <span><strong>Habilitar notificaciones por email</strong><small style={{ display: "block", color: "#aaa7b0" }}>{accountEmail || "Email de la cuenta"}</small></span>
      </label>
      <button onClick={() => void sendTestEmail()} disabled={!preferences.email_enabled || !emailSaved || testSending} style={{ background: "transparent", color: "#c5ad78", border: "1px solid #6e5d3c", borderRadius: 9, padding: "10px 13px", fontWeight: 700, cursor: !preferences.email_enabled || !emailSaved || testSending ? "not-allowed" : "pointer", opacity: !preferences.email_enabled || !emailSaved || testSending ? .5 : 1 }}>
        {testSending ? "Enviando…" : "Enviar email de prueba"}
      </button>
      <p style={{ margin: "10px 0 0", color: "#8f8c95", fontSize: 12 }}>SMS y WhatsApp quedan fuera de esta etapa.</p>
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

    {error && <p role="alert" style={{ color: "#e6a2a2", margin: 0 }}>{error}</p>}
    {message && <p role="status" style={{ color: "#9cc9a5", margin: 0 }}>{message}</p>}
    <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
      <button onClick={() => void save()} disabled={saving} style={{ background: "#c5ad78", color: "#17130b", border: 0, borderRadius: 10, padding: "13px 18px", fontWeight: 700, cursor: saving ? "wait" : "pointer", opacity: saving ? .7 : 1 }}>
        {saving ? "Guardando…" : "Guardar preferencias"}
      </button>
    </div>
  </section>;
}
