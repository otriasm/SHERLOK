/** Límite sencillo de solicitudes por IP en una ventana deslizante. Suficiente para una sola instancia. */
export class LimitadorPorIp {
  private readonly registros = new Map<string, number[]>();

  constructor(
    private readonly maximo: number,
    private readonly ventanaMs: number,
    private readonly ahora: () => number = Date.now,
  ) {}

  permitir(ip: string, costo = 1): boolean {
    const t = this.ahora();
    const vigentes = (this.registros.get(ip) ?? []).filter((x) => t - x < this.ventanaMs);
    if (vigentes.length + costo > this.maximo) {
      this.registros.set(ip, vigentes);
      return false;
    }
    for (let i = 0; i < costo; i++) vigentes.push(t);
    this.registros.set(ip, vigentes);
    if (this.registros.size > 10_000) this.limpiar(t);
    return true;
  }

  private limpiar(t: number): void {
    for (const [ip, marcas] of this.registros) {
      if (marcas.every((x) => t - x >= this.ventanaMs)) this.registros.delete(ip);
    }
  }
}
