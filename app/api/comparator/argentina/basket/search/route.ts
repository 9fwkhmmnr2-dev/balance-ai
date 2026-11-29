import { NextResponse } from "next/server";

const BASKET_SOURCE = "https://buscaprecios.online/canasta/productos.json";
const OFF_SOURCE = "https://world.openfoodfacts.org/cgi/search.pl";

type CatalogItem = {
  ean?: string | null;
  descripcionRef?: string | null;
  marcaRef?: string | null;
  rubro?: string | null;
  cantidad?: number | null;
  unidad?: string | null;
};
type BasketCatalog = { fechaCorrida?: string; canasta?: CatalogItem[] };
type OffProduct = {
  code?: string;
  product_name?: string;
  product_name_es?: string;
  brands?: string;
  quantity?: string;
  countries_tags?: string[];
};
type SearchResult = {
  ean: string;
  name: string;
  brand?: string | null;
  category?: string | null;
  quantity?: number | null;
  unit?: string | null;
  source: "SEPA" | "Open Food Facts";
};

function normalize(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("es").replace(/[^a-z0-9]+/g, " ").trim();
}

export async function GET(request: Request) {
  const query = new URL(request.url).searchParams.get("q")?.trim() || "";
  if (query.length < 2 || query.length > 80) {
    return NextResponse.json({ error: "Escribí al menos 2 caracteres para buscar." }, { status: 400 });
  }

  const terms = normalize(query).split(" ").filter((term) =>
    term.length > 2 && !/^\d/.test(term) && !["litro", "litros", "unidad", "unidades", "paquete", "pack"].includes(term)
  );
  const results = new Map<string, SearchResult>();
  let catalogDate: string | null = null;

  // First search the curated reference basket, which already includes direct price references.
  try {
    const response = await fetch(BASKET_SOURCE, {
      next: { revalidate: 900 },
      headers: { Accept: "application/json" },
    });
    if (response.ok) {
      const dataset = await response.json() as BasketCatalog;
      catalogDate = dataset.fechaCorrida || null;
      for (const item of dataset.canasta ?? []) {
        if (!item.ean || !item.descripcionRef) continue;
        const haystack = normalize([item.descripcionRef, item.marcaRef, item.rubro].filter(Boolean).join(" "));
        if (terms.length && !terms.every((term) => haystack.includes(term))) continue;
        results.set(item.ean, {
          ean: item.ean,
          name: item.descripcionRef,
          brand: item.marcaRef || null,
          category: item.rubro || null,
          quantity: item.cantidad ?? null,
          unit: item.unidad || null,
          source: "SEPA",
        });
      }
    }
  } catch {
    // Open Food Facts remains available as a catalog fallback.
  }

  // The reference basket is intentionally small. Open Food Facts expands name search to a much
  // broader catalog; SEPA is still queried separately before any price is treated as current.
  if (results.size < 12) try {
    const url = new URL(OFF_SOURCE);
    url.searchParams.set("search_terms", query);
    url.searchParams.set("search_simple", "1");
    url.searchParams.set("action", "process");
    url.searchParams.set("json", "1");
    url.searchParams.set("page_size", "30");
    url.searchParams.set("fields", "code,product_name,product_name_es,brands,quantity,countries_tags");
    url.searchParams.set("tagtype_0", "countries");
    url.searchParams.set("tag_contains_0", "contains");
    url.searchParams.set("tag_0", "Argentina");
    const response = await fetch(url.toString(), {
      next: { revalidate: 3600 },
      headers: { Accept: "application/json", "User-Agent": "FINANCE.TRACK/1.0 (Plan ahorro)" },
    });
    if (response.ok) {
      const data = await response.json() as { products?: OffProduct[] };
      const offProducts = (data.products ?? [])
        .filter((product) => product.code && /^\d{8,14}$/.test(product.code) && (product.product_name_es || product.product_name))
        .sort((a, b) => Number(b.code?.startsWith("779")) - Number(a.code?.startsWith("779")));
      for (const product of offProducts) {
        const ean = product.code!;
        if (results.has(ean)) continue;
        results.set(ean, {
          ean,
          name: product.product_name_es || product.product_name || "Producto",
          brand: product.brands || null,
          category: null,
          quantity: null,
          unit: product.quantity || null,
          source: "Open Food Facts",
        });
      }
    }
  } catch {
    // Return any matches already found in the SEPA reference basket.
  }

  const matches = [...results.values()].slice(0, 30);
  return NextResponse.json({ date: catalogDate, results: matches }, {
    headers: { "Cache-Control": "public, s-maxage=900, stale-while-revalidate=1800" },
  });
}
