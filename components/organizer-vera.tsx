"use client";

import { type FormEvent, type PointerEvent as ReactPointerEvent, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";

type Message = { role: "user" | "model"; content: string };

export default function OrganizerVeraAssistant({ workspaceId, workspaceName }: { workspaceId: string; workspaceName: string }) {
  const [expanded, setExpanded] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [remaining, setRemaining] = useState<number | null>(null);
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);
  const dragRef = useRef<{ pointerId: number; startX: number; startY: number; originX: number; originY: number; moved: boolean } | null>(null);
  const suppressClick = useRef(false);

  const handlePointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (expanded) return;
    const rect = event.currentTarget.getBoundingClientRect();
    dragRef.current = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, originX: rect.left, originY: rect.top, moved: false };
    event.currentTarget.setPointerCapture(event.pointerId);
    setPosition({ left: rect.left, top: rect.top });
  };
  const handlePointerMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) drag.moved = true;
    if (!drag.moved) return;
    setPosition({ left: Math.max(8, Math.min(window.innerWidth - 64, drag.originX + dx)), top: Math.max(8, Math.min(window.innerHeight - 64, drag.originY + dy)) });
  };
  const handlePointerUp = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (dragRef.current?.pointerId !== event.pointerId) return;
    suppressClick.current = dragRef.current.moved;
    dragRef.current = null;
  };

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
    <div className="organizer-vera-assistant" style={position ? { left: position.left, top: position.top, right: "auto", bottom: "auto" } : undefined}>
      {expanded && (
        <section className="organizer-vera-panel" role="dialog" aria-label="VERA Copilot">
          <div className="organizer-vera-panel-heading">
            <div className="organizer-vera-panel-brand"><span className="organizer-vera-mark" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none"><path d="M3.5 6.5 8.5 17.5 12 10.5 15.5 17.5 20.5 6.5" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round"/></svg></span><div><strong>VERA COPILOT</strong><small>{workspaceName}</small></div></div>
            <button type="button" className="organizer-vera-close" onClick={() => setExpanded(false)} aria-label="Cerrar VERA">×</button>
          </div>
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
        </section>
      )}
      <button type="button" className="organizer-vera-fab"
        onPointerDown={handlePointerDown} onPointerMove={handlePointerMove} onPointerUp={handlePointerUp} onPointerCancel={handlePointerUp}
        onClick={() => { if (suppressClick.current) { suppressClick.current = false; return; } setExpanded(value => !value); }}
        aria-label={expanded ? "Cerrar VERA Copilot" : "Abrir VERA Copilot"} aria-expanded={expanded} title="VERA Copilot">
        <span className="organizer-vera-mark"><svg viewBox="0 0 24 24" fill="none"><path d="M3.5 6.5 8.5 17.5 12 10.5 15.5 17.5 20.5 6.5" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round"/></svg></span>
      </button>
    </div>
  );
}
