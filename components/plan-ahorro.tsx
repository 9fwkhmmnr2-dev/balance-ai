"use client";

import { useEffect, useState, type FormEvent } from "react";
import CurrencyPicker from "./currency-picker";
import { supabase } from "@/lib/supabase";
import PlanAhorroWorkspace from "./plan-ahorro-workspace";
import styles from "./plan-ahorro.module.css";

type AgeBand = "0-5" | "6-12" | "13-17" | "18-64" | "65+";
type Member = { id: number; label: string; ageBand: AgeBand };
type ListItem = { id: number; name: string; quantity: number; unit: string; checked: boolean; ean?: string };
type SavedBasket = { id: string; name: string; createdAt: string; currency: string; items: Array<{ id: number; name: string; quantity: number; unit: string; ean?: string; store: string; unitPrice: number; sourceUrl: string; lineTotal: number }>; total: number };
const ageBands: AgeBand[] = ["0-5", "6-12", "13-17", "18-64", "65+"];
const categoryOptions = [
  { name: "Alimentos", description: "Frescos y despensa" },
  { name: "Bebidas", description: "Agua y bebidas" },
  { name: "Limpieza", description: "Hogar y ropa" },
  { name: "Higiene", description: "Cuidado personal" },
  { name: "Mascotas", description: "Alimento y cuidado" },
  { name: "Otros", description: "Otras necesidades" },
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
  const [savedBaskets, setSavedBaskets] = useState<SavedBasket[]>([]);
  const [householdDetailsOpen, setHouseholdDetailsOpen] = useState(false);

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
        if (response.ok) {
          const result = await response.json() as { isPlus?: boolean };
          if (active) setIsPlus(Boolean(result.isPlus));
        }
        const persistence = await fetch("/api/plan-ahorro", { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
        if (persistence.ok) {
          const saved = await persistence.json() as { workspace?: any; baskets?: Array<{ id:string; name:string; currency:string; items:SavedBasket["items"]; total:number; captured_at:string; created_at:string }> };
          if (active && saved.workspace) {
            const w=saved.workspace, h=w.household||{}, pref=w.preferences||{};
            setMembers(Array.isArray(h.members)?h.members.map((m:Member,index:number)=>({...m,id:Date.now()+index})):[]);
            setCounts({...emptyCounts(),...(h.counts||{})});
            setMemberMode(h.memberMode==="individual"||h.memberMode==="quantity"?h.memberMode:"mixed");
            setFrequency(w.purchase_frequency||"Semanal");
            setBudget(w.budget_amount===null?"":String(w.budget_amount));
            setCurrency(w.budget_currency||"ARS");
            setCountry(w.country_code||"AR"); setRegion(w.region||""); setCity(w.city||""); setPostalCode(w.postal_code||"");
            setCategories(Array.isArray(pref.categories)?pref.categories:["Alimentos","Limpieza","Higiene"]);
            setAvoid(typeof h.avoid==="string"?h.avoid:""); setBrands(typeof pref.brands==="string"?pref.brands:""); setStores(typeof pref.stores==="string"?pref.stores:"");
            setPriorities(Array.isArray(pref.priorities)?pref.priorities:["Precio"]); setSubstitutes(typeof pref.substitutes==="string"?pref.substitutes:"Sí, si son equivalentes y más económicos");
            setReplenishment(typeof pref.replenishment==="string"?pref.replenishment:""); setMemberLabel("");
            const list=Array.isArray(w.shopping_list)?w.shopping_list:[];
            setItems(list.map((item:any,index:number)=>({...item,id:Number.isFinite(Number(item.id))?Number(item.id):Date.now()+index})));
            setUsualProducts(list.map((item:any)=>item.name).join(", "));
            setSavedBaskets((saved.baskets||[]).map((b)=>({id:b.id,name:b.name,currency:b.currency,items:b.items,total:Number(b.total),createdAt:b.captured_at||b.created_at})));
            setConfigured(true);
          }
        }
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
    void (async () => {
      const {data}=await supabase.auth.getSession(); const token=data.session?.access_token; if(!token) return;
      const response=await fetch("/api/plan-ahorro",{method:"PUT",headers:{"Content-Type":"application/json",Authorization:`Bearer ${token}`},body:JSON.stringify({
        household:{members:members.map(({label,ageBand})=>({label,ageBand})),counts,memberMode,avoid},
        preferences:{categories,brands,stores,priorities,substitutes,replenishment},
        shopping_list:initial,budget_amount:budget,budget_currency:currency,purchase_frequency:frequency,country_code:country,region,city,postal_code:postalCode
      })});
      if(!response.ok) console.error("[PLAN_AHORRO_SAVE]",await response.text());
    })();
  }

  if (!planLoaded) return <div className={styles.page}><p className={styles.loading}>Preparando Canasta…</p></div>;

  return (
    <div className={styles.page}>
      <main className={styles.main}>
        <section className={styles.hero} data-tour-target="canasta-hero">
          <p className={styles.eyebrow}>AHORRO FAMILIAR · COMPRAS INTELIGENTES</p>
          <h1>Canasta</h1>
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
              <label>Presupuesto por compra<input value={budget} onChange={(event) => setBudget(event.target.value)} inputMode="decimal" placeholder="Opcional" /></label>
              <label>Moneda del presupuesto<CurrencyPicker value={currency} onChange={setCurrency} label="Elegir moneda" allowFavorites={false} /></label>
              <label>País<select value={country} onChange={(event) => { setCountry(event.target.value); setRegion(""); setCity(""); setPostalCode(""); }}><option value="">Elegir país</option>{countries.map((entry) => <option key={entry.code} value={entry.code}>{entry.name}</option>)}</select></label>
              <label>{selectedCountry.region}<input value={region} onChange={(event) => setRegion(event.target.value)} placeholder={selectedCountry.region} maxLength={80} /></label>
              <label>{selectedCountry.city}<input value={city} onChange={(event) => setCity(event.target.value)} placeholder={selectedCountry.city} maxLength={100} /></label>
              <label>{selectedCountry.postal}<input value={postalCode} onChange={(event) => setPostalCode(event.target.value)} placeholder={selectedCountry.postal} maxLength={20} /></label>
            </div>

            <fieldset className={styles.fieldset}>
              <legend>¿Qué categorías suelen comprar?</legend>
              <div className={styles.categoryGrid}>{categoryOptions.map((category) => <button key={category.name} type="button" aria-pressed={categories.includes(category.name)} className={categories.includes(category.name) ? styles.categoryCardActive : styles.categoryCard} onClick={() => toggleValue(category.name, categories, setCategories)}><strong>{category.name}</strong><small>{category.description}</small><span className={styles.categoryCheck}>{categories.includes(category.name) ? "✓" : "+"}</span></button>)}</div>
            </fieldset>
            <label className={styles.fullField}>Productos que compran habitualmente (opcional)<textarea value={usualProducts} onChange={(event) => setUsualProducts(event.target.value)} placeholder="Ej. leche, arroz, detergente, papel higiénico…" rows={3} /></label>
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
            <p className={styles.disclaimer}>Se generará una propuesta editable a partir de los productos que indiques.</p>
          </form>
        ) : (
          <>
            <section className={styles.panel}>
              <div className={styles.panelHeading}><div><p className={styles.eyebrow}>TU HOGAR</p><h2>Configuración de compras</h2></div><button type="button" className={styles.textButton} onClick={() => setHouseholdDetailsOpen((value) => !value)} aria-expanded={householdDetailsOpen}>{householdDetailsOpen ? "Ocultar detalle" : "Ver detalle"}</button></div>
              <p className={styles.helper}>{householdSize} integrantes · Compras {frequency.toLowerCase()} · Presupuesto: {budget ? budget + " " + currency : "Sin definir"}</p>
              {householdDetailsOpen && <><p className={styles.helper}>{categories.join(", ")} · {[selectedCountry.name, region, city, postalCode].filter(Boolean).join(" · ") || "Zona sin especificar"}</p><p className={styles.helper}>Preferencias avanzadas: {brands || "No especificadas"}</p><button type="button" className={styles.textButton} onClick={() => setConfigured(false)}>Editar respuestas</button></>}
            </section>
            <PlanAhorroWorkspace
              initialItems={items}
              initialBaskets={savedBaskets}
              categories={categories}
              budget={budget}
              currency={currency}
              frequency={frequency}
              isPlus={isPlus}
              postalCode={postalCode}
              country={country}
              region={region}
              city={city}
              householdContext={{
                householdSize,
                members: members.map((member) => ({ label: member.label, ageBand: member.ageBand })),
                counts,
                memberMode,
                avoid,
                brands,
                stores,
                priorities,
                substitutes,
                replenishment,
              }}
            />

          </>
        )}
      </main>
    </div>
  );
}
