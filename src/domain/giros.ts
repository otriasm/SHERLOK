import { normalizar } from "./texto.js";

/**
 * Catálogo de giros. Cada giro se reconoce en el DENUE por su clase SCIAN.
 *
 * - `scian`: código de clase SCIAN (6 dígitos). Verificar contra el catálogo SCIAN 2023 del INEGI
 *   antes de agregar giros nuevos.
 * - `claseDenue`: fragmentos que aparecen en el campo `Clase_actividad` del DENUE. Si alguno aparece
 *   (comparando sin acentos), el negocio cuenta como competencia directa.
 * - `generadores`: tipos de generadores de flujo que más le importan a este giro.
 * - `nseObjetivo`: rango del índice socioeconómico (0–100) donde el giro suele funcionar mejor.
 *   Es una hipótesis editable, no una estadística: el reporte la presenta como tal.
 */
export interface Giro {
  id: string;
  nombre: string;
  sinonimos: string[];
  scian: string;
  claseDenue: string[];
  /**
   * Palabra del nombre de la clase para el método Buscar del DENUE. Trae exactamente la misma
   * competencia que filtrar "todos" (validado en Roma Norte e Iztapalapa, 16 de 16 giros) y es
   * 10 veces más rápida en zonas densas.
   */
  busquedaDenue: string;
  generadores: TipoGenerador[];
  nseObjetivo: [number, number];
  perfilCliente: string;
}

export type TipoGenerador =
  | "educacion"
  | "salud"
  | "oficinas"
  | "gobierno"
  | "comercio"
  | "transporte"
  | "hospedaje";

/** Cómo se reconoce cada tipo de generador en `Clase_actividad` del DENUE. */
export const GENERADORES: Record<TipoGenerador, { nombre: string; claseDenue: string[] }> = {
  educacion: {
    nombre: "Escuelas y universidades",
    claseDenue: ["escuelas de educacion", "escuelas de nivel", "universidades", "preparatoria", "bachillerato"],
  },
  salud: {
    nombre: "Hospitales y clínicas",
    // Sin "consultorios de medicina" (son miles y pequeños) ni "clinicas" a secas (atrapa "clínicas de belleza").
    claseDenue: ["hospitales", "clinicas de consultorios medicos", "laboratorios medicos"],
  },
  oficinas: {
    nombre: "Oficinas y corporativos",
    claseDenue: ["corporativos", "banca multiple", "servicios de consultoria", "bufetes juridicos", "servicios de contabilidad"],
  },
  gobierno: {
    nombre: "Oficinas de gobierno",
    claseDenue: ["administracion publica", "actividades administrativas de instituciones", "impartición de justicia", "imparticion de justicia"],
  },
  comercio: {
    nombre: "Plazas, mercados y supermercados",
    // Sin "mercados" a secas: atrapa "investigación de mercados".
    claseDenue: ["al por menor en supermercados", "tiendas departamentales", "al por menor en minisupers", "centros comerciales"],
  },
  transporte: {
    nombre: "Transporte",
    // Solo transporte de pasajeros (incluye metro, trolebús y tren ligero); no la renta de autobuses.
    claseDenue: ["transporte colectivo"],
  },
  hospedaje: {
    nombre: "Hoteles",
    claseDenue: ["hoteles", "moteles"],
  },
};

export const GIROS: Giro[] = [
  {
    id: "cafeteria",
    nombre: "Cafetería",
    sinonimos: ["cafe", "coffee", "cafeteria de especialidad", "barra de cafe"],
    scian: "722515",
    claseDenue: ["cafeterias"],
    busquedaDenue: "cafeterias",
    generadores: ["oficinas", "educacion", "salud", "comercio"],
    nseObjetivo: [50, 100],
    perfilCliente:
      "Personas que trabajan o estudian cerca, con visitas cortas y frecuentes; el flujo se concentra en la mañana y a media tarde.",
  },
  {
    id: "taqueria",
    nombre: "Taquería",
    sinonimos: ["tacos", "tacos al pastor", "torteria", "tortas"],
    scian: "722514",
    claseDenue: ["tacos y tortas"],
    busquedaDenue: "tacos",
    generadores: ["oficinas", "educacion", "transporte", "comercio"],
    nseObjetivo: [0, 100],
    perfilCliente: "Consumo de paso y de barrio, con picos a la hora de la comida y en la noche.",
  },
  {
    id: "restaurante",
    nombre: "Restaurante (comida corrida o a la carta)",
    sinonimos: ["restaurante", "fonda", "comida corrida", "cocina economica", "comedor"],
    scian: "722511",
    claseDenue: ["a la carta o de comida corrida"],
    busquedaDenue: "carta",
    generadores: ["oficinas", "gobierno", "salud", "educacion"],
    nseObjetivo: [20, 100],
    perfilCliente: "Personas que comen fuera entre semana cerca de su trabajo; también familias en fin de semana.",
  },
  {
    id: "pizzeria",
    nombre: "Pizzería, hamburguesas o pollo para llevar",
    sinonimos: ["pizza", "pizzeria", "hamburguesas", "pollo rostizado", "alitas", "hot dogs"],
    scian: "722513",
    claseDenue: ["pizzas, hamburguesas"],
    busquedaDenue: "pizzas",
    generadores: ["educacion", "comercio"],
    nseObjetivo: [20, 90],
    perfilCliente: "Hogares que piden para llevar o a domicilio, sobre todo en la noche y en fin de semana.",
  },
  {
    id: "panaderia",
    nombre: "Panadería",
    sinonimos: ["pan", "panaderia", "pasteleria", "bizcocheria"],
    scian: "311812",
    claseDenue: ["panificacion tradicional"],
    busquedaDenue: "panificacion",
    generadores: ["comercio", "educacion", "transporte"],
    nseObjetivo: [0, 85],
    perfilCliente: "Hogares de la zona con compra diaria, con picos temprano en la mañana y en la tarde-noche.",
  },
  {
    id: "abarrotes",
    nombre: "Tienda de abarrotes",
    sinonimos: ["abarrotes", "tiendita", "miscelanea", "tienda de la esquina"],
    scian: "461110",
    claseDenue: ["al por menor en tiendas de abarrotes"],
    busquedaDenue: "abarrotes",
    generadores: ["educacion", "transporte"],
    nseObjetivo: [0, 70],
    perfilCliente: "Hogares a pocas cuadras que hacen compras pequeñas varias veces por semana.",
  },
  {
    id: "farmacia",
    nombre: "Farmacia",
    sinonimos: ["farmacia", "botica", "drogueria"],
    scian: "464111",
    claseDenue: ["farmacias"],
    busquedaDenue: "farmacias",
    generadores: ["salud", "comercio"],
    nseObjetivo: [0, 100],
    perfilCliente: "Hogares de la zona y pacientes de consultorios y hospitales cercanos.",
  },
  {
    id: "lavanderia",
    nombre: "Lavandería o tintorería",
    sinonimos: ["lavanderia", "tintoreria", "planchaduria", "autoservicio de lavado"],
    scian: "812210",
    claseDenue: ["lavanderias y tintorerias"],
    busquedaDenue: "lavanderias",
    generadores: ["oficinas", "hospedaje"],
    nseObjetivo: [35, 100],
    perfilCliente: "Personas que viven solas o en departamentos pequeños, y quienes trabajan cerca y usan tintorería.",
  },
  {
    id: "ferreteria",
    nombre: "Ferretería o tlapalería",
    sinonimos: ["ferreteria", "tlapaleria", "materiales"],
    scian: "467111",
    claseDenue: ["ferreterias y tlapalerias"],
    busquedaDenue: "ferreterias",
    generadores: ["comercio"],
    nseObjetivo: [0, 80],
    perfilCliente: "Hogares que hacen reparaciones y pequeños contratistas; la compra es por necesidad y cercanía.",
  },
  {
    id: "purificadora",
    nombre: "Purificadora de agua",
    sinonimos: ["purificadora", "agua purificada", "garrafones"],
    scian: "312112",
    claseDenue: ["purificacion y embotellado de agua"],
    busquedaDenue: "purificacion",
    generadores: [],
    nseObjetivo: [0, 65],
    perfilCliente: "Hogares que rellenan garrafón cada semana; importa la cercanía y el servicio a domicilio.",
  },
  {
    id: "gimnasio",
    nombre: "Gimnasio",
    sinonimos: ["gym", "gimnasio", "crossfit", "box", "centro de acondicionamiento"],
    scian: "713943",
    claseDenue: ["acondicionamiento fisico"],
    busquedaDenue: "acondicionamiento",
    generadores: ["oficinas", "educacion"],
    nseObjetivo: [40, 100],
    perfilCliente: "Adultos jóvenes que viven o trabajan a menos de 10 minutos, con picos antes y después del horario laboral.",
  },
  {
    id: "veterinaria",
    nombre: "Veterinaria",
    sinonimos: ["veterinaria", "veterinario", "clinica veterinaria", "estetica canina"],
    scian: "541941",
    claseDenue: ["veterinarios para mascotas"],
    busquedaDenue: "veterinarios",
    generadores: ["comercio"],
    nseObjetivo: [35, 100],
    perfilCliente: "Hogares con mascota de la zona; la confianza y la cercanía pesan más que el precio.",
  },
  {
    id: "estetica",
    nombre: "Estética o barbería",
    sinonimos: ["estetica", "barberia", "salon de belleza", "peluqueria", "uñas", "unas"],
    scian: "812110",
    claseDenue: ["salones y clinicas de belleza"],
    busquedaDenue: "salones",
    generadores: ["oficinas", "comercio"],
    nseObjetivo: [0, 100],
    perfilCliente: "Clientes recurrentes que viven o trabajan cerca; se gana por recomendación.",
  },
  {
    id: "papeleria",
    nombre: "Papelería",
    sinonimos: ["papeleria", "copias", "impresiones", "ciber"],
    scian: "465311",
    claseDenue: ["al por menor de articulos de papeleria"],
    busquedaDenue: "papeleria",
    generadores: ["educacion", "oficinas", "gobierno"],
    nseObjetivo: [0, 80],
    perfilCliente: "Estudiantes y padres de familia, con temporada fuerte en el regreso a clases.",
  },
  {
    id: "dentista",
    nombre: "Consultorio dental",
    sinonimos: ["dentista", "consultorio dental", "odontologo", "ortodoncia"],
    scian: "621211",
    claseDenue: ["consultorios dentales"],
    busquedaDenue: "dentales",
    generadores: ["oficinas", "comercio"],
    nseObjetivo: [40, 100],
    perfilCliente: "Familias de la zona y personas que trabajan cerca, con citas agendadas.",
  },
  {
    id: "autolavado",
    nombre: "Autolavado",
    sinonimos: ["autolavado", "lavado de autos", "car wash"],
    scian: "811192",
    claseDenue: ["lavado y lubricado de automoviles"],
    busquedaDenue: "lavado",
    generadores: ["comercio", "oficinas"],
    nseObjetivo: [40, 100],
    perfilCliente: "Hogares con auto propio; depende de que la gente tenga auto y del paso vehicular.",
  },
];

const porId = new Map(GIROS.map((g) => [g.id, g]));

export function giroPorId(id: string): Giro | undefined {
  return porId.get(id);
}

/**
 * Reconoce el giro a partir de lo que escribe el usuario ("quiero poner un café", "tacos", "gym").
 * Prioriza coincidencias exactas de id, nombre o sinónimo; después palabras completas contenidas.
 */
export function reconocerGiro(texto: string): Giro | null {
  const t = normalizar(texto);
  if (!t) return null;
  const directo = porId.get(t);
  if (directo) return directo;

  let mejor: { giro: Giro; largo: number } | null = null;
  for (const giro of GIROS) {
    const candidatos = [giro.id, giro.nombre, ...giro.sinonimos].map(normalizar);
    for (const c of candidatos) {
      if (c === t) return giro;
      const contiene = ` ${t} `.includes(` ${c} `) || ` ${c} `.includes(` ${t} `);
      if (contiene && c.length >= 3 && (!mejor || c.length > mejor.largo)) {
        mejor = { giro, largo: c.length };
      }
    }
  }
  return mejor?.giro ?? null;
}

export function coincideClase(claseActividad: string, fragmentos: string[]): boolean {
  const c = normalizar(claseActividad);
  return fragmentos.some((f) => c.includes(normalizar(f)));
}

export function esCompetencia(giro: Giro, claseActividad: string): boolean {
  return coincideClase(claseActividad, giro.claseDenue);
}

export function tipoGenerador(claseActividad: string): TipoGenerador | null {
  for (const [tipo, def] of Object.entries(GENERADORES) as [TipoGenerador, (typeof GENERADORES)[TipoGenerador]][]) {
    if (coincideClase(claseActividad, def.claseDenue)) return tipo;
  }
  return null;
}

/** Palabras de las clases SCIAN que no sirven para buscar (aparecen en cientos de clases). */
const PALABRAS_GENERICAS = new Set([
  "comercio", "servicios", "servicio", "menor", "mayor", "sector", "privado", "publico", "excepto",
  "similares", "otros", "otras", "productos", "articulos", "preparacion", "fabricacion", "elaboracion",
  "alimentos", "restaurantes",
]);

/**
 * El giro para una clase de actividad del DENUE. Si la clase es de uno de los 16 giros del catálogo,
 * devuelve ese giro (con su calibración); si no, arma uno a partir de la clase.
 * La búsqueda usa la palabra más larga y específica del nombre de la clase: el método Buscar del
 * DENUE busca también en la clase, así que trae a todos los negocios de esa clase.
 */
export function giroParaClase(clase: string): Giro {
  const existente = GIROS.find((g) => esCompetencia(g, clase));
  if (existente) return existente;
  const normal = normalizar(clase);
  const palabras = normal.split(" ").filter((w) => w.length >= 5 && !PALABRAS_GENERICAS.has(w));
  const palabra = [...palabras].sort((a, b) => b.length - a.length)[0] ?? normal.split(" ")[0] ?? "todos";
  const corto = clase.split(",")[0]!.trim();
  return {
    id: `clase-${normal.replace(/ /g, "-").slice(0, 60)}`,
    nombre: corto.length > 70 ? `${corto.slice(0, 67)}…` : corto,
    sinonimos: [],
    scian: "",
    claseDenue: [normal],
    busquedaDenue: palabra,
    generadores: ["oficinas", "educacion", "salud", "comercio", "transporte"],
    nseObjetivo: [0, 100],
    perfilCliente: "Sherlok no tiene un perfil de cliente específico para esta actividad: revisa la competencia y el entorno.",
  };
}
