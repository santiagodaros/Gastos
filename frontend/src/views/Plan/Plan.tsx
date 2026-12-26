import type { PlanSub } from "../../components/gx/GxShell";
import { useEffect, useMemo, useState } from "react";
import { planApi, metasApi, type MetaAhorro } from "../../api_client";
import { cicloDe, nombreMes } from "../../lib/ciclo";
import { CONFIG_VACIA, proyectarPlan, sugerirFondo, type PlanConfig, type PlanItem } from "../../lib/plan";
import { ars, arsK } from "../../components/gx/format";
import { useToast } from "../../components/Toast";
import Simulador from "./Simulador";
import Prevision from "./Prevision";
import AportesMetas from "./AportesMetas";
import ProyeccionMetas, { barrasPlan } from "./ProyeccionMetas";
import { StackedBars } from "../../components/gx/Charts";
import { proyectarMetas } from "../../lib/metasPlan";

type Datos = Awaited<ReturnType<typeof planApi.datos>>;
const mesLbl = (m: { anio: number; mes: number }) => `${nombreMes(m.mes).slice(0, 3)} ${String(m.anio).slice(2)}`;
const newId = () => Math.random().toString(36).slice(2, 9);

export default function Plan({ sub, onSub }: { sub: PlanSub; onSub: (s: PlanSub) => void }) {
  const toast = useToast();
  const [horizonte, setHorizonte] = useState<6 | 12>(12);
  const [datos, setDatos] = useState<Datos | null>(null);
  const [cfg, setCfg] = useState<PlanConfig>(CONFIG_VACIA);
  const [fondo, setFondo] = useState<MetaAhorro | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [edit, setEdit] = useState(false);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    metasApi.list().then((ms) => setFondo(ms.find((m) => /emergencia/i.test(m.nombre) && m.moneda === "ARS") ?? null)).catch(() => {});
    Promise.all([planApi.datos(), planApi.getConfig()])
      .then(([d, c]) => { setDatos(d); setCfg(c); })
      .catch((e) => setError(e instanceof Error ? e.message : "Error al cargar"));
  }, []);

  const base = useMemo(() => {
    if (!datos) return [];
    return proyectarPlan({ inicio: cicloDe(new Date()), meses: horizonte, dolar: datos.dolar, ingresos: datos.ingresos, fijos: datos.fijos, cuotas: datos.cuotas,
      gastosReales: datos.gastosReales, variableBase: datos.variableBase, variableMes: datos.variableMes, cfg, sinAportes: true, extrasIng: datos.extrasIng, pagosMes: datos.pagosMes });
  }, [datos, cfg, horizonte]);
  const resMetas = useMemo(() => {
    if (!datos) return { meses: [], metas: [] };
    const hoyISO = new Date().toISOString().slice(0, 10);
    return proyectarMetas({ base, metas: datos.metas, cfg, tc: cfg.tcUsd || datos.dolar, reales: datos.reales, hoyISO });
  }, [datos, base, cfg]);
  const tienePlan = Object.keys(cfg.metasPlan ?? {}).length > 0;
  const meses = useMemo(() => {
    if (!datos) return [];
    if (!tienePlan) return proyectarPlan({ inicio: cicloDe(new Date()), meses: horizonte, dolar: datos.dolar, ingresos: datos.ingresos,
      fijos: datos.fijos, cuotas: datos.cuotas, gastosReales: datos.gastosReales, variableBase: datos.variableBase, variableMes: datos.variableMes, cfg, extrasIng: datos.extrasIng, pagosMes: datos.pagosMes });
    // con plan por meta, los aportes y el libre salen de ese plan (mismo cálculo que «Proyección metas»)
    let acum = 0;
    return base.map((b, i) => {
      const m = resMetas.meses[i]; const aportes = m?.aportes ?? 0; const libre = m?.libreFinal ?? b.libre;
      acum += libre;
      return { ...b, aportes, libre, acumulado: acum, tasaAhorro: b.ingresos > 0 ? (aportes / b.ingresos) * 100 : 0,
        faltaMeta: Math.max(0, (cfg.metaAhorro / 100) * b.ingresos - aportes) };
    });
  }, [datos, cfg, horizonte, base, resMetas, tienePlan]);

  const nombres = useMemo(() => new Map((datos?.metas ?? []).map((m) => [m.id, m.nombre] as [number, string])), [datos]);

  const sug = useMemo(() => (fondo && meses.length ? sugerirFondo(meses, fondo.acumulado, fondo.objetivo) : null), [fondo, meses]);

  if (error) return <div className="gx-card">No se pudo cargar: {error}</div>;
  if (!datos) return <div className="gx-empty">Cargando…</div>;

  const set = (patch: Partial<PlanConfig>) => { setCfg({ ...cfg, ...patch }); setDirty(true); };
  async function guardar() {
    try { await planApi.saveConfig(cfg); setDirty(false); toast.success("Supuestos guardados"); }
    catch (e) { toast.error(e instanceof Error ? e.message : "No se pudo guardar (¿corriste supabase/plan.sql?)"); }
  }

  const sinIng = meses.length > 0 && meses.every((m) => m.ingresos === 0);
  const prom = meses.length ? meses.reduce((s, m) => s + m.tasaAhorro, 0) / meses.length : 0;
  const bajo = meses.filter((m) => m.faltaMeta > 0).length;
  const falta = meses.reduce((s, m) => s + m.faltaMeta, 0);
  const noAlcanza = meses.filter((m) => m.faltaMeta > m.libre).length;
  const peor = meses.reduce((a, b) => (b.libre < a.libre ? b : a), meses[0]);
  const totalAportes = meses.reduce((s, m) => s + m.aportes, 0);
  const maxBar = Math.max(1, ...meses.map((m) => Math.max(m.ingresos, m.gastos + m.aportes)));

  return (
    <>
      <div className="gx-top"><h1>Plan</h1>
        <span className="gx-pill" style={{ display: sub === "sim" || sub === "aportes" || sub === "prevision" ? "none" : undefined }}><button className={horizonte === 6 ? "on" : ""} onClick={() => setHorizonte(6)} style={horizonte === 6 ? { background: "var(--g-teal)", color: "#fff", width: "auto", padding: "0 10px", borderRadius: 99 } : { width: "auto", padding: "0 10px", borderRadius: 99 }}>6 meses</button>
          <button onClick={() => setHorizonte(12)} style={horizonte === 12 ? { background: "var(--g-teal)", color: "#fff", width: "auto", padding: "0 10px", borderRadius: 99 } : { width: "auto", padding: "0 10px", borderRadius: 99 }}>12 meses</button></span></div>

      <div className="gx-chips gx-only-mob">
        <button className={`gx-chip ${sub === "proy" ? "on" : ""}`} onClick={() => onSub("proy")}>Proyección</button>
        <button className={`gx-chip ${sub === "metas" ? "on" : ""}`} onClick={() => onSub("metas")}>Proyección metas</button>
        <button className={`gx-chip ${sub === "aportes" ? "on" : ""}`} onClick={() => onSub("aportes")}>Aportes</button>
        <button className={`gx-chip ${sub === "prevision" ? "on" : ""}`} onClick={() => onSub("prevision")}>Calendario</button>
        <button className={`gx-chip ${sub === "sim" ? "on" : ""}`} onClick={() => onSub("sim")}>¿Puedo comprar?</button>
      </div>
      {sub === "sim" ? <Simulador datos={datos} cfg={cfg} />
        : sub === "prevision" ? <Prevision />
        : sub === "aportes" ? <AportesMetas metas={datos.metas} cfg={cfg} set={set} dirty={dirty} guardar={guardar} />
        : sub === "metas" ? <ProyeccionMetas base={base} res={resMetas} nombres={nombres} /> : (<>
      {sinIng && <div className="gx-note amber">No hay ingresos cargados para proyectar. Cargá tu sueldo en Plan → Sueldos.</div>}

      <div className="gx-cols gx-sum">
        <div className="gx-card gx-hero">
          <h2>Ahorro apartado promedio</h2>
          <div className="gx-big">{prom.toFixed(0)}%</div>
          <div className="gx-sub">Meta {cfg.metaAhorro}% · {bajo === 0 ? "llegás todos los meses" : `${bajo} de ${meses.length} meses por debajo`}</div>
          <div className="gx-bar" style={{ marginTop: 12 }}><i style={{ width: `${Math.min(100, (prom / Math.max(1, cfg.metaAhorro)) * 100)}%` }} /></div>
        </div>
        <div className="gx-card">
          <h2>En {horizonte} meses</h2>
          <div className="gx-row"><span className="gx-grow gx-mute">Ahorro planificado (reservas incluidas)</span><b className="gx-num">{arsK(totalAportes)}</b></div>
          <div className="gx-row" style={{ marginTop: 8 }}><span className="gx-grow gx-mute">Libre acumulado</span><b className="gx-num">{arsK(meses[meses.length - 1]?.acumulado ?? 0)}</b></div>
          {falta > 0 && <div className="gx-row" style={{ marginTop: 8 }}><span className="gx-grow gx-mute">Falta apartar para la meta</span><b className="gx-num">{arsK(falta)}{noAlcanza > 0 ? ` · ${noAlcanza} meses no alcanza` : ""}</b></div>}
          {peor && <div className="gx-row" style={{ marginTop: 8 }}><span className="gx-grow gx-mute">Mes más ajustado</span><b className="gx-num">{mesLbl(peor)} · {ars(peor.libre)}</b></div>}
        </div>
      </div>

      {fondo && sug && (
        <div className="gx-card">
          <h2>Fondo de Emergencia</h2>
          <div className="gx-row"><b className="gx-num">{ars(fondo.acumulado)}</b><span className="gx-mute gx-grow">de {ars(fondo.objetivo)}</span>
            <span className="gx-tag">{fondo.objetivo > 0 ? Math.round((fondo.acumulado / fondo.objetivo) * 100) : 0}%</span></div>
          <div className="gx-bar" style={{ margin: "10px 0" }}><i style={{ width: `${fondo.objetivo > 0 ? Math.min(100, (fondo.acumulado / fondo.objetivo) * 100) : 0}%` }} /></div>
          <div className="gx-note">
            {sug.mesLlegada === -1 ? "Ya llegaste al objetivo."
              : sug.mesLlegada !== null
                ? <>Mandando lo sugerido (lo que falta para el {cfg.metaAhorro}%, sin pasarte de lo libre) lo completás en <b style={{ textTransform: "capitalize" }}>{nombreMes(meses[sug.mesLlegada].mes)} {meses[sug.mesLlegada].anio}</b>.</>
                : <>Con lo sugerido llegás a {ars(sug.acumulado[sug.acumulado.length - 1] ?? fondo.acumulado)} en {horizonte} meses ({Math.round(((sug.acumulado[sug.acumulado.length - 1] ?? fondo.acumulado) / Math.max(1, fondo.objetivo)) * 100)}%): no se completa dentro del horizonte.</>}
          </div>
          <div className="gx-mute" style={{ fontSize: 12 }}>Es una sugerencia sobre la proyección: el monto de cada mes aparece en «Mes a mes». Para que cuente en tu ahorro real, registrá el depósito en Ahorro.</div>
        </div>)}

      <div className="gx-card">
        <h2>Cómo se reparte cada mes</h2>
        <StackedBars data={barrasPlan(meses, meses.map((m) => m.libre), meses.map((m) => m.aportes))} />
      </div>

      <div className="gx-card">
        <h2>Mes a mes</h2>
        {meses.map((m) => {
          const ok = m.tasaAhorro >= cfg.metaAhorro;
          return (
            <div className="gx-plan-row" key={`${m.anio}-${m.mes}`}>
              <div className="gx-row">
                <b className="gx-grow" style={{ textTransform: "capitalize" }}>{nombreMes(m.mes)} {m.anio}{m.ingresoReal ? "" : " ·est."}</b>
                <span className={`gx-tag ${ok ? "green" : "amber"}`}>ahorro {m.tasaAhorro.toFixed(0)}%</span>
                <b className="gx-num" style={{ minWidth: 96, textAlign: "right", color: m.libre < 0 ? "var(--g-rose)" : undefined }}>{ars(m.libre)}</b>
              </div>
              <div className="gx-stack" title="gastos / ahorro / libre vs ingresos">
                <i style={{ width: `${(m.gastos / maxBar) * 100}%`, background: "var(--g-amber)" }} />
                <i style={{ width: `${(m.aportes / maxBar) * 100}%`, background: "var(--g-teal-2)" }} />
              </div>
              <div className="gx-mute gx-plan-det">
                Ingresos {arsK(m.ingresos)} · Fijos {arsK(m.fijos)} · Cuotas {arsK(m.cuotas)} · Variables {arsK(m.variables)}
                {m.eventos > 0 && <> · <b style={{ color: "var(--g-ink)" }}>Eventos {arsK(m.eventos)}</b></>} · Ahorro {arsK(m.aportes)}
                {sug && sug.envio[meses.indexOf(m)] > 0 && <> · <b style={{ color: "var(--g-teal)" }}>mandá {arsK(sug.envio[meses.indexOf(m)])} al fondo</b></>}
                {m.faltaMeta > 0 && <> · <b style={{ color: m.libre >= m.faltaMeta ? "var(--g-teal)" : "var(--g-rose)" }}>faltan {arsK(m.faltaMeta)} para la meta{m.libre >= m.faltaMeta ? " (te alcanza)" : " (no alcanza)"}</b></>}
              </div>
            </div>);
        })}
        <div className="gx-mute" style={{ marginTop: 10, fontSize: 12 }}>
          <span className="gx-dotkey" style={{ background: "var(--g-amber)" }} /> gastos <span className="gx-dotkey" style={{ background: "var(--g-teal-2)" }} /> ahorro · el resto de la barra es lo libre. “est.” = sueldo estimado con tus ajustes.
        </div>
      </div>

      <div className="gx-card">
        <div className="gx-row"><h2 className="gx-grow" style={{ margin: 0 }}>Supuestos</h2>
          <button className="gx-tag" onClick={() => setEdit((e) => !e)}>{edit ? "Cerrar" : "Editar"}</button></div>
        {!edit && <div className="gx-mute" style={{ marginTop: 8 }}>
          Inflación {cfg.inflacion}%/mes · Meta de ahorro {cfg.metaAhorro}% · {cfg.ajustes.length} ajustes de sueldo · {cfg.eventos.length} eventos · {cfg.aportes.length} aportes
        </div>}
        {edit && <Editor cfg={cfg} set={set} dirty={dirty} guardar={guardar} />}
      </div>
      </>)}
    </>
  );
}

function Editor({ cfg, set, dirty, guardar }: { cfg: PlanConfig; set: (p: Partial<PlanConfig>) => void; dirty: boolean; guardar: () => void }) {
  const num = (v: string) => Number(v.replace(",", ".")) || 0;
  const lista = (tipo: "eventos" | "aportes", titulo: string) => {
    const items = cfg[tipo];
    const upd = (id: string, patch: Partial<PlanItem>) => set({ [tipo]: items.map((i) => (i.id === id ? { ...i, ...patch } : i)) } as Partial<PlanConfig>);
    return (
      <>
        <div className="gx-lbl">{titulo}</div>
        {items.map((i) => (
          <div className="gx-edit-row" key={i.id}>
            <input className="gx-field" value={i.nombre} onChange={(e) => upd(i.id, { nombre: e.target.value })} placeholder="Nombre" />
            <input className="gx-field" inputMode="decimal" value={i.monto} onChange={(e) => upd(i.id, { monto: num(e.target.value) })} />
            <select className="gx-field" value={i.moneda} onChange={(e) => upd(i.id, { moneda: e.target.value as "ARS" | "USD" })}><option>ARS</option><option>USD</option></select>
            <input className="gx-field" type="month" value={`${i.desde.anio}-${String(i.desde.mes).padStart(2, "0")}`}
              onChange={(e) => { const [a, m] = e.target.value.split("-").map(Number); if (a && m) upd(i.id, { desde: { anio: a, mes: m } }); }} />
            <input className="gx-field" type="month" value={i.hasta ? `${i.hasta.anio}-${String(i.hasta.mes).padStart(2, "0")}` : ""}
              onChange={(e) => { const [a, m] = e.target.value.split("-").map(Number); upd(i.id, { hasta: a && m ? { anio: a, mes: m } : null }); }} />
            <button className="gx-chip" onClick={() => set({ [tipo]: items.filter((x) => x.id !== i.id) } as Partial<PlanConfig>)}>✕</button>
          </div>))}
        <button className="gx-chip" onClick={() => { const n = new Date(); set({ [tipo]: [...items, { id: newId(), nombre: "", monto: 0, moneda: "ARS", desde: { anio: n.getFullYear(), mes: n.getMonth() + 1 }, hasta: null }] } as Partial<PlanConfig>); }}>+ Agregar</button>
        <div className="gx-mute" style={{ fontSize: 12, marginTop: 4 }}>Columnas: nombre · monto por mes · moneda · desde · hasta (vacío = sin fin)</div>
      </>
    );
  };
  return (
    <div style={{ marginTop: 8 }}>
      <div className="gx-edit-row">
        <div><div className="gx-lbl">Inflación mensual %</div><input className="gx-field" inputMode="decimal" value={cfg.inflacion} onChange={(e) => set({ inflacion: num(e.target.value) })} /></div>
        <div><div className="gx-lbl">Meta de ahorro %</div><input className="gx-field" inputMode="decimal" value={cfg.metaAhorro} onChange={(e) => set({ metaAhorro: num(e.target.value) })} /></div>
      </div>
      <div className="gx-lbl">Ajustes de sueldo (mes del año · %)</div>
      {cfg.ajustes.map((a, idx) => (
        <div className="gx-edit-row" key={idx}>
          <input className="gx-field" inputMode="numeric" value={a.mes} onChange={(e) => set({ ajustes: cfg.ajustes.map((x, j) => (j === idx ? { ...x, mes: Math.min(12, Math.max(1, num(e.target.value))) } : x)) })} />
          <input className="gx-field" inputMode="decimal" value={a.pct} onChange={(e) => set({ ajustes: cfg.ajustes.map((x, j) => (j === idx ? { ...x, pct: num(e.target.value) } : x)) })} />
          <button className="gx-chip" onClick={() => set({ ajustes: cfg.ajustes.filter((_, j) => j !== idx) })}>✕</button>
        </div>))}
      <button className="gx-chip" onClick={() => set({ ajustes: [...cfg.ajustes, { mes: 1, pct: 0 }] })}>+ Agregar ajuste</button>
      {lista("eventos", "Gastos extra (facultad, matrícula, etc.)")}
      {lista("aportes", "Ahorro planificado (reservas, vivienda, jubilación)")}
      <button className="gx-btn" disabled={!dirty} onClick={guardar}>Guardar supuestos</button>
    </div>
  );
}
