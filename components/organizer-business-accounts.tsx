"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { supabase } from "@/lib/supabase";

type Counterparty = { id: string; name: string; status: string };
type Project = { id: string; title: string; status: string };
type Account = {
  id: string; account_type: "receivable" | "payable"; title: string; reference: string | null;
  amount: number; currency: string; issue_date: string; due_date: string; category: string;
  organizer_client_id: string | null; organizer_supplier_id: string | null; organizer_project_id: string | null;
  status: "open" | "void"; notes: string | null; calendar_event_id: string | null;
};
type Payment = { id: string; account_id: string; amount: number; payment_date: string; notes: string | null };
const currencies = ["ARS", "USD", "EUR", "BRL", "UYU", "CLP", "MXN"];
const today = () => { const d = new Date(); return [d.getFullYear(), String(d.getMonth()+1).padStart(2,"0"), String(d.getDate()).padStart(2,"0")].join("-"); };
const money = (value: number, currency: string) => { try { return new Intl.NumberFormat("es-AR", { style: "currency", currency, maximumFractionDigits: 2 }).format(value); } catch { return value.toLocaleString("es-AR") + " " + currency; } };

export default function OrganizerBusinessAccounts({ workspaceId }: { workspaceId: string }) {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [clients, setClients] = useState<Counterparty[]>([]);
  const [suppliers, setSuppliers] = useState<Counterparty[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [kind, setKind] = useState<"receivable" | "payable">("receivable");
  const [showForm, setShowForm] = useState(false);
  const [paying, setPaying] = useState<Account | null>(null);
  const [editingAccount, setEditingAccount] = useState<Account | null>(null);
  const [expandedHistory, setExpandedHistory] = useState<string | null>(null);
  const [editForm, setEditForm] = useState({ title: "", reference: "", category: "", due_date: "", notes: "" });
  const [form, setForm] = useState({ title: "", reference: "", amount: "", currency: "ARS", issue_date: today(), due_date: today(), category: "General", client: "", supplier: "", project: "", notes: "" });
  const [paymentForm, setPaymentForm] = useState({ amount: "", payment_date: today(), notes: "" });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setLoading(true); setError("");
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) { setError("No pudimos verificar tu sesión."); setLoading(false); return; }
    const [a,p,c,s,pr] = await Promise.all([
      supabase.from("finance_organizer_business_accounts").select("id,account_type,title,reference,amount,currency,issue_date,due_date,category,organizer_client_id,organizer_supplier_id,organizer_project_id,status,notes,calendar_event_id").eq("user_id",auth.user.id).eq("workspace_id",workspaceId).order("due_date"),
      supabase.from("finance_organizer_business_account_payments").select("id,account_id,amount,payment_date,notes").eq("user_id",auth.user.id).eq("workspace_id",workspaceId).order("payment_date",{ascending:false}),
      supabase.from("finance_organizer_clients").select("id,name,status").eq("user_id",auth.user.id).eq("workspace_id",workspaceId).order("name"),
      supabase.from("finance_organizer_suppliers").select("id,name,status").eq("user_id",auth.user.id).eq("workspace_id",workspaceId).order("name"),
      supabase.from("finance_organizer_projects").select("id,title,status").eq("user_id",auth.user.id).eq("workspace_id",workspaceId).order("title"),
    ]);
    const failed=[a,p,c,s,pr].find(x=>x.error);
    if(failed?.error) setError("No pudimos cargar las cuentas pendientes. "+failed.error.message);
    else { setAccounts((a.data??[]) as Account[]); setPayments((p.data??[]) as Payment[]); setClients((c.data??[]) as Counterparty[]); setSuppliers((s.data??[]) as Counterparty[]); setProjects((pr.data??[]) as Project[]); }
    setLoading(false);
  },[workspaceId]);
  useEffect(()=>{ void load(); },[load]);
  useEffect(()=>{ setShowForm(false); setPaying(null); },[workspaceId]);

  const paidByAccount = useMemo(()=>payments.reduce((map,p)=>map.set(p.account_id,(map.get(p.account_id)??0)+Number(p.amount)),new Map<string,number>()),[payments]);
  const activeAccounts = accounts.filter(a=>a.status==="open");
  const getStatus = (a:Account) => { const remaining=Math.max(0,Number(a.amount)-(paidByAccount.get(a.id)??0)); if(remaining<=0) return "Saldada"; if(a.due_date<today()) return "Vencida"; if((paidByAccount.get(a.id)??0)>0) return "Parcial"; return "Pendiente"; };
  const clientNames=new Map(clients.map(c=>[c.id,c.name]));
  const supplierNames=new Map(suppliers.map(s=>[s.id,s.name]));
  const projectNames=new Map(projects.map(p=>[p.id,p.title]));

  const createAccount=async(e:FormEvent<HTMLFormElement>)=>{
    e.preventDefault(); setSaving(true); setError(""); setNotice("");
    const amount=Number(form.amount);
    if(!Number.isFinite(amount)||amount<=0){setError("El importe debe ser mayor que cero.");setSaving(false);return;}
    if(form.due_date<form.issue_date){setError("El vencimiento no puede ser anterior a la fecha de emisión.");setSaving(false);return;}
    const {data:auth}=await supabase.auth.getUser();
    if(!auth.user){setError("Tu sesión venció. Volvé a iniciar sesión.");setSaving(false);return;}
    const {data:created,error:insertError}=await supabase.from("finance_organizer_business_accounts").insert({
      user_id:auth.user.id,workspace_id:workspaceId,account_type:kind,title:form.title.trim(),reference:form.reference.trim()||null,
      amount,currency:form.currency,issue_date:form.issue_date,due_date:form.due_date,category:form.category,
      organizer_client_id:kind==="receivable"?(form.client||null):null,
      organizer_supplier_id:kind==="payable"?(form.supplier||null):null,
      organizer_project_id:form.project||null,notes:form.notes.trim()||null
    }).select("id").single();
    if(insertError){setError("No pudimos guardar el registro. "+insertError.message);setSaving(false);return;}
    const {data:calendarEvent,error:calendarError}=await supabase.from("finance_organizer_calendar_events").insert({
      user_id:auth.user.id,workspace_id:workspaceId,title:(kind==="receivable"?"Cobro: ":"Pago: ")+form.title.trim(),
      event_type:kind==="receivable"?"income":"expense",amount,currency:form.currency,category:form.category,
      due_date:form.due_date,status:"pending",notes:"Vinculado al seguimiento de cuentas empresariales. No crea un movimiento automáticamente."
    }).select("id").single();
    let calendarLinkFailed=Boolean(calendarError);
    if(calendarEvent?.id){
      const {error:linkError}=await supabase.from("finance_organizer_business_accounts").update({calendar_event_id:calendarEvent.id}).eq("id",created.id).eq("workspace_id",workspaceId);
      calendarLinkFailed=Boolean(linkError);
    }
    setForm({title:"",reference:"",amount:"",currency:"ARS",issue_date:today(),due_date:today(),category:"General",client:"",supplier:"",project:"",notes:""});
    setShowForm(false);
    setNotice(calendarLinkFailed?"Registro guardado. No se pudo vincular el recordatorio en Calendario; podés agregarlo manualmente.":"Registro guardado y vinculado al Calendario. No se creó ningún movimiento de dinero.");
    await load(); setSaving(false);
  };

  const startEdit=(account:Account)=>{setEditingAccount(account);setEditForm({title:account.title,reference:account.reference??"",category:account.category,due_date:account.due_date,notes:account.notes??""});setPaying(null);setError("");setNotice("");};
  const saveEdit=async(e:FormEvent<HTMLFormElement>)=>{
    e.preventDefault();if(!editingAccount)return;setSaving(true);setError("");setNotice("");
    if(!editForm.title.trim()){setError("El concepto es obligatorio.");setSaving(false);return;}
    if(editForm.due_date<editingAccount.issue_date){setError("El vencimiento no puede ser anterior a la emisión.");setSaving(false);return;}
    const {data:auth}=await supabase.auth.getUser();
    if(!auth.user){setError("Tu sesión venció. Volvé a iniciar sesión.");setSaving(false);return;}
    const {error:updateError}=await supabase.from("finance_organizer_business_accounts").update({
      title:editForm.title.trim(),reference:editForm.reference.trim()||null,category:editForm.category.trim()||"General",due_date:editForm.due_date,notes:editForm.notes.trim()||null,updated_at:new Date().toISOString()
    }).eq("id",editingAccount.id).eq("user_id",auth.user.id).eq("workspace_id",workspaceId).eq("status","open");
    if(updateError){setError("No pudimos actualizar el registro. "+updateError.message);setSaving(false);return;}
    if(editingAccount.calendar_event_id){
      const {error:calendarUpdateError}=await supabase.from("finance_organizer_calendar_events").update({
        title:(editingAccount.account_type==="receivable"?"Cobro: ":"Pago: ")+editForm.title.trim(),category:editForm.category.trim()||"General",due_date:editForm.due_date,
        notes:"Vinculado al seguimiento de cuentas empresariales. No crea un movimiento automáticamente."
      }).eq("id",editingAccount.calendar_event_id).eq("workspace_id",workspaceId);
      if(calendarUpdateError)setNotice("Cuenta actualizada, pero no se pudo actualizar su recordatorio en Calendario.");
      else setNotice("Cuenta y recordatorio actualizados.");
    }else setNotice("Cuenta actualizada.");
    setEditingAccount(null);await load();setSaving(false);
  };
  const voidAccount=async(account:Account)=>{
    const hasPayments=payments.some(payment=>payment.account_id===account.id);
    if(hasPayments){setError("Este registro ya tiene pagos asociados. Para conservar el historial, no se puede anular desde acá.");return;}
    if(!window.confirm("¿Anular este registro? Se conservará en la base de datos y dejará de figurar como pendiente."))return;
    setSaving(true);setError("");setNotice("");
    const {data:auth}=await supabase.auth.getUser();
    if(!auth.user){setError("Tu sesión venció. Volvé a iniciar sesión.");setSaving(false);return;}
    const {error:voidError}=await supabase.from("finance_organizer_business_accounts").update({status:"void",updated_at:new Date().toISOString()}).eq("id",account.id).eq("user_id",auth.user.id).eq("workspace_id",workspaceId).eq("status","open");
    if(voidError)setError("No pudimos anular el registro. "+voidError.message);
    else{
      if(account.calendar_event_id)await supabase.from("finance_organizer_calendar_events").update({status:"cancelled"}).eq("id",account.calendar_event_id).eq("workspace_id",workspaceId);
      setNotice("Registro anulado. Se conservó el historial y se canceló su recordatorio vinculado.");await load();
    }
    setSaving(false);
  };

  const addPayment=async(e:FormEvent<HTMLFormElement>)=>{
    e.preventDefault(); if(!paying)return; setSaving(true);setError("");setNotice("");
    const amount=Number(paymentForm.amount);
    const remaining=Number(paying.amount)-(paidByAccount.get(paying.id)??0);
    if(!Number.isFinite(amount)||amount<=0||amount>remaining+0.000001){setError("Ingresá un importe válido que no supere el saldo pendiente.");setSaving(false);return;}
    const {data:auth}=await supabase.auth.getUser();
    if(!auth.user){setError("Tu sesión venció. Volvé a iniciar sesión.");setSaving(false);return;}
    const {error:insertError}=await supabase.from("finance_organizer_business_account_payments").insert({
      account_id:paying.id,user_id:auth.user.id,workspace_id:workspaceId,amount,payment_date:paymentForm.payment_date,notes:paymentForm.notes.trim()||null
    });
    if(insertError)setError("No pudimos registrar el cobro o pago. "+insertError.message);
    else {setPaying(null);setPaymentForm({amount:"",payment_date:today(),notes:""});setNotice("Pago parcial registrado en el seguimiento. No se creó un movimiento; registralo por separado cuando quieras reflejarlo en operaciones.");await load();}
    setSaving(false);
  };

  if(loading)return <div className="organizer-state">Cargando cuentas por cobrar y pagar…</div>;
  return <div className="organizer-business-operations">
    <div className="organizer-work-toolbar"><div><h4>Cuentas por cobrar y por pagar</h4><p>Facturas, compromisos, vencimientos y pagos parciales del espacio empresarial.</p></div>
      <div className="organizer-calendar-actions"><button type="button" className="organizer-primary-button" onClick={()=>setShowForm(v=>!v)}>{showForm?"Cerrar":"Nuevo registro"}</button></div>
    </div>
    {error&&<p className="organizer-message organizer-error" role="alert">{error}</p>}
    {notice&&<p className="organizer-message organizer-success" role="status">{notice}</p>}
    {showForm&&<form className="organizer-calendar-form" onSubmit={createAccount}>
      <div className="organizer-calendar-form-heading"><strong>Nuevo compromiso comercial</strong><span>El registro genera un recordatorio en Calendario, pero no altera saldos ni crea movimientos.</span></div>
      <div className="organizer-form-grid">
        <label>Tipo<select value={kind} onChange={e=>setKind(e.target.value as "receivable"|"payable")}><option value="receivable">Cuenta por cobrar</option><option value="payable">Cuenta por pagar</option></select></label>
        <label>Concepto<input required maxLength={160} value={form.title} onChange={e=>setForm(v=>({...v,title:e.target.value}))} placeholder={kind==="receivable"?"Ej. Servicio de diseño":"Ej. Alquiler del local"}/></label>
        <label>Referencia (opcional)<input maxLength={80} value={form.reference} onChange={e=>setForm(v=>({...v,reference:e.target.value}))} placeholder="Factura, comprobante…"/></label>
        <label>Importe<input required type="number" min="0.01" step="0.01" value={form.amount} onChange={e=>setForm(v=>({...v,amount:e.target.value}))}/></label>
        <label>Moneda<select value={form.currency} onChange={e=>setForm(v=>({...v,currency:e.target.value}))}>{currencies.map(c=><option key={c}>{c}</option>)}</select></label>
        <label>Fecha de emisión<input required type="date" value={form.issue_date} onChange={e=>setForm(v=>({...v,issue_date:e.target.value}))}/></label>
        <label>Vencimiento<input required type="date" value={form.due_date} onChange={e=>setForm(v=>({...v,due_date:e.target.value}))}/></label>
        <label>Categoría<input maxLength={80} value={form.category} onChange={e=>setForm(v=>({...v,category:e.target.value}))}/></label>
        {kind==="receivable"?<label>Cliente (opcional)<select value={form.client} onChange={e=>setForm(v=>({...v,client:e.target.value}))}><option value="">Sin cliente</option>{clients.filter(c=>c.status==="active").map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>:<label>Proveedor (opcional)<select value={form.supplier} onChange={e=>setForm(v=>({...v,supplier:e.target.value}))}><option value="">Sin proveedor</option>{suppliers.filter(s=>s.status==="active").map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>}
        <label>Proyecto (opcional)<select value={form.project} onChange={e=>setForm(v=>({...v,project:e.target.value}))}><option value="">Sin proyecto</option>{projects.filter(p=>p.status==="active"||p.status==="paused").map(p=><option key={p.id} value={p.id}>{p.title}</option>)}</select></label>
      </div>
      <label>Notas (opcional)<textarea rows={2} value={form.notes} onChange={e=>setForm(v=>({...v,notes:e.target.value}))}/></label>
      <div className="organizer-calendar-form-footer"><button type="button" className="organizer-secondary-button" onClick={()=>setShowForm(false)}>Cancelar</button><button className="organizer-primary-button" disabled={saving}>{saving?"Guardando…":"Guardar registro"}</button></div>
    </form>}
    {editingAccount&&<form className="organizer-calendar-form" onSubmit={saveEdit}>
      <div className="organizer-calendar-form-heading"><strong>Editar registro</strong><span>El importe original y la moneda quedan bloqueados para preservar los pagos ya registrados.</span></div>
      <div className="organizer-form-grid">
        <label>Concepto<input required maxLength={160} value={editForm.title} onChange={e=>setEditForm(v=>({...v,title:e.target.value}))}/></label>
        <label>Referencia<input maxLength={80} value={editForm.reference} onChange={e=>setEditForm(v=>({...v,reference:e.target.value}))}/></label>
        <label>Categoría<input maxLength={80} value={editForm.category} onChange={e=>setEditForm(v=>({...v,category:e.target.value}))}/></label>
        <label>Vencimiento<input required type="date" min={editingAccount.issue_date} value={editForm.due_date} onChange={e=>setEditForm(v=>({...v,due_date:e.target.value}))}/></label>
      </div>
      <label>Notas<textarea rows={2} value={editForm.notes} onChange={e=>setEditForm(v=>({...v,notes:e.target.value}))}/></label>
      <div className="organizer-calendar-form-footer"><button type="button" className="organizer-secondary-button" onClick={()=>setEditingAccount(null)}>Cancelar</button><button className="organizer-primary-button" disabled={saving}>{saving?"Guardando…":"Guardar cambios"}</button></div>
    </form>}
    {paying&&<form className="organizer-calendar-form" onSubmit={addPayment}>
      <div className="organizer-calendar-form-heading"><strong>Registrar pago o cobro parcial</strong><span>{paying.title} · Pendiente: {money(Math.max(0,Number(paying.amount)-(paidByAccount.get(paying.id)??0)),paying.currency)}</span></div>
      <div className="organizer-form-grid"><label>Importe recibido o pagado<input required type="number" min="0.01" step="0.01" value={paymentForm.amount} onChange={e=>setPaymentForm(v=>({...v,amount:e.target.value}))}/></label><label>Fecha<input required type="date" value={paymentForm.payment_date} onChange={e=>setPaymentForm(v=>({...v,payment_date:e.target.value}))}/></label></div>
      <label>Nota (opcional)<input maxLength={160} value={paymentForm.notes} onChange={e=>setPaymentForm(v=>({...v,notes:e.target.value}))}/></label>
      <div className="organizer-calendar-form-footer"><button type="button" className="organizer-secondary-button" onClick={()=>setPaying(null)}>Cancelar</button><button className="organizer-primary-button" disabled={saving}>{saving?"Guardando…":"Guardar pago / cobro"}</button></div>
    </form>}
    <div className="organizer-work-summary">
      <article><span>Por cobrar</span><strong>{activeAccounts.filter(a=>a.account_type==="receivable"&&getStatus(a)!=="Saldada").length}</strong></article>
      <article><span>Por pagar</span><strong>{activeAccounts.filter(a=>a.account_type==="payable"&&getStatus(a)!=="Saldada").length}</strong></article>
      <article><span>Vencidas</span><strong>{activeAccounts.filter(a=>getStatus(a)==="Vencida").length}</strong></article>
    </div>
    {(["receivable","payable"] as const).map(type=><section className="organizer-business-ledger" key={type}>
      <div className="organizer-section-heading"><div><h5>{type==="receivable"?"Cuentas por cobrar":"Cuentas por pagar"}</h5><p>{type==="receivable"?"Importes que tus clientes o contactos todavía deben.":"Compromisos que todavía tenés pendientes con proveedores."}</p></div></div>
      {accounts.filter(a=>a.account_type===type&&a.status==="open").length?<div className="organizer-work-ledger">{accounts.filter(a=>a.account_type===type&&a.status==="open").map(a=>{
        const paid=paidByAccount.get(a.id)??0,remaining=Math.max(0,Number(a.amount)-paid),status=getStatus(a);
        const counterparty=a.organizer_client_id?clientNames.get(a.organizer_client_id):a.organizer_supplier_id?supplierNames.get(a.organizer_supplier_id):null;
        return <div className="organizer-business-account-row" key={a.id}>
          <div className="organizer-business-account-main"><span><strong>{a.title}</strong><small>{counterparty?counterparty+" · ":""}{a.organizer_project_id?(projectNames.get(a.organizer_project_id)??"Proyecto")+" · ":""}Vence {new Date(a.due_date+"T12:00:00").toLocaleDateString("es-AR")} · {a.reference??"Sin referencia"} · {status}{paid>0?" · Abonado: "+money(paid,a.currency):""}</small><small>Original: {money(Number(a.amount),a.currency)} · Pendiente: {money(remaining,a.currency)}</small></span>
            <div className="organizer-calendar-actions">
              {remaining>0&&<button type="button" className="organizer-text-button" onClick={()=>{setPaying(a);setPaymentForm({amount:"",payment_date:today(),notes:""});}}>Registrar pago</button>}
              <button type="button" className="organizer-text-button" onClick={()=>startEdit(a)}>Editar</button>
              <button type="button" className="organizer-text-button" disabled={saving} onClick={()=>void voidAccount(a)}>Anular</button>
              <button type="button" className="organizer-text-button" onClick={()=>setExpandedHistory(current=>current===a.id?null:a.id)}>{expandedHistory===a.id?"Ocultar historial":"Historial ("+payments.filter(p=>p.account_id===a.id).length+")"}</button>
            </div>
          </div>
          {expandedHistory===a.id&&<div className="organizer-account-payment-history"><strong>Historial de pagos</strong>{payments.filter(p=>p.account_id===a.id).length?payments.filter(p=>p.account_id===a.id).map(payment=><div key={payment.id}><span>{new Date(payment.payment_date+"T12:00:00").toLocaleDateString("es-AR")}{payment.notes?" · "+payment.notes:""}</span><strong>{money(Number(payment.amount),a.currency)}</strong></div>):<p className="organizer-overview-empty">Todavía no hay pagos registrados.</p>}</div>}
        </div>;
      })}</div>:<p className="organizer-overview-empty">No hay registros activos en esta sección.</p>}
    </section>)}
    <p className="organizer-calendar-footnote">El seguimiento de pagos parciales no crea ingresos ni gastos en Operaciones empresariales. Para reflejar dinero efectivamente recibido o pagado, registrá el movimiento por separado y así evitamos duplicaciones.</p>
  </div>;
}
