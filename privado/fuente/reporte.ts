// Función de Netlify del buscador privado de Sherlok.
// Se empaqueta con esbuild en un solo archivo (privado/netlify/functions/reporte.mjs):
// npm run privado:construir
//
// POST /api/reporte   { giro, ubicacion } o { giro, lat, lng }   →  reporte completo
// GET  /api/reporte?ping=1                                       →  valida la clave
// GET  /api/lugares?q=parque mexico                               →  lugares que coinciden (OpenStreetMap)
// GET  /api/negocios?q=boicot cafe[&lat=..&lng=..]                →  negocios del DENUE con ese nombre
// POST /api/reporte   { negocio: { id, clase, nombre }, lat, lng } →  reporte desde un negocio elegido
// Encabezado obligatorio: x-clave (igual a la variable de entorno CLAVE_SHERLOK).
// Variables de entorno en Netlify: DENUE_TOKEN y CLAVE_SHERLOK (secretas).

import { createHash, timingSafeEqual } from "node:crypto";
import agebsCdmx from "../../data/censo-09-2025.json";
import agebsEdomex from "../../data/censo-15-2025.json";
import calibracion from "../../src/data/calibracion-cdmx.json";
import { CensoEnMemoria, type AgebCenso } from "../../src/adapters/censo-json.js";
import { buscarNegociosPorNombre, DenueDirectorio } from "../../src/adapters/denue.js";
import { NominatimGeocodificador } from "../../src/adapters/nominatim.js";
import { SinIsocronas } from "../../src/adapters/openrouteservice.js";
import type { Calibracion } from "../../src/domain/calibracion.js";
import { distanciaMetros, type LatLng } from "../../src/domain/geo.js";
import { esCompetencia, giroParaClase, reconocerGiro } from "../../src/domain/giros.js";
import { claveEntidad, esDeLaMarca } from "../../src/domain/entidades.js";
import type { Negocio } from "../../src/domain/tipos.js";
import type { Directorio } from "../../src/ports.js";
import { calcularHechos, ErrorDirectorio } from "../../src/report/motor.js";
import { narrativaPlantilla } from "../../src/report/plantilla.js";
import { ErrorUbicacion, resolverUbicacion } from "../../src/report/ubicacion.js";

declare const Netlify: { env: { get(k: string): string | undefined } } | undefined;
const env = (k: string): string | undefined =>
  (typeof Netlify !== "undefined" ? Netlify.env.get(k) : undefined) ?? process.env[k];

// Censo 2020 por AGEB (CDMX y Edomex) actualizado a 2025 con el crecimiento municipal de la Encuesta Intercensal 2025.
const censo = new CensoEnMemoria([...(agebsCdmx as AgebCenso[]), ...(agebsEdomex as AgebCenso[])]);
const geo = new NominatimGeocodificador({ userAgent: "sherlok-privado-trias-lab/1.0 (buscador privado de ubicaciones)" });

/** Guarda lo que devolvió el DENUE para dibujar en el radar a toda la competencia a 2 km. */
class DirectorioQueRecuerda implements Directorio {
  readonly respuestas = new Map<string, Negocio[]>();
  constructor(private readonly origen: Directorio) {}
  async buscar(centro: LatLng, radioM: number, condicion: string): Promise<Negocio[]> {
    const r = await this.origen.buscar(centro, radioM, condicion);
    this.respuestas.set(condicion, r);
    return r;
  }
}

const hash = (s: string) => createHash("sha256").update(s).digest();
function claveValida(recibida: string | null): boolean {
  const esperada = env("CLAVE_SHERLOK");
  if (!esperada || !recibida) return false;
  return timingSafeEqual(hash(recibida), hash(esperada));
}

const json = (cuerpo: unknown, status = 200) =>
  new Response(JSON.stringify(cuerpo), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

export default async (req: Request): Promise<Response> => {
  if (!claveValida(req.headers.get("x-clave"))) return json({ error: "Clave incorrecta." }, 401);
  const url = new URL(req.url);
  if (url.pathname.startsWith("/api/lugares")) {
    try {
      const lugares = await geo.buscarLugares(url.searchParams.get("q") ?? "", 6);
      return json({ lugares });
    } catch {
      return json({ error: "No pudimos buscar lugares en este momento." }, 503);
    }
  }
  if (url.pathname.startsWith("/api/negocios")) {
    const token = env("DENUE_TOKEN");
    if (!token) return json({ error: "Falta configurar el token del INEGI." }, 503);
    try {
      // El DENUE devuelve por orden de estado (Aguascalientes primero): se busca en el estado del lugar
      // elegido o, si no hay, en la Ciudad de México y el Estado de México, y luego en todo el país.
      const q = url.searchParams.get("q") ?? "";
      const clave = claveEntidad(url.searchParams.get("estado"));
      const entidades = clave ? [clave] : ["09", "15", "00"];
      const listas = await Promise.all(entidades.map((entidad) => buscarNegociosPorNombre(q, { token, entidad, maximo: 60 }).catch(() => [])));
      const vistos = new Set<string>();
      const encontrados = listas.flat().filter((n) => !vistos.has(n.id) && Boolean(vistos.add(n.id)));
      const lat = Number(url.searchParams.get("lat"));
      const lng = Number(url.searchParams.get("lng"));
      const cerca = Number.isFinite(lat) && Number.isFinite(lng) && url.searchParams.has("lat");
      const conDistancia = encontrados.map((n) => ({
        ...n,
        distanciaM: cerca ? Math.round(distanciaMetros({ lat, lng }, n.ubicacion)) : null,
      }));
      // Con ubicación: los más cercanos primero. Sin ella: primero la Ciudad de México.
      conDistancia.sort((a, b) =>
        cerca ? a.distanciaM! - b.distanciaM! : 0, // sin ubicación se respeta el orden: CDMX, Edomex, resto
      );
      return json({ negocios: conDistancia.slice(0, 10) });
    } catch {
      return json({ error: "El INEGI no respondió. Intenta de nuevo en un momento." }, 503);
    }
  }
  if (req.method === "GET") return json({ ok: true });
  if (req.method !== "POST") return json({ error: "Método no permitido." }, 405);

  const token = env("DENUE_TOKEN");
  if (!token) return json({ error: "Falta configurar el token del INEGI en Netlify (DENUE_TOKEN)." }, 503);

  let entrada: {
    giro?: string;
    ubicacion?: string;
    lat?: number;
    lng?: number;
    etiqueta?: string;
    negocio?: { id?: string; clase?: string; nombre?: string; marca?: string };
  };
  try {
    entrada = await req.json();
  } catch {
    return json({ error: "Solicitud inválida." }, 400);
  }
  const negocio =
    entrada.negocio && typeof entrada.negocio.clase === "string" && entrada.negocio.clase.trim()
      ? {
          id: String(entrada.negocio.id ?? "").slice(0, 40),
          clase: entrada.negocio.clase.slice(0, 300),
          nombre: String(entrada.negocio.nombre ?? "").slice(0, 120),
          marca: String(entrada.negocio.marca ?? entrada.negocio.nombre ?? "").slice(0, 80),
        }
      : null;
  const giro = negocio ? giroParaClase(negocio.clase) : reconocerGiro(String(entrada.giro ?? ""));
  if (!giro) {
    return json({ error: "No reconocimos ese giro. Si es el nombre de un negocio, elígelo de la lista de sugerencias." }, 422);
  }

  try {
    const { ubicacion, direccion } = await resolverUbicacion(
      {
        ...(typeof entrada.ubicacion === "string" ? { texto: entrada.ubicacion.slice(0, 600) } : {}),
        ...(typeof entrada.lat === "number" && typeof entrada.lng === "number" ? { lat: entrada.lat, lng: entrada.lng } : {}),
      },
      geo,
      true, // con Nominatim también se aceptan nombres de lugares y direcciones escritas
    );
    // Si eligió un lugar de la lista, el reporte lleva ese nombre (p. ej. "Parque México, Hipódromo").
    const etiqueta = typeof entrada.etiqueta === "string" ? entrada.etiqueta.trim().slice(0, 160) : "";
    const directorio = new DirectorioQueRecuerda(new DenueDirectorio({ token, timeoutMs: 25_000 }));
    const h = await calcularHechos(
      { giro, ubicacion, direccion: etiqueta || direccion, ...(negocio?.id ? { excluirId: negocio.id } : {}) },
      {
        directorio,
        censo,
        isocronas: new SinIsocronas(),
        redactor: { redactar: async (x) => narrativaPlantilla(x) },
        almacen: null as never, // calcularHechos no guarda nada
        analitica: { evento() {} },
        calibracion: calibracion as Calibracion,
      },
    );
    const n = narrativaPlantilla(h);
    const c = h.ubicacion;
    const rel = (p: LatLng) => [
      Math.round((p.lng - c.lng) * 111_320 * Math.cos((c.lat * Math.PI) / 180)),
      Math.round((p.lat - c.lat) * 111_320),
    ];
    const visto = new Set<string>();
    const todos: number[][] = [];
    for (const lista of directorio.respuestas.values()) {
      for (const x of lista) {
        if (visto.has(x.id) || !esCompetencia(giro, x.clase) || distanciaMetros(c, x.ubicacion) > 2_000) continue;
        visto.add(x.id);
        todos.push(rel(x.ubicacion));
      }
    }
    // Sucursales de la misma marca a 2 km: nombres con todas las palabras de lo que buscó el usuario.
    let mismaMarca2km: number | null = null;
    if (negocio?.marca) {
      const vistos = new Set<string>();
      mismaMarca2km = 0;
      for (const lista of directorio.respuestas.values()) {
        for (const x of lista) {
          if (vistos.has(x.id) || x.id === negocio.id) continue;
          vistos.add(x.id);
          if (esDeLaMarca(x.nombre, negocio.marca) && distanciaMetros(c, x.ubicacion) <= 2_000) mismaMarca2km++;
        }
      }
    }
    return json({
      negocio: negocio ? { ...negocio, mismaMarca2km } : null,
      calibrado: Boolean((calibracion as Calibracion).giros[giro.id]),
      centro: c,
      fuera_de_cdmx: h.poblacion === null,
      todos,
      giro: h.giro.nombre,
      perfil: h.giro.perfilCliente,
      zona: h.direccion.replace(" (zona aproximada)", ""),
      total: h.puntaje.total,
      veredicto: h.puntaje.veredicto,
      confianza: h.puntaje.confianza,
      comp: h.puntaje.componentes.map((x) => [x.nombre, Math.round(x.peso * 100), x.valor, x.explicacion]),
      avisos: h.puntaje.avisos,
      en1: h.competencia.en1km,
      en2: h.competencia.en1a2km,
      hpc: h.competencia.habitantesPorCompetidor,
      cerca: h.competencia.cercanos.map((x) => [x.nombre, x.distanciaM, x.estrato.replace(" personas", ""), ...rel(x.ubicacion)]),
      pob: h.poblacion && [h.poblacion.poblacion, h.poblacion.viviendasHabitadas, h.poblacion.poblacionOcupada, h.poblacion.poblacion12ymas],
      nse: h.nse && [h.nse.banda, h.nse.indice],
      gen: h.generadores.porTipo.map((g) => [g.nombre, g.cantidad, g.ejemplos.slice(0, 2)]),
      entorno: [h.entorno.negocios1km, h.entorno.principalesClases.slice(0, 6).map((x) => [x.clase, x.cantidad])],
      oport: h.oportunidades.map((o) => [o.nombre, o.negocios1km, o.habitantesPorNegocio]),
      resumen: n.resumen,
      favor: n.senalesAFavor,
      riesgos: n.riesgos,
      pasos: n.siguientesPasos,
    });
  } catch (e) {
    if (e instanceof ErrorUbicacion) return json({ error: e.message }, 422);
    if (e instanceof ErrorDirectorio) return json({ error: "El INEGI no respondió. Intenta de nuevo en un momento." }, 503);
    console.error(JSON.stringify({ evento: "error", tipo: e instanceof Error ? e.name : typeof e }));
    return json({ error: "Algo salió mal. Intenta de nuevo." }, 500);
  }
};

export const config = { path: ["/api/reporte", "/api/lugares", "/api/negocios"] };
