import { categoriasApi, cuotasApi, fijosApi, gastosApi, ingresosApi, ingresosExtraApi, metasApi, pagosResumenApi, sobresApi, tarjetasApi,
  type Cuota, type CuotaCreate, type GastoFijo, type GastoMensualCreate, type MetaAhorro, type Sobre, type Tarjeta } from "../api_client";
import { cicloDe, mesDeImpacto, parseISO } from "./ciclo";
import { getActiveFijosForMonth } from "./finance";
import { supabase } from "./supabase";

/** Formato de la carga masiva (v1). Todo es opcional; las referencias a tarjetas son los últimos 4 dígitos (o parte del nombre). */
export interface CargaJSON {
  tarjetas?: { ref: string; nombre?: string; tipo?: string; ultimos_4?: string; dia_cierre?: number; dia_vencimiento?: number }[];
  categorias?: string[];
  metas?: { nombre: string; objetivo?: number; acumulado?: number; moneda?: string; tasa_rendimiento?: number; fecha_limite?: string | null; prioridad?: number }[];
  ingresos?: { anio: number; mes: number; sueldo: number; otros?: number }[];
  extras?: { anio: number; mes: number; nombre: string; monto: number; moneda?: string; fecha_esperada?: string; cobrado?: boolean; fecha_cobro?: string }[];
  gastos?: { fecha: string; nombre: string; monto: number; categoria: string; moneda?: string; tarjeta?: string | null; medio?: string; nota?: string; impacto?: { anio: number; mes: number } }[];
  cuotas?: { nombre: string; monto_cuota: number; cuota_actual: number; total_cuotas: number; mes_inicio: number; anio_inicio: number; tarjeta?: string | null; categoria?: string; moneda?: string }[];
  fijos?: { nombre: string; monto: number; moneda?: string; categoria?: string; tarjeta?: string | null; desde: { anio: number; mes: number }; hasta?: { anio: number; mes: number }; dia_pago?: number; fin_prueba?: string; nota?: string }[];
  depositos?: { meta: string; monto: number; fecha: string }[];
  sobres?: { nombre: string; monto: number; moneda?: string; categorias: string[] }[];
  /** Resúmenes de tarjeta ya pagados (por total). usd_origen "compra" = dólares comprados con pesos al tc indicado. */
  pagos?: { tarjeta: string; anio: number; mes: number; fecha_pago?: string; total_ars: number; usd?: number; usd_origen?: "saldo" | "compra"; tc_compra?: number }[];
  /** Cuotas activas que no estén en `cuotas` se dan de baja. */
  reemplazarCuotas?: boolean;
  /** Fijos: se deja sin fijos `sinFijosEn` (mes ya vivido, cubierto por los movimientos reales) y los no listados se dan de baja desde `bajaDesde`. */
  reemplazarFijos?: { sinFijosEn: { anio: number; mes: number }; bajaDesde: { anio: number; mes: number } };
}

export interface Op { grupo: string; desc: string; run: (ctx: Ctx) => Promise<void> }
export interface Plan { ops: Op[]; omitidos: string[]; avisos: string[] }
interface Ctx { tarjetas: Tarjeta[]; metas: MetaAhorro[] }

const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
const mismo = (a: string, b: string) => { const x = norm(a), y = norm(b); return x === y || (x.length > 3 && y.length > 3 && (x.includes(y) || y.includes(x))); };
const tarj = (ts: Tarjeta[], ref?: string | null) => (!ref ? null : ts.find((t) => t.ultimos_4 === ref) ?? ts.find((t) => mismo(t.nombre, ref)) ?? null);
const r2 = (n: number) => Math.round(n * 100) / 100;

export async function planificar(j: CargaJSON): Promise<Plan> {
  const [tarjetas, metas, sobres, cuotas, gastosEx, fijosEx, extrasEx, depEx, cats] = await Promise.all([
    tarjetasApi.list(), metasApi.list(), sobresApi.list(), cuotasApi.list(),
    supabase.from("gastos_mensuales").select("fecha, nombre, monto, anio, mes").then((r) => (r.data ?? []) as { fecha: string | null; nombre: string; monto: number }[]),
    supabase.from("gastos_fijos").select("*").then((r) => (r.data ?? []) as GastoFijo[]),
    ingresosExtraApi.all(),
    supabase.from("depositos_ahorro").select("meta_id, monto, fecha").then((r) => (r.data ?? []) as { meta_id: number; monto: number; fecha: string }[]),
    categoriasApi.list(),
  ]);
  const ops: Op[] = []; const omitidos: string[] = []; const avisos: string[] = [];
  const metaDe = (n: string) => metas.find((m) => mismo(m.nombre, n));

  // categorías faltantes
  const usadas = new Set<string>([...(j.categorias ?? []), ...(j.gastos ?? []).map((g) => g.categoria), ...(j.cuotas ?? []).map((c) => c.categoria ?? ""), ...(j.fijos ?? []).map((f) => f.categoria ?? "")].filter(Boolean));
  for (const c of usadas) if (!cats.some((x) => norm(x.nombre) === norm(c))) ops.push({ grupo: "Categorías", desc: `Crear categoría «${c}»`, run: async () => { await categoriasApi.create({ nombre: c, color: "#64748b" }); } });

  for (const t of j.tarjetas ?? []) {
    const ex = tarj(tarjetas, t.ref);
    if (ex) {
      if (t.dia_cierre === undefined && t.dia_vencimiento === undefined) continue;
      if (ex.dia_cierre === t.dia_cierre && ex.dia_vencimiento === t.dia_vencimiento) { omitidos.push(`Tarjeta ${ex.nombre}: ya tiene cierre/vencimiento`); continue; }
      ops.push({ grupo: "Tarjetas", desc: `${ex.nombre}: cierre ${t.dia_cierre ?? "—"} · vencimiento ${t.dia_vencimiento ?? "—"}`, run: async () => {
        const { id, ...resto } = ex; await tarjetasApi.update(id, { ...resto, dia_cierre: t.dia_cierre ?? ex.dia_cierre, dia_vencimiento: t.dia_vencimiento ?? ex.dia_vencimiento }); } });
    } else if (t.nombre) {
      ops.push({ grupo: "Tarjetas", desc: `Crear tarjeta ${t.nombre}`, run: async () => { await tarjetasApi.create({ nombre: t.nombre!, tipo: t.tipo ?? "Crédito", ultimos_4: t.ultimos_4 ?? t.ref, activa: 1, dia_cierre: t.dia_cierre ?? null, dia_vencimiento: t.dia_vencimiento ?? null }); } });
    } else avisos.push(`No encontré la tarjeta «${t.ref}» y no se indicó nombre para crearla.`);
  }

  for (const m of j.metas ?? []) {
    const ex = metaDe(m.nombre);
    if (ex) ops.push({ grupo: "Metas", desc: `Actualizar ${ex.nombre}${m.acumulado !== undefined ? ` · saldo ${m.acumulado}` : ""}${m.objetivo !== undefined ? ` · objetivo ${m.objetivo}` : ""}`, run: async () => {
      const body: Record<string, unknown> = {}; for (const k of ["objetivo", "acumulado", "moneda", "tasa_rendimiento", "fecha_limite", "prioridad"] as const) if (m[k] !== undefined) body[k] = m[k];
      const { error } = await supabase.from("metas_ahorro").update(body).eq("id", ex.id); if (error) throw new Error(error.message); } });
    else ops.push({ grupo: "Metas", desc: `Crear meta ${m.nombre}`, run: async () => { await metasApi.create({ nombre: m.nombre, objetivo: m.objetivo ?? 0, acumulado: m.acumulado ?? 0, fecha_limite: m.fecha_limite ?? null, prioridad: m.prioridad ?? 5, activa: 1, tasa_rendimiento: m.tasa_rendimiento ?? 0, tipo: "meta", aporte_mensual: 0, moneda: m.moneda ?? "ARS" }); } });
  }

  for (const i of j.ingresos ?? []) ops.push({ grupo: "Ingresos", desc: `${i.mes}/${i.anio}: sueldo ${i.sueldo}${i.otros ? ` + otros ${i.otros}` : ""} (reemplaza lo cargado)`, run: async () => { await ingresosApi.upsert(i.anio, i.mes, { sueldo: i.sueldo, otros: i.otros ?? 0 }); } });

  for (const e of j.extras ?? []) {
    if (extrasEx.some((x) => x.anio === e.anio && x.mes === e.mes && norm(x.nombre) === norm(e.nombre))) { omitidos.push(`Ingreso extra «${e.nombre}» ${e.mes}/${e.anio}: ya existe`); continue; }
    ops.push({ grupo: "Ingresos extra / a cobrar", desc: `${e.nombre} ${e.monto} (${e.cobrado ? "cobrado" : "a cobrar"})`, run: async () => { await ingresosExtraApi.create({ mes: e.mes, anio: e.anio, nombre: e.nombre, monto: e.monto, moneda: e.moneda ?? "ARS", fecha_esperada: e.fecha_esperada ?? null, cobrado: !!e.cobrado, fecha_cobro: e.fecha_cobro ?? null, reparto: null }); } });
  }

  // gastos: dedupe por fecha+nombre+monto
  const nuevos = (j.gastos ?? []).filter((g) => {
    const dup = gastosEx.some((x) => x.fecha === g.fecha && norm(x.nombre) === norm(g.nombre) && Math.abs(x.monto - g.monto) < 0.5);
    if (dup) omitidos.push(`Gasto ${g.fecha} ${g.nombre} ${g.monto}: ya estaba`);
    return !dup;
  });
  if (nuevos.length) ops.push({ grupo: "Gastos", desc: `${nuevos.length} gastos (${nuevos.reduce((s, g) => s + (g.moneda === "USD" ? 0 : g.monto), 0).toLocaleString("es-AR")} ARS)`, run: async (ctx) => {
    const rows: GastoMensualCreate[] = nuevos.map((g) => {
      const t = tarj(ctx.tarjetas, g.tarjeta);
      const imp = g.impacto ?? (t ? mesDeImpacto(parseISO(g.fecha), t) : cicloDe(parseISO(g.fecha)));
      return { mes: imp.mes, anio: imp.anio, nombre: g.nombre, monto: g.monto, categoria: g.categoria, moneda: g.moneda ?? "ARS", nota: g.nota ?? null, fecha: g.fecha, tarjeta_id: t?.id ?? null, medio: g.medio ?? null, verificado: false };
    });
    await gastosApi.createMany(rows); } });
  for (const g of nuevos) if (g.tarjeta && !tarj(tarjetas, g.tarjeta) && !(j.tarjetas ?? []).some((t) => t.ref === g.tarjeta && t.nombre)) avisos.push(`Gasto «${g.nombre}»: no encuentro la tarjeta «${g.tarjeta}» (se cargará como débito).`);

  const pagosEx = await pagosResumenApi.all();
  for (const p of j.pagos ?? []) {
    const t = tarj(tarjetas, p.tarjeta);
    if (t && pagosEx.some((x) => x.tarjeta_id === t.id && x.anio === p.anio && x.mes === p.mes)) { omitidos.push(`Resumen pagado ${t.nombre} ${p.mes}/${p.anio}: ya estaba`); continue; }
    ops.push({ grupo: "Resúmenes pagados", desc: `${t?.nombre ?? p.tarjeta} ${p.mes}/${p.anio}: ${p.total_ars.toLocaleString("es-AR")} ARS${p.usd ? ` + US$${p.usd} (${p.usd_origen ?? "saldo"}${p.tc_compra ? ` a ${p.tc_compra}` : ""})` : ""}`, run: async (ctx) => {
      const tt = tarj(ctx.tarjetas, p.tarjeta);
      await pagosResumenApi.create({ tarjeta_id: tt?.id ?? null, mes: p.mes, anio: p.anio, fecha_pago: p.fecha_pago ?? null, total_ars: p.total_ars, usd: p.usd ?? 0, usd_origen: p.usd_origen ?? "saldo", tc_compra: p.tc_compra ?? null, nota: "carga masiva" }); } });
  }

  const cuotasUsadas = new Set<number>();
  for (const c of j.cuotas ?? []) {
    const t = tarj(tarjetas, c.tarjeta); const ex = cuotas.find((x) => !cuotasUsadas.has(x.id) && mismo(x.nombre, c.nombre) && (x.tarjeta_id ?? null) === (t?.id ?? null)); if (ex) cuotasUsadas.add(ex.id);
    const body = { nombre: c.nombre, monto_cuota: c.monto_cuota, cuota_actual: c.cuota_actual, total_cuotas: c.total_cuotas, mes_inicio: c.mes_inicio, anio_inicio: c.anio_inicio, activa: 1, moneda: c.moneda ?? "ARS", tarjeta_id: t?.id ?? null, categoria: c.categoria ?? "Sin categoría", nota: null, comprobante_url: null } as CuotaCreate;
    const lbl = `${c.nombre} ${c.cuota_actual}/${c.total_cuotas} en ${c.mes_inicio}/${c.anio_inicio} · ${c.monto_cuota}`;
    if (ex) ops.push({ grupo: "Cuotas", desc: `Reanclar ${lbl}`, run: async () => { const { id: _i, ...resto } = ex as Cuota; await cuotasApi.update(ex.id, { ...resto, ...body }); } });
    else ops.push({ grupo: "Cuotas", desc: `Crear ${lbl}`, run: async (ctx) => { const tt = tarj(ctx.tarjetas, c.tarjeta); await cuotasApi.create({ ...body, tarjeta_id: tt?.id ?? null }); } });
  }

  if (j.reemplazarCuotas) for (const x of cuotas.filter((q) => q.activa && !cuotasUsadas.has(q.id)))
    ops.push({ grupo: "Cuotas: dar de baja", desc: `${x.nombre} (${x.cuota_actual}/${x.total_cuotas}) no figura en tu documento`, run: async () => { const { id: _i, ...resto } = x; await cuotasApi.update(x.id, { ...resto, activa: 0 } as CuotaCreate); } });

  if (j.reemplazarFijos) {
    const { sinFijosEn, bajaDesde } = j.reemplazarFijos;
    for (const a of getActiveFijosForMonth(fijosEx, sinFijosEn.anio, sinFijosEn.mes))
      ops.push({ grupo: "Fijos: mes vivido", desc: `${a.nombre}: no se cobra en ${sinFijosEn.mes}/${sinFijosEn.anio} (ya está en los movimientos reales)`, run: async () => { await fijosApi.aplicar(a, sinFijosEn, "mes", { activo: 0 }); } });
    for (const a of getActiveFijosForMonth(fijosEx, bajaDesde.anio, bajaDesde.mes).filter((a) => !(j.fijos ?? []).some((f) => mismo(f.nombre, a.nombre))))
      ops.push({ grupo: "Fijos: dar de baja", desc: `${a.nombre} no figura en tu documento (baja desde ${bajaDesde.mes}/${bajaDesde.anio})`, run: async () => { await fijosApi.quitar(a, bajaDesde, "adelante"); } });
  }

  for (const f of j.fijos ?? []) {
    const versiones = fijosEx.filter((x) => mismo(x.nombre, f.nombre)); const vig = versiones.sort((a, b) => b.anio * 12 + b.mes - (a.anio * 12 + a.mes))[0];
    const lbl = `${f.nombre} ${f.monto} ${f.moneda ?? "ARS"} desde ${f.desde.mes}/${f.desde.anio}${f.hasta ? ` hasta ${f.hasta.mes}/${f.hasta.anio}` : ""}`;
    ops.push({ grupo: "Gastos fijos", desc: vig ? `Actualizar ${lbl}` : `Crear ${lbl}`, run: async (ctx) => {
      const t = tarj(ctx.tarjetas, f.tarjeta);
      const extra = { ...(f.dia_pago ? { dia_pago: f.dia_pago } : {}), ...(f.fin_prueba ? { fin_prueba: f.fin_prueba } : {}) };
      let item: GastoFijo;
      if (vig) { await fijosApi.aplicar(vig, f.desde, "adelante", { monto: f.monto, moneda: f.moneda ?? "ARS", activo: 1, tarjeta_id: t?.id ?? null, ...(f.categoria ? { categoria: f.categoria } : {}), ...extra }); item = { ...vig, mes: f.desde.mes, anio: f.desde.anio }; }
      else item = await fijosApi.create({ nombre: f.nombre, monto: f.monto, activo: 1, moneda: f.moneda ?? "ARS", mes: f.desde.mes, anio: f.desde.anio, categoria: f.categoria ?? "Sin categoría", nota: f.nota ?? null, tarjeta_id: t?.id ?? null, ...extra });
      if (f.hasta) { const s = f.hasta.mes === 12 ? { anio: f.hasta.anio + 1, mes: 1 } : { anio: f.hasta.anio, mes: f.hasta.mes + 1 }; await fijosApi.quitar(item, s, "adelante"); } } });
  }

  for (const d of j.depositos ?? []) {
    const m = metaDe(d.meta); const seCrea = (j.metas ?? []).some((x) => mismo(x.nombre, d.meta));
    if (!m && !seCrea) { avisos.push(`Depósito: no encuentro la meta «${d.meta}».`); continue; }
    if (m && depEx.some((x) => x.meta_id === m.id && x.fecha === d.fecha && Math.abs(x.monto - d.monto) < 0.5)) { omitidos.push(`Depósito ${d.fecha} ${m.nombre} ${d.monto}: ya estaba`); continue; }
    ops.push({ grupo: "Depósitos a metas", desc: `${d.fecha} → ${m?.nombre ?? d.meta}: ${d.monto.toLocaleString("es-AR")} (solo registro; el saldo de la meta se fija en «Metas»)`, run: async (ctx) => {
      const mm = ctx.metas.find((x) => mismo(x.nombre, d.meta)); if (!mm) throw new Error(`meta «${d.meta}» no encontrada`);
      const { error } = await supabase.from("depositos_ahorro").insert({ meta_id: mm.id, monto: r2(d.monto), fecha: d.fecha, user_id: (await supabase.auth.getUser()).data.user!.id }); if (error) throw new Error(error.message); } });
  }

  for (const s of j.sobres ?? []) {
    const ex = sobres.find((x: Sobre) => mismo(x.nombre, s.nombre));
    ops.push({ grupo: "Sobres", desc: `${ex ? "Actualizar" : "Crear"} ${s.nombre} · tope ${s.monto} · ${s.categorias.join(", ")}`, run: async () => {
      const body = { nombre: s.nombre, monto: s.monto, moneda: s.moneda ?? "ARS", categorias: s.categorias, categoria: s.categorias[0], orden: ex?.orden ?? sobres.length + 1 };
      if (ex) await sobresApi.update(ex.id, body); else await sobresApi.create(body); } });
  }
  return { ops, omitidos, avisos };
}

export async function ejecutar(plan: Plan, progreso: (i: number, total: number, op: Op) => void): Promise<{ ok: number; errores: string[] }> {
  const ctx: Ctx = { tarjetas: await tarjetasApi.list(), metas: await metasApi.list() };
  const errores: string[] = []; let ok = 0;
  for (let i = 0; i < plan.ops.length; i++) {
    const op = plan.ops[i]; progreso(i, plan.ops.length, op);
    try { await op.run(ctx); ok++; if (op.grupo === "Tarjetas" || op.grupo === "Metas") { ctx.tarjetas = await tarjetasApi.list(); ctx.metas = await metasApi.list(); } }
    catch (e) { errores.push(`${op.grupo} · ${op.desc}: ${e instanceof Error ? e.message : "error"}`); }
  }
  return { ok, errores };
}
