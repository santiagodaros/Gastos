import { describe, expect, it } from "vitest";
import { detectarRecurrentes, proximaConDia, semanaDelMes } from "../prevision";

describe("previsión", () => {
  it("próxima fecha con día del mes, ajustando a fin de mes", () => {
    const f = proximaConDia(31, new Date(2027, 1, 10)); // febrero
    expect([f.getMonth() + 1, f.getDate()]).toEqual([2, 28]);
    const g = proximaConDia(5, new Date(2026, 11, 26));
    expect([g.getMonth() + 1, g.getDate()]).toEqual([1, 5]);
  });
  it("semana del mes", () => { expect(semanaDelMes(new Date(2027, 0, 1))).toBe(1); expect(semanaDelMes(new Date(2027, 0, 29))).toBe(5); });
  it("detecta gastos que se repiten 3 meses con monto parecido y no son fijos", () => {
    const g = (fecha: string, monto: number, nombre = "Gimnasio X") => ({ nombre, monto, moneda: "ARS", categoria: "Salud", fecha, mes: 0, anio: 0 });
    const hist = [g("2026-10-05", 30000), g("2026-11-05", 30500), g("2026-12-05", 30000), g("2026-12-06", 500, "Café")];
    const r = detectarRecurrentes(hist, [], { anio: 2026, mes: 12 });
    expect(r.map((x) => x.nombre)).toEqual(["Gimnasio X"]);
    expect(detectarRecurrentes(hist, ["Gimnasio X"], { anio: 2026, mes: 12 })).toHaveLength(0);
  });
});
