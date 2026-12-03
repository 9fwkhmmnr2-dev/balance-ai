"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import NavigationIcon from "./navigation-icon";
import { supabase } from "../lib/supabase";

type IncomingNotification = {
  id: string;
  title: string;
  body: string;
  source_module: string | null;
  created_at: string;
};

function moduleKey(source: string | null) {
  const value = (source ?? "").toLocaleLowerCase();
  if (value.includes("goal") || value.includes("objet")) return "objectives";
  if (value.includes("account") || value.includes("cuenta")) return "accounts";
  if (value.includes("movement") || value.includes("movim")) return "movements";
  if (value.includes("saving") || value.includes("ahorro")) return "savings";
  if (value.includes("operation") || value.includes("operac")) return "operations";
  if (value.includes("algorithm") || value.includes("algorit")) return "algorithm";
  return "system";
}

function moduleLabel(source: string | null) {
  const value = (source ?? "").toLocaleLowerCase();
  if (value.includes("goal") || value.includes("objet")) return "Objetivos";
  if (value.includes("account") || value.includes("cuenta")) return "Mis cuentas";
  if (value.includes("movement") || value.includes("movim")) return "Movimientos";
  if (value.includes("saving") || value.includes("ahorro")) return "Plan ahorro";
  if (value.includes("operation") || value.includes("operac")) return "Operaciones";
  if (value.includes("algorithm") || value.includes("algorit")) return "FINANCE: ALGORITMO";
  return source || "FINANCE.TRACK";
}

export default function NotificationPush() {
  const [active, setActive] = useState<IncomingNotification | null>(null);
  const [queue, setQueue] = useState<IncomingNotification[]>([]);
  const knownIds = useRef<Set<string>>(new Set());
  const initialized = useRef(false);

  const checkNotifications = useCallback(async () => {
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) return;
    const [{ data, error }, { data: preference }] = await Promise.all([
      supabase.from("finance_notifications")
        .select("id,title,body,source_module,created_at")
        .eq("user_id", auth.user.id)
        .eq("status", "unread")
        .order("created_at", { ascending: false })
        .limit(10),
      supabase.from("finance_notification_preferences")
        .select("in_app_enabled,module_preferences")
        .eq("user_id", auth.user.id)
        .maybeSingle(),
    ]);
    if (error || !data) return;
    const modules = preference?.module_preferences && typeof preference.module_preferences === "object"
      ? preference.module_preferences as Record<string, boolean> : {};
    const allowed = preference?.in_app_enabled !== false
      ? (data as IncomingNotification[]).filter(item => modules[moduleKey(item.source_module)] !== false)
      : [];
    if (preference?.in_app_enabled === false) {
      allowed.forEach(item => knownIds.current.add(item.id));
      initialized.current = true;
      return;
    }
    if (!initialized.current) {
      allowed.forEach(item => knownIds.current.add(item.id));
      initialized.current = true;
      return;
    }
    const fresh = allowed
      .filter(item => !knownIds.current.has(item.id))
      .reverse();
    fresh.forEach(item => knownIds.current.add(item.id));
    if (fresh.length) setQueue(current => [...current, ...fresh]);
  }, []);

  useEffect(() => {
    void checkNotifications();
    const poll = window.setInterval(() => void checkNotifications(), 5000);
    return () => window.clearInterval(poll);
  }, [checkNotifications]);

  useEffect(() => {
    if (active || queue.length === 0) return;
    setActive(queue[0]);
    setQueue(current => current.slice(1));
  }, [active, queue]);

  useEffect(() => {
    if (!active) return;
    const timeout = window.setTimeout(() => setActive(null), 4500);
    return () => window.clearTimeout(timeout);
  }, [active]);

  if (!active) return null;
  return (
    <div className="ft-notification-push-wrap" aria-live="polite">
      <a className="ft-notification-push" href="/seguimientos?tab=notificaciones" aria-label={`Notificación de ${moduleLabel(active.source_module)}: ${active.title}. Abrir Seguimiento`}>
        <span className="ft-notification-push-icon"><NavigationIcon name="vera" className="ft-vera-mark" /></span>
        <span className="ft-notification-push-copy">
          <span className="ft-notification-push-kicker">TE LLEGÓ UNA NOTIFICACIÓN · {moduleLabel(active.source_module)}</span>
          <strong>{active.title}</strong>
          {active.body && <span className="ft-notification-push-body">{active.body}</span>}
        </span>
        <span className="ft-notification-push-arrow" aria-hidden="true">›</span>
        <span className="ft-notification-push-progress" />
      </a>
      <style jsx>{`
        .ft-notification-push-wrap{position:fixed;z-index:1200;top:18px;left:50%;transform:translateX(-50%);width:min(560px,calc(100vw - 28px));animation:ft-push-in .28s ease-out both}
        .ft-notification-push{position:relative;display:flex;align-items:center;gap:13px;overflow:hidden;padding:15px 17px 17px;border:1px solid rgba(183,139,255,.55);border-radius:15px;background:linear-gradient(120deg,#211333 0%,#321c4d 55%,#241536 100%);color:#fff;text-decoration:none;box-shadow:0 14px 42px rgba(0,0,0,.42),0 0 24px rgba(155,91,230,.18)}
        .ft-notification-push-icon{display:grid;place-items:center;flex:0 0 40px;width:40px;height:40px;border-radius:12px;background:rgba(187,145,255,.16);color:#d7baff}
        :global(.ft-vera-mark){width:25px;height:25px}
        .ft-notification-push-copy{display:grid;gap:4px;min-width:0;flex:1}
        .ft-notification-push-kicker{font-size:9px;letter-spacing:1.15px;font-weight:700;color:#d2b3ff}
        .ft-notification-push-copy strong{font-size:14px;line-height:1.3}
        .ft-notification-push-body{font-size:12px;line-height:1.35;color:#e0d6ec;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
        .ft-notification-push-arrow{font-size:25px;color:#d7baff}
        .ft-notification-push-progress{position:absolute;bottom:0;left:0;height:3px;width:100%;background:#c49aff;transform-origin:left;animation:ft-push-progress 4.5s linear forwards}
        @keyframes ft-push-progress{from{transform:scaleX(0)}to{transform:scaleX(1)}}
        @keyframes ft-push-in{from{opacity:0;transform:translate(-50%,-12px)}to{opacity:1;transform:translate(-50%,0)}}
        @media(prefers-reduced-motion:reduce){.ft-notification-push-wrap{animation:none}.ft-notification-push-progress{animation:none;transform:scaleX(1)}}
      `}</style>
    </div>
  );
}
