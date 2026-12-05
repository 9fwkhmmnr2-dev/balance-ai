"use client";

import { useEffect, useMemo, useState } from "react";
import MobileMenu from "./mobile-menu";

type Account = { id: string; name: string; currency: string; balance: number };
type Movement = { id: string; description: string; category: string; date: string; type: "income" | "expense"; amount: number };
type WidgetId = "pulse" | "liquidity" | "cashflow" | "activity" | "vera" | "accounts";
type WidgetSize = "S" | "M" | "L";
type Widget = { id: WidgetId; enabled: boolean; size: WidgetSize };

const defaults: Widget[] = [
  { id: "pulse", enabled: true, size: "L" },
  { id: "liquidity", enabled: true, size: "M" },
  { id: "cashflow", enabled: true, size: "M" },
  { id: "activity", enabled: true, size: "L" },
  { id: "vera", enabled: true, size: "M" },
  { id: "accounts", enabled: false, size: "M" }
];
const definitions: Record<WidgetId, { title: string; module: string; description: string }> = {
  pulse: { title: "Pulso financiero", module: "Inicio", description: "Tu resultado neto del período" },
  liquidity: { title: "Liquidez disponible", module: "Mis cuentas", description: "Saldo de tus cuentas activas" },
  cashflow: { title: "Ingresos y gastos", module: "Movimientos", description: "Comparación del período" },
  activity: { title: "Actividad reciente", module: "Movimientos", description: "Tus últimos registros" },
  vera: { title: "Lectura de VERA", module: "VERA", description: "Una lectura basada en tus datos" },
  accounts: { title: "Distribución por cuenta", module: "Mis cuentas", description: "Cómo se reparte tu saldo" }
};
function formatMoney(value: number, currency: string) {
  try { return new Intl.NumberFormat("es-AR", { style: "currency", currency, maximumFractionDigits: 0 }).format(value); }
  catch { return currency + " " + Math.round(value).toLocaleString("es-AR"); }
}

export default function SmartHomeWidgets(props: {
  currency: string; periodLabel: string; periodNet: number; income: number; expenses: number; accountTotal: number;
  accounts: Account[]; recent: Movement[]; veraTitle: string; veraDescription: string; onRefresh: () => void;
}) {
  const [widgets, setWidgets] = useState<Widget[]>(defaults);
  const [editorOpen, setEditorOpen] = useState(false);
  const [preset, setPreset] = useState("Esencial diario");
  const enabled = useMemo(() => widgets.filter((widget) => widget.enabled), [widgets]);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("finance-track-smart-home-v1");
      if (!saved) return;
      const parsed = JSON.parse(saved) as { widgets?: Widget[]; preset?: string };
      if (Array.isArray(parsed.widgets)) {
        const valid = parsed.widgets.filter((item) => definitions[item.id] && ["S", "M", "L"].includes(item.size));
        const normalized = defaults.map((item) => valid.find((candidate) => candidate.id === item.id) ?? item);
        setWidgets(normalized);
      }
      if (typeof parsed.preset === "string") setPreset(parsed.preset);
    } catch { /* Se conserva la configuración predeterminada si el dato local no es válido. */ }
  }, []);
  useEffect(() => {
    window.localStorage.setItem("finance-track-smart-home-v1", JSON.stringify({ widgets, preset }));
  }, [widgets, preset]);

  function toggle(id: WidgetId) {
    setWidgets((current) => {
      const target = current.find((item) => item.id === id);
      if (!target?.enabled && current.filter((item) => item.enabled && definitions[item.id].module === definitions[id].module).length >= 2) return current;
      return current.map((item) => item.id === id ? { ...item, enabled: !item.enabled } : item);
    });
  }
  function resize(id: WidgetId, size: WidgetSize) {
    setWidgets((current) => current.map((item) => item.id === id ? { ...item, size } : item));
  }
  const maxCashflow = Math.max(1, props.income, props.expenses);

  return (
    <div className="smart-home">
      <header className="smart-home-header">
        <div className="smart-home-brand-row">
          <MobileMenu />
          <div className="smart-home-brand">FINANCE<span>.</span>TRACK</div>
          <button className="smart-home-customize" type="button" aria-label="Personalizar Inicio" onClick={() => setEditorOpen((open) => !open)}><span><i/><i/><i/><i/></span></button>
        </div>
        <p>Tu panorama financiero, a tu manera.</p>
      </header>

      {editorOpen && <section className="smart-home-editor">
        <div className="smart-home-editor-heading"><div><span className="eyebrow">PERSONALIZACIÓN</span><h2>Tu Inicio inteligente</h2></div><button type="button" onClick={() => setEditorOpen(false)} aria-label="Cerrar personalización">×</button></div>
        <label className="smart-home-preset">Diseño inicial<select value={preset} onChange={(event) => setPreset(event.target.value)}><option>Esencial diario</option><option>Control y metas</option><option>Mercados y monedas</option></select></label>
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
        {enabled.map((widget) => <article className={`smart-widget smart-widget-${widget.size.toLowerCase()} smart-widget-${widget.id}`} key={widget.id}>
          <div className="smart-widget-heading"><div><span>{definitions[widget.id].module}</span><h2>{definitions[widget.id].title}</h2></div><button type="button" aria-label={`Quitar ${definitions[widget.id].title}`} onClick={() => toggle(widget.id)}>−</button></div>
          {widget.id === "pulse" && <><p className="smart-widget-kicker">BALANCE NETO · {props.periodLabel.toUpperCase()}</p><strong className="smart-widget-main-value">{formatMoney(props.periodNet, props.currency)}</strong><p className="smart-widget-caption">{props.periodNet > 0 ? "Tu resultado está en positivo." : props.periodNet < 0 ? "Tus gastos superan tus ingresos." : "Ingresos y gastos equilibrados."}</p><a href="/movimientos">Ver movimientos <span>↗</span></a></>}
          {widget.id === "liquidity" && <><p className="smart-widget-kicker">DISPONIBLE EN {props.currency}</p><strong className="smart-widget-main-value">{formatMoney(props.accountTotal, props.currency)}</strong><p className="smart-widget-caption">{props.accounts.filter((account) => account.currency === props.currency).length} cuentas activas en esta moneda</p><a href="/cuentas">Ir a Mis cuentas <span>↗</span></a></>}
          {widget.id === "cashflow" && <><div className="smart-widget-flow"><div><span>Ingresos</span><strong>{formatMoney(props.income, props.currency)}</strong><i><b style={{ width: (props.income / maxCashflow * 100) + "%" }}/></i></div><div><span>Gastos</span><strong>{formatMoney(props.expenses, props.currency)}</strong><i><b style={{ width: (props.expenses / maxCashflow * 100) + "%" }}/></i></div></div><a href="/movimientos">Analizar período <span>↗</span></a></>}
          {widget.id === "activity" && <>{props.recent.length === 0 ? <p className="smart-widget-empty">Todavía no hay movimientos registrados.</p> : props.recent.slice(0, 3).map((item) => <div className="smart-widget-movement" key={item.id}><div><strong>{item.description}</strong><small>{item.category} · {item.date}</small></div><b className={item.type === "income" ? "amount-income" : "amount-expense"}>{item.type === "income" ? "+" : "−"}{formatMoney(item.amount, props.currency)}</b></div>)}<a href="/movimientos">Ver todos <span>↗</span></a></>}
          {widget.id === "vera" && <><p className="smart-widget-vera-title">{props.veraTitle}</p><p className="smart-widget-caption">{props.veraDescription}</p><a href="/vera">Abrir VERA <span>↗</span></a></>}
          {widget.id === "accounts" && <>{props.accounts.length === 0 ? <p className="smart-widget-empty">Todavía no hay cuentas activas.</p> : props.accounts.slice(0, 4).map((account) => <div className="smart-widget-movement" key={account.id}><div><strong>{account.name}</strong><small>{account.currency}</small></div><b>{formatMoney(account.balance, account.currency)}</b></div>)}<a href="/cuentas">Ver cuentas <span>↗</span></a></>}
          <div className="smart-widget-size" aria-label="Tamaño del widget">{(["S", "M", "L"] as WidgetSize[]).map((size) => <button type="button" key={size} className={widget.size === size ? "active" : ""} onClick={() => resize(widget.id, size)}>{size}</button>)}</div>
        </article>)}
      </div>
      <footer className="smart-home-footer"><span>{enabled.length} widgets activos</span><button type="button" onClick={props.onRefresh}>Actualizar datos</button></footer>
    </div>
  );
}
