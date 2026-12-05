"use client";

import { type FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { getOrganizerLimitMessage } from "@/lib/organizer/limit-messages";

type Client = { id: string; name: string; email: string | null; phone: string | null; status: "active" | "archived" };
type Project = {
  id: string; client_id: string | null; title: string; description: string | null; status: "active" | "completed" | "paused" | "cancelled";
  currency: string; agreed_amount: number | null; start_date: string | null; end_date: string | null; payment_due_date: string | null;
  client?: { name: string } | null;
};
type Account = { id: string; name: string; currency: string };
type Movement = { id: string; organizer_project_id: string | null; type: "income" | "expense"; amount: number; currency: string; description: string; movement_date: string };
const currencies = ["ARS", "USD", "EUR", "BRL", "UYU", "CLP", "MXN"];
const today = () => { const d = new Date(); return [d.getFullYear(), String(d.getMonth()+1).padStart(2,"0"), String(d.getDate()).padStart(2,"0")].join("-"); };
const money = (value: number, currency: string) => {
  try { return new Intl.NumberFormat("es-AR", { style: "currency", currency, maximumFractionDigits: 2 }).format(value); }
  catch { return value.toLocaleString("es-AR") + " " + currency; }
};
const statusLabels: Record<Project["status"], string> = { active: "En curso", completed: "Terminado", paused: "Pausado", cancelled: "Cancelado" };

export default function OrganizerWork({ workspaceId, workspaceType }: { workspaceId: string; workspaceType: "personal" | "business" }) {
  const [clients, setClients] = useState<Client[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [movements, setMovements] = useState<Movement[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [showClientForm, setShowClientForm] = useState(false);
  const [showProjectForm, setShowProjectForm] = useState(false);
  const [selectedProject, setSelectedProject] = useState("");
  const [showMovementForm, setShowMovementForm] = useState(false);
  const [clientForm, setClientForm] = useState({ name: "", email: "", phone: "", notes: "" });
  const [projectForm, setProjectForm] = useState({ title: "", client_id: "", description: "", currency: "ARS", agreed_amount: "", start_date: today(), payment_due_date: "" });
  const [movementForm, setMovementForm] = useState({ type: "income" as "income" | "expense", description: "", amount: "", currency: "ARS", movement_date: today(), account_id: "" });

  const load = useCallback(async () => {
    setLoading(true); setError("");
    const [clientResult, projectResult] = await Promise.all([
      supabase.from("finance_organizer_clients").select("id,name,email,phone,status").eq("workspace_id", workspaceId).order("name"),
      supabase.from("finance_organizer_projects").select("id,client_id,title,description,status,currency,agreed_amount,start_date,end_date,payment_due_date,client:finance_organizer_clients!finance_organizer_projects_client_workspace_fk(name)").eq("workspace_id", workspaceId).order("created_at", { ascending: false }),
    ]);
    const accountResult = workspaceType === "personal"
      ? await supabase.from("financial_accounts").select("id,name,currency").eq("is_archived", false).order("name")
      : { data: [], error: null };
    if (clientResult.error || projectResult.error || accountResult.error) {
      const issue = clientResult.error || projectResult.error || accountResult.error;
      setError("No pudimos cargar la actividad laboral. " + issue!.message);
      setClients([]); setProjects([]); setLoading(false); return;
    }
    const nextProjects = (projectResult.data ?? []) as unknown as Project[];
    setClients((clientResult.data ?? []) as Client[]);
    setProjects(nextProjects);
    setAccounts(workspaceType === "personal" ? (accountResult.data ?? []) as Account[] : []);
    const ids = nextProjects.map(project => project.id);
    if (ids.length) {
      const movementResult = workspaceType === "business"
        ? await supabase.from("finance_organizer_business_movements")
          .select("id,organizer_project_id,type,amount,currency,description,movement_date")
          .in("organizer_project_id", ids).eq("workspace_id", workspaceId)
        : await supabase.from("movements")
          .select("id,organizer_project_id,type,amount,currency,description,movement_date")
          .in("organizer_project_id", ids).eq("workspace_id", workspaceId);
      if (movementResult.error) setError("Los proyectos cargaron, pero no pudimos consultar sus movimientos. " + movementResult.error.message);
      else setMovements((movementResult.data ?? []) as Movement[]);
    } else setMovements([]);
    setLoading(false);
  }, [workspaceId, workspaceType]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    setSelectedProject("");
    setShowMovementForm(false);
    setMovementForm({ type: "income", description: "", amount: "", currency: "ARS", movement_date: today(), account_id: "" });
  }, [workspaceId, workspaceType]);

  const createClient = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setSaving(true); setError(""); setNotice("");
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) { setError("Tu sesión venció. Volvé a iniciar sesión."); setSaving(false); return; }
    const { error: insertError } = await supabase.from("finance_organizer_clients").insert({
      user_id: auth.user.id, workspace_id: workspaceId, name: clientForm.name.trim(), email: clientForm.email.trim() || null,
      phone: clientForm.phone.trim() || null, notes: clientForm.notes.trim() || null,
    });
    if (insertError) setError(getOrganizerLimitMessage(insertError.message) ?? ("No pudimos guardar el cliente. " + insertError.message));
    else { setClientForm({ name: "", email: "", phone: "", notes: "" }); setShowClientForm(false); setNotice("Cliente guardado."); await load(); }
    setSaving(false);
  };

  const createProject = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setSaving(true); setError(""); setNotice("");
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) { setError("Tu sesión venció. Volvé a iniciar sesión."); setSaving(false); return; }
    const agreed = projectForm.agreed_amount.trim() ? Number(projectForm.agreed_amount) : null;
    if (agreed !== null && (!Number.isFinite(agreed) || agreed < 0)) { setError("Ingresá un importe válido."); setSaving(false); return; }
    const { data, error: insertError } = await supabase.from("finance_organizer_projects").insert({
      user_id: auth.user.id, workspace_id: workspaceId, client_id: projectForm.client_id || null, title: projectForm.title.trim(),
      description: projectForm.description.trim() || null, currency: projectForm.currency, agreed_amount: agreed,
      start_date: projectForm.start_date || null, payment_due_date: projectForm.payment_due_date || null,
    }).select("id").single();
    if (insertError) setError(getOrganizerLimitMessage(insertError.message) ?? ("No pudimos guardar el proyecto. " + insertError.message));
    else {
      if (projectForm.payment_due_date && agreed && agreed > 0) {
        const { error: calendarError } = await supabase.from("finance_organizer_calendar_events").insert({
          user_id: auth.user.id, workspace_id: workspaceId, title: "Cobro esperado · " + projectForm.title.trim(), event_type: "income",
          amount: agreed, currency: projectForm.currency, category: "Trabajo", due_date: projectForm.payment_due_date,
          notes: "Cobro estimado del proyecto. Al recibirlo, registralo en Movimientos y vinculalo al proyecto.",
        });
        if (calendarError) setNotice("Proyecto creado. No pudimos agregar el cobro esperado al Calendario: " + calendarError.message);
        else setNotice("Proyecto creado y cobro esperado agregado al Calendario.");
      } else setNotice("Proyecto creado.");
      setProjectForm({ title: "", client_id: "", description: "", currency: "ARS", agreed_amount: "", start_date: today(), payment_due_date: "" });
      setShowProjectForm(false); await load(); if (data?.id) setSelectedProject(data.id);
    }
    setSaving(false);
  };

  const addMovement = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setSaving(true); setError(""); setNotice("");
    const amount = Number(movementForm.amount);
    if (!Number.isFinite(amount) || amount <= 0) { setError("El importe debe ser mayor que cero."); setSaving(false); return; }
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) { setError("Tu sesión venció. Volvé a iniciar sesión."); setSaving(false); return; }
    const movementPayload = {
      user_id: auth.user.id, workspace_id: workspaceId, organizer_project_id: selectedProject, type: movementForm.type,
      description: movementForm.description.trim(), amount, currency: movementForm.currency,
      movement_date: movementForm.movement_date, category: "Trabajo",
    };
    const { error: insertError } = workspaceType === "business"
      ? await supabase.from("finance_organizer_business_movements").insert(movementPayload)
      : await supabase.from("movements").insert({ ...movementPayload, account_id: movementForm.account_id || null });
    if (insertError) setError("No pudimos registrar el movimiento. " + insertError.message);
    else { setMovementForm({ type: "income", description: "", amount: "", currency: "ARS", movement_date: today(), account_id: "" }); setShowMovementForm(false); setNotice(workspaceType === "personal" && movementForm.account_id ? "Movimiento registrado y vinculado. También aparece en Movimientos y actualiza el balance de la cuenta." : "Movimiento registrado y vinculado al espacio activo."); await load(); }
    setSaving(false);
  };

  const updateStatus = async (project: Project, status: Project["status"]) => {
    setError(""); setNotice("");
    const { error: updateError } = await supabase.from("finance_organizer_projects").update({ status, updated_at: new Date().toISOString() }).eq("id", project.id);
    if (updateError) setError(getOrganizerLimitMessage(updateError.message) ?? ("No pudimos actualizar el proyecto. " + updateError.message));
    else { setNotice("Estado del proyecto actualizado."); await load(); }
  };

  const deleteProject = async (project: Project) => {
    if (!window.confirm(`¿Eliminar el trabajo “${project.title}”? Los movimientos asociados se conservarán y quedarán sin vincular al proyecto. Los compromisos del Calendario se mantienen.`)) return;
    setSaving(true); setError(""); setNotice("");
    try {
      if (workspaceType === "business") {
        const { error: unlinkError } = await supabase.from("finance_organizer_business_movements")
          .update({ organizer_project_id: null })
          .eq("workspace_id", workspaceId).eq("organizer_project_id", project.id);
        if (unlinkError) throw unlinkError;
      }
      const { error: deleteError } = await supabase.from("finance_organizer_projects")
        .delete().eq("id", project.id).eq("workspace_id", workspaceId);
      if (deleteError) throw deleteError;
      if (selectedProject === project.id) setSelectedProject("");
      setNotice("Actividad laboral eliminada. Los movimientos financieros se conservaron.");
      await load();
    } catch (cause) {
      setError("No pudimos eliminar la actividad laboral. " + (cause instanceof Error ? cause.message : ""));
    } finally { setSaving(false); }
  };

  const deleteClient = async (client: Client) => {
    if (!window.confirm(`¿Eliminar el cliente “${client.name}”? Los proyectos y movimientos asociados se conservarán, pero quedarán sin cliente vinculado.`)) return;
    setSaving(true); setError(""); setNotice("");
    try {
      if (workspaceType === "business") {
        const { error: unlinkMovementError } = await supabase.from("finance_organizer_business_movements")
          .update({ organizer_client_id: null })
          .eq("workspace_id", workspaceId).eq("organizer_client_id", client.id);
        if (unlinkMovementError) throw unlinkMovementError;
      }
      const { error: unlinkProjectsError } = await supabase.from("finance_organizer_projects")
        .update({ client_id: null }).eq("workspace_id", workspaceId).eq("client_id", client.id);
      if (unlinkProjectsError) throw unlinkProjectsError;
      const { error: deleteError } = await supabase.from("finance_organizer_clients")
        .delete().eq("id", client.id).eq("workspace_id", workspaceId);
      if (deleteError) throw deleteError;
      setNotice("Cliente eliminado. Los proyectos y movimientos se conservaron.");
      await load();
    } catch (cause) {
      setError("No pudimos eliminar el cliente. " + (cause instanceof Error ? cause.message : ""));
    } finally { setSaving(false); }
  };

  const activeProjects = projects.filter(project => project.status === "active");
  const selected = projects.find(project => project.id === selectedProject) ?? null;
  const selectedMovements = movements.filter(item => item.organizer_project_id === selectedProject);
  const totals = useMemo(() => {
    const income = selectedMovements.filter(item => item.type === "income" && item.currency === selected?.currency).reduce((sum,item)=>sum+Number(item.amount),0);
    const expenses = selectedMovements.filter(item => item.type === "expense" && item.currency === selected?.currency).reduce((sum,item)=>sum+Number(item.amount),0);
    return { income, expenses, net: income-expenses };
  }, [selectedMovements, selected?.currency]);

  if (loading) return <div className="organizer-state">Cargando actividad laboral…</div>;
  return <div className="organizer-work">
    <div className="organizer-work-toolbar">
      <div><h4>Tu actividad laboral</h4><p>Clientes, proyectos, cobros y gastos profesionales.</p></div>
      <div className="organizer-calendar-actions">
        <button type="button" className="organizer-secondary-button" onClick={() => setShowClientForm(value=>!value)}>{showClientForm ? "Cerrar" : "Nuevo cliente"}</button>
        <button type="button" className="organizer-primary-button" onClick={() => setShowProjectForm(value=>!value)}>{showProjectForm ? "Cerrar" : "Nuevo proyecto"}</button>
      </div>
    </div>
    {error && <p className="organizer-message organizer-error" role="alert">{error}</p>}
    {notice && <p className="organizer-message organizer-success" role="status">{notice}</p>}
    {showClientForm && <form className="organizer-calendar-form" onSubmit={createClient}>
      <div className="organizer-calendar-form-heading"><strong>Agregar cliente</strong><span>Guardá los datos básicos para asociarlos a tus proyectos.</span></div>
      <label>Nombre o empresa<input required maxLength={120} value={clientForm.name} onChange={e=>setClientForm(v=>({...v,name:e.target.value}))} placeholder="Nombre del cliente" /></label>
      <div className="organizer-form-grid">
        <label>Email (opcional)<input type="email" value={clientForm.email} onChange={e=>setClientForm(v=>({...v,email:e.target.value}))} /></label>
        <label>Teléfono (opcional)<input value={clientForm.phone} onChange={e=>setClientForm(v=>({...v,phone:e.target.value}))} /></label>
      </div>
      <label>Notas<textarea rows={2} value={clientForm.notes} onChange={e=>setClientForm(v=>({...v,notes:e.target.value}))} /></label>
      <div className="organizer-calendar-form-footer"><button type="button" className="organizer-secondary-button" onClick={()=>setShowClientForm(false)}>Cancelar</button><button className="organizer-primary-button" disabled={saving}>Guardar cliente</button></div>
    </form>}
    {showProjectForm && <form className="organizer-calendar-form" onSubmit={createProject}>
      <div className="organizer-calendar-form-heading"><strong>Crear proyecto o trabajo</strong><span>Podés asociar un cliente, acordar un importe y programar el cobro.</span></div>
      <label>Nombre del trabajo<input required maxLength={140} value={projectForm.title} onChange={e=>setProjectForm(v=>({...v,title:e.target.value}))} placeholder="Ej. Diseño web, clases particulares, reparación" /></label>
      <div className="organizer-form-grid">
        <label>Cliente<select value={projectForm.client_id} onChange={e=>setProjectForm(v=>({...v,client_id:e.target.value}))}><option value="">Sin cliente asociado</option>{clients.filter(c=>c.status==="active").map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        <label>Moneda<select value={projectForm.currency} onChange={e=>setProjectForm(v=>({...v,currency:e.target.value}))}>{currencies.map(c=><option key={c}>{c}</option>)}</select></label>
        <label>Importe acordado (opcional)<input type="number" min="0" step="0.01" value={projectForm.agreed_amount} onChange={e=>setProjectForm(v=>({...v,agreed_amount:e.target.value}))} placeholder="0,00" /></label>
        <label>Inicio<input type="date" value={projectForm.start_date} onChange={e=>setProjectForm(v=>({...v,start_date:e.target.value}))} /></label>
        <label>Fecha estimada de cobro<input type="date" value={projectForm.payment_due_date} onChange={e=>setProjectForm(v=>({...v,payment_due_date:e.target.value}))} /></label>
      </div>
      <label>Descripción o alcance<textarea rows={2} value={projectForm.description} onChange={e=>setProjectForm(v=>({...v,description:e.target.value}))} /></label>
      <div className="organizer-calendar-form-footer"><button type="button" className="organizer-secondary-button" onClick={()=>setShowProjectForm(false)}>Cancelar</button><button className="organizer-primary-button" disabled={saving}>Guardar proyecto</button></div>
    </form>}
    <div className="organizer-work-summary">
      <article><span>Clientes activos</span><strong>{clients.filter(c=>c.status==="active").length}</strong></article>
      <article><span>Proyectos en curso</span><strong>{activeProjects.length}</strong></article>
      <article><span>Proyectos registrados</span><strong>{projects.length}</strong></article>
    </div>
    {clients.length > 0 && <section className="organizer-business-suppliers">
      <div className="organizer-section-heading"><div><h5>Clientes</h5><p>Contactos de tu actividad profesional.</p></div><span>{clients.length} registrados</span></div>
      <div className="organizer-work-ledger">{clients.map(client => <div key={client.id}>
        <span><strong>{client.name}</strong><small>{client.email || "Sin email"}{client.phone ? " · " + client.phone : ""}{client.status === "archived" ? " · Archivado" : ""}</small></span>
        <button type="button" className="organizer-text-button" style={{ color: "#e6a2a2" }} disabled={saving} onClick={() => void deleteClient(client)}>Eliminar</button>
      </div>)}</div>
    </section>}
    {projects.length ? <div className="organizer-work-projects">
      <div className="organizer-section-heading"><div><h5>Proyectos y trabajos</h5><p>Elegí uno para consultar sus ingresos y gastos asociados.</p></div></div>
      {projects.map(project => {
        const linked = movements.filter(item=>item.organizer_project_id===project.id);
        const income = linked.filter(item=>item.type==="income" && item.currency===project.currency).reduce((s,item)=>s+Number(item.amount),0);
        const expense = linked.filter(item=>item.type==="expense" && item.currency===project.currency).reduce((s,item)=>s+Number(item.amount),0);
        const clientName = project.client?.name || clients.find(c=>c.id===project.client_id)?.name || "Sin cliente";
        return <article className={"organizer-work-project"+(selectedProject===project.id?" selected":"")} key={project.id}>
          <button type="button" className="organizer-work-project-select" onClick={()=>{setSelectedProject(project.id);setShowMovementForm(false);}}>
            <span><strong>{project.title}</strong><small>{clientName} · {statusLabels[project.status]}</small></span>
            <span className="organizer-work-project-value">{project.agreed_amount===null?"Sin importe acordado":money(Number(project.agreed_amount),project.currency)}<small>Ingresos: {money(income,project.currency)} · Gastos: {money(expense,project.currency)}</small></span>
          </button>
          <div className="organizer-work-project-actions">
            <button type="button" className="organizer-text-button" onClick={()=>void updateStatus(project,project.status==="active"?"completed":"active")}>{project.status==="active"?"Marcar terminado": "Reabrir proyecto"}</button>
            <button type="button" className="organizer-text-button" onClick={()=>void updateStatus(project,project.status==="paused"?"active":"paused")}>{project.status==="paused"?"Reanudar":"Pausar"}</button>
            <button type="button" className="organizer-text-button" style={{ color: "#e6a2a2" }} disabled={saving} onClick={()=>void deleteProject(project)}>Eliminar</button>
          </div>
        </article>;
      })}
    </div> : <div className="organizer-empty">Todavía no tenés proyectos. Creá el primero para organizar un trabajo, un cliente o una actividad independiente.</div>}
    {selected && <section className="organizer-work-detail">
      <div className="organizer-section-heading"><div><p className="organizer-eyebrow">DETALLE DEL PROYECTO</p><h5>{selected.title}</h5><p>{selected.client?.name || clients.find(c=>c.id===selected.client_id)?.name || "Sin cliente asociado"}</p></div><button type="button" className="organizer-text-button" onClick={()=>setSelectedProject("")}>Cerrar</button></div>
      <div className="organizer-work-metrics">
        <article><span>Importe acordado</span><strong>{selected.agreed_amount===null?"—":money(Number(selected.agreed_amount),selected.currency)}</strong></article>
        <article><span>Cobrado</span><strong>{money(totals.income,selected.currency)}</strong></article>
        <article><span>Gastos</span><strong>{money(totals.expenses,selected.currency)}</strong></article>
        <article><span>Resultado registrado</span><strong>{money(totals.net,selected.currency)}</strong></article>
      </div>
      <div className="organizer-work-detail-actions"><button type="button" className="organizer-primary-button" onClick={()=>setShowMovementForm(value=>!value)}>{showMovementForm?"Cerrar":"Registrar ingreso o gasto"}</button></div>
      {showMovementForm && <form className="organizer-calendar-form" onSubmit={addMovement}>
        <div className="organizer-calendar-form-heading"><strong>Registrar movimiento del proyecto</strong><span>{workspaceType === "personal" ? "Se guarda en Movimientos y queda vinculado a este proyecto. Podés asignarlo a una cuenta personal." : "Se guarda en el registro empresarial, separado de tus movimientos personales, y queda vinculado a este proyecto."}</span></div>
        <div className="organizer-form-grid">
          <label>Tipo<select value={movementForm.type} onChange={e=>setMovementForm(v=>({...v,type:e.target.value as "income"|"expense"}))}><option value="income">Cobro / ingreso</option><option value="expense">Gasto laboral</option></select></label>
          <label>Importe<input required type="number" min="0.01" step="0.01" value={movementForm.amount} onChange={e=>setMovementForm(v=>({...v,amount:e.target.value}))} /></label>
          <label>Moneda<select value={movementForm.currency} onChange={e=>setMovementForm(v=>({...v,currency:e.target.value}))}>{currencies.map(c=><option key={c}>{c}</option>)}</select></label>
          {workspaceType === "personal" && <label>Cuenta<select value={movementForm.account_id} onChange={e=>setMovementForm(v=>({...v,account_id:e.target.value}))}><option value="">Sin asignar</option>{accounts.filter(a=>a.currency===movementForm.currency).map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label>}
          <label>Fecha<input required type="date" value={movementForm.movement_date} onChange={e=>setMovementForm(v=>({...v,movement_date:e.target.value}))} /></label>
        </div>
        <label>Descripción<input required maxLength={160} value={movementForm.description} onChange={e=>setMovementForm(v=>({...v,description:e.target.value}))} placeholder="Ej. Segundo pago, materiales, transporte" /></label>
        <div className="organizer-calendar-form-footer"><button type="button" className="organizer-secondary-button" onClick={()=>setShowMovementForm(false)}>Cancelar</button><button className="organizer-primary-button" disabled={saving}>{saving?"Guardando…":"Guardar en Movimientos"}</button></div>
      </form>}
      <div className="organizer-work-ledger"><strong>Movimientos asociados</strong>{selectedMovements.length ? selectedMovements.map(item=><div key={item.id}><span>{item.description}<small>{new Date(item.movement_date+"T12:00:00").toLocaleDateString("es-AR")}</small></span><strong className={item.type}>{item.type==="income"?"+":"−"} {money(Number(item.amount),item.currency)}</strong></div>) : <p>Todavía no hay ingresos ni gastos vinculados a este proyecto.</p>}</div>
      <p className="organizer-calendar-footnote">Los importes cobrados y los gastos se calculan a partir de Movimientos vinculados. El resultado sólo compara importes de la misma moneda; no realiza conversiones ni mezcla divisas.</p>
    </section>}
  </div>;
}
