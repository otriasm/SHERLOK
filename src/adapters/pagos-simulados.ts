import { randomBytes } from "node:crypto";
import { paquetePorId } from "../domain/planes.js";
import type { EventoPago, Pagos, SolicitudCheckout } from "../ports.js";

/**
 * SOLO para el modo demostración: en vez de Stripe, manda a /pago-simulado, que acredita
 * los créditos sin cobrar. index.ts únicamente lo usa con SHERLOK_DEMO=1.
 */
export class PagosSimulados implements Pagos {
  readonly pendientes = new Map<string, { usuarioId: string; paqueteId: string; urlExito: string }>();

  async crearCheckout(s: SolicitudCheckout): Promise<string> {
    if (!paquetePorId(s.paqueteId)) throw new Error("Paquete desconocido");
    const id = randomBytes(12).toString("base64url");
    this.pendientes.set(id, { usuarioId: s.usuario.id, paqueteId: s.paqueteId, urlExito: s.urlExito });
    return `/pago-simulado/${id}`;
  }

  interpretarWebhook(): EventoPago {
    throw new Error("Los pagos simulados no usan webhook");
  }
}
