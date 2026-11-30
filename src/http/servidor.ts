import Fastify, { type FastifyInstance, type FastifyReply } from "fastify";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { calcular } from "../domain/calculadora.js";
import { GIROS, reconocerGiro } from "../domain/giros.js";
import { ERRORES } from "../messages/catalog.js";
import type { Geocodificador, GeneradorPdf } from "../ports.js";
import { ErrorDirectorio, generarReporte, type DependenciasMotor } from "../report/motor.js";
import { ErrorUbicacion, resolverUbicacion } from "../report/ubicacion.js";
import { renderReporte } from "../web/reporte-html.js";
import { LimitadorPorIp } from "./limitador.js";

export interface OpcionesServidor {
  motor: DependenciasMotor;
  geocodificador: Geocodificador;
  geocodificadorConfigurado: boolean;
  pdf: GeneradorPdf | null;
  urlPublica: string;
  carpetaPublica: string;
  limitePorMinuto?: number;
  /** Aviso visible si el servidor corre con datos ficticios. */
  demo?: boolean;
}

const EntradaReporte = z.object({
  giro: z.string().trim().min(1).max(80),
  ubicacion: z.string().trim().max(600).optional(),
  lat: z.number().optional(),
  lng: z.number().optional(),
});

const EntradaComparar = z.object({
  giro: z.string().trim().min(1).max(80),
  ubicaciones: z.array(z.string().trim().min(1).max(600)).min(2).max(3),
});

const EntradaCalculadora = z.object({
  inversionInicial: z.number().min(0),
  costosFijosMensuales: z.number().min(0),
  ticketPromedio: z.number().min(0),
  costoVariablePorTicket: z.number().min(0),
  diasAbiertosAlMes: z.number().int().min(1).max(31),
  clientesPorDiaEsperados: z.number().min(0).optional(),
});

const PAGINAS: Record<string, string> = {
  "/": "index.html",
  "/calculadora": "calculadora.html",
  "/comparar": "comparar.html",
};

export function crearServidor(o: OpcionesServidor): FastifyInstance {
  // Sin logger de peticiones: las URLs pueden contener direcciones.
  const app = Fastify({ logger: false, bodyLimit: 32 * 1024, trustProxy: true });
  const limitador = new LimitadorPorIp(o.limitePorMinuto ?? 10, 60_000);

  const resolver = (texto?: string, lat?: number, lng?: number) =>
    resolverUbicacion(
      { ...(texto !== undefined ? { texto } : {}), ...(lat !== undefined ? { lat } : {}), ...(lng !== undefined ? { lng } : {}) },
      o.geocodificador,
      o.geocodificadorConfigurado,
    );

  app.get("/health", async () => ({ ok: true, demo: Boolean(o.demo) }));

  app.get("/api/giros", async () => GIROS.map((g) => ({ id: g.id, nombre: g.nombre, scian: g.scian })));

  app.post("/api/reportes", async (req, reply) => {
    if (!limitador.permitir(req.ip)) return reply.code(429).send({ error: ERRORES.demasiadasSolicitudes });
    const cuerpo = EntradaReporte.safeParse(req.body);
    if (!cuerpo.success) return reply.code(400).send({ error: ERRORES.ubicacionFaltante });
    const giro = reconocerGiro(cuerpo.data.giro);
    if (!giro) return reply.code(422).send({ error: ERRORES.giroDesconocido(cuerpo.data.giro) });
    try {
      const { ubicacion, direccion } = await resolver(cuerpo.data.ubicacion, cuerpo.data.lat, cuerpo.data.lng);
      const reporte = await generarReporte({ giro, ubicacion, direccion }, o.motor);
      return reply.code(201).send({
        id: reporte.id,
        url: `/r/${reporte.id}`,
        veredicto: reporte.hechos.puntaje.veredicto,
        puntaje: reporte.hechos.puntaje.total,
      });
    } catch (e) {
      return manejarError(e, reply);
    }
  });

  app.get<{ Params: { id: string } }>("/api/reportes/:id", async (req, reply) => {
    const r = await o.motor.almacen.obtener(req.params.id);
    if (!r) return reply.code(404).send({ error: ERRORES.reporteNoEncontrado });
    return r;
  });

  app.post("/api/comparar", async (req, reply) => {
    const cuerpo = EntradaComparar.safeParse(req.body);
    if (!cuerpo.success) return reply.code(400).send({ error: ERRORES.comparadorCantidad });
    if (!limitador.permitir(req.ip, cuerpo.data.ubicaciones.length)) {
      return reply.code(429).send({ error: ERRORES.demasiadasSolicitudes });
    }
    const giro = reconocerGiro(cuerpo.data.giro);
    if (!giro) return reply.code(422).send({ error: ERRORES.giroDesconocido(cuerpo.data.giro) });
    try {
      const resueltas = [];
      for (const texto of cuerpo.data.ubicaciones) resueltas.push(await resolver(texto));
      const reportes = await Promise.all(resueltas.map((u) => generarReporte({ giro, ...u }, o.motor)));
      const ranking = reportes
        .map((r) => ({
          id: r.id,
          url: `/r/${r.id}`,
          direccion: r.hechos.direccion,
          puntaje: r.hechos.puntaje.total,
          veredicto: r.hechos.puntaje.veredicto,
          competencia1km: r.hechos.competencia.en1km,
          poblacion1km: r.hechos.poblacion?.poblacion ?? null,
        }))
        .sort((a, b) => b.puntaje - a.puntaje);
      return { giro: giro.nombre, ranking };
    } catch (e) {
      return manejarError(e, reply);
    }
  });

  app.post("/api/calculadora", async (req, reply) => {
    const cuerpo = EntradaCalculadora.safeParse(req.body);
    if (!cuerpo.success) return reply.code(400).send({ error: "Revisa los números de la calculadora." });
    const { clientesPorDiaEsperados, ...resto } = cuerpo.data;
    return calcular({ ...resto, ...(clientesPorDiaEsperados !== undefined ? { clientesPorDiaEsperados } : {}) });
  });

  app.get<{ Params: { id: string }; Querystring: { imprimir?: string } }>("/r/:id", async (req, reply) => {
    const id = req.params.id;
    if (id.endsWith(".pdf")) return enviarPdf(id.slice(0, -4), reply);
    const r = await o.motor.almacen.obtener(id);
    if (!r) return reply.code(404).type("text/plain; charset=utf-8").send(ERRORES.reporteNoEncontrado);
    const html = renderReporte(r, {
      urlPublica: `${o.urlPublica}/r/${r.id}`,
      imprimir: req.query.imprimir === "1",
    });
    const final = o.demo ? html.replace("<body>", `<body>${BANDA_DEMO}`) : html;
    return reply.type("text/html; charset=utf-8").header("Cache-Control", "private, max-age=300").send(final);
  });

  async function enviarPdf(id: string, reply: FastifyReply) {
    const r = await o.motor.almacen.obtener(id);
    if (!r) return reply.code(404).type("text/plain; charset=utf-8").send(ERRORES.reporteNoEncontrado);
    if (!o.pdf) return reply.code(501).type("text/plain; charset=utf-8").send(ERRORES.pdfNoDisponible);
    try {
      const pdf = await o.pdf.pdfDe(`${o.urlPublica}/r/${r.id}`);
      return reply
        .type("application/pdf")
        .header("Content-Disposition", `attachment; filename="sherlok-${r.hechos.giro.id}-${r.id}.pdf"`)
        .send(pdf);
    } catch {
      return reply.code(501).type("text/plain; charset=utf-8").send(ERRORES.pdfNoDisponible);
    }
  }

  // Páginas y archivos estáticos (solo una lista fija: nada de rutas arbitrarias del disco).
  for (const [ruta, archivo] of Object.entries(PAGINAS)) {
    app.get(ruta, async (_req, reply) => enviarArchivo(reply, archivo, "text/html; charset=utf-8"));
  }
  app.get("/estilos.css", async (_req, reply) => enviarArchivo(reply, "estilos.css", "text/css; charset=utf-8"));

  async function enviarArchivo(reply: FastifyReply, archivo: string, tipo: string) {
    const contenido = await readFile(path.join(o.carpetaPublica, archivo), "utf8");
    const final = o.demo && tipo.startsWith("text/html") ? contenido.replace("<body>", `<body>${BANDA_DEMO}`) : contenido;
    return reply.type(tipo).header("Cache-Control", "public, max-age=300").send(final);
  }

  return app;
}

const BANDA_DEMO = `<div style="background:#1d2b4f;color:#fff;text-align:center;padding:6px 12px;font:600 14px/1.4 Inter,sans-serif">Modo demostración: los negocios y la población son ficticios.</div>`;

function manejarError(e: unknown, reply: FastifyReply) {
  if (e instanceof ErrorUbicacion) return reply.code(422).send({ error: e.message });
  if (e instanceof ErrorDirectorio) return reply.code(503).send({ error: ERRORES.directorioNoDisponible });
  console.error(JSON.stringify({ evento: "error_interno", tipo: e instanceof Error ? e.name : typeof e }));
  return reply.code(500).send({ error: "Algo salió mal de nuestro lado. Intenta de nuevo." });
}
