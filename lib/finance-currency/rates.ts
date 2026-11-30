export type FinanceCurrencyRate = {
  rate: number;
  source: string;
  updatedAt: string | null;
  stale: boolean;
  marketClosed?: boolean;
};

export type FinanceCurrencyRateSet = {
  baseCurrency: string;
  rates: Record<string, FinanceCurrencyRate>;
  unavailableCurrencies: string[];
  basis: "indicative";
};

type LocalQuote = {
  id: string;
  currency: string;
  buy: number;
  sell: number;
  lastScrapedAt: string;
  stale: boolean;
  marketClosed: boolean;
};

const LOCAL_CURRENCIES = new Set(["ARS", "USD", "EUR"]);

export async function loadFinanceCurrencyRates(
  baseCurrency: string,
  currencies: string[],
  requestUrl: string,
): Promise<FinanceCurrencyRateSet> {
  const base = /^[A-Z]{3}$/.test(baseCurrency) ? baseCurrency : "ARS";
  const targets = [...new Set(currencies.filter((code) => /^[A-Z]{3}$/.test(code) && code !== base))];
  const rates: Record<string, FinanceCurrencyRate> = {
    [base]: { rate: 1, source: "Moneda predeterminada del perfil", updatedAt: null, stale: false },
  };
  const unavailableCurrencies: string[] = [];
  const localTargets = LOCAL_CURRENCIES.has(base) ? targets.filter((code) => LOCAL_CURRENCIES.has(code)) : [];

  if (localTargets.length) {
    try {
      const response = await fetch(new URL("/api/currency-quotes", requestUrl), {
        cache: "no-store",
        signal: AbortSignal.timeout(8000),
      });
      const payload = await response.json() as { quotes?: LocalQuote[] };
      if (response.ok && Array.isArray(payload.quotes)) {
        const usd = payload.quotes.find((quote) => quote.currency === "USD" && quote.id === "oficial");
        const euro = payload.quotes.find((quote) => quote.currency === "EUR" && quote.id === "euro");
        const local = new Map<string, LocalQuote>();
        if (usd) local.set("USD", usd);
        if (euro) local.set("EUR", euro);
        for (const target of localTargets) {
          const sourceQuote = local.get(target);
          const baseQuote = local.get(base);
          if ((target !== "ARS" && (!sourceQuote || sourceQuote.stale)) ||
              (base !== "ARS" && (!baseQuote || baseQuote.stale))) continue;
          const pesosPerTarget = target === "ARS" ? 1 : sourceQuote!.buy;
          const pesosPerBase = base === "ARS" ? 1 : baseQuote!.sell;
          const rate = pesosPerTarget / pesosPerBase;
          if (Number.isFinite(rate) && rate > 0) {
            rates[target] = {
              rate,
              source: "MonedAPI · referencia oficial",
              updatedAt: sourceQuote?.lastScrapedAt ?? baseQuote?.lastScrapedAt ?? null,
              stale: false,
              marketClosed: Boolean(sourceQuote?.marketClosed || baseQuote?.marketClosed),
            };
          }
        }
      }
    } catch {
      // A missing local quote remains unavailable; never substitute a guessed rate.
    }
  }

  const globalTargets = targets.filter((code) => !rates[code] && !localTargets.includes(code));
  if (globalTargets.length) {
    try {
      const params = new URLSearchParams({ base, symbols: globalTargets.slice(0, 20).join(",") });
      const response = await fetch(new URL(`/api/global-currency-rates?${params.toString()}`, requestUrl), {
        cache: "no-store",
        signal: AbortSignal.timeout(10000),
      });
      const payload = await response.json() as {
        rates?: Record<string, number>;
        sources?: Record<string, string>;
        source?: string;
        effective_at?: Record<string, string>;
        data_updated_at?: string | null;
        timestamp?: string | null;
        stale?: Record<string, boolean>;
      };
      if (response.ok && payload.rates) {
        for (const target of globalTargets.slice(0, 20)) {
          const baseToTarget = Number(payload.rates[target]);
          if (!Number.isFinite(baseToTarget) || baseToTarget <= 0 || payload.stale?.[target] === true) continue;
          rates[target] = {
            rate: 1 / baseToTarget,
            source: payload.sources?.[target] ?? payload.source ?? "ExchangeRate.dev · referencia internacional",
            updatedAt: payload.effective_at?.[target] ?? payload.data_updated_at ?? payload.timestamp ?? null,
            stale: false,
          };
        }
      }
    } catch {
      // Missing or stale rates are surfaced as unavailable below.
    }
  }

  for (const target of targets) if (!rates[target]) unavailableCurrencies.push(target);
  return { baseCurrency: base, rates, unavailableCurrencies, basis: "indicative" };
}
