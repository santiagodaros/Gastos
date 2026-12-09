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
      description: "Resumen de un mes de cobro: ingresos, gastos fijos, gastos mensuales (variables), cuotas de tarjeta, total y balance, en ARS.",
      input_schema: { type: "object", properties: mesProps },
      run: async (a) => {
        const r = await ops.resumenMes(mesDe(a));
        return { mes: `${nombreMes(r.mes.mes)} ${r.mes.anio}`, ingresos: r.ingresos, fijos: r.fijos, mensuales: r.mensuales, cuotas: r.cuotas, total_gastos: r.total, balance: r.balance, cotizacion_usd: r.dolar };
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
      description: "Sobres (presupuestos por categoría) del mes: presupuesto, gastado y lo que queda.",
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
      name: "deshacer",
      description: "Borra un gasto o una compra en cuotas recién cargada, usando el id que devolvió cargar_gasto.",
      write: true,
      input_schema: { type: "object", required: ["tipo", "id"], properties: { tipo: { type: "string", enum: ["gasto", "cuotas"] }, id: { type: "integer" } } },
      run: async (a) => { await ops.borrar(a.tipo, a.id); return { ok: true }; },
    },
  ];
}
