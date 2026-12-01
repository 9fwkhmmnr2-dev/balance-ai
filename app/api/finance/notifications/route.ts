import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function userClient(request: Request) {
  const authorization = request.headers.get("authorization") ?? "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!token) return { response: NextResponse.json({ error: "Tu sesión no está disponible." }, { status: 401 }) };
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return { response: NextResponse.json({ error: "Notificaciones no está configurado." }, { status: 503 }) };
  const supabase = createClient(url, key, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user) return { response: NextResponse.json({ error: "Tu sesión venció." }, { status: 401 }) };
  return { supabase, userId: data.user.id };
}

export async function GET(request: Request) {
  const auth = await userClient(request);
  if ("response" in auth) return auth.response;
  const url = new URL(request.url);
  const status = url.searchParams.get("status");
  let query = auth.supabase.from("finance_notifications")
    .select("id, notification_type, title, body, severity, status, source_module, payload, scheduled_at, read_at, created_at")
    .eq("user_id", auth.userId)
    .order("created_at", { ascending: false }).limit(100);
  if (status && ["unread", "read", "archived", "dismissed"].includes(status)) query = query.eq("status", status);
  const { data, error } = await query;
  if (error) {
    console.error("[FINANCE_NOTIFICATIONS_READ_FAILED]", { code: error.code });
    return NextResponse.json({ error: "No pude cargar las notificaciones. Verificá que la migración esté aplicada en el entorno de pruebas." }, { status: 503 });
  }
  return NextResponse.json({ notifications: data ?? [] });
}

export async function PATCH(request: Request) {
  const auth = await userClient(request);
  if ("response" in auth) return auth.response;
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "La solicitud no es válida." }, { status: 400 });
  const input = body as { id?: unknown; status?: unknown };
  if (typeof input.id !== "string" || input.id.length > 64 ||
      !["read", "unread", "archived", "dismissed"].includes(String(input.status))) {
    return NextResponse.json({ error: "El cambio solicitado no es válido." }, { status: 400 });
  }
  const now = new Date().toISOString();
  const { data, error } = await auth.supabase.from("finance_notifications")
    .update({ status: input.status, read_at: input.status === "read" ? now : null, updated_at: now })
    .eq("id", input.id).eq("user_id", auth.userId)
    .select("id, status, read_at").maybeSingle();
  if (error) {
    console.error("[FINANCE_NOTIFICATIONS_UPDATE_FAILED]", { code: error.code });
    return NextResponse.json({ error: "No pude actualizar la notificación." }, { status: 503 });
  }
  if (!data) return NextResponse.json({ error: "No encontré esa notificación." }, { status: 404 });
  return NextResponse.json({ notification: data });
}
