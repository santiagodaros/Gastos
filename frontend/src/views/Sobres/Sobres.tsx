import { useEffect, useState } from "react";
import { metasApi, sobresApi, sobresMovApi, type MetaAhorro, type Sobre } from "../../api_client";
import { usePeriod } from "../../lib/period";
import { nombreMes } from "../../lib/ciclo";
import { catsDe } from "../../lib/sobres";
import { ars } from "../../components/gx/format";
import { useSobres } from "../../components/gx/useSobres";
import { useToast } from "../../components/Toast";
import type { GxData } from "../../components/gx/useGx";

const num = (v: string) => Number(v.replace(/\./g, "").replace(",", ".")) || 0;

export default function Sobres({ gx }: { gx: GxData }) {
  const { anio, mes, prev, next, isCurrent } = usePeriod();
  const toast = useToast();
  const { est, reload, reserva, alRitmo } = useSobres(gx, anio, mes);
  const [metas, setMetas] = useState<MetaAhorro[]>([]);
  const [meta, setMeta] = useState<number | null>(null);
  const [edit, setEdit] = useState<Partial<Sobre> | null>(null);
  const [comp, setComp] = useState<{ destino: number; origen: number; monto: string } | null>(null);
  useEffect(() => { metasApi.list().then((ms) => { const a = ms.filter((m) => m.moneda === "ARS"); setMetas(a); setMeta((a.find((m) => /emergencia/i.test(m.nombre)) ?? a[0])?.id ?? null); }).catch(() => {}); }, []);

  const alertas = est.filter((e) => e.estado !== "ok");
  const guardar = async () => {
    if (!edit?.nombre || !(edit.monto && edit.monto > 0) || !(edit.categorias?.length)) { toast.error("Poné nombre, tope y al menos una categoría"); return; }
    const body = { nombre: edit.nombre, monto: edit.monto, moneda: edit.moneda ?? "ARS", categorias: edit.categorias, categoria: edit.categorias[0], orden: edit.orden ?? gx.sobres.length + 1,
      ...(edit.topes_mes !== undefined ? { topes_mes: edit.topes_mes && Object.keys(edit.topes_mes).length ? edit.topes_mes : null } : {}) };
    try { if (edit.id) await sobresApi.update(edit.id, body); else await sobresApi.create(body); setEdit(null); gx.reload(); reload(); }
    catch (e) { toast.error(e instanceof Error ? e.message : "No se pudo guardar"); }
  };
  const compensar = async () => {
    if (!comp) return; const monto = num(comp.monto); const o = est.find((e) => e.sobre.id === comp.origen);
    if (!o || monto <= 0 || monto > o.restante) { toast.error("El monto no puede superar lo que le queda al sobre de origen"); return; }
    try { await sobresMovApi.create({ anio, mes, tipo: "compensacion", sobre_origen: comp.origen, sobre_destino: comp.destino, meta_id: null, monto }); setComp(null); reload(); toast.success("Compensación registrada"); }
    catch (e) { toast.error(e instanceof Error ? e.message : "No se pudo registrar"); }
  };
  const cerrar = async (id: number, monto: number) => {
    if (!meta || monto < 1) return;
    try {
      await metasApi.depositar(meta, Math.floor(monto)); // cuenta como ahorro del mes
      await sobresMovApi.create({ anio, mes, tipo: "cierre", sobre_origen: id, sobre_destino: null, meta_id: meta, monto: Math.floor(monto) });
      gx.reload(); reload(); toast.success("Sobrante enviado a la meta");
    } catch (e) { toast.error(e instanceof Error ? e.message : "No se pudo enviar"); }
  };

  return (
    <>
      <div className="gx-top"><h1>Sobres</h1>
        <span className="gx-pill"><button onClick={prev} aria-label="Mes anterior">‹</button><b style={{ textTransform: "capitalize" }}>{nombreMes(mes)} {anio}</b><button onClick={next} aria-label="Mes siguiente">›</button></span></div>

      {alertas.map((e) => (
        <div key={e.sobre.id} className={`gx-note ${e.estado === "bad" ? "" : "amber"}`} style={e.estado === "bad" ? { borderColor: "var(--g-rose)" } : undefined}>
          {e.estado === "bad" ? "🔴" : "🟡"} <b>{e.sobre.nombre}</b>: {e.estado === "bad" ? `te pasaste ${ars(-e.restante)} del tope.` : `llevás el ${Math.round(e.pct)}% del tope.`}
        </div>))}

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginBottom: 12 }}>
        <div className="gx-card" style={{ margin: 0 }}><div className="gx-mute" style={{ fontSize: 12 }}>Reservado en «Te queda»</div><div className="gx-big" style={{ fontSize: 26 }}>{ars(reserva)}</div><div className="gx-mute" style={{ fontSize: 12 }}>hasta los topes</div></div>
        <div className="gx-card" style={{ margin: 0 }}><div className="gx-mute" style={{ fontSize: 12 }}>Al ritmo actual</div><div className="gx-big" style={{ fontSize: 26 }}>{ars(alRitmo)}</div><div className="gx-mute" style={{ fontSize: 12 }}>si seguís así</div></div>
      </div>

      {est.map((e) => {
        const s = e.sobre; const clr = e.estado === "bad" ? "var(--g-rose)" : e.estado === "warn" ? "var(--g-amber)" : "var(--g-teal)";
        const cat0 = gx.categorias.find((c) => c.nombre === catsDe(s)[0]);
        return (
          <div className="gx-card" key={s.id}>
            <div className="gx-row" style={{ gap: 12, alignItems: "center" }}>
              <span className="gx-dot" style={{ background: (cat0?.color ?? "#0f766e") + "26", flexShrink: 0 }}>{cat0?.icono ?? "✉️"}</span>
              <div className="gx-grow" style={{ minWidth: 0 }}><b>{s.nombre}</b>
                <div className="gx-mute" style={{ fontSize: 12, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{catsDe(s).join(" · ")}</div></div>
              <div style={{ textAlign: "right" }}><div className="gx-num" style={{ fontSize: 18 }}>{ars(e.gastado)}</div><div className="gx-mute" style={{ fontSize: 12 }}>de {ars(e.topeEfectivo)}</div></div>
            </div>
            <div className={`gx-bar ${e.estado === "bad" ? "bad" : e.estado === "warn" ? "warn" : ""}`} style={{ marginTop: 12 }}><i style={{ width: `${Math.min(100, e.pct)}%`, background: clr }} /></div>
            <div className="gx-row" style={{ gap: 6, flexWrap: "wrap", marginTop: 10 }}>
              <span className={`gx-tag ${e.estado === "bad" ? "rose" : e.estado === "warn" ? "amber" : "green"}`}>{e.restante >= 0 ? `quedan ${ars(e.restante)}` : `+${ars(-e.restante)} de más`} · {Math.round(e.pct)}%</span>
              {isCurrent && e.ritmo === "adelantado" && <span className="gx-tag amber">vas adelantado</span>}
              {s.topes_mes?.[`${anio}-${mes}`] ? <span className="gx-tag">tope de este mes</span> : null}
              {e.credito > 0 && <span className="gx-tag">crédito {ars(e.credito)}</span>}
              <span className="gx-grow" />
              {e.estado === "bad" && est.some((o) => o.sobre.id !== s.id && o.restante > 0) && <button className="gx-chip" onClick={() => setComp({ destino: s.id, origen: est.find((o) => o.sobre.id !== s.id && o.restante > 0)!.sobre.id, monto: String(Math.ceil(-e.restante)) })}>Compensar</button>}
              {!isCurrent && e.sobrante >= 1 && meta && <button className="gx-chip on" onClick={() => cerrar(s.id, e.sobrante)}>Sobrante {ars(e.sobrante)} → {metas.find((m) => m.id === meta)?.nombre}</button>}
              {e.cerrado > 0 && <span className="gx-tag green">enviado a meta {ars(e.cerrado)}</span>}
              <button className="gx-chip" onClick={() => setEdit({ ...s, categorias: catsDe(s) })}>Editar</button>
            </div>
            {(e.prom3 !== null || e.recibido > 0 || e.cedido > 0 || isCurrent) && (
              <div className="gx-mute" style={{ fontSize: 12, marginTop: 8 }}>
                {isCurrent && <>Al ritmo actual cerrarías en {ars(e.proyectado)}</>}
                {e.prom3 !== null && <>{isCurrent ? " · " : ""}promedio 3 meses {ars(e.prom3)}</>}
                {(e.recibido > 0 || e.cedido > 0) && <> · compensado {e.recibido > 0 ? `+${ars(e.recibido)}` : ""}{e.cedido > 0 ? ` −${ars(e.cedido)}` : ""}</>}
              </div>)}
          </div>);
      })}
      {est.length === 0 && <div className="gx-note">Todavía no tenés sobres. Creá el primero abajo.</div>}

      {comp && (
        <div className="gx-card">
          <h2>Compensar</h2>
          <div className="gx-edit-row">
            <select className="gx-field" value={comp.origen} onChange={(e) => setComp({ ...comp, origen: Number(e.target.value) })}>
              {est.filter((x) => x.sobre.id !== comp.destino && x.restante > 0).map((x) => <option key={x.sobre.id} value={x.sobre.id}>{x.sobre.nombre} (quedan {ars(x.restante)})</option>)}</select>
            <input className="gx-field" inputMode="decimal" value={comp.monto} onChange={(e) => setComp({ ...comp, monto: e.target.value })} />
          </div>
          <div className="gx-mute" style={{ fontSize: 12 }}>Mueve tope de un sobre a otro; no se financia con la tarjeta de crédito. Queda registrado.</div>
          <div className="gx-row" style={{ gap: 6 }}><button className="gx-btn" onClick={compensar}>Registrar</button><button className="gx-chip" onClick={() => setComp(null)}>Cancelar</button></div>
        </div>)}

      {edit ? (
        <div className="gx-card">
          <h2>{edit.id ? "Editar sobre" : "Nuevo sobre"}</h2>
          <div className="gx-edit-row">
            <input className="gx-field" placeholder="Nombre" value={edit.nombre ?? ""} onChange={(e) => setEdit({ ...edit, nombre: e.target.value })} />
            <input className="gx-field" inputMode="decimal" placeholder="Tope mensual" value={edit.monto ?? ""} onChange={(e) => setEdit({ ...edit, monto: num(e.target.value) })} />
            <select className="gx-field" value={edit.moneda ?? "ARS"} onChange={(e) => setEdit({ ...edit, moneda: e.target.value })}><option>ARS</option><option>USD</option></select>
          </div>
          {edit.id && (() => { const k = `${anio}-${mes}`; return (
            <>
              <div className="gx-lbl">Tope solo para {nombreMes(mes)} {anio} (vacío = el tope de siempre)</div>
              <input className="gx-field" inputMode="decimal" placeholder="Ej: 50000" value={edit.topes_mes?.[k] ?? ""}
                onChange={(e) => { const v = num(e.target.value); const t = { ...(edit.topes_mes ?? {}) }; if (v > 0) t[k] = v; else delete t[k]; setEdit({ ...edit, topes_mes: t }); }} />
            </>); })()}
          <div className="gx-lbl">Categorías que consume</div>
          <div className="gx-chips">
            {gx.categorias.map((c) => { const on = edit.categorias?.includes(c.nombre);
              return <button key={c.id} className={`gx-chip ${on ? "on" : ""}`} onClick={() => setEdit({ ...edit, categorias: on ? edit.categorias!.filter((x) => x !== c.nombre) : [...(edit.categorias ?? []), c.nombre] })}>{c.icono ? `${c.icono} ` : ""}{c.nombre}</button>; })}
          </div>
          <div className="gx-row" style={{ gap: 6, marginTop: 8 }}>
            <button className="gx-btn" onClick={guardar}>Guardar</button><button className="gx-chip" onClick={() => setEdit(null)}>Cancelar</button>
            {edit.id && <button className="gx-chip" onClick={async () => { await sobresApi.delete(edit.id!); setEdit(null); gx.reload(); reload(); }}>Eliminar</button>}
          </div>
        </div>
      ) : <button className="gx-btn" onClick={() => setEdit({ moneda: "ARS", categorias: [] })}>+ Nuevo sobre</button>}

      {!isCurrent && metas.length > 1 && <div className="gx-mute" style={{ fontSize: 12 }}>Cierre de mes → meta destino:{" "}
        <select className="gx-field" style={{ width: "auto", display: "inline-block" }} value={meta ?? ""} onChange={(e) => setMeta(Number(e.target.value))}>{metas.map((m) => <option key={m.id} value={m.id}>{m.nombre}</option>)}</select></div>}
    </>
  );
}
