// Puertos: lo único que el motor de reportes conoce del exterior.
// Cada puerto tiene un adaptador real en src/adapters/ y un doble de prueba en test/fakes.ts.

import type { LatLng } from "./domain/geo.js";
import type { CensoZona, Hechos, Isocrona, Narrativa, Negocio, Reporte } from "./domain/tipos.js";

export interface ResultadoGeocodificacion {
  ubicacion: LatLng;
  direccion: string;
}

export interface Geocodificador {
  /** Dirección escrita → coordenadas. null si no se encontró en México. */
  geocodificar(direccion: string): Promise<ResultadoGeocodificacion | null>;
  /** Coordenadas → dirección legible (para enlaces de Maps y pines). */
  direccionDe(ubicacion: LatLng): Promise<string | null>;
  /** Sigue la redirección de un enlace corto de Maps y devuelve el enlace largo. */
  expandirEnlace(url: string): Promise<string | null>;
}

/** Directorio de negocios (DENUE del INEGI). */
export interface Directorio {
  /**
   * Negocios dentro de `radioM` (máximo 5,000 m en el DENUE).
   * `condicion` = palabra a buscar en nombre o actividad, o "todos".
   */
  buscar(centro: LatLng, radioM: number, condicion: string): Promise<Negocio[]>;
}

/** Datos del Censo 2020 por AGEB. */
export interface Censo {
  /** Suma de las AGEB cuyo centroide cae dentro del radio. null si no hay datos para la zona. */
  resumen(centro: LatLng, radioM: number): Promise<CensoZona | null>;
}

export interface ProveedorIsocronas {
  /** Área alcanzable a pie en los minutos indicados. null si el servicio no está configurado. */
  calcular(centro: LatLng, minutos: number[]): Promise<Isocrona | null>;
}

/** Redacta la parte en lenguaje natural del reporte, sin agregar cifras. */
export interface Redactor {
  redactar(hechos: Hechos): Promise<Narrativa>;
}

export interface ResumenReporte {
  id: string;
  creadoEn: string;
  giro: string;
  direccion: string;
  puntaje: number;
  veredicto: string;
  completo: boolean;
}

export interface AlmacenReportes {
  /** `usuarioId` = quien lo pidió, si había sesión (para "Mis reportes"). */
  guardar(reporte: Reporte, usuarioId?: string | null): Promise<void>;
  obtener(id: string): Promise<Reporte | null>;
  /** Un reporte desbloqueado se ve completo para cualquiera que tenga el enlace. */
  estaDesbloqueado(id: string): Promise<boolean>;
  deUsuario(usuarioId: string, limite?: number): Promise<ResumenReporte[]>;
}

export interface Usuario {
  id: string;
  email: string;
  creadoEn: string;
}

export type ResultadoDesbloqueo = "desbloqueado" | "ya_estaba" | "sin_creditos" | "no_existe";

/** Cuentas, sesiones y créditos. Todas las operaciones de saldo son atómicas e idempotentes. */
export interface Cuentas {
  /** Crea un enlace de acceso de un solo uso (15 min). Devuelve el token en claro para mandarlo por correo. */
  crearEnlaceAcceso(email: string): Promise<string>;
  /** Canjea el enlace: crea la cuenta si no existía (con créditos de bienvenida). null si no sirve. */
  canjearEnlaceAcceso(token: string): Promise<{ usuario: Usuario; nuevo: boolean } | null>;
  crearSesion(usuarioId: string): Promise<string>;
  usuarioDeSesion(token: string): Promise<Usuario | null>;
  cerrarSesion(token: string): Promise<void>;

  saldo(usuarioId: string): Promise<number>;
  /** Suma créditos una sola vez por `referencia` (p. ej. el id de la sesión de pago). false si ya se había aplicado. */
  acreditar(usuarioId: string, creditos: number, motivo: string, referencia: string): Promise<boolean>;
  /** Gasta 1 crédito y desbloquea el reporte, en una sola transacción. */
  desbloquearReporte(usuarioId: string, reporteId: string): Promise<ResultadoDesbloqueo>;
  /** Gasta 1 crédito por un reporte hecho por API (referencia = id del reporte). */
  cobrarReporteApi(usuarioId: string, reporteId: string): Promise<boolean>;

  /** Llave de API: se muestra en claro solo al crearla; se guarda su hash. */
  crearLlaveApi(usuarioId: string): Promise<string>;
  usuarioDeLlaveApi(llave: string): Promise<Usuario | null>;
  revocarLlavesApi(usuarioId: string): Promise<void>;
}

export interface SolicitudCheckout {
  usuario: Usuario;
  paqueteId: string;
  urlExito: string;
  urlCancelacion: string;
}

export type EventoPago =
  | { tipo: "pagado"; eventoId: string; referencia: string; usuarioId: string; paqueteId: string; montoCentavos: number; moneda: string }
  | { tipo: "ignorado"; eventoId: string };

export interface Pagos {
  /** Crea la página de pago y devuelve su URL. */
  crearCheckout(s: SolicitudCheckout): Promise<string>;
  /** Verifica la firma del webhook e interpreta el evento. Lanza error si la firma no es válida. */
  interpretarWebhook(cuerpoCrudo: string, encabezadoFirma: string | undefined): EventoPago;
}

export interface Correo {
  enviarEnlaceAcceso(email: string, url: string): Promise<void>;
}

/** Genera el PDF de una URL del propio servidor. */
export interface GeneradorPdf {
  pdfDe(url: string): Promise<Buffer>;
}

/** Analítica sin datos personales: solo nombre del evento y propiedades agregadas. */
export interface Analitica {
  evento(nombre: string, propiedades?: Record<string, string | number | boolean>): void;
}
