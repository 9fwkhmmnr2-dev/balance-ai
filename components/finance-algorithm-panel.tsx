"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import type { FinanceAlgorithmAnalysis } from "@/lib/finance-algorithm/types";

type Payload = {
  analysis: FinanceAlgorithmAnalysis;
  baseCurrency: string;
  currencyConversion: {
    rates: Record<string, { rate: number; source: string; updatedAt: string | null; stale: boolean; marketClosed?: boolean }>;
    unavailableCurrencies: string[];
  };
  crossModuleDataUsed: boolean;
  readOnly: boolean;
  generatedAt: string;
};

function money(value: number, currency: string) {
  try {
    return new Intl.NumberFormat("es-AR", { style: "currency", currency, maximumFractionDigits: 2 }).format(value);
  } catch {
    return `${currency} ${value.toLocaleString("es-AR", { maximumFractionDigits: 2 })}`;
  }
}

export default function FinanceAlgorithmPanel() {
  const [payload, setPayload] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const { data, error: sessionError } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (sessionError || !token) throw new Error("Tu sesión venció. Volvé a iniciar sesión.");
      const response = await fetch("/api/finance/algorithm", {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "No pudimos cargar el análisis.");
      setPayload(result as Payload);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No pudimos cargar el análisis.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const analysis = payload?.analysis;
  const baseCurrency = payload?.baseCurrency ?? "ARS";

  return (
    <section style={{ maxWidth: 1040, margin: "0 auto", color: "#F2F0EB" }}>
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, flexWrap: "wrap", marginBottom: 24 }}>
        <div>
          <p style={{ color: "#B99AD8", fontSize: 11, fontWeight: 700, letterSpacing: 2 }}>FINANCE.TRACK / INTELIGENCIA</p>
          <h1 style={{ fontSize: "clamp(28px, 5vw, 42px)", margin: "8px 0", color: "#C8A96B" }}>FINANCE: ALGORITMO</h1>
          <p style={{ color: "#AAA7B0", margin: 0 }}>Análisis determinístico de tu perfil, compromisos y objetivos registrados.</p>
        </div>
        <button type="button" onClick={() => void load()} disabled={loading} style={{ border: "1px solid #6E5D3C", borderRadius: 10, padding: "10px 14px", background: "#211A2D", color: "#C8A96B", cursor: loading ? "wait" : "pointer" }}>
          {loading ? "Analizando…" : "Actualizar análisis"}
        </button>
      </header>

      {loading && !payload ? <p style={{ color: "#AAA7B0" }}>Preparando el análisis con tus datos autorizados…</p> : null}
      {error ? <p role="alert" style={{ color: "#E6A39B", padding: 14, border: "1px solid #70433F", borderRadius: 10 }}>{error}</p> : null}

      {analysis ? (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(190px,1fr))", gap: 12, marginBottom: 20 }}>
            <article style={{ padding: 18, border: "1px solid #3B3345", borderRadius: 14, background: "#17131D" }}>
              <span style={{ color: "#AAA7B0", fontSize: 12 }}>Ingreso mensual estimado</span>
              <strong style={{ display: "block", fontSize: 23, marginTop: 8 }}>{analysis.income.monthlyEstimate === null ? "Sin estimación" : money(analysis.income.monthlyEstimate, analysis.income.currency ?? baseCurrency)}</strong>
            </article>
            <article style={{ padding: 18, border: "1px solid #3B3345", borderRadius: 14, background: "#17131D" }}>
              <span style={{ color: "#AAA7B0", fontSize: 12 }}>Compromisos mensuales conocidos</span>
              <strong style={{ display: "block", fontSize: 23, marginTop: 8 }}>{analysis.cashflow ? money(analysis.cashflow.knownMonthlyCommitments, analysis.cashflow.currency) : "Por moneda / no comparable"}</strong>
            </article>
            <article style={{ padding: 18, border: "1px solid #3B3345", borderRadius: 14, background: "#17131D" }}>
              <span style={{ color: "#AAA7B0", fontSize: 12 }}>Antes de gastos no registrados</span>
              <strong style={{ display: "block", fontSize: 23, marginTop: 8 }}>{analysis.cashflow ? money(analysis.cashflow.amountBeforeUnlistedExpenses, analysis.cashflow.currency) : "No comparable"}</strong>
            </article>
          </div>

          {analysis.currencies.length ? (
            <section style={{ padding: 18, border: "1px solid #3B3345", borderRadius: 14, background: "#17131D", marginBottom: 16 }}>
              <h2 style={{ fontSize: 18, margin: "0 0 12px" }}>Compromisos por moneda</h2>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(160px,1fr))", gap: 10 }}>
                {analysis.currencies.map((item) => (
                  <div key={item.currency} style={{ padding: 12, borderRadius: 10, background: "#211A2D" }}>
                    <strong>{item.currency}</strong>
                    <p style={{ margin: "6px 0 0", fontSize: 18 }}>{money(item.knownMonthlyCommitments, item.currency)}</p>
                    <span style={{ color: "#AAA7B0", fontSize: 11 }}>{item.activeCommitmentCount} compromisos activos</span>
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          <section style={{ padding: 18, border: "1px solid #3B3345", borderRadius: 14, background: "#17131D", marginBottom: 16 }}>
            <h2 style={{ fontSize: 18, margin: "0 0 12px" }}>Señales detectadas</h2>
            {analysis.insights.length ? analysis.insights.map((insight) => (
              <article key={insight.id} style={{ padding: "14px 0", borderTop: "1px solid #302A38" }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
                  <strong>{insight.title}</strong>
                  <span style={{ color: insight.priority === "high" ? "#E6A39B" : "#C8B1E0", fontSize: 12 }}>{insight.priority === "high" ? "Prioridad alta" : insight.priority === "medium" ? "Prioridad media" : "Prioridad baja"}</span>
                </div>
                <p style={{ color: "#C8C2D0", lineHeight: 1.6, margin: "8px 0" }}>{insight.explanation}</p>
                {insight.currency && insight.amount !== undefined ? <p style={{ margin: 0, fontWeight: 650 }}>{money(insight.amount, insight.currency)}</p> : null}
                <ul style={{ color: "#9992A3", fontSize: 12, lineHeight: 1.6, marginBottom: 0 }}>
                  {insight.evidence.map((item, index) => <li key={index}>{item}</li>)}
                </ul>
              </article>
            )) : <p style={{ color: "#AAA7B0", margin: 0 }}>No hay señales nuevas con las preferencias actuales y los datos disponibles.</p>}
          </section>

          <section style={{ padding: 18, border: "1px solid #3B3345", borderRadius: 14, background: "#17131D", marginBottom: 16 }}>
            <h2 style={{ fontSize: 18, margin: "0 0 12px" }}>Calidad de los datos</h2>
            <p style={{ margin: "0 0 8px", color: "#D7D0DE" }}>Confianza: {analysis.dataQuality.confidence === "high" ? "Alta" : analysis.dataQuality.confidence === "moderate" ? "Moderada" : "Limitada"}</p>
            {[...analysis.dataQuality.caveats, ...analysis.dataQuality.missing.map((item) => `Falta: ${item.replace(/_/g, " ")}`)].map((item, index) => <p key={index} style={{ color: "#AAA7B0", fontSize: 13, margin: "6px 0" }}>{item}</p>)}
            {payload.currencyConversion.unavailableCurrencies.length ? <p style={{ color: "#E6C58C", fontSize: 13 }}>Sin cotización disponible para: {payload.currencyConversion.unavailableCurrencies.join(", ")}. Esos importes se mantienen separados.</p> : null}
            {Object.entries(payload.currencyConversion.rates).filter(([code]) => code !== baseCurrency).map(([code, rate]) => (
              <p key={code} style={{ color: "#AAA7B0", fontSize: 12 }}>
                1 {code} = {rate.rate.toLocaleString("es-AR", { maximumFractionDigits: 6 })} {baseCurrency} · {rate.source}{rate.updatedAt ? ` · ${new Date(rate.updatedAt).toLocaleString("es-AR")}` : ""}
              </p>
            ))}
            {!payload.crossModuleDataUsed ? <p style={{ color: "#AAA7B0", fontSize: 12 }}>El análisis se limita al perfil y los compromisos. Los objetivos de otros módulos no se cruzan sin autorización.</p> : null}
          </section>

          <p style={{ color: "#8F8997", fontSize: 11 }}>Solo lectura · Sin movimientos de dinero ni cambios automáticos · Moneda base: {baseCurrency}</p>
        </>
      ) : null}
    </section>
  );
}
