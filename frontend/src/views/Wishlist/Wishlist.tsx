import { useEffect, useMemo, useState } from "react";
import { planApi, wishlistApi, type WishItem, type WishItemCreate } from "../../api_client";
import { cicloDe } from "../../lib/ciclo";
import { CONFIG_VACIA, type PlanConfig } from "../../lib/plan";
import { evaluarWish, type Eval } from "../../lib/wishPlan";
import { nombreMes } from "../../lib/ciclo";
import { ars, arsK, usdC } from "../../components/gx/format";
import { StackedBars } from "../../components/gx/Charts";
import { useToast } from "../../components/Toast";
import type { GxData } from "../../components/gx/useGx";

const num = (v: string) => Number(v.replace(/\./g, "").replace(",", ".")) || 0;
const mesLbl = (c: string | null) => { if (!c) return "sin fecha"; const [y, m] = c.split("-").map(Number); return `${nombreMes(m).slice(0, 3)} ${String(y).slice(2)}`; };
const precioTxt = (w: { precio: number; moneda: string }) => (w.moneda === "USD" ? usdC(w.precio) : ars(w.precio));
const VACIO: WishItemCreate = { nombre: "", precio: 0, moneda: "ARS", prioridad: 5, cuando: null, pago: "contado", cuotas: 1, estado: "pendiente", nota: null, url: null };

export default function Wishlist({ gx }: { gx: GxData }) {
  const toast = useToast();
  const [items, setItems] = useState<WishItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [edit, setEdit] = useState<(WishItemCreate & { id?: number }) | null>(null);
  const [verComprados, setVerComprados] = useState(false);
  const dolar = gx.resumen?.dolar_rate ?? 1000;

  const [datos, setDatos] = useState<Awaited<ReturnType<typeof planApi.datos>> | null>(null);
  const [cfg, setCfg] = useState<PlanConfig>(CONFIG_VACIA);
  useEffect(() => { Promise.all([planApi.datos(), planApi.getConfig()]).then(([d, c]) => { setDatos(d); setCfg(c); }).catch(() => {}); }, []);
  const cargar = () => wishlistApi.list().then(setItems).catch((e) => setError(e instanceof Error ? e.message : "Error"));
  useEffect(() => { cargar(); }, []);

  // cómo pega cada ítem en el plan (aportes y fecha del fondo de emergencia)
  const evals = useMemo(() => {
    const out = new Map<number, Eval>();
    if (!datos || !items || !Object.keys(cfg.metasPlan ?? {}).length) return out;
    const ctx = { plan: { dolar: datos.dolar, ingresos: datos.ingresos, fijos: datos.fijos, cuotas: datos.cuotas, gastosReales: datos.gastosReales, variableBase: datos.variableBase,
      variableMes: datos.variableMes, cfg, extrasIng: datos.extrasIng, pagosMes: datos.pagosMes }, metas: datos.metas, reales: datos.reales, tc: cfg.tcUsd || datos.dolar, inicio: cicloDe(new Date()) };
    for (const w of items.filter((i) => i.estado === "pendiente")) out.set(w.id, evaluarWish(w, ctx));
    return out;
  }, [datos, cfg, items]);

  const pend = useMemo(() => (items ?? []).filter((i) => i.estado === "pendiente"), [items]);
  const comp = useMemo(() => (items ?? []).filter((i) => i.estado === "comprado"), [items]);
  const enArs = (i: WishItem) => (i.moneda === "USD" ? i.precio * dolar : i.precio);
  const totalPend = pend.reduce((s, i) => s + enArs(i), 0);
  const proximo = [...pend].sort((a, b) => (a.cuando ?? "9999").localeCompare(b.cuando ?? "9999") || a.prioridad - b.prioridad)[0];

  // plata por mes objetivo (en ARS)
  const barras = useMemo(() => {
    const m = new Map<string, number>();
    for (const i of pend) { const k = i.cuando?.slice(0, 7) ?? "sin"; m.set(k, (m.get(k) ?? 0) + enArs(i)); }
    return [...m.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => ({ label: k === "sin" ? "sin fecha" : mesLbl(k + "-01"), segs: [{ name: "A comprar", v, color: "#14b8a6" }] }));
  }, [pend, dolar]); // eslint-disable-line react-hooks/exhaustive-deps

  async function guardar() {
    if (!edit?.nombre.trim() || !(edit.precio > 0)) { toast.error("Poné un nombre y un precio"); return; }
    const { id, ...body } = edit;
    try { if (id) await wishlistApi.update(id, body); else await wishlistApi.create({ ...body, prioridad: body.prioridad || (items?.length ?? 0) + 1 }); setEdit(null); await cargar(); }
    catch (e) { toast.error(e instanceof Error ? e.message : "No se pudo guardar"); }
  }
  async function accion(fn: () => Promise<void>) { try { await fn(); await cargar(); } catch (e) { toast.error(e instanceof Error ? e.message : "Error"); } }

  if (error) return <div className="gx-card">No se pudo cargar: {error}</div>;
  if (!items) return <div className="gx-empty">Cargando…</div>;

  const fila = (w: WishItem) => (
    <div className="gx-plan-row" key={w.id} style={{ opacity: w.estado === "comprado" ? 0.6 : 1 }}>
      <div className="gx-row">
        <span className="gx-dot" style={{ background: "var(--g-teal-soft)", color: "var(--g-accent)", fontWeight: 700 }}>{w.prioridad}</span>
        <div className="gx-grow"><b>{w.nombre}</b>
          <div className="gx-mute" style={{ fontSize: 12 }}>
            {mesLbl(w.cuando)} · {w.pago === "cuotas" && w.cuotas > 1 ? `${w.cuotas} cuotas de ${w.moneda === "USD" ? usdC(w.precio / w.cuotas) : ars(w.precio / w.cuotas)}` : w.pago}
            {w.nota ? ` · ${w.nota}` : ""}</div></div>
        <b className="gx-num">{precioTxt(w)}</b>
      </div>
      {w.estado === "pendiente" && evals.get(w.id) && (() => { const e = evals.get(w.id)!; const lb = (m: { anio: number; mes: number }) => `${nombreMes(m.mes).slice(0, 3)} ${String(m.anio).slice(2)}`; return (
        <div className="gx-row" style={{ gap: 6, flexWrap: "wrap", marginTop: 6 }}>
          {e.veredicto === "ok" && <span className="gx-tag green">✅ entra en {lb(e.enMes)} sin tocar el plan</span>}
          {e.veredicto === "retrasa" && <span className="gx-tag amber">⚠️ en {lb(e.enMes)} retrasa el fondo {e.mesesRetraso} {e.mesesRetraso === 1 ? "mes" : "meses"}</span>}
          {e.veredicto === "rompe" && <span className="gx-tag rose">❌ en {lb(e.enMes)} deja sin cubrir aportes ({lb(e.mesRompe!)})</span>}
          {e.veredicto !== "ok" && (e.mejor ? <span className="gx-tag">mejor momento: {lb(e.mejor)}</span> : <span className="gx-tag">no entra en 2 años sin tocar el plan</span>)}
        </div>); })()}
      <div className="gx-row" style={{ gap: 6, flexWrap: "wrap", marginTop: 6 }}>
        <button className="gx-chip" onClick={() => setEdit({ ...w })}>Editar</button>
        {w.estado === "pendiente" ? <button className="gx-chip on" onClick={() => accion(() => wishlistApi.update(w.id, { estado: "comprado" }))}>Marcar comprado</button>
          : <button className="gx-chip" onClick={() => accion(() => wishlistApi.update(w.id, { estado: "pendiente" }))}>Volver a pendiente</button>}
        {w.url && <a className="gx-chip" href={w.url} target="_blank" rel="noreferrer">Ver link</a>}
        <button className="gx-chip" onClick={() => { if (confirm(`¿Eliminar «${w.nombre}»?`)) accion(() => wishlistApi.delete(w.id)); }}>Eliminar</button>
      </div>
    </div>);

  return (
    <>
      <div className="gx-top"><h1>Wishlist</h1></div>

      <div className="gx-cols gx-sum">
        <div className="gx-card gx-hero">
          <h2>Lo próximo</h2>
          {proximo ? <><div className="gx-big" style={{ fontSize: 28 }}>{proximo.nombre}</div>
            <div className="gx-sub">{mesLbl(proximo.cuando)} · {precioTxt(proximo)}</div></> : <div className="gx-sub">No tenés nada pendiente.</div>}
        </div>
        <div className="gx-card">
          <h2>Pendiente</h2>
          <div className="gx-big" style={{ fontSize: 28 }}>{arsK(totalPend)}</div>
          <div className="gx-mute">{pend.length} {pend.length === 1 ? "ítem" : "ítems"} · USD al dólar de {ars(dolar)}</div>
        </div>
      </div>

      {barras.length > 0 && <div className="gx-card"><h2>Cuándo y cuánto</h2><StackedBars data={barras} height={170} /></div>}

      <div className="gx-card">
        <h2>Por comprar</h2>
        {pend.length === 0 && <div className="gx-empty">Nada pendiente. Agregá lo que quieras comprar.</div>}
        {pend.map(fila)}
      </div>

      {comp.length > 0 && (
        <div className="gx-card">
          <div className="gx-row"><h2 className="gx-grow" style={{ margin: 0 }}>Comprado</h2><button className="gx-tag" onClick={() => setVerComprados((v) => !v)}>{verComprados ? "Ocultar" : `Ver ${comp.length}`}</button></div>
          {verComprados && comp.map(fila)}
        </div>)}

      {edit ? (
        <div className="gx-card">
          <h2>{edit.id ? "Editar ítem" : "Nuevo ítem"}</h2>
          <div className="gx-edit-row">
            <input className="gx-field" placeholder="¿Qué querés comprar?" value={edit.nombre} onChange={(e) => setEdit({ ...edit, nombre: e.target.value })} />
          </div>
          <div className="gx-lbl">Precio · moneda · mes en que lo querés comprar</div>
          <div className="gx-edit-row">
            <input className="gx-field" inputMode="decimal" placeholder="Precio" value={edit.precio || ""} onChange={(e) => setEdit({ ...edit, precio: num(e.target.value) })} />
            <select className="gx-field" value={edit.moneda} onChange={(e) => setEdit({ ...edit, moneda: e.target.value })}><option>ARS</option><option>USD</option></select>
            <input className="gx-field" type="month" value={edit.cuando?.slice(0, 7) ?? ""} onChange={(e) => setEdit({ ...edit, cuando: e.target.value ? `${e.target.value}-01` : null })} />
          </div>
          <div className="gx-lbl">Forma de pago · cuotas · prioridad (1 = lo primero)</div>
          <div className="gx-edit-row">
            <select className="gx-field" value={edit.pago} onChange={(e) => setEdit({ ...edit, pago: e.target.value, cuotas: e.target.value === "cuotas" ? Math.max(2, edit.cuotas) : 1 })}>
              <option value="contado">Contado</option><option value="cuotas">En cuotas</option><option value="transferencia">Transferencia</option></select>
            {edit.pago === "cuotas" && <input className="gx-field" inputMode="numeric" placeholder="Cuotas" value={edit.cuotas} onChange={(e) => setEdit({ ...edit, cuotas: Math.max(1, Math.round(num(e.target.value))) })} />}
            <input className="gx-field" inputMode="numeric" placeholder="Prioridad" value={edit.prioridad} onChange={(e) => setEdit({ ...edit, prioridad: Math.max(1, Math.round(num(e.target.value))) })} />
          </div>
          <div className="gx-edit-row">
            <input className="gx-field" placeholder="Nota (opcional)" value={edit.nota ?? ""} onChange={(e) => setEdit({ ...edit, nota: e.target.value || null })} />
            <input className="gx-field" placeholder="Link (opcional)" value={edit.url ?? ""} onChange={(e) => setEdit({ ...edit, url: e.target.value || null })} />
          </div>
          <div className="gx-row" style={{ gap: 6 }}><button className="gx-btn" onClick={guardar}>Guardar</button><button className="gx-chip" onClick={() => setEdit(null)}>Cancelar</button></div>
        </div>
      ) : <button className="gx-btn" onClick={() => setEdit({ ...VACIO, prioridad: (items.length || 0) + 1 })}>+ Agregar a la wishlist</button>}
    </>
  );
}
