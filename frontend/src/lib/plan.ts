/** Proyección a N meses de cobro. Funciones puras: todo lo personal viene en `PlanConfig` (base de datos). */
import { cuotaEnMes, esUsdPropio, getActiveFijosForMonth, pesificar } from "./finance";
import { sumarMes, type Mes } from "./ciclo";
import type { Cuota, GastoFijo, Ingresos } from "../api_client";

export interface MesRef { anio: number; mes: number }
export interface PlanItem { id: string; nombre: string; monto: number; moneda: "ARS" | "USD"; desde: MesRef; hasta?: MesRef | null }
export interface PlanConfig {
  inflacion: number;                         // % mensual sobre gastos en ARS
  metaAhorro: number;                        // % objetivo de ahorro sobre ingresos
  ajustes: { mes: number; pct: number }[];   // aumentos de sueldo (mes del año, %)
  eventos: PlanItem[];                       // gastos extra / recurrentes puntuales (desde-hasta)
  aportes: PlanItem[];                       // ahorro planificado (reservas incluidas)
  reservas?: ReservasCfg;                    // reservas que viven dentro de un mismo FCI
  usd?: UsdCfg;                              // suscripciones en dólares: caja y pagos anuales
  metasPlan?: Record<string, MetaPlanCfg>;   // plan de aportes y retiros por meta (clave = id de la meta)
  tcUsd?: number;                            // tipo de cambio de supuestos para aportes en USD (0/vacío = dólar actual)
  aguinaldo?: { meses: number[]; pct: number }; // estimación de aguinaldo si no hay ingreso extra cargado (p. ej. jun y dic, 50%)
  excedenteOrden?: number[];                 // quién absorbe el excedente: primero esta meta hasta completarse; después reparte en las siguientes
}

/** Un tramo de aporte: fijo (por mes), único (un mes puntual) o excedente (lo que sobre del mes, hasta completar). */
export interface Tramo {
  id: string; tipo: "fijo" | "unico" | "excedente"; monto: number; moneda: "ARS" | "USD";
  desde: MesRef; hasta?: MesRef | null;
  hastaObjetivo?: boolean;                   // corta cuando la meta llega al objetivo
  fuente?: "libre" | "extras";               // excedente: del libre del mes o solo de lo que sobre de los ingresos extra (aguinaldo)
}
export interface RetiroPlan { id: string; monto: number; en: MesRef; motivo: string; fecha?: string }
export interface MetaPlanCfg { tramos: Tramo[]; retiros: RetiroPlan[] }
export interface RetiroReserva { id: string; metaId: number; nombre: string; monto: number; en: MesRef }
export interface ReservasCfg { fciNombre: string; fciSaldo: number; fciFecha: string; metaIds: number[]; retiros: RetiroReserva[] }
export const RESERVAS_VACIAS: ReservasCfg = { fciNombre: "FCI", fciSaldo: 0, fciFecha: "", metaIds: [], retiros: [] };

export interface AnualUsd { id: string; nombre: string; usd: number; mes: number }
export interface UsdCfg { disponible: number; anuales: AnualUsd[] }
export const USD_VACIO: UsdCfg = { disponible: 0, anuales: [] };

export const CONFIG_VACIA: PlanConfig = { inflacion: 0, metaAhorro: 35, ajustes: [], eventos: [], aportes: [] };

export interface PlanInputs {
  inicio: Mes; meses: number; dolar: number;
  ingresos: Ingresos[]; fijos: GastoFijo[]; cuotas: Cuota[];
  gastosReales: Map<string, number>;   // "anio-mes" → total ARS de gastos_mensuales ya cargados
  variableBase: number;                // presupuesto variable mensual (suma de sobres)
  variableMes?: Map<string, number>;   // meses con topes de sobres distintos ("anio-mes")
  cfg: PlanConfig;
  extras?: Map<string, number>;        // gastos extra simulados por "anio-mes" (ARS)
  extrasIng?: Map<string, number>;     // ingresos extra (aguinaldo…) por "anio-mes" (ARS)
  pagosMes?: Map<string, number>;      // resúmenes pagados por total, por "anio-mes" (ARS)
  sinAportes?: boolean;                // ignora cfg.aportes (los aportes los calcula el plan por meta)
}
export interface PlanMes {
  anio: number; mes: number; ingresos: number; ingresoReal: boolean; extrasIng: number;
  fijos: number; cuotas: number; variables: number; eventos: number; gastos: number;
  aportes: number; libre: number; tasaAhorro: number; faltaMeta: number; acumulado: number;
}

const idx = (m: MesRef) => m.anio * 12 + m.mes;
const activo = (it: PlanItem, m: MesRef) => idx(m) >= idx(it.desde) && (!it.hasta || idx(m) <= idx(it.hasta));

export function proyectarPlan(p: PlanInputs): PlanMes[] {
  const { cfg } = p;
  const rows = new Map(p.ingresos.map((r) => [`${r.anio}-${r.mes}`, r]));
  const previos = p.ingresos.filter((r) => idx(r) <= idx(p.inicio) && r.sueldo > 0).sort((a, b) => idx(b) - idx(a));
  let baseSueldo = previos[0]?.sueldo ?? 0;
  const out: PlanMes[] = [];
  let acum = 0;
  for (let k = 0; k < p.meses; k++) {
    const m = sumarMes(p.inicio, k);
    const row = rows.get(`${m.anio}-${m.mes}`);
    let ing: number;
    if (row && row.sueldo + row.otros > 0) { ing = row.sueldo + row.otros; baseSueldo = row.sueldo || baseSueldo; }
    else {
      const aj = cfg.ajustes.find((a) => a.mes === m.mes);
      if (aj) baseSueldo *= 1 + aj.pct / 100;
      ing = baseSueldo;
    }
    // ingresos extra: los cargados (aguinaldo cobrado o a cobrar) o, si no hay, la estimación de supuestos
    const key = `${m.anio}-${m.mes}`;
    let extraIng = p.extrasIng?.get(key) ?? 0;
    if (!p.extrasIng?.has(key) && cfg.aguinaldo?.meses.includes(m.mes)) extraIng = baseSueldo * (cfg.aguinaldo.pct / 100);
    ing += extraIng;
    const f = Math.pow(1 + cfg.inflacion / 100, k);
    const fijos = getActiveFijosForMonth(p.fijos, m.anio, m.mes).filter((x) => !esUsdPropio(x))
      .reduce((s, x) => s + (x.moneda === "USD" ? pesificar(x.monto, x.moneda, p.dolar) : x.monto * f), 0);
    const cuotas = p.cuotas.filter((c) => c.activa && !esUsdPropio(c)).reduce((s, c) => s + pesificar(cuotaEnMes(c, m.anio, m.mes), c.moneda, p.dolar), 0);
    const variables = Math.max((p.variableMes?.get(`${m.anio}-${m.mes}`) ?? p.variableBase) * f, p.gastosReales.get(`${m.anio}-${m.mes}`) ?? 0);
    const usd = (it: PlanItem) => (it.moneda === "USD" ? it.monto * p.dolar : it.monto);
    const eventos = cfg.eventos.filter((e) => activo(e, m)).reduce((s, e) => s + usd(e), 0);
    const aportes = p.sinAportes ? 0 : cfg.aportes.filter((a) => activo(a, m)).reduce((s, a) => s + usd(a), 0);
    const extra = p.extras?.get(`${m.anio}-${m.mes}`) ?? 0;
    const pagos = p.pagosMes?.get(key) ?? 0;
    const gastos = fijos + cuotas + variables + eventos + extra + pagos;
    const libre = ing - gastos - aportes;
    acum += libre;
    out.push({ ...m, ingresos: ing, ingresoReal: !!row, extrasIng: extraIng, fijos, cuotas, variables, eventos, gastos, aportes, libre,
      // tasa de ahorro = solo lo apartado (reservas, fondo de emergencia, etc.); el sobrante no cuenta hasta asignarlo
      tasaAhorro: ing > 0 ? (aportes / ing) * 100 : 0,
      // cuánto falta apartar este mes para llegar a la meta
      faltaMeta: Math.max(0, (cfg.metaAhorro / 100) * ing - aportes),
      acumulado: acum });
  }
  return out;
}

export interface SugerenciaFondo { envio: number[]; acumulado: number[]; mesLlegada: number | null }

/** Cuánto mandar al fondo cada mes: lo que falta para la meta de ahorro, sin pasarte de lo libre ni del objetivo. */
export function sugerirFondo(meses: PlanMes[], acumuladoHoy: number, objetivo: number): SugerenciaFondo {
  let acum = acumuladoHoy; let llegada: number | null = acum >= objetivo ? -1 : null;
  const envio: number[] = []; const acumulado: number[] = [];
  meses.forEach((m, i) => {
    const e = Math.max(0, Math.min(m.faltaMeta, Math.max(m.libre, 0), objetivo - acum));
    acum += e; envio.push(e); acumulado.push(acum);
    if (llegada === null && acum >= objetivo) llegada = i;
  });
  return { envio, acumulado, mesLlegada: llegada };
}

/** Reparte una compra en pagos mensuales: cuota k impacta en primerMes + k. */
export function extrasDeCompra(montoARS: number, cuotas: number, interesPct: number, primerMes: MesRef): Map<string, number> {
  const out = new Map<string, number>();
  const n = Math.max(1, cuotas);
  const cuota = (montoARS * (1 + interesPct / 100)) / n;
  for (let k = 0; k < n; k++) { const m = sumarMes(primerMes, k); out.set(`${m.anio}-${m.mes}`, cuota); }
  return out;
}

/** Cuota mensual máxima que podés sumar sin dejar de llegar a la meta de ahorro en ningún mes de esas n cuotas. */
export function margenCuota(base: PlanMes[], desdeIdx: number, n: number): number {
  const tramo = base.slice(Math.max(0, desdeIdx), Math.max(0, desdeIdx) + n);
  if (tramo.length < n) return 0; // fuera del horizonte proyectado
  return Math.max(0, Math.min(...tramo.map((m) => m.libre - m.faltaMeta)));
}

export interface FilaReserva { metaId: number; nombre: string; saldos: number[]; minSaldo: number; primerNegativo: number | null }

/** Saldo mes a mes de cada reserva: acumulado de hoy + aportes planificados (mismo nombre en `aportes`) − retiros planificados. */
export function proyectarReservas(metas: { id: number; nombre: string; acumulado: number }[], cfg: PlanConfig, inicio: Mes, meses: number) {
  const rc = cfg.reservas ?? RESERVAS_VACIAS;
  const labels: Mes[] = Array.from({ length: meses }, (_, k) => sumarMes(inicio, k));
  const filas: FilaReserva[] = metas.filter((m) => rc.metaIds.includes(m.id)).map((meta) => {
    let saldo = meta.acumulado; const saldos: number[] = [];
    labels.forEach((m) => {
      const ap = cfg.aportes.filter((a) => a.moneda === "ARS" && a.nombre === meta.nombre && activo(a, m)).reduce((s, a) => s + a.monto, 0);
      const re = rc.retiros.filter((r) => r.metaId === meta.id && r.en.anio === m.anio && r.en.mes === m.mes).reduce((s, r) => s + r.monto, 0);
      saldo += ap - re; saldos.push(saldo);
    });
    const neg = saldos.findIndex((x) => x < 0);
    return { metaId: meta.id, nombre: meta.nombre, saldos, minSaldo: Math.min(...saldos), primerNegativo: neg >= 0 ? neg : null };
  });
  const total = labels.map((_, i) => filas.reduce((s, f) => s + f.saldos[i], 0));
  return { labels, filas, total };
}
