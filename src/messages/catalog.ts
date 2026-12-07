// Todos los textos que ve el usuario viven aquí.

import type { Confianza, Veredicto } from "../domain/tipos.js";

export const MARCA = {
  nombre: "Sherlok",
  por: "trias.lab",
  lema: "Investiga la zona antes de firmar la renta.",
};

export const VEREDICTOS: Record<Veredicto, { titulo: string; detalle: string }> = {
  avanzar: {
    titulo: "Avanzar",
    detalle: "Los datos de la zona apoyan abrir aquí. Revisa renta y local antes de firmar.",
  },
  negociar: {
    titulo: "Negociar",
    detalle: "La zona tiene señales mixtas. Puede funcionar si la renta y el local compensan los riesgos.",
  },
  buscar_otra_zona: {
    titulo: "Buscar otra zona",
    detalle: "Los datos no favorecen este punto para este giro. Compara con otras ubicaciones antes de decidir.",
  },
};

export const CONFIANZA: Record<Confianza, string> = {
  alta: "Confianza alta: hay datos completos de competencia, población y nivel socioeconómico.",
  media: "Confianza media: falta una parte de los datos de la zona.",
  baja: "Confianza baja: faltan datos importantes; toma el resultado como orientación.",
};

export const AVISO_LEGAL =
  "Sherlok organiza y explica datos públicos de la zona. No pronostica ventas ni garantiza resultados: la decisión es tuya.";

export const FUENTES = {
  denue: "INEGI, Directorio Estadístico Nacional de Unidades Económicas (DENUE), consulta por API.",
  censo: "INEGI, Censo de Población y Vivienda 2020, resultados por AGEB urbana.",
  nse: "Índice socioeconómico Sherlok: índice propio calculado con variables del Censo 2020 (no es la regla AMAI).",
  google: "Google Maps Platform: geocodificación de la dirección.",
  ors: "OpenRouteService y OpenStreetMap: área alcanzable a pie.",
  osm: "Mapa base © colaboradores de OpenStreetMap.",
};

export const ERRORES = {
  giroDesconocido: (texto: string) =>
    `No reconocí el giro «${texto}». Elige uno de la lista o escríbelo de otra forma (por ejemplo: cafetería, taquería, gimnasio).`,
  ubicacionFaltante: "Escribe una dirección, pega un enlace de Google Maps o comparte coordenadas.",
  ubicacionNoEncontrada:
    "No encontré esa ubicación en México. Prueba con calle, número, colonia y ciudad, o pega el enlace de Google Maps.",
  enlaceSinCoordenadas: "No pude leer la ubicación de ese enlace. Abre el lugar en Google Maps y copia el enlace de «Compartir».",
  fueraDeMexico: "Por ahora Sherlok solo analiza ubicaciones en México.",
  geocodificadorNoConfigurado:
    "Para buscar por dirección escrita falta configurar Google Maps. Mientras tanto, pega un enlace de Google Maps o coordenadas.",
  directorioNoDisponible: "No pude consultar el directorio de negocios del INEGI en este momento. Intenta de nuevo en unos minutos.",
  reporteNoEncontrado: "Ese reporte no existe o ya no está disponible.",
  pdfNoDisponible: "La descarga en PDF no está disponible en este servidor. Usa «Imprimir» del navegador y guarda como PDF.",
  comparadorCantidad: "El comparador necesita de 2 a 3 ubicaciones.",
  demasiadasSolicitudes: "Hiciste muchas consultas seguidas. Espera un minuto e intenta de nuevo.",
};

export const CUENTA = {
  enlaceEnviado: "Te mandamos un enlace a tu correo. Ábrelo en este dispositivo para entrar (vale 15 minutos).",
  enlaceInvalido: "Ese enlace ya se usó o venció. Pide uno nuevo.",
  emailInvalido: "Escribe un correo válido.",
  necesitasEntrar: "Entra con tu correo para continuar.",
  sinCreditos: "No tienes créditos. Compra un paquete para desbloquear el reporte completo.",
  desbloqueado: "Listo: el reporte completo está desbloqueado.",
  pagosNoConfigurados: "Los pagos todavía no están activos. Escríbenos para comprar créditos.",
  paqueteInvalido: "Ese paquete no existe.",
  llaveApiInvalida: "Llave de API inválida o revocada.",
  sinCreditosApi: "Sin créditos. Compra un paquete en tu cuenta para seguir usando la API.",
};

export const BLOQUEO = {
  titulo: "Desbloquea el reporte completo",
  detalle: "Con 1 crédito ves todo el detalle y puedes descargarlo en PDF. Al desbloquearlo, cualquiera con el enlace lo verá completo.",
  boton: "Desbloquear · 1 crédito",
  bienvenida: "Tu primer reporte completo es gratis al crear tu cuenta.",
};

export const SIGUIENTES_PASOS_BASE = [
  "Visita la zona en dos horarios distintos (mañana y tarde) y cuenta cuánta gente pasa frente al local.",
  "Entra a 2 o 3 competidores cercanos: revisa precios, horario y qué tan llenos están.",
  "Pide al arrendador el historial del local: qué negocios hubo antes y por qué cerraron.",
  "Usa la calculadora de Sherlok para confirmar cuántos clientes al día necesitas para cubrir la renta.",
];
