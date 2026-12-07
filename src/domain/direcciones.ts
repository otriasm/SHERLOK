/**
 * Texto de dirección → variantes para buscar, de la más precisa a la más general.
 * Sirve para los enlaces de Google Maps compartidos desde el teléfono, que ya no traen coordenadas
 * sino el nombre y la dirección del lugar ("Manos de Tierra, Blvrd. Interlomas 5, Centro Urbano,
 * San Fernando, 52786 Mexico, Méx."). Los buscadores gratuitos no encuentran ese texto completo,
 * pero sí la calle con número y código postal, o el código postal solo.
 */
export interface VarianteDireccion {
  texto: string;
  /** true si solo ubica la zona (p. ej. el centro del código postal), no el punto exacto. */
  aproximada: boolean;
}

const ABREVIATURAS: [RegExp, string][] = [
  [/\bblvrd?\.?(?=\s)/gi, "Boulevard"],
  [/\bblvd\.?(?=\s)/gi, "Boulevard"],
  [/\bav\.?(?=\s)/gi, "Avenida"],
  [/\bcalz\.?(?=\s)/gi, "Calzada"],
  [/\bcto\.?(?=\s)/gi, "Circuito"],
  [/\bcda\.?(?=\s)/gi, "Cerrada"],
  [/\bpriv\.?(?=\s)/gi, "Privada"],
  [/\bprol\.?(?=\s)/gi, "Prolongación"],
];
const PALABRAS_DE_CALLE = /^(calle|avenida|boulevard|calzada|circuito|cerrada|privada|prolongaci[oó]n|carretera|camino|andador|paseo|perif[eé]rico|eje)\b/i;
const PAIS = /\b(m[eé]xico|mexico|mex\.?)$/i;

function estadoDe(parte: string): string | null {
  const p = parte.trim().replace(/\.$/, "").toLowerCase();
  if (p === "méx" || p === "mex" || p === "edomex" || p === "estado de méxico" || p === "estado de mexico") return "Estado de México";
  if (p === "cdmx" || p === "ciudad de méxico" || p === "ciudad de mexico" || p === "d.f" || p === "df") return "Ciudad de México";
  return null;
}

export function variantesDeDireccion(texto: string): VarianteDireccion[] {
  const limpio = texto.replace(/\+/g, " ").replace(/\s+/g, " ").trim();
  if (!limpio) return [];
  let partes = limpio.split(",").map((p) => p.trim()).filter(Boolean);
  const cp = limpio.match(/\b\d{5}\b/)?.[0] ?? null;

  // Quita el país y traduce la abreviatura del estado ("Méx." → "Estado de México").
  let estado: string | null = null;
  partes = partes
    .map((p) => {
      const e = estadoDe(p);
      if (e) {
        estado = e;
        return "";
      }
      return p.replace(PAIS, "").trim();
    })
    .filter(Boolean);
  for (const [re, nuevo] of ABREVIATURAS) partes = partes.map((p) => p.replace(re, nuevo));

  // La calle: la primera parte que empieza como calle o que trae un número (que no sea el CP).
  const iCalle = partes.findIndex((p) => PALABRAS_DE_CALLE.test(p) || (/\d/.test(p) && !/^\d{5}$/.test(p.trim())));
  const calle = iCalle >= 0 ? partes[iCalle]! : null;
  const sinNombre = iCalle > 0 ? partes.slice(iCalle) : partes;
  const conEstado = (xs: string[]) => [...xs, ...(estado ? [estado] : [])].join(", ");

  const variantes: VarianteDireccion[] = [
    { texto: limpio, aproximada: false },
    { texto: conEstado(sinNombre), aproximada: false },
  ];
  if (calle && cp) variantes.push({ texto: `${calle.replace(/\b\d{5}\b/, "").trim()}, ${cp}`, aproximada: false });
  if (calle && sinNombre.length > 1) variantes.push({ texto: conEstado([calle, sinNombre[sinNombre.length - 1]!]), aproximada: false });
  if (cp) variantes.push({ texto: `${cp}, ${estado ?? "México"}`, aproximada: true });

  const vistas = new Set<string>();
  return variantes.filter((v) => v.texto.length >= 3 && !vistas.has(v.texto) && Boolean(vistas.add(v.texto)));
}

/** El nombre del lugar al inicio del texto, si lo hay ("Manos de Tierra. Taller de cerámica"). */
export function nombreDelLugar(texto: string): string | null {
  const partes = texto.replace(/\+/g, " ").split(",").map((p) => p.trim()).filter(Boolean);
  const primera = partes[0];
  if (!primera || partes.length < 2) return null;
  if (PALABRAS_DE_CALLE.test(primera) || /\d/.test(primera)) return null;
  return primera.slice(0, 80);
}
