export function getOrganizerLimitMessage(message: string): string | null {
  if (message.includes("ORGANIZER_FREE_LIMIT: business_workspaces")) {
    return "FINANCE FREE incluye un solo espacio empresarial. FINANCE PLUS permite crear espacios adicionales.";
  }
  if (message.includes("ORGANIZER_FREE_LIMIT: active_clients")) {
    return "FINANCE FREE permite hasta 5 clientes activos por espacio. FINANCE PLUS elimina ese límite.";
  }
  if (message.includes("ORGANIZER_FREE_LIMIT: active_projects")) {
    return "FINANCE FREE permite hasta 3 proyectos activos por espacio. FINANCE PLUS elimina ese límite.";
  }
  if (message.includes("ORGANIZER_FREE_LIMIT: monthly_budgets")) {
    return "FINANCE FREE permite hasta 3 presupuestos por mes y espacio. FINANCE PLUS elimina ese límite.";
  }
  if (message.includes("ORGANIZER_FREE_LIMIT: active_recurring_rules")) {
    return "FINANCE FREE permite hasta 3 reglas recurrentes activas por espacio. FINANCE PLUS elimina ese límite.";
  }
  if (message.includes("ORGANIZER_FREE_LIMIT: active_suppliers")) {
    return "FINANCE FREE permite hasta 5 proveedores activos por espacio. FINANCE PLUS elimina ese límite.";
  }
  return null;
}
