import { useCallback, useEffect, useMemo, useState } from "react";
import { fijosApi, fijosPagosApi, type FijoPago, type GastoFijo } from "../../api_client";
import { nombreMes } from "../../lib/ciclo";
import { ars, arsK, usdC } from "./format";
import { useToast } from "../Toast";

/** Fijos del mes de cobro con tilde de «ya pagado». Los que van con tarjeta se pagan con el resumen. */
export default function FijosMes({ anio, mes, dolar }: { anio: number; mes: number; dolar: number }) {
  const toast = useToast();
  const [fijos, setFijos] = useState<GastoFijo[] | null>(null);
  const [pagos, setPagos] = useState<FijoPago[]>([]);
  const cargar = useCallback(() => Promise.all([fijosApi.list(anio, mes), fijosPagosApi.list(anio, mes)]).then(([f, p]) => { setFijos(f); setPagos(p); }).catch(() => setFijos([])), [anio, mes]);
  useEffect(() => { cargar(); }, [cargar]);

  const propios = useMemo(() => (fijos ?? []).filter((f) => !f.tarjeta_id && f.monto > 0).sort((a, b) => (a.dia_pago ?? 99) - (b.dia_pago ?? 99) || b.monto - a.monto), [fijos]);
  if (!fijos || propios.length === 0) return null;
  const pagado = (f: GastoFijo) => pagos.some((p) => p.grupo_id === f.grupo_id);
  const pesos = (f: GastoFijo) => (f.moneda === "USD" ? f.monto * dolar : f.monto);
  const tot = propios.reduce((s, f) => s + pesos(f), 0);
  const hecho = propios.filter(pagado).reduce((s, f) => s + pesos(f), 0);
  const n = propios.filter(pagado).length;
  const pct = tot > 0 ? (hecho / tot) * 100 : 0;
  const alternar = async (f: GastoFijo) => {
    try { if (pagado(f)) await fijosPagosApi.desmarcar(f.grupo_id, anio, mes); else await fijosPagosApi.marcar(f.grupo_id, anio, mes); await cargar(); }
    catch (e) { toast.error(e instanceof Error ? e.message : "No se pudo guardar"); }
  };
  return (
    <div className="gx-card" id="hoy-fijos">
      <div className="gx-row"><h2 className="gx-grow" style={{ margin: 0 }}>Fijos de {nombreMes(mes)}</h2><span className="gx-tag">{n} de {propios.length} pagados</span></div>
      <div className="gx-bar" style={{ margin: "10px 0 4px" }}><i style={{ width: `${pct}%` }} /></div>
      <div className="gx-mute" style={{ fontSize: 12, marginBottom: 6 }}>Pagaste {arsK(hecho)} · faltan {arsK(tot - hecho)}</div>
      {propios.map((f) => (
        <button key={f.grupo_id} className="gx-mov" onClick={() => alternar(f)} style={{ width: "100%", textAlign: "left", background: "none", border: 0, cursor: "pointer", opacity: pagado(f) ? 0.55 : 1 }}>
          <div className="gx-dot" style={{ background: pagado(f) ? "var(--g-green-soft)" : "var(--g-line)", color: pagado(f) ? "var(--g-green)" : "var(--g-mute)", fontWeight: 700 }}>{pagado(f) ? "✓" : ""}</div>
          <div className="gx-grow"><b style={{ textDecoration: pagado(f) ? "line-through" : "none" }}>{f.nombre}</b>{f.dia_pago ? <div className="gx-mute" style={{ fontSize: 12 }}>día {f.dia_pago}</div> : null}</div>
          <span className="gx-num">{f.moneda === "USD" ? usdC(f.monto) : ars(f.monto)}</span>
        </button>))}
    </div>
  );
}
