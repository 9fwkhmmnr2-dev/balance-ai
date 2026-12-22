import { NextResponse } from "next/server";
import { getAuthenticatedUser, getPayPalAccessToken, getSupabaseAdmin, paypalRequest } from "@/lib/server/paypal";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const user = await getAuthenticatedUser(request);
    if (!user) return NextResponse.json({ error: "Iniciá sesión nuevamente." }, { status: 401 });
    const body = await request.json().catch(() => ({}));
    const subscriptionId = typeof body?.subscriptionId === "string" ? body.subscriptionId : "";
    if (!/^I-[A-Z0-9]+$/i.test(subscriptionId)) {
      return NextResponse.json({ error: "Identificador de suscripción no válido." }, { status: 400 });
    }

    const admin = getSupabaseAdmin();
    const { data: record, error: lookupError } = await admin
      .from("paypal_subscription_records")
      .select("user_id,paypal_plan_id,status")
      .eq("paypal_subscription_id", subscriptionId)
      .maybeSingle();
    if (lookupError) throw lookupError;
    if (!record || record.user_id !== user.id) {
      return NextResponse.json({ error: "No encontramos esa suscripción para tu cuenta." }, { status: 404 });
    }

    const token = await getPayPalAccessToken();
    const remote = await paypalRequest<any>(`/v1/billing/subscriptions/${encodeURIComponent(subscriptionId)}`, token);
    if (remote.custom_id !== user.id || remote.plan_id !== record.paypal_plan_id) {
      return NextResponse.json({ error: "No pudimos validar la titularidad de la suscripción." }, { status: 403 });
    }

    const nextBilling = remote.billing_info?.next_billing_time || null;
    const status = String(remote.status || "APPROVAL_PENDING");
    const allowedStatuses = ["ACTIVE", "CANCELLED", "SUSPENDED", "EXPIRED", "APPROVAL_PENDING"];
    if (!allowedStatuses.includes(status)) {
      return NextResponse.json({ error: "PayPal informó un estado que requiere revisión." }, { status: 409 });
    }

    const { error: recordUpdateError } = await admin.from("paypal_subscription_records").update({
      status,
      next_billing_time: nextBilling,
      updated_at: new Date().toISOString(),
    }).eq("paypal_subscription_id", subscriptionId).eq("user_id", user.id);
    if (recordUpdateError) throw recordUpdateError;

    if (status === "ACTIVE") {
      const { error } = await admin.from("user_plan_subscriptions").upsert({
        user_id: user.id, plan: "premium", status: "active",
        expires_at: nextBilling, updated_at: new Date().toISOString(),
      }, { onConflict: "user_id" });
      if (error) throw error;
      return NextResponse.json({ status, active: true });
    }

    if (status === "CANCELLED" && nextBilling && Date.parse(nextBilling) > Date.now()) {
      const { error } = await admin.from("user_plan_subscriptions").upsert({
        user_id: user.id, plan: "premium", status: "cancelled",
        expires_at: nextBilling, updated_at: new Date().toISOString(),
      }, { onConflict: "user_id" });
      if (error) throw error;
      return NextResponse.json({ status, active: true, expiresAt: nextBilling });
    }

    if (status === "SUSPENDED" || status === "EXPIRED" || status === "CANCELLED") {
      const { error } = await admin.from("user_plan_subscriptions").upsert({
        user_id: user.id, plan: "free", status: "active",
        expires_at: null, updated_at: new Date().toISOString(),
      }, { onConflict: "user_id" });
      if (error) throw error;
    }
    return NextResponse.json({ status, active: false });
  } catch (error) {
    console.error("[PAYPAL_CONFIRM_SUBSCRIPTION]", error);
    return NextResponse.json({ error: "No pudimos confirmar la suscripción con PayPal." }, { status: 500 });
  }
}
