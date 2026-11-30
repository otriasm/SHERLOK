// Genera la calibración empírica de una ciudad con datos reales.
//
// Uso:
//   NODE_USE_ENV_PROXY=1 npm run calibrar -- data/censo-09.json src/data/calibracion-cdmx.json "Ciudad de México" 120
//
// Toma una muestra de AGEB pobladas (al azar, reproducible), consulta el DENUE a 1 km de cada una
// y guarda cuantiles por giro: habitantes por competidor y generadores relevantes, más la población.
// El archivo de salida solo tiene agregados: nada de nombres ni coordenadas de negocios.

import { readFile, writeFile } from "node:fs/promises";
import { CensoEnMemoria, type AgebCenso } from "../src/adapters/censo-json.js";
import { DenueDirectorio } from "../src/adapters/denue.js";
import { cuantiles, type Calibracion } from "../src/domain/calibracion.js";
import { distanciaMetros } from "../src/domain/geo.js";
import { GIROS, esCompetencia, tipoGenerador } from "../src/domain/giros.js";

const [archivoCenso, salida, region = "Ciudad de México", nTexto = "120"] = process.argv.slice(2);
const token = process.env.DENUE_TOKEN;
if (!archivoCenso || !salida || !token) {
  console.error("Uso: DENUE_TOKEN=… npm run calibrar -- <censo.json> <salida.json> [región] [muestras]");
  process.exit(1);
}

const agebs = JSON.parse(await readFile(archivoCenso, "utf8")) as AgebCenso[];
const censo = new CensoEnMemoria(agebs);
const denue = new DenueDirectorio({ token, timeoutMs: 90_000 });

// Muestra reproducible de AGEB con al menos 500 habitantes.
let semilla = 20261130;
const azar = () => ((semilla = (semilla * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const candidatas = agebs.filter((a) => a.pobtot >= 500);
const muestra: AgebCenso[] = [];
const usadas = new Set<number>();
const n = Math.min(Number(nTexto), candidatas.length);
while (muestra.length < n) {
  const i = Math.floor(azar() * candidatas.length);
  if (usadas.has(i)) continue;
  usadas.add(i);
  muestra.push(candidatas[i]!);
}

const poblaciones: number[] = [];
const porGiro = new Map<string, { hpc: number[]; gen: number[] }>(GIROS.map((g) => [g.id, { hpc: [], gen: [] }]));

let hechas = 0;
async function procesar(a: AgebCenso): Promise<void> {
  const centro = { lat: a.lat, lng: a.lng };
  const [negocios, zona] = await Promise.all([denue.buscar(centro, 1_000, "todos"), censo.resumen(centro, 1_000)]);
  const pob = zona?.poblacion ?? 0;
  if (negocios.length === 0 || pob === 0) return; // zona sin datos: no aporta
  const dentro = negocios.filter((x) => Math.round(distanciaMetros(centro, x.ubicacion)) <= 1_000);
  poblaciones.push(pob);
  const generadores = new Map<string, number>();
  for (const x of dentro) {
    const t = tipoGenerador(x.clase);
    if (t) generadores.set(t, (generadores.get(t) ?? 0) + 1);
  }
  for (const g of GIROS) {
    const competidores = dentro.filter((x) => esCompetencia(g, x.clase)).length;
    const d = porGiro.get(g.id)!;
    // +1: un competidor hipotético (el propio negocio) evita dividir entre cero.
    d.hpc.push(Math.round(pob / (competidores + 1)));
    d.gen.push(g.generadores.reduce((s, t) => s + (generadores.get(t) ?? 0), 0));
  }
  hechas++;
  if (hechas % 10 === 0) console.log(`  ${hechas}/${muestra.length} zonas`);
}

// 3 consultas a la vez para no saturar la API del INEGI.
const cola = [...muestra];
await Promise.all(
  Array.from({ length: 3 }, async () => {
    for (let a = cola.shift(); a; a = cola.shift()) {
      try {
        await procesar(a);
      } catch (e) {
        console.warn(`  zona omitida: ${(e as Error).message}`);
      }
    }
  }),
);

const calibracion: Calibracion = {
  region,
  generadaEn: new Date().toISOString().slice(0, 10),
  muestras: poblaciones.length,
  poblacion1km: cuantiles(poblaciones),
  giros: Object.fromEntries(
    [...porGiro].map(([id, d]) => [id, { habitantesPorCompetidor: cuantiles(d.hpc), generadoresRelevantes: cuantiles(d.gen) }]),
  ),
};
await writeFile(salida, `${JSON.stringify(calibracion, null, 1)}\n`);
console.log(`Listo: ${calibracion.muestras} zonas con datos → ${salida}`);
