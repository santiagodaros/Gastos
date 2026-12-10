import { nombreMes } from "../../lib/ciclo";
import type { PlanMes } from "../../lib/plan";
import type { ResultadoMetas } from "../../lib/metasPlan";
import { ars, arsK } from "../../components/gx/format";

const lbl = (m: { anio: number; mes: number }) => `${nombreMes(m.mes).slice(0, 3)} ${String(m.anio).slice(2)}`;
const fmtMeta = (v: number, mon: string) => (mon === "USD" ? `US$ ${Math.round(v).toLocaleString("es-AR")}` : arsK(v));

export default function ProyeccionMetas({ base, res, nombres }: { base: PlanMes[]; res: ResultadoMetas; nombres: Map<number, string> }) {
  const sinPlan = res.metas.length === 0;
  const cols = res.metas.filter((m) => res.meses.some((x) => (x.aportesPorMeta[m.metaId] ?? 0) > 0));
  const alerta = res.meses.filter((m) => m.noCubre.length > 0);
  return (
    <>
      {sinPlan && <div className="gx-note amber">Todavía no cargaste el plan de aportes por meta. Andá a «Aportes» para armarlo o importarlo.</div>}
      {alerta.map((m) => (
        <div className="gx-note amber" key={`${m.anio}-${m.mes}`}>
          <b style={{ textTransform: "capitalize" }}>{lbl(m)}</b>: el libre no alcanza para todo lo comprometido. No se cubre: {m.noCubre.map((n) => `${n.nombre} (${ars(n.monto)})`).join(", ")}.
        </div>))}

      <div className="gx-card">
        <h2>Mes a mes</h2>
        {res.meses.map((m, i) => {
          const b = base[i]; if (!b) return null;
          const neg = m.libreFinal < 0;
          const tasa = b.ingresos > 0 ? (m.aportes / b.ingresos) * 100 : 0;
          return (
            <div className="gx-plan-row" key={`${m.anio}-${m.mes}`}>
              <div className="gx-row">
                <b className="gx-grow" style={{ textTransform: "capitalize" }}>{nombreMes(m.mes)} {m.anio}{b.ingresoReal ? "" : " ·est."}</b>
                <span className="gx-tag">ahorro {tasa.toFixed(0)}%</span>
                <b className="gx-num" style={{ minWidth: 96, textAlign: "right", color: neg ? "var(--g-rose)" : undefined }}>{ars(m.libreFinal)}</b>
              </div>
              <div className="gx-mute gx-plan-det">
                Ingreso {arsK(b.ingresos - b.extrasIng)}{b.extrasIng > 0 && <> + extras {arsK(b.extrasIng)}</>} · Cuotas {arsK(b.cuotas)} · Fijos {arsK(b.fijos)} · Sobres {arsK(b.variables)}
                {b.eventos > 0 && <> · Extra {arsK(b.eventos)}</>} · <b style={{ color: "var(--g-ink)" }}>Aportes {arsK(m.aportes)}</b>
                {m.aportes > 0 && <> ({cols.filter((c) => (m.aportesPorMeta[c.metaId] ?? 0) > 0).map((c) => `${nombres.get(c.metaId) ?? c.nombre} ${arsK(m.aportesPorMeta[c.metaId])}`).join(" · ")})</>}
                {m.retiros > 0 && <> · Retiros de reservas {arsK(m.retiros)}</>}
              </div>
            </div>);
        })}
        <div className="gx-mute" style={{ marginTop: 10, fontSize: 12 }}>El libre final es lo que queda después de aportar. Los retiros de reservas pagan gastos puntuales: no entran al flujo del mes.</div>
      </div>

      {res.metas.length > 0 && (
        <div className="gx-card">
          <h2>Saldo proyectado por meta</h2>
          {res.metas.map((r) => {
            const fin = r.saldos[r.saldos.length - 1] ?? r.saldoInicial;
            const max = Math.max(1, r.objetivo, ...r.saldos);
            const llegada = r.llegada === null ? "no llega en el horizonte" : r.llegada === -1 ? "ya cumplida" : `llega en ${lbl(res.meses[r.llegada])}`;
            const dif = r.realActual > 0 ? r.realActual - r.planActual : null;
            return (
              <div className="gx-plan-row" key={r.metaId}>
                <div className="gx-row">
                  <b className="gx-grow">{nombres.get(r.metaId) ?? r.nombre}</b>
                  <span className="gx-tag">{r.objetivo > 0 ? llegada : "sin objetivo"}</span>
                  <b className="gx-num">{fmtMeta(Math.max(0, fin), r.moneda)}</b>
                </div>
                <div className="gx-stack" title="saldo mes a mes" style={{ display: "flex", gap: 2, alignItems: "flex-end", height: 36 }}>
                  {r.saldos.map((v, i) => <i key={i} style={{ flex: 1, height: `${Math.max(2, (Math.max(0, v) / max) * 100)}%`, background: "var(--g-teal-2)", display: "block", borderRadius: 2 }} />)}
                </div>
                <div className="gx-mute gx-plan-det">
                  {r.objetivo > 0 && <>Objetivo {fmtMeta(r.objetivo, r.moneda)} · </>}Hoy {fmtMeta(r.saldoInicial, r.moneda)}
                  {dif !== null && <> · Este mes: planificado {fmtMeta(r.planActual, r.moneda)}, depositado {fmtMeta(r.realActual, r.moneda)}{" "}
                    <b style={{ color: dif < 0 ? "var(--g-rose)" : "var(--g-teal)" }}>({dif >= 0 ? "+" : ""}{fmtMeta(dif, r.moneda)})</b></>}
                </div>
              </div>);
          })}
          <div className="gx-mute" style={{ marginTop: 10, fontSize: 12 }}>Saldo = aportes + rendimiento (TNA de la meta, capitalizado mensual) − retiros planificados. El depósito real del mes reemplaza al planificado, no se suman.</div>
        </div>)}
    </>
  );
}
