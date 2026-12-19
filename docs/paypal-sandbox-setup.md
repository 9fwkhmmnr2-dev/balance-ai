# PayPal Sandbox — diagnóstico inicial

FinanceTrack integra PayPal por etapas. Este primer paso **solo verifica** que la aplicación Sandbox pueda autenticarse y consultar la API de suscripciones.

## Requisitos

- La persona adulta titular de la cuenta PayPal debe administrar la cuenta de vendedor y autorizar su uso.
- Crear/usar una aplicación **Sandbox** en PayPal Developer.
- Guardar el Client ID y Client Secret únicamente en el entorno local seguro del proyecto.
- No enviar credenciales por chat, correo ni issues; no subirlas al repositorio.

## Variables locales

Agregar a `.env.local` (archivo ignorado por Git):

```dotenv
PAYPAL_CLIENT_ID=...
PAYPAL_CLIENT_SECRET=...
```

Usar únicamente credenciales Sandbox. El script fija el host `api-m.sandbox.paypal.com`; no permite operar contra producción.

## Ejecutar

```bash
npm run paypal:check-sandbox
```

El script:
1. Solicita un token OAuth con Client Credentials.
2. Consulta `GET /v1/billing/plans?page_size=1`.
3. Informa si la autenticación y el acceso de lectura funcionan.

No crea productos ni planes, no crea suscripciones y no realiza cobros.

## Qué sigue

- Si OAuth falla: revisar que ambas credenciales pertenezcan a la misma app Sandbox.
- Si OAuth funciona pero la consulta de planes falla: revisar permisos/acceso de Subscriptions API de la app y la elegibilidad/onboarding de la cuenta vendedora.
- Solo después de confirmar el acceso, preparar la creación idempotente del producto FinanceTrack Plus y sus dos planes (USD 6.99 mensual y USD 59.99 anual), y el checkout Sandbox.
- Antes de producción, la titular adulta debe confirmar que PayPal habilita suscripciones para la cuenta y el país, y revisar requisitos comerciales, fiscales y de cobro.

La concesión de FINANCE PLUS nunca debe depender únicamente del retorno del navegador: requiere verificación del estado mediante PayPal y notificaciones/webhooks autenticados.
