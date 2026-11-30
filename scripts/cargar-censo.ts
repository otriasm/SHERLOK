// Uso:
//   npm run censo:cargar -- <resultados_ageb.csv> <agebs.geojson> <salida.json>
// Ejemplo (CDMX):
//   npm run censo:cargar -- data/raw/RESAGEBURB_09CSV20.csv data/raw/09a.geojson data/censo-09.json
// Ver docs/datos-inegi.md para descargar y convertir los archivos.

import { readFile, writeFile } from "node:fs/promises";
import { filasAgebDesdeCsv, unirConCentroides } from "../src/census/cargar.js";

const [csv, geojson, salida] = process.argv.slice(2);
if (!csv || !geojson || !salida) {
  console.error("Uso: npm run censo:cargar -- <resultados_ageb.csv> <agebs.geojson> <salida.json>");
  process.exit(1);
}

const filas = filasAgebDesdeCsv(await readFile(csv, "utf8"));
const { agebs, sinGeometria } = unirConCentroides(filas, JSON.parse(await readFile(geojson, "utf8")));
await writeFile(salida, JSON.stringify(agebs));
console.log(`AGEB en el CSV: ${filas.length}. Con centroide: ${agebs.length}. Sin geometría: ${sinGeometria}.`);
console.log(`Escrito ${salida}. Agrégalo a CENSO_ARCHIVOS en tu .env.`);
