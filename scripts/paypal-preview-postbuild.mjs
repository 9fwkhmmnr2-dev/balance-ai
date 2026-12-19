#!/usr/bin/env node

import { spawnSync } from "node:child_process";

if (process.env.VERCEL_ENV !== "preview") {
  console.log("PayPal Sandbox diagnostic: omitido fuera de Preview.");
  process.exit(0);
}

const result = spawnSync(
  process.execPath,
  ["scripts/paypal-check-sandbox.mjs"],
  { encoding: "utf8", env: process.env },
);

const safeSuccess = [
  "1/2 OAuth Sandbox: correcto.",
  "2/2 Subscriptions API: lectura correcta.",
  "Resultado: las credenciales Sandbox autentican y pueden consultar planes.",
  "No se crearon productos ni planes y no se realizó ningún cobro.",
];

const stdout = result.stdout || "";
for (const line of safeSuccess) {
  if (stdout.includes(line)) console.log(line);
}

if (result.status === 0) {
  console.log("PAYPAL_SANDBOX_DIAGNOSTIC_OK");
} else {
  const statusLine = (result.stderr || "").match(
    /(?:PayPal Sandbox rechazó la autenticación|La API de suscripciones respondió) \(HTTP \d+\)\./,
  );
  if (statusLine) console.log(statusLine[0]);
  console.log("PAYPAL_SANDBOX_DIAGNOSTIC_FAILED; el build Preview continuará.");
}
