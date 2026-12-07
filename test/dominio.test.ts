import { describe, expect, it } from "vitest";
import { calcular } from "../src/domain/calculadora.js";
import {
  areaKm2,
  coordenadasDeEnlaceMaps,
  distanciaMetros,
  esEnlaceMaps,
  estaEnMexico,
  parsearCoordenadas,
} from "../src/domain/geo.js";
import { GIROS, esCompetencia, reconocerGiro, tipoGenerador } from "../src/domain/giros.js";
import { bandaNse, calcularNse } from "../src/domain/nse.js";
import { calcularPuntaje, saturacionRelativa, veredictoPara } from "../src/domain/puntaje.js";
import { normalizar } from "../src/domain/texto.js";
import { cifrasNoRespaldadas, extraerNumeros } from "../src/domain/verificacion.js";
import { CENTRO, puntoA } from "./fakes.js";

describe("geo", () => {
  it("mide distancias con haversine", () => {
    expect(distanciaMetros(CENTRO, puntoA(1_000))).toBeCloseTo(1_000, -1);
    expect(distanciaMetros(CENTRO, CENTRO)).toBe(0);
  });

  it("calcula áreas de círculo y anillo", () => {
    expect(areaKm2(1_000)).toBeCloseTo(Math.PI, 5);
    expect(areaKm2(2_000, 1_000)).toBeCloseTo(3 * Math.PI, 5);
  });

  it("lee coordenadas sueltas", () => {
    expect(parsearCoordenadas("19.4194, -99.1617")).toEqual({ lat: 19.4194, lng: -99.1617 });
    expect(parsearCoordenadas("hola")).toBeNull();
    expect(parsearCoordenadas("199,-99")).toBeNull();
  });

  it("lee coordenadas de enlaces de Google Maps, prefiriendo el pin exacto", () => {
    expect(coordenadasDeEnlaceMaps("https://www.google.com/maps/@19.41,-99.16,17z")).toEqual({ lat: 19.41, lng: -99.16 });
    expect(
      coordenadasDeEnlaceMaps("https://www.google.com/maps/place/Cafe/@19.40,-99.10,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d19.4194!4d-99.1617"),
    ).toEqual({ lat: 19.4194, lng: -99.1617 });
    expect(coordenadasDeEnlaceMaps("https://maps.google.com/?q=19.5,-99.2")).toEqual({ lat: 19.5, lng: -99.2 });
    expect(coordenadasDeEnlaceMaps("https://maps.app.goo.gl/abc123")).toBeNull();
  });

  it("reconoce enlaces de Maps y ubicaciones en México", () => {
    expect(esEnlaceMaps("https://maps.app.goo.gl/abc")).toBe(true);
    expect(esEnlaceMaps("https://www.google.com.mx/maps/place/x")).toBe(true);
    expect(esEnlaceMaps("https://example.com/maps")).toBe(false);
    expect(estaEnMexico(CENTRO)).toBe(true);
    expect(estaEnMexico({ lat: 40.4, lng: -3.7 })).toBe(false);
  });
});

describe("giros", () => {
  it("normaliza acentos y signos", () => {
    expect(normalizar("  Cafetería, ¡Ñoño!  ")).toBe("cafeteria nono");
  });

  it("reconoce el giro por nombre, sinónimo o frase", () => {
    expect(reconocerGiro("cafetería")?.id).toBe("cafeteria");
    expect(reconocerGiro("quiero poner un gym")?.id).toBe("gimnasio");
    expect(reconocerGiro("TACOS")?.id).toBe("taqueria");
    expect(reconocerGiro("Tienda de abarrotes")?.id).toBe("abarrotes");
    expect(reconocerGiro("nave espacial")).toBeNull();
    expect(reconocerGiro("")).toBeNull();
  });

  it("cada giro tiene clase SCIAN de 6 dígitos y rango NSE válido", () => {
    for (const g of GIROS) {
      expect(g.scian).toMatch(/^\d{6}$/);
      expect(g.nseObjetivo[0]).toBeLessThanOrEqual(g.nseObjetivo[1]);
      expect(g.claseDenue.length).toBeGreaterThan(0);
    }
    expect(new Set(GIROS.map((g) => g.id)).size).toBe(GIROS.length);
  });

  it("identifica competencia y generadores por la clase del DENUE", () => {
    const cafe = reconocerGiro("cafe")!;
    expect(esCompetencia(cafe, "Cafeterías, fuentes de sodas, neverías, refresquerías y similares")).toBe(true);
    expect(esCompetencia(cafe, "Restaurantes con servicio de preparación de tacos y tortas")).toBe(false);
    expect(tipoGenerador("Escuelas de educación primaria del sector privado")).toBe("educacion");
    expect(tipoGenerador("Hospitales generales del sector público")).toBe("salud");
    expect(tipoGenerador("Comercio al por menor de ropa")).toBeNull();
  });

  it("no confunde clases reales del DENUE que se parecen (validado en Roma Norte)", () => {
    const abarrotes = reconocerGiro("abarrotes")!;
    const papeleria = reconocerGiro("papeleria")!;
    expect(esCompetencia(abarrotes, "Comercio al por mayor de abarrotes")).toBe(false);
    expect(esCompetencia(abarrotes, "Comercio al por menor en tiendas de abarrotes, ultramarinos y misceláneas")).toBe(true);
    expect(esCompetencia(papeleria, "Comercio al por mayor de artículos de papelería")).toBe(false);
    expect(esCompetencia(papeleria, "Fabricación de productos de papelería")).toBe(false);
    expect(tipoGenerador("Salones y clínicas de belleza y peluquerías")).toBeNull();
    expect(tipoGenerador("Servicios de investigación de mercados y encuestas de opinión pública")).toBeNull();
    expect(tipoGenerador("Alquiler de autobuses con chofer")).toBeNull();
    expect(tipoGenerador("Transporte colectivo urbano y suburbano de pasajeros en metro")).toBe("transporte");
    expect(tipoGenerador("Clínicas de consultorios médicos del sector público")).toBe("salud");
  });
});

describe("nivel socioeconómico", () => {
  it("da un índice de 0 a 100 y su banda", () => {
    const alto = calcularNse({ escolaridadPromedio: 16, conAuto: 0.8, conInternet: 0.95, conComputadora: 0.8 });
    expect(alto).toEqual({ indice: 100, banda: "Alto", componentesConDato: 4 });
    const bajo = calcularNse({ escolaridadPromedio: 6, conAuto: 0.1, conInternet: 0.2, conComputadora: 0.1 });
    expect(bajo?.indice).toBe(0);
    expect(bandaNse(50)).toBe("Medio");
  });

  it("no da índice con menos de 2 componentes", () => {
    expect(calcularNse({ escolaridadPromedio: 12, conAuto: null, conInternet: null, conComputadora: null })).toBeNull();
  });
});

describe("puntaje", () => {
  const base = {
    competencia1km: 5,
    densidad1km: 1.6,
    densidadAnillo: 1.6,
    poblacion1km: 25_000,
    generadoresRelevantes: 12,
    nse: 60,
    nseObjetivo: [50, 100] as [number, number],
    agebsConDato: 12,
  };

  it("saturación relativa compara 1 km contra el anillo", () => {
    expect(saturacionRelativa(2, 1)).toBe(2);
    expect(saturacionRelativa(0, 0)).toBeNull();
    expect(saturacionRelativa(1, 0)).toBe(2);
  });

  it("pondera los cuatro componentes y da veredicto", () => {
    const p = calcularPuntaje(base);
    expect(p.componentes.map((c) => c.clave)).toEqual(["competencia", "mercado", "generadores", "afinidad_nse"]);
    expect(p.total).toBeGreaterThan(0);
    expect(p.total).toBeLessThanOrEqual(100);
    expect(p.confianza).toBe("alta");
    expect(p.veredicto).toBe(veredictoPara(p.total));
  });

  it("menos competencia relativa sube el puntaje", () => {
    const saturada = calcularPuntaje({ ...base, densidad1km: 3.2 });
    const holgada = calcularPuntaje({ ...base, densidad1km: 0.8 });
    expect(holgada.total).toBeGreaterThan(saturada.total);
  });

  it("muchos competidores por habitante bajan el puntaje aunque la zona tenga buen mercado (caso Roma Norte)", () => {
    // Cifras reales de una cafetería en Roma Norte: 283 cafeterías a 1 km y 25,547 habitantes.
    const roma = calcularPuntaje({ ...base, competencia1km: 283, densidad1km: 90, densidadAnillo: 61.4, poblacion1km: 25_547, generadoresRelevantes: 539, nse: 83 });
    const competencia = roma.componentes.find((c) => c.clave === "competencia")!;
    expect(competencia.valor).toBeLessThan(25);
    expect(competencia.explicacion).toMatch(/90 habitantes por competidor/);
    expect(roma.veredicto).not.toBe("avanzar");
  });

  it("sin censo baja la confianza y avisa", () => {
    const p = calcularPuntaje({ ...base, poblacion1km: null, nse: null });
    expect(p.confianza).toBe("baja");
    expect(p.componentes.find((c) => c.clave === "mercado")).toBeUndefined();
    expect(p.avisos.join(" ")).toMatch(/Censo/);
  });

  it("sin competencia avisa que puede no haber demanda", () => {
    const p = calcularPuntaje({ ...base, competencia1km: 0, densidad1km: 0 });
    expect(p.avisos.join(" ")).toMatch(/poca demanda/);
  });

  it("umbrales del veredicto", () => {
    expect(veredictoPara(80)).toBe("avanzar");
    expect(veredictoPara(65)).toBe("avanzar");
    expect(veredictoPara(50)).toBe("negociar");
    expect(veredictoPara(44)).toBe("buscar_otra_zona");
  });
});

describe("verificación de cifras", () => {
  it("extrae números en formato mexicano", () => {
    expect(extraerNumeros("Hay 25,619 habitantes, 77% ocupados y 1.5 veces más")).toEqual([25619, 77, 1.5]);
  });

  it("acepta cifras de los hechos, redondeos y porcentajes", () => {
    const hechos = { poblacion: 25_619, ocupada: 0.773, saturacion: 1.46, radio: 2_000 };
    expect(cifrasNoRespaldadas("Viven 25,619 personas, 77% trabaja, saturación 1.5, a 2 km", hechos)).toEqual([]);
  });

  it("detecta cifras inventadas", () => {
    expect(cifrasNoRespaldadas("Venderás 350 cafés al día y ganarás 45,000 pesos", { poblacion: 25_619 })).toEqual([350, 45000]);
  });

  it("deja pasar conteos pequeños del lenguaje común", () => {
    expect(cifrasNoRespaldadas("Visita 2 o 3 competidores", {})).toEqual([]);
  });
});

describe("calculadora", () => {
  const entrada = {
    inversionInicial: 250_000,
    costosFijosMensuales: 60_000,
    ticketPromedio: 85,
    costoVariablePorTicket: 30,
    diasAbiertosAlMes: 26,
  };

  it("calcula punto de equilibrio", () => {
    const r = calcular(entrada);
    expect(r.margenPorTicket).toBe(55);
    expect(r.clientesEquilibrioDia).toBe(42); // 60,000 / 55 = 1,090.9 tickets / 26 días
    expect(r.ventasEquilibrioMes).toBeCloseTo(92_727.27, 1);
    expect(r.utilidadMensualEsperada).toBeNull();
  });

  it("calcula recuperación con clientes esperados", () => {
    const r = calcular({ ...entrada, clientesPorDiaEsperados: 70 });
    expect(r.utilidadMensualEsperada).toBe(40_100); // 70*26*55 - 60,000
    expect(r.mesesRecuperacion).toBe(6.2);
  });

  it("avisa cuando cada venta pierde dinero", () => {
    const r = calcular({ ...entrada, costoVariablePorTicket: 90 });
    expect(r.clientesEquilibrioDia).toBeNull();
    expect(r.avisos[0]).toMatch(/pierde dinero/);
  });
});

describe("calibración empírica", () => {
  it("calcula cuantiles y percentiles con interpolación y empates", async () => {
    const { cuantiles, percentil } = await import("../src/domain/calibracion.js");
    const q = cuantiles(Array.from({ length: 101 }, (_, i) => i)); // 0..100
    expect(q).toHaveLength(21);
    expect(q[10]).toBe(50);
    expect(percentil(50, q)).toBe(50);
    expect(percentil(52.5, q)).toBe(53);
    expect(percentil(-1, q)).toBe(0);
    expect(percentil(1_000, q)).toBe(100);
    // Con muchos ceros (p. ej. purificadoras sin generadores), 0 queda a media tabla, no en 0.
    const ceros = cuantiles([0, 0, 0, 0, 0, 0, 0, 0, 5, 10]);
    expect(percentil(0, ceros)).toBeGreaterThan(30);
  });

  it("con calibración, una zona típica sale a media tabla y una saturada baja", async () => {
    const { cuantiles } = await import("../src/domain/calibracion.js");
    const cal = {
      region: "Ciudad de Prueba",
      habitantesPorCompetidor: cuantiles([200, 400, 600, 800, 1_000, 1_200, 1_400, 1_600, 1_800, 2_000]),
      generadoresRelevantes: cuantiles([10, 20, 30, 40, 50, 60, 70, 80, 90, 100]),
      poblacion1km: cuantiles([10_000, 20_000, 30_000, 40_000, 50_000, 60_000, 70_000]),
    };
    const tipica = calcularPuntaje({
      competencia1km: 39, densidad1km: 12.4, densidadAnillo: 12.4, poblacion1km: 40_000,
      generadoresRelevantes: 55, nse: 60, nseObjetivo: [50, 100], agebsConDato: 10, calibracion: cal,
    });
    expect(tipica.componentes.find((c) => c.clave === "mercado")!.valor).toBe(50);
    expect(tipica.componentes.find((c) => c.clave === "generadores")!.valor).toBe(50);
    expect(tipica.componentes.find((c) => c.clave === "mercado")!.explicacion).toMatch(/50% de las zonas de Ciudad de Prueba/);
    expect(tipica.veredicto).toBe("negociar");

    const saturada = calcularPuntaje({
      competencia1km: 199, densidad1km: 63, densidadAnillo: 30, poblacion1km: 40_000,
      generadoresRelevantes: 55, nse: 60, nseObjetivo: [50, 100], agebsConDato: 10, calibracion: cal,
    });
    expect(saturada.componentes.find((c) => c.clave === "competencia")!.valor).toBeLessThan(10);
    expect(saturada.total).toBeLessThan(tipica.total);
  });
});

describe("comparación con la ciudad en lenguaje natural", () => {
  it("usa frases naturales en los extremos", async () => {
    const { comparacionCiudad } = await import("../src/domain/puntaje.js");
    expect(comparacionCiudad(0, "CDMX", "más holgado que", "más holgadas", "más saturadas")).toBe(": de las zonas más saturadas de CDMX");
    expect(comparacionCiudad(100, "CDMX", "más que", "más pobladas", "menos pobladas")).toBe(": de las zonas más pobladas de CDMX");
    expect(comparacionCiudad(72, "CDMX", "más que", "a", "b")).toBe(": más que el 72% de las zonas de CDMX");
  });
});

describe("giro a partir de una clase del DENUE", () => {
  it("usa el giro del catálogo si existe y si no arma uno buscable", async () => {
    const { giroParaClase, esCompetencia } = await import("../src/domain/giros.js");
    expect(giroParaClase("Cafeterías, fuentes de sodas, neverías, refresquerías y similares").id).toBe("cafeteria");
    const ropa = giroParaClase("Comercio al por menor de ropa, excepto de bebé y lencería");
    expect(ropa.id).toMatch(/^clase-/);
    expect(ropa.nombre).toBe("Comercio al por menor de ropa");
    expect(ropa.busquedaDenue).toBe("lenceria");
    expect(esCompetencia(ropa, "Comercio al por menor de ropa, excepto de bebé y lencería")).toBe(true);
    expect(esCompetencia(ropa, "Comercio al por menor de ropa de bebé")).toBe(false);
  });
});

describe("entidades y marcas", () => {
  it("reconoce el estado con los nombres que usan OpenStreetMap y el INEGI", async () => {
    const { claveEntidad } = await import("../src/domain/entidades.js");
    expect(claveEntidad("Ciudad de México")).toBe("09");
    expect(claveEntidad("Estado de México")).toBe("15");
    expect(claveEntidad("Veracruz de Ignacio de la Llave")).toBe("30");
    expect(claveEntidad("Baja California Sur")).toBe("03");
    expect(claveEntidad("Baja California")).toBe("02");
    expect(claveEntidad("Nuevo León")).toBe("19");
    expect(claveEntidad("Atlántida")).toBeNull();
  });

  it("cuenta como misma marca solo si están todas las palabras, en singular o plural", async () => {
    const { esDeLaMarca } = await import("../src/domain/entidades.js");
    expect(esDeLaMarca("FARMACIA SIMILARES", "Farmacias Similares")).toBe(true);
    expect(esDeLaMarca("FARMACIAS SIMILARES GI", "farmacias similares")).toBe(true);
    expect(esDeLaMarca("CONSULTORIO DE FARMACIAS SIMILARES", "Farmacias Similares")).toBe(true);
    expect(esDeLaMarca("FARMACIA SAN PABLO", "Farmacias Similares")).toBe(false);
    expect(esDeLaMarca("CONSULTORIO MEDICO", "Consultorio de Farmacias Similares")).toBe(false);
  });
});
