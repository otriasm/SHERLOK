import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { cifrasNoRespaldadas } from "../domain/verificacion.js";
import type { Hechos, Narrativa } from "../domain/tipos.js";
import { AVISO_LEGAL, VEREDICTOS } from "../messages/catalog.js";
import type { Redactor } from "../ports.js";
import { narrativaPlantilla } from "../report/plantilla.js";

const EsquemaNarrativa = z.object({
  resumen: z.string(),
  senalesAFavor: z.array(z.string()),
  riesgos: z.array(z.string()),
  recomendacion: z.string(),
  siguientesPasos: z.array(z.string()),
});

const SISTEMA = `Eres el analista de Sherlok, una herramienta de trias.lab que ayuda a emprendedores en México a evaluar una ubicación para su negocio.

Recibirás los HECHOS de un reporte en JSON: cifras ya calculadas con datos del INEGI (DENUE y Censo 2020) y un puntaje con veredicto. Tu trabajo es explicarlos en español de México, claro y directo, para alguien que no es experto.

Reglas obligatorias:
- No inventes cifras. Solo puedes usar números que aparezcan en los HECHOS. Si quieres hablar de algo sin dato, dilo sin número.
- No cambies el veredicto ni el puntaje: ya están decididos. Explica por qué salen así.
- No pronostiques ventas, ingresos ni rentabilidad.
- No menciones datos que no estén en los HECHOS (rentas, tráfico, reseñas, etc.); si son importantes, sugiérelos como algo a verificar en "siguientesPasos".
- El nivel socioeconómico es un índice propio de Sherlok, no la regla AMAI. No lo llames AMAI.
- Tono: profesional y cercano, de tú. Sin exageraciones ni emojis.

Formato:
- resumen: 3 a 5 oraciones.
- senalesAFavor y riesgos: 2 a 4 viñetas cada una, cortas y concretas.
- recomendacion: 1 o 2 oraciones coherentes con el veredicto.
- siguientesPasos: 3 a 5 acciones concretas que la persona puede hacer esta semana.`;

export interface OpcionesClaude {
  modelo?: string;
  esfuerzo?: "low" | "medium" | "high";
  cliente?: Anthropic;
  /** Para pruebas o para registrar descartes. */
  alDescartar?: (motivo: string) => void;
}

/**
 * Redactor con Claude. Usa salida estructurada (JSON validado con Zod) y, por seguridad,
 * verifica que toda cifra del texto exista en los hechos. Si algo falla, cae a la plantilla.
 */
export class RedactorClaude implements Redactor {
  private readonly cliente: Anthropic;
  private readonly modelo: string;
  private readonly esfuerzo: "low" | "medium" | "high";

  constructor(private readonly opciones: OpcionesClaude = {}) {
    this.cliente = opciones.cliente ?? new Anthropic();
    this.modelo = opciones.modelo ?? "claude-opus-5-5";
    this.esfuerzo = opciones.esfuerzo ?? "medium";
  }

  async redactar(hechos: Hechos): Promise<Narrativa> {
    const paraModelo = hechosParaModelo(hechos);
    try {
      const respuesta = await this.cliente.beta.messages.parse({
        model: this.modelo,
        max_tokens: 4_000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        output_config: { effort: this.esfuerzo, format: betaZodOutputFormat(EsquemaNarrativa) },
        system: SISTEMA,
        messages: [
          {
            role: "user",
            content: `HECHOS:\n${JSON.stringify(paraModelo)}\n\nVeredicto: ${VEREDICTOS[hechos.puntaje.veredicto].titulo}. Aviso que se muestra al usuario: ${AVISO_LEGAL}`,
          },
        ],
      });

      if (respuesta.stop_reason === "refusal" || respuesta.stop_reason === "max_tokens") {
        return this.descartar(hechos, `stop_reason=${respuesta.stop_reason}`);
      }
      const salida = respuesta.parsed_output;
      if (!salida) return this.descartar(hechos, "salida sin JSON válido");

      const texto = [salida.resumen, salida.recomendacion, ...salida.senalesAFavor, ...salida.riesgos, ...salida.siguientesPasos].join("\n");
      const inventadas = cifrasNoRespaldadas(texto, paraModelo);
      if (inventadas.length > 0) {
        return this.descartar(hechos, `cifras no respaldadas: ${inventadas.join(", ")}`);
      }
      return { ...salida, origen: "ia" };
    } catch (error) {
      const motivo = error instanceof Anthropic.APIError ? `API ${error.status}` : "error de red";
      return this.descartar(hechos, motivo);
    }
  }

  private descartar(hechos: Hechos, motivo: string): Narrativa {
    this.opciones.alDescartar?.(motivo);
    return narrativaPlantilla(hechos);
  }
}

/** Lo que ve el modelo: sin geometrías ni coordenadas (no aportan y gastan tokens). */
export function hechosParaModelo(h: Hechos): unknown {
  return {
    giro: h.giro,
    direccion: h.direccion,
    radiosM: h.radiosM,
    competencia: {
      en1km: h.competencia.en1km,
      en1a2km: h.competencia.en1a2km,
      densidad1km: h.competencia.densidad1km,
      densidadAnillo: h.competencia.densidadAnillo,
      saturacionRelativa: h.competencia.saturacionRelativa,
      habitantesPorCompetidor: h.competencia.habitantesPorCompetidor,
      masCercanos: h.competencia.cercanos.slice(0, 5).map((c) => ({ nombre: c.nombre, distanciaM: c.distanciaM })),
    },
    generadores: h.generadores,
    poblacion: h.poblacion,
    nse: h.nse,
    entorno: h.entorno,
    oportunidades: h.oportunidades,
    isocronaMinutos: h.isocrona?.minutos ?? null,
    puntaje: h.puntaje,
  };
}
