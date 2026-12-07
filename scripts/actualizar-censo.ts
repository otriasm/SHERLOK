// Actualiza el Censo 2020 por AGEB a 2025 con la Encuesta Intercensal 2025 (a nivel municipal).
// Uso:
//   npm run censo:actualizar -- <eic2025.csv> <censo2020_ageb.csv> <censo-XX.json> <salida.json>
// Ver docs/datos-inegi.md.

import { readFile, writeFile } from "node:fs/promises";
import type { AgebCenso } from "../src/adapters/censo-json.js";
import { actualizarAgebs, factoresMunicipales, poblacion2020PorMunicipio, poblacion2025PorMunicipio } from "../src/census/actualizar.js";

const [eic, censo, entrada, salida] = process.argv.slice(2);
if (!eic || !censo || !entrada || !salida) {
  console.error("Uso: npm run censo:actualizar -- <eic2025.csv> <censo2020_ageb.csv> <censo-XX.json> <salida.json>");
  process.exit(1);
}
const p25 = poblacion2025PorMunicipio((await readFile(eic)).toString("latin1"));
const p20 = poblacion2020PorMunicipio(await readFile(censo, "utf8"));
const factores = factoresMunicipales(p20, p25);
const original = JSON.parse(await readFile(entrada, "utf8")) as AgebCenso[];
const { agebs, sinFactor } = actualizarAgebs(original, factores);
await writeFile(salida, JSON.stringify(agebs));
const suma = (xs: AgebCenso[]) => xs.reduce((s, a) => s + a.pobtot, 0);
console.log(`Municipios con factor: ${Object.keys(factores).length}. AGEB sin factor (quedan en 2020): ${sinFactor}.`);
console.log(`Población urbana: ${suma(original).toLocaleString("es-MX")} (2020) → ${suma(agebs).toLocaleString("es-MX")} (estimada 2025).`);
