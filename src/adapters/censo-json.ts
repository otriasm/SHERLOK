import { readFile } from "node:fs/promises";
import { distanciaMetros, type LatLng } from "../domain/geo.js";
import type { CensoZona } from "../domain/tipos.js";
import type { Censo } from "../ports.js";

/**
 * Una AGEB urbana del Censo 2020 con su centroide. Lo genera `npm run censo:cargar`
 * a partir de los archivos públicos del INEGI (ver docs/datos-inegi.md).
 */
export interface AgebCenso {
  cvegeo: string;
  lat: number;
  lng: number;
  pobtot: number;
  /** Población de 12 años y más (P_12YMAS). */
  p12ymas: number;
  pocupada: number;
  tvivhab: number;
  /** Grado promedio de escolaridad (GRAPROES); null si el INEGI lo reservó. */
  graproes: number | null;
  vphAutom: number | null;
  vphInter: number | null;
  vphPc: number | null;
}

/**
 * Censo en memoria. Para una ciudad piloto (CDMX ≈ 2,400 AGEB) cabe de sobra en memoria
 * y responde en milisegundos. Para todo el país, usar la tabla PostGIS de db/migrations.
 */
export class CensoEnMemoria implements Censo {
  constructor(private readonly agebs: AgebCenso[]) {}

  static async desdeArchivos(rutas: string[]): Promise<CensoEnMemoria> {
    const todas: AgebCenso[] = [];
    for (const ruta of rutas) {
      const contenido = JSON.parse(await readFile(ruta, "utf8")) as AgebCenso[];
      todas.push(...contenido);
    }
    return new CensoEnMemoria(todas);
  }

  get total(): number {
    return this.agebs.length;
  }

  async resumen(centro: LatLng, radioM: number): Promise<CensoZona | null> {
    const dentro = this.agebs.filter((a) => distanciaMetros(centro, { lat: a.lat, lng: a.lng }) <= radioM);
    return resumirAgebs(dentro);
  }
}

export function resumirAgebs(agebs: AgebCenso[]): CensoZona | null {
  if (agebs.length === 0) return null;
  let poblacion = 0;
  let viviendas = 0;
  let ocupada = 0;
  let p12 = 0;
  let escPonderada = 0;
  let pobConEsc = 0;
  const fraccion = { auto: [0, 0], inter: [0, 0], pc: [0, 0] };

  for (const a of agebs) {
    poblacion += a.pobtot;
    viviendas += a.tvivhab;
    ocupada += a.pocupada;
    p12 += a.p12ymas;
    if (a.graproes !== null) {
      escPonderada += a.graproes * a.pobtot;
      pobConEsc += a.pobtot;
    }
    if (a.vphAutom !== null) sumar(fraccion.auto, a.vphAutom, a.tvivhab);
    if (a.vphInter !== null) sumar(fraccion.inter, a.vphInter, a.tvivhab);
    if (a.vphPc !== null) sumar(fraccion.pc, a.vphPc, a.tvivhab);
  }

  const div = ([n, d]: number[]): number | null =>
    d !== undefined && n !== undefined && d > 0 ? Math.round((n / d) * 1000) / 1000 : null;
  return {
    agebs: agebs.length,
    poblacion,
    viviendasHabitadas: viviendas,
    poblacionOcupada: ocupada,
    poblacion12ymas: p12,
    escolaridadPromedio: pobConEsc > 0 ? Math.round((escPonderada / pobConEsc) * 10) / 10 : null,
    conAuto: div(fraccion.auto),
    conInternet: div(fraccion.inter),
    conComputadora: div(fraccion.pc),
  };
}

function sumar(acum: number[], numerador: number, denominador: number): void {
  acum[0] = (acum[0] ?? 0) + numerador;
  acum[1] = (acum[1] ?? 0) + denominador;
}

/** Censo vacío: para arrancar sin datos cargados (el reporte lo indica y baja la confianza). */
export class CensoVacio implements Censo {
  async resumen(): Promise<CensoZona | null> {
    return null;
  }
}
