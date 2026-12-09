/** Proyección a N meses de cobro. Funciones puras: todo lo personal viene en `PlanConfig` (base de datos). */
import { cuotaEnMes, getActiveFijosForMonth, pesificar } from "./finance";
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
}
export const CONFIG_VACIA: PlanConfig = { inflacion: 0, metaAhorro: 35, ajustes: [], eventos: [], aportes: [] };

export interface PlanInputs {
  inicio: Mes; meses: number; dolar: number;
  ingresos: Ingresos[]; fijos: GastoFijo[]; cuotas: Cuota[];
  gastosReales: Map<string, number>;   // "anio-mes" → total ARS de gastos_mensuales ya cargados
  variableBase: number;                // presupuesto variable mensual (suma de sobres)
  cfg: PlanConfig;
  extras?: Map<string, number>;        // gastos extra simulados por "anio-mes" (ARS)
}
export interface PlanMes {
  anio: number; mes: number; ingresos: number; ingresoReal: boolean;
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
    const f = Math.pow(1 + cfg.inflacion / 100, k);
    const fijos = getActiveFijosForMonth(p.fijos, m.anio, m.mes)
      .reduce((s, x) => s + (x.moneda === "USD" ? pesificar(x.monto, x.moneda, p.dolar) : x.monto * f), 0);
    const cuotas = p.cuotas.filter((c) => c.activa).reduce((s, c) => s + pesificar(cuotaEnMes(c, m.anio, m.mes), c.moneda, p.dolar), 0);
    const variables = Math.max(p.variableBase * f, p.gastosReales.get(`${m.anio}-${m.mes}`) ?? 0);
    const usd = (it: PlanItem) => (it.moneda === "USD" ? it.monto * p.dolar : it.monto);
    const eventos = cfg.eventos.filter((e) => activo(e, m)).reduce((s, e) => s + usd(e), 0);
    const aportes = cfg.aportes.filter((a) => activo(a, m)).reduce((s, a) => s + usd(a), 0);
    const extra = p.extras?.get(`${m.anio}-${m.mes}`) ?? 0;
    const gastos = fijos + cuotas + variables + eventos + extra;
    const libre = ing - gastos - aportes;
    acum += libre;
    out.push({ ...m, ingresos: ing, ingresoReal: !!row, fijos, cuotas, variables, eventos, gastos, aportes, libre,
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
