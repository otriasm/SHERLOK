import type { Hechos, Narrativa, Reporte } from "./tipos.js";

/**
 * Qué ve cada quien. El reporte básico (gratis) enseña el veredicto y las cifras clave para
 * que la persona entienda el valor; el completo (1 crédito) abre el detalle accionable.
 *
 * Importante: lo bloqueado se QUITA de los datos antes de mandarlos al navegador o a la API.
 * No basta con ocultarlo con CSS.
 */
export interface VistaReporte {
  id: string;
  creadoEn: string;
  completo: boolean;
  hechos: Hechos;
  narrativa: Narrativa;
}

export const SECCIONES_BLOQUEADAS = [
  "Nombre, distancia y tamaño de cada competidor cercano",
  "Mapa con la ubicación de cada competidor y el alcance a pie",
  "Generadores de flujo por tipo, con ejemplos",
  "Entorno comercial y otros giros con menos competencia",
  "Siguientes pasos recomendados",
  "Descarga en PDF",
];

export function vistaDe(reporte: Reporte, desbloqueado: boolean): VistaReporte {
  const base = { id: reporte.id, creadoEn: reporte.creadoEn };
  if (desbloqueado) return { ...base, completo: true, hechos: reporte.hechos, narrativa: reporte.narrativa };

  const h = reporte.hechos;
  return {
    ...base,
    completo: false,
    hechos: {
      ...h,
      competencia: { ...h.competencia, cercanos: [] },
      generadores: { relevantes: h.generadores.relevantes, porTipo: [] },
      entorno: { negocios1km: h.entorno.negocios1km, principalesClases: [] },
      oportunidades: [],
      isocrona: null,
    },
    narrativa: { ...reporte.narrativa, siguientesPasos: [] },
  };
}
