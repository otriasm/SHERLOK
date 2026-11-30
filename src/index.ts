import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { RedactorClaude } from "./adapters/claude-redactor.js";
import { CensoEnMemoria, CensoVacio } from "./adapters/censo-json.js";
import { CensoDemo, DirectorioDemo } from "./adapters/demo.js";
import { DenueDirectorio } from "./adapters/denue.js";
import { DirectorioConCache } from "./adapters/denue-cache.js";
import { GoogleGeocodificador, SinGeocodificador } from "./adapters/google-geocoding.js";
import { CorreoEnMemoria, CorreoNoConfigurado, CorreoResend } from "./adapters/correo.js";
import { AnaliticaConsola } from "./adapters/memoria.js";
import { PagosSimulados } from "./adapters/pagos-simulados.js";
import { AlmacenSqlite } from "./adapters/sqlite.js";
import { PagosStripe } from "./adapters/stripe.js";
import { OrsIsocronas, SinIsocronas } from "./adapters/openrouteservice.js";
import { PdfPlaywright } from "./adapters/pdf-playwright.js";
import { leerConfig } from "./config.js";
import { crearServidor } from "./http/servidor.js";
import type { Calibracion } from "./domain/calibracion.js";
import type { Censo, Directorio } from "./ports.js";
import { RedactorPlantilla } from "./report/plantilla.js";

const config = leerConfig();
const demo = config.SHERLOK_DEMO === "1";
const raiz = raizDelProyecto(path.dirname(fileURLToPath(import.meta.url)));
const analitica = new AnaliticaConsola();

let directorio: Directorio;
let censo: Censo;
if (demo) {
  directorio = new DirectorioDemo();
  censo = new CensoDemo();
} else {
  directorio = new DirectorioConCache(new DenueDirectorio({ token: config.DENUE_TOKEN ?? "" }), {
    archivo: path.resolve(raiz, config.CACHE_DENUE),
  });
  const archivos = config.CENSO_ARCHIVOS.split(",").map((s) => s.trim()).filter(Boolean);
  if (archivos.length > 0) {
    const enMemoria = await CensoEnMemoria.desdeArchivos(archivos.map((a) => path.resolve(raiz, a)));
    console.log(`Censo cargado: ${enMemoria.total} AGEB.`);
    censo = enMemoria;
  } else {
    console.warn("Sin CENSO_ARCHIVOS: los reportes no tendrán población ni nivel socioeconómico.");
    censo = new CensoVacio();
  }
}

const redactor = config.ANTHROPIC_API_KEY
  ? new RedactorClaude({
      modelo: config.SHERLOK_MODELO,
      esfuerzo: config.SHERLOK_ESFUERZO,
      alDescartar: (motivo) => analitica.evento("redaccion_descartada", { motivo }),
    })
  : new RedactorPlantilla();

const calibracion = existsSync(path.resolve(raiz, config.CALIBRACION))
  ? (JSON.parse(readFileSync(path.resolve(raiz, config.CALIBRACION), "utf8")) as Calibracion)
  : null;
if (!calibracion) console.warn(`Sin calibración (${config.CALIBRACION}): el puntaje usa escalas fijas de respaldo.`);

const almacen = new AlmacenSqlite({
  archivo: demo ? ":memory:" : path.resolve(raiz, config.BASE_DATOS),
  creditosBienvenida: config.CREDITOS_BIENVENIDA,
});

const pagosSimulados = demo ? new PagosSimulados() : null;
const pagos =
  config.STRIPE_SECRET_KEY && config.STRIPE_WEBHOOK_SECRET
    ? new PagosStripe({
        llaveSecreta: config.STRIPE_SECRET_KEY,
        secretoWebhook: config.STRIPE_WEBHOOK_SECRET,
        metodos: config.STRIPE_METODOS.split(",").map((m) => m.trim()).filter(Boolean),
      })
    : pagosSimulados;

if (!demo && !config.RESEND_API_KEY) {
  console.warn("Sin RESEND_API_KEY: los reportes básicos funcionan, pero nadie puede entrar a su cuenta ni comprar.");
}
if (!demo && !pagos) console.warn("Sin Stripe: las cuentas funcionan, pero no se pueden comprar créditos.");
const correo = config.RESEND_API_KEY
  ? new CorreoResend(config.RESEND_API_KEY, config.CORREO_REMITENTE)
  : demo
    ? new CorreoEnMemoria()
    : new CorreoNoConfigurado();

const app = crearServidor({
  motor: {
    directorio,
    censo,
    isocronas: config.ORS_API_KEY ? new OrsIsocronas(config.ORS_API_KEY) : new SinIsocronas(),
    redactor,
    almacen,
    analitica,
    calibracion,
    alAdvertir: (m) => analitica.evento("fuente_opcional_fallo", { detalle: m.slice(0, 120) }),
  },
  cuentas: almacen,
  correo,
  pagos,
  pagosSimulados,
  geocodificador: config.GOOGLE_MAPS_API_KEY ? new GoogleGeocodificador(config.GOOGLE_MAPS_API_KEY) : new SinGeocodificador(),
  geocodificadorConfigurado: Boolean(config.GOOGLE_MAPS_API_KEY),
  pdf: new PdfPlaywright(),
  urlPublica: config.PUBLIC_URL.replace(/\/$/, ""),
  carpetaPublica: path.join(raiz, "public"),
  limitePorMinuto: config.LIMITE_POR_MINUTO,
  demo,
});

/** Sube desde src/ o dist/src/ hasta la carpeta que tiene package.json. */
function raizDelProyecto(desde: string): string {
  let actual = desde;
  while (!existsSync(path.join(actual, "package.json"))) {
    const padre = path.dirname(actual);
    if (padre === actual) return process.cwd();
    actual = padre;
  }
  return actual;
}

await app.listen({ port: config.PORT, host: config.HOST });
console.log(
  `Sherlok escuchando en ${config.PUBLIC_URL}${demo ? " (modo demostración)" : ""} · redacción: ${config.ANTHROPIC_API_KEY ? config.SHERLOK_MODELO : "plantilla"} · pagos: ${pagos === pagosSimulados ? (demo ? "simulados" : "desactivados") : "Stripe"}`,
);
