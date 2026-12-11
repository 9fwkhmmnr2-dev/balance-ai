"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { supabase } from "@/lib/supabase";
import MobileMenu from "./mobile-menu";
import HomeQuickAccess from "./home-quick-access";

type Movement = { id: string; type: "income" | "expense"; amount: number; currency: string; movement_date: string; category: string | null; voided_at: string | null };
type BusinessMovement = { id: string; type: "income" | "expense"; amount: number; currency: string; movement_date: string; category: string | null };
type StockMovement = { id: string; movement_type: "purchase" | "sale" | "return" | "adjustment"; quantity: number; total_amount: number; amount_paid: number; unit_cost: number; currency: string; movement_date: string };
type Variant = { quantity: number; average_cost: number; currency: string };
type MonthlyValue = { key: string; label: string; first: number; second: number };

const todayKey = () => {
  const date = new Date();
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
};
const money = (amount: number, currency: string) => {
  try { return new Intl.NumberFormat("es-AR", { style: "currency", currency, maximumFractionDigits: 0 }).format(amount); }
  catch { return amount.toLocaleString("es-AR") + " " + currency; }
};
const totalsByCurrency = (rows: Array<{ currency: string }>, value: (row: any) => number) => {
  const totals = new Map<string, number>();
  rows.forEach(row => totals.set(row.currency, (totals.get(row.currency) ?? 0) + value(row)));
  return totals;
};
const lines = (values: Map<string, number>) => Array.from(values.entries()).filter(([, amount]) => amount !== 0).sort(([a], [b]) => a.localeCompare(b));
const monthRange = () => {
  const now = new Date();
  return Array.from({ length: 6 }, (_, index) => {
    const date = new Date(now.getFullYear(), now.getMonth() - 5 + index, 1);
    const key = [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0")].join("-");
    return { key, label: new Intl.DateTimeFormat("es-AR", { month: "short" }).format(date).replace(".", "") };
  });
};
const buildMonthly = <T extends { movement_date: string; currency: string }>(
  rows: T[], currency: string, first: (row: T) => number, second: (row: T) => number,
): MonthlyValue[] => {
  const months = monthRange();
  return months.map(month => {
    const matches = rows.filter(row => row.currency === currency && row.movement_date.slice(0, 7) === month.key);
    return { ...month, first: matches.reduce((sum, row) => sum + first(row), 0), second: matches.reduce((sum, row) => sum + second(row), 0) };
  });
};

function ComparisonChart({ title, description, data, firstLabel, secondLabel, currency }: {
  title: string; description: string; data: MonthlyValue[]; firstLabel: string; secondLabel: string; currency: string;
}) {
  const maximum = Math.max(1, ...data.flatMap(item => [item.first, item.second]));
  const chartWidth = 360;
  const base = 91;
  const groupWidth = chartWidth / Math.max(1, data.length);
  const barWidth = 13;
  const heightFor = (value: number) => Math.max(value > 0 ? 2 : 0, value / maximum * 74);
  return (
    <article className="ft-home-card ft-business-chart-card">
      <div className="ft-home-card-head"><div><span className="ft-home-eyebrow">EVOLUCIÓN · {currency}</span><h2>{title}</h2></div></div>
      <p className="ft-home-card-note">{description}</p>
      <div className="ft-business-chart-legend">
        <span><i className="income" />{firstLabel}</span><span><i className="expense" />{secondLabel}</span>
      </div>
      <svg className="ft-business-chart" viewBox={`0 0 ${chartWidth} 116`} role="img" aria-label={title + ", últimos seis meses"}>
        <line x1="0" y1={base} x2={chartWidth} y2={base} stroke="rgba(255,255,255,.12)" strokeWidth="1" />
        {data.map((item, index) => {
          const center = groupWidth * index + groupWidth / 2;
          const firstHeight = heightFor(item.first);
          const secondHeight = heightFor(item.second);
          return (
            <g key={item.key}>
              <rect x={center - barWidth - 2} y={base - firstHeight} width={barWidth} height={firstHeight} rx="3" fill="#9EBCA5" opacity=".95" />
              <rect x={center + 2} y={base - secondHeight} width={barWidth} height={secondHeight} rx="3" fill="#D58C83" opacity=".95" />
              <text x={center} y="108" textAnchor="middle" fill="#938D82" fontSize="9">{item.label}</text>
            </g>
          );
        })}
      </svg>
      {!data.some(item => item.first || item.second) && <p className="ft-home-chart-empty">Todavía no hay movimientos en este período.</p>}
      <p className="ft-home-footnote">Importes registrados por mes. No se convierten ni se mezclan monedas.</p>
    </article>
  );
}

export default function BusinessDashboardCards({ workspaceId, workspaceName, currency, workspaceSelector }: {
  workspaceId: string;
  workspaceName: string;
  currency: string;
  workspaceSelector?: ReactNode;
}) {
  const [capitalMovements, setCapitalMovements] = useState<Movement[]>([]);
  const [businessMovements, setBusinessMovements] = useState<BusinessMovement[]>([]);
  const [stockMovements, setStockMovements] = useState<StockMovement[]>([]);
  const [variants, setVariants] = useState<Variant[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedCurrency, setSelectedCurrency] = useState(currency);
  const [selectedMonth, setSelectedMonth] = useState(todayKey().slice(0, 7));
  const month = selectedMonth;
  const monthOptions = Array.from({ length: 12 }, (_, index) => {
    const date = new Date(new Date().getFullYear(), new Date().getMonth() - index, 1);
    return { value: [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0")].join("-"), label: new Intl.DateTimeFormat("es-AR", { month: "long", year: "numeric" }).format(date) };
  });

  const load = useCallback(async () => {
    setError("");
    const [capitalResult, businessResult, stockResult, variantsResult] = await Promise.all([
      supabase.from("movements").select("id,type,amount,currency,movement_date,category,voided_at").eq("workspace_id", workspaceId).eq("category", "Aporte de capital").is("voided_at", null),
      supabase.from("finance_organizer_business_movements").select("id,type,amount,currency,movement_date,category").eq("workspace_id", workspaceId).order("movement_date", { ascending: false }).limit(1000),
      supabase.from("finance_organizer_stock_movements").select("id,movement_type,quantity,total_amount,amount_paid,unit_cost,currency,movement_date").eq("workspace_id", workspaceId).order("movement_date", { ascending: false }).limit(1000),
      supabase.from("finance_organizer_stock_variants").select("quantity,average_cost,currency").eq("workspace_id", workspaceId),
    ]);
    const failed = [capitalResult, businessResult, stockResult, variantsResult].find(result => result.error);
    if (failed?.error) { setError("No pudimos cargar el panorama del negocio. " + failed.error.message); setLoading(false); return; }
    setCapitalMovements((capitalResult.data ?? []) as Movement[]);
    setBusinessMovements((businessResult.data ?? []) as BusinessMovement[]);
    setStockMovements((stockResult.data ?? []) as StockMovement[]);
    setVariants((variantsResult.data ?? []) as Variant[]);
    setLoading(false);
  }, [workspaceId]);

  useEffect(() => {
    setLoading(true);
    void load();
    const refresh = () => { void load(); };
    window.addEventListener("finance:movement-saved", refresh);
    window.addEventListener("finance:stock-saved", refresh);
    window.addEventListener("finance:business-movement-saved", refresh);
    return () => {
      window.removeEventListener("finance:movement-saved", refresh);
      window.removeEventListener("finance:stock-saved", refresh);
      window.removeEventListener("finance:business-movement-saved", refresh);
    };
  }, [load]);

  const currentBusinessMovements = useMemo(() => businessMovements.filter(item => item.movement_date.slice(0, 7) === month), [businessMovements, month]);
  const currentStockMovements = useMemo(() => stockMovements.filter(item => item.movement_date.slice(0, 7) === month), [stockMovements, month]);
  const capital = useMemo(() => totalsByCurrency(capitalMovements, item => Number(item.amount)), [capitalMovements]);
  const operatingIncome = useMemo(() => totalsByCurrency(currentBusinessMovements.filter(item => item.type === "income"), item => Number(item.amount)), [currentBusinessMovements]);
  const operatingExpenses = useMemo(() => totalsByCurrency(currentBusinessMovements.filter(item => item.type === "expense"), item => Number(item.amount)), [currentBusinessMovements]);
  const sales = useMemo(() => totalsByCurrency(currentStockMovements.filter(item => item.movement_type === "sale"), item => Number(item.total_amount)), [currentStockMovements]);
  const purchases = useMemo(() => totalsByCurrency(currentStockMovements.filter(item => item.movement_type === "purchase"), item => Number(item.total_amount)), [currentStockMovements]);
  const collected = useMemo(() => totalsByCurrency(currentStockMovements.filter(item => item.movement_type === "sale"), item => Number(item.amount_paid)), [currentStockMovements]);
  const paidForStock = useMemo(() => totalsByCurrency(currentStockMovements.filter(item => item.movement_type === "purchase"), item => Number(item.amount_paid)), [currentStockMovements]);
  const stockValue = useMemo(() => totalsByCurrency(variants, item => Number(item.quantity) * Number(item.average_cost)), [variants]);
  const grossMargin = useMemo(() => totalsByCurrency(currentStockMovements.filter(item => item.movement_type === "sale"), item => Number(item.total_amount) - Number(item.quantity) * Number(item.unit_cost)), [currentStockMovements]);
  const currencies = useMemo(() => Array.from(new Set([
    ...capital.keys(), ...operatingIncome.keys(), ...operatingExpenses.keys(), ...sales.keys(), ...purchases.keys(), ...stockValue.keys(),
  ])).sort((a, b) => a === currency ? -1 : b === currency ? 1 : a.localeCompare(b)), [capital, operatingIncome, operatingExpenses, sales, purchases, stockValue, currency]);
  useEffect(() => {
    if (currencies.length && !currencies.includes(selectedCurrency)) setSelectedCurrency(currencies[0]);
    else if (!currencies.length && selectedCurrency !== currency) setSelectedCurrency(currency);
  }, [currencies, selectedCurrency, currency]);

  const operatingResult = (operatingIncome.get(selectedCurrency) ?? 0) - (operatingExpenses.get(selectedCurrency) ?? 0);
  const stockMargin = grossMargin.get(selectedCurrency) ?? 0;
  const invested = capital.get(selectedCurrency) ?? 0;
  const inventory = stockValue.get(selectedCurrency) ?? 0;
  const hasOperatingData = currentBusinessMovements.some(item => item.currency === selectedCurrency);
  const hasStockSales = currentStockMovements.some(item => item.currency === selectedCurrency && item.movement_type === "sale");
  const hasHealthData = hasOperatingData || hasStockSales;
  const healthStatus = !hasHealthData ? "Sin datos suficientes" : operatingResult >= 0 && (!hasStockSales || stockMargin >= 0) ? "Panorama favorable" : operatingResult < 0 && (!hasStockSales || stockMargin < 0) ? "Requiere atención" : "Panorama mixto";
  const healthClass = !hasHealthData ? "neutral" : healthStatus === "Panorama favorable" ? "positive" : healthStatus === "Requiere atención" ? "negative" : "neutral";
  const clampScore = (value: number) => Math.max(0, Math.min(100, Math.round(value)));
  const operatingScore = hasOperatingData
    ? clampScore(50 + ((operatingIncome.get(selectedCurrency) ?? 0) > 0 ? operatingResult / (operatingIncome.get(selectedCurrency) ?? 1) * 100 : 0))
    : null;
  const salesTotal = sales.get(selectedCurrency) ?? 0;
  const marginScore = hasStockSales && salesTotal > 0 ? clampScore((stockMargin / salesTotal) * 200) : null;
  const stockVariants = variants.filter(item => item.currency === selectedCurrency);
  const inventoryScore = stockVariants.length
    ? clampScore(stockVariants.some(item => Number(item.quantity) > 0) ? 85 : 35)
    : null;
  const stockTransactions = currentStockMovements.filter(item => item.currency === selectedCurrency && (item.movement_type === "sale" || item.movement_type === "purchase"));
  const transactionTotal = stockTransactions.reduce((sum, item) => sum + Number(item.total_amount), 0);
  const settledTotal = stockTransactions.reduce((sum, item) => sum + Number(item.amount_paid), 0);
  const cashScore = transactionTotal > 0 ? clampScore((settledTotal / transactionTotal) * 100) : null;
  const healthComponents = [
    { label: "Resultado operativo", score: operatingScore, weight: 30 },
    { label: "Margen de ventas", score: marginScore, weight: 30 },
    { label: "Control de inventario", score: inventoryScore, weight: 20 },
    { label: "Cobros y pagos", score: cashScore, weight: 20 },
  ].filter((item): item is { label: string; score: number; weight: number } => item.score !== null);
  const healthWeight = healthComponents.reduce((sum, item) => sum + item.weight, 0);
  const healthScore = healthWeight > 0
    ? Math.round(healthComponents.reduce((sum, item) => sum + item.score * item.weight, 0) / healthWeight)
    : null;
  const healthTone = healthScore === null ? "is-incomplete" : healthScore >= 80 ? "is-good" : healthScore >= 60 ? "is-medium" : "is-attention";
  const healthLabel = healthScore === null ? "Datos insuficientes" : healthScore >= 80 ? "Salud favorable" : healthScore >= 60 ? "En observación" : "Requiere atención";

  const operatingChart = useMemo(() => buildMonthly(
    businessMovements.filter(item => item.type === "income" || item.type === "expense"),
    selectedCurrency,
    item => item.type === "income" ? Number(item.amount) : 0,
    item => item.type === "expense" ? Number(item.amount) : 0,
  ), [businessMovements, selectedCurrency]);
  const stockChart = useMemo(() => buildMonthly(
    stockMovements.filter(item => item.movement_type === "sale" || item.movement_type === "purchase"),
    selectedCurrency,
    item => item.movement_type === "sale" ? Number(item.total_amount) : 0,
    item => item.movement_type === "purchase" ? Number(item.total_amount) : 0,
  ), [stockMovements, selectedCurrency]);

  const metricCard = (title: string, subtitle: string, values: Map<string, number>) => (
    <article className="ft-home-card">
      <div className="ft-home-card-head"><div><span className="ft-home-eyebrow">NEGOCIO · {workspaceName}</span><h2>{title}</h2></div></div>
      {lines(values).length ? lines(values).map(([code, amount]) => (
        <div className="ft-home-currency-line" key={code}><span>{code}</span><strong>{money(amount, code)}</strong></div>
      )) : <p className="ft-home-card-note">Todavía no hay registros para mostrar.</p>}
      <p className="ft-home-card-note">{subtitle}</p>
    </article>
  );

  const comparisonCard = (title: string, firstLabel: string, first: Map<string, number>, secondLabel: string, second: Map<string, number>, resultLabel: string, result: (code: string) => number, subtitle: string) => (
    <article className="ft-home-card">
      <div className="ft-home-card-head"><div><span className="ft-home-eyebrow">COMPARACIÓN · {workspaceName}</span><h2>{title}</h2></div></div>
      {currencies.length ? currencies.map(code => (
        <div className="ft-business-comparison-block" key={code}>
          <div className="ft-home-quote"><span>{code} · {firstLabel}</span><strong>{money(first.get(code) ?? 0, code)}</strong></div>
          <div className="ft-home-quote"><span>{secondLabel}</span><strong>{money(second.get(code) ?? 0, code)}</strong></div>
          <div className="ft-home-quote"><span>{resultLabel}</span><strong className={result(code) >= 0 ? "is-positive" : "is-negative"}>{money(result(code), code)}</strong></div>
        </div>
      )) : <p className="ft-home-card-note">Cuando registres operaciones, vas a ver la comparación por moneda.</p>}
      <p className="ft-home-card-note">{subtitle}</p>
    </article>
  );

  if (loading) return <div className="ft-home"><div className="organizer-state">Preparando el panorama del negocio…</div></div>;

  return (
    <div className="ft-home">
      <header className="ft-home-header dashboard-identity-compact">
        <MobileMenu />
        <div className="ft-home-brand">FINANCE<span>.</span>TRACK<p>Panorama financiero · {workspaceName}</p></div>
        {workspaceSelector}
      </header>
      <HomeQuickAccess />
      {error && <section className="ft-home-card"><p className="ft-home-card-note">{error}</p><button type="button" className="text-button" onClick={() => { setLoading(true); void load(); }}>Reintentar</button></section>}
      <section className="ft-home-grid" aria-label="Resumen y análisis del negocio">
        {!capitalMovements.length && !businessMovements.length && !stockMovements.length && !variants.length && <div className="ft-business-empty-banner">
          <div><strong>Tu negocio todavía no tiene movimientos.</strong><span>Registrá el primero para empezar a ver su salud y evolución.</span></div>
          <a href="/organizador">Abrir operaciones</a>
        </div>}
        <article className="ft-home-card ft-home-pulse ft-business-health">
          <div className="ft-home-card-head"><div><span className="ft-home-eyebrow">ESTADO GENERAL · NEGOCIO</span><h2>Salud del negocio</h2></div><span className={`ft-business-health-status ${healthClass}`}>{healthStatus}</span></div>
          <div className="ft-home-health-layout">
            <div className={"ft-home-health-score " + healthTone}>
              <strong>{healthScore === null ? "—" : healthScore}</strong><span>/100</span><small>{healthLabel}</small>
            </div>
            <div className="ft-home-health-details">
              <div className="ft-home-health-summary">
                <div><span>Resultado operativo</span><strong className={operatingResult >= 0 ? "is-positive" : "is-negative"}>{money(operatingResult, selectedCurrency)}</strong></div>
                <div><span>Margen bruto de ventas</span><strong className={stockMargin >= 0 ? "is-positive" : "is-negative"}>{money(stockMargin, selectedCurrency)}</strong></div>
                <div><span>Stock valorizado</span><strong>{money(inventory, selectedCurrency)}</strong></div>
              </div>
              <div className="ft-home-health-components">
                {healthComponents.map(item => <div className="ft-home-health-component" key={item.label}><span>{item.label}</span><div><i className={item.score >= 80 ? "is-good" : item.score >= 60 ? "is-medium" : "is-attention"} style={{ width: item.score + "%" }} /></div><strong>{item.score}</strong></div>)}
              </div>
              <small className="ft-home-footnote">{healthScore === null ? "Necesitamos movimientos o inventario para calcular el diagnóstico." : healthComponents.length < 4 ? "Índice parcial: algunas dimensiones todavía no tienen datos suficientes." : "Índice orientativo basado en operaciones, margen, inventario y cobros/pagos. No reemplaza un balance contable."}</small>
            </div>
          </div>
          <div className="ft-business-health-details">
            <div><span>Capital aportado</span><strong>{money(invested, selectedCurrency)}</strong></div>
            <div><span>Stock / capital</span><strong>{invested > 0 ? Math.round(inventory / invested * 100) + "%" : "—"}</strong></div>
          </div>
        </article>

        {comparisonCard("Ingresos vs. gastos operativos", "Ingresos", operatingIncome, "Gastos", operatingExpenses, "Resultado operativo", code => (operatingIncome.get(code) ?? 0) - (operatingExpenses.get(code) ?? 0), "Movimientos generales del negocio del mes actual. Los aportes de capital no cuentan como ingresos operativos.")}
        {comparisonCard("Ventas vs. compras de mercadería", "Ventas", sales, "Compras", purchases, "Diferencia de ventas y compras", code => (sales.get(code) ?? 0) - (purchases.get(code) ?? 0), "Importes totales de Stock del mes. Esta diferencia no equivale a ganancia: no descuenta todos los costos.")}

        <div className="ft-business-analysis-toolbar">
          <div className="ft-business-analysis-filters">
            <label><span>Mes</span><select aria-label="Mes de análisis" value={selectedMonth} onChange={event => setSelectedMonth(event.target.value)}>{monthOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
            <label><span>Moneda</span><select aria-label="Moneda de análisis" value={selectedCurrency} onChange={event => setSelectedCurrency(event.target.value)}>{Array.from(new Set([currency, ...currencies])).map(code => <option key={code} value={code}>{code}</option>)}</select></label>
          </div>
        </div>
        <ComparisonChart title="Ingresos y gastos" description="Actividad operativa de los últimos seis meses." data={operatingChart} firstLabel="Ingresos" secondLabel="Gastos" currency={selectedCurrency} />
        <ComparisonChart title="Ventas y compras" description="Movimientos de mercadería de los últimos seis meses." data={stockChart} firstLabel="Ventas" secondLabel="Compras" currency={selectedCurrency} />

        {metricCard("Capital aportado", "Aportes registrados aparte de las ventas y los ingresos operativos.", capital)}
        {metricCard("Stock valorizado", "Valor actual de las existencias según costo promedio.", stockValue)}
        {comparisonCard("Cobros vs. pagos de mercadería", "Cobrado por ventas", collected, "Pagado por compras", paidForStock, "Diferencia de caja", code => (collected.get(code) ?? 0) - (paidForStock.get(code) ?? 0), "Solo dinero efectivamente cobrado y pagado; no incluye saldos pendientes.")}
      </section>
    </div>
  );
}
