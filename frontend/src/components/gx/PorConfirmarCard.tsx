import { useCallback, useEffect, useState } from "react";
import { pendientesApi, type PendienteGasto } from "../../api_client";
import { arsK, usdC } from "./format";
import { useToast } from "../Toast";

/** Consumos detectados (SMS, mail, notificación) que esperan tu OK. Confirmar abre la carga rápida ya completada. */
export default function PorConfirmarCard({ recarga, onConfirmar }: { recarga: number; onConfirmar: (p: PendienteGasto) => void }) {
  const toast = useToast();
  const [items, setItems] = useState<PendienteGasto[]>([]);
  const cargar = useCallback(() => pendientesApi.list().then(setItems).catch(() => {}), []);
  useEffect(() => { cargar(); }, [cargar, recarga]);
  if (items.length === 0) return null;
  const descartar = async (p: PendienteGasto) => {
    try { await pendientesApi.marcar(p.id, "descartado"); await cargar(); } catch (e) { toast.error(e instanceof Error ? e.message : "No se pudo descartar"); }
  };
  return (
    <div className="gx-card" id="hoy-porconfirmar">
      <div className="gx-row"><h2 className="gx-grow" style={{ margin: 0 }}>Por confirmar</h2><span className="gx-tag amber">{items.length}</span></div>
      {items.map((p) => (
        <div className="gx-row" key={p.id} style={{ padding: "8px 0", gap: 8, flexWrap: "wrap" }}>
          <div className="gx-grow" style={{ minWidth: 0 }}>
            <b style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.comercio ?? "Consumo"}</b>
            <div className="gx-mute" style={{ fontSize: 12, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.categoria ?? "sin categoría"}{p.fecha ? ` · ${p.fecha.slice(8)}/${p.fecha.slice(5, 7)}` : ""}</div>
          </div>
          <b className="gx-num">{p.monto == null ? "¿monto?" : p.moneda === "USD" ? usdC(p.monto) : arsK(p.monto)}</b>
          <button className="gx-chip on" onClick={() => onConfirmar(p)}>Confirmar</button>
          <button className="gx-chip" onClick={() => descartar(p)} aria-label="Descartar">✕</button>
        </div>))}
      <div className="gx-mute" style={{ fontSize: 12, marginTop: 4 }}>No entran a «Te queda» hasta que los confirmes.</div>
    </div>
  );
}
