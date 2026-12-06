"use client";

import { useEffect, useMemo, useState } from "react";
import MobileMenu from "../components/mobile-menu";

type Account = { id: string; name: string; currency: string; balance: number };
type Movement = { id: string; description: string; category: string; date: string; type: "income" | "expense"; amount: number };
type WidgetId = "pulse" | "liquidity" | "cashflow" | "currency" | "activity" | "vera";
type Widget = { id: WidgetId; enabled: boolean };
type Period = "daily" | "weekly" | "monthly" | "yearly";
type LocalQuote = { id: string; currency: string; buy: number; sell: number; lastScrapedAt: string; stale: boolean; marketClosed: boolean };

const defaults: Widget[] = [
  { id: "pulse", enabled: true },
  { id: "liquidity", enabled: true },
  { id: "cashflow", enabled: true },
  { id: "currency", enabled: true },
  { id: "activity", enabled: true },
  { id: "vera", enabled: true }
];
const definitions: Record<WidgetId, { title: string; module: string; description: string }> = {
  pulse: { title: "Pulso financiero", module: "Inicio", description: "Tu resultado neto del período" },
  liquidity: { title: "Liquidez disponible", module: "Mis cuentas", description: "Saldo de tus cuentas activas" },
  cashflow: { title: "Ingresos y gastos", module: "Movimientos", description: "Comparación del período" },
  activity: { title: "Actividad reciente", module: "Movimientos", description: "Tus últimos registros" },
  vera: { title: "Lectura de VERA", module: "VERA", description: "Una lectura basada en tus datos" },
  currency: { title: "Comparador de monedas", module: "Conversor", description: "Compará tu moneda local con USD o EUR" }
};
function formatMoney(value: number, currency: string) {
  try { return new Intl.NumberFormat("es-AR", { style: "currency", currency, maximumFractionDigits: 0 }).format(value); }
  catch { return currency + " " + Math.round(value).toLocaleString("es-AR"); }
}

export default function SmartHomeWidgets(props: {
  currency: string; period: Period; periodLabel: string; periodNet: number; income: number; expenses: number; accountTotal: number;
  accounts: Account[]; recent: Movement[]; trend: number[]; veraTitle: string; veraDescription: string; onRefresh: () => void; onPeriodChange: (period: Period) => void;
}) {
  const [widgets, setWidgets] = useState<Widget[]>(defaults);
  const [editorOpen, setEditorOpen] = useState(false);
  const baseCurrency = (props.currency || "ARS").trim().toUpperCase();
  const [comparisonCurrency, setComparisonCurrency] = useState<"USD" | "EUR">(baseCurrency === "USD" ? "EUR" : "USD");
  const [quotes, setQuotes] = useState<LocalQuote[]>([]);
  const [quotesLoading, setQuotesLoading] = useState(true);
  const [quotesError, setQuotesError] = useState("");
  const enabled = useMemo(() => widgets.filter((widget) => widget.enabled), [widgets]);

  useEffect(() => {
    setComparisonCurrency(baseCurrency === "USD" ? "EUR" : "USD");
  }, [baseCurrency]);

  useEffect(() => {
    let active = true;
    fetch("/api/currency-quotes", { cache: "no-store" }).then(async (response) => {
      const payload = await response.json() as { quotes?: LocalQuote[]; error?: string };
      if (!response.ok) throw new Error(payload.error || "No pudimos consultar las cotizaciones.");
      if (active) setQuotes(Array.isArray(payload.quotes) ? payload.quotes : []);
    }).catch((error: unknown) => {
      if (active) setQuotesError(error instanceof Error ? error.message : "No pudimos consultar las cotizaciones.");
    }).finally(() => { if (active) setQuotesLoading(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("finance-track-smart-home-v1");
      if (!saved) return;
      const parsed = JSON.parse(saved) as { widgets?: Widget[] };
      if (Array.isArray(parsed.widgets)) {
        const valid = parsed.widgets.filter((item) => item && definitions[item.id] && typeof item.enabled === "boolean");
        const normalized = defaults.map((item) => {
          const savedWidget = valid.find((candidate) => candidate.id === item.id);
          return savedWidget ? { id: item.id, enabled: savedWidget.enabled } : item;
        });
        setWidgets(normalized);
      }
    } catch { /* Se conserva la configuración predeterminada si el dato local no es válido. */ }
  }, []);
  useEffect(() => {
    window.localStorage.setItem("finance-track-smart-home-v1", JSON.stringify({ widgets }));
  }, [widgets]);

  function toggle(id: WidgetId) {
    setWidgets((current) => {
      const target = current.find((item) => item.id === id);
      if (!target?.enabled && current.filter((item) => item.enabled && definitions[item.id].module === definitions[id].module).length >= 2) return current;
      return current.map((item) => item.id === id ? { ...item, enabled: !item.enabled } : item);
    });
  }
  const maxCashflow = Math.max(1, props.income, props.expenses);
  const trendMin = Math.min(0, ...props.trend);
  const trendMax = Math.max(1, ...props.trend);
  const trendPoints = props.trend.map((value, index) => {
    const x = 3 + index / Math.max(1, props.trend.length - 1) * 94;
    const y = 27 - ((value - trendMin) / Math.max(1, trendMax - trendMin)) * 22;
    return `${x},${y}`;
  }).join(" ");
  const usdQuote = quotes.find((quote) => quote.currency === "USD" && quote.id === "oficial");
  const eurQuote = quotes.find((quote) => quote.currency === "EUR" && quote.id === "euro");
  const targetQuote = comparisonCurrency === "USD" ? usdQuote : eurQuote;
  let comparisonRate: number | null = null;
  if (baseCurrency === "ARS" && targetQuote && !targetQuote.stale) comparisonRate = targetQuote.sell;
  if (baseCurrency === "USD" && comparisonCurrency === "EUR" && eurQuote && usdQuote && !eurQuote.stale && !usdQuote.stale) comparisonRate = eurQuote.sell / usdQuote.buy;
  if (baseCurrency === "EUR" && comparisonCurrency === "USD" && eurQuote && usdQuote && !eurQuote.stale && !usdQuote.stale) comparisonRate = usdQuote.sell / eurQuote.buy;
  const quoteUsable = comparisonRate !== null && Number.isFinite(comparisonRate);
  const comparisonSupported = ["ARS", "USD", "EUR"].includes(baseCurrency) && baseCurrency !== comparisonCurrency;
  const comparisonLabel = comparisonRate !== null && Number.isFinite(comparisonRate)
    ? new Intl.NumberFormat("es-AR", { style: "currency", currency: baseCurrency, maximumFractionDigits: 2 }).format(comparisonRate)
    : "";

  return (
    <div className="smart-home">
      <header className="dashboard-identity-compact" aria-label="FINANCETRACK">
        <MobileMenu />
        <div className="dashboard-identity-brand">FINANCE<span>.</span>TRACK</div>
        <p>Entendé qué está pasando con tu dinero.</p>
        <button className="smart-home-customize" type="button" aria-label="Personalizar Inicio" onClick={() => setEditorOpen((open) => !open)}><span><i/><i/><i/><i/></span></button>
      </header>

      {editorOpen && <section className="smart-home-editor">
        <div className="smart-home-editor-heading"><div><span className="eyebrow">PERSONALIZACIÓN</span><h2>Tu Inicio inteligente</h2></div><button type="button" onClick={() => setEditorOpen(false)} aria-label="Cerrar personalización">×</button></div>
        <p className="smart-home-editor-hint">Activá o quitá widgets. Podés tener hasta dos por módulo.</p>
        <div className="smart-home-widget-options">
          {(Object.keys(definitions) as WidgetId[]).map((id) => {
            const widget = widgets.find((item) => item.id === id)!;
            const count = enabled.filter((item) => definitions[item.id].module === definitions[id].module).length;
            const blocked = !widget.enabled && count >= 2;
            return <div className="smart-home-option" key={id}>
              <div><strong>{definitions[id].title}</strong><small>{definitions[id].module} · {definitions[id].description}</small></div>
              <button type="button" disabled={blocked} className={widget.enabled ? "is-enabled" : ""} onClick={() => toggle(id)}>{widget.enabled ? "Activo" : blocked ? "Límite" : "Agregar"}</button>
            </div>;
          })}
        </div>
      </section>}

      <div className="smart-home-grid">
        {[...enabled].sort((a, b) => (["pulse", "liquidity", "cashflow", "currency", "vera", "activity"] as WidgetId[]).indexOf(a.id) - (["pulse", "liquidity", "cashflow", "currency", "vera", "activity"] as WidgetId[]).indexOf(b.id)).map((widget) => <article className={`smart-widget smart-widget-${widget.id}`} key={widget.id}>
          <div className="smart-widget-heading"><div><span>{definitions[widget.id].module}</span><h2>{definitions[widget.id].title}</h2></div><button type="button" aria-label={`Quitar ${definitions[widget.id].title}`} onClick={() => toggle(widget.id)}>−</button></div>
          {widget.id === "pulse" && <><p className="smart-widget-kicker">BALANCE NETO · {props.periodLabel.toUpperCase()}</p><strong className="smart-widget-main-value">{formatMoney(props.periodNet, props.currency)}</strong><p className="smart-widget-caption">{props.periodNet > 0 ? "Tu resultado está en positivo." : props.periodNet < 0 ? "Tus gastos superan tus ingresos." : "Ingresos y gastos equilibrados."}</p>{props.trend.length > 1 && <div className="smart-widget-sparkline" aria-label="Tendencia diaria del resultado"><svg viewBox="0 0 100 30" role="img" aria-hidden="true"><polyline points={trendPoints} fill="none" stroke="#C8A96B" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg><span>Últimos 7 días</span></div>}<a href="/movimientos">Ver movimientos</a></>}
          {widget.id === "liquidity" && <><p className="smart-widget-kicker">DISPONIBLE EN {props.currency}</p><strong className="smart-widget-main-value">{formatMoney(props.accountTotal, props.currency)}</strong><p className="smart-widget-caption">{props.accounts.filter((account) => account.currency === props.currency).length} cuentas activas en esta moneda</p><a href="/cuentas">Ir a Mis cuentas</a></>}
          {widget.id === "cashflow" && <><div className="smart-widget-period-control"><label htmlFor="smart-home-period">Período</label><select id="smart-home-period" value={props.period} onChange={(event) => props.onPeriodChange(event.target.value as Period)}><option value="daily">Hoy</option><option value="weekly">7 días</option><option value="monthly">Este mes</option><option value="yearly">Este año</option></select></div><div className="smart-widget-flow"><div><span>Ingresos</span><strong className="amount-income">{formatMoney(props.income, props.currency)}</strong><i><b className="income-bar" style={{ width: (props.income / maxCashflow * 100) + "%" }}/></i></div><div><span>Gastos</span><strong className="amount-expense">{formatMoney(props.expenses, props.currency)}</strong><i><b className="expense-bar" style={{ width: (props.expenses / maxCashflow * 100) + "%" }}/></i></div></div><p className="smart-widget-caption">{props.periodNet >= 0 ? "Margen positivo de " : "Diferencia negativa de "}{formatMoney(Math.abs(props.periodNet), props.currency)} {props.periodNet >= 0 ? "en el período." : "en el período."}</p><a href="/movimientos">Analizar período</a></>}
          {widget.id === "currency" && <><div className="smart-widget-currency-controls"><span>{baseCurrency} frente a</span><select aria-label="Moneda a comparar" value={comparisonCurrency} onChange={(event) => setComparisonCurrency(event.target.value as "USD" | "EUR")}><option value="USD">USD · Dólar</option><option value="EUR">EUR · Euro</option></select></div>{quotesLoading ? <p className="smart-widget-empty">Consultando referencia oficial…</p> : !comparisonSupported ? <p className="smart-widget-empty">La comparación está disponible para ARS, USD y EUR.</p> : comparisonRate === null || !quoteUsable ? <p className="smart-widget-empty">{quotesError || "La cotización no está disponible o necesita actualizarse."}</p> : <><p className="smart-widget-kicker">REFERENCIA OFICIAL · PRECIO VENDEDOR</p><strong className="smart-widget-main-value">{comparisonLabel}</strong><p className="smart-widget-caption">1 {comparisonCurrency} = {comparisonLabel} · {targetQuote?.marketClosed ? "Última referencia con mercado cerrado." : "Cotización de referencia disponible."}</p>{targetQuote?.lastScrapedAt && <p className="smart-widget-quote-date">Actualizada {new Date(targetQuote.lastScrapedAt).toLocaleString("es-AR", { dateStyle: "short", timeStyle: "short" })}</p>}</>}<a href="/conversor">Abrir conversor</a></>}
          {widget.id === "activity" && <>{props.recent.length === 0 ? <p className="smart-widget-empty">Todavía no hay movimientos registrados.</p> : props.recent.slice(0, 3).map((item) => <div className="smart-widget-movement" key={item.id}><div><strong>{item.description.replace(/\p{Extended_Pictographic}/gu, "").trim()}</strong><small>{item.category.replace(/\p{Extended_Pictographic}/gu, "").trim()} · {item.date}</small></div><b className={item.type === "income" ? "amount-income" : "amount-expense"}>{item.type === "income" ? "+" : "−"}{formatMoney(item.amount, props.currency)}</b></div>)}<a href="/movimientos">Ver todos</a></>}
          {widget.id === "vera" && <><p className="smart-widget-vera-title">{props.veraTitle.replace(/\p{Extended_Pictographic}/gu, "").trim()}</p><p className="smart-widget-caption">{props.veraDescription.replace(/\p{Extended_Pictographic}/gu, "").trim()}</p><a href="/vera">Abrir VERA</a></>}
        </article>)}
      </div>
      <footer className="smart-home-footer"><span>{enabled.length} widgets activos</span><button type="button" onClick={props.onRefresh}>Actualizar datos</button></footer>
    </div>
  );
}
