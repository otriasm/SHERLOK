import { normalizar } from "./texto.js";

/** Claves de entidad federativa del INEGI (las usa el método Nombre del DENUE). */
export const ENTIDADES: [string, string][] = [
  ["01", "aguascalientes"], ["02", "baja california"], ["03", "baja california sur"], ["04", "campeche"],
  ["05", "coahuila"], ["06", "colima"], ["07", "chiapas"], ["08", "chihuahua"], ["09", "ciudad de mexico"],
  ["10", "durango"], ["11", "guanajuato"], ["12", "guerrero"], ["13", "hidalgo"], ["14", "jalisco"],
  ["15", "estado de mexico"], ["16", "michoacan"], ["17", "morelos"], ["18", "nayarit"], ["19", "nuevo leon"],
  ["20", "oaxaca"], ["21", "puebla"], ["22", "queretaro"], ["23", "quintana roo"], ["24", "san luis potosi"],
  ["25", "sinaloa"], ["26", "sonora"], ["27", "tabasco"], ["28", "tamaulipas"], ["29", "tlaxcala"],
  ["30", "veracruz"], ["31", "yucatan"], ["32", "zacatecas"],
];

/** "Veracruz de Ignacio de la Llave" → "30"; "Estado de México" o "México" → "15"; "CDMX" → "09". */
export function claveEntidad(estado: string | null | undefined): string | null {
  const e = normalizar(estado ?? "");
  if (!e) return null;
  if (e === "cdmx" || e.includes("ciudad de mexico") || e === "distrito federal") return "09";
  if (e === "mexico" || e.includes("estado de mexico")) return "15";
  // La más larga primero: "baja california sur" antes que "baja california".
  const ordenadas = [...ENTIDADES].sort((a, b) => b[1].length - a[1].length);
  return ordenadas.find(([, nombre]) => e.includes(nombre))?.[0] ?? null;
}

/** ¿El nombre de un negocio es de la marca buscada? Todas las palabras de la marca, en singular o plural. */
export function esDeLaMarca(nombreNegocio: string, marca: string): boolean {
  const raiz = (w: string) => (w.length > 4 ? w.replace(/(es|s)$/, "") : w);
  const VACIAS = new Set(["de", "del", "la", "las", "los", "el", "y", "sa", "cv"]);
  const tokens = (t: string) => normalizar(t).split(" ").filter((w) => w.length >= 2 && !VACIAS.has(w)).map(raiz);
  const deMarca = tokens(marca);
  if (deMarca.length === 0) return false;
  const delNegocio = new Set(tokens(nombreNegocio));
  return deMarca.every((w) => delNegocio.has(w));
}
