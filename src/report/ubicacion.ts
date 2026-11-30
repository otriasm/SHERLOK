import { coordenadasDeEnlaceMaps, esEnlaceMaps, estaEnMexico, parsearCoordenadas, type LatLng } from "../domain/geo.js";
import { ERRORES } from "../messages/catalog.js";
import type { Geocodificador } from "../ports.js";

export class ErrorUbicacion extends Error {}

export interface EntradaUbicacion {
  /** Dirección escrita, enlace de Google Maps o "lat,lng". */
  texto?: string;
  lat?: number;
  lng?: number;
}

/** Convierte lo que manda el usuario en coordenadas + dirección legible. */
export async function resolverUbicacion(
  e: EntradaUbicacion,
  geo: Geocodificador,
  geocodificadorConfigurado: boolean,
): Promise<{ ubicacion: LatLng; direccion: string | null }> {
  let ubicacion: LatLng | null = null;
  let direccion: string | null = null;

  if (typeof e.lat === "number" && typeof e.lng === "number") {
    ubicacion = { lat: e.lat, lng: e.lng };
  } else {
    const texto = (e.texto ?? "").trim();
    if (!texto) throw new ErrorUbicacion(ERRORES.ubicacionFaltante);

    if (esEnlaceMaps(texto)) {
      ubicacion = coordenadasDeEnlaceMaps(texto);
      if (!ubicacion) {
        const largo = await geo.expandirEnlace(texto).catch(() => null);
        ubicacion = largo ? coordenadasDeEnlaceMaps(largo) : null;
      }
      if (!ubicacion) throw new ErrorUbicacion(ERRORES.enlaceSinCoordenadas);
    } else {
      ubicacion = parsearCoordenadas(texto);
      if (!ubicacion) {
        if (!geocodificadorConfigurado) throw new ErrorUbicacion(ERRORES.geocodificadorNoConfigurado);
        const r = await geo.geocodificar(texto);
        if (!r) throw new ErrorUbicacion(ERRORES.ubicacionNoEncontrada);
        ubicacion = r.ubicacion;
        direccion = r.direccion;
      }
    }
  }

  if (!estaEnMexico(ubicacion)) throw new ErrorUbicacion(ERRORES.fueraDeMexico);
  // Sin geocodificador queda null: el motor nombra la zona con la colonia de los negocios cercanos.
  direccion ??= await geo.direccionDe(ubicacion).catch(() => null);
  return { ubicacion, direccion };
}
