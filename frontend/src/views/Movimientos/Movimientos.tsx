import { useState } from "react";
import { gastosApi } from "../../api_client";
import { usePeriod } from "../../lib/period";
import { cuotaEnMes } from "../../lib/finance";
import { nombreMes } from "../../lib/ciclo";
import { ars, fechaCorta } from "../../components/gx/format";
import { useToast } from "../../components/Toast";
import type { GxData } from "../../components/gx/useGx";

type F = "todos" | "tarjetas" | "efectivo" | "cuotas";

export default function Movimientos({ gx, onImportar, onResumenPagado }: { gx: GxData; onImportar: () => void; onResumenPagado: () => void }) {
  const { anio, mes, prev, next } = usePeriod();
  const toast = useToast();
  const [f, setF] = useState<F>("todos");
  const { gastos, cuotas, tarjetas, categorias, resumen } = gx;
  const color = (n: string) => categorias.find((c) => c.nombre === n)?.color ?? "#0f766e";
  const icono = (n: string) => categorias.find((c) => c.nombre === n)?.icono ?? n[0]?.toUpperCase();
  const tnom = (id?: number | null) => tarjetas.find((t) => t.id === id)?.nombre;

  const cuotasMes = cuotas.filter((c) => c.activa && cuotaEnMes(c, anio, mes));
  const items = [
    ...gastos.map((g) => ({ key: `g${g.id}`, id: g.id as number | null, nombre: g.nombre, cat: g.categoria, fecha: g.fecha ?? "",
      monto: g.monto, moneda: g.moneda, tarjeta: tnom(g.tarjeta_id), cuota: false, extra: "" })),
    ...cuotasMes.map((c) => ({ key: `c${c.id}`, id: null, nombre: c.nombre,
      cat: c.categoria ?? "Cuotas", fecha: "", monto: c.monto_cuota, moneda: c.moneda, tarjeta: tnom(c.tarjeta_id),
      cuota: true, extra: `${c.cuota_actual + (anio - c.anio_inicio) * 12 + (mes - c.mes_inicio)}/${c.total_cuotas}` })),
  ].filter((x) =>
    f === "todos" ? true : f === "cuotas" ? x.cuota : f === "tarjetas" ? !!x.tarjeta && !x.cuota : !x.tarjeta && !x.cuota);

  async function borrar(id: number) {
    if (!window.confirm("¿Borrar este movimiento?")) return;
    try { await gastosApi.delete(id); toast.success("Borrado"); gx.reload(); }
    catch (e) { toast.error(e instanceof Error ? e.message : "No se pudo borrar"); }
  }

  const total = items.reduce((s, x) => s + (x.moneda === "USD" ? x.monto * (resumen?.dolar_rate ?? 1) : x.monto), 0);

  return (
    <>
      <div className="gx-top"><h1>Movimientos</h1>
        <button className="gx-chip" onClick={onImportar}>Conciliar resumen</button>
        <button className="gx-chip" onClick={onResumenPagado}>Resumen pagado (total)</button>
        <span className="gx-pill"><button onClick={prev}>‹</button><b style={{ textTransform: "capitalize" }}>{nombreMes(mes)} {anio}</b><button onClick={next}>›</button></span></div>
      <details className="gx-help">
        <summary>ⓘ ¿En qué mes aparece cada gasto?</summary>
        <ul>
          <li><b>Efectivo y débito:</b> en el mes de cobro en que lo hacés.</li>
          <li><b>Crédito:</b> en el mes en que <i>pagás el resumen</i> (vencimiento), no en el de la compra.</li>
          <li><b>Cuotas:</b> la 1ª en el mes del vencimiento de ese resumen y una por mes después. En el mes de la compra no se descuenta nada.</li>
          <li>El mes de cobro va del último día hábil del mes anterior al día previo al último hábil del actual.</li>
        </ul>
      </details>
      <div className="gx-chips">
        {(["todos", "tarjetas", "efectivo", "cuotas"] as F[]).map((k) =>
          <button key={k} className={`gx-chip ${f === k ? "on" : ""}`} onClick={() => setF(k)} style={{ textTransform: "capitalize" }}>{k}</button>)}
      </div>
      <div className="gx-card">
        <div className="gx-row gx-mute" style={{ marginBottom: 6 }}><span className="gx-grow">{items.length} movimientos</span><b className="gx-num" style={{ color: "var(--g-ink)" }}>{ars(total)}</b></div>
        {items.length === 0 && <div className="gx-empty">Nada por acá.</div>}
        {items.map((x) => (
          <div className="gx-mov" key={x.key}>
            <div className="gx-dot" style={{ background: color(x.cat) + "26", color: color(x.cat) }}>{x.cuota ? "⊞" : icono(x.cat)}</div>
            <div className="gx-grow"><b>{x.nombre}</b>
              <div className="gx-mute">{x.cat}{x.fecha ? ` · ${fechaCorta(x.fecha)}` : ""}{x.tarjeta ? ` · ${x.tarjeta}` : ""}{x.cuota ? ` · cuota ${x.extra}` : ""}</div></div>
            <span className="gx-num">{x.moneda === "USD" ? `US$${x.monto}` : ars(x.monto)}</span>
            {x.id != null && <button aria-label="Borrar" onClick={() => borrar(x.id!)} style={{ color: "var(--g-mute)", padding: 6 }}>✕</button>}
          </div>))}
      </div>
    </>
  );
}
