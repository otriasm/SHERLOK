export const NOMBRE_COOKIE = "sherlok_sesion";
const TREINTA_DIAS_S = 30 * 24 * 60 * 60;

export function leerCookie(encabezado: string | undefined, nombre: string): string | null {
  if (!encabezado) return null;
  for (const parte of encabezado.split(";")) {
    const [k, ...v] = parte.trim().split("=");
    if (k === nombre) return decodeURIComponent(v.join("="));
  }
  return null;
}

/** HttpOnly (JavaScript no la lee), SameSite=Lax (no viaja en POST de otros sitios), Secure en https. */
export function cookieSesion(token: string, segura: boolean): string {
  return `${NOMBRE_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${TREINTA_DIAS_S}${segura ? "; Secure" : ""}`;
}

export function borrarCookie(segura: boolean): string {
  return `${NOMBRE_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${segura ? "; Secure" : ""}`;
}
