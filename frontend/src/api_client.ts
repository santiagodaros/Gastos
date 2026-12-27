/**
 * API Client — same exported surface as the FastAPI version.
 * Internally uses Supabase JS client + TypeScript business logic.
 * Views don't need to change.
 */

import { supabase } from "./lib/supabase";
import { cicloDe, parseISO } from "./lib/ciclo";
import { CONFIG_VACIA, USD_VACIO, type PlanConfig } from "./lib/plan";
import { compressImage } from "./lib/comprobante";
import {
  getCotizacionDolar,
  calcularResumen,
  calcularHistorial,
  calcularProyeccion,
} from "./lib/finance";

// ─── Helpers ─────────────────────────────────────────────────────────────────

async function uid(): Promise<string> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("No autenticado");
  return user.id;
}

function ok<T>(data: T | null, error: { message: string } | null, fallback?: T): T {
  if (error) throw new Error(error.message);
  return (data ?? fallback) as T;
}

let _dolarCache: { rate: number; ts: number } | null = null;
async function getDolarRate(): Promise<number> {
  if (_dolarCache && Date.now() - _dolarCache.ts < 3_600_000) return _dolarCache.rate;
  // dólar de referencia del usuario (el de venta del banco), si lo cargó en Plan → Aportes
  const { data: cfg } = await supabase.from("plan_config").select("data").maybeSingle();
  const ref = Number((cfg?.data as { tcUsd?: number } | null)?.tcUsd);
  const rate = ref > 0 ? ref : await getCotizacionDolar();
  _dolarCache = { rate, ts: Date.now() };
  return rate;
}

// Resuelve la cotización por (anio, mes): usa la guardada de ese mes, o la actual.
function makeRateFor(map: Map<string, number>, current: number) {
  return (anio: number, mes: number) => map.get(`${anio}-${mes}`) ?? current;
}

// ─── Types ───────────────────────────────────────────────────────────────────

export interface GastoMensual {
  id: number;
  mes: number;
  anio: number;
  nombre: string;
  monto: number;
  categoria: string;
  moneda: string;
  nota?: string | null;
  fecha?: string | null;       // día del gasto (YYYY-MM-DD)
  tarjeta_id?: number | null;  // tarjeta/medio con que se pagó
  verificado?: boolean;        // conciliado contra el resumen
  medio?: string | null;       // ej: 'transferencia'
  comprobante_url?: string | null; // ruta del comprobante en Storage
}
export type GastoMensualCreate = Omit<GastoMensual, "id">;

export interface GastoFijo {
  id: number;
  nombre: string;
  monto: number;
  activo: number;
  moneda: string;
  mes: number;
  anio: number;
  grupo_id: number;
  categoria: string;
  nota?: string | null;
  /** Tarjeta con la que se paga (null/ausente = sale de cuenta). Requiere supabase/fijos_tarjeta.sql. */
  tarjeta_id?: number | null;
  /** Día del mes en que se cobra y fin de prueba gratis (requiere supabase/prevision.sql). */
  dia_pago?: number | null;
  fin_prueba?: string | null;
}
export type GastoFijoCreate = Omit<GastoFijo, "id" | "grupo_id">;

export interface Ingresos {
  id: number;
  mes: number;
  anio: number;
  sueldo: number;
  otros: number;
}
export interface IngresosCreate { sueldo: number; otros: number; }

export interface Tarjeta {
  id: number;
  nombre: string;
  tipo: string;
  ultimos_4: string;
  activa: number;
  dia_cierre?: number | null;       // día del mes en que cierra el resumen
  dia_vencimiento?: number | null;  // día del mes en que vence
}
export type TarjetaCreate = Omit<Tarjeta, "id">;

export interface Cuota {
  id: number;
  nombre: string;
  monto_cuota: number;
  cuota_actual: number;
  total_cuotas: number;
  mes_inicio: number;
  anio_inicio: number;
  activa: number;
  moneda: string;
  tarjeta_id: number | null;
  categoria: string;
  nota?: string | null;
  comprobante_url?: string | null;
}
export type CuotaCreate = Omit<Cuota, "id">;

export interface MetaAhorro {
  id: number;
  nombre: string;
  objetivo: number;
  acumulado: number;
  fecha_limite: string | null;
  prioridad: number;
  activa: number;
  tasa_rendimiento: number;
  tipo: string;              // 'meta' | 'inversion'
  aporte_mensual: number;    // aporte mensual estimado (para inversiones)
  moneda: string;            // 'ARS' | 'USD'
}
export type MetaAhorroCreate = Omit<MetaAhorro, "id">;

export interface Posicion {
  id: number;
  meta_id: number;
  tipo: string;              // fci | accion | cedear | bono | on | crypto | plazo_fijo | otro
  ticker: string;
  nombre: string | null;
  cantidad: number;
  precio_compra: number;     // PPC por unidad (bonos/ON: por 100 VN)
  moneda: string;
  tna?: number | null;       // TNA % estimada de la posición (para la tasa ponderada de la meta)
}
export type PosicionCreate = Omit<Posicion, "id">;

/** Resumen de tarjeta pagado, cargado solo por su total (compras anteriores a la app). */
export interface PagoResumen {
  id: number; tarjeta_id: number | null; mes: number; anio: number; fecha_pago?: string | null;
  total_ars: number; usd: number; usd_origen: "saldo" | "compra"; tc_compra?: number | null;
  descontado_caja?: boolean; nota?: string | null;
}
export type PagoResumenCreate = Omit<PagoResumen, "id">;

/** Ingreso extra (aguinaldo, bono…): suma al disponible solo cuando está cobrado. */
export interface IngresoExtra {
  id: number; mes: number; anio: number; nombre: string; monto: number; moneda: string;
  fecha_esperada?: string | null; cobrado: boolean; fecha_cobro?: string | null;
  reparto?: { meta_id: number; monto: number | null }[] | null;
}
export type IngresoExtraCreate = Omit<IngresoExtra, "id">;

export interface ResumenTarjetaPago { tarjeta_id: number | null; ars: number; usd: number; usd_origen: "saldo" | "compra"; tc: number | null }

export interface Resumen {
  mes: number;
  anio: number;
  ingresos: number;          // lo cobrado: sueldo + otros + extras ya cobrados
  sueldo: number;
  otros: number;
  ingresos_extra_cobrados: number;
  ingresos_a_cobrar: number; // extras todavía no cobrados: NO suman al disponible
  gastos_fijos: number;
  gastos_mensuales: number;
  cuotas: number;
  gastos_resumenes: number;  // resúmenes pagados cargados por total (pesos + dólares comprados con pesos)
  resumenes: ResumenTarjetaPago[];
  usd_propios: number;       // consumos USD de tarjeta que se pagan con dólares propios: no restan pesos
  total_gastos: number;
  ahorro: number;            // depositado en metas ese mes (ARS); resta del balance
  balance: number;
  dolar_rate: number;
}

export interface ResumenMes extends Resumen { label: string; }

export interface DolarResponse { venta: number; cache_age_seconds: number | null; }

export interface Categoria {
  id: number;
  nombre: string;
  color: string;
  icono?: string | null;   // emoji (requiere supabase/categorias_icono.sql)
  activa: number;
}
export type CategoriaCreate = Omit<Categoria, "id" | "activa">;

export interface CategoriaBreakdown {
  categoria: string;
  color: string;
  total: number;
}

export interface CuotaProyectada {
  id: number;
  nombre: string;
  monto_ars: number;
  numero_cuota: number;
  total_cuotas: number;
}
export interface ProyeccionMes {
  mes: number;
  anio: number;
  label: string;
  total_ars: number;
  cuotas: CuotaProyectada[];
}

// ─── Dólar ───────────────────────────────────────────────────────────────────

export const dolarApi = {
  get: async (): Promise<DolarResponse> => ({
    venta: await getDolarRate(),
    cache_age_seconds: null,
  }),
};

// ─── Cotización del dólar por mes ─────────────────────────────────────────────

export const cotizacionesApi = {
  getMap: async (): Promise<Map<string, number>> => {
    const map = new Map<string, number>();
    const { data, error } = await supabase.from("cotizaciones").select("anio, mes, valor");
    if (error) return map; // tabla sin crear → mapa vacío (cae al dólar actual)
    for (const r of (data ?? []) as { anio: number; mes: number; valor: number }[]) {
      map.set(`${r.anio}-${r.mes}`, r.valor);
    }
    return map;
  },

  get: async (anio: number, mes: number): Promise<number | null> => {
    const { data, error } = await supabase
      .from("cotizaciones").select("valor").eq("anio", anio).eq("mes", mes).maybeSingle();
    if (error) return null;
    return data?.valor ?? null;
  },

  upsert: async (anio: number, mes: number, valor: number): Promise<void> => {
    const { error } = await supabase
      .from("cotizaciones")
      .upsert({ user_id: await uid(), anio, mes, valor }, { onConflict: "user_id,anio,mes" });
    if (error) throw new Error(error.message);
  },

  // Captura la cotización del mes actual si todavía no está guardada.
  ensureCurrent: async (): Promise<void> => {
    try {
      const now = new Date();
      const anio = now.getFullYear(), mes = now.getMonth() + 1;
      const { data } = await supabase
        .from("cotizaciones").select("id").eq("anio", anio).eq("mes", mes).maybeSingle();
      if (data) return;
      const valor = await getDolarRate();
      await supabase.from("cotizaciones")
        .upsert({ user_id: await uid(), anio, mes, valor }, { onConflict: "user_id,anio,mes" });
    } catch { /* tabla sin crear o sin sesión → ignora */ }
  },
};

// ─── Resumen ─────────────────────────────────────────────────────────────────

export const resumenApi = {
  get: async (anio: number, mes: number): Promise<Resumen> => {
    await cotizacionesApi.ensureCurrent();
    const [current, rateMap] = await Promise.all([getDolarRate(), cotizacionesApi.getMap()]);
    const rateFor = makeRateFor(rateMap, current);
    const [ingRes, fijRes, menRes, cuoRes, pauRes, ahorros, pagos, ingresosExtra] = await Promise.all([
      supabase.from("ingresos").select("*").eq("mes", mes).eq("anio", anio).maybeSingle(),
      supabase.from("gastos_fijos").select("*"),
      supabase.from("gastos_mensuales").select("*").eq("mes", mes).eq("anio", anio),
      supabase.from("cuotas").select("*").eq("activa", 1),
      supabase.from("cuotas_pausadas").select("cuota_id").eq("mes", mes).eq("anio", anio),
      ahorroPorMes(rateFor),
      pagosResumenApi.list(anio, mes),
      ingresosExtraApi.list(anio, mes),
    ]);
    return calcularResumen(
      anio, mes,
      ingRes.data,
      ok(fijRes.data, fijRes.error, []),
      ok(menRes.data, menRes.error, []),
      ok(cuoRes.data, cuoRes.error, []),
      new Set((pauRes.data ?? []).map((p: { cuota_id: number }) => p.cuota_id)),
      rateFor,
      ahorros.get(`${anio}-${mes}`) ?? 0,
      { pagos, ingresosExtra },
    );
  },

  clonar: async (anio: number, mes: number) => {
    const userId = await uid();
    const prevM = mes > 1 ? mes - 1 : 12;
    const prevY = mes > 1 ? anio : anio - 1;
    const { data, error } = await supabase
      .from("gastos_mensuales")
      .select("nombre, monto, categoria, moneda")
      .eq("mes", prevM).eq("anio", prevY);
    if (error) throw new Error(error.message);
    if (!data?.length) throw new Error(`No hay gastos en ${prevM}/${prevY}`);
    const rows = data.map((g) => ({ ...g, mes, anio, user_id: userId }));
    const { error: e2 } = await supabase.from("gastos_mensuales").insert(rows);
    if (e2) throw new Error(e2.message);
    return { clonados: rows.length, origen: { mes: prevM, anio: prevY }, destino: { mes, anio }, pre_existing: 0 };
  },
};

// ─── Gastos Mensuales ─────────────────────────────────────────────────────────

const GASTO_COLS = "id, mes, anio, nombre, monto, categoria, moneda, nota, fecha, tarjeta_id, verificado, medio, comprobante_url";

// Un comprobante para la galería por mes (viene de un gasto o de una cuota).
export interface ComprobanteItem {
  tipo: "gasto" | "cuota";
  id: number;
  nombre: string;
  monto: number;
  moneda: string;
  mes: number;
  anio: number;
  path: string;
}

// Subida/lectura/borrado de comprobantes en Storage.
export const comprobantesApi = {
  signedUrl: async (path: string): Promise<string | null> => {
    const { data, error } = await supabase.storage.from("comprobantes").createSignedUrl(path, 120);
    if (error) return null;
    return data?.signedUrl ?? null;
  },

  // Varias signed URLs de una (para galerías). Devuelve { path: url }.
  signedUrls: async (paths: string[]): Promise<Record<string, string>> => {
    const out: Record<string, string> = {};
    if (!paths.length) return out;
    const { data, error } = await supabase.storage.from("comprobantes").createSignedUrls(paths, 3600);
    if (error) return out;
    for (const d of data ?? []) {
      if (d.path && d.signedUrl) out[d.path] = d.signedUrl;
    }
    return out;
  },

  // Todos los comprobantes cargados (gastos + cuotas), para la galería por mes.
  listItems: async (): Promise<ComprobanteItem[]> => {
    const [g, c] = await Promise.all([
      supabase.from("gastos_mensuales")
        .select("id, nombre, monto, moneda, mes, anio, comprobante_url").not("comprobante_url", "is", null),
      supabase.from("cuotas")
        .select("id, nombre, monto_cuota, moneda, mes_inicio, anio_inicio, comprobante_url").not("comprobante_url", "is", null),
    ]);
    const items: ComprobanteItem[] = [];
    for (const x of (g.data ?? []) as any[]) {
      items.push({ tipo: "gasto", id: x.id, nombre: x.nombre, monto: x.monto, moneda: x.moneda, mes: x.mes, anio: x.anio, path: x.comprobante_url });
    }
    for (const x of (c.data ?? []) as any[]) {
      items.push({ tipo: "cuota", id: x.id, nombre: x.nombre, monto: x.monto_cuota, moneda: x.moneda, mes: x.mes_inicio, anio: x.anio_inicio, path: x.comprobante_url });
    }
    return items;
  },

  // Sube un archivo (comprime si es imagen) y devuelve su ruta en Storage.
  upload: async (file: File): Promise<string> => {
    const userId = await uid();
    const isImage = file.type.startsWith("image/");
    let body: Blob = file;
    let ext = (file.name.split(".").pop() || "jpg").toLowerCase();
    let contentType = file.type || "application/octet-stream";
    if (isImage) {
      body = await compressImage(file);
      ext = "jpg";
      contentType = "image/jpeg";
    }
    const path = `${userId}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`;
    const { error } = await supabase.storage.from("comprobantes").upload(path, body, { contentType, upsert: false });
    if (error) throw new Error(error.message);
    return path;
  },

  remove: async (path: string) => {
    await supabase.storage.from("comprobantes").remove([path]);
  },
};

export const gastosApi = {
  list: async (anio: number, mes: number): Promise<GastoMensual[]> => {
    const { data, error } = await supabase
      .from("gastos_mensuales").select(GASTO_COLS)
      .eq("mes", mes).eq("anio", anio).order("fecha", { ascending: true }).order("id");
    return ok(data, error, []);
  },

  create: async (body: GastoMensualCreate): Promise<GastoMensual> => {
    const { data, error } = await supabase
      .from("gastos_mensuales").insert({ ...body, user_id: await uid() }).select(GASTO_COLS).single();
    return ok(data, error);
  },

  // Inserción masiva (usado por el importador de resúmenes).
  createMany: async (bodies: GastoMensualCreate[]): Promise<number> => {
    if (!bodies.length) return 0;
    const userId = await uid();
    const rows = bodies.map((b) => ({ ...b, user_id: userId }));
    const { error } = await supabase.from("gastos_mensuales").insert(rows);
    if (error) throw new Error(error.message);
    return rows.length;
  },

  update: async (id: number, body: Partial<GastoMensualCreate>): Promise<GastoMensual> => {
    const { data, error } = await supabase
      .from("gastos_mensuales").update(body).eq("id", id).select(GASTO_COLS).single();
    return ok(data, error);
  },

  // Marca varios gastos como verificados (conciliados) de una.
  marcarVerificados: async (ids: number[]) => {
    if (!ids.length) return;
    const { error } = await supabase.from("gastos_mensuales").update({ verificado: true }).in("id", ids);
    if (error) throw new Error(error.message);
  },

  delete: async (id: number) => {
    const { error } = await supabase.from("gastos_mensuales").delete().eq("id", id);
    if (error) throw new Error(error.message);
    return { deleted: true };
  },
};

// ─── Gastos Fijos ─────────────────────────────────────────────────────────────

export const fijosApi = {
  list: async (anio: number, mes: number): Promise<GastoFijo[]> => {
    const { data, error } = await supabase
      .from("gastos_fijos").select("*");
    const all = ok(data, error, []) as GastoFijo[];
    // Temporal filtering in TypeScript (mirrors the SQL subquery from FastAPI)
    const { getActiveFijosForMonth } = await import("./lib/finance");
    return getActiveFijosForMonth(all, anio, mes);
  },

  create: async (body: GastoFijoCreate): Promise<GastoFijo> => {
    const userId = await uid();
    // Insert with temp grupo_id, then update to the new row's id
    const { data, error } = await supabase
      .from("gastos_fijos")
      .insert({ ...body, user_id: userId, grupo_id: 0 })
      .select("*")
      .single();
    const row = ok(data, error) as GastoFijo;
    // Con supabase/fijos_grupo_atomico.sql el grupo ya viene asignado; sin ella, lo completamos acá.
    if (!row.grupo_id) {
      await supabase.from("gastos_fijos").update({ grupo_id: row.id }).eq("id", row.id);
      return { ...row, grupo_id: row.id };
    }
    return row;
  },

  /** Vigentes del mes, incluidos los que quedaron inactivos (para poder reactivarlos). */
  listVigentes: async (anio: number, mes: number): Promise<GastoFijo[]> => {
    const { data, error } = await supabase.from("gastos_fijos").select("*");
    const { getFijosVigentes } = await import("./lib/finance");
    return getFijosVigentes(ok(data, error, []) as GastoFijo[], anio, mes);
  },

  /**
   * Cambia un fijo a partir de (anio, mes).
   *  · "adelante": desde ese mes en adelante (reemplaza cualquier cambio programado más adelante).
   *  · "mes": solo ese mes; el mes siguiente vuelve a quedar como estaba.
   * El historial anterior no se toca. Cada grupo es una línea de tiempo de versiones.
   */
  aplicar: async (
    item: GastoFijo,
    desde: { anio: number; mes: number },
    alcance: "mes" | "adelante",
    cambios: Partial<GastoFijoCreate>,
  ): Promise<void> => {
    const userId = await uid();
    const { data, error } = await supabase.from("gastos_fijos").select("*").eq("grupo_id", item.grupo_id);
    if (error) throw new Error(error.message);
    const vers = (data ?? []) as GastoFijo[];
    const per = (r: { anio: number; mes: number }) => r.anio * 12 + r.mes;
    const p0 = per(desde);
    const p1 = alcance === "mes" ? p0 : null;
    const base = vers.filter((v) => per(v) <= p0).sort((a, b) => per(b) - per(a))[0] ?? item;
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const limpio = ({ id, ...r }: GastoFijo & { created_at?: string }) => { delete r.created_at; return r; };
    const nueva = { ...limpio(base), ...cambios, mes: desde.mes, anio: desde.anio, user_id: userId, grupo_id: item.grupo_id };
    const filas: Record<string, unknown>[] = [nueva];
    if (p1 !== null && !vers.some((v) => per(v) === p1 + 1)) {
      const sig = { anio: Math.floor(p1 / 12), mes: (p1 % 12) + 1 };
      filas.push({ ...limpio(base), mes: sig.mes, anio: sig.anio, user_id: userId, grupo_id: item.grupo_id });
    }
    // Primero inserta lo nuevo, después borra lo reemplazado: si algo falla no se pierde el dato.
    const ins = await supabase.from("gastos_fijos").insert(filas);
    if (ins.error) throw new Error(ins.error.message);
    const viejos = vers.filter((v) => per(v) >= p0 && (p1 === null || per(v) <= p1)).map((v) => v.id);
    if (viejos.length) {
      const del = await supabase.from("gastos_fijos").delete().in("id", viejos);
      if (del.error) throw new Error(del.error.message);
    }
  },

  /** Saca un fijo: "mes" = solo ese mes · "adelante" = de ese mes en adelante (queda el historial) · "todo" = borra todo, historial incluido. */
  quitar: async (item: GastoFijo, desde: { anio: number; mes: number }, alcance: "mes" | "adelante" | "todo"): Promise<void> => {
    if (alcance === "mes") return fijosApi.aplicar(item, desde, "mes", { activo: 0 });
    if (alcance === "adelante") {
      const { data, error } = await supabase.from("gastos_fijos").select("id, anio, mes").eq("grupo_id", item.grupo_id);
      if (error) throw new Error(error.message);
      const p0 = desde.anio * 12 + desde.mes;
      const hayAntes = (data ?? []).some((v: { anio: number; mes: number }) => v.anio * 12 + v.mes < p0);
      if (hayAntes) return fijosApi.aplicar(item, desde, "adelante", { activo: 0 });
    }
    const { error } = await supabase.from("gastos_fijos").delete().eq("grupo_id", item.grupo_id);
    if (error) throw new Error(error.message);
  },
};

// ─── Ingresos ─────────────────────────────────────────────────────────────────

export const ingresosApi = {
  get: async (anio: number, mes: number): Promise<Ingresos> => {
    const { data, error } = await supabase
      .from("ingresos").select("*").eq("mes", mes).eq("anio", anio).maybeSingle();
    if (error) throw new Error(error.message);
    return data ?? { id: 0, mes, anio, sueldo: 0, otros: 0 };
  },

  upsert: async (anio: number, mes: number, body: IngresosCreate): Promise<Ingresos> => {
    const userId = await uid();
    const { data, error } = await supabase
      .from("ingresos")
      .upsert({ ...body, mes, anio, user_id: userId }, { onConflict: "user_id,mes,anio" })
      .select("*").single();
    return ok(data, error);
  },

  delete: async (anio: number, mes: number) => {
    const { error } = await supabase
      .from("ingresos").delete().eq("mes", mes).eq("anio", anio);
    if (error) throw new Error(error.message);
    return { deleted: true };
  },
};

// ─── Resúmenes pagados (solo total) e ingresos a cobrar ─────────────────────────
// Tablas de supabase/pagos_resumen_e_ingresos.sql: si todavía no se crearon, las lecturas devuelven [].

async function ajustarCajaUsd(delta: number) {
  const cfg = await planApi.getConfig();
  const u = { ...USD_VACIO, ...(cfg.usd ?? {}) };
  await planApi.saveConfig({ ...cfg, usd: { ...u, disponible: Math.max(0, u.disponible + delta) } });
}

export const pagosResumenApi = {
  list: async (anio: number, mes: number): Promise<PagoResumen[]> => {
    const { data, error } = await supabase.from("pagos_resumen").select("*").eq("mes", mes).eq("anio", anio);
    return error ? [] : (data ?? []) as PagoResumen[];
  },
  all: async (): Promise<PagoResumen[]> => {
    const { data, error } = await supabase.from("pagos_resumen").select("*");
    return error ? [] : (data ?? []) as PagoResumen[];
  },
  create: async (body: PagoResumenCreate, descontarCaja = false): Promise<PagoResumen> => {
    const { data, error } = await supabase.from("pagos_resumen")
      .insert({ ...body, descontado_caja: descontarCaja && body.usd_origen === "saldo" && body.usd > 0, user_id: await uid() })
      .select("*").single();
    if (error) throw new Error(error.message.includes("pagos_resumen") ? "Falta correr supabase/pagos_resumen_e_ingresos.sql" : error.message);
    if (descontarCaja && body.usd_origen === "saldo" && body.usd > 0) await ajustarCajaUsd(-body.usd).catch(() => {});
    return data as PagoResumen;
  },
  delete: async (p: PagoResumen) => {
    const { error } = await supabase.from("pagos_resumen").delete().eq("id", p.id);
    if (error) throw new Error(error.message);
    if (p.descontado_caja && p.usd > 0) await ajustarCajaUsd(p.usd).catch(() => {});
  },
};

export const ingresosExtraApi = {
  list: async (anio: number, mes: number): Promise<IngresoExtra[]> => {
    const { data, error } = await supabase.from("ingresos_extra").select("*").eq("mes", mes).eq("anio", anio).order("fecha_esperada");
    return error ? [] : (data ?? []) as IngresoExtra[];
  },
  all: async (): Promise<IngresoExtra[]> => {
    const { data, error } = await supabase.from("ingresos_extra").select("*");
    return error ? [] : (data ?? []) as IngresoExtra[];
  },
  create: async (body: IngresoExtraCreate): Promise<IngresoExtra> => {
    const { data, error } = await supabase.from("ingresos_extra").insert({ ...body, user_id: await uid() }).select("*").single();
    if (error) throw new Error(error.message.includes("ingresos_extra") ? "Falta correr supabase/pagos_resumen_e_ingresos.sql" : error.message);
    return data as IngresoExtra;
  },
  update: async (id: number, body: Partial<IngresoExtraCreate>) => {
    const { error } = await supabase.from("ingresos_extra").update(body).eq("id", id);
    if (error) throw new Error(error.message);
  },
  delete: async (id: number) => {
    const { error } = await supabase.from("ingresos_extra").delete().eq("id", id);
    if (error) throw new Error(error.message);
  },
  /** Lo marca cobrado y reparte a metas: cada depósito cuenta como ahorro, así el ingreso no infla el disponible. */
  cobrar: async (e: IngresoExtra, fecha: string, reparto: { meta_id: number; monto: number }[]) => {
    for (const r of reparto) if (r.monto > 0) await metasApi.depositar(r.meta_id, r.monto, fecha);
    const { error } = await supabase.from("ingresos_extra").update({ cobrado: true, fecha_cobro: fecha }).eq("id", e.id);
    if (error) throw new Error(error.message);
  },
  /** Deshace «cobrado» (no revierte los depósitos: borralos en Reservas si hace falta). */
  descobrar: async (id: number) => {
    const { error } = await supabase.from("ingresos_extra").update({ cobrado: false, fecha_cobro: null }).eq("id", id);
    if (error) throw new Error(error.message);
  },
};

// ─── Tarjetas ─────────────────────────────────────────────────────────────────

export const tarjetasApi = {
  list: async (): Promise<Tarjeta[]> => {
    const full = await supabase
      .from("tarjetas").select("id, nombre, tipo, ultimos_4, activa, dia_cierre, dia_vencimiento").order("nombre");
    if (!full.error) return (full.data ?? []) as Tarjeta[];
    // columnas de cierre/vencimiento sin crear todavía (falta supabase/ciclo.sql)
    const { data, error } = await supabase
      .from("tarjetas").select("id, nombre, tipo, ultimos_4, activa").order("nombre");
    return ok(data, error, []);
  },

  get: async (id: number): Promise<Tarjeta> => {
    const { data, error } = await supabase
      .from("tarjetas").select("id, nombre, tipo, ultimos_4, activa").eq("id", id).single();
    return ok(data, error);
  },

  create: async (body: TarjetaCreate): Promise<Tarjeta> => {
    const { data, error } = await supabase
      .from("tarjetas").insert({ ...body, user_id: await uid() })
      .select("id, nombre, tipo, ultimos_4, activa").single();
    return ok(data, error);
  },

  update: async (id: number, body: TarjetaCreate): Promise<Tarjeta> => {
    const { data, error } = await supabase
      .from("tarjetas").update(body).eq("id", id)
      .select("id, nombre, tipo, ultimos_4, activa").single();
    return ok(data, error);
  },

  delete: async (id: number) => {
    const { error } = await supabase.from("tarjetas").delete().eq("id", id);
    if (error) throw new Error(error.message);
    return { deleted: true };
  },
};

// ─── Cuotas ───────────────────────────────────────────────────────────────────

const CUOTA_COLS = "id, nombre, monto_cuota, cuota_actual, total_cuotas, mes_inicio, anio_inicio, activa, moneda, tarjeta_id, categoria, nota, comprobante_url";

export const cuotasApi = {
  list: async (): Promise<Cuota[]> => {
    const { data, error } = await supabase.from("cuotas").select(CUOTA_COLS).order("id");
    return ok(data, error, []);
  },

  get: async (id: number): Promise<Cuota> => {
    const { data, error } = await supabase.from("cuotas").select(CUOTA_COLS).eq("id", id).single();
    return ok(data, error);
  },

  create: async (body: CuotaCreate): Promise<Cuota> => {
    const { data, error } = await supabase
      .from("cuotas").insert({ ...body, user_id: await uid() }).select(CUOTA_COLS).single();
    return ok(data, error);
  },

  update: async (id: number, body: CuotaCreate): Promise<Cuota> => {
    const { data, error } = await supabase
      .from("cuotas").update(body).eq("id", id).select(CUOTA_COLS).single();
    return ok(data, error);
  },

  delete: async (id: number) => {
    const { error } = await supabase.from("cuotas").delete().eq("id", id);
    if (error) throw new Error(error.message);
    return { deleted: true };
  },

  pausar: async (id: number, anio: number, mes: number) => {
    const { error } = await supabase
      .from("cuotas_pausadas")
      .insert({ cuota_id: id, mes, anio, user_id: await uid() });
    if (error) throw new Error(error.message);
    return { paused: true };
  },

  reactivar: async (id: number, anio: number, mes: number) => {
    const { error } = await supabase
      .from("cuotas_pausadas").delete().eq("cuota_id", id).eq("mes", mes).eq("anio", anio);
    if (error) throw new Error(error.message);
    return { paused: false };
  },
};

// ─── Metas de Ahorro ──────────────────────────────────────────────────────────

const META_COLS = "id, nombre, objetivo, acumulado, fecha_limite, prioridad, activa, tasa_rendimiento, tipo, aporte_mensual, moneda";

export const metasApi = {
  /** Fija la TNA de la meta (p. ej. la ponderada de su cartera). */
  setTna: async (id: number, tna: number): Promise<void> => {
    const { error } = await supabase.from("metas_ahorro").update({ tasa_rendimiento: tna }).eq("id", id);
    if (error) throw new Error(error.message);
  },
  list: async (): Promise<MetaAhorro[]> => {
    const { data, error } = await supabase
      .from("metas_ahorro").select(META_COLS).order("prioridad", { ascending: false });
    return ok(data, error, []);
  },

  get: async (id: number): Promise<MetaAhorro> => {
    const { data, error } = await supabase.from("metas_ahorro").select(META_COLS).eq("id", id).single();
    return ok(data, error);
  },

  create: async (body: MetaAhorroCreate): Promise<MetaAhorro> => {
    const { data, error } = await supabase
      .from("metas_ahorro").insert({ ...body, user_id: await uid() }).select(META_COLS).single();
    return ok(data, error);
  },

  update: async (id: number, body: MetaAhorroCreate): Promise<MetaAhorro> => {
    const { data, error } = await supabase
      .from("metas_ahorro").update(body).eq("id", id).select(META_COLS).single();
    return ok(data, error);
  },

  delete: async (id: number) => {
    const { error } = await supabase.from("metas_ahorro").delete().eq("id", id);
    if (error) throw new Error(error.message);
    return { deleted: true };
  },

  depositar: async (id: number, monto: number, fecha?: string) => {
    const userId = await uid();
    // fecha local (toISOString da la UTC y de noche en AR cae en el día siguiente)
    const hoy = new Date();
    const fechaFinal = fecha ?? `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, "0")}-${String(hoy.getDate()).padStart(2, "0")}`;
    const { error: e1 } = await supabase
      .from("depositos_ahorro")
      .insert({ meta_id: id, monto, fecha: fechaFinal, user_id: userId });
    if (e1) throw new Error(e1.message);
    const { data, error: e2 } = await supabase.rpc("incrementar_acumulado", {
      p_meta_id: id, p_monto: monto,
    });
    // fallback if RPC not available: manual update
    if (e2) {
      const { data: meta } = await supabase.from("metas_ahorro").select("acumulado").eq("id", id).single();
      await supabase.from("metas_ahorro").update({ acumulado: (meta?.acumulado ?? 0) + monto }).eq("id", id);
    }
    return { deposito: { monto, fecha: fechaFinal }, meta: data };
  },
};

// ─── Categorías ───────────────────────────────────────────────────────────────

export const categoriasApi = {
  list: async (): Promise<Categoria[]> => {
    const { data, error } = await supabase
      .from("categorias").select("*").eq("activa", 1).order("nombre");
    return ok(data, error, []);
  },

  create: async (body: CategoriaCreate): Promise<Categoria> => {
    const { data, error } = await supabase
      .from("categorias")
      .insert({ ...body, user_id: await uid() })
      .select("*").single();
    return ok(data, error);
  },

  update: async (id: number, body: CategoriaCreate): Promise<Categoria> => {
    const { data, error } = await supabase
      .from("categorias").update(body).eq("id", id).select("*").single();
    return ok(data, error);
  },

  delete: async (id: number) => {
    const { error } = await supabase.from("categorias").update({ activa: 0 }).eq("id", id);
    if (error) throw new Error(error.message);
    return { deleted: true };
  },
};

// ─── Historial ────────────────────────────────────────────────────────────────

export const historialApi = {
  get: async (meses: number): Promise<ResumenMes[]> => {
    const [current, rateMap] = await Promise.all([getDolarRate(), cotizacionesApi.getMap()]);
    const rateFor = makeRateFor(rateMap, current);
    const [fijRes, ingRes, menRes, cuoRes, pauRes, ahorros, pagos, extras] = await Promise.all([
      supabase.from("gastos_fijos").select("*"),
      supabase.from("ingresos").select("id, mes, anio, sueldo, otros"),
      supabase.from("gastos_mensuales").select("id, mes, anio, nombre, monto, categoria, moneda, nota, tarjeta_id"),
      supabase.from("cuotas").select("id, nombre, monto_cuota, cuota_actual, total_cuotas, mes_inicio, anio_inicio, activa, moneda, tarjeta_id, categoria").eq("activa", 1),
      supabase.from("cuotas_pausadas").select("cuota_id, mes, anio"),
      ahorroPorMes(rateFor),
      pagosResumenApi.all(),
      ingresosExtraApi.all(),
    ]);
    return calcularHistorial(
      meses,
      ok(fijRes.data, fijRes.error, []),
      ok(ingRes.data, ingRes.error, []),
      ok(menRes.data, menRes.error, []),
      ok(cuoRes.data, cuoRes.error, []),
      ok(pauRes.data, pauRes.error, []),
      rateFor,
      ahorros,
      { pagos, ingresosExtra: extras },
    );
  },
};

// ─── Proyección ───────────────────────────────────────────────────────────────

export const proyeccionApi = {
  get: async (meses: number): Promise<ProyeccionMes[]> => {
    const dolarRate = await getDolarRate();
    const { data, error } = await supabase
      .from("cuotas").select(CUOTA_COLS).eq("activa", 1);
    return calcularProyeccion(ok(data, error, []), dolarRate, meses);
  },
};

// ─── Desglose por Categoría ───────────────────────────────────────────────────

export const resumenCategoriasApi = {
  get: async (anio: number, mes: number): Promise<CategoriaBreakdown[]> => {
    const [current, rateMap] = await Promise.all([getDolarRate(), cotizacionesApi.getMap()]);
    const dolarRate = rateMap.get(`${anio}-${mes}`) ?? current;

    const [catRes, menRes, fijRes, cuoRes, pauRes] = await Promise.all([
      supabase.from("categorias").select("nombre, color").eq("activa", 1),
      supabase.from("gastos_mensuales").select("categoria, monto, moneda").eq("mes", mes).eq("anio", anio),
      supabase.from("gastos_fijos").select("*"),
      supabase.from("cuotas").select("id, monto_cuota, moneda, total_cuotas, mes_inicio, anio_inicio, activa, categoria").eq("activa", 1),
      supabase.from("cuotas_pausadas").select("cuota_id").eq("mes", mes).eq("anio", anio),
    ]);

    // Map de categoria → color
    const colorMap = new Map<string, string>(
      (catRes.data ?? []).map((c: { nombre: string; color: string }) => [c.nombre, c.color])
    );

    const pausedIds = new Set<number>(
      (pauRes.data ?? []).map((p: { cuota_id: number }) => p.cuota_id)
    );

    const totals = new Map<string, number>();
    const toArs = (monto: number, moneda: string) => moneda === "USD" ? monto * dolarRate : monto;

    // Gastos mensuales
    for (const g of ok(menRes.data, menRes.error, []) as { categoria: string; monto: number; moneda: string }[]) {
      const cat = g.categoria || "Sin categoría";
      totals.set(cat, (totals.get(cat) ?? 0) + toArs(g.monto, g.moneda));
    }

    // Gastos fijos (activos para el mes)
    const { getActiveFijosForMonth } = await import("./lib/finance");
    const activeFijos = getActiveFijosForMonth(ok(fijRes.data, fijRes.error, []) as GastoFijo[], anio, mes);
    for (const g of activeFijos) {
      if (!g.activo) continue;
      const cat = g.categoria || "Sin categoría";
      totals.set(cat, (totals.get(cat) ?? 0) + toArs(g.monto, g.moneda));
    }

    // Cuotas activas para el mes
    const mesIdx = anio * 12 + mes;
    for (const c of ok(cuoRes.data, cuoRes.error, []) as { id: number; monto_cuota: number; moneda: string; total_cuotas: number; mes_inicio: number; anio_inicio: number; activa: number; categoria: string }[]) {
      if (pausedIds.has(c.id)) continue;
      const inicio = c.anio_inicio * 12 + c.mes_inicio;
      const fin    = inicio + c.total_cuotas - 1;
      if (mesIdx < inicio || mesIdx > fin) continue;
      const cat = c.categoria || "Sin categoría";
      totals.set(cat, (totals.get(cat) ?? 0) + toArs(c.monto_cuota, c.moneda));
    }

    const FALLBACK_COLORS: Record<string, string> = {
      "Sin categoría": "#6b7280",
    };

    return Array.from(totals.entries())
      .map(([categoria, total]) => ({
        categoria,
        color: colorMap.get(categoria) ?? FALLBACK_COLORS[categoria] ?? "#6366f1",
        total,
      }))
      .filter((b) => b.total > 0)
      .sort((a, b) => b.total - a.total);
  },
};

// ─── Presupuesto (% del sueldo) ───────────────────────────────────────────────

export interface Presupuesto {
  pct_ahorro: number;
  pct_cuotas: number;
  pct_gastos: number;
}

const PRESUPUESTO_DEFAULT: Presupuesto = { pct_ahorro: 20, pct_cuotas: 30, pct_gastos: 50 };

export const presupuestoApi = {
  get: async (): Promise<Presupuesto> => {
    // Si la tabla todavía no existe (migración sin correr) o hay error, usamos
    // los valores por defecto en vez de romper el Dashboard.
    const { data, error } = await supabase
      .from("presupuesto").select("pct_ahorro, pct_cuotas, pct_gastos").maybeSingle();
    if (error) return PRESUPUESTO_DEFAULT;
    return data ?? PRESUPUESTO_DEFAULT;
  },

  upsert: async (body: Presupuesto): Promise<Presupuesto> => {
    const { data, error } = await supabase
      .from("presupuesto")
      .upsert({ ...body, user_id: await uid() }, { onConflict: "user_id" })
      .select("pct_ahorro, pct_cuotas, pct_gastos").single();
    return ok(data, error);
  },
};

// ─── Notificaciones (campanita) ───────────────────────────────────────────────

export interface Notificacion {
  id: number;
  titulo: string;
  detalle: string | null;
  ref_tabla: string | null;
  ref_id: number | null;
  leida: boolean;
  created_at: string;
}

export const notificacionesApi = {
  list: async (): Promise<Notificacion[]> => {
    const { data, error } = await supabase
      .from("notificaciones")
      .select("id, titulo, detalle, ref_tabla, ref_id, leida, created_at")
      .order("created_at", { ascending: false })
      .limit(30);
    if (error) return []; // tabla aún sin crear → no rompe la app
    return (data ?? []) as Notificacion[];
  },

  marcarLeida: async (id: number) => {
    await supabase.from("notificaciones").update({ leida: true }).eq("id", id);
  },

  marcarTodas: async () => {
    await supabase.from("notificaciones").update({ leida: true }).eq("leida", false);
  },

  // "No / no fui yo": deshace la carga (borra el registro + su comprobante) y la notificación.
  rechazar: async (n: Notificacion) => {
    if ((n.ref_tabla === "gastos_mensuales" || n.ref_tabla === "cuotas") && n.ref_id) {
      const { data } = await supabase
        .from(n.ref_tabla).select("comprobante_url").eq("id", n.ref_id).maybeSingle();
      if (data?.comprobante_url) {
        await supabase.storage.from("comprobantes").remove([data.comprobante_url]);
      }
      await supabase.from(n.ref_tabla).delete().eq("id", n.ref_id);
    }
    await supabase.from("notificaciones").delete().eq("id", n.id);
  },
};

// ─── Resúmenes importados (por tarjeta) ───────────────────────────────────────

export interface ResumenImportado {
  id: number;
  tarjeta: string | null;
  tarjeta_id: number | null;
  periodo_mes: number;
  periodo_anio: number;
  total_ars: number;
  total_usd: number;
  cant_items: number;
  pdf_path: string | null;
  created_at: string;
}
export type ResumenImportadoCreate = Omit<ResumenImportado, "id" | "created_at">;

export const resumenesApi = {
  list: async (): Promise<ResumenImportado[]> => {
    const { data, error } = await supabase
      .from("resumenes_importados")
      .select("id, tarjeta, tarjeta_id, periodo_mes, periodo_anio, total_ars, total_usd, cant_items, pdf_path, created_at")
      .order("periodo_anio", { ascending: false })
      .order("periodo_mes", { ascending: false });
    if (error) return []; // tabla aún sin crear → no rompe la app
    return (data ?? []) as ResumenImportado[];
  },

  create: async (body: ResumenImportadoCreate): Promise<number | null> => {
    const { data, error } = await supabase
      .from("resumenes_importados").insert({ ...body, user_id: await uid() }).select("id").single();
    if (error) throw new Error(error.message);
    return data?.id ?? null;
  },

  // Reasigna la tarjeta de un resumen ya guardado (si en la revisión la cambiás).
  setTarjeta: async (id: number, tarjeta_id: number | null, tarjeta: string | null) => {
    await supabase.from("resumenes_importados").update({ tarjeta_id, tarjeta }).eq("id", id);
  },

  delete: async (id: number, pdfPath: string | null) => {
    if (pdfPath) await supabase.storage.from("comprobantes").remove([pdfPath]);
    await supabase.from("resumenes_importados").delete().eq("id", id);
  },
};

// Ahorro depositado en metas, en ARS, agrupado por mes (clave "anio-mes").
// Los depósitos están en la moneda de su meta: los USD se pesifican con la cotización de ese mes.
async function ahorroPorMes(rateFor: (anio: number, mes: number) => number): Promise<Map<string, number>> {
  const { data, error } = await supabase
    .from("depositos_ahorro").select("monto, fecha, metas_ahorro(moneda)");
  const out = new Map<string, number>();
  if (error) return out;
  type Row = { monto: number; fecha: string; metas_ahorro: { moneda: string } | { moneda: string }[] | null };
  for (const d of (data ?? []) as unknown as Row[]) {
    // el mes de un depósito es su mes de cobro (no el calendario)
    const { anio: y, mes: m } = cicloDe(parseISO(d.fecha));
    const meta = Array.isArray(d.metas_ahorro) ? d.metas_ahorro[0] : d.metas_ahorro;
    const ars = meta?.moneda === "USD" ? d.monto * rateFor(y, m) : d.monto;
    out.set(`${y}-${m}`, (out.get(`${y}-${m}`) ?? 0) + ars);
  }
  return out;
}

/** Depósitos reales por meta, en la moneda de la meta, agrupados por mes de cobro ("anio-mes"). Los retiros son negativos. */
export async function depositosPorMeta(): Promise<Map<number, Map<string, number>>> {
  const { data, error } = await supabase.from("depositos_ahorro").select("meta_id, monto, fecha");
  const out = new Map<number, Map<string, number>>();
  if (error) return out;
  for (const d of (data ?? []) as { meta_id: number; monto: number; fecha: string }[]) {
    const { anio, mes } = cicloDe(parseISO(d.fecha));
    const m = out.get(d.meta_id) ?? new Map<string, number>();
    m.set(`${anio}-${mes}`, (m.get(`${anio}-${mes}`) ?? 0) + d.monto);
    out.set(d.meta_id, m);
  }
  return out;
}

// ─── Posiciones (cartera de cada meta) ────────────────────────────────────────

const POS_COLS = "id, meta_id, tipo, ticker, nombre, cantidad, precio_compra, moneda, tna";

export const posicionesApi = {
  list: async (): Promise<Posicion[]> => {
    const { data, error } = await supabase.from("posiciones").select(POS_COLS).order("id");
    // la tabla puede no existir todavía (falta correr supabase/portfolio.sql)
    if (error) return [];
    return (data ?? []) as Posicion[];
  },

  create: async (body: PosicionCreate): Promise<Posicion> => {
    const { data, error } = await supabase
      .from("posiciones").insert({ ...body, user_id: await uid() }).select(POS_COLS).single();
    return ok(data, error);
  },

  update: async (id: number, body: PosicionCreate): Promise<Posicion> => {
    const { data, error } = await supabase
      .from("posiciones").update(body).eq("id", id).select(POS_COLS).single();
    return ok(data, error);
  },

  delete: async (id: number) => {
    const { error } = await supabase.from("posiciones").delete().eq("id", id);
    if (error) throw new Error(error.message);
    return { deleted: true };
  },
};

// ─── Sobres (presupuestos mensuales por categoría) ────────────────────────────

export interface Sobre {
  id: number;
  nombre: string;
  categoria: string;      // categoría principal del sobre
  categorias?: string[] | null; // varias categorías agrupadas (si falta, solo `categoria`)
  topes_mes?: Record<string, number> | null; // tope distinto solo para algunos meses de cobro: {"2027-1": 50000}
  monto: number;          // tope por mes de cobro
  moneda: string;
  orden: number;
}
export type SobreCreate = Omit<Sobre, "id">;

export const sobresApi = {
  list: async (): Promise<Sobre[]> => {
    const { data, error } = await supabase
      .from("sobres").select("*").order("orden").order("id");
    if (error) return []; // tabla sin crear → sin sobres
    return (data ?? []) as Sobre[];
  },
  create: async (body: SobreCreate): Promise<Sobre> => {
    const { data, error } = await supabase
      .from("sobres").insert({ ...body, user_id: await uid() })
      .select("*").single();
    return ok(data, error);
  },
  update: async (id: number, body: Partial<SobreCreate>): Promise<Sobre> => {
    const { data, error } = await supabase
      .from("sobres").update(body).eq("id", id)
      .select("*").single();
    return ok(data, error);
  },
  delete: async (id: number) => {
    const { error } = await supabase.from("sobres").delete().eq("id", id);
    if (error) throw new Error(error.message);
    return { deleted: true };
  },
};

export interface SobreMov { id: number; anio: number; mes: number; tipo: "compensacion" | "cierre"; sobre_origen: number | null; sobre_destino: number | null; meta_id: number | null; monto: number; fecha: string; nota?: string | null }
export const sobresMovApi = {
  list: async (anio: number, mes: number): Promise<SobreMov[]> => {
    const { data, error } = await supabase.from("sobres_mov").select("*").eq("anio", anio).eq("mes", mes).order("id");
    return error ? [] : (data ?? []) as SobreMov[];
  },
  create: async (b: Omit<SobreMov, "id" | "fecha"> & { fecha?: string }): Promise<void> => {
    const { error } = await supabase.from("sobres_mov").insert({ ...b, user_id: await uid() });
    if (error) throw new Error(error.message.includes("sobres_mov") ? "Falta correr supabase/sobres_v2.sql" : error.message);
  },
  delete: async (id: number) => { await supabase.from("sobres_mov").delete().eq("id", id); },
};

/** Gastos por fecha de COMPRA entre dos días (+ los sin fecha de esos meses), para medir sobres sin importar cuándo se paga el resumen. */
export async function gastosPorCompra(desdeISO: string, hastaISO: string, anioDesde: number, anioHasta: number): Promise<GastoMensual[]> {
  const [a, b] = await Promise.all([
    supabase.from("gastos_mensuales").select(GASTO_COLS).gte("fecha", desdeISO).lte("fecha", hastaISO),
    supabase.from("gastos_mensuales").select(GASTO_COLS).is("fecha", null).gte("anio", anioDesde).lte("anio", anioHasta),
  ]);
  const todos = [...(a.error ? [] : (a.data ?? [])), ...(b.error ? [] : (b.data ?? []))] as GastoMensual[];
  return [...new Map(todos.map((g) => [g.id, g])).values()];
}

// ─── Cuentas (saldo real) ────────────────────────────────────────────────────

export interface Cuenta { id: number; nombre: string; tipo: "liquida" | "inversion"; saldo: number; moneda: string; actualizado: string; nota?: string | null; orden: number }
export type CuentaCreate = Omit<Cuenta, "id">;
export const cuentasApi = {
  list: async (): Promise<Cuenta[]> => {
    const { data, error } = await supabase.from("cuentas").select("*").order("orden").order("id");
    return error ? [] : (data ?? []).map((c) => ({ ...c, saldo: Number(c.saldo) })) as Cuenta[]; // sin crear → supabase/cuentas.sql
  },
  create: async (b: CuentaCreate): Promise<void> => {
    const { error } = await supabase.from("cuentas").insert({ ...b, user_id: await uid() });
    if (error) throw new Error(error.message.includes("cuentas") ? "Falta correr supabase/cuentas.sql" : error.message);
  },
  update: async (id: number, b: Partial<CuentaCreate>): Promise<void> => {
    const { error } = await supabase.from("cuentas").update(b).eq("id", id);
    if (error) throw new Error(error.message);
  },
  delete: async (id: number): Promise<void> => {
    const { error } = await supabase.from("cuentas").delete().eq("id", id);
    if (error) throw new Error(error.message);
  },
};

// ─── Fijos pagados ───────────────────────────────────────────────────────────

export interface FijoPago { grupo_id: number; anio: number; mes: number; pagado_el: string }
export const fijosPagosApi = {
  list: async (anio: number, mes: number): Promise<FijoPago[]> => {
    const { data, error } = await supabase.from("fijos_pagos").select("grupo_id, anio, mes, pagado_el").eq("anio", anio).eq("mes", mes);
    return error ? [] : (data ?? []) as FijoPago[]; // tabla sin crear (supabase/fijos_pagos.sql) → nada pagado
  },
  marcar: async (grupo_id: number, anio: number, mes: number): Promise<void> => {
    const { error } = await supabase.from("fijos_pagos").upsert({ user_id: await uid(), grupo_id, anio, mes, pagado_el: new Date().toISOString().slice(0, 10) }, { onConflict: "user_id,grupo_id,anio,mes" });
    if (error) throw new Error(error.message.includes("fijos_pagos") ? "Falta correr supabase/fijos_pagos.sql" : error.message);
  },
  desmarcar: async (grupo_id: number, anio: number, mes: number): Promise<void> => {
    const { error } = await supabase.from("fijos_pagos").delete().eq("grupo_id", grupo_id).eq("anio", anio).eq("mes", mes);
    if (error) throw new Error(error.message);
  },
};

// ─── Wishlist ────────────────────────────────────────────────────────────────

export interface WishItem {
  id: number; nombre: string; precio: number; moneda: string; prioridad: number;
  cuando: string | null;            // YYYY-MM-01
  pago: string; cuotas: number; estado: "pendiente" | "comprado"; nota?: string | null; url?: string | null;
}
export interface PendienteGasto { id: number; texto: string; monto: number | null; moneda: string; comercio: string | null; categoria: string | null; fecha: string | null; tarjeta_id: number | null; origen: string; estado: "pendiente" | "confirmado" | "descartado" }
export const pendientesApi = {
  list: async (): Promise<PendienteGasto[]> => {
    const { data, error } = await supabase.from("gastos_pendientes").select("*").eq("estado", "pendiente").order("id");
    if (error) return []; // la tabla puede no existir todavía (supabase/pendientes.sql)
    return (data ?? []) as PendienteGasto[];
  },
  marcar: async (id: number, estado: "confirmado" | "descartado"): Promise<void> => {
    const { error } = await supabase.from("gastos_pendientes").update({ estado }).eq("id", id);
    if (error) throw new Error(error.message);
  },
};
export type WishItemCreate = Omit<WishItem, "id">;
export const wishlistApi = {
  list: async (): Promise<WishItem[]> => {
    const { data, error } = await supabase.from("wishlist").select("*").order("prioridad").order("id");
    if (error) throw new Error(error.message.includes("wishlist") ? "Falta correr supabase/wishlist.sql" : error.message);
    return (data ?? []) as WishItem[];
  },
  create: async (b: WishItemCreate): Promise<void> => {
    const { error } = await supabase.from("wishlist").insert({ ...b, user_id: await uid() });
    if (error) throw new Error(error.message);
  },
  update: async (id: number, b: Partial<WishItemCreate>): Promise<void> => {
    const { error } = await supabase.from("wishlist").update(b).eq("id", id);
    if (error) throw new Error(error.message);
  },
  delete: async (id: number): Promise<void> => {
    const { error } = await supabase.from("wishlist").delete().eq("id", id);
    if (error) throw new Error(error.message);
  },
};

// ─── Plan a 6/12 meses ────────────────────────────────────────────────────────

export const planApi = {
  getConfig: async (): Promise<PlanConfig> => {
    const { data, error } = await supabase.from("plan_config").select("data").maybeSingle();
    if (error || !data) return { ...CONFIG_VACIA }; // tabla sin crear o sin fila → supuestos vacíos
    return { ...CONFIG_VACIA, ...(data.data as Partial<PlanConfig>) };
  },
  saveConfig: async (cfg: PlanConfig): Promise<void> => {
    const { error } = await supabase.from("plan_config").upsert({ user_id: await uid(), data: cfg }, { onConflict: "user_id" });
    if (error) throw new Error(error.message);
    _datosPlan = null; _dolarCache = null;
  },
  // Todo lo que necesita la proyección en una sola carga. Varias pantallas lo piden: se comparte unos segundos.
  datos: (): ReturnType<typeof cargarDatosPlan> => {
    const ahora = Date.now();
    if (_datosPlan && ahora - _datosPlan.ts < 10_000) return _datosPlan.p;
    const p = cargarDatosPlan();
    _datosPlan = { ts: ahora, p };
    p.catch(() => { if (_datosPlan?.p === p) _datosPlan = null; });
    return p;
  },
};

let _datosPlan: { ts: number; p: ReturnType<typeof cargarDatosPlan> } | null = null;

async function cargarDatosPlan() {
  {
    const [ing, fij, cuo, gas, sob, dolar, metas, reales, pagos, extras] = await Promise.all([
      supabase.from("ingresos").select("*"),
      supabase.from("gastos_fijos").select("*"),
      supabase.from("cuotas").select(CUOTA_COLS).eq("activa", 1),
      supabase.from("gastos_mensuales").select("mes, anio, monto, moneda, tarjeta_id"),
      sobresApi.list(),
      getDolarRate(),
      metasApi.list(),
      depositosPorMeta(),
      pagosResumenApi.all(),
      ingresosExtraApi.all(),
    ]);
    const pagosMes = new Map<string, number>();
    for (const p of pagos) {
      const k = `${p.anio}-${p.mes}`;
      pagosMes.set(k, (pagosMes.get(k) ?? 0) + p.total_ars + (p.usd_origen === "compra" ? p.usd * (p.tc_compra || dolar) : 0));
    }
    const extrasIng = new Map<string, number>();
    for (const e of extras) {
      const k = `${e.anio}-${e.mes}`;
      extrasIng.set(k, (extrasIng.get(k) ?? 0) + (e.moneda === "USD" ? e.monto * dolar : e.monto));
    }
    const gastosReales = new Map<string, number>();
    for (const g of (gas.data ?? []) as { mes: number; anio: number; monto: number; moneda: string; tarjeta_id?: number | null }[]) {
      const k = `${g.anio}-${g.mes}`;
      gastosReales.set(k, (gastosReales.get(k) ?? 0) + (g.moneda === "USD" ? g.monto * dolar : g.monto));
    }
    return {
      ingresos: ok(ing.data, ing.error, []) as Ingresos[],
      fijos: ok(fij.data, fij.error, []) as GastoFijo[],
      cuotas: ok(cuo.data, cuo.error, []) as Cuota[],
      gastosReales, dolar, metas, reales, pagosMes, extrasIng,
      variableBase: sob.reduce((s, x) => s + (x.moneda === "USD" ? x.monto * dolar : x.monto), 0),
      // meses con topes distintos: total de sobres de ese mes (usa el tope puntual si lo hay)
      variableMes: (() => {
        const claves = new Set(sob.flatMap((x) => Object.keys(x.topes_mes ?? {})));
        return new Map([...claves].map((k) => [k, sob.reduce((s, x) => { const v = x.topes_mes?.[k] ?? x.monto; return s + (x.moneda === "USD" ? v * dolar : v); }, 0)] as [string, number]));
      })(),
    };
  }
}
