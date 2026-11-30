import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import type { PagosSimulados } from "../adapters/pagos-simulados.js";
import { vistaDe } from "../domain/acceso.js";
import { calcular } from "../domain/calculadora.js";
import { GIROS, reconocerGiro, type Giro } from "../domain/giros.js";
import { MONEDA, PAQUETES, paquetePorId } from "../domain/planes.js";
import type { Reporte } from "../domain/tipos.js";
import { CUENTA, ERRORES } from "../messages/catalog.js";
import type { Correo, Cuentas, GeneradorPdf, Geocodificador, Pagos, Usuario } from "../ports.js";
import { ErrorDirectorio, generarReporte, type DependenciasMotor } from "../report/motor.js";
import { ErrorUbicacion, resolverUbicacion } from "../report/ubicacion.js";
import { renderReporte } from "../web/reporte-html.js";
import { borrarCookie, cookieSesion, leerCookie, NOMBRE_COOKIE } from "./cookies.js";
import { LimitadorPorIp } from "./limitador.js";

export interface OpcionesServidor {
  motor: DependenciasMotor;
  cuentas: Cuentas;
  correo: Correo;
  /** null = pagos no configurados (la página lo indica). */
  pagos: Pagos | null;
  /** Solo en modo demo: habilita /pago-simulado. */
  pagosSimulados?: PagosSimulados | null;
  geocodificador: Geocodificador;
  geocodificadorConfigurado: boolean;
  pdf: GeneradorPdf | null;
  urlPublica: string;
  carpetaPublica: string;
  limitePorMinuto?: number;
  demo?: boolean;
}

declare module "fastify" {
  interface FastifyRequest {
    cuerpoCrudo?: string;
  }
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

const EntradaAcceso = z.object({
  email: z.string().trim().email().max(200),
  volver: z.string().max(200).optional(),
});

const PAGINAS: Record<string, string> = {
  "/": "index.html",
  "/calculadora": "calculadora.html",
  "/comparar": "comparar.html",
  "/cuenta": "cuenta.html",
  "/privacidad": "privacidad.html",
  "/terminos": "terminos.html",
};

/** Solo rutas internas para redirigir después de entrar (evita redirecciones abiertas). */
export function rutaInternaSegura(volver: string | undefined): string {
  if (!volver || !volver.startsWith("/") || volver.startsWith("//") || volver.includes("\\")) return "/cuenta";
  return volver;
}

export function crearServidor(o: OpcionesServidor): FastifyInstance {
  // Sin logger de peticiones: las URLs pueden contener direcciones o tokens.
  const app = Fastify({ logger: false, bodyLimit: 256 * 1024, trustProxy: true });
  const limitador = new LimitadorPorIp(o.limitePorMinuto ?? 10, 60_000);
  const limitadorAcceso = new LimitadorPorIp(5, 10 * 60_000);
  const cookieSegura = o.urlPublica.startsWith("https://");

  // JSON con el cuerpo crudo guardado: el webhook de Stripe firma los bytes exactos.
  app.addContentTypeParser("application/json", { parseAs: "string" }, (req, cuerpo, listo) => {
    const texto = String(cuerpo);
    req.cuerpoCrudo = texto;
    try {
      listo(null, texto.length ? JSON.parse(texto) : {});
    } catch {
      const e = new Error("JSON inválido") as Error & { statusCode: number };
      e.statusCode = 400;
      listo(e, undefined);
    }
  });

  const resolver = (texto?: string, lat?: number, lng?: number) =>
    resolverUbicacion(
      { ...(texto !== undefined ? { texto } : {}), ...(lat !== undefined ? { lat } : {}), ...(lng !== undefined ? { lng } : {}) },
      o.geocodificador,
      o.geocodificadorConfigurado,
    );

  async function usuarioActual(req: FastifyRequest): Promise<Usuario | null> {
    const t = leerCookie(req.headers.cookie, NOMBRE_COOKIE);
    return t ? o.cuentas.usuarioDeSesion(t) : null;
  }

  async function usuarioDeApi(req: FastifyRequest): Promise<Usuario | null> {
    const m = (req.headers.authorization ?? "").match(/^Bearer\s+(sk_sherlok_[A-Za-z0-9_-]+)$/);
    return m?.[1] ? o.cuentas.usuarioDeLlaveApi(m[1]) : null;
  }

  async function vistaPara(r: Reporte) {
    return vistaDe(r, await o.motor.almacen.estaDesbloqueado(r.id));
  }

  // ---------- Básicos ----------

  app.get("/health", async () => ({ ok: true, demo: Boolean(o.demo) }));
  app.get("/api/giros", async () => GIROS.map((g) => ({ id: g.id, nombre: g.nombre, scian: g.scian })));
  app.get("/api/planes", async () => ({
    moneda: MONEDA,
    pagosActivos: Boolean(o.pagos),
    paquetes: PAQUETES,
  }));

  // ---------- Reportes ----------

  app.post("/api/reportes", async (req, reply) => {
    if (!limitador.permitir(req.ip)) return reply.code(429).send({ error: ERRORES.demasiadasSolicitudes });
    const cuerpo = EntradaReporte.safeParse(req.body);
    if (!cuerpo.success) return reply.code(400).send({ error: ERRORES.ubicacionFaltante });
    const giro = reconocerGiro(cuerpo.data.giro);
    if (!giro) return reply.code(422).send({ error: ERRORES.giroDesconocido(cuerpo.data.giro) });
    const usuario = await usuarioActual(req);
    try {
      const reporte = await crearReporte(giro, cuerpo.data.ubicacion, cuerpo.data.lat, cuerpo.data.lng, usuario);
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

  async function crearReporte(giro: Giro, texto: string | undefined, lat: number | undefined, lng: number | undefined, usuario: Usuario | null) {
    const { ubicacion, direccion } = await resolver(texto, lat, lng);
    return generarReporte({ giro, ubicacion, direccion }, o.motor, usuario?.id ?? null);
  }

  app.get<{ Params: { id: string } }>("/api/reportes/:id", async (req, reply) => {
    const r = await o.motor.almacen.obtener(req.params.id);
    if (!r) return reply.code(404).send({ error: ERRORES.reporteNoEncontrado });
    return vistaPara(r);
  });

  app.post<{ Params: { id: string } }>("/api/reportes/:id/desbloquear", async (req, reply) => {
    const usuario = await usuarioActual(req);
    if (!usuario) return reply.code(401).send({ error: CUENTA.necesitasEntrar });
    const resultado = await o.cuentas.desbloquearReporte(usuario.id, req.params.id);
    if (resultado === "no_existe") return reply.code(404).send({ error: ERRORES.reporteNoEncontrado });
    if (resultado === "sin_creditos") return reply.code(402).send({ error: CUENTA.sinCreditos });
    if (resultado === "desbloqueado") o.motor.analitica.evento("reporte_desbloqueado", { via: "web" });
    return { ok: true, resultado, saldo: await o.cuentas.saldo(usuario.id) };
  });

  app.post("/api/comparar", async (req, reply) => {
    const cuerpo = EntradaComparar.safeParse(req.body);
    if (!cuerpo.success) return reply.code(400).send({ error: ERRORES.comparadorCantidad });
    if (!limitador.permitir(req.ip, cuerpo.data.ubicaciones.length)) {
      return reply.code(429).send({ error: ERRORES.demasiadasSolicitudes });
    }
    const giro = reconocerGiro(cuerpo.data.giro);
    if (!giro) return reply.code(422).send({ error: ERRORES.giroDesconocido(cuerpo.data.giro) });
    const usuario = await usuarioActual(req);
    try {
      const resueltas = [];
      for (const texto of cuerpo.data.ubicaciones) resueltas.push(await resolver(texto));
      const reportes = await Promise.all(resueltas.map((u) => generarReporte({ giro, ...u }, o.motor, usuario?.id ?? null)));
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
    const html = renderReporte(await vistaPara(r), {
      urlPublica: `${o.urlPublica}/r/${r.id}`,
      imprimir: req.query.imprimir === "1",
    });
    const final = o.demo ? html.replace("<body>", `<body>${BANDA_DEMO}`) : html;
    return reply.type("text/html; charset=utf-8").header("Cache-Control", "private, no-store").send(final);
  });

  async function enviarPdf(id: string, reply: FastifyReply) {
    const r = await o.motor.almacen.obtener(id);
    if (!r) return reply.code(404).type("text/plain; charset=utf-8").send(ERRORES.reporteNoEncontrado);
    if (!(await o.motor.almacen.estaDesbloqueado(id))) return reply.redirect(`/r/${id}#desbloquear`);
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

  // ---------- Cuenta y acceso ----------

  app.post("/api/acceso", async (req, reply) => {
    const cuerpo = EntradaAcceso.safeParse(req.body);
    if (!cuerpo.success) return reply.code(400).send({ error: CUENTA.emailInvalido });
    if (!limitadorAcceso.permitir(req.ip)) return reply.code(429).send({ error: ERRORES.demasiadasSolicitudes });
    const t = await o.cuentas.crearEnlaceAcceso(cuerpo.data.email);
    const volver = encodeURIComponent(rutaInternaSegura(cuerpo.data.volver));
    const url = `${o.urlPublica}/entrar/${t}?volver=${volver}`;
    try {
      await o.correo.enviarEnlaceAcceso(cuerpo.data.email.trim().toLowerCase(), url);
    } catch {
      return reply.code(503).send({ error: "No pudimos enviar el correo. Intenta de nuevo en unos minutos." });
    }
    o.motor.analitica.evento("enlace_acceso_enviado");
    // Mismo mensaje exista o no la cuenta (no revela qué correos están registrados).
    return { ok: true, mensaje: CUENTA.enlaceEnviado, ...(o.demo ? { enlaceDemo: url } : {}) };
  });

  app.get<{ Params: { token: string }; Querystring: { volver?: string } }>("/entrar/:token", async (req, reply) => {
    const r = await o.cuentas.canjearEnlaceAcceso(req.params.token);
    if (!r) return reply.redirect("/cuenta?error=enlace");
    const sesion = await o.cuentas.crearSesion(r.usuario.id);
    if (r.nuevo) o.motor.analitica.evento("cuenta_creada");
    return reply
      .header("Set-Cookie", cookieSesion(sesion, cookieSegura))
      .header("Cache-Control", "no-store")
      .redirect(rutaInternaSegura(req.query.volver));
  });

  app.post("/api/salir", async (req, reply) => {
    const t = leerCookie(req.headers.cookie, NOMBRE_COOKIE);
    if (t) await o.cuentas.cerrarSesion(t);
    return reply.header("Set-Cookie", borrarCookie(cookieSegura)).send({ ok: true });
  });

  app.get("/api/cuenta", async (req, reply) => {
    const usuario = await usuarioActual(req);
    if (!usuario) return reply.code(401).send({ error: CUENTA.necesitasEntrar });
    return {
      email: usuario.email,
      saldo: await o.cuentas.saldo(usuario.id),
      reportes: await o.motor.almacen.deUsuario(usuario.id),
      pagosActivos: Boolean(o.pagos),
    };
  });

  app.post("/api/llaves", async (req, reply) => {
    const usuario = await usuarioActual(req);
    if (!usuario) return reply.code(401).send({ error: CUENTA.necesitasEntrar });
    await o.cuentas.revocarLlavesApi(usuario.id);
    const llave = await o.cuentas.crearLlaveApi(usuario.id);
    o.motor.analitica.evento("llave_api_creada");
    return { llave };
  });

  // ---------- Pagos ----------

  app.post("/api/checkout", async (req, reply) => {
    const usuario = await usuarioActual(req);
    if (!usuario) return reply.code(401).send({ error: CUENTA.necesitasEntrar });
    if (!o.pagos) return reply.code(503).send({ error: CUENTA.pagosNoConfigurados });
    const cuerpo = z.object({ paquete: z.string(), volver: z.string().max(200).optional() }).safeParse(req.body);
    const paquete = cuerpo.success ? paquetePorId(cuerpo.data.paquete) : undefined;
    if (!paquete || !cuerpo.success) return reply.code(400).send({ error: CUENTA.paqueteInvalido });
    const volver = rutaInternaSegura(cuerpo.data.volver);
    try {
      const url = await o.pagos.crearCheckout({
        usuario,
        paqueteId: paquete.id,
        urlExito: `${o.urlPublica}/cuenta?pago=exito&volver=${encodeURIComponent(volver)}`,
        urlCancelacion: `${o.urlPublica}/cuenta?pago=cancelado`,
      });
      o.motor.analitica.evento("checkout_iniciado", { paquete: paquete.id });
      return { url };
    } catch {
      return reply.code(502).send({ error: "No pudimos abrir la página de pago. Intenta de nuevo." });
    }
  });

  app.post("/webhooks/stripe", async (req, reply) => {
    if (!o.pagos) return reply.code(404).send();
    let evento;
    try {
      evento = o.pagos.interpretarWebhook(req.cuerpoCrudo ?? "", req.headers["stripe-signature"] as string | undefined);
    } catch {
      return reply.code(400).send({ error: "firma inválida" });
    }
    if (evento.tipo !== "pagado") return { recibido: true };
    const paquete = paquetePorId(evento.paqueteId);
    // El monto y la moneda deben coincidir con el catálogo: si no, no se acredita y se revisa a mano.
    if (!paquete || evento.moneda !== MONEDA || evento.montoCentavos !== paquete.precioCentavos) {
      o.motor.analitica.evento("pago_no_coincide", { paquete: evento.paqueteId });
      return { recibido: true };
    }
    const nuevo = await o.cuentas.acreditar(evento.usuarioId, paquete.creditos, `compra:${paquete.id}`, evento.referencia);
    if (nuevo) o.motor.analitica.evento("pago_acreditado", { paquete: paquete.id, centavos: paquete.precioCentavos });
    return { recibido: true };
  });

  if (o.demo && o.pagosSimulados) {
    const simulados = o.pagosSimulados;
    app.get<{ Params: { id: string } }>("/pago-simulado/:id", async (req, reply) => {
      const p = simulados.pendientes.get(req.params.id);
      if (!p) return reply.redirect("/cuenta?pago=cancelado");
      simulados.pendientes.delete(req.params.id);
      const paquete = paquetePorId(p.paqueteId)!;
      await o.cuentas.acreditar(p.usuarioId, paquete.creditos, `simulado:${paquete.id}`, `simulado:${req.params.id}`);
      return reply.redirect(p.urlExito.replace(o.urlPublica, ""));
    });
  }

  // ---------- API para empresas ----------

  app.get("/api/v1/saldo", async (req, reply) => {
    const usuario = await usuarioDeApi(req);
    if (!usuario) return reply.code(401).send({ error: CUENTA.llaveApiInvalida });
    return { creditos: await o.cuentas.saldo(usuario.id) };
  });

  app.post("/api/v1/reportes", async (req, reply) => {
    const usuario = await usuarioDeApi(req);
    if (!usuario) return reply.code(401).send({ error: CUENTA.llaveApiInvalida });
    if (!limitador.permitir(`api:${usuario.id}`)) return reply.code(429).send({ error: ERRORES.demasiadasSolicitudes });
    if ((await o.cuentas.saldo(usuario.id)) < 1) return reply.code(402).send({ error: CUENTA.sinCreditosApi });
    const cuerpo = EntradaReporte.safeParse(req.body);
    if (!cuerpo.success) return reply.code(400).send({ error: ERRORES.ubicacionFaltante });
    const giro = reconocerGiro(cuerpo.data.giro);
    if (!giro) return reply.code(422).send({ error: ERRORES.giroDesconocido(cuerpo.data.giro) });
    try {
      const reporte = await crearReporte(giro, cuerpo.data.ubicacion, cuerpo.data.lat, cuerpo.data.lng, usuario);
      // Se cobra solo si el reporte salió bien; si en el inter se acabó el saldo, no se entrega.
      if (!(await o.cuentas.cobrarReporteApi(usuario.id, reporte.id))) {
        return reply.code(402).send({ error: CUENTA.sinCreditosApi });
      }
      o.motor.analitica.evento("reporte_desbloqueado", { via: "api" });
      return reply.code(201).send({ ...vistaDe(reporte, true), url: `${o.urlPublica}/r/${reporte.id}` });
    } catch (e) {
      return manejarError(e, reply);
    }
  });

  // ---------- Páginas estáticas (lista fija: nada de rutas arbitrarias del disco) ----------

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

const BANDA_DEMO = `<div style="background:#7e1f69;color:#fff;text-align:center;padding:6px 12px;font:600 14px/1.4 "Plus Jakarta Sans",system-ui,sans-serif">Modo demostración: los negocios y la población son ficticios y los pagos no cobran.</div>`;

function manejarError(e: unknown, reply: FastifyReply) {
  if (e instanceof ErrorUbicacion) return reply.code(422).send({ error: e.message });
  if (e instanceof ErrorDirectorio) return reply.code(503).send({ error: ERRORES.directorioNoDisponible });
  console.error(JSON.stringify({ evento: "error_interno", tipo: e instanceof Error ? e.name : typeof e }));
  return reply.code(500).send({ error: "Algo salió mal de nuestro lado. Intenta de nuevo." });
}
