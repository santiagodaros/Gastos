import { useCallback, useEffect, useState } from "react";
import { ingresosExtraApi, type IngresoExtra } from "../../api_client";
import { hoyISO, nombreMes } from "../../lib/ciclo";
import { arsK, usdC } from "./format";
import { useToast } from "../Toast";

/** Plata que te deben (ingresos «a cobrar»), con botón para marcarla cobrada cuando te la devuelven. */
export default function ACobrarCard({ onChange }: { onChange: () => void }) {
  const toast = useToast();
  const [items, setItems] = useState<IngresoExtra[]>([]);
  const cargar = useCallback(() => ingresosExtraApi.all().then((all) => setItems(all.filter((e) => !e.cobrado).sort((a, b) => a.anio * 12 + a.mes - (b.anio * 12 + b.mes)))).catch(() => {}), []);
  useEffect(() => { cargar(); }, [cargar]);
  if (items.length === 0) return null;
  const total = items.filter((e) => e.moneda !== "USD").reduce((s, e) => s + e.monto, 0);
  const cobrar = async (e: IngresoExtra) => {
    try { await ingresosExtraApi.cobrar(e, hoyISO(), []); await cargar(); onChange(); toast.success("Marcado como cobrado"); }
    catch (er) { toast.error(er instanceof Error ? er.message : "No se pudo marcar"); }
  };
  return (
    <div className="gx-card" id="hoy-acobrar">
      <div className="gx-row"><h2 className="gx-grow" style={{ margin: 0 }}>A cobrar</h2><span className="gx-tag">{arsK(total)}</span></div>
      {items.map((e) => (
        <div className="gx-row" key={e.id} style={{ padding: "6px 0" }}>
          <div className="gx-grow"><b>{e.nombre.replace(/^A cobrar: /, "")}</b><div className="gx-mute" style={{ fontSize: 12 }}>{nombreMes(e.mes)} {e.anio}</div></div>
          <b className="gx-num">{e.moneda === "USD" ? usdC(e.monto) : arsK(e.monto)}</b>
          <button className="gx-chip on" onClick={() => cobrar(e)}>Cobrado</button>
        </div>))}
      <div className="gx-mute" style={{ fontSize: 12, marginTop: 4 }}>Al marcarlo cobrado suma a «Te queda». Recordá que el gasto ya está cargado completo.</div>
    </div>
  );
}
