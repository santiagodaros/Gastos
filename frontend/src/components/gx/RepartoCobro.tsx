import { useEffect, useMemo, useState } from "react";
import { planApi } from "../../api_client";
import { cicloDe, nombreMes, proximoCobro } from "../../lib/ciclo";
import { CONFIG_VACIA, proyectarPlan, type PlanConfig } from "../../lib/plan";
import { getActiveFijosForMonth, pesificar } from "../../lib/finance";
import { ars } from "./format";

type Datos = Awaited<ReturnType<typeof planApi.datos>>;

/** Qué hacer con el sueldo el día que cobrás: cuánto va a cada cosa del ciclo que arranca. */
export default function RepartoCobro() {
  const [datos, setDatos] = useState<Datos | null>(null);
  const [cfg, setCfg] = useState<PlanConfig>(CONFIG_VACIA);
  useEffect(() => { Promise.all([planApi.datos(), planApi.getConfig()]).then(([d, c]) => { setDatos(d); setCfg(c); }).catch(() => {}); }, []);

  const cobro = useMemo(() => proximoCobro(), []);
  const fin = useMemo(() => cicloDe(cobro), [cobro]); // mes que financia ese cobro
  const p = useMemo(() => datos ? proyectarPlan({ inicio: fin, meses: 1, dolar: datos.dolar, ingresos: datos.ingresos, fijos: datos.fijos,
    cuotas: datos.cuotas, gastosReales: datos.gastosReales, variableBase: datos.variableBase, cfg })[0] : null, [datos, cfg, fin]);
  const fijosTarjeta = useMemo(() => datos
    ? getActiveFijosForMonth(datos.fijos, fin.anio, fin.mes).filter((x) => x.tarjeta_id).reduce((s, x) => s + pesificar(x.monto, x.moneda, datos.dolar), 0)
    : 0, [datos, fin]);
  if (!p || p.ingresos <= 0) return null;

  const partes = [
    { n: "Cuotas de tarjetas", v: p.cuotas, c: "var(--g-amber)" },
    { n: "Gastos fijos", v: p.fijos, c: "#6366f1" },
    { n: "Sobres y variables", v: p.variables, c: "#0ea5e9" },
    ...(p.eventos > 0 ? [{ n: "Gastos extra", v: p.eventos, c: "#ec4899" }] : []),
    { n: "Ahorro y reservas", v: p.aportes, c: "var(--g-teal-2)" },
  ];
  const libre = p.libre;

  return (
    <div className="gx-card">
      <h2>Cuando cobres el {cobro.getDate()}/{cobro.getMonth() + 1} · para {nombreMes(fin.mes)}</h2>
      <div className="gx-row"><b className="gx-big" style={{ fontSize: 26 }}>{ars(p.ingresos)}</b><span className="gx-mute">{p.ingresoReal ? "cargado" : "estimado"}</span></div>
      <div className="gx-stack" style={{ height: 12, marginTop: 10 }}>
        {partes.map((x) => <i key={x.n} style={{ width: `${Math.max(0, (x.v / p.ingresos) * 100)}%`, background: x.c }} />)}
      </div>
      {partes.map((x) => (
        <div className="gx-row" key={x.n} style={{ padding: "6px 0" }}>
          <span className="gx-dotkey" style={{ background: x.c, margin: 0 }} /><span className="gx-grow">{x.n}</span>
          <span className="gx-num">{ars(x.v)}</span><span className="gx-mute" style={{ minWidth: 40, textAlign: "right" }}>{((x.v / p.ingresos) * 100).toFixed(0)}%</span>
        </div>))}
      {fijosTarjeta > 0 && <div className="gx-mute" style={{ padding: "2px 0 6px 18px" }}>De los fijos, {ars(fijosTarjeta)} van a tarjeta (los pagás con el resumen) y {ars(Math.max(0, p.fijos - fijosTarjeta))} salen de cuenta.</div>}
      <div className="gx-row" style={{ padding: "8px 0", borderTop: "1px solid var(--g-line)" }}>
        <b className="gx-grow">{libre >= 0 ? "Te queda libre" : "Te falta"}</b>
        <b className="gx-num" style={{ color: libre < 0 ? "var(--g-rose)" : undefined }}>{ars(Math.abs(libre))}</b>
      </div>
      {p.faltaMeta > 0 && libre > 0 && <div className="gx-note">Para llegar al {cfg.metaAhorro}% de ahorro, separá <b>{ars(Math.min(p.faltaMeta, libre))}</b> más ese día (por ejemplo al Fondo de Emergencia).</div>}
    </div>
  );
}
