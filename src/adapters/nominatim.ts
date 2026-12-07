import { estaEnMexico, type LatLng } from "../domain/geo.js";
import type { Geocodificador, ResultadoGeocodificacion } from "../ports.js";
import { expandirEnlaceCorto } from "./google-geocoding.js";

/**
 * Búsqueda de lugares por nombre con Nominatim (OpenStreetMap), gratis y sin llave.
 * Encuentra parques, plazas, mercados, colonias, calles, estaciones y muchos negocios.
 *
 * Política de uso de Nominatim: máximo 1 consulta por segundo, identificarse con un User-Agent
 * propio y no usarlo para volúmenes grandes. Va bien para un buscador privado; para un producto
 * con muchos usuarios conviene una llave de Google Maps o un Nominatim propio.
 */
export interface Lugar {
  nombre: string;
  detalle: string;
  ubicacion: LatLng;
}

interface ResultadoNominatim {
  lat: string;
  lon: string;
  name?: string;
  display_name?: string;
  address?: Record<string, string>;
}

export interface OpcionesNominatim {
  fetch?: typeof fetch;
  base?: string;
  userAgent?: string;
  /**
   * Zona preferida (oeste, norte, este, sur). Los resultados dentro salen primero, pero no se
   * excluye el resto del país. Por defecto: Ciudad de México y su zona metropolitana.
   */
  zonaPreferida?: [number, number, number, number] | null;
}

/** Política de Nominatim: como máximo 1 consulta por segundo. Se respeta entre consultas de esta instancia. */
const PAUSA_MS = 1_100;
let ultimaConsulta = 0;
async function turno(): Promise<void> {
  const espera = ultimaConsulta + PAUSA_MS - Date.now();
  ultimaConsulta = Math.max(Date.now(), ultimaConsulta + PAUSA_MS);
  if (espera > 0) await new Promise((r) => setTimeout(r, espera));
}

export const ZONA_METROPOLITANA_CDMX: [number, number, number, number] = [-99.45, 19.75, -98.85, 19.05];

export class NominatimGeocodificador implements Geocodificador {
  private readonly fetchFn: typeof fetch;
  private readonly base: string;
  private readonly userAgent: string;
  private readonly zona: [number, number, number, number] | null;
  private readonly sinPausa: boolean;

  constructor(o: OpcionesNominatim = {}) {
    this.zona = o.zonaPreferida === undefined ? ZONA_METROPOLITANA_CDMX : o.zonaPreferida;
    this.sinPausa = Boolean(o.fetch); // con un fetch de prueba no hace falta esperar
    this.fetchFn = o.fetch ?? fetch;
    this.base = o.base ?? "https://nominatim.openstreetmap.org";
    this.userAgent = o.userAgent ?? "sherlok-trias-lab/1.0 (buscador de ubicaciones)";
  }

  /** Hasta `limite` lugares de México que coinciden con el texto. */
  async buscarLugares(texto: string, limite = 6): Promise<Lugar[]> {
    const q = texto.trim().slice(0, 200);
    if (q.length < 3) return [];
    const params = new URLSearchParams({
      q,
      format: "jsonv2",
      addressdetails: "1",
      countrycodes: "mx",
      "accept-language": "es",
      limit: String(Math.min(Math.max(limite, 1), 10)),
      ...(this.zona ? { viewbox: this.zona.join(","), bounded: "0" } : {}),
    });
    if (!this.sinPausa) await turno();
    const resp = await this.fetchFn(`${this.base}/search?${params}`, {
      headers: { "User-Agent": this.userAgent, Accept: "application/json" },
      signal: AbortSignal.timeout(10_000),
    });
    if (!resp.ok) throw new Error(`Nominatim respondió ${resp.status}`);
    return parsearLugares((await resp.json()) as unknown);
  }

  async geocodificar(direccion: string): Promise<ResultadoGeocodificacion | null> {
    const [primero] = await this.buscarLugares(direccion, 1);
    if (!primero) return null;
    return { ubicacion: primero.ubicacion, direccion: etiquetaDe(primero) };
  }

  /** Sin geocodificación inversa: el motor nombra la zona con las colonias del DENUE. */
  async direccionDe(): Promise<string | null> {
    return null;
  }

  async expandirEnlace(url: string): Promise<string | null> {
    return expandirEnlaceCorto(url, this.fetchFn);
  }
}

export function etiquetaDe(l: Lugar): string {
  return l.detalle ? `${l.nombre}, ${l.detalle}` : l.nombre;
}

export function parsearLugares(datos: unknown): Lugar[] {
  if (!Array.isArray(datos)) return [];
  const vistos = new Set<string>();
  const lugares: Lugar[] = [];
  for (const r of datos as ResultadoNominatim[]) {
    const lat = Number(r.lat);
    const lng = Number(r.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    const ubicacion = { lat, lng };
    if (!estaEnMexico(ubicacion)) continue;
    const a = r.address ?? {};
    const nombre = (r.name?.trim() || r.display_name?.split(",")[0]?.trim() || "Lugar sin nombre").slice(0, 120);
    const partes = [
      a.neighbourhood ?? a.suburb ?? a.quarter,
      a.city_district ?? a.borough ?? a.municipality ?? a.city ?? a.town ?? a.village,
      a.state,
    ]
      .filter((x): x is string => Boolean(x))
      .filter((x) => x !== nombre);
    const detalle = [...new Set(partes)].join(", ").slice(0, 160);
    const clave = `${nombre}|${detalle}`;
    if (vistos.has(clave)) continue;
    vistos.add(clave);
    lugares.push({ nombre, detalle, ubicacion });
  }
  return lugares;
}
