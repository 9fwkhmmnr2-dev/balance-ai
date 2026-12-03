"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";

type Movement = { id: string; type: "income" | "expense"; amount: number; currency: string; movement_date: string; category: string | null };
type Event = { id: string; title: string; event_type: "income" | "expense"; amount: number; currency: string; due_date: string; status: string };
type Budget = { id: string; category: string; amount_limit: number; currency: string };
type Project = { id: string; status: string };
type MonthPoint = { key: string; label: string; income: number; expense: number; net: number };
const today = () => { const d = new Date(); return [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-"); };
const monthStart = (date: Date) => new Date(date.getFullYear(),date.getMonth(),1);
const dateKey = (date: Date) => [date.getFullYear(),String(date.getMonth()+1).padStart(2,"0"),String(date.getDate()).padStart(2,"0")].join("-");
const money = (value:number,currency:string) => { try{return new Intl.NumberFormat("es-AR",{style:"currency",currency,maximumFractionDigits:0}).format(value);}catch{return value.toLocaleString("es-AR")+" "+currency;} };
const monthLabel = (date:Date) => date.toLocaleDateString("es-AR",{month:"short"}).replace(".","");
const addDays = (date:Date,days:number) => {const d=new Date(date);d.setDate(d.getDate()+days);return d;};

export default function OrganizerOverview({ workspaceId, workspaceType }: { workspaceId: string; workspaceType: "personal" | "business" }) {
  const [movements,setMovements]=useState<Movement[]>([]);
  const [events,setEvents]=useState<Event[]>([]);
  const [budgets,setBudgets]=useState<Budget[]>([]);
  const [projects,setProjects]=useState<Project[]>([]);
  const [rulesCount,setRulesCount]=useState(0);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState("");
  const [currency,setCurrency]=useState("ARS");
  const [selectedMonth,setSelectedMonth]=useState(dateKey(monthStart(new Date())));

  const load=useCallback(async()=>{
    setLoading(true);setError("");
    const {data:userData,error:userError}=await supabase.auth.getUser();
    if(userError||!userData.user){setError("No pudimos verificar tu sesión.");setLoading(false);return;}
    const userId=userData.user.id;
    const now=new Date();const from=new Date(now.getFullYear(),now.getMonth()-5,1);
    const start=dateKey(from);const end=dateKey(addDays(now,30));
    const movementQuery = workspaceType === "business"
      ? supabase.from("finance_organizer_business_movements").select("id,type,amount,currency,movement_date,category").eq("user_id",userId).eq("workspace_id",workspaceId).gte("movement_date",start).lte("movement_date",today()).order("movement_date")
      : supabase.from("movements").select("id,type,amount,currency,movement_date,category").eq("user_id",userId).eq("workspace_id",workspaceId).gte("movement_date",start).lte("movement_date",today()).order("movement_date");
    const [movementResult,eventResult,budgetResult,projectResult,ruleResult]=await Promise.all([
      movementQuery,
      supabase.from("finance_organizer_calendar_events").select("id,title,event_type,amount,currency,due_date,status").eq("user_id",userId).eq("workspace_id",workspaceId).eq("status","pending").gte("due_date",today()).lte("due_date",end).order("due_date"),
      supabase.from("finance_organizer_budgets").select("id,category,amount_limit,currency").eq("user_id",userId).eq("workspace_id",workspaceId).eq("month_start",selectedMonth),
      supabase.from("finance_organizer_projects").select("id,status").eq("user_id",userId).eq("workspace_id",workspaceId),
      supabase.from("finance_organizer_recurring_rules").select("id").eq("user_id",userId).eq("workspace_id",workspaceId).eq("is_active",true)
    ]);
    const failed=[movementResult,eventResult,budgetResult,projectResult,ruleResult].find(result=>result.error);
    if(failed){setError("No pudimos consolidar todos los datos del Organizador. "+failed.error!.message);setLoading(false);return;}
    setMovements((movementResult.data??[]) as Movement[]);
    setEvents((eventResult.data??[]) as Event[]);
    setBudgets((budgetResult.data??[]) as Budget[]);
    setProjects((projectResult.data??[]) as Project[]);
    setRulesCount(ruleResult.data?.length??0);
    const currencies=[...new Set((movementResult.data??[]).map((m:any)=>m.currency).concat((eventResult.data??[]).map((e:any)=>e.currency), (budgetResult.data??[]).map((b:any)=>b.currency)))];
    if(currencies.length)setCurrency(current=>currencies.includes(current)?current:currencies[0]);
    setLoading(false);
  },[selectedMonth,workspaceId,workspaceType]);
  useEffect(()=>{void load();},[load]);

  const monthPoints=useMemo(()=>{
    const start=new Date(Number(selectedMonth.slice(0,4)),Number(selectedMonth.slice(5,7))-1,1);
    return Array.from({length:6},(_,i)=>{
      const d=new Date(start.getFullYear(),start.getMonth()-5+i,1);
      const key=dateKey(d);
      const rows=movements.filter(m=>m.currency===currency&&m.movement_date.slice(0,7)===key.slice(0,7));
      const income=rows.filter(m=>m.type==="income").reduce((s,m)=>s+Number(m.amount),0);
      const expense=rows.filter(m=>m.type==="expense").reduce((s,m)=>s+Number(m.amount),0);
      return {key,label:monthLabel(d),income,expense,net:income-expense};
    });
  },[movements,currency,selectedMonth]);
  const monthMovements=useMemo(()=>movements.filter(m=>m.currency===currency&&m.movement_date.slice(0,7)===selectedMonth.slice(0,7)),[movements,currency,selectedMonth]);
  const monthIncome=monthMovements.filter(m=>m.type==="income").reduce((s,m)=>s+Number(m.amount),0);
  const monthExpense=monthMovements.filter(m=>m.type==="expense").reduce((s,m)=>s+Number(m.amount),0);
  const upcoming=events.filter(e=>e.currency===currency);
  const upcomingIncome=upcoming.filter(e=>e.event_type==="income").reduce((s,e)=>s+Number(e.amount),0);
  const upcomingExpense=upcoming.filter(e=>e.event_type==="expense").reduce((s,e)=>s+Number(e.amount),0);
  const budgetRows=budgets.filter(b=>b.currency===currency).map(b=>{
    const spent=monthMovements.filter(m=>m.type==="expense"&&m.category===b.category).reduce((s,m)=>s+Number(m.amount),0);
    return {...b,spent,remaining:Number(b.amount_limit)-spent,percent:Number(b.amount_limit)>0?spent/Number(b.amount_limit)*100:0};
  });
  const maxBar=Math.max(1,...monthPoints.flatMap(p=>[p.income,p.expense]));
  const currencies=[...new Set(movements.map(m=>m.currency).concat(events.map(e=>e.currency),budgets.map(b=>b.currency)))];

  if(loading)return <div className="organizer-state">Preparando tu resumen financiero…</div>;
  return <div className="organizer-overview">
    {error&&<p className="organizer-message organizer-error" role="alert">{error}</p>}
    <div className="organizer-overview-toolbar">
      <div><h4>Panorama financiero</h4><p>Datos registrados y compromisos cargados. Sin estimaciones inventadas.</p></div>
      <div className="organizer-overview-filters">
        <select aria-label="Moneda" value={currency} onChange={e=>setCurrency(e.target.value)}>{currencies.length?currencies.map(c=><option key={c}>{c}</option>):<option>ARS</option>}</select>
        <input aria-label="Mes" type="month" min={dateKey(new Date(new Date().getFullYear(),new Date().getMonth()-5,1)).slice(0,7)} max={dateKey(monthStart(new Date())).slice(0,7)} value={selectedMonth.slice(0,7)} onChange={e=>setSelectedMonth(e.target.value+"-01")}/>
      </div>
    </div>
    <div className="organizer-overview-kpis">
      <article><span>Ingresos del mes</span><strong>{money(monthIncome,currency)}</strong></article>
      <article><span>Gastos del mes</span><strong>{money(monthExpense,currency)}</strong></article>
      <article><span>Balance del mes</span><strong className={monthIncome-monthExpense>=0?"positive":"negative"}>{money(monthIncome-monthExpense,currency)}</strong></article>
    </div>
    <section className="organizer-overview-panel">
      <div className="organizer-section-heading"><div><h5>Evolución de los últimos 6 meses</h5><p>{workspaceType === "business" ? "Ingresos y gastos del registro empresarial." : "Ingresos y gastos reales registrados en Movimientos."}</p></div></div>
      <div className="organizer-overview-chart">
        {monthPoints.map(point=><div className="organizer-overview-month" key={point.key}>
          <div className="organizer-overview-bars"><span title={"Ingresos: "+money(point.income,currency)} style={{height:Math.max(point.income?4:0,point.income/maxBar*100)+"%"}}/><span className="expense" title={"Gastos: "+money(point.expense,currency)} style={{height:Math.max(point.expense?4:0,point.expense/maxBar*100)+"%"}}/></div>
          <small>{point.label}</small><strong>{money(point.net,currency)}</strong>
        </div>)}
      </div>
      <div className="organizer-overview-legend"><span><i/>Ingresos</span><span><i className="expense"/>Gastos</span></div>
    </section>
    <section className="organizer-overview-panel">
      <div className="organizer-section-heading"><div><h5>Próximos 30 días</h5><p>Compromisos pendientes que ya están en tu Calendario.</p></div></div>
      <div className="organizer-overview-kpis compact">
        <article><span>Cobros esperados</span><strong className="positive">{money(upcomingIncome,currency)}</strong></article>
        <article><span>Pagos y gastos</span><strong className="negative">{money(upcomingExpense,currency)}</strong></article>
        <article><span>Compromisos netos</span><strong>{money(upcomingIncome-upcomingExpense,currency)}</strong></article>
      </div>
      {upcoming.length?<div className="organizer-overview-events">{upcoming.sort((a,b)=>a.due_date.localeCompare(b.due_date)).map(event=><div key={event.id}><span>{event.title}<small>{new Date(event.due_date+"T12:00:00").toLocaleDateString("es-AR")}</small></span><strong className={event.event_type==="income"?"positive":"negative"}>{event.event_type==="income"?"+":"−"} {money(Number(event.amount),currency)}</strong></div>)}</div>:<p className="organizer-overview-empty">No hay compromisos pendientes cargados para esta moneda en los próximos 30 días.</p>}
    </section>
    <section className="organizer-overview-panel">
      <div className="organizer-section-heading"><div><h5>Presupuestos del mes</h5><p>{workspaceType === "business" ? "Consumo real por categoría, calculado desde operaciones empresariales." : "Consumo real por categoría, calculado desde Movimientos."}</p></div></div>
      {budgetRows.length? <div className="organizer-overview-budgets">{budgetRows.map(b=><div key={b.id}><div><strong>{b.category}</strong><span>{money(b.spent,currency)} / {money(Number(b.amount_limit),currency)}</span></div><div className="organizer-budget-track"><span className={b.percent>=100?"over":b.percent>=80?"warning":""} style={{width:Math.min(100,Math.max(0,b.percent))+"%"}}/></div><small>{b.remaining>=0?"Disponible: "+money(b.remaining,currency):"Excedido por "+money(Math.abs(b.remaining),currency)}</small></div>)}</div>:<p className="organizer-overview-empty">No hay presupuestos configurados para esta moneda en el mes seleccionado.</p>}
    </section>
    <div className="organizer-overview-footer">
      <article><span>Proyectos activos</span><strong>{projects.filter(p=>p.status==="active").length}</strong></article>
      <article><span>Reglas recurrentes activas</span><strong>{rulesCount}</strong></article>
      <article><span>Compromisos próximos</span><strong>{upcoming.length}</strong></article>
    </div>
    <p className="organizer-calendar-footnote">Las proyecciones suman únicamente cobros y pagos pendientes guardados en Calendario. Las recurrencias no generadas todavía no se cuentan. Cada moneda se analiza por separado; no se realizan conversiones automáticas.</p>
  </div>;
}
