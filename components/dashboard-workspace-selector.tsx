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
        <span className="ft-profile-trigger-icon" aria-hidden="true">{active.kind === "personal" ? "♙" : "▣"}</span>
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
                <span className="ft-profile-option-icon" aria-hidden="true">{option.kind === "personal" ? "♙" : "▣"}</span>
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
