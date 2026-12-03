"use client";

import { type FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useFinanceRecurringRules } from "@/components/recurring-rules-provider";

type EventType = "expense" | "income";
type EventStatus = "pending" | "completed" | "cancelled";
type CalendarEvent = {
  id: string; title: string; event_type: EventType; amount: number; currency: string;
  category: string; due_date: string; status: EventStatus; notes: string | null; completed_at: string | null;
};
const currencyOptions = ["ARS", "USD", "EUR", "BRL", "UYU", "CLP", "MXN"];
const categories = ["General", "Vivienda", "Servicios", "Tarjetas", "Suscripciones", "Impuestos", "Trabajo", "Clientes", "Salario", "Otros"];
function dateKey(date: Date) { return [date.getFullYear(), String(date.getMonth()+1).padStart(2,"0"), String(date.getDate()).padStart(2,"0")].join("-"); }
function startOfWeek(date: Date) { const value=new Date(date.getFullYear(),date.getMonth(),date.getDate()); value.setDate(value.getDate()-((value.getDay()+6)%7)); return value; }
function addDays(date: Date, amount: number) { const value=new Date(date); value.setDate(value.getDate()+amount); return value; }
function formatDate(value: string) { return new Date(value+"T12:00:00").toLocaleDateString("es-AR",{day:"numeric",month:"long",year:"numeric"}); }
function money(amount: number,currency: string) { try{return new Intl.NumberFormat("es-AR",{style:"currency",currency,maximumFractionDigits:2}).format(amount);}catch{return amount.toLocaleString("es-AR")+" "+currency;} }
function getStatus(event: CalendarEvent) { if(event.status==="cancelled")return "Cancelado"; if(event.status==="completed")return event.event_type==="income"?"Cobrado":"Pagado"; if(event.due_date<dateKey(new Date()))return "Vencido"; return "Pendiente"; }
function advanceRuleDate(value: string, startDate: string, frequency: "weekly" | "biweekly" | "monthly" | "yearly") {
 const date = new Date(value + "T12:00:00");
 if (frequency === "weekly") date.setDate(date.getDate() + 7);
 if (frequency === "biweekly") date.setDate(date.getDate() + 14);
 if (frequency === "monthly") { const day = Number(startDate.slice(8,10)); date.setDate(1); date.setMonth(date.getMonth()+1); date.setDate(Math.min(day,new Date(date.getFullYear(),date.getMonth()+1,0).getDate())); }
 if (frequency === "yearly") { const month=Number(startDate.slice(5,7))-1,day=Number(startDate.slice(8,10)); date.setDate(1); date.setFullYear(date.getFullYear()+1); date.setMonth(month); date.setDate(Math.min(day,new Date(date.getFullYear(),month+1,0).getDate())); }
 return dateKey(date);
}

export default function OrganizerCalendar({ workspaceId }: { workspaceId: string }) {\n const { rules: recurringRules } = useFinanceRecurringRules();
 const [events,setEvents]=useState<CalendarEvent[]>([]);
 const [cursor,setCursor]=useState(()=>new Date());
 const [selectedDate,setSelectedDate]=useState(()=>dateKey(new Date()));
 const [view,setView]=useState<"month"|"week">("month");
 const [loading,setLoading]=useState(true);
 const [saving,setSaving]=useState(false);
 const [showForm,setShowForm]=useState(false);
 const [error,setError]=useState("");
 const [notice,setNotice]=useState("");
 const [form,setForm]=useState({title:"",event_type:"expense" as EventType,amount:"",currency:"ARS",category:"General",due_date:dateKey(new Date()),notes:""});
 const range=useMemo(()=>{
  if(view==="week"){const start=startOfWeek(cursor);return {start,end:addDays(start,6)};}
  const first=new Date(cursor.getFullYear(),cursor.getMonth(),1);const start=startOfWeek(first);const last=new Date(cursor.getFullYear(),cursor.getMonth()+1,0);return {start,end:addDays(startOfWeek(last),6)};
 },[cursor,view]);
 const loadEvents=useCallback(async()=>{
  setLoading(true);setError("");
  const {data,error:queryError}=await supabase.from("finance_organizer_calendar_events").select("id,title,event_type,amount,currency,category,due_date,status,notes,completed_at").gte("due_date",dateKey(range.start)).lte("due_date",dateKey(range.end)).eq("workspace_id",workspaceId).order("due_date",{ascending:true});
  if(queryError){setError("No pudimos cargar los compromisos. "+queryError.message);setEvents([]);}else setEvents((data??[]) as CalendarEvent[]);
  setLoading(false);
 },[range,workspaceId]);
 useEffect(()=>{void loadEvents();},[loadEvents]);
 const eventsByDate=useMemo(()=>{const grouped:Record<string,CalendarEvent[]>={};for(const event of events)(grouped[event.due_date]??=[]).push(event);return grouped;},[events]);\n const upcomingRecurring=useMemo(()=>{\n  const result:Array<{id:string;title:string;event_type:EventType;amount:number;currency:string;category:string;due_date:string}> = [];\n  for(const rule of recurringRules){\n   if(!rule.is_active) continue;\n   let due=rule.next_due_date, guard=0;\n   while(due<dateKey(range.start)&&guard<1000){due=advanceRuleDate(due,rule.start_date,rule.frequency);guard++;}\n   while(due<=dateKey(range.end)&&(!rule.end_date||due<=rule.end_date)&&guard<1100){result.push({id:rule.id+"-"+due,title:rule.title,event_type:rule.event_type,amount:Number(rule.amount),currency:rule.currency,category:rule.category,due_date:due});due=advanceRuleDate(due,rule.start_date,rule.frequency);guard++;}\n  }\n  return result.sort((a,b)=>a.due_date.localeCompare(b.due_date));\n },[recurringRules,range]);
 const visibleDates=useMemo(()=>Array.from({length:view==="week"?7:42},(_,i)=>addDays(range.start,i)),[range,view]);
 const selectedEvents=(eventsByDate[selectedDate]??[]).filter(event=>event.status!=="cancelled");
 const summary=useMemo(()=>{const pending=events.filter(e=>e.status==="pending");return {pending:pending.length,overdue:pending.filter(e=>e.due_date<dateKey(new Date())).length};},[events]);
 const changePeriod=(direction:-1|1)=>setCursor(current=>{const next=new Date(current);if(view==="week")next.setDate(next.getDate()+direction*7);else next.setMonth(next.getMonth()+direction);return next;});
 const createEvent=async(event:FormEvent<HTMLFormElement>)=>{
  event.preventDefault();setSaving(true);setError("");setNotice("");
  const {data:userData,error:userError}=await supabase.auth.getUser();
  if(userError||!userData.user){setError("Tu sesión venció. Volvé a iniciar sesión.");setSaving(false);return;}
  const amount=Number(form.amount);
  if(!Number.isFinite(amount)||amount<=0){setError("Ingresá un importe mayor que cero.");setSaving(false);return;}
  const {error:insertError}=await supabase.from("finance_organizer_calendar_events").insert({user_id:userData.user.id,workspace_id:workspaceId,title:form.title.trim(),event_type:form.event_type,amount,currency:form.currency,category:form.category,due_date:form.due_date,notes:form.notes.trim()||null});
  if(insertError)setError("No pudimos guardar el compromiso. "+insertError.message);
  else{setNotice("Compromiso agregado al calendario.");setForm(current=>({...current,title:"",amount:"",notes:""}));setShowForm(false);setSelectedDate(form.due_date);setCursor(new Date(form.due_date+"T12:00:00"));await loadEvents();}
  setSaving(false);
 };
 const updateStatus=async(event:CalendarEvent,status:EventStatus)=>{
  setError("");setNotice("");
  const {error:updateError}=await supabase.from("finance_organizer_calendar_events").update({status,completed_at:status==="completed"?new Date().toISOString():null,updated_at:new Date().toISOString()}).eq("id",event.id);
  if(updateError)setError("No pudimos actualizar el estado. "+updateError.message);
  else{setNotice(status==="completed"?(event.event_type==="income"?"Cobro marcado como recibido.":"Pago marcado como realizado."):"Estado actualizado.");await loadEvents();}
 };
 const deleteEvent=async(id:string)=>{
  const {error:deleteError}=await supabase.from("finance_organizer_calendar_events").delete().eq("id",id);
  if(deleteError)setError("No pudimos eliminar el compromiso. "+deleteError.message);else{setNotice("Compromiso eliminado.");await loadEvents();}
 };
 const title=view==="week"?range.start.toLocaleDateString("es-AR",{day:"numeric",month:"long"})+" – "+range.end.toLocaleDateString("es-AR",{day:"numeric",month:"long",year:"numeric"}):cursor.toLocaleDateString("es-AR",{month:"long",year:"numeric"});
 return <div className="organizer-calendar">
  <div className="organizer-calendar-toolbar"><div><h4>{title}</h4><p>{summary.pending} pendientes · {summary.overdue} vencidos en este período</p></div><div className="organizer-calendar-actions"><div className="organizer-view-switch"><button type="button" className={view==="month"?"active":""} onClick={()=>setView("month")}>Mes</button><button type="button" className={view==="week"?"active":""} onClick={()=>setView("week")}>Semana</button></div><button type="button" className="organizer-primary-button" onClick={()=>{setForm(current=>({...current,due_date:selectedDate}));setShowForm(v=>!v);}}>{showForm?"Cerrar":"Agregar"}</button></div></div>
  {showForm&&<form className="organizer-calendar-form" onSubmit={createEvent}>
   <div className="organizer-calendar-form-heading"><strong>Nuevo compromiso</strong><span>Se guarda como previsto; no crea un movimiento real.</span></div>
   <label>Descripción<input required maxLength={120} value={form.title} onChange={e=>setForm({...form,title:e.target.value})} placeholder="Ej. Alquiler, factura, cobro de cliente"/></label>
   <div className="organizer-form-grid">
    <label>Tipo<select value={form.event_type} onChange={e=>setForm({...form,event_type:e.target.value as EventType,category:e.target.value==="income"?"Clientes":"General"})}><option value="expense">Pago / gasto</option><option value="income">Cobro / ingreso</option></select></label>
    <label>Importe<input required type="number" min="0.01" step="0.01" value={form.amount} onChange={e=>setForm({...form,amount:e.target.value})} placeholder="0,00"/></label>
    <label>Moneda<select value={form.currency} onChange={e=>setForm({...form,currency:e.target.value})}>{currencyOptions.map(c=><option key={c}>{c}</option>)}</select></label>
    <label>Categoría<select value={form.category} onChange={e=>setForm({...form,category:e.target.value})}>{categories.map(c=><option key={c}>{c}</option>)}</select></label>
    <label>Fecha prevista<input required type="date" value={form.due_date} onChange={e=>setForm({...form,due_date:e.target.value})}/></label>
   </div>
   <label>Notas (opcional)<textarea rows={2} maxLength={500} value={form.notes} onChange={e=>setForm({...form,notes:e.target.value})} placeholder="Información adicional"/></label>
   <div className="organizer-calendar-form-footer"><button type="button" className="organizer-secondary-button" onClick={()=>setShowForm(false)}>Cancelar</button><button type="submit" className="organizer-primary-button" disabled={saving}>{saving?"Guardando…":"Guardar compromiso"}</button></div>
  </form>}
  {upcomingRecurring.length>0&&<section style={{margin:"14px 0",padding:14,border:"1px solid #383840",borderRadius:12,background:"#111115"}}><strong style={{color:"#e0ca98"}}>Reglas centrales · próximos vencimientos</strong><p style={{color:"#9b9ba3",fontSize:12,margin:"5px 0 10px"}}>Proyección de tus reglas recurrentes en este período. Al llegar la fecha se genera el movimiento automáticamente; estos avisos no crean compromisos duplicados.</p><div style={{display:"grid",gap:8}}>{upcomingRecurring.map(item=><div key={item.id} style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:10,fontSize:13}}><span><strong>{item.title}</strong><span style={{display:"block",color:"#9b9ba3",fontSize:11}}>{formatDate(item.due_date)} · {item.event_type==="income"?"Ingreso":"Gasto"} · {item.category}</span></span><strong style={{color:item.event_type==="income"?"#9cc9a5":"#d9a0a0"}}>{money(item.amount,item.currency)}</strong></div>)}</div></section>}{error&&<p className="organizer-message organizer-error" role="alert">{error}</p>}{notice&&<p className="organizer-message organizer-success" role="status">{notice}</p>}
  <div className="organizer-calendar-period"><button type="button" aria-label="Período anterior" onClick={()=>changePeriod(-1)}>‹</button><button type="button" onClick={()=>{const now=new Date();setCursor(now);setSelectedDate(dateKey(now));}}>Hoy</button><button type="button" aria-label="Período siguiente" onClick={()=>changePeriod(1)}>›</button></div>
  <div className={"organizer-calendar-grid "+(view==="week"?"week-view":"month-view")}>
   {view==="month"&&["Lun","Mar","Mié","Jue","Vie","Sáb","Dom"].map(day=><div className="organizer-calendar-weekday" key={day}>{day}</div>)}
   {visibleDates.map(date=>{const key=dateKey(date);const dayEvents=eventsByDate[key]??[];const inMonth=date.getMonth()===cursor.getMonth();return <button type="button" key={key} className={"organizer-calendar-day"+(selectedDate===key?" selected":"")+(view==="month"&&!inMonth?" outside":"")+(key===dateKey(new Date())?" today":"")} onClick={()=>{setSelectedDate(key);if(view==="month"&&!inMonth)setCursor(date);}}><span className="organizer-calendar-day-number">{date.getDate()}</span><span className="organizer-calendar-dots">{dayEvents.slice(0,3).map(item=><i key={item.id} className={item.status==="completed"?"done":item.event_type==="income"?"income":"expense"}/>)}</span>{view==="week"&&dayEvents.slice(0,2).map(item=><small key={item.id}>{item.title}</small>)}</button>;})}
  </div>
  <section className="organizer-calendar-events"><div className="organizer-section-heading"><div><h5>{formatDate(selectedDate)}</h5><p>{selectedEvents.length} compromisos programados</p></div><span className="organizer-calendar-legend"><i className="expense"/> Pago <i className="income"/> Cobro</span></div>
   {loading?<div className="organizer-empty">Cargando calendario…</div>:selectedEvents.length===0?<div className="organizer-empty">No hay compromisos para esta fecha.</div>:<div className="organizer-event-list">{selectedEvents.map(event=>{const status=getStatus(event);return <article className="organizer-event-card" key={event.id}><div className={"organizer-event-type "+event.event_type}>{event.event_type==="income"?"Cobro":"Pago"}</div><div className="organizer-event-main"><strong>{event.title}</strong><span>{event.category} · {money(Number(event.amount),event.currency)}</span>{event.notes&&<small>{event.notes}</small>}</div><div className="organizer-event-meta"><span className={"organizer-event-status "+(status==="Vencido"?"overdue":status==="Cancelado"?"cancelled":status==="Pagado"||status==="Cobrado"?"completed":"pending")}>{status}</span>{event.status==="pending"&&<><button type="button" className="organizer-text-button" onClick={()=>void updateStatus(event,"completed")}>{event.event_type==="income"?"Marcar cobrado":"Marcar pagado"}</button><button type="button" className="organizer-delete-event" onClick={()=>void updateStatus(event,"cancelled")}>Cancelar</button></> }{event.status==="completed"&&<button type="button" className="organizer-text-button" onClick={()=>void updateStatus(event,"pending")}>Reabrir</button>}<button type="button" className="organizer-delete-event" onClick={()=>void deleteEvent(event.id)}>Eliminar</button></div></article>;})}</div>}
  </section>
  <p className="organizer-calendar-footnote">El calendario registra compromisos y su estado. Marcar un pago o cobro como realizado no crea ni modifica movimientos o saldos en tus cuentas.</p>
 </div>;
}
