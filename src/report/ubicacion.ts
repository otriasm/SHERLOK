import { nombreDelLugar, variantesDeDireccion } from "../domain/direcciones.js";
import { coordenadasDeEnlaceMaps, esEnlaceMaps, estaEnMexico, parsearCoordenadas, textoDeEnlaceMaps, type LatLng } from "../domain/geo.js";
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
      let largo: string | null = null;
      if (!ubicacion) {
        largo = await geo.expandirEnlace(texto).catch(() => null);
        ubicacion = largo ? coordenadasDeEnlaceMaps(largo) : null;
      }
      // Los enlaces compartidos desde el teléfono ya no traen coordenadas, sino el nombre y la
      // dirección del lugar: se buscan esos datos, de lo más preciso a lo más general.
      if (!ubicacion && geocodificadorConfigurado) {
        const consulta = textoDeEnlaceMaps(largo ?? texto);
        if (consulta) {
          const r = await geocodificarConRespaldo(consulta, geo);
          if (r) {
            ubicacion = r.ubicacion;
            const nombre = nombreDelLugar(consulta);
            direccion = `${nombre ?? r.direccion}${r.aproximada ? " (ubicación aproximada)" : ""}`;
          }
        }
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

/** Prueba variantes del texto (ver variantesDeDireccion) hasta encontrar el lugar en México. */
export async function geocodificarConRespaldo(
  texto: string,
  geo: Geocodificador,
): Promise<{ ubicacion: LatLng; direccion: string; aproximada: boolean } | null> {
  for (const v of variantesDeDireccion(texto)) {
    const r = await geo.geocodificar(v.texto).catch(() => null);
    if (r && estaEnMexico(r.ubicacion)) return { ...r, aproximada: v.aproximada };
  }
  return null;
}
