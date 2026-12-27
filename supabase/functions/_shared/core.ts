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
const sumarDias = (f: YMD, n: number): YMD => { const d = new Date(Date.UTC(f.y, f.m - 1, f.d + n)); return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() }; };
/** Rango de fechas del mes de cobro: del último día hábil del mes anterior al día previo al último hábil del mes. */
export function rangoCiclo(mes: Mes): { desde: YMD; hasta: YMD } {
  const prev = sumarMes(mes, -1);
  return { desde: ultimoHabil(prev.anio, prev.mes), hasta: sumarDias(ultimoHabil(mes.anio, mes.mes), -1) };
}
/** Próxima fecha (>= desde) con ese día del mes; el 31 cae en el último día de los meses cortos. */
export function proximaConDia(dia: number, desde: YMD): YMD {
  for (let k = 0; k < 2; k++) {
    const m = sumarMes({ anio: desde.y, mes: desde.m }, k);
    const f = diaEnMes(m.anio, m.mes, dia);
    if (key(f) >= key(desde)) return f;
  }
  return desde;
}
export const proximoCobro = (desde: YMD): YMD => {
  const c = ultimoHabil(desde.y, desde.m);
  if (key(c) >= key(desde)) return c;
  const n = sumarMes({ anio: desde.y, mes: desde.m }, 1);
  return ultimoHabil(n.anio, n.mes);
};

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
  nafta: "Transporte", combustible: "Transporte", uber: "Uber y Cabify", cabify: "Uber y Cabify", didi: "Transporte",
  sube: "Transporte", subte: "Transporte", colectivo: "Transporte", peaje: "Transporte", estacionamiento: "Transporte",
  ypf: "Transporte", shell: "Transporte", axion: "Transporte", taxi: "Transporte",
  super: "Supermercado", supermercado: "Supermercado", coto: "Supermercado", dia: "Supermercado", carrefour: "Supermercado",
  jumbo: "Supermercado", vea: "Supermercado", chino: "Supermercado", verduleria: "Supermercado", almacen: "Supermercado", kiosco: "Comida afuera",
  delivery: "Comida afuera", pedidosya: "Comida afuera", rappi: "Comida afuera", mcdonalds: "Comida afuera", burger: "Comida afuera", resto: "Comida afuera",
  restaurante: "Comida afuera", bar: "Salidas", cafe: "Comida afuera", comida: "Comida afuera", pizza: "Comida afuera", helado: "Comida afuera", empanadas: "Comida afuera",
  entrada: "Recitales y entradas", recital: "Recitales y entradas", boca: "Boca", gimnasio: "Gimnasio", psicologia: "Salud", nutricionista: "Salud",
  steam: "Juegos", regalo: "Regalos",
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
    const { data: cfg } = await db.from("plan_config").select("data").eq("user_id", userId).maybeSingle();
    const ref = Number(cfg?.data?.tcUsd); if (ref > 0) return ref; // dólar de referencia (el de venta del banco)
    try { const r = await fetch("https://dolarapi.com/v1/dolares/oficial").then((x) => x.json()); return (r?.venta as number) ?? 1000; } catch { return 1000; }
  }
  const pesos = (n: number, m: string, rate: number) => (m === "USD" ? n * rate : n);

  async function fijosDelMes(mes: Mes) {
    const { data } = await db.from("gastos_fijos").select("*").eq("user_id", userId);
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
      if (mes.anio * 12 + mes.mes >= c.anio_inicio * 12 + c.mes_inicio && n >= 1 && n <= c.total_cuotas) out.push({ ...c, numero: n });
    }
    return out;
  }

  const ymd = (s: string): YMD => parseYMD(String(s).slice(0, 10));

  async function ingresosExtra(mes: Mes) {
    const r = await db.from("ingresos_extra").select("*").eq("user_id", userId).eq("mes", mes.mes).eq("anio", mes.anio).order("fecha_esperada");
    return r.error ? [] : (r.data ?? []);
  }
  async function pagosResumen(mes: Mes) {
    const r = await db.from("pagos_resumen").select("*").eq("user_id", userId).eq("mes", mes.mes).eq("anio", mes.anio);
    return r.error ? [] : (r.data ?? []);
  }
  /** Depositado en metas durante el mes de cobro, en ARS (los retiros restan). */
  async function ahorroDelMes(mes: Mes, rate: number) {
    const { data } = await db.from("depositos_ahorro").select("monto, fecha, metas_ahorro(moneda)").eq("user_id", userId);
    let t = 0;
    for (const d of data ?? []) {
      const c = cicloDe(ymd(d.fecha));
      if (c.anio !== mes.anio || c.mes !== mes.mes) continue;
      const m = Array.isArray(d.metas_ahorro) ? d.metas_ahorro[0] : d.metas_ahorro;
      t += m?.moneda === "USD" ? d.monto * rate : d.monto;
    }
    return t;
  }

  /** Mismo modelo que la app: lo cobrado, los resúmenes pagados por total, USD propios sin restar pesos y el ahorro en metas. */
  async function resumenMes(mes: Mes) {
    const rate = await dolar();
    const { data: ing } = await db.from("ingresos").select("sueldo, otros").eq("user_id", userId).eq("mes", mes.mes).eq("anio", mes.anio).maybeSingle();
    const sueldo = ing?.sueldo ?? 0; const otros = ing?.otros ?? 0;
    const extras = await ingresosExtra(mes);
    const extraArs = (e: any) => pesos(e.monto, e.moneda, rate);
    const extrasCobrados = extras.filter((e: any) => e.cobrado).reduce((a: number, e: any) => a + extraArs(e), 0);
    const aCobrar = extras.filter((e: any) => !e.cobrado).reduce((a: number, e: any) => a + extraArs(e), 0);
    const ingresos = sueldo + otros + extrasCobrados;

    let usdPropios = 0;
    // los USD de tarjeta se compran con pesos (cuentan al tipo de cambio); si el resumen ya está pagado por total, lo de esa tarjeta ya está adentro
    const pagos = await pagosResumen(mes);
    const pagadas = new Set(pagos.map((p: any) => p.tarjeta_id).filter((t: any) => t != null));
    const ars = (x: any, monto: number) => (x.tarjeta_id && pagadas.has(x.tarjeta_id) ? 0 : pesos(monto, x.moneda, rate));
    const { data: men } = await db.from("gastos_mensuales").select("monto, moneda, tarjeta_id").eq("user_id", userId).eq("mes", mes.mes).eq("anio", mes.anio);
    const mensuales = (men ?? []).reduce((s: number, g: any) => s + ars(g, g.monto), 0);
    const fijos = (await fijosDelMes(mes)).reduce((s: number, f: any) => s + ars(f, f.monto), 0);
    const cuotas = (await cuotasDelMes(mes)).reduce((s: number, c: any) => s + ars(c, c.monto_cuota), 0);
    const resumenes = pagos.reduce((s: number, p: any) => s + p.total_ars + (p.usd_origen === "compra" ? p.usd * (p.tc_compra ?? rate) : 0), 0);
    usdPropios += pagos.filter((p: any) => p.usd_origen === "saldo").reduce((s: number, p: any) => s + p.usd, 0);
    const total = mensuales + fijos + cuotas + resumenes;
    const ahorro = await ahorroDelMes(mes, rate);
    return { mes, ingresos, sueldo, otros, extras_cobrados: extrasCobrados, a_cobrar: aCobrar, mensuales, fijos, cuotas, resumenes, usd_propios: usdPropios, total, ahorro, balance: ingresos - total - ahorro, dolar: rate };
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

  /** Sobres por fecha de COMPRA (cualquier medio), con varias categorías por sobre y compensaciones. */
  async function sobres(mes: Mes) {
    const { data: ss } = await db.from("sobres").select("*").eq("user_id", userId).order("orden");
    const rate = await dolar();
    const { desde, hasta } = rangoCiclo(mes);
    const [a, b, m] = await Promise.all([
      db.from("gastos_mensuales").select("categoria, monto, moneda, tarjeta_id").eq("user_id", userId).gte("fecha", isoYMD(desde)).lte("fecha", isoYMD(hasta)),
      db.from("gastos_mensuales").select("categoria, monto, moneda, tarjeta_id").eq("user_id", userId).is("fecha", null).eq("mes", mes.mes).eq("anio", mes.anio),
      db.from("sobres_mov").select("*").eq("user_id", userId).eq("mes", mes.mes).eq("anio", mes.anio),
    ]);
    const gs = [...(a.data ?? []), ...(b.data ?? [])];
    const movs = m.error ? [] : (m.data ?? []);
    const creditos = new Set((await tarjetas()).filter(esCredito).map((t) => t.id));
    const hoy = hoyAR();
    const total = Math.round((Date.UTC(hasta.y, hasta.m - 1, hasta.d) - Date.UTC(desde.y, desde.m - 1, desde.d)) / 86400000) + 1;
    const trans = Math.round((Date.UTC(hoy.y, hoy.m - 1, hoy.d) - Date.UTC(desde.y, desde.m - 1, desde.d)) / 86400000) + 1;
    const frac = Math.min(1, Math.max(0, trans / total));
    return (ss ?? []).map((s: any) => {
      const cats: string[] = (s.categorias && s.categorias.length ? s.categorias : [s.categoria]).filter(Boolean);
      const mias = gs.filter((g: any) => cats.includes(g.categoria));
      const gastado = mias.reduce((x: number, g: any) => x + pesos(g.monto, g.moneda, rate), 0);
      const credito = mias.filter((g: any) => g.tarjeta_id && creditos.has(g.tarjeta_id)).reduce((x: number, g: any) => x + pesos(g.monto, g.moneda, rate), 0);
      const recibido = movs.filter((x: any) => x.tipo === "compensacion" && x.sobre_destino === s.id).reduce((t: number, x: any) => t + x.monto, 0);
      const cedido = movs.filter((x: any) => x.tipo === "compensacion" && x.sobre_origen === s.id).reduce((t: number, x: any) => t + x.monto, 0);
      const tope = pesos(s.topes_mes?.[`${mes.anio}-${mes.mes}`] ?? s.monto, s.moneda, rate) + recibido - cedido;
      const pct = tope > 0 ? (gastado / tope) * 100 : gastado > 0 ? 100 : 0;
      const esperado = tope * frac;
      return {
        sobre: s.nombre, categoria: cats.join(", "), presupuesto: Math.round(tope), gastado: Math.round(gastado), queda: Math.round(tope - gastado),
        pct: Math.round(pct), estado: pct > 100 ? "rojo" : pct >= 80 ? "amarillo" : "verde",
        ritmo: gastado > esperado * 1.1 + 1 ? "adelantado" : gastado < esperado * 0.9 - 1 ? "por debajo" : "en ritmo",
        al_ritmo_actual: Math.round(frac > 0.05 ? Math.max(gastado, gastado / frac) : gastado),
        en_credito: Math.round(credito), compensado: Math.round(recibido - cedido),
      };
    });
  }

  // ── Metas, ingresos extra y resúmenes pagados ──
  async function metas() {
    const { data } = await db.from("metas_ahorro").select("id, nombre, objetivo, acumulado, moneda, tasa_rendimiento, activa").eq("user_id", userId).order("prioridad", { ascending: false });
    return (data ?? []).filter((m: any) => m.activa !== 0);
  }
  /** Monto positivo = depósito (cuenta como ahorro del mes); negativo = retiro (devuelve la plata al mes). */
  async function depositarMeta(q: string, monto: number, fecha?: string) {
    if (!monto) throw new Error("El monto no puede ser 0");
    const ms = await metas(); const n = norm(q);
    const m = ms.find((x: any) => norm(x.nombre) === n) ?? ms.find((x: any) => norm(x.nombre).includes(n) || n.includes(norm(x.nombre)));
    if (!m) throw new Error(`No encuentro la meta "${q}". Metas: ${ms.map((x: any) => x.nombre).join(", ") || "ninguna"}`);
    const f = fecha ?? isoYMD(hoyAR());
    const ins = await db.from("depositos_ahorro").insert({ user_id: userId, meta_id: m.id, monto, fecha: f }).select("id").single();
    if (ins.error) throw new Error(ins.error.message);
    const nuevo = (m.acumulado ?? 0) + monto;
    const up = await db.from("metas_ahorro").update({ acumulado: nuevo }).eq("id", m.id).eq("user_id", userId);
    if (up.error) throw new Error(up.error.message);
    await notificar(monto > 0 ? "Depósito a meta" : "Retiro de meta", `${m.nombre} · ${fmtMonto(Math.abs(monto), m.moneda)}`, null, null);
    return { id: ins.data.id as number, meta: m.nombre as string, moneda: m.moneda as string, acumulado: nuevo, objetivo: m.objetivo as number };
  }
  async function crearIngresoExtra(i: { nombre: string; monto: number; moneda?: string; mes: number; anio: number; fecha_esperada?: string; cobrado?: boolean; fecha_cobro?: string }) {
    const { data, error } = await db.from("ingresos_extra").insert({ user_id: userId, nombre: i.nombre, monto: i.monto, moneda: i.moneda ?? "ARS", mes: i.mes, anio: i.anio,
      fecha_esperada: i.fecha_esperada ?? null, cobrado: !!i.cobrado, fecha_cobro: i.cobrado ? (i.fecha_cobro ?? isoYMD(hoyAR())) : null }).select("id").single();
    if (error) throw new Error(error.message);
    return { id: data.id as number };
  }
  /** Lo marca cobrado y reparte a metas (cada depósito cuenta como ahorro: el ingreso no infla «te queda»). */
  async function cobrarIngresoExtra(id: number, fecha?: string, reparto: { meta: string; monto: number }[] = []) {
    const f = fecha ?? isoYMD(hoyAR());
    for (const r of reparto) if (r.monto > 0) await depositarMeta(r.meta, r.monto, f);
    const { error } = await db.from("ingresos_extra").update({ cobrado: true, fecha_cobro: f }).eq("id", id).eq("user_id", userId);
    if (error) throw new Error(error.message);
  }
  async function registrarPagoResumen(i: { tarjeta?: string; mes: number; anio: number; total_ars: number; usd?: number; usd_origen?: "saldo" | "compra"; tc_compra?: number; fecha_pago?: string }) {
    const t = matchTarjeta(i.tarjeta, await tarjetas());
    if (i.tarjeta && !t) throw new Error(`No encuentro la tarjeta "${i.tarjeta}"`);
    const { data, error } = await db.from("pagos_resumen").insert({ user_id: userId, tarjeta_id: t?.id ?? null, mes: i.mes, anio: i.anio, fecha_pago: i.fecha_pago ?? isoYMD(hoyAR()),
      total_ars: i.total_ars, usd: i.usd ?? 0, usd_origen: i.usd_origen ?? "saldo", tc_compra: i.tc_compra ?? null, descontado_caja: false }).select("id").single();
    if (error) throw new Error(error.message);
    return { id: data.id as number };
  }

  async function fijosPagados(mes: Mes) {
    const r = await db.from("fijos_pagos").select("grupo_id").eq("user_id", userId).eq("anio", mes.anio).eq("mes", mes.mes);
    return new Set<number>((r.error ? [] : (r.data ?? [])).map((x: any) => x.grupo_id));
  }
  /** Marca (o desmarca) un gasto fijo como pagado en un mes de cobro. */
  async function marcarFijoPagado(q: string, mes: Mes, pagado = true) {
    const n = norm(q); const fs = (await fijosDelMes(mes)).filter((f: any) => !f.tarjeta_id);
    const f = fs.find((x: any) => norm(x.nombre) === n) ?? fs.find((x: any) => norm(x.nombre).includes(n) || n.includes(norm(x.nombre)));
    if (!f) throw new Error(`No encuentro un fijo "${q}" en ${nombreMes(mes.mes)}. Fijos: ${fs.map((x: any) => x.nombre).join(", ")}`);
    if (pagado) {
      const { error } = await db.from("fijos_pagos").upsert({ user_id: userId, grupo_id: f.grupo_id, anio: mes.anio, mes: mes.mes, pagado_el: isoYMD(hoyAR()) }, { onConflict: "user_id,grupo_id,anio,mes" });
      if (error) throw new Error(error.message);
    } else await db.from("fijos_pagos").delete().eq("user_id", userId).eq("grupo_id", f.grupo_id).eq("anio", mes.anio).eq("mes", mes.mes);
    return { fijo: f.nombre as string, monto: f.monto as number, moneda: f.moneda as string };
  }

  /** Calendario de pagos y cobros de los próximos N días. */
  async function proximosPagos(dias = 30) {
    const hoy = hoyAR(); const fin = sumarDias(hoy, dias);
    const dentro = (f: YMD) => key(f) >= key(hoy) && key(f) <= key(fin);
    const rate = await dolar();
    const ev: { fecha: string; tipo: string; titulo: string; monto: number; moneda: string; estado: string; nota?: string }[] = [];
    const c0 = mesActual(); const c1 = sumarMes(c0, 1);
    const seen = new Set<string>();
    const pagadosPorMes = new Map<string, Set<number>>();
    for (const c of [c0, c1]) pagadosPorMes.set(`${c.anio}-${c.mes}`, await fijosPagados(c));
    for (const c of [c0, c1]) for (const f of await fijosDelMes(c)) {
      if (!f.tarjeta_id && f.dia_pago && !seen.has(`f${f.grupo_id}`)) {
        const d = proximaConDia(f.dia_pago, hoy); const cd = cicloDe(d);
        if (cd.anio === c.anio && cd.mes === c.mes && dentro(d)) { seen.add(`f${f.grupo_id}`); ev.push({ fecha: isoYMD(d), tipo: "fijo", titulo: f.nombre, monto: f.monto, moneda: f.moneda, estado: pagadosPorMes.get(`${c.anio}-${c.mes}`)?.has(f.grupo_id) ? "pagado" : "pendiente" }); }
      }
      if (f.fin_prueba && !seen.has(`p${f.grupo_id}`)) {
        const d = ymd(f.fin_prueba);
        if (dentro(d)) { seen.add(`p${f.grupo_id}`); ev.push({ fecha: isoYMD(d), tipo: "fin_prueba", titulo: `Termina la prueba gratis: ${f.nombre}`, monto: f.monto, moneda: f.moneda, estado: "aviso", nota: "después se cobra" }); }
      }
    }
    for (const t of (await tarjetas()).filter(esCredito)) {
      if (!t.dia_vencimiento) continue;
      const v = proximaConDia(t.dia_vencimiento, hoy); if (!dentro(v)) continue;
      const mes = cicloDe(v);
      const { data: g } = await db.from("gastos_mensuales").select("monto, moneda").eq("user_id", userId).eq("tarjeta_id", t.id).eq("mes", mes.mes).eq("anio", mes.anio);
      const gastos = (g ?? []).filter((x: any) => x.moneda !== "USD").reduce((s: number, x: any) => s + x.monto, 0);
      const cu = (await cuotasDelMes(mes)).filter((c: any) => c.tarjeta_id === t.id && c.moneda !== "USD").reduce((s: number, c: any) => s + c.monto_cuota, 0);
      const fj = (await fijosDelMes(mes)).filter((f: any) => f.tarjeta_id === t.id && f.moneda !== "USD").reduce((s: number, f: any) => s + f.monto, 0);
      const pagado = (await pagosResumen(mes)).some((p: any) => p.tarjeta_id === t.id);
      ev.push({ fecha: isoYMD(v), tipo: "resumen", titulo: `Vence resumen ${t.nombre}`, monto: Math.round(gastos + cu + fj), moneda: "ARS", estado: pagado ? "pagado" : "pendiente", nota: "estimado: gastos + cuotas + fijos con la tarjeta" });
    }
    const cobro = proximoCobro(hoy);
    if (dentro(cobro)) {
      const m = cicloDe(cobro);
      const { data: ing } = await db.from("ingresos").select("sueldo, otros").eq("user_id", userId).eq("mes", m.mes).eq("anio", m.anio).maybeSingle();
      ev.push({ fecha: isoYMD(cobro), tipo: "cobro", titulo: "Cobro del sueldo", monto: (ing?.sueldo ?? 0) + (ing?.otros ?? 0), moneda: "ARS", estado: "pendiente", nota: ing ? undefined : "sueldo del mes no cargado" });
    }
    for (const c of [c0, c1]) for (const e of await ingresosExtra(c)) {
      if (!e.fecha_esperada || e.cobrado) continue; const d = ymd(e.fecha_esperada);
      if (dentro(d)) ev.push({ fecha: isoYMD(d), tipo: "a_cobrar", titulo: e.nombre, monto: e.monto, moneda: e.moneda, estado: "pendiente" });
    }
    void rate;
    return ev.sort((x, y) => x.fecha.localeCompare(y.fecha));
  }

  return { tarjetas, categorias, cargarGasto, cargarIngreso, borrar, resumenMes, movimientos, sobres, cuotasDelMes, dolar, notificar,
    marcarFijoPagado, fijosPagados, metas, depositarMeta, ingresosExtra, crearIngresoExtra, cobrarIngresoExtra, registrarPagoResumen, proximosPagos };
}
export type Ops = ReturnType<typeof makeOps>;
