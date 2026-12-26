/**
 * Business logic — replaces FastAPI endpoints.
 * Pure TypeScript functions: no side effects, no Supabase calls.
 */

import type {
  GastoFijo, GastoMensual, Ingresos, Cuota, PagoResumen, IngresoExtra,
  Resumen, ResumenMes, ProyeccionMes, CuotaProyectada,
} from "../api_client";

// ─── Currency ────────────────────────────────────────────────────────────────

export function pesificar(monto: number, moneda: string, dolarRate: number): number {
  return moneda === "USD" ? monto * dolarRate : monto;
}

/**
 * Consumos en dólares de una tarjeta: se pagan con dólares propios, no con los pesos del mes.
 * (La percepción del 30% del resumen tampoco se paga: ver galiciaParser.percepcionUsd.)
 */
/** Los USD de tarjeta se pagan comprando dólares con pesos: cuentan como pesos al tipo de cambio (reservá esa plata). */
export const esUsdPropio = (_x: { moneda: string; tarjeta_id?: number | null }) => false;

// ─── Dólar rate (external API) ───────────────────────────────────────────────

let _cache: { rate: number; ts: number } | null = null;
const TTL = 3_600_000; // 1 hour

export async function getCotizacionDolar(): Promise<number> {
  if (_cache && Date.now() - _cache.ts < TTL) return _cache.rate;
  try {
    const res = await fetch("https://dolarapi.com/v1/dolares/oficial");
    if (!res.ok) throw new Error("status " + res.status);
    const data = await res.json();
    const rate = (data.venta as number) ?? 1000;
    _cache = { rate, ts: Date.now() };
    return rate;
  } catch {
    return _cache?.rate ?? 1000;
  }
}

// ─── Gastos Fijos — temporal model ───────────────────────────────────────────

/**
 * Given all gastos_fijos rows, returns the active ones for a specific month.
 * For each grupo_id, picks the latest version where vigente_desde <= (anio, mes).
 */
export function getFijosVigentes(
  fijos: GastoFijo[],
  anio: number,
  mes: number
): GastoFijo[] {
  const periodo = anio * 12 + mes;
  const grupos = new Map<number, GastoFijo>();

  for (const fijo of fijos) {
    const fijoPeriodo = fijo.anio * 12 + fijo.mes;
    if (fijoPeriodo > periodo) continue;

    const current = grupos.get(fijo.grupo_id);
    if (!current || fijoPeriodo > current.anio * 12 + current.mes) {
      grupos.set(fijo.grupo_id, fijo);
    }
  }

  return [...grupos.values()];
}

/** Los que cuentan en el mes: la versión vigente de cada grupo, si está activa. */
export function getActiveFijosForMonth(fijos: GastoFijo[], anio: number, mes: number): GastoFijo[] {
  return getFijosVigentes(fijos, anio, mes).filter((f) => f.activo === 1);
}

// ─── Cuotas ──────────────────────────────────────────────────────────────────

export function cuotaEnMes(c: Cuota, anio: number, mes: number): number {
  // cuota_actual es la que corresponde al mes de inicio: antes de ese mes no se cobra nada (ya se pagó en resúmenes anteriores)
  if ((anio - c.anio_inicio) * 12 + (mes - c.mes_inicio) < 0) return 0;
  const n =
    c.cuota_actual + (anio - c.anio_inicio) * 12 + (mes - c.mes_inicio);
  if (n < 1 || n > c.total_cuotas) return 0;
  return c.monto_cuota;
}

// ─── Resumen ─────────────────────────────────────────────────────────────────

// rateFor: cotización del dólar para ese (anio, mes). Permite usar la del mes
// correspondiente en vez de una sola para todo (clave para el historial).
export type RateFor = (anio: number, mes: number) => number;

export interface ExtrasMes { pagos: PagoResumen[]; ingresosExtra: IngresoExtra[] }

export function calcularResumen(
  anio: number,
  mes: number,
  ingresos: Ingresos | null,
  allFijos: GastoFijo[],
  mensuales: GastoMensual[],
  cuotas: Cuota[],
  pausadas: Set<number>,
  rateFor: RateFor,
  ahorro = 0,   // depositado en metas ese mes, en ARS: sale del balance pero no es gasto
  extras: ExtrasMes = { pagos: [], ingresosExtra: [] }
): Resumen {
  const dolarRate = rateFor(anio, mes);
  const sueldo = ingresos?.sueldo ?? 0;
  const otros  = ingresos?.otros  ?? 0;

  // Ingresos extra: solo los cobrados suman; el resto queda "a cobrar".
  const extraArs = (e: IngresoExtra) => pesificar(e.monto, e.moneda, dolarRate);
  const extrasCobrados = extras.ingresosExtra.filter((e) => e.cobrado).reduce((a, e) => a + extraArs(e), 0);
  const aCobrar = extras.ingresosExtra.filter((e) => !e.cobrado).reduce((a, e) => a + extraArs(e), 0);
  const ing = sueldo + otros + extrasCobrados;

  let usdPropios = 0;
  // Si el resumen de una tarjeta ya se cargó pagado por total, todo lo de esa tarjeta en el mes ya está adentro de ese total
  const pagadas = new Set(extras.pagos.map((p) => p.tarjeta_id).filter((t): t is number => t != null));
  const pesosDe = (x: { moneda: string; tarjeta_id?: number | null }, monto: number) => {
    if (x.tarjeta_id && pagadas.has(x.tarjeta_id)) return 0;
    if (esUsdPropio(x)) { usdPropios += monto; return 0; }
    return pesificar(monto, x.moneda, dolarRate);
  };

  const fijosDelMes = getActiveFijosForMonth(allFijos, anio, mes);
  const fij = fijosDelMes.reduce((s, f) => s + pesosDe(f, f.monto), 0);
  const men = mensuales.reduce((s, g) => s + pesosDe(g, g.monto), 0);
  const cuo = cuotas.reduce((s, c) => {
    if (pausadas.has(c.id)) return s;
    return s + pesosDe(c, cuotaEnMes(c, anio, mes));
  }, 0);

  // Resúmenes pagados cargados por total: los pesos salen de la cuenta; los dólares, según su origen.
  const resumenes = extras.pagos.map((p) => ({
    tarjeta_id: p.tarjeta_id, ars: p.total_ars, usd: p.usd, usd_origen: p.usd_origen, tc: p.tc_compra ?? null,
  }));
  const gastosRes = resumenes.reduce((s, r) => s + r.ars + (r.usd_origen === "compra" ? r.usd * (r.tc ?? dolarRate) : 0), 0);
  usdPropios += resumenes.filter((r) => r.usd_origen === "saldo").reduce((s, r) => s + r.usd, 0);

  const total = fij + men + cuo + gastosRes;
  return {
    mes, anio,
    ingresos: ing, sueldo, otros,
    ingresos_extra_cobrados: extrasCobrados, ingresos_a_cobrar: aCobrar,
    gastos_fijos: fij, gastos_mensuales: men, cuotas: cuo,
    gastos_resumenes: gastosRes, resumenes, usd_propios: usdPropios,
    total_gastos: total, ahorro, balance: ing - total - ahorro,
    dolar_rate: dolarRate,
  };
}

// ─── Historial ───────────────────────────────────────────────────────────────

const MONTH_LABELS = [
  "Ene", "Feb", "Mar", "Abr", "May", "Jun",
  "Jul", "Ago", "Sep", "Oct", "Nov", "Dic",
];

export function calcularHistorial(
  meses: number,
  allFijos: GastoFijo[],
  allIngresos: Ingresos[],
  allMensuales: GastoMensual[],
  allCuotas: Cuota[],
  allPausadas: { cuota_id: number; mes: number; anio: number }[],
  rateFor: RateFor,
  ahorroPorMes: Map<string, number> = new Map(),   // clave "anio-mes", en ARS
  extrasAll: ExtrasMes = { pagos: [], ingresosExtra: [] }
): ResumenMes[] {
  const today = new Date();
  const result: ResumenMes[] = [];

  for (let i = meses - 1; i >= 0; i--) {
    // Go back i months from today (0-indexed month arithmetic)
    const totalM = today.getFullYear() * 12 + today.getMonth() - i;
    const y = Math.floor(totalM / 12);
    const m = (totalM % 12) + 1;

    const ingresos  = allIngresos.find((ing) => ing.mes === m && ing.anio === y) ?? null;
    const mensuales = allMensuales.filter((g) => g.mes === m && g.anio === y);
    const pausadas  = new Set(
      allPausadas.filter((p) => p.mes === m && p.anio === y).map((p) => p.cuota_id)
    );

    const resumen = calcularResumen(y, m, ingresos, allFijos, mensuales, allCuotas, pausadas, rateFor, ahorroPorMes.get(`${y}-${m}`) ?? 0, {
      pagos: extrasAll.pagos.filter((p) => p.mes === m && p.anio === y),
      ingresosExtra: extrasAll.ingresosExtra.filter((e) => e.mes === m && e.anio === y),
    });
    result.push({ ...resumen, label: `${MONTH_LABELS[m - 1]} ${y}` });
  }

  return result;
}

// ─── Proyección ──────────────────────────────────────────────────────────────

export function calcularProyeccion(
  cuotas: Cuota[],
  dolarRate: number,
  meses: number
): ProyeccionMes[] {
  const today = new Date();
  const result: ProyeccionMes[] = [];

  for (let i = 0; i < meses; i++) {
    const totalM = today.getFullYear() * 12 + today.getMonth() + i;
    const y = Math.floor(totalM / 12);
    const m = (totalM % 12) + 1;

    const cuotasDelMes: CuotaProyectada[] = [];
    let totalArs = 0;

    for (const c of cuotas) {
      const numero = c.cuota_actual + (y * 12 + m) - (c.anio_inicio * 12 + c.mes_inicio);
      if (y * 12 + m >= c.anio_inicio * 12 + c.mes_inicio && numero >= 1 && numero <= c.total_cuotas) {
        const montoArs = c.moneda === "USD" ? c.monto_cuota * dolarRate : c.monto_cuota;
        totalArs += montoArs;
        cuotasDelMes.push({
          id: c.id,
          nombre: c.nombre,
          monto_ars: Math.round(montoArs * 100) / 100,
          numero_cuota: numero,
          total_cuotas: c.total_cuotas,
        });
      }
    }

    result.push({
      mes: m, anio: y,
      label: `${MONTH_LABELS[m - 1]} ${y}`,
      total_ars: Math.round(totalArs * 100) / 100,
      cuotas: cuotasDelMes,
    });
  }

  return result;
}
