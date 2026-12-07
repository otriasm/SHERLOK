# Cómo activar el cobro

Sherlok ya trae todo el flujo de cobro: cuentas con enlace por correo, créditos, pago con Stripe (tarjeta y OXXO), desbloqueo de reportes y API para empresas. Para cobrar de verdad faltan cuentas en tres servicios y unos datos legales.

## Modelo

| | Gratis | 1 crédito |
|---|---|---|
| Veredicto, puntaje y su cálculo | ✓ | ✓ |
| Competidores a 1 y 2 km (cuántos), población, nivel socioeconómico | ✓ | ✓ |
| Señales a favor y riesgos | ✓ | ✓ |
| Nombre, distancia y tamaño de cada competidor, en el mapa | | ✓ |
| Generadores de flujo, entorno, giros con menos competencia | | ✓ |
| Siguientes pasos y PDF | | ✓ |

- Al crear cuenta: 1 crédito de regalo (`CREDITOS_BIENVENIDA`).
- Paquetes en `src/domain/planes.ts`: 1 por $249, 3 por $599 y 10 por $1,490 (MXN, IVA incluido). Son precios iniciales: cámbialos ahí.
- Un reporte desbloqueado se ve completo para cualquiera con el enlace. Así, compartirlo por WhatsApp hace de publicidad.
- API: `POST /api/v1/reportes` con `Authorization: Bearer sk_sherlok_…` cuesta 1 crédito y devuelve el reporte completo en JSON.

Lo bloqueado se quita de los datos antes de mandarlos (`src/domain/acceso.ts`); no se oculta con CSS. Hay pruebas que lo verifican.

## 1. Stripe (pagos)

1. Crea tu cuenta en Stripe con los datos fiscales de trias.lab.
2. En **Configuración › Métodos de pago**, activa **tarjeta** y **OXXO**.
3. En **Desarrolladores › Claves de API**, copia la clave secreta a `STRIPE_SECRET_KEY`. Empieza con la de prueba (`sk_test_…`).
4. En **Desarrolladores › Webhooks**, agrega un destino:
   - URL: `https://TU-DOMINIO/webhooks/stripe`
   - Eventos: `checkout.session.completed` y `checkout.session.async_payment_succeeded`
   - Copia el secreto de firma (`whsec_…`) a `STRIPE_WEBHOOK_SECRET`.
5. Prueba con la tarjeta de pruebas de Stripe y revisa que el saldo suba en `/cuenta`.

Por qué dos eventos: con tarjeta el pago se confirma al instante (`completed` con `payment_status=paid`); con OXXO, la persona paga en la tienda horas después y llega `async_payment_succeeded`. Las dos rutas acreditan **una sola vez** por compra (la referencia es el id de la sesión de pago). Si el monto o la moneda no coinciden con el catálogo, no se acredita y se registra `pago_no_coincide` para revisarlo a mano.

## 2. Resend (correo de acceso)

1. Crea cuenta en Resend y verifica tu dominio (registros DNS que te indica).
2. Crea una API key y ponla en `RESEND_API_KEY`.
3. Pon en `CORREO_REMITENTE` una dirección de ese dominio, p. ej. `Sherlok <hola@tu-dominio.mx>`.

Sin Resend, el servidor arranca y da reportes básicos, pero nadie puede entrar a su cuenta.

## 3. Hospedaje

- Un servidor con Node 22 y disco persistente (Railway, Render, Fly.io o un VPS). SQLite necesita **disco persistente**: en un servicio sin disco se perderían cuentas y créditos.
- `PUBLIC_URL` con `https://`: así la cookie de sesión sale con `Secure`.
- **Respaldo diario** del archivo `BASE_DATOS` (ahí están los créditos pagados). Con varias instancias, migrar a Postgres (`db/migrations/001_init.sql`).

## 4. Legal (antes de cobrar)

- `public/privacidad.html` y `public/terminos.html` son **borradores**: llena los datos entre corchetes (razón social, RFC, domicilio, correos) y revísalos con un abogado.
- Facturación (CFDI): los términos indican un correo para pedir factura. Se puede automatizar después con Facturapi, como en Conta.

## Métricas del embudo

Eventos en la analítica (sin datos personales): `reporte_generado` → `enlace_acceso_enviado` → `cuenta_creada` → `reporte_desbloqueado` → `checkout_iniciado` → `pago_acreditado`.
