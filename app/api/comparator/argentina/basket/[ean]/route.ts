import { NextResponse } from "next/server";

const SOURCE = "https://buscaprecios.online/canasta/productos.json";

type BasketDataset = {
  fechaCorrida?: string;
  detallePorEan?: Array<{
    ean?: string;
    descripcionRef?: string;
    marcaRef?: string;
    medianaNacional?: number;
    minNacional?: number;
    ciudadMinPublica?: string;
    cadenaMin?: string;
    maxNacional?: number;
    ciudadMaxPublica?: string;
    cadenaMax?: string;
  }>;
};

export async function GET(_request: Request, { params }: { params: Promise<{ ean: string }> }) {
  const { ean } = await params;
  if (!/^\\d{8,14}$/.test(ean)) {
    return NextResponse.json({ error: "Ingresá un código EAN válido." }, { status: 400 });
  }

  try {
    const response = await fetch(SOURCE, {
      next: { revalidate: 900 },
      headers: { Accept: "application/json" },
    });
    if (!response.ok) {
      return NextResponse.json({ error: "La base de referencia de canasta no está disponible." }, { status: 502 });
    }

    const dataset = await response.json() as BasketDataset;
    if (!Array.isArray(dataset.detallePorEan) || !dataset.fechaCorrida) {
      return NextResponse.json({ error: "La fuente de canasta devolvió un formato inesperado." }, { status: 502 });
    }

    const item = dataset.detallePorEan.find((entry) => entry.ean === ean);
    if (!item) {
      return NextResponse.json({ error: "Este EAN no forma parte de la canasta de referencia publicada." }, { status: 404 });
    }

    return NextResponse.json({
      source: "Cuánto Cuesta / buscaprecios.online · datos SEPA",
      attribution: "SEPA procesado por Cuánto Cuesta / buscaprecios.online (CC BY 4.0)",
      date: dataset.fechaCorrida,
      ean,
      product: item.descripcionRef || "Producto",
      brand: item.marcaRef || null,
      prices: [
        typeof item.medianaNacional === "number" ? { kind: "median", label: "Mediana nacional", price: item.medianaNacional, business: "Referencia nacional", coverage: "Argentina" } : null,
        typeof item.minNacional === "number" ? { kind: "minimum", label: "Mínimo observado", price: item.minNacional, business: item.cadenaMin || "Comercio no informado", coverage: item.ciudadMinPublica || "Argentina" } : null,
        typeof item.maxNacional === "number" ? { kind: "maximum", label: "Máximo observado", price: item.maxNacional, business: item.cadenaMax || "Comercio no informado", coverage: item.ciudadMaxPublica || "Argentina" } : null,
      ].filter(Boolean),
    }, {
      headers: { "Cache-Control": "public, s-maxage=900, stale-while-revalidate=1800" },
    });
  } catch {
    return NextResponse.json({ error: "No se pudo consultar la base de referencia de canasta." }, { status: 502 });
  }
}
