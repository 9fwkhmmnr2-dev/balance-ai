"use client";

import { type FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import OrganizerCalendar from "@/components/organizer-calendar";
import OrganizerTasks from "@/components/organizer-tasks";
import OrganizerNotes from "@/components/organizer-notes";
import OrganizerBudgets from "@/components/organizer-budgets";
import OrganizerRecurrences from "@/components/organizer-recurrences";
import OrganizerWork from "@/components/organizer-work";
import OrganizerOverview from "@/components/organizer-overview";
import OrganizerBusinessOperations from "@/components/organizer-business-operations";
import OrganizerBusinessAccounts from "@/components/organizer-business-accounts";
import OrganizerStock from "@/components/organizer-stock";

type WidgetId = "notes" | "tasks" | "calendar" | "budgets" | "work" | "operations" | "accounts" | "recurrences" | "overview" | "stock";
type OrganizerFilter = "all" | "finance" | "activity" | "productivity" | "favorites";
type ProfileContext = {
  income_sources: string[] | null;
  pay_frequency: string | null;
  expense_categories: string[] | null;
  default_currency: string | null;
  currency: string | null;
};
type OrganizerPreferences = { dashboard_widgets: string[]; hidden_widgets: string[]; is_customized: boolean; active_workspace_id?: string | null };
type OrganizerWorkspaceRecord = { id: string; name: string; workspace_type: "personal" | "business"; business_profile: "freelancer" | "venture" | "company" | null; description: string | null; is_default: boolean };
const widgetDefinitions: Array<{ id: WidgetId; title: string; description: string; detail: string }> = [
  { id: "notes", title: "Notas", description: "Ideas, información y pendientes por organizar.", detail: "Guardá información libre y convertí una nota en una tarea cuando esté lista." },
  { id: "tasks", title: "Tareas", description: "Pendientes, prioridades y fechas límite.", detail: "Organizá tus tareas y hacé seguimiento de lo que tenés por resolver." },
  { id: "calendar", title: "Calendario financiero", description: "Vencimientos, pagos y cobros esperados.", detail: "Centralizá compromisos personales y laborales en una agenda." },
  { id: "budgets", title: "Presupuestos", description: "Límites y seguimiento por categoría.", detail: "Consultá cuánto llevás utilizado y cuánto presupuesto queda." },
  { id: "work", title: "Actividad laboral", description: "Clientes, trabajos, proyectos e ingresos.", detail: "Organizá tu actividad profesional sin importar tu tipo de perfil." },
  { id: "operations", title: "Operaciones empresariales", description: "Proveedores, ingresos y gastos generales.", detail: "Administrá la actividad económica que no siempre pertenece a un proyecto." },
  { id: "accounts", title: "Cuentas por cobrar y pagar", description: "Facturas, vencimientos y pagos parciales.", detail: "Controlá lo que te deben y tus compromisos con proveedores." },
  { id: "recurrences", title: "Reglas y recurrencias", description: "Ingresos y gastos que se repiten.", detail: "Prepará plantillas y reglas para evitar cargas repetidas." },
  { id: "overview", title: "Resumen y proyecciones", description: "Una visión consolidada de tu organización.", detail: "Reuní compromisos, presupuestos y actividad en un solo panorama." },
  { id: "stock", title: "Stock", description: "Productos, variantes y existencias.", detail: "Administrá productos, compras, ventas y disponibilidad de mercadería." },
];
const workspaceDefaults: Record<"personal" | "freelancer" | "enterprise", WidgetId[]> = {
  personal: ["budgets", "calendar", "recurrences", "tasks", "notes"],
  freelancer: ["work", "calendar", "budgets", "tasks", "notes", "overview"],
  enterprise: ["work", "stock", "overview", "recurrences", "budgets", "calendar", "tasks", "notes"],
};
const defaultOrder: WidgetId[] = ["notes", "tasks", "calendar", "budgets", "work", "operations", "accounts", "recurrences", "overview", "stock"];
function workspaceKind(workspace: OrganizerWorkspaceRecord | null): "personal" | "freelancer" | "enterprise" {
  if (!workspace || workspace.workspace_type === "personal") return "personal";
  return workspace.business_profile === "freelancer" ? "freelancer" : "enterprise";
}
function workspaceToolOrder(workspace: OrganizerWorkspaceRecord | null, profile: ProfileContext | null): WidgetId[] {
  const kind = workspaceKind(workspace);
  return kind === "personal" ? workspaceDefaults.personal : workspaceDefaults[kind];
}
function widgetCopy(id: WidgetId, kind: "personal" | "freelancer" | "enterprise") {
  if (id === "calendar") return kind === "personal"
    ? { title: "Calendario financiero", description: "Vencimientos y pagos personales.", detail: "Consultá vencimientos personales, pagos programados y recordatorios." }
    : kind === "freelancer"
      ? { title: "Calendario financiero", description: "Cobros, entregas y vencimientos.", detail: "Organizá fechas de cobro, entregas a clientes y vencimientos impositivos o de servicios." }
      : { title: "Calendario financiero", description: "Pagos, cobros clave y vencimientos.", detail: "Centralizá compromisos de pago, cobros importantes y vencimientos críticos." };
  if (id === "budgets") return kind === "personal"
    ? { title: "Presupuestos", description: "Límites mensuales por categoría.", detail: "Definí límites para comida, transporte, ocio y otras categorías, con alertas de consumo." }
    : kind === "freelancer"
      ? { title: "Presupuestos", description: "Gastos operativos y reinversión.", detail: "Controlá topes de gastos operativos o reinversión por mes y proyecto." }
      : { title: "Presupuestos", description: "Control por área y línea de negocio.", detail: "Controlá presupuestos por área, categoría o línea de negocio." };
  if (id === "work") return kind === "freelancer"
    ? { title: "Actividad laboral", description: "Clientes, proyectos, entregas y cobros.", detail: "Administrá clientes, proyectos activos, entregas y cobros esperados por trabajo." }
    : { title: "Actividad laboral", description: "Clientes, proyectos y actividad operativa.", detail: "Gestioná clientes, cartera de proyectos, proveedores e ingresos operativos." };
  if (id === "overview") return { title: "Proyecciones", description: kind === "freelancer" ? "Ingresos de proyectos frente a gastos fijos." : "Flujo de caja y escenarios del negocio.", detail: kind === "freelancer" ? "Estimá ingresos de proyectos en curso y comparalos con tus gastos fijos." : "Consultá el resumen consolidado, el flujo de caja proyectado y distintos escenarios." };
  if (id === "recurrences") return kind === "personal"
    ? { title: "Reglas y recurrencias", description: "Gastos e ingresos fijos que se repiten.", detail: "Organizá suscripciones, cuotas, aportes y otros movimientos recurrentes." }
    : { title: "Reglas y recurrencias", description: "Facturación y costos operativos recurrentes.", detail: "Configurá facturación periódica, costos operativos y reglas automáticas." };
  if (id === "tasks") return { title: "Tareas", description: kind === "personal" ? "Pendientes cotidianos y recordatorios." : kind === "freelancer" ? "Entregables y seguimientos a clientes." : "Pendientes operativos del equipo.", detail: kind === "personal" ? "Organizá pendientes cotidianos y recordatorios con fecha." : kind === "freelancer" ? "Priorizá entregables, seguimientos a clientes y tareas de la semana." : "Gestioná pendientes operativos y prioridades del espacio." };
  if (id === "notes") return { title: "Notas", description: kind === "personal" ? "Ideas, listas y anotaciones rápidas." : kind === "freelancer" ? "Briefs, acuerdos y apuntes de reuniones." : "Documentación y notas internas.", detail: kind === "personal" ? "Guardá ideas, listas y anotaciones rápidas sin estructura pesada." : kind === "freelancer" ? "Conservá briefs de clientes, alcances, acuerdos y apuntes de reuniones." : "Centralizá documentación interna y notas del espacio." };
  return widgetDefinitions.find(item => item.id === id)!;
}
const widgetCategories: Record<WidgetId, OrganizerFilter[]> = { notes:["productivity"], tasks:["activity","productivity"], calendar:["finance","activity"], budgets:["finance"], work:["activity"], operations:["finance","activity"], accounts:["finance"], recurrences:["finance"], overview:["finance"], stock:["activity","finance"] };
const widgetIconPaths: Record<WidgetId, string[]> = {
 notes:["M4 4h16v16H4z","M8 8h8M8 12h8M8 16h5"],
 tasks:["M5 12l4 4L19 6","M4 4h16v16H4z"],
 calendar:["M8 2v4M16 2v4M3 10h18","M5 4h14a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z"],
 budgets:["M4 19V5M4 19h17","M8 16v-5M13 16V7M18 16V3"],
 work:["M3 7h18v13H3z","M8 7V4h8v3","M3 12h18","M10 12v2h4v-2"],
 operations:["M4 7h16v14H4z","M8 7V4h8v3","M4 12h16","M10 12v2h4v-2"],
 accounts:["M4 4h16v16H4z","M8 9h8M8 13h8M8 17h5"],
 recurrences:["M20 7v5h-5","M4 17v-5h5","M5.6 9A7 7 0 0 1 18 6l2 2","M18.4 15A7 7 0 0 1 6 18l-2-2"],
 overview:["M4 19V5M4 19h17","M8 15v-4M13 15V7M18 15V3"],
 stock:["M4 7h16v13H4z","M4 7l2-4h12l2 4","M9 11v5M15 11v5"]
};

function validWidgetIds(values: unknown): WidgetId[] {
  if (!Array.isArray(values)) return [];
  return values.filter((value): value is WidgetId => typeof value === "string" && defaultOrder.includes(value as WidgetId));
}
function inferOrder(_profile: ProfileContext | null): WidgetId[] { return workspaceDefaults.personal; }

export default function OrganizerWorkspace() {
  const [profile, setProfile] = useState<ProfileContext | null>(null);
  const [order, setOrder] = useState<WidgetId[]>(defaultOrder);
  const [hidden, setHidden] = useState<WidgetId[]>([]);
  const [customized, setCustomized] = useState(false);
  const [activeSection, setActiveSection] = useState<WidgetId | null>(null);
  const [editing, setEditing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deletingWorkspace, setDeletingWorkspace] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [workspaces, setWorkspaces] = useState<OrganizerWorkspaceRecord[]>([]);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState("");
  const [showWorkspaceForm, setShowWorkspaceForm] = useState(false);
  const [workspaceForm, setWorkspaceForm] = useState({ name: "", business_profile: "freelancer" as "freelancer" | "venture" | "company", description: "" });
  const [isPlus, setIsPlus] = useState(false);
  const [previews, setPreviews] = useState<Partial<Record<WidgetId, string>>>({});
  const [filter, setFilter] = useState<OrganizerFilter>("all");
  const [favorites, setFavorites] = useState<WidgetId[]>([]);
  const [favoritesLoaded, setFavoritesLoaded] = useState(false);

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError || !userData.user) throw new Error("No pudimos verificar tu sesión.");
      const [{ data: profileData, error: profileError }, { data: preferenceData, error: preferenceError }, { data: workspaceData, error: workspaceError }, { data: planData }] = await Promise.all([
        supabase.from("financial_profiles").select("income_sources, pay_frequency, expense_categories, default_currency, currency").eq("user_id", userData.user.id).maybeSingle(),
        supabase.from("finance_organizer_preferences").select("dashboard_widgets, hidden_widgets, is_customized, active_workspace_id").eq("user_id", userData.user.id).maybeSingle(),
        supabase.from("finance_organizer_workspaces").select("id,name,workspace_type,business_profile,description,is_default").eq("user_id", userData.user.id).order("created_at", { ascending: true }),
        supabase.from("user_plan_subscriptions").select("plan,status,expires_at").eq("user_id", userData.user.id).maybeSingle(),
      ]);
      if (profileError) throw profileError;
      if (workspaceError) throw workspaceError;
      if (preferenceError) {
        if (["42P01", "PGRST205"].includes(preferenceError.code || "")) throw new Error("La estructura de preferencias todavía no está disponible. Aplicá la migración de ORGANIZADOR y volvé a intentar.");
        throw preferenceError;
      }
      const profileContext = (profileData ?? null) as ProfileContext | null;
      setProfile(profileContext);
      let availableWorkspaces = (workspaceData ?? []) as OrganizerWorkspaceRecord[];
      let personalWorkspace = availableWorkspaces.find(item => item.workspace_type === "personal");
      if (!personalWorkspace) {
        const { data: createdPersonal, error: createPersonalError } = await supabase.from("finance_organizer_workspaces")
          .insert({ user_id: userData.user.id, name: "Personal", workspace_type: "personal", is_default: true })
          .select("id,name,workspace_type,business_profile,description,is_default").single();
        if (createPersonalError) throw createPersonalError;
        personalWorkspace = createdPersonal as OrganizerWorkspaceRecord;
        availableWorkspaces = [...availableWorkspaces, personalWorkspace];
      }
      setWorkspaces(availableWorkspaces);
      const savedWorkspaceId = preferenceData?.active_workspace_id;
      const selectedWorkspace = savedWorkspaceId ? availableWorkspaces.find(item => item.id === savedWorkspaceId) ?? personalWorkspace : personalWorkspace;
      setActiveWorkspaceId(selectedWorkspace.id);
      const planExpiry = planData?.expires_at ? Date.parse(planData.expires_at) : null;
      const planActive = planData?.status === "active" || (planData?.status === "cancelled" && planExpiry !== null && Number.isFinite(planExpiry) && planExpiry > Date.now());
      setIsPlus(planData?.plan === "premium" && planActive && (planExpiry === null || planExpiry > Date.now()));
      if (preferenceData) {
        const saved = preferenceData as OrganizerPreferences;
        const savedOrder = validWidgetIds(saved.dashboard_widgets);
        setOrder([...savedOrder, ...defaultOrder.filter(id => !savedOrder.includes(id))]);
        setHidden(validWidgetIds(saved.hidden_widgets));
        setCustomized(Boolean(saved.is_customized));
      } else { setOrder(workspaceToolOrder(selectedWorkspace, profileContext)); setHidden([]); setCustomized(false); }
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "No pudimos cargar la configuración del Organizador.");
    } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { try { const saved = window.localStorage.getItem("finance-track-organizer-favorites"); if (saved) setFavorites(validWidgetIds(JSON.parse(saved))); } catch { /* Preferencias locales opcionales. */ } finally { setFavoritesLoaded(true); } }, []);
  useEffect(() => { if (!favoritesLoaded) return; try { window.localStorage.setItem("finance-track-organizer-favorites", JSON.stringify(favorites)); } catch { /* El panel sigue funcionando sin almacenamiento local. */ } }, [favorites, favoritesLoaded]);

  const activeWorkspace = workspaces.find(item => item.id === activeWorkspaceId) ?? workspaces[0] ?? null;
  const activeKind = workspaceKind(activeWorkspace);
  const recommendedOrder = workspaceDefaults[activeKind];
  const currentToolOrder = customized ? [...order.filter(id => recommendedOrder.includes(id)), ...recommendedOrder.filter(id => !order.includes(id))] : recommendedOrder;
  const visibleWidgets = useMemo(() => {
    const baseOrder = customized ? order : recommendedOrder;
    const allowedOrder = [...baseOrder.filter(id => recommendedOrder.includes(id)), ...recommendedOrder.filter(id => !baseOrder.includes(id))];
    return allowedOrder.filter(id => !hidden.includes(id));
  }, [order, hidden, customized, recommendedOrder]);
  const filteredWidgets = useMemo(() => visibleWidgets.filter(id =>
    filter === "all" || (filter === "favorites" ? favorites.includes(id) : widgetCategories[id].includes(filter))
  ), [visibleWidgets, filter, favorites]);
  useEffect(() => {
    if (!activeWorkspaceId) return;
    let cancelled = false;
    const now = new Date();
    const today = [now.getFullYear(),String(now.getMonth()+1).padStart(2,"0"),String(now.getDate()).padStart(2,"0")].join("-");
    const month = today.slice(0,7)+"-01";
    const count = async (query: PromiseLike<{count:number|null;error:unknown}>) => { const result=await query; return result.error ? null : (result.count ?? 0); };
    void Promise.all([
      count(supabase.from("finance_organizer_tasks").select("id",{count:"exact",head:true}).eq("workspace_id",activeWorkspaceId).in("status",["pending","in_progress"])),
      count(supabase.from("finance_organizer_calendar_events").select("id",{count:"exact",head:true}).eq("workspace_id",activeWorkspaceId).eq("status","pending").gte("due_date",today)),
      count(supabase.from("finance_organizer_budgets").select("id",{count:"exact",head:true}).eq("workspace_id",activeWorkspaceId).eq("month_start",month)),
      count(supabase.from("finance_organizer_clients").select("id",{count:"exact",head:true}).eq("workspace_id",activeWorkspaceId).eq("status","active")),
      count(supabase.from("finance_organizer_projects").select("id",{count:"exact",head:true}).eq("workspace_id",activeWorkspaceId).eq("status","active")),
      count(supabase.from("finance_organizer_recurring_rules").select("id",{count:"exact",head:true}).eq("workspace_id",activeWorkspaceId).eq("is_active",true)),
      count(supabase.from("finance_organizer_suppliers").select("id",{count:"exact",head:true}).eq("workspace_id",activeWorkspaceId).eq("status","active")),
      count(supabase.from("finance_organizer_business_accounts").select("id",{count:"exact",head:true}).eq("workspace_id",activeWorkspaceId).eq("status","open")),
      count(supabase.from("finance_organizer_stock_products").select("id",{count:"exact",head:true}).eq("workspace_id",activeWorkspaceId).eq("status","active"))
    ]).then(([tasks,calendar,budgets,clients,projects,recurrences,suppliers,accounts,stock]) => {
      if(cancelled)return;
      setPreviews({
        notes:"Notas del espacio activo",
        tasks:tasks===null?"Tareas disponibles":tasks+" pendientes",
        calendar:calendar===null?"Agenda disponible":calendar+" pendientes",
        budgets:budgets===null?"Presupuestos del mes":budgets+" activos este mes",
        work:[clients===null?null:clients+" clientes",projects===null?null:projects+" proyectos"].filter(Boolean).join(" · ")||"Actividad profesional",
        operations:suppliers===null?"Proveedores":suppliers+" proveedores activos",
        accounts:accounts===null?"Cuentas empresariales":accounts+" cuentas abiertas",
        recurrences:recurrences===null?"Reglas recurrentes":recurrences+" reglas activas",
        overview:"Datos del espacio activo",
        stock:stock===null?"Inventario del espacio":stock+" productos"
      });
    });
    return () => {cancelled=true;};
  },[activeWorkspaceId]);

  const moveWidget = (id: WidgetId, direction: -1 | 1) => {
    setOrder(current => {
      const allowed = [...current.filter(item => recommendedOrder.includes(item)), ...recommendedOrder.filter(item => !current.includes(item))];
      const index = allowed.indexOf(id); const target = index + direction;
      if (index < 0 || target < 0 || target >= allowed.length) return current;
      const next = [...allowed]; [next[index], next[target]] = [next[target], next[index]]; return next;
    });
    setCustomized(true);
  };
  const toggleWidget = (id: WidgetId) => { setHidden(current => current.includes(id) ? current.filter(item => item !== id) : [...current, id]); setCustomized(true); };
  const save = async () => {
    setSaving(true); setError(""); setNotice("");
    try {
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError || !userData.user) throw new Error("Tu sesión venció. Volvé a iniciar sesión.");
      const { error: saveError } = await supabase.from("finance_organizer_preferences").upsert({
        user_id: userData.user.id, dashboard_widgets: order, hidden_widgets: hidden, is_customized: customized, active_workspace_id: activeWorkspaceId, updated_at: new Date().toISOString(),
      }, { onConflict: "user_id" });
      if (saveError) throw saveError;
      setNotice("Tu espacio de trabajo quedó guardado en tu cuenta."); setEditing(false);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "No pudimos guardar tus preferencias.");
    } finally { setSaving(false); }
  };
  const reset = () => { setOrder(workspaceToolOrder(activeWorkspace, profile)); setHidden([]); setCustomized(false); setNotice("Se restauró la distribución recomendada para este espacio. Guardá los cambios para conservarla."); };
  const canCreateBusinessWorkspace = isPlus || !workspaces.some(item => item.workspace_type === "business");
  const deleteWorkspace = async () => {
    if (!activeWorkspace || workspaces.length <= 1 || deletingWorkspace) return;
    const label = activeWorkspace.workspace_type === "personal" ? "Personal" : activeWorkspace.name;
    const confirmed = window.confirm("¿Eliminar definitivamente el espacio «" + label + "»? Se borrarán también sus tareas, notas, movimientos vinculados, proyectos, clientes, proveedores, presupuestos, reglas y eventos. Las cuentas financieras no se eliminarán. Esta acción no se puede deshacer.");
    if (!confirmed) return;
    setDeletingWorkspace(true); setError(""); setNotice("");
    try {
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError || !userData.user) throw new Error("Tu sesión venció. Volvé a iniciar sesión.");
      const fallback = workspaces.find(item => item.id !== activeWorkspace.id);
      if (!fallback) throw new Error("Debe quedar al menos un espacio en tu Organizador.");
      const { error: deleteError } = await supabase.rpc("delete_finance_organizer_workspace", { p_workspace_id: activeWorkspace.id });
      if (deleteError) throw deleteError;
      setWorkspaces(current => current.filter(item => item.id !== activeWorkspace.id));
      setActiveWorkspaceId(fallback.id); setActiveSection(null); setEditing(false);
      const { error: preferenceError } = await supabase.from("finance_organizer_preferences").upsert({ user_id: userData.user.id, active_workspace_id: fallback.id, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
      if (preferenceError) setError("El espacio se eliminó, pero no pudimos guardar el espacio activo. " + preferenceError.message);
      else setNotice("Espacio eliminado.");
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "No pudimos eliminar el espacio.");
    } finally { setDeletingWorkspace(false); }
  };
  const selectWorkspace = async (workspaceId: string) => {
    setActiveWorkspaceId(workspaceId); setActiveSection(null); setError(""); setNotice("");
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) { setError("Tu sesión venció. Volvé a iniciar sesión."); return; }
    const { error: preferenceError } = await supabase.from("finance_organizer_preferences").upsert({ user_id: userData.user.id, active_workspace_id: workspaceId, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
    if (preferenceError) setError("No pudimos guardar el espacio seleccionado. " + preferenceError.message);
  };
  const createBusinessWorkspace = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setSaving(true); setError(""); setNotice("");
    const { data: userData, error: userError } = await supabase.auth.getUser();
    if (userError || !userData.user) { setError("Tu sesión venció. Volvé a iniciar sesión."); setSaving(false); return; }
    const { data, error: insertError } = await supabase.from("finance_organizer_workspaces").insert({ user_id: userData.user.id, name: workspaceForm.name.trim(), workspace_type: "business", business_profile: workspaceForm.business_profile, description: workspaceForm.description.trim() || null }).select("id,name,workspace_type,business_profile,description,is_default").single();
    if (insertError) {
      const limitReached = insertError.message.includes("ORGANIZER_FREE_LIMIT: business_workspaces");
      setError(limitReached ? "El plan Free permite un espacio empresarial. FINANCE PLUS habilita espacios empresariales adicionales." : "No pudimos crear el espacio. " + insertError.message);
    } else {
      const created = data as OrganizerWorkspaceRecord;
      setWorkspaces(current => [...current, created]); setActiveWorkspaceId(created.id); setShowWorkspaceForm(false);
      setOrder(workspaceToolOrder(created, profile)); setHidden([]); setCustomized(false); setFilter("all");
      setWorkspaceForm({ name: "", business_profile: "freelancer", description: "" });
      const { error: preferenceError } = await supabase.from("finance_organizer_preferences").upsert({ user_id: userData.user.id, active_workspace_id: created.id, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
      if (preferenceError) setError("El espacio se creó, pero no pudimos guardar la selección. " + preferenceError.message);
      else setNotice("Espacio empresarial creado. Ya podés organizar esta actividad por separado.");
    }
    setSaving(false);
  };
  if (loading) return <div className="organizer-state">Preparando tu espacio de organización…</div>;

  return <div className="organizer-workspace">
    <section className="organizer-workspace-switcher" id="organizer-spaces">
      <div className="organizer-workspace-switcher-controls">
        <label className="organizer-workspace-select-label"><span>Espacio</span>
          <select value={activeWorkspaceId} onChange={event => void selectWorkspace(event.target.value)} aria-label="Cambiar espacio activo">
            {workspaces.map(item => <option key={item.id} value={item.id}>{item.workspace_type === "personal" ? "Personal" : item.name + " · " + (item.business_profile === "freelancer" ? "Freelancer" : item.business_profile === "venture" ? "Emprendimiento" : "Empresa")}</option>)}
          </select>
        </label>
        <button type="button" className="organizer-secondary-button organizer-new-space-button" disabled={!canCreateBusinessWorkspace} onClick={() => setShowWorkspaceForm(value => !value)}>{showWorkspaceForm ? "Cerrar" : "+ Nuevo espacio"}</button>
      </div>
      <div className="organizer-workspace-meta"><span className="organizer-plan-label">{isPlus ? "FINANCE PLUS" : "FINANCE FREE"}</span></div>
      {activeWorkspace?.workspace_type === "business" && <p className="organizer-workspace-context">Estás trabajando en <strong>{activeWorkspace.name}</strong>. Este panel está configurado para {activeKind === "freelancer" ? "trabajo independiente" : "gestión empresarial"}.</p>}
      {workspaces.length > 1 && <button type="button" className="organizer-delete-space-button" onClick={() => void deleteWorkspace()} disabled={deletingWorkspace}>{deletingWorkspace ? "Eliminando…" : "Eliminar este espacio"}</button>}
      {showWorkspaceForm && <form className="organizer-workspace-form" onSubmit={createBusinessWorkspace}>
        <label>Nombre del espacio<input required maxLength={100} value={workspaceForm.name} onChange={event => setWorkspaceForm(current => ({ ...current, name: event.target.value }))} placeholder="Ej. Estudio creativo, Mi emprendimiento" /></label>
        <div className="organizer-form-grid">
          <label>Tipo de actividad<select value={workspaceForm.business_profile} onChange={event => setWorkspaceForm(current => ({ ...current, business_profile: event.target.value as "freelancer" | "venture" | "company" }))}><option value="freelancer">Freelancer / autónomo</option><option value="venture">Emprendimiento</option><option value="company">Empresa</option></select></label>
          <label>Descripción (opcional)<input maxLength={240} value={workspaceForm.description} onChange={event => setWorkspaceForm(current => ({ ...current, description: event.target.value }))} placeholder="Actividad o rubro" /></label>
        </div>
        <div className="organizer-editor-footer"><button type="button" className="organizer-secondary-button" onClick={() => setShowWorkspaceForm(false)}>Cancelar</button><button type="submit" className="organizer-primary-button" disabled={saving}>{saving ? "Creando…" : "Crear espacio"}</button></div>
      </form>}
    </section>
    {editing && <section className="organizer-editor">
      <div className="organizer-section-heading"><div><h3>Personalizá tu panel</h3><p>Ordená las tarjetas y elegí cuáles querés mostrar primero.</p></div><button type="button" className="organizer-text-button" onClick={reset}>Restaurar sugerencia</button></div>
      <div className="organizer-editor-list">{currentToolOrder.map((id, index) => {
        const item = widgetCopy(id, activeKind);
        return <div className="organizer-editor-row" key={id}>
          <label className="organizer-editor-label"><input type="checkbox" checked={!hidden.includes(id)} onChange={() => toggleWidget(id)} /><span><strong>{item.title}</strong><small>{item.description}</small></span></label>
          <div className="organizer-order-actions"><button type="button" aria-label={"Mover " + item.title + " hacia arriba"} disabled={index === 0} onClick={() => moveWidget(id, -1)}>↑</button><button type="button" aria-label={"Mover " + item.title + " hacia abajo"} disabled={index === currentToolOrder.length - 1} onClick={() => moveWidget(id, 1)}>↓</button></div>
        </div>;
      })}</div>
      <div className="organizer-editor-footer"><button type="button" className="organizer-secondary-button" onClick={reset}>Restablecer</button><button type="button" className="organizer-primary-button" disabled={saving} onClick={() => void save()}>{saving ? "Guardando…" : "Guardar preferencias"}</button></div>
    </section>}
    {error && <p className="organizer-message organizer-error" role="alert">{error}</p>}
    {notice && <p className="organizer-message organizer-success" role="status">{notice}</p>}
    <section className="organizer-dashboard-section">
      <div className="organizer-section-heading" id="organizer-dashboard"><div><h3>Tu panel</h3><p>Elegí una herramienta para abrirla.</p></div><div className="organizer-dashboard-heading-actions"><button className="organizer-text-button" type="button" onClick={() => { if (!editing && !customized) setOrder(recommendedOrder); setEditing(value => !value); }}>{editing ? "Cerrar edición" : "Personalizar"}</button><span className="organizer-plan-label">FREE + PLUS</span></div></div>
      <div className="organizer-tool-filters">
        <div className="organizer-filter-chips" role="group" aria-label="Filtrar herramientas">
          {([{id:"all",label:"Todo"},{id:"finance",label:"Finanzas"},{id:"activity",label:"Actividad"},{id:"productivity",label:"Productividad"},{id:"favorites",label:"Favoritos"}] as const).map(item => <button key={item.id} type="button" className={filter===item.id?"active":""} aria-pressed={filter===item.id} onClick={() => setFilter(item.id)}>{item.label}{item.id==="favorites" ? " · " + favorites.length : ""}</button>)}
        </div>
      </div>
      {filteredWidgets.length ? <div className="organizer-widget-grid">
        {filteredWidgets.map(id => {
          const item = widgetDefinitions.find(widget => widget.id === id)!;
          const expanded = activeSection === id;
          return <div className={"organizer-widget-item" + (expanded ? " expanded" : "")} key={id}>
            <button type="button" className={"organizer-widget-card" + (expanded ? " active" : "")} onClick={() => setActiveSection(current => current === id ? null : id)} aria-expanded={expanded}>
              <span className="organizer-widget-topline"><span className="organizer-widget-title-group"><span className="organizer-widget-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{widgetIconPaths[id].map((path,index)=><path key={index} d={path}/>)}</svg></span><span>{item.title}</span></span><span className="organizer-widget-chevron" aria-hidden="true">{expanded ? "−" : "›"}</span></span>
              <span className="organizer-widget-preview">{previews[id] ?? "Consultando datos…"}</span>
              <span className="organizer-widget-description">{item.description}</span>
            </button>
            <button type="button" className={"organizer-widget-favorite" + (favorites.includes(id)?" active":"")} onClick={() => setFavorites(current => current.includes(id)?current.filter(value=>value!==id):[...current,id])} aria-label={favorites.includes(id)?"Quitar de favoritos":"Agregar a favoritos"} aria-pressed={favorites.includes(id)}>★</button>
            {expanded && <section className="organizer-section-detail">
              <div className="organizer-section-detail-heading"><div><p>{item.detail}</p></div><button type="button" className="organizer-text-button organizer-back-to-panel" onClick={() => { setActiveSection(null); document.getElementById("organizer-dashboard")?.scrollIntoView({behavior:"smooth",block:"start"}); }}>← Volver a Organizador</button></div>
              {id === "notes" ? <OrganizerNotes workspaceId={activeWorkspaceId} /> : id === "tasks" ? <OrganizerTasks workspaceId={activeWorkspaceId} /> : id === "calendar" ? <OrganizerCalendar workspaceId={activeWorkspaceId} /> : id === "budgets" ? <OrganizerBudgets workspaceId={activeWorkspaceId} workspaceType={activeWorkspace?.workspace_type ?? "personal"} /> : id === "work" ? <><OrganizerWork workspaceId={activeWorkspaceId} workspaceType={activeWorkspace?.workspace_type ?? "personal"} />{activeKind === "enterprise" && <OrganizerBusinessOperations workspaceId={activeWorkspaceId} businessProfile={activeWorkspace?.business_profile ?? null} />}</> : id === "operations" ? <OrganizerBusinessOperations workspaceId={activeWorkspaceId} businessProfile={activeWorkspace?.business_profile ?? null} /> : id === "accounts" ? <OrganizerBusinessAccounts workspaceId={activeWorkspaceId} />  : id === "recurrences" ? <OrganizerRecurrences workspaceId={activeWorkspaceId} /> : id === "stock" ? <OrganizerStock workspaceId={activeWorkspaceId} currency={profile?.default_currency ?? profile?.currency ?? "ARS"} /> : <OrganizerOverview workspaceId={activeWorkspaceId} workspaceType={activeWorkspace?.workspace_type ?? "personal"} />}
            </section>}
          </div>;
        })}
      </div> : <div className="organizer-empty">{filter!=="all" ? "No hay herramientas en esta categoría." : "Ocultaste todas las tarjetas. Entrá en «Personalizar» para volver a mostrarlas."}</div>}
    </section>
  </div>;
}
