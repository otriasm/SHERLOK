import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { RedactorClaude } from "./adapters/claude-redactor.js";
import { CensoEnMemoria, CensoVacio } from "./adapters/censo-json.js";
import { CensoDemo, DirectorioDemo } from "./adapters/demo.js";
import { DenueDirectorio } from "./adapters/denue.js";
import { GoogleGeocodificador, SinGeocodificador } from "./adapters/google-geocoding.js";
import { AlmacenEnMemoria, AnaliticaConsola } from "./adapters/memoria.js";
import { OrsIsocronas, SinIsocronas } from "./adapters/openrouteservice.js";
import { PdfPlaywright } from "./adapters/pdf-playwright.js";
import { leerConfig } from "./config.js";
import { crearServidor } from "./http/servidor.js";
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
  directorio = new DenueDirectorio({ token: config.DENUE_TOKEN ?? "" });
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

const app = crearServidor({
  motor: {
    directorio,
    censo,
    isocronas: config.ORS_API_KEY ? new OrsIsocronas(config.ORS_API_KEY) : new SinIsocronas(),
    redactor,
    almacen: new AlmacenEnMemoria(),
    analitica,
    alAdvertir: (m) => analitica.evento("fuente_opcional_fallo", { detalle: m.slice(0, 120) }),
  },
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
  `Sherlok escuchando en ${config.PUBLIC_URL}${demo ? " (modo demostración)" : ""} · redacción: ${config.ANTHROPIC_API_KEY ? config.SHERLOK_MODELO : "plantilla"}`,
);
