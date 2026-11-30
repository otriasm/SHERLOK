-- Sherlok: esquema para producción (Postgres 15+ con PostGIS, p. ej. Supabase).
-- Hoy el servidor usa almacén y censo en memoria; esta migración es el siguiente paso.

create extension if not exists postgis;

-- Reportes generados. `hechos` y `narrativa` se guardan como JSON tal cual los produce el motor.
create table if not exists reportes (
  id           text primary key,
  creado_en    timestamptz not null default now(),
  usuario_id   uuid,                       -- null mientras no haya cuentas
  giro_id      text not null,
  ubicacion    geography(point, 4326) not null,
  puntaje      smallint not null check (puntaje between 0 and 100),
  veredicto    text not null check (veredicto in ('avanzar', 'negociar', 'buscar_otra_zona')),
  confianza    text not null check (confianza in ('alta', 'media', 'baja')),
  hechos       jsonb not null,
  narrativa    jsonb not null
);
create index if not exists reportes_usuario_idx on reportes (usuario_id, creado_en desc);
create index if not exists reportes_ubicacion_idx on reportes using gist (ubicacion);

-- AGEB urbanas del Censo 2020 con su geometría (para todo el país).
create table if not exists censo_ageb (
  cvegeo     text primary key,             -- ENT(2) + MUN(3) + LOC(4) + AGEB(4)
  geom       geometry(multipolygon, 4326) not null,
  centroide  geography(point, 4326) not null,
  pobtot     integer not null,
  p12ymas    integer not null,
  pocupada   integer not null,
  tvivhab    integer not null,
  graproes   numeric(4, 2),
  vph_autom  integer,
  vph_inter  integer,
  vph_pc     integer
);
create index if not exists censo_ageb_centroide_idx on censo_ageb using gist (centroide);

-- Consulta equivalente a CensoEnMemoria.resumen(centro, radio):
--   select count(*) agebs, sum(pobtot) poblacion, ...
--   from censo_ageb
--   where st_dwithin(centroide, st_makepoint(:lng, :lat)::geography, :radio_m);

-- Compras de paquetes de reportes (Stripe / Mercado Pago).
create table if not exists creditos (
  usuario_id  uuid primary key,
  disponibles integer not null default 0 check (disponibles >= 0),
  actualizado timestamptz not null default now()
);
