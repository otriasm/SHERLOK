import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { CorreoEnMemoria } from "../src/adapters/correo.js";
import { PagosSimulados } from "../src/adapters/pagos-simulados.js";
import { AlmacenSqlite } from "../src/adapters/sqlite.js";
import { firmarStripe, PagosStripe, verificarFirmaStripe } from "../src/adapters/stripe.js";
import { vistaDe } from "../src/domain/acceso.js";
import { PAQUETES, paquetePorId } from "../src/domain/planes.js";
import { reconocerGiro } from "../src/domain/giros.js";
import { cookieSesion } from "../src/http/cookies.js";
import { crearServidor, rutaInternaSegura, type OpcionesServidor } from "../src/http/servidor.js";
import { generarReporte } from "../src/report/motor.js";
import { CENTRO, dependencias, GeocodificadorFalso } from "./fakes.js";

const carpetaPublica = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public");
const SECRETO = "whsec_prueba";

function montar(parcial: Partial<OpcionesServidor> = {}) {
  const motor = dependencias();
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
  const crearReporte = async () =>
    ((await app.inject({ method: "POST", url: "/api/reportes", payload: { giro: "cafe", ubicacion: "19.4194,-99.1617" } })).json() as { id: string }).id;
  const entrar = async (email = "ana@ejemplo.mx") => {
    await app.inject({ method: "POST", url: "/api/acceso", payload: { email } });
    const enlace = new URL(correo.ultimoPara(email)!);
    const r = await app.inject(enlace.pathname + enlace.search);
    return String(r.headers["set-cookie"]).split(";")[0]!;
  };
  return { app, motor, correo, crearReporte, entrar };
}

describe("reporte básico vs completo", () => {
  it("el básico NO incluye nombres de competidores ni detalle, ni en HTML ni en JSON", async () => {
    const { app, crearReporte } = montar();
    const id = await crearReporte();
    const html = (await app.inject(`/r/${id}`)).body;
    const json = (await app.inject(`/api/reportes/${id}`)).body;
    for (const texto of [html, json]) {
      expect(texto).not.toContain("Café Uno");
      expect(texto).not.toContain("Escuela Ficticia");
    }
    expect(html).toContain("Desbloquear · 1 crédito");
    expect(JSON.parse(json)).toMatchObject({ completo: false, hechos: { competencia: { en1km: 3, cercanos: [] } } });
  });

  it("vistaDe deja intactas las cifras clave y quita el detalle", async () => {
    const d = dependencias();
    const r = await generarReporte({ giro: reconocerGiro("cafe")!, ubicacion: CENTRO, direccion: "x" }, d);
    const v = vistaDe(r, false);
    expect(v.hechos.puntaje).toEqual(r.hechos.puntaje);
    expect(v.hechos.poblacion).toEqual(r.hechos.poblacion);
    expect(v.hechos.oportunidades).toEqual([]);
    expect(v.narrativa.siguientesPasos).toEqual([]);
    expect(vistaDe(r, true).hechos).toEqual(r.hechos);
  });
});

describe("cuenta, créditos y desbloqueo", () => {
  it("cuenta nueva trae 1 crédito; desbloquear gasta 1; sin saldo responde 402", async () => {
    const { app, crearReporte, entrar } = montar();
    const [a, b] = [await crearReporte(), await crearReporte()];
    expect((await app.inject({ method: "POST", url: `/api/reportes/${a}/desbloquear`, payload: {} })).statusCode).toBe(401);

    const cookie = await entrar();
    expect((await app.inject({ url: "/api/cuenta", headers: { cookie } })).json()).toMatchObject({ email: "ana@ejemplo.mx", saldo: 1 });

    const r1 = await app.inject({ method: "POST", url: `/api/reportes/${a}/desbloquear`, headers: { cookie }, payload: {} });
    expect(r1.json()).toMatchObject({ resultado: "desbloqueado", saldo: 0 });
    expect((await app.inject(`/r/${a}`)).body).toContain("Café Uno");

    // Volver a desbloquear el mismo no cobra; otro sin saldo da 402.
    expect((await app.inject({ method: "POST", url: `/api/reportes/${a}/desbloquear`, headers: { cookie }, payload: {} })).json()).toMatchObject({
      resultado: "ya_estaba",
      saldo: 0,
    });
    expect((await app.inject({ method: "POST", url: `/api/reportes/${b}/desbloquear`, headers: { cookie }, payload: {} })).statusCode).toBe(402);
  });

  it("el enlace mágico es de un solo uso y no revela si el correo existe", async () => {
    const { app, correo } = montar();
    const r1 = await app.inject({ method: "POST", url: "/api/acceso", payload: { email: "Ana@Ejemplo.mx " } });
    expect(r1.json()).toEqual({ ok: true, mensaje: expect.any(String) });
    const enlace = new URL(correo.ultimoPara("ana@ejemplo.mx")!);
    expect((await app.inject(enlace.pathname + enlace.search)).headers["set-cookie"]).toMatch(/HttpOnly; SameSite=Lax/);
    const segunda = await app.inject(enlace.pathname + enlace.search);
    expect(segunda.headers.location).toBe("/cuenta?error=enlace");
    expect(segunda.headers["set-cookie"]).toBeUndefined();
    expect((await app.inject({ method: "POST", url: "/api/acceso", payload: { email: "no-es-correo" } })).statusCode).toBe(400);
  });

  it("el enlace vence a los 15 minutos", async () => {
    let t = new Date("2026-11-30T12:00:00Z");
    const almacen = new AlmacenSqlite({ archivo: ":memory:", ahora: () => t });
    const token = await almacen.crearEnlaceAcceso("ana@ejemplo.mx");
    t = new Date("2026-11-30T12:16:00Z");
    expect(await almacen.canjearEnlaceAcceso(token)).toBeNull();
  });

  it("los créditos de bienvenida se dan una sola vez por cuenta", async () => {
    const almacen = new AlmacenSqlite({ archivo: ":memory:", creditosBienvenida: 1 });
    const primera = await almacen.canjearEnlaceAcceso(await almacen.crearEnlaceAcceso("ana@ejemplo.mx"));
    const segunda = await almacen.canjearEnlaceAcceso(await almacen.crearEnlaceAcceso("ana@ejemplo.mx"));
    expect(primera?.nuevo).toBe(true);
    expect(segunda?.nuevo).toBe(false);
    expect(await almacen.saldo(primera!.usuario.id)).toBe(1);
  });

  it("acreditar es idempotente por referencia", async () => {
    const almacen = new AlmacenSqlite({ archivo: ":memory:", creditosBienvenida: 0 });
    const { usuario } = (await almacen.canjearEnlaceAcceso(await almacen.crearEnlaceAcceso("ana@ejemplo.mx")))!;
    expect(await almacen.acreditar(usuario.id, 3, "compra", "stripe:cs_1")).toBe(true);
    expect(await almacen.acreditar(usuario.id, 3, "compra", "stripe:cs_1")).toBe(false);
    expect(await almacen.saldo(usuario.id)).toBe(3);
  });

  it("la sesión se cierra y la cookie se borra", async () => {
    const { app, entrar } = montar();
    const cookie = await entrar();
    const r = await app.inject({ method: "POST", url: "/api/salir", headers: { cookie }, payload: {} });
    expect(r.headers["set-cookie"]).toMatch(/Max-Age=0/);
    expect((await app.inject({ url: "/api/cuenta", headers: { cookie } })).statusCode).toBe(401);
  });

  it("solo redirige a rutas internas después de entrar", () => {
    expect(rutaInternaSegura("/r/abc")).toBe("/r/abc");
    expect(rutaInternaSegura("//malo.com")).toBe("/cuenta");
    expect(rutaInternaSegura("https://malo.com")).toBe("/cuenta");
    expect(rutaInternaSegura("/\\malo.com")).toBe("/cuenta");
    expect(cookieSesion("x", true)).toMatch(/; Secure$/);
  });

  it("la base de datos persiste en archivo entre reinicios", async () => {
    const archivo = path.join(fileURLToPath(new URL(".", import.meta.url)), `../node_modules/.tmp-prueba-${process.pid}.db`);
    const a = new AlmacenSqlite({ archivo });
    const { usuario } = (await a.canjearEnlaceAcceso(await a.crearEnlaceAcceso("ana@ejemplo.mx")))!;
    a.cerrar();
    const b = new AlmacenSqlite({ archivo });
    expect(await b.saldo(usuario.id)).toBe(1);
    b.cerrar();
    const { rmSync } = await import("node:fs");
    for (const sufijo of ["", "-wal", "-shm"]) rmSync(archivo + sufijo, { force: true });
  });
});

describe("pagos con Stripe", () => {
  const evento = (tipo: string, sesion: Record<string, unknown>) =>
    JSON.stringify({ id: `evt_${Math.random()}`, type: tipo, data: { object: { id: "cs_test_1", currency: "mxn", ...sesion } } });
  const firmar = (cuerpo: string, t = Math.floor(Date.now() / 1000)) => `t=${t},v1=${firmarStripe(cuerpo, SECRETO, t)}`;

  async function conStripe() {
    const fetchFalso = vi.fn(async (_u: string | URL | Request, _init?: RequestInit) => new Response(JSON.stringify({ url: "https://checkout.stripe.com/c/pay/cs_test_1" })));
    const pagos = new PagosStripe({ llaveSecreta: "sk_test_x", secretoWebhook: SECRETO, fetch: fetchFalso as unknown as typeof fetch });
    const m = montar({ pagos });
    const cookie = await m.entrar();
    const usuarioId = ((await m.motor.almacen.usuarioDeSesion(decodeURIComponent(cookie.split("=")[1]!)))!).id;
    return { ...m, cookie, usuarioId, fetchFalso };
  }

  it("crea el checkout con precio, moneda, OXXO y metadatos del usuario", async () => {
    const { app, cookie, usuarioId, fetchFalso } = await conStripe();
    const r = await app.inject({ method: "POST", url: "/api/checkout", headers: { cookie }, payload: { paquete: "tres", volver: "/r/abc" } });
    expect(r.json()).toEqual({ url: "https://checkout.stripe.com/c/pay/cs_test_1" });
    const cuerpo = new URLSearchParams(String(fetchFalso.mock.calls[0]?.[1]?.body));
    expect(cuerpo.get("line_items[0][price_data][unit_amount]")).toBe(String(paquetePorId("tres")!.precioCentavos));
    expect(cuerpo.get("line_items[0][price_data][currency]")).toBe("mxn");
    expect(cuerpo.get("payment_method_types[1]")).toBe("oxxo");
    expect(cuerpo.get("metadata[usuario_id]")).toBe(usuarioId);
    expect(cuerpo.get("success_url")).toContain(encodeURIComponent("/r/abc"));
    expect((await app.inject({ method: "POST", url: "/api/checkout", payload: { paquete: "tres" } })).statusCode).toBe(401);
    expect((await app.inject({ method: "POST", url: "/api/checkout", headers: { cookie }, payload: { paquete: "gratis" } })).statusCode).toBe(400);
  });

  it("el webhook firmado acredita una sola vez aunque lleguen los dos eventos (tarjeta u OXXO)", async () => {
    const { app, motor, usuarioId } = await conStripe();
    const paquete = paquetePorId("tres")!;
    const sesion = { payment_status: "paid", amount_total: paquete.precioCentavos, metadata: { usuario_id: usuarioId, paquete: "tres" } };
    for (const tipo of ["checkout.session.completed", "checkout.session.async_payment_succeeded"]) {
      const cuerpo = evento(tipo, sesion);
      const r = await app.inject({
        method: "POST",
        url: "/webhooks/stripe",
        headers: { "content-type": "application/json", "stripe-signature": firmar(cuerpo) },
        payload: cuerpo,
      });
      expect(r.statusCode).toBe(200);
    }
    expect(await motor.almacen.saldo(usuarioId)).toBe(1 + paquete.creditos); // bienvenida + compra
    expect(motor.analitica.eventos.filter((e) => e.nombre === "pago_acreditado")).toHaveLength(1);
  });

  it("OXXO pendiente no acredita; firma inválida da 400; monto distinto no acredita", async () => {
    const { app, motor, usuarioId } = await conStripe();
    const enviar = (cuerpo: string, firma: string) =>
      app.inject({ method: "POST", url: "/webhooks/stripe", headers: { "content-type": "application/json", "stripe-signature": firma }, payload: cuerpo });

    const pendiente = evento("checkout.session.completed", { payment_status: "unpaid", amount_total: 59900, metadata: { usuario_id: usuarioId, paquete: "tres" } });
    expect((await enviar(pendiente, firmar(pendiente))).statusCode).toBe(200);

    const falso = evento("checkout.session.completed", { payment_status: "paid", amount_total: 59900, metadata: { usuario_id: usuarioId, paquete: "tres" } });
    expect((await enviar(falso, "t=1,v1=abc")).statusCode).toBe(400);
    expect((await enviar(falso, firmar(falso, Math.floor(Date.now() / 1000) - 3600))).statusCode).toBe(400);

    const barato = evento("checkout.session.completed", { payment_status: "paid", amount_total: 100, metadata: { usuario_id: usuarioId, paquete: "diez" } });
    expect((await enviar(barato, firmar(barato))).statusCode).toBe(200);

    expect(await motor.almacen.saldo(usuarioId)).toBe(1); // solo la bienvenida
    expect(motor.analitica.eventos.some((e) => e.nombre === "pago_no_coincide")).toBe(true);
  });

  it("verifica la firma con comparación en tiempo constante", () => {
    const t = 1_800_000_000;
    expect(() => verificarFirmaStripe("{}", `t=${t},v1=${firmarStripe("{}", SECRETO, t)}`, SECRETO, t * 1000)).not.toThrow();
    expect(() => verificarFirmaStripe("{ }", `t=${t},v1=${firmarStripe("{}", SECRETO, t)}`, SECRETO, t * 1000)).toThrow();
    expect(() => verificarFirmaStripe("{}", undefined, SECRETO, t * 1000)).toThrow();
  });

  it("sin pagos configurados, el checkout responde 503 con mensaje claro", async () => {
    const { app, entrar } = montar();
    const cookie = await entrar();
    const r = await app.inject({ method: "POST", url: "/api/checkout", headers: { cookie }, payload: { paquete: "uno" } });
    expect(r.statusCode).toBe(503);
    expect((await app.inject("/api/planes")).json()).toMatchObject({ pagosActivos: false, paquetes: PAQUETES });
  });

  it("en modo demo, el pago simulado acredita sin cobrar", async () => {
    const pagosSimulados = new PagosSimulados();
    const { app, entrar, motor } = montar({ pagos: pagosSimulados, pagosSimulados, demo: true });
    const cookie = await entrar();
    const { url } = (await app.inject({ method: "POST", url: "/api/checkout", headers: { cookie }, payload: { paquete: "diez" } })).json() as { url: string };
    const r = await app.inject(url);
    expect(r.headers.location).toMatch(/^\/cuenta\?pago=exito/);
    const { saldo } = (await app.inject({ url: "/api/cuenta", headers: { cookie } })).json() as { saldo: number };
    expect(saldo).toBe(11);
    expect((await app.inject(url)).headers.location).toBe("/cuenta?pago=cancelado"); // no se reutiliza
    expect(motor.analitica.eventos.some((e) => e.nombre === "checkout_iniciado")).toBe(true);
  });

  it("fuera del modo demo no existe la ruta de pago simulado", async () => {
    const { app } = montar({ pagos: new PagosSimulados(), pagosSimulados: new PagosSimulados(), demo: false });
    expect((await app.inject("/pago-simulado/x")).statusCode).toBe(404);
  });
});

describe("API para empresas", () => {
  it("con llave y saldo entrega el reporte completo y cobra 1 crédito", async () => {
    const { app, entrar } = montar();
    const cookie = await entrar();
    const { llave } = (await app.inject({ method: "POST", url: "/api/llaves", headers: { cookie }, payload: {} })).json() as { llave: string };
    expect(llave).toMatch(/^sk_sherlok_/);
    const auth = { authorization: `Bearer ${llave}` };

    expect((await app.inject({ url: "/api/v1/saldo", headers: auth })).json()).toEqual({ creditos: 1 });
    const r = await app.inject({ method: "POST", url: "/api/v1/reportes", headers: auth, payload: { giro: "cafe", lat: CENTRO.lat, lng: CENTRO.lng } });
    expect(r.statusCode).toBe(201);
    const cuerpo = r.json() as { completo: boolean; hechos: { competencia: { cercanos: { nombre: string }[] } }; url: string };
    expect(cuerpo.completo).toBe(true);
    expect(cuerpo.hechos.competencia.cercanos[0]?.nombre).toBe("Café Uno");
    expect(cuerpo.url).toMatch(/^https:\/\/sherlok\.ejemplo\/r\//);

    // Sin saldo: 402 y no se genera reporte.
    expect((await app.inject({ method: "POST", url: "/api/v1/reportes", headers: auth, payload: { giro: "cafe", lat: CENTRO.lat, lng: CENTRO.lng } })).statusCode).toBe(402);
    // El reporte hecho por API aparece en "Mis reportes" como completo.
    const cuenta = (await app.inject({ url: "/api/cuenta", headers: { cookie } })).json() as { reportes: { completo: boolean }[] };
    expect(cuenta.reportes).toEqual([expect.objectContaining({ completo: true })]);
  });

  it("rechaza llaves inválidas y las anteriores al regenerar", async () => {
    const { app, entrar } = montar();
    const cookie = await entrar();
    const vieja = ((await app.inject({ method: "POST", url: "/api/llaves", headers: { cookie }, payload: {} })).json() as { llave: string }).llave;
    await app.inject({ method: "POST", url: "/api/llaves", headers: { cookie }, payload: {} });
    expect((await app.inject({ url: "/api/v1/saldo", headers: { authorization: `Bearer ${vieja}` } })).statusCode).toBe(401);
    expect((await app.inject({ url: "/api/v1/saldo", headers: { authorization: "Bearer sk_sherlok_inventada" } })).statusCode).toBe(401);
    expect((await app.inject({ url: "/api/v1/saldo" })).statusCode).toBe(401);
  });
});

describe("correo no configurado", () => {
  it("no dice que mandó el enlace si no hay proveedor de correo", async () => {
    const { CorreoNoConfigurado } = await import("../src/adapters/correo.js");
    const { app } = montar({ correo: new CorreoNoConfigurado() });
    const r = await app.inject({ method: "POST", url: "/api/acceso", payload: { email: "ana@ejemplo.mx" } });
    expect(r.statusCode).toBe(503);
  });
});
