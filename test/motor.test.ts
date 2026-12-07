import { describe, expect, it } from "vitest";
import { reconocerGiro } from "../src/domain/giros.js";
import { ErrorDirectorio, calcularHechos, generarReporte } from "../src/report/motor.js";
import { ErrorUbicacion, resolverUbicacion } from "../src/report/ubicacion.js";
import { CENTRO, CensoFalso, DirectorioFalso, GeocodificadorFalso, dependencias, negociosDeEjemplo, puntoA } from "./fakes.js";

const cafe = reconocerGiro("cafetería")!;
const solicitud = { giro: cafe, ubicacion: CENTRO, direccion: "Calle Ficticia 123, Roma Norte, CDMX" };

describe("motor de reportes", () => {
  it("cuenta competencia a 1 km y de 1 a 2 km, sin duplicados", async () => {
    const h = await calcularHechos(solicitud, dependencias());
    expect(h.competencia.en1km).toBe(3);
    expect(h.competencia.en1a2km).toBe(4);
    expect(h.competencia.cercanos[0]?.nombre).toBe("Café Uno");
    expect(h.competencia.cercanos.map((c) => c.distanciaM)).toEqual(
      [...h.competencia.cercanos.map((c) => c.distanciaM)].sort((a, b) => a - b),
    );
  });

  it("consulta todo a 1 km y la competencia a 2 km por la palabra de su clase, en paralelo", async () => {
    const directorio = new DirectorioFalso(negociosDeEjemplo());
    await calcularHechos(solicitud, dependencias({ directorio }));
    expect(directorio.llamadas).toEqual([
      { radioM: 1_000, condicion: "todos" },
      { radioM: 2_000, condicion: "cafeterias" },
    ]);
  });

  it("encuentra generadores relevantes para el giro", async () => {
    const h = await calcularHechos(solicitud, dependencias());
    const tipos = h.generadores.porTipo.map((g) => g.tipo);
    expect(tipos).toEqual(expect.arrayContaining(["educacion", "oficinas", "salud"]));
    expect(h.generadores.relevantes).toBe(5); // 2 escuelas + 2 oficinas + 1 hospital
  });

  it("calcula población, NSE, oportunidades y puntaje", async () => {
    const h = await calcularHechos(solicitud, dependencias());
    expect(h.poblacion?.poblacion).toBe(25_000);
    expect(h.nse?.banda).toBeDefined();
    expect(h.competencia.habitantesPorCompetidor).toBe(6_250); // 25,000 / (3 + 1)
    expect(h.oportunidades.length).toBe(5);
    expect(h.oportunidades.find((o) => o.giroId === "cafeteria")).toBeUndefined();
    expect(["avanzar", "negociar", "buscar_otra_zona"]).toContain(h.puntaje.veredicto);
    expect(h.isocrona?.minutos).toEqual([5, 10, 15]);
    expect(h.fuentes.join(" ")).toMatch(/DENUE/);
  });

  it("sin censo sigue funcionando con confianza menor", async () => {
    const h = await calcularHechos(solicitud, dependencias({ censo: new CensoFalso(null) }));
    expect(h.poblacion).toBeNull();
    expect(h.nse).toBeNull();
    expect(h.puntaje.confianza).toBe("baja");
  });

  it("si el DENUE falla, lanza ErrorDirectorio", async () => {
    const directorio = new DirectorioFalso([]);
    directorio.falla = true;
    await expect(calcularHechos(solicitud, dependencias({ directorio }))).rejects.toBeInstanceOf(ErrorDirectorio);
  });

  it("no acepta cero negocios en una zona poblada (respuesta vacía falsa del DENUE)", async () => {
    const vacio = dependencias({ directorio: new DirectorioFalso([]) });
    await expect(calcularHechos(solicitud, vacio)).rejects.toBeInstanceOf(ErrorDirectorio);
    // Sin población registrada (p. ej. zona rural o sin censo) sí puede no haber negocios.
    const rural = dependencias({ directorio: new DirectorioFalso([]), censo: new CensoFalso(null) });
    expect((await calcularHechos(solicitud, rural)).competencia.en1km).toBe(0);
  });

  it("guarda el reporte y registra analítica sin datos personales", async () => {
    const d = dependencias();
    const r = await generarReporte(solicitud, d);
    expect(r.id).toBe("rep1");
    expect(await d.almacen.obtener("rep1")).toEqual(r);
    const evento = d.analitica.eventos.find((e) => e.nombre === "reporte_generado");
    expect(evento?.propiedades).toMatchObject({ giro: "cafeteria", redaccion: "plantilla" });
    expect(JSON.stringify(evento)).not.toMatch(/Ficticia|19\.41|-99\.16/);
  });
});

describe("resolver ubicación", () => {
  const geo = new GeocodificadorFalso();

  it("acepta coordenadas directas", async () => {
    const r = await resolverUbicacion({ lat: CENTRO.lat, lng: CENTRO.lng }, geo, false);
    expect(r.ubicacion).toEqual(CENTRO);
    expect(r.direccion).toBe("Dirección ficticia, CDMX");
  });

  it("acepta texto con coordenadas y enlaces de Maps sin geocodificador", async () => {
    expect((await resolverUbicacion({ texto: "19.4194,-99.1617" }, geo, false)).ubicacion).toEqual(CENTRO);
    expect((await resolverUbicacion({ texto: "https://maps.app.goo.gl/abc" }, geo, false)).ubicacion).toEqual(CENTRO);
  });

  it("geocodifica direcciones escritas cuando hay geocodificador", async () => {
    const r = await resolverUbicacion({ texto: "Calle Ficticia 123" }, geo, true);
    expect(r.direccion).toBe("Calle Ficticia 123, Roma Norte, CDMX");
  });

  it("explica qué falta cuando no hay geocodificador o la ubicación está fuera de México", async () => {
    await expect(resolverUbicacion({ texto: "Calle Ficticia 123" }, geo, false)).rejects.toThrow(/Google Maps/);
    await expect(resolverUbicacion({ texto: "40.4,-3.7" }, geo, false)).rejects.toBeInstanceOf(ErrorUbicacion);
    await expect(resolverUbicacion({ texto: "" }, geo, false)).rejects.toThrow(/dirección/);
  });
});

describe("nombre de la zona sin geocodificador", () => {
  it("usa la colonia más común entre los negocios cercanos", async () => {
    const { nombreDeZona } = await import("../src/report/motor.js");
    const conColonia = (colonia: string, m: number, ang: number) => ({ ...negociosDeEjemplo()[0]!, colonia, ubicacion: puntoA(m, ang) });
    const negocios = [conColonia("ROMA NORTE", 50, 0), conColonia("COLONIA ROMA NORTE", 80, 90), conColonia("ROMA NORTE", 120, 180), conColonia("CONDESA", 60, 270)];
    expect(nombreDeZona(CENTRO, negocios)).toBe("Col. Roma Norte (zona aproximada)");
    expect(nombreDeZona(CENTRO, [conColonia("POLANCO II SECCION", 50, 0)])).toBe("Col. Polanco II Seccion (zona aproximada)");
    expect(nombreDeZona(CENTRO, [conColonia("LEJANA", 5_000, 0)])).toBeNull();
    expect(nombreDeZona(CENTRO, [])).toBeNull();
  });
});

describe("búsqueda por nombre de negocio", () => {
  it("no cuenta al propio negocio como su competencia", async () => {
    const negocios = negociosDeEjemplo();
    const propio = negocios.find((n) => n.nombre === "Café Uno")!;
    const sin = await calcularHechos({ ...solicitud, excluirId: propio.id }, dependencias({ directorio: new DirectorioFalso(negocios) }));
    const con = await calcularHechos(solicitud, dependencias({ directorio: new DirectorioFalso(negocios) }));
    expect(sin.competencia.en1km).toBe(con.competencia.en1km - 1);
    expect(sin.competencia.cercanos.some((c) => c.nombre === "Café Uno")).toBe(false);
  });
});

describe("enlaces de Google Maps sin coordenadas (compartidos desde el teléfono)", () => {
  const largo =
    "https://maps.google.com/?q=Manos+de+Tierra.+Taller+de+cer%C3%A1mica,+Blvrd.+Interlomas+5,+Centro+Urbano,+San+Fernando,+52786+Mexico,+M%C3%A9x.&ftid=0x85d2:0xf124&entry=gps";

  it("saca el texto del enlace y arma variantes de lo preciso a lo general", async () => {
    const { textoDeEnlaceMaps } = await import("../src/domain/geo.js");
    const { variantesDeDireccion, nombreDelLugar } = await import("../src/domain/direcciones.js");
    const texto = textoDeEnlaceMaps(largo)!;
    expect(texto).toBe("Manos de Tierra. Taller de cerámica, Blvrd. Interlomas 5, Centro Urbano, San Fernando, 52786 Mexico, Méx.");
    expect(nombreDelLugar(texto)).toBe("Manos de Tierra. Taller de cerámica");
    expect(variantesDeDireccion(texto).map((v) => v.texto)).toEqual([
      texto,
      "Boulevard Interlomas 5, Centro Urbano, San Fernando, 52786, Estado de México",
      "Boulevard Interlomas 5, 52786",
      "Boulevard Interlomas 5, 52786, Estado de México",
      "52786, Estado de México",
    ]);
    expect(textoDeEnlaceMaps("https://www.google.com/maps/place/Parque+M%C3%A9xico/@19.41,-99.17,17z")).toBe("Parque México");
    expect(textoDeEnlaceMaps("https://maps.google.com/?q=19.41,-99.17")).toBeNull();
  });

  it("resuelve el enlace corto con el texto y avisa si la ubicación es aproximada", async () => {
    const consultas: string[] = [];
    const geo = {
      expandirEnlace: async () => largo,
      direccionDe: async () => null,
      // Solo encuentra el código postal (como pasa a veces con los buscadores gratuitos).
      geocodificar: async (t: string) => (consultas.push(t), t.startsWith("52786") ? { ubicacion: { lat: 19.4029, lng: -99.2691 }, direccion: "52786, Huixquilucan" } : null),
    };
    const r = await resolverUbicacion({ texto: "https://maps.app.goo.gl/Lhc89bq6yocCBNZs7?g_st=ic" }, geo, true);
    expect(r.ubicacion).toEqual({ lat: 19.4029, lng: -99.2691 });
    expect(r.direccion).toBe("Manos de Tierra. Taller de cerámica (ubicación aproximada)");
    expect(consultas).toHaveLength(5);
  });
});
