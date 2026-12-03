type BrevoResult = { messageId?: string | number };

function requiredEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Brevo no está configurado: falta ${name}.`);
  return value;
}

async function postBrevo(path: string, payload: Record<string, unknown>): Promise<BrevoResult> {
  const apiKey = requiredEnv("BREVO_API_KEY");
  const response = await fetch(`https://api.brevo.com/v3/${path}`, {
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/json",
      "api-key": apiKey,
    },
    body: JSON.stringify(payload),
    cache: "no-store",
  });

  const result = await response.json().catch(() => ({})) as BrevoResult;
  if (!response.ok) {
    console.error("[BREVO_DELIVERY_FAILED]", { path, status: response.status });
    throw new Error("Brevo no pudo procesar el aviso.");
  }
  return result;
}

/**
 * Sends a privacy-safe transactional email. The body is intentionally fixed:
 * financial amounts, balances, movement descriptions and user content are never accepted.
 */
export async function sendFinanceNotificationEmail(recipient: string): Promise<BrevoResult> {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
    throw new Error("El email de destino no es válido.");
  }
  return postBrevo("smtp/email", {
    sender: {
      name: requiredEnv("BREVO_SENDER_NAME"),
      email: requiredEnv("BREVO_SENDER_EMAIL"),
    },
    to: [{ email: recipient }],
    subject: "Tenés una novedad en FINANCE.TRACK",
    textContent: "Tenés una novedad en FINANCE.TRACK. Ingresá a tu cuenta para revisarla. Por seguridad, este aviso no incluye información financiera.",
    tags: ["finance-track-notification"],
  });
}

/**
 * Sends a privacy-safe transactional SMS. Only E.164 destinations are accepted.
 */
export async function sendFinanceNotificationSms(recipient: string): Promise<BrevoResult> {
  if (!/^\+[1-9][0-9]{7,14}$/.test(recipient)) {
    throw new Error("El teléfono de destino no es válido.");
  }
  return postBrevo("transactionalSMS/send", {
    sender: requiredEnv("BREVO_SMS_SENDER"),
    recipient,
    content: "FINANCE.TRACK: tenés una novedad. Ingresá a tu cuenta para revisarla.",
    type: "transactional",
    tag: "finance-track-notification",
  });
}
