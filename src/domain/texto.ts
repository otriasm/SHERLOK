/**
 * Minúsculas, sin acentos ni signos, espacios simples. Para comparar textos del DENUE y del usuario.
 * La ñ también pierde la tilde (ñ → n), igual en ambos lados de la comparación.
 */
export function normalizar(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function formatoEntero(n: number): string {
  return Math.round(n).toLocaleString("es-MX");
}

export function formatoPorcentaje(fraccion: number): string {
  return `${Math.round(fraccion * 100)}%`;
}
