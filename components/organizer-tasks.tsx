"use client";

import { type FormEvent, useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

type TaskStatus = "pending" | "in_progress" | "completed" | "cancelled";
type TaskPriority = "low" | "normal" | "high";
type OrganizerTask = {
  id: string;
  title: string;
  description: string | null;
  note_id: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  due_date: string | null;
  completed_at: string | null;
  created_at: string;
};
type TaskForm = { title: string; description: string; due_date: string; priority: TaskPriority };
const emptyForm = (): TaskForm => ({ title: "", description: "", due_date: "", priority: "normal" });
const statusLabels: Record<TaskStatus, string> = { pending: "Pendiente", in_progress: "En curso", completed: "Completada", cancelled: "Cancelada" };
const priorityLabels: Record<TaskPriority, string> = { low: "Baja", normal: "Normal", high: "Alta" };
const dateLabel = (value: string | null) => value ? new Date(value + "T12:00:00").toLocaleDateString("es-AR", { day: "2-digit", month: "short", year: "numeric" }) : "Sin fecha límite";

export default function OrganizerTasks({ workspaceId }: { workspaceId: string }) {
  const [tasks, setTasks] = useState<OrganizerTask[]>([]);
  const [form, setForm] = useState<TaskForm>(emptyForm());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    const { data, error: queryError } = await supabase
      .from("finance_organizer_tasks")
      .select("id,title,description,note_id,status,priority,due_date,completed_at,created_at")
      .eq("workspace_id", workspaceId)
      .order("due_date", { ascending: true, nullsFirst: false })
      .order("created_at", { ascending: false });
    if (queryError) {
      setError("No pudimos cargar las tareas. " + queryError.message);
      setTasks([]);
    } else setTasks((data ?? []) as OrganizerTask[]);
    setLoading(false);
  }, [workspaceId]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    setForm(emptyForm());
    setEditingId(null);
    setShowForm(false);
    setNotice("");
    setError("");
  }, [workspaceId]);

  const resetForm = () => {
    setForm(emptyForm());
    setEditingId(null);
    setShowForm(false);
  };

  const saveTask = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    const { data: auth, error: authError } = await supabase.auth.getUser();
    if (authError || !auth.user) {
      setError("Tu sesión venció. Volvé a iniciar sesión.");
      setSaving(false);
      return;
    }
    const payload = {
      title: form.title.trim(),
      description: form.description.trim() || null,
      due_date: form.due_date || null,
      priority: form.priority,
      updated_at: new Date().toISOString(),
    };
    const result = editingId
      ? await supabase.from("finance_organizer_tasks").update(payload).eq("id", editingId).eq("user_id", auth.user.id).eq("workspace_id", workspaceId)
      : await supabase.from("finance_organizer_tasks").insert({ ...payload, user_id: auth.user.id, workspace_id: workspaceId });
    if (result.error) setError("No pudimos guardar la tarea. " + result.error.message);
    else {
      setNotice(editingId ? "Tarea actualizada." : "Tarea creada en el Organizador.");
      resetForm();
      await load();
    }
    setSaving(false);
  };

  const editTask = (task: OrganizerTask) => {
    setEditingId(task.id);
    setForm({ title: task.title, description: task.description ?? "", due_date: task.due_date ?? "", priority: task.priority });
    setShowForm(true);
    setNotice("");
    setError("");
  };

  const updateStatus = async (task: OrganizerTask, status: TaskStatus) => {
    setError("");
    setNotice("");
    const { data: auth, error: authError } = await supabase.auth.getUser();
    if (authError || !auth.user) {
      setError("Tu sesión venció. Volvé a iniciar sesión.");
      return;
    }
    const { error: updateError } = await supabase.from("finance_organizer_tasks").update({
      status,
      completed_at: status === "completed" ? new Date().toISOString() : null,
      updated_at: new Date().toISOString(),
    }).eq("id", task.id).eq("user_id", auth.user.id).eq("workspace_id", workspaceId);
    if (updateError) setError("No pudimos actualizar el estado. " + updateError.message);
    else {
      setNotice(status === "completed" ? "Tarea completada." : status === "cancelled" ? "Tarea cancelada." : "Tarea reabierta.");
      await load();
    }
  };

  const activeTasks = tasks.filter(task => task.status === "pending" || task.status === "in_progress");
  const closedTasks = tasks.filter(task => task.status === "completed" || task.status === "cancelled");

  return <div className="organizer-work">
    <div className="organizer-work-toolbar">
      <div><h4>Tareas</h4><p>Organizá pendientes, prioridades y fechas desde tu espacio de trabajo.</p></div>
      <button type="button" className="organizer-primary-button" onClick={() => { setShowForm(value => !value); setEditingId(null); setForm(emptyForm()); }}>{showForm ? "Cerrar" : "Nueva tarea"}</button>
    </div>
    {error && <p className="organizer-message organizer-error" role="alert">{error}</p>}
    {notice && <p className="organizer-message organizer-success" role="status">{notice}</p>}
    {showForm && <form className="organizer-calendar-form" onSubmit={saveTask}>
      <div className="organizer-calendar-form-heading"><strong>{editingId ? "Editar tarea" : "Crear tarea"}</strong><span>La tarea queda guardada en este espacio del Organizador.</span></div>
      <label>Título<input required maxLength={140} value={form.title} onChange={event => setForm(current => ({ ...current, title: event.target.value }))} placeholder="Ej. Preparar presupuesto del mes" /></label>
      <label>Detalle (opcional)<textarea rows={2} maxLength={1000} value={form.description} onChange={event => setForm(current => ({ ...current, description: event.target.value }))} placeholder="Agregá contexto o pasos importantes" /></label>
      <div className="organizer-form-grid">
        <label>Fecha límite<input type="date" value={form.due_date} onChange={event => setForm(current => ({ ...current, due_date: event.target.value }))} /></label>
        <label>Prioridad<select value={form.priority} onChange={event => setForm(current => ({ ...current, priority: event.target.value as TaskPriority }))}><option value="low">Baja</option><option value="normal">Normal</option><option value="high">Alta</option></select></label>
      </div>
      <div className="organizer-calendar-form-footer"><button type="button" className="organizer-secondary-button" onClick={resetForm}>Cancelar</button><button type="submit" className="organizer-primary-button" disabled={saving}>{saving ? "Guardando…" : editingId ? "Guardar cambios" : "Crear tarea"}</button></div>
    </form>}
    {loading ? <div className="organizer-state">Cargando tareas…</div> : <>
      <div className="organizer-work-summary">
        <article><span>Pendientes</span><strong>{activeTasks.length}</strong></article>
        <article><span>Completadas</span><strong>{tasks.filter(task => task.status === "completed").length}</strong></article>
        <article><span>Prioridad alta</span><strong>{activeTasks.filter(task => task.priority === "high").length}</strong></article>
      </div>
      {activeTasks.length ? <div className="organizer-work-projects">
        <div className="organizer-section-heading"><div><h5>Por hacer</h5><p>Tus tareas pendientes y en curso.</p></div></div>
        {activeTasks.map(task => <article className="organizer-work-project" key={task.id}>
          <div className="organizer-section-heading"><div><h5>{task.title}</h5><p>{task.description || "Sin detalle adicional"}</p>{task.note_id && <small className="organizer-note-origin">Vinculada a una nota</small>}</div><span className="organizer-plan-label">{priorityLabels[task.priority]}</span></div>
          <div className="organizer-work-detail-actions"><span>{statusLabels[task.status]} · {dateLabel(task.due_date)}</span><div className="organizer-calendar-actions"><button type="button" className="organizer-secondary-button" onClick={() => editTask(task)}>Editar</button><button type="button" className="organizer-primary-button" onClick={() => void updateStatus(task, "completed")}>Completar</button></div></div>
        </article>)}
      </div> : <div className="organizer-empty">No tenés tareas pendientes en este espacio.</div>}
      {closedTasks.length > 0 && <div className="organizer-work-projects">
        <div className="organizer-section-heading"><div><h5>Historial</h5><p>Tareas completadas o canceladas.</p></div></div>
        {closedTasks.map(task => <article className="organizer-work-project" key={task.id}>
          <div className="organizer-section-heading"><div><h5>{task.title}</h5><p>{statusLabels[task.status]} · {dateLabel(task.due_date)}</p></div><button type="button" className="organizer-text-button" onClick={() => void updateStatus(task, "pending")}>Reabrir</button></div>
        </article>)}
      </div>}
    </>}
  </div>;
}
