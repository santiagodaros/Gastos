import { describe, expect, it } from "vitest";
import { calcularResumen, cuotaEnMes, getActiveFijosForMonth } from "../finance";
import type { Cuota, GastoFijo, GastoMensual, Ingresos, IngresoExtra, PagoResumen } from "../../api_client";

const rate = () => 1000;
const ing = (sueldo: number, otros = 0): Ingresos => ({ id: 1, mes: 12, anio: 2026, sueldo, otros });
const cuota = (o: Partial<Cuota>): Cuota => ({ id: 1, nombre: "x", monto_cuota: 100, cuota_actual: 1, total_cuotas: 3, mes_inicio: 1, anio_inicio: 2027, activa: 1, moneda: "ARS", tarjeta_id: 5, categoria: "c", ...o });
const fijo = (o: Partial<GastoFijo>): GastoFijo => ({ id: 1, grupo_id: 1, nombre: "f", monto: 100, activo: 1, moneda: "ARS", mes: 1, anio: 2026, categoria: "c", ...o });
const gasto = (o: Partial<GastoMensual>): GastoMensual => ({ id: 1, mes: 12, anio: 2026, nombre: "g", monto: 100, categoria: "c", moneda: "ARS", ...o });
const sinExtras = { pagos: [] as PagoResumen[], ingresosExtra: [] as IngresoExtra[] };

describe("cuotas", () => {
  it("no se cobran antes del mes de inicio (ya están en resúmenes pagados)", () => {
    const c = cuota({ cuota_actual: 3, total_cuotas: 3, mes_inicio: 1, anio_inicio: 2027 });
    expect(cuotaEnMes(c, 2026, 12)).toBe(0);
    expect(cuotaEnMes(c, 2027, 1)).toBe(100);
    expect(cuotaEnMes(c, 2027, 2)).toBe(0);
  });
  it("recorre las cuotas restantes mes a mes", () => {
    const c = cuota({ cuota_actual: 2, total_cuotas: 4 });
    expect([1, 2, 3, 4].map((m) => cuotaEnMes(c, 2027, m))).toEqual([100, 100, 100, 0]);
  });
});

describe("fijos con versiones", () => {
  it("usa la última versión vigente y respeta las bajas", () => {
    const v = [fijo({ id: 1, mes: 12, anio: 2026, monto: 60 }), fijo({ id: 2, mes: 1, anio: 2027, monto: 50 }), fijo({ id: 3, mes: 3, anio: 2027, activo: 0 })];
    expect(getActiveFijosForMonth(v, 2026, 12)[0].monto).toBe(60);
    expect(getActiveFijosForMonth(v, 2027, 2)[0].monto).toBe(50);
    expect(getActiveFijosForMonth(v, 2027, 3)).toHaveLength(0);
  });
});

describe("«Te queda»", () => {
  it("suma solo lo cobrado, no lo que está a cobrar", () => {
    const extras = { pagos: [], ingresosExtra: [
      { id: 1, mes: 12, anio: 2026, nombre: "aguinaldo", monto: 500, moneda: "ARS", cobrado: true },
      { id: 2, mes: 12, anio: 2026, nombre: "amigos", monto: 300, moneda: "ARS", cobrado: false }] as IngresoExtra[] };
    const r = calcularResumen(2026, 12, ing(1000), [], [], [], new Set(), rate, 0, extras);
    expect(r.ingresos).toBe(1500);
    expect(r.ingresos_a_cobrar).toBe(300);
    expect(r.balance).toBe(1500);
  });
  it("depositar en una meta baja lo que te queda y retirar lo devuelve", () => {
    expect(calcularResumen(2026, 12, ing(1000), [], [], [], new Set(), rate, 400, sinExtras).balance).toBe(600);
    expect(calcularResumen(2026, 12, ing(1000), [], [], [], new Set(), rate, -100, sinExtras).balance).toBe(1100);
  });
  it("un resumen pagado por total reemplaza lo cargado de esa tarjeta (no se duplica)", () => {
    const pagos = [{ id: 1, tarjeta_id: 5, mes: 12, anio: 2026, total_ars: 700, usd: 0, usd_origen: "saldo" }] as PagoResumen[];
    const r = calcularResumen(2026, 12, ing(1000), [], [gasto({ tarjeta_id: 5, monto: 999 }), gasto({ id: 2, monto: 50 })], [], new Set(), rate, 0, { pagos, ingresosExtra: [] });
    expect(r.total_gastos).toBe(750); // 700 del resumen + 50 de un gasto sin tarjeta
    expect(r.balance).toBe(250);
  });
  it("los dólares comprados con pesos cuentan al tipo de cambio real del pago", () => {
    const pagos = [{ id: 1, tarjeta_id: 5, mes: 12, anio: 2026, total_ars: 0, usd: 10, usd_origen: "compra", tc_compra: 1630 }] as PagoResumen[];
    expect(calcularResumen(2026, 12, ing(100000), [], [], [], new Set(), rate, 0, { pagos, ingresosExtra: [] }).total_gastos).toBe(16300);
  });
  it("un consumo USD de tarjeta sin resumen pagado cuenta en pesos al dólar", () => {
    const r = calcularResumen(2027, 1, ing(100000), [fijo({ moneda: "USD", monto: 10, tarjeta_id: 5 })], [], [], new Set(), rate, 0, sinExtras);
    expect(r.gastos_fijos).toBe(10000);
  });
});
