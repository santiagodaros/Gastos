import { sumarMes, type Mes } from "./ciclo";
import { extrasDeCompra, proyectarPlan, type PlanInputs } from "./plan";
import { proyectarMetas, type MetaIn } from "./metasPlan";

export interface WishIn { precio: number; moneda: string; pago: string; cuotas: number; cuando: string | null }
export type Veredicto = "ok" | "retrasa" | "rompe";
export interface Eval { veredicto: Veredicto; mesesRetraso: number; mesRompe: Mes | null; mejor: Mes | null; enMes: Mes }

const idx = (m: Mes) => m.anio * 12 + m.mes;
export interface Ctx { plan: Omit<PlanInputs, "extras" | "sinAportes" | "meses" | "inicio">; metas: MetaIn[]; reales: Map<number, Map<string, number>>; tc: number; inicio: Mes; horizonte?: number }

/** ¿Qué pasa con el plan si compro esto en tal mes? Compara contra el plan sin la compra. */
export function evaluarWish(w: WishIn, ctx: Ctx): Eval {
  const H = ctx.horizonte ?? 24;
  const corre = (extras?: Map<string, number>) => {
    const base = proyectarPlan({ ...ctx.plan, inicio: ctx.inicio, meses: H, sinAportes: true, extras });
    return proyectarMetas({ base, metas: ctx.metas, cfg: ctx.plan.cfg, tc: ctx.tc, reales: ctx.reales, hoyISO: "2000-01-01" });
  };
  const sin = corre();
  const fondoId = ctx.plan.cfg.excedenteOrden?.[0];
  const llegada = (r: ReturnType<typeof corre>) => { const x = r.metas.find((m) => m.metaId === fondoId)?.llegada; return x === null || x === undefined ? H : Math.max(0, x); };
  const base0 = llegada(sin);
  const rotosBase = new Set(sin.meses.map((m, i) => (m.noCubre.length ? i : -1)).filter((i) => i >= 0));
  const monto = w.moneda === "USD" ? w.precio * ctx.tc : w.precio;
  const n = w.pago === "cuotas" ? Math.max(1, w.cuotas) : 1;

  const probar = (mes: Mes): { veredicto: Veredicto; retraso: number; rompe: Mes | null } => {
    const con = corre(extrasDeCompra(monto, n, 0, mes));
    const nuevoRoto = con.meses.findIndex((m, i) => m.noCubre.length > 0 && !rotosBase.has(i));
    if (nuevoRoto >= 0) return { veredicto: "rompe", retraso: 0, rompe: sumarMes(ctx.inicio, nuevoRoto) };
    const retraso = llegada(con) - base0;
    return { veredicto: retraso > 0 ? "retrasa" : "ok", retraso: Math.max(0, retraso), rompe: null };
  };

  const deseado: Mes = w.cuando ? { anio: Number(w.cuando.slice(0, 4)), mes: Number(w.cuando.slice(5, 7)) } : ctx.inicio;
  const enMes = idx(deseado) < idx(ctx.inicio) ? ctx.inicio : deseado;
  const r = probar(enMes);
  let mejor: Mes | null = r.veredicto === "ok" ? enMes : null;
  for (let k = Math.max(0, idx(enMes) - idx(ctx.inicio)); !mejor && k < H - n; k++) {
    const m = sumarMes(ctx.inicio, k);
    if (probar(m).veredicto === "ok") mejor = m;
  }
  return { veredicto: r.veredicto, mesesRetraso: r.retraso, mesRompe: r.rompe, mejor, enMes };
}
