import type { GeneradorPdf } from "../ports.js";

/**
 * PDF con Chromium vía Playwright. Playwright es opcional: si no está instalado,
 * el servidor responde 501 en /r/:id.pdf y el resto sigue funcionando.
 */
export class PdfPlaywright implements GeneradorPdf {
  async pdfDe(url: string): Promise<Buffer> {
    const nombre = "playwright";
    // Import dinámico para no volverlo dependencia obligatoria.
    const pw = (await import(nombre).catch(() => null)) as {
      chromium: {
        launch(): Promise<{
          newPage(): Promise<{
            goto(u: string, o: { waitUntil: string; timeout: number }): Promise<unknown>;
            waitForTimeout(ms: number): Promise<void>;
            pdf(o: { format: string; printBackground: boolean; margin: Record<string, string> }): Promise<Buffer>;
          }>;
          close(): Promise<void>;
        }>;
      };
    } | null;
    if (!pw) throw new PdfNoDisponible();
    const navegador = await pw.chromium.launch();
    try {
      const pagina = await navegador.newPage();
      await pagina.goto(`${url}${url.includes("?") ? "&" : "?"}imprimir=1`, { waitUntil: "networkidle", timeout: 30_000 });
      await pagina.waitForTimeout(800); // deja que los mosaicos del mapa terminen de pintar
      return await pagina.pdf({
        format: "Letter",
        printBackground: true,
        margin: { top: "12mm", bottom: "12mm", left: "10mm", right: "10mm" },
      });
    } finally {
      await navegador.close();
    }
  }
}

export class PdfNoDisponible extends Error {
  constructor() {
    super("Playwright no está instalado");
  }
}
