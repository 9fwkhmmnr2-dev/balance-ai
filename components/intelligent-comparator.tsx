"use client";

import { FormEvent, useState } from "react";
import styles from "./intelligent-comparator.module.css";

type SearchMode = "product" | "basket";

export default function IntelligentComparator() {
  const [mode, setMode] = useState<SearchMode>("product");
  const [product, setProduct] = useState("");
  const [basket, setBasket] = useState("");
  const [location, setLocation] = useState("");
  const [sources, setSources] = useState({ supermarkets: true, marketplaces: true });
  const [notice, setNotice] = useState("");

  const itemCount = basket.split("\n").map((item) => item.trim()).filter(Boolean).length;

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const hasQuery = mode === "product" ? product.trim().length > 0 : itemCount > 0;
    if (!hasQuery || !location.trim() || (!sources.supermarkets && !sources.marketplaces)) {
      setNotice("Completá la búsqueda, la zona y al menos una fuente.");
      return;
    }
    setNotice("La sección está en diseño. Todavía no consultamos precios ni comercios: primero debemos validar la actualización y el acceso a las fuentes.");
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
            <span className={styles.eyebrow}>COMPARADOR INTELIGENTE</span>
            <span className={styles.freeTag}>Disponible en FINANCE FREE</span>
          </div>
          <h1>Compará mejor.<br /><span>Comprá con información.</span></h1>
          <p>Encontrá precios de supermercados y marketplaces, compará productos equivalentes y entendé cuánto cuesta realmente tu compra.</p>
        </section>

        <section className={styles.searchCard} aria-labelledby="search-title">
          <div className={styles.cardHeading}>
            <div>
              <span className={styles.step}>01 / NUEVA COMPARACIÓN</span>
              <h2 id="search-title">¿Qué querés comparar?</h2>
            </div>
            <span className={styles.status}>Diseño en preparación</span>
          </div>

          <div className={styles.tabs} role="tablist" aria-label="Tipo de comparación">
            <button type="button" role="tab" aria-selected={mode === "product"} className={mode === "product" ? styles.activeTab : styles.tab} onClick={() => { setMode("product"); setNotice(""); }}>
              <span aria-hidden="true">⌕</span> Un producto
            </button>
            <button type="button" role="tab" aria-selected={mode === "basket"} className={mode === "basket" ? styles.activeTab : styles.tab} onClick={() => { setMode("basket"); setNotice(""); }}>
              <span aria-hidden="true">▤</span> Mi lista
            </button>
          </div>

          <form onSubmit={submitSearch}>
            {mode === "product" ? (
              <label className={styles.field}>
                <span>Producto</span>
                <input value={product} onChange={(event) => setProduct(event.target.value)} placeholder="Ej. aceite de girasol 900 ml" maxLength={120} required />
                <small>También podremos identificarlo mediante su código de barras (EAN).</small>
              </label>
            ) : (
              <label className={styles.field}>
                <span>Productos de tu lista</span>
                <textarea value={basket} onChange={(event) => setBasket(event.target.value)} placeholder={"Leche entera 1 litro\nArroz 1 kg\nAceite 900 ml"} rows={4} maxLength={2500} required />
                <small>{itemCount} {itemCount === 1 ? "producto ingresado" : "productos ingresados"} · Un producto por línea.</small>
              </label>
            )}

            <label className={styles.field}>
              <span>Tu zona</span>
              <input value={location} onChange={(event) => setLocation(event.target.value)} placeholder="Localidad o código postal" maxLength={100} required />
              <small>La ubicación se ingresa manualmente. No usamos GPS.</small>
            </label>

            <fieldset className={styles.sources}>
              <legend>¿Dónde querés comparar?</legend>
              <label className={styles.sourceOption}>
                <input type="checkbox" checked={sources.supermarkets} onChange={(event) => setSources((current) => ({ ...current, supermarkets: event.target.checked }))} />
                <span className={styles.sourceIcon} aria-hidden="true">▦</span>
                <span><strong>Supermercados</strong><small>Precios por comercio y sucursal.</small></span>
              </label>
              <label className={styles.sourceOption}>
                <input type="checkbox" checked={sources.marketplaces} onChange={(event) => setSources((current) => ({ ...current, marketplaces: event.target.checked }))} />
                <span className={styles.sourceIcon} aria-hidden="true">◇</span>
                <span><strong>Marketplaces</strong><small>Publicaciones online con condiciones claras.</small></span>
              </label>
            </fieldset>

            <button className={styles.submit} type="submit">Preparar comparación <span aria-hidden="true">→</span></button>
            {notice && <p className={styles.notice} role="status">{notice}</p>}
          </form>
        </section>

        <section className={styles.results} aria-labelledby="results-title">
          <div className={styles.sectionHeading}>
            <div><span className={styles.step}>02 / RESULTADOS</span><h2 id="results-title">Una comparación que podés entender</h2></div>
            <span className={styles.pending}>Fuentes en validación</span>
          </div>

          <div className={styles.emptyState}>
            <div className={styles.emptyIcon} aria-hidden="true">⌕</div>
            <h3>Tus resultados van a aparecer acá</h3>
            <p>Estamos validando las fuentes y la actualización de los precios. No mostraremos importes hasta poder indicar de dónde vienen y cuándo fueron publicados.</p>
          </div>

          <div className={styles.resultGroups}>
            <article className={styles.resultGroup}>
              <div><span className={styles.groupMark}>01</span><h3>Coincidencias exactas</h3></div>
              <p>Mismo código de barras o producto, marca, variante y presentación equivalentes.</p>
            </article>
            <article className={styles.resultGroup}>
              <div><span className={styles.groupMark}>02</span><h3>Alternativas similares</h3></div>
              <p>Otras marcas o presentaciones, siempre separadas y con sus diferencias explicadas.</p>
            </article>
          </div>
        </section>

        <section className={styles.method} aria-label="Criterios de comparación">
          <div className={styles.methodItem}><span>01</span><strong>Precio por unidad</strong><p>Normalizamos kg, litros y unidades para comparar presentaciones distintas.</p></div>
          <div className={styles.methodItem}><span>02</span><strong>Costo total</strong><p>Mostramos envío y promociones solo cuando la fuente informa sus condiciones.</p></div>
          <div className={styles.methodItem}><span>03</span><strong>Fuente y fecha</strong><p>Cada resultado tendrá procedencia y antigüedad visibles.</p></div>
        </section>

        <section className={styles.sourcesStatus}>
          <div className={styles.sectionHeading}>
            <div><span className={styles.step}>03 / TRANSPARENCIA</span><h2>Fuentes de información</h2></div>
          </div>
          <div className={styles.providerGrid}>
            <article className={styles.provider}>
              <span className={styles.providerType}>SUPERMERCADOS · DATOS PROPIOS</span>
              <h3>La Canasta</h3>
              <p>Muestra CSV real revisada (28/11/2026): 24.030 registros de cinco cadenas. Se recupera el EAN de Coto desde sus metadatos internos; la cobertura por localidad y la semántica de unidades siguen sin validarse.</p>
              <span className={styles.providerStatus}>Muestra validada · importador local implementado</span>
            </article>
            <article className={styles.provider}>
              <span className={styles.providerType}>SUPERMERCADOS · FUENTE OFICIAL</span>
              <h3>SEPA · Precios Claros</h3>
              <p>Fuente oficial informada por comercios. El catálogo consultado muestra recursos antiguos y la descarga probada devolvió 403; no hay conector operativo.</p>
              <span className={styles.providerStatus}>Acceso y actualización pendientes</span>
            </article>
            <article className={styles.provider}>
              <span className={styles.providerType}>SUPERMERCADOS · PROCESAMIENTO SEPA</span>
              <h3>Cuánto Cuesta</h3>
              <p>Publica JSON y CSV abiertos con agregados por ciudad, cadena y producto. Sus datos derivan de SEPA; la última corrida visible es del 15/11/2026.</p>
              <span className={styles.providerStatus}>Candidata para contraste · datos atrasados</span>
            </article>
            <article className={styles.provider}>
              <span className={styles.providerType}>SUPERMERCADOS · PROCESAMIENTO SEPA</span>
              <h3>Superprecios Claros</h3>
              <p>Proyecto independiente que procesa SEPA. Debemos comprobar disponibilidad, última actualización, licencia y trazabilidad antes de usarlo.</p>
              <span className={styles.providerStatus}>Auditoría pendiente · derivada de SEPA</span>
            </article>
            <article className={styles.provider}>
              <span className={styles.providerType}>SUPERMERCADOS · PROCESAMIENTO SEPA</span>
              <h3>Ofertómetro</h3>
              <p>Fuente secundaria basada en SEPA. No se contará como medición independiente y requiere verificar actualización, metodología y permisos.</p>
              <span className={styles.providerStatus}>Auditoría pendiente · derivada de SEPA</span>
            </article>
            <article className={styles.provider}>
              <span className={styles.providerType}>MARKETPLACE</span>
              <h3>Mercado Libre</h3>
              <p>Dispone de APIs oficiales, pero todavía debemos revisar si sus condiciones autorizan expresamente un comparador comercial transversal.</p>
              <span className={styles.providerStatus}>No habilitada · revisión de permisos</span>
            </article>
            <article className={styles.provider}>
              <span className={styles.providerType}>SUPERMERCADOS Y MARKETPLACES</span>
              <h3>Catálogos y feeds oficiales</h3>
              <p>Buscaremos feeds o APIs publicados por cada comercio con permiso expreso para consultar, comparar y mostrar precios.</p>
              <span className={styles.providerStatus}>Búsqueda de proveedores abierta</span>
            </article>
          </div>
        </section>

        <p className={styles.disclaimer}>FINANCE.TRACK no garantiza el precio final de un comercio. Antes de comprar, revisá la publicación, la disponibilidad, el envío y las condiciones de cada oferta.</p>
      </main>
    </div>
  );
}
