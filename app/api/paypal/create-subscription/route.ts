import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { getAuthenticatedUser, getPayPalAccessToken, getSupabaseAdmin, paypalRequest } from "@/lib/server/paypal";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const user = await getAuthenticatedUser(request);
    if (!user) return NextResponse.json({ error: "Iniciá sesión para continuar." }, { status: 401 });

    const body = await request.json().catch(() => ({}));
    const interval = body?.interval;
    if (interval !== "monthly" && interval !== "annual") {
      return NextResponse.json({ error: "Elegí un plan válido." }, { status: 400 });
    }

    const planId = interval === "monthly"
      ? process.env.PAYPAL_PLAN_ID_MONTHLY
      : process.env.PAYPAL_PLAN_ID_ANNUAL;
    const appUrl = process.env.NEXT_PUBLIC_APP_URL;
    if (!planId || !appUrl) {
      return NextResponse.json({ error: "El checkout Sandbox todavía no está configurado." }, { status: 503 });
    }
    const parsedAppUrl = new URL(appUrl);
    if (parsedAppUrl.protocol !== "https:" && parsedAppUrl.hostname !== "localhost") {
      return NextResponse.json({ error: "La URL de FinanceTrack debe usar HTTPS." }, { status: 503 });
    }

    const token = await getPayPalAccessToken();
    const subscription = await paypalRequest<any>("/v1/billing/subscriptions", token, {
      method: "POST",
      headers: { "PayPal-Request-Id": randomUUID() },
      body: JSON.stringify({
        plan_id: planId,
        custom_id: user.id,
        application_context: {
          brand_name: "FinanceTrack",
          locale: "es-AR",
          shipping_preference: "NO_SHIPPING",
          user_action: "SUBSCRIBE_NOW",
          return_url: `${parsedAppUrl.origin}/finance-plus/return`,
          cancel_url: `${parsedAppUrl.origin}/finance-plus?paypal=cancelled`,
        },
      }),
    });

    const approval = Array.isArray(subscription.links)
      ? subscription.links.find((link: any) => link.rel === "approve")?.href
      : null;
    if (!subscription.id || typeof approval !== "string") {
      throw new Error("PayPal no devolvió el enlace de aprobación.");
    }
    const approvalUrl = new URL(approval);
    if (approvalUrl.protocol !== "https:" || !/^(www\.)?sandbox\.paypal\.com$/i.test(approvalUrl.hostname)) {
      throw new Error("PayPal devolvió un enlace Sandbox no válido.");
    }

    const admin = getSupabaseAdmin();
    const { error } = await admin.from("paypal_subscription_records").insert({
      user_id: user.id,
      paypal_subscription_id: subscription.id,
      paypal_plan_id: planId,
      billing_interval: interval,
      status: subscription.status || "APPROVAL_PENDING",
    });
    if (error) throw error;

    return NextResponse.json({ approvalUrl: approvalUrl.toString(), subscriptionId: subscription.id });
  } catch (error) {
    console.error("[PAYPAL_CREATE_SUBSCRIPTION]", error);
    return NextResponse.json({
      error: error instanceof Error ? error.message : "No pudimos iniciar el checkout Sandbox.",
    }, { status: 500 });
  }
}
