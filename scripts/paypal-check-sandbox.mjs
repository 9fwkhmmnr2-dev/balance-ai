#!/usr/bin/env node

/**
 * Safe PayPal Sandbox diagnostic.
 * This script only requests an OAuth token and reads the seller's first page
 * of subscription plans. It never creates products/plans or charges anyone.
 */
const clientId = process.env.PAYPAL_CLIENT_ID?.trim();
const clientSecret = process.env.PAYPAL_CLIENT_SECRET?.trim();

if (!clientId || !clientSecret) {
  console.error("Faltan PAYPAL_CLIENT_ID o PAYPAL_CLIENT_SECRET.");
  console.error("Configurá ambas variables localmente; nunca las pegues en el chat ni las subas al repositorio.");
  process.exit(1);
}

const baseUrl = "https://api-m.sandbox.paypal.com";
const basicAuth = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");

async function main() {
  const tokenResponse = await fetch(`${baseUrl}/v1/oauth2/token`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${basicAuth}`,
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body: "grant_type=client_credentials",
  });

  const tokenPayload = await tokenResponse.json().catch(() => ({}));
  if (!tokenResponse.ok || typeof tokenPayload.access_token !== "string") {
    console.error(`PayPal Sandbox rechazó la autenticación (HTTP ${tokenResponse.status}).`);
    console.error(tokenPayload.error_description || tokenPayload.message || "Revisá que la app y las credenciales sean de Sandbox.");
    process.exit(1);
  }

  console.log("1/2 OAuth Sandbox: correcto.");

  const plansResponse = await fetch(`${baseUrl}/v1/billing/plans?page_size=1`, {
    headers: {
      Authorization: `Bearer ${tokenPayload.access_token}`,
      Accept: "application/json",
    },
    cache: "no-store",
  });

  const plansPayload = await plansResponse.json().catch(() => ({}));
  if (!plansResponse.ok) {
    console.error(`La API de suscripciones respondió HTTP ${plansResponse.status}.`);
    console.error(plansPayload.message || plansPayload.error_description || "La app podría no tener acceso a Subscriptions API.");
    process.exit(2);
  }

  console.log("2/2 Subscriptions API: lectura correcta.");
  console.log("Resultado: las credenciales Sandbox autentican y pueden consultar planes.");
  console.log("No se crearon productos ni planes y no se realizó ningún cobro.");
}

main().catch((error) => {
  console.error("No se pudo completar la comprobación de Sandbox.");
  console.error(error instanceof Error ? error.message : "Error desconocido.");
  process.exit(1);
});
