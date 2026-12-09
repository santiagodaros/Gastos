/**
 * Mes de cobro: el "mes" de la app es el que financia tu sueldo.
 * Ciclo(M) = [último día hábil de M-1, último día hábil de M - 1 día].
 * Se nombra por el mes que financia (cobro 31/12 → "enero").
 * Se excluyen fines de semana y feriados argentinos (ver feriados abajo).
 */

// Feriados argentinos (mantener igual que supabase/functions/_shared/core.ts)
// Inamovibles, trasladables (ley 27.399), Carnaval, Jueves/Viernes Santo (cierre bancario)
// y los puentes turísticos decretados. Si falta algún puente futuro, agregalo en PUENTES.
const PUENTES = new Set<string>(["2026-03-23", "2026-07-10", "2026-12-07"]);
const _fk = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
const _dow = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d)).getUTCDay();
function _pascua(y: number): { m: number; d: number } {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, mm = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * mm + 114) / 31), dia = ((h + l - 7 * mm + 114) % 31) + 1;
  return { m: mes, d: dia };
}
const _cacheFer = new Map<number, Set<string>>();
function feriadosDe(y: number): Set<string> {
  const hit = _cacheFer.get(y); if (hit) return hit;
  const s = new Set<string>();
  for (const [m, d] of [[1, 1], [3, 24], [4, 2], [5, 1], [5, 25], [6, 20], [7, 9], [12, 8], [12, 25]]) s.add(_fk(y, m, d));
  // trasladables: martes/miércoles → lunes anterior; jueves/viernes → lunes siguiente
  for (const [m, d] of [[6, 17], [8, 17], [10, 12], [11, 20]]) {
    const w = _dow(y, m, d); let dd = d, mm = m;
    if (w === 2 || w === 3) dd = d - (w - 1);
    else if (w === 4 || w === 5) dd = d + (8 - w);
    const t = new Date(Date.UTC(y, mm - 1, dd)); s.add(_fk(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()));
  }
  const p = _pascua(y);
  for (const off of [-48, -47, -3, -2]) { const t = new Date(Date.UTC(y, p.m - 1, p.d + off)); s.add(_fk(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate())); }
  _cacheFer.set(y, s); return s;
}
export const esFeriado = (y: number, m: number, d: number) => { const k = _fk(y, m, d); return PUENTES.has(k) || feriadosDe(y).has(k); };
export const esHabil = (y: number, m: number, d: number) => { const w = _dow(y, m, d); return w !== 0 && w !== 6 && !esFeriado(y, m, d); };

export interface Mes { anio: number; mes: number }

const pad = (n: number) => String(n).padStart(2, "0");
export const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parseISO = (s: string) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
export const hoyISO = () => iso(new Date());

export function ultimoHabil(anio: number, mes: number): Date {
  const d = new Date(anio, mes, 0); // último día del mes (mes es 1-12)
  while (!esHabil(d.getFullYear(), d.getMonth() + 1, d.getDate())) d.setDate(d.getDate() - 1);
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
