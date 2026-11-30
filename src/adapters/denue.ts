import type { LatLng } from "../domain/geo.js";
import type { Negocio } from "../domain/tipos.js";
import type { Directorio } from "../ports.js";

/**
 * API del DENUE (INEGI). Documentación: https://www.inegi.org.mx/servicios/api_denue.html
 * Método Buscar: /consulta/Buscar/{condicion}/{lat},{lng}/{metros}/{token}
 * El token es gratuito y se solicita en el portal del INEGI.
 */
export const DENUE_BASE = "https://www.inegi.org.mx/app/api/denue/v1/consulta";
export const DENUE_RADIO_MAXIMO_M = 5_000;

export interface OpcionesDenue {
  token: string;
  base?: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

/** Registro tal como lo devuelve el DENUE (solo los campos que usamos). */
interface RegistroDenue {
  Id?: string;
  CLEE?: string;
  Nombre?: string;
  Razon_social?: string;
  Clase_actividad?: string;
  Estrato?: string;
  Colonia?: string;
  Latitud?: string;
  Longitud?: string;
}

export class DenueDirectorio implements Directorio {
  private readonly base: string;
  private readonly fetchFn: typeof fetch;
  private readonly timeoutMs: number;

  constructor(private readonly opciones: OpcionesDenue) {
    this.base = opciones.base ?? DENUE_BASE;
    this.fetchFn = opciones.fetch ?? fetch;
    this.timeoutMs = opciones.timeoutMs ?? 20_000;
  }

  async buscar(centro: LatLng, radioM: number, condicion: string): Promise<Negocio[]> {
    const metros = Math.min(Math.round(radioM), DENUE_RADIO_MAXIMO_M);
    const cond = encodeURIComponent(condicion.trim() || "todos");
    const url = `${this.base}/Buscar/${cond}/${centro.lat},${centro.lng}/${metros}/${this.opciones.token}`;
    const resp = await this.fetchFn(url, { signal: AbortSignal.timeout(this.timeoutMs) });
    if (!resp.ok) {
      // El token va en la URL: nunca lo incluimos en el mensaje de error.
      throw new Error(`DENUE respondió ${resp.status}`);
    }
    const datos: unknown = await resp.json();
    return parsearRespuestaDenue(datos);
  }
}

/** El DENUE responde un arreglo; sin resultados a veces responde un objeto o arreglo vacío. */
export function parsearRespuestaDenue(datos: unknown): Negocio[] {
  if (!Array.isArray(datos)) return [];
  const negocios: Negocio[] = [];
  for (const r of datos as RegistroDenue[]) {
    if (!r.Latitud?.trim() || !r.Longitud?.trim()) continue;
    const lat = Number(r.Latitud);
    const lng = Number(r.Longitud);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) continue;
    negocios.push({
      id: String(r.Id ?? r.CLEE ?? `${lat},${lng}`),
      nombre: limpiar(r.Nombre) || limpiar(r.Razon_social) || "Sin nombre",
      clase: limpiar(r.Clase_actividad),
      estrato: limpiar(r.Estrato),
      ubicacion: { lat, lng },
      ...(r.Colonia ? { colonia: limpiar(r.Colonia) } : {}),
    });
  }
  return negocios;
}

const limpiar = (s: string | undefined): string => (s ?? "").replace(/\s+/g, " ").trim();
