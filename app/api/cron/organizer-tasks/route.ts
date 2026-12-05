import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || request.headers.get("authorization") !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) {
    return NextResponse.json({ error: "Falta configurar el acceso seguro a Supabase." }, { status: 503 });
  }

  try {
    const supabase = createClient(url, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const cutoff = new Date(Date.now() - 8 * 60 * 60 * 1000).toISOString();
    const { data, error } = await supabase
      .from("finance_organizer_tasks")
      .delete()
      .eq("status", "completed")
      .not("completed_at", "is", null)
      .lt("completed_at", cutoff)
      .select("id");
    if (error) throw error;
    return NextResponse.json({ success: true, deleted_completed_tasks: data?.length ?? 0, retention_hours: 8 });
  } catch (error) {
    console.error("Organizer task cleanup failed:", error);
    return NextResponse.json({ error: "No se pudo depurar el historial de tareas completadas." }, { status: 500 });
  }
}
