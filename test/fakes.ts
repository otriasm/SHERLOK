// Dobles de prueba de cada puerto. Datos ficticios.

import { AlmacenSqlite } from "../src/adapters/sqlite.js";
import type { LatLng } from "../src/domain/geo.js";
import type { CensoZona, Hechos, Isocrona, Narrativa, Negocio } from "../src/domain/tipos.js";
import type {
  Analitica,
  Censo,
  Directorio,
  Geocodificador,
  ProveedorIsocronas,
  Redactor,
  ResultadoGeocodificacion,
} from "../src/ports.js";
import type { DependenciasMotor } from "../src/report/motor.js";
import { narrativaPlantilla } from "../src/report/plantilla.js";

export const CENTRO: LatLng = { lat: 19.4194, lng: -99.1617 };

/** Coloca un punto a `metros` hacia el norte (ángulo 0) o en el ángulo indicado. */
export function puntoA(metros: number, anguloGrados = 0, centro: LatLng = CENTRO): LatLng {
  const a = (anguloGrados * Math.PI) / 180;
  return {
    lat: centro.lat + (metros * Math.cos(a)) / 111_320,
    lng: centro.lng + (metros * Math.sin(a)) / (111_320 * Math.cos((centro.lat * Math.PI) / 180)),
  };
}

let contador = 0;
export function negocio(clase: string, metros: number, angulo = 0, nombre?: string): Negocio {
  contador++;
  return {
    id: `n${contador}`,
    nombre: nombre ?? `Negocio ${contador}`,
    clase,
    estrato: "0 a 5 personas",
    ubicacion: puntoA(metros, angulo),
  };
}

export class DirectorioFalso implements Directorio {
  llamadas: { radioM: number; condicion: string }[] = [];
  falla = false;
  constructor(private readonly negocios: Negocio[]) {}
  async buscar(_centro: LatLng, radioM: number, condicion: string): Promise<Negocio[]> {
    this.llamadas.push({ radioM, condicion });
    if (this.falla) throw new Error("sin red");
    // Simula el filtro del DENUE: "todos" o coincidencia de palabra en clase/nombre.
    return this.negocios.filter((n) => {
      const enRadio = Math.hypot(n.ubicacion.lat - CENTRO.lat, (n.ubicacion.lng - CENTRO.lng) * 0.94) * 111_320 <= radioM;
      if (!enRadio) return false;
      if (condicion === "todos") return true;
      const t = `${n.clase} ${n.nombre}`.toLowerCase();
      return t.includes(condicion.toLowerCase().slice(0, 4));
    });
  }
}

export const CENSO_EJEMPLO: CensoZona = {
  agebs: 12,
  poblacion: 25_000,
  viviendasHabitadas: 11_000,
  poblacionOcupada: 14_000,
  poblacion12ymas: 21_000,
  escolaridadPromedio: 13.5,
  conAuto: 0.55,
  conInternet: 0.85,
  conComputadora: 0.6,
};

export class CensoFalso implements Censo {
  constructor(private readonly zona: CensoZona | null = CENSO_EJEMPLO) {}
  async resumen(): Promise<CensoZona | null> {
    return this.zona;
  }
}

export class IsocronasFalsas implements ProveedorIsocronas {
  async calcular(_c: LatLng, minutos: number[]): Promise<Isocrona | null> {
    return { modo: "a_pie", minutos, geojson: { type: "FeatureCollection", features: [] } };
  }
}

export class RedactorFalso implements Redactor {
  ultimos: Hechos[] = [];
  async redactar(hechos: Hechos): Promise<Narrativa> {
    this.ultimos.push(hechos);
    return narrativaPlantilla(hechos);
  }
}

export class AnaliticaFalsa implements Analitica {
  eventos: { nombre: string; propiedades?: Record<string, string | number | boolean> }[] = [];
  evento(nombre: string, propiedades?: Record<string, string | number | boolean>): void {
    this.eventos.push({ nombre, ...(propiedades ? { propiedades } : {}) });
  }
}

export class GeocodificadorFalso implements Geocodificador {
  constructor(private readonly resultado: ResultadoGeocodificacion | null = { ubicacion: CENTRO, direccion: "Calle Ficticia 123, Roma Norte, CDMX" }) {}
  async geocodificar(): Promise<ResultadoGeocodificacion | null> {
    return this.resultado;
  }
  async direccionDe(): Promise<string | null> {
    return "Dirección ficticia, CDMX";
  }
  async expandirEnlace(): Promise<string | null> {
    return `https://www.google.com/maps/place/X/@${CENTRO.lat},${CENTRO.lng},17z`;
  }
}

/** Zona ficticia: cafeterías cerca, escuelas y oficinas, y otros comercios. */
export function negociosDeEjemplo(): Negocio[] {
  const cafe = "Cafeterías, fuentes de sodas, neverías, refresquerías y similares";
  return [
    negocio(cafe, 150, 10, "Café Uno"),
    negocio(cafe, 400, 120),
    negocio(cafe, 800, 250),
    negocio(cafe, 1_300, 40),
    negocio(cafe, 1_500, 200),
    negocio(cafe, 1_700, 300),
    negocio(cafe, 1_900, 90),
    negocio("Escuelas de educación primaria del sector privado", 300, 60, "Escuela Ficticia"),
    negocio("Escuelas de educación superior del sector privado (universidades)", 600, 180),
    negocio("Corporativos", 500, 270),
    negocio("Banca múltiple", 200, 330),
    negocio("Hospitales generales del sector privado", 900, 20),
    negocio("Comercio al por menor en tiendas de abarrotes, ultramarinos y misceláneas", 250, 45),
    negocio("Comercio al por menor en tiendas de abarrotes, ultramarinos y misceláneas", 650, 145),
    negocio("Comercio al por menor de ropa", 100, 200),
  ];
}

export function dependencias(parcial: Partial<DependenciasMotor> = {}): DependenciasMotor & {
  analitica: AnaliticaFalsa;
  redactor: Redactor;
  almacen: AlmacenSqlite;
} {
  let n = 0;
  return {
    directorio: new DirectorioFalso(negociosDeEjemplo()),
    censo: new CensoFalso(),
    isocronas: new IsocronasFalsas(),
    redactor: new RedactorFalso(),
    ahora: () => new Date("2026-11-30T12:00:00Z"),
    nuevoId: () => `rep${++n}`,
    ...parcial,
    analitica: (parcial.analitica as AnaliticaFalsa | undefined) ?? new AnaliticaFalsa(),
    almacen: (parcial.almacen as AlmacenSqlite | undefined) ?? new AlmacenSqlite({ archivo: ":memory:" }),
  };
}
