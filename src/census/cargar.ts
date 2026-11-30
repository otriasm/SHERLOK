import type { AgebCenso } from "../adapters/censo-json.js";

/**
 * Convierte dos archivos públicos del INEGI en la lista de AGEB que usa Sherlok:
 *  1. "Principales resultados por AGEB y manzana urbana", Censo 2020 (CSV por entidad).
 *     Se usan solo los renglones de total por AGEB (MZA = 000).
 *  2. AGEB urbanas del Marco Geoestadístico, convertidas a GeoJSON en EPSG:4326 (propiedad CVEGEO).
 */

/** CSV sencillo con comillas dobles (formato de los archivos del INEGI). */
export function parsearCsv(texto: string): string[][] {
  const filas: string[][] = [];
  let fila: string[] = [];
  let campo = "";
  let enComillas = false;
  for (let i = 0; i < texto.length; i++) {
    const ch = texto[i];
    if (enComillas) {
      if (ch === '"') {
        if (texto[i + 1] === '"') {
          campo += '"';
          i++;
        } else enComillas = false;
      } else campo += ch;
    } else if (ch === '"') enComillas = true;
    else if (ch === ",") {
      fila.push(campo);
      campo = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && texto[i + 1] === "\n") i++;
      fila.push(campo);
      if (fila.some((c) => c !== "")) filas.push(fila);
      fila = [];
      campo = "";
    } else campo += ch;
  }
  if (campo !== "" || fila.length > 0) {
    fila.push(campo);
    filas.push(fila);
  }
  return filas;
}

/** "*" y "N/D" son valores reservados por confidencialidad o no disponibles. */
function numero(valor: string | undefined): number | null {
  if (valor === undefined) return null;
  const v = valor.trim();
  if (v === "" || v === "*" || v.toUpperCase() === "N/D") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export interface FilaAgeb {
  cvegeo: string;
  pobtot: number;
  p12ymas: number;
  pocupada: number;
  tvivhab: number;
  graproes: number | null;
  vphAutom: number | null;
  vphInter: number | null;
  vphPc: number | null;
}

export function filasAgebDesdeCsv(texto: string): FilaAgeb[] {
  const [encabezado, ...filas] = parsearCsv(texto.replace(/^﻿/, ""));
  if (!encabezado) return [];
  const idx = (nombre: string): number => {
    const i = encabezado.findIndex((c) => c.trim().toUpperCase() === nombre);
    if (i < 0) throw new Error(`Falta la columna ${nombre} en el CSV del Censo`);
    return i;
  };
  const c = {
    ent: idx("ENTIDAD"),
    mun: idx("MUN"),
    loc: idx("LOC"),
    ageb: idx("AGEB"),
    mza: idx("MZA"),
    pobtot: idx("POBTOT"),
    p12: idx("P_12YMAS"),
    pocupada: idx("POCUPADA"),
    tvivhab: idx("TVIVHAB"),
    graproes: idx("GRAPROES"),
    autom: idx("VPH_AUTOM"),
    inter: idx("VPH_INTER"),
    pc: idx("VPH_PC"),
  };

  const salida: FilaAgeb[] = [];
  for (const f of filas) {
    const mza = (f[c.mza] ?? "").trim();
    const ageb = (f[c.ageb] ?? "").trim();
    if (Number(mza) !== 0 || ageb === "" || /^0+$/.test(ageb)) continue; // solo totales por AGEB
    const cvegeo =
      (f[c.ent] ?? "").trim().padStart(2, "0") +
      (f[c.mun] ?? "").trim().padStart(3, "0") +
      (f[c.loc] ?? "").trim().padStart(4, "0") +
      ageb.padStart(4, "0");
    salida.push({
      cvegeo,
      pobtot: numero(f[c.pobtot]) ?? 0,
      p12ymas: numero(f[c.p12]) ?? 0,
      pocupada: numero(f[c.pocupada]) ?? 0,
      tvivhab: numero(f[c.tvivhab]) ?? 0,
      graproes: numero(f[c.graproes]),
      vphAutom: numero(f[c.autom]),
      vphInter: numero(f[c.inter]),
      vphPc: numero(f[c.pc]),
    });
  }
  return salida;
}

type Anillo = number[][];
interface GeoJsonAgeb {
  features: {
    properties: Record<string, unknown>;
    geometry: { type: "Polygon"; coordinates: Anillo[] } | { type: "MultiPolygon"; coordinates: Anillo[][] } | null;
  }[];
}

/** Centroide por área del anillo exterior (o del polígono más grande en un MultiPolygon). */
export function centroide(geometria: GeoJsonAgeb["features"][number]["geometry"]): { lat: number; lng: number } | null {
  if (!geometria) return null;
  const anillos: Anillo[] =
    geometria.type === "Polygon"
      ? [geometria.coordinates[0] ?? []]
      : geometria.coordinates.map((p) => p[0] ?? []);
  let mejor: { area: number; x: number; y: number } | null = null;
  for (const anillo of anillos) {
    let a = 0;
    let cx = 0;
    let cy = 0;
    for (let i = 0; i < anillo.length - 1; i++) {
      const [x0 = 0, y0 = 0] = anillo[i] ?? [];
      const [x1 = 0, y1 = 0] = anillo[i + 1] ?? [];
      const k = x0 * y1 - x1 * y0;
      a += k;
      cx += (x0 + x1) * k;
      cy += (y0 + y1) * k;
    }
    if (a === 0) continue;
    const area = Math.abs(a / 2);
    if (!mejor || area > mejor.area) mejor = { area, x: cx / (3 * a), y: cy / (3 * a) };
  }
  return mejor ? { lat: mejor.y, lng: mejor.x } : null;
}

export function unirConCentroides(filas: FilaAgeb[], geojson: GeoJsonAgeb): { agebs: AgebCenso[]; sinGeometria: number } {
  const centroides = new Map<string, { lat: number; lng: number }>();
  for (const f of geojson.features) {
    const clave = String(f.properties.CVEGEO ?? f.properties.cvegeo ?? "");
    const c = centroide(f.geometry);
    if (clave && c) centroides.set(clave, c);
  }
  const agebs: AgebCenso[] = [];
  let sinGeometria = 0;
  for (const fila of filas) {
    const c = centroides.get(fila.cvegeo);
    if (!c) {
      sinGeometria++;
      continue;
    }
    agebs.push({ ...fila, lat: Math.round(c.lat * 1e6) / 1e6, lng: Math.round(c.lng * 1e6) / 1e6 });
  }
  return { agebs, sinGeometria };
}
