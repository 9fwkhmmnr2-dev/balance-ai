"use client";

import { useEffect, useState } from "react";

type CurrencyPulseItem = {
  code: string;
  name: string;
  changePercent: number;
  direction: "up" | "down" | "stable";
  latestDate: string;
  previousDate: string;
  headline: string;
  explanation: string;
};
type CurrencyPulsePayload = {
  provider: string;
  providerUrl: string;
  base: string;
  fetchedAt: string;
  currencies: CurrencyPulseItem[];
  notice: string;
  error?: string;
};

function formatDate(value: string): string {
  return new Intl.DateTimeFormat("es-AR", { dateStyle: "short", timeStyle: "short" }).format(new Date(value));
}

export default function CurrencyQuotesView() {
  const [data, setData] = useState<CurrencyPulsePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const response = await fetch("/api/currency-pulse", { cache: "no-store" });
        const payload = await response.json() as CurrencyPulsePayload;
        if (!response.ok) throw new Error(payload.error || "No pudimos consultar las cotizaciones.");
        if (active) setData(payload);
      } catch (cause) {
        if (active) {
          setData(null);
          setError(cause instanceof Error ? cause.message : "No pudimos consultar las cotizaciones.");
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => { active = false; };
  }, [refreshKey]);

  return (
    <section className="currency-pulse" aria-labelledby="currency-pulse-title">
      <div className="currency-pulse-heading">
        <div><p className="eyebrow">ACTUALIZACIÓN DIARIA</p><h2 id="currency-pulse-title">Pulso de monedas</h2><p>Movimientos recientes frente al dólar, calculados únicamente con series diarias disponibles.</p></div>
        <button type="button" onClick={() => setRefreshKey(value => value + 1)} disabled={loading}>{loading ? "Actualizando…" : "Actualizar"}</button>
      </div>
      {loading ? <p className="currency-pulse-status">Consultando últimas publicaciones…</p> :
        error ? <p className="currency-pulse-status error">{error}</p> :
        data && data.currencies.length > 0 ? <>
          <div className="currency-pulse-grid">
            {data.currencies.map(item => <article className="currency-pulse-item" key={item.code}>
              <div className="currency-pulse-item-top"><span>{item.code}</span><small>{item.name}</small></div>
              <strong>{item.headline}</strong>
              <p>{item.explanation}</p>
              <div className="currency-pulse-change">
                <b className={item.direction}>{item.changePercent > 0 ? "+" : ""}{item.changePercent.toFixed(2).replace(".", ",")}%</b>
                <small>{item.previousDate} → {item.latestDate}</small>
              </div>
            </article>)}
          </div>
          <div className="currency-pulse-source"><span>{data.provider} · Base USD · Actualizado {formatDate(data.fetchedAt)}</span><a href={data.providerUrl} target="_blank" rel="noreferrer">Ver fuente y metodología</a></div>
          <p className="currency-pulse-note">{data.notice}</p>
        </> : <p className="currency-pulse-status">No hay suficientes observaciones diarias recientes para publicar movimientos hoy.</p>}
    </section>
  );
}
