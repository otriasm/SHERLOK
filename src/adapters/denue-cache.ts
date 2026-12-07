import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { gunzipSync, gzipSync } from "node:zlib";
import type { LatLng } from "../domain/geo.js";
import type { Negocio } from "../domain/tipos.js";
import type { Directorio } from "../ports.js";

/**
 * Caché del DENUE en SQLite. Una zona densa son ~19 mil negocios (~14 MB) y de 3 a 20 s;
 * desde caché son milisegundos. El DENUE se actualiza pocas veces al año, así que 7 días es seguro.
 *
 * La clave redondea el centro a 4 decimales (~11 m): dos consultas casi en el mismo punto comparten
 * resultado. Se consulta al DENUE con ese centro redondeado para que la caché sea exacta.
 * Las respuestas vacías no se guardan (pueden ser fallas de la API).
 */
export interface OpcionesCache {
  archivo: string;
  ttlMs?: number;
  maxEntradas?: number;
  ahora?: () => number;
}

export class DirectorioConCache implements Directorio {
  private readonly db: DatabaseSync;
  private readonly ttlMs: number;
  private readonly maxEntradas: number;
  private readonly ahora: () => number;
  private readonly enCurso = new Map<string, Promise<Negocio[]>>();
  aciertos = 0;
  fallos = 0;

  constructor(
    private readonly origen: Directorio,
    opciones: OpcionesCache,
  ) {
    if (opciones.archivo !== ":memory:") mkdirSync(path.dirname(opciones.archivo), { recursive: true });
    this.db = new DatabaseSync(opciones.archivo);
    this.db.exec(`pragma journal_mode = wal;
      create table if not exists cache_denue (clave text primary key, guardado_en integer not null, datos blob not null);
      create index if not exists cache_denue_fecha on cache_denue(guardado_en);`);
    this.ttlMs = opciones.ttlMs ?? 7 * 24 * 3600 * 1000;
    this.maxEntradas = opciones.maxEntradas ?? 2_000;
    this.ahora = opciones.ahora ?? Date.now;
  }

  async buscar(centro: LatLng, radioM: number, condicion: string): Promise<Negocio[]> {
    const redondeado = { lat: Math.round(centro.lat * 1e4) / 1e4, lng: Math.round(centro.lng * 1e4) / 1e4 };
    const clave = `${redondeado.lat.toFixed(4)},${redondeado.lng.toFixed(4)}|${Math.round(radioM)}|${condicion.trim().toLowerCase()}`;

    const fila = this.db.prepare("select guardado_en, datos from cache_denue where clave = ?").get(clave) as
      | { guardado_en: number; datos: Uint8Array }
      | undefined;
    if (fila && this.ahora() - fila.guardado_en < this.ttlMs) {
      this.aciertos++;
      return JSON.parse(gunzipSync(fila.datos).toString("utf8")) as Negocio[];
    }

    // Dos reportes del mismo punto a la vez (p. ej. el comparador) comparten una sola consulta.
    const pendiente = this.enCurso.get(clave);
    if (pendiente) return pendiente;
    this.fallos++;
    const promesa = this.origen
      .buscar(redondeado, radioM, condicion)
      .then((negocios) => {
        if (negocios.length > 0) this.guardar(clave, negocios);
        return negocios;
      })
      .finally(() => this.enCurso.delete(clave));
    this.enCurso.set(clave, promesa);
    return promesa;
  }

  private guardar(clave: string, negocios: Negocio[]): void {
    this.db
      .prepare("insert into cache_denue (clave, guardado_en, datos) values (?, ?, ?) on conflict(clave) do update set guardado_en = excluded.guardado_en, datos = excluded.datos")
      .run(clave, this.ahora(), gzipSync(JSON.stringify(negocios)));
    this.db.prepare("delete from cache_denue where guardado_en < ?").run(this.ahora() - this.ttlMs);
    this.db
      .prepare("delete from cache_denue where clave in (select clave from cache_denue order by guardado_en desc limit -1 offset ?)")
      .run(this.maxEntradas);
  }

  cerrar(): void {
    this.db.close();
  }
}
