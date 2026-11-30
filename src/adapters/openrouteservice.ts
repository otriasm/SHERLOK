import type { LatLng } from "../domain/geo.js";
import type { Isocrona } from "../domain/tipos.js";
import type { ProveedorIsocronas } from "../ports.js";

/**
 * Isócronas a pie con OpenRouteService (tiene plan gratuito).
 * https://openrouteservice.org/dev/#/api-docs/v2/isochrones/{profile}/post
 */
export class OrsIsocronas implements ProveedorIsocronas {
  private readonly fetchFn: typeof fetch;

  constructor(
    private readonly apiKey: string,
    opciones: { fetch?: typeof fetch } = {},
  ) {
    this.fetchFn = opciones.fetch ?? fetch;
  }

  async calcular(centro: LatLng, minutos: number[]): Promise<Isocrona | null> {
    const resp = await this.fetchFn("https://api.openrouteservice.org/v2/isochrones/foot-walking", {
      method: "POST",
      headers: {
        Authorization: this.apiKey,
        "Content-Type": "application/json",
        Accept: "application/geo+json",
      },
      body: JSON.stringify({
        locations: [[centro.lng, centro.lat]],
        range: minutos.map((m) => m * 60),
        range_type: "time",
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!resp.ok) throw new Error(`OpenRouteService respondió ${resp.status}`);
    return { modo: "a_pie", minutos, geojson: await resp.json() };
  }
}

export class SinIsocronas implements ProveedorIsocronas {
  async calcular(): Promise<Isocrona | null> {
    return null;
  }
}
