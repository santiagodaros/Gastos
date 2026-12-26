import RepartoCobro from "../../components/gx/RepartoCobro";
import NotificationBell from "../../components/NotificationBell";
import { usePeriod } from "../../lib/period";
import { cuotaEnMes } from "../../lib/finance";
import { diasHasta, proximoCobro, rangoCiclo, resumenDeCompra, nombreMes, sumarMes } from "../../lib/ciclo";
import { useState } from "react";
import { ars, arsC, arsK, fechaCorta, numAR, usdC } from "../../components/gx/format";
import type { GxData } from "../../components/gx/useGx";
import type { Tarjeta } from "../../api_client";
import { useSobres } from "../../components/gx/useSobres";
import { Donut } from "../../components/gx/Charts";

export default function Hoy({ gx, onVerMovs, onImportar, onResumenPagado, onIngresosExtra, onSobres }: { gx: GxData; onVerMovs: () => void; onImportar: () => void; onResumenPagado: () => void; onIngresosExtra: () => void; onSobres: () => void }) {
  const { anio, mes, prev, next, isCurrent } = usePeriod();
  const [saldoTxt, setSaldoTxt] = useState(() => { try { return localStorage.getItem("gx-saldo-real") ?? ""; } catch { return ""; } });
  const { resumen: r, gastos, tarjetas, cuotas, loading, error } = gx;
  const sob = useSobres(gx, anio, mes);
  if (error) return <div className="gx-card">No se pudo cargar: {error}</div>;
  if (!r) return <div className="gx-empty">{loading ? "Cargando…" : "Sin datos"}</div>;

  const { desde, hasta } = rangoCiclo({ anio, mes });
  const cobro = isCurrent ? proximoCobro() : new Date(hasta.getFullYear(), hasta.getMonth(), hasta.getDate() + 1);
  const dias = diasHasta(hasta) + 1;
  const total = diasHasta(hasta) - diasHasta(desde) + 1;
  const quedan = Math.max(0, Math.min(total, dias));
  const disponible = r.balance;
  const tasaAhorro = r.ingresos > 0 ? (r.ahorro / r.ingresos) * 100 : 0;
  const porDia = isCurrent && quedan > 0 ? Math.max(0, disponible) / quedan : 0;

  const usd = (x: { monto: number; moneda: string }) => (x.moneda === "USD" ? x.monto * r.dolar_rate : x.monto);

  // Resumen de cada tarjeta que se paga en este mes de cobro
  const porTarjeta = tarjetas.filter((t) => t.activa).map((t) => {
    const delMes = gastos.filter((g) => g.tarjeta_id === t.id).reduce((s, g) => s + usd(g), 0);
    const cu = cuotas.filter((c) => c.tarjeta_id === t.id && c.activa)
      .reduce((s, c) => s + (cuotaEnMes(c, anio, mes) ? usd({ monto: c.monto_cuota, moneda: c.moneda }) : 0), 0);
    return { t, total: delMes + cu, cuotas: cu };
  }).filter((x) => x.total > 0 || x.t.dia_cierre);

  const ultimos = [...gastos].sort((a, b) => (b.fecha ?? "").localeCompare(a.fecha ?? "") || b.id - a.id).slice(0, 5);
  const catColor = (n: string) => gx.categorias.find((c) => c.nombre === n)?.color ?? "#0f766e";
  const catIcono = (n: string) => gx.categorias.find((c) => c.nombre === n)?.icono ?? n[0]?.toUpperCase();
  const vencimiento = (t: Tarjeta) => {
    if (!t.dia_cierre || !t.dia_vencimiento) return null;
    const ref = new Date(sumarMes({ anio, mes }, 0).anio, mes - 1, 1);
    // el resumen que se paga en este mes de cobro cierra el mes anterior
    const compra = new Date(ref.getFullYear(), ref.getMonth() - 1, Math.min(t.dia_cierre, 28));
    return resumenDeCompra(compra, t.dia_cierre, t.dia_vencimiento);
  };

  const torta = [
    { name: "Resúmenes de tarjeta", v: r.gastos_resumenes, color: "#6366f1" }, { name: "Cuotas", v: r.cuotas, color: "#d97706" },
    { name: "Gastos fijos", v: r.gastos_fijos, color: "#a78bfa" }, { name: "Gastos del mes", v: r.gastos_mensuales, color: "#0ea5e9" },
    { name: "Ahorro en metas", v: r.ahorro, color: "#14b8a6" }, { name: "Te queda", v: Math.max(0, disponible), color: "#22c55e" },
  ].filter((x) => x.v > 0);
  const tortaTotal = torta.reduce((t, x) => t + x.v, 0) || 1;

  const fila = (t: string, v: number, color?: string, nota?: string, suave = false) => (
    <div className="gx-row" style={{ padding: "5px 0", opacity: suave ? 0.7 : 1 }}>
      <span className="gx-grow">{t}{nota && <small className="gx-mute" style={{ display: "block" }}>{nota}</small>}</span>
      <span className="gx-num" style={{ color: color ?? (v < 0 ? "var(--g-ink)" : undefined) }}>{v < 0 ? "−" : ""}{arsC(Math.abs(v))}</span>
    </div>);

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
        {r.ingresos_a_cobrar > 0 && <div className="gx-sub">+ {ars(r.ingresos_a_cobrar)} a cobrar (no incluido)</div>}
        <div className="gx-row" style={{ gap: 18, marginTop: 14, flexWrap: "wrap" }}>
          <div><div className="gx-sub">Cobraste</div><b>{arsK(r.ingresos)}</b></div>
          <div><div className="gx-sub">Gastaste</div><b>{arsK(r.total_gastos)}</b></div>
          <div><div className="gx-sub">Ahorraste</div><b>{arsK(r.ahorro)} · {tasaAhorro.toFixed(0)}%</b></div>
        </div>
      </div>

      <div className="gx-card" id="hoy-desglose">
        <div className="gx-row" style={{ flexWrap: "wrap" }}><h2 className="gx-grow" style={{ margin: 0, minWidth: 180 }}>Desglose de {nombreMes(mes)}</h2>
          <button className="gx-tag" onClick={onIngresosExtra}>Ingresos extra</button>
          <button className="gx-tag" onClick={onResumenPagado}>Resumen pagado</button></div>
        <div className="gx-row" style={{ gap: 20, flexWrap: "wrap", alignItems: "center", margin: "14px 0 6px", justifyContent: "center" }}>
          <Donut segs={torta}>
            <div className="gx-mute" style={{ fontSize: 11 }}>Te queda</div>
            <b style={{ fontSize: 18, color: disponible < 0 ? "var(--g-rose)" : undefined }}>{arsK(disponible)}</b>
          </Donut>
          <div style={{ flex: "1 1 200px", minWidth: 200 }}>
            {torta.map((x) => (
              <div className="gx-row" key={x.name} style={{ padding: "4px 0" }}>
                <span className="gx-dotkey" style={{ background: x.color, margin: "0 8px 0 0" }} />
                <span className="gx-grow">{x.name}</span><b className="gx-num">{arsK(x.v)}</b>
                <span className="gx-mute" style={{ width: 38, textAlign: "right", fontSize: 12 }}>{Math.round((x.v / tortaTotal) * 100)}%</span>
              </div>))}
            {r.ingresos_a_cobrar > 0 && <div className="gx-mute" style={{ fontSize: 12, marginTop: 4 }}>+ {arsK(r.ingresos_a_cobrar)} a cobrar (no incluido)</div>}
          </div>
        </div>
        <details style={{ marginTop: 8 }}><summary className="gx-mute" style={{ cursor: "pointer" }}>Ver cuentas detalladas y controlar contra tu plata real</summary>
        {fila("Ingreso cobrado", r.ingresos, "var(--g-green)", `sueldo ${ars(r.sueldo)}${r.otros ? ` · otros ${ars(r.otros)}` : ""}${r.ingresos_extra_cobrados ? ` · extras ${ars(r.ingresos_extra_cobrados)}` : ""}`)}
        {r.ingresos_a_cobrar > 0 && fila("A cobrar (no suma todavía)", r.ingresos_a_cobrar, "var(--g-mute)", "se suma cuando lo marques cobrado; si va a metas, tampoco aumenta «Te queda»", true)}
        {r.resumenes.map((x, i) => (
          <div key={i}>
            {fila(`Resumen ${tarjetas.find((t) => t.id === x.tarjeta_id)?.nombre ?? "tarjeta"} · pesos`, -x.ars, undefined, "pagado por total, sin percepción 30% de USD")}
            {x.usd > 0 && (x.usd_origen === "compra"
              ? fila(`Resumen ${tarjetas.find((t) => t.id === x.tarjeta_id)?.nombre ?? "tarjeta"} · ${usdC(x.usd)} comprados con pesos`, -(x.usd * (x.tc ?? r.dolar_rate)), undefined, `al tipo de cambio real ${arsC(x.tc ?? r.dolar_rate)}`)
              : <div className="gx-row gx-mute" style={{ padding: "4px 0 4px 14px" }}><span className="gx-grow">Resumen {tarjetas.find((t) => t.id === x.tarjeta_id)?.nombre ?? "tarjeta"} · {usdC(x.usd)}</span><span>dólares propios · no resta pesos</span></div>)}
          </div>))}
        {fila("Gastos fijos", -r.gastos_fijos)}
        {fila("Cuotas", -r.cuotas)}
        {fila("Gastos del mes (sobres y variables)", -r.gastos_mensuales)}
        {fila("Ahorro / depósitos a metas", -r.ahorro, "var(--g-teal)", "depositar en una meta es ahorro; retirar devuelve la plata (el gasto se cuenta al pagar)")}
        <div className="gx-row" style={{ padding: "8px 0", borderTop: "1px solid var(--g-line)" }}>
          <b className="gx-grow">Te queda</b><b className="gx-num" style={{ color: disponible < 0 ? "var(--g-rose)" : undefined }}>{arsC(disponible)}</b></div>
        {r.usd_propios > 0 && <div className="gx-mute">Pagado con dólares propios este mes: {usdC(r.usd_propios)} (consumos USD de tarjeta y suscripciones; no restan pesos).</div>}
        {sob.est.length > 0 && <>
          <div className="gx-row" style={{ padding: "5px 0", opacity: 0.85 }}><span className="gx-grow">Reservado en sobres<small className="gx-mute" style={{ display: "block" }}>lo que falta gastar hasta el tope; no cambia «Te queda»</small></span><span className="gx-num">−{arsC(sob.reserva)}</span></div>
          <div className="gx-row" style={{ padding: "5px 0" }}><b className="gx-grow">Libre después de reservar</b><b className="gx-num" style={{ color: disponible - sob.reserva < 0 ? "var(--g-rose)" : undefined }}>{arsC(disponible - sob.reserva)}</b></div>
          <div className="gx-mute" style={{ fontSize: 12 }}>Al ritmo actual de gasto reservarías {arsC(sob.alRitmo)} en vez del tope.</div></>}
        <label className="gx-lbl">Controlá contra tu plata real</label>
        <div className="gx-row">
          <input className="gx-field" style={{ margin: "4px 0" }} inputMode="decimal" placeholder="Plata líquida hoy en cuentas (sin inversiones)" value={saldoTxt}
            onChange={(e) => { setSaldoTxt(e.target.value); try { localStorage.setItem("gx-saldo-real", e.target.value); } catch { /* sin storage */ } }} />
        </div>
        {numAR(saldoTxt) > 0 && (() => {
          const dif = Math.round((numAR(saldoTxt) - disponible) * 100) / 100;
          return Math.abs(dif) < 1
            ? <div className="gx-note">✅ Coincide con tu plata real.</div>
            : <div className="gx-note amber">Diferencia de <b>{arsC(dif)}</b>: {dif < 0 ? "la app muestra más de lo que tenés (falta cargar un gasto/resumen o sobra un ingreso)." : "tenés más que lo que muestra la app (falta cargar un ingreso o sobra un gasto)."}</div>;
        })()}
        </details>
      </div>

      {isCurrent && <div id="hoy-cobro"><RepartoCobro /></div>}

      <div className="gx-cols">
      {sob.est.length > 0 && (
        <div className="gx-card" id="hoy-sobres">
          <div className="gx-row"><h2 className="gx-grow" style={{ margin: 0 }}>Sobres</h2><button className="gx-tag" onClick={onSobres}>Ver detalle</button></div>
          {sob.est.map((e) => (
            <div className="gx-sobre" key={e.sobre.id}>
              <div className="gx-row"><b className="gx-grow">{e.sobre.nombre}</b>
                <span className="gx-num">{ars(e.gastado)}</span><span className="gx-mute">/ {ars(e.topeEfectivo)}</span></div>
              <div className={`gx-bar ${e.estado === "bad" ? "bad" : e.estado === "warn" ? "warn" : ""}`} style={{ marginTop: 8 }}>
                <i style={{ width: `${Math.min(100, e.pct)}%` }} /></div>
              <div className="gx-row" style={{ marginTop: 4, gap: 6 }}>
                <span className={`gx-tag ${e.estado === "bad" ? "rose" : e.estado === "warn" ? "amber" : "green"}`}>{e.restante >= 0 ? `quedan ${ars(e.restante)}` : `+${ars(-e.restante)} de más`}</span>
                {isCurrent && e.ritmo === "adelantado" && <span className="gx-tag amber">vas adelantado</span>}</div>
            </div>))}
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
            <div className="gx-dot" style={{ background: catColor(g.categoria) + "26", color: catColor(g.categoria) }}>{catIcono(g.categoria)}</div>
            <div className="gx-grow"><b>{g.nombre}</b><div className="gx-mute">{g.categoria} · {fechaCorta(g.fecha)}</div></div>
            <span className="gx-num">{g.moneda === "USD" ? `US$${g.monto}` : ars(g.monto)}</span>
          </div>))}
      </div>
      </div>
    </>
  );
}
