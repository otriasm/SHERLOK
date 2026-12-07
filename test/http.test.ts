import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { CorreoEnMemoria } from "../src/adapters/correo.js";
import { crearServidor, type OpcionesServidor } from "../src/http/servidor.js";
import type { GeneradorPdf } from "../src/ports.js";
import { esc } from "../src/web/reporte-html.js";
import { CENTRO, DirectorioFalso, GeocodificadorFalso, dependencias, negocio } from "./fakes.js";

const carpetaPublica = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public");

function servidor(parcial: Partial<OpcionesServidor> & { motor?: ReturnType<typeof dependencias> } = {}) {
  const motor = parcial.motor ?? dependencias();
  const correo = new CorreoEnMemoria();
  const app = crearServidor({
    motor,
    cuentas: motor.almacen,
    correo,
    pagos: null,
    geocodificador: new GeocodificadorFalso(),
    geocodificadorConfigurado: true,
    pdf: null,
    urlPublica: "https://sherlok.ejemplo",
    carpetaPublica,
    limitePorMinuto: 100,
    ...parcial,
  });
  return { app, motor, correo };
}

/** Entra con el enlace mágico y devuelve la cookie de sesión. */
export async function entrar(app: FastifyInstance, correo: CorreoEnMemoria, email = "ana@ejemplo.mx"): Promise<string> {
  await app.inject({ method: "POST", url: "/api/acceso", payload: { email } });
  const enlace = new URL(correo.ultimoPara(email)!);
  const r = await app.inject(enlace.pathname + enlace.search);
  return String(r.headers["set-cookie"]).split(";")[0]!;
}

describe("HTTP", () => {
  it("salud y catálogo de giros", async () => {
    const { app } = servidor();
    expect((await app.inject("/health")).json()).toEqual({ ok: true, demo: false });
    const giros = (await app.inject("/api/giros")).json() as { id: string }[];
    expect(giros.map((g) => g.id)).toContain("cafeteria");
  });

  it("sirve la landing, la calculadora y el comparador", async () => {
    const { app } = servidor();
    for (const ruta of ["/", "/calculadora", "/comparar", "/cuenta", "/privacidad", "/terminos"]) {
      const r = await app.inject(ruta);
      expect(r.statusCode).toBe(200);
      expect(r.headers["content-type"]).toMatch(/text\/html/);
    }
    expect((await app.inject("/estilos.css")).statusCode).toBe(200);
    expect((await app.inject("/../package.json")).statusCode).toBe(404);
  });

  it("crea un reporte y lo muestra en HTML y JSON", async () => {
    const { app } = servidor();
    const r = await app.inject({ method: "POST", url: "/api/reportes", payload: { giro: "cafetería", ubicacion: "Calle Ficticia 123" } });
    expect(r.statusCode).toBe(201);
    const { id, url } = r.json() as { id: string; url: string };
    expect(url).toBe(`/r/${id}`);

    const html = await app.inject(url);
    expect(html.statusCode).toBe(200);
    expect(html.body).toContain("Cafetería en Calle Ficticia 123, Roma Norte, CDMX");
    expect(html.body).toContain("wa.me");
    expect((await app.inject(`/api/reportes/${id}`)).json()).toMatchObject({ id });
  });

  it("explica errores de giro, ubicación y reporte inexistente", async () => {
    const { app } = servidor();
    const giro = await app.inject({ method: "POST", url: "/api/reportes", payload: { giro: "nave espacial", ubicacion: "x" } });
    expect(giro.statusCode).toBe(422);
    expect(giro.json().error).toMatch(/No reconocí el giro/);
    const fuera = await app.inject({ method: "POST", url: "/api/reportes", payload: { giro: "cafe", ubicacion: "40.4,-3.7" } });
    expect(fuera.statusCode).toBe(422);
    expect((await app.inject("/r/noexiste")).statusCode).toBe(404);
  });

  it("responde 503 si el DENUE no está disponible", async () => {
    const directorio = new DirectorioFalso([]);
    directorio.falla = true;
    const { app } = servidor({ motor: dependencias({ directorio }) });
    const r = await app.inject({ method: "POST", url: "/api/reportes", payload: { giro: "cafe", lat: CENTRO.lat, lng: CENTRO.lng } });
    expect(r.statusCode).toBe(503);
  });

  it("escapa nombres del DENUE en el HTML", async () => {
    const malicioso = negocio("Cafeterías, fuentes de sodas", 100, 0, '<script>alert("x")</script>');
    const { app, correo } = servidor({ motor: dependencias({ directorio: new DirectorioFalso([malicioso]) }) });
    const { url, id } = (await app.inject({ method: "POST", url: "/api/reportes", payload: { giro: "cafe", ubicacion: "19.4194,-99.1617" } })).json() as {
      url: string;
      id: string;
    };
    const cookie = await entrar(app, correo);
    await app.inject({ method: "POST", url: `/api/reportes/${id}/desbloquear`, headers: { cookie }, payload: {} });
    const html = (await app.inject(url)).body;
    expect(html).not.toContain('<script>alert("x")</script>');
    expect(html).toContain(esc('<script>alert("x")</script>'));
  });

  it("compara ubicaciones y las ordena por puntaje", async () => {
    const { app } = servidor();
    const r = await app.inject({
      method: "POST",
      url: "/api/comparar",
      payload: { giro: "cafe", ubicaciones: ["19.4194,-99.1617", "19.4300,-99.1500"] },
    });
    expect(r.statusCode).toBe(200);
    const { ranking } = r.json() as { ranking: { puntaje: number }[] };
    expect(ranking).toHaveLength(2);
    expect(ranking[0]!.puntaje).toBeGreaterThanOrEqual(ranking[1]!.puntaje);
    expect((await app.inject({ method: "POST", url: "/api/comparar", payload: { giro: "cafe", ubicaciones: ["x"] } })).statusCode).toBe(400);
  });

  it("calculadora por API", async () => {
    const { app } = servidor();
    const r = await app.inject({
      method: "POST",
      url: "/api/calculadora",
      payload: { inversionInicial: 100_000, costosFijosMensuales: 30_000, ticketPromedio: 100, costoVariablePorTicket: 40, diasAbiertosAlMes: 25 },
    });
    expect(r.json()).toMatchObject({ clientesEquilibrioDia: 20 });
  });

  it("PDF: solo para reportes desbloqueados; 501 sin generador", async () => {
    const crear = async (app: FastifyInstance) =>
      ((await app.inject({ method: "POST", url: "/api/reportes", payload: { giro: "cafe", ubicacion: "19.4194,-99.1617" } })).json() as { id: string }).id;

    const sin = servidor();
    const id = await crear(sin.app);
    expect((await sin.app.inject(`/r/${id}.pdf`)).statusCode).toBe(302); // bloqueado: manda a desbloquear
    const cookieSin = await entrar(sin.app, sin.correo);
    await sin.app.inject({ method: "POST", url: `/api/reportes/${id}/desbloquear`, headers: { cookie: cookieSin }, payload: {} });
    expect((await sin.app.inject(`/r/${id}.pdf`)).statusCode).toBe(501);

    const urls: string[] = [];
    const pdf: GeneradorPdf = { pdfDe: async (u) => (urls.push(u), Buffer.from("%PDF-1.7")) };
    const con = servidor({ pdf });
    const nuevo = { id: await crear(con.app) };
    const cookie = await entrar(con.app, con.correo);
    await con.app.inject({ method: "POST", url: `/api/reportes/${nuevo.id}/desbloquear`, headers: { cookie }, payload: {} });
    const r = await con.app.inject(`/r/${nuevo.id}.pdf`);
    expect(r.statusCode).toBe(200);
    expect(r.headers["content-type"]).toBe("application/pdf");
    expect(urls[0]).toBe(`https://sherlok.ejemplo/r/${nuevo.id}`);
  });

  it("limita solicitudes por IP", async () => {
    const { app } = servidor({ limitePorMinuto: 1 });
    const pedir = () => app.inject({ method: "POST", url: "/api/reportes", payload: { giro: "cafe", ubicacion: "19.4194,-99.1617" } });
    expect((await pedir()).statusCode).toBe(201);
    expect((await pedir()).statusCode).toBe(429);
  });

  it("en modo demo muestra la banda de aviso", async () => {
    const { app } = servidor({ demo: true });
    expect((await app.inject("/")).body).toContain("Modo demostración");
  });
});
