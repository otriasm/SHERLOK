import type { Reporte } from "../domain/tipos.js";
import type { AlmacenReportes, Analitica } from "../ports.js";

/** Almacén en memoria. Se pierde al reiniciar; reemplazar por Postgres (db/migrations). */
export class AlmacenEnMemoria implements AlmacenReportes {
  private readonly reportes = new Map<string, Reporte>();
  private readonly maximo: number;

  constructor(maximo = 5_000) {
    this.maximo = maximo;
  }

  async guardar(reporte: Reporte): Promise<void> {
    if (this.reportes.size >= this.maximo) {
      const masViejo = this.reportes.keys().next().value;
      if (masViejo !== undefined) this.reportes.delete(masViejo);
    }
    this.reportes.set(reporte.id, reporte);
  }

  async obtener(id: string): Promise<Reporte | null> {
    return this.reportes.get(id) ?? null;
  }
}

/** Analítica a consola, en una línea JSON. Nunca recibe direcciones ni datos personales. */
export class AnaliticaConsola implements Analitica {
  evento(nombre: string, propiedades: Record<string, string | number | boolean> = {}): void {
    console.log(JSON.stringify({ evento: nombre, ...propiedades, ts: new Date().toISOString() }));
  }
}
