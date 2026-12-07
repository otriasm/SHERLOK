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

/** Un negocio encontrado por su nombre, con los datos públicos del DENUE que se muestran al usuario. */
export interface NegocioEncontrado {
  id: string;
  nombre: string;
  razonSocial: string;
  clase: string;
  estrato: string;
  direccion: string;
  colonia: string;
  municipio: string;
  estado: string;
  cp: string;
  telefono: string;
  sitio: string;
  ubicacion: LatLng;
}

interface RegistroDenueCompleto {
  Id?: string;
  CLEE?: string;
  Nombre?: string;
  Razon_social?: string;
  Clase_actividad?: string;
  Estrato?: string;
  Tipo_vialidad?: string;
  Calle?: string;
  Num_Exterior?: string;
  Num_Interior?: string;
  Colonia?: string;
  CP?: string;
  Ubicacion?: string;
  Telefono?: string;
  Sitio_internet?: string;
  Latitud?: string;
  Longitud?: string;
}

const limpio = (s: string | undefined): string => (s ?? "").replace(/\s+/g, " ").trim();
const titulo = (s: string): string =>
  s
    .toLowerCase()
    .replace(/(^|[\s.(])\p{L}/gu, (m) => m.toUpperCase())
    .replace(/(?<=\s)(De|Del|La|Las|Los|Y|E|En)(?=\s)/g, (m) => m.toLowerCase()) // "Ciudad de México"
    .replace(/\b(i{1,3}|iv|vi{0,3}|ix)\b/gi, (m) => m.toUpperCase()); // "Polanco III Sección"

/**
 * Busca negocios por nombre con el método Nombre del DENUE.
 * `entidad` = clave de 2 dígitos del estado ("09" = Ciudad de México) o "00" para todo el país.
 */
export async function buscarNegociosPorNombre(
  nombre: string,
  opciones: OpcionesDenue & { entidad?: string; maximo?: number },
): Promise<NegocioEncontrado[]> {
  const q = nombre.trim().slice(0, 80);
  if (q.length < 3) return [];
  const base = opciones.base ?? DENUE_BASE;
  const fetchFn = opciones.fetch ?? fetch;
  const entidad = /^\d{2}$/.test(opciones.entidad ?? "") ? opciones.entidad! : "00";
  const maximo = Math.min(Math.max(opciones.maximo ?? 40, 1), 100);
  let resp: Response;
  try {
    resp = await fetchFn(`${base}/Nombre/${encodeURIComponent(q)}/${entidad}/1/${maximo}/${opciones.token}`, {
      signal: AbortSignal.timeout(opciones.timeoutMs ?? 20_000),
    });
  } catch {
    throw new Error("Sin conexión con el DENUE"); // sin la URL: lleva el token
  }
  if (!resp.ok) throw new Error(`DENUE respondió ${resp.status}`);
  const texto = (await resp.text()).trim();
  if (!texto || /^no hay resultados/i.test(texto)) return [];
  let datos: unknown;
  try {
    datos = JSON.parse(texto);
  } catch {
    throw new Error("DENUE respondió algo que no es JSON");
  }
  return parsearNegociosEncontrados(datos);
}

export function parsearNegociosEncontrados(datos: unknown): NegocioEncontrado[] {
  if (!Array.isArray(datos)) return [];
  const salida: NegocioEncontrado[] = [];
  for (const r of datos as RegistroDenueCompleto[]) {
    if (!r.Latitud?.trim() || !r.Longitud?.trim()) continue;
    const lat = Number(r.Latitud);
    const lng = Number(r.Longitud);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    // "CUAUHTÉMOC   , Cuauhtémoc, CIUDAD DE MÉXICO" → localidad, municipio, estado
    const partes = limpio(r.Ubicacion).split(",").map((x) => x.trim()).filter(Boolean);
    const estado = titulo(partes[partes.length - 1] ?? "");
    const municipio = partes.length >= 2 ? partes[partes.length - 2]! : "";
    const calle = [limpio(r.Tipo_vialidad), limpio(r.Calle)].filter((x) => x && x !== "NINGUNO").join(" ");
    const numero = limpio(r.Num_Exterior) && limpio(r.Num_Exterior) !== "0" ? ` ${limpio(r.Num_Exterior)}` : "";
    const interior = limpio(r.Num_Interior) ? ` int. ${limpio(r.Num_Interior)}` : "";
    salida.push({
      id: String(r.Id ?? r.CLEE ?? `${lat},${lng}`),
      nombre: limpio(r.Nombre) || limpio(r.Razon_social) || "Sin nombre",
      razonSocial: limpio(r.Razon_social),
      clase: limpio(r.Clase_actividad),
      estrato: limpio(r.Estrato),
      direccion: titulo(`${calle}${numero}${interior}`),
      colonia: titulo(limpio(r.Colonia)),
      municipio,
      estado,
      cp: limpio(r.CP),
      telefono: limpio(r.Telefono),
      sitio: limpio(r.Sitio_internet),
      ubicacion: { lat, lng },
    });
  }
  return salida;
}
