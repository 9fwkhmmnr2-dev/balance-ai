"use client";

import { useEffect, useState, type FormEvent } from "react";
import CurrencyPicker from "./currency-picker";
import { supabase } from "@/lib/supabase";
import IntelligentComparator from "./intelligent-comparator";
import styles from "./plan-ahorro.module.css";

type AgeBand = "0-5" | "6-12" | "13-17" | "18-64" | "65+";
type Member = { id: number; label: string; ageBand: AgeBand };
type ListItem = { id: number; name: string; quantity: number; unit: string; checked: boolean; ean?: string };
const ageBands: AgeBand[] = ["0-5", "6-12", "13-17", "18-64", "65+"];
const categoryOptions = [
  { name: "Alimentos", icon: "🥑", description: "Frescos y despensa" },
  { name: "Bebidas", icon: "🥛", description: "Agua y bebidas" },
  { name: "Limpieza", icon: "🧽", description: "Hogar y ropa" },
  { name: "Higiene", icon: "🧴", description: "Cuidado personal" },
  { name: "Mascotas", icon: "🐾", description: "Alimento y cuidado" },
  { name: "Otros", icon: "＋", description: "Otras necesidades" },
];
const countries = [
  { code: "AR", name: "Argentina", postal: "Código postal", region: "Provincia", city: "Localidad" },
  { code: "CA", name: "Canadá", postal: "Código postal", region: "Provincia", city: "Ciudad" },
  { code: "US", name: "Estados Unidos", postal: "ZIP code", region: "Estado", city: "Ciudad" },
  { code: "BR", name: "Brasil", postal: "CEP", region: "Estado", city: "Cidade" },
  { code: "UY", name: "Uruguay", postal: "Código postal", region: "Departamento", city: "Localidad" },
  { code: "CL", name: "Chile", postal: "Código postal", region: "Región", city: "Comuna" },
  { code: "MX", name: "México", postal: "Código postal", region: "Estado", city: "Ciudad" },
  { code: "ES", name: "España", postal: "Código postal", region: "Comunidad autónoma", city: "Municipio" },
];
const priorityOptions = ["Precio", "Calidad", "Marca", "Comodidad"];
const productSuggestions: Record<string, string[]> = {
  Alimentos: ["Leche", "Arroz", "Fideos", "Aceite", "Harina", "Huevos", "Pan", "Yogur", "Queso", "Frutas", "Verduras"],
  Bebidas: ["Agua", "Jugo", "Gaseosa", "Café", "Té"],
  Limpieza: ["Detergente", "Lavandina", "Jabón para ropa", "Suavizante", "Limpiador multiuso", "Esponjas"],
  Higiene: ["Jabón", "Shampoo", "Pasta dental", "Papel higiénico", "Desodorante"],
  Mascotas: ["Alimento para perro", "Alimento para gato", "Piedras sanitarias"],
  Otros: ["Pilas", "Bolsas", "Servilletas"],
};
const emptyCounts = (): Record<AgeBand, number> => ({ "0-5": 0, "6-12": 0, "13-17": 0, "18-64": 0, "65+": 0 });

function splitProducts(value: string): string[] {
  return value.split(/[\n,;]+/).map((item) => item.trim()).filter(Boolean).slice(0, 50);
}

export default function PlanAhorro() {
  const [isPlus, setIsPlus] = useState(false);
  const [planLoaded, setPlanLoaded] = useState(false);
  const [configured, setConfigured] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [memberLabel, setMemberLabel] = useState("");
  const [memberAge, setMemberAge] = useState<AgeBand>("18-64");
  const [memberMode, setMemberMode] = useState<"individual" | "quantity" | "mixed">("mixed");
  const [counts, setCounts] = useState<Record<AgeBand, number>>(emptyCounts());
  const [members, setMembers] = useState<Member[]>([]);
  const [frequency, setFrequency] = useState("Semanal");
  const [budget, setBudget] = useState("");
  const [currency, setCurrency] = useState("ARS");
  const [categories, setCategories] = useState<string[]>(["Alimentos", "Limpieza", "Higiene"]);
  const [usualProducts, setUsualProducts] = useState("");
  const [avoid, setAvoid] = useState("");
  const [country, setCountry] = useState("AR");
  const [region, setRegion] = useState("");
  const [city, setCity] = useState("");
  const [postalCode, setPostalCode] = useState("");
  const [brands, setBrands] = useState("");
  const [stores, setStores] = useState("");
  const [priorities, setPriorities] = useState<string[]>(["Precio"]);
  const [substitutes, setSubstitutes] = useState("Sí, si son equivalentes y más económicos");
  const [replenishment, setReplenishment] = useState("");
  const [items, setItems] = useState<ListItem[]>([]);
  const [newProduct, setNewProduct] = useState("");
  const [newQuantity, setNewQuantity] = useState("1");

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const { data } = await supabase.auth.getSession();
        const token = data.session?.access_token;
        if (!token) return;
        const response = await fetch("/api/vera/entitlement", {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
        });
        if (!response.ok) return;
        const result = await response.json() as { isPlus?: boolean };
        if (active) setIsPlus(Boolean(result.isPlus));
      } catch {
        // Keep the Free experience available if plan lookup is temporarily unavailable.
      } finally {
        if (active) setPlanLoaded(true);
      }
    })();
    return () => { active = false; };
  }, []);

  const selectedCountry = countries.find((entry) => entry.code === country) ?? countries[0];
  const householdSize = members.length + ageBands.reduce((sum, band) => sum + counts[band], 0);
  const completedCount = items.filter((item) => item.checked).length;

  function toggleValue(value: string, current: string[], setter: (next: string[]) => void) {
    setter(current.includes(value) ? current.filter((item) => item !== value) : [...current, value]);
  }

  function addMember() {
    const label = memberLabel.trim() || "Integrante " + (members.length + 1);
    setMembers((current) => [...current, { id: Date.now() + current.length, label, ageBand: memberAge }]);
    setMemberLabel("");
  }

  function generateList(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!householdSize || !frequency || !categories.length) return;
    const products = splitProducts(usualProducts);
    const initial = products.map((name, index) => ({
      id: Date.now() + index,
      name,
      quantity: 1,
      unit: "unidad",
      checked: false,
    }));
    setItems(initial);
    setConfigured(true);
  }

  function addProduct(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = newProduct.trim();
    const quantity = Number(newQuantity);
    if (!name || !Number.isInteger(quantity) || quantity < 1 || quantity > 999) return;
    setItems((current) => [...current, { id: Date.now(), name, quantity, unit: "unidad", checked: false }]);
    setNewProduct("");
    setNewQuantity("1");
  }

  function addSuggestedProduct(name: string) {
    setItems((current) => current.some((item) => item.name.toLowerCase() === name.toLowerCase())
      ? current
      : [...current, { id: Date.now() + current.length, name, quantity: 1, unit: "unidad", checked: false }]);
  }

  function updateItem(id: number, patch: Partial<ListItem>) {
    setItems((current) => current.map((item) => item.id === id ? { ...item, ...patch } : item));
  }

  if (!planLoaded) return <div className={styles.page}><p className={styles.loading}>Preparando Plan ahorro…</p></div>;

  return (
    <div className={styles.page}>
      <header className={styles.topbar}>
        <a href="/" className={styles.brand}>FINANCE<span>.</span>TRACK</a>
        <span className={styles.topTag}>{isPlus ? "FINANCE PLUS" : "FINANCE FREE"}</span>
      </header>
      <main className={styles.main}>
        <section className={styles.hero}>
          <p className={styles.eyebrow}>AHORRO FAMILIAR · COMPRAS INTELIGENTES</p>
          <h1>Plan <span>ahorro</span></h1>
          <p>Organizá las compras del hogar, compará precios disponibles y entendé cuánto podrías ahorrar. La primera vez, configurá tu hogar para personalizar la lista.</p>
        </section>

        {!configured ? (
          <form className={styles.panel} onSubmit={generateList}>
            <div className={styles.panelHeading}><div><p className={styles.eyebrow}>CONFIGURACIÓN INICIAL</p><h2>Contanos cómo es tu hogar</h2></div><span className={styles.required}>Obligatorio</span></div>
            <p className={styles.helper}>Podés registrar integrantes individualmente, por cantidades o combinar ambas modalidades. No hace falta ingresar nombres reales.</p>

            <fieldset className={styles.fieldset}>
              <legend>¿Cómo querés indicar a los integrantes?</legend>
              <div className={styles.choiceGrid}>
                {(["individual", "quantity", "mixed"] as const).map((mode) => <button key={mode} type="button" className={memberMode === mode ? styles.choiceActive : styles.choice} onClick={() => setMemberMode(mode)}>{mode === "individual" ? "Uno por uno" : mode === "quantity" ? "Por cantidades" : "Combinar ambas"}</button>)}
              </div>
              {(memberMode === "individual" || memberMode === "mixed") && <div className={styles.memberForm}>
                <label>Identificador opcional<input value={memberLabel} onChange={(event) => setMemberLabel(event.target.value)} placeholder="Ej. Adulto 1" maxLength={40} /></label>
                <label>Rango de edad<select value={memberAge} onChange={(event) => setMemberAge(event.target.value as AgeBand)}>{ageBands.map((band) => <option key={band} value={band}>{band} años</option>)}</select></label>
                <button type="button" className={styles.secondaryButton} onClick={addMember}>Agregar integrante</button>
              </div>}
              {members.length > 0 && <ul className={styles.memberList}>{members.map((member) => <li key={member.id}><span>{member.label} · {member.ageBand} años</span><button type="button" onClick={() => setMembers((current) => current.filter((entry) => entry.id !== member.id))}>Quitar</button></li>)}</ul>}
              {(memberMode === "quantity" || memberMode === "mixed") && <div className={styles.ageGrid}><p>Indicar cantidades por rango de edad</p>{ageBands.map((band) => <label key={band}>{band} años<input type="number" min="0" max="30" value={counts[band]} onChange={(event) => setCounts((current) => ({ ...current, [band]: Math.max(0, Math.min(30, Number(event.target.value) || 0)) }))} /></label>)}</div>}
              <p className={styles.helper}>Integrantes registrados: <strong>{householdSize}</strong></p>
            </fieldset>

            <div className={styles.formGrid}>
              <label>Frecuencia de compra<select value={frequency} onChange={(event) => setFrequency(event.target.value)}><option>Semanal</option><option>Quincenal</option><option>Mensual</option><option>Según necesidad</option></select></label>
              <label>Presupuesto aproximado<input value={budget} onChange={(event) => setBudget(event.target.value)} inputMode="decimal" placeholder="Opcional" /></label>
              <label>Moneda del presupuesto<CurrencyPicker value={currency} onChange={setCurrency} label="Elegir moneda" allowFavorites={false} /></label>
              <label>País<select value={country} onChange={(event) => { setCountry(event.target.value); setRegion(""); setCity(""); setPostalCode(""); }}><option value="">Elegir país</option>{countries.map((entry) => <option key={entry.code} value={entry.code}>{entry.name}</option>)}</select></label>
              <label>{selectedCountry.region}<input value={region} onChange={(event) => setRegion(event.target.value)} placeholder={selectedCountry.region} maxLength={80} /></label>
              <label>{selectedCountry.city}<input value={city} onChange={(event) => setCity(event.target.value)} placeholder={selectedCountry.city} maxLength={100} /></label>
              <label>{selectedCountry.postal}<input value={postalCode} onChange={(event) => setPostalCode(event.target.value)} placeholder={selectedCountry.postal} maxLength={20} /></label>
            </div>

            <fieldset className={styles.fieldset}>
              <legend>¿Qué categorías suelen comprar?</legend>
              <div className={styles.categoryGrid}>{categoryOptions.map((category) => <button key={category.name} type="button" aria-pressed={categories.includes(category.name)} className={categories.includes(category.name) ? styles.categoryCardActive : styles.categoryCard} onClick={() => toggleValue(category.name, categories, setCategories)}><span className={styles.categoryIcon}>{category.icon}</span><strong>{category.name}</strong><small>{category.description}</small><span className={styles.categoryCheck}>{categories.includes(category.name) ? "✓" : "+"}</span></button>)}</div>
            </fieldset>
            <label className={styles.fullField}>Productos que compran habitualmente<textarea value={usualProducts} onChange={(event) => setUsualProducts(event.target.value)} placeholder="Ej. leche, arroz, detergente, papel higiénico…" rows={3} /></label>
            <label className={styles.fullField}>Productos que prefieren evitar o no compran<textarea value={avoid} onChange={(event) => setAvoid(event.target.value)} placeholder="Opcional" rows={2} /></label>

            <section className={styles.advancedBox}>
              <button type="button" className={styles.advancedToggle} onClick={() => setAdvancedOpen((value) => !value)} aria-expanded={advancedOpen}><span><strong>Personalización avanzada</strong><small>Preguntas opcionales disponibles también para Free</small></span><span>{advancedOpen ? "−" : "+"}</span></button>
              {advancedOpen && <div className={styles.formGrid}>
                <label>Marcas preferidas<input value={brands} onChange={(event) => setBrands(event.target.value)} placeholder="Separadas por coma (opcional)" /></label>
                <label>Comercios habituales<input value={stores} onChange={(event) => setStores(event.target.value)} placeholder="Opcional" /></label>
                <label>¿Qué productos aceptás sustituir?<select value={substitutes} onChange={(event) => setSubstitutes(event.target.value)}><option>Sí, si son equivalentes y más económicos</option><option>Solo si son de la misma marca</option><option>No, prefiero mantener los productos</option><option>Quiero revisar cada alternativa</option></select></label>
                <label>Reposición frecuente<input value={replenishment} onChange={(event) => setReplenishment(event.target.value)} placeholder="Ej. leche semanal, limpieza mensual" /></label>
                <div className={styles.fullField}><span>¿Qué priorizás?</span><div className={styles.checkGrid}>{priorityOptions.map((priority) => <label key={priority}><input type="checkbox" checked={priorities.includes(priority)} onChange={() => toggleValue(priority, priorities, setPriorities)} />{priority}</label>)}</div></div>
              </div>}
              {!isPlus && <p className={styles.helper}>Si más adelante pasás a Plus, estas respuestas podrán utilizarse para análisis avanzados y VERA AGENT, sin volver a completar el cuestionario.</p>}
            </section>
            <button className={styles.primaryButton} type="submit" disabled={!householdSize || !categories.length}>Preparar mi lista de compras</button>
            <p className={styles.disclaimer}>Se generará un borrador con los productos habituales que indiques. Podrás revisarlo y editarlo antes de usarlo. Esta primera interfaz todavía no guarda la configuración en tu cuenta.</p>
          </form>
        ) : (
          <>
            <section className={styles.panel}>
              <div className={styles.panelHeading}><div><p className={styles.eyebrow}>TU HOGAR</p><h2>Configuración de compras</h2></div><button type="button" className={styles.textButton} onClick={() => setConfigured(false)}>Editar respuestas</button></div>
              <p className={styles.helper}>{householdSize} integrantes · Compras {frequency.toLowerCase()} · {categories.join(", ")} · {[selectedCountry.name, region, city, postalCode].filter(Boolean).join(" · ") || "Zona sin especificar"}</p>
              <p className={styles.helper}>Presupuesto: {budget ? budget + " " + currency : "Sin definir"} · Preferencias avanzadas: {brands || "No especificadas"}</p>
            </section>
            <section className={styles.panel}>
              <div className={styles.panelHeading}><div><p className={styles.eyebrow}>LISTA PERSONALIZADA</p><h2>Tu lista de compras</h2></div><span className={styles.counter}>{completedCount}/{items.length} comprados</span></div>
              <p className={styles.helper}>Elegí productos sugeridos por categoría o agregá uno propio. Todo queda en una tarjeta editable.</p>
              <div className={styles.suggestionGroups}>{categories.map((category) => <section className={styles.suggestionGroup} key={category}><h3>{category}</h3><div className={styles.suggestionChips}>{(productSuggestions[category] ?? []).map((name) => <button type="button" key={name} className={styles.suggestionChip} onClick={() => addSuggestedProduct(name)} disabled={items.some((item) => item.name.toLowerCase() === name.toLowerCase())}>{items.some((item) => item.name.toLowerCase() === name.toLowerCase()) ? "✓ " : "+ "}{name}</button>)}</div></section>)}</div>
              <form className={styles.addRow} onSubmit={addProduct}><input value={newProduct} onChange={(event) => setNewProduct(event.target.value)} placeholder="Agregar producto" maxLength={100} required /><input aria-label="Cantidad" type="number" min="1" max="999" value={newQuantity} onChange={(event) => setNewQuantity(event.target.value)} /><button className={styles.secondaryButton} type="submit">Agregar</button></form>
              {items.length ? <ul className={styles.shoppingList}>{items.map((item) => <li key={item.id} className={item.checked ? styles.checkedItem : ""}><label><input type="checkbox" checked={item.checked} onChange={(event) => updateItem(item.id, { checked: event.target.checked })} /><input aria-label={"Producto " + item.name} value={item.name} onChange={(event) => updateItem(item.id, { name: event.target.value })} /></label><div className={styles.shoppingItemControls}><input aria-label={"Cantidad de " + item.name} type="number" min="1" max="999" value={item.quantity} onChange={(event) => updateItem(item.id, { quantity: Math.max(1, Number(event.target.value) || 1) })} /><button type="button" className={styles.textButton} onClick={() => setItems((current) => current.filter((entry) => entry.id !== item.id))}>Quitar</button><input aria-label={"Código de barras de " + item.name} inputMode="numeric" maxLength={14} placeholder="EAN opcional" value={item.ean ?? ""} onChange={(event) => updateItem(item.id, { ean: event.target.value.replace(/\\D/g, "").slice(0,14) })} /></div></li>)}</ul> : <div className={styles.empty}>Todavía no agregaste productos. Podés escribirlos arriba.</div>}
            </section>
            <section className={styles.panel}>
              <div className={styles.panelHeading}><div><p className={styles.eyebrow}>COMPARACIÓN DE PRECIOS</p><h2>Comparador integrado</h2></div><span className={styles.counter}>Beta manual</span></div>
              <p className={styles.helper}>La beta actual permite importar un archivo de precios y comparar coincidencias por EAN. Todavía no consulta automáticamente proveedores externos.</p>
              <IntelligentComparator initialBasket={items.map((item) => ({ name: item.name, quantity: item.quantity, ean: item.ean }))} country={country} region={region || city || postalCode || "NACIONAL"} />
            </section>
            {isPlus && <section className={styles.panel}><p className={styles.eyebrow}>FINANCE PLUS</p><h2>VERA AGENT</h2><p className={styles.helper}>La automatización avanzada, el seguimiento periódico y las alertas se habilitarán cuando estén conectados la persistencia, los proveedores autorizados y el motor de VERA AGENT. Por ahora no se simulan como activos.</p></section>}
          </>
        )}
      </main>
    </div>
  );
}
