// Utilidades geográficas puras. Sin dependencias externas.

export interface LatLng {
  lat: number;
  lng: number;
}

const RADIO_TIERRA_M = 6_371_008.8;

const rad = (g: number): number => (g * Math.PI) / 180;

/** Distancia en metros entre dos puntos (fórmula de haversine). */
export function distanciaMetros(a: LatLng, b: LatLng): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * RADIO_TIERRA_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Área de un círculo o de un anillo, en km². */
export function areaKm2(radioExteriorM: number, radioInteriorM = 0): number {
  return (Math.PI * (radioExteriorM ** 2 - radioInteriorM ** 2)) / 1_000_000;
}

/** Caja aproximada que contiene a México (incluye islas). */
export function estaEnMexico(p: LatLng): boolean {
  return p.lat >= 14.3 && p.lat <= 32.8 && p.lng >= -118.6 && p.lng <= -86.5;
}

function coordenadaValida(lat: number, lng: number): LatLng | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
}

/** Interpreta "19.41,-99.16" (con o sin espacios). */
export function parsearCoordenadas(texto: string): LatLng | null {
  const m = texto.trim().match(/^(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)$/);
  if (!m) return null;
  return coordenadaValida(Number(m[1]), Number(m[2]));
}

/**
 * Extrae coordenadas de un enlace largo de Google Maps. Soporta:
 *  - .../@19.4194,-99.1617,17z
 *  - ...!3d19.4194!4d-99.1617   (pin exacto; tiene prioridad sobre @)
 *  - ...?q=19.4194,-99.1617  /  ?query=  /  ?ll=  /  ?destination=
 * Los enlaces cortos (maps.app.goo.gl) se resuelven en el adaptador siguiendo la redirección.
 */
export function coordenadasDeEnlaceMaps(url: string): LatLng | null {
  let texto: string;
  try {
    texto = decodeURIComponent(url);
  } catch {
    texto = url;
  }
  const pin = texto.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/);
  if (pin) return coordenadaValida(Number(pin[1]), Number(pin[2]));
  const arroba = texto.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
  if (arroba) return coordenadaValida(Number(arroba[1]), Number(arroba[2]));
  const q = texto.match(/[?&](?:q|query|ll|destination)=(-?\d+\.\d+),\s*(-?\d+\.\d+)/);
  if (q) return coordenadaValida(Number(q[1]), Number(q[2]));
  return null;
}

export function esEnlaceMaps(texto: string): boolean {
  return /^https?:\/\/(?:www\.)?(?:google\.[a-z.]+\/maps|maps\.google\.[a-z.]+|maps\.app\.goo\.gl|goo\.gl\/maps)/i.test(
    texto.trim(),
  );
}

/**
 * Texto de búsqueda de un enlace de Google Maps sin coordenadas: el parámetro q o query
 * ("maps.google.com/?q=Nombre,+Calle+5,+...") o el nombre en /maps/place/Nombre/.
 */
export function textoDeEnlaceMaps(url: string): string | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  const q = u.searchParams.get("q") ?? u.searchParams.get("query");
  if (q && !/^-?\d+\.\d+\s*,\s*-?\d+\.\d+$/.test(q.trim())) return q.trim();
  const lugar = u.pathname.match(/\/maps\/place\/([^/]+)/)?.[1];
  return lugar ? decodeURIComponent(lugar.replace(/\+/g, " ")).trim() : null;
}
