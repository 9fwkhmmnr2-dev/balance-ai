"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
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
  const [catalogQuery, setCatalogQuery] = useState("");
  const [selectedCatalogName, setSelectedCatalogName] = useState("");
  const [catalogResults, setCatalogResults] = useState<Array<{ ean: string; name: string; brand?: string | null; category?: string | null; quantity?: number | null; unit?: string | null; source?: "SEPA" | "Open Food Facts" }>>([]);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const lastCatalogRequestAt = useRef(0);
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

  async function searchAutomaticPrices(code: string, selectedName: string) {
    if (country !== "AR" || !/^\d{8,14}$/.test(code)) return;
    setLoadingPrices(true); setPriceError(""); setNotice("");
    try {
      const params = new URLSearchParams({ region: region.trim() || "NACIONAL" });
      const urls = ["/api/comparator/argentina/sku/" + code + "?" + params.toString(), "/api/comparator/argentina/basket/" + code];
      const responses = await Promise.all(urls.map((url) => fetch(url, { cache: "no-store" })));
      const data = await responses[0].json() as { error?: string; product?: { nombre?: string }; region?: string; date?: string; prices?: Array<{ store: string; price: number }> };
      const basketData = await responses[1].json() as { date?: string; product?: string; prices?: Array<{ kind: string; price: number; business: string; coverage: string }> };
      if (!responses[0].ok && !responses[1].ok) throw new Error(data.error || "No se encontraron precios para ese producto.");
      const name = data.product?.nombre || basketData.product || selectedName;
      const sepa = (data.prices ?? []).map((entry, i) => ({ id: "sepa-" + code + "-" + entry.store + "-" + i, name, category: inferCategory(name, categories), business: entry.store, postalCode: "", coverage: data.region || region || "NACIONAL", price: entry.price, currency: "ARS", updatedAt: data.date || new Date().toISOString(), source: "automatic" as const, sourceUrl: "https://hysmarcos.github.io/superprecios-claros/v1/sku/" + code + "/" + (data.region || "NACIONAL") + ".json", ean: code }));
      const basket = (basketData.prices ?? []).map((entry, i) => ({ id: "basket-" + code + "-" + entry.kind + "-" + i, name, category: inferCategory(name, categories), business: entry.business, postalCode: "", coverage: entry.coverage, price: entry.price, currency: "ARS", updatedAt: basketData.date || new Date().toISOString(), source: "basket" as const, sourceUrl: "https://buscaprecios.online/datos/", ean: code }));
      if (!sepa.length && !basket.length) throw new Error("No encontramos precios publicados. Podés cargar un precio de referencia en tu lista.");
      setProducts((current) => [...sepa, ...basket, ...current.filter((p) => !p.id.startsWith("sepa-" + code + "-") && !p.id.startsWith("basket-" + code + "-"))]);
      setProviderDate([data.date, basketData.date].filter(Boolean).join(" · ")); setSearch(name);
      setNotice("Encontramos " + sepa.length + " precios SEPA por cadena y " + basket.length + " referencias de canasta. Son datos regionales o nacionales, no cotizaciones exactas por sucursal.");
    } catch (error) { setPriceError(error instanceof Error ? error.message : "No se pudo consultar la fuente automática."); }
    finally { setLoadingPrices(false); }
  }

  useEffect(() => {
    const value = catalogQuery.trim();
    if (value.length < 2 || country !== "AR" || value.toLocaleLowerCase("es") === selectedCatalogName.toLocaleLowerCase("es")) { setCatalogResults([]); setCatalogError(""); setCatalogLoading(false); return; }
    const controller = new AbortController();
    const wait = Math.max(2500, 6000 - (Date.now() - lastCatalogRequestAt.current));
    const timer = window.setTimeout(async () => {
      lastCatalogRequestAt.current = Date.now();
      setCatalogLoading(true); setCatalogError("");
      try {
        const response = await fetch("/api/comparator/argentina/basket/search?q=" + encodeURIComponent(value), { cache: "no-store", signal: controller.signal });
        const data = await response.json() as { error?: string; results?: Array<{ ean: string; name: string; brand?: string | null; category?: string | null; quantity?: number | null; unit?: string | null; source?: "SEPA" | "Open Food Facts" }> };
        if (!response.ok) throw new Error(data.error || "No se pudo buscar el catálogo.");
        setCatalogResults(data.results ?? []);
        setCatalogError(data.results?.length ? "" : "No encontramos coincidencias. Probá otro nombre o agregá el producto manualmente.");
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setCatalogResults([]); setCatalogError(error instanceof Error ? error.message : "No se pudo consultar el catálogo.");
      } finally { if (!controller.signal.aborted) setCatalogLoading(false); }
    }, wait);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [catalogQuery, country, selectedCatalogName]);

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
      <div className={styles.marketSearchRow}>
        <input aria-label="Buscar producto por nombre" value={catalogQuery} onChange={(event) => {
          const value = event.target.value; setSelectedCatalogName(""); setCatalogQuery(value); setCatalogResults([]); setCatalogError(""); setPriceError(""); setNotice(""); setSearch(""); setProducts((current) => current.filter((item) => item.source === "manual"));
        }} placeholder="Escribí el nombre del producto…" autoComplete="off" />
        <span className={styles.searchStatus} aria-live="polite">{catalogLoading ? "Buscando…" : catalogQuery.trim().length >= 2 ? "Resultados automáticos" : "Buscar por nombre"}</span>
        {catalogQuery && <button type="button" className={styles.clearSearchButton} onClick={() => { setSelectedCatalogName(""); setCatalogQuery(""); setCatalogResults([]); setCatalogError(""); setPriceError(""); setNotice(""); setSearch(""); setProducts((current) => current.filter((item) => item.source === "manual")); }}>Limpiar</button>}
      </div>
      {catalogError && <p className={styles.marketIntegrationNote} role="status">{catalogError}</p>}
      {catalogResults.length > 0 && <div className={styles.searchResults} role="listbox" aria-label="Productos encontrados">
        {catalogResults.map((item) => <button type="button" key={item.ean} role="option" aria-selected="false" onClick={() => { setSelectedCatalogName(item.name); setCatalogQuery(item.name); setCatalogResults([]); setSearch(item.name); void searchAutomaticPrices(item.ean, item.name); }}>
          <span>{item.name}{item.brand ? " · " + item.brand : ""}</span><small>{item.category || (item.source === "Open Food Facts" ? "Catálogo Open Food Facts" : "Producto")}{item.quantity && item.unit ? " · " + item.quantity + " " + item.unit : ""}</small><b>Ver precios</b>
        </button>)}
      </div>}
      {country !== "AR" && <p className={styles.marketIntegrationNote}>La fuente SEPA corresponde a Argentina. Para este país, Mercado mantiene disponibles las publicaciones manuales; se podrán sumar fuentes locales verificadas.</p>}
      <div className={styles.marketSearchRow}><select aria-label="Filtrar por categoría" value={category} onChange={(event) => setCategory(event.target.value)}><option>Todas</option>{categories.map((entry) => <option key={entry}>{entry}</option>)}</select></div>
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
          {product.sourceUrl && <a href={product.sourceUrl} target="_blank" rel="noreferrer">Ver fuente original</a>}
          <button type="button" className={styles.primaryButton} disabled={product.currency !== currency} title={product.currency !== currency ? "El precio está en " + product.currency + "; la canasta usa " + currency + "." : undefined} onClick={() => onAddToBasket({ name: product.name, price: product.price, business: product.business, sourceUrl: product.sourceUrl, ean: product.ean })}>Agregar a canasta</button>
        </article>)}
      </div> : <div className={styles.empty}>Buscá por nombre para ver productos y precios disponibles, o publicá un precio manual.</div>}
      <div className={styles.marketIntegrationNote}>Fuentes: datos SEPA procesados por Superprecios Claros; referencias de canasta de Cuánto Cuesta / buscaprecios.online (licencia CC BY 4.0). Los precios pueden ser regionales o nacionales y no garantizan el importe de una sucursal concreta.</div>
    </section>
  );
}
