import { createHmac, timingSafeEqual } from "node:crypto";
import { MONEDA, paquetePorId } from "../domain/planes.js";
import type { EventoPago, Pagos, SolicitudCheckout } from "../ports.js";

/**
 * Stripe Checkout por su API REST. Métodos: tarjeta y OXXO (configurable).
 * Con OXXO el pago llega horas después: por eso se acredita con el webhook
 * `checkout.session.async_payment_succeeded`, no al volver de la página de pago.
 *
 * Webhook: verifica la firma `Stripe-Signature` (HMAC-SHA256 de "t.cuerpo") con tolerancia de 5 min.
 */
export interface OpcionesStripe {
  llaveSecreta: string;
  secretoWebhook: string;
  metodos?: string[];
  fetch?: typeof fetch;
  ahora?: () => number;
}

export const TOLERANCIA_FIRMA_S = 300;

export class ErrorFirma extends Error {}

export class PagosStripe implements Pagos {
  private readonly fetchFn: typeof fetch;
  private readonly ahora: () => number;

  constructor(private readonly o: OpcionesStripe) {
    this.fetchFn = o.fetch ?? fetch;
    this.ahora = o.ahora ?? Date.now;
  }

  async crearCheckout(s: SolicitudCheckout): Promise<string> {
    const paquete = paquetePorId(s.paqueteId);
    if (!paquete) throw new Error("Paquete desconocido");
    const p = new URLSearchParams();
    p.set("mode", "payment");
    p.set("success_url", s.urlExito);
    p.set("cancel_url", s.urlCancelacion);
    p.set("customer_email", s.usuario.email);
    p.set("client_reference_id", s.usuario.id);
    p.set("locale", "es-419");
    p.set("line_items[0][quantity]", "1");
    p.set("line_items[0][price_data][currency]", MONEDA);
    p.set("line_items[0][price_data][unit_amount]", String(paquete.precioCentavos));
    p.set("line_items[0][price_data][product_data][name]", `Sherlok · ${paquete.nombre}`);
    p.set("metadata[usuario_id]", s.usuario.id);
    p.set("metadata[paquete]", paquete.id);
    (this.o.metodos ?? ["card", "oxxo"]).forEach((m, i) => p.set(`payment_method_types[${i}]`, m));

    const resp = await this.fetchFn("https://api.stripe.com/v1/checkout/sessions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.o.llaveSecreta}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: p,
      signal: AbortSignal.timeout(15_000),
    });
    const datos = (await resp.json()) as { url?: string; error?: { message?: string } };
    if (!resp.ok || !datos.url) throw new Error(`Stripe respondió ${resp.status}`);
    return datos.url;
  }

  interpretarWebhook(cuerpoCrudo: string, encabezadoFirma: string | undefined): EventoPago {
    verificarFirmaStripe(cuerpoCrudo, encabezadoFirma, this.o.secretoWebhook, this.ahora());
    const evento = JSON.parse(cuerpoCrudo) as {
      id: string;
      type: string;
      data: {
        object: {
          id: string;
          payment_status?: string;
          amount_total?: number;
          currency?: string;
          metadata?: Record<string, string>;
        };
      };
    };
    const sesion = evento.data.object;
    const pagado =
      (evento.type === "checkout.session.completed" && sesion.payment_status === "paid") ||
      evento.type === "checkout.session.async_payment_succeeded";
    if (!pagado || !sesion.metadata?.usuario_id || !sesion.metadata.paquete) {
      return { tipo: "ignorado", eventoId: evento.id };
    }
    return {
      tipo: "pagado",
      eventoId: evento.id,
      // La sesión de pago es la referencia: los dos eventos posibles de una misma compra acreditan una sola vez.
      referencia: `stripe:${sesion.id}`,
      usuarioId: sesion.metadata.usuario_id,
      paqueteId: sesion.metadata.paquete,
      montoCentavos: sesion.amount_total ?? 0,
      moneda: sesion.currency ?? "",
    };
  }
}

export function verificarFirmaStripe(cuerpo: string, encabezado: string | undefined, secreto: string, ahoraMs: number): void {
  if (!encabezado) throw new ErrorFirma("Falta la firma");
  const partes = encabezado.split(",").map((x) => x.split("=") as [string, string]);
  const t = partes.find(([k]) => k === "t")?.[1];
  const firmas = partes.filter(([k]) => k === "v1").map(([, v]) => v);
  if (!t || firmas.length === 0) throw new ErrorFirma("Firma mal formada");
  if (Math.abs(ahoraMs / 1000 - Number(t)) > TOLERANCIA_FIRMA_S) throw new ErrorFirma("Firma vencida");
  const esperada = Buffer.from(firmarStripe(cuerpo, secreto, Number(t)), "hex");
  const valida = firmas.some((f) => {
    const recibida = Buffer.from(f, "hex");
    return recibida.length === esperada.length && timingSafeEqual(recibida, esperada);
  });
  if (!valida) throw new ErrorFirma("Firma inválida");
}

/** Firma como lo hace Stripe. Útil para pruebas. */
export function firmarStripe(cuerpo: string, secreto: string, t: number): string {
  return createHmac("sha256", secreto).update(`${t}.${cuerpo}`).digest("hex");
}
