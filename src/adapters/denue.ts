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
  /** Reintentos ante falla de red o 5xx (por defecto 1). */
  reintentos?: number;
}

/**
 * La API del DENUE responde "No hay resultados." si la coordenada trae menos de 4 decimales
 * (comprobado: 19.357 → vacío; 19.3570 → 3,090 negocios). JavaScript recorta los ceros finales,
 * así que siempre se envían 6 decimales.
 */
export function coordenadaDenue(valor: number): string {
  return valor.toFixed(6);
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
    // Una zona densa (Roma Norte, 2 km) son ~19 mil negocios y ~14 MB: tarda de 4 a 20+ segundos.
    this.timeoutMs = opciones.timeoutMs ?? 45_000;
  }

  /** Un reintento ante falla de red, tiempo agotado o error 5xx. Una respuesta vacía no se reintenta. */
  async buscar(centro: LatLng, radioM: number, condicion: string): Promise<Negocio[]> {
    const intentos = 1 + (this.opciones.reintentos ?? 1);
    let ultimo: unknown;
    for (let i = 0; i < intentos; i++) {
      try {
        return await this.buscarUnaVez(centro, radioM, condicion);
      } catch (e) {
        ultimo = e;
        if (e instanceof ErrorDenueDefinitivo) throw e;
      }
    }
    throw ultimo;
  }

  private async buscarUnaVez(centro: LatLng, radioM: number, condicion: string): Promise<Negocio[]> {
    const metros = Math.min(Math.round(radioM), DENUE_RADIO_MAXIMO_M);
    const cond = encodeURIComponent(condicion.trim() || "todos");
    const url = `${this.base}/Buscar/${cond}/${coordenadaDenue(centro.lat)},${coordenadaDenue(centro.lng)}/${metros}/${this.opciones.token}`;
    let resp: Response;
    try {
      resp = await this.fetchFn(url, { signal: AbortSignal.timeout(this.timeoutMs) });
    } catch (e) {
      // Nunca propagar el error original: puede incluir la URL con el token.
      throw new Error(e instanceof Error && e.name === "TimeoutError" ? "DENUE tardó demasiado" : "Sin conexión con el DENUE");
    }
    if (!resp.ok) {
      const mensaje = `DENUE respondió ${resp.status}`;
      throw resp.status >= 500 ? new Error(mensaje) : new ErrorDenueDefinitivo(mensaje);
    }
    return parsearCuerpoDenue(await resp.text());
  }
}

/** Errores que no se arreglan reintentando (token inválido, petición mal formada). */
export class ErrorDenueDefinitivo extends Error {}

/**
 * Sin resultados, el DENUE responde 200 con el texto plano "No hay resultados." en lugar de JSON
 * (comprobado en la API real). Eso es una zona vacía, no una falla.
 */
export function parsearCuerpoDenue(cuerpo: string): Negocio[] {
  const texto = cuerpo.trim();
  if (texto === "" || /^no hay resultados/i.test(texto)) return [];
  let datos: unknown;
  try {
    datos = JSON.parse(texto);
  } catch {
    throw new Error("DENUE respondió algo que no es JSON");
  }
  return parsearRespuestaDenue(datos);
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
