"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { supabase } from "../lib/supabase";
import { parseLocalizedAmount } from "../lib/parse-localized-amount";
import { useProfileCurrency } from "../lib/use-profile-currency";

type OperationType = "income" | "expense" | "purchase" | "debt" | "goal_contribution";
type Frequency = "once" | "monthly";
type Goal = { id: string; title: string; target_amount: number; currency: string; saved_amount: number; remaining_amount: number; target_date: string | null; status: string };
type Scenario = {
  id: string; title: string; type: OperationType; amount: number; currency: string; frequency: Frequency;
  horizon: number; createdAt: string; goalId: string;
};
type ReferenceValues = { netBalance: string; balance: string; income: string; expenses: string; goalContribution: string };
type ImportedReferences = { netBalance: number; balance: number; income: number; expenses: number; goalContribution: number; currency: string; accountCount: number; movementCount: number };

const typeLabels: Record<OperationType, string> = {
  income: "Ingreso adicional", expense: "Gasto", purchase: "Compra importante",
  debt: "Pago de deuda", goal_contribution: "Aporte a objetivo",
};
const frequencyLabels: Record<Frequency, string> = { once: "Una sola vez", monthly: "Todos los meses" };

function money(value: number, currency: string) {
  try { return new Intl.NumberFormat("es-AR", { style: "currency", currency, maximumFractionDigits: 0 }).format(value); }
  catch { return currency + " " + Math.round(value).toLocaleString("es-AR"); }
}
function signed(value: number, currency: string) {
  return (value > 0 ? "+" : value < 0 ? "−" : "") + money(Math.abs(value), currency);
}
function deltaFor(type: OperationType, amount: number) {
  return type === "income" ? amount : type === "goal_contribution" ? -amount : -amount;
}

function projection(scenario: Scenario | null, refs: ReferenceValues, months: number) {
  const balance = parseLocalizedAmount(refs.balance) ?? 0;
  const income = parseLocalizedAmount(refs.income) ?? 0;
  const expenses = parseLocalizedAmount(refs.expenses) ?? 0;
  const goalContribution = parseLocalizedAmount(refs.goalContribution) ?? 0;
  const baselineMonthly = income - expenses;
  const oneTime = scenario?.frequency === "once" ? deltaFor(scenario.type, scenario.amount) : 0;
  const recurring = scenario?.frequency === "monthly" ? deltaFor(scenario.type, scenario.amount) : 0;
  const baselineBalance = balance + baselineMonthly * months;
  const scenarioBalance = balance + baselineMonthly * months + oneTime + recurring * months;
  const monthlyAvailable = baselineMonthly + recurring;
  const goalContributionAdjustment = scenario?.type === "goal_contribution" && scenario.frequency === "monthly"
    ? scenario.amount : scenario?.type === "income" ? 0 : recurring;
  const monthlyGoalCapacity = Math.max(0, Math.min(
    Math.max(0, goalContribution + goalContributionAdjustment),
    Math.max(0, monthlyAvailable),
  ));
  const goalContributionExtra = scenario?.type === "goal_contribution" && scenario.frequency === "once" ? scenario.amount : 0;
  return {
    baselineMonthly, monthlyAvailable, baselineBalance, scenarioBalance,
    impact: scenarioBalance - baselineBalance,
    monthlyGoalCapacity,
    baselineGoalProgress: goalContribution * months,
    scenarioGoalProgress: monthlyGoalCapacity * months + goalContributionExtra,
  };
}

export function OperationsContent({
  embedded = false,
  section = "simulator",
}: {
  embedded?: boolean;
  section?: "simulator" | "copilot";
}) {
  const currency = useProfileCurrency();
  const [goals, setGoals] = useState<Goal[]>([]);
  const [goalsMessage, setGoalsMessage] = useState("");
  const [loadingGoals, setLoadingGoals] = useState(true);
  const [references, setReferences] = useState<ReferenceValues>({ netBalance: "", balance: "", income: "", expenses: "", goalContribution: "" });
  const [importedReferences, setImportedReferences] = useState<ImportedReferences | null>(null);
  const [importSelection, setImportSelection] = useState<Record<keyof ReferenceValues, boolean>>({ netBalance: true, balance: true, income: true, expenses: true, goalContribution: true });
  const [importLoading, setImportLoading] = useState(false);
  const [importMessage, setImportMessage] = useState("");
  const [title, setTitle] = useState("");
  const [operationType, setOperationType] = useState<OperationType>("purchase");
  const [amount, setAmount] = useState("");
  const [frequency, setFrequency] = useState<Frequency>("once");
  const [horizon, setHorizon] = useState("24");
  const [timelineMonth, setTimelineMonth] = useState(0);
  const [goalId, setGoalId] = useState("");
  const [scenarios, setScenarios] = useState<Scenario[]>([]);
  const [selectedScenarioId, setSelectedScenarioId] = useState("");
  const [formError, setFormError] = useState("");
  const [copilotQuestion, setCopilotQuestion] = useState("");
  const [copilotReply, setCopilotReply] = useState("");
  const [copilotError, setCopilotError] = useState("");
  const [copilotLoading, setCopilotLoading] = useState(false);

  useEffect(() => {
    let active = true;
    async function loadGoals() {
      try {
        const { data } = await supabase.auth.getSession();
        const token = data.session?.access_token;
        if (!token) throw new Error("Iniciá sesión para cargar tus objetivos.");
        const response = await fetch("/api/financial-goals", {
          headers: { Authorization: `Bearer ${token}` }, cache: "no-store",
        });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || "No pudimos cargar tus objetivos.");
        if (active) {
          const available = (payload.goals ?? []).filter((goal: Goal) => goal.status === "active" && goal.currency === currency);
          setGoals(available);
          setGoalId((current) => available.some((goal: Goal) => goal.id === current) ? current : available[0]?.id || "");
        }
      } catch (error) {
        if (active) setGoalsMessage(error instanceof Error ? error.message : "No pudimos cargar los objetivos.");
      } finally {
        if (active) setLoadingGoals(false);
      }
    }
    void loadGoals();
    return () => { active = false; };
  }, [currency]);

  const selectedScenario = scenarios.find((item) => item.id === selectedScenarioId) ?? scenarios[0] ?? null;
  const selectedGoal = selectedScenario
    ? goals.find((goal) => goal.id === selectedScenario.goalId) ?? null
    : goals.find((goal) => goal.id === goalId) ?? null;
  const horizonMonths = Math.max(1, Math.min(24, Number(horizon) || 6));
  const selectedProjection = useMemo(
    () => projection(selectedScenario, references, selectedScenario?.horizon ?? horizonMonths),
    [selectedScenario, references, horizonMonths],
  );
  const timelinePoints = useMemo(() => Array.from({ length: 25 }, (_, month) => {
    const result = projection(selectedScenario, references, month);
    return { month, baseline: result.baselineBalance, scenario: result.scenarioBalance };
  }), [selectedScenario, references]);
  const timelineMax = Math.max(1, ...timelinePoints.flatMap((point) => [Math.abs(point.baseline), Math.abs(point.scenario)]));
  const timelineX = (month: number) => 36 + (month / 24) * 648;
  const timelineY = (value: number) => 190 - ((value + timelineMax) / (2 * timelineMax)) * 160;
  const baselinePath = timelinePoints.map((point) => `${timelineX(point.month)},${timelineY(point.baseline)}`).join(" ");
  const scenarioPath = timelinePoints.map((point) => `${timelineX(point.month)},${timelineY(point.scenario)}`).join(" ");
  const activeTimelinePoint = timelinePoints[timelineMonth] ?? timelinePoints[0];
  const baselineMonthsToGoal = selectedGoal && (parseLocalizedAmount(references.goalContribution) ?? 0) > 0
    ? Math.ceil(selectedGoal.remaining_amount / (parseLocalizedAmount(references.goalContribution) ?? 0)) : null;
  const scenarioMonthsToGoal = selectedGoal && selectedProjection.monthlyGoalCapacity > 0
    ? Math.ceil(Math.max(0, selectedGoal.remaining_amount - (selectedScenario?.type === "goal_contribution" && selectedScenario.frequency === "once" ? selectedScenario.amount : 0)) / selectedProjection.monthlyGoalCapacity) : null;

  function addScenario(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = parseLocalizedAmount(amount);
    if (!title.trim()) { setFormError("Poné un nombre para identificar el escenario."); return; }
    if (parsed === null || parsed <= 0) { setFormError("Ingresá un importe válido mayor que cero."); return; }
    if (scenarios.length >= 3) { setFormError("Podés comparar hasta tres escenarios a la vez."); return; }
    const scenario: Scenario = {
      id: `scenario-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      title: title.trim(), type: operationType, amount: parsed, currency,
      frequency, horizon: horizonMonths, createdAt: new Date().toISOString(), goalId,
    };
    setScenarios((current) => [...current, scenario]);
    setSelectedScenarioId(scenario.id);
    setTitle(""); setAmount(""); setFormError("");
  }

  function removeScenario(id: string) {
    setScenarios((current) => current.filter((item) => item.id !== id));
    if (selectedScenarioId === id) setSelectedScenarioId("");
  }

  async function askCopilot(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCopilotLoading(true); setCopilotError(""); setCopilotReply("");
    try {
      const { data, error } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (error || !token) throw new Error("Tu sesión venció. Volvé a iniciar sesión.");
      const referenceText = [
        `Moneda de referencia: ${currency}.`,
        `Saldo neto de referencia: ${references.netBalance || "no informado"}.`,
        `Saldo disponible de referencia ingresado por el usuario: ${references.balance || "no informado"}.`,
        `Ingresos mensuales de referencia: ${references.income || "no informado"}.`,
        `Gastos mensuales de referencia: ${references.expenses || "no informado"}.`,
        `Aporte mensual al objetivo: ${references.goalContribution || "no informado"}.`,
        `Horizonte seleccionado: ${horizonMonths} meses; punto de la línea de tiempo: mes ${timelineMonth}.`,
        `Proyección mensual (mes, saldo base, saldo con escenario): ${timelinePoints.map((point) => `${point.month}: ${Math.round(point.baseline)}, ${Math.round(point.scenario)}`).join("; ")}.`,
      ].join("\\n");
      const scenarioText = scenarios.length
        ? scenarios.map((item, index) => {
            const result = projection(item, references, item.horizon);
            return `Escenario ${index + 1}: ${item.title}; tipo ${typeLabels[item.type]}; ${money(item.amount, item.currency)}; ${frequencyLabels[item.frequency]}; impacto estimado al horizonte: ${signed(result.impact, item.currency)}; saldo proyectado: ${money(result.scenarioBalance, item.currency)}.`;
          }).join("\\n")
        : "Todavía no hay escenarios creados.";
      const prompt = [
        "Actuá como copiloto VERA GOLD dentro del Simulador de operaciones de FINANCE.TRACK.",
        "Analizá los datos y escenarios hipotéticos que siguen. Diferenciá claramente supuestos de datos reales; no inventes información ni ejecutes operaciones.",
        referenceText, scenarioText,
        copilotQuestion.trim() || "Compará los escenarios, explicá el impacto sobre liquidez y capacidad de ahorro, y recomendá qué variables convendría revisar.",
        "Si faltan datos, indicá qué falta. Cualquier acción real requiere aprobación explícita.",
      ].join("\\n\\n");
      const response = await fetch("/api/vera/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          period: "monthly",
          messages: [{ role: "user", content: prompt }],
          simulatorContext: {
            baseCurrency: currency,
            selectedMonth: timelineMonth,
            scenarios: scenarios.map((item) => {
              const result = projection(item, references, item.horizon);
              return {
                title: item.title,
                type: typeLabels[item.type],
                amount: item.amount,
                currency: item.currency,
                frequency: frequencyLabels[item.frequency],
                horizon: item.horizon,
                impact: result.impact,
                projectedBalance: result.scenarioBalance,
              };
            }),
            timelinePoints: timelinePoints.map((point) => ({
              month: point.month, baseline: point.baseline, scenario: point.scenario,
            })),
          },
        }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "VERA GOLD no pudo analizar los escenarios.");
      setCopilotReply(payload.reply || "VERA GOLD no devolvió un análisis.");
    } catch (error) {
      setCopilotError(error instanceof Error ? error.message : "No pudimos conectar con VERA GOLD.");
    } finally {
      setCopilotLoading(false);
    }
  }

  async function loadSavedReferences() {
    setImportLoading(true); setImportMessage("");
    try {
      const { data: auth, error: authError } = await supabase.auth.getUser();
      if (authError || !auth.user) throw new Error("Tu sesión venció. Volvé a iniciar sesión.");
      const [{ data: accountRows, error: accountError }, { data: movementRows, error: movementError }, { data: transferRows, error: transferError }] = await Promise.all([
        supabase.from("financial_accounts").select("id, type, currency, initial_balance, is_archived").eq("user_id", auth.user.id).eq("is_archived", false),
        supabase.from("movements").select("account_id, type, amount, currency, movement_date").eq("user_id", auth.user.id),
        supabase.from("account_transfers").select("from_account_id, to_account_id, amount").eq("user_id", auth.user.id),
      ]);
      if (accountError) throw accountError;
      if (movementError) throw movementError;
      if (transferError) throw transferError;
      const matchingAccounts = (accountRows ?? []).filter((account) => account.currency === currency);
      const balances = new Map<string, number>();
      for (const account of matchingAccounts) balances.set(account.id, Number(account.initial_balance) || 0);
      const cutoff = new Date(); cutoff.setDate(cutoff.getDate() - 30);
      let income = 0, expenses = 0, movementCount = 0;
      for (const movement of movementRows ?? []) {
        const amount = Number(movement.amount) || 0;
        if (movement.account_id && balances.has(movement.account_id)) balances.set(movement.account_id, (balances.get(movement.account_id) ?? 0) + (movement.type === "income" ? amount : -amount));
        const date = new Date(movement.movement_date + "T00:00:00");
        if (movement.currency === currency && Number.isFinite(date.getTime()) && date >= cutoff) {
          if (movement.type === "income") income += amount; else expenses += amount;
          movementCount += 1;
        }
      }
      for (const transfer of transferRows ?? []) {
        const amount = Number(transfer.amount) || 0;
        if (balances.has(transfer.from_account_id)) balances.set(transfer.from_account_id, (balances.get(transfer.from_account_id) ?? 0) - amount);
        if (balances.has(transfer.to_account_id)) balances.set(transfer.to_account_id, (balances.get(transfer.to_account_id) ?? 0) + amount);
      }
      const netBalance = [...balances.values()].reduce((sum, value) => sum + value, 0);
      const liquidIds = new Set(matchingAccounts.filter((account) => ["cash", "wallet", "bank"].includes(account.type)).map((account) => account.id));
      const balance = [...balances.entries()].reduce((sum, [id, value]) => sum + (liquidIds.has(id) ? value : 0), 0);
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      let goalContribution = 0;
      if (token) {
        const response = await fetch("/api/financial-goals", { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
        if (response.ok) {
          const payload = await response.json();
          for (const goal of payload.goals ?? []) {
            if (goal.currency !== currency) continue;
            for (const movement of goal.movements ?? []) {
              const date = new Date(movement.movement_date + "T00:00:00");
              if (movement.status === "posted" && movement.type === "income" && Number.isFinite(date.getTime()) && date >= cutoff) goalContribution += Number(movement.goal_amount ?? movement.amount) || 0;
            }
          }
        }
      }
      setImportedReferences({ netBalance, balance, income, expenses, goalContribution, currency, accountCount: matchingAccounts.length, movementCount });
      setImportMessage(matchingAccounts.length || movementCount ? "Datos encontrados. Elegí qué valores querés incorporar." : "No encontramos cuentas ni movimientos en esta moneda. Podés completar los campos manualmente.");
    } catch (error) {
      setImportMessage(error instanceof Error ? error.message : "No pudimos leer tus datos guardados.");
    } finally { setImportLoading(false); }
  }

  function applySavedReferences() {
    if (!importedReferences) return;
    setReferences((current) => ({
      netBalance: importSelection.netBalance ? String(importedReferences.netBalance) : current.netBalance,
      balance: importSelection.balance ? String(importedReferences.balance) : current.balance,
      income: importSelection.income ? String(importedReferences.income) : current.income,
      expenses: importSelection.expenses ? String(importedReferences.expenses) : current.expenses,
      goalContribution: importSelection.goalContribution ? String(importedReferences.goalContribution) : current.goalContribution,
    }));
    setImportMessage("Los valores seleccionados se copiaron a la simulación. Tus cuentas originales no cambiaron.");
  }

  const formatInput = (label: string, key: keyof ReferenceValues, placeholder: string) => (
    <label className="sim-reference-field">
      <span>{label}</span>
      <input inputMode="decimal" value={references[key]} placeholder={placeholder}
        onChange={(event) => setReferences((current) => ({ ...current, [key]: event.target.value }))} />
    </label>
  );

  return (
    <div className={`operations-page ${embedded ? "operations-embedded" : ""}`}>
      <main className="operations-main">
        {section === "simulator" ? (
          <>
            <header className="operations-heading">
              <div>
                <p className="operations-eyebrow">PLANIFICACIÓN · LABORATORIO FINANCIERO</p>
                <h1>Simulador de operaciones</h1>
                <p>Probá decisiones financieras, compará hasta tres escenarios y medí su impacto antes de llevarlas a la práctica.</p>
              </div>
            </header>

            <section className="sim-reference-panel">
              <div className="operations-section-heading">
                <div><p className="operations-eyebrow">PUNTO DE PARTIDA</p><h2>Tu situación de referencia</h2></div>
                <span>Valores editables · no modifican tus cuentas</span>
              </div>
              <div className="sim-reference-import">
                <div className="sim-reference-import-actions">
                  <button className="operations-secondary" type="button" onClick={() => void loadSavedReferences()} disabled={importLoading}>{importLoading ? "Leyendo mis datos…" : "Cargar mis datos guardados"}</button>
                  {importedReferences && <button className="operations-secondary" type="button" onClick={() => void loadSavedReferences()} disabled={importLoading}>Actualizar desde mis datos</button>}
                </div>
                {importedReferences && <div className="sim-import-preview">
                  <p>Datos en {importedReferences.currency} · {importedReferences.accountCount} cuentas · {importedReferences.movementCount} movimientos de los últimos 30 días.</p>
                  <div className="sim-import-options">
                    {([
                      ["netBalance", "Saldo neto", importedReferences.netBalance],
                      ["balance", "Saldo disponible", importedReferences.balance],
                      ["income", "Ingresos de los últimos 30 días", importedReferences.income],
                      ["expenses", "Gastos de los últimos 30 días", importedReferences.expenses],
                      ["goalContribution", "Aportes a objetivos de los últimos 30 días", importedReferences.goalContribution],
                    ] as const).map(([key, label, value]) => <label key={key}>
                      <input type="checkbox" checked={importSelection[key]} onChange={(event) => setImportSelection((current) => ({ ...current, [key]: event.target.checked }))} />
                      <span>{label}</span><strong>{money(value, currency)}</strong>
                    </label>)}
                  </div>
                  <button className="operations-primary" type="button" onClick={applySavedReferences}>Usar valores seleccionados</button>
                </div>}
                {importMessage && <p className="sim-help" role="status">{importMessage}</p>}
              </div>
              <div className="sim-reference-grid">
                {formatInput("Saldo neto", "netBalance", "Ej. 520000")}
                {formatInput("Saldo disponible", "balance", "Ej. 450000")}
                {formatInput("Ingresos mensuales", "income", "Ej. 900000")}
                {formatInput("Gastos mensuales", "expenses", "Ej. 620000")}
                {formatInput("Aporte mensual al objetivo", "goalContribution", "Ej. 50000")}
              </div>
              <p className="sim-help">Podés importar datos guardados o cargarlos manualmente. Ingresos, gastos y aportes se calculan con movimientos de los últimos 30 días en la moneda seleccionada. La importación solo copia valores a esta simulación; no altera tus datos originales.</p>
            </section>

            <section className="sim-builder">
              <div className="operations-section-heading">
                <div><p className="operations-eyebrow">NUEVA SIMULACIÓN</p><h2>Construí una operación hipotética</h2></div>
                <span>{scenarios.length}/3 escenarios</span>
              </div>
              <form className="operations-form sim-form" onSubmit={addScenario}>
                <div className="sim-form-grid">
                  <label>Nombre del escenario<input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Ej. Comprar ahora" maxLength={64} /></label>
                  <label>Tipo de operación<select value={operationType} onChange={(event) => setOperationType(event.target.value as OperationType)}>
                    {Object.entries(typeLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select></label>
                  <label>Importe ({currency})<input inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="Ej. 250000" /></label>
                  <label>Frecuencia<select value={frequency} onChange={(event) => setFrequency(event.target.value as Frequency)}>
                    <option value="once">Una sola vez</option><option value="monthly">Todos los meses</option>
                  </select></label>
                  <label>Horizonte de análisis (opcional)<select value={horizon} onChange={(event) => setHorizon(event.target.value)}>
                    {[1, 3, 6, 12, 18, 24].map((value) => <option key={value} value={value}>{value} {value === 1 ? "mes" : "meses"}</option>)}
                  </select></label>
                  <label>Objetivo relacionado<select value={goalId} onChange={(event) => setGoalId(event.target.value)}>
                    <option value="">Sin objetivo específico</option>
                    {goals.map((goal) => <option key={goal.id} value={goal.id}>{goal.title} · {money(goal.remaining_amount, goal.currency)} restantes</option>)}
                  </select></label>
                </div>
                <p className="sim-form-hint">No necesitás una fecha de finalización: la vista continua muestra 24 meses y podés recorrerla mes a mes. El horizonte elegido solo limita el resumen del escenario. Los aportes a objetivos reducen la liquidez disponible y aumentan el avance de esa meta. No se incluyen intereses, inflación, impuestos ni costos no informados.</p>
                {formError && <p className="operations-notice" role="alert">{formError}</p>}
                <div className="operations-form-actions"><button className="operations-primary" type="submit" disabled={scenarios.length >= 3}>Agregar escenario</button></div>
              </form>
            </section>

            <section className="sim-results">
              <div className="operations-section-heading">
                <div><p className="operations-eyebrow">COMPARACIÓN</p><h2>Escenarios y resultados</h2></div>
                <span>Proyección a {horizonMonths} meses</span>
              </div>
              {scenarios.length === 0 ? (
                <div className="operations-empty"><span>⌁</span><h3>Todavía no hay escenarios</h3><p>Creá una operación hipotética para ver su impacto y compararla con tu situación de referencia.</p></div>
              ) : (
                <>
                  <div className="sim-scenario-list">
                    {scenarios.map((scenario, index) => {
                      const result = projection(scenario, references, scenario.horizon);
                      const active = (selectedScenario?.id === scenario.id);
                      return <article key={scenario.id} className={`sim-scenario-card ${active ? "selected" : ""}`}>
                        <button type="button" className="sim-scenario-select" onClick={() => setSelectedScenarioId(scenario.id)} aria-pressed={active}>
                          <span className="sim-scenario-index">{String.fromCharCode(65 + index)}</span>
                          <span className="sim-scenario-name"><strong>{scenario.title}</strong><small>{typeLabels[scenario.type]} · {frequencyLabels[scenario.frequency]}</small></span>
                          <strong className={result.impact >= 0 ? "sim-positive" : "sim-negative"}>{signed(result.impact, scenario.currency)}</strong>
                        </button>
                        <div className="sim-scenario-footer"><span>{money(scenario.amount, scenario.currency)}</span><span>{scenario.horizon} meses</span><button type="button" onClick={() => removeScenario(scenario.id)} aria-label={`Eliminar escenario ${scenario.title}`}>Eliminar</button></div>
                      </article>;
                    })}
                  </div>
                  <div className="sim-detail-panel">
                    <div className="operations-section-heading"><div><p className="operations-eyebrow">ESCENARIO SELECCIONADO</p><h2>{selectedScenario?.title}</h2></div></div>
                    <div className="sim-kpi-grid">
                      <article><span>Saldo proyectado</span><strong>{money(selectedProjection.scenarioBalance, currency)}</strong><small>vs. {money(selectedProjection.baselineBalance, currency)} sin operación</small></article>
                      <article><span>Impacto acumulado</span><strong className={selectedProjection.impact >= 0 ? "sim-positive" : "sim-negative"}>{signed(selectedProjection.impact, currency)}</strong><small>En {selectedScenario?.horizon} meses</small></article>
                      <article><span>Disponible mensual</span><strong>{money(selectedProjection.monthlyAvailable, currency)}</strong><small>Después de la operación recurrente</small></article>
                    </div>
                    <div className="sim-timeline">
                      <div className="sim-timeline-heading">
                        <div><p className="operations-eyebrow">EVOLUCIÓN EN EL TIEMPO</p><strong>Proyección continua · 24 meses</strong></div>
                        <span>Mes {timelineMonth} de 24</span>
                      </div>
                      <div className="sim-chart-legend"><span><i className="base"/>Sin operación</span><span><i className="scenario"/>Con escenario</span></div>
                      <svg className="sim-line-chart" viewBox="0 0 720 220" role="img" aria-label="Gráfico interactivo de saldo proyectado durante 24 meses">
                        {[30,70,110,150,190].map((y) => <line key={y} x1="36" x2="684" y1={y} y2={y} className="sim-chart-grid"/>)}
                        <polyline points={baselinePath} className="sim-chart-line sim-chart-base"/>
                        <polyline points={scenarioPath} className="sim-chart-line sim-chart-scenario"/>
                        <line x1={timelineX(timelineMonth)} x2={timelineX(timelineMonth)} y1="22" y2="192" className="sim-chart-cursor"/>
                        <circle cx={timelineX(timelineMonth)} cy={timelineY(activeTimelinePoint.baseline)} r="5" className="sim-chart-dot-base"/>
                        <circle cx={timelineX(timelineMonth)} cy={timelineY(activeTimelinePoint.scenario)} r="5" className="sim-chart-dot-scenario"/>
                        <text x="36" y="212" className="sim-chart-label">Hoy</text>
                        <text x="360" y="212" textAnchor="middle" className="sim-chart-label">12 meses</text>
                        <text x="684" y="212" textAnchor="end" className="sim-chart-label">24 meses</text>
                      </svg>
                      <div className="sim-timeline-readout">
                        <div><span>Saldo sin operación</span><strong>{money(activeTimelinePoint.baseline, currency)}</strong></div>
                        <div><span>Saldo con escenario</span><strong>{money(activeTimelinePoint.scenario, currency)}</strong></div>
                        <div><span>Diferencia</span><strong className={activeTimelinePoint.scenario-activeTimelinePoint.baseline>=0?"sim-positive":"sim-negative"}>{signed(activeTimelinePoint.scenario-activeTimelinePoint.baseline,currency)}</strong></div>
                      </div>
                      <input className="sim-timeline-slider" type="range" min="0" max="24" step="1" value={timelineMonth} onChange={(event) => setTimelineMonth(Number(event.target.value))} aria-label="Desplazarse por meses de la proyección"/>
                      <div className="sim-timeline-controls"><button type="button" onClick={() => setTimelineMonth((month) => Math.max(0,month-1))} disabled={timelineMonth===0}>Mes anterior</button><button type="button" onClick={() => setTimelineMonth((month) => Math.min(24,month+1))} disabled={timelineMonth===24}>Mes siguiente</button></div>
                    </div>
                    <div className="sim-vera-link"><div><strong>¿Querés evaluar esta evolución?</strong><span>VERA GOLD puede analizar el recorrido mensual y comparar riesgos.</span></div><a href="/planificacion?section=vera">Analizar con VERA GOLD</a></div>
                    <div className="sim-bar-comparison">
                      <div><span>Sin operación</span><strong>{money(selectedProjection.baselineBalance, currency)}</strong></div>
                      <div className="sim-bar-track"><span style={{ width: `${Math.max(2, Math.min(100, Math.abs(selectedProjection.baselineBalance) / Math.max(1, Math.abs(selectedProjection.baselineBalance), Math.abs(selectedProjection.scenarioBalance)) * 100))}%` }} /></div>
                      <div><span>Con escenario</span><strong>{money(selectedProjection.scenarioBalance, currency)}</strong></div>
                      <div className="sim-bar-track scenario"><span style={{ width: `${Math.max(2, Math.min(100, Math.abs(selectedProjection.scenarioBalance) / Math.max(1, Math.abs(selectedProjection.baselineBalance), Math.abs(selectedProjection.scenarioBalance)) * 100))}%` }} /></div>
                    </div>
                    {selectedGoal && (
                      <div className="sim-goal-impact">
                        <p className="operations-eyebrow">IMPACTO EN OBJETIVO</p>
                        <strong>{selectedGoal.title}</strong>
                        <div className="sim-goal-comparison">
                          <span>Sin operación: {baselineMonthsToGoal === null ? "aporte no informado" : `aprox. ${baselineMonthsToGoal} meses`}</span>
                          <span>Con escenario: {scenarioMonthsToGoal === null ? "no estimable con estos datos" : `aprox. ${scenarioMonthsToGoal} meses`}</span>
                        </div>
                        <small>Estimación basada en el aporte mensual indicado y en el efecto recurrente del escenario; no garantiza una fecha de cumplimiento.</small>
                      </div>
                    )}
                  </div>
                </>
              )}
            </section>
            <p className="operations-footer-note">Simulación hipotética: no crea movimientos, no modifica saldos ni ejecuta pagos. Los escenarios permanecen en esta sesión; el guardado permanente se incorporará en la revisión de persistencia de todos los módulos. {loadingGoals ? "Cargando objetivos…" : goalsMessage ? `No se pudieron cargar objetivos: ${goalsMessage}` : ""}</p>
          </>
        ) : (
          <section className="sim-copilot">
            <div className="sim-copilot-heading">
              <div><p className="operations-eyebrow">COPILOTO FINANCIERO</p><h1>VERA GOLD</h1><p>Analiza tus escenarios, explica riesgos y te ayuda a comparar alternativas antes de decidir.</p></div>
              <span className="sim-copilot-mark">✦</span>
            </div>
            <div className="sim-copilot-context">
              <strong>Contexto que recibirá VERA</strong>
              <span>{scenarios.length} escenarios · moneda {currency} · horizonte {horizonMonths} meses</span>
              <small>Al solicitar el análisis, se enviarán los valores de referencia y escenarios que ingresaste. No se ejecutará ninguna operación.</small>
            </div>
            <form className="operations-form" onSubmit={askCopilot}>
              <label>¿Qué querés que analice?
                <textarea rows={3} value={copilotQuestion} onChange={(event) => setCopilotQuestion(event.target.value)} placeholder="Ej. ¿Cuál alternativa cuida mejor mi liquidez y me permite llegar antes a mi objetivo?" />
              </label>
              {copilotError && <p className="operations-notice" role="alert">{copilotError}</p>}
              <div className="operations-form-actions"><button className="operations-primary" type="submit" disabled={copilotLoading}>{copilotLoading ? "VERA está analizando…" : "Analizar con VERA GOLD"}</button></div>
            </form>
            {copilotReply && <article className="sim-copilot-reply"><p className="operations-eyebrow">ANÁLISIS DE VERA GOLD</p><div>{copilotReply}</div></article>}
            <p className="operations-footer-note">VERA GOLD actúa como copiloto: analiza y recomienda. Cualquier modificación de cuentas, movimientos u objetivos requiere tu aprobación explícita.</p>
          </section>
        )}
      </main>
    </div>
  );
}
