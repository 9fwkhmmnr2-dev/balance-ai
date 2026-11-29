import { NextResponse } from "next/server";

const BASE = "https://hysmarcos.github.io/superprecios-claros";
const REGION_MAP: Record<string, string> = {
  AMBA: "AMBA", "Buenos Aires": "AMBA", CABA: "AMBA", "Ciudad Autónoma de Buenos Aires": "AMBA",
  CENTRO: "CENTRO", Córdoba: "CENTRO", "Santa Fe": "CENTRO", "Entre Ríos": "CENTRO",
  CUYO: "CUYO", Mendoza: "CUYO", "San Juan": "CUYO", "San Luis": "CUYO",
  NEA: "NEA", Chaco: "NEA", Corrientes: "NEA", Formosa: "NEA", Misiones: "NEA",
  NOA: "NOA", Catamarca: "NOA", Jujuy: "NOA", Salta: "NOA", "Santiago del Estero": "NOA", Tucumán: "NOA",
  PATAGONIA: "PATAGONIA", Chubut: "PATAGONIA", Neuquén: "PATAGONIA", "Río Negro": "PATAGONIA", "Santa Cruz": "PATAGONIA", "Tierra del Fuego": "PATAGONIA",
};

type ProviderPrice = {
  cadena?: { id?: number; nombre?: string; grupo?: string };
  precio_lista?: number;
  precio_efectivo?: number;
  promo?: { texto?: string; fecha_fin?: string } | null;
  delta_7d_pct?: number | null;
  min_90d?: number | null;
  min_90d_fecha?: string | null;
};
type ProviderResponse = {
  ean?: string;
  producto?: { nombre?: string; marca?: string; cantidad?: number; unidad?: string };
  region?: string;
  fecha?: string;
  precios?: ProviderPrice[];
};

export async function GET(request: Request, { params }: { params: Promise<{ ean: string }> }) {
  const { ean } = await params;
  if (!/^\d{8,14}$/.test(ean)) {
    return NextResponse.json({ error: "Ingresá un código EAN válido." }, { status: 400 });
  }
  const url = new URL(request.url);
  const rawRegion = url.searchParams.get("region") || "NACIONAL";
  const region = REGION_MAP[rawRegion] || (/^(NACIONAL|AMBA|CENTRO|CUYO|NEA|NOA|PATAGONIA)$/.test(rawRegion) ? rawRegion : "NACIONAL");
  try {
    const response = await fetch(`${BASE}/v1/sku/${ean}/${region}.json`, {
      next: { revalidate: 1800 },
      headers: { Accept: "application/json" },
    });
    if (response.status === 404) {
      return NextResponse.json({ error: "La fuente no tiene un precio publicado para este producto en esa región." }, { status: 404 });
    }
    if (!response.ok) {
      return NextResponse.json({ error: "La fuente de precios no está disponible temporalmente." }, { status: 502 });
    }
    const data = await response.json() as ProviderResponse;
    if (!data.fecha || !Array.isArray(data.precios)) {
      return NextResponse.json({ error: "La fuente devolvió un formato inesperado." }, { status: 502 });
    }
    const prices = data.precios.map((row) => ({
      store: row.cadena?.nombre || row.cadena?.grupo || "Comercio sin identificar",
      price: row.precio_efectivo ?? row.precio_lista ?? null,
      regularPrice: row.precio_lista ?? null,
      promotion: row.promo?.texto ?? null,
      change7d: row.delta_7d_pct ?? null,
      min90d: row.min_90d ?? null,
    })).filter((row) => typeof row.price === "number" && row.price > 0);
    return NextResponse.json({
      source: "SEPA procesado por Superprecios Claros",
      attribution: "Datos SEPA · API Superprecios Claros (MIT)",
      ean: data.ean || ean,
      product: data.producto || null,
      region: data.region || region,
      date: data.fecha,
      prices,
    }, { headers: { "Cache-Control": "public, s-maxage=1800, stale-while-revalidate=3600" } });
  } catch {
    return NextResponse.json({ error: "No se pudo conectar con la fuente de precios." }, { status: 502 });
  }
}
