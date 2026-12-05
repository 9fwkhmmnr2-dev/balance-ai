"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { supabase } from "@/lib/supabase";

type Goal = { id: string; title: string; target_amount: number; currency: string; target_date: string | null; status: string };
type GoalMovement = { goal_id: string; type: "income" | "expense"; amount: number | string; status: string };
type Workspace = { id: string; name: string; workspace_type: string };
type Task = { id: string; title: string; status: "pending" | "in_progress"; priority: "low" | "normal" | "high"; due_date: string | null; workspace_id: string };
type Event = { id: string; title: string; event_type: "income" | "expense"; amount: number; currency: string; due_date: string; workspace_id: string };

const panel: CSSProperties = { background: "var(--card, #111115)", border: "1px solid var(--border, #303038)", borderRadius: 16, padding: 18 };
const muted: CSSProperties = { color: "var(--muted, #9b9ba3)" };
const gold = "#c5ad78";
const optionalTable = (code?: string) => code === "42P01" || code === "PGRST205";
const dateKey = () => { const d = new Date(); return [d.getFullYear(), String(d.getMonth()+1).padStart(2,"0"), String(d.getDate()).padStart(2,"0")].join("-"); };
const money = (amount: number, currency: string) => { try { return new Intl.NumberFormat("es-AR",{style:"currency",currency,maximumFractionDigits:0}).format(amount); } catch { return currency+" "+Math.round(amount).toLocaleString("es-AR"); } };
const dateLabel = (value: string | null) => value ? new Date(value+"T12:00:00").toLocaleDateString("es-AR",{day:"numeric",month:"short"}) : "Sin fecha";

export default function DashboardWorkspaceSummary() {
  const [goals,setGoals] = useState<Goal[]>([]);
  const [goalMovements,setGoalMovements] = useState<GoalMovement[]>([]);
  const [tasks,setTasks] = useState<Task[]>([]);
  const [events,setEvents] = useState<Event[]>([]);
  const [workspaces,setWorkspaces] = useState<Workspace[]>([]);
  const [loading,setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const { data: auth } = await supabase.auth.getUser();
        if (!auth.user) return;
        const userId = auth.user.id;
        const [goalResult, workspaceResult, taskResult, eventResult] = await Promise.all([
          supabase.from("financial_goals").select("id,title,target_amount,currency,target_date,status").eq("user_id",userId).in("status",["active","paused"]).order("updated_at",{ascending:false}).limit(8),
          supabase.from("finance_organizer_workspaces").select("id,name,workspace_type").eq("user_id",userId),
          supabase.from("finance_organizer_tasks").select("id,title,status,priority,due_date,workspace_id").eq("user_id",userId).in("status",["pending","in_progress"]).order("due_date",{ascending:true,nullsFirst:false}).limit(8),
          supabase.from("finance_organizer_calendar_events").select("id,title,event_type,amount,currency,due_date,workspace_id").eq("user_id",userId).eq("status","pending").order("due_date",{ascending:true}).limit(8)
        ]);
        if (goalResult.error && !optionalTable(goalResult.error.code)) throw goalResult.error;
        if (workspaceResult.error && !optionalTable(workspaceResult.error.code)) throw workspaceResult.error;
        if (taskResult.error && !optionalTable(taskResult.error.code)) throw taskResult.error;
        if (eventResult.error && !optionalTable(eventResult.error.code)) throw eventResult.error;
        const goalRows = (goalResult.data ?? []) as Goal[];
        if (active) {
          setGoals(goalRows);
          setWorkspaces((workspaceResult.data ?? []) as Workspace[]);
          setTasks((taskResult.data ?? []) as Task[]);
          setEvents((eventResult.data ?? []) as Event[]);
        }
        if (goalRows.length) {
          const movementResult = await supabase.from("financial_goal_movements").select("goal_id,type,amount,status").eq("user_id",userId).in("goal_id",goalRows.map(goal=>goal.id));
          if (movementResult.error && !optionalTable(movementResult.error.code)) throw movementResult.error;
          if (active) setGoalMovements((movementResult.data ?? []) as GoalMovement[]);
        }
      } catch {
        // El Inicio mantiene disponibles los datos financieros aunque un resumen opcional no esté disponible.
      } finally { if (active) setLoading(false); }
    })();
    return () => { active = false; };
  }, []);

  const savedByGoal = new Map<string,number>();
  goalMovements.filter(row=>row.status==="posted").forEach(row=>savedByGoal.set(row.goal_id,(savedByGoal.get(row.goal_id)??0)+(row.type==="income"?1:-1)*Number(row.amount)));
  const workspaceName = new Map(workspaces.map(workspace=>[workspace.id,workspace.workspace_type==="personal"?"Personal":workspace.name]));
  const today = dateKey();
  const overdue = tasks.filter(task=>task.due_date && task.due_date<today);
  const dueSoon = tasks.filter(task=>task.due_date && task.due_date>=today).slice(0,4);
  const upcomingEvents = events.filter(event=>event.due_date>=today).slice(0,4);
  const withoutDate = tasks.filter(task => !task.due_date);
  const visibleTasks = [...overdue,...dueSoon,...withoutDate].slice(0,4);

  if (loading || (!goals.length && !tasks.length && !events.length)) return null;
  return <section style={{ display:"grid", gap:12, marginTop:14 }}>
    {goals.length>0 && <section style={panel}>
      <div style={{display:"flex",justifyContent:"space-between",gap:10,alignItems:"center",flexWrap:"wrap"}}>
        <div><p style={{...muted,fontSize:10,letterSpacing:1.5,margin:"0 0 5px"}}>PLANIFICACIÓN</p><h3 style={{margin:0,fontSize:18}}>Tus objetivos</h3></div>
        <a href="/planificacion" style={{color:gold,fontSize:12,textDecoration:"none"}}>Ver planificación</a>
      </div>
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(210px,1fr))",gap:12,marginTop:14}}>
        {goals.slice(0,4).map(goal=>{
          const saved=Math.max(0,savedByGoal.get(goal.id)??0), target=Number(goal.target_amount)||0, progress=target>0?Math.min(100,saved/target*100):0;
          return <article key={goal.id} style={{background:"#17171c",border:"1px solid #303038",borderRadius:12,padding:13}}>
            <div style={{display:"flex",justifyContent:"space-between",gap:8}}><strong style={{fontSize:13}}>{goal.title}</strong><small style={muted}>{goal.status==="paused"?"Pausado":"Activo"}</small></div>
            <div style={{height:6,background:"#292930",borderRadius:8,overflow:"hidden",margin:"12px 0 8px"}}><div style={{height:"100%",width:progress+"%",background:gold}} /></div>
            <div style={{display:"flex",justifyContent:"space-between",gap:8,fontSize:12}}><span style={muted}>{money(saved,goal.currency)} aportados</span><strong>{progress.toFixed(0)}%</strong></div>
            <small style={muted}>Meta {money(target,goal.currency)}{goal.target_date?" · "+dateLabel(goal.target_date):""}</small>
          </article>;
        })}
      </div>
    </section>}
    {(tasks.length>0||events.length>0) && <section style={panel}>
      <div style={{display:"flex",justifyContent:"space-between",gap:10,alignItems:"center",flexWrap:"wrap"}}>
        <div><p style={{...muted,fontSize:10,letterSpacing:1.5,margin:"0 0 5px"}}>ORGANIZADOR</p><h3 style={{margin:0,fontSize:18}}>Tu actividad pendiente</h3></div>
        <a href="/organizador" style={{color:gold,fontSize:12,textDecoration:"none"}}>Abrir Organizador</a>
      </div>
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(120px,1fr))",gap:8,marginTop:13}}>
        <div style={{background:"#17171c",borderRadius:10,padding:11}}><small style={muted}>Tareas abiertas</small><strong style={{display:"block",fontSize:22,marginTop:4}}>{tasks.length}</strong></div>
        <div style={{background:"#17171c",borderRadius:10,padding:11}}><small style={muted}>Vencidas</small><strong style={{display:"block",fontSize:22,marginTop:4,color:overdue.length?"#d99a9a":"#eee"}}>{overdue.length}</strong></div>
        <div style={{background:"#17171c",borderRadius:10,padding:11}}><small style={muted}>Compromisos próximos</small><strong style={{display:"block",fontSize:22,marginTop:4}}>{upcomingEvents.length}</strong></div>
      </div>
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(220px,1fr))",gap:14,marginTop:12}}>
        <div><h4 style={{fontSize:13,margin:"0 0 6px"}}>Tareas</h4>{visibleTasks.length?visibleTasks.map(task=><div key={task.id} style={{padding:"8px 0",borderTop:"1px solid #292930"}}><strong style={{fontSize:12}}>{task.title}</strong><small style={{...muted,display:"block",marginTop:3}}>{workspaceName.get(task.workspace_id)??"Organizador"} · {task.status==="in_progress"?"En curso":"Pendiente"} · {dateLabel(task.due_date)}</small></div>):<p style={muted}>No hay tareas próximas.</p>}</div>
        <div><h4 style={{fontSize:13,margin:"0 0 6px"}}>Compromisos</h4>{upcomingEvents.length?upcomingEvents.map(event=><div key={event.id} style={{padding:"8px 0",borderTop:"1px solid #292930"}}><strong style={{fontSize:12}}>{event.title}</strong><small style={{...muted,display:"block",marginTop:3}}>{workspaceName.get(event.workspace_id)??"Organizador"} · {dateLabel(event.due_date)} · {money(Number(event.amount),event.currency)}</small></div>):<p style={muted}>No hay compromisos próximos.</p>}</div>
      </div>
    </section>}
  </section>;
}
