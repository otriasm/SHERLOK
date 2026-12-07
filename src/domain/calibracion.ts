/**
 * Calibración empírica: en lugar de umbrales a ojo, cada medida de una ubicación se compara con
 * su distribución en una muestra de zonas reales de la ciudad, para el mismo giro.
 * Así "50" significa "como una zona típica de la ciudad" y "90" "mejor que 9 de cada 10 zonas".
 *
 * Los cuantiles los genera `npm run calibrar` con datos del DENUE y el Censo (solo agregados).
 */
export interface Calibracion {
  region: string;
  generadaEn: string;
  muestras: number;
  /** Cuantiles p0, p5, …, p100 (21 valores ordenados). */
  poblacion1km: number[];
  giros: Record<string, { habitantesPorCompetidor: number[]; generadoresRelevantes: number[] }>;
}

export const PASOS_CUANTIL = 20;

/** Cuantiles p0..p100 cada 5% de una muestra. */
export function cuantiles(valores: number[]): number[] {
  const v = [...valores].filter(Number.isFinite).sort((a, b) => a - b);
  if (v.length === 0) return [];
  return Array.from({ length: PASOS_CUANTIL + 1 }, (_, i) => {
    const pos = (i / PASOS_CUANTIL) * (v.length - 1);
    const bajo = Math.floor(pos);
    const alto = Math.ceil(pos);
    return Math.round(((v[bajo] ?? 0) + ((v[alto] ?? 0) - (v[bajo] ?? 0)) * (pos - bajo)) * 100) / 100;
  });
}

/**
 * Percentil (0–100) de un valor dentro de la distribución, interpolando entre cuantiles.
 * Con cuantiles repetidos (p. ej. muchas zonas con 0) se toma el punto medio del empate.
 */
export function percentil(valor: number, q: number[]): number | null {
  if (q.length < 2) return null;
  const n = q.length - 1;
  const primero = q[0]!;
  const ultimo = q[n]!;
  if (valor < primero) return 0;
  if (valor > ultimo) return 100;
  let desde = -1;
  let hasta = -1;
  for (let i = 0; i <= n; i++) {
    if (q[i] === valor) {
      if (desde < 0) desde = i;
      hasta = i;
    }
  }
  if (desde >= 0) return Math.round((((desde + hasta) / 2) / n) * 100);
  for (let i = 0; i < n; i++) {
    const a = q[i]!;
    const b = q[i + 1]!;
    if (valor > a && valor < b) return Math.round(((i + (valor - a) / (b - a)) / n) * 100);
  }
  return null;
}
