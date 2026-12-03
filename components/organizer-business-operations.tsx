"use client";

import { type FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { getOrganizerLimitMessage } from "@/lib/organizer/limit-messages";

type Supplier = { id: string; name: string; email: string | null; phone: string | null; category: string; status: "active" | "archived" };
type Client = { id: string; name: string; status: "active" | "archived" };
type Project = { id: string; title: string; currency: string; status: string };
type Movement = {
  id: string; type: "income" | "expense"; description: string; amount: number; currency: string;
  movement_date: string; category: string; organizer_project_id: string | null;
  organizer_client_id: string | null; organizer_supplier_id: string | null;
};
const currencies = ["ARS", "USD", "EUR", "BRL", "UYU", "CLP", "MXN"];
const incomeCategories = ["Ventas", "Servicios", "Honorarios", "Comisiones", "Otros ingresos"];
const expenseCategories = ["Alquiler", "Servicios", "Herramientas y software", "Materiales", "Transporte", "Marketing", "Impuestos y tasas", "Sueldos y honorarios", "Otros gastos"];
const today = () => { const d = new Date(); return [d.getFullYear(), String(d.getMonth()+1).padStart(2,"0"), String(d.getDate()).padStart(2,"0")].join("-"); };
const money = (value: number, currency: string) => { try { return new Intl.NumberFormat("es-AR", { style: "currency", currency, maximumFractionDigits: 2 }).format(value); } catch { return value.toLocaleString("es-AR") + " " + currency; } };

export default function OrganizerBusinessOperations({ workspaceId, businessProfile }: { workspaceId: string; businessProfile: "freelancer" | "venture" | "company" | null }) {
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [movements, setMovements] = useState<Movement[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [showSupplierForm, setShowSupplierForm] = useState(false);
  const [showMovementForm, setShowMovementForm] = useState(false);
  const [supplierForm, setSupplierForm] = useState({ name: "", email: "", phone: "", category: "General", notes: "" });
  const [movementForm, setMovementForm] = useState({
    type: "expense" as "income" | "expense", description: "", amount: "", currency: "ARS",
    movement_date: today(), category: "Otros gastos", organizer_project_id: "", organizer_client_id: "", organizer_supplier_id: "",
  });

  const load = useCallback(async () => {
    setLoading(true); setError("");
    const { data: auth, error: authError } = await supabase.auth.getUser();
    if (authError || !auth.user) { setError("No pudimos verificar tu sesión."); setLoading(false); return; }
    const [supplierResult, clientResult, projectResult, movementResult] = await Promise.all([
      supabase.from("finance_organizer_suppliers").select("id,name,email,phone,category,status").eq("user_id", auth.user.id).eq("workspace_id", workspaceId).order("name"),
      supabase.from("finance_organizer_clients").select("id,name,status").eq("user_id", auth.user.id).eq("workspace_id", workspaceId).order("name"),
      supabase.from("finance_organizer_projects").select("id,title,currency,status").eq("user_id", auth.user.id).eq("workspace_id", workspaceId).order("title"),
      supabase.from("finance_organizer_business_movements").select("id,type,description,amount,currency,movement_date,category,organizer_project_id,organizer_client_id,organizer_supplier_id").eq("user_id", auth.user.id).eq("workspace_id", workspaceId).order("movement_date", { ascending: false }).limit(100),
    ]);
    const failed = [supplierResult, clientResult, projectResult, movementResult].find(result => result.error);
    if (failed?.error) {
      setError("No pudimos cargar las operaciones empresariales. " + failed.error.message);
      setLoading(false); return;
    }
    setSuppliers((supplierResult.data ?? []) as Supplier[]);
    setClients((clientResult.data ?? []) as Client[]);
    setProjects((projectResult.data ?? []) as Project[]);
    setMovements((movementResult.data ?? []) as Movement[]);
    setLoading(false);
  }, [workspaceId]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    setShowSupplierForm(false); setShowMovementForm(false);
    setMovementForm({ type: "expense", description: "", amount: "", currency: "ARS", movement_date: today(), category: "Otros gastos", organizer_project_id: "", organizer_client_id: "", organizer_supplier_id: "" });
  }, [workspaceId]);

  const createSupplier = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setSaving(true); setError(""); setNotice("");
    const { data: auth, error: authError } = await supabase.auth.getUser();
    if (authError || !auth.user) { setError("Tu sesión venció. Volvé a iniciar sesión."); setSaving(false); return; }
    const { error: insertError } = await supabase.from("finance_organizer_suppliers").insert({
      user_id: auth.user.id, workspace_id: workspaceId, name: supplierForm.name.trim(),
      email: supplierForm.email.trim() || null, phone: supplierForm.phone.trim() || null,
      category: supplierForm.category.trim() || "General", notes: supplierForm.notes.trim() || null,
    });
    if (insertError) setError(getOrganizerLimitMessage(insertError.message) ?? ("No pudimos guardar el proveedor. " + insertError.message));
    else {
      setSupplierForm({ name: "", email: "", phone: "", category: "General", notes: "" });
      setShowSupplierForm(false); setNotice("Proveedor guardado en este espacio empresarial."); await load();
    }
    setSaving(false);
  };

  const saveMovement = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setSaving(true); setError(""); setNotice("");
    const amount = Number(movementForm.amount);
    if (!Number.isFinite(amount) || amount <= 0) { setError("El importe debe ser mayor que cero."); setSaving(false); return; }
    if (movementForm.type === "expense" && movementForm.organizer_client_id) { setError("Un gasto puede asociarse a un proveedor, no a un cliente."); setSaving(false); return; }
    if (movementForm.type === "income" && movementForm.organizer_supplier_id) { setError("Un ingreso puede asociarse a un cliente, no a un proveedor."); setSaving(false); return; }
    const { data: auth, error: authError } = await supabase.auth.getUser();
    if (authError || !auth.user) { setError("Tu sesión venció. Volvé a iniciar sesión."); setSaving(false); return; }
    const { error: insertError } = await supabase.from("finance_organizer_business_movements").insert({
      user_id: auth.user.id, workspace_id: workspaceId,
      organizer_project_id: movementForm.organizer_project_id || null,
      organizer_client_id: movementForm.type === "income" ? movementForm.organizer_client_id || null : null,
      organizer_supplier_id: movementForm.type === "expense" ? movementForm.organizer_supplier_id || null : null,
      type: movementForm.type, description: movementForm.description.trim(), amount,
      currency: movementForm.currency, movement_date: movementForm.movement_date, category: movementForm.category,
    });
    if (insertError) setError("No pudimos registrar la operación. " + insertError.message);
    else {
      setMovementForm({ type: "expense", description: "", amount: "", currency: "ARS", movement_date: today(), category: "Otros gastos", organizer_project_id: "", organizer_client_id: "", organizer_supplier_id: "" });
      setShowMovementForm(false); setNotice("Operación registrada en el espacio empresarial, sin modificar tus cuentas personales."); await load();
    }
    setSaving(false);
  };

  const archiveSupplier = async (supplier: Supplier) => {
    setError(""); setNotice("");
    const { error: updateError } = await supabase.from("finance_organizer_suppliers").update({ status: "archived", updated_at: new Date().toISOString() }).eq("id", supplier.id).eq("workspace_id", workspaceId);
    if (updateError) setError("No pudimos archivar el proveedor. " + updateError.message);
    else { setNotice("Proveedor archivado. Su historial de operaciones se conserva."); await load(); }
  };

  const currentMonth = today().slice(0, 7);
  const monthRows = useMemo(() => movements.filter(item => item.movement_date.slice(0, 7) === currentMonth), [movements, currentMonth]);
  const currenciesInMonth = [...new Set(monthRows.map(item => item.currency))];
  const totals = currenciesInMonth.map(currency => ({
    currency,
    income: monthRows.filter(item => item.currency === currency && item.type === "income").reduce((sum, item) => sum + Number(item.amount), 0),
    expenses: monthRows.filter(item => item.currency === currency && item.type === "expense").reduce((sum, item) => sum + Number(item.amount), 0),
  }));
  const activeSuppliers = suppliers.filter(item => item.status === "active");
  const clientNames = new Map(clients.map(item => [item.id, item.name]));
  const supplierNames = new Map(suppliers.map(item => [item.id, item.name]));
  const projectNames = new Map(projects.map(item => [item.id, item.title]));
  const businessLabel = businessProfile === "freelancer" ? "Actividad profesional" : businessProfile === "venture" ? "Operaciones del emprendimiento" : "Operaciones de la empresa";

  if (loading) return <div className="organizer-state">Cargando operaciones empresariales…</div>;
  return <div className="organizer-business-operations">
    <div className="organizer-work-toolbar">
      <div><h4>{businessLabel}</h4><p>Ingresos y gastos generales, proveedores y actividad vinculada a proyectos.</p></div>
      <div className="organizer-calendar-actions">
        <button type="button" className="organizer-secondary-button" onClick={() => setShowSupplierForm(value => !value)}>{showSupplierForm ? "Cerrar" : "Nuevo proveedor"}</button>
        <button type="button" className="organizer-primary-button" onClick={() => setShowMovementForm(value => !value)}>{showMovementForm ? "Cerrar" : "Registrar operación"}</button>
      </div>
    </div>
    {error && <p className="organizer-message organizer-error" role="alert">{error}</p>}
    {notice && <p className="organizer-message organizer-success" role="status">{notice}</p>}
    {showSupplierForm && <form className="organizer-calendar-form" onSubmit={createSupplier}>
      <div className="organizer-calendar-form-heading"><strong>Agregar proveedor</strong><span>Registrá a quién le comprás productos o contratás servicios.</span></div>
      <label>Nombre o razón comercial<input required maxLength={120} value={supplierForm.name} onChange={e => setSupplierForm(v => ({ ...v, name: e.target.value }))} placeholder="Nombre del proveedor" /></label>
      <div className="organizer-form-grid">
        <label>Rubro<input maxLength={80} value={supplierForm.category} onChange={e => setSupplierForm(v => ({ ...v, category: e.target.value }))} placeholder="Ej. Tecnología, servicios" /></label>
        <label>Email (opcional)<input type="email" value={supplierForm.email} onChange={e => setSupplierForm(v => ({ ...v, email: e.target.value }))} /></label>
        <label>Teléfono (opcional)<input value={supplierForm.phone} onChange={e => setSupplierForm(v => ({ ...v, phone: e.target.value }))} /></label>
      </div>
      <label>Notas<textarea rows={2} value={supplierForm.notes} onChange={e => setSupplierForm(v => ({ ...v, notes: e.target.value }))} /></label>
      <div className="organizer-calendar-form-footer"><button type="button" className="organizer-secondary-button" onClick={() => setShowSupplierForm(false)}>Cancelar</button><button className="organizer-primary-button" disabled={saving}>{saving ? "Guardando…" : "Guardar proveedor"}</button></div>
    </form>}
    {showMovementForm && <form className="organizer-calendar-form" onSubmit={saveMovement}>
      <div className="organizer-calendar-form-heading"><strong>Registrar ingreso o gasto empresarial</strong><span>Podés vincularlo a un proyecto, cliente o proveedor. Si no corresponde, queda como operación general.</span></div>
      <div className="organizer-form-grid">
        <label>Tipo<select value={movementForm.type} onChange={e => setMovementForm(v => ({ ...v, type: e.target.value as "income" | "expense", category: e.target.value === "income" ? "Otros ingresos" : "Otros gastos", organizer_client_id: "", organizer_supplier_id: "" }))}><option value="income">Ingreso</option><option value="expense">Gasto</option></select></label>
        <label>Importe<input required type="number" min="0.01" step="0.01" value={movementForm.amount} onChange={e => setMovementForm(v => ({ ...v, amount: e.target.value }))} /></label>
        <label>Moneda<select value={movementForm.currency} onChange={e => setMovementForm(v => ({ ...v, currency: e.target.value }))}>{currencies.map(c => <option key={c}>{c}</option>)}</select></label>
        <label>Fecha<input required type="date" value={movementForm.movement_date} onChange={e => setMovementForm(v => ({ ...v, movement_date: e.target.value }))} /></label>
        <label>Categoría<select value={movementForm.category} onChange={e => setMovementForm(v => ({ ...v, category: e.target.value }))}>{(movementForm.type === "income" ? incomeCategories : expenseCategories).map(c => <option key={c}>{c}</option>)}</select></label>
        <label>Proyecto (opcional)<select value={movementForm.organizer_project_id} onChange={e => setMovementForm(v => ({ ...v, organizer_project_id: e.target.value, organizer_client_id: "" }))}><option value="">Operación general</option>{projects.filter(p => p.status === "active" || p.status === "paused").map(p => <option key={p.id} value={p.id}>{p.title}</option>)}</select></label>
        {movementForm.type === "income" && !movementForm.organizer_project_id ? <label>Cliente (opcional)<select value={movementForm.organizer_client_id} onChange={e => setMovementForm(v => ({ ...v, organizer_client_id: e.target.value }))}><option value="">Sin cliente asociado</option>{clients.filter(c => c.status === "active").map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label> : movementForm.type === "expense" ? <label>Proveedor (opcional)<select value={movementForm.organizer_supplier_id} onChange={e => setMovementForm(v => ({ ...v, organizer_supplier_id: e.target.value }))}><option value="">Sin proveedor asociado</option>{activeSuppliers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label> : null}
      </div>
      <label>Descripción<input required maxLength={160} value={movementForm.description} onChange={e => setMovementForm(v => ({ ...v, description: e.target.value }))} placeholder={movementForm.type === "income" ? "Ej. Venta, servicio, anticipo" : "Ej. Alquiler, software, materiales"} /></label>
      <div className="organizer-calendar-form-footer"><button type="button" className="organizer-secondary-button" onClick={() => setShowMovementForm(false)}>Cancelar</button><button className="organizer-primary-button" disabled={saving}>{saving ? "Guardando…" : "Guardar operación"}</button></div>
    </form>}
    <div className="organizer-work-summary">
      <article><span>Proveedores activos</span><strong>{activeSuppliers.length}</strong></article>
      <article><span>Operaciones del mes</span><strong>{monthRows.length}</strong></article>
      <article><span>Proyectos vinculables</span><strong>{projects.filter(p => p.status === "active" || p.status === "paused").length}</strong></article>
    </div>
    <section className="organizer-overview-panel">
      <div className="organizer-section-heading"><div><h5>Resultado operativo del mes</h5><p>Importes registrados, separados por moneda.</p></div></div>
      {totals.length ? <div className="organizer-overview-kpis">{totals.map(item => <article key={item.currency}><span>{item.currency} · Ingresos / gastos</span><strong>{money(item.income, item.currency)} / {money(item.expenses, item.currency)}</strong><small>Resultado: {money(item.income - item.expenses, item.currency)}</small></article>)}</div> : <p className="organizer-overview-empty">Todavía no hay operaciones registradas este mes.</p>}
    </section>
    <section className="organizer-business-suppliers">
      <div className="organizer-section-heading"><div><h5>Proveedores</h5><p>Contactos comerciales de este espacio.</p></div><span>{activeSuppliers.length} activos</span></div>
      {suppliers.length ? <div className="organizer-work-ledger">{suppliers.map(supplier => <div key={supplier.id}>
        <span><strong>{supplier.name}</strong><small>{supplier.category}{supplier.email ? " · " + supplier.email : ""}{supplier.phone ? " · " + supplier.phone : ""}{supplier.status === "archived" ? " · Archivado" : ""}</small></span>
        {supplier.status === "active" && <button type="button" className="organizer-text-button" onClick={() => void archiveSupplier(supplier)}>Archivar</button>}
      </div>)}</div> : <p className="organizer-overview-empty">Todavía no registraste proveedores.</p>}
    </section>
    <section className="organizer-business-ledger">
      <div className="organizer-section-heading"><div><h5>Registro de operaciones</h5><p>Los últimos movimientos de ingresos y gastos empresariales.</p></div></div>
      {movements.length ? <div className="organizer-work-ledger">{movements.map(item => <div key={item.id}>
        <span><strong>{item.description}</strong><small>{item.category} · {new Date(item.movement_date + "T12:00:00").toLocaleDateString("es-AR")} · {item.organizer_project_id ? projectNames.get(item.organizer_project_id) ?? "Proyecto" : "General"}{item.organizer_supplier_id ? " · " + (supplierNames.get(item.organizer_supplier_id) ?? "Proveedor") : ""}{item.organizer_client_id ? " · " + (clientNames.get(item.organizer_client_id) ?? "Cliente") : ""}</small></span>
        <strong className={item.type}>{item.type === "income" ? "+" : "−"} {money(Number(item.amount), item.currency)}</strong>
      </div>)}</div> : <p className="organizer-overview-empty">Todavía no hay operaciones empresariales registradas.</p>}
    </section>
    <p className="organizer-calendar-footnote">Este registro es independiente de Movimientos personales. Los importes no se convierten automáticamente ni modifican saldos de cuentas personales.</p>
  </div>;
}
