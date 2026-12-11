"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { supabase } from "@/lib/supabase";
import MobileMenu from "./mobile-menu";
import HomeQuickAccess from "./home-quick-access";

type Movement = { id: string; type: "income" | "expense"; amount: number; currency: string; movement_date: string; category: string | null; voided_at: string | null };
type BusinessMovement = { id: string; type: "income" | "expense"; amount: number; currency: string; movement_date: string; category: string | null };
type StockMovement = { id: string; movement_type: "purchase" | "sale" | "return" | "adjustment"; quantity: number; total_amount: number; amount_paid: number; unit_cost: number; currency: string; movement_date: string };
type Variant = { quantity: number; average_cost: number; currency: string };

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
  const month = todayKey().slice(0, 7);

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

  const metricCard = (title: string, subtitle: string, values: Map<string, number>, note?: string) => (
    <article className="ft-home-card">
      <div className="ft-home-card-head"><div><span className="ft-home-eyebrow">NEGOCIO · {workspaceName}</span><h2>{title}</h2></div></div>
      {lines(values).length ? lines(values).map(([code, amount]) => (
        <div className="ft-home-currency-line" key={code}><span>{code}</span><strong>{money(amount, code)}</strong></div>
      )) : <p className="ft-home-card-note">Todavía no hay registros para mostrar.</p>}
      <p className="ft-home-card-note">{subtitle}{note ? " · " + note : ""}</p>
    </article>
  );

  if (loading) return <div className="ft-home"><div className="organizer-state">Preparando el panorama del negocio…</div></div>;

  return (
    <div className="ft-home">
      <header className="ft-home-header dashboard-identity-compact">
        <MobileMenu />
        <div className="ft-home-brand">FINANCE<span>.</span>TRACK<p>Panorama financiero · {workspaceName}</p></div>
      </header>
      {workspaceSelector}
      <HomeQuickAccess />
      {error && <section className="ft-home-card"><p className="ft-home-card-note">{error}</p><button type="button" className="text-button" onClick={() => { setLoading(true); void load(); }}>Reintentar</button></section>}
      <section className="ft-home-grid" aria-label="Resumen financiero del negocio">
        {metricCard("Capital aportado", "Aportes registrados por separado de las ventas y los ingresos operativos.", capital)}
        {metricCard("Ventas del mes", "Ventas registradas en Stock durante el mes actual.", sales)}
        {metricCard("Compras de mercadería", "Valor total de las compras registradas en Stock este mes.", purchases)}
        {metricCard("Stock valorizado", "Existencias actuales por costo promedio, sin mezclar monedas.", stockValue)}
        {metricCard("Ingresos operativos", "Ingresos generales del negocio registrados este mes.", operatingIncome)}
        {metricCard("Gastos operativos", "Gastos generales del negocio registrados este mes.", operatingExpenses)}
        {metricCard("Cobros de ventas", "Dinero efectivamente cobrado por ventas este mes.", collected)}
        {metricCard("Pagos de mercadería", "Dinero efectivamente pagado por compras este mes.", paidForStock)}
        <article className="ft-home-card ft-home-pulse">
          <div className="ft-home-card-head"><div><span className="ft-home-eyebrow">ANÁLISIS · COMPARACIONES</span><h2>Capital y evolución del negocio</h2></div><a href="/organizador">Ver Organizador</a></div>
          {currencies.length ? currencies.map(code => {
            const invested = capital.get(code) ?? 0;
            const inventory = stockValue.get(code) ?? 0;
            const income = operatingIncome.get(code) ?? 0;
            const expense = operatingExpenses.get(code) ?? 0;
            const margin = grossMargin.get(code) ?? 0;
            const ratio = invested > 0 ? Math.round(inventory / invested * 100) : null;
            return (
              <div className="ft-home-business-comparison" key={code}>
                <div className="ft-home-quote"><span>{code} · Capital aportado</span><strong>{money(invested, code)}</strong></div>
                <div className="ft-home-quote"><span>Valor actual del stock</span><strong>{money(inventory, code)}</strong></div>
                {ratio !== null && <div className="ft-home-quote"><span>Stock / capital aportado</span><strong>{ratio}%</strong></div>}
                <div className="ft-home-quote"><span>Resultado operativo del mes</span><strong className={income - expense >= 0 ? "is-positive" : "is-negative"}>{money(income - expense, code)}</strong></div>
                <div className="ft-home-quote"><span>Margen bruto de Stock este mes</span><strong className={margin >= 0 ? "is-positive" : "is-negative"}>{money(margin, code)}</strong></div>
              </div>
            );
          }) : <p className="ft-home-card-note">Cuando registres aportes, operaciones o productos, vas a ver las comparaciones por moneda.</p>}
          <p className="ft-home-footnote">Las métricas se calculan con registros reales. El capital aportado no se suma a los ingresos operativos; las monedas se mantienen separadas. La relación entre stock y capital es una comparación de valores, no una medida de rentabilidad.</p>
        </article>
      </section>
    </div>
  );
}
