import { describe, expect, it } from "vitest";
import { estadoSobres, reservaSobres, type GastoIn, type SobreIn } from "../sobres";

const sobre = (o: Partial<SobreIn> = {}): SobreIn => ({ id: 1, nombre: "Uber", categoria: "Uber", categorias: ["Uber", "Cabify"], monto: 100, moneda: "ARS", ...o });
const g = (monto: number, fecha: string, o: Partial<GastoIn> = {}): GastoIn => ({ id: Math.random(), monto, moneda: "ARS", categoria: "Uber", fecha, mes: 1, anio: 2027, ...o });
const ciclo = { anio: 2026, mes: 12 };
const est = (gastos: GastoIn[], s = sobre(), movs: never[] = []) =>
  estadoSobres({ sobres: [s], gastos, movs, dolar: 1000, ciclo, hoy: new Date(2026, 11, 20) })[0];

describe("sobres", () => {
  it("se miden por fecha de compra, no por el mes en que se paga el resumen", () => {
    expect(est([g(40, "2026-12-05", { mes: 1 })]).gastado).toBe(40); // compra en diciembre, impacta en enero
    expect(est([g(40, "2026-11-20", { mes: 12 })]).gastado).toBe(0); // compra en noviembre
  });
  it("agrupa varias categorías", () => {
    expect(est([g(30, "2026-12-05"), g(20, "2026-12-06", { categoria: "Cabify" }), g(99, "2026-12-07", { categoria: "Otra" })]).gastado).toBe(50);
  });
  it("semáforo: verde <80%, amarillo 80–100%, rojo >100%", () => {
    expect(est([g(79, "2026-12-05")]).estado).toBe("ok");
    expect(est([g(80, "2026-12-05")]).estado).toBe("warn");
    expect(est([g(101, "2026-12-05")]).estado).toBe("bad");
  });
  it("el tope puntual de un mes pisa el tope general", () => {
    expect(est([], sobre({ topes_mes: { "2026-12": 40 } })).topeEfectivo).toBe(40);
    expect(est([], sobre({ topes_mes: { "2027-1": 40 } })).topeEfectivo).toBe(100);
  });
  it("la compensación mueve tope entre sobres", () => {
    const r = estadoSobres({ sobres: [sobre({ id: 1 }), sobre({ id: 2, nombre: "Otro", categoria: "X", categorias: ["X"] })], gastos: [], dolar: 1000, ciclo, hoy: new Date(2026, 11, 20),
      movs: [{ tipo: "compensacion", sobre_origen: 2, sobre_destino: 1, monto: 30, anio: 2026, mes: 12 }] });
    expect([r[0].topeEfectivo, r[1].topeEfectivo]).toEqual([130, 70]);
  });
  it("reserva el tope completo que todavía no gastaste", () => {
    expect(reservaSobres([est([g(40, "2026-12-05")])])).toBe(60);
  });
});
