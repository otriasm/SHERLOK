import { parsearCsv } from "./cargar.js";
import type { AgebCenso } from "../adapters/censo-json.js";

/**
 * Actualiza el Censo 2020 por AGEB a 2025 con la Encuesta Intercensal (EIC) 2025 del INEGI.
 *
 * La EIC 2025 solo llega hasta municipio y localidades de 50 mil habitantes o más: no hay datos por
 * AGEB. Por eso a cada AGEB se le aplica el crecimiento de su MUNICIPIO (población 2025 ÷ población
 * 2020). Es una estimación: supone que todas las colonias del municipio crecieron igual, y no
 * detecta una colonia nueva ni una que se vació. Los promedios (escolaridad) no se tocan.
 */
export type FactoresMunicipales = Record<string, number>;

/** Población por municipio (clave de 5 dígitos: entidad + municipio) en la EIC 2025. */
export function poblacion2025PorMunicipio(csvEic: string): Record<string, number> {
  const [encabezado, ...filas] = parsearCsv(csvEic.replace(/^﻿/, ""));
  if (!encabezado) return {};
  const col = (n: string): number => {
    const i = encabezado.findIndex((c) => c.trim().toUpperCase() === n);
    if (i < 0) throw new Error(`Falta la columna ${n} en el CSV de la EIC 2025`);
    return i;
  };
  const [cve, loc, est, pob] = [col("CVEGEO"), col("NOM_LOC"), col("ESTIMADOR"), col("POBTOT")];
  const salida: Record<string, number> = {};
  for (const f of filas) {
    if ((f[est] ?? "").trim() !== "Valor" || (f[loc] ?? "").trim() !== "Total del municipio") continue;
    const n = Number(f[pob]);
    if (Number.isFinite(n) && n > 0) salida[(f[cve] ?? "").trim().padStart(9, "0").slice(0, 5)] = n;
  }
  return salida;
}

/** Población por municipio en el Censo 2020 (renglón «Total del municipio» del CSV por AGEB). */
export function poblacion2020PorMunicipio(csvCenso: string): Record<string, number> {
  const [encabezado, ...filas] = parsearCsv(csvCenso.replace(/^﻿/, ""));
  if (!encabezado) return {};
  const col = (n: string): number => {
    const i = encabezado.findIndex((c) => c.trim().toUpperCase() === n);
    if (i < 0) throw new Error(`Falta la columna ${n} en el CSV del Censo 2020`);
    return i;
  };
  const [ent, mun, loc, pob] = [col("ENTIDAD"), col("MUN"), col("NOM_LOC"), col("POBTOT")];
  const salida: Record<string, number> = {};
  for (const f of filas) {
    if (!(f[loc] ?? "").trim().toLowerCase().startsWith("total del municipio")) continue;
    const n = Number(f[pob]);
    if (Number.isFinite(n) && n > 0) salida[(f[ent] ?? "").trim().padStart(2, "0") + (f[mun] ?? "").trim().padStart(3, "0")] = n;
  }
  return salida;
}

/** Factor 2025 ÷ 2020 por municipio. Un factor fuera de 0.7 a 1.6 se descarta por sospechoso. */
export function factoresMunicipales(p2020: Record<string, number>, p2025: Record<string, number>): FactoresMunicipales {
  const f: FactoresMunicipales = {};
  for (const [k, a] of Object.entries(p2020)) {
    const b = p2025[k];
    if (b === undefined) continue;
    const factor = b / a;
    if (factor >= 0.7 && factor <= 1.6) f[k] = Math.round(factor * 10_000) / 10_000;
  }
  return f;
}

/** Escala los conteos de cada AGEB con el factor de su municipio. Sin factor, queda como en 2020. */
export function actualizarAgebs(agebs: AgebCenso[], factores: FactoresMunicipales): { agebs: AgebCenso[]; sinFactor: number } {
  let sinFactor = 0;
  const redondeo = (n: number): number => Math.round(n);
  const esc = (n: number | null, f: number): number | null => (n === null ? null : redondeo(n * f));
  const salida = agebs.map((a) => {
    const f = factores[a.cvegeo.slice(0, 5)];
    if (f === undefined) {
      sinFactor++;
      return a;
    }
    return {
      ...a,
      pobtot: redondeo(a.pobtot * f),
      p12ymas: redondeo(a.p12ymas * f),
      pocupada: redondeo(a.pocupada * f),
      tvivhab: redondeo(a.tvivhab * f),
      vphAutom: esc(a.vphAutom, f),
      vphInter: esc(a.vphInter, f),
      vphPc: esc(a.vphPc, f),
    };
  });
  return { agebs: salida, sinFactor };
}
