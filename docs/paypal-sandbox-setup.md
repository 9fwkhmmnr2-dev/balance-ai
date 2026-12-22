# PayPal Sandbox — checkout y suscripciones

FinanceTrack usa exclusivamente el host `https://api-m.sandbox.paypal.com` en esta implementación. No hay endpoints de producción ni se habilita Plus por una redirección del navegador sin consultar primero el estado real de la suscripción en PayPal.

## Estado del catálogo Sandbox

Producto: `PROD-4JP381565D557160T`

- Mensual USD 6.99: `P-5RN073745W945844ANMVM32Y`
- Anual USD 59.99: `P-8B313845AE1681406NMVM33A`

Estos identificadores corresponden únicamente a Sandbox.

## Variables de Vercel — Preview solamente

La persona adulta titular de la cuenta PayPal debe administrar la cuenta y autorizar cualquier configuración de vendedor. No colocar credenciales en el repositorio, código del navegador, issues ni chats.

Configurar en el proyecto Vercel, ámbito **Preview** y para la rama `feature/paypal-sandbox-checkout`:

- `PAYPAL_CLIENT_ID` — Client ID de la app Sandbox.
- `PAYPAL_CLIENT_SECRET` — Client Secret de la app Sandbox (secreto).
- `PAYPAL_PLAN_ID_MONTHLY` — `P-5RN073745W945844ANMVM32Y`.
- `PAYPAL_PLAN_ID_ANNUAL` — `P-8B313845AE1681406NMVM33A`.
- `SUPABASE_SERVICE_ROLE_KEY` — clave administrativa secreta de Supabase; nunca usar una clave pública.
- `NEXT_PUBLIC_APP_URL` — URL HTTPS exacta del deployment Preview.
- `NEXT_PUBLIC_PAYPAL_SANDBOX_ENABLED` — `true`.
- `PAYPAL_WEBHOOK_ID` — se obtiene al registrar el webhook Sandbox, después de desplegar el endpoint.

No copiar ni enviar los valores secretos por chat.

## Endpoint webhook

Registrar en la aplicación REST **Sandbox** esta URL:

`https://TU-URL-PREVIEW/api/paypal/webhook`

Seleccionar estos eventos:

- `BILLING.SUBSCRIPTION.ACTIVATED`
- `BILLING.SUBSCRIPTION.UPDATED`
- `BILLING.SUBSCRIPTION.CANCELLED`
- `BILLING.SUBSCRIPTION.SUSPENDED`
- `BILLING.SUBSCRIPTION.EXPIRED`

Guardar el ID del webhook en `PAYPAL_WEBHOOK_ID`, dentro del ámbito Preview. El endpoint valida la firma consultando a PayPal antes de procesar un evento.

## Flujo implementado

1. La persona inicia sesión en FinanceTrack y elige mensual o anual.
2. El servidor crea una suscripción con el plan Sandbox correspondiente y guarda la relación entre usuario y suscripción.
3. El comprador aprueba en PayPal Sandbox y vuelve a `/finance-plus/return`.
4. El servidor consulta directamente la suscripción en PayPal y compara el usuario y el plan antes de actualizar el estado Plus.
5. Los webhooks autenticados mantienen el estado cuando la suscripción cambia.

La app no recibe ni almacena datos de tarjetas. La base de datos bloquea escrituras directas de usuarios en las tablas de suscripciones PayPal; solo el servidor confiable las modifica.

## Pruebas

Usar exclusivamente cuentas de comprador Sandbox y con supervisión de la persona adulta titular de la cuenta comercial. Una prueba de Sandbox no es una compra real. No configurar credenciales Live ni desplegar este flujo como producción.

Antes de cualquier lanzamiento real, la titular adulta debe revisar elegibilidad de PayPal para el país, condiciones comerciales, impuestos, cancelaciones, reembolsos y soporte.
