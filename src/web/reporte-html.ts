import { COMPONENTES_NSE } from "../domain/nse.js";
import { formatoEntero, formatoPorcentaje } from "../domain/texto.js";
import { SECCIONES_BLOQUEADAS, type VistaReporte } from "../domain/acceso.js";
import { AVISO_LEGAL, BLOQUEO, CONFIANZA, MARCA, VEREDICTOS } from "../messages/catalog.js";

/** Escapa texto para insertarlo en HTML. Todo lo que viene del DENUE o del usuario pasa por aquí. */
export function esc(texto: unknown): string {
  return String(texto ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** JSON seguro para incrustar dentro de <script>. */
function jsonEnScript(valor: unknown): string {
  return JSON.stringify(valor).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026");
}

function medidor(total: number): string {
  const r = 52;
  const c = 2 * Math.PI * r;
  const lleno = (Math.max(0, Math.min(100, total)) / 100) * c;
  return `<svg class="medidor" viewBox="0 0 120 120" role="img" aria-label="Puntaje ${total} de 100">
  <circle cx="60" cy="60" r="${r}" fill="none" stroke="var(--linea)" stroke-width="12"/>
  <circle cx="60" cy="60" r="${r}" fill="none" stroke="var(--acento)" stroke-width="12" stroke-linecap="round"
    stroke-dasharray="${lleno.toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 60 60)"/>
  <text x="60" y="66" text-anchor="middle" font-family="Space Grotesk, sans-serif" font-size="30" font-weight="700" fill="var(--tinta)">${total}</text>
  <text x="60" y="84" text-anchor="middle" font-size="11" fill="var(--tenue)">de 100</text>
</svg>`;
}

const lista = (items: string[], siVacia = "Sin elementos."): string =>
  items.length ? `<ul class="lista">${items.map((i) => `<li>${esc(i)}</li>`).join("")}</ul>` : `<p class="tenue">${esc(siVacia)}</p>`;

function tarjetaBloqueo(): string {
  return `<section class="tarjeta bloqueo" id="desbloquear">
    <span class="etiqueta">🔒 Reporte completo</span>
    <h2>${esc(BLOQUEO.titulo)}</h2>
    <p>${esc(BLOQUEO.detalle)}</p>
    ${lista(SECCIONES_BLOQUEADAS)}
    <div class="acciones" style="margin-top:16px">
      <button class="boton" type="button" id="boton-desbloquear">${esc(BLOQUEO.boton)}</button>
      <a class="boton secundario" href="/cuenta#comprar">Ver paquetes</a>
    </div>
    <p class="tenue" style="font-size:.9rem;margin-top:10px">${esc(BLOQUEO.bienvenida)}</p>
    <p id="error-desbloqueo" class="error" role="alert" hidden></p>
  </section>`;
}

function scriptDesbloqueo(id: string): string {
  return `<script>
(function () {
  var boton = document.getElementById("boton-desbloquear");
  if (!boton) return;
  var volver = encodeURIComponent("/r/" + ${jsonEnScript(id)} + "#desbloquear");
  boton.addEventListener("click", async function () {
    boton.disabled = true;
    var r = await fetch("/api/reportes/" + ${jsonEnScript(id)} + "/desbloquear", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    if (r.status === 401) { location.href = "/cuenta?volver=" + volver; return; }
    if (r.status === 402) { location.href = "/cuenta?volver=" + volver + "#comprar"; return; }
    if (r.ok) { location.hash = ""; location.reload(); return; }
    var d = await r.json().catch(function () { return {}; });
    var e = document.getElementById("error-desbloqueo");
    e.textContent = d.error || "No se pudo desbloquear. Intenta de nuevo.";
    e.hidden = false;
    boton.disabled = false;
  });
})();
</script>`;
}

export function renderReporte(rep: VistaReporte, opciones: { urlPublica: string; imprimir?: boolean }): string {
  const h = rep.hechos;
  const n = rep.narrativa;
  const v = VEREDICTOS[h.puntaje.veredicto];
  const p = h.poblacion;
  const fecha = new Date(rep.creadoEn).toLocaleDateString("es-MX", { year: "numeric", month: "long", day: "numeric" });
  const textoCompartir = `Reporte Sherlok: ${h.giro.nombre} en ${h.direccion} — ${v.titulo} (${h.puntaje.total}/100). ${opciones.urlPublica}`;

  const datosMapa = {
    centro: h.ubicacion,
    radios: h.radiosM,
    competidores: h.competencia.cercanos.map((c) => ({ ...c.ubicacion, nombre: c.nombre, d: c.distanciaM })),
    isocrona: h.isocrona?.geojson ?? null,
    imprimir: Boolean(opciones.imprimir),
  };

  return `<!doctype html>
<html lang="es-MX">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(h.giro.nombre)} · Reporte Sherlok</title>
<meta name="description" content="${esc(`${v.titulo} (${h.puntaje.total}/100) para ${h.giro.nombre} en ${h.direccion}`)}">
<meta name="robots" content="noindex">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap">
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css">
<link rel="stylesheet" href="/estilos.css">
</head>
<body>
<header class="barra">
  <div class="contenedor">
    <a class="marca" href="/"><span class="punto" aria-hidden="true"></span>${esc(MARCA.nombre)} <small>por ${esc(MARCA.por)}</small></a>
    <nav class="nav"><a href="/">Nuevo análisis</a><a href="/comparar">Comparador</a><a href="/calculadora">Calculadora</a></nav>
  </div>
</header>
<main class="seccion">
<div class="contenedor apilado">

  <section class="portada">
    <span class="etiqueta">Reporte de ubicación · ${esc(fecha)}</span>
    <h1>${esc(h.giro.nombre)} en <em>${esc(h.direccion)}</em></h1>
    <div class="veredicto">
      ${medidor(h.puntaje.total)}
      <div style="flex:1;min-width:220px">
        <span class="chip ${esc(h.puntaje.veredicto)}">${esc(v.titulo)}</span>
        <p style="margin-top:10px">${esc(n.recomendacion)}</p>
        <p class="tenue" style="font-size:14px">${esc(CONFIANZA[h.puntaje.confianza])}</p>
      </div>
    </div>
    <div class="acciones no-imprimir" style="margin-top:12px">
      <a class="boton" href="https://wa.me/?text=${encodeURIComponent(textoCompartir)}" target="_blank" rel="noopener">Compartir por WhatsApp</a>
      ${rep.completo ? `<a class="boton secundario" href="/r/${esc(rep.id)}.pdf">Descargar PDF</a>` : `<a class="boton secundario" href="#desbloquear">Ver reporte completo</a>`}
      <a class="boton secundario" href="/comparar">Comparar con otras zonas</a>
    </div>
  </section>

  <section class="tarjeta">
    <h2>Resumen</h2>
    <p>${esc(n.resumen)}</p>
    <div class="dos-col">
      <div><h3>Señales a favor</h3>${lista(n.senalesAFavor, "No encontramos señales claras a favor con estos datos.")}</div>
      <div><h3>Riesgos</h3>${lista(n.riesgos, "No encontramos riesgos importantes con estos datos. Aun así, visita la zona.")}</div>
    </div>
    ${n.origen === "ia" ? `<p class="tenue" style="font-size:.85rem;margin-top:12px">Texto redactado con IA a partir de las cifras de este reporte; se verificó que no agregara números.</p>` : ""}
  </section>

  <section class="tarjeta">
    <h2>Cifras clave</h2>
    <div class="cifras">
      <div class="cifra"><b>${formatoEntero(h.competencia.en1km)}</b><span>competidores a 1 km</span></div>
      <div class="cifra"><b>${formatoEntero(h.competencia.en1a2km)}</b><span>competidores de 1 a 2 km</span></div>
      <div class="cifra"><b>${p ? formatoEntero(p.poblacion) : "Sin dato"}</b><span>habitantes a 1 km</span></div>
      <div class="cifra"><b>${p ? formatoEntero(p.viviendasHabitadas) : "Sin dato"}</b><span>viviendas habitadas a 1 km</span></div>
      <div class="cifra"><b>${h.competencia.habitantesPorCompetidor !== null ? formatoEntero(h.competencia.habitantesPorCompetidor) : "—"}</b><span>habitantes por negocio del giro (contando el tuyo)</span></div>
      <div class="cifra"><b>${h.nse ? esc(h.nse.banda) : "Sin dato"}</b><span>nivel socioeconómico${h.nse ? ` (${h.nse.indice}/100)` : ""}</span></div>
    </div>
  </section>

  <section class="tarjeta">
    <h2>Mapa</h2>
    <p class="tenue">Punto analizado, radios de 1 y 2 km${rep.completo ? ", competidores" : ""}${h.isocrona ? ` y alcance a pie de ${h.isocrona.minutos.join(", ")} minutos` : ""}.</p>
    <div id="mapa" class="mapa" role="img" aria-label="Mapa de la zona con competidores"></div>
  </section>

  <section class="tarjeta">
    <h2>Cómo se calculó el puntaje</h2>
    <div class="tabla-scroll"><table>
      <thead><tr><th>Componente</th><th>Peso</th><th style="min-width:140px">Valor</th><th>Por qué</th></tr></thead>
      <tbody>
      ${h.puntaje.componentes
        .map(
          (c) => `<tr><td>${esc(c.nombre)}</td><td>${Math.round(c.peso * 100)}%</td>
          <td><div class="barra-componente"><i style="width:${c.valor}%"></i></div><small>${c.valor}/100</small></td>
          <td>${esc(c.explicacion)}</td></tr>`,
        )
        .join("")}
      </tbody>
    </table></div>
    ${h.puntaje.avisos.length ? `<h3 style="margin-top:16px">Avisos</h3>${lista(h.puntaje.avisos)}` : ""}
  </section>

  ${rep.completo ? "" : tarjetaBloqueo()}

  ${rep.completo ? `<section class="dos-col">
    <div class="tarjeta">
      <h2>Competencia más cercana</h2>
      ${
        h.competencia.cercanos.length
          ? `<div class="tabla-scroll"><table><thead><tr><th>Negocio</th><th>Distancia</th><th>Tamaño</th></tr></thead><tbody>
          ${h.competencia.cercanos
            .slice(0, 12)
            .map((c) => `<tr><td>${esc(c.nombre)}</td><td>${formatoEntero(c.distanciaM)} m</td><td>${esc(c.estrato)}</td></tr>`)
            .join("")}
          </tbody></table></div>`
          : `<p>No hay competencia directa registrada en el DENUE a 2 km.</p>`
      }
      <p class="tenue" style="font-size:.85rem">Saturación relativa: ${
        h.competencia.saturacionRelativa === null ? "sin dato" : `${h.competencia.saturacionRelativa} (1 = igual que los alrededores)`
      }.</p>
    </div>
    <div class="tarjeta">
      <h2>Perfil del cliente</h2>
      <p>${esc(h.giro.perfilCliente)}</p>
      <h3>Generadores de flujo a 1 km</h3>
      ${
        h.generadores.porTipo.length
          ? `<ul class="lista">${h.generadores.porTipo
              .map((g) => `<li><b>${esc(g.nombre)}:</b> ${formatoEntero(g.cantidad)}${g.ejemplos.length ? ` <span class="tenue">(${esc(g.ejemplos.join(", "))})</span>` : ""}</li>`)
              .join("")}</ul>`
          : `<p class="tenue">No se encontraron generadores de flujo en el DENUE a 1 km.</p>`
      }
    </div>
  </section>` : ""}

  <section class="dos-col">
    <div class="tarjeta">
      <h2>Población a 1 km</h2>
      ${
        p
          ? `<ul class="lista">
          <li>${formatoEntero(p.poblacion)} habitantes en ${formatoEntero(p.agebs)} AGEB.</li>
          <li>${formatoEntero(p.viviendasHabitadas)} viviendas habitadas.</li>
          <li>${formatoEntero(p.poblacionOcupada)} personas ocupadas${p.poblacion12ymas > 0 ? ` (${formatoPorcentaje(p.poblacionOcupada / p.poblacion12ymas)} de quienes tienen 12 años o más)` : ""}.</li>
          ${p.escolaridadPromedio !== null ? `<li>Escolaridad promedio: ${p.escolaridadPromedio} años.</li>` : ""}
          ${p.conAuto !== null ? `<li>Viviendas con auto: ${formatoPorcentaje(p.conAuto)}.</li>` : ""}
          ${p.conInternet !== null ? `<li>Viviendas con internet: ${formatoPorcentaje(p.conInternet)}.</li>` : ""}
        </ul>
        <p class="tenue" style="font-size:.85rem">El nivel socioeconómico es un índice propio de Sherlok (${COMPONENTES_NSE.map((c) => `${c.nombre.toLowerCase()} ${Math.round(c.peso * 100)}%`).join(", ")}). No es la regla AMAI.</p>`
          : `<p>Todavía no hay datos del Censo cargados para esta zona.</p>`
      }
    </div>
    ${rep.completo ? `<div class="tarjeta">
      <h2>Entorno comercial a 1 km</h2>
      <p>${formatoEntero(h.entorno.negocios1km)} negocios registrados en el DENUE.</p>
      ${h.entorno.principalesClases.length ? `<ul class="lista">${h.entorno.principalesClases.map((c) => `<li>${esc(c.clase)}: ${formatoEntero(c.cantidad)}</li>`).join("")}</ul>` : ""}
      <h3 style="margin-top:16px">Otros giros con menos competencia</h3>
      ${
        h.oportunidades.length
          ? `<ul class="lista">${h.oportunidades
              .map(
                (o) =>
                  `<li>${esc(o.nombre)}: ${formatoEntero(o.negocios1km)} a 1 km${o.habitantesPorNegocio !== null ? ` · ${formatoEntero(o.habitantesPorNegocio)} habitantes por negocio` : ""}</li>`,
              )
              .join("")}</ul>`
          : ""
      }
    </div>` : `<div class="tarjeta"><h2>Entorno comercial a 1 km</h2><p>${formatoEntero(h.entorno.negocios1km)} negocios registrados en el DENUE.</p><p class="tenue">El desglose por actividad y los giros con menos competencia vienen en el reporte completo.</p></div>`}
  </section>

  ${rep.completo ? `<section class="tarjeta">
    <h2>Siguientes pasos</h2>
    ${lista(n.siguientesPasos)}
  </section>` : ""}

  <section class="tarjeta">
    <h2>Fuentes y límites</h2>
    ${lista(h.fuentes)}
    <p class="tenue" style="margin-top:12px">${esc(AVISO_LEGAL)} El DENUE puede no incluir negocios muy recientes o informales; confirma en campo.</p>
  </section>

</div>
</main>
${rep.completo ? "" : scriptDesbloqueo(rep.id)}
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<script>
(function () {
  var d = ${jsonEnScript(datosMapa)};
  if (!window.L) { document.getElementById("mapa").textContent = "No se pudo cargar el mapa."; return; }
  var mapa = L.map("mapa", { scrollWheelZoom: false, zoomAnimation: !d.imprimir }).setView([d.centro.lat, d.centro.lng], 14);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19, attribution: "&copy; colaboradores de OpenStreetMap"
  }).addTo(mapa);
  if (d.isocrona) {
    L.geoJSON(d.isocrona, { style: { color: "#694ed6", weight: 1, fillOpacity: 0.08 } }).addTo(mapa);
  }
  L.circle([d.centro.lat, d.centro.lng], { radius: d.radios[1], color: "#5b5670", weight: 1, dashArray: "4 6", fill: false }).addTo(mapa);
  L.circle([d.centro.lat, d.centro.lng], { radius: d.radios[0], color: "#694ed6", weight: 2, fillOpacity: 0.06 }).addTo(mapa);
  d.competidores.forEach(function (c) {
    L.circleMarker([c.lat, c.lng], { radius: 6, color: "#ffffff", fillColor: "#c137a2", weight: 1.5, fillOpacity: 0.9 })
      .bindTooltip(c.nombre.replace(/[<>&]/g, "") + " · " + c.d + " m").addTo(mapa);
  });
  L.marker([d.centro.lat, d.centro.lng]).bindTooltip("Punto analizado").addTo(mapa);
  mapa.fitBounds(L.latLng(d.centro.lat, d.centro.lng).toBounds(d.radios[1] * 2.1));
})();
</script>
</body>
</html>`;
}
