import { NextResponse } from "next/server";

const SOURCE = "https://buscaprecios.online/canasta/productos.json";

type BasketCatalog = {
  fechaCorrida?: string;
  canasta?: Array<{
    ean?: string | null;
    descripcionRef?: string | null;
    marcaRef?: string | null;
    rubro?: string | null;
    cantidad?: number | null;
    unidad?: string | null;
  }>;
};

export async function GET(request: Request) {
  const query = new URL(request.url).searchParams.get("q")?.trim().toLocaleLowerCase("es") || "";
  if (query.length < 2 || query.length > 80) {
    return NextResponse.json({ error: "Escribí al menos 2 caracteres para buscar." }, { status: 400 });
  }

  try {
    const response = await fetch(SOURCE, { next: { revalidate: 900 }, headers: { Accept: "application/json" } });
    if (!response.ok) return NextResponse.json({ error: "El catálogo de canasta no está disponible." }, { status: 502 });
    const dataset = await response.json() as BasketCatalog;
    if (!Array.isArray(dataset.canasta)) return NextResponse.json({ error: "El catálogo devolvió un formato inesperado." }, { status: 502 });

    const normalized = (value: string) => value.normalize("NFD").replace(/[\\u0300-\\u036f]/g, "").toLocaleLowerCase("es");
    const terms = normalized(query).split(/\\s+/).filter(Boolean);
    const matches = dataset.canasta
      .filter((item) => item.ean && item.descripcionRef)
      .filter((item) => {
        const haystack = normalized([item.descripcionRef, item.marcaRef, item.rubro].filter(Boolean).join(" "));
        return terms.every((term) => haystack.includes(term));
      })
      .slice(0, 30)
      .map((item) => ({
        ean: item.ean,
        name: item.descripcionRef,
        brand: item.marcaRef || null,
        category: item.rubro || null,
        quantity: item.cantidad ?? null,
        unit: item.unidad || null,
      }));

    return NextResponse.json({ date: dataset.fechaCorrida || null, results: matches }, {
      headers: { "Cache-Control": "public, s-maxage=900, stale-while-revalidate=1800" },
    });
  } catch {
    return NextResponse.json({ error: "No se pudo consultar el catálogo de canasta." }, { status: 502 });
  }
}
