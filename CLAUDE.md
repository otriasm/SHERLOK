# Contexto para agentes (Claude Code u otros). Mismo contenido que AGENTS.md

**Sherlok** (por trias.lab) da reportes de viabilidad de ubicación para negocios en México: giro + ubicación → competencia (INEGI DENUE), población y nivel socioeconómico (Censo 2020 por AGEB), generadores de flujo, isócrona y un veredicto (avanzar, negociar o buscar otra zona). Detalle en `README.md`.

## Cómo trabajar

```bash
npm install
npm test            # sin red; debe pasar siempre
npm run typecheck   # debe quedar limpio
SHERLOK_DEMO=1 npm run dev   # interfaz con datos ficticios
```

- Node 22+, TypeScript, ESM (imports con extensión `.js`).
- Stack: Fastify, Zod, `@anthropic-ai/sdk`, Vitest. Leaflet y OpenStreetMap en el navegador.
- Antes de dar por terminado un cambio: `npm test` y `npm run typecheck` en verde.

## Reglas

1. `src/domain/` no importa nada externo. `src/report/` solo habla con interfaces de `src/ports.ts`; nunca importa adaptadores.
2. **La IA nunca inventa cifras.** Toda cifra del texto redactado debe existir en los hechos (`cifrasNoRespaldadas`). Si no, se usa la plantilla. La IA tampoco decide el veredicto: lo calcula `src/domain/puntaje.ts`.
3. El nivel socioeconómico es un índice propio. No llamarlo AMAI.
4. Nada de datos personales en analítica ni logs: ni direcciones ni coordenadas. El token del DENUE va en la URL: nunca registrar esa URL.
5. Todos los textos para el usuario viven en `src/messages/catalog.ts`.
6. Todo lo que viene del DENUE o del usuario se escapa con `esc()` antes de ir al HTML.
7. Las pruebas usan los dobles de `test/fakes.ts` y datos ficticios, no la red.
8. No subir `.env`, llaves, la base de datos ni archivos del Censo (`data/`).
9. **Dinero:** todo cambio de saldo pasa por `Cuentas` con una `referencia` única (idempotente) y en transacción. Los créditos solo se acreditan desde el webhook de Stripe con firma verificada y monto igual al del catálogo, nunca al volver de la página de pago.
10. **Lo de pago no sale del servidor sin pagar:** el reporte básico se arma con `vistaDe()`, que quita los datos bloqueados. Nunca ocultarlos solo con CSS.
11. Tokens de acceso, sesiones y llaves de API se guardan como hash; en claro solo en el correo, la cookie (HttpOnly) o la pantalla donde se muestran una vez.
