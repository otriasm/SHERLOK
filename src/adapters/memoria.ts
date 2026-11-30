import type { Analitica } from "../ports.js";

/** Analítica a consola, en una línea JSON. Nunca recibe direcciones, correos ni datos personales. */
export class AnaliticaConsola implements Analitica {
  evento(nombre: string, propiedades: Record<string, string | number | boolean> = {}): void {
    console.log(JSON.stringify({ evento: nombre, ...propiedades, ts: new Date().toISOString() }));
  }
}
