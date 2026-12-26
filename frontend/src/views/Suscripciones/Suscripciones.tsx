import { useEffect, useMemo, useState } from "react";
import { planApi } from "../../api_client";
import { getActiveFijosForMonth } from "../../lib/finance";
import { cicloDe, nombreMes, sumarMes } from "../../lib/ciclo";
import { CONFIG_VACIA, USD_VACIO, type AnualUsd, type PlanConfig, type UsdCfg } from "../../lib/plan";
import { ars, arsK } from "../../components/gx/format";
import { useNav } from "../../lib/nav";
import { useToast } from "../../components/Toast";

type Datos = Awaited<ReturnType<typeof planApi.datos>>;
const usd = (n: number) => "US$" + n.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const newId = () => Math.random().toString(36).slice(2, 9);

export default function Suscripciones() {
  const toast = useToast(); const go = useNav();
  const [datos, setDatos] = useState<Datos | null>(null);
  const [cfg, setCfg] = useState<PlanConfig>(CONFIG_VACIA);
  const [dirty, setDirty] = useState(false);
  const inicio = useMemo(() => cicloDe(new Date()), []);

  useEffect(() => { Promise.all([planApi.datos(), planApi.getConfig()]).then(([d, c]) => { setDatos(d); setCfg(c); }).catch(() => {}); }, []);
  if (!datos) return <div className="gx-empty">Cargando…</div>;

  const uc: UsdCfg = { ...USD_VACIO, ...(cfg.usd ?? {}) };
  const setUc = (patch: Partial<UsdCfg>) => { setCfg({ ...cfg, usd: { ...uc, ...patch } }); setDirty(true); };
  // suscripciones activas hoy y las que arrancan en los próximos 3 meses (ej: ChatGPT desde febrero)
  const porMes = [0, 1, 2, 3].map((k) => { const m = sumarMes(inicio, k); return getActiveFijosForMonth(datos.fijos, m.anio, m.mes).filter((f) => f.moneda === "USD"); });
  const hoyIds = new Set(porMes[0].map((f) => f.grupo_id));
  const subs = [...new Map(porMes.flat().map((f) => [f.grupo_id, f])).values()].sort((a, b) => b.monto - a.monto);
  const desdeDe = (g: number) => { const k = porMes.findIndex((l) => l.some((f) => f.grupo_id === g)); return sumarMes(inicio, k); };
  const mensual = Math.max(...porMes.map((l) => l.reduce((s, f) => s + f.monto, 0)));
  const anualUsd = uc.anuales.reduce((s, a) => s + a.usd, 0);
  const totalAnual = mensual * 12 + anualUsd;
  const ing = datos.ingresos.filter((r) => r.sueldo > 0).sort((a, b) => b.anio * 12 + b.mes - (a.anio * 12 + a.mes))[0];
  const pctSueldo = ing && ing.sueldo > 0 ? ((mensual * datos.dolar) / ing.sueldo) * 100 : 0;

  // cuánto dura la caja en dólares, mes a mes (incluye los pagos anuales)
  let saldo = uc.disponible; let alcanzaHasta: { anio: number; mes: number } | null = null; let hastaFin = true;
  for (let k = 0; k < 36; k++) {
    const m = sumarMes(inicio, k);
    saldo -= mensual + uc.anuales.filter((a) => a.mes === m.mes).reduce((s, a) => s + a.usd, 0);
    if (saldo < 0) { alcanzaHasta = sumarMes(inicio, k - 1); hastaFin = false; break; }
  }
  async function guardar() {
    try { await planApi.saveConfig({ ...cfg, usd: uc }); setDirty(false); toast.success("Guardado"); }
    catch (e) { toast.error(e instanceof Error ? e.message : "No se pudo guardar (¿corriste supabase/plan.sql?)"); }
  }

  return (
    <>
      <div className="gx-top"><h1>Suscripciones en dólares</h1></div>
      <div className="gx-cols">
        <div className="gx-card gx-hero">
          <h2>Por mes</h2>
          <div className="gx-big">{usd(mensual)}</div>
          <div className="gx-sub">≈ {ars(mensual * datos.dolar)} al dólar de {ars(datos.dolar)}{pctSueldo > 0 ? ` · ${pctSueldo.toFixed(1)}% de tu sueldo` : ""}</div>
        </div>
        <div className="gx-card">
          <h2>Por año</h2>
          <div className="gx-big" style={{ fontSize: 30 }}>{usd(totalAnual)}</div>
          <div className="gx-mute" style={{ marginTop: 6 }}>{usd(mensual * 12)} de mensuales{anualUsd > 0 ? ` + ${usd(anualUsd)} de pagos anuales` : ""} · ≈ {arsK(totalAnual * datos.dolar)}</div>
        </div>
      </div>

      <div className="gx-card">
        <div className="gx-row"><h2 className="gx-grow" style={{ margin: 0 }}>Mensuales</h2><button className="gx-tag" onClick={() => go("fijos")}>Editar en Gastos fijos</button></div>
        {subs.length === 0 && <div className="gx-empty">No hay gastos fijos en dólares este mes.<br />Cargalos en Gastos fijos con moneda USD.</div>}
        {subs.map((f) => (
          <div className="gx-sobre" key={f.id}>
            <div className="gx-row"><b className="gx-grow">{f.nombre}{!hoyIds.has(f.grupo_id) && <span className="gx-tag" style={{ marginLeft: 8 }}>desde {nombreMes(desdeDe(f.grupo_id).mes)}</span>}</b><span className="gx-num">{usd(f.monto)}</span><span className="gx-mute" style={{ minWidth: 80, textAlign: "right" }}>{ars(f.monto * datos.dolar)}</span></div>
            <div className="gx-bar" style={{ marginTop: 6 }}><i style={{ width: `${mensual > 0 ? (f.monto / mensual) * 100 : 0}%` }} /></div>
          </div>))}
      </div>

      <div className="gx-card">
        <h2>Pagos anuales</h2>
        {uc.anuales.map((a) => {
          const upd = (patch: Partial<AnualUsd>) => setUc({ anuales: uc.anuales.map((x) => (x.id === a.id ? { ...x, ...patch } : x)) });
          return (
            <div className="gx-edit-row" key={a.id}>
              <input className="gx-field" value={a.nombre} placeholder="Nombre" onChange={(e) => upd({ nombre: e.target.value })} />
              <input className="gx-field" inputMode="decimal" value={a.usd} onChange={(e) => upd({ usd: Number(e.target.value.replace(",", ".")) || 0 })} />
              <select className="gx-field" value={a.mes} onChange={(e) => upd({ mes: Number(e.target.value) })}>{Array.from({ length: 12 }, (_, i) => <option key={i} value={i + 1}>{nombreMes(i + 1)}</option>)}</select>
              <button className="gx-chip" onClick={() => setUc({ anuales: uc.anuales.filter((x) => x.id !== a.id) })}>✕</button>
            </div>);
        })}
        <button className="gx-chip" onClick={() => setUc({ anuales: [...uc.anuales, { id: newId(), nombre: "", usd: 0, mes: inicio.mes }] })}>+ Agregar pago anual</button>
        <div className="gx-mute" style={{ fontSize: 12, marginTop: 6 }}>Columnas: nombre · monto en US$ · mes en que se cobra.</div>
      </div>

      <div className="gx-card">
        <h2>Tu caja en dólares</h2>
        <div className="gx-lbl" style={{ marginTop: 0 }}>Dólares que tenés para pagarlas</div>
        <input className="gx-field" inputMode="decimal" value={uc.disponible || ""} placeholder="Ej: 1500" onChange={(e) => setUc({ disponible: Number(e.target.value.replace(",", ".")) || 0 })} />
        {uc.disponible > 0 && (
          <div className={`gx-note ${hastaFin ? "" : "amber"}`}>
            {hastaFin ? <>Te alcanza para más de 3 años de suscripciones.</>
              : alcanzaHasta && (alcanzaHasta.anio * 12 + alcanzaHasta.mes) >= (inicio.anio * 12 + inicio.mes)
                ? <>Te alcanza hasta <b style={{ textTransform: "capitalize" }}>{nombreMes(alcanzaHasta.mes)} {alcanzaHasta.anio}</b> ({(alcanzaHasta.anio - inicio.anio) * 12 + alcanzaHasta.mes - inicio.mes + 1} meses). Después tendrías que comprar dólares.</>
                : <>No te alcanza ni para este mes: necesitás al menos {usd(mensual)}.</>}
          </div>)}
        <h2 style={{ marginTop: 14 }}>Si el dólar se mueve</h2>
        {[10, 25, 50].map((p) => (
          <div className="gx-row" key={p} style={{ padding: "6px 0", borderTop: "1px solid var(--g-line)" }}>
            <span className="gx-grow">Dólar +{p}%</span><span className="gx-mute">{ars(mensual * datos.dolar * (1 + p / 100))}/mes</span>
            <b className="gx-num">+{arsK(mensual * datos.dolar * (p / 100))}</b>
          </div>))}
        <button className="gx-btn" disabled={!dirty} onClick={guardar}>Guardar</button>
      </div>
    </>
  );
}
