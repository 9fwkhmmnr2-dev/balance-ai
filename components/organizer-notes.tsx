"use client";

import { type FormEvent, useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

type OrganizerNote = {
  id: string;
  title: string;
  content: string;
  is_pinned: boolean;
  created_at: string;
  updated_at: string;
};
type NoteForm = { title: string; content: string; is_pinned: boolean };
const emptyForm = (): NoteForm => ({ title: "", content: "", is_pinned: false });
const updatedLabel = (value: string) => new Date(value).toLocaleDateString("es-AR", { day: "2-digit", month: "short", year: "numeric" });

export default function OrganizerNotes({ workspaceId }: { workspaceId: string }) {
  const [notes, setNotes] = useState<OrganizerNote[]>([]);
  const [form, setForm] = useState<NoteForm>(emptyForm());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showEditor, setShowEditor] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [convertingId, setConvertingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    const { data, error: queryError } = await supabase
      .from("finance_organizer_notes")
      .select("id,title,content,is_pinned,created_at,updated_at")
      .eq("workspace_id", workspaceId)
      .order("is_pinned", { ascending: false })
      .order("updated_at", { ascending: false });
    if (queryError) {
      setError("No pudimos cargar las notas. " + queryError.message);
      setNotes([]);
    } else setNotes((data ?? []) as OrganizerNote[]);
    setLoading(false);
  }, [workspaceId]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    setForm(emptyForm());
    setEditingId(null);
    setShowEditor(false);
    setNotice("");
    setError("");
  }, [workspaceId]);

  const closeEditor = () => {
    setForm(emptyForm());
    setEditingId(null);
    setShowEditor(false);
  };

  const saveNote = async (event: FormEvent<HTMLFormElement>) => {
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
      content: form.content.trim(),
      is_pinned: form.is_pinned,
      updated_at: new Date().toISOString(),
    };
    const result = editingId
      ? await supabase.from("finance_organizer_notes").update(payload).eq("id", editingId).eq("user_id", auth.user.id).eq("workspace_id", workspaceId)
      : await supabase.from("finance_organizer_notes").insert({ ...payload, user_id: auth.user.id, workspace_id: workspaceId });
    if (result.error) setError("No pudimos guardar la nota. " + result.error.message);
    else {
      setNotice(editingId ? "Nota actualizada." : "Nota guardada en este espacio.");
      closeEditor();
      await load();
    }
    setSaving(false);
  };

  const editNote = (note: OrganizerNote) => {
    setEditingId(note.id);
    setForm({ title: note.title, content: note.content, is_pinned: note.is_pinned });
    setShowEditor(true);
    setNotice("");
    setError("");
  };

  const deleteNote = async (note: OrganizerNote) => {
    if (!window.confirm("¿Eliminar esta nota? Las tareas vinculadas se conservarán, pero dejarán de estar asociadas a ella.")) return;
    const { data: auth, error: authError } = await supabase.auth.getUser();
    if (authError || !auth.user) {
      setError("Tu sesión venció. Volvé a iniciar sesión.");
      return;
    }
    const { error: deleteError } = await supabase.from("finance_organizer_notes").delete().eq("id", note.id).eq("user_id", auth.user.id).eq("workspace_id", workspaceId);
    if (deleteError) setError("No pudimos eliminar la nota. " + deleteError.message);
    else {
      setNotice("Nota eliminada. Las tareas relacionadas siguen disponibles.");
      await load();
    }
  };

  const convertToTask = async (note: OrganizerNote) => {
    setConvertingId(note.id);
    setError("");
    setNotice("");
    const { data: auth, error: authError } = await supabase.auth.getUser();
    if (authError || !auth.user) {
      setError("Tu sesión venció. Volvé a iniciar sesión.");
      setConvertingId(null);
      return;
    }
    const { error: insertError } = await supabase.from("finance_organizer_tasks").insert({
      user_id: auth.user.id,
      workspace_id: workspaceId,
      note_id: note.id,
      title: note.title,
      description: note.content.slice(0, 1000) || null,
      status: "pending",
      priority: "normal",
    });
    if (insertError) setError("No pudimos crear la tarea desde esta nota. " + insertError.message);
    else setNotice("Tarea creada y vinculada a «" + note.title + "».");
    setConvertingId(null);
  };

  return <div className="organizer-work">
    <div className="organizer-work-toolbar">
      <div><h4>Notas</h4><p>Guardá ideas, información y pendientes antes de convertirlos en planes o tareas.</p></div>
      <button type="button" className="organizer-primary-button" onClick={() => { setShowEditor(value => !value); setEditingId(null); setForm(emptyForm()); }}>{showEditor ? "Cerrar" : "Nueva nota"}</button>
    </div>
    {error && <p className="organizer-message organizer-error" role="alert">{error}</p>}
    {notice && <p className="organizer-message organizer-success" role="status">{notice}</p>}
    {showEditor && <form className="organizer-calendar-form" onSubmit={saveNote}>
      <div className="organizer-calendar-form-heading"><strong>{editingId ? "Editar nota" : "Nueva nota"}</strong><span>La nota queda guardada en el espacio activo.</span></div>
      <label>Título<input required maxLength={140} value={form.title} onChange={event => setForm(current => ({ ...current, title: event.target.value }))} placeholder="Ej. Ideas para organizar el mes" /></label>
      <label>Contenido<textarea rows={6} maxLength={12000} value={form.content} onChange={event => setForm(current => ({ ...current, content: event.target.value }))} placeholder="Escribí libremente. No hace falta que esté todo organizado." /></label>
      <label className="organizer-note-pin"><input type="checkbox" checked={form.is_pinned} onChange={event => setForm(current => ({ ...current, is_pinned: event.target.checked }))} /> Fijar esta nota</label>
      <div className="organizer-calendar-form-footer"><button type="button" className="organizer-secondary-button" onClick={closeEditor}>Cancelar</button><button type="submit" className="organizer-primary-button" disabled={saving}>{saving ? "Guardando…" : editingId ? "Guardar cambios" : "Guardar nota"}</button></div>
    </form>}
    {loading ? <div className="organizer-state">Cargando notas…</div> : notes.length ? <div className="organizer-work-projects">
      {notes.map(note => <article className="organizer-work-project organizer-note-card" key={note.id}>
        <div className="organizer-section-heading"><div><h5>{note.is_pinned ? "Fijada · " : ""}{note.title}</h5><p>Actualizada {updatedLabel(note.updated_at)}</p></div></div>
        {note.content && <p className="organizer-note-content">{note.content}</p>}
        <div className="organizer-work-detail-actions"><span>Nota del espacio activo</span><div className="organizer-calendar-actions"><button type="button" className="organizer-secondary-button" onClick={() => void convertToTask(note)} disabled={convertingId === note.id}>{convertingId === note.id ? "Creando…" : "Crear tarea vinculada"}</button><button type="button" className="organizer-secondary-button" onClick={() => editNote(note)}>Editar</button><button type="button" className="organizer-text-button" onClick={() => void deleteNote(note)}>Eliminar</button></div></div>
      </article>)}
    </div> : <div className="organizer-empty">Todavía no hay notas en este espacio. Podés guardar una idea o un pendiente para organizarlo después con VERA.</div>}
  </div>;
}
