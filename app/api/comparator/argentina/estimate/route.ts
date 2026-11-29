import { NextResponse } from "next/server";

const BASKET_SOURCE = "https://buscaprecios.online/canasta/productos.json";
const SEPA_BASE = "https://hysmarcos.github.io/superprecios-claros";
const OFF_SOURCE = "https://world.openfoodfacts.org/cgi/search.pl";

type CatalogItem = { ean?: string | null; descripcionRef?: string | null; marcaRef?: string | null };
type BasketCatalog = { canasta?: CatalogItem[] };
type OffProduct = { code?: string; product_name?: string; product_name_es?: string; brands?: string };
type SepaResponse = { ean?: string; producto?: { nombre?: string }; region?: string; fecha?: string; precios?: Array<{ precio_efectivo?: number; precio_lista?: number }> };

const REGION_MAP: Record<string, string> = {
  AMBA: "AMBA", "Buenos Aires": "AMBA", CABA: "AMBA", "Ciudad Autónoma de Buenos Aires": "AMBA",
  CENTRO: "CENTRO", Córdoba: "CENTRO", "Santa Fe": "CENTRO", "Entre Ríos": "CENTRO",
  CUYO: "CUYO", Mendoza: "CUYO", "San Juan": "CUYO", "San Luis": "CUYO",
  NEA: "NEA", Chaco: "NEA", Corrientes: "NEA", Formosa: "NEA", Misiones: "NEA",
  NOA: "NOA", Catamarca: "NOA", Jujuy: "NOA", Salta: "NOA", "Santiago del Estero": "NOA", Tucumán: "NOA",
  PATAGONIA: "PATAGONIA", Chubut: "PATAGONIA", Neuquén: "PATAGONIA", "Río Negro": "PATAGONIA", "Santa Cruz": "PATAGONIA", "Tierra del Fuego": "PATAGONIA",
};

function normalize(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("es").replace(/[^a-z0-9]+/g, " ").trim();
}

function median(values: number[]) {
  const sorted = values.filter((value) => Number.isFinite(value) && value > 0).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const query = url.searchParams.get("q")?.trim() || "";
  const rawRegion = url.searchParams.get("region")?.trim() || "NACIONAL";
  if (query.length < 2 || query.length > 100) {
    return NextResponse.json({ found: false, error: "Escribí al menos 2 caracteres." }, { status: 400 });
  }

  const region = REGION_MAP[rawRegion] || (/^(NACIONAL|AMBA|CENTRO|CUYO|NEA|NOA|PATAGONIA)$/.test(rawRegion) ? rawRegion : "NACIONAL");
  const terms = normalize(query).split(" ").filter((term) =>
    term.length > 2 && !/^\d/.test(term) && !["litro", "litros", "unidad", "unidades", "paquete", "pack"].includes(term)
  );
  const candidates = new Map<string, string>();

  try {
    const response = await fetch(BASKET_SOURCE, { next: { revalidate: 900 }, headers: { Accept: "application/json" } });
    if (response.ok) {
      const dataset = await response.json() as BasketCatalog;
      for (const item of dataset.canasta ?? []) {
        if (!item.ean || !item.descripcionRef) continue;
        const haystack = normalize([item.descripcionRef, item.marcaRef].filter(Boolean).join(" "));
        if (terms.length && !terms.every((term) => haystack.includes(term))) continue;
        candidates.set(item.ean, item.descripcionRef);
      }
    }
  } catch {
    // Continue with the wider product catalog.
  }

  if (candidates.size === 0) try {
    const offUrl = new URL(OFF_SOURCE);
    offUrl.searchParams.set("search_terms", query);
    offUrl.searchParams.set("search_simple", "1");
    offUrl.searchParams.set("action", "process");
    offUrl.searchParams.set("json", "1");
    offUrl.searchParams.set("page_size", "30");
    offUrl.searchParams.set("fields", "code,product_name,product_name_es,brands");
    offUrl.searchParams.set("tagtype_0", "countries");
    offUrl.searchParams.set("tag_contains_0", "contains");
    offUrl.searchParams.set("tag_0", "Argentina");
    const response = await fetch(offUrl.toString(), {
      next: { revalidate: 3600 },
      headers: { Accept: "application/json", "User-Agent": "FINANCE.TRACK/1.0 (Plan ahorro)" },
    });
    if (response.ok) {
      const data = await response.json() as { products?: OffProduct[] };
      const products = (data.products ?? [])
        .filter((product) => product.code && /^\d{8,14}$/.test(product.code))
        .sort((a, b) => Number(b.code?.startsWith("779")) - Number(a.code?.startsWith("779")));
      for (const product of products) {
        if (product.code && !candidates.has(product.code)) candidates.set(product.code, product.product_name_es || product.product_name || query);
      }
    }
  } catch {
    // Use the reference basket matches when the external catalog is unavailable.
  }

  const entries = [...candidates.entries()].slice(0, candidates.size ? 1 : 3);
  for (const [ean, productName] of entries) {
    try {
      const response = await fetch(`${SEPA_BASE}/v1/sku/${ean}/${region}.json`, {
        next: { revalidate: 1800 },
        headers: { Accept: "application/json" },
      });
      if (!response.ok) continue;
      const data = await response.json() as SepaResponse;
      const values = (data.precios ?? []).map((entry) => entry.precio_efectivo ?? entry.precio_lista ?? 0);
      const estimate = median(values);
      if (estimate === null) continue;
      return NextResponse.json({
        found: true,
        price: estimate,
        currency: "ARS",
        product: data.producto?.nombre || productName,
        ean,
        region: data.region || region,
        date: data.fecha || null,
        source: "SEPA · mediana de precios publicados por cadena",
        sourceUrl: `${SEPA_BASE}/v1/sku/${ean}/${data.region || region}.json`,
        coverage: data.region || region,
      }, { headers: { "Cache-Control": "public, s-maxage=1800, stale-while-revalidate=3600" } });
    } catch {
      // Try the next matching barcode.
    }
  }

  return NextResponse.json({
    found: false,
    message: "No hay un precio SEPA reciente asociado a una coincidencia confiable. Podés ingresar una referencia manual.",
  }, { headers: { "Cache-Control": "public, s-maxage=900, stale-while-revalidate=1800" } });
}
