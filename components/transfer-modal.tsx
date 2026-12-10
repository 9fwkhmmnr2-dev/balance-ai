"use client";

import { useEffect, useMemo, useState, type FormEvent, type CSSProperties } from "react";
import { supabase } from "../lib/supabase";
import { parseLocalizedAmount } from "../lib/parse-localized-amount";

type Account = { id: string; name: string; currency: string; is_archived: boolean };
type LocalQuote = { currency: string; buy: number; sell: number; lastScrapedAt: string; stale: boolean };
type QuoteResult = { rate: number; source: string; updatedAt: string | null };

function parseNumber(value: string) {
  return parseLocalizedAmount(value);
}

function formatMoney(value: number, currency: string) {
  try {
    return new Intl.NumberFormat("es-AR", { style: "currency", currency, maximumFractionDigits: 2 }).format(value);
  } catch {
    return currency + " " + value.toLocaleString("es-AR");
  }
}

function roundCurrency(value: number, currency: string) {
  let digits = 2;
  try {
    digits = new Intl.NumberFormat("es", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
  } catch {}
  return Number(value.toFixed(digits));
}

async function getReferenceQuote(from: string, to: string): Promise<QuoteResult> {
  const response = await fetch("/api/currency-quotes", { cache: "no-store" });
  let local: LocalQuote[] = [];
  if (response.ok) {
    const payload = await response.json() as { quotes?: LocalQuote[] };
    local = (payload.quotes ?? []).filter((quote) => !quote.stale);
  }

  if (["ARS", "USD", "EUR"].includes(from) && ["ARS", "USD", "EUR"].includes(to)) {
    const usd = local.find((quote) => quote.currency === "USD");
    const eur = local.find((quote) => quote.currency === "EUR");
    const pesosPer = (code: string, side: "buy" | "sell") => {
      if (code === "ARS") return 1;
      const quote = code === "USD" ? usd : eur;
      return quote?.[side] ?? null;
    };
    const fromValue = pesosPer(from, "buy");
    const toValue = pesosPer(to, "sell");
    if (fromValue && toValue) {
      const rate = fromValue / toValue;
      if (Number.isFinite(rate) && rate > 0) {
        const latest = [usd?.lastScrapedAt, eur?.lastScrapedAt].filter(Boolean).sort().at(-1) ?? null;
        return { rate, source: "MonedAPI", updatedAt: latest };
      }
    }
  }

  const globalResponse = await fetch("/api/global-currency-rates?base=" + encodeURIComponent(from) + "&symbols=" + encodeURIComponent(to), { cache: "no-store" });
  const payload = await globalResponse.json() as {
    rates?: Record<string, number>;
    sources?: Record<string, string>;
    source?: string;
    effective_at?: Record<string, string>;
    data_updated_at?: string | null;
    timestamp?: string | null;
    stale?: Record<string, boolean>;
    error?: string;
  };
  const rate = Number(payload.rates?.[to]);
  if (!globalResponse.ok || !Number.isFinite(rate) || rate <= 0 || payload.stale?.[to]) {
    throw new Error(payload.error || "No hay una cotización automática confiable para este par. Podés ingresarla manualmente.");
  }
  return {
    rate,
    source: payload.sources?.[to] || payload.source || "ExchangeRate.dev",
    updatedAt: payload.effective_at?.[to] || payload.data_updated_at || payload.timestamp || null,
  };
}

export default function TransferModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [fromId, setFromId] = useState("");
  const [toId, setToId] = useState("");
  const [amount, setAmount] = useState("");
  const [fee, setFee] = useState("");
  const [rate, setRate] = useState("");
  const [quoteSource, setQuoteSource] = useState("");
  const [quoteUpdatedAt, setQuoteUpdatedAt] = useState<string | null>(null);
  const [manualRate, setManualRate] = useState(false);
  const [loading, setLoading] = useState(false);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!open) return;
    let active = true;
    async function load() {
      setLoading(true);
      setError("");
      try {
        const { data: auth, error: authError } = await supabase.auth.getUser();
        if (authError || !auth.user) throw new Error("Tu sesión venció. Volvé a iniciar sesión.");
        const { data, error: queryError } = await supabase.from("financial_accounts")
          .select("id, name, currency, is_archived")
          .eq("user_id", auth.user.id).eq("is_archived", false).order("name");
        if (queryError) throw queryError;
        if (!active) return;
        const rows = (data ?? []) as Account[];
        setAccounts(rows);
        setFromId(rows[0]?.id ?? "");
        setToId(rows.find((account) => account.id !== rows[0]?.id)?.id ?? "");
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : "No pudimos cargar tus cuentas.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => { active = false; };
  }, [open]);

  const fromAccount = accounts.find((account) => account.id === fromId);
  const toAccount = accounts.find((account) => account.id === toId);
  const sameCurrency = Boolean(fromAccount && toAccount && fromAccount.currency === toAccount.currency);

  useEffect(() => {
    if (!open || !fromAccount || !toAccount) return;
    let active = true;
    setManualRate(false);
    setQuoteLoading(false);
    setNotice("");
    setQuoteSource("");
    setQuoteUpdatedAt(null);
    setRate(sameCurrency ? "1" : "");
    if (sameCurrency) return;
    async function loadQuote() {
      setQuoteLoading(true);
      try {
        const quote = await getReferenceQuote(fromAccount!.currency, toAccount!.currency);
        if (!active) return;
        setRate(String(quote.rate));
        setQuoteSource(quote.source);
        setQuoteUpdatedAt(quote.updatedAt);
      } catch (cause) {
        if (active) {
          setQuoteSource("");
          setRate("");
          setNotice(cause instanceof Error ? cause.message : "Ingresá una cotización manual.");
        }
      } finally {
        if (active) setQuoteLoading(false);
      }
    }
    void loadQuote();
    return () => { active = false; };
  }, [open, fromAccount?.currency, toAccount?.currency, sameCurrency]);

  const parsedAmount = parseNumber(amount);
  const parsedRate = parseNumber(rate);
  const parsedFee = fee.trim() ? parseNumber(fee) : 0;
  const received = useMemo(() => {
    if (parsedAmount === null || parsedAmount <= 0 || parsedRate === null || parsedRate <= 0 || !toAccount) return null;
    return roundCurrency(parsedAmount * parsedRate, toAccount.currency);
  }, [parsedAmount, parsedRate, toAccount]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    if (!fromAccount || !toAccount || fromAccount.id === toAccount.id || parsedAmount === null || parsedAmount <= 0 ||
        parsedRate === null || parsedRate <= 0 || received === null || parsedFee === null || parsedFee < 0) {
      setError("Revisá las cuentas, los importes y la cotización.");
      return;
    }
    if (sameCurrency && Math.abs(parsedRate - 1) > 0.00000001) {
      setError("Las cuentas con la misma moneda usan cotización 1.");
      return;
    }
    setSaving(true);
    try {
      const { error: authError, data: auth } = await supabase.auth.getUser();
      if (authError || !auth.user) throw new Error("Tu sesión venció. Volvé a iniciar sesión.");
      const { error: transferError } = await supabase.rpc("create_multi_currency_account_transfer", {
        p_from_account_id: fromAccount.id,
        p_to_account_id: toAccount.id,
        p_amount: parsedAmount,
        p_to_amount: received,
        p_exchange_rate: parsedRate,
        p_quote_source: sameCurrency ? "Misma moneda" : manualRate ? "Cotización manual" : quoteSource,
        p_quote_updated_at: sameCurrency ? null : manualRate ? new Date().toISOString() : quoteUpdatedAt,
        p_fee_amount: parsedFee,
      });
      if (transferError) throw transferError;
      window.dispatchEvent(new Event("finance:transfer-saved"));
      setAmount("");
      setFee("");
      setNotice("Transferencia registrada correctamente.");
      window.setTimeout(onClose, 650);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No pudimos registrar la transferencia.");
    } finally {
      setSaving(false);
    }
  }

  if (!open) return null;

  return (
    <div onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) onClose(); }}
      style={{ position: "fixed", inset: 0, zIndex: 120, background: "rgba(5,6,10,.78)", display: "flex", alignItems: "center", justifyContent: "center", padding: 14 }}>
      <section role="dialog" aria-modal="true" aria-labelledby="transfer-modal-title"
        style={{ width: "100%", maxWidth: 510, maxHeight: "90dvh", overflowY: "auto", background: "#17181e", color: "#f2f0eb", border: "1px solid #383943", borderRadius: 18, padding: 21, boxShadow: "0 24px 80px rgba(0,0,0,.45)" }}>
        <header style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 18 }}>
          <div><p style={{ margin: "0 0 5px", color: "#c5ad78", fontSize: 10, letterSpacing: 1.5 }}>ENTRE TUS CUENTAS</p><h2 id="transfer-modal-title" style={{ margin: 0, fontSize: 21 }}>Transferir</h2></div>
          <button type="button" onClick={onClose} disabled={saving} aria-label="Cerrar" style={{ border: 0, background: "transparent", color: "#aaa", fontSize: 25 }}>×</button>
        </header>
        {loading ? <p style={{ color: "#aaa" }}>Cargando tus cuentas...</p> : accounts.length < 2 ? (
          <div><p style={{ color: "#aaa", fontSize: 13 }}>Necesitás al menos dos cuentas activas para transferir.</p><a href="/cuentas" style={{ color: "#d7bd80" }}>Ir a Mis cuentas</a></div>
        ) : (
          <form onSubmit={submit} style={{ display: "grid", gap: 13 }}>
            <label style={{ display: "grid", gap: 6, fontSize: 12, color: "#c8c6ce" }}>Desde
              <select value={fromId} onChange={(event) => { setFromId(event.target.value); if (event.target.value === toId) setToId(accounts.find((account) => account.id !== event.target.value)?.id ?? ""); }} style={fieldStyle}>
                {accounts.map((account) => <option key={account.id} value={account.id}>{account.name} · {account.currency}</option>)}
              </select>
            </label>
            <label style={{ display: "grid", gap: 6, fontSize: 12, color: "#c8c6ce" }}>Hacia
              <select value={toId} onChange={(event) => setToId(event.target.value)} style={fieldStyle}>
                {accounts.filter((account) => account.id !== fromId).map((account) => <option key={account.id} value={account.id}>{account.name} · {account.currency}</option>)}
              </select>
            </label>
            <label style={{ display: "grid", gap: 6, fontSize: 12, color: "#c8c6ce" }}>Importe enviado ({fromAccount?.currency})
              <input value={amount} onChange={(event) => setAmount(event.target.value)} inputMode="decimal" placeholder="0,00" required style={fieldStyle}/>
            </label>
            {fromAccount && toAccount && !sameCurrency && <div style={{ display: "grid", gap: 6 }}>
              <label style={{ fontSize: 12, color: "#c8c6ce" }}>Cotización · 1 {fromAccount.currency} = {toAccount.currency}
                <input value={rate} onChange={(event) => { setRate(event.target.value); setManualRate(true); setQuoteSource("Cotización manual"); setNotice(""); }} inputMode="decimal" placeholder={quoteLoading ? "Consultando..." : "Ingresá la cotización"} required style={{ ...fieldStyle, marginTop: 6 }}/>
              </label>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8, color: "#92929c", fontSize: 10 }}>
                <span>{manualRate ? "Cotización manual" : quoteSource ? "Fuente: " + quoteSource : quoteLoading ? "Consultando referencia..." : "Sin cotización automática"}</span>
                <span>{!manualRate && quoteUpdatedAt ? new Date(quoteUpdatedAt).toLocaleString("es-AR", { dateStyle: "short", timeStyle: "short" }) : ""}</span>
              </div>
            </div>}
            {fromAccount && toAccount && <div style={{ padding: 13, border: "1px solid #393640", background: "#202027", borderRadius: 11, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
              <span style={{ color: "#a9a6b0", fontSize: 12 }}>Recibís</span>
              <strong style={{ color: "#e0c98e", fontSize: 17 }}>{received === null ? "—" : formatMoney(received, toAccount.currency)}</strong>
            </div>}
            <label style={{ display: "grid", gap: 6, fontSize: 12, color: "#c8c6ce" }}>Comisión (opcional, {fromAccount?.currency})
              <input value={fee} onChange={(event) => setFee(event.target.value)} inputMode="decimal" placeholder="0" style={fieldStyle}/>
            </label>
            {notice && <p role="status" style={{ margin: 0, color: "#d7bd80", fontSize: 12 }}>{notice}</p>}
            {error && <p role="alert" style={{ margin: 0, color: "#e39a91", fontSize: 12 }}>{error}</p>}
            <button type="submit" disabled={saving || quoteLoading || !fromAccount || !toAccount || received === null}
              style={{ minHeight: 46, border: 0, borderRadius: 10, background: "#d7bd80", color: "#17140e", fontWeight: 750, fontSize: 13, cursor: "pointer", opacity: saving || quoteLoading || received === null ? .6 : 1 }}>
              {saving ? "Registrando..." : "Confirmar transferencia"}
            </button>
            <p style={{ margin: "0 0 2px", color: "#777782", fontSize: 10, lineHeight: 1.5 }}>Solo registra el movimiento en FINANCE.TRACK; no envía dinero desde tu banco o billetera.</p>
          </form>
        )}
      </section>
    </div>
  );
}

const fieldStyle: CSSProperties = {
  width: "100%", minHeight: 43, boxSizing: "border-box", padding: "10px 12px",
  border: "1px solid #383943", borderRadius: 9, background: "#202229", color: "#f2f0eb", fontSize: 13
};
