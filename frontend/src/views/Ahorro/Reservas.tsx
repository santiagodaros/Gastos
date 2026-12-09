import { useEffect, useMemo, useState } from "react";
import { metasApi, planApi, type MetaAhorro } from "../../api_client";
import { cicloDe, hoyISO, nombreMes } from "../../lib/ciclo";
import { CONFIG_VACIA, RESERVAS_VACIAS, proyectarReservas, type PlanConfig, type ReservasCfg } from "../../lib/plan";
import { ars, arsK } from "../../components/gx/format";
import { useToast } from "../../components/Toast";

const newId = () => Math.random().toString(36).slice(2, 9);
const ym = (m: { anio: number; mes: number }) => `${m.anio}-${String(m.mes).padStart(2, "0")}`;

export default function Reservas() {
  const toast = useToast();
  const [metas, setMetas] = useState<MetaAhorro[]>([]);
  const [cfg, setCfg] = useState<PlanConfig>(CONFIG_VACIA);
  const [ready, setReady] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [mov, setMov] = useState<{ meta: MetaAhorro; retiro: boolean } | null>(null);

  const cargar = () => Promise.all([metasApi.list(), planApi.getConfig()]).then(([m, c]) => { setMetas(m.filter((x) => x.activa)); setCfg(c); setReady(true); });
  useEffect(() => { cargar().catch(() => setReady(true)); }, []);

  const rc: ReservasCfg = { ...RESERVAS_VACIAS, ...(cfg.reservas ?? {}) };
  const setRc = (patch: Partial<ReservasCfg>) => { setCfg({ ...cfg, reservas: { ...rc, ...patch } }); setDirty(true); };
  const inicio = useMemo(() => cicloDe(new Date()), []);
  const reservas = metas.filter((m) => rc.metaIds.includes(m.id) && m.moneda === "ARS");
  const proy = useMemo(() => proyectarReservas(metas.filter((m) => m.moneda === "ARS"), cfg, inicio, 12), [metas, cfg, inicio]);
  const asignado = reservas.reduce((s, m) => s + m.acumulado, 0);
  const diferencia = rc.fciSaldo - asignado;

  async function guardar() {
    try { await planApi.saveConfig({ ...cfg, reservas: rc }); setDirty(false); toast.success("Guardado"); }
    catch (e) { toast.error(e instanceof Error ? e.message : "No se pudo guardar (¿corriste supabase/plan.sql?)"); }
  }
  async function mover(meta: MetaAhorro, monto: number, retiro: boolean, fecha: string) {
    if (retiro && monto > meta.acumulado) { toast.error("No podés retirar más que el acumulado de la reserva"); return; }
    try { await metasApi.depositar(meta.id, retiro ? -monto : monto, fecha); toast.success(retiro ? "Retiro registrado" : "Depósito registrado"); setMov(null); await cargar(); }
    catch (e) { toast.error(e instanceof Error ? e.message : "No se pudo registrar"); }
  }

  if (!ready) return <div className="gx-empty">Cargando…</div>;
  const candidatas = metas.filter((m) => m.moneda === "ARS");

  return (
    <>
      <div className="gx-card">
        <h2>Tu {rc.fciNombre || "FCI"}</h2>
        <div className="gx-edit-row">
          <div><div className="gx-lbl">Nombre del fondo</div><input className="gx-field" value={rc.fciNombre} onChange={(e) => setRc({ fciNombre: e.target.value })} /></div>
          <div><div className="gx-lbl">Saldo real hoy</div><input className="gx-field" inputMode="decimal" value={rc.fciSaldo || ""} placeholder="Lo que ves en tu broker"
            onChange={(e) => setRc({ fciSaldo: Number(e.target.value.replace(/\./g, "").replace(",", ".")) || 0, fciFecha: hoyISO() })} /></div>
        </div>
        <div className="gx-row" style={{ marginTop: 4 }}><span className="gx-grow gx-mute">Repartido entre reservas</span><b className="gx-num">{ars(asignado)}</b></div>
        {rc.fciSaldo > 0 && (
          <div className={`gx-note ${diferencia < -1 ? "amber" : ""}`} style={{ marginTop: 8 }}>
            {Math.abs(diferencia) < 1 ? "Cuadra justo: todo el fondo está asignado a una reserva."
              : diferencia > 0 ? <>Te sobran <b>{ars(diferencia)}</b> sin asignar (rendimientos o plata sin repartir). Podés depositarlos en la reserva que quieras.</>
              : <>Las reservas suman <b>{ars(-diferencia)}</b> más de lo que hay en el fondo: revisá depósitos o retiros sin registrar.</>}
            {rc.fciFecha && <> · saldo al {rc.fciFecha.split("-").reverse().join("/")}</>}
          </div>)}
        <div className="gx-lbl">Qué reservas viven en este fondo</div>
        <div className="gx-chips" style={{ marginTop: 6 }}>
          {candidatas.length === 0 && <span className="gx-mute">No hay metas en pesos todavía (creálas en Metas).</span>}
          {candidatas.map((m) => (
            <button key={m.id} className={`gx-chip ${rc.metaIds.includes(m.id) ? "on" : ""}`}
              onClick={() => setRc({ metaIds: rc.metaIds.includes(m.id) ? rc.metaIds.filter((x) => x !== m.id) : [...rc.metaIds, m.id] })}>{m.nombre}</button>))}
        </div>
        <button className="gx-btn" disabled={!dirty} onClick={guardar}>Guardar</button>
      </div>

      {reservas.length > 0 && (
        <div className="gx-card">
          <h2>Reservas</h2>
          {reservas.map((m) => {
            const p = m.objetivo > 0 ? Math.min(100, (m.acumulado / m.objetivo) * 100) : 0;
            return (
              <div className="gx-sobre" key={m.id}>
                <div className="gx-row"><b className="gx-grow">{m.nombre}</b><span className="gx-num">{ars(m.acumulado)}</span>{m.objetivo > 0 && <span className="gx-mute">/ {ars(m.objetivo)}</span>}</div>
                {m.objetivo > 0 && <div className="gx-bar" style={{ marginTop: 8 }}><i style={{ width: `${p}%` }} /></div>}
                <div className="gx-row" style={{ marginTop: 8 }}>
                  <span className="gx-mute gx-grow">{m.aporte_mensual > 0 ? `Aporte ${ars(m.aporte_mensual)}/mes` : "Sin aporte mensual"}</span>
                  <button className="gx-chip" onClick={() => setMov({ meta: m, retiro: false })}>+ Depositar</button>
                  <button className="gx-chip" onClick={() => setMov({ meta: m, retiro: true })}>− Retirar</button>
                </div>
              </div>);
          })}
        </div>)}

      {reservas.length > 0 && (
        <div className="gx-card">
          <h2>Cómo evoluciona (12 meses)</h2>
          <div style={{ overflowX: "auto" }}>
            <table className="gx-tbl">
              <thead><tr><th />{proy.labels.map((l) => <th key={ym(l)} style={{ textTransform: "capitalize" }}>{nombreMes(l.mes).slice(0, 3)} {String(l.anio).slice(2)}</th>)}</tr></thead>
              <tbody>
                {proy.filas.map((f) => (
                  <tr key={f.metaId}><th>{f.nombre}</th>{f.saldos.map((x, i) => <td key={i} style={{ color: x < 0 ? "var(--g-rose)" : undefined, fontWeight: x < 0 ? 700 : undefined }}>{arsK(x)}</td>)}</tr>))}
                <tr className="gx-tbl-total"><th>Total en el fondo</th>{proy.total.map((x, i) => <td key={i}>{arsK(x)}</td>)}</tr>
              </tbody>
            </table>
          </div>
          {proy.filas.filter((f) => f.primerNegativo !== null).map((f) => (
            <div className="gx-note amber" key={f.metaId}>⚠️ <b>{f.nombre}</b> se queda sin plata en <b style={{ textTransform: "capitalize" }}>{nombreMes(proy.labels[f.primerNegativo!].mes)} {proy.labels[f.primerNegativo!].anio}</b>: los retiros planificados superan lo ahorrado.</div>))}
          <div className="gx-mute" style={{ fontSize: 12, marginTop: 8 }}>Suma lo que tenés hoy más los aportes de «Plan → Supuestos → Ahorro planificado» (mismo nombre que la reserva) y resta los retiros de abajo.</div>
        </div>)}

      {reservas.length > 0 && (
        <div className="gx-card">
          <h2>Retiros planificados (ej: matrícula)</h2>
          {rc.retiros.map((r) => {
            const upd = (patch: Partial<typeof r>) => setRc({ retiros: rc.retiros.map((x) => (x.id === r.id ? { ...x, ...patch } : x)) });
            return (
              <div className="gx-edit-row" key={r.id}>
                <input className="gx-field" value={r.nombre} placeholder="Qué pagás" onChange={(e) => upd({ nombre: e.target.value })} />
                <input className="gx-field" inputMode="decimal" value={r.monto} onChange={(e) => upd({ monto: Number(e.target.value.replace(",", ".")) || 0 })} />
                <select className="gx-field" value={r.metaId} onChange={(e) => upd({ metaId: Number(e.target.value) })}>{reservas.map((m) => <option key={m.id} value={m.id}>{m.nombre}</option>)}</select>
                <input className="gx-field" type="month" value={ym(r.en)} onChange={(e) => { const [a, m] = e.target.value.split("-").map(Number); if (a && m) upd({ en: { anio: a, mes: m } }); }} />
                <button className="gx-chip" onClick={() => setRc({ retiros: rc.retiros.filter((x) => x.id !== r.id) })}>✕</button>
              </div>);
          })}
          <button className="gx-chip" onClick={() => setRc({ retiros: [...rc.retiros, { id: newId(), metaId: reservas[0].id, nombre: "", monto: 0, en: { anio: inicio.anio, mes: inicio.mes } }] })}>+ Agregar retiro</button>
          <div className="gx-mute" style={{ fontSize: 12, marginTop: 6 }}>Columnas: qué · monto · de qué reserva sale · mes. Es una proyección: para que cuente de verdad, registrá el retiro cuando lo hagas.</div>
          <button className="gx-btn" disabled={!dirty} onClick={guardar}>Guardar</button>
        </div>)}

      {mov && <MovSheet meta={mov.meta} retiro={mov.retiro} onClose={() => setMov(null)} onOk={mover} />}
    </>
  );
}

function MovSheet({ meta, retiro, onClose, onOk }: { meta: MetaAhorro; retiro: boolean; onClose: () => void; onOk: (m: MetaAhorro, monto: number, retiro: boolean, fecha: string) => void }) {
  const [txt, setTxt] = useState(""); const [fecha, setFecha] = useState(hoyISO());
  const monto = Number(txt.replace(/\./g, "").replace(",", ".")) || 0;
  return (
    <div className="gx-sheet-bg" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="gx-sheet">
        <h3>{retiro ? "Retirar de" : "Depositar en"} {meta.nombre}</h3>
        <input className="gx-amount" autoFocus inputMode="decimal" placeholder="Monto" value={txt} onChange={(e) => setTxt(e.target.value)} />
        <div className="gx-mute" style={{ marginTop: 6 }}>Acumulado hoy: {ars(meta.acumulado)}</div>
        <div className="gx-lbl">Fecha</div>
        <input className="gx-field" type="date" value={fecha} onChange={(e) => setFecha(e.target.value || hoyISO())} />
        <button className="gx-btn" disabled={monto <= 0} onClick={() => onOk(meta, monto, retiro, fecha)}>{retiro ? "Retirar" : "Depositar"}</button>
      </div>
    </div>
  );
}
