"use client";

import { useMemo, useState, type FormEvent } from "react";
import styles from "./plan-ahorro.module.css";

type MarketProduct = {
  id: string;
  name: string;
  category: string;
  business: string;
  postalCode: string;
  price: number;
  currency: string;
  updatedAt: string;
  source: "manual" | "automatic";
  sourceUrl?: string;
};

type Props = {
  categories: string[];
  currency: string;
  postalCode: string;
  onAddToBasket: (product: { name: string; price: number; business: string; sourceUrl?: string }) => void;
};

const seedProducts: MarketProduct[] = [];

function formatMoney(value: number, currency: string) {
  try {
    return new Intl.NumberFormat("es-AR", { style: "currency", currency, maximumFractionDigits: 2 }).format(value);
  } catch {
    return value.toLocaleString("es-AR") + " " + currency;
  }
}

export default function PlanAhorroMarket({ categories, currency, postalCode, onAddToBasket }: Props) {
  const [products, setProducts] = useState<MarketProduct[]>(seedProducts);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("Todas");
  const [draft, setDraft] = useState({ name: "", category: categories[0] ?? "Alimentos", business: "", postalCode, price: "", sourceUrl: "" });
  const [showPublish, setShowPublish] = useState(false);
  const [notice, setNotice] = useState("");

  const visibleProducts = useMemo(() => products.filter((product) => {
    const matchesSearch = !search.trim() || (product.name + " " + product.business).toLocaleLowerCase("es").includes(search.trim().toLocaleLowerCase("es"));
    const matchesCategory = category === "Todas" || product.category === category;
    const matchesPostal = !postalCode.trim() || !product.postalCode.trim() || product.postalCode.trim().toLowerCase() === postalCode.trim().toLowerCase();
    return matchesSearch && matchesCategory && matchesPostal;
  }).sort((a, b) => a.price - b.price), [products, search, category, postalCode]);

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
      <p className={styles.helper}>Compará publicaciones por producto, comercio y código postal. Los precios manuales se identifican como publicaciones de usuarios.</p>
      <div className={styles.marketSearchRow}>
        <input aria-label="Buscar en el mercado" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar producto o negocio…" />
        <select aria-label="Filtrar por categoría" value={category} onChange={(event) => setCategory(event.target.value)}>
          <option>Todas</option>
          {categories.map((entry) => <option key={entry}>{entry}</option>)}
        </select>
      </div>
      {postalCode && <p className={styles.marketLocation}>Código postal de búsqueda: <strong>{postalCode}</strong></p>}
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
      {notice && <p className={styles.marketNotice} role="status">{notice}</p>}
      {visibleProducts.length ? <div className={styles.marketProductGrid}>
        {visibleProducts.map((product) => <article className={styles.marketProductCard} key={product.id}>
          <div className={styles.marketProductMeta}><span>{product.category}</span><span>{product.source === "automatic" ? "Fuente automática" : "Carga manual"}</span></div>
          <h3>{product.name}</h3>
          <strong className={styles.marketPrice}>{formatMoney(product.price, product.currency)}</strong>
          <p>{product.business}</p>
          <small>CP {product.postalCode} · Actualizado {new Date(product.updatedAt).toLocaleDateString("es-AR")}</small>
          {product.sourceUrl && <a href={product.sourceUrl} target="_blank" rel="noreferrer">Ver publicación original</a>}
          <button type="button" className={styles.primaryButton} onClick={() => onAddToBasket({ name: product.name, price: product.price, business: product.business, sourceUrl: product.sourceUrl })}>Agregar a canasta</button>
        </article>)}
      </div> : <div className={styles.empty}>Todavía no hay precios publicados para esta búsqueda y código postal. Podés publicar uno manualmente.</div>}
      <div className={styles.marketIntegrationNote}>Fuentes automáticas: se mostrarán cuando exista una integración disponible y verificable para el país y la zona seleccionados. No se generan precios estimados.</div>
    </section>
  );
}
