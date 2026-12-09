import RepartoCobro from "../../components/gx/RepartoCobro";
import NotificationBell from "../../components/NotificationBell";
import { usePeriod } from "../../lib/period";
import { cuotaEnMes } from "../../lib/finance";
import { diasHasta, proximoCobro, rangoCiclo, resumenDeCompra, nombreMes, sumarMes } from "../../lib/ciclo";
import { ars, fechaCorta } from "../../components/gx/format";
import type { GxData } from "../../components/gx/useGx";
import type { Tarjeta } from "../../api_client";

export default function Hoy({ gx, onVerMovs, onImportar }: { gx: GxData; onVerMovs: () => void; onImportar: () => void }) {
  const { anio, mes, prev, next, isCurrent } = usePeriod();
  const { resumen: r, gastos, sobres, tarjetas, cuotas, loading, error } = gx;
  if (error) return <div className="gx-card">No se pudo cargar: {error}</div>;
  if (!r) return <div className="gx-empty">{loading ? "Cargando…" : "Sin datos"}</div>;

  const { desde, hasta } = rangoCiclo({ anio, mes });
  const cobro = isCurrent ? proximoCobro() : new Date(hasta.getFullYear(), hasta.getMonth(), hasta.getDate() + 1);
  const dias = diasHasta(hasta) + 1;
  const total = diasHasta(hasta) - diasHasta(desde) + 1;
  const quedan = Math.max(0, Math.min(total, dias));
  const disponible = r.balance;
  const pctGastado = r.ingresos > 0 ? Math.min(100, ((r.total_gastos + r.ahorro) / r.ingresos) * 100) : 0;
  const tasaAhorro = r.ingresos > 0 ? (r.ahorro / r.ingresos) * 100 : 0;
  const porDia = isCurrent && quedan > 0 ? Math.max(0, disponible) / quedan : 0;

  const usd = (x: { monto: number; moneda: string }) => (x.moneda === "USD" ? x.monto * r.dolar_rate : x.monto);
  const gastadoSobre = (cat: string) => gastos.filter((g) => g.categoria === cat).reduce((s, g) => s + usd(g), 0);

  // Resumen de cada tarjeta que se paga en este mes de cobro
  const porTarjeta = tarjetas.filter((t) => t.activa).map((t) => {
    const delMes = gastos.filter((g) => g.tarjeta_id === t.id).reduce((s, g) => s + usd(g), 0);
    const cu = cuotas.filter((c) => c.tarjeta_id === t.id && c.activa)
      .reduce((s, c) => s + (cuotaEnMes(c, anio, mes) ? usd({ monto: c.monto_cuota, moneda: c.moneda }) : 0), 0);
    return { t, total: delMes + cu, cuotas: cu };
  }).filter((x) => x.total > 0 || x.t.dia_cierre);

  const ultimos = [...gastos].sort((a, b) => (b.fecha ?? "").localeCompare(a.fecha ?? "") || b.id - a.id).slice(0, 5);
  const catColor = (n: string) => gx.categorias.find((c) => c.nombre === n)?.color ?? "#0f766e";
  const vencimiento = (t: Tarjeta) => {
    if (!t.dia_cierre || !t.dia_vencimiento) return null;
    const ref = new Date(sumarMes({ anio, mes }, 0).anio, mes - 1, 1);
    // el resumen que se paga en este mes de cobro cierra el mes anterior
    const compra = new Date(ref.getFullYear(), ref.getMonth() - 1, Math.min(t.dia_cierre, 28));
    return resumenDeCompra(compra, t.dia_cierre, t.dia_vencimiento);
  };

  return (
    <>
      <div className="gx-top">
        <h1>Hoy</h1>
        <span className="gx-pill"><button onClick={prev} aria-label="Mes anterior">‹</button>
          <b style={{ textTransform: "capitalize" }}>{nombreMes(mes)} {anio}</b>
          <button onClick={next} aria-label="Mes siguiente">›</button></span>
        <NotificationBell onChanged={gx.reload} />
      </div>

      <div className="gx-card gx-hero" id="hoy-resumen">
        <h2>Te queda para el mes de {nombreMes(mes)}</h2>
        <div className="gx-big">{ars(disponible)}</div>
        <div className="gx-sub">
          {isCurrent
            ? <>Faltan {quedan} días para cobrar ({cobro.getDate()}/{cobro.getMonth() + 1}) · {ars(porDia)} por día</>
            : <>Ciclo {desde.getDate()}/{desde.getMonth() + 1} → {hasta.getDate()}/{hasta.getMonth() + 1}</>}
        </div>
        <div className="gx-bar" style={{ marginTop: 12 }}><i style={{ width: `${pctGastado}%` }} /></div>
        <div className="gx-row gx-sub" style={{ justifyContent: "space-between" }}>
          <span>Gastos {ars(r.total_gastos)}</span><span>Ahorro {ars(r.ahorro)} ({tasaAhorro.toFixed(0)}%)</span>
        </div>
      </div>

      {isCurrent && <div id="hoy-cobro"><RepartoCobro /></div>}

      <div className="gx-cols">
      {sobres.length > 0 && (
        <div className="gx-card" id="hoy-sobres">
          <h2>Sobres</h2>
          {sobres.map((s) => {
            const g = gastadoSobre(s.categoria); const p = s.monto ? (g / s.monto) * 100 : 0;
            return (
              <div className="gx-sobre" key={s.id}>
                <div className="gx-row"><b className="gx-grow">{s.nombre}</b>
                  <span className="gx-num">{ars(g)}</span><span className="gx-mute">/ {ars(s.monto)}</span></div>
                <div className={`gx-bar ${p > 100 ? "bad" : p > 80 ? "warn" : ""}`} style={{ marginTop: 8 }}>
                  <i style={{ width: `${Math.min(100, p)}%` }} /></div>
                <div className="gx-mute" style={{ marginTop: 4 }}>
                  {s.monto - g >= 0 ? `Quedan ${ars(s.monto - g)}` : `Te pasaste ${ars(g - s.monto)}`}</div>
              </div>);
          })}
        </div>
      )}

      {porTarjeta.length > 0 && (
        <div className="gx-card" id="hoy-tarjetas">
          <div className="gx-row"><h2 className="gx-grow" style={{ margin: 0 }}>Tarjetas · se pagan en {nombreMes(mes)}</h2>
            <button className="gx-tag" onClick={onImportar}>Conciliar resumen</button></div>
          {porTarjeta.map(({ t, total, cuotas: cu }) => {
            const v = vencimiento(t);
            return (
              <div className="gx-mov" key={t.id}>
                <div className="gx-dot">💳</div>
                <div className="gx-grow"><b>{t.nombre}</b>
                  <div className="gx-mute">{cu > 0 ? `Cuotas ${ars(cu)} · ` : ""}{v ? `vence ${v.vencimiento.getDate()}/${v.vencimiento.getMonth() + 1}` : "sin fechas de cierre"}</div></div>
                <span className="gx-num">{ars(total)}</span>
              </div>);
          })}
        </div>
      )}

      <div className="gx-card gx-wide" id="hoy-movs">
        <div className="gx-row"><h2 className="gx-grow" style={{ margin: 0 }}>Últimos movimientos</h2>
          <button className="gx-tag" onClick={onVerMovs}>Ver todos</button></div>
        {ultimos.length === 0 && <div className="gx-empty">Todavía no cargaste nada este mes.<br />Tocá + para empezar.</div>}
        {ultimos.map((g) => (
          <div className="gx-mov" key={g.id}>
            <div className="gx-dot" style={{ background: catColor(g.categoria) + "26", color: catColor(g.categoria) }}>{g.categoria[0]?.toUpperCase()}</div>
            <div className="gx-grow"><b>{g.nombre}</b><div className="gx-mute">{g.categoria} · {fechaCorta(g.fecha)}</div></div>
            <span className="gx-num">{g.moneda === "USD" ? `US$${g.monto}` : ars(g.monto)}</span>
          </div>))}
      </div>
      </div>
    </>
  );
}
