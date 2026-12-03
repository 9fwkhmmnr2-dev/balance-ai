import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const authorization = request.headers.get("authorization") ?? "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!token) return NextResponse.json({ error: "Tu sesión no está disponible." }, { status: 401 });

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !supabaseAnonKey) return NextResponse.json({ error: "El servicio de cuenta no está configurado." }, { status: 503 });

  const supabase = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data: authData, error: authError } = await supabase.auth.getUser(token);
  if (authError || !authData.user?.email) return NextResponse.json({ error: "No encontramos un email válido en tu cuenta." }, { status: 401 });

  const apiKey = process.env.BREVO_API_KEY;
  const senderEmail = process.env.BREVO_SENDER_EMAIL;
  const senderName = process.env.BREVO_SENDER_NAME || "FINANCE.TRACK";
  if (!apiKey) return NextResponse.json({ error: "Falta configurar BREVO_API_KEY en el entorno Preview." }, { status: 503 });
  if (!senderEmail) return NextResponse.json({ error: "Todavía falta configurar un remitente verificado en Brevo (BREVO_SENDER_EMAIL)." }, { status: 503 });

  const { data: preferences, error: preferenceError } = await supabase
    .from("finance_notification_preferences")
    .select("email_enabled")
    .eq("user_id", authData.user.id)
    .maybeSingle();
  if (preferenceError) {
    console.error("[FINANCE_TEST_EMAIL_PREFERENCES_FAILED]", { code: preferenceError.code });
    return NextResponse.json({ error: "No pudimos verificar tus preferencias de email." }, { status: 503 });
  }
  if (!preferences?.email_enabled) return NextResponse.json({ error: "Activá y guardá primero el canal Email en Configuración." }, { status: 400 });

  let brevoResponse: Response;
  try {
    brevoResponse = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "api-key": apiKey, "Content-Type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        sender: { name: senderName, email: senderEmail },
        to: [{ email: authData.user.email }],
        subject: "Prueba de correo · FINANCE.TRACK",
        textContent: "Este es un email de prueba de FINANCE.TRACK. La conexión de correo transaccional está funcionando.",
        htmlContent: "<div style=\"font-family:Arial,sans-serif;background:#101014;color:#f3f0e9;padding:28px;border-radius:12px\"><h1 style=\"color:#c5ad78\">FINANCE.TRACK</h1><p>Este es un email de prueba.</p><p>La conexión de correo transaccional está funcionando.</p></div>",
      }),
      signal: AbortSignal.timeout(12000),
    });
  } catch {
    return NextResponse.json({ error: "No pudimos conectar con Brevo. Intentá nuevamente en unos minutos." }, { status: 502 });
  }

  if (!brevoResponse.ok) {
    const providerError = await brevoResponse.json().catch(() => null) as { message?: string; code?: string } | null;
    console.error("[FINANCE_BREVO_TEST_EMAIL_FAILED]", { status: brevoResponse.status, code: providerError?.code });
    return NextResponse.json({
      error: brevoResponse.status === 401 || brevoResponse.status === 403
        ? "Brevo rechazó la API key o sus permisos para email transaccional."
        : "Brevo no aceptó el email. Revisá que el remitente esté verificado y habilitado.",
    }, { status: 502 });
  }

  return NextResponse.json({ sent: true, to: authData.user.email });
}
