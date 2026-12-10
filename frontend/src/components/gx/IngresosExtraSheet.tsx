import { useEffect, useMemo, useState } from "react";
import { ingresosExtraApi, metasApi, type IngresoExtra, type MetaAhorro } from "../../api_client";
import { hoyISO, nombreMes } from "../../lib/ciclo";
import { useToast } from "../Toast";
import { arsC, numAR } from "./format";

type Fila = { meta_id: number | ""; monto: string }; // monto vacío = el resto

/**
 * Ingresos extra (aguinaldo, bonos…): hasta que se cobran figuran «a cobrar» y NO suman al disponible.
 * Al cobrarlos se reparten a metas: cada depósito cuenta como ahorro, así el ingreso no infla «Te queda».
 */
export default function IngresosExtraSheet({ anio, mes, onClose, onSaved }: { anio: number; mes: number; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [items, setItems] = useState<IngresoExtra[]>([]);
  const [metas, setMetas] = useState<MetaAhorro[]>([]);
  const [nombre, setNombre] = useState("Aguinaldo");
  const [monto, setMonto] = useState("");
  const [esperada, setEsperada] = useState("");
  const [filas, setFilas] = useState<Fila[]>([]);
  const [cobrando, setCobrando] = useState<IngresoExtra | null>(null);
  const [fechaCobro, setFechaCobro] = useState(hoyISO());
  const [busy, setBusy] = useState(false);

  const cargar = () => ingresosExtraApi.list(anio, mes).then(setItems).catch(() => {});
  useEffect(() => { cargar(); metasApi.list().then((m) => setMetas(m.filter((x) => x.activa))).catch(() => {}); }, [anio, mes]);

  const total = cobrando ? cobrando.monto : numAR(monto);
  const repartoCalc = useMemo(() => {
    const fijos = filas.filter((f) => f.meta_id !== "" && f.monto.trim() !== "");
    const suma = fijos.reduce((s, f) => s + numAR(f.monto), 0);
    const resto = Math.max(0, total - suma);
    return filas.filter((f) => f.meta_id !== "").map((f) => ({ meta_id: f.meta_id as number, monto: f.monto.trim() === "" ? resto : numAR(f.monto) }));
  }, [filas, total]);
  const repartido = repartoCalc.reduce((s, r) => s + r.monto, 0);
  const metaNombre = (id: number) => metas.find((m) => m.id === id)?.nombre ?? "Meta";

  async function agregar() {
    setBusy(true);
    try {
      await ingresosExtraApi.create({
        mes, anio, nombre: nombre.trim() || "Ingreso extra", monto: numAR(monto), moneda: "ARS", fecha_esperada: esperada || null, cobrado: false, fecha_cobro: null,
        reparto: filas.filter((f) => f.meta_id !== "").map((f) => ({ meta_id: f.meta_id as number, monto: f.monto.trim() === "" ? null : numAR(f.monto) })),
      });
      setMonto(""); setEsperada(""); setFilas([]); await cargar(); onSaved(); toast.success("Cargado como ingreso a cobrar");
    } catch (e) { toast.error(e instanceof Error ? e.message : "No se pudo guardar"); } finally { setBusy(false); }
  }
  function abrirCobro(e: IngresoExtra) {
    setCobrando(e); setFechaCobro(hoyISO());
    setFilas((e.reparto ?? []).map((r) => ({ meta_id: r.meta_id, monto: r.monto == null ? "" : String(r.monto).replace(".", ",") })));
  }
  async function confirmarCobro() {
    if (!cobrando) return;
    setBusy(true);
    try {
      await ingresosExtraApi.cobrar(cobrando, fechaCobro, repartoCalc);
      setCobrando(null); setFilas([]); await cargar(); onSaved(); toast.success("Cobrado y repartido a metas");
    } catch (e) { toast.error(e instanceof Error ? e.message : "No se pudo cobrar"); } finally { setBusy(false); }
  }

  const editorReparto = (
    <>
      <label className="gx-lbl">Destino a metas (opcional)</label>
      {filas.map((f, i) => (
        <div className="gx-edit-row" key={i}>
          <select className="gx-field" value={f.meta_id} onChange={(e) => setFilas(filas.map((x, j) => j === i ? { ...x, meta_id: e.target.value ? Number(e.target.value) : "" } : x))}>
            <option value="">Meta…</option>{metas.map((m) => <option key={m.id} value={m.id}>{m.nombre} ({m.moneda})</option>)}
          </select>
          <input className="gx-field" inputMode="decimal" placeholder="resto" value={f.monto} onChange={(e) => setFilas(filas.map((x, j) => j === i ? { ...x, monto: e.target.value } : x))} />
          <button className="gx-chip" onClick={() => setFilas(filas.filter((_, j) => j !== i))}>✕</button>
        </div>))}
      <button className="gx-chip" onClick={() => setFilas([...filas, { meta_id: "", monto: "" }])}>+ Agregar meta</button>
      {filas.length > 0 && <div className="gx-mute" style={{ marginTop: 6 }}>Monto vacío = el resto. Repartido: <b>{arsC(repartido)}</b> de {arsC(total)}.</div>}
    </>
  );

  return (
    <div className="gx-sheet-bg" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="gx-sheet" role="dialog" aria-label="Ingresos a cobrar">
        <div className="gx-row"><h3 className="gx-grow">Ingresos extra · {nombreMes(mes)} {anio}</h3><button className="gx-chip" onClick={onClose}>Cerrar</button></div>

        {items.length === 0 && <div className="gx-empty">Sin ingresos extra este mes.</div>}
        {items.map((e) => (
          <div className="gx-row" key={e.id} style={{ padding: "8px 0", borderBottom: "1px solid var(--g-line)" }}>
            <span className="gx-grow"><b>{e.nombre}</b> <span className="gx-mute">· {arsC(e.monto)}{e.cobrado ? ` · cobrado ${e.fecha_cobro ?? ""}` : e.fecha_esperada ? ` · se espera ${e.fecha_esperada.slice(8)}/${e.fecha_esperada.slice(5, 7)}` : " · a cobrar"}</span></span>
            {!e.cobrado && <button className="gx-chip" onClick={() => abrirCobro(e)}>Cobrado</button>}
            {e.cobrado && <button className="gx-chip" onClick={async () => { await ingresosExtraApi.descobrar(e.id); cargar(); onSaved(); }}>Deshacer</button>}
            <button className="gx-chip" onClick={async () => { await ingresosExtraApi.delete(e.id); cargar(); onSaved(); }}>Quitar</button>
          </div>))}

        {cobrando ? (
          <div className="gx-card" style={{ marginTop: 10 }}>
            <h2>Cobrar «{cobrando.nombre}» · {arsC(cobrando.monto)}</h2>
            <label className="gx-lbl">Fecha de cobro</label>
            <input className="gx-field" type="date" value={fechaCobro} onChange={(e) => setFechaCobro(e.target.value)} />
            {editorReparto}
            {repartoCalc.length > 0 && <div className="gx-note">Se registran {repartoCalc.length} depósitos ({repartoCalc.map((r) => `${metaNombre(r.meta_id)} ${arsC(r.monto)}`).join(" · ")}): cuentan como ahorro y no aumentan «Te queda».</div>}
            {repartido > total + 0.5 && <div className="gx-note amber">Estás repartiendo más de lo que cobraste.</div>}
            <div className="gx-row"><button className="gx-btn" disabled={busy || repartido > total + 0.5} onClick={confirmarCobro}>{busy ? "Guardando…" : "Confirmar cobro"}</button><button className="gx-chip" onClick={() => { setCobrando(null); setFilas([]); }}>Cancelar</button></div>
          </div>
        ) : (
          <div className="gx-card" style={{ marginTop: 10 }}>
            <h2>Agregar ingreso a cobrar</h2>
            <input className="gx-field" placeholder="Nombre" value={nombre} onChange={(e) => setNombre(e.target.value)} />
            <input className="gx-field" inputMode="decimal" placeholder="Monto estimado" value={monto} onChange={(e) => setMonto(e.target.value)} />
            <label className="gx-lbl">Fecha esperada</label>
            <input className="gx-field" type="date" value={esperada} onChange={(e) => setEsperada(e.target.value)} />
            {editorReparto}
            <div className="gx-mute" style={{ marginTop: 6 }}>No suma al disponible hasta que lo marques cobrado.</div>
            <button className="gx-btn" disabled={busy || numAR(monto) <= 0} onClick={agregar}>Guardar como «a cobrar»</button>
          </div>)}
      </div>
    </div>
  );
}
