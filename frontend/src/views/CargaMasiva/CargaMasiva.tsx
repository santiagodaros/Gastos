import { useState } from "react";
import { ejecutar, planificar, type CargaJSON, type Plan } from "../../lib/cargaMasiva";
import { useToast } from "../../components/Toast";
import type { GxData } from "../../components/gx/useGx";

export default function CargaMasiva({ gx }: { gx: GxData }) {
  const toast = useToast();
  const [txt, setTxt] = useState("");
  const [plan, setPlan] = useState<Plan | null>(null);
  const [busy, setBusy] = useState(false);
  const [avance, setAvance] = useState("");
  const [res, setRes] = useState<{ ok: number; errores: string[] } | null>(null);

  async function analizar() {
    setRes(null);
    let j: CargaJSON;
    try { j = JSON.parse(txt) as CargaJSON; } catch { toast.error("El JSON no es válido"); return; }
    setBusy(true);
    try { setPlan(await planificar(j)); } catch (e) { toast.error(e instanceof Error ? e.message : "No se pudo analizar"); }
    setBusy(false);
  }
  async function aplicar() {
    if (!plan) return; setBusy(true);
    const r = await ejecutar(plan, (i, t, op) => setAvance(`${i + 1}/${t} · ${op.grupo}`));
    setRes(r); setPlan(null); setBusy(false); setAvance(""); gx.reload();
    if (!r.errores.length) setTxt("");
  }
  const grupos = plan ? [...new Set(plan.ops.map((o) => o.grupo))] : [];

  return (
    <>
      <div className="gx-top"><h1>Carga masiva</h1></div>
      <div className="gx-card">
        <div className="gx-mute" style={{ fontSize: 13, marginBottom: 8 }}>Pegá el JSON de carga. Primero lo analizo y te muestro qué haría (sin tocar nada); recién ahí confirmás. Lo que ya existe (mismo día, nombre y monto) se omite.</div>
        <textarea className="gx-field" rows={10} value={txt} onChange={(e) => { setTxt(e.target.value); setPlan(null); }} style={{ width: "100%", fontFamily: "monospace", fontSize: 12 }} placeholder='{ "gastos": [ ... ] }' />
        <button className="gx-btn" disabled={!txt.trim() || busy} onClick={analizar}>{busy && !plan ? "Analizando…" : "Analizar"}</button>
      </div>

      {plan && (
        <div className="gx-card">
          <h2>Qué voy a hacer</h2>
          {plan.ops.length === 0 && <div className="gx-mute">Nada para cargar: todo estaba ya en la app.</div>}
          {grupos.map((g) => (
            <details key={g} style={{ padding: "6px 0", borderTop: "1px solid var(--g-line)" }}>
              <summary><b>{g}</b> · {plan.ops.filter((o) => o.grupo === g).length}</summary>
              {plan.ops.filter((o) => o.grupo === g).map((o, i) => <div key={i} className="gx-mute" style={{ fontSize: 12, padding: "2px 0" }}>{o.desc}</div>)}
            </details>))}
          {plan.avisos.map((a, i) => <div key={i} className="gx-note amber">{a}</div>)}
          {plan.omitidos.length > 0 && <details style={{ marginTop: 8 }}><summary className="gx-mute">{plan.omitidos.length} omitidos (ya estaban)</summary>{plan.omitidos.map((o, i) => <div key={i} className="gx-mute" style={{ fontSize: 12 }}>{o}</div>)}</details>}
          <button className="gx-btn" disabled={busy || plan.ops.length === 0} onClick={aplicar} style={{ marginTop: 10 }}>{busy ? `Cargando ${avance}…` : `Aplicar ${plan.ops.length} cambios`}</button>
        </div>)}

      {res && (
        <div className="gx-card">
          <h2>Resultado</h2>
          <div>✅ {res.ok} cambios aplicados.</div>
          {res.errores.map((e, i) => <div key={i} className="gx-note amber">{e}</div>)}
          {res.errores.length > 0 && <div className="gx-mute" style={{ fontSize: 12 }}>Lo que falló no se aplicó; podés volver a pegar el mismo JSON: lo ya cargado se omite.</div>}
        </div>)}
    </>
  );
}
