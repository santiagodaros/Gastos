/**
 * Conciliación de un resumen de tarjeta contra lo cargado en la app. Funciones puras.
 * Responde: ¿está todo? ¿qué falta? ¿qué sobra? ¿cuadra el total?
 */
import type { ParsedStatement, StmtTx } from "./galiciaParser";
import { cicloDe, mesDeImpacto, parseISO, sumarMes, type Mes } from "./ciclo";
import { cuotaEnMes } from "./finance";

export interface AppGasto { id: number; nombre: string; monto: number; moneda: string; fecha?: string | null; tarjeta_id?: number | null; categoria?: string }
export interface AppCuota { id: number; nombre: string; monto_cuota: number; moneda: string; cuota_actual: number; total_cuotas: number; mes_inicio: number; anio_inicio: number; tarjeta_id?: number | null; activa?: number }
export interface AppFijo { id: number; nombre: string; monto: number; moneda: string }

export type Estado = "ok" | "dudoso" | "falta";

const near = (a: number, b: number) => Math.abs(a - b) < 0.5;
const dias = (a: string, b: string) => Math.abs(Math.round((parseISO(a).getTime() - parseISO(b).getTime()) / 86_400_000));

const STOP = new Set(["sa", "srl", "sas", "compra", "pago", "de", "del", "la", "el", "los", "las", "y", "en", "con", "arg", "ar", "buenos", "aires", "caba"]);
const limpiar = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
const tokens = (s: string) => limpiar(s).split(" ").filter((t) => t.length >= 2 && !STOP.has(t) && !/^\d+$/.test(t));

function subcadenaComun(a: string, b: string): number {
  // largo de la subcadena común más larga (sobre texto sin espacios)
  const x = limpiar(a).replace(/ /g, ""), y = limpiar(b).replace(/ /g, "");
  let best = 0;
  const prev = new Array(y.length + 1).fill(0);
  for (let i = 1; i <= x.length; i++) {
    let diag = 0;
    for (let j = 1; j <= y.length; j++) {
      const tmp = prev[j];
      prev[j] = x[i - 1] === y[j - 1] ? diag + 1 : 0;
      if (prev[j] > best) best = prev[j];
      diag = tmp;
    }
  }
  return best;
}

/** 0..1: qué tan parecidos son dos nombres ("MERCADOPAGO*ABC" ~ "Mercado Pago"). */
export function similitud(a: string, b: string): number {
  const ta = tokens(a), tb = tokens(b);
  if (!ta.length || !tb.length) return 0;
  const inter = ta.filter((t) => tb.some((u) => u === t || (t.length >= 4 && u.length >= 4 && (u.includes(t) || t.includes(u))))).length;
  const porTokens = inter / Math.min(ta.length, tb.length);
  const sub = subcadenaComun(a, b);
  const porSub = sub >= 5 ? Math.min(1, sub / 8) : 0;
  return Math.max(porTokens, porSub);
}

// ── Categoría sugerida (por palabras clave, sobre las categorías que ya tenés) ──
const CLAVES: [RegExp, string][] = [
  [/uber|cabify|didi|ypf|shell|axion|puma|peaje|sube|estacion|taxi|nafta|autopista/i, "Transporte"],
  [/coto|carrefour|jumbo|disco|vea|dia\b|chango|supermerc|verdul|almacen|walmart|la anonima/i, "Supermercado"],
  [/pedidosya|rappi|mcdonald|burger|resto|cafe|bar\b|pizz|sushi|helad|starbucks|mostaza|kfc|grido/i, "Comida"],
  [/farmacia|farmacity|medic|clinica|osde|swiss|galeno|dentista|laborat/i, "Salud"],
  [/netflix|spotify|disney|hbo|youtube|claude|anthropic|openai|chatgpt|apple|google|amazon prime|icloud|microsoft|adobe/i, "Suscripciones"],
  [/edenor|edesur|metrogas|telecentro|personal|claro|movistar|fibertel|flow|aysa|internet/i, "Servicios"],
  [/zara|h&m|adidas|nike|ropa|indumentaria|falabella|kevingston/i, "Ropa"],
];
export function categoriaSugerida(desc: string, categorias: string[], porDefecto = "Otros"): string {
  const por = (n: string) => categorias.find((c) => limpiar(c) === limpiar(n));
  for (const [re, nombre] of CLAVES) if (re.test(limpiar(desc)) && por(nombre)) return por(nombre)!;
  return por(porDefecto) ?? categorias[0] ?? porDefecto;
}

// ── Mes de cobro en el que se paga este resumen ──
export function mesDelResumen(p: ParsedStatement, tarjeta?: { dia_cierre?: number | null; dia_vencimiento?: number | null; tipo?: string } | null, fallback?: Mes): { mes: Mes; fuente: "vencimiento" | "tarjeta" | "pantalla" } {
  if (p.vencimiento) return { mes: cicloDe(parseISO(p.vencimiento)), fuente: "vencimiento" };
  const ultima = [...p.transacciones, ...p.cargos].map((t) => t.fecha).sort().pop();
  if (ultima && tarjeta?.dia_cierre && tarjeta.dia_vencimiento) return { mes: mesDeImpacto(parseISO(ultima), tarjeta), fuente: "tarjeta" };
  return { mes: fallback ?? cicloDe(new Date()), fuente: "pantalla" };
}

export interface FilaCompra { tx: StmtTx; estado: Estado; gasto?: AppGasto; fijo?: AppFijo; fechaDistinta?: boolean; sinTarjeta?: boolean }
export interface FilaCuota { tx: StmtTx; estado: Estado; cuota?: AppCuota; esperada?: number; numeroOk?: boolean }
export interface Conciliacion {
  compras: FilaCompra[];
  cuotas: FilaCuota[];
  gastosSinResumen: AppGasto[];
  cuotasSinResumen: AppCuota[];
  cargos: StmtTx[];
  /** Totales ARS del resumen (con signo, créditos restan). */
  totalResumen: { ars: number; usd: number; consumos: number; cuotas: number; cargos: number };
  /** Lo que la app ya tiene cargado para esta tarjeta en el mes (ARS). */
  totalApp: number;
  /** Lo mismo en dólares (gastos y cuotas en USD de la tarjeta). */
  totalAppUsd: number;
  /** Total a pagar − (consumos + cargos): pagos y saldo del resumen anterior que el banco arrastra. */
  ajusteSaldo: number | null;
  /** Percepción 30% por consumos USD: no se paga con pesos (ya fuera de cargos y del total). */
  percepcionUsd: number;
  /** ¿Leí todo? Lo que sumé vs. el «total de consumos» que imprime el banco. */
  lectura: { ok: boolean; leidoArs: number; impresoArs: number; leidoUsd: number; impresoUsd: number } | null;
  /** «Cuotas a vencer» del banco vs. lo que tenés en la app para esos meses de cobro. */
  futuras: { anio: number; mes: number; banco: number; app: number }[];
}

interface Par { i: number; j: number; score: number }

/** Asignación 1-a-1 greedy por score (mayor primero). */
function asignar(pares: Par[]): Map<number, Par> {
  const usadoTx = new Set<number>(), usadoCand = new Set<number>(), out = new Map<number, Par>();
  for (const p of pares.sort((a, b) => b.score - a.score)) {
    if (usadoTx.has(p.i) || usadoCand.has(p.j)) continue;
    usadoTx.add(p.i); usadoCand.add(p.j); out.set(p.i, p);
  }
  return out;
}

export function conciliar(inp: {
  parsed: ParsedStatement; gastos: AppGasto[]; cuotas: AppCuota[]; fijos: AppFijo[]; tarjetaId: number | null; anio: number; mes: number;
}): Conciliacion {
  const { parsed, tarjetaId, anio, mes } = inp;
  const compras = parsed.transacciones.filter((t) => t.tipo === "compra");
  const cuotasTx = parsed.transacciones.filter((t) => t.tipo === "cuota");

  // Candidatos de gastos: de la tarjeta, o sin tarjeta asignada (puede que faltó marcarla).
  const gCand = inp.gastos.filter((g) => tarjetaId === null || g.tarjeta_id === tarjetaId || g.tarjeta_id == null);

  // 1) fijos con evidencia de nombre
  const filas: FilaCompra[] = compras.map((tx) => ({ tx, estado: "falta" as Estado }));
  const parFijo: Par[] = [];
  compras.forEach((tx, i) => inp.fijos.forEach((f, j) => {
    if (f.moneda === tx.moneda && near(f.monto, tx.monto) && similitud(tx.descripcion, f.nombre) >= 0.3) parFijo.push({ i, j, score: 1 + similitud(tx.descripcion, f.nombre) });
  }));
  const aFijo = asignar(parFijo);
  aFijo.forEach((p, i) => { filas[i] = { tx: compras[i], estado: "ok", fijo: inp.fijos[p.j] }; });

  // 2) gastos: monto + evidencia (fecha/nombre/tarjeta)
  const parG: Par[] = [];
  compras.forEach((tx, i) => {
    if (aFijo.has(i)) return;
    gCand.forEach((g, j) => {
      if (g.moneda !== tx.moneda || !near(g.monto, tx.monto)) return;
      const d = g.fecha ? dias(g.fecha, tx.fecha) : 99;
      const sim = similitud(tx.descripcion, g.nombre);
      const score = (d === 0 ? 4 : d <= 2 ? 3 : d <= 5 ? 2 : d <= 10 ? 1 : 0) + (sim >= 0.5 ? 3 : sim >= 0.25 ? 2 : 0) + (g.tarjeta_id === tarjetaId && tarjetaId !== null ? 1 : 0);
      parG.push({ i, j, score });
    });
  });
  const aG = asignar(parG);
  aG.forEach((p, i) => {
    const g = gCand[p.j];
    const evidencia = p.score - (g.tarjeta_id === tarjetaId && tarjetaId !== null ? 1 : 0);
    filas[i] = { tx: compras[i], estado: evidencia >= 3 ? "ok" : "dudoso", gasto: g, fechaDistinta: !!g.fecha && g.fecha !== compras[i].fecha, sinTarjeta: tarjetaId !== null && g.tarjeta_id == null };
  });

  // 3) cuotas del mes de la tarjeta
  const cEsperadas = inp.cuotas.filter((c) => (c.activa ?? 1) && (tarjetaId === null || c.tarjeta_id === tarjetaId || c.tarjeta_id == null)
    && cuotaEnMes(c as never, anio, mes) > 0);
  const parC: Par[] = [];
  cuotasTx.forEach((tx, i) => cEsperadas.forEach((c, j) => {
    if (c.moneda !== tx.moneda || !near(c.monto_cuota, tx.monto)) return;
    const n = c.cuota_actual + (anio - c.anio_inicio) * 12 + (mes - c.mes_inicio);
    const num = parseInt((tx.cuota ?? "0/0").split("/")[0]);
    const sim = similitud(tx.descripcion, c.nombre);
    parC.push({ i, j, score: (sim >= 0.5 ? 3 : sim >= 0.25 ? 2 : 0) + (n === num ? 2 : 0) + (c.tarjeta_id === tarjetaId && tarjetaId !== null ? 1 : 0) });
  }));
  const aC = asignar(parC);
  const filasC: FilaCuota[] = cuotasTx.map((tx, i) => {
    const p = aC.get(i);
    if (!p) return { tx, estado: "falta" };
    const c = cEsperadas[p.j];
    const esperada = c.cuota_actual + (anio - c.anio_inicio) * 12 + (mes - c.mes_inicio);
    const num = parseInt((tx.cuota ?? "0/0").split("/")[0]);
    const sim = similitud(tx.descripcion, c.nombre);
    return { tx, estado: sim >= 0.25 || esperada === num ? "ok" : "dudoso", cuota: c, esperada, numeroOk: esperada === num };
  });

  // Sobrantes
  const usadosG = new Set(filas.filter((f) => f.gasto).map((f) => f.gasto!.id));
  const usadasC = new Set(filasC.filter((f) => f.cuota).map((f) => f.cuota!.id));
  const gastosSinResumen = inp.gastos.filter((g) => tarjetaId !== null && g.tarjeta_id === tarjetaId && !usadosG.has(g.id));
  const cuotasSinResumen = cEsperadas.filter((c) => tarjetaId !== null && c.tarjeta_id === tarjetaId && !usadasC.has(c.id));

  // Totales
  const ars = (l: StmtTx[]) => l.filter((t) => t.moneda !== "USD").reduce((s, t) => s + t.monto, 0);
  const usd = [...compras, ...cuotasTx, ...parsed.cargos].filter((t) => t.moneda === "USD").reduce((s, t) => s + t.monto, 0);
  const consumos = ars(compras), cuotasSum = ars(cuotasTx), cargosSum = ars(parsed.cargos);
  const noUsd = <T extends { moneda: string }>(x: T) => x.moneda !== "USD";
  const totalApp =
    inp.gastos.filter((g) => noUsd(g) && tarjetaId !== null && (g.tarjeta_id === tarjetaId || usadosG.has(g.id))).reduce((s, g) => s + g.monto, 0) +
    cEsperadas.filter((c) => noUsd(c) && (usadasC.has(c.id) || c.tarjeta_id === tarjetaId)).reduce((s, c) => s + c.monto_cuota, 0);

  const usdTx = [...compras, ...cuotasTx].filter((t) => t.moneda === "USD").reduce((s, t) => s + t.monto, 0);
  const totalAppUsd =
    inp.gastos.filter((g) => g.moneda === "USD" && tarjetaId !== null && (g.tarjeta_id === tarjetaId || usadosG.has(g.id))).reduce((s, g) => s + g.monto, 0) +
    cEsperadas.filter((c) => c.moneda === "USD" && (usadasC.has(c.id) || c.tarjeta_id === tarjetaId)).reduce((s, c) => s + c.monto_cuota, 0);
  const consumosLeidos = consumos + cuotasSum;
  const imp = parsed.consumosImpresos;
  const lectura = imp ? { ok: Math.abs(consumosLeidos - imp.ars) < 1 && Math.abs(usdTx - imp.usd) < 0.05, leidoArs: consumosLeidos, impresoArs: imp.ars, leidoUsd: usdTx, impresoUsd: imp.usd } : null;
  const ajusteSaldo = parsed.totalAPagar ? Math.round((parsed.totalAPagar.ars - (consumosLeidos + cargosSum + (parsed.percepcionUsd ?? 0))) * 100) / 100 : null;

  // Cuotas futuras: el 1er mes del banco es el del próximo resumen → se paga con el cobro de su vencimiento.
  const base: Mes = parsed.proximoVencimiento ? cicloDe(parseISO(parsed.proximoVencimiento)) : sumarMes({ anio, mes }, 1);
  const futuras = (parsed.cuotasAVencer ?? []).map((c, k) => {
    const m = sumarMes(base, k);
    const app = tarjetaId === null ? 0 : inp.cuotas.filter((q) => (q.activa ?? 1) && q.moneda !== "USD" && q.tarjeta_id === tarjetaId).reduce((s, q) => s + cuotaEnMes(q as never, m.anio, m.mes), 0);
    return { anio: m.anio, mes: m.mes, banco: c.monto, app };
  });

  return {
    compras: filas, cuotas: filasC, totalAppUsd, ajusteSaldo, percepcionUsd: parsed.percepcionUsd ?? 0, lectura, futuras, gastosSinResumen, cuotasSinResumen, cargos: parsed.cargos,
    totalResumen: { ars: consumos + cuotasSum + cargosSum, usd, consumos, cuotas: cuotasSum, cargos: cargosSum }, totalApp,
  };
}
