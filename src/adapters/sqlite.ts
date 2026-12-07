import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Reporte } from "../domain/tipos.js";
import type { AlmacenReportes, Cuentas, ResultadoDesbloqueo, ResumenReporte, Usuario } from "../ports.js";

/**
 * Persistencia en SQLite (módulo integrado de Node, sin dependencias). Sirve para una instancia;
 * con varias, implementar los mismos puertos sobre Postgres (db/migrations/001_init.sql).
 *
 * Seguridad: los tokens de acceso, sesiones y llaves de API se guardan como hash SHA-256;
 * en claro solo existen en el correo, la cookie o la pantalla donde se muestran una vez.
 */
export interface OpcionesSqlite {
  archivo: string;
  creditosBienvenida?: number;
  ahora?: () => Date;
}

const ESQUEMA = `
pragma journal_mode = wal;
pragma foreign_keys = on;

create table if not exists usuarios (
  id text primary key,
  email text not null unique,
  creado_en text not null
);

create table if not exists enlaces_acceso (
  token_hash text primary key,
  email text not null,
  expira_en text not null,
  usado_en text
);

create table if not exists sesiones (
  token_hash text primary key,
  usuario_id text not null references usuarios(id),
  expira_en text not null
);

-- Libro de créditos: el saldo es la suma. "referencia" única hace idempotente cada movimiento.
create table if not exists movimientos (
  id integer primary key autoincrement,
  usuario_id text not null references usuarios(id),
  delta integer not null,
  motivo text not null,
  referencia text not null unique,
  creado_en text not null
);
create index if not exists movimientos_usuario on movimientos(usuario_id);

create table if not exists reportes (
  id text primary key,
  creado_en text not null,
  usuario_id text references usuarios(id),
  giro text not null,
  direccion text not null,
  puntaje integer not null,
  veredicto text not null,
  datos text not null,
  desbloqueado_por text references usuarios(id),
  desbloqueado_en text
);
create index if not exists reportes_usuario on reportes(usuario_id, creado_en);

create table if not exists llaves_api (
  hash text primary key,
  usuario_id text not null references usuarios(id),
  prefijo text not null,
  creada_en text not null,
  revocada_en text
);
`;

const sha256 = (s: string): string => createHash("sha256").update(s).digest("hex");
const token = (bytes = 32): string => randomBytes(bytes).toString("base64url");

const MIN = 60_000;
export const VIGENCIA_ENLACE_MS = 15 * MIN;
export const VIGENCIA_SESION_MS = 30 * 24 * 60 * MIN;

export class AlmacenSqlite implements AlmacenReportes, Cuentas {
  private readonly db: DatabaseSync;
  private readonly bienvenida: number;
  private readonly ahora: () => Date;

  constructor(opciones: OpcionesSqlite) {
    if (opciones.archivo !== ":memory:") mkdirSync(path.dirname(opciones.archivo), { recursive: true });
    this.db = new DatabaseSync(opciones.archivo);
    this.db.exec(ESQUEMA);
    this.bienvenida = opciones.creditosBienvenida ?? 1;
    this.ahora = opciones.ahora ?? (() => new Date());
  }

  cerrar(): void {
    this.db.close();
  }

  private iso(desplazamientoMs = 0): string {
    return new Date(this.ahora().getTime() + desplazamientoMs).toISOString();
  }

  /** BEGIN IMMEDIATE: bloquea escrituras desde el inicio, así dos cobros no leen el mismo saldo. */
  private transaccion<T>(fn: () => T): T {
    this.db.exec("begin immediate");
    try {
      const r = fn();
      this.db.exec("commit");
      return r;
    } catch (e) {
      this.db.exec("rollback");
      throw e;
    }
  }

  // ---------- Reportes ----------

  async guardar(reporte: Reporte, usuarioId: string | null = null): Promise<void> {
    this.db
      .prepare(
        `insert into reportes (id, creado_en, usuario_id, giro, direccion, puntaje, veredicto, datos)
         values (?, ?, ?, ?, ?, ?, ?, ?)
         on conflict(id) do update set datos = excluded.datos`,
      )
      .run(
        reporte.id,
        reporte.creadoEn,
        usuarioId,
        reporte.hechos.giro.nombre,
        reporte.hechos.direccion,
        reporte.hechos.puntaje.total,
        reporte.hechos.puntaje.veredicto,
        JSON.stringify(reporte),
      );
  }

  async obtener(id: string): Promise<Reporte | null> {
    const fila = this.db.prepare("select datos from reportes where id = ?").get(id) as { datos: string } | undefined;
    return fila ? (JSON.parse(fila.datos) as Reporte) : null;
  }

  async estaDesbloqueado(id: string): Promise<boolean> {
    const fila = this.db.prepare("select desbloqueado_en from reportes where id = ?").get(id) as
      | { desbloqueado_en: string | null }
      | undefined;
    return Boolean(fila?.desbloqueado_en);
  }

  async deUsuario(usuarioId: string, limite = 50): Promise<ResumenReporte[]> {
    const filas = this.db
      .prepare(
        `select id, creado_en, giro, direccion, puntaje, veredicto, desbloqueado_en from reportes
         where usuario_id = ? or desbloqueado_por = ? order by creado_en desc limit ?`,
      )
      .all(usuarioId, usuarioId, limite) as {
      id: string;
      creado_en: string;
      giro: string;
      direccion: string;
      puntaje: number;
      veredicto: string;
      desbloqueado_en: string | null;
    }[];
    return filas.map((f) => ({
      id: f.id,
      creadoEn: f.creado_en,
      giro: f.giro,
      direccion: f.direccion,
      puntaje: f.puntaje,
      veredicto: f.veredicto,
      completo: Boolean(f.desbloqueado_en),
    }));
  }

  // ---------- Acceso ----------

  async crearEnlaceAcceso(email: string): Promise<string> {
    const t = token();
    this.db
      .prepare("insert into enlaces_acceso (token_hash, email, expira_en) values (?, ?, ?)")
      .run(sha256(t), normalizarEmail(email), this.iso(VIGENCIA_ENLACE_MS));
    return t;
  }

  async canjearEnlaceAcceso(t: string): Promise<{ usuario: Usuario; nuevo: boolean } | null> {
    return this.transaccion(() => {
      const enlace = this.db
        .prepare("select email, expira_en, usado_en from enlaces_acceso where token_hash = ?")
        .get(sha256(t)) as { email: string; expira_en: string; usado_en: string | null } | undefined;
      if (!enlace || enlace.usado_en || enlace.expira_en < this.iso()) return null;
      this.db.prepare("update enlaces_acceso set usado_en = ? where token_hash = ?").run(this.iso(), sha256(t));

      const existente = this.usuarioPorEmail(enlace.email);
      if (existente) return { usuario: existente, nuevo: false };

      const usuario: Usuario = { id: randomUUID(), email: enlace.email, creadoEn: this.iso() };
      this.db.prepare("insert into usuarios (id, email, creado_en) values (?, ?, ?)").run(usuario.id, usuario.email, usuario.creadoEn);
      if (this.bienvenida > 0) this.insertarMovimiento(usuario.id, this.bienvenida, "bienvenida", `bienvenida:${usuario.id}`);
      return { usuario, nuevo: true };
    });
  }

  async crearSesion(usuarioId: string): Promise<string> {
    const t = token();
    this.db
      .prepare("insert into sesiones (token_hash, usuario_id, expira_en) values (?, ?, ?)")
      .run(sha256(t), usuarioId, this.iso(VIGENCIA_SESION_MS));
    return t;
  }

  async usuarioDeSesion(t: string): Promise<Usuario | null> {
    const fila = this.db
      .prepare(
        `select u.id, u.email, u.creado_en from sesiones s join usuarios u on u.id = s.usuario_id
         where s.token_hash = ? and s.expira_en > ?`,
      )
      .get(sha256(t), this.iso()) as { id: string; email: string; creado_en: string } | undefined;
    return fila ? { id: fila.id, email: fila.email, creadoEn: fila.creado_en } : null;
  }

  async cerrarSesion(t: string): Promise<void> {
    this.db.prepare("delete from sesiones where token_hash = ?").run(sha256(t));
  }

  // ---------- Créditos ----------

  async saldo(usuarioId: string): Promise<number> {
    return this.saldoSync(usuarioId);
  }

  async acreditar(usuarioId: string, creditos: number, motivo: string, referencia: string): Promise<boolean> {
    if (!Number.isInteger(creditos) || creditos <= 0) throw new Error("Créditos inválidos");
    return this.transaccion(() => this.insertarMovimiento(usuarioId, creditos, motivo, referencia));
  }

  async desbloquearReporte(usuarioId: string, reporteId: string): Promise<ResultadoDesbloqueo> {
    return this.transaccion(() => {
      const r = this.db.prepare("select desbloqueado_en from reportes where id = ?").get(reporteId) as
        | { desbloqueado_en: string | null }
        | undefined;
      if (!r) return "no_existe";
      if (r.desbloqueado_en) return "ya_estaba";
      if (this.saldoSync(usuarioId) < 1) return "sin_creditos";
      this.insertarMovimiento(usuarioId, -1, "reporte_completo", `desbloqueo:${reporteId}`);
      this.db
        .prepare("update reportes set desbloqueado_por = ?, desbloqueado_en = ? where id = ?")
        .run(usuarioId, this.iso(), reporteId);
      return "desbloqueado";
    });
  }

  async cobrarReporteApi(usuarioId: string, reporteId: string): Promise<boolean> {
    return this.transaccion(() => {
      if (this.saldoSync(usuarioId) < 1) return false;
      this.insertarMovimiento(usuarioId, -1, "reporte_api", `api:${reporteId}`);
      this.db
        .prepare("update reportes set usuario_id = ?, desbloqueado_por = ?, desbloqueado_en = ? where id = ?")
        .run(usuarioId, usuarioId, this.iso(), reporteId);
      return true;
    });
  }

  // ---------- API ----------

  async crearLlaveApi(usuarioId: string): Promise<string> {
    const llave = `sk_sherlok_${token(24)}`;
    this.db
      .prepare("insert into llaves_api (hash, usuario_id, prefijo, creada_en) values (?, ?, ?, ?)")
      .run(sha256(llave), usuarioId, llave.slice(0, 16), this.iso());
    return llave;
  }

  async usuarioDeLlaveApi(llave: string): Promise<Usuario | null> {
    const fila = this.db
      .prepare(
        `select u.id, u.email, u.creado_en from llaves_api k join usuarios u on u.id = k.usuario_id
         where k.hash = ? and k.revocada_en is null`,
      )
      .get(sha256(llave)) as { id: string; email: string; creado_en: string } | undefined;
    return fila ? { id: fila.id, email: fila.email, creadoEn: fila.creado_en } : null;
  }

  async revocarLlavesApi(usuarioId: string): Promise<void> {
    this.db.prepare("update llaves_api set revocada_en = ? where usuario_id = ? and revocada_en is null").run(this.iso(), usuarioId);
  }

  // ---------- Internos ----------

  private usuarioPorEmail(email: string): Usuario | null {
    const f = this.db.prepare("select id, email, creado_en from usuarios where email = ?").get(email) as
      | { id: string; email: string; creado_en: string }
      | undefined;
    return f ? { id: f.id, email: f.email, creadoEn: f.creado_en } : null;
  }

  private saldoSync(usuarioId: string): number {
    const f = this.db.prepare("select coalesce(sum(delta), 0) as saldo from movimientos where usuario_id = ?").get(usuarioId) as {
      saldo: number;
    };
    return Number(f.saldo);
  }

  /** false si la referencia ya existía (movimiento ya aplicado). */
  private insertarMovimiento(usuarioId: string, delta: number, motivo: string, referencia: string): boolean {
    const r = this.db
      .prepare("insert into movimientos (usuario_id, delta, motivo, referencia, creado_en) values (?, ?, ?, ?, ?) on conflict(referencia) do nothing")
      .run(usuarioId, delta, motivo, referencia, this.iso());
    return Number(r.changes) > 0;
  }
}

export function normalizarEmail(email: string): string {
  return email.trim().toLowerCase();
}
