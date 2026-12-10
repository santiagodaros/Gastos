import { useEffect, useState } from "react";
import { pagosResumenApi, type GastoMensual, type PagoResumen, type Tarjeta } from "../../api_client";
import { hoyISO, nombreMes } from "../../lib/ciclo";
import { useToast } from "../Toast";
import { arsC, numAR, usdC } from "./format";

/**
 * Carga un resumen de tarjeta ya pagado SOLO con su total (compras anteriores a la app, sin ítems).
 * Pesos = lo que salió de la cuenta, SIN la percepción 30% de los consumos en USD (no se paga).
 * Dólares = consumos USD del resumen: salen de dólares propios o se compraron con pesos.
 */
export default function PagoResumenSheet({ anio, mes, tarjetas, gastos, onClose, onSaved }: {
  anio: number; mes: number; tarjetas: Tarjeta[]; gastos: GastoMensual[]; onClose: () => void; onSaved: () => void;
}) {
  const toast = useToast();
  const creditos = tarjetas.filter((t) => t.activa && !/d[eé]bito/i.test(t.tipo));
  const [tarjetaId, setTarjetaId] = useState<number | "">(creditos[0]?.id ?? "");
  const [pesos, setPesos] = useState("");
  const [usd, setUsd] = useState("");
  const [origen, setOrigen] = useState<"saldo" | "compra">("saldo");
  const [tc, setTc] = useState("");
  const [descontar, setDescontar] = useState(true);
  const [fecha, setFecha] = useState(hoyISO());
  const [nota, setNota] = useState("");
  const [saving, setSaving] = useState(false);
  const [previos, setPrevios] = useState<PagoResumen[]>([]);
  const cargar = () => pagosResumenApi.list(anio, mes).then(setPrevios).catch(() => {});
  useEffect(() => { cargar(); }, [anio, mes]);

  const nPesos = numAR(pesos), nUsd = numAR(usd), nTc = numAR(tc);
  const compraArs = origen === "compra" ? nUsd * nTc : 0;
  const itemsDeLaTarjeta = tarjetaId === "" ? 0 : gastos.filter((g) => g.tarjeta_id === tarjetaId).length;
  const ok = tarjetaId !== "" && (nPesos > 0 || nUsd > 0) && (origen === "saldo" || nUsd === 0 || nTc > 0) && !saving;

  async function guardar() {
    setSaving(true);
    try {
      await pagosResumenApi.create({
        tarjeta_id: tarjetaId === "" ? null : tarjetaId, mes, anio, fecha_pago: fecha || null,
        total_ars: nPesos, usd: nUsd, usd_origen: origen, tc_compra: origen === "compra" && nTc > 0 ? nTc : null, nota: nota.trim() || null,
      }, descontar);
      toast.success("Resumen cargado");
      setPesos(""); setUsd(""); setTc(""); setNota(""); await cargar(); onSaved();
    } catch (e) { toast.error(e instanceof Error ? e.message : "No se pudo guardar"); }
    finally { setSaving(false); }
  }
  async function borrar(p: PagoResumen) {
    try { await pagosResumenApi.delete(p); await cargar(); onSaved(); } catch (e) { toast.error(e instanceof Error ? e.message : "No se pudo borrar"); }
  }
  const nombreT = (id: number | null) => tarjetas.find((t) => t.id === id)?.nombre ?? "Tarjeta";

  return (
    <div className="gx-sheet-bg" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="gx-sheet" role="dialog" aria-label="Resumen pagado">
        <div className="gx-row"><h3 className="gx-grow">Resumen pagado · {nombreMes(mes)} {anio}</h3><button className="gx-chip" onClick={onClose}>Cerrar</button></div>
        <div className="gx-mute" style={{ marginTop: 4 }}>Para resúmenes de compras anteriores a la app: se carga solo el total. Pesos <b>sin</b> la percepción del 30% por consumos en USD (esa no se paga).</div>

        <label className="gx-lbl">Tarjeta</label>
        <select className="gx-field" value={tarjetaId} onChange={(e) => setTarjetaId(e.target.value ? Number(e.target.value) : "")}>
          <option value="">Elegí…</option>
          {creditos.map((t) => <option key={t.id} value={t.id}>{t.nombre} ···{t.ultimos_4}</option>)}
        </select>

        <label className="gx-lbl">Pesos pagados (de la cuenta)</label>
        <input className="gx-field" inputMode="decimal" placeholder="175.980,77" value={pesos} onChange={(e) => setPesos(e.target.value)} />
        <label className="gx-lbl">Consumos en dólares del resumen</label>
        <input className="gx-field" inputMode="decimal" placeholder="123,48" value={usd} onChange={(e) => setUsd(e.target.value)} />

        {nUsd > 0 && (
          <div className="gx-card" style={{ margin: "4px 0 10px" }}>
            <label style={{ display: "flex", gap: 8, padding: "4px 0" }}>
              <input type="radio" checked={origen === "saldo"} onChange={() => setOrigen("saldo")} />
              <span>Se pagaron con <b>dólares propios</b><br /><small className="gx-mute">No restan pesos del mes.</small></span>
            </label>
            {origen === "saldo" && (
              <label style={{ display: "flex", gap: 8, padding: "4px 0 4px 24px" }}>
                <input type="checkbox" checked={descontar} onChange={(e) => setDescontar(e.target.checked)} />
                <span><small>Descontar {usdC(nUsd)} de la caja en dólares (Suscripciones)</small></span>
              </label>)}
            <label style={{ display: "flex", gap: 8, padding: "4px 0" }}>
              <input type="radio" checked={origen === "compra"} onChange={() => setOrigen("compra")} />
              <span>Los <b>compré con pesos</b><br /><small className="gx-mute">La compra de dólares es la salida de pesos, al tipo de cambio real.</small></span>
            </label>
            {origen === "compra" && (
              <>
                <input className="gx-field" inputMode="decimal" placeholder="Tipo de cambio real de esa compra" value={tc} onChange={(e) => setTc(e.target.value)} />
                {nTc > 0 && <div className="gx-mute">{usdC(nUsd)} × {arsC(nTc)} = <b>{arsC(compraArs)}</b> de pesos</div>}
              </>)}
          </div>)}

        <label className="gx-lbl">Fecha de pago</label>
        <input className="gx-field" type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
        <input className="gx-field" placeholder="Nota (opcional)" value={nota} onChange={(e) => setNota(e.target.value)} />

        {itemsDeLaTarjeta > 0 && <div className="gx-note amber">Esta tarjeta ya tiene {itemsDeLaTarjeta} gastos cargados en este mes: si el resumen los incluye, se van a contar dos veces.</div>}
        <div className="gx-mute">Sale de la cuenta en {nombreMes(mes)}: <b>{arsC(nPesos + compraArs)}</b>{nUsd > 0 && origen === "saldo" ? <> · y {usdC(nUsd)} de tus dólares</> : null}</div>
        <button className="gx-btn" disabled={!ok} onClick={guardar}>{saving ? "Guardando…" : "Guardar resumen"}</button>

        {previos.length > 0 && (
          <>
            <label className="gx-lbl">Ya cargados este mes</label>
            {previos.map((p) => (
              <div className="gx-row" key={p.id} style={{ padding: "6px 0" }}>
                <span className="gx-grow">{nombreT(p.tarjeta_id)}<span className="gx-mute"> · {arsC(p.total_ars)}{p.usd > 0 ? ` + ${usdC(p.usd)} ${p.usd_origen === "compra" ? `(comprados a ${arsC(p.tc_compra ?? 0)})` : "(dólares propios)"}` : ""}</span></span>
                <button className="gx-chip" onClick={() => borrar(p)}>Quitar</button>
              </div>))}
          </>)}
      </div>
    </div>
  );
}
