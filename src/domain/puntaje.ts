import type { ComponentePuntaje, Confianza, Puntaje, Veredicto } from "./tipos.js";
import { formatoEntero } from "./texto.js";

/**
 * Modelo de puntaje de Sherlok. Todo es explícito: pesos, rangos y umbrales están aquí.
 * Si un componente no tiene dato, se excluye y los pesos restantes se reescalan.
 */
export const PESOS = {
  competencia: 0.4,
  mercado: 0.25,
  generadores: 0.2,
  afinidad_nse: 0.15,
} as const;

export const UMBRALES = { avanzar: 65, negociar: 45 } as const;

/** Habitantes por competidor a 1 km que equivalen a 0 y a 100 en la parte absoluta de competencia. */
export const HAB_POR_COMPETIDOR = { min: 100, max: 3_000 } as const;

export interface EntradaPuntaje {
  competencia1km: number;
  /** Negocios competidores por km² dentro de 1 km y en el anillo de 1 a 2 km. */
  densidad1km: number;
  densidadAnillo: number;
  poblacion1km: number | null;
  /** Generadores relevantes para el giro en 1 km; null si el giro no depende de generadores. */
  generadoresRelevantes: number | null;
  nse: number | null;
  nseObjetivo: [number, number];
  agebsConDato: number;
}

const acotar = (x: number): number => Math.max(0, Math.min(1, x));

/**
 * Saturación relativa: densidad de competencia a 1 km / densidad en el anillo 1–2 km.
 * 1 = igual que los alrededores; >1 = más saturado que los alrededores.
 */
export function saturacionRelativa(densidad1km: number, densidadAnillo: number): number | null {
  if (densidad1km === 0 && densidadAnillo === 0) return null;
  if (densidadAnillo === 0) return 2;
  return densidad1km / densidadAnillo;
}

export function calcularPuntaje(e: EntradaPuntaje): Puntaje {
  const componentes: ComponentePuntaje[] = [];
  const avisos: string[] = [];

  // 1) Competencia
  const sat = saturacionRelativa(e.densidad1km, e.densidadAnillo);
  if (e.competencia1km === 0) {
    componentes.push({
      clave: "competencia",
      nombre: "Competencia",
      peso: PESOS.competencia,
      valor: 90,
      explicacion: "No hay competencia directa registrada a 1 km.",
    });
    avisos.push(
      "No aparece competencia directa a 1 km. Puede ser una oportunidad o una señal de poca demanda: conviene verificar en campo.",
    );
  } else {
    // Relativa: ¿hay más o menos competencia que en los alrededores?
    const r = sat ?? 1;
    const relativa = 100 * acotar((2 - r) / 1.5);
    // Absoluta: habitantes por competidor, en escala logarítmica de 100 (saturado) a 3,000 (holgado).
    // Hipótesis de calibración: ajustar con más zonas reales. Sin censo, solo cuenta la relativa.
    const hpc = e.poblacion1km !== null && e.poblacion1km > 0 ? e.poblacion1km / e.competencia1km : null;
    const absoluta = hpc === null ? null : 100 * acotar(Math.log(hpc / HAB_POR_COMPETIDOR.min) / Math.log(HAB_POR_COMPETIDOR.max / HAB_POR_COMPETIDOR.min));
    const valor = Math.round(absoluta === null ? relativa : (relativa + absoluta) / 2);
    const textoRelativo =
      r <= 0.9
        ? "Hay menos competencia cerca que en los alrededores"
        : r <= 1.2
          ? "La competencia cercana es parecida a la de los alrededores"
          : "La zona está más saturada que sus alrededores";
    componentes.push({
      clave: "competencia",
      nombre: "Competencia",
      peso: PESOS.competencia,
      valor,
      explicacion:
        hpc === null
          ? `${textoRelativo}.`
          : `${textoRelativo}; hay ${formatoEntero(hpc)} habitantes por competidor a 1 km.`,
    });
  }

  // 2) Mercado (población a 1 km), escala logarítmica de 3,000 a 40,000 habitantes.
  if (e.poblacion1km !== null && e.poblacion1km > 0) {
    const valor = Math.round(100 * acotar(Math.log(e.poblacion1km / 3_000) / Math.log(40_000 / 3_000)));
    componentes.push({
      clave: "mercado",
      nombre: "Mercado cercano",
      peso: PESOS.mercado,
      valor,
      explicacion: `${formatoEntero(e.poblacion1km)} habitantes a 1 km.`,
    });
  } else {
    avisos.push("No hay datos del Censo cargados para esta zona; el puntaje no considera la población.");
  }

  // 3) Generadores de flujo relevantes para el giro (25 o más = máximo).
  if (e.generadoresRelevantes !== null) {
    const valor = Math.round(100 * acotar(e.generadoresRelevantes / 25));
    componentes.push({
      clave: "generadores",
      nombre: "Generadores de flujo",
      peso: PESOS.generadores,
      valor,
      explicacion: `${formatoEntero(e.generadoresRelevantes)} generadores relevantes a 1 km.`,
    });
  }

  // 4) Afinidad con el nivel socioeconómico de la zona.
  if (e.nse !== null) {
    const [min, max] = e.nseObjetivo;
    const distancia = e.nse < min ? min - e.nse : e.nse > max ? e.nse - max : 0;
    const valor = Math.round(Math.max(0, 100 - 3 * distancia));
    componentes.push({
      clave: "afinidad_nse",
      nombre: "Afinidad con la zona",
      peso: PESOS.afinidad_nse,
      valor,
      explicacion:
        distancia === 0
          ? "El nivel socioeconómico de la zona coincide con el del giro."
          : "El nivel socioeconómico de la zona se aleja del que suele buscar el giro.",
    });
  }

  const sumaPesos = componentes.reduce((s, c) => s + c.peso, 0);
  const total = Math.round(componentes.reduce((s, c) => s + c.valor * c.peso, 0) / sumaPesos);

  let confianza: Confianza = "alta";
  if (e.poblacion1km === null || e.nse === null) confianza = "media";
  if (e.poblacion1km === null && e.nse === null) confianza = "baja";
  if (e.agebsConDato > 0 && e.agebsConDato < 3) {
    confianza = confianza === "alta" ? "media" : "baja";
    avisos.push("Hay pocas AGEB con datos alrededor del punto; las cifras de población son aproximadas.");
  }

  return { total, veredicto: veredictoPara(total), confianza, componentes, avisos };
}

export function veredictoPara(total: number): Veredicto {
  if (total >= UMBRALES.avanzar) return "avanzar";
  if (total >= UMBRALES.negociar) return "negociar";
  return "buscar_otra_zona";
}
