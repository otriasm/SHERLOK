/**
 * Calculadora financiera básica: punto de equilibrio y recuperación de la inversión.
 * Se usa en la página /calculadora (el mismo cálculo corre en el navegador) y en la API.
 */

export interface EntradaCalculadora {
  inversionInicial: number;
  costosFijosMensuales: number;
  ticketPromedio: number;
  /** Costo variable por venta (insumos, comisiones). */
  costoVariablePorTicket: number;
  diasAbiertosAlMes: number;
  /** Opcional: clientes por día que esperas. */
  clientesPorDiaEsperados?: number;
}

export interface ResultadoCalculadora {
  margenPorTicket: number;
  margenPorcentaje: number;
  ventasEquilibrioMes: number | null;
  clientesEquilibrioDia: number | null;
  utilidadMensualEsperada: number | null;
  mesesRecuperacion: number | null;
  avisos: string[];
}

export function calcular(e: EntradaCalculadora): ResultadoCalculadora {
  const avisos: string[] = [];
  const margenPorTicket = e.ticketPromedio - e.costoVariablePorTicket;
  const margenPorcentaje = e.ticketPromedio > 0 ? margenPorTicket / e.ticketPromedio : 0;

  if (margenPorTicket <= 0) {
    avisos.push("El costo por venta es igual o mayor al ticket: con estos números cada venta pierde dinero.");
    return {
      margenPorTicket,
      margenPorcentaje,
      ventasEquilibrioMes: null,
      clientesEquilibrioDia: null,
      utilidadMensualEsperada: null,
      mesesRecuperacion: null,
      avisos,
    };
  }

  const ticketsEquilibrioMes = e.costosFijosMensuales / margenPorTicket;
  const dias = Math.max(1, e.diasAbiertosAlMes);
  const ventasEquilibrioMes = redondear(ticketsEquilibrioMes * e.ticketPromedio);
  const clientesEquilibrioDia = Math.ceil(ticketsEquilibrioMes / dias);

  let utilidadMensualEsperada: number | null = null;
  let mesesRecuperacion: number | null = null;
  if (e.clientesPorDiaEsperados !== undefined) {
    utilidadMensualEsperada = redondear(e.clientesPorDiaEsperados * dias * margenPorTicket - e.costosFijosMensuales);
    if (utilidadMensualEsperada > 0) {
      mesesRecuperacion = Math.round((e.inversionInicial / utilidadMensualEsperada) * 10) / 10;
      if (mesesRecuperacion > 36) avisos.push("La inversión tardaría más de 3 años en recuperarse.");
    } else {
      avisos.push("Con los clientes esperados no se alcanza el punto de equilibrio.");
    }
  }

  return {
    margenPorTicket: redondear(margenPorTicket),
    margenPorcentaje: Math.round(margenPorcentaje * 1000) / 1000,
    ventasEquilibrioMes,
    clientesEquilibrioDia,
    utilidadMensualEsperada,
    mesesRecuperacion,
    avisos,
  };
}

const redondear = (n: number): number => Math.round(n * 100) / 100;
