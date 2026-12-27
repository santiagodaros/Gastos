import { describe, expect, it } from "vitest";
import { CONFIG_VACIA, proyectarPlan, type PlanConfig } from "../plan";
import { proyectarMetas } from "../metasPlan";
import type { Ingresos } from "../../api_client";

const M = (anio: number, mes: number) => ({ anio, mes });
const base = (cfg: PlanConfig, meses = 6, extra: Record<string, unknown> = {}) =>
  proyectarPlan({ inicio: M(2027, 1), meses, dolar: 1000, ingresos: [{ id: 1, mes: 1, anio: 2027, sueldo: 1000, otros: 0 } as Ingresos], fijos: [], cuotas: [],
    gastosReales: new Map(), variableBase: 200, cfg, sinAportes: true, ...extra });

describe("proyección", () => {
  it("proyecta el aguinaldo estimado en junio y diciembre", () => {
    const r = base({ ...CONFIG_VACIA, aguinaldo: { meses: [6, 12], pct: 50 } }, 6);
    expect(r[4].extrasIng).toBe(0);
    expect(r[5].extrasIng).toBe(500);
  });
  it("el ajuste de sueldo se aplica desde su mes", () => {
    const r = base({ ...CONFIG_VACIA, ajustes: [{ mes: 4, pct: 10 }] }, 6);
    expect(Math.round(r[2].ingresos)).toBe(1000);
    expect(Math.round(r[3].ingresos)).toBe(1100);
  });
  it("el tope de sobres de un mes puntual pisa el general", () => {
    const r = base(CONFIG_VACIA, 3, { variableMes: new Map([["2027-1", 50]]) });
    expect(r[0].variables).toBe(50);
    expect(r[1].variables).toBe(200);
  });
});

describe("plan de aportes por meta", () => {
  const metas = [
    { id: 1, nombre: "Fondo", objetivo: 1000, acumulado: 0, moneda: "ARS", tasa_rendimiento: 0, prioridad: 1 },
    { id: 2, nombre: "USD", objetivo: 0, acumulado: 0, moneda: "USD", tasa_rendimiento: 0, prioridad: 3 },
    { id: 3, nombre: "Reserva", objetivo: 300, acumulado: 0, moneda: "ARS", tasa_rendimiento: 0, prioridad: 2 },
  ];
  const cfg: PlanConfig = { ...CONFIG_VACIA, excedenteOrden: [1, 2], metasPlan: {
    "1": { tramos: [{ id: "a", tipo: "excedente", monto: 0, moneda: "ARS", desde: M(2027, 1), hasta: null, hastaObjetivo: true }], retiros: [] },
    "2": { tramos: [], retiros: [] },
    "3": { tramos: [{ id: "b", tipo: "fijo", monto: 100, moneda: "ARS", desde: M(2027, 1), hasta: M(2027, 3) }], retiros: [{ id: "r", monto: 300, en: M(2027, 4), motivo: "uso" }] },
  } };
  const res = () => proyectarMetas({ base: base(cfg, 6), metas, cfg, tc: 1000, reales: new Map(), hoyISO: "2027-01-01" });

  it("el excedente llena el fondo hasta el objetivo y lo que sobra pasa a la meta en USD", () => {
    const r = res(); const fondo = r.metas.find((m) => m.metaId === 1)!; const usd = r.metas.find((m) => m.metaId === 2)!;
    expect(fondo.saldos[fondo.saldos.length - 1]).toBe(1000);
    expect(fondo.llegada).not.toBeNull();
    expect(usd.saldos[usd.saldos.length - 1]).toBeGreaterThan(0);
  });
  it("nunca se reparte más que el libre (sin doble cuenta)", () => {
    for (const m of res().meses) expect(m.aportes).toBeLessThanOrEqual(m.libreAntes + 0.01);
  });
  it("aporta, y el retiro devuelve el saldo a cero", () => {
    const rv = res().metas.find((m) => m.metaId === 3)!;
    expect(rv.saldos[2]).toBe(300);
    expect(rv.saldos[3]).toBe(0);
  });
  it("el depósito real del mes en curso reemplaza al planificado", () => {
    const r = proyectarMetas({ base: base(cfg, 3), metas, cfg, tc: 1000, reales: new Map([[3, new Map([["2027-1", 60]])]]), hoyISO: "2027-01-01" });
    const rv = r.metas.find((m) => m.metaId === 3)!;
    expect(rv.planActual).toBe(100);
    expect(rv.realActual).toBe(60);
  });
});
