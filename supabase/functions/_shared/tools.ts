// Herramientas que expone el MCP y que usa el bot de Telegram en modo lenguaje natural.
import { explicarImpacto, hoyAR, matchTarjeta, mesActual, nombreMes, parseYMD, type Mes, type Ops } from "./core.ts";

export interface Tool {
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
  /** true si modifica datos. */
  write?: boolean;
  run: (args: any) => Promise<unknown>;
}

const mesProps = {
  mes: { type: "integer", minimum: 1, maximum: 12, description: "Mes de cobro (1-12). Por defecto el actual." },
  anio: { type: "integer", description: "Año. Por defecto el actual." },
};
const mesDe = (a: { mes?: number; anio?: number }): Mes => {
  const cur = mesActual();
  if (!a.mes) return { mes: cur.mes, anio: a.anio ?? cur.anio };
  if (a.anio) return { mes: a.mes, anio: a.anio };
  // Sin año: el que deje el mes más cerca del actual (ej: estamos en diciembre y piden "enero" → año que viene).
  const d = a.mes - cur.mes;
  return { mes: a.mes, anio: cur.anio + (d > 6 ? -1 : d < -6 ? 1 : 0) };
};

export function makeTools(ops: Ops, origen: string): Tool[] {
  return [
    {
      name: "estado_hoy",
      description: "Fecha de hoy, mes de cobro actual (el 'mes' de la app: va del último día hábil del mes anterior al día previo al último hábil del actual; se nombra por el mes que financia el sueldo), tarjetas con cierre/vencimiento y categorías disponibles. Llamala primero si no sabés el contexto.",
      input_schema: { type: "object", properties: {} },
      run: async () => {
        const h = hoyAR(); const m = mesActual();
        return {
          hoy: `${h.y}-${String(h.m).padStart(2, "0")}-${String(h.d).padStart(2, "0")}`,
          mes_de_cobro_actual: `${nombreMes(m.mes)} ${m.anio}`,
          tarjetas: (await ops.tarjetas()).map((t) => ({ nombre: t.nombre, tipo: t.tipo, cierre_dia: t.dia_cierre ?? null, vencimiento_dia: t.dia_vencimiento ?? null })),
          categorias: (await ops.categorias()).map((c) => c.nombre),
        };
      },
    },
    {
      name: "resumen_mes",
      description: "Resumen de un mes de cobro con el mismo modelo que la app: ingresos COBRADOS (sueldo + otros + extras ya cobrados), lo que está 'a cobrar' (no suma), gastos fijos, gastos del mes, cuotas, resúmenes de tarjeta ya pagados por total, ahorro depositado en metas (retirar devuelve plata) y 'balance' = lo que te queda. Los consumos en USD con tarjeta se pagan con dólares propios y no restan pesos (usd_propios).",
      input_schema: { type: "object", properties: mesProps },
      run: async (a) => {
        const r = await ops.resumenMes(mesDe(a));
        return { mes: `${nombreMes(r.mes.mes)} ${r.mes.anio}`, ingresos_cobrados: r.ingresos, sueldo: r.sueldo, otros: r.otros, extras_cobrados: r.extras_cobrados, a_cobrar_no_incluido: r.a_cobrar, fijos: r.fijos, mensuales: r.mensuales, cuotas: r.cuotas, resumenes_pagados: r.resumenes, usd_propios: r.usd_propios, total_gastos: r.total, ahorro_en_metas: r.ahorro, te_queda: r.balance, cotizacion_usd: r.dolar };
      },
    },
    {
      name: "listar_movimientos",
      description: "Gastos cargados y cuotas que impactan en un mes de cobro (los de crédito aparecen en el mes en que se paga el resumen, no en el de la compra).",
      input_schema: { type: "object", properties: { ...mesProps, limite: { type: "integer", minimum: 1, maximum: 100 } } },
      run: async (a) => ops.movimientos(mesDe(a), a.limite ?? 30),
    },
    {
      name: "estado_sobres",
      description: "Sobres (topes por categoría o grupo de categorías) del mes de cobro. Se miden por fecha de COMPRA con cualquier medio (la parte en crédito sale del flujo recién al pagar el resumen). Devuelve gastado, tope (con compensaciones), lo que queda, estado verde/amarillo/rojo (<80%, 80-100%, >100%), ritmo y estimado al ritmo actual.",
      input_schema: { type: "object", properties: mesProps },
      run: async (a) => ops.sobres(mesDe(a)),
    },
    {
      name: "cuando_impacta",
      description: "Responde 'si compro X hoy/en tal fecha con tal tarjeta (en N cuotas), ¿en qué mes me impacta?'. No modifica nada. Devuelve cierre, vencimiento, mes de la 1ª cuota y de la última.",
      input_schema: {
        type: "object", required: ["tarjeta"],
        properties: {
          tarjeta: { type: "string", description: "Nombre de la tarjeta, o 'debito'/'efectivo'." },
          cuotas: { type: "integer", minimum: 1, maximum: 60 },
          monto: { type: "number" }, fecha: { type: "string", description: "YYYY-MM-DD, por defecto hoy" },
        },
      },
      run: async (a) => {
        const ts = await ops.tarjetas(); const t = matchTarjeta(a.tarjeta, ts);
        const imp = explicarImpacto(a.fecha ? parseYMD(a.fecha) : hoyAR(), t, a.cuotas ?? 1, a.monto ?? 0);
        return { ...imp, primer_mes: `${nombreMes(imp.mes.mes)} ${imp.mes.anio}`, ultimo_mes: imp.ultimaCuota ? `${nombreMes(imp.ultimaCuota.mes)} ${imp.ultimaCuota.anio}` : null };
      },
    },
    {
      name: "cargar_gasto",
      description: "Carga un gasto. Si es con tarjeta de crédito y cuotas > 1, crea una compra en cuotas. Calcula solo el mes de cobro en que impacta y lo devuelve. Devuelve un id para poder deshacerlo.",
      write: true,
      input_schema: {
        type: "object", required: ["monto"],
        properties: {
          monto: { type: "number", description: "Monto TOTAL de la compra (no por cuota)." },
          detalle: { type: "string", description: "Qué fue, ej: 'café', 'heladera'." },
          categoria: { type: "string", description: "Categoría existente; si no la sabés, omitila y se deduce del detalle." },
          moneda: { type: "string", enum: ["ARS", "USD"] },
          tarjeta: { type: "string", description: "Tarjeta usada (nombre aproximado), o 'efectivo'/'debito'. Omitir = débito." },
          cuotas: { type: "integer", minimum: 1, maximum: 60 },
          fecha: { type: "string", description: "YYYY-MM-DD, por defecto hoy" },
        },
      },
      run: async (a) => {
        const r = await ops.cargarGasto({ monto: a.monto, detalle: a.detalle, categoria: a.categoria, moneda: a.moneda, tarjeta: a.tarjeta, cuotas: a.cuotas, fecha: a.fecha }, origen);
        return { ok: true, tipo: r.tipo, id: r.id, nombre: r.nombre, categoria: r.categoria, impacta_en: `${nombreMes(r.impacto.mes.mes)} ${r.impacto.mes.anio}`, explicacion: r.impacto.texto, deshacer: { tipo: r.tipo === "cuotas" ? "cuotas" : "gasto", id: r.id } };
      },
    },
    {
      name: "cargar_ingreso",
      description: "Carga o actualiza el sueldo u otros ingresos de un mes de cobro.",
      write: true,
      input_schema: { type: "object", required: ["monto"], properties: { ...mesProps, monto: { type: "number" }, tipo: { type: "string", enum: ["sueldo", "otros"] } } },
      run: async (a) => {
        const m = mesDe(a);
        const r = await ops.cargarIngreso(a.tipo ?? "sueldo", a.monto, m, origen);
        return { ok: true, id: r.id, mes: `${nombreMes(m.mes)} ${m.anio}` };
      },
    },
    {
      name: "listar_metas",
      description: "Metas de ahorro con saldo actual, objetivo y moneda.",
      input_schema: { type: "object", properties: {} },
      run: async () => (await ops.metas()).map((m: any) => ({ nombre: m.nombre, acumulado: m.acumulado, objetivo: m.objetivo, moneda: m.moneda, avance_pct: m.objetivo > 0 ? Math.round((m.acumulado / m.objetivo) * 100) : null })),
    },
    {
      name: "depositar_en_meta",
      description: "Registra un depósito en una meta de ahorro (cuenta como ahorro del mes: baja «te queda»). Con monto NEGATIVO es un retiro (devuelve la plata al mes; el gasto se carga aparte).",
      write: true,
      input_schema: { type: "object", required: ["meta", "monto"], properties: { meta: { type: "string", description: "Nombre aproximado de la meta" }, monto: { type: "number", description: "En la moneda de la meta; negativo = retiro" }, fecha: { type: "string", description: "YYYY-MM-DD, por defecto hoy" } } },
      run: async (a) => ({ ok: true, ...(await ops.depositarMeta(a.meta, a.monto, a.fecha)) }),
    },
    {
      name: "listar_ingresos_extra",
      description: "Ingresos extra (aguinaldo, bonos, plata que te deben) de un mes de cobro: solo los cobrados suman a «te queda»; el resto está «a cobrar».",
      input_schema: { type: "object", properties: mesProps },
      run: async (a) => (await ops.ingresosExtra(mesDe(a))).map((e: any) => ({ id: e.id, nombre: e.nombre, monto: e.monto, moneda: e.moneda, esperado: e.fecha_esperada, cobrado: e.cobrado })),
    },
    {
      name: "cargar_ingreso_extra",
      description: "Carga un ingreso extra (aguinaldo, bono, o plata que te deben). Si todavía no lo cobraste dejá cobrado=false: queda 'a cobrar' y no suma.",
      write: true,
      input_schema: { type: "object", required: ["nombre", "monto"], properties: { ...mesProps, nombre: { type: "string" }, monto: { type: "number" }, moneda: { type: "string", enum: ["ARS", "USD"] }, fecha_esperada: { type: "string" }, cobrado: { type: "boolean" } } },
      run: async (a) => { const m = mesDe(a); const r = await ops.crearIngresoExtra({ nombre: a.nombre, monto: a.monto, moneda: a.moneda, mes: m.mes, anio: m.anio, fecha_esperada: a.fecha_esperada, cobrado: a.cobrado }); return { ok: true, id: r.id, mes: `${nombreMes(m.mes)} ${m.anio}` }; },
    },
    {
      name: "cobrar_ingreso_extra",
      description: "Marca un ingreso extra como cobrado y, opcionalmente, reparte el monto a metas (cada depósito cuenta como ahorro, así el ingreso no infla «te queda»).",
      write: true,
      input_schema: { type: "object", required: ["id"], properties: { id: { type: "integer" }, fecha: { type: "string" }, reparto: { type: "array", items: { type: "object", required: ["meta", "monto"], properties: { meta: { type: "string" }, monto: { type: "number" } } } } } },
      run: async (a) => { await ops.cobrarIngresoExtra(a.id, a.fecha, a.reparto ?? []); return { ok: true }; },
    },
    {
      name: "registrar_pago_resumen",
      description: "Registra el pago de un resumen de tarjeta POR TOTAL en el mes de cobro en que se pagó. total_ars = pesos pagados (sin la percepción 30% de USD si los dólares se pagan con USD propios). usd = consumos USD del resumen; usd_origen 'saldo' = pagados con dólares propios (no restan pesos) o 'compra' = comprados con pesos al tc_compra.",
      write: true,
      input_schema: { type: "object", required: ["tarjeta", "total_ars"], properties: { ...mesProps, tarjeta: { type: "string" }, total_ars: { type: "number" }, usd: { type: "number" }, usd_origen: { type: "string", enum: ["saldo", "compra"] }, tc_compra: { type: "number" }, fecha_pago: { type: "string" } } },
      run: async (a) => { const m = mesDe(a); const r = await ops.registrarPagoResumen({ tarjeta: a.tarjeta, mes: m.mes, anio: m.anio, total_ars: a.total_ars, usd: a.usd, usd_origen: a.usd_origen, tc_compra: a.tc_compra, fecha_pago: a.fecha_pago }); return { ok: true, id: r.id, mes: `${nombreMes(m.mes)} ${m.anio}` }; },
    },
    {
      name: "marcar_fijo_pagado",
      description: "Marca un gasto fijo (psicología, gimnasio, inglés…) como pagado en un mes de cobro, o lo desmarca con pagado=false. No aplica a fijos que se pagan con tarjeta (van con el resumen).",
      write: true,
      input_schema: { type: "object", required: ["fijo"], properties: { ...mesProps, fijo: { type: "string", description: "Nombre aproximado del fijo" }, pagado: { type: "boolean" } } },
      run: async (a) => ({ ok: true, ...(await ops.marcarFijoPagado(a.fijo, mesDe(a), a.pagado !== false)) }),
    },
    {
      name: "proximos_pagos",
      description: "Calendario de los próximos N días (30 por defecto): fijos con su día de cobro, vencimientos de resúmenes (monto estimado, pagado/pendiente), cobro del sueldo, plata a cobrar y fines de prueba gratis.",
      input_schema: { type: "object", properties: { dias: { type: "integer", minimum: 1, maximum: 90 } } },
      run: async (a) => ops.proximosPagos(a.dias ?? 30),
    },
    {
      name: "deshacer",
      description: "Borra un gasto o una compra en cuotas recién cargada, usando el id que devolvió cargar_gasto.",
      write: true,
      input_schema: { type: "object", required: ["tipo", "id"], properties: { tipo: { type: "string", enum: ["gasto", "cuotas"] }, id: { type: "integer" } } },
      run: async (a) => { await ops.borrar(a.tipo, a.id); return { ok: true }; },
    },
  ];
}
