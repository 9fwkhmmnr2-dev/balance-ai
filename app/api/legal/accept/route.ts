import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { AI_CONSENT_VERSION, PRIVACY_VERSION, TERMS_VERSION, VERA_PRIVACY_VERSION, VERA_TERMS_VERSION } from "@/lib/legal-versions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function parseBirthDate(birthDate: unknown) {
  if (typeof birthDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(birthDate)) return null;
  const [year, month, day] = birthDate.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  if (date.getTime() > Date.now()) return null;
  return { year, month, day };
}

function isAdult(birthDate: unknown) {
  const parsed = parseBirthDate(birthDate);
  if (!parsed) return false;
  const now = new Date();
  let age = now.getUTCFullYear() - parsed.year;
  const beforeBirthday = now.getUTCMonth() + 1 < parsed.month ||
    (now.getUTCMonth() + 1 === parsed.month && now.getUTCDate() < parsed.day);
  if (beforeBirthday) age -= 1;
  return age >= 18;
}

function clients(token: string) {
  // Use the project's public anon key plus the user's JWT. RLS permits each
  // authenticated user to update only their own registration_acceptances row.
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) return null;
  return createClient(url, anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

export async function POST(request: Request) {
  try {
    const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    if (!token) return NextResponse.json({ error: "Iniciá sesión para continuar." }, { status: 401 });
    const supabase = clients(token);
    if (!supabase) return NextResponse.json({ error: "El servicio de permisos no está configurado." }, { status: 503 });

    const { data: auth, error: authError } = await supabase.auth.getUser(token);
    if (authError || !auth.user) {
      console.error("[LEGAL_AUTH_DIAGNOSTIC]", {
        code: authError?.code ?? null,
        status: authError?.status ?? null,
        message: authError?.message?.slice(0, 180) ?? "No se recibió un usuario autenticado",
        urlConfigured: Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL),
        anonKeyConfigured: Boolean(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY),
      });
      return NextResponse.json({ error: "No pudimos validar tu sesión con el servicio de autenticación. Actualizá la página e intentá nuevamente." }, { status: 401 });
    }

    const body = await request.json() as {
      acceptedTerms?: unknown; acceptedPrivacy?: unknown; aiDataConsent?: unknown;
      birthDate?: unknown; confirmAdult?: unknown;
    };
    if (body.acceptedTerms !== true || body.acceptedPrivacy !== true) {
      return NextResponse.json({ error: "Tenés que aceptar los Términos y la Política de Privacidad." }, { status: 400 });
    }
    if (typeof body.aiDataConsent !== "boolean") {
      return NextResponse.json({ error: "Indicá tu preferencia para el procesamiento mediante IA." }, { status: 400 });
    }
    const verifiesAge = body.birthDate !== undefined;
    if (verifiesAge && (body.confirmAdult !== true || !parseBirthDate(body.birthDate))) {
      return NextResponse.json({ error: "Confirmá una fecha de nacimiento válida. No guardamos tu fecha de nacimiento." }, { status: 400 });
    }
    const ageEligible = verifiesAge && isAdult(body.birthDate);

    const acceptedAt = new Date().toISOString();
    const acceptanceValues = {
      ...(verifiesAge ? {
        age_eligible: ageEligible,
        minimum_age_years: 18,
        vera_terms_version: ageEligible ? VERA_TERMS_VERSION : null,
        vera_privacy_version: ageEligible ? VERA_PRIVACY_VERSION : null,
        vera_accepted_at: ageEligible ? acceptedAt : null,
      } : {}),
      terms_version: TERMS_VERSION,
      privacy_version: PRIVACY_VERSION,
      ai_data_consent: body.aiDataConsent,
      ai_consent_version: body.aiDataConsent ? AI_CONSENT_VERSION : null,
      accepted_at: acceptedAt,
      updated_at: acceptedAt,
    };
    const { data: updated, error: updateError } = await supabase
      .from("registration_acceptances").update(acceptanceValues)
      .eq("user_id", auth.user.id).select("user_id").maybeSingle();
    if (updateError) {
      console.error("[LEGAL_ACCEPTANCE_DIAGNOSTIC]", { code: updateError.code ?? null, message: updateError.message?.slice(0, 180) ?? null });
      return NextResponse.json({ error: "No pudimos guardar tu aceptación. Intentá nuevamente." }, { status: 503 });
    }
    if (!updated) {
      // The database default keeps age_eligible=false unless a valid adult check was supplied.
      // This lets existing accounts renew workspace terms without granting VERA eligibility.
      const { error: insertError } = await supabase.from("registration_acceptances")
        .insert({ user_id: auth.user.id, ...acceptanceValues });
      if (insertError) {
        console.error("[LEGAL_ACCEPTANCE_INSERT_DIAGNOSTIC]", { code: insertError.code ?? null, message: insertError.message?.slice(0, 180) ?? null });
        return NextResponse.json({ error: "No pudimos crear el registro de aceptaciones. Intentá nuevamente." }, { status: 503 });
      }
    }
    return NextResponse.json({ ok: true, ageEligible });
  } catch {
    return NextResponse.json({ error: "No pudimos completar la actualización." }, { status: 400 });
  }
}

export async function DELETE(request: Request) {
  try {
    const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    if (!token) return NextResponse.json({ error: "Iniciá sesión para continuar." }, { status: 401 });
    const supabase = clients(token);
    if (!supabase) return NextResponse.json({ error: "El servicio de permisos no está configurado." }, { status: 503 });
    const { data: auth, error: authError } = await supabase.auth.getUser(token);
    if (authError || !auth.user) return NextResponse.json({ error: "La sesión venció." }, { status: 401 });
    const { error } = await supabase.from("registration_acceptances")
      .update({ ai_data_consent: false, ai_consent_version: null, updated_at: new Date().toISOString() })
      .eq("user_id", auth.user.id);
    if (error) return NextResponse.json({ error: "No pudimos actualizar tu preferencia." }, { status: 503 });
    return NextResponse.json({ ok: true, aiDataConsent: false });
  } catch {
    return NextResponse.json({ error: "No pudimos actualizar tu preferencia." }, { status: 400 });
  }
}
