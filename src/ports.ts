// Puertos: lo único que el motor de reportes conoce del exterior.
// Cada puerto tiene un adaptador real en src/adapters/ y un doble de prueba en test/fakes.ts.

import type { LatLng } from "./domain/geo.js";
import type { CensoZona, Hechos, Isocrona, Narrativa, Negocio, Reporte } from "./domain/tipos.js";

export interface ResultadoGeocodificacion {
  ubicacion: LatLng;
  direccion: string;
}

export interface Geocodificador {
  /** Dirección escrita → coordenadas. null si no se encontró en México. */
  geocodificar(direccion: string): Promise<ResultadoGeocodificacion | null>;
  /** Coordenadas → dirección legible (para enlaces de Maps y pines). */
  direccionDe(ubicacion: LatLng): Promise<string | null>;
  /** Sigue la redirección de un enlace corto de Maps y devuelve el enlace largo. */
  expandirEnlace(url: string): Promise<string | null>;
}

/** Directorio de negocios (DENUE del INEGI). */
export interface Directorio {
  /**
   * Negocios dentro de `radioM` (máximo 5,000 m en el DENUE).
   * `condicion` = palabra a buscar en nombre o actividad, o "todos".
   */
  buscar(centro: LatLng, radioM: number, condicion: string): Promise<Negocio[]>;
}

/** Datos del Censo 2020 por AGEB. */
export interface Censo {
  /** Suma de las AGEB cuyo centroide cae dentro del radio. null si no hay datos para la zona. */
  resumen(centro: LatLng, radioM: number): Promise<CensoZona | null>;
}

export interface ProveedorIsocronas {
  /** Área alcanzable a pie en los minutos indicados. null si el servicio no está configurado. */
  calcular(centro: LatLng, minutos: number[]): Promise<Isocrona | null>;
}

/** Redacta la parte en lenguaje natural del reporte, sin agregar cifras. */
export interface Redactor {
  redactar(hechos: Hechos): Promise<Narrativa>;
}

export interface AlmacenReportes {
  guardar(reporte: Reporte): Promise<void>;
  obtener(id: string): Promise<Reporte | null>;
}

/** Genera el PDF de una URL del propio servidor. */
export interface GeneradorPdf {
  pdfDe(url: string): Promise<Buffer>;
}

/** Analítica sin datos personales: solo nombre del evento y propiedades agregadas. */
export interface Analitica {
  evento(nombre: string, propiedades?: Record<string, string | number | boolean>): void;
}
