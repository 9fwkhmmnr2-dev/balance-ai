"use client";

export type DashboardWorkspaceOption = { id: string; label: string; kind: "personal" | "business" };

export default function DashboardWorkspaceSelector({
  options,
  selectedId,
  onSelect,
}: {
  options: DashboardWorkspaceOption[];
  selectedId: string;
  onSelect: (id: string) => void;
}) {
  if (options.length < 2) return null;
  return (
    <div className="ft-home-context-switch" role="group" aria-label="Seleccionar panorama financiero">
      {options.map(option => (
        <button
          key={option.id}
          type="button"
          className={selectedId === option.id ? "active" : ""}
          aria-pressed={selectedId === option.id}
          onClick={() => onSelect(option.id)}
        >
          <span>{option.kind === "personal" ? "Personal" : "Negocio · " + option.label}</span>
        </button>
      ))}
    </div>
  );
}
