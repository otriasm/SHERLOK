import { z } from "zod";

const Esquema = z.object({
  PORT: z.coerce.number().int().positive().default(3000),
  HOST: z.string().default("0.0.0.0"),
  /** URL pública (para enlaces compartibles y el PDF). */
  PUBLIC_URL: z.string().url().default("http://localhost:3000"),

  /** Token gratuito del API del DENUE (INEGI). Obligatorio salvo en modo demo. */
  DENUE_TOKEN: z.string().optional(),
  /** Datos ficticios para probar la interfaz sin llaves. */
  SHERLOK_DEMO: z.enum(["0", "1"]).default("0"),

  /** Archivos JSON del Censo por AGEB, separados por coma (los genera `npm run censo:cargar`). */
  CENSO_ARCHIVOS: z.string().default(""),

  GOOGLE_MAPS_API_KEY: z.string().optional(),
  ORS_API_KEY: z.string().optional(),

  /** Sin llave de Claude, el texto del reporte sale de la plantilla. */
  ANTHROPIC_API_KEY: z.string().optional(),
  SHERLOK_MODELO: z.string().default("claude-opus-5-5"),
  SHERLOK_ESFUERZO: z.enum(["low", "medium", "high"]).default("medium"),

  /** Solicitudes de reporte por IP por minuto. */
  LIMITE_POR_MINUTO: z.coerce.number().int().positive().default(10),

  /** Distribuciones de la ciudad para el puntaje (genera con `npm run calibrar`). */
  CALIBRACION: z.string().default("src/data/calibracion-cdmx.json"),

  /** Caché del DENUE (SQLite, separada de la base de datos de cuentas: se puede borrar sin perder nada). */
  CACHE_DENUE: z.string().default("data/cache-denue.db"),

  /** Archivo SQLite con reportes, cuentas y créditos. Respáldalo: ahí está el dinero. */
  BASE_DATOS: z.string().default("data/sherlok.db"),
  /** Créditos de regalo al crear cuenta (1 = primer reporte completo gratis). */
  CREDITOS_BIENVENIDA: z.coerce.number().int().min(0).default(1),

  /** Stripe: llave secreta (sk_live_… o sk_test_…) y secreto del webhook (whsec_…). */
  STRIPE_SECRET_KEY: z.string().optional(),
  STRIPE_WEBHOOK_SECRET: z.string().optional(),
  /** Métodos de pago de Stripe Checkout, separados por coma. */
  STRIPE_METODOS: z.string().default("card,oxxo"),

  /** Correo de enlaces de acceso (Resend). */
  RESEND_API_KEY: z.string().optional(),
  CORREO_REMITENTE: z.string().default("Sherlok <hola@trias.lab>"),
});

export type Config = z.infer<typeof Esquema>;

export function leerConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const config = Esquema.parse(env);
  if (config.SHERLOK_DEMO === "0" && !config.DENUE_TOKEN) {
    throw new Error(
      "Falta DENUE_TOKEN. Solicítalo gratis en el portal del INEGI (API del DENUE) o arranca con SHERLOK_DEMO=1 para probar con datos ficticios.",
    );
  }
  if (config.SHERLOK_DEMO === "0") {
    if (Boolean(config.STRIPE_SECRET_KEY) !== Boolean(config.STRIPE_WEBHOOK_SECRET)) {
      throw new Error("Stripe necesita STRIPE_SECRET_KEY y STRIPE_WEBHOOK_SECRET juntos (sin el webhook, los pagos no acreditan créditos).");
    }
  }
  return config;
}
