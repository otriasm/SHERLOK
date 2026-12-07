import { describe, expect, it } from "vitest";
import type { AgebCenso } from "../src/adapters/censo-json.js";
import { actualizarAgebs, factoresMunicipales, poblacion2020PorMunicipio, poblacion2025PorMunicipio } from "../src/census/actualizar.js";

describe("actualizar el Censo 2020 con la Encuesta Intercensal 2025", () => {
  const eic = [
    "CVEGEO,CVE_ENT,NOM_ENT,CVE_MUN,NOM_MUN,CVE_LOC,NOM_LOC,ESTIMADOR,POBTOT",
    '090150000,09,"Ciudad de México",015,"Cuauhtémoc",0000,"Total del municipio",Valor,505637',
    '090150000,09,"Ciudad de México",015,"Cuauhtémoc",0000,"Total del municipio","Error estándar",1200',
    '090050001,09,"Ciudad de México",005,"Gustavo A. Madero",0001,"Ciudad de México",Valor,999',
    '090050000,09,"Ciudad de México",005,"Gustavo A. Madero",0000,"Total del municipio",Valor,1195789',
  ].join("\n");
  const censo = [
    "ENTIDAD,NOM_ENT,MUN,NOM_MUN,LOC,NOM_LOC,AGEB,MZA,POBTOT",
    '09,"Ciudad de México",015,"Cuauhtémoc",0000,"Total del municipio",0000,000,545884',
    '09,"Ciudad de México",005,"Gustavo A. Madero",0000,"Total del municipio",0000,000,1173351',
    '09,"Ciudad de México",015,"Cuauhtémoc",0001,"Ciudad de México",0610,000,1000',
  ].join("\n");

  it("lee la población municipal de cada censo", () => {
    expect(poblacion2025PorMunicipio(eic)).toEqual({ "09015": 505_637, "09005": 1_195_789 });
    expect(poblacion2020PorMunicipio(censo)).toEqual({ "09015": 545_884, "09005": 1_173_351 });
  });

  it("calcula el factor 2025 ÷ 2020 y descarta los sospechosos", () => {
    const f = factoresMunicipales(poblacion2020PorMunicipio(censo), poblacion2025PorMunicipio(eic));
    expect(f["09015"]).toBe(0.9263);
    expect(f["09005"]).toBe(1.0191);
    expect(factoresMunicipales({ "09001": 100 }, { "09001": 300 })).toEqual({}); // ×3: no es creíble
  });

  it("escala los conteos con el factor del municipio y deja intactos los promedios y los municipios sin factor", () => {
    const base: AgebCenso = {
      cvegeo: "0901500010610", lat: 19.4, lng: -99.1, pobtot: 1_000, p12ymas: 800, pocupada: 500, tvivhab: 400,
      graproes: 13.2, vphAutom: 200, vphInter: 350, vphPc: null,
    };
    const { agebs, sinFactor } = actualizarAgebs([base, { ...base, cvegeo: "0999900010610" }], { "09015": 0.9263 });
    expect(agebs[0]).toMatchObject({ pobtot: 926, p12ymas: 741, pocupada: 463, tvivhab: 371, graproes: 13.2, vphAutom: 185, vphInter: 324, vphPc: null });
    expect(agebs[1]).toEqual({ ...base, cvegeo: "0999900010610" });
    expect(sinFactor).toBe(1);
    // La proporción de viviendas con auto no cambia por el ajuste (se escala igual el numerador y el denominador).
    expect(agebs[0]!.vphAutom! / agebs[0]!.tvivhab).toBeCloseTo(base.vphAutom! / base.tvivhab, 2);
  });
});
