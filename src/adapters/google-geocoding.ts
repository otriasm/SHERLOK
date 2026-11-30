import { estaEnMexico, type LatLng } from "../domain/geo.js";
import type { Geocodificador, ResultadoGeocodificacion } from "../ports.js";

/**
 * Geocoding API de Google Maps Platform. Se limita a México (components=country:MX).
 * Sin llave, el servidor sigue funcionando con coordenadas o enlaces de Maps que traigan coordenadas.
 */
export class GoogleGeocodificador implements Geocodificador {
  private readonly fetchFn: typeof fetch;

  constructor(
    private readonly apiKey: string,
    opciones: { fetch?: typeof fetch } = {},
  ) {
    this.fetchFn = opciones.fetch ?? fetch;
  }

  async geocodificar(direccion: string): Promise<ResultadoGeocodificacion | null> {
    const params = new URLSearchParams({
      address: direccion,
      components: "country:MX",
      region: "mx",
      language: "es",
      key: this.apiKey,
    });
    const r = await this.llamar(params);
    if (!r) return null;
    return estaEnMexico(r.ubicacion) ? r : null;
  }

  async direccionDe(ubicacion: LatLng): Promise<string | null> {
    const params = new URLSearchParams({
      latlng: `${ubicacion.lat},${ubicacion.lng}`,
      language: "es",
      key: this.apiKey,
    });
    return (await this.llamar(params))?.direccion ?? null;
  }

  async expandirEnlace(url: string): Promise<string | null> {
    return expandirEnlaceCorto(url, this.fetchFn);
  }

  private async llamar(params: URLSearchParams): Promise<ResultadoGeocodificacion | null> {
    const resp = await this.fetchFn(`https://maps.googleapis.com/maps/api/geocode/json?${params}`, {
      signal: AbortSignal.timeout(10_000),
    });
    if (!resp.ok) throw new Error(`Geocoding respondió ${resp.status}`);
    const datos = (await resp.json()) as {
      status: string;
      results?: { formatted_address: string; geometry: { location: LatLng } }[];
    };
    const primero = datos.results?.[0];
    if (datos.status !== "OK" || !primero) return null;
    return { ubicacion: primero.geometry.location, direccion: primero.formatted_address };
  }
}

/** Geocodificador mínimo para trabajar sin llave de Google: solo expande enlaces cortos. */
export class SinGeocodificador implements Geocodificador {
  constructor(private readonly fetchFn: typeof fetch = fetch) {}
  async geocodificar(): Promise<ResultadoGeocodificacion | null> {
    return null;
  }
  async direccionDe(): Promise<string | null> {
    return null;
  }
  async expandirEnlace(url: string): Promise<string | null> {
    return expandirEnlaceCorto(url, this.fetchFn);
  }
}

/** Sigue hasta 5 redirecciones de un enlace corto (maps.app.goo.gl) sin descargar la página. */
export async function expandirEnlaceCorto(url: string, fetchFn: typeof fetch): Promise<string | null> {
  let actual = url;
  for (let i = 0; i < 5; i++) {
    const resp = await fetchFn(actual, { method: "GET", redirect: "manual", signal: AbortSignal.timeout(8_000) });
    const destino = resp.headers.get("location");
    if (resp.status >= 300 && resp.status < 400 && destino) {
      actual = new URL(destino, actual).toString();
      continue;
    }
    return actual;
  }
  return actual;
}
