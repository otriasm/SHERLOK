import { randomBytes } from "node:crypto";
import { areaKm2, distanciaMetros, type LatLng } from "../domain/geo.js";
import { GENERADORES, GIROS, esCompetencia, tipoGenerador, type Giro, type TipoGenerador } from "../domain/giros.js";
import type { Calibracion } from "../domain/calibracion.js";
import { calcularNse } from "../domain/nse.js";
import { calcularPuntaje, saturacionRelativa } from "../domain/puntaje.js";
import type { Hechos, Negocio, Reporte } from "../domain/tipos.js";
import { FUENTES } from "../messages/catalog.js";
import type { AlmacenReportes, Analitica, Censo, Directorio, ProveedorIsocronas, Redactor } from "../ports.js";

export const RADIO_CERCANO_M = 1_000;
export const RADIO_AMPLIO_M = 2_000;
export const MINUTOS_ISOCRONA = [5, 10, 15];
/** Con esta población a 1 km o más, una respuesta del DENUE sin negocios se considera falla. */
export const POBLACION_MINIMA_PARA_EXIGIR_NEGOCIOS = 1_000;

export interface DependenciasMotor {
  directorio: Directorio;
  censo: Censo;
  isocronas: ProveedorIsocronas;
  redactor: Redactor;
  almacen: AlmacenReportes;
  analitica: Analitica;
  /** Distribuciones reales de la ciudad (npm run calibrar). Sin ella se usan escalas fijas. */
  calibracion?: Calibracion | null;
  ahora?: () => Date;
  nuevoId?: () => string;
  /** Para registrar fallas de servicios opcionales sin datos personales. */
  alAdvertir?: (mensaje: string) => void;
}

export interface SolicitudReporte {
  giro: Giro;
  ubicacion: LatLng;
  /** null si no hay geocodificador: se usa la colonia más común entre los negocios cercanos. */
  direccion: string | null;
  /** Id del DENUE del propio negocio (cuando se busca por nombre): no se cuenta como competencia. */
  excluirId?: string;
}

/** "Col. Roma Norte (zona aproximada)" a partir de los 25 negocios más cercanos del DENUE. */
export function nombreDeZona(centro: LatLng, negocios: Negocio[]): string | null {
  const cercanos = negocios
    .filter((n) => n.colonia)
    .map((n) => ({ colonia: n.colonia!, d: distanciaMetros(centro, n.ubicacion) }))
    .sort((a, b) => a.d - b.d)
    .slice(0, 25);
  if (cercanos.length === 0 || (cercanos[0]?.d ?? Infinity) > 600) return null;
  const votos = new Map<string, number>();
  for (const c of cercanos) votos.set(c.colonia, (votos.get(c.colonia) ?? 0) + 1);
  const [colonia] = [...votos.entries()].sort((a, b) => b[1] - a[1])[0]!;
  const bonita = colonia
    .toLowerCase()
    .replace(/^(col(onia)?\.?|fracc(ionamiento)?\.?|barrio|pueblo|unidad habitacional|u\.?\s?hab\.?)\s+/i, "")
    .replace(/(^|\s)\S/g, (m) => m.toUpperCase())
    .replace(/\b(i{1,3}|iv|vi{0,3}|ix|x)\b/gi, (m) => m.toUpperCase()); // "Polanco II Sección"
  return `Col. ${bonita} (zona aproximada)`;
}

export class ErrorDirectorio extends Error {}

/** Arma un reporte completo: consulta fuentes, calcula hechos y puntaje, redacta y guarda. */
export async function generarReporte(s: SolicitudReporte, d: DependenciasMotor, usuarioId: string | null = null): Promise<Reporte> {
  const inicio = Date.now();
  const hechos = await calcularHechos(s, d);
  const narrativa = await d.redactor.redactar(hechos);
  const reporte: Reporte = {
    id: (d.nuevoId ?? idCorto)(),
    creadoEn: (d.ahora?.() ?? new Date()).toISOString(),
    hechos,
    narrativa,
  };
  await d.almacen.guardar(reporte, usuarioId);
  d.analitica.evento("reporte_generado", {
    giro: s.giro.id,
    veredicto: hechos.puntaje.veredicto,
    confianza: hechos.puntaje.confianza,
    redaccion: narrativa.origen,
    con_cuenta: usuarioId !== null,
    ms: Date.now() - inicio,
  });
  return reporte;
}

export async function calcularHechos(s: SolicitudReporte, d: DependenciasMotor): Promise<Hechos> {
  const { giro, ubicacion } = s;

  // Dos consultas al DENUE en paralelo: todos los negocios a 1 km (entorno, generadores,
  // oportunidades) y la competencia a 2 km buscada por la palabra de su clase. Esa búsqueda trae
  // exactamente la misma competencia que filtrar "todos" a 2 km, pero en ~1 s en vez de hasta 20 s.
  const [todos1km, delGiro2km, censo1km, isocrona] = await Promise.all([
    d.directorio.buscar(ubicacion, RADIO_CERCANO_M, "todos").catch(() => {
      throw new ErrorDirectorio("DENUE no disponible");
    }),
    d.directorio.buscar(ubicacion, RADIO_AMPLIO_M, giro.busquedaDenue).catch(() => {
      throw new ErrorDirectorio("DENUE no disponible");
    }),
    d.censo.resumen(ubicacion, RADIO_CERCANO_M).catch((e: unknown) => {
      d.alAdvertir?.(`censo: ${String(e)}`);
      return null;
    }),
    d.isocronas.calcular(ubicacion, MINUTOS_ISOCRONA).catch((e: unknown) => {
      d.alAdvertir?.(`isocronas: ${String(e)}`);
      return null;
    }),
  ]);

  // Cero negocios a 2 km donde el Censo dice que vive gente no es creíble: el DENUE a veces
  // responde vacío por error. Mejor fallar que dar un veredicto con "0 competidores".
  if (todos1km.length === 0 && (censo1km?.poblacion ?? 0) >= POBLACION_MINIMA_PARA_EXIGIR_NEGOCIOS) {
    throw new ErrorDirectorio("DENUE respondió vacío en zona poblada");
  }

  // Competencia: sin duplicados, filtrada por clase SCIAN.
  const competidores = new Map<string, Negocio & { distanciaM: number }>();
  for (const n of [...todos1km, ...delGiro2km]) {
    if (!esCompetencia(giro, n.clase) || n.id === s.excluirId) continue;
    const distanciaM = Math.round(distanciaMetros(ubicacion, n.ubicacion));
    if (distanciaM > RADIO_AMPLIO_M) continue;
    competidores.set(n.id, { ...n, distanciaM });
  }
  const lista = [...competidores.values()].sort((a, b) => a.distanciaM - b.distanciaM);
  const en1km = lista.filter((c) => c.distanciaM <= RADIO_CERCANO_M).length;
  const en1a2km = lista.length - en1km;
  const densidad1km = redondear(en1km / areaKm2(RADIO_CERCANO_M), 2);
  const densidadAnillo = redondear(en1a2km / areaKm2(RADIO_AMPLIO_M, RADIO_CERCANO_M), 2);
  const sat = saturacionRelativa(densidad1km, densidadAnillo);

  // Entorno a 1 km
  const dentro1km = todos1km.filter((n) => Math.round(distanciaMetros(ubicacion, n.ubicacion)) <= RADIO_CERCANO_M); // mismo redondeo que la competencia
  const porClase = new Map<string, number>();
  for (const n of dentro1km) porClase.set(n.clase, (porClase.get(n.clase) ?? 0) + 1);
  const principalesClases = [...porClase.entries()]
    .filter(([clase]) => clase)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([clase, cantidad]) => ({ clase, cantidad }));

  // Generadores de flujo
  const porTipo = new Map<TipoGenerador, Negocio[]>();
  for (const n of dentro1km) {
    const tipo = tipoGenerador(n.clase);
    if (!tipo) continue;
    porTipo.set(tipo, [...(porTipo.get(tipo) ?? []), n]);
  }
  const generadoresLista = [...porTipo.entries()]
    .map(([tipo, ns]) => ({
      tipo,
      nombre: GENERADORES[tipo].nombre,
      cantidad: ns.length,
      ejemplos: ns.slice(0, 3).map((n) => n.nombre),
    }))
    .sort((a, b) => b.cantidad - a.cantidad);
  const relevantes = generadoresLista
    .filter((g) => giro.generadores.includes(g.tipo))
    .reduce((s, g) => s + g.cantidad, 0);

  // Población y nivel socioeconómico
  const nse = censo1km
    ? calcularNse({
        escolaridadPromedio: censo1km.escolaridadPromedio,
        conAuto: censo1km.conAuto,
        conInternet: censo1km.conInternet,
        conComputadora: censo1km.conComputadora,
      })
    : null;

  // Otros giros con menos competencia por habitante en la zona
  const oportunidades = GIROS.filter((g) => g.id !== giro.id)
    .map((g) => {
      const negocios1km = dentro1km.filter((n) => esCompetencia(g, n.clase)).length;
      return {
        giroId: g.id,
        nombre: g.nombre,
        negocios1km,
        habitantesPorNegocio: censo1km ? Math.round(censo1km.poblacion / (negocios1km + 1)) : null,
      };
    })
    .sort((a, b) => (b.habitantesPorNegocio ?? -b.negocios1km) - (a.habitantesPorNegocio ?? -a.negocios1km))
    .slice(0, 5);

  const puntaje = calcularPuntaje({
    competencia1km: en1km,
    densidad1km,
    densidadAnillo,
    poblacion1km: censo1km?.poblacion ?? null,
    generadoresRelevantes: giro.generadores.length > 0 ? relevantes : null,
    nse: nse?.indice ?? null,
    nseObjetivo: giro.nseObjetivo,
    agebsConDato: censo1km?.agebs ?? 0,
    ...(d.calibracion?.giros[giro.id]
      ? {
          calibracion: {
            region: d.calibracion.region,
            habitantesPorCompetidor: d.calibracion.giros[giro.id]!.habitantesPorCompetidor,
            generadoresRelevantes: d.calibracion.giros[giro.id]!.generadoresRelevantes,
            poblacion1km: d.calibracion.poblacion1km,
          },
        }
      : {}),
  });

  const fuentes = [FUENTES.denue];
  if (censo1km) fuentes.push(FUENTES.censo, FUENTES.nse);
  if (isocrona) fuentes.push(FUENTES.ors);
  fuentes.push(FUENTES.osm);

  return {
    giro: { id: giro.id, nombre: giro.nombre, perfilCliente: giro.perfilCliente },
    ubicacion,
    direccion: s.direccion ?? nombreDeZona(ubicacion, todos1km) ?? `${ubicacion.lat.toFixed(5)}, ${ubicacion.lng.toFixed(5)}`,
    radiosM: [RADIO_CERCANO_M, RADIO_AMPLIO_M],
    competencia: {
      en1km,
      en1a2km,
      densidad1km,
      densidadAnillo,
      saturacionRelativa: sat === null ? null : redondear(sat, 2),
      // +1 = contando el negocio que se quiere abrir (misma fórmula que la calibración).
      habitantesPorCompetidor: censo1km ? Math.round(censo1km.poblacion / (en1km + 1)) : null,
      cercanos: lista.slice(0, 40).map((c) => ({
        nombre: c.nombre,
        distanciaM: c.distanciaM,
        estrato: c.estrato,
        ubicacion: c.ubicacion,
      })),
    },
    generadores: { relevantes, porTipo: generadoresLista },
    poblacion: censo1km,
    nse,
    entorno: { negocios1km: dentro1km.length, principalesClases },
    oportunidades,
    isocrona,
    puntaje,
    fuentes,
  };
}

const redondear = (n: number, decimales: number): number => {
  const f = 10 ** decimales;
  return Math.round(n * f) / f;
};

/** Id corto y no adivinable para enlaces compartibles. */
export function idCorto(): string {
  return randomBytes(9).toString("base64url");
}
