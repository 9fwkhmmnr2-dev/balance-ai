"use client";

import { type FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";

type Product = { id: string; name: string; brand: string | null; category: string | null; status: string };
type Variant = { id: string; product_id: string; model: string | null; color: string | null; size: string | null; sku: string | null; quantity: number; average_cost: number; sale_price: number; currency: string };
type StockMovement = { id: string; product_id: string; variant_id: string; movement_type: "purchase" | "sale" | "return" | "adjustment"; quantity: number; unit_cost: number; unit_price: number; total_amount: number; amount_paid: number; payment_status: string; currency: string; movement_date: string; notes: string | null };
type Account = { id: string; name: string; currency: string };
type CapitalContribution = { id: string; description: string; amount: number; currency: string; movement_date: string };
type Tab = "products" | "movements";
const today = () => { const d = new Date(); return [d.getFullYear(), String(d.getMonth()+1).padStart(2,"0"), String(d.getDate()).padStart(2,"0")].join("-"); };
const money = (value: number, currency: string) => { try { return new Intl.NumberFormat("es-AR", { style: "currency", currency, maximumFractionDigits: 0 }).format(value); } catch { return value.toLocaleString("es-AR") + " " + currency; } };

export default function OrganizerStock({ workspaceId, currency = "ARS" }: { workspaceId: string; currency?: string }) {
  const [products, setProducts] = useState<Product[]>([]);
  const [variants, setVariants] = useState<Variant[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [capitalContributions, setCapitalContributions] = useState<CapitalContribution[]>([]);
  const [settlementTarget, setSettlementTarget] = useState<StockMovement | null>(null);
  const [settlementForm, setSettlementForm] = useState({ accountId: "", amount: "", date: today(), notes: "" });
  const [tab, setTab] = useState<Tab>("products");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [showProductForm, setShowProductForm] = useState(false);
  const [showSaleForm, setShowSaleForm] = useState(false);
  const [showPurchaseForm, setShowPurchaseForm] = useState(false);
  const [showInvestmentForm, setShowInvestmentForm] = useState(false);
  const [investmentForm, setInvestmentForm] = useState({ amount: "", currency, accountId: "", date: today(), notes: "" });
  const [productForm, setProductForm] = useState({ name: "", brand: "", category: "", model: "", color: "", size: "", sku: "", quantity: "0", cost: "0", price: "0", currency, productId: "", editingVariantId: "" });
  const [saleForm, setSaleForm] = useState({ variantId: "", quantity: "1", total: "", paid: "0", accountId: "", date: today(), notes: "" });
  const [purchaseForm, setPurchaseForm] = useState({ variantId: "", quantity: "1", cost: "", total: "", paid: "0", accountId: "", date: today(), notes: "" });

  const load = useCallback(async () => {
    setLoading(true); setError("");
    const [p, v, m, accountsResult, contributionsResult] = await Promise.all([
      supabase.from("finance_organizer_stock_products").select("id,name,brand,category,status").eq("workspace_id", workspaceId).eq("status", "active").order("name"),
      supabase.from("finance_organizer_stock_variants").select("id,product_id,model,color,size,sku,quantity,average_cost,sale_price,currency").eq("workspace_id", workspaceId).order("created_at"),
      supabase.from("finance_organizer_stock_movements").select("id,product_id,variant_id,movement_type,quantity,unit_cost,unit_price,total_amount,amount_paid,payment_status,currency,movement_date,notes").eq("workspace_id", workspaceId).order("movement_date", { ascending: false }).limit(150),
      supabase.from("financial_accounts").select("id,name,currency").eq("is_archived", false).order("name"),
      supabase.from("movements").select("id,description,amount,currency,movement_date").eq("workspace_id", workspaceId).eq("category", "Aporte de capital").order("movement_date", { ascending: false }).limit(100),
    ]);
    const failed = [p,v,m].find(x => x.error);
    if (failed?.error) setError("No pudimos cargar Stock. " + failed.error.message);
    if (accountsResult.error) setError("No pudimos cargar las cuentas para vincular los cobros y pagos.");
    if (contributionsResult.error) setError("No pudimos cargar los aportes de capital.");
    setProducts((p.data ?? []) as Product[]); setVariants((v.data ?? []) as Variant[]); setMovements((m.data ?? []) as StockMovement[]); setAccounts((accountsResult.data ?? []) as Account[]); setCapitalContributions((contributionsResult.data ?? []) as CapitalContribution[]);
    setLoading(false);
  }, [workspaceId]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { setShowProductForm(false); setShowSaleForm(false); setShowPurchaseForm(false); setShowInvestmentForm(false); setTab("products"); }, [workspaceId]);

  const productNames = useMemo(() => new Map(products.map(p => [p.id, p.name])), [products]);
  const variantLabels = useMemo(() => new Map(variants.map(v => [v.id, [productNames.get(v.product_id) ?? "Producto", v.model, v.color, v.size ? "Talle " + v.size : null, v.currency].filter(Boolean).join(" · ")])), [variants, productNames]);
  const totalUnits = variants.reduce((sum, v) => sum + Number(v.quantity), 0);
  const stockValueByCurrency = variants.reduce((map, v) => map.set(v.currency, (map.get(v.currency) ?? 0) + Number(v.quantity) * Number(v.average_cost)), new Map<string, number>());
  const month = today().slice(0,7);
  const monthSales = movements.filter(m => m.movement_type === "sale" && m.movement_date.slice(0,7) === month);
  const sumByCurrency = (rows: StockMovement[], value: (row: StockMovement) => number) => rows.reduce((map,row) => map.set(row.currency,(map.get(row.currency) ?? 0)+value(row)),new Map<string,number>());
  const salesByCurrency = sumByCurrency(monthSales,m => Number(m.total_amount));
  const collectedByCurrency = sumByCurrency(monthSales,m => Number(m.amount_paid));
  const grossProfitByCurrency = sumByCurrency(monthSales,m => Number(m.total_amount)-Number(m.quantity)*Number(m.unit_cost));
  const capitalByCurrency = capitalContributions.reduce((map, item) => map.set(item.currency, (map.get(item.currency) ?? 0) + Number(item.amount)), new Map<string, number>());

  const createProduct = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setSaving(true); setError(""); setNotice("");
    const cost = Number(productForm.cost); const price = Number(productForm.price);
    if (!productForm.name.trim() || !Number.isFinite(cost) || cost < 0 || !Number.isFinite(price) || price < 0) { setError("Revisá el nombre y los importes."); setSaving(false); return; }
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) { setError("Tu sesión venció. Volvé a iniciar sesión."); setSaving(false); return; }
    let productId = productForm.productId;
    if (!productId) {
      const { data, error: productError } = await supabase.from("finance_organizer_stock_products").insert({ user_id: auth.user.id, workspace_id: workspaceId, name: productForm.name.trim(), brand: productForm.brand.trim() || null, category: productForm.category.trim() || null }).select("id").single();
      if (productError || !data) { setError("No pudimos guardar el producto. " + (productError?.message ?? "")); setSaving(false); return; }
      productId = data.id;
    } else {
      const { error: productError } = await supabase.from("finance_organizer_stock_products").update({ name: productForm.name.trim(), brand: productForm.brand.trim() || null, category: productForm.category.trim() || null, updated_at: new Date().toISOString() }).eq("id", productId).eq("workspace_id", workspaceId);
      if (productError) { setError("No pudimos actualizar el producto. " + productError.message); setSaving(false); return; }
    }
    const variantPayload = {
      model: productForm.model.trim() || null, color: productForm.color.trim() || null, size: productForm.size.trim() || null, sku: productForm.sku.trim() || null,
      quantity: Math.max(0, Math.floor(Number(productForm.quantity) || 0)), average_cost: cost, sale_price: price, currency: productForm.currency, updated_at: new Date().toISOString(),
    };
    const variantResult = productForm.editingVariantId
      ? await supabase.from("finance_organizer_stock_variants").update(variantPayload).eq("id", productForm.editingVariantId).eq("workspace_id", workspaceId)
      : await supabase.from("finance_organizer_stock_variants").insert({ ...variantPayload, product_id: productId, user_id: auth.user.id, workspace_id: workspaceId });
    if (variantResult.error) setError("El producto se guardó, pero no pudimos guardar la variante. " + variantResult.error.message);
    else {
      setProductForm({ name: "", brand: "", category: "", model: "", color: "", size: "", sku: "", quantity: "0", cost: "0", price: "0", currency, productId: "", editingVariantId: "" });
      setShowProductForm(false);
      setNotice(productForm.editingVariantId ? "Producto y variante actualizados." : "Producto y variante guardados con su stock inicial.");
      await load();
    }
    setSaving(false);
  };

  const recordMovement = async (event: FormEvent<HTMLFormElement>, kind: "sale" | "purchase") => {
    event.preventDefault(); setSaving(true); setError(""); setNotice("");
    const form = kind === "sale" ? saleForm : purchaseForm;
    const variant = variants.find(v => v.id === form.variantId);
    const quantity = Math.floor(Number(form.quantity));
    const amount = Number(form.total); const paid = Number(form.paid || 0);
    const unitCost = kind === "purchase" ? Number(purchaseForm.cost) : Number(variant?.average_cost ?? 0);
    if (!variant || !Number.isFinite(quantity) || quantity < 1 || !Number.isFinite(amount) || amount <= 0 || !Number.isFinite(paid) || paid < 0 || paid > amount || (kind === "purchase" && (!Number.isFinite(unitCost) || unitCost < 0))) {
      setError("Revisá la variante, la cantidad y los importes."); setSaving(false); return;
    }
    if (kind === "sale" && quantity > Number(variant.quantity)) { setError("No hay unidades suficientes para esa venta."); setSaving(false); return; }
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) { setError("Tu sesión venció. Volvé a iniciar sesión."); setSaving(false); return; }
    const accountId = kind === "sale" ? saleForm.accountId : purchaseForm.accountId;
    const matchingAccount = accounts.find(a => a.id === accountId && a.currency === variant.currency);
    if (paid > 0 && !matchingAccount) { setError("Elegí una cuenta activa en " + variant.currency + " para vincular el cobro o pago."); setSaving(false); return; }
    const { data: stockRow, error: insertError } = await supabase.from("finance_organizer_stock_movements").insert({
      user_id: auth.user.id, workspace_id: workspaceId, product_id: variant.product_id, variant_id: variant.id,
      movement_type: kind, quantity, unit_cost: unitCost, unit_price: kind === "sale" ? amount / quantity : Number(variant.sale_price),
      total_amount: amount, amount_paid: 0, payment_status: "pending", currency: variant.currency,
      movement_date: form.date, notes: form.notes.trim() || null,
    }).select("id").single();
    if (insertError || !stockRow) setError("No pudimos registrar el movimiento. " + (insertError?.message ?? ""));
    else {
      let settlementError: string | null = null;
      if (paid > 0 && matchingAccount) {
        const { error } = await supabase.from("finance_organizer_stock_settlements").insert({
          stock_movement_id: stockRow.id, user_id: auth.user.id, workspace_id: workspaceId,
          account_id: matchingAccount.id, settlement_type: kind === "sale" ? "income" : "expense",
          amount: paid, currency: variant.currency, settlement_date: form.date,
        });
        if (error) settlementError = error.message;
      }
      if (kind === "sale") { setSaleForm({ variantId: "", quantity: "1", total: "", paid: "0", accountId: "", date: today(), notes: "" }); setShowSaleForm(false); }
      else { setPurchaseForm({ variantId: "", quantity: "1", cost: "", total: "", paid: "", accountId: "", date: today(), notes: "" }); setShowPurchaseForm(false); }
      setNotice(settlementError ? "La operación y el stock se guardaron, pero no se pudo vincular el cobro/pago. Podés registrarlo desde el movimiento pendiente." : paid > 0 ? "Operación registrada y vinculada a Movimientos y a la cuenta elegida." : "Operación registrada. El importe quedó pendiente de cobro/pago.");
      if (paid > 0 && !settlementError) window.dispatchEvent(new Event("finance:movement-saved"));
      window.dispatchEvent(new Event("finance:stock-saved"));
      await load();
    }
    setSaving(false);
  };

  const registerInvestment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setSaving(true); setError(""); setNotice("");
    const amount = Number(investmentForm.amount);
    const account = accounts.find(a => a.id === investmentForm.accountId && a.currency === investmentForm.currency);
    if (!Number.isFinite(amount) || amount <= 0 || !account) {
      setError("Ingresá un importe válido y elegí una cuenta en la misma moneda."); setSaving(false); return;
    }
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) { setError("Tu sesión venció. Volvé a iniciar sesión."); setSaving(false); return; }
    const { error: insertError } = await supabase.from("movements").insert({
      user_id: auth.user.id, workspace_id: workspaceId, account_id: account.id,
      description: "Aporte de capital al negocio", type: "income", amount,
      currency: investmentForm.currency, category: "Aporte de capital",
      movement_date: investmentForm.date,
    });
    if (insertError) setError("No pudimos registrar el aporte de capital. " + insertError.message);
    else {
      setInvestmentForm({ amount: "", currency, accountId: "", date: today(), notes: "" });
      setShowInvestmentForm(false);
      setNotice("Aporte de capital registrado en Movimientos y acreditado en la cuenta elegida. No modifica las ventas ni el inventario.");
      window.dispatchEvent(new Event("finance:movement-saved"));
    }
    setSaving(false);
  };

  const registerSettlement = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!settlementTarget) return;
    setSaving(true); setError(""); setNotice("");
    const amount = Number(settlementForm.amount);
    const remaining = Number(settlementTarget.total_amount) - Number(settlementTarget.amount_paid);
    const account = accounts.find(a => a.id === settlementForm.accountId && a.currency === settlementTarget.currency);
    if (!Number.isFinite(amount) || amount <= 0 || amount > remaining || !account) {
      setError("Revisá el importe pendiente y elegí una cuenta activa en " + settlementTarget.currency + ".");
      setSaving(false); return;
    }
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) { setError("Tu sesión venció. Volvé a iniciar sesión."); setSaving(false); return; }
    const { error: settlementError } = await supabase.from("finance_organizer_stock_settlements").insert({
      stock_movement_id: settlementTarget.id, user_id: auth.user.id, workspace_id: workspaceId,
      account_id: account.id, settlement_type: settlementTarget.movement_type === "sale" ? "income" : "expense",
      amount, currency: settlementTarget.currency, settlement_date: settlementForm.date, notes: settlementForm.notes.trim() || null,
    });
    if (settlementError) setError("No pudimos registrar el cobro o pago. " + settlementError.message);
    else {
      setSettlementTarget(null); setSettlementForm({ accountId: "", amount: "", date: today(), notes: "" });
      setNotice("Cobro/pago registrado en Movimientos y actualizado en la cuenta.");
      window.dispatchEvent(new Event("finance:movement-saved"));
      await load();
    }
    setSaving(false);
  };

  if (loading) return <div className="organizer-state">Cargando Stock…</div>;
  return <div className="organizer-stock">
    <div className="organizer-work-toolbar">
      <div><h4>Stock</h4><p>Productos, existencias y movimientos del espacio.</p></div>
      <div className="organizer-calendar-actions">
        <button type="button" className="organizer-secondary-button" onClick={() => { setProductForm(v => ({ ...v, productId: "" })); setShowProductForm(v => !v); setShowSaleForm(false); }}>Agregar producto</button>
        <button type="button" className="organizer-secondary-button" onClick={() => { setShowInvestmentForm(v => !v); setShowProductForm(false); setShowSaleForm(false); setShowPurchaseForm(false); setInvestmentForm(v => ({...v, currency, accountId: accounts.find(a => a.currency === currency)?.id ?? ""})); }}>Registrar inversión</button>
        <button type="button" className="organizer-primary-button" onClick={() => { setShowSaleForm(v => !v); setShowProductForm(false); setShowPurchaseForm(false); setShowInvestmentForm(false); setTab("products"); }}>Registrar venta</button>
      </div>
    </div>
    {error && <p className="organizer-message organizer-error" role="alert">{error}</p>}
    {notice && <p className="organizer-message organizer-success" role="status">{notice}</p>}
    {showInvestmentForm && <form className="organizer-calendar-form" onSubmit={registerInvestment}>
      <div className="organizer-calendar-form-heading"><strong>Registrar aporte de capital</strong><span>Dinero que ingresa al negocio como inversión. Se registra por separado de las ventas y las compras de mercadería.</span></div>
      <div className="organizer-form-grid">
        <label>Importe<input required type="number" min="0.01" step="0.01" value={investmentForm.amount} onChange={e => setInvestmentForm(v => ({...v,amount:e.target.value}))} /></label>
        <label>Moneda<select value={investmentForm.currency} onChange={e => setInvestmentForm(v => ({...v,currency:e.target.value,accountId:accounts.find(a => a.currency === e.target.value)?.id ?? ""}))}><option value="ARS">ARS</option><option value="USD">USD</option><option value="EUR">EUR</option></select></label>
        <label>Cuenta que recibe el aporte<select required value={investmentForm.accountId} onChange={e => setInvestmentForm(v => ({...v,accountId:e.target.value}))}><option value="">Seleccionar cuenta</option>{accounts.filter(a => a.currency === investmentForm.currency).map(a => <option key={a.id} value={a.id}>{a.name} · {a.currency}</option>)}</select></label>
        <label>Fecha<input required type="date" value={investmentForm.date} onChange={e => setInvestmentForm(v => ({...v,date:e.target.value}))} /></label>
      </div>
      <div className="organizer-calendar-form-footer"><button type="button" className="organizer-secondary-button" onClick={() => setShowInvestmentForm(false)}>Cancelar</button><button className="organizer-primary-button" disabled={saving}>{saving ? "Guardando…" : "Registrar inversión"}</button></div>
    </form>}
    {showProductForm && <form className="organizer-calendar-form" onSubmit={createProduct}>
      <div className="organizer-calendar-form-heading"><strong>{productForm.productId ? "Agregar variante" : "Agregar producto y variante"}</strong><span>Un producto puede tener distintos modelos, colores y talles.</span></div>
      <div className="organizer-form-grid">
        {!productForm.productId && <label>Nombre del producto<input required maxLength={140} value={productForm.name} onChange={e => setProductForm(v => ({...v,name:e.target.value}))} placeholder="Ej. Zapatilla urbana" /></label>}
        <label>Marca<input value={productForm.brand} onChange={e => setProductForm(v => ({...v,brand:e.target.value}))} /></label>
        <label>Categoría<input value={productForm.category} onChange={e => setProductForm(v => ({...v,category:e.target.value}))} placeholder="Calzado" /></label>
        <label>Modelo<input value={productForm.model} onChange={e => setProductForm(v => ({...v,model:e.target.value}))} /></label>
        <label>Color<input value={productForm.color} onChange={e => setProductForm(v => ({...v,color:e.target.value}))} /></label>
        <label>Talle<input value={productForm.size} onChange={e => setProductForm(v => ({...v,size:e.target.value}))} /></label>
        <label>SKU (opcional)<input value={productForm.sku} onChange={e => setProductForm(v => ({...v,sku:e.target.value}))} /></label>
        <label>Costo unitario<input required type="number" min="0" step="0.01" value={productForm.cost} onChange={e => setProductForm(v => ({...v,cost:e.target.value}))} /></label>
        <label>Precio de venta<input required type="number" min="0" step="0.01" value={productForm.price} onChange={e => setProductForm(v => ({...v,price:e.target.value}))} /></label>
        <label>Moneda<select value={productForm.currency} onChange={e => setProductForm(v => ({...v,currency:e.target.value}))}><option value="ARS">ARS</option><option value="USD">USD</option><option value="EUR">EUR</option></select></label>
      </div>
      <div className="organizer-calendar-form-footer"><button type="button" className="organizer-secondary-button" onClick={() => setShowProductForm(false)}>Cancelar</button><button className="organizer-primary-button" disabled={saving}>{saving ? "Guardando…" : "Guardar producto"}</button></div>
    </form>}
    {showSaleForm && <form className="organizer-calendar-form" onSubmit={e => void recordMovement(e,"sale")}>
      <div className="organizer-calendar-form-heading"><strong>Registrar venta</strong><span>La venta descuenta unidades. El importe cobrado se separa del saldo pendiente.</span></div>
      <div className="organizer-form-grid">
        <label>Producto y variante<select required value={saleForm.variantId} onChange={e => setSaleForm(v => ({...v,variantId:e.target.value,total:"",accountId:accounts.find(a => a.currency === variants.find(item => item.id === e.target.value)?.currency)?.id ?? ""}))}><option value="">Seleccionar</option>{variants.filter(v => v.quantity > 0).map(v => <option key={v.id} value={v.id}>{variantLabels.get(v.id)} · {v.quantity} disponibles</option>)}</select></label>
        <label>Unidades<input required type="number" min="1" step="1" value={saleForm.quantity} onChange={e => setSaleForm(v => ({...v,quantity:e.target.value}))} /></label>
        <label>Total de la venta<input required type="number" min="0" step="0.01" value={saleForm.total} onChange={e => setSaleForm(v => ({...v,total:e.target.value}))} /></label>
        <label>Importe cobrado<input type="number" min="0" step="0.01" value={saleForm.paid} onChange={e => setSaleForm(v => ({...v,paid:e.target.value}))} /></label>
        <label>Cuenta donde se cobra<select required={Number(saleForm.paid) > 0} value={saleForm.accountId} onChange={e => setSaleForm(v => ({...v,accountId:e.target.value}))}><option value="">No cobrado todavía</option>{accounts.filter(a => a.currency === variants.find(v => v.id === saleForm.variantId)?.currency).map(a => <option key={a.id} value={a.id}>{a.name} · {a.currency}</option>)}</select></label>
        <label>Fecha<input required type="date" value={saleForm.date} onChange={e => setSaleForm(v => ({...v,date:e.target.value}))} /></label>
      </div>
      <label>Nota (opcional)<input value={saleForm.notes} onChange={e => setSaleForm(v => ({...v,notes:e.target.value}))} /></label>
      <div className="organizer-calendar-form-footer"><button type="button" className="organizer-secondary-button" onClick={() => setShowSaleForm(false)}>Cancelar</button><button className="organizer-primary-button" disabled={saving}>{saving ? "Guardando…" : "Confirmar venta"}</button></div>
    </form>}
    {showPurchaseForm && <form className="organizer-calendar-form" onSubmit={e => void recordMovement(e,"purchase")}>
      <div className="organizer-calendar-form-heading"><strong>Registrar compra o reposición</strong><span>El costo promedio se recalcula al ingresar mercadería.</span></div>
      <div className="organizer-form-grid">
        <label>Producto y variante<select required value={purchaseForm.variantId} onChange={e => setPurchaseForm(v => ({...v,variantId:e.target.value,accountId:accounts.find(a => a.currency === variants.find(item => item.id === e.target.value)?.currency)?.id ?? ""}))}><option value="">Seleccionar</option>{variants.map(v => <option key={v.id} value={v.id}>{variantLabels.get(v.id)}</option>)}</select></label>
        <label>Unidades<input required type="number" min="1" step="1" value={purchaseForm.quantity} onChange={e => setPurchaseForm(v => ({...v,quantity:e.target.value,total:String(Number(e.target.value)*Number(v.cost||0))}))} /></label>
        <label>Costo unitario<input required type="number" min="0" step="0.01" value={purchaseForm.cost} onChange={e => setPurchaseForm(v => ({...v,cost:e.target.value,total:String(Number(v.quantity)*Number(v.cost||0))}))} /></label>
        <label>Total de compra<input required type="number" min="0" step="0.01" value={purchaseForm.total} onChange={e => setPurchaseForm(v => ({...v,total:e.target.value}))} /></label>
        <label>Importe pagado<input type="number" min="0" step="0.01" value={purchaseForm.paid} onChange={e => setPurchaseForm(v => ({...v,paid:e.target.value}))} /></label>
        <label>Cuenta desde donde se paga<select required={Number(purchaseForm.paid) > 0} value={purchaseForm.accountId} onChange={e => setPurchaseForm(v => ({...v,accountId:e.target.value}))}><option value="">Pendiente de pago</option>{accounts.filter(a => a.currency === variants.find(v => v.id === purchaseForm.variantId)?.currency).map(a => <option key={a.id} value={a.id}>{a.name} · {a.currency}</option>)}</select></label>
        <label>Fecha<input required type="date" value={purchaseForm.date} onChange={e => setPurchaseForm(v => ({...v,date:e.target.value}))} /></label>
      </div>
      <label>Nota (opcional)<input value={purchaseForm.notes} onChange={e => setPurchaseForm(v => ({...v,notes:e.target.value}))} /></label>
      <div className="organizer-calendar-form-footer"><button type="button" className="organizer-secondary-button" onClick={() => setShowPurchaseForm(false)}>Cancelar</button><button className="organizer-primary-button" disabled={saving}>{saving ? "Guardando…" : "Confirmar compra"}</button></div>
    </form>}
    {settlementTarget && <form className="organizer-calendar-form" onSubmit={registerSettlement}>
      <div className="organizer-calendar-form-heading"><strong>{settlementTarget.movement_type === "sale" ? "Registrar cobro pendiente" : "Registrar pago pendiente"}</strong><span>Restante: {money(Number(settlementTarget.total_amount)-Number(settlementTarget.amount_paid),settlementTarget.currency)}</span></div>
      <div className="organizer-form-grid">
        <label>Importe<input required type="number" min="0.01" max={Number(settlementTarget.total_amount)-Number(settlementTarget.amount_paid)} step="0.01" value={settlementForm.amount} onChange={e => setSettlementForm(v => ({...v,amount:e.target.value}))} /></label>
        <label>Cuenta<select required value={settlementForm.accountId} onChange={e => setSettlementForm(v => ({...v,accountId:e.target.value}))}><option value="">Seleccionar cuenta</option>{accounts.filter(a => a.currency === settlementTarget.currency).map(a => <option key={a.id} value={a.id}>{a.name} · {a.currency}</option>)}</select></label>
        <label>Fecha<input required type="date" value={settlementForm.date} onChange={e => setSettlementForm(v => ({...v,date:e.target.value}))} /></label>
      </div>
      <label>Nota (opcional)<input value={settlementForm.notes} onChange={e => setSettlementForm(v => ({...v,notes:e.target.value}))} /></label>
      <div className="organizer-calendar-form-footer"><button type="button" className="organizer-secondary-button" onClick={() => setSettlementTarget(null)}>Cancelar</button><button className="organizer-primary-button" disabled={saving}>{saving ? "Guardando…" : "Confirmar"}</button></div>
    </form>}
    <div className="organizer-stock-tabs" role="tablist" aria-label="Secciones de Stock">
      <button type="button" role="tab" aria-selected={tab==="products"} className={tab==="products"?"active":""} onClick={() => setTab("products")}>Productos</button>
      <button type="button" role="tab" aria-selected={tab==="movements"} className={tab==="movements"?"active":""} onClick={() => setTab("movements")}>Movimientos</button>
      <button type="button" role="tab" aria-selected={tab==="summary"} className={tab==="summary"?"active":""} onClick={() => setTab("summary")}>Resumen</button>
    </div>
    {tab === "products" && <section className="organizer-overview-panel">
      <div className="organizer-section-heading"><div><h5>Productos y variantes</h5><p>{products.length} productos · {totalUnits} unidades disponibles</p></div><button type="button" className="organizer-text-button" onClick={() => { setShowPurchaseForm(true); setShowProductForm(false); setShowSaleForm(false); }}>Registrar compra</button></div>
      {products.length ? <div className="organizer-work-ledger">{products.map(p => <div className="organizer-stock-product" key={p.id}>
        <span><strong>{p.name}</strong><small>{[p.brand,p.category].filter(Boolean).join(" · ") || "Sin detalles"}</small>
        {variants.filter(v => v.product_id === p.id).map(v => <small key={v.id}>{[v.model,v.color,v.size ? "Talle "+v.size : null].filter(Boolean).join(" · ") || "Variante general"} · {v.quantity} u. · Costo {money(Number(v.average_cost),v.currency)} · Venta {money(Number(v.sale_price),v.currency)} · {v.currency}</small>)}</span>
        <button type="button" className="organizer-text-button" onClick={() => { setProductForm({ name: p.name, brand: p.brand ?? "", category: p.category ?? "", model: "", color: "", size: "", sku: "", quantity: "0", cost: "0", price: "0", currency: variants.find(v => v.product_id === p.id)?.currency ?? currency, productId: p.id }); setShowProductForm(true); setShowSaleForm(false); setShowPurchaseForm(false); }}>Agregar variante</button>
      </div>)}</div> : <p className="organizer-overview-empty">Todavía no agregaste productos. Empezá cargando el primero.</p>}
    </section>}
    {tab === "movements" && <section className="organizer-overview-panel">
      <div className="organizer-section-heading"><div><h5>Movimientos de stock</h5><p>Entradas, ventas, devoluciones y ajustes registrados.</p></div><button type="button" className="organizer-text-button" onClick={() => { setShowPurchaseForm(true); setShowSaleForm(false); setShowProductForm(false); }}>Registrar entrada</button></div>
      {capitalContributions.length > 0 && <><div className="organizer-section-heading"><div><h5>Aportes de capital</h5><p>Financiación registrada para este negocio.</p></div></div><div className="organizer-work-ledger">{capitalContributions.map(item => <div key={item.id}><span><strong>{item.description}</strong><small>{new Date(item.movement_date+"T12:00:00").toLocaleDateString("es-AR")} · Acreditado en Movimientos</small></span><strong>{money(Number(item.amount),item.currency)}</strong></div>)}</div></>}
      {movements.length ? <div className="organizer-work-ledger">{movements.map(m => <div key={m.id}><span><strong>{({purchase:"Compra",sale:"Venta",return:"Devolución",adjustment:"Ajuste"} as Record<string,string>)[m.movement_type]}</strong><small>{variantLabels.get(m.variant_id) ?? productNames.get(m.product_id) ?? "Producto"} · {m.quantity} u. · {new Date(m.movement_date+"T12:00:00").toLocaleDateString("es-AR")} · {m.payment_status === "paid" ? "Cobrado/pagado" : m.payment_status === "partial" ? "Parcial" : m.payment_status === "pending" ? "Pendiente" : "Sin cobro"} · {money(Number(m.amount_paid),m.currency)} de {money(Number(m.total_amount),m.currency)}</small></span><span className="organizer-stock-row-actions"><strong>{money(Number(m.total_amount),m.currency)}</strong>{(m.movement_type === "sale" || m.movement_type === "purchase") && Number(m.amount_paid) < Number(m.total_amount) && <button type="button" className="organizer-text-button" onClick={() => { setSettlementTarget(m); setSettlementForm({ accountId: accounts.find(a => a.currency === m.currency)?.id ?? "", amount: String(Number(m.total_amount)-Number(m.amount_paid)), date: today(), notes: "" }); }}>Registrar {m.movement_type === "sale" ? "cobro" : "pago"}</button>}</span></div>)}</div> : <p className="organizer-overview-empty">Todavía no hay movimientos de stock.</p>}
    </section>}
    {tab === "summary" && <section className="organizer-overview-panel">
      <div className="organizer-section-heading"><div><h5>Resumen del inventario</h5><p>Indicadores calculados con los registros de este espacio.</p></div></div>
      <div className="organizer-work-summary">
        <article><span>Capital aportado</span><strong>{Array.from(capitalByCurrency,([code,value]) => money(value,code)).join(" · ") || money(0,currency)}</strong></article>
        <article><span>Productos</span><strong>{products.length}</strong></article>
        <article><span>Unidades disponibles</span><strong>{totalUnits}</strong></article>
        <article><span>Capital en stock</span><strong>{Array.from(stockValueByCurrency,([code,value]) => money(value,code)).join(" · ") || money(0,currency)}</strong></article>
        <article><span>Ventas del mes</span><strong>{Array.from(salesByCurrency,([code,value]) => money(value,code)).join(" · ") || money(0,currency)}</strong></article>
        <article><span>Dinero cobrado</span><strong>{Array.from(collectedByCurrency,([code,value]) => money(value,code)).join(" · ") || money(0,currency)}</strong></article>
        <article><span>Ganancia bruta estimada</span><strong>{Array.from(grossProfitByCurrency,([code,value]) => money(value,code)).join(" · ") || money(0,currency)}</strong></article>
      </div>
      <p className="organizer-calendar-footnote">El capital aportado se registra como una entrada de financiación, separado de las ventas y de las compras de mercadería. Las ventas y cobros se muestran por separado. Los importes se agrupan por moneda y no se suman entre divisas. Las ganancias son estimaciones con el costo promedio vigente al registrar cada venta.</p>
    </section>}
  </div>;
}
