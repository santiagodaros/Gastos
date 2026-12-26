/**
 * Plan de aportes por meta + saldo proyectado. Funciones puras.
 * Parte del libre de cada mes (proyectarPlan sin aportes) y reparte: primero los tramos fijos/únicos,
 * después el excedente. Cada meta rinde TNA/12 por mes y descuenta sus retiros planificados.
 * Un depósito real reemplaza al planificado del mes en curso (no se suman).
 */
import type { Mes } from "./ciclo";
import type { MetaPlanCfg, PlanConfig, PlanMes, Tramo } from "./plan";

export interface MetaIn { id: number; nombre: string; objetivo: number; acumulado: number; moneda: string; tasa_rendimiento: number; prioridad: number }

export interface MesMetas {
  anio: number; mes: number;
  aportesPorMeta: Record<number, number>;   // ARS (los de USD ya convertidos)
  aportes: number;                          // total ARS
  retiros: number;                          // total ARS que sale de metas (financia gastos; no pasa por el sueldo)
  libreAntes: number;                       // ingreso − gastos (antes de aportar)
  libreFinal: number;                       // después de los aportes
  noCubre: { metaId: number; nombre: string; monto: number }[]; // aportes comprometidos que el libre no alcanza a pagar
}
export interface MetaRes {
  metaId: number; nombre: string; moneda: string; objetivo: number; saldoInicial: number;
  saldos: number[];                         // saldo a fin de cada mes (moneda de la meta)
  aportes: number[]; retiros: number[]; rendimientos: number[]; // moneda de la meta
  llegada: number | null;                   // índice del mes en que alcanza el objetivo (-1 = ya lo tiene)
  planActual: number; realActual: number;   // mes en curso: lo planificado vs lo realmente depositado
}
export interface ResultadoMetas { meses: MesMetas[]; metas: MetaRes[] }

const idx = (m: Mes) => m.anio * 12 + m.mes;
const dentro = (t: { desde: Mes; hasta?: Mes | null }, m: Mes) => idx(m) >= idx(t.desde) && (!t.hasta || idx(m) <= idx(t.hasta));

export function proyectarMetas(a: {
  base: PlanMes[];                                   // proyectarPlan(sinAportes)
  metas: MetaIn[]; cfg: PlanConfig; tc: number;
  reales: Map<number, Map<string, number>>;          // depósitos reales por meta y mes "anio-mes" (en moneda de la meta)
  hoyISO: string;
}): ResultadoMetas {
  const { base, cfg, tc } = a;
  const plan = cfg.metasPlan ?? {};
  const metas = a.metas.filter((m) => plan[String(m.id)]);
  const por = new Map(metas.map((m) => [m.id, m]));
  const aArs = (monto: number, moneda: string) => (moneda === "USD" ? monto * tc : monto);
  const deMoneda = (monto: number, desde: string, hacia: string) => (desde === hacia ? monto : hacia === "USD" ? monto / tc : monto * tc);

  const saldo = new Map(metas.map((m) => [m.id, m.acumulado]));
  const res: MetaRes[] = metas.map((m) => ({
    metaId: m.id, nombre: m.nombre, moneda: m.moneda, objetivo: m.objetivo, saldoInicial: m.acumulado,
    saldos: [], aportes: [], retiros: [], rendimientos: [], llegada: m.objetivo > 0 && m.acumulado >= m.objetivo ? -1 : null, planActual: 0, realActual: 0,
  }));
  const meses: MesMetas[] = [];
  const orden = (cfg.excedenteOrden ?? []).filter((id) => por.has(id));

  base.forEach((b, k) => {
    const mes: Mes = { anio: b.anio, mes: b.mes };
    const key = `${b.anio}-${b.mes}`;
    const libreAntes = b.ingresos - b.gastos;
    const ap = new Map<number, number>(); // aporte del mes en moneda de la meta
    let comprometido = 0;

    // 1) tramos fijos y únicos
    for (const meta of metas) {
      const cfgM = plan[String(meta.id)] as MetaPlanCfg;
      let planM = 0;
      for (const t of cfgM.tramos) {
        if (t.tipo === "excedente") continue;
        const activo = t.tipo === "unico" ? idx(mes) === idx(t.desde) : dentro(t, mes);
        if (!activo) continue;
        let m = deMoneda(t.monto, t.moneda, meta.moneda);
        if (t.hastaObjetivo && meta.objetivo > 0) m = Math.min(m, Math.max(0, meta.objetivo - (saldo.get(meta.id) ?? 0) - planM));
        planM += m;
      }
      let efectivo = planM;
      if (k === 0) { // el depósito real del mes en curso reemplaza al planificado
        const real = a.reales.get(meta.id)?.get(key) ?? 0;
        const r = res.find((x) => x.metaId === meta.id)!;
        r.planActual = planM; r.realActual = real;
        if (real > 0) efectivo = real;
      }
      ap.set(meta.id, efectivo);
      comprometido += aArs(efectivo, meta.moneda);
    }

    // 2) excedente: del libre (o solo de lo que sobre de los extras), hasta completar; lo que sobra va a la siguiente de la regla
    let poolLibre = Math.max(0, libreAntes - comprometido);
    const poolExtras = Math.max(0, b.extrasIng - comprometido);
    const orden2 = orden.length ? orden : metas.filter((m) => plan[String(m.id)].tramos.some((t) => t.tipo === "excedente")).map((m) => m.id);
    const falta = (id: number) => {
      const m = por.get(id)!; return m.objetivo > 0 ? Math.max(0, m.objetivo - (saldo.get(id) ?? 0) - (ap.get(id) ?? 0)) : Infinity;
    };
    const darArs = (id: number, ars: number) => { // aporta ARS a una meta (en su moneda)
      const m = por.get(id)!; const enMeta = deMoneda(ars, "ARS", m.moneda);
      const tope = Math.min(enMeta, falta(id)); ap.set(id, (ap.get(id) ?? 0) + tope); return aArs(tope, m.moneda);
    };
    for (const id of orden2) {
      const tr = plan[String(id)].tramos.filter((t) => t.tipo === "excedente" && dentro(t, mes));
      for (const t of tr) {
        const pool = t.fuente === "extras" ? poolExtras : poolLibre;
        if (pool <= 0) continue;
        poolLibre = Math.max(0, poolLibre - darArs(id, pool));
      }
    }
    // regla: cuando la primera (fondo de emergencia) se completa, lo que sobra pasa a las demás metas de la regla
    const resto = orden2.slice(1).filter((id) => falta(id) > 0);
    if (orden2.length > 1 && falta(orden2[0]) <= 0 && poolLibre > 0 && resto.length) {
      const parte = poolLibre / resto.length;
      for (const id of resto) darArs(id, parte);
    }

    // 3) cierre del mes: totales, aportes que no se cubren, saldos
    const aportesPorMeta: Record<number, number> = {};
    let totalAp = 0; let totalRet = 0;
    for (const meta of metas) {
      const aps = ap.get(meta.id) ?? 0; const arsAp = aArs(aps, meta.moneda);
      aportesPorMeta[meta.id] = arsAp; totalAp += arsAp;
      const r = res.find((x) => x.metaId === meta.id)!;
      const cfgM = plan[String(meta.id)];
      const ret = cfgM.retiros.filter((x) => idx(x.en) === idx(mes) && !(x.fecha && x.fecha < a.hoyISO)).reduce((s, x) => s + x.monto, 0);
      const retM = deMoneda(ret, meta.moneda === "USD" ? "USD" : "ARS", meta.moneda);
      const prev = saldo.get(meta.id) ?? 0;
      const rend = k === 0 ? 0 : prev * (meta.tasa_rendimiento / 100 / 12);
      // el mes en curso: el saldo de hoy ya incluye lo real; solo se suma el aporte si todavía no se depositó
      const suma = k === 0 && r.realActual > 0 ? 0 : aps;
      const nuevo = prev + rend + suma - retM;
      saldo.set(meta.id, nuevo);
      r.saldos.push(nuevo); r.aportes.push(aps); r.retiros.push(retM); r.rendimientos.push(rend);
      totalRet += aArs(retM, meta.moneda);
      if (r.llegada === null && meta.objetivo > 0 && nuevo >= meta.objetivo) r.llegada = k;
    }
    // aportes comprometidos que el libre no cubre: se atribuyen empezando por las de menor prioridad (en la app 1 = Alta, 3 = Baja)
    const noCubre: MesMetas["noCubre"] = [];
    let deficit = Math.max(0, comprometido - Math.max(0, libreAntes));
    if (deficit > 0) {
      for (const meta of [...metas].sort((x, y) => y.prioridad - x.prioridad)) {
        const planArs = aArs(ap.get(meta.id) ?? 0, meta.moneda);
        if (deficit <= 0) break; if (planArs <= 0) continue;
        const parte = Math.min(planArs, deficit); noCubre.push({ metaId: meta.id, nombre: meta.nombre, monto: parte }); deficit -= parte;
      }
    }
    meses.push({ anio: b.anio, mes: b.mes, aportesPorMeta, aportes: totalAp, retiros: totalRet, libreAntes, libreFinal: libreAntes - totalAp, noCubre });
  });
  return { meses, metas: res };
}

/** Aportes tipo fijo/único de una meta en un mes (en moneda del tramo): para mostrar el plan crudo. */
export const tramoActivo = (t: Tramo, m: Mes) => (t.tipo === "unico" ? idx(m) === idx(t.desde) : t.tipo === "fijo" ? dentro(t, m) : dentro(t, m));
