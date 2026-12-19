#!/usr/bin/env node

/**
 * Creates/reuses FinanceTrack Plus catalog entries in PayPal Sandbox only.
 * This script never creates a subscription or charges a buyer.
 */
const BASE_URL = "https://api-m.sandbox.paypal.com";
const PRODUCT_NAME = "FinanceTrack Plus";
const PLANS = [
  {
    name: "FinanceTrack Plus - Mensual",
    intervalUnit: "MONTH",
    intervalCount: 1,
    amount: "6.99",
    requestId: "ftai-plus-monthly-sbx-202612",
  },
  {
    name: "FinanceTrack Plus - Anual",
    intervalUnit: "YEAR",
    intervalCount: 1,
    amount: "59.99",
    requestId: "ftai-plus-annual-sbx-202612",
  },
];

const clientId = process.env.PAYPAL_CLIENT_ID?.trim();
const clientSecret = process.env.PAYPAL_CLIENT_SECRET?.trim();

if (!clientId || !clientSecret) {
  console.error("Faltan PAYPAL_CLIENT_ID o PAYPAL_CLIENT_SECRET.");
  console.error("Configurá las credenciales Sandbox localmente; nunca las pegues en el chat ni las subas al repositorio.");
  process.exit(1);
}

async function request(path, { method = "GET", token, body, requestId } = {}) {
  const headers = { Accept: "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body) headers["Content-Type"] = "application/json";
  if (requestId) headers["PayPal-Request-Id"] = requestId;

  const response = await fetch(`${BASE_URL}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = payload.message || payload.name || "Error de API sin detalle.";
    throw new Error(`PayPal Sandbox respondió HTTP ${response.status}: ${detail}`);
  }
  return payload;
}

async function getAccessToken() {
  const basic = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
  const response = await fetch(`${BASE_URL}/v1/oauth2/token`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${basic}`,
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body: "grant_type=client_credentials",
    cache: "no-store",
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || typeof payload.access_token !== "string") {
    throw new Error(`No se pudo autenticar con PayPal Sandbox (HTTP ${response.status}).`);
  }
  return payload.access_token;
}

async function listAll(path, collectionKey, token) {
  const first = await request(`${path}?page_size=20&page=1&total_required=true`, { token });
  const items = Array.isArray(first[collectionKey]) ? [...first[collectionKey]] : [];
  const totalPages = Math.min(Number(first.total_pages) || 1, 20);
  for (let page = 2; page <= totalPages; page += 1) {
    const next = await request(`${path}?page_size=20&page=${page}&total_required=true`, { token });
    if (Array.isArray(next[collectionKey])) items.push(...next[collectionKey]);
  }
  return items;
}

async function getOrCreateProduct(token) {
  const products = await listAll("/v1/catalogs/products", "products", token);
  const matches = products.filter((item) => item.name === PRODUCT_NAME);
  if (matches.length > 1) {
    throw new Error("Hay más de un producto FinanceTrack Plus en Sandbox. Revisá el catálogo antes de continuar.");
  }
  if (matches.length === 1) {
    if (matches[0].type !== "DIGITAL" || matches[0].category !== "SOFTWARE") {
      throw new Error("El producto FinanceTrack Plus existente no tiene el tipo/categoría esperados. Revisá el catálogo antes de continuar.");
    }
    console.log("Producto FinanceTrack Plus: ya existía; se reutiliza.");
    return matches[0].id;
  }

  const created = await request("/v1/catalogs/products", {
    method: "POST",
    token,
    requestId: "ftai-plus-product-sbx-202612",
    body: {
      name: PRODUCT_NAME,
      description: "Suscripción digital a las funciones FinanceTrack Plus.",
      type: "DIGITAL",
      category: "SOFTWARE",
    },
  });
  if (!created.id) throw new Error("PayPal no devolvió el ID del producto creado.");
  console.log("Producto FinanceTrack Plus: creado en Sandbox.");
  return created.id;
}

function hasExpectedPricing(plan, config) {
  const cycle = plan.billing_cycles?.find((item) => item.tenure_type === "REGULAR");
  const frequency = cycle?.frequency;
  const price = cycle?.pricing_scheme?.fixed_price;
  return (
    plan.status === "ACTIVE" &&
    frequency?.interval_unit === config.intervalUnit &&
    Number(frequency?.interval_count) === config.intervalCount &&
    price?.currency_code === "USD" &&
    price?.value === config.amount
  );
}

async function getOrCreatePlan(token, productId, config) {
  const query = new URLSearchParams({ product_id: productId, page_size: "20", page: "1", total_required: "true" });
  const first = await request(`/v1/billing/plans?${query.toString()}`, { token });
  const plans = Array.isArray(first.plans) ? [...first.plans] : [];
  const totalPages = Math.min(Number(first.total_pages) || 1, 20);
  for (let page = 2; page <= totalPages; page += 1) {
    query.set("page", String(page));
    const next = await request(`/v1/billing/plans?${query.toString()}`, { token });
    if (Array.isArray(next.plans)) plans.push(...next.plans);
  }

  const matches = plans.filter((item) => item.name === config.name);
  if (matches.length > 1) {
    throw new Error(`Hay planes duplicados llamados "${config.name}". Revisá el catálogo Sandbox.`);
  }
  if (matches.length === 1) {
    if (!hasExpectedPricing(matches[0], config)) {
      throw new Error(`El plan "${config.name}" ya existe con una configuración distinta. No se modificó ni se creó otro.`);
    }
    console.log(`${config.name}: ya existía; se reutiliza.`);
    return matches[0].id;
  }

  const created = await request("/v1/billing/plans", {
    method: "POST",
    token,
    requestId: config.requestId,
    body: {
      product_id: productId,
      name: config.name,
      description: `FinanceTrack Plus ${config.intervalUnit === "MONTH" ? "mensual" : "anual"} - USD ${config.amount}`,
      status: "ACTIVE",
      billing_cycles: [
        {
          frequency: { interval_unit: config.intervalUnit, interval_count: config.intervalCount },
          tenure_type: "REGULAR",
          sequence: 1,
          total_cycles: 0,
          pricing_scheme: {
            fixed_price: { value: config.amount, currency_code: "USD" },
          },
        },
      ],
      payment_preferences: {
        auto_bill_outstanding: true,
        setup_fee_failure_action: "CONTINUE",
        payment_failure_threshold: 3,
      },
    },
  });
  if (!created.id) throw new Error(`PayPal no devolvió el ID de "${config.name}".`);
  console.log(`${config.name}: creado en Sandbox.`);
  return created.id;
}

async function main() {
  console.log("Conectando exclusivamente con PayPal Sandbox...");
  const token = await getAccessToken();
  console.log("Autenticación Sandbox: correcta.");

  const productId = await getOrCreateProduct(token);
  const planIds = [];
  for (const config of PLANS) {
    planIds.push({ name: config.name, id: await getOrCreatePlan(token, productId, config) });
  }

  console.log("\nCatálogo Sandbox listo:");
  console.log(`PAYPAL_PRODUCT_ID=${productId}`);
  for (const plan of planIds) {
    console.log(`${plan.name}: ${plan.id}`);
  }
  console.log("\nNo se creó ninguna suscripción ni se realizó ningún cobro.");
}

main().catch((error) => {
  console.error("No se pudo preparar el catálogo PayPal Sandbox.");
  console.error(error instanceof Error ? error.message : "Error desconocido.");
  process.exit(1);
});
