import { formatoEntero, formatoPorcentaje } from "../domain/texto.js";
import type { Hechos, Narrativa } from "../domain/tipos.js";
import { SIGUIENTES_PASOS_BASE, VEREDICTOS } from "../messages/catalog.js";
import type { Redactor } from "../ports.js";

/**
 * Redactor determinista. Se usa cuando no hay llave de Claude, cuando la IA falla
 * o cuando su texto trae cifras que no están en los hechos.
 */
export class RedactorPlantilla implements Redactor {
  async redactar(h: Hechos): Promise<Narrativa> {
    return narrativaPlantilla(h);
  }
}

export function narrativaPlantilla(h: Hechos): Narrativa {
  const c = h.competencia;
  const p = h.poblacion;
  const favor: string[] = [];
  const riesgos: string[] = [];

  if (c.saturacionRelativa !== null && c.saturacionRelativa <= 0.9) {
    favor.push("La competencia cercana es menor que en los alrededores.");
  } else if (c.saturacionRelativa !== null && c.saturacionRelativa > 1.2) {
    riesgos.push("La zona tiene más competencia que sus alrededores: tendrás que diferenciarte.");
  }
  if (c.en1km === 0) {
    riesgos.push("No hay competencia directa registrada a 1 km; confirma en campo que sí existe demanda.");
  }
  if (p && p.poblacion >= 15_000) favor.push(`Hay un mercado amplio: ${formatoEntero(p.poblacion)} habitantes a 1 km.`);
  if (p && p.poblacion < 5_000) riesgos.push(`Poca población residente a 1 km (${formatoEntero(p.poblacion)} habitantes).`);
  if (h.generadores.relevantes >= 10) {
    favor.push(`Hay ${formatoEntero(h.generadores.relevantes)} generadores de flujo relevantes a 1 km.`);
  } else if (h.generadores.porTipo.length > 0 && h.generadores.relevantes < 3) {
    riesgos.push("Hay pocos generadores de flujo cercanos para este giro.");
  }
  const afinidad = h.puntaje.componentes.find((x) => x.clave === "afinidad_nse");
  if (afinidad && afinidad.valor >= 90 && h.nse) favor.push(`El nivel socioeconómico de la zona (${h.nse.banda}) va con el giro.`);
  if (afinidad && afinidad.valor < 60) riesgos.push("El nivel socioeconómico de la zona no es el que suele buscar este giro.");
  if (!p) riesgos.push("No hay datos del Censo cargados para esta zona.");

  const partes = [
    `Para ${h.giro.nombre.toLowerCase()} en ${h.direccion}, Sherlok encontró ${formatoEntero(c.en1km)} competidores directos a 1 km y ${formatoEntero(c.en1a2km)} más entre 1 y 2 km.`,
  ];
  if (p) {
    partes.push(
      `A 1 km viven ${formatoEntero(p.poblacion)} personas en ${formatoEntero(p.viviendasHabitadas)} viviendas habitadas${
        p.poblacion12ymas > 0 ? `, y ${formatoPorcentaje(p.poblacionOcupada / p.poblacion12ymas)} de quienes tienen 12 años o más trabaja` : ""
      }.`,
    );
  }
  partes.push(`Puntaje: ${h.puntaje.total} de 100.`);

  return {
    resumen: partes.join(" "),
    senalesAFavor: favor,
    riesgos,
    recomendacion: VEREDICTOS[h.puntaje.veredicto].detalle,
    siguientesPasos: SIGUIENTES_PASOS_BASE,
    origen: "plantilla",
  };
}
