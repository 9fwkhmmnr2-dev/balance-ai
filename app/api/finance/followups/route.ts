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
  if (!url || !key) return { response: NextResponse.json({ error: "Seguimientos no está configurado." }, { status: 503 }) };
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
  let query = auth.supabase.from("finance_followups")
    .select("id, followup_type, title, description, source_module, source_entity_type, source_entity_id, status, priority, due_at, next_check_at, last_checked_at, completed_at, payload, created_at, updated_at")
    .eq("user_id", auth.userId).order("created_at", { ascending: false }).limit(100);
  if (status && ["pending", "in_progress", "completed", "snoozed", "dismissed"].includes(status)) query = query.eq("status", status);
  const { data, error } = await query;
  if (error) {
    console.error("[FINANCE_FOLLOWUPS_READ_FAILED]", { code: error.code });
    return NextResponse.json({ error: "No pude cargar los seguimientos. Verificá que la migración esté aplicada en el entorno de pruebas." }, { status: 503 });
  }
  return NextResponse.json({ followups: data ?? [] });
}

export async function POST(request: Request) {
  const auth = await userClient(request);
  if ("response" in auth) return auth.response;
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "La solicitud no es válida." }, { status: 400 });
  const input = body as Record<string, unknown>;
  const title = typeof input.title === "string" ? input.title.trim() : "";
  const description = typeof input.description === "string" ? input.description.trim() : "";
  const followupType = typeof input.followupType === "string" ? input.followupType.trim() : "";
  const priority = ["low", "normal", "high"].includes(String(input.priority)) ? input.priority : "normal";
  if (!title || title.length > 120 || description.length > 1000 || !followupType || followupType.length > 48) {
    return NextResponse.json({ error: "Completá un título y un tipo de seguimiento válidos." }, { status: 400 });
  }
  const dueAt = typeof input.dueAt === "string" && !Number.isNaN(Date.parse(input.dueAt)) ? new Date(input.dueAt).toISOString() : null;
  const payload = input.payload && typeof input.payload === "object" && !Array.isArray(input.payload) ? input.payload : {};
  const { data, error } = await auth.supabase.from("finance_followups").insert({
    user_id: auth.userId, followup_type: followupType, title, description,
    priority, due_at: dueAt, payload,
    source_module: typeof input.sourceModule === "string" ? input.sourceModule.slice(0, 48) : null,
    status: "pending",
  }).select("id, followup_type, title, description, status, priority, due_at, created_at").single();
  if (error) {
    console.error("[FINANCE_FOLLOWUPS_CREATE_FAILED]", { code: error.code });
    return NextResponse.json({ error: "No pude guardar el seguimiento." }, { status: 503 });
  }
  return NextResponse.json({ followup: data }, { status: 201 });
}

export async function PATCH(request: Request) {
  const auth = await userClient(request);
  if ("response" in auth) return auth.response;
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "La solicitud no es válida." }, { status: 400 });
  const input = body as { id?: unknown; status?: unknown; priority?: unknown; dueAt?: unknown };
  const allowedStatus = ["pending", "in_progress", "completed", "snoozed", "dismissed"];
  if (typeof input.id !== "string" || input.id.length > 64 ||
      (input.status !== undefined && !allowedStatus.includes(String(input.status))) ||
      (input.priority !== undefined && !["low", "normal", "high"].includes(String(input.priority)))) {
    return NextResponse.json({ error: "El cambio solicitado no es válido." }, { status: 400 });
  }
  const update: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (input.status !== undefined) {
    update.status = input.status;
    update.completed_at = input.status === "completed" ? new Date().toISOString() : null;
  }
  if (input.priority !== undefined) update.priority = input.priority;
  if (input.dueAt !== undefined) {
    update.due_at = input.dueAt === null ? null : typeof input.dueAt === "string" && !Number.isNaN(Date.parse(input.dueAt)) ? new Date(input.dueAt).toISOString() : undefined;
    if (update.due_at === undefined) return NextResponse.json({ error: "La fecha no es válida." }, { status: 400 });
  }
  const { data, error } = await auth.supabase.from("finance_followups").update(update)
    .eq("id", input.id).eq("user_id", auth.userId)
    .select("id, status, priority, due_at, completed_at, updated_at").maybeSingle();
  if (error) {
    console.error("[FINANCE_FOLLOWUPS_UPDATE_FAILED]", { code: error.code });
    return NextResponse.json({ error: "No pude actualizar el seguimiento." }, { status: 503 });
  }
  if (!data) return NextResponse.json({ error: "No encontré ese seguimiento." }, { status: 404 });
  return NextResponse.json({ followup: data });
}

export async function DELETE(request: Request) {
  const auth = await userClient(request);
  if ("response" in auth) return auth.response;
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || typeof (body as { id?: unknown }).id !== "string") {
    return NextResponse.json({ error: "El seguimiento no es válido." }, { status: 400 });
  }
  const { error } = await auth.supabase.from("finance_followups").delete()
    .eq("id", (body as { id: string }).id).eq("user_id", auth.userId);
  if (error) {
    console.error("[FINANCE_FOLLOWUPS_DELETE_FAILED]", { code: error.code });
    return NextResponse.json({ error: "No pude eliminar el seguimiento." }, { status: 503 });
  }
  return NextResponse.json({ success: true });
}
