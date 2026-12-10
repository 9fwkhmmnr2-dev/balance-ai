"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import styles from "./home-quick-access.module.css";

type PanelKey = "list" | "activity" | "calendar" | "news";
type BasketItem = { id: number; name: string; quantity: number; unit: string; store: string; lineTotal: number };
type Basket = { id: string; name: string; currency: string; items: BasketItem[]; total: number; created_at: string; captured_at?: string };
type MovementRow = { id: string; account_id: string | null; type: "income" | "expense"; amount: number; currency: string; movement_date: string; description: string; category: string; created_at?: string; voided_at?: string | null };
type TransferRow = { id: string; from_account_id: string; to_account_id: string; amount: number; currency: string; created_at: string };
type AccountRow = { id: string; name: string };
type TaskRow = { id: string; title: string; due_date: string | null; status: string };
type EventRow = { id: string; title: string; event_type: "income" | "expense"; amount: number; currency: string; category: string; due_date: string; status: string };
type NotificationRow = { id: string; title: string; body: string; severity: string; status: string; source_module: string | null; created_at: string };
type ActivityItem = { id: string; kind: "movement" | "transfer"; title: string; detail: string; amount: number; currency: string; date: string; positive?: boolean };
type NotificationPreferences = { in_app_enabled?: boolean; module_preferences?: Record<string, boolean> };
const defaultNotificationModules: Record<string, boolean> = { objectives: true, accounts: true, movements: true, savings: true, operations: true, organizer: true, system: true };
function notificationModuleKey(source: string | null) {
  const value = (source ?? "system").toLocaleLowerCase();
  if (value.includes("goal") || value.includes("objet")) return "objectives";
  if (value.includes("account") || value.includes("cuenta")) return "accounts";
  if (value.includes("movement") || value.includes("movim")) return "movements";
  if (value.includes("saving") || value.includes("ahorro")) return "savings";
  if (value.includes("operation") || value.includes("operac")) return "operations";
  if (value.includes("organizer") || value.includes("organiz")) return "organizer";
  return "system";
}
function notificationSourceLabel(source: string | null) {
  const value = (source ?? "system").toLocaleLowerCase();
  if (value.includes("goal") || value.includes("objet")) return "Objetivos";
  if (value.includes("account") || value.includes("cuenta")) return "Mis cuentas";
  if (value.includes("movement") || value.includes("movim")) return "Movimientos";
  if (value.includes("saving") || value.includes("ahorro") || value.includes("basket") || value.includes("canasta")) return "Canasta";
  if (value.includes("operation") || value.includes("operac")) return "Operaciones";
  if (value.includes("organizer") || value.includes("organiz")) return "Organizador";
  if (value.includes("algorithm") || value.includes("algorit")) return "FINANCE.TRACK";
  return "Cuenta y sistema";
}

const todayKey = () => {
  const now = new Date();
  return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, "0"), String(now.getDate()).padStart(2, "0")].join("-");
};
const money = (amount: number, currency: string) => {
  try { return new Intl.NumberFormat("es-AR", { style: "currency", currency, maximumFractionDigits: 2 }).format(amount); }
  catch { return currency + " " + amount.toLocaleString("es-AR"); }
};
const dateLabel = (value: string) => new Date(value.length === 10 ? value + "T12:00:00" : value).toLocaleDateString("es-AR", { day: "numeric", month: "short" });
const sameBasketContents = (a: Basket, b: Basket) => {
  const key = (item: BasketItem) => item.name.trim().toLocaleLowerCase() + "|" + item.quantity + "|" + item.unit;
  const left = a.items.map(key).sort();
  const right = b.items.map(key).sort();
  return left.length === right.length && left.every((value, index) => value === right[index]);
};

function AccessIcon({ name }: { name: PanelKey }) {
  if (name === "list") return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 6h12M8 12h12M8 18h12M3.5 6h.01M3.5 12h.01M3.5 18h.01" /></svg>;
  if (name === "activity") return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h16v16H4zM8 8h8M8 12h8M8 16h5" /></svg>;
  if (name === "calendar") return <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M7 3v4M17 3v4M3 10h18M8 14h3M8 17h3" /></svg>;
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h16v16H4zM8 8h8M8 12h8M8 16h5" /><path d="M7 2v4M17 2v4" /></svg>;
}

export default function HomeQuickAccess() {
  const [active, setActive] = useState<PanelKey | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [baskets, setBaskets] = useState<Basket[]>([]);
  const [activities, setActivities] = useState<ActivityItem[]>([]);
  const [tasks, setTasks] = useState<TaskRow[]>([]);
  const [events, setEvents] = useState<EventRow[]>([]);
  const [notifications, setNotifications] = useState<NotificationRow[]>([]);
  const [notificationsEnabled, setNotificationsEnabled] = useState(true);
  const [modulePreferences, setModulePreferences] = useState<Record<string, boolean>>(defaultNotificationModules);
  const [markingId, setMarkingId] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const [{ data: auth, error: authError }, { data: session }] = await Promise.all([supabase.auth.getUser(), supabase.auth.getSession()]);
      if (authError || !auth.user) throw new Error("Tu sesión no está disponible.");
      const userId = auth.user.id;
      const token = session.session?.access_token ?? "";
      const today = todayKey();
      const [accountResult, movementResult, transferResult, taskResult, eventResult, notificationResult, basketResponse, preferenceResponse] = await Promise.all([
        supabase.from("financial_accounts").select("id,name").eq("user_id", userId),
        supabase.from("movements").select("id,account_id,type,amount,currency,movement_date,description,category,created_at,voided_at").eq("user_id", userId).is("voided_at", null).order("movement_date", { ascending: false }).limit(8),
        supabase.from("account_transfers").select("id,from_account_id,to_account_id,amount,currency,created_at").eq("user_id", userId).order("created_at", { ascending: false }).limit(8),
        supabase.from("finance_organizer_tasks").select("id,title,due_date,status").eq("user_id", userId).in("status", ["pending", "in_progress"]).gte("due_date", today).order("due_date", { ascending: true }).limit(8),
        supabase.from("finance_organizer_calendar_events").select("id,title,event_type,amount,currency,category,due_date,status").eq("user_id", userId).eq("status", "pending").gte("due_date", today).order("due_date", { ascending: true }).limit(8),
        supabase.from("finance_notifications").select("id,title,body,severity,status,source_module,created_at").eq("user_id", userId).neq("status", "dismissed").order("created_at", { ascending: false }).limit(20),
        token ? fetch("/api/plan-ahorro", { headers: { Authorization: "Bearer " + token }, cache: "no-store" }) : Promise.resolve(null),
        token ? fetch("/api/finance/notification-preferences", { headers: { Authorization: "Bearer " + token }, cache: "no-store" }) : Promise.resolve(null)
      ]);
      if (accountResult.error) throw accountResult.error;
      const accountNames = new Map(((accountResult.data ?? []) as AccountRow[]).map((account) => [account.id, account.name]));
      const movementItems: ActivityItem[] = ((movementResult.data ?? []) as MovementRow[]).map((item) => ({
        id: "m-" + item.id, kind: "movement", title: item.description || (item.type === "income" ? "Ingreso" : "Gasto"),
        detail: [item.category || "Sin categoría", item.account_id ? accountNames.get(item.account_id) || "Cuenta" : "Sin cuenta", dateLabel(item.movement_date)].join(" · "),
        amount: Number(item.amount), currency: item.currency, date: item.created_at || item.movement_date, positive: item.type === "income"
      }));
      const transferItems: ActivityItem[] = ((transferResult.data ?? []) as TransferRow[]).map((item) => ({
        id: "t-" + item.id, kind: "transfer", title: "Transferencia entre cuentas",
        detail: (accountNames.get(item.from_account_id) || "Cuenta de origen") + " · Hacia " + (accountNames.get(item.to_account_id) || "Cuenta de destino") + " · " + dateLabel(item.created_at),
        amount: Number(item.amount), currency: item.currency, date: item.created_at
      }));
      setActivities([...movementItems, ...transferItems].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 8));
      setTasks((taskResult.data ?? []) as TaskRow[]);
      setEvents((eventResult.data ?? []) as EventRow[]);
      if (notificationResult.error && !["42P01", "PGRST205"].includes(notificationResult.error.code || "")) throw notificationResult.error;
      const notificationRows = (notificationResult.data ?? []) as NotificationRow[];
      setNotifications(notificationRows);

      if (preferenceResponse?.ok) {
        const payload = await preferenceResponse.json() as { preferences?: NotificationPreferences };
        setNotificationsEnabled(payload.preferences?.in_app_enabled !== false);
        setModulePreferences({ ...defaultNotificationModules, ...(payload.preferences?.module_preferences ?? {}) });
        setModulePreferences({ ...defaultNotificationModules, ...(payload.preferences?.module_preferences ?? {}) });
      }
      if (basketResponse?.ok) {
        const payload = await basketResponse.json() as { baskets?: Basket[] };
        setBaskets(payload.baskets ?? []);
      }
    } catch (cause) {
      setLoadError(cause instanceof Error ? cause.message : "No pudimos actualizar los accesos rápidos.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const comparable = baskets.length > 1 && baskets.every((basket) => sameBasketContents(baskets[0], basket));
  const bestBasket = useMemo(() => comparable ? [...baskets].sort((a, b) => Number(a.total) - Number(b.total))[0] : null, [baskets, comparable]);
  const upcoming = useMemo(() => [
    ...tasks.filter((item) => item.due_date).map((item) => ({ id: "task-" + item.id, title: item.title, date: item.due_date as string, kind: "Tarea", detail: item.status === "in_progress" ? "En curso" : "Pendiente" })),
    ...events.map((item) => ({ id: "event-" + item.id, title: item.title, date: item.due_date, kind: item.event_type === "income" ? "Cobro" : "Pago", detail: item.category + " · " + money(Number(item.amount), item.currency) }))
  ].sort((a, b) => a.date.localeCompare(b.date)).slice(0, 6), [tasks, events]);
  const wrappedAvailable = new Date().getDate() === 26 || new Date().getDate() === 27;
  const enabledNotifications = notificationsEnabled ? notifications.filter((item) => modulePreferences[notificationModuleKey(item.source_module)] !== false) : [];
  const unreadCount = enabledNotifications.filter((item) => item.status === "unread").length;
  const visibleNotifications = enabledNotifications.filter((item) => item.status === "unread").slice(0, 5);

  async function markRead(item: NotificationRow) {
    if (item.status !== "unread" || markingId) return;
    setMarkingId(item.id);
    try {
      const { data } = await supabase.auth.getSession();
      const response = await fetch("/api/finance/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + (data.session?.access_token ?? "") },
        body: JSON.stringify({ id: item.id, status: "read" })
      });
      if (!response.ok) throw new Error("No pudimos actualizar el aviso.");
      setNotifications((current) => current.map((entry) => entry.id === item.id ? { ...entry, status: "read" } : entry));

    } catch (cause) {
      setLoadError(cause instanceof Error ? cause.message : "No pudimos actualizar el aviso.");
    } finally { setMarkingId(""); }
  }

  const buttons: Array<{ id: PanelKey; label: string; count?: number }> = [
    { id: "list", label: "Mi lista" },
    { id: "activity", label: "Movimientos" },
    { id: "calendar", label: "Calendario" },
    { id: "news", label: "Novedades", count: unreadCount }
  ];

  return (
    <section className={styles.root} aria-label="Accesos rápidos">
      <div className={styles.buttons}>
        {buttons.map((button) => <button key={button.id} type="button" className={active === button.id ? styles.buttonActive : styles.button} onClick={() => { if (active !== button.id) void load(); setActive((current) => current === button.id ? null : button.id); }} aria-expanded={active === button.id} aria-controls="home-quick-panel">
          <span className={styles.iconWrap}><AccessIcon name={button.id} />{button.count ? <i>{button.count > 9 ? "9+" : button.count}</i> : null}</span>
          <span>{button.label}</span>
        </button>)}
      </div>
      {active && <div className={styles.panel} id="home-quick-panel">
        <div className={styles.panelHeader}>
          <div><span className={styles.eyebrow}>FINANCE.TRACK · ACCESO RÁPIDO</span><h2>{buttons.find((item) => item.id === active)?.label}</h2></div>
          <div className={styles.panelActions}><button type="button" onClick={() => void load()} disabled={loading} aria-label="Actualizar panel">↻</button><button type="button" onClick={() => setActive(null)} aria-label="Cerrar panel">×</button></div>
        </div>
        {loadError && <p className={styles.error} role="alert">{loadError}</p>}
        {loading ? <p className={styles.empty}>Actualizando información…</p> : null}
        {active === "list" && !loading && <div className={styles.content}>
          {!baskets.length ? <div className={styles.emptyState}><p>Todavía no guardaste canastas.</p><a href="/plan-ahorro">Abrir Canasta</a></div> : <>
            {bestBasket ? <article className={styles.recommendation}><span className={styles.eyebrow}>CANASTA MÁS CONVENIENTE</span><strong>{bestBasket.name}</strong><b>{money(Number(bestBasket.total), bestBasket.currency)}</b><small>Menor total entre canastas con los mismos productos y cantidades.</small></article> : baskets.length > 1 ? <p className={styles.note}>Las canastas guardadas no contienen los mismos productos y cantidades; no sería justo declarar una ganadora. Podés revisarlas y compararlas en Canasta.</p> : <p className={styles.note}>Tu última canasta guardada. Cuando tengas otra con los mismos productos y cantidades, podremos identificar la más conveniente.</p>}
            {baskets.slice(0, bestBasket ? 3 : 4).map((basket) => <article className={styles.basket} key={basket.id}><div className={styles.rowBetween}><strong>{basket.name}</strong><b>{money(Number(basket.total), basket.currency)}</b></div><small>{basket.items.length} productos · {dateLabel(basket.captured_at || basket.created_at)}</small><ul>{basket.items.slice(0, 4).map((item) => <li key={item.id}><span>{item.name} · {item.quantity} {item.unit} · {item.store}</span><b>{money(Number(item.lineTotal), basket.currency)}</b></li>)}</ul>{basket.items.length > 4 && <small>Y {basket.items.length - 4} productos más</small>}</article>)}
            <a className={styles.panelLink} href="/plan-ahorro">Abrir Canasta</a>
          </>}
        </div>}
        {active === "activity" && !loading && <div className={styles.content}>
          {!activities.length ? <div className={styles.emptyState}><p>Todavía no hay movimientos ni transferencias registrados.</p><a href="/movimientos">Ir a Movimientos</a></div> : activities.map((item) => <article className={styles.activity} key={item.id}><div className={styles.rowBetween}><strong>{item.title}</strong><b className={item.positive ? styles.positive : item.kind === "movement" ? styles.negative : ""}>{item.kind === "movement" ? (item.positive ? "+" : "−") : ""}{money(item.amount, item.currency)}</b></div><small>{item.kind === "transfer" ? "Transferencia" : item.detail}</small>{item.kind === "transfer" && <small>{item.detail}</small>}</article>)}
          <div className={styles.links}><a href="/movimientos">Ver movimientos</a><a href="/transferencias">Transferencias</a></div>
        </div>}
        {active === "calendar" && !loading && <div className={styles.content}>
          {!upcoming.length ? <div className={styles.emptyState}><p>No tenés compromisos próximos con fecha registrada.</p><a href="/organizador">Abrir Organizador</a></div> : upcoming.map((item) => <article className={styles.calendarItem} key={item.id}><div className={styles.datePill}>{dateLabel(item.date)}</div><div><strong>{item.title}</strong><small>{item.kind} · {item.detail}</small></div></article>)}
          <a className={styles.panelLink} href="/organizador">Abrir calendario y organizador</a>
        </div>}
        {active === "news" && !loading && <div className={styles.content}>
          <section className={styles.newsSection}><div className={styles.sectionTitle}><strong>Notificaciones recientes</strong><span>{unreadCount} sin leer</span></div>
            {!notificationsEnabled ? <p className={styles.note}>Las notificaciones dentro de la app están desactivadas en Configuración.</p> : !visibleNotifications.length ? <p className={styles.empty}>No hay notificaciones recientes.</p> : visibleNotifications.map((item) => <article className={styles.notification} key={item.id}><div className={styles.rowBetween}><strong>{item.title}</strong>{item.status === "unread" && <i className={styles.unreadDot} />}</div><p>{item.body}</p><small>{notificationSourceLabel(item.source_module)} · {dateLabel(item.created_at)}</small>{item.status === "unread" && <button type="button" className={styles.readButton} disabled={markingId === item.id} onClick={() => void markRead(item)}>{markingId === item.id ? "Actualizando…" : "Marcar leída"}</button>}</article>)}
            <a className={styles.panelLink} href="/notificaciones">Ver todas las notificaciones</a>
          </section>
          <section className={styles.newsSection}><div className={styles.sectionTitle}><strong>Novedades</strong><span>FINANCE.TRACK</span></div>
            {wrappedAvailable ? <article className={styles.featuredNews}><span className={styles.eyebrow}>CIERRE MENSUAL</span><strong>FINANCE WRAPPED llegó</strong><p>Tu resumen del mes ya está disponible.</p><a href="/wrapped">Ver FINANCE WRAPPED</a></article> : <p className={styles.note}>Acá también vas a encontrar novedades, contenidos de aprendizaje y cursos cuando estén disponibles.</p>}
          </section>
        </div>}
      </div>}
    </section>
  );
}
