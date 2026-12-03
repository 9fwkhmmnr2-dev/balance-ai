import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const cronSecret = process.env.CRON_SECRET;
  const authorization = request.headers.get("authorization") ?? "";
  if (!cronSecret || authorization !== `Bearer ${cronSecret}`) {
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

    let goalMovements = 0;
    const goals = await supabase.rpc("process_financial_goal_recurring_rules_multi_currency");
    if (!goals.error) {
      goalMovements = Number(goals.data ?? 0);
    } else {
      const missingFunction = goals.error.code === "42883" || goals.error.code === "PGRST202" || /process_financial_goal_recurring_rules_multi_currency/i.test(goals.error.message ?? "");
      if (!missingFunction) throw goals.error;
      const legacy = await supabase.rpc("process_financial_goal_recurring_rules");
      if (legacy.error) throw legacy.error;
      goalMovements = Number(legacy.data ?? 0);
    }

    const recurring = await supabase.rpc("process_finance_recurring_movements");
    if (recurring.error) throw recurring.error;

    return NextResponse.json({
      success: true,
      created_goal_movements: goalMovements,
      created_recurring_movements: Number(recurring.data ?? 0),
      timezone: "America/Argentina/Buenos_Aires",
    });
  } catch (error) {
    console.error("Recurring finance cron failed:", error);
    return NextResponse.json({ error: "No se pudieron procesar los movimientos recurrentes." }, { status: 500 });
  }
}
