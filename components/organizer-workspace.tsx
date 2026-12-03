"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import OrganizerCalendar from "@/components/organizer-calendar";

type WidgetId = "calendar" | "budgets" | "work" | "recurrences" | "overview";
type ProfileContext = {
  income_sources: string[] | null;
  pay_frequency: string | null;
  expense_categories: string[] | null;
  default_currency: string | null;
  currency: string | null;
};

type OrganizerPreferences = {
  dashboard_widgets: string[];
  hidden_widgets: string[];
  is_customized: boolean;
};

const widgetDefinitions: Array<{ id: WidgetId; title: string; description: string; detail: string }> = [
  { id: "calendar", title: "Calendario financiero", description: "Vencimientos, pagos y cobros esperados.", detail: "Centralizá compromisos personales y laborales en una agenda." },
  { id: "budgets", title: "Presupuestos", description: "Límites y seguimiento por categoría.", detail: "Consultá cuánto llevás utilizado y cuánto presupuesto queda." },
  { id: "work", title: "Actividad laboral", description: "Clientes, trabajos, proyectos e ingresos.", detail: "Organizá tu actividad profesional sin importar tu tipo de perfil." },
  { id: "recurrences", title: "Reglas y recurrencias", description: "Ingresos y gastos que se repiten.", detail: "Prepará plantillas y reglas para evitar cargas repetidas." },
  { id: "overview", title: "Resumen y proyecciones", description: "Una visión consolidada de tu organización.", detail: "Reuní compromisos, presupuestos y actividad en un solo panorama." },
];

const defaultOrder: WidgetId[] = ["calendar", "budgets", "work", "recurrences", "overview"];

function validWidgetIds(values: unknown): WidgetId[] {
  if (!Array.isArray(values)) return [];
  return values.filter((value): value is WidgetId =>
    typeof value === "string" && defaultOrder.includes(value as WidgetId)
  );
}

function inferOrder(profile: ProfileContext | null): WidgetId[] {
  const sources = (profile?.income_sources ?? []).map((value) => value.toLowerCase());
  const variableIncome = ["freelance", "self_employed", "business", "business_income", "variable"];
  const hasWorkActivity = sources.some((source) => variableIncome.includes(source));
  if (hasWorkActivity) return ["work", "calendar", "budgets", "recurrences", "overview"];
  if (profile?.pay_frequency === "daily" || profile?.pay_frequency === "variable") {
    return ["calendar", "work", "budgets", "recurrences", "overview"];
  }
  return defaultOrder;
}

export default function OrganizerWorkspace() {
  const [profile, setProfile] = useState<ProfileContext | null>(null);
  const [order, setOrder] = useState<WidgetId[]>(defaultOrder);
  const [hidden, setHidden] = useState<WidgetId[]>([]);
  const [customized, setCustomized] = useState(false);
  const [activeSection, setActiveSection] = useState<WidgetId>("calendar");
  const [editing, setEditing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError || !userData.user) throw new Error("No pudimos verificar tu sesión.");

      const [{ data: profileData, error: profileError }, { data: preferenceData, error: preferenceError }] = await Promise.all([
        supabase.from("financial_profiles")
          .select("income_sources, pay_frequency, expense_categories, default_currency, currency")
          .eq("user_id", userData.user.id)
          .maybeSingle(),
        supabase.from("finance_organizer_preferences")
          .select("dashboard_widgets, hidden_widgets, is_customized")
          .eq("user_id", userData.user.id)
          .maybeSingle(),
      ]);

      if (profileError) throw profileError;
      if (preferenceError) {
        if (["42P01", "PGRST205"].includes(preferenceError.code || "")) {
          throw new Error("La estructura de preferencias todavía no está disponible. Aplicá la migración de ORGANIZADOR y volvé a intentar.");
        }
        throw preferenceError;
      }

      const profileContext = (profileData ?? null) as ProfileContext | null;
      setProfile(profileContext);
      if (preferenceData) {
        const saved = preferenceData as OrganizerPreferences;
        const savedOrder = validWidgetIds(saved.dashboard_widgets);
        const completeOrder = [...savedOrder, ...defaultOrder.filter((id) => !savedOrder.includes(id))];
        setOrder(completeOrder);
        setHidden(validWidgetIds(saved.hidden_widgets));
        setCustomized(Boolean(saved.is_customized));
      } else {
        setOrder(inferOrder(profileContext));
        setHidden([]);
        setCustomized(false);
      }
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "No pudimos cargar la configuración del Organizador.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const visibleWidgets = useMemo(
    () => order.filter((id) => !hidden.includes(id)),
    [order, hidden]
  );

  const moveWidget = (id: WidgetId, direction: -1 | 1) => {
    setOrder((current) => {
      const index = current.indexOf(id);
      const target = index + direction;
      if (index < 0 || target < 0 || target >= current.length) return current;
      const next = [...current];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
    setCustomized(true);
  };

  const toggleWidget = (id: WidgetId) => {
    setHidden((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
    setCustomized(true);
  };

  const save = async () => {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError || !userData.user) throw new Error("Tu sesión venció. Volvé a iniciar sesión.");
      const { error: saveError } = await supabase.from("finance_organizer_preferences").upsert({
        user_id: userData.user.id,
        dashboard_widgets: order,
        hidden_widgets: hidden,
        is_customized: customized,
        updated_at: new Date().toISOString(),
      }, { onConflict: "user_id" });
      if (saveError) throw saveError;
      setNotice("Tu espacio de trabajo quedó guardado en tu cuenta.");
      setEditing(false);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "No pudimos guardar tus preferencias.");
    } finally {
      setSaving(false);
    }
  };

  const reset = () => {
    setOrder(inferOrder(profile));
    setHidden([]);
    setCustomized(false);
    setNotice("Se restauró la distribución recomendada. Guardá los cambios para conservarla.");
  };

  const selectedSection = widgetDefinitions.find((item) => item.id === activeSection) ?? widgetDefinitions[0];
  const profileSummary = profile
    ? [
        profile.pay_frequency && profile.pay_frequency !== "not_set" ? "Frecuencia de ingresos: " + profile.pay_frequency : "",
        profile.default_currency || profile.currency ? "Moneda: " + (profile.default_currency || profile.currency) : "",
        profile.income_sources?.length ? "Fuentes de ingresos: " + profile.income_sources.length : "",
      ].filter(Boolean)
    : [];

  if (loading) return <div className="organizer-state">Preparando tu espacio de organización…</div>;

  return (
    <div className="organizer-workspace">
      <section className="organizer-welcome">
        <div>
          <p className="organizer-eyebrow">TU ESPACIO FINANCIERO</p>
          <h2>Organizá todo desde un solo lugar.</h2>
          <p>Una vista para tus compromisos personales, tu actividad laboral y tus próximos pasos.</p>
        </div>
        <button className="organizer-secondary-button" type="button" onClick={() => setEditing((value) => !value)}>
          {editing ? "Cerrar edición" : "Personalizar espacio"}
        </button>
      </section>

      {profileSummary.length > 0 ? (
        <section className="organizer-profile-note">
          <strong>Configuración sugerida según tu Perfil</strong>
          <span>{profileSummary.join(" · ")}</span>
          <small>Podés modificar la distribución cuando quieras.</small>
        </section>
      ) : (
        <section className="organizer-profile-note">
          <strong>Configuración adaptable</strong>
          <span>Cuando completes tu Perfil, podremos sugerir un orden inicial más adecuado a tu actividad.</span>
        </section>
      )}

      {editing ? (
        <section className="organizer-editor">
          <div className="organizer-section-heading">
            <div><h3>Personalizá tu panel</h3><p>Ordená las tarjetas y elegí cuáles querés mostrar primero.</p></div>
            <button type="button" className="organizer-text-button" onClick={reset}>Restaurar sugerencia</button>
          </div>
          <div className="organizer-editor-list">
            {order.map((id, index) => {
              const item = widgetDefinitions.find((widget) => widget.id === id)!;
              return (
                <div className="organizer-editor-row" key={id}>
                  <label className="organizer-editor-label">
                    <input type="checkbox" checked={!hidden.includes(id)} onChange={() => toggleWidget(id)} />
                    <span><strong>{item.title}</strong><small>{item.description}</small></span>
                  </label>
                  <div className="organizer-order-actions">
                    <button type="button" aria-label={"Mover " + item.title + " hacia arriba"} disabled={index === 0} onClick={() => moveWidget(id, -1)}>↑</button>
                    <button type="button" aria-label={"Mover " + item.title + " hacia abajo"} disabled={index === order.length - 1} onClick={() => moveWidget(id, 1)}>↓</button>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="organizer-editor-footer">
            <button type="button" className="organizer-secondary-button" onClick={reset}>Restablecer</button>
            <button type="button" className="organizer-primary-button" disabled={saving} onClick={() => void save()}>{saving ? "Guardando…" : "Guardar preferencias"}</button>
          </div>
        </section>
      ) : null}

      {error ? <p className="organizer-message organizer-error" role="alert">{error}</p> : null}
      {notice ? <p className="organizer-message organizer-success" role="status">{notice}</p> : null}

      <section className="organizer-dashboard-section">
        <div className="organizer-section-heading">
          <div><h3>Tu panel</h3><p>Accedé a cada herramienta y organizá tu espacio.</p></div>
          <span className="organizer-plan-label">FREE + PLUS</span>
        </div>
        {visibleWidgets.length ? (
          <div className="organizer-widget-grid">
            {visibleWidgets.map((id) => {
              const item = widgetDefinitions.find((widget) => widget.id === id)!;
              return (
                <button type="button" className={"organizer-widget-card" + (activeSection === id ? " active" : "")} key={id} onClick={() => setActiveSection(id)}>
                  <span className="organizer-widget-topline"><span>{item.title}</span></span>
                  <span className="organizer-widget-description">{item.description}</span>
                  <span className="organizer-widget-link">Abrir sección</span>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="organizer-empty">Ocultaste todas las tarjetas. Entrá en «Personalizar espacio» para volver a mostrarlas.</div>
        )}
      </section>

      <section className="organizer-section-detail">
        <div className="organizer-section-heading">
          <div><p className="organizer-eyebrow">SECCIÓN SELECCIONADA</p><h3>{selectedSection.title}</h3><p>{selectedSection.detail}</p></div>
        </div>
        {activeSection === "calendar" ? (
          <OrganizerCalendar />
        ) : (
          <div className="organizer-coming-soon">
            <span>PRÓXIMA ETAPA</span>
            <strong>{selectedSection.title}</strong>
            <p>Esta sección se incorporará conectada con los módulos existentes para evitar duplicar información.</p>
          </div>
        )}
      </section>
    </div>
  );
}
