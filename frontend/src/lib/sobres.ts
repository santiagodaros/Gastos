import { cicloDe, parseISO, rangoCiclo, type Mes } from "./ciclo";

export interface SobreIn { id: number; nombre: string; categoria: string; categorias?: string[] | null; monto: number; moneda: string; topes_mes?: Record<string, number> | null }
export interface GastoIn { id: number; monto: number; moneda: string; categoria: string; fecha?: string | null; mes: number; anio: number; tarjeta_id?: number | null }
export interface MovIn { tipo: "compensacion" | "cierre"; sobre_origen: number | null; sobre_destino: number | null; monto: number; anio: number; mes: number }

export type EstadoSobre = "ok" | "warn" | "bad";
export interface SobreEst {
  sobre: SobreIn; cats: string[];
  tope: number; recibido: number; cedido: number; topeEfectivo: number;
  gastado: number; credito: number; contado: number;
  restante: number; pct: number; estado: EstadoSobre;
  esperado: number;                       // lo que "deberías" llevar gastado a esta altura del ciclo
  ritmo: "adelantado" | "en ritmo" | "atrasado";
  proyectado: number;                     // estimado al ritmo actual (fin de ciclo)
  sobrante: number;                       // lo que no gastaste (para cerrar el mes)
  cerrado: number;                        // ya enviado a una meta
  prom3: number | null;                   // promedio real de los 3 ciclos anteriores
}

export const catsDe = (s: SobreIn) => (s.categorias && s.categorias.length ? s.categorias : [s.categoria]).filter(Boolean);
/** Mes de COMPRA (ciclo de cobro de la fecha del gasto); sin fecha, el mes cargado. */
export const cicloCompra = (g: GastoIn): Mes => (g.fecha ? cicloDe(parseISO(g.fecha)) : { anio: g.anio, mes: g.mes });
const idx = (m: Mes) => m.anio * 12 + m.mes;

export function estadoSobres(a: {
  sobres: SobreIn[]; gastos: GastoIn[]; movs: MovIn[]; dolar: number;
  ciclo: Mes; hoy?: Date; creditoIds?: Set<number>;
}): SobreEst[] {
  const { ciclo, dolar } = a; const hoy = a.hoy ?? new Date();
  const { desde, hasta } = rangoCiclo(ciclo);
  const total = Math.round((hasta.getTime() - desde.getTime()) / 86400000) + 1;
  const trans = Math.round((hoy.getTime() - desde.getTime()) / 86400000) + 1;
  const frac = Math.min(1, Math.max(0, trans / total));
  const ars = (g: GastoIn) => (g.moneda === "USD" ? g.monto * dolar : g.monto);
  const gastadoEn = (cats: string[], m: Mes, soloCredito?: boolean) =>
    a.gastos.filter((g) => cats.includes(g.categoria) && idx(cicloCompra(g)) === idx(m) && (soloCredito === undefined || (!!g.tarjeta_id && a.creditoIds?.has(g.tarjeta_id) === soloCredito)))
      .reduce((s, g) => s + ars(g), 0);

  return a.sobres.map((s) => {
    const cats = catsDe(s);
    const movs = a.movs.filter((x) => x.anio === ciclo.anio && x.mes === ciclo.mes);
    const recibido = movs.filter((x) => x.tipo === "compensacion" && x.sobre_destino === s.id).reduce((t, x) => t + x.monto, 0);
    const cedido = movs.filter((x) => x.tipo === "compensacion" && x.sobre_origen === s.id).reduce((t, x) => t + x.monto, 0);
    const cerrado = movs.filter((x) => x.tipo === "cierre" && x.sobre_origen === s.id).reduce((t, x) => t + x.monto, 0);
    const base = s.topes_mes?.[`${ciclo.anio}-${ciclo.mes}`] ?? s.monto; // tope puntual de este mes, si lo hay
    const tope = s.moneda === "USD" ? base * dolar : base;
    const topeEfectivo = tope + recibido - cedido;
    const gastado = gastadoEn(cats, ciclo);
    const credito = a.creditoIds ? gastadoEn(cats, ciclo, true) : 0;
    const pct = topeEfectivo > 0 ? (gastado / topeEfectivo) * 100 : gastado > 0 ? 100 : 0;
    const estado: EstadoSobre = pct > 100 ? "bad" : pct >= 80 ? "warn" : "ok";
    const esperado = topeEfectivo * frac;
    const ritmo = gastado > esperado * 1.1 + 1 ? "adelantado" : gastado < esperado * 0.9 - 1 ? "atrasado" : "en ritmo";
    const proyectado = frac > 0.05 ? Math.max(gastado, gastado / frac) : gastado;
    const prev = [1, 2, 3].map((n) => { const t = ciclo.anio * 12 + ciclo.mes - 1 - n; return { anio: Math.floor(t / 12), mes: (t % 12) + 1 }; });
    const ps = prev.map((m) => gastadoEn(cats, m));
    const prom3 = ps.some((v) => v > 0) ? ps.reduce((t, v) => t + v, 0) / 3 : null;
    return { sobre: s, cats, tope, recibido, cedido, topeEfectivo, gastado, credito, contado: gastado - credito, restante: topeEfectivo - gastado,
      pct, estado, esperado, ritmo, proyectado, sobrante: Math.max(0, topeEfectivo - gastado - cerrado), cerrado, prom3 };
  });
}

/** «Te queda» conservador: el sobre reserva el tope completo (lo que todavía no gastaste). */
export const reservaSobres = (e: SobreEst[]) => e.reduce((t, x) => t + Math.max(0, x.restante), 0);
/** Estimado al ritmo actual (informativo, aparte): lo que falta gastar si seguís así. */
export const reservaAlRitmo = (e: SobreEst[]) => e.reduce((t, x) => t + Math.max(0, x.proyectado - x.gastado), 0);
