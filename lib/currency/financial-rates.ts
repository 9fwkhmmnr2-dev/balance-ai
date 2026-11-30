export type FinancialRateSnapshot = {
  currency: string;
  rateToBase: number;
  purchaseRateToBase: number;
  source: string;
  updatedAt: string | null;
  stale: boolean;
};

type ProviderQuote = {
  currency?: string;
  origin?: string;
  buy?: number;
  sell?: number;
  lastScrapedAt?: string;
};

type LocalQuotesPayload = ProviderQuote[];

type GlobalRatesPayload = {
  result?: string;
  source?: string;
  data_updated_at?: string;
  rates?: Record<string, number>;
  stale?: Record<string, boolean>;
  effective_at?: Record<string, string>;
};

const CODE = /^[A-Z]{3}$/;

function validRate(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

function isStale(timestamp: string | undefined, fallback: boolean) {
  if (!timestamp || !Number.isFinite(Date.parse(timestamp))) return true;
  return fallback || Date.now() - Date.parse(timestamp) > 15 * 60 * 1000;
}

/**
 * Converts supported currencies to a user's display currency using an ARS pivot.
 * USD and EUR use local official buy quotes; other fiat currencies use ExchangeRate.dev.
 * The returned rates are indicative and are never used to execute transactions.
 */
export async function getFinancialRateSnapshots(
  baseCurrency: string,
  requestedCurrencies: string[],
): Promise<{ baseCurrency: string; rates: FinancialRateSnapshot[]; unavailableCurrencies: string[] }> {
  const base = baseCurrency.toUpperCase();
  const currencies = [...new Set([base, "ARS", "USD", "EUR", ...requestedCurrencies.map((item) => item.toUpperCase())])]
    .filter((item) => CODE.test(item));
  const nonArs = currencies.filter((item) => item !== "ARS");
  const globalChunks = Array.from({ length: Math.ceil(nonArs.length / 20) }, (_, index) => nonArs.slice(index * 20, (index + 1) * 20));
  const globalHeaders: Record<string, string> = { Accept: "application/json" };
  if (process.env.EXCHANGERATE_API_KEY) globalHeaders.Authorization = `Bearer ${process.env.EXCHANGERATE_API_KEY}`;

  const [localResult, ...globalResults] = await Promise.allSettled([
    fetch("https://monedapi.ar/api/v2/quotes", {
      headers: { Accept: "application/json" },
      next: { revalidate: 60 },
      signal: AbortSignal.timeout(8000),
    }).then(async (response) => response.ok ? await response.json() as LocalQuotesPayload : []),
    ...globalChunks.map((chunk) =>
      fetch(`https://api.exchangerate.dev/v1/latest/ARS?symbols=${encodeURIComponent(chunk.join(","))}`, {
        headers: globalHeaders,
        next: { revalidate: 900 },
        signal: AbortSignal.timeout(9000),
      }).then(async (response) => response.ok ? await response.json() as GlobalRatesPayload : {})
    ),
  ]);

  const localQuotes = localResult.status === "fulfilled" && Array.isArray(localResult.value) ? localResult.value : [];
  const global: GlobalRatesPayload = { result: "success", source: "ExchangeRate.dev", rates: {}, stale: {}, effective_at: {} };
  for (const result of globalResults) {
    if (result.status !== "fulfilled" || result.value.result !== "success" || !result.value.rates) continue;
    Object.assign(global.rates!, result.value.rates);
    Object.assign(global.stale!, result.value.stale ?? {});
    Object.assign(global.effective_at!, result.value.effective_at ?? {});
    if (result.value.data_updated_at && (!global.data_updated_at || result.value.data_updated_at > global.data_updated_at)) {
      global.data_updated_at = result.value.data_updated_at;
    }
    if (result.value.source) global.source = result.value.source;
  }
  const arsPerUnit = new Map<string, { value: number; purchaseValue: number; source: string; updatedAt: string | null; stale: boolean }>();
  arsPerUnit.set("ARS", { value: 1, purchaseValue: 1, source: "Moneda base", updatedAt: null, stale: false });

  const officialUsd = localQuotes.find((item) => item.currency?.toUpperCase() === "USD" && item.origin?.toUpperCase() === "OFICIAL");
  const officialEur = localQuotes.find((item) => item.currency?.toUpperCase() === "EUR" && item.origin?.toUpperCase() === "BNA");
  for (const [code, quote, source] of [
    ["USD", officialUsd, "MonedAPI · dólar oficial"],
    ["EUR", officialEur, "MonedAPI · euro Banco Nación"],
  ] as const) {
    if (quote && validRate(quote.buy) && quote.lastScrapedAt && Number.isFinite(Date.parse(quote.lastScrapedAt))) {
      arsPerUnit.set(code, {
        value: quote.buy,
        purchaseValue: validRate(quote.sell) ? quote.sell : quote.buy,
        source,
        updatedAt: quote.lastScrapedAt ?? null,
        stale: isStale(quote.lastScrapedAt, false),
      });
    }
  }

  if (global.result === "success" && global.rates) {
    for (const code of currencies) {
      if (code === "ARS" || arsPerUnit.has(code)) continue;
      const unitsPerArs = global.rates[code];
      if (!validRate(unitsPerArs)) continue;
      arsPerUnit.set(code, {
        value: 1 / unitsPerArs,
        purchaseValue: 1 / unitsPerArs,
        source: global.source ?? "ExchangeRate.dev",
        updatedAt: global.effective_at?.[code] ?? global.data_updated_at ?? null,
        stale: global.stale?.[code] === true || !(global.effective_at?.[code] ?? global.data_updated_at),
      });
    }
  }

  // If the local official feed is unavailable, use the international reference as a marked fallback.
  for (const code of ["USD", "EUR"]) {
    if (arsPerUnit.has(code)) continue;
    const unitsPerArs = global.rates?.[code];
    if (validRate(unitsPerArs)) {
      arsPerUnit.set(code, {
        value: 1 / unitsPerArs,
        purchaseValue: 1 / unitsPerArs,
        source: `${global.source ?? "ExchangeRate.dev"} · referencia internacional`,
        updatedAt: global.effective_at?.[code] ?? global.data_updated_at ?? null,
        stale: true,
      });
    }
  }

  const baseArs = arsPerUnit.get(base)?.value;
  const basePurchaseArs = arsPerUnit.get(base)?.purchaseValue;
  const rates: FinancialRateSnapshot[] = [];
  const unavailableCurrencies: string[] = [];
  for (const code of currencies) {
    const item = arsPerUnit.get(code);
    if (!item || !baseArs || !validRate(baseArs) || !basePurchaseArs || !validRate(basePurchaseArs)) {
      if (code !== base) unavailableCurrencies.push(code);
      continue;
    }
    const rateToBase = item.value / baseArs;
    const purchaseRateToBase = item.purchaseValue / basePurchaseArs;
    if (!validRate(rateToBase) || !validRate(purchaseRateToBase)) {
      if (code !== base) unavailableCurrencies.push(code);
      continue;
    }
    rates.push({
      currency: code,
      rateToBase,
      purchaseRateToBase,
      source: code === base ? "Moneda de referencia" : item.source,
      updatedAt: item.updatedAt,
      stale: code === base ? false : item.stale,
    });
  }

  return { baseCurrency: base, rates, unavailableCurrencies };
}
