import { describe, expect, it } from "vitest";
import { evaluarWish } from "../wishPlan";
import { CONFIG_VACIA, type PlanConfig } from "../plan";
import type { Ingresos } from "../../api_client";

const M = (anio: number, mes: number) => ({ anio, mes });
const cfg: PlanConfig = { ...CONFIG_VACIA, excedenteOrden: [1], metasPlan: { "1": { tramos: [{ id: "a", tipo: "excedente", monto: 0, moneda: "ARS", desde: M(2027, 1), hasta: null, hastaObjetivo: true }], retiros: [] } } };
const ctx = { plan: { dolar: 1000, ingresos: [{ id: 1, mes: 1, anio: 2027, sueldo: 1000, otros: 0 } as Ingresos], fijos: [], cuotas: [], gastosReales: new Map(), variableBase: 200, cfg },
  metas: [{ id: 1, nombre: "Fondo", objetivo: 3900, acumulado: 0, moneda: "ARS", tasa_rendimiento: 0, prioridad: 1 }], reales: new Map(), tc: 1000, inicio: M(2027, 1) };

describe("wishlist vs plan", () => {
  it("una compra chica no cambia nada", () => {
    expect(evaluarWish({ precio: 0.01, moneda: "ARS", pago: "contado", cuotas: 1, cuando: "2027-03-01" }, ctx).veredicto).toBe("ok");
  });
  it("una compra que consume el excedente retrasa el fondo", () => {
    const r = evaluarWish({ precio: 800, moneda: "ARS", pago: "contado", cuotas: 1, cuando: "2027-02-01" }, ctx);
    expect(r.veredicto).toBe("retrasa");
    expect(r.mesesRetraso).toBeGreaterThan(0);
  });
});
