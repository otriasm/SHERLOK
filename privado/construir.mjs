// Arma el sitio privado para Netlify: node privado/construir.mjs
// - privado/netlify/functions/reporte.mjs  (función empaquetada, con el Censo y la calibración dentro)
// - privado/public/index.html              (la página)
import { build } from "esbuild";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const aqui = path.dirname(fileURLToPath(import.meta.url));
mkdirSync(path.join(aqui, "netlify/functions"), { recursive: true });
mkdirSync(path.join(aqui, "public"), { recursive: true });

await build({
  entryPoints: [path.join(aqui, "fuente/reporte.ts")],
  outfile: path.join(aqui, "netlify/functions/reporte.mjs"),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node20",
  minify: true,
  legalComments: "none",
  banner: { js: "// Generado por privado/construir.mjs. No editar a mano." },
});

const { GIROS } = await import("../src/domain/giros.ts").catch(async () => {
  // Sin tsx: lee los ids y nombres del archivo fuente.
  const s = readFileSync(path.join(aqui, "../src/domain/giros.ts"), "utf8");
  const giros = [...s.matchAll(/id: "([a-z]+)",\n\s+nombre: "([^"]+)"/g)].map((m) => ({ id: m[1], nombre: m[2] }));
  return { GIROS: giros };
});
const esc = (t) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const opciones = GIROS.map((g) => `<option value="${esc(g.id)}">${esc(g.nombre)}</option>`).join("");
const girosJson = JSON.stringify(GIROS.map((g) => ({ id: g.id, nombre: g.nombre, sinonimos: g.sinonimos ?? [] }))).replace(/</g, "\\u003c");
const cuerpo = readFileSync(path.join(aqui, "plantilla.html"), "utf8").replace("__GIROS__", opciones).replace("__GIROS_JSON__", girosJson);
writeFileSync(path.join(aqui, "public/index.html"), `<!doctype html>\n<html lang="es-MX">\n<meta charset="utf-8">\n${cuerpo}\n</html>\n`);
console.log(`Listo: función y página con ${GIROS.length} giros.`);
