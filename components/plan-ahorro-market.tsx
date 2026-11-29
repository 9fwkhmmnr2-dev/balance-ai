"use client";

import { useMemo, useState, type FormEvent } from "react";
import styles from "./plan-ahorro.module.css";

type MarketProduct = {
  id: string;
  name: string;
  category: string;
  business: string;
  postalCode: string;
  coverage?: string;
  price: number;
  currency: string;
  updatedAt: string;
  source: "manual" | "automatic" | "basket";
  sourceUrl?: string;
  ean?: string;
};

type Props = {
  categories: string[];
  currency: string;
  postalCode: string;
  country: string;
  region: string;
  onAddToBasket: (product: { name: string; price: number; business: string; sourceUrl?: string; ean?: string }) => void;
};

function formatMoney(value: number, currency: string) {
  try {
    return new Intl.NumberFormat("es-AR", { style: "currency", currency, maximumFractionDigits: 2 }).format(value);
  } catch {
    return value.toLocaleString("es-AR") + " " + currency;
  }
}

function inferCategory(name: string, categories: string[]) {
  const value = name.toLocaleLowerCase("es");
  const rules: Record<string, RegExp> = {
    Alimentos: /arroz|fideo|pasta|leche|yogur|queso|carne|pollo|huevo|harina|aceite|pan|gallet|arveja|atun|atún|azucar|azúcar|sal|fruta|verdura|tomate|yerba|cereal|mayonesa|mermelada|vinagre/,
    Bebidas: /agua|jugo|gaseosa|bebida|cafe|café|te |té |vino|cerveza/,
    Limpieza: /detergente|lavandina|limpiador|jab[oó]n para ropa|suavizante|desinfectante|esponja/,
    Higiene: /shampoo|champ[uú]|pasta dental|dent[ií]frico|desodorante|papel higi[eé]nico|toalla femenina|pañal/,
    Mascotas: /perro|gato|mascota|alimento balanceado/,
  };
  return Object.entries(rules).find(([key, pattern]) => categories.includes(key) && pattern.test(value))?.[0] ?? (categories.includes("Otros") ? "Otros" : categories[0] ?? "Otros");
}

export default function PlanAhorroMarket({ categories, currency, postalCode, country, region, onAddToBasket }: Props) {
  const [products, setProducts] = useState<MarketProduct[]>([]);
  const [search, setSearch] = useState("");
  const [ean, setEan] = useState("");
  const [catalogQuery, setCatalogQuery] = useState("");
  const [catalogResults, setCatalogResults] = useState<Array<{ ean: string; name: string; brand?: string | null; category?: string | null; quantity?: number | null; unit?: string | null }>>([]);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState("");
  const [category, setCategory] = useState("Todas");
  const [draft, setDraft] = useState({ name: "", category: categories[0] ?? "Alimentos", business: "", postalCode, price: "", sourceUrl: "" });
  const [showPublish, setShowPublish] = useState(false);
  const [notice, setNotice] = useState("");
  const [loadingPrices, setLoadingPrices] = useState(false);
  const [priceError, setPriceError] = useState("");
  const [providerDate, setProviderDate] = useState("");

  const visibleProducts = useMemo(() => products.filter((product) => {
    const matchesSearch = !search.trim() || (product.name + " " + product.business).toLocaleLowerCase("es").includes(search.trim().toLocaleLowerCase("es"));
    const matchesCategory = category === "Todas" || product.category === category;
    const matchesPostal = !postalCode.trim() || !product.postalCode.trim() || product.postalCode.trim().toLowerCase() === postalCode.trim().toLowerCase();
    return matchesSearch && matchesCategory && matchesPostal;
  }).sort((a, b) => a.price - b.price), [products, search, category, postalCode]);

  async function searchAutomaticPrices(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const code = ean.replace(/\D/g, "");
    if (country !== "AR") {
      setPriceError("La consulta automática SEPA está disponible únicamente para Argentina. Podés seguir usando publicaciones manuales.");
      return;
    }
    if (!/^\d{8,14}$/.test(code)) {
      setPriceError("Ingresá un código de barras EAN válido (entre 8 y 14 dígitos).");
      return;
    }
    if (currency !== "ARS") { setPriceError("Los precios automáticos están expresados en ARS. Cambiá la moneda del plan a ARS para agregarlos sin mezclar monedas."); return; }
    setLoadingPrices(true);
    setPriceError("");
    setNotice("");
    try {
      const params = new URLSearchParams({ region: region.trim() || "NACIONAL" });
      const [response, basketResponse] = await Promise.all([fetch(`/api/comparator/argentina/sku/${code}?${params.toString()}`, { cache: "no-store" }), fetch(`/api/comparator/argentina/basket/${code}`, { cache: "no-store" })]);
      const data = await response.json() as {
        error?: string;
        ean?: string;
        product?: { nombre?: string; marca?: string };
        region?: string;
        date?: string;
        source?: string;
        prices?: Array<{ store: string; price: number; regularPrice?: number | null; promotion?: string | null }>;
      };
      const basketData = await basketResponse.json() as { date?: string; product?: string; prices?: Array<{ kind: string; price: number; business: string; coverage: string }> };
      if (!response.ok && !basketResponse.ok) throw new Error(data.error || "No se encontraron precios para ese código.");
      const productName = data.product?.nombre || basketData.product || "Producto EAN " + code;
      const sepaProducts: MarketProduct[] = (data.prices ?? []).map((entry, index) => ({
        id: "sepa-" + code + "-" + entry.store + "-" + index, name: productName, category: inferCategory(productName, categories),
        business: entry.store, postalCode: "", coverage: data.region || region || "NACIONAL", price: entry.price, currency: "ARS",
        updatedAt: data.date || new Date().toISOString(), source: "automatic",
        sourceUrl: "https://hysmarcos.github.io/superprecios-claros/v1/sku/" + code + "/" + (data.region || "NACIONAL") + ".json", ean: code,
      }));
      const basketProducts: MarketProduct[] = (basketData.prices ?? []).map((entry, index) => ({
        id: "basket-" + code + "-" + entry.kind + "-" + index, name: productName, category: inferCategory(productName, categories),
        business: entry.business, postalCode: "", coverage: entry.coverage, price: entry.price, currency: "ARS",
        updatedAt: basketData.date || new Date().toISOString(), source: "basket", sourceUrl: "https://buscaprecios.online/datos/", ean: code,
      }));
      const nextProducts = [...sepaProducts, ...basketProducts];
      if (!nextProducts.length) throw new Error("Las fuentes no devolvieron precios válidos para ese producto.");
      setProducts((current) => [...nextProducts, ...current.filter((item) => !item.id.startsWith("sepa-" + code + "-") && !item.id.startsWith("basket-" + code + "-"))]);
      setProviderDate([data.date, basketData.date].filter(Boolean).join(" · "));
      setSearch(productName);
      setNotice("Se encontraron " + sepaProducts.length + " precios SEPA por cadena y " + basketProducts.length + " referencias de canasta. Son datos regionales o nacionales, no cotizaciones exactas por sucursal.");
    } catch (error) {
      setPriceError(error instanceof Error ? error.message : "No se pudo consultar la fuente automática.");
    } finally {
      setLoadingPrices(false);
    }
  }

  async function searchBasketCatalog(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (country !== "AR") return;
    if (catalogQuery.trim().length < 2) { setCatalogError("Escribí al menos 2 caracteres."); return; }
    setCatalogLoading(true); setCatalogError("");
    try {
      const response = await fetch("/api/comparator/argentina/basket/search?q=" + encodeURIComponent(catalogQuery.trim()), { cache: "no-store" });
      const data = await response.json() as { error?: string; results?: Array<{ ean: string; name: string; brand?: string | null; category?: string | null; quantity?: number | null; unit?: string | null }> };
      if (!response.ok) throw new Error(data.error || "No se pudo buscar el catálogo.");
      setCatalogResults(data.results ?? []);
      if (!data.results?.length) setCatalogError("No encontramos coincidencias en la canasta de referencia. Probá con el código EAN.");
    } catch (error) { setCatalogError(error instanceof Error ? error.message : "No se pudo consultar el catálogo."); }
    finally { setCatalogLoading(false); }
  }
  function publishProduct(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const price = Number(draft.price.replace(",", "."));
    if (!draft.name.trim() || !draft.business.trim() || !draft.postalCode.trim() || !Number.isFinite(price) || price <= 0) return;
    setProducts((current) => [{
      id: crypto.randomUUID(),
      name: draft.name.trim(),
      category: draft.category,
      business: draft.business.trim(),
      postalCode: draft.postalCode.trim(),
      price,
      currency,
      updatedAt: new Date().toISOString(),
      source: "manual",
      sourceUrl: draft.sourceUrl.trim() || undefined,
    }, ...current]);
    setDraft((current) => ({ ...current, name: "", business: "", price: "", sourceUrl: "" }));
    setShowPublish(false);
    setNotice("Publicación agregada al mercado de esta sesión.");
  }

  return (
    <section className={styles.panel}>
      <div className={styles.panelHeading}>
        <div><p className={styles.eyebrow}>COMPARADOR</p><h2>Mercado de productos</h2></div>
        <button type="button" className={styles.secondaryButton} onClick={() => setShowPublish((value) => !value)}>{showPublish ? "Cerrar" : "Publicar precio"}</button>
      </div>
      <p className={styles.helper}>Consultá precios automáticos disponibles y comparalos con publicaciones de comercios o usuarios.</p>
      <form className={styles.marketSearchRow} onSubmit={searchAutomaticPrices}>
        <input aria-label="Código de barras EAN" inputMode="numeric" maxLength={14} value={ean} onChange={(event) => setEan(event.target.value.replace(/\D/g, "").slice(0, 14))} placeholder="Código de barras (EAN)" />
        <button className={styles.primaryButton} type="submit" disabled={loadingPrices || country !== "AR"}>{loadingPrices ? "Consultando…" : "Buscar precios SEPA"}</button>
      </form>
      <form className={styles.marketSearchRow} onSubmit={searchBasketCatalog}>
        <input aria-label="Buscar producto por nombre" value={catalogQuery} onChange={(event) => setCatalogQuery(event.target.value)} placeholder="Buscar por nombre (catálogo de canasta)…" />
        <button className={styles.secondaryButton} type="submit" disabled={catalogLoading || country !== "AR"}>{catalogLoading ? "Buscando…" : "Buscar producto"}</button>
      </form>
      {catalogError && <p className={styles.marketIntegrationNote} role="status">{catalogError}</p>}
      {catalogResults.length > 0 && <div className={styles.searchResults}>
        {catalogResults.map((item) => <button type="button" key={item.ean} onClick={() => { setEan(item.ean); setCatalogQuery(item.name); setCatalogResults([]); setSearch(item.name); }}>
          <span>{item.name}{item.brand ? " · " + item.brand : ""}</span><small>{item.category || "Canasta"} · EAN {item.ean}</small><b>Usar EAN</b>
        </button>)}
      </div>}
      {country !== "AR" && <p className={styles.marketIntegrationNote}>La fuente SEPA corresponde a Argentina. Para este país, Mercado mantiene disponibles las publicaciones manuales; se podrán sumar fuentes locales verificadas.</p>}
      <div className={styles.marketSearchRow}>
        <input aria-label="Filtrar resultados del mercado" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Filtrar producto o negocio…" />
        <select aria-label="Filtrar por categoría" value={category} onChange={(event) => setCategory(event.target.value)}>
          <option>Todas</option>
          {categories.map((entry) => <option key={entry}>{entry}</option>)}
        </select>
      </div>
      {postalCode && <p className={styles.marketLocation}>Código postal configurado: <strong>{postalCode}</strong>. SEPA informa referencias regionales, no precios exactos por código postal.</p>}
      {priceError && <p className={styles.errorMessage} role="alert">{priceError}</p>}
      {notice && <p className={styles.marketNotice} role="status">{notice}{providerDate ? ` Fecha de datos: ${providerDate}.` : ""}</p>}
      {showPublish && <form className={styles.marketPublishForm} onSubmit={publishProduct}>
        <h3>Publicar un precio</h3>
        <label>Nombre del producto<input required maxLength={120} value={draft.name} onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))} placeholder="Ej. Leche entera 1 litro" /></label>
        <div className={styles.marketFormGrid}>
          <label>Categoría<select value={draft.category} onChange={(event) => setDraft((current) => ({ ...current, category: event.target.value }))}>{categories.map((entry) => <option key={entry}>{entry}</option>)}</select></label>
          <label>Precio ({currency})<input required inputMode="decimal" value={draft.price} onChange={(event) => setDraft((current) => ({ ...current, price: event.target.value }))} placeholder="Ej. 1500" /></label>
          <label>Nombre del negocio<input required maxLength={100} value={draft.business} onChange={(event) => setDraft((current) => ({ ...current, business: event.target.value }))} placeholder="Supermercado o comercio" /></label>
          <label>Código postal<input required maxLength={20} value={draft.postalCode} onChange={(event) => setDraft((current) => ({ ...current, postalCode: event.target.value }))} placeholder="Código postal del negocio" /></label>
        </div>
        <label>Enlace del precio (opcional)<input type="url" value={draft.sourceUrl} onChange={(event) => setDraft((current) => ({ ...current, sourceUrl: event.target.value }))} placeholder="https://…" /></label>
        <button className={styles.primaryButton} type="submit">Publicar en el mercado</button>
      </form>}
      {visibleProducts.length ? <div className={styles.marketProductGrid}>
        {visibleProducts.map((product) => <article className={styles.marketProductCard} key={product.id}>
          <div className={styles.marketProductMeta}><span>{product.category}</span><span>{product.source === "automatic" ? "SEPA · por cadena" : product.source === "basket" ? "Canasta · referencia" : "Carga manual"}</span></div>
          <h3>{product.name}</h3>
          <strong className={styles.marketPrice}>{formatMoney(product.price, product.currency)}</strong>
          <p>{product.business}</p>
          <small>{product.coverage ? `Cobertura regional: ${product.coverage}` : `CP ${product.postalCode}`} · Dato {new Date(product.updatedAt).toLocaleDateString("es-AR")}</small>
          {product.ean && <small>EAN: {product.ean}</small>}
          {product.sourceUrl && <a href={product.sourceUrl} target="_blank" rel="noreferrer">Ver fuente original</a>}
          <button type="button" className={styles.primaryButton} disabled={product.currency !== currency} onClick={() => onAddToBasket({ name: product.name, price: product.price, business: product.business, sourceUrl: product.sourceUrl, ean: product.ean })}>Agregar a canasta</button>
        </article>)}
      </div> : <div className={styles.empty}>Buscá un producto por su código de barras para consultar precios automáticos o publicá un precio manual.</div>}
      <div className={styles.marketIntegrationNote}>Fuentes: datos SEPA procesados por Superprecios Claros; referencias de canasta de Cuánto Cuesta / buscaprecios.online (licencia CC BY 4.0). Los precios pueden ser regionales o nacionales y no garantizan el importe de una sucursal concreta.</div>
    </section>
  );
}
