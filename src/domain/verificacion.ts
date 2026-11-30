/**
 * Regla de oro: la IA nunca inventa cifras. Toda cifra que aparezca en el texto redactado
 * debe existir en los hechos calculados. Si no, se descarta el texto y se usa la plantilla.
 */

/** Extrae números de un texto en español de México: "25,619", "77%", "1.5", "2 km". */
export function extraerNumeros(texto: string): number[] {
  const encontrados = texto.match(/\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?/g) ?? [];
  return encontrados.map((n) => Number(n.replace(/,/g, ""))).filter((n) => Number.isFinite(n));
}

/** Recorre cualquier objeto y junta todos sus valores numéricos. */
export function numerosDe(valor: unknown, salida: number[] = []): number[] {
  if (typeof valor === "number" && Number.isFinite(valor)) {
    salida.push(valor);
  } else if (typeof valor === "string") {
    salida.push(...extraerNumeros(valor));
  } else if (Array.isArray(valor)) {
    for (const v of valor) numerosDe(v, salida);
  } else if (valor && typeof valor === "object") {
    for (const v of Object.values(valor)) numerosDe(v, salida);
  }
  return salida;
}

/**
 * Devuelve las cifras del texto que no se pueden rastrear a los hechos.
 * Se aceptan: enteros del 0 al 10 (conteos y ordinales del lenguaje común), el número tal cual,
 * redondeado a entero o a un decimal, y fracciones expresadas como porcentaje.
 */
export function cifrasNoRespaldadas(texto: string, hechos: unknown): number[] {
  const permitidos = new Set<string>();
  const agregar = (n: number): void => {
    permitidos.add(String(n));
    permitidos.add(String(Math.round(n)));
    permitidos.add(String(Math.round(n * 10) / 10));
  };
  for (const n of numerosDe(hechos)) {
    agregar(n);
    if (n > 0 && n <= 1) agregar(n * 100);
    if (n >= 1000) agregar(n / 1000); // "2 km" a partir de 2000 m
  }
  return extraerNumeros(texto).filter((n) => {
    if (Number.isInteger(n) && n >= 0 && n <= 10) return false;
    return !permitidos.has(String(n)) && !permitidos.has(String(Math.round(n * 10) / 10));
  });
}
