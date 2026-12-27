import { useState } from "react";
import type { MetaAhorro } from "../../api_client";
import type { MetaPlanCfg, PlanConfig, RetiroPlan, Tramo } from "../../lib/plan";
import { nombreMes } from "../../lib/ciclo";
import { useToast } from "../../components/Toast";

const newId = () => Math.random().toString(36).slice(2, 9);
const num = (v: string) => Number(v.replace(",", ".")) || 0;
const ym = (m?: { anio: number; mes: number } | null) => (m ? `${m.anio}-${String(m.mes).padStart(2, "0")}` : "");
const parseYm = (v: string) => { const [a, m] = v.split("-").map(Number); return a && m ? { anio: a, mes: m } : null; };
const hoy = () => { const n = new Date(); return { anio: n.getFullYear(), mes: n.getMonth() + 1 }; };

/** Formato del JSON importable. Las metas se emparejan por nombre (sin mayúsculas ni tildes). */
interface ImportMeta { meta: string; tramos?: Omit<Tramo, "id">[]; retiros?: Omit<RetiroPlan, "id">[] }
interface ImportPlan { tcUsd?: number; aguinaldo?: { meses: number[]; pct: number }; excedenteOrden?: string[]; metas: ImportMeta[] }
const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

export default function AportesMetas({ metas, cfg, set, dirty, guardar }: {
  metas: MetaAhorro[]; cfg: PlanConfig; set: (p: Partial<PlanConfig>) => void; dirty: boolean; guardar: () => void;
}) {
  const toast = useToast();
  const [txt, setTxt] = useState("");
  const [imp, setImp] = useState(false);
  const plan = cfg.metasPlan ?? {};
  const get = (id: number): MetaPlanCfg => plan[String(id)] ?? { tramos: [], retiros: [] };
  const put = (id: number, v: MetaPlanCfg) => set({ metasPlan: { ...plan, [String(id)]: v } });

  function importar() {
    try {
      const j = JSON.parse(txt) as ImportPlan;
      const out: Record<string, MetaPlanCfg> = { ...plan };
      const faltan: string[] = [];
      for (const x of j.metas ?? []) {
        const m = metas.find((y) => norm(y.nombre) === norm(x.meta)) ?? metas.find((y) => norm(y.nombre).includes(norm(x.meta)));
        if (!m) { faltan.push(x.meta); continue; }
        out[String(m.id)] = {
          tramos: (x.tramos ?? []).map((t) => ({ ...t, id: newId() })),
          retiros: (x.retiros ?? []).map((r) => ({ ...r, id: newId() })),
        };
      }
      const orden = (j.excedenteOrden ?? []).map((n) => metas.find((y) => norm(y.nombre) === norm(n))?.id).filter((v): v is number => !!v);
      set({ metasPlan: out, ...(j.tcUsd ? { tcUsd: j.tcUsd } : {}), ...(j.aguinaldo ? { aguinaldo: j.aguinaldo } : {}), ...(orden.length ? { excedenteOrden: orden } : {}) });
      setTxt(""); setImp(false);
      toast.success(faltan.length ? `Importado. No encontré: ${faltan.join(", ")}` : "Plan importado: revisalo y guardá");
    } catch { toast.error("El JSON no es válido"); }
  }

  const tr = (id: number, mon: string, t: Tramo) => {
    const c = get(id);
    const upd = (patch: Partial<Tramo>) => put(id, { ...c, tramos: c.tramos.map((x) => (x.id === t.id ? { ...x, ...patch } : x)) });
    return (
      <div className="gx-edit-row" key={t.id}>
        <select className="gx-field" value={t.tipo} onChange={(e) => upd({ tipo: e.target.value as Tramo["tipo"] })}>
          <option value="fijo">Fijo por mes</option><option value="unico">Único</option><option value="excedente">Excedente</option></select>
        {t.tipo !== "excedente" && <input className="gx-field" inputMode="decimal" value={t.monto} onChange={(e) => upd({ monto: num(e.target.value) })} />}
        {t.tipo !== "excedente" && <select className="gx-field" value={t.moneda} onChange={(e) => upd({ moneda: e.target.value as "ARS" | "USD" })}><option>ARS</option><option>USD</option></select>}
        {t.tipo === "excedente" && <select className="gx-field" value={t.fuente ?? "libre"} onChange={(e) => upd({ fuente: e.target.value as "libre" | "extras" })}>
          <option value="libre">Todo lo libre</option><option value="extras">Solo lo que sobre de extras</option></select>}
        <label className="gx-mini"><span>{t.tipo === "unico" ? "Mes" : "Desde"}</span><input className="gx-field" type="month" value={ym(t.desde)} onChange={(e) => { const v = parseYm(e.target.value); if (v) upd({ desde: v }); }} /></label>
        {t.tipo !== "unico" && <label className="gx-mini"><span>Hasta</span><input className="gx-field" type="month" value={ym(t.hasta)} onChange={(e) => upd({ hasta: parseYm(e.target.value) })} /></label>}
        <label className="gx-mute" style={{ fontSize: 12 }}><input type="checkbox" checked={!!t.hastaObjetivo} onChange={(e) => upd({ hastaObjetivo: e.target.checked })} /> hasta completar</label>
        <button className="gx-chip" onClick={() => put(id, { ...c, tramos: c.tramos.filter((x) => x.id !== t.id) })}>✕</button>
        <span style={{ display: "none" }}>{mon}</span>
      </div>);
  };

  return (
    <>
      <div className="gx-card">
        <h2>Supuestos del plan</h2>
        <div className="gx-edit-row">
          <div><div className="gx-lbl">Dólar de referencia (venta del banco)</div><input className="gx-field" inputMode="decimal" value={cfg.tcUsd ?? ""} placeholder="dólar de hoy" onChange={(e) => set({ tcUsd: num(e.target.value) || undefined })} /></div>
          <div><div className="gx-lbl">Aguinaldo: meses</div><input className="gx-field" value={(cfg.aguinaldo?.meses ?? []).join(",")} placeholder="6,12"
            onChange={(e) => set({ aguinaldo: { meses: e.target.value.split(",").map(Number).filter((n) => n >= 1 && n <= 12), pct: cfg.aguinaldo?.pct ?? 50 } })} /></div>
          <div><div className="gx-lbl">% del sueldo</div><input className="gx-field" inputMode="decimal" value={cfg.aguinaldo?.pct ?? 50}
            onChange={(e) => set({ aguinaldo: { meses: cfg.aguinaldo?.meses ?? [6, 12], pct: num(e.target.value) } })} /></div>
        </div>
        <div className="gx-mute" style={{ fontSize: 12 }}>Inflación de gastos ({cfg.inflacion}%/mes) y ajustes de sueldo por IPC se editan en Proyección → Supuestos. El aguinaldo estimado solo se usa si no cargaste un ingreso extra ese mes.</div>
        <div className="gx-lbl" style={{ marginTop: 8 }}>Orden del excedente (la primera se llena primero; lo que sobra pasa a las siguientes)</div>
        <div className="gx-chips">
          {(cfg.excedenteOrden ?? []).map((id, i) => (
            <button key={id} className="gx-chip on" onClick={() => set({ excedenteOrden: (cfg.excedenteOrden ?? []).filter((x) => x !== id) })}>{i + 1}. {metas.find((m) => m.id === id)?.nombre ?? id} ✕</button>))}
          {metas.filter((m) => !(cfg.excedenteOrden ?? []).includes(m.id)).map((m) => (
            <button key={m.id} className="gx-chip" onClick={() => set({ excedenteOrden: [...(cfg.excedenteOrden ?? []), m.id] })}>+ {m.nombre}</button>))}
        </div>
      </div>

      {metas.map((m) => {
        const c = get(m.id);
        return (
          <div className="gx-card" key={m.id}>
            <div className="gx-row"><h2 className="gx-grow" style={{ margin: 0 }}>{m.nombre}</h2><span className="gx-tag">{m.moneda}</span></div>
            <div className="gx-mute" style={{ fontSize: 12, margin: "4px 0 8px" }}>
              Objetivo {m.objetivo.toLocaleString("es-AR")} · Hoy {m.acumulado.toLocaleString("es-AR")} · TNA {m.tasa_rendimiento}%
            </div>
            <div className="gx-lbl">Aportes (tipo · monto · moneda · desde · hasta)</div>
            {c.tramos.map((t) => tr(m.id, m.moneda, t))}
            <button className="gx-chip" onClick={() => put(m.id, { ...c, tramos: [...c.tramos, { id: newId(), tipo: "fijo", monto: 0, moneda: m.moneda === "USD" ? "USD" : "ARS", desde: hoy(), hasta: null }] })}>+ Aporte</button>
            <div className="gx-lbl" style={{ marginTop: 8 }}>Retiros planificados (monto · mes · motivo)</div>
            {c.retiros.map((r) => {
              const upd = (patch: Partial<RetiroPlan>) => put(m.id, { ...c, retiros: c.retiros.map((x) => (x.id === r.id ? { ...x, ...patch } : x)) });
              return (
                <div className="gx-edit-row" key={r.id}>
                  <input className="gx-field" inputMode="decimal" value={r.monto} onChange={(e) => upd({ monto: num(e.target.value) })} />
                  <label className="gx-mini"><span>Mes</span><input className="gx-field" type="month" value={ym(r.en)} onChange={(e) => { const v = parseYm(e.target.value); if (v) upd({ en: v }); }} /></label>
                  <input className="gx-field" value={r.motivo} placeholder="Motivo" onChange={(e) => upd({ motivo: e.target.value })} />
                  <button className="gx-chip" onClick={() => put(m.id, { ...c, retiros: c.retiros.filter((x) => x.id !== r.id) })}>✕</button>
                </div>);
            })}
            <button className="gx-chip" onClick={() => put(m.id, { ...c, retiros: [...c.retiros, { id: newId(), monto: 0, en: hoy(), motivo: "" }] })}>+ Retiro</button>
          </div>);
      })}

      <div className="gx-card">
        <div className="gx-row"><h2 className="gx-grow" style={{ margin: 0 }}>Importar plan (JSON)</h2>
          <button className="gx-tag" onClick={() => setImp((v) => !v)}>{imp ? "Cerrar" : "Abrir"}</button></div>
        {imp && <>
          <div className="gx-mute" style={{ fontSize: 12, margin: "6px 0" }}>Pegá el JSON: las metas se emparejan por nombre ({nombreMes(1)}…). Reemplaza el plan de las metas que nombre.</div>
          <textarea className="gx-field" rows={8} value={txt} onChange={(e) => setTxt(e.target.value)} style={{ width: "100%" }} />
          <button className="gx-btn" disabled={!txt.trim()} onClick={importar}>Importar</button></>}
      </div>
      <button className="gx-btn" disabled={!dirty} onClick={guardar}>Guardar plan</button>
    </>
  );
}
