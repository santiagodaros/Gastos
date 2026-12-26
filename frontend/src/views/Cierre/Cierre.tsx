import { useEffect, useMemo, useState } from "react";
import { planApi } from "../../api_client";
import { usePeriod } from "../../lib/period";
import { nombreMes } from "../../lib/ciclo";
import { CONFIG_VACIA, proyectarPlan, type PlanConfig } from "../../lib/plan";
import { ars } from "../../components/gx/format";
import { useSobres } from "../../components/gx/useSobres";
import type { GxData } from "../../components/gx/useGx";

type Datos = Awaited<ReturnType<typeof planApi.datos>>;

export default function Cierre({ gx }: { gx: GxData }) {
  const { anio, mes, prev, next, isCurrent } = usePeriod();
  const [datos, setDatos] = useState<Datos | null>(null);
  const [cfg, setCfg] = useState<PlanConfig>(CONFIG_VACIA);
  useEffect(() => { Promise.all([planApi.datos(), planApi.getConfig()]).then(([d, c]) => { setDatos(d); setCfg(c); }).catch(() => {}); }, []);

  // Plan del mes: misma proyección, pero sin gastos reales para que "variables" sea el presupuesto (sobres)
  const plan = useMemo(() => datos ? proyectarPlan({ inicio: { anio, mes }, meses: 1, dolar: datos.dolar, ingresos: datos.ingresos, fijos: datos.fijos,
    cuotas: datos.cuotas, gastosReales: new Map(), variableBase: datos.variableBase, variableMes: datos.variableMes, cfg })[0] : null, [datos, cfg, anio, mes]);

  const sob = useSobres(gx, anio, mes);
  const r = gx.resumen;
  if (!datos || !plan || !r) return <div className="gx-empty">{gx.error ?? "Cargando…"}</div>;

  const usdA = (x: { monto: number; moneda: string }) => (x.moneda === "USD" ? x.monto * r.dolar_rate : x.monto);
  const gastoCat = (c: string) => gx.gastos.filter((g) => g.categoria === c).reduce((s, g) => s + usdA(g), 0);
  const enSobres = gx.sobres.reduce((s, x) => s + (x.categorias?.length ? x.categorias : [x.categoria]).reduce((t, c) => t + gastoCat(c), 0), 0);
  const fuera = Math.max(0, r.gastos_mensuales - enSobres);
  const tasaReal = r.ingresos > 0 ? (r.ahorro / r.ingresos) * 100 : 0;
  const tasaPlan = plan.ingresos > 0 ? (plan.aportes / plan.ingresos) * 100 : 0;
  const llegaste = tasaReal >= cfg.metaAhorro;

  const filas: { n: string; p: number; r: number; gasto: boolean }[] = [
    { n: "Ingresos", p: plan.ingresos, r: r.ingresos, gasto: false },
    { n: "Gastos fijos", p: plan.fijos, r: r.gastos_fijos, gasto: true },
    { n: "Cuotas (tarjeta en pesos)", p: plan.cuotas, r: r.cuotas, gasto: true },
    { n: "Variables (sobres y otros)", p: plan.variables, r: r.gastos_mensuales, gasto: true },
    { n: "Ahorro", p: plan.aportes, r: r.ahorro, gasto: false },
  ];
  const bueno = (f: typeof filas[number]) => (f.gasto ? f.r <= f.p : f.r >= f.p);

  return (
    <>
      <div className="gx-top"><h1>Cierre del mes</h1>
        <span className="gx-pill"><button onClick={prev} aria-label="Mes anterior">‹</button><b style={{ textTransform: "capitalize" }}>{nombreMes(mes)} {anio}</b><button onClick={next} aria-label="Mes siguiente">›</button></span></div>

      <div className={`gx-card gx-verd gx-verd--${llegaste ? "ok" : "justo"}`}>
        <h2>{isCurrent ? "Cómo vas" : "Cómo cerraste"}</h2>
        <div className="gx-big" style={{ fontSize: 34 }}>{tasaReal.toFixed(0)}% de ahorro</div>
        <div className="gx-sub" style={{ marginTop: 6 }}>
          {ars(r.ahorro)} apartados · meta {cfg.metaAhorro}% ({ars((cfg.metaAhorro / 100) * r.ingresos)}) · plan {tasaPlan.toFixed(0)}%
          {!llegaste && r.ingresos > 0 && <> · {isCurrent ? "te faltan" : "faltaron"} <b>{ars((cfg.metaAhorro / 100) * r.ingresos - r.ahorro)}</b> para la meta</>}
          {llegaste && <> · ✅ {isCurrent ? "ya la cumplís" : "la cumpliste"}</>}
        </div>
      </div>

      <div className="gx-card">
        <h2>Plan vs real</h2>
        <div style={{ overflowX: "auto" }}>
          <table className="gx-tbl" style={{ width: "100%" }}>
            <thead><tr><th /><th>Plan</th><th>Real</th><th>Desvío</th><th>%</th></tr></thead>
            <tbody>
              {filas.map((f) => { const d = f.r - f.p; return (
                <tr key={f.n}><th>{f.n}</th><td>{ars(f.p)}</td><td><b>{ars(f.r)}</b></td>
                  <td style={{ color: Math.abs(d) < 1 ? undefined : bueno(f) ? "var(--g-green)" : "var(--g-rose)", fontWeight: 600 }}>{Math.abs(d) < 1 ? "—" : (d > 0 ? "+" : "") + ars(d)}</td>
                  <td style={{ color: "var(--g-mute)" }}>{f.p > 0 && Math.abs(d) >= 1 ? `${d > 0 ? "+" : ""}${((d / f.p) * 100).toFixed(0)}%` : "—"}</td></tr>); })}
            </tbody>
          </table>
        </div>
        {r.usd_propios > 0 && <div className="gx-mute" style={{ marginTop: 8 }}>Tarjeta en dólares: US$ {r.usd_propios.toFixed(2)} pagados con dólares propios (no restan pesos, por eso no entran en la tabla).</div>}
        <div className="gx-mute" style={{ fontSize: 12, marginTop: 8 }}>El plan usa tus supuestos de «Plan → Supuestos» (ingresos estimados si no cargaste el sueldo del mes). Verde = mejor que el plan.</div>
      </div>

      <div className="gx-card">
        <h2>Sobres</h2>
        {sob.est.length === 0 && <div className="gx-empty">No tenés sobres cargados.</div>}
        {sob.est.map((e) => (
          <div className="gx-sobre" key={e.sobre.id}>
            <div className="gx-row"><b className="gx-grow">{e.sobre.nombre}</b><span className="gx-num">{ars(e.gastado)}</span><span className="gx-mute">/ {ars(e.topeEfectivo)}</span></div>
            <div className={`gx-bar ${e.estado === "bad" ? "bad" : e.estado === "warn" ? "warn" : ""}`} style={{ marginTop: 8 }}><i style={{ width: `${Math.min(100, e.pct)}%` }} /></div>
            <div className="gx-mute" style={{ marginTop: 4 }}>{e.restante >= 0 ? `${isCurrent ? "Quedan" : "Sobraron"} ${ars(e.restante)}` : `Te pasaste ${ars(-e.restante)}`} · {Math.round(e.pct)}% del tope{e.prom3 !== null ? ` · promedio 3 meses ${ars(e.prom3)}` : ""}</div>
          </div>))}
        {fuera > 0 && <div className="gx-row" style={{ paddingTop: 10, borderTop: "1px solid var(--g-line)" }}><span className="gx-grow gx-mute">Gastos fuera de sobres</span><b className="gx-num">{ars(fuera)}</b></div>}
      </div>
    </>
  );
}
