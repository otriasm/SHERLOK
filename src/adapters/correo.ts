import { MARCA } from "../messages/catalog.js";
import type { Correo } from "../ports.js";

/** Correo transaccional con Resend (https://resend.com), por su API REST. */
export class CorreoResend implements Correo {
  private readonly fetchFn: typeof fetch;

  constructor(
    private readonly apiKey: string,
    private readonly remitente: string,
    opciones: { fetch?: typeof fetch } = {},
  ) {
    this.fetchFn = opciones.fetch ?? fetch;
  }

  async enviarEnlaceAcceso(email: string, url: string): Promise<void> {
    const resp = await this.fetchFn("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${this.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: this.remitente,
        to: [email],
        subject: `Tu enlace para entrar a ${MARCA.nombre}`,
        text: `Entra a ${MARCA.nombre} con este enlace (vale 15 minutos y una sola vez):\n\n${url}\n\nSi no lo pediste, ignora este correo.`,
        html: `<p>Entra a <b>${MARCA.nombre}</b> con este botón. Vale 15 minutos y una sola vez.</p>
<p><a href="${url}" style="display:inline-block;padding:12px 20px;background:#c137a2;color:#fff;border-radius:999px;text-decoration:none;font-weight:600">Entrar a ${MARCA.nombre}</a></p>
<p style="color:#7b8496;font-size:13px">Si no lo pediste, ignora este correo.</p>`,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!resp.ok) throw new Error(`Resend respondió ${resp.status}`);
  }
}

/**
 * Solo para desarrollo: guarda el último enlace en memoria (para el modo demo y las pruebas)
 * en lugar de enviarlo. No escribe correos ni enlaces en los logs.
 */
export class CorreoEnMemoria implements Correo {
  readonly enviados: { email: string; url: string }[] = [];
  async enviarEnlaceAcceso(email: string, url: string): Promise<void> {
    this.enviados.push({ email, url });
    if (this.enviados.length > 100) this.enviados.shift();
  }
  ultimoPara(email: string): string | undefined {
    return [...this.enviados].reverse().find((e) => e.email === email)?.url;
  }
}

/** Sin proveedor de correo en producción: falla para que la página no diga "te mandamos un enlace" en falso. */
export class CorreoNoConfigurado implements Correo {
  async enviarEnlaceAcceso(): Promise<void> {
    throw new Error("Correo no configurado");
  }
}
