import type { LatLng } from "./geo.js";
import type { ResultadoNse } from "./nse.js";
import type { TipoGenerador } from "./giros.js";

/** Un negocio del DENUE, ya normalizado. */
export interface Negocio {
  id: string;
  nombre: string;
  clase: string;
  /** Rango de personal ocupado, p. ej. "0 a 5 personas". */
  estrato: string;
  ubicacion: LatLng;
  colonia?: string;
}

/** Suma de variables del Censo 2020 para las AGEB dentro de un radio. */
export interface CensoZona {
  agebs: number;
  poblacion: number;
  viviendasHabitadas: number;
  poblacionOcupada: number;
  poblacion12ymas: number;
  /** Promedio de escolaridad ponderado por población. */
  escolaridadPromedio: number | null;
  conAuto: number | null;
  conInternet: number | null;
  conComputadora: number | null;
}

/** Polígonos de alcance a pie (GeoJSON FeatureCollection) por minutos. */
export interface Isocrona {
  modo: "a_pie" | "auto";
  minutos: number[];
  geojson: unknown;
}

export type Veredicto = "avanzar" | "negociar" | "buscar_otra_zona";
export type Confianza = "alta" | "media" | "baja";

export interface ComponentePuntaje {
  clave: "competencia" | "mercado" | "generadores" | "afinidad_nse";
  nombre: string;
  peso: number;
  valor: number;
  explicacion: string;
}

export interface Puntaje {
  total: number;
  veredicto: Veredicto;
  confianza: Confianza;
  componentes: ComponentePuntaje[];
  avisos: string[];
}

export interface CompetidorCercano {
  nombre: string;
  distanciaM: number;
  estrato: string;
  ubicacion: LatLng;
}

export interface Hechos {
  giro: { id: string; nombre: string; perfilCliente: string };
  ubicacion: LatLng;
  direccion: string;
  radiosM: [number, number];
  competencia: {
    en1km: number;
    en1a2km: number;
    densidad1km: number;
    densidadAnillo: number;
    saturacionRelativa: number | null;
    habitantesPorCompetidor: number | null;
    cercanos: CompetidorCercano[];
  };
  generadores: {
    relevantes: number;
    porTipo: { tipo: TipoGenerador; nombre: string; cantidad: number; ejemplos: string[] }[];
  };
  poblacion: CensoZona | null;
  nse: ResultadoNse | null;
  entorno: {
    negocios1km: number;
    principalesClases: { clase: string; cantidad: number }[];
  };
  oportunidades: { giroId: string; nombre: string; negocios1km: number; habitantesPorNegocio: number | null }[];
  isocrona: Isocrona | null;
  puntaje: Puntaje;
  fuentes: string[];
}

/** Texto explicativo del reporte. Lo redacta la IA o la plantilla, siempre sobre `Hechos`. */
export interface Narrativa {
  resumen: string;
  senalesAFavor: string[];
  riesgos: string[];
  recomendacion: string;
  siguientesPasos: string[];
  /** "ia" si la redactó el modelo y pasó la verificación de cifras; "plantilla" si no. */
  origen: "ia" | "plantilla";
}

export interface Reporte {
  id: string;
  creadoEn: string;
  hechos: Hechos;
  narrativa: Narrativa;
}
