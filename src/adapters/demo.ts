import type { LatLng } from "../domain/geo.js";
import { GIROS, GENERADORES } from "../domain/giros.js";
import type { CensoZona, Negocio } from "../domain/tipos.js";
import type { Censo, Directorio } from "../ports.js";

/**
 * Datos FICTICIOS para probar la interfaz sin token del INEGI (SHERLOK_DEMO=1).
 * Son deterministas para cada punto y el reporte avisa claramente que son de demostración.
 */
export class DirectorioDemo implements Directorio {
  async buscar(centro: LatLng, radioM: number, condicion: string): Promise<Negocio[]> {
    const azar = generador(semilla(centro));
    const clases = [
      ...GIROS.map((g) => ({ clase: claseDe(g.claseDenue[0] ?? g.nombre), peso: 3 })),
      ...Object.values(GENERADORES).map((g) => ({ clase: claseDe(g.claseDenue[0] ?? g.nombre), peso: 2 })),
      { clase: "Comercio al por menor de ropa", peso: 6 },
      { clase: "Reparación mecánica en general de automóviles", peso: 4 },
    ];
    const total = condicion === "todos" ? Math.round(420 * (radioM / 1_000) ** 2) : 60;
    const negocios: Negocio[] = [];
    for (let i = 0; i < total; i++) {
      const elegido = elegir(clases, azar);
      const angulo = azar() * 2 * Math.PI;
      const dist = Math.sqrt(azar()) * radioM;
      const lat = centro.lat + (dist * Math.cos(angulo)) / 111_320;
      const lng = centro.lng + (dist * Math.sin(angulo)) / (111_320 * Math.cos((centro.lat * Math.PI) / 180));
      negocios.push({
        id: `demo-${condicion}-${i}`,
        nombre: `Negocio de demostración ${i + 1}`,
        clase: elegido,
        estrato: azar() < 0.8 ? "0 a 5 personas" : "6 a 10 personas",
        ubicacion: { lat, lng },
      });
    }
    return negocios;
  }
}

export class CensoDemo implements Censo {
  async resumen(centro: LatLng): Promise<CensoZona> {
    const azar = generador(semilla(centro) + 7);
    const poblacion = Math.round(12_000 + azar() * 20_000);
    const p12 = Math.round(poblacion * 0.82);
    return {
      agebs: 14,
      poblacion,
      viviendasHabitadas: Math.round(poblacion / 2.8),
      poblacionOcupada: Math.round(p12 * (0.5 + azar() * 0.2)),
      poblacion12ymas: p12,
      escolaridadPromedio: Math.round((9 + azar() * 6) * 10) / 10,
      conAuto: Math.round((0.3 + azar() * 0.4) * 1000) / 1000,
      conInternet: Math.round((0.55 + azar() * 0.4) * 1000) / 1000,
      conComputadora: Math.round((0.3 + azar() * 0.4) * 1000) / 1000,
    };
  }
}

const claseDe = (fragmento: string): string => fragmento.charAt(0).toUpperCase() + fragmento.slice(1);

function elegir(opciones: { clase: string; peso: number }[], azar: () => number): string {
  const total = opciones.reduce((s, o) => s + o.peso, 0);
  let r = azar() * total;
  for (const o of opciones) {
    r -= o.peso;
    if (r <= 0) return o.clase;
  }
  return opciones[0]?.clase ?? "";
}

function semilla(p: LatLng): number {
  return Math.abs(Math.round(p.lat * 1e4) * 31 + Math.round(p.lng * 1e4));
}

/** Generador pseudoaleatorio mulberry32. */
function generador(s: number): () => number {
  let a = s >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
