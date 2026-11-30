/**
 * Índice socioeconómico Sherlok (ISS), de 0 a 100.
 *
 * NO es la regla AMAI ni un dato oficial: es un índice propio, transparente, calculado con
 * variables del Censo 2020 por AGEB. Los pesos y los rangos están aquí a la vista para que
 * cualquiera los revise o los ajuste.
 */

export interface VariablesNse {
  /** Grado promedio de escolaridad de 15 años y más (GRAPROES). */
  escolaridadPromedio: number | null;
  /** Fracción de viviendas habitadas con automóvil (VPH_AUTOM / TVIVHAB). */
  conAuto: number | null;
  /** Fracción con internet (VPH_INTER / TVIVHAB). */
  conInternet: number | null;
  /** Fracción con computadora (VPH_PC / TVIVHAB). */
  conComputadora: number | null;
}

interface Componente {
  clave: keyof VariablesNse;
  nombre: string;
  peso: number;
  /** Valor que equivale a 0 y valor que equivale a 100. */
  min: number;
  max: number;
}

export const COMPONENTES_NSE: Componente[] = [
  { clave: "escolaridadPromedio", nombre: "Escolaridad promedio", peso: 0.35, min: 6, max: 16 },
  { clave: "conAuto", nombre: "Viviendas con auto", peso: 0.25, min: 0.1, max: 0.8 },
  { clave: "conInternet", nombre: "Viviendas con internet", peso: 0.2, min: 0.2, max: 0.95 },
  { clave: "conComputadora", nombre: "Viviendas con computadora", peso: 0.2, min: 0.1, max: 0.8 },
];

export type BandaNse = "Alto" | "Medio alto" | "Medio" | "Medio bajo" | "Bajo";

export interface ResultadoNse {
  indice: number;
  banda: BandaNse;
  /** Cuántos de los 4 componentes tenían dato. */
  componentesConDato: number;
}

const acotar = (x: number): number => Math.max(0, Math.min(1, x));

export function calcularNse(v: VariablesNse): ResultadoNse | null {
  let suma = 0;
  let pesos = 0;
  let conDato = 0;
  for (const c of COMPONENTES_NSE) {
    const valor = v[c.clave];
    if (valor === null || !Number.isFinite(valor)) continue;
    suma += c.peso * acotar((valor - c.min) / (c.max - c.min));
    pesos += c.peso;
    conDato++;
  }
  // Con menos de 2 componentes el índice no dice mucho: mejor no darlo.
  if (conDato < 2 || pesos === 0) return null;
  const indice = Math.round((suma / pesos) * 100);
  return { indice, banda: bandaNse(indice), componentesConDato: conDato };
}

export function bandaNse(indice: number): BandaNse {
  if (indice >= 75) return "Alto";
  if (indice >= 58) return "Medio alto";
  if (indice >= 42) return "Medio";
  if (indice >= 25) return "Medio bajo";
  return "Bajo";
}
