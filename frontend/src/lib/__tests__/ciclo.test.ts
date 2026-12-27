import { describe, expect, it } from "vitest";
import { cicloDe, rangoCiclo, ultimoHabil, esHabil, sumarMes } from "../ciclo";

const d = (y: number, m: number, day: number) => new Date(y, m - 1, day);

describe("mes de cobro", () => {
  it("el último día hábil de diciembre 2026 es el 31 (jueves)", () => {
    expect(ultimoHabil(2026, 12).getDate()).toBe(31);
  });
  it("el día de cobro arranca el mes siguiente", () => {
    expect(cicloDe(d(2026, 11, 30))).toEqual({ anio: 2026, mes: 12 });
    expect(cicloDe(d(2026, 12, 30))).toEqual({ anio: 2026, mes: 12 });
    expect(cicloDe(d(2026, 12, 31))).toEqual({ anio: 2027, mes: 1 });
  });
  it("rango de diciembre 2026: 30/11 → 30/12", () => {
    const r = rangoCiclo({ anio: 2026, mes: 12 });
    expect([r.desde.getMonth() + 1, r.desde.getDate()]).toEqual([11, 30]);
    expect([r.hasta.getMonth() + 1, r.hasta.getDate()]).toEqual([12, 30]);
  });
  it("feriados no son hábiles (Navidad 2026 es viernes)", () => {
    expect(esHabil(2026, 12, 25)).toBe(false);
    expect(esHabil(2026, 12, 24)).toBe(true);
  });
  it("sumarMes cruza el año", () => {
    expect(sumarMes({ anio: 2026, mes: 12 }, 1)).toEqual({ anio: 2027, mes: 1 });
    expect(sumarMes({ anio: 2027, mes: 1 }, -1)).toEqual({ anio: 2026, mes: 12 });
  });
});
