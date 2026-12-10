import { addDays } from "./fechas";
import { cicloDe, esHabil, iso, parseISO, type Mes } from "./ciclo";

export type EstadoEv = "pendiente" | "pagado" | "aviso";
export interface Evento { fecha: Date | null; tipo: "fijo" | "resumen" | "aporte" | "cobro" | "prueba"; titulo: string; monto: number; moneda?: "ARS" | "USD"; estado: EstadoEv; nota?: string }

/** Próxima fecha (≥ desde) con ese día del mes, ajustando a fin de mes (31 → último día). */
export function proximaConDia(dia: number, desde: Date): Date {
  for (let k = 0; k < 2; k++) {
    const y = desde.getFullYear(), m = desde.getMonth() + k;
    const ult = new Date(y, m + 1, 0).getDate();
    const d = new Date(y, m, Math.min(dia, ult));
    if (d >= new Date(desde.getFullYear(), desde.getMonth(), desde.getDate())) return d;
  }
  return desde;
}
export const semanaDelMes = (d: Date) => Math.min(5, Math.ceil(d.getDate() / 7));
export const enVentana = (d: Date, hoy: Date, dias = 30) => d >= new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate()) && d <= addDays(hoy, dias);

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[0-9*#/\\.\-_,:;()]+/g, " ").replace(/\s+/g, " ").trim();

export interface GastoH { nombre: string; monto: number; moneda: string; categoria: string; fecha?: string | null; mes: number; anio: number; tarjeta_id?: number | null }
export interface Recurrente { clave: string; nombre: string; monto: number; moneda: string; categoria: string; tarjeta_id: number | null; ciclos: number; sugerencia: "fijo" | "suscripción" }

/** Gastos que se repiten en ≥3 de los últimos ciclos con montos parecidos y que todavía no son fijos. */
export function detectarRecurrentes(gastos: GastoH[], fijosNombres: string[], hasta: Mes): Recurrente[] {
  const ya = fijosNombres.map(norm).filter(Boolean);
  const idx = (m: Mes) => m.anio * 12 + m.mes;
  const grupos = new Map<string, GastoH[]>();
  for (const g of gastos) {
    const c = g.fecha ? cicloDe(parseISO(g.fecha)) : { anio: g.anio, mes: g.mes };
    if (idx(c) > idx(hasta) || idx(c) < idx(hasta) - 4) continue;
    const k = norm(g.nombre); if (k.length < 3) continue;
    (grupos.get(k) ?? grupos.set(k, []).get(k)!).push(g);
  }
  const out: Recurrente[] = [];
  for (const [k, gs] of grupos) {
    if (ya.some((n) => n === k || n.includes(k) || k.includes(n))) continue;
    const ciclos = new Set(gs.map((g) => (g.fecha ? idx(cicloDe(parseISO(g.fecha))) : g.anio * 12 + g.mes)));
    if (ciclos.size < 3) continue;
    const ms = gs.map((g) => g.monto).sort((a, b) => a - b); const med = ms[Math.floor(ms.length / 2)];
    if (med <= 0 || (ms[ms.length - 1] - ms[0]) / med > 0.15) continue;
    const ult = gs[gs.length - 1];
    out.push({ clave: k, nombre: gs[0].nombre, monto: Math.round(med * 100) / 100, moneda: ult.moneda, categoria: ult.categoria, tarjeta_id: ult.tarjeta_id ?? null, ciclos: ciclos.size, sugerencia: ult.moneda === "USD" ? "suscripción" : "fijo" });
  }
  return out.sort((a, b) => b.monto - a.monto);
}

export { esHabil, iso };
