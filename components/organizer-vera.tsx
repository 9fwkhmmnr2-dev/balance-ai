"use client";

import { type FormEvent, useState } from "react";
import { supabase } from "@/lib/supabase";

type Message = { role: "user" | "model"; content: string };

export default function OrganizerVeraAssistant({ workspaceId, workspaceName }: { workspaceId: string; workspaceName: string }) {
  const [expanded, setExpanded] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [remaining, setRemaining] = useState<number | null>(null);

  const send = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const content = draft.trim();
    if (!content || loading) return;
    if (messages.length >= 31) {
      setError("Esta conversación llegó al límite de contexto. Iniciá una nueva consulta para seguir.");
      return;
    }
    setLoading(true);
    setError("");
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    const token = sessionData.session?.access_token;
    if (sessionError || !token) {
      setError("Tu sesión venció. Volvé a iniciar sesión.");
      setLoading(false);
      return;
    }

    const nextMessages = [...messages, { role: "user" as const, content }];
    try {
      const response = await fetch("/api/vera/organizer", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify({ workspaceId, messages: nextMessages }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(typeof result.error === "string" ? result.error : "No pudimos consultar a VERA.");
      setMessages([...nextMessages, { role: "model", content: result.reply }]);
      setRemaining(typeof result.usage?.remaining === "number" ? result.usage.remaining : null);
      setDraft("");
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : "No pudimos consultar a VERA.");
    } finally {
      setLoading(false);
    }
  };

  const reset = () => { setMessages([]); setDraft(""); setError(""); setRemaining(null); };

  return (
    <section className="organizer-vera-assistant">
      <button type="button" className="organizer-vera-toggle" onClick={() => setExpanded(value => !value)} aria-expanded={expanded}>
        <span className="organizer-vera-mark">V</span>
        <span className="organizer-vera-toggle-copy"><strong>VERA ORGANIZER</strong><small>Asistencia contextual · {workspaceName}</small></span>
        <span className="organizer-vera-toggle-action">{expanded ? "Cerrar" : "Consultar"}</span>
      </button>
      {expanded && (
        <div className="organizer-vera-panel">
          <div className="organizer-vera-intro">
            <strong>¿Qué necesitás organizar?</strong>
            <p>VERA consulta únicamente los datos del espacio activo: movimientos, proyectos, presupuestos, calendario y recurrencias. En Empresas también analiza proveedores e ingresos y gastos generales.</p>
          </div>
          <div className="organizer-vera-messages" role="log" aria-live="polite">
            {messages.length ? messages.map((message, index) => (
              <article className={"organizer-vera-message " + message.role} key={index}>
                <span>{message.role === "user" ? "Vos" : "VERA"}</span>
                <p>{message.content}</p>
              </article>
            )) : <p className="organizer-vera-empty">Podés pedir un resumen de pendientes, revisar tus proyectos o preparar un plan de organización.</p>}
          </div>
          {error && <p className="organizer-message organizer-error" role="alert">{error}</p>}
          <form className="organizer-vera-form" onSubmit={send}>
            <textarea rows={2} maxLength={3000} value={draft} onChange={event => setDraft(event.target.value)} placeholder="Ej. ¿Qué cobros y pagos debería priorizar esta semana?" disabled={loading} />
            <div className="organizer-vera-form-footer">
              <span>{remaining === null ? "Usa los créditos diarios de VERA" : remaining + " créditos disponibles hoy"}</span>
              <div>
                {messages.length > 0 && <button type="button" className="organizer-text-button" onClick={reset} disabled={loading}>Nueva consulta</button>}
                <button type="submit" className="organizer-primary-button" disabled={loading || !draft.trim()}>{loading ? "Consultando…" : "Enviar"}</button>
              </div>
            </div>
          </form>
          <small className="organizer-vera-footnote">VERA puede analizar y proponer. No modifica registros ni ejecuta acciones desde esta conversación.</small>
        </div>
      )}
    </section>
  );
}
