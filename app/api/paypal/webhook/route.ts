import { NextResponse } from "next/server";
import { getPayPalAccessToken, getSupabaseAdmin, paypalRequest } from "@/lib/server/paypal";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const webhookId = process.env.PAYPAL_WEBHOOK_ID;
    if (!webhookId) return NextResponse.json({ error: "Webhook Sandbox no configurado." }, { status: 503 });

    const event = await request.json();
    if (!event || typeof event.id !== "string" || typeof event.event_type !== "string") {
      return NextResponse.json({ error: "Evento no válido." }, { status: 400 });
    }
    const token = await getPayPalAccessToken();
    const headers = request.headers;
    const verification = await paypalRequest<any>("/v1/notifications/verify-webhook-signature", token, {
      method: "POST",
      body: JSON.stringify({
        auth_algo: headers.get("paypal-auth-algo"),
        cert_url: headers.get("paypal-cert-url"),
        transmission_id: headers.get("paypal-transmission-id"),
        transmission_sig: headers.get("paypal-transmission-sig"),
        transmission_time: headers.get("paypal-transmission-time"),
        webhook_id: webhookId,
        webhook_event: event,
      }),
    });
    if (verification.verification_status !== "SUCCESS") {
      return NextResponse.json({ error: "Firma del webhook no válida." }, { status: 401 });
    }

    const eventType = event.event_type as string;
    const resource = event.resource || {};
    const subscriptionId = eventType.startsWith("BILLING.SUBSCRIPTION.")
      ? resource.id
      : resource.billing_agreement_id;
    const admin = getSupabaseAdmin();

    if (typeof subscriptionId === "string" && subscriptionId.startsWith("I-")) {
      const { data: record, error: lookupError } = await admin
        .from("paypal_subscription_records")
        .select("user_id,paypal_plan_id")
        .eq("paypal_subscription_id", subscriptionId)
        .maybeSingle();
      if (lookupError) throw lookupError;

      if (record && eventType.startsWith("BILLING.SUBSCRIPTION.")) {
        const remote = await paypalRequest<any>(
          `/v1/billing/subscriptions/${encodeURIComponent(subscriptionId)}`, token,
        );
        if (remote.custom_id !== record.user_id || remote.plan_id !== record.paypal_plan_id) {
          return NextResponse.json({ error: "La suscripción no coincide con el registro interno." }, { status: 409 });
        }

        const status = String(remote.status || "");
        const nextBilling = remote.billing_info?.next_billing_time || null;
        if (["ACTIVE", "CANCELLED", "SUSPENDED", "EXPIRED"].includes(status)) {
          const { error } = await admin.from("paypal_subscription_records").update({
            status, next_billing_time: nextBilling, updated_at: new Date().toISOString(),
          }).eq("paypal_subscription_id", subscriptionId);
          if (error) throw error;

          if (status === "ACTIVE" || (status === "CANCELLED" && nextBilling && Date.parse(nextBilling) > Date.now())) {
            const { error: planError } = await admin.from("user_plan_subscriptions").upsert({
              user_id: record.user_id, plan: "premium",
              status: status === "CANCELLED" ? "cancelled" : "active",
              expires_at: nextBilling, updated_at: new Date().toISOString(),
            }, { onConflict: "user_id" });
            if (planError) throw planError;
          } else {
            const { error: planError } = await admin.from("user_plan_subscriptions").upsert({
              user_id: record.user_id, plan: "free", status: "active",
              expires_at: null, updated_at: new Date().toISOString(),
            }, { onConflict: "user_id" });
            if (planError) throw planError;
          }
        }
      }
    }

    const { error: eventError } = await admin.from("paypal_webhook_events").upsert({
      event_id: event.id,
      event_type: eventType,
      paypal_subscription_id: typeof subscriptionId === "string" ? subscriptionId : null,
    }, { onConflict: "event_id", ignoreDuplicates: true });
    if (eventError) throw eventError;

    return NextResponse.json({ received: true });
  } catch (error) {
    console.error("[PAYPAL_WEBHOOK]", error);
    return NextResponse.json({ error: "No pudimos procesar el webhook." }, { status: 500 });
  }
}
