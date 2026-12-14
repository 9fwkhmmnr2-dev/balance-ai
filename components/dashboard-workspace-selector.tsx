"use client";

import { useState } from "react";

export type DashboardWorkspaceOption = { id: string; label: string; kind: "personal" | "business" };

export default function DashboardWorkspaceSelector({ options, selectedId, onSelect }: {
  options: DashboardWorkspaceOption[];
  selectedId: string;
  onSelect: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  if (options.length < 2) return null;
  const active = options.find(option => option.id === selectedId) ?? options[0];
  const label = active.kind === "personal" ? "Personal" : "Negocio · " + active.label;
  return (
    <>
      <button type="button" className="ft-profile-trigger" onClick={() => setOpen(true)} aria-haspopup="dialog" aria-expanded={open}>
        <span className={`ft-profile-trigger-icon ${active.kind === "personal" ? "is-personal" : "is-business"}`} aria-hidden="true">
          {active.kind === "personal" ? <svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="8" r="3.2" /><path d="M5.5 19c.5-3.1 2.8-5 6.5-5s6 1.9 6.5 5" /></svg> : <svg viewBox="0 0 24 24" fill="none"><path d="M4 20V8.5L12 4l8 4.5V20H4Z" /><path d="M8 20v-5h8v5M8 9h.01M12 9h.01M16 9h.01" /></svg>}
        </span>
        <span>{label}</span><span className="ft-profile-chevron" aria-hidden="true">▾</span>
      </button>
      {open && <div className="ft-profile-sheet-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setOpen(false); }}>
        <section className="ft-profile-sheet" role="dialog" aria-modal="true" aria-labelledby="ft-profile-sheet-title">
          <div className="ft-profile-sheet-handle" />
          <div className="ft-profile-sheet-heading"><h2 id="ft-profile-sheet-title">Cambiar perfil</h2><button type="button" onClick={() => setOpen(false)} aria-label="Cerrar">×</button></div>
          <div className="ft-profile-options">
            {options.map(option => {
              const selected = option.id === active.id;
              return <button type="button" key={option.id} className={selected ? "active" : ""} onClick={() => { onSelect(option.id); setOpen(false); }}>
                <span className={`ft-profile-option-icon ${option.kind === "personal" ? "is-personal" : "is-business"}`} aria-hidden="true">
                  {option.kind === "personal" ? <svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="8" r="3.2" /><path d="M5.5 19c.5-3.1 2.8-5 6.5-5s6 1.9 6.5 5" /></svg> : <svg viewBox="0 0 24 24" fill="none"><path d="M4 20V8.5L12 4l8 4.5V20H4Z" /><path d="M8 20v-5h8v5M8 9h.01M12 9h.01M16 9h.01" /></svg>}
                </span>
                <span>{option.kind === "personal" ? "Personal" : "Negocio · " + option.label}</span>
                {selected && <strong aria-label="Perfil activo">✓</strong>}
              </button>;
            })}
          </div>
          <a className="ft-profile-manage" href="/organizador">+ Crear nuevo perfil o administrar perfiles</a>
        </section>
      </div>}
    </>
  );
}
