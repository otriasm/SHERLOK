import { describe, expect, it, vi } from "vitest";
import { hechosParaModelo, RedactorClaude } from "../src/adapters/claude-redactor.js";
import { CensoEnMemoria, resumirAgebs, type AgebCenso } from "../src/adapters/censo-json.js";
import { DenueDirectorio, parsearCuerpoDenue, parsearRespuestaDenue } from "../src/adapters/denue.js";
import { expandirEnlaceCorto } from "../src/adapters/google-geocoding.js";
import { centroide, filasAgebDesdeCsv, parsearCsv, unirConCentroides } from "../src/census/cargar.js";
import { reconocerGiro } from "../src/domain/giros.js";
import { LimitadorPorIp } from "../src/http/limitador.js";
import { calcularHechos } from "../src/report/motor.js";
import { CENTRO, dependencias, puntoA } from "./fakes.js";

describe("DENUE", () => {
  const registro = {
    Id: "123",
    Nombre: "CAFE  FICTICIO ",
    Razon_social: "",
    Clase_actividad: "Cafeterías, fuentes de sodas, neverías, refresquerías y similares",
    Estrato: "0 a 5 personas",
    Colonia: "ROMA NORTE",
    Latitud: "19.4195",
    Longitud: "-99.1618",
  };

  it("normaliza registros y descarta los que no tienen coordenadas", () => {
    const r = parsearRespuestaDenue([registro, { ...registro, Id: "x", Latitud: "" }]);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ id: "123", nombre: "CAFE FICTICIO", ubicacion: { lat: 19.4195, lng: -99.1618 } });
    expect(parsearRespuestaDenue({ mensaje: "sin datos" })).toEqual([]);
  });

  it("trata «No hay resultados.» (texto plano de la API real) como zona vacía", () => {
    expect(parsearCuerpoDenue("No hay resultados. ")).toEqual([]);
    expect(parsearCuerpoDenue(JSON.stringify([registro]))).toHaveLength(1);
    expect(() => parsearCuerpoDenue("<html>error</html>")).toThrow(/no es JSON/);
  });

  it("manda siempre 6 decimales: con menos de 4 el DENUE responde vacío", async () => {
    const fetchFalso = vi.fn(async (_url: string | URL | Request) => new Response("[]"));
    const d = new DenueDirectorio({ token: "t", fetch: fetchFalso as unknown as typeof fetch });
    await d.buscar({ lat: 19.357, lng: -99.093 }, 2_000, "todos");
    expect(String(fetchFalso.mock.calls[0]?.[0])).toContain("/19.357000,-99.093000/2000/");
  });

  it("arma la URL del método Buscar, limita el radio y no filtra el token en errores", async () => {
    const fetchFalso = vi.fn(async (_url: string | URL | Request) => new Response(JSON.stringify([registro])));
    const d = new DenueDirectorio({ token: "TOKEN-SECRETO", fetch: fetchFalso as unknown as typeof fetch });
    await d.buscar(CENTRO, 9_000, "café de olla");
    expect(String(fetchFalso.mock.calls[0]?.[0])).toBe(
      `https://www.inegi.org.mx/app/api/denue/v1/consulta/Buscar/caf%C3%A9%20de%20olla/${CENTRO.lat.toFixed(6)},${CENTRO.lng.toFixed(6)}/5000/TOKEN-SECRETO`,
    );

    const fallido = new DenueDirectorio({
      token: "TOKEN-SECRETO",
      fetch: (async () => new Response("x", { status: 500 })) as unknown as typeof fetch,
    });
    await expect(fallido.buscar(CENTRO, 1_000, "todos")).rejects.toThrow(/^DENUE respondió 500$/);
  });

  it("reintenta una vez ante falla de red, sin filtrar el token, y no reintenta errores 4xx", async () => {
    const respuestas: (() => Promise<Response>)[] = [
      async () => Promise.reject(new TypeError("fetch failed https://x/TOKEN-SECRETO")),
      async () => new Response(JSON.stringify([registro])),
    ];
    const conRed = vi.fn(async () => respuestas.shift()!());
    const d = new DenueDirectorio({ token: "TOKEN-SECRETO", fetch: conRed as unknown as typeof fetch });
    expect(await d.buscar(CENTRO, 2_000, "todos")).toHaveLength(1);
    expect(conRed).toHaveBeenCalledTimes(2);

    const siempreCaido = new DenueDirectorio({
      token: "TOKEN-SECRETO",
      fetch: (async () => Promise.reject(new TypeError("fetch failed TOKEN-SECRETO"))) as unknown as typeof fetch,
    });
    const error = await siempreCaido.buscar(CENTRO, 2_000, "todos").catch((e: Error) => e);
    expect(String(error)).not.toContain("TOKEN-SECRETO");

    const prohibido = vi.fn(async () => new Response("x", { status: 401 }));
    const d4 = new DenueDirectorio({ token: "t", fetch: prohibido as unknown as typeof fetch });
    await expect(d4.buscar(CENTRO, 2_000, "todos")).rejects.toThrow(/401/);
    expect(prohibido).toHaveBeenCalledTimes(1);
  });
});

describe("Censo", () => {
  const csv = [
    "ENTIDAD,NOM_ENT,MUN,NOM_MUN,LOC,NOM_LOC,AGEB,MZA,POBTOT,P_12YMAS,POCUPADA,TVIVHAB,GRAPROES,VPH_AUTOM,VPH_INTER,VPH_PC",
    '09,"Ciudad de México",015,"Cuauhtémoc",0001,"Total AGEB urbana",0610,000,1000,850,500,400,13.2,200,350,250',
    '09,"Ciudad de México",015,"Cuauhtémoc",0001,"Ciudad de México",0610,001,80,70,40,30,13.0,15,28,20',
    '09,"Ciudad de México",015,"Cuauhtémoc",0001,"Total AGEB urbana",0625,000,500,420,*,180,N/D,*,150,90',
    '09,"Ciudad de México",015,"Cuauhtémoc",0000,"Total del municipio",0000,000,9999,1,1,1,1,1,1,1',
  ].join("\n");

  it("lee CSV con comillas", () => {
    expect(parsearCsv('a,"b, c",d\n1,"dijo ""hola""",3')).toEqual([
      ["a", "b, c", "d"],
      ["1", 'dijo "hola"', "3"],
    ]);
  });

  it("toma solo los totales por AGEB y trata * y N/D como sin dato", () => {
    const filas = filasAgebDesdeCsv(csv);
    expect(filas.map((f) => f.cvegeo)).toEqual(["0901500010610", "0901500010625"]);
    expect(filas[1]).toMatchObject({ pocupada: 0, graproes: null, vphAutom: null, vphInter: 150 });
  });

  it("calcula centroides y une con la geometría", () => {
    const cuadro = { type: "Polygon" as const, coordinates: [[[0, 0], [2, 0], [2, 2], [0, 2], [0, 0]]] };
    expect(centroide(cuadro)).toEqual({ lat: 1, lng: 1 });
    const { agebs, sinGeometria } = unirConCentroides(filasAgebDesdeCsv(csv), {
      features: [{ properties: { CVEGEO: "0901500010610" }, geometry: cuadro }],
    });
    expect(agebs).toHaveLength(1);
    expect(sinGeometria).toBe(1);
  });

  it("suma AGEB dentro del radio y pondera la escolaridad", async () => {
    const a = (metros: number, pob: number, esc: number | null): AgebCenso => ({
      cvegeo: `x${metros}`,
      ...puntoA(metros),
      pobtot: pob,
      p12ymas: pob * 0.8,
      pocupada: pob * 0.5,
      tvivhab: pob / 2.5,
      graproes: esc,
      vphAutom: pob / 5,
      vphInter: pob / 3,
      vphPc: null,
    });
    const censo = new CensoEnMemoria([a(200, 1_000, 10), a(700, 3_000, 14), a(1_500, 99_999, 5)]);
    const z = await censo.resumen(CENTRO, 1_000);
    expect(z?.agebs).toBe(2);
    expect(z?.poblacion).toBe(4_000);
    expect(z?.escolaridadPromedio).toBe(13);
    expect(z?.conAuto).toBe(0.5);
    expect(z?.conComputadora).toBeNull();
    expect(resumirAgebs([])).toBeNull();
  });
});

describe("enlaces cortos de Maps", () => {
  it("sigue redirecciones sin descargar la página", async () => {
    const respuestas = [
      new Response(null, { status: 302, headers: { location: "https://www.google.com/maps/place/X/@19.4,-99.1,17z" } }),
      new Response("ok", { status: 200 }),
    ];
    const fetchFalso = vi.fn(async () => respuestas.shift()!);
    const largo = await expandirEnlaceCorto("https://maps.app.goo.gl/abc", fetchFalso as unknown as typeof fetch);
    expect(largo).toBe("https://www.google.com/maps/place/X/@19.4,-99.1,17z");
  });
});

describe("redactor con Claude", () => {
  const cafe = reconocerGiro("cafe")!;
  const hechos = () => calcularHechos({ giro: cafe, ubicacion: CENTRO, direccion: "Calle Ficticia 123" }, dependencias());

  function clienteQueResponde(salida: unknown, extra: Record<string, unknown> = {}) {
    const parse = vi.fn(async () => ({ stop_reason: "end_turn", parsed_output: salida, ...extra }));
    return { cliente: { beta: { messages: { parse } } } as never, parse };
  }

  it("usa el texto de la IA cuando todas las cifras están respaldadas", async () => {
    const h = await hechos();
    const { cliente, parse } = clienteQueResponde({
      resumen: `Hay ${h.competencia.en1km} cafeterías a 1 km y ${h.poblacion?.poblacion.toLocaleString("es-MX")} habitantes.`,
      senalesAFavor: ["Escuelas cerca."],
      riesgos: ["Competencia fuerte."],
      recomendacion: "Negocia la renta.",
      siguientesPasos: ["Visita 2 o 3 competidores."],
    });
    const n = await new RedactorClaude({ cliente }).redactar(h);
    expect(n.origen).toBe("ia");
    const params = (parse.mock.calls[0] as unknown[] | undefined)?.[0] as Record<string, unknown>;
    expect(params.model).toBe("claude-opus-5-5");
    expect(params.fallbacks).toBe("default");
    expect(JSON.stringify(params.messages)).not.toMatch(/geojson|"lat"/);
  });

  it("descarta el texto si inventa cifras", async () => {
    const motivos: string[] = [];
    const { cliente } = clienteQueResponde({
      resumen: "Venderás 350 cafés diarios.",
      senalesAFavor: [],
      riesgos: [],
      recomendacion: "Avanza.",
      siguientesPasos: [],
    });
    const n = await new RedactorClaude({ cliente, alDescartar: (m) => motivos.push(m) }).redactar(await hechos());
    expect(n.origen).toBe("plantilla");
    expect(motivos[0]).toMatch(/350/);
  });

  it("cae a la plantilla con rechazo o error", async () => {
    const { cliente } = clienteQueResponde(null, { stop_reason: "refusal" });
    expect((await new RedactorClaude({ cliente }).redactar(await hechos())).origen).toBe("plantilla");
    const roto = { beta: { messages: { parse: async () => Promise.reject(new Error("red")) } } } as never;
    expect((await new RedactorClaude({ cliente: roto }).redactar(await hechos())).origen).toBe("plantilla");
  });

  it("no manda coordenadas ni geometrías al modelo", async () => {
    const texto = JSON.stringify(hechosParaModelo(await hechos()));
    expect(texto).not.toMatch(/"lat"|"lng"|geojson|FeatureCollection/);
  });
});

describe("limitador", () => {
  it("permite N solicitudes por ventana y luego bloquea", () => {
    let t = 0;
    const l = new LimitadorPorIp(2, 1_000, () => t);
    expect(l.permitir("a")).toBe(true);
    expect(l.permitir("a")).toBe(true);
    expect(l.permitir("a")).toBe(false);
    expect(l.permitir("b", 2)).toBe(true);
    t = 1_001;
    expect(l.permitir("a")).toBe(true);
  });
});

describe("caché del DENUE", () => {
  it("guarda, reutiliza, vence y no guarda respuestas vacías", async () => {
    const { DirectorioConCache } = await import("../src/adapters/denue-cache.js");
    const negocio = { id: "1", nombre: "Café", clase: "Cafeterías", estrato: "0 a 5 personas", ubicacion: CENTRO };
    let respuesta = [negocio];
    const origen = { buscar: vi.fn(async () => respuesta) };
    let t = 0;
    const cache = new DirectorioConCache(origen, { archivo: ":memory:", ttlMs: 1_000, ahora: () => t });

    expect(await cache.buscar(CENTRO, 2_000, "todos")).toEqual([negocio]);
    expect(await cache.buscar({ lat: CENTRO.lat + 0.00001, lng: CENTRO.lng }, 2_000, "todos")).toEqual([negocio]); // ~1 m
    expect(origen.buscar).toHaveBeenCalledTimes(1);
    expect(cache.aciertos).toBe(1);

    t = 2_000; // vencida
    await cache.buscar(CENTRO, 2_000, "todos");
    expect(origen.buscar).toHaveBeenCalledTimes(2);

    respuesta = [];
    await cache.buscar(CENTRO, 1_000, "todos");
    await cache.buscar(CENTRO, 1_000, "todos");
    expect(origen.buscar).toHaveBeenCalledTimes(4); // los vacíos no se guardan
  });

  it("dos consultas simultáneas del mismo punto hacen una sola llamada", async () => {
    const { DirectorioConCache } = await import("../src/adapters/denue-cache.js");
    const origen = { buscar: vi.fn(async () => [{ id: "1", nombre: "x", clase: "y", estrato: "", ubicacion: CENTRO }]) };
    const cache = new DirectorioConCache(origen, { archivo: ":memory:" });
    await Promise.all([cache.buscar(CENTRO, 2_000, "todos"), cache.buscar(CENTRO, 2_000, "todos")]);
    expect(origen.buscar).toHaveBeenCalledTimes(1);
  });
});

describe("búsqueda de lugares por nombre (Nominatim)", () => {
  const respuesta = [
    { lat: "19.4122", lon: "-99.1689", name: "Parque México", display_name: "Parque México, Hipódromo, Cuauhtémoc, Ciudad de México, México",
      address: { suburb: "Hipódromo", city_district: "Cuauhtémoc", city: "Ciudad de México", state: "Ciudad de México" } },
    { lat: "19.4122", lon: "-99.1689", name: "Parque México", display_name: "duplicado",
      address: { suburb: "Hipódromo", city_district: "Cuauhtémoc", state: "Ciudad de México" } },
    { lat: "40.4", lon: "-3.7", name: "Parque de México (España)", address: {} },
    { lat: "x", lon: "y", name: "roto" },
  ];

  it("lee lugares de México, sin duplicados ni coordenadas inválidas", async () => {
    const { parsearLugares } = await import("../src/adapters/nominatim.js");
    expect(parsearLugares(respuesta)).toEqual([
      { nombre: "Parque México", detalle: "Hipódromo, Cuauhtémoc, Ciudad de México", ubicacion: { lat: 19.4122, lng: -99.1689 } },
    ]);
    expect(parsearLugares({ error: "x" })).toEqual([]);
  });

  it("consulta con país México, español y User-Agent propio; geocodifica con el primero", async () => {
    const { NominatimGeocodificador } = await import("../src/adapters/nominatim.js");
    const fetchFalso = vi.fn(async (_u: string | URL | Request, _i?: RequestInit) => new Response(JSON.stringify(respuesta)));
    const g = new NominatimGeocodificador({ fetch: fetchFalso as unknown as typeof fetch });
    const r = await g.geocodificar("parque mexico");
    expect(r).toEqual({ ubicacion: { lat: 19.4122, lng: -99.1689 }, direccion: "Parque México, Hipódromo, Cuauhtémoc, Ciudad de México" });
    const url = new URL(String(fetchFalso.mock.calls[0]?.[0]));
    expect(url.searchParams.get("countrycodes")).toBe("mx");
    expect(url.searchParams.get("accept-language")).toBe("es");
    expect(url.searchParams.get("viewbox")).toBe("-99.45,19.75,-98.85,19.05"); // prefiere CDMX
    expect(url.searchParams.get("bounded")).toBe("0"); // sin excluir el resto del país
    expect((fetchFalso.mock.calls[0]?.[1]?.headers as Record<string, string>)["User-Agent"]).toMatch(/sherlok/);
    expect(await g.buscarLugares("ab")).toEqual([]); // muy corto: no consulta
    expect(fetchFalso).toHaveBeenCalledTimes(1);
  });
});

describe("búsqueda de negocios por nombre (DENUE)", () => {
  const registro = {
    Id: "6280961", Nombre: "BOICOT CAFE", Razon_social: "", Clase_actividad: "Cafeterías, fuentes de sodas, neverías, refresquerías y similares",
    Estrato: "11 a 30 personas", Tipo_vialidad: "CALLE", Calle: "COLIMA", Num_Exterior: "159", Num_Interior: "", Colonia: "ROMA NORTE", CP: "06700",
    Ubicacion: "CUAUHTÉMOC                , Cuauhtémoc, CIUDAD DE MÉXICO", Telefono: "", Sitio_internet: "", Latitud: "19.4187", Longitud: "-99.1610",
  };

  it("lee los datos públicos del negocio", async () => {
    const { parsearNegociosEncontrados } = await import("../src/adapters/denue.js");
    expect(parsearNegociosEncontrados([{ ...registro, Colonia: "POLANCO III SECCION" }])[0]?.colonia).toBe("Polanco III Seccion");
    expect(parsearNegociosEncontrados([registro, { ...registro, Latitud: "" }])).toEqual([
      {
        id: "6280961", nombre: "BOICOT CAFE", razonSocial: "", clase: registro.Clase_actividad, estrato: "11 a 30 personas",
        direccion: "Calle Colima 159", colonia: "Roma Norte", municipio: "Cuauhtémoc", estado: "Ciudad de México", cp: "06700",
        telefono: "", sitio: "", ubicacion: { lat: 19.4187, lng: -99.161 },
      },
    ]);
  });

  it("consulta el método Nombre con la entidad, y trata «No hay resultados» como lista vacía", async () => {
    const { buscarNegociosPorNombre } = await import("../src/adapters/denue.js");
    const fetchFalso = vi.fn(async (_u: string | URL | Request) => new Response("No hay resultados."));
    expect(await buscarNegociosPorNombre("boicot café", { token: "t", entidad: "09", fetch: fetchFalso as unknown as typeof fetch })).toEqual([]);
    expect(String(fetchFalso.mock.calls[0]?.[0])).toBe("https://www.inegi.org.mx/app/api/denue/v1/consulta/Nombre/boicot%20caf%C3%A9/09/1/40/t");
    expect(await buscarNegociosPorNombre("ab", { token: "t", fetch: fetchFalso as unknown as typeof fetch })).toEqual([]);
  });
});
