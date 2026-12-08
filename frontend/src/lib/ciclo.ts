/**
 * Mes de cobro: el "mes" de la app es el que financia tu sueldo.
 * Ciclo(M) = [último día hábil de M-1, último día hábil de M - 1 día].
 * Se nombra por el mes que financia (cobro 31/12 → "enero").
 * Feriados no se contemplan: solo fines de semana.
 */

export interface Mes { anio: number; mes: number }

const pad = (n: number) => String(n).padStart(2, "0");
export const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parseISO = (s: string) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
export const hoyISO = () => iso(new Date());

export function ultimoHabil(anio: number, mes: number): Date {
  const d = new Date(anio, mes, 0); // último día del mes (mes es 1-12)
  while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() - 1);
  return d;
}

export function sumarMes(m: Mes, n: number): Mes {
  const i = m.anio * 12 + (m.mes - 1) + n;
  return { anio: Math.floor(i / 12), mes: (i % 12) + 1 };
}

/** Mes de cobro al que pertenece una fecha. */
export function cicloDe(fecha: Date): Mes {
  const y = fecha.getFullYear(), m = fecha.getMonth() + 1;
  const corte = ultimoHabil(y, m);
  const d0 = new Date(fecha.getFullYear(), fecha.getMonth(), fecha.getDate());
  return d0 >= corte ? sumarMes({ anio: y, mes: m }, 1) : { anio: y, mes: m };
}

/** Rango [desde, hasta] (inclusive) del ciclo de un mes de cobro. */
export function rangoCiclo(m: Mes): { desde: Date; hasta: Date } {
  const prev = sumarMes(m, -1);
  const desde = ultimoHabil(prev.anio, prev.mes);
  const hasta = ultimoHabil(m.anio, m.mes);
  hasta.setDate(hasta.getDate() - 1);
  return { desde, hasta };
}

/** Fecha de cobro (último día hábil) con que arranca el ciclo siguiente. */
export function proximoCobro(desde: Date = new Date()): Date {
  const base = new Date(desde.getFullYear(), desde.getMonth(), desde.getDate());
  let c = ultimoHabil(base.getFullYear(), base.getMonth() + 1);
  if (c < base) { const n = sumarMes({ anio: base.getFullYear(), mes: base.getMonth() + 1 }, 1); c = ultimoHabil(n.anio, n.mes); }
  return c;
}

export function diasHasta(fecha: Date, desde: Date = new Date()): number {
  const a = new Date(desde.getFullYear(), desde.getMonth(), desde.getDate()).getTime();
  const b = new Date(fecha.getFullYear(), fecha.getMonth(), fecha.getDate()).getTime();
  return Math.round((b - a) / 86_400_000);
}

const diaEnMes = (anio: number, mes: number, dia: number) => new Date(anio, mes - 1, Math.min(dia, new Date(anio, mes, 0).getDate()));

/** Resumen de tarjeta que incluye una compra: cierre y vencimiento. */
export function resumenDeCompra(compra: Date, diaCierre: number, diaVenc: number) {
  let m: Mes = { anio: compra.getFullYear(), mes: compra.getMonth() + 1 };
  let cierre = diaEnMes(m.anio, m.mes, diaCierre);
  const c0 = new Date(compra.getFullYear(), compra.getMonth(), compra.getDate());
  if (c0 > cierre) { m = sumarMes(m, 1); cierre = diaEnMes(m.anio, m.mes, diaCierre); }
  // vencimiento: primer día `diaVenc` posterior al cierre
  let v = diaEnMes(cierre.getFullYear(), cierre.getMonth() + 1, diaVenc);
  if (v <= cierre) { const n = sumarMes({ anio: cierre.getFullYear(), mes: cierre.getMonth() + 1 }, 1); v = diaEnMes(n.anio, n.mes, diaVenc); }
  return { cierre, vencimiento: v };
}

/** Mes de cobro en el que impacta un gasto. Crédito → ciclo del vencimiento; resto → ciclo de la compra. */
export function mesDeImpacto(fecha: Date, tarjeta?: { dia_cierre?: number | null; dia_vencimiento?: number | null; tipo?: string } | null): Mes {
  if (tarjeta && tarjeta.dia_cierre && tarjeta.dia_vencimiento && (tarjeta.tipo ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase() !== "debito") {
    return cicloDe(resumenDeCompra(fecha, tarjeta.dia_cierre, tarjeta.dia_vencimiento).vencimiento);
  }
  return cicloDe(fecha);
}

export const MESES = ["enero","febrero","marzo","abril","mayo","junio","julio","agosto","septiembre","octubre","noviembre","diciembre"];
export const nombreMes = (m: number) => MESES[m - 1];
