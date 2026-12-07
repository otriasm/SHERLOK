# Datos del INEGI: cómo conseguirlos y cargarlos

Sherlok usa dos fuentes del INEGI. Ambas son gratuitas.

## 1. DENUE (negocios), por API

1. Entra a la sección **API del DENUE** en el portal del INEGI y solicita tu token. Llega por correo.
2. Ponlo en `.env` como `DENUE_TOKEN`.
3. Sherlok usa el método **Buscar**: `/consulta/Buscar/todos/{lat},{lng}/2000/{token}`.
   Una sola consulta de todos los negocios a 2 km. De ahí salen la competencia, los generadores de flujo y el entorno.

Límites del API: el radio máximo es de 5,000 m. Una zona muy densa (Centro, Roma o Polanco en CDMX) puede devolver miles de registros y tardar varios segundos.

## 2. Censo 2020 por AGEB (población), por archivos

Necesitas dos archivos de la entidad que quieras (ejemplo: CDMX = 09):

| Archivo | Dónde | Qué trae |
|---|---|---|
| **Principales resultados por AGEB y manzana urbana**, Censo 2020, CSV de la entidad (p. ej. `RESAGEBURB_09CSV20.csv`) | Portal del INEGI › Censo 2020 › Datos abiertos | Población, viviendas, escolaridad, bienes por AGEB |
| **Marco Geoestadístico 2020**, capa de AGEB urbanas de la entidad (`09a.shp`) | Portal del INEGI › Marco Geoestadístico | Polígono de cada AGEB |

Convierte el shapefile a GeoJSON en coordenadas geográficas (WGS84) con GDAL:

```bash
ogr2ogr -f GeoJSON -t_srs EPSG:4326 data/raw/09a.geojson data/raw/09a.shp
```

Genera el archivo que lee Sherlok:

```bash
npm run censo:cargar -- data/raw/RESAGEBURB_09CSV20.csv data/raw/09a.geojson data/censo-09.json
```

Y en `.env`:

```
CENSO_ARCHIVOS=data/censo-09.json
```

Para varias entidades, sepáralas por coma: `data/censo-09.json,data/censo-15.json`.

### Qué columnas se usan

`POBTOT`, `P_12YMAS`, `POCUPADA`, `TVIVHAB`, `GRAPROES`, `VPH_AUTOM`, `VPH_INTER`, `VPH_PC`. Solo se toman los renglones de total por AGEB (`MZA = 000`). Los valores `*` (reservados por confidencialidad) y `N/D` se tratan como "sin dato".

Los archivos en `data/raw/` y `data/censo-*.json` no se suben al repo (están en `.gitignore`). Son públicos, pero pesan.

## 3. Actualizar el Censo 2020 a 2025 (Encuesta Intercensal 2025)

La Encuesta Intercensal (EIC) 2025, publicada el 22 de septiembre de 2026, es más reciente que el Censo 2020, pero **solo llega hasta municipio y localidades de 50 mil habitantes o más**: no trae datos por AGEB. Por eso no sustituye al Censo en Sherlok; se usa para actualizarlo.

1. Descarga el archivo «Principales resultados por localidad de 50 000 y más habitantes» (`conjunto_de_datos_eic2025_105_csv.zip`) desde https://www.inegi.org.mx/programas/eic/2025/ y descomprímelo.
2. Para cada entidad, con el CSV del Censo 2020 por AGEB (paso 2) y el JSON que ya generaste:

```bash
npm run censo:actualizar -- conjunto_datos_eic2025_105.csv conjunto_de_datos_ageb_urbana_09_cpv2020.csv data/censo-09.json data/censo-09-2025.json
```

A cada AGEB se le aplica el crecimiento de su municipio (población 2025 ÷ población 2020). Es una estimación: supone que todas las colonias del municipio crecieron igual. Los promedios (escolaridad) no cambian.
3. Vuelve a calibrar con el archivo nuevo (`npm run calibrar`) para que el puntaje compare contra la población de 2025.

Resultado en CDMX (16 alcaldías) y Estado de México (125 municipios): la población urbana pasa de 9.14 a 9.09 millones en CDMX (por ejemplo, Cuauhtémoc baja 7.4%) y de 14.43 a 14.82 millones en Edomex.
