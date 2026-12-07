/**
 * Paquetes de créditos. 1 crédito = 1 reporte completo (en la web o por API).
 * Precios en centavos de MXN con IVA incluido. Son valores iniciales: ajustarlos aquí.
 */
export interface Paquete {
  id: string;
  nombre: string;
  creditos: number;
  precioCentavos: number;
  destacado?: boolean;
  descripcion: string;
}

export const PAQUETES: Paquete[] = [
  {
    id: "uno",
    nombre: "1 reporte",
    creditos: 1,
    precioCentavos: 249_00,
    descripcion: "Para decidir sobre un local concreto.",
  },
  {
    id: "tres",
    nombre: "3 reportes",
    creditos: 3,
    precioCentavos: 599_00,
    destacado: true,
    descripcion: "Para comparar tus opciones antes de firmar.",
  },
  {
    id: "diez",
    nombre: "10 reportes",
    creditos: 10,
    precioCentavos: 1_490_00,
    descripcion: "Para asesores, franquicias e inmobiliarias.",
  },
];

export const MONEDA = "mxn";

export function paquetePorId(id: string): Paquete | undefined {
  return PAQUETES.find((p) => p.id === id);
}

export function precioPorReporte(p: Paquete): number {
  return Math.round(p.precioCentavos / p.creditos);
}

export function formatoPesos(centavos: number): string {
  return (centavos / 100).toLocaleString("es-MX", { style: "currency", currency: "MXN", maximumFractionDigits: 0 });
}
