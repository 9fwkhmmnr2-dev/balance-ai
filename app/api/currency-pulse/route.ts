import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const revalidate = 21600;

type RateRow = { date?: string; base?: string; quote?: string; rate?: number };

const CANDIDATES = [
  { code: "ARS", name: "Peso argentino" },
  { code: "EUR", name: "Euro" },
  { code: "GBP", name: "Libra esterlina" },
  { code: "JPY", name: "Yen japonés" },
  { code: "CAD", name: "Dólar canadiense" },
  { code: "AUD", name: "Dólar australiano" },
  { code: "CHF", name: "Franco suizo" },
  { code: "BRL", name: "Real brasileño" },
  { code: "CLP", name: "Peso chileno" },
  { code: "MXN", name: "Peso mexicano" },
  { code: "ZAR", name: "Rand sudafricano" },
  { code: "INR", name: "Rupia india" },
  { code: "CNY", name: "Yuan chino" },
  { code: "SEK", name: "Corona sueca" },
  { code: "NOK", name: "Corona noruega" },
  { code: "NZD", name: "Dólar neozelandés" },
] as const;

function dayAge(date: string, now: Date) {
  return Math.floor((Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) - Date.parse(date + "T00:00:00Z")) / 86400000);
}

export async function GET() {
  const now = new Date();
  const fromDate = new Date(now);
  fromDate.setUTCDate(fromDate.getUTCDate() - 18);
  const from = fromDate.toISOString().slice(0, 10);
  const quotes = CANDIDATES.map((currency) => currency.code).join(",");
  const url = new URL("https://api.frankfurter.dev/v2/rates");
  url.searchParams.set("base", "USD");
  url.searchParams.set("quotes", quotes);
  url.searchParams.set("from", from);

  try {
    const response = await fetch(url, {
      headers: { Accept: "application/json" },
      next: { revalidate },
      signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) throw new Error("No se pudo consultar la serie diaria.");
    const rows = await response.json() as RateRow[];
    if (!Array.isArray(rows)) throw new Error("Formato de datos inesperado.");

    const currencies = CANDIDATES.flatMap((currency) => {
      const history = rows
        .filter((row) => row.quote === currency.code && typeof row.date === "string" && typeof row.rate === "number" && Number.isFinite(row.rate) && row.rate > 0)
        .sort((a, b) => String(a.date).localeCompare(String(b.date)));
      if (history.length < 2) return [];
      const latest = history[history.length - 1];
      const previous = history[history.length - 2];
      if (!latest.date || !previous.date || dayAge(latest.date, now) > 7) return [];
      // Frankfurter reports units of foreign currency per USD. Invert the change
      // to describe whether the foreign currency strengthened or weakened vs USD.
      const changePercent = ((previous.rate! / latest.rate!) - 1) * 100;
      if (!Number.isFinite(changePercent)) return [];
      const magnitude = Math.abs(changePercent);
      const direction = magnitude < 0.05 ? "stable" : changePercent > 0 ? "up" : "down";
      return [{
        code: currency.code,
        name: currency.name,
        latestRate: latest.rate,
        previousRate: previous.rate,
        changePercent,
        direction,
        latestDate: latest.date,
        previousDate: previous.date,
        observations: history.length,
        headline: direction === "up"
          ? `${currency.name}: avance frente al dólar`
          : direction === "down"
            ? `${currency.name}: retroceso frente al dólar`
            : `${currency.name}: variación acotada frente al dólar`,
        explanation: direction === "up"
          ? `Con los últimos datos diarios disponibles, ${currency.name} ganó valor frente al dólar estadounidense.`
          : direction === "down"
            ? `Con los últimos datos diarios disponibles, ${currency.name} perdió valor frente al dólar estadounidense.`
            : `Los últimos datos diarios muestran un movimiento pequeño de ${currency.name} frente al dólar estadounidense.`,
      }];
    }).sort((a, b) => Math.abs(b.changePercent) - Math.abs(a.changePercent));

    return NextResponse.json({
      provider: "Frankfurter · tipos de referencia diarios de bancos centrales y fuentes oficiales",
      providerUrl: "https://frankfurter.dev/es/",
      base: "USD",
      fetchedAt: now.toISOString(),
      currencies,
      notice: "Lectura automática de las dos últimas observaciones publicadas, no noticias editoriales ni señales de compra o venta. Solo aparecen monedas con al menos dos datos diarios recientes; los fines de semana y feriados pueden no tener publicación.",
    }, { headers: { "Cache-Control": "public, s-maxage=21600, stale-while-revalidate=86400" } });
  } catch {
    return NextResponse.json({ error: "No pudimos actualizar el pulso diario de monedas." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
