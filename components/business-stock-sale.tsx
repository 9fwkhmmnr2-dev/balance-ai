"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { supabase } from "@/lib/supabase";
import "./business-stock-sale.css";

type Workspace = { id: string; workspace_type: string; business_profile: string | null };
type Product = { id: string; name: string };
type Variant = { id: string; product_id: string; model: string | null; color: string | null; size: string | null; quantity: number; average_cost: number; sale_price: number; currency: string };
type Account = { id: string; name: string; currency: string };
type SaleResult = { total: number; profit: number; unitProfit: number; costPerUnit: number; salePricePerUnit: number; currency: string; product: string; quantity: number };

const todayKey = () => {
  const date = new Date();
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
};
const money = (amount: number, currency: string) => {
  try { return new Intl.NumberFormat("es-AR", { style: "currency", currency, maximumFractionDigits: 2 }).format(amount); }
  catch { return currency + " " + amount.toLocaleString("es-AR"); }
};

export default function BusinessStockSale() {
  const [workspaceId, setWorkspaceId] = useState("");
  const [products, setProducts] = useState<Product[]>([]);
  const [variants, setVariants] = useState<Variant[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [variantId, setVariantId] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [date, setDate] = useState(todayKey());
  const [accountId, setAccountId] = useState("");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [result, setResult] = useState<SaleResult | null>(null);

  useEffect(() => {
    let active = true;
    void (async () => {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) { if (active) setLoading(false); return; }
      const [{ data: preference }, { data: accountRows }] = await Promise.all([
        supabase.from("finance_organizer_preferences").select("active_workspace_id").eq("user_id", auth.user.id).maybeSingle(),
        supabase.from("financial_accounts").select("id,name,currency").eq("user_id", auth.user.id).eq("is_archived", false).order("name"),
      ]);
      if (!active) return;
      setAccounts((accountRows ?? []) as Account[]);
      if (!preference?.active_workspace_id) { setLoading(false); return; }
      const { data: workspace } = await supabase.from("finance_organizer_workspaces").select("id,workspace_type,business_profile").eq("id", preference.active_workspace_id).eq("user_id", auth.user.id).maybeSingle();
      if (!active || !workspace || workspace.workspace_type !== "business" || !["venture", "company"].includes(workspace.business_profile ?? "")) { setLoading(false); return; }
      const currentWorkspace = workspace as Workspace;
      const [{ data: productRows, error: productError }, { data: variantRows, error: variantError }] = await Promise.all([
        supabase.from("finance_organizer_stock_products").select("id,name").eq("workspace_id", currentWorkspace.id).eq("status", "active").order("name"),
        supabase.from("finance_organizer_stock_variants").select("id,product_id,model,color,size,quantity,average_cost,sale_price,currency").eq("workspace_id", currentWorkspace.id).order("created_at"),
      ]);
      if (!active) return;
      if (productError || variantError) setError("No pudimos cargar el inventario para registrar ventas.");
      setWorkspaceId(currentWorkspace.id);
      setProducts((productRows ?? []) as Product[]);
      setVariants((variantRows ?? []) as Variant[]);
      setLoading(false);
    })();
    return () => { active = false; };
  }, []);

  const productNames = useMemo(() => new Map(products.map(product => [product.id, product.name])), [products]);
  const selectedVariant = variants.find(variant => variant.id === variantId) ?? null;
  const selectedAccount = accounts.find(account => account.id === accountId) ?? null;
  const units = Math.floor(Number(quantity));
  const total = selectedVariant && Number.isFinite(units) && units > 0 ? units * Number(selectedVariant.sale_price) : 0;
  const profit = selectedVariant && Number.isFinite(units) && units > 0 ? units * (Number(selectedVariant.sale_price) - Number(selectedVariant.average_cost)) : 0;
  const availableVariants = variants.filter(variant => Number(variant.quantity) > 0);
  const variantLabel = (variant: Variant) => [
    productNames.get(variant.product_id) ?? "Producto",
    variant.model,
    variant.color,
    variant.size ? "Talle " + variant.size : null,
  ].filter(Boolean).join(" · ");

  async function submitSale(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!workspaceId || !selectedVariant || !selectedAccount || !Number.isInteger(units) || units < 1 || units > Number(selectedVariant.quantity) || selectedAccount.currency !== selectedVariant.currency || !date || date > todayKey() || total <= 0) {
      setError("Revisá el producto, la cantidad disponible, la fecha y la cuenta en la misma moneda.");
      return;
    }
    setSaving(true); setError(""); setNotice(""); setResult(null);
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) { setError("Tu sesión venció. Volvé a iniciar sesión."); setSaving(false); return; }

    const { data: stockMovement, error: stockError } = await supabase.from("finance_organizer_stock_movements").insert({
      user_id: auth.user.id,
      workspace_id: workspaceId,
      product_id: selectedVariant.product_id,
      variant_id: selectedVariant.id,
      movement_type: "sale",
      quantity: units,
      unit_cost: Number(selectedVariant.average_cost),
      unit_price: Number(selectedVariant.sale_price),
      total_amount: total,
      amount_paid: 0,
      payment_status: "pending",
      currency: selectedVariant.currency,
      movement_date: date,
      notes: null,
    }).select("id").single();

    if (stockError || !stockMovement) {
      setError(stockError?.message === "Insufficient stock" ? "No hay unidades suficientes para esa venta." : "No pudimos registrar la venta. " + (stockError?.message ?? ""));
      setSaving(false);
      return;
    }

    setVariants(current => current.map(variant => variant.id === selectedVariant.id ? { ...variant, quantity: Number(variant.quantity) - units } : variant));

    const { error: settlementError } = await supabase.from("finance_organizer_stock_settlements").insert({
      stock_movement_id: stockMovement.id,
      user_id: auth.user.id,
      workspace_id: workspaceId,
      account_id: selectedAccount.id,
      settlement_type: "income",
      amount: total,
      currency: selectedVariant.currency,
      settlement_date: date,
    });

    window.dispatchEvent(new Event("finance:stock-saved"));
    if (settlementError) {
      setError("La venta y el descuento de stock quedaron registrados, pero no pudimos acreditar el cobro. Revisá el cobro pendiente en Stock antes de volver a registrar esta venta.");
    } else {
      setResult({ total, profit, unitProfit: Number(selectedVariant.sale_price) - Number(selectedVariant.average_cost), costPerUnit: Number(selectedVariant.average_cost), salePricePerUnit: Number(selectedVariant.sale_price), currency: selectedVariant.currency, product: variantLabel(selectedVariant), quantity: units });
      setNotice("Venta registrada. El cobro se acreditó en la cuenta y el inventario se actualizó.");
      setVariantId("");
      setQuantity("1");
      setAccountId("");
      window.dispatchEvent(new Event("finance:movement-saved"));
    }
    setSaving(false);
  }

  if (loading || !workspaceId) return null;
  if (products.length === 0) return null;

  return (
    <section className="stock-sale-tool">
      <div className="stock-sale-tool-heading">
        <div><p className="eyebrow">OPERACIÓN COMERCIAL</p><h2>Registrar venta</h2><p>El total, el cobro y la ganancia se calculan con los precios de Stock.</p></div>
        {availableVariants.length > 0 && <button type="button" className="stock-sale-toggle" onClick={() => { setOpen(value => !value); setError(""); }}>{open ? "Cerrar" : "Nueva venta"}</button>}
      </div>
      {availableVariants.length === 0 && <p className="stock-sale-empty">No hay unidades disponibles para vender.</p>}
      {open && availableVariants.length > 0 && <form className="stock-sale-form" onSubmit={submitSale}>
        <div className="stock-sale-grid">
          <label>Producto y variante<select required value={variantId} onChange={event => { const next = variants.find(item => item.id === event.target.value); setVariantId(event.target.value); setAccountId(accounts.find(account => account.currency === next?.currency)?.id ?? ""); setResult(null); }}><option value="">Seleccionar producto</option>{availableVariants.map(variant => <option key={variant.id} value={variant.id}>{variantLabel(variant)} · {variant.quantity} disponibles</option>)}</select></label>
          <label>Cantidad<input required type="number" min="1" max={selectedVariant?.quantity ?? undefined} step="1" value={quantity} onChange={event => { setQuantity(event.target.value); setResult(null); }} /></label>
          <label>Fecha<input required type="date" max={todayKey()} value={date} onChange={event => setDate(event.target.value)} /></label>
          <label>Cuenta que recibe el cobro<select required value={accountId} onChange={event => setAccountId(event.target.value)}><option value="">Seleccionar cuenta</option>{accounts.filter(account => account.currency === selectedVariant?.currency).map(account => <option key={account.id} value={account.id}>{account.name} · {account.currency}</option>)}</select></label>
        </div>
        <div className="stock-sale-calculation">
          {selectedVariant && <div className="stock-sale-unit-prices"><span>Costo por unidad: {money(Number(selectedVariant.average_cost), selectedVariant.currency)}</span><span>Venta por unidad: {money(Number(selectedVariant.sale_price), selectedVariant.currency)}</span></div>}
          <div className="stock-sale-total"><span>Total cobrado</span><strong>{money(total, selectedVariant?.currency ?? "ARS")}</strong></div>
          <div className="stock-sale-total"><span>Ganancia bruta total</span><strong className={profit >= 0 ? "is-positive" : "is-negative"}>{money(profit, selectedVariant?.currency ?? "ARS")}</strong></div>
          <div className="stock-sale-unit-profit"><span>Ganancia por unidad</span><strong className={profit >= 0 ? "is-positive" : "is-negative"}>{money(selectedVariant ? Number(selectedVariant.sale_price) - Number(selectedVariant.average_cost) : 0, selectedVariant?.currency ?? "ARS")}</strong></div>
        </div>
        {error && <p className="stock-sale-error" role="alert">{error}</p>}
        <div className="stock-sale-actions"><button type="submit" disabled={saving || !selectedVariant || !accountId || total <= 0}>{saving ? "Registrando…" : "Confirmar venta"}</button></div>
      </form>}
      {notice && <p className="stock-sale-notice" role="status">{notice}</p>}
      {result && <div className="stock-sale-result"><strong>{result.product} · {result.quantity} u.</strong><div className="stock-sale-result-unit-prices"><span>Costo por unidad: {money(result.costPerUnit, result.currency)}</span><span>Venta por unidad: {money(result.salePricePerUnit, result.currency)}</span></div><div className="stock-sale-result-main"><span>Total cobrado</span><b>{money(result.total, result.currency)}</b></div><div className="stock-sale-result-main"><span>Ganancia bruta total</span><b className={result.profit >= 0 ? "is-positive" : "is-negative"}>{money(result.profit, result.currency)}</b></div><div className="stock-sale-result-unit-profit"><span>Ganancia por unidad</span><b className={result.unitProfit >= 0 ? "is-positive" : "is-negative"}>{money(result.unitProfit, result.currency)}</b></div></div>}
      {error && !open && <p className="stock-sale-error" role="alert">{error}</p>}
    </section>
  );
}
