import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DEFAULT_MODULES = {
  objectives: true, accounts: true, movements: true, savings: true,
  operations: true, algorithm: true, system: true,
};

async function getUser(request: Request) {
  const authorization = request.headers.get("authorization") ?? "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!token) return { error: NextResponse.json({ error: "Tu sesión no está disponible." }, { status: 401 }) };
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return { error: NextResponse.json({ error: "Preferencias no están configuradas." }, { status: 503 }) };
  const supabase = createClient(url, key, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user) return { error: NextResponse.json({ error: "Tu sesión venció." }, { status: 401 }) };
  return { supabase, user: data.user };
}

export async function GET(request: Request) {
  const auth = await getUser(request);
  if ("error" in auth) return auth.error;
  const { data, error } = await auth.supabase.from("finance_notification_preferences")
    .select("in_app_enabled,email_enabled,phone_enabled,phone_number,phone_channel,delivery_frequency,module_preferences,email_consent_at,phone_consent_at")
    .eq("user_id", auth.user.id).maybeSingle();
  if (error) {
    console.error("[FINANCE_NOTIFICATION_PREFERENCES_READ_FAILED]", { code: error.code });
    return NextResponse.json({ error: "No pudimos cargar tus preferencias." }, { status: 503 });
  }
  return NextResponse.json({
    email: auth.user.email ?? null,
    preferences: data ?? {
      in_app_enabled: true, email_enabled: false, phone_enabled: false,
      phone_number: "", phone_channel: "whatsapp", delivery_frequency: "immediate",
      module_preferences: DEFAULT_MODULES,
    },
  });
}

export async function PUT(request: Request) {
  const auth = await getUser(request);
  if ("error" in auth) return auth.error;
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "La solicitud no es válida." }, { status: 400 });
  const input = body as Record<string, unknown>;
  const phone = typeof input.phone_number === "string" ? input.phone_number.trim() : "";
  const phoneChannel = input.phone_channel === "sms" ? "sms" : input.phone_channel === "whatsapp" ? "whatsapp" : null;
  const frequency = ["immediate", "daily", "weekly"].includes(String(input.delivery_frequency)) ? String(input.delivery_frequency) : null;
  const moduleInput = input.module_preferences && typeof input.module_preferences === "object" && !Array.isArray(input.module_preferences)
    ? input.module_preferences as Record<string, unknown> : null;
  if (typeof input.in_app_enabled !== "boolean" || typeof input.email_enabled !== "boolean" ||
      typeof input.phone_enabled !== "boolean" || !phoneChannel || !frequency || !moduleInput ||
      Object.keys(DEFAULT_MODULES).some(key => typeof moduleInput[key] !== "boolean")) {
    return NextResponse.json({ error: "Revisá las preferencias seleccionadas." }, { status: 400 });
  }
  if (input.email_enabled && !auth.user.email) return NextResponse.json({ error: "Tu cuenta no tiene un email disponible." }, { status: 400 });
  if (input.phone_enabled && !/^\+[1-9][0-9]{7,14}$/.test(phone)) {
    return NextResponse.json({ error: "Ingresá un teléfono internacional válido, por ejemplo +54911XXXXXXXX." }, { status: 400 });
  }

  const { data: previous } = await auth.supabase.from("finance_notification_preferences")
    .select("email_consent_at,phone_consent_at").eq("user_id", auth.user.id).maybeSingle();
  const now = new Date().toISOString();
  const { data, error } = await auth.supabase.from("finance_notification_preferences").upsert({
    user_id: auth.user.id,
    in_app_enabled: input.in_app_enabled,
    email_enabled: input.email_enabled,
    phone_enabled: input.phone_enabled,
    phone_number: phone || null,
    phone_channel: phoneChannel,
    delivery_frequency: frequency,
    module_preferences: Object.fromEntries(Object.keys(DEFAULT_MODULES).map(key => [key, moduleInput[key] as boolean])),
    email_consent_at: input.email_enabled ? previous?.email_consent_at ?? now : previous?.email_consent_at ?? null,
    phone_consent_at: input.phone_enabled ? previous?.phone_consent_at ?? now : previous?.phone_consent_at ?? null,
  }, { onConflict: "user_id" })
    .select("in_app_enabled,email_enabled,phone_enabled,phone_number,phone_channel,delivery_frequency,module_preferences,email_consent_at,phone_consent_at")
    .single();
  if (error) {
    console.error("[FINANCE_NOTIFICATION_PREFERENCES_SAVE_FAILED]", { code: error.code });
    return NextResponse.json({ error: "No pudimos guardar tus preferencias." }, { status: 503 });
  }
  return NextResponse.json({ preferences: data, deliveryConfigured: false });
}
