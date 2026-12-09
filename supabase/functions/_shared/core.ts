// ============================================================
// Núcleo compartido (bot de Telegram + servidor MCP).
// Mismas reglas que la app (frontend/src/lib/ciclo.ts):
//  · mes de cobro: ciclo(M) = [último día hábil de M-1, último día hábil de M − 1 día]
//  · crédito → impacta en el ciclo del VENCIMIENTO del resumen que incluye la compra
//  · cuotas → la 1ª en ese mes y una por mes después
// Sin imports: el cliente de Supabase se inyecta (fácil de testear).
// ============================================================

// deno-lint-ignore no-explicit-any
export type Db = any;
export interface Mes { anio: number; mes: number }
export interface Tarjeta { id: number; nombre: string; tipo: string; ultimos_4?: string | null; activa: boolean | number; dia_cierre?: number | null; dia_vencimiento?: number | null }

// ── Fechas (hora Argentina, UTC-3; trabajamos con y/m/d enteros) ─────────
export interface YMD { y: number; m: number; d: number }
export const hoyAR = (): YMD => {
  const t = new Date(Date.now() - 3 * 3600 * 1000);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
};
const pad = (n: number) => String(n).padStart(2, "0");
export const isoYMD = (x: YMD) => `${x.y}-${pad(x.m)}-${pad(x.d)}`;
export const parseYMD = (s: string): YMD => { const [y, m, d] = s.split("-").map(Number); return { y, m, d }; };
const key = (x: YMD) => x.y * 10000 + x.m * 100 + x.d;
const diasDelMes = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
export function sumarMes(x: Mes, n: number): Mes {
  const i = x.anio * 12 + (x.mes - 1) + n;
  return { anio: Math.floor(i / 12), mes: (i % 12) + 1 };
}
// ── Feriados argentinos (para el último día hábil de cobro) ──────────────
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

export function ultimoHabil(anio: number, mes: number): YMD {
  let d = diasDelMes(anio, mes);
  while (!esHabil(anio, mes, d)) d--;
  return { y: anio, m: mes, d };
}
export function cicloDe(f: YMD): Mes {
  const corte = ultimoHabil(f.y, f.m);
  return key(f) >= key(corte) ? sumarMes({ anio: f.y, mes: f.m }, 1) : { anio: f.y, mes: f.m };
}
const diaEnMes = (y: number, m: number, d: number): YMD => ({ y, m, d: Math.min(d, diasDelMes(y, m)) });
export function resumenDeCompra(compra: YMD, diaCierre: number, diaVenc: number): { cierre: YMD; vencimiento: YMD } {
  let m: Mes = { anio: compra.y, mes: compra.m };
  let cierre = diaEnMes(m.anio, m.mes, diaCierre);
  if (key(compra) > key(cierre)) { m = sumarMes(m, 1); cierre = diaEnMes(m.anio, m.mes, diaCierre); }
  let v = diaEnMes(cierre.y, cierre.m, diaVenc);
  if (key(v) <= key(cierre)) { const n = sumarMes({ anio: cierre.y, mes: cierre.m }, 1); v = diaEnMes(n.anio, n.mes, diaVenc); }
  return { cierre, vencimiento: v };
}
export const esCredito = (t?: Tarjeta | null) =>
  !!t && norm(t.tipo ?? "") !== "debito";
export function mesDeImpacto(f: YMD, t?: Tarjeta | null): Mes {
  if (t && esCredito(t) && t.dia_cierre && t.dia_vencimiento) return cicloDe(resumenDeCompra(f, t.dia_cierre, t.dia_vencimiento).vencimiento);
  return cicloDe(f);
}
export const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
export const nombreMes = (m: number) => MESES[m - 1];
export const mesActual = (): Mes => cicloDe(hoyAR());

// ── Texto / números ──────────────────────────────────────────
export const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim();
export function parseMonto(tok: string): number | null {
  let t = tok.toLowerCase().trim();
  let mult = 1;
  if (t.endsWith("mil")) { mult = 1000; t = t.slice(0, -3); }
  else if (t.endsWith("k")) { mult = 1000; t = t.slice(0, -1); }
  if (!/^[\d.,]+$/.test(t) || t === "") return null;
  t = /,\d{1,2}$/.test(t) ? t.replace(/\./g, "").replace(",", ".") : t.replace(/[.,]/g, "");
  const n = parseFloat(t);
  return isNaN(n) ? null : n * mult;
}
export const fmtArs = (n: number) => n.toLocaleString("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 });
export const fmtMonto = (n: number, moneda: string) =>
  moneda === "USD" ? `US$${n.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : fmtArs(n);
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const fdm = (x: YMD) => `${x.d}/${x.m}`;

// ── Categorías: exacto → sinónimo → parcial ──────────────────
const SINONIMOS: Record<string, string> = {
  nafta: "Transporte", combustible: "Transporte", uber: "Transporte", cabify: "Transporte", didi: "Transporte",
  sube: "Transporte", subte: "Transporte", colectivo: "Transporte", peaje: "Transporte", estacionamiento: "Transporte",
  ypf: "Transporte", shell: "Transporte", axion: "Transporte", taxi: "Transporte",
  super: "Supermercado", supermercado: "Supermercado", coto: "Supermercado", dia: "Supermercado", carrefour: "Supermercado",
  jumbo: "Supermercado", vea: "Supermercado", chino: "Supermercado", verduleria: "Supermercado", almacen: "Supermercado", kiosco: "Supermercado",
  delivery: "Comida", pedidosya: "Comida", rappi: "Comida", mcdonalds: "Comida", burger: "Comida", resto: "Comida",
  restaurante: "Comida", bar: "Comida", cafe: "Comida", comida: "Comida", pizza: "Comida",
  farmacia: "Salud", farmacity: "Salud", medico: "Salud", remedios: "Salud", dentista: "Salud",
  luz: "Servicios", gas: "Servicios", agua: "Servicios", internet: "Servicios", telefono: "Servicios",
  edenor: "Servicios", edesur: "Servicios", metrogas: "Servicios",
  expensas: "Hogar", alquiler: "Hogar", ferreteria: "Hogar",
  netflix: "Suscripciones", spotify: "Suscripciones", disney: "Suscripciones", hbo: "Suscripciones",
  youtube: "Suscripciones", claude: "Suscripciones", chatgpt: "Suscripciones", anthropic: "Suscripciones",
  ropa: "Ropa", zara: "Ropa", indumentaria: "Ropa",
};
export function matchCategoria(words: string[], cats: { nombre: string }[]): { categoria: string; usedIndex: number } {
  const cn = cats.map((c) => ({ nombre: c.nombre, n: norm(c.nombre) }));
  for (let i = 0; i < words.length; i++) {
    const wn = norm(words[i]);
    if (!wn) continue;
    let hit = cn.find((c) => c.n === wn);
    if (hit) return { categoria: hit.nombre, usedIndex: i };
    const target = SINONIMOS[wn];
    if (target) { hit = cn.find((c) => c.n === norm(target)); if (hit) return { categoria: hit.nombre, usedIndex: i }; }
    if (wn.length >= 4) { hit = cn.find((c) => c.n.length >= 4 && (c.n.includes(wn) || wn.includes(c.n))); if (hit) return { categoria: hit.nombre, usedIndex: i }; }
  }
  return { categoria: "Otros", usedIndex: -1 };
}
/** Elige una tarjeta por nombre aproximado ("galicia", "visa", "1234"). */
export function matchTarjeta(q: string | undefined | null, ts: Tarjeta[]): Tarjeta | undefined {
  if (!q) return undefined;
  const n = norm(q);
  if (["debito", "efectivo", "cash"].includes(n)) return undefined;
  return ts.find((t) => norm(t.nombre) === n) ?? ts.find((t) => norm(t.nombre).includes(n) || n.includes(norm(t.nombre)) || (t.ultimos_4 && n.includes(t.ultimos_4)));
}

// ── Operaciones sobre la base ────────────────────────────────
export interface GastoIn {
  monto: number; detalle?: string; categoria?: string; moneda?: "ARS" | "USD";
  tarjeta?: string; cuotas?: number; fecha?: string; medio?: string;
}
export interface Impacto {
  /** Mes de cobro en que cae el gasto (o la 1ª cuota). */
  mes: Mes; ultimaCuota?: Mes; cuotas: number; montoCuota: number;
  tarjeta?: string; cierre?: YMD; vencimiento?: YMD; texto: string;
}

/** Explica cuándo impacta una compra (lo que antes dudabas). */
export function explicarImpacto(fecha: YMD, t: Tarjeta | undefined, cuotas: number, monto: number, moneda = "ARS"): Impacto {
  const mes = mesDeImpacto(fecha, t);
  const n = Math.max(1, cuotas);
  const montoCuota = monto / n;
  const ultima = sumarMes(mes, n - 1);
  const mf = (x: number) => fmtMonto(x, moneda);
  let texto: string;
  let cierre: YMD | undefined, vencimiento: YMD | undefined;
  if (t && esCredito(t) && t.dia_cierre && t.dia_vencimiento) {
    ({ cierre, vencimiento } = resumenDeCompra(fecha, t.dia_cierre, t.dia_vencimiento));
    texto = `Entra al resumen de ${t.nombre} que cierra el ${fdm(cierre)} y vence el ${fdm(vencimiento)}; se paga con el cobro de ${nombreMes(mes.mes)} ${mes.anio}.`;
  } else if (t && esCredito(t)) {
    texto = `${t.nombre} no tiene cierre/vencimiento cargados: lo cuento en el ciclo de la compra (${nombreMes(mes.mes)} ${mes.anio}).`;
  } else {
    texto = `Contado: descuenta de ${nombreMes(mes.mes)} ${mes.anio} (mes de cobro en que lo hacés).`;
  }
  if (n > 1) texto += ` ${n} cuotas de ${mf(montoCuota)}, de ${nombreMes(mes.mes)} ${mes.anio} a ${nombreMes(ultima.mes)} ${ultima.anio}. En el mes de la compra no se descuenta nada.`;
  return { mes, ultimaCuota: n > 1 ? ultima : undefined, cuotas: n, montoCuota, tarjeta: t?.nombre, cierre, vencimiento, texto };
}

export function makeOps(db: Db, userId: string) {
  const tarjetas = async (): Promise<Tarjeta[]> => {
    let r = await db.from("tarjetas").select("id, nombre, tipo, ultimos_4, activa, dia_cierre, dia_vencimiento").eq("user_id", userId);
    if (r.error) r = await db.from("tarjetas").select("id, nombre, tipo, ultimos_4, activa").eq("user_id", userId);
    return ((r.data ?? []) as Tarjeta[]).filter((t) => t.activa === true || t.activa === 1);
  };
  const categorias = async (): Promise<{ nombre: string }[]> => {
    const { data } = await db.from("categorias").select("nombre").eq("user_id", userId).eq("activa", 1);
    return data ?? [];
  };
  const notificar = (titulo: string, detalle: string | null, tabla: string | null, id: number | null) =>
    db.from("notificaciones").insert({ user_id: userId, titulo, detalle, ref_tabla: tabla, ref_id: id });

  /** Carga un gasto (contado, crédito 1 pago o en cuotas) en el mes correcto. */
  async function cargarGasto(i: GastoIn, origen: string) {
    if (!(i.monto > 0)) throw new Error("El monto tiene que ser mayor a 0");
    const ts = await tarjetas();
    const t = matchTarjeta(i.tarjeta, ts);
    if (i.tarjeta && !t && !["debito", "efectivo", "cash"].includes(norm(i.tarjeta))) {
      throw new Error(`No encuentro la tarjeta "${i.tarjeta}". Tarjetas: ${ts.map((x) => x.nombre).join(", ") || "ninguna cargada"}`);
    }
    const cats = await categorias();
    const categoria = i.categoria && cats.some((c) => norm(c.nombre) === norm(i.categoria!))
      ? cats.find((c) => norm(c.nombre) === norm(i.categoria!))!.nombre
      : matchCategoria((i.categoria ?? i.detalle ?? "").split(/\s+/), cats).categoria;
    const moneda = i.moneda ?? "ARS";
    const fecha = i.fecha ? parseYMD(i.fecha) : hoyAR();
    const nombre = cap((i.detalle ?? "").trim() || categoria);
    const cuotas = t && esCredito(t) ? Math.max(1, Math.min(60, Math.round(i.cuotas ?? 1))) : 1;
    const imp = explicarImpacto(fecha, t, cuotas, i.monto, moneda);

    if (cuotas > 1) {
      const { data, error } = await db.from("cuotas").insert({
        user_id: userId, nombre, monto_cuota: Math.round((i.monto / cuotas) * 100) / 100, cuota_actual: 1, total_cuotas: cuotas,
        mes_inicio: imp.mes.mes, anio_inicio: imp.mes.anio, activa: 1, moneda, tarjeta_id: t!.id, categoria,
      }).select("id").single();
      if (error) throw new Error(error.message);
      await notificar(`Cuotas por ${origen}`, `${nombre} · ${fmtMonto(i.monto, moneda)} en ${cuotas}`, "cuotas", data.id);
      return { tipo: "cuotas" as const, id: data.id as number, nombre, categoria, impacto: imp };
    }
    const { data, error } = await db.from("gastos_mensuales").insert({
      user_id: userId, mes: imp.mes.mes, anio: imp.mes.anio, nombre, monto: i.monto, categoria, moneda, fecha: isoYMD(fecha),
      tarjeta_id: t?.id ?? null, medio: i.medio ?? (t && esCredito(t) ? "credito" : (norm(i.tarjeta ?? "") === "efectivo" ? "efectivo" : "debito")),
    }).select("id").single();
    if (error) throw new Error(error.message);
    await notificar(`Gasto por ${origen}`, `${nombre} · ${fmtMonto(i.monto, moneda)} · ${categoria}`, "gastos_mensuales", data.id);
    return { tipo: "gasto" as const, id: data.id as number, nombre, categoria, impacto: imp };
  }

  async function cargarIngreso(campo: "sueldo" | "otros", monto: number, mes: Mes, origen: string) {
    const { data: ex } = await db.from("ingresos").select("sueldo, otros").eq("user_id", userId).eq("mes", mes.mes).eq("anio", mes.anio).maybeSingle();
    const row = { user_id: userId, mes: mes.mes, anio: mes.anio, sueldo: ex?.sueldo ?? 0, otros: ex?.otros ?? 0, [campo]: monto };
    const { data, error } = await db.from("ingresos").upsert(row, { onConflict: "user_id,mes,anio" }).select("id").single();
    if (error) throw new Error(error.message);
    await notificar(`Ingreso por ${origen}`, `${campo} · ${fmtArs(monto)}`, "ingresos", data.id);
    return { id: data.id as number };
  }

  async function borrar(tipo: "gasto" | "cuotas", id: number) {
    const tabla = tipo === "cuotas" ? "cuotas" : "gastos_mensuales";
    const { data } = await db.from(tabla).select("comprobante_url").eq("id", id).eq("user_id", userId).maybeSingle();
    if (data?.comprobante_url) await db.storage.from("comprobantes").remove([data.comprobante_url]);
    await db.from(tabla).delete().eq("id", id).eq("user_id", userId);
    await db.from("notificaciones").delete().eq("ref_tabla", tabla).eq("ref_id", id).eq("user_id", userId);
  }

  async function dolar(): Promise<number> {
    try { const r = await fetch("https://dolarapi.com/v1/dolares/oficial").then((x) => x.json()); return (r?.venta as number) ?? 1000; } catch { return 1000; }
  }
  const pesos = (n: number, m: string, rate: number) => (m === "USD" ? n * rate : n);

  async function fijosDelMes(mes: Mes) {
    const { data } = await db.from("gastos_fijos").select("nombre, monto, moneda, activo, mes, anio, grupo_id").eq("user_id", userId);
    const periodo = mes.anio * 12 + mes.mes;
    const grupos = new Map<number, any>();
    for (const f of data ?? []) {
      if (f.anio * 12 + f.mes > periodo) continue;
      const cur = grupos.get(f.grupo_id);
      if (!cur || f.anio * 12 + f.mes > cur.anio * 12 + cur.mes) grupos.set(f.grupo_id, f);
    }
    return [...grupos.values()].filter((f) => f.activo === 1);
  }

  async function cuotasDelMes(mes: Mes) {
    const { data: cuotas } = await db.from("cuotas").select("id, nombre, monto_cuota, moneda, cuota_actual, total_cuotas, mes_inicio, anio_inicio, tarjeta_id").eq("user_id", userId).eq("activa", 1);
    const { data: pausadas } = await db.from("cuotas_pausadas").select("cuota_id").eq("user_id", userId).eq("mes", mes.mes).eq("anio", mes.anio);
    const paused = new Set((pausadas ?? []).map((p: any) => p.cuota_id));
    const out: any[] = [];
    for (const c of cuotas ?? []) {
      if (paused.has(c.id)) continue;
      const n = c.cuota_actual + (mes.anio - c.anio_inicio) * 12 + (mes.mes - c.mes_inicio);
      if (n >= 1 && n <= c.total_cuotas) out.push({ ...c, numero: n });
    }
    return out;
  }

  async function resumenMes(mes: Mes) {
    const rate = await dolar();
    const { data: ing } = await db.from("ingresos").select("sueldo, otros").eq("user_id", userId).eq("mes", mes.mes).eq("anio", mes.anio).maybeSingle();
    const sueldo = ing?.sueldo ?? 0;
    const ingresos = sueldo + (ing?.otros ?? 0);
    const { data: men } = await db.from("gastos_mensuales").select("monto, moneda").eq("user_id", userId).eq("mes", mes.mes).eq("anio", mes.anio);
    const mensuales = (men ?? []).reduce((s: number, g: any) => s + pesos(g.monto, g.moneda, rate), 0);
    const fijos = (await fijosDelMes(mes)).reduce((s: number, f: any) => s + pesos(f.monto, f.moneda, rate), 0);
    const cuotas = (await cuotasDelMes(mes)).reduce((s: number, c: any) => s + pesos(c.monto_cuota, c.moneda, rate), 0);
    const total = mensuales + fijos + cuotas;
    return { mes, ingresos, sueldo, mensuales, fijos, cuotas, total, balance: ingresos - total, dolar: rate };
  }

  async function movimientos(mes: Mes, limite = 30) {
    const { data } = await db.from("gastos_mensuales").select("id, nombre, monto, moneda, categoria, fecha, tarjeta_id")
      .eq("user_id", userId).eq("mes", mes.mes).eq("anio", mes.anio).order("fecha", { ascending: false }).order("id", { ascending: false }).limit(limite);
    const ts = await tarjetas();
    const cuo = await cuotasDelMes(mes);
    return {
      gastos: (data ?? []).map((g: any) => ({ ...g, tarjeta: ts.find((t) => t.id === g.tarjeta_id)?.nombre ?? null })),
      cuotas: cuo.map((c) => ({ nombre: c.nombre, monto: c.monto_cuota, moneda: c.moneda, cuota: `${c.numero}/${c.total_cuotas}`, tarjeta: ts.find((t) => t.id === c.tarjeta_id)?.nombre ?? null })),
    };
  }

  async function sobres(mes: Mes) {
    const { data: ss } = await db.from("sobres").select("nombre, categoria, monto, moneda").eq("user_id", userId).order("orden");
    const { data: gs } = await db.from("gastos_mensuales").select("categoria, monto, moneda").eq("user_id", userId).eq("mes", mes.mes).eq("anio", mes.anio);
    const rate = await dolar();
    return (ss ?? []).map((s: any) => {
      const gastado = (gs ?? []).filter((g: any) => g.categoria === s.categoria).reduce((a: number, g: any) => a + pesos(g.monto, g.moneda, rate), 0);
      return { sobre: s.nombre, categoria: s.categoria, presupuesto: s.monto, gastado: Math.round(gastado), queda: Math.round(s.monto - gastado) };
    });
  }

  return { tarjetas, categorias, cargarGasto, cargarIngreso, borrar, resumenMes, movimientos, sobres, cuotasDelMes, dolar, notificar };
}
export type Ops = ReturnType<typeof makeOps>;
