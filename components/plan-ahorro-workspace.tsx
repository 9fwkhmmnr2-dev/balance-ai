"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import styles from "./plan-ahorro.module.css";
import { supabase } from "@/lib/supabase";
import PlanAhorroMarket from "./plan-ahorro-market";
import CanastaGuidedTour from "./canasta-guided-tour";

type ShoppingItem = {
  id: number;
  name: string;
  quantity: number;
  unit: string;
  checked: boolean;
  ean?: string;
  referencePrice?: string;
  estimateStatus?: "loading" | "estimated" | "unavailable" | "manual";
  estimateAttempted?: boolean;
  estimateDate?: string | null;
  estimateSource?: string;
  estimateProduct?: string;
  selected?: boolean;
};
type PricedItem = {
  id: number;
  name: string;
  quantity: number;
  unit: string;
  ean?: string;
  store: string;
  unitPrice: number;
  sourceUrl: string;
  lineTotal: number;
};
type BasketSnapshot = {
  id: string;
  name: string;
  createdAt: string;
  currency: string;
  items: PricedItem[];
  total: number;
};
type PriceDraft = { store: string; price: string; sourceUrl: string };
type HouseholdContext = {
  householdSize: number;
  members: Array<{ label: string; ageBand: string }>;
  counts: { "0-5": number; "6-12": number; "13-17": number; "18-64": number; "65+": number };
  memberMode: string;
  avoid: string;
  brands: string;
  stores: string;
  priorities: string[];
  substitutes: string;
  replenishment: string;
};
// Contexto de configuración del hogar recibido desde Plan ahorro para el análisis contextual de VERA.
type Props = {
  initialItems: ShoppingItem[];
  initialBaskets: BasketSnapshot[];
  householdContext: HouseholdContext;
  categories: string[];
  budget: string;
  currency: string;
  frequency: string;
  isPlus: boolean;
  postalCode: string;
  country: string;
  region: string;
  city: string;
};

const suggestions: Record<string, string[]> = {
  Alimentos: ["Leche", "Arroz", "Fideos", "Aceite", "Harina", "Huevos", "Pan", "Yogur", "Queso", "Frutas", "Verduras"],
  Bebidas: ["Agua", "Jugo", "Gaseosa", "Café", "Té"],
  Limpieza: ["Detergente", "Lavandina", "Jabón para ropa", "Suavizante", "Limpiador multiuso", "Esponjas"],
  Higiene: ["Jabón", "Shampoo", "Pasta dental", "Papel higiénico", "Desodorante"],
  Mascotas: ["Alimento para perro", "Alimento para gato", "Piedras sanitarias"],
  Otros: ["Pilas", "Bolsas", "Servilletas"],
};

function parseAmount(value: string): number | null {
  const clean = value.trim().replace(/[^0-9,.-]/g, "");
  if (!clean) return null;
  let normalized = clean;
  if (clean.includes(",") && clean.includes(".")) normalized = clean.replace(/\./g, "").replace(",", ".");
  else if (clean.includes(",")) normalized = clean.replace(",", ".");
  else if (/\.\d{3}$/.test(clean)) normalized = clean.replace(/\./g, "");
  const amount = Number(normalized);
  return Number.isFinite(amount) && amount >= 0 ? amount : null;
}

function money(value: number, currency: string) {
  try {
    return new Intl.NumberFormat("es-AR", { style: "currency", currency, maximumFractionDigits: 2 }).format(value);
  } catch {
    return value.toLocaleString("es-AR", { maximumFractionDigits: 2 }) + " " + currency;
  }
}

function monthlyMultiplier(frequency: string) {
  if (frequency === "Semanal") return 4.33;
  if (frequency === "Quincenal") return 2.17;
  return 1;
}

function sameBasketContents(a: BasketSnapshot, b: BasketSnapshot) {
  const key = (items: PricedItem[]) => items.map((item) => item.name.trim().toLowerCase() + "|" + item.quantity + "|" + item.unit).sort().join(";");
  return a.currency === b.currency && key(a.items) === key(b.items);
}

export default function PlanAhorroWorkspace({ initialItems, initialBaskets, householdContext, categories, budget, currency, frequency, isPlus, postalCode, country, region, city }: Props) {
  const [items, setItems] = useState<ShoppingItem[]>(initialItems);
  const [query, setQuery] = useState("");
  const [newItem, setNewItem] = useState("");
  const [newQuantity, setNewQuantity] = useState("1");
  const [priceDrafts, setPriceDrafts] = useState<Record<number, PriceDraft>>({});
  const [basketName, setBasketName] = useState("Canasta nueva");
  const [baskets, setBaskets] = useState<BasketSnapshot[]>(initialBaskets);
  const [months, setMonths] = useState(1);
  const [basketOpen, setBasketOpen] = useState(false);
  const [error, setError] = useState("");
  const [quantityDrafts, setQuantityDrafts] = useState<Record<number, string>>({});
  const [activeSection, setActiveSection] = useState<"resumen" | "comparador" | "lista" | "vera">("resumen");

  useEffect(() => {
    const handleTourSection = (event: Event) => {
      const section = (event as CustomEvent<{ section?: string }>).detail?.section;
      if (section === "resumen" || section === "comparador" || section === "lista") setActiveSection(section);
    };
    window.addEventListener("finance:canasta-tour-section", handleTourSection);
    return () => window.removeEventListener("finance:canasta-tour-section", handleTourSection);
  }, []);

  useEffect(() => {
    let active = true;
    const save = async () => {
      const {data}=await supabase.auth.getSession(); const token=data.session?.access_token;
      if(!token||!active) return;
      await fetch("/api/plan-ahorro",{method:"PUT",headers:{"Content-Type":"application/json",Authorization:`Bearer ${token}`},body:JSON.stringify({
        household:{...householdContext},preferences:{categories,brands:householdContext.brands,stores:householdContext.stores,priorities:householdContext.priorities,substitutes:householdContext.substitutes,replenishment:householdContext.replenishment},shopping_list:items,
        budget_amount:budget,budget_currency:currency,purchase_frequency:frequency,
        country_code:country,region,city,postal_code:postalCode
      })});
    };
    const timer=window.setTimeout(()=>{void save();},650);
    return ()=>{active=false;window.clearTimeout(timer);};
  }, [items, householdContext, categories, budget, currency, frequency, country, region, city, postalCode]);

  useEffect(() => {
    const pending = items.filter((item) => !item.estimateAttempted && !item.referencePrice);
    if (!pending.length) return;

    if (country !== "AR" || currency !== "ARS") {
      const ids = new Set(pending.map((item) => item.id));
      setItems((current) => current.map((item) => ids.has(item.id)
        ? { ...item, estimateAttempted: true, estimateStatus: "unavailable" }
        : item));
      return;
    }

    const ids = new Set(pending.map((item) => item.id));
    setItems((current) => current.map((item) => ids.has(item.id)
      ? { ...item, estimateAttempted: true, estimateStatus: "loading" }
      : item));

    for (const item of pending) {
      const params = new URLSearchParams({ q: item.name, region: region.trim() || "NACIONAL" });
      void fetch("/api/comparator/argentina/estimate?" + params.toString(), { cache: "no-store" })
        .then(async (response) => {
          const data = await response.json() as {
            found?: boolean;
            price?: number;
            product?: string;
            date?: string | null;
            source?: string;
            ean?: string;
            message?: string;
          };
          if (!response.ok || !data.found || typeof data.price !== "number") {
            setItems((current) => current.map((entry) => entry.id === item.id
              ? { ...entry, estimateStatus: "unavailable" }
              : entry));
            return;
          }
          setItems((current) => current.map((entry) => entry.id === item.id && !entry.referencePrice
            ? {
                ...entry,
                referencePrice: String(data.price),
                ean: data.ean || entry.ean,
                estimateStatus: "estimated",
                estimateDate: data.date,
                estimateSource: data.source || "SEPA",
                estimateProduct: data.product || item.name,
              }
            : entry));
          setPriceDrafts((current) => {
            const currentItem = items.find((entry) => entry.id === item.id);
            if (!currentItem?.selected || current[item.id]?.price) return current;
            return { ...current, [item.id]: { store: "", price: String(data.price), sourceUrl: "" } };
          });
        })
        .catch(() => {
          setItems((current) => current.map((entry) => entry.id === item.id
            ? { ...entry, estimateStatus: "unavailable" }
            : entry));
        });
    }
  }, [items, country, currency, region]);

  const budgetValue = parseAmount(budget);
  const monthlyFactor = monthlyMultiplier(frequency);
  const filteredSuggestions = useMemo(() => {
    const all = categories.flatMap((category) => (suggestions[category] ?? []).map((name) => ({ category, name })));
    const normalized = query.trim().toLocaleLowerCase("es");
    return all.filter((item) => !normalized || item.name.toLocaleLowerCase("es").includes(normalized))
      .filter((item) => !items.some((saved) => saved.name.toLocaleLowerCase("es") === item.name.toLocaleLowerCase("es")))
      .slice(0, 18);
  }, [categories, query, items]);

  const selectedForBasket = items.filter((item) => item.selected);
  const draftTotal = selectedForBasket.reduce((sum, item) => {
    const amount = parseAmount(priceDrafts[item.id]?.price ?? "");
    return sum + (amount ?? 0) * item.quantity;
  }, 0);
  const draftComplete = selectedForBasket.length > 0 && selectedForBasket.every((item) => {
    const draft = priceDrafts[item.id];
    return Boolean(draft?.store.trim()) && parseAmount(draft?.price ?? "") !== null;
  });

  function addItem(name: string, quantity = 1) {
    const trimmed = name.trim();
    if (!trimmed || items.some((item) => item.name.toLocaleLowerCase("es") === trimmed.toLocaleLowerCase("es"))) return;
    setItems((current) => [...current, { id: Date.now() + current.length, name: trimmed, quantity, unit: "unidad", checked: false }]);
    setQuery("");
    setNewItem("");
  }

  function addCustom(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const quantity = Number(newQuantity);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 999) return;
    addItem(newItem, quantity);
    setNewQuantity("1");
  }

  function updateItem(id: number, patch: Partial<ShoppingItem>) {
    setItems((current) => current.map((item) => item.id === id ? { ...item, ...patch } : item));
  }

  function addMarketProduct(product: { name: string; price: number; business: string; sourceUrl?: string; ean?: string }) {
    const existing = items.find((item) => item.name.toLocaleLowerCase("es") === product.name.toLocaleLowerCase("es"));
    const id = existing?.id ?? Date.now() + items.length;
    if (!existing) setItems((current) => [...current, { id, name: product.name, quantity: 1, unit: "unidad", checked: false, selected: true, ean: product.ean, referencePrice: String(product.price), estimateStatus: "estimated", estimateAttempted: true, estimateSource: "Precio automático del mercado" }]);
    else updateItem(id, { selected: true });
    setPriceDrafts((current) => ({ ...current, [id]: { store: product.business, price: String(product.price), sourceUrl: product.sourceUrl ?? "" } }));
    if (existing && product.ean) updateItem(id, { ean: product.ean });
    setActiveSection("lista");
    setBasketOpen(false);
  }

  function toggleBasketSelection(item: ShoppingItem) {
    const next = !item.selected;
    updateItem(item.id, { selected: next });
    if (next && !priceDrafts[item.id]) {
      setPriceDrafts((current) => ({ ...current, [item.id]: { store: "", price: item.referencePrice ?? "", sourceUrl: "" } }));
    }
  }

  async function saveBasket() {
    if (!draftComplete) { setError("Completá el comercio y el precio de cada producto seleccionado."); return; }
    if (!isPlus && baskets.length >= 2) { setError("El plan Free permite guardar hasta 2 canastas. Eliminá una para crear otra."); return; }
    const snapshotItems: PricedItem[] = selectedForBasket.map((item) => {
      const draft = priceDrafts[item.id], unitPrice = parseAmount(draft.price) ?? 0;
      return { id:item.id,name:item.name,quantity:item.quantity,unit:item.unit,ean:item.ean,store:draft.store.trim(),unitPrice,sourceUrl:draft.sourceUrl.trim(),lineTotal:unitPrice*item.quantity };
    });
    const {data:session}=await supabase.auth.getSession(); const token=session.session?.access_token;
    if(!token){setError("Tu sesión venció. Volvé a iniciar sesión.");return;}
    const response=await fetch("/api/plan-ahorro/baskets",{method:"POST",headers:{"Content-Type":"application/json",Authorization:`Bearer ${token}`},body:JSON.stringify({name:basketName.trim()||"Canasta "+(baskets.length+1),currency,items:snapshotItems})});
    const result=await response.json() as {success?:boolean;error?:string;basket?:{id:string;name:string;currency:string;items:PricedItem[];total:number;captured_at:string;created_at:string}};
    if(!response.ok||!result.success||!result.basket){setError(result.error||"No pude guardar la canasta.");return;}
    const saved=result.basket;
    setBaskets((current)=>[{id:saved.id,name:saved.name,createdAt:saved.captured_at||saved.created_at,currency:saved.currency,items:saved.items,total:Number(saved.total)},...current]);
    setItems((current)=>current.map((item)=>({...item,selected:false})));
    setBasketName("Canasta nueva");setBasketOpen(false);setError("");
  }

  function openVeraWithSavingsContext() {
    const context = {
      version: 1,
      source: "Plan ahorro",
      capturedAt: new Date().toISOString(),
      household: householdContext,
      shoppingPlan: { categories, budget, currency, frequency, country, region, postalCode },
      items: items.map(({ id, name, quantity, unit, checked, ean, referencePrice, estimateStatus, estimateDate, estimateSource, estimateProduct }) => ({
        id, name, quantity, unit, checked, ean,
        referencePrice: referencePrice || null,
        estimateStatus: estimateStatus || "not_available",
        estimateDate: estimateDate || null,
        estimateSource: estimateSource || null,
        estimateProduct: estimateProduct || null,
      })),
      baskets: baskets.map((basket) => ({
        name: basket.name,
        createdAt: basket.createdAt,
        currency: basket.currency,
        total: basket.total,
        items: basket.items,
      })),
      projection: {
        months,
        latestBasketTotal: activeBasket?.total ?? null,
        budgetPerPurchase: budgetValue,
        frequency,
        projectedDifference,
        note: "La proyección es potencial y depende de que presupuesto y gasto se mantengan similares.",
      },
    };
    try {
      sessionStorage.setItem("finance-track:vera:initial-context", JSON.stringify(context));
      window.location.assign("/vera");
    } catch {
      setError("No pude preparar el contexto temporal. Revisá el almacenamiento de esta pestaña e intentá nuevamente.");
    }
  }

  const comparableBaskets = baskets.length > 1 && baskets.every((basket) => sameBasketContents(baskets[0], basket));
  const recommendedBasket = comparableBaskets ? [...baskets].sort((a, b) => a.total - b.total)[0] : null;
  const activeBasket = baskets[0] ?? null;
  const perPurchaseDifference = activeBasket && budgetValue !== null ? budgetValue - activeBasket.total : null;
  const monthlyDifference = perPurchaseDifference === null ? null : perPurchaseDifference * monthlyFactor;
  const projectedDifference = monthlyDifference === null ? null : monthlyDifference * months;

  const pricedListItems = items.map((item) => ({
    item,
    unitPrice: parseAmount(item.referencePrice ?? "") ?? parseAmount(priceDrafts[item.id]?.price ?? ""),
  }));
  const listEstimatedTotal = pricedListItems.reduce((sum, entry) => sum + (entry.unitPrice ?? 0) * entry.item.quantity, 0);
  const unpricedItems = pricedListItems.filter((entry) => entry.unitPrice === null).length;
  const listDifference = budgetValue === null ? null : budgetValue - listEstimatedTotal;
  const budgetProgress = budgetValue !== null && budgetValue > 0 ? Math.min(100, (listEstimatedTotal / budgetValue) * 100) : 0;
  const potentialSavings = comparableBaskets
    ? Math.max(...baskets.map((basket) => basket.total)) - Math.min(...baskets.map((basket) => basket.total))
    : null;

  return (
    <>
      <CanastaGuidedTour />
      <nav className={styles.sectionNav} aria-label="Secciones de Canasta">
        {([["resumen","Resumen"],["comparador","Comparador"],["lista",`Mi lista (${items.length})`],["vera","VERA GOLD"]] as const).filter(([key]) => key !== "vera" || isPlus).map(([key,label]) => <button key={key} type="button" data-tour-target={key === "comparador" ? "canasta-comparator-tab" : key === "lista" ? "canasta-list-tab" : undefined} className={activeSection === key ? styles.sectionTabActive : styles.sectionTab} onClick={() => setActiveSection(key)} aria-current={activeSection === key ? "page" : undefined}>{label}</button>)}
      </nav>
      {!isPlus && <section className={styles.panel} style={{ marginBottom: 14, borderColor: "rgba(200,169,107,.32)", background: "linear-gradient(135deg,rgba(200,169,107,.09),rgba(17,17,21,.96))" }}>
        <div className={styles.panelHeading}><div><p className={styles.eyebrow}>FINTRACK PLUS</p><h2>Más espacio para planificar tus compras</h2></div></div>
        <p className={styles.helper}>Con Free podés guardar hasta 2 canastas. Plus amplía el guardado sin límite y suma análisis avanzado con VERA.</p>
        <a href="/finance-plus" className={styles.primaryButton} style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", textDecoration: "none" }}>Comparar planes</a>
      </section>}
      {activeSection === "comparador" && <PlanAhorroMarket categories={categories} currency={currency} postalCode={postalCode} country={country} region={region} onAddToBasket={addMarketProduct} />}
      {activeSection === "vera" && isPlus && <section className={styles.panel}>
        <div className={styles.panelHeading}><div><p className={styles.eyebrow}>VERA GOLD · MODO AHORRO</p><h2>Analizá este plan con VERA</h2></div><span className={styles.counter}>GOLD</span></div>
        <p className={styles.helper}>Se enviará a VERA una copia temporal de la configuración del hogar, presupuesto, lista, referencias de precios y canastas de esta sesión. VERA podrá analizarla y preparar recomendaciones; no se modificará nada automáticamente.</p>
        <button className={styles.agentButton} type="button" onClick={openVeraWithSavingsContext}>Analizar con VERA GOLD</button>
      </section>}
      {activeSection === "lista" && <section className={styles.panel}>
        <div className={styles.panelHeading}>
          <div><p className={styles.eyebrow}>PRODUCTOS</p><h2>Buscá y agregá a tu lista</h2></div>
          <span className={styles.counter}>{items.length} productos</span>
        </div>
        <div className={styles.productSearch}>
          <span aria-hidden="true">⌕</span>
          <input aria-label="Buscar productos" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar leche, arroz, detergente…" />
          {query && <button type="button" onClick={() => setQuery("")} aria-label="Limpiar búsqueda">×</button>}
        </div>
        {query.trim() && <div className={styles.searchResults}>
          {filteredSuggestions.map((item) => <button type="button" key={item.category + item.name} onClick={() => addItem(item.name)}><span>{item.name}</span><small>{item.category}</small><b>+</b></button>)}
          {query.trim() && !filteredSuggestions.length && <p>No hay sugerencias. Podés agregar el producto manualmente.</p>}
        </div>}
        <form className={styles.addRow} onSubmit={addCustom}>
          <input value={newItem} onChange={(event) => setNewItem(event.target.value)} placeholder="Agregar otro producto" maxLength={100} required />
          <input aria-label="Cantidad inicial" type="number" min="1" max="999" value={newQuantity} onChange={(event) => setNewQuantity(event.target.value)} />
          <button className={styles.secondaryButton} type="submit">Agregar</button>
        </form>
      </section>}

      {activeSection === "lista" && <section className={styles.panel} data-tour-target="canasta-list-content">
        <div className={styles.panelHeading}>
          <div><p className={styles.eyebrow}>LISTA DE COMPRAS</p><h2>Lo que necesitás comprar</h2></div>
          <span className={styles.counter}>{items.filter((item) => item.checked).length}/{items.length} comprados</span>
        </div>
        {items.length ? <ul className={styles.shoppingList}>
          {items.map((item) => <li key={item.id} className={item.checked ? styles.checkedItem : ""}>
            <div className={styles.shoppingRowMain}>
              <button type="button" className={item.checked ? styles.checkToggleActive : styles.checkToggle} aria-pressed={Boolean(item.checked)} aria-label={(item.checked ? "Desmarcar " : "Marcar ") + item.name} onClick={() => updateItem(item.id, { checked: !item.checked })}>{item.checked ? "✓" : ""}</button>
              <input aria-label={"Producto " + item.name} value={item.name} onChange={(event) => updateItem(item.id, { name: event.target.value })} />
            </div>
            <div className={styles.shoppingItemControls}>
              <input aria-label={"Cantidad de " + item.name} type="number" min="1" max="999" value={quantityDrafts[item.id] ?? String(item.quantity)} onChange={(event) => setQuantityDrafts((current) => ({ ...current, [item.id]: event.target.value }))} onBlur={() => { const value = Number(quantityDrafts[item.id]); if (Number.isInteger(value) && value >= 1 && value <= 999) updateItem(item.id, { quantity: value }); setQuantityDrafts((current) => { const next = { ...current }; delete next[item.id]; return next; }); }} />
              <select aria-label={"Unidad de " + item.name} value={item.unit} onChange={(event) => updateItem(item.id, { unit: event.target.value })}><option>unidad</option><option>kg</option><option>g</option><option>litro</option><option>ml</option><option>paquete</option><option>docena</option></select>
              <button type="button" className={item.selected ? styles.selectedButton : styles.textButton} onClick={() => toggleBasketSelection(item)}>{item.selected ? "En canasta ✓" : "Sumar a canasta"}</button>
              <input aria-label={"Precio estimado o de referencia de " + item.name} inputMode="decimal" placeholder="Precio estimado" value={item.referencePrice ?? ""} onChange={(event) => { const value = event.target.value; updateItem(item.id, { referencePrice: value, estimateStatus: "manual", estimateAttempted: true }); if (item.selected) setPriceDrafts((current) => ({ ...current, [item.id]: { ...(current[item.id] ?? { store: "", price: "", sourceUrl: "" }), price: value } })); }} />
              <small className={styles.priceReferenceStatus}>{item.estimateStatus === "loading" ? "Buscando referencia SEPA…" : item.estimateStatus === "estimated" ? (item.estimateProduct ? "Referencia: " + item.estimateProduct : "Estimación SEPA") + (item.estimateDate ? " · " + item.estimateDate : "") : item.estimateStatus === "unavailable" ? "Sin precio automático; podés ingresarlo." : item.estimateStatus === "manual" ? "Precio editable" : "Precio por unidad"}</small>
              <button type="button" className={styles.textButton} onClick={() => setItems((current) => current.filter((entry) => entry.id !== item.id))}>Quitar</button>
            </div>
          </li>)}
        </ul> : <div className={styles.empty}>Buscá un producto arriba para empezar tu lista.</div>}
        {selectedForBasket.length > 0 && <button type="button" className={styles.primaryButton} onClick={() => setBasketOpen(true)}>Preparar canasta · {selectedForBasket.length} productos</button>}
      </section>}

      {activeSection === "lista" && basketOpen && <section className={styles.panel}>
        <div className={styles.panelHeading}><div><p className={styles.eyebrow}>SIMULADOR</p><h2>Completá los precios</h2></div><button type="button" className={styles.textButton} onClick={() => setBasketOpen(false)}>Cerrar</button></div>
        <label className={styles.basketNameField}>Nombre de la canasta<input value={basketName} onChange={(event) => setBasketName(event.target.value)} maxLength={60} /></label>
        <p className={styles.helper}>Cargá el comercio y el precio que encontraste para cada producto. Se guardará una copia fija de esos importes.</p>
        <div className={styles.priceEntryList}>
          {selectedForBasket.map((item) => <article key={item.id}>
            <div><strong>{item.name}</strong><small>{item.quantity} {item.unit}</small></div>
            <input aria-label={"Comercio de " + item.name} placeholder="Comercio o marketplace" value={priceDrafts[item.id]?.store ?? ""} onChange={(event) => setPriceDrafts((current) => ({ ...current, [item.id]: { ...(current[item.id] ?? { store: "", price: "", sourceUrl: "" }), store: event.target.value } }))} />
            <input aria-label={"Precio unitario de " + item.name} inputMode="decimal" placeholder="Precio unitario" value={priceDrafts[item.id]?.price ?? ""} onChange={(event) => setPriceDrafts((current) => ({ ...current, [item.id]: { ...(current[item.id] ?? { store: "", price: "", sourceUrl: "" }), price: event.target.value } }))} />
            <input aria-label={"Enlace del precio de " + item.name} type="url" placeholder="Enlace (opcional)" value={priceDrafts[item.id]?.sourceUrl ?? ""} onChange={(event) => setPriceDrafts((current) => ({ ...current, [item.id]: { ...(current[item.id] ?? { store: "", price: "", sourceUrl: "" }), sourceUrl: event.target.value } }))} />
          </article>)}
        </div>
        <div className={styles.basketDraftTotal}><span>Total de esta canasta</span><strong>{money(draftTotal, currency)}</strong></div>
        {error && <p className={styles.errorMessage} role="alert">{error}</p>}
        <button type="button" className={styles.primaryButton} onClick={saveBasket} disabled={!draftComplete || (!isPlus && baskets.length >= 2)}>Guardar canasta</button>
        {!isPlus && <div className={styles.helper}>Free: {baskets.length}/2 canastas guardadas. <a href="/finance-plus" style={{ color: "#e4cf9e", fontWeight: 750, textDecoration: "underline", textUnderlineOffset: 3 }}>Conocé Plus para guardar sin límite.</a></div>}
      </section>}

      {activeSection === "resumen" && <section className={`${styles.panel} ${styles.summaryPanel}`} data-tour-target="canasta-summary">
        <div className={styles.panelHeading}>
          <div><p className={styles.eyebrow}>CONTROL DE COMPRA</p><h2>Tu compra, bajo control</h2></div>
          <span className={styles.counter}>{items.length} productos</span>
        </div>
        <div className={styles.budgetHero}>
          <small>{listDifference === null ? "Presupuesto pendiente" : listDifference >= 0 ? "Te queda disponible" : "Superás el presupuesto por"}</small>
          <strong className={listDifference !== null && listDifference < 0 ? styles.negativeAmount : styles.positiveAmount}>
            {listDifference === null ? "Definí tu presupuesto" : money(Math.abs(listDifference), currency)}
          </strong>
          <div className={styles.budgetProgressTrack} role="progressbar" aria-label="Presupuesto utilizado" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(budgetProgress)}>
            <span style={{ width: `${budgetProgress}%` }} />
          </div>
          <small className={styles.budgetProgressLabel}>
            {money(listEstimatedTotal, currency)} estimados de {budgetValue !== null ? money(budgetValue, currency) : "presupuesto sin definir"}
          </small>
        </div>
        <div className={styles.summaryMetrics}>
          <div><small>Total estimado de la lista</small><strong>{money(listEstimatedTotal, currency)}</strong>{unpricedItems > 0 && <span>{unpricedItems} {unpricedItems === 1 ? "producto sin precio" : "productos sin precio"}</span>}</div>
          <div><small>Productos pendientes</small><strong>{items.filter((item) => !item.checked).length}</strong><span>de {items.length} en la lista</span></div>
        </div>
        <div className={styles.summarySavings}>
          <span>Ahorro potencial</span>
          <strong>{potentialSavings !== null ? money(potentialSavings, currency) : "Aún sin comparar"}</strong>
          <small>{potentialSavings !== null ? "Diferencia entre canastas con los mismos productos y cantidades." : "Compará dos canastas iguales para calcular una diferencia real."}</small>
        </div>
        <button type="button" className={styles.primaryButton} onClick={() => setActiveSection("lista")}>Ver mi lista</button>
      </section>}
      {activeSection === "lista" && baskets.length > 0 && <section className={styles.panel}>
        <div className={styles.panelHeading}><div><p className={styles.eyebrow}>CANASTAS GUARDADAS</p><h2>Compará tus simulaciones</h2></div><span className={styles.counter}>{baskets.length} {isPlus ? "guardadas" : "de 2"}</span></div>
        {recommendedBasket && <div className={styles.recommendation}><strong>Menor total entre canastas comparables</strong><span>{recommendedBasket.name} · {money(recommendedBasket.total, currency)}</span><small>Los productos y cantidades coinciden en todas las canastas comparadas.</small></div>}
        <div className={styles.savedBaskets}>
          {baskets.map((basket) => <article key={basket.id}>
            <div className={styles.savedBasketHeading}><div><strong>{basket.name}</strong><small>{new Date(basket.createdAt).toLocaleString("es-AR", { dateStyle: "medium", timeStyle: "short" })}</small></div><strong>{money(basket.total, basket.currency)}</strong></div>
            <ul>{basket.items.map((item) => <li key={item.id}><span>{item.name} · {item.quantity} {item.unit} · {item.store}</span><strong>{money(item.lineTotal, basket.currency)}</strong></li>)}</ul>
            <button type="button" className={styles.textButton} onClick={async () => { const {data}=await supabase.auth.getSession(); const token=data.session?.access_token; if(!token){setError("Tu sesión venció.");return;} const response=await fetch("/api/plan-ahorro/baskets?id="+encodeURIComponent(basket.id),{method:"DELETE",headers:{Authorization:`Bearer ${token}`}}); if(response.ok)setBaskets((current)=>current.filter((entry)=>entry.id!==basket.id)); else setError("No pude eliminar la canasta."); }}>Eliminar canasta</button>
          </article>)}
        </div>
        {activeBasket && budgetValue !== null && <div className={styles.savingsPanel}>
          <div className={styles.savingsMetrics}>
            <div><small>Presupuesto por compra</small><strong>{money(budgetValue, currency)}</strong></div>
            <div><small>Gasto de la canasta más reciente</small><strong>{money(activeBasket.total, currency)}</strong></div>
            <div><small>{perPurchaseDifference !== null && perPurchaseDifference >= 0 ? "Disponible por compra" : "Exceso sobre presupuesto"}</small><strong className={perPurchaseDifference !== null && perPurchaseDifference >= 0 ? styles.positiveAmount : styles.negativeAmount}>{money(Math.abs(perPurchaseDifference ?? 0), currency)}</strong></div>
          </div>
          <label className={styles.monthProjection}>Proyectar durante <strong>{months} {months === 1 ? "mes" : "meses"}</strong><input type="range" min="1" max="12" step="1" value={months} onChange={(event) => setMonths(Number(event.target.value))} /></label>
          <div className={styles.projectionResult}><small>Resultado acumulado estimado</small><strong className={projectedDifference !== null && projectedDifference >= 0 ? styles.positiveAmount : styles.negativeAmount}>{money(Math.abs(projectedDifference ?? 0), currency)}</strong><small>{projectedDifference !== null && projectedDifference >= 0 ? "Diferencia potencial frente al presupuesto" : "Exceso proyectado frente al presupuesto"}</small></div>
          <p className={styles.helper}>Proyección aproximada según frecuencia {frequency.toLowerCase()}; supone que el presupuesto y el gasto se mantienen similares cada período.</p>
        </div>}
      </section>}
      <button type="button" className={styles.listDock} onClick={() => setActiveSection("lista")}><span>Mi lista · {items.length} productos</span><strong>{items.filter((item)=>item.checked).length}/{items.length} comprados</strong></button>
    </>
  );
}
