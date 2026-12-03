import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const revalidate = 60;

type TwelveDataQuote = {
  symbol?: string;
  name?: string;
  exchange?: string;
  currency?: string;
  datetime?: string;
  close?: string;
  previous_close?: string;
  change?: string;
  percent_change?: string;
  is_market_open?: boolean;
  status?: string;
  message?: string;
  code?: number;
};

const INDICES = [
  { id: "sp500", symbol: "SPX", name: "S&P 500", description: "Referencia de grandes empresas cotizadas de Estados Unidos." },
  { id: "nasdaq", symbol: "IXIC", name: "Nasdaq Composite", description: "Índice amplio con fuerte presencia de empresas tecnológicas." },
  { id: "dow", symbol: "DJI", name: "Dow Jones Industrial Average", description: "Índice de 30 grandes compañías estadounidenses." },
] as const;

function numeric(value: string | undefined): number | null {
  if (typeof value !== "string") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

async function loadQuote(index: typeof INDICES[number], apiKey: string) {
  const url = new URL("https://api.twelvedata.com/quote");
  url.searchParams.set("symbol", index.symbol);
  url.searchParams.set("interval", "1day");
  url.searchParams.set("timezone", "America/New_York");

  const response = await fetch(url, {
    headers: { Authorization: `apikey ${apiKey}`, Accept: "application/json" },
    next: { revalidate },
    signal: AbortSignal.timeout(9000),
  });

  if (!response.ok) {
    return { ...index, value: null, change: null, percentChange: null, datetime: null, marketOpen: null, available: false };
  }

  const data = await response.json() as TwelveDataQuote;
  const value = numeric(data.close);
  const previousClose = numeric(data.previous_close);
  const change = numeric(data.change) ?? (value !== null && previousClose !== null ? value - previousClose : null);
  const percentChange = numeric(data.percent_change) ?? (change !== null && previousClose ? change / previousClose * 100 : null);
  const available = value !== null && data.status !== "error";

  return {
    ...index,
    value: available ? value : null,
    change: available ? change : null,
    percentChange: available ? percentChange : null,
    datetime: typeof data.datetime === "string" ? data.datetime : null,
    marketOpen: typeof data.is_market_open === "boolean" ? data.is_market_open : null,
    available,
  };
}

export async function GET() {
  const apiKey = process.env.TWELVE_DATA_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: "Falta configurar TWELVE_DATA_API_KEY en el entorno del servidor.", indices: [] },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    const indices = await Promise.all(INDICES.map((index) => loadQuote(index, apiKey)));
    const availableCount = indices.filter((index) => index.available).length;
    return NextResponse.json({
      provider: "Twelve Data",
      providerUrl: "https://twelvedata.com/",
      fetchedAt: new Date().toISOString(),
      indices,
      notice: availableCount === indices.length
        ? "Últimos valores publicados por el proveedor. La disponibilidad y el retraso dependen del instrumento y del plan contratado."
        : "El proveedor no devolvió datos para todos los índices. Revisá el plan, los permisos de mercado y la cobertura; los valores no disponibles se muestran como tales.",
    }, { headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=120" } });
  } catch {
    return NextResponse.json(
      { error: "No pudimos consultar Twelve Data en este momento.", indices: [] },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }
}
