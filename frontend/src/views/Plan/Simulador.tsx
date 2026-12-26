import { useEffect, useMemo, useState } from "react";
import { tarjetasApi, type Tarjeta } from "../../api_client";
import { cicloDe, hoyISO, mesDeImpacto, nombreMes, parseISO, resumenDeCompra } from "../../lib/ciclo";
import { extrasDeCompra, margenCuota, proyectarPlan, type PlanConfig } from "../../lib/plan";
import ImpactoCompra from "../../components/gx/ImpactoCompra";
import { ars, arsK } from "../../components/gx/format";

type Datos = Awaited<ReturnType<typeof import("../../api_client").planApi.datos>>;
const HORIZONTE = 24;

export default function Simulador({ datos, cfg }: { datos: Datos; cfg: PlanConfig }) {
  const [tarjetas, setTarjetas] = useState<Tarjeta[]>([]);
  const [txt, setTxt] = useState("");
  const [usd, setUsd] = useState(false);
  const [medio, setMedio] = useState<"debito" | number>("debito");
  const [cuotas, setCuotas] = useState(1);
  const [interes, setInteres] = useState(0);
  const [fecha, setFecha] = useState(hoyISO());

  useEffect(() => { tarjetasApi.list().then(setTarjetas).catch(() => {}); }, []);
  const creditos = tarjetas.filter((t) => t.activa && !/d[eé]bito/i.test(t.tipo));
  const tarjeta = typeof medio === "number" ? tarjetas.find((t) => t.id === medio) : undefined;

  const monto = Number(txt.replace(/\./g, "").replace(",", ".")) || 0;
  const montoARS = usd ? monto * datos.dolar : monto;
  const n = tarjeta ? cuotas : 1;
  const inicio = useMemo(() => cicloDe(new Date()), []);
  const primer = useMemo(() => mesDeImpacto(parseISO(fecha), tarjeta), [fecha, tarjeta]);
  const idx0 = Math.max(0, (primer.anio - inicio.anio) * 12 + (primer.mes - inicio.mes));
  const venc = tarjeta?.dia_cierre && tarjeta.dia_vencimiento ? resumenDeCompra(parseISO(fecha), tarjeta.dia_cierre, tarjeta.dia_vencimiento) : null;

  const base = useMemo(() => proyectarPlan({ inicio, meses: HORIZONTE, dolar: datos.dolar, ingresos: datos.ingresos, fijos: datos.fijos,
    cuotas: datos.cuotas, gastosReales: datos.gastosReales, variableBase: datos.variableBase, variableMes: datos.variableMes, cfg }), [datos, cfg, inicio]);
  const sim = useMemo(() => monto > 0 ? proyectarPlan({ inicio, meses: HORIZONTE, dolar: datos.dolar, ingresos: datos.ingresos, fijos: datos.fijos,
    cuotas: datos.cuotas, gastosReales: datos.gastosReales, variableBase: datos.variableBase, variableMes: datos.variableMes, cfg,
    extras: extrasDeCompra(montoARS, n, tarjeta ? interes : 0, primer) }) : base, [monto, montoARS, n, interes, tarjeta, primer, base, datos, cfg, inicio]);

  const afectados = sim.map((m, i) => ({ m, b: base[i], i })).filter((x) => x.m.gastos - x.b.gastos > 0.5);
  const peor = afectados.length ? afectados.reduce((a, x) => (x.m.libre < a.m.libre ? x : a)) : null;
  const sinIngresos = base.every((m) => m.ingresos === 0);
  const noPuedeMeta = afectados.filter((x) => x.m.libre < x.m.faltaMeta);
  const negativos = afectados.filter((x) => x.m.libre < 0);
  const veredicto: "ok" | "justo" | "no" | null = monto <= 0 || sinIngresos ? null : negativos.length ? "no" : noPuedeMeta.length ? "justo" : "ok";
  const cuotaMensual = montoARS * (1 + (tarjeta ? interes : 0) / 100) / n;

  const margenes = [1, 3, 6, 12].map((k) => ({ k, cuota: margenCuota(base, idx0, k) }));
  const lbl = (m: { anio: number; mes: number }) => `${nombreMes(m.mes)} ${m.anio}`;

  return (
    <>
      <div className="gx-card">
        <div className="gx-row"><h2 className="gx-grow" style={{ margin: 0 }}>¿Puedo comprar esto?</h2>
          <button className="gx-chip" onClick={() => setUsd((u) => !u)}>{usd ? "US$" : "ARS"}</button></div>
        <input className="gx-amount" inputMode="decimal" placeholder="Monto, ej: 950000" value={txt} onChange={(e) => setTxt(e.target.value)} />
        <div className="gx-lbl">Cómo lo pagarías</div>
        <div className="gx-chips" style={{ marginTop: 6 }}>
          <button className={`gx-chip ${medio === "debito" ? "on" : ""}`} onClick={() => { setMedio("debito"); setCuotas(1); }}>Contado (débito / efectivo)</button>
          {creditos.map((t) => <button key={t.id} className={`gx-chip ${medio === t.id ? "on" : ""}`} onClick={() => setMedio(t.id)}>💳 {t.nombre}</button>)}
        </div>
        {tarjeta && (
          <div className="gx-row" style={{ flexWrap: "wrap", gap: 14 }}>
            <div><div className="gx-lbl">Cuotas</div>
              <div className="gx-step" style={{ margin: "6px 0" }}>
                <button onClick={() => setCuotas((c) => Math.max(1, c - 1))}>−</button><b>{cuotas === 1 ? "1 pago" : `${cuotas} cuotas`}</b><button onClick={() => setCuotas((c) => Math.min(24, c + 1))}>+</button>
              </div></div>
            <div><div className="gx-lbl">Interés total %</div>
              <input className="gx-field" style={{ width: 110 }} inputMode="decimal" value={interes} onChange={(e) => setInteres(Number(e.target.value.replace(",", ".")) || 0)} /></div>
          </div>)}
        <div className="gx-lbl">Fecha de compra</div>
        <input className="gx-field" type="date" value={fecha} onChange={(e) => setFecha(e.target.value || hoyISO())} style={{ maxWidth: 220 }} />
        <ImpactoCompra tarjeta={tarjeta?.nombre} resumen={venc} impacto={primer} cuotas={n} monto={monto} moneda={usd ? "USD" : "ARS"} />
      </div>

      {sinIngresos && <div className="gx-note amber">Sin ingresos cargados no puedo simular. Cargá tu sueldo en Plan → Sueldos.</div>}

      {veredicto && (
        <div className={`gx-card gx-verd gx-verd--${veredicto}`}>
          <h2>Veredicto</h2>
          <div className="gx-big" style={{ fontSize: 30 }}>
            {veredicto === "ok" ? "✅ Podés, y seguís llegando a la meta" : veredicto === "justo" ? "⚠️ Podés, pero no llegás a la meta de ahorro" : "❌ Te deja en negativo"}
          </div>
          <div className="gx-sub" style={{ marginTop: 8 }}>
            {n > 1 ? `${n} cuotas de ${ars(cuotaMensual)}` : `Un pago de ${ars(cuotaMensual)}`}
            {veredicto === "justo" && <> · en {noPuedeMeta.length} {noPuedeMeta.length === 1 ? "mes" : "meses"} no llegás al {cfg.metaAhorro}% (primero: <b style={{ textTransform: "capitalize" }}>{lbl(noPuedeMeta[0].m)}</b>)</>}
            {veredicto === "no" && <> · primer mes en rojo: <b style={{ textTransform: "capitalize" }}>{lbl(negativos[0].m)}</b></>}
            {afectados.length > 0 && <div style={{ marginTop: 6 }}>Con esta compra tu libre de <b style={{ textTransform: "capitalize" }}>{lbl(afectados[0].m)}</b>{afectados.length > 1 && <> a <b style={{ textTransform: "capitalize" }}>{lbl(afectados[afectados.length - 1].m)}</b></>} baja {afectados.length > 1 ? "entre" : "a"} {afectados.length > 1 ? <>{ars(Math.min(...afectados.map((x) => x.m.libre)))} y {ars(Math.max(...afectados.map((x) => x.m.libre)))} por mes</> : ars(afectados[0].m.libre)} (antes {afectados.length > 1 ? <>{ars(Math.min(...afectados.map((x) => x.b.libre)))}–{ars(Math.max(...afectados.map((x) => x.b.libre)))}</> : ars(afectados[0].b.libre)}).</div>}
            {peor && veredicto === "ok" && <> · el mes más ajustado queda con <b>{ars(peor.m.libre)}</b> libres (<span style={{ textTransform: "capitalize" }}>{lbl(peor.m)}</span>)</>}
          </div>
        </div>)}

      {afectados.length > 0 && (
        <div className="gx-card">
          <h2>Impacto mes a mes</h2>
          {afectados.map(({ m, b }) => {
            const alcanza = m.libre >= m.faltaMeta;
            return (
              <div className="gx-plan-row" key={`${m.anio}-${m.mes}`}>
                <div className="gx-row"><b className="gx-grow" style={{ textTransform: "capitalize" }}>{lbl(m)}</b>
                  <span className="gx-mute">libre {arsK(b.libre)} →</span>
                  <b className="gx-num" style={{ minWidth: 90, textAlign: "right", color: m.libre < 0 ? "var(--g-rose)" : undefined }}>{ars(m.libre)}</b></div>
                <div className="gx-mute gx-plan-det">+{arsK(m.gastos - b.gastos)} de gasto · {m.libre < 0 ? "en rojo" : alcanza ? "todavía llegás a la meta de ahorro" : `faltarían ${arsK(m.faltaMeta - m.libre)} para llegar al ${cfg.metaAhorro}%`}</div>
              </div>);
          })}
        </div>)}

      <div className="gx-card">
        <h2>Tu margen para comprar en cuotas</h2>
        <div className="gx-mute" style={{ marginBottom: 6 }}>Hasta cuánto podés sumar por mes, desde {nombreMes(primer.mes)}, sin dejar de llegar al {cfg.metaAhorro}% de ahorro en ningún mes.</div>
        {margenes.map(({ k, cuota }) => (
          <div className="gx-row" key={k} style={{ padding: "8px 0", borderTop: "1px solid var(--g-line)" }}>
            <span className="gx-grow">{k === 1 ? "Un pago" : `${k} cuotas`}</span>
            {cuota > 0 ? <><span className="gx-mute">{ars(cuota)}{k > 1 ? "/mes" : ""} →</span><b className="gx-num">hasta {arsK(cuota * k)}</b></> : <span className="gx-mute">sin margen</span>}
          </div>))}
        <div className="gx-mute" style={{ fontSize: 12, marginTop: 6 }}>Cuenta tus ingresos estimados, fijos, cuotas actuales, sobres y ahorro planificado. Sin interés.</div>
      </div>
    </>
  );
}
