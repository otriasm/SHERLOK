# Sherlok · por trias.lab

**Investiga la zona antes de firmar la renta.** Sherlok recibe un giro (cafetería, taquería, gimnasio…) y una ubicación en México (dirección, enlace de Google Maps o coordenadas), y devuelve un reporte con veredicto: **avanzar, negociar o buscar otra zona**.

## Qué hace cada reporte

| Sección | Fuente | Cómo se calcula |
|---|---|---|
| Competencia directa a 1 km y de 1 a 2 km | INEGI DENUE (API) | Negocios cuya clase SCIAN coincide con el giro |
| Saturación relativa | DENUE | Densidad de competencia a 1 km ÷ densidad en el anillo de 1 a 2 km |
| Población, viviendas y ocupación a 1 km | INEGI Censo 2020 por AGEB | Suma de las AGEB cuyo centroide cae en el radio |
| Nivel socioeconómico | Censo 2020 | **Índice propio** (escolaridad 35%, auto 25%, internet 20%, computadora 20%). No es AMAI |
| Generadores de flujo | DENUE | Escuelas, hospitales, oficinas, gobierno, comercio, transporte y hoteles a 1 km |
| Otros giros con espacio | DENUE + Censo | Habitantes por negocio para los demás giros del catálogo |
| Alcance a pie de 5, 10 y 15 min | OpenRouteService (opcional) | Isócronas |
| Resumen, señales, riesgos, siguientes pasos | Claude (opcional) | Redacta **solo con las cifras calculadas**: si escribe un número que no está en los datos, el texto se descarta y se usa la plantilla |

**Calibrado con datos reales.** Cada medida se compara contra 120 zonas reales de CDMX para el mismo giro (`src/data/calibracion-cdmx.json`, generado con `npm run calibrar`). Por eso el reporte dice cosas como "más holgado que el 72% de las zonas de Ciudad de México". Validación sobre 320 reportes en 40 zonas nuevas: cerca de 25% Avanzar, 55% Negociar y 18% Buscar otra zona, parejo entre giros. Para otra ciudad, se carga su Censo y se corre `npm run calibrar` con su archivo.

**Puntaje (0–100)**, con todos los pesos a la vista en `src/domain/puntaje.ts`:
competencia 40%, mercado 25%, generadores 20% y afinidad socioeconómica 15%. Con 65 o más el veredicto es avanzar; de 45 a 64, negociar; con menos de 45, buscar otra zona.

## Cómo se cobra

- **Gratis:** reporte básico con veredicto, puntaje, cifras clave, señales y riesgos.
- **1 crédito:** reporte completo (competidores con nombre en el mapa, generadores, entorno, oportunidades, siguientes pasos y PDF). La primera cuenta trae 1 crédito de regalo.
- **Paquetes:** 1 por $249, 3 por $599 y 10 por $1,490 MXN (en `src/domain/planes.ts`). Pago con Stripe: tarjeta u OXXO.
- **API para empresas:** 1 crédito por reporte completo en JSON.
- Cuentas sin contraseña (enlace por correo con Resend). Datos en SQLite (`BASE_DATOS`).

Pasos para activarlo: **`docs/cobrar.md`**.

Además incluye:
- **Comparador** de 2 a 3 ubicaciones (`/comparar`).
- **Calculadora** de punto de equilibrio y recuperación (`/calculadora`).
- Botón para compartir por WhatsApp y descarga en PDF (con Playwright).

## Arranque rápido

```bash
npm install
npm test            # pruebas sin red
npm run typecheck
```

Probar la interfaz con datos **ficticios** (sin llaves):

```bash
SHERLOK_DEMO=1 npm run dev
```

Con datos reales:

```bash
cp .env.example .env    # pon tu DENUE_TOKEN y, si quieres, las demás llaves
npm run dev
```

Para cargar el Censo, sigue `docs/datos-inegi.md`.

Detrás de un proxy HTTPS (por ejemplo, en un entorno de nube con red limitada), el `fetch` de Node no usa `HTTPS_PROXY` por su cuenta: arranca con `NODE_USE_ENV_PROXY=1` (Node 22.21 o superior).

### Lo que se aprendió en la primera prueba con datos reales (CDMX, 30 nov 2026)

- **El DENUE exige 4 o más decimales en las coordenadas.** Con `19.357` responde "No hay resultados." y con `19.3570` trae 3,090 negocios. El adaptador manda siempre 6 decimales.
- Sin resultados, la API responde texto plano ("No hay resultados."), no JSON.
- Una consulta "todos" a 2 km en Roma Norte trae ~19 mil negocios (~14 MB) y tarda de 3 a 20 segundos. Por eso el límite de tiempo es de 45 s y hay un reintento ante fallas de red.
- Las clases de los 16 giros y 7 generadores se validaron contra las 631 clases reales de Roma Norte. Se corrigieron los casos donde un giro atrapaba clases ajenas (mayoristas de abarrotes y papelería, "clínicas de belleza" como salud, "investigación de mercados" como comercio, renta de autobuses como transporte).
- Censo CDMX: 2,431 de 2,433 AGEB unidas a su polígono; población total de 9,138,524 personas.
- Con los umbrales fijos iniciales casi todo salía "Avanzar": el tope de generadores era 25 y la zona típica de CDMX tiene 69. Se reemplazaron por percentiles contra zonas reales.
- Sin Google Maps, la zona se nombra con la colonia más común entre los negocios cercanos del DENUE ("Col. Obrera (zona aproximada)"), y en la página de inicio se puede marcar el punto en un mapa o usar la ubicación del teléfono.

| Variable | ¿Obligatoria? | Para qué |
|---|---|---|
| `DENUE_TOKEN` | Sí (salvo demo) | Negocios del DENUE |
| `CENSO_ARCHIVOS` | Recomendada | Población y nivel socioeconómico |
| `GOOGLE_MAPS_API_KEY` | Opcional | Buscar por dirección escrita. Sin ella se aceptan enlaces de Maps y coordenadas |
| `ORS_API_KEY` | Opcional | Isócronas a pie |
| `ANTHROPIC_API_KEY` | Opcional | Redacción con Claude. Sin ella se usa la plantilla |
| `RESEND_API_KEY` | Para cobrar | Correos con el enlace para entrar |
| `STRIPE_SECRET_KEY` + `STRIPE_WEBHOOK_SECRET` | Para cobrar | Pagos con tarjeta y OXXO |
| `BASE_DATOS` | — | Archivo SQLite (por defecto `data/sherlok.db`). Respáldalo |
| `CACHE_DENUE` | — | Caché de consultas al DENUE (7 días). Se puede borrar sin perder nada |
| `CALIBRACION` | — | Distribuciones de la ciudad para el puntaje (por defecto CDMX) |

## API

| Método | Ruta | Cuerpo / respuesta |
|---|---|---|
| `POST` | `/api/reportes` | `{ giro, ubicacion }` o `{ giro, lat, lng }` → `{ id, url, veredicto, puntaje }` |
| `GET` | `/api/reportes/:id` | Reporte en JSON (básico o completo según esté desbloqueado) |
| `POST` | `/api/reportes/:id/desbloquear` | Gasta 1 crédito (requiere sesión) |
| `POST` | `/api/acceso` · `GET /entrar/:token` | Enlace mágico por correo · canje y sesión |
| `GET` | `/api/cuenta` · `POST /api/salir` | Saldo y mis reportes · cerrar sesión |
| `GET` | `/api/planes` · `POST /api/checkout` | Paquetes · página de pago de Stripe |
| `POST` | `/webhooks/stripe` | Acredita créditos (firma verificada, idempotente) |
| `POST` | `/api/llaves` | Genera llave de API (revoca la anterior) |
| `POST` | `/api/v1/reportes` · `GET /api/v1/saldo` | API para empresas con `Authorization: Bearer sk_sherlok_…` |
| `POST` | `/api/comparar` | `{ giro, ubicaciones: [2 a 3] }` → ranking |
| `POST` | `/api/calculadora` | Punto de equilibrio y recuperación |
| `GET` | `/api/giros` | Catálogo de giros |
| `GET` | `/r/:id` · `/r/:id.pdf` | Reporte en HTML · PDF |
| `GET` | `/health` | Estado |

## Arquitectura

Puertos y adaptadores, igual que Conta:

```
src/domain/      reglas puras: geo, giros (SCIAN), NSE, puntaje, verificación de cifras, calculadora,
                 planes (precios) y acceso (qué ve el básico y qué el completo)
src/report/      motor que arma el reporte + resolución de ubicación + plantilla de texto
src/ports.ts     interfaces: Directorio, Censo, Geocodificador, Isocronas, Redactor, Almacén, PDF, Analítica
src/adapters/    DENUE, Censo en memoria, Google Geocoding, OpenRouteService, Claude, Playwright, demo,
                 SQLite (reportes, cuentas, créditos), Stripe, Resend, pagos simulados (solo demo)
src/http/        Fastify: API, páginas y límite por IP
src/web/         HTML del reporte (servidor)
public/          landing, comparador, calculadora y estilos
scripts/         carga del Censo
db/migrations/   esquema Postgres + PostGIS para producción
```

## Siguientes pasos

1. **Primera prueba real**: token del DENUE + Censo de CDMX. Validar en 5 o 10 zonas conocidas que la competencia por clase SCIAN cuadre con lo que se ve en la calle, y ajustar `claseDenue` y `nseObjetivo` en `src/domain/giros.ts`.
2. **Activar el cobro**: Stripe, Resend, hospedaje con disco persistente y textos legales (`docs/cobrar.md`).
3. **Escalar**: con varias instancias, `AlmacenReportes`, `Cuentas` y `Censo` sobre Postgres/PostGIS (`db/migrations/001_init.sql`).
4. **Canal WhatsApp**: reutilizar el adaptador de WhatsApp Cloud API de Conta. El usuario manda un pin y el giro, y recibe el enlace del reporte.
5. **Tráfico vehicular** (TomTom u otra fuente) como quinto componente del puntaje.
6. **Mapa de oportunidad**: un mapa de calor por AGEB de habitantes por negocio para un giro en toda la ciudad.
