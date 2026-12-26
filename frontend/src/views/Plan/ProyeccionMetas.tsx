import { nombreMes } from "../../lib/ciclo";
import type { PlanMes } from "../../lib/plan";
import type { ResultadoMetas } from "../../lib/metasPlan";
import { ars, arsK } from "../../components/gx/format";
import { AreaSaldo, StackedBars, type Barra } from "../../components/gx/Charts";

const lbl = (m: { anio: number; mes: number }) => `${nombreMes(m.mes).slice(0, 3)} ${String(m.anio).slice(2)}`;
const fmtMeta = (v: number, mon: string) => (mon === "USD" ? `US$ ${Math.round(v).toLocaleString("es-AR")}` : arsK(v));
export const COL = { cuotas: "#d97706", fijos: "#6366f1", sobres: "#0ea5e9", aportes: "#14b8a6", libre: "#94a3b8" };

export function barrasPlan(base: PlanMes[], libres: number[], aportes: number[]): Barra[] {
  return base.map((b, i) => ({
    label: nombreMes(b.mes).slice(0, 3), negativo: libres[i] < 0,
    segs: [
      { name: "Cuotas", v: b.cuotas, color: COL.cuotas }, { name: "Fijos", v: b.fijos, color: COL.fijos },
      { name: "Sobres y extras", v: b.variables + b.eventos, color: COL.sobres }, { name: "Aportes a metas", v: aportes[i], color: COL.aportes },
      { name: "Libre", v: Math.max(0, libres[i]), color: COL.libre },
    ],
  }));
}

export default function ProyeccionMetas({ base, res, nombres }: { base: PlanMes[]; res: ResultadoMetas; nombres: Map<number, string> }) {
  const sinPlan = res.metas.length === 0;
  const alerta = res.meses.filter((m) => m.noCubre.length > 0);
  const etiquetas = res.meses.map(lbl);
  return (
    <>
      {sinPlan && <div className="gx-note amber">Todavía no cargaste el plan de aportes por meta. Andá a «Aportes» para armarlo o importarlo.</div>}
      {alerta.map((m) => (
        <div className="gx-note amber" key={`${m.anio}-${m.mes}`}>
          <b style={{ textTransform: "capitalize" }}>{lbl(m)}</b>: no alcanza para {m.noCubre.map((n) => `${n.nombre} (${ars(n.monto)})`).join(", ")}.
        </div>))}

      <div className="gx-card">
        <h2>Cómo se reparte cada mes</h2>
        <StackedBars data={barrasPlan(base, res.meses.map((m) => m.libreFinal), res.meses.map((m) => m.aportes))} />
        <div className="gx-mute" style={{ fontSize: 12, marginTop: 6 }}>La altura es tu ingreso del mes. El punto rojo marca un mes en el que no alcanza para todo lo comprometido.</div>
      </div>

      {res.metas.length > 0 && (
        <div className="gx-card">
          <h2>Saldo proyectado por meta</h2>
          {res.metas.map((r) => {
            const fin = r.saldos[r.saldos.length - 1] ?? r.saldoInicial;
            const llegada = r.llegada === null ? "no llega en el horizonte" : r.llegada === -1 ? "ya cumplida" : `llega en ${lbl(res.meses[r.llegada])}`;
            const gastado = r.retiros.reduce((a, b) => a + b, 0);
            const financiado = Math.max(0, fin) + gastado;
            const pctFin = r.objetivo > 0 ? Math.min(100, (financiado / r.objetivo) * 100) : 0;
            const dif = r.realActual > 0 ? r.realActual - r.planActual : null;
            return (
              <div className="gx-plan-row" key={r.metaId}>
                <div className="gx-row">
                  <b className="gx-grow">{nombres.get(r.metaId) ?? r.nombre}</b>
                  {r.objetivo > 0 && <span className="gx-tag">{llegada}</span>}
                  <b className="gx-num">{fmtMeta(Math.max(0, fin), r.moneda)}</b>
                </div>
                <AreaSaldo valores={[r.saldoInicial, ...r.saldos.map((v) => Math.max(0, v))]} labels={["hoy", ...etiquetas]} objetivo={r.objetivo || undefined}
                  llegada={r.llegada === null ? null : r.llegada === -1 ? 0 : r.llegada + 1} fmt={(n) => fmtMeta(n, r.moneda)} />
                {gastado > 0 && r.objetivo > 0 && (
                  <div style={{ marginTop: 6 }}>
                    <div className="gx-row gx-mute" style={{ fontSize: 12 }}><span className="gx-grow">Financiado {fmtMeta(financiado, r.moneda)} de {fmtMeta(r.objetivo, r.moneda)} · se gasta {fmtMeta(gastado, r.moneda)}</span><b>{Math.round(pctFin)}%</b></div>
                    <div className="gx-bar" style={{ marginTop: 4 }}><i style={{ width: `${pctFin}%` }} /></div>
                  </div>)}
                {dif !== null && <div className="gx-mute gx-plan-det">Este mes: planificado {fmtMeta(r.planActual, r.moneda)} · depositado {fmtMeta(r.realActual, r.moneda)}{" "}
                  <b style={{ color: dif < 0 ? "var(--g-rose)" : "var(--g-teal)" }}>({dif >= 0 ? "+" : ""}{fmtMeta(dif, r.moneda)})</b></div>}
              </div>);
          })}
          <div className="gx-mute" style={{ fontSize: 12, marginTop: 8 }}>Saldo = aportes + rendimiento (TNA de la meta) − retiros planificados. El depósito real del mes reemplaza al planificado.</div>
        </div>)}

      <div className="gx-card">
        <h2>Mes a mes</h2>
        {res.meses.map((m, i) => {
          const b = base[i]; if (!b) return null;
          const neg = m.libreFinal < 0;
          return (
            <details className="gx-plan-row" key={`${m.anio}-${m.mes}`}>
              <summary className="gx-row" style={{ cursor: "pointer", listStyle: "none" }}>
                <b className="gx-grow" style={{ textTransform: "capitalize" }}>{nombreMes(m.mes)} {m.anio}{b.ingresoReal ? "" : " ·est."}</b>
                <span className="gx-mute" style={{ fontSize: 12 }}>aportes</span><b className="gx-num" style={{ minWidth: 70, textAlign: "right" }}>{arsK(m.aportes)}</b>
                <span className="gx-mute" style={{ fontSize: 12, marginLeft: 8 }}>libre</span><b className="gx-num" style={{ minWidth: 70, textAlign: "right", color: neg ? "var(--g-rose)" : undefined }}>{arsK(m.libreFinal)}</b>
              </summary>
              <div className="gx-mute gx-plan-det" style={{ paddingTop: 6 }}>
                Ingreso {arsK(b.ingresos - b.extrasIng)}{b.extrasIng > 0 && <> + extras {arsK(b.extrasIng)}</>} · cuotas {arsK(b.cuotas)} · fijos {arsK(b.fijos)} · sobres {arsK(b.variables)}{b.eventos > 0 && <> · extra {arsK(b.eventos)}</>}
                {Object.entries(m.aportesPorMeta).filter(([, v]) => v > 0).map(([id, v]) => <div key={id}>→ {nombres.get(Number(id)) ?? id}: {arsK(v)}</div>)}
                {m.retiros > 0 && <div>Retiros de reservas {arsK(m.retiros)} (pagan gastos puntuales, no entran al flujo)</div>}
              </div>
            </details>);
        })}
      </div>
    </>
  );
}
