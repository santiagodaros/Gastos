import { useEffect, useMemo, useState } from "react";
import { fijosApi, fijosPagosApi, gastosApi, gastosPorCompra, ingresosExtraApi, pagosResumenApi, planApi, tarjetasApi, type GastoMensual, type IngresoExtra, type PagoResumen, type Tarjeta } from "../../api_client";
import { cicloDe, iso, nombreMes, proximoCobro, rangoCiclo, sumarMes } from "../../lib/ciclo";
import { cuotaEnMes, getActiveFijosForMonth } from "../../lib/finance";
import { CONFIG_VACIA, type PlanConfig } from "../../lib/plan";
import { detectarRecurrentes, enVentana, proximaConDia, semanaDelMes, type Evento, type Recurrente, type GastoH } from "../../lib/prevision";
import { addDays } from "../../lib/fechas";
import { ars, usdC } from "../../components/gx/format";
import { useToast } from "../../components/Toast";

type Datos = Awaited<ReturnType<typeof planApi.datos>>;
const dm = (d: Date) => `${d.getDate()}/${d.getMonth() + 1}`;

export default function Prevision() {
  const toast = useToast();
  const hoy = useMemo(() => new Date(), []);
  const c0 = useMemo(() => cicloDe(hoy), [hoy]); const c1 = useMemo(() => sumarMes(c0, 1), [c0]);
  const [d, setD] = useState<Datos | null>(null);
  const [cfg, setCfg] = useState<PlanConfig>(CONFIG_VACIA);
  const [tarjetas, setTarjetas] = useState<Tarjeta[]>([]);
  const [gastos, setGastos] = useState<Record<string, GastoMensual[]>>({});
  const [pagos, setPagos] = useState<PagoResumen[]>([]);
  const [fijosPag, setFijosPag] = useState<{ grupo_id: number; anio: number; mes: number }[]>([]);
  const [extras, setExtras] = useState<IngresoExtra[]>([]);
  const [hist, setHist] = useState<GastoH[]>([]);
  const [oculto, setOculto] = useState<Set<string>>(new Set());

  useEffect(() => {
    const ini = rangoCiclo(sumarMes(c0, -4)).desde; const fin = rangoCiclo(c0).hasta;
    Promise.all([planApi.datos(), planApi.getConfig(), tarjetasApi.list(), gastosApi.list(c0.anio, c0.mes), gastosApi.list(c1.anio, c1.mes),
      pagosResumenApi.list(c0.anio, c0.mes), pagosResumenApi.list(c1.anio, c1.mes), fijosPagosApi.list(c0.anio, c0.mes), fijosPagosApi.list(c1.anio, c1.mes), ingresosExtraApi.all(), gastosPorCompra(iso(ini), iso(fin), ini.getFullYear() - 1, fin.getFullYear() + 1)])
      .then(([dd, c, t, g0, g1, p0, p1, fp0, fp1, ex, h]) => { setFijosPag([...fp0, ...fp1]); setD(dd); setCfg(c); setTarjetas(t); setGastos({ [`${c0.anio}-${c0.mes}`]: g0, [`${c1.anio}-${c1.mes}`]: g1 }); setPagos([...p0, ...p1]); setExtras(ex); setHist(h); })
      .catch(() => {});
  }, [c0, c1]);

  const eventos = useMemo<Evento[]>(() => {
    if (!d) return [];
    const ev: Evento[] = [];
    const dolar = d.dolar;
    for (const c of [c0, c1]) {
      const fijos = getActiveFijosForMonth(d.fijos, c.anio, c.mes);
      // fijos con día de cobro (los que van con tarjeta entran por el resumen)
      for (const f of fijos) {
        if (f.tarjeta_id) continue;
        if (f.dia_pago) {
          const fecha = proximaConDia(f.dia_pago, hoy);
          const cf = cicloDe(fecha); // el monto es el de la versión vigente en el mes de cobro en que cae esa fecha
          if (cf.anio === c.anio && cf.mes === c.mes && enVentana(fecha, hoy) && !ev.some((e) => e.tipo === "fijo" && e.titulo === f.nombre)) ev.push({ fecha, tipo: "fijo", titulo: f.nombre, monto: f.monto, moneda: f.moneda === "USD" ? "USD" : "ARS", estado: fijosPag.some((p) => p.grupo_id === f.grupo_id && p.anio === c.anio && p.mes === c.mes) ? "pagado" : "pendiente", nota: `semana ${semanaDelMes(fecha)}` });
        }
      }
      for (const f of fijos) if (f.fin_prueba) { const fp = new Date(f.fin_prueba + "T00:00:00"); if (enVentana(fp, hoy) && !ev.some((e) => e.tipo === "prueba" && e.titulo.endsWith(f.nombre))) ev.push({ fecha: fp, tipo: "prueba", titulo: `Termina la prueba gratis: ${f.nombre}`, monto: f.monto, moneda: f.moneda === "USD" ? "USD" : "ARS", estado: "aviso", nota: "después se cobra; cancelá antes si no la querés" }); }
    }
    // vencimientos de resúmenes
    for (const t of tarjetas.filter((x) => x.activa && x.dia_vencimiento && !/d[eé]bito/i.test(x.tipo))) {
      const venc = proximaConDia(t.dia_vencimiento!, hoy); if (!enVentana(venc, hoy)) continue;
      const c = cicloDe(venc); const k = `${c.anio}-${c.mes}`;
      const pagado = pagos.some((p) => p.tarjeta_id === t.id && p.anio === c.anio && p.mes === c.mes);
      const delMes = (gastos[k] ?? []).filter((g) => g.tarjeta_id === t.id && !(g.moneda === "USD")).reduce((s, g) => s + g.monto, 0);
      const cu = d.cuotas.filter((x) => x.tarjeta_id === t.id && x.moneda !== "USD").reduce((s, x) => s + cuotaEnMes(x, c.anio, c.mes), 0);
      const fj = getActiveFijosForMonth(d.fijos, c.anio, c.mes).filter((f) => f.tarjeta_id === t.id && f.moneda !== "USD").reduce((s, f) => s + f.monto, 0);
      ev.push({ fecha: venc, tipo: "resumen", titulo: `Vence resumen ${t.nombre}`, monto: delMes + cu + fj, estado: pagado ? "pagado" : "pendiente", nota: "estimado: gastos + cuotas + fijos con la tarjeta" });
    }
    // cobros
    const cobro = proximoCobro(hoy);
    if (enVentana(cobro, hoy)) {
      const cc = cicloDe(cobro); const row = d.ingresos.find((r) => r.anio === cc.anio && r.mes === cc.mes) ?? [...d.ingresos].sort((a, b) => b.anio * 12 + b.mes - (a.anio * 12 + a.mes))[0];
      if (row) ev.push({ fecha: cobro, tipo: "cobro", titulo: "Cobro del sueldo", monto: row.sueldo + row.otros, estado: "pendiente", nota: row.anio === cc.anio && row.mes === cc.mes ? undefined : "estimado con tu último sueldo" });
    }
    for (const e of extras) {
      if (!e.fecha_esperada) continue; const f = new Date(e.fecha_esperada + "T00:00:00");
      if (enVentana(f, hoy) || e.cobrado && f >= addDays(hoy, -30) && f <= hoy) ev.push({ fecha: f, tipo: "cobro", titulo: e.nombre, monto: e.moneda === "USD" ? e.monto * dolar : e.monto, estado: e.cobrado ? "pagado" : "pendiente", nota: "ingreso extra" });
    }
    // aportes a metas del ciclo en curso (sin día fijo: «durante el mes»)
    const plan = cfg.metasPlan ?? {};
    for (const m of d.metas) {
      const t = plan[String(m.id)]?.tramos ?? []; let monto = 0;
      for (const x of t) {
        if (x.tipo === "excedente") continue; const i = (a: { anio: number; mes: number }) => a.anio * 12 + a.mes;
        const act = x.tipo === "unico" ? i(x.desde) === i(c0) : i(c0) >= i(x.desde) && (!x.hasta || i(c0) <= i(x.hasta));
        if (act) monto += x.monto;
      }
      if (monto <= 0) continue;
      const real = d.reales.get(m.id)?.get(`${c0.anio}-${c0.mes}`) ?? 0;
      const mon = t.find((x) => x.tipo !== "excedente")?.moneda === "USD" ? "USD" : "ARS";
      ev.push({ fecha: null, tipo: "aporte", titulo: `Aporte a ${m.nombre}`, monto, moneda: mon, estado: real >= monto - 0.5 ? "pagado" : "pendiente", nota: real > 0 && real < monto - 0.5 ? `depositaste ${mon === "USD" ? usdC(real) : ars(real)}` : undefined });
    }
    return ev.sort((a, b) => (a.fecha?.getTime() ?? hoy.getTime()) - (b.fecha?.getTime() ?? hoy.getTime()));
  }, [d, cfg, tarjetas, gastos, pagos, fijosPag, extras, hoy, c0, c1]);

  const rec: Recurrente[] = useMemo(() => d ? detectarRecurrentes(hist, d.fijos.map((f) => f.nombre), c0).filter((r) => !oculto.has(r.clave)) : [], [d, hist, c0, oculto]);

  if (!d) return <div className="gx-empty">Cargando…</div>;
  const sinDia = getActiveFijosForMonth(d.fijos, c0.anio, c0.mes).filter((f) => !f.tarjeta_id && !f.dia_pago && f.moneda !== "USD");
  const monto = (e: Evento) => (e.moneda === "USD" ? usdC(e.monto) : ars(e.monto));
  const color = (e: Evento) => (e.tipo === "cobro" ? "var(--g-green)" : e.estado === "aviso" ? "var(--g-amber)" : undefined);
  const hacerFijo = async (r: Recurrente) => {
    try { await fijosApi.create({ nombre: r.nombre, monto: r.monto, activo: 1, moneda: r.moneda, mes: c0.mes, anio: c0.anio, categoria: r.categoria, nota: "detectado como recurrente", tarjeta_id: r.tarjeta_id }); setOculto(new Set([...oculto, r.clave])); toast.success(`${r.nombre} agregado a gastos fijos`); }
    catch (e) { toast.error(e instanceof Error ? e.message : "No se pudo crear"); }
  };

  return (
    <>
      <div className="gx-card">
        <h2>Próximos 30 días</h2>
        {eventos.length === 0 && <div className="gx-empty">No hay vencimientos con fecha cargada. Poné el «día de cobro» en tus gastos fijos y el cierre/vencimiento en las tarjetas.</div>}
        {eventos.map((e, i) => (
          <div className="gx-row" key={i} style={{ padding: "7px 0", borderTop: i ? "1px solid var(--g-line)" : undefined, opacity: e.estado === "pagado" ? 0.6 : 1 }}>
            <span style={{ width: 46, fontWeight: 600 }}>{e.fecha ? dm(e.fecha) : "mes"}</span>
            <span className="gx-grow">{e.titulo}{e.nota && <small className="gx-mute" style={{ display: "block" }}>{e.nota}</small>}</span>
            <b className="gx-num" style={{ color: color(e) }}>{e.tipo === "cobro" ? "+" : ""}{monto(e)}</b>
            <span className={`gx-tag ${e.estado === "pagado" ? "green" : e.estado === "aviso" ? "amber" : ""}`}>{e.estado === "pagado" ? (e.tipo === "cobro" ? "cobrado" : e.tipo === "aporte" ? "hecho" : "pagado") : e.estado === "aviso" ? "aviso" : "pendiente"}</span>
          </div>))}
        {sinDia.length > 0 && <div className="gx-mute" style={{ fontSize: 12, marginTop: 8 }}>Sin día de cobro cargado ({ars(sinDia.reduce((s, f) => s + f.monto, 0))}): {sinDia.map((f) => f.nombre).join(", ")}. Los fijos con tarjeta entran por el vencimiento del resumen.</div>}
      </div>

      <div className="gx-card">
        <h2>Gastos que parecen fijos</h2>
        {rec.length === 0 ? <div className="gx-mute">No detecté gastos repetidos que todavía no sean fijos (necesito 3 de los últimos 4 meses con monto parecido).</div>
          : rec.map((r) => (
            <div className="gx-row" key={r.clave} style={{ padding: "7px 0", flexWrap: "wrap" }}>
              <span className="gx-grow"><b>{r.nombre}</b><small className="gx-mute" style={{ display: "block" }}>{r.ciclos} de los últimos meses · {r.moneda === "USD" ? usdC(r.monto) : ars(r.monto)} · sugiero {r.sugerencia}</small></span>
              <button className="gx-chip on" onClick={() => hacerFijo(r)}>Hacer fijo</button>
              <button className="gx-chip" onClick={() => setOculto(new Set([...oculto, r.clave]))}>Ignorar</button>
            </div>))}
      </div>
      <div className="gx-mute" style={{ fontSize: 12 }}>Mes de cobro actual: {nombreMes(c0.mes)} {c0.anio}. Los avisos de fin de prueba salen de los gastos fijos con «fin de prueba gratis» cargado.</div>
    </>
  );
}
