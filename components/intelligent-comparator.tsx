"use client";

import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from "react";
import {
  parseLaCanastaCsv,
  searchExactProducts,
  searchSimilarProducts,
  type ComparatorDataset,
  type ComparatorShop,
  type ExactProduct,
} from "@/lib/comparator/la-canasta";
import styles from "./intelligent-comparator.module.css";

type SearchMode = "product" | "basket";
const shopOrder: ComparatorShop[] = ["Carrefour", "Jumbo", "ChangoMás", "Día"];
const money = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 2 });
const sourceMethodUrl = "https://lacanastaindex.com/metodo.html";

function argentinaToday() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Argentina/Buenos_Aires",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function dateAgeDays(date: string) {
  if (!date) return Number.POSITIVE_INFINITY;
  const source = new Date(date + "T12:00:00Z").getTime();
  const today = new Date(argentinaToday() + "T12:00:00Z").getTime();
  return Math.floor((today - source) / 86_400_000);
}

function formatDate(date: string) {
  if (!date) return "Fecha no informada";
  const parts = date.split("-");
  return parts[2] + "/" + parts[1] + "/" + parts[0];
}

type LivePriceResult = { source: string; ean: string; product: { nombre?: string; marca?: string; cantidad?: number; unidad?: string } | null; region: string; date: string; prices: Array<{ store: string; price: number; regularPrice: number | null; promotion: string | null; change7d: number | null; min90d: number | null }> };
type IntelligentComparatorProps = { initialBasket?: Array<{ name: string; quantity: number; ean?: string }>; country?: string; region?: string };

export default function IntelligentComparator({ initialBasket = [], country = "AR", region = "NACIONAL" }: IntelligentComparatorProps) {
  const [mode, setMode] = useState<SearchMode>("product");
  const [product, setProduct] = useState("");
  const [basket, setBasket] = useState("");
  const [basketQuantities, setBasketQuantities] = useState<Record<number, number>>({});
  const [location, setLocation] = useState("");
  const [dataset, setDataset] = useState<ComparatorDataset | null>(null);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState("");
  const [searched, setSearched] = useState(false);
  const [selectedBasket, setSelectedBasket] = useState<Record<number, string>>({});
  const [fileName, setFileName] = useState("");
  const [liveEan, setLiveEan] = useState("");
  const [liveLoading, setLiveLoading] = useState(false);
  const [liveError, setLiveError] = useState("");
  const [liveResult, setLiveResult] = useState<LivePriceResult | null>(null);
  const [liveBasketResults, setLiveBasketResults] = useState<Array<{ item: { name: string; quantity: number; ean: string }; result: LivePriceResult }>>([]);

  useEffect(() => {
    setBasket(initialBasket.map((item) => item.name).join("\n"));
    setBasketQuantities(Object.fromEntries(initialBasket.map((item, index) => [index, item.quantity])));
    if (initialBasket.length) setMode("basket");
  }, [initialBasket]);

  const candidateMatches = useMemo(() => dataset && searched && product.trim()
    ? searchExactProducts(dataset.products, product, 24) : [], [dataset, searched, product]);
  const productMatches = useMemo(() => candidateMatches.filter((item) => Object.keys(item.prices).length > 1), [candidateMatches]);
  const singleStoreMatches = useMemo(() => candidateMatches.filter((item) => Object.keys(item.prices).length === 1), [candidateMatches]);
  const similarMatches = useMemo(() => dataset && searched && product.trim()
    ? searchSimilarProducts(dataset.rows, product, 8) : [], [dataset, searched, product]);
  const basketLines = useMemo(() => basket.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).slice(0, 30), [basket]);
  const basketMatches = useMemo(() => dataset
    ? basketLines.map((line) => ({ query: line, matches: searchExactProducts(dataset.products, line, 8) }))
    : [], [dataset, basketLines]);
  const basketSelections = basketMatches.map((item, index) => item.matches.find((match) => match.ean === selectedBasket[index]) ?? null);
  const selectedCount = basketSelections.filter(Boolean).length;
  const basketTotals = shopOrder.map((shop) => {
    let total = 0;
    let covered = 0;
    basketSelections.forEach((selection, index) => {
      const row = selection?.prices[shop];
      if (row) {
        total += row.price * (basketQuantities[index] ?? 1);
        covered += 1;
      }
    });
    return { shop, total, covered };
  });
  const ageDays = dataset ? dateAgeDays(dataset.sourceDate) : Number.POSITIVE_INFINITY;

  async function lookupLiveBasket() {
    if (country !== "AR") return;
    const eligible = initialBasket.filter((item) => item.ean && /^\\d{8,14}$/.test(item.ean));
    if (!eligible.length) {
      setLiveError("Agregá el código de barras EAN a los productos de tu lista para compararlos automáticamente.");
      setLiveBasketResults([]);
      return;
    }
    setLiveLoading(true);
    setLiveError("");
    setLiveBasketResults([]);
    try {
      const results = await Promise.all(eligible.map(async (item) => {
        const response = await fetch(`/api/comparator/argentina/sku/${item.ean}?region=${encodeURIComponent(region || "NACIONAL")}`, { cache: "no-store" });
        const data = await response.json();
        if (!response.ok) return null;
        return { item: { name: item.name, quantity: item.quantity, ean: item.ean! }, result: data as LivePriceResult };
      }));
      const available = results.filter((entry): entry is NonNullable<typeof entry> => Boolean(entry));
      setLiveBasketResults(available);
      if (!available.length) setLiveError("No encontramos precios publicados para los códigos de tu lista en esta región.");
    } catch {
      setLiveError("No pudimos consultar todos los precios de la lista. Probá nuevamente.");
    } finally {
      setLiveLoading(false);
    }
  }

  async function lookupLivePrice(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (country !== "AR") return;
    const code = liveEan.trim();
    if (!/^\\d{8,14}$/.test(code)) {
      setLiveError("Ingresá un código de barras EAN válido (8 a 14 dígitos).");
      setLiveResult(null);
      return;
    }
    setLiveLoading(true);
    setLiveError("");
    setLiveResult(null);
    try {
      const response = await fetch(`/api/comparator/argentina/sku/${code}?region=${encodeURIComponent(region || "NACIONAL")}`, { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data?.error || "No se pudo consultar el precio.");
      setLiveResult(data as LivePriceResult);
    } catch (error) {
      setLiveError(error instanceof Error ? error.message : "No se pudo consultar la fuente.");
    } finally {
      setLiveLoading(false);
    }
  }
  const stale = ageDays > 2;

  async function loadFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setLoading(true);
    setNotice("");
    setSearched(false);
    setSelectedBasket({});
    try {
      if (file.size > 25 * 1024 * 1024) throw new Error("El archivo supera el límite de 25 MB.");
      let csvText: string;
      if (file.name.toLowerCase().endsWith(".gz")) {
        if (typeof DecompressionStream === "undefined") {
          throw new Error("Este navegador no puede descomprimir GZ. Probá con un CSV sin comprimir.");
        }
        const stream = file.stream().pipeThrough(new DecompressionStream("gzip"));
        csvText = await new Response(stream).text();
      } else csvText = await file.text();

      if (csvText.length > 50 * 1024 * 1024) throw new Error("El archivo descomprimido supera el límite de 50 MB.");
      const parsed = parseLaCanastaCsv(csvText);
      if (!parsed.products.length) throw new Error("El archivo se leyó, pero no contiene productos con EAN válido para comparar.");
      setDataset(parsed);
      setFileName(file.name);
      setNotice("Archivo procesado en este dispositivo. " + parsed.eligibleRows.toLocaleString("es-AR") + " registros utilizables.");
    } catch (error) {
      setDataset(null);
      setFileName("");
      setNotice(error instanceof Error ? error.message : "No pudimos leer el archivo.");
    } finally {
      setLoading(false);
      event.target.value = "";
    }
  }

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSearched(true);
    setNotice("");
    if (!dataset) {
      setNotice("La búsqueda manual requiere importar un archivo de precios en la sección opcional.");
      return;
    }
    if (mode === "product" && !product.trim()) {
      setNotice("Escribí el nombre o el código de barras del producto.");
      return;
    }
    if (mode === "basket" && basketLines.length === 0) {
      setNotice("Ingresá al menos un producto, uno por línea.");
      return;
    }
    if (mode === "basket" && basket.split(/\r?\n/).filter((line) => line.trim()).length > 30) {
      setSearched(false);
      setNotice("La primera versión permite comparar hasta 30 productos por lista.");
      return;
    }
  }

  return (
    <div className={styles.page}>
      <header className={styles.topbar}>
        <a href="/" className={styles.brand}>FINANCE<span>.</span>TRACK</a>
        <span className={styles.topTag}>COMPRAS INTELIGENTES</span>
      </header>

      <main className={styles.main}>
        <section className={styles.hero}>
          <div className={styles.heroMeta}>
            <span className={styles.eyebrow}>COMPARADOR INTELIGENTE · BETA</span>
            <span className={styles.freeTag}>Disponible en FINANCE FREE</span>
          </div>
          <h1>Compará mejor.<br /><span>Comprá con información.</span></h1>
          <p>Compará el mismo producto entre supermercados por código de barras, revisá alternativas por separado y estimá el subtotal de tu lista según la cobertura real.</p>
        </section>

        <section className={styles.searchCard} aria-labelledby="automatic-title">
          <div className={styles.cardHeading}>
            <div><span className={styles.step}>01 / COMPARACIÓN AUTOMÁTICA</span><h2 id="automatic-title">Consultá precios sin cargar archivos</h2></div>
            <span className={styles.status}>{country === "AR" ? "SEPA · Argentina" : "Fuente pendiente"}</span>
          </div>
          {country === "AR" ? <>
            <p className={styles.importDescription}>Ingresá el código de barras del producto. Consultamos automáticamente precios publicados en SEPA a través de Superprecios Claros, con fecha y región de los datos.</p>
            <form className={styles.liveLookupForm} onSubmit={lookupLivePrice}>
              <label className={styles.field}><span>Código de barras (EAN)</span><input inputMode="numeric" value={liveEan} onChange={(event) => setLiveEan(event.target.value.replace(/\D/g, "").slice(0,14))} placeholder="Ej. 7790139101169" maxLength={14} required /></label>
              <button className={styles.submit} type="submit" disabled={liveLoading}>{liveLoading ? "Consultando precios…" : "Buscar precios"}</button>
            </form>
            <button type="button" className={styles.secondaryLookup} onClick={lookupLiveBasket} disabled={liveLoading || !initialBasket.some((item) => item.ean)}>{liveLoading ? "Comparando lista…" : "Comparar mi lista de compras"}</button>
            {liveError && <p className={styles.warning} role="status">{liveError}</p>}
            {liveBasketResults.length > 0 && <div className={styles.liveBasketResults}>
              <h3>Precios encontrados para tu lista</h3>
              {liveBasketResults.map(({ item, result }) => <article className={styles.liveBasketItem} key={item.ean}><div><strong>{item.name}</strong><span>{item.quantity} × · {item.ean} · Datos {formatDate(result.date)}</span></div><div>{result.prices.map((price) => <span key={price.store}>{price.store}: {money.format(price.price * item.quantity)}</span>)}</div></article>)}
              <p className={styles.privacyNote}>Solo se incluyen los productos con EAN y precio disponible. Los importes parciales no incluyen envío ni productos sin cotización.</p>
            </div>}
            {liveResult && <div className={styles.liveResult}>
              <div className={styles.liveProductHeading}><div><strong>{liveResult.product?.nombre || "Producto " + liveResult.ean}</strong><span>{liveResult.product?.marca || "Marca no informada"} · EAN {liveResult.ean}</span></div><span>{formatDate(liveResult.date)}</span></div>
              <div className={styles.livePriceGrid}>{liveResult.prices.map((price) => <article className={styles.livePriceCard} key={price.store}><span>{price.store}</span><strong>{money.format(price.price)}</strong>{price.promotion && <small>{price.promotion}</small>}{price.change7d !== null && <small>Variación 7 días: {price.change7d.toFixed(1)}%</small>}</article>)}</div>
              <p className={styles.privacyNote}>Fuente: {liveResult.source} · Región: {liveResult.region} · Datos del {formatDate(liveResult.date)}. El precio publicado puede diferir del precio final en sucursal.</p>
            </div>}
          </> : <p className={styles.importDescription}>Todavía no hay una fuente automática verificada para este país. No mostraremos precios de otro mercado como si fueran locales. La selección de productos y la lista siguen disponibles.</p>}
        </section>
        <details className={styles.legacyDetails}>
          <summary>Fuente manual alternativa (opcional)</summary>
        <section className={styles.importCard} aria-labelledby="import-title">
          <div className={styles.cardHeading}>
            <div><span className={styles.step}>01 / DATOS DE PRECIOS</span><h2 id="import-title">Cargá un archivo de precios</h2></div>
            <span className={dataset ? styles.readyStatus : styles.status}>{dataset ? "Archivo procesado" : "Carga manual"}</span>
          </div>
          <p className={styles.importDescription}>Descargá el archivo comprimido de precios de La Canasta y cargalo acá. Se procesa localmente en tu dispositivo: no se sube a FINANCE.TRACK ni se guarda en tu cuenta.</p>
          <div className={styles.uploadRow}>
            <label className={styles.filePicker}>
              <input type="file" accept=".gz,.csv,application/gzip,text/csv" onChange={loadFile} disabled={loading} />
              <span aria-hidden="true">↑</span>{loading ? "Procesando archivo…" : "Seleccionar CSV o GZ"}
            </label>
            <a className={styles.sourceLink} href={sourceMethodUrl} target="_blank" rel="noreferrer">Abrir datos y metodología de La Canasta ↗</a>
          </div>
          {fileName && dataset && <p className={styles.fileName}>Archivo: {fileName}</p>}
          {dataset && (
            <div className={styles.datasetSummary}>
              <div><strong>{dataset.eligibleRows.toLocaleString("es-AR")}</strong><span>registros utilizables</span></div>
              <div><strong>{dataset.products.length.toLocaleString("es-AR")}</strong><span>productos con EAN</span></div>
              <div><strong>{dataset.excludedCoto.toLocaleString("es-AR")}</strong><span>registros Coto excluidos</span></div>
              <div><strong>{formatDate(dataset.sourceDate)}</strong><span>fecha del archivo</span></div>
            </div>
          )}
          {dataset && <p className={stale ? styles.warning : styles.freshNotice}>
            {stale
              ? "Estos precios tienen " + ageDays + " días de antigüedad. Se muestran como referencia histórica, no como cotización actual."
              : "La fecha del archivo está dentro de los últimos dos días. Aun así, son precios online de la fecha indicada, no una garantía del precio en caja."}
          </p>}
          <p className={styles.privacyNote}>Fuente: La Canasta · uso libre declarado por la fuente; atribución a La Canasta. La licencia CC BY 4.0 está explicitada para el archivo histórico. Precios online, principalmente del Gran Buenos Aires.</p>
          {notice && <p className={styles.notice} role="status">{notice}</p>}
        </section>

        <section className={styles.searchCard} aria-labelledby="search-title">
          <div className={styles.cardHeading}>
            <div><span className={styles.step}>02 / NUEVA COMPARACIÓN</span><h2 id="search-title">¿Qué querés comparar?</h2></div>
            <span className={styles.status}>Supermercados</span>
          </div>
          <div className={styles.tabs} role="tablist" aria-label="Tipo de comparación">
            <button type="button" role="tab" aria-selected={mode === "product"} className={mode === "product" ? styles.activeTab : styles.tab} onClick={() => { setMode("product"); setNotice(""); setSearched(false); }}>
              <span aria-hidden="true">⌕</span> Un producto
            </button>
            <button type="button" role="tab" aria-selected={mode === "basket"} className={mode === "basket" ? styles.activeTab : styles.tab} onClick={() => { setMode("basket"); setNotice(""); setSearched(false); }}>
              <span aria-hidden="true">▤</span> Mi lista
            </button>
          </div>
          <form onSubmit={submitSearch}>
            {mode === "product" ? (
              <label className={styles.field}>
                <span>Producto o código de barras (EAN)</span>
                <input value={product} onChange={(event) => { setProduct(event.target.value); setSearched(false); }} placeholder="Ej. leche entera 1 litro" maxLength={120} required />
                <small>La coincidencia exacta entre supermercados se determina por EAN válido, no solo por nombres parecidos.</small>
              </label>
            ) : (
              <label className={styles.field}>
                <span>Productos de tu lista</span>
                <textarea value={basket} onChange={(event) => { setBasket(event.target.value); setBasketQuantities({}); setSelectedBasket({}); setSearched(false); }} placeholder={"Leche entera 1 litro\nArroz 1 kg\nAceite de girasol"} rows={5} maxLength={2500} required />
                <small>{basketLines.length} productos · Uno por línea · Máximo 30. Después elegís el producto exacto para cada uno.</small>
              </label>
            )}
            <label className={styles.field}>
              <span>Tu zona (opcional)</span>
              <input value={location} onChange={(event) => setLocation(event.target.value)} placeholder="Localidad o código postal" maxLength={100} />
              <small>La Canasta no incluye sucursal, localidad ni CP en este archivo. Este dato no filtra los precios todavía.</small>
            </label>
            <div className={styles.sourceNotice}>
              <strong>Fuente activa: La Canasta</strong>
              <span>Carrefour, Jumbo, ChangoMás y Día. Coto se excluye porque su metodología advierte que algunos precios pueden estar desactualizados. Los marketplaces todavía no están habilitados.</span>
            </div>
            <button className={styles.submit} type="submit" disabled={loading}>Comparar precios <span aria-hidden="true">→</span></button>
          </form>
        </section>

        {mode === "product" && searched && dataset && (
          <section className={styles.results} aria-live="polite">
            <div className={styles.sectionHeading}>
              <div><span className={styles.step}>03 / RESULTADOS</span><h2>Coincidencias exactas entre supermercados</h2></div>
              <span className={styles.pending}>{productMatches.length} productos</span>
            </div>
            {productMatches.length ? (
              <div className={styles.resultList}>
                {productMatches.map((item) => {
                  const prices = shopOrder.map((shop) => item.prices[shop]).filter(Boolean);
                  const cheapest = Math.min(...prices.map((row) => row!.price));
                  return (
                    <article className={styles.productCard} key={item.ean}>
                      <div className={styles.productHeading}>
                        <div><h3>{item.name}</h3><p>{item.brand || "Marca no informada"} · EAN {item.ean}</p></div>
                        <span className={styles.exactBadge}>Mismo EAN · {Object.keys(item.prices).length} cadenas</span>
                      </div>
                      <div className={styles.priceGrid}>
                        {shopOrder.map((shop) => {
                          const row = item.prices[shop];
                          return <div className={styles.priceCell} key={shop}>
                            <span>{shop}</span>
                            {row ? <strong className={row.price === cheapest ? styles.cheapest : ""}>{money.format(row.price)}</strong> : <em>Sin dato</em>}
                          </div>;
                        })}
                      </div>
                      {item.ambiguousShops.length > 0 && <p className={styles.warning}>No se muestra un precio para {item.ambiguousShops.join(", ")} porque la fuente tiene más de un registro con ese EAN en ese supermercado.</p>}
                      <p className={styles.productFoot}>Precio publicado {formatDate(dataset.sourceDate)} · Mismo código de barras · Envío no incluido ni informado.</p>
                    </article>
                  );
                })}
              </div>
            ) : <div className={styles.emptyState}><h3>No encontramos coincidencias exactas</h3><p>Probá con el nombre más completo o con el EAN. No vamos a mezclar productos distintos para fabricar una comparación.</p></div>}
            {singleStoreMatches.length > 0 && <>
              <div className={styles.sectionHeadingAlt}><h2>Otras opciones encontradas</h2><span>EAN válido, pero sin comparación entre cadenas</span></div>
              <div className={styles.resultList}>
                {singleStoreMatches.map((item) => {
                  const shop = shopOrder.find((name) => item.prices[name]);
                  const row = shop ? item.prices[shop] : undefined;
                  return <article className={styles.productCard} key={item.ean}>
                    <div className={styles.productHeading}>
                      <div><h3>{item.name}</h3><p>{item.brand || "Marca no informada"} · EAN {item.ean}</p></div>
                      <span className={styles.exactBadge}>Una cadena</span>
                    </div>
                    {row && <div className={styles.priceCell}><span>{shop}</span><strong>{money.format(row.price)}</strong></div>}
                    <p className={styles.productFoot}>No hay otro precio del mismo EAN en la muestra para comparar.</p>
                  </article>;
                })}
              </div>
            </>}
            <div className={styles.sectionHeadingAlt}><h2>Alternativas similares</h2><span>Sin equivalencia confirmada</span></div>
            {similarMatches.length ? <div className={styles.similarList}>
              {similarMatches.map((item) => <article className={styles.similarCard} key={item.shop + "-" + item.skuId}>
                <div><strong>{item.name}</strong><span>{item.brand || "Marca no informada"} · {item.shop}</span></div>
                <strong>{money.format(item.price)}</strong>
                <small>Sin EAN válido: no se compara como producto idéntico.</small>
              </article>)}
            </div> : <p className={styles.noSimilar}>No hay alternativas sin EAN suficientes para esta búsqueda.</p>}
          </section>
        )}

        {mode === "basket" && searched && dataset && (
          <section className={styles.results} aria-live="polite">
            <div className={styles.sectionHeading}>
              <div><span className={styles.step}>03 / MI LISTA</span><h2>Elegí cada producto exacto</h2></div>
              <span className={styles.pending}>{selectedCount}/{basketLines.length} seleccionados</span>
            </div>
            <div className={styles.basketItems}>
              {basketMatches.map((item, index) => <article className={styles.basketItem} key={index + "-" + item.query}>
                <div className={styles.basketItemHeading}><span>{String(index + 1).padStart(2, "0")}</span><strong>{item.query} · Cantidad: {basketQuantities[index] ?? 1}</strong></div>
                {item.matches.length ? <label className={styles.field}>
                  <span>Producto para comparar</span>
                  <select value={selectedBasket[index] ?? ""} onChange={(event) => setSelectedBasket((current) => ({ ...current, [index]: event.target.value }))}>
                    <option value="">Elegir una coincidencia…</option>
                    {item.matches.map((match) => <option key={match.ean} value={match.ean}>{match.name} · {match.brand || "Sin marca"} · {Object.keys(match.prices).length} súper · EAN {match.ean}</option>)}
                  </select>
                </label> : <p className={styles.noSimilar}>No encontramos un producto con EAN válido. Probá precisar marca o presentación.</p>}
              </article>)}
            </div>
            <div className={styles.sectionHeadingAlt}><h2>Subtotal por supermercado</h2><span>Solo artículos seleccionados con precio disponible</span></div>
            <div className={styles.totalGrid}>
              {basketTotals.map((item) => <article className={styles.totalCard} key={item.shop}>
                <span>{item.shop}</span><strong>{item.covered ? money.format(item.total) : "—"}</strong>
                <small>{item.covered}/{selectedCount} artículos cubiertos{item.covered < selectedCount ? " · parcial" : ""}</small>
              </article>)}
            </div>
            <p className={styles.privacyNote}>Los subtotales no incluyen envío, descuentos personales ni artículos sin precio. No se declara un supermercado ganador si la cobertura es distinta.</p>
          </section>
        )}

        {!dataset && <section className={styles.emptyState}>
          <div className={styles.emptyIcon} aria-hidden="true">⌕</div><h3>Cargá un archivo de precios</h3>
          <p>Sin datos no mostramos importes de ejemplo. La búsqueda se habilita después de procesar el CSV o GZ de La Canasta.</p>
        </section>}

        <section className={styles.method} aria-label="Criterios de comparación">
          <div className={styles.methodItem}><span>01</span><strong>Producto idéntico</strong><p>Solo se comparan entre cadenas los códigos EAN/GTIN válidos. Los duplicados ambiguos se excluyen de ese comercio.</p></div>
          <div className={styles.methodItem}><span>02</span><strong>Datos transparentes</strong><p>Mostramos la fecha de origen. No calculamos precio por kilo o litro hasta validar la unidad y presentación.</p></div>
          <div className={styles.methodItem}><span>03</span><strong>Cobertura real</strong><p>Los totales de listas muestran cuántos artículos tienen precio en cada cadena; no completamos faltantes.</p></div>
        </section>

        <section className={styles.sourcesStatus}>
          <div className={styles.sectionHeading}><div><span className={styles.step}>04 / TRANSPARENCIA</span><h2>Fuentes de información</h2></div></div>
          <div className={styles.providerGrid}>
            <article className={styles.provider}><span className={styles.providerType}>SUPERMERCADOS · DATOS ABIERTOS</span><h3>La Canasta</h3>
              <p>Fuente automática disponible para consultas por EAN en Argentina, con fecha de publicación y región. Los archivos manuales quedan como alternativa.</p><span className={styles.providerStatus}>Activa · consulta automática por EAN</span>
            </article>
            <article className={styles.provider}><span className={styles.providerType}>SUPERMERCADOS · FUENTE OFICIAL</span><h3>SEPA · Precios Claros</h3>
              <p>Fuente oficial de origen de los datos argentinos. La integración utiliza una API pública que procesa sus publicaciones diarias.</p><span className={styles.providerStatus}>Origen de datos</span>
            </article>
            <article className={styles.provider}><span className={styles.providerType}>SUPERMERCADOS · PROCESAMIENTO SEPA</span><h3>Cuánto Cuesta</h3>
              <p>Datos agregados derivados de SEPA. No se consideran cotizaciones de sucursal ni una medición independiente.</p><span className={styles.providerStatus}>Solo contraste futuro</span>
            </article>
            <article className={styles.provider}><span className={styles.providerType}>MARKETPLACES</span><h3>Integraciones comerciales</h3>
              <p>Se habilitarán cuando cada proveedor autorice expresamente comparación transversal, almacenamiento y presentación de precios.</p><span className={styles.providerStatus}>No habilitadas</span>
            </article>
          </div>
        </section>
        <p className={styles.disclaimer}>Los precios son referencias publicadas en la fecha indicada y pueden cambiar. Revisá el precio final, disponibilidad y condiciones en el comercio.</p>
        </details>
      </main>
    </div>
  );
}
